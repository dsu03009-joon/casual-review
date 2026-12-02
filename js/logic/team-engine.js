// Team mode rules as a pure reducer. Every student action runs through applyTeamAction
// inside one database transaction on the team node.
import { deckFor, reasonOptions, crossOptions } from './deck.js';
import { reasonArrowFor } from './board.js';
import { cellPoints } from './scoring.js';

export function emptyTeam() {
  return { members: {}, order: [], placer: null, pending: null, cells: {}, hints: {}, attempts: [], cross: {}, why: {} };
}

function toArray(v) {
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined);
  if (v && typeof v === 'object') {
    return Object.keys(v).sort((a, b) => Number(a) - Number(b)).map((k) => v[k]);
  }
  return [];
}

export function normalizeTeam(raw) {
  const t = emptyTeam();
  if (!raw || typeof raw !== 'object') return t;
  t.members = { ...(raw.members ?? {}) };
  t.order = toArray(raw.order);
  t.placer = raw.placer ?? null;
  t.pending = raw.pending ? { ...raw.pending, options: toArray(raw.pending.options) } : null;
  t.cells = { ...(raw.cells ?? {}) };
  t.hints = { ...(raw.hints ?? {}) };
  t.attempts = toArray(raw.attempts);
  for (const [id, x] of Object.entries(raw.cross ?? {})) {
    t.cross[id] = { votes: { ...(x.votes ?? {}) }, done: !!x.done, correct: !!x.correct };
  }
  for (const [id, list] of Object.entries(raw.why ?? {})) t.why[id] = toArray(list);
  if (raw.lastExplainer) t.lastExplainer = raw.lastExplainer;
  return t;
}

export function nextOnline(team, from) {
  const order = team.order;
  const start = order.indexOf(from);
  for (let i = 1; i <= order.length; i++) {
    const id = order[(start + i) % order.length];
    if (id !== from && team.members[id]?.online) return id;
  }
  return from;
}

function onlineCount(team) {
  return Object.values(team.members).filter((m) => m.online).length;
}

const fail = (team, error) => ({ team, error });

export function passRoles(t, gone) {
  if (t.placer === gone) t.placer = nextOnline(t, gone);
  if (t.pending && t.pending.explainer === gone) {
    const from = t.members[t.pending.placer]?.online ? t.pending.placer : gone;
    const next = nextOnline(t, from);
    t.pending.explainer = t.members[next]?.online ? next : t.placer;
  }
}

export function applyTeamAction(team, action, ctx) {
  const { board, settings, status, seed, now } = ctx;
  const blanks = settings?.blanks ?? {};
  if (action.type !== 'join' && action.type !== 'leave') {
    if (status !== 'running') return fail(team, 'not-running');
    if (!team.members[action.memberId]) return fail(team, 'not-member');
  }
  const t = structuredClone(team);
  const m = action.memberId;

  switch (action.type) {
    case 'join': {
      if (t.members[m]) {
        t.members[m].online = true;
      } else {
        t.members[m] = { name: action.name, online: true, joinedAt: now, device: action.device };
        t.order.push(m);
      }
      if (!t.placer || !t.members[t.placer]?.online) t.placer = m;
      if (t.pending && !t.members[t.pending.explainer]?.online) t.pending.explainer = m;
      return { team: t, error: null };
    }

    case 'leave': {
      if (!t.members[m]) return fail(team, 'not-member');
      t.members[m].online = false;
      passRoles(t, m);
      return { team: t, error: null };
    }

    case 'markAway': {
      // another member reports a teammate who seems gone; ignored if they are online in the latest data
      const target = action.target;
      if (!t.members[target]) return fail(team, 'not-member');
      if (t.members[target].online) return { team, error: null };
      passRoles(t, target);
      return { team: t, error: null };
    }

    case 'place': {
      const { nodeId, card } = action;
      if (t.pending) return fail(team, 'pending-exists');
      if (t.placer !== m) return fail(team, 'not-your-turn');
      if (!blanks[nodeId] || !board.nodes[nodeId]) return fail(team, 'not-blank');
      if (t.cells[nodeId]) return fail(team, 'already-locked');
      if (!deckFor(board, blanks, t.cells, seed).includes(card)) return fail(team, 'card-not-in-deck');
      const correct = card === nodeId;
      t.attempts.push({ nodeId, card, correct, at: now });
      if (!correct) {
        t.placer = nextOnline(t, m);
        return { team: t, error: null };
      }
      const hintUsed = !!t.hints[nodeId];
      const arrow = reasonArrowFor(board, nodeId);
      if (!arrow) {
        t.cells[nodeId] = { points: cellPoints({ hasReasonStep: false, reasonCorrect: null, hintUsed }), reasonCorrect: null, hintUsed, by: m, at: now };
        t.placer = nextOnline(t, m);
        return { team: t, error: null };
      }
      t.pending = { nodeId, arrowId: arrow.id, placer: m, explainer: nextOnline(t, m), options: reasonOptions(arrow, seed), hintUsed };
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
      t.placer = m;
      return { team: t, error: null };
    }

    case 'hint': {
      if (!settings?.hints) return fail(team, 'hints-off');
      if (t.placer !== m) return fail(team, 'not-your-turn');
      if (!blanks[action.nodeId]) return fail(team, 'not-blank');
      if (t.cells[action.nodeId]) return fail(team, 'already-locked');
      t.hints[action.nodeId] = true;
      return { team: t, error: null };
    }

    case 'crossVote': {
      if (!settings?.crossLinks) return fail(team, 'cross-off');
      const link = (ctx.crossLinks ?? []).find((x) => x.id === action.xId);
      if (!link) return fail(team, 'cross-off');
      const side = link.a.board === board.id ? link.a : link.b;
      if (blanks[side.node] && !t.cells[side.node]) return fail(team, 'cross-locked');
      const state = t.cross[link.id] ?? { votes: {}, done: false, correct: false };
      if (state.done) return fail(team, 'cross-done');
      state.votes[m] = action.optionIndex;
      const agreed = onlineCount(t) <= 1 ||
        Object.entries(state.votes).some(([who, v]) => who !== m && v === action.optionIndex);
      if (agreed) {
        state.done = true;
        state.correct = !!crossOptions(link, seed)[action.optionIndex]?.correct;
      }
      t.cross[link.id] = state;
      return { team: t, error: null };
    }

    case 'why': {
      if (!settings?.why?.[action.arrowId]) return fail(team, 'why-off');
      const text = String(action.text ?? '').trim();
      if (!text) return fail(team, 'empty-answer');
      t.why[action.arrowId] = (t.why[action.arrowId] ?? []).filter((w) => w.by !== m);
      t.why[action.arrowId].push({ by: m, text, at: now });
      return { team: t, error: null };
    }

    default:
      return fail(team, 'unknown-action');
  }
}

export function reconcileTeam(team, settings) {
  const t = normalizeTeam(team);
  if (t.pending && !settings?.blanks?.[t.pending.nodeId]) t.pending = null;
  return t;
}
