"use client";

import { startTransition, useMemo, useState } from "react";

import { dashboardTabs } from "@/features/landing/constants";

type DashboardTabKey = (typeof dashboardTabs)[number]["key"];
type MetricTone = (typeof dashboardTabs)[number]["metrics"][number]["tone"];

const metricToneClasses = {
  green: "border-[#2FD88F]/25 bg-[#12382B] text-[#8DF7C1]",
  amber: "border-[#F7B955]/25 bg-[#3A2A12] text-[#FFD98B]",
  blue: "border-[#66B8FF]/25 bg-[#122A3A] text-[#9FD7FF]",
} as const;

const tabIcons: Record<DashboardTabKey, JSX.Element> = {
  "scenario-builder": (
    <>
      <path d="M5 5.5h14" />
      <path d="M8 12h5" />
      <path d="M8 16h8" />
      <path d="M5 3.5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" />
    </>
  ),
  "test-data": (
    <>
      <ellipse cx="12" cy="5.5" rx="7" ry="3" />
      <path d="M5 5.5v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
      <path d="M5 11.5v5.8c0 1.7 3.1 3 7 3s7-1.3 7-3v-5.8" />
    </>
  ),
  "ai-fix": (
    <>
      <path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4-5.7-1.8L10.2 9 12 3.5Z" />
      <path d="M18.5 16.5 19.3 19l2.2.7-2.2.7-.8 2.1-.7-2.1-2.3-.7 2.3-.7.7-2.5Z" />
    </>
  ),
  "execution-history": (
    <>
      <path d="M4 12a8 8 0 1 0 2.3-5.7" />
      <path d="M4 5.5v4h4" />
      <path d="M12 8v5l3.5 2" />
    </>
  ),
  "scenario-catalog": (
    <>
      <path d="M5 5.5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2v-15Z" />
      <path d="M5 20.5a2 2 0 0 1 2-2h12" />
      <path d="M9 8h6" />
      <path d="M9 12h5" />
    </>
  ),
};

const metricIcons: Record<MetricTone, JSX.Element> = {
  green: (
    <>
      <path d="M12 3.5 19 6v5.4c0 4.1-2.7 7.7-7 9.1-4.3-1.4-7-5-7-9.1V6l7-2.5Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  blue: (
    <>
      <path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z" />
      <path d="M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />
      <path d="M12 11.9h.1" />
    </>
  ),
  amber: (
    <>
      <path d="M6 20V4" />
      <path d="M6 5h11l-1.5 4L17 13H6" />
    </>
  ),
};

const itemIcons: Record<string, JSX.Element> = {
  Build: (
    <>
      <path d="M5 5.5h14" />
      <path d="M8 12h5" />
      <path d="M8 16h8" />
      <path d="M5 3.5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" />
    </>
  ),
  Smart: (
    <>
      <path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4-5.7-1.8L10.2 9 12 3.5Z" />
      <path d="M18.5 16.5 19.2 19l2.3.7-2.3.7-.7 2.1-.8-2.1-2.2-.7 2.2-.7.8-2.5Z" />
    </>
  ),
  Review: (
    <>
      <path d="M4 6.5h16" />
      <path d="M7 11h7" />
      <path d="M7 15h4" />
      <path d="m14.5 16.5 1.7 1.7 3.3-3.4" />
    </>
  ),
  Clean: (
    <>
      <path d="M4 7h16" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M9 7V4h6v3" />
    </>
  ),
  Bind: (
    <>
      <path d="M9.5 7.5 8 6a3.5 3.5 0 0 0-5 5l2 2a3.5 3.5 0 0 0 5 0l.5-.5" />
      <path d="m14.5 16.5 1.5 1.5a3.5 3.5 0 0 0 5-5l-2-2a3.5 3.5 0 0 0-5 0l-.5.5" />
      <path d="m8.5 15.5 7-7" />
    </>
  ),
  Safe: (
    <>
      <path d="M7 11V8a5 5 0 0 1 10 0v3" />
      <path d="M6 11h12v9H6z" />
      <path d="M12 15v2" />
    </>
  ),
  Reuse: (
    <>
      <path d="M17 4v5h-5" />
      <path d="M7 20v-5h5" />
      <path d="M18.5 9A7 7 0 0 0 6.2 6.2" />
      <path d="M5.5 15a7 7 0 0 0 12.3 2.8" />
    </>
  ),
  Case: (
    <>
      <path d="M6 7h12" />
      <path d="M6 12h12" />
      <path d="M6 17h8" />
      <path d="M4 4h16v16H4z" />
    </>
  ),
  Fix: (
    <>
      <path d="m14.5 5 4.5 4.5" />
      <path d="M7 17 17 7l2 2L9 19H7v-2Z" />
      <path d="M4 20h16" />
    </>
  ),
  Read: (
    <>
      <path d="M4 5.5h7a3 3 0 0 1 3 3v12a3 3 0 0 0-3-3H4v-12Z" />
      <path d="M14 8.5a3 3 0 0 1 3-3h3v12h-3a3 3 0 0 0-3 3" />
    </>
  ),
  Guard: (
    <>
      <path d="M12 3.5 19 6v5.4c0 4.1-2.7 7.7-7 9.1-4.3-1.4-7-5-7-9.1V6l7-2.5Z" />
      <path d="M12 8v4" />
      <path d="M12 15.5h.1" />
    </>
  ),
  Retry: (
    <>
      <path d="M4 12a8 8 0 1 0 2.3-5.7" />
      <path d="M4 5.5v4h4" />
    </>
  ),
  Status: (
    <>
      <path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  Steps: (
    <>
      <path d="M6 6h.1" />
      <path d="M6 12h.1" />
      <path d="M6 18h.1" />
      <path d="M10 6h8" />
      <path d="M10 12h8" />
      <path d="M10 18h8" />
    </>
  ),
  Search: (
    <>
      <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z" />
      <path d="m16 16 4 4" />
    </>
  ),
  Proof: (
    <>
      <path d="M5 4h14v16H5z" />
      <path d="m8 13 2 2 5-5" />
    </>
  ),
  List: (
    <>
      <path d="M8 6h12" />
      <path d="M8 12h12" />
      <path d="M8 18h12" />
      <path d="M4 6h.1" />
      <path d="M4 12h.1" />
      <path d="M4 18h.1" />
    </>
  ),
  Edit: (
    <>
      <path d="M5 19h4l10-10-4-4L5 15v4Z" />
      <path d="m13.5 6.5 4 4" />
    </>
  ),
  Meta: (
    <>
      <path d="M5 5h14v14H5z" />
      <path d="M8 9h8" />
      <path d="M8 13h5" />
      <path d="M8 17h8" />
    </>
  ),
  Flow: (
    <>
      <path d="M5 7h4v4H5z" />
      <path d="M15 13h4v4h-4z" />
      <path d="M9 9h3a4 4 0 0 1 4 4" />
    </>
  ),
};

function PreviewIcon({
  children,
  className = "h-4 w-4",
}: {
  children: JSX.Element;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.9"
      viewBox="0 0 24 24"
    >
      {children}
    </svg>
  );
}

function ItemIcon({ badge }: { badge: string }) {
  return (
    <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#12382B] text-[#8DF7C1]">
      <PreviewIcon className="h-4 w-4">{itemIcons[badge] || itemIcons.Build}</PreviewIcon>
    </div>
  );
}

export function DashboardPreview() {
  const [activeTab, setActiveTab] = useState<
    DashboardTabKey
  >("scenario-builder");

  const activeContent = useMemo(
    () => dashboardTabs.find((item) => item.key === activeTab),
    [activeTab],
  );

  return (
    <div className="rounded-lg border border-white/10 bg-[#0B1215]/95 shadow-[0_36px_90px_rgba(0,0,0,.42)] transition duration-300 hover:-translate-y-1">
      <div className="flex items-center gap-2 border-b border-white/10 bg-[#111D21] px-4 py-3">
        <span className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#FEBC2E]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
        <p className="mx-auto font-[var(--font-landing-display)] text-xs text-white/50">
          NovaAssure Scenario Workspace
        </p>
      </div>

      <div className="p-5">
        <div className="flex flex-wrap gap-2">
          {dashboardTabs.map((tab) => {
            const isActive = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() =>
                  startTransition(() => {
                    setActiveTab(tab.key);
                  })
                }
                className={[
                  "rounded-lg border px-3 py-2 text-xs font-semibold transition",
                  isActive
                    ? "border-[#8DF7C1]/30 bg-[#12382B] text-[#B9FFD8]"
                    : "border-transparent bg-white/5 text-white/50 hover:bg-white/10 hover:text-white/75",
                ].join(" ")}
              >
                <span className="mr-1.5 inline-flex align-[-2px]">
                  <PreviewIcon className="h-3.5 w-3.5">{tabIcons[tab.key]}</PreviewIcon>
                </span>
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeContent ? (
          <div className="mt-5 min-h-[410px]">
            <div className="grid gap-3 sm:grid-cols-3">
              {activeContent.metrics.map((metric) => (
                <div
                  key={metric.label}
                  className={`rounded-lg border p-4 ${metricToneClasses[metric.tone]}`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-[10px] uppercase text-white/50">
                      {metric.label}
                    </div>
                    <PreviewIcon className="h-4 w-4 opacity-80">
                      {metricIcons[metric.tone]}
                    </PreviewIcon>
                  </div>
                  <div className="mt-1 font-[var(--font-landing-display)] text-lg font-bold">
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-lg border border-white/10 bg-[#0F1A1E] p-5">
              <p className="text-[11px] font-semibold uppercase text-[#8DF7C1]">
                {activeContent.eyebrow}
              </p>
              <h3 className="mt-2 font-[var(--font-landing-display)] text-2xl font-bold text-white">
                {activeContent.title}
              </h3>
              <p className="mt-2 max-w-2xl text-sm leading-7 text-white/60">
                {activeContent.description}
              </p>

              <div className="mt-5 grid gap-3">
                {activeContent.items.map((item) => (
                  <div
                    key={item.title}
                    className="rounded-lg border border-white/10 bg-white/[0.03] p-4 transition hover:border-white/20 hover:bg-white/[0.05]"
                  >
                    <div className="flex items-center gap-3">
                      <ItemIcon badge={item.badge} />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white">
                          {item.title}
                        </div>
                      </div>
                      <span className="ml-auto rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-semibold text-white/60">
                        {item.badge}
                      </span>
                    </div>
                    <p className="mt-3 text-sm leading-7 text-white/60">
                      {item.text}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-[1fr_1.1fr]">
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
                <div className="text-[11px] font-semibold uppercase text-white/40">
                  Latest signal
                </div>
                <div className="mt-3 space-y-2 text-xs text-white/60">
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2">
                      <PreviewIcon className="h-3.5 w-3.5 text-[#8DF7C1]">
                        {metricIcons.green}
                      </PreviewIcon>
                      validasi scenario
                    </span>
                    <span className="rounded-lg bg-[#12382B] px-2 py-1 text-[#8DF7C1]">
                      healthy
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2">
                      <PreviewIcon className="h-3.5 w-3.5 text-[#FFD98B]">
                        {itemIcons.Guard}
                      </PreviewIcon>
                      AI Fix siap dipakai
                    </span>
                    <span className="rounded-lg bg-[#3A2A12] px-2 py-1 text-[#FFD98B]">
                      guarded
                    </span>
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
                <div className="text-[11px] font-semibold uppercase text-white/40">
                  Catatan validasi
                </div>
                <div className="mt-3 space-y-2 text-xs text-white/60">
                  <div className="flex gap-2">
                    <PreviewIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8DF7C1]">
                      {itemIcons.Fix}
                    </PreviewIcon>
                    <span className="text-[#8DF7C1]">09:12</span>
                    <span>validation failed, AI Fix available</span>
                  </div>
                  <div className="flex gap-2">
                    <PreviewIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9FD7FF]">
                      {itemIcons.Retry}
                    </PreviewIcon>
                    <span className="text-[#9FD7FF]">09:15</span>
                    <span>validasi ulang selesai</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
