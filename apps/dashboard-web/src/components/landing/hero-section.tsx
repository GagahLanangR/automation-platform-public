import { DashboardPreview } from "./dashboard-preview";

import { heroStats } from "@/features/landing/constants";

export function HeroSection() {
  return (
    <section
      id="hero"
      className="relative overflow-hidden bg-[#07100F] px-6 pb-14 pt-24 text-white lg:px-8"
    >
      <div className="absolute inset-0 bg-[linear-gradient(120deg,rgba(7,16,15,.96),rgba(15,40,34,.82)_45%,rgba(12,23,31,.92))]" />
      <div className="absolute inset-x-0 top-0 h-40 bg-[linear-gradient(180deg,rgba(141,247,193,.18),transparent)]" />
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] bg-[size:72px_72px]" />
      <div className="absolute bottom-0 left-0 right-0 h-36 bg-[linear-gradient(180deg,transparent,#07100F)]" />

      <div className="relative mx-auto flex min-h-[86vh] w-full max-w-6xl flex-col justify-center">
        <div className="max-w-4xl">
          <div className="inline-flex items-center gap-2 rounded-lg border border-[#8DF7C1]/25 bg-[#12382B]/80 px-4 py-2 text-xs font-semibold uppercase text-[#B9FFD8]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#4EFF9A]" />
            Free &amp; open source untuk tim QA
          </div>

          <h1 className="mt-6 font-[var(--font-landing-display)] text-5xl font-extrabold leading-none text-white sm:text-6xl lg:text-[5rem]">
            Platform QA Automation untuk Tim Modern
          </h1>

          <p className="mt-6 max-w-xl text-lg font-light leading-8 text-white/70">
            Buat, validasi, dan perbaiki test scenarios dengan AI-powered
            automation. Sepenuhnya gratis dan open source — pakai langsung
            atau self-host di infrastruktur Anda sendiri.
          </p>

          <div className="mt-10 flex flex-wrap gap-4">
            <a
              href="/register"
              className="inline-flex items-center rounded-lg bg-[#8DF7C1] px-7 py-3.5 text-base font-bold text-[#06110F] transition hover:bg-[#B9FFD8]"
            >
              Mulai Gratis Sekarang
            </a>
            <a
              href="#product-preview"
              className="inline-flex items-center rounded-lg border border-white/30 px-7 py-3.5 text-base font-semibold text-white transition hover:bg-white/10"
            >
              Lihat Demo Produk
            </a>
          </div>

          <p className="mt-4 text-sm font-medium text-white/55">
            100% gratis dan open source — tanpa kartu kredit, tanpa tier
            berbayar, tanpa fitur yang dikunci.
          </p>

          <div className="mt-10 grid gap-4 border-t border-white/10 pt-6 sm:grid-cols-3">
            {heroStats.map((item) => (
              <div key={item.label} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
                <div className="font-[var(--font-landing-display)] text-3xl font-bold text-white">
                  {item.value}
                </div>
                <div className="mt-1 text-sm text-white/50">{item.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div id="product-preview" className="mt-12">
          <DashboardPreview />
        </div>
      </div>
    </section>
  );
}
