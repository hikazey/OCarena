// Draws one fingering as an SVG, in any layout the instrument defines.

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

export function renderDiagram(instrument, layoutId, fingering, label) {
  const layout = instrument.layouts[layoutId];
  const svg = el('svg', { viewBox: layout.viewBox, class: `diagram diagram-${layoutId}`, role: 'img' });

  const title = el('title');
  title.textContent = describe(instrument, fingering, label);
  svg.append(title);

  for (const part of layout.parts || []) svg.append(el('path', { d: part.d, class: part.class }));

  for (const hole of instrument.holes) {
    const pos = layout.holes[hole.id];
    if (!pos) continue;
    const state = fingering.state[hole.id];
    const cls = `hole kind-${hole.kind} ${state}`;
    svg.append(el('circle', { cx: pos.x, cy: pos.y, r: pos.r, class: cls }));
    if (state === 'half') {
      // Fill the lower half.
      const { x, y, r } = pos;
      svg.append(el('path', { d: `M${x - r},${y} A${r},${r} 0 0 0 ${x + r},${y} Z`, class: 'half-fill' }));
    }
  }
  return svg;
}

function describe(instrument, fingering, label) {
  const by = s => instrument.holes.filter(h => fingering.state[h.id] === s).map(h => h.label);
  const closed = by('closed');
  const half = by('half');
  let text = `${label}: `;
  text += closed.length ? `cover ${closed.join(', ')}` : 'all holes open';
  if (half.length) text += `; half-cover ${half.join(', ')}`;
  if (fingering.note) text += `. ${fingering.note}`;
  return text;
}
