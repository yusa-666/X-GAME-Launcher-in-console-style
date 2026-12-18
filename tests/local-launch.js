/*
 * Local game launch regression test: .bat/.cmd scripts and .lnk shortcuts must be launched through
 * their real target (spawning a .lnk directly fails with EFTYPE on Windows).
 *   node tests/local-launch.js
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const { buildLocalLaunch, detectLocal, resolveShortcut } = require(path.join(root, 'src', 'main', 'game-service.js'));

const tmp = path.join(root, '.cache', 'local-launch-' + Date.now());
fs.mkdirSync(tmp, { recursive: true });

function waitForFile(file, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) {
      const text = fs.readFileSync(file, 'utf8');
      if (text.trim()) return text;
    }
    // Busy wait is fine for this short helper (single synchronous test process).
    spawnSync(process.execPath, ['-e', 'setTimeout(()=>{}, 50)']);
  }
  return '';
}

function writeScript(name, body) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, `@echo off\r\n${body}\r\n`, 'utf8');
  return file;
}

// 1) Direct .bat launch: cmd /d /s /c ""script" args" with real arguments.
(async () => {
  const bat = writeScript('direct.bat', '> "%~dp0direct-out.txt" echo %~1 %~2');
  const spec = buildLocalLaunch({ executable: bat, args: 'alpha "beta gamma"' });
  assert.match(spec.command, /cmd\.exe$/i);
  assert.equal(spec.options.windowsVerbatimArguments, true);
  assert.equal(spec.options.windowsHide, true);
  const child = spawnSync(spec.command, spec.args, { ...spec.options, detached: false, windowsVerbatimArguments: true });
  assert.equal(child.error, undefined, 'direct .bat spawn must not fail: ' + (child.error && child.error.message));
  const out = waitForFile(path.join(tmp, 'direct-out.txt'));
  assert.equal(out.trim(), 'alpha beta gamma');
  console.log('PASS  .bat local game launches through cmd.exe with arguments');

  // 2) Desktop-style .lnk shortcut to a .bat with its own arguments + launcher arguments.
  const lnkBat = writeScript('shortcut-target.bat', '> "%~dp0lnk-out.txt" echo %~1 %~2');
  const lnk = path.join(tmp, 'Game Shortcut.lnk');
  const ps = `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${JSON.stringify(lnk)});` +
    `$s.TargetPath=${JSON.stringify(lnkBat)};$s.Arguments='from-shortcut';$s.WorkingDirectory=${JSON.stringify(tmp)};$s.Save()`;
  const mk = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand',
    Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  assert.equal(mk.status, 0, 'failed to create test shortcut: ' + mk.stderr);

  const resolved = resolveShortcut(lnk);
  assert.ok(resolved && resolved.target.toLowerCase() === lnkBat.toLowerCase(), 'shortcut resolves to its target: ' + JSON.stringify(resolved));
  assert.equal(resolved.args, 'from-shortcut');

  // detectLocal resolves .lnk so game tracking uses the real install folder, not the Desktop.
  const detected = detectLocal({ localGames: [{ id: 'local-1', title: 'Shortcut Game', path: lnk, args: 'from-launcher' }] });
  assert.equal(detected[0].executable.toLowerCase(), lnkBat.toLowerCase());
  assert.equal(detected[0].location.toLowerCase(), tmp.toLowerCase());
  assert.equal(detected[0].args, 'from-shortcut from-launcher');

  const spec2 = buildLocalLaunch({ executable: lnk, args: 'from-launcher' });
  assert.match(spec2.command, /cmd\.exe$/i);
  const child2 = spawnSync(spec2.command, spec2.args, { ...spec2.options, detached: false, windowsVerbatimArguments: true });
  assert.equal(child2.error, undefined, '.lnk launch must not fail with EFTYPE: ' + (child2.error && child2.error.message));
  const out2 = waitForFile(path.join(tmp, 'lnk-out.txt'));
  assert.equal(out2.trim(), 'from-shortcut from-launcher');
  console.log('PASS  desktop .lnk shortcut resolves and launches its target with shortcut + launcher arguments');

  // 3) .exe stays a direct spawn (no shell) with the configured working directory.
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
  const spec3 = buildLocalLaunch({ executable: exe, args: '/d /c exit 0', cwd: tmp });
  assert.equal(spec3.command, exe);
  assert.equal(spec3.options.detached, true);
  assert.equal(spec3.options.cwd, tmp);
  console.log('PASS  .exe local games still launch directly with arguments');
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
