import { AbsoluteFill, interpolate, Easing } from "remotion";
import { cycleAt, cycleStart, CREDIT_START } from "./sim/timeline";

export const Overlay: React.FC<{ frame: number; width: number; height: number; modelLabel: string }> = ({ frame, width, height, modelLabel }) => {
  const tall = height / width > 1.5;
  const fade = interpolate(frame, [2, 16], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
  const c = cycleAt(frame);
  // counter: fades in after the opening, crossfades per crush, out before the hold
  const cOpacity =
    interpolate(frame, [8, 20], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) *
    interpolate(frame, [925, 950], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const L = frame - cycleStart(c.k);
  const tick = c.k > 0 ? interpolate(L, [0, 8], [0.35, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1;
  const credit = interpolate(frame, [CREDIT_START, CREDIT_START + 18], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  const dim = interpolate(frame, [CREDIT_START - 6, CREDIT_START + 18], [0, 0.45], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const line = interpolate(frame, [CREDIT_START + 6, CREDIT_START + 36], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const n = String(c.k + 1).padStart(2, "0");
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <AbsoluteFill style={{ background: `rgba(3,3,4,${dim})` }} />
      <div
        style={{
          position: "absolute",
          left: tall ? 64 : 56,
          top: tall ? 84 : 60,
          fontFamily: "'JetBrains Mono', monospace",
          fontWeight: 500,
          fontSize: tall ? 40 : 34,
          letterSpacing: "0.08em",
          color: "#f2ede4",
          opacity: cOpacity,
          textShadow: "0 1px 12px rgba(0,0,0,0.6)",
        }}
      >
        <span style={{ opacity: tick }}>{n}</span>
        <span style={{ color: "rgba(242,237,228,0.45)" }}>/08</span>
      </div>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: credit }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 28 }}>
          <div style={{ width: 340 * line, height: 1.5, background: "linear-gradient(90deg, rgba(232,184,28,0), rgba(232,184,28,0.95), rgba(232,184,28,0))" }} />
          <div style={{ fontFamily: "'Inter', 'Helvetica Neue', Arial, sans-serif", fontWeight: 300, fontSize: tall ? 82 : 74, letterSpacing: "0.04em", color: "#f7f2ea", whiteSpace: "nowrap", textShadow: "0 2px 30px rgba(0,0,0,0.7)" }}>
            Breeze <span style={{ color: "#e8b81c", fontWeight: 200, padding: "0 0.18em" }}>×</span> <span style={{ fontWeight: 500 }}>{modelLabel}</span>
          </div>
          <div style={{ width: 340 * line, height: 1.5, background: "linear-gradient(90deg, rgba(232,184,28,0), rgba(232,184,28,0.95), rgba(232,184,28,0))" }} />
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "#000", opacity: fade }} />
    </AbsoluteFill>
  );
};
