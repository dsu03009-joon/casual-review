// Ranking, per-cell accuracy and CSV export for the teacher.
import { teamScore } from './scoring.js';
import { normalizeTeam } from './team-engine.js';
import { normalizePlayer, scoreSolo } from './solo-engine.js';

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

// ---------- 개인전 ----------

export function soloRanking(players, board, settings, code) {
  return Object.entries(players ?? {})
    .filter(([, raw]) => raw)
    .map(([memberId, raw]) => {
      const p = normalizePlayer(raw);
      return { memberId, name: p.name, score: scoreSolo(p, board, settings, `${code}:${memberId}`).score, submittedAt: p.submittedAt };
    })
    .sort((a, b) =>
      b.score - a.score ||
      (a.submittedAt === null) - (b.submittedAt === null) ||
      (a.submittedAt ?? 0) - (b.submittedAt ?? 0) ||
      a.name.localeCompare(b.name, 'ko'));
}

export function soloResultsCsv(meta, players, board, settings, code) {
  const lines = [['순위', '이름', '점수', '제출'].join(',')];
  soloRanking(players, board, settings, code).forEach((r, i) => {
    lines.push([i + 1, r.name, r.score, r.submittedAt ? 'O' : 'X'].map(csvCell).join(','));
  });
  return '\uFEFF' + lines.join('\n');
}

export function missedNodes(teams, settings) {
  return cellAccuracy(teams, settings).filter((a) => a.rate < 1).map((a) => a.nodeId);
}

export function teamBonus(soloRanks, teamRoomTeams) {
  const scoreByName = new Map(soloRanks.map((r) => [r.name, r.score]));
  const out = [];
  for (const [teamNo, raw] of Object.entries(teamRoomTeams ?? {})) {
    const names = Object.values(raw?.members ?? {}).map((m) => m.name).filter((n) => scoreByName.has(n));
    if (!names.length) continue;
    const avg = names.reduce((sum, n) => sum + scoreByName.get(n), 0) / names.length;
    out.push({ teamNo: String(teamNo), members: names, average: Math.round(avg * 10) / 10 });
  }
  return out.sort((a, b) => Number(a.teamNo) - Number(b.teamNo));
}
