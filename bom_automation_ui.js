/**
 * Walton Enterprise BOM Automation, EBS Integration, Drive Archive & Data Source Manager UI
 * File: bom_automation_ui.js
 *
 * Strictly zero mock data:
 *   - Reads live backend status from /api/automation/status (local server).
 *   - Falls back to sanitized window.BOM_AUTOMATION_SNAPSHOT on static hosts (GitHub Pages).
 *   - Never stores or exposes passwords in frontend code or localStorage.
 */
(function (window) {
  'use strict';

  let _activeTab = 'overview';
  let _lastStatus = null;
  let _lastSettings = null;
  let _isLocalLive = false;
  let _serverNeedsRestart = false;
  let _lastGoodApiBase = null;
  let _liveTunnelUrl = '';
  let _reconnectTimer = null;
  let _reconnectAttempts = 0;
  let _jobPollTimer = null;
  let _lastActionBannerHtml = '';

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isStaticHost() {
    const loc = window.location || {};
    if (loc.protocol === 'file:') return true;
    const host = String(loc.hostname || '').toLowerCase();
    return (
      host.endsWith('.github.io') ||
      host === 'github.io' ||
      host.endsWith('.netlify.app') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.pages.dev')
    );
  }

  function getKnownTunnelUrl() {
    const candidates = [
      _liveTunnelUrl,
      window.BOM_AUTOMATION_LIVE_URL,
      window.BOM_AUTOMATION_SNAPSHOT && window.BOM_AUTOMATION_SNAPSHOT.liveTunnelUrl,
      window._shareQrUrls && window._shareQrUrls.public,
    ];
    for (const raw of candidates) {
      const u = String(raw || '').trim().replace(/\/+$/, '');
      if (u.startsWith('https://') && !u.includes('github.io')) return u;
    }
    return '';
  }

  function getApiBases() {
    const loc = window.location || {};
    const bases = [];
    const staticHost = isStaticHost();
    // On ANY non-static HTTP/HTTPS origin (localhost:8080, LAN:8081, Cloudflare Tunnel HTTPS, custom domain), try same-origin FIRST.
    if (!staticHost && (loc.protocol === 'http:' || loc.protocol === 'https:')) {
      bases.push('');
    }
    // On static hosts (GitHub Pages), prefer the live HTTPS Cloudflare tunnel before HTTP localhost (avoids HTTPS->HTTP blocking & works remotely).
    const tunnelUrl = getKnownTunnelUrl();
    if (tunnelUrl && tunnelUrl !== String(loc.origin || '').replace(/\/+$/, '')) {
      bases.push(tunnelUrl);
    }
    // Local fallback (localhost first because serve.ps1 falls back to localhost-only if dual-bind fails).
    bases.push('http://localhost:8080');
    bases.push('http://127.0.0.1:8080');
    const unique = [...new Set(bases)];
    if (_lastGoodApiBase !== null && unique.includes(_lastGoodApiBase)) {
      return [_lastGoodApiBase, ...unique.filter(b => b !== _lastGoodApiBase)];
    }
    return unique;
  }

  function isLocalBase(base) {
    if (base === '') return !isStaticHost();
    return base.includes('localhost:8080') || base.includes('127.0.0.1:8080');
  }

  function getCurrentUserEmail() {
    try {
      if (window.RBAC && typeof window.RBAC.getCurrentUser === 'function') {
        const u = window.RBAC.getCurrentUser();
        if (u && u.email) return String(u.email).trim();
      }
      return localStorage.getItem('walton_user_email') || '';
    } catch (e) {
      return '';
    }
  }

  function refreshSnapshotScript() {
    return new Promise((resolve) => {
      if (!isStaticHost()) { resolve(false); return; }
      const oldScript = document.getElementById('autoDynamicSnapshotScript');
      if (oldScript && oldScript.parentNode) oldScript.parentNode.removeChild(oldScript);
      const s = document.createElement('script');
      s.id = 'autoDynamicSnapshotScript';
      s.src = 'automation_status_snapshot.js?t=' + Date.now();
      s.async = true;
      const done = (ok) => {
        if (window.BOM_AUTOMATION_SNAPSHOT && window.BOM_AUTOMATION_SNAPSHOT.liveTunnelUrl) {
          _liveTunnelUrl = String(window.BOM_AUTOMATION_SNAPSHOT.liveTunnelUrl).trim().replace(/\/+$/, '');
        }
        resolve(ok);
      };
      s.onload = () => done(true);
      s.onerror = () => done(false);
      document.head.appendChild(s);
    });
  }

  async function autoApi(endpoint, options) {
    const opts = Object.assign({ cache: 'no-store' }, options || {});
    const includeAuth = opts.includeAuth !== false;
    delete opts.includeAuth;
    const hdrs = Object.assign({}, opts.headers || {});
    if (includeAuth) {
      const email = getCurrentUserEmail();
      if (email && !hdrs['X-User-Email']) hdrs['X-User-Email'] = email;
    }
    opts.headers = hdrs;
    const bases = getApiBases();
    const timeoutMs = opts.timeoutMs || 15000;
    const isMutating = String(opts.method || 'GET').toUpperCase() !== 'GET';
    const perBaseTimeoutMs = (!isMutating && bases.length > 1) ? Math.min(timeoutMs, 5000) : timeoutMs;
    let lastErr = null;
    _serverNeedsRestart = false;
    for (const b of bases) {
      let ctrl = null;
      let timer = null;
      try {
        ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        timer = ctrl ? setTimeout(() => ctrl.abort(), perBaseTimeoutMs) : null;
        const r = await fetch(b + endpoint, Object.assign({}, opts, { signal: ctrl ? ctrl.signal : undefined }));
        if (timer) clearTimeout(timer);
        if (r.status === 404 && endpoint.startsWith('/api/automation/')) {
          if (isLocalBase(b)) _serverNeedsRestart = true;
          continue;
        }
        const ct = r.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const data = await r.json();
          _isLocalLive = true;
          _serverNeedsRestart = false;
          _lastGoodApiBase = b;
          stopAutoReconnect();
          return data;
        }
      } catch (e) {
        if (timer) clearTimeout(timer);
        if (e && (e.name === 'AbortError' || String(e.message || '').includes('aborted'))) {
          lastErr = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s. Backend may be busy — retrying...`);
          // For read-only requests, try next candidate base instead of giving up immediately
          if (isMutating) throw lastErr;
          continue;
        }
        lastErr = e;
        // Never duplicate mutating POST requests across multiple host aliases after starting
        if (isMutating && b === _lastGoodApiBase) break;
      }
    }
    _isLocalLive = false;
    throw lastErr || new Error(_serverNeedsRestart ? 'Local server needs restart to load /api/automation/* routes.' : 'Local automation server unreachable.');
  }

  function stopAutoReconnect() {
    if (_reconnectTimer) {
      clearInterval(_reconnectTimer);
      _reconnectTimer = null;
    }
  }

  function isModalOpen() {
    const ov = document.getElementById('bomAutomationModal');
    return !!(ov && ov.classList.contains('open'));
  }

  function startAutoReconnect() {
    if (_reconnectTimer || _isLocalLive) return;
    _reconnectAttempts = 0;
    _reconnectTimer = setInterval(async () => {
      if (_isLocalLive) { stopAutoReconnect(); return; }
      if (document.hidden && !isModalOpen()) return;
      _reconnectAttempts++;
      try {
        // Periodically reload automation_status_snapshot.js on static hosts to auto-discover rotated tunnel URLs
        if (isStaticHost() && _reconnectAttempts % 2 === 1) {
          await refreshSnapshotScript();
        }
        const res = await autoApi('/api/automation/status', { timeoutMs: 5000, includeAuth: false });
        if (res && res.ok) {
          _lastStatus = res;
          updateHeaderButton(res);
          stopAutoReconnect();
          if (isModalOpen()) renderActiveTab();
        }
      } catch (e) {
        // Silently keep retrying on next interval
      }
    }, 8000);
  }

  function statusPill(val) {
    const s = String(val || 'pending').toLowerCase();
    // Check fallback/not-live strings BEFORE generic "active" so they don't falsely render green!
    if (['not live ebs', 'partial', 'pending_credentials', 'pending_auth', 'pending_rotation', 'warning', 'fallback', 'overdue', 'pending_configuration', 'pending_config'].some(k => s.includes(k))) {
      return `<span class="auto-pill auto-pill-amber">● ${esc(val)}</span>`;
    }
    if (['success', 'approved for synchronization', 'passed', 'uploaded_verified', 'up_to_date', 'downloaded', 'configured', 'ready'].some(k => s.includes(k)) || s === 'active') {
      return `<span class="auto-pill auto-pill-green">● ${esc(val)}</span>`;
    }
    if (['failed', 'rejected', 'error', 'critical', 'urgent', 'missing', 'no valid source', 'timeout'].some(k => s.includes(k))) {
      return `<span class="auto-pill auto-pill-red">● ${esc(val)}</span>`;
    }
    if (['disabled', 'not_configured', 'untested', 'unavailable'].some(k => s.includes(k))) {
      return `<span class="auto-pill auto-pill-gray">● ${esc(val)}</span>`;
    }
    return `<span class="auto-pill auto-pill-blue">● ${esc(val)}</span>`;
  }

  function ensureModal() {
    let overlay = document.getElementById('bomAutomationModal');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'bomAutomationModal';
    overlay.className = 'auto-modal-overlay';
    overlay.innerHTML = `
      <div class="auto-modal-card" role="dialog" aria-label="Enterprise BOM Automation Control Center">
        <div class="auto-modal-head">
          <div>
            <div class="auto-modal-title"><span>⚙️</span> Enterprise BOM Automation &amp; Sync Control Center</div>
            <div class="auto-modal-sub" id="autoHeaderSub">Oracle EBS • Google Drive Rolling Archive • Data Source Manager • Password Rotation (Asia/Dhaka)</div>
          </div>
          <div class="auto-row">
            <span class="auto-cloud-chip" id="autoCloudSessionChip" style="display:none;"></span>
            <button type="button" class="auto-close-btn" id="btnCloseAutoModal" aria-label="Close">✕</button>
          </div>
        </div>
        <div class="auto-tabs" id="autoModalTabs">
          <button type="button" class="auto-tab-btn active" data-tab="overview">📊 Monitoring Dashboard</button>
          <button type="button" class="auto-tab-btn" data-tab="history">📜 Sync History</button>
          <button type="button" class="auto-tab-btn" data-tab="credentials">🔐 Password Rotation &amp; EBS Auth</button>
          <button type="button" class="auto-tab-btn" data-tab="access">👥 Owners &amp; Access <span class="auto-badge-dot" id="autoAccessTabBadge" style="display:none;">0</span></button>
          <button type="button" class="auto-tab-btn" data-tab="settings">🛠️ Admin Settings</button>
          <button type="button" class="auto-tab-btn" data-tab="audit">🛡️ Audit Log</button>
        </div>
        <div class="auto-modal-body" id="autoModalBody"></div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
    document.getElementById('btnCloseAutoModal').onclick = closeModal;
    overlay.querySelectorAll('.auto-tab-btn').forEach(btn => {
      btn.onclick = () => {
        _activeTab = btn.dataset.tab;
        overlay.querySelectorAll('.auto-tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderActiveTab();
      };
    });
    return overlay;
  }

  function closeModal() {
    stopJobPolling();
    const el = document.getElementById('bomAutomationModal');
    if (el) el.classList.remove('open');
  }

  function getCloudState() {
    if (window.SupabaseBridge && typeof window.SupabaseBridge.getState === 'function') {
      return window.SupabaseBridge.getState();
    }
    return {
      configured: false, signedIn: false, role: 'guest',
      isOwner: false, isAdmin: false, canAccessEbs: false,
      canManageDrive: false, canManageUsers: false,
      notifications: [], pendingRequests: [], allRequests: [], badgeCount: 0,
    };
  }

  function updateCloudBadges() {
    const cs = getCloudState();
    const n = Number(cs.badgeCount || 0);
    const tabBadge = document.getElementById('autoAccessTabBadge');
    if (tabBadge) {
      tabBadge.textContent = String(n);
      tabBadge.style.display = n > 0 ? 'inline-flex' : 'none';
    }
    const chip = document.getElementById('autoCloudSessionChip');
    if (chip) {
      if (cs.signedIn && cs.profile) {
        const ebsTag = cs.canAccessEbs ? 'EBS ✓' : 'No EBS';
        chip.textContent = `${cs.profile.email} • ${String(cs.role || 'viewer').toUpperCase()} • ${ebsTag}`;
        chip.style.display = 'inline-flex';
      } else if (cs.configured) {
        chip.textContent = 'Cloud: Signed Out';
        chip.style.display = 'inline-flex';
      } else {
        chip.style.display = 'none';
      }
    }
    updateHeaderButton(_lastStatus);
  }

  async function refreshStatus(forceReloadSnapshot) {
    if (forceReloadSnapshot && isStaticHost()) {
      await refreshSnapshotScript();
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await autoApi('/api/automation/status', { timeoutMs: 10000, includeAuth: false });
        if (res && res.ok) {
          _lastStatus = res;
          updateHeaderButton(res);
          stopAutoReconnect();
          return res;
        }
      } catch (e) {
        if (attempt === 0) {
          await new Promise(resolve => setTimeout(resolve, 600));
          continue;
        }
        _isLocalLive = false;
      }
    }
    // PC-independent cloud archive fallback via Supabase (works anywhere in the world!)
    if (window.SupabaseBridge && window.SupabaseBridge.isConfigured()) {
      const cs = getCloudState();
      if (cs.signedIn) {
        try {
          const cloudRes = await window.SupabaseBridge.fetchCloudStatus();
          if (cloudRes && cloudRes.ok) {
            _lastStatus = cloudRes;
            updateHeaderButton(cloudRes);
            return cloudRes;
          }
        } catch (e) {}
      }
    }
    if (window.BOM_AUTOMATION_SNAPSHOT) {
      _lastStatus = Object.assign({ ok: true, snapshotFallback: true }, window.BOM_AUTOMATION_SNAPSHOT);
      updateHeaderButton(_lastStatus);
    }
    startAutoReconnect();
    return _lastStatus;
  }

  function formatJobResultHtml(label, r) {
    const res = r || {};
    const detail = res.message || (Array.isArray(res.errors) && res.errors.length ? res.errors.join(' | ') : '') || res.errorSafe || res.error || '';
    const runTag = res.runId ? `(Run: ${esc(res.runId)})` : '';
    const st = res.status || (res.ok ? 'success' : 'failed');
    return `<strong>${esc(label)}</strong> → ${statusPill(st)} ${runTag} ${esc(detail)}`;
  }

  function stopJobPolling() {
    if (_jobPollTimer) {
      clearInterval(_jobPollTimer);
      _jobPollTimer = null;
    }
  }

  function actionLabelFromName(action) {
    if (action === 'run-daily') return 'Daily Sync';
    if (action === 'run-monthly') return 'Monthly Sync';
    if (action === 'validate-repo') return 'Validate Active BOMs';
    return action || 'Sync Job';
  }

  function startJobPolling(body, label, startedAtIso) {
    stopJobPolling();
    const startMs = startedAtIso ? (Date.parse(startedAtIso) || Date.now()) : Date.now();
    const setRunningUi = (isRunning, elapsedSec) => {
      ['btnAutoValidateRepo', 'btnAutoRunDaily', 'btnAutoRunMonthly'].forEach(bid => {
        const b = document.getElementById(bid);
        if (b) b.disabled = isRunning || !_isLocalLive;
      });
      const msg = document.getElementById('autoActionMsg');
      if (msg && isRunning) {
        msg.innerHTML = `<span style="color:#38bdf8;">⏳ Running <strong>${esc(label)}</strong> in background (${elapsedSec}s elapsed)... You can keep using the dashboard safely.</span>`;
      }
    };
    setRunningUi(true, Math.max(0, Math.round((Date.now() - startMs) / 1000)));
    _jobPollTimer = setInterval(async () => {
      const elapsedSec = Math.max(1, Math.round((Date.now() - startMs) / 1000));
      try {
        const jr = await autoApi('/api/automation/job-state', { timeoutMs: 8000, includeAuth: false });
        const job = jr && jr.runningJob;
        if (job && job.running) {
          setRunningUi(true, elapsedSec);
          return;
        }
        stopJobPolling();
        const resultObj = (job && job.result && Object.keys(job.result).length)
          ? job.result
          : (job || { ok: false, status: 'failed', errorSafe: 'Background job ended without status payload.' });
        _lastActionBannerHtml = formatJobResultHtml(label, resultObj);
        await refreshStatus();
        if (_activeTab === 'overview') {
          const b = document.getElementById('autoModalBody');
          if (b) renderOverview(b);
        }
      } catch (e) {
        // Keep polling gracefully on transient network blips
        const msg = document.getElementById('autoActionMsg');
        if (msg) msg.innerHTML = `<span style="color:#f59e0b;">⏳ Waiting for <strong>${esc(label)}</strong> (${elapsedSec}s elapsed, retrying status)...</span>`;
      }
    }, 3000);
  }

  function updateHeaderButton(st) {
    const btn = document.getElementById('btnHeaderAutomationCenter');
    if (!btn) return;
    const cs = getCloudState();
    const pw = (st && st.passwordRotation) || {};
    const pwBadge = (pw.status === 'pending_rotation' || pw.status === 'overdue') && !pw.rotatedThisMonth && (!cs.signedIn || cs.canAccessEbs) ? ' • 🔑' : '';
    const notifBadge = cs.badgeCount > 0 ? ` <span class="auto-badge-dot">${esc(cs.badgeCount)}</span>` : '';
    btn.innerHTML = `<span>⚙️</span> <span class="gdrive-btn-text">Sync Monitor${pwBadge}</span>${notifBadge}`;
    const srcLbl = (st && st.activeSource && st.activeSource.label) || 'Archive Snapshot';
    btn.title = `Active Source: ${srcLbl}${_isLocalLive ? ' (Live Server)' : (cs.signedIn ? ' (Cloud Archive)' : ' (Snapshot View)')}${cs.badgeCount > 0 ? ` • ${cs.badgeCount} notification(s)` : ''}`;
  }

  function renderNeedAccessBanner(capability, title, detail) {
    const cs = getCloudState();
    const isPending =
      (capability === 'ebs_access' && cs.hasPendingEbsRequest) ||
      (capability === 'drive_access' && cs.hasPendingDriveRequest) ||
      (capability === 'admin_access' && cs.hasPendingAdminRequest);
    const btnHtml = cs.signedIn
      ? (isPending
          ? `<span class="auto-pill auto-pill-amber">● Request Pending Review</span>`
          : `<button type="button" class="auto-btn auto-btn-warn" data-req-cap="${esc(capability)}">🔔 Request Access</button>`)
      : `<button type="button" class="auto-btn auto-btn-primary" id="btnAutoJumpAccessTab">🔐 Sign In / Access</button>`;
    return `<div class="auto-alert-banner auto-alert-warning"><span class="auto-alert-text">🔒 <strong>${esc(title)}</strong> — ${esc(detail)}</span><div class="auto-row">${btnHtml}</div></div>`;
  }

  function wireNeedAccessButtons(container) {
    if (!container) return;
    const jump = container.querySelector('#btnAutoJumpAccessTab');
    if (jump) {
      jump.onclick = () => {
        _activeTab = 'access';
        document.querySelectorAll('#autoModalTabs .auto-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'access'));
        renderActiveTab();
      };
    }
    container.querySelectorAll('[data-req-cap]').forEach(btn => {
      btn.onclick = async () => {
        const cap = btn.getAttribute('data-req-cap');
        const reason = window.prompt('Optional note for Owner / Admin (why you need this access):', '') || '';
        btn.disabled = true;
        btn.textContent = 'Sending...';
        try {
          const r = await window.SupabaseBridge.requestAccess(cap, reason);
          if (r && r.ok === false) alert(r.error || 'Could not submit request.');
          renderActiveTab();
        } catch (e) {
          alert('Request failed: ' + (e.message || e));
          btn.disabled = false;
          btn.textContent = '🔔 Request Access';
        }
      };
    });
  }

  function renderOverview(body) {
    const st = _lastStatus || {};
    const cs = getCloudState();
    const src = st.activeSource || {};
    const ebs = st.ebsCapabilities || st.ebs || {};
    const gd = st.googleDriveStatus || st.googleDrive || {};
    const pw = st.passwordRotation || {};
    const arch = st.archiveStats || {};
    const mLatest = st.monthlyLatest || null;
    const dLatest = st.dailyLatest || null;
    const cats = st.categoryMatrix || [];
    const ebsLockedByCloud = cs.configured && cs.signedIn && !cs.canAccessEbs;

    const tunnelHref = getKnownTunnelUrl();
    const openTunnelBtn = (!_isLocalLive && tunnelHref && isStaticHost())
      ? `<a class="auto-btn auto-btn-primary" href="${esc(tunnelHref)}" target="_blank" rel="noopener" style="text-decoration:none;">🔗 Open Live Host</a>`
      : '';
    const archiveModeInfo = !_isLocalLive && (st.cloudMode || (cs.configured && cs.signedIn) || (window.SupabaseBridge && window.SupabaseBridge.getConfig().archiveFirstMode && src.sourceSyncedAt));
    const syncedLabel = src.sourceSyncedAt ? String(src.sourceSyncedAt).slice(0, 19).replace('T', ' ') : 'Latest saved';
    const modeBanner = !_isLocalLive
      ? (archiveModeInfo
          ? `<div class="auto-alert-banner auto-alert-info"><span class="auto-alert-text">📦 <strong>Archive Snapshot Mode</strong> — Showing last synced BOM data (${esc(syncedLabel)}). Works PC-independently anywhere; live EBS controls stay paused while offline or deactivated.</span><div class="auto-row">${openTunnelBtn}<button type="button" class="auto-btn auto-btn-ghost" id="btnAutoBannerRetry">↻ Check Live</button></div></div>`
          : `<div class="auto-alert-banner auto-alert-warning"><span class="auto-alert-text">${
              _serverNeedsRestart
                ? '🔄 Local server is running an older version without <code>/api/automation/*</code> routes. Restart <code>start_server.bat</code> on this PC, then click Refresh.'
                : (isStaticHost()
                    ? '⚠️ Showing last synced snapshot (GitHub Pages / offline view). Live server not reachable yet — auto-retrying in background. Start <code>start_server.bat</code> on host PC or sign in via <strong>Owners &amp; Access</strong> for cloud archive.'
                    : '⚠️ Connecting to local server (<code>start_server.bat</code>)... Showing last synced snapshot and auto-retrying in background.')
            }</span><div class="auto-row">${openTunnelBtn}<button type="button" class="auto-btn auto-btn-ghost" id="btnAutoBannerRetry">↻ Retry Live</button></div></div>`)
      : '';
    const needEbsBanner = ebsLockedByCloud
      ? renderNeedAccessBanner('ebs_access', 'Need EBS Access', 'You can view all last synced BOM data. Request EBS Access to receive EBS updates & unlock sync controls.')
      : '';
    const pwBanner = (pw.message && !pw.rotatedThisMonth && pw.status !== 'disabled' && !ebsLockedByCloud)
      ? `<div class="auto-alert-banner auto-alert-${esc(pw.severity || 'warning')}"><span class="auto-alert-text">🔑 ${esc(pw.message)}</span><button type="button" class="auto-btn auto-btn-warn" id="btnAutoJumpCreds">Update Credentials</button></div>`
      : '';
    const fbReasonRaw = String(src.fallbackReason || '');
    const fbIsObsoleteDriver = ebs.readyForLiveRetrieval && /playwright|selenium|browser automation driver/i.test(fbReasonRaw);
    const fbIsRepoInfo = (ebs.integrationMethod || 'disabled') === 'disabled' && String(src.label || '').toLowerCase().includes('local active bom repo');
    const fbBanner = (src.priority && src.priority >= 2 && fbReasonRaw && !fbIsObsoleteDriver && !st.cloudMode)
      ? `<div class="auto-alert-banner ${fbIsRepoInfo ? 'auto-alert-info' : 'auto-alert-warning'}"><span class="auto-alert-text">${fbIsRepoInfo ? 'ℹ️' : '⚠️'} Active Source (Priority ${esc(src.priority)} — <strong>${esc(src.label)}</strong>): ${esc(fbReasonRaw)}</span></div>`
      : '';

    const runningJob = (st.runningJob && st.runningJob.running) ? st.runningJob : null;
    const disableRunBtns = !_isLocalLive || !!runningJob || ebsLockedByCloud;

    body.innerHTML = `
      ${modeBanner}
      ${needEbsBanner}
      ${pwBanner}
      ${fbBanner}
      <div class="auto-kpi-grid">
        <div class="auto-kpi-card">
          <div class="auto-kpi-label">EBS Connection</div>
          <div class="auto-kpi-value">${statusPill(ebs.readyForLiveRetrieval ? 'ready' : (ebs.integrationMethod || 'disabled'))}</div>
          <div class="auto-kpi-sub">${esc((ebs.blockers && ebs.blockers[0]) || 'Authorized adapter ready')}</div>
        </div>
        <div class="auto-kpi-card">
          <div class="auto-kpi-label">Monthly BOM Status</div>
          <div class="auto-kpi-value">${statusPill(mLatest ? mLatest.status : 'not_run_yet')}</div>
          <div class="auto-kpi-sub">${mLatest ? esc(`${mLatest.reporting_month || mLatest.reportingMonth || ''} • ${mLatest.run_id || mLatest.runId || ''}`) : 'Scheduled 1st of month (Asia/Dhaka)'}</div>
        </div>
        <div class="auto-kpi-card">
          <div class="auto-kpi-label">Daily Sync Status</div>
          <div class="auto-kpi-value">${statusPill(dLatest ? dLatest.status : 'not_run_yet')}</div>
          <div class="auto-kpi-sub">${dLatest ? esc(`${dLatest.run_id || dLatest.runId || ''} • ${(dLatest.started_at || dLatest.startedAt || '').slice(0, 16)}`) : 'No daily run recorded yet'}</div>
        </div>
        <div class="auto-kpi-card">
          <div class="auto-kpi-label">Google Drive Write Auth</div>
          <div class="auto-kpi-value">${statusPill(gd.writeAuthConfigured ? 'configured' : 'pending_credentials')}</div>
          <div class="auto-kpi-sub">${gd.writeAuthConfigured ? 'OAuth/Service Account active' : 'Staged locally until OAuth/SA configured'}</div>
        </div>
        <div class="auto-kpi-card">
          <div class="auto-kpi-label">Active Data Source</div>
          <div class="auto-kpi-value">${statusPill(src.label || 'No Valid Source')}</div>
          <div class="auto-kpi-sub">Priority ${esc(src.priority || 4)} • ${esc(src.reportingMonth || '—')}</div>
        </div>
        <div class="auto-kpi-card">
          <div class="auto-kpi-label">Last Successful / Active Sync</div>
          <div class="auto-kpi-value">${esc(src.sourceSyncedAt ? String(src.sourceSyncedAt).slice(0, 19).replace('T', ' ') : '—')}</div>
          <div class="auto-kpi-sub">Run ID: ${esc(src.activeRunId || '—')}</div>
        </div>
        <div class="auto-kpi-card">
          <div class="auto-kpi-label">Password Rotation</div>
          <div class="auto-kpi-value">${statusPill(pw.status || 'pending_rotation')}</div>
          <div class="auto-kpi-sub">${esc(pw.currentMonth || '')} • Window Day ${esc(pw.windowStartDay || 1)}–${esc(pw.windowEndDay || 5)}</div>
        </div>
        <div class="auto-kpi-card">
          <div class="auto-kpi-label">Daily Archive Storage</div>
          <div class="auto-kpi-value">${esc(`${arch.dailySnapshotsActive || 0} / ${arch.dailyRetentionLimit || 3} snapshots`)}</div>
          <div class="auto-kpi-sub">Monthly masters protected: ${esc(arch.monthlyMastersActive || 0)}</div>
        </div>
      </div>

      <div class="auto-panel">
        <div class="auto-panel-title">
          <span>Category-wise Pipeline Status (RAC / CAC / Chiller)</span>
          <div class="auto-row">
            <button type="button" class="auto-btn auto-btn-success" id="btnAutoValidateRepo" ${disableRunBtns ? 'disabled' : ''}>✅ Validate Current Active BOMs</button>
            <button type="button" class="auto-btn auto-btn-primary" id="btnAutoRunDaily" ${disableRunBtns ? 'disabled' : ''}>▶ Run Daily Sync</button>
            <button type="button" class="auto-btn auto-btn-warn" id="btnAutoRunMonthly" ${disableRunBtns ? 'disabled' : ''}>📅 Run Monthly Sync</button>
            <button type="button" class="auto-btn auto-btn-ghost" id="btnAutoRefresh">↻ Refresh</button>
          </div>
        </div>
        <div id="autoActionMsg" style="font-size:12px; margin-bottom:8px;">${_lastActionBannerHtml}</div>
        <div class="auto-table-wrap">
          <table class="auto-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>EBS Retrieval</th>
                <th>Validation</th>
                <th>Record Count</th>
                <th>Drive Upload</th>
                <th>Active Dataset</th>
                <th>SHA-256</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              ${cats.length === 0 ? '<tr><td colspan="8">No category runs recorded yet. Click "Validate Current Active BOMs" to run real validation on All Active BOM files.</td></tr>' : cats.map(c => `
                <tr>
                  <td><strong>${esc(c.category)}</strong></td>
                  <td>${statusPill(c.ebsStatus)}</td>
                  <td>${statusPill(c.validationStatus)}</td>
                  <td>${Number(c.recordCount || 0).toLocaleString()}</td>
                  <td>${statusPill(c.driveStatus)}</td>
                  <td>${statusPill(c.activeDataset)}</td>
                  <td><code>${esc(c.sha256 || '—')}</code></td>
                  <td style="white-space:normal; max-width:260px;">${esc(c.errorSafe || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const jumpBtn = document.getElementById('btnAutoJumpCreds');
    if (jumpBtn) {
      jumpBtn.onclick = () => {
        _activeTab = 'credentials';
        document.querySelectorAll('#autoModalTabs .auto-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'credentials'));
        renderActiveTab();
      };
    }
    const retryBannerBtn = document.getElementById('btnAutoBannerRetry');
    if (retryBannerBtn) retryBannerBtn.onclick = async () => {
      retryBannerBtn.disabled = true;
      retryBannerBtn.textContent = '⏳ Connecting...';
      await refreshStatus(true);
      renderOverview(body);
    };
    const refBtn = document.getElementById('btnAutoRefresh');
    if (refBtn) refBtn.onclick = async () => { await refreshStatus(true); renderOverview(body); };
    wireNeedAccessButtons(body);

    if (runningJob) {
      startJobPolling(body, actionLabelFromName(runningJob.action), runningJob.startedAt);
    }

    const bindAction = (id, endpoint, payload, label) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.onclick = async () => {
        const msg = document.getElementById('autoActionMsg');
        _lastActionBannerHtml = '';
        ['btnAutoValidateRepo', 'btnAutoRunDaily', 'btnAutoRunMonthly'].forEach(bid => {
          const b = document.getElementById(bid);
          if (b) b.disabled = true;
        });
        if (msg) msg.innerHTML = `<span style="color:#38bdf8;">⏳ Starting ${esc(label)}...</span>`;
        try {
          const r = await autoApi(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload || {}),
            timeoutMs: 30000,
          });
          if (r && (r.async || r.status === 'started')) {
            startJobPolling(body, label, r.startedAt);
            return;
          }
          _lastActionBannerHtml = formatJobResultHtml(label, r);
          await refreshStatus();
          renderOverview(body);
        } catch (e) {
          _lastActionBannerHtml = `<span style="color:#f87171;">Error: ${esc(e.message)}</span>`;
          if (msg) msg.innerHTML = _lastActionBannerHtml;
          ['btnAutoValidateRepo', 'btnAutoRunDaily', 'btnAutoRunMonthly'].forEach(bid => {
            const b = document.getElementById(bid);
            if (b) b.disabled = !_isLocalLive;
          });
        }
      };
    };
    bindAction('btnAutoValidateRepo', '/api/automation/validate-repo', { snapshotType: 'daily_archive' }, 'Validate Active BOMs');
    bindAction('btnAutoRunDaily', '/api/automation/run-daily', {}, 'Daily Sync');
    bindAction('btnAutoRunMonthly', '/api/automation/run-monthly', {}, 'Monthly Sync');
  }

  function renderHistory(body) {
    const runs = (_lastStatus && _lastStatus.recentRuns) || [];
    body.innerHTML = `
      <div class="auto-panel">
        <div class="auto-panel-title">
          <span>Synchronization Run History</span>
          <div class="auto-row">
            <input type="text" id="autoHistRunId" placeholder="Filter Run ID..." style="padding:5px 8px;border-radius:7px;border:1px solid #64748b;background:transparent;color:inherit;font-size:11.5px;">
            <select id="autoHistCat" style="padding:5px 8px;border-radius:7px;border:1px solid #64748b;background:#0f172a;color:#f8fafc;font-size:11.5px;">
              <option value="">All Categories</option><option value="RAC">RAC</option><option value="CAC">CAC</option><option value="Chiller">Chiller</option>
            </select>
            <select id="autoHistStatus" style="padding:5px 8px;border-radius:7px;border:1px solid #64748b;background:#0f172a;color:#f8fafc;font-size:11.5px;">
              <option value="">All Status</option><option value="success">success</option><option value="partial">partial</option><option value="pending_auth">pending_auth</option><option value="pending_config">pending_config</option><option value="failed">failed</option>
            </select>
            <button type="button" class="auto-btn auto-btn-primary" id="btnAutoHistFilter" ${!_isLocalLive ? 'disabled' : ''}>Filter</button>
          </div>
        </div>
        <div class="auto-table-wrap">
          <table class="auto-table">
            <thead><tr><th>Run ID</th><th>Started (Asia/Dhaka)</th><th>Type</th><th>Month</th><th>Source</th><th>DL / Val / Up</th><th>Status</th><th>Active After</th><th>Details</th></tr></thead>
            <tbody id="autoHistTbody">
              ${runs.length === 0 ? '<tr><td colspan="9">No synchronization runs recorded yet.</td></tr>' : runs.map(r => `
                <tr>
                  <td><code>${esc(r.runId)}</code></td>
                  <td>${esc(String(r.startedAt || '').slice(0, 19).replace('T', ' '))}</td>
                  <td>${esc(r.runType)}</td>
                  <td>${esc(r.reportingMonth)}</td>
                  <td>${esc(r.sourceUsed)}</td>
                  <td>${esc(`${r.filesDownloaded} / ${r.filesValidated} / ${r.filesUploaded}`)}</td>
                  <td>${statusPill(r.status)}</td>
                  <td>${esc(r.activeSourceAfter || '—')}</td>
                  <td style="white-space:normal;max-width:260px;">${esc(r.errorSafe || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
    const fb = document.getElementById('btnAutoHistFilter');
    if (fb) {
      fb.onclick = async () => {
        const qs = new URLSearchParams();
        const rid = document.getElementById('autoHistRunId').value.trim();
        const cat = document.getElementById('autoHistCat').value;
        const stv = document.getElementById('autoHistStatus').value;
        if (rid) qs.set('runId', rid);
        if (cat) qs.set('category', cat);
        if (stv) qs.set('status', stv);
        const r = await autoApi('/api/automation/status?' + qs.toString());
        if (r && r.ok) { _lastStatus = r; renderHistory(body); }
      };
    }
  }

  function buildModeBannerHtml(customSuffix) {
    if (_isLocalLive) return '';
    const cs = getCloudState();
    const st = _lastStatus || {};
    const src = st.activeSource || {};
    if (st.cloudMode || (cs.configured && cs.signedIn)) {
      const syncedLabel = src.sourceSyncedAt ? String(src.sourceSyncedAt).slice(0, 19).replace('T', ' ') : 'Latest saved';
      return `<div class="auto-alert-banner auto-alert-info"><span class="auto-alert-text">📦 <strong>Archive Snapshot Mode</strong> (Last synced: ${esc(syncedLabel)}). Credentials can only be edited when connected to the host PC server.</span><div class="auto-row"><button type="button" class="auto-btn auto-btn-ghost" id="btnAutoBannerRetry">↻ Check Live</button></div></div>`;
    }
    const tunnelHref = getKnownTunnelUrl();
    const openTunnelBtn = (tunnelHref && isStaticHost())
      ? `<a class="auto-btn auto-btn-primary" href="${esc(tunnelHref)}" target="_blank" rel="noopener" style="text-decoration:none;">🔗 Open Live Host</a>`
      : '';
    const text = _serverNeedsRestart
      ? '🔄 Local server is running an older version without <code>/api/automation/*</code> routes. Restart <code>start_server.bat</code> on this PC, then click Refresh.'
      : (isStaticHost()
          ? `⚠️ Showing last synced snapshot (GitHub Pages / offline view). Start <code>start_server.bat</code> on host PC and open <code>http://localhost:8080/</code> ${customSuffix || 'for live controls.'}`
          : `⚠️ Connecting to local server (<code>start_server.bat</code>)... Showing last synced snapshot and auto-retrying in background.`);
    return `<div class="auto-alert-banner auto-alert-warning"><span class="auto-alert-text">${text}</span><div class="auto-row">${openTunnelBtn}<button type="button" class="auto-btn auto-btn-ghost" id="btnAutoBannerRetry">↻ Retry Live</button></div></div>`;
  }

  function renderCredentials(body) {
    const cs = getCloudState();
    if (cs.configured && cs.signedIn && !cs.canAccessEbs) {
      body.innerHTML = `
        ${renderNeedAccessBanner('ebs_access', 'Need EBS Access', 'Your account does not currently have EBS access. An Owner or User-Manager can approve your request in-app.')}
        <div class="auto-panel">
          <div class="auto-panel-title"><span>🔒 EBS Credentials &amp; Password Rotation (Restricted)</span></div>
          <div style="font-size:12px; opacity:0.88; line-height:1.5;">
            You can continue using all BOM Verification, Observation, Modification, and last synced Archive views without interruption.
            Only admins with <code>can_access_ebs</code> permission can view EBS rotation updates, trigger live syncs, or manage EBS credentials.
          </div>
        </div>
      `;
      wireNeedAccessButtons(body);
      return;
    }
    const pw = (_lastStatus && _lastStatus.passwordRotation) || {};
    const meta = pw.credentialsMeta || {};
    const offlineCredBanner = buildModeBannerHtml('to unlock &amp; edit EBS User ID / Password securely.');
    const userIdDisplay = meta.userId
      ? esc(meta.userId)
      : ((!_isLocalLive && pw.rotatedThisMonth) ? 'Protected (Live Host)' : '(Not set)');
    const vaultPillVal = meta.passwordConfigured
      ? `configured (${meta.passwordSource})`
      : ((!_isLocalLive && pw.rotatedThisMonth) ? 'configured (live host only)' : 'not_configured');
    const rotatedDisplay = meta.rotatedAt
      ? esc(String(meta.rotatedAt).slice(0, 19).replace('T', ' '))
      : ((!_isLocalLive && pw.rotatedThisMonth) ? esc(`${pw.currentMonth || 'Current month'} (verified)`) : '—');
    const testPillVal = meta.lastTestStatus
      ? meta.lastTestStatus
      : ((!_isLocalLive && pw.rotatedThisMonth) ? 'live host only' : 'untested');
    const cloudEbsHandoverHtml = (cs.configured && cs.signedIn && (cs.isOwner || cs.canAccessEbs))
      ? `<div class="auto-panel" style="margin-top:12px;">
          <div class="auto-panel-title"><span>Cloud EBS Status / Handover Notice</span></div>
          <div style="font-size:11.5px; opacity:0.85; margin-bottom:8px;">If an employee's EBS ID is deactivated, mark the cloud state below so active Owners/Admins get an in-app alert while the last synced BOM archive stays live for everyone.</div>
          <div class="auto-row">
            <select id="selCloudEbsStatus" style="padding:7px 10px;border-radius:8px;border:1px solid #64748b;background:#0f172a;color:#f8fafc;font-size:12px;">
              <option value="active">active (Live EBS reachable)</option>
              <option value="archive_only">archive_only (Frozen last synced snapshot)</option>
              <option value="deactivated">deactivated (EBS ID deactivated — handover needed)</option>
              <option value="unreachable">unreachable (Outside office network)</option>
            </select>
            <button type="button" class="auto-btn auto-btn-warn" id="btnReportCloudEbsStatus">📢 Update Cloud EBS Status</button>
            <span id="msgCloudEbsStatus" style="font-size:12px;"></span>
          </div>
        </div>`
      : '';
    body.innerHTML = `
      ${offlineCredBanner}
      <div class="auto-alert-banner auto-alert-${esc(pw.severity || 'info')}">
        <span>${esc(pw.message || 'Monthly EBS password rotation policy: 1st to 5th of every month (Asia/Dhaka).')}</span>
      </div>
      <div class="auto-panel">
        <div class="auto-panel-title"><span>Admin-Only Secure EBS Credential Management (Machine-Scoped DPAPI Vault — User-Profile Independent)</span></div>
        <div style="font-size:11.5px; color:#94a3b8; margin-bottom:10px;">
          Passwords are <strong>never</strong> stored in plaintext, browser localStorage, frontend JS, or Google Drive. Stored encrypted via <strong>LocalMachine DPAPI</strong> (works across <em>all</em> Windows user profiles &amp; Task Scheduler accounts on this host PC) or <code>WBOM_EBS_PASS</code> env var.
        </div>
        <div class="auto-form-grid" style="margin-bottom:12px;">
          <div class="auto-kpi-card"><div class="auto-kpi-label">Configured User ID</div><div class="auto-kpi-value">${userIdDisplay}</div></div>
          <div class="auto-kpi-card"><div class="auto-kpi-label">Vault Password</div><div class="auto-kpi-value">${statusPill(vaultPillVal)}</div></div>
          <div class="auto-kpi-card"><div class="auto-kpi-label">Last Rotated</div><div class="auto-kpi-value">${rotatedDisplay}</div></div>
          <div class="auto-kpi-card"><div class="auto-kpi-label">Last Connection Test</div><div class="auto-kpi-value">${statusPill(testPillVal)}</div></div>
        </div>
        <div class="auto-form-grid">
          <label class="auto-field">EBS User ID <input type="text" id="inpAutoEbsUser" value="${esc(meta.userId || '')}" placeholder="Authorized EBS User ID" ${!_isLocalLive ? 'disabled' : ''}></label>
          <label class="auto-field">New EBS Password (masked) <input type="password" id="inpAutoEbsPass" autocomplete="new-password" placeholder="Enter new monthly password" ${!_isLocalLive ? 'disabled' : ''}></label>
        </div>
        <div class="auto-row" style="margin-top:12px;">
          <label style="font-size:11.5px; display:inline-flex; gap:6px; align-items:center;"><input type="checkbox" id="chkAutoValidateOnSave"> Test EBS endpoint before activating</label>
          <button type="button" class="auto-btn auto-btn-success" id="btnAutoSaveCreds" ${!_isLocalLive ? 'disabled' : ''}>🔐 Save to Vault</button>
          <button type="button" class="auto-btn auto-btn-primary" id="btnAutoTestConn" ${!_isLocalLive ? 'disabled' : ''}>🔌 Test Connection &amp; Report Access</button>
        </div>
        <div id="autoCredMsg" style="margin-top:10px; font-size:12px;"></div>
      </div>
      ${cloudEbsHandoverHtml}
    `;
    const btnCloudEbs = document.getElementById('btnReportCloudEbsStatus');
    if (btnCloudEbs) {
      btnCloudEbs.onclick = async () => {
        const msg = document.getElementById('msgCloudEbsStatus');
        const stVal = document.getElementById('selCloudEbsStatus').value;
        btnCloudEbs.disabled = true;
        try {
          await window.SupabaseBridge.reportEbsStatus(stVal, `Marked ${stVal} via Control Center. Last synced BOM archive remains available.`);
          if (msg) msg.innerHTML = '<span style="color:#4ade80;">✓ Cloud status updated &amp; active admins notified.</span>';
          await refreshStatus();
        } catch (e) {
          if (msg) msg.innerHTML = `<span style="color:#f87171;">${esc(e.message)}</span>`;
        } finally {
          btnCloudEbs.disabled = false;
        }
      };
    }
    const saveBtn = document.getElementById('btnAutoSaveCreds');
    const testBtn = document.getElementById('btnAutoTestConn');
    const credRetryBtn = document.getElementById('btnAutoBannerRetry');
    if (credRetryBtn) credRetryBtn.onclick = async () => { await refreshStatus(true); renderCredentials(body); };
    if (saveBtn) {
      saveBtn.onclick = async () => {
        const msg = document.getElementById('autoCredMsg');
        const userId = document.getElementById('inpAutoEbsUser').value.trim();
        const password = document.getElementById('inpAutoEbsPass').value;
        const testConnection = document.getElementById('chkAutoValidateOnSave').checked;
        if (!userId || !password) { msg.innerHTML = '<span style="color:#f87171;">User ID and new password are required.</span>'; return; }
        saveBtn.disabled = true;
        if (testBtn) testBtn.disabled = true;
        msg.innerHTML = testConnection
          ? '<span style="color:#38bdf8;">Encrypting into DPAPI vault &amp; testing real EBS login (~2–5s)...</span>'
          : '<span style="color:#38bdf8;">Encrypting into DPAPI vault...</span>';
        try {
          const r = await autoApi('/api/automation/password-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, password, testConnection }),
            timeoutMs: testConnection ? 60000 : 20000,
          });
          document.getElementById('inpAutoEbsPass').value = '';
          const linksHtml = (Array.isArray(r.discoveredLinks) && r.discoveredLinks.length)
            ? `<div style="margin-top:6px;font-size:11.5px;color:#334155;"><strong>Discovered links:</strong> ${r.discoveredLinks.slice(0, 8).map(l => `<code>${esc(l.label)}</code>`).join(' · ')}</div>`
            : '';
          const finalMsgHtml = r.ok
            ? `<span style="color:#4ade80;">✓ Stored securely for ${esc(r.rotationMonth)}.</span> ${esc(r.errorSafe || '')}${linksHtml}`
            : `<span style="color:#f87171;">✗ ${esc(r.errorSafe || r.error || 'Failed')}</span>`;
          await refreshStatus();
          renderActiveTab();
          const refreshedMsg = document.getElementById('autoCredMsg');
          if (refreshedMsg) refreshedMsg.innerHTML = finalMsgHtml;
        } catch (e) {
          msg.innerHTML = `<span style="color:#f87171;">Error: ${esc(e.message)}</span>`;
        } finally {
          saveBtn.disabled = false;
          if (testBtn) testBtn.disabled = false;
        }
      };
    }
    if (testBtn) {
      testBtn.onclick = async () => {
        const msg = document.getElementById('autoCredMsg');
        testBtn.disabled = true;
        if (saveBtn) saveBtn.disabled = true;
        msg.innerHTML = '<span style="color:#38bdf8;">Testing real EBS login (~2–5s)...</span>';
        try {
          const r = await autoApi('/api/automation/ebs-test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
            timeoutMs: 30000,
          });
          const linksHtml = (Array.isArray(r.discoveredLinks) && r.discoveredLinks.length)
            ? `<div style="margin-top:6px;font-size:11.5px;color:#334155;"><strong>Discovered links:</strong> ${r.discoveredLinks.slice(0, 8).map(l => `<code>${esc(l.label)}</code>`).join(' · ')}</div>`
            : '';
          msg.innerHTML = `${statusPill(r.status || (r.ok ? 'passed' : 'failed'))} ${esc(r.errorSafe || 'Connection verified.')}${linksHtml}`;
          await refreshStatus();
        } catch (e) {
          msg.innerHTML = `<span style="color:#f87171;">Error: ${esc(e.message)}</span>`;
        } finally {
          testBtn.disabled = false;
          if (saveBtn) saveBtn.disabled = false;
        }
      };
    }
  }

  async function renderSettings(body) {
    if (!_isLocalLive) {
      body.innerHTML = '<div class="auto-alert-banner auto-alert-warning">⚠️ Admin Settings can only be edited when connected to the local host server (<code>start_server.bat</code>).</div>';
      return;
    }
    if (!_lastSettings) {
      try {
        const r = await autoApi('/api/automation/settings');
        if (r && r.ok) _lastSettings = r.settings;
      } catch (e) {
        body.innerHTML = `<div class="auto-alert-banner auto-alert-critical">Unable to load Admin Settings: ${esc(e.message)}</div>`;
        return;
      }
    }
    const s = _lastSettings || {};
    const ebs = s.ebs || {};
    const orgs = ebs.orgMappings || {};
    const ms = s.monthlyScheduler || {};
    const ds = s.dailyScheduler || {};
    const ret = s.retention || {};

    body.innerHTML = `
      <div class="auto-panel">
        <div class="auto-panel-title"><span>EBS Integration &amp; Inventory Organization Mappings</span></div>
        <div class="auto-form-grid">
          <label class="auto-field">Integration Method
            <select id="setEbsMethod">
              <option value="disabled" ${ebs.integrationMethod === 'disabled' ? 'selected' : ''}>disabled (Local / Drive only)</option>
              <option value="scheduled_export" ${ebs.integrationMethod === 'scheduled_export' ? 'selected' : ''}>scheduled_export (IT Drop Folder)</option>
              <option value="api" ${ebs.integrationMethod === 'api' ? 'selected' : ''}>api (Approved Oracle EBS API)</option>
              <option value="rpa_authorized" ${ebs.integrationMethod === 'rpa_authorized' ? 'selected' : ''}>rpa_authorized (IT-Approved RPA)</option>
            </select>
          </label>
          <label class="auto-field">EBS Endpoint URL <input id="setEbsUrl" value="${esc(ebs.endpointUrl || '')}" placeholder="https://erpservice.waltonbd.com/..."></label>
          <label class="auto-field">Scheduled Export Drop Folder <input id="setEbsDrop" value="${esc(ebs.scheduledExportDropDir || '')}" placeholder="e.g. D:\\EBS_Exports"></label>
          <label class="auto-field">RAC Org ID <input id="setOrgRac" value="${esc((orgs.RAC && orgs.RAC.orgId) || '')}" placeholder="Verified RAC Org ID"></label>
          <label class="auto-field">CAC Org ID <input id="setOrgCac" value="${esc((orgs.CAC && orgs.CAC.orgId) || '')}" placeholder="Verified CAC Org ID"></label>
          <label class="auto-field">Chiller Org ID <input id="setOrgChiller" value="${esc((orgs.Chiller && orgs.Chiller.orgId) || '')}" placeholder="Verified Chiller Org ID"></label>
        </div>
        <div class="auto-row" style="margin-top:10px;"><button type="button" class="auto-btn auto-btn-primary" id="btnSaveEbsSet">Save EBS Settings</button><span id="msgSaveEbsSet" style="font-size:12px;"></span></div>
      </div>

      <div class="auto-panel">
        <div class="auto-panel-title"><span>Schedulers &amp; 3-Day Rolling Retention Policy (Asia/Dhaka)</span></div>
        <div class="auto-form-grid">
          <label class="auto-field">Monthly Enabled <select id="setMonEn"><option value="false" ${!ms.enabled ? 'selected' : ''}>Disabled</option><option value="true" ${ms.enabled ? 'selected' : ''}>Enabled</option></select></label>
          <label class="auto-field">Monthly Day / Time <input id="setMonTime" value="${esc(ms.timeHHMM || '06:00')}" placeholder="HH:MM"></label>
          <label class="auto-field">Daily Enabled <select id="setDayEn"><option value="false" ${!ds.enabled ? 'selected' : ''}>Disabled</option><option value="true" ${ds.enabled ? 'selected' : ''}>Enabled</option></select></label>
          <label class="auto-field">Daily Time (HH:MM) <input id="setDayTime" value="${esc(ds.timeHHMM || '07:00')}" placeholder="HH:MM"></label>
          <label class="auto-field">Daily Archive Retention (runs) <input type="number" min="1" max="30" id="setRetDays" value="${esc(ret.dailySuccessfulRuns || 3)}"></label>
        </div>
        <div class="auto-row" style="margin-top:10px;"><button type="button" class="auto-btn auto-btn-success" id="btnSaveSchedSet">Save Scheduler &amp; Retention</button><span id="msgSaveSchedSet" style="font-size:12px;"></span></div>
      </div>

      <div class="auto-panel">
        <div class="auto-panel-title"><span>Google Drive OAuth 2.0 Write Setup (Windows DPAPI Vault)</span></div>
        <div style="font-size:12px;color:#475569;margin-bottom:8px;">Paste your authorized Google OAuth 2.0 JSON (<code>client_id</code>, <code>client_secret</code>, <code>refresh_token</code>) to enable automated monthly Drive uploads. Stored encrypted via Windows DPAPI — never in plaintext or localStorage.</div>
        <label class="auto-field">OAuth Authorized User JSON (write-only)
          <textarea id="inpGDriveOauthJson" rows="3" placeholder='{"type":"authorized_user","client_id":"...","client_secret":"...","refresh_token":"..."}' style="width:100%;font-family:monospace;font-size:11.5px;padding:6px;border:1px solid #cbd5e1;border-radius:6px;"></textarea>
        </label>
        <div class="auto-row" style="margin-top:10px;">
          <button type="button" class="auto-btn auto-btn-success" id="btnSaveGDriveOauth">🔒 Save &amp; Test Drive Upload Auth</button>
          <button type="button" class="auto-btn auto-btn-primary" id="btnTestGDriveOauth">🔌 Test Existing Drive Auth</button>
          <span id="msgGDriveOauth" style="font-size:12px;"></span>
        </div>
      </div>
    `;

    document.getElementById('btnSaveEbsSet').onclick = async () => {
      const m = document.getElementById('msgSaveEbsSet');
      const r = await autoApi('/api/automation/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: 'ebs',
          patch: {
            integrationMethod: document.getElementById('setEbsMethod').value,
            endpointUrl: document.getElementById('setEbsUrl').value.trim(),
            scheduledExportDropDir: document.getElementById('setEbsDrop').value.trim(),
            orgMappings: {
              RAC: { orgId: document.getElementById('setOrgRac').value.trim() },
              CAC: { orgId: document.getElementById('setOrgCac').value.trim() },
              Chiller: { orgId: document.getElementById('setOrgChiller').value.trim() },
            },
          },
        }),
      });
      m.innerHTML = r.ok ? '<span style="color:#4ade80;">✓ Saved</span>' : `<span style="color:#f87171;">${esc(r.error)}</span>`;
      _lastSettings = null;
      await refreshStatus();
    };

    document.getElementById('btnSaveSchedSet').onclick = async () => {
      const m = document.getElementById('msgSaveSchedSet');
      await autoApi('/api/automation/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'monthlyScheduler', patch: { enabled: document.getElementById('setMonEn').value === 'true', timeHHMM: document.getElementById('setMonTime').value.trim() } }),
      });
      await autoApi('/api/automation/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'dailyScheduler', patch: { enabled: document.getElementById('setDayEn').value === 'true', timeHHMM: document.getElementById('setDayTime').value.trim() } }),
      });
      const r = await autoApi('/api/automation/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'retention', patch: { dailySuccessfulRuns: parseInt(document.getElementById('setRetDays').value, 10) || 3 } }),
      });
      m.innerHTML = r.ok ? '<span style="color:#4ade80;">✓ Saved</span>' : `<span style="color:#f87171;">${esc(r.error)}</span>`;
      _lastSettings = null;
      await refreshStatus();
    };

    const gdSaveBtn = document.getElementById('btnSaveGDriveOauth');
    const gdTestBtn = document.getElementById('btnTestGDriveOauth');
    if (gdSaveBtn) {
      gdSaveBtn.onclick = async () => {
        const m = document.getElementById('msgGDriveOauth');
        const credentialsJson = document.getElementById('inpGDriveOauthJson').value.trim();
        if (!credentialsJson) { m.innerHTML = '<span style="color:#f87171;">Paste OAuth JSON first.</span>'; return; }
        gdSaveBtn.disabled = true;
        m.innerHTML = '<span style="color:#38bdf8;">Encrypting &amp; testing Google Drive API v3...</span>';
        try {
          const r = await autoApi('/api/automation/gdrive-auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credentialsJson, testConnection: true }),
            timeoutMs: 30000,
          });
          document.getElementById('inpGDriveOauthJson').value = '';
          m.innerHTML = r.ok
            ? `<span style="color:#4ade80;">✓ Connected (${esc(r.folderName || 'Drive OK')})</span>`
            : `<span style="color:#f87171;">✗ ${esc(r.errorSafe || r.error || 'Failed')}</span>`;
          _lastSettings = null;
          await refreshStatus();
        } catch (e) {
          m.innerHTML = `<span style="color:#f87171;">${esc(e.message)}</span>`;
        } finally {
          gdSaveBtn.disabled = false;
        }
      };
    }
    if (gdTestBtn) {
      gdTestBtn.onclick = async () => {
        const m = document.getElementById('msgGDriveOauth');
        gdTestBtn.disabled = true;
        m.innerHTML = '<span style="color:#38bdf8;">Testing existing Drive OAuth token...</span>';
        try {
          const r = await autoApi('/api/automation/gdrive-test', { method: 'POST', body: '{}', timeoutMs: 25000 });
          m.innerHTML = r.ok
            ? `<span style="color:#4ade80;">✓ Connected (${esc(r.folderName || 'Drive OK')})</span>`
            : `<span style="color:#f87171;">✗ ${esc(r.errorSafe || r.status || 'Not configured')}</span>`;
        } catch (e) {
          m.innerHTML = `<span style="color:#f87171;">${esc(e.message)}</span>`;
        } finally {
          gdTestBtn.disabled = false;
        }
      };
    }
  }

  async function renderAccess(body) {
    const sb = window.SupabaseBridge;
    const cs = getCloudState();
    if (!sb || !cs.configured) {
      body.innerHTML = `
        <div class="auto-alert-banner auto-alert-info">
          <span class="auto-alert-text">☁️ <strong>PC-Independent Cloud Auth &amp; Multi-Owner RBAC (Supabase Free)</strong> is ready to connect. Zero credit card required.</span>
        </div>
        <div class="auto-panel">
          <div class="auto-panel-title"><span>3-Step Setup (2 Minutes)</span></div>
          <ol style="font-size:12px; line-height:1.75; padding-left:18px; margin:0;">
            <li>Create a free project at <strong>supabase.com</strong> (no credit card required).</li>
            <li>Open <strong>SQL Editor</strong> → paste the full contents of <code>supabase_schema.sql</code> → click <strong>Run</strong>.</li>
            <li>Copy <strong>Project URL</strong> &amp; public <strong>anon key</strong> into <code>supabase_config.js</code>, then push (or add <code>SUPABASE_URL</code> &amp; <code>SUPABASE_ANON_KEY</code> to GitHub Repo Secrets for automatic 3-day keep-alive).</li>
          </ol>
          <div style="font-size:11.5px; opacity:0.8; margin-top:10px;">
            Once connected: the <strong>1st account</strong> that signs up becomes Primary Owner. You can add multiple Owners/Admins, transfer ownership safely, control who has <code>EBS Access</code>, and send/approve instant in-app <strong>Need Access</strong> notifications — all even when this PC is completely off!
          </div>
        </div>
      `;
      return;
    }

    if (!cs.signedIn) {
      body.innerHTML = `
        <div class="auto-panel" style="max-width:480px; margin:0 auto;">
          <div class="auto-panel-title"><span>🔐 Cloud Sign In (PC-Independent Access)</span></div>
          <div style="font-size:11.5px; opacity:0.82; margin-bottom:12px;">
            Sign in with your dashboard Email &amp; Password from anywhere in the world. Separate from Oracle EBS credentials — last synced BOM data stays viewable even if EBS is offline or deactivated.
          </div>
          <div class="auto-form-grid" style="grid-template-columns:1fr;">
            <label class="auto-field">Display Name (only for Sign Up)<input type="text" id="inpSbName" placeholder="e.g. Nazrul Islam"></label>
            <label class="auto-field">Email<input type="email" id="inpSbEmail" placeholder="name@company.com" autocomplete="username"></label>
            <label class="auto-field">Password<input type="password" id="inpSbPass" placeholder="Minimum 6 characters" autocomplete="current-password"></label>
          </div>
          <div class="auto-row" style="margin-top:12px;">
            <button type="button" class="auto-btn auto-btn-primary" id="btnSbSignIn">Sign In</button>
            <button type="button" class="auto-btn auto-btn-success" id="btnSbSignUp">Create Account</button>
          </div>
          <div id="msgSbAuth" style="margin-top:10px; font-size:12px;"></div>
          <div style="font-size:10.5px; opacity:0.7; margin-top:10px;">
            Note: The very first account registered automatically becomes <strong>Primary Owner</strong>. Subsequent accounts start as <strong>Archive Read-Only Viewer</strong> until approved by an Owner.
          </div>
        </div>
      `;
      const msg = document.getElementById('msgSbAuth');
      const doAuth = async (mode) => {
        const email = document.getElementById('inpSbEmail').value.trim();
        const pass = document.getElementById('inpSbPass').value;
        const name = document.getElementById('inpSbName').value.trim();
        if (!email || !pass) { msg.innerHTML = '<span style="color:#f87171;">Email and password are required.</span>'; return; }
        msg.innerHTML = '<span style="color:#38bdf8;">Authenticating...</span>';
        try {
          if (mode === 'in') {
            await sb.signIn(email, pass);
            await refreshStatus();
          } else {
            const r = await sb.signUp(email, pass, name);
            msg.innerHTML = `<span style="color:#4ade80;">${esc(r.message)}</span>`;
            if (!r.signedIn) return;
          }
          renderAccess(body);
        } catch (e) {
          msg.innerHTML = `<span style="color:#f87171;">${esc(e.message)}</span>`;
        }
      };
      document.getElementById('btnSbSignIn').onclick = () => doAuth('in');
      document.getElementById('btnSbSignUp').onclick = () => doAuth('up');
      return;
    }

    const p = cs.profile || {};
    const notifs = cs.notifications || [];
    const unreadCount = notifs.filter(n => !n.is_read).length;
    const pendingReqs = cs.pendingRequests || [];

    const requestSection = (!cs.canAccessEbs || !cs.canManageDrive || !cs.isAdmin)
      ? `<div class="auto-panel" style="margin-bottom:12px;">
          <div class="auto-panel-title"><span>🔔 Need Access? Request Permissions</span></div>
          <div class="auto-row">
            ${!cs.canAccessEbs ? (cs.hasPendingEbsRequest ? '<span class="auto-pill auto-pill-amber">● EBS Access Pending</span>' : '<button type="button" class="auto-btn auto-btn-warn" data-req-cap="ebs_access">Request EBS Access</button>') : ''}
            ${!cs.canManageDrive ? (cs.hasPendingDriveRequest ? '<span class="auto-pill auto-pill-amber">● Drive Access Pending</span>' : '<button type="button" class="auto-btn auto-btn-primary" data-req-cap="drive_access">Request Drive Access</button>') : ''}
            ${!cs.isAdmin ? (cs.hasPendingAdminRequest ? '<span class="auto-pill auto-pill-amber">● Admin Role Pending</span>' : '<button type="button" class="auto-btn auto-btn-ghost" data-req-cap="admin_access">Request Admin Role</button>') : ''}
          </div>
        </div>`
      : '';

    const notifsHtml = notifs.length === 0
      ? '<div style="font-size:12px; opacity:0.75;">No notifications yet.</div>'
      : notifs.slice(0, 12).map(n => `
          <div class="auto-notif-item ${n.is_read ? '' : 'unread'}">
            <div>
              <div class="auto-notif-title">${n.is_read ? '' : '● '}${esc(n.title)}</div>
              <div class="auto-notif-msg">${esc(n.message)}</div>
            </div>
            <div class="auto-notif-time">${esc(String(n.created_at || '').slice(0, 16).replace('T', ' '))}</div>
          </div>
        `).join('');

    let adminHtml = '';
    if (cs.canManageUsers) {
      let users = [];
      try { users = await sb.fetchAllUsers(); } catch (e) {}
      const reqTableHtml = pendingReqs.length === 0
        ? '<div style="font-size:12px; opacity:0.75;">No pending access requests.</div>'
        : `<div class="auto-table-wrap"><table class="auto-table"><thead><tr><th>User</th><th>Requested</th><th>Reason</th><th>Date</th><th>Action</th></tr></thead><tbody>
            ${pendingReqs.map(r => `
              <tr>
                <td><strong>${esc(r.requester_email)}</strong></td>
                <td>${statusPill(r.capability)}</td>
                <td style="white-space:normal;max-width:220px;">${esc(r.reason || '—')}</td>
                <td>${esc(String(r.created_at || '').slice(0, 16).replace('T', ' '))}</td>
                <td>
                  <button type="button" class="auto-btn auto-btn-success" data-rev-id="${esc(r.id)}" data-rev-dec="approved">Approve</button>
                  <button type="button" class="auto-btn auto-btn-danger" data-rev-id="${esc(r.id)}" data-rev-dec="rejected">Reject</button>
                </td>
              </tr>
            `).join('')}
          </tbody></table></div>`;

      const usersRowsHtml = users.map(u => {
        const isSelf = cs.user && u.user_id === cs.user.id;
        const canEditRow = cs.isOwner || u.role !== 'owner';
        return `
          <tr data-uid="${esc(u.user_id)}">
            <td><strong>${esc(u.email)}</strong>${isSelf ? ' <span class="auto-pill auto-pill-blue">You</span>' : ''}</td>
            <td>
              <select class="sb-role-sel" ${!canEditRow ? 'disabled' : ''}>
                <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>viewer</option>
                <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
                ${cs.isOwner ? `<option value="owner" ${u.role === 'owner' ? 'selected' : ''}>owner</option>` : ''}
              </select>
            </td>
            <td><label class="auto-perm-chk"><input type="checkbox" class="sb-chk-active" ${u.is_active ? 'checked' : ''} ${!canEditRow ? 'disabled' : ''}> Active</label></td>
            <td><label class="auto-perm-chk"><input type="checkbox" class="sb-chk-ebs" ${u.can_access_ebs ? 'checked' : ''} ${!canEditRow ? 'disabled' : ''}> EBS</label></td>
            <td><label class="auto-perm-chk"><input type="checkbox" class="sb-chk-drive" ${u.can_manage_drive ? 'checked' : ''} ${!canEditRow ? 'disabled' : ''}> Drive</label></td>
            <td><label class="auto-perm-chk"><input type="checkbox" class="sb-chk-users" ${u.can_manage_users ? 'checked' : ''} ${!canEditRow ? 'disabled' : ''}> Users</label></td>
            <td>
              <div class="auto-row">
                <button type="button" class="auto-btn auto-btn-primary sb-save-user" ${!canEditRow ? 'disabled' : ''}>Save</button>
                ${(cs.isOwner && !isSelf && u.is_active && u.role !== 'owner') ? '<button type="button" class="auto-btn auto-btn-warn sb-transfer-owner">Make Owner / Transfer</button>' : ''}
              </div>
            </td>
          </tr>
        `;
      }).join('');

      adminHtml = `
        <div class="auto-panel" style="margin-bottom:12px;">
          <div class="auto-panel-title"><span>📥 Pending Access Requests (${pendingReqs.length})</span></div>
          ${reqTableHtml}
        </div>
        <div class="auto-panel">
          <div class="auto-panel-title">
            <span>👑 Multi-Owner &amp; Admin Team Access</span>
            <div class="auto-row">
              ${(cs.isOwner || cs.canAccessEbs) ? '<button type="button" class="auto-btn auto-btn-success" id="btnSyncSnapToCloud">☁️ Push Current Snapshot → Cloud</button>' : ''}
            </div>
          </div>
          <div style="font-size:11.5px; opacity:0.8; margin-bottom:8px;">Multiple Owners are supported. Safety lock prevents removing or demoting the last remaining active Owner.</div>
          <div id="msgAdminUsers" style="font-size:12px; margin-bottom:8px;"></div>
          <div class="auto-table-wrap">
            <table class="auto-table">
              <thead><tr><th>Email</th><th>Role</th><th>Status</th><th>EBS Access</th><th>Drive</th><th>Manage Users</th><th>Actions</th></tr></thead>
              <tbody>${usersRowsHtml || '<tr><td colspan="7">No users found.</td></tr>'}</tbody>
            </table>
          </div>
        </div>
      `;
    }

    body.innerHTML = `
      <div class="auto-panel" style="margin-bottom:12px;">
        <div class="auto-panel-title">
          <span>👤 Signed in: ${esc(p.email || (cs.user && cs.user.email) || '')}</span>
          <div class="auto-row">
            <button type="button" class="auto-btn auto-btn-ghost" id="btnSbRefresh">↻ Refresh</button>
            <button type="button" class="auto-btn auto-btn-danger" id="btnSbSignOut">Sign Out</button>
          </div>
        </div>
        <div class="auto-kpi-grid">
          <div class="auto-kpi-card"><div class="auto-kpi-label">Role</div><div class="auto-kpi-value">${statusPill(p.role || 'viewer')}</div></div>
          <div class="auto-kpi-card"><div class="auto-kpi-label">EBS Access</div><div class="auto-kpi-value">${statusPill(cs.canAccessEbs ? 'active' : 'need access')}</div></div>
          <div class="auto-kpi-card"><div class="auto-kpi-label">Drive Management</div><div class="auto-kpi-value">${statusPill(cs.canManageDrive ? 'active' : 'read only')}</div></div>
          <div class="auto-kpi-card"><div class="auto-kpi-label">User Management</div><div class="auto-kpi-value">${statusPill(cs.canManageUsers ? 'active' : 'disabled')}</div></div>
        </div>
      </div>
      ${requestSection}
      <div class="auto-panel" style="margin-bottom:12px;">
        <div class="auto-panel-title">
          <span>🔔 In-App Notifications (${unreadCount} unread)</span>
          ${unreadCount > 0 ? '<button type="button" class="auto-btn auto-btn-ghost" id="btnSbMarkRead">Mark all read</button>' : ''}
        </div>
        ${notifsHtml}
      </div>
      ${adminHtml}
    `;

    wireNeedAccessButtons(body);
    document.getElementById('btnSbSignOut').onclick = async () => { await sb.signOut(); await refreshStatus(); renderAccess(body); };
    document.getElementById('btnSbRefresh').onclick = async () => { await sb.refreshAll(); await refreshStatus(); renderAccess(body); };
    const markBtn = document.getElementById('btnSbMarkRead');
    if (markBtn) markBtn.onclick = async () => { await sb.markAllNotificationsRead(); renderAccess(body); };

    body.querySelectorAll('[data-rev-id]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-rev-id');
        const dec = btn.getAttribute('data-rev-dec');
        const note = window.prompt(`Optional note for ${dec}:`, '') || '';
        btn.disabled = true;
        try {
          await sb.reviewAccessRequest(id, dec, note);
          renderAccess(body);
        } catch (e) {
          alert('Review failed: ' + e.message);
          btn.disabled = false;
        }
      };
    });

    body.querySelectorAll('.sb-save-user').forEach(btn => {
      btn.onclick = async () => {
        const tr = btn.closest('tr');
        const msgEl = document.getElementById('msgAdminUsers');
        btn.disabled = true;
        try {
          await sb.updateUserAccess({
            userId: tr.getAttribute('data-uid'),
            role: tr.querySelector('.sb-role-sel').value,
            isActive: tr.querySelector('.sb-chk-active').checked,
            canAccessEbs: tr.querySelector('.sb-chk-ebs').checked,
            canManageDrive: tr.querySelector('.sb-chk-drive').checked,
            canManageUsers: tr.querySelector('.sb-chk-users').checked,
          });
          if (msgEl) msgEl.innerHTML = '<span style="color:#4ade80;">✓ Permissions updated.</span>';
          renderAccess(body);
        } catch (e) {
          if (msgEl) msgEl.innerHTML = `<span style="color:#f87171;">${esc(e.message)}</span>`;
          btn.disabled = false;
        }
      };
    });

    body.querySelectorAll('.sb-transfer-owner').forEach(btn => {
      btn.onclick = async () => {
        const tr = btn.closest('tr');
        const email = tr.querySelector('strong').textContent;
        const ok = window.confirm(`Grant OWNER role to ${email}?\n\nPress OK to promote ${email} to Owner (you will step down to Admin while keeping Archive view).`);
        if (!ok) return;
        const msgEl = document.getElementById('msgAdminUsers');
        btn.disabled = true;
        try {
          await sb.transferOwnership(tr.getAttribute('data-uid'), true);
          if (msgEl) msgEl.innerHTML = `<span style="color:#4ade80;">✓ Ownership transferred to ${esc(email)}.</span>`;
          renderAccess(body);
        } catch (e) {
          if (msgEl) msgEl.innerHTML = `<span style="color:#f87171;">${esc(e.message)}</span>`;
          btn.disabled = false;
        }
      };
    });

    const syncCloudBtn = document.getElementById('btnSyncSnapToCloud');
    if (syncCloudBtn) {
      syncCloudBtn.onclick = async () => {
        const msgEl = document.getElementById('msgAdminUsers');
        syncCloudBtn.disabled = true;
        if (msgEl) msgEl.innerHTML = '<span style="color:#38bdf8;">Publishing snapshot metadata to Supabase cloud archive...</span>';
        try {
          await sb.syncSnapshotToCloud(_lastStatus || window.BOM_AUTOMATION_SNAPSHOT);
          if (msgEl) msgEl.innerHTML = '<span style="color:#4ade80;">✓ Snapshot metadata synced to Supabase cloud archive!</span>';
          await refreshStatus();
        } catch (e) {
          if (msgEl) msgEl.innerHTML = `<span style="color:#f87171;">${esc(e.message)}</span>`;
        } finally {
          syncCloudBtn.disabled = false;
        }
      };
    }
  }

  async function renderAudit(body) {
    const cs = getCloudState();
    if (!_isLocalLive) {
      if (cs.configured && cs.signedIn && cs.canManageUsers) {
        body.innerHTML = '<div class="auto-panel">Loading cloud audit logs...</div>';
        try {
          const logs = await window.SupabaseBridge.fetchAuditLogs(80);
          body.innerHTML = `
            <div class="auto-panel">
              <div class="auto-panel-title"><span>Cloud Security &amp; Handover Audit Log (Append-Only)</span></div>
              <div class="auto-table-wrap">
                <table class="auto-table">
                  <thead><tr><th>Timestamp</th><th>Action</th><th>Outcome</th><th>Actor</th><th>Details</th></tr></thead>
                  <tbody>
                    ${logs.length === 0 ? '<tr><td colspan="5">No cloud audit entries yet.</td></tr>' : logs.map(l => `
                      <tr>
                        <td>${esc(String(l.occurred_at || '').slice(0, 19).replace('T', ' '))}</td>
                        <td><strong>${esc(l.action)}</strong></td>
                        <td>${statusPill(l.outcome)}</td>
                        <td>${esc(l.actor_email || '—')}</td>
                        <td style="white-space:normal;max-width:340px;">${esc(JSON.stringify(l.details || {}))}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;
        } catch (e) {
          body.innerHTML = `<div class="auto-alert-banner auto-alert-critical">${esc(e.message)}</div>`;
        }
        return;
      }
      body.innerHTML = '<div class="auto-alert-banner auto-alert-warning">⚠️ Audit logs require live host server or Cloud Owner/User-Manager sign-in.</div>';
      return;
    }
    body.innerHTML = '<div class="auto-panel">Loading audit logs...</div>';
    try {
      const r = await autoApi('/api/automation/audit-logs?limit=80');
      const logs = (r && r.logs) || [];
      body.innerHTML = `
        <div class="auto-panel">
          <div class="auto-panel-title"><span>Append-Only Security &amp; Synchronization Audit Log (Secrets Redacted)</span></div>
          <div class="auto-table-wrap">
            <table class="auto-table">
              <thead><tr><th>Timestamp</th><th>Action</th><th>Outcome</th><th>Actor</th><th>Run ID</th><th>Details</th></tr></thead>
              <tbody>
                ${logs.length === 0 ? '<tr><td colspan="6">No audit entries yet.</td></tr>' : logs.map(l => `
                  <tr>
                    <td>${esc(String(l.occurredAt || '').slice(0, 19).replace('T', ' '))}</td>
                    <td><strong>${esc(l.action)}</strong></td>
                    <td>${statusPill(l.outcome)}</td>
                    <td>${esc(l.actor)}</td>
                    <td><code>${esc(l.runId || '—')}</code></td>
                    <td style="white-space:normal;max-width:340px;">${esc(JSON.stringify(l.details || {}))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    } catch (e) {
      body.innerHTML = `<div class="auto-alert-banner auto-alert-critical">${esc(e.message)}</div>`;
    }
  }

  function renderActiveTab() {
    const body = document.getElementById('autoModalBody');
    if (!body) return;
    updateCloudBadges();
    if (_activeTab === 'overview') renderOverview(body);
    else if (_activeTab === 'history') renderHistory(body);
    else if (_activeTab === 'credentials') renderCredentials(body);
    else if (_activeTab === 'access') renderAccess(body);
    else if (_activeTab === 'settings') renderSettings(body);
    else if (_activeTab === 'audit') renderAudit(body);
  }

  async function openModal(tab) {
    if (tab) _activeTab = tab;
    const ov = ensureModal();
    ov.classList.add('open');
    ov.querySelectorAll('.auto-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === _activeTab));
    document.getElementById('autoModalBody').innerHTML = '<div class="auto-panel">Loading live synchronization telemetry...</div>';
    await refreshStatus(!_isLocalLive);
    renderActiveTab();
  }

  function injectHeaderButton() {
    if (document.getElementById('btnHeaderAutomationCenter')) return;
    const cluster = document.querySelector('.header-telemetry-cluster');
    if (!cluster) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btnHeaderAutomationCenter';
    btn.className = 'auto-hdr-btn';
    btn.innerHTML = '<span>⚙️</span> <span class="gdrive-btn-text">Sync Monitor</span>';
    btn.title = 'Open Enterprise BOM Automation, EBS & Google Drive Sync Control Center';
    btn.onclick = () => openModal('overview');
    const gdriveBtn = document.getElementById('btnHeaderGDriveSync');
    if (gdriveBtn && gdriveBtn.parentNode === cluster) {
      cluster.insertBefore(btn, gdriveBtn);
    } else {
      cluster.appendChild(btn);
    }
  }

  window.BomAutomationUI = { openModal, closeModal, refreshStatus };

  document.addEventListener('DOMContentLoaded', () => {
    injectHeaderButton();
    if (window.SupabaseBridge && typeof window.SupabaseBridge.subscribe === 'function') {
      window.SupabaseBridge.subscribe(() => {
        updateCloudBadges();
        if (isModalOpen() && _activeTab === 'access') {
          // Keep badges fresh without disrupting typing in auth forms
        }
      });
      window.SupabaseBridge.init().then(() => {
        updateCloudBadges();
        refreshStatus();
      });
    } else {
      refreshStatus();
    }
  });
})(window);
