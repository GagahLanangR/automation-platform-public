export const dashboardTabs = [
  {
    key: "scenario-builder",
    label: "Scenario Builder",
    eyebrow: "Create Scenarios",
    title: "Capek bikin test script manual? Susun scenario dari browser flow.",
    description:
      "Mulai dari target halaman, pilih elemen penting, tentukan action, review selector, lalu simpan scenario yang siap divalidasi tim.",
    metrics: [
      { label: "Authoring flow", value: "guided", tone: "green" },
      { label: "Selector review", value: "stable", tone: "blue" },
      { label: "Publish path", value: "ready", tone: "amber" },
    ],
    items: [
      {
        title: "Alur pembuatan scenario",
        badge: "Build",
        text: "Step pembuatan scenario dibuat bertahap agar user tahu kapan memilih target, mengisi aksi, review hasil, dan menyimpan.",
      },
      {
        title: "Rekomendasi selector",
        badge: "Smart",
        text: "Sistem membantu memilih selector yang lebih stabil tanpa membuat user harus membaca detail teknis yang tidak perlu.",
      },
      {
        title: "Edit sebelum publish",
        badge: "Review",
        text: "Hasil draft tetap bisa ditinjau dan disesuaikan sebelum masuk ke daftar scenario yang bisa dipakai ulang.",
      },
      {
        title: "Cleanup dari UI",
        badge: "Clean",
        text: "Project atau file yang salah dibuat bisa dibersihkan lewat UI dengan konfirmasi yang jelas.",
      },
    ],
  },
  {
    key: "test-data",
    label: "Test Data",
    eyebrow: "Secure Test Inputs",
    title: "Stop copy-paste value test berulang. Bind sekali, pakai lagi.",
    description:
      "Element fill/type bisa memakai input manual atau mengambil value dari Project Test Data. Untuk field sensitif, UI menyimpan referensi tanpa menampilkan nilai asli.",
    metrics: [
      { label: "Value source", value: "bind", tone: "blue" },
      { label: "Sensitive field", value: "masked", tone: "green" },
      { label: "Reuse data", value: "faster", tone: "amber" },
    ],
    items: [
      {
        title: "Sumber value per element",
        badge: "Bind",
        text: "User bisa memilih value manual atau binding dari data project untuk input seperti username, email, kode OTP, atau password.",
      },
      {
        title: "Field sensitif tetap aman",
        badge: "Safe",
        text: "Nilai sensitif tidak perlu ditampilkan ulang ketika scenario diedit atau direview.",
      },
      {
        title: "Data dapat dipakai ulang",
        badge: "Reuse",
        text: "Scenario yang berbeda bisa memakai kumpulan data yang sama tanpa mengetik ulang value berulang kali.",
      },
      {
        title: "Cocok untuk variasi test",
        badge: "Case",
        text: "Tim bisa menyiapkan beberapa data validasi untuk skenario login, form, dan flow transaksi.",
      },
    ],
  },
  {
    key: "ai-fix",
    label: "AI Fix",
    eyebrow: "Failure Assistance",
    title: "Validasi gagal bukan akhir flow. AI Fix bantu lanjutkan.",
    description:
      "Jika scenario gagal saat divalidasi, UI menampilkan bantuan AI untuk membaca ringkasan masalah, memberi saran perbaikan, dan membantu user mencoba ulang.",
    metrics: [
      { label: "Failure summary", value: "clear", tone: "amber" },
      { label: "AI suggestion", value: "assist", tone: "blue" },
      { label: "Retry flow", value: "simple", tone: "green" },
    ],
    items: [
      {
        title: "AI Fix saat gagal",
        badge: "Fix",
        text: "Bantuan muncul dari konteks validasi yang gagal, bukan sebagai fitur terpisah yang membuat user bingung.",
      },
      {
        title: "Ringkasan masalah",
        badge: "Read",
        text: "User melihat penyebab yang lebih mudah dipahami tanpa harus membaca log panjang dari awal.",
      },
      {
        title: "Perbaikan tetap direview",
        badge: "Guard",
        text: "Saran AI tetap berada dalam alur review agar user bisa memahami perubahan sebelum melanjutkan.",
      },
      {
        title: "Coba ulang validasi",
        badge: "Retry",
        text: "Setelah perbaikan, user bisa menjalankan validasi ulang untuk memastikan scenario sudah siap.",
      },
    ],
  },
  {
    key: "execution-history",
    label: "Execution History",
    eyebrow: "Run Visibility",
    title: "Semua hasil run bisa ditelusuri tanpa kehilangan konteks.",
    description:
      "Riwayat eksekusi membantu user melihat status run, ringkasan langkah, hasil gagal/berhasil, dan catatan penting tanpa kehilangan konteks scenario.",
    metrics: [
      { label: "Run status", value: "tracked", tone: "green" },
      { label: "Step summary", value: "visible", tone: "blue" },
      { label: "Search", value: "faster", tone: "amber" },
    ],
    items: [
      {
        title: "Status validasi",
        badge: "Status",
        text: "User dapat melihat apakah validasi sedang berjalan, berhasil, gagal, atau perlu dicek ulang.",
      },
      {
        title: "Ringkasan langkah",
        badge: "Steps",
        text: "Hasil per langkah dibuat lebih mudah dipahami untuk mempercepat troubleshooting.",
      },
      {
        title: "Pencarian riwayat",
        badge: "Search",
        text: "Cari riwayat berdasarkan nama scenario, modul, atau ringkasan hasil yang relevan.",
      },
      {
        title: "Bukti hasil run",
        badge: "Proof",
        text: "User bisa membuka hasil yang diperlukan untuk review tim atau follow-up perbaikan.",
      },
    ],
  },
  {
    key: "scenario-catalog",
    label: "Scenario Catalog",
    eyebrow: "Reusable Test Assets",
    title: "Scenario yang selesai dibuat menjadi aset test yang rapi.",
    description:
      "Hasil authoring tidak berhenti sebagai draft. Scenario dapat masuk ke catalog, diedit kembali, dipakai ulang, dan dijadikan dasar validasi berikutnya.",
    metrics: [
      { label: "Catalog", value: "organized", tone: "green" },
      { label: "Reuse", value: "quick", tone: "blue" },
      { label: "Review", value: "clean", tone: "amber" },
    ],
    items: [
      {
        title: "Daftar scenario",
        badge: "List",
        text: "Scenario yang sudah disimpan bisa ditemukan kembali dengan struktur yang lebih rapi.",
      },
      {
        title: "Edit file existing",
        badge: "Edit",
        text: "User bisa memilih file yang sudah ada untuk maintenance, review cepat, dan validasi ulang.",
      },
      {
        title: "Publish dengan metadata",
        badge: "Meta",
        text: "Scenario dapat dilengkapi nama dan ringkasan agar lebih mudah dipahami oleh tim.",
      },
      {
        title: "Alur tetap konsisten",
        badge: "Flow",
        text: "Buat baru, edit existing, validasi, dan publish tetap memakai pengalaman yang searah.",
      },
    ],
  },
] as const;

export const heroStats = [
  {
    value: "100%",
    label: "Open source — semua fitur gratis tanpa tier berbayar",
  },
  {
    value: "AI",
    label: "Scenario builder, auto-fix, dan requirement intelligence",
  },
  {
    value: "Segera",
    label: "Self-host & kode publik di GitHub — segera hadir",
  },
] as const;

export const problemCards = [
  {
    code: "P1",
    title: "Scenario sering dibuat cepat, tapi sulit dirapikan",
    description:
      "Tanpa alur yang jelas, page, test, selector, dan data input mudah tercecer ketika scenario mulai bertambah.",
  },
  {
    code: "P2",
    title: "Data login dan form terlalu mudah bocor ke layar",
    description:
      "Field sensitif perlu dipakai saat validasi, tetapi tidak seharusnya tampil kembali di UI atau draft yang direview.",
  },
  {
    code: "P3",
    title: "Failure validasi perlu tindak lanjut cepat",
    description:
      "Saat scenario gagal, user perlu ringkasan masalah, bantuan perbaikan, dan jalur retry tanpa membaca semua detail mentah.",
  },
] as const;

export const solutionPoints = [
  "Buat scenario dari target halaman, selector, action, review, sampai publish.",
  "Hubungkan input ke Project Test Data agar value bisa dipakai ulang dengan aman.",
  "Baca hasil validasi, gunakan AI Fix saat gagal, lalu jalankan ulang dari alur yang sama.",
] as const;

export const featureItems = [
  {
    code: "CS",
    title: "Create Scenarios",
    description:
      "Buat scenario baru dalam alur bertahap: target URL, selector, action, review, validasi, dan publish.",
    tag: "Builder",
    cta: "Coba Scenario Builder Gratis",
    ctaNote: "Tidak perlu kartu kredit",
    href: "/register",
  },
  {
    code: "TD",
    title: "Project Test Data",
    description:
      "Kelola value test reusable, termasuk field sensitif yang tidak perlu ditampilkan ulang di UI.",
    tag: "Data",
    cta: "Mulai Setup Test Data",
    ctaNote: "Gratis & open source",
    href: "/register",
  },
  {
    code: "AI",
    title: "AI Fix",
    description:
      "Saat validasi gagal, user mendapat ringkasan masalah dan bantuan perbaikan yang tetap bisa direview.",
    tag: "Assist",
    cta: "Coba AI Fix dari Validasi",
    ctaNote: "Semua fitur terbuka — tanpa batasan plan",
    href: "#product-preview",
  },
  {
    code: "EH",
    title: "Execution History",
    description:
      "Pantau status validasi, ringkasan langkah, hasil gagal/berhasil, dan bukti hasil run.",
    tag: "History",
    cta: "Pantau Hasil Run Gratis",
    ctaNote: "Mulai dari riwayat dasar",
    href: "/register",
  },
  {
    code: "SC",
    title: "Scenario Catalog",
    description:
      "Simpan scenario sebagai aset yang bisa dicari, diedit kembali, dan dipakai ulang oleh tim.",
    tag: "Catalog",
    cta: "Kelola Scenario Pertama",
    ctaNote: "Cocok untuk onboarding tim QA",
    href: "/register",
  },
  {
    code: "CL",
    title: "UI Cleanup Controls",
    description:
      "Hapus project atau file yang salah dibuat melalui konfirmasi yang jelas di dalam aplikasi.",
    tag: "Control",
    cta: "Rapikan Workspace",
    ctaNote: "Kontrol aman dari dalam aplikasi",
    href: "/register",
  },
] as const;

// Proyek ini free & open source — tidak ada tier berbayar. Tiga pilar di bawah
// menggantikan kartu pricing lama (bentuk data dipertahankan agar section reuse).
export const GITHUB_REPO_URL = "https://github.com/GagahLanangR/automation-platform-public";

export const freemiumPlanTiers = [
  {
    name: "Open Source",
    price: "100% Gratis",
    description: "Semua fitur terbuka untuk siapa pun — tanpa tier berbayar, tanpa kartu kredit, tanpa batas fitur.",
    highlights: ["Semua fitur tanpa batasan plan", "AI scenario builder & auto-fix", "Requirement intelligence & coverage"],
    cta: "Mulai Sekarang",
    href: "/register",
    tone: "primary",
    disabled: false,
  },
  {
    name: "Self-Host",
    price: "Milik Anda",
    description: "Jalankan di infrastruktur sendiri — data, kredensial, dan hasil test tetap di tangan Anda.",
    highlights: ["Deploy di server sendiri", "Data & rahasia tidak keluar", "Konfigurasi worker fleksibel"],
    cta: "Lihat di GitHub",
    href: GITHUB_REPO_URL,
    tone: "outline",
    disabled: true,
  },
  {
    name: "Komunitas",
    price: "Terbuka",
    description: "Ikut membentuk arah produk — laporkan bug, usulkan fitur, atau kirim pull request.",
    highlights: ["Issue & diskusi terbuka", "Kontribusi lewat pull request", "Roadmap transparan"],
    cta: "Buka Issues",
    href: `${GITHUB_REPO_URL}/issues`,
    tone: "outline",
    disabled: true,
  },
] as const;

export const workflowSteps = [
  {
    title: "Buat scenario",
    description:
      "Mulai dari target halaman, pilih elemen penting, lalu susun aksi yang ingin divalidasi.",
  },
  {
    title: "Pilih sumber data",
    description:
      "Isi value manual atau hubungkan element ke Project Test Data agar input lebih reusable.",
  },
  {
    title: "Review hasil",
    description:
      "Cek selector, action, dan draft scenario sebelum disimpan atau divalidasi.",
  },
  {
    title: "Validasi",
    description:
      "Jalankan validasi untuk memastikan scenario bekerja sesuai target yang dipilih.",
  },
  {
    title: "Perbaiki dan publish",
    description:
      "Gunakan AI Fix saat gagal, lalu simpan scenario yang sudah siap ke catalog.",
  },
] as const;

export const benefitItems = [
  {
    theme: "ink",
    title: "Buat scenario tanpa loncat tool",
    description:
      "User tidak perlu loncat-loncat antar file dan catatan manual untuk membuat scenario yang siap divalidasi.",
  },
  {
    theme: "green",
    title: "Data sensitif tetap terjaga",
    description:
      "Field penting tetap bisa dipakai untuk validasi tanpa harus dipaparkan ulang di layar.",
  },
  {
    theme: "amber",
    title: "Failure lebih cepat dipahami",
    description:
      "AI Fix dan ringkasan validasi membantu user memahami apa yang perlu dicek berikutnya.",
  },
  {
    theme: "blue",
    title: "Hasil run lebih mudah dibaca tim",
    description:
      "Riwayat eksekusi, ringkasan langkah, dan catalog scenario membuat follow-up lebih jelas.",
  },
] as const;

export const whyItems = [
  {
    number: "01",
    title: "Fokus pada pekerjaan QA",
    description:
      "Landing menonjolkan pekerjaan role umum: membuat, memvalidasi, memperbaiki, dan memakai ulang scenario.",
  },
  {
    number: "02",
    title: "Copy produk tetap aman",
    description:
      "Copy menjelaskan manfaat produk tanpa membuka detail operasional yang tidak perlu diketahui user.",
  },
  {
    number: "03",
    title: "Secret-safe by design",
    description:
      "Test data sensitif diposisikan sebagai binding dan referensi, bukan teks yang perlu terlihat terus di UI.",
  },
  {
    number: "04",
    title: "Siap untuk kolaborasi QA",
    description:
      "Scenario catalog, edit existing, validasi, dan history membantu tim bekerja dari sumber informasi yang sama.",
  },
] as const;

export const useCases = [
  {
    code: "QA",
    title: "QA Engineer",
    description:
      "Mulai dari target halaman, buat scenario, jalankan validasi, lalu baca failure dengan konteks yang jelas.",
    cta: "Mulai sebagai QA Engineer",
    href: "/register",
  },
  {
    code: "AE",
    title: "Automation Engineer",
    description:
      "Review selector, edit scenario existing, hubungkan test data, dan jaga aset automation tetap reusable.",
    cta: "Coba fitur advanced",
    href: "#product-preview",
  },
  {
    code: "TL",
    title: "Team Lead",
    description:
      "Pantau progres scenario, validasi terbaru, dan hasil run yang perlu ditindaklanjuti tim.",
    cta: "Lihat alur tim",
    href: "#plans",
  },
] as const;

export const footerGroups = [
  {
    title: "Product",
    links: [
      { label: "Create Scenarios", href: "#features" },
      { label: "Project Test Data", href: "#how" },
      { label: "Execution History", href: "#benefits" },
    ],
  },
  {
    title: "Explore",
    links: [
      { label: "Masuk", href: "/login" },
      { label: "Daftar Gratis", href: "/register" },
      { label: "Create Scenarios", href: "/create-scenarios" },
      { label: "Execution History", href: "/execution-history" },
    ],
  },
] as const;
