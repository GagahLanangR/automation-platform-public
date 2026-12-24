const navItems = [
  { label: "Preview", href: "#product-preview" },
  { label: "Fitur", href: "#features" },
  { label: "Plan", href: "#plans" },
  { label: "Workflow", href: "#how" },
  { label: "Use Cases", href: "#usecases" },
] as const;

export function LandingNavbar() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-[#DCE7E1] bg-white/95 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6 lg:px-8">
        <a
          href="#hero"
          className="font-[var(--font-landing-display)] text-lg font-extrabold text-[#07100F]"
        >
          Nova<span className="text-[#0D8C61]">Assure</span>
        </a>

        <nav className="hidden items-center gap-6 md:flex">
          {navItems.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className="relative text-sm font-medium text-[#3C4B45] transition hover:text-[#0D8C61] after:absolute after:bottom-[-6px] after:left-0 after:h-0.5 after:w-full after:origin-right after:scale-x-0 after:bg-current after:transition-transform after:duration-200 hover:after:origin-left hover:after:scale-x-100"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <a
            href="/login"
            className="inline-flex items-center rounded-lg border border-[#B8C9C0] px-4 py-2 text-sm font-semibold text-[#26342F] transition hover:border-[#0D8C61] hover:text-[#0D8C61]"
          >
            Masuk
          </a>
        </div>
      </div>
    </header>
  );
}
