/*
 * External game adoption check (plain Node, no Electron).
 *
 * A game started outside the launcher (desktop shortcut, Steam, Epic) must be picked up by the
 * SessionManager's process watcher: it becomes a normal running session, so the Home screen shows
 * it as running, Quick Resume starts and PS -> Home works. This test runs a dummy long-lived exe
 * inside a fake game folder and verifies:
 *   1. an unrelated process is not adopted;
 *   2. a process inside the game's install folder is adopted (path tracking, like UFC 6);
 *   3. no second session is adopted while one is active;
 *   4. the session ends by itself when the process exits.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const { SessionManager } = require(path.join(root, 'src', 'main', 'game-service.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs = 30000, interval = 250) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch { /* keep polling */ }
    await sleep(interval);
  }
  return null;
}

function makeConfig(gamePath) {
  return {
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', stats: {}, recent: [], hiddenGames: [] }],
    localGames: [{ id: 'local-fake', title: 'Fake Game', path: gamePath }],
    gameOverrides: {},
    settings: {
      ds4: { launchForAllGames: false, launchForFortnite: false },
      gameMode: {
        minimizeOnGameLaunch: false,
        cleanupBeforeLaunch: false,
        cleanupOnStart: false,
        aggressiveness: 'off',
        closeLaunchersBeforeLaunch: false,
        restrictLaunchersInGame: false,
        suspendHelpers: false,
        closeEpicAfterExit: false,
        closeSteamAfterExit: false
      }
    }
  };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xpc-external-'));
  const gameDir = path.join(tmp, 'Fake Game');
  fs.mkdirSync(gameDir, { recursive: true });
  const ping = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ping.exe');
  assert.ok(fs.existsSync(ping), 'ping.exe available');
  const fakeExe = path.join(gameDir, 'fakegame.exe');
  fs.copyFileSync(ping, fakeExe);

  const config = makeConfig(fakeExe);
  const store = { dataDir: tmp, get: () => config };
  const sessions = new SessionManager({
    store,
    bridge: null,
    getWindow: () => null,
    shouldHideForGame: () => false
  });

  const spawned = [];
  const startPing = (exe, args) => {
    const child = spawn(exe, args, { stdio: 'ignore', windowsHide: true });
    spawned.push(child);
    return child;
  };

  try {
    // 1) Unrelated process -> no adoption.
    const outsider = startPing(ping, ['-n', '120', '127.0.0.1']);
    await sleep(600);
    const none = await sessions.scanExternalGame();
    assert.equal(none, null, 'unrelated process must not be adopted');
    assert.equal(sessions.active, null);

    // 2) Process inside the game folder -> adopted as a running session (path tracking).
    const game = startPing(fakeExe, ['-n', '120', '127.0.0.1']);
    const adopted = await waitFor(() => sessions.scanExternalGame(), 15000, 500);
    assert.ok(adopted, 'game process must be adopted');
    assert.equal(adopted.gameId, 'local-fake');
    assert.equal(adopted.external, true);
    assert.equal(adopted.phase, 'running');
    assert.ok(adopted.usePathTracking, 'path tracking when no exe name is configured');
    assert.ok(adopted.gamePids.includes(game.pid), 'adopted session tracks the running pid');
    const state = sessions.getPublicState();
    assert.equal(state.phase, 'running');
    assert.equal(state.gameId, 'local-fake');
    assert.ok(state.runningSince, 'runningSince set for Quick Resume');

    // 3) No double adoption while the session is active.
    assert.equal(await sessions.scanExternalGame(), null, 'no second adoption while active');

    // 3b) The session must survive while the game process keeps running: the monitor re-checks the
    // process every second (a broken path/name lookup ends it within a tick).
    await sleep(4000);
    assert.ok(sessions.active, 'session stays active while the game runs');
    assert.equal(sessions.active.gameId, 'local-fake');

    // 4) Session ends by itself when the game process exits.
    game.kill();
    const ended = await waitFor(() => sessions.active === null, 15000, 250);
    assert.ok(ended, 'session must finish after the game exits');
    const summary = sessions.lastSummary;
    assert.ok(summary && summary.gameId === 'local-fake', 'summary recorded');
    assert.equal(summary.reason, 'exited');
    assert.ok(summary.durationMs >= 0);

    outsider.kill();
    console.log('external-adopt: OK (not adopted unrelated, adopted game, single session, ended on exit)');
    process.exit(0);
  } catch (err) {
    console.error('external-adopt: FAILED', err && err.stack || err);
    process.exit(1);
  } finally {
    for (const c of spawned) { try { c.kill(); } catch {/* ignore */} }
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {/* ignore */}
  }
})();
