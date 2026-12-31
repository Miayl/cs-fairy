import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.121.0';

const BUCKET = 'project-images';
const RETENTION_DAYS = 30;
const CLAIM_LIMIT = 50;
const QUEUE_BATCH_SIZE = 50;
const MAX_OBJECTS_PER_RUN = 2000;
const LIST_PAGE_SIZE = 100;
const REMOVE_CHUNK_SIZE = 100;
const MAX_QUEUE_ATTEMPTS = 5;
const textEncoder = new TextEncoder();

type CleanupQueueKind = 'object' | 'prefix';

interface CleanupQueueRow {
  id: number;
  user_id: string;
  path: string;
  kind: CleanupQueueKind;
  attempts: number;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(value)));
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}

async function isAuthorizedToken(authorization: string, acceptedKeys: string[]): Promise<boolean> {
  const providedHash = await sha256Bytes(authorization);
  let matched = false;
  for (const key of acceptedKeys) {
    const expectedHash = await sha256Bytes(`Bearer ${key}`);
    if (constantTimeEqual(providedHash, expectedHash)) matched = true;
  }
  return matched;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return String(error);
}

interface ServiceKeys {
  adminKey: string;
  acceptedKeys: string[];
}

function readServiceKeys(): ServiceKeys {
  const acceptedKeys: string[] = [];
  let adminKey = '';
  const rawSecretKeys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (rawSecretKeys) {
    try {
      const parsed: unknown = JSON.parse(rawSecretKeys);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof value !== 'string' || value.length === 0) continue;
          acceptedKeys.push(value);
          if (name === 'default' || adminKey.length === 0) adminKey = value;
        }
      }
    } catch {
      // Ignore malformed runtime secret dictionaries and fall back to the legacy key.
    }
  }
  const legacyKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (legacyKey) {
    acceptedKeys.push(legacyKey);
    if (adminKey.length === 0) adminKey = legacyKey;
  }
  return { adminKey, acceptedKeys };
}

function isSafeQueuePath(path: string, userId: string, kind: CleanupQueueKind): boolean {
  if (path.length === 0 || path.length > 512 || !path.startsWith(`${userId}/`)) return false;
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path;
  const segments = trimmed.split('/');
  const minSegments = kind === 'prefix' ? 1 : 2;
  return (
    segments.length >= minSegments &&
    segments.every(
      (segment) =>
        segment.length > 0 &&
        segment !== '.' &&
        segment !== '..' &&
        !segment.includes('\\') &&
        !segment.includes('\0'),
    )
  );
}

function isSafeChildName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= 255 &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('\0')
  );
}

async function listObjectPaths(
  admin: SupabaseClient,
  prefix: string,
  maxObjects: number,
): Promise<{ paths: string[]; truncated: boolean }> {
  const root = prefix.replace(/\/+$/, '');
  const folders = [root];
  const paths: string[] = [];
  let folderIndex = 0;

  while (folderIndex < folders.length) {
    const folder = folders[folderIndex];
    folderIndex += 1;
    if (!folder) continue;

    for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
      const { data, error } = await admin.storage.from(BUCKET).list(folder, {
        limit: LIST_PAGE_SIZE,
        offset,
      });
      if (error) throw error;
      const entries = data ?? [];
      for (const entry of entries) {
        if (!isSafeChildName(entry.name)) continue;
        const child = `${folder}/${entry.name}`;
        if (entry.id) {
          if (paths.length >= maxObjects) return { paths, truncated: true };
          paths.push(child);
        } else {
          folders.push(child);
        }
      }
      if (entries.length < LIST_PAGE_SIZE) break;
    }
  }

  return { paths, truncated: false };
}

async function removeObjects(admin: SupabaseClient, paths: string[]): Promise<void> {
  for (let offset = 0; offset < paths.length; offset += REMOVE_CHUNK_SIZE) {
    const chunk = paths.slice(offset, offset + REMOVE_CHUNK_SIZE);
    const { error } = await admin.storage.from(BUCKET).remove(chunk);
    if (error) throw error;
  }
}

async function deleteQueueRow(admin: SupabaseClient, rowId: number): Promise<void> {
  const { error } = await admin.from('storage_cleanup_queue').delete().eq('id', rowId);
  if (error) throw error;
}

async function recordQueueFailure(
  admin: SupabaseClient,
  row: CleanupQueueRow,
  message: string,
): Promise<'retried' | 'dead-lettered'> {
  const nextAttempts = row.attempts + 1;
  if (nextAttempts >= MAX_QUEUE_ATTEMPTS) {
    await deleteQueueRow(admin, row.id);
    return 'dead-lettered';
  }
  const { error } = await admin
    .from('storage_cleanup_queue')
    .update({ attempts: nextAttempts, last_error: message.slice(0, 500) })
    .eq('id', row.id);
  if (error) throw error;
  return 'retried';
}

export async function handleCleanupRequest(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const { adminKey, acceptedKeys } = readServiceKeys();
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  if (!adminKey || acceptedKeys.length === 0 || !supabaseUrl) {
    return jsonResponse({ error: 'Cleanup function is not configured' }, 500);
  }

  const authorization = request.headers.get('Authorization') ?? '';
  if (!(await isAuthorizedToken(authorization, acceptedKeys))) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const admin = createClient(supabaseUrl, adminKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: claimedData, error: claimError } = await admin.rpc('claim_expired_projects', {
    p_limit: CLAIM_LIMIT,
    p_retention_days: RETENTION_DAYS,
  });
  if (claimError) {
    return jsonResponse(
      { error: `Failed to claim expired projects: ${errorMessage(claimError)}` },
      500,
    );
  }
  const claimed = typeof claimedData === 'number' ? claimedData : 0;

  const { data: queueData, error: queueError } = await admin
    .from('storage_cleanup_queue')
    .select('id,user_id,path,kind,attempts')
    .order('attempts', { ascending: true })
    .order('id', { ascending: true })
    .limit(QUEUE_BATCH_SIZE);
  if (queueError) {
    return jsonResponse(
      { claimed, error: `Failed to read cleanup queue: ${errorMessage(queueError)}` },
      500,
    );
  }

  const rows = (queueData ?? []) as CleanupQueueRow[];
  let objectBudget = MAX_OBJECTS_PER_RUN;
  let removedObjects = 0;
  let processedRows = 0;
  let deferredRows = 0;
  let invalidRows = 0;
  let deadLetteredRows = 0;
  const errors: string[] = [];

  for (const row of rows) {
    if (row.kind !== 'object' && row.kind !== 'prefix') {
      try {
        await deleteQueueRow(admin, row.id);
        invalidRows += 1;
      } catch (deleteError) {
        errors.push(`Queue ${row.id} delete: ${errorMessage(deleteError)}`);
      }
      continue;
    }
    if (!isSafeQueuePath(row.path, row.user_id, row.kind)) {
      try {
        await deleteQueueRow(admin, row.id);
        invalidRows += 1;
      } catch (deleteError) {
        errors.push(`Queue ${row.id} delete: ${errorMessage(deleteError)}`);
      }
      continue;
    }
    if (objectBudget <= 0) {
      deferredRows += 1;
      continue;
    }
    try {
      if (row.kind === 'object') {
        await removeObjects(admin, [row.path]);
        removedObjects += 1;
        objectBudget -= 1;
      } else {
        const listed = await listObjectPaths(admin, row.path, objectBudget);
        if (listed.paths.length > 0) await removeObjects(admin, listed.paths);
        removedObjects += listed.paths.length;
        objectBudget -= listed.paths.length;
        if (listed.truncated) {
          deferredRows += 1;
          continue;
        }
      }

      await deleteQueueRow(admin, row.id);
      processedRows += 1;
    } catch (error) {
      const message = errorMessage(error);
      errors.push(`Queue ${row.id}: ${message}`);
      try {
        const outcome = await recordQueueFailure(admin, row, message);
        if (outcome === 'dead-lettered') deadLetteredRows += 1;
      } catch (updateError) {
        errors.push(`Queue ${row.id} update: ${errorMessage(updateError)}`);
      }
    }
  }

  const summary = {
    claimed,
    processedRows,
    deferredRows,
    removedObjects,
    invalidRows,
    deadLetteredRows,
    remainingQueueBatch: Math.max(0, rows.length - processedRows - invalidRows - deadLetteredRows),
    errors,
  };
  return jsonResponse(summary, errors.length > 0 ? 500 : 200);
}

Deno.serve(handleCleanupRequest);
