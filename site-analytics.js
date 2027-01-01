// Shared opt-in analytics for the public site. Language-only routers omit this script.
(() => {
  'use strict';
  if (location.origin !== 'https://sryimnoob.com') return;

  const articleLang = document.currentScript.dataset.lang;
  const requested = new URLSearchParams(location.search).get('lang');
  // Article pages can also redirect directly to their sibling via ?lang=.
  if (articleLang && requested && requested.toLowerCase().startsWith(articleLang === 'en' ? 'zh' : 'en')) return;

  const id = 'G-57XEE2M1VG';
  const key = 'site_analytics';
  let loaded = false;

  function readChoice() {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function start() {
    window['ga-disable-' + id] = false;
    if (loaded) {
      window.gtag('consent', 'update', { analytics_storage: 'granted' });
      return;
    }
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    function gtag() { window.dataLayer.push(arguments); }
    window.gtag = gtag;
    gtag('consent', 'default', {
      analytics_storage: 'denied', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied'
    });
    gtag('consent', 'update', { analytics_storage: 'granted' });
    gtag('js', new Date());
    gtag('config', id, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      page_location: location.origin + location.pathname,
      page_referrer: document.referrer ? new URL(document.referrer).origin : ''
    });
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
    document.head.appendChild(script);
  }

  function stop() {
    window['ga-disable-' + id] = true;
    if (loaded) window.gtag('consent', 'update', { analytics_storage: 'denied' });
    try {
      for (const name of ['_ga', '_ga_' + id.slice(2)]) {
        document.cookie = name + '=; Max-Age=0; Path=/';
        document.cookie = name + '=; Max-Age=0; Path=/; Domain=' + location.hostname;
      }
    } catch (_) { /* Cookies are blocked. */ }
  }

  const settings = document.createElement('button');
  settings.type = 'button';
  settings.className = 'analytics-settings';
  settings.setAttribute('aria-controls', 'analytics-panel');
  document.querySelector('footer, #inspectorPanel').appendChild(settings);

  const panel = document.createElement('section');
  panel.id = 'analytics-panel';
  panel.setAttribute('aria-labelledby', 'analytics-title');
  panel.innerHTML = `
    <strong id="analytics-title"></strong>
    <p><span></span> <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer"></a></p>
    <div>
      <button type="button" value="denied"></button>
      <button type="button" value="granted"></button>
    </div>`;
  document.body.appendChild(panel);
  const [decline, accept] = panel.querySelectorAll('button');
  let choice;

  function translate() {
    const zh = (articleLang || document.documentElement.lang).startsWith('zh');
    const enabled = choice === 'granted';
    settings.textContent = zh ? '隐私设置' : 'Privacy settings';
    panel.lang = zh ? 'zh-CN' : 'en';
    panel.querySelector('strong').textContent = zh
      ? (enabled ? '访问统计已开启' : '允许访问统计吗？')
      : (enabled ? 'Analytics is on' : 'Allow analytics?');
    panel.querySelector('span').textContent = zh
      ? '我用 Google Analytics 的 Cookie 统计页面浏览量和访问来源。你可以随时在隐私设置中更改选择。'
      : 'I use Google Analytics cookies to see which pages people read and how they get here. Change your choice anytime in Privacy settings.';
    panel.querySelector('a').textContent = zh ? 'Google 如何使用数据' : 'How Google uses data';
    decline.textContent = zh ? (enabled ? '关闭统计' : '拒绝') : (enabled ? 'Turn off' : 'Decline');
    accept.textContent = zh ? (enabled ? '保持开启' : '允许统计') : (enabled ? 'Keep on' : 'Allow analytics');
  }

  function show(open) {
    panel.hidden = !open;
    settings.setAttribute('aria-expanded', String(open));
  }

  function apply(next) {
    const previous = choice;
    choice = next;
    if (choice !== previous) {
      if (choice === 'granted') start();
      else if (previous === 'granted') stop();
    }
    translate();
    show(!choice);
  }

  settings.addEventListener('keydown', event => event.stopPropagation());
  settings.addEventListener('click', () => {
    show(panel.hidden);
    if (!panel.hidden) decline.focus({ preventScroll: true });
  });
  panel.addEventListener('keydown', event => {
    // Keep keyboard interaction with the buttons out of GearCraft's shortcuts.
    event.stopPropagation();
    if (event.key === 'Escape') {
      show(false);
      settings.focus({ preventScroll: true });
    }
  });
  for (const button of [decline, accept]) {
    button.addEventListener('click', () => {
      try { localStorage.setItem(key, button.value); } catch (_) { /* This page only. */ }
      apply(button.value);
    });
  }
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(readChoice());
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && readChoice() !== choice) apply(readChoice());
  });
  if (window.SiteI18n) window.SiteI18n.onChange(translate);
  apply(readChoice());
})();
