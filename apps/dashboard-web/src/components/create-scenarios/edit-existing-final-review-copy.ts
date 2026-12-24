import {
  FINALIZATION_PATH_LABELS,
  PRODUCT_MODE_LABELS,
  PRODUCT_STEP_LABELS,
} from '@/components/create-scenarios/create-scenarios-product-copy';
import { STEP6_CTA_LABELS } from '@/components/create-scenarios/step6-cta-labels';

export const EDIT_EXISTING_FINAL_REVIEW_PATH_DESC =
  `Pilih jalur ${FINALIZATION_PATH_LABELS.quickFinish} untuk bergerak cepat dari file yang sedang dibuka, atau ${FINALIZATION_PATH_LABELS.guidedReview} jika Anda ingin review AI bertahap sebelum menyimpan perubahan.`;

export const EDIT_EXISTING_FINAL_REVIEW_PATH_FOCUS =
  `Fokus cepat: lihat file aktif -> pilih test existing atau ${STEP6_CTA_LABELS.generateTestDraft} -> ${STEP6_CTA_LABELS.runValidationRun} -> simpan scenario.`;

export const EDIT_EXISTING_FINAL_REVIEW_GUIDED_PATH_FOCUS =
  'Fokus bertahap: tambah review AI per bagian, pilih perubahan yang ingin diterapkan, lalu validasi akhir setelah kandidat hasil review sudah terasa aman.';

export const EDIT_EXISTING_FINAL_REVIEW_SOURCE_SUMMARY =
  'File yang sedang dibuka tetap menjadi sumber utama. Kandidat hasil review AI hanya alternatif, sedangkan referensi draft hanya pembanding lama.';

export const EDIT_EXISTING_FINAL_REVIEW_SOURCE_NOTICE =
  `Mode edit memakai file yang sedang dibuka sebagai acuan utama. Gunakan ${STEP6_CTA_LABELS.applyAiReviewedPage} hanya jika memang ingin mengganti isi file aktif dengan kandidat hasil review AI.`;

export const EDIT_EXISTING_FINAL_REVIEW_SOURCE_CURRENT_DESC =
  'Sumber utama untuk preview, draft test, validasi, dan penyimpanan scenario.';

export const EDIT_EXISTING_FINAL_REVIEW_SOURCE_AI_DESC =
  'Alternatif hasil review AI. Tetap terpisah sampai Anda memilih untuk menerapkannya.';

export const EDIT_EXISTING_FINAL_REVIEW_SOURCE_DRAFT_DESC =
  'Referensi generator lama untuk pembanding cepat. Tidak otomatis menimpa file.';

export const EDIT_EXISTING_FINAL_REVIEW_URL_SOURCE_SUMMARY =
  'Lihat URL yang dipakai, URL yang ditemukan sistem, dan perubahan manual hanya saat Anda perlu memeriksanya.';

export const EDIT_EXISTING_FINAL_REVIEW_HISTORY_SUMMARY =
  'Riwayat pembuatan, validasi, dan cadangan file untuk project aktif. Bersifat referensi audit.';

export const EDIT_EXISTING_FINAL_REVIEW_CONFIG_SUMMARY =
  'Bantuan lanjutan untuk rekomendasi konfigurasi. Tidak wajib untuk jalur manual.';

export const EDIT_EXISTING_FINAL_REVIEW_PAYLOAD_SUMMARY =
  'Payload JSON untuk audit atau debugging. Tidak perlu dibuka jika Anda hanya ingin menyelesaikan flow.';

export const EDIT_EXISTING_FINAL_REVIEW_SAVE_RESULT_SUMMARY =
  'Versi, cek duplikasi, alasan belum bisa disimpan, dan metadata penyimpanan lainnya.';

export const EDIT_EXISTING_FINAL_REVIEW_IDLE_REVIEW_HINT =
  'Review AI belum dijalankan. Isi file aktif tetap menjadi sumber utama file Anda.';

export const EDIT_EXISTING_FINAL_REVIEW_TEST_DRAFT_HINT =
  'Draft test aktif setelah file yang sedang dibuka siap. Review page dengan AI bersifat opsional.';

export const EDIT_EXISTING_FINAL_REVIEW_CONFIG_HINT =
  'Status yang ditampilkan: tidak perlu perubahan, saran file project, rekomendasi database saja, atau peringatan global/shared saja.';

export const EDIT_EXISTING_FINAL_REVIEW_CONFIG_SENSITIVITY =
  'Catatan aman: panel ini hanya memberi rekomendasi untuk database/global. Simpan manual hanya tersedia untuk konfigurasi project aktif.';

export const EDIT_EXISTING_FINAL_REVIEW_CONFIG_AI_ONLY =
  'Bagian ini memakai AI dan opsional. Jika review test dengan AI dilewati, bagian ini akan ditandai dilewati.';

export const EDIT_EXISTING_FINAL_REVIEW_SELECTIVE_APPLY_HINT =
  `Jalankan ${STEP6_CTA_LABELS.runFinalAiFlow} untuk alur terstruktur dari awal sampai akhir. Mode preview tidak menyimpan perubahan file.`;

export const EDIT_EXISTING_FINAL_REVIEW_SELECTIVE_APPLY_NOTICE =
  'Pilih hasil yang ingin disimpan. Default: page hasil review + test hasil review terpilih, update konfigurasi project tidak terpilih karena sensitif.';

export const EDIT_EXISTING_FINAL_REVIEW_GLOBAL_CONFIG_NOTICE =
  'Konfigurasi global/shared tidak pernah disimpan dari panel ini.';

export const EDIT_EXISTING_FINAL_REVIEW_VALIDATION_HINT =
  `Jalankan validasi scenario langsung dari dashboard. Validasi lewat queue tersedia saat ${PRODUCT_MODE_LABELS.editExistingFile}.`;

export const EDIT_EXISTING_FINAL_REVIEW_QUEUED_VALIDATION_HINT =
  'Jalankan validasi scenario langsung dari dashboard atau lewat queue worker.';

export const EDIT_EXISTING_FINAL_REVIEW_SAVE_HINT =
  `Simpan hasil dari ${PRODUCT_STEP_LABELS.finalReview} ke daftar test scenario. Nama scenario diambil dari input modal.`;
