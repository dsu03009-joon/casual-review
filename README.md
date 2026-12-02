# 인과 도식 복습 프로그램

중학교 역사 시험 전 복습용 웹 프로그램입니다. 교사가 고른 빈칸을 학생들이 모둠으로 채우고, 칸을 채울 때마다 다른 모둠원이 그 연결의 근거를 골라야 확정됩니다(팀전).

- 선생님용 설치·사용 안내: [docs/setup-guide.md](docs/setup-guide.md)
- 설계: [docs/superpowers/specs](docs/superpowers/specs)

## 화면

| 주소 | 용도 |
| --- | --- |
| `index.html` | 학생 입장 |
| `play.html` | 학생 팀전 화면 |
| `admin.html` | 교사 관리 |
| `screen.html?code=1234` | 프로젝터 순위 |
| `tools/pin-hash.html` | 관리 비밀번호 해시 만들기 |

## 개발

- 테스트: `node --test` (Node 22, 설치할 패키지 없음)
- 로컬에서 보기: `python3 -m http.server 8000` 후 `http://localhost:8000/admin.html?backend=local`
- 도식 내용: `data/boards.json`
