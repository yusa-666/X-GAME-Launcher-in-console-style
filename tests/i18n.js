/*
 * Localization and input-aware hints E2E check (source tree).
 * Uses its own temporary data directory, windowed mode, no cleanup and simulated system tweaks.
 */
const { _electron: electron } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const exe = require('electron');
const dataDir = path.join(root, '.cache', 'i18n-' + Date.now());
const mainI18n = require(path.join(root, 'src', 'main', 'i18n.js'));
const dict = require(path.join(root, 'src', 'renderer', 'js', 'i18n-en.js'));

function placeholders(s) {
  return (String(s).match(/\{\d+\}/g) || []).sort().join(',');
}

function checkDictionary() {
  const keys = Object.keys(dict);
  assert.ok(keys.length > 1000, 'dictionary has all collected strings: ' + keys.length);
  for (const k of keys) {
    const v = dict[k];
    assert.equal(typeof v, 'string', 'string translation for: ' + k);
    if (v === k && /^[А-Яа-яЁё]$/.test(k)) continue; // Russian on-screen keyboard key labels stay Cyrillic
    assert.ok(!/[А-Яа-яЁё]/.test(v), 'no Cyrillic left in: ' + v.slice(0, 80));
    assert.equal(placeholders(v), placeholders(k), 'placeholders match for: ' + k.slice(0, 80));
  }
  console.log('PASS  English dictionary covers ' + keys.length + ' strings with matching placeholders');

  mainI18n.setLang('en');
  assert.equal(mainI18n.T('Настройки'), 'Settings');
  assert.equal(mainI18n.T`Всего игр: ${3} · установлено: ${2}`, 'Total games: 3 · installed: 2');
  mainI18n.setLang('ru');
  assert.equal(mainI18n.T('Настройки'), 'Настройки');
  console.log('PASS  main-process localization switches between Russian and English');
}

async function run() {
  const env = {
    ...process.env,
    XBOX_LAUNCHER_WINDOWED: '1',
    XBOX_NO_CLEANUP: '1',
    XBOX_SYSTEM_TWEAKS_OFF: '1',
    XBOX_SKIP_ONBOARDING: '1',
    XBOX_FAST_BOOT: '1',
    XBOX_SKIP_PROFILE_PICKER: '1',
    XBOX_LAUNCHER_DATA: dataDir,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: exe, args: [root], cwd: root, env, timeout: 90000 });
  try {
    const page = await app.firstWindow({ timeout: 40000 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.setDefaultTimeout(15000);
    await page.waitForSelector('.nv-tabs .nv-tab');
    await page.waitForTimeout(400);

    const start = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.id = 'glyph-probe';
      probe.innerHTML = XB.glyph('cross');
      document.body.appendChild(probe);
      const hint = XB.Views.hintsHTML();
      return {
        lang: XB.I18n.lang,
        htmlLang: document.documentElement.lang,
        tabs: document.querySelector('.nv-tabs').innerText,
        hintHasDual: /glyph-dual/.test(hint) && /g-key/.test(hint) && /g-pad/.test(hint),
        padVisible: getComputedStyle(probe.querySelector('.g-pad-ps')).display,
        padIsSvg: Boolean(probe.querySelector('.g-pad-ps svg')),
        padHasNoLetter: !probe.querySelector('.g-pad-ps text'),
        xboxPadHidden: getComputedStyle(probe.querySelector('.g-pad-xbox')).display,
        keyHidden: getComputedStyle(probe.querySelector('.g-key')).display,
        keyboardClass: document.body.classList.contains('input-keyboard'),
        padClass: document.body.classList.contains('pad-playstation') ? 'playstation' : document.body.classList.contains('pad-xbox') ? 'xbox' : '',
        detectXbox: XB.Input.classifyPad({ id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e Product: 028e)' }),
        detectDs4: XB.Input.classifyPad({ id: 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)' }),
        detectDs5: XB.Input.classifyPad({ id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)' }),
      };
    });
    assert.equal(start.lang, 'en');
    assert.equal(start.htmlLang, 'en');
    assert.match(start.tabs, /Home/);
    assert.equal(start.hintHasDual, true);
    assert.notEqual(start.padVisible, 'none');
    assert.equal(start.padIsSvg, true);
    assert.equal(start.padHasNoLetter, true);
    assert.equal(start.xboxPadHidden, 'none');
    assert.equal(start.keyHidden, 'none');
    assert.equal(start.keyboardClass, false);
    assert.equal(start.padClass, 'playstation');
    assert.equal(start.detectXbox, 'xbox');
    assert.equal(start.detectDs4, 'playstation');
    assert.equal(start.detectDs5, 'playstation');
    console.log('PASS  fresh start opens in English with PlayStation glyphs and detects Xbox / DualShock / DualSense pads');

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    const afterKey = await page.evaluate(() => {
      const probe = document.getElementById('glyph-probe');
      return {
        keyboardClass: document.body.classList.contains('input-keyboard'),
        pad: getComputedStyle(probe.querySelector('.g-pad-ps')).display,
        xboxPad: getComputedStyle(probe.querySelector('.g-pad-xbox')).display,
        key: getComputedStyle(probe.querySelector('.g-key')).display,
        hintKey: (probe.querySelector('.g-key') || {}).textContent || '',
      };
    });
    assert.equal(afterKey.keyboardClass, true);
    assert.equal(afterKey.pad, 'none');
    assert.equal(afterKey.xboxPad, 'none');
    assert.notEqual(afterKey.key, 'none');
    assert.ok(afterKey.hintKey.length > 0);
    console.log('PASS  keyboard input switches hints and glyphs to keyboard keys (' + afterKey.hintKey + ')');

    const afterPsPad = await page.evaluate(() => {
      XB.Input.setMode('gamepad', 'playstation');
      const probe = document.getElementById('glyph-probe');
      return {
        keyboardClass: document.body.classList.contains('input-keyboard'),
        padClass: document.body.classList.contains('pad-playstation') ? 'playstation' : document.body.classList.contains('pad-xbox') ? 'xbox' : '',
        psPad: getComputedStyle(probe.querySelector('.g-pad-ps')).display,
        xboxPad: getComputedStyle(probe.querySelector('.g-pad-xbox')).display,
        key: getComputedStyle(probe.querySelector('.g-key')).display,
      };
    });
    assert.equal(afterPsPad.keyboardClass, false);
    assert.equal(afterPsPad.padClass, 'playstation');
    assert.notEqual(afterPsPad.psPad, 'none');
    assert.equal(afterPsPad.xboxPad, 'none');
    assert.equal(afterPsPad.key, 'none');
    console.log('PASS  PlayStation gamepad input shows PlayStation buttons');

    const afterXboxPad = await page.evaluate(() => {
      XB.Input.setPadType('xbox');
      const probe = document.getElementById('glyph-probe');
      return {
        padClass: document.body.classList.contains('pad-xbox') ? 'xbox' : document.body.classList.contains('pad-playstation') ? 'playstation' : '',
        psPad: getComputedStyle(probe.querySelector('.g-pad-ps')).display,
        xboxPad: getComputedStyle(probe.querySelector('.g-pad-xbox')).display,
        xboxLetter: (probe.querySelector('.g-pad-xbox text') || {}).textContent || '',
        key: getComputedStyle(probe.querySelector('.g-key')).display,
      };
    });
    assert.equal(afterXboxPad.padClass, 'xbox');
    assert.equal(afterXboxPad.psPad, 'none');
    assert.notEqual(afterXboxPad.xboxPad, 'none');
    assert.equal(afterXboxPad.xboxLetter, 'A');
    assert.equal(afterXboxPad.key, 'none');
    console.log('PASS  Xbox gamepad input shows Xbox buttons (A/B/X/Y)');

    await page.evaluate(() => XB.Input.setPadType('playstation'));

    // DS4Windows-style setup: the raw DualShock bridge is connected while Windows exposes an Xbox 360 pad.
    const ds4windows = await page.evaluate(() => {
      const orig = navigator.getGamepads;
      const buttons = Array.from({ length: 18 }, () => ({ pressed: false, value: 0 }));
      navigator.getGamepads = () => [{ id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e Product: 028e)', connected: true, buttons, axes: [0, 0, 0, 0] }];
      const Input = XB.Input;
      Input.bridgeAvailable = true;
      Input.bridgeReady = true;
      Input.bridgeConnected = true;
      Input.pollGamepads();
      const afterPoll = { padType: Input.padType, suspended: Input.bridgeSuspended, xboxClass: document.body.classList.contains('pad-xbox') };
      Input.onBridgeEvent({ t: 'state', transport: 'usb', b: { cross: true }, lx: 0, ly: 0, l2: 0, r2: 0 });
      const afterBridge = { padType: Input.padType, xboxClass: document.body.classList.contains('pad-xbox') };
      navigator.getGamepads = orig;
      Input.bridgeConnected = false;
      Input.bridgeSuspended = false;
      Input.clearFallback();
      Input.setMode('gamepad', 'playstation');
      return { afterPoll, afterBridge };
    });
    assert.equal(ds4windows.afterPoll.padType, 'xbox');
    assert.equal(ds4windows.afterPoll.suspended, true);
    assert.equal(ds4windows.afterPoll.xboxClass, true);
    assert.equal(ds4windows.afterBridge.padType, 'xbox');
    assert.equal(ds4windows.afterBridge.xboxClass, true);
    console.log('PASS  external Xbox pad (DS4Windows) overrides the raw DualShock bridge and shows Xbox buttons');

    await page.evaluate(() => { XB.Actions.goTab('settings'); XB.Actions.settingsCat('interface'); });
    await page.waitForSelector('[data-focus="set-if-lang-ru"]');
    await page.click('[data-focus="set-if-lang-ru"]');
    await page.waitForFunction(() => window.XB && XB.I18n && XB.I18n.lang === 'ru' && document.documentElement.lang === 'ru', null, { timeout: 20000 });
    await page.waitForSelector('.nv-tabs .nv-tab');
    await page.waitForTimeout(400);
    await page.waitForTimeout(300);
    const ru = await page.evaluate(() => ({
      lang: XB.I18n.lang,
      stored: localStorage.getItem('xpc.lang'),
      cfgLang: XB.App.S.config.settings.interface.language,
      tabs: document.querySelector('.nv-tabs').innerText,
    }));
    assert.equal(ru.lang, 'ru');
    assert.equal(ru.stored, 'ru');
    assert.equal(ru.cfgLang, 'ru');
    assert.match(ru.tabs, /Главная/);
    console.log('PASS  switching language in Settings reloads the launcher in Russian');

    await page.evaluate(() => { XB.Actions.goTab('settings'); XB.Actions.settingsCat('interface'); });
    await page.waitForSelector('[data-focus="set-if-lang-en"]');
    await page.click('[data-focus="set-if-lang-en"]');
    await page.waitForFunction(() => window.XB && XB.I18n && XB.I18n.lang === 'en' && document.documentElement.lang === 'en', null, { timeout: 20000 });
    await page.waitForSelector('.nv-tabs .nv-tab');
    await page.waitForTimeout(400);
    await page.waitForTimeout(300);
    const en = await page.evaluate(() => ({
      lang: XB.I18n.lang,
      stored: localStorage.getItem('xpc.lang'),
      cfgLang: XB.App.S.config.settings.interface.language,
      tabs: document.querySelector('.nv-tabs').innerText,
      body: document.body.innerText,
      title: document.title,
    }));
    assert.equal(en.lang, 'en');
    assert.equal(en.stored, 'en');
    assert.equal(en.cfgLang, 'en');
    assert.match(en.tabs, /Home/);
    assert.match(en.tabs, /Library/);
    assert.match(en.tabs, /Settings/);
    assert.ok(!/[А-Яа-яЁё]/.test(en.body), 'no Russian text on screen: ' + (en.body.match(/[^\n]*[А-Яа-яЁё][^\n]*/) || [''])[0]);
    console.log('PASS  switching back to English restores the English interface');

    assert.deepEqual(errors, [], 'no renderer errors');
    console.log('PASS  no renderer errors');
  } finally {
    await app.close();
  }
}

(async () => {
  checkDictionary();
  await run();
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
