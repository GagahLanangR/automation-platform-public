import { whyItems } from "@/features/landing/constants";

export function WhyChooseSection() {
  return (
    <section className="bg-[#F3F7F4] px-6 py-24 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="text-center">
          <span className="inline-flex rounded-lg bg-white px-4 py-2 text-xs font-semibold uppercase text-[#0D8C61]">
            Why Us
          </span>
          <h2 className="mx-auto mt-6 max-w-3xl font-[var(--font-landing-display)] text-4xl font-bold text-[#07100F] sm:text-5xl">
            Kenapa landing ini sekarang lebih sesuai dengan arah produk
          </h2>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {whyItems.map((item) => (
            <article
              key={item.number}
              className="grid grid-cols-[auto_1fr] gap-4 rounded-lg border border-[#DCE7E1] bg-white p-7"
            >
              <div className="font-[var(--font-landing-display)] text-4xl font-extrabold leading-none text-[#EFEFEB]">
                {item.number}
              </div>
              <div>
                <h3 className="font-[var(--font-landing-display)] text-lg font-semibold text-[#07100F]">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-7 text-[#6B6F7C]">
                  {item.description}
                </p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
