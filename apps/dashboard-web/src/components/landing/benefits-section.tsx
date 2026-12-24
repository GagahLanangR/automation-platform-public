import { benefitItems } from "@/features/landing/constants";

const benefitThemes: Record<string, string> = {
  ink: "bg-[#07100F] text-white",
  green: "bg-[#0D4A34] text-white",
  amber: "bg-[#FFF3D8] text-[#24170A]",
  blue: "bg-[#EAF6FF] text-[#07100F]",
};

export function BenefitsSection() {
  return (
    <section id="benefits" className="bg-white px-6 py-24 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="text-center">
          <span className="inline-flex rounded-lg bg-[#E5F7F1] px-4 py-2 text-xs font-semibold uppercase text-[#0D8C61]">
            Benefits
          </span>
          <h2 className="mx-auto mt-6 max-w-3xl font-[var(--font-landing-display)] text-4xl font-bold text-[#07100F] sm:text-5xl">
            Lebih kuat untuk tim yang sudah mulai memakai automation harian
          </h2>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {benefitItems.map((item) => (
            <article
              key={item.title}
              className={`relative overflow-hidden rounded-lg p-8 ${benefitThemes[item.theme]}`}
            >
              <h3 className="font-[var(--font-landing-display)] text-2xl font-bold">
                {item.title}
              </h3>
              <p className="mt-3 max-w-md text-sm leading-7 opacity-80">
                {item.description}
              </p>
              <div className="absolute bottom-0 right-3 font-[var(--font-landing-display)] text-6xl font-extrabold opacity-10">
                {item.theme.slice(0, 1).toUpperCase()}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
