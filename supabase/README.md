# Supabase setup & retention cleanup

## 1. Apply the schema

Run [`schema.sql`](./schema.sql) in the Supabase SQL editor (and again after
updates). It creates the tables, RLS policies, metadata/size/MIME/path
constraints, the private `project-images` bucket with its 50 MB/MIME rules,
the `storage_cleanup_queue`, the `claim_expired_projects` RPC and the
auth-user deletion trigger. Constraints use `NOT VALID` so upgrades remain
safe if legacy rows exist, while all new writes are enforced.

## 2. Deploy the cleanup Edge Function

The function drains expired tombstones (older than 30 days) and Storage
folders of deleted auth users. It authenticates requests against a key from
`SUPABASE_SECRET_KEYS` (for example the `default` `sb_secret_...` key from **Settings → API Keys**)
and keeps `SUPABASE_SERVICE_ROLE_KEY` as a legacy fallback. `SUPABASE_SECRET_KEYS`
is normally provided automatically by the Edge Functions runtime. The function removes
queued Storage objects in bounded batches and keeps the remaining queue for
the next run.

```bash
supabase functions deploy cleanup-expired --no-verify-jwt
```

`--no-verify-jwt` is intentional because the function checks the secret bearer
token itself. Never expose that key in the browser, app bundle or repository.

Manual test run:

```bash
curl -X POST "https://<project-ref>.supabase.co/functions/v1/cleanup-expired" \
  -H "Authorization: Bearer <sb_secret_...>" \
  -H "Content-Type: application/json" \
  -d '{}'
```

The response reports `claimed`, `processedRows`, `deferredRows`,
`removedObjects`, `invalidRows`, `deadLetteredRows` and any `errors`. Invalid
queue rows are removed immediately; failed rows retry up to 5 attempts and are
then removed to avoid poison entries. A second run continues remaining queued
work.

The function pins `@supabase/supabase-js@2.121.0` and commits
`supabase/functions/deno.lock`. Verify it locally with:

```bash
cd supabase/functions && deno check --frozen-lockfile cleanup-expired/index.ts
```

## 3. Store the cleanup secret in Vault

Create a Vault secret with the `sb_secret_...` key from **Settings → API Keys
→ Secret Keys**. The scheduled Cron job reads it as the
Bearer token when invoking the Edge Function:

```sql
select vault.create_secret('<sb_secret_...>', 'cs_fairy_cleanup_key');
```

or **Integrations → Vault → Secrets → Add new secret**.

The Edge Function runtime already receives `SUPABASE_SECRET_KEYS`
automatically; this Vault secret is only needed for the Cron request. Never
place the key in the app, app bundle or repository.

## 4. Schedule daily cleanup (Free-compatible)

Use Supabase Cron (`pg_cron` + `pg_net`) to call the function, for example
daily at 03:17 UTC:

```sql
select cron.schedule(
  'cs-fairy-cleanup-expired',
  '17 3 * * *',
  $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/cleanup-expired',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization',
      'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'cs_fairy_cleanup_key'
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
```

If Cron is not available in your project, enable it in **Integrations → Cron**.

## 5. Verify RLS and bucket rules

Run the manual integration check after applying the schema (ideally against a
dedicated test project; it creates and removes two temporary users and test
rows):

```bash
SUPABASE_URL="https://<project-ref>.supabase.co" \
SUPABASE_ANON_KEY="<publishable-key-or-anon-key>" \
SUPABASE_SECRET_KEY="<sb_secret_...>" \
node scripts/verify-supabase-rls.mjs
```

It checks the 50 MB/MIME bucket rules, that user B and anonymous clients
cannot read/write user A projects, metadata or Storage objects, that the
bucket is not public, and that authenticated clients cannot access the cleanup
queue or RPC.

## Free-plan notes

- The bucket and client enforce 50 MB per uploaded file to match the Free
  storage limit.
- Free projects pause after roughly 7 days of low activity; keep `.csfairy`
  exports as independent backups.
- Data is protected in transit by TLS and at rest by Supabase-managed
  encryption, plus private buckets and per-user RLS. This is not client-side
  encryption: project admins, secret keys/`service_role` and the project owner
  can read synced data.
