import { send } from './api.js';
import {
  $, $$, esc, pref, applyTheme, toggleTheme, resolveTheme, pad2, fmtNum, slugify, normalize, initials, coverBg,
  displayScore, shortCountdown, longCountdown, timeAgo, cleanSynopsis, hue, icon, logoHtml, toast,
} from './common.js';

// Cada sitio es independiente: la lista, el detalle y el guardado usan solo el sitio activo.
const SITE = { mal: 'MyAnimeList', anilist: 'AniList' };

// Estados de lista que se pueden ver ("viendo" incluye releyendo).
const LIST_STATUSES = ['WATCHING', 'COMPLETED', 'PAUSED', 'DROPPED', 'PLANNING'];
// Cuántas tarjetas se dibujan por grupo antes de pedir "Mostrar más" (las listas completas pueden ser enormes).
const PAGE = 60;
const LSTATUS_LABEL = (st, type) => ({
  WATCHING: type === 'anime' ? 'Viendo' : 'Leyendo',
  COMPLETED: 'Completado',
  PAUSED: 'En pausa',
  DROPPED: 'Dropeado',
  PLANNING: 'Pendiente',
})[st];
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
  byScore: false,
  query: '',
  cache: {}, // servicio -> lista
  unread: 0,
  busy: new Set(),
  syncing: false,
  detail: null,
  notifs: { loading: false, items: [], error: null, filter: 'all' },
  search: { q: '', data: null, loading: false, error: null, filter: 'all', seq: 0 },
  lstatus: LIST_STATUSES.includes(pref.get('activeStatus')) ? pref.get('activeStatus') : 'WATCHING',
  shown: PAGE,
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
    <button class="ibtn${S.syncing ? ' spin' : ''}" data-act="sync" aria-label="Sincronizar" title="Sincronizar">${icon.refresh()}</button>
    <button class="ibtn" data-act="search" aria-label="Buscar" title="Buscar">${icon.search()}</button>
    ${S.status.anilist ? `<button class="ibtn" data-act="notifs" aria-label="Notificaciones" title="Notificaciones">${icon.bell()}${S.unread > 0 ? '<span class="dot"></span>' : ''}</button>` : ''}
    <button class="ibtn" data-act="theme" aria-label="Cambiar tema" title="Cambiar tema">${resolveTheme() === 'dark' ? icon.sun() : icon.moon()}</button>
    <button class="ibtn" data-act="options" aria-label="Ajustes" title="Ajustes">${icon.sliders()}</button>
  </div>`;
}

// Segmentado MAL | AniList (solo si hay ambas cuentas conectadas).
function segHtml() {
  if (!(S.status.mal && S.status.anilist)) return '';
  return `<div class="segmented" role="group" aria-label="Fuente">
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
        : `~/${S.detail?.type || 'anime'}/${S.detail?.d ? slugify(S.detail.d.title) : '…'}`;
  const backLabel = S.view === 'detail' && S.detail?.from === 'search' ? 'Buscar' : 'Mi lista';
  hdr.innerHTML = `<div class="hdr-row">
    <button class="btn" data-act="back">${icon.back()} ${backLabel}</button>
    <span class="route-path">${esc(path)}</span>
    <span class="grow"></span>
    ${S.view === 'detail' ? `<span class="pill" title="Fuente de los datos">${SITE[S.detail.svc]}</span>` : ''}
    <button class="ibtn" data-act="theme" aria-label="Cambiar tema" title="Cambiar tema">${resolveTheme() === 'dark' ? icon.sun() : icon.moon()}</button>
  </div>${S.view === 'search' ? segHtml() : ''}`;
}

function render() {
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
    return `<div class="banner"><p>Todavía no conectaste ninguna cuenta.</p><button class="btn pri" data-act="options">Conectar una cuenta</button></div>`;
  }
  const data = curData();
  if (!data) {
    return `<div class="skeleton"><div class="cards">${'<div class="card"></div>'.repeat(6)}</div></div>`;
  }
  const filters =
    S.type === 'anime'
      ? [['all', 'Todos'], ['releasing', 'En emisión'], ['finished', 'Finalizado']]
      : [['all', 'Todos'], ['releasing', 'Publicando']];
  if (!filters.some((f) => f[0] === S.filter)) S.filter = 'all';
  return `
    ${data.errors?.length ? `<div class="banner err">${data.errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>` : ''}
    <div class="toolbar">
      <div class="tabs" role="tablist">
        ${['anime', 'manga'].map((t) => `<button class="tab${S.type === t ? ' on' : ''}" role="tab" aria-selected="${S.type === t}" data-act="type" data-v="${t}">${t === 'anime' ? 'Anime' : 'Manga'} <span class="cnt">${data[t].length}</span></button>`).join('')}
      </div>
      <div class="chips scroll" role="group" aria-label="Estado de la lista">
        ${LIST_STATUSES.map((st) => `<button class="chip${S.lstatus === st ? ' on' : ''}" data-act="lstatus" data-v="${st}" aria-pressed="${S.lstatus === st}">${LSTATUS_LABEL(st, S.type)}</button>`).join('')}
      </div>
      <div class="chips scroll">
        ${S.lstatus === 'WATCHING' ? filters.map(([id, label]) => `<button class="chip${S.filter === id ? ' on' : ''}" data-act="filter" data-v="${id}">${label}</button>`).join('') : ''}
        <button class="chip${S.byScore ? ' on' : ''}" data-act="byscore" aria-pressed="${S.byScore}">Score ↓</button>
      </div>
      <label class="searchbox">${icon.search()}<input id="search" class="search" type="search" placeholder="Buscar en tu lista…" aria-label="Buscar en tu lista" value="${esc(S.query)}" /></label>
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
      return { label, items: S.byScore ? [...g].sort((a, b) => b.score - a.score) : g };
    })
    .filter((g) => g.items.length);
  if (!groups.length) {
    box.innerHTML = `<div class="empty">${q ? 'Sin resultados para tu búsqueda.' : watching ? 'Nada por aquí.' : `No tienes ${S.type === 'anime' ? 'animes' : 'mangas'} en “${LSTATUS_LABEL(S.lstatus, S.type)}”.`}</div>`;
    return;
  }
  box.innerHTML = groups
    .map(
      (g) => `<section class="group">
        <div class="grp-head"><span class="lbl mono">// ${g.label}</span><span class="count">${pad2(g.items.length)}</span><span class="rule"></span></div>
        <div class="cards">${g.items.slice(0, S.shown).map((it) => cardHtml(it)).join('')}</div>
        ${g.items.length > S.shown ? `<div class="loadmore"><button class="btn" data-act="more">Mostrar más (${g.items.length - S.shown})</button></div>` : ''}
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
    <a class="cover" href="#" data-act="open" data-id="${it.id}" aria-label="Ver ${esc(it.title)}" style="background:${coverBg(it.title)}">
      ${it.image ? `<img class="cover-img" src="${esc(it.image)}" alt="" loading="lazy" />` : `<span class="hatch"></span><span class="initials">${esc(initials(it.title))}</span>`}
      ${it.score > 0 ? `<span class="badge score">${icon.star()}${esc(displayScore(it.score, it.provider, scale))}</span>` : ''}
      ${it.next && S.type === 'anime' ? `<span class="badge next">EP ${it.next.episode} · ${shortCountdown(it.next)}</span>` : ''}
    </a>
    <span class="scrim"></span>
    <div class="overlay">
      <h3 class="title2">${esc(it.title)}</h3>
      <div class="prog">
        <div class="prog-row"><span><b><span class="unit">${unit}</span> ${it.total ? `${fmtNum(it.progress)} / ${fmtNum(it.total)}` : fmtNum(it.progress)}</b></span><span class="pct">${pct === null ? 'ongoing' : pct + '%'}</span></div>
        <div class="bar"><i style="width:${pct === null ? 100 : pct}%"></i></div>
      </div>
      ${S.lstatus === 'WATCHING' ? `<div class="steps">
        <button class="step" data-act="dec" data-id="${it.id}" aria-label="Restar uno"${busy}>−</button>
        <button class="step plus" data-act="inc" data-id="${it.id}" aria-label="Sumar uno"${busy}>+1</button>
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
    toast(`Guardado en ${SITE[S.source]} (${next})`);
  } catch (e) {
    if (it.progress === next) it.progress = prev;
    toast(`No se guardó: ${e.message}`, true);
  } finally {
    S.busy.delete(id);
    updateCard(it);
  }
}

// --- Detalle ---------------------------------------------------------------------

const STATUS_LABEL = (type) => [
  ['WATCHING', type === 'anime' ? 'Viendo' : 'Leyendo'],
  ['COMPLETED', 'Completado'],
  ['PAUSED', 'En pausa'],
  ['DROPPED', 'Dropeado'],
  ['PLANNING', 'Pendiente'],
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
  if (!d) return `<div class="empty">Cargando detalle…</div>`;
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
  const studio = d.studios?.[0];
  const links = (d.streaming || []).map((l) => `<a class="btn sm" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${icon.play()} ${esc(l.site)}</a>`).join('');

  return `<div class="detail">
    <section class="hero">
      ${d.image
        ? `<button class="hero-cover" data-act="zoom" title="Ver imagen completa" aria-label="Ver imagen completa"><img src="${esc(d.image)}" alt="${esc(d.title)}" /></button>`
        : `<div class="hero-cover" style="background:${coverBg(d.title)};cursor:default"></div>`}
      <div class="hero-info">
        <div class="hero-head">
          <div class="row-wrap">
            <span class="pill${d.release === 'releasing' ? ' live' : ''}">● ${esc(d.status)}</span>
            ${d.format ? `<span class="pill">${esc(d.format)}</span>` : ''}
            ${d.season ? `<span class="pill">${esc(d.season)}</span>` : ''}
            ${studio ? `<span class="pill">${esc(studio)}</span>` : ''}
          </div>
          <h1>${esc(d.title)}</h1>
          ${alts.length ? `<p class="alt-title">${esc(alts.join(' · '))}</p>` : ''}
        </div>
        <div class="row-wrap">
          <a class="btn sm" href="${esc(d.siteUrl)}" target="_blank" rel="noopener noreferrer">${icon.out()} Abrir en ${SITE[d.provider]}</a>
          ${links}
        </div>
      </div>
    </section>
    <div class="stat-panel">${cells.map(([k, v]) => `<div class="stat"><span class="lbl">${esc(k)}</span><span class="val">${esc(v)}</span></div>`).join('')}</div>
    ${syn.text ? `<div class="dsec"><span class="lbl">// SINOPSIS</span><p class="synopsis">${esc(syn.text)}</p>${syn.source ? `<span class="src-line">fuente: ${esc(syn.source)}</span>` : ''}</div>` : ''}
    ${d.genres?.length ? `<div class="dsec"><span class="lbl">// GÉNEROS</span><div class="row-wrap">${d.genres.map((g) => `<span class="pill">${esc(g)}</span>`).join('')}</div></div>` : ''}
    ${d.characters?.length ? `<div class="dsec"><span class="lbl">// PERSONAJES</span><div class="chars">${d.characters.map((c) => `
      <div class="char">
        <span class="av" style="background:oklch(0.45 0.1 ${hue(c.name)})">${esc(initials(c.name))}${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" />` : ''}</span>
        <span class="cn"><b title="${esc(c.name)}">${esc(c.name)}</b>${c.role ? `<span>${esc(c.role)}</span>` : ''}</span>
      </div>`).join('')}</div></div>` : ''}
    ${D.loadingExtras ? `<span class="src-line">Cargando personajes y enlaces…</span>` : ''}
    ${d.externalLinks?.length ? `<div class="dsec"><span class="lbl">// ENLACES</span><div class="row-wrap">${d.externalLinks.map((l) => `<a class="pill" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.site)}</a>`).join('')}</div></div>` : ''}
  </div>`;
}

// Panel "Mi lista": barra fija abajo que se abre como panel deslizable. Guarda solo en este sitio.
const isOnList = () => S.detail.d.my.status !== null;
const isDirty = () => JSON.stringify(S.detail.entry) !== JSON.stringify(S.detail.saved);

function myListSummary() {
  const D = S.detail;
  const e = D.entry;
  if (!isOnList() && !isDirty()) return 'No está en tu lista';
  const statusName = e.status === 'REPEATING' ? (D.type === 'anime' ? 'Reviendo' : 'Releyendo') : (STATUS_LABEL(D.type).find(([v]) => v === e.status)?.[1] || '');
  const total = D.d.episodes || 0;
  return [statusName, `${D.type === 'anime' ? 'EP' : 'CH'} ${e.progress}${total ? ` / ${total}` : ''}`, e.score > 0 ? `★ ${e.score}` : ''].filter(Boolean).join(' · ');
}

function syncState() {
  const D = S.detail;
  const dirty = JSON.stringify(D.entry) !== JSON.stringify(D.saved);
  if (D.saving) return ['● guardando…', ' dirty'];
  if (D.failed) return ['● error al guardar', ' err'];
  if (dirty) return ['● sin guardar', ' dirty'];
  return isOnList() ? ['● sincronizado', ''] : ['○ no está en tu lista', ''];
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
    <aside class="mylist${D.open ? '' : ' collapsed'}" aria-label="Mi lista">
      <div class="mylist-head">
        <h2>Mi lista</h2>
        <span class="sync-state${cls}" role="status">${label}</span>
        <button class="btn sm" data-act="mylist-toggle" aria-expanded="${D.open}">${D.open ? 'Cerrar' : isOnList() ? 'Editar' : 'Agregar'}</button>
      </div>
      <p class="mylist-sum mono">${esc(myListSummary())}</p>
      <div class="mylist-body">
        <div class="fgroup">
          <span class="lbl">ESTADO</span>
          <div class="st-row">
            ${STATUS_LABEL(D.type).map(([v, l]) => `<button class="st${e.status === v ? ' on' : ''}" data-act="status" data-v="${v}" aria-pressed="${e.status === v}">${l}</button>`).join('')}
            ${e.status === 'REPEATING' ? `<button class="st on" aria-pressed="true">${isAnime ? 'Reviendo' : 'Releyendo'}</button>` : ''}
          </div>
        </div>
        <div class="fgroup">
          <label class="lbl" for="f-progress">PROGRESO · ${isAnime ? 'EPISODIOS' : 'CAPÍTULOS'}</label>
          <div class="prog-ctl">
            <button class="mini" data-act="prog-dec" aria-label="Restar uno">−</button>
            <input id="f-progress" class="field" style="text-align:center" type="number" min="0" value="${e.progress}" />
            <button class="mini plus" data-act="prog-inc" aria-label="Sumar uno">+</button>
          </div>
          ${d.next && isAnime ? `<span class="hint">Siguiente: EP ${d.next.episode} · en ${longCountdown(d.next)}</span>` : ''}
        </div>
        <div class="fgroup">
          <label class="lbl" for="f-score">PUNTUACIÓN · 0–${d.my.scoreMax}</label>
          <input id="f-score" class="field" type="number" min="0" max="${d.my.scoreMax}" value="${e.score}" />
        </div>
        <div class="two">
          <div class="fgroup"><label class="lbl" for="f-start">INICIO</label><input id="f-start" class="field" type="date" value="${esc(e.startDate)}" /></div>
          <div class="fgroup"><label class="lbl" for="f-finish">FIN</label><input id="f-finish" class="field" type="date" value="${esc(e.finishDate)}" /></div>
        </div>
        <button class="save" data-act="save"${D.saving ? ' disabled' : ''}>${D.saving ? 'Guardando…' : isOnList() ? 'Guardar cambios' : 'Agregar a mi lista'}</button>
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
    toast(`Guardado en ${SITE[D.svc]}`);
  } catch (e) {
    D.saving = false;
    D.failed = true;
    renderMyList();
    toast(`Falló en ${SITE[D.svc]}: ${e.message}`, true);
  }
}

// Vista previa de la portada a tamaño completo; se cierra con clic fuera, ✕ o Esc.
function openLightbox(src, title) {
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.innerHTML = `<img src="${esc(src)}" alt="${esc(title)}" /><button class="lightbox-close" aria-label="Cerrar">${icon.close()}</button>`;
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

const LIST_LABEL = (type) => ({
  WATCHING: type === 'anime' ? 'VIENDO' : 'LEYENDO',
  PLANNING: 'PENDIENTE',
  COMPLETED: 'COMPLETADO',
  PAUSED: 'EN PAUSA',
  DROPPED: 'DROPEADO',
  REPEATING: type === 'anime' ? 'REVIENDO' : 'RELEYENDO',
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
      <input id="search-q" class="search" type="search" autocomplete="off" placeholder="Busca un anime o un manga…" aria-label="Buscar anime o manga" value="${esc(q)}" />
      <button type="button" class="clear${q ? '' : ' hidden'}" data-act="sclear" aria-label="Borrar búsqueda">${icon.close(16)}</button>
    </label>
    <div id="sresults"></div>`;
}

function resultCardHtml(r) {
  const unit = r.type === 'anime' ? 'EP' : 'CH';
  const scale = pref.get('scale', 'orig');
  const meta = [r.format, r.year ? String(r.year) : '', r.total ? `${r.total} ${unit}` : ''].filter(Boolean).join(' · ');
  return `<article class="card">
    <a class="cover" href="#" data-act="open-result" data-id="${r.id}" data-type="${r.type}" aria-label="Ver ${esc(r.title)}" style="background:${coverBg(r.title)}">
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
    box.innerHTML = `<div class="banner"><p>Conecta ${SITE[S.source]} para buscar ahí.</p><button class="btn pri" data-act="options">Conectar ${SITE[S.source]}</button></div>`;
    return;
  }
  if (q.length < searchMin()) {
    box.innerHTML = `<div class="empty">${q.length === 0 ? `Escribe el nombre de un anime o manga para buscarlo en ${SITE[S.source]}.` : `Escribe al menos ${searchMin()} caracteres.`}</div>`;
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
  const filters = [['all', 'Todo', total], ['anime', 'Anime', data.anime.items.length], ['manga', 'Manga', data.manga.items.length]];
  const groups = [['anime', 'ANIME'], ['manga', 'MANGA']].filter(([t]) => (s.filter === 'all' || s.filter === t) && data[t].items.length);
  box.innerHTML = `
    ${data.errors.length ? `<div class="banner err">${data.errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>` : ''}
    <div class="chips scroll" style="margin:12px 0 14px">${filters.map(([id, label, n]) => `<button class="chip${s.filter === id ? ' on' : ''}" data-act="sfilter" data-v="${id}">${label} ${n}</button>`).join('')}</div>
    ${!groups.length && !data.errors.length ? `<div class="empty">Sin resultados para “${esc(q)}”.</div>` : ''}
    ${groups.map(([t, label]) => {
      const d = data[t];
      return `<section class="group">
        <div class="grp-head"><span class="lbl mono">// ${label}</span><span class="count">${pad2(d.items.length)}</span><span class="rule"></span></div>
        <div class="cards">${d.items.map(resultCardHtml).join('')}</div>
        ${d.more ? `<div class="loadmore"><button class="btn" data-act="smore" data-v="${t}"${d.loading ? ' disabled' : ''}>${d.loading ? 'Cargando…' : 'Cargar más'}</button></div>` : ''}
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
    toast(`No se pudo cargar más: ${e.message}`, true);
  }
  d.loading = false;
  if (S.view === 'search') renderResults();
}

// --- Actividad -------------------------------------------------------------------

const KIND_LABEL = {
  episode: 'NUEVO EPISODIO', site: 'AÑADIDO AL SITIO', follow: 'NUEVO SEGUIDOR', activity: 'ACTIVIDAD',
  thread: 'FORO', data: 'CAMBIO EN EL SITIO', other: 'AVISO',
};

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
    <div class="ttl"><h1>Actividad</h1>${!N.loading && !N.error ? `<span class="meta">AniList · ${N.items.length} · ${S.unread} sin leer</span>` : ''}</div>
    ${S.unread > 0 ? `<button class="btn sm" data-act="markread">${icon.checkAll(16)} Marcar todo como leído</button>` : ''}
  </div>`;
  if (!S.status.anilist) {
    return `${head}<div class="banner"><p>Las notificaciones solo están disponibles con AniList; MyAnimeList no ofrece esa API.</p><button class="btn pri" data-act="options">Conectar AniList</button></div>`;
  }
  if (N.loading) return `${head}<div class="empty">Cargando actividad…</div>`;
  if (N.error) return `${head}<div class="banner err"><p>${esc(N.error)}</p></div>`;
  // AniList no marca cada notificación: las N más recientes son las no leídas.
  const unreadIds = new Set(N.items.slice(0, S.unread).map((n) => n.id));
  const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
  const list = N.items.filter((n) => N.filter === 'all' || n.kind === N.filter);
  const sections = [
    ['ESTA SEMANA', list.filter((n) => n.createdAt >= weekAgo)],
    ['ANTES', list.filter((n) => n.createdAt < weekAgo)],
  ].filter(([, items]) => items.length);
  const row = (n) => {
    const inner = `
      <span class="th" style="background:${coverBg(n.text)}">${esc(initials(n.text))}${n.image ? `<img src="${esc(n.image)}" alt="" loading="lazy" />` : ''}</span>
      <span class="tx"><span class="kind ${n.kind}">${KIND_LABEL[n.kind] || 'AVISO'}</span><span class="body">${esc(n.text)}</span></span>
      <span class="side"><span class="ago">${timeAgo(n.createdAt)}</span>${unreadIds.has(n.id) ? '<span class="unread" aria-label="Sin leer"></span>' : ''}</span>`;
    return n.url ? `<a class="nrow" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<div class="nrow">${inner}</div>`;
  };
  return `${head}
    <div class="chips scroll">
      ${[['all', 'Todo'], ['episode', 'Episodios'], ['site', 'Nuevos en el sitio']].map(([id, l]) => `<button class="chip${N.filter === id ? ' on' : ''}" data-act="nfilter" data-v="${id}">${l}</button>`).join('')}
    </div>
    ${!sections.length ? '<div class="empty">No hay notificaciones.</div>' : ''}
    <div class="act-list">
      ${sections.map(([label, items]) => `<div class="sec-head"><span class="lbl mono">// ${label}</span><span class="rule"></span></div>${items.map(row).join('')}`).join('')}
    </div>`;
}

// --- Eventos -----------------------------------------------------------------------

function goList() {
  S.view = 'list';
  S.detail = null;
  render();
  if (!curData()) loadList();
}

document.addEventListener('click', async (ev) => {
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
      S.byScore = !S.byScore;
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
      } else {
        goList();
      }
      break;
    case 'notifs':
      openNotifs();
      break;
    case 'nfilter':
      S.notifs.filter = v;
      renderView();
      break;
    case 'markread':
      try {
        await send('MARK_NOTIFS_READ');
        S.unread = 0;
        toast('Todo marcado como leído');
        render();
      } catch (e) {
        toast(`No se pudo marcar: ${e.message}`, true);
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
  if (ev.key === 'Escape' && S.view === 'detail' && S.detail?.open) {
    S.detail.open = false;
    renderMyList();
  }
});

// --- Arranque ---------------------------------------------------------------------------

async function boot() {
  applyTheme();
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
