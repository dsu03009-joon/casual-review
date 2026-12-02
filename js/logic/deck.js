// The card bank, reason options and hint cards a team sees.
import { seededShuffle } from './random.js';
import { nodeIds } from './board.js';

export function deckFor(board, blanks, lockedCells, seed) {
  const ids = nodeIds(board).filter((id) => blanks[id] && !lockedCells?.[id]);
  return seededShuffle(ids, seed);
}

function optionsFrom(reason, distractors, seed) {
  const opts = [{ text: reason, correct: true }, ...distractors.map((text) => ({ text, correct: false }))];
  return seededShuffle(opts, seed);
}

export function reasonOptions(arrow, seed) {
  return optionsFrom(arrow.reason, arrow.distractors, `${seed}:${arrow.id}`);
}

export function crossOptions(crossLink, seed) {
  return optionsFrom(crossLink.reason, crossLink.distractors, `${seed}:${crossLink.id}`);
}

export function hintCards(deck, nodeId, seed) {
  const others = seededShuffle(deck.filter((id) => id !== nodeId), `${seed}:hint:${nodeId}`).slice(0, 2);
  return seededShuffle([nodeId, ...others], `${seed}:hint-order:${nodeId}`);
}
