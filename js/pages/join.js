import { createBackend, withMode } from '../store/backend.js';
import { joinTeam, joinSolo, getRoom, pageFor, MAX_TEAM } from '../store/rooms.js';
import { errorMessage } from '../ui/messages.js';
import { teamColor, inkOn } from '../ui/colors.js';

const $ = (id) => document.getElementById(id);

export function deviceId() {
  let id = localStorage.getItem('cr-device');
  if (!id) {
    id = 'd' + Math.random().toString(36).slice(2, 12);
    localStorage.setItem('cr-device', id);
  }
  return id;
}

// 모둠 번호는 노선 색 버튼으로 골라요. 고른 값은 숨겨 둔 select에 들어가요.
function pickTeam(value) {
  $('team').value = value;
  for (const b of $('team-buttons').children) b.setAttribute('aria-pressed', String(b.dataset.team === value));
}
for (let i = 1; i <= MAX_TEAM; i++) {
  $('team').add(new Option(`${i}모둠`, String(i)));
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.team = String(i);
  b.setAttribute('aria-pressed', 'false');
  b.setAttribute('aria-label', `${i}모둠`);
  b.style.setProperty('--team', teamColor(i));
  b.style.setProperty('--team-ink', inkOn(teamColor(i)));
  b.append(document.createElement('i'), String(i));
  b.addEventListener('click', () => pickTeam(String(i)));
  $('team-buttons').appendChild(b);
}
const params = new URLSearchParams(location.search);
if (params.get('code')) $('code').value = params.get('code');
$('name').value = localStorage.getItem('cr-last-name') ?? '';

let roomMode = null;

// 방 코드를 쓰면 방식(팀전·개인전·직소)을 미리 읽어, 개인전이면 모둠 번호 칸을 숨겨요.
async function lookUpMode() {
  const code = $('code').value.trim();
  if (!/^\d{4}$/.test(code)) return null;
  try {
    const room = await getRoom(await createBackend(), code);
    roomMode = room?.meta.mode ?? null;
  } catch {
    roomMode = null;
  }
  $('team-row').classList.toggle('hidden', roomMode === 'solo');
  return roomMode;
}

async function join() {
  $('error').textContent = '';
  $('join').disabled = true;
  try {
    const backend = await createBackend();
    const code = $('code').value.trim();
    const mode = await lookUpMode();
    if (!mode) {
      $('error').textContent = errorMessage('no-room');
      return;
    }
    const teamNo = $('team').value;
    const name = $('name').value;
    const res = mode === 'solo'
      ? await joinSolo(backend, { code, name, device: deviceId() })
      : await joinTeam(backend, { code, teamNo, name, device: deviceId() });
    if (res.error) {
      $('error').textContent = errorMessage(res.error);
      return;
    }
    localStorage.setItem('cr-last-name', name.trim());
    const team = mode === 'solo' ? '' : `&team=${teamNo}`;
    location.href = withMode(`${pageFor(mode)}?code=${code}${team}&member=${res.memberId}`);
  } catch {
    $('error').textContent = '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
  } finally {
    $('join').disabled = false;
  }
}

$('join').addEventListener('click', join);
$('code').addEventListener('change', lookUpMode);
if ($('code').value) lookUpMode();
for (const id of ['code', 'name']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
