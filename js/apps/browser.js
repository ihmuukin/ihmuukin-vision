import { App } from './base.js';
import { esc, safeURL, videoID } from '../core.js';
import { ICON } from '../icons.js';

// Sites that allow being shown inside another page (checked: no X-Frame-Options / frame-ancestors block).
const FAVORITES = [
  { t: 'Google', u: 'https://www.google.com/webhp?igu=1', c: 'linear-gradient(145deg,#6ea8ff,#3367d6)', g: 'G' },
  { t: 'Википедиа', u: 'https://mn.m.wikipedia.org/wiki/', c: 'linear-gradient(145deg,#f4f6f8,#b9c2cc)', g: 'W', dark: true },
  { t: 'Wikipedia EN', u: 'https://en.m.wikipedia.org/wiki/Main_Page', c: 'linear-gradient(145deg,#ffffff,#cfd6de)', g: 'W', dark: true },
  { t: 'Газрын зураг', u: 'https://www.openstreetmap.org/export/embed.html?bbox=106.80,47.86,107.02,47.96&layer=mapnik', c: 'linear-gradient(145deg,#8fe0a0,#2f9e58)', g: 'M' },
  { t: 'News.mn', u: 'https://news.mn/', c: 'linear-gradient(145deg,#ff8a74,#d23d2a)', g: 'N' },
  { t: 'YouTube', app: 'youtube', c: 'linear-gradient(145deg,#ff6a5c,#d4162b)', g: '▶' },
  { t: 'Example', u: 'https://example.com/', c: 'linear-gradient(145deg,#a8b3c0,#5d6774)', g: 'E' },
];

export class BrowserApp extends App {
  constructor(os) { super(os, 'browser'); this.w = 1120; this.h = 740; this.url = ''; this.hist = []; this.idx = -1; this.slots = []; this.frames = []; this.status = ''; }
  fieldLabel() { return 'Хаяг эсвэл хайх үг'; }
  layout() {
    return `<div class="b-bar"><button class="ib" data-action="back" aria-label="Буцах">${ICON.back}</button><button class="ib" data-action="forward" aria-label="Урагшлах">${ICON.forward}</button><button class="ib" data-action="reload" aria-label="Дахин ачаалах">${ICON.reload}</button>
      <div class="b-addr" data-region="addr"></div><button class="ib" data-action="start" aria-label="Эхлэл хуудас">${ICON.home}</button></div>
      <div class="b-main"><div class="b-start" data-scroll="start"><div data-region="start"></div></div><div class="b-web" data-scroll="web"><div class="b-slot"></div></div></div>
      <div class="b-status" data-region="status"></div>`;
  }
  mountLive(eye, el) { this.slots[eye] = el.querySelector('.b-slot'); this.syncFrames(); }
  decorate(el) { el.querySelector('.body').classList.toggle('is-web', !!this.url); }
  onVR() { this.syncFrames(); }
  syncFrames() {
    this.slots.forEach((slot, eye) => {
      if (!slot) return;
      const want = !!this.url && (eye === 0 || this.os.twoEyes);
      let f = this.frames[eye];
      if (!want) { if (f) { f.remove(); this.frames[eye] = null; } return; }
      if (!f) {
        f = document.createElement('iframe'); f.title = 'Вэб хуудас' + (eye ? ' (баруун нүд)' : '');
        // No popups and no top-level navigation: links can never leave the floating window or launch other apps.
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
        f.referrerPolicy = 'strict-origin-when-cross-origin'; f.allow = 'autoplay; encrypted-media; clipboard-write';
        f.addEventListener('load', () => { if (eye === 0) { this.status = 'Хуудас хоосон харагдвал тухайн сайт цонхонд харуулахыг хориглосон байна.'; this.invalidate(); } });
        slot.append(f); this.frames[eye] = f;
      }
      if (f.dataset.src !== this.url) { f.dataset.src = this.url; f.src = this.url; this.scroll.web = 0; }
    });
  }
  navigate(value, push = true) {
    const id = /youtu\.?be/.test(value) ? videoID(value) : null;
    if (id) { this.os.openApp('youtube')?.play(id); return; }
    let url; try { url = safeURL(value); } catch { this.os.toast('Хаяг эсвэл хайх үг оруулна уу.'); return; }
    if (push) { this.hist = this.hist.slice(0, this.idx + 1); this.hist.push(url); this.idx = this.hist.length - 1; }
    this.url = url; this.status = 'Ачаалж байна…'; this.syncFrames(); this.invalidate(); this.os.saveSession();
  }
  pretty(u) { try { const x = new URL(u); if (x.searchParams.get('q')) return x.searchParams.get('q'); return x.hostname.replace(/^www\./, '') + (x.pathname.length > 1 ? x.pathname : ''); } catch { return u; } }
  regions() {
    return {
      addr: this.field('url', 'Хайх эсвэл хаяг бичих', this.url ? this.pretty(this.url) : ''),
      start: `<div class="b-hero"><h2>Хаашаа очих вэ?</h2>${this.field('q', 'Google-ээс хайх')}</div>
        <div class="b-favs">${FAVORITES.map((f, i) => `<button class="fav" data-action="fav:${i}"><span class="fav-ico" style="background:${f.c};color:${f.dark ? '#222' : '#fff'}">${esc(f.g)}</span><span>${esc(f.t)}</span></button>`).join('')}</div>
        <p class="b-note">Хуудсууд энэ цонх дотроо нээгдэнэ, өөр апп руу шилжихгүй. Чимхээд чирвэл гүйлгэнэ. Зарим сайт (YouTube.com, Facebook) цонхонд харагдахыг хориглодог.</p>`,
      status: this.url ? `<span>${esc(this.status)}</span>` : '',
    };
  }
  onFocus(field) { if (field === 'url') this.fields.url = this.url && !this.url.includes('igu=1') ? this.url : (this.url ? this.pretty(this.url) : ''); if (field === 'q') this.fields.q = ''; }
  submit(field, v) { if (v.trim()) this.navigate(v); }
  onAction(a) {
    if (a === 'back' && this.idx > 0) { this.idx--; this.url = this.hist[this.idx]; this.syncFrames(); }
    else if (a === 'forward' && this.idx < this.hist.length - 1) { this.idx++; this.url = this.hist[this.idx]; this.syncFrames(); }
    else if (a === 'reload') this.frames.forEach(f => { if (f) f.src = this.url; });
    else if (a === 'start') { this.url = ''; this.syncFrames(); }
    else if (a.startsWith('fav:')) { const f = FAVORITES[Number(a.slice(4))]; if (f.app) this.os.openApp(f.app); else this.navigate(f.u); }
    this.invalidate();
  }
  onClose() { this.frames.forEach(f => f?.remove()); this.frames = []; }
}
