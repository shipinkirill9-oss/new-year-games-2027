import test from 'node:test';
import assert from 'node:assert/strict';
import { generateBoard, VALID_BOARD_LENGTHS } from '../server/board.js';
import {
  AVATARS,
  CROCODILE_DECKS,
  FANT_DECKS,
  SABOTAGE_CARDS,
  BLITZ_QUESTIONS,
  GRINCH_WORDS,
  createDeckDrawer,
} from '../server/decks.js';

test('generateBoard supports 30, 60, and 90 tiles with valid structure', () => {
  assert.deepEqual(VALID_BOARD_LENGTHS, [30, 60, 90]);

  for (const length of VALID_BOARD_LENGTHS) {
    const board = generateBoard(length);
    assert.equal(board.length, length + 1);
    assert.equal(board[0].index, 0);
    assert.equal(board[0].type, 'start');
    assert.equal(board[length].index, length);
    assert.equal(board[length].type, 'finish');

    const validColors = new Set(['spruce', 'crimson', 'gold', 'mint']);
    const validTypes = new Set(['crocodile', 'fant', 'sabotage', 'blitz', 'bonus', 'rest']);

    for (let i = 1; i < length; i++) {
      assert.equal(board[i].index, i);
      assert.ok(validTypes.has(board[i].type), `unexpected type ${board[i].type}`);
      assert.ok(validColors.has(board[i].color), `unexpected color ${board[i].color}`);
      assert.notEqual(
        board[i].type,
        board[i - 1].type,
        `adjacent identical tile type at ${i}: ${board[i].type}`
      );
    }
  }
});

test('generateBoard rejects unsupported lengths', () => {
  assert.throws(() => generateBoard(45));
});

test('decks meet size requirements and married-couple guardrails', () => {
  assert.ok(AVATARS.length >= 8);
  assert.ok(CROCODILE_DECKS.light.length >= 35);
  assert.ok(CROCODILE_DECKS.adult.length >= 35);
  assert.ok(FANT_DECKS.light.length >= 35);
  assert.ok(FANT_DECKS.adult.length >= 35);
  assert.ok(SABOTAGE_CARDS.length >= 14);
  assert.ok(BLITZ_QUESTIONS.length >= 35);
  assert.ok(GRINCH_WORDS.light.length >= 40);
  assert.ok(GRINCH_WORDS.adult.length >= 30);

  // Guardrails: no flirting, no gallery/photo reveals, no embarrassing confessions
  const forbiddenPatterns = [/галере/i, /переписк/i, /флирт/i, /соблазн/i, /стыдно/i, /бывш/i];
  for (const card of [...FANT_DECKS.light, ...FANT_DECKS.adult]) {
    for (const pattern of forbiddenPatterns) {
      assert.equal(pattern.test(card), false, `Forbidden pattern ${pattern} in fant: ${card}`);
    }
  }
});

test('createDeckDrawer deals all items without repeats before reshuffling', () => {
  const items = ['a', 'b', 'c', 'd', 'e'];
  const draw = createDeckDrawer(items);
  const firstPass = new Set();
  for (let i = 0; i < items.length; i++) {
    firstPass.add(draw());
  }
  assert.equal(firstPass.size, items.length);
  // Drawing again still returns a valid item
  assert.ok(items.includes(draw()));
});
