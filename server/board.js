export const VALID_BOARD_LENGTHS = [30, 60, 90];

const TILE_COLORS = ['spruce', 'crimson', 'gold', 'mint'];

const TILE_META = {
  start: { label: 'Старт', icon: '🎄' },
  finish: { label: '00:00', icon: '🕰️' },
  crocodile: { label: 'Крокодил', icon: '🎭' },
  fant: { label: 'Фант', icon: '🎲' },
  sabotage: { label: 'Подстава', icon: '🃏' },
  blitz: { label: 'Блиц', icon: '⚡' },
  bonus: { label: 'Подарок', icon: '🎁' },
  rest: { label: 'Тост', icon: '🥂' },
};

// Balanced festive pattern with natural breathers (no two identical types adjacent)
const BASE_PATTERN = [
  'fant',
  'crocodile',
  'rest',
  'sabotage',
  'blitz',
  'fant',
  'bonus',
  'crocodile',
  'sabotage',
  'rest',
  'fant',
  'crocodile',
  'blitz',
  'sabotage',
  'bonus',
  'rest',
  'fant',
  'crocodile',
  'sabotage',
  'blitz',
];

export function generateBoard(length = 60) {
  if (!VALID_BOARD_LENGTHS.includes(length)) {
    throw new Error(`Unsupported board length: ${length}. Allowed: ${VALID_BOARD_LENGTHS.join(', ')}`);
  }

  const tiles = [
    {
      index: 0,
      type: 'start',
      color: 'mint',
      label: TILE_META.start.label,
      icon: TILE_META.start.icon,
    },
  ];

  for (let i = 1; i < length; i++) {
    const type = BASE_PATTERN[(i - 1) % BASE_PATTERN.length];
    const color = TILE_COLORS[(i - 1) % TILE_COLORS.length];
    tiles.push({
      index: i,
      type,
      color,
      label: TILE_META[type].label,
      icon: TILE_META[type].icon,
    });
  }

  tiles.push({
    index: length,
    type: 'finish',
    color: 'crimson',
    label: TILE_META.finish.label,
    icon: TILE_META.finish.icon,
  });

  return tiles;
}
