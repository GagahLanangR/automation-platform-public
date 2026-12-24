# Create Scenarios Snapshot Store (P0)

Lokasi snapshot per project worker:

`apps/playwright-worker/projects/<projectCode>/.automation-platform/create-scenarios-snapshots/`

## Format Snapshot

Setiap file snapshot disimpan sebagai JSON, dengan field utama:

- `snapshotId`
- `projectCode`
- `targetFilePath`
- `createdAt`
- `actor` (`actorId`, `actorName`, `actorEmail`)
- `sourceAction`
- `reason`
- `content`
- `contentHash` (`sha256` dari `content`)
- `storageKey`
- `bytes`
- `metadata` (opsional)

## Aturan Safety

- Snapshot hanya dibuat untuk target whitelist:
  - `pages/*.py`
  - `tests/*.py`
  - `conftest.py`
- Snapshot hanya dibuat jika file target sudah ada (overwrite flow).
- Restore wajib validasi path whitelist dan path traversal guard.
- Restore bisa diaktifkan dengan validasi syntax Python sebelum write.
- Cleanup snapshot lama per file default menyimpan maksimal 10 snapshot terbaru.

## Troubleshooting

- Restore gagal karena snapshot tidak ditemukan:
  - pastikan `snapshotId` berasal dari target file yang sama.
- Restore gagal karena syntax:
  - validasi syntax restore aktif; periksa detail error syntax.
- Tidak ada snapshot saat overwrite:
  - pastikan opsi `createSnapshotBeforeOverwrite` aktif.
