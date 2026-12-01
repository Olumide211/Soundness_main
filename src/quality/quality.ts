// Quality presets and adaptive quality: if FPS stays below 55 for 2 s, step down particle
// counts, then reflection resolution, then AO, then render scale; step back up on recovery.
export type QualityName = 'low' | 'medium' | 'high' | 'ultra';
export interface QualitySettings {
  renderScale: number;
  msaa: number;
  oceanGrid: [number, number];
  reflectionScale: number;
  particles: number;
  ao: boolean;
  ssr: boolean;
  shadowSize: number;
  bloom: boolean;
}
export const PRESETS: Record<QualityName, QualitySettings> = {
  low: { renderScale: 0.75, msaa: 0, oceanGrid: [192, 144], reflectionScale: 0.33, particles: 0.35, ao: false, ssr: false, shadowSize: 1024, bloom: true },
  medium: { renderScale: 0.9, msaa: 2, oceanGrid: [256, 192], reflectionScale: 0.4, particles: 0.6, ao: false, ssr: true, shadowSize: 1024, bloom: true },
  high: { renderScale: 1.0, msaa: 4, oceanGrid: [384, 288], reflectionScale: 0.5, particles: 1.0, ao: true, ssr: true, shadowSize: 2048, bloom: true },
  ultra: { renderScale: 1.0, msaa: 4, oceanGrid: [512, 384], reflectionScale: 0.6, particles: 1.0, ao: true, ssr: true, shadowSize: 4096, bloom: true },
};

export class AdaptiveQuality {
  level = 0; // 0 = preset, up to 4 steps down
  private low = 0;
  private high = 0;
  enabled = true;
  frameTimes: number[] = [];
  /** Honest wall-clock frame time log (unclamped). */
  logFrame(rawSeconds: number): void {
    if (rawSeconds <= 0) return;
    this.frameTimes.push(rawSeconds * 1000);
    if (this.frameTimes.length > 3000) this.frameTimes.shift();
  }
  /** Returns true when the level changed. */
  tick(dt: number): boolean {
    if (!this.enabled || dt <= 0 || dt > 0.5) return false;
    const fps = 1 / dt;
    if (fps < 55) { this.low += dt; this.high = 0; } else if (fps > 59) { this.high += dt; this.low = 0; } else { this.low = 0; this.high = 0; }
    if (this.low > 2 && this.level < 4) { this.level++; this.low = 0; return true; }
    if (this.high > 6 && this.level > 0) { this.level--; this.high = 0; return true; }
    return false;
  }
  apply(base: QualitySettings): QualitySettings {
    const q = { ...base };
    if (this.level >= 1) q.particles *= 0.55;
    if (this.level >= 2) q.reflectionScale *= 0.6;
    if (this.level >= 3) { q.ao = false; q.ssr = false; }
    if (this.level >= 4) q.renderScale *= 0.75;
    return q;
  }
}
