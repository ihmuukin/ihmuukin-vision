import { esc } from './core.js';

// Voice commands and dictation. Uses Android's speech service in the app (window.IhmuukinNative)
// or the browser's SpeechRecognition on the web. Mongolian and English phrases are understood.
const APP_WORDS = [
  ['youtube', ['youtube', 'ютүб', 'ютуб', 'юүтүб', 'ютюб', 'ютүүб', 'you tube']],
  ['browser', ['хөтөч', 'browser', 'интернет', 'internet', 'вэб', 'web', 'гүүгл', 'google', 'хөтч']],
  ['cinema', ['кино', 'cinema', 'movie', 'видео', 'video']],
  ['photos', ['зураг', 'photo', 'photos', 'галерей', 'gallery']],
  ['notes', ['тэмдэглэл', 'note', 'notes']],
  ['clock', ['цаг', 'clock', 'time']],
  ['env', ['орчин', 'environment']],
  ['settings', ['тохиргоо', 'settings', 'setting']],
];
const ENV_WORDS = [['night', ['шөнө', 'шөнийн', 'night', 'одтой']], ['sunset', ['нар жаргах', 'жаргах', 'sunset']], ['cosmos', ['сансар', 'space', 'cosmos']], ['studio', ['студи', 'studio']], ['steppe', ['тал нутаг', 'тал', 'хээр', 'steppe']], ['passthrough', ['камер', 'camera', 'бодит']]];
const has = (t, words) => words.some(w => new RegExp('(^|[\\s,.!?])' + w + '', 'i').test(t));
const SEARCH = /(^|\s)(хай(х|аарай|я|на уу)?|search|find|look up)(\s|$)/i;

export class Voice {
  constructor(os) {
    this.os = os; this.active = null;
    window.__voice = (type, text) => this.event(type, text);
  }
  get native() { try { return !!window.IhmuukinNative?.canListen?.(); } catch { return false; } }
  get available() { return this.native || !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
  get listening() { return !!this.active; }

  /** mode: 'command' runs the phrase; 'dictate' hands the text to onText. */
  listen(mode = 'command', onText) {
    if (this.active) { this.stop(); return; }
    const lang = this.os.settings.voiceLang || 'mn-MN';
    if (!this.available) { this.os.toast('Энэ төхөөрөмж дээр дуу хоолой таних боломжгүй байна.'); return; }
    this.active = { mode, onText, lang, partial: '' };
    this.os.feedback.listen(); this.hud('Сонсож байна…'); this.os.changed();
    if (this.native) { try { window.IhmuukinNative.listen(lang); } catch { this.event('error', 'bridge'); } return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition, r = new SR();
    r.lang = lang; r.interimResults = true; r.maxAlternatives = 1;
    r.onresult = e => { const res = [...e.results], text = res.map(x => x[0].transcript).join(' '); this.event(res.at(-1)?.isFinal ? 'final' : 'partial', text); };
    r.onerror = e => this.event('error', e.error); r.onend = () => this.event('end', '');
    try { r.start(); this.rec = r; } catch { this.event('error', 'start'); }
  }
  stop() { try { window.IhmuukinNative?.stopListening?.(); } catch { } try { this.rec?.stop(); } catch { } this.finish(); }
  finish() { this.active = null; this.rec = null; this.os.changed(); this.os.space.eyes.forEach(e => e.toast.classList.remove('listening')); }

  event(type, text = '') {
    const a = this.active; if (!a) return;
    if (type === 'partial') { a.partial = text; this.hud(text || 'Сонсож байна…'); }
    else if (type === 'final') {
      this.finish(); text = String(text).trim(); if (!text) return;
      if (a.mode === 'dictate') { a.onText?.(text); this.os.toast('“' + text + '”'); }
      else this.command(text);
    } else if (type === 'error') {
      this.finish();
      this.os.toast(text === 'perm' || text === 'not-allowed' ? 'Микрофоны зөвшөөрөл хэрэгтэй.' : /^(7|6|no-speech)$/.test(text) ? 'Юу ч сонсогдсонгүй. Дахин оролдоно уу.' : 'Дуу хоолой танигдсангүй (' + esc(text) + ').');
    } else if (type === 'end' && a.partial && !this.native) { /* web: final arrives before end */ }
    else if (type === 'end' && !a.partial) { setTimeout(() => { if (this.active === a) this.finish(); }, 1500); }
  }
  hud(text) { for (const e of this.os.space.eyes) { e.toast.textContent = '🎙 ' + text; e.toast.classList.add('show', 'listening'); } clearTimeout(this.os.toastTimer); }

  // Returns a short description of what was done (used by tests).
  command(raw) {
    const os = this.os, t = ' ' + raw.toLowerCase().replace(/[“”"'.!?]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    const say = msg => { os.toast(msg); return msg; };
    const app = APP_WORDS.find(([, w]) => has(t, w))?.[0];
    if (SEARCH.test(t)) {
      let q = t.replace(SEARCH, ' ');
      if (app) for (const w of APP_WORDS.find(a => a[0] === app)[1]) q = q.replace(new RegExp(w + '(-?(ээс|оос|өөс|аас|д|т|аар|ээр))?', 'ig'), ' ');
      q = q.replace(/\s(нээж|дээр|дотор|from|on|in)\s/g, ' ').replace(/\s+/g, ' ').trim();
      if (!q) return say('Юу хайхаа хэлнэ үү.');
      if (app === 'youtube' && os.settings.ytKey) { const y = os.openApp('youtube'); y.mode = 'browse'; y.syncFrames(); y.search(q); return say('YouTube: ' + q); }
      os.openApp('browser').navigate(app === 'youtube' ? q + ' youtube' : q); return say('Хайж байна: ' + q);
    }
    if (has(t, ['нүүр', 'home', 'цэс', 'menu'])) { os.openHome(); return say('Нүүр'); }
    if (has(t, ['төвлөрүүл', 'recenter', 'center', 'төвд'])) { os.system('recenter'); return 'recenter'; }
    if (has(t, ['хаа', 'close'])) { const p = [...os.space.panels.values()].filter(p => p.kind === 'window').sort((a, b) => b.focus - a.focus)[0]; if (p) { os.closePanel(p); return say('Хаалаа: ' + p.app.title); } return say('Хаах цонх алга.'); }
    if (has(t, ['тоглуул', 'play', 'үргэлжлүүл'])) { this.media('play'); return say('Тоглуулж байна'); }
    if (has(t, ['зогсоо', 'pause', 'түр зогс'])) { this.media('pause'); return say('Түр зогсоолоо'); }
    const env = ENV_WORDS.find(([, w]) => has(t, w))?.[0];
    if (env && (has(t, ['орчин', 'environment', 'шилж', 'болго', 'switch']) || !app)) { os.setSetting('env', env); return say('Орчин: ' + env); }
    if (has(t, ['vr', 'виар', 'вр'])) { os.setVR(!os.vr); return 'vr'; }
    if (app) { os.openApp(app); return say(os.apps[app].title + ' нээлээ'); }
    if (raw.trim().split(/\s+/).length >= 2) { os.openApp('browser').navigate(raw.trim()); return say('Хайж байна: ' + raw.trim()); }
    return say('Ойлгосонгүй: “' + raw + '”. Жишээ: “YouTube нээ”, “муур хай”.');
  }
  media(cmd) {
    const yt = this.os.apps.youtube, cin = this.os.apps.cinema;
    if (this.os.space.panels.has('youtube') && yt.mode === 'watch') { yt.cmd(cmd === 'play' ? 'playVideo' : 'pauseVideo'); yt.info.playing = cmd === 'play'; yt.invalidate(); }
    else if (this.os.space.panels.has('cinema') && cin.mode === 'watch') { if (cmd === 'play') cin.video.play().catch(() => { }); else cin.video.pause(); }
  }
}
