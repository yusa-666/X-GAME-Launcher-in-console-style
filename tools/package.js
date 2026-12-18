/*
 * Packages X-GAME into a standalone Windows x64 folder with @electron/packager
 * and zips it for distribution.
 *
 *   node tools/package.js            full build (packager + zip)
 *   node tools/package.js --no-zip   skip the zip archive
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { packager } = require('@electron/packager');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
const OUT = process.env.XPC_PACKAGE_OUT ? path.resolve(process.env.XPC_PACKAGE_OUT) : path.join(root, 'dist');
const APP_NAME = 'X-GAME';
const wantZip = !process.argv.includes('--no-zip');

function ensureFile(rel, hint) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) {
    console.error(`[package] Missing ${rel}${hint ? ` — ${hint}` : ''}`);
    process.exit(1);
  }
  return p;
}

function formatMb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

(async () => {
  ensureFile('resources/bin/Ds4Bridge.exe', 'run: npm run build:bridge');
  ensureFile('resources/bin/ViGEmClient.dll', 'put ViGEmClient.dll into native/vendor and run: npm run build:bridge');
  ensureFile('resources/bin/WindowMinimizer.exe', 'run: npm run build:winhelper');
  for (const file of ['XpcMusic.exe', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll']) {
    ensureFile(`resources/bin/music/${file}`, 'run: powershell -File tools/build-music.ps1');
  }
  // Third-party license texts shipped next to the binaries they cover.
  ensureFile('resources/bin/ViGEmClient.LICENSE.txt');
  ensureFile('resources/bin/music/LICENSE.txt', 'run: powershell -File tools/build-music.ps1');
  ensureFile('resources/bin/music/NOTICE.txt', 'run: powershell -File tools/build-music.ps1');
  ensureFile('resources/icon.png', 'run: npm run brand');
  ensureFile('resources/tray.png', 'run: npm run brand');
  const icon = ensureFile('assets/icon.ico', 'run: npm run brand');

  console.log(`[package] Electron ${electronVersion}, app ${pkg.version}`);
  const t0 = Date.now();
  const appPaths = await packager({
    dir: root,
    out: OUT,
    overwrite: true,
    platform: 'win32',
    arch: 'x64',
    name: APP_NAME,
    executableName: APP_NAME,
    appVersion: pkg.version,
    buildVersion: pkg.version,
    appCopyright: `© ${new Date().getFullYear()} X-GAME (unofficial project)`,
    description: pkg.description,
    icon,
    // The launcher always runs elevated (games / anti-cheat bootstrappers expect an admin token).
    win32metadata: {
      'requested-execution-level': 'requireAdministrator'
    },
    prune: true,
    asar: false,
    quiet: false,
    // Keep the packaged app minimal: only src/ + assets/ + package.json are needed.
    ignore: [
      /^\/\.tools($|\/)/,
      /^\/\.cache($|\/)/,
      /^\/dist($|\/)/,
      /^\/tools($|\/)/,
      /^\/native($|\/)/,
      /^\/tests($|\/)/,
      /^\/resources($|\/)/,
      /^\/docs($|\/)/,
      /^\/node_modules($|\/)/,
      /^\/package-lock\.json$/,
      /^\/README\.md$/,
      /^\/Captures($|\/)/,
    ],
    // extraResource copies each entry into <app>/resources/
    extraResource: [
      path.join(root, 'resources', 'bin'),
      path.join(root, 'resources', 'icon.png'),
      path.join(root, 'resources', 'tray.png'),
    ],
  });

  const outDir = appPaths[0];
  const exe = path.join(outDir, `${APP_NAME}.exe`);
  if (!fs.existsSync(exe)) {
    console.error('[package] Build finished but executable was not found:', exe);
    process.exit(1);
  }
  // Verify the extra resources landed where the main process expects them.
  const expected = [
    path.join(outDir, 'resources', 'bin', 'Ds4Bridge.exe'),
    path.join(outDir, 'resources', 'bin', 'ViGEmClient.dll'),
    path.join(outDir, 'resources', 'bin', 'WindowMinimizer.exe'),
    path.join(outDir, 'resources', 'bin', 'ViGEmClient.LICENSE.txt'),
    path.join(outDir, 'resources', 'bin', 'music', 'XpcMusic.exe'),
    path.join(outDir, 'resources', 'bin', 'music', 'LICENSE.txt'),
    path.join(outDir, 'resources', 'bin', 'music', 'NOTICE.txt'),
    path.join(outDir, 'resources', 'icon.png'),
    path.join(outDir, 'resources', 'tray.png'),
    path.join(outDir, 'resources', 'app', 'src', 'main', 'main.js'),
    path.join(outDir, 'resources', 'app', 'src', 'main', 'entry.js'),
    path.join(outDir, 'resources', 'app', 'src', 'main', 'quick-resume-main.js'),
    path.join(outDir, 'resources', 'app', 'src', 'main', 'quick-resume-preload.js'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'index.html'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'quick-resume.html'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'js', 'quick-resume.js'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'styles', 'quick-resume.css'),
    path.join(outDir, 'resources', 'app', 'src', 'main', 'capture-engine.js'),
    path.join(outDir, 'resources', 'app', 'src', 'main', 'recorder-preload.js'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'recorder.html'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'js', 'recorder.js'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'js', 'media.js'),
    path.join(outDir, 'resources', 'app', 'src', 'main', 'display-service.js'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'js', 'display.js'),
    path.join(outDir, 'resources', 'app', 'src', 'renderer', 'styles', 'media.css'),
    path.join(outDir, 'resources', 'app', 'assets', 'backgrounds', 'emerald.svg'),
  ];
  for (const p of expected) {
    if (!fs.existsSync(p)) {
      console.error('[package] Missing file in packaged output:', p);
      process.exit(1);
    }
  }
  if (fs.existsSync(path.join(outDir, 'resources', 'app', 'src', 'shared', 'catalog.json'))) {
    console.error('[package] Fake catalog file must not be packaged (src/shared/catalog.json).');
    process.exit(1);
  }
  if (fs.existsSync(path.join(outDir, 'resources', 'app', 'node_modules'))) {
    console.warn('[package] Warning: node_modules was copied into resources/app (bloat).');
  }
  console.log(`[package] Built ${outDir} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  if (wantZip) {
    const zip = path.join(OUT, `${APP_NAME}-win32-x64.zip`);
    if (fs.existsSync(zip)) fs.rmSync(zip, { force: true });
    console.log('[package] Creating zip archive…');
    const t1 = Date.now();
    const ps = spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      `Compress-Archive -LiteralPath ${JSON.stringify(outDir)} -DestinationPath ${JSON.stringify(zip)} -CompressionLevel Optimal -Force`,
    ], { stdio: 'inherit', windowsHide: true });
    if (ps.status !== 0 || !fs.existsSync(zip)) {
      console.error('[package] Zip creation failed (the unpacked folder is still ready to use).');
      process.exit(1);
    }
    console.log(`[package] Zip: ${zip} (${formatMb(fs.statSync(zip).size)}) in ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  }
  console.log('[package] Done. Executable:', exe);
})().catch((err) => {
  console.error('[package] Failed:', err);
  process.exit(1);
});
