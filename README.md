# 구구레터

친구에게 마음을 쪽지로 전하는 서비스. Next.js 앱 하나에 화면과 API가 함께 있고, DB와 로그인은 Supabase를 사용합니다.

> 팀 프로젝트로 만든 프론트엔드와 백엔드를, 원작자의 허락을 받아 하나로 합치고 다듬은 버전입니다.

## 구조

| 위치 | 역할 |
|---|---|
| `src/app` | 화면 (App Router) |
| `src/app/api` | API 라우트 |
| `src/server` | 서버 전용 로직 (service role로 DB 접근) |
| `supabase/migrations` | DB 스키마와 권한 |
| `scripts` | 로컬용 가짜 카카오 로그인, 통합 테스트 |

브라우저는 테이블을 직접 읽거나 쓰지 않고 `/api`만 호출합니다. 예외는 받은 쪽지 실시간 알림이며, 내용과 보낸 사람이 빠진 최소 컬럼만 열려 있습니다.

## 로컬 실행

Node.js 22와 Docker Desktop이 필요합니다.

```bash
npm install
npx supabase start -x studio,logflare,vector,imgproxy,edge-runtime,storage-api,mailpit
npx supabase status -o env     # 값을 .env.local에 입력 (.env.example 참고)
npm run mock-kakao             # 별도 터미널. 이름만 넣으면 로그인되는 가짜 카카오
npm run dev
```

http://localhost:3000 에서 확인합니다. 서버가 떠 있는 상태에서 `npm run test:local`로 통합 테스트를 실행할 수 있습니다.

## 배포 (Vercel + Supabase)

1. **Supabase**: 새 프로젝트를 만들고 마이그레이션을 적용합니다.
   ```bash
   npx supabase login
   npx supabase link --project-ref <프로젝트 ID>
   npx supabase db push --remote
   ```
   `supabase/config.toml`은 로컬 전용이므로 `supabase config push`는 실행하지 마세요.
2. **카카오**: [Kakao Developers](https://developers.kakao.com)에서 앱을 만들고 카카오 로그인을 켠 뒤, Redirect URI에 `https://<프로젝트 ID>.supabase.co/auth/v1/callback`을 등록합니다. 동의항목은 **닉네임**만 사용으로 설정합니다. REST API 키와 Client Secret을 Supabase의 Authentication → Providers → Kakao에 입력하고 **Allow users without an email**을 켭니다. (기본은 닉네임만 요청하므로 비즈 앱 전환이 필요 없습니다. 예전 계정을 이메일로 자동 연결하려면 비즈 앱에서 이메일 동의항목을 켠 뒤 `KAKAO_EMAIL_SCOPE=1`을 설정합니다.)
3. **Vercel**: `vercel.json`의 `regions`를 Supabase 프로젝트와 가까운 리전으로 맞추고(현재 서울 `icn1`), 저장소를 Import한 뒤 아래 환경변수를 넣습니다.

   | 이름 | 값 |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon(publishable) 키 |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role(secret) 키. 공개 금지 |
   | `SMTP_USER`, `SMTP_PASS` | (선택) 쪽지 도착 알림 메일을 보낼 Gmail 주소와 앱 비밀번호. 공개 금지 |
   | `NEXT_PUBLIC_POSTHOG_KEY` | (선택) PostHog 프로젝트 키 (`phc_`) |
   | `CRON_SECRET` | (선택) 매일 00:05(한국 시간)쯤 가입자·쪽지 합계를 PostHog로 보낼 때 쓰는 임의의 비밀값. 공개 금지 |

4. **로그인 주소**: Supabase의 Authentication → URL Configuration에서 Site URL을 `https://<도메인>`으로, Redirect URLs에 `https://<도메인>/**`을 추가합니다.
