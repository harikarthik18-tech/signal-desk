import React from "react";
import { CheckCircle2, TrendingUp } from "lucide-react";

/**
 * Abstract concentric radar & connected market-signal visualization
 * rendered strictly with the centralized burgundy/warm-neutral palette.
 */
export function AuthIntelligenceVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[540px] select-none">
      {/* Main architectural radar SVG */}
      <svg
        viewBox="0 0 560 420"
        role="img"
        aria-label="Abstract competitor intelligence radar network"
        className="h-auto w-full overflow-visible"
      >
        {/* Subtle outer guide crosshair */}
        <line
          x1="280"
          y1="22"
          x2="280"
          y2="398"
          stroke="var(--beige)"
          strokeWidth="1"
          strokeDasharray="3 6"
          opacity="0.7"
        />
        <line
          x1="40"
          y1="210"
          x2="520"
          y2="210"
          stroke="var(--beige)"
          strokeWidth="1"
          strokeDasharray="3 6"
          opacity="0.7"
        />

        {/* Crossing tangential network paths inspired by editorial radar geometry */}
        <line
          x1="12"
          y1="322"
          x2="378"
          y2="14"
          stroke="var(--primary)"
          strokeWidth="1.25"
          strokeDasharray="5 5"
          opacity="0.72"
          className="animate-dash-flow"
        />
        <line
          x1="196"
          y1="14"
          x2="548"
          y2="314"
          stroke="var(--primary)"
          strokeWidth="1.25"
          strokeDasharray="8 6"
          opacity="0.65"
          className="animate-dash-flow"
        />
        <line
          x1="98"
          y1="124"
          x2="454"
          y2="286"
          stroke="var(--beige)"
          strokeWidth="1.15"
          strokeDasharray="4 5"
          opacity="0.9"
          className="animate-dash-flow"
        />

        {/* Concentric radar circles */}
        <circle
          cx="280"
          cy="210"
          r="174"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="1.75"
          opacity="0.9"
        />
        <circle
          cx="280"
          cy="210"
          r="134"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="1.5"
          opacity="0.82"
        />
        <circle
          cx="280"
          cy="210"
          r="96"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="1.5"
          opacity="0.76"
        />
        <circle
          cx="280"
          cy="210"
          r="60"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="1.5"
          opacity="0.85"
        />
        <circle
          cx="280"
          cy="210"
          r="26"
          fill="var(--primary-bg)"
          stroke="var(--primary)"
          strokeWidth="1.75"
        />

        {/* Center core node */}
        <circle cx="280" cy="210" r="6.5" fill="var(--primary)" />

        {/* Slowly rotating radar scan arm */}
        <g className="animate-radar-sweep">
          <line
            x1="280"
            y1="210"
            x2="152"
            y2="334"
            stroke="var(--primary)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="7 5"
          />
          <path
            d="M 280 210 L 152 334 A 174 174 0 0 1 112 256 Z"
            fill="var(--primary)"
            opacity="0.06"
          />
        </g>

        {/* Connected competitor monitoring nodes */}
        {/* Left tangential trajectory node */}
        <g>
          <circle
            cx="106"
            cy="243"
            r="12"
            fill="var(--primary)"
            className="animate-pulse-node"
          />
          <circle cx="106" cy="243" r="6" fill="var(--primary)" />
          <circle cx="106" cy="243" r="2.2" fill="var(--secondary-bg)" />
        </g>

        {/* Right tangential trajectory node */}
        <g>
          <circle
            cx="458"
            cy="238"
            r="12"
            fill="var(--primary)"
            className="animate-pulse-node"
          />
          <circle cx="458" cy="238" r="6" fill="var(--primary)" />
          <circle cx="458" cy="238" r="2.2" fill="var(--secondary-bg)" />
        </g>

        {/* Upper intersection node */}
        <g>
          <circle cx="290" cy="88" r="5" fill="var(--dark)" />
          <circle
            cx="290"
            cy="88"
            r="9.5"
            fill="none"
            stroke="var(--primary)"
            strokeWidth="1.25"
            opacity="0.65"
          />
        </g>

        {/* Inner lower-right signal node */}
        <g>
          <circle cx="352" cy="272" r="4.5" fill="var(--primary)" />
          <circle
            cx="352"
            cy="272"
            r="9"
            fill="none"
            stroke="var(--beige)"
            strokeWidth="1.25"
          />
        </g>

        {/* Upper-left network node */}
        <circle cx="176" cy="160" r="4" fill="var(--dark)" opacity="0.85" />
      </svg>

      {/* Floating miniature analytics card 1: Top-left */}
      <div className="animate-float-gentle absolute left-1 top-3 hidden rounded-xl border border-beige bg-primary-bg/95 px-3 py-2 shadow-sm backdrop-blur-xs sm:block">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-primary" />
          <span className="text-[11px] font-semibold text-dark">
            Pricing Change
          </span>
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-text/75">
          <TrendingUp className="h-3 w-3 text-primary" />
          <span className="tabular-nums font-medium text-primary">
            Pro Tier Detected
          </span>
        </div>
      </div>

      {/* Floating miniature analytics card 2: Top-right */}
      <div className="animate-float-gentle-delayed absolute right-1 top-8 hidden rounded-xl border border-beige bg-primary-bg/95 px-3 py-2 shadow-sm backdrop-blur-xs sm:block">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-dark">
          <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
          <span>Evidence Verified</span>
        </div>
        <div className="mt-1 inline-block rounded bg-light-sand px-1.5 py-0.5 text-[10px] font-medium text-dark">
          Quote matched in snapshot
        </div>
      </div>

      {/* Floating miniature analytics card 3: Bottom-right mini velocity chart */}
      <div className="animate-float-gentle absolute bottom-2 right-2 hidden rounded-xl border border-beige bg-primary-bg/95 px-3 py-2 shadow-sm backdrop-blur-xs sm:block">
        <div className="flex items-center justify-between gap-4 text-[10px] font-semibold uppercase tracking-wider text-text/70">
          <span>Signal Activity</span>
          <span className="text-primary">Live</span>
        </div>
        <svg viewBox="0 0 110 26" className="mt-1.5 h-6 w-28" aria-hidden="true">
          <polyline
            fill="none"
            stroke="var(--beige)"
            strokeWidth="1.2"
            points="0,22 20,18 38,20 56,12 74,14 92,6 110,8"
          />
          <polyline
            fill="none"
            stroke="var(--primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            points="0,20 20,16 38,17 56,9 74,11 92,4 110,5"
          />
          <circle cx="92" cy="4" r="2.5" fill="var(--primary)" />
        </svg>
      </div>
    </div>
  );
}
