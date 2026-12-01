// Opens the Hilan browser window that fill-month.js controls.
// Step 1: run this, log in to Hilan in the window that opens, then leave the window open.
// Your login is stored in ~/.wh-browser-profile (outside this folder). Nothing is stored here.
const { chromium } = require('playwright');

(async () => {
  await chromium.launchPersistentContext(process.env.HOME + '/.wh-browser-profile', {
    headless: false,
    viewport: null,
    args: ['--remote-debugging-port=9333'],
  });
  console.log('Browser open. Log in to Hilan, then run: node fill-month.js');
  setInterval(() => {}, 1 << 30);
})();
