// Crisp custom vector SVG icons — zero OS emojis!

export function renderDieSvg(value = 5, size = 40) {
  const pipsMap = {
    1: [[50, 50]],
    2: [[28, 28], [72, 72]],
    3: [[28, 28], [50, 50], [72, 72]],
    4: [[28, 28], [72, 28], [28, 72], [72, 72]],
    5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
    6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
  };
  const pips = pipsMap[value] || pipsMap[5];
  const pipsSvg = pips
    .map(
      ([cx, cy]) =>
        `<circle cx="${cx}" cy="${cy}" r="8.5" fill="#4c230d" /><circle cx="${cx - 1.5}" cy="${cy - 1.5}" r="2.2" fill="#9e582a" opacity="0.55" />`
    )
    .join('');

  return `
    <svg class="dice-svg" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="dieFaceGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fffdf2" />
          <stop offset="65%" stop-color="#fae9be" />
          <stop offset="100%" stop-color="#e5be6a" />
        </linearGradient>
      </defs>
      <rect x="7" y="10" width="86" height="86" rx="20" fill="#a86d10" />
      <rect x="7" y="5" width="86" height="86" rx="20" fill="url(#dieFaceGrad)" stroke="#743b19" stroke-width="5" />
      <rect x="13" y="11" width="74" height="74" rx="14" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="2.5" />
      ${pipsSvg}
    </svg>
  `;
}

// Inline SVG paths centered around (0, 0) for SVG map tiles
export function renderMapTileGlyph(type, strokeColor = '#fffaf0') {
  switch (type) {
    case 'start':
      return `<path d="M0-11 L3-3 L11-3 L4.5 2 L7 10 L0 5.2 L-7 10 L-4.5 2 L-11-3 L-3-3 Z" fill="#f5be36" stroke="#4c230d" stroke-width="1.4" />`;
    case 'finish':
      return `<circle cx="0" cy="-2" r="10.5" fill="none" stroke="${strokeColor}" stroke-width="2.2" />
              <path d="M0-8 L0-2 L4.5 0.5" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round" />`;
    case 'crocodile':
      // Theatre mask / mime silhouette
      return `<path d="M-9-7 C-4-10 4-10 9-7 L8 2 C7 8 0 11 0 11 C0 11 -7 8 -8 2 Z" fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linejoin="round"/>
              <circle cx="-3.5" cy="-1.5" r="1.4" fill="${strokeColor}"/>
              <circle cx="3.5" cy="-1.5" r="1.4" fill="${strokeColor}"/>
              <path d="M-3.5 3.5 Q0 6.5 3.5 3.5" fill="none" stroke="${strokeColor}" stroke-width="1.8" stroke-linecap="round"/>`;
    case 'fant':
      // Star-sparkle badge
      return `<path d="M0-10 L2.6-2.6 L10 0 L2.6 2.6 L0 10 L-2.6 2.6 L-10 0 L-2.6-2.6 Z" fill="${strokeColor}"/>`;
    case 'sabotage':
      // Crossed swap arrows / card chaos
      return `<path d="M-8-4 L6-4 M3-8 L7-4 L3 0 M8 4 L-6 4 M-3 0 L-7 4 L-3 8" fill="none" stroke="${strokeColor}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'blitz':
      // Crisp lightning bolt
      return `<path d="M1.5-10 L-7 1 L-0.5 1 L-2 10 L7-1 L0.5-1 Z" fill="${strokeColor}"/>`;
    case 'bonus':
      // Crisp wrapped gift box
      return `<rect x="-8.5" y="-4.5" width="17" height="13" rx="2" fill="none" stroke="${strokeColor}" stroke-width="2"/>
              <line x1="0" y1="-4.5" x2="0" y2="8.5" stroke="${strokeColor}" stroke-width="2"/>
              <line x1="-8.5" y1="1.5" x2="8.5" y2="1.5" stroke="${strokeColor}" stroke-width="2"/>
              <path d="M0-4.5 C-2-9 -7-9 -5-4.5 M0-4.5 C2-9 7-9 5-4.5" fill="none" stroke="${strokeColor}" stroke-width="1.8" stroke-linecap="round"/>`;
    case 'rest':
      // Crisp champagne glass / toast
      return `<path d="M-5-9 L5-9 L3.5-1 C3 2 0 3 0 3 C0 3 -3 2 -3.5-1 Z M0 3 L0 9 M-4.5 9 L4.5 9" fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
    default:
      return `<circle cx="0" cy="0" r="4" fill="${strokeColor}"/>`;
  }
}

export function renderUiIcon(name, size = 16) {
  const paths = {
    soundOn: '<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
    soundOff: '<path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>',
    home: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    skip: '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.5 15a9 9 0 1 1-2.1-9.4L23 10"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/>',
    shield: '<path d="M12 2L4 5v6c0 5.5 3.4 10.3 8 11.8 4.6-1.5 8-6.3 8-11.8V5l-8-3z"/>',
    snow: '<line x1="12" y1="2" x2="12" y2="22"/><line x1="4" y1="7" x2="20" y2="17"/><line x1="20" y1="7" x2="4" y2="17"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}
