import { createBackend, withMode } from '../store/backend.js';
import { dispatchTeamAction, normalizeSettings } from '../store/rooms.js';
import { loadBoards, getBoard, findCrossLinks } from '../logic/data.js';
import { deckFor, hintCards, crossOptions } from '../logic/deck.js';
import { reasonArrowFor } from '../logic/board.js';
import { normalizeTeam } from '../logic/team-engine.js';
import { teamScore } from '../logic/scoring.js';
import { renderBoard } from '../ui/board-view.js';
import { errorMessage, josa, whyQuestion } from '../ui/messages.js';
import { teamColor, inkOn } from '../ui/colors.js';
import { openSummary } from '../ui/summary-view.js';
import { blankCount } from '../logic/board.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const code = params.get('code');
const teamNo = params.get('team');
const me = params.get('member');
const seed = `${code}:${teamNo}`;
const teamPath = `rooms/${code}/teams/${teamNo}`;

let content;
let backend;
let board = null;
let meta = null;
let settings = normalizeSettings(null);
let team = normalizeTeam(null);
let prevTeam = null;
let selected = null;
let flashNodeId = null;
let flashTimer = null;
let infoTimer = null;
let repairing = false;
let loaded = false;
const drafts = {};

const nameOf = (id) => team.members[id]?.name ?? '?';
const myTurn = () => team.placer === me && !team.pending;
const running = () => meta?.status === 'running';

function say(text, isError = true) {
  $('message').textContent = text;
  $('message').className = isError ? 'error' : 'muted';
  clearTimeout(infoTimer);
  if (text) infoTimer = setTimeout(() => { $('message').textContent = ''; }, 4000);
}

let busy = false;

async function act(action, { quiet = false } = {}) {
  if (!board) return 'not-ready';
  if (busy && !quiet) return 'busy'; // a double click must not undo the feedback of the first one
  if (!quiet) busy = true;
  try {
    const ctx = { board, settings, status: meta?.status, seed, now: Date.now(), crossLinks: findCrossLinks(content, board.id) };
    const { error } = await dispatchTeamAction(backend, { code, teamNo, action: { ...action, memberId: action.memberId ?? me }, ctx });
    if (error && !quiet) say(errorMessage(error));
    return error;
  } catch {
    if (!quiet) say('연결이 불안정해요. 다시 눌러 주세요.');
    return 'network';
  } finally {
    if (!quiet) busy = false;
  }
}

async function rejoin() {
  const self = team.members[me];
  if (!self) return;
  await dispatchTeamAction(backend, { code, teamNo, action: { type: 'join', memberId: me, name: self.name, device: self.device }, ctx: { now: Date.now() } }).catch(() => {});
}

// Someone closed their Chromebook while it was their turn: the first online member passes it on.
function repairTurn() {
  if (repairing || !running()) return;
  const online = team.order.filter((id) => team.members[id]?.online);
  if (online[0] !== me) return;
  const stuck = [team.placer, team.pending?.explainer].find((id) => id && !team.members[id]?.online);
  if (!stuck) return;
  repairing = true;
  act({ type: 'markAway', target: stuck }, { quiet: true }).finally(() => { repairing = false; });
}

function noticeChanges() {
  if (!prevTeam) return;
  if (team.attempts.length > prevTeam.attempts.length) {
    const last = team.attempts[team.attempts.length - 1];
    if (!last.correct) {
      flashNodeId = last.nodeId;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => { flashNodeId = null; render(); }, 1500);
      say('틀렸어요. 카드가 돌아갔어요.');
    }
  }
  for (const [nodeId, cell] of Object.entries(team.cells)) {
    if (prevTeam.cells[nodeId] || cell.reasonCorrect === null || cell.reasonCorrect === undefined) continue;
    const arrow = reasonArrowFor(board, nodeId);
    if (arrow) say(`${cell.reasonCorrect ? '근거도 맞았어요!' : '근거는 틀렸어요.'} 정답 근거: ${arrow.reason}`, !cell.reasonCorrect);
  }
  if (selected && (team.cells[selected] || !settings.blanks[selected])) selected = null;
}

function renderHeader() {
  const score = teamScore(team, settings);
  const header = $('header');
  header.innerHTML = '';
  const chip = Object.assign(document.createElement('span'), { className: 'team-chip', textContent: `${teamNo}모둠` });
  chip.style.setProperty('--team', teamColor(teamNo));
  chip.style.setProperty('--team-ink', inkOn(teamColor(teamNo)));
  const who = Object.assign(document.createElement('span'), { textContent: nameOf(me) });
  who.style.fontWeight = '700';
  const pts = Object.assign(document.createElement('span'), { className: 'score', textContent: `${score}점` });
  header.append(chip, who, pts);
  if (!meta) return;
  $('summary-btn').classList.toggle('hidden', meta.status !== 'ended');
  if (meta.status === 'ended') $('turn-line').textContent = '활동이 끝났어요. 수고했어요! 회색 점선 칸은 채우지 못한 칸의 정답이에요.';
  else if (!running()) $('turn-line').textContent = '선생님이 시작하면 풀 수 있어요.';
  else if (team.pending) {
    const who = nameOf(team.pending.explainer);
    $('turn-line').textContent = team.pending.explainer === me
      ? '내가 근거를 고를 차례예요. 고르기 전에 넣은 친구에게 이유를 물어보세요.'
      : `${who}${josa(who, '이', '가')} 근거를 고르는 중이에요.`;
  } else if (team.placer === me) $('turn-line').textContent = '내 차례예요. 빈칸을 고른 뒤 아래 카드를 눌러 넣으세요.';
  else $('turn-line').textContent = `지금 차례: ${nameOf(team.placer)}`;
}

function renderReason() {
  const p = team.pending;
  const panel = $('reason-panel');
  panel.classList.toggle('hidden', !p);
  if (!p) return;
  panel.innerHTML = '';
  const title = document.createElement('b');
  const arrow = board.arrows.find((a) => a.id === p.arrowId);
  title.textContent = `${board.nodes[p.nodeId].card} — 왜 여기에 들어갈까? (${arrow?.id ?? ''})`;
  panel.appendChild(title);
  const opts = document.createElement('div');
  opts.className = 'options';
  p.options.forEach((o, i) => {
    const b = document.createElement('button');
    b.textContent = o.text;
    b.disabled = p.explainer !== me || !running();
    b.addEventListener('click', () => {
      for (const other of opts.querySelectorAll('button')) other.disabled = true;
      act({ type: 'chooseReason', optionIndex: i });
    });
    opts.appendChild(b);
  });
  panel.appendChild(opts);
}

function renderDeck() {
  const deck = deckFor(board, settings.blanks, team.cells, seed).filter((id) => id !== team.pending?.nodeId);
  const hinted = selected && team.hints[selected] ? hintCards(deck, selected, seed) : [];
  const box = $('deck');
  box.innerHTML = '';
  box.classList.toggle('disabled', !myTurn() || !running());
  for (const id of deck) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'card' + (hinted.includes(id) ? ' highlight' : '');
    c.textContent = board.nodes[id].card;
    c.addEventListener('click', async () => {
      if (!running()) return say(errorMessage('not-running'));
      if (!myTurn()) return say(team.pending ? errorMessage('pending-exists') : errorMessage('not-your-turn'));
      if (!selected) return say('먼저 카드를 넣을 빈칸을 골라요.');
      const nodeId = selected;
      selected = null;
      await act({ type: 'place', nodeId, card: id });
    });
    box.appendChild(c);
  }
  if (!deck.length) box.innerHTML = '<span class="muted">남은 카드가 없어요.</span>';
  $('deck-hint').textContent = myTurn() && running()
    ? (selected ? `고른 칸에 넣을 카드를 누르세요.` : '빈칸을 먼저 고르세요.')
    : '';
  const canHint = settings.hints && myTurn() && running() && selected && !team.hints[selected];
  $('hint-btn').classList.toggle('hidden', !canHint);
}

function renderCross() {
  const links = settings.crossLinks ? findCrossLinks(content, board.id) : [];
  const panel = $('cross-panel');
  panel.classList.toggle('hidden', links.length === 0);
  if (!links.length) return;
  panel.innerHTML = '<b>시대 잇기</b> <span class="muted">2명이 같은 답을 고르면 제출돼요.</span>';
  for (const link of links) {
    const mine = link.a.board === board.id ? link.a : link.b;
    const other = link.a.board === board.id ? link.b : link.a;
    const otherBoard = getBoard(content, other.board);
    const state = team.cross[link.id] ?? { votes: {}, done: false, correct: false };
    const open = !settings.blanks[mine.node] || team.cells[mine.node];
    const div = document.createElement('div');
    div.className = 'panel';
    const q = document.createElement('p');
    q.textContent = `${link.id}: [${board.title}] ${open ? board.nodes[mine.node].card : '???'} ↔ [${otherBoard.title}] ${otherBoard.nodes[other.node].card}, 어떻게 이어질까?`;
    div.appendChild(q);
    if (!open) {
      div.appendChild(Object.assign(document.createElement('p'), { className: 'muted', textContent: '이쪽 칸을 먼저 채워요.' }));
    } else if (state.done) {
      div.appendChild(Object.assign(document.createElement('p'), { textContent: state.correct ? '정답! 보너스 2점' : `아쉬워요. 정답: ${link.reason}` }));
    } else {
      const opts = document.createElement('div');
      opts.className = 'options';
      crossOptions(link, seed).forEach((o, i) => {
        const b = document.createElement('button');
        const voters = Object.entries(state.votes).filter(([, v]) => v === i).map(([id]) => nameOf(id));
        b.textContent = o.text + (voters.length ? `  (${voters.join(', ')})` : '');
        if (state.votes[me] === i) b.classList.add('primary');
        b.disabled = !running();
        b.addEventListener('click', () => act({ type: 'crossVote', xId: link.id, optionIndex: i }));
        opts.appendChild(b);
      });
      div.appendChild(opts);
    }
    panel.appendChild(div);
  }
}

function renderWhy() {
  const arrows = board.arrows.filter((a) => settings.why[a.id]);
  const panel = $('why-panel');
  for (const t of panel.querySelectorAll('textarea')) drafts[t.dataset.arrow] = t.value;
  panel.classList.toggle('hidden', arrows.length === 0);
  if (!arrows.length) return;
  panel.innerHTML = '<b>왜 이어질까?</b>';
  for (const arrow of arrows) {
    const div = document.createElement('div');
    div.className = 'panel';
    div.id = `why-${arrow.id}`;
    const known = (id) => !settings.blanks[id] || !!team.cells[id] || meta?.status === 'ended';
    const allKnown = [...arrow.from, arrow.to].every(known);
    div.appendChild(Object.assign(document.createElement('p'), { textContent: `${arrow.id}. ${whyQuestion(board, arrow, known)}` }));
    const mine = (team.why[arrow.id] ?? []).filter((w) => w.by === me);
    if (mine.length) {
      div.appendChild(Object.assign(document.createElement('p'), { textContent: `내 답: ${mine[mine.length - 1].text}` }));
      div.appendChild(Object.assign(document.createElement('p'), {
        className: 'muted',
        textContent: allKnown ? `예시 답안: ${arrow.reason}` : '양쪽 칸을 다 채우면 예시 답안이 열려요.',
      }));
    } else {
      const ta = document.createElement('textarea');
      ta.rows = 2;
      ta.style.width = '100%';
      ta.dataset.arrow = arrow.id;
      ta.value = drafts[arrow.id] ?? '';
      const err = Object.assign(document.createElement('p'), { className: 'error' });
      ta.addEventListener('input', () => { err.textContent = ''; });
      const btn = Object.assign(document.createElement('button'), { textContent: '제출' });
      btn.addEventListener('click', async () => {
        if (!ta.value.trim()) {
          err.textContent = errorMessage('empty-answer');
          return;
        }
        const error = await act({ type: 'why', arrowId: arrow.id, text: ta.value });
        if (!error) delete drafts[arrow.id];
      });
      div.append(ta, btn, err);
    }
    panel.appendChild(div);
  }
}

// 활동이 끝나면 그 시대 도식을 한눈에 보는 노선도 팝업을 띄워요.
let summaryShown = false;
function showSummary() {
  const missed = {};
  for (const id of Object.keys(settings.blanks)) if (settings.blanks[id] && board.nodes[id] && !team.cells[id]) missed[id] = true;
  const total = blankCount(board, settings.blanks);
  const done = total - Object.keys(missed).length;
  openSummary({ board, blanks: settings.blanks, missed, stats: `${teamNo}모둠 · 확정 ${done} / ${total}칸 · ${teamScore(team, settings)}점` });
}

function render() {
  if (!board || !meta) return;
  renderHeader();
  if (meta.status === 'ended' && !summaryShown) {
    summaryShown = true;
    requestAnimationFrame(showSummary);
  }
  renderReason();
  renderBoard($('board'), board, { role: 'student', settings, team, flashNodeId, selected, ended: meta.status === 'ended' }, {
    onCell: (nodeId) => {
      if (!settings.blanks[nodeId] || team.cells[nodeId]) return;
      if (!running()) return say(errorMessage('not-running'));
      if (!myTurn()) return say(team.pending ? errorMessage('pending-exists') : errorMessage('not-your-turn'));
      selected = selected === nodeId ? null : nodeId;
      render();
    },
    onArrow: (arrowId) => {
      if (!settings.why[arrowId]) return;
      const target = document.getElementById(`why-${arrowId}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target?.querySelector('textarea')?.focus();
    },
  });
  renderDeck();
  renderCross();
  renderWhy();
}

async function main() {
  if (!code || !teamNo || !me) {
    location.href = withMode('index.html');
    return;
  }
  content = await loadBoards();
  backend = await createBackend();
  const first = normalizeTeam(await backend.get(teamPath));
  const self = first.members[me];
  if (!self) {
    location.href = withMode(`index.html?code=${code}`);
    return;
  }
  await dispatchTeamAction(backend, { code, teamNo, action: { type: 'join', memberId: me, name: self.name, device: self.device }, ctx: { now: Date.now() } });
  backend.markOnDisconnect(`${teamPath}/members/${me}/online`, false);
  backend.onReconnect(rejoin);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rejoin(); });
  window.addEventListener('pagehide', () => { act({ type: 'leave' }, { quiet: true }); });

  backend.subscribe(`rooms/${code}/meta`, (v) => {
    meta = v;
    board = v ? getBoard(content, v.boardId) : null;
    render();
  });
  backend.subscribe(`rooms/${code}/settings`, (v) => {
    settings = normalizeSettings(v);
    render();
  });
  backend.subscribe(teamPath, (v) => {
    prevTeam = loaded ? team : null;
    loaded = true;
    team = normalizeTeam(v);
    if (board) noticeChanges();
    render();
    repairTurn();
  });
}

$('summary-btn').addEventListener('click', () => { if (board) showSummary(); });

$('hint-btn').addEventListener('click', () => {
  if (selected) act({ type: 'hint', nodeId: selected });
});

main().catch(() => say('서버에 연결하지 못했어요. 새로고침해 주세요.'));
