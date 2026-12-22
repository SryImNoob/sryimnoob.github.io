/**
 * Site-wide EN / ZH bilingual helper for sryimnoob.com
 * - Auto-detects language from URL (?lang=en|zh), saved localStorage ('site_lang'), or browser locale.
 * - Persists user selection across all pages on the origin and syncs across open tabs.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'site_lang';
  var listeners = [];

  function normalizeLang(raw) {
    if (!raw) return null;
    var s = String(raw).trim().toLowerCase();
    if (s === 'zh' || s === 'cn' || s.indexOf('zh-') === 0 || s.indexOf('zh_') === 0) return 'zh';
    if (s === 'en' || s.indexOf('en-') === 0 || s.indexOf('en_') === 0) return 'en';
    return null;
  }

  function detectLang() {
    try {
      var params = new URLSearchParams(global.location.search);
      var fromUrl = normalizeLang(params.get('lang'));
      if (fromUrl) {
        try { global.localStorage.setItem(STORAGE_KEY, fromUrl); } catch (_) {}
        return fromUrl;
      }
    } catch (_) {}

    try {
      var saved = normalizeLang(global.localStorage.getItem(STORAGE_KEY));
      if (saved) return saved;
    } catch (_) {}

    var navList = (global.navigator && global.navigator.languages && global.navigator.languages.length)
      ? global.navigator.languages
      : [global.navigator && (global.navigator.language || global.navigator.userLanguage) || 'en'];

    for (var i = 0; i < navList.length; i++) {
      var detected = normalizeLang(navList[i]);
      if (detected) return detected;
    }
    return 'en';
  }

  var currentLang = detectLang();

  function applyDocLang(lang) {
    if (global.document && global.document.documentElement) {
      global.document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    }
  }
  applyDocLang(currentLang);

  function notify(lang) {
    applyDocLang(lang);
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](lang); } catch (_) {}
    }
  }

  function setLang(lang) {
    var next = normalizeLang(lang) || 'en';
    currentLang = next;
    try { global.localStorage.setItem(STORAGE_KEY, next); } catch (_) {}
    notify(next);
    return next;
  }

  function toggleLang() {
    return setLang(currentLang === 'zh' ? 'en' : 'zh');
  }

  function getLang() {
    return currentLang;
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  // Sync language instantaneously across open tabs on sryimnoob.com
  global.addEventListener('storage', function (e) {
    if (e.key === STORAGE_KEY) {
      var synced = normalizeLang(e.newValue);
      if (synced && synced !== currentLang) {
        currentLang = synced;
        notify(synced);
      }
    }
  });

  global.SiteI18n = {
    STORAGE_KEY: STORAGE_KEY,
    getLang: getLang,
    setLang: setLang,
    toggleLang: toggleLang,
    onChange: onChange
  };
})(window);
