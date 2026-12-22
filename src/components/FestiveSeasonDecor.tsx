import { useState, type CSSProperties } from "react";
import { X } from "lucide-react";
import type { Lang } from "@/lib/i18n";

/**
 * Active during the Christmas & New Year holiday window (Dec 10 – Jan 10).
 */
export function isFestiveSeasonActive(now: Date = new Date()): boolean {
  const month = now.getMonth() + 1; // 1-12
  const day = now.getDate();
  return (month === 12 && day >= 10) || (month === 1 && day <= 10);
}

const LIGHT_BULBS = [
  { x: 2.5, y: 12, color: "#ff4d6d", glow: "rgba(255,77,109,0.75)", delay: "0s", dur: "2.1s" },
  { x: 7.5, y: 18, color: "#fbbf24", glow: "rgba(251,191,36,0.75)", delay: "0.4s", dur: "2.6s" },
  { x: 12.5, y: 13, color: "#14b8a6", glow: "rgba(20,184,166,0.75)", delay: "0.8s", dur: "2.3s" },
  { x: 17.5, y: 19, color: "#60a5fa", glow: "rgba(96,165,250,0.75)", delay: "0.2s", dur: "2.5s" },
  { x: 22.5, y: 12, color: "#fb7185", glow: "rgba(251,113,133,0.75)", delay: "1.1s", dur: "2.2s" },
  { x: 27.5, y: 18, color: "#f59e0b", glow: "rgba(245,158,11,0.75)", delay: "0.5s", dur: "2.7s" },
  { x: 32.5, y: 13, color: "#10b981", glow: "rgba(16,185,129,0.75)", delay: "0.9s", dur: "2.0s" },
  { x: 37.5, y: 19, color: "#38bdf8", glow: "rgba(56,189,248,0.75)", delay: "0.3s", dur: "2.4s" },
  { x: 42.5, y: 12, color: "#ef4444", glow: "rgba(239,68,68,0.75)", delay: "1.2s", dur: "2.3s" },
  { x: 47.5, y: 18, color: "#fcd34d", glow: "rgba(252,211,77,0.75)", delay: "0.6s", dur: "2.8s" },
  { x: 52.5, y: 13, color: "#14b8a6", glow: "rgba(20,184,166,0.75)", delay: "0.1s", dur: "2.2s" },
  { x: 57.5, y: 19, color: "#60a5fa", glow: "rgba(96,165,250,0.75)", delay: "1.0s", dur: "2.5s" },
  { x: 62.5, y: 12, color: "#ff4d6d", glow: "rgba(255,77,109,0.75)", delay: "0.7s", dur: "2.1s" },
  { x: 67.5, y: 18, color: "#fbbf24", glow: "rgba(251,191,36,0.75)", delay: "0.3s", dur: "2.6s" },
  { x: 72.5, y: 13, color: "#10b981", glow: "rgba(16,185,129,0.75)", delay: "0.9s", dur: "2.3s" },
  { x: 77.5, y: 19, color: "#38bdf8", glow: "rgba(56,189,248,0.75)", delay: "0.4s", dur: "2.4s" },
  { x: 82.5, y: 12, color: "#fb7185", glow: "rgba(251,113,133,0.75)", delay: "1.1s", dur: "2.2s" },
  { x: 87.5, y: 18, color: "#f59e0b", glow: "rgba(245,158,11,0.75)", delay: "0.2s", dur: "2.7s" },
  { x: 92.5, y: 13, color: "#14b8a6", glow: "rgba(20,184,166,0.75)", delay: "0.8s", dur: "2.1s" },
  { x: 97.5, y: 18, color: "#60a5fa", glow: "rgba(96,165,250,0.75)", delay: "0.5s", dur: "2.5s" },
];

const FALLING_PARTICLES = [
  { left: "4%", size: 8, color: "#14b8a6", dur: "11s", delay: "0s", sway: "18px", kind: "dot" },
  { left: "11%", size: 12, color: "#fbbf24", dur: "14s", delay: "-4s", sway: "-20px", kind: "star" },
  { left: "18%", size: 6, color: "#ff4d6d", dur: "9.5s", delay: "-2s", sway: "14px", kind: "dot" },
  { left: "25%", size: 11, color: "#60a5fa", dur: "13s", delay: "-7s", sway: "-16px", kind: "snow" },
  { left: "33%", size: 7, color: "#fbbf24", dur: "10.5s", delay: "-1s", sway: "22px", kind: "dot" },
  { left: "41%", size: 13, color: "#14b8a6", dur: "15s", delay: "-9s", sway: "-18px", kind: "snow" },
  { left: "49%", size: 6, color: "#f59e0b", dur: "10s", delay: "-5s", sway: "15px", kind: "dot" },
  { left: "57%", size: 11, color: "#fb7185", dur: "12.5s", delay: "-3s", sway: "-22px", kind: "star" },
  { left: "64%", size: 8, color: "#38bdf8", dur: "11.5s", delay: "-8s", sway: "16px", kind: "dot" },
  { left: "72%", size: 12, color: "#fbbf24", dur: "13.5s", delay: "-6s", sway: "-14px", kind: "snow" },
  { left: "79%", size: 7, color: "#10b981", dur: "9.8s", delay: "-2.5s", sway: "20px", kind: "dot" },
  { left: "86%", size: 11, color: "#ff4d6d", dur: "14.5s", delay: "-10s", sway: "-19px", kind: "star" },
  { left: "93%", size: 8, color: "#60a5fa", dur: "11.2s", delay: "-4.5s", sway: "14px", kind: "dot" },
];

interface FestiveGreetingBannerProps {
  lang?: Lang;
  onAction?: () => void;
  actionLabel?: string;
}

/**
 * MauzoChap Christmas & New Year 2027 Wishes Banner.
 */
export function FestiveGreetingBanner({
  lang = "en",
  onAction,
  actionLabel,
}: FestiveGreetingBannerProps) {
  const [dismissed, setDismissed] = useState(false);

  if (!isFestiveSeasonActive() || dismissed) return null;

  const isSw = lang === "sw";

  return (
    <div
      role="region"
      aria-label="Christmas and New Year 2027 wishes"
      className="relative z-50 w-full bg-gradient-to-r from-[#7f1022] via-[#99162b] to-[#7f1022] text-white border-b border-amber-300/25 no-print print:hidden"
    >
      <div className="max-w-7xl mx-auto px-8 sm:px-10 py-2 flex items-center justify-center gap-2 text-center text-[11px] sm:text-xs leading-snug">
        <span aria-hidden="true" className="shrink-0">
          🎄
        </span>
        <p className="font-medium">
          <strong className="font-bold tracking-tight">
            {isSw
              ? "Heri ya Krismasi na Mwaka Mpya 2027!"
              : "Merry Christmas & Happy New Year 2027!"}
          </strong>{" "}
          <span className="text-rose-100/95 italic hidden sm:inline">
            {isSw
              ? "Merry Christmas & Happy New Year 2027"
              : "Heri ya Krismasi na Mwaka Mpya 2027"}
          </span>
          <span className="mx-1.5 text-amber-300/80">•</span>
          <span className="text-amber-200 font-semibold">
            {isSw
              ? "MauzoChap inakutakia biashara yenye baraka, ukuaji na mauzo tele!"
              : "MauzoChap wishes your business joy, growth & prosperity!"}
          </span>
          {onAction && actionLabel && (
            <>
              <span className="mx-1.5 text-amber-300/80">·</span>
              <button
                type="button"
                onClick={onAction}
                className="underline decoration-amber-300/80 underline-offset-2 font-bold text-amber-300 hover:text-amber-100 transition-colors cursor-pointer"
              >
                {actionLabel} →
              </button>
            </>
          )}
        </p>
      </div>

      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss holiday greeting"
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/**
 * Festive draped string lights + gentle downward-floating particles overlay.
 * Strictly `pointer-events-none` so it never interferes with POS clicks or scrolling.
 */
export function FestiveLightsAndSnowOverlay() {
  if (!isFestiveSeasonActive()) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden select-none no-print print:hidden"
    >
      {/* Draped String Lights along the top edge */}
      <div className="absolute top-0 inset-x-0 h-10 overflow-hidden opacity-90">
        <svg
          viewBox="0 0 1000 38"
          preserveAspectRatio="none"
          className="w-full h-7 text-slate-400/60"
        >
          <path
            d="M0,4 Q125,26 250,4 T500,4 T750,4 T1000,4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>

        {LIGHT_BULBS.map((bulb, idx) => (
          <div
            key={idx}
            style={{
              left: `${bulb.x}%`,
              top: `${bulb.y}px`,
            }}
            className="absolute -translate-x-1/2 flex flex-col items-center"
          >
            <span className="w-1.5 h-1 rounded-t-xs bg-slate-600/80 block" />
            <span
              style={
                {
                  backgroundColor: bulb.color,
                  boxShadow: `0 0 10px 2px ${bulb.glow}`,
                  animationDelay: bulb.delay,
                  "--twinkle-duration": bulb.dur,
                } as CSSProperties
              }
              className="w-2 h-3 rounded-full animate-bulb-twinkle block"
            />
          </div>
        ))}
      </div>

      {/* Gentle Downward-Floating Festive Sparkles & Snowflakes */}
      {FALLING_PARTICLES.map((p, idx) => (
        <span
          key={idx}
          style={
            {
              left: p.left,
              top: "-24px",
              "--fall-duration": p.dur,
              "--sway-x": p.sway,
              animationDelay: p.delay,
              color: p.color,
              fontSize: `${p.size}px`,
            } as CSSProperties
          }
          className="absolute animate-festive-fall opacity-75"
        >
          {p.kind === "snow" ? "❄" : p.kind === "star" ? "✦" : "●"}
        </span>
      ))}
    </div>
  );
}
