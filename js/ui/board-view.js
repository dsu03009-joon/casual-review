// Draws one board: rows of boxes, grouped slots, and SVG arrows between boxes.
import { isEasy } from '../logic/board.js';

export function cellDisplay(board, nodeId, view) {
  const card = board.nodes[nodeId]?.card ?? '';
  const blank = !!view.settings?.blanks?.[nodeId];
  if (view.role === 'admin') {
    return { text: card, state: blank ? 'blank' : 'shown', badge: blank ? (isEasy(board, nodeId, view.settings.blanks) ? '쉬움' : '어려움') : null };
  }
  if (!blank) return { text: card, state: 'shown', badge: null };
  const team = view.team;
  if (team?.cells?.[nodeId]) return { text: card, state: 'locked', badge: null };
  if (team?.pending?.nodeId === nodeId) return { text: card, state: 'pending', badge: null };
  if (view.ended) return { text: card, state: 'revealed', badge: null };
  if (view.flashNodeId === nodeId) return { text: '', state: 'wrong-flash', badge: null };
  return { text: '', state: 'blank', badge: null };
}

export function studentTexts(board, view) {
  const texts = [board.title];
  for (const row of board.rows) {
    for (const item of row) {
      if (item.label) texts.push(item.label);
      if (item.node) texts.push(cellDisplay(board, item.node, view).text);
      if (item.group) {
        if (item.group.owner) texts.push(cellDisplay(board, item.group.owner, view).text);
        for (const slot of item.group.slots) texts.push(slot.label, cellDisplay(board, slot.node, view).text);
      }
    }
  }
  for (const a of board.arrows) if (a.kind !== 'flow') texts.push(a.id);
  return texts.filter(Boolean);
}

// ---------- DOM ----------

const SVG = 'http://www.w3.org/2000/svg';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function cellEl(board, nodeId, view, handlers) {
  const d = cellDisplay(board, nodeId, view);
  const c = el('div', `cell ${d.state}`);
  c.dataset.node = nodeId;
  if (view.selected === nodeId) c.classList.add('selected');
  if (view.highlight?.includes(nodeId)) c.classList.add('highlight');
  c.appendChild(el('span', 'cell-text', d.text || ' '));
  if (d.badge) c.appendChild(el('span', `badge ${d.badge === '쉬움' ? 'easy' : 'hard'}`, d.badge));
  if (handlers.onCell) {
    c.classList.add('clickable');
    c.addEventListener('click', () => handlers.onCell(nodeId));
  }
  return c;
}

export function renderBoard(container, board, view, handlers = {}) {
  container.innerHTML = '';
  const wrap = el('div', 'board');
  wrap.appendChild(el('h2', 'board-title', board.title));
  const notesByRow = {};
  if (view.role === 'admin') for (const n of board.teacherNotes ?? []) (notesByRow[n.row] ??= []).push(n.text);

  board.rows.forEach((row, i) => {
    const r = el('div', 'row');
    for (const item of row) {
      if (item.label) r.appendChild(el('div', 'row-label', item.label));
      if (item.node) r.appendChild(cellEl(board, item.node, view, handlers));
      if (item.group) {
        const g = el('div', 'group');
        if (item.group.owner) g.appendChild(cellEl(board, item.group.owner, view, handlers));
        const slots = el('div', 'slots');
        for (const s of item.group.slots) {
          const slot = el('div', 'slot');
          slot.appendChild(el('div', 'slot-label', s.label));
          slot.appendChild(cellEl(board, s.node, view, handlers));
          slots.appendChild(slot);
        }
        g.appendChild(slots);
        r.appendChild(g);
      }
    }
    wrap.appendChild(r);
    for (const text of notesByRow[i] ?? []) wrap.appendChild(el('div', 'teacher-note', text));
  });

  const lines = document.createElementNS(SVG, 'svg');
  lines.classList.add('arrows', 'lines');
  const labels = document.createElementNS(SVG, 'svg');
  labels.classList.add('arrows', 'labels');
  wrap.prepend(lines);
  wrap.appendChild(labels);
  container.appendChild(wrap);

  const draw = () => drawArrows(wrap, lines, labels, board, view, handlers);
  requestAnimationFrame(draw);
  if (container._arrowResize) window.removeEventListener('resize', container._arrowResize);
  container._arrowResize = draw;
  window.addEventListener('resize', draw);
}

function edgePoint(rect, toward) {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const sx = dx === 0 ? Infinity : rect.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : rect.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function drawArrows(wrap, svg, labelSvg, board, view, handlers) {
  const base = wrap.getBoundingClientRect();
  for (const s of [svg, labelSvg]) {
    s.setAttribute('width', wrap.scrollWidth);
    s.setAttribute('height', wrap.scrollHeight);
  }
  labelSvg.innerHTML = '';
  const cellRects = [...wrap.querySelectorAll('.cell')].map((c) => {
    const r = c.getBoundingClientRect();
    return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
  });
  const placed = [];
  svg.innerHTML =
    '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#333"/></marker></defs>';
  const rectOf = (id) => {
    const c = wrap.querySelector(`.cell[data-node="${CSS.escape(id)}"]`);
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
  };
  for (const a of board.arrows) {
    const to = rectOf(a.to);
    if (!to) continue;
    const toCenter = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
    let seg = null;
    for (const f of a.from) {
      const from = rectOf(f);
      if (!from) continue;
      const fromCenter = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
      const p1 = edgePoint(from, toCenter);
      const p2 = edgePoint(to, fromCenter);
      const line = document.createElementNS(SVG, 'line');
      line.setAttribute('x1', p1.x);
      line.setAttribute('y1', p1.y);
      line.setAttribute('x2', p2.x);
      line.setAttribute('y2', p2.y);
      line.setAttribute('class', `arrow ${a.kind}`);
      line.setAttribute('marker-end', 'url(#ah)');
      svg.appendChild(line);
      seg ??= { p1, p2 };
    }
    if (!seg || a.kind === 'flow') continue;
    const why = !!view.settings?.why?.[a.id];
    const g = document.createElementNS(SVG, 'g');
    g.setAttribute('class', `arrow-label${why ? ' why' : ''}${handlers.onArrow ? ' clickable' : ''}`);
    const label = why ? `${a.id} ?` : a.id;
    const w = 10 + label.length * 8;
    // put the label where it covers no box and no other label, trying the middle first
    let mid = null;
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.5]) {
      const c = { x: seg.p1.x + (seg.p2.x - seg.p1.x) * t, y: seg.p1.y + (seg.p2.y - seg.p1.y) * t };
      const box = { x: c.x - w / 2, y: c.y - 10, w, h: 20 };
      mid = c;
      if (!cellRects.some((r) => overlaps(r, box)) && !placed.some((r) => overlaps(r, box))) break;
    }
    placed.push({ x: mid.x - w / 2, y: mid.y - 10, w, h: 20 });
    const bg = document.createElementNS(SVG, 'rect');
    bg.setAttribute('x', mid.x - w / 2);
    bg.setAttribute('y', mid.y - 10);
    bg.setAttribute('width', w);
    bg.setAttribute('height', 20);
    bg.setAttribute('rx', 4);
    const t = document.createElementNS(SVG, 'text');
    t.setAttribute('x', mid.x);
    t.setAttribute('y', mid.y + 4);
    t.setAttribute('text-anchor', 'middle');
    t.textContent = label;
    g.append(bg, t);
    if (handlers.onArrow) g.addEventListener('click', () => handlers.onArrow(a.id));
    labelSvg.appendChild(g);
  }
}
