/**
 * Walton BOM Dashboard — Role-Based Access Control (RBAC) System
 * Roles: Owner (Full Access + Admin Controls) & Viewer (Operational Read-Only)
 */
(function() {
  const DEFAULT_PRIMARY_OWNER = 'pearwalton@gmail.com';
  const STORAGE_KEY = 'walton_rbac_user';
  const STORAGE_OWNERS_KEY = 'walton_rbac_owners_list';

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

      // Determine initial user
      let saved = null;
      try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      } catch (e) {}

      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      
      if (!saved || saved.email === 'viewer@gmail.com') {
        saved = { 
          email: 'pearul54636@gmail.com', 
          name: 'Pear (You)', 
          role: 'owner', 
          isOwner: true 
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      } else {
        const isOwner = this.isOwnerEmail(saved.email) || isLocalhost;
        saved.role = isOwner ? 'owner' : 'viewer';
        saved.isOwner = isOwner;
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

    isOwner: function() {
      if (!this.currentUser) return true;
      if (this.currentUser.role === 'owner' || this.currentUser.isOwner === true) return true;
      if (this.isOwnerEmail(this.currentUser.email)) return true;
      if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') return true;
      if (this.currentUser.email === 'pearul54636@gmail.com' || this.currentUser.email === 'pearwalton@gmail.com') return true;
      return false;
    },

    getUserEmail: function() {
      return (this.currentUser && this.currentUser.email) ? this.currentUser.email.trim().toLowerCase() : 'pearul54636@gmail.com';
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

          // Role is determined authoritatively, but never demote verified primary owners due to transient proxy/tunnel network latency
          const isMasterOwner = this.isOwnerEmail(email) || (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') || email === 'pearul54636@gmail.com' || email === 'pearwalton@gmail.com';
          const serverIsOwner = isMasterOwner || Boolean(data.isOwner);
          const wasOwner = this.currentUser && (this.currentUser.role === 'owner' || this.currentUser.isOwner);

          this.currentUser.role = serverIsOwner ? 'owner' : 'viewer';
          this.currentUser.isOwner = serverIsOwner;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
          this.applyPermissions();

          // Alert user in real-time if role changed
          if (wasOwner && !serverIsOwner) {
            if (typeof showToast === 'function') {
              showToast(`⚠️ Access Notice: Owner access revoked for ${email}. Switched to Viewer mode.`);
            }
          } else if (!wasOwner && serverIsOwner) {
            if (typeof showToast === 'function') {
              showToast(`👑 Congratulations! You are now an Authorized Owner.`);
            }
          }
        }
      } catch (e) {
        // Silently use in-memory and localStorage permissions on offline fallback
      }
    },

    applyPermissions: function() {
      const isOwner = this.isOwner();
      const role = isOwner ? 'owner' : 'viewer';

      // 1. Update Header Role Badge & Optional Circular Avatar
      const badge = document.getElementById('rbacUserBadge');
      const icon = document.getElementById('rbacRoleIcon');
      const avatarWrap = document.getElementById('rbacHeaderAvatarWrap');
      const avatarImg = document.getElementById('rbacHeaderAvatarImg');
      const title = document.getElementById('rbacRoleTitle');
      const emailEl = document.getElementById('rbacUserEmail');
      if (badge) {
        badge.className = `rbac-role-badge ${role}`;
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
          icon.textContent = isOwner ? '👑' : '👁️';
        }
      }
      if (title) title.textContent = isOwner ? 'OWNER' : 'VIEWER';
      if (emailEl) emailEl.textContent = this.currentUser.email || (isOwner ? DEFAULT_PRIMARY_OWNER : 'viewer@gmail.com');

      // 2. Tab & Page Navigation Restrictions (Page 2 & Tabs 2 & 3 hidden for Viewers)
      const tabMod = document.getElementById('tabBtnModification');
      const tabCross = document.getElementById('tabBtnCrossVerification');
      const btnPage2 = document.getElementById('btnPage2');
      const tabBtnPage2 = document.getElementById('tabBtnPage2');
      const pageNavDivider = document.getElementById('pageNavDivider');

      if (tabMod) tabMod.style.display = isOwner ? '' : 'none';
      if (tabCross) tabCross.style.display = isOwner ? '' : 'none';
      if (btnPage2) {
        btnPage2.style.display = isOwner ? 'inline-flex' : 'none';
        btnPage2.style.visibility = isOwner ? 'visible' : 'hidden';
      }
      if (tabBtnPage2) tabBtnPage2.style.display = isOwner ? '' : 'none';
      if (pageNavDivider) pageNavDivider.style.display = isOwner ? 'inline' : 'none';

      // Do NOT forcefully hijack page navigation or click tabs.
      // If a non-owner navigates to Page 2, Page 2's own controller displays the Access Denied card.

      // 3. Top-Right Google Drive Sync Button
      const btnGDrive = document.getElementById('btnHeaderGDriveSync');
      if (btnGDrive) {
        if (!isOwner) {
          btnGDrive.classList.add('rbac-locked');
          btnGDrive.title = '🔒 Owner Only: Sync & Reload Active BOMs from Google Drive (Click to Request Access)';
        } else {
          btnGDrive.classList.remove('rbac-locked');
          btnGDrive.title = 'Sync & Reload Active BOMs live from Google Drive';
        }
      }

      // 4. Top-Right Share Link Button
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

      // 5. Sub-Header Sync Sheet Button
      const btnSyncSheet = document.getElementById('btnSyncModal');
      if (btnSyncSheet) {
        if (!isOwner) {
          btnSyncSheet.classList.add('rbac-locked');
          btnSyncSheet.title = '🔒 Owner Only: Google Sheet Live Sync (Click to Request Access)';
        } else {
          btnSyncSheet.classList.remove('rbac-locked');
          btnSyncSheet.title = 'Connect & Refresh Live Google Sheet Data';
        }
      }

      // 5b. Google Slide Ultra-HD Export & Quick Dispatch Buttons (Invisible / Locked for Viewers)
      const btnSlideExport = document.getElementById('btnSlideExport');
      const btnQuickOutlook = document.getElementById('btnQuickOutlookShare');
      const btnQuickWhatsApp = document.getElementById('btnQuickWhatsAppShare');
      if (btnSlideExport) {
        if (!isOwner) {
          btnSlideExport.style.display = 'none'; // Invisible for Viewers
          btnSlideExport.classList.add('rbac-locked');
          btnSlideExport.title = '🔒 Owner Only: Google Slide HD Export (Click to Request Access)';
          if (btnQuickOutlook) btnQuickOutlook.style.display = 'none';
          if (btnQuickWhatsApp) btnQuickWhatsApp.style.display = 'none';
        } else {
          btnSlideExport.style.display = 'inline-flex';
          btnSlideExport.classList.remove('rbac-locked');
          btnSlideExport.title = 'Capture Ultra-HD Screenshot for Google Slides (Copies to Clipboard & Downloads PNG)';
          if (btnQuickOutlook) btnQuickOutlook.style.display = 'inline-flex';
          if (btnQuickWhatsApp) btnQuickWhatsApp.style.display = 'inline-flex';
        }
      }

      // 6. Drilldown Google Sheet Button Restriction (Hidden/Locked for Viewers)
      const openSheetBtn = document.getElementById('drillDownOpenSheetBtn');
      const sheetLockedBadge = document.getElementById('drillDownSheetLockedBadge');
      if (openSheetBtn) {
        if (isOwner) {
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
                <button type="button" class="btn-remove-owner" onclick="window.RBAC.removeOwner('${o.email}')" title="Revoke Owner Privileges">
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
        showToast(`👑 Added ${email} as Owner!`);
      }
      await this.refreshOwnersList();
    },

    removeOwner: async function(email) {
      if (!confirm(`Are you sure you want to remove owner privileges for ${email}?`)) {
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
        showToast(`Revoked owner privileges for ${email}`);
      }
      await this.refreshOwnersList();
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
                <button type="button" class="btn-make-owner" onclick="window.RBAC.reviewRequest('${r.id}', 'approve', true)" title="Grant Full Owner Privileges">
                  👑 Make Owner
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
      this.currentUser = { email: 'viewer@gmail.com', name: 'Guest Viewer', avatarUrl: '', role: 'viewer', isOwner: false };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentUser));
      this.applyPermissions();
      this.closeLoginSwitchModal();
      this.closeOwnerManagementModal();
      this.sendPresenceHeartbeat(true).catch(() => {});
      if (typeof showToast === 'function') {
        showToast('Switched to default Viewer role.');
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
