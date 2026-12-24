-- 20260414_backfill_payload_native_batch_snapshot.sql
-- Helper additive untuk backfill execution_batch_items.test_data_snapshot khusus payload_native.
-- Helper ini hanya menyentuh batch item yang snapshot-nya kosong dan latest metadata input_mode='payload_native'.
-- Placeholder yang diisikan sengaja akan memicu fail-fast di conftest project baru
-- sampai data_rows nyata tersedia.

begin;

create or replace function public.backfill_payload_native_batch_snapshot(
  p_batch_id uuid
)
returns table (
  updated_items integer
)
language plpgsql
as $$
begin
  if p_batch_id is null then
    raise exception 'p_batch_id must not be null';
  end if;

  update public.execution_batch_items bi
  set test_data_snapshot = case
    when jsonb_typeof(sv.metadata -> 'data_payload') = 'object'
         and (sv.metadata -> 'data_payload') <> '{}'::jsonb then
      sv.metadata -> 'data_payload'
    else
      jsonb_build_object(
        'input_mode', 'payload_native',
        'browser', 'chromium',
        'headless', true,
        '__payload_native_placeholder', true,
        'data_rows', jsonb_build_array(jsonb_build_object())
      )
  end
  from public.test_scenarios s
  join lateral (
    select sv1.metadata
    from public.test_scenario_versions sv1
    where sv1.scenario_id = s.id
      and sv1.is_latest = true
    order by sv1.version_no desc
    limit 1
  ) sv on true
  where bi.batch_id = p_batch_id
    and bi.scenario_id = s.id
    and coalesce(bi.test_data_snapshot, '{}'::jsonb) = '{}'::jsonb
    and coalesce(sv.metadata ->> 'input_mode', '') = 'payload_native';

  get diagnostics updated_items = row_count;
  return next;
end;
$$;

commit;
