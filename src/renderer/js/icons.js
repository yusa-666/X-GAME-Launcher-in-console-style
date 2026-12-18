/* Inline SVG icon set (no external fonts or network required). */
(function () {
  const stroke = (inner, vb = '0 0 24 24') =>
    `<svg class="ic" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const solid = (inner) =>
    `<svg class="ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${inner}</svg>`;

  const ICONS = {
    home: stroke('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>'),
    library: stroke('<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>'),
    search: stroke('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>'),
    settings: stroke('<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.7a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.3 9c.14.37.44.66.81.81.2.08.42.12.64.12H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.07Z"/>'),
    wifi: stroke('<path d="M2.5 9a15 15 0 0 1 19 0"/><path d="M5.5 12.5a10.5 10.5 0 0 1 13 0"/><path d="M8.5 16a6 6 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1.1" fill="currentColor" stroke="none"/>'),
    ethernet: stroke('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
    offline: stroke('<path d="M3 3l18 18"/><path d="M8.5 16a6 6 0 0 1 5-1.6M5.5 12.5a10.5 10.5 0 0 1 4-2.3M2.5 9a15 15 0 0 1 5.3-3.4M14 5.4A15 15 0 0 1 21.5 9M16.3 13.2c.9.6 1.7 1.3 2.4 2.1"/><circle cx="12" cy="19.5" r="1.1" fill="currentColor" stroke="none"/>'),
    bluetooth: stroke('<path d="m7 7 10 10-5 4V3l5 4L7 17"/>'),
    gamepad: stroke('<path d="M6.5 8h11a4 4 0 0 1 3.9 3.1l1 4.2a2.7 2.7 0 0 1-4.8 2.1L16 15H8l-1.6 2.4a2.7 2.7 0 0 1-4.8-2.1l1-4.2A4 4 0 0 1 6.5 8Z"/><path d="M8 10.8v3.4M6.3 12.5h3.4"/><circle cx="16" cy="11.4" r=".9" fill="currentColor" stroke="none"/><circle cx="18" cy="13.4" r=".9" fill="currentColor" stroke="none"/>'),
    battery: stroke('<rect x="2.5" y="8" width="17" height="8" rx="2"/><path d="M22 11v2"/><rect x="5" y="10.3" width="9" height="3.4" rx=".8" fill="currentColor" stroke="none"/>'),
    play: solid('<path d="M7 4.5v15l12.5-7.5L7 4.5Z"/>'),
    info: stroke('<circle cx="12" cy="12" r="9.2"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none"/>'),
    pin: stroke('<path d="M9 3h6l-1 6 3.5 3v2H6.5v-2L10 9 9 3Z"/><path d="M12 14v7"/>'),
    heart: stroke('<path d="M12 20.5S3.5 15.5 3.5 9.3A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 8.5 2.9c0 6.2-8.5 11.2-8.5 11.2Z"/>'),
    plus: stroke('<path d="M12 5v14M5 12h14"/>'),
    refresh: stroke('<path d="M20 11a8 8 0 0 0-14.9-3M4 5v4h4"/><path d="M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4"/>'),
    trash: stroke('<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>'),
    chevronRight: stroke('<path d="m9 5 7 7-7 7"/>'),
    chevronLeft: stroke('<path d="m15 5-7 7 7 7"/>'),
    chevronDown: stroke('<path d="m5 9 7 7 7-7"/>'),
    check: stroke('<path d="m4.5 12.5 5 5L19.5 6.5"/>'),
    x: stroke('<path d="M6 6l12 12M18 6 6 18"/>'),
    alert: stroke('<path d="M12 3.5 22 20H2L12 3.5Z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r=".9" fill="currentColor" stroke="none"/>'),
    monitor: stroke('<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>'),
    power: stroke('<path d="M12 3v8"/><path d="M6.3 6.8a8.5 8.5 0 1 0 11.4 0"/>'),
    moon: stroke('<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z"/>'),
    lock: stroke('<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
    logOut: stroke('<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4M18 12H9"/>'),
    restart: stroke('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
    desktop: stroke('<rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M8 20.5h8M12 16.5v4"/>'),
    volume: stroke('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5Z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>'),
    share: stroke('<circle cx="6" cy="12" r="2.5"/><circle cx="17.5" cy="5.5" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="m8.3 10.8 7-4M8.3 13.2l7 4"/>'),
    options: stroke('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    edit: stroke('<path d="M4 20h4l11-11-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>'),
    userPlus: stroke('<circle cx="10" cy="8" r="4"/><path d="M3 20a7 7 0 0 1 12.5-4.3"/><path d="M19 14v6M16 17h6"/>'),
    user: stroke('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    keyboard: stroke('<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7 14h10"/>'),
    sliders: stroke('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>'),
    shield: stroke('<path d="M12 3 4.5 6v6c0 4.4 3.2 7.7 7.5 9 4.3-1.3 7.5-4.6 7.5-9V6L12 3Z"/>'),
    cpu: stroke('<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/>'),
    palette: stroke('<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2.2-1 2.2-2 0-.8-.4-1.3-.4-2 0-1 .8-1.8 1.9-1.8H18a4 4 0 0 0 4-4C22 6.5 17.5 3 12 3Z"/><circle cx="7.8" cy="11" r="1.2" fill="currentColor" stroke="none"/><circle cx="10.5" cy="7.3" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor" stroke="none"/>'),
    globe: stroke('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>'),
    externalLink: stroke('<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5H5V5h5"/>'),
    arrowRight: stroke('<path d="M4 12h16M13 5l7 7-7 7"/>'),
    folder: stroke('<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>'),
    star: stroke('<path d="m12 3.2 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3.2Z"/>'),
    starFill: solid('<path d="m12 3.2 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3.2Z"/>'),
    heartFill: solid('<path d="M12 20.5S3.5 15.5 3.5 9.3A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 8.5 2.9c0 6.2-8.5 11.2-8.5 11.2Z"/>'),
    pinFill: solid('<path d="M9 3h6l-1 6 3.5 3v2H6.5v-2L10 9 9 3Z"/><path d="M12 14v7" stroke="currentColor" stroke-width="2" fill="none"/>'),
    download: stroke('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
    trophy: stroke('<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 5.5H4.5V7a4 4 0 0 0 4 4M16 5.5h3.5V7a4 4 0 0 1-4 4M12 13v4M8 20.5h8M9.5 17h5"/>'),
    bolt: stroke('<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>'),
    image: stroke('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m21 15-5-5L5 20"/>'),
    hardDrive: stroke('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 13h18M7 16h.01M10.5 16h.01"/>'),
    maximize: stroke('<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/>'),
    minimize: stroke('<path d="M5 12h14"/>'),
    windows: stroke('<path d="M3 5.5 10.5 4.5v7H3v-6ZM12.5 4.2 21 3v8.5h-8.5v-7.3ZM3 12.5h7.5v7L3 18.5v-6ZM12.5 12.5H21V21l-8.5-1.2v-7.3Z"/>'),
    tv: stroke('<rect x="2.5" y="5" width="19" height="12" rx="2"/><path d="M8 21h8"/>'),
    music: stroke('<path d="M9 18V5l10-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
    headset: stroke('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4" height="6" rx="1.6"/><rect x="17" y="13" width="4" height="6" rx="1.6"/>'),
    mouse: stroke('<rect x="6.5" y="2.8" width="11" height="18.4" rx="5.2"/><path d="M12 6.5v4"/><path d="M6.5 11.5h11"/>'),
    phone: stroke('<rect x="7" y="2.5" width="10" height="19" rx="2.4"/><path d="M10.8 18.3h2.4"/>'),
    dot: solid('<circle cx="12" cy="12" r="6"/>'),
  };

  // PlayStation controller glyphs (filled shapes, drawn to match the DS4 symbols).
  const GLYPHS = {
    cross: solid('<path d="M6.2 4.6 12 10.4l5.8-5.8 1.6 1.6L13.6 12l5.8 5.8-1.6 1.6L12 13.6l-5.8 5.8-1.6-1.6L10.4 12 4.6 6.2l1.6-1.6Z"/>'),
    circle: solid('<path fill-rule="evenodd" d="M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Zm0 2.6a6.2 6.2 0 1 1 0 12.4 6.2 6.2 0 0 1 0-12.4Z"/>'),
    square: solid('<path fill-rule="evenodd" d="M5.6 4.2h12.8c.8 0 1.4.6 1.4 1.4v12.8c0 .8-.6 1.4-1.4 1.4H5.6c-.8 0-1.4-.6-1.4-1.4V5.6c0-.8.6-1.4 1.4-1.4Zm1.9 2.9v9.8h9V7.1h-9Z"/>'),
    triangle: solid('<path fill-rule="evenodd" d="M12 3.6c.5 0 .9.3 1.2.8l8 13.9c.6 1-.2 2.2-1.3 2.2H4.1c-1.1 0-1.9-1.2-1.3-2.2l8-13.9c.3-.5.7-.8 1.2-.8Zm0 4.3L6.5 18h11L12 7.9Z"/>'),
    ps: '<svg class="ic ic-ps" viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="16.4" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="12" font-weight="800" font-style="italic" fill="currentColor">PS</text></svg>',
    share: stroke('<circle cx="6" cy="12" r="2.5"/><circle cx="17.5" cy="5.5" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="m8.3 10.8 7-4M8.3 13.2l7 4"/>'),
    options: stroke('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    touchpad: stroke('<rect x="4" y="4" width="16" height="16" rx="3"/>'),
    l1: '<span class="pill-glyph">L1</span>',
    r1: '<span class="pill-glyph">R1</span>',
    l2: '<span class="pill-glyph">L2</span>',
    r2: '<span class="pill-glyph">R2</span>',
    tabPrev: '<span class="pill-glyph">L1</span>',
    tabNext: '<span class="pill-glyph">R1</span>',
    dpad: stroke('<path d="M12 3v18M3 12h18"/><path d="m12 3-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>'),
  };

  function icon(name, cls = '') {
    const svg = ICONS[name] || ICONS.dot;
    if (!cls) return svg;
    return svg.replace('class="ic"', `class="ic ${cls}"`);
  }

  // XInput controller glyphs.
  const xboxBtn = (ch) =>
    `<svg class="ic ic-xbox" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.4" fill="currentColor"/><text x="12" y="16.1" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="11.2" font-weight="800" fill="#111512">${ch}</text></svg>`;
  const XBOX_GLYPHS = {
    cross: xboxBtn('A'),
    circle: xboxBtn('B'),
    square: xboxBtn('X'),
    triangle: xboxBtn('Y'),
    l1: '<span class="pill-glyph">LB</span>',
    r1: '<span class="pill-glyph">RB</span>',
    l2: '<span class="pill-glyph">LT</span>',
    r2: '<span class="pill-glyph">RT</span>',
    ps: '<span class="pill-glyph">Guide</span>',
    share: '<span class="pill-glyph">View</span>',
    options: '<span class="pill-glyph">Menu</span>',
    touchpad: '<span class="pill-glyph">View</span>',
    dpad: GLYPHS.dpad,
  };

  // Glyphs that have PlayStation, XInput and keyboard representations.
  // All three are rendered; CSS (body.input-keyboard / body.pad-xbox) shows the
  // active set, so hints switch instantly with the last used input device.
  const DUAL_GLYPHS = {
    cross: ['cross', 'cross', 'Enter'],
    circle: ['circle', 'circle', 'Esc'],
    square: ['square', 'square', 'F'],
    triangle: ['triangle', 'triangle', 'T'],
    l1: ['l1', 'l1', 'Q'],
    r1: ['r1', 'r1', 'E'],
    l2: ['l2', 'l2', ''],
    r2: ['r2', 'r2', ''],
    ps: ['ps', 'ps', 'G'],
    share: ['share', 'share', 'C'],
    options: ['options', 'options', 'F10'],
    touchpad: ['touchpad', 'touchpad', 'C'],
    dpad: ['dpad', 'dpad', 'WASD'],
    tabPrev: ['tabPrev', 'tabPrev', 'Q'],
    tabNext: ['tabNext', 'tabNext', 'E'],
  };

  function glyph(name) {
    const dual = DUAL_GLYPHS[name];
    if (dual) {
      const ps = GLYPHS[dual[0]] || '';
      const xb = XBOX_GLYPHS[dual[1]] || '';
      const pads = `<span class="g-pad g-pad-ps">${ps}</span><span class="g-pad g-pad-xbox">${xb}</span>`;
      if (!dual[2]) return `<span class="glyph-dual">${pads}</span>`;
      const key = `<span class="g-key"><span class="pill-glyph key-glyph">${dual[2]}</span></span>`;
      return `<span class="glyph-dual has-key">${pads}${key}</span>`;
    }
    return GLYPHS[name] || (ICONS[name] ? ICONS[name] : GLYPHS.circle);
  }

  window.XB = window.XB || {};
  window.XB.icon = icon;
  window.XB.glyph = glyph;
  window.XB.ICONS = ICONS;
})();
