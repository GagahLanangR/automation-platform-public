export function LandingCtaSection() {
  return (
    <section
      id="cta"
      className="relative overflow-hidden bg-[#07100F] px-6 py-24 text-center text-white lg:px-8"
    >
      <div className="absolute inset-0 bg-[linear-gradient(120deg,rgba(141,247,193,.12),transparent_35%,rgba(159,215,255,.12))]" />
      <div className="relative mx-auto max-w-4xl">
        <span className="inline-flex rounded-lg bg-white/10 px-4 py-2 text-xs font-semibold uppercase text-[#8DF7C1]">
          100% Free &amp; Open Source
        </span>
        <h2 className="mt-6 font-[var(--font-landing-display)] text-4xl font-extrabold sm:text-6xl">
          Siap ubah testing manual menjadi workflow QA yang bisa dipakai ulang?
        </h2>
        <p className="mx-auto mt-5 max-w-2xl text-lg leading-8 text-white/60">
          Seluruh platform ini gratis dan open source — daftar dan langsung
          pakai, atau self-host di infrastruktur sendiri. Tanpa kartu kredit,
          tanpa fitur yang dikunci.
        </p>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
          <a
            href="/register"
            className="inline-flex items-center rounded-lg bg-[#8DF7C1] px-7 py-3.5 text-base font-bold text-[#06110F] transition hover:bg-[#B9FFD8]"
          >
            Mulai Gratis Sekarang
          </a>
          <a
            href="#plans"
            className="inline-flex items-center rounded-lg border border-white/40 px-7 py-3.5 text-base font-semibold text-white transition hover:bg-white/10"
          >
            Pelajari Lebih Lanjut
          </a>
        </div>
        <p className="mt-4 text-sm text-white/45">
          Cocok untuk QA Engineer, Automation Engineer, dan Team Lead yang ingin
          mulai cepat — tanpa biaya, tanpa komitmen.
        </p>
      </div>
    </section>
  );
}
