// Small SVG note and rest symbols, so durations look the same in every browser
// and in print (Unicode music symbols fall back to colour emoji fonts on some systems).

const NS = 'http://www.w3.org/2000/svg';

const HEAD = 'M2.2,19.6 c0,-2 2.4,-3.9 4.9,-3.9 c1.7,0 2.7,0.9 2.7,2.1 c0,2 -2.4,3.9 -4.9,3.9 c-1.7,0 -2.7,-0.9 -2.7,-2.1 z';
const HOLLOW = 'M3.6,20.6 c0.6,0.5 2.9,-0.6 4.1,-1.6 c1.2,-1 1.6,-2.3 1,-2.8 c-0.6,-0.5 -2.9,0.6 -4.1,1.6 c-1.2,1 -1.6,2.3 -1,2.8 z';
const FLAG = y => `M9.3,${y} c0.4,3.2 5,4.4 3.9,9.4 c-0.1,-3.2 -2.2,-4.6 -3.9,-5 z`;

const NOTE = {
  w: { head: 'hollow', stem: false, flags: 0 },
  h: { head: 'hollow', stem: true, flags: 0 },
  q: { head: 'filled', stem: true, flags: 0 },
  e: { head: 'filled', stem: true, flags: 1 },
  s: { head: 'filled', stem: true, flags: 2 },
  x: { head: 'filled', stem: true, flags: 3 },
};

const REST = {
  w: '<line x1="2" y1="9" x2="14" y2="9" class="staff"/><rect x="4.5" y="9" width="7" height="3.2"/>',
  h: '<line x1="2" y1="13" x2="14" y2="13" class="staff"/><rect x="4.5" y="9.8" width="7" height="3.2"/>',
  q: '<path d="M6.2,3.5 L10.2,8.6 L7.4,12 L10.4,16 C7.6,14.9 5.9,16.6 8.4,20.5 C4.6,18.2 5.6,13.9 8,14.6 L5.5,11.6 L8.3,8.2 Z"/>',
  e: '<circle cx="6.3" cy="9" r="1.9"/><path d="M6.6,10.8 C8.2,11 9.9,10.2 11,8.4 L7.6,20.5" class="stroke"/>',
  s: '<circle cx="7.3" cy="6.8" r="1.8"/><circle cx="5.8" cy="11.6" r="1.8"/>' +
     '<path d="M7.6,8.5 C9.2,8.7 10.8,7.9 12,6.2 L7.8,21 M6.1,13.3 C7.7,13.5 9.3,12.7 10.5,11.2" class="stroke"/>',
  x: '<circle cx="8.3" cy="4.6" r="1.7"/><circle cx="7" cy="9.1" r="1.7"/><circle cx="5.7" cy="13.6" r="1.7"/>' +
     '<path d="M8.6,6.2 C10,6.4 11.5,5.6 12.6,4 L7.8,21.5 M7.3,10.7 C8.7,10.9 10.2,10.1 11.3,8.6 M6,15.2 C7.4,15.4 8.9,14.6 10,13.1" class="stroke"/>',
};

export function durationGlyph(token, isRest) {
  const letter = token[0];
  const dotted = token[1] === '.';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 18 24');
  svg.setAttribute('class', 'glyph');
  svg.setAttribute('aria-hidden', 'true');

  let body;
  if (isRest) {
    body = REST[letter];
  } else {
    const n = NOTE[letter];
    body = `<path d="${HEAD}"/>`;
    if (n.head === 'hollow') body += `<path d="${HOLLOW}" class="cut"/>`;
    if (n.stem) body += '<line x1="9.3" y1="18.4" x2="9.3" y2="3" class="stem"/>';
    for (let i = 0; i < n.flags; i++) body += `<path d="${FLAG(3 + i * 4)}"/>`;
  }
  if (dotted) body += `<circle cx="15.5" cy="${isRest ? 12 : 19}" r="1.4"/>`;
  if (token[1] === 't') body += '<text x="14" y="23" class="triplet">3</text>';
  svg.innerHTML = body;
  return svg;
}
