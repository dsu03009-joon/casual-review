// Room operations on top of any backend.
import { applyTeamAction, normalizeTeam, reconcileTeam } from '../logic/team-engine.js';

export const MAX_TEAM = 9;
export const MAX_MEMBERS = 5;

const defaultSettings = () => ({ blanks: {}, why: {}, crossLinks: false, hints: false });

export function normalizeSettings(raw) {
  return {
    blanks: { ...(raw?.blanks ?? {}) },
    why: { ...(raw?.why ?? {}) },
    crossLinks: !!raw?.crossLinks,
    hints: !!raw?.hints,
  };
}

export async function createRoom(backend, { classLabel, boardId }) {
  let code;
  for (let i = 0; i < 50; i++) {
    const candidate = String(1000 + Math.floor(Math.random() * 9000));
    if (!(await backend.get(`rooms/${candidate}/meta`))) {
      code = candidate;
      break;
    }
  }
  if (!code) throw new Error('방 코드를 만들지 못했어요. 다시 시도해 주세요.');
  await backend.set(`rooms/${code}/meta`, { mode: 'team', classLabel, boardId, status: 'lobby', createdAt: Date.now() });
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
