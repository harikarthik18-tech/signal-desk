import React, { useMemo } from "react";
import { Check, Clock } from "lucide-react";

// Deterministic pseudo-random numbers so the artwork is identical on every load.
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 640;
const H = 520;

/** Ridgeline "signal field": many quiet lines, a few clear peaks — noise turning into signal. */
function useRidges(seed) {
  return useMemo(() => {
    const rand = mulberry32(seed);
    const lines = [];
    const rows = 26;
    for (let r = 0; r < rows; r += 1) {
      const baseY = 178 + r * 12;
      const peaks = Array.from({ length: 2 }, () => ({
        x: 140 + rand() * 360,
        width: 26 + rand() * 46,
        height: (r > 6 && r < 22 ? 40 : 14) * (0.4 + rand()),
      }));
      const pts = [];
      for (let x = 0; x <= W; x += 8) {
        let y = baseY;
        for (const p of peaks) {
          const d = (x - p.x) / p.width;
          y -= p.height * Math.exp(-d * d);
        }
        y -= (rand() - 0.5) * 3; // fine noise
        pts.push([x, y]);
      }
      const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
      lines.push({ d, fill: `${d} L${W} ${H} L0 ${H} Z`, strong: r % 6 === 3 });
    }
    return lines;
  }, [seed]);
}

export function AuthArtwork({ mode = "login" }) {
  const ridges = useRidges(mode === "login" ? 7 : 11);
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#111113] text-white">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
        role="img"
        aria-label="Abstract artwork: lines of noise rising into a few clear signal peaks"
      >
        {/* Radar rings */}
        <g fill="none" stroke="#ffffff" strokeOpacity="0.08">
          {[60, 120, 180, 240, 300].map((r) => (
            <circle key={r} cx={W * 0.72} cy={110} r={r} />
          ))}
          <line x1={W * 0.72} y1={110} x2={W * 0.72 + 300} y2={110 - 120} strokeOpacity="0.14" />
        </g>
        {/* Ridgelines: each filled with the background so nearer lines hide farther ones */}
        {ridges.map((l, i) => (
          <g key={i}>
            <path d={l.fill} fill="#111113" />
            <path
              d={l.d}
              fill="none"
              stroke="#ffffff"
              strokeOpacity={l.strong ? 0.9 : 0.32}
              strokeWidth={l.strong ? 1.4 : 1}
            />
          </g>
        ))}
        {/* Signal markers */}
        <g fill="#ffffff">
          <circle cx={W * 0.72} cy={110} r={3} />
          <circle cx={W * 0.72 + 150} cy={110 - 60} r={2.5} fillOpacity="0.7" />
          <circle cx={W * 0.72 - 110} cy={110 + 40} r={2} fillOpacity="0.5" />
        </g>
      </svg>

      {/* Sample finding cards, mirroring what the product produces */}
      <div className="pointer-events-none absolute right-8 bottom-28 left-8 hidden max-w-sm space-y-2 lg:block" aria-hidden="true">
        <div className="rounded-md border border-white/15 bg-[#18181b]/90 p-3">
          <div className="flex items-center justify-between text-xs text-white/60">
            <span>Pricing change · Acme Cloud</span>
            <span className="inline-flex items-center gap-1 rounded-sm border border-white/20 px-1.5 py-0.5">
              <Clock className="h-3 w-3" /> Pending review
            </span>
          </div>
          <p className="mt-1.5 text-sm text-white">Pro plan rose from $29 to $49 per month.</p>
        </div>
        <div className="ml-8 rounded-md border border-white/15 bg-[#18181b]/90 p-3">
          <div className="flex items-center justify-between text-xs text-white/60">
            <span>Remembered from your chat</span>
            <span className="inline-flex items-center gap-1 rounded-sm border border-white/20 px-1.5 py-0.5">
              <Check className="h-3 w-3" /> Saved
            </span>
          </div>
          <p className="mt-1.5 text-sm text-white">You sell to freelancers in India.</p>
        </div>
      </div>
    </div>
  );
}
