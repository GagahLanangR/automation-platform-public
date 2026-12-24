export type CreateScenariosErrorContext =
  | 'auto_scenario_plan'
  | 'auto_scenario_code'
  | 'apply_draft'
  | 'queued_validation_submit'
  | 'queued_validation_status'
  | 'local_validation'
  | 'save_scenario'
  | 'runtime_url'
  | 'generic';

export interface CreateScenariosActionableError {
  title: string;
  message: string;
  nextAction: string;
  technicalDetail?: string;
}

interface ErrorCopyRule {
  test: RegExp;
  build: (input: { detail: string; context: CreateScenariosErrorContext }) => Omit<
    CreateScenariosActionableError,
    'technicalDetail'
  >;
}

function normalizeDetail(error: unknown): string {
  if (error instanceof Error) return error.message.trim();
  if (typeof error === 'string') return error.trim();
  if (error && typeof error === 'object') {
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeMessage === 'string') return maybeMessage.trim();
  }
  return '';
}

function contextAction(context: CreateScenariosErrorContext): string {
  if (context === 'auto_scenario_plan') {
    return 'Klik Buat rencana test lagi. Jika masih gagal, cek koneksi AI dan coba sederhanakan tujuan scenario.';
  }
  if (context === 'auto_scenario_code') {
    return 'Klik Buat draft test lagi. Draft belum disimpan sampai proses ini berhasil.';
  }
  if (context === 'queued_validation_submit') {
    return 'Coba jalankan validasi lagi. Jika masih gagal, cek worker queue dan gunakan validasi lokal bila tersedia.';
  }
  if (context === 'queued_validation_status') {
    return 'Klik Cek status validasi lagi. Validasi bisa saja masih berjalan di worker.';
  }
  if (context === 'local_validation') {
    return 'Coba jalankan validasi ulang setelah memastikan file test sudah tersimpan.';
  }
  if (context === 'runtime_url') {
    return 'Buka Project URLs, lengkapi URL project, lalu ulangi proses.';
  }
  if (context === 'save_scenario') {
    return 'Pastikan validasi sudah sukses, lalu coba simpan scenario lagi.';
  }
  if (context === 'apply_draft') {
    return 'Coba simpan draft ulang. Jika file sudah ada, pastikan perubahan memang boleh menimpa file tersebut.';
  }
  return 'Coba ulangi aksi ini. Jika masih gagal, buka detail teknis untuk dibantu tim Dev/Admin.';
}

const ERROR_COPY_RULES: ErrorCopyRule[] = [
  {
    test: /(operation was aborted|connect_timeout|connection timeout|timeout expired|timed out|timeout|aborted)/i,
    build: ({ context }) => ({
      title: 'Proses terlalu lama',
      message:
        context === 'auto_scenario_code' || context === 'auto_scenario_plan'
          ? 'Koneksi ke AI/provider terputus atau melebihi batas waktu.'
          : 'Koneksi ke worker/database terputus atau melebihi batas waktu.',
      nextAction: contextAction(context),
    }),
  },
  {
    test: /(failed to fetch queued smoke test status|gagal membaca status queued|gagal memuat status queued|queued smoke status|queued validation status)/i,
    build: ({ context }) => ({
      title: 'Status validasi belum terbaca',
      message: 'Validasi sudah dikirim, tetapi status antreannya belum berhasil dimuat di UI.',
      nextAction: contextAction(context === 'generic' ? 'queued_validation_status' : context),
    }),
  },
  {
    test: /(status antrean:\s*gagal|queue.*failed|pytest returncode=1|validasi.*kendala|validation.*failed)/i,
    build: () => ({
      title: 'Validasi menemukan masalah',
      message: 'Draft test sudah diproses worker, tetapi hasil validasinya belum lulus.',
      nextAction: 'Buka detail hasil test untuk melihat step yang gagal, perbaiki data/POM/test draft, lalu jalankan validasi ulang.',
    }),
  },
  {
    test: /(login_url|base_url|url project belum|url kosong|project url|cms_data must provide)/i,
    build: () => ({
      title: 'URL project belum lengkap',
      message: 'Test membutuhkan URL project agar bisa membuka aplikasi yang akan diuji.',
      nextAction: 'Lengkapi URL di Project URLs atau isi URL sementara sebelum generate/validasi ulang.',
    }),
  },
  {
    test: /(import tidak diizinkan|import.*not allowed|generated test memakai import berisiko|python syntax invalid)/i,
    build: () => ({
      title: 'Draft test belum aman untuk disimpan',
      message: 'Generated test masih memakai pola kode yang belum lolos whitelist/syntax guard.',
      nextAction: 'Klik review/generate ulang draft test. Jika import memang aman, tambahkan ke whitelist secara terkontrol.',
    }),
  },
  {
    test: /(ai review output tidak valid|review output.*invalid|jalankan review ulang)/i,
    build: () => ({
      title: 'Hasil review AI belum valid',
      message: 'Format output review AI tidak sesuai kontrak yang dibutuhkan UI.',
      nextAction: 'Klik Review ulang. Jika berulang, cek provider/model AI dan gunakan draft terakhir yang sudah valid.',
    }),
  },
  {
    test: /(credential|credentials|kredensial|username|password|data login|reporter_creds|reporter_credentials)/i,
    build: () => ({
      title: 'Data login test belum lengkap',
      message: 'Scenario membutuhkan data login, tetapi fixture/test data belum menyediakan format yang cocok.',
      nextAction: 'Lengkapi data username/password pada test data project, lalu jalankan validasi ulang.',
    }),
  },
  {
    test: /(missing x server|\$display|headed browser|xserver|headless)/i,
    build: () => ({
      title: 'Mode browser worker belum cocok',
      message: 'Worker VPS mencoba membuka browser tampilan, padahal server tidak punya display.',
      nextAction: 'Set worker agar menjalankan browser headless, restart worker, lalu jalankan validasi ulang.',
    }),
  },
  {
    test: /(pytest_target latest|target test file belum|file test.*belum ditemukan|test file.*not found)/i,
    build: () => ({
      title: 'File test belum ditemukan worker',
      message: 'Sistem belum menemukan file test terbaru di workspace worker untuk target ini.',
      nextAction: 'Simpan draft test ulang, pastikan file masuk workspace project, lalu jalankan validasi lagi.',
    }),
  },
  {
    test: /(unsupported run type|smoke_test)/i,
    build: () => ({
      title: 'Tipe validasi belum didukung',
      message: 'Worker atau database belum mengenali tipe validasi yang diminta.',
      nextAction: 'Pastikan migration dan worker sudah memakai versi terbaru, lalu kirim validasi ulang.',
    }),
  },
  {
    test: /(requested user .*not found|tidak ditemukan atau tidak aktif|auto-scenario-generator)/i,
    build: () => ({
      title: 'User sistem belum aktif',
      message: 'Service account untuk menjalankan Auto Scenario belum tersedia atau belum aktif di workspace ini.',
      nextAction: 'Aktifkan user sistem Auto Scenario di workspace, lalu ulangi validasi.',
    }),
  },
  {
    test: /(workspace_code.*not-null|null value.*workspace_code|workspace.*kosong|workspace.*mismatch)/i,
    build: () => ({
      title: 'Konteks workspace belum lengkap',
      message: 'Queue membutuhkan workspace yang jelas agar data tidak tercampur antar client.',
      nextAction: 'Login ulang, pastikan workspace aktif benar, lalu jalankan aksi ini lagi.',
    }),
  },
];

export function buildCreateScenariosActionableError(
  error: unknown,
  context: CreateScenariosErrorContext = 'generic'
): CreateScenariosActionableError {
  const detail = normalizeDetail(error);
  const rule = ERROR_COPY_RULES.find((item) => item.test.test(detail));

  if (!detail) {
    return {
      title: 'Aksi belum berhasil',
      message: 'Sistem belum bisa menyelesaikan aksi ini.',
      nextAction: contextAction(context),
    };
  }

  if (rule) {
    return {
      ...rule.build({ detail, context }),
      technicalDetail: detail,
    };
  }

  return {
    title: 'Aksi belum berhasil',
    message: detail,
    nextAction: contextAction(context),
  };
}

export function formatCreateScenariosActionableError(
  error: unknown,
  context: CreateScenariosErrorContext = 'generic'
): string {
  const copy = buildCreateScenariosActionableError(error, context);
  const parts = [`${copy.title}: ${copy.message}`, `Langkah berikutnya: ${copy.nextAction}`];
  if (copy.technicalDetail && copy.technicalDetail !== copy.message) {
    parts.push(`Detail teknis: ${copy.technicalDetail}`);
  }
  return parts.join('\n');
}
