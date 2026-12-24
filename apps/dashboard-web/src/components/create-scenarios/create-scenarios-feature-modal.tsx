'use client';

import React, { useEffect, useState } from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import {
  EDITOR_ACTION_LABELS,
  EDITOR_HELPER_LABELS,
  FINALIZATION_PATH_LABELS,
  PRODUCT_MODE_LABELS,
  PRODUCT_STEP_LABELS,
} from '@/components/create-scenarios/create-scenarios-product-copy';

type CreateFlowMode =
  | 'create_scenario'
  | 'page_first'
  | 'generate_test_from_existing_page'
  | 'edit_existing_file';

type CreateScenariosFeatureModalProps = {
  open: boolean;
  flowMode: CreateFlowMode;
  onClose: () => void;
  onSelectMode?: (mode: CreateFlowMode) => void;
};

const CREATE_FEATURES = [
  {
    title: 'Setup project dan folder',
    description:
      'Pilih workspace project, sinkronkan dari worker, dan pastikan alur target tersimpan di folder yang benar sebelum analisis.',
  },
  {
    title: 'Buat folder project',
    description:
      'Bisa membuat folder project baru langsung dari wizard jika project target belum tersedia di worker.',
  },
  {
    title: 'Kunci pilihan project',
    description:
      'Project aktif bisa dikunci agar alur konsisten, lalu dibuka kembali saat Anda ingin pindah project.',
  },
  {
    title: 'URL target dan input DOM',
    description:
      'Atur URL target dan tempel HTML DOM agar analisis fokus ke area halaman yang benar.',
  },
  {
    title: 'Status sumber URL',
    description:
      'Menampilkan status sumber URL (manual, terdeteksi, atau cadangan) agar asal URL target tetap jelas.',
  },
  {
    title: PRODUCT_STEP_LABELS.pageElements,
    description:
      'Analisis HTML halaman untuk mendeteksi elemen interaktif, aksi, nilai runtime, daftar pilihan, dan selector awal.',
  },
  {
    title: 'Aksi tiap elemen',
    description:
      'Setiap elemen bisa diatur aksi utama seperti isi field, klik, pilih opsi, centang, atau aksi lain sesuai komponen.',
  },
  {
    title: 'Bantuan nilai input dinamis',
    description:
      'Mendukung nilai input manual maupun nilai otomatis dari sistem untuk field yang membutuhkan input dinamis.',
  },
  {
    title: 'Pengaturan pilihan dropdown',
    description:
      'Dropdown bisa diisi daftar pilihan agar nilai yang dipilih valid sebelum lanjut ke langkah berikutnya.',
  },
  {
    title: 'Ubah selector manual',
    description:
      'Selector bawaan hasil analisis dapat diganti manual untuk membuat locator Playwright lebih stabil.',
  },
  {
    title: PRODUCT_STEP_LABELS.scenarioFlowReview,
    description:
      'Susun ulang alur, cek urutan langkah, dan pastikan elemen utama sudah siap sebelum lanjut ke review selector.',
  },
  {
    title: 'Aksi tambahan sebelum/sesudah step',
    description:
      'Menambahkan aksi sebelum/sesudah seperti tunggu halaman siap, timeout, screenshot, atau validasi elemen pada urutan langkah.',
  },
  {
    title: PRODUCT_STEP_LABELS.selectorReview,
    description:
      `Tinjau prioritas selector agar automation lebih stabil sebelum masuk ke ${PRODUCT_STEP_LABELS.finalReview}.`,
  },
  {
    title: 'Filter cepat dan aksi massal',
    description:
      'Fokus cepat ke elemen yang perlu dilengkapi, berisiko, dropdown, atau komponen khusus tanpa harus membuka semua kartu satu per satu.',
  },
  {
    title: 'Checklist kesiapan',
    description:
      'Ada checklist status runtime, pilihan dropdown, dan elemen wajib agar alasan belum bisa lanjut terlihat jelas.',
  },
  {
    title: 'Pembuatan draft',
    description:
      'Membentuk draft page/test berbasis input wizard sebelum masuk review AI dan proses penyimpanan.',
  },
  {
    title: 'Review page',
    description:
      'Review kode page: validasi kualitas, peringatan, dan rekomendasi perbaikan sebelum disimpan.',
  },
  {
    title: 'Review test',
    description:
      'Review draft test agar alur assertion, selector, dan stabilitas eksekusi lebih terkontrol.',
  },
  {
    title: 'Review konfigurasi project',
    description:
      'Review rekomendasi konfigurasi level project bila diperlukan.',
  },
  {
    title: PRODUCT_STEP_LABELS.finalReview,
    description:
      'Review akhir untuk validasi, penyimpanan file, cadangan, dan simpan scenario dengan kontrol yang lebih aman.',
  },
  {
    title: 'Simpan file dengan cadangan',
    description:
      'Setiap penyimpanan penting punya cadangan agar perubahan bisa ditinjau ulang atau dikembalikan dengan aman.',
  },
  {
    title: 'Pulihkan dari cadangan',
    description:
      'Cadangan yang sudah tersimpan bisa dipilih untuk mengembalikan file saat diperlukan.',
  },
  {
    title: 'Konfirmasi sebelum simpan file',
    description:
      'Setiap perubahan penting melalui konfirmasi agar user tetap pegang kontrol sebelum isi file diganti.',
  },
  {
    title: 'Mode validasi cepat',
    description:
      'Mendukung validasi lokal atau lewat queue untuk cek cepat hasil perubahan setelah disimpan.',
  },
  {
    title: 'Status validasi lewat queue',
    description:
      'Status validasi lewat queue bisa dipantau dari wizard agar user tahu progres validasi di belakang layar.',
  },
  {
    title: 'Riwayat pembuatan',
    description:
      'Riwayat generasi/review terbaru per project tersedia untuk memudahkan tracking perubahan.',
  },
  {
    title: 'Simpan ke daftar test scenario',
    description:
      'Hasil final bisa disimpan ke daftar test scenario setelah validasi selesai.',
  },
];

const EDIT_FEATURES = [
  {
    title: 'Sinkronisasi project dan file',
    description:
      'Pilih project aktif, sinkronkan file dari worker, lalu buka file page/test yang ingin diperbarui.',
  },
  {
    title: 'Buat folder project',
    description:
      'Bisa membuat project folder baru dari wizard saat workspace belum memiliki folder project target.',
  },
  {
    title: 'Kunci pilihan project',
    description:
      'Project aktif dapat dikunci agar konteks edit stabil dan tidak tercampur dengan project lain.',
  },
  {
    title: 'Editor file',
    description:
      'Buka dan edit file page atau test Python yang sudah ada dengan tab, diff, status simpan, dan pemulihan cadangan.',
  },
  {
    title: 'Editor Python',
    description:
      'Editor mendukung highlight Python, nomor baris, pasangan bracket, tampilan baris panjang, peta mini, dan shortcut simpan.',
  },
  {
    title: 'Proteksi perubahan belum disimpan',
    description:
      'Ada peringatan saat pindah tab, menutup tab, ganti mode, atau meninggalkan halaman ketika masih ada perubahan belum disimpan.',
  },
  {
    title: `${EDITOR_HELPER_LABELS.currentFile} & Multi-tab`,
    description:
      'Lihat file aktif, project, status simpan, dan mode sumber saat berpindah antar file di editor.',
  },
  {
    title: 'Pengelompokan file',
    description:
      'Explorer menampilkan pengelompokan pages, tests, dan root project agar navigasi file aktif lebih cepat.',
  },
  {
    title: 'Status perubahan per file',
    description:
      'Setiap tab punya isi editor, konten awal, status perubahan, pesan info/error, dan status proses masing-masing.',
  },
  {
    title: 'Muat kesiapan otomatis',
    description:
      'Saat file dipilih, sistem otomatis memuat konteks file agar editor siap pakai sebelum user lanjut atau menyimpan.',
  },
  {
    title: EDITOR_HELPER_LABELS.domHelper,
    description:
      'Tempel DOM untuk mendapatkan saran selector, saran aksi, dan cuplikan kecil untuk file aktif.',
  },
  {
    title: 'Bantuan DOM per file',
    description:
      'Hasil bantuan DOM disimpan per file aktif, sehingga pindah file tidak menampilkan data selector lama.',
  },
  {
    title: EDITOR_HELPER_LABELS.quickAssist,
    description:
      'Bantuan cepat untuk merapikan kode, menjelaskan pilihan, membuat cuplikan, dan perubahan kecil tanpa membuat ulang seluruh file.',
  },
  {
    title: 'Pilihan bantuan cepat',
    description:
      'Tersedia Tanya AI, Jelaskan bagian yang dipilih, Rapikan kode, Sarankan selector, Buat contoh langkah test, dan Buat method page.',
  },
  {
    title: 'Cara memakai saran',
    description:
      `Hasil bantuan bisa ${EDITOR_ACTION_LABELS.replaceSelectedText}, ${EDITOR_ACTION_LABELS.insertWhereCursorIs}, ${EDITOR_ACTION_LABELS.copySuggestion}, atau diabaikan sesuai kebutuhan edit.`,
  },
  {
    title: 'Pengecekan awal bantuan cepat',
    description:
      'Bantuan cepat hanya berjalan jika konteks file aktif benar-benar siap agar hasil tidak berbasis file kosong palsu.',
  },
  {
    title: 'Review selector (opsional)',
    description:
      'Review selector dari hasil bantuan DOM bila dibutuhkan, tanpa mengganggu alur edit manual utama.',
  },
  {
    title: PRODUCT_STEP_LABELS.finalReview,
    description:
      'Pengecekan akhir untuk meninjau konsistensi perubahan sebelum penyimpanan lanjutan atau simpan final.',
  },
  {
    title: 'Simpan dan hapus dengan pengaman',
    description:
      'Perubahan file tetap melalui konfirmasi, cadangan, dan validasi agar update file aktif tetap aman.',
  },
  {
    title: 'Aturan perlindungan hapus file',
    description:
      'File yang dilindungi seperti __init__.py atau konfigurasi project mengikuti aturan hapus yang aman per workspace.',
  },
  {
    title: 'Cadangan dan pemulihan',
    description:
      'Simpan/edit file menggunakan cadangan sehingga perubahan bisa ditinjau ulang atau dikembalikan.',
  },
  {
    title: 'Konfirmasi sebelum simpan file',
    description:
      'Aksi penyimpanan sensitif memakai konfirmasi dulu agar tidak ada isi file yang diganti tanpa persetujuan user.',
  },
  {
    title: 'Dukungan worker lokal/remote',
    description:
      'Alur edit tetap bekerja dengan sumber file otomatis, lokal, maupun worker remote sesuai pengaturan.',
  },
];

const CREATE_STEPS = [
  `Pilih project target lalu tentukan mode ${PRODUCT_MODE_LABELS.createNewScenario}.`,
  'Pastikan URL target dan input sumber sesuai halaman yang ingin diautomasi.',
  'Tempel DOM halaman dan analisis elemen interaktif yang akan dipakai.',
  'Fokuskan perbaikan ke elemen yang perlu dilengkapi, berisiko, dropdown, atau komponen khusus.',
  'Review komponen, aksi, dan urutan alur sebelum review selector.',
  `Cek selector prioritas, lalu lanjut ke ${PRODUCT_STEP_LABELS.finalReview} untuk validasi akhir.`,
  'Simpan hasil final setelah review, termasuk opsi menyimpan file dan membuat cadangan bila diperlukan.',
];

const EDIT_STEPS = [
  'Pilih project dan file Python yang ingin diedit.',
  'Masuk ke editor, cek context file aktif, lalu lakukan perubahan manual utama.',
  `Gunakan ${EDITOR_HELPER_LABELS.domHelper} untuk saran selector atau cuplikan kode jika diperlukan.`,
  `Gunakan ${EDITOR_HELPER_LABELS.quickAssist} untuk menjelaskan kode, merapikan kode, atau membuat perubahan kecil yang terarah.`,
  `Review selector (opsional) sebelum ${PRODUCT_STEP_LABELS.finalReview} jika Anda butuh pengecekan tambahan.`,
  `Masuk ke ${PRODUCT_STEP_LABELS.finalReview} untuk pengecekan akhir sebelum menyimpan perubahan lanjutan.`,
  'Simpan perubahan file aktif setelah hasil akhir sudah sesuai.',
];

const PAGE_FIRST_FEATURES = [
  {
    title: 'Setup project dan page',
    description:
      'Pilih project target, lalu buat atau pilih file page Python di folder pages untuk mulai membangun page object.',
  },
  {
    title: 'Page object dulu',
    description:
      'Mode ini fokus menata class page, helper method, dan langkah otomatis sampai matang sebelum memikirkan file test.',
  },
  {
    title: 'Langsung masuk editor',
    description:
      'Setelah file page dibuat, wizard langsung membuka editor agar Anda bisa lanjut bekerja tanpa melewati alur scenario penuh, lalu meneruskan hasilnya ke review akhir saat sudah siap.',
  },
  {
    title: 'Simpan page dengan cadangan',
    description:
      'Simpan file page tetap memakai jalur konfirmasi dan cadangan yang sama dengan mode edit agar perubahan aman.',
  },
  {
    title: 'Buat test nanti',
    description:
      'Mode ini tidak otomatis membuat file tests. Anda tetap bisa membuat test dari page yang sudah siap saat masuk ke review akhir, atau menambah stub test manual jika memang diperlukan.',
  },
];

const PAGE_FIRST_STEPS = [
  'Pilih project target.',
  'Buat file baru di folder pages atau pilih page yang sudah ada.',
  'Masuk ke editor untuk merancang class page object dan helper method.',
  'Simpan file page, lalu lanjutkan ke review akhir saat siap membuat test, validasi, atau simpan ke daftar test scenario.',
];

const GENERATE_TEST_FROM_EXISTING_PAGE_FEATURES = [
  {
    title: 'Pilih page yang sudah ada',
    description:
      'Pilih page object yang sudah ada di folder pages sebagai sumber utama test baru.',
  },
  {
    title: 'Preview test yang bisa dijalankan',
    description:
      'Preview menampilkan isi test final, file tujuan di folder tests, dan perintah pytest sebelum file benar-benar dibuat.',
  },
  {
    title: 'Pola pembuatan test yang konsisten',
    description:
      'Generator memakai pola yang sama dengan paket awal: import page object yang sudah ada, membuat instance class, lalu menjalankan langkah otomatis.',
  },
  {
    title: 'Nama file test khusus',
    description:
      'Nama file test boleh diganti. Sistem akan merapikan nama, lalu menambahkan prefix test_ bila belum ada.',
  },
  {
    title: 'Simpan ke folder tests/',
    description:
      'Mode ini hanya menyimpan file baru ke folder tests dan tidak membuat ulang file page.',
  },
  {
    title: 'Buka test yang dibuat',
    description:
      'Setelah berhasil dibuat, file test bisa langsung dibuka ke editor lalu diteruskan ke review akhir untuk validasi dan simpan ke daftar test scenario.',
  },
];

const GENERATE_TEST_FROM_EXISTING_PAGE_STEPS = [
  'Pilih project target.',
  'Pilih page existing di folder pages yang sudah siap dipakai.',
  'Preview isi test yang bisa dijalankan dan perintah pytest final.',
  'Buat file test ke folder tests, review di editor bila diperlukan, lalu lanjutkan ke review akhir untuk validasi dan simpan.',
];

const MODE_CONNECTIONS: Record<
  CreateFlowMode,
  Array<{ label: string; value: string; tone: 'ready' | 'helper' | 'evidence' }>
> = {
  create_scenario: [
    { label: 'Sumber utama', value: 'DOM halaman, URL target, selector, runtime value', tone: 'ready' },
    { label: 'Tersambung ke', value: 'Review page, Review test, Review konfigurasi, validasi', tone: 'helper' },
    { label: 'Evidence', value: 'Riwayat pembuatan, snapshot, status URL, validasi queue', tone: 'evidence' },
  ],
  page_first: [
    { label: 'Sumber utama', value: 'File page object di folder pages', tone: 'ready' },
    { label: 'Tersambung ke', value: 'Editor, helper DOM, review page, buat test dari page', tone: 'helper' },
    { label: 'Evidence', value: 'Status simpan, snapshot file, preview review akhir', tone: 'evidence' },
  ],
  generate_test_from_existing_page: [
    { label: 'Sumber utama', value: 'Page object existing yang sudah siap dipakai', tone: 'ready' },
    { label: 'Tersambung ke', value: 'Preview test, file tests, validasi, simpan scenario', tone: 'helper' },
    { label: 'Evidence', value: 'Target pytest, URL source, hasil validasi, history project', tone: 'evidence' },
  ],
  edit_existing_file: [
    { label: 'Sumber utama', value: 'File page/test aktif di editor', tone: 'ready' },
    { label: 'Tersambung ke', value: 'Quick assist, DOM helper, selector review, Review & Publish', tone: 'helper' },
    { label: 'Evidence', value: 'Diff, autosave draft, snapshot, UX events, history', tone: 'evidence' },
  ],
};

const CONNECTED_TOOL_GROUPS = [
  {
    title: 'Helper kerja',
    description: 'Bantuan yang mempercepat edit tanpa mengganti keputusan user.',
    items: ['Quick Assist', 'DOM helper', 'Selector review', 'Recommended path'],
  },
  {
    title: 'Kontrol aman',
    description: 'Lapisan pengaman sebelum file ditulis atau scenario dipublish.',
    items: ['Konfirmasi simpan', 'Snapshot backup', 'Rollback', 'Unsaved guard'],
  },
  {
    title: 'Bukti operasional',
    description: 'Jejak yang membantu mengecek apa yang terjadi setelah action dijalankan.',
    items: ['Generation history', 'UX events', 'Validation result', 'Queue status'],
  },
];

const FEATURE_ILLUSTRATION_VARIANTS = [
  'search',
  'template',
  'form',
  'code',
  'publish',
  'shield',
  'history',
] as const;

function getModeTitle(input: {
  isCreateMode: boolean;
  isGenerateTestFromExistingPageMode: boolean;
  isPageFirstMode: boolean;
}) {
  if (input.isCreateMode) return 'Buat scenario baru';
  if (input.isPageFirstMode) return 'Page object dulu';
  if (input.isGenerateTestFromExistingPageMode) return 'Test dari page object';
  return 'Edit file existing';
}

export function CreateScenariosFeatureModal({
  open,
  flowMode,
  onClose,
  onSelectMode,
}: CreateScenariosFeatureModalProps) {
  const [activeMode, setActiveMode] = useState<CreateFlowMode>(flowMode);

  useEffect(() => {
    if (open) {
      setActiveMode(flowMode);
    }
  }, [flowMode, open]);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const isCreateMode = activeMode === 'create_scenario';
  const isPageFirstMode = activeMode === 'page_first';
  const isGenerateTestFromExistingPageMode =
    activeMode === 'generate_test_from_existing_page';
  const features = isCreateMode
    ? CREATE_FEATURES
    : isPageFirstMode
      ? PAGE_FIRST_FEATURES
      : isGenerateTestFromExistingPageMode
        ? GENERATE_TEST_FROM_EXISTING_PAGE_FEATURES
        : EDIT_FEATURES;
  const steps = isCreateMode
    ? CREATE_STEPS
    : isPageFirstMode
      ? PAGE_FIRST_STEPS
      : isGenerateTestFromExistingPageMode
        ? GENERATE_TEST_FROM_EXISTING_PAGE_STEPS
        : EDIT_STEPS;
  const connections = MODE_CONNECTIONS[activeMode];

  return (
    <div
      className={styles.featureModalOverlay}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      role="presentation"
    >
      <div className={styles.featureModalCard} role="dialog" aria-modal="true" aria-labelledby="feature-modal-title">
        <div className={styles.featureModalHeader}>
          <div>
            <div className={styles.featureModalEyebrow}>Mode map / Create Scenarios</div>
            <h2 id="feature-modal-title" className={styles.featureModalTitle}>
              Pilih flow dengan konteks fitur yang tersambung
            </h2>
            <p className={styles.featureModalDesc}>
              Lihat mode kerja, helper, evidence, dan aksi lanjut sebelum memilih flow. Tidak ada auto-switch sampai Anda menekan tombol pilih.
            </p>
          </div>
          <button
            className={styles.featureModalClose}
            onClick={onClose}
            type="button"
            aria-label="Tutup popup fitur"
          >
            &times;
          </button>
        </div>

        <div className={styles.featureModeTabs}>
          <button
            className={`${styles.featureModeTab} ${isCreateMode ? styles.featureModeTabCreateActive : ''}`}
            onClick={() => setActiveMode('create_scenario')}
            type="button"
          >
            <span className={styles.featureModeTabTitle}>{PRODUCT_MODE_LABELS.createNewScenario}</span>
            <span className={styles.featureModeTabDesc}>
              Bangun alur baru dari analisis halaman sampai review akhir.
            </span>
          </button>
          <button
            className={`${styles.featureModeTab} ${isPageFirstMode ? styles.featureModeTabCreateActive : ''}`}
            onClick={() => setActiveMode('page_first')}
            type="button"
          >
            <span className={styles.featureModeTabTitle}>{PRODUCT_MODE_LABELS.pageFirst}</span>
            <span className={styles.featureModeTabDesc}>
              Rancang page object dulu tanpa otomatis membuat file test.
            </span>
          </button>
          <button
            className={`${styles.featureModeTab} ${isGenerateTestFromExistingPageMode ? styles.featureModeTabCreateActive : ''}`}
            onClick={() => setActiveMode('generate_test_from_existing_page')}
            type="button"
          >
            <span className={styles.featureModeTabTitle}>
              {PRODUCT_MODE_LABELS.generateTestFromExistingPage}
            </span>
            <span className={styles.featureModeTabDesc}>
              Buat test yang bisa dijalankan dari page object yang sudah ada tanpa membuat ulang file page.
            </span>
          </button>
          <button
            className={`${styles.featureModeTab} ${!isCreateMode && !isPageFirstMode && !isGenerateTestFromExistingPageMode ? styles.featureModeTabEditActive : ''}`}
            onClick={() => setActiveMode('edit_existing_file')}
            type="button"
          >
            <span className={styles.featureModeTabTitle}>{PRODUCT_MODE_LABELS.editExistingFile}</span>
            <span className={styles.featureModeTabDesc}>
              Masuk editor untuk memperbaiki page atau test yang sudah ada.
            </span>
          </button>
        </div>

        <div className={styles.featureModalBody}>
          <section
            className={`${styles.featureTutorialHero} ${isCreateMode ? styles.featureTutorialHeroCreate : styles.featureTutorialHeroEdit}`}
          >
            <div className={styles.featureTutorialKicker}>Panduan fitur</div>
            <h3 className={styles.featureTutorialTitle}>
              Begini cara memakai {getModeTitle({ isCreateMode, isGenerateTestFromExistingPageMode, isPageFirstMode })}
            </h3>
            <p className={styles.featureTutorialDesc}>
              Alur ini mengikuti fitur yang tersedia di halaman Create Scenarios. Pilih mode di atas untuk melihat scope kerja yang berbeda.
            </p>
          </section>

          <section className={styles.featureJourneySection} aria-label="Alur fitur create scenarios">
            <div className={styles.featureJourneyRail} aria-hidden="true" />
            <div className={styles.featureJourneyGrid}>
              {steps.map((item, index) => {
                const variant = FEATURE_ILLUSTRATION_VARIANTS[index % FEATURE_ILLUSTRATION_VARIANTS.length];
                return (
                  <article key={item} className={styles.featureJourneyCard}>
                    <span className={styles.featureJourneyNumber}>{String(index + 1).padStart(2, '0')}</span>
                    <span
                      className={`${styles.featureJourneyIllustration} ${styles[`featureJourneyIllustration${variant}`]}`}
                      aria-hidden="true"
                    >
                      <span />
                      <span />
                      <span />
                    </span>
                    <span className={styles.featureJourneyText}>{item}</span>
                  </article>
                );
              })}
            </div>
          </section>

          <div className={styles.featureToolGrid}>
            {CONNECTED_TOOL_GROUPS.map((group) => (
              <section key={group.title} className={styles.featureToolPanel}>
                <div className={styles.featureToolTitle}>{group.title}</div>
                <div className={styles.featureToolDesc}>{group.description}</div>
                <div className={styles.featureToolPillRow}>
                  {group.items.map((item) => (
                    <span key={item} className={styles.featureToolPill}>
                      {item}
                    </span>
                  ))}
                </div>
              </section>
            ))}
          </div>

          <div className={styles.featureModalGrid}>
            <div>
              <div className={styles.featureMetaGrid}>
                <div className={styles.featureMetaCard}>
                  <div className={styles.featureMetaLabel}>Cocok untuk</div>
                  <div className={styles.featureMetaValue}>
                    {isCreateMode
                      ? 'Alur baru yang belum punya page/test Python.'
                      : isPageFirstMode
                        ? 'Menyiapkan page object dulu tanpa wajib membuat test.'
                        : isGenerateTestFromExistingPageMode
                          ? 'Membuat test yang bisa dijalankan dari page object yang sudah ada.'
                        : 'Edit page, test, selector, atau perubahan kecil pada file yang sudah ada.'}
                  </div>
                </div>
                <div className={styles.featureMetaCard}>
                  <div className={styles.featureMetaLabel}>Setelah ini</div>
                  <div className={styles.featureMetaValue}>
                    {isCreateMode
                      ? `Pilih project, analisis DOM, review alur, review selector, lalu ${PRODUCT_STEP_LABELS.finalReview}.`
                      : isPageFirstMode
                        ? 'Pilih project, buat file page, masuk editor, lalu simpan file page saat sudah siap.'
                        : isGenerateTestFromExistingPageMode
                          ? 'Pilih project, pilih page yang sudah ada, preview test yang bisa dijalankan, lalu buat file test ke folder tests.'
                          : `Pilih file, edit di editor, gunakan helper bila perlu, lalu ${PRODUCT_STEP_LABELS.finalReview}.`}
                  </div>
                </div>
              </div>

              <div className={styles.featureSectionCard}>
                <div className={styles.featureSectionHeader}>
                  <span className={styles.featureSectionTitle}>Scope fitur mode ini</span>
                  <span className={styles.featureSectionBadge}>{features.length} area penting</span>
                </div>
                <div
                  className={`${styles.featureSectionBody} ${styles.featureSectionBodyScrollable} ${styles.featureSectionBodyPrimary}`}
                >
                  {features.map((item, index) => (
                    <div key={item.title} className={styles.featureItem}>
                      <div className={styles.featureItemIndex}>{index + 1}</div>
                      <div>
                        <div className={styles.featureItemTitle}>{item.title}</div>
                        <div className={styles.featureItemDesc}>{item.description}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className={styles.featureSideRail}>
              <section className={styles.featureConnectionPanel} aria-label="Koneksi fitur mode aktif">
                <div className={styles.featurePanelTitle}>Koneksi fitur mode ini</div>
                <div className={styles.featureConnectionList}>
                  {connections.map((item) => (
                    <div key={item.label} className={styles.featureConnectionItem}>
                      <span
                        className={`${styles.featureConnectionDot} ${
                          item.tone === 'ready'
                            ? styles.featureConnectionDotReady
                            : item.tone === 'evidence'
                              ? styles.featureConnectionDotEvidence
                              : styles.featureConnectionDotHelper
                        }`}
                      />
                      <div>
                        <div className={styles.featureConnectionLabel}>{item.label}</div>
                        <div className={styles.featureConnectionValue}>{item.value}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <div className={styles.featureSectionCard}>
                <div className={styles.featureSectionHeader}>
                  <span className={styles.featureSectionTitle}>Alur ringkas</span>
                  <span className={styles.featureSectionBadge}>
                    {isCreateMode
                      ? 'Mode buat scenario'
                      : isPageFirstMode
                        ? 'Mode buat page dulu'
                        : isGenerateTestFromExistingPageMode
                          ? 'Mode buat test'
                          : 'Mode edit'}
                  </span>
                </div>
                <div
                  className={`${styles.featureSectionBody} ${styles.featureSectionBodyScrollable} ${styles.featureSectionBodySecondary}`}
                >
                  <div className={styles.featureStepList}>
                    {steps.map((item, index) => (
                      <div key={item} className={styles.featureStepItem}>
                        <div className={styles.featureStepIndex}>{index + 1}</div>
                        <div className={styles.featureStepText}>{item}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className={styles.featureTipBox}>
                <div className={styles.featureTipTitle}>Rekomendasi</div>
                <div className={styles.featureTipText}>
                  {isCreateMode
                    ? `Jika target Anda adalah memperbaiki file yang sudah ada, gunakan ${PRODUCT_MODE_LABELS.editExistingFile} agar langsung masuk ke editor dan bantuan lokal.`
                    : isPageFirstMode
                      ? `Jika Anda sudah yakin ingin menyiapkan page object lebih dulu, tetap gunakan ${PRODUCT_MODE_LABELS.pageFirst}. Buat stub test manual nanti hanya saat memang diperlukan.`
                      : isGenerateTestFromExistingPageMode
                        ? `Jika page object belum ada, mulai dulu dari ${PRODUCT_MODE_LABELS.pageFirst}. Setelah page matang, kembali ke mode ${PRODUCT_MODE_LABELS.generateTestFromExistingPage} untuk membuat test yang bisa dijalankan.`
                      : `Jika Anda ingin membuat alur baru dari nol, gunakan ${PRODUCT_MODE_LABELS.createNewScenario} untuk analisis DOM dan membuat draft automation yang lengkap sebelum ${PRODUCT_STEP_LABELS.finalReview}.`}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className={styles.featureModalFooter}>
          <button className={`${styles.btn} ${styles.btnSecondary}`} onClick={onClose} type="button">
            Tutup
          </button>
          <div className={styles.rightButtons}>
            <button
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() =>
                setActiveMode(
                  isCreateMode
                    ? 'page_first'
                    : isPageFirstMode
                      ? 'generate_test_from_existing_page'
                      : isGenerateTestFromExistingPageMode
                        ? 'edit_existing_file'
                      : 'create_scenario'
                )
              }
              type="button"
            >
              {isCreateMode
                ? `Preview ${PRODUCT_MODE_LABELS.pageFirst}`
                : isPageFirstMode
                  ? `Preview ${PRODUCT_MODE_LABELS.generateTestFromExistingPage}`
                  : isGenerateTestFromExistingPageMode
                    ? 'Preview mode edit file'
                  : 'Preview mode buat scenario'}
            </button>
            <button
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={() => {
                onSelectMode?.(activeMode);
                onClose();
              }}
              type="button"
            >
              {isCreateMode
                ? `Gunakan ${PRODUCT_MODE_LABELS.createNewScenario}`
                : isPageFirstMode
                  ? `Gunakan ${PRODUCT_MODE_LABELS.pageFirst}`
                  : isGenerateTestFromExistingPageMode
                    ? `Gunakan ${PRODUCT_MODE_LABELS.generateTestFromExistingPage}`
                  : `Gunakan ${PRODUCT_MODE_LABELS.editExistingFile}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
