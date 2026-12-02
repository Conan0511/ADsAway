/* global browser, chrome */
const ext = typeof browser !== 'undefined' ? browser : chrome;

// Ephemeral in-memory maps so Private Browsing data NEVER touches persistent disk storage.
const tabStats = new Map(); // tabId -> { blocked: number, paramsStripped: number, incognito: boolean }
const privatePausedTabs = new Set(); // tabId paused ephemerally during Private Browsing

function normalizeHost(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

async function registerMainWorldScriptlets() {
  if (!ext.scripting || typeof ext.scripting.registerContentScripts !== 'function') {
    return;
  }
  try {
    const existing = await ext.scripting.getRegisteredContentScripts({ ids: ['adsaway-main-scriptlets'] });
    if (existing && existing.length > 0) return;

    await ext.scripting.registerContentScripts([
      {
        id: 'adsaway-main-scriptlets',
        matches: ['http://*/*', 'https://*/*'],
        js: ['scriptlets-main.js'],
        runAt: 'document_start',
        allFrames: true,
        world: 'MAIN',
      },
    ]);
  } catch {
    // Safari < 16.4 falls back cleanly to content.js web_accessible_resources injection.
  }
}

async function getAllowlist() {
  let localList = [];
  try {
    const stored = await ext.storage.local.get(['allowlist']);
    if (Array.isArray(stored.allowlist)) {
      localList = stored.allowlist;
    }
  } catch {
    // Ignore storage read errors in restricted contexts.
  }

  // Merge with native iOS App Group allowlist if available
  try {
    const nativeResp = await ext.runtime.sendNativeMessage('application.id', { action: 'getConfig' });
    if (nativeResp && Array.isArray(nativeResp.allowlist)) {
      return [...new Set([...localList, ...nativeResp.allowlist])];
    }
  } catch {
    // Native messaging may be unavailable during desktop testing or unsigned sideloads.
  }

  return localList;
}

async function isTabPaused(tabId, url, isPrivate) {
  if (isPrivate && privatePausedTabs.has(tabId)) {
    return true;
  }
  const host = normalizeHost(url);
  if (!host) return false;
  const allowlist = await getAllowlist();
  return allowlist.some((d) => host === d || host.endsWith(`.${d}`));
}

async function updateBadge(tabId, count) {
  if (!ext.action || typeof ext.action.setBadgeText !== 'function') return;
  try {
    await ext.action.setBadgeText({ tabId, text: count > 0 ? String(Math.min(count, 999)) : '' });
    if (ext.action.setBadgeBackgroundColor) {
      await ext.action.setBadgeBackgroundColor({ tabId, color: '#626BF0' });
    }
  } catch {
    // Badge API is optional on some iOS Safari versions.
  }
}

// Register top-level listeners synchronously (required for Safari iOS non-persistent background)
ext.runtime.onInstalled.addListener(() => {
  registerMainWorldScriptlets();
});

if (ext.runtime.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    registerMainWorldScriptlets();
  });
}

// Immediately purge per-tab telemetry & ephemeral private pauses when a tab closes
ext.tabs.onRemoved.addListener((tabId) => {
  tabStats.delete(tabId);
  privatePausedTabs.delete(tabId);
});

ext.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    tabStats.set(tabId, {
      blocked: 0,
      paramsStripped: 0,
      incognito: Boolean(tab && tab.incognito),
    });
    updateBadge(tabId, 0);
  }
});

ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handle = async () => {
    const type = message && message.type;

    if (type === 'CONTENT_INIT') {
      const tabId = sender.tab ? sender.tab.id : -1;
      const isPrivate = Boolean(sender.tab && sender.tab.incognito);
      const url = (sender.tab && sender.tab.url) || message.url || '';
      const paused = await isTabPaused(tabId, url, isPrivate);
      return { paused, isPrivate };
    }

    if (type === 'REPORT_BLOCKED') {
      const tabId = sender.tab ? sender.tab.id : -1;
      if (tabId >= 0) {
        const isPrivate = Boolean(sender.tab && sender.tab.incognito);
        const current = tabStats.get(tabId) || { blocked: 0, paramsStripped: 0, incognito: isPrivate };
        current.blocked += Number(message.count || 0);
        current.paramsStripped += Number(message.paramsStripped || 0);
        tabStats.set(tabId, current);
        updateBadge(tabId, current.blocked + current.paramsStripped);

        // Zero-leak guarantee: only update lifetime counter for normal (non-private) browsing.
        if (!isPrivate && (message.count || message.paramsStripped)) {
          try {
            const { totalBlocked = 0 } = await ext.storage.local.get(['totalBlocked']);
            await ext.storage.local.set({
              totalBlocked: totalBlocked + Number(message.count || 0) + Number(message.paramsStripped || 0),
            });
          } catch {
            // Ignore quota errors.
          }
        }
      }
      return { ok: true };
    }

    if (type === 'GET_POPUP_STATE') {
      const [activeTab] = await ext.tabs.query({ active: true, currentWindow: true });
      if (!activeTab) return { error: 'no-active-tab' };

      const tabId = activeTab.id;
      const isPrivate = Boolean(activeTab.incognito);
      const host = normalizeHost(activeTab.url || '');
      const paused = await isTabPaused(tabId, activeTab.url || '', isPrivate);
      const stats = tabStats.get(tabId) || { blocked: 0, paramsStripped: 0, incognito: isPrivate };
      const { totalBlocked = 0 } = await ext.storage.local.get(['totalBlocked']);

      return {
        tabId,
        host,
        isPrivate,
        paused,
        blockedOnPage: stats.blocked,
        paramsStripped: stats.paramsStripped,
        totalBlocked: isPrivate ? null : totalBlocked,
      };
    }

    if (type === 'TOGGLE_SITE_PAUSE') {
      const { tabId, host, isPrivate } = message;
      if (isPrivate) {
        // Ephemeral Private Browsing pause — never written to disk!
        if (privatePausedTabs.has(tabId)) {
          privatePausedTabs.delete(tabId);
        } else {
          privatePausedTabs.add(tabId);
        }
        await ext.tabs.reload(tabId);
        return { paused: privatePausedTabs.has(tabId), ephemeral: true };
      }

      if (!host) return { paused: false };
      const allowlist = new Set(await getAllowlist());
      let paused;
      if (allowlist.has(host)) {
        allowlist.delete(host);
        paused = false;
      } else {
        allowlist.add(host);
        paused = true;
      }
      await ext.storage.local.set({ allowlist: [...allowlist] });

      try {
        await ext.runtime.sendNativeMessage('application.id', {
          action: 'toggleAllowlist',
          domain: host,
          isPrivate: false,
        });
      } catch {
        // Fallback to extension storage only if native app messaging is unavailable.
      }

      await ext.tabs.reload(tabId);
      return { paused, ephemeral: false };
    }

    if (type === 'SAVE_ZAPPED_SELECTOR') {
      const { host, selector, isPrivate } = message;
      if (isPrivate || !host || !selector) {
        return { persisted: false };
      }
      const rule = `${host}##${selector}`;
      try {
        await ext.runtime.sendNativeMessage('application.id', {
          action: 'addCustomRule',
          rule,
          isPrivate: false,
        });
        return { persisted: true, rule };
      } catch {
        return { persisted: false, rule };
      }
    }

    return { ok: false };
  };

  handle()
    .then(sendResponse)
    .catch((err) => sendResponse({ error: String(err) }));
  return true;
});

registerMainWorldScriptlets();
