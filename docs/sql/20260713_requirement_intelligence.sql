begin;

-- ============================================================================
-- Requirement Intelligence + Traceability + Bank TC (Fase 1 MVP)
-- Rencana: docs/requirement-intelligence-plan.md (ikuti §0 — keputusan final)
--
-- Catatan arsitektur:
--  - Dokumen sumber EPHEMERAL: tidak ada tabel dokumen; hanya hasil yang disimpan
--    (requirements/AC/test case/bank) plus source_excerpt (kutipan kecil).
--  - Scoping multi-tenant di application layer (workspace_code + project_code
--    difilter di tiap query) — tanpa RLS; koneksi postgres.js memakai satu role.
-- ============================================================================

-- Setiap eksekusi AI (ekstraksi / generate test case) — audit + biaya.
-- Baris ini DIPERTAHANKAN saat hasilnya di-discard (statistik biaya).
create table if not exists public.requirement_extraction_jobs (
  id             uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code   text not null,
  job_kind       text not null check (job_kind in ('extract', 'generate_testcases', 'critic')),
  complexity     text check (complexity in ('simple', 'complex')),
  module         text,
  model          text,
  status         text not null default 'running' check (status in ('running', 'done', 'error')),
  tokens_input   integer,
  tokens_output  integer,
  cost_est       numeric(12, 4),
  error          text,
  created_by     text,
  created_at     timestamptz not null default now(),
  finished_at    timestamptz
);
create index if not exists ix_req_jobs_ws_project
  on public.requirement_extraction_jobs (workspace_code, project_code, created_at desc);

-- Requirement hasil ekstraksi. source_excerpt = kutipan HARFIAH dari teks sumber
-- (anti-halusinasi; dokumen aslinya tidak disimpan).
create table if not exists public.requirements (
  id             uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  project_code   text not null,
  job_id         uuid references public.requirement_extraction_jobs(id) on delete set null,
  req_key        text,
  title          text not null,
  description    text,
  type           text check (type in ('functional', 'nfr', 'risk', 'edge', 'dependency')),
  priority       text check (priority in ('High', 'Medium', 'Low')),
  source_excerpt text,
  review_status  text not null default 'ai_suggested'
                 check (review_status in ('ai_suggested', 'confirmed', 'rejected')),
  created_by     text,
  created_at     timestamptz not null default now()
);
create index if not exists ix_requirements_ws_project
  on public.requirements (workspace_code, project_code, created_at desc);
create index if not exists ix_requirements_job on public.requirements (job_id);

create table if not exists public.acceptance_criteria (
  id             uuid primary key default gen_random_uuid(),
  workspace_code text not null,
  requirement_id uuid not null references public.requirements(id) on delete cascade,
  ac_key         text,
  statement      text not null,
  type           text check (type in ('positive', 'negative', 'edge', 'boundary', 'security', 'integration')),
  review_status  text not null default 'ai_suggested'
                 check (review_status in ('ai_suggested', 'confirmed', 'rejected')),
  created_at     timestamptz not null default now()
);
create index if not exists ix_ac_requirement on public.acceptance_criteria (requirement_id);

-- Test case hasil generate, tertaut ke AC (traceability).
create table if not exists public.requirement_test_cases (
  id                     uuid primary key default gen_random_uuid(),
  workspace_code         text not null,
  project_code           text not null,
  acceptance_criteria_id uuid references public.acceptance_criteria(id) on delete cascade,
  job_id                 uuid references public.requirement_extraction_jobs(id) on delete set null,
  tc_code                text,
  title                  text not null,
  preconditions          text,
  steps                  jsonb,
  test_data              text,
  expected_result        text,
  type                   text check (type in ('positive', 'negative', 'edge', 'boundary', 'security', 'integration')),
  priority               text check (priority in ('High', 'Medium', 'Low')),
  review_status          text not null default 'ai_suggested'
                         check (review_status in ('ai_suggested', 'confirmed', 'rejected')),
  created_at             timestamptz not null default now()
);
create index if not exists ix_req_tc_ac on public.requirement_test_cases (acceptance_criteria_id);
create index if not exists ix_req_tc_ws_project
  on public.requirement_test_cases (workspace_code, project_code, created_at desc);

-- Traceability AC ↔ scenario automation (dipakai Fase 3; skema disiapkan sekarang).
create table if not exists public.requirement_scenario_links (
  id                     uuid primary key default gen_random_uuid(),
  workspace_code         text not null,
  acceptance_criteria_id uuid not null references public.acceptance_criteria(id) on delete cascade,
  scenario_id            uuid not null,
  link_type              text not null default 'covers' check (link_type in ('covers', 'partial')),
  created_by             text,
  created_at             timestamptz not null default now(),
  unique (acceptance_criteria_id, scenario_id)
);
create index if not exists ix_req_links_scenario on public.requirement_scenario_links (scenario_id);

-- Bank TC: pustaka test case reusable per project. Diisi dari (a) promote test case
-- yang di-confirm (source='generated', tertelusur via source_test_case_id) dan
-- (b) import Excel/CSV (source='imported'). Dedup by (module,title) case-insensitive.
create table if not exists public.test_case_bank (
  id                  uuid primary key default gen_random_uuid(),
  workspace_code      text not null,
  project_code        text not null,
  module              text,
  title               text not null,
  preconditions       text,
  steps               jsonb,
  test_data           text,
  expected_result     text,
  type                text,
  priority            text,
  tags                text[],
  source              text not null default 'generated' check (source in ('generated', 'imported')),
  source_test_case_id uuid,
  created_by          text,
  created_at          timestamptz not null default now()
);
create index if not exists ix_bank_ws_project
  on public.test_case_bank (workspace_code, project_code, created_at desc);
create index if not exists ix_bank_module_lower on public.test_case_bank (lower(module));
create index if not exists ix_bank_title_lower on public.test_case_bank (lower(title));

commit;

-- VERIFIKASI:
-- select table_name from information_schema.tables
-- where table_schema = 'public' and table_name in (
--   'requirement_extraction_jobs', 'requirements', 'acceptance_criteria',
--   'requirement_test_cases', 'requirement_scenario_links', 'test_case_bank'
-- ) order by table_name;   -- expected: 6 baris
