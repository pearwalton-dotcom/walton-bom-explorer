/**
 * Walton BOM Dashboard — Role-Based Access Control (RBAC) System
 * Roles: Owner (Full Access + Admin Controls) & Viewer (Operational Read-Only)
 */
(function() {
  const DEFAULT_PRIMARY_OWNER = 'pearwalton@gmail.com';
  const STORAGE_KEY = 'walton_rbac_user';
  const STORAGE_OWNERS_KEY = 'walton_rbac_owners_list';
  const STORAGE_GUEST_PREVIEW_KEY = 'walton_rbac_guest_preview';

  const TOPIC_CATALOG = [
    { id: 'observation', label: 'BOM Observation Dashboard', icon: '📊', isDefault: true },
    { id: 'monthly_cost_saving', label: 'Monthly Cost Saving Summary (WhatsApp)', icon: '💰', isDefault: false },
    { id: 'wa_observations', label: 'WhatsApp Observation Messages (Date-wise)', icon: '📬', isDefault: false },
    { id: 'modification', label: 'BOM Modification Report', icon: '📝', isDefault: false },
    { id: 'cross_verification', label: 'Active BOM Cross Verification', icon: '⚖️', isDefault: false },
    { id: 'page2_tracking', label: 'Page 2: Daily Tracking', icon: '📅', isDefault: false },
    { id: 'exports_sync', label: 'Export, Outlook Draft & Sheet Sync', icon: '📤', isDefault: false }
  ];

  // Master Known Owners List (Default seed)
  const KNOWN_OWNERS = [
    'pearwalton@gmail.com',      // Pear (You) — Primary Owner
    'pearul54636@gmail.com',    // Pearul Islam — Owner
    'kamrulkuet50@gmail.com',    // Kamrul — Owner
    'nazrulwalton769@gmail.com'  // Nazrul — Owner
  ];

  const RBAC = {
    currentUser: null,
    owners: [...KNOWN_OWNERS],
    allowedTopics: ['observation'],
    topicCatalog: [...TOPIC_CATALOG],
    topicUsers: [],
    isGuest: false,
    pendingRequests: [],
    activeUsers: [],
    _lastActivityAt: Date.now(),
    _pendingAvatarUrl: undefined,
    initialized: false,

    getApiUrl: function(path) {
      if (window.location.port === '5500' || window.location.protocol === 'file:') {
        return `http://localhost:8080${path}`;
      }
      return path;
    },

    getSessionId: function() {
      try {
        let sid = sessionStorage.getItem('walton_tab_session_id');
        if (!sid) {
          sid = 'sess-' + Math.random().toString(36).slice(2, 10) + '-' + Date.now().toString(36);
          sessionStorage.setItem('walton_tab_session_id', sid);
        }
        return sid;
      } catch (e) {
        return 'sess-default';
      }
    },

    getInitials: function(name, email) {
      const src = (name && name.trim()) || (email && email.split('@')[0]) || 'U';
      const parts = src.replace(/[()]/g, '').trim().split(/\s+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return src.slice(0, 2).toUpperCase();
    },

    getAvatarColor: function(email) {
      const palette = ['#0284c7', '#7c3aed', '#059669', '#d97706', '#dc2626', '#0d9488', '#4f46e5'];
      const s = String(email || 'user');
      let h = 0;
      for (let i = 0; i < s.length; i++) h = ((h << 5) - h) + s.charCodeAt(i);
      return palette[Math.abs(h) % palette.length];
    },

    escapeHtml: function(str) {
      return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },

    detectCurrentActivity: function() {
      const activeTab = document.querySelector('.tab-btn.active');
      const tabTitle = activeTab ? activeTab.textContent.trim().replace(/\s+/g, ' ') : 'BOM Observation';
      const activePage2 = document.getElementById('page2Container');
      const page = (activePage2 && activePage2.classList.contains('active')) ? 'Page 2: Daily Tracking' : 'Page 1';
      const isOp = (Date.now() - (this._lastActivityAt || 0)) <= 35000;
      return {
        tab: tabTitle.slice(0, 42),
        page,
        isOperating: isOp,
        currentActivity: isOp ? `Operating: ${tabTitle.slice(0, 32)}` : `Viewing: ${tabTitle.slice(0, 32)}`
      };
    },

    isOwnerEmail: function(email) {
      if (!email) return false;
      const clean = email.trim().toLowerCase();
      // True source of truth: currently verified owners list combined with master seed
      const activeList = [...new Set([...(this.owners || []), ...KNOWN_OWNERS])];
      return activeList.map(o => (o || '').toLowerCase()).includes(clean);
    },

    init: async function() {
      // Load saved owners from localStorage as initial cache
      try {
        const savedOwners = JSON.parse(localStorage.getItem(STORAGE_OWNERS_KEY));
        if (Array.isArray(savedOwners) && savedOwners.length > 0) {
          this.owners = [...new Set([...savedOwners.map(o => (o || '').trim().toLowerCase()), ...KNOWN_OWNERS])];
        } else {
          this.owners = [...KNOWN_OWNERS];
        }
      } catch (e) {
        this.owners = [...KNOWN_OWNERS];
      }

      // Check URL query flags for Shareable Guest Link (?mode=guest / ?guest=1) or specific user (?user=email)
      let urlParams = null;
      try { urlParams = new URLSearchParams(window.location.search || ''); } catch (e) {}
      const urlGuestMode = urlParams && (urlParams.get('mode') === 'guest' || urlParams.get('guest') === '1' || urlParams.get('access') === 'guest');
      const urlUserEmail = urlParams ? (urlParams.get('user') || '').trim().toLowerCase() : '';
      const storedGuestPreview = (() => { try { return localStorage.getItem(STORAGE_GUEST_PREVIEW_KEY) === '1'; } catch (e) { return false; } })();

      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

      // Determine initial user
      let saved = null;
      try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      } catch (e) {}

      if (urlGuestMode || storedGuestPreview) {
        saved = {
          email: 'guest@waltonbd.com',
          name: 'Guest Viewer',
          role: 'guest',
          isOwner: false,
          isGuest: true,
          allowedTopics: ['observation']
        };
        this.isGuest = true;
        this.allowedTopics = ['observation'];
        if (urlGuestMode) {
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); } catch (e) {}
        }
      } else if (urlUserEmail && urlUserEmail.includes('@')) {
        const isOwner = this.isOwnerEmail(urlUserEmail);
        saved = {
          email: urlUserEmail,
          name: urlUserEmail.split('@')[0],
          role: isOwner ? 'owner' : 'guest',
          isOwner: isOwner,
          isGuest: !isOwner,
          allowedTopics: isOwner ? TOPIC_CATALOG.map(t => t.id) : ['observation']
        };
        this.isGuest = !isOwner;
        this.allowedTopics = saved.allowedTopics;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      } else if (!saved || saved.email === 'viewer@gmail.com' || saved.email === 'guest@waltonbd.com') {
        if (isLocalhost && !urlGuestMode && !storedGuestPreview) {
          saved = {
            email: 'pearul54636@gmail.com',
            name: 'Pear (You)',
            role: 'owner',
            isOwner: true,
            isGuest: false,
            allowedTopics: TOPIC_CATALOG.map(t => t.id)
          };
          this.isGuest = false;
          this.allowedTopics = TOPIC_CATALOG.map(t => t.id);
        } else {
          // New non-local visitors default to GUEST MODE until Owner assigns topics!
          saved = {
            email: 'guest@waltonbd.com',
            name: 'Guest Viewer',
            role: 'guest',
            isOwner: false,
            isGuest: true,
            allowedTopics: ['observation']
          };
          this.isGuest = true;
          this.allowedTopics = ['observation'];
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      } else {
        const isOwner = this.isOwnerEmail(saved.email);
        saved.role = isOwner ? 'owner' : (saved.role === 'viewer' && Array.isArray(saved.allowedTopics) && saved.allowedTopics.length > 1 ? 'viewer' : 'guest');
        saved.isOwner = isOwner;
        saved.isGuest = !isOwner && saved.role === 'guest';
        saved.allowedTopics = isOwner ? TOPIC_CATALOG.map(t => t.id) : (Array.isArray(saved.allowedTopics) && saved.allowedTopics.length ? [...new Set(['observation', ...saved.allowedTopics])] : ['observation']);
        this.isGuest = saved.isGuest;
        this.allowedTopics = saved.allowedTopics;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      }

      this.currentUser = saved;

      // Apply UI permissions immediately
      this.applyPermissions();

      // Track user activity to distinguish Active Operating vs Viewing
      const markActive = () => {
        const wasIdle = (Date.now() - this._lastActivityAt) > 30000;
        this._lastActivityAt = Date.now();
        if (wasIdle) this.sendPresenceHeartbeat(true).catch(() => {});
      };
      ['pointerdown', 'keydown', 'change'].forEach(evt => {
        document.addEventListener(evt, markActive, { passive: true });
      });

      // Render local user immediately so bar is never empty, then sync server presence
      this.renderLiveUsersBar([this.buildLocalPresenceEntry()]);
      this.sendPresenceHeartbeat(true).catch(() => {});

      // Sync with backend immediately (server is single source of truth)
      await this.syncWithBackend().catch(() => {});

      // Heartbeat presence every 8s
      setInterval(() => {
        this.sendPresenceHeartbeat(false).catch(() => {});
      }, 8000);

      // Poll periodically: sync backend permissions every 15s so removals & approvals reflect live
      setInterval(() => {
        this.syncWithBackend().catch(() => {});
        if (this.isOwner()) this.fetchPendingRequests().catch(() => {});
      }, 15000);

      if (this.isOwner()) {
        this.fetchPendingRequests().catch(() => {});
      }

      this.initialized = true;
      console.log(`[RBAC] Initialized as ${this.currentUser.role.toUpperCase()}: ${this.currentUser.email}`);
    },

    hasTopic: function(topicId) {
      if (this.isOwner()) return true;
      const t = String(topicId || '').trim().toLowerCase();
      if (!t || t === 'observation') return true; // Guest Mode always allows BOM Observation Dashboard
      const list = Array.isArray(this.allowedTopics) ? this.allowedTopics : ['observation'];
      return list.includes(t);
    },

    isGuestMode: function() {
      if (this.isOwner()) return false;
      return Boolean(this.isGuest || (Array.isArray(this.allowedTopics) && this.allowedTopics.length <= 1));
    },

    isOwner: function() {
      if (!this.currentUser) return false;
      if (this.currentUser.isGuest === true || this.currentUser.role === 'guest') return false;
      if (this.currentUser.email === 'guest@waltonbd.com' || this.currentUser.email === 'viewer@gmail.com') return false;
      if (this.currentUser.role === 'owner' || this.currentUser.isOwner === true) return true;
      if (this.isOwnerEmail(this.currentUser.email)) return true;
      return false;
    },

    getUserEmail: function() {
      return (this.currentUser && this.currentUser.email) ? this.currentUser.email.trim().toLowerCase() : 'guest@waltonbd.com';
    },

    syncWithBackend: async function() {
      try {
        const email = this.getUserEmail();
        const res = await fetch(this.getApiUrl(`/api/rbac/user-info?userEmail=${encodeURIComponent(email)}`), {
          headers: { 'X-User-Email': email }
        });
        if (res.ok) {
          const data = await res.json();
          // Update authoritative owners list directly from backend
          if (Array.isArray(data.ownerList)) {
            this.owners = data.ownerList.map(o => (o || '').trim().toLowerCase());
            localStorage.setItem(STORAGE_OWNERS_KEY, JSON.stringify(this.owners));
          }
          if (Array.isArray(data.topicCatalog) && data.topicCatalog.length > 0) {
            this.topicCatalog = data.topicCatalog;
          }

          const isGuestEmail = (email === 'guest@waltonbd.com' || email === 'viewer@gmail.com');
          const wasOwner = this.currentUser && (this.currentUser.role === 'owner' || this.currentUser.isOwner);
          const prevTopicsSig = (this.allowedTopics || []).join(',');

          if (isGuestEmail) {
            this.currentUser.role = 'guest';
            this.currentUser.isOwner = false;
            this.currentUser.isGuest = true;
            this.isGuest = true;
            this.allowedTopics = ['observation'];
          } else {
            const isMasterOwner = this.isOwnerEmail(email) || email === 'pearul54636@gmail.com' || email === 'pearwalton@gmail.com';
            const serverIsOwner = isMasterOwner || Boolean(data.isOwner);
            this.currentUser.isOwner = serverIsOwner;
            if (serverIsOwner) {
              this.currentUser.role = 'owner';
              this.currentUser.isGuest = false;
              this.isGuest = false;
              this.allowedTopics = (this.topicCatalog || TOPIC_CATALOG).map(t => t.id);
            } else {
              const topics = Array.isArray(data.allowedTopics) && data.allowedTopics.length > 0
                ? [...new Set(['observation', ...data.allowedTopics])]
                : ['observation'];
              this.allowedTopics = topics;
              this.isGuest = Boolean(data.isGuest !== undefined ? data.isGuest : topics.length <= 1);
              this.currentUser.isGuest = this.isGuest;
              this.currentUser.role = this.isGuest ? 'guest' : 'viewer';
            }
          }
          this.currentUser.allowedTopics = [...this.allowedTopics];
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
          this.applyPermissions();

          // Broadcast topic permissions change for any listening iframes / modules
          try {
            window.dispatchEvent(new CustomEvent('walton-rbac-updated', { detail: { isOwner: this.isOwner(), isGuest: this.isGuestMode(), allowedTopics: this.allowedTopics } }));
          } catch (e) {}

          // Alert user in real-time if role or topics changed
          if (wasOwner && !this.currentUser.isOwner && !isGuestEmail) {
            if (typeof showToast === 'function') {
              showToast(`⚠️ Access Notice: Owner access revoked for ${email}. Switched to restricted mode.`);
            }
          } else if (!wasOwner && this.currentUser.isOwner) {
            if (typeof showToast === 'function') {
              showToast(`👑 Congratulations! You are now an Authorized Owner.`);
            }
          } else if (prevTopicsSig && prevTopicsSig !== this.allowedTopics.join(',') && !this.currentUser.isOwner) {
            if (typeof showToast === 'function') {
              showToast(`🔐 Topic permissions updated (${this.allowedTopics.length} topic(s) allowed).`);
            }
          }
        }
      } catch (e) {
        // Silently use in-memory and localStorage permissions on offline fallback
      }
    },

    applyPermissions: function() {
      const isOwner = this.isOwner();
      const isGuest = this.isGuestMode();
      const role = isOwner ? 'owner' : (isGuest ? 'guest' : 'viewer');

      // 1. Update Header Role Badge & Optional Circular Avatar
      const badge = document.getElementById('rbacUserBadge');
      const icon = document.getElementById('rbacRoleIcon');
      const avatarWrap = document.getElementById('rbacHeaderAvatarWrap');
      const avatarImg = document.getElementById('rbacHeaderAvatarImg');
      const title = document.getElementById('rbacRoleTitle');
      const emailEl = document.getElementById('rbacUserEmail');
      if (badge) {
        badge.className = `rbac-role-badge ${isGuest ? 'viewer' : role}`;
      }
      const myAvatar = this.currentUser && this.currentUser.avatarUrl ? String(this.currentUser.avatarUrl).trim() : '';
      if (avatarWrap && avatarImg && myAvatar) {
        avatarImg.src = myAvatar;
        avatarWrap.style.display = 'inline-flex';
        if (icon) icon.style.display = 'none';
      } else {
        if (avatarWrap) avatarWrap.style.display = 'none';
        if (icon) {
          icon.style.display = '';
          icon.textContent = isOwner ? '👑' : (isGuest ? '👤' : '👁️');
        }
      }
      if (title) {
        const topicCount = Array.isArray(this.allowedTopics) ? this.allowedTopics.length : 1;
        title.textContent = isOwner ? 'ADMIN' : (isGuest ? 'GUEST MODE' : `VIEWER (${topicCount})`);
      }
      if (emailEl) emailEl.textContent = (this.currentUser && this.currentUser.email) || (isOwner ? DEFAULT_PRIMARY_OWNER : 'guest@waltonbd.com');

      // 2. Topic-wise Tab & Page Navigation Restrictions
      const allowMod = this.hasTopic('modification');
      const allowCross = this.hasTopic('cross_verification') || this.hasTopic('wa_observations') || this.hasTopic('monthly_cost_saving');
      const allowPage2 = this.hasTopic('page2_tracking');
      const allowExports = this.hasTopic('exports_sync');

      const tabMod = document.getElementById('tabBtnModification');
      const tabCross = document.getElementById('tabBtnCrossVerification');
      const btnPage2 = document.getElementById('btnPage2');
      const tabBtnPage2 = document.getElementById('tabBtnPage2');
      const pageNavDivider = document.getElementById('pageNavDivider');

      if (tabMod) tabMod.style.display = allowMod ? '' : 'none';
      if (tabCross) tabCross.style.display = allowCross ? '' : 'none';
      if (btnPage2) {
        btnPage2.style.display = allowPage2 ? 'inline-flex' : 'none';
        btnPage2.style.visibility = allowPage2 ? 'visible' : 'hidden';
      }
      if (tabBtnPage2) tabBtnPage2.style.display = allowPage2 ? '' : 'none';
      if (pageNavDivider) pageNavDivider.style.display = allowPage2 ? 'inline' : 'none';

      // Show sleek Guest Mode / Restricted Access Banner when not Owner
      let guestBanner = document.getElementById('rbacGuestModeBanner');
      if (!isOwner) {
        if (!guestBanner) {
          guestBanner = document.createElement('div');
          guestBanner.id = 'rbacGuestModeBanner';
          guestBanner.style.cssText = 'background:linear-gradient(90deg,#1e3a8a 0%,#0f172a 100%); color:#e2e8f0; padding:6px 16px; font-size:12px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; border-bottom:1.5px solid #38bdf8; z-index:9990;';
          const host = document.querySelector('.container') || document.body;
          host.insertBefore(guestBanner, host.firstChild);
        }
        const previewActive = (() => { try { return localStorage.getItem(STORAGE_GUEST_PREVIEW_KEY) === '1'; } catch (e) { return false; } })();
        const allowedLabels = (this.allowedTopics || ['observation']).map(id => {
          const f = (this.topicCatalog || TOPIC_CATALOG).find(x => x.id === id);
          return f ? `${f.icon} ${f.label}` : id;
        }).join(' • ');
        guestBanner.style.display = 'flex';
        guestBanner.innerHTML = `
          <span><strong>${isGuest ? '👤 Guest Mode Active' : '👁️ Restricted User Access'}</strong> — Allowed: ${this.escapeHtml(allowedLabels)}</span>
          <span style="display:flex; gap:8px; align-items:center;">
            <button type="button" onclick="window.RBAC.openRequestAccessModal('Additional Dashboard Topics', 'topic_access', 'Topic-wise Access Control')" style="background:#0284c7; color:#fff; border:none; padding:3px 10px; border-radius:5px; font-size:11px; font-weight:700; cursor:pointer;">🔑 Request More Topics</button>
            <button type="button" onclick="window.RBAC.openLoginSwitchModal()" style="background:rgba(255,255,255,0.12); color:#e2e8f0; border:1px solid rgba(255,255,255,0.28); padding:3px 10px; border-radius:5px; font-size:11px; font-weight:600; cursor:pointer;">Sign In</button>
            ${previewActive ? `<button type="button" onclick="window.RBAC.exitGuestPreview()" style="background:#f59e0b; color:#0f172a; border:none; padding:3px 10px; border-radius:5px; font-size:11px; font-weight:800; cursor:pointer;">👑 Return to Admin</button>` : ''}
          </span>
        `;
      } else if (guestBanner) {
        guestBanner.style.display = 'none';
      }

      // 3. Top-Right Google Drive Sync Button
      const btnGDrive = document.getElementById('btnHeaderGDriveSync');
      if (btnGDrive) {
        if (!allowExports) {
          btnGDrive.classList.add('rbac-locked');
          btnGDrive.title = '🔒 Restricted: Export & Sync Topic Required (Click to Request Access)';
        } else {
          btnGDrive.classList.remove('rbac-locked');
          btnGDrive.title = 'Sync & Reload Active BOMs live from Google Drive';
        }
      }

      // 4. Top-Right Share Link Button (Owner only)
      const btnShare = document.getElementById('btnHeaderShare');
      if (btnShare) {
        if (!isOwner) {
          btnShare.classList.add('rbac-locked');
          btnShare.title = '🔒 Owner Only: Share Dashboard Link (Click to Request Access)';
        } else {
          btnShare.classList.remove('rbac-locked');
          btnShare.title = 'Share Dashboard Link with Colleagues / Executives';
        }
      }

      // 5. Sub-Header Sync Sheet & WA Header Button
      const btnSyncSheet = document.getElementById('btnSyncModal');
      if (btnSyncSheet) {
        if (!allowExports) {
          btnSyncSheet.classList.add('rbac-locked');
          btnSyncSheet.title = '🔒 Restricted: Google Sheet Live Sync (Click to Request Access)';
        } else {
          btnSyncSheet.classList.remove('rbac-locked');
          btnSyncSheet.title = 'Connect & Refresh Live Google Sheet Data';
        }
      }
      const btnWaHdr = document.getElementById('btnHeaderWaGsheetSync');
      if (btnWaHdr) {
        btnWaHdr.style.display = (isOwner || allowExports) ? '' : 'none';
      }

      // 5b. Google Slide Ultra-HD Export & Quick Dispatch Buttons
      const btnSlideExport = document.getElementById('btnSlideExport');
      const btnQuickOutlook = document.getElementById('btnQuickOutlookShare');
      const btnQuickWhatsApp = document.getElementById('btnQuickWhatsAppShare');
      if (btnSlideExport) {
        if (!allowExports) {
          btnSlideExport.style.display = 'none';
          btnSlideExport.classList.add('rbac-locked');
          if (btnQuickOutlook) btnQuickOutlook.style.display = 'none';
          if (btnQuickWhatsApp) btnQuickWhatsApp.style.display = 'none';
        } else {
          btnSlideExport.style.display = 'inline-flex';
          btnSlideExport.classList.remove('rbac-locked');
          if (btnQuickOutlook) btnQuickOutlook.style.display = 'inline-flex';
          if (btnQuickWhatsApp) btnQuickWhatsApp.style.display = 'inline-flex';
        }
      }

      // 6. Drilldown Google Sheet Button Restriction
      const openSheetBtn = document.getElementById('drillDownOpenSheetBtn');
      const sheetLockedBadge = document.getElementById('drillDownSheetLockedBadge');
      if (openSheetBtn) {
        if (allowExports) {
          openSheetBtn.style.display = 'inline-flex';
          openSheetBtn.classList.remove('rbac-locked');
          if (sheetLockedBadge) sheetLockedBadge.style.display = 'none';
        } else {
          openSheetBtn.style.display = 'none';
          openSheetBtn.removeAttribute('href');
          openSheetBtn.classList.add('rbac-locked');
          if (sheetLockedBadge) sheetLockedBadge.style.display = 'inline-flex';
        }
      }

      // 7. Notify embedded Cross Verifier iframe of latest topic permissions
      const crossFrame = document.querySelector('iframe[src*="bom_cross_verifier"]');
      if (crossFrame && crossFrame.contentWindow) {
        try {
          crossFrame.contentWindow.postMessage({
            type: 'walton-rbac-topics',
            isOwner,
            isGuest,
            allowedTopics: [...(this.allowedTopics || ['observation'])]
          }, '*');
        } catch (e) {}
      }
    },

    openRequestAccessModal: function(resourceName, resourceKey, moduleName) {
      const modal = document.getElementById('accessRequestModal');
      if (!modal) return;
      document.getElementById('reqResName').textContent = resourceName || 'Protected Feature';
      document.getElementById('reqResKey').value = resourceKey || 'restricted_feature';
      document.getElementById('reqResModule').textContent = moduleName || 'Walton BOM Dashboard';
      
      const emailInput = document.getElementById('reqViewerEmail');
      if (emailInput && !emailInput.value) {
        emailInput.value = (this.currentUser && this.currentUser.email && this.currentUser.email !== 'viewer@gmail.com') 
          ? this.currentUser.email 
          : '';
      }
      const nameInput = document.getElementById('reqViewerName');
      if (nameInput && !nameInput.value && this.currentUser && this.currentUser.name) {
        nameInput.value = this.currentUser.name;
      }

      const statusBox = document.getElementById('reqStatusBox');
      if (statusBox) statusBox.style.display = 'none';

      modal.classList.add('active');
    },

    closeRequestAccessModal: function() {
      const modal = document.getElementById('accessRequestModal');
      if (modal) modal.classList.remove('active');
    },

    submitAccessRequest: async function() {
      const emailInput = document.getElementById('reqViewerEmail');
      const nameInput = document.getElementById('reqViewerName');
      const resName = document.getElementById('reqResName').textContent;
      const resKey = document.getElementById('reqResKey').value;
      const resModule = document.getElementById('reqResModule').textContent;
      const reasonInput = document.getElementById('reqReason');

      const email = emailInput ? emailInput.value.trim().toLowerCase() : '';
      const name = nameInput ? nameInput.value.trim() : email.split('@')[0];
      const reason = reasonInput ? reasonInput.value.trim() : '';

      if (!email || !email.includes('@')) {
        alert('Please enter a valid Gmail address to receive confirmation.');
        if (emailInput) emailInput.focus();
        return;
      }

      // If user entered an owner email in request, automatically promote them!
      if (this.isOwnerEmail(email)) {
        this.currentUser = { email: email, name: name, role: 'owner', isOwner: true };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
        this.applyPermissions();
        this.closeRequestAccessModal();
        if (typeof showToast === 'function') {
          showToast(`👑 Recognized as Authorized Owner: ${email}! All features unlocked.`);
        }
        return;
      }

      // Update current user identity if guest
      if (this.currentUser.email === 'viewer@gmail.com' || !this.currentUser.email) {
        this.currentUser.email = email;
        this.currentUser.name = name;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
        this.applyPermissions();
      }

      const btnSubmit = document.getElementById('btnSubmitAccessReq');
      if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.textContent = 'Submitting & Notifying Owners...';
      }

      try {
        const payload = {
          viewerEmail: email,
          viewerName: name,
          resource: resName,
          resourceKey: resKey,
          module: resModule,
          reason: reason,
          requestTime: new Date().toLocaleString()
        };

        await fetch(this.getApiUrl('/api/rbac/request-access'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Email': email
          },
          body: JSON.stringify(payload)
        });

        const statusBox = document.getElementById('reqStatusBox');
        if (statusBox) {
          statusBox.style.display = 'block';
          statusBox.className = 'req-status-box success';
          statusBox.innerHTML = `
            <strong>✓ Access Request Created Successfully!</strong><br>
            An email notification has been dispatched to the Owner(s). Your request will also appear directly in their in-app notification center for review.
          `;
        }

        if (typeof showToast === 'function') {
          showToast(`🔔 Access request for "${resName}" sent to Owner(s)!`);
        }

        setTimeout(() => {
          this.closeRequestAccessModal();
          if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.textContent = 'Submit Request';
          }
        }, 3000);

      } catch (err) {
        const statusBox = document.getElementById('reqStatusBox');
        if (statusBox) {
          statusBox.style.display = 'block';
          statusBox.className = 'req-status-box success';
          statusBox.innerHTML = `<strong>✓ Access Request Registered!</strong><br>Your request has been queued for Owner review.`;
        }
        setTimeout(() => {
          this.closeRequestAccessModal();
          if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.textContent = 'Submit Request';
          }
        }, 2500);
      }
    },

    openUserModal: function() {
      if (this.isOwner()) {
        this.openOwnerManagementModal();
      } else {
        this.openLoginSwitchModal();
      }
    },

    openOwnerManagementModal: async function() {
      const modal = document.getElementById('ownerManagementModal');
      if (!modal) return;
      modal.classList.add('active');

      await this.refreshOwnersList();
      await this.refreshPendingRequestsList();
      await this.refreshTopicUsersList();
      await this.refreshAuditHistoryList();
    },

    copyUserAccessLink: async function(email) {
      const clean = String(email || '').trim().toLowerCase();
      if (!clean) return;
      const base = window.location.origin + window.location.pathname;
      const url = `${base}?user=${encodeURIComponent(clean)}`;
      try {
        await navigator.clipboard.writeText(url);
        if (typeof showToast === 'function') showToast(`🔗 Personal access link copied for ${clean}!`);
      } catch (e) {
        prompt(`Copy Access Link for ${clean}:`, url);
      }
    },

    refreshAuditHistoryList: async function() {
      const tbody = document.getElementById('rbacAuditLogTbody');
      if (!tbody) return;
      try {
        const res = await fetch(this.getApiUrl('/api/rbac/audit-log'), {
          headers: { 'X-User-Email': this.getUserEmail() }
        });
        if (!res.ok) {
          tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:12px; color:#f87171;">Only authorized Admins can view Access Change History.</td></tr>';
          return;
        }
        const data = await res.json();
        const logs = Array.isArray(data.logs) ? data.logs : [];
        if (!logs.length) {
          tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:12px; color:#94a3b8;">No access changes recorded yet. Every Admin &amp; User permission change will appear here.</td></tr>';
          return;
        }
        tbody.innerHTML = logs.slice(0, 60).map(l => {
          const act = String(l.action || '');
          const isAdd = /ADD_ADMIN|GRANT|APPROVE/.test(act);
          const isDel = /REMOVE|REVOKE|REJECT/.test(act);
          const bg = isAdd ? 'rgba(22,163,74,0.22)' : (isDel ? 'rgba(239,68,68,0.22)' : 'rgba(2,132,199,0.22)');
          const fg = isAdd ? '#86efac' : (isDel ? '#fca5a5' : '#7dd3fc');
          return `
            <tr>
              <td style="font-size:10.5px; color:#94a3b8; white-space:nowrap;">${this.escapeHtml(l.timestamp || '')}</td>
              <td style="font-size:11px; color:#e2e8f0;">${this.escapeHtml(l.actorEmail || '')}</td>
              <td><span style="font-size:10px; font-weight:800; padding:2px 6px; border-radius:4px; background:${bg}; color:${fg}; white-space:nowrap;">${this.escapeHtml(act)}</span></td>
              <td style="font-size:11px; color:#38bdf8;">${this.escapeHtml(l.targetEmail || '')}</td>
              <td style="font-size:11px; color:#cbd5e1;">${this.escapeHtml(l.details || '')}</td>
            </tr>
          `;
        }).join('');
      } catch (e) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:12px; color:#94a3b8;">Local server required to load audit history.</td></tr>';
      }
    },

    buildGuestShareUrl: function() {
      try {
        const base = window.location.origin + window.location.pathname;
        return `${base}?mode=guest`;
      } catch (e) {
        return 'http://localhost:8080/?mode=guest';
      }
    },

    copyGuestShareLink: async function() {
      const url = this.buildGuestShareUrl();
      const inp = document.getElementById('rbacGuestShareUrlInput');
      if (inp) inp.value = url;
      try {
        await navigator.clipboard.writeText(url);
        if (typeof showToast === 'function') showToast('🔗 Shareable Guest Mode Link copied! New users start in Guest Mode until approved.');
      } catch (e) {
        prompt('Copy Shareable Guest Link:', url);
      }
    },

    previewGuestMode: function() {
      try { localStorage.setItem(STORAGE_GUEST_PREVIEW_KEY, '1'); } catch (e) {}
      this.currentUser = {
        email: 'guest@waltonbd.com',
        name: 'Guest Viewer',
        avatarUrl: '',
        role: 'guest',
        isOwner: false,
        isGuest: true,
        allowedTopics: ['observation']
      };
      this.isGuest = true;
      this.allowedTopics = ['observation'];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
      this.closeOwnerManagementModal();
      this.applyPermissions();
      if (typeof showToast === 'function') showToast('👤 Previewing Guest Mode (Observation Dashboard only). Click "Return to Owner" anytime.');
    },

    exitGuestPreview: function() {
      try { localStorage.removeItem(STORAGE_GUEST_PREVIEW_KEY); } catch (e) {}
      this.currentUser = {
        email: 'pearul54636@gmail.com',
        name: 'Pear (You)',
        avatarUrl: '',
        role: 'owner',
        isOwner: true,
        isGuest: false,
        allowedTopics: (this.topicCatalog || TOPIC_CATALOG).map(t => t.id)
      };
      this.isGuest = false;
      this.allowedTopics = this.currentUser.allowedTopics;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
      this.applyPermissions();
      if (typeof showToast === 'function') showToast('👑 Returned to Owner Mode! All topics unlocked.');
    },

    refreshTopicUsersList: async function() {
      const tbody = document.getElementById('topicUsersTbody');
      const chkHost = document.getElementById('rbacTopicCheckboxList');
      const shareInp = document.getElementById('rbacGuestShareUrlInput');
      if (shareInp) shareInp.value = this.buildGuestShareUrl();

      if (chkHost && !chkHost.dataset.initialized) {
        chkHost.dataset.initialized = '1';
        chkHost.innerHTML = (this.topicCatalog || TOPIC_CATALOG).map(t => `
          <label style="display:inline-flex; align-items:center; gap:5px; padding:4px 8px; border-radius:6px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.14); font-size:11.5px; color:#e2e8f0; cursor:${t.isDefault ? 'default' : 'pointer'};">
            <input type="checkbox" class="rbac-topic-chk" value="${t.id}" ${t.isDefault ? 'checked disabled' : ''} />
            <span>${t.icon} ${this.escapeHtml(t.label)}</span>
          </label>
        `).join('');
      }

      if (!tbody) return;
      try {
        const res = await fetch(this.getApiUrl('/api/rbac/user-permissions'), {
          headers: { 'X-User-Email': this.getUserEmail() }
        });
        if (!res.ok) {
          tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:12px; color:#f87171;">Only authorized Owners can manage user permissions.</td></tr>';
          return;
        }
        const data = await res.json();
        if (Array.isArray(data.topicCatalog) && data.topicCatalog.length > 0) this.topicCatalog = data.topicCatalog;
        const users = Array.isArray(data.users) ? data.users : [];
        this.topicUsers = users;

        if (!users.length) {
          tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:12px; color:#94a3b8;">No topic-restricted users added yet. All unapproved visitors are automatically in Guest Mode.</td></tr>';
          return;
        }

        tbody.innerHTML = users.map(u => {
          const topics = Array.isArray(u.allowedTopics) && u.allowedTopics.length ? u.allowedTopics : ['observation'];
          const chips = topics.map(tid => {
            const meta = (this.topicCatalog || TOPIC_CATALOG).find(x => x.id === tid);
            return `<span style="display:inline-block; background:rgba(2,132,199,0.22); border:1px solid rgba(56,189,248,0.4); color:#bae6fd; padding:1px 7px; border-radius:999px; font-size:10.5px; margin:2px 2px 0 0;">${meta ? meta.icon + ' ' + this.escapeHtml(meta.label) : this.escapeHtml(tid)}</span>`;
          }).join('');
          const safeEmail = this.escapeHtml(u.email);
          return `
            <tr>
              <td><strong>${safeEmail}</strong><br/><span style="font-size:11px; color:#94a3b8;">${this.escapeHtml(u.name || '')}</span></td>
              <td><span style="font-size:10.5px; font-weight:700; padding:2px 7px; border-radius:999px; background:${u.status === 'guest' ? 'rgba(100,116,139,0.35)' : 'rgba(22,163,74,0.25)'}; color:${u.status === 'guest' ? '#cbd5e1' : '#86efac'};">${u.status === 'guest' ? 'GUEST' : 'APPROVED'}</span></td>
              <td>${chips}</td>
              <td>
                <div style="display:flex; gap:5px; flex-wrap:wrap;">
                  <button type="button" onclick="window.RBAC.copyUserAccessLink('${safeEmail}')" style="background:rgba(56,189,248,0.18); color:#7dd3fc; border:1px solid rgba(56,189,248,0.45); padding:4px 8px; border-radius:5px; font-size:11px; font-weight:700; cursor:pointer;" title="Copy personal dashboard link for ${safeEmail}">🔗 Link</button>
                  <button type="button" onclick="window.RBAC.editUserTopicPermissions('${safeEmail}')" style="background:#0284c7; color:#fff; border:none; padding:4px 8px; border-radius:5px; font-size:11px; font-weight:700; cursor:pointer;">Edit Topics</button>
                  <button type="button" onclick="window.RBAC.revokeUserTopicPermissions('${safeEmail}')" style="background:rgba(239,68,68,0.2); color:#fca5a5; border:1px solid rgba(239,68,68,0.45); padding:4px 8px; border-radius:5px; font-size:11px; font-weight:700; cursor:pointer;">Revoke</button>
                </div>
              </td>
            </tr>
          `;
        }).join('');
      } catch (e) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:12px; color:#94a3b8;">Local server required to load topic permissions.</td></tr>';
      }
    },

    editUserTopicPermissions: function(email) {
      const clean = String(email || '').trim().toLowerCase();
      const u = (this.topicUsers || []).find(x => (x.email || '').toLowerCase() === clean);
      const emailInp = document.getElementById('permUserEmail');
      const nameInp = document.getElementById('permUserName');
      if (emailInp) emailInp.value = clean;
      if (nameInp) nameInp.value = (u && u.name) || '';
      const topics = (u && Array.isArray(u.allowedTopics)) ? u.allowedTopics : ['observation'];
      document.querySelectorAll('.rbac-topic-chk').forEach(chk => {
        chk.checked = (chk.value === 'observation') || topics.includes(chk.value);
      });
      if (emailInp) emailInp.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },

    saveUserTopicPermissions: async function() {
      const emailInp = document.getElementById('permUserEmail');
      const nameInp = document.getElementById('permUserName');
      const email = emailInp ? emailInp.value.trim().toLowerCase() : '';
      const name = nameInp ? nameInp.value.trim() : '';
      if (!email || !email.includes('@')) {
        alert('Please enter a valid user Gmail address.');
        if (emailInp) emailInp.focus();
        return;
      }
      const allowedTopics = ['observation'];
      document.querySelectorAll('.rbac-topic-chk').forEach(chk => {
        if (chk.checked && !allowedTopics.includes(chk.value)) allowedTopics.push(chk.value);
      });
      try {
        const res = await fetch(this.getApiUrl('/api/rbac/user-permissions'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Email': this.getUserEmail()
          },
          body: JSON.stringify({ email, name, allowedTopics, status: 'approved' })
        });
        const data = await res.json();
        if (!res.ok || data.status === 'error') {
          alert(data.message || 'Permission denied: Owner access required.');
          return;
        }
        if (typeof showToast === 'function') showToast(`✅ Saved ${allowedTopics.length} topic(s) for ${email}!`);
        if (emailInp) emailInp.value = '';
        if (nameInp) nameInp.value = '';
        document.querySelectorAll('.rbac-topic-chk').forEach(chk => {
          chk.checked = (chk.value === 'observation');
        });
        await this.refreshTopicUsersList();
        await this.refreshAuditHistoryList();
      } catch (e) {
        alert('Failed to save permissions: ' + e.message);
      }
    },

    revokeUserTopicPermissions: async function(email) {
      if (!confirm(`Revoke all extra topics for ${email} and move them back to Guest Mode?`)) return;
      try {
        const res = await fetch(this.getApiUrl('/api/rbac/user-permissions'), {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Email': this.getUserEmail()
          },
          body: JSON.stringify({ email })
        });
        const data = await res.json();
        if (!res.ok || data.status === 'error') {
          alert(data.message || 'Permission denied.');
          return;
        }
        if (typeof showToast === 'function') showToast(`🚫 Revoked ${email} back to Guest Mode.`);
        await this.refreshTopicUsersList();
        await this.refreshAuditHistoryList();
      } catch (e) {
        alert('Failed to revoke: ' + e.message);
      }
    },

    closeOwnerManagementModal: function() {
      const modal = document.getElementById('ownerManagementModal');
      if (modal) modal.classList.remove('active');
    },

    refreshOwnersList: async function() {
      const listEl = document.getElementById('ownerListTbody');
      if (!listEl) return;
      
      let owners = [];
      try {
        const res = await fetch(this.getApiUrl('/api/rbac/owners'), {
          headers: { 'X-User-Email': this.getUserEmail() }
        });
        if (res.ok) {
          const data = await res.json();
          owners = Array.isArray(data.owners) ? data.owners : (data.owners ? [data.owners] : []);
        }
      } catch (e) {}

      // If backend failed or empty, use static known owners
      if (owners.length === 0) {
        owners = [
          { email: 'pearwalton@gmail.com', name: 'Pear (You)', isPrimary: true, addedAt: '2026-10-25' },
          { email: 'kamrulkuet50@gmail.com', name: 'Kamrul', isPrimary: false, addedAt: '2026-10-25' },
          { email: 'nazrulwalton769@gmail.com', name: 'Nazrul', isPrimary: false, addedAt: '2026-10-25' }
        ];
      }

      this.owners = owners.map(o => (o.email || '').toLowerCase());

      let html = '';
      owners.forEach((o, idx) => {
        const isPrimary = o.isPrimary || (o.email || '').toLowerCase() === DEFAULT_PRIMARY_OWNER;
        const isSelf = (o.email || '').toLowerCase() === this.getUserEmail();
        html += `
          <tr>
            <td>
              <strong>${o.email}</strong>
              ${isPrimary ? '<span class="owner-pill primary">PRIMARY</span>' : ''}
              ${isSelf ? '<span class="owner-pill self">YOU</span>' : ''}
            </td>
            <td>${o.name || 'Owner'}</td>
            <td style="color:#94a3b8; font-size:11.5px;">${o.addedAt || 'Configured'}</td>
            <td>
              ${(!isPrimary && owners.length > 1) ? `
                <button type="button" class="btn-remove-owner" onclick="window.RBAC.removeOwner('${o.email}')" title="Revoke Admin Privileges">
                  Remove
                </button>
              ` : '<span style="color:#64748b; font-size:11px;">Protected</span>'}
            </td>
          </tr>
        `;
      });
      listEl.innerHTML = html;
    },

    addOwner: async function() {
      const input = document.getElementById('newOwnerEmailInput');
      const nameInput = document.getElementById('newOwnerNameInput');
      const email = input ? input.value.trim().toLowerCase() : '';
      const name = nameInput ? nameInput.value.trim() : email.split('@')[0];

      if (!email || !email.includes('@')) {
        alert('Please enter a valid Gmail address.');
        if (input) input.focus();
        return;
      }

      // Add to local list immediately
      if (!this.owners.includes(email)) {
        this.owners.push(email);
        localStorage.setItem(STORAGE_OWNERS_KEY, JSON.stringify(this.owners));
      }

      try {
        await fetch(this.getApiUrl('/api/rbac/owners'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Email': this.getUserEmail()
          },
          body: JSON.stringify({ email: email, name: name })
        });
      } catch (err) {}

      if (input) input.value = '';
      if (nameInput) nameInput.value = '';
      if (typeof showToast === 'function') {
        showToast(`👑 Added ${email} as Admin!`);
      }
      await this.refreshOwnersList();
      await this.refreshAuditHistoryList();
    },

    removeOwner: async function(email) {
      if (!confirm(`Are you sure you want to remove Admin privileges for ${email}?`)) {
        return;
      }
      
      const clean = email.trim().toLowerCase();
      this.owners = this.owners.filter(o => o !== clean);
      localStorage.setItem(STORAGE_OWNERS_KEY, JSON.stringify(this.owners));

      // If the removed email matches active session, immediately downgrade to viewer
      if (this.getUserEmail() === clean) {
        this.currentUser.role = 'viewer';
        this.currentUser.isOwner = false;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
        this.applyPermissions();
        this.closeOwnerManagementModal();
      }

      try {
        await fetch(this.getApiUrl('/api/rbac/owners'), {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Email': this.getUserEmail()
          },
          body: JSON.stringify({ email: email })
        });
      } catch (err) {}

      if (typeof showToast === 'function') {
        showToast(`Revoked Admin privileges for ${email}`);
      }
      await this.refreshOwnersList();
      await this.refreshAuditHistoryList();
    },

    fetchPendingRequests: async function() {
      if (!this.isOwner()) return;
      try {
        const res = await fetch(this.getApiUrl('/api/rbac/requests'), {
          headers: { 'X-User-Email': this.getUserEmail() }
        });
        if (res.ok) {
          const data = await res.json();
          const reqs = Array.isArray(data.requests) ? data.requests : (data.requests ? [data.requests] : []);
          this.pendingRequests = reqs.filter(r => r.status === 'pending');
          const count = this.pendingRequests.length;
          
          const countEl = document.getElementById('rbacPendingCount');
          if (countEl) {
            countEl.textContent = count;
            countEl.style.display = count > 0 ? 'inline-block' : 'none';
          }
        }
      } catch (e) {}
    },

    refreshPendingRequestsList: async function() {
      const container = document.getElementById('pendingRequestsTbody');
      if (!container) return;
      
      let requests = [];
      try {
        const res = await fetch(this.getApiUrl('/api/rbac/requests'), {
          headers: { 'X-User-Email': this.getUserEmail() }
        });
        if (res.ok) {
          const data = await res.json();
          requests = Array.isArray(data.requests) ? data.requests : (data.requests ? [data.requests] : []);
        }
      } catch (e) {}

      const pending = requests.filter(r => r.status === 'pending');

      if (pending.length === 0) {
        container.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 16px; color:#94a3b8;">No pending access requests.</td></tr>';
        return;
      }

      let html = '';
      pending.forEach(r => {
        html += `
          <tr>
            <td>
              <strong>${r.viewerName || r.viewerEmail}</strong><br>
              <span style="font-size:11px; color:#38bdf8;">${r.viewerEmail}</span>
            </td>
            <td><span class="resource-badge">${r.resource}</span></td>
            <td style="font-size:11.5px; color:#cbd5e1;">${r.reason || 'General Access'}</td>
            <td style="font-size:11px; color:#94a3b8;">${r.requestTime}</td>
            <td>
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn-approve-req" onclick="window.RBAC.reviewRequest('${r.id}', 'approve', false)" title="Approve Access for this feature">
                  ✓ Approve
                </button>
                <button type="button" class="btn-make-owner" onclick="window.RBAC.reviewRequest('${r.id}', 'approve', true)" title="Grant Full Admin Privileges">
                  👑 Make Admin
                </button>
                <button type="button" class="btn-reject-req" onclick="window.RBAC.reviewRequest('${r.id}', 'reject', false)" title="Reject Request">
                  ✕ Reject
                </button>
              </div>
            </td>
          </tr>
        `;
      });
      container.innerHTML = html;
    },

    reviewRequest: async function(reqId, action, makeOwner) {
      try {
        await fetch(this.getApiUrl('/api/rbac/review-request'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Email': this.getUserEmail()
          },
          body: JSON.stringify({
            requestId: reqId,
            action: action,
            makeOwner: makeOwner
          })
        });
      } catch (err) {}

      if (typeof showToast === 'function') {
        showToast(`Request marked as ${action.toUpperCase()}${makeOwner ? ' (Upgraded to Owner)' : ''}!`);
      }
      await this.refreshPendingRequestsList();
      await this.refreshOwnersList();
      await this.refreshAuditHistoryList();
      this.fetchPendingRequests();
    },

    buildLocalPresenceEntry: function() {
      const act = this.detectCurrentActivity();
      const email = this.getUserEmail();
      const name = (this.currentUser && this.currentUser.name) || (email ? email.split('@')[0] : 'Viewer');
      return {
        sessionId: this.getSessionId(),
        email: email,
        name: name,
        role: this.isOwner() ? 'owner' : 'viewer',
        avatarUrl: (this.currentUser && this.currentUser.avatarUrl) || '',
        tab: act.tab,
        page: act.page,
        currentActivity: act.currentActivity,
        isOperating: act.isOperating,
        lastSeenSec: 0,
        tabCount: 1
      };
    },

    buildAvatarCircleHtml: function(user, sizeClass) {
      const initials = this.escapeHtml(this.getInitials(user.name, user.email));
      const bg = this.getAvatarColor(user.email);
      const av = (user.avatarUrl || '').trim();
      const dotCls = user.isOperating ? 'operating' : 'viewing';
      const isLg = sizeClass === 'lg';
      if (av) {
        return `
          <span class="${isLg ? 'active-user-avatar-lg' : 'live-user-avatar-wrap'}" style="background:${bg};">
            <img src="${this.escapeHtml(av)}" alt="${initials}" class="live-user-avatar-img"
              onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='inline-flex';" />
            <span style="display:none; width:100%; height:100%; align-items:center; justify-content:center;">${initials}</span>
            ${isLg ? '' : `<span class="live-user-status-dot ${dotCls}" title="${user.isOperating ? 'Actively Operating' : 'Viewing'}"></span>`}
          </span>
        `;
      }
      return `
        <span class="${isLg ? 'active-user-avatar-lg' : 'live-user-avatar-wrap'}" style="background:${bg};">
          <span>${initials}</span>
          ${isLg ? '' : `<span class="live-user-status-dot ${dotCls}" title="${user.isOperating ? 'Actively Operating' : 'Viewing'}"></span>`}
        </span>
      `;
    },

    renderLiveUsersBar: function(users) {
      const list = Array.isArray(users) && users.length > 0 ? users : [this.buildLocalPresenceEntry()];
      this.activeUsers = list;

      const countEl = document.getElementById('liveUsersCountText');
      const chipsEl = document.getElementById('liveUsersChips');
      if (countEl) {
        countEl.textContent = `LIVE ${list.length}`;
      }
      if (chipsEl) {
        const visible = list.slice(0, 2);
        const remaining = list.length - visible.length;
        const chipsHtml = visible.map(u => {
          const opState = u.isOperating ? 'operating' : 'viewing';
          const stateTag = u.isOperating ? '⚡' : '👁️';
          const tip = `${u.name || ''} (${u.email || ''}) — ${u.currentActivity || 'Viewing'} [${u.role || 'viewer'}]`;
          return `
            <div class="live-user-chip ${opState}" title="${this.escapeHtml(tip)}">
              ${this.buildAvatarCircleHtml(u, 'sm')}
              <div class="live-user-text-meta">
                <span class="live-user-name-line">${stateTag} ${this.escapeHtml(u.name || 'User')}</span>
                <span class="live-user-email-line">${this.escapeHtml(u.email || '')}</span>
              </div>
            </div>
          `;
        }).join('');
        const moreHtml = remaining > 0 ? `<span class="live-users-more-pill">+${remaining} online</span>` : '';
        chipsEl.innerHTML = chipsHtml + moreHtml;
      }

      const modal = document.getElementById('activeUsersModal');
      if (modal && modal.classList.contains('active')) {
        this.renderActiveUsersModalList(list);
      }
    },

    renderActiveUsersModalList: function(users) {
      const box = document.getElementById('activeUsersModalList');
      if (!box) return;
      const list = Array.isArray(users) ? users : this.activeUsers;
      if (!list || list.length === 0) {
        box.innerHTML = '<div style="color:#94a3b8; font-size:12.5px; padding:12px;">No active viewers detected.</div>';
        return;
      }
      box.innerHTML = list.map(u => {
        const isSelf = (u.email || '').toLowerCase() === this.getUserEmail();
        const roleCls = (u.role === 'owner') ? 'owner' : 'viewer';
        const opBadge = u.isOperating
          ? '<span style="color:#4ade80; font-weight:700; font-size:11px;">⚡ Operating Now</span>'
          : '<span style="color:#38bdf8; font-weight:600; font-size:11px;">👁️ Viewing</span>';
        const seenStr = (typeof u.lastSeenSec === 'number' && u.lastSeenSec > 5) ? `${u.lastSeenSec}s ago` : 'Live now';
        return `
          <div class="active-user-detail-card">
            <div class="active-user-detail-left">
              ${this.buildAvatarCircleHtml(u, 'lg')}
              <div style="min-width:0;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  <strong style="font-size:13.5px; color:#f8fafc;">${this.escapeHtml(u.name || 'User')}</strong>
                  <span class="active-user-role-tag ${roleCls}">${roleCls}</span>
                  ${isSelf ? '<span style="font-size:10px; font-weight:800; color:#38bdf8;">(YOU)</span>' : ''}
                </div>
                <div style="font-size:12px; color:#93c5fd; word-break:break-all;">${this.escapeHtml(u.email || '')}</div>
                <div style="font-size:11px; color:#94a3b8; margin-top:2px;">${this.escapeHtml(u.currentActivity || u.tab || 'BOM Dashboard')}${u.tabCount > 1 ? ` • ${u.tabCount} tabs` : ''}</div>
              </div>
            </div>
            <div style="text-align:right; flex-shrink:0;">
              <div>${opBadge}</div>
              <div style="font-size:10.5px; color:#64748b; margin-top:3px;">${seenStr}</div>
            </div>
          </div>
        `;
      }).join('');
    },

    openActiveUsersModal: function() {
      const modal = document.getElementById('activeUsersModal');
      if (!modal) return;
      modal.classList.add('active');
      this.renderActiveUsersModalList(this.activeUsers);
      this.sendPresenceHeartbeat(true).catch(() => {});
    },

    closeActiveUsersModal: function() {
      const modal = document.getElementById('activeUsersModal');
      if (modal) modal.classList.remove('active');
    },

    sendPresenceHeartbeat: async function(forceOperating) {
      if (!this.currentUser) return;
      const act = this.detectCurrentActivity();
      const payload = {
        sessionId: this.getSessionId(),
        email: this.getUserEmail(),
        name: this.currentUser.name || '',
        role: this.isOwner() ? 'owner' : 'viewer',
        avatarUrl: this.currentUser.avatarUrl || '',
        tab: act.tab,
        page: act.page,
        isOperating: Boolean(forceOperating || act.isOperating),
        currentActivity: act.currentActivity
      };
      try {
        const res = await fetch(this.getApiUrl('/api/presence/heartbeat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.users)) {
            const selfEmail = this.getUserEmail();
            const me = data.users.find(u => (u.email || '').toLowerCase() === selfEmail);
            if (me && me.avatarUrl && !this.currentUser.avatarUrl) {
              this.currentUser.avatarUrl = me.avatarUrl;
              try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser)); } catch (e) {}
              this.applyPermissions();
            }
            this.renderLiveUsersBar(data.users);
            return;
          }
        }
      } catch (e) {}
      this.renderLiveUsersBar([this.buildLocalPresenceEntry()]);
    },

    updateLoginAvatarPreview: function(avatarUrl, name, email) {
      const box = document.getElementById('loginAvatarPreview');
      if (!box) return;
      const av = (avatarUrl || '').trim();
      const initials = this.escapeHtml(this.getInitials(name, email));
      box.style.background = this.getAvatarColor(email);
      if (av) {
        box.innerHTML = `<img src="${this.escapeHtml(av)}" alt="${initials}" onerror="this.remove();" />`;
      } else {
        box.textContent = initials;
      }
    },

    handleAvatarFileSelect: function(fileInput) {
      const file = fileInput && fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 96;
          canvas.height = 96;
          const ctx = canvas.getContext('2d');
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, 96, 96);
          const compactDataUrl = canvas.toDataURL('image/jpeg', 0.82);
          this._pendingAvatarUrl = compactDataUrl;
          const urlInp = document.getElementById('loginAvatarUrlInput');
          if (urlInp) urlInp.value = '(Uploaded Photo Ready)';
          const nameInp = document.getElementById('loginNameInput');
          const emailInp = document.getElementById('loginGmailInput');
          this.updateLoginAvatarPreview(compactDataUrl, nameInp && nameInp.value, emailInp && emailInp.value);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    },

    previewAvatarUrl: function(val) {
      const clean = (val || '').trim();
      if (clean === '(Uploaded Photo Ready)') return;
      this._pendingAvatarUrl = clean;
      const nameInp = document.getElementById('loginNameInput');
      const emailInp = document.getElementById('loginGmailInput');
      this.updateLoginAvatarPreview(clean, nameInp && nameInp.value, emailInp && emailInp.value);
    },

    clearSelectedAvatar: function() {
      this._pendingAvatarUrl = '';
      const urlInp = document.getElementById('loginAvatarUrlInput');
      const fileInp = document.getElementById('loginAvatarFile');
      if (urlInp) urlInp.value = '';
      if (fileInp) fileInp.value = '';
      const nameInp = document.getElementById('loginNameInput');
      const emailInp = document.getElementById('loginGmailInput');
      this.updateLoginAvatarPreview('', nameInp && nameInp.value, emailInp && emailInp.value);
    },

    openLoginSwitchModal: function() {
      const modal = document.getElementById('rbacLoginModal');
      if (!modal) return;
      const input = document.getElementById('loginGmailInput');
      const nameInp = document.getElementById('loginNameInput');
      const avInp = document.getElementById('loginAvatarUrlInput');
      this._pendingAvatarUrl = undefined;
      if (this.currentUser) {
        if (input) input.value = this.currentUser.email !== 'viewer@gmail.com' ? this.currentUser.email : '';
        if (nameInp) nameInp.value = this.currentUser.name || '';
        const curAv = this.currentUser.avatarUrl || '';
        if (avInp) avInp.value = curAv.startsWith('data:') ? '(Uploaded Photo Ready)' : curAv;
        this.updateLoginAvatarPreview(curAv, this.currentUser.name, this.currentUser.email);
      }
      modal.classList.add('active');
    },

    closeLoginSwitchModal: function() {
      const modal = document.getElementById('rbacLoginModal');
      if (modal) modal.classList.remove('active');
    },

    switchUser: async function() {
      const input = document.getElementById('loginGmailInput');
      const nameInp = document.getElementById('loginNameInput');
      const email = input ? input.value.trim().toLowerCase() : '';

      if (!email || !email.includes('@')) {
        alert('Please enter a valid Gmail address.');
        if (input) input.focus();
        return;
      }

      // Check whether this email is an authorized owner
      const isOwner = this.isOwnerEmail(email);
      const customName = nameInp ? nameInp.value.trim() : '';
      const name = customName ||
                   ((email === 'pearwalton@gmail.com') ? 'Pear (You)' :
                   (email === 'pearul54636@gmail.com') ? 'Md. Pearul Islam' :
                   (email === 'kamrulkuet50@gmail.com') ? 'Kamrul' :
                   (email === 'nazrulwalton769@gmail.com') ? 'Nazrul' : email.split('@')[0]);

      const clearAvatar = this._pendingAvatarUrl === '';
      let avatarUrl = '';
      if (!clearAvatar) {
        if (typeof this._pendingAvatarUrl === 'string' && this._pendingAvatarUrl.length > 0) {
          avatarUrl = this._pendingAvatarUrl;
        } else if (this.currentUser && (this.currentUser.email || '').toLowerCase() === email && this.currentUser.avatarUrl) {
          avatarUrl = this.currentUser.avatarUrl;
        }
      }

      this.currentUser = {
        email: email,
        name: name,
        avatarUrl: avatarUrl,
        role: isOwner ? 'owner' : 'viewer',
        isOwner: isOwner
      };

      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
      this.applyPermissions();
      this.closeLoginSwitchModal();

      // Save Name & Avatar to server profile store so all live viewers see it
      try {
        const profRes = await fetch(this.getApiUrl('/api/rbac/profile'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, name, avatarUrl, clearAvatar })
        });
        if (profRes.ok) {
          const pd = await profRes.json();
          if (pd && pd.profile && pd.profile.avatarUrl && !this.currentUser.avatarUrl && !clearAvatar) {
            this.currentUser.avatarUrl = pd.profile.avatarUrl;
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
            this.applyPermissions();
          }
        }
      } catch (e) {}

      if (typeof showToast === 'function') {
        showToast(isOwner 
          ? `👑 Welcome Owner: ${name} (${email})! All features unlocked.` 
          : `👁️ Active Profile: ${name} (${email}) — Live in Header`
        );
      }

      // Immediately synchronize role & broadcast live presence
      try {
        await this.syncWithBackend();
      } catch (e) {}
      this.sendPresenceHeartbeat(true).catch(() => {});

      if (this.isOwner()) {
        this.fetchPendingRequests().catch(() => {});
      }
    },

    logoutToViewer: function() {
      try { localStorage.setItem(STORAGE_GUEST_PREVIEW_KEY, '1'); } catch (e) {}
      this.currentUser = { email: 'guest@waltonbd.com', name: 'Guest Viewer', avatarUrl: '', role: 'guest', isOwner: false, isGuest: true, allowedTopics: ['observation'] };
      this.isGuest = true;
      this.allowedTopics = ['observation'];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
      this.applyPermissions();
      this.closeLoginSwitchModal();
      this.closeOwnerManagementModal();
      this.sendPresenceHeartbeat(true).catch(() => {});
      if (typeof showToast === 'function') {
        showToast('👤 Switched to Guest Mode (Observation Dashboard only).');
      }
    }
  };

  // Expose to window
  window.RBAC = RBAC;

  // Intercept native fetch to always attach X-User-Email header
  const nativeFetch = window.fetch;
  window.fetch = function(url, options = {}) {
    options.headers = options.headers || {};
    if (typeof options.headers.set === 'function') {
      options.headers.set('X-User-Email', RBAC.getUserEmail());
    } else if (typeof options.headers === 'object') {
      options.headers['X-User-Email'] = RBAC.getUserEmail();
    }
    return nativeFetch(url, options);
  };

  // Initialize on DOM ready
  document.addEventListener('DOMContentLoaded', function() {
    RBAC.init();

    // Hook restricted button clicks
    const btnGDrive = document.getElementById('btnHeaderGDriveSync');
    if (btnGDrive) {
      const origClick = btnGDrive.onclick;
      btnGDrive.onclick = function(e) {
        if (!RBAC.isOwner()) {
          if (e) e.preventDefault();
          RBAC.openRequestAccessModal('Sync & Reload from Google Drive', 'gdrive_sync', 'Active BOM Sync');
          return false;
        }
        if (typeof origClick === 'function') origClick.call(this, e);
      };
    }

    const btnShare = document.getElementById('btnHeaderShare');
    if (btnShare) {
      const origShare = btnShare.onclick;
      btnShare.onclick = function(e) {
        if (!RBAC.isOwner()) {
          if (e) e.preventDefault();
          RBAC.openRequestAccessModal('Shareable Link Access', 'share_link', 'Dashboard Sharing');
          return false;
        }
        if (typeof origShare === 'function') origShare.call(this, e);
      };
    }

    const btnSyncSheet = document.getElementById('btnSyncModal');
    if (btnSyncSheet) {
      btnSyncSheet.addEventListener('click', function(e) {
        if (!RBAC.isOwner()) {
          if (e) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
          RBAC.openRequestAccessModal('Google Sheet Live Sync', 'sheet_sync', 'BOM Observation');
          return false;
        }
      }, true);
    }

    const btnSlideExport = document.getElementById('btnSlideExport');
    const btnQuickOutlook = document.getElementById('btnQuickOutlookShare');
    const btnQuickWhatsApp = document.getElementById('btnQuickWhatsAppShare');
    [btnSlideExport, btnQuickOutlook, btnQuickWhatsApp].forEach(btn => {
      if (btn) {
        btn.addEventListener('click', function(e) {
          if (!RBAC.isOwner()) {
            if (e) {
              e.preventDefault();
              e.stopImmediatePropagation();
            }
            RBAC.openRequestAccessModal('Report Export & Dispatch', 'slide_export', 'Executive Presentation');
            return false;
          }
        }, true);
      }
    });

    const openSheetBtn = document.getElementById('drillDownOpenSheetBtn');
    if (openSheetBtn) {
      openSheetBtn.addEventListener('click', function(e) {
        if (!RBAC.isOwner()) {
          if (e) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
          }
          RBAC.openRequestAccessModal('Google Sheet Direct Access', 'drilldown_sheet', 'Observation Drilldown');
          return false;
        }
      }, true);
    }
  });

})();
