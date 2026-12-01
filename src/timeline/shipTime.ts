// Non-linear, monotone, smooth map between presentation (timeline) seconds T and
// real 1912 ship time S (seconds since 23:40:00 on 14 April).

const KNOTS: [number, number][] = [
  // [S, T]
  [0, 0], // 23:40
  [3900, 30], // 00:45
  [8400, 105], // 02:00
  [9300, 150], // 02:15
  [9420, 168], // 02:17
  [9480, 183], // 02:18
  [9540, 205], // 02:19
  [9600, 225], // 02:20
  [10200, 240], // 02:30
];
export const TIMELINE_LENGTH = 240;
const n = KNOTS.length;
// Fritsch–Carlson monotone cubic for S(T)
const Ts = KNOTS.map((k) => k[1]);
const Ss = KNOTS.map((k) => k[0]);
const m: number[] = new Array(n).fill(0);
{
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((Ss[i + 1] - Ss[i]) / (Ts[i + 1] - Ts[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * (Ts[i + 1] - Ts[i]) + (Ts[i] - Ts[i - 1]);
      const w2 = (Ts[i + 1] - Ts[i]) + 2 * (Ts[i] - Ts[i - 1]);
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
}

export function shipSecondsAt(T: number): number {
  if (T <= 0) return Ss[0] + m[0] * T;
  if (T >= Ts[n - 1]) return Ss[n - 1] + m[n - 1] * (T - Ts[n - 1]);
  let i = 0;
  while (i < n - 2 && T > Ts[i + 1]) i++;
  const h = Ts[i + 1] - Ts[i];
  const s = (T - Ts[i]) / h;
  const s2 = s * s, s3 = s2 * s;
  return (
    (2 * s3 - 3 * s2 + 1) * Ss[i] +
    (s3 - 2 * s2 + s) * h * m[i] +
    (-2 * s3 + 3 * s2) * Ss[i + 1] +
    (s3 - s2) * h * m[i + 1]
  );
}

export function timelineAt(S: number): number {
  let lo = -10, hi = TIMELINE_LENGTH + 10;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (shipSecondsAt(mid) < S) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** "02:17:42" or "23:40" -> seconds since 23:40:00. */
export function parseClock(str: string): number {
  const p = str.split(':').map((v) => parseFloat(v));
  let h = p[0] || 0;
  const mi = p[1] || 0;
  const se = p[2] || 0;
  if (h < 12) h += 24;
  return (h - 23) * 3600 + (mi - 40) * 60 + se;
}
export function clockAt(S: number): string {
  let total = Math.floor(S + 23 * 3600 + 40 * 60);
  total = ((total % 86400) + 86400) % 86400;
  const h = Math.floor(total / 3600);
  const mi = Math.floor((total % 3600) / 60);
  const se = total % 60;
  const p = (v: number) => String(v).padStart(2, '0');
  return `${p(h)}:${p(mi)}:${p(se)}`;
}
export const S = parseClock;
export const T_at = (clock: string) => timelineAt(parseClock(clock));
