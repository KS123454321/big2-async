const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const SUITS = [
  { symbol: '♣', color: 'black', name: '梅花' },
  { symbol: '♦', color: 'red', name: '方塊' },
  { symbol: '♥', color: 'red', name: '紅心' },
  { symbol: '♠', color: 'black', name: '黑桃' }
];

const PLAY_TYPE_NAMES = {
  single: '單張',
  pair: '對子',
  triple: '三條',
  straight: '順子',
  full_house: '葫蘆',
  four_of_a_kind: '鐵支',
  straight_flush: '同花順'
};

export function decodeCard(code) {
  const rankIdx = Math.floor(code / 4);
  const suitIdx = code % 4;
  return {
    code,
    rank: RANKS[rankIdx],
    suit: SUITS[suitIdx].symbol,
    color: SUITS[suitIdx].color,
    label: `${SUITS[suitIdx].name}${RANKS[rankIdx]}`
  };
}

export function formatPlayType(type) {
  return PLAY_TYPE_NAMES[type] || '';
}

export function createCardElement(code, { selectable = false, selected = false, onToggle = null } = {}) {
  const info = decodeCard(code);
  const el = document.createElement('div');
  el.className = `poker-card ${info.color}${selected ? ' selected' : ''}`;
  el.dataset.code = code;
  el.innerHTML = `
    <div>
      <div class="card-rank">${info.rank}</div>
      <div class="card-suit-small">${info.suit}</div>
    </div>
    <div class="card-suit-center">${info.suit}</div>
  `;

  if (selectable && onToggle) {
    el.addEventListener('click', () => onToggle(code, el));
  }
  return el;
}