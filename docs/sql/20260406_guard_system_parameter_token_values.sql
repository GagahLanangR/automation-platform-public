-- 20260406_guard_system_parameter_token_values.sql
-- Guard token-like system parameters so quoted payloads are normalized
-- and invalid values are rejected at database layer.

begin;

create or replace function public.normalize_token_system_parameters()
returns trigger
language plpgsql
as $$
declare
    v_scalar text;
begin
    if new.parameter_key in (
        'run.browser',
        'run.input_mode',
        'capture.storage_backend',
        'capture.cleanup_schedule',
        'capture.cleanup_mode',
        'capture.cleanup_hour_local'
    ) and jsonb_typeof(new.value_json) = 'string' then
        v_scalar := lower(
            regexp_replace(
                coalesce(new.value_json #>> '{}', ''),
                '^[\s"\\]+|[\s"\\]+$',
                '',
                'g'
            )
        );
        new.value_json := to_jsonb(v_scalar);
    end if;

    if new.parameter_key = 'run.browser' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('chromium', 'firefox', 'webkit') then
            raise exception 'run.browser invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'run.input_mode' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('auto', 'payload_native', 'excel_legacy') then
            raise exception 'run.input_mode invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'capture.storage_backend' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('local_disk', 's3', 'r2', 'blob') then
            raise exception 'capture.storage_backend invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'capture.cleanup_schedule' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('daily', 'weekly', 'monthly') then
            raise exception 'capture.cleanup_schedule invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'capture.cleanup_mode' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('hybrid', 'event_only', 'schedule_only') then
            raise exception 'capture.cleanup_mode invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'capture.cleanup_hour_local' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') !~ '^([01][0-9]|2[0-3]):([0-5][0-9])$' then
            raise exception 'capture.cleanup_hour_local invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    return new;
end;
$$;

drop trigger if exists trg_normalize_token_system_parameters on public.system_parameters;

create trigger trg_normalize_token_system_parameters
before insert or update on public.system_parameters
for each row
execute function public.normalize_token_system_parameters();

-- Normalize existing legacy rows once.
update public.system_parameters
set value_json = to_jsonb(
    lower(
      regexp_replace(
        coalesce(value_json #>> '{}', ''),
        '^[\s"\\]+|[\s"\\]+$',
        '',
        'g'
      )
    )
)
where parameter_key in (
    'run.browser',
    'run.input_mode',
    'capture.storage_backend',
    'capture.cleanup_schedule',
    'capture.cleanup_mode',
    'capture.cleanup_hour_local'
)
  and jsonb_typeof(value_json) = 'string';

commit;
