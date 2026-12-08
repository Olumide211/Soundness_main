// NO REFLECTION — offline audio mix from audio/cues.json (same timeline as the picture).
//   node mix_audio.mjs        -> audio/mix.wav (48 kHz stereo, exactly 60.000 s, silent from 57.0 s)
// ffmpeg filter chain per cue: atrim -> (aloop) -> lowpass -> envelope volume -> afade -> pan -> adelay,
// summed with amix (normalize=0), hard cut at 57.0, then two-pass loudnorm (I=-16, TP=-1.5, LRA=11).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.dirname(new URL(import.meta.url).pathname);
const SR = 48000, DUR = 60.0;
const C = JSON.parse(fs.readFileSync(path.join(root, 'audio/cues.json'), 'utf8'));
const CUT = C.cut ?? 57.0;
const tmp = path.join(root, 'audio/.mix_tmp'); fs.mkdirSync(tmp, { recursive: true });

function run(args, capture = false) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) { console.error(r.stderr.slice(-4000)); throw new Error('ffmpeg failed'); }
  return capture ? r.stderr : '';
}
function probeDur(f) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' });
  return parseFloat(r.stdout);
}
const f6 = (x) => (+x).toFixed(6);

// inputs: one per distinct file, split to as many cues as use it
const files = [...new Set(C.cues.map(c => c.file))];
const uses = Object.fromEntries(files.map(f => [f, C.cues.filter(c => c.file === f).length]));
const durs = Object.fromEntries(files.map(f => [f, probeDur(path.join(root, f))]));
const g = [];
const labels = {};
files.forEach((f, i) => {
  const n = uses[f]; labels[f] = [];
  const base = `[${i}:a]aformat=sample_fmts=fltp:sample_rates=${SR}:channel_layouts=stereo`;
  if (n === 1) { g.push(`${base}[s${i}_0]`); labels[f].push(`s${i}_0`); }
  else { g.push(`${base},asplit=${n}${Array.from({ length: n }, (_, k) => `[s${i}_${k}]`).join('')}`); for (let k = 0; k < n; k++) labels[f].push(`s${i}_${k}`); }
});

// gain envelope (absolute-time dB points) as an ffmpeg expression of local time t
function envExpr(c, start) {
  const pts = (c.env && c.env.length ? c.env : [[start, 0]]).map(([t, v]) => [t - start, v + (c.gainDb || 0)]);
  if (pts.length === 1) return `${Math.pow(10, pts[0][1] / 20).toFixed(6)}`;
  let e = `${pts[pts.length - 1][1]}`;
  for (let i = pts.length - 2; i >= 0; i--) {
    const [ta, va] = pts[i], [tb, vb] = pts[i + 1];
    const seg = tb - ta > 1e-6 ? `${va}+(${vb - va})*(t-${f6(ta)})/${f6(tb - ta)}` : `${vb}`;
    e = `if(lt(t\\,${f6(tb)})\\,${seg}\\,${e})`;
  }
  e = `if(lt(t\\,${f6(pts[0][0])})\\,${pts[0][1]}\\,${e})`;
  return `pow(10\\,(${e})/20)`;
}

const used = {}; const mixIn = [];
C.cues.forEach((c, i) => {
  const L = labels[c.file][(used[c.file] = (used[c.file] ?? -1) + 1)];
  const fdur = durs[c.file];
  const ts = c.trimStart || 0, te = Math.min(c.trimEnd ?? fdur, fdur);
  const end = c.loop ? Math.min(c.end ?? CUT, CUT) : Math.min(c.start + (te - ts), CUT);
  const len = end - c.start; if (len <= 0.001) return;
  const ch = [`atrim=start=${f6(ts)}:end=${f6(te)}`, 'asetpts=PTS-STARTPTS'];
  if (c.loop) { const n = Math.round((te - ts) * SR); ch.push(`aloop=loop=-1:size=${n}`, `atrim=duration=${f6(len)}`, 'asetpts=PTS-STARTPTS'); }
  else ch.push(`atrim=duration=${f6(len)}`);
  if (c.lowpass) ch.push(`lowpass=f=${c.lowpass}:p=2`);
  ch.push(`volume=volume='${envExpr(c, c.start)}':eval=frame`);
  if (c.fadeIn) ch.push(`afade=t=in:st=0:d=${f6(Math.min(c.fadeIn, len))}`);
  if (c.fadeOut) ch.push(`afade=t=out:st=${f6(Math.max(0, len - c.fadeOut))}:d=${f6(Math.min(c.fadeOut, len))}`);
  const p = Math.max(-1, Math.min(1, c.pan || 0));
  const gl = Math.min(1, 1 - p), gr = Math.min(1, 1 + p); // balance law: unity at centre
  if (p !== 0) ch.push(`pan=stereo|c0=${gl.toFixed(4)}*c0|c1=${gr.toFixed(4)}*c1`);
  const ms = Math.max(0, Math.round(c.start * SR)); // delay in samples, exact
  ch.push(`adelay=delays=${ms}S:all=1`);
  g.push(`[${L}]${ch.join(',')}[c${i}]`); mixIn.push(`[c${i}]`);
});
// silent bed guarantees the full 60 s length
g.push(`anullsrc=r=${SR}:cl=stereo,atrim=end_sample=${Math.round(DUR * SR)}[bed]`);
mixIn.push('[bed]');
g.push(`${mixIn.join('')}amix=inputs=${mixIn.length}:normalize=0:duration=longest:dropout_transition=0,` +
  // bus glue: gentle compression + a fast peak limiter so the loudness target is reachable with linear (non-pumping) loudnorm
  `acompressor=threshold=0.035:ratio=2.2:attack=8:release=200:knee=4,alimiter=limit=0.11:attack=1.5:release=90:level=false:asc=1,` +
  `afade=t=out:st=${f6(CUT - 0.006)}:d=0.006,volume=volume=0:enable='gte(t\\,${f6(CUT)})',` +
  `apad=whole_len=${Math.round(DUR * SR)},atrim=end_sample=${Math.round(DUR * SR)}[mix]`);
const graphFile = path.join(tmp, 'graph.txt'); fs.writeFileSync(graphFile, g.join(';\n'));
const inputs = files.flatMap(f => ['-i', path.join(root, f)]);
const raw = path.join(tmp, 'raw.wav');
console.log(`mixing ${C.cues.length} cues from ${files.length} files…`);
run([...inputs, '-filter_complex_script', graphFile, '-map', '[mix]', '-ar', String(SR), '-ac', '2', '-c:a', 'pcm_f32le', raw]);

// loudnorm pass 1 (measure) — on the programme before the cut
const meas = run(['-i', raw, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], true);
const j = JSON.parse(meas.slice(meas.lastIndexOf('{'), meas.lastIndexOf('}') + 1));
console.log('pass 1:', j);
// pass 2 (apply), then re-impose the silent tail and exact length
const out = path.join(root, 'audio/mix.wav');
const ln = `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true:print_format=json`;
const p2 = run(['-i', raw, '-af', `${ln},aresample=${SR},afade=t=out:st=${f6(CUT - 0.006)}:d=0.006,apad=whole_len=${Math.round(DUR * SR)},atrim=end_sample=${Math.round(DUR * SR)}`,
  '-ar', String(SR), '-ac', '2', '-c:a', 'pcm_s24le', out], true);
const j2 = JSON.parse(p2.slice(p2.lastIndexOf('{'), p2.lastIndexOf('}') + 1));
console.log('pass 2:', { output_i: j2.output_i, output_tp: j2.output_tp, output_lra: j2.output_lra, normalization_type: j2.normalization_type });
console.log('wrote audio/mix.wav', probeDur(out).toFixed(6), 's');
