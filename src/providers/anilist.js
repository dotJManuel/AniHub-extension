// Provider de AniList (GraphQL). Lee la lista actual y escribe progreso.
import { ANILIST, STATUS } from '../config.js';
import * as storage from '../lib/storage.js';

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
  if (!anilistToken) throw new Error('No autenticado en AniList.');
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
      throw new Error('La sesión de AniList no es válida. Vuelve a conectar.');
    }
    throw new Error(e.message || 'Error de AniList');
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
function humanStatus(s) {
  return (
    {
      RELEASING: 'En emisión',
      FINISHED: 'Finalizado',
      NOT_YET_RELEASED: 'Sin estrenar',
      CANCELLED: 'Cancelado',
      HIATUS: 'En pausa',
    }[s] || s || '—'
  );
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
    source: '',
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

function notifText(n) {
  const user = n.user?.name || 'Alguien';
  const media = n.media?.title?.userPreferred || '';
  const cover = n.media?.coverImage?.medium || '';
  const avatar = n.user?.avatar?.medium || '';
  switch (n.__typename) {
    case 'AiringNotification':
      return { kind: 'episode', text: `Episodio ${n.episode} de ${media}`, url: n.media?.siteUrl, image: cover };
    case 'RelatedMediaAdditionNotification':
      return { kind: 'site', text: media, url: n.media?.siteUrl, image: cover };
    case 'FollowingNotification':
      return { kind: 'follow', text: `${user} empezó a seguirte`, url: n.user?.siteUrl, image: avatar };
    case 'ActivityMentionNotification':
      return { kind: 'activity', text: `${user} te mencionó`, url: '', image: avatar };
    case 'ActivityReplyNotification':
      return { kind: 'activity', text: `${user} respondió a tu actividad`, url: '', image: avatar };
    case 'ActivityLikeNotification':
      return { kind: 'activity', text: `A ${user} le gustó tu actividad`, url: '', image: avatar };
    case 'ActivityReplyLikeNotification':
      return { kind: 'activity', text: `A ${user} le gustó tu respuesta`, url: '', image: avatar };
    case 'ThreadCommentReplyNotification':
      return { kind: 'thread', text: `${user} respondió en ${n.thread?.title || 'un hilo'}`, url: n.thread?.siteUrl, image: avatar };
    case 'MediaDataChangeNotification':
      return { kind: 'data', text: `${media}: datos actualizados`, url: n.media?.siteUrl, image: cover };
    case 'MediaMergeNotification':
      return { kind: 'data', text: `${media}: entradas fusionadas`, url: n.media?.siteUrl, image: cover };
    case 'MediaDeletionNotification':
      return { kind: 'data', text: `${n.deletedMediaTitle || 'Una entrada'} fue eliminada`, url: '', image: '' };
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
      return { id: n.id, kind: m.kind, text: m.text, url: m.url || '', image: m.image || '', createdAt: n.createdAt || 0 };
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
