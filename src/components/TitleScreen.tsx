import React from 'react';

interface TitleScreenProps {
  hasSaveData: boolean;
  onStart: (reset: boolean) => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({ hasSaveData, onStart }) => {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-8 md:p-14">
      {/* Upper-Left Sunset Negative Space Anchor */}
      <div className="max-w-lg pointer-events-auto">
        <div
          className="p-6 md:p-8 rounded-xl border border-amber-400/25 shadow-2xl"
          style={{ backgroundColor: 'rgba(14, 17, 32, 0.78)' }}
        >
          {/* Bespoke Inline SVG Title Emblem */}
          <svg
            viewBox="0 0 380 112"
            className="w-full max-w-[340px] h-auto mb-5"
            role="img"
            aria-label="Neon Bay"
          >
            <defs>
              <linearGradient id="nbSunset" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fde68a" />
                <stop offset="52%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#f43f5e" />
              </linearGradient>
            </defs>
            {/* Coastal sunset sun arc & horizon bars */}
            <circle cx="44" cy="48" r="28" fill="url(#nbSunset)" opacity="0.92" />
            <rect x="12" y="54" width="64" height="3.5" fill="#0e1120" />
            <rect x="14" y="61" width="60" height="4" fill="#0e1120" />
            <rect x="18" y="69" width="52" height="5" fill="#0e1120" />
            {/* Skyline silhouette */}
            <path
              d="M24 52 L24 38 L32 38 L32 52 M36 52 L36 26 L47 26 L47 52 M51 52 L51 34 L59 34 L59 52"
              fill="#15192e"
            />
            <text
              x="88"
              y="56"
              fill="#f8fafc"
              fontFamily="'Chakra Petch', sans-serif"
              fontWeight="700"
              fontSize="44"
              letterSpacing="3"
            >
              NEON BAY
            </text>
            <line x1="88" y1="68" x2="352" y2="68" stroke="#f59e0b" strokeWidth="2.5" />
            <text
              x="90"
              y="90"
              fill="#cbd5e1"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="600"
              fontSize="13"
              letterSpacing="2.4"
            >
              COASTAL OPEN-WORLD ACTION
            </text>
          </svg>

          <p className="text-sm text-slate-300 leading-relaxed mb-6">
            Four coastal districts. Three specialists. Outdrive five-star pursuits, build your crew’s
            arsenal, and pull off The Big Score across Neon Bay at sunset.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-start="true"
              onClick={() => onStart(false)}
              className="px-7 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-base tracking-wide transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-300"
            >
              {hasSaveData ? 'Continue Game' : 'Play Neon Bay'}
            </button>

            {hasSaveData && (
              <button
                type="button"
                onClick={() => onStart(true)}
                className="px-5 py-3 rounded-lg border border-slate-500/50 hover:border-slate-300 text-slate-200 hover:text-white font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'rgba(24, 30, 50, 0.85)' }}
              >
                New Game
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Flat Single-Line Control Hint Strip */}
      <div className="flex justify-center">
        <div
          className="px-5 py-2 rounded-lg text-xs text-slate-200 tracking-wide hud-shadow"
          style={{ backgroundColor: 'rgba(12, 15, 28, 0.72)' }}
        >
          WASD Move / Drive · Mouse Aim &amp; Shoot · Space Jump / Drift · F Enter Car · Q Ability · Tab Phone · Esc Pause
        </div>
      </div>
    </div>
  );
};
