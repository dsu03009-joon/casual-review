// Loading and validating the diagram content (data/boards.json).

export async function loadBoards() {
  if (typeof window === 'undefined') {
    const { readFile } = await import('node:fs/promises');
    const url = new URL('../../data/boards.json', import.meta.url);
    return JSON.parse(await readFile(url, 'utf8'));
  }
  const res = await fetch(new URL('../../data/boards.json', import.meta.url));
  if (!res.ok) throw new Error('도식 데이터를 불러오지 못했어요.');
  return res.json();
}

// 고대·중세·근대를 한 화면에 이어 붙인 '전체' 도식의 id
export const ALL_BOARD_ID = 'all';
export const ALL_BOARD_TITLE = '고대·중세·근대 전체';
const mergedCache = new WeakMap();

// 모든 도식을 차례대로 이어 붙여요. 도식마다 이름표 줄이 앞에 붙어 새 구역(시기)이 돼요.
export function mergeBoards(boards, id, title) {
  const merged = { id, title, period: id, rows: [], nodes: {}, arrows: [], teacherNotes: [] };
  for (const b of boards) {
    const offset = merged.rows.length + 1;
    merged.rows.push([{ label: b.title }], ...b.rows);
    Object.assign(merged.nodes, b.nodes);
    merged.arrows.push(...b.arrows);
    merged.teacherNotes.push(...(b.teacherNotes ?? []).map((n) => ({ ...n, row: n.row + offset })));
  }
  return merged;
}

export function getBoard(content, boardId) {
  if (boardId === ALL_BOARD_ID) {
    if (!mergedCache.has(content)) mergedCache.set(content, mergeBoards(content.boards, ALL_BOARD_ID, ALL_BOARD_TITLE));
    return mergedCache.get(content);
  }
  return content.boards.find((b) => b.id === boardId) ?? null;
}

export function findCrossLinks(content, boardId) {
  return content.crossLinks.filter((x) => x.a.board === boardId || x.b.board === boardId);
}

function layoutNodeIds(board) {
  const ids = [];
  for (const row of board.rows) {
    for (const item of row) {
      if (item.node) ids.push(item.node);
      if (item.group) {
        if (item.group.owner) ids.push(item.group.owner);
        for (const slot of item.group.slots) ids.push(slot.node);
      }
    }
  }
  return ids;
}

export function validateContent(content) {
  const problems = [];
  const seen = new Set();
  for (const board of content.boards) {
    const nodes = board.nodes ?? {};
    for (const [id, node] of Object.entries(nodes)) {
      if (seen.has(id)) problems.push(`duplicate node id ${id}`);
      seen.add(id);
      if (!node.card || !node.card.trim()) problems.push(`${board.id}: empty card ${id}`);
      if (node.reasonArrow && !board.arrows.some((a) => a.id === node.reasonArrow)) {
        problems.push(`${board.id}: ${id} reasonArrow ${node.reasonArrow} missing`);
      }
    }
    const placed = layoutNodeIds(board);
    for (const id of placed) if (!nodes[id]) problems.push(`${board.id}: layout node ${id} not in nodes`);
    for (const id of Object.keys(nodes)) if (!placed.includes(id)) problems.push(`${board.id}: node ${id} not placed`);
    if (new Set(placed).size !== placed.length) problems.push(`${board.id}: node placed twice`);
    const arrowIds = new Set();
    for (const a of board.arrows) {
      if (arrowIds.has(a.id)) problems.push(`${board.id}: duplicate arrow ${a.id}`);
      arrowIds.add(a.id);
      for (const f of a.from) if (!nodes[f]) problems.push(`${board.id}: arrow ${a.id} from ${f} missing`);
      if (!nodes[a.to]) problems.push(`${board.id}: arrow ${a.id} to ${a.to} missing`);
      if (a.kind !== 'flow') {
        if (!a.reason) problems.push(`${board.id}: arrow ${a.id} has no reason`);
        if (!Array.isArray(a.distractors) || a.distractors.length !== 2) problems.push(`${board.id}: arrow ${a.id} needs 2 distractors`);
      }
    }
  }
  for (const x of content.crossLinks) {
    for (const side of [x.a, x.b]) {
      const board = getBoard(content, side.board);
      if (!board || !board.nodes[side.node]) problems.push(`cross-link ${x.id}: ${side.board}/${side.node} missing`);
    }
    if (!x.reason || x.distractors?.length !== 2) problems.push(`cross-link ${x.id}: needs reason and 2 distractors`);
  }
  return problems;
}
