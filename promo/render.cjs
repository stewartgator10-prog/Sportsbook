// Renders video.html frame by frame (30 fps, 1920×1080) with 4 browser pages in parallel.
// node render.cjs [fps]  → frames/f-00000.jpg …
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
(async () => {
  const fps = Number(process.argv[2] || 30), total = 60, n = Math.round(total * fps), workers = 4;
  const dir = path.join(__dirname, 'frames');
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  const browser = await chromium.launch();
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); process.exit(1); });
    await page.goto('file://' + path.join(__dirname, 'video.html'));
    await page.evaluate(() => window.ready);
    while (next < n) {
      const i = next++;
      await page.evaluate((t) => window.seek(t), i / fps);
      await page.screenshot({ path: path.join(dir, `f-${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 95 });
      if (++done % 300 === 0) console.log(`${done}/${n}`);
    }
  }));
  await browser.close();
  console.log('frames', n);
})();
