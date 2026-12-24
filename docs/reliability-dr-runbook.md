# Reliability and DR Runbook

## Target Awal

```text
RPO: 24 jam
RTO: 4 jam
Restore drill: minimal bulanan ke database target terpisah
Production restore: hanya saat maintenance window dan setelah approval eksplisit
```

## Backup Source

```text
Primary database: managed Postgres provider
Dashboard app: Vercel deployment
Worker app: /opt/automation-platform/apps/playwright-worker
Remote API service: playwright-worker-remote-api.service
Worker service: playwright-worker.service
PM2 workers:
- auto-scenario-worker
- final-review-worker
- project-runtime-url-audit-cleanup
```

## Backup Schedule

```text
Database provider backup: harian
Manual logical backup before risky migration: pg_dump custom format
Artifact storage backup: provider/object storage policy, atau VPS snapshot jika artifact masih lokal
Runbook review: bulanan
```

## Manual Backup Pattern

Jangan print password atau `DATABASE_URL` di terminal/log.

```bash
export PGPASSWORD='[database-password]'
pg_dump --host '[db-host]' --port '[db-port]' --username '[db-user]' --dbname '[db-name]' --format custom --file backup-automation-platform.dump
unset PGPASSWORD
```

## Restore Drill ke Target Terpisah

Jangan restore langsung ke production.

```bash
createdb --host '[restore-host]' --port '[restore-port]' --username '[restore-user]' '[restore-db]'
pg_restore --host '[restore-host]' --port '[restore-port]' --username '[restore-user]' --dbname '[restore-db]' --clean --if-exists backup-automation-platform.dump
psql --host '[restore-host]' --port '[restore-port]' --username '[restore-user]' --dbname '[restore-db]' -c 'analyze;'
```

## Verifikasi Restore

```sql
select count(*) from public.workspaces;
select count(*) from public.auth;
select count(*) from public.execution_batches;
select count(*) from public.execution_batch_items;
select count(*) from public.execution_artifacts;
select count(*) from public.worker_registry;
```

## Smoke Setelah Restore

```text
1. Login ke environment restore.
2. Buka dashboard.
3. Buka daftar test scenario.
4. Buka riwayat eksekusi.
5. Jika worker restore disiapkan, jalankan satu smoke test kecil.
6. Catat hasil di Reliability -> Record Evidence dengan check_type backup_restore_drill.
```

## Worker Restart

```bash
sudo systemctl restart playwright-worker
sudo systemctl restart playwright-worker-remote-api
pm2 restart auto-scenario-worker final-review-worker project-runtime-url-audit-cleanup
```

Verifikasi:

```bash
sudo systemctl status playwright-worker --no-pager
sudo systemctl status playwright-worker-remote-api --no-pager
pm2 list
curl -fsS http://127.0.0.1:8787/healthz
```

## Cutover Warning

```text
Production cutover hanya boleh dilakukan setelah:
- backup terbaru tervalidasi
- restore target lolos smoke
- maintenance window diset
- rollback plan tersedia
- stakeholder menyetujui downtime/risk
```

Jangan hapus database lama langsung setelah cutover.
