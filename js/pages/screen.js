import { createBackend } from '../store/backend.js';
import { normalizeSettings } from '../store/rooms.js';
import { ranking } from '../logic/results.js';

const $ = (id) => document.getElementById(id);
const code = new URLSearchParams(location.search).get('code');
const STATUS_TEXT = { lobby: '곧 시작해요', running: '진행 중', paused: '잠시 멈춤', ended: '끝' };

let settings = normalizeSettings(null);
let teams = {};

function render() {
  $('rows').innerHTML = '';
  ranking(teams, settings).forEach((r, i) => {
    const tr = document.createElement('tr');
    for (const v of [`${i + 1}위`, `${r.teamNo}모둠`, `${r.score}점`, r.locked]) {
      const td = document.createElement('td');
      td.textContent = v;
      tr.appendChild(td);
    }
    $('rows').appendChild(tr);
  });
}

async function main() {
  if (!code) {
    $('error').textContent = '주소에 방 코드가 없어요.';
    return;
  }
  const backend = await createBackend();
  $('code-line').textContent = `방 코드 ${code}`;
  backend.subscribe(`rooms/${code}/meta`, (meta) => {
    if (!meta) {
      $('error').textContent = '그런 방이 없어요.';
      return;
    }
    $('title').textContent = `${meta.classLabel} 인과 도식 복습`;
    $('status').textContent = STATUS_TEXT[meta.status] ?? meta.status;
  });
  backend.subscribe(`rooms/${code}/settings`, (v) => { settings = normalizeSettings(v); render(); });
  backend.subscribe(`rooms/${code}/teams`, (v) => { teams = v ?? {}; render(); });
}

main().catch(() => { $('error').textContent = '서버에 연결하지 못했어요. 새로고침해 주세요.'; });
