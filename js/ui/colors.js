// 미니 메트로처럼 노선 색을 나눠 써요.
// 도식의 구역(오리엔트, 그리스 …)과 모둠(1모둠, 2모둠 …)이 같은 색 목록을 차례로 써요.

export const LINE_COLORS = [
  '#E2382F', // 빨강
  '#1F6FB2', // 파랑
  '#EE7B1E', // 주황
  '#7A4CA0', // 보라
  '#2E9A55', // 초록
  '#1C9A9A', // 청록
  '#D9468F', // 분홍
  '#F3B400', // 노랑
  '#8A5A2B', // 갈색
];

// 노선 색 위에 올릴 글자색 (노랑·주황처럼 밝은 색에는 검정)
const DARK_INK = new Set(['#EE7B1E', '#F3B400']);
export const inkOn = (color) => (DARK_INK.has(color) ? '#222222' : '#FFFFFF');

export const lineColor = (index) => LINE_COLORS[((index % LINE_COLORS.length) + LINE_COLORS.length) % LINE_COLORS.length];

// 모둠 번호 → 색 (1모둠 빨강, 2모둠 파랑, 3모둠 노랑 …)
const TEAM_ORDER = ['#E2382F', '#1F6FB2', '#F3B400', '#2E9A55', '#EE7B1E', '#7A4CA0', '#1C9A9A', '#D9468F', '#8A5A2B'];
export function teamColor(teamNo) {
  const n = Number(teamNo);
  if (!Number.isFinite(n) || n < 1) return '#222222';
  return TEAM_ORDER[(n - 1) % TEAM_ORDER.length];
}
