import { renderDieSvg } from './icons.js';

const DEFAULT_AVATARS = [
  { id: 'deer', name: 'Олень', bg: '#C49E57', img: '/assets/avatars/deer.jpg' },
  { id: 'snowman', name: 'Снеговик', bg: '#3B82C4', img: '/assets/avatars/snowman.jpg' },
  { id: 'owl', name: 'Сова', bg: '#2B5B4E', img: '/assets/avatars/owl.jpg' },
  { id: 'fox', name: 'Лиса', bg: '#D97B38', img: '/assets/avatars/fox.jpg' },
  { id: 'santa', name: 'Дед Мороз', bg: '#C81D25', img: '/assets/avatars/santa.jpg' },
  { id: 'cookie', name: 'Пряник', bg: '#9C6B43', img: '/assets/avatars/cookie.jpg' },
  { id: 'bear', name: 'Умка', bg: '#5D8AA8', img: '/assets/avatars/bear.jpg' },
  { id: 'penguin', name: 'Пингвин', bg: '#6B4C9A', img: '/assets/avatars/penguin.jpg' },
];

function renderAvatarImg(avatarObj, size = 28) {
  const src = avatarObj?.img || '/assets/avatars/deer.jpg';
  return `<span class="avatar-circle" style="width:${size}px;height:${size}px;background:${avatarObj?.bg || '#c49e57'}"><img src="${src}" alt="${avatarObj?.name || ''}" /></span>`;
}

let ws = null;
let connected = false;
let state = null;
let editingProfile = false;
let revealSecret = true;

const urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
let roomCode = urlRoom || localStorage.getItem('ny_last_room') || '';
let savedId = roomCode ? localStorage.getItem(`ny_player_id_${roomCode}`) || null : null;
let draftName = localStorage.getItem('ny_player_name') || '';
let draftAvatar = localStorage.getItem('ny_player_avatar') || 'deer';

const snowLayer = document.getElementById('snowLayer');
const playTopbar = document.getElementById('playTopbar');
const playContent = document.getElementById('playContent');
const playDock = document.getElementById('playDock');
const toastEl = document.getElementById('toast');

function initSnow() {
  for (let i = 0; i < 18; i++) {
    const el = document.createElement('div');
    el.className = 'snowflake';
    const size = 3 + Math.random() * 4;
    el.style.width = `${size}px`;
    el.style.height = `${size}px`;
    el.style.left = `${Math.random() * 100}%`;
    el.style.animationDuration = `${8 + Math.random() * 9}s`;
    el.style.animationDelay = `${-Math.random() * 10}s`;
    snowLayer.appendChild(el);
  }
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.add('hidden'), 3200);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function send(type, payload = {}) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);

  ws.addEventListener('open', () => {
    connected = true;
    if (roomCode && savedId && draftName) {
      send('join', { roomCode, playerId: savedId, name: draftName, avatar: draftAvatar });
    }
    render();
  });

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'error') {
      showToast(msg.message);
      return;
    }
    if (msg.type === 'joined') {
      savedId = msg.playerId;
      if (msg.roomCode) {
        roomCode = msg.roomCode;
        localStorage.setItem('ny_last_room', roomCode);
      }
      localStorage.setItem(`ny_player_id_${roomCode}`, savedId);
      editingProfile = false;
      return;
    }
    if (msg.type === 'state') {
      state = msg.state;
      render();
    }
  });

  ws.addEventListener('close', () => {
    connected = false;
    render();
    setTimeout(connect, 1500);
  });
}

function getPlayer(id) {
  return state?.players?.find((p) => p.id === id) || null;
}

function renderTopbar() {
  const me = state?.me;
  playTopbar.innerHTML = `
    <span class="ivory-pill">${connected ? 'В сети' : 'Переподключение...'}</span>
    ${
      me
        ? `<span class="ivory-pill">
            ${renderAvatarImg(me.avatarObj, 24)}
            <span>${escapeHtml(me.name)}</span>
          </span>`
        : ''
    }
  `;
}

function renderJoinForm() {
  const avatars = state?.avatars || DEFAULT_AVATARS;
  playContent.innerHTML = `
    <section class="ivory-card phone-card">
      <div>
        <h2>С Новым годом!</h2>
        <p style="margin-top:4px;">Введи своё имя и выбери новогоднего персонажа</p>
      </div>
      ${
        !urlRoom
          ? `<input class="ivory-input" id="joinRoomInput" type="text" maxlength="8" placeholder="Код комнаты (с экрана ноутбука)..." value="${escapeHtml(roomCode)}" style="text-transform:uppercase;" />`
          : `<span class="ivory-pill" style="align-self:center;">Комната: ${escapeHtml(roomCode)}</span>`
      }
      <input class="ivory-input" id="joinNameInput" type="text" maxlength="18" placeholder="Твоё имя..." value="${escapeHtml(draftName)}" />
      <div class="avatar-grid">
        ${avatars
          .map(
            (a) => `
          <button type="button" class="avatar-pick ${draftAvatar === a.id ? 'selected' : ''}" data-pick-avatar="${a.id}">
            <img src="${a.img || '/assets/avatars/deer.jpg'}" alt="${a.name}" />
            <span>${a.name}</span>
          </button>`
          )
          .join('')}
      </div>
    </section>
  `;
  playDock.innerHTML = `
    <button class="btn-gold" data-action="submit-join">Войти в праздник</button>
  `;
}

function renderLobbyWaiting() {
  const me = state.me;
  playContent.innerHTML = `
    <section class="ivory-card phone-card">
      <div style="display:flex;justify-content:center;">${renderAvatarImg(me.avatarObj, 84)}</div>
      <h2>Ты в игре, ${escapeHtml(me.name)}!</h2>
      <p>Смотри на большой экран ноутбука — скоро стартуем одну из новогодних игр. За столом уже <strong>${state.players.length}</strong> чел.</p>
    </section>
  `;
  playDock.innerHTML = `
    <button class="btn-ivory" style="width:100%;" data-action="edit-profile">Изменить имя или персонажа</button>
  `;
}

function renderRacePhone() {
  const me = state.me;
  const r = state.race;
  const myPos = r.positions[me.id] ?? 0;
  const hasShield = Boolean(r.shields[me.id]);
  const isMyTurn = r.currentPlayerId === me.id;
  const current = getPlayer(r.currentPlayerId);

  if (r.phase === 'finished') {
    const winner = getPlayer(r.winnerId);
    playContent.innerHTML = `
      <section class="ivory-card phone-card">
        <div style="font-size:54px;">🎆</div>
        <h2>${r.winnerId === me.id ? 'Ты победил(а)!' : `Победил(а) ${escapeHtml(winner?.name)}`}</h2>
        <p>Твоя финишная позиция: клетка ${myPos} из ${r.boardLength}. Ждём новую партию на большом экране!</p>
      </section>
    `;
    playDock.innerHTML = `<span class="ivory-pill">🥂 С Новым 2027 годом!</span>`;
    return;
  }

  if (r.phase === 'awaiting_roll') {
    playContent.innerHTML = `
      <section class="ivory-card phone-card">
        <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;">
          <span class="ivory-pill">Клетка ${myPos} / ${r.boardLength}</span>
          ${hasShield ? '<span class="ivory-pill">🛡️ Щит</span>' : ''}
        </div>
        <h2>${isMyTurn ? 'Твой ход!' : `Ходит ${escapeHtml(current?.name)}`}</h2>
        <p>${isMyTurn ? 'Жми кнопку внизу, чтобы бросить золотой кубик!' : `Следи за полем на ноутбуке. Сейчас ходит ${current?.avatarObj.emoji || ''} ${escapeHtml(current?.name)}.`}</p>
      </section>
    `;
    playDock.innerHTML = isMyTurn
      ? `<button class="btn-gold" style="display:flex;align-items:center;justify-content:center;gap:10px;" data-action="roll-dice">${renderDieSvg(5, 28)} Бросить кубик!</button>`
      : `<span class="ivory-pill">Ждём бросок: ${escapeHtml(current?.name)}</span>`;
    return;
  }

  const ev = r.activeEvent;

  if (r.phase === 'crocodile') {
    if (isMyTurn) {
      playContent.innerHTML = `
        <section class="ivory-card phone-card">
          <div class="event-badge" style="align-self:center;">🎭 Твой Крокодил • ${ev.timerSec}с</div>
          <h2>${ev.timerRunning ? 'Покажи без слов!' : 'Прочитай слово!'}</h2>
          <div class="secret-box" data-action="toggle-secret">
            <div style="font-size:12px;font-weight:700;color:var(--ink-muted);">${revealSecret ? 'НАЖМИ, ЧТОБЫ СКРЫТЬ' : 'НАЖМИ, ЧТОБЫ ПОКАЗАТЬ'}</div>
            <div class="secret-word">${revealSecret ? escapeHtml(ev.secretWord) : '🙈 Слово скрыто'}</div>
          </div>
          <p>${ev.timerRunning ? 'Не произноси ни звука — показывай жестами!' : 'Когда будешь готов(а) показывать — жми «Поехали» внизу!'}</p>
        </section>
      `;
      playDock.innerHTML = ev.timerRunning
        ? `<span class="ivory-pill">⏱ Осталось ${ev.timerSec} сек</span>`
        : `<button class="btn-gold" data-action="start-croc-timer">▶ Поехали! Запустить 45с</button>`;
    } else {
      playContent.innerHTML = `
        <section class="ivory-card phone-card">
          <div class="event-badge" style="align-self:center;">🎭 Крокодил • ${ev.timerSec}с</div>
          <h2>Угадывай!</h2>
          <p>Сейчас <strong>${current?.avatarObj.emoji || ''} ${escapeHtml(current?.name)}</strong> ${ev.timerRunning ? 'показывает тайное слово жестами!' : 'читает своё слово и готовится показывать...'}</p>
        </section>
      `;
      playDock.innerHTML = `<span class="ivory-pill">${ev.timerRunning ? `⏱ Осталось ${ev.timerSec} сек` : '⏳ Готовится показывать...'}</span>`;
    }
    return;
  }

  if (r.phase === 'fant') {
    if (isMyTurn) {
      playContent.innerHTML = `
        <section class="ivory-card phone-card">
          <div class="event-badge" style="align-self:center;">🎲 Твой Фант</div>
          <h2>Выполняй задание!</h2>
          <p style="color:var(--ink);font-weight:700;font-size:17px;">${escapeHtml(ev.text)}</p>
          <p>Остальные голосуют на своих телефонах: ✅ ${ev.yesCount} / ❌ ${ev.noCount}</p>
        </section>
      `;
      playDock.innerHTML = `<span class="ivory-pill">🎲 Покажи класс!</span>`;
    } else {
      const myVote = ev.myVote;
      playContent.innerHTML = `
        <section class="ivory-card phone-card">
          <div class="event-badge" style="align-self:center;">🎲 Оцени Фант</div>
          <h2>${escapeHtml(current?.name)} выполняет:</h2>
          <p style="color:var(--ink);font-weight:700;font-size:16px;">${escapeHtml(ev.text)}</p>
          ${myVote !== undefined ? `<span class="ivory-pill" style="align-self:center;">Твой голос учтён!</span>` : ''}
        </section>
      `;
      playDock.innerHTML = `
        <button class="btn-gold" style="flex:1;" data-fant-vote="true">✅ Засчитано</button>
        <button class="btn-crimson" style="flex:1;" data-fant-vote="false">❌ Халтура</button>
      `;
    }
    return;
  }

  if (r.phase === 'penalty_vote') {
    const guilty = getPlayer(ev.actorId);
    if (isMyTurn) {
      playContent.innerHTML = `
        <section class="ivory-card phone-card">
          <div class="event-badge" style="align-self:center;">😅 Косяк!</div>
          <h2>Судьба в руках друзей!</h2>
          <p>${escapeHtml(ev.reason)}. Остальные прямо сейчас голосуют на телефонах, какое наказание тебе выдать...</p>
        </section>
      `;
      playDock.innerHTML = `<span class="ivory-pill">🤞 Надеемся на милость...</span>`;
    } else {
      const optsHtml = ev.options
        .map((o) => {
          const sel = ev.myVote === o.id;
          return `<button class="choice-btn ${sel ? 'selected' : ''}" data-penalty-vote="${o.id}">
            <span>${o.icon} ${escapeHtml(o.label)}</span>
            <span>${sel ? '✅' : ''}</span>
          </button>`;
        })
        .join('');
      playContent.innerHTML = `
        <section class="ivory-card phone-card">
          <div class="event-badge" style="align-self:center;">😈 Выбери наказание</div>
          <h2>Как накажем ${escapeHtml(guilty?.name)}?</h2>
          <p>${escapeHtml(ev.reason)}! Решайте всей компанией:</p>
          <div class="choice-list">${optsHtml}</div>
        </section>
      `;
      playDock.innerHTML = `<span class="ivory-pill">${ev.myVote ? '✅ Приговор отправлен!' : 'Выбери вариант'}</span>`;
    }
    return;
  }

  if (r.phase === 'sabotage_target') {
    if (isMyTurn) {
      const targets = r.playerOrder
        .filter((id) => id !== me.id)
        .map((id) => {
          const p = getPlayer(id);
          return `<button class="choice-btn" data-sabotage-target="${id}">
            <span>${p?.avatarObj.emoji || ''} ${escapeHtml(p?.name)}</span>
            <span style="font-size:12px;opacity:0.75;">кл. ${r.positions[id]}${r.shields[id] ? ' 🛡️' : ''}</span>
          </button>`;
        })
        .join('');
      playContent.innerHTML = `
        <section class="ivory-card phone-card">
          <div class="event-badge" style="align-self:center;">🃏 Подстава</div>
          <h2>${ev.card.icon} ${escapeHtml(ev.card.title)}</h2>
          <p>${escapeHtml(ev.card.description)}</p>
          <div class="choice-list">${targets}</div>
        </section>
      `;
      playDock.innerHTML = `<span class="ivory-pill">Выбери игрока из списка</span>`;
    } else {
      playContent.innerHTML = `
        <section class="ivory-card phone-card">
          <div class="event-badge" style="align-self:center;">🃏 Подстава!</div>
          <h2>${ev.card.icon} ${escapeHtml(ev.card.title)}</h2>
          <p>${escapeHtml(current?.name)} прямо сейчас выбирает цель...</p>
        </section>
      `;
      playDock.innerHTML = `<span class="ivory-pill">👀 Смотри на большой экран</span>`;
    }
    return;
  }

  if (r.phase === 'blitz') {
    const list = r.playerOrder
      .map((id) => {
        const p = getPlayer(id);
        const sel = ev.myVote === id;
        return `<button class="choice-btn ${sel ? 'selected' : ''}" data-blitz-vote="${id}">
          <span>${p?.avatarObj.emoji || ''} ${escapeHtml(p?.name)}</span>
          <span>${sel ? '✅' : ''}</span>
        </button>`;
      })
      .join('');
    playContent.innerHTML = `
      <section class="ivory-card phone-card">
        <div class="event-badge" style="align-self:center;">⚡ Блиц • ${ev.timerSec}с</div>
        <h2>${escapeHtml(ev.question)}</h2>
        <div class="choice-list">${list}</div>
      </section>
    `;
    playDock.innerHTML = `<span class="ivory-pill">${ev.myVote ? '✅ Голос принят!' : 'Выбери одного игрока'}</span>`;
    return;
  }

  // notice or blitz_result
  playContent.innerHTML = `
    <section class="ivory-card phone-card">
      <h2>Смотри на большой экран!</h2>
      <p>${escapeHtml(r.lastLog)}</p>
    </section>
  `;
  playDock.innerHTML = `<span class="ivory-pill">Клетка ${myPos} / ${r.boardLength}</span>`;
}

function renderGrinchPhone() {
  const me = state.me;
  const g = state.grinch;

  if (!g.isParticipant) {
    playContent.innerHTML = `
      <section class="ivory-card phone-card">
        <h2>Раунд уже идёт</h2>
        <p>Ты присоединился(лась) после начала раунда — в следующем раунде обязательно получишь роль!</p>
      </section>
    `;
    playDock.innerHTML = `<span class="ivory-pill">👀 Наблюдатель</span>`;
    return;
  }

  const isGrinch = g.role === 'grinch';

  if (g.phase === 'discussion') {
    playContent.innerHTML = `
      <section class="ivory-card phone-card">
        <div class="event-badge" style="align-self:center;">Твоя тайная роль</div>
        <div class="secret-box ${revealSecret && isGrinch ? 'grinch-box' : ''}" data-action="toggle-secret">
          <div style="font-size:11.5px;font-weight:800;letter-spacing:0.04em;opacity:0.85;">${revealSecret ? 'НАЖМИ, ЧТОБЫ СКРЫТЬ ОТ СОСЕДЕЙ' : 'НАЖМИ, ЧТОБЫ ПОДСМОТРЕТЬ РОЛЬ'}</div>
          ${
            !revealSecret
              ? `<div class="secret-word" style="padding:18px 0;">Карточка скрыта</div>`
              : isGrinch
                ? `<img class="grinch-role-photo" src="/assets/grinch_card.jpg" alt="Ты — Гринч!" />
                   <div class="secret-word" style="color:var(--wood-dark);">Ты — Гринч!</div>
                   <p style="color:var(--ink-muted);margin-top:6px;font-size:14px;">Ты не знаешь слово. Задавай хитрые вопросы и не выдай себя!</p>
                   ${g.category ? `<div class="ivory-pill" style="margin-top:10px;">Категория: ${escapeHtml(g.category)}</div>` : ''}`
                : `<div class="ivory-pill" style="margin-top:10px;font-size:11px;">Ты — Гость • ${escapeHtml(g.category)}</div>
                   <div class="secret-word" style="margin-top:12px;">${escapeHtml(g.secretWord)}</div>`
          }
        </div>
        <p>Задавайте вопросы вживую и слушайте, кто путается в ответах!</p>
      </section>
    `;
    playDock.innerHTML = `<button class="btn-gold" style="width:100%;" data-action="toggle-secret">${revealSecret ? 'Скрыть экран' : 'Показать роль'}</button>`;
    return;
  }

  if (g.phase === 'voting') {
    const suspects = g.participantIds
      .filter((id) => id !== me.id)
      .map((id) => {
        const p = getPlayer(id);
        const sel = g.myVote === id;
        return `<button class="choice-btn ${sel ? 'selected' : ''}" data-grinch-vote="${id}">
          <span style="display:flex;align-items:center;gap:10px;">${renderAvatarImg(p?.avatarObj, 34)} ${escapeHtml(p?.name)}</span>
          <span style="font-size:12px;font-weight:800;">${sel ? 'Выбран' : 'Выбрать'}</span>
        </button>`;
      })
      .join('');
    playContent.innerHTML = `
      <section class="ivory-card phone-card">
        <div class="event-badge" style="align-self:center;">Тайное голосование</div>
        <h2>Кто Гринч?</h2>
        <div class="choice-list">${suspects}</div>
      </section>
    `;
    playDock.innerHTML = `<span class="ivory-pill">${g.myVote ? 'Голос отправлен!' : 'Выбери подозреваемого'}</span>`;
    return;
  }

  if (g.phase === 'last_chance') {
    const isMeEliminated = g.eliminatedId === me.id;
    playContent.innerHTML = `
      <section class="ivory-card phone-card">
        <div class="event-badge" style="align-self:center;">Последний шанс</div>
        <img class="grinch-role-photo" src="/assets/grinch_steal.jpg" alt="Последний шанс" />
        <h2>${isMeEliminated ? 'Тебя раскрыли! Угадай слово!' : 'Гринч пойман!'}</h2>
        <p>${isMeEliminated ? 'Назови вслух загаданное слово — если угадаешь, победа твоя!' : 'У Гринча есть 20 секунд, чтобы попытаться угадать слово вслух!'}</p>
      </section>
    `;
    playDock.innerHTML = `<span class="ivory-pill">Осталось ${g.lastChanceTimerSec} сек</span>`;
    return;
  }

  if (g.phase === 'finished') {
    const guestsWon = g.winner === 'guests';
    playContent.innerHTML = `
      <section class="ivory-card phone-card">
        <img class="grinch-role-photo" src="${guestsWon ? '/assets/grinch_town.jpg' : '/assets/grinch_steal.jpg'}" alt="Итог раунда" />
        <h2>${guestsWon ? 'Победа Гостей!' : 'Победа Гринча!'}</h2>
        <p>Загаданное слово: <strong>${escapeHtml(g.secretWord)}</strong></p>
      </section>
    `;
    playDock.innerHTML = `<span class="ivory-pill">Ждём новый раунд на ноутбуке</span>`;
    return;
  }

  playContent.innerHTML = `
    <section class="ivory-card phone-card">
      <h2>Ничья!</h2>
      <p>Смотрите на большой экран — сейчас решится, будет ли переголосование.</p>
    </section>
  `;
  playDock.innerHTML = `<span class="ivory-pill">👀 На большой экран</span>`;
}

function render() {
  renderTopbar();
  if (!state || !state.me || editingProfile) {
    renderJoinForm();
    return;
  }
  if (state.screen === 'lobby') {
    renderLobbyWaiting();
  } else if (state.screen === 'race') {
    renderRacePhone();
  } else if (state.screen === 'grinch') {
    renderGrinchPhone();
  }
}

document.addEventListener('input', (e) => {
  if (e.target.id === 'joinNameInput') {
    draftName = e.target.value;
  }
  if (e.target.id === 'joinRoomInput') {
    roomCode = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  }
});

document.addEventListener('click', (e) => {
  const btn = e.target.closest('button, [data-action]');
  if (!btn) return;

  if (btn.dataset.pickAvatar) {
    draftAvatar = btn.dataset.pickAvatar;
    render();
    return;
  }

  const action = btn.dataset.action;
  if (action === 'submit-join') {
    const name = draftName.trim();
    if (!roomCode) {
      showToast('Введи код комнаты с экрана ноутбука!');
      return;
    }
    if (!name) {
      showToast('Напиши своё имя!');
      return;
    }
    savedId = localStorage.getItem(`ny_player_id_${roomCode}`) || null;
    localStorage.setItem('ny_last_room', roomCode);
    localStorage.setItem('ny_player_name', name);
    localStorage.setItem('ny_player_avatar', draftAvatar);
    send('join', { roomCode, playerId: savedId, name, avatar: draftAvatar });
    return;
  }
  if (action === 'edit-profile') {
    editingProfile = true;
    draftName = state.me.name;
    draftAvatar = state.me.avatar;
    render();
    return;
  }
  if (action === 'roll-dice') {
    send('roll_dice');
    return;
  }
  if (action === 'start-croc-timer') {
    send('start_crocodile_timer');
    return;
  }
  if (action === 'toggle-secret') {
    revealSecret = !revealSecret;
    render();
    return;
  }

  if (btn.dataset.fantVote) {
    send('cast_fant_vote', { approved: btn.dataset.fantVote === 'true' });
    return;
  }
  if (btn.dataset.penaltyVote) {
    send('cast_penalty_vote', { optionId: btn.dataset.penaltyVote });
    return;
  }
  if (btn.dataset.sabotageTarget) {
    send('resolve_sabotage_target', { targetId: btn.dataset.sabotageTarget });
    return;
  }
  if (btn.dataset.blitzVote) {
    send('cast_blitz_vote', { targetId: btn.dataset.blitzVote });
    return;
  }
  if (btn.dataset.grinchVote) {
    send('cast_grinch_vote', { suspectId: btn.dataset.grinchVote });
  }
});

initSnow();
connect();
