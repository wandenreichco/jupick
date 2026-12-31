# Vercel 배포

- Vercel에서 `wandenreichco/jupick` 저장소를 연결하면 main에 푸시될 때마다 배포된다. 설정은 `vercel.json`에 있다
  (프레임워크 없음, 빌드 명령 `node scripts/stamp.mjs`, 출력 폴더 `.`).
- 시세 등 `data/*.json`은 GitHub Actions(`deploy.yml`)가 계속 갱신해 main에 커밋하고, 그 커밋이 Vercel 배포를 일으킨다.
- git에 없는 파일(가격 이력 `data/hist`, 풀 밖 로고 `assets/lx`, 장중 봉 `data/intra`)은 Actions 캐시에만 있어서
  GitHub Pages가 계속 서비스한다. Vercel 사이트는 `config.js`의 `cacheBase` 주소에서 읽는다. 그래서 GitHub Pages 배포는 끄면 안 된다.
- 주소 이사: `config.js`의 `movedTo`에 새 주소를 넣으면 옛 주소(github.io)를 연 사람을 새 주소로 보내면서
  기기에 저장된 기록을 주소의 # 뒤에 실어 넘긴다. 새 주소에 아직 기록이 없을 때만 받아들인다.
