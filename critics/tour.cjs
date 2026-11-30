// A guided first night in the app, on a phone, for the critics. Each step saves a
// screenshot and a caption to <out>/; a step that can't run is logged and skipped.
//   node critics/tour.cjs [url] [outDir]
// Creates a room "Critic Night <time>" (host + 3 bots) and joins a second guest via the
// invite link. Prints the room code at the end so it can be deleted afterwards.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const URL = process.argv[2] || 'http://localhost:4173';
const OUT = process.argv[3] || 'critics/shots/latest';
fs.mkdirSync(OUT, { recursive: true });
const captions = [];
let n = 0;
async function shot(page, name, caption, full = false) {
  n += 1;
  const file = `${String(n).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: path.join(OUT, file), fullPage: full });
  captions.push(`${file}: ${caption}`);
}
async function step(label, fn) {
  try {
    await fn();
  } catch (e) {
    captions.push(`(skipped: ${label}: ${String(e.message).split('\n')[0]})`);
  }
}

(async () => {
  const browser = await chromium.launch();
  const US = { timezoneId: 'America/New_York', locale: 'en-US' }; // players are in the US: "today" is a US day
  const phone = await browser.newContext({ ...devices['iPhone 13'], ...US });
  // Netlify deploy previews float a review toolbar over the page; it isn't part of the app.
  const hideNetlifyBar = () => {
    const css = document.createElement('style');
    css.textContent = '[data-netlify-deploy-id]{display:none!important}';
    document.documentElement.appendChild(css);
  };
  await phone.addInitScript(hideNetlifyBar);
  const page = await phone.newPage();
  let code = null;

  await step('home', async () => {
    await page.goto(URL);
    await page.waitForTimeout(1500);
    await shot(page, 'home', 'First visit: the home page, top of the screen');
    await shot(page, 'home-full', 'The whole home page, scrolled', true);
  });

  await step('host a room', async () => {
    const form = page.locator('form', { has: page.getByRole('heading', { name: 'Host a room' }) });
    await form.scrollIntoViewIfNeeded();
    await form.getByLabel('Room name').fill(`Critic Night ${new Date().toISOString().slice(11, 16)}`);
    await form.getByLabel('Your nickname').fill('Sam');
    await shot(page, 'host-form', 'Hosting: the "Host a room" form, filled in');
    await form.getByRole('button', { name: 'Open the room' }).click();
    await page.waitForURL(/\/r\/[A-Z0-9]{5}/, { timeout: 15000 });
    code = page.url().match(/\/r\/([A-Z0-9]{5})/)[1];
    await page.waitForTimeout(2500);
  });

  await step('tutorial', async () => {
    for (let i = 1; i <= 6; i++) {
      const title = page.locator('#tut-title');
      if (!(await title.count())) break;
      await shot(page, `tutorial-${i}`, `First-time tutorial, step ${i}`);
      const next = page.locator('.tut-skip').locator('..').locator('.btn-go').first();
      if (await next.count()) await next.click();
      else await page.locator('[role="dialog"] .btn-go').first().click();
      await page.waitForTimeout(500);
    }
  });

  await step('first screen', async () => {
    await page.waitForTimeout(800);
    await shot(page, 'room-first', 'In the room right after the tutorial ("Make my first pick" lands on the Board)');
  });

  await step('track', async () => {
    await page.getByRole('button', { name: /Track/ }).last().click({ force: true });
    await page.waitForTimeout(800);
    await shot(page, 'room-track', 'The Track tab (the race, the live feed)');
  });

  await step('board', async () => {
    await page.getByRole('button', { name: /Board/ }).last().click({ force: true });
    await page.waitForTimeout(1200);
    await shot(page, 'board', 'The Board tab: today\'s games and lines');
    await shot(page, 'board-full', 'The whole board, scrolled', true);
  });

  await step('pick + slip', async () => {
    const btn = page.locator('button.pick-btn, button.odds-btn').first();
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await page.waitForTimeout(600);
    await shot(page, 'slip-bar', 'After tapping one line: the bet slip bar');
    await page.locator('.slip-bar').click();
    await page.waitForTimeout(600);
    await shot(page, 'slip-open', 'The bet slip, opened');
    const chip = page.locator('.slip .chip', { hasText: /^25$/ });
    if (await chip.count()) await chip.first().click();
    await page.waitForTimeout(300);
    await shot(page, 'slip-amount', 'The slip after choosing an amount');
    await page.locator('.slip .btn-go, .btn-go.big').last().click();
    await page.waitForTimeout(1500);
    await shot(page, 'after-bet', 'Right after placing the bet');
  });

  await step('player props', async () => {
    await page.getByRole('button', { name: /Board/ }).last().click({ force: true });
    await page.waitForTimeout(500);
    const link = page.getByText(/Who scores tonight|Big nights|Player props/).first();
    if (await link.count()) {
      await link.click();
      await page.waitForTimeout(1500);
      await page.waitForTimeout(800);
      await shot(page, 'player-props', 'Player props for a game (TD scorers, yards)');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
  });

  await step('tickets', async () => {
    await page.getByRole('button', { name: /My tickets/ }).click({ force: true });
    await page.waitForTimeout(800);
    await shot(page, 'my-tickets', 'My tickets tab');
  });

  await step('host tab + bots', async () => {
    await page.getByRole('button', { name: /Host/ }).last().click({ force: true });
    await page.waitForTimeout(800);
    await shot(page, 'host-tab', 'Host tab (host-only controls)', true);
    // Three computer players, then let them take a turn so the room has some life.
    const seat = await page.evaluate((c) => JSON.parse(localStorage.getItem('bbc:seats') || '{}')[c], code);
    const { createClient } = require(path.resolve('node_modules/@supabase/supabase-js'));
    const cfg = fs.readFileSync(path.resolve('src/config.js'), 'utf8');
    const url = cfg.match(/SUPABASE_URL\s*=\s*['"]([^'"]+)/)[1];
    const key = cfg.match(/SUPABASE_PUBLISHABLE_KEY\s*=\s*['"]([^'"]+)/)[1];
    const sb = createClient(url, key, { auth: { persistSession: false } });
    for (const persona of ['vibes', 'lock', 'fade']) await sb.rpc('bbc_add_bot', { p_player: seat.playerId, p_secret: seat.secret, p_persona: persona });
    await fetch(`${URL}/api/bots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...seat, reason: 'live' }) }).catch(() => null);
    await page.waitForTimeout(2000);
  });

  // A second person joining from the invite link, on their own phone.
  if (code) {
    const guestCtx = await browser.newContext({ ...devices['iPhone 13'], ...US });
    await guestCtx.addInitScript(hideNetlifyBar);
    const guest = await guestCtx.newPage();
    await step('guest join', async () => {
      await guest.goto(`${URL}/r/${code}`);
      await guest.waitForTimeout(2000);
      await shot(guest, 'guest-join', 'A friend opens the invite link (never played before)');
      await guest.locator('input').first().fill('Riley');
      await shot(guest, 'guest-join-filled', 'The friend types a nickname');
      await guest.locator('.btn-go.big').first().click();
      await guest.waitForTimeout(2500);
      await shot(guest, 'guest-first-screen', 'What the friend sees right after joining');
    });
    await step('guest tutorial', async () => {
      for (let i = 1; i <= 6; i++) {
        if (!(await guest.locator('#tut-title').count())) break;
        if (i > 1) await shot(guest, `guest-tutorial-${i}`, `Friend's tutorial, step ${i}`);
        await guest.locator('[role="dialog"] .btn-go, .tut .btn-go').first().click();
        await guest.waitForTimeout(400);
      }
      await guest.waitForTimeout(800);
      await shot(guest, 'guest-track', 'The friend in the room after the tutorial');
    });
    await step('host feed', async () => {
      await page.goto(`${URL}/r/${code}`);
      await page.waitForTimeout(2000);
      await page.getByRole('button', { name: /Track/ }).click({ force: true });
      await page.waitForTimeout(1500);
      await shot(page, 'host-feed', 'Back on the host: the Track tab and feed after the friend joined', true);
    });
  }

  await step('desktop', async () => {
    const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...US });
    await deskCtx.addInitScript(hideNetlifyBar);
    const desk = await deskCtx.newPage();
    const seats = await page.evaluate(() => localStorage.getItem('bbc:seats'));
    await desk.addInitScript((s) => { localStorage.setItem('bbc:seats', s); localStorage.setItem('bbc:tutorial-seen', '1'); }, seats);
    await desk.goto(`${URL}/r/${code}`);
    await desk.waitForTimeout(2500);
    await shot(desk, 'desktop-room', 'The same room on a laptop / TV');
  });

  await step('watch', async () => {
    await page.goto(`${URL}/watch`);
    await page.waitForTimeout(1500);
    await shot(page, 'watch', 'The /watch intro video page');
  });

  fs.writeFileSync(path.join(OUT, 'captions.txt'), captions.join('\n') + `\n\nroom code: ${code}\n`);
  console.log(captions.join('\n'));
  console.log(`ROOM ${code}`);
  await browser.close();
})();
