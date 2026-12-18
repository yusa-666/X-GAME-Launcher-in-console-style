/* X-GAME — runtime localization. Source strings are Russian; English comes from i18n-en.js. */
(function () {
  const XB = (window.XB = window.XB || {});
  const listeners = [];
  let lang = 'en';
  try {
    const stored = window.localStorage && localStorage.getItem('xpc.lang');
    if (stored === 'ru' || stored === 'en') lang = stored;
  } catch { /* ignore */ }
  if (document.documentElement) document.documentElement.lang = lang;

  function dict() {
    return window.XB_I18N_DICT || {};
  }

  function format(value, args) {
    if (!args || !args.length) return value;
    return String(value).replace(/\{(\d+)\}/g, (m, i) => (args[Number(i)] == null ? m : String(args[Number(i)])));
  }

  function t(key, args) {
    if (key == null) return key;
    const src = String(key);
    if (lang !== 'ru') {
      const translated = dict()[src];
      if (typeof translated === 'string') return format(translated, args);
    }
    return format(src, args);
  }

  // T('text') translates a plain string; T`total: ${n}` translates a template.
  function T(first, ...rest) {
    if (Array.isArray(first) && first.raw) {
      let key = first[0];
      for (let i = 1; i < first.length; i++) key += `{${i - 1}}${first[i]}`;
      return t(key, rest);
    }
    return t(first, rest);
  }

  XB.I18n = {
    t,
    T,
    get lang() { return lang; },
    setLang(next, opts) {
      const value = next === 'ru' ? 'ru' : 'en';
      if (value === lang) return lang;
      lang = value;
      if (document.documentElement) document.documentElement.lang = lang;
      try { localStorage.setItem('xpc.lang', lang); } catch { /* ignore */ }
      if (!opts || opts.notify !== false) listeners.forEach((fn) => { try { fn(lang); } catch (err) { console.error('[i18n]', err); } });
      return lang;
    },
    onChange(fn) {
      if (typeof fn === 'function') listeners.push(fn);
      return () => {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
    has(key) { return Object.prototype.hasOwnProperty.call(dict(), key); },
    dict,
    languages: [
      { id: 'ru', label: 'Русский' },
      { id: 'en', label: 'English' },
    ],
  };

  window.T = T;
})();
