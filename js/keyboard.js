import { DEG, clamp } from './math.js';
import { esc } from './core.js';
import { ICON } from './icons.js';

const LAYOUTS = {
  en: [['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'], ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'], ['shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'back']],
  mn: [['ф', 'ц', 'у', 'ж', 'э', 'н', 'г', 'ш', 'ү', 'з', 'к', 'ъ'], ['й', 'ы', 'б', 'ө', 'а', 'х', 'р', 'о', 'л', 'д', 'п', 'е'], ['shift', 'я', 'ч', 'ё', 'с', 'м', 'и', 'т', 'ь', 'в', 'ю', 'щ', 'back']],
  sym: [['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'], ['@', '#', '₮', '_', '&', '-', '+', '(', ')', '/'], ['shift', '*', '"', "'", ':', ';', '!', '?', ',', 'back']],
};

// Typing into a text field inside a web page (Android app): edits become key presses / pastes in the page.
class WebField {
  constructor(os, panel) { this.os = os; this.panel = panel; this.text = ''; }
  getField() { return this.text; }
  setField(f, v) {
    const n = window.IhmuukinNative, old = this.text, len = s => Array.from(s).length;
    if (v.startsWith(old)) { const add = v.slice(old.length); if (add) n?.typeText(add); }
    else { const keep = old.startsWith(v) ? len(v) : 0; for (let i = len(old) - keep; i > 0; i--) n?.key('back'); if (!old.startsWith(v) && v) n?.typeText(v); }
    this.text = v;
  }
  submit() { window.IhmuukinNative?.key('enter'); }
  fieldLabel() { return 'Вэб хуудас руу бичиж байна'; }
  invalidate() { this.os.keyboard.dirty = true; }
}

// A floating glass keyboard that appears under whatever window has a focused text field.
export class Keyboard {
  constructor(os) { this.os = os; this.target = null; this.layout = 'en'; this.shift = false; this.caps = false; this.w = 1120; this.h = 470; this.dirty = true; this.scroll = {}; this.minScale = .0005; this.maxScale = .0013; }
  isFocused(app, field) { return this.target?.app === app && this.target.field === field; }
  get value() { return this.target ? this.target.app.getField(this.target.field) : ''; }
  open(app, field) {
    if (!app.panel) return;
    const prev = this.target?.app; this.target = { app, field }; prev?.invalidate(); app.invalidate(); this.dirty = true;
    const sp = this.os.space; let p = sp.panels.get('keyboard');
    // Float in front of the lower part of the window, closer to you, so it stays inside the view.
    const host = app.panel, halfH = Math.atan(host.h * host.scale / 2 / host.dist), head = this.os.head.pitch;
    const pitch = clamp(host.pitch - halfH * .8 - 2 * DEG, head - 14 * DEG, head + 4 * DEG), dist = clamp(host.dist * .72, .75, 1.5);
    if (!p) p = sp.add({ id: 'keyboard', kind: 'keyboard', app: this, w: this.w, h: this.h, chrome: 64, scale: .00078, layer: 2, yaw: host.yaw, pitch, dist, tilt: 8 * DEG });
    else if (!this.placedBy || this.placedBy !== host) Object.assign(p, { yaw: host.yaw, pitch, dist });
    this.placedBy = host; sp.focus(p);
  }
  // A text field inside a web page was pinched (reported by the Android app): type into it from here.
  openWeb(panel) { if (!panel) return; this.open(new WebField(this.os, panel), 'web'); this.os.toast('Хуудасны талбар руу энэ товчлуураар бичнэ үү'); }
  close() {
    const app = this.target?.app; this.target = null; this.placedBy = null; app?.invalidate();
    this.os.space.remove(this.os.space.panels.get('keyboard')); if (this.os.voice.active?.mode === 'dictate') this.os.voice.stop();
  }
  invalidate() { this.dirty = true; }
  getField() { return ''; }
  press(key) {
    const t = this.target; if (!t) return;
    const app = t.app; let v = app.getField(t.field) || '';
    if (key === 'shift') { if (this.shift && !this.caps) this.caps = true; else { this.caps = false; this.shift = !this.shift; } }
    else if (key === 'lang') { this.layout = this.layout === 'en' ? 'mn' : 'en'; this.shift = this.caps = false; }
    else if (key === 'sym') this.layout = this.layout === 'sym' ? (this.lastText || 'en') : (this.lastText = this.layout, 'sym');
    else if (key === 'back') { app.setField(t.field, Array.from(v).slice(0, -1).join('')); }
    else if (key === 'clear') app.setField(t.field, '');
    else if (key === 'enter') { app.submit?.(t.field, v); if (!app.keepKeyboard?.(t.field)) this.close(); }
    else if (key === 'hide') this.close();
    else if (key === 'mic') this.os.voice.listen('dictate', text => { if (!this.target) return; const a = this.target.app, f = this.target.field, cur = a.getField(f) || ''; a.setField(f, cur + (cur && !/\s$/.test(cur) ? ' ' : '') + text); a.invalidate(); this.dirty = true; });
    else if (key === 'paste') navigator.clipboard?.readText?.().then(s => { if (this.target) { app.setField(t.field, (app.getField(t.field) || '') + s.trim()); this.dirty = true; } }).catch(() => this.os.toast('Хуулсан текстийг уншиж чадсангүй.'));
    else {
      const ch = key === 'space' ? ' ' : (this.shift || this.caps) ? key.toLocaleUpperCase('mn') : key;
      app.setField(t.field, v + ch);
      if (this.shift && !this.caps) this.shift = false;
    }
    if (key !== 'mic') this.os.feedback.key();
    this.dirty = true; app.invalidate();
  }
  // Physical keyboard support while a virtual field is focused (desktop testing, Bluetooth keyboards).
  physical(e) {
    if (!this.target) return false;
    if (e.key === 'Escape') { this.close(); return true; }
    if (e.key === 'Backspace') { this.press('back'); return true; }
    if (e.key === 'Enter') { this.press('enter'); return true; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { const app = this.target.app; app.setField(this.target.field, (app.getField(this.target.field) || '') + e.key); app.invalidate(); this.dirty = true; return true; }
    return false;
  }
  shell() {
    return `<div class="glass kb"><div class="kb-preview" data-region="preview"></div><div class="kb-keys" data-region="keys"></div></div>
      <div class="chrome"><div class="grab" data-action="win.move" aria-label="Move keyboard"></div></div>`;
  }
  regions() {
    const t = this.target, v = t ? t.app.getField(t.field) || '' : '', label = t ? (t.app.fieldLabel?.(t.field) || '') : '';
    const up = this.shift || this.caps, L = LAYOUTS[this.layout];
    const key = (k, cls = '') => {
      const special = { shift: [ICON.shift, 'Shift'], back: [ICON.backspace, 'Арилгах'] }[k];
      return `<button class="key ${cls} ${special ? 'fn' : ''} ${k === 'shift' && up ? 'on' : ''} ${k === 'shift' && this.caps ? 'caps' : ''}" data-key="${esc(k)}" aria-label="${esc(special?.[1] || k)}">${special ? special[0] : esc(up ? k.toLocaleUpperCase('mn') : k)}</button>`;
    };
    const rows = L.map((r, i) => `<div class="kb-row r${i}">${r.map(k => key(k, k === 'shift' || k === 'back' ? 'wide' : '')).join('')}</div>`).join('');
    const bottom = `<div class="kb-row r3">
      <button class="key fn wide" data-key="sym">${this.layout === 'sym' ? 'ABC' : '123'}</button>
      <button class="key fn" data-key="lang" aria-label="Хэл солих">${ICON.globe}<small>${this.layout === 'mn' ? 'МН' : 'EN'}</small></button>
      <button class="key fn ${this.os.voice.listening ? 'on' : ''}" data-key="mic" aria-label="Дуугаар бичих">${ICON.mic}</button>
      <button class="key space" data-key="space">${this.layout === 'mn' ? 'зай' : 'space'}</button>
      <button class="key fn" data-key="${this.layout === 'sym' ? '.' : '.'}">.</button>
      <button class="key fn enter" data-key="enter" aria-label="Оруулах">${ICON.enter}</button></div>`;
    return {
      preview: `<span class="kb-label">${esc(label)}</span><span class="kb-text">${v ? esc(v) : '<em>…</em>'}<i class="caret"></i></span><button class="kb-mini" data-key="paste">Буулгах</button><button class="kb-mini" data-key="clear">Цэвэрлэх</button><button class="kb-mini hide" data-key="hide" aria-label="Товчлуур хаах">${ICON.chevronDown}</button>`,
      keys: rows + bottom,
    };
  }
}
