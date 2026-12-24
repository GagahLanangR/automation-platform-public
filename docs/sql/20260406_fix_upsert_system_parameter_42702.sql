-- 20260406_fix_upsert_system_parameter_42702.sql
-- Fix ambiguity error:
-- code=42702, column reference "parameter_key" is ambiguous
-- Root cause: unqualified column references inside PL/pgSQL function with RETURNS TABLE output variables.

begin;

create or replace function public.upsert_system_parameter(
    p_parameter_key text,
    p_label text,
    p_scope_type text,
    p_module_code text default null,
    p_project_key text default null,
    p_value_json jsonb default null,
    p_value_type text default null,
    p_status text default 'active',
    p_apply_mode text default 'immediate',
    p_is_secret boolean default false,
    p_updated_by text default null,
    p_change_reason text default null
)
returns table (
    id bigint,
    parameter_key text,
    label text,
    scope_type text,
    module_code text,
    project_key text,
    value_json jsonb,
    value_type text,
    status text,
    apply_mode text,
    is_secret boolean,
    updated_by text,
    updated_at timestamptz
)
language plpgsql
as $$
declare
    v_key text;
    v_label text;
    v_scope text;
    v_module text;
    v_project text;
    v_status text;
    v_apply_mode text;
    v_updated_by text;
    v_existing public.system_parameters%rowtype;
    v_saved public.system_parameters%rowtype;
    v_json_text text;
begin
    v_key := lower(trim(coalesce(p_parameter_key, '')));
    v_label := trim(coalesce(p_label, ''));
    v_scope := lower(trim(coalesce(p_scope_type, 'global')));
    v_module := trim(coalesce(p_module_code, ''));
    v_project := trim(coalesce(p_project_key, ''));
    v_status := lower(trim(coalesce(p_status, 'active')));
    v_apply_mode := lower(trim(coalesce(p_apply_mode, 'immediate')));
    v_updated_by := nullif(trim(coalesce(p_updated_by, '')), '');

    if v_key = '' then
        raise exception 'parameter_key is required';
    end if;

    if v_label = '' then
        v_label := v_key;
    end if;

    if p_value_json is null then
        raise exception 'value_json is required';
    end if;

    if p_value_type is null or trim(p_value_type) = '' then
        if jsonb_typeof(p_value_json) = 'boolean' then
            p_value_type := 'boolean';
        elsif jsonb_typeof(p_value_json) = 'number' then
            p_value_type := 'number';
        elsif jsonb_typeof(p_value_json) = 'string' then
            p_value_type := 'string';
        else
            p_value_type := 'json';
        end if;
    else
        p_value_type := lower(trim(p_value_type));
    end if;

    if p_value_type not in ('boolean', 'number', 'string', 'json', 'enum') then
        raise exception 'invalid value_type: %', p_value_type;
    end if;


    if p_value_type = 'boolean' and jsonb_typeof(p_value_json) = 'string' then
        v_json_text := lower(trim(both '"' from p_value_json::text));
        if v_json_text in ('true', 'false') then
            p_value_json := to_jsonb(v_json_text::boolean);
        end if;
    end if;
    if p_value_type = 'boolean' and jsonb_typeof(p_value_json) <> 'boolean' then
        raise exception 'value_json must be boolean when value_type=boolean';
    end if;

    if p_value_type = 'number' and jsonb_typeof(p_value_json) <> 'number' then
        raise exception 'value_json must be number when value_type=number';
    end if;

    if p_value_type in ('string', 'enum') and jsonb_typeof(p_value_json) <> 'string' then
        raise exception 'value_json must be string when value_type=%', p_value_type;
    end if;

    if p_value_type = 'json' and jsonb_typeof(p_value_json) not in ('object', 'array') then
        raise exception 'value_json must be object/array when value_type=json';
    end if;

    if v_scope not in ('global', 'module', 'project') then
        raise exception 'invalid scope_type: %', v_scope;
    end if;

    if v_status not in ('active', 'inactive') then
        raise exception 'invalid status: %', v_status;
    end if;

    if v_apply_mode not in ('immediate', 'next_run') then
        raise exception 'invalid apply_mode: %', v_apply_mode;
    end if;

    if v_scope = 'global' then
        v_module := '';
        v_project := '';
    elsif v_scope = 'module' then
        if v_module = '' then
            raise exception 'module scope requires module_code';
        end if;
        v_project := '';
    elsif v_scope = 'project' then
        if v_project = '' then
            raise exception 'project scope requires project_key';
        end if;
    end if;

    select sp.*
      into v_existing
      from public.system_parameters sp
     where sp.parameter_key = v_key
       and sp.scope_type = v_scope
       and sp.module_code = v_module
       and sp.project_key = v_project
     for update;

    insert into public.system_parameters (
        parameter_key,
        label,
        scope_type,
        module_code,
        project_key,
        value_json,
        value_type,
        status,
        apply_mode,
        is_secret,
        created_by,
        updated_by,
        updated_at
    )
    values (
        v_key,
        v_label,
        v_scope,
        v_module,
        v_project,
        p_value_json,
        p_value_type,
        v_status,
        v_apply_mode,
        coalesce(p_is_secret, false),
        v_updated_by,
        v_updated_by,
        now()
    )
    on conflict on constraint uq_system_parameters_scope
    do update
      set label = excluded.label,
          value_json = excluded.value_json,
          value_type = excluded.value_type,
          status = excluded.status,
          apply_mode = excluded.apply_mode,
          is_secret = excluded.is_secret,
          updated_by = excluded.updated_by,
          updated_at = now()
    returning * into v_saved;

    insert into public.system_parameter_audit_logs (
        parameter_id,
        parameter_key,
        scope_type,
        module_code,
        project_key,
        old_value_json,
        new_value_json,
        old_status,
        new_status,
        old_apply_mode,
        new_apply_mode,
        changed_by,
        change_reason,
        changed_at
    )
    values (
        v_saved.id,
        v_saved.parameter_key,
        v_saved.scope_type,
        v_saved.module_code,
        v_saved.project_key,
        v_existing.value_json,
        v_saved.value_json,
        v_existing.status,
        v_saved.status,
        v_existing.apply_mode,
        v_saved.apply_mode,
        v_updated_by,
        nullif(trim(coalesce(p_change_reason, '')), ''),
        now()
    );

    return query
    select
        v_saved.id,
        v_saved.parameter_key,
        v_saved.label,
        v_saved.scope_type,
        v_saved.module_code,
        v_saved.project_key,
        v_saved.value_json,
        v_saved.value_type,
        v_saved.status,
        v_saved.apply_mode,
        v_saved.is_secret,
        v_saved.updated_by,
        v_saved.updated_at;
end;
$$;

commit;
