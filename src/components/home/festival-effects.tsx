"use client";

import type { HomeSeasonalMotif } from "@/utils/home-theme-prefs";
import { cn } from "@/utils/cn";

interface FestivalEffectsProps {
  motif: HomeSeasonalMotif;
  /** Compact mode renders cleanly scaled decorations inside Admin Live Preview */
  compact?: boolean;
}

export function normalizeFestivalMotif(motif: HomeSeasonalMotif): HomeSeasonalMotif {
  return motif === "winter" ? "christmas" : motif;
}

export function getFestivalGreeting(motif: HomeSeasonalMotif): {
  topLine: string;
  mainLine: string;
} | null {
  switch (normalizeFestivalMotif(motif)) {
    case "christmas":
      return { topLine: "MERRY", mainLine: "CHRISTMAS" };
    case "holi":
      return { topLine: "HAPPY", mainLine: "HOLI SPECIAL" };
    case "uttarayan":
      return { topLine: "HAPPY", mainLine: "UTTARAYAN" };
    case "diwali":
      return { topLine: "SHUBH", mainLine: "DIWALI" };
    case "navratri":
      return { topLine: "SHUBH", mainLine: "NAVRATRI" };
    case "ganpati":
      return { topLine: "GANPATI", mainLine: "BAPPA MORYA" };
    case "rakhi":
      return { topLine: "HAPPY", mainLine: "RAKSHA BANDHAN" };
    case "eid":
      return { topLine: "EID", mainLine: "MUBARAK" };
    case "patriot":
      return { topLine: "HAPPY", mainLine: "REPUBLIC & INDIA SALE" };
    case "newyear":
      return { topLine: "HAPPY", mainLine: "NEW YEAR" };
    default:
      return null;
  }
}

/** Tiny corner badge placed on Hero 6-up cards & Ad Carousel tiles to blend cards seamlessly into the festival theme */
export function FestivalCardCorner({
  motif,
  position = "top-left",
}: {
  motif: HomeSeasonalMotif;
  position?: "top-left" | "bottom-right";
}) {
  const m = normalizeFestivalMotif(motif);
  if (m === "clean") return null;

  if (m === "christmas") {
    if (position === "top-left") {
      return (
        <span className="pointer-events-none absolute top-1.5 left-1.5 z-10 text-amber-400 drop-shadow-2xs text-xs leading-none">
          ❄
        </span>
      );
    }
    return (
      <span className="pointer-events-none absolute bottom-1 right-1.5 z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-gradient-to-br from-amber-200 to-amber-500 ring-1 ring-white/50 shadow-2xs text-[8px]">
        ❄
      </span>
    );
  }

  const cornerIcon =
    m === "holi"
      ? "🎨"
      : m === "uttarayan"
      ? "🪁"
      : m === "diwali"
      ? "🪔"
      : m === "navratri"
      ? "✨"
      : m === "ganpati"
      ? "🌺"
      : m === "eid"
      ? "🌙"
      : m === "rakhi"
      ? "🧵"
      : "✦";

  return (
    <span
      className={cn(
        "pointer-events-none absolute z-10 text-[10px] leading-none drop-shadow-2xs",
        position === "top-left" ? "top-1.5 left-1.5" : "bottom-1 right-1.5"
      )}
    >
      {cornerIcon}
    </span>
  );
}

const SNOWFLAKES = [
  { left: "6%", delay: "0s", duration: "6.5s", size: 13 },
  { left: "17%", delay: "1.4s", duration: "7.8s", size: 10 },
  { left: "29%", delay: "0.7s", duration: "6.2s", size: 15 },
  { left: "43%", delay: "2.2s", duration: "8.1s", size: 11 },
  { left: "58%", delay: "0.4s", duration: "7.0s", size: 14 },
  { left: "70%", delay: "1.9s", duration: "6.7s", size: 10 },
  { left: "82%", delay: "0.9s", duration: "7.5s", size: 15 },
  { left: "93%", delay: "2.5s", duration: "6.8s", size: 12 },
];

const HOLI_BALLOONS = [
  { left: "6%", c1: "#fda4af", c2: "#e11d48", splash: "#fda4af", delay: "0s", duration: "4.1s" },
  { left: "16%", c1: "#fef08a", c2: "#eab308", splash: "#fde047", delay: "1.3s", duration: "4.5s" },
  { left: "28%", c1: "#a5f3fc", c2: "#0891b2", splash: "#67e8f9", delay: "2.2s", duration: "3.9s" },
  { left: "69%", c1: "#e9d5ff", c2: "#9333ea", splash: "#d8b4fe", delay: "0.7s", duration: "4.3s" },
  { left: "81%", c1: "#bbf7d0", c2: "#16a34a", splash: "#86efac", delay: "1.8s", duration: "4.0s" },
  { left: "91%", c1: "#fed7aa", c2: "#ea580c", splash: "#fdba74", delay: "2.7s", duration: "4.4s" },
];

/** Glossy 3D layered festival scene rendered inside the Hero Banner stage */
export function FestivalEffects({ motif, compact = false }: FestivalEffectsProps) {
  const effectiveMotif = normalizeFestivalMotif(motif);
  if (effectiveMotif === "clean") return null;

  /* 1. CHRISTMAS: 3D SNOWBANKS, GOLDEN SNOWFLAKE, GLOSSY HANGING BAUBLES, SANTA/SNOWMAN & TREES */
  if (effectiveMotif === "christmas") {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
        {/* Falling Snowflakes */}
        {SNOWFLAKES.map((flake, i) => (
          <span
            key={i}
            className="ogs-anim-snow absolute top-0 text-white/90 drop-shadow-xs"
            style={{
              left: flake.left,
              animationDelay: flake.delay,
              animationDuration: flake.duration,
              fontSize: compact ? Math.max(8, flake.size - 4) : flake.size,
            }}
          >
            ❄
          </span>
        ))}

        {/* Hanging Metallic Baubles (Left & Center-Left) */}
        <div
          className={cn(
            "ogs-anim-sway absolute top-0",
            compact ? "left-[21%] scale-75" : "left-[19%] sm:left-[26%]"
          )}
        >
          <svg viewBox="0 0 60 110" className={cn(compact ? "h-12 w-8" : "h-20 w-12 sm:h-28 sm:w-16")}>
            <defs>
              <radialGradient id="baubleRed" cx="35%" cy="30%" r="65%">
                <stop offset="0%" stopColor="#fca5a5" />
                <stop offset="35%" stopColor="#dc2626" />
                <stop offset="100%" stopColor="#7f1d1d" />
              </radialGradient>
              <linearGradient id="goldCap" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#fef08a" />
                <stop offset="100%" stopColor="#b45309" />
              </linearGradient>
            </defs>
            <line x1="30" y1="0" x2="30" y2="52" stroke="#fde68a" strokeWidth="1.5" strokeOpacity="0.8" />
            <rect x="24" y="50" width="12" height="7" rx="2" fill="url(#goldCap)" />
            <circle cx="30" cy="79" r="22" fill="url(#baubleRed)" stroke="#fef08a" strokeOpacity="0.4" strokeWidth="1" />
            {/* Gold snowflake etch */}
            <path d="M30,66 L30,92 M19,79 L41,79 M22,71 L38,87 M38,71 L22,87" stroke="#fef08a" strokeOpacity="0.65" strokeWidth="1.5" />
            <ellipse cx="22" cy="70" rx="5" ry="3.5" fill="#ffffff" fillOpacity="0.45" transform="rotate(-30 22 70)" />
          </svg>
        </div>

        <div
          className={cn(
            "ogs-anim-sway absolute top-0 hidden sm:block",
            compact ? "left-[29%] scale-75" : "left-[32%]"
          )}
          style={{ animationDelay: "1.3s" }}
        >
          <svg viewBox="0 0 40 70" className="h-16 w-10">
            <defs>
              <radialGradient id="baubleGold" cx="35%" cy="30%" r="65%">
                <stop offset="0%" stopColor="#fef9c3" />
                <stop offset="45%" stopColor="#eab308" />
                <stop offset="100%" stopColor="#92400e" />
              </radialGradient>
            </defs>
            <line x1="20" y1="0" x2="20" y2="32" stroke="#fde68a" strokeWidth="1.3" strokeOpacity="0.75" />
            <circle cx="20" cy="46" r="13" fill="url(#baubleGold)" />
            <ellipse cx="15" cy="41" rx="3" ry="2" fill="#ffffff" fillOpacity="0.55" />
          </svg>
        </div>

        {/* LEFT SCULPTED SNOWBANK + GOLDEN 3D SNOWFLAKE + GLOSSY BAUBLES */}
        <div
          className={cn(
            "absolute bottom-0 left-0",
            compact ? "w-28 h-16" : "w-44 h-24 sm:w-72 sm:h-36 lg:w-80 lg:h-40"
          )}
        >
          <svg viewBox="0 0 280 140" className="h-full w-full">
            <defs>
              <linearGradient id="snowLeftGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="70%" stopColor="#f1f5f9" />
                <stop offset="100%" stopColor="#cbd5e1" />
              </linearGradient>
              <linearGradient id="goldFlakeGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#fef08a" />
                <stop offset="50%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#b45309" />
              </linearGradient>
            </defs>
            {/* Gold Ornament Star Snowflake */}
            <g transform="translate(86 58) rotate(-12)">
              <path
                d="M0,-34 L0,34 M-30,-17 L30,17 M-30,17 L30,-17 M-8,-22 L0,-14 L8,-22 M-8,22 L0,14 L8,22 M-22,-2 L-13,0 L-19,10 M22,2 L13,0 L19,-10"
                stroke="url(#goldFlakeGrad)"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
            {/* Sculpted Snow Mound */}
            <path d="M-10,140 L-10,88 C65,78 165,92 248,140 Z" fill="url(#snowLeftGrad)" />
            {/* Glossy Snow Ornaments */}
            <circle cx="132" cy="118" r="18" fill="url(#baubleGold)" />
            <ellipse cx="126" cy="111" rx="5" ry="3" fill="#fff" fillOpacity="0.55" />
            <circle cx="164" cy="123" r="16" fill="url(#baubleRed)" />
            <ellipse cx="159" cy="117" rx="4.5" ry="2.5" fill="#fff" fillOpacity="0.45" />
          </svg>
        </div>

        {/* RIGHT SCULPTED SNOWBANK + DETAILED 3D SNOWMAN & EVERGREEN TREES */}
        <div
          className={cn(
            "ogs-anim-santa absolute bottom-0 right-0",
            compact ? "w-28 h-16" : "w-44 h-24 sm:w-72 sm:h-36 lg:w-80 lg:h-40"
          )}
        >
          <svg viewBox="0 0 300 150" className="h-full w-full drop-shadow-md">
            <defs>
              <radialGradient id="snowmanBody" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="65%" stopColor="#f1f5f9" />
                <stop offset="100%" stopColor="#cbd5e1" />
              </radialGradient>
              <linearGradient id="treeGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#16a34a" />
                <stop offset="100%" stopColor="#14532d" />
              </linearGradient>
            </defs>
            {/* Pine Trees Backdrop */}
            <polygon points="222,12 192,72 252,72" fill="url(#treeGrad)" />
            <polygon points="222,36 184,104 260,104" fill="#166534" />
            <polygon points="262,28 238,80 286,80" fill="url(#treeGrad)" />
            <polygon points="262,50 232,112 292,112" fill="#14532d" />

            {/* White Snow Mound */}
            <path d="M25,150 C95,102 205,94 310,110 L310,150 Z" fill="url(#snowLeftGrad)" />

            {/* Glossy 3D Snowman */}
            <circle cx="155" cy="112" r="28" fill="url(#snowmanBody)" />
            <circle cx="155" cy="70" r="20" fill="url(#snowmanBody)" />
            {/* Buttons */}
            <circle cx="155" cy="103" r="2.6" fill="#1f2937" />
            <circle cx="155" cy="114" r="2.6" fill="#1f2937" />
            <circle cx="155" cy="125" r="2.6" fill="#1f2937" />
            {/* Cozy Scarf */}
            <path d="M137,86 Q155,94 173,86 L176,94 Q155,102 135,93 Z" fill="#dc2626" />
            <path d="M162,90 L170,112 L160,114 L154,93 Z" fill="#b91c1c" />
            {/* Eyes & Carrot Nose */}
            <circle cx="148" cy="66" r="2.5" fill="#111827" />
            <circle cx="162" cy="66" r="2.5" fill="#111827" />
            <polygon points="155,70 173,74 155,76" fill="#f97316" />
            {/* Santa Hat on Snowman */}
            <path d="M135,55 C140,28 172,28 175,55 Z" fill="#dc2626" />
            <circle cx="180" cy="40" r="5.5" fill="#ffffff" />
            <rect x="132" y="51" width="46" height="8" rx="4" fill="#ffffff" />

            {/* Tiny Metallic Mini Tree Ornament */}
            <polygon points="205,86 191,126 219,126" fill="url(#treeGrad)" stroke="#fde68a" strokeWidth="1.2" />
            <polygon points="236,98 225,130 247,130" fill="url(#goldFlakeGrad)" />
          </svg>
        </div>
      </div>
    );
  }

  /* 2. HOLI: 3D GLOSSY POPPING WATER BALLOONS, RAINBOW GULAL CLOUDS & DUAL PICHKARIS */
  if (effectiveMotif === "holi") {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
        {/* Vibrant Powder Splash Blooms */}
        <div className="absolute -bottom-8 left-0 h-32 w-48 rounded-full bg-pink-500/35 blur-2xl" />
        <div className="absolute -top-8 left-1/4 h-28 w-44 rounded-full bg-yellow-400/25 blur-2xl" />
        <div className="absolute -bottom-8 right-0 h-32 w-48 rounded-full bg-cyan-400/35 blur-2xl" />

        {/* Glossy 3D Popping Water Balloons */}
        {HOLI_BALLOONS.map((b, idx) => (
          <div key={idx} className="absolute bottom-8" style={{ left: b.left }}>
            <div
              className="ogs-anim-balloon-pop relative"
              style={{ animationDelay: b.delay, animationDuration: b.duration }}
            >
              <svg
                viewBox="0 0 46 58"
                className={cn(compact ? "h-7 w-6" : "h-11 w-9 sm:h-14 sm:w-11", "drop-shadow-lg")}
              >
                <defs>
                  <radialGradient id={`hb-${idx}`} cx="32%" cy="28%" r="70%">
                    <stop offset="0%" stopColor={b.c1} />
                    <stop offset="65%" stopColor={b.c2} />
                    <stop offset="100%" stopColor="#0f172a" stopOpacity="0.45" />
                  </radialGradient>
                </defs>
                <ellipse cx="23" cy="23" rx="17" ry="20" fill={`url(#hb-${idx})`} />
                <ellipse cx="16" cy="14" rx="4.5" ry="7" fill="#ffffff" fillOpacity="0.55" transform="rotate(-15 16 14)" />
                <polygon points="23,43 18,50 28,50" fill={b.c2} />
              </svg>
            </div>
            <div
              className="ogs-anim-pop-burst absolute -top-3 -left-3"
              style={{ animationDelay: b.delay, animationDuration: b.duration }}
            >
              <svg viewBox="0 0 60 60" className={cn(compact ? "h-9 w-9" : "h-14 w-14 sm:h-16 sm:w-16")}>
                <circle cx="30" cy="7" r="4.5" fill={b.splash} />
                <circle cx="48" cy="16" r="4" fill={b.c2} />
                <circle cx="51" cy="36" r="4.5" fill={b.splash} />
                <circle cx="30" cy="52" r="4" fill={b.c2} />
                <circle cx="11" cy="38" r="4.5" fill={b.splash} />
                <circle cx="10" cy="17" r="3.5" fill={b.c2} />
              </svg>
            </div>
          </div>
        ))}

        {/* Left Ornate Pichkari + Rainbow Jet */}
        <div
          className={cn(
            "absolute bottom-2 left-2 flex items-center",
            compact ? "scale-75 origin-bottom-left" : "sm:left-5 sm:bottom-3"
          )}
        >
          <svg
            viewBox="0 0 110 55"
            className={cn(compact ? "h-9 w-16" : "h-14 w-28 sm:h-16 sm:w-32", "-rotate-15 drop-shadow-lg")}
          >
            <defs>
              <linearGradient id="pichkariGold" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fde047" />
                <stop offset="50%" stopColor="#ec4899" />
                <stop offset="100%" stopColor="#9d174d" />
              </linearGradient>
            </defs>
            <circle cx="10" cy="27" r="6" fill="#fde047" />
            <rect x="14" y="23" width="14" height="8" rx="3" fill="#fde047" />
            <rect x="26" y="16" width="52" height="22" rx="6" fill="url(#pichkariGold)" stroke="#fff" strokeWidth="1.5" />
            <rect x="78" y="22" width="20" height="10" rx="3" fill="#06b6d4" />
            <circle cx="100" cy="27" r="4" fill="#fef08a" />
          </svg>
          {["#facc15", "#22d3ee", "#f472b6", "#4ade80", "#fb923c"].map((dropColor, dIdx) => (
            <span
              key={dropColor}
              className="ogs-anim-spray-right absolute left-20 top-1 h-3 w-3 rounded-full shadow-xs"
              style={{
                backgroundColor: dropColor,
                animationDelay: `${dIdx * 0.28}s`,
                animationDuration: "1.35s",
              }}
            />
          ))}
        </div>

        {/* Right Ornate Pichkari + Rainbow Jet */}
        <div
          className={cn(
            "absolute bottom-2 right-2 flex items-center",
            compact ? "scale-75 origin-bottom-right" : "sm:right-5 sm:bottom-3"
          )}
        >
          {["#a855f7", "#fde047", "#38bdf8", "#fb7185", "#4ade80"].map((dropColor, dIdx) => (
            <span
              key={dropColor}
              className="ogs-anim-spray-left absolute right-20 top-1 h-3 w-3 rounded-full shadow-xs"
              style={{
                backgroundColor: dropColor,
                animationDelay: `${0.18 + dIdx * 0.28}s`,
                animationDuration: "1.35s",
              }}
            />
          ))}
          <svg
            viewBox="0 0 110 55"
            className={cn(compact ? "h-9 w-16" : "h-14 w-28 sm:h-16 sm:w-32", "rotate-15 -scale-x-100 drop-shadow-lg")}
          >
            <circle cx="10" cy="27" r="6" fill="#67e8f9" />
            <rect x="14" y="23" width="14" height="8" rx="3" fill="#67e8f9" />
            <rect x="26" y="16" width="52" height="22" rx="6" fill="url(#pichkariGold)" stroke="#fff" strokeWidth="1.5" />
            <rect x="78" y="22" width="20" height="10" rx="3" fill="#22c55e" />
            <circle cx="100" cy="27" r="4" fill="#fff" />
          </svg>
        </div>
      </div>
    );
  }

  /* 3. UTTARAYAN: SOARING MULTI-PANEL PATANG KITES, STREAMING TAILS & GOLDEN FIRKI SPOOLS */
  if (effectiveMotif === "uttarayan") {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
        {/* Gliding Kites across the Sky */}
        {[
          { top: "10%", cA: "#facc15", cB: "#ef4444", delay: "0s", dur: "12s" },
          { top: "30%", cA: "#38bdf8", cB: "#ec4899", delay: "-4s", dur: "15s" },
          { top: "18%", cA: "#4ade80", cB: "#f97316", delay: "-8s", dur: "13.5s" },
        ].map((kite, idx) => (
          <div
            key={idx}
            className="ogs-anim-kite-glide absolute left-0"
            style={{ top: kite.top, animationDelay: kite.delay, animationDuration: kite.dur }}
          >
            <svg
              viewBox="0 0 90 110"
              className={cn(compact ? "h-9 w-9" : "h-14 w-14 sm:h-20 sm:w-20", "drop-shadow-lg")}
            >
              <polygon points="45,6 82,40 45,74 8,40" fill={kite.cA} stroke="#fff" strokeWidth="2.5" />
              <polygon points="45,6 82,40 45,74" fill={kite.cB} fillOpacity="0.88" />
              <line x1="45" y1="6" x2="45" y2="74" stroke="#fff" strokeWidth="1.5" />
              <path d="M8,40 Q45,25 82,40" fill="none" stroke="#fff" strokeWidth="1.8" />
              <polygon points="45,74 35,88 55,88" fill={kite.cB} stroke="#fff" strokeWidth="1" />
              <path d="M45,88 Q36,96 47,102 Q55,106 42,110" fill="none" stroke="#fde047" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </div>
        ))}

        {/* Hero Anchor Kites Top Left & Right */}
        <div
          className={cn(
            "ogs-anim-kite-bob absolute top-3 left-4",
            compact ? "w-9 h-9" : "w-14 h-14 sm:w-20 sm:h-20"
          )}
        >
          <svg viewBox="0 0 80 90" className="h-full w-full drop-shadow-lg -rotate-12">
            <polygon points="40,5 74,34 40,63 6,34" fill="#fb7185" stroke="#fff" strokeWidth="2" />
            <polygon points="40,5 74,34 40,63" fill="#fde047" fillOpacity="0.92" />
            <polygon points="40,63 32,74 48,74" fill="#e11d48" />
          </svg>
        </div>

        {/* Wooden Firki Spools */}
        {["left-4", "right-4"].map((pos, idx) => (
          <div
            key={idx}
            className={cn(
              "absolute bottom-2",
              pos,
              compact ? "w-8 h-8" : "w-12 h-12 sm:w-16 sm:h-16"
            )}
          >
            <svg viewBox="0 0 70 70" className="h-full w-full drop-shadow-lg">
              <ellipse cx="35" cy="14" rx="22" ry="7" fill="#f59e0b" stroke="#fff" strokeWidth="1.5" />
              <rect x="18" y="16" width="34" height="36" rx="4" fill={idx === 0 ? "#ec4899" : "#06b6d4"} />
              <line x1="18" y1="25" x2="52" y2="25" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.5" />
              <line x1="18" y1="34" x2="52" y2="34" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.5" />
              <line x1="18" y1="43" x2="52" y2="43" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.5" />
              <ellipse cx="35" cy="54" rx="22" ry="7" fill="#b45309" stroke="#fff" strokeWidth="1.5" />
            </svg>
          </div>
        ))}
      </div>
    );
  }

  /* 4. DIWALI: MARIGOLD TORAN, FLICKERING 3D DIYAS, SKY LANTERNS & FIREWORKS */
  if (effectiveMotif === "diwali") {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
        <div className="absolute top-0 inset-x-0 flex justify-around opacity-95">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="ogs-anim-sway flex flex-col items-center"
              style={{ animationDelay: `${idx * 0.22}s` }}
            >
              <div className="h-2.5 w-0.5 bg-amber-300/70" />
              <div
                className={cn(
                  "rounded-full shadow-md border border-yellow-200",
                  compact ? "h-2.5 w-2.5" : "h-4 w-4 sm:h-5 sm:w-5",
                  idx % 2 === 0 ? "bg-amber-400" : "bg-orange-500"
                )}
              />
            </div>
          ))}
        </div>

        {[
          { left: "14%", delay: "0s", duration: "7.5s" },
          { left: "82%", delay: "2.4s", duration: "8.2s" },
        ].map((l, i) => (
          <div
            key={i}
            className="ogs-anim-float-up absolute bottom-0"
            style={{ left: l.left, animationDelay: l.delay, animationDuration: l.duration }}
          >
            <svg viewBox="0 0 40 52" className={cn(compact ? "h-7 w-5" : "h-12 w-10", "drop-shadow-lg")}>
              <path d="M9,6 L31,6 L35,36 L5,36 Z" fill="#f59e0b" stroke="#fef08a" strokeWidth="1.5" />
              <ellipse cx="20" cy="36" rx="9" ry="3.5" fill="#fef08a" />
            </svg>
          </div>
        ))}

        <div className="ogs-anim-firework absolute top-8 left-[22%] h-14 w-14 rounded-full border-2 border-dashed border-amber-300" />
        <div
          className="ogs-anim-firework absolute top-10 right-[22%] h-16 w-16 rounded-full border-2 border-dashed border-yellow-200"
          style={{ animationDelay: "1.4s" }}
        />

        {["left-4", "right-4"].map((pos, dIdx) => (
          <div
            key={dIdx}
            className={cn("absolute bottom-2", pos, compact ? "w-9 h-9" : "w-14 h-14 sm:w-18 sm:h-18")}
          >
            <svg viewBox="0 0 70 70" className="h-full w-full drop-shadow-lg">
              <circle cx="35" cy="24" r="18" fill="#fde047" fillOpacity="0.22" />
              <path d="M35,8 C42,20 43,31 35,36 C27,31 28,20 35,8 Z" fill="#fef08a" className="ogs-anim-flicker" />
              <path d="M35,17 C39,24 39,30 35,34 C31,30 31,24 35,17 Z" fill="#f97316" />
              <path d="M12,38 L58,38 C54,56 16,56 12,38 Z" fill="#b45309" stroke="#fde047" strokeWidth="1.8" />
            </svg>
          </div>
        ))}
      </div>
    );
  }

  /* 5. NAVRATRI: DANDIYA STICKS, GARBA UMBRELLA & LIGHTS */
  if (effectiveMotif === "navratri") {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
        {SNOWFLAKES.slice(0, 6).map((s, i) => (
          <span
            key={i}
            className="ogs-anim-twinkle absolute rounded-full"
            style={{
              left: s.left,
              top: `${16 + (i % 3) * 24}%`,
              width: compact ? 6 : 10,
              height: compact ? 6 : 10,
              backgroundColor: i % 2 === 0 ? "#fde047" : "#f472b6",
              animationDelay: s.delay,
            }}
          />
        ))}
        <div className={cn("ogs-anim-sway absolute bottom-2 left-4", compact ? "w-9 h-9" : "w-14 h-14 sm:w-18 sm:h-18")}>
          <svg viewBox="0 0 64 64" className="h-full w-full drop-shadow-lg">
            <rect x="10" y="28" width="44" height="6.5" rx="3" fill="#facc15" transform="rotate(35 32 32)" />
            <rect x="10" y="28" width="44" height="6.5" rx="3" fill="#38bdf8" transform="rotate(-35 32 32)" />
            <circle cx="14" cy="14" r="4" fill="#f43f5e" />
            <circle cx="50" cy="14" r="4" fill="#22c55e" />
          </svg>
        </div>
        <div
          className={cn("ogs-anim-sway absolute bottom-2 right-4", compact ? "w-9 h-9" : "w-14 h-14 sm:w-18 sm:h-18")}
          style={{ animationDelay: "1.2s" }}
        >
          <svg viewBox="0 0 64 64" className="h-full w-full drop-shadow-lg">
            <path d="M8,36 C16,12 48,12 56,36 Z" fill="#ec4899" stroke="#fde047" strokeWidth="2.2" />
            <line x1="32" y1="36" x2="32" y2="56" stroke="#fde047" strokeWidth="3.5" />
          </svg>
        </div>
      </div>
    );
  }

  /* 6. GANPATI: MARIGOLD TORAN & FLOWER PETALS */
  if (effectiveMotif === "ganpati") {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
        {SNOWFLAKES.map((p, i) => (
          <span
            key={i}
            className="ogs-anim-snow absolute top-0 rounded-full"
            style={{
              left: p.left,
              animationDelay: p.delay,
              animationDuration: p.duration,
              width: compact ? 5 : 9,
              height: compact ? 7 : 12,
              backgroundColor: i % 2 === 0 ? "#fb923c" : "#facc15",
            }}
          />
        ))}
        <div className="absolute top-0 inset-x-0 flex justify-around">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-4 w-7 rounded-b-full bg-amber-400/95 border border-orange-500 shadow-xs" />
          ))}
        </div>
      </div>
    );
  }

  /* 7. EID MUBARAK: CRESCENT MOON, LANTERNS & STARS */
  if (effectiveMotif === "eid") {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
        <div className={cn("absolute top-3 left-5", compact ? "w-8 h-8" : "w-12 h-12 sm:w-16 sm:h-16")}>
          <svg viewBox="0 0 60 60" className="h-full w-full drop-shadow-lg">
            <path d="M36,10 A20,20 0 1,0 50,42 A15,15 0 1,1 36,10 Z" fill="#fde047" />
          </svg>
        </div>
        <div className={cn("ogs-anim-sway absolute top-0 right-6 flex flex-col items-center", compact ? "w-7" : "w-11")}>
          <div className="h-5 w-0.5 bg-amber-300" />
          <svg viewBox="0 0 40 50" className="w-full drop-shadow-lg">
            <polygon points="20,4 32,16 28,40 12,40 8,16" fill="#f59e0b" stroke="#fef08a" strokeWidth="1.5" />
            <circle cx="20" cy="24" r="5" fill="#fef08a" className="ogs-anim-twinkle" />
          </svg>
        </div>
        {SNOWFLAKES.slice(0, 6).map((s, idx) => (
          <span
            key={idx}
            className="ogs-anim-twinkle absolute text-amber-200"
            style={{
              left: s.left,
              top: `${16 + (idx % 2) * 28}%`,
              fontSize: compact ? 9 : 14,
              animationDelay: s.delay,
            }}
          >
            ✦
          </span>
        ))}
      </div>
    );
  }

  /* 8. RAKHI, PATRIOT, NEWYEAR, SPARKLE */
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {effectiveMotif === "patriot" && (
        <div className="absolute top-0 inset-x-0 h-2 flex">
          <div className="flex-1 bg-orange-500" />
          <div className="flex-1 bg-white" />
          <div className="flex-1 bg-green-600" />
        </div>
      )}
      {effectiveMotif === "newyear" &&
        HOLI_BALLOONS.slice(0, 4).map((b, i) => (
          <div
            key={i}
            className="ogs-anim-float-up absolute bottom-0"
            style={{ left: b.left, animationDelay: b.delay, animationDuration: "5.5s" }}
          >
            <svg viewBox="0 0 36 46" className={cn(compact ? "h-5 w-4" : "h-9 w-8")}>
              <ellipse cx="18" cy="18" rx="13" ry="16" fill={i % 2 === 0 ? "#fde047" : "#f8fafc"} />
            </svg>
          </div>
        ))}
      {SNOWFLAKES.slice(0, 7).map((s, i) => {
        const dotColor =
          effectiveMotif === "patriot"
            ? ["#f97316", "#ffffff", "#22c55e"][i % 3]
            : effectiveMotif === "rakhi"
            ? ["#fde047", "#f43f5e", "#fb923c"][i % 3]
            : "#fde68a";
        return (
          <span
            key={i}
            className="ogs-anim-twinkle absolute rounded-full"
            style={{
              left: s.left,
              top: `${14 + (i % 3) * 26}%`,
              width: compact ? 5 : 9,
              height: compact ? 5 : 9,
              backgroundColor: dotColor,
              animationDelay: s.delay,
            }}
          />
        );
      })}
    </div>
  );
}
