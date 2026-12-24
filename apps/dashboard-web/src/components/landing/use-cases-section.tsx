import { useCases } from "@/features/landing/constants";

type UseCaseCode = (typeof useCases)[number]["code"];

const useCaseIcons: Record<UseCaseCode, JSX.Element> = {
  QA: (
    <>
      <path d="M12 3.5 19 6v5.4c0 4.1-2.7 7.7-7 9.1-4.3-1.4-7-5-7-9.1V6l7-2.5Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  AE: (
    <>
      <path d="m8 9-3 3 3 3" />
      <path d="m16 9 3 3-3 3" />
      <path d="m14 5-4 14" />
      <path d="M19.5 6.5 21 8l-1.5 1.5" />
    </>
  ),
  TL: (
    <>
      <path d="M4 19V5" />
      <path d="M4 19h16" />
      <path d="M8 16v-5" />
      <path d="M12 16V8" />
      <path d="M16 16v-3" />
      <path d="M7 6h10" />
    </>
  ),
};

function UseCaseIcon({ code }: { code: UseCaseCode }) {
  return (
    <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg bg-[#07100F] text-white">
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
        {useCaseIcons[code]}
      </svg>
    </div>
  );
}

export function UseCasesSection() {
  return (
    <section id="usecases" className="bg-[#F3F7F4] px-6 py-24 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="text-center">
          <span className="inline-flex rounded-lg bg-[#EEF7FF] px-4 py-2 text-xs font-semibold uppercase text-[#226B9B]">
            Use Cases
          </span>
          <h2 className="mx-auto mt-6 max-w-3xl font-[var(--font-landing-display)] text-4xl font-bold text-[#07100F] sm:text-5xl">
            Cocok untuk tim yang butuh builder dan operational visibility
          </h2>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {useCases.map((item) => (
            <article
              key={item.title}
              className="rounded-lg border border-[#DCE7E1] bg-white p-7 transition hover:-translate-y-1 hover:border-[#0D8C61] hover:shadow-[0_14px_30px_rgba(13,140,97,.07)]"
            >
              <UseCaseIcon code={item.code} />
              <h3 className="mt-5 font-[var(--font-landing-display)] text-xl font-semibold text-[#07100F]">
                {item.title}
              </h3>
              <p className="mt-3 text-sm leading-7 text-[#6B6F7C]">
                {item.description}
              </p>
              <a
                href={item.href}
                className="mt-5 inline-flex text-sm font-bold text-[#0D8C61] transition hover:text-[#07100F]"
              >
                {item.cta}
              </a>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
