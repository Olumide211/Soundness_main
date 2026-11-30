import { Audio, Sequence, staticFile } from "remotion";
import { TOTAL_FRAMES } from "../sim/util";
import { cues, humSegs, ROOM } from "./cues";

export const SoundTrack: React.FC = () => (
  <>
    <Sequence from={0} durationInFrames={TOTAL_FRAMES} name="room-tone">
      <Audio src={staticFile(ROOM.file)} volume={(f) => ROOM.volume * Math.min(1, f / ROOM.fade, (TOTAL_FRAMES - 1 - f) / ROOM.fade)} />
    </Sequence>
    {cues.map((c, i) => (
      <Sequence key={i} from={c.from} durationInFrames={c.dur ?? Math.min(TOTAL_FRAMES - c.from, 150)} name={c.tag}>
        <Audio
          src={staticFile(c.file)}
          playbackRate={c.rate}
          preservePitch={false}
          volume={(f) => {
            const dur = c.dur ?? 1e9;
            const a = c.fadeIn ? Math.min(1, (f + 1) / c.fadeIn) : 1;
            const b = c.fadeOut ? Math.min(1, (dur - f) / c.fadeOut) : 1;
            const tail = Math.min(1, (TOTAL_FRAMES - 1 - (c.from + f)) / 6);
            return c.volume * Math.max(0, Math.min(a, b, tail));
          }}
        />
      </Sequence>
    ))}
    {humSegs.map((s, i) => (
      <Sequence key={"h" + i} from={s.from} durationInFrames={s.dur} name="hydraulic-hum">
        <Audio
          src={staticFile("sfx/hydraulic-hum.wav")}
          playbackRate={s.rate}
          preservePitch={false}
          trimBefore={s.trimBefore}
          volume={(f) => s.volume * Math.sin((Math.min(1, (f + 1) / (s.fadeIn + 1), (s.dur - f) / s.fadeOut) * Math.PI) / 2)}
        />
      </Sequence>
    ))}
  </>
);
