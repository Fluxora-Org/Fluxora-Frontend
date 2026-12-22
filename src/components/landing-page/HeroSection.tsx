import { useState, useEffect } from "react";
import { useWallet } from "../wallet-connect/Walletcontext";
import { mediaDown } from "../../lib/breakpoints";
import "../../design-tokens.css";

export type HeroMetric = {
  label: string;
  value: string;
};

/**
 * Placeholder marketing metrics displayed in the Hero section.
 * These values are intentionally centralized as a placeholder data source
 * and can later be replaced by live data without modifying the JSX.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const HERO_METRICS: HeroMetric[] = [
  { value: "$2.4M+", label: "Streamed" },
  { value: "150+", label: "Active Streams" },
  { value: "45+", label: "Verified DAOs" },
];

interface HeroSectionProps {
  theme?: "light" | "dark";
}

export default function HeroSection(_props: HeroSectionProps) {
  const [mounted, setMounted] = useState(false);
  const { connected } = useWallet();

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <section
      aria-labelledby="landing-hero-title"
      className="relative min-h-[90vh] w-full overflow-hidden font-['Plus_Jakarta_Sans',system-ui,sans-serif] flex items-center bg-[var(--color-bg-primary)]"
      style={{
        background:
          "radial-gradient(circle at 20% 30%, color-mix(in srgb, var(--color-accent-primary) 18%, var(--color-bg-secondary)) 0%, var(--color-bg-primary) 55%, var(--color-bg-primary) 100%)",
      }}
    >
      {/* Background Decorative Elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div
          className="absolute -top-24 -left-24 w-96 h-96 rounded-full blur-[120px] opacity-20 bg-[var(--color-accent-primary)]"
          style={{ animation: "pulse 10s infinite alternate" }}
        />
        <div
          className="absolute top-1/2 -right-24 w-80 h-80 rounded-full blur-[100px] opacity-10 bg-[var(--color-accent-secondary)]"
          style={{ animation: "pulse 8s infinite alternate-reverse" }}
        />
      </div>

      <div className="relative z-10 mx-auto max-w-7xl px-6 lg:px-12 py-20">
        <div className="grid lg:grid-cols-2 gap-16 items-center">
          {/* ─── LEFT: Marketing Content ─── */}
          <div
            className={`flex flex-col gap-8 transition-all duration-1000 ${mounted ? "opacity-100 translate-x-0" : "opacity-0 -translate-x-8"}`}
          >
            {/* Built on Stellar Tag */}
            <div className="flex items-center gap-2 self-start animate-fade-in">
              <div
                className="flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-bold uppercase tracking-wider border"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--color-accent-primary) 10%, transparent)",
                  color: "var(--color-accent-primary)",
                  borderColor: "color-mix(in srgb, var(--color-accent-primary) 25%, transparent)",
                  boxShadow: "0 0 15px color-mix(in srgb, var(--color-accent-primary) 10%, transparent)",
                }}
              >
                <div className="relative flex h-2 w-2">
                  <span
                    className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                    style={{ backgroundColor: "var(--color-accent-primary)" }}
                  />
                  <span
                    className="relative inline-flex rounded-full h-2 w-2"
                    style={{ backgroundColor: "var(--color-accent-primary)" }}
                  />
                </div>
                Built on Stellar
              </div>
            </div>

            {/* Headline Hierarchy */}
            <div className="flex flex-col gap-3">
              <h1
                id="landing-hero-title"
                className="text-5xl font-extrabold leading-[1.1] tracking-tight lg:text-7xl text-[var(--color-text-primary)]"
              >
                The future of <br />
                <span
                  className="bg-clip-text text-transparent"
                  style={{
                    backgroundImage:
                      "linear-gradient(to right, var(--color-accent-primary), var(--color-accent-secondary))",
                  }}
                >
                  Treasury Streaming
                </span>
              </h1>
              <p className="text-heading-3 max-w-xl text-[var(--color-text-secondary)]">
                Real-time USDC infrastructure for DAOs, grants, and ecosystem
                funds. Automate your payouts with second-by-second precision.
              </p>
            </div>

            {/* Subtext Detail (Accessibility & Trust) */}
            <p className="text-body-lg max-w-lg opacity-80 text-[var(--color-text-muted)]">
              Move beyond manual monthly transfers. Fluxora provides
              high-integrity streaming that builds trust through transparency
              and predictable liquidity.
            </p>

            {/* Primary CTA Flow */}
            <div className="flex flex-wrap items-center gap-5 mt-4">
              <button
                className="ui-primary-cta group relative overflow-hidden rounded-2xl px-8 py-4 text-lg font-bold transition-all duration-300 hover:scale-[1.02] active:scale-95"
                style={{
                  boxShadow:
                    "0 10px 30px -10px color-mix(in srgb, var(--color-accent-primary) 50%, transparent)",
                }}
                onClick={() =>
                  (window.location.href = connected ? "/app" : "/connect-wallet")
                }
              >
                <span className="relative z-10 flex items-center gap-2">
                  {connected ? "Launch App" : "Connect wallet to launch"}
                  <svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="transition-transform duration-300 group-hover:translate-x-1"
                  >
                    <path d="M5 12h14M12 5l7 7-7 7" />
                  </svg>
                </span>
                <div
                  className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-1000"
                  style={{
                    background:
                      "linear-gradient(to right, transparent, color-mix(in srgb, var(--color-text-inverse) 20%, transparent), transparent)",
                  }}
                />
              </button>

              {/*
               * A "Watch Demo" CTA previously lived here but only triggered
               * window.alert("Watch demo clicked") — a shipped development
               * placeholder with no real demo content behind it. Per the
               * fix for that issue, it was removed rather than replaced with
               * another placeholder. Re-add it once a real demo asset
               * (video, walkthrough, or dedicated section) exists to link to,
               * and never wire it to alert()/confirm() — see
               * HeroSection.test.tsx's regression test guarding against that.
               */}
            </div>

            {/* Social Proof / Metrics */}
            {HERO_METRICS.length > 0 && (
              <div className="flex flex-wrap gap-12 mt-8 pt-8 border-t border-[var(--color-border-default)]">
                {HERO_METRICS.map(({ value, label }) => (
                  <div key={label} className="flex flex-col gap-1 group">
                    <span className="text-3xl font-extrabold tracking-tight transition-colors duration-300 text-[var(--color-text-primary)] group-hover:text-[var(--color-accent-primary)]">
                      {value}
                    </span>
                    <span className="text-label-sm uppercase tracking-widest text-[var(--color-text-muted)]">
                      {label}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ─── RIGHT: Glassmorphic Stream Card & Illustration ─── */}
          <div
            className={`relative flex justify-center lg:justify-end transition-all duration-1000 delay-300 ${mounted ? "opacity-100 translate-y-0" : "opacity-0 translate-y-12"}`}
          >
            {/* Hero Illustration */}
            <img
              src="/src/assets/dashboard-1024w.png"
              srcSet="/src/assets/dashboard-640w.png 640w, /src/assets/dashboard-768w.png 768w, /src/assets/dashboard-1024w.png 1024w, /src/assets/dashboard-1280w.png 1280w, /src/assets/dashboard-1536w.png 1536w, /src/assets/dashboard-2048w.png 2048w"
              sizes={`${mediaDown("md")} 100vw, ${mediaDown("xl")} 50vw, 600px`}
              alt="Fluxora dashboard showing active treasury streams and analytics"
              loading="eager"
              fetchPriority="high"
              width={1024}
              height={768}
              className="absolute -right-10 top-0 max-w-[600px] w-full rounded-2xl shadow-2xl hidden lg:block opacity-40 mix-blend-overlay"
            />

            {/* Animated Glow Rings */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-[120%] h-[120%] rounded-full opacity-[0.03] border border-[var(--color-accent-primary)] animate-spin-slow" />
              <div className="w-[110%] h-[110%] rounded-full opacity-[0.02] border border-[var(--color-accent-secondary)] animate-reverse-spin-slow" />
            </div>

            {/* Main Interactive Card */}
            <div
              className="relative w-full max-w-[500px] rounded-[2.5rem] p-8 shadow-[0_50px_100px_-20px_rgba(0,0,0,0.5)] backdrop-blur-xl transition-all duration-500 hover:scale-[1.01] overflow-hidden border"
              style={{
                backgroundColor: "color-mix(in srgb, var(--color-surface-elevated) 88%, transparent)",
                borderColor: "var(--color-border-default)",
                animation: "float 6s ease-in-out infinite",
              }}
            >
              {/* Card Decoration */}
              <div className="absolute top-0 right-0 w-32 h-32 rounded-full blur-3xl -mr-16 -mt-16 bg-[var(--color-accent-primary)] opacity-10" />
              <div className="absolute bottom-0 left-0 w-32 h-32 rounded-full blur-3xl -ml-16 -mb-16 bg-[var(--color-accent-secondary)] opacity-10" />

              {/* Card Header */}
              <div className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg shrink-0"
                    style={{
                      background:
                        "linear-gradient(to bottom right, var(--color-accent-primary), var(--color-accent-secondary))",
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="28"
                      height="28"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="var(--color-text-inverse)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                    </svg>
                  </div>
                  <div className="flex flex-col">
                    <p className="text-heading-4 leading-none mb-1.5 text-[var(--color-text-primary)]">
                      Stellar Growth Grant
                    </p>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--color-text-secondary)]">
                        from SCF Treasury
                      </span>
                      <span className="h-1 w-1 rounded-full bg-[var(--color-text-muted)]" />
                      <span className="text-xs font-bold uppercase tracking-tighter text-[var(--color-accent-primary)]">
                        Verified
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end">
                  <div
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black uppercase tracking-widest border"
                    style={{
                      backgroundColor: "var(--status-success-bg)",
                      color: "var(--status-success)",
                      borderColor: "color-mix(in srgb, var(--status-success) 25%, transparent)",
                    }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full animate-pulse bg-[var(--status-success)]" />
                    Live
                  </div>
                </div>
              </div>

              {/* Stream Visualizer */}
              <div
                className="rounded-3xl p-6 mb-8"
                style={{ backgroundColor: "color-mix(in srgb, var(--color-bg-primary) 20%, transparent)" }}
              >
                <div className="flex flex-col gap-1 mb-6">
                  <span className="text-xs font-bold uppercase tracking-widest text-[var(--color-text-muted)]">
                    Streaming to you
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-5xl font-black tabular-nums tracking-tighter text-[var(--color-text-primary)]">
                      24,812<span className="opacity-30">.42</span>
                    </span>
                    <span className="text-xl font-bold uppercase text-[var(--color-text-muted)]">
                      USDC
                    </span>
                  </div>
                </div>

                {/* Progress Visual */}
                <div className="space-y-3">
                  <div className="flex justify-between items-end">
                    <span className="text-xs font-bold text-[var(--color-text-secondary)]">
                      Progress to Milestone
                    </span>
                    <span className="text-xs font-black text-[var(--color-text-primary)]">
                      67.4%
                    </span>
                  </div>
                  <div
                    className="h-3 w-full rounded-full overflow-hidden p-1"
                    style={{ backgroundColor: "color-mix(in srgb, var(--color-text-primary) 8%, transparent)" }}
                  >
                    <div
                      className="h-full rounded-full relative"
                      style={{
                        width: "67.4%",
                        background:
                          "linear-gradient(to right, var(--color-accent-primary), var(--color-accent-secondary))",
                      }}
                    >
                      <div className="absolute top-0 right-0 h-full w-4 blur-sm" style={{ backgroundColor: "color-mix(in srgb, var(--color-text-inverse) 20%, transparent)" }} />
                    </div>
                  </div>
                  <div className="flex justify-between mt-2">
                    <span className="text-[10px] font-bold text-[var(--color-text-muted)]">EST. BALANCE</span>
                    <span className="text-[10px] font-bold text-[var(--color-text-muted)]">36,800.00 USDC</span>
                  </div>
                </div>
              </div>

              {/* Action Cards Grid */}
              <div className="grid grid-cols-2 gap-4">
                <div className="group cursor-pointer rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-surface-default)] p-4 transition-all duration-300 hover:scale-[1.02] hover:border-[var(--border-interactive)]">
                  <p className="text-[10px] font-bold uppercase tracking-widest mb-1 text-[var(--color-text-muted)]">
                    Rate
                  </p>
                  <p className="text-xl font-black text-[var(--color-text-primary)]">
                    12.5{" "}
                    <span className="text-xs font-bold text-[var(--color-text-secondary)]">USDC/hr</span>
                  </p>
                </div>
                <div className="group cursor-pointer rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-surface-default)] p-4 transition-all duration-300 hover:scale-[1.02] hover:border-[var(--border-interactive)]">
                  <p className="text-[10px] font-bold uppercase tracking-widest mb-1 text-[var(--color-text-muted)]">
                    Ends In
                  </p>
                  <p className="text-xl font-black text-[var(--color-text-primary)]">
                    14{" "}
                    <span className="text-xs font-bold text-[var(--color-text-secondary)]">days</span>
                  </p>
                </div>
              </div>

              {/* Withdraw Button Shortcut */}
              <button
                className="w-full mt-6 py-4 rounded-2xl border font-black text-sm uppercase tracking-widest transition-all duration-300 text-[var(--color-accent-primary)] hover:text-[var(--color-text-inverse)]"
                style={{
                  background:
                    "linear-gradient(to right, color-mix(in srgb, var(--color-accent-primary) 10%, transparent), color-mix(in srgb, var(--color-accent-secondary) 10%, transparent))",
                  borderColor: "color-mix(in srgb, var(--color-accent-primary) 25%, transparent)",
                }}
              >
                Direct Withdraw
              </button>
            </div>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes pulse {
          0% { transform: scale(1); opacity: 0.2; }
          100% { transform: scale(1.2); opacity: 0.3; }
        }
        @keyframes float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-20px); }
        }
        @keyframes spin-slow {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes reverse-spin-slow {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }
        .animate-spin-slow { animation: spin-slow 20s linear infinite; }
        .animate-reverse-spin-slow { animation: reverse-spin-slow 25s linear infinite; }
      `}</style>
    </section>
  );
}
