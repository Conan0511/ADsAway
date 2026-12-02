/* global browser, chrome */
(() => {
  'use strict';
  const ext = typeof browser !== 'undefined' ? browser : chrome;

  let isPaused = false;
  let isPrivate = false;
  let zapperActive = false;
  let zapperOverlay = null;
  let highlightedEl = null;

  const TRACKING_PARAMS = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'utm_id', 'utm_reader', 'utm_name', 'fbclid', 'gclid', 'gbraid', 'wbraid',
    'dclid', 'msclkid', 'yclid', 'mc_cid', 'mc_eid', 'igshid', 'igsh',
    '_hsenc', '_hsmi', 'hsCtaTracking', 'vero_id', 'oly_anon_id', 'oly_enc_id',
    'mkt_tok', 'spm', 'ref_src', 'ref_url',
  ]);

  const SPONSORED_LABEL_RE = /^(sponsored|advertisement|promoted by taboola|recommended by outbrain|paid content|ad choices)$/i;

  function reportBlocked(count = 0, paramsStripped = 0) {
    if (count <= 0 && paramsStripped <= 0) return;
    try {
      ext.runtime.sendMessage({ type: 'REPORT_BLOCKED', count, paramsStripped });
    } catch {
      // Extension context may be invalidated during navigation.
    }
  }

  // Fallback MAIN-world scriptlet injection for iOS 15.x (before Safari 16.4 world: "MAIN")
  function ensureMainScriptletsInjected() {
    if (isPaused) return;
    try {
      const scriptUrl = ext.runtime.getURL('scriptlets-main.js');
      const script = document.createElement('script');
      script.src = scriptUrl;
      script.async = false;
      script.onload = () => script.remove();
      script.onerror = () => script.remove();
      (document.head || document.documentElement).appendChild(script);
    } catch {
      // Strict CSP may block fallback injection; Safari 16.4+ already injects via world: MAIN.
    }
  }

  // Strip URL tracking parameters cleanly in-place without reloading the page
  function stripUrlTrackingParams() {
    if (isPaused || window.top !== window) return;
    try {
      const url = new URL(window.location.href);
      let removed = 0;
      for (const key of [...url.searchParams.keys()]) {
        if (TRACKING_PARAMS.has(key.toLowerCase())) {
          url.searchParams.delete(key);
          removed++;
        }
      }
      if (removed > 0) {
        window.history.replaceState(window.history.state, '', url.toString());
        reportBlocked(0, removed);
      }
    } catch {
      // Ignore on restricted origins or history errors.
    }
  }

  // Procedural cosmetic cleaner (:has-text, collapsed ad containers, cookie-wall scroll unlock)
  function runProceduralCleanup() {
    if (isPaused || !document.body) return;
    let hiddenCount = 0;

    // 1. Hide native-ad / sponsored cards labeled with exact Sponsored/Advertisement markers
    const labelCandidates = document.querySelectorAll(
      'span, div, p, small, a, label, figcaption'
    );
    for (const el of labelCandidates) {
      if (el.dataset.adsawayChecked) continue;
      el.dataset.adsawayChecked = '1';
      if (el.children.length > 0) continue;
      const text = (el.textContent || '').trim();
      if (!text || text.length > 40) continue;
      if (SPONSORED_LABEL_RE.test(text)) {
        const container =
          el.closest(
            'article, [class*="ad-"], [class*="Ad"], [class*="sponsored"], [class*="promoted"], [data-testid*="ad"], aside'
          ) || el.parentElement;
        if (container && container !== document.body && container !== document.documentElement) {
          if (container.style.display !== 'none') {
            container.style.setProperty('display', 'none', 'important');
            hiddenCount++;
          }
        }
      }
    }

    // 2. Unlock page scrolling when a hidden cookie-consent overlay locked overflow
    const htmlStyle = window.getComputedStyle(document.documentElement);
    const bodyStyle = window.getComputedStyle(document.body);
    const hasBlockedCmp = Boolean(
      document.querySelector(
        '#onetrust-consent-sdk, #CybotCookiebotDialog, #qc-cmp2-container, #didomi-host, .fc-consent-root, .sp_message_container'
      )
    );
    if (hasBlockedCmp) {
      if (htmlStyle.overflow === 'hidden' || htmlStyle.overflowY === 'hidden') {
        document.documentElement.style.setProperty('overflow', 'auto', 'important');
      }
      if (bodyStyle.overflow === 'hidden' || bodyStyle.overflowY === 'hidden') {
        document.body.style.setProperty('overflow', 'auto', 'important');
      }
    }

    if (hiddenCount > 0) {
      reportBlocked(hiddenCount, 0);
    }
  }

  // Generate a compact, safe CSS selector for the Mobile Touch Element Zapper
  function buildCssSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(el.id)) {
      return `#${el.id}`;
    }
    const tag = el.tagName.toLowerCase();
    const classes = [...el.classList]
      .filter((c) => /^[A-Za-z_][A-Za-z0-9_-]{1,40}$/.test(c))
      .slice(0, 2);
    if (classes.length > 0) {
      return `${tag}.${classes.join('.')}`;
    }
    return tag;
  }

  function stopElementZapper() {
    zapperActive = false;
    if (highlightedEl) {
      highlightedEl.style.outline = '';
      highlightedEl = null;
    }
    if (zapperOverlay) {
      zapperOverlay.remove();
      zapperOverlay = null;
    }
    document.removeEventListener('pointermove', onZapperMove, true);
    document.removeEventListener('click', onZapperClick, true);
  }

  function onZapperMove(e) {
    if (!zapperActive) return;
    if (zapperOverlay && zapperOverlay.contains(e.target)) return;
    if (highlightedEl && highlightedEl !== e.target) {
      highlightedEl.style.outline = '';
    }
    highlightedEl = e.target;
    if (highlightedEl && highlightedEl.style) {
      highlightedEl.style.outline = '2px solid #626BF0';
    }
  }

  function onZapperClick(e) {
    if (!zapperActive) return;
    if (zapperOverlay && zapperOverlay.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target = e.target;
    if (target && target !== document.body && target !== document.documentElement) {
      target.style.outline = '';
      target.style.setProperty('display', 'none', 'important');
      reportBlocked(1, 0);

      const selector = buildCssSelector(target);
      const host = window.location.hostname.toLowerCase().replace(/^www\./, '');
      if (selector && !isPrivate) {
        ext.runtime.sendMessage({
          type: 'SAVE_ZAPPED_SELECTOR',
          host,
          selector,
          isPrivate,
        });
      }
    }
    stopElementZapper();
  }

  function startElementZapper() {
    if (zapperActive || window.top !== window) return;
    zapperActive = true;

    zapperOverlay = document.createElement('div');
    zapperOverlay.style.cssText = [
      'position:fixed',
      'top:12px',
      'left:50%',
      'transform:translateX(-50%)',
      'z-index:2147483647',
      'background:rgba(18,22,48,0.95)',
      'color:#ffffff',
      'font:600 13px -apple-system,BlinkMacSystemFont,sans-serif',
      'padding:10px 16px',
      'border-radius:999px',
      'box-shadow:0 8px 24px rgba(0,0,0,0.35)',
      'display:flex',
      'align-items:center',
      'gap:10px',
    ].join(';');

    const label = document.createElement('span');
    label.textContent = isPrivate
      ? 'Tap an element to hide (Private — session only)'
      : 'Tap any banner or overlay to zap it';

    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.cssText = [
      'background:#626BF0',
      'color:#fff',
      'border:none',
      'border-radius:999px',
      'padding:4px 10px',
      'font:600 12px -apple-system,sans-serif',
      'cursor:pointer',
    ].join(';');
    cancelBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      stopElementZapper();
    });

    zapperOverlay.append(label, cancelBtn);
    document.documentElement.appendChild(zapperOverlay);

    document.addEventListener('pointermove', onZapperMove, true);
    document.addEventListener('click', onZapperClick, true);
  }

  // Receive events from scriptlets-main.js
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'adsaway-main') return;
    if (event.data.type === 'BLOCKED_EVENT') {
      reportBlocked(event.data.count || 1, 0);
    }
  });

  // Listen for popup commands (Element Zapper)
  ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === 'START_ELEMENT_ZAPPER') {
      startElementZapper();
      sendResponse({ ok: true });
    }
  });

  // Initialize cleanly with background state
  ext.runtime
    .sendMessage({ type: 'CONTENT_INIT', url: window.location.href })
    .then((state) => {
      isPaused = Boolean(state && state.paused);
      isPrivate = Boolean(state && state.isPrivate);
      if (isPaused) return;

      ensureMainScriptletsInjected();
      stripUrlTrackingParams();

      let scheduled = false;
      const scheduleCleanup = () => {
        if (scheduled) return;
        scheduled = true;
        setTimeout(() => {
          scheduled = false;
          runProceduralCleanup();
        }, 250);
      };

      const start = () => {
        runProceduralCleanup();
        if (document.body) {
          const observer = new MutationObserver(scheduleCleanup);
          observer.observe(document.body, { childList: true, subtree: true });
        }
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
      } else {
        start();
      }
    })
    .catch(() => {
      // Proceed with safe defaults if background is still waking up
      stripUrlTrackingParams();
    });
})();
