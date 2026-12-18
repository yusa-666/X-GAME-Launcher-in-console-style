/*
 * First-run setup E2E check (packaged build).
 *   node tests/onboarding.js
 * Uses its own temporary data directories, windowed mode, no cleanup and simulated system tweaks.
 */
const { _electron } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
// The packaged executable requires administrator rights (UAC), which would block automated runs.
// Use the unpackaged Electron runtime unless explicitly testing the packaged build from an elevated shell.
const usePackaged = process.env.XBOX_TEST_PACKAGED === '1';
const executablePath = usePackaged
  ? path.join(root, 'dist', 'X-GAME-win32-x64', 'X-GAME.exe')
  : require('electron');
const stamp = Date.now();
const dataA = path.join(root, '.cache', 'onboarding-a-' + stamp);
const dataB = path.join(root, '.cache', 'onboarding-b-' + stamp);

function envFor(dataDir) {
  const env = {
    ...process.env,
    XBOX_LAUNCHER_WINDOWED: '1',
    XBOX_NO_CLEANUP: '1',
    XBOX_SYSTEM_TWEAKS_OFF: '1',
    XBOX_FAST_BOOT: '1',
    XBOX_LAUNCHER_DATA: dataDir,
  };
  delete env.XBOX_SKIP_ONBOARDING;
  delete env.XBOX_SKIP_PROFILE_PICKER;
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

async function launch(dataDir) {
  const app = await _electron.launch({
    executablePath,
    args: usePackaged ? [] : [root],
    env: envFor(dataDir),
    cwd: usePackaged ? path.dirname(executablePath) : root
  });
  const page = await app.firstWindow();
  page.on('pageerror', (err) => console.error('[pageerror]', err));
  page.setDefaultTimeout(15000);
  return { app, page };
}

async function readConfig(dataDir) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
}

async function fullSetupFlow() {
  const { app, page } = await launch(dataA);
  try {
    await page.waitForSelector('.setup-screen');
    assert.match(await page.locator('.setup-title').innerText(), /Choose your language/);
    assert.equal(await page.locator('[data-focus="setup-lang-next"]').getAttribute('aria-disabled'), 'true');
    assert.equal(await page.locator('.setup-language [data-focus="setup-skip"]').count(), 0, 'language step cannot be skipped');
    await page.screenshot({ path: path.join(dataA, '00-language.png') });
    await page.click('[data-focus="setup-lang-en"]');
    await page.click('[data-focus="setup-lang-next"]');
    await page.waitForSelector('.setup-welcome');
    assert.match(await page.locator('.setup-title').innerText(), /Welcome/);
    await page.screenshot({ path: path.join(dataA, '01-welcome.png') });

    await page.click('[data-focus="setup-next"]');
    await page.waitForSelector('.setup-profile');

    // Name is entered through the virtual keyboard.
    await page.click('[data-focus="setup-name"]');
    await page.waitForSelector('.modal-vk');
    await page.keyboard.type('Alex');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal-vk', { state: 'detached' });
    assert.equal(await page.locator('.setup-preview .pe-preview-name').innerText(), 'Alex');

    await page.click('[data-focus="setup-avatar-cat"]');
    await page.click('[data-focus="setup-accent-1"]');
    await page.click('[data-focus="setup-bg-aurora"]');
    await page.screenshot({ path: path.join(dataA, '02-profile.png') });

    await page.click('[data-focus="setup-profile-next"]');
    await page.waitForSelector('.setup-library');
    await page.waitForFunction(() => {
      const inst = window.XB && XB.Overlays && XB.Overlays.instance('setup');
      return inst && inst.params.scan && inst.params.scan.status === 'done';
    }, null, { timeout: 30000 });
    const scan = await page.evaluate(() => XB.Overlays.instance('setup').params.scan);
    assert.ok(scan.status === 'done');
    await page.screenshot({ path: path.join(dataA, '03-library.png') });

    await page.click('[data-focus="setup-finish"]');
    await page.waitForSelector('.setup-screen', { state: 'detached' });

    const cfg = await readConfig(dataA);
    assert.equal(cfg.onboarding.done, true);
    assert.equal(cfg.settings.interface.language, 'en');
    assert.equal(cfg.profiles.length, 1, 'seeded demo profiles are replaced by the created player');
    const p = cfg.profiles[0];
    assert.equal(p.name, 'Alex');
    assert.equal(p.avatar, 'cat');
    assert.equal(p.accent, '#4cc9f0');
    assert.equal(p.background, 'aurora');
    assert.equal(cfg.activeProfileId, p.id);

    // Empty library: Home keeps the background, tabs and a friendly empty state.
    const empty = await page.evaluate(async () => {
      const saved = XB.App.S.library;
      XB.App.setLibrary({ games: [], hidden: [], counts: { total: 0, installed: 0, epic: 0, steam: 0, local: 0 } }, { force: true });
      const hero = document.querySelector('#hero .hero-title')?.textContent || '';
      const emptyBlock = Boolean(document.querySelector('#tiles-row .empty'));
      const tabs = document.querySelectorAll('#topbar [data-focus^="tab-"]').length;
      const bg = document.querySelector('#bg-theme').style.backgroundImage;
      XB.App.setLibrary(saved, { force: true });
      return { hero, emptyBlock, tabs, bg };
    });
    assert.match(empty.hero, /Library is empty/);
    assert.equal(empty.emptyBlock, true);
    assert.equal(empty.tabs, 5);
    assert.ok(empty.bg.includes('aurora.svg'), 'profile background stays visible');
    await page.screenshot({ path: path.join(dataA, '04-empty-home.png') });
    console.log('PASS  full setup flow creates profile, scans games and leaves empty Home usable', JSON.stringify({ profile: p.name, avatar: p.avatar, bg: p.background, games: scan.games.length, empty }));
  } finally {
    await app.close();
  }

  // Second launch: onboarding is done, the regular "Who's playing?" screen is shown instead.
  const second = await launch(dataA);
  try {
    await second.page.waitForSelector('.who-screen');
    assert.equal(await second.page.locator('.setup-screen').count(), 0);
    assert.equal(await second.page.locator('.who-card').count(), 3, 'one real player card + "Add" and "Guest" tiles');
    assert.equal((await second.page.locator('.who-name').first().innerText()).trim(), 'Alex');
    console.log('PASS  second launch shows the profile picker, not setup');
  } finally {
    await second.app.close();
  }
}

async function skipFlow() {
  const { app, page } = await launch(dataB);
  try {
    await page.waitForSelector('.setup-screen');
    assert.match(await page.locator('.setup-title').innerText(), /Choose your language/);
    await page.click('[data-focus="setup-lang-ru"]');
    await page.waitForFunction(() => window.XB && XB.I18n && XB.I18n.lang === 'ru');
    await page.click('[data-focus="setup-lang-next"]');
    await page.waitForSelector('.setup-welcome');
    assert.match(await page.locator('.setup-title').innerText(), /Добро пожаловать/);
    await page.click('[data-focus="setup-skip"]');
    await page.waitForSelector('.setup-screen', { state: 'detached' });
    const cfg = await readConfig(dataB);
    assert.equal(cfg.onboarding.done, true);
    assert.equal(cfg.settings.interface.language, 'ru');
    assert.ok(cfg.profiles.length >= 1);
    const active = await page.evaluate(() => !document.getElementById('app').classList.contains('setup-active'));
    assert.equal(active, true);
    console.log('PASS  language choice is mandatory and saved; skip after choosing works', JSON.stringify({ profiles: cfg.profiles.length, language: cfg.settings.interface.language }));
  } finally {
    await app.close();
  }
}

(async () => {
  await fullSetupFlow();
  await skipFlow();
  console.log('PASS onboarding', dataA, dataB);
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
