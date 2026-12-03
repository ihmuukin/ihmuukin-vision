import { esc, hhmm, mnDate, mnShort } from '../core.js';
import { ICON } from '../icons.js';
import { DEG, wrap } from '../math.js';
import { ENVIRONMENTS } from '../environment.js';

export const APP_META = {
  browser: { title: 'Хөтөч', grad: 'linear-gradient(145deg,#5fb6ff,#2463eb)' },
  youtube: { title: 'YouTube', grad: 'linear-gradient(145deg,#ff6a5c,#d4162b)' },
  cinema: { title: 'Кино', grad: 'linear-gradient(145deg,#454c5c,#151821)' },
  photos: { title: 'Зураг', grad: 'linear-gradient(145deg,#ffd36e,#ff7a59 55%,#b65cff)' },
  notes: { title: 'Тэмдэглэл', grad: 'linear-gradient(145deg,#ffe58a,#f5b72f)' },
  clock: { title: 'Цаг', grad: 'linear-gradient(145deg,#3a3f48,#0d0f13)' },
  env: { title: 'Орчин', grad: 'linear-gradient(145deg,#7f7cff,#2d2a7a 60%,#0c0b26)' },
  settings: { title: 'Тохиргоо', grad: 'linear-gradient(145deg,#b9c0c9,#6b7380)' },
};

export class App {
  constructor(os, id) { this.os = os; this.id = id; this.fields = {}; this.scroll = {}; this.dirty = true; this.panel = null; this.w = 960; this.h = 640; }
  get title() { return APP_META[this.id]?.title || this.id; }
  invalidate() { this.dirty = true; }
  getField(n) { return this.fields[n] || ''; }
  setField(n, v) { this.fields[n] = v; this.invalidate(); }
  fieldLabel() { return this.title; }
  field(name, placeholder, display) {
    const focused = this.os.keyboard.isFocused(this, name), v = focused ? this.getField(name) : (display ?? this.getField(name));
    return `<div class="field ${focused ? 'focused' : ''}" data-action="focus" data-field="${name}">${ICON.search}<span class="fv">${v ? esc(v) : `<span class="ph">${esc(placeholder)}</span>`}${focused ? '<i class="caret"></i>' : ''}</span></div>`;
  }
  shell(eye, p) {
    // .edge: an invisible grab margin around the glass — pinch any edge or corner to move the window.
    return `<div class="edge" data-action="win.move" aria-label="Зөөх" style="width:${p.w + 128}px;height:${p.h + 128}px"></div><div class="glass" style="width:${p.w}px;height:${p.h}px"><div class="body app-${this.id}">${this.layout(eye)}</div></div>
      <div class="chrome" style="top:${p.h + 14}px"><button class="ctl close" data-action="win.close" aria-label="Хаах">${ICON.close}</button><div class="grab" data-action="win.move" aria-label="Зөөх"></div><span class="ctl spacer"></span></div>
      <div class="resize" data-action="win.resize" aria-label="Хэмжээ өөрчлөх" style="left:${p.w - 46}px;top:${p.h - 46}px"></div>
      <div class="vscroll none" style="left:${p.w + 14}px;top:64px;height:${p.h - 140}px"><button class="vbtn" data-action="win.scroll:-1" aria-label="Дээш гүйлгэх">${ICON.chevronUp}</button><div class="vtrack" data-drag="vscroll" aria-label="Гүйлгэх"><i class="vthumb"></i></div><button class="vbtn" data-action="win.scroll:1" aria-label="Доош гүйлгэх">${ICON.chevronDown}</button></div>`;
  }
  layout() { return '<div data-region="main"></div>'; }
  regions() { return {}; }
  onAction() { }
  frame() { }
}

const iconHTML = id => `<span class="app-ico" style="background:${APP_META[id].grad}">${ICON[id]}</span>`;

// visionOS-style Home View: floating app icons, no window.
export class HomeApp extends App {
  constructor(os) { super(os, 'home'); this.w = 1180; this.h = 760; }
  shell() { return '<div class="home-wrap"><div class="home-title" data-region="title"></div><div class="home-grid" data-region="grid"></div><div class="home-row" data-region="row"></div></div>'; }
  regions() {
    const os = this.os, s = os.settings, t = new Date();
    return {
      title: `<span>${hhmm(t)}</span><small>${mnDate(t)}</small>`,
      grid: Object.keys(APP_META).map((id, i) => `<button class="app-icon" style="--i:${i}" data-action="open:${id}" aria-label="${APP_META[id].title}">${iconHTML(id)}<span class="lbl">${APP_META[id].title}</span></button>`).join(''),
      row: [
        ['sys:env', s.env === 'passthrough' ? ICON.camera : ICON.env, s.env === 'passthrough' ? 'Камер' : ENVIRONMENTS[s.env].name, s.env !== 'passthrough'],
        ['sys:hands', ICON.hand, os.hands.enabled ? 'Гар · асаалттай' : 'Гар · унтраалттай', os.hands.enabled],
        ['sys:vr', ICON.vr, os.vr ? 'VR · асаалттай' : 'VR горим', os.vr],
        ['sys:voice', ICON.mic, os.voice.listening ? 'Сонсож байна…' : 'Дуу хоолой', os.voice.listening],
        ['sys:recenter', ICON.recenter, 'Төвлөрүүлэх', false],
      ].map(([a, i, l, on]) => `<button class="chip ${on ? 'on' : ''}" data-action="${a}">${i}<span>${l}</span></button>`).join(''),
    };
  }
  frame(now) { if (now - (this.t || 0) > 15000) { this.t = now; this.invalidate(); } }
}

// Small tag-along ornament that stays just below your view and follows your heading.
export class DockApp extends App {
  constructor(os) { super(os, 'dock'); this.w = 790; this.h = 112; }
  shell() { return '<div class="glass dock-glass" data-region="dock"></div>'; }
  follow(p) {
    const head = this.os.head, d = wrap(head.yaw - p.yaw);
    if (Math.abs(d) > 16 * DEG || this.chase) { this.chase = Math.abs(d) > 2 * DEG; p.yaw += d * .08; }
    p.pitch = this.os.vr ? -31 * DEG : -16.5 * DEG;
  }
  regions() {
    const os = this.os, t = hhmm();
    const b = (a, i, l, on) => `<button class="dk ${on ? 'on' : ''}" data-action="${a}" aria-label="${l}">${i}</button>`;
    return {
      dock: b('sys:home', ICON.home, 'Нүүр', !!os.space.panels.get('home')) + b('sys:env', os.settings.env === 'passthrough' ? ICON.camera : ICON.env, 'Орчин', os.settings.env !== 'passthrough') +
        b('sys:hands', ICON.hand, 'Гар таних', os.hands.enabled) + b('sys:voice', ICON.mic, 'Дуу хоолой', os.voice.listening) + b('sys:recenter', ICON.recenter, 'Төвлөрүүлэх') + b('sys:vr', os.vr ? ICON.exit : ICON.vr, os.vr ? 'VR-ээс гарах' : 'VR горим', os.vr) +
        `<span class="dk-time">${t}<small>${esc(os.hands.enabled ? os.hands.status + (os.input.mode() === 'gaze' ? ' · харж чимхэх' : '') : os.head.status)}</small></span>`,
    };
  }
  frame(now) { if (now - (this.t || 0) > 2000) { this.t = now; this.invalidate(); } }
}

export class ClockApp extends App {
  constructor(os) { super(os, 'clock'); this.w = 820; this.h = 440; }
  regions() {
    const now = new Date(), zones = [['Улаанбаатар', 'Asia/Ulaanbaatar'], ['Токио', 'Asia/Tokyo'], ['Лондон', 'Europe/London'], ['Нью-Йорк', 'America/New_York']];
    const fmt = tz => hhmm(now, tz);
    return {
      main: `<div class="clk"><div class="clk-time">${hhmm(now)}<span>${String(now.getSeconds()).padStart(2, '0')}</span></div>
        <div class="clk-date">${mnDate(now, true)}</div>
        <div class="clk-zones">${zones.map(([n, tz]) => `<div><small>${n}</small><b>${fmt(tz)}</b></div>`).join('')}</div></div>`,
    };
  }
  frame(now) { if (now - (this.t || 0) > 1000) { this.t = now; this.invalidate(); } }
}

export class EnvApp extends App {
  constructor(os) { super(os, 'env'); this.w = 1080; this.h = 560; }
  regions() {
    const cur = this.os.settings.env;
    return {
      main: `<h2 class="app-h">Орчин</h2><p class="app-sub">Камерын бодит орчин эсвэл бүрэн иммерсив орон зай. Гар тань орчин дээр бодитоор харагдана.</p>
      <div class="env-grid">${Object.entries(ENVIRONMENTS).map(([id, e]) => `<button class="env-card ${cur === id ? 'on' : ''}" data-action="env:${id}"><span class="sw" style="background:${e.swatch}"></span><b>${e.name}</b><small>${e.note}</small></button>`).join('')}</div>`,
    };
  }
  onAction(a) { if (a.startsWith('env:')) this.os.setSetting('env', a.slice(4)); }
}

const ROWS = [
  ['Харагдац'],
  ['VR горим (Cardboard)', 'vr', 'toggle'],
  ['VR зураглал', 'vrRender', 'choice', [['mirror', 'Хурдан · хоёр нүдэнд ижил'], ['dual', '3D гүнтэй · хоёр зураг']]],
  ['Орчин', 'env', 'choice', Object.entries(ENVIRONMENTS).map(([k, v]) => [k, v.name])],
  ['Нүд хоорондын зай (IPD)', 'ipd', 'step', 1, 54, 74, v => v + ' мм'],
  ['3D гүний хүч', 'depth', 'step', .25, 0, 1.5, v => Math.round(v * 100) + '%'],
  ['Линзийн төвлөрөл', 'lensShift', 'step', 4, -80, 80, v => (v > 0 ? '+' : '') + v + ' px'],
  ['Камерын өнцөг (FOV)', 'camFov', 'step', 2, 46, 96, v => v + '°'],
  ['Камерын томруулалт', 'zoom', 'step', .1, 1, 1.8, v => v.toFixed(1) + '×'],
  ['Цонхны зай', 'winDist', 'step', .1, 1.1, 3.2, v => v.toFixed(1) + ' м'],
  ['Камерын чанар', 'camRes', 'choice', [['fhd', '1080p · тод'], ['hd', '720p · хөнгөн']]],
  ['Шилэн бүдэгрүүлэлт (утсанд удаан)', 'glass', 'toggle'],
  ['Гар таних'],
  ['Гар таних', 'hands', 'toggle'],
  ['Гар таних GPU-ээр (хурдан)', 'handGPU', 'toggle'],
  ['Заагч', 'pointer', 'choice', [['auto', 'Чимхсэн газар'], ['gaze', 'Харж чимхэх']]],
  ['Чимхэлтийн мэдрэмж', 'pinch', 'choice', [['low', 'Бага'], ['normal', 'Дунд'], ['high', 'Их']]],
  ['Бодит гарыг цонхны өмнө (камер горимд)', 'occlusion', 'toggle'],
  ['Гарын араг яс', 'skeleton', 'toggle'],
  ['Харцаар удаан харж сонгох', 'dwell', 'toggle'],
  ['Таних давтамж', 'handHz', 'choice', [[15, '15'], [24, '24'], [30, '30']]],
  ['Систем'],
  ['Дуу ба чичиргээ', 'sound', 'toggle'],
  ['Дуу хоолойн хэл', 'voiceLang', 'choice', [['mn-MN', 'Монгол'], ['en-US', 'English']]],
  ['YouTube API түлхүүр', 'ytKey', 'field'],
  ['Хөгжүүлэгчийн мэдээлэл', 'debug', 'toggle'],
];

export class SettingsApp extends App {
  constructor(os) { super(os, 'settings'); this.w = 1000; this.h = 760; }
  fieldLabel() { return 'YouTube Data API түлхүүр'; }
  getField(n) { return this.os.settings[n] || ''; }
  setField(n, v) { this.os.settings[n] = v.trim(); this.os.save(); this.invalidate(); }
  keepKeyboard() { return false; }
  layout() { return '<div class="set-head"><h2 class="app-h">Тохиргоо</h2><button class="pill" data-action="sys:recenter">' + ICON.recenter + '<span>Төвлөрүүлэх</span></button><button class="pill" data-action="sys:arrange">' + ICON.home + '<span>Цонх цэгцлэх</span></button></div><div class="set-list" data-scroll="list"><div data-region="list"></div></div>'; }
  regions() {
    const os = this.os, s = os.settings;
    const val = k => k === 'vr' ? os.vr : k === 'hands' ? os.hands.enabled : k === 'glass' ? s.glass : s[k];
    return {
      list: ROWS.filter(r => r[1] !== 'vrRender' || window.IhmuukinNative?.stereo).map(([label, key, type, a, b, c, fmt]) => {
        if (!key) return `<div class="set-sec">${label}</div>`;
        let ctl = '';
        if (type === 'toggle') ctl = `<button class="tog ${val(key) ? 'on' : ''}" data-action="tog:${key}" aria-label="${label}"><i></i></button>`;
        else if (type === 'step') ctl = `<button class="ib" data-action="step:${key}:-1" aria-label="Бууруулах">${ICON.minus}</button><span class="sv">${fmt(s[key])}</span><button class="ib" data-action="step:${key}:1" aria-label="Нэмэх">${ICON.plus}</button>`;
        else if (type === 'choice') ctl = `<div class="seg">${a.map(([v, l]) => `<button class="${String(s[key]) === String(v) ? 'on' : ''}" data-action="set:${key}:${v}">${l}</button>`).join('')}</div>`;
        else if (type === 'field') ctl = this.field(key, 'Заавал биш · хайлтад хэрэгтэй', s[key] ? '••••' + s[key].slice(-4) : '');
        return `<div class="set-row"><span>${label}</span><div class="set-ctl">${ctl}</div></div>`;
      }).join('') + `<p class="set-foot">IHMUUKIN Vision · гар таних нь энэ төхөөрөмж дээр ажиллана, камерын зураг хаашаа ч илгээгдэхгүй.<br>Камер: ${esc(os.camera.label)} · ${esc(os.head.status)} · Гар: ${esc(os.hands.status)}${os.hands.delegate ? ' · ' + os.hands.delegate + ' ' + Math.round(os.hands.inferMs) + ' мс · ' + Math.round(os.hands.fps) + ' Hz' : ''}</p>`,
    };
  }
  onAction(a) {
    const os = this.os, [cmd, key, v] = a.split(':');
    if (cmd === 'tog') {
      if (key === 'vr') os.setVR(!os.vr); else if (key === 'hands') os.system('hands'); else os.setSetting(key, !os.settings[key]);
    } else if (cmd === 'set') os.setSetting(key, key === 'handHz' ? Number(v) : v);
    else if (cmd === 'step') {
      const row = ROWS.find(r => r[1] === key); const [, , , step, min, max] = row;
      os.setSetting(key, Math.round(Math.min(max, Math.max(min, os.settings[key] + Number(v) * step)) * 100) / 100);
    }
  }
}

export class NotesApp extends App {
  constructor(os) {
    super(os, 'notes'); this.w = 1000; this.h = 640;
    try { this.notes = JSON.parse(localStorage.getItem('ihm.notes') || 'null'); } catch { }
    if (!Array.isArray(this.notes) || !this.notes.length) this.notes = [{ id: 1, text: 'Сайн байна уу!\nIHMUUKIN Vision-д тавтай морил. Энд бичихийн тулд текст дээр чимхээрэй — товчлуур гарч ирнэ.', t: Date.now() }];
    this.sel = 0;
  }
  save() { try { localStorage.setItem('ihm.notes', JSON.stringify(this.notes)); } catch { } }
  fieldLabel() { return 'Тэмдэглэл'; }
  getField() { return this.notes[this.sel]?.text || ''; }
  setField(n, v) { const note = this.notes[this.sel]; if (!note) return; note.text = v; note.t = Date.now(); this.save(); this.invalidate(); }
  submit() { this.setField('note', this.getField() + '\n'); }
  keepKeyboard() { return true; }
  layout() { return `<div class="nt-side"><div class="nt-head"><h2 class="app-h">Тэмдэглэл</h2><button class="ib" data-action="new" aria-label="Шинэ тэмдэглэл">${ICON.plus}</button></div><div class="nt-list" data-scroll="list"><div data-region="list"></div></div></div><div class="nt-main" data-region="main"></div>`; }
  regions() {
    const n = this.notes[this.sel], focused = this.os.keyboard.isFocused(this, 'note');
    const title = t => esc((t || 'Шинэ тэмдэглэл').split('\n')[0].slice(0, 40) || 'Шинэ тэмдэглэл');
    return {
      list: this.notes.map((x, i) => `<button class="nt-item ${i === this.sel ? 'on' : ''}" data-action="sel:${i}"><b>${title(x.text)}</b><small>${mnShort(new Date(x.t))} · ${esc((x.text.split('\n')[1] || '').slice(0, 30))}</small></button>`).join(''),
      main: n ? `<div class="nt-meta"><small>${mnDate(new Date(n.t))} · ${hhmm(new Date(n.t))}</small><button class="ib" data-action="del" aria-label="Устгах">${ICON.trash}</button></div>
        <div class="nt-edit ${focused ? 'focused' : ''}" data-action="focus" data-field="note">${esc(n.text)}${focused ? '<i class="caret"></i>' : ''}${!n.text && !focused ? '<span class="ph">Энд бичнэ үү…</span>' : ''}</div>` : '<p class="app-sub">Тэмдэглэл алга.</p>',
    };
  }
  onAction(a) {
    if (a === 'new') { this.notes.unshift({ id: Date.now(), text: '', t: Date.now() }); this.sel = 0; this.save(); this.invalidate(); this.os.keyboard.open(this, 'note'); }
    else if (a.startsWith('sel:')) { this.sel = Number(a.slice(4)); this.invalidate(); if (this.os.keyboard.target?.app === this) this.os.keyboard.invalidate(); }
    else if (a === 'del') { this.notes.splice(this.sel, 1); if (!this.notes.length) this.notes.push({ id: Date.now(), text: '', t: Date.now() }); this.sel = 0; this.save(); this.invalidate(); if (this.os.keyboard.target?.app === this) this.os.keyboard.close(); }
  }
}

export class PhotosApp extends App {
  constructor(os) {
    super(os, 'photos'); this.w = 1080; this.h = 700; this.view = -1;
    this.items = [['media/Blue-hour.png', 'Цэнхэр цаг'], ['media/Copper-dunes.png', 'Зэс манхан'], ['media/Northern-light.png', 'Хойд туяа']].map(([src, t]) => ({ src, t }));
    document.getElementById('file-photos')?.addEventListener('change', e => {
      for (const f of e.target.files) if (f.type.startsWith('image/')) this.items.unshift({ src: URL.createObjectURL(f), t: f.name, local: true });
      e.target.value = ''; this.view = -1; this.invalidate();
    });
  }
  layout() { return `<div class="ph-head"><h2 class="app-h" data-region="head"></h2><button class="pill" data-action="add">${ICON.folder}<span>Зураг нэмэх</span></button></div><div class="ph-grid" data-scroll="grid"><div data-region="grid"></div></div><div class="ph-view" data-region="view"></div>`; }
  decorate(el) { el.querySelector('.body').classList.toggle('viewing', this.view >= 0); }
  regions() {
    const it = this.items[this.view];
    return {
      head: `Зураг <small>${this.items.length}</small>`,
      grid: this.items.map((x, i) => `<button class="ph-cell" data-action="view:${i}" aria-label="${esc(x.t)}"><img src="${esc(x.src)}" alt="" loading="lazy" draggable="false"></button>`).join(''),
      view: it ? `<img src="${esc(it.src)}" alt="${esc(it.t)}" draggable="false"><div class="ph-bar"><button class="ib" data-action="grid" aria-label="Буцах">${ICON.back}</button><span>${esc(it.t)} · ${this.view + 1}/${this.items.length}</span><button class="ib" data-action="prev" aria-label="Өмнөх">${ICON.back}</button><button class="ib" data-action="next" aria-label="Дараах">${ICON.forward}</button></div>` : '',
    };
  }
  onAction(a, d, ctx) {
    const n = this.items.length;
    if (a === 'add') this.os.pickFile('file-photos', ctx?.pointer);
    else if (a.startsWith('view:')) this.view = Number(a.slice(5));
    else if (a === 'grid') this.view = -1;
    else if (a === 'prev') this.view = (this.view - 1 + n) % n;
    else if (a === 'next') this.view = (this.view + 1) % n;
    this.invalidate();
  }
}
