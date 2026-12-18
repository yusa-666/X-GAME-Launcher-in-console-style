/* Compiles the tiny Win32 window minimizer helper (used while a game session is active). */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const cscCandidates = [
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
];
const csc = cscCandidates.find((p) => fs.existsSync(p));
if (!csc) {
  console.error('csc.exe (.NET Framework 4.x) not found');
  process.exit(1);
}
const outDir = path.join(ROOT, 'resources', 'bin');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'WindowMinimizer.exe');
const src = path.join(ROOT, 'native', 'WindowMinimizer.cs');
console.log('Compiling', src);
execFileSync(csc, ['/nologo', '/optimize+', '/target:winexe', `/out:${out}`, src], { stdio: 'inherit' });
const probe = execFileSync(out, ['minimize', '--names', '__xbox_launcher_self_test_nonexistent__.exe'], { encoding: 'utf8' });
const parsed = JSON.parse(String(probe).trim());
if (!parsed || parsed.ok !== true || parsed.minimized !== 0) {
  console.error('WindowMinimizer self-test failed:', probe);
  process.exit(1);
}
console.log('WindowMinimizer self-test OK');
const stat = fs.statSync(out);
console.log(`Built ${out} (${Math.round(stat.size / 1024)} KB)`);
