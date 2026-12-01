// Real CC0 recordings only (public/sfx, see LICENSES.md): positional audio with distance
// attenuation, speed-of-sound delay for far events, timeline-keyed cues that re-sync on scrub,
// an underwater low-pass, a master limiter and a mute toggle. Nothing is synthesised: every
// sound is an AudioBuffer decoded from a downloaded recording.
import * as THREE from 'three';
import { EV, ROCKET_TIMES, ROCKET_CLIMB } from '../timeline/keys';
import { timelineAt, parseClock as P } from '../timeline/shipTime';
import { FUNNEL_IMPACT_S } from '../ship/funnels';

export const SFX_FILES = ['ocean_night', 'hull_lapping', 'whistle', 'steam_vent', 'rocket_launch', 'rocket_pop', 'metal_groan', 'metal_creak', 'steel_tear', 'steel_crash', 'cable_snap', 'splash_big', 'water_rush', 'glass_break', 'underwater', 'bubbles', 'oars', 'crowd'] as const;
export type Sfx = (typeof SFX_FILES)[number];

export interface Cue { event: string; T: number; sfx: Sfx; gain: number; where: 'ship' | 'bow' | 'stern' | 'rocket' | 'funnel' | 'plunge' | 'listener'; dur?: number }

/** Every timeline event and its mapped cue (also used by the QA audio check). */
export function buildCues(): Cue[] {
  const c: Cue[] = [];
  const T = (S: number) => timelineAt(S);
  c.push({ event: 'Iceberg', T: T(EV.iceberg) + 0.2, sfx: 'metal_groan', gain: 1.0, where: 'bow' });
  c.push({ event: 'Iceberg', T: T(EV.iceberg) + 0.5, sfx: 'glass_break', gain: 0.25, where: 'bow' });
  c.push({ event: 'Steam', T: T(EV.steam), sfx: 'whistle', gain: 0.5, where: 'funnel' });
  c.push({ event: 'First boat', T: T(EV.firstBoat) - 1.5, sfx: 'metal_creak', gain: 0.6, where: 'ship' });
  ROCKET_TIMES.forEach((S, i) => {
    c.push({ event: i === 0 ? 'Rockets' : `Rocket ${i + 1}`, T: T(S), sfx: 'rocket_launch', gain: 0.9, where: 'ship' });
    c.push({ event: i === 0 ? 'Rockets' : `Rocket ${i + 1}`, T: T(S) + ROCKET_CLIMB, sfx: 'rocket_pop', gain: 1.0, where: 'rocket' });
  });
  c.push({ event: 'Last boat', T: T(EV.lastBoat) - 1, sfx: 'metal_creak', gain: 0.7, where: 'ship' });
  c.push({ event: 'Bridge under', T: T(EV.bridgeUnder), sfx: 'water_rush', gain: 1.0, where: 'bow', dur: 18 });
  c.push({ event: 'Bridge under', T: T(EV.bridgeUnder) + 2, sfx: 'metal_groan', gain: 0.9, where: 'ship' });
  c.push({ event: 'Funnel collapse', T: T(EV.funnelCollapse), sfx: 'cable_snap', gain: 1.0, where: 'funnel' });
  c.push({ event: 'Funnel collapse', T: T(EV.funnelCollapse) + 0.5, sfx: 'metal_groan', gain: 1.0, where: 'funnel' });
  c.push({ event: 'Funnel collapse', T: T(FUNNEL_IMPACT_S), sfx: 'splash_big', gain: 1.0, where: 'funnel' });
  c.push({ event: 'Blackout', T: T(EV.blackout), sfx: 'glass_break', gain: 0.6, where: 'ship' });
  c.push({ event: 'Blackout', T: T(EV.blackout) + 0.3, sfx: 'metal_creak', gain: 0.9, where: 'ship' });
  c.push({ event: 'Breakup', T: T(EV.breakup), sfx: 'steel_tear', gain: 1.0, where: 'ship' });
  c.push({ event: 'Breakup', T: T(EV.breakup) + 0.3, sfx: 'steel_crash', gain: 1.0, where: 'ship' });
  c.push({ event: 'Breakup', T: T(EV.breakup) + 0.8, sfx: 'cable_snap', gain: 0.8, where: 'stern' });
  c.push({ event: 'Breakup', T: T(P('02:18:24')), sfx: 'splash_big', gain: 1.0, where: 'stern' });
  c.push({ event: 'Breakup', T: T(P('02:18:36')), sfx: 'water_rush', gain: 0.9, where: 'stern', dur: 14 });
  c.push({ event: 'Breakup', T: T(P('02:18:50')), sfx: 'metal_groan', gain: 1.0, where: 'stern' });
  c.push({ event: 'Final plunge', T: T(EV.plunge), sfx: 'metal_groan', gain: 0.9, where: 'stern' });
  c.push({ event: 'Final plunge', T: T(EV.sternGone) - 0.5, sfx: 'splash_big', gain: 1.0, where: 'plunge' });
  c.push({ event: 'Final plunge', T: T(EV.sternGone), sfx: 'bubbles', gain: 1.0, where: 'plunge' });
  return c;
}

export interface AudioScene {
  listenerPos: THREE.Vector3;
  shipPos: THREE.Vector3;
  bowPos: THREE.Vector3;
  sternPos: THREE.Vector3;
  funnelPos: THREE.Vector3;
  rocketPos: THREE.Vector3;
  plungePos: THREE.Vector3;
  nearestBoat: THREE.Vector3 | null;
  rowing: number;
  underwater: boolean;
  steam: number; // 0..1
  crowd: number;
  flooding: number;
  shipAlive: number;
}

export class AudioSystem {
  listener: THREE.AudioListener | null = null;
  private buffers = new Map<Sfx, AudioBuffer>();
  private loops = new Map<Sfx, THREE.PositionalAudio | THREE.Audio>();
  private active: { cue: Cue; node: THREE.PositionalAudio; anchor: THREE.Object3D }[] = [];
  readonly cues = buildCues();
  private lowpass: BiquadFilterNode | null = null;
  private lastT = 0;
  muted = false;
  ready = false;
  private pending = false;
  constructor(private camera: THREE.Camera, private scene: THREE.Scene) {}

  /** Call from a user gesture: creates the AudioContext (autoplay policy) and loads buffers. */
  async init(): Promise<void> {
    if (this.pending || this.ready) return;
    this.pending = true;
    const listener = new THREE.AudioListener();
    this.camera.add(listener);
    this.listener = listener;
    const ctx = listener.context;
    // master limiter + underwater low-pass
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -6; comp.knee.value = 4; comp.ratio.value = 20; comp.attack.value = 0.003; comp.release.value = 0.25;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = 0.5;
    this.lowpass = lp;
    listener.setFilter(lp);
    lp.disconnect();
    lp.connect(comp);
    comp.connect(ctx.destination);
    listener.setMasterVolume(this.muted ? 0 : 0.9);
    await Promise.all(SFX_FILES.map(async (n) => {
      const res = await fetch(`./sfx/${n}.mp3`);
      const arr = await res.arrayBuffer();
      this.buffers.set(n, await ctx.decodeAudioData(arr));
    }));
    // ambient loops
    const loop = (n: Sfx, positional: boolean, ref = 30) => {
      const a = positional ? new THREE.PositionalAudio(listener) : new THREE.Audio(listener);
      a.setBuffer(this.buffers.get(n)!);
      a.setLoop(true);
      a.setVolume(0);
      if (positional) { (a as THREE.PositionalAudio).setRefDistance(ref); (a as THREE.PositionalAudio).setRolloffFactor(1.2); (a as THREE.PositionalAudio).setDistanceModel('inverse'); this.scene.add(a); }
      a.play();
      this.loops.set(n, a);
    };
    loop('ocean_night', false);
    loop('hull_lapping', true, 25);
    loop('steam_vent', true, 120);
    loop('crowd', true, 60);
    loop('oars', true, 8);
    loop('water_rush', true, 60);
    loop('underwater', false);
    this.ready = true;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.listener?.setMasterVolume(m ? 0 : 0.9);
  }

  private startCue(c: Cue, offset: number, sc: AudioScene): void {
    const buf = this.buffers.get(c.sfx);
    if (!buf || !this.listener) return;
    if (offset >= Math.min(buf.duration, c.dur ?? buf.duration)) return;
    const a = new THREE.PositionalAudio(this.listener);
    a.setBuffer(buf);
    a.setRefDistance(c.where === 'rocket' ? 400 : c.where === 'plunge' || c.where === 'stern' || c.where === 'ship' ? 200 : 120);
    a.setRolloffFactor(1.0);
    a.setVolume(c.gain);
    const anchor = new THREE.Object3D();
    anchor.position.copy(this.where(c, sc));
    anchor.add(a);
    this.scene.add(anchor);
    a.offset = Math.max(0, offset);
    a.play();
    this.active.push({ cue: c, node: a, anchor });
  }
  private where(c: Cue, sc: AudioScene): THREE.Vector3 {
    switch (c.where) {
      case 'bow': return sc.bowPos;
      case 'stern': return sc.sternPos;
      case 'rocket': return sc.rocketPos;
      case 'funnel': return sc.funnelPos;
      case 'plunge': return sc.plungePos;
      case 'listener': return sc.listenerPos;
      default: return sc.shipPos;
    }
  }
  private stopAll(): void {
    for (const a of this.active) { try { a.node.stop(); } catch { /* already ended */ } a.anchor.removeFromParent(); }
    this.active = [];
  }

  /** Advance with the timeline; `scrubbed` re-syncs every cue to the new time. */
  update(T: number, scrubbed: boolean, playing: boolean, sc: AudioScene): void {
    if (!this.ready || !this.listener) { this.lastT = T; return; }
    const delay = (c: Cue) => this.where(c, sc).distanceTo(sc.listenerPos) / 343; // speed of sound
    if (scrubbed || !playing) {
      this.stopAll();
      if (playing) for (const c of this.cues) {
        const t0 = c.T + delay(c);
        if (T >= t0 && T < t0 + 20) this.startCue(c, T - t0, sc);
      }
    } else {
      for (const c of this.cues) {
        const t0 = c.T + delay(c);
        if (this.lastT < t0 && T >= t0) this.startCue(c, T - t0, sc);
      }
    }
    this.active = this.active.filter((a) => { if (!a.node.isPlaying) { a.anchor.removeFromParent(); return false; } return true; });
    this.lastT = T;
    // loops
    const set = (n: Sfx, vol: number, pos?: THREE.Vector3) => {
      const a = this.loops.get(n);
      if (!a) return;
      a.setVolume(playing ? vol : 0);
      if (pos && (a as THREE.PositionalAudio).panner) a.position.copy(pos);
    };
    const under = sc.underwater;
    set('ocean_night', under ? 0.05 : 0.45);
    set('hull_lapping', 0.5 * sc.shipAlive, sc.shipPos);
    set('steam_vent', 1.0 * sc.steam, sc.funnelPos);
    set('crowd', 0.12 * sc.crowd, sc.sternPos);
    set('oars', 0.6 * sc.rowing, sc.nearestBoat ?? sc.listenerPos);
    set('water_rush', 0.5 * sc.flooding, sc.bowPos);
    set('underwater', under ? 0.8 : 0);
    if (this.lowpass) this.lowpass.frequency.setTargetAtTime(under ? 700 : 20000, this.listener.context.currentTime, 0.08);
  }
}
