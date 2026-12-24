import { freemiumPlanTiers } from "@/features/landing/constants";

export function FreemiumPlanSection() {
  return (
    <section id="plans" className="bg-[#F7FAF8] px-6 py-24 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:items-end">
          <div>
            <span className="inline-flex rounded-lg bg-[#DFF7EC] px-4 py-2 text-xs font-semibold uppercase text-[#0D8C61]">
              Free &amp; Open Source
            </span>
            <h2 className="mt-6 font-[var(--font-landing-display)] text-4xl font-bold leading-tight text-[#07100F] sm:text-5xl">
              Gratis selamanya, terbuka untuk semua.
            </h2>
            <p className="mt-5 text-lg leading-8 text-[#6B6F7C]">
              Tidak ada tier berbayar dan tidak ada fitur yang dikunci. Seluruh
              platform ini open source — pakai langsung, self-host di
              infrastruktur sendiri, dan ikut berkontribusi lewat GitHub.
            </p>
          </div>

          <div className="rounded-lg border border-[#DCE7E1] bg-white p-5">
            <div className="grid gap-4 md:grid-cols-3">
              {freemiumPlanTiers.map((tier) => {
                const ctaClass = [
                  "mt-5 inline-flex w-full items-center justify-center rounded-lg px-4 py-2.5 text-sm font-bold transition",
                  tier.tone === "primary"
                    ? "bg-[#0D8C61] text-white hover:bg-[#0B744F]"
                    : "border border-[#B8C9C0] text-[#26342F] hover:border-[#0D8C61] hover:text-[#0D8C61]",
                ].join(" ");

                return (
                  <article
                    key={tier.name}
                    className={[
                      "rounded-lg border p-5",
                      tier.disabled ? "opacity-70" : "",
                      tier.tone === "primary"
                        ? "border-[#0D8C61] bg-[#F0FBF5]"
                        : "border-[#E4ECE8] bg-white",
                    ].join(" ")}
                  >
                    <div className="text-xs font-semibold uppercase text-[#0D8C61]">
                      {tier.name}
                    </div>
                    <div className="mt-2 font-[var(--font-landing-display)] text-2xl font-bold text-[#07100F]">
                      {tier.price}
                    </div>
                    <p className="mt-3 min-h-[72px] text-sm leading-6 text-[#6B6F7C]">
                      {tier.description}
                    </p>
                    <ul className="mt-4 space-y-2 text-sm text-[#33433D]">
                      {tier.highlights.map((item) => (
                        <li key={item} className="flex gap-2">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0D8C61]" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    {tier.disabled ? (
                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        className="mt-5 inline-flex w-full cursor-not-allowed items-center justify-center rounded-lg border border-[#D6E1DC] bg-[#F1F5F3] px-4 py-2.5 text-sm font-bold text-[#7E8D86]"
                      >
                        Segera hadir
                      </button>
                    ) : (
                      <a
                        href={tier.href}
                        {...(tier.href.startsWith("http")
                          ? { target: "_blank", rel: "noopener noreferrer" }
                          : {})}
                        className={ctaClass}
                      >
                        {tier.cta}
                      </a>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
