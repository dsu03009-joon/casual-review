import { createBackend, withMode } from '../store/backend.js';
import { dispatchSoloAction, normalizeSettings, setPlayerOnline } from '../store/rooms.js';
import { loadBoards, getBoard } from '../logic/data.js';
import { reasonArrowFor, blankCount } from '../logic/board.js';
import { reasonOptions } from '../logic/deck.js';
import { normalizePlayer, soloDeck, scoreSolo } from '../logic/solo-engine.js';
import { renderBoard } from '../ui/board-view.js';
import { errorMessage } from '../ui/messages.js';
import { openSummary } from '../ui/summary-view.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const code = params.get('code');
const me = params.get('member');
const seed = `${code}:${me}`;
const playerPath = `rooms/${code}/players/${me}`;

let content;
let backend;
let board = null;
let meta = null;
let settings = normalizeSettings(null);
let player = normalizePlayer(null);
let selected = null;
let busy = false;
let infoTimer = null;

const running = () => meta?.status === 'running';
const ended = () => meta?.status === 'ended';
const locked = () => !!player.submittedAt || ended();

function say(text, isError = true) {
  $('message').textContent = text;
  $('message').className = isError ? 'error' : 'muted';
  clearTimeout(infoTimer);
  if (text) infoTimer = setTimeout(() => { $('message').textContent = ''; }, 4000);
}

async function act(action) {
  if (!board || busy) return 'busy';
  busy = true;
  try {
    const ctx = { board, settings, status: meta?.status, seed, now: Date.now() };
    const { error } = await dispatchSoloAction(backend, { code, memberId: me, action, ctx });
    if (error) say(errorMessage(error));
    return error;
  } catch {
    say('연결이 불안정해요. 다시 눌러 주세요.');
    return 'network';
  } finally {
    busy = false;
  }
}

function renderHeader() {
  const total = blankCount(board, settings.blanks);
  const filled = Object.keys(player.placements).filter((id) => settings.blanks[id]).length;
  $('header').textContent = `개인전 · ${player.name} · 빈칸 ${total}개 중 ${filled}개 채움`;
  if (ended()) {
    const { score } = scoreSolo(player, board, settings, seed);
    $('turn-line').textContent = `끝났어요! 내 점수 ${score}점. ✓ 표시 칸은 맞은 칸, 빨간 칸과 회색 점선 칸에는 정답이 적혀 있어요.`;
  } else if (player.submittedAt) $('turn-line').textContent = '제출했어요. 선생님이 끝내면 결과가 나와요.';
  else if (!running()) $('turn-line').textContent = '선생님이 시작하면 풀 수 있어요.';
  else $('turn-line').textContent = '빈칸을 고른 뒤 아래 카드를 눌러 넣으세요. 다 채우면 제출해요.';
}

function renderCellPanel() {
  const panel = $('cell-panel');
  const show = selected && player.placements[selected] && !locked() && running();
  panel.classList.toggle('hidden', !show);
  if (!show) return;
  panel.innerHTML = '';
  const title = document.createElement('b');
  title.textContent = `고른 칸: ${board.nodes[player.placements[selected]].card}`;
  const clear = Object.assign(document.createElement('button'), { textContent: '카드 빼기' });
  clear.addEventListener('click', async () => {
    const nodeId = selected;
    await act({ type: 'clear', nodeId });
  });
  panel.append(title, ' ', clear);
  const arrow = reasonArrowFor(board, selected);
  if (settings.soloReasons && arrow) {
    panel.appendChild(Object.assign(document.createElement('p'), { textContent: '이 칸은 왜 여기에 들어갈까?' }));
    const opts = document.createElement('div');
    opts.className = 'options';
    reasonOptions(arrow, seed).forEach((o, i) => {
      const b = document.createElement('button');
      b.textContent = o.text;
      if (player.reasons[selected] === i) b.classList.add('primary');
      b.addEventListener('click', () => act({ type: 'chooseReason', nodeId: selected, optionIndex: i }));
      opts.appendChild(b);
    });
    panel.appendChild(opts);
  }
}

function renderDeck() {
  $('deck-wrap').classList.toggle('hidden', ended());
  const deck = soloDeck(board, settings.blanks, player, seed);
  const box = $('deck');
  box.innerHTML = '';
  box.classList.toggle('disabled', locked() || !running());
  for (const id of deck) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'card';
    c.textContent = board.nodes[id].card;
    c.addEventListener('click', async () => {
      if (locked()) return say(errorMessage('submitted'));
      if (!running()) return say(errorMessage('not-running'));
      if (!selected) return say('먼저 카드를 넣을 빈칸을 골라요.');
      await act({ type: 'place', nodeId: selected, card: id });
    });
    box.appendChild(c);
  }
  if (!deck.length) box.innerHTML = '<span class="muted">남은 카드가 없어요.</span>';
  $('deck-hint').textContent = locked() ? '' : selected ? '고른 칸에 넣을 카드를 누르세요.' : '빈칸을 먼저 고르세요.';
  $('submit-btn').classList.toggle('hidden', locked());
  if (locked()) $('submit-confirm').classList.add('hidden');
}

// 활동이 끝나면 그 시대 도식을 한눈에 보는 노선도 팝업을 띄워요.
let summaryShown = false;
function showSummary() {
  const result = scoreSolo(player, board, settings, seed);
  const missed = {};
  for (const id of Object.keys(settings.blanks)) if (settings.blanks[id] && board.nodes[id] && !result.cells?.[id]?.cardCorrect) missed[id] = true;
  const total = blankCount(board, settings.blanks);
  openSummary({ board, blanks: settings.blanks, missed, stats: `${player.name} · 맞은 칸 ${total - Object.keys(missed).length} / ${total} · ${result.score}점` });
}

function render() {
  if (!board || !meta) return;
  renderHeader();
  $('summary-btn').classList.toggle('hidden', !ended());
  if (ended() && !summaryShown) {
    summaryShown = true;
    requestAnimationFrame(showSummary);
  }
  const soloResult = ended() ? scoreSolo(player, board, settings, seed) : null;
  renderBoard($('board'), board, { role: 'student', settings, placements: player.placements, selected, ended: ended(), soloResult }, {
    onCell: (nodeId) => {
      if (!settings.blanks[nodeId] || locked()) return;
      if (!running()) return say(errorMessage('not-running'));
      selected = selected === nodeId ? null : nodeId;
      render();
    },
  });
  renderCellPanel();
  renderDeck();
}

async function main() {
  if (!code || !me) {
    location.href = withMode('index.html');
    return;
  }
  content = await loadBoards();
  backend = await createBackend();
  if (!(await backend.get(playerPath))) {
    location.href = withMode(`index.html?code=${code}`);
    return;
  }
  await setPlayerOnline(backend, { code, memberId: me });
  backend.markOnDisconnect(`${playerPath}/online`, false);
  backend.onReconnect(() => setPlayerOnline(backend, { code, memberId: me }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') setPlayerOnline(backend, { code, memberId: me }).catch(() => {});
  });

  backend.subscribe(`rooms/${code}/meta`, (v) => {
    meta = v;
    board = v ? getBoard(content, v.boardId) : null;
    render();
  });
  backend.subscribe(`rooms/${code}/settings`, (v) => {
    settings = normalizeSettings(v);
    if (selected && !settings.blanks[selected]) selected = null;
    render();
  });
  backend.subscribe(playerPath, (v) => {
    player = normalizePlayer(v);
    render();
  });
}

$('summary-btn').addEventListener('click', () => { if (board && ended()) showSummary(); });
$('submit-btn').addEventListener('click', () => $('submit-confirm').classList.remove('hidden'));
$('submit-no').addEventListener('click', () => $('submit-confirm').classList.add('hidden'));
$('submit-yes').addEventListener('click', async () => {
  $('submit-confirm').classList.add('hidden');
  const error = await act({ type: 'submit' });
  if (!error) {
    selected = null;
    say('제출했어요!', false);
  }
});

main().catch(() => say('서버에 연결하지 못했어요. 새로고침해 주세요.'));
