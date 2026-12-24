export default function SuperAdminDashboardPage() {
  return (
    <main className="min-h-screen bg-gray-50 p-6 text-gray-950">
      <section className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-4xl flex-col justify-center">
        <div className="rounded-xl border border-gray-200 bg-white p-8 shadow-xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-gray-500">
            Super Admin
          </p>
          <h1 className="mt-3 text-3xl font-bold">Akses Super Admin aktif.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-gray-600">
            Session superadmin berhasil dibuat. Gunakan menu operasional di bawah
            untuk mengelola workspace, akun terdaftar, quota, dan status operasional
            platform.
          </p>

          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <a
              className="group rounded-lg border border-gray-200 px-4 py-4 text-sm transition hover:border-gray-950 hover:bg-gray-950 hover:text-white"
              href="/super-admin-control-center"
            >
              <span className="block font-semibold">Control Center</span>
              <span className="mt-1 block text-xs text-gray-500 group-hover:text-gray-200">
                Operasional platform, quota, cache, worker, dan workspace.
              </span>
            </a>
            <a
              className="group rounded-lg border border-gray-200 px-4 py-4 text-sm transition hover:border-gray-950 hover:bg-gray-950 hover:text-white"
              href="/workspace-management"
            >
              <span className="block font-semibold">Workspace</span>
              <span className="mt-1 block text-xs text-gray-500 group-hover:text-gray-200">
                Buat, aktifkan, nonaktifkan, dan pilih workspace target.
              </span>
            </a>
            <a
              className="group rounded-lg border border-gray-200 px-4 py-4 text-sm transition hover:border-gray-950 hover:bg-gray-950 hover:text-white"
              href="/user-management"
            >
              <span className="block font-semibold">Akun Terdaftar</span>
              <span className="mt-1 block text-xs text-gray-500 group-hover:text-gray-200">
                Kontrol user lintas workspace: role, status aktif, reset password,
                dan revoke session.
              </span>
            </a>
            <a
              className="group rounded-lg border border-gray-200 px-4 py-4 text-sm transition hover:border-gray-950 hover:bg-gray-950 hover:text-white"
              href="/system-parameters"
            >
              <span className="block font-semibold">System Parameters</span>
              <span className="mt-1 block text-xs text-gray-500 group-hover:text-gray-200">
                Kelola konfigurasi global yang boleh diubah dari UI.
              </span>
            </a>
            <a
              className="group rounded-lg border border-gray-200 px-4 py-4 text-sm transition hover:border-gray-950 hover:bg-gray-950 hover:text-white"
              href="/worker-queue-monitor"
            >
              <span className="block font-semibold">Worker & Queue</span>
              <span className="mt-1 block text-xs text-gray-500 group-hover:text-gray-200">
                Pantau antrean, status validasi, dan sinyal eksekusi.
              </span>
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
