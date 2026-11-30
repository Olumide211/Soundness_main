import { ThreeCanvas } from "@remotion/three";
import { useEffect, useState } from "react";
import { AbsoluteFill, continueRender, delayRender, useCurrentFrame, useVideoConfig } from "remotion";
import "@fontsource/inter/200.css";
import "@fontsource/inter/300.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import { SoundTrack } from "./audio/SoundTrack";
import { Overlay } from "./Overlay";
import { ChainScene } from "./scene/ChainScene";

export const DominoChain: React.FC<{ modelLabel: string }> = ({ modelLabel }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const [handle] = useState(() => delayRender("Loading Inter font"));
  useEffect(() => {
    Promise.all([
      document.fonts.load("600 84px Inter"),
      document.fonts.load("300 66px Inter"),
      document.fonts.load("500 30px Inter"),
      document.fonts.load("200 66px Inter"),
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
        camera={{ fov: 40, near: 0.03, far: 140, position: [0, 5, 10] }}
      >
        <ChainScene frame={frame} />
      </ThreeCanvas>
      <Overlay frame={frame} width={width} height={height} modelLabel={modelLabel} />
      <SoundTrack />
    </AbsoluteFill>
  );
};
