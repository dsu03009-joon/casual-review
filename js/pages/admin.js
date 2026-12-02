import { adminPinHash } from '../config.js';
import { createBackend, withMode } from '../store/backend.js';
import { createRoom, getRoom, saveSettings, normalizeSettings, findLatestTeamRoom, startExpertPhase, startHomePhase, normalizeGroup } from '../store/rooms.js';
import { PERIODS, periodLabel, allBoard } from '../logic/periods.js';
import { teamPeriodProblem } from '../logic/jigsaw.js';
import { loadBoards, getBoard, findCrossLinks, ALL_BOARD_ID, ALL_BOARD_TITLE } from '../logic/data.js';
import { blankCount, easyBlankSet, nodeIds } from '../logic/board.js';
import { ranking, cellAccuracy, resultsCsv, soloRanking, soloResultsCsv, missedNodes, teamBonus } from '../logic/results.js';
import { normalizePlayer } from '../logic/solo-engine.js';
import { normalizeTeam } from '../logic/team-engine.js';
import { renderBoard } from '../ui/board-view.js';

const $ = (id) => document.getElementById(id);
const show = (id, on) => $(id).classList.toggle('hidden', !on);
const STATUS_TEXT = { lobby: '대기 중', running: '진행 중', paused: '일시정지', ended: '종료' };

let content;
let backend;
let code = null;
let meta = null;
let settings = normalizeSettings(null);
let teams = {};
let players = {};
let bonusSource = null; // the team room used for 모둠 보너스
let experts = {};
const PHASE_TEXT = { choose: '시기 고르기', assigning: '집단 나누는 중', expert: '전문가 집단', home: '모집단' };
const PROBLEM_TEXT = { empty: '아무도 없음 (건너뜀)', missing: '시기가 빠졌어요', unchosen: '시기를 안 고른 학생이 있어요' };
let unsubs = [];

const mode = () => meta?.mode ?? 'team';

// 이 컴퓨터에서 만들거나 연 방 코드 목록 (개인전에서 같은 반의 팀전 방을 찾을 때 씀)
function rememberRoom(c) {
  const list = JSON.parse(localStorage.getItem('cr-admin-rooms') ?? '[]').filter((x) => x !== c);
  list.unshift(c);
  localStorage.setItem('cr-admin-rooms', JSON.stringify(list.slice(0, 50)));
}
const rememberedRooms = () => JSON.parse(localStorage.getItem('cr-admin-rooms') ?? '[]');

function applyModeVisibility() {
  for (const el of document.querySelectorAll('[data-modes]')) {
    el.classList.toggle('hidden', !el.dataset.modes.split(' ').includes(mode()));
  }
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function unlock() {
  const ok = (await sha256Hex($('pin').value)) === adminPinHash;
  if (!ok) {
    $('pin-error').textContent = '비밀번호가 맞지 않아요.';
    return;
  }
  sessionStorage.setItem('cr-admin', '1');
  await start();
}

async function start() {
  show('pin-section', false);
  content = await loadBoards();
  for (const b of content.boards) {
    $('board-select').add(new Option(b.title, b.id));
    $('jig-board').add(new Option(b.title, b.id));
  }
  // 고대·중세·근대를 한 화면에 이어 붙인 전체 복습
  $('board-select').add(new Option(`${ALL_BOARD_TITLE} (한 화면)`, ALL_BOARD_ID));
  $('jig-board').add(new Option(`${ALL_BOARD_TITLE} (한 화면)`, ALL_BOARD_ID));
  try {
    backend = await createBackend();
  } catch (e) {
    $('room-error').textContent = '서버에 연결하지 못했어요. js/config.js 설정을 확인해 주세요.';
    show('room-section', true);
    return;
  }
  const saved = sessionStorage.getItem('cr-admin-room');
  if (saved && (await getRoom(backend, saved))) return openRoom(saved);
  show('room-section', true);
}

async function openRoom(c) {
  const room = await getRoom(backend, c);
  if (!room) {
    $('room-error').textContent = '그런 방이 없어요.';
    return;
  }
  code = c;
  rememberRoom(code);
  bonusSource = null;
  sessionStorage.setItem('cr-admin-room', code);
  show('room-section', false);
  show('control-section', true);
  $('room-code').textContent = code;
  $('screen-link').href = withMode(`screen.html?code=${code}`);
  unsubs.forEach((u) => u());
  unsubs = [
    backend.subscribe(`rooms/${code}/meta`, (v) => { meta = v; render(); }),
    backend.subscribe(`rooms/${code}/settings`, (v) => { settings = normalizeSettings(v); render(); }),
    backend.subscribe(`rooms/${code}/teams`, (v) => { teams = v ?? {}; renderTeams(); }),
    backend.subscribe(`rooms/${code}/players`, (v) => { players = v ?? {}; renderPlayers(); }),
    backend.subscribe(`rooms/${code}/experts`, (v) => { experts = v ?? {}; renderJigsawStatus(); }),
  ];
}

const board = () => {
  if (!meta) return null;
  return getBoard(content, mode() === 'jigsaw' ? $('jig-board').value : meta.boardId);
};
// 결과 집계에 쓰는 판: 직소는 네 도식 전체
const resultBoard = () => (mode() === 'jigsaw' ? allBoard(content) : board());

async function changeSettings(mutate) {
  if (meta?.status === 'ended') return;
  const next = structuredClone(settings);
  mutate(next);
  settings = next;
  render();
  await saveSettings(backend, code, next);
}

function render() {
  const b = board();
  if (!meta || !b) return;
  $('room-info').textContent = mode() === 'jigsaw' ? `${meta.classLabel} · 직소` : `${meta.classLabel} · ${b.title}`;
  $('status-text').textContent = STATUS_TEXT[meta.status] ?? meta.status;
  $('btn-start').disabled = meta.status === 'running' || meta.status === 'ended';
  $('btn-pause').disabled = meta.status !== 'running';
  $('btn-end').disabled = meta.status === 'ended';
  $('blank-count').textContent = `빈칸 ${blankCount(b, settings.blanks)}개`;
  $('opt-cross').checked = settings.crossLinks;
  $('opt-cross').disabled = findCrossLinks(content, b.id).length === 0;
  $('opt-hints').checked = settings.hints;
  $('opt-solo-reasons').checked = settings.soloReasons;
  $('opt-team-bonus').checked = settings.teamBonus;
  applyModeVisibility();
  const ended = meta.status === 'ended';
  for (const id of ['all-blank', 'all-show', 'easy-blank', 'opt-cross', 'opt-hints', 'opt-solo-reasons', 'opt-team-bonus', 'add-missed']) $(id).disabled = ended;
  $('opt-cross').disabled = ended || (mode() !== 'jigsaw' && findCrossLinks(content, b.id).length === 0);
  if (mode() === 'jigsaw') renderJigsawControls();
  $('settings-note').textContent = ended
    ? '종료한 방은 점수가 확정되어 빈칸을 바꿀 수 없어요. 학생 화면에는 채우지 못한 칸의 정답이 보여요.'
    : mode() === 'solo'
      ? '칸을 누르면 빈칸 ↔ 보임이 바뀌어요. 개인전은 선생님이 종료한 뒤에 정답과 점수가 공개돼요.'
      : '칸을 누르면 빈칸 ↔ 보임이 바뀌어요. 화살표 번호를 누르면 "왜 이어질까?" 문제가 켜지고 꺼져요(번호 칸이 노선 색으로 칠해지고 ?가 붙으면 켜짐). 바꾼 내용은 학생 화면에 바로 반영돼요.';
  const handlers = {
    onCell: (id) => changeSettings((s) => { if (s.blanks[id]) delete s.blanks[id]; else s.blanks[id] = true; }),
  };
  if (mode() !== 'solo') {
    handlers.onArrow = (id) => changeSettings((s) => {
      const key = mode() === 'jigsaw' && document.querySelector('input[name="arrow-mode"]:checked').value === 'note' ? 'noteArrows' : 'why';
      if (s[key][id]) delete s[key][id]; else s[key][id] = true;
    });
  }
  renderBoard($('board'), b, {
    role: 'admin',
    settings: mode() === 'solo' ? { ...settings, why: {} } : settings,
    noteArrows: mode() === 'jigsaw' ? settings.noteArrows : {},
  }, handlers);
  renderTeams();
  renderPlayers();
}

function cellRow(tbody, values) {
  const tr = document.createElement('tr');
  for (const v of values) {
    const td = document.createElement('td');
    td.textContent = v;
    tr.appendChild(td);
  }
  tbody.appendChild(tr);
}

async function loadBonusSource() {
  const typed = $('team-room-code').value.trim();
  const codes = typed ? [typed] : rememberedRooms().filter((c) => c !== code);
  return findLatestTeamRoom(backend, { classLabel: meta.classLabel, boardId: meta.boardId, codes });
}

function renderPlayers() {
  const b = board();
  if (!b || mode() !== 'solo') return;
  const ended = meta.status === 'ended';
  const tbody = $('player-rows');
  tbody.innerHTML = '';
  $('solo-score-head').classList.toggle('hidden', !ended);
  if (ended) {
    soloRanking(players, b, settings, code).forEach((r, i) => {
      const p = normalizePlayer(players[r.memberId]);
      const filled = Object.keys(p.placements).filter((id) => settings.blanks[id]).length;
      cellRow(tbody, [`${i + 1}. ${r.name}`, p.online ? 'O' : '-', filled, r.submittedAt ? 'O' : 'X', `${r.score}점`]);
    });
  } else {
    for (const raw of Object.values(players)) {
      const p = normalizePlayer(raw);
      const filled = Object.keys(p.placements).filter((id) => settings.blanks[id]).length;
      cellRow(tbody, [p.name, p.online ? 'O' : '-', filled, p.submittedAt ? 'O' : 'X']);
    }
  }
  const showBonus = ended && settings.teamBonus;
  show('bonus-wrap', showBonus);
  if (showBonus) renderBonus(b);
}

async function renderBonus(b) {
  if (!bonusSource) bonusSource = await loadBonusSource();
  const tbody = $('bonus-rows');
  tbody.innerHTML = '';
  if (!bonusSource) {
    $('bonus-note').textContent = '같은 반·같은 도식의 팀전 방을 찾지 못했어요. "비교할 팀전 방 코드"에 팀전 방 코드를 쓰고 다시 열어 주세요.';
    return;
  }
  $('bonus-note').textContent = `${bonusSource.code}번 팀전 방의 모둠 구성을 썼어요.`;
  const teamScores = Object.fromEntries(ranking(bonusSource.teams, bonusSource.settings).map((r) => [r.teamNo, r.score]));
  for (const t of teamBonus(soloRanking(players, b, settings, code), bonusSource.teams)) {
    const base = teamScores[t.teamNo] ?? 0;
    cellRow(tbody, [`${t.teamNo}모둠`, base, t.average, Math.round((base + t.average) * 10) / 10, t.members.join(', ')]);
  }
}

function renderJigsawControls() {
  $('phase-text').textContent = PHASE_TEXT[meta.phase] ?? meta.phase;
  $('btn-expert').disabled = meta.phase !== 'choose' || meta.status === 'ended';
  $('btn-home').disabled = meta.phase !== 'expert' || meta.status === 'ended';
  const counts = PERIODS.map((p) => {
    const blanks = p.boards.reduce((n, id) => n + blankCount(getBoard(content, id), settings.blanks), 0);
    const notes = p.boards.reduce((n, id) => n + getBoard(content, id).arrows.filter((a) => settings.noteArrows[a.id]).length, 0);
    return { label: p.label, blanks, notes };
  });
  $('jig-counts').textContent = `빈칸 — ${counts.map((c) => `${c.label} ${c.blanks}`).join(' · ')}   |   설명 문장 화살표 — ${counts.map((c) => `${c.label} ${c.notes}`).join(' · ')} (시기마다 2~3개)`;
  renderJigsawStatus();
}

function renderJigsawStatus() {
  const box = $('jig-status');
  if (!meta || mode() !== 'jigsaw') return;
  box.innerHTML = '';
  if (meta.phase === 'choose') {
    box.appendChild(Object.assign(document.createElement('h2'), { textContent: '시기 선택' }));
    const table = document.createElement('table');
    const tbody = document.createElement('tbody');
    for (const [no, raw] of Object.entries(teams)) {
      const t = normalizeTeam(raw);
      const list = t.order.map((id) => `${t.members[id].name}(${t.members[id].period ? periodLabel(t.members[id].period) : '?'}${t.members[id].online ? '' : ', 나감'})`);
      const problem = teamPeriodProblem(t);
      cellRow(tbody, [`${no}모둠`, list.join(', '), problem ? PROBLEM_TEXT[problem] : '준비 완료']);
    }
    table.appendChild(tbody);
    box.appendChild(table);
  } else if (meta.phase === 'expert') {
    box.appendChild(Object.assign(document.createElement('h2'), { textContent: '전문가 집단' }));
    const table = document.createElement('table');
    const tbody = document.createElement('tbody');
    cellRow(tbody, ['집단', '시기', '모둠원', '단계', '완료']);
    for (const [gid, raw] of Object.entries(experts)) {
      const g = normalizeGroup(raw);
      cellRow(tbody, [gid, periodLabel(g.period), g.order.map((id) => g.members[id]?.name).join(', '), `${g.stage}/3`, g.done ? '완료' : '-']);
    }
    table.appendChild(tbody);
    box.appendChild(table);
  }
}

function renderTeams() {
  const b = resultBoard();
  if (!b || mode() === 'solo') return;
  const rows = ranking(teams, settings);
  $('team-rows').innerHTML = '';
  for (const r of rows) {
    const t = normalizeTeam(teams[r.teamNo]);
    const online = Object.values(t.members).filter((m) => m.online).length;
    const tr = document.createElement('tr');
    for (const v of [`${r.teamNo}모둠`, `${online}명`, r.locked, `${r.score}점`, t.members[t.placer]?.name ?? '-']) {
      const td = document.createElement('td');
      td.textContent = v;
      tr.appendChild(td);
    }
    $('team-rows').appendChild(tr);
  }
  $('accuracy').innerHTML = '';
  for (const a of cellAccuracy(teams, settings).filter((x) => x.rate < 1)) {
    const li = document.createElement('li');
    li.textContent = `${b.nodes[a.nodeId]?.card ?? a.nodeId} — 정답률 ${Math.round(a.rate * 100)}% (${a.correct}/${a.attempts})`;
    $('accuracy').appendChild(li);
  }
  $('why-answers').innerHTML = '';
  for (const arrow of b.arrows.filter((a) => settings.why[a.id])) {
    const answers = Object.entries(teams).flatMap(([no, raw]) =>
      (normalizeTeam(raw).why[arrow.id] ?? []).map((w) => ({ no, name: normalizeTeam(raw).members[w.by]?.name ?? '', text: w.text })));
    const div = document.createElement('div');
    div.className = 'panel';
    const h = document.createElement('b');
    h.textContent = `${arrow.id}: ${arrow.from.map((f) => b.nodes[f].card).join(', ')} → ${b.nodes[arrow.to].card}`;
    div.appendChild(h);
    const ul = document.createElement('ul');
    for (const a of answers) {
      const li = document.createElement('li');
      li.textContent = `${a.no}모둠 ${a.name}: ${a.text}`;
      ul.appendChild(li);
    }
    if (!answers.length) ul.innerHTML = '<li class="muted">아직 답이 없어요.</li>';
    div.appendChild(ul);
    $('why-answers').appendChild(div);
  }
}

async function setStatus(status) {
  await backend.update(`rooms/${code}/meta`, { status });
}

function downloadCsv() {
  const csv = mode() === 'solo' ? soloResultsCsv(meta, players, board(), settings, code) : resultsCsv(meta, teams, settings, resultBoard());
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `결과-${meta.classLabel}-${code}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('pin-ok').addEventListener('click', unlock);
$('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });
$('pin').addEventListener('input', () => { $('pin-error').textContent = ''; });
$('create-room').addEventListener('click', async () => {
  const label = $('class-label').value.trim();
  if (!label) {
    $('room-error').textContent = '반 이름을 써 주세요.';
    return;
  }
  const chosen = document.querySelector('input[name="mode"]:checked').value;
  const c = await createRoom(backend, { classLabel: label, mode: chosen, boardId: $('board-select').value });
  await openRoom(c);
});
$('open-room').addEventListener('click', () => openRoom($('open-code').value.trim()));
$('leave-room').addEventListener('click', () => {
  sessionStorage.removeItem('cr-admin-room');
  unsubs.forEach((u) => u());
  code = null;
  show('control-section', false);
  show('room-section', true);
});
$('btn-start').addEventListener('click', () => setStatus('running'));
$('btn-pause').addEventListener('click', () => setStatus('paused'));
$('btn-end').addEventListener('click', () => show('end-confirm', true));
$('btn-end-no').addEventListener('click', () => show('end-confirm', false));
$('btn-end-yes').addEventListener('click', async () => {
  show('end-confirm', false);
  await setStatus('ended');
});
// 지금 보이는 도식의 칸만 바꾸고, 다른 도식(직소)의 빈칸은 그대로 둬요.
function replaceBoardBlanks(s, newBlanks) {
  const b = board();
  for (const id of Object.keys(b.nodes)) delete s.blanks[id];
  Object.assign(s.blanks, newBlanks);
}
$('all-blank').addEventListener('click', () => changeSettings((s) => replaceBoardBlanks(s, Object.fromEntries(nodeIds(board()).map((id) => [id, true])))));
$('all-show').addEventListener('click', () => changeSettings((s) => replaceBoardBlanks(s, {})));
$('easy-blank').addEventListener('click', () => changeSettings((s) => replaceBoardBlanks(s, easyBlankSet(board()))));
$('jig-board').addEventListener('change', render);
async function changePhase(button, run) {
  $('phase-error').textContent = '';
  button.disabled = true; // a double click must not run it twice
  try {
    const r = await run();
    if (r.error === 'incomplete') {
      $('phase-error').textContent = `준비가 안 된 모둠: ${r.teams.map((t) => `${t}모둠`).join(', ')}. 모둠마다 고대·중세·근대가 모두 있고, 모두 시기를 골라야 해요.`;
    }
  } catch {
    $('phase-error').textContent = '연결이 불안정해요. 다시 눌러 주세요.';
  } finally {
    render();
  }
}
$('btn-expert').addEventListener('click', () => changePhase($('btn-expert'), () => startExpertPhase(backend, code, content)));
$('btn-home').addEventListener('click', () => changePhase($('btn-home'), () => startHomePhase(backend, code)));
$('opt-cross').addEventListener('change', (e) => changeSettings((s) => { s.crossLinks = e.target.checked; }));
$('opt-hints').addEventListener('change', (e) => changeSettings((s) => { s.hints = e.target.checked; }));
$('csv').addEventListener('click', downloadCsv);
$('opt-solo-reasons').addEventListener('change', (e) => changeSettings((s) => { s.soloReasons = e.target.checked; }));
$('opt-team-bonus').addEventListener('change', (e) => changeSettings((s) => { s.teamBonus = e.target.checked; }));
$('team-room-code').addEventListener('change', () => { bonusSource = null; renderPlayers(); });
$('add-missed').addEventListener('click', async () => {
  const source = await loadBonusSource();
  if (!source) {
    $('solo-note').textContent = '같은 반·같은 도식의 팀전 방을 찾지 못했어요. 팀전 방 코드를 직접 써 보세요.';
    return;
  }
  const b = board();
  const missed = missedNodes(source.teams, source.settings).filter((id) => b.nodes[id] && !settings.blanks[id]);
  await changeSettings((s) => { for (const id of missed) s.blanks[id] = true; });
  $('solo-note').textContent = `${source.code}번 팀전 방에서 많이 틀린 칸 ${missed.length}칸을 더 비웠어요.`;
});
for (const r of document.querySelectorAll('input[name="mode"]')) {
  r.addEventListener('change', () => {
    $('board-select-wrap').classList.toggle('hidden', document.querySelector('input[name="mode"]:checked').value === 'jigsaw');
  });
}

if (sessionStorage.getItem('cr-admin') === '1') start();
