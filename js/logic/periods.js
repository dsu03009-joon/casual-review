// 직소의 시기(고대·중세·근대)와, 여러 도식을 한 판으로 합치는 함수.
import { getBoard, mergeBoards } from './data.js';

export const PERIODS = [
  { id: 'ancient', label: '고대', boards: ['orient-greece', 'rome'] },
  { id: 'medieval', label: '중세', boards: ['medieval'] },
  { id: 'modern', label: '근대', boards: ['modern'] },
];

export const periodLabel = (id) => PERIODS.find((p) => p.id === id)?.label ?? id;

export function periodOf(boardId) {
  return PERIODS.find((p) => p.boards.includes(boardId))?.id ?? null;
}

export function periodOfNode(content, nodeId) {
  const board = content.boards.find((b) => b.nodes[nodeId]);
  return board ? periodOf(board.id) : null;
}

export function periodBoard(content, periodId) {
  const period = PERIODS.find((p) => p.id === periodId);
  return mergeBoards(period.boards.map((id) => getBoard(content, id)), period.id, period.label);
}

export function allBoard(content) {
  return mergeBoards(PERIODS.flatMap((p) => p.boards).map((id) => getBoard(content, id)), 'all', '고대·중세·근대 전체');
}
