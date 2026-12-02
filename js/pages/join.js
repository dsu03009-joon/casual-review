import { createBackend, withMode } from '../store/backend.js';
import { joinTeam, MAX_TEAM } from '../store/rooms.js';
import { errorMessage } from '../ui/messages.js';

const $ = (id) => document.getElementById(id);

export function deviceId() {
  let id = localStorage.getItem('cr-device');
  if (!id) {
    id = 'd' + Math.random().toString(36).slice(2, 12);
    localStorage.setItem('cr-device', id);
  }
  return id;
}

for (let i = 1; i <= MAX_TEAM; i++) $('team').add(new Option(`${i}모둠`, String(i)));
const params = new URLSearchParams(location.search);
if (params.get('code')) $('code').value = params.get('code');
$('name').value = localStorage.getItem('cr-last-name') ?? '';

async function join() {
  $('error').textContent = '';
  $('join').disabled = true;
  try {
    const backend = await createBackend();
    const code = $('code').value.trim();
    const teamNo = $('team').value;
    const res = await joinTeam(backend, { code, teamNo, name: $('name').value, device: deviceId() });
    if (res.error) {
      $('error').textContent = errorMessage(res.error);
      return;
    }
    localStorage.setItem('cr-last-name', $('name').value.trim());
    location.href = withMode(`play.html?code=${code}&team=${teamNo}&member=${res.memberId}`);
  } catch {
    $('error').textContent = '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
  } finally {
    $('join').disabled = false;
  }
}

$('join').addEventListener('click', join);
for (const id of ['code', 'name']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
