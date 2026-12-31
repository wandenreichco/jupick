// Where swipe/visit events go. Paste the Google Apps Script web app URL here
// (see docs/metrics-setup.md). Empty = events are only kept on the device.
window.JUPICK_CONFIG = {
  metricsUrl: 'https://script.google.com/macros/s/AKfycbxQ2WM2WFI30B1tCz6f-58BkI2eOfrt-mRkSCfrQfqYBN4fcwSXG20YeYBSfzxtbwEl2Q/exec',
  buyAmount: 10000,
  cardsPerRound: 10,
  // Kakao login: REST API key of the Kakao app (public, it is the client_id in the login address).
  // Empty = no login button anywhere. The client secret stays in the Apps Script, see docs/kakao-setup.md.
  kakaoRestKey: '',
};
