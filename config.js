// Where swipe/visit events go. Paste the Google Apps Script web app URL here
// (see docs/metrics-setup.md). Empty = events are only kept on the device.
window.JUPICK_CONFIG = {
  metricsUrl: 'https://script.google.com/macros/s/AKfycbxQ2WM2WFI30B1tCz6f-58BkI2eOfrt-mRkSCfrQfqYBN4fcwSXG20YeYBSfzxtbwEl2Q/exec',
  buyAmount: 10000,
  cardsPerRound: 10,
  // Kakao login: REST API key of the Kakao app (public, it is the client_id in the login address).
  // Empty = no login button anywhere. The client secret stays in the Apps Script, see docs/kakao-setup.md.
  kakaoRestKey: '86b76e01376212a2ca72e6aa1ba62fab',
  // Files kept only in the GitHub Actions cache (price history, long-tail logos, intraday bars) are served by
  // GitHub Pages; a site on another host (Vercel) reads them from here.
  cacheBase: 'https://wandenreichco.github.io/jupick/',
  // When the site moves, put the new address here: the old address then sends people there with their saved game.
  movedTo: 'https://jupick.vercel.app/',
};
