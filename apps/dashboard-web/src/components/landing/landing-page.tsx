import { DM_Sans, Syne } from "next/font/google";

import { BenefitsSection } from "./benefits-section";
import { DashboardPreview } from "./dashboard-preview";
import { FeaturesSection } from "./features-section";
import { FreemiumPlanSection } from "./freemium-plan-section";
import { HeroSection } from "./hero-section";
import { HowItWorksSection } from "./how-it-works-section";
import { LandingCtaSection } from "./landing-cta-section";
import { LandingFooter } from "./landing-footer";
import { LandingNavbar } from "./landing-navbar";
import { ProblemSolutionSection } from "./problem-solution-section";
import { UseCasesSection } from "./use-cases-section";
import { WhyChooseSection } from "./why-choose-section";

const syne = Syne({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-landing-display",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "700"],
  variable: "--font-landing-body",
});

export function LandingPage() {
  return (
    <div
      className={`${syne.variable} ${dmSans.variable} min-h-screen bg-white font-[var(--font-landing-body)] text-[#0D0F14]`}
    >
      <LandingNavbar />

      <main>
        <HeroSection />
        <ProblemSolutionSection />
        <FeaturesSection />
        <FreemiumPlanSection />
        <HowItWorksSection />
        <BenefitsSection />
        <WhyChooseSection />
        <UseCasesSection />
        <LandingCtaSection />
      </main>

      <LandingFooter />
    </div>
  );
}
