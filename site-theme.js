/**
 * Site-wide Light / Dark theme helper for sryimnoob.com
 * - Persists explicit choice in localStorage ('site_theme': 'light' | 'dark').
 * - Falls back to OS prefers-color-scheme when unset.
 * - Syncs across open tabs and dispatches 'themechange' on window.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'site_theme';
  var listeners = [];

  function normalizeTheme(raw) {
    if (!raw) return null;
    var s = String(raw).trim().toLowerCase();
    return s === 'dark' || s === 'light' ? s : null;
  }

  function systemTheme() {
    if (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }

  function readSaved() {
    try {
      return normalizeTheme(global.localStorage.getItem(STORAGE_KEY));
    } catch (_) {
      return null;
    }
  }

  var explicitTheme = readSaved();

  function getTheme() {
    return explicitTheme || systemTheme();
  }

  function applyTheme(theme) {
    var root = global.document && global.document.documentElement;
    if (!root) return;
    if (explicitTheme) {
      root.classList.toggle('dark', theme === 'dark');
      root.classList.toggle('light', theme === 'light');
    } else {
      root.classList.remove('dark', 'light');
    }
  }

  function notify(theme) {
    applyTheme(theme);
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](theme); } catch (_) {}
    }
    try {
      global.dispatchEvent(new CustomEvent('themechange', { detail: { theme: theme } }));
    } catch (_) {}
  }

  function setTheme(theme) {
    var next = normalizeTheme(theme);
    explicitTheme = next;
    try {
      if (next) global.localStorage.setItem(STORAGE_KEY, next);
      else global.localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
    notify(getTheme());
    return getTheme();
  }

  function toggleTheme() {
    return setTheme(getTheme() === 'dark' ? 'light' : 'dark');
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  applyTheme(getTheme());

  global.addEventListener('storage', function (e) {
    if (e.key === STORAGE_KEY) {
      explicitTheme = normalizeTheme(e.newValue);
      notify(getTheme());
    }
  });

  if (global.matchMedia) {
    var mq = global.matchMedia('(prefers-color-scheme: dark)');
    var onMq = function () {
      if (!explicitTheme) notify(getTheme());
    };
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  }

  global.SiteTheme = {
    STORAGE_KEY: STORAGE_KEY,
    getTheme: getTheme,
    setTheme: setTheme,
    toggleTheme: toggleTheme,
    onChange: onChange
  };
})(window);
