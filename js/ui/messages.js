// Korean copy shared by the student pages.

export const ERROR_MESSAGES = {
  'not-running': '선생님이 시작하면 풀 수 있어요.',
  'not-member': '모둠에 다시 들어와 주세요.',
  'not-your-turn': '지금은 다른 친구의 차례예요.',
  'not-blank': '빈칸이 아니에요.',
  'already-locked': '이미 채운 칸이에요.',
  'pending-exists': '지금은 근거를 고르는 중이에요.',
  'card-not-in-deck': '그 카드는 지금 쓸 수 없어요.',
  'not-explainer': '근거는 설명하는 친구가 골라요.',
  'no-pending': '고를 근거가 없어요.',
  'hints-off': '힌트를 쓸 수 없어요.',
  'cross-off': '시대 잇기 문제가 꺼져 있어요.',
  'cross-locked': '이쪽 칸을 먼저 채워요.',
  'cross-done': '이미 제출한 문제예요.',
  'why-off': '이 화살표에는 질문이 없어요.',
  'empty-answer': '생각을 한 줄 이상 써 주세요.',
  'no-room': '그런 방이 없어요. 방 코드를 확인해 주세요.',
  ended: '이미 끝난 활동이에요.',
  'bad-name': '이름을 1~10자로 써 주세요.',
  'bad-team': '모둠 번호를 골라 주세요.',
  'name-taken': '그 이름은 이미 모둠에 있어요. 다른 이름을 써 주세요.',
  'team-full': '이 모둠은 이미 5명이에요.',
  'wrong-mode': '이 방은 다른 방식의 활동이에요.',
  submitted: '이미 제출했어요.',
  'empty-submit': '카드를 하나 이상 넣고 제출해요.',
  'no-card': '먼저 카드를 넣어요.',
  'no-reason-step': '이 칸은 근거를 고르지 않아요.',
  'not-expert': '이 칸은 그 시기 전문가가 넣어요.',
  'bad-period': '시기를 골라 주세요.',
  'wrong-phase': '지금은 시기를 바꿀 수 없어요.',
  'too-long': '200자 안으로 써 주세요.',
  'no-group': '들어갈 전문가 집단이 없어요. 선생님께 말해 주세요.',
};

export function errorMessage(code) {
  return ERROR_MESSAGES[code] ?? '문제가 생겼어요. 다시 해 볼까요?';
}

// 받침 여부로 조사를 고릅니다. 한글이 아니면 둘 다 적어요.
export function josa(word, withBatchim, without) {
  const last = String(word).trim().slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return `${withBatchim}(${without})`;
  return code % 28 ? withBatchim : without;
}

// isKnown(nodeId): has this student's team filled (or can see) the cell? Unknown ends show ???.
export function whyQuestion(board, arrow, isKnown = () => true) {
  const card = (id) => (isKnown(id) ? board.nodes[id].card : '???');
  const from = arrow.from.map(card).join(', ');
  const to = card(arrow.to);
  return `왜 ${from} 다음에 ${to}${josa(to, '이', '가')} 이어질까?`;
}
