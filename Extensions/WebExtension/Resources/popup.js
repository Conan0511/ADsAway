/* global browser, chrome */
(() => {
  'use strict';
  const ext = typeof browser !== 'undefined' ? browser : chrome;

  let currentState = null;

  const hostLabel = document.getElementById('host-label');
  const privateBadge = document.getElementById('private-badge');
  const statusDot = document.getElementById('status-dot');
  const statusTitle = document.getElementById('status-title');
  const statusSubtitle = document.getElementById('status-subtitle');
  const toggleBtn = document.getElementById('toggle-btn');
  const blockedPageEl = document.getElementById('blocked-page');
  const paramsStrippedEl = document.getElementById('params-stripped');
  const totalBlockedEl = document.getElementById('total-blocked');
  const totalLabelEl = document.getElementById('total-label');
  const zapperBtn = document.getElementById('zapper-btn');
  const privacyNote = document.getElementById('privacy-note');

  function render(state) {
    currentState = state;
    hostLabel.textContent = state.host || 'Safari Tab';

    if (state.isPrivate) {
      privateBadge.classList.remove('hidden');
      totalBlockedEl.textContent = 'Private';
      totalLabelEl.textContent = 'Zero-Leak Mode';
      privacyNote.textContent =
        'Private Safari active: no domains, stats, or pauses from this tab are saved to disk.';
    } else {
      privateBadge.classList.add('hidden');
      totalBlockedEl.textContent = String(state.totalBlocked ?? 0);
      totalLabelEl.textContent = 'Lifetime Saved';
    }

    blockedPageEl.textContent = String(state.blockedOnPage ?? 0);
    paramsStrippedEl.textContent = String(state.paramsStripped ?? 0);

    if (state.paused) {
      statusDot.classList.add('paused');
      statusTitle.textContent = state.isPrivate ? 'Paused (Tab Only)' : 'Paused on Site';
      statusSubtitle.textContent = 'Tap Resume to re-enable ADsAway shields';
      toggleBtn.textContent = 'Resume';
    } else {
      statusDot.classList.remove('paused');
      statusTitle.textContent = 'Protection Active';
      statusSubtitle.textContent = '3 Content Blockers + MV3 Scriptlets';
      toggleBtn.textContent = state.isPrivate ? 'Pause Tab' : 'Pause Site';
    }
  }

  async function init() {
    try {
      const state = await ext.runtime.sendMessage({ type: 'GET_POPUP_STATE' });
      if (state && !state.error) {
        render(state);
      } else {
        hostLabel.textContent = 'Open a webpage to configure';
        toggleBtn.disabled = true;
        zapperBtn.disabled = true;
      }
    } catch {
      hostLabel.textContent = 'Unable to connect to ADsAway';
    }
  }

  toggleBtn.addEventListener('click', async () => {
    if (!currentState) return;
    toggleBtn.disabled = true;
    try {
      const res = await ext.runtime.sendMessage({
        type: 'TOGGLE_SITE_PAUSE',
        tabId: currentState.tabId,
        host: currentState.host,
        isPrivate: currentState.isPrivate,
      });
      render({ ...currentState, paused: Boolean(res && res.paused) });
    } finally {
      toggleBtn.disabled = false;
    }
  });

  zapperBtn.addEventListener('click', async () => {
    if (!currentState || typeof currentState.tabId !== 'number') return;
    try {
      await ext.tabs.sendMessage(currentState.tabId, { type: 'START_ELEMENT_ZAPPER' });
      window.close();
    } catch {
      zapperBtn.textContent = 'Reload page to use Zapper';
    }
  });

  init();
})();
