// Minimal frosted-glass UI: title, ship-time clock, scrubber with event markers, playback,
// camera modes, atmosphere panel, FPS counter and the credit.
import { MARKERS } from '../timeline/keys';
import { TIMELINE_LENGTH, clockAt, shipSecondsAt, timelineAt } from '../timeline/shipTime';
import type { CamMode } from '../camera/cameraRig';

export interface UIHandlers {
  setTime(T: number): void;
  togglePlay(): void;
  setSpeed(s: number): void;
  setCam(m: CamMode): void;
  setSea(v: number): void;
  setFog(v: number): void;
  setStars(v: number): void;
  setAurora(on: boolean): void;
  setExposure(v: number): void;
  setQuality(q: string): void;
  setMute(m: boolean): void;
  restart(): void;
  userGesture(): void;
}

export class UI {
  readonly root: HTMLElement;
  private clock!: HTMLElement;
  private fill!: HTMLElement;
  private knob!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private speedBtns: HTMLButtonElement[] = [];
  private camBtns = new Map<CamMode, HTMLButtonElement>();
  private fpsEl!: HTMLElement;
  private qualitySel!: HTMLSelectElement;
  private muteBtn!: HTMLButtonElement;
  private hint!: HTMLElement;
  constructor(h: UIHandlers, credit: string) {
    const r = document.createElement('div');
    r.className = 'ui';
    this.root = r;
    r.innerHTML = `
      <div class="title glass">✦ NIGHT OF APRIL 15</div>
      <div class="clock glass"><span class="c">23:40:00</span><small>SHIP TIME</small></div>
      <div class="hint glass">SPACE play · ←/→ seek · 1–4 cameras · F fps</div>
      <div class="fps glass"></div>
      <div class="panel glass">
        <h4 class="collapse">ATMOSPHERE ▾</h4>
        <div class="body">
          <div class="row"><label>Sea state</label><input data-k="sea" type="range" min="0" max="1" step="0.01" value="0"></div>
          <div class="row"><label>Fog</label><input data-k="fog" type="range" min="0" max="1" step="0.01" value="0.35"></div>
          <div class="row"><label>Stars</label><input data-k="stars" type="range" min="0" max="2" step="0.01" value="1"></div>
          <div class="row"><label>Exposure</label><input data-k="exposure" type="range" min="0.3" max="3" step="0.01" value="1"></div>
          <div class="row"><label>Northern lights</label><button data-k="aurora">Off</button></div>
          <div class="row"><label>Quality</label><select data-k="quality"><option>low</option><option>medium</option><option selected>high</option><option>ultra</option></select></div>
          <div class="row"><label>Sound</label><button data-k="mute">On</button></div>
          <div class="row"><button data-k="restart" style="width:100%">Iceberg strike ↺</button></div>
        </div>
      </div>
      <div class="cams glass">
        <button data-cam="cinematic">1 · Cinematic</button>
        <button data-cam="orbit">2 · Orbit</button>
        <button data-cam="free">3 · Free flight</button>
        <button data-cam="lifeboat">4 · Lifeboat 6</button>
      </div>
      <div class="bar glass">
        <div class="controls">
          <button data-k="play">❚❚</button>
          <button data-sp="1" class="on">1×</button><button data-sp="4">4×</button><button data-sp="16">16×</button>
          <span class="sp"></span>
        </div>
        <div class="track"><div class="rail"></div><div class="fill"></div><div class="knob"></div></div>
      </div>
      <div class="credit">${credit}</div>`;
    document.body.appendChild(r);
    this.clock = r.querySelector('.clock .c')!;
    this.fill = r.querySelector('.track .fill')!;
    this.knob = r.querySelector('.track .knob')!;
    this.playBtn = r.querySelector('[data-k=play]')!;
    this.fpsEl = r.querySelector('.fps')!;
    this.qualitySel = r.querySelector('[data-k=quality]')!;
    this.muteBtn = r.querySelector('[data-k=mute]')!;
    this.hint = r.querySelector('.hint')!;
    const track = r.querySelector('.track') as HTMLElement;
    for (const m of MARKERS) {
      const d = document.createElement('div');
      d.className = 'mk';
      d.style.left = `${(timelineAt(m.S) / TIMELINE_LENGTH) * 100}%`;
      d.innerHTML = `<span>${m.name}</span>`;
      d.title = `${m.name} — ${clockAt(m.S)}`;
      track.appendChild(d);
    }
    const seek = (e: PointerEvent) => {
      const b = track.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
      h.setTime(f * TIMELINE_LENGTH);
    };
    let drag = false;
    track.addEventListener('pointerdown', (e) => { drag = true; track.setPointerCapture(e.pointerId); seek(e); });
    track.addEventListener('pointermove', (e) => { if (drag) seek(e); });
    track.addEventListener('pointerup', () => { drag = false; });
    this.playBtn.addEventListener('click', () => h.togglePlay());
    r.querySelectorAll<HTMLButtonElement>('[data-sp]').forEach((b) => {
      this.speedBtns.push(b);
      b.addEventListener('click', () => { h.setSpeed(+b.dataset.sp!); this.speedBtns.forEach((q) => q.classList.toggle('on', q === b)); });
    });
    r.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((b) => {
      this.camBtns.set(b.dataset.cam as CamMode, b);
      b.addEventListener('click', () => h.setCam(b.dataset.cam as CamMode));
    });
    const inp = (k: string) => r.querySelector(`[data-k=${k}]`) as HTMLInputElement;
    inp('sea').addEventListener('input', (e) => h.setSea(+(e.target as HTMLInputElement).value));
    inp('fog').addEventListener('input', (e) => h.setFog(+(e.target as HTMLInputElement).value));
    inp('stars').addEventListener('input', (e) => h.setStars(+(e.target as HTMLInputElement).value));
    inp('exposure').addEventListener('input', (e) => h.setExposure(+(e.target as HTMLInputElement).value));
    const au = r.querySelector('[data-k=aurora]') as HTMLButtonElement;
    au.addEventListener('click', () => { const on = au.textContent === 'Off'; au.textContent = on ? 'On' : 'Off'; au.classList.toggle('on', on); h.setAurora(on); });
    this.qualitySel.addEventListener('change', () => h.setQuality(this.qualitySel.value));
    this.muteBtn.addEventListener('click', () => { const muted = this.muteBtn.textContent === 'On'; this.muteBtn.textContent = muted ? 'Off' : 'On'; h.setMute(muted); });
    (r.querySelector('[data-k=restart]') as HTMLButtonElement).addEventListener('click', () => h.restart());
    (r.querySelector('.panel .collapse') as HTMLElement).addEventListener('click', () => r.querySelector('.panel')!.classList.toggle('collapsed'));
    window.addEventListener('pointerdown', () => h.userGesture(), { once: false });
    window.addEventListener('keydown', (e) => {
      h.userGesture();
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); h.togglePlay(); }
      if (e.code === 'ArrowRight') h.setTime(this.lastT + 5);
      if (e.code === 'ArrowLeft') h.setTime(this.lastT - 5);
      if (e.code === 'Digit1') h.setCam('cinematic');
      if (e.code === 'Digit2') h.setCam('orbit');
      if (e.code === 'Digit3') h.setCam('free');
      if (e.code === 'Digit4') h.setCam('lifeboat');
      if (e.code === 'KeyF') this.fpsEl.classList.toggle('show');
    });
    setTimeout(() => { this.hint.style.opacity = '0'; }, 9000);
  }
  private lastT = 0;
  show(): void { this.root.classList.add('visible'); }
  setQuality(q: string): void { this.qualitySel.value = q; }
  update(T: number, playing: boolean, cam: CamMode): void {
    this.lastT = T;
    this.clock.textContent = clockAt(shipSecondsAt(T));
    const f = Math.min(1, Math.max(0, T / TIMELINE_LENGTH)) * 100;
    this.fill.style.width = `${f}%`;
    this.knob.style.left = `${f}%`;
    this.playBtn.textContent = playing ? '❚❚' : '▶';
    for (const [m, b] of this.camBtns) b.classList.toggle('on', m === cam);
  }
  fps(text: string): void { this.fpsEl.textContent = text; }
}
