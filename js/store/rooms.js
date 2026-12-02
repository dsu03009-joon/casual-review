// Room operations on top of any backend.
import { applyTeamAction, normalizeTeam, reconcileTeam } from '../logic/team-engine.js';
import { applySoloAction, normalizePlayer } from '../logic/solo-engine.js';
import { applyHomeAction } from '../logic/home-engine.js';
import { assignExperts, firstStage, applyExpertAction } from '../logic/jigsaw.js';
import { PERIODS, periodBoard } from '../logic/periods.js';

export const MAX_TEAM = 9;
export const MAX_MEMBERS = 5;

export const ALL_BOARDS = ['orient-greece', 'rome', 'medieval', 'modern'];

export function normalizeSettings(raw) {
  return {
    blanks: { ...(raw?.blanks ?? {}) },
    why: { ...(raw?.why ?? {}) },
    crossLinks: !!raw?.crossLinks,
    hints: !!raw?.hints,
    soloReasons: raw?.soloReasons === undefined ? true : !!raw.soloReasons,
    teamBonus: !!raw?.teamBonus,
    noteArrows: { ...(raw?.noteArrows ?? {}) },
  };
}

const defaultSettings = () => normalizeSettings(null);

export function pageFor(mode) {
  return { solo: 'solo.html', jigsaw: 'jigsaw.html' }[mode] ?? 'play.html';
}

export async function createRoom(backend, { classLabel, mode = 'team', boardId }) {
  let code;
  for (let i = 0; i < 50; i++) {
    const candidate = String(1000 + Math.floor(Math.random() * 9000));
    if (!(await backend.get(`rooms/${candidate}/meta`))) {
      code = candidate;
      break;
    }
  }
  if (!code) throw new Error('방 코드를 만들지 못했어요. 다시 시도해 주세요.');
  const meta = mode === 'jigsaw'
    ? { mode, classLabel, boardIds: ALL_BOARDS, phase: 'choose', status: 'lobby', createdAt: Date.now() }
    : { mode, classLabel, boardId, status: 'lobby', createdAt: Date.now() };
  await backend.set(`rooms/${code}/meta`, meta);
  await backend.set(`rooms/${code}/settings`, defaultSettings());
  return code;
}

export async function getRoom(backend, code) {
  const meta = await backend.get(`rooms/${code}/meta`);
  if (!meta) return null;
  return { meta, settings: normalizeSettings(await backend.get(`rooms/${code}/settings`)) };
}

const newMemberId = () => 'm' + Math.random().toString(36).slice(2, 10);

export async function joinTeam(backend, { code, teamNo, name, device }) {
  const clean = String(name ?? '').trim();
  if (clean.length < 1 || clean.length > 10) return { error: 'bad-name' };
  const t = Number(teamNo);
  if (!Number.isInteger(t) || t < 1 || t > MAX_TEAM) return { error: 'bad-team' };
  const room = await getRoom(backend, code);
  if (!room) return { error: 'no-room' };
  if (room.meta.status === 'ended') return { error: 'ended' };
  if (room.meta.mode === 'solo') return { error: 'wrong-mode' };

  let result;
  await backend.transact(`rooms/${code}/teams/${t}`, (cur) => {
    result = null;
    const team = normalizeTeam(cur);
    const existing = Object.entries(team.members).find(([, m]) => m.name === clean);
    let memberId;
    if (existing) {
      // another device may take over a name only when that member is offline (dead battery, swapped Chromebook)
      if (existing[1].device !== device && existing[1].online) {
        result = { error: 'name-taken' };
        return undefined;
      }
      memberId = existing[0];
    } else {
      if (Object.values(team.members).filter((x) => x.online).length >= MAX_MEMBERS) {
        result = { error: 'team-full' };
        return undefined;
      }
      memberId = newMemberId();
    }
    const r = applyTeamAction(team, { type: 'join', memberId, name: clean, device }, { now: Date.now() });
    r.team.members[memberId].device = device;
    result = { memberId };
    return r.team;
  });
  return result;
}

export async function joinSolo(backend, { code, name, device }) {
  const clean = String(name ?? '').trim();
  if (clean.length < 1 || clean.length > 10) return { error: 'bad-name' };
  const room = await getRoom(backend, code);
  if (!room) return { error: 'no-room' };
  if (room.meta.status === 'ended') return { error: 'ended' };
  if (room.meta.mode !== 'solo') return { error: 'wrong-mode' };
  let result;
  await backend.transact(`rooms/${code}/players`, (cur) => {
    result = null;
    const players = { ...(cur ?? {}) };
    const existing = Object.entries(players).find(([, p]) => p?.name === clean);
    if (existing && existing[1].device !== device && existing[1].online) {
      result = { error: 'name-taken' };
      return undefined;
    }
    const memberId = existing ? existing[0] : newMemberId();
    players[memberId] = existing
      ? { ...existing[1], device, online: true }
      : { name: clean, device, online: true, joinedAt: Date.now(), placements: {}, reasons: {}, submittedAt: null };
    result = { memberId };
    return players;
  });
  return result;
}

export async function dispatchSoloAction(backend, { code, memberId, action, ctx }) {
  let error = null;
  const res = await backend.transact(`rooms/${code}/players/${memberId}`, (cur) => {
    error = null;
    if (cur === null) return null; // Firebase may call first with an empty cache; writing null makes it retry
    const r = applySoloAction(normalizePlayer(cur), action, ctx);
    if (r.error) {
      error = r.error;
      return undefined;
    }
    return r.player;
  });
  if (!error && res.value === null) error = 'not-member';
  return { error };
}

export async function setPlayerOnline(backend, { code, memberId }) {
  await backend.transact(`rooms/${code}/players/${memberId}`, (cur) => (cur === null ? null : { ...cur, online: true }));
}

export async function dispatchTeamAction(backend, { code, teamNo, action, ctx }) {
  let error = null;
  const res = await backend.transact(`rooms/${code}/teams/${teamNo}`, (cur) => {
    error = null;
    // Firebase may first call with null before it has the data; writing null back makes it retry.
    if (cur === null && action.type !== 'join') return null;
    const r = applyTeamAction(normalizeTeam(cur), action, ctx);
    if (r.error) {
      error = r.error;
      return undefined;
    }
    return r.team;
  });
  if (!error && res.committed && res.value === null && action.type !== 'join') error = 'not-member';
  return { error };
}

export async function saveSettings(backend, code, settings) {
  // after the end the scores are final: changing blanks would change them
  if ((await backend.get(`rooms/${code}/meta/status`)) === 'ended') return { error: 'ended' };
  const clean = normalizeSettings(settings);
  await backend.set(`rooms/${code}/settings`, clean);
  const teams = (await backend.get(`rooms/${code}/teams`)) ?? {};
  for (const teamNo of Object.keys(teams)) {
    await backend.transact(`rooms/${code}/teams/${teamNo}`, (cur) => (cur === null ? null : reconcileTeam(cur, clean)));
  }
  return { error: null };
}

// 같은 반·같은 도식으로 연 가장 최근 팀전 방 (개인전의 "많이 틀린 칸"과 "모둠 보너스"에 씀).
// Firebase 규칙상 rooms 전체를 읽을 수 없어서, 이 컴퓨터에서 만든 방 코드 목록(codes)만 확인해요.
export async function findLatestTeamRoom(backend, { classLabel, boardId, codes }) {
  let best = null;
  for (const code of codes ?? []) {
    const meta = await backend.get(`rooms/${code}/meta`);
    if (meta?.mode !== 'team' || meta.classLabel !== classLabel || meta.boardId !== boardId) continue;
    if (!best || (meta.createdAt ?? 0) > best.createdAt) best = { code, createdAt: meta.createdAt ?? 0 };
  }
  if (!best) return null;
  const [teams, settings] = await Promise.all([backend.get(`rooms/${best.code}/teams`), backend.get(`rooms/${best.code}/settings`)]);
  return { code: best.code, teams: teams ?? {}, settings: normalizeSettings(settings) };
}

// ---------- 직소 ----------

export function normalizeGroup(raw) {
  return { ...normalizeTeam(raw), period: raw?.period ?? null, stage: raw?.stage ?? 3, done: !!raw?.done };
}

async function transactWith(backend, path, normalize, reducer, action, ctx) {
  let error = null;
  const res = await backend.transact(path, (cur) => {
    error = null;
    if (cur === null && action.type !== 'join') return null;
    const r = reducer(normalize(cur), action, ctx);
    if (r.error) {
      error = r.error;
      return undefined;
    }
    return r.team;
  });
  if (!error && res.committed && res.value === null && action.type !== 'join') error = 'not-member';
  return { error };
}

export function dispatchExpertAction(backend, { code, groupId, action, ctx }) {
  return transactWith(backend, `rooms/${code}/experts/${groupId}`, normalizeGroup, applyExpertAction, action, ctx);
}

export function dispatchHomeAction(backend, { code, teamNo, action, ctx }) {
  return transactWith(backend, `rooms/${code}/teams/${teamNo}`, normalizeTeam, applyHomeAction, action, ctx);
}

export async function choosePeriod(backend, { code, teamNo, memberId, period }) {
  if (!PERIODS.some((p) => p.id === period)) return { error: 'bad-period' };
  const meta = await backend.get(`rooms/${code}/meta`);
  if (meta?.phase === 'assigning') return { error: 'wrong-phase' };
  let error = null;
  await backend.transact(`rooms/${code}/teams/${teamNo}`, (cur) => {
    error = null;
    if (cur === null) return null;
    const t = normalizeTeam(cur);
    if (!t.members[memberId]) {
      error = 'not-member';
      return undefined;
    }
    // once a student is in an expert group, their period is fixed
    if (t.members[memberId].group) {
      error = 'wrong-phase';
      return undefined;
    }
    t.members[memberId].period = period;
    return t;
  });
  return { error };
}

// 늦게 온 학생(또는 배정 때 잠깐 나가 있던 학생)을 자기 시기의 가장 작은 전문가 집단에 넣어요.
export async function joinExpertGroup(backend, { code, teamNo, memberId }) {
  const team = normalizeTeam(await backend.get(`rooms/${code}/teams/${teamNo}`));
  const m = team.members[memberId];
  if (!m) return { error: 'not-member' };
  if (m.group) return { error: null, groupId: m.group };
  if (!m.period) return { error: 'bad-period' };
  const experts = (await backend.get(`rooms/${code}/experts`)) ?? {};
  const size = (g) => Object.keys(g?.members ?? {}).length;
  const groupId = Object.keys(experts)
    .filter((id) => experts[id]?.period === m.period)
    .sort((a, b) => size(experts[a]) - size(experts[b]) || a.localeCompare(b))[0];
  if (!groupId) return { error: 'no-group' };
  const r = await transactWith(backend, `rooms/${code}/experts/${groupId}`, normalizeGroup, applyExpertAction,
    { type: 'join', memberId, name: m.name, device: m.device }, { now: Date.now() });
  if (r.error) return r;
  await backend.transact(`rooms/${code}/teams/${teamNo}`, (cur) => {
    if (cur === null) return null;
    const t = normalizeTeam(cur);
    if (t.members[memberId]) t.members[memberId].group = groupId;
    return t;
  });
  return { error: null, groupId };
}

export async function startExpertPhase(backend, code, content) {
  const meta = await backend.get(`rooms/${code}/meta`);
  if (meta?.phase !== 'choose') return { error: 'wrong-phase' };
  // stop period changes while groups are written
  await backend.update(`rooms/${code}/meta`, { phase: 'assigning' });
  const raw = (await backend.get(`rooms/${code}/teams`)) ?? {};
  const teams = Object.fromEntries(Object.entries(raw).map(([no, t]) => [no, normalizeTeam(t)]));
  const result = assignExperts(teams);
  if (result.error) {
    await backend.update(`rooms/${code}/meta`, { phase: 'choose' });
    return result;
  }
  const settings = normalizeSettings(await backend.get(`rooms/${code}/settings`));
  const memberInfo = {};
  for (const t of Object.values(teams)) Object.assign(memberInfo, t.members);
  for (const [groupId, g] of Object.entries(result.groups)) {
    const stage = firstStage(periodBoard(content, g.period), settings.blanks);
    const members = Object.fromEntries(g.members.map((id) => [id, { ...memberInfo[id], group: groupId }]));
    await backend.set(`rooms/${code}/experts/${groupId}`, {
      members, order: g.members, placer: g.members[0] ?? null, pending: null, cells: {}, hints: {}, attempts: [], cross: {}, why: {},
      period: g.period, stage: stage ?? 3, done: stage === null,
    });
  }
  for (const [teamNo, t] of Object.entries(teams)) {
    await backend.transact(`rooms/${code}/teams/${teamNo}`, (cur) => {
      if (cur === null) return null;
      const next = normalizeTeam(cur);
      for (const id of Object.keys(next.members)) next.members[id].group = result.memberGroup[id] ?? null;
      return next;
    });
  }
  await backend.update(`rooms/${code}/meta`, { phase: 'expert' });
  return { error: null };
}

export async function startHomePhase(backend, code) {
  const meta = await backend.get(`rooms/${code}/meta`);
  if (meta?.phase !== 'expert') return { error: 'wrong-phase' };
  const raw = (await backend.get(`rooms/${code}/teams`)) ?? {};
  for (const teamNo of Object.keys(raw)) {
    await backend.transact(`rooms/${code}/teams/${teamNo}`, (cur) => {
      if (cur === null) return null;
      const t = normalizeTeam(cur);
      const online = t.order.filter((id) => t.members[id]?.online);
      return { ...t, placer: online[0] ?? t.order[0] ?? null, pending: null, cells: {}, hints: {}, attempts: [], cross: {}, why: {} };
    });
  }
  await backend.update(`rooms/${code}/meta`, { phase: 'home' });
  return { error: null };
}

export async function saveNote(backend, { code, memberId, arrowId, text }) {
  const clean = String(text ?? '').trim();
  if (!clean) return { error: 'empty-answer' };
  if (clean.length > 200) return { error: 'too-long' };
  await backend.set(`rooms/${code}/notes/${memberId}/${arrowId}`, clean);
  return { error: null };
}
