import {
  EDITOR_HELPER_LABELS,
  FINALIZATION_PATH_LABELS,
  PRODUCT_STEP_LABELS,
} from '@/components/create-scenarios/create-scenarios-product-copy';

export const EDIT_MODE_FLOW_SUMMARY =
  `Cocok untuk mengedit file yang sudah ada. Edit manual di editor utama, gunakan ${EDITOR_HELPER_LABELS.quickAssist} saat perlu, lalu lanjut ke ${PRODUCT_STEP_LABELS.finalReview}.`;

export const EDIT_MODE_STEP_ONE_DESCRIPTION =
  `Pilih project dan file kerja. Untuk mode edit file yang sudah ada, file yang dipilih akan dimuat otomatis agar editor siap dipakai.`;

export const EDIT_MODE_STEP_ONE_FILE_HINT =
  'Pilih file aktif yang ingin diedit. Sistem akan memuat file otomatis sebelum Anda masuk ke editor utama.';

export const EDIT_MODE_EDITOR_STEP_DESCRIPTION =
  `Editor ini adalah area kerja utama. ${EDITOR_HELPER_LABELS.currentFile}, ${EDITOR_HELPER_LABELS.quickAssist}, dan ${EDITOR_HELPER_LABELS.domHelper} adalah helper aman untuk file aktif.`;

export const EDIT_MODE_EDITOR_STEP_HELPER_NOTICE =
  `Semua operasi baca, simpan, dan hapus tetap lewat jalur backend yang aman untuk workspace. ${PRODUCT_STEP_LABELS.finalReview} tetap menjadi tahap review akhir sebelum menyimpan dan validasi lanjutan.`;

export const EDIT_MODE_WORKBENCH_HELPER_DESC =
  `Panel ini berisi ${EDITOR_HELPER_LABELS.currentFile}, ${EDITOR_HELPER_LABELS.quickAssist}, ${EDITOR_HELPER_LABELS.domHelper}, dan ${EDITOR_HELPER_LABELS.suggestedChanges}. Tanya AI memakai LLM bila tersedia, tetap dibatasi ke file aktif dan bukan pengganti ${PRODUCT_STEP_LABELS.finalReview}.`;

export const MINI_AI_ASSIST_DESCRIPTION =
  `Bantuan cepat berbasis LLM dengan fallback lokal untuk teks yang dipilih atau file aktif. Cocok untuk penjelasan, perbaikan kecil, selector, atau contoh kode. Ini bukan ${PRODUCT_STEP_LABELS.finalReview}.`;

export const MINI_DOM_ANALYZE_DESCRIPTION =
  `Helper opsional: tempel potongan HTML kecil untuk saran selector cepat yang relevan ke file aktif.`;

export const MINI_AI_RESULT_DESCRIPTION =
  `Review hasil dulu. Terapkan saran hanya mengubah isi editor untuk file aktif, sedangkan simpan file tetap dilakukan manual.`;

export const EDIT_MODE_STEP_FIVE_DESCRIPTION =
  `Opsional: review selector hasil ${EDITOR_HELPER_LABELS.domHelper} untuk file aktif sebelum masuk ke ${PRODUCT_STEP_LABELS.finalReview}.`;

export const EDIT_MODE_STEP_FIVE_NOTICE =
  `Langkah ini opsional. Gunakan bila Anda ingin pengecekan tambahan untuk selector file aktif sebelum ${PRODUCT_STEP_LABELS.finalReview}.`;

export const EDIT_MODE_STEP_FIVE_EMPTY_STATE =
  `Opsional: jalankan ${EDITOR_HELPER_LABELS.domHelper} di editor jika ingin meninjau selector untuk file aktif sebelum ${PRODUCT_STEP_LABELS.finalReview}. Jika tidak ada DOM, Anda bisa langsung klik Langkah berikutnya.`;

export const EDIT_MODE_FINAL_REVIEW_DESCRIPTION =
  `Ini adalah review akhir sebelum menyimpan dan validasi lanjutan. Pilih jalur yang paling sesuai: ${FINALIZATION_PATH_LABELS.quickFinish} atau ${FINALIZATION_PATH_LABELS.guidedReview}, dengan lapisan keamanan P0 tetap aktif.`;
