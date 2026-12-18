'use strict';

/* Localization for the main process. Uses the same dictionary as the renderer. */
const DICT = require('../renderer/js/i18n-en.js');

let lang = 'en';

function format(value, args) {
  if (!args || !args.length) return value;
  return String(value).replace(/\{(\d+)\}/g, (m, i) => (args[Number(i)] == null ? m : String(args[Number(i)])));
}

function t(key, args) {
  if (key == null) return key;
  const src = String(key);
  if (lang !== 'ru') {
    const translated = DICT[src];
    if (typeof translated === 'string') return format(translated, args);
  }
  return format(src, args);
}

function T(first, ...rest) {
  if (Array.isArray(first) && first.raw) {
    let key = first[0];
    for (let i = 1; i < first.length; i++) key += `{${i - 1}}${first[i]}`;
    return t(key, rest);
  }
  return t(first, rest);
}

module.exports = {
  t,
  T,
  setLang(next) { lang = next === 'ru' ? 'ru' : 'en'; return lang; },
  getLang() { return lang; },
};
