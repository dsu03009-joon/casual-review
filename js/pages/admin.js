import { adminPinHash } from '../config.js';
import { createBackend, withMode } from '../store/backend.js';
import { createRoom, getRoom, saveSettings, normalizeSettings } from '../store/rooms.js';
import { loadBoards, getBoard, findCrossLinks } from '../logic/data.js';
import { blankCount, easyBlankSet, nodeIds } from '../logic/board.js';
import { ranking, cellAccuracy, resultsCsv } from '../logic/results.js';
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
let unsubs = [];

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
  for (const b of content.boards) $('board-select').add(new Option(b.title, b.id));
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
  ];
}

const board = () => (meta ? getBoard(content, meta.boardId) : null);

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
  $('room-info').textContent = `${meta.classLabel} · ${b.title}`;
  $('status-text').textContent = STATUS_TEXT[meta.status] ?? meta.status;
  $('btn-start').disabled = meta.status === 'running' || meta.status === 'ended';
  $('btn-pause').disabled = meta.status !== 'running';
  $('btn-end').disabled = meta.status === 'ended';
  $('blank-count').textContent = `빈칸 ${blankCount(b, settings.blanks)}개`;
  $('opt-cross').checked = settings.crossLinks;
  $('opt-cross').disabled = findCrossLinks(content, b.id).length === 0;
  $('opt-hints').checked = settings.hints;
  const ended = meta.status === 'ended';
  for (const id of ['all-blank', 'all-show', 'easy-blank', 'opt-cross', 'opt-hints']) if (ended) $(id).disabled = true;
  $('settings-note').textContent = ended
    ? '종료한 방은 점수가 확정되어 빈칸을 바꿀 수 없어요. 학생 화면에는 채우지 못한 칸의 정답이 회색으로 보여요.'
    : '칸을 누르면 빈칸 ↔ 보임이 바뀌어요. 화살표 번호를 누르면 "왜 이어질까?" 문제가 켜지고 꺼져요(파란색 = 켜짐). 바꾼 내용은 학생 화면에 바로 반영돼요.';
  renderBoard($('board'), b, { role: 'admin', settings }, {
    onCell: (id) => changeSettings((s) => { if (s.blanks[id]) delete s.blanks[id]; else s.blanks[id] = true; }),
    onArrow: (id) => changeSettings((s) => { if (s.why[id]) delete s.why[id]; else s.why[id] = true; }),
  });
  renderTeams();
}

function renderTeams() {
  const b = board();
  if (!b) return;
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
  const csv = resultsCsv(meta, teams, settings, board());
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
  const c = await createRoom(backend, { classLabel: label, boardId: $('board-select').value });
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
$('all-blank').addEventListener('click', () => changeSettings((s) => { s.blanks = Object.fromEntries(nodeIds(board()).map((id) => [id, true])); }));
$('all-show').addEventListener('click', () => changeSettings((s) => { s.blanks = {}; }));
$('easy-blank').addEventListener('click', () => changeSettings((s) => { s.blanks = easyBlankSet(board()); }));
$('opt-cross').addEventListener('change', (e) => changeSettings((s) => { s.crossLinks = e.target.checked; }));
$('opt-hints').addEventListener('change', (e) => changeSettings((s) => { s.hints = e.target.checked; }));
$('csv').addEventListener('click', downloadCsv);

if (sessionStorage.getItem('cr-admin') === '1') start();
