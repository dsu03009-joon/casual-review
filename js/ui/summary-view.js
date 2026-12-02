// 활동이 끝난 뒤 그 시대의 도식을 한 장의 노선도로 보여 주는 팝업이에요.
// 화살표 번호를 누르면 아래 띠에 그 연결의 정답 근거가 나와요.
import { renderBoard, sectionColors } from './board-view.js';
import { inkOn } from './colors.js';

let dialog = null;
let state = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function build() {
  dialog = el('dialog', 'summary');
  dialog.setAttribute('aria-labelledby', 'summary-title');
  dialog.innerHTML = `
    <div class="summary-head">
      <div>
        <div class="bar" style="margin:0"><span class="tag">활동이 끝났어요</span><span id="summary-stats" class="muted"></span></div>
        <h2 id="summary-title"></h2>
      </div>
      <div class="spacer"></div>
      <button type="button" id="summary-missed" aria-pressed="false">놓친 칸 표시</button>
      <button type="button" id="summary-close" class="icon-btn" aria-label="닫기">
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3L15 15M15 3L3 15" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>
      </button>
    </div>
    <div class="summary-body"><div id="summary-board"></div></div>
    <div class="summary-reason" aria-live="polite">
      <span id="summary-rid" class="rid"></span>
      <div><span id="summary-rpath" class="rpath"></span><span id="summary-rtext" class="rtext"></span></div>
    </div>`;
  document.body.appendChild(dialog);
  dialog.querySelector('#summary-close').addEventListener('click', () => dialog.close());
  dialog.querySelector('#summary-missed').addEventListener('click', () => {
    state.showMissed = !state.showMissed;
    draw();
  });
  // 바깥 어두운 곳을 누르면 닫혀요.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

function draw() {
  const { board, colors } = state;
  const q = (id) => dialog.querySelector(id);
  const missedCount = Object.keys(state.missed).length;
  const btn = q('#summary-missed');
  btn.disabled = missedCount === 0;
  btn.textContent = missedCount ? `놓친 칸 표시 (${missedCount})` : '놓친 칸 없음';
  btn.setAttribute('aria-pressed', String(state.showMissed && missedCount > 0));

  renderBoard(q('#summary-board'), board, {
    role: 'summary',
    settings: { blanks: state.blanks },
    missed: state.missed,
    showMissed: state.showMissed,
    showDetail: true,
    compact: true,
    hideTitle: true,
    activeArrow: state.active,
  }, {
    onArrow: (id) => {
      state.active = id;
      draw();
    },
  });

  const arrow = board.arrows.find((a) => a.id === state.active);
  const rid = q('#summary-rid');
  if (!arrow) {
    rid.textContent = '';
    rid.style.background = '';
    q('#summary-rpath').textContent = '';
    q('#summary-rtext').textContent = '화살표 번호를 누르면 왜 이어지는지 볼 수 있어요.';
    return;
  }
  const color = colors[arrow.to] ?? '#222222';
  rid.textContent = arrow.id;
  rid.style.background = color;
  rid.style.color = inkOn(color);
  const card = (id) => board.nodes[id]?.card ?? '';
  q('#summary-rpath').textContent = `${arrow.from.map(card).join(' · ')} → ${card(arrow.to)}`;
  q('#summary-rtext').textContent = arrow.reason ?? '';
}

// board: 도식, blanks: 빈칸이었던 칸, missed: 끝까지 못 맞힌 칸, stats: 맨 위에 적을 한 줄
export function openSummary({ board, blanks = {}, missed = {}, stats = '' }) {
  if (!dialog) build();
  const { colors } = sectionColors(board);
  const first = board.arrows.find((a) => a.kind !== 'flow' && a.reason);
  const keep = state?.board === board ? state : null;
  state = { board, blanks, missed, colors, showMissed: keep?.showMissed ?? false, active: keep?.active ?? first?.id ?? null };

  dialog.querySelector('#summary-title').textContent = `${board.title} 노선도`;
  dialog.querySelector('#summary-stats').textContent = stats;
  if (!dialog.open) dialog.showModal();
  draw();
}

export const summaryIsOpen = () => !!dialog?.open;
