---
name: review-change
description: photo-organizer 의 변경을 사진 안전과 계약 일치 관점에서 검토한다. "검토해줘", "이 변경 괜찮아?" 요청이나 build-feature 의 검토 단계에서 사용한다. 문서만 바뀐 경우에는 사용하지 않는다.
---

# 변경 검토

1. 바뀐 파일 목록을 만든다.
2. 해당하는 검토자만 부른다. 둘 이상이면 한 번에 병렬로 부른다.
   - 파일 쓰기·삭제, 계획, 보관함, 게이트웨이, IPC → `photo-safety-reviewer`
   - 명령 표, 처리기, 클라이언트, 화면 호출 → `contract-reviewer`
   - 분류 규칙·기준값(`analyze.ts`, `analysis.ts`, `groupings.ts`) → `classification-reviewer`
3. 바뀐 파일 경로와 의도한 동작만 넘긴다. 메인의 결론은 넘기지 않는다(같은 결론으로 끌려가지 않게).
4. 받은 항목은 메인이 코드나 테스트로 재현해 본다. 재현된 것만 고치고, 고친 것에는 테스트를 붙인다.
5. 고친 것, 재현되지 않은 것, 미검토 범위를 나눠 보고한다.
