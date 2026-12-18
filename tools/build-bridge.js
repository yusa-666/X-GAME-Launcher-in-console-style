/* Compiles the tiny C# DualShock 4 raw-HID bridge using the .NET Framework compiler bundled with Windows. */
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
const out = path.join(outDir, 'Ds4Bridge.exe');
const src = path.join(ROOT, 'native', 'Ds4Bridge.cs');
// ViGEmClient.dll (MIT, Nefarius) drives the virtual XInput pad; it must sit next to Ds4Bridge.exe.
const vigemDll = path.join(ROOT, 'native', 'vendor', 'ViGEmClient.dll');
if (fs.existsSync(vigemDll)) {
  fs.copyFileSync(vigemDll, path.join(outDir, 'ViGEmClient.dll'));
  console.log('Copied ViGEmClient.dll');
} else {
  console.warn('native/vendor/ViGEmClient.dll not found: the virtual pad will be unavailable');
}
console.log('Compiling', src);
execFileSync(csc, ['/nologo', '/optimize+', '/target:winexe', `/out:${out}`, src], { stdio: 'inherit' });
const selfTestArgs = process.argv.includes('--no-test') ? null : { args: ['--self-test'] };
if (selfTestArgs) {
  const result = execFileSync(out, ['--self-test'], { encoding: 'utf8' });
  if (!result.includes('SELFTEST_OK')) {
    console.error('Ds4Bridge self-test failed:', result);
    process.exit(1);
  }
  console.log('Ds4Bridge self-test OK');
}
const stat = fs.statSync(out);
console.log(`Built ${out} (${Math.round(stat.size / 1024)} KB)`);
