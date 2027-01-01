import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../server/gameEngine.js';

function createPhoneLobby(count = 7) {
  const engine = new GameEngine();
  const ids = [];
  for (let i = 1; i <= count; i++) {
    ids.push(engine.joinPlayer({ name: `Друг ${i}`, avatar: 'deer' }).id);
  }
  return { engine, ids };
}

test('Grinch excludes local phone-less players and requires >= 3 phone players', () => {
  const engine = new GameEngine();
  engine.joinPlayer({ name: 'Аня', avatar: 'deer' });
  engine.joinPlayer({ name: 'Боря', avatar: 'owl' });
  engine.addLocalPlayer({ name: 'Локальный', avatar: 'snowman' });

  // Only 2 phone players -> must throw
  assert.throws(() => engine.startGrinch({ grinchCount: 1, durationSec: 240, showCategory: true, humorMode: 'light' }));

  const p3 = engine.joinPlayer({ name: 'Вика', avatar: 'fox' });
  engine.startGrinch({ grinchCount: 1, durationSec: 240, showCategory: true, humorMode: 'light' });

  const host = engine.getHostState();
  assert.equal(host.screen, 'grinch');
  assert.equal(host.grinch.participantIds.length, 3);
  assert.ok(host.grinch.participantIds.includes(p3.id));
});

test('2-Grinch mode hides secret word from Grinches, hides Grinches from each other and from host', () => {
  const { engine, ids } = createPhoneLobby(7);
  engine.startGrinch({ grinchCount: 2, durationSec: 240, showCategory: true, humorMode: 'light' });

  const host = engine.getHostState();
  assert.equal(host.grinch.phase, 'discussion');
  assert.equal(host.grinch.secretWord, undefined);
  assert.equal(host.grinch.grinchIds, undefined);

  let grinchSeenCount = 0;
  let guestSeenCount = 0;
  const guestWords = new Set();

  for (const id of ids) {
    const pState = engine.getPlayerState(id);
    if (pState.grinch.role === 'grinch') {
      grinchSeenCount++;
      assert.equal(pState.grinch.secretWord, null);
      assert.equal(typeof pState.grinch.category, 'string');
      // Must NOT leak other grinch ids
      assert.equal(pState.grinch.grinchIds, undefined);
      assert.equal(pState.grinch.otherGrinch, undefined);
    } else {
      guestSeenCount++;
      assert.equal(pState.grinch.role, 'guest');
      assert.equal(typeof pState.grinch.secretWord, 'string');
      guestWords.add(pState.grinch.secretWord);
    }
  }

  assert.equal(grinchSeenCount, 2);
  assert.equal(guestSeenCount, 5);
  assert.equal(guestWords.size, 1);
});

test('Voting blocks self-vote, hides choices on host until reveal, and resolves guest elimination -> Grinch win', () => {
  const { engine, ids } = createPhoneLobby(5);
  engine.startGrinch({ grinchCount: 1, durationSec: 240, showCategory: true, humorMode: 'light' });

  const grinchId = ids.find((id) => engine.getPlayerState(id).grinch.role === 'grinch');
  const innocentId = ids.find((id) => id !== grinchId);

  engine.startGrinchVoting();
  assert.equal(engine.getHostState().grinch.phase, 'voting');

  // Cannot vote for self
  assert.throws(() => engine.castGrinchVote(innocentId, innocentId));

  // Everyone else votes for innocentId, innocent votes for grinchId
  for (const id of ids) {
    engine.castGrinchVote(id, id === innocentId ? grinchId : innocentId);
  }

  // All 5 voted -> auto-finalizes -> innocent eliminated -> Grinch wins immediately
  const host = engine.getHostState();
  assert.equal(host.grinch.phase, 'finished');
  assert.equal(host.grinch.winner, 'grinch');
  assert.equal(host.grinch.eliminatedId, innocentId);
  assert.ok(host.grinch.grinchIds.includes(grinchId));
  assert.equal(typeof host.grinch.secretWord, 'string');
});

test('Eliminating a Grinch in 2-Grinch mode enters Last Chance immediately (single-vote round)', () => {
  const { engine, ids } = createPhoneLobby(7);
  engine.startGrinch({ grinchCount: 2, durationSec: 240, showCategory: true, humorMode: 'adult' });

  const grinchIds = ids.filter((id) => engine.getPlayerState(id).grinch.role === 'grinch');
  const targetGrinch = grinchIds[0];
  const fallback = ids.find((id) => id !== targetGrinch);

  engine.startGrinchVoting();
  for (const id of ids) {
    engine.castGrinchVote(id, id === targetGrinch ? fallback : targetGrinch);
  }

  const atLastChance = engine.getHostState();
  assert.equal(atLastChance.grinch.phase, 'last_chance');
  assert.equal(atLastChance.grinch.eliminatedId, targetGrinch);

  // Grinch fails to guess word -> Guests win
  engine.resolveGrinchLastChance(false);
  const finalHost = engine.getHostState();
  assert.equal(finalHost.grinch.phase, 'finished');
  assert.equal(finalHost.grinch.winner, 'guests');
  assert.deepEqual(new Set(finalHost.grinch.grinchIds), new Set(grinchIds));
});

test('Tie vote enters tie phase and supports revote or grinch_win', () => {
  const { engine, ids } = createPhoneLobby(4);
  engine.startGrinch({ grinchCount: 1, durationSec: 240, showCategory: false, humorMode: 'light' });

  engine.startGrinchVoting();
  engine.castGrinchVote(ids[0], ids[1]);
  engine.castGrinchVote(ids[1], ids[0]);
  engine.castGrinchVote(ids[2], ids[1]);
  engine.castGrinchVote(ids[3], ids[0]);

  assert.equal(engine.getHostState().grinch.phase, 'tie');
  engine.resolveGrinchTie('revote');
  assert.equal(engine.getHostState().grinch.phase, 'voting');
  assert.equal(Object.keys(engine.getHostState().grinch.votedMap).length, 0);
});
