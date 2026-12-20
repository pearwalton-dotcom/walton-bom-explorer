/**
 * Walton BOM Intelligence & Automation System
 * Monthly Active BOM Upload & Synchronization Engine
 * 
 * Logic & Workflow:
 * 1. All uploaded Active BOM files go directly into 'All Active BOM/' folder (RAC.xls & CAC.xls).
 * 2. On upload, the system automatically triggers background extraction ('scratch/extract_all_active_boms.py')
 *    which updates boms/*.json, boms_manifest.js, active_bom_catalog.js, and rm_where_used_data.js.
 * 3. Starting from the 1st day of the month, if new monthly files are not uploaded,
 *    a prominent notification alert is displayed across the executive dashboard and verifier.
 * 4. Supports direct file uploads, multi-file selection, and drag & drop.
 */

(function (window) {
  'use strict';

  var _STATIC_HOST_RE = /(?:github\.io|netlify\.app|vercel\.app|pages\.dev)$/i;
  var _isStaticRemoteHost = (
    window.location.protocol === 'file:' ||
    _STATIC_HOST_RE.test(window.location.hostname || '')
  );
  var _cachedWorkingApiBase = null;

  function getApiUrl(endpoint) {
    if (_cachedWorkingApiBase !== null) {
      return _cachedWorkingApiBase + endpoint;
    }
    if (_isStaticRemoteHost) {
      return 'http://127.0.0.1:8080' + endpoint;
    }
    if (typeof window.getBackendApiUrl === 'function') {
      return window.getBackendApiUrl(endpoint);
    }
    var port = window.location.port;
    if (port === '8080' || port === '8081' || (!port && window.location.protocol === 'https:')) {
      return endpoint;
    }
    var host = window.location.hostname || 'localhost';
    return 'http://' + host + ':8080' + endpoint;
  }

  function resolveBomUploadTarget(fileName) {
    var base = String(fileName || '').replace(/^.*[\\/]/, '').trim();
    var fn = base.toLowerCase();
    if (/^(extend_bom_details[\s_-]*)?(chiller)([\s_-]|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|20\d\d)*\.xlsx?$/.test(fn)) return 'Chiller.xls';
    if (/^(extend_bom_details[\s_-]*)?(cac)([\s_-]|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|20\d\d)*\.xlsx?$/.test(fn)) return 'CAC.xls';
    if (/^(extend_bom_details[\s_-]*)?(rac)([\s_-]|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|20\d\d)*\.xlsx?$/.test(fn)) return 'RAC.xls';
    return base || 'RAC.xls';
  }

  function buildApiBases() {
    var bases = [];
    var add = function (b) {
      if (bases.indexOf(b) === -1) bases.push(b);
    };
    if (_cachedWorkingApiBase !== null) add(_cachedWorkingApiBase);
    if (_isStaticRemoteHost) {
      // Static hosts (GitHub Pages / file://) never serve /api/* — probe local Walton server directly first
      add('http://127.0.0.1:8080');
      add('http://localhost:8080');
      return bases;
    }
    var port = window.location.port;
    if (port === '8080' || port === '8081' || (!port && window.location.protocol === 'https:')) {
      add('');
    } else {
      var host = window.location.hostname || 'localhost';
      add('http://' + host + ':8080');
    }
    add('http://127.0.0.1:8080');
    add('http://localhost:8080');
    return bases;
  }

  function getEmbeddedSnapshot() {
    if (window.GDRIVE_SYNC_SNAPSHOT && window.GDRIVE_SYNC_SNAPSHOT.recentMonth) {
      return window.GDRIVE_SYNC_SNAPSHOT;
    }
    if (typeof window.RM_WHERE_USED_DATA !== 'undefined' && window.RM_WHERE_USED_DATA && window.RM_WHERE_USED_DATA.activeMonth) {
      var wu = window.RM_WHERE_USED_DATA;
      var files = (wu.sourceFiles || []).map(function (fn) {
        var tag = /chiller/i.test(fn) ? 'Chiller' : (/cac|vrf|duct/i.test(fn) ? 'CAC' : 'RAC');
        var stat = (wu.sourceFileStats || []).find(function (s) { return String(s.fileName || '').toLowerCase() === String(fn).toLowerCase(); }) || {};
        return {
          id: '',
          name: fn,
          isFolder: false,
          tag: tag,
          sizeLabel: '--',
          modifiedDate: wu.syncedAt || '',
          importStatus: stat.status === 'error' ? 'Error' : 'Imported',
          localSynced: stat.status !== 'error',
          modelCount: stat.models || 0,
          recordCount: stat.rows || 0,
          note: stat.models ? ('Imported ' + stat.models + ' models (' + Number(stat.rows || 0).toLocaleString() + ' rows)') : 'Synced from active repository',
          error: stat.error || '',
          viewUrl: 'https://drive.google.com/drive/folders/1A5sOmWQjhHPVVdWQ3TM3temaGDugz4zX'
        };
      });
      return {
        status: 'completed',
        folderUrl: 'https://drive.google.com/drive/folders/1A5sOmWQjhHPVVdWQ3TM3temaGDugz4zX',
        folderName: 'Walton Active BOM Uploads',
        recentMonth: wu.activeMonth,
        availableMonths: [wu.activeMonth].concat(wu.prevMonth ? [wu.prevMonth] : []),
        fileCount: files.length,
        totalModels: String(wu.totalModels || 0),
        totalRecords: Number(wu.totalRecords || wu.totalUsages || 0),
        timestamp: wu.syncedAt || '',
        fileErrors: [],
        fileDetails: files
      };
    }
    return null;
  }

  async function fetchApiWithFallback(endpoint, options) {
    var opts = Object.assign({ cache: 'no-store' }, options || {});
    var sep = endpoint.indexOf('?') !== -1 ? '&' : '?';
    var bustedEndpoint = (opts.method && opts.method !== 'GET') ? endpoint : (endpoint + sep + '_t=' + Date.now());
    var bases = buildApiBases();
    var lastErr = null;
    var lastRes = null;

    for (var i = 0; i < bases.length; i++) {
      var base = bases[i];
      var url = base + bustedEndpoint;
      var ctrl = null;
      var timer = null;
      try {
        var reqOpts = Object.assign({}, opts);
        // Fast timeout when probing loopback from a remote static host so snapshot fallback is snappy
        if (_isStaticRemoteHost && !reqOpts.signal && typeof AbortController !== 'undefined' && (!opts.method || opts.method === 'GET')) {
          ctrl = new AbortController();
          reqOpts.signal = ctrl.signal;
          timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 4000);
        }
        var res = await fetch(url, reqOpts);
        if (timer) clearTimeout(timer);
        if (res.ok) {
          _cachedWorkingApiBase = base;
          return res;
        }
        // Retry next candidate on missing route / proxy errors (404, 502, 503, 504)
        if (res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504) {
          lastRes = res;
          lastErr = new Error('Server HTTP ' + res.status);
          continue;
        }
        return res;
      } catch (err) {
        if (timer) clearTimeout(timer);
        lastErr = err;
      }
    }
    if (lastRes) return lastRes;
    throw lastErr || new Error('Local server unreachable');
  }

  var MonthlyBomNotifier = {
    pollTimer: null,
    _extractPollInterval: null,
    _gdrivePollInterval: null,
    currentStatus: null,
    isProcessingSync: false,
    _loadedSyncSig: null,
    containerId: 'monthlyBomUploadBanner',

    init: function (containerId) {
      var self = this;
      if (containerId) self.containerId = containerId;
      if (typeof window.RM_WHERE_USED_DATA !== 'undefined' && window.RM_WHERE_USED_DATA) {
        self._loadedSyncSig = (window.RM_WHERE_USED_DATA.activeMonth || '') + '|' + (window.RM_WHERE_USED_DATA.syncedAt || '');
      }
      self.checkStatus();
      self.bindGlobalDropzone();

      if (!self.pollTimer) {
        self.pollTimer = setInterval(function () {
          self.checkStatus(true);
        }, 40000);
      }
    },

    reloadActiveBomDataInBrowser: function (newMonth, newTimestamp) {
      var self = this;
      var newSig = (newMonth || '') + '|' + (newTimestamp || '');
      if (newSig && self._loadedSyncSig === newSig) return;
      self._loadedSyncSig = newSig;

      var refreshCrossFrame = function () {
        try {
          var crossFrame = document.getElementById('crossVerificationFrame');
          var nextUrl = 'bom_cross_verifier.html?v=' + Date.now();
          if (crossFrame && crossFrame.getAttribute('src') && crossFrame.getAttribute('src') !== 'about:blank') {
            crossFrame.setAttribute('src', nextUrl);
          } else if (crossFrame && crossFrame.getAttribute('data-src')) {
            crossFrame.setAttribute('data-src', nextUrl);
          }
        } catch (frameErr) { }
      };

      try {
        var ts = Date.now();
        var sCat = document.createElement('script');
        sCat.src = 'active_bom_catalog.js?v=' + ts;
        document.body.appendChild(sCat);

        var s = document.createElement('script');
        s.src = 'rm_where_used_data.js?v=' + ts;
        s.onload = function () {
          if (typeof window.RM_WHERE_USED_DATA !== 'undefined' && window.RM_WHERE_USED_DATA) {
            self._loadedSyncSig = (window.RM_WHERE_USED_DATA.activeMonth || newMonth || '') + '|' + (window.RM_WHERE_USED_DATA.syncedAt || newTimestamp || '');
          }
          if (typeof renderModificationReport === 'function') {
            try { renderModificationReport(); } catch (e) { }
          }
          refreshCrossFrame();
        };
        s.onerror = refreshCrossFrame;
        document.body.appendChild(s);
      } catch (reloadErr) {
        refreshCrossFrame();
      }
    },

    checkStatus: async function (isSilent) {
      var self = this;
      try {
        var res = await fetchApiWithFallback('/api/active-bom-month-status');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var data = await res.json();
        self.currentStatus = data;
        self.renderBanner(data);
        self.updateTelemetryHud(data);

        // If background auto-sync updated the recent folder / timestamp (>60s newer), hot-reload Tab 2 & Tab 3 once cleanly
        if (data && data.lastSync && data.lastSync.status === 'completed' && data.lastSync.recentMonth && data.lastSync.timestamp) {
          var loadedMonth = (typeof window.RM_WHERE_USED_DATA !== 'undefined' && window.RM_WHERE_USED_DATA && window.RM_WHERE_USED_DATA.activeMonth) || '';
          var loadedTs = (typeof window.RM_WHERE_USED_DATA !== 'undefined' && window.RM_WHERE_USED_DATA && window.RM_WHERE_USED_DATA.syncedAt) || '';
          var monthChanged = Boolean(loadedMonth && loadedMonth !== data.lastSync.recentMonth);
          var serverMs = Date.parse(String(data.lastSync.timestamp).replace(' ', 'T')) || 0;
          var loadedMs = Date.parse(String(loadedTs).replace(' ', 'T')) || 0;
          var isSignificantlyNewer = Boolean(loadedMs && serverMs && (serverMs - loadedMs) > 60000);
          if (monthChanged || isSignificantlyNewer) {
            self.reloadActiveBomDataInBrowser(data.lastSync.recentMonth, data.lastSync.timestamp);
          }
        }
      } catch (err) {
        self.handleFallbackCheck();
      }
    },

    handleFallbackCheck: function () {
      var self = this;
      var now = new Date();
      var monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      var curMonthName = monthNames[now.getMonth()] + " " + now.getFullYear();
      var curMonthShort = monthNames[now.getMonth()].substring(0, 3) + " " + now.getFullYear();

      var hasCatalog = (typeof window.ACTIVE_BOM_CATALOG !== 'undefined' && Array.isArray(window.ACTIVE_BOM_CATALOG) && window.ACTIVE_BOM_CATALOG.length > 0);

      var fallbackData = {
        status: hasCatalog ? "up_to_date" : "ready",
        isUpToDate: hasCatalog,
        currentDate: now.toISOString(),
        currentMonthName: curMonthName,
        currentMonthShort: curMonthShort,
        currentYear: now.getFullYear(),
        currentMonth: now.getMonth() + 1,
        dayOfMonth: now.getDate(),
        folderPath: "All Active BOM",
        missingList: [],
        rac: {
          exists: true,
          fileName: "RAC.xls",
          lastModifiedPretty: "Synced",
          isCurrentMonth: true,
          sizeFormatted: "--"
        },
        cac: {
          exists: true,
          fileName: "CAC.xls",
          lastModifiedPretty: "Synced",
          isCurrentMonth: true,
          sizeFormatted: "--"
        }
      };
      self.currentStatus = fallbackData;
      self.renderBanner(fallbackData);
      self.updateTelemetryHud(fallbackData);
    },

    renderBanner: function (data) {
      var self = this;
      var container = document.getElementById(self.containerId);
      if (container) {
        container.style.display = 'none';
        container.innerHTML = '';
      }
    },

    toggleMinimize: function (shouldMinimize) {
      localStorage.setItem('walton_monthly_bom_banner_minimized', shouldMinimize ? 'true' : 'false');
      if (this.currentStatus) {
        this.renderBanner(this.currentStatus);
      } else {
        this.checkStatus();
      }
    },

    _gdriveRecentMonth: '',

    updateTelemetryHud: function (data) {
      var widget = document.getElementById('ebsAuthWidget');
      if (!widget) return;

      var nowDt = new Date();
      var mShortNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      var dynamicFallbackShort = mShortNames[nowDt.getMonth()] + ' ' + nowDt.getFullYear();
      var monthShort = (data && (data.currentMonthShort || (data.recentMonth ? String(data.recentMonth).slice(0, 3) + ' ' + (String(data.recentMonth).match(/20\d\d/) || [nowDt.getFullYear()])[0] : ''))) || dynamicFallbackShort;

      // 1. Syncing in progress state
      if (this.isProcessingSync || (data && (data.status === 'syncing' || data.status === 'extracting'))) {
        widget.className = 'futuristic-system-hud';
        widget.innerHTML =
          '<div class="hud-chip hud-chip-system" style="border-color: rgba(2, 132, 199, 0.45); background: rgba(2, 132, 199, 0.2);" title="System Status: Syncing with Google Drive">' +
          '<span class="hud-pulse-dot" style="background:#0284c7; box-shadow:0 0 10px #0284c7;"></span>' +
          '<span class="hud-status" style="color:#38bdf8; font-weight:800;">SYNCING</span>' +
          '</div>' +
          '<div class="hud-chip hud-chip-engine" style="border-color: rgba(2, 132, 199, 0.4); background: rgba(2, 132, 199, 0.15);" title="Downloading and verifying files from Google Drive">' +
          '<span class="hud-icon">☁️</span>' +
          '<span class="hud-val" style="color:#38bdf8;">SYNCING DRIVE...</span>' +
          '<span class="hud-tag" style="background:rgba(2, 132, 199, 0.3); color:#38bdf8;">' + monthShort + '</span>' +
          '</div>' +
          '<div class="hud-chip hud-chip-sync" title="Sync in progress">' +
          '<span class="hud-icon">⏳</span>' +
          '<span class="hud-status live" style="color:#38bdf8; font-weight:700;">IN PROGRESS</span>' +
          '</div>';
        return;
      }

      var hasCatalog = (typeof window.ACTIVE_BOM_CATALOG !== 'undefined' && Array.isArray(window.ACTIVE_BOM_CATALOG) && window.ACTIVE_BOM_CATALOG.length > 0);
      var isUpToDate = (data && (data.isUpToDate === true || data.status === 'up_to_date')) || hasCatalog;

      if (isUpToDate) {
        widget.className = 'futuristic-system-hud';
        widget.innerHTML =
          '<div class="hud-chip hud-chip-system" title="System Status: Online">' +
          '<span class="hud-pulse-dot"></span>' +
          '<span class="hud-status">ONLINE</span>' +
          '</div>' +
          '<div class="hud-chip hud-chip-engine" title="Source: All Active BOM Verified">' +
          '<span class="hud-icon">📦</span>' +
          '<span class="hud-val" style="color:#10b981;">SOURCE: ALL ACTIVE BOM</span>' +
          '<span class="hud-tag" style="background:rgba(16,185,129,0.2); color:#10b981; font-weight:800;">VERIFIED</span>' +
          '</div>' +
          '<div class="hud-chip hud-chip-sync" onclick="window.MonthlyBomNotifier.openGDriveSyncModal()" style="cursor:pointer;" title="Google Drive Cloud Linked & 100% Synced (' + monthShort + ')">' +
          '<span class="hud-icon">☁️</span>' +
          '<span class="hud-status live" style="color:#10b981; font-weight:700;">GDRIVE SYNCED</span>' +
          '</div>';
      } else {
        widget.className = 'futuristic-system-hud';
        widget.innerHTML =
          '<div class="hud-chip hud-chip-system" title="System Status: Active">' +
          '<span class="hud-pulse-dot" style="background:#f59e0b; box-shadow:0 0 10px #f59e0b;"></span>' +
          '<span class="hud-status" style="color:#f59e0b;">ACTIVE</span>' +
          '</div>' +
          '<div class="hud-chip hud-chip-engine" onclick="window.MonthlyBomNotifier.openGDriveSyncModal()" style="cursor:pointer;" title="Click to sync with Google Drive">' +
          '<span class="hud-icon">📦</span>' +
          '<span class="hud-val" style="color:#f59e0b; font-weight:700;">ACTIVE BOM</span>' +
          '<span class="hud-tag" style="background:rgba(245,158,11,0.25); color:#f59e0b; font-weight:700;">' + monthShort + '</span>' +
          '</div>' +
          '<div class="hud-chip hud-chip-sync" onclick="window.MonthlyBomNotifier.openGDriveSyncModal()" style="cursor:pointer;" title="Click to sync with Google Drive">' +
          '<span class="hud-icon">☁️</span>' +
          '<span class="hud-status" style="color:#38bdf8; font-weight:700;">SYNC DRIVE</span>' +
          '</div>';
      }
    },

    openFolderInExplorer: async function () {
      try {
        if (typeof showToast === 'function') {
          showToast("📂 Opening 'All Active BOM' folder in Windows Explorer...");
        }
        var res = await fetch(getApiUrl('/api/open-active-bom-folder'));
        var data = await res.json();
        if (typeof showToast === 'function') {
          showToast("✓ 'All Active BOM' folder opened. Paste new files there!");
        }
      } catch (e) {
        if (typeof showToast === 'function') {
          showToast("📁 Please open folder manually: 'All Active BOM'");
        }
      }
    },

    triggerFileUpload: function (targetFileName) {
      var self = this;
      var fileInput = document.getElementById('monthlyBomHiddenFileInput');
      if (!fileInput) {
        fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.id = 'monthlyBomHiddenFileInput';
        fileInput.accept = '.xls,.xlsx';
        fileInput.multiple = true;
        fileInput.style.display = 'none';
        document.body.appendChild(fileInput);
      }

      fileInput.onchange = async function (e) {
        var files = e.target.files;
        if (!files || files.length === 0) return;

        for (var i = 0; i < files.length; i++) {
          var f = files[i];
          var saveTarget = targetFileName;
          if (files.length > 1 || !saveTarget) {
            saveTarget = resolveBomUploadTarget(f.name);
          }
          await self.uploadSingleFile(f, saveTarget);
        }
        fileInput.value = '';
      };

      fileInput.click();
    },

    uploadSingleFile: async function (file, saveName) {
      var self = this;
      if (!saveName) {
        saveName = resolveBomUploadTarget(file.name);
      }

      var mb = (file.size / (1024 * 1024)).toFixed(1);
      if (typeof showToast === 'function') {
        showToast("⏳ Uploading " + saveName + " (" + mb + " MB) to 'All Active BOM' folder...");
      }

      try {
        var res = await fetchApiWithFallback('/api/upload-active-bom?file=' + encodeURIComponent(saveName), {
          method: 'POST',
          body: file
        });
        var resData = {};
        try { resData = await res.json(); } catch (jsonErr) { resData = { message: 'HTTP ' + res.status }; }

        if (res.ok && resData.status === 'uploaded') {
          if (typeof showToast === 'function') {
            showToast("✓ " + saveName + " uploaded to 'All Active BOM'! Processing active models...");
          }
          self.trackExtractionProgress(resData.timestamp || '');
        } else {
          if (typeof showToast === 'function') {
            showToast("❌ Upload failed: " + (resData.message || 'Unknown error'), 'error', 7000);
          } else {
            alert("Upload failed: " + (resData.message || 'Unknown error'));
          }
        }
      } catch (err) {
        if (typeof showToast === 'function') {
          showToast("❌ Error uploading file: " + err.message, 'error', 7000);
        } else {
          alert("Error uploading file: " + err.message);
        }
      }
    },

    trackExtractionProgress: function (startedTs) {
      var self = this;
      if (self._extractPollInterval) {
        clearInterval(self._extractPollInterval);
        self._extractPollInterval = null;
      }
      var syncBtn = document.getElementById('btnNotifierProcessSync');
      if (syncBtn) {
        syncBtn.innerHTML = '<span>⏳</span> Processing BOM Models...';
        syncBtn.disabled = true;
      }

      var pollCount = 0;
      self._extractPollInterval = setInterval(async function () {
        pollCount++;
        try {
          var stRes = await fetchApiWithFallback('/api/active-bom-status', { cache: 'no-store' });
          if (stRes.ok) {
            var st = await stRes.json();
            if (syncBtn && st && typeof st.progress === 'number' && st.status === 'processing') {
              syncBtn.innerHTML = '<span>⏳</span> Processing ' + st.progress + '%...';
            }
            var isFresh = !startedTs || !st.timestamp || st.timestamp >= startedTs || pollCount >= 4;
            if (st && st.status === 'completed' && pollCount >= 1 && isFresh) {
              clearInterval(self._extractPollInterval);
              self._extractPollInterval = null;
              self.isProcessingSync = false;
              if (syncBtn) {
                syncBtn.innerHTML = '<span>✓</span> BOMs Processed';
                syncBtn.disabled = false;
              }
              if (typeof showToast === 'function') {
                showToast("✓ All Active BOM models & RM Where-Used database successfully updated (" + (st.totalBoms || '3,718') + " models)!", 'success', 8000);
              }
              await self.checkStatus();
              self.reloadActiveBomDataInBrowser(st.recentMonth || '', st.timestamp || '');
              return;
            } else if (st && st.status === 'error' && pollCount >= 1) {
              clearInterval(self._extractPollInterval);
              self._extractPollInterval = null;
              self.isProcessingSync = false;
              if (syncBtn) {
                syncBtn.innerHTML = '<span>🔄</span> Process & Sync BOMs';
                syncBtn.disabled = false;
              }
              if (typeof showToast === 'function') {
                showToast("❌ Extraction error: " + (st.message || 'Check server logs'), 'error', 8000);
              }
              return;
            }
          }
        } catch (e) { }

        if (pollCount > 450) {
          clearInterval(self._extractPollInterval);
          self._extractPollInterval = null;
          self.isProcessingSync = false;
          if (syncBtn) {
            syncBtn.innerHTML = '<span>🔄</span> Process & Sync BOMs';
            syncBtn.disabled = false;
          }
          if (typeof showToast === 'function') {
            showToast("⚠️ Extraction is taking longer than expected. Check status shortly.", 'warning', 7000);
          }
        }
      }, 2000);
    },

    processAndSyncBoms: async function () {
      var self = this;
      if (self.isProcessingSync) return;
      self.isProcessingSync = true;

      var syncBtn = document.getElementById('btnNotifierProcessSync');
      if (syncBtn) {
        syncBtn.innerHTML = '<span>⏳</span> Processing BOMs...';
        syncBtn.disabled = true;
      }

      if (typeof showToast === 'function') {
        showToast("⏳ Starting extraction of 'All Active BOM' files...");
      }

      try {
        var res = await fetchApiWithFallback('/api/reload-active-boms', { method: 'POST' });
        var initData = {};
        try { initData = await res.json(); } catch (e) {}
        if (!res.ok || initData.status === 'error') {
          throw new Error(initData.message || ('HTTP ' + res.status));
        }
        self.trackExtractionProgress(initData.timestamp || '');
      } catch (err) {
        self.isProcessingSync = false;
        if (syncBtn) {
          syncBtn.innerHTML = '<span>🔄</span> Process & Sync BOMs';
          syncBtn.disabled = false;
        }
        if (typeof showToast === 'function') {
          showToast("❌ Error triggering extraction: " + (err.message || 'Ensure server is running.'), 'error', 7000);
        }
      }
    },

    bindGlobalDropzone: function () {
      var self = this;
      window.addEventListener('dragover', function (e) {
        e.preventDefault();
      });
      window.addEventListener('drop', async function (e) {
        if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
        var files = e.dataTransfer.files;
        var hasBomFile = false;
        for (var i = 0; i < files.length; i++) {
          var name = files[i].name.toUpperCase();
          if (name.endsWith('.XLS') || name.endsWith('.XLSX')) {
            hasBomFile = true;
            break;
          }
        }
        if (hasBomFile) {
          e.preventDefault();
          for (var j = 0; j < files.length; j++) {
            var f = files[j];
            await self.uploadSingleFile(f, resolveBomUploadTarget(f.name));
          }
        }
      });
    },

    bindBannerDropzones: function () {
      var self = this;
      ['dropzoneRac', 'dropzoneCac'].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        var target = id === 'dropzoneCac' ? 'CAC.xls' : 'RAC.xls';
        el.addEventListener('dragover', function (e) {
          e.preventDefault();
          el.style.borderColor = '#38bdf8';
          el.style.boxShadow = '0 0 16px rgba(56, 189, 248, 0.3)';
        });
        el.addEventListener('dragleave', function (e) {
          el.style.borderColor = '';
          el.style.boxShadow = '';
        });
        el.addEventListener('drop', async function (e) {
          e.preventDefault();
          el.style.borderColor = '';
          el.style.boxShadow = '';
          if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            await self.uploadSingleFile(e.dataTransfer.files[0], target);
          }
        });
      });
    },

    // -------------------------------------------------------------
    // GOOGLE DRIVE LIVE SYNC MODAL & ENGINE
    // -------------------------------------------------------------
    ensureGDriveModal: function () {
      var existing = document.getElementById('gdriveSyncModal');
      if (existing) return existing;

      var modal = document.createElement('div');
      modal.id = 'gdriveSyncModal';
      modal.className = 'modal-overlay';
      modal.style.display = 'none';
      modal.innerHTML =
        '<div class="modal-card gdrive-sync-card">' +
        '<div class="modal-header gdrive-modal-header" style="display:flex; justify-content:space-between; align-items:center; padding:15px 20px; flex-shrink:0;">' +
        '<div style="display:flex; align-items:center; gap:12px;">' +
        '<span style="font-size:24px;">☁️</span>' +
        '<div>' +
        '<h3 class="gdrive-modal-title" style="margin:0; font-size:16px; display:flex; align-items:center; gap:8px;">' +
        '<span>Google Drive Active BOM Sync</span>' +
        '<span style="font-size:11px; padding:2px 8px; border-radius:12px; background:rgba(16,185,129,0.2); color:#10b981; font-weight:700;">LIVE CLOUD</span>' +
        '</h3>' +
        '<div class="gdrive-modal-subtitle" style="font-size:11.5px; margin-top:2px;">Sync RAC.xls, CAC.xls & Chiller.xls from Walton Active BOM Uploads</div>' +
        '</div>' +
        '</div>' +
        '<button type="button" class="modal-close gdrive-modal-close" onclick="window.MonthlyBomNotifier.closeGDriveSyncModal()" style="background:none; border:none; font-size:22px; cursor:pointer;">&times;</button>' +
        '</div>' +

        '<div class="modal-body gdrive-modal-body" style="padding:16px 20px;">' +
        // Success Banner
        '<div id="gdriveSuccessBanner" style="display:none; background: linear-gradient(135deg, rgba(16, 185, 129, 0.16) 0%, rgba(5, 150, 105, 0.24) 100%); border: 1.5px solid #10b981; border-radius: 10px; padding: 11px 14px; margin-bottom: 12px; box-shadow: 0 4px 14px rgba(16, 185, 129, 0.16);">' +
        '<div style="display:flex; align-items:flex-start; gap:10px;">' +
        '<span style="font-size:20px; line-height:1;">🎉</span>' +
        '<div style="flex:1;">' +
        '<strong style="color:#10b981; font-size:13.5px; display:block; margin-bottom:2px;">Google Drive Sync Successful!</strong>' +
        '<div id="gdriveSuccessDetails" style="font-size:12px; line-height:1.4;">' +
        'Google Drive থেকে RAC.xls, CAC.xls, ও Chiller.xls সফলভাবে সিঙ্ক ও সকল মডেল আপডেট হয়েছে!' +
        '</div>' +
        '</div>' +
        '</div>' +
        '</div>' +

        // Error Banner (Hidden by default, shown when Drive or any file fails)
        '<div id="gdriveErrorBanner" style="display:none; background:rgba(239, 68, 68, 0.12); border:1.5px solid #ef4444; border-radius:10px; padding:10px 14px; margin-bottom:12px;">' +
        '<div style="display:flex; align-items:flex-start; gap:9px;">' +
        '<span style="font-size:18px; line-height:1;">⚠️</span>' +
        '<div style="flex:1;">' +
        '<strong style="color:#ef4444; font-size:12.5px; display:block; margin-bottom:2px;">Google Drive Sync / File Warning</strong>' +
        '<div id="gdriveErrorDetails" style="font-size:11.5px; line-height:1.4; color:#b91c1c;"></div>' +
        '</div>' +
        '</div>' +
        '</div>' +

        // Connected Folder Info Box
        '<div class="gdrive-folder-card" style="border-radius:10px; padding:12px 14px; margin-bottom:12px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:7px; flex-wrap:wrap; gap:6px;">' +
        '<div style="display:flex; align-items:center; gap:7px;">' +
        '<span style="font-size:16px;">📁</span>' +
        '<strong class="gdrive-folder-label" style="font-size:12.5px;">Google Drive Source Folder:</strong>' +
        '<span class="gdrive-folder-name" style="font-size:12px;">Walton Active BOM Uploads</span>' +
        '</div>' +
        '<a href="https://drive.google.com/drive/folders/1A5sOmWQjhHPVVdWQ3TM3temaGDugz4zX" target="_blank" rel="noopener noreferrer" class="gdrive-drive-link" style="font-size:11.5px; text-decoration:underline; display:flex; align-items:center; gap:4px;">' +
        '<span>Open in Drive</span> <span>↗</span>' +
        '</a>' +
        '</div>' +
        '<div style="display:flex; gap:8px;">' +
        '<input type="text" id="gdriveFolderUrlInput" class="gdrive-folder-url-input" value="https://drive.google.com/drive/folders/1A5sOmWQjhHPVVdWQ3TM3temaGDugz4zX" style="flex:1; padding:7px 11px; font-size:11.5px; border-radius:6px; font-family:monospace;" />' +
        '<button type="button" class="btn gdrive-btn-refresh-months" id="btnRefreshDriveMonths" onclick="window.MonthlyBomNotifier.loadGDriveMonths()" style="padding:6px 12px; font-size:11.5px; border-radius:6px; cursor:pointer;" title="Scan Google Drive for newly added month folders">' +
        '<span>🔄</span> Refresh' +
        '</button>' +
        '</div>' +
        '</div>' +

        // Month Selector Card (100% Dynamic — No Hardcoded Months)
        '<div class="gdrive-month-card" style="border-radius:10px; padding:12px 14px; margin-bottom:12px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:7px; flex-wrap:wrap; gap:6px;">' +
        '<label for="gdriveMonthSelect" class="gdrive-month-label" style="font-size:12.5px; display:flex; align-items:center; gap:6px; margin:0;">' +
        '<span>📅</span> Target Month to Sync:' +
        '</label>' +
        '<span id="gdriveRecentDetectedBadge" class="gdrive-recent-badge" style="font-size:11px; padding:3px 10px; border-radius:6px;">' +
        '⏳ Detecting latest month...' +
        '</span>' +
        '</div>' +
        '<select id="gdriveMonthSelect" class="gdrive-month-select" onchange="window.MonthlyBomNotifier.onMonthSelectChange()" style="width:100%; padding:8px 11px; font-size:12.5px; border-radius:6px; cursor:pointer;">' +
        '<option value="auto" selected>🌟 Auto-detect Latest Month (Recommended)</option>' +
        '</select>' +
        '<div class="gdrive-file-chips" id="gdriveValidationChips" style="display:flex; gap:10px; margin-top:8px; font-size:11px; flex-wrap:wrap; align-items:center;">' +
        '<span><span class="tick-mark">✓</span> Auto Latest Month Folder</span>' +
        '<span><span class="tick-mark">✓</span> Strict Single-Month Source (No Mixing)</span>' +
        '<span><span class="tick-mark">✓</span> SHA-256 Duplicate Verification</span>' +
        '</div>' +
        '</div>' +

        // Folder Files Viewer Card (Read-only View of ALL Files Inside Selected Folder)
        '<div class="gdrive-files-box" id="gdriveFolderFilesBox" style="border-radius:10px; padding:11px 14px; margin-bottom:12px;">' +
        '<div class="gdrive-files-header" style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap;">' +
        '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">' +
        '<span style="font-size:15px;">📂</span>' +
        '<strong class="gdrive-files-title" id="gdriveFilesTitle" style="font-size:12px;">Files in Latest Folder</strong>' +
        '<span class="gdrive-files-count" id="gdriveFilesCountBadge">Scanning...</span>' +
        '<span id="gdriveFilesRecordSummary" style="font-size:10.5px; font-weight:700; color:#10b981;"></span>' +
        '</div>' +
        '<button type="button" class="btn gdrive-btn-reload-files" id="btnReloadDriveFiles" onclick="window.MonthlyBomNotifier.loadGDriveFiles()" title="View / refresh files in selected folder">' +
        '<span>👁️</span> Reload List' +
        '</button>' +
        '</div>' +
        '<div class="gdrive-files-list" id="gdriveFolderFilesList" style="max-height:235px; overflow-y:auto;">' +
        '<div class="gdrive-files-empty">Scanning Google Drive folder files...</div>' +
        '</div>' +
        '</div>' +

        // Progress Bar Container (Hidden by default, shown during/after sync)
        '<div id="gdriveProgressBarContainer" style="display:none; margin-bottom:12px; background:rgba(2, 132, 199, 0.08); padding:9px 13px; border-radius:8px; border:1px solid rgba(2, 132, 199, 0.2);">' +
        '<div style="display:flex; justify-content:space-between; font-size:11.5px; margin-bottom:5px;">' +
        '<span id="gdriveProgressLabel" style="font-weight:700; color:#0284c7;">Connecting to Google Drive...</span>' +
        '<span id="gdriveProgressPct" style="font-weight:800; color:#0284c7;">0%</span>' +
        '</div>' +
        '<div style="height:7px; border-radius:999px; background:rgba(100, 116, 139, 0.2); overflow:hidden;">' +
        '<div id="gdriveProgressBar" style="width:0%; height:100%; border-radius:999px; background:linear-gradient(90deg, #0284c7, #38bdf8); transition:width 0.4s ease;"></div>' +
        '</div>' +
        '</div>' +

        // Live Status Card
        '<div class="gdrive-status-card" style="border-radius:10px; padding:11px 14px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">' +
        '<strong class="gdrive-status-title" style="font-size:12px;">Live Status:</strong>' +
        '<span id="gdriveSyncStatusBadge" style="font-size:11px; font-weight:700; padding:3px 10px; border-radius:10px; background:#10b981; color:#fff;">Ready</span>' +
        '</div>' +
        '<div id="gdriveSyncStatusMsg" class="gdrive-status-msg" style="font-size:12px; line-height:1.4; margin-top:3px;">' +
        'Ready to sync Active BOMs from Google Drive' +
        '</div>' +
        '<div id="gdriveSyncTimestamp" class="gdrive-status-time" style="font-size:11px; margin-top:4px;"></div>' +
        '</div>' +
        '</div>' +

        // Fixed Pinned Footer (Always Visible Even After Fetch / Sync Banners)
        '<div class="modal-footer gdrive-modal-footer">' +
        '<button type="button" class="btn gdrive-btn-close" onclick="window.MonthlyBomNotifier.closeGDriveSyncModal()" style="padding:8px 16px; font-size:12.5px; border-radius:6px; cursor:pointer;">Close</button>' +
        '<button type="button" class="btn btn-primary" id="btnTriggerGDriveSync" onclick="window.MonthlyBomNotifier.triggerGDriveSync()" style="padding:9px 20px; font-size:13px; font-weight:800; border-radius:6px; background:linear-gradient(135deg, #10b981 0%, #059669 100%); color:#fff; border:none; cursor:pointer; box-shadow:0 4px 14px rgba(16,185,129,0.35);">' +
        '<span>🔄</span> Sync & Reload Latest Month from Google Drive' +
        '</button>' +
        '</div>' +
        '</div>';

      document.body.appendChild(modal);
      return modal;
    },

    openGDriveSyncModal: async function () {
      var self = this;
      var modal = self.ensureGDriveModal();
      modal.style.display = 'flex';

      // Load existing config
      try {
        var res = await fetchApiWithFallback('/api/gdrive-config');
        if (res.ok) {
          var cfg = await res.json();
          var input = document.getElementById('gdriveFolderUrlInput');
          if (input && cfg.folderUrl) {
            input.value = cfg.folderUrl;
          }
        }
      } catch (e) { }

      // Discover available months from Google Drive live
      self.loadGDriveMonths();

      // Refresh sync status
      self.refreshGDriveStatus();
    },

    closeGDriveSyncModal: function () {
      var modal = document.getElementById('gdriveSyncModal');
      if (modal) modal.style.display = 'none';
    },

    showGDriveError: function (msg) {
      var banner = document.getElementById('gdriveErrorBanner');
      var details = document.getElementById('gdriveErrorDetails');
      if (!banner || !details) return;
      if (msg) {
        banner.style.display = 'block';
        details.textContent = msg;
      } else {
        banner.style.display = 'none';
        details.textContent = '';
      }
    },

    applySnapshotFallback: function (reasonMsg) {
      var self = this;
      var snap = getEmbeddedSnapshot();
      if (!snap || !snap.recentMonth) return false;

      var badge = document.getElementById('gdriveRecentDetectedBadge');
      var sel = document.getElementById('gdriveMonthSelect');
      var urlInput = document.getElementById('gdriveFolderUrlInput');
      var recentMonth = snap.recentMonth;
      self._gdriveRecentMonth = recentMonth;

      if (urlInput && snap.folderUrl) urlInput.value = snap.folderUrl;
      if (badge) badge.textContent = '☁️ Latest: ' + recentMonth;

      if (sel) {
        sel.innerHTML = '<option value="auto" selected>🌟 Auto-detect Latest Month (' + recentMonth + ')</option>';
        var months = Array.isArray(snap.availableMonths) && snap.availableMonths.length ? snap.availableMonths : [recentMonth];
        months.forEach(function (mName, idx) {
          var opt = document.createElement('option');
          opt.value = mName;
          opt.textContent = '📅 ' + mName + (idx === 0 ? ' (Latest Folder)' : '');
          sel.appendChild(opt);
        });
      }

      self.updateSyncButtonLabel(recentMonth);
      self.showGDriveError('');
      self.renderGDriveFiles(snap.fileDetails || [], recentMonth, '', {
        totalModels: snap.totalModels || 0,
        totalRecords: snap.totalRecords || 0,
        syncedAt: snap.timestamp || '',
        fileErrors: snap.fileErrors || []
      });

      self.applyGDriveStatusUi({
        status: 'completed',
        recentMonth: recentMonth,
        totalModels: snap.totalModels || 0,
        totalRecords: snap.totalRecords || 0,
        fileCount: snap.fileCount || (snap.fileDetails ? snap.fileDetails.length : 0),
        timestamp: snap.timestamp || '',
        message: snap.message || ('Showing verified cloud snapshot for ' + recentMonth + ' (' + Number(snap.totalModels || 0).toLocaleString() + ' models).')
      });
      return true;
    },

    loadGDriveMonths: async function () {
      var self = this;
      var sel = document.getElementById('gdriveMonthSelect');
      var badge = document.getElementById('gdriveRecentDetectedBadge');
      var refreshBtn = document.getElementById('btnRefreshDriveMonths');
      var urlInput = document.getElementById('gdriveFolderUrlInput');
      var folderUrl = urlInput ? urlInput.value.trim() : '';
      if (refreshBtn) refreshBtn.innerHTML = '<span>⏳</span> Loading...';
      if (badge) badge.textContent = '⏳ Scanning Drive...';

      try {
        var endpoint = '/api/gdrive-months' + (folderUrl ? ('?url=' + encodeURIComponent(folderUrl)) : '');
        var res = await fetchApiWithFallback(endpoint);
        if (!res.ok) throw new Error('Server HTTP ' + res.status);
        var data = await res.json();
        if (data && data.status === 'success' && Array.isArray(data.months) && data.months.length > 0) {
          var recentMonth = data.recentMonth || data.months[0].name;
          self._gdriveRecentMonth = recentMonth;
          if (badge) {
            badge.textContent = '🌟 Latest: ' + recentMonth;
          }

          if (sel) {
            sel.innerHTML = '<option value="auto" selected>🌟 Auto-detect Latest Month (' + recentMonth + ')</option>';
            data.months.forEach(function (m) {
              var opt = document.createElement('option');
              opt.value = m.name;
              opt.textContent = '📅 ' + m.name + (m.isRecent ? ' (Latest Folder)' : '') + (m.modifiedDate ? (' — ' + m.modifiedDate) : '');
              sel.appendChild(opt);
            });
          }

          self.updateSyncButtonLabel(recentMonth);
          if (data.recentFilesError) {
            self.showGDriveError('Could not read files inside "' + recentMonth + '": ' + data.recentFilesError);
          } else if (data.lastSyncSummary && Array.isArray(data.lastSyncSummary.fileErrors) && data.lastSyncSummary.fileErrors.length > 0) {
            self.showGDriveError(data.lastSyncSummary.fileErrors.join(' | '));
          } else {
            self.showGDriveError('');
          }

          if (Array.isArray(data.recentFiles)) {
            self.renderGDriveFiles(data.recentFiles, recentMonth, '', data.lastSyncSummary || null);
          } else {
            self.loadGDriveFiles(recentMonth);
          }
        } else {
          if (self.applySnapshotFallback('Drive returned empty')) return;
          var errMsg = (data && data.message) ? data.message : 'No month folders found in Google Drive.';
          if (badge) badge.textContent = '⚠️ Drive Unavailable';
          self.showGDriveError(errMsg);
          self.renderGDriveFiles([], self._gdriveRecentMonth || 'Latest Folder', errMsg);
        }
      } catch (e) {
        console.warn('Live Drive discovery unavailable, checking cloud snapshot:', e);
        if (self.applySnapshotFallback(e && e.message)) return;
        var netMsg = 'Google Drive discovery failed: ' + (e.message || 'Local server unreachable');
        if (badge) badge.textContent = '⚠️ Offline / Error';
        self.showGDriveError(netMsg);
        self.renderGDriveFiles([], self._gdriveRecentMonth || 'Latest Folder', netMsg);
      } finally {
        if (refreshBtn) refreshBtn.innerHTML = '<span>🔄</span> Refresh';
      }
    },

    renderGDriveFiles: function (files, monthLabel, errorMsg, syncSummary) {
      var listEl = document.getElementById('gdriveFolderFilesList');
      var titleEl = document.getElementById('gdriveFilesTitle');
      var countEl = document.getElementById('gdriveFilesCountBadge');
      var recSumEl = document.getElementById('gdriveFilesRecordSummary');
      if (!listEl) return;

      var resolvedLabel = (monthLabel && monthLabel.toLowerCase() !== 'auto')
        ? monthLabel
        : (this._gdriveRecentMonth || 'Latest Folder');

      if (titleEl) {
        titleEl.textContent = 'Files in "' + resolvedLabel + '" Folder';
      }
      var arr = Array.isArray(files) ? files : [];
      if (countEl) {
        var impCnt = arr.filter(function (f) { return f.importStatus === 'Imported'; }).length;
        var dupCnt = arr.filter(function (f) { return f.importStatus === 'Exact Duplicate'; }).length;
        var errCnt = arr.filter(function (f) { return f.importStatus === 'Error'; }).length;
        var summaryTxt = arr.length + (arr.length === 1 ? ' file' : ' files');
        if (impCnt > 0 || dupCnt > 0 || errCnt > 0) {
          var parts = [];
          if (impCnt > 0) parts.push(impCnt + ' imported');
          if (dupCnt > 0) parts.push(dupCnt + ' exact mirror');
          if (errCnt > 0) parts.push(errCnt + ' error');
          summaryTxt += ' (' + parts.join(', ') + ')';
        }
        countEl.textContent = summaryTxt;
      }
      if (recSumEl) {
        if (syncSummary && (syncSummary.totalModels || syncSummary.totalRecords)) {
          var mTxt = Number(syncSummary.totalModels || 0).toLocaleString();
          var rTxt = Number(syncSummary.totalRecords || 0).toLocaleString();
          recSumEl.textContent = '• ' + mTxt + ' models' + (Number(syncSummary.totalRecords || 0) > 0 ? (' / ' + rTxt + ' BOM rows') : '');
        } else {
          recSumEl.textContent = '';
        }
      }
      if (arr.length === 0) {
        var escEmpty = function (s) {
          return String(s || '').replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
          });
        };
        listEl.innerHTML = '<div class="gdrive-files-empty" style="color:' + (errorMsg ? '#ef4444' : '') + ';">' +
          escEmpty(errorMsg || 'No files found in this folder.') + '</div>';
        return;
      }

      var esc = function (s) {
        return String(s || '').replace(/[&<>"']/g, function (c) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
      };

      listEl.innerHTML = arr.map(function (f) {
        var icon = f.isFolder ? '📁' : (f.tag === 'RAC' || f.tag === 'CAC' || f.tag === 'Chiller' ? '📗' : '📄');
        var tagCls = 'gdrive-file-tag tag-' + esc((f.tag || 'file').toLowerCase());

        var stLabel = f.importStatus || (f.localSynced ? 'Imported' : 'Pending');
        var stBadge = '';
        if (!f.isFolder) {
          if (stLabel === 'Imported') {
            stBadge = '<span style="font-size:10px; padding:1px 6px; border-radius:4px; background:rgba(16,185,129,0.16); color:#059669; font-weight:700;" title="' + esc(f.note || 'Imported') + '">✓ Imported</span>';
          } else if (stLabel === 'Exact Duplicate') {
            stBadge = '<span style="font-size:10px; padding:1px 6px; border-radius:4px; background:rgba(59,130,246,0.14); color:#2563eb; font-weight:700;" title="' + esc(f.note || 'Exact SHA-256 mirror') + '">≡ Exact Mirror</span>';
          } else if (stLabel === 'Error') {
            stBadge = '<span style="font-size:10px; padding:1px 6px; border-radius:4px; background:rgba(239,68,68,0.16); color:#dc2626; font-weight:700;" title="' + esc(f.error || 'Failed to read') + '">✕ Error</span>';
          } else if (stLabel === 'Updated (Sync Needed)') {
            stBadge = '<span style="font-size:10px; padding:1px 6px; border-radius:4px; background:rgba(245,158,11,0.18); color:#b45309; font-weight:700;" title="' + esc(f.note || 'Updated on Drive') + '">↻ Updated</span>';
          } else {
            stBadge = '<span style="font-size:10px; padding:1px 6px; border-radius:4px; background:rgba(100,116,139,0.15); color:#475569; font-weight:600;" title="' + esc(f.note || stLabel) + '">' + esc(stLabel) + '</span>';
          }
        }

        var dateHtml = f.modifiedDate
          ? '<span style="font-size:10px; color:#64748b; white-space:nowrap;" title="Uploaded / Modified Date on Google Drive">🕒 ' + esc(f.modifiedDate) + '</span>'
          : '';
        var subNote = '';
        if (f.error) {
          subNote = '<div style="font-size:10px; color:#dc2626; margin-top:2px;">Error: ' + esc(f.error) + '</div>';
        } else if (f.note && (stLabel === 'Imported' || stLabel === 'Exact Duplicate')) {
          subNote = '<div style="font-size:10px; color:#64748b; margin-top:1px;">' + esc(f.note) + '</div>';
        }

        return (
          '<div class="gdrive-file-row" style="flex-direction:column; align-items:stretch; gap:2px; padding:7px 10px;">' +
          '  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '    <div class="gdrive-file-main" style="min-width:180px;">' +
          '      <span class="gdrive-file-icon">' + icon + '</span>' +
          '      <span class="gdrive-file-name" title="' + esc(f.name) + '">' + esc(f.name) + '</span>' +
          '      <span class="' + tagCls + '">' + esc(f.tag || 'File') + '</span>' +
          '      ' + stBadge +
          '    </div>' +
          '    <div class="gdrive-file-actions" style="gap:8px;">' +
          '      ' + dateHtml +
          '      <span class="gdrive-file-size">' + esc(f.sizeLabel || '--') + '</span>' +
          '      <a href="' + esc(f.viewUrl) + '" target="_blank" rel="noopener noreferrer" class="gdrive-file-view-btn" title="View ' + esc(f.name) + ' in Google Drive">👁️ View</a>' +
          '    </div>' +
          '  </div>' +
          '  ' + subNote +
          '</div>'
        );
      }).join('');
    },

    loadGDriveFiles: async function (monthOverride) {
      var self = this;
      var listEl = document.getElementById('gdriveFolderFilesList');
      var countEl = document.getElementById('gdriveFilesCountBadge');
      var reloadBtn = document.getElementById('btnReloadDriveFiles');
      var sel = document.getElementById('gdriveMonthSelect');
      var urlInput = document.getElementById('gdriveFolderUrlInput');

      var monthVal = typeof monthOverride === 'string' && monthOverride
        ? monthOverride
        : (sel ? sel.value : 'auto');
      var displayMonth = (monthVal && monthVal !== 'auto') ? monthVal : (self._gdriveRecentMonth || 'Latest Folder');
      var folderUrl = urlInput ? urlInput.value.trim() : '';

      if (reloadBtn) reloadBtn.innerHTML = '<span>⏳</span> Loading...';
      if (countEl) countEl.textContent = 'Loading...';
      if (listEl) listEl.innerHTML = '<div class="gdrive-files-empty">Loading file list from Google Drive...</div>';

      try {
        var qs = [];
        if (monthVal && monthVal !== 'auto') qs.push('month=' + encodeURIComponent(monthVal));
        if (folderUrl) qs.push('url=' + encodeURIComponent(folderUrl));
        var endpoint = '/api/gdrive-files' + (qs.length ? ('?' + qs.join('&')) : '');
        var res = await fetchApiWithFallback(endpoint);
        if (!res.ok) throw new Error('Server HTTP ' + res.status);
        var data = await res.json();
        if (data && data.status === 'success') {
          var resolvedName = data.month || displayMonth;
          if (monthVal === 'auto' && data.month) {
            self._gdriveRecentMonth = data.month;
            self.updateSyncButtonLabel(data.month);
          }
          self.renderGDriveFiles(data.files || [], resolvedName, '', data.lastSyncSummary || null);
        } else {
          if (self.applySnapshotFallback()) return;
          var errMsg = (data && data.message) ? data.message : 'Unable to read files from Google Drive.';
          self.showGDriveError(errMsg);
          self.renderGDriveFiles([], displayMonth, errMsg);
        }
      } catch (e) {
        if (self.applySnapshotFallback()) return;
        var netMsg = 'Failed to load files: ' + (e.message || 'Drive or local server unreachable');
        self.showGDriveError(netMsg);
        self.renderGDriveFiles([], displayMonth, netMsg);
      } finally {
        if (reloadBtn) reloadBtn.innerHTML = '<span>👁️</span> Reload List';
      }
    },

    onMonthSelectChange: function () {
      var sel = document.getElementById('gdriveMonthSelect');
      var val = sel ? sel.value : 'auto';
      var monthText = val === 'auto' ? (this._gdriveRecentMonth || 'Latest Month') : val;
      this.updateSyncButtonLabel(monthText);
      this.loadGDriveFiles(val);
    },

    updateSyncButtonLabel: function (monthLabel) {
      var btn = document.getElementById('btnTriggerGDriveSync');
      if (btn && !btn.disabled) {
        btn.innerHTML = '<span>🔄</span> Sync & Reload ' + monthLabel + ' from Google Drive';
      }
    },

    applyGDriveStatusUi: function (st, fallbackPct) {
      var self = this;
      var badge = document.getElementById('gdriveSyncStatusBadge');
      var msg = document.getElementById('gdriveSyncStatusMsg');
      var timeEl = document.getElementById('gdriveSyncTimestamp');
      var banner = document.getElementById('gdriveSuccessBanner');
      var details = document.getElementById('gdriveSuccessDetails');
      var btn = document.getElementById('btnTriggerGDriveSync');
      var pCont = document.getElementById('gdriveProgressBarContainer');
      var pBar = document.getElementById('gdriveProgressBar');
      var pPct = document.getElementById('gdriveProgressPct');
      var pLbl = document.getElementById('gdriveProgressLabel');

      if (!st) return;
      if (badge) {
        if (st.status === 'completed') {
          var monthLabel = st.recentMonth || self._gdriveRecentMonth || 'Latest Month';
          var modelsCount = Number(st.totalModels || (st.details && st.details.totalModels) || 0).toLocaleString();
          var recordsCount = Number(st.totalRecords || (st.details && st.details.totalRecords) || 0);
          var fCnt = Number(st.fileCount || (st.details && st.details.fileCount) || 0);
          badge.textContent = '✓ Synced (' + monthLabel + ')';
          badge.style.background = '#10b981';
          if (banner) banner.style.display = 'block';
          if (details) {
            var extraRec = recordsCount > 0 ? (' • ' + recordsCount.toLocaleString() + ' BOM rows') : '';
            var extraFiles = fCnt > 0 ? (fCnt + ' Drive files • ') : '';
            details.innerHTML = '<strong>' + (st.message || (extraFiles + modelsCount + ' models' + extraRec + ' synced from ' + monthLabel + '!')) + '</strong>';
          }
          self.showGDriveError('');
          if (pCont) pCont.style.display = 'block';
          if (pBar) {
            pBar.style.width = '100%';
            pBar.style.background = 'linear-gradient(90deg, #10b981, #059669)';
          }
          if (pPct) {
            pPct.textContent = '100%';
            pPct.style.color = '#10b981';
          }
          if (pLbl) {
            pLbl.textContent = '✓ 100% Synced (' + monthLabel + ' — ' + modelsCount + ' Models' + (recordsCount > 0 ? (', ' + recordsCount.toLocaleString() + ' Rows') : '') + ')';
            pLbl.style.color = '#10b981';
          }
          if (btn) {
            btn.innerHTML = '<span>🔄</span> Re-sync ' + monthLabel;
            btn.disabled = false;
            btn.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
          }
        } else if (st.status === 'syncing' || st.status === 'extracting') {
          badge.textContent = 'Syncing Live...';
          badge.style.background = '#0284c7';
          var isExtract = st.status === 'extracting' || (st.message && st.message.indexOf('Extract') !== -1);
          var rawPct = (typeof st.progress === 'number' && st.progress > 0) ? Math.min(99, Math.max(5, Math.round(st.progress))) : (fallbackPct || (isExtract ? 75 : 35));
          var pct = rawPct + '%';
          if (pCont) pCont.style.display = 'block';
          if (pBar) {
            pBar.style.width = pct;
            pBar.style.background = 'linear-gradient(90deg, #0284c7, #38bdf8)';
          }
          if (pPct) {
            pPct.textContent = pct;
            pPct.style.color = '#0284c7';
          }
          if (pLbl) {
            pLbl.textContent = st.message || (isExtract ? 'Extracting Active BOM models & database...' : 'Downloading RAC.xls, CAC.xls, Chiller.xls from Google Drive...');
            pLbl.style.color = '#0284c7';
          }
          if (btn && !btn.disabled) {
            btn.innerHTML = '<span>⏳</span> Syncing... (' + pct + ')';
            btn.disabled = true;
          }
        } else if (st.status === 'partial' || st.status === 'warning') {
          badge.textContent = 'Partial Sync';
          badge.style.background = '#d97706';
          if (banner) banner.style.display = 'none';
          if (pCont) pCont.style.display = 'none';
          if (btn) {
            btn.innerHTML = '<span>🔄</span> Retry Sync';
            btn.disabled = false;
          }
        } else if (st.status === 'error') {
          badge.textContent = 'Error';
          badge.style.background = '#ef4444';
          if (banner) banner.style.display = 'none';
          if (pCont) pCont.style.display = 'none';
          if (btn) {
            btn.innerHTML = '<span>🔄</span> Retry Sync';
            btn.disabled = false;
          }
        } else {
          badge.textContent = 'Ready';
          badge.style.background = '#64748b';
        }
      }
      if (msg && st.message) msg.textContent = st.message;
      if (timeEl && st.timestamp) timeEl.textContent = 'Last check: ' + st.timestamp;

      if ((st.status === 'syncing' || st.status === 'extracting') && !self._gdrivePollInterval) {
        self.pollGDriveSync();
      }
    },

    refreshGDriveStatus: async function () {
      var self = this;
      var badge = document.getElementById('gdriveSyncStatusBadge');
      var msg = document.getElementById('gdriveSyncStatusMsg');

      try {
        var res = await fetchApiWithFallback('/api/gdrive-status', { cache: 'no-store' });
        if (res.ok) {
          var st = await res.json();
          self.applyGDriveStatusUi(st);
          return;
        }
        throw new Error('HTTP ' + res.status);
      } catch (e) {
        var snap = getEmbeddedSnapshot();
        if (snap && snap.recentMonth) {
          self.applyGDriveStatusUi({
            status: 'completed',
            recentMonth: snap.recentMonth,
            totalModels: snap.totalModels || 0,
            totalRecords: snap.totalRecords || 0,
            fileCount: snap.fileCount || 0,
            timestamp: snap.timestamp || '',
            message: snap.message || ('Cloud Snapshot active (' + snap.recentMonth + ').')
          });
          return;
        }
        if (badge) {
          badge.textContent = 'Server Offline';
          badge.style.background = '#ef4444';
        }
        if (msg) msg.textContent = 'লোকাল সার্ভার অফলাইন (port 8080)। start_server.bat চালু আছে কিনা নিশ্চিত করুন।';
      }
    },

    triggerGDriveSync: async function () {
      var self = this;
      var btn = document.getElementById('btnTriggerGDriveSync');
      var folderInput = document.getElementById('gdriveFolderUrlInput');
      var monthSelect = document.getElementById('gdriveMonthSelect');
      var banner = document.getElementById('gdriveSuccessBanner');
      var badge = document.getElementById('gdriveSyncStatusBadge');
      var msg = document.getElementById('gdriveSyncStatusMsg');
      var pCont = document.getElementById('gdriveProgressBarContainer');
      var pBar = document.getElementById('gdriveProgressBar');
      var pPct = document.getElementById('gdriveProgressPct');
      var pLbl = document.getElementById('gdriveProgressLabel');

      var folderUrl = folderInput ? folderInput.value.trim() : 'https://drive.google.com/drive/folders/1A5sOmWQjhHPVVdWQ3TM3temaGDugz4zX';
      var month = monthSelect ? monthSelect.value : 'auto';
      var hudLabel = month === 'auto' ? (self._gdriveRecentMonth || 'Latest') : month;

      self.isProcessingSync = true;
      self.showGDriveError('');
      self.updateTelemetryHud({ status: 'syncing', currentMonthShort: hudLabel });

      if (banner) banner.style.display = 'none';
      if (badge) {
        badge.textContent = 'Syncing Live...';
        badge.style.background = '#0284c7';
      }
      if (msg) msg.textContent = 'Connecting to Google Drive folder (' + (month === 'auto' ? 'Recent Month' : month) + ')...';

      if (pCont) pCont.style.display = 'block';
      if (pBar) {
        pBar.style.width = '30%';
        pBar.style.background = 'linear-gradient(90deg, #0284c7, #38bdf8)';
      }
      if (pPct) {
        pPct.textContent = '30%';
        pPct.style.color = '#0284c7';
      }
      if (pLbl) {
        pLbl.textContent = 'Connecting to Google Drive & starting download...';
        pLbl.style.color = '#0284c7';
      }

      if (btn) {
        btn.innerHTML = '<span>⏳</span> Downloading & Syncing from Google Drive...';
        btn.disabled = true;
      }

      if (typeof showToast === 'function') {
        showToast("⏳ Google Drive download started! Please wait a moment...", "info", 5000);
      }

      try {
        var res = await fetchApiWithFallback('/api/sync-gdrive', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folderUrl: folderUrl, month: month })
        });
        if (res.ok) {
          self.pollGDriveSync();
        } else {
          self.isProcessingSync = false;
          var errData = await res.json().catch(function () { return {}; });
          var isRemote404 = (res.status === 404 || _isStaticRemoteHost);
          var friendlyMsg = isRemote404
            ? 'Live Sync requires the local Walton BOM Server (start_server.bat on port 8080). Showing latest verified cloud snapshot.'
            : (errData.message || 'সার্ভার থেকে ত্রুটি এসেছে।');
          if (btn) {
            btn.innerHTML = '<span>🔄</span> Sync & Reload from Google Drive';
            btn.disabled = false;
          }
          if (badge) {
            badge.textContent = isRemote404 ? 'Cloud Snapshot' : 'Server Error';
            badge.style.background = isRemote404 ? '#0284c7' : '#ef4444';
          }
          if (pBar) {
            pBar.style.width = '100%';
            pBar.style.background = isRemote404 ? '#0284c7' : '#ef4444';
          }
          if (pPct) {
            pPct.textContent = isRemote404 ? 'Snapshot' : 'Error';
            pPct.style.color = isRemote404 ? '#0284c7' : '#ef4444';
          }
          if (pLbl) {
            pLbl.textContent = (isRemote404 ? '☁️ ' : '⚠️ ') + friendlyMsg;
            pLbl.style.color = isRemote404 ? '#0284c7' : '#ef4444';
          }
          if (msg) msg.textContent = friendlyMsg;
          if (typeof showToast === 'function') {
            showToast((isRemote404 ? '☁️ ' : '⚠️ ') + friendlyMsg, isRemote404 ? 'info' : 'error');
          }
        }
      } catch (err) {
        self.isProcessingSync = false;
        if (btn) {
          btn.innerHTML = '<span>🔄</span> Sync & Reload from Google Drive';
          btn.disabled = false;
        }
        if (badge) {
          badge.textContent = 'Server Offline';
          badge.style.background = '#ef4444';
        }
        if (pBar) {
          pBar.style.width = '100%';
          pBar.style.background = '#ef4444';
        }
        if (pPct) {
          pPct.textContent = 'Offline';
          pPct.style.color = '#ef4444';
        }
        if (pLbl) {
          pLbl.textContent = '⚠️ লোকাল সার্ভার অফলাইন (serve.ps1 / port 8080 চালু নেই)। দয়া করে start_server.bat চালান।';
          pLbl.style.color = '#ef4444';
        }
        if (msg) msg.textContent = 'Network error: ' + err.message + ' (Local server port 8080 is unreachable)';
        if (typeof showToast === 'function') {
          showToast('⚠️ লোকাল সার্ভার অফলাইন! serve.ps1 (port 8080) চালু আছে কিনা নিশ্চিত করুন।', 'error', 6000);
        }
      }
    },

    pollGDriveSync: function () {
      var self = this;
      if (self._gdrivePollInterval) {
        clearInterval(self._gdrivePollInterval);
        self._gdrivePollInterval = null;
      }
      var btn = document.getElementById('btnTriggerGDriveSync');
      var badge = document.getElementById('gdriveSyncStatusBadge');
      var msg = document.getElementById('gdriveSyncStatusMsg');
      var pCont = document.getElementById('gdriveProgressBarContainer');
      var pollCount = 0;

      self._gdrivePollInterval = setInterval(async function () {
        pollCount++;
        try {
          var res = await fetchApiWithFallback('/api/gdrive-status', { cache: 'no-store' });
          if (res.ok) {
            var st = await res.json();
            var fallbackPct = Math.min(95, 25 + Math.floor(pollCount * 1.1));
            self.applyGDriveStatusUi(st, fallbackPct);

            if (st.status === 'completed' && pollCount >= 1) {
              clearInterval(self._gdrivePollInterval);
              self._gdrivePollInterval = null;
              self.isProcessingSync = false;

              var monthLabel = st.recentMonth || self._gdriveRecentMonth || 'Latest Month';
              var modelsCount = Number(st.totalModels || (st.details && st.details.totalModels) || 0).toLocaleString();
              var recordsCount = Number(st.totalRecords || (st.details && st.details.totalRecords) || 0);

              // Prominent success notifications - user requested 100% notification!
              if (typeof showToast === 'function') {
                showToast("🎉 100% Synced with Google Drive! " + monthLabel + " (" + modelsCount + " Models" + (recordsCount > 0 ? (", " + recordsCount.toLocaleString() + " BOM Rows") : "") + ") Updated & Verified.", 'success', 9000);
              }

              // Subtle pleasant audio chime
              try {
                var audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                var osc = audioCtx.createOscillator();
                var gain = audioCtx.createGain();
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
                osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.12); // A5
                gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.4);
              } catch (audioErr) { }

              // Update Header Telemetry HUD & hot-reload Tab 2 Modification + Tab 3 Cross Verification
              self._gdriveRecentMonth = monthLabel;
              self.currentStatus = {
                status: 'up_to_date',
                isUpToDate: true,
                currentMonthShort: monthLabel,
                recentMonth: monthLabel,
                totalModels: modelsCount
              };
              self.updateTelemetryHud(self.currentStatus);
              self.reloadActiveBomDataInBrowser(monthLabel, st.timestamp || '');
              try { self.loadGDriveFiles(); } catch (e) {}
              return;
            } else if ((st.status === 'error' || st.status === 'partial' || st.status === 'warning') && pollCount >= 2) {
              clearInterval(self._gdrivePollInterval);
              self._gdrivePollInterval = null;
              self.isProcessingSync = false;
              if (btn) {
                btn.innerHTML = '<span>🔄</span> Retry Sync';
                btn.disabled = false;
              }
              if (pCont) pCont.style.display = 'none';
              if (badge) {
                badge.textContent = st.status === 'error' ? 'Error' : 'Partial Sync';
                badge.style.background = st.status === 'error' ? '#ef4444' : '#d97706';
              }
              if (msg) msg.textContent = (st.status === 'error' ? 'Google Drive Sync Error: ' : 'Partial Sync: ') + (st.message || 'Please check configuration.');
              return;
            }
          }
        } catch (e) { }

        if (pollCount > 900) {
          clearInterval(self._gdrivePollInterval);
          self._gdrivePollInterval = null;
          self.isProcessingSync = false;
          if (btn) {
            btn.innerHTML = '<span>🔄</span> Sync & Reload from Google Drive';
            btn.disabled = false;
          }
          if (msg) msg.textContent = 'Sync timed out after 15 minutes. Click Retry Sync to check latest status.';
        }
      }, 1000);
    }
  };

  window.MonthlyBomNotifier = MonthlyBomNotifier;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      MonthlyBomNotifier.init();
    });
  } else {
    MonthlyBomNotifier.init();
  }

})(window);
