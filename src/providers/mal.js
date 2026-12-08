// Provider de MyAnimeList (API v2 REST). Lee la lista actual y escribe progreso.
import { MAL, STATUS } from '../config.js';
import { ensureMalToken } from '../lib/auth.js';
import { tr } from '../i18n.js';
import { jstToUnix, nextBroadcastAt } from '../lib/broadcast.js';
import { toCalEntry } from '../lib/calendar.js';

const FROM_MAL = {
  watching: STATUS.WATCHING,
  reading: STATUS.WATCHING,
  completed: STATUS.COMPLETED,
  on_hold: STATUS.PAUSED,
  dropped: STATUS.DROPPED,
  plan_to_watch: STATUS.PLANNING,
  plan_to_read: STATUS.PLANNING,
};

function toMalStatus(canonical, type) {
  switch (canonical) {
    case STATUS.WATCHING:
    case STATUS.REPEATING:
      return type === 'anime' ? 'watching' : 'reading';
    case STATUS.COMPLETED:
      return 'completed';
    case STATUS.PAUSED:
      return 'on_hold';
    case STATUS.DROPPED:
      return 'dropped';
    case STATUS.PLANNING:
    default:
      return type === 'anime' ? 'plan_to_watch' : 'plan_to_read';
  }
}

async function apiFetch(path, { method = 'GET', body } = {}) {
  const token = await ensureMalToken();
  const opts = {
    method,
    headers: { Authorization: `Bearer ${token}` },
  };
  if (body) {
    opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    opts.body = body;
  }
  const res = await fetch(`${MAL.api}${path}`, opts);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(tr('err.malUnexpected'));
  }
  if (json.error) throw new Error(json.message || json.error);
  return json;
}

// Lista de un estado (anime o manga) del usuario, última actualización primero. MAL entrega hasta
// 1 000 por petición: se pide por páginas (offset) mientras haya más.
// type: 'anime' | 'manga'; status: WATCHING | COMPLETED | PAUSED | DROPPED | PLANNING
export async function getByStatus(type, status) {
  const listPath = type === 'anime' ? 'animelist' : 'mangalist';
  const malStatus = toMalStatus(status, type);
  const fields =
    type === 'anime'
      ? 'list_status,num_episodes,status,main_picture,alternative_titles,broadcast'
      : 'list_status,num_chapters,status,main_picture,alternative_titles';
  const items = [];
  for (let offset = 0; offset < 5000; offset += 1000) {
    const data = await apiFetch(
      `/users/@me/${listPath}?status=${malStatus}&sort=list_updated_at&limit=1000&offset=${offset}&nsfw=true&fields=${fields}`,
    );
    for (const row of data.data || []) {
      const node = row.node;
      const ls = row.list_status || {};
      items.push({
        provider: 'mal',
        id: node.id,
        title: node.title,
        total: (type === 'anime' ? node.num_episodes : node.num_chapters) || 0,
        image: node.main_picture?.large || node.main_picture?.medium || '',
        status: FROM_MAL[ls.status] || STATUS.WATCHING,
        // MAL no expone el próximo episodio; no se cruza con AniList (cada sitio es independiente).
        airingEp: null,
        next: null,
        // Solo para ordenar/mostrar: próxima emisión estimada con el horario semanal (broadcast) de MAL.
        nextAt: type === 'anime' && node.status === 'currently_airing' ? nextBroadcastAt(node.broadcast) : null,
        // Estado de emisión/publicación del medio (currently_airing / finished_airing
        // para anime; currently_publishing / finished para manga).
        release:
          node.status === 'currently_airing' || node.status === 'currently_publishing'
            ? 'releasing'
            : node.status === 'finished_airing' || node.status === 'finished'
            ? 'finished'
            : 'other',
        progress: (type === 'anime' ? ls.num_episodes_watched : ls.num_chapters_read) || 0,
        score: ls.score || 0,
      });
    }
    if (!data.paging?.next) break;
  }
  return items;
}

export const getCurrent = (type) => getByStatus(type, 'WATCHING');

// --- Calendario: viendo + en emisión y planeados sin estrenar ---------------------------------

const CAL_FIELDS =
  'list_status,num_episodes,status,main_picture,start_date,end_date,start_season,broadcast,media_type,source,average_episode_duration';

export async function getCalendar() {
  const out = [];
  for (const malStatus of ['watching', 'plan_to_watch']) {
    for (let offset = 0; offset < 5000; offset += 1000) {
      const data = await apiFetch(`/users/@me/animelist?status=${malStatus}&limit=1000&offset=${offset}&nsfw=true&fields=${CAL_FIELDS}`);
      for (const row of data.data || []) {
        const n = row.node;
        if (n.status !== 'currently_airing' && n.status !== 'not_yet_aired') continue;
        const ls = row.list_status || {};
        const airing = n.status === 'currently_airing';
        // MAL no da el horario del ep. 1: fecha de estreno + hora de emisión (JST) como estimación.
        const premiereAt = airing ? null : jstToUnix(n.start_date, n.broadcast?.start_time);
        const entry = toCalEntry({
          provider: 'mal',
          id: n.id,
          title: n.title,
          image: n.main_picture?.medium || n.main_picture?.large || '',
          color: null,
          listStatus: FROM_MAL[ls.status] || STATUS.WATCHING,
          media: humanStatus(n.status),
          startDate: n.start_date || '',
          endDate: n.end_date || '',
          season: n.start_season ? { season: n.start_season.season, year: n.start_season.year } : null,
          episodes: n.num_episodes || null,
          progress: ls.num_episodes_watched || 0,
          slotAt: airing ? nextBroadcastAt(n.broadcast) : premiereAt,
          slotEp: airing ? null : premiereAt ? 1 : null,
          premiereAt,
          premiereExact: false,
          format: n.media_type ? String(n.media_type).replace(/_/g, ' ').toUpperCase() : '',
          duration: n.average_episode_duration ? Math.round(n.average_episode_duration / 60) : null,
          source: n.source ? String(n.source).replace(/_/g, ' ') : '',
        });
        if (entry) out.push(entry);
      }
      if (!data.paging?.next) break;
    }
  }
  return out;
}

// Escribe progreso/estado en MAL.
export async function save(id, type, { progress, status }) {
  const field = type === 'anime' ? 'num_watched_episodes' : 'num_chapters_read';
  const body = new URLSearchParams({
    status: toMalStatus(status, type),
    [field]: String(progress),
  }).toString();
  return apiFetch(`/${type}/${id}/my_list_status`, { method: 'PUT', body });
}

// Busca un título por id.
export async function lookup(id, type) {
  return apiFetch(`/${type}/${id}?fields=id,title`);
}

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}
// Los estados de MAL se pasan a los mismos códigos que usa AniList (la UI los traduce).
function humanStatus(s) {
  const map = {
    currently_airing: 'RELEASING',
    currently_publishing: 'RELEASING',
    finished_airing: 'FINISHED',
    finished: 'FINISHED',
    not_yet_aired: 'NOT_YET_RELEASED',
    not_yet_published: 'NOT_YET_RELEASED',
    on_hiatus: 'HIATUS',
    discontinued: 'DISCONTINUED',
  };
  return map[s] || s || '';
}

// Jikan: API no oficial de MAL (scrapea MAL). La API oficial de MAL no expone
// personajes ni enlaces de streaming/externos, así que los tomamos de Jikan.
async function jikan(path) {
  const res = await fetch(`https://api.jikan.moe/v4${path}`);
  if (!res.ok) throw new Error(`Jikan ${res.status}`);
  return res.json();
}

// Extras de Jikan (personajes, streaming, enlaces externos). Se piden aparte del
// detalle principal porque Jikan es lento y tiene rate-limit; así el detalle se
// muestra al instante y esto llega después.
export async function getExtras(id, type) {
  const out = { characters: [], streaming: [], externalLinks: [] };
  const [chars, stream, ext] = await Promise.allSettled([
    jikan(`/${type}/${id}/characters`),
    type === 'anime' ? jikan(`/anime/${id}/streaming`) : Promise.resolve(null),
    jikan(`/${type}/${id}/external`),
  ]);
  if (chars.status === 'fulfilled' && chars.value?.data) {
    out.characters = chars.value.data.slice(0, 12).map((c) => ({
      name: c.character?.name || '',
      role: c.role || '',
      image: c.character?.images?.jpg?.image_url || '',
    }));
  }
  if (stream.status === 'fulfilled' && stream.value?.data) {
    out.streaming = stream.value.data.map((s) => ({ site: s.name, url: s.url, icon: '' }));
  }
  if (ext.status === 'fulfilled' && ext.value?.data) {
    out.externalLinks = ext.value.data.map((e) => ({ site: e.name, url: e.url, icon: '' }));
  }
  return out;
}

// Detalle principal (rápido). Los extras (Jikan) se piden con getExtras.
// Clasificación por edad de MAL (códigos de la API) a su etiqueta habitual.
const RATING = { g: 'G', pg: 'PG', pg_13: 'PG-13', r: 'R-17+', 'r+': 'R+', rx: 'Rx' };

export async function getDetail(id, type) {
  const common =
    'id,title,main_picture,alternative_titles,start_date,end_date,synopsis,mean,rank,' +
    'popularity,num_list_users,genres,media_type,status,rating,source,studios,my_list_status';
  const fields =
    type === 'anime'
      ? `${common},num_episodes,start_season,broadcast,average_episode_duration`
      : `${common},num_chapters,num_volumes`;
  const m = await apiFetch(`/${type}/${id}?fields=${fields}`);
  const ls = m.my_list_status || {};
  const detail = {
    provider: 'mal',
    id: m.id,
    type,
    siteUrl: `https://myanimelist.net/${type}/${m.id}`,
    title: m.title,
    titles: {
      romaji: m.alternative_titles?.ja || '',
      english: m.alternative_titles?.en || '',
      native: '',
    },
    image: m.main_picture?.large || m.main_picture?.medium || '',
    banner: '',
    score: m.mean ?? null,
    scoreMax: 10,
    rank: m.rank ?? null,
    popularity: m.popularity ?? null,
    members: m.num_list_users ?? null,
    membersLabel: 'Members',
    status: humanStatus(m.status),
    release:
      m.status === 'currently_airing' || m.status === 'currently_publishing'
        ? 'releasing'
        : m.status === 'finished_airing' || m.status === 'finished'
        ? 'finished'
        : 'other',
    next: null,
    airingEp: null,
    episodes: (type === 'anime' ? m.num_episodes : m.num_chapters) || null,
    volumes: m.num_volumes || null,
    format: m.media_type ? m.media_type.toUpperCase() : '',
    season: m.start_season ? `${cap(m.start_season.season)} ${m.start_season.year}` : '',
    genres: (m.genres || []).map((g) => g.name),
    studios: (m.studios || []).map((s) => s.name),
    source: m.source ? m.source.replace(/_/g, ' ') : '',
    startDate: m.start_date || '',
    endDate: m.end_date || '',
    // MAL no da el horario del episodio 1: se estima con la fecha de estreno + la hora de emisión (JST).
    premiereAt: m.status === 'not_yet_aired' ? jstToUnix(m.start_date, m.broadcast?.start_time) : null,
    premiereExact: false,
    broadcastAt: type === 'anime' && m.status === 'currently_airing' ? nextBroadcastAt(m.broadcast) : null,
    duration: m.average_episode_duration ? Math.round(m.average_episode_duration / 60) : null,
    rating: RATING[m.rating] || '',
    description: m.synopsis || '',
    externalLinks: [],
    streaming: [],
    characters: [],
    my: {
      status: FROM_MAL[ls.status] || null,
      score: ls.score || 0,
      scoreMax: 10,
      progress: (type === 'anime' ? ls.num_episodes_watched : ls.num_chapters_read) || 0,
      startDate: ls.start_date || '',
      finishDate: ls.finish_date || '',
    },
  };
  return detail;
}

// Guarda la entrada completa de "My List".
export async function saveEntry(id, type, { status, score, progress, startDate, finishDate }) {
  const field = type === 'anime' ? 'num_watched_episodes' : 'num_chapters_read';
  const body = new URLSearchParams({
    status: toMalStatus(status, type),
    score: String(Number(score) || 0),
    [field]: String(Number(progress) || 0),
    start_date: startDate || '',
    finish_date: finishDate || '',
  }).toString();
  return apiFetch(`/${type}/${id}/my_list_status`, { method: 'PUT', body });
}

// Usuario conectado (para mostrar @nombre en Opciones).
export async function getMe() {
  const me = await apiFetch('/users/@me');
  return { id: me.id, name: me.name };
}

// --- Buscador global ----------------------------------------------------------

const SEARCH_PAGE_SIZE = 12;

// Una página (12) de resultados de un tipo en MyAnimeList (solo MAL; no se cruza con AniList).
// La API de MAL exige al menos 3 caracteres.
export async function searchPage(q, type, page) {
  const fields = 'mean,media_type,status,start_date,my_list_status,' + (type === 'anime' ? 'num_episodes' : 'num_chapters');
  const offset = (page - 1) * SEARCH_PAGE_SIZE;
  const data = await apiFetch(`/${type}?q=${encodeURIComponent(q)}&limit=${SEARCH_PAGE_SIZE}&offset=${offset}&fields=${fields}`);
  return {
    items: (data.data || []).map((row) => {
      const n = row.node;
      return {
        provider: 'mal',
        id: n.id,
        type,
        title: n.title,
        image: n.main_picture?.large || n.main_picture?.medium || '',
        score: n.mean ?? null,
        format: n.media_type ? String(n.media_type).replace(/_/g, ' ').toUpperCase() : '',
        year: n.start_date ? Number(String(n.start_date).slice(0, 4)) || null : null,
        status: humanStatus(n.status),
        total: (type === 'anime' ? n.num_episodes : n.num_chapters) || 0,
        inList: FROM_MAL[n.my_list_status?.status] || null,
      };
    }),
    hasMore: !!data.paging?.next,
  };
}
