export function TestCasesPageLoading() {
  return (
    <div className="qa-scenarios-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Daftar test scenario</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Daftar test scenario</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Memuat halaman daftar scenario...
          </p>
        </div>
      </div>

      <div className="qa-scenarios-summary-grid">
        {[0, 1, 2, 3].map((item) => (
          <article key={item} className="qa-scenarios-summary-card">
            <div className="qa-scenarios-summary-value">--</div>
            <div className="qa-scenarios-summary-label">Memuat</div>
          </article>
        ))}
      </div>

      <div className="qa-history-list-shell">
        <div className="qa-scenarios-empty-row">Menyiapkan daftar scenario...</div>
      </div>
    </div>
  );
}
