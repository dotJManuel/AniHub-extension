// Utilidades compartidas por el popup y la página de opciones: tema, formato e iconos.

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

import { tr } from '../i18n.js';

// Preferencias de UI (el popup y las opciones comparten localStorage: mismo origen).
export const pref = {
  get(k, d = null) {
    try {
      const v = localStorage.getItem(k);
      return v === null ? d : v;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sin almacenamiento */
    }
  },
};

// --- Tema ------------------------------------------------------------------

export function resolveTheme(p = pref.get('theme', 'system')) {
  if (p === 'light' || p === 'dark') return p;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
export function applyTheme() {
  document.documentElement.dataset.theme = resolveTheme();
}
export function toggleTheme() {
  pref.set('theme', resolveTheme() === 'dark' ? 'light' : 'dark');
  applyTheme();
}
// Si el tema es "Sistema", sigue los cambios del sistema.
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (pref.get('theme', 'system') === 'system') applyTheme();
});

// --- Formato -----------------------------------------------------------------

export const pad2 = (n) => String(n).padStart(2, '0');
export const fmtNum = (n) => Number(n).toLocaleString('en-US');

export function slugify(s) {
  return (
    String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'titulo'
  );
}
export const normalize = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function initials(title) {
  const words = String(title || '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '··';
  return (words[0][0] + (words[1] ? words[1][0] : '')).toUpperCase();
}
export function hue(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}
export const coverBg = (title) => {
  const h = hue(title || '');
  return `linear-gradient(160deg, oklch(0.52 0.13 ${h}), oklch(0.28 0.08 ${h}))`;
};

// Escala nativa de la lista de cada sitio: AniList se pide en POINT_100, MAL es 0–10.
const trim = (n) => String(Math.round(n * 10) / 10);
export function displayScore(score, provider, scale) {
  const from = provider === 'anilist' ? 100 : 10;
  if (scale === 'orig' || Number(scale) === from) return trim(score);
  return trim(Number(scale) === 10 ? score / 10 : score * 10);
}

const nowSec = () => Math.floor(Date.now() / 1000);
// Capítulos de atraso: episodios ya emitidos que aún no he visto (solo si el sitio informa del último emitido; AniList).
export function behindOf(i) {
  return i.release === 'releasing' && i.airingEp != null ? Math.max(0, i.airingEp - (i.progress || 0)) : 0;
}


// Momento de la próxima emisión de un item (exacta en AniList, estimada en MAL) o Infinity si no se conoce.
export function nextTime(i) {
  return i.next?.at ?? i.nextAt ?? Infinity;
}

export function shortCountdown(next) {
  const sec = Math.max(0, next.at - nowSec());
  const d = Math.floor(sec / 86400);
  if (d >= 1) return `${d}d`;
  const h = Math.floor(sec / 3600);
  if (h >= 1) return `${h}h`;
  return `${Math.max(1, Math.floor(sec / 60))}m`;
}
export function longCountdown(next) {
  const sec = Math.max(0, next.at - nowSec());
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d >= 1) return `${d}d ${pad2(h)}h`;
  if (h >= 1) return `${h}h ${pad2(m)}m`;
  return `${Math.max(1, m)}m`;
}
export function agoLabel(ms) {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 45) return tr('ago.moment');
  const m = Math.floor(s / 60);
  if (m < 60) return tr('ago.min', { n: Math.max(1, m) });
  const h = Math.floor(m / 60);
  if (h < 24) return tr('ago.hour', { n: h });
  return tr('ago.day', { n: Math.floor(h / 24) });
}
export function timeAgo(unix) {
  if (!unix) return '';
  const s = nowSec() - unix;
  if (s < 60) return `${Math.max(s, 0)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

// Quita HTML y extrae "(Source: X)" de la sinopsis.
export function cleanSynopsis(raw) {
  if (!raw) return { text: '', source: '' };
  let text = String(raw)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&rsquo;/g, "'")
    .trim();
  let source = '';
  const m = /\(\s*Source:\s*([^)]+?)\s*\)\s*$/i.exec(text) || /\[\s*Source:\s*([^\]]+?)\s*\]\s*$/i.exec(text);
  if (m) {
    source = m[1].trim();
    text = text.slice(0, m.index).trim();
  }
  text = text.replace(/\[\s*Written by MAL Rewrite\s*\]\s*$/i, '').trim();
  return { text: text.replace(/\n{3,}/g, '\n\n'), source };
}

// --- Iconos (trazo 1.8) --------------------------------------------------------

const svg = (size, body, extra = '') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

export const icon = {
  refresh: (s = 18) => svg(s, '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  bell: (s = 18) => svg(s, '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
  sun: (s = 18) => svg(s, '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>'),
  moon: (s = 18) => svg(s, '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'),
  sliders: (s = 18) => svg(s, '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'),
  filter: (s = 18) => svg(s, '<path d="M3 5h18l-7 8.5V19l-4-2v-3.5z"/>'),
  search: (s = 18) => svg(s, '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  back: (s = 16) => svg(s, '<path d="M19 12H5M12 19l-7-7 7-7"/>'),
  out: (s = 15) => svg(s, '<path d="M7 17 17 7M7 7h10v10"/>'),
  play: (s = 14) => svg(s, '<path d="M7 4v16l13-8z"/>'),
  checkAll: (s = 18) => svg(s, '<path d="M2 12l5 5L18 6M12 17l1 1 9-11"/>'),
  close: (s = 18) => svg(s, '<path d="M18 6 6 18M6 6l12 12"/>'),
  calendar: (s = 18) => svg(s, '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/>'),
  star: (s = 11) =>
    `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="#A3E635" aria-hidden="true"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`,
};

// Logo: ojo estilo anime con destello (misma figura que el ícono de la PWA).
export const logoMark = (s = 22) =>
  `<svg viewBox="120 110 272 272" width="${s}" height="${s}" fill="none" aria-hidden="true">
    <path d="M146 250 Q256 146 366 250" stroke="currentColor" stroke-width="32" stroke-linecap="round"/>
    <circle cx="256" cy="288" r="64" fill="currentColor"/>
    <circle cx="234" cy="266" r="22" fill="var(--ac)"/>
    <path d="M364 150 L372 172 L394 180 L372 188 L364 210 L356 188 L334 180 L356 172 Z" fill="currentColor"/>
  </svg>`;

export const logoHtml = () =>
  `<span class="logo" aria-label="AniHub"><span class="logo-mark">${logoMark()}</span><span class="logo-word">anihub</span></span>`;

// --- Aviso (toast) ---------------------------------------------------------------

let toastTimer;
export function toast(msg, isErr = false) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast' + (isErr ? ' err' : '')), 2800);
}

// --- Fechas para el detalle (formato según el idioma de la app) ---------------------------------

// Fecha que puede ser parcial: "2027" -> 2027 · "2027-01" -> enero de 2027 · "2027-01-10" -> 10 ene 2027.
export function fmtPartialDate(s, lang) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(s || '');
  if (!m) return '';
  const [, y, mo, d] = m;
  if (!mo) return y;
  const date = new Date(Date.UTC(+y, +mo - 1, d ? +d : 1));
  const opts = d ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' } : { month: 'long', year: 'numeric', timeZone: 'UTC' };
  return new Intl.DateTimeFormat(lang, opts).format(date);
}

// Fecha y hora locales de un momento (segundos Unix).
export function fmtDateTime(unix, lang) {
  return new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(unix * 1000));
}

// Día de la semana y hora locales de un horario semanal.
export function weekdayTime(unix, lang) {
  const d = new Date(unix * 1000);
  return { day: new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(d), time: new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(d) };
}
