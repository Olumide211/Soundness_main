// Final checks on render/no-reflection.mp4: stream format, frame count, audio silence after the cut,
// loudness (EBU R128), spectrogram + waveform images, and final stills decoded from the MP4 itself.
//   node tools/verify.mjs  -> prints a summary, writes render/checks.json, render/spectrogram.png, render/waveform.png,
//                             stills/final_<T>.png (decoded from the MP4) and stills/qc_<T>.png (from frames/)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const mp4 = path.join(root, 'render/no-reflection.mp4');
const sh = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 }); return { out: r.stdout, err: r.stderr, code: r.status }; };
const ff = (args) => sh('ffmpeg', ['-hide_banner', '-nostats', ...args]);
const res = {};

const probe = JSON.parse(sh('ffprobe', ['-v', 'error', '-count_frames', '-show_entries',
  'format=duration,size,bit_rate:stream=index,codec_name,profile,width,height,pix_fmt,r_frame_rate,avg_frame_rate,nb_read_frames,nb_frames,duration,sample_rate,channels,channel_layout,bit_rate',
  '-of', 'json', mp4]).out);
res.format = probe.format; res.streams = probe.streams;
const v = probe.streams.find(s => s.codec_name === 'h264'), a = probe.streams.find(s => s.codec_name === 'aac');
// moov atom before mdat (+faststart)
const head = fs.readFileSync(mp4).subarray(0, 1 << 20);
const moov = head.indexOf('moov'), mdat = head.indexOf('mdat');
res.faststart = moov >= 0 && (mdat < 0 || moov < mdat);

const vd = (ss, t) => { const e = ff(['-ss', String(ss), ...(t ? ['-t', String(t)] : []), '-i', mp4, '-map', '0:a', '-af', 'volumedetect', '-f', 'null', '-']).err;
  return { mean: parseFloat(/mean_volume: ([-\d.inf]+)/.exec(e)?.[1]), max: parseFloat(/max_volume: ([-\d.inf]+)/.exec(e)?.[1]) }; };
res.volumeAfterCut = vd(57.05);       // AAC decoder priming may smear a few ms around the cut; measure from 57.05 s
res.volumeWhole = vd(0);
const eb = ff(['-i', mp4, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-']).err;
const sum = eb.slice(eb.lastIndexOf('Summary:'));
res.ebur128 = {
  integrated: parseFloat(/I:\s+([-\d.]+) LUFS/.exec(sum)?.[1]), lra: parseFloat(/LRA:\s+([-\d.]+) LU/.exec(sum)?.[1]),
  truePeak: parseFloat(/Peak:\s+([-\d.]+) dBFS/.exec(sum)?.[1]),
};
// last non-silent video frame vs cut: mean luma just before/after 57.0
const luma = (t) => { const e = ff(['-ss', String(t), '-i', mp4, '-frames:v', '1', '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-']).err; return parseFloat(/YAVG=([\d.]+)/.exec(e)?.[1]); };
res.lumaAt = { 56.9: luma(56.9), 57.1: luma(57.1), 58.2: luma(58.2), 59.5: luma(59.5) };

ff(['-y', '-i', mp4, '-lavfi', 'showspectrumpic=s=1600x600:legend=1:scale=log:color=intensity', path.join(root, 'render/spectrogram.png')]);
ff(['-y', '-i', mp4, '-filter_complex', "aformat=channel_layouts=stereo,showwavespic=s=1600x400:split_channels=1:colors=0xd8c08a|0x8ab0d8", '-frames:v', '1', path.join(root, 'render/waveform.png')]);

const T = [4, 12, 20, 30, 40, 50, 54, 58];
for (const t of T) {
  ff(['-y', '-ss', (t + 0.5 / 30).toFixed(4), '-i', mp4, '-frames:v', '1', path.join(root, `stills/final_${t}.png`)]);
  const f = path.join(root, 'frames', String(Math.round(t * 30)).padStart(5, '0') + '.png');
  if (fs.existsSync(f)) fs.copyFileSync(f, path.join(root, `stills/qc_${t}.png`));
}

const checks = {
  'video h264 1920x1080': v && v.width === 1920 && v.height === 1080,
  'yuv420p': v?.pix_fmt === 'yuv420p',
  '30 fps': v?.r_frame_rate === '30/1',
  '1800 frames': +v?.nb_read_frames === 1800,
  'audio aac 48k stereo': a && +a.sample_rate === 48000 && a.channels === 2,
  'audio ~192 kb/s': a && Math.abs(+a.bit_rate - 192000) < 20000,
  'faststart (moov first)': res.faststart,
  'duration 60.0 s': Math.abs(+probe.format.duration - 60) < 0.05,
  'silence after 57 s (≤ -50 dB)': !(res.volumeAfterCut.max > -50),
  'black after 57 s (title aside)': res.lumaAt[57.1] < 20,
};
res.checks = checks;
fs.writeFileSync(path.join(root, 'render/checks.json'), JSON.stringify(res, null, 1));
for (const [k, ok] of Object.entries(checks)) console.log(ok ? 'PASS' : 'FAIL', k);
console.log('volume after cut', res.volumeAfterCut, 'whole', res.volumeWhole);
console.log('EBU R128', res.ebur128);
console.log('luma', res.lumaAt);
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
