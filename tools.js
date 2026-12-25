'use strict';
// Drawing on the map with the right mouse button, video clips and the list of keys.

// ---------- drawing ----------
// Points are kept in map coordinates (0..1), so lines stay in place when the map moves.
const sketch = { lines: [], now: null, round: '' };
const PEN = '#ffe14a';

function toMap(e) {
  const b = canvas.getBoundingClientRect(), size = S.base * S.view.k;
  return [(e.clientX - b.left - S.view.ox) / size, (e.clientY - b.top - S.view.oy) / size];
}
function clearSketch() { sketch.lines = []; sketch.now = null; }

function drawSketch() {
  const key = `${S.data.id}|${S.ri}`;   // a drawing belongs to its round
  if (sketch.round !== key) { clearSketch(); sketch.round = key; }
  put($('clearBtn'), 'hidden', !sketch.lines.length);
  const size = S.base * S.view.k;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const line of sketch.lines) {
    if (line.length < 2) continue;
    const pts = line.map(([u, v]) => [S.view.ox + u * size, S.view.oy + v * size]), [ex, ey] = pts.at(-1);
    const path = () => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const arrow = length > 25 && Math.hypot(ex - pts[0][0], ey - pts[0][1]) > length * 0.4;   // a circle needs no arrow
    const from = arrow && (pts.findLast(([x, y]) => Math.hypot(x - ex, y - ey) > 12) ?? pts[0]), a = from && Math.atan2(ey - from[1], ex - from[0]);
    for (const [color, width] of [['rgba(0,0,0,.6)', 6], [PEN, 3]]) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      path(); ctx.stroke();
      if (!arrow) continue;
      ctx.beginPath();
      ctx.moveTo(ex - Math.cos(a - 0.5) * 14, ey - Math.sin(a - 0.5) * 14); ctx.lineTo(ex, ey); ctx.lineTo(ex - Math.cos(a + 0.5) * 14, ey - Math.sin(a + 0.5) * 14);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 2 || !S.data) return;
  sketch.now = [toMap(e)];
  sketch.lines.push(sketch.now);
});
window.addEventListener('mousemove', (e) => { if (sketch.now) sketch.now.push(toMap(e)); });
window.addEventListener('mouseup', () => {
  if (sketch.now && sketch.now.length < 2) sketch.lines.pop();
  sketch.now = null;
});
$('clearBtn').onclick = () => { clearSketch(); $('clearBtn').blur(); };

// ---------- clips ----------
// The browser records a second canvas in real time: the map on the left, score, players and kills on the right.
const CLIP_W = 1280, CLIP_H = 720, CLIP_MAP = 960, CLIP_FPS = 30;
const CLIP_TYPES = ['video/mp4;codecs=avc1.4D0028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
let clip = null;

function startClip() {
  const type = window.MediaRecorder && CLIP_TYPES.find((x) => MediaRecorder.isTypeSupported(x));
  if (!type) { alert(L('Цей браузер не вміє записувати відео.')); return; }
  const c = document.createElement('canvas');
  c.width = CLIP_W; c.height = CLIP_H;
  try {
    clip = { g: c.getContext('2d'), chunks: [], id: S.data.id, started: performance.now() };
    drawClip();
    const rec = new MediaRecorder(c.captureStream(CLIP_FPS), { mimeType: type, videoBitsPerSecond: 8e6 }), { chunks } = clip;
    const name = `${mapName(S.data.map)}-${L('раунд')}-${S.ri + 1}-${mmss(S.t).replace(':', '-')}.${type.includes('mp4') ? 'mp4' : 'webm'}`;
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(chunks, { type }));
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    };
    rec.start(1000);
    clip.rec = rec;
  } catch (err) {
    clip = null;
    alert(L('Не вдалося почати запис: {}', err.message));
    return;
  }
  setPlaying(true);
}
function stopClip() {
  const { rec } = clip;
  clip = null;
  rec.stop();
  setPlaying(false);
}
function toggleClip() { if (S.data) { if (clip) stopClip(); else startClip(); } }

// Called after every drawn frame.
function clipFrame() {
  put($('clipBtn'), 'textContent', clip ? `■ ${mmss((performance.now() - clip.started) / 1000)}` : '●');
  put($('clipBtn'), 'className', clip ? 'on' : '');
  if (!clip) return;
  if (!S.data || S.data.id !== clip.id || !S.playing && S.t >= S.data.duration - 1) { stopClip(); return; }
  drawClip();
}

function drawClip() {
  const { g } = clip, dpr = canvas.width / canvas.getBoundingClientRect().width, size = S.base * S.view.k;
  let [cx, cy] = viewCenter();
  g.fillStyle = '#0b1118'; g.fillRect(0, 0, CLIP_W, CLIP_H);
  // the free part of the map area, without the space under the panels
  const h0 = canvas.height / dpr, w0 = Math.min(cx * 2, h0 * CLIP_MAP / CLIP_H), k = Math.min(CLIP_MAP / w0, CLIP_H / h0);
  if (size <= w0) cx = S.view.ox + size / 2;   // the whole map fits: put it in the middle
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, (cx - w0 / 2) * dpr, (cy - h0 / 2) * dpr, w0 * dpr, h0 * dpr, (CLIP_MAP - w0 * k) / 2, (CLIP_H - h0 * k) / 2, w0 * k, h0 * k);

  const x0 = CLIP_MAP + 10, x1 = CLIP_W - 20, t = S.t, r = round();
  const text = (s, x, y, color, size, align = 'left', weight = 600, max) => {
    g.font = `${weight} ${size}px Inter, Segoe UI, sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color;
    g.fillText(s, x, y, max);
  };
  const [phase, left] = clockAt(t);
  text(`${mapName(S.data.map)} · ${L('Раунд {}', r.i + 1)}`, x0, 30, '#8b95a3', 15);
  text(left ? mmss(left) : '', x1, 30, '#e9edf2', 20, 'right');
  text(phase === 'Раунд' ? '' : L(phase), x0, 52, '#8b95a3', 13);
  let y = 86;
  for (const box of [$('teamTop'), $('teamBottom')]) {
    const team = box._team, col = teamColor(team);
    text(teamTitle(team), x0, y, col, 15); text(box._score.textContent, x1, y, '#e9edf2', 18, 'right');
    y += 16;
    for (const p of S.data.players.filter((q) => q.team === team)) {
      const alive = lifeAt(p, t).alive, hp = alive ? healthAt(p, t) : 0;
      g.globalAlpha = alive ? 1 : 0.35;
      g.fillStyle = '#17212c'; g.beginPath(); g.roundRect(x0, y, x1 - x0, 28, 6); g.fill();
      g.save(); g.clip(); g.fillStyle = hexA(col, 0.35); g.fillRect(x0, y, (x1 - x0) * Math.min(1, hp / 100), 28); g.restore();
      const img = image(agentInfo(p.dev)?.displayIconSmall);
      if (img) g.drawImage(img, x0 + 4, y + 2, 24, 24);
      text(p.label, x0 + 36, y + 15, '#fff', 14, 'left', 600, 170);
      text(String(hp), x1 - 10, y + 15, '#fff', 14, 'right');
      g.globalAlpha = 1;
      y += 32;
    }
    y += 20;
  }
  const kills = S.data.kills.filter((q) => q.r === r.i && q.t <= t).slice(-Math.floor((CLIP_H - y - 6) / 24)).reverse();
  for (const q of kills) {
    g.globalAlpha = t - q.t < 6 ? 1 : 0.5;
    const gun = S.api.weapons?.find((w) => w.name === q.w), icon = gun && image(gun.icon);
    text(q.killer?.label ?? '', x0, y + 6, teamColor(q.killer?.team), 13, 'left', 600, 105);
    if (icon) { const w = Math.min(64, 14 * icon.naturalWidth / icon.naturalHeight), ih = w * icon.naturalHeight / icon.naturalWidth; g.drawImage(icon, (x0 + x1 - w) / 2, y + 6 - ih / 2, w, ih); }
    else text(q.w, (x0 + x1) / 2, y + 6, '#8b95a3', 11, 'center', 600, 70);
    text(q.victim?.label ?? '', x1, y + 6, teamColor(q.victim?.team), 13, 'right', 600, 105);
    g.globalAlpha = 1;
    y += 24;
  }
}
$('clipBtn').onclick = () => { toggleClip(); $('clipBtn').blur(); };

// ---------- keys ----------
const KEYS = [
  ['Space', 'Пауза або відтворення'], ['← →', 'На 5 секунд назад або вперед, із Shift — на 1'], ['[ ]', 'Попередній або наступний раунд'],
  ['1 … 0', 'Стежити камерою за гравцем'], ['F', 'Стежити за собою'], ['Esc', 'Відпустити камеру'], ['R', 'Показати всю мапу'],
  ['V', 'Почати або закінчити запис кліпу'], ['C', 'Стерти малюнок'], ['?', 'Ця підказка'],
  ['ЛКМ', 'Рухати мапу; клік по гравцю — стежити за ним'], ['ПКМ', 'Малювати на мапі'], ['Коліщатко', 'Наблизити або віддалити'],
];
function showHelp() {
  const box = $('helpBody');
  box.replaceChildren();
  h('h3', '', box, L('Клавіші та миша'));
  for (const [key, what] of KEYS) { h('kbd', '', box, L(key)); h('span', '', box, L(what)); }
  $('help').showModal();
}
$('helpBtn').onclick = showHelp;
$('help').onclick = () => $('help').close();
$('help').onkeydown = (e) => e.stopPropagation();
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || /^(SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.type === 'text') return;
  if (e.key === '?') showHelp();
  else if (e.code === 'KeyV') toggleClip();
  else if (e.code === 'KeyC') clearSketch();
});
