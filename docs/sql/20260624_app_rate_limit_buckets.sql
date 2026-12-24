-- Persistent rate limit buckets — replaces in-memory Map in mutation-guards.ts.
-- Atomic upsert pattern: survives server restarts and works across multiple instances.
-- Safe to run repeatedly.

begin;

create table if not exists public.app_rate_limit_buckets (
  bucket_key  text    primary key,
  count       integer not null default 1,
  reset_at    bigint  not null,
  updated_at  timestamptz not null default now()
);

create index if not exists idx_app_rate_limit_buckets_reset_at
  on public.app_rate_limit_buckets (reset_at);

create or replace function public.cleanup_app_rate_limit_buckets(
  p_before_epoch_ms bigint default null
)
returns integer
language plpgsql
as $$
declare
  cutoff bigint;
  deleted_count integer;
begin
  cutoff := coalesce(p_before_epoch_ms, (extract(epoch from now()) * 1000)::bigint);
  delete from public.app_rate_limit_buckets where reset_at < cutoff;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

comment on table public.app_rate_limit_buckets is
  'Persistent rate limit counters shared across all app instances. Rows auto-expire via reset_at; run cleanup_app_rate_limit_buckets() periodically.';

commit;
