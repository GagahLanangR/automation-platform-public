-- 20260414_seed_newproject_contract_v1.sql
-- Seed active project data contract version for newproject (idempotent).

begin;

do $$
declare
  v_contract_id uuid;
  v_version_id uuid;
  v_schema jsonb;
begin
  v_schema := jsonb_build_object(
    'fields',
    jsonb_build_array(
      jsonb_build_object(
        'field_key', 'test_field',
        'field_type', 'text',
        'required', false,
        'default_value', 'hello_world',
        'example_value', 'hello_world',
        'description', 'Dummy test marker for payload-native pilot'
      ),
      jsonb_build_object(
        'field_key', 'browser',
        'field_type', 'text',
        'required', false,
        'default_value', 'chromium',
        'example_value', 'chromium',
        'description', 'Browser for worker runtime'
      ),
      jsonb_build_object(
        'field_key', 'env',
        'field_type', 'text',
        'required', false,
        'default_value', 'demo',
        'example_value', 'demo',
        'description', 'Runtime environment code'
      )
    ),
    'default_env', 'demo',
    'default_browser', 'chromium',
    'default_headless', true
  );

  insert into public.project_data_contracts (
    project_key,
    status,
    created_at,
    updated_at
  )
  values (
    'newproject',
    'active',
    now(),
    now()
  )
  on conflict (project_key) do nothing
  returning id into v_contract_id;

  if v_contract_id is null then
    select id
      into v_contract_id
    from public.project_data_contracts
    where project_key = 'newproject'
    limit 1;
  end if;

  if v_contract_id is null then
    raise exception 'Unable to resolve contract id for project_key=newproject';
  end if;

  insert into public.project_data_contract_versions (
    contract_id,
    version_no,
    schema_json,
    is_active,
    created_by,
    created_at
  )
  values (
    v_contract_id,
    1,
    v_schema,
    true,
    'migration_20260414_seed_newproject_contract_v1',
    now()
  )
  on conflict (contract_id, version_no) do nothing
  returning id into v_version_id;

  if v_version_id is null then
    select id
      into v_version_id
    from public.project_data_contract_versions
    where contract_id = v_contract_id
      and version_no = 1
    limit 1;
  end if;

  if v_version_id is null then
    raise exception 'Unable to resolve contract version id for project_key=newproject version_no=1';
  end if;

  update public.project_data_contract_versions
  set is_active = (id = v_version_id)
  where contract_id = v_contract_id
    and is_active is distinct from (id = v_version_id);

  update public.project_data_contracts
  set active_version_id = v_version_id,
      status = 'active',
      updated_at = now()
  where id = v_contract_id
    and (
      active_version_id is distinct from v_version_id
      or status <> 'active'
    );
end $$;

commit;

-- SELECT pdc.project_key, pdcv.version_no, pdcv.is_active, pdcv.schema_json
-- FROM project_data_contracts pdc
-- JOIN project_data_contract_versions pdcv ON pdcv.id = pdc.active_version_id
-- WHERE pdc.project_key = 'newproject';
-- Expected: 1 row, is_active = true, schema_json berisi fields array
