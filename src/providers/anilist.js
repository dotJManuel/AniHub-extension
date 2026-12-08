// Provider de AniList (GraphQL). Lee la lista actual y escribe progreso.
import { ANILIST, STATUS } from '../config.js';
import * as storage from '../lib/storage.js';
import { tr } from '../i18n.js';
import { toCalEntry } from '../lib/calendar.js';

const FROM_ANI = {
  CURRENT: STATUS.WATCHING,
  PLANNING: STATUS.PLANNING,
  COMPLETED: STATUS.COMPLETED,
  DROPPED: STATUS.DROPPED,
  PAUSED: STATUS.PAUSED,
  REPEATING: STATUS.REPEATING,
};
const TO_ANI = {
  [STATUS.WATCHING]: 'CURRENT',
  [STATUS.PLANNING]: 'PLANNING',
  [STATUS.COMPLETED]: 'COMPLETED',
  [STATUS.DROPPED]: 'DROPPED',
  [STATUS.PAUSED]: 'PAUSED',
  [STATUS.REPEATING]: 'REPEATING',
};

async function gql(query, variables) {
  const { anilistToken } = await storage.get('anilistToken');
  if (!anilistToken) throw new Error(tr('err.notAuthAni'));
  const res = await fetch(ANILIST.graphql, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${anilistToken}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors && json.errors.length) {
    const e = json.errors[0];
    if (e.status === 400 || /token/i.test(e.message || '')) {
      await storage.clearProvider('anilist');
      throw new Error(tr('err.aniInvalid'));
    }
    throw new Error(e.message || tr('err.aniGeneric'));
  }
  return json.data;
}

export async function getViewer() {
  const data = await gql(`query { Viewer { id name } }`, {});
  await storage.set({ anilistUser: data.Viewer });
  return data.Viewer;
}

// Estados de AniList que corresponden a cada estado de lista ("viendo" incluye releyendo).
const ANI_STATUSES = {
  WATCHING: ['CURRENT', 'REPEATING'],
  COMPLETED: ['COMPLETED'],
  PAUSED: ['PAUSED'],
  DROPPED: ['DROPPED'],
  PLANNING: ['PLANNING'],
};

const LIST_QUERY = `
query ($userId: Int, $type: MediaType, $statuses: [MediaListStatus], $chunk: Int) {
  MediaListCollection(userId: $userId, type: $type, status_in: $statuses, sort: UPDATED_TIME_DESC, chunk: $chunk, perChunk: 500) {
    hasNextChunk
    lists {
      entries {
        id
        progress
        progressVolumes
        score(format: POINT_100)
        status
        updatedAt
        media {
          id
          idMal
          status
          episodes
          chapters
          nextAiringEpisode { episode timeUntilAiring }
          title { userPreferred }
          coverImage { large }
        }
      }
    }
  }
}`;

// Próximo episodio: `at` = instante (epoch en segundos) en que sale.
function nextOf(n) {
  return n && n.episode != null && n.timeUntilAiring != null
    ? { episode: n.episode, at: Math.floor(Date.now() / 1000) + n.timeUntilAiring }
    : null;
}

// Lista de un estado (anime o manga) del usuario, más reciente primero. AniList entrega la lista en
// bloques de 500; algunos usuarios además la separan por formato (varias listas "Completed …").
// type: 'anime' | 'manga'; status: WATCHING | COMPLETED | PAUSED | DROPPED | PLANNING
export async function getByStatus(type, status) {
  const viewer = await getViewer();
  const seen = new Set();
  const rows = [];
  for (let chunk = 1; chunk <= 20; chunk++) {
    const data = await gql(LIST_QUERY, { userId: viewer.id, type: type.toUpperCase(), statuses: ANI_STATUSES[status], chunk });
    const col = data.MediaListCollection;
    for (const list of col?.lists || []) {
      for (const e of list.entries) {
        if (seen.has(e.media.id)) continue; // las listas personalizadas repiten entradas
        seen.add(e.media.id);
        rows.push({
          at: e.updatedAt || 0,
          item: {
            provider: 'anilist',
            id: e.media.id,
            idMal: e.media.idMal || null,
            listEntryId: e.id,
            title: e.media.title.userPreferred,
            total: (type === 'anime' ? e.media.episodes : e.media.chapters) || 0,
            image: e.media.coverImage?.large || '',
            status: FROM_ANI[e.status] || STATUS.WATCHING,
            // Estado de emisión/publicación del medio (no de mi lista).
            release: e.media.status === 'RELEASING' ? 'releasing'
              : e.media.status === 'FINISHED' ? 'finished' : 'other',
            // Último episodio emitido (el siguiente a emitir menos 1).
            airingEp: e.media.nextAiringEpisode ? e.media.nextAiringEpisode.episode - 1 : null,
            next: nextOf(e.media.nextAiringEpisode),
            progress: e.progress || 0,
            score: e.score || 0,
          },
        });
      }
    }
    if (!col?.hasNextChunk) break;
  }
  return rows.sort((a, b) => b.at - a.at).map((r) => r.item);
}

export const getCurrent = (type) => getByStatus(type, 'WATCHING');

// --- Calendario: viendo + en emisión y planeados sin estrenar ---------------------------------

const CAL_QUERY = `
query ($userId: Int, $chunk: Int) {
  MediaListCollection(userId: $userId, type: ANIME, status_in: [CURRENT, REPEATING, PLANNING], chunk: $chunk, perChunk: 500) {
    hasNextChunk
    lists {
      entries {
        progress
        status
        media {
          id status episodes format duration source(version: 3) season seasonYear
          startDate { year month day }
          endDate { year month day }
          nextAiringEpisode { episode airingAt }
          title { userPreferred }
          coverImage { medium color }
        }
      }
    }
  }
}`;

export async function getCalendar() {
  const viewer = await getViewer();
  const seen = new Set();
  const out = [];
  for (let chunk = 1; chunk <= 20; chunk++) {
    const data = await gql(CAL_QUERY, { userId: viewer.id, chunk });
    const col = data.MediaListCollection;
    for (const list of col?.lists || []) {
      for (const e of list.entries) {
        const m = e.media;
        if (seen.has(m.id) || (m.status !== 'RELEASING' && m.status !== 'NOT_YET_RELEASED')) continue;
        seen.add(m.id);
        const n = m.nextAiringEpisode;
        const entry = toCalEntry({
          provider: 'anilist',
          id: m.id,
          title: m.title.userPreferred,
          image: m.coverImage?.medium || '',
          color: m.coverImage?.color || null,
          listStatus: FROM_ANI[e.status] || STATUS.WATCHING,
          media: m.status,
          startDate: fuzzyPartial(m.startDate),
          endDate: fuzzyPartial(m.endDate),
          season: m.season && m.seasonYear ? { season: m.season, year: m.seasonYear } : null,
          episodes: m.episodes ?? null,
          progress: e.progress || 0,
          slotAt: n?.airingAt ?? null,
          slotEp: n?.episode ?? null,
          // AniList anuncia el horario exacto del episodio 1.
          premiereAt: m.status === 'NOT_YET_RELEASED' && n?.episode === 1 ? n.airingAt : null,
          premiereExact: true,
          format: m.format ? String(m.format).replace(/_/g, ' ') : '',
          duration: m.duration ?? null,
          source: m.source ? String(m.source).replace(/_/g, ' ').toLowerCase() : '',
        });
        if (entry) out.push(entry);
      }
    }
    if (!col?.hasNextChunk) break;
  }
  return out;
}

// Escribe progreso/estado en AniList.
export async function save(mediaId, { progress, status }) {
  const query = `
    mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus) {
      SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status) {
        id status progress
      }
    }`;
  const variables = {
    mediaId,
    progress,
    status: TO_ANI[status] || 'CURRENT',
  };
  const data = await gql(query, variables);
  return data.SaveMediaListEntry;
}

// Busca un medio por id/idMal.
export async function lookup({ id, idMal, type }) {
  const selector = id ? `id: ${Number(id)}` : `idMal: ${Number(idMal)}`;
  const data = await gql(
    `query { Media(${selector}, type: ${type.toUpperCase()}) { id idMal title { userPreferred } } }`,
    {},
  );
  return data.Media;
}

function cap(s) {
  return s ? s.charAt(0) + s.slice(1).toLowerCase() : '';
}
// Fecha de AniList que puede venir incompleta -> "AAAA", "AAAA-MM" o "AAAA-MM-DD" ('' si no hay año).
function fuzzyPartial(fd) {
  if (!fd?.year) return '';
  const p = (n) => String(n).padStart(2, '0');
  return fd.month ? (fd.day ? `${fd.year}-${p(fd.month)}-${p(fd.day)}` : `${fd.year}-${p(fd.month)}`) : String(fd.year);
}

function fuzzyToStr(fd) {
  if (fd && fd.year && fd.month && fd.day) {
    return `${String(fd.year).padStart(4, '0')}-${String(fd.month).padStart(2, '0')}-${String(fd.day).padStart(2, '0')}`;
  }
  return '';
}
function strToFuzzy(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? { year: +m[1], month: +m[2], day: +m[3] } : { year: null, month: null, day: null };
}
// El estado de emisión se guarda como código de AniList (RELEASING, FINISHED…); la UI lo traduce.
function humanStatus(s) {
  return s || '';
}

const DETAIL_QUERY = `
query ($id: Int, $type: MediaType) {
  Media(id: $id, type: $type) {
    id idMal type siteUrl
    title { userPreferred romaji english native }
    coverImage { large }
    bannerImage
    averageScore meanScore popularity favourites
    rankings { rank type allTime }
    status episodes chapters volumes format season seasonYear
    startDate { year month day }
    endDate { year month day }
    duration source(version: 3) isAdult
    nextAiringEpisode { episode timeUntilAiring }
    genres
    description(asHtml: false)
    studios(isMain: true) { nodes { name } }
    externalLinks { site url type icon color }
    characters(sort: ROLE, perPage: 12) {
      edges { role node { name { userPreferred } image { medium } } }
    }
    mediaListEntry {
      score(format: POINT_100) progress status
      startedAt { year month day }
      completedAt { year month day }
    }
  }
}`;

// Detalle completo de un título.
export async function getDetail(id, type) {
  const data = await gql(DETAIL_QUERY, { id: Number(id), type: type.toUpperCase() });
  const m = data.Media;
  const ratedRank = (m.rankings || []).find((r) => r.type === 'RATED' && r.allTime)?.rank ?? null;
  const links = m.externalLinks || [];
  return {
    provider: 'anilist',
    id: m.id,
    type,
    siteUrl: m.siteUrl,
    title: m.title.userPreferred,
    titles: { romaji: m.title.romaji, english: m.title.english, native: m.title.native },
    image: m.coverImage?.large || '',
    banner: m.bannerImage || '',
    score: m.averageScore ?? m.meanScore ?? null,
    scoreMax: 100,
    rank: ratedRank,
    popularity: m.popularity ?? null,
    members: m.favourites ?? null,
    membersLabel: 'Favorites',
    status: humanStatus(m.status),
    release: m.status === 'RELEASING' ? 'releasing' : m.status === 'FINISHED' ? 'finished' : 'other',
    airingEp: m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : null,
    next: nextOf(m.nextAiringEpisode),
    episodes: (type === 'anime' ? m.episodes : m.chapters) ?? null,
    volumes: m.volumes ?? null,
    format: m.format || '',
    season: m.season ? `${cap(m.season)} ${m.seasonYear || ''}`.trim() : '',
    genres: m.genres || [],
    studios: (m.studios?.nodes || []).map((s) => s.name),
    source: m.source ? String(m.source).replace(/_/g, ' ').toLowerCase() : '',
    startDate: fuzzyPartial(m.startDate),
    endDate: fuzzyPartial(m.endDate),
    // AniList ya conoce el horario del episodio 1 cuando está anunciado (fecha y hora exactas).
    premiereAt: m.status === 'NOT_YET_RELEASED' ? nextOf(m.nextAiringEpisode)?.at ?? null : null,
    premiereExact: true,
    broadcastAt: m.status === 'RELEASING' ? nextOf(m.nextAiringEpisode)?.at ?? null : null,
    duration: m.duration ?? null,
    rating: m.isAdult ? '18+' : '',
    description: m.description || '',
    externalLinks: links
      .filter((l) => l.type !== 'STREAMING')
      .map((l) => ({ site: l.site, url: l.url, icon: l.icon || '' })),
    streaming: links
      .filter((l) => l.type === 'STREAMING')
      .map((l) => ({ site: l.site, url: l.url, icon: l.icon || '' })),
    characters: (m.characters?.edges || []).map((e) => ({
      name: e.node.name.userPreferred,
      role: cap(e.role || ''),
      image: e.node.image?.medium || '',
    })),
    my: {
      status: FROM_ANI[m.mediaListEntry?.status] || null,
      score: m.mediaListEntry?.score || 0,
      scoreMax: 100,
      progress: m.mediaListEntry?.progress || 0,
      startDate: fuzzyToStr(m.mediaListEntry?.startedAt),
      finishDate: fuzzyToStr(m.mediaListEntry?.completedAt),
    },
  };
}

// Guarda la entrada completa de "My List".
export async function saveEntry(id, type, { status, score, progress, startDate, finishDate }) {
  const query = `
    mutation ($mediaId: Int, $status: MediaListStatus, $scoreRaw: Int, $progress: Int, $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput) {
      SaveMediaListEntry(mediaId: $mediaId, status: $status, scoreRaw: $scoreRaw, progress: $progress, startedAt: $startedAt, completedAt: $completedAt) {
        id
      }
    }`;
  const variables = {
    mediaId: Number(id),
    status: TO_ANI[status] || 'CURRENT',
    scoreRaw: Number(score) || 0,
    progress: Number(progress) || 0,
    startedAt: strToFuzzy(startDate),
    completedAt: strToFuzzy(finishDate),
  };
  return gql(query, variables);
}

const NOTIF_FIELDS = `
      __typename
      ... on AiringNotification { id type episode createdAt media { title { userPreferred } siteUrl coverImage { medium } } }
      ... on FollowingNotification { id type createdAt user { name siteUrl avatar { medium } } }
      ... on ActivityMentionNotification { id type createdAt user { name avatar { medium } } }
      ... on ActivityReplyNotification { id type createdAt user { name avatar { medium } } }
      ... on ActivityLikeNotification { id type createdAt user { name avatar { medium } } }
      ... on ActivityReplyLikeNotification { id type createdAt user { name avatar { medium } } }
      ... on ThreadCommentReplyNotification { id type createdAt user { name avatar { medium } } thread { title siteUrl } }
      ... on RelatedMediaAdditionNotification { id type createdAt media { title { userPreferred } siteUrl coverImage { medium } } }
      ... on MediaDataChangeNotification { id type createdAt media { title { userPreferred } siteUrl coverImage { medium } } }
      ... on MediaMergeNotification { id type createdAt media { title { userPreferred } siteUrl coverImage { medium } } }
      ... on MediaDeletionNotification { id type createdAt deletedMediaTitle }`;

const notifQuery = (reset) => `
query {
  Page(perPage: 25) {
    notifications(resetNotificationCount: ${reset}) { ${NOTIF_FIELDS} }
  }
}`;

// Datos de una notificación tal cual llegan de AniList (sin texto: la frase se arma en la UI).
function notifText(n) {
  const user = n.user?.name || '';
  const media = n.media?.title?.userPreferred || '';
  const cover = n.media?.coverImage?.medium || '';
  const avatar = n.user?.avatar?.medium || '';
  const base = { user, media, thread: n.thread?.title || '', episode: null, url: '', image: '' };
  switch (n.__typename) {
    case 'AiringNotification':
      return { ...base, kind: 'episode', code: 'airing', episode: n.episode ?? null, url: n.media?.siteUrl || '', image: cover };
    case 'RelatedMediaAdditionNotification':
      return { ...base, kind: 'site', code: 'site', url: n.media?.siteUrl || '', image: cover };
    case 'FollowingNotification':
      return { ...base, kind: 'follow', code: 'follow', url: n.user?.siteUrl || '', image: avatar };
    case 'ActivityMentionNotification':
      return { ...base, kind: 'activity', code: 'mention', image: avatar };
    case 'ActivityReplyNotification':
      return { ...base, kind: 'activity', code: 'reply', image: avatar };
    case 'ActivityLikeNotification':
      return { ...base, kind: 'activity', code: 'like', image: avatar };
    case 'ActivityReplyLikeNotification':
      return { ...base, kind: 'activity', code: 'replyLike', image: avatar };
    case 'ThreadCommentReplyNotification':
      return { ...base, kind: 'thread', code: 'threadReply', url: n.thread?.siteUrl || '', image: avatar };
    case 'MediaDataChangeNotification':
      return { ...base, kind: 'data', code: 'dataChange', url: n.media?.siteUrl || '', image: cover };
    case 'MediaMergeNotification':
      return { ...base, kind: 'data', code: 'merge', url: n.media?.siteUrl || '', image: cover };
    case 'MediaDeletionNotification':
      return { ...base, kind: 'data', code: 'deleted', media: n.deletedMediaTitle || '' };
    default:
      return null;
  }
}

// Notificaciones recientes del usuario (requiere sesión AniList).
export async function getNotifications() {
  const data = await gql(notifQuery(false), {});
  const list = data.Page?.notifications || [];
  return list
    .map((n) => {
      const m = notifText(n);
      if (!m) return null;
      return { id: n.id, createdAt: n.createdAt || 0, ...m };
    })
    .filter(Boolean);
}

// Notificaciones sin leer (AniList no marca cada una: son las N más recientes).
export async function getUnreadCount() {
  const data = await gql('query { Viewer { unreadNotificationCount } }', {});
  return data.Viewer?.unreadNotificationCount || 0;
}

// `resetNotificationCount: true` pone el contador de AniList en 0 al cargar.
export async function markNotificationsRead() {
  await gql(notifQuery(true), {});
}

// --- Buscador global ----------------------------------------------------------

const SEARCH_PAGE_SIZE = 12;

const SEARCH_QUERY = `
query ($q: String, $page: Int, $type: MediaType) {
  Page(page: $page, perPage: ${SEARCH_PAGE_SIZE}) {
    pageInfo { hasNextPage }
    media(search: $q, type: $type, sort: SEARCH_MATCH) { ...M }
  }
}
fragment M on Media {
  id
  format
  status
  episodes
  chapters
  averageScore
  startDate { year }
  title { userPreferred }
  coverImage { large }
  mediaListEntry { status }
}`;

// Una página (12) de resultados de un tipo en AniList (solo AniList; no se cruza con MAL).
export async function searchPage(q, type, page) {
  const data = await gql(SEARCH_QUERY, { q, type: type.toUpperCase(), page });
  const p = data.Page;
  return {
    items: (p?.media || []).map((m) => ({
      provider: 'anilist',
      id: m.id,
      type,
      title: m.title.userPreferred,
      image: m.coverImage?.large || '',
      score: m.averageScore ?? null,
      format: m.format ? String(m.format).replace(/_/g, ' ') : '',
      year: m.startDate?.year ?? null,
      status: humanStatus(m.status),
      total: (type === 'anime' ? m.episodes : m.chapters) || 0,
      inList: FROM_ANI[m.mediaListEntry?.status] || null,
    })),
    hasMore: !!p?.pageInfo?.hasNextPage,
  };
}
