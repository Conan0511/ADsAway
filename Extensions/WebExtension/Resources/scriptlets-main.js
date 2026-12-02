/**
 * ADsAway MAIN-World Scriptlets Engine
 * Runs at document_start in the page context (inspired by AdGuard Scriptlets & uBlock Origin).
 * Handles anti-adblock defusal, popunder interception, and YouTube mobile/desktop ad cleanup.
 */
(() => {
  'use strict';
  if (window.__adsAwayMainLoaded) return;
  Object.defineProperty(window, '__adsAwayMainLoaded', { value: true, configurable: false });

  const host = (window.location && window.location.hostname || '').toLowerCase();

  function safeDefineConstant(prop, value) {
    try {
      Object.defineProperty(window, prop, {
        get: () => value,
        set: () => {},
        configurable: true,
      });
    } catch {
      // Property may already be non-configurable on some sites.
    }
  }

  // 1. Anti-Adblock Defuser (neutralizes common AdBlock detection traps)
  function defuseAntiAdblock() {
    safeDefineConstant('canRunAds', true);
    safeDefineConstant('canRunAdvertise', true);
    safeDefineConstant('isAdBlockActive', false);
    safeDefineConstant('adblock', false);
    safeDefineConstant('adBlockDetected', false);
    safeDefineConstant('noAdBlock', true);

    const noopFab = function () {
      this.onDetected = () => this;
      this.onNotDetected = (fn) => {
        if (typeof fn === 'function') {
          try { setTimeout(fn, 1); } catch {}
        }
        return this;
      };
      this.on = (detected, fn) => (!detected ? this.onNotDetected(fn) : this);
      this.check = () => false;
      this.emitEvent = () => this;
      this.clearEvent = () => this;
      this.setOption = () => this;
    };

    try {
      const fabInstance = new noopFab();
      if (!window.fuckAdBlock) safeDefineConstant('fuckAdBlock', fabInstance);
      if (!window.blockAdBlock) safeDefineConstant('blockAdBlock', fabInstance);
      if (!window.sniffAdBlock) safeDefineConstant('sniffAdBlock', fabInstance);
      if (!window.FuckAdBlock) safeDefineConstant('FuckAdBlock', noopFab);
      if (!window.BlockAdBlock) safeDefineConstant('BlockAdBlock', noopFab);
    } catch {
      // Ignore if site freezes window.
    }
  }

  // 2. Popunder & Malicious Ad Redirect Blocker
  function blockPopunders() {
    const POP_DOMAINS = /(popads|popcash|propellerads|monetag|exoclick|adsterra|hilltopads|clickadu|admaven|popmyads|trafficjunky|juicyads|realsrv|onclasrv|oclasrv|highperformanceformat|topcreativeformat)\./i;
    const origOpen = window.open;
    if (typeof origOpen !== 'function') return;

    try {
      window.open = function (url, target, features) {
        const strUrl = typeof url === 'string' ? url : String(url || '');
        if (POP_DOMAINS.test(strUrl)) {
          window.postMessage({ source: 'adsaway-main', type: 'BLOCKED_EVENT', count: 1 }, '*');
          return null;
        }
        // Block sneaky background/zero-size popunder attempts
        if (typeof features === 'string' && /width\s*=\s*[01]\b|height\s*=\s*[01]\b/i.test(features)) {
          window.postMessage({ source: 'adsaway-main', type: 'BLOCKED_EVENT', count: 1 }, '*');
          return null;
        }
        return origOpen.apply(this, arguments);
      };
    } catch {
      // Ignore if window.open is read-only.
    }
  }

  // 3. YouTube Mobile & Desktop Ad Cleaner / Pruner (Inspired by uBO & wBlock)
  function initYouTubeCleaner() {
    const isYouTube = host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be';
    if (!isYouTube) return;

    const pruneAdKeys = (obj) => {
      if (!obj || typeof obj !== 'object') return obj;
      let pruned = 0;
      for (const key of ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams']) {
        if (key in obj) {
          delete obj[key];
          pruned++;
        }
      }
      if (pruned > 0) {
        window.postMessage({ source: 'adsaway-main', type: 'BLOCKED_EVENT', count: pruned }, '*');
      }
      return obj;
    };

    // Prune YouTube player API JSON payloads (works on m.youtube.com & youtube.com)
    const origParse = JSON.parse;
    try {
      JSON.parse = function () {
        const result = origParse.apply(this, arguments);
        if (result && typeof result === 'object' && ('adPlacements' in result || 'playerAds' in result || 'adSlots' in result)) {
          pruneAdKeys(result);
        }
        return result;
      };
    } catch {}

    const origResponseJson = Response.prototype.json;
    try {
      Response.prototype.json = function () {
        return origResponseJson.apply(this, arguments).then((data) => pruneAdKeys(data));
      };
    } catch {}

    // Fallback live player ad skipper for pre-cached / mid-roll ad segments
    const skipAdsIfPresent = () => {
      const player = document.querySelector('.html5-video-player');
      if (!player) return;

      const isAdShowing =
        player.classList.contains('ad-showing') ||
        player.classList.contains('ad-interrupting');

      if (isAdShowing) {
        const video = player.querySelector('video');
        if (video && Number.isFinite(video.duration) && video.duration > 0) {
          video.muted = true;
          video.currentTime = video.duration;
        }
        const skipSelectors = [
          '.ytp-skip-ad-button',
          '.ytp-ad-skip-button',
          '.ytp-ad-skip-button-modern',
          'button.ytp-ad-skip-button-modern',
        ];
        for (const sel of skipSelectors) {
          const btn = document.querySelector(sel);
          if (btn && typeof btn.click === 'function') {
            btn.click();
            window.postMessage({ source: 'adsaway-main', type: 'BLOCKED_EVENT', count: 1 }, '*');
            break;
          }
        }
      }

      // Close static overlay banners on video player
      document.querySelectorAll('.ytp-ad-overlay-close-button').forEach((btn) => {
        if (typeof btn.click === 'function') btn.click();
      });
    };

    const observer = new MutationObserver(skipAdsIfPresent);
    const startObserver = () => {
      if (document.documentElement) {
        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class'],
        });
      }
      skipAdsIfPresent();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObserver, { once: true });
    } else {
      startObserver();
    }
  }

  defuseAntiAdblock();
  blockPopunders();
  initYouTubeCleaner();
})();
