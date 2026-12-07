import React from 'react';
import {Composition} from 'remotion';
import {Film} from './Film';

export const RemotionRoot: React.FC = () => (
  <Composition id="EventHorizon" component={Film} durationInFrames={900} fps={30} width={1080} height={1920} />
);
