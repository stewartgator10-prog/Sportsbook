// Preview frames: node shot.cjs 4.9 12.5 …  → preview/f-<time>.png (half size)
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const times = process.argv.slice(2).map(Number);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 0.5 });
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
  await page.goto('file://' + path.join(__dirname, 'video.html'));
  console.log('animations', await page.evaluate(() => window.ready));
  for (const t of times) {
    await page.evaluate((x) => window.seek(x), t);
    await page.screenshot({ path: path.join(__dirname, 'preview', `f-${t.toFixed(2)}.png`) });
  }
  await browser.close();
})();
