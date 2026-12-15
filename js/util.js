// Colour Hunt — data layer. Everything lives on the phone (IndexedDB). No network calls.

export const COLOURS = [
  ['red', '#D7332B'], ['orange', '#EE7B22'], ['yellow', '#F4C92E'], ['brown', '#7A4E2B'],
  ['white', '#FFFFFF'], ['black', '#111111'], ['light grey', '#CFCFCF'], ['dark grey', '#555555'],
  ['light green', '#9BD08A'], ['dark green', '#1F5E3A'], ['light blue', '#9CC7EE'], ['dark blue', '#1F3A6E'],
  ['light purple', '#C3A9E6'], ['dark purple', '#4B2A7A'], ['light pink', '#F6B7CF'], ['dark pink', '#C2337A'],
].map(([name, hex]) => ({ name, hex }));

export const FAMILIES = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'achromatic'];
export const FAMILY_DOT = { red: '#E0352B', orange: '#F07F22', yellow: '#F4C92E', green: '#1F5E3A', blue: '#1F3A6E', purple: '#4B2A7A', pink: '#C2337A', brown: '#7A4E2B', achromatic: '#555555' };
export const HINTS = {
  'red': 'A post box, a bike light, a ripe tomato.', 'orange': 'A traffic cone, a clementine, autumn leaves.', 'yellow': 'A lemon, road markings, a dandelion.',
  'brown': 'A wooden door, coffee beans, a worn boot.', 'white': 'A cloud, a painted wall, a daisy.', 'black': 'A railing, a bike tyre, a cat in the shade.',
  'light grey': 'Pavement, an overcast sky, a pebble.', 'dark grey': 'Wet tarmac, a slate roof, a storm cloud.', 'light green': 'New leaves, a lime, a garden hose.',
  'dark green': 'A hedge, a park bench, a wine bottle.', 'light blue': 'The morning sky, a hydrangea, faded denim.', 'dark blue': 'Denim, a front door, the sky just after sunset.',
  'light purple': 'Lavender, wisteria, a dusk cloud.', 'dark purple': 'An aubergine, a plum, a velvet chair.', 'light pink': 'Blossom, a seashell, a sunrise cloud.', 'dark pink': 'A peony, a raspberry, a bright scarf.',
};

// ---------- dates ----------
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const keyDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const fmt = (k) => { const [y, m, d] = k.split('-'); return `${m}-${d}-${y}`; };               // mm-dd-yyyy
export const weekday = (k) => keyDate(k).toLocaleDateString('en-US', { weekday: 'long' });
export const clock = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
// The colour day runs from local midnight to local midnight. The target is the start of the next calendar day
// in the phone's current time zone (built from year, month, day + 1), never "now + 24 hours", so it is right on
// 23- and 25-hour daylight-saving days and after a change of time zone.
export const msToMidnight = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
export const prevDay = (k) => { const d = keyDate(k); return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)); };
export function timeLeft() {
  const m = Math.max(0, Math.ceil(msToMidnight() / 60000));      // rounded up, so it reads 0 h 00 m only at midnight itself
  return `${Math.floor(m / 60)} h ${pad(m % 60)} m left`;
}

// ---------- the daily colour: the same for everyone on the same calendar date ----------
function order(cycle) {
  let s = ((cycle + 1) * 2654435761 + 0x9e3779b9) >>> 0;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const o = [...Array(16).keys()];
  for (let i = 15; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
  return o;
}
export function colourFor(key) {
  const [y, m, d] = key.split('-').map(Number);
  const n = Math.round(Date.UTC(y, m - 1, d) / 864e5), cycle = Math.floor(n / 16), i = ((n % 16) + 16) % 16;
  const o = order(cycle);
  if (o[0] === order(cycle - 1)[15]) [o[0], o[1]] = [o[1], o[0]];   // never the same colour two days running
  return COLOURS[o[i]];
}
// Icon colour on top of a fill: whichever of black or white has the higher WCAG contrast ratio against it.
export const lum = (hex) => { const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const inkOn = (hex) => { const L = lum(hex); return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? '#000000' : '#ffffff'; };

// ---------- colour maths ----------
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const toHex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
export function hsl(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function familyOf(hex) {
  const [h, s, l] = hsl(hex);
  if (s < 0.12 || l < 0.07 || l > 0.96) return 'achromatic';
  if (h >= 12 && h < 48 && l < 0.5 && s < 0.75) return 'brown';
  if (h < 12 || h >= 345) return l > 0.72 ? 'pink' : 'red';
  if (h < 45) return 'orange';
  if (h < 70) return 'yellow';
  if (h < 170) return 'green';
  if (h < 258) return 'blue';
  if (h < 300) return 'purple';
  return 'pink';
}

// ---------- IndexedDB ----------
let dbp;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open('colourhunt', 1);
  r.onupgradeneeded = () => ['kv', 'cards', 'photos', 'swatches'].forEach((s) => r.result.createObjectStore(s));
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}));
const tx = async (store, mode, fn) => {
  const d = await open();
  return new Promise((res, rej) => { const t = d.transaction(store, mode); const q = fn(t.objectStore(store)); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); });
};
export const db = {
  get: (s, k) => tx(s, 'readonly', (o) => o.get(k)),
  put: (s, k, v) => tx(s, 'readwrite', (o) => o.put(v, k)),
  del: (s, k) => tx(s, 'readwrite', (o) => o.delete(k)),
  all: (s) => tx(s, 'readonly', (o) => o.getAll()),
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);


// ---------- capture date ----------
// Every date the photo carries, read from the original file before anything is resized or converted.
// JPEG and HEIC are both covered: the Exif block is found by walking JPEG segments or, in other containers,
// by its signature. XMP dates are read too. Times are the wall-clock time where the photo was taken.
export async function readDates(file) {
  const dates = {};
  try {
    const buf = await file.slice(0, 1024 * 1024).arrayBuffer(), v = new DataView(buf);
    let tiff = -1;
    if (v.getUint16(0) === 0xffd8) {
      for (let o = 2; o + 4 < v.byteLength;) {
        const mk = v.getUint16(o), len = v.getUint16(o + 2);
        if ((mk & 0xff00) !== 0xff00) break;
        if (mk === 0xffe1 && v.getUint32(o + 4) === 0x45786966) { tiff = o + 10; break; }
        o += 2 + len;
      }
    } else {
      for (let o = 0; o + 14 < v.byteLength && tiff < 0; o++) {
        if (v.getUint32(o) === 0x45786966 && v.getUint16(o + 4) === 0 && [0x4949, 0x4d4d].includes(v.getUint16(o + 6))) tiff = o + 6;
      }
    }
    if (tiff >= 0) { try { Object.assign(dates, tiffDates(v, tiff)); } catch { /* damaged Exif block */ } }
    const text = new TextDecoder('latin1').decode(buf);
    for (const [name, tag] of [['XMP DateTimeOriginal', 'exif:DateTimeOriginal'], ['XMP CreateDate', 'xmp:CreateDate'], ['XMP DateCreated', 'photoshop:DateCreated']]) {
      const m = text.match(new RegExp(tag + '(?:="|>)(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})(?::(\\d{2}))?'));
      if (m && m[1] !== '0000') dates[name] = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    }
  } catch { /* unreadable: no dates */ }
  const best = dates.DateTimeOriginal || dates.CreateDate || dates['XMP DateTimeOriginal'] || dates['XMP CreateDate'] || dates['XMP DateCreated'] || dates.DateTime || null;
  return { dates, best };
}
function tiffDates(v, t) {
  const le = v.getUint16(t) === 0x4949, u16 = (o) => v.getUint16(o, le), u32 = (o) => v.getUint32(o, le);
  const ifd = (off) => { const out = {}; for (let i = 0, n = u16(t + off); i < n; i++) { const e = t + off + 2 + i * 12; out[u16(e)] = u32(e + 8); } return out; };
  const str = (at, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = v.getUint8(t + at + i); if (!c) break; s += String.fromCharCode(c); } return s; };
  const date = (at) => { if (at == null) return null; const m = str(at, 19).match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/); return m && m[1] !== '0000' ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null; };
  const out = {}, put = (k, d) => { if (d) out[k] = d; };
  const ifd0 = ifd(u32(t + 4)); put('DateTime', date(ifd0[0x0132]));
  if (ifd0[0x8769]) { const ex = ifd(ifd0[0x8769]); put('DateTimeOriginal', date(ex[0x9003])); put('CreateDate', date(ex[0x9004])); if (ex[0x9011] != null) { const z = str(ex[0x9011], 6); if (/^[+-]\d\d:\d\d$/.test(z)) out.OffsetTimeOriginal = z; } }
  return out;
}
// A photo with no date that has just come from the phone's camera. iPhone hands a new capture to the page as
// "image.jpg" (or .heic) stamped with the current time; a library photo, screenshot or saved file keeps its own name.
export const FRESH_MS = 5 * 60 * 1000;
export const looksFresh = (file, now = Date.now()) => /^image\.(jpe?g|heic|heif)$/i.test(file.name || '') && now - file.lastModified < FRESH_MS && file.lastModified - now < 60 * 1000;

// ---------- images ----------
// Centre-crop a picked photo to a square JPEG. The phone's EXIF orientation is applied, so photos are never saved sideways.
export async function toSquare(file, size = 1080) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
  const w = img.width, h = img.height;
  if (!w || !h) throw new Error('unreadable');
  const s = Math.min(w, h), c = document.createElement('canvas'); c.width = c.height = size;
  c.getContext('2d').drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.86));
}
const urls = new Map();
export const photoURL = (p) => { if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(p.blob)); return urls.get(p.id); };
export const dropURL = (id) => { if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } };
export const blobToData = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
export const dataToBlob = async (d) => (await fetch(d)).blob();
export const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

// ---------- the exported card: fixed 1080 width and header, only the rows change ----------
export const EXPORT_H = { 9: 1200, 12: 1560, 15: 1920 };
export async function renderExport(card, photos, colour) {
  const W = 1080, H = EXPORT_H[card.size], M = 38, CELL = 324, GAP = 16, TOP = 132;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  try { await Promise.all([document.fonts.load('500 44px Inter'), document.fonts.load('400 30px Inter')]); } catch { /* falls back to system font */ }
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = colour.hex; rr(M, 62, 36, 36, 10); g.fill(); g.strokeStyle = '#eef0f3'; g.lineWidth = 2; g.stroke();
  g.textBaseline = 'middle'; g.fillStyle = '#1f2024'; g.font = '500 48px Inter, system-ui, sans-serif'; g.fillText(colour.name, M + 54, 82);
  const nameW = g.measureText(colour.name).width;
  g.fillStyle = '#6b7079'; g.font = '400 34px Inter, system-ui, sans-serif';
  g.fillText('·', M + 54 + nameW + 46, 82); g.fillText(fmt(card.date), M + 54 + nameW + 86, 82);
  const filled = card.slots.filter(Boolean).length; g.textAlign = 'right'; g.fillText(`${filled}/${card.size}`, W - M, 82); g.textAlign = 'left';
  for (let i = 0; i < card.size; i++) {
    const x = M + (i % 3) * (CELL + GAP), y = TOP + Math.floor(i / 3) * (CELL + GAP), p = photos[card.slots[i]];
    g.save(); rr(x, y, CELL, CELL, 28); g.clip();
    if (p) g.drawImage(await loadImg(photoURL(p)), x, y, CELL, CELL); else { g.fillStyle = '#f7f8fa'; g.fillRect(x, y, CELL, CELL); }
    g.restore();
  }
  g.fillStyle = '#6b7079'; g.font = '400 24px "JetBrains Mono", ui-monospace, monospace'; g.textAlign = 'right';
  g.fillText(SITE, W - M, H - (H - TOP - (card.size / 3) * (CELL + GAP) + GAP) / 2);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}
// The address shown on exported cards and in Settings: wherever the app is being served from.
export const SITE = (location.host + location.pathname).replace(/index\.html$/, '').replace(/\/$/, '');
