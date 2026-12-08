import { send } from './api.js';
import { $, esc, pref, applyTheme, toggleTheme, resolveTheme, agoLabel, logoHtml, icon, toast } from './common.js';
import { currentLang, getLangPref, setLangPref, tr } from '../i18n.js';

const ACCOUNTS = [
  { id: 'anilist', tag: 'AL', name: 'AniList', login: 'LOGIN_ANILIST' },
  { id: 'mal', tag: 'MAL', name: 'MyAnimeList', login: 'LOGIN_MAL' },
];

let status = { anilist: false, mal: false };
let users = {}; // servicio -> { name, lastSync }
let msg = '';

function renderHeader() {
  $('#hdr').innerHTML = `${logoHtml()}<span class="route-path">~/settings</span><span class="grow"></span>
    <button class="ibtn" data-act="theme" aria-label="${tr('hdr.theme')}" title="${tr('hdr.theme')}">${resolveTheme() === 'dark' ? icon.sun() : icon.moon()}</button>`;
}

function segmented(label, key, value, options) {
  return `<div class="segmented sans flat" role="group" aria-label="${esc(label)}">
    ${options.map(([v, l]) => `<button class="seg${value === v ? ' on' : ''}" data-act="pref" data-k="${key}" data-v="${v}" aria-pressed="${value === v}">${l}</button>`).join('')}
  </div>`;
}

function accountRow(a) {
  const on = status[a.id];
  const u = users[a.id];
  const parts = [tr('set.connected')];
  if (u?.name) parts.push(`@${u.name}`);
  if (u?.lastSync) parts.push(tr('set.sync', { ago: agoLabel(u.lastSync) }));
  return `<div class="acct">
    <span class="tag">${a.tag}</span>
    <div class="info"><b>${a.name}</b><span class="state${on ? '' : ' off'}">${on ? esc(parts.join(' · ')) : tr('set.notConnected')}</span></div>
    <div class="acts">
      <button class="btn${on ? '' : ' pri'}" data-act="connect" data-id="${a.id}">${on ? tr('set.reconnect') : tr('set.connect')}</button>
      ${on ? `<button class="btn ghost" data-act="disconnect" data-id="${a.id}">${tr('set.disconnect')}</button>` : ''}
    </div>
  </div>`;
}

function renderPage() {
  const theme = pref.get('theme', 'system');
  const scale = pref.get('scale', 'orig');
  const both = status.anilist && status.mal;
  const source = pref.get('defaultSource') || pref.get('activeTab', 'mal');
  $('#page').innerHTML = `
    <h1>${tr('set.title')}</h1>
    <section class="panel">
      <div class="panel-head">
        <h2>${tr('set.connectedAccounts')}</h2>
        <p class="sub">${tr('opt.accountsSub')}</p>
      </div>
      ${ACCOUNTS.map(accountRow).join('')}
      ${msg ? `<p class="msg">${esc(msg)}</p>` : ''}
    </section>
    <section class="panel pad">
      <h2>${tr('set.appearance')}</h2>
      <div class="pref-row">
        <div class="t"><b>${tr('set.language')}</b><span>${tr('set.languageSub')}</span></div>
        ${segmented(tr('set.language'), 'lang', getLangPref(), [['system', tr('set.system')], ['es', 'Español'], ['en', 'English']])}
      </div>
      <div class="hr"></div>
      <div class="pref-row">
        <div class="t"><b>${tr('set.theme')}</b><span>${tr('set.themeSub')}</span></div>
        ${segmented(tr('set.theme'), 'theme', theme, [['system', tr('set.system')], ['light', tr('set.light')], ['dark', tr('set.dark')]])}
      </div>
      ${both ? `<div class="hr"></div>
      <div class="pref-row">
        <div class="t"><b>${tr('set.defaultSource')}</b><span>${tr('set.defaultSourceSub')}</span></div>
        ${segmented(tr('set.defaultSource'), 'defaultSource', source, [['mal', 'MyAnimeList'], ['anilist', 'AniList']])}
      </div>` : ''}
      <div class="hr"></div>
      <div class="pref-row">
        <div class="t"><b>${tr('set.scale')}</b><span>${tr('set.scaleSub')}</span></div>
        ${segmented(tr('set.scale'), 'scale', scale, [['10', '0–10'], ['100', '0–100'], ['orig', tr('set.scaleOrig')]])}
      </div>
    </section>`;
}

async function loadUsers() {
  await Promise.all(
    ACCOUNTS.filter((a) => status[a.id]).map(async (a) => {
      try {
        users[a.id] = await send('GET_USER', { service: a.id });
      } catch {
        /* sin nombre de usuario */
      }
    }),
  );
}

async function refreshStatus() {
  status = await send('STATUS');
  await loadUsers();
  renderPage();
}

// Misma secuencia de conexión de siempre: aviso, login por mensaje al service worker, refresco de estado.
async function connect(a) {
  msg = tr('set.opening', { site: a.name });
  renderPage();
  try {
    await send(a.login);
    msg = tr('opt.connectedDone', { site: a.name });
    await refreshStatus();
  } catch (e) {
    msg = '';
    renderPage();
    toast(e.message, true);
  }
}

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const a = ACCOUNTS.find((x) => x.id === el.dataset.id);
  switch (el.dataset.act) {
    case 'theme':
      toggleTheme();
      renderHeader();
      renderPage();
      break;
    case 'connect':
      connect(a);
      break;
    case 'disconnect':
      await send('LOGOUT', { provider: a.id });
      delete users[a.id];
      await refreshStatus();
      break;
    case 'pref':
      if (el.dataset.k === 'lang') {
        // Solo cambia los textos de la app; también lo ve el service worker (chrome.storage).
        setLangPref(el.dataset.v);
        document.documentElement.lang = currentLang();
        renderHeader();
        renderPage();
        break;
      }
      pref.set(el.dataset.k, el.dataset.v);
      if (el.dataset.k === 'theme') {
        applyTheme();
        renderHeader();
      }
      renderPage();
      break;
    default:
  }
});

applyTheme();
document.documentElement.lang = currentLang();
renderHeader();
refreshStatus().catch((e) => toast(e.message, true));
