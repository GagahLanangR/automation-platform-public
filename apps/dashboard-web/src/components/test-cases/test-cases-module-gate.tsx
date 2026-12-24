'use client';

export type TestCasesModuleGateProps = {
  modules: string[];
  modulesLoading: boolean;
  loadError: string;
  onPickModule: (module: string) => void;
  onClose?: () => void;
};

export function TestCasesModuleGate({
  modules,
  modulesLoading,
  loadError,
  onPickModule,
  onClose,
}: TestCasesModuleGateProps) {
  return (
    <div className="qa-scenario-gate">
      <div className="qa-scenario-gate-card">
        <div className="qa-scenario-gate-kicker" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Module Gate</span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pilih module"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 0 0 8px', lineHeight: 1, fontSize: '18px', color: 'inherit', opacity: 0.6 }}
            >
              ✕
            </button>
          )}
        </div>
        <h2 className="qa-scenario-gate-title">
          Pilih module sebelum memuat daftar test scenario
        </h2>
        <p className="qa-scenario-gate-copy">
          Halaman ini tetap mengikuti alur existing: pilih module dulu, lalu review
          skenario per halaman agar load tetap ringan walau workspace besar.
        </p>

        {modulesLoading ? (
          <div className="qa-scenario-gate-state">Memuat daftar module...</div>
        ) : loadError ? (
          <div className="qa-scenario-gate-state is-error">{loadError}</div>
        ) : modules.length === 0 ? (
          <div className="qa-scenario-gate-state">
            Belum ada module yang bisa dipilih.
          </div>
        ) : (
          <div className="qa-scenario-gate-grid">
            {modules.map((module) => (
              <button
                key={module}
                type="button"
                onClick={() => onPickModule(module)}
                className="qa-scenario-gate-option"
              >
                <div className="qa-scenario-gate-option-title">{module}</div>
                <div className="qa-scenario-gate-option-copy">
                  Lihat scenario di module ini
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
