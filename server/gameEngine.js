import crypto from 'node:crypto';
import { generateBoard, VALID_BOARD_LENGTHS } from './board.js';
import {
  AVATARS,
  CROCODILE_DECKS,
  FANT_DECKS,
  SABOTAGE_CARDS,
  BLITZ_QUESTIONS,
  GRINCH_WORDS,
  createDeckDrawer,
} from './decks.js';

function randomId() {
  return crypto.randomBytes(6).toString('hex');
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const PENALTY_OPTIONS = [
  { id: 'back2', icon: '⬅️', label: '-2 клетки назад', desc: 'Откатиться на 2 клетки назад' },
  { id: 'skip', icon: '❄️', label: 'Пропуск хода', desc: 'Заморозка — пропустить следующий ход' },
  { id: 'toast_back1', icon: '🥂', label: 'Штрафной тост и -1', desc: 'Произнести весёлый тост + шаг назад' },
  { id: 'back3', icon: '☃️', label: '-3 клетки назад!', desc: 'Суровый откат на 3 клетки' },
];

export class GameEngine {
  constructor() {
    this.screen = 'lobby'; // 'lobby' | 'race' | 'grinch'
    this.players = []; // { id, name, avatar, connected, isLocal }
    this.settings = {
      boardLength: 60,
      humorMode: 'light', // 'light' | 'adult'
      grinchCount: 1,
      grinchDurationSec: 240,
      grinchShowCategory: true,
    };

    // Shuffled deck drawers (rebuilt per humor mode or lazily)
    this.drawers = {
      crocodile: {
        light: createDeckDrawer(CROCODILE_DECKS.light),
        adult: createDeckDrawer(CROCODILE_DECKS.adult),
      },
      fant: {
        light: createDeckDrawer(FANT_DECKS.light),
        adult: createDeckDrawer(FANT_DECKS.adult),
      },
      sabotage: createDeckDrawer(SABOTAGE_CARDS),
      blitz: createDeckDrawer(BLITZ_QUESTIONS),
      grinch: {
        light: createDeckDrawer(GRINCH_WORDS.light),
        adult: createDeckDrawer(GRINCH_WORDS.adult),
      },
    };

    this.race = null;
    this.grinch = null;
    this.lastSfx = null; // { id, type }
  }

  _emitSfx(type) {
    this.lastSfx = { id: randomId(), type };
  }

  _getAvatarObj(avatarId) {
    return AVATARS.find((a) => a.id === avatarId) || AVATARS[0];
  }

  // ==================== LOBBY ====================

  joinPlayer({ playerId, name, avatar }) {
    const cleanName = String(name || '').trim().slice(0, 18) || 'Гость';
    const validAvatar = this._getAvatarObj(avatar).id;

    if (playerId) {
      const existing = this.players.find((p) => p.id === playerId);
      if (existing) {
        existing.name = cleanName;
        existing.avatar = validAvatar;
        existing.connected = true;
        existing.isLocal = false;
        return existing;
      }
    }

    const player = {
      id: playerId || randomId(),
      name: cleanName,
      avatar: validAvatar,
      connected: true,
      isLocal: false,
    };
    this.players.push(player);
    this._emitSfx('join');
    return player;
  }

  addLocalPlayer({ name, avatar }) {
    const usedAvatars = new Set(this.players.map((p) => p.avatar));
    const fallbackAvatar = AVATARS.find((a) => !usedAvatars.has(a.id))?.id || AVATARS[0].id;
    const cleanName = String(name || '').trim().slice(0, 18) || `Игрок ${this.players.length + 1}`;
    const validAvatar = avatar ? this._getAvatarObj(avatar).id : fallbackAvatar;

    const player = {
      id: `local_${randomId()}`,
      name: cleanName,
      avatar: validAvatar,
      connected: true,
      isLocal: true,
    };
    this.players.push(player);
    this._emitSfx('join');
    return player;
  }

  removePlayer(playerId) {
    this.players = this.players.filter((p) => p.id !== playerId);
    if (this.race) {
      this.race.playerOrder = this.race.playerOrder.filter((id) => id !== playerId);
      if (this.race.playerOrder.length < 2) {
        this.returnToLobby();
      } else if (this.race.currentPlayerId === playerId) {
        this._advanceRaceTurn();
      }
    }
  }

  setPlayerConnected(playerId, connected) {
    const p = this.players.find((pl) => pl.id === playerId);
    if (p && !p.isLocal) {
      p.connected = Boolean(connected);
    }
  }

  updateSettings(partial = {}) {
    if (partial.boardLength !== undefined && VALID_BOARD_LENGTHS.includes(Number(partial.boardLength))) {
      this.settings.boardLength = Number(partial.boardLength);
    }
    if (partial.humorMode === 'light' || partial.humorMode === 'adult') {
      this.settings.humorMode = partial.humorMode;
    }
    if (partial.grinchCount === 1 || partial.grinchCount === 2) {
      this.settings.grinchCount = partial.grinchCount;
    }
    if ([180, 240, 300].includes(Number(partial.grinchDurationSec))) {
      this.settings.grinchDurationSec = Number(partial.grinchDurationSec);
    }
    if (partial.grinchShowCategory !== undefined) {
      this.settings.grinchShowCategory = Boolean(partial.grinchShowCategory);
    }
  }

  returnToLobby() {
    this.screen = 'lobby';
    this.race = null;
    this.grinch = null;
  }

  // ==================== GAME 1: RACE ====================

  startRace({ boardLength, humorMode } = {}) {
    if (this.players.length < 2) {
      throw new Error('Для старта «Новогодней гонки до курантов» нужно минимум 2 игрока.');
    }
    const len = VALID_BOARD_LENGTHS.includes(Number(boardLength))
      ? Number(boardLength)
      : this.settings.boardLength;
    const mode = humorMode === 'adult' || humorMode === 'light' ? humorMode : this.settings.humorMode;
    this.settings.boardLength = len;
    this.settings.humorMode = mode;

    const board = generateBoard(len);
    const playerOrder = this.players.map((p) => p.id);
    const positions = {};
    const shields = {};
    const frozen = {};
    for (const id of playerOrder) {
      positions[id] = 0;
      shields[id] = false;
      frozen[id] = false;
    }

    this.screen = 'race';
    this.grinch = null;
    this.race = {
      board,
      boardLength: len,
      humorMode: mode,
      playerOrder,
      turnIndex: 0,
      roundNumber: 1,
      currentPlayerId: playerOrder[0],
      positions,
      shields,
      frozen,
      phase: 'awaiting_roll', // awaiting_roll | crocodile | fant | penalty_vote | sabotage_target | blitz | blitz_result | notice | finished
      lastDice: null,
      lastMove: null,
      lastLog: 'Новогодняя гонка началась! Бросайте кубик.',
      activeEvent: null,
      winnerId: null,
    };
    this._emitSfx('start');
  }

  rollDice(actorId, isHostOverride = false, forcedRoll = null) {
    if (!this.race || this.race.phase !== 'awaiting_roll') {
      throw new Error('Сейчас нельзя бросить кубик.');
    }
    const currentId = this.race.currentPlayerId;
    if (!isHostOverride && actorId !== currentId) {
      throw new Error('Сейчас ход другого игрока.');
    }

    const roll =
      forcedRoll !== null ? clamp(Number(forcedRoll), 1, 6) : Math.floor(Math.random() * 6) + 1;
    this.race.lastDice = roll;
    this._emitSfx('dice');

    const prevPos = this.race.positions[currentId];
    const nextPos = clamp(prevPos + roll, 0, this.race.boardLength);
    this.race.positions[currentId] = nextPos;
    this.race.lastMove = {
      moveId: randomId(),
      playerId: currentId,
      from: prevPos,
      to: nextPos,
      roll,
    };

    if (nextPos >= this.race.boardLength) {
      this._finishRace(currentId);
      return;
    }

    const tile = this.race.board[nextPos];
    const player = this.players.find((p) => p.id === currentId);
    const name = player ? player.name : 'Игрок';

    if (tile.type === 'crocodile') {
      const secretWord = this.drawers.crocodile[this.race.humorMode]();
      this.race.phase = 'crocodile';
      this.race.lastLog = `${name}: выпало ${roll} — Крокодил!`;
      this.race.activeEvent = {
        type: 'crocodile',
        actorId: currentId,
        secretWord,
        timerSec: 45,
        timerRunning: false,
        revealedOnHost: false,
      };
    } else if (tile.type === 'fant') {
      const text = this.drawers.fant[this.race.humorMode]();
      this.race.phase = 'fant';
      this.race.lastLog = `${name}: выпало ${roll} — Фант!`;
      this.race.activeEvent = {
        type: 'fant',
        actorId: currentId,
        text,
        votes: {}, // voterId -> boolean
      };
    } else if (tile.type === 'sabotage') {
      const card = this.drawers.sabotage();
      this.race.lastLog = `${name}: выпало ${roll} — Подстава «${card.title}»!`;
      this._startSabotage(card);
    } else if (tile.type === 'blitz') {
      const question = this.drawers.blitz();
      this.race.phase = 'blitz';
      this.race.lastLog = `${name}: выпало ${roll} — Блиц для всей компании!`;
      this.race.activeEvent = {
        type: 'blitz',
        question,
        timerSec: 30,
        votes: {}, // voterId -> targetId
      };
    } else if (tile.type === 'bonus') {
      this._triggerBonus(currentId, name, roll);
    } else if (tile.type === 'rest') {
      this.race.lastLog = `${name}: выпало ${roll} — 🥂 Уютный тост! Переводим дух и ходим дальше.`;
      this.race.phase = 'notice';
      this.race.activeEvent = {
        type: 'notice',
        icon: '🥂',
        title: 'Снежная поляна — Тост!',
        text: `${name}, подними бокал и скажи короткое пожелание на 2027 год (или просто переведи дух!).`,
        extraRoll: false,
      };
    } else {
      this._advanceRaceTurn();
    }
  }

  _triggerBonus(currentId, name, roll) {
    const bonuses = [
      { id: 'plus2', title: 'Мешок подарков!', text: '+2 клетки вперёд!', icon: '🎁' },
      { id: 'shield', title: 'Щит Деда Мороза!', text: 'Ты защищён от следующей подставы!', icon: '🛡️' },
      { id: 'extra', title: 'Новогоднее чудо!', text: 'Дополнительный бросок кубика!', icon: '✨' },
    ];
    const picked = bonuses[Math.floor(Math.random() * bonuses.length)];
    this._emitSfx('bonus');

    if (picked.id === 'plus2') {
      this.race.positions[currentId] = clamp(
        this.race.positions[currentId] + 2,
        0,
        this.race.boardLength
      );
      if (this.race.positions[currentId] >= this.race.boardLength) {
        this._finishRace(currentId);
        return;
      }
      this.race.lastLog = `${name}: выпало ${roll} и подарок — +2 клетки!`;
      this.race.phase = 'notice';
      this.race.activeEvent = {
        type: 'notice',
        icon: picked.icon,
        title: picked.title,
        text: `${name}: ${picked.text}`,
        extraRoll: false,
      };
    } else if (picked.id === 'shield') {
      this.race.shields[currentId] = true;
      this.race.lastLog = `${name}: выпало ${roll} и Щит Деда Мороза! 🛡️`;
      this.race.phase = 'notice';
      this.race.activeEvent = {
        type: 'notice',
        icon: picked.icon,
        title: picked.title,
        text: `${name}: ${picked.text}`,
        extraRoll: false,
      };
    } else {
      this.race.lastLog = `${name}: выпало ${roll} и дополнительный бросок! ✨`;
      this.race.phase = 'notice';
      this.race.activeEvent = {
        type: 'notice',
        icon: picked.icon,
        title: picked.title,
        text: `${name}: ${picked.text}`,
        extraRoll: true,
      };
    }
  }

  _startSabotage(card) {
    const actorId = this.race.currentPlayerId;
    if (card.needsTarget) {
      this.race.phase = 'sabotage_target';
      this.race.activeEvent = {
        type: 'sabotage_target',
        actorId,
        card,
      };
      return;
    }
    this._applySabotage(card, null);
  }

  resolveSabotageTarget(targetId) {
    if (!this.race || this.race.phase !== 'sabotage_target') {
      throw new Error('Сейчас не требуется выбор цели.');
    }
    const actorId = this.race.currentPlayerId;
    if (targetId === actorId || !this.race.playerOrder.includes(targetId)) {
      throw new Error('Нужно выбрать другого игрока.');
    }
    const card = this.race.activeEvent.card;
    this._applySabotage(card, targetId);
  }

  _applyNegativeMove(playerId, delta) {
    if (this.race.shields[playerId]) {
      this.race.shields[playerId] = false;
      return { blocked: true };
    }
    this.race.positions[playerId] = clamp(
      this.race.positions[playerId] - delta,
      0,
      this.race.boardLength
    );
    return { blocked: false };
  }

  _applySabotage(card, targetId) {
    const actorId = this.race.currentPlayerId;
    const actorName = this.players.find((p) => p.id === actorId)?.name || 'Игрок';
    const targetName = targetId ? this.players.find((p) => p.id === targetId)?.name || 'Игрок' : '';
    let summary = card.description;
    let extraRoll = false;

    switch (card.id) {
      case 'swap': {
        const tmp = this.race.positions[actorId];
        this.race.positions[actorId] = this.race.positions[targetId];
        this.race.positions[targetId] = tmp;
        summary = `${actorName} и ${targetName} поменялись местами на поле!`;
        break;
      }
      case 'snowball': {
        const res = this._applyNegativeMove(targetId, 2);
        summary = res.blocked
          ? `${targetName} отразил Снежный ком Щитом Деда Мороза! 🛡️`
          : `${targetName} получил снежком и откатился на 2 клетки назад!`;
        break;
      }
      case 'blizzard': {
        const res = this._applyNegativeMove(targetId, 3);
        summary = res.blocked
          ? `${targetName} пережил Метель благодаря Щиту! 🛡️`
          : `${targetName} унесло метелью на 3 клетки назад!`;
        break;
      }
      case 'olivier_jam': {
        const blockedNames = [];
        for (const id of this.race.playerOrder) {
          if (id === actorId) continue;
          const res = this._applyNegativeMove(id, 1);
          if (res.blocked) {
            blockedNames.push(this.players.find((p) => p.id === id)?.name);
          }
        }
        summary =
          blockedNames.length > 0
            ? `Все кроме ${actorName} откатились на 1 клетку (Щит спас: ${blockedNames.join(', ')})!`
            : `Все кроме ${actorName} застряли в Оливье-заторе (-1 клетка)!`;
        break;
      }
      case 'cool_leader': {
        const maxPos = Math.max(...this.race.playerOrder.map((id) => this.race.positions[id]));
        const leaders = this.race.playerOrder.filter((id) => this.race.positions[id] === maxPos);
        if (leaders.includes(actorId)) {
          this.race.positions[actorId] = clamp(
            this.race.positions[actorId] + 1,
            0,
            this.race.boardLength
          );
          summary = `${actorName} сам на 1-м месте и получает +1 клетку!`;
        } else {
          const leaderId = leaders[0];
          const leaderName = this.players.find((p) => p.id === leaderId)?.name || 'Лидер';
          const res = this._applyNegativeMove(leaderId, 2);
          summary = res.blocked
            ? `Лидер ${leaderName} закрылся Щитом от отката! 🛡️`
            : `Лидер ${leaderName} откатывается на 2 клетки назад!`;
        }
        break;
      }
      case 'express': {
        this.race.positions[actorId] = clamp(
          this.race.positions[actorId] + 2,
          0,
          this.race.boardLength
        );
        summary = `${actorName} мчится на Новогоднем экспрессе: +2 клетки!`;
        break;
      }
      case 'tangerine_boost': {
        this.race.positions[actorId] = clamp(
          this.race.positions[actorId] + 3,
          0,
          this.race.boardLength
        );
        summary = `${actorName} получил мандариновый заряд: +3 клетки!`;
        break;
      }
      case 'shield': {
        this.race.shields[actorId] = true;
        summary = `${actorName} активировал Щит Деда Мороза! 🛡️`;
        break;
      }
      case 'secret_santa': {
        this.race.positions[targetId] = clamp(
          this.race.positions[targetId] + 2,
          0,
          this.race.boardLength
        );
        this.race.positions[actorId] = clamp(
          this.race.positions[actorId] + 1,
          0,
          this.race.boardLength
        );
        summary = `${actorName} подарил +2 клетки игроку ${targetName} и получил +1 себе!`;
        break;
      }
      case 'extra_roll': {
        extraRoll = true;
        summary = `${actorName} поднимает второй бокал и бросает кубик ещё раз!`;
        break;
      }
      case 'catch_up': {
        const maxPos = Math.max(...this.race.playerOrder.map((id) => this.race.positions[id]));
        if (this.race.positions[actorId] < maxPos) {
          this.race.positions[actorId] = clamp(
            this.race.positions[actorId] + 3,
            0,
            this.race.boardLength
          );
          summary = `${actorName} догоняет праздник: +3 клетки вперёд!`;
        } else {
          this.race.shields[actorId] = true;
          summary = `${actorName} уже лидирует и получает Щит Деда Мороза! 🛡️`;
        }
        break;
      }
      case 'steal_step': {
        const res = this._applyNegativeMove(targetId, 1);
        this.race.positions[actorId] = clamp(
          this.race.positions[actorId] + 1,
          0,
          this.race.boardLength
        );
        summary = res.blocked
          ? `${targetName} спасся Щитом, но ${actorName} всё равно получил +1 клетку!`
          : `${actorName} увёл подарок у ${targetName}: -1 ему, +1 себе!`;
        break;
      }
      case 'everyone_forward': {
        for (const id of this.race.playerOrder) {
          const step = id === actorId ? 2 : 1;
          this.race.positions[id] = clamp(this.race.positions[id] + step, 0, this.race.boardLength);
        }
        summary = `Все делают +1 шаг вперёд, а ${actorName} — сразу +2!`;
        break;
      }
      case 'slippery_ice': {
        this.race.positions[actorId] = clamp(
          this.race.positions[actorId] - 1,
          0,
          this.race.boardLength
        );
        this.race.shields[actorId] = true;
        summary = `${actorName} поскользнулся на -1 клетку, но подобрал Щит! 🛡️`;
        break;
      }
      default:
        break;
    }

    // Check if anyone reached finish
    const finisher = this.race.playerOrder.find(
      (id) => this.race.positions[id] >= this.race.boardLength
    );
    if (finisher) {
      this._finishRace(finisher);
      return;
    }

    this._emitSfx('sabotage');
    this.race.lastLog = summary;
    if (card.needsTarget) {
      // Target-based sabotage completes directly to next turn for snappy UX
      this.race.activeEvent = null;
      if (extraRoll) {
        this.race.phase = 'awaiting_roll';
      } else {
        this._advanceRaceTurn();
      }
    } else {
      this.race.phase = 'notice';
      this.race.activeEvent = {
        type: 'notice',
        icon: card.icon,
        title: card.title,
        text: summary,
        extraRoll,
      };
    }
  }

  toggleHostCrocodileReveal() {
    if (this.race && this.race.phase === 'crocodile' && this.race.activeEvent) {
      this.race.activeEvent.revealedOnHost = !this.race.activeEvent.revealedOnHost;
    }
  }

  startCrocodileTimer() {
    if (this.race && this.race.phase === 'crocodile' && this.race.activeEvent) {
      this.race.activeEvent.timerRunning = true;
    }
  }

  resolveCrocodile(guessed) {
    if (!this.race || this.race.phase !== 'crocodile') {
      throw new Error('Сейчас не активен Крокодил.');
    }
    const actorId = this.race.currentPlayerId;
    const actorName = this.players.find((p) => p.id === actorId)?.name || 'Игрок';

    if (guessed) {
      this.race.positions[actorId] = clamp(
        this.race.positions[actorId] + 1,
        0,
        this.race.boardLength
      );
      this.race.lastLog = `Угадали! ${actorName} получает +1 шаг вперёд!`;
      this._emitSfx('bonus');
      if (this.race.positions[actorId] >= this.race.boardLength) {
        this._finishRace(actorId);
        return;
      }
      this.race.activeEvent = null;
      this._advanceRaceTurn();
    } else {
      this._startPenaltyVote(actorId, 'Крокодил не угадан');
    }
  }

  castFantVote(voterId, approved) {
    if (!this.race || this.race.phase !== 'fant') {
      throw new Error('Сейчас не идёт голосование за Фант.');
    }
    if (voterId === this.race.currentPlayerId) {
      throw new Error('Игрок не может голосовать за собственный фант.');
    }
    if (!this.race.playerOrder.includes(voterId)) {
      throw new Error('Неизвестный игрок.');
    }

    this.race.activeEvent.votes[voterId] = Boolean(approved);

    // Auto-finalize when all eligible phone players have voted
    const eligibleVoters = this.players.filter(
      (p) => !p.isLocal && p.connected && this.race.playerOrder.includes(p.id) && p.id !== this.race.currentPlayerId
    );
    const votedCount = eligibleVoters.filter(
      (p) => this.race.activeEvent.votes[p.id] !== undefined
    ).length;

    if (eligibleVoters.length > 0 && votedCount >= eligibleVoters.length) {
      this.finalizeFant(null);
    }
  }

  finalizeFant(overrideApproved = null) {
    if (!this.race || this.race.phase !== 'fant') {
      throw new Error('Сейчас не активен Фант.');
    }
    const actorId = this.race.currentPlayerId;
    const actorName = this.players.find((p) => p.id === actorId)?.name || 'Игрок';

    let approved;
    if (overrideApproved !== null) {
      approved = Boolean(overrideApproved);
    } else {
      const values = Object.values(this.race.activeEvent.votes);
      const yesCount = values.filter(Boolean).length;
      const noCount = values.length - yesCount;
      approved = yesCount >= noCount;
    }

    if (approved) {
      this.race.positions[actorId] = clamp(
        this.race.positions[actorId] + 1,
        0,
        this.race.boardLength
      );
      this.race.lastLog = `Фант засчитан! ${actorName} делает +1 шаг вперёд!`;
      this._emitSfx('bonus');
      if (this.race.positions[actorId] >= this.race.boardLength) {
        this._finishRace(actorId);
        return;
      }
      this.race.activeEvent = null;
      this._advanceRaceTurn();
    } else {
      this._startPenaltyVote(actorId, 'Фант не засчитан');
    }
  }

  _startPenaltyVote(actorId, reason) {
    const actorName = this.players.find((p) => p.id === actorId)?.name || 'Игрок';
    this.race.phase = 'penalty_vote';
    this.race.lastLog = `😅 ${reason}! Компания выбирает наказание для ${actorName}!`;
    this.race.activeEvent = {
      type: 'penalty_vote',
      actorId,
      reason,
      options: PENALTY_OPTIONS,
      votes: {}, // voterId -> optionId
    };
    this._emitSfx('sabotage');
  }

  castPenaltyVote(voterId, optionId) {
    if (!this.race || this.race.phase !== 'penalty_vote') {
      throw new Error('Сейчас не идёт выбор наказания.');
    }
    if (voterId === this.race.activeEvent.actorId) {
      throw new Error('Провинившийся не выбирает себе наказание!');
    }
    if (!PENALTY_OPTIONS.some((o) => o.id === optionId)) {
      throw new Error('Некорректный вариант наказания.');
    }

    this.race.activeEvent.votes[voterId] = optionId;

    const eligibleVoters = this.players.filter(
      (p) =>
        !p.isLocal &&
        p.connected &&
        this.race.playerOrder.includes(p.id) &&
        p.id !== this.race.activeEvent.actorId
    );
    const votedCount = eligibleVoters.filter((p) => this.race.activeEvent.votes[p.id]).length;
    if (eligibleVoters.length > 0 && votedCount >= eligibleVoters.length) {
      this.finalizePenalty(null);
    }
  }

  finalizePenalty(overrideOptionId = null) {
    if (!this.race || this.race.phase !== 'penalty_vote') {
      throw new Error('Сейчас не идёт выбор наказания.');
    }
    const actorId = this.race.activeEvent.actorId;
    const actorName = this.players.find((p) => p.id === actorId)?.name || 'Игрок';

    let chosenId = overrideOptionId;
    if (!chosenId) {
      const counts = {};
      for (const optId of Object.values(this.race.activeEvent.votes)) {
        counts[optId] = (counts[optId] || 0) + 1;
      }
      const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
      chosenId = entries.length > 0 ? entries[0][0] : 'back2';
    }

    const opt = PENALTY_OPTIONS.find((o) => o.id === chosenId) || PENALTY_OPTIONS[0];
    let summary = '';

    if (opt.id === 'back2') {
      this.race.positions[actorId] = clamp(this.race.positions[actorId] - 2, 0, this.race.boardLength);
      summary = `Компания решила: ${actorName} откатывается на 2 клетки назад! ⬅️`;
    } else if (opt.id === 'back3') {
      this.race.positions[actorId] = clamp(this.race.positions[actorId] - 3, 0, this.race.boardLength);
      summary = `Суровый приговор: ${actorName} летит на 3 клетки назад! ☃️`;
    } else if (opt.id === 'skip') {
      this.race.frozen[actorId] = true;
      summary = `Компания заморозила ${actorName} — пропуск следующего хода! ❄️`;
    } else if (opt.id === 'toast_back1') {
      this.race.positions[actorId] = clamp(this.race.positions[actorId] - 1, 0, this.race.boardLength);
      summary = `${actorName} говорит штрафной новогодний тост и делает шаг назад! 🥂`;
    }

    this.race.lastLog = summary;
    this.race.phase = 'notice';
    this.race.activeEvent = {
      type: 'notice',
      icon: opt.icon,
      title: `Приговор компании: ${opt.label}`,
      text: summary,
      extraRoll: false,
    };
  }

  castBlitzVote(voterId, targetId) {
    if (!this.race || this.race.phase !== 'blitz') {
      throw new Error('Сейчас не идёт Блиц.');
    }
    if (!this.race.playerOrder.includes(voterId) || !this.race.playerOrder.includes(targetId)) {
      throw new Error('Некорректный выбор игрока.');
    }

    this.race.activeEvent.votes[voterId] = targetId;

    const eligibleVoters = this.players.filter(
      (p) => !p.isLocal && p.connected && this.race.playerOrder.includes(p.id)
    );
    const votedCount = eligibleVoters.filter((p) => this.race.activeEvent.votes[p.id]).length;

    if (eligibleVoters.length > 0 && votedCount >= eligibleVoters.length) {
      this.finalizeBlitz();
    }
  }

  finalizeBlitz() {
    if (!this.race || this.race.phase !== 'blitz') {
      throw new Error('Сейчас не идёт Блиц.');
    }
    const tally = {};
    for (const targetId of Object.values(this.race.activeEvent.votes)) {
      tally[targetId] = (tally[targetId] || 0) + 1;
    }

    const entries = Object.entries(tally);
    let winnerIds = [];
    if (entries.length > 0) {
      const maxVotes = Math.max(...entries.map(([, c]) => c));
      winnerIds = entries.filter(([, c]) => c === maxVotes).map(([id]) => id);
      for (const wId of winnerIds) {
        this.race.positions[wId] = clamp(this.race.positions[wId] + 1, 0, this.race.boardLength);
      }
    }

    const finisher = this.race.playerOrder.find(
      (id) => this.race.positions[id] >= this.race.boardLength
    );
    if (finisher) {
      this._finishRace(finisher);
      return;
    }

    const winnerNames = winnerIds
      .map((id) => this.players.find((p) => p.id === id)?.name)
      .filter(Boolean);

    this.race.phase = 'blitz_result';
    this.race.activeEvent = {
      type: 'blitz_result',
      question: this.race.activeEvent.question,
      tally,
      winnerIds,
    };
    this.race.lastLog =
      winnerNames.length > 0
        ? `В Блице побеждает: ${winnerNames.join(', ')} (+1 шаг)!`
        : 'Голосов не было — идём дальше!';
    this._emitSfx('bonus');
  }

  continueFromResult() {
    if (!this.race) return;
    if (this.race.phase === 'notice') {
      const extraRoll = Boolean(this.race.activeEvent?.extraRoll);
      this.race.activeEvent = null;
      if (extraRoll) {
        this.race.phase = 'awaiting_roll';
      } else {
        this._advanceRaceTurn();
      }
    } else if (this.race.phase === 'blitz_result') {
      this.race.activeEvent = null;
      this._advanceRaceTurn();
    }
  }

  skipTurn() {
    if (!this.race || this.race.phase === 'finished') return;
    this.race.activeEvent = null;
    this._advanceRaceTurn();
  }

  _advanceRaceTurn() {
    const total = this.race.playerOrder.length;
    for (let step = 0; step < total; step++) {
      this.race.turnIndex = (this.race.turnIndex + 1) % total;
      if (this.race.turnIndex === 0) {
        this.race.roundNumber += 1;
      }
      const nextId = this.race.playerOrder[this.race.turnIndex];
      if (this.race.frozen[nextId]) {
        this.race.frozen[nextId] = false;
        const pName = this.players.find((p) => p.id === nextId)?.name || 'Игрок';
        this.race.lastLog = `❄️ ${pName} пропускает этот ход и оттаивает!`;
        continue;
      }
      this.race.currentPlayerId = nextId;
      this.race.phase = 'awaiting_roll';
      return;
    }
    this.race.currentPlayerId = this.race.playerOrder[this.race.turnIndex];
    this.race.phase = 'awaiting_roll';
  }

  _finishRace(winnerId) {
    this.race.winnerId = winnerId;
    this.race.phase = 'finished';
    this.race.activeEvent = null;
    const winnerName = this.players.find((p) => p.id === winnerId)?.name || 'Победитель';
    this.race.lastLog = `🎆 00:00! ${winnerName} первым(ой) добрался до боя курантов!`;
    this._emitSfx('win');
  }

  // Test helpers
  _testSetRacePosition(playerId, pos) {
    this.race.positions[playerId] = pos;
  }

  _testGiveShield(playerId, hasShield) {
    this.race.shields[playerId] = hasShield;
  }

  _testTriggerSabotage(cardId) {
    const card = SABOTAGE_CARDS.find((c) => c.id === cardId);
    if (!card) throw new Error(`Unknown card ${cardId}`);
    this._startSabotage(card);
  }

  // ==================== GAME 2: GRINCH ====================

  startGrinch({ grinchCount, durationSec, showCategory, humorMode } = {}) {
    const phonePlayers = this.players.filter((p) => !p.isLocal);
    if (phonePlayers.length < 3) {
      throw new Error('Для игры «Кто испортил Новый год?» нужно минимум 3 игрока с телефонами.');
    }

    const gCount = grinchCount === 2 && phonePlayers.length >= 4 ? 2 : 1;
    const dur = [180, 240, 300].includes(Number(durationSec))
      ? Number(durationSec)
      : this.settings.grinchDurationSec;
    const showCat =
      showCategory !== undefined ? Boolean(showCategory) : this.settings.grinchShowCategory;
    const mode = humorMode === 'adult' || humorMode === 'light' ? humorMode : this.settings.humorMode;

    this.settings.grinchCount = gCount;
    this.settings.grinchDurationSec = dur;
    this.settings.grinchShowCategory = showCat;
    this.settings.humorMode = mode;

    const participantIds = phonePlayers.map((p) => p.id);
    const shuffledIds = shuffle(participantIds);
    const grinchIds = shuffledIds.slice(0, gCount);
    const firstQuestionerId = participantIds[Math.floor(Math.random() * participantIds.length)];
    const card = this.drawers.grinch[mode]();

    this.screen = 'grinch';
    this.race = null;
    this.grinch = {
      phase: 'discussion', // discussion | voting | tie | last_chance | finished
      participantIds,
      grinchCount: gCount,
      grinchIds, // PRIVATE until finished!
      secretWord: card.word, // PRIVATE until finished!
      category: card.category,
      showCategory: showCat,
      humorMode: mode,
      firstQuestionerId,
      timerSec: dur,
      paused: false,
      votes: {}, // voterId -> suspectId
      tiedIds: [],
      eliminatedId: null,
      lastChanceTimerSec: 20,
      winner: null, // 'guests' | 'grinch'
    };
    this._emitSfx('start');
  }

  toggleGrinchPause() {
    if (this.grinch && this.grinch.phase === 'discussion') {
      this.grinch.paused = !this.grinch.paused;
    }
  }

  startGrinchVoting() {
    if (!this.grinch || (this.grinch.phase !== 'discussion' && this.grinch.phase !== 'tie')) {
      throw new Error('Сейчас нельзя начать голосование.');
    }
    this.grinch.phase = 'voting';
    this.grinch.votes = {};
    this.grinch.tiedIds = [];
    this._emitSfx('vote');
  }

  castGrinchVote(voterId, suspectId) {
    if (!this.grinch || this.grinch.phase !== 'voting') {
      throw new Error('Голосование сейчас не активно.');
    }
    if (!this.grinch.participantIds.includes(voterId) || !this.grinch.participantIds.includes(suspectId)) {
      throw new Error('Некорректный участник голосования.');
    }
    if (voterId === suspectId) {
      throw new Error('Нельзя голосовать за самого себя.');
    }

    this.grinch.votes[voterId] = suspectId;

    const connectedParticipants = this.players.filter(
      (p) => this.grinch.participantIds.includes(p.id) && p.connected
    );
    const votedCount = connectedParticipants.filter((p) => this.grinch.votes[p.id]).length;

    if (connectedParticipants.length > 0 && votedCount >= connectedParticipants.length) {
      this.finalizeGrinchVoting();
    }
  }

  finalizeGrinchVoting() {
    if (!this.grinch || this.grinch.phase !== 'voting') {
      throw new Error('Голосование сейчас не активно.');
    }
    const tally = {};
    for (const suspectId of Object.values(this.grinch.votes)) {
      tally[suspectId] = (tally[suspectId] || 0) + 1;
    }

    const entries = Object.entries(tally);
    if (entries.length === 0) {
      this.grinch.phase = 'finished';
      this.grinch.winner = 'grinch';
      this._emitSfx('reveal');
      return;
    }

    const maxVotes = Math.max(...entries.map(([, c]) => c));
    const topSuspects = entries.filter(([, c]) => c === maxVotes).map(([id]) => id);

    if (topSuspects.length > 1) {
      this.grinch.phase = 'tie';
      this.grinch.tiedIds = topSuspects;
      return;
    }

    const eliminatedId = topSuspects[0];
    this.grinch.eliminatedId = eliminatedId;

    if (this.grinch.grinchIds.includes(eliminatedId)) {
      this.grinch.phase = 'last_chance';
      this.grinch.lastChanceTimerSec = 20;
      this._emitSfx('reveal');
    } else {
      this.grinch.phase = 'finished';
      this.grinch.winner = 'grinch';
      this._emitSfx('reveal');
    }
  }

  resolveGrinchTie(action) {
    if (!this.grinch || this.grinch.phase !== 'tie') {
      throw new Error('Сейчас нет ничьей.');
    }
    if (action === 'revote') {
      this.startGrinchVoting();
    } else {
      this.grinch.phase = 'finished';
      this.grinch.winner = 'grinch';
      this._emitSfx('reveal');
    }
  }

  resolveGrinchLastChance(guessedWord) {
    if (!this.grinch || this.grinch.phase !== 'last_chance') {
      throw new Error('Последний шанс сейчас не активен.');
    }
    this.grinch.phase = 'finished';
    this.grinch.winner = guessedWord ? 'grinch' : 'guests';
    this._emitSfx('win');
  }

  // ==================== TIMER TICK ====================

  tickSecond() {
    let changed = false;

    if (this.screen === 'race' && this.race) {
      if (
        this.race.phase === 'crocodile' &&
        this.race.activeEvent.timerRunning &&
        this.race.activeEvent.timerSec > 0
      ) {
        this.race.activeEvent.timerSec -= 1;
        changed = true;
      } else if (this.race.phase === 'blitz' && this.race.activeEvent.timerSec > 0) {
        this.race.activeEvent.timerSec -= 1;
        changed = true;
        if (this.race.activeEvent.timerSec === 0) {
          this.finalizeBlitz();
        }
      }
    } else if (this.screen === 'grinch' && this.grinch) {
      if (this.grinch.phase === 'discussion' && !this.grinch.paused && this.grinch.timerSec > 0) {
        this.grinch.timerSec -= 1;
        changed = true;
        if (this.grinch.timerSec === 0) {
          this.startGrinchVoting();
        }
      } else if (this.grinch.phase === 'last_chance' && this.grinch.lastChanceTimerSec > 0) {
        this.grinch.lastChanceTimerSec -= 1;
        changed = true;
      }
    }

    return changed;
  }

  // ==================== STATE PROJECTIONS ====================

  _publicPlayers() {
    return this.players.map((p) => ({
      ...p,
      avatarObj: this._getAvatarObj(p.avatar),
    }));
  }

  _sanitizeRaceFor(viewerId, isHost) {
    if (!this.race) return null;

    let activeEvent = null;
    if (this.race.activeEvent) {
      const ev = this.race.activeEvent;
      if (ev.type === 'crocodile') {
        const isActor = viewerId === ev.actorId;
        const canSeeWord = isActor || (isHost && ev.revealedOnHost);
        activeEvent = {
          type: 'crocodile',
          actorId: ev.actorId,
          timerSec: ev.timerSec,
          timerRunning: Boolean(ev.timerRunning),
          revealedOnHost: ev.revealedOnHost,
          ...(canSeeWord ? { secretWord: ev.secretWord } : {}),
        };
      } else if (ev.type === 'fant') {
        activeEvent = {
          type: 'fant',
          actorId: ev.actorId,
          text: ev.text,
          votedIds: Object.keys(ev.votes),
          yesCount: Object.values(ev.votes).filter(Boolean).length,
          noCount: Object.values(ev.votes).filter((v) => !v).length,
          myVote: viewerId ? ev.votes[viewerId] : undefined,
        };
      } else if (ev.type === 'penalty_vote') {
        const counts = {};
        for (const optId of Object.values(ev.votes)) {
          counts[optId] = (counts[optId] || 0) + 1;
        }
        activeEvent = {
          type: 'penalty_vote',
          actorId: ev.actorId,
          reason: ev.reason,
          options: ev.options,
          counts,
          votedCount: Object.keys(ev.votes).length,
          myVote: viewerId ? ev.votes[viewerId] : undefined,
        };
      } else if (ev.type === 'blitz') {
        activeEvent = {
          type: 'blitz',
          question: ev.question,
          timerSec: ev.timerSec,
          votedIds: Object.keys(ev.votes),
          myVote: viewerId ? ev.votes[viewerId] : undefined,
        };
      } else {
        activeEvent = { ...ev };
      }
    }

    return {
      board: this.race.board,
      boardLength: this.race.boardLength,
      humorMode: this.race.humorMode,
      playerOrder: this.race.playerOrder,
      turnIndex: this.race.turnIndex,
      roundNumber: this.race.roundNumber,
      currentPlayerId: this.race.currentPlayerId,
      positions: { ...this.race.positions },
      shields: { ...this.race.shields },
      frozen: { ...this.race.frozen },
      phase: this.race.phase,
      lastDice: this.race.lastDice,
      lastMove: this.race.lastMove ? { ...this.race.lastMove } : null,
      lastLog: this.race.lastLog,
      activeEvent,
      winnerId: this.race.winnerId,
    };
  }

  _sanitizeGrinchFor(viewerId, isHost) {
    if (!this.grinch) return null;
    const g = this.grinch;
    const isFinished = g.phase === 'finished';

    const votedMap = {};
    for (const voterId of Object.keys(g.votes)) {
      votedMap[voterId] = true;
    }

    const base = {
      phase: g.phase,
      participantIds: [...g.participantIds],
      grinchCount: g.grinchCount,
      showCategory: g.showCategory,
      humorMode: g.humorMode,
      firstQuestionerId: g.firstQuestionerId,
      timerSec: g.timerSec,
      paused: g.paused,
      votedMap,
      tiedIds: [...g.tiedIds],
      eliminatedId: g.eliminatedId,
      lastChanceTimerSec: g.lastChanceTimerSec,
      winner: g.winner,
    };

    if (isFinished) {
      base.grinchIds = [...g.grinchIds];
      base.secretWord = g.secretWord;
      base.category = g.category;
      base.votes = { ...g.votes };
    } else if (g.phase === 'last_chance') {
      base.votes = { ...g.votes };
    }

    if (!isHost && viewerId && g.participantIds.includes(viewerId)) {
      const isGrinch = g.grinchIds.includes(viewerId);
      base.role = isGrinch ? 'grinch' : 'guest';
      base.secretWord = isGrinch ? null : g.secretWord;
      base.category = isGrinch ? (g.showCategory ? g.category : null) : g.category;
      base.myVote = g.votes[viewerId] || null;
      base.isParticipant = true;
    } else if (!isHost) {
      base.isParticipant = false;
    }

    return base;
  }

  getHostState() {
    return {
      screen: this.screen,
      players: this._publicPlayers(),
      settings: { ...this.settings },
      avatars: AVATARS,
      race: this._sanitizeRaceFor(null, true),
      grinch: this._sanitizeGrinchFor(null, true),
      lastSfx: this.lastSfx,
    };
  }

  getPlayerState(playerId) {
    const me = this.players.find((p) => p.id === playerId) || null;
    return {
      screen: this.screen,
      me: me ? { ...me, avatarObj: this._getAvatarObj(me.avatar) } : null,
      players: this._publicPlayers(),
      settings: { ...this.settings },
      avatars: AVATARS,
      race: this._sanitizeRaceFor(playerId, false),
      grinch: this._sanitizeGrinchFor(playerId, false),
    };
  }
}
