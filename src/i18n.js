// Idioma de la interfaz (español / inglés). Solo afecta a los textos y botones de la extensión:
// los datos que mandan las APIs (títulos, sinopsis, géneros, personajes…) se muestran tal cual llegan.
//
// Idioma por defecto: el de la región/navegador (es* -> español; cualquier otro -> inglés).
// El usuario puede forzarlo en Opciones (Sistema · Español · English).
//
// Este módulo lo usan el popup, las opciones y el service worker. La preferencia vive en
// chrome.storage.local (lo único que ve el service worker) y se copia a localStorage para que las
// páginas puedan leerla de forma síncrona.

const es = {
  // --- navegación y cabecera
  'app.home': 'AniHub — inicio',
  'nav.main': 'Navegación principal',
  'nav.list': 'Lista',
  'nav.search': 'Buscar',
  'nav.activity': 'Actividad',
  'nav.settings': 'Ajustes',
  'hdr.source': 'Fuente',
  'hdr.sync': 'Sincronizar',
  'hdr.notifications': 'Notificaciones',
  'hdr.theme': 'Cambiar tema',
  'ui.top': 'Volver arriba',
  'ui.bottom': 'Ir al final',
  'back.list': 'Mi lista',
  'back.search': 'Buscar',
  'back.generic': 'Volver',
  'sourceTitle': 'Fuente de los datos',

  // --- estados de la lista
  'st.watching': 'Viendo',
  'st.reading': 'Leyendo',
  'st.completed': 'Completado',
  'st.paused': 'En pausa',
  'st.dropped': 'Dropeado',
  'st.planning': 'Pendiente',
  'st.repeating': 'Reviendo',
  'st.rereading': 'Releyendo',

  // --- estado de emisión del título (viene de la API como código; aquí solo se traduce la etiqueta)
  'media.RELEASING': 'En emisión',
  'media.FINISHED': 'Finalizado',
  'media.NOT_YET_RELEASED': 'Sin estrenar',
  'media.CANCELLED': 'Cancelado',
  'media.HIATUS': 'En pausa',
  'media.DISCONTINUED': 'Discontinuado',

  // --- lista (Home)
  'home.myList': 'Mi lista',
  'home.animeTotal': 'TOTAL ANIME',
  'home.noAccount': 'Todavía no conectaste ninguna cuenta.',
  'home.notConnected': 'Todavía no conectaste {site}.',
  'home.connectSite': 'Conectar {site}',
  'home.connectAccount': 'Conectar una cuenta',
  'home.statusGroup': 'Estado de la lista',
  'home.filterMenu': 'Filtros y orden',
  'home.searchList': 'Buscar en tu lista…',
  'home.release': 'EMISIÓN',
  'home.sort': 'ORDEN',
  'home.sortRecent': 'Reciente',
  'home.sortAiring': 'Fecha de emisión',
  'home.filterAll': 'Todos',
  'home.filterAiring': 'En emisión',
  'home.filterFinished': 'Finalizado',
  'home.filterPublishing': 'Publicando',
  'home.noResults': 'Sin resultados para tu búsqueda.',
  'home.nothing': 'Nada por aquí.',
  'home.emptyAnime': 'No tienes animes en “{status}”.',
  'home.emptyManga': 'No tienes mangas en “{status}”.',
  'home.showMore': 'Mostrar más ({n})',
  'home.saved': 'Guardado en {site} ({n})',
  'home.notSaved': 'No se guardó: {msg}',

  // --- tarjetas
  'card.view': 'Ver {title}',
  'card.minus': 'Restar uno',
  'card.plus': 'Sumar uno',
  'card.ongoing': 'ongoing',

  // --- buscador global
  'search.title': 'Buscar',
  'search.connectToSearch': 'Conecta {site} para buscar ahí.',
  'search.placeholder': 'Busca un anime o un manga…',
  'search.aria': 'Buscar anime o manga',
  'search.clear': 'Borrar búsqueda',
  'search.all': 'Todo',
  'search.hintEmpty': 'Escribe el nombre de un anime o manga para buscarlo en {site}.',
  'search.hintMin': 'Escribe al menos {n} caracteres.',
  'search.noResults': 'Sin resultados para “{q}”.',
  'search.loadMore': 'Cargar más',
  'common.loading': 'Cargando…',

  // --- detalle y "Mi lista"
  'detail.loading': 'Cargando detalle…',
  'detail.openOn': 'Abrir en {site}',
  'detail.viewFull': 'Ver imagen completa',
  'detail.close': 'Cerrar',
  'detail.genres': 'GÉNEROS',
  'detail.synopsis': 'SINOPSIS',
  'detail.characters': 'PERSONAJES',
  'detail.links': 'ENLACES',
  'detail.info': 'INFORMACIÓN',
  'info.premiere': 'Estreno',
  'info.started': 'Inicio',
  'info.ended': 'Fin',
  'info.broadcast': 'Emisión',
  'info.broadcastVal': '{day} · {time} (hora local)',
  'info.duration': 'Duración',
  'info.durationVal': '{n} min por episodio',
  'info.source': 'Origen',
  'info.rating': 'Clasificación',
  'info.approx': '(aprox.)',
  'info.in': 'en {time}',
  'info.tba': 'Por anunciar',
  'detail.sourceLine': 'fuente: {x}',
  'detail.loadingExtras': 'Cargando personajes y enlaces…',
  'mylist.title': 'Mi lista',
  'mylist.notInList': 'No está en tu lista',
  'mylist.saving': '● guardando…',
  'mylist.error': '● error al guardar',
  'mylist.unsaved': '● sin guardar',
  'mylist.synced': '● sincronizado',
  'mylist.notInListState': '○ no está en tu lista',
  'mylist.edit': 'Editar',
  'mylist.add': 'Agregar',
  'mylist.status': 'ESTADO',
  'mylist.progressEp': 'PROGRESO · EPISODIOS',
  'mylist.progressCh': 'PROGRESO · CAPÍTULOS',
  'mylist.score': 'PUNTUACIÓN · 0–{max}',
  'mylist.start': 'INICIO',
  'mylist.end': 'FIN',
  'mylist.next': 'Siguiente: EP {ep} · en {time}',
  'mylist.savingBtn': 'Guardando…',
  'mylist.saveChanges': 'Guardar cambios',
  'mylist.addToList': 'Agregar a mi lista',
  'mylist.savedTo': 'Guardado en {site}',
  'mylist.failedOn': 'Falló en {site}: {msg}',

  // --- actividad
  'act.title': 'Actividad',
  'act.meta': 'AniList · {n} · {u} sin leer',
  'act.markAll': 'Marcar todo como leído',
  'act.markedAll': 'Todo marcado como leído',
  'act.markFail': 'No se pudo marcar: {msg}',
  'act.onlyAniList': 'Las notificaciones solo están disponibles con AniList; MyAnimeList no ofrece esa API.',
  'act.connectAniList': 'Conectar AniList',
  'act.loading': 'Cargando actividad…',
  'act.none': 'No hay notificaciones.',
  'act.fAll': 'Todo',
  'act.fEpisodes': 'Episodios',
  'act.fSite': 'Nuevos en el sitio',
  'act.thisWeek': 'ESTA SEMANA',
  'act.earlier': 'ANTES',
  'act.unread': 'Sin leer',
  'kind.episode': 'NUEVO EPISODIO',
  'kind.site': 'AÑADIDO AL SITIO',
  'kind.follow': 'NUEVO SEGUIDOR',
  'kind.activity': 'ACTIVIDAD',
  'kind.thread': 'FORO',
  'kind.data': 'CAMBIO EN EL SITIO',
  'kind.other': 'AVISO',
  'notif.someone': 'Alguien',
  'notif.thread': 'un hilo',
  'notif.entry': 'Una entrada',
  'notif.airing': 'Episodio {ep} de {media}',
  'notif.site': '{media}',
  'notif.follow': '{user} empezó a seguirte',
  'notif.mention': '{user} te mencionó',
  'notif.reply': '{user} respondió a tu actividad',
  'notif.like': 'A {user} le gustó tu actividad',
  'notif.replyLike': 'A {user} le gustó tu respuesta',
  'notif.threadReply': '{user} respondió en {thread}',
  'notif.dataChange': '{media}: datos actualizados',
  'notif.merge': '{media}: entradas fusionadas',
  'notif.deleted': '{media} fue eliminada',

  // --- ajustes
  'set.title': 'Ajustes',
  'set.navAria': 'Secciones de ajustes',
  'set.accounts': 'Cuentas',
  'set.appearance': 'Apariencia',
  'set.connectedAccounts': 'Cuentas conectadas',
  'set.accountsSub': 'Inicia sesión con MyAnimeList y AniList para sincronizar tus listas.',
  'set.connected': '● conectado',
  'set.notConnected': '○ sin conectar',
  'set.sync': 'sync {ago}',
  'set.connect': 'Conectar',
  'set.reconnect': 'Reconectar',
  'set.disconnect': 'Desconectar',
  'set.opening': 'Abriendo login de {site}…',
  'set.theme': 'Tema',
  'set.themeSub': 'Sistema sigue la preferencia de tu dispositivo.',
  'set.system': 'Sistema',
  'set.light': 'Claro',
  'set.dark': 'Oscuro',
  'set.defaultSource': 'Fuente predeterminada',
  'set.defaultSourceSub': 'La lista que se abre al entrar.',
  'set.scale': 'Escala de puntuación',
  'set.scaleSub': 'Unifica cómo se muestran los scores en las tarjetas.',
  'set.scaleOrig': 'Original',
  'set.language': 'Idioma',
  'set.languageSub': 'Sistema usa el idioma de tu región. Solo cambia los textos de la app.',

  // --- varios
  'cb.connecting': 'Conectando…',
  'cb.back': 'Volver a Ajustes',
  'ago.moment': 'hace un momento',
  'ago.min': 'hace {n} min',
  'ago.hour': 'hace {n} h',
  'ago.day': 'hace {n} d',

  // --- errores de conexión y de las APIs (los mensajes que vienen de la API se muestran tal cual)
  'err.noAniListId': 'Falta el Client ID de AniList.',
  'err.noMalId': 'Falta el Client ID de MyAnimeList.',
  'err.noLogin': 'No hay un inicio de sesión en curso. Vuelve a intentarlo.',
  'err.noAniListToken': 'AniList no devolvió un token.',
  'err.state': 'El state de OAuth no coincide (posible CSRF).',
  'err.noMalCode': 'MyAnimeList no devolvió un code.',
  'err.malToken': 'Fallo al obtener el token de MAL.',
  'err.notAuthMal': 'No autenticado en MyAnimeList.',
  'err.malExpired': 'La sesión de MyAnimeList expiró. Vuelve a conectar.',
  'err.notAuthAni': 'No autenticado en AniList.',
  'err.aniInvalid': 'La sesión de AniList no es válida. Vuelve a conectar.',
  'err.aniGeneric': 'Error de AniList',
  'err.malUnexpected': 'Respuesta inesperada de MyAnimeList.',

  // --- solo en la extensión
  'search.loadMoreFail': 'No se pudo cargar más: {msg}',
  'opt.accountsSub': 'Inicia sesión con MyAnimeList y AniList. Se abre una ventana de login; si ya tienes la sesión iniciada en el sitio, solo autoriza.',
  'opt.connectedDone': '{site} conectado ✓',
  'err.loginCancelled': 'Login cancelado',
  'err.noMalToken': 'MyAnimeList no devolvió un token.',
};

const en = {
  'app.home': 'AniHub — home',
  'nav.main': 'Main navigation',
  'nav.list': 'List',
  'nav.search': 'Search',
  'nav.activity': 'Activity',
  'nav.settings': 'Settings',
  'hdr.source': 'Source',
  'hdr.sync': 'Sync',
  'hdr.notifications': 'Notifications',
  'hdr.theme': 'Toggle theme',
  'ui.top': 'Back to top',
  'ui.bottom': 'Go to bottom',
  'back.list': 'My list',
  'back.search': 'Search',
  'back.generic': 'Back',
  'sourceTitle': 'Data source',

  'st.watching': 'Watching',
  'st.reading': 'Reading',
  'st.completed': 'Completed',
  'st.paused': 'On hold',
  'st.dropped': 'Dropped',
  'st.planning': 'Planned',
  'st.repeating': 'Rewatching',
  'st.rereading': 'Rereading',

  'media.RELEASING': 'Airing',
  'media.FINISHED': 'Finished',
  'media.NOT_YET_RELEASED': 'Not yet released',
  'media.CANCELLED': 'Cancelled',
  'media.HIATUS': 'On hiatus',
  'media.DISCONTINUED': 'Discontinued',

  'home.myList': 'My list',
  'home.animeTotal': 'TOTAL ANIME',
  'home.noAccount': "You haven't connected any account yet.",
  'home.notConnected': "You haven't connected {site} yet.",
  'home.connectSite': 'Connect {site}',
  'home.connectAccount': 'Connect an account',
  'home.statusGroup': 'List status',
  'home.filterMenu': 'Filters and sort',
  'home.searchList': 'Search your list…',
  'home.release': 'RELEASE',
  'home.sort': 'SORT',
  'home.sortRecent': 'Recent',
  'home.sortAiring': 'Airing date',
  'home.filterAll': 'All',
  'home.filterAiring': 'Airing',
  'home.filterFinished': 'Finished',
  'home.filterPublishing': 'Publishing',
  'home.noResults': 'No results for your search.',
  'home.nothing': 'Nothing here.',
  'home.emptyAnime': 'You have no anime in “{status}”.',
  'home.emptyManga': 'You have no manga in “{status}”.',
  'home.showMore': 'Show more ({n})',
  'home.saved': 'Saved to {site} ({n})',
  'home.notSaved': 'Not saved: {msg}',

  'card.view': 'View {title}',
  'card.minus': 'Subtract one',
  'card.plus': 'Add one',
  'card.ongoing': 'ongoing',

  'search.title': 'Search',
  'search.connectToSearch': 'Connect {site} to search there.',
  'search.placeholder': 'Search for an anime or manga…',
  'search.aria': 'Search anime or manga',
  'search.clear': 'Clear search',
  'search.all': 'All',
  'search.hintEmpty': 'Type the name of an anime or manga to search for it on {site}.',
  'search.hintMin': 'Type at least {n} characters.',
  'search.noResults': 'No results for “{q}”.',
  'search.loadMore': 'Load more',
  'common.loading': 'Loading…',

  'detail.loading': 'Loading details…',
  'detail.openOn': 'Open on {site}',
  'detail.viewFull': 'View full image',
  'detail.close': 'Close',
  'detail.genres': 'GENRES',
  'detail.synopsis': 'SYNOPSIS',
  'detail.characters': 'CHARACTERS',
  'detail.links': 'LINKS',
  'detail.info': 'INFORMATION',
  'info.premiere': 'Premiere',
  'info.started': 'Started',
  'info.ended': 'Ended',
  'info.broadcast': 'Broadcast',
  'info.broadcastVal': '{day} · {time} (local time)',
  'info.duration': 'Duration',
  'info.durationVal': '{n} min per episode',
  'info.source': 'Source',
  'info.rating': 'Rating',
  'info.approx': '(approx.)',
  'info.in': 'in {time}',
  'info.tba': 'TBA',
  'detail.sourceLine': 'source: {x}',
  'detail.loadingExtras': 'Loading characters and links…',
  'mylist.title': 'My list',
  'mylist.notInList': 'Not in your list',
  'mylist.saving': '● saving…',
  'mylist.error': '● save error',
  'mylist.unsaved': '● unsaved',
  'mylist.synced': '● synced',
  'mylist.notInListState': '○ not in your list',
  'mylist.edit': 'Edit',
  'mylist.add': 'Add',
  'mylist.status': 'STATUS',
  'mylist.progressEp': 'PROGRESS · EPISODES',
  'mylist.progressCh': 'PROGRESS · CHAPTERS',
  'mylist.score': 'SCORE · 0–{max}',
  'mylist.start': 'START',
  'mylist.end': 'END',
  'mylist.next': 'Next: EP {ep} · in {time}',
  'mylist.savingBtn': 'Saving…',
  'mylist.saveChanges': 'Save changes',
  'mylist.addToList': 'Add to my list',
  'mylist.savedTo': 'Saved to {site}',
  'mylist.failedOn': 'Failed on {site}: {msg}',

  'act.title': 'Activity',
  'act.meta': 'AniList · {n} · {u} unread',
  'act.markAll': 'Mark all as read',
  'act.markedAll': 'All marked as read',
  'act.markFail': 'Could not mark: {msg}',
  'act.onlyAniList': 'Notifications are only available with AniList; MyAnimeList does not offer that API.',
  'act.connectAniList': 'Connect AniList',
  'act.loading': 'Loading activity…',
  'act.none': 'No notifications.',
  'act.fAll': 'All',
  'act.fEpisodes': 'Episodes',
  'act.fSite': 'New on the site',
  'act.thisWeek': 'THIS WEEK',
  'act.earlier': 'EARLIER',
  'act.unread': 'Unread',
  'kind.episode': 'NEW EPISODE',
  'kind.site': 'ADDED TO THE SITE',
  'kind.follow': 'NEW FOLLOWER',
  'kind.activity': 'ACTIVITY',
  'kind.thread': 'FORUM',
  'kind.data': 'SITE CHANGE',
  'kind.other': 'NOTICE',
  'notif.someone': 'Someone',
  'notif.thread': 'a thread',
  'notif.entry': 'An entry',
  'notif.airing': 'Episode {ep} of {media}',
  'notif.site': '{media}',
  'notif.follow': '{user} started following you',
  'notif.mention': '{user} mentioned you',
  'notif.reply': '{user} replied to your activity',
  'notif.like': '{user} liked your activity',
  'notif.replyLike': '{user} liked your reply',
  'notif.threadReply': '{user} replied in {thread}',
  'notif.dataChange': '{media}: data updated',
  'notif.merge': '{media}: entries merged',
  'notif.deleted': '{media} was deleted',

  'set.title': 'Settings',
  'set.navAria': 'Settings sections',
  'set.accounts': 'Accounts',
  'set.appearance': 'Appearance',
  'set.connectedAccounts': 'Connected accounts',
  'set.accountsSub': 'Sign in with MyAnimeList and AniList to sync your lists.',
  'set.connected': '● connected',
  'set.notConnected': '○ not connected',
  'set.sync': 'sync {ago}',
  'set.connect': 'Connect',
  'set.reconnect': 'Reconnect',
  'set.disconnect': 'Disconnect',
  'set.opening': 'Opening {site} login…',
  'set.theme': 'Theme',
  'set.themeSub': 'System follows your device preference.',
  'set.system': 'System',
  'set.light': 'Light',
  'set.dark': 'Dark',
  'set.defaultSource': 'Default source',
  'set.defaultSourceSub': 'The list that opens on launch.',
  'set.scale': 'Score scale',
  'set.scaleSub': 'Unifies how scores are shown on the cards.',
  'set.scaleOrig': 'Original',
  'set.language': 'Language',
  'set.languageSub': "System uses your region's language. Only changes the app's own text.",

  'cb.connecting': 'Connecting…',
  'cb.back': 'Back to Settings',
  'ago.moment': 'just now',
  'ago.min': '{n} min ago',
  'ago.hour': '{n} h ago',
  'ago.day': '{n} d ago',

  'err.noAniListId': 'The AniList Client ID is missing.',
  'err.noMalId': 'The MyAnimeList Client ID is missing.',
  'err.noLogin': 'There is no sign-in in progress. Try again.',
  'err.noAniListToken': 'AniList did not return a token.',
  'err.state': 'OAuth state mismatch (possible CSRF).',
  'err.noMalCode': 'MyAnimeList did not return a code.',
  'err.malToken': 'Failed to get the MAL token.',
  'err.notAuthMal': 'Not signed in to MyAnimeList.',
  'err.malExpired': 'Your MyAnimeList session expired. Reconnect.',
  'err.notAuthAni': 'Not signed in to AniList.',
  'err.aniInvalid': 'Your AniList session is not valid. Reconnect.',
  'err.aniGeneric': 'AniList error',
  'err.malUnexpected': 'Unexpected response from MyAnimeList.',

  // --- solo en la extensión
  'search.loadMoreFail': 'Could not load more: {msg}',
  'opt.accountsSub': 'Sign in with MyAnimeList and AniList. A login window opens; if you are already signed in on the site, just authorize.',
  'opt.connectedDone': '{site} connected ✓',
  'err.loginCancelled': 'Login cancelled',
  'err.noMalToken': 'MyAnimeList did not return a token.',
};

const DICT = { es, en };
const PREF_KEY = 'langPref';
let current = null;

// Idioma de la región: cualquier variante de español -> 'es'; el resto -> 'en'.
export function detectLang() {
  const l = (typeof navigator !== 'undefined' ? navigator.languages?.[0] || navigator.language : '') || 'en';
  return String(l).toLowerCase().startsWith('es') ? 'es' : 'en';
}

export const resolveLang = (pref) => (pref === 'es' || pref === 'en' ? pref : detectLang());

// Páginas (popup / opciones): lectura síncrona desde localStorage.
export function getLangPref() {
  try {
    const v = localStorage.getItem(PREF_KEY);
    return v === 'es' || v === 'en' ? v : 'system';
  } catch {
    return 'system';
  }
}

// Páginas: guarda la preferencia (localStorage + chrome.storage para el service worker).
export function setLangPref(pref) {
  try {
    localStorage.setItem(PREF_KEY, pref);
  } catch {
    /* sin almacenamiento */
  }
  try {
    chrome.storage.local.set({ [PREF_KEY]: pref });
  } catch {
    /* fuera de la extensión */
  }
  current = resolveLang(pref);
}

// Service worker: lee la preferencia de chrome.storage antes de atender cada mensaje.
export async function loadLang() {
  try {
    const got = await chrome.storage.local.get(PREF_KEY);
    current = resolveLang(got[PREF_KEY]);
  } catch {
    current = resolveLang('system');
  }
  return current;
}

export const currentLang = () => current || resolveLang(getLangPref());

export function format(str, params) {
  return params ? str.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`)) : str;
}

export const tr = (key, params) => format(DICT[currentLang()][key] ?? DICT.en[key] ?? key, params);

export const hasKey = (k) => k in es;
