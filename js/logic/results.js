// Ranking, per-cell accuracy and CSV export for the teacher.
import { teamScore } from './scoring.js';
import { normalizeTeam } from './team-engine.js';

function memberNames(team) {
  const order = team.order.length ? team.order : Object.keys(team.members);
  return order.filter((id) => team.members[id]).map((id) => team.members[id].name);
}

export function ranking(teams, settings) {
  const blanks = settings?.blanks ?? {};
  return Object.entries(teams ?? {})
    .filter(([, raw]) => raw)
    .map(([teamNo, raw]) => {
      const team = normalizeTeam(raw);
      return {
        teamNo: String(teamNo),
        score: teamScore(team, settings),
        locked: Object.keys(team.cells).filter((id) => blanks[id]).length,
        members: memberNames(team),
      };
    })
    .sort((a, b) => b.score - a.score || b.locked - a.locked || Number(a.teamNo) - Number(b.teamNo));
}

export function cellAccuracy(teams, settings) {
  const blanks = settings?.blanks ?? {};
  const stats = {};
  for (const raw of Object.values(teams ?? {})) {
    for (const at of normalizeTeam(raw).attempts) {
      if (!blanks[at.nodeId]) continue;
      const s = (stats[at.nodeId] ??= { nodeId: at.nodeId, attempts: 0, correct: 0, rate: 0 });
      s.attempts += 1;
      if (at.correct) s.correct += 1;
    }
  }
  return Object.values(stats)
    .map((s) => ({ ...s, rate: Math.round((s.correct / s.attempts) * 100) / 100 }))
    .sort((a, b) => a.rate - b.rate || b.attempts - a.attempts);
}

const csvCell = (v) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function resultsCsv(meta, teams, settings, board) {
  const lines = [['모둠', '모둠원', '점수', '확정한 칸 수'].join(',')];
  for (const r of ranking(teams, settings)) {
    lines.push([r.teamNo, r.members.join(' / '), r.score, r.locked].map(csvCell).join(','));
  }
  return '﻿' + lines.join('\n');
}
