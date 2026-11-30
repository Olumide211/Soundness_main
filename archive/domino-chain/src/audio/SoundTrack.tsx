import { Audio, Sequence, staticFile, interpolate } from "remotion";
import { TOTAL_FRAMES } from "../sim/util";
import { loopSegs, oneShots, ROOM_TONE } from "./cues";

export const SoundTrack: React.FC = () => {
  return (
    <>
      {/* room tone under everything, ~-30 dBFS, 10-frame fades */}
      <Sequence from={0} durationInFrames={TOTAL_FRAMES} name="room-tone">
        <Audio
          src={staticFile(ROOM_TONE.file)}
          volume={(f) =>
            ROOM_TONE.volume *
            Math.min(1, f / ROOM_TONE.fade, (TOTAL_FRAMES - 1 - f) / ROOM_TONE.fade)
          }
        />
      </Sequence>
      {oneShots.map((s, i) => {
        const dur = s.kind === "bell" ? TOTAL_FRAMES - s.from : undefined;
        return (
          <Sequence key={`os-${i}`} from={s.from} durationInFrames={dur} name={`${s.kind}@${s.from}`}>
            <Audio
              src={staticFile(s.file)}
              playbackRate={s.rate}
              preservePitch={false}
              trimBefore={s.trimBefore}
              volume={(f) => {
                if (s.fadeOutAt === undefined || s.fadeOutEnd === undefined) return s.volume;
                const abs = s.from + f;
                return (
                  s.volume *
                  interpolate(abs, [s.fadeOutAt, s.fadeOutEnd], [1, 0], {
                    extrapolateLeft: "clamp",
                    extrapolateRight: "clamp",
                  })
                );
              }}
            />
          </Sequence>
        );
      })}
      {loopSegs.map((s, i) => (
        <Sequence key={`lp-${i}`} from={s.from} durationInFrames={s.dur} name={`${s.kind}-loop`}>
          <Audio
            src={staticFile(s.file)}
            playbackRate={s.rate}
            preservePitch={false}
            trimBefore={s.trimBefore}
            volume={(f) => {
              const a = Math.min(1, (f + 1) / (s.fadeIn + 1));
              const b = Math.min(1, (s.dur - f) / (s.fadeOut + 0.0001));
              // equal-power crossfade shape
              return s.volume * Math.sin((Math.min(a, b) * Math.PI) / 2);
            }}
          />
        </Sequence>
      ))}
    </>
  );
};
