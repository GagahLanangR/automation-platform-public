# Create Scenarios Quality Guard (Non-AI, Deterministic)

## Tujuan
- Menambah guard kualitas minimum untuk jalur `Manual Fast Path`.
- Rule bersifat deterministic, ringan, dan tidak bergantung AI.
- Guard dipakai sebelum write manual draft (`Apply Page Draft`, `Apply Test Draft`).

## Lokasi Module
- `apps/dashboard-web/src/lib/create-scenarios/quality-guard/`
  - `types.ts`
  - `manual-draft-quality.ts`
  - `manual-apply-gate.ts`
  - `index.ts`

## Tipe Utama
- `severity`: `info | warning | blocking`
- `finding`: `{ ruleId, severity, message, details? }`
- `report status`: `pass | warn | block`

## Rule Manual Page Draft
Evaluator: `evaluateManualPageDraftQuality`

- `blocking`
  - page class name valid
  - page method naming valid (snake_case)
  - target file path valid (`pages/*.py`)
  - tidak ada `TODO/FIXME`
- `warning`
  - selector tidak semuanya CSS rapuh (jika semua selector rapuh -> warning)

## Rule Manual Test Draft
Evaluator: `evaluateManualTestDraftQuality`

- `blocking`
  - test function name valid (`test_<snake_case>`)
  - ada minimal satu assertion bermakna
  - target file path valid (`tests/*.py`)
  - tidak ada `TODO/FIXME`
  - import dan page usage tidak kosong

## Integrasi Saat Ini
- `Apply Page Draft`
  - status `block` -> write dibatalkan.
  - status `warn` -> tetap boleh write, warning ditampilkan di confirmation modal.
  - UI Step 6 menampilkan summary + temuan utama (maksimal 3) agar user tahu apa yang perlu diperbaiki.
- `Apply Test Draft` (saat AI test review di-skip)
  - status `block` -> write dibatalkan.
  - status `warn` -> tetap boleh write, warning ditampilkan di confirmation modal.
  - UI Step 6 menampilkan summary + temuan utama (maksimal 3).

## Manual Apply Gate (Integration Helper)
Helper: `resolveManualApplyGate`

Tujuan:
- menyatukan keputusan integrasi `block/warn/pass` sebelum write manual.
- menghindari duplikasi logic di flow apply page dan apply test.

Output helper:
- `allowWrite` -> `false` jika `block`
- `blockMessage` -> pesan user-friendly saat diblokir
- `modalWarning` -> warning ringkas untuk confirmation modal jika `warn`

Dengan helper ini, jalur manual tetap deterministik dan lebih mudah dites.

## Catatan
- Guard ini sengaja sederhana dan konservatif untuk MVP.
- Module siap direuse ke server-side apply guard di fase berikutnya.
