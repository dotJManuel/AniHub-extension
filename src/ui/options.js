import { send } from './api.js';
import { $, esc, pref, applyTheme, toggleTheme, resolveTheme, agoLabel, logoHtml, icon, toast } from './common.js';

const ACCOUNTS = [
  { id: 'anilist', tag: 'AL', name: 'AniList', login: 'LOGIN_ANILIST' },
  { id: 'mal', tag: 'MAL', name: 'MyAnimeList', login: 'LOGIN_MAL' },
];

let status = { anilist: false, mal: false };
let users = {}; // servicio -> { name, lastSync }
let msg = '';

function renderHeader() {
  $('#hdr').innerHTML = `${logoHtml()}<span class="route-path">~/settings</span><span class="grow"></span>
    <button class="ibtn" data-act="theme" aria-label="Cambiar tema" title="Cambiar tema">${resolveTheme() === 'dark' ? icon.sun() : icon.moon()}</button>`;
}

function segmented(label, key, value, options) {
  return `<div class="segmented sans flat" role="group" aria-label="${label}">
    ${options.map(([v, l]) => `<button class="seg${value === v ? ' on' : ''}" data-act="pref" data-k="${key}" data-v="${v}" aria-pressed="${value === v}">${l}</button>`).join('')}
  </div>`;
}

function accountRow(a) {
  const on = status[a.id];
  const u = users[a.id];
  const parts = ['● conectado'];
  if (u?.name) parts.push(`@${u.name}`);
  if (u?.lastSync) parts.push(`sync ${agoLabel(u.lastSync)}`);
  return `<div class="acct">
    <span class="tag">${a.tag}</span>
    <div class="info"><b>${a.name}</b><span class="state${on ? '' : ' off'}">${on ? esc(parts.join(' · ')) : '○ sin conectar'}</span></div>
    <div class="acts">
      <button class="btn${on ? '' : ' pri'}" data-act="connect" data-id="${a.id}">${on ? 'Reconectar' : 'Conectar'}</button>
      ${on ? `<button class="btn ghost" data-act="disconnect" data-id="${a.id}">Desconectar</button>` : ''}
    </div>
  </div>`;
}

function renderPage() {
  const theme = pref.get('theme', 'system');
  const scale = pref.get('scale', 'orig');
  const both = status.anilist && status.mal;
  const source = pref.get('defaultSource') || pref.get('activeTab', 'mal');
  $('#page').innerHTML = `
    <h1>Ajustes</h1>
    <section class="panel">
      <div class="panel-head">
        <h2>Cuentas conectadas</h2>
        <p class="sub">Inicia sesión con MyAnimeList y AniList. Se abre una ventana de login; si ya tienes la sesión iniciada en el sitio, solo autoriza.</p>
      </div>
      ${ACCOUNTS.map(accountRow).join('')}
      ${msg ? `<p class="msg">${esc(msg)}</p>` : ''}
    </section>
    <section class="panel pad">
      <h2>Apariencia</h2>
      <div class="pref-row">
        <div class="t"><b>Tema</b><span>Sistema sigue la preferencia de tu dispositivo.</span></div>
        ${segmented('Tema', 'theme', theme, [['system', 'Sistema'], ['light', 'Claro'], ['dark', 'Oscuro']])}
      </div>
      ${both ? `<div class="hr"></div>
      <div class="pref-row">
        <div class="t"><b>Fuente predeterminada</b><span>La lista que se abre al entrar.</span></div>
        ${segmented('Fuente predeterminada', 'defaultSource', source, [['mal', 'MyAnimeList'], ['anilist', 'AniList']])}
      </div>` : ''}
      <div class="hr"></div>
      <div class="pref-row">
        <div class="t"><b>Escala de puntuación</b><span>Unifica cómo se muestran los scores en las tarjetas.</span></div>
        ${segmented('Escala de puntuación', 'scale', scale, [['10', '0–10'], ['100', '0–100'], ['orig', 'Original']])}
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
  msg = `Abriendo login de ${a.name}…`;
  renderPage();
  try {
    await send(a.login);
    msg = `${a.name} conectado ✓`;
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
renderHeader();
refreshStatus().catch((e) => toast(e.message, true));
