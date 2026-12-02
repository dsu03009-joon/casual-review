import { createBackend } from '../store/backend.js';
import { normalizeSettings } from '../store/rooms.js';
import { ranking, soloRanking } from '../logic/results.js';
import { loadBoards, getBoard } from '../logic/data.js';
import { teamColor } from '../ui/colors.js';

const $ = (id) => document.getElementById(id);
const code = new URLSearchParams(location.search).get('code');
const STATUS_TEXT = { lobby: '곧 시작해요', running: '진행 중', paused: '잠시 멈춤', ended: '끝' };

let settings = normalizeSettings(null);
let teams = {};
let players = {};
let meta = null;
let content = null;

function row(values) {
  const tr = document.createElement('tr');
  for (const v of values) {
    const td = document.createElement('td');
    td.textContent = v;
    tr.appendChild(td);
  }
  $('rows').appendChild(tr);
}

function renderSolo() {
  $('routes').innerHTML = '';
  $('solo-table').classList.remove('hidden');
  $('head').innerHTML = '<tr><th>순위</th><th>이름</th><th>점수</th></tr>';
  $('rows').innerHTML = '';
  const list = Object.values(players).filter(Boolean);
  if (meta.status !== 'ended') {
    $('solo-line').textContent = `제출 ${list.filter((p) => p.submittedAt).length} / ${list.length}명`;
    return;
  }
  $('solo-line').textContent = '';
  soloRanking(players, getBoard(content, meta.boardId), settings, code).slice(0, 10)
    .forEach((r, i) => row([`${i + 1}위`, r.name, `${r.score}점`]));
}

// 모둠마다 자기 색 노선이 확정한 칸 수만큼 역을 따라 뻗어 나가요.
function routeRow(r, i, total) {
  const li = document.createElement('li');
  li.className = 'route';
  li.style.setProperty('--team', teamColor(r.teamNo));
  const rank = Object.assign(document.createElement('span'), { className: 'rank', textContent: String(i + 1) });
  rank.setAttribute('aria-label', `${i + 1}위`);
  const team = Object.assign(document.createElement('span'), { className: 'team' });
  team.append(document.createElement('i'), `${r.teamNo}모둠`);
  const cell = document.createElement('div');
  cell.className = 'track-cell';
  const track = document.createElement('div');
  track.className = 'track';
  track.setAttribute('aria-hidden', 'true');
  const run = document.createElement('div');
  run.className = 'run';
  const frac = total > 1 ? Math.max(0, Math.min(r.locked, total) - 1) / (total - 1) : (r.locked ? 1 : 0);
  run.style.width = `calc((100% - 24px) * ${frac.toFixed(4)})`;
  if (!r.locked) run.style.display = 'none';
  track.appendChild(run);
  if (total > 0 && total <= 30) {
    const stops = document.createElement('div');
    stops.className = 'stops';
    for (let k = 0; k < total; k++) stops.appendChild(Object.assign(document.createElement('span'), { className: k < r.locked ? 'stop on' : 'stop' }));
    track.appendChild(stops);
  }
  const count = Object.assign(document.createElement('div'), { className: 'track-count', textContent: `확정 ${r.locked}${total ? ` / ${total}` : ''}칸` });
  cell.append(track, count);
  const pts = Object.assign(document.createElement('span'), { className: 'pts', textContent: String(r.score) });
  pts.appendChild(Object.assign(document.createElement('small'), { textContent: ' 점' }));
  li.append(rank, team, cell, pts);
  return li;
}

const PHASE_LINE = { choose: '시기 고르기', expert: '전문가 집단 활동', home: '모집단 활동' };

function render() {
  if (!meta || !content) return;
  if (meta.mode === 'solo') return renderSolo();
  $('solo-table').classList.add('hidden');
  $('routes').innerHTML = '';
  if (meta.mode === 'jigsaw') {
    $('solo-line').textContent = PHASE_LINE[meta.phase] ?? '';
    // 순위는 모집단 활동부터 보여 줘요.
    if (meta.phase !== 'home' && meta.status !== 'ended') return;
  } else {
    $('solo-line').textContent = '';
  }
  const total = Object.values(settings.blanks ?? {}).filter(Boolean).length;
  ranking(teams, settings).forEach((r, i) => $('routes').appendChild(routeRow(r, i, total)));
}

async function main() {
  if (!code) {
    $('error').textContent = '주소에 방 코드가 없어요.';
    return;
  }
  const backend = await createBackend();
  content = await loadBoards();
  $('code-line').textContent = code;
  backend.subscribe(`rooms/${code}/meta`, (m) => {
    meta = m;
    if (!meta) {
      $('error').textContent = '그런 방이 없어요.';
      return;
    }
    $('sub-line').textContent = [meta.classLabel, meta.boardId ? getBoard(content, meta.boardId)?.title : '', { team: '팀전', solo: '개인전', jigsaw: '직소' }[meta.mode]].filter(Boolean).join(' · ');
    $('title').textContent = meta.mode === 'solo' ? '개인전 순위' : '모둠 노선도';
    $('status').textContent = STATUS_TEXT[meta.status] ?? meta.status;
    render();
  });
  backend.subscribe(`rooms/${code}/settings`, (v) => { settings = normalizeSettings(v); render(); });
  backend.subscribe(`rooms/${code}/teams`, (v) => { teams = v ?? {}; render(); });
  backend.subscribe(`rooms/${code}/players`, (v) => { players = v ?? {}; render(); });
}

main().catch(() => { $('error').textContent = '서버에 연결하지 못했어요. 새로고침해 주세요.'; });
