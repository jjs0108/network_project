# 스터디 문서 — 구독 체크

| 항목 | 내용 |
|---|---|
| 팀 | 202204266 장윤이 · 202204271 정진석 |
| 서비스 | 구독 체크 (https://subscription-check-kappa.vercel.app) |
| 구성 | 화면 React + Vite (Vercel) · 서버 Express + pg (Render) · DB PostgreSQL (Neon) |

구현하면서 실제로 막히거나 몰랐던 것만 골랐다. 주제마다 **몰랐던 것 → 공부한 방법 → 적용한 과정 → 결과**로 정리했다.

---

## 1. 마이그레이션: 이미 적용한 SQL은 왜 고치면 안 되나

**몰랐던 것**
DB 표 구조를 바꾸려면 처음 만든 SQL 파일(`002_subscriptions.sql`)을 고치면 된다고 생각했다. 그런데 "이미 적용한 SQL은 고치지 않는다"는 규칙이 있었고, 이유를 몰랐다.

**공부한 방법**
- 저장소의 `apps/server/migrate.js`를 한 줄씩 읽었다.
- 마이그레이션을 적용할 때마다 `schema_migrations` 표에 파일 이름과 **sha256 체크섬**을 저장하고, 다음 실행 때 파일 내용의 체크섬이 다르면 "적용한 SQL을 수정했습니다"라며 멈춘다는 것을 확인했다.
- 실제 DB에서 `schema_migrations` 표를 조회해 어떤 파일이 적용됐는지 확인했다.

**적용한 과정**
- 005에서 `002_subscriptions.sql`이 기존 형식과 조금 달랐지만(`BIGSERIAL`, `IF NOT EXISTS`), 이미 적용된 상태라 **고치지 않았다**.
- 006 N빵에서 인원 열을 추가할 때 `npm run new-migration -- subscription_share`로 **새 파일 003**을 만들었다.
- 최대 인원을 10명에서 5명으로 줄일 때도 003을 고치지 않고 **004**를 만들어 제약 조건만 바꿨다. 5명을 넘는 기존 행이 있으면 5로 맞춘 뒤 제약을 걸도록 했다.

**결과**
- 로컬과 Neon 모두 001~004가 순서대로 적용됐다. Render가 시작할 때마다 `이미 적용: 001~004`로 건너뛴다.
- DB에 인원 6명을 직접 넣어 보니 `violates check constraint "subscriptions_share_count_check"`로 거절됐다. 서버 검증을 우회해도 DB가 한 번 더 막는다.
- 구조가 바뀐 기록이 파일로 남아서, 왜 바꿨는지 스펙(006 v1.1)과 함께 추적할 수 있다.

---

## 2. CORS: 브라우저에서 수정·삭제 요청이 막히는 이유

**몰랐던 것**
curl로는 잘 되는 요청이 브라우저에서는 막힐 수 있다는 것을 몰랐다. 기존 서버는 메모 저장용이라 `GET`, `POST`와 `Content-Type` 헤더만 허용하고 있었다.

**공부한 방법**
- `apps/server/index.js`의 CORS 부분을 읽었다. 허용한 출처(`ALLOWED_ORIGIN`), 메서드, 헤더를 응답 헤더로 알려 주는 방식이었다.
- 브라우저는 `PATCH`, `DELETE`나 직접 만든 헤더(`X-User-Code`)를 보내기 전에 `OPTIONS` **사전 요청(preflight)**으로 허용 여부를 먼저 묻는다는 것을 알았다.
- curl에 `-X OPTIONS -H 'Origin: …'`을 붙여 브라우저의 사전 요청을 흉내 내고, 응답 헤더를 직접 확인했다.

**적용한 과정**
- 허용 메서드에 `PATCH, DELETE`, 허용 헤더에 `X-User-Code`를 추가했다.
- 배포 후 Render의 `ALLOWED_ORIGIN`에 Vercel 화면 주소와 로컬 주소를 쉼표로 함께 넣었다.

**결과**
- 배포 주소를 `Origin`으로 보낸 사전 요청에 `access-control-allow-origin: https://subscription-check-kappa.vercel.app`, 메서드와 헤더 허용이 모두 돌아왔다.
- 화면 연결 전에 미리 고쳐서, 화면을 붙였을 때 CORS 오류 없이 바로 동작했다.
- 배운 점: CORS는 **인증이 아니다**. 브라우저만 지키는 규칙이라 curl은 막지 못한다. 그래서 사용자 구분과 입력 검증은 서버가 따로 해야 한다.

---

## 3. 로그인 없이 사용자 구분하기

**몰랐던 것**
로그인을 만들지 않고 "내 구독"과 "남의 구독"을 어떻게 나누는지, 그리고 그 방법의 한계가 무엇인지 몰랐다.

**공부한 방법**
- 스펙 005에서 "사용자 코드(영문·숫자 4~20자)"로 정해 두고, 서버가 모든 요청에서 이 값을 어떻게 받아야 하는지 찾아봤다.
- 요청 본문이 아니라 **헤더**(`X-User-Code`)로 보내면 모든 API에서 같은 방식으로 꺼낼 수 있다는 것을 알았다.

**적용한 과정**
- 서버: `/api/subscriptions`로 시작하는 모든 요청에서 헤더를 먼저 검사하고(형식이 틀리면 400), 모든 SQL에 `WHERE user_code = $2`를 붙였다.
- 남의 구독을 수정·삭제하려 하면 **403이 아니라 404**로 응답했다. 403은 "그 구독이 있긴 하다"는 정보를 주기 때문이다.
- 화면: 첫 화면에서 코드를 받아 모든 요청 헤더에 넣었다. 코드만 브라우저에 기억하고, 구독 데이터는 전부 서버·DB에 저장했다.

**결과**
- 다른 코드로 목록을 요청하면 빈 목록, 수정·삭제는 404가 나왔다(로컬·배포 모두 확인).
- 같은 코드로 다른 브라우저에서 접속하면 같은 목록이 보였다.
- **한계**: 코드는 비밀번호가 아니라서, 코드를 아는 사람은 누구나 그 목록을 볼 수 있다. 그래서 개인정보·결제수단은 넣지 말라고 첫 화면에 안내했다.

---

## 4. 날짜와 시간대

**몰랐던 것**
"결제 3일 전"을 계산할 때 "오늘"이 어디 기준인지 생각하지 못했다. 서버(Render)와 DB(Docker)는 기본이 UTC라, 한국 시간 새벽 0~9시에는 날짜가 하루 어긋날 수 있었다.

**공부한 방법**
- `pg` 라이브러리가 DATE 열을 JavaScript `Date` 객체로 바꾸면서 시간대 때문에 날짜가 하루 밀릴 수 있다는 것을 알았다.
- JavaScript의 `Intl.DateTimeFormat`에 시간대를 지정하면 원하는 지역의 날짜를 구할 수 있다는 것을 찾았다.
- PostgreSQL의 `date + interval '1 month'`가 말일(1/31 → 2/28)을 어떻게 처리하는지 직접 실행해 봤다.

**적용한 과정**
- DB에서 날짜를 꺼낼 때 `next_billing_date::text`로 문자열 그대로 받았다.
- 서버의 "오늘"은 `Asia/Seoul` 기준으로 계산해서 SQL에 매개변수로 넘겼다.
- 007 "다음 결제일로 넘기기"는 처음 결제일에 1개월씩 **곱해서** 더했다(1/31 → 2/28 → 3/31). 한 달씩 계속 더하면 28일로 굳어 버리기 때문이다.
- 날짜 입력은 `2026-02-30` 같은 없는 날짜를 서버에서 거절했다.

**결과**
- 오늘 기준 3일 뒤는 알림에 나오고 4일 뒤는 나오지 않았다(C7).
- 1/31 월간 구독을 넘기면 12/31, 11/30은 12/30, 여러 달 지난 9/10은 한 번에 12/10이 됐다(R3·R5).
- **한계**: 화면의 D-day는 접속한 기기의 날짜로 계산하므로, 해외 시간대 기기에서는 서버와 하루 차이가 날 수 있다.

---

## 5. 배포: 화면 · 서버 · DB를 환경변수로 잇기

**몰랐던 것**
로컬에서는 `localhost`로 다 연결되는데, 세 서비스(Vercel, Render, Neon)에 나눠 올리면 서로를 어떻게 찾는지 몰랐다.

**공부한 방법**
- 저장소의 `apps/web/src/api.js`, `apps/server/db.js` 주석과 `.env.example`을 읽고, 값이 어디서 들어오는지 따라갔다.
- Render 배포 로그와 서버의 `/health`, `/db-check` 응답으로 각 단계가 연결됐는지 하나씩 확인했다.

**적용한 과정**

| 값 | 넣은 곳 | 역할 |
|---|---|---|
| `DATABASE_URL` | Render (+ 로컬 `.env.cloud.local`) | 서버 → Neon DB |
| `ALLOWED_ORIGIN` | Render | 서버가 허용하는 화면 주소 |
| `VITE_API_URL` | Vercel | 화면 → 서버 주소 (빌드할 때 코드에 들어감) |

- Neon DB 주소에는 비밀번호가 들어 있어 `.gitignore`에 걸리는 `.env.cloud.local`에만 두고 GitHub에 올리지 않았다.
- `VITE_`로 시작하는 값은 브라우저 코드에 그대로 들어가 공개된다는 것을 알고, 서버 주소만 넣었다.

**결과**
- 처음 Render 배포에서 `DATABASE_URL이 없거나 형식이 틀렸습니다`로 서버가 멈췄다. 로그 한 줄로 환경변수 값이 잘못 들어간 것을 찾았고, 주소만 다시 붙여 넣어 해결했다. (회고 문서 2절)
- 최종 확인: `/health` → 최신 커밋 `3ee7bd0`, `/db-check` → `Neon`, `schemaReady: true`, 화면 코드 안에 Render 주소가 들어간 것을 확인했다.
- Render 무료 서버는 15분쯤 요청이 없으면 잠들어 첫 접속이 30초~1분 걸린다는 것도 알게 됐다. 화면 아래 연결 상태 줄이 "서버 깨우는 중"을 보여 준다.

---

## 공부한 방법 정리

- **코드와 주석 읽기**: 이미 있는 12주차 구조(`migrate.js`, `db.js`, `index.js`, `api.js`)를 먼저 읽고 그 방식에 맞춰 구현했다.
- **AI 도구(Claude Code)에게 묻기**: 구조 설명과 구현 초안을 받은 뒤, 결과를 직접 실행해서 확인했다.
- **직접 요청해 보기**: curl로 완료 조건을 하나씩 요청하고 응답 코드와 DB 행을 확인했다. 같은 검증을 로컬과 배포에서 각각 돌렸다.
- **로그 읽기**: 배포 문제는 Render 로그와 `/health`, `/db-check` 응답에서 원인을 찾았다.

## 참고한 자료

배포 단계에서 각 서비스의 공식 문서와 설정 화면 안내를 보며 진행했다.

| 주제 | 자료 | 본 내용 |
|---|---|---|
| 서버 배포 | Render Docs — Deploy a Node Express App (https://render.com/docs/deploy-node-express-app) | Web Service 만들기, Root Directory·Build·Start Command 설정 |
| 서버 환경변수 | Render Docs — Environment Variables (https://render.com/docs/configure-environment-variables) | `DATABASE_URL`, `ALLOWED_ORIGIN`을 넣고 저장하면 다시 배포되는 방식 |
| Node 버전 | Render Docs — Setting Your Node.js Version (https://render.com/docs/node-version) | `package.json`의 `engines`로 버전이 정해지는 것 (배포 로그에 나온 링크) |
| 무료 서버 | Render Docs — Deploy for Free (https://render.com/docs/free) | 무료 인스턴스가 쉬면 잠들고 첫 요청에 깨어나는 것 |
| DB | Neon Docs — Connect from any application (https://neon.tech/docs/connect/connect-from-any-app) | 연결 문자열 형식, `sslmode=require` |
| 화면 배포 | Vercel Docs — Vite (https://vercel.com/docs/frameworks/vite), Environment Variables (https://vercel.com/docs/environment-variables) | Root Directory를 `apps/web`로, `VITE_API_URL` 설정 후 다시 배포 |
| 빌드 환경변수 | Vite — Env Variables and Modes (https://vite.dev/guide/env-and-mode) | `VITE_`로 시작하는 값만 화면 코드에 들어가고, 그래서 공개된다는 것 |
| CORS | MDN — 교차 출처 리소스 공유(CORS) (https://developer.mozilla.org/ko/docs/Web/HTTP/CORS) | 사전 요청(preflight), 허용 메서드·헤더 |
| 날짜 계산 | PostgreSQL Docs — Date/Time Functions (https://www.postgresql.org/docs/current/functions-datetime.html) | `date + interval`, 말일 처리 |
