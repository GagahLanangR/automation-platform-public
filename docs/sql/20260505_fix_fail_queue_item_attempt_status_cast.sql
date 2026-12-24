-- MVP 10 hotfix: fail_queue_item_for_retry enum cast.
-- Safe to run repeatedly. Fixes queue-paused retry/wait path on DBs where
-- execution_item_attempts.attempt_status is the public.attempt_status enum.

create or replace function public.fail_queue_item_for_retry(
  p_queue_item_id uuid,
  p_lock_token uuid,
  p_error_message text,
  p_error_payload jsonb default '{}'::jsonb,
  p_retry_delay_seconds integer default 60,
  p_worker_name text default null::text
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_item public.execution_queue_items;
  v_target_queue_status public.queue_status;
  v_target_item_status public.batch_item_status;
  v_finished_at timestamptz := now();
begin
  v_item := public.assert_queue_claim(p_queue_item_id, p_lock_token, p_worker_name);

  v_target_queue_status := case
    when v_item.attempt_count >= v_item.max_attempts then 'dead_letter'::public.queue_status
    else 'retry_wait'::public.queue_status
  end;

  v_target_item_status := case
    when v_item.attempt_count >= v_item.max_attempts then 'error'::public.batch_item_status
    else 'pending'::public.batch_item_status
  end;

  update public.execution_queue_items
     set queue_status      = v_target_queue_status,
         next_retry_at     = case when v_target_queue_status = 'dead_letter'::public.queue_status
                                  then null
                                  else v_finished_at + make_interval(secs => p_retry_delay_seconds)
                             end,
         heartbeat_at      = v_finished_at,
         lock_token        = null,
         lock_acquired_at  = null,
         lock_expires_at   = null,
         updated_at        = v_finished_at
   where id = v_item.id;

  update public.execution_batch_items
     set item_status       = v_target_item_status,
         error_summary     = p_error_message,
         last_worker_name  = coalesce(p_worker_name, last_worker_name),
         attempt_count     = greatest(attempt_count, v_item.attempt_count),
         finished_at       = case when v_target_item_status = 'error'::public.batch_item_status
                                  then v_finished_at
                                  else finished_at
                             end,
         updated_at        = v_finished_at
   where id = v_item.batch_item_id;

  update public.execution_item_attempts
     set attempt_status    = case when v_target_item_status = 'error'::public.batch_item_status
                                  then 'error'::public.attempt_status
                                  else 'failed'::public.attempt_status
                             end,
         finished_at       = v_finished_at,
         error_message     = p_error_message,
         error_payload     = coalesce(p_error_payload, '{}'::jsonb)
   where queue_item_id = v_item.id
     and attempt_no = v_item.attempt_count;

  insert into public.execution_events
    (batch_id, batch_item_id, queue_item_id, event_type, worker_name, payload)
  values (
    v_item.batch_id,
    v_item.batch_item_id,
    v_item.id,
    case
      when v_target_queue_status = 'dead_letter'::public.queue_status then 'queue.dead_letter'
      else 'queue.retry_wait'
    end,
    p_worker_name,
    jsonb_build_object(
      'attempt_count', v_item.attempt_count,
      'max_attempts', v_item.max_attempts,
      'retry_delay_seconds', p_retry_delay_seconds,
      'error_message', p_error_message
    )
  );
end;
$$;

comment on function public.fail_queue_item_for_retry(
  uuid,
  uuid,
  text,
  jsonb,
  integer,
  text
) is 'Moves a failed queue item to retry wait or dead letter. MVP 10 hotfix casts attempt_status CASE branches to public.attempt_status.';
