const MODEL_LABEL = "Opus 5.6";

import { Composition } from "remotion";
import { DominoChain } from "./DominoChain";
import { FPS, TOTAL_FRAMES } from "./sim/util";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="DominoChain9x16"
      component={DominoChain}
      durationInFrames={TOTAL_FRAMES}
      fps={FPS}
      width={1080}
      height={1920}
      defaultProps={{ modelLabel: MODEL_LABEL }}
    />
    <Composition
      id="DominoChain4x5"
      component={DominoChain}
      durationInFrames={TOTAL_FRAMES}
      fps={FPS}
      width={1080}
      height={1350}
      defaultProps={{ modelLabel: MODEL_LABEL }}
    />
  </>
);
