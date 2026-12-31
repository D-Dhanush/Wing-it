import { Component, ElementRef, ViewChild, AfterViewInit, HostListener } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

type Img = 'bird' | 'pillar' | 'background';
type Snd = 'pass' | 'gameover';
interface Clip { buf: AudioBuffer; start: number; end: number; }

function db(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open('wing-it', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('s');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function put(key: string, val: unknown) {
  (await db()).transaction('s', 'readwrite').objectStore('s').put(val, key);
}
async function get(key: string): Promise<any> {
  const d = await db();
  return new Promise(ok => { const r = d.transaction('s').objectStore('s').get(key); r.onsuccess = () => ok(r.result); });
}

/** Turns a photo into a pixel-art sprite. cut = erase the plain backdrop, starting at the corners. */
async function gamify(file: Blob, w: number, h: number, cut: boolean) {
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high';
  const s = Math.max(w / bmp.width, h / bmp.height);
  g.drawImage(bmp, (w - bmp.width * s) / 2, (h - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
  const data = g.getImageData(0, 0, w, h), p = data.data;
  if (cut) {
    const seen = new Uint8Array(w * h);
    for (const corner of [0, w - 1, w * (h - 1), w * h - 1]) {
      const ref = [p[corner * 4], p[corner * 4 + 1], p[corner * 4 + 2]], stack = [corner];
      while (stack.length) {
        const i = stack.pop()!;
        if (seen[i] || Math.hypot(p[i*4] - ref[0], p[i*4+1] - ref[1], p[i*4+2] - ref[2]) > 48) continue;
        seen[i] = 1; p[i*4+3] = 0;
        if (i % w) stack.push(i - 1);
        if (i % w < w - 1) stack.push(i + 1);
        if (i >= w) stack.push(i - w);
        if (i < w * (h - 1)) stack.push(i + w);
      }
    }
  }
  g.putImageData(data, 0, 0);
  return c;
}

interface Score { name: string; score: number; }
function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
}
function save(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } }
function fromLink(): Score | null {
  try {
    const v = JSON.parse(decodeURIComponent(location.hash.split('#beat=')[1]));
    return { name: String(v.name).slice(0, 12), score: Number(v.score) || 0 };
  } catch { return null; }
}

@Component({
  selector: 'app-root', standalone: true,
  template: `
  <main>
    <canvas #game width="720" height="1200" (pointerdown)="flap()"></canvas>
    <aside>
      <h1>Wing It</h1>
      <p>Click the game or press Space to flap.</p>
      <label>Your name <input maxlength="12" [value]="name" (input)="setName($event)"></label>
      <p>Best on this device: <b>{{ best.name }} {{ best.score }}</b></p>
      @if (challenge) { <p>Challenge: beat {{ challenge.name }}'s {{ challenge.score }}</p> }
      <button (click)="share(); blur($event)">Copy challenge link</button> <span>{{ note }}</span>
      <h2>Pictures</h2>
      <label><input type="checkbox" checked #cut> Remove plain backdrop from the next flyer or pillar</label>
      @for (i of images; track i) {
        <label class="pick">{{ i === 'bird' ? 'Flyer' : i === 'pillar' ? 'Pillar' : 'Background' }} <input type="file" accept="image/*" (change)="image(i, $event, cut.checked)"></label>
      }
      <h2>Sounds</h2>
      @for (s of sounds; track s) {
        <fieldset><legend>{{ s === 'pass' ? 'Passing a pillar (up to 1 s)' : 'Game over' }}</legend>
          <input type="file" accept="audio/*" (change)="audio(s, $event)">
          @if (clips[s]; as c) {
            <label>From {{ c.start.toFixed(1) }} s <input type="range" min="0" [max]="c.buf.duration" step="0.1" [value]="c.start" (input)="trim(s, 'start', $event)"></label>
            <label>To {{ c.end.toFixed(1) }} s <input type="range" min="0" [max]="c.buf.duration" step="0.1" [value]="c.end" (input)="trim(s, 'end', $event)"></label>
          }
          <button (click)="play(s); blur($event)">Play</button>
        </fieldset>
      }
      <button (click)="clear()">Restore defaults</button>
      <p role="alert">{{ error }}</p>
    </aside>
  </main>`,
  styles: [`
    :host { display: block; min-height: 100vh; background: #15122b; color: #f4f1ff; font-family: 'Segoe UI', system-ui, sans-serif; }
    main { display: flex; flex-wrap: wrap; gap: 24px; justify-content: center; align-items: flex-start; padding: 16px; }
    canvas { width: min(100vw - 40px, (100vh - 40px) * .6); height: auto; border-radius: 16px; border: 4px solid #ffc53d; touch-action: none; cursor: pointer; }
    aside { width: min(360px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; padding-right: 4px; }
    h1 { margin: 0; font-size: 2.4rem; color: #ffc53d; } h2 { font-size: 1.2rem; margin: 20px 0 8px; }
    label { display: block; margin: 8px 0; }
    .pick, fieldset { background: #262147; border: 0; border-radius: 12px; padding: 12px; }
    fieldset { margin: 0 0 12px; } legend { float: left; width: 100%; font-weight: 700; margin-bottom: 8px; }
    fieldset input[type=file] { clear: both; }
    input[type=file] { display: block; width: 100%; margin-top: 8px; color: #c9c3e8; }
    input[type=file]::file-selector-button, button { font: 600 .95rem 'Segoe UI', sans-serif; background: #ffc53d; color: #15122b; border: 0; border-radius: 999px; padding: 9px 18px; margin-right: 10px; cursor: pointer; }
    input[type=file]::file-selector-button:hover, button:hover { background: #ffdb85; }
    :focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
    input[type=range] { width: 100%; accent-color: #ffc53d; } input[type=checkbox] { accent-color: #ffc53d; }`]
})
class App implements AfterViewInit {
  @ViewChild('game') ref!: ElementRef<HTMLCanvasElement>;
  images: Img[] = ['bird', 'pillar', 'background'];
  sounds: Snd[] = ['pass', 'gameover'];
  sprites: Partial<Record<Img, HTMLCanvasElement>> = {};
  clips: Partial<Record<Snd, Clip>> = {};
  error = ''; note = '';
  name = read('wing-name', 'Player');
  best: Score = read('wing-best', { name: '-', score: 0 });
  challenge: Score | null = fromLink();
  setName(e: Event) { this.name = (e.target as HTMLInputElement).value.trim() || 'Player'; save('wing-name', this.name); }
  share() {
    const link = 'https://d-dhanush.github.io/Wing-it/#beat=' + encodeURIComponent(JSON.stringify(this.best));
    navigator.clipboard.writeText(link).then(() => this.note = 'Copied', () => this.note = link);
  }
  private ac = new AudioContext();
  private state: 'ready' | 'play' | 'over' = 'ready';
  private y = 300; private v = 0; private score = 0; private overAt = 0;
  private pipes: { x: number; gap: number; half: number; done: boolean }[] = [];
  private sizes = { bird: [144, 144], pillar: [192, 1440], background: [720, 1200] };

  async ngAfterViewInit() {
    let last = performance.now(), acc = 0;
    const loop = (t: number) => {
      acc += Math.min(t - last, 100); last = t;
      while (acc >= 1000 / 60) { this.step(); acc -= 1000 / 60; }
      this.draw(); requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    for (const i of this.images) {
      const x = await get(i);
      if (x) this.sprites[i] = await gamify(x.file, this.sizes[i][0], this.sizes[i][1], x.cut);
    }
    for (const s of this.sounds) {
      const x = await get(s);
      if (x) this.clips[s] = { buf: await this.ac.decodeAudioData(await x.file.arrayBuffer()), start: x.start, end: x.end };
    }
  }

  async image(key: Img, e: Event, cut: boolean) {
    const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return;
    const c = key !== 'background' && cut;
    try {
      this.sprites[key] = await gamify(file, this.sizes[key][0], this.sizes[key][1], c);
      await put(key, { file, cut: c }); this.error = '';
    } catch { this.error = 'That picture could not be read. Try a PNG or JPG.'; }
  }
  async audio(key: Snd, e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return;
    try {
      const buf = await this.ac.decodeAudioData(await file.arrayBuffer());
      this.clips[key] = { buf, start: 0, end: Math.min(buf.duration, key === 'pass' ? 0.5 : 5) };
      await put(key, { file, start: 0, end: this.clips[key]!.end }); this.error = '';
    } catch { this.error = 'That sound could not be read. Try an MP3 or WAV.'; }
  }
  async trim(key: Snd, side: 'start' | 'end', e: Event) {
    const c = this.clips[key]!; c[side] = +(e.target as HTMLInputElement).value;
    if (c.end <= c.start) side === 'start' ? c.end = Math.min(c.start + 0.1, c.buf.duration) : c.start = Math.max(c.end - 0.1, 0);
    const x = await get(key); await put(key, { ...x, start: c.start, end: c.end });
  }
  private playing?: AudioScheduledSourceNode;
  play(key: Snd) {
    this.ac.resume(); if (key === 'gameover') this.playing?.stop();
    const c = this.clips[key], at = this.ac.currentTime;
    if (c) {
      const src = this.ac.createBufferSource(); src.buffer = c.buf; src.connect(this.ac.destination); if (key === 'gameover') this.playing = src;
      const len = Math.max(c.end - c.start, 0.1); src.start(at, c.start, key === 'pass' ? Math.min(len, 1) : len); return;
    }
    const o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(key === 'pass' ? 660 : 440, at);
    o.frequency.exponentialRampToValueAtTime(key === 'pass' ? 990 : 110, at + (key === 'pass' ? 0.15 : 0.4));
    g.gain.setValueAtTime(0.15, at); g.gain.exponentialRampToValueAtTime(0.001, at + (key === 'pass' ? 0.15 : 0.4));
    o.connect(g).connect(this.ac.destination); if (key === 'gameover') this.playing = o; o.start(at); o.stop(at + (key === 'pass' ? 0.15 : 0.4));
  }
  async clear() { (await db()).transaction('s', 'readwrite').objectStore('s').clear(); this.sprites = {}; this.clips = {}; }
  blur(e: Event) { (e.target as HTMLElement).blur(); }

  @HostListener('window:keydown.space', ['$event']) key(e: Event) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) return;
    e.preventDefault(); this.flap();
  }
  flap() {
    (document.activeElement as HTMLElement | null)?.blur();
    this.ac.resume();
    if (this.state === 'over') {
      if (performance.now() - this.overAt < 600) return;
      this.playing?.stop(); this.state = 'ready'; this.y = 300; this.pipes = []; this.score = 0; return;
    }
    this.state = 'play'; this.v = -5.8;
  }
  private step() {
    if (this.state !== 'play') return;
    this.v += 0.28; this.y += this.v;
    const last = this.pipes[this.pipes.length - 1];
    const level = Math.min(this.score / 25, 1); // 0 = easy, 1 = hardest (from 25 points)
    if (!last || last.x < 90 + 60 * level) {
      const near = (last?.gap ?? 300) + (Math.random() - 0.5) * (160 + 140 * level);
      this.pipes.push({ x: 360, gap: Math.max(160, Math.min(440, near)), half: 115 - 35 * level, done: false });
    }
    let hit = this.y > 582 || this.y < 0;
    for (const p of this.pipes) {
      p.x -= 1.8 + level;
      if (p.x < 98 && p.x + 64 > 62 && (this.y - 14 < p.gap - p.half || this.y + 14 > p.gap + p.half)) hit = true;
      if (!p.done && p.x + 64 < 62) { p.done = true; this.score++; this.play('pass'); }
    }
    this.pipes = this.pipes.filter(p => p.x > -64);
    if (hit) {
      this.state = 'over'; this.overAt = performance.now();
      if (this.score > this.best.score) { this.best = { name: this.name, score: this.score }; save('wing-best', this.best); } this.play('gameover');
    }
  }
  private draw() {
    const g = this.ref.nativeElement.getContext('2d')!, s = this.sprites;
    g.setTransform(2, 0, 0, 2, 0, 0); g.imageSmoothingQuality = 'high';
    g.fillStyle = '#8fd3ff'; g.fillRect(0, 0, 360, 600);
    if (s.background) g.drawImage(s.background, 0, 0, 360, 600);
    for (const p of this.pipes) {
      const top = p.gap - p.half, bottom = p.gap + p.half;
      if (s.pillar) {
        g.save(); g.translate(p.x, top); g.scale(1, -1); g.drawImage(s.pillar, 0, 0, 64, 480); g.restore();
        g.drawImage(s.pillar, p.x, bottom, 64, 480);
      } else { g.fillStyle = '#c2572b'; g.fillRect(p.x, 0, 64, top); g.fillRect(p.x, bottom, 64, 600 - bottom); }
    }
    if (s.bird) g.drawImage(s.bird, 56, this.y - 24, 48, 48);
    else {
      g.fillStyle = '#7b4bb7'; g.beginPath(); g.arc(80, this.y, 20, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.fillRect(84, this.y - 10, 9, 9); g.fillStyle = '#000'; g.fillRect(89, this.y - 7, 4, 4);
    }
    g.textAlign = 'center'; g.lineJoin = 'round';
    g.font = 'bold 48px Segoe UI, sans-serif'; g.lineWidth = 8; g.strokeStyle = '#000'; g.fillStyle = '#fff';
    g.strokeText(String(this.score), 180, 64); g.fillText(String(this.score), 180, 64);
    if (this.state === 'play') return;
    const over = this.state === 'over';
    g.fillStyle = 'rgba(12, 10, 28, .9)'; g.fillRect(40, 220, 280, 140);
    g.strokeStyle = '#ffc53d'; g.lineWidth = 4; g.strokeRect(40, 220, 280, 140);
    g.fillStyle = '#ffc53d'; g.font = 'bold 34px Segoe UI, sans-serif';
    g.fillText(over ? 'Game over' : 'Ready?', 180, 270);
    g.fillStyle = '#fff'; g.font = '20px Segoe UI, sans-serif';
    if (over) g.fillText('Score: ' + this.score, 180, 306);
    g.fillText(over ? 'Tap to retry' : 'Tap to start', 180, 340);
    g.fillStyle = 'rgba(12, 10, 28, .9)'; g.fillRect(40, 370, 280, 40);
    g.fillStyle = '#ffc53d'; g.fillText('Best: ' + this.best.name + ' ' + this.best.score, 180, 397);
  }
}
bootstrapApplication(App).catch(console.error);
