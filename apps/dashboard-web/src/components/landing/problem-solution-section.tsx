import { problemCards, solutionPoints } from "@/features/landing/constants";

export function ProblemSolutionSection() {
  return (
    <section id="problem" className="bg-[#F3F7F4] px-6 py-24 lg:px-8">
      <div className="mx-auto grid max-w-6xl gap-16 lg:grid-cols-2 lg:items-center">
        <div>
          <span className="inline-flex rounded-lg bg-[#FFF3D8] px-4 py-2 text-xs font-semibold uppercase text-[#956013]">
            Problem & Solution
          </span>
          <h2 className="mt-6 max-w-xl font-[var(--font-landing-display)] text-4xl font-bold text-[#07100F] sm:text-5xl">
            Stop merapikan script test dari banyak tempat
          </h2>
          <p className="mt-5 max-w-xl text-lg leading-8 text-[#6B6F7C]">
            NovaAssure membantu tim membangun scenario, memilih data input,
            menjalankan validasi, membaca failure, dan membersihkan draft yang
            salah dari satu pengalaman kerja.
          </p>

          <div className="mt-8 space-y-4">
            {solutionPoints.map((point) => (
              <div key={point} className="flex items-start gap-3">
                <div className="mt-1 inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[#DFF7EC] text-[11px] font-bold text-[#0D8C61]">
                  OK
                </div>
                <p className="text-[15px] leading-7 text-[#3A3D47]">{point}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {problemCards.map((item) => (
            <article
              key={item.title}
              className="flex gap-4 rounded-lg border border-[#DCE7E1] bg-white px-5 py-5"
            >
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#FFF3D8] text-xs font-bold text-[#07100F]">
                {item.code}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#07100F]">
                  {item.title}
                </h3>
                <p className="mt-1 text-sm leading-6 text-[#6B6F7C]">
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
