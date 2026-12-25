'use strict';
// Website version: replays are chosen by hand, converted in this browser (worker.js) and kept in IndexedDB.
// Loaded after viewer.js and replaces the parts that read files from the data folder.

const DEMOS = String.raw`%LOCALAPPDATA%\VALORANT\Saved\Demos`;
const NAMES_URL = 'https://vrf-names.vl-2dreplay.workers.dev';   // web/names; empty = no lookup
const queue = [];
let worker = null, busy = null, fault = '';

// ---------- storage ----------
const db = new Promise((resolve, reject) => {
  const open = indexedDB.open('vrf-viewer', 1);
  open.onupgradeneeded = () => { open.result.createObjectStore('meta'); open.result.createObjectStore('replay'); };
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});
async function stored(name, mode, action) {
  const tx = (await db).transaction(name, mode);
  const req = action(tx.objectStore(name));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

async function refresh() {
  const list = await stored('meta', 'readonly', (s) => s.getAll()).catch(() => []);
  vrfIndex(list.sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1)));
  showStatus();
}

openReplay = async (id) => {
  const text = await stored('replay', 'readonly', (s) => s.get(id));
  if (text) loadFromText(text);
};

readReplay = async (id) => parseReplay(await stored('replay', 'readonly', (s) => s.get(id)));

// ---------- nicknames ----------
const foundBefore = () => { try { return JSON.parse(store('vrf.found') || '{}'); } catch { return {}; } };
function addNames(names) {
  const all = { ...foundBefore(), ...names };
  store('vrf.found', JSON.stringify(all));
  vrfNames(all);
}

// Asks once, then looks up the players of every opened replay. null = no such account, not asked again.
async function lookUpNames() {
  if (!NAMES_URL || !S.data) return;
  const known = { ...foundBefore(), ...nicknames() };
  const ids = S.data.players.map((p) => p.subject).filter((id) => id && !(id in known)).slice(0, 12);
  if (!ids.length) return;
  if (!store('vrf.lookup')) {
    store('vrf.lookup', confirm(L('Шукати ніки гравців автоматично? Для цього ID гравців із реплею надсилатимуться сторонньому сервісу HenrikDev. Сам реплей нікуди не надсилається.')) ? 'yes' : 'no');
  }
  if (store('vrf.lookup') !== 'yes') return;
  try {
    const res = await fetch(NAMES_URL, { method: 'POST', body: JSON.stringify(ids) });
    if (res.ok) addNames(await res.json());
  } catch { /* offline: tried again with the next opened replay */ }
}
const showReplay = loadFromText;
loadFromText = (text) => { showReplay(text); setTimeout(lookUpNames, 300); };   // the map is drawn before the question

// ---------- converting ----------
function next() {
  if (busy || !queue.length) { showStatus(); return; }
  busy = queue.shift();
  if (!worker) {
    worker = new Worker('worker.js', { type: 'module' });
    worker.onmessage = (e) => finished(e.data);
    worker.onerror = (e) => { worker.terminate(); worker = null; finished({ error: e.message || L('не вдалося запустити обробку') }); };
  }
  busy.started = Date.now();
  worker.postMessage({ file: busy.file, id: busy.id });
  showStatus();
}

async function finished({ id, replay, meta, error }) {
  fault = error ? `${L('Не вдалося обробити {}', busy.file.name)}: ${error}` : '';
  busy = null;
  if (!error) {
    try {
      await stored('replay', 'readwrite', (s) => s.put(replay, id));
      await stored('meta', 'readwrite', (s) => s.put(JSON.parse(meta.replace(/^\uFEFF/, '')), id));
      await refresh();
    } catch {
      fault = L('Браузер не зберіг реплей (мало місця або приватне вікно), після оновлення сторінки його треба вибрати знову.');
    }
    loadFromText(replay);
  }
  next();
}

function showStatus() {
  const working = busy && `${L('Обробляю {}', busy.file.name)} · ${L('{} с', Math.round((Date.now() - busy.started) / 1000))}` + (queue.length ? ` · ${L('у черзі {}', queue.length)}` : '');
  $('webStatus').textContent = working || fault;
  const started = !!S.data || S.index.length > 0;
  if ($('start').hidden === started) return;
  $('start').hidden = started;
  window.dispatchEvent(new Event('resize'));   // the controls below the map have appeared
}
setInterval(() => busy && showStatus(), 1000);

// ---------- choosing files ----------
// .vrf = replay, names.js = nicknames found by the Windows program, anything else = already converted replay.
readFile = async (file) => {
  if (/\.vrf$/i.test(file.name)) {
    queue.push({ file, id: file.name.replace(/\.vrf$/i, '') });
    next();
    return;
  }
  const text = (await file.text()).replace(/^\uFEFF/, '');
  try {
    if (text.startsWith('vrfNames(')) {
      addNames(JSON.parse(text.slice(9, text.lastIndexOf(')'))));
    } else loadFromText(text);
    fault = '';
  } catch { fault = L('{} — це не реплей.', file.name); }
  showStatus();
};
const pick = $('fileInput');
pick.accept = '.vrf,.js,.json';
pick.multiple = true;
pick.onchange = () => { [...pick.files].forEach(readFile); pick.value = ''; };
document.addEventListener('drop', (e) => [...e.dataTransfer.files].slice(1).forEach(readFile));   // viewer.js takes the first one

const start = h('div', '', $('canvasWrap'));
start.id = 'start';
function renderStart() {
  $('dropzone').replaceChildren(pick, ` ${L('Додати реплеї: перетягни сюди файли .vrf або натисни')}`);
  start.innerHTML = `
  <h1>${L('2D-перегляд реплеїв VALORANT')}</h1>
  <p>${L('Перетягни сюди файл реплею <b>.vrf</b> або вибери його. Файл нікуди не завантажується, все відбувається у твоєму браузері.')}</p>
  <button id="choose">${L('Вибрати реплей')}</button>
  <p>${L('Реплеї лежать тут, встав цей шлях у вікно вибору файлу:')}<br><code>${DEMOS}</code> <button id="copyPath">${L('Копіювати')}</button></p>
  <p><a href="https://github.com/HolovaNazarii/vl-2dreplay/releases/latest">${L('Програма для Windows')}</a> ${L('знаходить реплеї та ніки сама.')}</p>`;
  $('choose').onclick = () => pick.click();
  $('copyPath').onclick = async () => { await navigator.clipboard.writeText(DEMOS); $('copyPath').textContent = L('Скопійовано'); };
}
renderStart();
window.addEventListener('langchange', () => { renderStart(); showStatus(); });
h('div', '', $('canvasWrap')).id = 'webStatus';

vrfNames(foundBefore());
refresh();
