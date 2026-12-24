import React from 'react';
import { useCreateScenarioV2Store, type CreateScenarioV2Step } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';

const STEPS: { id: CreateScenarioV2Step; label: string; short: string }[] = [
  { id: '1_project_isolation', label: 'Setup Project', short: '1' },
  { id: '2_dom_analysis',      label: 'Analisis DOM',  short: '2' },
  { id: '3_ai_refinement',     label: 'AI POM Code',   short: '3' },
  { id: '4_pom_orchestration', label: 'Orkestrasi',    short: '4' },
  { id: '5_test_execution',    label: 'Eksekusi Test', short: '5' },
  { id: '6_publish_save',      label: 'Simpan',        short: '6' },
];

export function StepIndicator() {
  const { step } = useCreateScenarioV2Store();
  const currentIndex = STEPS.findIndex((s) => s.id === step);

  return (
    <div className="flex items-center gap-1">
      {STEPS.map((s, i) => {
        const isDone = i < currentIndex;
        const isCurrent = i === currentIndex;
        return (
          <React.Fragment key={s.id}>
            <div className="flex flex-col items-center">
              <div
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-all duration-300 ${
                  isDone
                    ? 'bg-[#5a8a5a] text-white'
                    : isCurrent
                    ? 'bg-[#e6ede6] text-[#385938] ring-2 ring-[#77a077]'
                    : 'bg-slate-100 text-slate-400'
                }`}
              >
                {isDone ? (
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  s.short
                )}
              </div>
              <span className={`mt-1 hidden text-[9px] font-medium lg:block ${isCurrent ? 'text-[#385938]' : 'text-slate-400'}`}>
                {s.label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={`mb-3 h-0.5 w-6 flex-shrink-0 transition-colors duration-300 ${i < currentIndex ? 'bg-[#5a8a5a]' : 'bg-slate-200'}`} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
