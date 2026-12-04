# 백엔드 배포 (Render 무료)

레포 루트의 [`render.yaml`](../render.yaml)에 설정이 다 들어 있어요. 한 번만 연결하면 **main 에 푸시할 때마다 자동으로 다시 배포**돼요. 프론트가 다른 브랜치에 푸시하는 건 배포에 영향이 없어요.

## 처음 한 번만

1. https://render.com 에 GitHub 계정으로 가입·로그인
2. 대시보드 오른쪽 위 **New → Blueprint**
3. `king-gyuuuu/likelion-hackathon` 레포 선택 (안 보이면 "Configure GitHub" 에서 레포 접근 허용)
4. `GEMINI_API_KEY` 입력칸이 나오면 Gemini 키 붙여 넣기
5. **Apply** → 빌드 로그가 끝나고 `Live` 가 되면 완료 (처음엔 3~5분)

주소는 `https://forgery-check-backend.onrender.com` 같은 모양이에요. 이름이 겹치면 뒤에 글자가 붙어요. 확인은 `주소/api/health` 가 `{"ok":true}` 면 성공이에요.

## 프론트에 알려 줄 것

- API 기본 주소: 위 Render 주소 (끝에 `/` 없이)
- CORS 는 모든 주소를 허용해 둬서 프론트를 어디에 배포해도 돼요

## 무료 플랜에서 알아 둘 것

| 상황 | 내용 | 대처 |
|---|---|---|
| **15분 동안 요청이 없으면 잠듦** | 다음 첫 요청이 50초 이상 걸려요 | 시연 5분 전에 `주소/api/health` 를 한 번 열어 깨워 두기 |
| 재시작·재배포 | 메모리에 있던 세션·결과·업로드 파일이 모두 사라져요 | 시연 중에는 main 에 푸시하지 않기 |
| 사용 시간 | 무료는 한 달 사용 시간 한도가 있어요 | 이 서비스 하나만 돌리면 충분해요 |
| 공개 주소 | 주소를 아는 누구나 업로드할 수 있어요 | 가상 서류만 쓰고, Gemini 무료 사용량이 줄어드는 것만 주의 |

## 키를 바꿀 때

Render 대시보드 → 서비스 → **Environment** → `GEMINI_API_KEY` 수정 → 저장하면 자동으로 재시작돼요. 키는 레포에 절대 넣지 마세요.

## 로컬에서 돌릴 때

```bash
cd backend
cp .env.example .env   # 처음 한 번. .env 에 GEMINI_API_KEY 넣기
npm run dev            # .env 를 자동으로 읽어요
```
