import { workflowSteps } from "@/features/landing/constants";

export function HowItWorksSection() {
  return (
    <section id="how" className="bg-[#07100F] px-6 py-24 text-white lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="text-center">
          <span className="inline-flex rounded-lg bg-white/10 px-4 py-2 text-xs font-semibold uppercase text-[#8DF7C1]">
            Workflow
          </span>
          <h2 className="mx-auto mt-6 max-w-3xl font-[var(--font-landing-display)] text-4xl font-bold sm:text-5xl">
            Jalur kerja baru dari build, validate, repair, sampai publish
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-8 text-white/50">
            Flow ini mengikuti pengembangan sekarang: scenario-centric,
            test data yang aman, validasi terarah, AI Fix saat gagal, dan
            catalog scenario yang bisa dipakai ulang.
          </p>
        </div>

        <div className="relative mt-14 grid gap-10 xl:grid-cols-5">
          <div className="absolute left-8 right-8 top-7 hidden h-0.5 bg-gradient-to-r from-[#8DF7C1] via-[#9FD7FF] to-[#FFD98B] xl:block" />
          {workflowSteps.map((step, index) => (
            <div key={step.title} className="relative text-center">
              <div className="relative z-10 mx-auto flex h-14 w-14 items-center justify-center rounded-lg border-2 border-white/10 bg-[#111D21] font-[var(--font-landing-display)] text-lg font-bold text-[#8DF7C1] transition hover:border-[#8DF7C1] hover:bg-[#12382B] hover:text-white">
                {String(index + 1).padStart(2, "0")}
              </div>
              <h3 className="mt-4 font-[var(--font-landing-display)] text-base font-semibold text-white/90">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-7 text-white/40">
                {step.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
