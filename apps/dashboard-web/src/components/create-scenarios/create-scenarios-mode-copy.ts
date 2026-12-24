export type CreateScenariosModeGuide = {
  summary: string;
  title: string;
  points: string[];
};

export const CREATE_SCENARIO_MODE_GUIDE: CreateScenariosModeGuide = {
  summary: 'Cocok untuk membuat skenario baru dari analisis halaman sampai Review & Publish.',
  title: 'Panduan mode',
  points: [
    'Gunakan mode ini saat Anda ingin menyusun skenario baru dari halaman atau flow yang belum ada file Python-nya.',
    'Alur ini paling cocok untuk analisis halaman, review kualitas, review selector, lalu Review & Publish sebelum menyimpan.',
    'Pilih mode ini jika target Anda adalah membuat draft baru, bukan mengedit file yang sudah ada.',
  ],
};

export const EDIT_EXISTING_FILE_MODE_GUIDE: CreateScenariosModeGuide = {
  summary:
    'Cocok untuk mengedit file yang sudah ada. Edit manual dulu, gunakan Bantuan cepat bila perlu, lalu lanjut ke Review & Publish.',
  title: 'Panduan mode',
  points: [
    'Gunakan mode ini saat file Python sudah ada dan Anda ingin memperbaiki, menambah, atau merapikan isi file tersebut.',
    'Editor adalah area kerja utama. File aktif, Bantuan cepat, dan Bantuan selector halaman hanya helper lokal untuk file aktif.',
    'Review selector bersifat opsional, sedangkan Review & Publish tetap menjadi pengecekan terakhir sebelum menyimpan.',
  ],
};
