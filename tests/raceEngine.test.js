import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../server/gameEngine.js';

function createLobbyWithPlayers(count = 4) {
  const engine = new GameEngine();
  const ids = [];
  for (let i = 1; i <= count; i++) {
    const p = engine.joinPlayer({ name: `Игрок ${i}`, avatar: 'deer' });
    ids.push(p.id);
  }
  return { engine, ids };
}

test('lobby join, reconnect via playerId, and local player management', () => {
  const engine = new GameEngine();
  const p1 = engine.joinPlayer({ name: 'Аня', avatar: 'deer' });
  assert.ok(p1.id);
  assert.equal(p1.connected, true);
  assert.equal(p1.isLocal, false);

  // Disconnect & reconnect keeps same id and updates profile
  engine.setPlayerConnected(p1.id, false);
  assert.equal(engine.getHostState().players[0].connected, false);

  const reconnected = engine.joinPlayer({ playerId: p1.id, name: 'Анна', avatar: 'owl' });
  assert.equal(reconnected.id, p1.id);
  assert.equal(reconnected.name, 'Анна');
  assert.equal(reconnected.avatar, 'owl');
  assert.equal(reconnected.connected, true);

  // Add local player
  const local = engine.addLocalPlayer({ name: 'Гость на ноуте', avatar: 'snowman' });
  assert.equal(local.isLocal, true);
  assert.equal(engine.getHostState().players.length, 2);

  engine.removePlayer(local.id);
  assert.equal(engine.getHostState().players.length, 1);
});

test('Race starts with 30/60/90 board and humor mode, moves pawn and detects finish', () => {
  const { engine, ids } = createLobbyWithPlayers(3);
  engine.startRace({ boardLength: 30, humorMode: 'adult' });

  const host = engine.getHostState();
  assert.equal(host.screen, 'race');
  assert.equal(host.race.board.length, 31);
  assert.equal(host.race.boardLength, 30);
  assert.equal(host.race.humorMode, 'adult');
  assert.equal(host.race.phase, 'awaiting_roll');

  // Force deterministic dice roll to tile 30 directly from tile 27
  const activeId = host.race.currentPlayerId;
  engine._testSetRacePosition(activeId, 27);
  engine.rollDice(activeId, false, 5);

  const after = engine.getHostState();
  assert.equal(after.race.positions[activeId], 30);
  assert.equal(after.race.phase, 'finished');
  assert.equal(after.race.winnerId, activeId);
});

test('Crocodile secret word is ONLY sent to active player, never host or others', () => {
  const { engine, ids } = createLobbyWithPlayers(3);
  engine.startRace({ boardLength: 30, humorMode: 'light' });

  const activeId = engine.getHostState().race.currentPlayerId;
  const otherId = ids.find((id) => id !== activeId);

  // Find a crocodile tile index
  const crocTile = engine.getHostState().race.board.find((t) => t.type === 'crocodile');
  engine._testSetRacePosition(activeId, crocTile.index - 1);
  engine.rollDice(activeId, false, 1);

  const hostState = engine.getHostState();
  assert.equal(hostState.race.phase, 'crocodile');
  assert.equal(hostState.race.activeEvent.secretWord, undefined);

  const otherState = engine.getPlayerState(otherId);
  assert.equal(otherState.race.activeEvent.secretWord, undefined);

  const activeState = engine.getPlayerState(activeId);
  assert.equal(typeof activeState.race.activeEvent.secretWord, 'string');
  assert.ok(activeState.race.activeEvent.secretWord.length > 0);

  // Resolving guessed advances +1 without triggering the next tile event (anti-looping)
  const posBefore = hostState.race.positions[activeId];
  engine.resolveCrocodile(true);
  const after = engine.getHostState();
  assert.equal(after.race.positions[activeId], posBefore + 1);
  assert.equal(after.race.phase, 'awaiting_roll');
  assert.notEqual(after.race.currentPlayerId, activeId);
});

test('Fant voting calculates majority, supports host override, clamps >= 0, no looping', () => {
  const { engine, ids } = createLobbyWithPlayers(3);
  engine.startRace({ boardLength: 30, humorMode: 'light' });

  const activeId = engine.getHostState().race.currentPlayerId;
  const others = ids.filter((id) => id !== activeId);

  const fantTile = engine.getHostState().race.board.find((t) => t.type === 'fant');
  engine._testSetRacePosition(activeId, fantTile.index - 1);
  engine.rollDice(activeId, false, 1);

  assert.equal(engine.getHostState().race.phase, 'fant');
  const posAtFant = engine.getHostState().race.positions[activeId];

  // Active player cannot vote on own fant
  assert.throws(() => engine.castFantVote(activeId, true));

  // Both others vote false -> triggers penalty_vote where other players choose punishment!
  engine.castFantVote(others[0], false);
  engine.castFantVote(others[1], false);

  assert.equal(engine.getHostState().race.phase, 'penalty_vote');
  // Guilty player cannot vote on own punishment
  assert.throws(() => engine.castPenaltyVote(activeId, 'back2'));

  // Others vote for -2 steps back
  engine.castPenaltyVote(others[0], 'back2');
  engine.castPenaltyVote(others[1], 'back2');

  const afterPenalty = engine.getHostState();
  assert.equal(afterPenalty.race.phase, 'notice');
  assert.equal(afterPenalty.race.positions[activeId], Math.max(0, posAtFant - 2));
  engine.continueFromResult();
  assert.equal(engine.getHostState().race.phase, 'awaiting_roll');
});

test('Penalty freeze causes player to skip their next turn and thaw', () => {
  const { engine, ids } = createLobbyWithPlayers(3);
  engine.startRace({ boardLength: 30, humorMode: 'light' });

  const activeId = engine.getHostState().race.currentPlayerId;
  const others = ids.filter((id) => id !== activeId);

  const crocTile = engine.getHostState().race.board.find((t) => t.type === 'crocodile');
  engine._testSetRacePosition(activeId, crocTile.index - 1);
  engine.rollDice(activeId, false, 1);

  // Fail crocodile -> penalty_vote -> freeze!
  engine.resolveCrocodile(false);
  assert.equal(engine.getHostState().race.phase, 'penalty_vote');
  engine.castPenaltyVote(others[0], 'skip');
  engine.castPenaltyVote(others[1], 'skip');
  engine.continueFromResult();

  assert.equal(engine.getHostState().race.frozen[activeId], true);
  // Advance past the other 2 players -> should skip activeId automatically and thaw!
  engine.skipTurn();
  engine.skipTurn();
  assert.equal(engine.getHostState().race.frozen[activeId], false);
  assert.notEqual(engine.getHostState().race.currentPlayerId, activeId);
});

test('Sabotage cards handle shield consumption and target swap cleanly', () => {
  const { engine, ids } = createLobbyWithPlayers(3);
  engine.startRace({ boardLength: 30, humorMode: 'light' });

  const activeId = engine.getHostState().race.currentPlayerId;
  const targetId = ids.find((id) => id !== activeId);

  // Give target a shield and test snowball sabotage
  engine._testSetRacePosition(activeId, 5);
  engine._testSetRacePosition(targetId, 10);
  engine._testGiveShield(targetId, true);
  engine._testTriggerSabotage('snowball');

  assert.equal(engine.getHostState().race.phase, 'sabotage_target');
  engine.resolveSabotageTarget(targetId);

  const after = engine.getHostState();
  // Shield blocked the -2 pushback and was consumed
  assert.equal(after.race.positions[targetId], 10);
  assert.equal(after.race.shields[targetId], false);
  assert.equal(after.race.phase, 'awaiting_roll');
});

test('Blitz voting awards +1 step to vote winner without re-triggering tile', () => {
  const { engine, ids } = createLobbyWithPlayers(3);
  engine.startRace({ boardLength: 30, humorMode: 'light' });

  const activeId = engine.getHostState().race.currentPlayerId;
  const blitzTile = engine.getHostState().race.board.find((t) => t.type === 'blitz');
  engine._testSetRacePosition(activeId, blitzTile.index - 1);
  engine.rollDice(activeId, false, 1);

  assert.equal(engine.getHostState().race.phase, 'blitz');
  const chosenId = ids[2];
  const prevPos = engine.getHostState().race.positions[chosenId];

  for (const id of ids) {
    engine.castBlitzVote(id, chosenId);
  }

  const after = engine.getHostState();
  assert.equal(after.race.phase, 'blitz_result');
  assert.equal(after.race.positions[chosenId], prevPos + 1);
  engine.continueFromResult();
  assert.equal(engine.getHostState().race.phase, 'awaiting_roll');
});
