# X-GAME — a console-style shell for Windows 11

**Author:** yusa-666

<p><img src="assets/icon.png" width="104" alt="X-GAME emblem"></p>

A full-screen "console" launcher for Windows 11 with an original dark interface, tabs, player profiles,
background process cleanup and clean game launching. It is made for **any game** you can start on Windows:
installed Epic Games and Steam titles are discovered automatically, and you can add any `.exe`, `.lnk` or
`.bat` with your own cover. It is made for **any input** as well: Xbox/XInput pads, DualShock 4 (no DS4Windows
needed), DualSense and generic gamepads through the Windows Gamepad API, plus keyboard and mouse. The library
contains **only games that are actually installed** (discovered in Epic Games Launcher and Steam) and
**games you add manually** with your own covers — there is no built-in catalog of someone else's games.
Written with Electron 45 + Node.js (main process) and plain HTML/CSS/JS (interface), packaged into a
standalone `.exe` with no installation required. The launcher always requests administrator rights (the
standard Windows UAC prompt appears on launch) so games and anti-cheat bootstrappers start with the required
privileges.

On first launch, a **setup wizard** opens in English (the default language): first a **required language selection**
step (English or Russian, can't be skipped), then a welcome screen, player profile creation (name, tag, avatar,
accent color and background) and a scan for games already installed on the computer. If no games are found, you get
a clean desktop with the profile background, tabs and "Add game" / "Refresh library" buttons. The welcome step can
be skipped after the language is chosen; the language can also be changed later in *Settings → Interface*.

> **Important.** This is an **unofficial, independent project**. It is not affiliated with, endorsed by or
> sponsored by Microsoft, Sony Interactive Entertainment, Epic Games, Valve, Spotify, SoundCloud or any other
> rights holder. Windows, Xbox, PlayStation, DualShock, Game Bar and other product names are trademarks of their
> respective owners and are used only for identification and compatibility. The X-GAME name and its original
> silver-and-green emblem are this project's own branding. The launcher does not ship games,
> game artwork or covers, or third-party music service content; it launches software already installed on your
> computer and shows only what was found there or added by you. It does not bypass anti-cheat systems and does
> not install games.

## Screenshots

Real screenshots of the launcher: first-run setup, profiles, Home, Guide, Control Center, Settings and the
boot sequence.

<p align="center">
  <img src="docs/screenshots/setup.png" width="49%" alt="First-run setup: language selection">
  <img src="docs/screenshots/profiles.png" width="49%" alt="Profile picker">
  <img src="docs/screenshots/home.png" width="49%" alt="Home screen">
  <img src="docs/screenshots/guide.png" width="49%" alt="Guide menu">
  <img src="docs/screenshots/control-center.png" width="49%" alt="Control Center">
  <img src="docs/screenshots/settings.png" width="49%" alt="Settings">
  <img src="docs/screenshots/boot.png" width="49%" alt="X-GAME boot sequence">
</p>

---

## Table of Contents

1. [Screenshots](#screenshots)
2. [Features](#features)
3. [Quick Start](#quick-start)
4. [Controls](#controls)
5. [DualShock 4 and Built-in DS4](#dualshock-4-and-built-in-ds4)
6. [Library, Epic / Fortnite, Steam](#library-epic--fortnite-steam)
7. [Background Process Cleanup](#background-process-cleanup)
8. [Interface, Tabs and Profiles](#interface-tabs-and-profiles)
9. [Settings](#settings)
10. [Windows Shell Mode (Shell Replacement)](#windows-shell-mode-shell-replacement)
11. [Built-in Wi-Fi and Bluetooth Menus](#built-in-wi-fi-and-bluetooth-menus)
12. [Power, Desktop and Exit](#power-desktop-and-exit)
13. [Data, Logs and Environment Variables](#data-logs-and-environment-variables)
14. [Building from Source](#building-from-source)
15. [Project Structure](#project-structure)
16. [Third-Party Components and Licenses](#third-party-components-and-licenses)
17. [Limitations and Honest Disclaimers](#limitations-and-honest-disclaimers)

---

## Features

- **Full-screen mode** that scales to any resolution (the interface is designed for 16:9, 1920×1080 as the baseline),
  optionally "always on top", plus a regular windowed mode (`--windowed`).
- **Tabs:** Home (hero banner of the selected game + a row of pinned games and tiles, promo buttons "Add game" and
  "Refresh library"), Library (filters, cover grid, favorites), Search, Settings.
- **Last launched game and desktop shortcuts:** the first large Home tile shows the last launched game, and a game
  started from a desktop `.lnk` shortcut is detected and adopted into the running session with Quick Resume.
- **Boot splash and interface feedback:** an animated boot screen, synthesized sound effects (Web Audio API; no
  audio assets are bundled) and bottom-center toast notifications. While a game is in the foreground, launcher
  input and sounds are locked until you bring the launcher/Home back or the game exits.
- **Per-game Home music:** in the game's "Details" window you can attach background music (MP3, WAV, OGG, FLAC,
  M4A, AAC or Opus, up to 40 MB). The file is copied to the launcher data folder and plays on Home while that
  game is selected.
- **Quick Resume overlay:** a separate transparent overlay process with Home, Capture and Music tabs, gamepad
  navigation and no focus stealing. The Music tab opens Spotify or SoundCloud web players in a gamepad-friendly
  pane and works in shell mode as well.
- **Unified glass Guide and Profiles:** the Guide sidebar and Profiles modal/editor share one glass design that
  works with gamepad, keyboard and mouse in English and Russian.
- **Real-games-only library:** installed Epic Games titles are discovered automatically (from installation manifests)
  and Steam titles from Steam libraries and `appmanifest_*.acf` files (service runtimes/redistributables are
  filtered out); everything else you add manually. There is no built-in catalog of random games, no Game Pass or
  Store tabs.
- **Covers for any game:** every game has two independent covers. The portrait 2:3 cover (PNG/JPG/WebP up to 6 MB,
  cropped to 480×720 JPEG) appears on the tile in "My games", in the Library/Search grid and in "Details". The wide
  16:9 home-screen cover (up to 12 MB, cropped to 1600×900 JPEG) becomes the Home background when that game is
  selected, the "Details" header and the launch screen. Either cover can be added, changed or removed with the
  **Cover** («Обложка») button on Home, in "Details" or in *Settings → Interface* (a custom wide 16:9 profile
  background). For local games, the tile cover can also be picked right when adding the game. Without a cover, a neat
  tile with initials and an accent gradient is shown.
- **Guide menu** on the PS button: section navigation, control center, closing the running game, going to the
  desktop, sleep mode, restart, shutdown, exiting the launcher (in shell mode "Desktop" and "Exit launcher" are
  replaced by "Restore desktop" only).
- **Control Center** (Share / `C`): built-in Wi-Fi and Bluetooth menus, sound, gamepad, quick background switch,
  interface sounds, DS4 reconnect, manual background process cleanup, minimizing the launcher (hidden in shell mode).
- **Built-in Wi-Fi and Bluetooth menus** (Wi-Fi and Bluetooth buttons in the top bar, tiles in Control Center and
  buttons in *Settings → System*): lists of real networks and paired devices, connecting, disconnecting and toggling
  radios without Explorer or the Windows Settings app — the menus keep working even when the launcher replaces the
  desktop.
- **Player profiles:** on first launch the wizard creates your profile (name, tag, gamerscore, one of 16 avatars,
  one of 8 accent colors and one of 9 backgrounds). Additional profiles are created in the Profiles section; the
  last profile cannot be deleted. Pinned games, favorites, hidden games, per-game stats and the media folder are
  per player.
- **Play time tracking:** hours/minutes played, launch count and last launch date are tracked separately for each
  player. The time is shown on the game card, in "Details" and in Quick Resume. While a game is running, switching
  profiles is blocked.
- **DualShock 4 without DS4Windows:** a custom HID bridge `Ds4Bridge.exe` reads the gamepad directly over USB or
  Bluetooth, shows battery level and transport in the top bar, and supports the stick and D-pad with auto-repeat.
- **Built-in DS4 instead of DS4Windows:** for games that do not see a DualShock 4 directly (Fortnite and other
  XInput games), the launcher creates a virtual XInput gamepad on its own. Everything needed ships in the launcher
  folder (`resources\bin`). When such a game exits, the built-in DS4 turns off and the gamepad reconnects to the
  launcher without it. No third-party DS4Windows is needed. If you started it yourself, the launcher leaves it alone.
- **Input guard in all games:** while the launcher or Quick Resume is open over a game, the game receives a neutral
  gamepad, and Share and PS never reach the game.
- **Launching games:** Epic Games (URI `com.epicgames.launcher://…`), Fortnite (URI `fn:…`), Steam
  (`steam://rungameid/…`), local `.exe/.bat/.cmd/.lnk` with manual adding, cover and arguments. The launcher runs
  elevated (administrator) and starts local games with the same token. Desktop shortcuts (`.lnk`) are resolved to
  their real target, arguments and working folder, so spawning them never fails with `EFTYPE` and process tracking
  uses the game's actual install folder. When a game launches,
  the launcher window minimizes to the background and all extra windows (bootstrap launchers, pop-ups and other apps
  except the game itself and system services) are minimized so they do not cover the game; the launcher restores
  immediately when the game exits.
- **Launcher throttling during gameplay:** background Epic Games Launcher / Steam / GOG windows are minimized, their
  helper processes (`EpicWebHelper.exe`, `EpicCEFSubprocess.exe`, `steamwebhelper.exe`, …) are **suspended** and
  **always resumed** on exit, stop or error; temporarily started launchers are closed after the game.
- **No "Get an app" prompt for Game Bar:** while the launcher runs, it temporarily disables Game Bar
  interception and background Game DVR recording for the current user so that launching a game or pressing PS does
  not trigger the "Get an app to open this 'ms-gamingoverlay' link" notification. Original registry values are saved
  to a backup and restored on exit (toggle in *Settings → System*).
- **Background process cleanup** on startup, before launching a game and manually: safe mode (list of known extra
  apps), maximum (only with an explicit warning) or off. System services, network/Wi-Fi, Bluetooth, audio, VPN
  clients, drivers, DS4Windows and the launcher itself are protected.
- **On-screen keyboard** with Russian and English layouts for the gamepad (PC keyboard input works too).
- **Search** by title, description, source and file path across installed and manually added games; suggestions are
  built from your library. Empty or no-result queries show neutral hints, and below the results there is an external
  app store search button (opens the store search page in the browser).
- **Auto-start** at Windows sign-in and **shell mode** (replacing the desktop and `explorer.exe` with the launcher,
  applied immediately, with a backup and a "Restore desktop" button).
- **Mouse and keyboard control** as a fallback input, interface sound effects, notifications, session log.

---

## Quick Start

### Prebuilt release

**Current version:** 1.0.5-beta

1. Run `dist\X-GAME-win32-x64\X-GAME.exe` (or unzip `dist\X-GAME-win32-x64.zip` into any folder and
   run `X-GAME.exe`). No installation required.
2. On first launch the **setup wizard** opens in English:
   - **Language** — choose English or Russian (mandatory; the wizard cannot be continued without a choice and the
     choice is saved to the config). The rest of the wizard and the launcher immediately use the chosen language;
   - **Welcome** — "Start setup" or "Skip";
   - **Player** — name and tag (on-screen keyboard or PC keyboard), avatar, accent color and home background;
   - **Games** — the launcher scans the computer and shows the installed Epic Games and Steam games it found. If no
     games are found, the library stays empty and Home shows the profile background, tabs and buttons for adding a
     game.

   When finished, the wizard creates your profile (the seeded demo profiles are replaced), activates it and opens
   Home. Skipping after the language step keeps the seeded profiles — you can edit them in the profile editor. The
   interface language can be changed at any time in *Settings → Interface → Interface language*.
3. The launcher then performs **safe background app cleanup after ~2.5 seconds** (Chrome, Telegram, extra launchers
   and so on). If you do not want that, disable "Cleanup on startup" («Очистка при старте») in *Settings → Game*
   beforehand or start with the `XBOX_NO_CLEANUP=1` variable.
4. Control the launcher with a DualShock 4 (USB or Bluetooth) or with the keyboard and mouse.
5. Exit via *Guide (PS) → Exit launcher* or the system tray icon. On exit, temporary Game Bar guard changes are
   rolled back automatically.

To bring back a minimized launcher: `Ctrl+Alt+X`, click the tray icon or run `X-GAME.exe` again.

### From source

```powershell
# 1. Clone the repository and install dependencies (Node.js 24+ and an internet connection required)
git clone <repository-url>
cd x-game
npm install

# 2. Run (the project also ships a portable Node.js in .tools\node — you can use it)
.\.tools\node\npm.cmd run start:windowed

# Full-screen launch, like the packaged build (careful: startup cleanup will run!)
.\.tools\node\npm.cmd start

# Automated tests (safe: separate data folder, cleanup and launchers disabled, only Notepad is started)
.\.tools\node\npm.cmd test
.\.tools\node\npm.cmd run test:packaged
.\.tools\node\npm.cmd run test:i18n
.\.tools\node\npm.cmd run test:onboarding
.\.tools\node\npm.cmd run test:profile
```

Useful environment variables and parameters:

| Variable / parameter | Purpose |
|---|---|
| `XBOX_LAUNCHER_WINDOWED=1` or `--windowed` | Windowed mode with a frame, no full-screen mode and no startup cleanup |
| `XBOX_NO_CLEANUP=1` | Completely disable background process cleanup on startup (manual cleanup and pre-launch cleanup keep working) |
| `XBOX_LAUNCHER_DATA=<folder>` | Custom data folder (config, logs, Chromium profile) — handy for tests and portable use |
| `XBOX_SYSTEM_TWEAKS_OFF=1` | Test mode with no real system changes: the Game Bar guard does not touch the registry, shell mode is only simulated (registry, `explorer.exe` and the window do not change), and Wi-Fi/Bluetooth connect/disconnect and radio toggles are not performed but simulated in the interface (reading networks and devices is still real) |
| `XBOX_SKIP_PROFILE_PICKER=1` | Do not show the "Who's playing?" screen at startup; Home opens right away with the last active profile (used by automated tests; in normal runs the screen is controlled by *Settings → Interface → Profile picker on startup*). Also skips the first-run setup wizard |
| `XBOX_SKIP_ONBOARDING=1` | Do not show the first-run setup wizard (the "Who's playing?" screen still appears) — used by automated tests |
| `XBOX_DEVTOOLS=1` | Open DevTools (debugging only) |
| `--shell` | Launch in shell mode (used at sign-in instead of Explorer) |

---

## Controls

### DualShock 4

| DS4 button | Action |
|---|---|
| D-pad / left stick | Navigate the interface (auto-repeat on hold) |
| ✕ (Cross) | Select / launch / confirm |
| ○ (Circle) | Back / close layer |
| □ (Square) | Game details |
| △ (Triangle) | Search |
| L1 / L2 | Previous tab |
| R1 / R2 | Next tab |
| PS | Guide menu; press again to close. During a game: toggle between the game and the launcher Home |
| Share | Control Center. During a game: open / close Quick Resume |
| Options / Touchpad | Game details / Control Center (Touchpad) |
| ✕ on the search field | On-screen keyboard (enter a query with the gamepad) |

### In-game: PS and Quick Resume

While a game is running, the PS and Share buttons are handled by the launcher's main process rather than its
window. Presses come directly from the DualShock 4 bridge, so the buttons work even when a full-screen game has
focus. The game is not frozen or closed.

| Button | In a game | On launcher Home (game minimized) |
|---|---|---|
| PS | The game minimizes, launcher Home opens | The launcher steps aside, the game gets focus again |
| Share | Opens or closes Quick Resume over the game | Opens or closes Quick Resume |
| ○ (in Quick Resume) | Close Quick Resume | Close Quick Resume |

**Quick Resume** is a transparent glass panel that slides in from the left over the game. It is hosted by a
separate helper process (`X-GAME.exe --quick-resume`, its own `quick-resume` data directory). It starts with
the game and ends with it. The panel window does not steal focus from the game and receives gamepad input through
the launcher. The panel contains:

- a tile of the running game marked "Running" («Запущена») with its play time;
- **Resume** («Продолжить») — return to the game;
- **Home** («Главная») — minimize the game and open launcher Home;
- **Close game** («Закрыть игру») — the launcher asks for confirmation and closes the game;
- **Recent** («Недавние») — recent games of the current profile. After confirmation, the current game is closed and
  the selected one launches (only one game can run at a time).

**Music** is the third tab. Press R1 twice from Home (or L1 once), then choose Spotify or SoundCloud.
The official web player opens next to the guide. Use a mouse and keyboard to sign in and choose a track.
The guide provides previous, play/pause and next controls when supported by the player. Circle hides the
player; Share hides the whole guide. Music can continue until you close the player, change services or end
the game session. Each launcher profile has separate sign-in data. Sign out through the service's account menu.

Music requires Microsoft Edge WebView2 Runtime and an internet connection. Account, region and protected
playback restrictions of each service apply. To rebuild the x64 helper, run `powershell -File tools/build-music.ps1`.

The **"Return to game"** («Вернуться в игру») buttons on Home and on the running game card work like PS on Home:
the game is not restarted, it simply gets focus back. While the launcher is hidden behind the game or Quick Resume
is open, the launcher window ignores the gamepad so that ✕ in the game does not accidentally trigger anything. A
450 ms delay is enforced between PS and Share actions, so button chatter does not cause double toggles.

### Screenshots, Video Recording and the "Media" Tab

Capture uses built-in Electron and Chromium facilities: NVIDIA App, GeForce Experience and ffmpeg are not needed.

- **Screenshot** — the "Capture" («Захват») tab in Quick Resume, the "Take screenshot" («Сделать снимок экрана»)
  row (or △). The shot is taken at the full screen resolution; the Quick Resume panel does not appear in the frame
  (the window is excluded from capture).
- **Video recording** — "Start recording" / "Stop recording" («Начать запись» / «Остановить запись») in the same
  tab. Screen video and system audio are recorded. Maximum duration is **5 minutes**, after which recording stops
  automatically and is saved. Format is MP4 if the system supports it, otherwise WebM.
- **Where files are stored** — a separate `Captures` folder inside the launcher folder, split by player and game:
  `X-GAME-win32-x64\Captures\profiles\<profile id>\<Game name>\`. Each profile has its own folder, so
  screenshots and recordings of different players never mix. Old files from `Captures\<Game name>\` (made before
  profiles existed) are shown for the first profile. If the launcher folder is not writable (for example, it lives in
  `Program Files`), a fallback `Captures` folder in the launcher data directory is used
  (`%APPDATA%\XboxLauncher\Captures`).
- **"Media"** («Мультимедиа») tab in the main menu (between "Search" and "Settings") — a captures gallery. It
  has "All / Screenshots / Videos" filters, "Refresh" and "Open folder" buttons, a grid of cards and a full-screen
  viewer: photos open in full, videos play with autoplay and sound, "Previous" / "Next" buttons page through files,
  "Delete" sends the file to the Recycle Bin after confirmation. The list refreshes itself when a new screenshot is
  taken or a recording is saved in a game.

While recording, a timer runs in Quick Resume and you can stop it with the same "Stop recording" row. If the game
exits or the launcher closes, the ongoing recording is saved. While a video is being written, the file is named
`*.rec.part` and is not shown in the gallery — it appears only after a successful save.

### Keyboard and Mouse

| Key | Action |
|---|---|
| Arrows / `W` `A` `S` `D` | Navigation |
| `Enter` / `Space` | Select / launch / confirm |
| `Esc` / `Backspace` | Back (in search — erase a character, then clear the query, then go to Home) |
| `Q` / `PageUp`, `E` / `PageDown` | Previous / next tab |
| `G` | Guide menu |
| `C` | Control Center |
| `F` / `F10` / `ContextMenu` | Details of the selected game |
| `T` | Search |
| `F11` | Toggle full-screen mode (in normal mode, not in `--windowed`) |
| `Ctrl+Alt+X` | Bring back the minimized launcher (global hotkey) |
| Letters in Search and the on-screen keyboard | Typed directly into the text; `Tab` switches the on-screen keyboard layout, `Enter` is "Done", `Esc` cancels |
| Mouse | Hover moves focus, click activates, right-click on a game opens "Details" |

### Navigation Logic

- **Left/right — only within the current row or zone.** The cursor never jumps to the top bar, an adjacent row or
  across rows; at the edge of a row focus stays in place. Horizontal movement inside the top bar, a tile row, promo
  blocks, filters and rows of the settings panel works exactly this way.
- **Up/down — by rows and columns.** Up from the top content row moves to the active tab in the top bar; down from
  the top bar returns to the last selected content item (or to the tab's starting item). In Settings, the sections
  list on the left scrolls up/down, right opens the options panel, and left from the panel first moves along the row
  and then returns to the active section.
- **Card grids** (Library, search results): up/down move strictly along a column without jumping to a neighbor. Up
  from the first row leads to filters/buttons above the grid (in Search — to the query field), down from the last
  row stays in the column (in search results — to the "Search in the app store" button), and horizontal arrows
  move between cards in a row.
- **Overlays** (Guide, Control Center, "Details", profiles, confirmations) navigate within their own window; close
  with `○`/`Esc`, select with `✕`/`Enter`.
- The DualShock 4 left stick uses the same logic: right/left move horizontally only, up/down move vertically; the
  dominant axis is chosen with a dead zone and hysteresis.

---

## DualShock 4 and Built-in DS4

### Direct Connection (No DS4Windows)

A small native bridge `resources\bin\Ds4Bridge.exe` (source: `native\Ds4Bridge.cs`) is responsible for reading the
gamepad. It reads raw DualShock 4 HID reports (VID/PID `054C:05C4`, `054C:09CC`) over USB and Bluetooth and passes
button, stick, trigger and battery state to the launcher. Drivers, ViGEmBus and DS4Windows are **not needed** to
control the launcher itself.

- Battery level and connection type (`DS4 BT`, `DS4 USB`) are shown in the top bar and in Control Center.
- If the bridge is unavailable, the launcher tries to get the gamepad through the Chromium Gamepad API (other
  gamepads such as XInput-compatible ones work too).
- If the gamepad does not respond: *Settings → Gamepad → Reconnect DS4* (or Control Center → "Reconnect DS4"),
  then *"Test input"* — an on-screen keyboard opens where you can type with the gamepad and with the PC keyboard.

### Built-in DS4 for Fortnite and XInput Games

Many games (primarily Fortnite) do not understand DualShock 4 directly and require an XInput gamepad. Instead of
DS4Windows, the launcher has its own built-in DS4. It ships with the app and lives in the launcher folder:
`resources\bin\Ds4Bridge.exe` + `ViGEmClient.dll`.

- *Settings → Gamepad → "Built-in DS4 for Fortnite"* (enabled by default) and *"Built-in DS4 for all games"*. For an
  individual game there is a "Built-in DS4 for this game" toggle in the "Details" window.
- When such a game launches, the bridge attaches a virtual XInput gamepad and hides the real DS4 from the game so
  there is no double input.
- After the game exits, the virtual gamepad is detached, the DS4 becomes visible again, and the bridge restarts and
  reconnects the gamepad to the launcher without the built-in DS4.
- If you already have DS4Windows running, the launcher does not enable the built-in DS4 and closes nothing.

### Input Guard in the Launcher and Quick Resume

During any game, the game only reads the virtual gamepad. While the launcher (PS) or Quick Resume (Share) is open
over the game, the game receives neutral input: no buttons pressed, sticks centered. Share and PS are never passed
to the game. A button pressed in a menu (for example, Cross on "Resume") reaches the game only after it is released.

Two free system drivers from Nefarius are required: **ViGEmBus** (virtual gamepad) and **HidHide** (hides the real
DS4 from games). They must be installed in Windows once: the drivers are installed only by their installers and are
not bundled in the launcher folder. Without HidHide the built-in DS4 for XInput games still works, but input guard
may not work fully, which the launcher warns about in the launch window.

---

## Library, Epic / Fortnite, Steam

### Where Games Come From

The library has no built-in catalog and no random/uninstalled games — only three sources:

- **Epic Games:** games actually installed through Epic Games Launcher (read from
  `ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item` manifests whose install folder exists). For example, an
  installed Fortnite gets the id `epic-fortnite`; it launches through Epic Games Launcher.
- **Steam:** games from all Steam libraries (via `steamapps\appmanifest_*.acf` and `libraryfolders.vdf`) whose install
  folder exists. Service manifests (Steamworks Common Redistributables, Steam Linux Runtime, Proton, SteamVR, etc.)
  are filtered out. For example, Dota 2 gets the id `steam-570`.
- **Manually added:** local `.exe/.bat/.cmd/.lnk` files you pick yourself; they have their own title, arguments,
  process name and cover. A `.lnk` (including a desktop game shortcut) is resolved to its target executable and
  arguments on launch, so it runs like a directly added `.exe`.

All discovered games are considered installed (`installed`), and each has a source ("Epic Games", "Steam" or
"Local game · Added manually"). When the library refreshes or the launcher starts, references to missing games are
automatically removed from pinned, favorites, recent and overrides (for example, if a game was removed from
Steam/Epic or the config was left over from an older version with a catalog).

### How Games Launch

| Source | Launch method |
|---|---|
| Epic Games | URI `com.epicgames.launcher://apps/{namespace}%3A{itemId}%3A{appName}?action=launch&silent=true` through the installed Epic Games Launcher (fallback — `EpicGamesLauncher.exe -<uri>`) |
| Fortnite | URI `fn:4fe75bbc5a674f4f9b356b5c90567da5:Fortnite` |
| Steam | `steam://rungameid/{appid}` |
| Local game | `.exe` is launched directly with arguments; `.bat`/`.cmd` through `cmd.exe /d /s /c`; `.lnk` shortcuts are resolved to their target/arguments/working folder first (spawning a `.lnk` directly fails with `EFTYPE`). Process tracking by name or by the resolved target folder |

> **Fortnite** launches only through the installed **Epic Games Launcher** and requires an up-to-date game and
> launcher; the anti-cheat (Easy Anti-Cheat) must be working on your system. The launcher does not interfere with
> anti-cheat and does not guarantee launching when blocked by anti-cheat or Epic policies.

### Launcher Throttling (Minimal Launch Footprint)

The goal is to keep no extra launcher windows and processes around during gameplay, while leaving the system clean
afterwards. Controlled in *Settings → Game*:

- **Close background launchers before launch** (`closeLaunchersBeforeLaunch`): before a game starts, previously
  started Epic Games Launcher / Steam / GOG instances are closed so the game is started only by the minimal required
  launch. Temporarily closed launchers are not restored after the game (the game closes Epic itself if "Close Epic
  after exit" is enabled).
- **Throttle launchers during gameplay** (`restrictLaunchersInGame`): `EpicGamesLauncher.exe`, `steam.exe`,
  `GalaxyClient.exe` windows are minimized, and their helper processes (`EpicWebHelper.exe`, `EpicCEFSubprocess.exe`,
  `steamwebhelper.exe`, `GalaxyClientHelper.exe`, …) are **suspended** via `NtSuspendProcess` and re-checked
  periodically (every 4 s) so new ones are not missed.
- **Resume helper processes** (`suspendHelpers`) and **close Epic after exit** (`closeEpicAfterExit`) / **Steam after
  exit** (`closeSteamAfterExit`, off by default).
- On game exit, stop from Guide, launch cancel, launch error and launcher shutdown, all suspended processes are
  **always resumed**.
- **Minimize the launcher and all extra windows when a game launches** (`minimizeOnGameLaunch`): before launching a
  game (and its bootstrap launcher), the launcher, DS4Windows, Epic Games Launcher / Steam windows, bootstrap
  pop-ups and all other user windows are minimized except the game itself, system services, Task Manager and the
  launcher. The launcher window stays in the background as a regular minimized window (not hidden); after the game
  exits it is restored immediately (in shell mode — back to full-screen). In normal mode this behavior can be
  disabled in settings; in shell mode it always applies.

### Launch Session

1. **Preparation:** background process cleanup (if enabled) → closing background launchers → checking/starting
   DS4Windows (if needed); its window and other windows are minimized right away.
2. **Launch:** in shell mode the launcher window goes to the background before sending the command; the URI/command
   is sent and the launcher waits for the game process to appear (for Epic — up to 3 minutes). Epic games are
   identified by game process names (for Fortnite — `FortniteClient-Win64-Shipping.exe` /
   `FortniteClient-Win64-Shipping_EAC_EOS.exe`), not by the exe path, which may be inaccessible due to anti-cheat
   privileges. While the bootstrapper is starting, extra windows are minimized again.
3. **Gameplay:** the launcher is minimized to the background, other windows are minimized, launcher throttling is
   applied; every 1 s the launcher checks whether the game is alive and every 4 s whether new launcher windows have
   appeared.
4. **Return:** when the game process disappears, the launcher is restored immediately (in shell mode — to
   full-screen topmost mode), then helper processes are resumed, temporary launchers and DS4Windows are closed,
   Recent, launch count and stats are updated, and a final notification is shown.

You can stop the game from Guide → "Close game …" (with confirmation) or from the tray. Cancel a launch with the
"Cancel launch" button in the preparation window or `○`/`Esc`.

If the game is already running (outside the launcher or in the current session), the launcher brings its window to
the foreground and shows a notification.

### Games started outside the launcher

While no game session is active, the launcher checks (about every 3 seconds) whether one of the games in your
library is already running - for example a game you started from its desktop shortcut, Steam or Epic Games. When it
finds one, it adopts it as a normal running session: the Home screen shows the game as running, Quick Resume starts,
and the PS and Share buttons work exactly as for a game started from the launcher (PS opens launcher Home, PS again
returns to the game). When the game exits, the session ends and the launcher comes back by itself.

A game is recognized by its process name, or - when no process name is configured - by running from its install
folder, so a shortcut that starts a `.bat` or a bootstrapper and then the real game executable is still detected.

### Adding a Local Game

**Games through a compatibility layer** (for example, VODKA) are added to `config.json` under
`localGames`. Besides the usual `path`, `args` and `processName` fields, an entry may have `cwd` (working folder),
`env` (environment variables, e.g. `LARP_RESOLUTION`) and `hideConsole: true`. The latter is needed so that a
console window of the launcher program does not appear next to the game.

*Home → "Add game"* or *Library → "Add game"*:

1. Pick an `.exe`, `.bat`, `.cmd` or `.lnk` — the title is filled in from the file description.
2. If needed, edit the title (Russian letters via the on-screen keyboard), the process name (optional; for `.exe` it
   is derived from the file name) and the launch arguments.
3. You can pick a 2:3 tile cover (PNG/JPG/WebP up to 6 MB) — the launcher crops it to 480×720 JPEG and stores it with
   the config. Without a cover the tile shows stylish initials. Later, the tile cover and the wide home-screen cover
   can be added, changed or removed with the "Cover" button on Home or in "Details" for any game.
4. The game appears in the library and is pinned on Home. You can remove it in "Details" → "Remove from library"
   (files on disk are untouched).

### Game Covers: Tile (2:3) and Home Screen (16:9)

Covers are configured in the **"Game covers"** («Обложки игры») window, opened by the **"Cover"** («Обложка») button
on the Home hero banner or the "Home screen cover" button in "Details". There are two independent slots with
previews:

- **Tile cover** — PNG/JPG/WebP up to 6 MB, cropped and compressed to 480×720 JPEG (2:3), stored in `config.json`
  (for local games — in the `localGames[].coverDataUrl` entry, for discovered Epic/Steam games — in
  `gameOverrides[id].coverDataUrl`; the data URL is limited to 600,000 characters). Shown on the tile in "My games",
  the Library/Search card, in "Details" and on the launch screen. The **"Remove"** button restores the initials tile
  with the accent gradient.
- **Home screen cover** — a wide 16:9 image up to 12 MB, cropped to 1600×900 JPEG and stored separately
  (`heroDataUrl` in `localGames` or `gameOverrides`; data URL up to 1,200,000 characters). Shown as the Home
  background when that game is selected, in the "Details" header and on the launch screen. If it is not set, the tile
  cover serves as the background, and without that — the profile background. The **"Remove"** button removes only
  the wide cover and leaves the tile untouched.
- **Custom 16:9 profile cover** — in *Settings → Interface → "Home screen background"* and in the profile editor
  you can pick your own wide image instead of a preset ("Emerald", "Midnight", "Neon", "Sunset", "Arctic"). It is
  stored in `profiles[].backgroundDataUrl` (up to 1,200,000 characters) and is used when the selected game has no
  home-screen cover of its own. Choosing a preset or "Remove custom cover" returns the default background.

In "Details" the same actions are available as separate buttons: "Add/Change tile cover", "Remove tile cover",
"Home screen cover" and "Remove home screen cover". JPEG, PNG and WebP are supported; invalid data is rejected.

---

## Background Process Cleanup

**When it runs:**

- at launcher startup (after ~2.5 s, if "Cleanup on startup" is enabled);
- before launching each game (if "Cleanup before launch" is enabled);
- manually — *Control Center → "Clean up background processes"* (a preview is shown first: who will be closed and
  how much memory will be freed, then confirmation).

**Modes** (*Settings → Game*):

| Mode | What it closes |
|---|---|
| **Safe** (default) | Only known extra apps: browsers, messengers, music/video players, third-party launchers, overlays, OneDrive/clouds, widgets, etc., plus your process list |
| **Maximum** | Almost all user apps **except** protected ones (see below). Enabled only after a separate warning with confirmation |
| **Off** | No automatic cleanup; manual cleanup from Control Center remains available |

**Always protected:**

- critical Windows processes (`System`, `smss`, `csrss`, `wininit`, `services`, `lsass`, `winlogon`, `svchost`, `dwm`,
  `explorer`, `RuntimeBroker`, `SearchHost`, `audiodg`, `MsMpEng`, etc.), the launcher itself, its parent processes,
  `Ds4Bridge.exe`, PowerShell, Task Manager, Windows Terminal;
- network and audio: Wi-Fi/Bluetooth services, Realtek, Nahimic, Waves, Dolby, DTS, Intel, Killer, SteelSeries,
  Synaptics drivers and panels, etc.;
- VPN/proxy clients (Happ, Clash, v2ray, WireGuard, OpenVPN, NordVPN, ProtonVPN, ExpressVPN, Surfshark, Tailscale,
  ZeroTier, Cloudflare WARP, Outline, AdGuard, Mullvad, Shadowsocks, Amnezia, Windscribe, etc.) — so internet access
  does not disappear in game mode;
- `DS4Windows.exe` — protected from cleanup; only the game session logic manages it.

**Custom process list:** *Settings → Game → "Add process"* — a Latin name (for example, `mspaint`); `.exe` is
appended automatically. Such processes are closed in both safe and maximum modes.

Closing is performed via `taskkill /F /T /PID` (together with child processes). The result (list of closed apps, freed
memory, errors) is shown in a notification and written to the session log.

> **Warning:** closed apps are terminated forcefully — unsaved data may be lost. For debugging and tests use
> `XBOX_NO_CLEANUP=1` (disables only startup cleanup), `XBOX_SYSTEM_TWEAKS_OFF=1` (do not change Game Bar guard
> registry values) or a separate data folder via `XBOX_LAUNCHER_DATA`.

---

## Interface, Tabs and Profiles

- **Home:** a large hero banner of the selected game (cover or initials tile, source, description, "Play",
  "Details" and "Cover" buttons), a row of the profile's pinned games and promo cards "Add game" and "Refresh
  library". When focus moves to a tile, the banner smoothly switches to that game; the background is the wide game
  cover, the tile cover or the profile background. If nothing is pinned, the first installed games are shown. The
  first large tile shows the last launched game, and per-game background music plays while that game is selected.
- **Library:** filters "All / Favorites / Epic Games / Steam / Manual", a grid of cards with covers (or initials),
  source badge and favorite mark; "Refresh" and "Add game" buttons. Manual games belong to the player who added them
  and are visible only to them; discovered Epic/Steam games can be hidden from the player's own library
  ("Hide from my library" in "Details") and then appear only for that player under the "Hidden" filter.
- **Search:** instant results among your library games by title, description, source, file path and type;
  suggestions are built from your game titles and sources. With a PC keyboard, just type; with a gamepad, press ✕
  on the search field to open the on-screen keyboard. Below the results is an external app store search button
  (opens the store search page in a browser).
- **Settings:** sections "Game", "Gamepad", "Interface", "System", "About".
- **Guide** (PS) opens over any screen (except the keyboard and confirmations) and contains: navigation items,
  "Close game" (if a game is running), "Control Center", "Desktop", "Sleep", "Restart console", "Turn off console",
  "Exit launcher".
- **Control Center** (Share): status tiles (network, Bluetooth, sound, gamepad) and quick actions.
- **Game details** (□ / `F`): cover (or initials tile), description, game source and type, launch stats, "Play",
  "Pin to Home" / "Unpin", "Add to favorites" / "Remove from favorites", the DS4Windows toggle, "Add/Change tile
  cover", "Remove tile cover", "Home screen cover", "Remove home screen cover" and "Remove from library" for local
  games. "Play" remains the default action.
- **Game covers** ("Cover" button on the hero banner): a separate window with two slots and previews — a portrait
  2:3 tile cover and a wide 16:9 home-screen cover; each can be picked, changed or removed independently.
- **"Who's playing?"** — at launcher startup a profile picker opens first: large round
  avatars in a row, smooth zoom and a white ring on the selected profile, a caption with the last game, a "Last
  sign-in" mark, "Add" (new profile) and "Guest" tiles, clock, date and a time-of-day greeting. ✕ — sign in, □ —
  open the profile editor. After selection the screen fades out and Home appears. The screen can be disabled:
  *Settings → Interface → Profile picker on startup*.
- **Profiles:** opened from the top bar or *Settings → Interface*. Switching a profile instantly changes pinned
  games, favorites, background and accent color; while a game is running, switching profiles is blocked. In the
  profile editor you can change the name and tag (on-screen keyboard or PC keyboard), choose one of 16 avatars (8 new:
  Astronaut, Cat with headphones, Robot, Panda, Saturn, Ninja, Owl, Racer — and 8 classic ones), 8 accent colors and
  9 backgrounds ("Emerald", "Midnight", "Neon", "Sunset", "Arctic", "Aurora", "Dunes", "Orbit", "City"), or replace
  the background with your own wide 16:9 cover. Profiles can be created and deleted (the last one cannot be
  deleted). Background and avatar can also be changed from the quick menu in Control Center.
- **Notifications** appear in the top-right corner (success, info, warning, error) and do not get in the way of
  controls.

---

## Settings

### Game

- Cleanup on startup, cleanup before launch, cleanup mode (safe / maximum / off).
- Custom process list (add/remove), "Clean up now" button (with preview) and "Session log".
- Close launchers before launch, throttle launchers during gameplay, resume helper processes, close Epic after exit,
  close Steam after exit, minimize the launcher when a game launches.

### Gamepad

- HID bridge status (path to `Ds4Bridge.exe`), "Reconnect DS4" and "Test input" buttons.
- Path to `DS4Windows.exe`, DS4Windows launch timeout, "Launch DS4Windows for Fortnite" and "for all games" toggles,
  a link to the DS4Windows website.

### Interface

- **Interface language** — English (default) or Russian; can also be chosen (mandatory) in the first-run setup
  wizard, switches immediately and applies to the whole launcher, including messages from the background process
  and the Quick Resume/recording overlays.
- **Input-aware hints** — the launcher follows the last input device you used and detects the controller family:
  with a PlayStation controller (DualShock 4 / DualSense) hints and badges show `✕`/`○`/`□`/`△`,
  `L1`/`R1`, `L2`/`R2`, PS/Share/Options and D-pad; with an XInput controller (including a DualShock exposed as an
  XInput pad by DS4Windows) they show `A`/`B`/`X`/`Y`, `LB`/`RB`, `LT`/`RT`, View/Menu/Guide and D-pad; after any
  keyboard or mouse input they switch to keyboard keys (`Enter`, `Esc`, `F`/`T`, `Q`/`E`, `G`, `C`, `F10`,
  arrows/`WASD`).
- Background selection (a preset or a custom wide 16:9 cover), accent color (saved to the active profile), interface
  sounds, bottom-of-screen hints, full-screen mode, "always on top", clock seconds, profile control buttons.
- **Profile picker on startup** — show the "Who's playing?" screen at startup (on by default).
- **Animated background** over the profile cover: "Off", "Aurora", "Waves", "Particles", "Nebula". Animations use
  only `transform`/`opacity` (GPU acceleration) and are paused when the launcher window is inactive or minimized
  during a game.
- **Reduce motion** — disables smooth transitions, the animated background and profile picker animations.
- Interface animations are smooth and console-like: gentle deceleration at the end of movement, tiles lifting
  with a shadow and an outline under focus, smooth appearance of Guide, Control Center, windows, notifications and
  tab changes.

### System

- Auto-start at Windows sign-in (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, value `XboxLauncher`).
- Windows shell mode and desktop restore (see below).
- **Game Bar and the `ms-gamingoverlay` notification** — the "Remove the Game Bar app prompt" toggle (on by
  default). While the launcher is running, the current user's `UseNexusForGameBarEnabled` and `ShowStartupPanel`
  (`HKCU\Software\Microsoft\GameBar`), `AppCaptureEnabled`
  (`HKCU\Software\Microsoft\Windows\CurrentVersion\GameDVR`) and `GameDVR_Enabled`
  (`HKCU\System\GameConfigStore`) values are temporarily set to `0`. Original values (including the information that
  a value did not exist) are saved in `gamebar-guard.json` in the data folder and restored on launcher exit, restart
  or when the toggle is turned off. Third-party apps (OBS, Discord, NVIDIA ShadowPlay) and other Windows settings are
  untouched. If the launcher was killed unexpectedly, the backup remains and is restored on the next start (or
  immediately when the toggle is off).
- Restarting the launcher, power buttons (desktop, lock, sleep, restart, shutdown), built-in Wi-Fi and Bluetooth
  menus, opening Windows Settings pages (sound, display, apps, about, etc.), data and log folders. In shell mode the
  "Desktop", "Windows Settings" and folder-opening buttons are hidden or blocked with an explanation: instead, the
  built-in Wi-Fi/Bluetooth menus and "Restore desktop" are available.

### About

- Version, runtime (Electron/Chromium), controls table, an honest note that this is an unofficial project, and quick links to the upstream driver projects.

---

## Windows Shell Mode (Shell Replacement)

In this mode the launcher **fully replaces the desktop and `explorer.exe`**: the desktop, taskbar and Explorer are
closed, the launcher expands to full screen above all windows and works as the Windows shell. Going to the desktop
from Guide, Control Center and Settings is unavailable — you can bring the desktop back only with the **"Restore
desktop"** («Восстановить рабочий стол») button (in Guide, in *Settings → System* or in the tray icon menu), the
`tools\Restore-Explorer.ps1` script, or by restarting/shutting down Windows.

**How it works:**

- `"<path>\X-GAME.exe" --shell` is written to `HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon\Shell`;
  before the change, a `shell-backup.json` backup is saved in the data folder (`%APPDATA%\XboxLauncher` or
  `XBOX_LAUNCHER_DATA`).
- **Enabling takes effect immediately, without a reboot:** after confirmation the launcher expands to full screen
  above all windows without a taskbar button and then closes `explorer.exe` (the desktop and taskbar disappear).
  **Only `explorer.exe` itself is closed, without the `/T` flag**: the launcher is usually started from Explorer and
  is its child process, so killing the process tree would kill the launcher too (this used to cause a black or gray
  screen). The launcher window is protected from being minimized or hidden in shell mode (including F11 and Windows
  attempts to minimize the window when Explorer restarts) and is forced back to full screen. A watchdog timer (once
  per second) closes `explorer.exe` again if Windows tries to restart it and brings the launcher window back on top.
  The sign-in shell value is kept, so after a Windows reboot the launcher starts again with `--shell`.
- **Restoring takes effect immediately:** the original sign-in shell value is restored, the launcher starts
  `explorer.exe` (if it is not running), removes full-screen/always-on-top mode and minimizes after ~1 s. After a
  reboot Windows starts the normal desktop.
- If the launcher is started with `--shell` or `X-GAME.exe --shell` is already in the registry, shell mode turns
  on automatically at startup. Closing the window (Alt+F4, etc.) in real shell mode is blocked and shows a hint;
  a normal launcher exit (`window:quit`, the "Exit launcher" item) returns the `SHELL_MODE` error.
- While shell mode is active, the following are blocked: launching Explorer and data folders, the "Windows Settings"
  window, external links, minimizing and closing the launcher, leaving full-screen mode (F11), the "Desktop" item in
  Guide and power options, and a normal exit. Wi-Fi, Bluetooth and sound buttons in Control Center, process cleanup,
  games and the built-in Wi-Fi/Bluetooth menus keep working. When a game launches (even if "Minimize launcher on game
  launch" is disabled in settings), the launcher, **right before launching the game or its bootstrap launcher** (Epic
  Games Launcher, Steam), removes "always on top" and **simply minimizes to the background** (without hiding the
  window), and the shell window protections (minimize/full-screen exit/watchdog) do not bring it back over the game
  until the game exits. All extra windows — DS4Windows, Epic Games Launcher / Steam windows, bootstrapper and other
  apps — are minimized too, so nothing hangs over the game (like the DS4Windows window on the loading screen). That
  way the Epic Games Launcher sign-in screen, updates and the game itself are visible and get focus. The game process
  is identified by names (Fortnite — `FortniteClient-Win64-Shipping.exe` / `…_EAC_EOS.exe`), polled once per second;
  as soon as it exits, the launcher **immediately expands** back to full-screen shell mode (without waiting for
  Epic/DS4Windows to close and the rest of the cleanup). On a launch cancel or error the launcher also returns
  immediately. If the game was already running outside the launcher, the launcher minimizes and returns when the game
  process exits. You can explicitly bring the launcher back during a game from the tray or with `Ctrl+Alt+X`.

**Enabling:**

- *Settings → System → Shell mode* — a toggle with a confirmation that the mode will turn on immediately, or
  `powershell -ExecutionPolicy Bypass -File tools\Enable-ConsoleShell.ps1` (an `-ExePath` can be specified). The
  script changes only the sign-in shell value and the backup; to apply it without a reboot, restart `explorer.exe`
  manually (or enable the mode from the launcher itself — it does everything at once).

**Restoring the desktop:**

- *Guide → "Restore desktop"*, *Settings → System → "Restore desktop"* or the "Restore desktop" item in the tray icon
  menu — with confirmation, immediately — or
  `powershell -ExecutionPolicy Bypass -File tools\Restore-Explorer.ps1` (optionally with `-SignOut`).
- The script takes the original value from `shell-backup.json` (if there is no backup, it writes `explorer.exe`) and
  starts Explorer if it is not running.
- If the launcher did not start as the shell or something went wrong: press `Ctrl+Shift+Esc` (or `Ctrl+Alt+Del` →
  Task Manager) → *File → Run new task* → `explorer.exe` (brings the desktop back) or
  `powershell -ExecutionPolicy Bypass -File <folder>\tools\Restore-Explorer.ps1`. Explorer and Task Manager work in
  shell mode too, since they are separate Windows processes.

**Test mode:** with `XBOX_SYSTEM_TWEAKS_OFF=1`, enabling/restoring the shell is only simulated in the interface
(registry, `explorer.exe` and window mode are not changed), and the interface and Guide show a "Shell mode · test"
badge — that is how the mode is tested by automated tests without affecting the real desktop. Enable real shell mode
only if you are confident you know what you are doing and have verified that `X-GAME.exe` starts normally on
this computer.

---

## Built-in Wi-Fi and Bluetooth Menus

The **Wi-Fi** and **Bluetooth** buttons in the top bar, the network and Bluetooth tiles in Control Center (Share /
`C`) and the buttons in *Settings → System* open the launcher's own menus. They do not use Explorer, the taskbar or
the Windows Settings app, so they keep working in shell mode.

**Wi-Fi:**

- Shows the real adapter state: whether the radio is on, the current connection (SSID, adapter, signal), a list of
  visible networks with signal level, band, security type (WPA2/WPA3 Personal, Open, WEP, 802.1X) and "Connected" /
  "Known network" / "Open" badges.
- **Connecting:** a known network (a saved Windows profile exists) connects immediately; an open network — after
  confirmation; a secured network without a profile asks for a password on the on-screen keyboard with `•` masking
  (the password is not shown in the DOM and is not stored by the launcher — it is passed only to the Windows WLAN
  service via `netsh wlan`). Networks with legacy WEP and corporate 802.1X/EAP are not supported — an explanation is
  shown for them.
- **Disconnecting** — with the "Disconnect" button in the current connection block.
- **Radio toggle** ("Wi-Fi on / off") turns the Wi-Fi adapter on and off via WinRT `Radio.SetStateAsync`. When the
  radio is off, the network list is hidden and network selection is blocked with a hint.
- **Refresh** rescans networks and re-reads the state. When the menu opens, focus goes to the first real network (or
  to the toggle if Wi-Fi is off).

**Bluetooth:**

- Shows the Bluetooth radio state and a list of real paired devices (classic Bluetooth and Bluetooth LE) with icons
  by device type (gamepad, audio headset, keyboard, mouse, phone, other), "Connected / Not connected" status and a
  "Paired" badge.
- **Connecting** an already paired device — with the button on the device: the launcher tries to connect it via
  WinRT `GetRfcommServicesAsync` and, if the device did not connect by itself, via P/Invoke
  `BluetoothSetServiceState` (A2DP/AVRCP/HFP/SPP/HID profiles, etc.) while waiting for the `Connected` status. For
  audio headsets Windows may briefly connect service profiles (A2DP/AVRCP/HFP). **New devices are not paired from
  the launcher** — first add them in Windows Settings → Bluetooth & devices, after which they appear in the list.
- **Radio toggle** ("Bluetooth on / off") — via WinRT `Radio.SetStateAsync`.
- **Refresh** re-reads the device list. Devices cannot be disconnected from the launcher (use Windows Settings or the
  device itself).

**Test mode and limitations:** with `XBOX_SYSTEM_TWEAKS_OFF=1`, reading the network and device lists stays real, but
all changes (connecting, disconnecting, radio toggles) are **simulated**: real Wi-Fi and Bluetooth are not toggled,
the menu shows a "Test mode" banner and only the displayed state is updated. Without this variable, operations are
performed for real. Wi-Fi requires a working WLAN service (`WlanSvc`) and an adapter; Bluetooth requires an adapter
and the running Bluetooth service. Connecting to a specific network or device depends on drivers, signal and the
device itself and is not verified by automated tests (real state reading, simulated changes, password masking and
navigation are verified).

---

## Power, Desktop and Exit

- **Guide → Desktop** — launches Windows Explorer and minimizes the launcher (in shell mode the item is replaced by
  "Restore desktop").
- **Guide → Sleep** — puts the computer to sleep (with confirmation).
- **Guide → Restart console / Turn off console** — restarts/shuts down the PC with confirmation; launcher helper
  processes are resumed beforehand.
- **Guide → Exit launcher** — closes the launcher (helper processes are properly resumed and the HID bridge is
  stopped).
- **Tray:** open the launcher, return to the game / cancel launch, close the game, exit. The launcher stays in the
  tray while a game is running or cleanup/a session is enabled.

---

## Data, Logs and Environment Variables

Everything is stored in `%APPDATA%\XboxLauncher` (or the folder from `XBOX_LAUNCHER_DATA`):

| File / folder | Purpose |
|---|---|
| `config.json` | Profiles, settings, local games, game overrides, stats |
| `shell-backup.json` | Backup of the original shell for shell mode |
| `gamebar-guard.json` | Temporary backup of Game Bar / Game DVR values while the guard is active (deleted after restore) |
| `logs\sessions.log` | Log: session start/end, window minimize/restore, extra window minimizing, launch errors, helper process suspend/resume |
| `logs\main.log` | Main process log: entering/exiting shell mode, window restore after a game, window closing and app exit |
| `chromium\` | Chromium profile (isolated from other instances) |

To reset settings, delete `config.json` while the launcher is closed (or point `XBOX_LAUNCHER_DATA` to a new folder).
The log can be viewed in *Settings → Game → "Session log"* or the folder opened via *Settings → System*.

---

## Building from Source

Requirements: Windows 10/11 x64, PowerShell 5.1+, .NET Framework (`csc.exe` to build the HID bridge), Node.js 24
(a portable copy is already in `.tools\node`). An internet connection is needed to install dependencies and download
Electron for the first time.

```powershell
$npm = '.\.tools\node\npm.cmd'

& $npm run build:bridge    # rebuild resources\bin\Ds4Bridge.exe from native\Ds4Bridge.cs
& $npm run build:winhelper # rebuild resources\bin\WindowMinimizer.exe from native\WindowMinimizer.cs
& $npm run brand           # rebuild icons and logo (assets\icon.png, icon-64.png, icon.ico, resources\icon.png, tray.png)
& $npm test                # Game Bar guard unit checks + smoke/E2E test of the sources
& $npm run test:onboarding # E2E check of the first-run wizard on the packaged app
& $npm run test:profile    # E2E check of the "Who's playing?" screen and profiles on the packaged app
& $npm run test:i18n       # localization and gamepad-glyph check
& $npm run test:music      # Quick Resume music pane check (node tests/quick-music.js)
& $npm run package         # build dist\X-GAME-win32-x64 + zip (node tools\package.js)
& $npm run package -- --no-zip
& $npm run test:packaged   # the same smoke test against the packaged dist\X-GAME-win32-x64\X-GAME.exe
```

The packaging script `tools\package.js` uses `@electron/packager`: it copies only `src/`, `assets/` and
`package.json` (no `node_modules`, `.tools`, `.cache`, `tools`, `native`, `tests`, `resources`) and additionally
places `bin\Ds4Bridge.exe`, `bin\WindowMinimizer.exe`, `bin\ViGEmClient.LICENSE.txt`, `bin\music\XpcMusic.exe`
with the WebView2 SDK DLLs and license notices, `icon.png` and `tray.png` into the packaged app's `resources\`.
`devDependencies` (Electron, packager, playwright-core, sharp) are not shipped — in the packaged app game covers are
processed by Chromium (`canvas`).

The smoke test (`tests\smoke.js`) is safe for your work computer: it creates a temporary data folder, enables
`XBOX_NO_CLEANUP=1` and `XBOX_SYSTEM_TWEAKS_OFF=1` (Game Bar guard does not change the registry, shell mode is only
simulated, and Wi-Fi/Bluetooth connect/disconnect and radio toggles are simulated — real adapters are not toggled),
disables cleanup and launcher closing, starts only `notepad.exe` and closes it itself. For test independence, two
local games are temporarily added to the library at the start (`notepad.exe` with its own cover and `cmd.exe`) and
removed at the end; `cmd.exe` is never started. The Game Bar guard backup and restore logic is additionally verified
before app launch against an in-memory `reg.exe` mock.

The smoke test verifies: no built-in catalog or fake games (the library contains only actually discovered
Epic/Steam games and manually added ones; no catalog fields/tabs/promo), cleanup of stale ids from profiles and
`gameOverrides` at startup, directional navigation (top bar, rows of tiles and promos, grids without jumps), Guide
navigation with the keyboard and synthetic DS4 events (D-pad, PS, Circle and left stick), search (Cyrillic,
suggestions only from the library, on-screen keyboard), profile and background switching, the Game Bar guard toggle,
adding local games, setting/changing/removing the tile cover via the `library.setCover` IPC, the home-screen wide
cover via `library.setHero`, a custom profile cover via `profile.update({ backgroundDataUrl })`, the "Details"
button, the "Game covers" window with two independent slots, cover rendering on the tile, Home background
(`#bg-game`) and profile background (`#bg-theme`), rejection of invalid covers, the full game session cycle (launch →
window minimize → close from Guide → back to idle, launch counter and "Recent"), the launch error screen and session
log, custom Wi-Fi and Bluetooth menus (opening from the top bar, Control Center and settings, real reading of
networks/devices, simulation of connect, disconnect and radios, failures for WEP/802.1X and when the radio is off,
password masking on the on-screen keyboard and no password in the DOM after cancel) and shell mode in test mode
(closing only `explorer.exe` without the `/T` flag so the launcher itself is not terminated; a unit check of
minimizing the window in the background when a game launches in shell mode (without hiding) and returning via
callback after exit; Fortnite detection by game process names; a real check of the compiled `WindowMinimizer.exe`
helper on a Notepad window; enabling and restoring via settings and Guide, hiding "Desktop"/"Exit launcher"/"Minimize",
blocking `system.power('desktop')`, `window.quit`, `window.minimize`, `openPath`, `openSettings`, `openUrl` with the
`SHELL_MODE` code). At the end, the absence of renderer errors is checked.

---

## Project Structure

```
src/
  main/                 Electron main process
    entry.js            entry point: launcher or Quick Resume process (--quick-resume)
    main.js             window, tray, IPC, lifecycle, hotkeys
    preload.js          secure window.xbox bridge (contextIsolation)
    ingame-controller.js PS / Share during a game: game ↔ Home, opening Quick Resume
    quick-resume-host.js starts and supervises the Quick Resume process (JSON over a named pipe)
    quick-resume-main.js Quick Resume overlay process: transparent always-on-top window over the game without focus
    quick-resume-preload.js window.qr bridge for the Quick Resume page
    qr-services.js      audio (Windows Core Audio), notifications, search and capture for the Quick Resume menu
    capture-engine.js   built-in capture: screenshots (desktopCapturer) and video recording (MediaRecorder, up to 5 minutes)
    recorder-preload.js window.recorder bridge for the hidden recording window
    config.js           ConfigStore, defaults, validation
    ds4-bridge.js       starting and supervising Ds4Bridge.exe
    process-manager.js  process snapshot, cleanup, protection, suspend/resume, window minimizing
    game-service.js     library (installed Epic/Steam + local games, covers), SessionManager
    system-info.js      network/Bluetooth/audio, power, auto-start, shell mode, Game Bar guard
    net-service.js      built-in Wi-Fi/Bluetooth menus: netsh WLAN, WinRT Radio/Bluetooth, P/Invoke
    ps.js               running PowerShell without console window flashes
  renderer/
    index.html
    quick-resume.html   Quick Resume overlay page
    recorder.html       hidden page for screen and system audio recording
    styles/             base.css, views.css, overlays.css, who.css, setup.css, quick-resume.css, media.css,
                        menus.css, transitions.css
    js/                 icons, avatars, sound, focus, input, overlays, views*, actions*, app-core, boot,
                        music.js (per-game Home music), who.js ("Who's playing?" screen),
                        setup.js (first-run wizard), quick-resume.js (gamepad navigation in Quick Resume),
                        media.js ("Media" tab and viewer), recorder.js (MediaRecorder)
assets/                 icons and backgrounds (no built-in games or covers)
native/Ds4Bridge.cs     DualShock 4 HID bridge source
native/WindowMinimizer.cs extra window minimizer source
native/XpcMusic.cs      helper that hosts the music web player in the WebView2 runtime
resources/              icon.png, tray.png, icon.ico, bin/ (bridge, minimizer, ViGEmClient + license),
                        bin/music/ (music helper, WebView2 SDK DLLs and license notices)
tools/                  build-bridge.js, build-winhelper.js, build-brand.js, build-music.ps1, dev.js, package.js,
                        Enable-ConsoleShell.ps1, Restore-Explorer.ps1
tests/smoke.js          safe E2E test of the sources and the packaged app
tests/onboarding.js     E2E check of the first-run wizard (packaged app)
tests/profile-style.js  E2E check of the "Who's playing?" screen and profile editor (packaged app)
tests/i18n.js           localization and input-glyph check
tests/quick-music.js    Quick Resume music-pane check
dist/                   ready build X-GAME-win32-x64 (+ zip) after npm run package (not committed)
```

---

## Third-Party Components and Licenses

- **Electron / Chromium** — the application runtime (MIT and BSD-style licenses); see the Electron and Chromium
  license notices in their distributions.
- **ViGEmClient** (`resources/bin/ViGEmClient.dll`, vendored copy in `native/vendor/`) — MIT License,
  Copyright (c) 2018 Benjamin Höglinger-Stelzer. The full license text is shipped as
  `resources/bin/ViGEmClient.LICENSE.txt` (mirrored in `native/vendor/ViGEmClient.LICENSE.txt`).
- **Microsoft Edge WebView2 SDK** (`resources/bin/music/*.dll`) — redistributed under the Microsoft WebView2 SDK
  license terms; `resources/bin/music/LICENSE.txt` and `NOTICE.txt` are included. Microsoft Edge WebView2
  Runtime itself is a separate system component installed and licensed by Microsoft.
- **ViGEmBus and HidHide drivers** — not bundled; users install them separately from the upstream Nefarius
  projects under their own licenses.
- **Spotify and SoundCloud** — external web players loaded in the embedded browser on request. They are
  independent third-party services governed by their own terms, and this project is not affiliated with them.
- **Games, covers and artwork** — not bundled. The launcher reads already installed games and media, and any
  covers you add remain your responsibility. Game titles, logos and covers belong to their respective owners.
- **Branding:** the X-GAME name, its silver-and-green emblem (cut out from the original artwork by `tools\build-brand.js`, source in `assets\brand-emblem-source.png`)
  and the interface artwork are original project assets. The launcher is not a console operating system and does
  not emulate any console firmware or use another company's logos or game artwork.

- **Development dependencies** (Electron packager, Playwright Core, sharp) are used only to build and test the
  project and are not shipped inside the launcher.

---

## Limitations and Honest Disclaimers

- **Not a console operating system.** The launcher only provides a console-style menu on Windows 11; it is an
  independent project, not a Microsoft or Sony product, does not replace console system components and contains no
  games, game artwork or their covers. Rights to game titles, logos, artwork and covers belong to their owners; you
  add covers to your games yourself.
- **Library without a built-in catalog:** only actually installed games found in Epic Games Launcher and Steam and
  local games added manually are shown. The launcher does not install or download games; the "Search in the app
  store" button in Search only opens an external store search page in the default browser.
- **Game discovery depends on installed launchers:** Epic games are read from Epic Games Launcher manifests, Steam
  games from `appmanifest_*.acf` and the Steam library list. If a game is installed in a non-standard way or the
  manifest is missing, it will not appear automatically — add it manually as a local `.exe`/`.lnk`.
- **Fortnite and Epic Games** launch through the installed Epic Games Launcher; if the launcher or the game updates
  and changes helper process names, helper throttling may not work for the new processes (launcher windows are
  still minimized). Operability depends on anti-cheat and Epic policies.
- **Suspending helper processes** (`NtSuspendProcess`) is a potentially risky operation. The launcher resumes all
  processes on session end, error and exit; however, if the launcher itself crashes (for example, is killed from Task
  Manager), suspended helper processes may remain suspended until those processes or the system are restarted. In
  normal operation this is excluded.
- **Process cleanup** force-closes apps: in safe mode only the known list and your list; in maximum mode almost
  all user apps, and unsaved data may be lost. Read the warnings carefully. Automatic cleanup does not run with
  `XBOX_NO_CLEANUP=1`.
- **DS4Windows is not included.** For games that require XInput, install it separately and specify the path in
  settings. The direct HID bridge targets DualShock 4 (USB and Bluetooth reports `0x01`/`0x11`; its build passes a
  built-in self-test); other gamepads are supported through the Chromium Gamepad API to the extent of its
  capabilities. Automated tests use synthetic DS4 events instead of a live gamepad.
- **Built-in Wi-Fi and Bluetooth menus** are not a replacement for Windows Settings: new Bluetooth devices are not
  paired, a Bluetooth device cannot be disconnected from the launcher, and WEP and corporate 802.1X networks are not
  supported. Connecting is done by standard Windows facilities (`netsh wlan` and WinRT/P/Invoke
  `BluetoothSetServiceState`), so it depends on drivers, WLAN/Bluetooth services and the device itself. Automated
  tests do not connect to real Wi-Fi/Bluetooth: they check reading the real state, simulating changes with
  `XBOX_SYSTEM_TWEAKS_OFF=1`, password masking and navigation.
- **Shell mode** replaces the desktop and `explorer.exe` **immediately** and changes the sign-in shell for the
  current user only (`HKCU`); a normal exit and starting Explorer are blocked in this mode. Always keep a recovery
  path available (`tools\Restore-Explorer.ps1`, Task Manager or the "Restore desktop" button). Real entering shell
  mode and restoring `explorer.exe` are not performed in automated tests — only the server and interface logic in
  test mode (`XBOX_SYSTEM_TWEAKS_OFF=1`) is verified, without changing the registry or processes. The author is not
  responsible for an inability to sign in due to third-party registry changes.
- **Game Bar guard** changes four Game Bar / Game DVR values for the current user only (`HKCU`) and only while
  the launcher is running. Original values are stored in `gamebar-guard.json` and restored on normal exit, restart or
  when the toggle is turned off. If the launcher crashes (killed process, power loss), the values may remain changed
  until the next launcher start/exit; if the launcher is never started again, delete `gamebar-guard.json` and restore
  the values manually or turn the toggle on and off again. The absence of the `ms-gamingoverlay` notification depends
  on the Windows version and installed Game Bar components; automated tests do not launch the real Fortnite or
  check the system notification (only the guard logic on a registry mock and the toggle in the interface are
  verified).
- **Auto-start, shell mode, power and links** use standard Windows facilities; antivirus or Defender SmartScreen may
  warn about an unknown publisher `.exe` (the build is not signed with a certificate) — this is expected for a
  locally built app.
- **Testing:** the project has been verified on Windows 11 (build 22621), 1920×1080 and 2560×1440, from source and
  packaged (`npm test` and `npm run test:packaged`; the first-run wizard and the profile picker are additionally
  covered by `npm run test:onboarding` and `npm run test:profile`, plus `npm run test:i18n` and
  `node tests/quick-music.js`). Launching the real Fortnite depends
  on the installed Epic Games Launcher and anti-cheat and was not performed in automated tests; a live DualShock 4 is
  replaced by synthetic DS4 events in automated tests (the raw HID bridge is verified separately by its built-in
  self-test). Really entering shell mode (closing `explorer.exe` and rebooting) and real Wi-Fi/Bluetooth connections
  were not performed in automated tests — the logic was verified in test mode `XBOX_SYSTEM_TWEAKS_OFF=1`, while
  reading the network and Bluetooth device lists was real. Tests check only the Epic/Steam games actually installed
  on the test machine (Fortnite and Dota 2) and temporary local entries; on a computer without installed games the
  Fortnite/Dota 2 presence checks will not pass without adjusting the test expectations.
