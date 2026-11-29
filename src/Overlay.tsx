import { AbsoluteFill, interpolate, Easing } from "remotion";

export const Overlay: React.FC<{ frame: number; width: number; height: number; modelLabel: string }> = ({
  frame,
  width,
  height,
  modelLabel,
}) => {
  const tall = height / width > 1.5;
  // black -> picture (frames 0-3 black, quick filmic fade)
  const fade = interpolate(frame, [3, 22], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.quad),
  });
  // "Chain complete." 930 -> fade in 12f, hold, fade out into the credit
  const tIn = interpolate(frame, [930, 942], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const tOut = interpolate(frame, [992, 1004], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const textOpacity = Math.min(tIn, tOut);
  const textLift = interpolate(frame, [930, 950], [18, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  // credit card 33s -> 36s
  const cIn = interpolate(frame, [996, 1014], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.cubic),
  });
  const dim = interpolate(frame, [990, 1014], [0, 0.42], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const lineW = interpolate(frame, [1000, 1030], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  const font = "'Inter', 'Helvetica Neue', Arial, sans-serif";
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {/* credit dimmer (keeps the bell visible behind the card) */}
      <AbsoluteFill style={{ background: `rgba(4,4,6,${dim})` }} />
      <AbsoluteFill
        style={{
          justifyContent: "flex-end",
          alignItems: "center",
          paddingBottom: tall ? height * 0.17 : height * 0.11,
        }}
      >
        <div
          style={{
            opacity: textOpacity,
            transform: `translateY(${textLift}px)`,
            fontFamily: font,
            fontWeight: 600,
            fontSize: tall ? 84 : 72,
            letterSpacing: "-0.01em",
            color: "#f6f1e8",
            textShadow: "0 2px 24px rgba(0,0,0,0.55)",
          }}
        >
          Chain complete.
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: cIn }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 26 }}>
          <div
            style={{
              width: 260 * lineW,
              height: 1.5,
              background: "linear-gradient(90deg, rgba(214,170,90,0), rgba(214,170,90,0.95), rgba(214,170,90,0))",
            }}
          />
          <div
            style={{
              fontFamily: font,
              fontWeight: 300,
              fontSize: tall ? 66 : 60,
              letterSpacing: "0.04em",
              color: "#f7f2ea",
              textShadow: "0 2px 30px rgba(0,0,0,0.6)",
              whiteSpace: "nowrap",
            }}
          >
            Breeze <span style={{ color: "#d8ae5e", fontWeight: 200, padding: "0 0.18em" }}>×</span>{" "}
            <span style={{ fontWeight: 500 }}>{modelLabel}</span>
          </div>
          <div
            style={{
              width: 260 * lineW,
              height: 1.5,
              background: "linear-gradient(90deg, rgba(214,170,90,0), rgba(214,170,90,0.95), rgba(214,170,90,0))",
            }}
          />
        </div>
      </AbsoluteFill>
      {/* opening fade from black */}
      <AbsoluteFill style={{ background: "#000", opacity: fade }} />
      {/* watermark, whole video */}
      <div
        style={{
          position: "absolute",
          right: 48,
          bottom: 44,
          fontFamily: font,
          fontWeight: 500,
          fontSize: 30,
          letterSpacing: "0.02em",
          color: "#ffffff",
          opacity: 0.6,
        }}
      >
        @BreezeOg1
      </div>
    </AbsoluteFill>
  );
};
