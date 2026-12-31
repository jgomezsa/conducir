'use strict';
// Google account sync. The progress is one file in the hidden app folder of the user's Google Drive.
// Every sync = download, merge card by card (the most recently answered copy wins), upload.
// The OAuth client is shared with the "translate" study app, so both use the same hidden folder:
// the file names here must stay different from that app's ("progreso.json").
const GOOGLE_CLIENT_ID = '581387359609-qul3vl78fsbhd4okamn9f474232gsrak.apps.googleusercontent.com';   // public, not a secret
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const GOOGLE_KEY = 'teorico-b-google-v1';
const DRIVE_FILE = 'conducir-progreso.json', DRIVE_BACKUP = 'conducir-progreso-copia.json';

let gcfg = (() => { try { return JSON.parse(localStorage.getItem(GOOGLE_KEY)) || {}; } catch (e) { return {}; } })();
let synced = false, offline = false, syncP = null, token = null, tokenExp = 0, tokenClient = null, gsiLoading = null;
const saveGcfg = () => { try { localStorage.setItem(GOOGLE_KEY, JSON.stringify(gcfg)); } catch (e) { /* ignore */ } };
const googleReady = () => location.protocol.startsWith('http');     // Google sign-in does not work from file://

function renderGoogle() {
  const on = googleReady(), busy = !!syncP;
  $('start').textContent = !on || synced || offline ? 'Empezar sesión'
    : busy ? 'Conectando con Google…' : gcfg.error ? 'Reintentar inicio de sesión' : 'Iniciar sesión y empezar';
  $('start').disabled = $('more-new').disabled = busy;
  $('sync-box').classList.toggle('hidden', !on);
  $('start-offline').classList.toggle('hidden', !(on && gcfg.error && !synced && !busy && !offline));
  const when = gcfg.last ? new Date(gcfg.last).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : '';
  $('sync-status').textContent = busy ? 'Conectando con Google…' : gcfg.error ? gcfg.error
    : synced ? `✓ Sincronizado con Google · ${when}` : 'No has iniciado sesión en Google';
  $('sync-now').textContent = synced ? 'Sincronizar ahora' : 'Iniciar sesión con Google';
  $('sync-now').disabled = busy;
  $('storage-help').textContent = on
    ? 'El progreso se guarda en este navegador y en una carpeta oculta de tu Google Drive que solo ve la app. Se descarga al empezar y se sube al terminar la sesión.'
    : 'El progreso se guarda solo en este navegador. Para sincronizar con Google, abre la app desde su dirección web.';
}

function loadGsi() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gsiLoading ??= new Promise((ok, fail) => {
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client';
    sc.onload = ok;
    sc.onerror = () => { gsiLoading = null; sc.remove(); fail(new Error('no se pudo cargar Google, ¿sin conexión?')); };
    document.head.appendChild(sc);
  });
  return gsiLoading;
}
// Must run straight from a click or key press (nothing awaited before), or the browser blocks the sign-in window.
function getToken() {
  if (token && Date.now() < tokenExp) return Promise.resolve(token);
  if (!window.google?.accounts?.oauth2) {
    loadGsi().catch(() => {});
    return Promise.reject(new Error('Google aún no ha cargado, vuelve a intentarlo'));
  }
  return new Promise((ok, fail) => {
    tokenClient ??= google.accounts.oauth2.initTokenClient({ client_id: GOOGLE_CLIENT_ID, scope: GOOGLE_SCOPE, callback: () => {} });
    tokenClient.callback = (r) => {
      if (r.error) return fail(new Error(r.error === 'access_denied' ? 'acceso denegado' : r.error));
      token = r.access_token;
      tokenExp = Date.now() + ((+r.expires_in || 3600) - 120) * 1000;
      ok(token);
    };
    tokenClient.error_callback = (e) => fail(new Error(e.type === 'popup_closed' ? 'ventana de Google cerrada' : e.message || e.type));
    tokenClient.requestAccessToken({ prompt: '' });
  });
}

async function drive(path, opt = {}, upload = false) {
  const r = await fetch(`https://www.googleapis.com/${upload ? 'upload/' : ''}drive/v3/${path}`,
    { ...opt, headers: { Authorization: 'Bearer ' + token, ...(opt.headers || {}) } });
  if (r.status === 401) { token = null; throw new Error('la sesión de Google ha caducado'); }
  if (!r.ok) throw new Error('Google Drive: error ' + r.status);
  return r;
}
async function driveFind(name) {
  const q = encodeURIComponent(`name='${name}'`);
  const r = await (await drive(`files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`)).json();
  return r.files[0] || null;
}
async function driveWrite(name, file, obj) {          // create or replace a JSON file in appDataFolder
  const body = JSON.stringify(obj);
  if (file) return drive(`files/${file.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }, true);
  const b = 'conducir' + Date.now();
  const multi = `--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n`
    + `--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
  return drive('files?uploadType=multipart', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body: multi }, true);
}

function mergeStates(a, b) {                          // a = this device, b = copy from Drive
  if (!b?.cards) return a;
  const cards = { ...b.cards };
  for (const [id, c] of Object.entries(a.cards)) {
    const r = cards[id];
    const mine = !r || (c.last || 0) > (r.last || 0) || ((c.last || 0) === (r.last || 0) && c.seen >= r.seen);
    if (mine) cards[id] = c;
  }
  const da = a.daily, db = b.daily || da;
  const daily = da.day > db.day ? da : db.day > da.day ? db
    : { day: da.day, newDone: Math.max(da.newDone, db.newDone), more: Math.max(da.more, db.more) };
  const newer = (a.settingsAt || 0) >= (b.settingsAt || 0) ? a : b;
  return { cards, daily, settings: { ...defaultState().settings, ...newer.settings }, settingsAt: newer.settingsAt || 0 };
}

async function doSync() {
  try {
    await getToken();
    const file = await driveFind(DRIVE_FILE);
    const remote = file ? await (await drive(`files/${file.id}?alt=media`)).json() : null;
    state = mergeStates(state, remote);
    save();
    if (remote?.cards) {                              // keep one copy per day of what was in Drive
      const bk = await driveFind(DRIVE_BACKUP);
      if (!bk || new Date(bk.modifiedTime).toDateString() !== new Date().toDateString()) await driveWrite(DRIVE_BACKUP, bk, remote);
    }
    await driveWrite(DRIVE_FILE, file, state);
    gcfg.last = Date.now();
    synced = true;
    offline = false;
  } catch (e) {
    gcfg.error = `No se pudo sincronizar (${e.message})`;
  }
}
function sync() {                                     // one sync at a time; everybody waits for the same one
  if (!googleReady()) return Promise.resolve();
  if (syncP) return syncP;
  gcfg.error = null;
  syncP = doSync().finally(() => {
    syncP = null;
    saveGcfg();
    if (!$('home').classList.contains('hidden')) renderHome(); else renderGoogle();
  });
  renderGoogle();
  return syncP;
}
