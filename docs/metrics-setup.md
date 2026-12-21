# 지표 기록 연결하기 (구글 시트, 5분)

1. 구글 시트를 새로 만들어요 (이름 예: `Jupick 지표`).
2. 메뉴 **확장 프로그램 → Apps Script** 를 열어요.
3. 기본 코드를 지우고 `docs/metrics-apps-script.gs` 내용을 통째로 붙여넣고 저장해요.
4. 오른쪽 위 **배포 → 새 배포** → 유형 **웹 앱**
   - 실행 사용자: **나**
   - 액세스 권한: **모든 사용자**
5. 권한 허용 후 나오는 **웹 앱 URL**(`https://script.google.com/macros/s/.../exec`)을 Claude에게 알려주세요.
   `config.js`의 `metricsUrl`에 넣으면 끝이에요.

## 결과 보기
- 원본 이벤트: 시트의 `events` 탭
- 성공지표 요약: `웹 앱 URL?action=report`
  - `swipesPerUser` 1인당 스와이프 수 (목표 20+)
  - `nextDayReturn.rate` 다음날 재방문율 (목표 30%+)
  - `survey` 1주 뒤 "없어지면 아쉬운가" 응답
