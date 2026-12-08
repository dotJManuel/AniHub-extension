// Lógica del calendario (sin DOM salvo `averageImageColor`): colocar cada anime en días, repartir barras
// por semana y calcular los episodios semanales. Fechas en días locales "AAAA-MM-DD".
// Misma lógica que la web (anidual-web/src/lib/calendar.ts).
//
// Entrada del calendario (CalEntry):
//   kind: 'air' (viendo + en emisión) | 'plan' (planeado con fecha exacta) | 'season' (solo temporada/mes/año, aprox.)
//   start / end (AAAA-MM-DD), endEstimated, open (en emisión sin fin conocido), approx ("Summer 2027", "2027-04"…),
//   slotAt / slotEp (un horario semanal y su episodio; slotEp null en MAL), premiereAt, premiereExact, …

const DAY = 86_400_000;
const WEEK_S = 7 * 86_400;
const p2 = (n) => String(n).padStart(2, '0');

export const dayKey = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export function parseDay(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
// Diferencia en días entre dos fechas locales (el redondeo absorbe el cambio de horario).
export const diffDays = (a, b) => Math.round((a.getTime() - b.getTime()) / DAY);
const unixDay = (unix) => dayKey(new Date(unix * 1000));

// Mes en que empieza cada temporada de anime.
const SEASON_MONTH = { WINTER: 1, SPRING: 4, SUMMER: 7, FALL: 10 };
const capWord = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const FULL = /^\d{4}-\d{2}-\d{2}$/;

// Dónde empieza algo cuya fecha puede ser parcial: fecha completa (exacta) o el inicio de su temporada / mes / año (aprox.).
export function placeStart(date, season) {
  if (FULL.test(date || '')) return { start: date, approx: '' };
  const sm = season && SEASON_MONTH[String(season.season).toUpperCase()];
  if (season && sm && season.year) return { start: `${season.year}-${p2(sm)}-01`, approx: `${capWord(season.season)} ${season.year}` };
  if (/^\d{4}-\d{2}$/.test(date || '')) return { start: `${date}-01`, approx: date };
  if (/^\d{4}$/.test(date || '')) return { start: `${date}-01-01`, approx: date };
  return null;
}

// Convierte un anime de la lista en una entrada del calendario, o null si no va en él
// (solo: viendo + en emisión, y planeado + aún sin estrenar).
export function toCalEntry(r) {
  const watching = r.listStatus === 'WATCHING' || r.listStatus === 'REPEATING';
  let kind;
  if (watching && r.media === 'RELEASING') kind = 'air';
  else if (r.listStatus === 'PLANNING' && r.media === 'NOT_YET_RELEASED') kind = 'plan';
  else return null;

  // El horario del estreno (ep. 1) manda sobre la fecha: ya está en hora local.
  let placed = r.premiereAt && kind === 'plan' ? { start: unixDay(r.premiereAt), approx: '' } : placeStart(r.startDate, r.season);
  if (!placed) {
    if (kind === 'plan') return null; // sin ninguna fecha: no se puede colocar
    placed = { start: dayKey(new Date()), approx: '' };
  }
  if (kind === 'plan' && placed.approx) kind = 'season';

  let end = null;
  let endEstimated = false;
  let open = false;
  if (kind !== 'season') {
    if (FULL.test(r.endDate || '')) end = r.endDate;
    else if (r.episodes && r.slotAt && r.slotEp != null) {
      end = unixDay(r.slotAt + (r.episodes - r.slotEp) * WEEK_S);
      endEstimated = true;
    } else if (r.episodes && !placed.approx) {
      end = dayKey(addDays(parseDay(placed.start), (r.episodes - 1) * 7));
      endEstimated = true;
    } else if (kind === 'air') open = true;
    if (end && end <= placed.start) end = null;
  }

  return {
    provider: r.provider,
    id: r.id,
    title: r.title,
    image: r.image,
    color: r.color,
    kind,
    listStatus: r.listStatus,
    start: placed.start,
    end,
    endEstimated,
    open,
    approx: placed.approx,
    episodes: r.episodes,
    progress: r.progress,
    slotAt: r.slotAt,
    slotEp: r.slotEp,
    premiereAt: r.premiereAt,
    premiereExact: r.premiereExact,
    format: r.format,
    duration: r.duration,
    source: r.source,
  };
}

// Último día que ocupa una entrada (muy lejano si sigue abierta).
export const lastDay = (e) => (e.open ? '9999-12-31' : e.end || e.start);

// Episodio de una entrada en emisión que sale ese día (según su horario semanal), o null.
export function episodeOn(e, day) {
  if (e.kind !== 'air' || !e.slotAt) return null;
  const slot = new Date(e.slotAt * 1000);
  if (slot.getDay() !== day.getDay()) return null;
  const k = diffDays(day, new Date(slot.getFullYear(), slot.getMonth(), slot.getDate())) / 7;
  const key = dayKey(day);
  if (key < e.start || key > lastDay(e)) return null;
  let ep = null;
  let approx = false;
  if (e.slotEp != null) ep = e.slotEp + k;
  else if (!e.approx) {
    ep = Math.floor(diffDays(day, parseDay(e.start)) / 7) + 1;
    approx = true;
  }
  if (ep != null && (ep < 1 || (e.episodes && ep > e.episodes))) return null;
  return { entry: e, ep, approx, at: e.slotAt + k * WEEK_S, last: !!e.episodes && ep === e.episodes };
}

export const episodesOn = (entries, day) =>
  entries
    .map((e) => episodeOn(e, day))
    .filter(Boolean)
    .sort((a, b) => a.at - b.at);

// Semanas (lunes a domingo) que cubren un mes.
export function monthWeeks(year, month) {
  const first = new Date(year, month, 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const last = new Date(year, month + 1, 0);
  const n = Math.ceil((diffDays(last, start) + 1) / 7);
  return Array.from({ length: n }, (_, i) => addDays(start, i * 7));
}

// Lunes de la semana de una fecha.
export const weekStart = (d) => addDays(d, -((d.getDay() + 6) % 7));

// Elementos de una semana para la vista Mes. Los animes en emisión NO van como barra de inicio a fin
// (con 10–15 a la vez llenarían cada semana): aparecen como su episodio semanal, solo el día que sale,
// igual que un evento semanal de Google Calendar. Si no se conoce su horario, se quedan como barra.
export function weekItems(entries, ws) {
  const out = [];
  for (const e of entries) {
    if (e.kind !== 'air' || !e.slotAt) {
      out.push(e);
      continue;
    }
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i);
      const h = episodeOn(e, d);
      if (!h) continue;
      const k = dayKey(d);
      const epLabel = h.ep != null ? `EP ${h.approx ? '~' : ''}${h.ep}` : 'EP';
      out.push({ ...e, start: k, end: k, open: false, epLabel, epLast: h.last });
    }
  }
  return out;
}

// Barras de una semana repartidas en carriles (como los eventos de varios días de Google Calendar).
export function layoutWeek(entries, ws) {
  const a = dayKey(ws);
  const b = dayKey(addDays(ws, 6));
  const inWeek = entries
    .filter((e) => e.start <= b && lastDay(e) >= a)
    .sort((x, y) => x.start.localeCompare(y.start) || lastDay(y).localeCompare(lastDay(x)) || x.title.localeCompare(y.title));
  const laneEnds = [];
  const bars = inWeek.map((e) => {
    const c0 = Math.max(0, diffDays(parseDay(e.start), ws));
    const c1 = lastDay(e) > b ? 6 : diffDays(parseDay(lastDay(e)), ws);
    let lane = laneEnds.findIndex((x) => x < c0);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(c1);
    } else laneEnds[lane] = c1;
    return { entry: e, c0, c1, lane, contL: e.start < a, contR: lastDay(e) > b };
  });
  return { bars, lanes: laneEnds.length };
}

// --- Color de cada anime ---------------------------------------------------------

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

// Ajusta el color de la portada para que se distinga en tema claro y oscuro.
export function tuneColor(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const [h, s, l] = rgbToHsl(...rgb);
  // Tonos apagados (poca saturación): que se distingan sin ser chillones.
  return hslToHex(h, Math.max(0.22, Math.min(0.36, s)), Math.max(0.58, Math.min(0.66, l)));
}

// Color estable a partir del id cuando no hay color de portada.
export function hashColor(key) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 360;
  return hslToHex(h, 0.32, 0.62);
}

// Texto negro o blanco según la luminancia del fondo.
export function inkFor(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#0b0c0f';
  const [r, g, b] = rgb.map((c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#0b0c0f' : '#ffffff';
}

// Color promedio de una portada (para MAL, que no da color). La extensión puede leer la imagen
// gracias a host_permissions; si falla, null y se usa el color por id.
export async function averageImageColor(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const size = 16;
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    // Promedio ponderado por saturación: el color "de la portada", no el gris del fondo.
    let r = 0;
    let g = 0;
    let b = 0;
    let w = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      const wt = 0.05 + s * (1 - Math.abs(l - 0.5) * 2);
      r += data[i] * wt;
      g += data[i + 1] * wt;
      b += data[i + 2] * wt;
      w += wt;
    }
    if (!w) return null;
    return '#' + [r, g, b].map((x) => Math.round(x / w).toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

// --- Colores distintos entre sí ------------------------------------------------------
// Muchas portadas de AniList comparten tono (naranjas, amarillos…). Se parte del color de cada anime y,
// si otro que coincide en fechas (se ven juntos en el calendario) ya tiene un tono parecido, se gira el
// tono lo mínimo necesario (hasta ±150°). Los que nunca coinciden pueden repetir color sin problema.
// Orden: primero lo que está en emisión (lo más visible), luego estrenos, por fecha.
const HUE_GAP = 30;
export function distinctColors(items) {
  const out = {};
  const done = [];
  for (const it of items) {
    const rgb = hexToRgb(tuneColor(it.color));
    if (!rgb) {
      out[it.key] = it.color;
      continue;
    }
    const [h, s0, l] = rgbToHsl(...rgb);
    const s = Math.max(s0, 0.26); // portadas casi grises: se les da algo de color (sin ser intenso)
    const near = done.filter((d) => d.from <= it.to && it.from <= d.to).map((d) => d.h);
    const dist = (x) =>
      near.reduce((m, u) => {
        const d = Math.abs(u - x) % 360;
        return Math.min(m, d, 360 - d);
      }, 360);
    let best = h;
    let bestD = -1;
    for (let i = 0; i <= 40; i++) {
      const x = (h + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 7.5 + 360) % 360;
      const d = dist(x);
      if (d >= HUE_GAP) {
        best = x;
        break;
      }
      if (d > bestD) {
        bestD = d;
        best = x;
      }
    }
    done.push({ h: best, from: it.from, to: it.to });
    out[it.key] = hslToHex(best, s, l);
  }
  return out;
}

// --- Semana con límite de filas ("+N", como Google Calendar) ---------------------------
// Si una semana tiene más filas de barras que `max`, se muestran `max - 1` y la última fila queda
// para "+N" por día (cuántas barras de ese día quedaron ocultas), o para la barra si solo falta una.
export function capWeek(l, max) {
  const more = Array(7).fill(0);
  // Las barras que cruzan toda la semana (lo que estás viendo en emisión) nunca se ocultan: si no,
  // saldría "+N" en los 7 días por los mismos animes. El límite solo recorta los días saturados.
  const full = l.bars.filter((b) => b.c0 === 0 && b.c1 === 6).length;
  const cap = Math.max(max, full + 2);
  if (l.lanes <= cap) return { bars: l.bars, all: l.bars, lanes: l.lanes, more };
  const keep = cap - 1;
  const hidden = Array.from({ length: 7 }, () => []);
  for (const b of l.bars) if (b.lane >= keep) for (let c = b.c0; c <= b.c1; c++) hidden[c].push(b);
  // Como Google: si en un día solo queda oculta una barra, se muestra en la última fila en vez de "+1".
  const bars = l.bars.filter((b) => b.lane < keep);
  let seg = null;
  for (let c = 0; c < 7; c++) {
    const one = hidden[c].length === 1 ? hidden[c][0] : null;
    if (one && seg && seg.entry === one.entry && seg.c1 === c - 1) seg.c1 = c;
    else {
      if (seg) bars.push(seg);
      seg = one ? { ...one, c0: c, c1: c, lane: keep } : null;
    }
    if (!one) more[c] = hidden[c].length;
  }
  if (seg) bars.push(seg);
  // Bordes: el tramo sigue (‹ ›) si no es el inicio/fin real de la barra dentro de la semana.
  for (const b of bars) {
    if (b.lane !== keep) continue;
    const orig = l.bars.find((x) => x.entry === b.entry);
    b.contL = orig.contL || b.c0 > orig.c0;
    b.contR = orig.contR || b.c1 < orig.c1;
  }
  return { bars, all: l.bars, lanes: cap, more };
}

// Barras que tocan un día (columna) de la semana, en orden de fila.
export const barsOnDay = (all, col) => all.filter((b) => b.c0 <= col && b.c1 >= col).sort((a, b) => a.lane - b.lane);
