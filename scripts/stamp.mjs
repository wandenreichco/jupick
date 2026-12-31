// Build stamp for hosts that build from git (Vercel): same as the "build stamp" step of the GitHub Pages workflow.
// index.html loads app.js?v=<sha>, and the app reloads itself when version.json names a newer build.
import { readFileSync, writeFileSync } from 'node:fs';
const v = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || String(Date.now())).slice(0, 7);
let html = readFileSync('index.html', 'utf8').replaceAll('?v=dev', '?v=' + v);
// link previews should point at the address this build is served from
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
if (host) html = html.replaceAll('https://wandenreichco.github.io/jupick/', 'https://' + host + '/');
writeFileSync('index.html', html);
writeFileSync('version.json', JSON.stringify({ v }));
console.log('stamped', v);
