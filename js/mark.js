// The Colour Hunt mark: four rounded corner brackets framing a dot in today's colour.
// This file is the single source for the mark. The header and the browser-tab icon call it at runtime,
// and tools/make-icons.py reads the template below to produce the installed app icon files.
import { lum } from './util.js';

export const INK = '#1f2024';
/* MARK-TEMPLATE-START */
const TEMPLATE = '<g fill="none" stroke="{ink}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"><path d="M13 37V23a10 10 0 0 1 10-10h14"/><path d="M63 13h14a10 10 0 0 1 10 10v14"/><path d="M87 63v14a10 10 0 0 1-10 10H63"/><path d="M37 87H23a10 10 0 0 1-10-10V63"/></g><circle cx="50" cy="50" r="{r}" fill="{dot}" stroke="{ring}" stroke-width="{rw}"/>';
/* MARK-TEMPLATE-END */

// A light dot gets a thin dark outline so it stays visible on white: contrast against white below 2.2:1.
export const needsRing = (hex) => 1.05 / (lum(hex) + 0.05) < 2.2;
const body = (dot, ink) => { const ring = needsRing(dot); return TEMPLATE.replace('{ink}', ink).replace('{dot}', dot).replace('{ring}', ring ? ink : 'none').replace('{rw}', ring ? 2.5 : 0).replace('{r}', ring ? 13.75 : 15); };

// The bare mark. Brackets take the surrounding text colour unless an ink is given.
export const markSVG = (dot, { size = 30, ink = 'currentColor' } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true" style="display:block">${body(dot, ink)}</svg>`;
// The app icon: the mark on a white square (rounded for the browser tab; the phone rounds installed icons itself).
export const iconSVG = (dot, { size = 512, round = false } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" rx="${round ? 22 : 0}" fill="#ffffff"/><g transform="translate(22 22) scale(0.56)">${body(dot, INK)}</g></svg>`;