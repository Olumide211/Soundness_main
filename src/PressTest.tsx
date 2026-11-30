import { ThreeCanvas } from "@remotion/three";
import { useEffect, useState } from "react";
import { AbsoluteFill, continueRender, delayRender, useCurrentFrame, useVideoConfig } from "remotion";
import "@fontsource/inter/200.css";
import "@fontsource/inter/300.css";
import "@fontsource/inter/500.css";
import "@fontsource/jetbrains-mono/500.css";
import { SoundTrack } from "./audio/SoundTrack";
import { Overlay } from "./Overlay";
import { PressScene } from "./scene/PressScene";

export const PressTest: React.FC<{ modelLabel: string }> = ({ modelLabel }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const [handle] = useState(() => delayRender("Loading fonts"));
  useEffect(() => {
    Promise.all([
      document.fonts.load("300 82px Inter"),
      document.fonts.load("500 82px Inter"),
      document.fonts.load("200 82px Inter"),
      document.fonts.load("500 40px 'JetBrains Mono'"),
    ]).then(() => continueRender(handle));
  }, [handle]);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <ThreeCanvas
        width={width}
        height={height}
        shadows="soft"
        flat
        dpr={1}
        gl={{ antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: true }}
        camera={{ fov: 30, near: 0.01, far: 30, position: [0, 1, 1] }}
      >
        <PressScene frame={frame} />
      </ThreeCanvas>
      <Overlay frame={frame} width={width} height={height} modelLabel={modelLabel} />
      <SoundTrack />
    </AbsoluteFill>
  );
};
