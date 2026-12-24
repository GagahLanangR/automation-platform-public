-- Reference data for a new database. Apply once, after schema.sql. Contains no accounts.

begin;

insert into public.test_environments (environment_code, environment_name, is_production, sort_order) values
  ('staging_demo', 'Staging / Demo', false, 10),
  ('production', 'Production', true, 20)
on conflict (environment_code) do nothing;

insert into public.ai_model_pricing (provider, model, currency, input_usd_per_million, output_usd_per_million, status, updated_by, metadata_json)
values ('openai_compatible', 'gpt-4o', 'USD', 2.50000000, 10.00000000, 'active', 'migration', '{"seed": true, "source": "20260526_ai_model_pricing"}') on conflict do nothing;

insert into public.ai_model_pricing (provider, model, currency, input_usd_per_million, output_usd_per_million, status, updated_by, metadata_json)
values ('openai_compatible', 'gpt-4.1-nano', 'USD', 0.10000000, 0.40000000, 'active', 'migration', '{"seed": true, "source": "20260526_ai_model_pricing"}') on conflict do nothing;

insert into public.ai_model_pricing (provider, model, currency, input_usd_per_million, output_usd_per_million, status, updated_by, metadata_json)
values ('openai_compatible', 'gpt-4o-mini', 'USD', 0.15000000, 0.60000000, 'active', 'migration', '{"seed": true, "source": "20260526_ai_model_pricing"}') on conflict do nothing;

insert into public.ai_model_pricing (provider, model, currency, input_usd_per_million, output_usd_per_million, status, updated_by, metadata_json)
values ('openai_compatible', 'gpt-4.1-mini', 'USD', 0.40000000, 1.60000000, 'active', 'migration', '{"seed": true, "source": "20260526_ai_model_pricing"}') on conflict do nothing;

insert into public.ai_usage_budget_policies (status, daily_request_warning_limit, monthly_request_warning_limit, daily_token_warning_limit, monthly_token_warning_limit, daily_cost_warning_micro_usd, monthly_cost_warning_micro_usd, alert_severity, metadata_json)
values ('active', 100, 1500, 500000, 10000000, 1000000, 20000000, 'warning', '{"note": "Global policy placeholder. Fill thresholds when budget alerts are needed.", "source": "20260526_ai_budget_guard"}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('screenshot', 30, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('trace_zip', 14, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('video', 7, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('html_report', 30, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('capture_pdf', 30, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('pytest_output', 30, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('console_log', 14, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('network_log', 14, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('raw_worker_log', 14, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('artifact_manifest', 30, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('other', 30, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.artifact_retention_policies (artifact_type, retention_days, cleanup_enabled, delete_mode, updated_by, metadata_json)
values ('all', 30, false, 'metadata_and_object', 'mvp11_seed', '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md", "default_enabled": false}') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('artifact_manifest_enabled', 'MVP 2 artifact manifest write/read path.', false, false, 0, '{"mvp": "2", "source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp2_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('artifact_offload_enabled', 'MVP 3 secure artifact offload and authorized download path.', false, false, 0, '{"mvp": "3", "source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp1_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('admin_queue_observability_enabled', 'Queue observability surfaces for Admin/Super Admin.', false, false, 0, '{"source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp1_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('worker_heartbeat_v2_enabled', 'Worker heartbeat v2 and registry based worker health.', false, false, 0, '{"source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp1_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('queue_admin_actions_enabled', 'Admin queue controls such as retry/cancel/requeue.', false, false, 0, '{"source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp1_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('execution_history_aggregate_enabled', 'Execution history aggregate/read model path.', false, false, 0, '{"source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp1_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('super_admin_control_center_enabled', 'Super Admin control center and operational plane.', false, false, 0, '{"source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp1_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('artifact_retention_cleanup_enabled', 'Retention and cleanup jobs for stored execution artifacts.', false, false, 0, '{"mvp": "11", "source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp1_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('self_healing_auto_apply_enabled', 'Workspace allowlist for AI Fix controlled auto-heal. Env SELF_HEALING_AUTO_APPLY_ENABLED remains the global kill switch.', false, false, 0, '{"phase": "5", "source": "ai-fix-multi-file-repair-blueprint.md", "control": "db_workspace_allowlist"}', 'mvp1_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('admin_operability_dashboard_enabled', 'MVP 7 read-only Admin Operability Dashboard surface.', false, false, 0, '{"mvp": "7", "source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp7_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('reliability_dashboard_enabled', 'MVP 12 reliability, DR, and sale readiness dashboard/read API.', false, false, 0, '{"mvp": "12", "source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp12_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('audit_export_enabled', 'MVP 12 workspace-scoped audit CSV export.', false, false, 0, '{"mvp": "12", "source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp12_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('workspace_onboarding_checklist_enabled', 'MVP 12 workspace onboarding checklist surface.', false, false, 0, '{"mvp": "12", "source": "automation_platform_enterprise_blueprint_final.md"}', 'mvp12_seed') on conflict do nothing;

insert into public.feature_flags (flag_key, description, global_enabled, enabled, rollout_percentage, metadata_json, updated_by)
values ('test_suites_enabled', 'Saved Test Suites page and smoke suite API rollout.', false, false, 0, '{"mvp": "STS-1", "source": "saved-smoke-test-suite-blueprint.md"}', 'sts1_seed') on conflict do nothing;

insert into public.subscription_plans (plan_code, display_name, description, max_monthly_runs, max_parallel_runs, max_storage_bytes, retention_days_override, is_self_signup_enabled, metadata_json)
values ('free', 'Free Plan', 'Self-service starter plan for small QA teams validating first automation workflows.', 30, 1, 1073741824, 14, true, '{"source": "20260524_free_plan_registration", "audience": "self_signup", "no_credit_card_required": true}') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('capture.storage_backend', 'Capture Storage Backend', 'global', '', '', '"local_disk"', 'enum', 'active', 'next_run', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('capture.cleanup_schedule', 'Capture Cleanup Schedule', 'global', '', '', '"weekly"', 'enum', 'active', 'next_run', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('run.headless', 'Headless Browser Mode', 'global', '', '', 'true', 'boolean', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('run.browser', 'Default Browser', 'global', '', '', '"chromium"', 'string', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('run.input_mode', 'Default Input Mode', 'global', '', '', '"auto"', 'string', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('queue.retry_delay_seconds', 'Retry Delay Seconds', 'global', '', '', '60', 'number', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ui.estimated_minutes_per_scenario', 'Estimated Minutes Per Scenario', 'global', '', '', '2.5', 'number', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('capture.cleanup_mode', 'Capture Cleanup Mode', 'global', '', '', '"hybrid"', 'enum', 'active', 'next_run', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('capture.cleanup_hour_local', 'Capture Cleanup Hour (Local)', 'global', '', '', '"02:00"', 'enum', 'active', 'next_run', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('project.base_url', 'Project Base URL (Create Scenarios)', 'global', '', '', '""', 'string', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.create_scenarios_model', 'Create Scenarios AI model', 'global', '', '', '""', 'string', 'inactive', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.create_scenarios_enabled', 'Create Scenarios AI enabled', 'global', '', '', 'true', 'boolean', 'active', 'immediate', false, 'migration', 'migration') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.edit_mini_assist_enabled', 'Tanya AI enabled', 'global', '', '', 'true', 'boolean', 'active', 'immediate', false, 'migration', 'migration') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.endpoint', 'AI endpoint', 'global', '', '', '""', 'string', 'inactive', 'immediate', false, 'migration', 'migration') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.api_key', 'AI API key', 'global', '', '', '""', 'string', 'inactive', 'immediate', true, 'migration', 'migration') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.timeout_ms', 'AI timeout ms', 'global', '', '', '0', 'number', 'inactive', 'immediate', false, 'migration', 'migration') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.max_retries', 'AI max retries', 'global', '', '', '0', 'number', 'inactive', 'immediate', false, 'migration', 'migration') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.retry_delay_ms', 'AI retry delay ms', 'global', '', '', '0', 'number', 'inactive', 'immediate', false, 'migration', 'migration') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.auto_repair_daily_quota', 'Auto-Repair: Quota Harian per Workspace', 'global', '', '', '10', 'number', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.v2_autofix_loop_enabled', 'Create Scenarios V2: Auto-Fix Loop Aktif', 'global', '', '', 'false', 'boolean', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.v2_autofix_daily_quota', 'Create Scenarios V2: Kuota Auto-Fix Loop Harian', 'global', '', '', '20', 'number', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

insert into public.system_parameters (parameter_key, label, scope_type, module_code, project_key, value_json, value_type, status, apply_mode, is_secret, created_by, updated_by)
values ('ai.v2_autofix_max_iterations', 'Create Scenarios V2: Default Maks Iterasi Auto-Fix', 'global', '', '', '3', 'number', 'active', 'immediate', false, 'system', 'system') on conflict do nothing;

commit;
