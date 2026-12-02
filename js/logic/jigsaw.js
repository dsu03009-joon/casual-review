// 직소: 시기 선택 확인, 전문가 집단 배정, 빈칸 사다리.
import { PERIODS } from './periods.js';
import { nodeIds, isEasy } from './board.js';
import { applyTeamAction } from './team-engine.js';

const onlineMembers = (team) =>
  (team?.order ?? Object.keys(team?.members ?? {}))
    .filter((id) => team.members?.[id]?.online)
    .map((id) => ({ id, ...team.members[id] }));

// null = ready; 'empty' = nobody online (skipped); 'missing' = a period is missing; 'unchosen' = someone hasn't picked
export function teamPeriodProblem(team) {
  const online = onlineMembers(team);
  if (!online.length) return 'empty';
  const chosen = new Set(online.map((m) => m.period).filter(Boolean));
  if (!PERIODS.every((p) => chosen.has(p.id))) return 'missing';
  return online.some((m) => !m.period) ? 'unchosen' : null;
}

export function assignExperts(teams) {
  const teamNos = Object.keys(teams ?? {})
    .filter((t) => teams[t] && teamPeriodProblem(teams[t]) !== 'empty')
    .sort((a, b) => Number(a) - Number(b));
  const incomplete = teamNos.filter((t) => teamPeriodProblem(teams[t]));
  if (incomplete.length) return { error: 'incomplete', teams: incomplete };

  const groups = {};
  const memberGroup = {};
  for (const period of PERIODS) {
    const perTeam = teamNos.map((t) => onlineMembers(teams[t]).filter((m) => m.period === period.id));
    const count = Math.max(1, ...perTeam.map((list) => list.length));
    const ids = Array.from({ length: count }, (_, i) => `${period.id}-${i + 1}`);
    for (const id of ids) groups[id] = { period: period.id, members: [] };
    for (const list of perTeam) {
      const used = new Set();
      for (const member of list) {
        const target = ids
          .filter((id) => !used.has(id))
          .sort((a, b) => groups[a].members.length - groups[b].members.length || ids.indexOf(a) - ids.indexOf(b))[0];
        used.add(target);
        groups[target].members.push(member.id);
        memberGroup[member.id] = target;
      }
    }
  }
  return { groups, memberGroup };
}

// ---------- 전문가 집단: 빈칸 사다리 ----------

function boardBlanks(board, teacherBlanks) {
  return Object.fromEntries(nodeIds(board).filter((id) => teacherBlanks?.[id]).map((id) => [id, true]));
}

export function stageBlanks(board, teacherBlanks, stage) {
  const all = boardBlanks(board, teacherBlanks);
  const ids = Object.keys(all);
  const easy = ids.filter((id) => isEasy(board, id, all));
  const hard = nodeIds(board).filter((id) => all[id] && !easy.includes(id));
  const chosen = stage >= 3 ? ids : stage === 2 ? [...easy, ...hard.slice(0, Math.ceil(hard.length / 2))] : easy;
  return Object.fromEntries(chosen.map((id) => [id, true]));
}

const sameSet = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => b[k]);

// the first stage with any blanks; later stages identical to the current one are skipped
function nextStage(board, teacherBlanks, from) {
  const current = from ? stageBlanks(board, teacherBlanks, from) : {};
  for (let s = (from ?? 0) + 1; s <= 3; s++) {
    const blanks = stageBlanks(board, teacherBlanks, s);
    if (Object.keys(blanks).length && !sameSet(blanks, current)) return s;
  }
  return null;
}

export function firstStage(board, teacherBlanks) {
  return nextStage(board, teacherBlanks, null);
}

export function applyExpertAction(group, action, ctx) {
  // presence changes don't depend on the board
  if (['join', 'leave', 'markAway'].includes(action.type)) return applyTeamAction(group, action, ctx);
  const teacherBlanks = ctx.settings?.blanks ?? {};
  const blanks = stageBlanks(ctx.board, teacherBlanks, group.stage);
  const stageSettings = { blanks, why: {}, crossLinks: false, hints: true };
  const r = applyTeamAction(group, action, { ...ctx, settings: stageSettings, crossLinks: [] });
  if (r.error) return r;
  const t = r.team;
  const cleared = Object.keys(blanks).length > 0 && Object.keys(blanks).every((id) => t.cells[id]);
  if (cleared) {
    const next = nextStage(ctx.board, teacherBlanks, group.stage);
    if (next) {
      t.stage = next;
      t.cells = {};
      t.pending = null;
      t.hints = {};
    } else {
      t.done = true;
    }
  }
  return { team: t, error: null };
}

export function noteArrowsFor(board, settings) {
  return board.arrows.filter((a) => settings?.noteArrows?.[a.id]);
}
