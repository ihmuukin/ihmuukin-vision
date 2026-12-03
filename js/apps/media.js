import { App } from './base.js';
import { esc, videoID, fmtTime } from '../core.js';
import { ICON } from '../icons.js';
import { clamp } from '../math.js';

const YT_ORIGINS = ['https://www.youtube-nocookie.com', 'https://www.youtube.com'];
const FEATURED = [['aqz-KE-bpKQ', 'Big Buck Bunny · 4K'], ['eRsGyueVLvQ', 'Sintel'], ['R6MlUcmOul8', 'Tears of Steel'], ['WhWc3b3KhnY', 'Spring'], ['_cMxraX_5RE', 'Sprite Fright'], ['UXqq0ZvbOnk', 'Charge'], ['mN0zPOpADL4', 'Agent 327'], ['Y-rmzh0PI3c', 'Cosmos Laundromat'], ['LXb3EKWsInQ', 'Costa Rica · 4K 60fps']];

// Shared transport bar used by YouTube and the cinema player.
function controls(i, extra = '') {
  const pct = i.d ? clamp(i.t / i.d * 100, 0, 100) : 0, playing = i.playing;
  return `<button class="ib" data-action="browse" aria-label="Жагсаалт">${ICON.back}</button>
    <button class="ib" data-action="seek:-10" aria-label="10 сек буцаах">${ICON.rew}</button>
    <button class="ib big" data-action="toggle" aria-label="${playing ? 'Түр зогсоох' : 'Тоглуулах'}">${playing ? ICON.pause : ICON.play}</button>
    <button class="ib" data-action="seek:10" aria-label="10 сек урагшлах">${ICON.ffw}</button>
    <div class="scrub" data-drag="seek" aria-label="Явц"><div class="track"><div class="fill" style="width:${pct}%"></div><div class="knob" style="left:${pct}%"></div></div></div>
    <span class="time">${fmtTime(i.t)} / ${fmtTime(i.d)}</span>
    <button class="ib" data-action="vol:-15" aria-label="Дуу багасгах">${ICON.minus}</button><button class="ib" data-action="mute" aria-label="Дуу">${i.muted ? ICON.mute : ICON.volume}</button><button class="ib" data-action="vol:15" aria-label="Дуу нэмэх">${ICON.plus}</button>${extra}
    <button class="ib ${i.theater ? 'on' : ''}" data-action="theater" aria-label="Театр горим">${ICON.expand}</button>`;
}
function localRect(el, root) { let x = 0, y = 0, n = el; while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; }
const fraction = (hit, el) => { const r = localRect(el, el.closest('[data-panel]')); return clamp((hit.u - r.x) / r.w, 0, 1); };

function theater(app, on) {
  const p = app.panel; if (!p) return;
  if (on && !app.base) app.base = { scale: p.scale, dist: p.dist };
  if (on) { p.scale = app.base.scale * 1.5; p.dist = Math.max(app.base.dist, 2.4); } else if (app.base) { p.scale = app.base.scale; p.dist = app.base.dist; app.base = null; }
  app.info.theater = on; app.os.setDim(on ? .78 : 0);
}

export class YouTubeApp extends App {
  constructor(os) {
    super(os, 'youtube'); this.w = 1180; this.h = 760; this.mode = 'browse'; this.slots = []; this.frames = []; this.ready = []; this.vid = null; this.results = null;
    this.info = { t: 0, d: 0, playing: false, muted: false, vol: 100, theater: false }; this.right = { t: 0, state: -1 };
    try { this.history = JSON.parse(localStorage.getItem('ihm.yt.history') || '[]'); } catch { this.history = []; }
  }
  fieldLabel() { return 'YouTube холбоос, ID эсвэл хайх үг'; }
  layout() {
    return `<div class="yt-browse"><div class="yt-top"><span class="yt-logo">${ICON.youtube}<b>YouTube</b></span><div class="yt-search" data-region="search"></div><button class="pill" data-action="search">${ICON.search}<span>Хайх</span></button></div>
      <div class="yt-list" data-scroll="list"><div data-region="list"></div></div></div>
      <div class="yt-watch"><div class="yt-player"><div class="yt-slot"></div><div class="yt-title" data-region="title"></div></div><div class="ctlbar" data-region="controls"></div></div>`;
  }
  mountLive(eye, el) { this.slots[eye] = el.querySelector('.yt-slot'); this.syncFrames(); }
  decorate(el) { el.querySelector('.body').classList.toggle('watching', this.mode === 'watch'); }
  onVR() { this.syncFrames(); }
  embed(eye) {
    const hands = this.os.hands.enabled || this.os.vr;
    return `https://www.youtube-nocookie.com/embed/${this.vid}?enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&fs=0&disablekb=1&controls=${hands ? 0 : 1}${eye ? '&mute=1' : ''}&origin=${encodeURIComponent(location.origin)}`;
  }
  syncFrames() {
    this.slots.forEach((slot, eye) => {
      if (!slot) return;
      const want = this.mode === 'watch' && this.vid && (eye === 0 || this.os.twoEyes);
      let f = this.frames[eye];
      if (!want) { if (f) { f.remove(); this.frames[eye] = null; this.ready[eye] = false; } return; }
      if (!f) {
        f = document.createElement('iframe'); f.title = 'YouTube тоглуулагч' + (eye ? ' (баруун нүд)' : '');
        // Sandboxed without popups/top-navigation: the player can never open the YouTube app or a new tab.
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
        f.allow = 'autoplay; encrypted-media; picture-in-picture'; f.referrerPolicy = 'strict-origin-when-cross-origin';
        f.addEventListener('load', () => { this.ready[eye] = false; this.listen(eye); });
        slot.append(f); this.frames[eye] = f;
      }
      const src = this.embed(eye);
      if (f.dataset.id !== this.vid) { f.dataset.id = this.vid; f.src = src; }
    });
  }
  listen(eye, n = 0) {
    const f = this.frames[eye]; if (!f || this.ready[eye] || n > 12) return;
    f.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'ihm' + eye, channel: 'widget' }), '*');
    setTimeout(() => this.listen(eye, n + 1), 400);
  }
  cmd(func, args = [], eyes = [0, 1]) {
    for (const e of eyes) this.frames[e]?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 'ihm' + e, channel: 'widget' }), '*');
  }
  onMessage(e) {
    if (!YT_ORIGINS.includes(e.origin)) return false;
    const eye = this.frames.findIndex(f => f && f.contentWindow === e.source); if (eye < 0) return false;
    let d = e.data; try { if (typeof d === 'string') d = JSON.parse(d); } catch { return true; }
    if (!d) return true;
    this.ready[eye] = true;
    if (d.event === 'onError') { if (eye === 0) this.os.toast('Энэ видеог цонхонд тоглуулахыг эзэмшигч нь хориглосон байна. Өөр видео сонгоно уу.'); return true; }
    const info = d.info || {}, state = d.event === 'onStateChange' ? d.info : info.playerState;
    if (eye === 0) {
      if (info.currentTime != null) this.info.t = info.currentTime;
      if (info.duration) this.info.d = info.duration;
      if (state != null && typeof state === 'number') this.info.playing = state === 1 || state === 3;
      if (info.muted != null) this.info.muted = info.muted;
      if (info.volume != null) this.info.vol = info.volume;
      if (info.videoData?.title) this.vtitle = info.videoData.title;
      if (performance.now() - (this.lastPaint || 0) > 240) { this.lastPaint = performance.now(); this.invalidate(); }
    } else { if (info.currentTime != null) this.right.t = info.currentTime; if (typeof state === 'number') this.right.state = state; }
    return true;
  }
  frame(now) {
    // Keep the right-eye copy (muted) in step with the left-eye player.
    if (!this.os.twoEyes || this.mode !== 'watch' || !this.frames[1] || now - (this.lastSync || 0) < 1000) return;
    this.lastSync = now;
    if (this.info.playing && this.right.state !== 1) this.cmd('playVideo', [], [1]);
    if (!this.info.playing && this.right.state === 1) this.cmd('pauseVideo', [], [1]);
    if (Math.abs(this.right.t - this.info.t) > .35) this.cmd('seekTo', [this.info.t + .15, true], [1]);
  }
  play(id, title) {
    this.vid = id; this.mode = 'watch'; this.vtitle = title || FEATURED.find(f => f[0] === id)?.[1] || this.results?.find(r => r.id === id)?.t || 'YouTube';
    this.info.t = 0; this.info.d = 0; this.info.playing = false; this.scroll.list = 0;
    this.history = [{ id, t: this.vtitle }, ...this.history.filter(h => h.id !== id)].slice(0, 12);
    try { localStorage.setItem('ihm.yt.history', JSON.stringify(this.history)); } catch { }
    this.frames.forEach(f => { if (f) f.dataset.id = ''; });
    this.syncFrames(); this.invalidate();
  }
  card(id, t) { return `<button class="yt-card" data-action="play:${esc(id)}"><span class="yt-thumb"><img src="https://i.ytimg.com/vi/${esc(id)}/mqdefault.jpg" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer"><i>${ICON.play}</i></span><b>${esc(t)}</b></button>`; }
  regions() {
    const sec = (h, items) => items.length ? `<h3 class="yt-h">${h}</h3><div class="yt-grid">${items.map(([id, t]) => this.card(id, t)).join('')}</div>` : '';
    return {
      search: this.field('q', 'Холбоос буулгах, ID эсвэл хайх'),
      list: (this.results ? sec('Хайлтын үр дүн', this.results.map(r => [r.id, r.t])) : '') + sec('Сүүлд үзсэн', this.history.map(h => [h.id, h.t])) + sec('Санал болгох', FEATURED),
      title: `<b>${esc(this.vtitle || '')}</b>`,
      controls: controls(this.info),
    };
  }
  submit(field, v) { this.search(v); }
  async search(v) {
    v = (v ?? this.fields.q ?? '').trim(); if (!v) { this.os.keyboard.open(this, 'q'); return; }
    const id = videoID(v); if (id) { this.play(id); return; }
    const key = this.os.settings.ytKey;
    if (!key) { this.os.toast('Хайлт хийхэд Тохиргоо → YouTube API түлхүүр хэрэгтэй. Эсвэл видеоны холбоосыг буулгана уу.'); return; }
    try {
      const r = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=12&q=${encodeURIComponent(v)}&key=${encodeURIComponent(key)}`);
      const j = await r.json(); if (!r.ok) throw Error(j.error?.message || r.status);
      this.results = j.items.map(x => ({ id: x.id.videoId, t: x.snippet.title.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') })); this.scroll.list = 0; this.invalidate();
    } catch (e) { this.os.toast('YouTube хайлт амжилтгүй: ' + e.message); }
  }
  onAction(a) {
    const i = this.info;
    if (a.startsWith('play:')) this.play(a.slice(5));
    else if (a === 'search') this.search();
    else if (a === 'browse') { this.mode = 'browse'; this.cmd('pauseVideo'); if (i.theater) theater(this, false); this.syncFrames(); }
    else if (a === 'toggle') { this.cmd(i.playing ? 'pauseVideo' : 'playVideo'); i.playing = !i.playing; }
    else if (a.startsWith('seek:')) { i.t = clamp(i.t + Number(a.slice(5)), 0, i.d || 1e9); this.cmd('seekTo', [i.t, true]); }
    else if (a.startsWith('vol:')) { i.vol = clamp(i.vol + Number(a.slice(4)), 0, 100); this.cmd('setVolume', [i.vol], [0]); if (i.muted) { this.cmd('unMute', [], [0]); i.muted = false; } this.os.toast('Дуу ' + i.vol + '%'); }
    else if (a === 'mute') { this.cmd(i.muted ? 'unMute' : 'mute', [], [0]); i.muted = !i.muted; }
    else if (a === 'theater') theater(this, !i.theater);
    this.invalidate();
  }
  onDrag(name, hit, phase, el) {
    if (name !== 'seek' || !hit || !this.info.d) return;
    this.info.t = fraction(hit, el) * this.info.d; this.invalidate();
    if (phase === 'end' || performance.now() - (this.lastSeek || 0) > 300) { this.lastSeek = performance.now(); this.cmd('seekTo', [this.info.t, phase === 'end']); }
  }
  onClose() { this.frames.forEach(f => f?.remove()); this.frames = []; if (this.info.theater) theater(this, false); this.mode = 'browse'; }
}

const SAMPLES = [
  { t: 'Sintel · трейлер', u: 'https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4', by: 'Blender Foundation · CC BY 3.0' },
  { t: 'Цэцэг', u: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', by: 'MDN · CC0' },
];

// Cinema: one decoded <video>, drawn into each eye's canvas, so both eyes stay frame-locked
// and side-by-side / over-under 3D files show a different half to each eye.
export class CinemaApp extends App {
  constructor(os) {
    super(os, 'cinema'); this.w = 1240; this.h = 780; this.mode = 'browse'; this.canvases = []; this.s3d = 'off';
    this.info = { t: 0, d: 0, playing: false, muted: false, vol: 100, theater: false };
    const v = this.video = document.createElement('video'); v.playsInline = true; v.preload = 'metadata'; v.className = 'media-sink'; document.body.append(v);
    for (const ev of ['play', 'pause', 'timeupdate', 'durationchange', 'volumechange', 'ended']) v.addEventListener(ev, () => {
      Object.assign(this.info, { t: v.currentTime, d: v.duration || 0, playing: !v.paused && !v.ended, muted: v.muted, vol: Math.round(v.volume * 100) });
      if (performance.now() - (this.lastPaint || 0) > 240 || ev !== 'timeupdate') { this.lastPaint = performance.now(); this.invalidate(); }
    });
    v.addEventListener('error', () => { if (v.src) this.os.toast('Видео нээгдсэнгүй (формат эсвэл сүлжээ).'); });
    document.getElementById('file-video')?.addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) { if (this.blob) URL.revokeObjectURL(this.blob); this.blob = URL.createObjectURL(f); this.load(this.blob, f.name, /sbs|3d|half-?sbs|lr/i.test(f.name) ? 'sbs' : /tab|ou|top.?bottom/i.test(f.name) ? 'tb' : 'off'); } });
  }
  layout() {
    return `<div class="cin-browse" data-scroll="list"><div data-region="list"></div></div>
      <div class="cin-watch"><div class="cin-screen"><canvas class="cin-canvas" width="1280" height="720"></canvas><div class="yt-title" data-region="title"></div></div><div class="ctlbar" data-region="controls"></div></div>`;
  }
  mountLive(eye, el) { this.canvases[eye] = el.querySelector('.cin-canvas'); }
  decorate(el) { el.querySelector('.body').classList.toggle('watching', this.mode === 'watch'); }
  load(src, title, s3d = 'off') {
    this.mode = 'watch'; this.vtitle = title; this.s3d = s3d; this.video.src = src; this.video.play().catch(() => this.os.toast('Тоглуулахын тулд ▶ товчийг дарна уу.')); this.invalidate();
  }
  regions() {
    const mode = { off: '2D', sbs: '3D · SBS', tb: '3D · TB' }[this.s3d];
    return {
      list: `<h2 class="app-h">Кино театр</h2><p class="app-sub">Өөрийн видеог том дэлгэцэн дээр үзээрэй. Side-by-side (SBS) эсвэл Top-bottom 3D видео нүд тус бүрт тусдаа харагдана.</p>
        <div class="cin-actions"><button class="pill big" data-action="pick">${ICON.folder}<span>Утаснаас видео сонгох</span></button></div>
        <h3 class="yt-h">Жишээ видео</h3><div class="cin-samples">${SAMPLES.map((s, i) => `<button class="cin-card" data-action="sample:${i}"><span class="cin-thumb">${ICON.play}</span><b>${esc(s.t)}</b><small>${esc(s.by)}</small></button>`).join('')}</div>`,
      title: `<b>${esc(this.vtitle || '')}</b><span class="badge">${mode}</span>`,
      controls: controls(this.info, `<button class="ib wide" data-action="3d" aria-label="3D горим">${ICON.sbs}<small>${mode}</small></button>`),
    };
  }
  frame() {
    const v = this.video; if (this.mode !== 'watch' || v.readyState < 2) return;
    if (v.currentTime === this.lastT && !this.forceDraw) return; this.lastT = v.currentTime; this.forceDraw = false;
    const W = v.videoWidth, H = v.videoHeight;
    this.canvases.forEach((c, eye) => {
      if (!c || (eye && !this.os.twoEyes)) return;
      let sx = 0, sy = 0, sw = W, sh = H;
      if (this.s3d === 'sbs') { sw = W / 2; sx = eye ? W / 2 : 0; } else if (this.s3d === 'tb') { sh = H / 2; sy = eye ? H / 2 : 0; }
      const ow = this.s3d === 'sbs' ? sw * 2 : sw, oh = this.s3d === 'tb' ? sh * 2 : sh; // half-SBS stretches back to full aspect
      const cw = Math.min(1600, Math.round(ow)), ch = Math.round(cw * oh / ow);
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
      c.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, cw, ch);
    });
  }
  onVR() { this.forceDraw = true; }
  onAction(a, d, ctx) {
    const v = this.video;
    if (a === 'pick') this.os.pickFile('file-video', ctx?.pointer);
    else if (a.startsWith('sample:')) { const s = SAMPLES[Number(a.slice(7))]; this.load(s.u, s.t); }
    else if (a === 'browse') { v.pause(); this.mode = 'browse'; if (this.info.theater) theater(this, false); }
    else if (a === 'toggle') v.paused ? v.play().catch(() => { }) : v.pause();
    else if (a.startsWith('seek:')) v.currentTime = clamp(v.currentTime + Number(a.slice(5)), 0, v.duration || 0);
    else if (a.startsWith('vol:')) { v.volume = clamp(v.volume + Number(a.slice(4)) / 100, 0, 1); v.muted = false; this.os.toast('Дуу ' + Math.round(v.volume * 100) + '%'); }
    else if (a === 'mute') v.muted = !v.muted;
    else if (a === 'theater') theater(this, !this.info.theater);
    else if (a === '3d') { this.s3d = { off: 'sbs', sbs: 'tb', tb: 'off' }[this.s3d]; this.forceDraw = true; }
    this.invalidate();
  }
  onDrag(name, hit, phase, el) { if (name === 'seek' && hit && this.video.duration) { this.video.currentTime = fraction(hit, el) * this.video.duration; this.forceDraw = true; } }
  onClose() { this.video.pause(); this.mode = 'browse'; if (this.info.theater) theater(this, false); }
}
