// Queries over one board: layout order, arrows, reason arrows, difficulty.

export function nodeIds(board) {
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

export function arrowsInto(board, nodeId) {
  return board.arrows.filter((a) => a.to === nodeId);
}

export function arrowsOutOf(board, nodeId) {
  return board.arrows.filter((a) => a.from.includes(nodeId));
}

export function reasonArrowFor(board, nodeId) {
  const override = board.nodes[nodeId]?.reasonArrow;
  if (override) return board.arrows.find((a) => a.id === override) ?? null;
  const numbered = (a) => a.kind !== 'flow';
  return arrowsInto(board, nodeId).find(numbered) ?? arrowsOutOf(board, nodeId).find(numbered) ?? null;
}

function groupOwnerOf(board, nodeId) {
  for (const row of board.rows) {
    for (const item of row) {
      if (item.group && item.group.slots.some((s) => s.node === nodeId)) return item.group.owner;
    }
  }
  return null;
}

export function neighbors(board, nodeId) {
  const set = new Set();
  for (const a of board.arrows) {
    if (a.to === nodeId) a.from.forEach((f) => set.add(f));
    if (a.from.includes(nodeId)) set.add(a.to);
  }
  set.delete(nodeId);
  if (set.size === 0) {
    const owner = groupOwnerOf(board, nodeId);
    if (owner) set.add(owner);
  }
  return [...set];
}

export function isEasy(board, nodeId, blanks) {
  return neighbors(board, nodeId).every((n) => !blanks[n]);
}

export function blankCount(board, blanks) {
  return Object.keys(board.nodes).filter((id) => blanks[id]).length;
}

// "쉬운 칸만 비우기": walk the layout and blank a node only when none of its neighbors is blank yet.
export function easyBlankSet(board) {
  const blanks = {};
  for (const id of nodeIds(board)) {
    if (neighbors(board, id).every((n) => !blanks[n])) blanks[id] = true;
  }
  return blanks;
}
