# 맥락으로 뼈대 잡기 (인과 도식 복습 프로그램)

중학교 역사 시험 전 복습용 웹 프로그램입니다. 교사가 고른 빈칸을 학생들이 채우고, 칸을 채울 때마다 다른 학생이 그 연결의 근거를 골라야 확정됩니다. 팀전·개인전·직소 세 모드가 있습니다. 활동이 끝나면 그 시대 도식을 한 장의 노선도로 보는 팝업이 떠요(팀전·개인전). 방을 만들 때 도식에서 '고대·중세·근대 전체 (한 화면)'을 고르면 모든 시기를 한 화면에 이어 놓고 복습해요. 직소의 모집단 활동도 이 한 화면으로 진행돼요.

- 선생님용 설치·사용 안내: [docs/setup-guide.md](docs/setup-guide.md)
- 설계: [docs/superpowers/specs](docs/superpowers/specs)

## 화면

| 주소 | 용도 |
| --- | --- |
| `index.html` | 학생 입장 |
| `play.html` | 학생 팀전 화면 |
| `solo.html` | 학생 개인전 화면 |
| `jigsaw.html` | 학생 직소 화면 |
| `admin.html` | 교사 관리 |
| `screen.html?code=1234` | 프로젝터 순위 |
| `tools/pin-hash.html` | 관리 비밀번호 해시 만들기 |

## 개발

- 테스트: `node --test` (Node 22, 설치할 패키지 없음)
- 로컬에서 보기: `python3 -m http.server 8000` 후 `http://localhost:8000/admin.html?backend=local`
- 도식 내용: `data/boards.json`
