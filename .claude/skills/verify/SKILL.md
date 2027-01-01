---
name: verify
description: photo-organizer 가 실제로 동작하는지 확인한다. 기능을 끝냈을 때, "검증해줘", "웹이랑 일렉트론 둘 다 되는지 봐줘" 요청에 사용한다.
---

# 검증

1. `pnpm verify`: 의존 방향, 타입, 테스트, 웹·Electron 빌드.
2. 화면을 바꿨으면 가짜 보관함으로 띄워 본다(`node scripts/demo-library.ts <폴더>`).
   - 웹: `PHOTO_ORGANIZER_LIBRARY`·`PHOTO_ORGANIZER_DATA_DIR` 을 가짜 폴더로 두고 `pnpm web`
   - Electron: 같은 환경 변수로 `pnpm desktop`
   - 앱 창만 캡처한다. **실제 사진이 나오는 화면은 캡처하지 않는다.**
3. 수집 쪽을 바꿨으면 실제 보관함에 `pnpm cli collect` 를 두 번 돌린다. 두 번째는 추가·변경이 0 이어야 한다.
4. 앱 동작이 바뀌었고 `/Applications/Photo Organizer.app` 이 설치돼 있으면 `pnpm install:mac` 으로 다시 설치한다. 저장소만 고치면 사용자가 쓰는 앱은 예전 그대로다. 켜져 있으면 끄지 않고 사용자에게 알린다.
5. 승인은 대신하지 않는다. 승인 이후 단계는 사용자가 실행한 결과로 확인하고, 그전에는 "미확인"으로 보고한다.
