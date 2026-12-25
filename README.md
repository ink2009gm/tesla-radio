# 모델Y 드라이브 홈 (`tesla-radio`)

테슬라 모델Y 주니퍼 차량 브라우저에서 쓰는 페이지 모음입니다.

- `index.html` — 드라이브 홈(라디오·경제·음악·자주 가는 곳 바로가기)
- `lyrics.html` — **모델Y 싱크 가사**: LRCLIB 무료 싱크 가사 + 애창곡 10곡 + ⚡ Tesla 자동 연동
- `api/*.js` — Vercel Serverless Functions (Tesla Fleet API 중계, 외부 패키지 없음)
- `lib/tesla-common.js` — 중계 공통 헬퍼(CORS·본문 파싱·토큰 요청)

공개 주소: `https://ink2009gm.github.io/tesla-radio/`

## Vercel 배포 3단계

1. **GitHub 저장소 Import** — <https://vercel.com/new> → `ink2009gm/tesla-radio` 저장소를 Import (Framework Preset: **Other**, Build Command·Output Directory 비움, Root Directory 그대로 → **Deploy**).
2. **환경변수 입력** — 프로젝트 → **Settings → Environment Variables** 에
   `TESLA_CLIENT_SECRET` = Tesla Developer 앱의 Client Secret
   (Production/Preview/Development 모두 체크). 값은 코드·git·문서에 적지 말고 Vercel 화면에만 넣습니다.
   - 참고: `TESLA_CLIENT_ID` 는 비워 두면 기본값(공개 Client ID)을 사용합니다. 선택 항목으로 `TESLA_CLIENT_ID`, `TESLA_AUDIENCE` 를 둘 수 있습니다.
3. **배포 주소를 가사 페이지에 입력** — Deploy 후 생긴 `https://<프로젝트>.vercel.app` 주소를
   `https://ink2009gm.github.io/tesla-radio/lyrics.html` → **⚡ Tesla 자동 연동 설정** → **Vercel 중계 서버 URL** 에 붙여넣고 **설정 저장** → **🔑 Tesla로 로그인**.

> Redirect URI 는 이미 `https://ink2009gm.github.io/tesla-radio/lyrics.html` 로 Tesla 앱에 등록되어 있어 바꿀 것이 없습니다.

## API 엔드포인트

| 경로 | 메서드 | 하는 일 |
| --- | --- | --- |
| `/api/tesla-token` | POST `{ code, redirect_uri }` | OAuth 인증 코드 → 액세스/리프레시 토큰 교환 |
| `/api/tesla-refresh` | POST `{ refresh_token }` | 리프레시 토큰(1회용)으로 토큰 갱신 |
| `/api/tesla-now-playing[?vehicle_id=]` | GET · POST, `Authorization: Bearer <access_token>` | 차량 상태 확인 후 온라인일 때만 현재 재생 곡 반환 |

- 차량이 `asleep`/`offline` 이면 **`wake_up` 을 호출하지 않고** `{ online:false, state, vehicle_id, display_name }` 만 돌려줍니다(월 $10 무료 크레딧 보호).
- `vehicle_data` 의 `endpoints` 값에는 `media_state` 가 없어서(공식 값은 `vehicle_state` 등) 재생 정보는 `vehicle_state.media_info` 에서 읽습니다.
- CORS 는 `https://ink2009gm.github.io` 와 `*.vercel.app` Origin 만 허용합니다.
- `TESLA_CLIENT_SECRET` 은 서버 환경변수에서만 읽으며 응답·로그에 절대 싣지 않습니다. Tesla 토큰은 사용자 브라우저의 `localStorage` 에만 저장됩니다.

## 로컬 확인

```bash
node --check api/tesla-token.js && node --check api/tesla-refresh.js && node --check api/tesla-now-playing.js
```
