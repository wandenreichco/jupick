# Jupick

주식을 카드처럼 넘기며 고르는 모의투자 웹앱(MVP). 오른쪽 = 샀다(1만원어치), 왼쪽 = 패스, 위 = 자세히.

- 정적 웹앱: `index.html`, `app.js`, `style.css` (빌드 없음). 진행 상황은 각자 기기(localStorage)에 저장돼요.
- 종목 50개: `data/stocks.json` (투자성향 6유형 × 8~9개, Investment Highlight 3줄 포함)
- 시세: `scripts/fetch-prices.mjs`가 GitHub Actions에서 장중 30분마다 지연 시세를 받아 `data/prices.json`에 저장해요.
- 지표: `config.js`의 `metricsUrl`에 구글 Apps Script 웹 앱 주소를 넣으면 스와이프·재방문이 시트에 쌓여요. 설정법은 `docs/metrics-setup.md`.

로컬 실행: `npx serve .` 후 휴대폰 크기로 열기. 첫 실시간 시세 전에는 `node scripts/make-sample-prices.mjs`로 샘플 시세를 만들 수 있어요.
