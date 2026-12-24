'use client';

export type TestCasesDeleteDialogProps = {
  scenarioName: string;
  isDeleting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function TestCasesDeleteDialog({
  scenarioName,
  isDeleting,
  onConfirm,
  onCancel,
}: TestCasesDeleteDialogProps) {
  return (
    <div className="qa-admin-modal-backdrop" role="dialog" aria-modal="true">
      <div className="qa-admin-modal-card max-w-md">
        <div className="qa-admin-modal-header">
          <h2 className="qa-admin-modal-title">Hapus scenario?</h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="qa-admin-modal-close"
            aria-label="Tutup"
          >
            ✕
          </button>
        </div>

        <div className="qa-admin-modal-body space-y-3">
          <p className="text-sm text-[var(--qa-text)]">
            Scenario berikut akan dipindahkan ke arsip dan tidak akan muncul di daftar:
          </p>
          <div className="rounded-xl border border-[var(--qa-rose-soft)] bg-[var(--qa-rose-soft)] px-4 py-3">
            <p className="text-sm font-semibold text-[var(--qa-rose-deep)]">{scenarioName}</p>
          </div>
          <p className="text-xs text-[var(--qa-text-light)]">
            Scenario dapat dipulihkan kembali oleh admin melalui halaman{' '}
            <span className="font-semibold">Kelola Scenario Terhapus</span>. Riwayat eksekusi tidak
            terpengaruh.
          </p>
        </div>

        <div className="qa-admin-modal-footer flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="qa-history-secondary-btn flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="flex-1 rounded-xl bg-[var(--qa-rose-deep)] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDeleting ? 'Menghapus...' : 'Ya, hapus scenario'}
          </button>
        </div>
      </div>
    </div>
  );
}
