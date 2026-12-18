// Run with --online to also open the two official players in an isolated WebView2 profile.
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const readline = require('node:readline');
const { execFileSync } = require('node:child_process');
// The launcher game probe intentionally ignores owned windows, including the music pane.
function playerVisible() {
  const script = `$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Pane {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  public static bool Visible() { return IsWindowVisible(FindWindow(null, "X-GAME Music")); }
}
'@
[Pane]::Visible()`;
  return execFileSync('powershell.exe', ['-NoProfile','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')], { windowsHide:true, encoding:'utf8' }).trim() === 'True';
}
const root = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(root, '.cache', 'qr-music-'));
const pipe = `\\\\.\\pipe\\qr-test-${process.pid}`;

(async () => {
  const server = net.createServer();
  let app, socket;
  try {
    await new Promise(resolve => server.listen(pipe, resolve));
    const connected = new Promise(resolve => server.once('connection', resolve));
    app = await _electron.launch({ executablePath:require('electron'), args:[root, '--quick-resume', `--qr-data=${dir}`, `--qr-pipe=${pipe}`] });
    socket = await connected;
    const send = msg => socket.write(JSON.stringify(msg) + '\n');
    readline.createInterface({ input:socket }).on('line', line => {
      const msg = JSON.parse(line);
      if (msg.t === 'req') send({ t:'res', id:msg.id, result:{ ok:true, volume:50 } });
    });
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const open = language => send({t:'open',context:{language,profile:{id:'test', name:'Test'}, running:{gameId:'g',title:'Test Game',runningSince:Date.now()}}});
    const button = key => {for (const b of [{}, {[key]:true}, {}]) send({t:'input',msg:{b}});};
    open('en');
    await page.waitForSelector('.qr-open .qr-cover.is-focused');
    button('r1');
    await page.waitForSelector('[data-key=shot].is-focused');
    button('r1');
    await page.waitForSelector('[data-key=spotify].is-focused');
    assert.equal(await page.textContent('#qr-heading'), 'Music');
    button('down');
    await page.waitForSelector('[data-key=soundcloud].is-focused');
    if (process.argv.includes('--online')) {
      for (const id of ['soundcloud', 'spotify']) {
        if (id === 'spotify') button('up');
        await page.waitForSelector(`[data-key=${id}].is-focused`);
        button('cross');
        await page.waitForSelector('.with-player .qr-transport');
        await page.waitForFunction(() => document.querySelector('.qr-now strong').innerText !== 'Loading player…');
        assert.equal(await page.textContent('.qr-now strong'), id === 'spotify' ? 'Spotify' : 'SoundCloud');
        assert.ok(playerVisible(), 'Visible player pane');
        // The pad drives the page: pressing a direction must not move the guide focus.
        const focusedBefore = await page.evaluate(() => document.querySelector('.qr-focus.is-focused')?.dataset.key || '');
        button('down');
        await page.waitForTimeout(300);
        assert.equal(await page.evaluate(() => document.querySelector('.qr-focus.is-focused')?.dataset.key || ''), focusedBefore, 'pad input is consumed by the player');
        // Move the virtual cursor right, then click: both must reach the pane.
        const paneLogPath = () => path.join(dir, 'music', fs.readdirSync(path.join(dir, 'music'))[0], id, 'pane.log');
        const readLog = () => { try { return fs.readFileSync(paneLogPath(), 'utf8'); } catch { return ''; } };
        const waitLog = async (re, timeout = 20000) => {
          const deadline = Date.now() + timeout;
          while (Date.now() < deadline) {
            if (re.test(readLog())) return true;
            await page.waitForTimeout(250);
          }
          return false;
        };
        assert.ok(await waitLog(/cursor start/), 'virtual cursor initialised');
        send({ t: 'input', msg: { b: {}, lx: 1, ly: 0 } });
        await page.waitForTimeout(600);
        send({ t: 'input', msg: { b: {}, lx: 0, ly: 0 } });
        button('cross');
        assert.ok(await waitLog(/click/), 'click reached the pane');
        const paneLog = readLog();
        const start = paneLog.match(/cursor start ([\d.]+),([\d.]+)/);
        const clicks = [...paneLog.matchAll(/click (\d+),(\d+)/g)];
        assert.ok(Number(clicks[clicks.length - 1][1]) > Number(start[1]), 'cursor moved right before the click');
        // □ opens the gamepad keyboard; a typed key is forwarded to the page as a character.
        button('square');
        await page.waitForSelector('[data-key=k-enter]');
        button('cross');
        await page.waitForTimeout(300);
        button('circle');
        await page.waitForTimeout(300);
        assert.ok(await waitLog(/char \d+/), 'typed character reached the pane');
        // ○ leaves pad mode, the next ○ hides the pane.
        button('circle');
        await page.waitForFunction(() => !document.querySelector('[data-key=pad-cursor] .qr-live'));
        button('circle');
        await page.waitForSelector('body:not(.with-player)[data-tab=music]');
        assert.ok(!playerVisible(), 'Hidden player pane');
        console.log('Loaded', id);
      }
    }
    send({ t:'close' });
    await page.waitForSelector('body:not(.qr-open):not(.qr-closing)');
    open('ru');
    button('l1');
    await page.waitForSelector('body[data-tab=music]');
    assert.equal(await page.textContent('#qr-heading'), 'Музыка');
    assert.deepEqual(errors, []);
    console.log('PASS: guide navigation, focus, reopen, language');
  } finally {
    socket?.end('{"t":"quit"}\n');
    server.close();
    if (app) await app.close().catch(() => {});
    fs.rmSync(dir, { recursive:true, force:true, maxRetries:10, retryDelay:200 });
  }
})().catch(err => { console.error(err);process.exitCode = 1; });
