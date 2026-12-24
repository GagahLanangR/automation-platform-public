begin;

-- Create Scenarios V2 — Auth Profiles (F1 Authenticated Scanning).
--
-- Satu project bisa punya beberapa auth profile (mis. admin/member). Setiap
-- profile menyimpan Playwright storage_state (cookies + localStorage) hasil
-- login yang direkam sekali via worker, TERENKRIPSI dengan envelope AES-256-GCM
-- yang sama dengan Project Test Data secrets (PROJECT_TEST_DATA_SECRET_KEY).
-- Kredensial login TIDAK PERNAH disimpan di tabel ini — hanya sesi hasilnya.

create table if not exists public.v2_auth_profiles (
    id                      uuid primary key default gen_random_uuid(),
    workspace_code          text not null,
    project_code            text not null,
    profile_name            text not null,
    login_url               text not null,
    -- Envelope terenkripsi { version, algorithm, keyId, payload: { iv, tag, ciphertext } }
    storage_state_encrypted jsonb not null,
    -- Selector yang dipakai saat capture (untuk re-capture tanpa isi ulang form).
    capture_selectors       jsonb,
    status                  text not null default 'active',
    last_verified_at        timestamptz,
    created_by              text not null,
    updated_by              text not null,
    created_at              timestamptz not null default now(),
    updated_at              timestamptz not null default now(),
    constraint v2_auth_profiles_profile_name_unique
        unique (workspace_code, project_code, profile_name),
    constraint v2_auth_profiles_status_check
        check (status in ('active', 'expired', 'invalid'))
);

create index if not exists idx_v2_auth_profiles_workspace_project
    on public.v2_auth_profiles (workspace_code, project_code);

commit;
