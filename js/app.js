import { COLOURS, FAMILIES, FAMILY_DOT, HINTS, SITE, EXPORT_H, dayKey, keyDate, fmt, weekday, clock, timeLeft, msToMidnight, prevDay, colourFor, inkOn, hsl, familyOf, toHex,
  db, uid, captureDate, toSquare, photoURL, dropURL, blobToData, dataToBlob, loadImg, renderExport } from './util.js';
import { markSVG } from './mark.js';

// ---------- state ----------
const S = { settings: {}, cards: {}, photos: {}, swatches: [], today: dayKey(), stack: [], online: navigator.onLine, storage: null, installPrompt: null };
const root = document.getElementById('app');
const isAndroid = /android/i.test(navigator.userAgent);
const isIOS = !isAndroid && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const needsInstall = () => isIOS && !standalone;       // rule: on iPhone, no photos until it is on the Home Screen

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const SIZES = { 'nav-home': 24, 'nav-cards': 24, 'nav-library': 24, 'nav-account': 24, 'nav-camera': 24, close: 24, flip: 24, trash: 24, export: 24, restore: 24, dropper: 21, info: 16 };
const ico = (n, cls = '') => `<i class="ic ${cls}" aria-hidden="true" style="-webkit-mask-image:url(assets/icons/${n}.svg);mask-image:url(assets/icons/${n}.svg);width:${SIZES[n] || 22}px;height:${SIZES[n] || 22}px"></i>`;
const backBtn = (a = 'back') => `<button class="back" data-a="${a}" aria-label="Back"><img src="assets/icons/back.svg" width="44" height="44" alt=""></button>`;
const bar = (title, right = '', a = 'back') => `<header class="bar">${backBtn(a)}<h1>${esc(title)}</h1>${right || '<span></span>'}</header>`;
// App screens show the mark, centred, with the dot in today's colour. Onboarding steps keep the wordmark beside their step tag.
const top = (tag = '') => tag ? `<header class="top"><div class="word">colour hunt</div><div class="step-tag">${tag}</div></header>`
  : `<header class="top logo"><span role="img" aria-label="Colour Hunt">${markSVG(colourFor(S.today).hex, { size: 30 })}</span></header>`;
const btn = (label, a, cls = '', extra = '') => `<button class="btn ${cls}" data-a="${a}" ${extra}>${label}</button>`;
const rowBtn = (icon, title, sub, a, extra = '') => `<button class="row" data-a="${a}" ${extra}><span class="rico">${ico(icon)}</span><span class="rt"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</span>${ico('chevron', 'chev')}</button>`;

const todayCard = () => S.cards[S.today];
const colourOf = (card) => colourFor(card.date);
const filled = (card) => card.slots.filter(Boolean).length;
const nextEmpty = (card) => card.slots.indexOf(null);
const locked = (card) => card.date < S.today;
const saveCard = (c) => db.put('cards', c.date, c);
const saveSettings = () => db.put('kv', 'settings', S.settings);
const pastCards = () => Object.values(S.cards).filter((c) => c.date < S.today && filled(c) > 0).sort((a, b) => (a.date < b.date ? 1 : -1));

async function ensureToday() {
  if (!S.cards[S.today]) { const size = S.settings.defaultSize || 15; S.cards[S.today] = { date: S.today, size, slots: Array(size).fill(null), tray: [] }; await saveCard(S.cards[S.today]); }
  return S.cards[S.today];
}
async function refreshStorage() {
  let used = Object.values(S.photos).reduce((n, p) => n + (p.blob?.size || 0), 0), quota = 0;
  try { const e = await navigator.storage.estimate(); used = Math.max(used, e.usage || 0); quota = e.quota || 0; } catch { /* estimate unsupported */ }
  S.storage = { used, quota, pct: quota ? used / quota : 0 };
}
const mb = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${Math.round(b / 1048576)} MB`);
const nearlyFull = () => S.storage && S.storage.quota && S.storage.pct > 0.9;

// ---------- router ----------
const V = {};      // views: (params) => html
const AFTER = {};  // optional hooks once a view is in the page
let cleanup = null;
function render() {
  const { v, p } = S.stack[S.stack.length - 1];
  if (cleanup) { cleanup(); cleanup = null; }
  closeSheet(); closePopover(true);
  const day = colourFor(S.today);
  root.style.setProperty('--day', day.hex); root.style.setProperty('--cam-ink', inkOn(day.hex));
  root.innerHTML = V[v](p || {});
  window.scrollTo(0, 0);
  if (AFTER[v]) cleanup = AFTER[v](p || {}) || null;
}
function go(v, p, opts = {}) { if (opts.reset) S.stack = []; if (opts.replace) S.stack.pop(); S.stack.push({ v, p }); render(); }
function back() { if (S.stack.length > 1) S.stack.pop(); else S.stack = [{ v: 'today' }]; render(); }
const cur = () => S.stack[S.stack.length - 1];

// ---------- sheets + toast ----------
function sheet(html) {
  closeSheet(); document.querySelector('.toast')?.remove();
  const el = document.createElement('div'); el.className = 'veil'; el.id = 'veil';
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  el.addEventListener('click', (e) => { if (e.target === el) closeSheet(); });
  document.body.appendChild(el);
  swipeToClose(el, el.firstElementChild);
  el.querySelector('button, [tabindex]')?.focus({ preventScroll: true });
}
function closeSheet() { document.getElementById('veil')?.remove(); }
// Every sheet follows the finger when pulled down; past 30% of its height, or on a quick flick, it closes. Otherwise it springs back.
function swipeToClose(veil, sh) {
  let y0 = null, dy = 0, vel = 0, lastY = 0, lastT = 0, dragging = false;
  const start = (y) => { if (sh.scrollTop > 0) return; y0 = lastY = y; lastT = performance.now(); dy = vel = 0; dragging = false; };
  const move = (y, e) => {
    if (y0 == null) return;
    dy = y - y0;
    if (!dragging) { if (dy < -6) { y0 = null; return; } if (dy <= 6) return; dragging = true; sh.style.animation = 'none'; sh.style.transition = 'none'; }
    if (e.cancelable) e.preventDefault();
    const now = performance.now(); if (now > lastT) vel = (y - lastY) / (now - lastT); lastY = y; lastT = now;
    sh.style.transform = `translateY(${Math.max(0, dy)}px)`;
  };
  const end = () => {
    if (y0 == null) return; y0 = null; if (!dragging) return; dragging = false;
    S.justDragged = true; setTimeout(() => (S.justDragged = false), 80);
    const h = sh.offsetHeight; if (performance.now() - lastT > 90) vel = 0;      // a pause before letting go is not a flick
    if (dy > h * 0.3 || vel > 0.6) { sh.style.transition = 'transform .2s ease-in'; sh.style.transform = `translateY(${h + 40}px)`; veil.style.transition = 'opacity .2s'; veil.style.opacity = '0'; setTimeout(() => veil.remove(), 210); }
    else { sh.style.transition = 'transform .2s ease-out'; sh.style.transform = ''; }
  };
  sh.addEventListener('touchstart', (e) => start(e.touches[0].clientY), { passive: true });
  sh.addEventListener('touchmove', (e) => move(e.touches[0].clientY, e), { passive: false });
  sh.addEventListener('touchend', end); sh.addEventListener('touchcancel', end);
  sh.addEventListener('mousedown', (e) => { start(e.clientY); const mm = (ev) => move(ev.clientY, ev), mu = () => { end(); removeEventListener('mousemove', mm); removeEventListener('mouseup', mu); }; addEventListener('mousemove', mm); addEventListener('mouseup', mu); });
}
let toastTimer, toastRun = null;
function toast(text, sub = '', { action = '', run = null, ms = 3200 } = {}) {
  document.querySelector('.toast')?.remove(); clearTimeout(toastTimer); toastRun = run;
  const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status');
  el.innerHTML = `<img src="assets/icons/check-circle.svg" width="19" height="19" alt=""><span>${esc(text)}${sub ? ` <span>· ${esc(sub)}</span>` : ''}${action ? ` <span>·</span> <button class="act" data-a="toastAct">${esc(action)}</button>` : ''}</span>`;
  document.body.appendChild(el); toastTimer = setTimeout(() => { el.remove(); toastRun = null; }, ms);
}

// ---------- add-photo popover: frosted glass, anchored to whatever opened it ----------
function closePopover(now = false) {
  const el = document.getElementById('pop'); if (!el) return;
  if (now) return el.remove();
  el.removeAttribute('id'); el.classList.add('out'); setTimeout(() => el.remove(), 150);
}
function addPopover(card, anchor) {
  closePopover(true);
  const a = anchor.getBoundingClientRect(), W = Math.min(304, innerWidth - 24), H = 113, gap = 12;
  const fitsBelow = a.bottom + gap + H <= innerHeight - 8, fitsAbove = a.top - gap - H >= 8;
  const below = anchor.classList.contains('plus') ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;   // "+" opens downwards, the buttons at the bottom open upwards; either flips if there is no room
  const left = Math.min(innerWidth - W - 12, Math.max(12, a.left + a.width / 2 - W / 2)), ax = Math.min(W - 26, Math.max(26, a.left + a.width / 2 - left));
  const wrap = document.createElement('div'); wrap.id = 'pop'; wrap.className = 'popwrap';
  wrap.innerHTML = `<div class="pop ${below ? 'below' : 'above'}" role="menu" aria-label="Add a photo" style="left:${left}px;top:${below ? a.bottom + gap : a.top - gap - H}px;width:${W}px;--ax:${ax}px"><i class="arrow"></i><button role="menuitem" data-a="popCamera">${ico('camera')}Take Photo</button><button role="menuitem" data-a="popPick" data-d="${card.date}">${ico('photos')}Add Photo from Camera Roll</button></div>`;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closePopover(); });
  document.body.appendChild(wrap); wrap.querySelector('button').focus({ preventScroll: true });
}

// ---------- shared pieces ----------
function island(active) {
  const tab = (id, label, icon) => `<button class="tab" data-a="tab" data-v="${id}" ${active === id ? 'aria-current="page"' : ''}>${ico(icon)}${label}</button>`;
  return `<nav class="island" aria-label="Main">${tab('today', 'Home', 'nav-home')}${tab('cards', 'Cards', 'nav-cards')}<button class="cam" data-a="camera" aria-label="Add a photo">${ico('nav-camera')}</button>${tab('library', 'Library', 'nav-library')}${tab('settings', 'Account', 'nav-account')}</nav>`;
}
function cardHTML(card, o = {}) {
  const col = colourOf(card), n = filled(card), ne = locked(card) && !o.showNext ? -1 : nextEmpty(card);
  const cells = card.slots.map((id, i) => {
    const p = id && S.photos[id];
    if (p) {
      const cls = [o.newIdx === i ? 'new' : '', o.sel === i ? 'sel' : ''].join(' ');
      const tag = o.newIdx === i ? '<span class="tag">new</span>' : o.sel === i ? '<span class="tag">swap here</span>' : '';
      return `<button class="cell ${cls}" data-a="cell" data-i="${i}" aria-label="Photo in square ${i + 1}"><img class="ph" src="${photoURL(p)}" alt="" draggable="false">${tag}</button>`;
    }
    if (o.plus && i === ne) return `<button class="cell next plus" data-a="add" data-d="${card.date}" aria-label="Add a photo">${ico('plus')}</button>`;
    return `<${o.edit ? 'button' : 'div'} class="cell ${i === ne ? 'next' : ''}" ${o.edit ? `data-a="cell" data-i="${i}" aria-label="Empty square ${i + 1}"` : ''}></${o.edit ? 'button' : 'div'}>`;
  }).join('');
  const head = `<span class="sw"></span><span><div class="nm">${col.name}</div><div class="dt">${fmt(card.date)}</div></span><span class="ct">${n}/${card.size}</span>`;
  return `<div class="card ${o.wide ? 'wide' : ''}" style="--c:${col.hex}">${o.headAct ? `<button class="card-head" data-a="${o.headAct}" data-d="${card.date}" aria-label="${o.headLabel}">${head}</button>` : `<div class="card-head">${head}</div>`}<div class="grid ${o.edit ? 'edit' : ''}" data-d="${card.date}">${cells}</div></div>`;
}
const dayRow = (col, right) => `<div class="dayrow"><div class="orb-40" style="background:${col.hex}"></div><div><div class="name">${col.name}</div><div class="mono">${col.hex}</div></div>${right}</div>`;
const tiles = (chosen, a) => `<div class="tiles">${[9, 12, 15].map((n) => `<button class="tile" data-a="${a}" data-n="${n}" aria-pressed="${n === chosen}">${ico('check', 'tick')}<span class="mini">${'<i></i>'.repeat(n)}</span><b>${n}</b>${n === chosen ? 'chosen' : 'photos'}</button>`).join('')}</div>`;
const howSteps = () => `<div class="steps">${[['Everyone gets the same colour', 'A new one arrives every day at midnight.'], ['Fill a card with photos of it', '9, 12 or 15 squares. The card builds itself as you add photos.'], ['Keep it, or share it', 'A finished card is a keepsake. No likes, no scores.']].map(([t, s], i) => `<div class="step"><div class="n">${i + 1}</div><div class="tx"><b>${t}</b><span>${s}</span></div></div>`).join('')}</div>`;
const appIcon = () => `<img class="appicon" src="assets/brand/app-icon.svg" width="72" height="72" alt="">`;   // the installed icon, as it appears on the Home Screen

// ---------- 1 · onboarding ----------
V.welcome = () => `<section class="screen" style="padding-bottom:45px"><p class="step-tag center" style="margin-top:117px">A daily photo game</p><h1 class="word hero">colour<br>hunt</h1><div class="orb-welcome"></div>
  <p class="center grey" style="padding:0 20px">One colour a day. Find it in the things you usually walk past.</p><div class="grow"></div>${btn('Start', 'ob', 'next', 'data-v="how"')}<p class="center grey small" style="padding-top:17px">No account. Your photos stay on this phone.</p></section>`;
V.how = () => `<section class="screen ob"><div class="orb pastel"></div>${top('01 &nbsp;/&nbsp; The game')}<h1 class="h-xl">How it works</h1>${howSteps()}
  <div class="note" style="margin-top:18px">Miss a square, or a whole day? That's fine. Nothing is ever lost.</div><div class="grow"></div>${btn("See today's colour", 'ob', 'next', 'data-v="reveal"')}</section>`;
const revealBody = (key) => { const c = colourFor(key); return `<p class="center" style="font-weight:500;margin-top:35px;line-height:21px">${weekday(key)}, today's colour is</p><div class="orb-reveal" style="background:${c.hex}"></div>
  <h1 class="reveal-name">${c.name.replace(' ', '<br>')}</h1><div class="reveal-meta"><span>${fmt(key)}</span><span class="mono">${c.hex}</span></div><p class="center grey" style="padding:32px 8px 0">${HINTS[c.name]} Anything close counts.</p>`; };
V.reveal = () => `<section class="screen ob">${top('02 &nbsp;/&nbsp; The reveal')}${revealBody(S.today)}<div class="grow"></div>${btn('Next', 'afterReveal', 'next')}</section>`;
V.iphone = (p) => `<section class="screen ob"><div class="orb pastel"></div>${p.fromAbout ? bar('Home screen setup') : top('03 &nbsp;/&nbsp; On iPhone')}<h1 class="h-xl">One thing before<br>your first photo</h1>
  <p class="lead" style="margin-top:43px">Add Colour Hunt to your Home Screen. That's what tells Safari to keep your cards on this phone.</p>
  <div class="steps compact"><div class="step"><div class="n">1</div><div class="tx"><b>Tap Share</b><span>In Safari's toolbar</span></div>${ico('share')}</div><div class="step"><div class="n">2</div><div class="tx"><b>Choose Add to Home Screen</b></div></div><div class="step"><div class="n">3</div><div class="tx"><b>Tap Add</b></div></div></div>
  <div class="hs" style="margin-top:36px">${appIcon()}<span style="flex:1"><b>On your Home Screen</b><span class="grey">Colour Hunt</span></span>${ico('arrow')}</div><div class="grow"></div>
  <p class="grey small">Then open Colour Hunt from your Home Screen.<br>Setup carries on there.</p>${p.fromAbout ? '' : btn('Look around first', 'ob', 'quiet', 'data-v="size"')}</section>`;
V.android = (p) => `<section class="screen ob"><div class="orb pastel"></div>${p.fromAbout ? bar('Home screen setup') : top('03 &nbsp;/&nbsp; On Android')}<h1 class="h-xl">Put Colour Hunt<br>on your home<br>screen</h1>
  <p class="lead" style="margin-top:44px">It opens full screen, like any other app, and works without a connection.</p><div class="hs" style="margin-top:52px">${appIcon()}<span><b>On your Home Screen</b><span class="grey">Colour Hunt</span></span></div><div class="grow"></div>
  ${btn('Install', 'install')}${p.fromAbout ? '' : btn('Not now', 'ob', 'quiet', 'data-v="size"')}<p class="center grey small" style="padding-top:8px">${S.installPrompt ? 'You can install later from Settings.' : "If nothing happens, use your browser's menu and choose Install app."}</p></section>`;
V.allset = () => { const c = colourFor(S.today); return `<section class="screen ob"><div class="orb pastel"></div>${top('04 &nbsp;/&nbsp; Ready to go')}<div class="round" style="background:var(--soft);width:64px;height:64px;margin-top:88px">${ico('check')}</div>
  <h1 class="h-xl" style="margin-top:28px">You're all set</h1><p class="lead" style="padding-bottom:44px;border-bottom:1px solid var(--line)">From here on, your cards and colours are kept on this phone.</p>
  <p class="grey small" style="padding-top:24px">Today's colour</p>${dayRow(c, '')}<div class="grow"></div>${btn('Choose your card', 'ob', 'next', 'data-v="size"')}</section>`; };
V.size = (p) => { const n = p.n || S.settings.defaultSize || 15; return `<section class="screen ob"><div class="orb pastel"></div>${top('05 &nbsp;/&nbsp; Your card')}<h1 class="h-xl" style="margin-top:44px">How big is<br>your card?</h1>
  <p class="lead" style="margin:69px 0 57px">Choose how many squares you'd like to fill.</p>${tiles(n, 'obSize')}<div class="note" style="margin-top:40px">Change it whenever you like. If you shrink the card, extra photos wait in a tray. Nothing is deleted.</div><div class="grow"></div>${btn('Start hunting', 'startHunting', 'next', `data-n="${n}"`)}</section>`; };
V.newday = () => { const y = prevDay(S.today), yc = S.cards[y]; const kept = yc && filled(yc) > 0;
  return `<section class="screen ob">${top()}${revealBody(S.today)}${kept ? `<div class="note" style="margin-top:20px;display:flex;gap:12px;align-items:center"><span class="orb-40" style="background:${colourOf(yc).hex};box-shadow:none"></span><span><b style="color:var(--ink);font-weight:500">Yesterday's ${colourOf(yc).name} card is kept</b><br><span class="small">${filled(yc)} of ${yc.size}${filled(yc) < yc.size ? ' · you can still add photos from that day' : ''}</span></span></div>` : ''}
  <div class="grow"></div>${btn("Start today's card", 'startDay', 'next')}${kept ? btn("See yesterday's card", 'seeYesterday', 'quiet') : ''}</section>`; };

// ---------- 2 · today ----------
V.today = (p) => {
  const card = todayCard(), col = colourOf(card), n = filled(card), full = n === card.size;
  const label = full ? 'Share card' : n === 0 ? 'Add your first photo' : 'Add photo';
  const gentle = n === 0 && card.size < 15 ? "There's no rush. One find is a lovely start." : n === 1 && card.size < 15 ? 'A little at a time is plenty.' : '';
  return `<section class="screen has-nav"><div class="orb ambient"></div>${top()}
  ${S.online ? '' : `<div class="offline">${ico('info')}You're offline. Everything still works.</div>`}
  ${nearlyFull() ? `<div class="banner" role="status"><span>Nearly out of space.</span><button data-a="go" data-v="backup">Back up now</button></div>` : ''}
  ${dayRow(col, `<div class="left">${ico('clock')}<span id="left">${timeLeft()}</span></div>`)}
  ${cardHTML(card, { newIdx: p.newIdx, headAct: 'edit', headLabel: 'Edit card', plus: true })}
  ${gentle ? `<p class="gentle">${gentle}</p>` : ''}${card.tray.length ? `<button class="note small" style="width:306px;max-width:100%;margin:18px auto 0;display:block" data-a="edit">Tray · ${card.tray.length} ${card.tray.length === 1 ? 'photo' : 'photos'} · kept with this card</button>` : ''}
  <div class="grow" style="min-height:0"></div><div class="cta-fixed">${btn(label, full ? 'share' : 'add', '', `data-d="${card.date}"`)}</div></section>${island('today')}`;
};
AFTER.today = () => {
  const off = enableReorder(root.querySelector('.grid'), { trash: true, onDone: () => { cur().p = {}; render(); } });
  return off; };

// Long-press a photo (about 0.4 s) to lift it, drag to reorder, release to drop. Only filled squares take part:
// empty squares, including the "+" square, keep their places. The new order is saved on the card straight away.
function enableReorder(grid, { canStart = () => true, onDone, trash = false } = {}) {
  let timer = null, from0 = null, d = null, bin = null;
  const clear = () => { clearTimeout(timer); timer = null; };
  const place = () => {                                   // slide the other photos to where they would land
    const order = d.items.filter((it) => it !== d.me); order.splice(d.to, 0, d.me);
    order.forEach((it, k) => { if (it !== d.me) it.el.style.transform = `translate(${d.rects[k].left - it.rect.left}px, ${d.rects[k].top - it.rect.top}px)`; });
  };
  const follow = (x, y) => {
    d.me.el.style.transform = `translate(${x - d.x}px, ${y - d.y}px) scale(1.05)`;
    if (bin) {                                            // over the trash can: it grows and turns red; reordering is paused
      const r = bin.getBoundingClientRect(), hot = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) < 52;
      if (hot !== d.hot) { d.hot = hot; bin.classList.toggle('hot', hot); if (hot) { navigator.vibrate?.(8); d.to = d.from; place(); } }
      if (hot) return;
    }
    let best = d.to, near = Infinity;
    d.rects.forEach((r, k) => { const dist = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)); if (dist < near) { near = dist; best = k; } });
    if (near < d.rects[0].width * 0.8 && best !== d.to) { d.to = best; place(); }
  };
  const begin = (cell, x, y) => {
    const items = [...grid.querySelectorAll('.cell[data-i]')].filter((el) => el.querySelector('img.ph')).map((el) => ({ el, i: +el.dataset.i, rect: el.getBoundingClientRect() }));
    const me = items.find((it) => it.el === cell); if (!me) return;
    d = { items, me, rects: items.map((it) => it.rect), from: items.indexOf(me), to: items.indexOf(me), x, y, hot: false };
    if (trash) { bin = document.createElement('div'); bin.className = 'bin'; bin.setAttribute('aria-hidden', 'true'); bin.innerHTML = ico('trash'); document.body.appendChild(bin); bin.getBoundingClientRect(); bin.classList.add('in'); }
    grid.classList.add('reordering'); cell.classList.add('held'); navigator.vibrate?.(10); follow(x, y);
  };
  const end = async (commit) => {
    clear(); if (!d) return;
    const { items, me, rects, from } = d, to = commit ? d.to : from, drop = commit && d.hot, can = bin; d = null; bin = null;
    S.justDragged = true; setTimeout(() => (S.justDragged = false), 80);
    const hideBin = () => { if (can) { can.classList.remove('in', 'hot'); setTimeout(() => can.remove(), 220); } };
    if (drop) {                                           // released over the trash can: the photo shrinks into it and is deleted
      const r = can.getBoundingClientRect();
      me.el.style.transition = 'transform .18s ease-in, opacity .18s ease-in'; me.el.style.opacity = '0';
      me.el.style.transform = `translate(${r.left + r.width / 2 - me.rect.left - me.rect.width / 2}px, ${r.top + r.height / 2 - me.rect.top - me.rect.height / 2}px) scale(0.1)`;
      navigator.vibrate?.(10); await deleteFromCard(S.cards[grid.dataset.d], me.i);
      setTimeout(() => { hideBin(); onDone?.(true); }, 190); return;
    }
    hideBin();
    me.el.style.transition = 'transform .15s ease-out'; me.el.style.transform = `translate(${rects[to].left - me.rect.left}px, ${rects[to].top - me.rect.top}px)`;
    if (to !== from) {
      navigator.vibrate?.(10);
      const card = S.cards[grid.dataset.d], pos = items.map((it) => it.i), ids = pos.map((i) => card.slots[i]);
      ids.splice(to, 0, ids.splice(from, 1)[0]); pos.forEach((i, k) => (card.slots[i] = ids[k])); await saveCard(card);
    }
    setTimeout(() => onDone?.(to !== from), 160);
  };
  const down = (e) => { if (e.button > 0 || d) return; const cell = e.target.closest('.cell[data-i]'); if (!cell || !cell.querySelector('img.ph') || !canStart()) return;
    from0 = { x: e.clientX, y: e.clientY }; clear(); timer = setTimeout(() => { timer = null; begin(cell, from0.x, from0.y); }, 400); };
  const move = (e) => { if (d) { e.preventDefault(); follow(e.clientX, e.clientY); } else if (timer && Math.hypot(e.clientX - from0.x, e.clientY - from0.y) > 10) clear(); };   // a scroll or swipe cancels the long-press
  const up = () => (d ? end(true) : clear()), cancel = () => (d ? end(false) : clear());
  const hold = (e) => { if (d) e.preventDefault(); };     // once a photo is held, the page must not scroll
  const menu = (e) => e.preventDefault();
  grid.addEventListener('pointerdown', down); grid.addEventListener('touchmove', hold, { passive: false }); grid.addEventListener('contextmenu', menu);
  addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
  return () => { clear(); bin?.remove(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); };
}
// Delete a photo from a card (from the app only; the camera roll is never touched). The remaining photos close up in order.
// Undo, offered for a few seconds, puts the photo back in its original square.
async function deleteFromCard(card, i) {
  const id = card.slots[i], photo = S.photos[id], before = card.slots.slice();
  card.slots = card.slots.filter((x) => x && x !== id); while (card.slots.length < card.size) card.slots.push(null);
  const after = card.slots.join();
  await saveCard(card); await db.del('photos', id); delete S.photos[id]; dropURL(id); refreshStorage();
  toast('Photo deleted', '', { action: 'Undo', ms: 4000, run: async () => {
    await db.put('photos', id, photo); S.photos[id] = photo;
    if (card.slots.join() === after) card.slots = before;         // nothing changed since: exactly as it was
    else { const ids = card.slots.filter(Boolean); ids.splice(Math.min(before.slice(0, i).filter(Boolean).length, ids.length), 0, id); if (ids.length > card.size) card.tray.push(ids.pop()); card.slots = ids.concat(Array(card.size - ids.length).fill(null)); }
    await saveCard(card); refreshStorage();
    if (cur().v === 'today') { cur().p = {}; render(); }
    toast('Photo restored.');
  } });
}

function openAdd(card, anchor) {
  if (needsInstall()) return sheet(`<h2>One thing before your first photo</h2><p>Safari can clear photos kept by websites. Add Colour Hunt to your Home Screen and your cards stay on this phone.</p><div class="note"><b style="color:var(--ink);font-weight:500">Share</b>, then <b style="color:var(--ink);font-weight:500">Add to Home Screen</b>, then <b style="color:var(--ink);font-weight:500">Add</b>. After that, open Colour Hunt from its icon.</div>${btn('Show me how', 'go', '', 'data-v="iphone" data-about="1"')}${btn('Not now', 'closeSheet', 'quiet')}`);
  const i = nextEmpty(card);
  if (i < 0) return toast('This card is full.', 'Make it bigger or swap a photo in Edit card');
  if (locked(card)) return sheet(`<h2 class="sm">Add a late photo</h2><p>This card is from ${fmt(card.date)}. Choose a photo you took that day and it will fill the next empty square.</p><div class="rows">${rowBtn('gallery', 'Choose from camera roll', `Find a photo from ${fmt(card.date)}`, 'pick', `data-d="${card.date}"`)}</div>${btn('Cancel', 'closeSheet', 'quiet')}`);
  addPopover(card, anchor);
}
async function addPhoto(card, blob, takenAt, source) {
  const id = uid(), i = nextEmpty(card), photo = { id, date: card.date, blob, takenAt, source };
  await db.put('photos', id, photo);              // throws when the phone is out of space
  S.photos[id] = photo; card.slots[i] = id; await saveCard(card); refreshStorage();
  return i;
}
function saveFailed(blob) {
  const u = blob ? URL.createObjectURL(blob) : '';
  sheet(`${u ? `<img class="thumb" src="${u}" alt="">` : ''}<h2>That photo didn't save</h2><p>This phone is out of space for Colour Hunt. Your card and every earlier photo are safe.</p><div class="note">Export a backup, free some space, then add it again.</div>${btn('Export backup', 'go', '', 'data-v="backup"')}${btn('Close', 'closeSheet', 'quiet')}`);
}

// ---------- 3 · camera ----------
V.camera = () => { const card = todayCard(), col = colourOf(card), i = nextEmpty(card);
  return `<section class="screen dark"><div class="cam-top"><button class="round" data-a="back" aria-label="Close camera">${ico('close')}</button><div class="chip"><span class="sq" style="background:${col.hex}"></span><span style="flex:1"><b>${col.name}</b><span>Square ${i + 1} of ${card.size}</span></span><img src="assets/icons/check-circle.svg" width="19" height="19" alt="" id="ready" hidden></div></div>
  <div class="finder"><video id="vid" playsinline autoplay muted></video><i></i><i></i><i></i><i></i></div>
  <div class="zooms" id="zooms" role="group" aria-label="Zoom"></div>
  <div class="cam-bot"><button class="shutter" data-a="shoot" aria-label="Take photo"></button><button class="flip" data-a="flip" aria-label="Switch camera">${ico('flip')}</button></div></section>`; };
let stream = null, facing = 'environment', ZM = null, flipTurns = 0;
async function startCam() {
  stopCam(); drawZoom();                             // clear the zoom buttons until the new camera reports its range
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1920 } }, audio: false });
    const v = document.getElementById('vid'); if (!v) return stopCam();
    v.srcObject = stream; v.classList.toggle('mirror', facing === 'user'); await v.play().catch(() => {});
    document.getElementById('ready')?.removeAttribute('hidden');
    setupZoom(v);                                   // every (re)start of the camera begins at 1x
  } catch (e) { go('camError', { reason: e?.name }, { replace: true }); }
}
function stopCam() { stream?.getTracks().forEach((t) => t.stop()); stream = null; if (ZM) cancelAnimationFrame(ZM.raf); ZM = null; }

// Zoom. Where the browser exposes the camera's own zoom range it is used as reported, including below 1x.
// Otherwise the rear camera gets a 1x to 3x digital zoom: the preview is scaled and the capture crops the same area.
// A front camera with no zoom range gets no zoom and no buttons.
function setupZoom(video) {
  const track = stream.getVideoTracks()[0], caps = track.getCapabilities?.().zoom, hw = !!caps && caps.max > caps.min;
  video.style.removeProperty('--z');
  ZM = hw ? { hw, track, video, min: caps.min, max: caps.max, v: 1 } : facing === 'user' ? null : { hw, video, min: 1, max: 3, v: 1 };
  if (ZM) setZoom(1); else drawZoom();
}
function setZoom(v) {
  const z = ZM; if (!z) return;
  z.v = Math.min(z.max, Math.max(z.min, v));
  if (!z.hw) z.video.style.setProperty('--z', z.v);
  else if (!z.busy) { const sent = z.v; z.busy = true; z.track.applyConstraints({ advanced: [{ zoom: sent }] }).catch(() => {}).finally(() => { z.busy = false; if (ZM === z && z.v !== sent) setZoom(z.v); }); }
  drawZoom();
}
function zoomTo(target) {                           // quick buttons glide to their level
  const z = ZM; if (!z) return; cancelAnimationFrame(z.raf);
  const from = z.v, t0 = performance.now();
  const step = (t) => { if (ZM !== z) return; const k = Math.min(1, (t - t0) / 260); setZoom(from + (target - from) * (1 - (1 - k) ** 3)); if (k < 1) z.raf = requestAnimationFrame(step); };
  z.raf = requestAnimationFrame(step);
}
const zoomLabel = (n) => String(Math.round(n * 10) / 10) + 'x';
function drawZoom() {
  const el = document.getElementById('zooms'); if (!el) return;
  const steps = ZM ? [0.5, 1, 2, 3].filter((s) => s >= ZM.min - 0.01 && s <= ZM.max + 0.01) : [];
  if (steps.length < 2) { el.innerHTML = ''; return; }
  const active = steps.filter((s) => s <= ZM.v + 0.001).pop() ?? steps[0];
  el.innerHTML = steps.map((s) => { const t = zoomLabel(s === active ? ZM.v : s); return `<button data-a="zoomTo" data-z="${s}" aria-pressed="${s === active}" aria-label="Zoom ${t}">${t}</button>`; }).join('');
}
AFTER.camera = () => {
  startCam();
  const finder = root.querySelector('.finder'), pts = new Map(); let base = null;      // pinch to zoom
  const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const down = (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2 && ZM) { cancelAnimationFrame(ZM.raf); base = { d: gap() || 1, z: ZM.v }; } };
  const move = (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2 && base) setZoom(base.z * gap() / base.d); };
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) base = null; };
  finder.addEventListener('pointerdown', down); finder.addEventListener('pointermove', move);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => finder.addEventListener(n, up));
  return stopCam;
};
V.camError = (p) => { const none = p.reason === 'NotFoundError' || p.reason === 'OverconstrainedError';
  return `<section class="screen dark" style="padding:0 24px 32px"><div class="cam-top" style="padding-left:0"><button class="round" data-a="back" aria-label="Close camera">${ico('close')}</button></div>
  <h1 class="h-xl">${none ? "This device doesn't seem to have a camera" : "Colour Hunt can't use the camera yet"}</h1><p style="margin-top:20px;color:#d5d7e0">${none ? 'You can still add photos from your camera roll.' : "Camera access is turned off. To turn it on, open your phone's Settings, find Colour Hunt (or your browser), and allow Camera. Until then, you can add photos from your camera roll."}</p><div class="grow"></div>
  ${btn('Choose from camera roll', 'pick', 'ondark', `data-d="${S.today}"`)}${btn('Close', 'back', 'quiet', 'style="color:#fff"')}</section>`; };
V.review = (p) => { const card = todayCard(); return `<section class="screen" style="padding-bottom:77px"><div class="orb pastel"></div><h1 class="h-xl" style="margin-top:42px">Review</h1><p class="lead small" style="margin-top:38px">Review · Square ${nextEmpty(card) + 1} of ${card.size} · ${clock(p.at)}</p>
  <div class="bigphoto" style="margin-top:52px"><img src="${p.url}" alt="The photo you just took"></div><div class="grow"></div><div class="stack" style="gap:13px">${btn('Add to card', 'keep')}${btn('Retake', 'back', 'second')}</div></section>`; };

// ---------- 4 · upload + capture-date check ----------
function pickPhoto(date) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
  input.onchange = () => input.files[0] && handleFile(input.files[0], date);
  input.click();
}
async function handleFile(file, date) {
  {
    closeSheet();
    const card = S.cards[date], taken = await captureDate(file), late = locked(card);
    const thumb = `<img class="thumb" src="${URL.createObjectURL(file)}" alt="">`;
    const again = `${btn('Choose another', 'pick', '', `data-d="${date}"`)}${btn('Close', 'closeSheet', 'quiet')}`;
    const safe = `<div class="note">Nothing has happened to your photo. It's still in your camera roll.</div>`;
    if (!taken) return sheet(`${thumb}<h2>We can't tell when this was taken</h2><p>Screenshots and saved images often don't carry a date, so this one can't go on ${late ? 'this' : "today's"} card.</p>${safe}${again}`);
    if (dayKey(taken) !== date) return sheet(`${thumb}<h2>This one's from another day</h2><p>It was taken on ${fmt(dayKey(taken))}. ${late ? `This card only takes photos from ${fmt(date)}.` : `Today's card only takes photos from today, ${fmt(date)}.`}</p>${safe}${again}`);
    let blob;
    try { blob = await toSquare(file); } catch { return sheet(`<h2>We couldn't open that one</h2><p>It may be a kind of file Colour Hunt can't read, or it didn't finish loading. Your card hasn't changed.</p>${again}`); }
    try {
      const i = await addPhoto(card, blob, taken.getTime(), 'roll');
      if (late) { go('past', { date, newIdx: i }, { replace: cur().v === 'past' }); toast(`Added to your ${fmt(date)} card.`, `Taken at ${clock(taken)}`); }
      else { go('today', { newIdx: i }, { reset: true }); filled(card) === card.size ? toast('Card complete.', `All ${card.size} squares`) : toast('Added.', `Taken today at ${clock(taken)}`); }
    } catch { saveFailed(blob); }
  }
}

// ---------- 5 · edit the card ----------
let ED = { msg: '', swap: null, tray: null };
V.edit = () => { const card = todayCard();
  const msg = ED.swap != null ? 'Now tap the square to swap it with.' : ED.tray ? 'Tap the square this photo should go in.' : ED.msg || 'Tap a photo for options. Hold and drag to reorder.';
  const trayBox = card.tray.length ? `<div class="traybox">Tray · ${card.tray.length} ${card.tray.length === 1 ? 'photo' : 'photos'} · kept with this card<div class="tr">${card.tray.map((id) => `<button data-a="trayPhoto" data-id="${id}" aria-label="Photo in the tray"><img src="${photoURL(S.photos[id])}" alt=""></button>`).join('')}</div>Tap one for options, then choose a square to swap it in.</div>` : '';
  return `<section class="screen" style="padding-bottom:13px"><div class="orb ambient"></div>${bar('Edit card', '<button class="done" data-a="doneEdit">Done</button>', 'doneEdit')}<p class="status" role="status">${msg}</p>
  ${cardHTML(card, { edit: true, sel: ED.swap ?? undefined, showNext: true })}<p class="label">Size</p><div class="seg" role="group" aria-label="Card size">${[9, 12, 15].map((n) => `<button data-a="sizeSheet" data-n="${n}" aria-pressed="${n === card.size}">${ico('check')}${n}</button>`).join('')}</div>
  ${trayBox}<div class="grow" style="min-height:0"></div>${btn(`Tray · ${card.tray.length}`, 'traySheet', 'second', 'style="margin-top:14px"')}</section>`; };
AFTER.edit = () => enableReorder(root.querySelector('.grid'), { canStart: () => ED.swap == null && !ED.tray, onDone: (changed) => { if (changed) ED.msg = 'Photo reordered.'; render(); } });
function sizeSheet(n) { const card = todayCard(), f = filled(card), extra = f - n;
  sheet(`<h2 class="sm">Card size</h2>${tiles(n, 'sizeSheet')}<div class="note">${extra > 0 ? `${extra} ${extra === 1 ? 'photo' : 'photos'} will move to the tray. They stay with this card. Nothing is deleted.` : `All ${f} photos stay on your card. You can change the size again whenever you like.`}</div>${btn(`Make it ${n}`, 'applySize', '', `data-n="${n}"`)}${btn('Cancel', 'closeSheet', 'quiet')}`); }
async function applySize(n) { const card = todayCard();
  if (n >= card.size) card.slots = card.slots.concat(Array(n - card.size).fill(null));
  else { const ids = card.slots.filter(Boolean); card.tray.push(...ids.slice(n)); card.slots = ids.slice(0, n).concat(Array(Math.max(0, n - ids.length)).fill(null)); }
  card.size = n; await saveCard(card); ED.msg = `Card size changed to ${n}.`; render(); }
function traySheet() { const card = todayCard();
  if (!card.tray.length) return sheet(`<h2 class="sm">Tray · 0</h2><p>Photos you move off your card wait here. They stay with this card until you choose to move them back.</p>${btn('Close', 'closeSheet', 'quiet')}`);
  sheet(`<h2>In the tray</h2><div class="rows">${card.tray.map((id) => `<button class="row" data-a="trayPhoto" data-id="${id}"><img class="thumb" src="${photoURL(S.photos[id])}" alt=""><span class="rt"><span>Kept with this card.</span></span>${ico('chevron', 'chev')}</button>`).join('')}</div>${btn('Close', 'closeSheet', 'quiet')}`); }
function trayPhotoSheet(id) { const card = todayCard(), e = nextEmpty(card);
  sheet(`<img class="thumb" src="${photoURL(S.photos[id])}" alt=""><h2 class="sm">In the tray</h2>${e >= 0 ? btn(`Put back in square ${e + 1}`, 'trayPut', '', `data-id="${id}" data-i="${e}"`) : ''}<div class="rows">${rowBtn('arrow', 'Swap onto the card', 'Choose which square it replaces', 'trayChoose', `data-id="${id}"`)}${rowBtn('tray', 'Delete this photo', "Only from Colour Hunt. This can't be undone.", 'trayDelete', `data-id="${id}"`)}</div>${btn('Cancel', 'closeSheet', 'quiet')}`); }
async function trayPlace(id, i) { const card = todayCard(), out = card.slots[i]; card.tray = card.tray.filter((x) => x !== id); if (out) card.tray.push(out); card.slots[i] = id; await saveCard(card); ED.tray = null; ED.msg = out ? 'Swapped in from the tray.' : `Put back in square ${i + 1}.`; render(); }

// ---------- 6 · past (locked) cards ----------
V.past = (p) => { const card = S.cards[p.date], n = filled(card), open = card.size - n, y = prevDay(S.today) === p.date;
  return `<section class="screen" style="--day:${colourOf(card).hex};padding-bottom:25px"><div class="orb ambient"></div>${bar(y ? "Yesterday's card" : 'Past card')}<p class="status" style="padding:19px 0 21px">${weekday(p.date)} · Locked at midnight · ${open ? `${open} ${open === 1 ? 'square' : 'squares'} left open` : 'Complete'}</p>
  ${cardHTML(card, { newIdx: p.newIdx, showNext: true })}<div class="grow"></div><div class="stack" style="margin-top:20px;gap:11px">${btn(open ? 'Share' : 'Share card', 'share', '', `data-d="${p.date}"`)}${open ? btn('Add late photo', 'add', 'second', `data-d="${p.date}"`) : ''}</div></section>`; };

// ---------- 7 · export and share ----------
let EX = null;
V.share = (p) => { const card = S.cards[p.date]; return `<section class="screen"><div class="orb pastel"></div>${bar('Share card')}<div class="preview"><img id="exp" alt="Your ${colourOf(card).name} card as it will be shared" width="286" height="${Math.round(286 * EXPORT_H[card.size] / 1080)}"></div>
  <p class="center grey small" style="padding:19px 0">${card.size === 15 ? 'Story size · ' : ''}1080 × ${EXPORT_H[card.size]}</p><div class="grow"></div><div class="stack" style="gap:13px">${btn('Share', 'doShare')}${btn('Save image', 'saveImage', 'second')}</div></section>`; };
AFTER.share = (p) => { const card = S.cards[p.date], col = colourOf(card); EX = null;
  renderExport(card, S.photos, col).then((blob) => { EX = { blob, name: `colour-hunt-${col.name.replace(' ', '-')}-${fmt(card.date)}.png`, url: URL.createObjectURL(blob) }; const img = document.getElementById('exp'); if (img) img.src = EX.url; });
  return () => { if (EX) URL.revokeObjectURL(EX.url); }; };
function download(blob, name) { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
async function shareFile(blob, name, type, fallbackToast) {
  const file = new File([blob], name, { type });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  download(blob, name); toast(fallbackToast); return true;
}

// ---------- 8 · eyedropper ----------
const squareOf = (photo) => { const c = S.cards[photo.date]; return c ? c.slots.indexOf(photo.id) : -1; };
V.photo = (p) => { const ph = S.photos[p.id], card = S.cards[ph.date], i = squareOf(ph), mine = S.swatches.filter((s) => s.photoId === ph.id);
  return `<section class="screen" style="padding-bottom:50px"><div class="orb pastel"></div>${bar('Photo')}<div class="bigphoto" style="margin-top:56px"><img src="${photoURL(ph)}" alt="Photo in square ${i + 1}"></div>
  <p class="lead" style="margin-top:25px;line-height:20px">${i >= 0 ? `Square ${i + 1} of ${card.size} · ` : ''}${fmt(ph.date)}, ${clock(ph.takenAt)}</p>
  ${mine.length ? `<div class="fam" style="margin-top:22px;box-shadow:none;padding:0"><div class="sws">${mine.map((s) => `<button data-a="swatch" data-id="${s.id}" style="background:${s.hex}" aria-label="${s.family}, ${s.hex}"></button>`).join('')}</div></div><p class="grey small" style="padding-top:8px">${mine.length} ${mine.length === 1 ? 'colour' : 'colours'} picked from this photo.</p>` : '<p class="grey small" style="padding-top:42px">No colours picked from this photo yet.</p>'}
  <div class="grow"></div>${btn(`${ico('dropper')} ${mine.length ? 'Pick another colour' : 'Pick a colour'}`, 'go', '', `data-v="pick" data-id="${ph.id}"`)}</section>`; };
let PICK = null;
V.pick = () => `<section class="screen" style="padding-bottom:50px"><div class="orb pastel"></div>${bar('Pick a colour')}<div class="bigphoto" id="stage" style="margin-top:76px"><canvas id="cv" width="600" height="600" aria-label="Photo. Drag to choose a spot."></canvas><div class="stem" id="stem"></div><div class="loupe" id="loupe"><canvas id="lc" width="112" height="112"></canvas></div><div class="target" id="tg"></div></div>
  <div class="pick"><span class="sq" id="psq"></span><span><b id="pfam">&nbsp;</b><span class="mono" id="phex"></span></span></div><p class="lead" style="margin-top:29px;line-height:20px">Drag across the photo. The circle shows what's under your finger.</p><div class="grow"></div>${btn('Use this colour', 'usePick', 'next')}</section>`;
AFTER.pick = (p) => { const ph = S.photos[p.id], cv = document.getElementById('cv'), g = cv.getContext('2d', { willReadFrequently: true }), stage = document.getElementById('stage'), lg = document.getElementById('lc').getContext('2d');
  const el = (id) => document.getElementById(id);
  const at = (fx, fy) => { const x = Math.min(599, Math.max(0, Math.round(fx * 600))), y = Math.min(599, Math.max(0, Math.round(fy * 600)));
    const d = g.getImageData(Math.max(0, x - 1), Math.max(0, y - 1), 3, 3).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    const k = d.length / 4, hex = toHex(Math.round(r / k), Math.round(gg / k), Math.round(b / k)), fam = familyOf(hex);
    PICK = { hex, family: fam, photoId: ph.id };
    lg.fillStyle = '#fff'; lg.fillRect(0, 0, 112, 112); lg.drawImage(cv, x - 28, y - 28, 56, 56, 0, 0, 112, 112);
    const w = stage.clientWidth, px = fx * w, py = fy * w, ly = Math.max(60, py - 92);
    Object.assign(el('tg').style, { left: px + 'px', top: py + 'px' }); Object.assign(el('loupe').style, { left: px + 'px', top: ly + 56 + 'px', transform: 'translate(-50%, -100%)' });
    Object.assign(el('stem').style, { left: px + 'px', top: ly + 56 + 'px', height: Math.max(0, py - ly - 63) + 'px' });
    el('psq').style.background = hex; el('pfam').textContent = fam; el('phex').textContent = hex; };
  loadImg(photoURL(ph)).then((img) => { g.drawImage(img, 0, 0, 600, 600); at(0.5, 0.55); });
  const on = (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); at((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
  let downP = false; stage.addEventListener('pointerdown', (e) => { downP = true; stage.setPointerCapture(e.pointerId); on(e); }); stage.addEventListener('pointermove', (e) => downP && on(e)); stage.addEventListener('pointerup', () => (downP = false));
};
V.sampled = () => { const ph = S.photos[PICK.photoId], col = colourFor(ph.date);
  return `<section class="screen" style="padding-bottom:45px">${bar('Sampled colour')}<div class="bigsw" style="--c:${PICK.hex}"></div><h1 class="swname">${PICK.family}</h1><div class="kv" style="margin-top:15px"><span>${cap(PICK.family)} family</span><span class="mono">${PICK.hex}</span></div>
  <p class="lead" style="margin-top:16px">from your ${col.name} card, ${fmt(ph.date)}</p><div class="grow"></div><div class="stack" style="gap:16px">${btn('Save to library', 'saveSwatch')}${btn('Try another spot', 'back', 'second')}</div></section>`; };

// ---------- 9 · library ----------
V.library = (p) => { const n = S.swatches.length;
  if (!n) return `<section class="screen has-nav"><div class="orb pastel"></div>${top()}<h1 class="word big">library</h1><div class="grow"></div><h2 class="h-xl" style="margin:0">Your colours will collect here</h2><p class="lead">Open any photo on a card and pick a colour from it. Each shade you find is kept, sorted light to dark.</p><div class="grow"></div>${btn("Go to today's card", 'tab', 'second', 'data-v="today"')}</section>${island('library')}`;
  const rows = FAMILIES.map((f) => { const list = S.swatches.filter((s) => s.family === f).sort((a, b) => hsl(b.hex)[2] - hsl(a.hex)[2]);
    return `<div class="fam"><div class="fh">${cap(f)}<span>${list.length}</span></div>${list.length ? `<div class="sws">${list.map((s) => `<button class="${p.mark === s.id ? 'mark' : ''}" data-a="swatch" data-id="${s.id}" style="background:${s.hex}" aria-label="${f}, ${s.hex}"></button>`).join('')}</div>` : '<span class="none">Nothing here yet</span>'}</div>`; }).join('');
  return `<section class="screen has-nav"><div class="orb pastel"></div>${top()}<h1 class="word big">library</h1><p class="grey" style="padding:24px 0 3px;line-height:20px">${n} ${n === 1 ? 'colour' : 'colours'} found</p>${rows}</section>${island('library')}`; };
V.swatch = (p) => { const s = S.swatches.find((x) => x.id === p.id), ph = S.photos[s.photoId];
  return `<section class="screen"><div class="orb pastel"></div>${bar(`${cap(s.family)} family`)}<div class="bigsw" style="--c:${s.hex};box-shadow:none;aspect-ratio:340/320"></div><h1 class="swname" style="margin-top:20px">${s.family}</h1><div class="kv" style="justify-content:flex-end;padding:18px 2px 14px"><span class="mono">${s.hex}</span></div>
  <div class="found" style="padding-top:16px;align-items:flex-start">${ph ? `<img src="${photoURL(ph)}" alt="">` : ''}<span style="padding-top:6px">Found on · ${colourFor(s.cardDate).name} card${s.square >= 0 ? `, square ${s.square + 1}` : ''} · ${fmt(s.cardDate)}</span></div><div class="grow"></div>
  <div class="stack" style="margin-top:20px;gap:14px">${btn('Move to another family', 'moveSheet', '', `data-id="${s.id}"`)}${btn('Remove from library', 'removeSheet', 'quiet', `data-id="${s.id}" style="min-height:52px"`)}</div></section>`; };
function moveSheet(id, pick) { const s = S.swatches.find((x) => x.id === id);
  sheet(`<h2 class="sm">Move to which family?</h2><div class="rows" role="radiogroup" aria-label="Colour family">${FAMILIES.map((f) => `<button class="famrow" role="radio" aria-checked="${f === pick}" data-a="movePick" data-id="${id}" data-f="${f}"><span class="dot" style="background:${FAMILY_DOT[f]}"></span>${cap(f)}${f === s.family ? '<span class="now">now</span>' : ''}</button>`).join('')}</div>
  ${pick && pick !== s.family ? btn(`Move to ${pick}`, 'moveDo', '', `data-id="${id}" data-f="${pick}"`) : btn('Select a family', '', 'second', 'disabled')}${btn('Cancel', 'closeSheet', 'quiet')}`); }

// ---------- 10 · cards archive ----------
V.cards = (p) => { const mode = p.mode || S.settings.cardsView || 'month', list = pastCards();
  const head = `<div style="display:flex;justify-content:space-between;align-items:center"><h1 class="word big">cards</h1>${mode === 'cal' ? '<button class="pill" data-a="tab" data-v="today" style="margin-top:12px">Today</button>' : ''}</div><div class="toggle" role="group" aria-label="View"><button data-a="cardsMode" data-m="month" aria-pressed="${mode === 'month'}">By month</button><button data-a="cardsMode" data-m="cal" aria-pressed="${mode === 'cal'}">Calendar</button></div>`;
  const mName = (y, m) => new Date(y, m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  let body;
  if (!list.length && mode === 'month') body = `<div class="grow"></div><h2 class="h-xl" style="margin:0">Tonight, today's card moves here</h2><p class="lead">Every card is kept at midnight, finished or not. They'll line up here, newest first.</p><div class="grow"></div>${btn("Go to today's card", 'tab', 'second', 'data-v="today"')}`;
  else if (mode === 'month') { let last = ''; body = `<p class="grey" style="padding:6px 0 3px;line-height:20px">${list.length} ${list.length === 1 ? 'card' : 'cards'} kept</p>` + list.map((c) => { const d = keyDate(c.date), mn = mName(d.getFullYear(), d.getMonth()), h = mn !== last ? `<h2 class="month">${mn}</h2>` : ''; last = mn;
      return `${h}<div style="margin-bottom:24px" data-a="openCard" data-d="${c.date}">${cardHTML(c, { wide: true, headAct: 'openCard', headLabel: `Open ${colourOf(c).name} card` })}</div>`; }).join(''); }
  else { const now = keyDate(S.today), first = list.length ? keyDate(list[list.length - 1].date) : now; body = '';
    for (let y = now.getFullYear(), m = now.getMonth(); y > first.getFullYear() || (y === first.getFullYear() && m >= first.getMonth()); m--) { if (m < 0) { m = 11; y--; }
      const lead = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(); let cells = '<span class="d"></span>'.repeat(lead);
      for (let d = 1; d <= days; d++) { const k = dayKey(new Date(y, m, d)), c = S.cards[k], ph = c && S.photos[c.slots.find(Boolean)];
        cells += ph ? `<button class="d has" style="border-color:${colourOf(c).hex}" data-a="${k === S.today ? 'tab' : 'openCard'}" data-v="today" data-d="${k}" aria-label="${fmt(k)}, ${colourOf(c).name}, ${filled(c)} of ${c.size}"><img src="${photoURL(ph)}" alt=""><span>${d}</span></button>` : `<span class="d ${k === S.today ? 'today' : ''}">${d}</span>`; }
      body += `<div class="cal"><h2 class="month" style="margin:0">${mName(y, m)}</h2><div class="wk">${['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map((w) => `<span>${w}</span>`).join('')}</div><div class="days">${cells}</div></div>`; } }
  return `<section class="screen has-nav"><div class="orb pastel"></div>${top()}${head}${body}</section>${island('cards')}`; };

// ---------- 11 · settings, backup, restore ----------
V.settings = () => { const st = S.storage || { used: 0, pct: 0 }, nc = Object.values(S.cards).filter((c) => filled(c) > 0).length, np = Object.keys(S.photos).length;
  return `<section class="screen has-nav"><div class="orb pastel"></div>${bar('Settings', '', 'tabHome')}<h2 class="h-sec">Your photos and colours</h2>
  <div class="box">Storage used · ${mb(st.used)}<div class="meter" role="img" aria-label="${Math.round(st.pct * 100)} percent of available space used"><i style="width:${Math.max(2, Math.min(100, st.pct * 100))}%"></i></div><span class="small">${nc} ${nc === 1 ? 'card' : 'cards'} · ${np} ${np === 1 ? 'photo' : 'photos'} · ${S.swatches.length} ${S.swatches.length === 1 ? 'colour' : 'colours'}</span></div>
  ${nearlyFull() ? '<div class="note warm" style="margin-top:14px">Nearly out of space. Export a backup, then move it off this phone.</div>' : ''}
  <div class="rows" style="margin-top:18px">${rowBtn('export', 'Export backup', S.settings.lastBackup ? `Last backup ${fmt(S.settings.lastBackup)}` : 'No backup yet', 'go', 'data-v="backup"')}${rowBtn('restore', 'Restore from backup', 'Add cards from a backup file', 'go', 'data-v="restore"')}</div>
  <h2 class="h-sec">Cards</h2><button class="line" data-a="defaultSheet">New cards start at<span>${S.settings.defaultSize || 15} photos ${ico('chevron')}</span></button>
  <h2 class="h-sec">About</h2><button class="line" data-a="go" data-v="about">How Colour Hunt works<span>${ico('chevron')}</span></button><div class="line">Version<span>1.0</span></div><div class="line">Website<span class="mono">${SITE}</span></div></section>${island('settings')}`; };
V.about = () => `<section class="screen"><div class="orb pastel"></div>${bar('About')}<p style="font-weight:500;margin-top:32px;line-height:21px">How Colour<br>Hunt works</p><div style="margin-top:76px">${howSteps()}</div><div class="note" style="margin-top:40px">A card is yours to keep, finished or not. No likes, no scores.</div><div class="grow"></div>${btn('Home screen setup', 'setupSheet', 'second')}</section>`;
const counts = () => [['Cards', Object.values(S.cards).filter((c) => filled(c) > 0).length], ['Photos', Object.keys(S.photos).length], ['Colours', S.swatches.length], ['File size', `about ${mb(Object.values(S.photos).reduce((n, p) => n + p.blob.size, 0) * 1.37 + 2048)}`]];
const facts = (rows) => `<div class="facts">${rows.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join('')}</div>`;
V.backup = () => `<section class="screen" style="padding-bottom:44px"><div class="orb pastel"></div>${bar('Export backup')}<h1 class="h-xl">Everything,<br>in one file</h1><p class="lead" style="margin-top:68px">Your cards, photos and colours live only on this phone. A backup file is how you keep them if the phone is lost or replaced.</p>${facts(counts())}<div class="grow"></div>${btn('Create backup file', 'makeBackup', '', 'style="margin-top:20px"')}</section>`;
async function makeBackup() {
  toast('Preparing your backup…');
  const photos = await Promise.all(Object.values(S.photos).map(async (p) => ({ id: p.id, date: p.date, takenAt: p.takenAt, source: p.source, data: await blobToData(p.blob) })));
  const blob = new Blob([JSON.stringify({ app: 'colour-hunt', v: 1, made: S.today, cards: Object.values(S.cards), swatches: S.swatches, photos })], { type: 'application/json' });
  const ok = await shareFile(blob, `colour-hunt-backup-${fmt(S.today)}.json`, 'application/json', 'Backup file saved.');
  if (ok) { S.settings.lastBackup = S.today; await saveSettings(); }
}
V.restore = (p) => `<section class="screen"><div class="orb pastel"></div>${bar('Restore from backup')}<h1 class="h-xl">Bring cards back</h1><p class="lead" style="margin-top:60px">Choose a Colour Hunt backup file. You'll see what's inside before anything changes on this phone.</p>
  ${p.bad ? `<div class="note warm" style="margin-top:28px"><b style="font-weight:500">That file isn't a Colour Hunt backup.</b><br>Backups are named colour-hunt-backup and a date. Nothing on this phone has changed.</div>` : '<div class="note" style="margin-top:28px">Restoring only adds. Cards and colours already on this phone are never replaced or removed.</div>'}<div class="grow"></div>${btn(p.bad ? 'Choose a different file' : 'Choose backup file', 'pickBackup')}</section>`;
let RS = null;
V.confirmRestore = () => `<section class="screen"><div class="orb pastel"></div>${bar('Restore from backup')}<h1 class="h-xl">Here's what's in<br>this backup</h1><p class="lead">made on ${fmt(RS.made)}</p>${facts([['Cards to add', RS.cards.length], ['Colours to add', RS.swatches.length], ['Already on this phone', `${RS.have} ${RS.have === 1 ? 'card' : 'cards'}`]])}
  <div class="note" style="margin-top:20px">${RS.cards.length || RS.swatches.length ? `The ${RS.have} ${RS.have === 1 ? 'card' : 'cards'} you already have stay exactly as they are.` : 'Everything in this backup is already on this phone.'}</div><div class="grow"></div><div class="stack">${RS.cards.length || RS.swatches.length ? btn('Add to this phone', 'doRestore') : ''}${btn('Cancel', 'back', 'quiet')}</div></section>`;
function pickBackup() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => { const f = input.files[0]; if (!f) return;
    try { const d = JSON.parse(await f.text()); if (d.app !== 'colour-hunt' || !Array.isArray(d.cards) || !Array.isArray(d.photos)) throw 0;
      const cards = d.cards.filter((c) => /^\d{4}-\d\d-\d\d$/.test(c.date) && !S.cards[c.date]), ids = new Set(cards.flatMap((c) => [...c.slots, ...(c.tray || [])]).filter(Boolean));
      RS = { made: d.made || S.today, cards, photos: d.photos.filter((p) => ids.has(p.id)), swatches: (d.swatches || []).filter((s) => !S.swatches.some((x) => x.id === s.id)), have: d.cards.length - cards.length };
      go('confirmRestore', {}, { replace: true });
    } catch { go('restore', { bad: true }, { replace: true }); } };
  input.click();
}
async function doRestore() {
  try {
    for (const p of RS.photos) { const photo = { id: p.id, date: p.date, takenAt: p.takenAt, source: p.source, blob: await dataToBlob(p.data) }; await db.put('photos', p.id, photo); S.photos[p.id] = photo; }
    for (const c of RS.cards) { const card = { date: c.date, size: [9, 12, 15].includes(c.size) ? c.size : 15, slots: c.slots.map((x) => x || null), tray: c.tray || [] }; await saveCard(card); S.cards[c.date] = card; }
    for (const s of RS.swatches) { await db.put('swatches', s.id, s); S.swatches.push(s); }
    await refreshStorage(); const a = RS.cards.length, b = RS.swatches.length; RS = null; go('settings', {}, { reset: true }); toast('Restored.', `${a} ${a === 1 ? 'card' : 'cards'} and ${b} ${b === 1 ? 'colour' : 'colours'} added`);
  } catch { saveFailed(); }
}
const setupSheet = () => sheet(`<h2>Set up your phone</h2><div class="rows">${rowBtn('phone', 'iPhone', 'Show the Safari steps', 'go', 'data-v="iphone" data-about="1"')}${rowBtn('phone', 'Android', 'Show install options', 'go', 'data-v="android" data-about="1"')}</div>${btn('Cancel', 'closeSheet', 'quiet')}`);

// ---------- actions ----------
const A = {
  back, closeSheet,
  go: (el) => go(el.dataset.v, { id: el.dataset.id, fromAbout: !!el.dataset.about }),
  ob: (el) => go(el.dataset.v),
  tab: (el) => go(el.dataset.v, {}, { reset: true }),
  tabHome: () => go('today', {}, { reset: true }),
  afterReveal: () => { if (standalone) return go('size'); if (isIOS) return go('iphone'); if (isAndroid) return go('android');
    sheet(`<h2>Set up your phone</h2><div class="rows">${rowBtn('phone', 'iPhone', 'Show the Safari steps', 'ob', 'data-v="iphone"')}${rowBtn('phone', 'Android', 'Show install options', 'ob', 'data-v="android"')}</div>${btn('Skip for now', 'ob', 'quiet', 'data-v="size"')}`); },
  install: async () => { if (S.installPrompt) { S.installPrompt.prompt(); await S.installPrompt.userChoice.catch(() => {}); S.installPrompt = null; } if (!S.settings.onboarded) go('size'); else back(); },
  obSize: (el) => go('size', { n: +el.dataset.n }, { replace: true }),
  startHunting: async (el) => { S.settings.onboarded = true; S.settings.defaultSize = +el.dataset.n; S.settings.lastDay = S.today; await saveSettings(); const c = await ensureToday(); if (!filled(c) && c.size !== S.settings.defaultSize) { c.size = S.settings.defaultSize; c.slots = Array(c.size).fill(null); await saveCard(c); } go('today', {}, { reset: true }); },
  startDay: () => go('today', {}, { reset: true }),
  seeYesterday: () => { S.stack = [{ v: 'today' }]; go('past', { date: prevDay(S.today) }); },
  add: (el) => openAdd(S.cards[el.dataset.d] || todayCard(), el),
  camera: (el) => openAdd(todayCard(), el),
  popCamera: () => { closePopover(); go('camera'); },
  popPick: (el) => { closePopover(); pickPhoto(el.dataset.d); },
  toastAct: () => { const run = toastRun; toastRun = null; clearTimeout(toastTimer); document.querySelector('.toast')?.remove(); run?.(); },
  flip: (el) => { flipTurns += 180; el.firstElementChild.style.transform = `rotate(${flipTurns}deg)`; facing = facing === 'user' ? 'environment' : 'user'; startCam(); },
  zoomTo: (el) => zoomTo(+el.dataset.z),
  shoot: async () => { const v = document.getElementById('vid'); if (!v?.videoWidth) return; const blob = await toSquare(v, { mirror: facing === 'user', zoom: ZM && !ZM.hw ? ZM.v : 1 }); S.shot = blob; go('review', { url: URL.createObjectURL(blob), at: Date.now() }); },
  keep: async () => { const card = todayCard(); try { const i = await addPhoto(card, S.shot, Date.now(), 'camera'); go('today', { newIdx: i }, { reset: true }); filled(card) === card.size ? toast('Card complete.', `All ${card.size} squares`) : toast("Added to today's card.", `${filled(card)} of ${card.size}`); } catch { saveFailed(S.shot); } },
  pick: (el) => pickPhoto(el.dataset.d),
  edit: () => { ED = { msg: '', swap: null, tray: null }; go('edit'); },
  doneEdit: () => go('today', {}, { reset: true }),
  cell: async (el) => { const i = +el.dataset.i, v = cur().v, date = el.closest('.grid').dataset.d, card = S.cards[date], id = card.slots[i];
    if (v !== 'edit') return id && go('photo', { id });
    if (ED.tray) return trayPlace(ED.tray, i);
    if (ED.swap != null) { if (ED.swap !== i) { [card.slots[i], card.slots[ED.swap]] = [card.slots[ED.swap], card.slots[i]]; await saveCard(card); ED.msg = 'Photos swapped.'; } ED.swap = null; return render(); }
    if (!id) return;
    sheet(`<h2 class="sm">Square ${i + 1}</h2><div class="rows">${rowBtn('arrow', 'Swap with another square', 'Choose the square it trades places with', 'swapStart', `data-i="${i}"`)}${rowBtn('tray', 'Move to tray', 'Keeps the photo and frees the square', 'toTray', `data-i="${i}"`)}</div>${btn('Cancel', 'closeSheet', 'quiet')}`); },
  swapStart: (el) => { ED.swap = +el.dataset.i; render(); },
  toTray: async (el) => { const card = todayCard(), i = +el.dataset.i; card.tray.push(card.slots[i]); card.slots[i] = null; await saveCard(card); ED.msg = 'Photo moved to the tray.'; render(); },
  sizeSheet: (el) => sizeSheet(+el.dataset.n),
  applySize: (el) => applySize(+el.dataset.n),
  traySheet, trayPhoto: (el) => trayPhotoSheet(el.dataset.id),
  trayPut: (el) => trayPlace(el.dataset.id, +el.dataset.i),
  trayChoose: (el) => { ED.tray = el.dataset.id; ED.swap = null; render(); },
  trayDelete: (el) => sheet(`<img class="thumb" src="${photoURL(S.photos[el.dataset.id])}" alt=""><h2>Delete this photo?</h2><p>It will be removed from Colour Hunt for good. If it came from your camera roll, that copy is untouched.</p>${btn('Delete photo', 'trayDeleteDo', '', `data-id="${el.dataset.id}"`)}${btn('Keep it', 'closeSheet', 'quiet')}`),
  trayDeleteDo: async (el) => { const id = el.dataset.id, card = todayCard(); card.tray = card.tray.filter((x) => x !== id); await saveCard(card); await db.del('photos', id); delete S.photos[id]; dropURL(id); refreshStorage(); ED.msg = 'Photo deleted.'; render(); },
  openCard: (el) => go('past', { date: el.dataset.d }),
  share: (el) => go('share', { date: el.dataset.d }),
  doShare: async () => { if (EX) await shareFile(EX.blob, EX.name, 'image/png', 'Image saved.'); },
  saveImage: () => { if (EX) { download(EX.blob, EX.name); toast('Image saved.'); } },
  usePick: () => PICK && go('sampled'),
  saveSwatch: async () => { const ph = S.photos[PICK.photoId], s = { id: uid(), hex: PICK.hex, family: PICK.family, photoId: ph.id, cardDate: ph.date, square: squareOf(ph), createdAt: Date.now() };
    await db.put('swatches', s.id, s); S.swatches.push(s); S.stack = S.stack.filter((x) => x.v !== 'pick' && x.v !== 'sampled'); render(); toast('Saved to your library.', `${cap(s.family)} family`); },
  swatch: (el) => go('swatch', { id: el.dataset.id }),
  moveSheet: (el) => moveSheet(el.dataset.id),
  movePick: (el) => moveSheet(el.dataset.id, el.dataset.f),
  moveDo: async (el) => { const s = S.swatches.find((x) => x.id === el.dataset.id); s.family = el.dataset.f; await db.put('swatches', s.id, s); go('library', { mark: s.id }, { reset: true }); toast(`Moved to ${s.family}.`); },
  removeSheet: (el) => sheet(`<h2 class="sm">Remove this colour?</h2><p>This only removes the swatch from your library. The original photo stays on its card.</p>${btn('Remove from library', 'removeDo', '', `data-id="${el.dataset.id}"`)}${btn('Cancel', 'closeSheet', 'quiet')}`),
  removeDo: async (el) => { await db.del('swatches', el.dataset.id); S.swatches = S.swatches.filter((x) => x.id !== el.dataset.id); go('library', {}, { reset: true }); toast('Removed from your library.'); },
  cardsMode: async (el) => { S.settings.cardsView = el.dataset.m; await saveSettings(); go('cards', { mode: el.dataset.m }, { replace: true }); },
  defaultSheet: () => sheet(`<h2>New cards start at</h2><p>Choose a size for new cards.</p><div class="tiles">${[9, 12, 15].map((n) => `<button class="tile" style="height:64px" data-a="defaultSet" data-n="${n}" aria-pressed="${n === (S.settings.defaultSize || 15)}"><span style="font-size:14px;font-weight:500">${n} photos</span></button>`).join('')}</div>${btn('Cancel', 'closeSheet', 'quiet')}`),
  defaultSet: async (el) => { S.settings.defaultSize = +el.dataset.n; await saveSettings(); render(); },
  setupSheet, makeBackup, pickBackup, doRestore,
};
document.addEventListener('click', (e) => { if (S.justDragged) return; const el = e.target.closest('[data-a]'); if (!el || el.disabled || !A[el.dataset.a]) return; e.preventDefault(); A[el.dataset.a](el, e); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeSheet(); closePopover(); } });

// ---------- boot ----------
addEventListener('online', () => { S.online = true; if (cur()?.v === 'today') render(); });
addEventListener('offline', () => { S.online = false; if (cur()?.v === 'today') render(); });
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installPrompt = e; });
async function rollover() {            // a new colour day begins at local midnight: new colour, fresh card
  const k = dayKey(); if (k === S.today) return;
  S.today = k; await ensureToday();
  if (S.settings.onboarded) { S.settings.lastDay = k; await saveSettings(); go('newday', {}, { reset: true }); }
}
// One clock drives the countdown and the day change. It ticks every second, fires again exactly at midnight,
// and runs whenever the app comes back to the foreground, so neither is ever stale.
let midnightTimer;
function tick() {
  if (dayKey() !== S.today) rollover();
  else { const el = document.getElementById('left'); if (el) el.textContent = timeLeft(); }
  clearTimeout(midnightTimer); midnightTimer = setTimeout(tick, msToMidnight() + 5);
}
setInterval(tick, 1000); tick();
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && tick());
addEventListener('pageshow', tick); addEventListener('focus', tick);

(async function boot() {
  S.settings = (await db.get('kv', 'settings')) || {};
  for (const c of await db.all('cards')) S.cards[c.date] = c;
  for (const p of await db.all('photos')) S.photos[p.id] = p;
  S.swatches = await db.all('swatches');
  navigator.storage?.persist?.().catch(() => {});
  await refreshStorage();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!S.settings.onboarded) return go(standalone && isIOS ? 'allset' : 'welcome', {}, { reset: true });
  await ensureToday();
  if (S.settings.lastDay !== S.today) { S.settings.lastDay = S.today; await saveSettings(); return go('newday', {}, { reset: true }); }
  go('today', {}, { reset: true });
})();
