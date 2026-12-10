# Poker Chip Manager

실물 카드로 하는 노리밋 토너먼트(2~10명)의 칩·베팅 순서·팟·정산을 관리하는 앱입니다. 카드 배분과 족보 판정은 사람이 하고, 앱은 칩 계산과 진행을 맡습니다.

| 모드 | 방식 | 저장 |
|---|---|---|
| 단일 기기 | 기기 한 대를 테이블에 두고 모두가 함께 입력 | 브라우저 IndexedDB, 오프라인 PWA |
| 멀티플레이 | 방 코드·초대 링크로 각자 휴대폰에서 참가, 자기 차례에 자기 베팅만 입력 | 서버 메모리 (회원가입 없음) |

- 프런트엔드: React·TypeScript·Vite
- 백엔드: Java 25·Spring Boot, REST·WebSocket (멀티플레이 전용)

## 실행

**단일 기기 모드** (Node.js 24 LTS)

```powershell
npm --prefix frontend ci
npm --prefix frontend run dev -- --host 127.0.0.1
```

- 접속: [http://127.0.0.1:5173/local/](http://127.0.0.1:5173/local/) (`/`도 앱 홈으로 이동)

**멀티플레이 모드** (위 개발 서버와 함께 백엔드 실행)

```powershell
backend/gradlew -p backend :server:bootRun
```

- 접속: 앱 홈 > 멀티플레이 모드, 또는 [http://127.0.0.1:5173/online/](http://127.0.0.1:5173/online/)
- 연결: 개발 서버가 `/api`·`/ws` 요청을 백엔드(8080 포트)로 전달

**오프라인·PWA 확인** (개발 서버가 아닌 제품 빌드에서만 동작)

```powershell
npm --prefix frontend run build
npm --prefix frontend run preview -- --port 4173
```

- 접속: [http://127.0.0.1:4173/local/](http://127.0.0.1:4173/local/)
- 오프라인 사용: 온라인 상태로 한 번 연 뒤부터 가능 (단일 기기 모드만, 멀티플레이는 인터넷 필요)
- 설치: 앱 홈 > 앱 설치, 또는 브라우저의 홈 화면 추가 (지원 여부는 브라우저마다 다름)
- 실기기 검증 현황: [DEVICE_CHECKS](frontend/DEVICE_CHECKS.md)

## 사용

**앱 홈**

- 단일 기기 모드: 저장된 게임 자동 복원, 없으면 P1·P2로 새 준비
- 멀티플레이 모드: 방 만들기 또는 방 코드로 참가
- 앱 업데이트: 클릭 시 새 버전 확인

아래 준비·베팅·정산·저장 설명은 단일 기기 모드 기준입니다. 멀티플레이의 방장 권한·연결 끊김·기권 규칙은 [멀티플레이 명세](docs/spec/MULTIPLAYER_MODE.md)를 참조하세요.

**준비**

- 인원: 중앙 −/+로 2~10명 조절 (−는 가장 최근에 추가한 참가자 삭제)
- 이름: 이름 글자 탭 시 바로 편집 (Enter·바깥 탭 저장, Esc 취소)
- 딜러: 카드 탭으로 첫 D 지정 (지정해야 게임 시작 가능)
- 좌석 이동: 350ms 길게 누른 뒤 드래그
- 화면 회전: ↻ 클릭 시 카드 배치만 시계 방향 회전 (실제 좌석 순서는 유지)
- 칩·블라인드: 5 단위, 최대 1,000,000, `0 < SB < BB ≤ 시작 칩`

**베팅**

- 카드 표시: 왼쪽은 핸드 납부액(+입력 중 금액), 오른쪽은 잔액
- 금액 입력: 칩 버튼·올인으로 입력 → BET 확정, C 초기화 (콜·체크는 입력값 무시)
- 단계 진행: 베팅 완료 시 FLOP·TURN·RIVER 자동 진행
- 취소: 마지막 행동 1회만 (단계 전환·정산 이후 불가)
- 블라인드 예약: 경기 중 SB/BB 클릭 → 다음 핸드부터 적용

**정산**

- 팟 구분: 한 팟이면 POT만 표시, 수령 자격이 다를 때만 사이드 팟 분리
- 승자 선택: 자격 있는 카드 선택 → 팟 클릭으로 지급 미리보기 → WIN으로 정산
- 종료: 남은 플레이어가 1명이면 토너먼트 종료

**기록·메뉴**

- 기록: 상단 HAND 클릭 시 핸드별 행동 기록, 우상단 버튼으로 최신순 전환
- 관리 메뉴: 앱 홈으로 / 새 토너먼트 (새 토너먼트는 확인 후 기존 기록 삭제)
- 창 닫기: 기록·블라인드·메뉴 창은 바깥 클릭 시 닫힘
- 화면 크기: 태블릿·가로 화면에 맞춰 자동 조절, 기본 화면은 스크롤 없음

## 저장·복구

- 저장 위치: 브라우저 IndexedDB (서버 백업·내보내기 없음)
- **데이터 소실 주의**: 브라우저 저장소 삭제, 시크릿 창 종료, 기기 변경 시 소실 (주소·포트·브라우저 프로필이 다르면 별도 저장소)
- 저장 실패: 이전 상태 유지, 다음 행동 차단 → 재시도 (중복 차감·지급 없음)
- 손상 데이터: 원본 보존, 쓰기 차단 (자동 삭제 없음)
- 불러오기 지연: 8초 초과 시 다시 시도 또는 새 토너먼트 선택
- 여러 창: 한 창에서만 조작, `이 창에서 조작하기`로 조작 권한 이전
- 업데이트 적용: 업데이트하기 클릭 시 적용, 진행 중인 게임 유지 (저장 중에는 적용 불가)

## 검증

```powershell
npm --prefix frontend run typecheck   # 타입 검사
npm --prefix frontend run lint        # 린트
npm --prefix frontend test -- --run   # 단위 테스트
npm --prefix frontend run build       # 제품 빌드
npm --prefix frontend exec -- playwright install chromium webkit   # E2E 브라우저 설치(최초 1회)
npm --prefix frontend run test:e2e    # E2E 테스트
```

- E2E 포트: 4173 사용, 같은 포트의 서버는 먼저 종료
- 동시 실행 금지: PWA 테스트가 `dist` 파일을 잠시 바꿨다가 되돌림
- 테스트 fixture: `--mode test` 빌드에만 포함, 제품 빌드에는 미포함

## 문서 안내

| 문서 | 내용 |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | 코드 구조와 모듈 경계 |
| [docs/spec/](docs/spec/README.md) | 기능·게임 규칙·화면·시스템·배포 명세 |
| [docs/planning/](docs/planning/) | 기획 결정과 기술 선택 이유 |
| [docs/history/](docs/history/) | 구현 계획과 진행·검증 기록 |
| [docs/investigations/](docs/investigations/) | 결함 조사 기록 |
| [docs/portfolio/](docs/portfolio/) | 주요 개선 사례 |
| [docs/reviews/](docs/reviews/) | 리팩터링 감사 |
| [frontend/DEVICE_CHECKS.md](frontend/DEVICE_CHECKS.md) | 실기기 검증 현황 |
| [deploy/README.md](deploy/README.md) | 배포 스크립트 |
| [shared/game-fixtures/](shared/game-fixtures/) | 공통 JSON 게임 사례 |
