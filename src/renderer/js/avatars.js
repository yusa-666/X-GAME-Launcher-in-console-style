/* Built-in gamerpics rendered as inline SVG. */
(function () {
  const ACCENTS = ['#9bf00b', '#4cc9f0', '#ff7a18', '#c77dff', '#ef476f', '#ffd60a', '#2ec4b6', '#f77f00'];

  const SHAPES = {
    astro: `<path fill="#acd3ea" d="M5 64q3-19 27-19t27 19"/><rect x="5" y="24" width="54" height="16" rx="5" fill="#254971"/><circle cx="32" cy="31" r="24" fill="#e7f7ff"/><rect x="11" y="15" width="42" height="32" rx="15" fill="#142843"/><rect x="14" y="18" width="36" height="26" rx="12" fill="#ff9020"/><path fill="#b43517" d="M15 36l12-6 6 4 10-5 7 3q-1 12-12 12H26q-8 0-11-8"/><path d="M19 28q1-6 10-6" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/><path stroke="#ee5a20" stroke-width="3" d="M27 50h10"/>`,
    cat: `<path d="M11 37V13l13 8q8-3 16 0l13-8v24q0 16-21 16T11 37" fill="#201c39"/><path d="M9 34C7 2 57 2 55 34" fill="none" stroke="#ffce37" stroke-width="4"/><rect x="5" y="28" width="9" height="17" rx="4" fill="#ffac00"/><rect x="50" y="28" width="9" height="17" rx="4" fill="#ffac00"/><path d="M19 31l9 3q-7 9-9-3m26 0-9 3q7 9 9-3" fill="#78ffe1"/><path fill="#ff859e" d="M29 40h6l-3 3z"/>`,
    robot: `<path stroke="#dff7ff" stroke-width="3" d="M32 9v10"/><circle cx="32" cy="9" r="4" fill="#ff5653"/><rect x="4" y="27" width="56" height="15" rx="5" fill="#81bbff"/><rect x="9" y="16" width="46" height="37" rx="14" fill="#effcff"/><rect x="13" y="21" width="38" height="26" rx="11" fill="#10163a"/><path d="M22 29v6m20-6v6m-13 4q3 3 6 0" stroke="#55fff8" stroke-linecap="round" stroke-width="4"/>`,
    panda: `<g fill="#181831"><circle cx="15" cy="16" r="10"/><circle cx="49" cy="16" r="10"/></g><ellipse cx="32" cy="34" rx="26" ry="22" fill="#fff9e9"/><g fill="#22213a"><ellipse cx="20" cy="32" rx="7" ry="9" transform="rotate(25 20 32)"/><ellipse cx="44" cy="32" rx="7" ry="9" transform="rotate(-25 44 32)"/><path d="M27 40q5-3 10 0-5 10-10 0"/></g><g fill="white"><circle cx="22" cy="30" r="2"/><circle cx="42" cy="30" r="2"/></g>`,
    planet: `<circle cx="32" cy="32" r="19" fill="#ff9256"/><path d="M14 27l28-11 5 4-34 13zm4 18 33-14q-2 24-28 18" fill="#e44956"/><path d="M14 32C-16 58 65 23 48 22" fill="none" stroke="#fff2a4" stroke-width="4"/><path fill="white" d="M12 8l2 5 5 2-5 2-2 5-2-5-5-2 5-2zm37 35 2 4 4 2-4 1-2 5-1-5-5-1 5-2z"/>`,
    ninja: `<circle cx="32" cy="34" r="24" fill="#151930"/><path fill="#ed384b" d="M9 24Q32 17 54 23l2 7Q32 24 8 31zM48 21l6-15 3 10 7-2-10 12z"/><path fill="#ffbf83" d="M13 32Q32 28 51 32L45 43H19Z"/><path fill="#13142b" d="M19 33l10 4q-10 7-10-4m26 0-10 4q10 7 10-4"/>`,
    owl: `<path fill="#64329c" d="M7 11l14 8q11-4 22 0l14-8-3 31Q32 72 10 42z"/><g fill="#fff1ca"><circle cx="22" cy="31" r="11"/><circle cx="42" cy="31" r="11"/></g><g fill="#241a4f"><circle cx="24" cy="31" r="6"/><circle cx="40" cy="31" r="6"/></g><path fill="#ffaf23" d="M27 40l5-4 5 4-5 8z"/>`,
    racer: `<path d="M8 42Q6 9 31 9q21 0 23 21l5 16-37 9z" fill="#ffdc36"/><path fill="#151737" d="M23 23h30l4 13H29q-9-4-6-13"/><path fill="#57e7fc" d="M31 25h20l-11 8H30z"/><path fill="#ee4933" d="M8 32l17 10 30-3 2 4-35 6-14-9z"/><circle cx="21" cy="29" r="5" fill="#25283b"/>`,
    orb: '<circle cx="32" cy="32" r="21" fill="url(#g)" opacity=".9"/><circle cx="32" cy="32" r="21" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2"/><path d="M13 28c6-10 22-15 36-6" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="4" stroke-linecap="round"/><ellipse cx="25" cy="24" rx="8" ry="4.5" fill="rgba(255,255,255,.55)" transform="rotate(-25 25 24)"/>',
    fox: '<path d="M12 14 22 22 18 8 30 18 34 18 46 8 42 22 52 14 50 36 42 48 32 54 22 48 14 36Z" fill="#ff9a4d"/><path d="M14 14 22 22 18 8Z M50 14 46 8 42 22Z" fill="#ffe0c2"/><path d="M20 38c6 6 18 6 24 0-2 8-8 14-12 14s-10-6-12-14Z" fill="#fff3e6"/><circle cx="25" cy="34" r="2.6" fill="#1c1408"/><circle cx="39" cy="34" r="2.6" fill="#1c1408"/><ellipse cx="32" cy="43" rx="4" ry="3" fill="#20140a"/>',
    ghost: '<path d="M32 9c-12 0-19 9-19 21v22l6-5 6 5 7-5 7 5 6-5 6 5V30c0-12-7-21-19-21Z" fill="#f4f7f2"/><circle cx="25" cy="30" r="3.4" fill="#16210f"/><circle cx="39" cy="30" r="3.4" fill="#16210f"/><ellipse cx="32" cy="40" rx="4" ry="5" fill="#16210f"/><circle cx="18" cy="38" r="2.5" fill="var(--accent)" opacity=".7"/><circle cx="46" cy="38" r="2.5" fill="var(--accent)" opacity=".7"/>',
    bolt: '<path d="M36 6 16 36h13l-3 22 22-32H35l1-20Z" fill="url(#g)" stroke="rgba(255,255,255,.65)" stroke-width="2" stroke-linejoin="round"/><path d="M34 14 24 30h8l-2 12" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2.4" stroke-linecap="round"/>',
    crown: '<path d="M10 46 13 20l11 10 8-16 8 16 11-10 3 26Z" fill="url(#g)" stroke="rgba(255,255,255,.6)" stroke-width="2" stroke-linejoin="round"/><rect x="10" y="46" width="44" height="8" rx="3" fill="rgba(255,255,255,.75)"/><circle cx="32" cy="24" r="3.4" fill="#fff"/><circle cx="18" cy="34" r="2.6" fill="#fff"/><circle cx="46" cy="34" r="2.6" fill="#fff"/>',
    leaf: '<path d="M52 12C28 12 14 24 14 42c0 4 1 7 3 10 3-16 12-26 28-30-12 8-19 18-22 31 6 2 12 2 17-1 12-6 16-24 12-40Z" fill="url(#g)" stroke="rgba(255,255,255,.55)" stroke-width="2" stroke-linejoin="round"/><path d="M18 52c4-14 14-24 28-30" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="2.4" stroke-linecap="round"/>',
    star: '<path d="m32 7 7.4 15.6 17 2.2-12.4 11.8 3.1 16.9L32 45.2 16.9 53.5 20 36.6 7.6 24.8l17-2.2L32 7Z" fill="url(#g)" stroke="rgba(255,255,255,.65)" stroke-width="2" stroke-linejoin="round"/><circle cx="27" cy="30" r="2.2" fill="#16210f"/><circle cx="37" cy="30" r="2.2" fill="#16210f"/><path d="M27 36c3 2.6 7 2.6 10 0" fill="none" stroke="#16210f" stroke-width="2.2" stroke-linecap="round"/>',
    wave: '<circle cx="32" cy="26" r="14" fill="url(#g)" stroke="rgba(255,255,255,.6)" stroke-width="2"/><path d="M4 44c8-6 14-6 22 0s14 6 22 0 12-4 16-1v13H4V44Z" fill="rgba(255,255,255,.22)"/><path d="M4 48c8-6 14-6 22 0s14 6 22 0 12-4 16-1" fill="none" stroke="rgba(255,255,255,.8)" stroke-width="2.6" stroke-linecap="round"/><path d="M4 54c8-6 14-6 22 0s14 6 22 0 12-4 16-1" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/>'
  };

  const LABELS = {
    astro: T("Космонавт"), cat: T("Кот в наушниках"), robot: T("Робот"), panda: T("Панда"),
    planet: T("Сатурн"), ninja: T("Ниндзя"), owl: T("Сова"), racer: T("Гонщик"),
    orb: T("Сфера"), fox: T("Лис"), ghost: T("Призрак"), bolt: T("Молния"),
    crown: T("Корона"), leaf: T("Лист"), star: T("Звезда"), wave: T("Волна")
  };

  const colors = { astro: '#16a7ee', cat: '#ef598c', robot: '#4165ff', panda: '#41d2a3', planet: '#5733c7', ninja: '#e83632', owl: '#ec92fc', racer: '#009cca' };
  function render(id, accent, cls = '') {
    const shape = SHAPES[id] || SHAPES.orb;
    const a = /^#[0-9a-fA-F]{6}$/.test(accent || '') ? accent : '#9bf00b';
    const gid = `avg-${Math.random().toString(36).slice(2, 8)}`;
    return `<span class="avatar ${cls}" style="--accent:${a};--av-a:${a}">` +
    `<svg viewBox="0 0 64 64" aria-hidden="true">` +
    `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".92"/><stop offset="1" stop-color="${a}"/></linearGradient>` +
    `<radialGradient id="${gid}-bg" cx="30%" cy="20%" r="95%"><stop offset="0" stop-color="${a}" stop-opacity=".55"/><stop offset=".55" stop-color="#14210f"/><stop offset="1" stop-color="#070c06"/></radialGradient></defs>` +
    `<rect width="64" height="64" rx="32" fill="url(#${gid}-bg)"/>` + (
    colors[id] ? `<circle cx="32" cy="32" r="32" fill="${colors[id]}" opacity=".9"/>` : '') +
    `<g>${shape.replace(/url\(#g\)/g, `url(#${gid})`)}</g>` +
    `</svg></span>`;
  }

  window.XB = window.XB || {};
  window.XB.avatars = { render, LABELS, ACCENTS, ids: Object.keys(SHAPES) };
})();