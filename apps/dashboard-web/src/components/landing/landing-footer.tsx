import { footerGroups } from "@/features/landing/constants";

export function LandingFooter() {
  return (
    <footer className="bg-[#07100F] px-6 pb-8 pt-16 text-white/50 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-12 md:grid-cols-[2fr_1fr_1fr]">
          <div>
            <a
              href="#hero"
              className="font-[var(--font-landing-display)] text-xl font-extrabold text-white"
            >
              Nova<span className="text-[#8DF7C1]">Assure</span>
            </a>
            <p className="mt-3 max-w-md text-sm leading-7 text-white/40">
              Platform automation testing untuk scenario builder, Project Test
              Data, AI Fix, execution history, dan scenario catalog yang lebih
              terpusat.
            </p>
          </div>

          {footerGroups.map((group) => (
            <div key={group.title}>
              <h4 className="font-[var(--font-landing-display)] text-sm font-semibold uppercase text-white/70">
                {group.title}
              </h4>
              <ul className="mt-4 space-y-2">
                {group.links.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      className="text-sm text-white/40 transition hover:translate-x-1 hover:text-white/80"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-white/10 pt-6 text-xs text-white/40 md:flex-row md:items-center md:justify-between">
          <div>(c) 2026 NovaAssure. All rights reserved.</div>
          <div className="flex items-center gap-6">
            <a
              href="/legal/terms-privacy#privacy"
              className="transition hover:text-white/60"
            >
              Privacy
            </a>
            <a
              href="/legal/terms-privacy#terms"
              className="transition hover:text-white/60"
            >
              Terms
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
