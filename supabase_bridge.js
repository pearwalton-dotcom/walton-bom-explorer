/**
 * Walton BOM Explorer — Zero-Dependency Supabase Cloud Auth, Multi-Owner RBAC,
 * In-App "Need Access" Notification & Archive Snapshot Bridge
 * File: supabase_bridge.js
 *
 * Uses native fetch() against Supabase Auth/PostgREST/RPC APIs (zero CDN required).
 * Works on GitHub Pages anywhere in the world with zero PC dependency.
 */
(function (window) {
  'use strict';

  const STORAGE_KEY = 'wbom_sb_session_v1';
  let _session = null;
  let _profile = null;
  let _notifications = [];
  let _pendingRequests = [];
  let _pollTimer = null;
  const _listeners = new Set();

  function getConfig() {
    const cfg = window.WALTON_SUPABASE_CONFIG || {};
    const url = String(cfg.url || '').trim().replace(/\/+$/, '');
    const anonKey = String(cfg.anonKey || '').trim();
    return {
      url,
      anonKey,
      pollIntervalMs: Number(cfg.pollIntervalMs) || 30000,
      archiveFirstMode: cfg.archiveFirstMode !== false,
      configured: Boolean(url.startsWith('https://') && anonKey.length > 20),
    };
  }

  function isConfigured() {
    return getConfig().configured;
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.access_token) return parsed;
    } catch (e) {}
    return null;
  }

  function saveSession(s) {
    _session = s || null;
    try {
      if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      else localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
  }

  function emit() {
    const state = getState();
    _listeners.forEach(fn => {
      try { fn(state); } catch (e) {}
    });
  }

  function subscribe(fn) {
    if (typeof fn === 'function') _listeners.add(fn);
    return () => _listeners.delete(fn);
  }

  function isTokenExpiringSoon(sess) {
    if (!sess || !sess.expires_at) return false;
    return Date.now() >= (Number(sess.expires_at) * 1000) - 60000;
  }

  async function refreshSessionIfNeeded() {
    if (!_session || !_session.refresh_token) return false;
    if (!isTokenExpiringSoon(_session)) return true;
    const cfg = getConfig();
    if (!cfg.configured) return false;
    try {
      const r = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refresh_token: _session.refresh_token }),
      });
      if (!r.ok) {
        saveSession(null);
        _profile = null;
        return false;
      }
      const data = await r.json();
      if (data && data.access_token) {
        saveSession(data);
        return true;
      }
    } catch (e) {}
    return false;
  }

  async function sbFetch(path, options) {
    const cfg = getConfig();
    if (!cfg.configured) throw new Error('Supabase is not configured yet. Add Project URL & anon key to supabase_config.js.');
    const opts = Object.assign({ method: 'GET' }, options || {});
    if (opts.auth !== false && _session) {
      await refreshSessionIfNeeded();
    }
    const headers = Object.assign({
      apikey: cfg.anonKey,
      'Content-Type': 'application/json',
    }, opts.headers || {});
    if (opts.auth !== false && _session && _session.access_token) {
      headers.Authorization = `Bearer ${_session.access_token}`;
    } else if (!headers.Authorization && cfg.anonKey.startsWith('eyJ')) {
      // Only send Authorization: Bearer for legacy JWT anon keys; newer sb_publishable_* keys use apikey header only.
      headers.Authorization = `Bearer ${cfg.anonKey}`;
    }
    const fetchOpts = {
      method: opts.method,
      headers,
    };
    if (opts.body !== undefined) {
      fetchOpts.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }
    const r = await fetch(`${cfg.url}${path}`, fetchOpts);
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    if (!r.ok) {
      const msg = (json && (json.message || json.error_description || json.msg || json.error)) || `HTTP ${r.status}`;
      const err = new Error(String(msg));
      err.status = r.status;
      err.payload = json;
      throw err;
    }
    return json;
  }

  async function signIn(email, password) {
    const data = await sbFetch('/auth/v1/token?grant_type=password', {
      method: 'POST',
      auth: false,
      body: { email: String(email || '').trim().toLowerCase(), password: String(password || '') },
    });
    if (!data || !data.access_token) throw new Error('Sign in succeeded without session token.');
    saveSession(data);
    await refreshAll();
    startPolling();
    return getState();
  }

  async function signUp(email, password, displayName) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const data = await sbFetch('/auth/v1/signup', {
      method: 'POST',
      auth: false,
      body: {
        email: cleanEmail,
        password: String(password || ''),
        data: { display_name: String(displayName || '').trim() || cleanEmail.split('@')[0] },
      },
    });
    if (data && data.access_token) {
      saveSession(data);
      await refreshAll();
      startPolling();
      return { ok: true, signedIn: true, message: 'Account created and signed in.' };
    }
    return {
      ok: true,
      signedIn: false,
      message: 'Account created. Please confirm your email (if enabled in Supabase Auth settings), then sign in.',
    };
  }

  async function signOut() {
    stopPolling();
    if (_session && _session.access_token) {
      try {
        await sbFetch('/auth/v1/logout', { method: 'POST' });
      } catch (e) {}
    }
    saveSession(null);
    _profile = null;
    _notifications = [];
    _pendingRequests = [];
    emit();
  }

  async function fetchMyProfile() {
    if (!_session || !_session.user || !_session.user.id) {
      _profile = null;
      return null;
    }
    const uid = encodeURIComponent(_session.user.id);
    const rows = await sbFetch(`/rest/v1/user_roles?user_id=eq.${uid}&select=*`);
    _profile = Array.isArray(rows) && rows[0] ? rows[0] : null;
    return _profile;
  }

  async function fetchNotifications() {
    if (!_session) { _notifications = []; return []; }
    const rows = await sbFetch('/rest/v1/notifications?select=*&order=created_at.desc&limit=50');
    _notifications = Array.isArray(rows) ? rows : [];
    return _notifications;
  }

  async function fetchAccessRequests() {
    if (!_session) { _pendingRequests = []; return []; }
    const rows = await sbFetch('/rest/v1/access_requests?select=*&order=created_at.desc&limit=50');
    _pendingRequests = Array.isArray(rows) ? rows : [];
    return _pendingRequests;
  }

  async function fetchAllUsers() {
    if (!_session) return [];
    const rows = await sbFetch('/rest/v1/user_roles?select=*&order=role.asc,email.asc');
    return Array.isArray(rows) ? rows : [];
  }

  async function fetchAuditLogs(limit) {
    if (!_session) return [];
    const n = Math.min(200, Math.max(10, Number(limit) || 80));
    const rows = await sbFetch(`/rest/v1/app_audit_logs?select=*&order=occurred_at.desc&limit=${n}`);
    return Array.isArray(rows) ? rows : [];
  }

  async function fetchCloudStatus() {
    if (!_session) return null;
    const [stateRows, cats, runs] = await Promise.all([
      sbFetch('/rest/v1/bom_active_state?id=eq.1&select=*').catch(() => []),
      sbFetch('/rest/v1/bom_category_status?select=*&order=category.asc').catch(() => []),
      sbFetch('/rest/v1/bom_sync_runs?select=*&order=started_at.desc.nullslast&limit=25').catch(() => []),
    ]);
    const st = Array.isArray(stateRows) && stateRows[0] ? stateRows[0] : null;
    if (!st) return null;
    const ebsStatus = String(st.ebs_connection_status || 'archive_only');
    return {
      ok: true,
      cloudMode: true,
      snapshotFallback: ebsStatus !== 'active',
      ebsConnectionStatus: ebsStatus,
      ebsStatusMessage: st.ebs_status_message || 'Showing last synced BOM archive snapshot.',
      liveTunnelUrl: st.live_tunnel_url || '',
      activeSource: {
        priority: st.active_priority || 2,
        label: st.active_source_label || 'Archive Snapshot',
        activeRunId: st.active_run_id || '',
        reportingMonth: st.reporting_month || '',
        sourceSyncedAt: st.source_synced_at || '',
        fallbackReason: ebsStatus === 'active' ? '' : (st.ebs_status_message || ''),
      },
      ebsCapabilities: {
        integrationMethod: ebsStatus === 'active' ? 'cloud_archive' : ebsStatus,
        readyForLiveRetrieval: ebsStatus === 'active',
        blockers: ebsStatus === 'active' ? [] : [st.ebs_status_message || 'Archive Snapshot Mode (Read-Only)'],
      },
      googleDriveStatus: {
        writeAuthConfigured: Boolean(st.drive_configured),
        authMode: st.drive_configured ? 'configured' : 'pending_credentials',
      },
      archiveStats: {
        dailySnapshotsActive: Number(st.daily_snapshots_active || 0),
        dailyRetentionLimit: Number(st.daily_retention_limit || 3),
        monthlyMastersActive: Number(st.monthly_masters_active || 0),
      },
      passwordRotation: {
        status: st.password_rotated ? 'up_to_date' : 'pending_rotation',
        severity: st.password_rotated ? 'info' : 'warning',
        currentMonth: st.password_rotated_month || '',
        rotatedThisMonth: Boolean(st.password_rotated),
        message: st.password_rotated
          ? `EBS password rotated for ${st.password_rotated_month || 'current month'}.`
          : 'Monthly EBS password rotation policy: 1st–5th of every month (Asia/Dhaka).',
      },
      categoryMatrix: (Array.isArray(cats) ? cats : []).map(c => ({
        category: c.category,
        ebsStatus: c.ebs_status,
        validationStatus: c.validation_status,
        driveStatus: c.drive_status,
        recordCount: Number(c.record_count || 0),
        sha256: c.sha256_short || '',
        activeDataset: c.active_dataset || 'Active',
        errorSafe: c.error_safe || '',
      })),
      recentRuns: (Array.isArray(runs) ? runs : []).map(r => ({
        runId: r.run_id,
        runType: r.run_type,
        reportingMonth: r.reporting_month,
        status: r.status,
        sourceUsed: r.source_used,
        triggeredBy: r.triggered_by,
        startedAt: r.started_at,
        finishedAt: r.finished_at,
        filesDownloaded: Number(r.files_downloaded || 0),
        filesValidated: Number(r.files_validated || 0),
        filesUploaded: Number(r.files_uploaded || 0),
        activeSourceAfter: r.active_source_after,
        errorSafe: r.error_safe,
      })),
    };
  }

  async function requestAccess(capability, reason) {
    const res = await sbFetch('/rest/v1/rpc/request_capability_access', {
      method: 'POST',
      body: { p_capability: capability, p_reason: String(reason || '').trim() },
    });
    await refreshAll();
    return res;
  }

  async function reviewAccessRequest(requestId, decision, note) {
    const res = await sbFetch('/rest/v1/rpc/review_access_request', {
      method: 'POST',
      body: { p_request_id: requestId, p_decision: decision, p_note: String(note || '').trim() },
    });
    await refreshAll();
    return res;
  }

  async function updateUserAccess(payload) {
    const res = await sbFetch('/rest/v1/rpc/update_user_access', {
      method: 'POST',
      body: {
        p_target_user_id: payload.userId,
        p_role: payload.role,
        p_is_active: Boolean(payload.isActive),
        p_can_access_ebs: Boolean(payload.canAccessEbs),
        p_can_manage_drive: Boolean(payload.canManageDrive),
        p_can_manage_users: Boolean(payload.canManageUsers),
      },
    });
    await refreshAll();
    return res;
  }

  async function transferOwnership(newOwnerId, keepSelfAsAdmin) {
    const res = await sbFetch('/rest/v1/rpc/transfer_ownership', {
      method: 'POST',
      body: { p_new_owner_id: newOwnerId, p_keep_self_as_admin: keepSelfAsAdmin !== false },
    });
    await refreshAll();
    return res;
  }

  async function markAllNotificationsRead() {
    await sbFetch('/rest/v1/rpc/mark_all_notifications_read', { method: 'POST', body: {} });
    _notifications = _notifications.map(n => Object.assign({}, n, { is_read: true }));
    emit();
  }

  async function reportEbsStatus(status, message) {
    const res = await sbFetch('/rest/v1/rpc/report_ebs_status', {
      method: 'POST',
      body: { p_status: status, p_message: String(message || '') },
    });
    await refreshAll();
    return res;
  }

  async function syncSnapshotToCloud(snapshot) {
    const s = snapshot || window.BOM_AUTOMATION_SNAPSHOT;
    if (!s) throw new Error('No snapshot data available to publish.');
    const src = s.activeSource || {};
    const gd = s.googleDrive || s.googleDriveStatus || {};
    const arch = s.archiveStats || {};
    const pw = s.passwordRotation || {};
    const ebs = s.ebs || s.ebsCapabilities || {};
    const stateObj = {
      label: src.label || 'Archive Snapshot',
      priority: src.priority || 1,
      activeRunId: src.activeRunId || '',
      reportingMonth: src.reportingMonth || '',
      sourceSyncedAt: src.sourceSyncedAt || '',
      ebsConnectionStatus: ebs.readyForLiveRetrieval ? 'active' : 'archive_only',
      ebsStatusMessage: ebs.readyForLiveRetrieval
        ? 'Connected via authorized sync source.'
        : 'Showing last synced BOM archive snapshot.',
      driveConfigured: Boolean(gd.writeAuthConfigured),
      dailySnapshotsActive: Number(arch.dailySnapshotsActive || 0),
      dailyRetentionLimit: Number(arch.dailyRetentionLimit || 3),
      monthlyMastersActive: Number(arch.monthlyMastersActive || 0),
      passwordRotatedMonth: pw.currentMonth || '',
      passwordRotated: Boolean(pw.rotatedThisMonth),
    };
    const cats = (s.categoryMatrix || []).map(c => ({
      category: c.category,
      ebsStatus: c.ebsStatus,
      validationStatus: c.validationStatus,
      driveStatus: c.driveStatus,
      recordCount: c.recordCount,
      sha256: c.sha256,
      activeDataset: c.activeDataset,
      errorSafe: c.errorSafe,
    }));
    const runs = (s.recentRuns || []).slice(0, 15).map(r => ({
      runId: r.runId,
      runType: r.runType,
      reportingMonth: r.reportingMonth,
      status: r.status,
      sourceUsed: r.sourceUsed,
      triggeredBy: r.triggeredBy,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      filesDownloaded: r.filesDownloaded,
      filesValidated: r.filesValidated,
      filesUploaded: r.filesUploaded,
      activeSourceAfter: r.activeSourceAfter,
      errorSafe: r.errorSafe,
    }));
    return sbFetch('/rest/v1/rpc/sync_snapshot_to_cloud', {
      method: 'POST',
      body: { p_state: stateObj, p_categories: cats, p_runs: runs },
    });
  }

  async function refreshAll() {
    if (!_session) { emit(); return getState(); }
    try {
      await fetchMyProfile();
      await Promise.all([
        fetchNotifications().catch(() => []),
        fetchAccessRequests().catch(() => []),
      ]);
    } catch (e) {
      if (e && e.status === 401) {
        saveSession(null);
        _profile = null;
        _notifications = [];
        _pendingRequests = [];
      }
    }
    emit();
    return getState();
  }

  function startPolling() {
    stopPolling();
    const cfg = getConfig();
    if (!cfg.configured || !_session) return;
    _pollTimer = setInterval(() => {
      if (document.hidden) return;
      refreshAll();
    }, cfg.pollIntervalMs);
  }

  function stopPolling() {
    if (_pollTimer) {
      clearInterval(_pollTimer);
      _pollTimer = null;
    }
  }

  function getBadgeCount() {
    if (!_session || !_profile) return 0;
    const unreadNotifs = _notifications.filter(n => !n.is_read).length;
    const canReview = _profile.role === 'owner' || _profile.can_manage_users === true;
    const pendingForAdmin = canReview ? _pendingRequests.filter(r => r.status === 'pending').length : 0;
    return Math.max(unreadNotifs, pendingForAdmin);
  }

  function getState() {
    const cfg = getConfig();
    const signedIn = Boolean(_session && _session.access_token);
    const p = _profile || null;
    return {
      configured: cfg.configured,
      signedIn,
      user: signedIn ? (_session.user || null) : null,
      profile: p,
      role: p ? p.role : 'guest',
      isOwner: Boolean(p && p.is_active && p.role === 'owner'),
      isAdmin: Boolean(p && p.is_active && (p.role === 'owner' || p.role === 'admin')),
      canAccessEbs: Boolean(p && p.is_active && p.can_access_ebs),
      canManageDrive: Boolean(p && p.is_active && (p.role === 'owner' || p.can_manage_drive)),
      canManageUsers: Boolean(p && p.is_active && (p.role === 'owner' || p.can_manage_users)),
      notifications: _notifications.slice(),
      pendingRequests: _pendingRequests.filter(r => r.status === 'pending'),
      allRequests: _pendingRequests.slice(),
      badgeCount: getBadgeCount(),
      hasPendingEbsRequest: _pendingRequests.some(r => r.status === 'pending' && r.capability === 'ebs_access' && _session && r.requester_id === _session.user.id),
      hasPendingDriveRequest: _pendingRequests.some(r => r.status === 'pending' && r.capability === 'drive_access' && _session && r.requester_id === _session.user.id),
      hasPendingAdminRequest: _pendingRequests.some(r => r.status === 'pending' && r.capability === 'admin_access' && _session && r.requester_id === _session.user.id),
    };
  }

  async function init() {
    if (!isConfigured()) {
      emit();
      return getState();
    }
    _session = loadSession();
    if (_session) {
      await refreshAll();
      if (_session) startPolling();
    } else {
      emit();
    }
    return getState();
  }

  window.SupabaseBridge = {
    init,
    subscribe,
    getConfig,
    isConfigured,
    getState,
    signIn,
    signUp,
    signOut,
    refreshAll,
    fetchCloudStatus,
    fetchAllUsers,
    fetchAuditLogs,
    requestAccess,
    reviewAccessRequest,
    updateUserAccess,
    transferOwnership,
    markAllNotificationsRead,
    reportEbsStatus,
    syncSnapshotToCloud,
  };
})(window);
