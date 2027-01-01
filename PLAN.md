# Новогодний сборник игр 2-в-1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `executing-plans` (or `subagent-driven-development`) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local LAN multiplayer New Year's web app for a MacBook host screen + 7 smartphones via QR code, featuring **«Новогодняя гонка до курантов»** (30/60/90-tile board game) and **«Кто испортил Новый год?»** (Grinch social deduction), styled in the approved Nordic Winter Luxury Craft visual aesthetic.

**Architecture:** Single Node.js (`express` + `ws` + `qrcode`) server holding authoritative in-memory game state in a pure, testable `GameEngine` module. The server pushes tailored state projections over WebSockets (`host` receives public board/timer state; each `player` receives only their own private role/secret word). Frontends (`/host` and `/play`) are clean, zero-build ES modules styled with a shared Nordic Winter Luxury Craft CSS system.

**Tech Stack:** Node.js v26 (ESM), `express`, `ws`, `qrcode`, `node:test`, vanilla HTML5/CSS3/ES modules, Web Audio API.

**Spec:** `/Users/valeriasidorova/.gemini/antigravity-ide/scratch/Дизайнер/new-year-games/DESIGN.md`

## Global Constraints

- 100% Russian UI and card content; exact titles: **«Новогодняя гонка до курантов»** and **«Кто испортил Новый год?»**.
- Board lengths selectable: `30`, `60`, or `90` tiles (default `60`).
- Humor mode selectable: `light` (🎄 Лёгкий и весёлый) or `adult` (🔥 Вечериночный 18+).
- Strict married-couple content guardrails: NO flirting, NO phone gallery/message reveals, NO embarrassing confessions in any mode; Blitz «Кто из нас?» has NO 18+ mode (always light/fun).
- Visual style strictly follows the approved Nordic Winter Luxury Craft reference (`#CBE7E6`/`#D9EFEF` frosty ice-mint, `#FAF6EC` warm ivory filigree cards, `#D4B475` brushed champagne gold, `#1E3733` sculpted deep-pine dock, `#9A2324` crimson arched 00:00 doors, tactile 4-color cookie/medallion tiles, serif headlines + clean sans-serif UI).
- 100% offline-capable on local Wi-Fi (QR code generated locally, fonts with graceful serif/sans fallback if offline, Web Audio synthesized SFX).

## Review Focus

1. **Secret Leakage on Broadcast:** Host state or another player's WebSocket payload must NEVER contain the active Crocodile secret word, the Grinch's identity before reveal, or the Grinch round's secret word (for Grinches). Tested in Tasks 2 & 3.
2. **Sleeping/Disconnected Phone Deadlock:** If a phone sleeps mid-turn or mid-vote, host override controls must cleanly advance every interactive phase (roll, crocodile, fant vote, sabotage target, blitz vote, grinch vote), and reconnecting with `playerId` restores the player's exact state. Tested in Tasks 2 & 3.
3. **Anti-Looping & Bounds on Board Movement:** Bonus/penalty moves (`+1`, `-1`, `-2`, swaps) must never trigger a second tile event, must clamp to `[0, boardLength]`, and must respect `shield` protection on negative sabotage. Tested in Task 2.
4. **Local (Phone-less) Players Entering Game 2:** Local players added for Game 1 must be automatically excluded from Game 2, and Game 2 must reject starting if fewer than 3 phone-connected players exist. Tested in Task 3.
5. **2-Grinch Privacy & Single-Vote Resolution:** In 2-Grinch mode, neither Grinch sees the other's identity, and catching either Grinch triggers Last Chance immediately without a multi-round elimination loop. Tested in Task 3.

---

### Task 1: Project Scaffolding, Board Generator & Curated Russian Decks

**Files:**
- Create: `new-year-games/package.json`
- Create: `new-year-games/server/decks.js`
- Create: `new-year-games/server/board.js`
- Test: `new-year-games/tests/boardAndDecks.test.js`

**Interfaces:**
- Produces `server/decks.js`: `AVATARS`, `CROCODILE_DECKS` (`{ light, adult }`), `FANT_DECKS` (`{ light, adult }`), `SABOTAGE_CARDS`, `BLITZ_QUESTIONS`, `GRINCH_WORDS` (`{ light, adult }`), `createDeckDrawer(items) -> () => item`
- Produces `server/board.js`: `VALID_BOARD_LENGTHS` (`[30, 60, 90]`), `generateBoard(length) -> Array<{ index, type, color, label }>`

- [ ] **Step 1: Initialize `package.json` and install dependencies (`express`, `ws`, `qrcode`)**
- [ ] **Step 2: Write failing tests in `tests/boardAndDecks.test.js`** asserting:
  - `generateBoard(30)`, `generateBoard(60)`, `generateBoard(90)` produce `length + 1` tiles (`0..length`), start/finish types, no adjacent identical event types, valid 4-color palette (`spruce`, `crimson`, `gold`, `mint`).
  - Deck sizes meet spec floors (`35+` crocodile/fants per mode, `14` sabotage, `35+` blitz, `40+` grinch words) and `createDeckDrawer` never repeats until exhausted.
- [ ] **Step 3: Run `node --test tests/boardAndDecks.test.js`** (verify FAIL).
- [ ] **Step 4: Implement `server/board.js` and `server/decks.js`** (curated witty Russian cards respecting all married-couple guardrails).
- [ ] **Step 5: Run `node --test tests/boardAndDecks.test.js`** (verify PASS).

---

### Task 2: Game Engine — Shared Lobby & Game 1 («Новогодняя гонка до курантов»)

**Files:**
- Create: `new-year-games/server/gameEngine.js`
- Test: `new-year-games/tests/raceEngine.test.js`

**Interfaces:**
- Consumes: `server/board.js`, `server/decks.js`
- Produces `GameEngine`:
  - Lobby: `joinPlayer({ playerId, name, avatar })`, `addLocalPlayer({ name, avatar })`, `removePlayer(playerId)`, `setPlayerConnected(playerId, bool)`, `returnToLobby()`
  - Race: `startRace({ boardLength, humorMode })`, `rollDice(actorId, isHost)`, `resolveCrocodile(guessed)`, `castFantVote(playerId, approved)`, `finalizeFant(overrideApproved)`, `resolveSabotageTarget(targetId)`, `castBlitzVote(playerId, targetId)`, `finalizeBlitz()`, `skipTurn()`
  - Projections: `getHostState()`, `getPlayerState(playerId)`

- [ ] **Step 1: Write failing tests in `tests/raceEngine.test.js`** covering:
  - Lobby join, reconnect via `playerId`, local player add/remove.
  - Race start with 30/60/90 tiles and `light`/`adult` mode.
  - Dice roll moves pawn, clamps to `boardLength`, triggers finish victory immediately.
  - Crocodile secret word appears ONLY in active player's `getPlayerState`, NEVER in `getHostState` or other players' states.
  - Fant voting, majority calculation, host override, bounds clamping (`>= 0`), anti-looping.
  - Sabotage cards: target selection, swap, leader pushback, shield consumption, extra roll.
  - Blitz voting & winner bonus step without re-triggering tile events.
- [ ] **Step 2: Run `node --test tests/raceEngine.test.js`** (verify FAIL).
- [ ] **Step 3: Implement Lobby + Race logic and projections in `server/gameEngine.js`**.
- [ ] **Step 4: Run `node --test tests/raceEngine.test.js`** (verify PASS).

---

### Task 3: Game Engine — Game 2 («Кто испортил Новый год?»)

**Files:**
- Modify: `new-year-games/server/gameEngine.js`
- Test: `new-year-games/tests/grinchEngine.test.js`

**Interfaces:**
- Adds to `GameEngine`: `startGrinch({ grinchCount, durationSec, showCategory, humorMode })`, `toggleGrinchPause()`, `startGrinchVoting()`, `castGrinchVote(playerId, suspectId)`, `finalizeGrinchVoting()`, `resolveGrinchTie(action)`, `resolveGrinchLastChance(guessed)`

- [ ] **Step 1: Write failing tests in `tests/grinchEngine.test.js`** covering:
  - Excludes local phone-less players and requires >= 3 phone players.
  - 1-Grinch and 2-Grinch role assignment: Guests see secret word + category; Grinch sees NO word (and optional category); neither Grinch sees the other; Host sees neither word nor Grinch identities before reveal.
  - Voting blocks self-votes, tracks voted status without leaking choices on host.
  - Eliminating a Guest -> immediate Grinch win + full reveal.
  - Eliminating a Grinch (in 1- or 2-Grinch mode) -> enters `last_chance`; `resolveGrinchLastChance(true)` -> Grinch win, `(false)` -> Guests win.
  - Tie vote enters `tie` phase with `revote` or `grinch_win` resolution.
- [ ] **Step 2: Run `node --test tests/grinchEngine.test.js`** (verify FAIL).
- [ ] **Step 3: Implement Game 2 state machine and projections in `server/gameEngine.js`**.
- [ ] **Step 4: Run full test suite `node --test`** (verify PASS).

---

### Task 4: HTTP + WebSocket Server, Local QR Generator & macOS Launcher

**Files:**
- Create: `new-year-games/server/index.js`
- Create: `new-year-games/Запустить_Игру.command`

**Interfaces:**
- HTTP routes: `GET /` (host), `GET /play` (phone), `GET /api/info` (`{ url, qrDataUrl, lanIp, port }`)
- WebSocket protocol: JSON messages `{ type, payload }` for `register_host`, `join`, and all `GameEngine` actions; server pushes `{ type: 'state', state }` per client on every mutation + countdown timer ticks.

- [ ] **Step 1: Implement `server/index.js`** with LAN IPv4 detection (`os.networkInterfaces()`), offline `qrcode.toDataURL`, Express static serving, WebSocket session routing, server-side 1s interval for active timers (Crocodile 45s, Blitz 20s, Grinch countdown, Last Chance 20s).
- [ ] **Step 2: Create executable `Запустить_Игру.command`** for 1-click macOS launch.
- [ ] **Step 3: Verify server boots cleanly and `/api/info` returns valid LAN URL and QR DataURL**.

---

### Task 5: Nordic Winter Luxury Craft UI — Shared Styles, SFX, Host & Phone Apps

**Files:**
- Create: `new-year-games/public/styles.css`
- Create: `new-year-games/public/sound.js`
- Create: `new-year-games/public/host.html`
- Create: `new-year-games/public/host.js`
- Create: `new-year-games/public/play.html`
- Create: `new-year-games/public/play.js`

**Interfaces:**
- Consumes: WebSocket protocol & `/api/info` from Task 4.

- [ ] **Step 1: Build `public/styles.css` and `public/sound.js`** implementing the exact approved Nordic Winter Luxury Craft design system (frosty ice-mint sky, falling snow, warm ivory filigree cards, notched header plaque, 4-color tactile cookie/medallion tiles, arched crimson 00:00 doors, sculpted deep-pine bottom dock with raised brushed-gold 3D dice medallion, responsive mobile phone card UI).
- [ ] **Step 2: Build `public/host.html` and `public/host.js`**:
  - Lobby screen (QR card, player chips, add local player, humor toggle, board length 30/60/90, Grinch settings, launch cards for both games).
  - Game 1 screen (winding SVG/CSS 30/60/90-tile board with smooth pawn movement, shields, arched crimson 00:00 finish doors, sculpted pine dock with animated golden die, rich event modals for Crocodile/Fant/Sabotage/Blitz/Bonus, fireworks victory screen).
  - Game 2 screen (arched crimson doors header, big timer, player list with vote checkmarks, dramatic vote & role reveal, Last Chance countdown & buttons).
- [ ] **Step 3: Build `public/play.html` and `public/play.js`**:
  - Join screen (name input, 12 festive avatars, `localStorage` auto-reconnect).
  - Contextual ivory filigree card + deep-pine bottom dock for every phase of both games (roll dice, secret Crocodile word with tap-to-peek, Fant vote, Sabotage target picker, Blitz vote, Grinch role with tap-to-peek, Grinch secret vote).

---

### Task 6: Live Browser Verification & End-to-End Smoke Test

- [ ] **Step 1: Start local server and run `node --test`** (all unit tests pass).
- [ ] **Step 2: Open Host (`/`) and simulated Phone (`/play`) views in browser**, visually inspect Nordic Winter Luxury Craft styling, test Lobby -> Race (roll, tile events) -> Switch to Grinch -> Role reveal & voting -> Return to Lobby, and fix any visual or UX issues found.
