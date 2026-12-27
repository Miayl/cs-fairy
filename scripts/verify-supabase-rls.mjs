import { createClient } from '@supabase/supabase-js';

const bucket = 'project-images';
const url = process.env.SUPABASE_URL?.trim();
const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
const serviceRoleKey =
  process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!url || !anonKey || !serviceRoleKey) {
  console.error(
    'Set SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) to verify RLS against a test project.',
  );
  process.exit(1);
}

const runId = crypto.randomUUID();
const password = `RlsCheck-${crypto.randomUUID()}`;
const emailA = `cs-fairy-rls-a-${runId}@example.com`;
const emailB = `cs-fairy-rls-b-${runId}@example.com`;
const projectId = `rls-check-${runId}`;
const imageId = `rls-image-${runId}`;
const failures = [];

function check(condition, message) {
  if (condition) {
    console.log(`ok - ${message}`);
  } else {
    failures.push(message);
    console.error(`FAIL - ${message}`);
  }
}

function createUserClient() {
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function createAndSignIn(admin, email) {
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    throw created.error ?? new Error(`Could not create test user ${email}`);
  }
  cleanupUserIds.push(created.data.user.id);
  const client = createUserClient();
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { user: created.data.user, client };
}

const admin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const cleanupUserIds = [];
const cleanupPaths = [];
let userA;
let userB;

try {
  const bucketInfo = await admin.storage.getBucket(bucket);
  check(!bucketInfo.error && bucketInfo.data?.public === false, 'project-images bucket is private');
  check(
    bucketInfo.data?.file_size_limit === 50 * 1024 * 1024,
    'project-images bucket enforces the 50 MB per-file limit',
  );
  check(
    Array.isArray(bucketInfo.data?.allowed_mime_types) &&
      bucketInfo.data.allowed_mime_types.includes('image/png') &&
      bucketInfo.data.allowed_mime_types.includes('application/gzip'),
    'project-images bucket enforces the allowed MIME types',
  );

  userA = await createAndSignIn(admin, emailA);
  userB = await createAndSignIn(admin, emailB);
  const imagePathA = `${userA.user.id}/${imageId}.png`;
  cleanupPaths.push(imagePathA);

  const insertProject = await userA.client.from('projects').insert({
    user_id: userA.user.id,
    project_id: projectId,
    name: 'RLS Check',
    revision: 1,
    updated_at: new Date().toISOString(),
    project_json: { format: 'rls-check', id: projectId },
  });
  check(!insertProject.error, 'user A can create an own project');

  const insertImage = await userA.client.from('project_images').insert({
    user_id: userA.user.id,
    project_id: projectId,
    image_id: imageId,
    mime_type: 'image/png',
    size: 4,
    storage_path: imagePathA,
  });
  check(!insertImage.error, 'user A can create own image metadata');

  const upload = await userA.client.storage
    .from(bucket)
    .upload(imagePathA, new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), {
      contentType: 'image/png',
      upsert: true,
    });
  check(!upload.error, 'user A can upload an own image');

  const ownProject = await userA.client
    .from('projects')
    .select('project_id')
    .eq('project_id', projectId);
  check(
    !ownProject.error &&
      Array.isArray(ownProject.data) &&
      ownProject.data.some((row) => row.project_id === projectId),
    'user A can read an own project',
  );

  const anonymous = createUserClient();
  const anonProjects = await anonymous
    .from('projects')
    .select('project_id')
    .eq('project_id', projectId);
  check(
    Boolean(anonProjects.error) ||
      (Array.isArray(anonProjects.data) && anonProjects.data.length === 0),
    'anonymous clients cannot read projects',
  );

  const foreignProjects = await userB.client
    .from('projects')
    .select('project_id')
    .eq('project_id', projectId);
  check(
    Boolean(foreignProjects.error) ||
      (Array.isArray(foreignProjects.data) && foreignProjects.data.length === 0),
    'user B cannot read user A projects',
  );

  const foreignImages = await userB.client
    .from('project_images')
    .select('image_id')
    .eq('image_id', imageId);
  check(
    Boolean(foreignImages.error) ||
      (Array.isArray(foreignImages.data) && foreignImages.data.length === 0),
    'user B cannot read user A image metadata',
  );

  const foreignUpdate = await userB.client
    .from('projects')
    .update({ name: 'Hacked' })
    .eq('project_id', projectId)
    .select('project_id');
  check(
    Boolean(foreignUpdate.error) ||
      (Array.isArray(foreignUpdate.data) && foreignUpdate.data.length === 0),
    'user B cannot update user A projects',
  );

  const foreignDelete = await userB.client
    .from('projects')
    .delete()
    .eq('project_id', projectId)
    .select('project_id');
  check(
    Boolean(foreignDelete.error) ||
      (Array.isArray(foreignDelete.data) && foreignDelete.data.length === 0),
    'user B cannot delete user A projects',
  );

  const foreignProjectInsert = await userB.client.from('projects').insert({
    user_id: userA.user.id,
    project_id: `${projectId}-hack`,
    name: 'Hacked',
    revision: 1,
    updated_at: new Date().toISOString(),
    project_json: { hack: true },
  });
  check(Boolean(foreignProjectInsert.error), 'user B cannot insert a project for user A');

  const foreignImageInsert = await userB.client.from('project_images').insert({
    user_id: userA.user.id,
    project_id: projectId,
    image_id: `${imageId}-hack`,
    mime_type: 'image/png',
    size: 0,
    storage_path: `${userA.user.id}/${imageId}-hack.png`,
  });
  check(Boolean(foreignImageInsert.error), 'user B cannot insert image metadata for user A');

  const foreignUploadPath = `${userA.user.id}/rls-hack-${runId}.png`;
  cleanupPaths.push(foreignUploadPath);
  const foreignUpload = await userB.client.storage
    .from(bucket)
    .upload(
      foreignUploadPath,
      new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
      { contentType: 'image/png' },
    );
  check(Boolean(foreignUpload.error), 'user B cannot upload into user A storage folder');

  const foreignDownload = await userB.client.storage.from(bucket).download(imagePathA);
  check(Boolean(foreignDownload.error), 'user B cannot download user A images');

  await userB.client.storage.from(bucket).remove([imagePathA]);
  const stillThere = await userA.client.storage.from(bucket).download(imagePathA);
  check(!stillThere.error, 'user B cannot delete user A images');

  const anonymousUpload = await anonymous.storage
    .from(bucket)
    .upload(
      `${userA.user.id}/rls-anon-${runId}.png`,
      new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
      { contentType: 'image/png' },
    );
  check(Boolean(anonymousUpload.error), 'anonymous clients cannot upload images');

  const publicImageUrl = `${url.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${imagePathA
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`;
  const publicResponse = await fetch(publicImageUrl);
  check(!publicResponse.ok, 'object is not publicly accessible without authentication');

  const queueSelect = await userA.client.from('storage_cleanup_queue').select('id').limit(1);
  check(
    Boolean(queueSelect.error) ||
      (Array.isArray(queueSelect.data) && queueSelect.data.length === 0),
    'authenticated clients cannot read the cleanup queue',
  );

  const queueInsert = await userA.client.from('storage_cleanup_queue').insert({
    user_id: userA.user.id,
    path: `${userA.user.id}/not-allowed`,
    kind: 'object',
    reason: 'expired-project',
  });
  check(Boolean(queueInsert.error), 'authenticated clients cannot modify the cleanup queue');

  const rpc = await userA.client.rpc('claim_expired_projects', {
    p_limit: 1,
    p_retention_days: 30,
  });
  check(Boolean(rpc.error), 'authenticated clients cannot run the cleanup RPC');

  const projectAfterAttack = await userA.client
    .from('projects')
    .select('name')
    .eq('project_id', projectId)
    .limit(1);
  check(
    !projectAfterAttack.error &&
      Array.isArray(projectAfterAttack.data) &&
      projectAfterAttack.data[0]?.name === 'RLS Check',
    'user A project remains unchanged after cross-user attempts',
  );
} catch (error) {
  failures.push(
    `Unhandled setup/test error: ${error instanceof Error ? error.message : String(error)}`,
  );
  console.error(error);
} finally {
  try {
    if (cleanupPaths.length > 0) {
      await admin.storage.from(bucket).remove(cleanupPaths);
    }
    if (cleanupUserIds.length > 0) {
      await admin.from('projects').delete().in('user_id', cleanupUserIds);
      await admin.from('project_images').delete().in('user_id', cleanupUserIds);
    }
    for (const userId of cleanupUserIds) {
      const result = await admin.auth.admin.deleteUser(userId);
      if (result.error) console.error(`Cleanup warning: could not delete test user ${userId}`);
    }
    if (cleanupUserIds.length > 0) {
      await admin.from('storage_cleanup_queue').delete().in('user_id', cleanupUserIds);
    }
  } catch (error) {
    console.error('Cleanup warning:', error);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} RLS check(s) failed.`);
  process.exit(1);
}
console.log('\nAll RLS checks passed.');
