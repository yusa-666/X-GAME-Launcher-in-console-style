const { _electron } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const data = path.join(root, '.cache', 'profiles-' + Date.now());
// The packaged launcher requires administrator rights (UAC prompt), so default to the unpackaged
// Electron runtime; set XBOX_TEST_PACKAGED=1 to test the packaged build from an elevated shell.
const usePackaged = process.env.XBOX_TEST_PACKAGED === '1';
const executablePath = usePackaged
  ? path.join(root, 'dist', 'X-GAME-win32-x64', 'X-GAME.exe')
  : require('electron');
const useArgs = usePackaged ? [] : [root];
const useCwd = usePackaged ? path.dirname(executablePath) : root;
async function run() {
  const env = { ...process.env, XBOX_LAUNCHER_WINDOWED:'1', XBOX_NO_CLEANUP:'1', XBOX_SYSTEM_TWEAKS_OFF:'1', XBOX_SKIP_ONBOARDING:'1', XBOX_FAST_BOOT:'1', XBOX_LAUNCHER_DATA:data };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({executablePath, args: useArgs, env, cwd: useCwd});
  try {
    const page = await app.firstWindow();
    page.on('pageerror', console.error);
    page.setDefaultTimeout(12000);
    await page.waitForSelector('.who-card.focused');
    await page.evaluate(async () => {
      for (const id of ['astro','robot']) {
        const result = await xbox.profile.create(id === 'astro' ? 'Саша' : 'Макс');
        await xbox.profile.update(result.profileId,{avatar:id});
      }
    });
    await page.waitForSelector('.who-card:nth-child(5)');
    await page.keyboard.press('ArrowRight');
    await page.waitForSelector('.who-card:nth-child(2).focused');
    await page.waitForTimeout(400);
    await page.screenshot({path:path.join(data,'who.png')});
    assert.equal(await page.locator('.who-card.focused').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    await page.evaluate(()=>XB.Who.customize());
    await page.waitForSelector('.avatar-opt');
    assert.equal(await page.locator('.avatar-opt').count(),16);
    await page.evaluate(()=>Promise.all(XB.App.BACKGROUNDS.map(b=>{const img=new Image();img.src=XB.App.backgroundUrl({background:b.id});return img.decode();})));
    await page.click('[data-focus="pe-avatar-cat"]');
    await page.click('[data-focus="pe-bg-orbit"]');
    await page.screenshot({path:path.join(data,'editor.png')});
    await page.click('[data-focus="pe-save"]');
    await page.waitForSelector('.avatar-opt',{state:'detached'});
    await page.click('.who-card:nth-child(2)');
    await page.waitForSelector('.who-screen',{state:'detached'});
    await page.waitForFunction(()=>XB.App.activeProfile().avatar==='cat' && document.querySelector('#bg-theme').style.backgroundImage.includes('orbit.svg'));
    const cfg=JSON.parse(fs.readFileSync(path.join(data,'config.json'),'utf8'));
    assert.equal(cfg.profiles.find(p=>p.id===cfg.activeProfileId).background,'orbit');
    console.log('PASS',data);
  } finally {await app.close();}
}
run().catch(e=>{console.error(e,data);process.exitCode=1;});
