import { sfx } from './sound.js';
import { renderDieSvg, renderMapTileGlyph, renderUiIcon } from './icons.js';

let ws = null;
let state = null;
let lanInfo = null;
let lastSfxId = null;
let confettiFired = false;
let showRulesModal = false;
let currentRoomCode = new URLSearchParams(location.search).get('room') || '';

// Smooth 60fps curved-road pawn-hopping animation state
let lastSeenMoveId = null;
let animState = null; // { playerId, fromPos, targetPos, displayPos, roll, phase: 'dice' | 'hopping' | 'landed' }
let animTimer = null;
let animRaf = null;
let cachedGeom = null; // { boardLength, pathEl, totalLen, totalH, pts, tileLens, tileR }

const snowLayer = document.getElementById('snowLayer');
const headerLeft = document.getElementById('headerLeft');
const headerTitle = document.getElementById('headerTitle');
const headerRight = document.getElementById('headerRight');
const hostMain = document.getElementById('hostMain');
const hostDock = document.getElementById('hostDock');
const modalRoot = document.getElementById('modalRoot');
const toastEl = document.getElementById('toast');

function initSnow() {
  for (let i = 0; i < 34; i++) {
    const el = document.createElement('div');
    el.className = 'snowflake';
    const size = 3 + Math.random() * 5;
    el.style.width = `${size}px`;
    el.style.height = `${size}px`;
    el.style.left = `${Math.random() * 100}%`;
    el.style.animationDuration = `${8 + Math.random() * 10}s`;
    el.style.animationDelay = `${-Math.random() * 14}s`;
    snowLayer.appendChild(el);
  }
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.add('hidden'), 3500);
}

function fireConfetti() {
  const colors = ['#d4b475', '#9a2324', '#2c524b', '#faf6ec', '#ecd49a', '#7cb5b2'];
  for (let i = 0; i < 70; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDuration = `${2.4 + Math.random() * 2.2}s`;
    piece.style.animationDelay = `${Math.random() * 0.8}s`;
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 5000);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatClock(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function send(type, payload = {}) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

async function loadLanInfo(roomCode) {
  try {
    const q = roomCode ? `?room=${encodeURIComponent(roomCode)}` : '';
    const res = await fetch(`/api/info${q}`);
    lanInfo = await res.json();
    render();
  } catch {
    // ignore
  }
}

function startMoveAnimation(move) {
  clearTimeout(animTimer);
  cancelAnimationFrame(animRaf);
  animState = {
    playerId: move.playerId,
    fromPos: move.from,
    targetPos: move.to,
    displayPos: move.from,
    roll: move.roll,
    phase: 'dice',
  };
  render();

  // Phase 1: show rolled dice clearly for 520ms
  animTimer = setTimeout(() => {
    if (!animState) return;
    animState.phase = 'hopping';
    const steps = Math.max(1, move.to - move.from);
    const msPerStep = 420;
    const totalDur = steps * msPerStep;
    const startTs = performance.now();
    let lastSoundStep = -1;

    const frame = (now) => {
      if (!animState) return;
      const elapsed = now - startTs;
      const progress = Math.min(1, elapsed / totalDur);
      const exactStep = progress * steps;
      const stepIdx = Math.min(steps - 1, Math.floor(exactStep));
      const localT = Math.min(1, exactStep - stepIdx);

      // Play gentle xylophone chime once per tile hop
      if (stepIdx > lastSoundStep) {
        lastSoundStep = stepIdx;
        sfx.play('step');
      }

      // Smooth ease-in-out cubic along the real curved SVG road + bouncy jump arc
      const easedT =
        localT < 0.5 ? 4 * localT * localT * localT : 1 - Math.pow(-2 * localT + 2, 3) / 2;

      if (cachedGeom && cachedGeom.pathEl) {
        const idxA = move.from + stepIdx;
        const idxB = Math.min(move.to, idxA + 1);
        const lenA = cachedGeom.tileLens[idxA] ?? 0;
        const lenB = cachedGeom.tileLens[idxB] ?? lenA;
        const curLen = lenA + (lenB - lenA) * easedT;
        const pt = cachedGeom.pathEl.getPointAtLength(curLen);
        const hopArc = -Math.sin(localT * Math.PI) * 28;
        const pawnEl = document.getElementById(`pawn-${move.playerId}`);
        if (pawnEl) {
          const px = pt.x;
          const py = pt.y - cachedGeom.tileR - 14 + hopArc;
          pawnEl.setAttribute('transform', `translate(${px.toFixed(1)}, ${py.toFixed(1)})`);
        }

        // Smooth camera glide following the pawn every frame
        const scroller = document.getElementById('storybookScroll');
        const worldEl = document.getElementById('storybookWorld');
        if (scroller && worldEl && worldEl.clientHeight) {
          const targetPxY = (pt.y / cachedGeom.totalH) * worldEl.clientHeight;
          const desiredTop = Math.max(0, targetPxY - scroller.clientHeight * 0.48);
          scroller.scrollTop += (desiredTop - scroller.scrollTop) * 0.14;
        }
      }

      if (progress < 1) {
        animRaf = requestAnimationFrame(frame);
      } else {
        animState.displayPos = move.to;
        animState.phase = 'landed';
        render();
        animTimer = setTimeout(() => {
          animState = null;
          render();
        }, 560);
      }
    };

    animRaf = requestAnimationFrame(frame);
  }, 520);
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);

  ws.addEventListener('open', () => {
    send('register_host', { roomCode: currentRoomCode || undefined });
  });

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'error') {
      showToast(msg.message);
      return;
    }
    if (msg.type === 'room_assigned' && msg.roomCode) {
      currentRoomCode = msg.roomCode;
      const url = new URL(location.href);
      if (url.searchParams.get('room') !== currentRoomCode) {
        url.searchParams.set('room', currentRoomCode);
        history.replaceState(null, '', url.toString());
      }
      loadLanInfo(currentRoomCode);
      return;
    }
    if (msg.type === 'state') {
      state = msg.state;
      if (state.lastSfx && state.lastSfx.id !== lastSfxId) {
        lastSfxId = state.lastSfx.id;
        sfx.play(state.lastSfx.type);
      }
      // Trigger smooth step-by-step pawn hop when a new dice move happens
      if (state.screen === 'race' && state.race?.lastMove) {
        const mv = state.race.lastMove;
        if (mv.moveId !== lastSeenMoveId) {
          lastSeenMoveId = mv.moveId;
          if (mv.to > mv.from) {
            startMoveAnimation(mv);
            return;
          }
        }
      } else if (state.screen !== 'race') {
        clearTimeout(animTimer);
        animState = null;
        lastSeenMoveId = null;
      }
      render();
    }
  });

  ws.addEventListener('close', () => {
    setTimeout(connect, 1500);
  });
}

function getPlayer(id) {
  return state?.players?.find((p) => p.id === id) || null;
}

// ==================== SEAMLESS 1:4 HOLIDAY TOWN MAP ====================

const FULL_MAP_W = 1000;
const FULL_MAP_H = 4000; // exact 1:4 ratio (500x2000)

// Pixel-traced centerline of the single continuous glowing golden street
const FULL_MAP_PATH = [
  [560, 645],
  [605, 725],
  [470, 800],
  [270, 915],
  [255, 1020],
  [385, 1135],
  [615, 1235],
  [715, 1345],
  [670, 1465],
  [455, 1605],
  [255, 1735],
  [260, 1835],
  [485, 1935],
  [665, 2065],
  [775, 2195],
  [715, 2310],
  [475, 2450],
  [235, 2605],
  [215, 2710],
  [385, 2855],
  [640, 2975],
  [715, 3145],
  [660, 3330],
  [760, 3530],
  [705, 3685],
  [500, 3765],
];

function buildStorybookPathData() {
  const allPts = FULL_MAP_PATH;
  let d = `M ${allPts[0][0]} ${allPts[0][1]}`;
  for (let i = 1; i < allPts.length - 1; i++) {
    const xc = (allPts[i][0] + allPts[i + 1][0]) / 2;
    const yc = (allPts[i][1] + allPts[i + 1][1]) / 2;
    d += ` Q ${allPts[i][0]} ${allPts[i][1]}, ${xc} ${yc}`;
  }
  const last = allPts[allPts.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

function samplePathPoints(pathD, count) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const tempPath = document.createElementNS(svgNS, 'path');
  tempPath.setAttribute('d', pathD);
  const totalLen = tempPath.getTotalLength();
  const pts = [];
  const tileLens = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const len = t * totalLen;
    const p = tempPath.getPointAtLength(len);
    pts.push({ x: p.x, y: p.y });
    tileLens.push(len);
  }
  return { pts, tileLens, pathEl: tempPath, totalLen };
}

let lastAutoScrollKey = null;

function scrollCameraToPoint(worldY, totalH, instant = false) {
  const scroller = document.getElementById('storybookScroll');
  const worldEl = document.getElementById('storybookWorld');
  if (!scroller || !worldEl) return;
  const renderedH = worldEl.clientHeight || scroller.scrollHeight;
  if (!renderedH) return;
  const targetPxY = (worldY / totalH) * renderedH;
  const desiredTop = Math.max(0, targetPxY - scroller.clientHeight * 0.48);
  scroller.scrollTo({ top: desiredTop, behavior: instant ? 'auto' : 'smooth' });
}

// ==================== RENDERING ====================

function renderAvatarImg(avatarObj, size = 34) {
  const src = avatarObj?.img || '/assets/avatars/deer.jpg';
  return `<span class="avatar-circle" style="width:${size}px;height:${size}px;background:${avatarObj?.bg || '#c49e57'}"><img src="${src}" alt="${escapeHtml(avatarObj?.name || '')}" /></span>`;
}

function renderHeader() {
  const soundSvg = renderUiIcon(sfx.muted ? 'soundOff' : 'soundOn', 16);
  const soundLabel = sfx.muted ? 'Звук выкл' : 'Звук вкл';

  if (!state || state.screen === 'lobby') {
    headerTitle.textContent = 'Новогодний вечер 2027';
    headerLeft.innerHTML = `<span class="ivory-pill">Игроков: ${state ? state.players.length : 0}</span>`;
    headerRight.innerHTML = `
      <button class="icon-btn" data-action="toggle-sound">${soundSvg} ${soundLabel}</button>
    `;
    return;
  }

  if (state.screen === 'race') {
    const r = state.race;
    const modeLabel = r.humorMode === 'adult' ? '18+' : 'Лёгкий';
    headerTitle.textContent = 'Новогодняя гонка до курантов';
    headerLeft.innerHTML = `
      <span class="ivory-pill">Круг ${r.roundNumber}</span>
      <span class="ivory-pill ${r.humorMode === 'adult' ? 'crimson' : ''}">${modeLabel}</span>
    `;
    headerRight.innerHTML = `
      <span class="ivory-pill">Финиш: ${r.boardLength}</span>
      <button class="icon-btn" data-action="toggle-sound">${soundSvg}</button>
      <button class="icon-btn" data-action="to-lobby">${renderUiIcon('home', 15)} В лобби</button>
    `;
    return;
  }

  if (state.screen === 'grinch') {
    const g = state.grinch;
    headerTitle.textContent = 'Кто испортил Новый год?';
    headerLeft.innerHTML = `
      <span class="ivory-pill crimson">Гринчей: ${g.grinchCount}</span>
      <span class="ivory-pill">${g.humorMode === 'adult' ? '18+' : 'Лёгкий'}</span>
    `;
    headerRight.innerHTML = `
      <button class="icon-btn" data-action="toggle-sound">${soundSvg}</button>
      <button class="icon-btn" data-action="to-lobby">${renderUiIcon('home', 15)} В лобби</button>
    `;
  }
}

function renderLobby() {
  hostDock.classList.add('hidden');
  modalRoot.innerHTML = '';
  confettiFired = false;

  const s = state.settings;
  const phoneCount = state.players.filter((p) => !p.isLocal).length;
  const localCount = state.players.filter((p) => p.isLocal).length;

  const playersHtml =
    state.players.length === 0
      ? `<p style="color: var(--ink-muted); margin-top: 10px; font-size: 14px;">Пока никого нет — сканируйте QR-код с телефонов или добавьте игрока с ноутбука.</p>`
      : `<div class="players-strip">${state.players
          .map(
            (p) => `
          <div class="player-chip ${p.connected ? '' : 'offline'}">
            ${renderAvatarImg(p.avatarObj, 34)}
            <span>${escapeHtml(p.name)}${p.isLocal ? ' (ноут)' : ''}</span>
            <button class="chip-remove" title="Удалить" data-remove-player="${p.id}">✕</button>
          </div>`
          )
          .join('')}</div>`;

  hostMain.innerHTML = `
    <div class="lobby-grid">
      <section class="ivory-card qr-panel">
        <div>
          <h2>Подключайтесь с телефонов</h2>
          <p style="font-size:13.5px; color:var(--ink-muted); margin-top:4px;">Наведите камеру телефона на QR-код в общей Wi-Fi сети</p>
        </div>
        <div class="qr-frame">
          ${
            lanInfo?.qrDataUrl
              ? `<img src="${lanInfo.qrDataUrl}" alt="QR-код для входа" />`
              : `<div style="width:210px;height:210px;display:flex;align-items:center;justify-content:center;">Загрузка QR...</div>`
          }
        </div>
        <div class="lan-url">${lanInfo ? escapeHtml(lanInfo.playUrl) : '...'}</div>
        ${currentRoomCode ? `<span class="ivory-pill">Комната: ${escapeHtml(currentRoomCode)}</span>` : ''}
        <a href="/play${currentRoomCode ? `?room=${encodeURIComponent(currentRoomCode)}` : ''}" target="_blank" style="font-size:12.5px; color:var(--wood-mid); font-weight:700;">Открыть экран телефона в соседней вкладке →</a>
      </section>

      <div class="lobby-right">
        <section class="ivory-card">
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
            <h2 class="section-heading">Гости за столом (${state.players.length})</h2>
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:12.5px; font-weight:700; color:var(--ink-muted);">Юмор:</span>
              <div class="segmented">
                <button class="${s.humorMode === 'light' ? 'active' : ''}" data-set-humor="light">Лёгкий</button>
                <button class="${s.humorMode === 'adult' ? 'active adult' : ''}" data-set-humor="adult">18+</button>
              </div>
            </div>
          </div>
          ${playersHtml}
          <form class="local-add-row" id="localPlayerForm">
            <input class="ivory-input" id="localNameInput" type="text" maxlength="18" placeholder="Добавить локального игрока (с ноутбука)..." />
            <button class="btn-ivory" type="submit">+ Добавить</button>
          </form>
        </section>

        <div class="games-picker">
          <section class="ivory-card game-launch-card">
            <div>
              <h3>Новогодняя гонка до курантов</h3>
              <p style="margin-top:6px;">Большая праздничная настолка: кубик, Крокодил (тайное слово на телефон), Фанты, Подставы, Блиц и уютные тосты.</p>
              <div class="setting-row" style="margin-top:12px;">
                <span>Длина поля:</span>
                <div class="segmented">
                  ${[30, 60, 90]
                    .map(
                      (len) =>
                        `<button class="${s.boardLength === len ? 'active' : ''}" data-set-length="${len}">${len} кл.</button>`
                    )
                    .join('')}
                </div>
              </div>
            </div>
            <button class="btn-gold" data-action="start-race" ${state.players.length < 2 ? 'disabled' : ''}>
              Начать гонку ${state.players.length < 2 ? '(нужно 2+ игрока)' : ''}
            </button>
          </section>

          <section class="ivory-card game-launch-card">
            <div>
              <img class="grinch-hero-img" src="/assets/grinch_steal.jpg" alt="Гринч" />
              <h3>Кто испортил Новый год?</h3>
              <p style="margin-top:6px;">Детектив со словами на телефонах: гости знают новогоднее слово, а Гринч — нет. Вычислите его до конца таймера!</p>
              <div class="setting-row" style="margin-top:10px;">
                <span>Гринчей:</span>
                <div class="segmented">
                  <button class="${s.grinchCount === 1 ? 'active' : ''}" data-set-grinch-count="1">1</button>
                  <button class="${s.grinchCount === 2 ? 'active adult' : ''}" data-set-grinch-count="2">2</button>
                </div>
              </div>
              <div class="setting-row">
                <span>Таймер:</span>
                <div class="segmented">
                  ${[180, 240, 300]
                    .map(
                      (sec) =>
                        `<button class="${s.grinchDurationSec === sec ? 'active' : ''}" data-set-grinch-dur="${sec}">${sec / 60} мин</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div class="setting-row">
                <span>Подсказка категории Гринчу:</span>
                <div class="segmented">
                  <button class="${s.grinchShowCategory ? 'active' : ''}" data-set-grinch-cat="true">Вкл</button>
                  <button class="${!s.grinchShowCategory ? 'active' : ''}" data-set-grinch-cat="false">Выкл</button>
                </div>
              </div>
              ${
                localCount > 0
                  ? `<p style="font-size:12px; color:var(--crimson); margin-top:4px;">Локальные игроки (${localCount}) без телефона не участвуют в этой игре.</p>`
                  : ''
              }
            </div>
            <button class="btn-crimson" data-action="start-grinch" ${phoneCount < 3 ? 'disabled' : ''}>
              Начать раунд ${phoneCount < 3 ? `(нужно 3+ телефона, сейчас ${phoneCount})` : ''}
            </button>
          </section>
        </div>
      </div>
    </div>
  `;
}

const TILE_FILLS = {
  spruce: { fill: '#2c524b', stroke: '#ecd49a', text: '#faf6ec', num: '#ecd49a' },
  crimson: { fill: '#9a2324', stroke: '#ecd49a', text: '#faf6ec', num: '#ecd49a' },
  gold: { fill: '#dfb96e', stroke: '#faf6ec', text: '#1e3733', num: '#1e3733' },
  mint: { fill: '#a9d5d2', stroke: '#faf6ec', text: '#1e3733', num: '#1e3733' },
  start: { fill: '#faf6ec', stroke: '#d4b475', text: '#1e3733', num: '#1e3733' },
};

function renderRace() {
  const r = state.race;
  const totalH = FULL_MAP_H;
  const pathD = buildStorybookPathData();
  const sampled = samplePathPoints(pathD, r.board.length);
  const pts = sampled.pts;

  // Spacious, readable tactile cookie medallions along the single seamless 1:4 golden street!
  const tileR = r.boardLength === 30 ? 30 : r.boardLength === 60 ? 23 : 18;
  const iconSize = r.boardLength === 30 ? 22 : r.boardLength === 60 ? 17 : 13;
  const numSize = r.boardLength === 30 ? 11.5 : r.boardLength === 60 ? 9.5 : 8.5;

  cachedGeom = {
    boardLength: r.boardLength,
    pathEl: sampled.pathEl,
    totalLen: sampled.totalLen,
    totalH,
    pts,
    tileLens: sampled.tileLens,
    tileR,
  };

  // Compute display positions (respecting smooth hopping animation!)
  const displayPositions = { ...r.positions };
  if (animState) {
    displayPositions[animState.playerId] = animState.displayPos;
  }

  // Group pawns per tile
  const pawnsByTile = {};
  for (const pid of r.playerOrder) {
    const pos = displayPositions[pid] ?? 0;
    if (!pawnsByTile[pos]) pawnsByTile[pos] = [];
    pawnsByTile[pos].push(pid);
  }

  const tilesSvg = r.board
    .map((tile, idx) => {
      const pt = pts[idx];
      const palette =
        tile.type === 'start'
          ? TILE_FILLS.start
          : tile.type === 'finish'
            ? TILE_FILLS.crimson
            : TILE_FILLS[tile.color] || TILE_FILLS.mint;
      const isLanded = animState?.phase === 'landed' && animState.targetPos === idx;
      const rSize = tile.type === 'finish' ? tileR + 7 : tileR;

      const glyphScale = r.boardLength === 30 ? 1.15 : r.boardLength === 60 ? 0.92 : 0.74;

      return `
        <g class="map-tile-group ${isLanded ? 'landed-pulse' : ''}" transform="translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})">
          <ellipse cx="0" cy="${rSize - 2}" rx="${rSize + 3}" ry="${Math.round(rSize * 0.42)}" fill="rgba(19,36,33,0.28)" />
          <circle cx="0" cy="5.5" r="${rSize}" fill="#a86d10" />
          <circle cx="0" cy="0" r="${rSize}" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="${tile.type === 'finish' ? 3.5 : 2.5}" />
          <circle cx="0" cy="0" r="${rSize - 4.5}" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="1.2" />
          <g transform="translate(0, ${tile.index > 0 && tile.type !== 'finish' ? -3 : 0}) scale(${glyphScale})">
            ${renderMapTileGlyph(tile.type, palette.text)}
          </g>
          ${
            tile.type === 'finish'
              ? `<rect x="-32" y="${rSize - 10}" width="64" height="19" rx="9" fill="#faf6ec" stroke="#d4b475" stroke-width="2" />
                 <text x="0" y="${rSize + 3}" text-anchor="middle" font-family="Rubik, sans-serif" font-size="12" font-weight="800" fill="#4c230d">00:00</text>`
              : tile.index > 0
                ? `<text x="0" y="${rSize - 4.5}" text-anchor="middle" font-family="Rubik, sans-serif" font-size="${numSize}" font-weight="800" fill="${palette.num}">${tile.index}</text>`
                : `<rect x="-34" y="${rSize - 8}" width="68" height="18" rx="9" fill="#4c230d" stroke="#fff1a8" stroke-width="1.6" />
                   <text x="0" y="${rSize + 4.5}" text-anchor="middle" font-family="Rubik, sans-serif" font-size="10" font-weight="800" fill="#fffaf0">СТАРТ</text>`
          }
        </g>
      `;
    })
    .join('');

  // Render floating circular 3D character portrait pawns on top of tiles
  const pawnClips = [];
  const pawnsSvg = Object.entries(pawnsByTile)
    .map(([tileIdxStr, pids]) => {
      const idx = Number(tileIdxStr);
      const pt = pts[idx] || pts[0];
      return pids
        .map((pid, k) => {
          const p = getPlayer(pid);
          if (!p) return '';
          const spread = pids.length === 1 ? 0 : (k - (pids.length - 1) / 2) * 32;
          const isTurn = pid === r.currentPlayerId && r.phase !== 'finished';
          const hasShield = r.shields[pid];
          const isFrozen = r.frozen?.[pid];
          const pr = isTurn ? 26 : 21;
          const clipId = `clip-${pid}`;
          pawnClips.push(`<clipPath id="${clipId}"><circle cx="0" cy="0" r="${pr - 2}" /></clipPath>`);
          const px = pt.x + spread;
          const py = pt.y - tileR - 18;
          const imgSrc = p.avatarObj?.img || '/assets/avatars/deer.jpg';
          return `
            <g class="map-pawn-group" id="pawn-${pid}" transform="translate(${px.toFixed(1)}, ${py.toFixed(1)})">
              <g class="${isTurn ? 'pawn-float' : ''}">
                <ellipse cx="0" cy="${pr + 4}" rx="${pr * 0.72}" ry="6" fill="rgba(8,14,34,0.45)" />
                <circle cx="0" cy="0" r="${pr + 2}" fill="#4c230d" />
                <circle cx="0" cy="0" r="${pr}" fill="${p.avatarObj.bg}" stroke="${isTurn ? '#fff1a8' : '#f5be36'}" stroke-width="${isTurn ? 4 : 3}" />
                <image href="${imgSrc}" x="${-(pr - 2)}" y="${-(pr - 2)}" width="${(pr - 2) * 2}" height="${(pr - 2) * 2}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice" />
                ${
                  hasShield
                    ? `<circle cx="${pr - 2}" cy="${pr - 4}" r="9" fill="#46a819" stroke="#fff1a8" stroke-width="2" />
                       <path d="M${pr - 2} ${pr - 9} L${pr - 6} ${pr - 7} V${pr - 4} C${pr - 6} ${pr - 1.5} ${pr - 2} ${pr} ${pr - 2} ${pr} C${pr - 2} ${pr} ${pr + 2} ${pr - 1.5} ${pr + 2} ${pr - 4} V${pr - 7} Z" fill="#fff" />`
                    : ''
                }
                ${
                  isFrozen
                    ? `<circle cx="${-(pr - 2)}" cy="${pr - 4}" r="9" fill="#2c84d6" stroke="#fff" stroke-width="2" />
                       <text x="${-(pr - 2)}" y="${pr}" text-anchor="middle" font-family="Rubik, sans-serif" font-size="11" font-weight="900" fill="#fff">*</text>`
                    : ''
                }
                ${
                  isTurn
                    ? `<rect x="-44" y="${-(pr + 24)}" width="88" height="20" rx="10" fill="#4c230d" stroke="#f5be36" stroke-width="2" />
                       <text x="0" y="${-(pr + 10.5)}" text-anchor="middle" font-family="Rubik, sans-serif" font-size="11" font-weight="800" fill="#fffaf0">${escapeHtml(p.name.slice(0, 10))}</text>`
                    : ''
                }
              </g>
            </g>
          `;
        })
        .join('');
    })
    .join('');

  // Preserve scroll position & avoid reloading painted images when already mounted for this boardLength!
  const existingWorld = document.getElementById('storybookWorld');
  const needsFullMount = !existingWorld || Number(existingWorld.dataset.boardLength) !== r.boardLength;

  if (needsFullMount) {
    // Living warm golden fairy-light sparkles scattered down the seamless 1:4 holiday town
    const sparklesHtml = Array.from({ length: 28 }, (_, i) => {
      const left = 10 + ((i * 37) % 80);
      const top = ((i + 0.5) / 28) * 94 + 3;
      const size = 8 + (i % 4) * 4;
      const dur = 2.6 + (i % 5) * 0.7;
      const delay = -(i * 0.45);
      return `<div class="fairy-sparkle" style="left:${left}%;top:${top.toFixed(1)}%;width:${size}px;height:${size}px;animation-duration:${dur}s;animation-delay:${delay}s;"></div>`;
    }).join('');

    hostMain.innerHTML = `
      <div class="race-stage">
        <div class="race-status-banner" id="raceStatusBanner">${escapeHtml(r.lastLog)}</div>
        <div id="diceBannerSlot"></div>
        <div class="storybook-scroll" id="storybookScroll">
          <div class="storybook-world" id="storybookWorld" data-board-length="${r.boardLength}">
            <div class="map-panels">
              <div class="map-panel-wrap">
                <img class="map-panel-img" src="/assets/map_full.jpg?v=4kfull" alt="Новогодняя сказка" />
              </div>
            </div>
            ${sparklesHtml}
            <svg class="storybook-overlay-svg" id="storybookOverlaySvg" viewBox="0 0 ${FULL_MAP_W} ${totalH}" preserveAspectRatio="xMidYMin meet"></svg>
          </div>
        </div>
        <div class="map-legend">
          <span>Крокодил</span>
          <span>• Фант</span>
          <span>• Подстава</span>
          <span>• Блиц</span>
          <span>• Подарок</span>
          <span>• Тост</span>
        </div>
        <button class="icon-btn camera-btn" data-action="focus-pawn">${renderUiIcon('target', 15)} К фишке</button>
      </div>
    `;
    lastAutoScrollKey = null;
  } else {
    const banner = document.getElementById('raceStatusBanner');
    if (banner) banner.textContent = r.lastLog;
  }

  const diceSlot = document.getElementById('diceBannerSlot');
  if (diceSlot) {
    diceSlot.innerHTML = animState
      ? `<div class="dice-banner-pop" style="display:flex;align-items:center;gap:10px;">${renderDieSvg(animState.roll, 30)} Выпало ${animState.roll}!</div>`
      : '';
  }

  const overlaySvg = document.getElementById('storybookOverlaySvg');
  if (overlaySvg) {
    overlaySvg.innerHTML = `
      <defs>${pawnClips.join('')}</defs>
      <path d="${pathD}" fill="none" stroke="rgba(255,250,240,0.45)" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
      <path d="${pathD}" fill="none" stroke="#f5be36" stroke-width="4" stroke-dasharray="10 12" stroke-linecap="round" opacity="0.9" />
      ${tilesSvg}
      ${pawnsSvg}
    `;
  }

  // Smooth auto-camera follow whenever turn changes or pawn hops
  const focusPlayerId = animState ? animState.playerId : r.currentPlayerId;
  const focusTileIdx = displayPositions[focusPlayerId] ?? 0;
  const focusPt = pts[focusTileIdx] || pts[0];
  const scrollKey = `${focusPlayerId}:${focusTileIdx}`;
  if (focusPt && scrollKey !== lastAutoScrollKey) {
    lastAutoScrollKey = scrollKey;
    // Slight delay on initial mount so images establish height
    setTimeout(() => scrollCameraToPoint(focusPt.y, totalH, needsFullMount), needsFullMount ? 120 : 0);
  }

  // Sculpted floating wooden bottom dock with 3D SVG Die
  const current = getPlayer(r.currentPlayerId);
  const canRoll = r.phase === 'awaiting_roll' && !animState;
  const dieVal = animState ? animState.roll : r.lastDice || 5;

  hostDock.classList.remove('hidden');
  hostDock.innerHTML = `
    <div class="dock-side">
      ${
        current
          ? `<div class="ivory-pill">
              ${renderAvatarImg(current.avatarObj, 26)}
              ${escapeHtml(current.name)} • кл. ${displayPositions[current.id]}
            </div>`
          : ''
      }
      <button class="dock-card-btn" data-action="open-rules">${renderUiIcon('book', 15)} Правила</button>
    </div>
    <button class="dice-medallion ${animState?.phase === 'dice' ? 'rolling' : ''}" data-action="host-roll" ${canRoll ? '' : 'disabled'} title="Бросить кубик">
      ${renderDieSvg(dieVal, 42)}
      <span class="dice-sub">${canRoll ? 'Бросить' : animState ? `Выпало ${animState.roll}` : r.lastDice ? `Выпало ${r.lastDice}` : 'Ход'}</span>
    </button>
    <div class="dock-side right">
      <button class="dock-card-btn red" data-action="skip-turn" ${r.phase === 'finished' || animState ? 'disabled' : ''}>${renderUiIcon('skip', 14)} Пропустить</button>
      <button class="dock-card-btn" data-action="start-race">${renderUiIcon('refresh', 14)} Новая</button>
    </div>
  `;

  renderRaceModal(r);
}

function renderRulesModal() {
  modalRoot.innerHTML = `
    <div class="event-overlay">
      <div class="ivory-card event-modal" style="text-align:left; align-items:stretch;">
        <div class="event-badge" style="align-self:center;">📖 Правила гонки за 30 секунд</div>
        <h2 style="text-align:center;">Как играть в «Новогоднюю гонку до курантов»</h2>
        <div style="display:flex;flex-direction:column;gap:10px;font-size:15px;line-height:1.45;">
          <div><strong>1. Бросок кубика:</strong> в свой ход нажми <strong>«Бросить кубик»</strong> на телефоне (или на золотую кнопку на ноутбуке). Фишка прошагает по зимней тропинке к дверям <strong>00:00</strong>.</div>
          <div><strong>🎭 Крокодил:</strong> тайное слово приходит только на телефон игрока! Прочитай спокойно, жми <strong>«Запустить таймер»</strong> и показывай жестами 45 сек. Угадали → <strong>+1 шаг</strong>.</div>
          <div><strong>🎲 Фант:</strong> выполни весёлое задание за столом. Остальные голосуют с телефонов: Засчитано (<strong>+1</strong>) или Халтура (<strong>-1</strong>).</div>
          <div><strong>🃏 Подстава:</strong> сюрприз в духе Уно/Манчкина (обмен местами, откат лидера, Щит 🛡️ или доп. ход).</div>
          <div><strong>⚡ Блиц «Кто из нас?»:</strong> все голосуют с телефонов за одного из компании — победитель получает <strong>+1 шаг</strong>.</div>
          <div><strong>🎁 Подарок / 🥂 Тост:</strong> мгновенный приятный бонус или уютная пауза с тостом!</div>
        </div>
        <div class="modal-actions" style="justify-content:center;">
          <button class="btn-gold" data-action="close-rules">Понятно, играем!</button>
        </div>
      </div>
    </div>
  `;
}

function renderRaceModal(r) {
  if (showRulesModal) {
    renderRulesModal();
    return;
  }

  // Wait until pawn finishes hopping and pulsing on the landed tile!
  if (animState || r.phase === 'awaiting_roll') {
    modalRoot.innerHTML = '';
    return;
  }

  if (r.phase === 'finished') {
    if (!confettiFired) {
      confettiFired = true;
      fireConfetti();
    }
    const winner = getPlayer(r.winnerId);
    const standings = [...r.playerOrder]
      .sort((a, b) => (r.positions[b] ?? 0) - (r.positions[a] ?? 0))
      .map((id, idx) => {
        const p = getPlayer(id);
        return `<div class="ivory-pill">${idx + 1}. ${p?.avatarObj.emoji || ''} ${escapeHtml(p?.name)} — ${r.positions[id]} кл.</div>`;
      })
      .join('');

    modalRoot.innerHTML = `
      <div class="event-overlay">
        <div class="ivory-card event-modal">
          <div class="event-badge">🎆 00:00 — Бой курантов!</div>
          <h2>Победил(а) ${escapeHtml(winner?.name)} ${winner?.avatarObj.emoji || ''}</h2>
          <p class="event-text">С Новым 2027 годом! Поднимаем бокалы за Главного по празднику!</p>
          <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;">${standings}</div>
          <div class="modal-actions">
            <button class="btn-gold" data-action="start-race">🎲 Сыграть ещё раз</button>
            <button class="btn-pine" data-action="to-lobby">🏠 В общее лобби</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  const ev = r.activeEvent;
  if (!ev) {
    modalRoot.innerHTML = '';
    return;
  }

  if (r.phase === 'crocodile') {
    const actor = getPlayer(ev.actorId);
    modalRoot.innerHTML = `
      <div class="event-overlay">
        <div class="ivory-card event-modal">
          <div class="event-badge">🎭 Крокодил</div>
          <h2>Показывает ${escapeHtml(actor?.name)} ${actor?.avatarObj.emoji || ''}</h2>
          <div class="timer-circle">${ev.timerSec}</div>
          <p class="event-text">
            ${
              ev.timerRunning
                ? 'Таймер пошёл! Объясняй жестами без слов!'
                : 'Тайное слово уже на телефоне игрока. Прочитай спокойно и запускай таймер!'
            }
          </p>
          ${
            ev.revealedOnHost && ev.secretWord
              ? `<div class="secret-box" style="width:100%;"><div style="font-size:12px;font-weight:700;color:var(--ink-muted);">СЕКРЕТНОЕ СЛОВО</div><div class="secret-word">${escapeHtml(ev.secretWord)}</div></div>`
              : ''
          }
          <div class="modal-actions">
            ${
              !ev.timerRunning
                ? `<button class="btn-gold" data-action="start-croc-timer">▶ Запустить таймер (45с)</button>`
                : ''
            }
            <button class="btn-gold" data-action="croc-yes">✅ Угадали! (+1 шаг)</button>
            <button class="btn-crimson" data-action="croc-no">❌ Не угадали (0)</button>
            <button class="btn-ivory" data-action="croc-toggle-host">${ev.revealedOnHost ? '🙈 Скрыть слово' : '👁 Показать на ноутбуке'}</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (r.phase === 'fant') {
    const actor = getPlayer(ev.actorId);
    modalRoot.innerHTML = `
      <div class="event-overlay">
        <div class="ivory-card event-modal">
          <div class="event-badge">🎲 Новогодний фант</div>
          <h2>Задание для ${escapeHtml(actor?.name)} ${actor?.avatarObj.emoji || ''}</h2>
          <p class="event-text">${escapeHtml(ev.text)}</p>
          <p style="font-size:13.5px;color:var(--ink-muted);font-weight:700;">
            Остальные голосуют с телефонов: ✅ ${ev.yesCount} / ❌ ${ev.noCount}
          </p>
          <div class="modal-actions">
            <button class="btn-gold" data-action="fant-yes">✅ Засчитано (+1 шаг)</button>
            <button class="btn-crimson" data-action="fant-no">❌ Халтура (-1 шаг)</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (r.phase === 'penalty_vote') {
    const actor = getPlayer(ev.actorId);
    const optsHtml = ev.options
      .map(
        (o) => `
        <button class="btn-ivory" data-penalty-override="${o.id}" style="display:flex;align-items:center;gap:8px;">
          <span>${o.icon} ${escapeHtml(o.label)}</span>
          <span class="ivory-pill" style="padding:2px 8px;font-size:11px;">${ev.counts[o.id] || 0}</span>
        </button>`
      )
      .join('');

    modalRoot.innerHTML = `
      <div class="event-overlay">
        <div class="ivory-card event-modal">
          <div class="event-badge">😈 Наказание за косяк!</div>
          <h2>${escapeHtml(ev.reason)} — решаем судьбу ${escapeHtml(actor?.name)}!</h2>
          <p class="event-text">Остальные игроки голосуют на телефонах, какое наказание выдать (проголосовало: ${ev.votedCount}):</p>
          <div class="modal-actions">${optsHtml}</div>
          <div class="modal-actions" style="margin-top:8px;">
            <button class="btn-crimson" data-action="penalty-apply">⚖️ Применить по голосам</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (r.phase === 'sabotage_target') {
    const actor = getPlayer(ev.actorId);
    const targets = r.playerOrder
      .filter((id) => id !== ev.actorId)
      .map((id) => {
        const p = getPlayer(id);
        return `<button class="btn-ivory" data-sabotage-target="${id}">${p?.avatarObj.emoji || ''} ${escapeHtml(p?.name)} (кл. ${r.positions[id]}${r.shields[id] ? ' 🛡️' : ''})</button>`;
      })
      .join('');

    modalRoot.innerHTML = `
      <div class="event-overlay">
        <div class="ivory-card event-modal">
          <div class="event-badge">🃏 Подстава</div>
          <h2>${ev.card.icon} ${escapeHtml(ev.card.title)}</h2>
          <p class="event-text">${escapeHtml(ev.card.description)}</p>
          <p style="font-size:13.5px;color:var(--ink-muted);font-weight:700;">${escapeHtml(actor?.name)} выбирает цель на телефоне (или выберите здесь):</p>
          <div class="modal-actions">${targets}</div>
        </div>
      </div>
    `;
    return;
  }

  if (r.phase === 'blitz') {
    modalRoot.innerHTML = `
      <div class="event-overlay">
        <div class="ivory-card event-modal">
          <div class="event-badge">⚡ Блиц «Кто из нас?»</div>
          <div class="timer-circle">${ev.timerSec}</div>
          <h2>${escapeHtml(ev.question)}</h2>
          <p style="font-size:14px;color:var(--ink-muted);font-weight:700;">Проголосовало с телефонов: ${ev.votedIds.length}</p>
          <div class="modal-actions">
            <button class="btn-gold" data-action="blitz-finish">Подвести итоги сейчас</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (r.phase === 'blitz_result') {
    const tallyHtml = Object.entries(ev.tally || {})
      .sort((a, b) => b[1] - a[1])
      .map(([id, count]) => {
        const p = getPlayer(id);
        const isWin = ev.winnerIds.includes(id);
        return `<span class="ivory-pill ${isWin ? 'crimson' : ''}">${p?.avatarObj.emoji || ''} ${escapeHtml(p?.name)}: ${count}</span>`;
      })
      .join('');

    modalRoot.innerHTML = `
      <div class="event-overlay">
        <div class="ivory-card event-modal">
          <div class="event-badge">⚡ Итоги Блица</div>
          <h2>${escapeHtml(ev.question)}</h2>
          <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;">${tallyHtml || '<span class="ivory-pill">Голосов не было</span>'}</div>
          <p class="event-text">${escapeHtml(r.lastLog)}</p>
          <div class="modal-actions">
            <button class="btn-gold" data-action="continue-result">Дальше →</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (r.phase === 'notice') {
    modalRoot.innerHTML = `
      <div class="event-overlay">
        <div class="ivory-card event-modal">
          <div class="event-badge">${ev.icon} Событие</div>
          <h2>${escapeHtml(ev.title)}</h2>
          <p class="event-text">${escapeHtml(ev.text)}</p>
          <div class="modal-actions">
            <button class="btn-gold" data-action="continue-result">${ev.extraRoll ? '🎲 Бросить ещё раз!' : 'Продолжить →'}</button>
          </div>
        </div>
      </div>
    `;
  }
}

function renderGrinch() {
  hostDock.classList.add('hidden');
  modalRoot.innerHTML = '';

  const g = state.grinch;
  const firstQ = getPlayer(g.firstQuestionerId);

  if (g.phase === 'finished' && !confettiFired) {
    confettiFired = true;
    fireConfetti();
  } else if (g.phase !== 'finished') {
    confettiFired = false;
  }

  const playersHtml = g.participantIds
    .map((pid) => {
      const p = getPlayer(pid);
      if (!p) return '';
      const hasVoted = Boolean(g.votedMap[pid]);
      const isGrinchRevealed = g.phase === 'finished' && g.grinchIds?.includes(pid);
      const isEliminated = g.eliminatedId === pid;
      const votesReceived =
        g.votes ? Object.values(g.votes).filter((target) => target === pid).length : 0;

      return `
        <div class="grinch-player-card ${hasVoted && g.phase === 'voting' ? 'voted' : ''} ${isGrinchRevealed ? 'is-grinch' : ''}">
          ${renderAvatarImg(p.avatarObj, 56)}
          <strong style="font-size:16px;">${escapeHtml(p.name)}</strong>
          ${g.phase === 'voting' ? `<span style="font-size:12px;font-weight:700;color:${hasVoted ? 'var(--green-mid)' : 'var(--ink-muted)'};">${hasVoted ? 'Проголосовал' : 'Думает...'}</span>` : ''}
          ${g.phase === 'finished' ? `<span class="ivory-pill ${isGrinchRevealed ? 'crimson' : ''}" style="font-size:11px;padding:3px 10px;">${isGrinchRevealed ? 'ГРИНЧ' : 'Гость'}</span>` : ''}
          ${g.votes && votesReceived > 0 ? `<span style="font-size:12px;color:var(--red-mid);font-weight:700;">Голосов против: ${votesReceived}</span>` : ''}
          ${isEliminated ? `<span style="font-size:11px;font-weight:800;color:var(--red-mid);">Подозреваемый</span>` : ''}
        </div>
      `;
    })
    .join('');

  let rightHeader = '';
  let rightBody = '';

  if (g.phase === 'discussion') {
    rightHeader = 'Идёт обсуждение — вычислите Гринча!';
    rightBody = `
      <p style="font-size:15px;color:var(--ink-muted);margin-top:6px;">
        Посмотрите роли на своих телефонах. Первый вопрос задаёт: <strong>${firstQ?.avatarObj.emoji || ''} ${escapeHtml(firstQ?.name)}</strong>!
      </p>
      <div class="grinch-players-grid">${playersHtml}</div>
    `;
  } else if (g.phase === 'voting') {
    const votedCount = Object.keys(g.votedMap).length;
    rightHeader = `Тайное голосование (${votedCount} / ${g.participantIds.length})`;
    rightBody = `
      <p style="font-size:15px;color:var(--ink-muted);margin-top:6px;">Выберите на своих телефонах того, кто кажется Гринчем!</p>
      <div class="grinch-players-grid">${playersHtml}</div>
      <div style="margin-top:18px;display:flex;justify-content:center;">
        <button class="btn-gold" data-action="grinch-finish-vote">Подвести итоги досрочно</button>
      </div>
    `;
  } else if (g.phase === 'tie') {
    const tiedNames = g.tiedIds.map((id) => getPlayer(id)?.name).filter(Boolean).join(', ');
    rightHeader = 'Ничья в голосовании!';
    rightBody = `
      <p style="font-size:17px;font-weight:700;margin-top:8px;">Поровну голосов набрали: ${escapeHtml(tiedNames)}.</p>
      <div class="modal-actions" style="margin-top:18px;">
        <button class="btn-gold" data-action="grinch-tie-revote">🔄 Переголосовать</button>
        <button class="btn-crimson" data-action="grinch-tie-end">😈 Никто не выбыл (победа Гринча)</button>
      </div>
      <div class="grinch-players-grid">${playersHtml}</div>
    `;
  } else if (g.phase === 'last_chance') {
    const elim = getPlayer(g.eliminatedId);
    rightHeader = 'Поймали Гринча! Последний шанс!';
    rightBody = `
      <p style="font-size:18px;font-weight:700;margin-top:8px;">
        😈 <strong>${escapeHtml(elim?.name)}</strong> — действительно Гринч! У него есть <strong>${g.lastChanceTimerSec} сек</strong>, чтобы вслух угадать загаданное слово и спастись!
      </p>
      <div class="modal-actions" style="margin-top:18px;">
        <button class="btn-crimson" data-action="grinch-lc-yes">😈 Угадал слово → Победа Гринча!</button>
        <button class="btn-gold" data-action="grinch-lc-no">🎄 Не угадал → Победа Гостей!</button>
      </div>
      <div class="grinch-players-grid">${playersHtml}</div>
    `;
  } else if (g.phase === 'finished') {
    const guestsWon = g.winner === 'guests';
    rightHeader = guestsWon ? '🎆 Победа Гостей! Новый год спасён!' : '😈 Победа Гринча! Праздник испорчен!';
    rightBody = `
      <div class="secret-box" style="margin-top:10px;cursor:default;">
        <div style="font-size:12px;font-weight:800;color:var(--ink-muted);">ЗАГАДАННОЕ СЛОВО (${escapeHtml(g.category)})</div>
        <div class="secret-word">${escapeHtml(g.secretWord)}</div>
      </div>
      <div class="grinch-players-grid">${playersHtml}</div>
      <div class="modal-actions" style="margin-top:18px;">
        <button class="btn-gold" data-action="start-grinch">🔄 Новый раунд</button>
        <button class="btn-pine" data-action="to-lobby">🏠 В общее лобби</button>
      </div>
    `;
  }

  const grinchPosterSrc =
    g.phase === 'last_chance' || (g.phase === 'finished' && g.winner === 'grinch')
      ? '/assets/grinch_steal.jpg'
      : '/assets/grinch_chair.jpg';

  hostMain.innerHTML = `
    <div class="grinch-stage">
      <aside class="arched-doors-card">
        <img class="grinch-poster-photo" src="${grinchPosterSrc}" alt="Гринч" />
        <div style="font-size:13px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:var(--gold-light);">
          ${g.phase === 'last_chance' ? 'Последний шанс Гринча!' : g.phase === 'finished' ? 'Раунд завершён' : 'До разоблачения'}
        </div>
        <div class="big-clock">
          ${g.phase === 'last_chance' ? `${g.lastChanceTimerSec}с` : formatClock(g.timerSec)}
        </div>
        ${
          g.phase === 'discussion'
            ? `<div style="display:flex;flex-direction:column;gap:10px;width:100%;margin-top:4px;">
                <button class="btn-gold" data-action="grinch-vote">🗳 Начать голосование</button>
                <button class="btn-ivory" data-action="grinch-pause">${g.paused ? '▶ Продолжить таймер' : '⏸ Пауза'}</button>
              </div>`
            : ''
        }
      </aside>
      <section class="ivory-card" style="overflow-y:auto;">
        <h2 class="section-heading" style="font-size:30px;">${rightHeader}</h2>
        ${rightBody}
      </section>
    </div>
  `;
}

function render() {
  document.body.classList.toggle('race-fullbleed', state?.screen === 'race');
  renderHeader();
  if (!state) return;
  if (state.screen === 'lobby') {
    renderLobby();
  } else if (state.screen === 'race') {
    renderRace();
  } else if (state.screen === 'grinch') {
    renderGrinch();
  }
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;

  const action = btn.dataset.action;
  if (action === 'toggle-sound') {
    sfx.muted = !sfx.muted;
    renderHeader();
    return;
  }
  if (action === 'open-rules') {
    showRulesModal = true;
    render();
    return;
  }
  if (action === 'close-rules') {
    showRulesModal = false;
    render();
    return;
  }
  if (action === 'focus-pawn') {
    lastAutoScrollKey = null;
    render();
    return;
  }
  if (action === 'to-lobby') {
    showRulesModal = false;
    send('return_to_lobby');
    return;
  }
  if (action === 'start-race') {
    showRulesModal = false;
    send('start_race', {
      boardLength: state.settings.boardLength,
      humorMode: state.settings.humorMode,
    });
    return;
  }
  if (action === 'start-grinch') {
    send('start_grinch', {
      grinchCount: state.settings.grinchCount,
      durationSec: state.settings.grinchDurationSec,
      showCategory: state.settings.grinchShowCategory,
      humorMode: state.settings.humorMode,
    });
    return;
  }
  if (action === 'host-roll') {
    send('roll_dice');
    return;
  }
  if (action === 'skip-turn') {
    send('skip_turn');
    return;
  }
  if (action === 'start-croc-timer') {
    send('start_crocodile_timer');
    return;
  }
  if (action === 'croc-yes') {
    send('resolve_crocodile', { guessed: true });
    return;
  }
  if (action === 'croc-no') {
    send('resolve_crocodile', { guessed: false });
    return;
  }
  if (action === 'croc-toggle-host') {
    send('toggle_host_crocodile_reveal');
    return;
  }
  if (action === 'fant-yes') {
    send('finalize_fant', { overrideApproved: true });
    return;
  }
  if (action === 'fant-no') {
    send('finalize_fant', { overrideApproved: false });
    return;
  }
  if (action === 'penalty-apply') {
    send('finalize_penalty', {});
    return;
  }
  if (action === 'blitz-finish') {
    send('finalize_blitz');
    return;
  }
  if (action === 'continue-result') {
    send('continue_result');
    return;
  }
  if (action === 'grinch-pause') {
    send('toggle_grinch_pause');
    return;
  }
  if (action === 'grinch-vote') {
    send('start_grinch_voting');
    return;
  }
  if (action === 'grinch-finish-vote') {
    send('finalize_grinch_voting');
    return;
  }
  if (action === 'grinch-tie-revote') {
    send('resolve_grinch_tie', { action: 'revote' });
    return;
  }
  if (action === 'grinch-tie-end') {
    send('resolve_grinch_tie', { action: 'grinch_win' });
    return;
  }
  if (action === 'grinch-lc-yes') {
    send('resolve_grinch_last_chance', { guessedWord: true });
    return;
  }
  if (action === 'grinch-lc-no') {
    send('resolve_grinch_last_chance', { guessedWord: false });
    return;
  }

  if (btn.dataset.removePlayer) {
    send('remove_player', { playerId: btn.dataset.removePlayer });
    return;
  }
  if (btn.dataset.setHumor) {
    send('update_settings', { humorMode: btn.dataset.setHumor });
    return;
  }
  if (btn.dataset.setLength) {
    send('update_settings', { boardLength: Number(btn.dataset.setLength) });
    return;
  }
  if (btn.dataset.setGrinchCount) {
    send('update_settings', { grinchCount: Number(btn.dataset.setGrinchCount) });
    return;
  }
  if (btn.dataset.setGrinchDur) {
    send('update_settings', { grinchDurationSec: Number(btn.dataset.setGrinchDur) });
    return;
  }
  if (btn.dataset.setGrinchCat) {
    send('update_settings', { grinchShowCategory: btn.dataset.setGrinchCat === 'true' });
    return;
  }
  if (btn.dataset.sabotageTarget) {
    send('resolve_sabotage_target', { targetId: btn.dataset.sabotageTarget });
    return;
  }
  if (btn.dataset.penaltyOverride) {
    send('finalize_penalty', { optionId: btn.dataset.penaltyOverride });
  }
});

document.addEventListener('submit', (e) => {
  if (e.target.id === 'localPlayerForm') {
    e.preventDefault();
    const input = document.getElementById('localNameInput');
    const name = input.value.trim();
    if (!name) return;
    send('add_local_player', { name });
    input.value = '';
  }
});

initSnow();
loadLanInfo();
connect();
