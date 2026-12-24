const termsItems = [
  {
    title: 'Penggunaan layanan',
    body:
      'NovaAssure disediakan untuk membantu tim menyusun, menjalankan, dan memantau automation workflow. Pengguna bertanggung jawab memastikan setiap penggunaan, data, credential, target URL, script, dan akses yang dimasukkan ke layanan telah memiliki izin yang sah.',
  },
  {
    title: 'Batasan Free Plan',
    body:
      'Free Plan memiliki batas penggunaan, kuota, retensi, fitur, dan prioritas layanan yang dapat berubah sewaktu-waktu sesuai kebijakan operasional NovaAssure. NovaAssure dapat menunda, membatasi, menghentikan, atau menolak aktivitas yang dianggap berisiko, melanggar ketentuan, atau mengganggu stabilitas layanan.',
  },
  {
    title: 'Tanggung jawab pengguna',
    body:
      'Pengguna wajib menjaga keamanan akun, workspace, data uji, konfigurasi, credential, serta hasil automation. Setiap tindakan yang dilakukan melalui akun pengguna dianggap sebagai tindakan pengguna tersebut atau pihak yang memperoleh akses melalui pengguna.',
  },
  {
    title: 'Pembatasan tanggung jawab',
    body:
      'Sejauh diizinkan oleh hukum yang berlaku, NovaAssure tidak bertanggung jawab atas kehilangan data, kerusakan sistem, gangguan akses, kegagalan automation, hasil pengujian yang tidak akurat, downtime, kehilangan keuntungan, kerugian bisnis, atau konsekuensi lain yang timbul dari penggunaan maupun ketidakmampuan menggunakan layanan.',
  },
  {
    title: 'Perubahan layanan',
    body:
      'NovaAssure dapat memperbarui, mengubah, menonaktifkan, membatasi, atau menghentikan fitur tertentu tanpa kewajiban memberikan kompensasi. Perubahan dapat dilakukan untuk alasan keamanan, performa, kepatuhan, pemeliharaan, atau pengembangan produk.',
  },
];

const privacyItems = [
  {
    title: 'Data yang diproses',
    body:
      'NovaAssure dapat memproses data akun, workspace, project, scenario, test data, log eksekusi, metadata perangkat, telemetry teknis, dan informasi lain yang diperlukan untuk menjalankan, mengamankan, memelihara, dan meningkatkan layanan.',
  },
  {
    title: 'Penggunaan data',
    body:
      'Data digunakan untuk autentikasi, penyediaan fitur, debugging, audit keamanan, pencegahan penyalahgunaan, peningkatan kualitas layanan, komunikasi operasional, dan kepentingan bisnis NovaAssure yang sah.',
  },
  {
    title: 'Data sensitif dan credential',
    body:
      'Pengguna bertanggung jawab atas data sensitif yang dimasukkan ke NovaAssure. NovaAssure menerapkan pengamanan yang wajar, namun tidak menjamin bahwa setiap data, credential, log, file, atau hasil automation akan selalu bebas dari risiko kehilangan, kerusakan, akses tidak sah, atau gangguan teknis.',
  },
  {
    title: 'Pihak ketiga dan infrastruktur',
    body:
      'Layanan dapat bergantung pada penyedia infrastruktur, database, hosting, verifikasi anti-spam, AI provider, dan layanan pendukung lain. Gangguan, perubahan, pembatasan, atau kegagalan dari pihak ketiga berada di luar kendali penuh NovaAssure.',
  },
  {
    title: 'Retensi dan penghapusan',
    body:
      'NovaAssure dapat menyimpan data selama diperlukan untuk operasional, keamanan, audit, kepatuhan, penyelesaian sengketa, atau kepentingan bisnis yang sah. Penghapusan data dapat tunduk pada jadwal retensi, backup, batasan teknis, dan kewajiban hukum.',
  },
];

function LegalSection({
  id,
  eyebrow,
  title,
  intro,
  items,
}: {
  id: string;
  eyebrow: string;
  title: string;
  intro: string;
  items: Array<{ title: string; body: string }>;
}) {
  return (
    <section id={id} className="scroll-mt-10 border-t border-[#dce7e1] py-14">
      <div className="max-w-3xl">
        <p className="text-xs font-black uppercase tracking-[0.18em] text-[#0d7f58]">
          {eyebrow}
        </p>
        <h2 className="mt-3 text-3xl font-black text-[#10201b] md:text-4xl">
          {title}
        </h2>
        <p className="mt-4 text-base leading-8 text-[#52615a]">{intro}</p>
      </div>

      <div className="mt-8 grid gap-4">
        {items.map((item, index) => (
          <article
            key={item.title}
            className="grid gap-4 rounded-lg border border-[#dce7e1] bg-white p-5 shadow-[0_18px_50px_rgba(16,32,27,0.05)] md:grid-cols-[48px_1fr]"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-[#edf6ef] text-sm font-black text-[#0d7f58]">
              {String(index + 1).padStart(2, '0')}
            </div>
            <div>
              <h3 className="text-lg font-black text-[#10201b]">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-7 text-[#52615a]">
                {item.body}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function TermsPrivacyPage() {
  return (
    <main className="min-h-screen bg-[#f6faf7] text-[#10201b]">
      <section className="border-b border-[#dce7e1] bg-[#10201b] px-6 py-16 text-white md:px-10">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-end">
          <div>
            <a href="/" className="text-lg font-black text-white">
              Nova<span className="text-[#8df7c1]">Assure</span>
            </a>
            <p className="mt-12 text-xs font-black uppercase tracking-[0.2em] text-[#8df7c1]">
              Legal Center
            </p>
            <h1 className="mt-4 max-w-3xl text-4xl font-black leading-tight md:text-6xl">
              Ketentuan Layanan dan Kebijakan Privasi NovaAssure
            </h1>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/[0.06] p-5 text-sm leading-7 text-white/70">
            <p>
              Dokumen ini menjelaskan hak, batasan, dan tanggung jawab saat
              menggunakan NovaAssure. Dengan membuat akun, mengakses, atau
              menggunakan layanan, pengguna dianggap telah membaca, memahami,
              dan menyetujui ketentuan ini.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <a
                href="#terms"
                className="rounded-md bg-[#8df7c1] px-4 py-2 text-sm font-black text-[#10201b]"
              >
                Ketentuan Layanan
              </a>
              <a
                href="#privacy"
                className="rounded-md border border-white/15 px-4 py-2 text-sm font-black text-white"
              >
                Kebijakan Privasi
              </a>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-6 py-10 md:px-10">
        <div className="rounded-lg border border-[#dce7e1] bg-[#fffdf8] p-5 text-sm leading-7 text-[#52615a]">
          <strong className="text-[#10201b]">Catatan penting:</strong> NovaAssure
          disediakan sebagaimana adanya. Pengguna bertanggung jawab atas
          penggunaan layanan, keamanan akun, konfigurasi automation, dan data
          yang dimasukkan ke dalam workspace.
        </div>

        <LegalSection
          id="terms"
          eyebrow="Terms of Service"
          title="Ketentuan Layanan"
          intro="Ketentuan ini berlaku untuk seluruh pengguna, workspace, project, scenario, data uji, dan aktivitas automation yang dilakukan melalui NovaAssure."
          items={termsItems}
        />

        <LegalSection
          id="privacy"
          eyebrow="Privacy Policy"
          title="Kebijakan Privasi"
          intro="Kebijakan ini menjelaskan bagaimana NovaAssure memproses data untuk menjalankan layanan dan menjaga operasional platform."
          items={privacyItems}
        />

        <section className="border-t border-[#dce7e1] py-14">
          <div className="rounded-lg bg-[#10201b] p-6 text-white md:p-8">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#8df7c1]">
              Acceptance
            </p>
            <h2 className="mt-3 text-2xl font-black md:text-3xl">
              Persetujuan pengguna
            </h2>
            <p className="mt-4 max-w-4xl text-sm leading-7 text-white/70">
              Dengan melanjutkan pendaftaran atau menggunakan NovaAssure,
              pengguna menyetujui ketentuan ini, termasuk batasan tanggung
              jawab, batasan layanan, retensi data, penggunaan penyedia pihak
              ketiga, dan hak NovaAssure untuk melakukan perubahan layanan
              sesuai kebutuhan operasional.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
