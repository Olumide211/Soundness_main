import React, {useMemo, useRef} from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {useFrame, useThree} from '@react-three/fiber';
import {createWorld, renderView} from './world';
import {getShot} from './shots';
import {W, H} from './timeline';

const SceneRenderer: React.FC<{frame: number}> = ({frame}) => {
  const gl = useThree((s) => s.gl);
  const world = useMemo(() => createWorld(gl), [gl]);
  const fr = useRef(frame);
  fr.current = frame;
  useFrame(() => {
    const f = fr.current;
    const shot = getShot(f);
    gl.setRenderTarget(null);
    gl.setViewport(0, 0, W, H);
    gl.setScissorTest(false);
    gl.setClearColor(0x000000, 1);
    gl.clear(true, true, true);
    if (shot.black) return;
    for (const v of shot.views) renderView(world, v, f);
  }, 1);
  return null;
};

export const Film: React.FC = () => {
  const frame = useCurrentFrame();
  const shot = getShot(frame);
  const credit = interpolate(frame, [810, 846], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const divider = interpolate(frame, [540, 548], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const half = (H - 4) / 2;
  return (
    <AbsoluteFill style={{backgroundColor: 'black'}}>
      <ThreeCanvas width={W} height={H} dpr={1} linear flat gl={{antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance'}}>
        <SceneRenderer frame={frame} />
      </ThreeCanvas>
      {shot.divider ? (
        <div style={{position: 'absolute', left: 0, top: half + 1, height: 2, width: W * divider, background: 'rgba(235,235,235,0.9)'}} />
      ) : null}
      {frame >= 780 ? (
        <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
          <div style={{fontFamily: 'Inter, "Inter Display", sans-serif', fontWeight: 200, fontSize: 40, letterSpacing: '0.28em', color: '#ececec', opacity: credit, whiteSpace: 'pre'}}>
            Breeze × OPUS 5.5
          </div>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
