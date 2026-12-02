// Draws one board: rows of boxes, grouped slots, and SVG arrows between boxes.
import { isEasy } from '../logic/board.js';
import { lineColor, inkOn } from './colors.js';

export function cellDisplay(board, nodeId, view) {
  const card = board.nodes[nodeId]?.card ?? '';
  const blank = !!view.settings?.blanks?.[nodeId];
  if (view.role === 'summary') {
    // 활동이 끝난 뒤 보는 시대 노선도: 모든 칸을 보여 주고, 원하면 놓친 칸을 표시해요.
    const missed = !!view.missed?.[nodeId];
    if (missed && view.showMissed) return { text: card, state: 'missed', badge: '놓침' };
    return { text: card, state: blank && !missed ? 'locked' : 'shown', badge: null };
  }
  if (view.role === 'admin') {
    return { text: card, state: blank ? 'blank' : 'shown', badge: blank ? (isEasy(board, nodeId, view.settings.blanks) ? '쉬움' : '어려움') : null };
  }
  if (!blank) return { text: card, state: 'shown', badge: null };
  if (view.placements) {
    // 개인전: own placements; answers only after the end
    const placed = view.placements[nodeId];
    const placedText = placed ? board.nodes[placed]?.card ?? '' : '';
    if (view.ended && view.soloResult) {
      if (view.soloResult.cells?.[nodeId]?.cardCorrect) return { text: card, state: 'locked', badge: null };
      if (placed) return { text: `${placedText} → 정답: ${card}`, state: 'wrong-final', badge: null };
      return { text: `정답: ${card}`, state: 'revealed', badge: null };
    }
    return placed ? { text: placedText, state: 'placed', badge: null } : { text: '', state: 'blank', badge: null };
  }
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
const BADGE_CLASS = { 쉬움: 'easy', 어려움: 'hard', 놓침: 'missed' };
const FLOW_COLOR = '#8C877C';
let boardSerial = 0;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function cellEl(board, nodeId, view, handlers, color) {
  const d = cellDisplay(board, nodeId, view);
  const c = el('div', `cell ${d.state}`);
  c.dataset.node = nodeId;
  c.style.setProperty('--line', color);
  if (view.selected === nodeId) c.classList.add('selected');
  if (view.highlight?.includes(nodeId)) c.classList.add('highlight');
  c.appendChild(el('span', 'cell-text', d.text || ' '));
  const detail = board.nodes[nodeId]?.detail;
  if (view.showDetail && detail) c.appendChild(el('span', 'cell-detail', detail));
  if (d.badge) c.appendChild(el('span', `badge ${BADGE_CLASS[d.badge] ?? ''}`, d.badge));
  if (handlers.onCell) {
    c.classList.add('clickable');
    c.addEventListener('click', () => handlers.onCell(nodeId));
  }
  return c;
}

// 구역(줄 이름: 오리엔트, 그리스 / 왕정, 공화정, 제정 …)마다 노선 색을 하나씩 정해요.
export function sectionColors(board) {
  const colors = {};
  const rowColor = [];
  boardSections(board).forEach((sec, i) => {
    const color = lineColor(i);
    sec.color = color;
    for (const r of sec.rows) rowColor[r] = color;
    for (const col of sec.columns) {
      for (const item of col.items) {
        if (item.node) colors[item.node] = color;
        if (item.group) {
          if (item.group.owner) colors[item.group.owner] = color;
          for (const sl of item.group.slots) colors[sl.node] = color;
        }
      }
    }
  });
  return { colors, rowColor };
}

// 도식 데이터의 줄(rows)을 왼쪽→오른쪽 기둥으로 바꿔요.
// 이름표 줄(label)이 나오면 새 구역(시기)이 시작돼요. 이름표가 연달아 나오면 하나로 합쳐요.
export function boardSections(board) {
  const sections = [];
  let current = null;
  let pending = [];
  board.rows.forEach((row, i) => {
    const labels = row.filter((item) => item.label).map((item) => item.label);
    const items = row.filter((item) => !item.label);
    if (labels.length) pending.push({ label: labels, row: i });
    if (!items.length) return;
    if (pending.length || !current) {
      const parts = pending.flatMap((p) => p.label);
      current = { label: parts.join(' · '), parts, rowIndex: i, rows: pending.map((p) => p.row), columns: [] };
      sections.push(current);
      pending = [];
    }
    current.rows.push(i);
    current.columns.push({ rowIndex: i, items });
  });
  if (pending.length) sections.push({ label: pending.flatMap((p) => p.label).join(' · '), parts: pending.flatMap((p) => p.label), rowIndex: board.rows.length - 1, rows: pending.map((p) => p.row), columns: [] });
  // 이름표 없이 시작하는 앞부분은 첫 역(칸) 이름으로 불러요.
  if (sections.length > 1) {
    for (const sec of sections) {
      if (sec.label) continue;
      const first = sec.columns[0]?.items[0];
      const id = first?.node ?? first?.group?.owner ?? first?.group?.slots[0]?.node;
      sec.stopLabel = board.nodes[id]?.card ?? '처음';
    }
  }
  return sections;
}

const SCROLL_ICON = (dir) => `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="${dir < 0 ? 'M11.5 3L5.5 9l6 6' : 'M6.5 3l6 6-6 6'}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export function renderBoard(container, board, view, handlers = {}) {
  // 다시 그려도 보고 있던 위치를 그대로 지켜요.
  const old = container.querySelector('.board-scroll');
  const keep = old ? { left: old.scrollLeft, top: old.scrollTop } : container._scrollKeep;
  container.innerHTML = '';
  const wrap = el('div', 'board');
  if (view.compact) wrap.classList.add('compact');
  const { colors } = sectionColors(board);
  const sections = boardSections(board);
  const notesByRow = {};
  if (view.role === 'admin') for (const n of board.teacherNotes ?? []) (notesByRow[n.row] ??= []).push(n.text);

  // 위: 도식 이름, 시기 바로 가기, 좌우 이동 버튼
  const nav = el('div', 'board-nav');
  if (!view.hideTitle) nav.appendChild(el('h2', 'board-title', board.title));
  const stops = el('div', 'era-stops');
  nav.appendChild(stops);
  const prev = el('button', 'icon-btn scroll-btn');
  prev.type = 'button';
  prev.setAttribute('aria-label', '왼쪽으로');
  prev.innerHTML = SCROLL_ICON(-1);
  const next = el('button', 'icon-btn scroll-btn');
  next.type = 'button';
  next.setAttribute('aria-label', '오른쪽으로');
  next.innerHTML = SCROLL_ICON(1);
  nav.append(prev, next);
  wrap.appendChild(nav);

  const scroller = el('div', 'board-scroll');
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'region');
  scroller.setAttribute('aria-label', `${board.title} 도식 (옆으로 넘겨 보세요)`);
  const track = el('div', 'board-track');
  scroller.appendChild(track);
  wrap.appendChild(scroller);

  const sectionEls = [];
  sections.forEach((sec, si) => {
    const color = lineColor(si);
    const box = el('section', 'era');
    box.style.setProperty('--line', color);
    if (sec.label || sec.stopLabel) {
      if (!sec.label) box.classList.add('plain');
      if (sec.label) {
        const head = el('div', 'era-head');
        // '고대 — 로마 · 왕정'처럼 이어 붙은 이름은 앞부분을 작게, 끝부분을 크게 적어요.
        const name = el('span', 'era-name');
        if (sec.parts.length > 1) name.appendChild(el('small', 'era-parent', sec.parts.slice(0, -1).join(' · ')));
        name.appendChild(document.createTextNode(sec.parts[sec.parts.length - 1]));
        head.appendChild(name);
        box.appendChild(head);
      }
      const stop = el('button', 'era-stop');
      stop.type = 'button';
      stop.style.setProperty('--line', color);
      stop.appendChild(el('i'));
      if (sec.parts?.length > 1) stop.appendChild(el('small', 'era-parent', sec.parts.slice(0, -1).join(' · ')));
      stop.appendChild(document.createTextNode(sec.label ? sec.parts[sec.parts.length - 1] : sec.stopLabel));
      stop.setAttribute('aria-label', sec.label || sec.stopLabel);
      stop.addEventListener('click', () => {
        scroller.scrollTo({ left: box.offsetLeft - 8, behavior: 'smooth' });
      });
      stops.appendChild(stop);
      sectionEls.push({ box, stop });
    }
    const cols = el('div', 'era-cols');
    for (const col of sec.columns) {
      const c = el('div', 'col');
      for (const item of col.items) {
        if (item.node) c.appendChild(cellEl(board, item.node, view, handlers, colors[item.node]));
        if (item.group) {
          const g = el('div', 'group');
          if (item.group.owner) g.appendChild(cellEl(board, item.group.owner, view, handlers, colors[item.group.owner]));
          const slots = el('div', item.group.slots.length > 3 ? 'slots many' : 'slots');
          for (const s of item.group.slots) {
            const slot = el('div', 'slot');
            slot.appendChild(el('div', 'slot-label', s.label));
            slot.appendChild(cellEl(board, s.node, view, handlers, colors[s.node]));
            slots.appendChild(slot);
          }
          g.appendChild(slots);
          c.appendChild(g);
        }
      }
      for (const text of notesByRow[col.rowIndex] ?? []) c.appendChild(el('div', 'teacher-note', text));
      cols.appendChild(c);
    }
    box.appendChild(cols);
    track.appendChild(box);
  });
  if (!sectionEls.length) stops.remove();

  const lines = document.createElementNS(SVG, 'svg');
  lines.classList.add('arrows', 'lines');
  lines.setAttribute('aria-hidden', 'true');
  const labels = document.createElementNS(SVG, 'svg');
  labels.classList.add('arrows', 'labels');
  track.prepend(lines);
  track.appendChild(labels);
  container.appendChild(wrap);

  // 좌우 이동: 버튼, 마우스 휠, 지금 보고 있는 시기 표시
  const page = (dir) => scroller.scrollBy({ left: dir * scroller.clientWidth * 0.8, behavior: 'smooth' });
  prev.addEventListener('click', () => page(-1));
  next.addEventListener('click', () => page(1));
  scroller.addEventListener('wheel', (e) => {
    if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    if (scroller.scrollWidth <= scroller.clientWidth) return;
    if (scroller.scrollHeight > scroller.clientHeight + 4 && !e.shiftKey) return;
    scroller.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  let lastActive = null;
  const update = () => {
    const x = scroller.scrollLeft;
    prev.disabled = x <= 2;
    next.disabled = x + scroller.clientWidth >= scroller.scrollWidth - 2;
    let active = sectionEls[0];
    for (const s of sectionEls) if (s.box.offsetLeft - 40 <= x) active = s;
    for (const s of sectionEls) s.stop.setAttribute('aria-current', String(s === active));
    // 시기 버튼 줄이 길면 지금 시기 버튼이 보이게 옆으로 맞춰요.
    if (active && active !== lastActive) {
      lastActive = active;
      const st = active.stop;
      if (st.offsetLeft < stops.scrollLeft || st.offsetLeft + st.offsetWidth > stops.scrollLeft + stops.clientWidth) {
        stops.scrollLeft = st.offsetLeft - 24;
      }
    }
    container._scrollKeep = { left: scroller.scrollLeft, top: scroller.scrollTop };
  };
  scroller.addEventListener('scroll', update, { passive: true });

  const serial = ++boardSerial;
  const draw = () => {
    drawArrows(track, lines, labels, board, view, handlers, colors, serial);
    update();
  };
  if (keep) {
    scroller.scrollLeft = keep.left;
    scroller.scrollTop = keep.top;
  }
  requestAnimationFrame(() => {
    if (keep) {
      scroller.scrollLeft = keep.left;
      scroller.scrollTop = keep.top;
    }
    draw();
  });
  if (container._arrowResize) window.removeEventListener('resize', container._arrowResize);
  container._arrowResize = draw;
  window.addEventListener('resize', draw);
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// 선분 하나가 상자를 지나가는지 (가로·세로 선만 있어요)
function segmentHits(p, q, r, pad = 3) {
  const x1 = Math.min(p.x, q.x);
  const x2 = Math.max(p.x, q.x);
  const y1 = Math.min(p.y, q.y);
  const y2 = Math.max(p.y, q.y);
  return x1 < r.x + r.w - pad && x2 > r.x + pad && y1 < r.y + r.h - pad && y2 > r.y + pad;
}
const pathHits = (pts, boxes) => boxes.some((r) => pts.some((p, i) => i > 0 && segmentHits(pts[i - 1], p, r)));

// 두 칸을 직각으로 꺾이는 선으로 이어요. 도식은 왼쪽에서 오른쪽으로 흘러요.
// exit: 출발 칸이 든 묶음 상자 (선이 묶음 밖에서 시작해요), midX: 여러 칸이 모일 때 꺾는 곳
export function routeArrow(from, to, exit = from, midX = null) {
  const sameCol = from.x < to.x + to.w && to.x < from.x + from.w;
  if (sameCol) {
    const x = (Math.max(from.x, to.x) + Math.min(from.x + from.w, to.x + to.w)) / 2;
    const down = to.y > from.y;
    return [{ x, y: down ? exit.y + exit.h : exit.y }, { x, y: down ? to.y : to.y + to.h }];
  }
  const right = to.x > from.x;
  const fy = from.y + from.h / 2;
  const ty = to.y + to.h / 2;
  const x1 = right ? exit.x + exit.w : exit.x;
  const x2 = right ? to.x : to.x + to.w;
  if (Math.abs(fy - ty) < 1) return [{ x: x1, y: fy }, { x: x2, y: ty }];
  const mid = midX ?? (x1 + x2) / 2;
  return [{ x: x1, y: fy }, { x: mid, y: fy }, { x: mid, y: ty }, { x: x2, y: ty }];
}

function pointAlong(points, t) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const len = Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
    segs.push(len);
    total += len;
  }
  let left = total * t;
  for (let i = 0; i < segs.length; i++) {
    if (left <= segs[i] || i === segs.length - 1) {
      const k = segs[i] ? Math.min(left / segs[i], 1) : 0;
      return { x: points[i].x + (points[i + 1].x - points[i].x) * k, y: points[i].y + (points[i + 1].y - points[i].y) * k };
    }
    left -= segs[i];
  }
  return points[0];
}

function drawArrows(track, svg, labelSvg, board, view, handlers, colors, serial) {
  const base = track.getBoundingClientRect();
  for (const s of [svg, labelSvg]) {
    s.setAttribute('width', track.scrollWidth);
    s.setAttribute('height', track.scrollHeight);
  }
  labelSvg.innerHTML = '';
  svg.innerHTML = '';
  const rel = (node) => {
    const r = node.getBoundingClientRect();
    return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
  };
  const cells = [...track.querySelectorAll('.cell')];
  const cellRects = cells.map(rel);
  const groups = [...track.querySelectorAll('.group')];
  const cellOf = (id) => track.querySelector(`.cell[data-node="${CSS.escape(id)}"]`);
  // 기둥 위쪽 빈 줄: 멀리 건너뛰는 선이 지나가는 길
  const contentTop = Math.min(...[...track.querySelectorAll('.era-cols')].map((c) => rel(c).y));
  const lanes = [];

  const defs = document.createElementNS(SVG, 'defs');
  svg.appendChild(defs);
  const markers = {};
  const markerFor = (color) => {
    if (markers[color]) return markers[color];
    const id = `ah${serial}-${color.slice(1)}`;
    const m = document.createElementNS(SVG, 'marker');
    for (const [k, v] of Object.entries({ id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerUnits: 'userSpaceOnUse', markerWidth: 14, markerHeight: 14, orient: 'auto' })) m.setAttribute(k, v);
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', 'M0 0L10 5L0 10z');
    p.setAttribute('fill', color);
    m.appendChild(p);
    defs.appendChild(m);
    markers[color] = `url(#${id})`;
    return markers[color];
  };

  const placed = [];
  for (const a of board.arrows) {
    const toCell = cellOf(a.to);
    if (!toCell) continue;
    const to = rel(toCell);
    const toGroup = toCell.closest('.group');
    const sources = a.from.map((f) => {
      const c = cellOf(f);
      if (!c) return null;
      const group = c.closest('.group');
      const exit = group && !group.contains(toCell) ? rel(group) : rel(c);
      return { cell: c, group, rect: rel(c), exit };
    }).filter(Boolean);
    if (!sources.length) continue;
    // 지나가면 안 되는 상자: 출발·도착 칸과 그 묶음은 빼요.
    const skip = new Set([toCell, toGroup, ...sources.flatMap((s) => [s.cell, s.group])].filter(Boolean));
    const inSkipped = (node) => [...skip].some((k) => k !== node && k.contains?.(node));
    const obstacles = [
      ...cells.filter((c) => !skip.has(c) && !inSkipped(c)).map(rel),
      ...groups.filter((g) => !skip.has(g) && !inSkipped(g)).map(rel),
    ];
    // 여러 칸에서 한 칸으로 모일 때는 같은 곳에서 꺾어 합쳐요.
    let midX = null;
    if (sources.length > 1 && sources.every((s) => to.x > s.exit.x + s.exit.w)) {
      midX = (Math.max(...sources.map((s) => s.exit.x + s.exit.w)) + to.x) / 2;
    }
    const color = a.kind === 'flow' ? FLOW_COLOR : (colors[a.to] ?? '#222222');
    let first = null;
    for (const s of sources) {
      let pts = routeArrow(s.rect, to, s.exit, midX);
      if (!pts) continue;
      if (pathHits(pts, obstacles)) {
        // 중간에 다른 칸이 있으면 기둥 위의 빈 줄로 돌아가요. 같은 칸에서 나가는 선은 같은 줄을 나눠 써요.
        const fx = s.rect.x + s.rect.w / 2;
        const tx = to.x + to.w / 2;
        const lo = Math.min(fx, tx) - 12;
        const hi = Math.max(fx, tx) + 12;
        let k = 0;
        const shared = lanes.find((l) => l.from === s.cell);
        if (shared) k = shared.k;
        else while (lanes.some((l) => l.k === k && l.lo < hi && lo < l.hi)) k += 1;
        lanes.push({ k, lo, hi, from: s.cell });
        const y = contentTop - 12 - k * 12;
        pts = [{ x: fx, y: s.exit.y }, { x: fx, y }, { x: tx, y }, { x: tx, y: to.y }];
      }
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' '));
      path.setAttribute('class', `arrow ${a.kind}`);
      path.setAttribute('stroke', color);
      path.setAttribute('marker-end', markerFor(color));
      svg.appendChild(path);
      first ??= pts;
    }
    if (!first || a.kind === 'flow') continue;
    const why = !!view.settings?.why?.[a.id];
    const note = !!view.noteArrows?.[a.id];
    const active = view.activeArrow === a.id;
    const g = document.createElementNS(SVG, 'g');
    g.setAttribute('class', `arrow-label${why ? ' why' : ''}${note ? ' note' : ''}${active ? ' active' : ''}${handlers.onArrow ? ' clickable' : ''}`);
    const label = `${a.id}${why ? ' ?' : ''}${note ? ' ✎' : ''}`;
    const w = 14 + label.length * 8;
    const h = 22;
    // 칸과 다른 번호를 가리지 않는 곳을 찾아요. 먼저 가운데부터.
    let mid = null;
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.5]) {
      const c = pointAlong(first, t);
      const box = { x: c.x - w / 2, y: c.y - h / 2, w, h };
      mid = c;
      if (!cellRects.some((r) => overlaps(r, box)) && !placed.some((r) => overlaps(r, box))) break;
    }
    placed.push({ x: mid.x - w / 2, y: mid.y - h / 2, w, h });
    const bg = document.createElementNS(SVG, 'rect');
    bg.setAttribute('x', mid.x - w / 2);
    bg.setAttribute('y', mid.y - h / 2);
    bg.setAttribute('width', w);
    bg.setAttribute('height', h);
    bg.setAttribute('rx', 3);
    bg.setAttribute('stroke', color);
    bg.setAttribute('fill', why ? color : note ? '#F3B400' : '#FFFFFF');
    const t = document.createElementNS(SVG, 'text');
    t.setAttribute('x', mid.x);
    t.setAttribute('y', mid.y + 4.5);
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('fill', why ? inkOn(color) : '#222222');
    t.textContent = label;
    g.append(bg, t);
    if (handlers.onArrow) {
      g.setAttribute('role', 'button');
      g.setAttribute('tabindex', '0');
      g.setAttribute('aria-label', `${a.id} 화살표`);
      g.addEventListener('click', () => handlers.onArrow(a.id));
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlers.onArrow(a.id);
        }
      });
    }
    labelSvg.appendChild(g);
  }
}

// Several boards one after another (직소). Child containers are kept between renders.
export function renderBoards(container, boards, view, handlers = {}) {
  container._children ??= new Map();
  const wanted = new Set(boards.map((b) => b.id));
  for (const [id, child] of container._children) {
    if (!wanted.has(id)) {
      if (child._arrowResize) window.removeEventListener('resize', child._arrowResize);
      child.remove();
      container._children.delete(id);
    }
  }
  for (const b of boards) {
    let child = container._children.get(b.id);
    if (!child) {
      child = document.createElement('div');
      child.id = `board-${b.id}`;
      container._children.set(b.id, child);
    }
    container.appendChild(child); // keeps the given order
    renderBoard(child, b, view, handlers);
  }
}
