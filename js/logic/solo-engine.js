// 개인전: each student fills their own copy of the board; answers are checked only after the end.
import { nodeIds, reasonArrowFor } from './board.js';
import { seededShuffle } from './random.js';
import { reasonOptions } from './deck.js';
import { cellPoints } from './scoring.js';

export function emptyPlayer() {
  return { name: '', device: '', online: false, joinedAt: 0, placements: {}, reasons: {}, submittedAt: null };
}

export function normalizePlayer(raw) {
  const p = emptyPlayer();
  if (!raw || typeof raw !== 'object') return p;
  return {
    ...p,
    ...raw,
    placements: { ...(raw.placements ?? {}) },
    reasons: { ...(raw.reasons ?? {}) },
    submittedAt: raw.submittedAt ?? null,
  };
}

export function soloDeck(board, blanks, player, seed) {
  // a card in a cell that is no longer blank is free again
  const used = new Set(Object.entries(player.placements ?? {}).filter(([id]) => blanks[id]).map(([, card]) => card));
  return seededShuffle(nodeIds(board).filter((id) => blanks[id] && !used.has(id)), seed);
}

const fail = (player, error) => ({ player, error });

export function applySoloAction(player, action, ctx) {
  const { board, settings, status, seed, now } = ctx;
  const blanks = settings?.blanks ?? {};
  if (status !== 'running') return fail(player, 'not-running');
  if (player.submittedAt) return fail(player, 'submitted');
  const p = structuredClone(player);
  const { nodeId } = action;

  switch (action.type) {
    case 'place': {
      if (!blanks[nodeId] || !board.nodes[nodeId]) return fail(player, 'not-blank');
      const inCell = p.placements[nodeId] === action.card;
      if (!inCell && !soloDeck(board, blanks, p, seed).includes(action.card)) return fail(player, 'card-not-in-deck');
      if (!inCell) delete p.reasons[nodeId];
      p.placements[nodeId] = action.card;
      return { player: p, error: null };
    }
    case 'clear': {
      delete p.placements[nodeId];
      delete p.reasons[nodeId];
      return { player: p, error: null };
    }
    case 'chooseReason': {
      if (!p.placements[nodeId]) return fail(player, 'no-card');
      const arrow = reasonArrowFor(board, nodeId);
      if (!settings?.soloReasons || !arrow) return fail(player, 'no-reason-step');
      if (!reasonOptions(arrow, seed)[action.optionIndex]) return fail(player, 'no-reason-step');
      p.reasons[nodeId] = action.optionIndex;
      return { player: p, error: null };
    }
    case 'submit': {
      if (Object.keys(p.placements).length === 0) return fail(player, 'empty-submit');
      p.submittedAt = now;
      return { player: p, error: null };
    }
    default:
      return fail(player, 'unknown-action');
  }
}

export function scoreSolo(player, board, settings, seed) {
  const blanks = settings?.blanks ?? {};
  const cells = {};
  let score = 0;
  for (const nodeId of nodeIds(board).filter((id) => blanks[id])) {
    const cardCorrect = player.placements?.[nodeId] === nodeId;
    const arrow = reasonArrowFor(board, nodeId);
    const hasReasonStep = !!(settings?.soloReasons && arrow);
    let reasonCorrect = null;
    if (cardCorrect && hasReasonStep) {
      const choice = player.reasons?.[nodeId];
      reasonCorrect = choice === undefined ? false : !!reasonOptions(arrow, seed)[choice]?.correct;
    }
    const points = cardCorrect ? cellPoints({ hasReasonStep, reasonCorrect, hintUsed: false }) : 0;
    cells[nodeId] = { cardCorrect, reasonCorrect, points };
    score += points;
  }
  return { score, cells };
}
