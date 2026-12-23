/**
 * Walton BOM Explorer - Autonomous Dynamic Version Serial Tracker
 * Automatically detects and displays the live sequential version (v4.8 -> v4.9 -> v5.0...)
 * across localhost, file://, and live GitHub Pages without popup modals.
 */
(function() {
  'use strict';

  let currentSerial = 'WBOM-20261223.1428';
  let currentVersion = '13.9';

  async function fetchSystemVersion() {
    if (window.location && window.location.protocol === 'file:') {
      return;
    }
    const host = (window.location && window.location.hostname) || '';
    const isLocalServer = host === 'localhost' || host === '127.0.0.1';
    const ts = Date.now();

    if (isLocalServer) {
      try {
        const res = await fetch(`/api/system-version?_t=${ts}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data.buildSerial) currentSerial = data.buildSerial;
          if (data.version) currentVersion = String(data.version);
          updateSerialUI();
          return;
        }
      } catch (e) {}
    }

    // Works on GitHub Pages (https://...) and static mirrors with live cache-busting
    try {
      const resStatic = await fetch(`version_state.json?_t=${ts}`, { cache: 'no-store' });
      if (resStatic.ok) {
        const sData = await resStatic.json();
        if (sData.buildSerial) currentSerial = sData.buildSerial;
        if (sData.version) currentVersion = String(sData.version);
        updateSerialUI();
      }
    } catch (e) {
      // Offline fallback keeps embedded currentVersion
    }
  }

  function updateSerialUI() {
    const targets = document.querySelectorAll('.dynamic-version-serial, #systemBuildBadge, #systemBuildBadgeVerifier');
    targets.forEach(el => {
      el.textContent = `v${currentVersion}`;
      el.title = `Walton BOM Intelligence System v${currentVersion} • Build Serial: ${currentSerial}`;
    });
  }

  // Inject or bind into existing header element
  function initVersionDisplay() {
    // 1. Look for dedicated build badge container in main-tab-bar
    let badge = document.getElementById('systemBuildBadge');
    if (!badge) {
      const headerNav = document.querySelector('.main-tab-nav');
      if (headerNav) {
        const span = document.createElement('span');
        span.id = 'systemBuildBadge';
        span.className = 'dynamic-version-serial';
        span.style.cssText = 'font-size: 10.5px; font-weight: 800; color: #38bdf8; background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.3); padding: 2px 7px; border-radius: 6px; margin-left: 6px; align-self: center; font-family: monospace; letter-spacing: 0.3px; white-space: nowrap;';
        headerNav.appendChild(span);
      }
    }

    // 2. In bom_cross_verifier.html
    const verifierTitle = document.querySelector('.verifier-title h1');
    if (verifierTitle && !document.getElementById('systemBuildBadgeVerifier')) {
      const vBadge = document.createElement('span');
      vBadge.id = 'systemBuildBadgeVerifier';
      vBadge.className = 'dynamic-version-serial';
      vBadge.style.cssText = 'font-size: 11px; font-weight: 700; color: #0284c7; background: #e0f2fe; padding: 2px 8px; border-radius: 4px; margin-left: 8px; font-family: monospace; border: 1px solid #bae6fd; vertical-align: middle;';
      verifierTitle.appendChild(vBadge);
    }

    updateSerialUI();
  }

  window.WaltonSystemVersion = {
    fetch: fetchSystemVersion,
    getVersion: () => currentVersion,
    getSerial: () => currentSerial
  };

  document.addEventListener('DOMContentLoaded', () => {
    initVersionDisplay();
    fetchSystemVersion();
    // Re-check periodically to auto-advance version live upon updates
    setInterval(fetchSystemVersion, 30000);
  });
})();
