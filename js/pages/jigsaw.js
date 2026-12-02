// 직소 학생 화면: 시기 고르기 → 전문가 집단(빈칸 사다리 + 설명 문장) → 모집단(함께 전체 도식 채우기)
import { createBackend, withMode } from '../store/backend.js';
import {
  normalizeSettings, choosePeriod, saveNote, dispatchExpertAction, dispatchHomeAction, normalizeGroup, joinExpertGroup,
} from '../store/rooms.js';
import { loadBoards, getBoard } from '../logic/data.js';
import { deckFor, hintCards, crossOptions } from '../logic/deck.js';
import { reasonArrowFor } from '../logic/board.js';
import { normalizeTeam } from '../logic/team-engine.js';
import { teamScore } from '../logic/scoring.js';
import { PERIODS, periodLabel, periodBoard, allBoard, periodOfNode } from '../logic/periods.js';
import { stageBlanks, noteArrowsFor, teamPeriodProblem } from '../logic/jigsaw.js';
import { renderBoards } from '../ui/board-view.js';
import { errorMessage, josa, whyQuestion } from '../ui/messages.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const code = params.get('code');
const teamNo = params.get('team');
const me = params.get('member');
const teamPath = `rooms/${code}/teams/${teamNo}`;

let content;
let backend;
let all = null; // 네 도식을 합친 판 (모집단 채점용)
let meta = null;
let settings = normalizeSettings(null);
let team = normalizeTeam(null);
let group = null;
let groupId = null;
let unsubGroup = null;
let notes = {};
let prev = null; // the previous state of whatever is being played (group or team)
let selected = null;
let activePeriod = null;
let flashNodeId = null;
let flashTimer = null;
let infoTimer = null;
let repairing = false;
let busy = false;
const drafts = {};
const editing = {};

const phase = () => meta?.phase ?? 'choose';
const running = () => meta?.status === 'running';
const ended = () => meta?.status === 'ended';
const myPeriod = () => team.members[me]?.period ?? null;
const inExpert = () => phase() === 'expert' && !ended();
// 시기를 아직 안 고른 학생(늦게 온 학생 포함)은 언제든 시기 고르기 화면을 봐요.
const choosing = () => !ended() && (phase() === 'choose' || ((phase() === 'expert' || phase() === 'home') && !myPeriod()));
let joiningGroup = false;
const homeCtx = () => ({
  board: all, settings, status: meta?.status, seed: `${code}:${teamNo}`, now: Date.now(),
  crossLinks: content.crossLinks, periodOfNode: (id) => periodOfNode(content, id),
});

function say(text, isError = true) {
  $('message').textContent = text;
  $('message').className = isError ? 'error' : 'muted';
  clearTimeout(infoTimer);
  if (text) infoTimer = setTimeout(() => { $('message').textContent = ''; }, 4000);
}

// ---------- 지금 화면이 다루는 판 ----------

function expertBoard() {
  return group?.period ? periodBoard(content, group.period) : null;
}

function game() {
  if (inExpert()) {
    if (!group) return null;
    const board = expertBoard();
    const blanks = stageBlanks(board, settings.blanks, group.stage);
    return {
      kind: 'expert', state: group, logicBoard: board, shown: [board],
      settings: { ...settings, blanks, why: {}, crossLinks: false, hints: true },
      seed: `${code}:${groupId}`,
    };
  }
  if (phase() === 'home' || ended()) {
    // 모집단에서는 고대·중세·근대를 한 화면에 이어 붙여 옆으로 넘기며 봐요.
    return { kind: 'home', state: team, logicBoard: all, shown: [all], settings, seed: `${code}:${teamNo}` };
  }
  return null;
}

const nameIn = (state, id) => state?.members[id]?.name ?? '?';
const expertsOnline = (period) => team.order.filter((id) => team.members[id]?.online && team.members[id].period === period);
// 모집단: 내 시기이거나, 그 시기 전문가가 지금 없으면 대신 할 수 있어요.
const mayActFor = (period) => myPeriod() === period || expertsOnline(period).length === 0;

function canPlace(g) {
  if (!running() || g.state.pending) return false;
  return g.kind === 'expert' ? g.state.placer === me : true;
}

// ---------- 동작 보내기 ----------

async function act(kind, action, { quiet = false } = {}) {
  if (busy && !quiet) return 'busy';
  if (!quiet) busy = true;
  try {
    const full = { ...action, memberId: action.memberId ?? me };
    let res;
    if (kind === 'expert') {
      const ctx = { board: expertBoard(), settings, status: meta?.status, seed: `${code}:${groupId}`, now: Date.now() };
      res = await dispatchExpertAction(backend, { code, groupId, action: full, ctx });
    } else {
      res = await dispatchHomeAction(backend, { code, teamNo, action: full, ctx: homeCtx() });
    }
    if (res.error && !quiet) say(errorMessage(res.error));
    return res.error;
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
  const join = { type: 'join', memberId: me, name: self.name, device: self.device };
  await dispatchHomeAction(backend, { code, teamNo, action: join, ctx: homeCtx() }).catch(() => {});
  if (groupId && group?.members[me]) {
    await dispatchExpertAction(backend, { code, groupId, action: join, ctx: { now: Date.now() } }).catch(() => {});
  }
}

// 차례인 친구가 나가면, 지금 접속한 첫 번째 친구가 차례를 넘겨요.
function repairTurn() {
  const g = game();
  if (!g || repairing || !running()) return;
  const s = g.state;
  const online = s.order.filter((id) => s.members[id]?.online);
  if (online[0] !== me) return;
  const roles = g.kind === 'expert' ? [s.placer, s.pending?.explainer] : [s.pending?.explainer];
  const stuck = roles.find((id) => id && !s.members[id]?.online);
  if (!stuck) return;
  repairing = true;
  act(g.kind, { type: 'markAway', target: stuck }, { quiet: true }).finally(() => { repairing = false; });
}

function noticeChanges(g) {
  if (!prev || prev.kind !== g.kind) return;
  const before = prev.state;
  const now = g.state;
  if (g.kind === 'expert' && now.stage > before.stage) say(`${now.stage}단계로 올라가요! 빈칸이 늘어났어요.`, false);
  if (g.kind === 'expert' && now.done && !before.done) say('사다리를 다 올랐어요! 이제 설명 문장을 써요.', false);
  if (now.attempts.length > before.attempts.length) {
    const last = now.attempts[now.attempts.length - 1];
    if (!last.correct) {
      flashNodeId = last.nodeId;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => { flashNodeId = null; render(); }, 1500);
      say('틀렸어요. 카드가 돌아갔어요.');
    }
  }
  for (const [nodeId, cell] of Object.entries(now.cells)) {
    if (before.cells[nodeId] || cell.reasonCorrect === null || cell.reasonCorrect === undefined) continue;
    const arrow = reasonArrowFor(g.logicBoard, nodeId);
    if (arrow) say(`${cell.reasonCorrect ? '근거도 맞았어요!' : '근거는 틀렸어요.'} 정답 근거: ${arrow.reason}`, !cell.reasonCorrect);
  }
}

function afterChange() {
  const g = game();
  if (g) {
    noticeChanges(g);
    if (selected && (g.state.cells[selected] || !g.settings.blanks[selected])) selected = null;
    prev = { kind: g.kind, state: g.state };
  }
  render();
  repairTurn();
}

// ---------- 시기 고르기 ----------

function renderChoose() {
  const box = $('period-buttons');
  box.innerHTML = '';
  for (const p of PERIODS) {
    const b = document.createElement('button');
    b.textContent = p.label;
    if (myPeriod() === p.id) b.classList.add('primary');
    b.addEventListener('click', async () => {
      try {
        const { error } = await choosePeriod(backend, { code, teamNo, memberId: me, period: p.id });
        if (error) say(errorMessage(error));
      } catch {
        say('연결이 불안정해요. 다시 눌러 주세요.');
      }
    });
    box.appendChild(b);
  }
  const list = $('choose-list');
  list.innerHTML = '';
  for (const id of team.order) {
    const m = team.members[id];
    const li = document.createElement('li');
    li.textContent = `${m.name}: ${m.period ? periodLabel(m.period) : '아직 안 골랐어요'}${m.online ? '' : ' (나감)'}`;
    list.appendChild(li);
  }
  if (phase() !== 'choose') {
    $('choose-status').textContent = phase() === 'expert'
      ? '시기를 고르면 그 시기 전문가 집단으로 들어가요.'
      : '시기를 고르면 모둠에서 그 시기를 맡아요. 모르는 칸은 같은 시기 친구에게 물어봐요.';
    return;
  }
  const problem = teamPeriodProblem(team);
  $('choose-status').textContent = problem === 'missing' ? '모둠 안에 고대·중세·근대가 모두 있어야 해요.'
    : problem === 'unchosen' ? '아직 시기를 안 고른 친구가 있어요.'
      : '준비 완료! 선생님이 전문가 집단으로 보내 줄 거예요.';
}

// ---------- 머리말 ----------

function renderHeader(g) {
  const name = team.members[me]?.name ?? '?';
  if (choosing()) {
    $('header').textContent = `${teamNo}모둠 · ${name}`;
    $('turn-line').textContent = phase() === 'choose'
      ? '시기를 하나 골라요. 같은 모둠 친구와 겹쳐도 괜찮아요.'
      : '늦게 들어왔어요. 맡을 시기를 하나 골라요.';
    return;
  }
  if (!g) {
    $('header').textContent = `${teamNo}모둠 · ${name}`;
    $('turn-line').textContent = phase() === 'assigning' ? '전문가 집단을 나누는 중이에요…' : '전문가 집단에 들어가는 중이에요…';
    return;
  }
  const s = g.state;
  if (g.kind === 'expert') {
    $('header').textContent = `${periodLabel(s.period)} 전문가 집단 (${s.stage}단계/3) · ${name}`;
  } else {
    $('header').textContent = `${teamNo}모둠 · ${name} · 모둠 점수 ${teamScore(team, settings)}점 · 나는 ${periodLabel(myPeriod())} 전문가`;
  }
  let line;
  if (ended()) line = '활동이 끝났어요. 수고했어요! 회색 점선 칸은 채우지 못한 칸의 정답이에요.';
  else if (!running()) line = '선생님이 시작하면 풀 수 있어요.';
  else if (g.kind === 'expert' && s.done) line = '사다리 완료! 아래 화살표마다 설명 문장을 써요. 모집단에 가서 친구들에게 설명할 거예요.';
  else if (s.pending) {
    const who = nameIn(s, s.pending.explainer);
    line = s.pending.explainer === me
      ? `내가 근거를 고를 차례예요. 고르기 전에 ${nameIn(s, s.pending.placer)}에게 왜 그 카드인지 물어보세요.`
      : `${who}${josa(who, '이', '가')} 근거를 고르는 중이에요.`;
  } else if (g.kind === 'expert') {
    line = s.placer === me ? '내 차례예요. 빈칸을 고른 뒤 아래 카드를 눌러 넣으세요.' : `지금 차례: ${nameIn(s, s.placer)}`;
  } else {
    line = `내 시기(${periodLabel(myPeriod())}) 빈칸을 골라 카드를 넣고, 친구에게 설명해 주세요. 다른 시기는 그 전문가가 넣어요.`;
  }
  $('turn-line').textContent = line;
}

// ---------- 근거 고르기 ----------

function renderReason(g) {
  const p = g.state.pending;
  const panel = $('reason-panel');
  panel.classList.toggle('hidden', !p);
  if (!p) return;
  panel.innerHTML = '';
  const arrow = g.logicBoard.arrows.find((a) => a.id === p.arrowId);
  panel.appendChild(Object.assign(document.createElement('b'), {
    textContent: `${g.logicBoard.nodes[p.nodeId].card} — 왜 여기에 들어갈까? (${arrow?.id ?? ''}) · 넣은 사람: ${nameIn(g.state, p.placer)}`,
  }));
  const opts = document.createElement('div');
  opts.className = 'options';
  p.options.forEach((o, i) => {
    const b = document.createElement('button');
    b.textContent = o.text;
    b.disabled = p.explainer !== me || !running();
    b.addEventListener('click', () => {
      for (const other of opts.querySelectorAll('button')) other.disabled = true;
      act(g.kind, { type: 'chooseReason', optionIndex: i });
    });
    opts.appendChild(b);
  });
  panel.appendChild(opts);
}

// ---------- 시기 탭 (모집단) ----------

// 한 화면 도식에서 그 시기가 시작하는 곳으로 옆으로 넘겨요.
function scrollToPeriod(p) {
  const firstNode = Object.keys(getBoard(content, p.boards[0])?.nodes ?? {})[0];
  const cell = firstNode && document.querySelector(`#boards .cell[data-node="${CSS.escape(firstNode)}"]`);
  const era = cell?.closest('.era');
  const scroller = cell?.closest('.board-scroll');
  if (era && scroller) scroller.scrollTo({ left: era.offsetLeft - 8, behavior: 'smooth' });
}

function renderTabs(g) {
  const tabs = $('tabs');
  tabs.classList.toggle('hidden', g.kind !== 'home');
  if (g.kind !== 'home') return;
  tabs.innerHTML = '';
  for (const p of PERIODS) {
    const b = document.createElement('button');
    const experts = team.order.filter((id) => team.members[id].period === p.id).map((id) => team.members[id].name);
    b.textContent = `${p.label}${experts.length ? ` (${experts.join(', ')})` : ''}`;
    if (activePeriod === p.id) b.classList.add('primary');
    b.addEventListener('click', () => {
      activePeriod = p.id;
      render();
      scrollToPeriod(p);
    });
    tabs.appendChild(b);
  }
}

// ---------- 카드 ----------

function renderDeck(g) {
  const s = g.state;
  let deck = deckFor(g.logicBoard, g.settings.blanks, s.cells, g.seed).filter((id) => id !== s.pending?.nodeId);
  if (g.kind === 'home') deck = deck.filter((id) => periodOfNode(content, id) === activePeriod);
  const allowed = canPlace(g) && (g.kind === 'expert' || mayActFor(activePeriod));
  const hinted = selected && s.hints[selected] ? hintCards(deck, selected, g.seed) : [];
  const box = $('deck');
  box.innerHTML = '';
  box.classList.toggle('disabled', !allowed);
  $('deck-wrap').classList.toggle('hidden', ended() || (g.kind === 'expert' && s.done));
  for (const id of deck) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'card' + (hinted.includes(id) ? ' highlight' : '');
    c.textContent = g.logicBoard.nodes[id].card;
    c.addEventListener('click', async () => {
      if (!running()) return say(errorMessage('not-running'));
      if (s.pending) return say(errorMessage('pending-exists'));
      if (g.kind === 'expert' && s.placer !== me) return say(errorMessage('not-your-turn'));
      if (g.kind === 'home' && !mayActFor(activePeriod)) return say(errorMessage('not-expert'));
      if (!selected) return say('먼저 카드를 넣을 빈칸을 골라요.');
      const nodeId = selected;
      selected = null;
      await act(g.kind, { type: 'place', nodeId, card: id });
    });
    box.appendChild(c);
  }
  if (!deck.length) box.innerHTML = `<span class="muted">${g.kind === 'home' ? `${periodLabel(activePeriod)} 카드가 다 들어갔어요.` : '남은 카드가 없어요.'}</span>`;
  const label = g.kind === 'home' ? `${periodLabel(activePeriod)} 카드 · ` : '';
  $('deck-hint').textContent = allowed ? `${label}${selected ? '고른 칸에 넣을 카드를 누르세요.' : '빈칸을 먼저 고르세요.'}` : label;
  const canHint = g.settings.hints && allowed && selected && !s.hints[selected];
  $('hint-btn').classList.toggle('hidden', !canHint);
}

// ---------- 설명 노트 ----------

function renderNotes(g) {
  const panel = $('note-panel');
  for (const t of panel.querySelectorAll('textarea')) drafts[t.dataset.arrow] = t.value;
  const writing = g.kind === 'expert' && g.state.done;
  const period = g.kind === 'expert' ? g.state.period : myPeriod();
  const board = period ? periodBoard(content, period) : null;
  const arrows = board ? noteArrowsFor(board, settings) : [];
  const show = writing || (g.kind === 'home' && arrows.length > 0);
  panel.classList.toggle('hidden', !show);
  if (!show) return;
  panel.innerHTML = writing ? '<b>설명 문장 쓰기</b> <span class="muted">모집단 친구에게 설명할 문장이에요.</span>' : '<b>내 설명 노트</b>';
  if (!arrows.length) {
    panel.appendChild(Object.assign(document.createElement('p'), { className: 'muted', textContent: '설명 문장을 쓸 화살표가 없어요. 선생님이 모집단으로 보낼 때까지 서로 설명을 연습해요.' }));
    return;
  }
  for (const arrow of arrows) {
    const div = document.createElement('div');
    div.className = 'panel';
    div.appendChild(Object.assign(document.createElement('p'), { textContent: `${arrow.id}. ${whyQuestion(board, arrow)}` }));
    const saved = notes[arrow.id];
    if (!writing) {
      div.appendChild(Object.assign(document.createElement('p'), { textContent: saved ? `내 설명: ${saved}` : '(쓰지 않았어요)' }));
    } else if (saved && !editing[arrow.id]) {
      div.appendChild(Object.assign(document.createElement('p'), { textContent: `내 설명: ${saved}` }));
      const fix = Object.assign(document.createElement('button'), { textContent: '고치기' });
      fix.addEventListener('click', () => { editing[arrow.id] = true; drafts[arrow.id] = saved; render(); });
      div.appendChild(fix);
    } else {
      const ta = document.createElement('textarea');
      ta.rows = 2;
      ta.style.width = '100%';
      ta.dataset.arrow = arrow.id;
      ta.value = drafts[arrow.id] ?? '';
      const err = Object.assign(document.createElement('p'), { className: 'error' });
      ta.addEventListener('input', () => { err.textContent = ''; });
      const btn = Object.assign(document.createElement('button'), { textContent: '저장' });
      btn.addEventListener('click', async () => {
        try {
          const { error } = await saveNote(backend, { code, memberId: me, arrowId: arrow.id, text: ta.value });
          if (error) { err.textContent = errorMessage(error); return; }
          delete drafts[arrow.id];
          delete editing[arrow.id];
        } catch {
          err.textContent = '연결이 불안정해요. 다시 눌러 주세요.';
        }
      });
      div.append(ta, btn, err);
    }
    panel.appendChild(div);
  }
}

// ---------- 시대 잇기 (모집단) ----------

function renderCross(g) {
  const panel = $('cross-panel');
  const links = g.kind === 'home' && settings.crossLinks ? content.crossLinks : [];
  panel.classList.toggle('hidden', links.length === 0);
  if (!links.length) return;
  const seed = g.seed;
  panel.innerHTML = '<b>시대 잇기</b> <span class="muted">양쪽 시기 전문가가 같은 답을 고르면 제출돼요.</span>';
  const known = (id) => !settings.blanks[id] || !!team.cells[id] || ended();
  for (const link of links) {
    const pa = periodOfNode(content, link.a.node);
    const pb = periodOfNode(content, link.b.node);
    const ba = getBoard(content, link.a.board);
    const bb = getBoard(content, link.b.board);
    const card = (b, id) => (known(id) ? b.nodes[id].card : '???');
    const state = team.cross[link.id] ?? { votes: {}, done: false, correct: false };
    const div = document.createElement('div');
    div.className = 'panel';
    div.appendChild(Object.assign(document.createElement('p'), {
      textContent: `${link.id}: [${ba.title}] ${card(ba, link.a.node)} ↔ [${bb.title}] ${card(bb, link.b.node)}, 어떻게 이어질까?`,
    }));
    const who = (p) => expertsOnline(p).map((id) => team.members[id].name).join(', ') || '없음 → 아무나 대신';
    div.appendChild(Object.assign(document.createElement('p'), {
      className: 'muted',
      textContent: pa === pb ? `답할 사람: ${periodLabel(pa)} 전문가(${who(pa)})` : `답할 사람: ${periodLabel(pa)} 전문가(${who(pa)}) + ${periodLabel(pb)} 전문가(${who(pb)})`,
    }));
    if (!known(link.a.node) || !known(link.b.node)) {
      div.appendChild(Object.assign(document.createElement('p'), { className: 'muted', textContent: '양쪽 칸을 먼저 채워요.' }));
    } else if (state.done) {
      div.appendChild(Object.assign(document.createElement('p'), { textContent: state.correct ? '정답! 보너스 2점' : `아쉬워요. 정답: ${link.reason}` }));
    } else if (ended()) {
      div.appendChild(Object.assign(document.createElement('p'), { className: 'muted', textContent: `정답: ${link.reason}` }));
    } else {
      const opts = document.createElement('div');
      opts.className = 'options';
      const mine = mayActFor(pa) || mayActFor(pb);
      crossOptions(link, seed).forEach((o, i) => {
        const b = document.createElement('button');
        const voters = Object.entries(state.votes).filter(([, v]) => v === i).map(([id]) => nameIn(team, id));
        b.textContent = o.text + (voters.length ? `  (${voters.join(', ')})` : '');
        if (state.votes[me] === i) b.classList.add('primary');
        b.disabled = !running() || !mine;
        b.addEventListener('click', () => act('home', { type: 'crossVote', xId: link.id, optionIndex: i }));
        opts.appendChild(b);
      });
      div.appendChild(opts);
    }
    panel.appendChild(div);
  }
}

// ---------- 왜 이어질까? (모집단, 선생님이 켠 화살표) ----------

function renderWhy(g) {
  const panel = $('why-panel');
  for (const t of panel.querySelectorAll('textarea')) drafts[`why-${t.dataset.arrow}`] = t.value;
  const arrows = g.kind === 'home' ? all.arrows.filter((a) => settings.why[a.id]) : [];
  panel.classList.toggle('hidden', arrows.length === 0);
  if (!arrows.length) return;
  panel.innerHTML = '<b>왜 이어질까?</b>';
  const known = (id) => !settings.blanks[id] || !!team.cells[id] || ended();
  for (const arrow of arrows) {
    const div = document.createElement('div');
    div.className = 'panel';
    div.id = `why-${arrow.id}`;
    const allKnown = [...arrow.from, arrow.to].every(known);
    div.appendChild(Object.assign(document.createElement('p'), { textContent: `${arrow.id}. ${whyQuestion(all, arrow, known)}` }));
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
      ta.value = drafts[`why-${arrow.id}`] ?? '';
      const err = Object.assign(document.createElement('p'), { className: 'error' });
      const btn = Object.assign(document.createElement('button'), { textContent: '제출' });
      btn.addEventListener('click', async () => {
        if (!ta.value.trim()) { err.textContent = errorMessage('empty-answer'); return; }
        const error = await act('home', { type: 'why', arrowId: arrow.id, text: ta.value });
        if (!error) delete drafts[`why-${arrow.id}`];
      });
      div.append(ta, btn, err);
    }
    panel.appendChild(div);
  }
}

// ---------- 전체 ----------

function render() {
  if (!meta || !content) return;
  const picking = choosing();
  $('choose-view').classList.toggle('hidden', !picking);
  const g = picking ? null : game();
  $('play-view').classList.toggle('hidden', !g);
  renderHeader(g);
  if (picking) return renderChoose();
  if (!g) return;
  if (g.kind === 'home' && !activePeriod) activePeriod = myPeriod() ?? 'ancient';
  renderTabs(g);
  renderReason(g);
  const view = { role: 'student', settings: g.settings, team: g.state, flashNodeId, selected, ended: ended() };
  renderBoards($('boards'), g.shown, view, {
    onCell: (nodeId) => {
      const s = g.state;
      if (!g.settings.blanks[nodeId] || s.cells[nodeId]) return;
      if (!running()) return say(errorMessage('not-running'));
      if (s.pending) return say(errorMessage('pending-exists'));
      if (g.kind === 'expert' && s.placer !== me) return say(errorMessage('not-your-turn'));
      if (g.kind === 'home') {
        const p = periodOfNode(content, nodeId);
        if (!mayActFor(p)) {
          const names = expertsOnline(p).map((id) => team.members[id].name).join(', ');
          return say(`${errorMessage('not-expert')} (${periodLabel(p)} 전문가: ${names})`);
        }
        activePeriod = p;
      }
      selected = selected === nodeId ? null : nodeId;
      render();
    },
    onArrow: (arrowId) => {
      if (g.kind !== 'home' || !settings.why[arrowId]) return;
      const target = document.getElementById(`why-${arrowId}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target?.querySelector('textarea')?.focus();
    },
  });
  renderDeck(g);
  renderNotes(g);
  renderCross(g);
  renderWhy(g);
}

// 전문가 단계인데 집단이 없으면(늦게 옴, 배정 때 잠깐 나감) 자기 시기의 집단에 들어가요.
function ensureGroup() {
  if (joiningGroup || phase() !== 'expert' || ended() || !myPeriod() || team.members[me]?.group) return;
  joiningGroup = true;
  joinExpertGroup(backend, { code, teamNo, memberId: me })
    .then((r) => { if (r.error) say(errorMessage(r.error)); })
    .catch(() => say('연결이 불안정해요. 새로고침해 주세요.'))
    .finally(() => { joiningGroup = false; });
}

function followGroup() {
  const gid = team.members[me]?.group ?? null;
  if (gid === groupId) return;
  unsubGroup?.();
  unsubGroup = null;
  groupId = gid;
  group = null;
  if (!gid) return;
  const path = `rooms/${code}/experts/${gid}`;
  backend.markOnDisconnect(`${path}/members/${me}/online`, false);
  let first = true;
  unsubGroup = backend.subscribe(path, (v) => {
    group = v ? normalizeGroup(v) : null;
    if (first && group?.members[me] && !group.members[me].online) rejoin();
    first = false;
    afterChange();
  });
}

async function main() {
  if (!code || !teamNo || !me) {
    location.href = withMode('index.html');
    return;
  }
  content = await loadBoards();
  all = allBoard(content);
  backend = await createBackend();
  const first = normalizeTeam(await backend.get(teamPath));
  const self = first.members[me];
  if (!self) {
    location.href = withMode(`index.html?code=${code}`);
    return;
  }
  team = first;
  await dispatchHomeAction(backend, { code, teamNo, action: { type: 'join', memberId: me, name: self.name, device: self.device }, ctx: homeCtx() });
  backend.markOnDisconnect(`${teamPath}/members/${me}/online`, false);
  backend.onReconnect(rejoin);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rejoin(); });
  window.addEventListener('pagehide', () => {
    act('home', { type: 'leave' }, { quiet: true });
    if (groupId) act('expert', { type: 'leave' }, { quiet: true });
  });

  backend.subscribe(`rooms/${code}/meta`, (v) => { meta = v; prev = null; afterChange(); ensureGroup(); });
  backend.subscribe(`rooms/${code}/settings`, (v) => { settings = normalizeSettings(v); render(); });
  backend.subscribe(`rooms/${code}/notes/${me}`, (v) => { notes = v ?? {}; render(); });
  backend.subscribe(teamPath, (v) => {
    team = normalizeTeam(v);
    followGroup();
    afterChange();
    ensureGroup();
  });
}

$('hint-btn').addEventListener('click', () => {
  const g = game();
  if (g && selected) act(g.kind, { type: 'hint', nodeId: selected });
});

main().catch(() => say('서버에 연결하지 못했어요. 새로고침해 주세요.'));
