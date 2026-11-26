# Claude Code 요청문 (순서대로 하나씩 보낸다)

각 요청 전에 GitHub Desktop의 Changes가 비어 있는지 확인한다(저장점).
요청이 끝나면 diff를 확인하고, 직접 검증한 뒤에 커밋한다.

## 요청 1: 구조 파악

```
이 저장소의 apps/server가 records API를 어떻게 처리하는지 설명해 줘. 라우팅, 입력 검증, DB 질의, 마이그레이션 적용 방식을 파일 경로와 함께 알려 줘. 코드는 아직 고치지 마.
```

## 요청 2: 마이그레이션

```
apps/server/migrations/002_subscriptions.sql이 기존 마이그레이션 방식과 맞는지 확인하고, 다르면 001_records.sql 형식에 맞게 고쳐 줘. 001_records.sql은 고치지 마. 커밋은 하지 마.
```

확인: `npm run migrate` → Adminer에 subscriptions 표

## 요청 3: 서버 API

```
_docs/tasks/005-server-db/spec.md의 4절 API를 기존 records API와 같은 방식으로 구현해 줘. 입력 검증은 3절 규칙대로 서버에서 하고, 잘못된 입력은 400, 남의 구독은 404, 재알림 뒤 보류는 409로 응답해 줘. 기존 records API는 그대로 둬. 끝나면 5절 완료 조건 C4~C10을 curl로 직접 요청해서 결과를 표로 보여 줘. 커밋은 하지 마.
```

확인: 서버 재시작 → curl 결과를 내가 다시 실행 → Adminer 행 확인

## 요청 4: 화면 연결 (조원 HTML을 apps/web에 넣은 뒤)

```
apps/web의 구독 체크 화면이 브라우저 저장(localStorage 등) 대신 /api/subscriptions API를 쓰도록 바꿔 줘. 화면 모양과 000~004 동작은 바꾸지 마. 첫 화면에서 사용자 코드를 입력받고, 모든 요청에 X-User-Code 헤더로 보내 줘. 커밋은 하지 마.
```

확인: C1·C2·C3·C11을 화면에서 직접 → verification.md 기록
