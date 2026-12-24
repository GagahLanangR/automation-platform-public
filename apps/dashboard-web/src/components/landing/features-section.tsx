import { featureItems } from "@/features/landing/constants";

type FeatureCode = (typeof featureItems)[number]["code"];

const featureIcons: Record<FeatureCode, JSX.Element> = {
  CS: (
    <>
      <path d="M4 6.5h16" />
      <path d="M7 12h6" />
      <path d="M7 16h10" />
      <path d="M5 3.5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" />
    </>
  ),
  TD: (
    <>
      <ellipse cx="12" cy="5.5" rx="7" ry="3" />
      <path d="M5 5.5v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
      <path d="M5 11.5v5.8c0 1.7 3.1 3 7 3s7-1.3 7-3v-5.8" />
    </>
  ),
  AI: (
    <>
      <path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4-5.7-1.8L10.2 9 12 3.5Z" />
      <path d="M18.5 16.5 19.3 19l2.2.7-2.2.7-.8 2.1-.7-2.1-2.3-.7 2.3-.7.7-2.5Z" />
    </>
  ),
  EH: (
    <>
      <path d="M4 12a8 8 0 1 0 2.3-5.7" />
      <path d="M4 5.5v4h4" />
      <path d="M12 8v5l3.5 2" />
    </>
  ),
  SC: (
    <>
      <path d="M5 5.5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2v-15Z" />
      <path d="M5 20.5a2 2 0 0 1 2-2h12" />
      <path d="M9 8h6" />
      <path d="M9 12h5" />
    </>
  ),
  CL: (
    <>
      <path d="M4 7h16" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M9 7V4h6v3" />
    </>
  ),
};

function FeatureIcon({ code }: { code: FeatureCode }) {
  return (
    <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#F3F7F4] text-[#0D8C61]">
      <svg
        aria-hidden="true"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.9"
        viewBox="0 0 24 24"
      >
        {featureIcons[code]}
      </svg>
    </div>
  );
}

export function FeaturesSection() {
  return (
    <section id="features" className="bg-white px-6 py-24 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="text-center">
          <span className="inline-flex rounded-lg bg-[#DFF7EC] px-4 py-2 text-xs font-semibold uppercase text-[#0D8C61]">
            Product Update
          </span>
          <h2 className="mx-auto mt-6 max-w-3xl font-[var(--font-landing-display)] text-4xl font-bold text-[#07100F] sm:text-5xl">
            Semua yang dibutuhkan untuk membuat test siap dijalankan
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-8 text-[#6B6F7C]">
            Mulai dari memilih element, mengisi value, memakai data test,
            menjalankan validasi, sampai membaca hasil run tanpa keluar dari
            alur utama.
          </p>
        </div>

        <div className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {featureItems.map((item) => (
            <article
              key={item.title}
              className="relative overflow-hidden rounded-lg border border-[#DCE7E1] bg-white p-7 transition hover:-translate-y-1 hover:border-[#0D8C61] hover:shadow-[0_20px_40px_rgba(13,140,97,.08)]"
            >
              <div className="absolute inset-x-0 top-0 h-1 bg-[#0D8C61]" />
              <FeatureIcon code={item.code} />
              <h3 className="mt-5 font-[var(--font-landing-display)] text-xl font-semibold text-[#07100F]">
                {item.title}
              </h3>
              <p className="mt-3 text-sm leading-7 text-[#6B6F7C]">
                {item.description}
              </p>
              <span className="mt-4 inline-flex rounded-lg bg-[#EEF7FF] px-3 py-1 text-[11px] font-semibold text-[#226B9B]">
                {item.tag}
              </span>
              <a
                href={item.href}
                className="mt-5 inline-flex text-sm font-bold text-[#0D8C61] transition hover:text-[#07100F]"
              >
                {item.cta}
              </a>
              {"ctaNote" in item ? (
                <div className="mt-2 text-xs font-medium text-[#8C958F]">
                  {item.ctaNote}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
