// 직소 모집단: 그 시기 전문가가 카드를 넣고, 다른 시기 학생(배우는 사람)이 근거를 고른다.
import { applyTeamAction } from './team-engine.js';
import { deckFor, reasonOptions, crossOptions } from './deck.js';
import { reasonArrowFor } from './board.js';
import { cellPoints } from './scoring.js';

const fail = (team, error) => ({ team, error });
const online = (t, id) => !!t.members[id]?.online;
const expertsOf = (t, period) => t.order.filter((id) => online(t, id) && t.members[id].period === period);

// a member may act for a period if they are its expert, or if no expert of it is online
function mayActFor(t, memberId, period) {
  return t.members[memberId]?.period === period || expertsOf(t, period).length === 0;
}

const isLearner = (t, id, period, placer) => online(t, id) && id !== placer && t.members[id].period !== period;

function nextLearner(t, period, placer) {
  const order = t.order;
  const start = t.lastExplainer ? order.indexOf(t.lastExplainer) : -1;
  for (let i = 1; i <= order.length; i++) {
    const id = order[(start + i + order.length) % order.length];
    if (isLearner(t, id, period, placer)) return id;
  }
  return placer;
}

// After presence changes, keep the reason step with an online learner of another period.
function fixExplainer(t, periodOfNode) {
  const p = t.pending;
  if (!p) return;
  const period = periodOfNode(p.nodeId);
  if (isLearner(t, p.explainer, period, p.placer)) return;
  const next = nextLearner(t, period, p.placer);
  if (next !== p.placer || !online(t, p.explainer)) p.explainer = next;
}

export function applyHomeAction(team, action, ctx) {
  const { board, settings, status, seed, now, periodOfNode } = ctx;
  const blanks = settings?.blanks ?? {};

  if (['join', 'leave', 'markAway', 'why'].includes(action.type)) {
    const r = applyTeamAction(team, action, ctx);
    if (!r.error && periodOfNode) fixExplainer(r.team, periodOfNode);
    return r;
  }

  if (status !== 'running') return fail(team, 'not-running');
  if (!team.members[action.memberId]) return fail(team, 'not-member');
  const t = structuredClone(team);
  const m = action.memberId;

  switch (action.type) {
    case 'place': {
      const { nodeId, card } = action;
      if (t.pending) return fail(team, 'pending-exists');
      if (!blanks[nodeId] || !board.nodes[nodeId]) return fail(team, 'not-blank');
      if (t.cells[nodeId]) return fail(team, 'already-locked');
      const period = periodOfNode(nodeId);
      if (!mayActFor(t, m, period)) return fail(team, 'not-expert');
      if (!deckFor(board, blanks, t.cells, seed).includes(card)) return fail(team, 'card-not-in-deck');
      const correct = card === nodeId;
      t.attempts.push({ nodeId, card, correct, at: now });
      if (!correct) return { team: t, error: null };
      const hintUsed = !!t.hints[nodeId];
      const arrow = reasonArrowFor(board, nodeId);
      if (!arrow) {
        t.cells[nodeId] = { points: cellPoints({ hasReasonStep: false, reasonCorrect: null, hintUsed }), reasonCorrect: null, hintUsed, by: m, at: now };
        return { team: t, error: null };
      }
      const explainer = nextLearner(t, period, m);
      t.lastExplainer = explainer;
      t.pending = { nodeId, arrowId: arrow.id, placer: m, explainer, options: reasonOptions(arrow, seed), hintUsed };
      return { team: t, error: null };
    }

    case 'chooseReason': {
      if (!t.pending) return fail(team, 'no-pending');
      if (t.pending.explainer !== m) return fail(team, 'not-explainer');
      const option = t.pending.options[action.optionIndex];
      if (!option) return fail(team, 'no-pending');
      const { nodeId, hintUsed, placer } = t.pending;
      t.cells[nodeId] = { points: cellPoints({ hasReasonStep: true, reasonCorrect: option.correct, hintUsed }), reasonCorrect: option.correct, hintUsed, by: placer, at: now };
      t.pending = null;
      return { team: t, error: null };
    }

    case 'hint': {
      if (!settings?.hints) return fail(team, 'hints-off');
      if (!blanks[action.nodeId]) return fail(team, 'not-blank');
      if (t.cells[action.nodeId]) return fail(team, 'already-locked');
      if (!mayActFor(t, m, periodOfNode(action.nodeId))) return fail(team, 'not-expert');
      t.hints[action.nodeId] = true;
      return { team: t, error: null };
    }

    case 'crossVote': {
      if (!settings?.crossLinks) return fail(team, 'cross-off');
      const link = (ctx.crossLinks ?? []).find((x) => x.id === action.xId);
      if (!link) return fail(team, 'cross-off');
      const filled = (id) => !blanks[id] || t.cells[id];
      if (!filled(link.a.node) || !filled(link.b.node)) return fail(team, 'cross-locked');
      const pa = periodOfNode(link.a.node);
      const pb = periodOfNode(link.b.node);
      if (!mayActFor(t, m, pa) && !mayActFor(t, m, pb)) return fail(team, 'not-expert');
      const state = t.cross[link.id] ?? { votes: {}, done: false, correct: false };
      if (state.done) return fail(team, 'cross-done');
      state.votes[m] = action.optionIndex;
      const voters = Object.entries(state.votes).filter(([, v]) => v === action.optionIndex).map(([id]) => id).filter((id) => online(t, id));
      const alone = t.order.filter((id) => online(t, id)).length <= 1;
      const agreed = voters.some((x) => mayActFor(t, x, pa) && voters.some((y) => (y !== x || alone) && mayActFor(t, y, pb)));
      if (agreed) {
        state.done = true;
        state.correct = !!crossOptions(link, seed)[action.optionIndex]?.correct;
      }
      t.cross[link.id] = state;
      return { team: t, error: null };
    }

    default:
      return fail(team, 'unknown-action');
  }
}
