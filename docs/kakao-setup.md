# 카카오 로그인 설정

> Vercel에 올린 사이트는 2번(Apps Script) 대신 `api/kakao.js`가 로그인 확인을 한다.
> Vercel 프로젝트 > Settings > Environment Variables 에 `KAKAO_SECRET` 하나만 넣고 다시 배포하면 된다 (REST API 키는 공개 값이라 `api/kakao.js`와 `config.js`에 있다).
> 앱은 `/api/kakao`(GET)가 `ready: true`를 돌려줄 때만 로그인 버튼을 보여 준다.
> 리다이렉트 URI는 Vercel 주소(예: `https://jupick.vercel.app/`)로 등록한다.

앱은 로그인 시작만 하고, 로그인 확인(코드를 토큰으로 바꾸기)은 지표 수집용 Apps Script가 한다.
시크릿은 Apps Script의 스크립트 속성에만 두고 저장소에는 넣지 않는다.

## 1. 카카오 디벨로퍼스 (developers.kakao.com)
1. 애플리케이션 추가 (이름 Jupick).
2. [앱] > [플랫폼 키]에서 REST API 키를 확인한다. 같은 화면에서 클라이언트 시크릿도 확인한다.
3. 카카오 로그인 사용 설정을 켠다.
4. 리다이렉트 URI에 `https://wandenreichco.github.io/jupick/` 를 등록한다 (끝의 `/` 포함).
5. 동의항목은 아무것도 켜지 않는다. 앱은 회원번호만 쓰고 카카오 프로필(닉네임·사진)은 읽지 않는다. 닉네임은 로그인 뒤 앱에서 직접 정한다.

## 2. Apps Script ("Jupick 지표 수집")
1. `docs/metrics-apps-script.gs` 내용으로 코드를 바꾼다 (doPost의 kakao 분기와 kakao_ 함수가 추가됨).
2. 프로젝트 설정 > 스크립트 속성에 `KAKAO_REST_KEY`, `KAKAO_SECRET` 을 넣는다.
3. 배포 > 배포 관리 > 수정 > 새 버전으로 배포한다 (웹 앱 URL은 그대로). 처음 한 번 외부 요청 권한을 승인한다.

## 3. 앱
`config.js`의 `kakaoRestKey`에 REST API 키를 넣는다. 비어 있으면 로그인 버튼이 어디에도 안 보인다.

## 동작
- 첫 매수 직후 한 번 로그인 안내가 뜨고 "나중에 할게요"로 넘길 수 있다. 프로필 탭에서도 로그인·로그아웃한다.
- 로그인하면 기기에 카카오 회원번호만 저장한다. 직접 정한 닉네임은 회원번호와 함께 Supabase(jupick_users)에 저장한다. 지표 시트에는 회원 정보를 쓰지 않는다.
- 포트폴리오는 여전히 기기(localStorage)에만 있다. 기기 간 이어하기는 서버 저장소가 생겨야 한다.
