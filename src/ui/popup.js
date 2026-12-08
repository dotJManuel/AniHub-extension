import { send } from './api.js';
import { currentLang, hasKey, tr } from '../i18n.js';
import {
  $, $$, esc, pref, applyTheme, toggleTheme, resolveTheme, pad2, fmtNum, slugify, normalize, initials, coverBg,
  displayScore, behindOf, nextTime, shortCountdown, fmtPartialDate, fmtDateTime, weekdayTime, longCountdown, timeAgo, cleanSynopsis, hue, icon, logoHtml, toast,
} from './common.js';
import {
  addDays, averageImageColor, barsOnDay, capWeek, dayKey, diffDays, distinctColors, episodesOn, hashColor, inkFor, lastDay, layoutWeek, monthWeeks, weekItems, parseDay, tuneColor, weekStart,
} from '../lib/calendar.js';

// Cada sitio es independiente: la lista, el detalle y el guardado usan solo el sitio activo.
const SITE = { mal: 'MyAnimeList', anilist: 'AniList' };

// Estados de lista que se pueden ver ("viendo" incluye releyendo).
const LIST_STATUSES = ['WATCHING', 'COMPLETED', 'PAUSED', 'DROPPED', 'PLANNING'];
// Cuántas tarjetas se dibujan por grupo antes de pedir "Mostrar más" (las listas completas pueden ser enormes).
const PAGE = 60;
const LSTATUS_LABEL = (st, type) => ({
  WATCHING: type === 'anime' ? tr('st.watching') : tr('st.reading'),
  COMPLETED: tr('st.completed'),
  PAUSED: tr('st.paused'),
  DROPPED: tr('st.dropped'),
  PLANNING: tr('st.planning'),
})[st];
// Etiqueta traducida de un código de estado de emisión ("RELEASING" -> "En emisión" / "Airing").
const mediaStatus = (code) => (hasKey(`media.${code}`) ? tr(`media.${code}`) : code || '—');
const LSTATUS_HEAD = (st, type) => ({
  WATCHING: type === 'anime' ? 'WATCHING' : 'READING',
  COMPLETED: 'COMPLETED',
  PAUSED: 'ON HOLD',
  DROPPED: 'DROPPED',
  PLANNING: type === 'anime' ? 'PLAN TO WATCH' : 'PLAN TO READ',
})[st];

const S = {
  view: 'list', // 'list' | 'detail' | 'notifs'
  status: { anilist: false, mal: false },
  source: 'mal',
  type: pref.get('activeType', 'anime') === 'manga' ? 'manga' : 'anime',
  filter: 'all',
  sort: 'airing', // 'airing' (fecha del próximo capítulo) | 'recent' | 'score'
  query: '',
  cache: {}, // servicio -> lista
  unread: 0,
  busy: new Set(),
  syncing: false,
  detail: null,
  notifs: { loading: false, items: [], error: null, filter: 'all' },
  search: { q: '', data: null, loading: false, error: null, filter: 'all', seq: 0 },
  menuOpen: false,
  lstatus: LIST_STATUSES.includes(pref.get('activeStatus')) ? pref.get('activeStatus') : 'WATCHING',
  shown: PAGE,
  // Calendario: modo (agenda por semana | mes), día seleccionado, mes visible y entradas por sitio.
  cal: {
    mode: pref.get('calMode', 'agenda') === 'month' ? 'month' : 'agenda',
    sel: dayKey(new Date()),
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    data: {},
    loading: false,
    error: null,
    scroll: 0,
    moreDay: null, // día cuyo "+N" está abierto (lista de todo lo que hay ese día)
    stale: new Set(), // sitios cuya lista cambió (estado/progreso): el calendario se vuelve a pedir al abrirlo
  },
};

// La lista "viendo" conserva su clave de siempre (el sitio); el resto cuelga de ella (sitio:estado).
const cacheKey = (svc = S.source, st = S.lstatus) => (st === 'WATCHING' ? svc : `${svc}:${st}`);
const curData = () => S.cache[cacheKey()];
// Olvida todas las listas en caché de un sitio (al agregar un título o cambiarle el estado).
function dropListCache(svc) {
  for (const k of Object.keys(S.cache)) if (k === svc || k.startsWith(svc + ':')) delete S.cache[k];
}

const connectedSources = () => ['mal', 'anilist'].filter((s) => S.status[s]);

// La fuente guardada solo vale si está conectada; si no, la primera conectada.
function effectiveSource(wanted) {
  if (S.status[wanted]) return wanted;
  return connectedSources()[0] || wanted;
}

// --- Marco ---------------------------------------------------------------------

function actionsHtml() {
  return `<div class="hdr-row" style="gap:8px">
    <button class="ibtn${S.syncing ? ' spin' : ''}" data-act="sync" aria-label="${tr('hdr.sync')}" title="${tr('hdr.sync')}">${icon.refresh()}</button>
    <button class="ibtn" data-act="search" aria-label="${tr('nav.search')}" title="${tr('nav.search')}">${icon.search()}</button>
    <button class="ibtn" data-act="calendar" aria-label="${tr('nav.calendar')}" title="${tr('nav.calendar')}">${icon.calendar()}</button>
    ${S.status.anilist ? `<button class="ibtn" data-act="notifs" aria-label="${tr('hdr.notifications')}" title="${tr('hdr.notifications')}">${icon.bell()}${S.unread > 0 ? '<span class="dot"></span>' : ''}</button>` : ''}
    <button class="ibtn" data-act="theme" aria-label="${tr('hdr.theme')}" title="${tr('hdr.theme')}">${resolveTheme() === 'dark' ? icon.sun() : icon.moon()}</button>
    <button class="ibtn" data-act="options" aria-label="${tr('nav.settings')}" title="${tr('nav.settings')}">${icon.sliders()}</button>
  </div>`;
}

// Segmentado MAL | AniList (solo si hay ambas cuentas conectadas).
function segHtml() {
  if (!(S.status.mal && S.status.anilist)) return '';
  return `<div class="segmented" role="group" aria-label="${tr('hdr.source')}">
    ${['mal', 'anilist'].map((s) => `<button class="seg${S.source === s ? ' on' : ''}" data-act="source" data-v="${s}" aria-pressed="${S.source === s}">${SITE[s]}</button>`).join('')}
  </div>`;
}

function renderHeader() {
  const hdr = $('#hdr');
  if (S.view === 'list') {
    hdr.innerHTML = `
      <div class="hdr-row">${logoHtml()}<span class="grow"></span>${actionsHtml()}</div>
      ${segHtml()}`;
    return;
  }
  const slug = S.source === 'mal' ? 'myanimelist' : 'anilist';
  const path =
    S.view === 'notifs'
      ? '~/activity'
      : S.view === 'search'
        ? `~/search/${slug}`
        : S.view === 'calendar'
          ? `~/calendar/${slug}`
          : `~/${S.detail?.type || 'anime'}/${S.detail?.d ? slugify(S.detail.d.title) : '…'}`;
  const from = S.view === 'detail' ? S.detail?.from : null;
  const backLabel = from === 'search' ? tr('back.search') : from === 'calendar' ? tr('back.calendar') : tr('back.list');
  hdr.innerHTML = `<div class="hdr-row">
    <button class="btn" data-act="back">${icon.back()} ${backLabel}</button>
    <span class="route-path">${esc(path)}</span>
    <span class="grow"></span>
    ${S.view === 'detail' ? `<span class="pill" title="${tr('sourceTitle')}">${SITE[S.detail.svc]}</span>` : ''}
    <button class="ibtn" data-act="theme" aria-label="${tr('hdr.theme')}" title="${tr('hdr.theme')}">${resolveTheme() === 'dark' ? icon.sun() : icon.moon()}</button>
  </div>${S.view === 'search' || S.view === 'calendar' ? segHtml() : ''}`;
}

function render() {
  if (S.view !== 'list') S.menuOpen = false;
  renderHeader();
  renderView();
  renderMyList();
  document.body.classList.toggle('has-bar', S.view === 'detail' && !!S.detail?.d);
}

function renderView() {
  const view = $('#view');
  if (S.view === 'list') view.innerHTML = listView();
  else if (S.view === 'detail') view.innerHTML = detailView();
  else if (S.view === 'search') view.innerHTML = searchView();
  else if (S.view === 'calendar') view.innerHTML = calendarView();
  else view.innerHTML = notifsView();
  if (S.view === 'list') renderGroups();
  if (S.view === 'search') renderResults();
  hideBrokenImages();
}

function hideBrokenImages() {
  $$('#view img').forEach((img) => {
    if (!img.getAttribute('src')) img.style.visibility = 'hidden';
    else img.addEventListener('error', () => (img.style.visibility = 'hidden'), { once: true });
  });
}

// --- Lista -----------------------------------------------------------------------

function listView() {
  if (!S.status.mal && !S.status.anilist) {
    return `<div class="banner"><p>${tr('home.noAccount')}</p><button class="btn pri" data-act="options">${tr('home.connectAccount')}</button></div>`;
  }
  const data = curData();
  if (!data) {
    return `<div class="skeleton"><div class="cards">${'<div class="card"></div>'.repeat(6)}</div></div>`;
  }
  const filters =
    S.type === 'anime'
      ? [['all', tr('home.filterAll')], ['releasing', tr('home.filterAiring')], ['finished', tr('home.filterFinished')]]
      : [['all', tr('home.filterAll')], ['releasing', tr('home.filterPublishing')]];
  if (!filters.some((f) => f[0] === S.filter)) S.filter = 'all';
  return `
    ${data.errors?.length ? `<div class="banner err">${data.errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>` : ''}
    <div class="toolbar">
      <div class="toolbar-row">
        <div class="tabs" role="tablist">
          ${['anime', 'manga'].map((t) => `<button class="tab${S.type === t ? ' on' : ''}" role="tab" aria-selected="${S.type === t}" data-act="type" data-v="${t}">${t === 'anime' ? 'Anime' : 'Manga'} <span class="cnt">${data[t].length}</span></button>`).join('')}
        </div>
        <span class="grow"></span>
        <label class="searchbox inline">${icon.search()}<input id="search" class="search" type="search" placeholder="${tr('home.searchList')}" aria-label="${tr('home.searchList')}" value="${esc(S.query)}" /></label>
        <div class="menu-wrap">
          <button class="ibtn sm${S.menuOpen ? ' active' : ''}" data-act="fmenu" aria-label="${tr('home.filterMenu')}" aria-haspopup="true" aria-expanded="${S.menuOpen}">${icon.filter()}${(S.lstatus === 'WATCHING' && S.filter !== 'all') || S.sort === 'score' ? '<span class="dot"></span>' : ''}</button>
          ${S.menuOpen ? `<div class="popover" role="dialog" aria-label="${tr('home.filterMenu')}">
            ${S.lstatus === 'WATCHING' ? `<div class="pop-sec"><span class="lbl">${tr('home.release')}</span><div class="chips wrap">${filters.map(([id, label]) => `<button class="chip${S.filter === id ? ' on' : ''}" data-act="filter" data-v="${id}">${label}</button>`).join('')}</div></div>` : ''}
            <div class="pop-sec"><span class="lbl">${tr('home.sort')}</span><div class="chips wrap">
              ${S.type === 'anime' ? `<button class="chip${S.sort === 'airing' ? ' on' : ''}" data-act="order" data-v="airing" aria-pressed="${S.sort === 'airing'}">${tr('home.sortAiring')}</button>` : ''}
              <button class="chip${S.sort === 'recent' || (S.sort === 'airing' && S.type !== 'anime') ? ' on' : ''}" data-act="order" data-v="recent">${tr('home.sortRecent')}</button>
              <button class="chip${S.sort === 'score' ? ' on' : ''}" data-act="order" data-v="score" aria-pressed="${S.sort === 'score'}">Score ↓</button>
            </div></div>
          </div>` : ''}
        </div>
      </div>
      <div class="chips scroll" role="group" aria-label="${tr('home.statusGroup')}">
        ${LIST_STATUSES.map((st) => `<button class="chip${S.lstatus === st ? ' on' : ''}" data-act="lstatus" data-v="${st}" aria-pressed="${S.lstatus === st}">${LSTATUS_LABEL(st, S.type)}</button>`).join('')}
      </div>
    </div>
    <div id="groups"></div>`;
}

function renderGroups() {
  const box = $('#groups');
  const data = curData();
  if (!box || !data) return;
  const q = normalize(S.query.trim());
  const watching = S.lstatus === 'WATCHING';
  const items = data[S.type].filter((i) => (!q || normalize(i.title).includes(q)) && (!watching || S.filter === 'all' || i.release === S.filter));
  // En "viendo" se agrupa por estado de emisión; en los demás estados es una sola lista (más reciente primero).
  const defs = watching
    ? S.type === 'anime'
      ? [['releasing', 'AIRING'], ['finished', 'FINISHED AIRING'], ['other', 'OTHER']]
      : [['releasing', 'PUBLISHING'], ['finished', 'FINISHED'], ['other', 'OTHER']]
    : [[S.lstatus, LSTATUS_HEAD(S.lstatus, S.type)]];
  const groups = defs
    .map(([key, label]) => {
      const g = watching ? items.filter((i) => i.release === key) : items;
      const ordered = S.sort === 'score' ? [...g].sort((a, b) => b.score - a.score) : g;
      // En Airing (anime): 1º los atrasados (más atraso arriba); luego, a quien le falte menos para su próximo capítulo.
      // Con orden por Score, el score desempata en lugar del tiempo.
      const sorted =
        watching && S.type === 'anime' && key === 'releasing'
          ? [...ordered].sort((a, b) => behindOf(b) - behindOf(a) || (S.sort === 'airing' ? nextTime(a) - nextTime(b) : 0))
          : ordered;
      return { label, items: sorted };
    })
    .filter((g) => g.items.length);
  if (!groups.length) {
    box.innerHTML = `<div class="empty">${q ? tr('home.noResults') : watching ? tr('home.nothing') : tr(S.type === 'anime' ? 'home.emptyAnime' : 'home.emptyManga', { status: LSTATUS_LABEL(S.lstatus, S.type) })}</div>`;
    return;
  }
  box.innerHTML = groups
    .map(
      (g) => `<section class="group">
        <div class="grp-head"><span class="lbl mono">// ${g.label}</span><span class="count">${pad2(g.items.length)}</span><span class="rule"></span></div>
        <div class="cards">${g.items.slice(0, S.shown).map((it) => cardHtml(it)).join('')}</div>
        ${g.items.length > S.shown ? `<div class="loadmore"><button class="btn" data-act="more">${tr('home.showMore', { n: g.items.length - S.shown })}</button></div>` : ''}
      </section>`,
    )
    .join('');
  hideBrokenImages();
}

// Tarjeta: portada 2:3 a sangre completa con título, progreso y −/+1 encima.
function cardHtml(it) {
  const unit = S.type === 'anime' ? 'EP' : 'CH';
  const pct = it.total ? Math.min(100, Math.round((it.progress / it.total) * 100)) : null;
  const scale = pref.get('scale', 'orig');
  const busy = S.busy.has(it.id) ? ' disabled' : '';
  return `<article class="card" data-id="${it.id}">
    <a class="cover" href="#" data-act="open" data-id="${it.id}" aria-label="${esc(tr('card.view', { title: it.title }))}" style="background:${coverBg(it.title)}">
      ${it.image ? `<img class="cover-img" src="${esc(it.image)}" alt="" loading="lazy" />` : `<span class="hatch"></span><span class="initials">${esc(initials(it.title))}</span>`}
      ${it.score > 0 ? `<span class="badge score">${icon.star()}${esc(displayScore(it.score, it.provider, scale))}</span>` : ''}
      ${it.next && S.type === 'anime' ? `<span class="badge next">EP ${it.next.episode} · ${shortCountdown(it.next)}</span>` : !it.next && it.nextAt && S.type === 'anime' ? `<span class="badge next">~ ${shortCountdown({ episode: 0, at: it.nextAt })}</span>` : ''}
    </a>
    <span class="scrim"></span>
    <div class="overlay">
      ${S.type === 'anime' && behindOf(it) > 0 ? `<span class="behind">BEHIND ${fmtNum(behindOf(it))}</span>` : ''}
      <h3 class="title2">${esc(it.title)}</h3>
      <div class="prog">
        <div class="prog-row"><span><b><span class="unit">${unit}</span> ${it.total ? `${fmtNum(it.progress)} / ${fmtNum(it.total)}` : fmtNum(it.progress)}</b></span><span class="pct">${pct === null ? tr('card.ongoing') : pct + '%'}</span></div>
        <div class="bar"><i style="width:${pct === null ? 100 : pct}%"></i></div>
      </div>
      ${S.lstatus === 'WATCHING' ? `<div class="steps">
        <button class="step" data-act="dec" data-id="${it.id}" aria-label="${tr('card.minus')}"${busy}>−</button>
        <button class="step plus" data-act="inc" data-id="${it.id}" aria-label="${tr('card.plus')}"${busy}>+1</button>
      </div>` : ''}
    </div>
  </article>`;
}

function updateCard(it) {
  const el = $(`.card[data-id="${it.id}"]`);
  if (!el) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = cardHtml(it);
  el.replaceWith(tmp.firstElementChild);
  hideBrokenImages();
}

async function loadList(force = false) {
  const svc = S.source;
  const st = S.lstatus;
  const key = cacheKey(svc, st);
  if (!S.status[svc]) return;
  if (force) delete S.cache[key];
  if (!S.cache[key]) {
    try {
      S.cache[key] = await send('GET_SERVICE_LIST', { service: svc, status: st });
    } catch (e) {
      S.cache[key] = { service: svc, anime: [], manga: [], errors: [e.message] };
    }
  }
  if (S.view === 'list' && S.source === svc && S.lstatus === st) renderView();
}

// +1 / −1 con actualización optimista; si la API falla se revierte solo esa tarjeta.
async function step(id, delta) {
  const data = curData();
  const it = data?.[S.type].find((x) => x.id === id);
  if (!it || S.busy.has(id)) return;
  const next = Math.max(0, it.total ? Math.min(it.total, it.progress + delta) : it.progress + delta);
  if (next === it.progress) return;
  const prev = it.progress;
  it.progress = next;
  S.busy.add(id);
  updateCard(it);
  try {
    await send('SET_PROGRESS', { service: S.source, type: S.type, id, progress: next, total: it.total });
    if (S.type === 'anime') S.cal.stale.add(S.source); // al llegar al último episodio puede pasar a Terminado
    toast(tr('home.saved', { site: SITE[S.source], n: next }));
  } catch (e) {
    if (it.progress === next) it.progress = prev;
    toast(tr('home.notSaved', { msg: e.message }), true);
  } finally {
    S.busy.delete(id);
    updateCard(it);
  }
}

// --- Detalle ---------------------------------------------------------------------

const STATUS_LABEL = (type) => [
  ['WATCHING', type === 'anime' ? tr('st.watching') : tr('st.reading')],
  ['COMPLETED', tr('st.completed')],
  ['PAUSED', tr('st.paused')],
  ['DROPPED', tr('st.dropped')],
  ['PLANNING', tr('st.planning')],
];

async function openDetail(id, type = S.type, from = 'list') {
  const svc = S.source;
  S.view = 'detail';
  S.detail = { svc, type, id, from, d: null, error: null, entry: null, saved: null, saving: false, failed: false, open: false };
  render();
  try {
    const d = await send('GET_DETAIL', { service: svc, type, id });
    if (S.detail?.id !== id || S.view !== 'detail') return;
    const entry = {
      status: d.my.status || 'PLANNING',
      score: d.my.score || 0,
      progress: d.my.progress || 0,
      startDate: d.my.startDate || '',
      finishDate: d.my.finishDate || '',
    };
    S.detail.d = d;
    S.detail.entry = { ...entry };
    S.detail.saved = { ...entry };
    render();
    // MAL trae personajes/streaming/enlaces aparte (Jikan, lento).
    if (svc === 'mal') {
      S.detail.loadingExtras = true;
      renderView();
      try {
        const ex = await send('GET_DETAIL_EXTRAS', { service: svc, type, id });
        if (S.detail?.id !== id || S.view !== 'detail') return;
        if (ex) Object.assign(S.detail.d, { characters: ex.characters || [], streaming: ex.streaming || [], externalLinks: ex.externalLinks || [] });
      } catch {
        /* sin extras */
      }
      if (S.detail?.id === id) {
        S.detail.loadingExtras = false;
        renderView();
      }
    }
  } catch (e) {
    if (S.detail?.id !== id) return;
    S.detail.error = e.message;
    renderView();
  }
}

function detailView() {
  const D = S.detail;
  if (!D) return '';
  if (D.error) return `<div class="banner err"><p>${esc(D.error)}</p></div>`;
  const d = D.d;
  if (!d) return `<div class="empty">${tr('detail.loading')}</div>`;
  const isAnime = d.type === 'anime';
  const behind = d.airingEp != null ? Math.max(0, d.airingEp - (d.my.progress || 0)) : null;
  const syn = cleanSynopsis(d.description);
  const alts = [d.titles?.english, d.titles?.romaji, d.titles?.native].filter((t, i, a) => t && t !== d.title && a.indexOf(t) === i);
  const cells = [];
  if (d.score) cells.push(['SCORE', `${d.score}/${d.scoreMax}`]);
  if (d.rank) cells.push(['RANKED', `#${fmtNum(d.rank)}`]);
  if (d.popularity) cells.push(['POPULARITY', `#${fmtNum(d.popularity)}`]);
  if (d.members != null) cells.push([String(d.membersLabel).toUpperCase(), fmtNum(d.members)]);
  cells.push([isAnime ? 'EPISODES' : 'CHAPTERS', d.episodes != null ? fmtNum(d.episodes) : '—']);
  if (!isAnime && d.volumes) cells.push(['VOLUMES', fmtNum(d.volumes)]);
  if (d.airingEp != null) cells.push(['AIRED', fmtNum(d.airingEp)]);
  if (behind != null) cells.push(['BEHIND', fmtNum(behind)]);
  if (d.provider === 'mal' && d.source) cells.push(['SOURCE', d.source.charAt(0).toUpperCase() + d.source.slice(1)]);
  // Información de emisión: estreno (lo que aún no sale), inicio/fin, horario, duración, origen y clasificación.
  const lang = currentLang();
  const info = [];
  if (d.status === 'NOT_YET_RELEASED') {
    if (d.premiereAt) {
      const when = `${fmtDateTime(d.premiereAt, lang)}${d.premiereExact ? '' : ' ' + tr('info.approx')}`;
      const left = d.premiereAt > Date.now() / 1000 ? ` · ${tr('info.in', { time: longCountdown({ episode: 1, at: d.premiereAt }) })}` : '';
      info.push([tr('info.premiere'), when + left]);
    } else {
      info.push([tr('info.premiere'), d.startDate ? fmtPartialDate(d.startDate, lang) : d.season || tr('info.tba')]);
    }
  } else {
    if (d.startDate) info.push([tr('info.started'), fmtPartialDate(d.startDate, lang)]);
    if (d.endDate) info.push([tr('info.ended'), fmtPartialDate(d.endDate, lang)]);
  }
  if (isAnime && d.broadcastAt) info.push([tr('info.broadcast'), tr('info.broadcastVal', weekdayTime(d.broadcastAt, lang))]);
  if (isAnime && d.duration) info.push([tr('info.duration'), tr('info.durationVal', { n: d.duration })]);
  if (d.source) info.push([tr('info.source'), d.source.charAt(0).toUpperCase() + d.source.slice(1)]);
  if (d.rating) info.push([tr('info.rating'), d.rating]);
  const studio = d.studios?.[0];
  const links = (d.streaming || []).map((l) => `<a class="btn sm" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${icon.play()} ${esc(l.site)}</a>`).join('');

  return `<div class="detail">
    <section class="hero">
      ${d.image
        ? `<button class="hero-cover" data-act="zoom" title="${tr('detail.viewFull')}" aria-label="${tr('detail.viewFull')}"><img src="${esc(d.image)}" alt="${esc(d.title)}" /></button>`
        : `<div class="hero-cover" style="background:${coverBg(d.title)};cursor:default"></div>`}
      <div class="hero-info">
        <div class="hero-head">
          <div class="row-wrap">
            <span class="pill${d.release === 'releasing' ? ' live' : ''}">● ${esc(mediaStatus(d.status))}</span>
            ${d.format ? `<span class="pill">${esc(d.format)}</span>` : ''}
            ${d.season ? `<span class="pill">${esc(d.season)}</span>` : ''}
            ${studio ? `<span class="pill">${esc(studio)}</span>` : ''}
          </div>
          <h1>${esc(d.title)}</h1>
          ${alts.length ? `<p class="alt-title">${esc(alts.join(' · '))}</p>` : ''}
        </div>
        <div class="row-wrap">
          <a class="btn sm" href="${esc(d.siteUrl)}" target="_blank" rel="noopener noreferrer">${icon.out()} ${tr('detail.openOn', { site: SITE[d.provider] })}</a>
          ${links}
        </div>
      </div>
    </section>
    <div class="stat-panel">${cells.map(([k, v]) => `<div class="stat"><span class="lbl">${esc(k)}</span><span class="val">${esc(v)}</span></div>`).join('')}</div>
    ${syn.text ? `<div class="dsec"><span class="lbl">// ${tr('detail.synopsis')}</span><p class="synopsis">${esc(syn.text)}</p>${syn.source ? `<span class="src-line">${esc(tr('detail.sourceLine', { x: syn.source }))}</span>` : ''}</div>` : ''}
    ${d.genres?.length ? `<div class="dsec"><span class="lbl">// ${tr('detail.genres')}</span><div class="row-wrap">${d.genres.map((g) => `<span class="pill">${esc(g)}</span>`).join('')}</div></div>` : ''}
    ${info.length ? `<div class="dsec"><span class="lbl">// ${tr('detail.info')}</span><dl class="info-list">${info.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>` : ''}
    ${d.characters?.length ? `<div class="dsec"><span class="lbl">// ${tr('detail.characters')}</span><div class="chars">${d.characters.map((c) => `
      <div class="char">
        <span class="av" style="background:oklch(0.45 0.1 ${hue(c.name)})">${esc(initials(c.name))}${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" />` : ''}</span>
        <span class="cn"><b title="${esc(c.name)}">${esc(c.name)}</b>${c.role ? `<span>${esc(c.role)}</span>` : ''}</span>
      </div>`).join('')}</div></div>` : ''}
    ${D.loadingExtras ? `<span class="src-line">${tr('detail.loadingExtras')}</span>` : ''}
    ${d.externalLinks?.length ? `<div class="dsec"><span class="lbl">// ${tr('detail.links')}</span><div class="row-wrap">${d.externalLinks.map((l) => `<a class="pill" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.site)}</a>`).join('')}</div></div>` : ''}
  </div>`;
}

// Panel "Mi lista": barra fija abajo que se abre como panel deslizable. Guarda solo en este sitio.
const isOnList = () => S.detail.d.my.status !== null;
const isDirty = () => JSON.stringify(S.detail.entry) !== JSON.stringify(S.detail.saved);

function myListSummary() {
  const D = S.detail;
  const e = D.entry;
  if (!isOnList() && !isDirty()) return tr('mylist.notInList');
  const statusName = e.status === 'REPEATING' ? (D.type === 'anime' ? tr('st.repeating') : tr('st.rereading')) : (STATUS_LABEL(D.type).find(([v]) => v === e.status)?.[1] || '');
  const total = D.d.episodes || 0;
  return [statusName, `${D.type === 'anime' ? 'EP' : 'CH'} ${e.progress}${total ? ` / ${total}` : ''}`, e.score > 0 ? `★ ${e.score}` : ''].filter(Boolean).join(' · ');
}

function syncState() {
  const D = S.detail;
  const dirty = JSON.stringify(D.entry) !== JSON.stringify(D.saved);
  if (D.saving) return [tr('mylist.saving'), ' dirty'];
  if (D.failed) return [tr('mylist.error'), ' err'];
  if (dirty) return [tr('mylist.unsaved'), ' dirty'];
  return isOnList() ? [tr('mylist.synced'), ''] : [tr('mylist.notInListState'), ''];
}

function renderMyList() {
  const root = $('#mylist-root');
  const D = S.detail;
  if (S.view !== 'detail' || !D?.d) {
    root.innerHTML = '';
    return;
  }
  const d = D.d;
  const e = D.entry;
  const isAnime = D.type === 'anime';
  const [label, cls] = syncState();
  root.innerHTML = `
    ${D.open ? '<div class="sheet-backdrop" data-act="mylist-close"></div>' : ''}
    <aside class="mylist${D.open ? '' : ' collapsed'}" aria-label="${tr('mylist.title')}">
      <div class="mylist-head">
        <h2>${tr('mylist.title')}</h2>
        <span class="sync-state${cls}" role="status">${label}</span>
        <button class="btn sm" data-act="mylist-toggle" aria-expanded="${D.open}">${D.open ? tr('detail.close') : isOnList() ? tr('mylist.edit') : tr('mylist.add')}</button>
      </div>
      <p class="mylist-sum mono">${esc(myListSummary())}</p>
      <div class="mylist-body">
        <div class="fgroup">
          <span class="lbl">${tr('mylist.status')}</span>
          <div class="st-row">
            ${STATUS_LABEL(D.type).map(([v, l]) => `<button class="st${e.status === v ? ' on' : ''}" data-act="status" data-v="${v}" aria-pressed="${e.status === v}">${l}</button>`).join('')}
            ${e.status === 'REPEATING' ? `<button class="st on" aria-pressed="true">${isAnime ? tr('st.repeating') : tr('st.rereading')}</button>` : ''}
          </div>
        </div>
        <div class="fgroup">
          <label class="lbl" for="f-progress">${isAnime ? tr('mylist.progressEp') : tr('mylist.progressCh')}</label>
          <div class="prog-ctl">
            <button class="mini" data-act="prog-dec" aria-label="${tr('card.minus')}">−</button>
            <input id="f-progress" class="field" style="text-align:center" type="number" min="0" value="${e.progress}" />
            <button class="mini plus" data-act="prog-inc" aria-label="${tr('card.plus')}">+</button>
          </div>
          ${d.next && isAnime ? `<span class="hint">${tr('mylist.next', { ep: d.next.episode, time: longCountdown(d.next) })}</span>` : ''}
        </div>
        <div class="fgroup">
          <label class="lbl" for="f-score">${tr('mylist.score', { max: d.my.scoreMax })}</label>
          <input id="f-score" class="field" type="number" min="0" max="${d.my.scoreMax}" value="${e.score}" />
        </div>
        <div class="two">
          <div class="fgroup"><label class="lbl" for="f-start">${tr('mylist.start')}</label><input id="f-start" class="field" type="date" value="${esc(e.startDate)}" /></div>
          <div class="fgroup"><label class="lbl" for="f-finish">${tr('mylist.end')}</label><input id="f-finish" class="field" type="date" value="${esc(e.finishDate)}" /></div>
        </div>
        <button class="save" data-act="save"${D.saving ? ' disabled' : ''}>${D.saving ? tr('mylist.savingBtn') : isOnList() ? tr('mylist.saveChanges') : tr('mylist.addToList')}</button>
      </div>
    </aside>`;
}

// Actualiza solo el estado y el resumen (sin perder el foco de los campos).
function refreshMyListLabels() {
  const [label, cls] = syncState();
  const st = $('#mylist-root .sync-state');
  if (st) {
    st.textContent = label;
    st.className = 'sync-state' + cls;
  }
  const sum = $('#mylist-root .mylist-sum');
  if (sum) sum.textContent = myListSummary();
}

function patchEntry(p) {
  const D = S.detail;
  D.failed = false;
  D.entry = { ...D.entry, ...p };
}

async function saveEntry() {
  const D = S.detail;
  if (!D?.d || D.saving) return;
  D.saving = true;
  D.failed = false;
  renderMyList();
  try {
    await send('SET_ENTRY', { service: D.svc, type: D.type, id: D.d.id, entry: D.entry });
    D.saving = false;
    if (D.type === 'anime') S.cal.stale.add(D.svc);
    const wasOnList = isOnList();
    const statusChanged = D.saved.status !== D.entry.status;
    D.saved = { ...D.entry };
    D.d.my.status = D.entry.status;
    // Mantiene la lista en caché al día.
    const it = S.cache[D.svc]?.[D.type]?.find((x) => x.id === D.d.id);
    if (it) {
      it.progress = D.entry.progress;
      it.score = D.entry.score;
    }
    if (!wasOnList || statusChanged) dropListCache(D.svc);
    // El resultado de búsqueda ya figura "en tu lista".
    for (const r of S.search.data?.[D.type]?.items || []) if (r.id === D.d.id) r.inList = D.entry.status;
    D.open = false;
    renderMyList();
    toast(tr('mylist.savedTo', { site: SITE[D.svc] }));
  } catch (e) {
    D.saving = false;
    D.failed = true;
    renderMyList();
    toast(tr('mylist.failedOn', { site: SITE[D.svc], msg: e.message }), true);
  }
}

// Vista previa de la portada a tamaño completo; se cierra con clic fuera, ✕ o Esc.
function openLightbox(src, title) {
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.innerHTML = `<img src="${esc(src)}" alt="${esc(title)}" /><button class="lightbox-close" aria-label="${tr('detail.close')}">${icon.close()}</button>`;
  const close = () => {
    box.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  box.onclick = close;
  box.querySelector('img').onclick = (e) => e.stopPropagation();
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(box);
}

// --- Buscador global ------------------------------------------------------------------

// Estado en tu lista, en mayúsculas (se traduce con los mismos textos de los estados).
const LIST_LABEL = (type) => ({
  WATCHING: (type === 'anime' ? tr('st.watching') : tr('st.reading')).toUpperCase(),
  PLANNING: tr('st.planning').toUpperCase(),
  COMPLETED: tr('st.completed').toUpperCase(),
  PAUSED: tr('st.paused').toUpperCase(),
  DROPPED: tr('st.dropped').toUpperCase(),
  REPEATING: (type === 'anime' ? tr('st.repeating') : tr('st.rereading')).toUpperCase(),
});
const searchMin = () => (S.source === 'mal' ? 3 : 2); // MAL exige 3 caracteres; AniList acepta 2
let searchTimer;

function openSearch() {
  S.view = 'search';
  render();
  const input = $('#search-q');
  input?.focus();
  input?.setSelectionRange(input.value.length, input.value.length);
}

function searchView() {
  const q = S.search.q;
  return `<label class="searchbox big">${icon.search()}
      <input id="search-q" class="search" type="search" autocomplete="off" placeholder="${tr('search.placeholder')}" aria-label="${tr('search.aria')}" value="${esc(q)}" />
      <button type="button" class="clear${q ? '' : ' hidden'}" data-act="sclear" aria-label="${tr('search.clear')}">${icon.close(16)}</button>
    </label>
    <div id="sresults"></div>`;
}

function resultCardHtml(r) {
  const unit = r.type === 'anime' ? 'EP' : 'CH';
  const scale = pref.get('scale', 'orig');
  const meta = [r.format, r.year ? String(r.year) : '', r.total ? `${r.total} ${unit}` : ''].filter(Boolean).join(' · ');
  return `<article class="card">
    <a class="cover" href="#" data-act="open-result" data-id="${r.id}" data-type="${r.type}" aria-label="${esc(tr('card.view', { title: r.title }))}" style="background:${coverBg(r.title)}">
      ${r.image ? `<img class="cover-img" src="${esc(r.image)}" alt="" loading="lazy" />` : `<span class="hatch"></span><span class="initials">${esc(initials(r.title))}</span>`}
      ${r.inList ? `<span class="badge next">${LIST_LABEL(r.type)[r.inList]}</span>` : ''}
      ${r.score != null && r.score > 0 ? `<span class="badge score">${icon.star()}${esc(displayScore(r.score, r.provider, scale))}</span>` : ''}
    </a>
    <span class="scrim"></span>
    <div class="overlay">
      <h3 class="title2">${esc(r.title)}</h3>
      ${meta ? `<div class="prog-row"><span class="pct">${esc(meta)}</span></div>` : ''}
    </div>
  </article>`;
}

function renderResults() {
  const box = $('#sresults');
  if (!box) return;
  const s = S.search;
  const q = s.q.trim();
  if (!S.status[S.source]) {
    box.innerHTML = `<div class="banner"><p>${tr('search.connectToSearch', { site: SITE[S.source] })}</p><button class="btn pri" data-act="options">${tr('home.connectSite', { site: SITE[S.source] })}</button></div>`;
    return;
  }
  if (q.length < searchMin()) {
    box.innerHTML = `<div class="empty">${q.length === 0 ? tr('search.hintEmpty', { site: SITE[S.source] }) : tr('search.hintMin', { n: searchMin() })}</div>`;
    return;
  }
  if (s.loading) {
    box.innerHTML = `<div class="skeleton"><div class="cards">${'<div class="card"></div>'.repeat(6)}</div></div>`;
    return;
  }
  const data = s.data;
  if (!data) {
    box.innerHTML = '';
    return;
  }
  const total = data.anime.items.length + data.manga.items.length;
  const filters = [['all', tr('search.all'), total], ['anime', 'Anime', data.anime.items.length], ['manga', 'Manga', data.manga.items.length]];
  const groups = [['anime', 'ANIME'], ['manga', 'MANGA']].filter(([t]) => (s.filter === 'all' || s.filter === t) && data[t].items.length);
  box.innerHTML = `
    ${data.errors.length ? `<div class="banner err">${data.errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>` : ''}
    <div class="chips scroll" style="margin:12px 0 14px">${filters.map(([id, label, n]) => `<button class="chip${s.filter === id ? ' on' : ''}" data-act="sfilter" data-v="${id}">${label} ${n}</button>`).join('')}</div>
    ${!groups.length && !data.errors.length ? `<div class="empty">${esc(tr('search.noResults', { q }))}</div>` : ''}
    ${groups.map(([t, label]) => {
      const d = data[t];
      return `<section class="group">
        <div class="grp-head"><span class="lbl mono">// ${label}</span><span class="count">${pad2(d.items.length)}</span><span class="rule"></span></div>
        <div class="cards">${d.items.map(resultCardHtml).join('')}</div>
        ${d.more ? `<div class="loadmore"><button class="btn" data-act="smore" data-v="${t}"${d.loading ? ' disabled' : ''}>${d.loading ? tr('common.loading') : tr('search.loadMore')}</button></div>` : ''}
      </section>`;
    }).join('')}`;
  hideBrokenImages();
}

// Primera página (12) de anime y de manga en el sitio activo; se ignoran las respuestas de consultas viejas.
async function runSearch() {
  const s = S.search;
  const svc = S.source;
  const q = s.q.trim();
  const seq = ++s.seq;
  s.data = null;
  if (!S.status[svc] || q.length < searchMin()) {
    s.loading = false;
    renderResults();
    return;
  }
  s.loading = true;
  renderResults();
  const [a, m] = await Promise.allSettled([
    send('SEARCH', { service: svc, q, type: 'anime', page: 1 }),
    send('SEARCH', { service: svc, q, type: 'manga', page: 1 }),
  ]);
  if (seq !== s.seq) return;
  const mk = (r) => ({ items: r.status === 'fulfilled' ? r.value.items : [], more: r.status === 'fulfilled' ? r.value.hasMore : false, page: 1, loading: false });
  s.data = { anime: mk(a), manga: mk(m), errors: [a, m].filter((r) => r.status === 'rejected').map((r) => r.reason.message) };
  s.loading = false;
  if (S.view === 'search') renderResults();
}

// "Cargar más": siguiente página (12) de un tipo, sin repetir títulos.
async function loadMore(type) {
  const s = S.search;
  const d = s.data?.[type];
  if (!d || d.loading || !d.more) return;
  const seq = s.seq;
  d.loading = true;
  renderResults();
  try {
    const r = await send('SEARCH', { service: S.source, q: s.q.trim(), type, page: d.page + 1 });
    if (seq !== s.seq) return;
    const seen = new Set(d.items.map((x) => x.id));
    d.items.push(...r.items.filter((x) => !seen.has(x.id)));
    d.page += 1;
    d.more = r.hasMore;
  } catch (e) {
    if (seq !== s.seq) return;
    toast(tr('search.loadMoreFail', { msg: e.message }), true);
  }
  d.loading = false;
  if (S.view === 'search') renderResults();
}

// --- Actividad -------------------------------------------------------------------

// La frase de cada notificación se arma aquí, en el idioma de la app; los nombres (usuario, título, hilo) vienen de AniList.
function notifText(n) {
  if (n.code === 'deleted' && !n.media) return tr('notif.deleted', { media: tr('notif.entry') });
  return tr(`notif.${n.code}`, { user: n.user || tr('notif.someone'), media: n.media, thread: n.thread || tr('notif.thread'), ep: n.episode ?? '' });
}

async function openNotifs() {
  S.view = 'notifs';
  S.notifs = { loading: true, items: [], error: null, filter: 'all' };
  render();
  try {
    const [data, unread] = await Promise.all([send('GET_NOTIFICATIONS'), send('GET_UNREAD').catch(() => S.unread)]);
    S.unread = unread || 0;
    S.notifs.items = data.anilist?.items || [];
    S.notifs.error = data.anilist?.error || null;
  } catch (e) {
    S.notifs.error = e.message;
  }
  S.notifs.loading = false;
  if (S.view === 'notifs') render();
}

function notifsView() {
  const N = S.notifs;
  const head = `<div class="act-head">
    <div class="ttl"><h1>${tr('act.title')}</h1>${!N.loading && !N.error ? `<span class="meta">${tr('act.meta', { n: N.items.length, u: S.unread })}</span>` : ''}</div>
    ${S.unread > 0 ? `<button class="btn sm" data-act="markread">${icon.checkAll(16)} ${tr('act.markAll')}</button>` : ''}
  </div>`;
  if (!S.status.anilist) {
    return `${head}<div class="banner"><p>${tr('act.onlyAniList')}</p><button class="btn pri" data-act="options">${tr('act.connectAniList')}</button></div>`;
  }
  if (N.loading) return `${head}<div class="empty">${tr('act.loading')}</div>`;
  if (N.error) return `${head}<div class="banner err"><p>${esc(N.error)}</p></div>`;
  // AniList no marca cada notificación: las N más recientes son las no leídas.
  const unreadIds = new Set(N.items.slice(0, S.unread).map((n) => n.id));
  const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
  const list = N.items.filter((n) => N.filter === 'all' || n.kind === N.filter);
  const sections = [
    [tr('act.thisWeek'), list.filter((n) => n.createdAt >= weekAgo)],
    [tr('act.earlier'), list.filter((n) => n.createdAt < weekAgo)],
  ].filter(([, items]) => items.length);
  const row = (n) => {
    const inner = `
      <span class="th" style="background:${coverBg(notifText(n))}">${esc(initials(notifText(n)))}${n.image ? `<img src="${esc(n.image)}" alt="" loading="lazy" />` : ''}</span>
      <span class="tx"><span class="kind ${n.kind}">${hasKey(`kind.${n.kind}`) ? tr(`kind.${n.kind}`) : tr('kind.other')}</span><span class="body">${esc(notifText(n))}</span></span>
      <span class="side"><span class="ago">${timeAgo(n.createdAt)}</span>${unreadIds.has(n.id) ? `<span class="unread" aria-label="${tr('act.unread')}"></span>` : ''}</span>`;
    return n.url ? `<a class="nrow" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<div class="nrow">${inner}</div>`;
  };
  return `${head}
    <div class="chips scroll">
      ${[['all', tr('act.fAll')], ['episode', tr('act.fEpisodes')], ['site', tr('act.fSite')]].map(([id, l]) => `<button class="chip${N.filter === id ? ' on' : ''}" data-act="nfilter" data-v="${id}">${l}</button>`).join('')}
    </div>
    ${!sections.length ? `<div class="empty">${tr('act.none')}</div>` : ''}
    <div class="act-list">
      ${sections.map(([label, items]) => `<div class="sec-head"><span class="lbl mono">// ${label}</span><span class="rule"></span></div>${items.map(row).join('')}`).join('')}
    </div>`;
}

// --- Calendario --------------------------------------------------------------------
// Viendo + en emisión (barras inicio → fin y episodios semanales) y planeados sin estrenar
// (fecha exacta, o el inicio de su temporada si solo se sabe eso). Solo del sitio activo.

const CAL_KINDS = ['air', 'plan', 'season'];
const calKey = (e) => `${e.provider}:${e.id}`;
const calColors = (() => {
  try {
    return JSON.parse(localStorage.getItem('calColors') || '{}');
  } catch {
    return {};
  }
})();
// Color base de cada anime (portada AniList o promedio de la portada en MAL) y luego tonos separados
// para que no se parezcan entre sí. La paleta se recalcula cuando cambian los datos o los colores.
let calPalette = { src: null, n: -1, map: {} };
function calColor(e) {
  const all = S.cal.data[S.source] || [];
  const n = Object.keys(calColors).length;
  if (calPalette.src !== all || calPalette.n !== n) {
    const rank = { air: 0, plan: 1, season: 2 };
    const list = [...all].sort((a, b) => rank[a.kind] - rank[b.kind] || a.start.localeCompare(b.start) || calKey(a).localeCompare(calKey(b)));
    calPalette = { src: all, n, map: distinctColors(list.map((x) => ({ key: calKey(x), color: x.color || calColors[calKey(x)] || hashColor(calKey(x)), from: x.start, to: lastDay(x) }))) };
  }
  return calPalette.map[calKey(e)] || tuneColor(e.color || hashColor(calKey(e)));
}
// Filas de barras visibles por semana en la vista Mes; con más, la última muestra "+N".
const CAL_MAX_LANES = 4;
const calShown = () => new Set(pref.get('calFilters', CAL_KINDS.join(',')).split(',').filter(Boolean));
const calEntries = () => (S.cal.data[S.source] || []).filter((e) => calShown().has(e.kind));
const hhmm = (unix) => new Intl.DateTimeFormat(currentLang(), { hour: '2-digit', minute: '2-digit' }).format(new Date(unix * 1000));
const approxText = (a) => (/^\d{4}-\d{2}$/.test(a) ? fmtPartialDate(a, currentLang()) : a);

function openCalendar() {
  S.view = 'calendar';
  render();
  if (!S.cal.data[S.source] || S.cal.stale.has(S.source)) loadCalendar(true);
}

async function loadCalendar(force = false) {
  const svc = S.source;
  if (!force && S.cal.data[svc]) return;
  S.cal.loading = true;
  S.cal.error = null;
  if (S.view === 'calendar') renderView();
  try {
    S.cal.data[svc] = await send('GET_CALENDAR', { service: svc });
    S.cal.stale.delete(svc);
  } catch (e) {
    S.cal.error = e.message;
  }
  S.cal.loading = false;
  if (S.view === 'calendar' && S.source === svc) renderView();
  fillCalColors(S.cal.data[svc] || []);
}

// MAL no da color: se toma el promedio de la portada (una vez por título, en caché).
const calColorFailed = new Set();
// Solo portadas de dominios con permiso en el manifest (si no, Chrome bloquea la lectura por CORS).
const COVER_HOSTS = ['cdn.myanimelist.net', 's4.anilist.co'];
const coverReadable = (url) => {
  try {
    return COVER_HOSTS.includes(new URL(url).hostname);
  } catch {
    return false;
  }
};
async function fillCalColors(entries) {
  const missing = entries.filter((e) => !e.color && coverReadable(e.image) && !calColors[calKey(e)] && !calColorFailed.has(calKey(e)));
  if (!missing.length) return;
  for (let i = 0; i < missing.length; i += 4) {
    const part = missing.slice(i, i + 4);
    const res = await Promise.all(part.map((e) => averageImageColor(e.image)));
    // Solo se guarda el color real; si la portada falla se usa el de respaldo sin cachearlo (se reintenta al volver a abrir el popup).
    part.forEach((e, j) => (res[j] ? (calColors[calKey(e)] = res[j]) : calColorFailed.add(calKey(e))));
  }
  try {
    localStorage.setItem('calColors', JSON.stringify(calColors));
  } catch {
    /* sin espacio */
  }
  if (S.view === 'calendar') renderView();
}

// Filas (episodios y estrenos) de un día.
function calDayRows(entries, day) {
  const key = dayKey(day);
  const eps = episodesOn(entries, day).map((h) => ({
    e: h.entry,
    time: hhmm(h.at),
    meta: `${h.ep != null ? `EP ${h.approx ? '~' : ''}${h.ep}` : 'EP'}${h.last ? ` · ${h.approx || h.entry.endEstimated ? tr('cal.lastApprox') : tr('cal.lastEp')}` : ''}`,
  }));
  const starts = entries
    .filter((e) => e.kind !== 'air' && e.start === key)
    .map((e) => ({
      e,
      time: e.kind === 'season' ? '~' : e.premiereAt ? hhmm(e.premiereAt) : tr('cal.allDay'),
      meta: e.kind === 'season' ? `${approxText(e.approx).toUpperCase()} ${tr('info.approx').toUpperCase()}` : tr('cal.premiere').toUpperCase(),
    }));
  return [...eps, ...starts];
}

// Fila de la lista "+N": qué es cada barra (en emisión con su progreso, estreno o temporada).
function calBarRow(e) {
  if (e.kind === 'air') return { e, time: '', meta: `${tr('cal.fAir').toUpperCase()} · EP ${e.progress}${e.episodes ? `/${e.episodes}` : ''}` };
  if (e.kind === 'plan') return { e, time: '', meta: `${tr('cal.premiere').toUpperCase()} · ${fmtPartialDate(e.start, currentLang()).toUpperCase()}` };
  return { e, time: '', meta: `${approxText(e.approx).toUpperCase()} ${tr('info.approx').toUpperCase()}` };
}

const calRowHtml = (r) => `<button class="cal-row" data-act="cal-open" data-id="${r.e.id}">
    <span class="cal-stripe" style="background:${calColor(r.e)}"></span>
    <span class="cal-row-main"><span class="cal-row-title">${esc(r.e.title)}</span><span class="cal-row-meta mono">${esc(r.meta)}</span></span>
    <span class="cal-row-time mono">${esc(r.time)}</span>
  </button>`;

function calBarStyle(b) {
  const c = calColor(b.entry);
  const r = `${b.contL ? 0 : 4}px ${b.contR ? 0 : 4}px ${b.contR ? 0 : 4}px ${b.contL ? 0 : 4}px`;
  const base = `grid-column:${b.c0 + 1} / span ${b.c1 - b.c0 + 1};grid-row:${b.lane + 1};border-radius:${r};`;
  if (b.entry.kind === 'air') return `${base}background:${c};color:${inkFor(c)}`;
  return `${base}background:${c}2e;color:var(--tx);border:1px ${b.entry.kind === 'season' ? 'dashed' : 'solid'} ${c}${b.entry.kind === 'plan' && !b.contL ? ';border-left-width:3px' : ''}`;
}

function calendarView() {
  const C = S.cal;
  const lang = currentLang();
  const today = dayKey(new Date());
  const sel = parseDay(C.sel);
  const shown = calShown();
  const entries = calEntries();
  const month = C.mode === 'month';
  const fmt = (d, o) => new Intl.DateTimeFormat(lang, o).format(d);

  let title;
  if (month) {
    const t = fmt(new Date(C.year, C.month, 1), { month: 'long', year: 'numeric' });
    title = t.charAt(0).toUpperCase() + t.slice(1);
  } else {
    const ws = weekStart(sel);
    title = tr('cal.weekOf', { a: fmt(ws, { day: 'numeric', month: 'short' }), b: fmt(addDays(ws, 6), { day: 'numeric', month: 'short' }) });
  }
  const head = `<div class="cal-head">
      <h1>${esc(title)}</h1>
      <span class="grow"></span>
      <button class="ibtn sm" data-act="cal-shift" data-v="-1" aria-label="${month ? tr('cal.prev') : tr('cal.prevWeek')}" title="${month ? tr('cal.prev') : tr('cal.prevWeek')}">${icon.back(15)}</button>
      <button class="btn sm" data-act="cal-today">${tr('cal.today')}</button>
      <button class="ibtn sm" data-act="cal-shift" data-v="1" aria-label="${month ? tr('cal.next') : tr('cal.nextWeek')}" title="${month ? tr('cal.next') : tr('cal.nextWeek')}"><span style="display:inline-flex;transform:scaleX(-1)">${icon.back(15)}</span></button>
      <div class="segmented flat" role="group">
        ${[['agenda', tr('cal.agenda')], ['month', tr('cal.month')]].map(([m, l]) => `<button class="seg${C.mode === m ? ' on' : ''}" data-act="cal-mode" data-v="${m}" aria-pressed="${C.mode === m}">${l}</button>`).join('')}
      </div>
    </div>
    <div class="chips cal-chips" role="group" aria-label="${tr('cal.filters')}">
      ${CAL_KINDS.map((k) => `<button class="chip cal-chip${shown.has(k) ? ' on' : ''}" data-act="cal-filter" data-v="${k}" aria-pressed="${shown.has(k)}"><span class="cal-sw ${k}"></span>${tr(k === 'air' ? 'cal.fAir' : k === 'plan' ? 'cal.fPlan' : 'cal.fSeason')}</button>`).join('')}
    </div>`;

  if (!S.status[S.source]) return `${head}<div class="banner"><p>${tr('home.notConnected', { site: SITE[S.source] })}</p><button class="btn pri" data-act="options">${tr('home.connectSite', { site: SITE[S.source] })}</button></div>`;
  if (C.error) return `${head}<div class="banner err"><p>${esc(C.error)}</p></div>`;
  if (C.loading && !C.data[S.source]) return `${head}<div class="empty">${tr('cal.loading')}</div>`;

  let body = '';
  if (month) {
    const dow = Array.from({ length: 7 }, (_, i) => fmt(addDays(new Date(2024, 0, 1), i), { weekday: 'short' }).replace('.', '').toUpperCase());
    const weeks = monthWeeks(C.year, C.month).map((ws) => {
      const { bars, all, lanes, more } = capWeek(layoutWeek(weekItems(entries, ws), ws), CAL_MAX_LANES);
      const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i))
        .map((d) => {
          const k = dayKey(d);
          const n = episodesOn(entries, d).length;
          return `<button class="cal-day${k === C.sel ? ' sel' : ''}${d.getMonth() !== C.month ? ' out' : ''}" data-act="cal-day" data-v="${k}" aria-pressed="${k === C.sel}" aria-label="${esc(fmt(d, { dateStyle: 'full' }))}${n ? ` · ${n} EP` : ''}"><span class="cal-num${k === today ? ' today' : ''}">${d.getDate()}</span></button>`;
        })
        .join('');
      const barHtml = bars
        .map((b) => {
          const e = b.entry;
          let label = e.epLabel ? `${e.title} · ${e.epLabel}` : e.kind === 'season' ? `${e.title} · ${approxText(e.approx)}` : e.kind === 'plan' && !b.contL ? `${tr('cal.premiere')} · ${e.title}` : e.title;
          return `<span class="cal-bar" style="${calBarStyle(b)}" title="${esc(label)}">${esc(label)}</span>`;
        })
        .join('');
      const moreHtml = more
        .map((n, c) => {
          if (!n) return '';
          const k = dayKey(addDays(ws, c));
          const open = C.moreDay === k;
          return `<button class="cal-more mono${open ? ' on' : ''}" style="grid-column:${c + 1};grid-row:${lanes}" data-act="cal-more" data-v="${k}" aria-expanded="${open}" title="${esc(tr('cal.moreAria', { n }))}">${tr('cal.more', { n })}</button>`;
        })
        .join('');
      // "+N" abierto en esta semana: lista de TODO lo que hay ese día (lo visible y lo oculto), justo debajo.
      const openCol = C.moreDay ? diffDays(parseDay(C.moreDay), ws) : -1;
      const panel =
        openCol >= 0 && openCol <= 6
          ? `<div class="cal-more-panel"><div class="cal-more-head"><span class="lbl mono">// ${esc(fmt(parseDay(C.moreDay), { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase())}</span><button class="ibtn sm" data-act="cal-more" data-v="${C.moreDay}" aria-label="${tr('cal.close')}">${icon.close(14)}</button></div><div class="cal-list">${barsOnDay(all, openCol).map((b) => calRowHtml(calBarRow(b.entry))).join('')}</div></div>`
          : '';
      return `<div class="cal-week" style="--lanes:${lanes}"><div class="cal-days">${days}</div><div class="cal-bars">${barHtml}${moreHtml}</div></div>${panel}`;
    });
    const rows = calDayRows(entries, sel);
    body = `<div class="cal-grid"><div class="cal-dow">${dow.map((d) => `<span>${d}</span>`).join('')}</div>${weeks.join('')}</div>
      <div class="sec-head"><span class="lbl mono">// ${esc(fmt(sel, { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase())}</span><span class="rule"></span></div>
      ${rows.length ? `<div class="cal-list">${rows.map(calRowHtml).join('')}</div>` : `<p class="cal-muted">${tr('cal.noDay')}</p>`}`;
  } else {
    const ws = weekStart(sel);
    const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
    const strip = days
      .map((d) => {
        const k = dayKey(d);
        const dots = episodesOn(entries, d)
          .slice(0, 4)
          .map((h) => `<i style="background:${calColor(h.entry)}"></i>`)
          .join('');
        const starts = entries.filter((e) => e.kind !== 'air' && e.start === k).slice(0, 2).map((e) => `<i class="ring" style="border-color:${calColor(e)}"></i>`).join('');
        return `<button class="cal-pill${k === C.sel ? ' sel' : ''}${k === today ? ' today' : ''}" data-act="cal-day" data-v="${k}" aria-pressed="${k === C.sel}">
          <span class="mono">${fmt(d, { weekday: 'short' }).replace('.', '').toUpperCase()}</span><b>${d.getDate()}</b><span class="dots">${dots}${starts}</span></button>`;
      })
      .join('');
    const groups = days
      .map((d) => {
        const rows = calDayRows(entries, d);
        if (!rows.length) return '';
        const k = dayKey(d);
        const label = `${k === today ? `${tr('cal.today2')} · ` : ''}${fmt(d, { weekday: 'long', day: 'numeric' }).toUpperCase()}`;
        return `<div class="cal-group${k === C.sel ? ' sel' : ''}" id="cal-${k}"><div class="sec-head"><span class="lbl mono">// ${esc(label)}</span><span class="rule"></span></div><div class="cal-list">${rows.map(calRowHtml).join('')}</div></div>`;
      })
      .join('');
    body = `<div class="cal-strip">${strip}</div>${groups || `<p class="cal-muted">${tr('cal.noWeek')}</p>`}`;
  }

  const upcoming = entries
    .filter((e) => e.kind !== 'air' && e.start >= today)
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title))
    .slice(0, 12);
  const up = upcoming
    .map((e) => {
      const d = parseDay(e.start);
      const tag = e.kind === 'season' ? `${approxText(e.approx).toUpperCase()} ~` : e.premiereExact ? tr('cal.exact') : tr('cal.estimated');
      return `<button class="cal-up" data-act="cal-open" data-id="${e.id}">
        <span class="cal-dot" style="background:${calColor(e)}"></span>
        <span class="cal-up-date mono">${d.getDate()} ${fmt(d, { month: 'short' }).replace('.', '').toUpperCase()}${d.getFullYear() !== new Date().getFullYear() ? ` ${String(d.getFullYear()).slice(2)}` : ''}</span>
        <span class="cal-up-title">${esc(e.title)}</span>
        <span class="cal-up-tag mono ${e.kind}">${esc(tag)}</span>
      </button>`;
    })
    .join('');
  return `${head}${body}
    <div class="sec-head"><span class="lbl mono">// ${tr('cal.upcoming')}</span><span class="rule"></span></div>
    ${up ? `<div class="cal-ups">${up}</div>` : `<p class="cal-muted">${tr('cal.noUpcoming')}</p>`}
    <p class="cal-muted small">${tr('cal.localTime')}</p>`;
}

// --- Eventos -----------------------------------------------------------------------

function goList() {
  S.view = 'list';
  S.detail = null;
  render();
  if (!curData()) loadList();
}

document.addEventListener('click', async (ev) => {
  if (S.menuOpen && !ev.target.closest('.menu-wrap')) {
    S.menuOpen = false;
    if (S.view === 'list') renderView();
  }
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const v = el.dataset.v;
  const id = Number(el.dataset.id);
  if (act === 'open') ev.preventDefault();

  switch (act) {
    case 'options':
      chrome.runtime.openOptionsPage();
      break;
    case 'theme':
      toggleTheme();
      renderHeader();
      break;
    case 'sync':
      if (S.syncing) break;
      S.syncing = true;
      renderHeader();
      if (S.status.anilist) send('GET_UNREAD').then((n) => { S.unread = n || 0; renderHeader(); }).catch(() => {});
      S.cal.data = {}; // el calendario se vuelve a pedir la próxima vez que se abra
      await loadList(true);
      S.syncing = false;
      renderHeader();
      break;
    case 'source':
      S.source = v;
      pref.set('activeTab', v);
      renderHeader();
      renderView();
      if (S.view === 'search') runSearch();
      else if (S.view === 'calendar') loadCalendar();
      else loadList();
      break;
    case 'lstatus':
      S.lstatus = v;
      S.filter = 'all';
      S.shown = PAGE;
      pref.set('activeStatus', v);
      renderView();
      loadList();
      break;
    case 'more':
      S.shown += PAGE;
      renderGroups();
      break;
    case 'type':
      S.type = v;
      S.filter = 'all';
      S.shown = PAGE;
      pref.set('activeType', v);
      renderView();
      break;
    case 'filter':
      S.filter = v;
      S.shown = PAGE;
      renderView();
      break;
    case 'byscore':
      S.sort = S.sort === 'score' ? 'recent' : 'score';
      renderView();
      break;
    case 'order':
      S.sort = v;
      renderView();
      break;
    case 'fmenu':
      S.menuOpen = !S.menuOpen;
      renderView();
      break;
    case 'open':
      openDetail(id);
      break;
    case 'open-result':
      openDetail(id, el.dataset.type, 'search');
      break;
    case 'search':
      openSearch();
      break;
    case 'smore':
      loadMore(v);
      break;
    case 'sfilter':
      S.search.filter = v;
      renderResults();
      break;
    case 'sclear': {
      S.search.q = '';
      const input = $('#search-q');
      input.value = '';
      el.classList.add('hidden');
      input.focus();
      clearTimeout(searchTimer);
      runSearch();
      break;
    }
    case 'inc':
      step(id, 1);
      break;
    case 'dec':
      step(id, -1);
      break;
    case 'back':
      if (S.view === 'detail' && S.detail?.from === 'search') {
        S.view = 'search';
        S.detail = null;
        render();
      } else if (S.view === 'detail' && S.detail?.from === 'calendar') {
        S.view = 'calendar';
        S.detail = null;
        render();
        $('#view').scrollTop = S.cal.scroll || 0;
        // Si cambiaste el estado (p. ej. a Terminado) se vuelve a pedir: deja de salir aunque su emisión siga.
        if (S.cal.stale.has(S.source)) loadCalendar(true);
      } else {
        goList();
      }
      break;
    case 'notifs':
      openNotifs();
      break;
    case 'calendar':
      openCalendar();
      break;
    case 'cal-mode':
      S.cal.mode = v;
      pref.set('calMode', v);
      if (v === 'month') {
        const d = parseDay(S.cal.sel);
        S.cal.year = d.getFullYear();
        S.cal.month = d.getMonth();
      }
      renderView();
      break;
    case 'cal-shift': {
      const n = Number(v);
      if (S.cal.mode === 'month') {
        const d = new Date(S.cal.year, S.cal.month + n, 1);
        S.cal.year = d.getFullYear();
        S.cal.month = d.getMonth();
        S.cal.moreDay = null;
      } else {
        S.cal.sel = dayKey(addDays(parseDay(S.cal.sel), 7 * n));
      }
      renderView();
      break;
    }
    case 'cal-today': {
      const t = new Date();
      S.cal.sel = dayKey(t);
      S.cal.year = t.getFullYear();
      S.cal.month = t.getMonth();
      renderView();
      break;
    }
    case 'cal-more':
      S.cal.moreDay = S.cal.moreDay === v ? null : v;
      if (S.cal.moreDay) S.cal.sel = v;
      renderView();
      break;
    case 'cal-day':
      S.cal.moreDay = null;
      S.cal.sel = v;
      renderView();
      if (S.cal.mode === 'agenda') $(`#cal-${v}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      break;
    case 'cal-filter': {
      const set = calShown();
      if (set.has(v)) set.delete(v);
      else set.add(v);
      pref.set('calFilters', CAL_KINDS.filter((k) => set.has(k)).join(','));
      renderView();
      break;
    }
    case 'cal-open':
      // El detalle vuelve al calendario con la misma semana/mes y día.
      S.cal.scroll = $('#view').scrollTop;
      openDetail(id, 'anime', 'calendar');
      break;
    case 'nfilter':
      S.notifs.filter = v;
      renderView();
      break;
    case 'markread':
      try {
        await send('MARK_NOTIFS_READ');
        S.unread = 0;
        toast(tr('act.markedAll'));
        render();
      } catch (e) {
        toast(tr('act.markFail', { msg: e.message }), true);
      }
      break;
    case 'zoom':
      if (S.detail?.d?.image) openLightbox(S.detail.d.image, S.detail.d.title);
      break;
    case 'mylist-toggle':
      S.detail.open = !S.detail.open;
      renderMyList();
      break;
    case 'mylist-close':
      S.detail.open = false;
      renderMyList();
      break;
    case 'status':
      patchEntry({ status: v });
      renderMyList();
      break;
    case 'prog-inc':
    case 'prog-dec': {
      const total = S.detail.d.episodes || 0;
      const n = S.detail.entry.progress + (act === 'prog-inc' ? 1 : -1);
      patchEntry({ progress: Math.max(0, total ? Math.min(total, n) : n) });
      renderMyList();
      break;
    }
    case 'save':
      saveEntry();
      break;
    default:
  }
});

document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.id === 'search-q') {
    S.search.q = t.value;
    S.search.filter = 'all';
    $('#view .clear')?.classList.toggle('hidden', !t.value);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 350);
  } else if (t.id === 'search') {
    S.query = t.value;
    S.shown = PAGE;
    renderGroups();
  } else if (S.detail?.d && t.id?.startsWith('f-')) {
    const total = S.detail.d.episodes || 0;
    if (t.id === 'f-progress') patchEntry({ progress: Math.max(0, total ? Math.min(total, Number(t.value) || 0) : Number(t.value) || 0) });
    if (t.id === 'f-score') patchEntry({ score: Math.max(0, Math.min(S.detail.d.my.scoreMax, Number(t.value) || 0)) });
    if (t.id === 'f-start') patchEntry({ startDate: t.value });
    if (t.id === 'f-finish') patchEntry({ finishDate: t.value });
    refreshMyListLabels();
  }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && S.menuOpen) {
    S.menuOpen = false;
    if (S.view === 'list') renderView();
    return;
  }
  if (ev.key === 'Escape' && S.view === 'detail' && S.detail?.open) {
    S.detail.open = false;
    renderMyList();
  }
});

// --- Arranque ---------------------------------------------------------------------------

async function boot() {
  applyTheme();
  document.documentElement.lang = currentLang();
  // Botones flotantes subir / bajar sobre el área de contenido.
  const view = $('#view');
  const up = $('#totop');
  const down = $('#tobottom');
  up.title = up.ariaLabel = tr('ui.top');
  down.title = down.ariaLabel = tr('ui.bottom');
  const updateFab = () => {
    up.classList.toggle('show', view.scrollTop > 240);
    down.classList.toggle('show', view.scrollHeight - view.clientHeight - view.scrollTop > 240);
  };
  view.addEventListener('scroll', updateFab, { passive: true });
  new MutationObserver(updateFab).observe(view, { childList: true, subtree: true });
  up.addEventListener('click', () => view.scrollTo({ top: 0, behavior: 'smooth' }));
  down.addEventListener('click', () => view.scrollTo({ top: view.scrollHeight, behavior: 'smooth' }));
  try {
    S.status = await send('STATUS');
  } catch {
    S.status = { anilist: false, mal: false };
  }
  // "Fuente predeterminada" (Opciones) manda al abrir; si no, se recuerda la última usada.
  const def = pref.get('defaultSource');
  S.source = effectiveSource(def === 'mal' || def === 'anilist' ? def : pref.get('activeTab', 'mal'));
  render();
  loadList();
  if (S.status.anilist) {
    send('GET_UNREAD')
      .then((n) => {
        S.unread = n || 0;
        if (S.view === 'list') renderHeader();
      })
      .catch(() => {});
  }
}

boot();
