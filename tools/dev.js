/* Starts Electron in a resizable window without initial process cleanup (safe for development). */
const { spawn } = require('child_process');
const path = require('path');

const electron = require('electron');
const root = path.resolve(__dirname, '..');
const child = spawn(electron, ['.', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    XBOX_LAUNCHER_WINDOWED: '1',
    XBOX_NO_CLEANUP: process.env.XBOX_NO_CLEANUP || '1',
    XBOX_DEVTOOLS: process.env.XBOX_DEVTOOLS || '',
  },
});
child.on('exit', (code) => process.exit(code == null ? 0 : code));
