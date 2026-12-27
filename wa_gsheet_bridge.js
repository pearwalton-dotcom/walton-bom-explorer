/**
 * Walton BOM Intelligence System
 * WhatsApp Group + Dashboard -> Google Sheet Auto-Sync & Ownership Bridge
 */
(function (window) {
  'use strict';

  const DEFAULT_SHEET_ID = '1HzLGHBNKV3X0s07GGHyJrN5znfdVVRXKxCS00b_6020';
  const DEFAULT_GID = '2126555275';
  const LS_WEBHOOK_KEY = 'walton_gsheet_webhook_url';
  const LS_AUTO_REPORT_KEY = 'walton_gsheet_auto_report';
  const LS_AUTO_MAIL_KEY = 'walton_gsheet_auto_mail';
  const LS_LAST_NOTIFIED_CONN_KEY = 'walton_wa_last_notified_connected_at';

  const APPS_SCRIPT_CODE = `// =========================================================================
// WALTON BOM - GOOGLE SHEET AUTO-SYNC WEB APP (Bound to BOM Upload Task List)
// Sheet GID: 2126555275 (Daily BOM Observation)
// =========================================================================
var TARGET_GID = "2126555275";

function getTargetSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getSheetId()) === String(TARGET_GID)) {
      return sheets[i];
    }
  }
  return ss.getSheetByName("Daily BOM Observation") || ss.getActiveSheet();
}

function resolveColumns_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 12);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var map = {
    slNo: 1,
    org: 2,
    unit: 3,
    month: 4,
    model: 5,
    version: 6,
    fgCode: 7,
    remarks: 8,
    mailSubject: 9,
    observationDate: 10,
    mailDate: 11,
    status: 12
  };
  for (var c = 0; c < headers.length; c++) {
    var h = String(headers[c] || "").trim().toLowerCase();
    if (!h) continue;
    if (h.indexOf("sl") === 0) map.slNo = c + 1;
    else if (h === "org") map.org = c + 1;
    else if (h === "unit") map.unit = c + 1;
    else if (h === "month") map.month = c + 1;
    else if (h === "model") map.model = c + 1;
    else if (h === "version") map.version = c + 1;
    else if (h.indexOf("fg") !== -1 && h.indexOf("code") !== -1) map.fgCode = c + 1;
    else if (h.indexOf("remark") !== -1) map.remarks = c + 1;
    else if (h.indexOf("mail") !== -1 && h.indexOf("subject") !== -1) map.mailSubject = c + 1;
    else if (h.indexOf("observation") !== -1) map.observationDate = c + 1;
    else if (h.indexOf("mail") !== -1 && h.indexOf("date") !== -1) map.mailDate = c + 1;
    else if (h === "status") map.status = c + 1;
  }
  // Ensure Status column header exists at Col L (12)
  if (String(headers[map.status - 1] || "").trim() === "") {
    sheet.getRange(1, map.status).setValue("Status");
  }
  return map;
}

function getLastPopulatedRow_(sheet, cols) {
  var maxRow = Math.max(sheet.getLastRow(), 1);
  if (maxRow <= 1) return { lastRow: 1, maxSl: 0, values: [] };
  var numCols = Math.max(cols.status, 12);
  var vals = sheet.getRange(1, 1, maxRow, numCols).getValues();
  var lastDataRow = 1;
  var maxSl = 0;
  for (var r = 1; r < vals.length; r++) {
    var slVal = parseInt(vals[r][cols.slNo - 1], 10);
    if (!isNaN(slVal) && slVal > maxSl) maxSl = slVal;
    var fgVal = String(vals[r][cols.fgCode - 1] || "").trim();
    var modVal = String(vals[r][cols.model - 1] || "").trim();
    if (fgVal !== "" || modVal !== "") {
      lastDataRow = r + 1;
    }
  }
  return { lastRow: lastDataRow, maxSl: maxSl, values: vals };
}

function formatDateText_(val) {
  if (!val) return "";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), "dd/MM/yyyy");
  }
  return String(val).trim();
}

function prepareRowFormatting_(sheet, srcRow, targetRow, numCols) {
  if (srcRow <= 1 || targetRow <= srcRow) return;
  try {
    var srcRange = sheet.getRange(srcRow, 1, 1, numCols);
    var dstRange = sheet.getRange(targetRow, 1, 1, numCols);
    // Copy dropdown validations only if target cells don't already have them
    var existingVals = dstRange.getDataValidations();
    var srcValidations = srcRange.getDataValidations();
    var hasAny = false;
    for (var i = 0; i < existingVals[0].length; i++) {
      if (existingVals[0][i] !== null) { hasAny = true; break; }
    }
    if (!hasAny) {
      dstRange.setDataValidations(srcValidations);
    }
    srcRange.copyTo(dstRange, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  } catch (e) {}
}

function writeObservationCells_(sheet, rowIdx, cols, rowData, slNumber, isNew) {
  if (isNew && slNumber) {
    sheet.getRange(rowIdx, cols.slNo).setValue(slNumber);
  }
  if (rowData.org) sheet.getRange(rowIdx, cols.org).setValue(String(rowData.org).trim());
  if (rowData.unit) sheet.getRange(rowIdx, cols.unit).setValue(String(rowData.unit).trim());
  if (rowData.month) sheet.getRange(rowIdx, cols.month).setValue(String(rowData.month).trim());
  if (rowData.model) sheet.getRange(rowIdx, cols.model).setValue(String(rowData.model).trim());
  if (rowData.version) sheet.getRange(rowIdx, cols.version).setValue(String(rowData.version).trim());
  if (rowData.fgCode) sheet.getRange(rowIdx, cols.fgCode).setValue(String(rowData.fgCode).trim());
  if (rowData.remarks !== undefined && rowData.remarks !== null && String(rowData.remarks).trim() !== "") {
    sheet.getRange(rowIdx, cols.remarks).setValue(String(rowData.remarks).trim());
  }
  if (rowData.observationDate) {
    var dCell = sheet.getRange(rowIdx, cols.observationDate);
    dCell.setNumberFormat("@");
    dCell.setValue(String(rowData.observationDate).trim());
  }
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  return handleRequest_({ action: "ping" });
}

function doPost(e) {
  var body = {};
  try {
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
  } catch (err) {
    return jsonOut_({ ok: false, error: "Invalid JSON payload: " + err.message });
  }
  return handleRequest_(body);
}

function handleRequest_(body) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getTargetSheet_();
    var cols = resolveColumns_(sheet);
    var action = String(body.action || "ping");

    if (action === "ping") {
      var info = getLastPopulatedRow_(sheet, cols);
      var owner = "";
      try { owner = ss.getOwner() ? ss.getOwner().getEmail() : ""; } catch (e) {}
      var editors = [];
      try { editors = ss.getEditors().map(function(u) { return u.getEmail(); }); } catch (e) {}
      return jsonOut_({
        ok: true,
        sheetName: sheet.getName(),
        gid: String(sheet.getSheetId()),
        ownerEmail: owner,
        editors: editors,
        lastRow: info.lastRow,
        lastSl: info.maxSl
      });
    }

    if (action === "add_editor") {
      var email = String(body.email || "").trim();
      if (!email) return jsonOut_({ ok: false, error: "Email is required" });
      ss.addEditor(email);
      var editorsList = [];
      try { editorsList = ss.getEditors().map(function(u) { return u.getEmail(); }); } catch (e) {}
      return jsonOut_({ ok: true, addedEditor: email, editors: editorsList });
    }

    if (action === "upsert_observation") {
      var row = body.row || {};
      var fg = String(row.fgCode || "").trim();
      if (!fg) return jsonOut_({ ok: false, error: "FG Code missing" });
      var obsDate = String(row.observationDate || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy")).trim();
      row.observationDate = obsDate;

      var info = getLastPopulatedRow_(sheet, cols);
      var vals = info.values;
      var matchedRowIdx = -1;
      for (var r = vals.length - 1; r >= 1; r--) {
        var rFg = String(vals[r][cols.fgCode - 1] || "").trim();
        var rDate = formatDateText_(vals[r][cols.observationDate - 1]);
        if (rFg === fg && rDate === obsDate) {
          matchedRowIdx = r + 1;
          break;
        }
      }

      if (matchedRowIdx > 1) {
        writeObservationCells_(sheet, matchedRowIdx, cols, row, null, false);
        return jsonOut_({
          ok: true,
          mode: "updated",
          rowIndex: matchedRowIdx,
          slNo: vals[matchedRowIdx - 1][cols.slNo - 1],
          fgCode: fg
        });
      }

      var nextRow = info.lastRow + 1;
      var nextSl = info.maxSl + 1;
      prepareRowFormatting_(sheet, info.lastRow, nextRow, Math.max(cols.status, 12));
      writeObservationCells_(sheet, nextRow, cols, row, nextSl, true);
      return jsonOut_({
        ok: true,
        mode: "inserted",
        rowIndex: nextRow,
        slNo: nextSl,
        fgCode: fg
      });
    }

    if (action === "mark_mailed") {
      var mFg = String(body.fgCode || (body.row && body.row.fgCode) || "").trim();
      if (!mFg) return jsonOut_({ ok: false, error: "FG Code missing for mark_mailed" });
      var mSubject = String(body.mailSubject || "").trim();
      var mDate = String(body.mailDate || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy")).trim();
      var mStatus = String(body.status || "Sent from Email").trim();
      var prefObsDate = String(body.observationDate || "").trim();

      var info2 = getLastPopulatedRow_(sheet, cols);
      var vals2 = info2.values;
      var targetIdx = -1;

      // 1. Prefer matching FG Code + same observation date
      if (prefObsDate) {
        for (var i = vals2.length - 1; i >= 1; i--) {
          if (String(vals2[i][cols.fgCode - 1] || "").trim() === mFg &&
              formatDateText_(vals2[i][cols.observationDate - 1]) === prefObsDate) {
            targetIdx = i + 1;
            break;
          }
        }
      }
      // 2. Otherwise latest unmailed row for FG Code, or latest row for FG Code
      if (targetIdx === -1) {
        for (var j = vals2.length - 1; j >= 1; j--) {
          if (String(vals2[j][cols.fgCode - 1] || "").trim() === mFg &&
              String(vals2[j][cols.mailDate - 1] || "").trim() === "") {
            targetIdx = j + 1;
            break;
          }
        }
      }
      if (targetIdx === -1) {
        for (var k = vals2.length - 1; k >= 1; k--) {
          if (String(vals2[k][cols.fgCode - 1] || "").trim() === mFg) {
            targetIdx = k + 1;
            break;
          }
        }
      }

      // 3. If row still not in sheet, insert observation row first
      if (targetIdx === -1 && body.row) {
        targetIdx = info2.lastRow + 1;
        var newSl = info2.maxSl + 1;
        prepareRowFormatting_(sheet, info2.lastRow, targetIdx, Math.max(cols.status, 12));
        writeObservationCells_(sheet, targetIdx, cols, body.row, newSl, true);
      }

      if (targetIdx > 1) {
        if (mSubject) sheet.getRange(targetIdx, cols.mailSubject).setValue(mSubject);
        var mdCell = sheet.getRange(targetIdx, cols.mailDate);
        mdCell.setNumberFormat("@");
        mdCell.setValue(mDate);
        sheet.getRange(targetIdx, cols.status).setValue(mStatus);
        return jsonOut_({
          ok: true,
          mode: "marked_mailed",
          rowIndex: targetIdx,
          fgCode: mFg,
          status: mStatus
        });
      }
      return jsonOut_({ ok: false, error: "Could not find or create row for FG " + mFg });
    }

    return jsonOut_({ ok: false, error: "Unknown action: " + action });
  } finally {
    lock.releaseLock();
  }
}`;

  let _lastGoodApiBase = null;

  function getApiCandidates(endpoint) {
    const urls = [];
    const loc = window.location;
    if (loc && (loc.protocol === 'http:' || loc.protocol === 'https:') && (loc.port === '8080' || loc.port === '8081')) {
      urls.push('');
    }
    urls.push('http://localhost:8080');
    urls.push('http://127.0.0.1:8080');
    const uniqueBases = [...new Set(urls)];
    if (_lastGoodApiBase !== null && uniqueBases.includes(_lastGoodApiBase)) {
      return [_lastGoodApiBase + endpoint, ...uniqueBases.filter(b => b !== _lastGoodApiBase).map(b => b + endpoint)];
    }
    return uniqueBases.map(b => b + endpoint);
  }

  const SS_WA_AUTH_TOKEN_KEY = 'walton_wa_sec_session_token';
  const LS_WA_AUTH_TOKEN_KEY = 'walton_wa_sec_session_token_v1';
  let _waAuthTokenMem = '';
  let _lastAuthState = null;
  let _lastSecuritySnapshot = null;
  let _waDurationTimer = null;
  let _waConnectedAtMs = 0;
  let _waQrExpiresAtMs = 0;
  let _activeSecTab = '';
  let _waStatusInFlight = false;

  function getWaAuthToken() {
    if (_waAuthTokenMem) return _waAuthTokenMem;
    try {
      const fromSession = (sessionStorage.getItem(SS_WA_AUTH_TOKEN_KEY) || '').trim();
      if (fromSession) return fromSession;
    } catch (e) {}
    try {
      return (localStorage.getItem(LS_WA_AUTH_TOKEN_KEY) || '').trim();
    } catch (e) { return ''; }
  }
  function setWaAuthToken(tok) {
    _waAuthTokenMem = (tok || '').trim();
    try {
      if (_waAuthTokenMem) sessionStorage.setItem(SS_WA_AUTH_TOKEN_KEY, _waAuthTokenMem);
      else sessionStorage.removeItem(SS_WA_AUTH_TOKEN_KEY);
    } catch (e) {}
    try {
      if (_waAuthTokenMem) localStorage.setItem(LS_WA_AUTH_TOKEN_KEY, _waAuthTokenMem);
      else localStorage.removeItem(LS_WA_AUTH_TOKEN_KEY);
    } catch (e) {}
  }

  async function apiCall(endpoint, options) {
    const opts = Object.assign({ cache: 'no-store', credentials: 'include' }, options || {});
    const tok = getWaAuthToken();
    const hdrs = Object.assign({}, opts.headers || {});
    if (tok && !hdrs['X-WA-Auth-Token']) hdrs['X-WA-Auth-Token'] = tok;
    opts.headers = hdrs;
    const timeoutMs = opts.timeoutMs || ((endpoint.includes('gsheet-push') || endpoint.includes('wa-auth') || endpoint.includes('wa-control')) ? 22000 : 8000);
    const candidates = getApiCandidates(endpoint);
    let lastErr = null;
    for (const u of candidates) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const t = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
        const r = await fetch(u, Object.assign({}, opts, { signal: ctrl ? ctrl.signal : undefined }));
        if (t) clearTimeout(t);
        const ct = (r.headers && r.headers.get('content-type')) || '';
        if (r.ok || (ct.includes('application/json') && r.status < 500)) {
          _lastGoodApiBase = u.slice(0, u.length - endpoint.length);
          return await r.json();
        }
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('Local server unavailable');
  }

  function getCachedWebhookUrl() {
    try { return (localStorage.getItem(LS_WEBHOOK_KEY) || '').trim(); } catch (e) { return ''; }
  }
  function setCachedWebhookUrl(url) {
    try { localStorage.setItem(LS_WEBHOOK_KEY, (url || '').trim()); } catch (e) {}
  }

  function isAutoReportSyncEnabled() {
    try {
      const v = localStorage.getItem(LS_AUTO_REPORT_KEY);
      return v === null ? true : v === 'true';
    } catch (e) { return true; }
  }
  function isAutoMailSyncEnabled() {
    try {
      const v = localStorage.getItem(LS_AUTO_MAIL_KEY);
      return v === null ? true : v === 'true';
    } catch (e) { return true; }
  }

  function formatShortMonth(d = new Date()) {
    const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${m[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`;
  }

  function formatDDMMYYYY(d = new Date()) {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
  }

  function cleanShortModelName(fullName) {
    if (!fullName) return '';
    return String(fullName)
      .replace(/^WALTON\s+(?:Ceiling|Cassette|Split|Duct(?:ed)?|Floor\s*Standing|Package|Chiller|VRF|Commercial|Residential)?\s*(?:Type\s*)?(?:Air\s*Conditioner\s*)?/i, '')
      .trim();
  }

  function detectSheetOrg(item) {
    if (!item) return 'RAC';
    const combined = `${item.ItemName || ''} ${item.Org || ''}`.toUpperCase();
    if (/\b(WCM|WDM|WWM|WDC|VRF)\b/i.test(combined)) return 'VRF';
    if (String(item.Org || '').toUpperCase() === 'CAC' || String(item.Org || '').toUpperCase() === 'CHILLER') return 'CAC';
    if (/\b(WCI|WCN|WFI|CASSETTE|CEILING|DUCT|HEXACOMB|FREDDO|CORDELIA|CHILLER)\b/i.test(combined)) return 'CAC';
    return 'RAC';
  }

  function detectSheetUnit(item) {
    if (!item) return 'IDU';
    const name = String(item.ItemName || '');
    if (/\b(INDOOR|IDU)\b/i.test(name)) return 'IDU';
    if (/\b(OUTDOOR|ODU)\b/i.test(name)) return 'ODU';
    return 'IDU';
  }

  function formatCompactQty(val) {
    const n = Number(val);
    if (isNaN(n)) return '0';
    if (Number.isInteger(n)) return String(n);
    return String(Number(n.toFixed(5)));
  }

  function buildRowPayloadFromObs(selectedItem, floorObsData) {
    if (!selectedItem || !floorObsData) return null;
    const now = new Date();
    return {
      org: detectSheetOrg(selectedItem),
      unit: detectSheetUnit(selectedItem),
      month: formatShortMonth(now),
      model: cleanShortModelName(selectedItem.ItemName) || `FG #${selectedItem.ItemCode}`,
      version: selectedItem.Version || 'Standard',
      fgCode: String(selectedItem.ItemCode || '').trim(),
      // Keep Google Sheet Remarks column empty automatically as requested
      remarks: '',
      mailSubject: '',
      observationDate: formatDDMMYYYY(now),
      mailDate: '',
      status: ''
    };
  }

  async function postToSheetWebhook(payload) {
    // 1. Try local server proxy first (handles Apps Script redirects reliably & reads gsheet_sync_config.json)
    try {
      const proxyRes = await apiCall('/api/gsheet-push', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(payload)
      });
      if (proxyRes && (proxyRes.ok || proxyRes.error)) {
        return proxyRes;
      }
    } catch (e) {}

    // 2. Direct browser fallback (works on GitHub Pages / file:// using localStorage webhook URL)
    const directUrl = getCachedWebhookUrl();
    if (!directUrl) {
      return { ok: false, notConfigured: true, error: 'Google Sheet Apps Script URL not set yet.' };
    }
    const resp = await fetch(directUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(payload)
    });
    return await resp.json();
  }

  async function syncObservationRow(selectedItem, floorObsData) {
    const row = buildRowPayloadFromObs(selectedItem, floorObsData);
    if (!row) return { ok: false, error: 'Missing observation data' };
    return await postToSheetWebhook({
      action: 'upsert_observation',
      gid: DEFAULT_GID,
      row
    });
  }

  async function markMailedInSheet(selectedItem, floorObsData, mailSubject) {
    if (!selectedItem) return { ok: false, error: 'No selected item' };
    const now = new Date();
    const row = floorObsData ? buildRowPayloadFromObs(selectedItem, floorObsData) : null;
    return await postToSheetWebhook({
      action: 'mark_mailed',
      gid: DEFAULT_GID,
      fgCode: String(selectedItem.ItemCode || '').trim(),
      observationDate: formatDDMMYYYY(now),
      mailSubject: mailSubject || '',
      mailDate: formatDDMMYYYY(now),
      status: 'Sent from Email',
      row
    });
  }

  let _qrPollTimer = null;
  let _qrPollIntervalMs = 0;
  let _bgWatchTimer = null;
  let _bgWatchIntervalMs = 0;
  let _lastWaStatus = '';
  let _lastWaUser = '';
  let _notifiedConnectedKey = '';
  let _lastQrDataUrl = '';
  let _lastGroupsSig = '';
  let _lastAutoGroupRefreshTs = 0;
  let _waStatusFailCount = 0;
  let _modalIsOpen = false;

  function ensureWaStylesInjected() {
    if (document.getElementById('waBridgeDynamicStyles')) return;
    const style = document.createElement('style');
    style.id = 'waBridgeDynamicStyles';
    style.textContent = `
      @keyframes waSlideDown {
        from { opacity: 0; transform: translateY(-18px) scale(0.96); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      @keyframes waGreenPulse {
        0%, 100% { box-shadow: 0 0 0 2px rgba(34,197,94,0.85), 0 0 0 0 rgba(34,197,94,0.55); }
        50% { box-shadow: 0 0 0 3px rgba(34,197,94,1), 0 0 0 10px rgba(34,197,94,0); }
      }
      @keyframes waIndeterminateBar {
        0% { transform: translateX(-100%); }
        100% { transform: translateX(260%); }
      }
    `;
    document.head.appendChild(style);
  }

  function requestBrowserNotificationPermission() {
    try {
      if (typeof window.Notification !== 'undefined' && Notification.permission === 'default') {
        const p = Notification.requestPermission();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) {}
  }

  function playWaConnectChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 pleasant chime
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.gain.setValueAtTime(0.001, now + i * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.11, now + i * 0.11 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.34);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.36);
      });
      setTimeout(() => { try { ctx.close(); } catch (e) {} }, 1200);
    } catch (e) {}
  }

  function showWaNotificationToast(title, subtitle, variant = 'success', durationMs = 15000) {
    ensureWaStylesInjected();
    let container = document.getElementById('waToastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'waToastContainer';
      container.style.cssText = 'position:fixed; top:16px; left:50%; transform:translateX(-50%); z-index:100020; display:flex; flex-direction:column; gap:10px; width:min(460px, calc(100vw - 28px)); pointer-events:none; font-family:Inter,Segoe UI,sans-serif;';
      document.body.appendChild(container);
    }

    const isOk = variant === 'success';
    const bg = isOk
      ? 'linear-gradient(135deg,#15803d 0%,#14532d 100%)'
      : variant === 'warn'
        ? 'linear-gradient(135deg,#b45309 0%,#92400e 100%)'
        : 'linear-gradient(135deg,#0284c7 0%,#1e40af 100%)';
    const borderCol = isOk ? '#4ade80' : variant === 'warn' ? '#fbbf24' : '#38bdf8';

    const toast = document.createElement('div');
    toast.style.cssText = `pointer-events:auto; background:${bg}; color:#ffffff; padding:14px 16px; border-radius:14px; box-shadow:0 18px 44px rgba(2,6,23,0.52); border:2px solid ${borderCol}; display:flex; align-items:flex-start; gap:12px; transition:opacity 0.28s, transform 0.28s; animation:waSlideDown 0.28s ease-out;`;
    toast.innerHTML = `
      <div style="font-size:26px; line-height:1.05; flex-shrink:0;">${isOk ? '✅' : variant === 'warn' ? '⚠️' : '📱'}</div>
      <div style="flex:1; min-width:0;">
        <div style="font-size:15px; font-weight:800; letter-spacing:0.01em;">${String(title).replace(/</g, '&lt;')}</div>
        <div style="font-size:12.5px; color:#f0fdf4; margin-top:4px; line-height:1.45;">${String(subtitle).replace(/</g, '&lt;')}</div>
      </div>
      <button type="button" title="Dismiss" style="background:rgba(255,255,255,0.2); border:none; color:#ffffff; width:26px; height:26px; border-radius:7px; cursor:pointer; font-size:14px; font-weight:700; flex-shrink:0;">✕</button>
    `;
    const btnClose = toast.querySelector('button');
    const dismiss = () => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-10px)';
      setTimeout(() => toast.remove(), 300);
    };
    btnClose.onclick = dismiss;
    container.appendChild(toast);
    setTimeout(dismiss, durationMs);
  }

  function updateHeaderWaButton(status, st, binCount = 0, justConnected = false) {
    ensureWaStylesInjected();
    const hdrBtn = document.getElementById('btnHeaderWaGsheetSync');
    if (!hdrBtn) return;
    if (!hdrBtn.dataset.baseLabel) {
      hdrBtn.dataset.baseLabel = hdrBtn.innerHTML;
    }
    const binTag = binCount > 0 ? ` • 📬${binCount}` : '';
    if (status === 'connected') {
      const who = (st && st.connectedUser) ? ` (${st.connectedUser})` : '';
      hdrBtn.innerHTML = `🟢 WA Linked${String(who).replace(/</g, '&lt;')}${binTag}`;
      hdrBtn.title = `WhatsApp Linked${who} — Auto-syncing FG messages & Sheet${binCount > 0 ? ` (${binCount} in Email Bin)` : ''}`;
      if (justConnected) {
        hdrBtn.style.animation = 'waGreenPulse 1.1s ease-in-out 6';
        setTimeout(() => {
          if (_lastWaStatus === 'connected') hdrBtn.style.animation = '';
        }, 7000);
      }
      hdrBtn.style.boxShadow = '0 0 0 2px rgba(34,197,94,0.75)';
    } else if (status === 'qr_ready') {
      hdrBtn.style.animation = '';
      hdrBtn.innerHTML = `📷 Scan WA QR${binTag}`;
      hdrBtn.title = 'Click to scan WhatsApp QR code';
      hdrBtn.style.boxShadow = '0 0 0 2px rgba(245,158,11,0.7)';
    } else if (status === 'pairing' || status === 'authenticating' || status === 'loading') {
      hdrBtn.style.animation = '';
      const pct = st && typeof st.progress === 'number' && st.progress > 0 ? ` ${st.progress}%` : '';
      hdrBtn.innerHTML = `⏳ WA Linking${pct}...`;
      hdrBtn.style.boxShadow = '0 0 0 2px rgba(56,189,248,0.75)';
    } else {
      hdrBtn.style.animation = '';
      hdrBtn.innerHTML = hdrBtn.dataset.baseLabel + binTag;
      hdrBtn.style.boxShadow = '';
    }
  }

  function ensureModalInjected() {
    if (document.getElementById('waGsheetModal')) return;
    const modal = document.createElement('div');
    modal.id = 'waGsheetModal';
    modal.className = 'modal-overlay';
    modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(2,6,23,0.72); z-index:99999; align-items:center; justify-content:center; padding:16px; backdrop-filter:blur(6px);';
    modal.innerHTML = `
      <div style="background:#ffffff; color:#0f172a; width:100%; max-width:840px; max-height:92vh; overflow-y:auto; border-radius:16px; box-shadow:0 25px 60px rgba(2,6,23,0.45); border:1px solid #cbd5e1; font-family:Inter,Segoe UI,sans-serif;">
        <div style="display:flex; align-items:center; justify-content:space-between; padding:16px 22px; background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%); color:#ffffff; border-radius:16px 16px 0 0;">
          <div>
            <div style="font-size:16px; font-weight:800; display:flex; align-items:center; gap:8px;">
              <span>🤖</span> WhatsApp Group + Dashboard → Google Sheet Auto-Sync
            </div>
            <div style="font-size:12px; color:#cbd5e1; margin-top:2px;">
              Worker WhatsApp message &amp; R&amp;I Mail status automatically sync to BOM Upload Task List (GID: 2126555275)
            </div>
          </div>
          <button type="button" id="btnCloseWaGsheetModal" style="background:rgba(255,255,255,0.16); border:none; color:#ffffff; width:32px; height:32px; border-radius:8px; font-size:18px; cursor:pointer;">✕</button>
        </div>

        <div style="padding:18px 22px; display:flex; flex-direction:column; gap:16px;">
          <!-- Section 1: Google Sheet Apps Script Webhook -->
          <div style="border:1.5px solid #cbd5e1; border-radius:12px; padding:14px 16px; background:#f8fafc;">
            <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
              <strong style="font-size:13.5px; color:#0f172a;">1. Google Sheet Live Write Connection</strong>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <a href="https://docs.google.com/spreadsheets/d/${DEFAULT_SHEET_ID}/edit#gid=${DEFAULT_GID}" target="_blank"
                  style="font-size:11.5px; font-weight:700; color:#0284c7; background:#e0f2fe; padding:5px 10px; border-radius:6px; text-decoration:none;">
                  📊 Open Google Sheet
                </a>
                <button type="button" id="btnCopyAppsScriptCode"
                  style="font-size:11.5px; font-weight:700; color:#ffffff; background:#0284c7; border:none; padding:5px 11px; border-radius:6px; cursor:pointer;">
                  📋 Copy Apps Script Code
                </button>
              </div>
            </div>
            <div style="font-size:11.5px; color:#475569; background:#ffffff; border:1px dashed #94a3b8; border-radius:8px; padding:8px 11px; margin-bottom:10px; line-height:1.45;">
              <strong>১ মিনিটের সেটআপ:</strong> (১) ওপরের <strong>Open Google Sheet</strong> এ যান → <strong>Extensions → Apps Script</strong> খুলুন। (২) <strong>Copy Apps Script Code</strong> চেপে কোডটি পেস্ট করে Save করুন। (৩) <strong>Deploy → New deployment → Type: Web app → Execute as: Me → Who has access: Anyone → Deploy</strong> করে Web App URL নিচে পেস্ট করুন।
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <input type="text" id="inpGsheetWebhookUrl" placeholder="Paste Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec)"
                style="flex:1; min-width:260px; padding:8px 11px; border:1.5px solid #cbd5e1; border-radius:8px; font-size:12.5px; color:#0f172a; background:#ffffff;">
              <button type="button" id="btnSaveTestGsheet"
                style="padding:8px 15px; background:#16a34a; color:#ffffff; border:none; border-radius:8px; font-size:12.5px; font-weight:700; cursor:pointer; white-space:nowrap;">
                ✓ Save &amp; Test
              </button>
            </div>
            <div style="display:flex; gap:16px; flex-wrap:wrap; margin-top:10px; font-size:12px; color:#334155;">
              <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
                <input type="checkbox" id="chkAutoReportSync"> Auto-save row on <strong>Generate Report</strong>
              </label>
              <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
                <input type="checkbox" id="chkAutoMailSync"> Auto-fill Mail Subject, Date &amp; <strong>Sent from Email</strong> on <strong>Open in Outlook</strong>
              </label>
            </div>
            <div id="gsheetTestStatus" style="margin-top:8px; font-size:12px;"></div>
          </div>

          <!-- Section 2: Secure Single-Admin WhatsApp Connection Management -->
          <div style="border:1.5px solid #cbd5e1; border-radius:12px; padding:14px 16px; background:#f8fafc;">
            <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <strong style="font-size:13.5px; color:#0f172a;">2. Secure WhatsApp Connection Management</strong>
                <span id="waGlobalLockBadge" style="font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:999px; background:#e2e8f0; color:#475569;">🔓 UNLOCKED</span>
              </div>
              <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                <span id="waStatusBadge" style="font-size:11px; font-weight:700; padding:3px 10px; border-radius:999px; background:#e2e8f0; color:#334155;">Checking...</span>
                <button type="button" id="btnStartWaService" style="font-size:11.5px; font-weight:700; padding:5px 11px; border-radius:6px; border:none; background:#15803d; color:#ffffff; cursor:pointer;">🔐 CONNECT WHATSAPP</button>
                <button type="button" id="btnLogoutWaService" style="font-size:11.5px; font-weight:700; padding:5px 10px; border-radius:6px; border:1px solid #cbd5e1; background:#ffffff; color:#dc2626; cursor:pointer;">Disconnect</button>
                <button type="button" id="btnVerifyTerminationWa" style="display:none; font-size:11.5px; font-weight:700; padding:5px 10px; border-radius:6px; border:1px solid #f59e0b; background:#fffbeb; color:#b45309; cursor:pointer;">✓ Verify Termination</button>
                <button type="button" id="btnEmergencyDisconnectWa" style="display:none; font-size:11.5px; font-weight:800; padding:5px 10px; border-radius:6px; border:none; background:#b91c1c; color:#ffffff; cursor:pointer;">🚨 Emergency Disconnect</button>
              </div>
            </div>

            <!-- Layer 1: Individual Admin Auth Bar (Separate from Background WhatsApp Session!) -->
            <div id="waSecAuthBar" style="margin-bottom:10px; padding:9px 11px; border-radius:9px; background:#eef2ff; border:1px solid #c7d2fe; font-size:11.5px; color:#1e293b;">
              <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
                <span id="waAuthStatusText" style="font-weight:700; color:#3730a3;">🔒 Checking Admin security session...</span>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <button type="button" id="btnWaAuthOpenLogin" style="font-size:11px; font-weight:700; padding:4px 9px; border-radius:6px; border:none; background:#4f46e5; color:#fff; cursor:pointer;">Sign In</button>
                  <button type="button" id="btnWaAuthOpenEnroll" style="font-size:11px; font-weight:700; padding:4px 9px; border-radius:6px; border:1px solid #6366f1; background:#fff; color:#4338ca; cursor:pointer;">Enroll / MFA</button>
                  <button type="button" id="btnWaAuthMfaSetup" style="display:none; font-size:11px; font-weight:700; padding:4px 9px; border-radius:6px; border:1px solid #0284c7; background:#fff; color:#0369a1; cursor:pointer;">Setup MFA</button>
                  <button type="button" id="btnWaAuthSignOut" style="display:none; font-size:11px; font-weight:700; padding:4px 9px; border-radius:6px; border:1px solid #94a3b8; background:#fff; color:#334155; cursor:pointer;">Sign Out Admin</button>
                </div>
              </div>
              <div id="waAuthFormDrawer" style="display:none; margin-top:9px; padding-top:9px; border-top:1px dashed #a5b4fc;"></div>
            </div>

            <!-- Local Server Offline / Stale Telemetry Notice -->
            <div id="waServerOfflineNotice" style="display:none; padding:9px 12px; border-radius:9px; background:#fef2f2; border:1.5px solid #fca5a5; color:#991b1b; font-size:11.5px; font-weight:700; margin-bottom:10px; line-height:1.45;"></div>

            <!-- View-Only / Active Lock Notice -->
            <div id="waViewOnlyLockNotice" style="display:none; padding:10px 12px; border-radius:9px; background:#f1f5f9; border:1.5px solid #94a3b8; color:#334155; font-size:12px; font-weight:700; margin-bottom:10px; line-height:1.45;"></div>

            <!-- Status Banner -->
            <div id="waLinkedBanner" style="display:none; padding:12px 14px; border-radius:10px; background:linear-gradient(135deg,#dcfce7 0%,#bbf7d0 100%); border:2px solid #16a34a; color:#14532d; font-size:12.5px; font-weight:700; margin-bottom:10px; align-items:flex-start; gap:10px; box-shadow:0 4px 14px rgba(22,163,74,0.18);">
              <span id="waLinkedBannerIcon" style="font-size:22px; line-height:1.1;">✅</span>
              <div style="flex:1; min-width:0;">
                <div id="waLinkedBannerTitle" style="font-size:13.5px; font-weight:800; color:#14532d;">WhatsApp Connected Successfully!</div>
                <div id="waLinkedBannerText" style="font-size:12px; font-weight:600; color:#166534; margin-top:2px; line-height:1.45;">WhatsApp Linked &amp; Auto-Sync Active!</div>
              </div>
            </div>

            <!-- 10-Field Active Connection Telemetry Grid (Responsive) -->
            <div id="waTelemetryGrid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:7px; margin-bottom:10px;"></div>

            <div id="waProgressCard" style="display:none; padding:12px 14px; border-radius:10px; background:#eff6ff; border:1.5px solid #60a5fa; color:#1e3a8a; margin-bottom:10px;">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:7px;">
                <span id="waProgressTitle" style="font-size:13px; font-weight:800;">⚡ Preparing WhatsApp QR Code...</span>
                <span id="waProgressPct" style="font-size:12px; font-weight:800; color:#0284c7;"></span>
              </div>
              <div style="width:100%; height:8px; border-radius:999px; background:#dbeafe; overflow:hidden; position:relative;">
                <div id="waProgressFill" style="height:100%; width:38%; border-radius:999px; background:linear-gradient(90deg,#0284c7,#22c55e); transition:width 0.35s ease;"></div>
              </div>
              <div id="waProgressSteps" style="display:flex; gap:12px; flex-wrap:wrap; margin-top:8px; font-size:11.5px; font-weight:600; color:#334155;"></div>
            </div>
            <div id="waLiveStatusText" style="font-size:12px; color:#475569; margin-bottom:8px; display:none;"></div>
            <div id="waQrBox" style="display:none; text-align:center; padding:12px; background:#ffffff; border:1.5px solid #f59e0b; border-radius:10px; margin-bottom:10px;">
              <div style="font-size:12.5px; font-weight:800; color:#0f172a; margin-bottom:3px;">🔒 Authorized Admin QR Panel (Scan with WhatsApp Linked Devices)</div>
              <div id="waQrExpiryText" style="font-size:11px; font-weight:700; color:#b45309; margin-bottom:8px;">QR never stored in localStorage, Sheets, or public URLs.</div>
              <img id="waQrImg" src="" alt="WhatsApp QR" style="width:210px; height:210px; border:4px solid #ffffff; box-shadow:0 2px 10px rgba(0,0,0,0.12);">
            </div>

            <!-- Group Configuration Controls (Locked for Other Admins!) -->
            <div id="waGroupConfigRow" style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; padding:8px 10px; border-radius:9px; background:#ffffff; border:1px solid #e2e8f0;">
              <label style="font-size:12px; font-weight:700; color:#334155;">Target Group:</label>
              <span id="waGroupLockPill" style="display:none; font-size:10.5px; font-weight:800; padding:2px 7px; border-radius:999px; background:#e2e8f0; color:#475569;">🔒 Locked</span>
              <select id="selWaGroup" style="flex:1; min-width:190px; padding:7px 10px; border:1.5px solid #cbd5e1; border-radius:8px; font-size:12.5px; background:#ffffff; color:#0f172a;">
                <option value="">(All Groups with FG Code messages)</option>
              </select>
              <button type="button" id="btnRefreshWaGroups" title="Refresh WhatsApp Groups List"
                style="padding:7px 10px; background:#e2e8f0; color:#0f172a; border:1px solid #cbd5e1; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer;">
                🔄
              </button>
              <input type="text" id="inpWaGroupName" placeholder="Or type Group Name keyword"
                style="flex:1; min-width:160px; padding:7px 10px; border:1.5px solid #cbd5e1; border-radius:8px; font-size:12.5px; background:#ffffff; color:#0f172a;">
              <button type="button" id="btnSaveWaGroup"
                style="padding:7px 14px; background:#0284c7; color:#ffffff; border:none; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer;">
                Save Group
              </button>
            </div>
            <div id="waGroupSaveStatus" style="margin-top:6px; font-size:11.5px; display:none;"></div>

            <!-- Governance Drawers: History, Security Audit Log, Registered Devices -->
            <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; padding-top:8px; border-top:1px solid #e2e8f0;">
              <button type="button" id="btnWaTabHistory" style="font-size:11px; font-weight:700; padding:4px 10px; border-radius:6px; border:1px solid #cbd5e1; background:#fff; color:#334155; cursor:pointer;">📜 Connection History</button>
              <button type="button" id="btnWaTabAudit" style="font-size:11px; font-weight:700; padding:4px 10px; border-radius:6px; border:1px solid #cbd5e1; background:#fff; color:#334155; cursor:pointer;">🛡️ Security Audit Log</button>
              <button type="button" id="btnWaTabDevices" style="font-size:11px; font-weight:700; padding:4px 10px; border-radius:6px; border:1px solid #cbd5e1; background:#fff; color:#334155; cursor:pointer;">💻 Registered PCs</button>
            </div>
            <div id="waSecurityDrawerContent" style="display:none; margin-top:8px; background:#ffffff; border:1px solid #cbd5e1; border-radius:8px; padding:10px; max-height:200px; overflow-y:auto; font-size:11px; color:#334155;"></div>

            <div id="waRecentLogs" style="margin-top:10px; font-size:11.5px; color:#475569; max-height:135px; overflow-y:auto;"></div>
          </div>

          <!-- Section 3: Easy Ownership Transfer (App + Google Sheet) -->
          <div style="border:1.5px solid #fde68a; border-radius:12px; padding:14px 16px; background:#fffbeb;">
            <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
              <strong style="font-size:13.5px; color:#92400e;">3. Easy Ownership Transfer (App Owner + Google Sheet Owner)</strong>
              <span id="sheetOwnerDisplay" style="font-size:11.5px; font-weight:700; color:#b45309;"></span>
            </div>
            <div style="font-size:11.5px; color:#78350f; margin-bottom:10px; line-height:1.45;">
              ভবিষ্যতে নতুন কাউকে দায়িত্ব দিলে এখানে নাম ও Gmail দিন — এক ক্লিকে সে <strong>App-এর Owner</strong> ও <strong>Google Sheet-এর Editor/Owner</strong> অ্যাক্সেস পেয়ে যাবে।
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <input type="text" id="inpNewOwnerName" placeholder="New Owner Name" style="width:170px; padding:7px 10px; border:1.5px solid #fcd34d; border-radius:8px; font-size:12.5px; background:#ffffff; color:#0f172a;">
              <input type="email" id="inpNewOwnerEmail" placeholder="New Owner Gmail (e.g. colleague@gmail.com)" style="flex:1; min-width:220px; padding:7px 10px; border:1.5px solid #fcd34d; border-radius:8px; font-size:12.5px; background:#ffffff; color:#0f172a;">
              <button type="button" id="btnGrantFullOwnership"
                style="padding:7px 14px; background:#d97706; color:#ffffff; border:none; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer;">
                👑 Grant Owner &amp; Sheet Access
              </button>
              <a href="https://docs.google.com/spreadsheets/d/${DEFAULT_SHEET_ID}/edit?usp=sharing" target="_blank"
                style="padding:7px 12px; background:#ffffff; color:#92400e; border:1.5px solid #f59e0b; border-radius:8px; font-size:12px; font-weight:700; text-decoration:none;">
                ↗ Transfer Primary Owner in Drive
              </a>
            </div>
            <div id="ownershipTransferStatus" style="margin-top:8px; font-size:12px;"></div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById('btnCloseWaGsheetModal').onclick = closeModal;
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

    document.getElementById('btnCopyAppsScriptCode').onclick = async () => {
      try {
        await navigator.clipboard.writeText(APPS_SCRIPT_CODE);
        const st = document.getElementById('gsheetTestStatus');
        st.innerHTML = '<span style="color:#15803d;font-weight:700;">✓ Apps Script Code copied! Paste it in Google Sheet → Extensions → Apps Script.</span>';
      } catch (e) {
        prompt('Copy this Apps Script Code:', APPS_SCRIPT_CODE);
      }
    };

    document.getElementById('btnSaveTestGsheet').onclick = saveAndTestWebhook;
    document.getElementById('btnStartWaService').onclick = () => {
      const sec = _lastSecuritySnapshot || {};
      if (sec.globalLockActive && !sec.isLockOwner) {
        showWaNotificationToast('Global Lock Active', sec.lockMessage || 'Another Admin owns the active WhatsApp session.', 'warn');
        return;
      }
      if (!sec.authenticated) {
        openWaAuthForm('login');
        showWaNotificationToast('Authentication Required', 'Please sign in with your Admin account (and MFA) to connect WhatsApp.', 'info');
        return;
      }
      controlWa('request_connection');
    };
    document.getElementById('btnLogoutWaService').onclick = () => {
      const sec = _lastSecuritySnapshot || {};
      if (!sec.authenticated) {
        openWaAuthForm('login', true);
        showWaNotificationToast('Sign In Required', 'Enter your Admin password to disconnect this WhatsApp session.', 'info', 7000);
        return;
      }
      if (sec.globalLockActive && !sec.isLockOwner) {
        showWaNotificationToast('View-Only Access', sec.lockMessage || 'Only the active connection owner can disconnect.', 'warn');
        return;
      }
      if (_lastWaStatus === 'connected') {
        if (!confirm(`Disconnect from "${_lastWaUser}" WhatsApp? This will stop the listener, revoke the session, verify termination, and release the global lock.`)) return;
        controlWa('logout');
      } else if (_lastWaStatus === 'qr_ready') {
        controlWa('refresh_qr');
      } else {
        controlWa('logout');
      }
    };
    document.getElementById('btnVerifyTerminationWa').onclick = () => {
      if (!confirm('Verify that the previous listener process is offline and safely release the global lock?')) return;
      controlWa('verify_termination');
    };
    document.getElementById('btnEmergencyDisconnectWa').onclick = () => {
      const reason = prompt('OWNER EMERGENCY DISCONNECT\n\nEnter audit reason for revoking the active WhatsApp session and releasing the global lock:', 'Security incident / administrative override');
      if (reason === null) return;
      if (!confirm('FINAL CONFIRMATION: Immediately revoke session, stop Listener, record critical audit event, and release global lock?')) return;
      controlWa('emergency_disconnect', { reason });
    };
    document.getElementById('btnWaAuthOpenLogin').onclick = () => openWaAuthForm('login');
    document.getElementById('btnWaAuthOpenEnroll').onclick = () => openWaAuthForm('enroll');
    document.getElementById('btnWaAuthMfaSetup').onclick = startWaMfaSetup;
    document.getElementById('btnWaAuthSignOut').onclick = signOutWaAdminSession;
    document.getElementById('btnWaTabHistory').onclick = () => loadWaSecurityDrawer('history');
    document.getElementById('btnWaTabAudit').onclick = () => loadWaSecurityDrawer('audit');
    document.getElementById('btnWaTabDevices').onclick = () => loadWaSecurityDrawer('devices');
    document.getElementById('selWaGroup').addEventListener('change', (e) => {
      const selEl = e.target;
      const inpEl = document.getElementById('inpWaGroupName');
      if (!inpEl) return;
      if (selEl.value) {
        const opt = selEl.options[selEl.selectedIndex];
        if (opt && opt.textContent) inpEl.value = opt.textContent.trim();
      }
    });
    document.getElementById('inpWaGroupName').addEventListener('input', (e) => {
      const selEl = document.getElementById('selWaGroup');
      if (!selEl || !selEl.value) return;
      const opt = selEl.options[selEl.selectedIndex];
      const typed = (e.target.value || '').trim().toLowerCase();
      if (!opt || (opt.textContent || '').trim().toLowerCase() !== typed) {
        selEl.value = '';
      }
    });
    document.getElementById('btnRefreshWaGroups').onclick = refreshWaGroupsNow;
    document.getElementById('btnSaveWaGroup').onclick = saveWaGroup;
    document.getElementById('btnGrantFullOwnership').onclick = grantFullOwnership;
  }

  async function saveAndTestWebhook() {
    const inp = document.getElementById('inpGsheetWebhookUrl');
    const st = document.getElementById('gsheetTestStatus');
    const autoRep = document.getElementById('chkAutoReportSync').checked;
    const autoMail = document.getElementById('chkAutoMailSync').checked;
    const url = (inp.value || '').trim();

    setCachedWebhookUrl(url);
    try { localStorage.setItem(LS_AUTO_REPORT_KEY, String(autoRep)); } catch (e) {}
    try { localStorage.setItem(LS_AUTO_MAIL_KEY, String(autoMail)); } catch (e) {}

    st.innerHTML = '<span style="color:#0284c7;">⏳ Saving config &amp; testing Google Sheet connection...</span>';
    try {
      await apiCall('/api/gsheet-config', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          webhookUrl: url,
          autoSyncOnGenerateReport: autoRep,
          autoMarkMailOnOutlook: autoMail
        })
      });
    } catch (e) {}

    if (!url) {
      st.innerHTML = '<span style="color:#b45309;">⚠️ Settings saved, but please paste your Apps Script Web App URL to connect Google Sheet.</span>';
      return;
    }

    try {
      const res = await postToSheetWebhook({ action: 'ping', gid: DEFAULT_GID });
      if (res && res.ok) {
        st.innerHTML = `<span style="color:#15803d;font-weight:700;">✓ Connected to "${res.sheetName}"! Last Sl #${res.lastSl} (Row ${res.lastRow}) • Owner: ${res.ownerEmail || 'Linked'}</span>`;
        const ownerDisp = document.getElementById('sheetOwnerDisplay');
        if (ownerDisp && res.ownerEmail) ownerDisp.textContent = `Current Sheet Owner: ${res.ownerEmail}`;
      } else {
        st.innerHTML = `<span style="color:#dc2626;font-weight:700;">❌ Connection failed: ${(res && res.error) || 'Check Web App permissions ("Anyone")'}</span>`;
      }
    } catch (e) {
      st.innerHTML = `<span style="color:#dc2626;font-weight:700;">❌ Error: ${e.message}</span>`;
    }
  }

  async function refreshWaGroupsNow() {
    const grpSt = document.getElementById('waGroupSaveStatus');
    const btn = document.getElementById('btnRefreshWaGroups');
    if (btn) btn.disabled = true;
    if (grpSt) {
      grpSt.style.display = 'block';
      grpSt.innerHTML = '<span style="color:#0284c7;">⏳ Fetching WhatsApp groups...</span>';
    }
    try {
      const r = await apiCall('/api/wa-control', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ action: 'refresh_groups' })
      });
      await refreshWaStatus();
      if (grpSt) {
        if (r && r.ok) {
          grpSt.innerHTML = `<span style="color:#15803d;font-weight:700;">✓ Loaded ${r.count || 0} WhatsApp groups.</span>`;
        } else {
          grpSt.innerHTML = `<span style="color:#b45309;">⚠️ ${(r && r.error) || 'Connect WhatsApp first to load groups.'}</span>`;
        }
      }
    } catch (e) {
      if (grpSt) grpSt.innerHTML = `<span style="color:#dc2626;">❌ Local server offline</span>`;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function syncGroupDropdownUI(status, groups, config) {
    const sel = document.getElementById('selWaGroup');
    if (!sel) return;

    if (status !== 'connected') {
      if (_lastGroupsSig !== '__EMPTY__') {
        _lastGroupsSig = '__EMPTY__';
        sel.innerHTML = '<option value="">(All Groups with FG Code messages)</option>';
      }
      return;
    }

    if (!Array.isArray(groups) || groups.length === 0) {
      if (_lastGroupsSig !== '__LOADING__') {
        _lastGroupsSig = '__LOADING__';
        sel.innerHTML = '<option value="">⏳ Loading WhatsApp groups...</option>';
      }
      const now = Date.now();
      if (now - _lastAutoGroupRefreshTs > 3500) {
        _lastAutoGroupRefreshTs = now;
        apiCall('/api/wa-control', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({ action: 'refresh_groups' })
        }).catch(() => {});
      }
      return;
    }

    const sig = groups.map(g => `${g.id}|${g.name}`).join('\n');
    if (sig === _lastGroupsSig) return;
    _lastGroupsSig = sig;

    const inp = document.getElementById('inpWaGroupName');
    const prevSelected = sel.value;
    const cfgId = (config && config.whatsappGroupId) || '';
    const cfgName = ((config && config.whatsappGroupName) || (inp && inp.value) || '').trim();

    const opts = ['<option value="">(All Groups with FG Code messages)</option>'];
    groups.forEach(g => {
      opts.push(`<option value="${String(g.id).replace(/"/g, '&quot;')}">${String(g.name).replace(/</g, '&lt;')}</option>`);
    });
    sel.innerHTML = opts.join('');

    let targetVal = prevSelected || cfgId;
    if (!targetVal && cfgName) {
      const lower = cfgName.toLowerCase();
      const exact = groups.find(g => (g.name || '').trim().toLowerCase() === lower);
      const partial = exact || groups.find(g => (g.name || '').toLowerCase().includes(lower));
      if (partial) targetVal = partial.id;
    }
    if (targetVal) sel.value = targetVal;
  }

  function adjustModalPollRate(status) {
    if (!_modalIsOpen) return;
    const isBusy = ['starting', 'logged_out', 'qr_ready', 'pairing', 'authenticating', 'loading', 'disconnected'].includes(status);
    const desired = isBusy ? 1200 : 3500;
    if (_qrPollIntervalMs === desired && _qrPollTimer) return;
    if (_qrPollTimer) clearInterval(_qrPollTimer);
    _qrPollIntervalMs = desired;
    _qrPollTimer = setInterval(refreshWaStatus, desired);
  }

  function adjustBgPollRate(status) {
    const inTransition = ['starting', 'logged_out', 'qr_ready', 'pairing', 'authenticating', 'loading'].includes(status) || !status;
    const desired = inTransition ? 2500 : 10000;
    if (_bgWatchIntervalMs === desired && _bgWatchTimer) return;
    if (_bgWatchTimer) clearInterval(_bgWatchTimer);
    _bgWatchIntervalMs = desired;
    _bgWatchTimer = setInterval(() => {
      if (_modalIsOpen) return;
      refreshWaStatus();
    }, desired);
  }

  function setProgressCard(visible, opts) {
    const card = document.getElementById('waProgressCard');
    if (!card) return;
    if (!visible) {
      card.style.display = 'none';
      return;
    }
    card.style.display = 'block';
    const titleEl = document.getElementById('waProgressTitle');
    const pctEl = document.getElementById('waProgressPct');
    const fillEl = document.getElementById('waProgressFill');
    const stepsEl = document.getElementById('waProgressSteps');
    const pct = typeof opts.percent === 'number' ? Math.max(0, Math.min(100, opts.percent)) : null;

    if (titleEl) titleEl.textContent = opts.title || 'Connecting...';
    if (pctEl) pctEl.textContent = pct !== null && pct > 0 ? `${pct}%` : '';
    if (fillEl) {
      if (opts.indeterminate) {
        fillEl.style.width = '40%';
        fillEl.style.animation = 'waIndeterminateBar 1.25s linear infinite';
      } else {
        fillEl.style.animation = '';
        fillEl.style.width = `${Math.max(12, pct || 12)}%`;
      }
    }
    if (stepsEl) {
      if (Array.isArray(opts.steps) && opts.steps.length > 0) {
        stepsEl.innerHTML = opts.steps.map(s => `<span>${s}</span>`).join('');
        stepsEl.style.display = 'flex';
      } else {
        stepsEl.innerHTML = '';
        stepsEl.style.display = 'none';
      }
    }
  }

  function fireWaConnectedNotifications(who, phone, st, cfg) {
    const grpName = cfg && (cfg.whatsappGroupName || '').trim();
    const grpCount = Array.isArray(st.groups) ? st.groups.length : 0;
    const phonePart = phone ? ` (+${phone})` : '';
    const grpInfo = grpName
      ? `Locked to ${who}${phonePart} • Group "${grpName}" → Google Sheet LIVE!`
      : `Locked to ${who}${phonePart}${grpCount ? ` • ${grpCount} groups loaded` : ''} • Listening for FG Code messages.`;

    showWaNotificationToast(`🎉 WhatsApp Connected (${who})!`, grpInfo, 'success', 15000);
    playWaConnectChime();
    if (typeof window.Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(`WhatsApp Connected (${who})`, {
          body: grpInfo,
          tag: 'walton-wa-connected'
        });
      } catch (e) {}
    }
  }

  function escHtml(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatDurationMs(ms) {
    if (!ms || ms < 0) return '—';
    const totalSec = Math.floor(ms / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return (d > 0 ? `${d}d ` : '') + `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  function formatRelativeIso(iso) {
    if (!iso) return '—';
    const ms = Date.parse(iso);
    if (isNaN(ms)) return String(iso);
    const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (sec < 5) return 'Just now';
    if (sec < 60) return `${sec}s ago`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}s ago`;
    return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m ago`;
  }

  function startWaDurationTicker() {
    if (_waDurationTimer) return;
    _waDurationTimer = setInterval(() => {
      if (!_modalIsOpen) return;
      const durEl = document.getElementById('waTelDuration');
      if (durEl && _waConnectedAtMs > 0) {
        durEl.textContent = formatDurationMs(Date.now() - _waConnectedAtMs);
      }
      const qrExpEl = document.getElementById('waQrExpiryText');
      if (qrExpEl && _waQrExpiresAtMs > 0) {
        const rem = Math.max(0, _waQrExpiresAtMs - Date.now());
        qrExpEl.textContent = rem > 0
          ? `⏱ QR expires in ${formatDurationMs(rem).slice(-5)} • Never stored in localStorage, Sheets, or public URLs.`
          : '⚠️ QR request expired. Click Refresh QR to issue a new authorized request.';
      }
    }, 1000);
  }

  function renderWaTelemetryGrid(sec, st, running) {
    const grid = document.getElementById('waTelemetryGrid');
    if (!grid) return;
    const conn = (sec && sec.connection) || {};
    const cStatus = conn.status || st.canonicalStatus || (running ? 'CONNECTION_REQUESTED' : 'DISCONNECTED');
    const isGreen = cStatus === 'CONNECTED';
    const isYellow = ['CONNECTION_REQUESTED', 'QR_PENDING', 'CONNECTING', 'RECOVERY_PENDING'].includes(cStatus);
    const isRed = ['CONNECTION_LOST', 'REVOKED'].includes(cStatus);
    const pillBg = isGreen ? '#dcfce7' : isYellow ? '#fef3c7' : isRed ? '#fee2e2' : '#e2e8f0';
    const pillCol = isGreen ? '#166534' : isYellow ? '#92400e' : isRed ? '#991b1b' : '#475569';

    _waConnectedAtMs = (conn.connectedAt && isGreen) ? (Date.parse(conn.connectedAt) || 0) : 0;
    _waQrExpiresAtMs = (conn.qrExpiresAt && ['CONNECTION_REQUESTED', 'QR_PENDING'].includes(cStatus)) ? (Date.parse(conn.qrExpiresAt) || 0) : 0;

    const connDtText = conn.connectedAt ? (() => {
      try { return new Date(conn.connectedAt).toLocaleString(); } catch (e) { return conn.connectedAt; }
    })() : '—';

    const lStatus = conn.listenerStatus || st.listenerStatus || (running ? 'online' : 'offline');
    const lLabel = lStatus === 'online' ? '🟢 Online' : lStatus === 'running_legacy' ? '🟢 Running (Legacy)' : lStatus === 'degraded' ? '🟡 Degraded' : lStatus === 'stale' ? '🔴 Stale' : '⚪ Offline';
    const pidTag = conn.listenerPid ? ` (PID ${conn.listenerPid})` : '';

    const cells = [
      { label: 'Connection Status', val: `<span style="background:${pillBg};color:${pillCol};padding:2px 7px;border-radius:999px;font-weight:800;font-size:10.5px;">${escHtml(cStatus)}</span>` },
      { label: 'Connected Admin', val: escHtml(conn.ownerAdminName || '—') },
      { label: 'Admin Email', val: escHtml(conn.ownerAdminEmail || '—') },
      { label: 'Masked WhatsApp #', val: escHtml(conn.maskedWhatsappNumber || st.maskedWhatsappNumber || '—') },
      { label: 'Connection Time', val: escHtml(connDtText) },
      { label: 'Connection Duration', val: `<span id="waTelDuration">${_waConnectedAtMs ? formatDurationMs(Date.now() - _waConnectedAtMs) : '—'}</span>` },
      { label: 'Registered PC / Device', val: escHtml(conn.deviceId || st.deviceId || '—') },
      { label: 'Listener Status', val: escHtml(`${lLabel}${pidTag}`) },
      { label: 'Last Heartbeat', val: escHtml(formatRelativeIso(conn.lastHeartbeatAt || st.lastHeartbeatAt)) },
      { label: 'Last Activity', val: escHtml(formatRelativeIso(conn.lastActivityAt || st.lastActivityAt)) }
    ];

    grid.innerHTML = cells.map(c => `
      <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:8px; padding:7px 9px; min-width:0;">
        <div style="font-size:10px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.03em;">${c.label}</div>
        <div style="font-size:11.5px; font-weight:700; color:#0f172a; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${c.val}</div>
      </div>
    `).join('');
  }

  function updateWaAuthBar(sec) {
    const txt = document.getElementById('waAuthStatusText');
    const btnIn = document.getElementById('btnWaAuthOpenLogin');
    const btnEnr = document.getElementById('btnWaAuthOpenEnroll');
    const btnMfa = document.getElementById('btnWaAuthMfaSetup');
    const btnOut = document.getElementById('btnWaAuthSignOut');
    if (!txt || !sec) return;
    if (sec.authenticated) {
      const roleTag = sec.isPrimaryOwner ? 'PRIMARY OWNER' : (sec.currentAdminRole || 'ADMIN').toUpperCase();
      txt.innerHTML = `✅ Signed in: <strong>${escHtml(sec.currentAdminName || sec.currentAdminEmail)}</strong> (${escHtml(sec.currentAdminEmail)}) • <span style="background:#4f46e5;color:#fff;padding:1px 6px;border-radius:999px;font-size:10px;">${escHtml(roleTag)}</span>`;
      if (btnIn) btnIn.style.display = 'none';
      if (btnEnr) btnEnr.style.display = sec.isPrimaryOwner ? 'inline-flex' : 'none';
      if (btnMfa) btnMfa.style.display = 'inline-flex';
      if (btnOut) btnOut.style.display = 'inline-flex';
    } else {
      const modeHint = sec.authEnforced
        ? 'View-Only until signed in. Use your individual Admin password (+ MFA) to manage your session.'
        : 'Initial Setup: Click "Enroll / MFA" on host PC (localhost) to create the first Admin password.';
      txt.innerHTML = `🔒 <span>${escHtml(modeHint)}</span>`;
      if (btnIn) btnIn.style.display = 'inline-flex';
      if (btnEnr) btnEnr.style.display = 'inline-flex';
      if (btnMfa) btnMfa.style.display = 'none';
      if (btnOut) btnOut.style.display = 'none';
    }
  }

  function openWaAuthForm(mode, forceOpen) {
    const drawer = document.getElementById('waAuthFormDrawer');
    if (!drawer) return;
    const isSame = drawer.style.display === 'block' && drawer.dataset.mode === mode;
    if (isSame && !forceOpen) { drawer.style.display = 'none'; return; }
    drawer.style.display = 'block';
    drawer.dataset.mode = mode;

    if (mode === 'login') {
      const ownerConn = (_lastSecuritySnapshot && _lastSecuritySnapshot.connection) || {};
      let suggestedEmail = ownerConn.ownerAdminEmail || '';
      if (!suggestedEmail) {
        try {
          if (window.RBAC && typeof window.RBAC.getCurrentUser === 'function') {
            const u = window.RBAC.getCurrentUser();
            if (u && u.email) suggestedEmail = String(u.email).trim();
          }
          if (!suggestedEmail) suggestedEmail = localStorage.getItem('walton_user_email') || '';
        } catch (e) {}
      }
      drawer.innerHTML = `
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <input id="waLoginEmail" type="email" value="${escHtml(suggestedEmail)}" placeholder="Admin email" style="flex:1;min-width:170px;padding:6px 8px;border:1px solid #a5b4fc;border-radius:6px;font-size:12px;">
          <input id="waLoginPassword" type="password" placeholder="Password" style="flex:1;min-width:130px;padding:6px 8px;border:1px solid #a5b4fc;border-radius:6px;font-size:12px;">
          <input id="waLoginTotp" type="text" maxlength="6" placeholder="MFA (6-digit if enabled)" style="width:140px;padding:6px 8px;border:1px solid #a5b4fc;border-radius:6px;font-size:12px;">
          <button type="button" id="btnSubmitWaLogin" style="padding:6px 12px;background:#4f46e5;color:#fff;border:none;border-radius:6px;font-size:12px;font-weight:700;cursor:pointer;">Sign In</button>
        </div>
        <div style="font-size:10.5px;color:#475569;margin-top:4px;">Sign in as the active connection owner to disconnect, or as <strong>pearwalton@gmail.com</strong> for Owner Emergency Disconnect.</div>
        <div id="waAuthFormMsg" style="margin-top:6px;font-size:11.5px;"></div>
      `;
      const doLogin = async () => {
        const btn = document.getElementById('btnSubmitWaLogin');
        const email = document.getElementById('waLoginEmail').value.trim();
        const password = document.getElementById('waLoginPassword').value;
        const totpCode = document.getElementById('waLoginTotp').value.trim();
        const msg = document.getElementById('waAuthFormMsg');
        btn.disabled = true;
        msg.innerHTML = '<span style="color:#0284c7;">Verifying credentials...</span>';
        try {
          const r = await apiCall('/api/wa-auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password, totpCode })
          });
          if (r && r.ok && r.token) {
            setWaAuthToken(r.token);
            msg.innerHTML = '<span style="color:#15803d;font-weight:700;">✓ Signed in successfully.</span>';
            drawer.style.display = 'none';
            refreshWaStatus();
          } else {
            msg.innerHTML = `<span style="color:${r && r.mfaRequired ? '#b45309' : '#dc2626'};font-weight:700;">${escHtml((r && r.error) || 'Login failed')}</span>`;
          }
        } catch (e) {
          msg.innerHTML = `<span style="color:#dc2626;">Error: ${escHtml(e.message)}</span>`;
        } finally {
          btn.disabled = false;
        }
      };
      document.getElementById('btnSubmitWaLogin').onclick = doLogin;
      ['waLoginEmail', 'waLoginPassword', 'waLoginTotp'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); doLogin(); } });
      });
      setTimeout(() => {
        const pw = document.getElementById(suggestedEmail ? 'waLoginPassword' : 'waLoginEmail');
        if (pw) pw.focus();
      }, 40);
    } else {
      const ownerConn = (_lastSecuritySnapshot && _lastSecuritySnapshot.connection) || {};
      const defaultEmail = ownerConn.ownerAdminEmail || 'pearul54636@gmail.com';
      drawer.innerHTML = `
        <div style="font-size:11px;color:#3730a3;margin-bottom:6px;font-weight:600;">Password Policy: min 10 chars, uppercase, lowercase, number, and special character.</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <datalist id="waRbacEmailSuggestions">
            <option value="pearul54636@gmail.com"></option>
            <option value="pearwalton@gmail.com"></option>
            <option value="kamrulkuet50@gmail.com"></option>
            <option value="nazrulwalton769@gmail.com"></option>
          </datalist>
          <input id="waEnrollEmail" list="waRbacEmailSuggestions" type="email" value="${escHtml(defaultEmail)}" placeholder="RBAC Admin email (e.g. pearul54636@gmail.com)" style="flex:1;min-width:190px;padding:6px 8px;border:1px solid #a5b4fc;border-radius:6px;font-size:12px;">
          <input id="waEnrollName" type="text" placeholder="Full Name" style="width:140px;padding:6px 8px;border:1px solid #a5b4fc;border-radius:6px;font-size:12px;">
          <input id="waEnrollPassword" type="password" placeholder="Strong Password" style="flex:1;min-width:140px;padding:6px 8px;border:1px solid #a5b4fc;border-radius:6px;font-size:12px;">
          <label style="font-size:11px;display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" id="chkWaEnrollMfa" checked> Enable MFA</label>
          <button type="button" id="btnSubmitWaEnroll" style="padding:6px 12px;background:#4338ca;color:#fff;border:none;border-radius:6px;font-size:12px;font-weight:700;cursor:pointer;">Create</button>
        </div>
        <div id="waAuthFormMsg" style="margin-top:6px;font-size:11.5px;"></div>
      `;
      document.getElementById('btnSubmitWaEnroll').onclick = async (ev) => {
        const btn = ev.currentTarget;
        const email = document.getElementById('waEnrollEmail').value.trim();
        const fullName = document.getElementById('waEnrollName').value.trim();
        const password = document.getElementById('waEnrollPassword').value;
        const enableMfa = document.getElementById('chkWaEnrollMfa').checked;
        const msg = document.getElementById('waAuthFormMsg');
        btn.disabled = true;
        msg.innerHTML = '<span style="color:#0284c7;">Enrolling admin securely...</span>';
        try {
          const r = await apiCall('/api/wa-auth/bootstrap', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, fullName, password, enableMfa })
          });
          if (r && r.ok) {
            if (r.token) {
              setWaAuthToken(r.token);
              msg.innerHTML = '<span style="color:#15803d;font-weight:700;">✓ Admin enrolled & signed in!</span>';
              drawer.style.display = 'none';
              refreshWaStatus();
            } else if (r.mfaPending && r.totpSecret) {
              btn.style.display = 'none';
              msg.innerHTML = `
                <div style="background:#fff;border:1px solid #818cf8;border-radius:7px;padding:8px;margin-top:4px;">
                  <div><strong>Authenticator Secret (TOTP):</strong> <code style="user-select:all;background:#f1f5f9;padding:2px 5px;border-radius:4px;">${escHtml(r.totpSecret)}</code></div>
                  <div style="font-size:10.5px;color:#475569;margin-top:3px;">Add this key to Google/Microsoft Authenticator, then enter the 6-digit code below (or click Sign In directly to log in before activating MFA).</div>
                  <div style="margin-top:5px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    <input id="waConfirmMfaCode" type="text" maxlength="6" placeholder="Enter 6-digit code" style="width:140px;padding:5px 8px;border:1px solid #818cf8;border-radius:6px;font-size:12px;">
                    <button type="button" id="btnConfirmWaMfa" style="padding:5px 10px;background:#16a34a;color:#fff;border:none;border-radius:6px;font-size:11.5px;font-weight:700;cursor:pointer;">Verify & Activate MFA</button>
                  </div>
                </div>`;
              document.getElementById('btnConfirmWaMfa').onclick = async () => {
                const code = document.getElementById('waConfirmMfaCode').value.trim();
                const vr = await apiCall('/api/wa-auth/mfa/verify', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ email, totpCode: code })
                });
                if (vr && vr.ok && vr.token) {
                  setWaAuthToken(vr.token);
                  drawer.style.display = 'none';
                  showWaNotificationToast('MFA Activated', 'Your account is now protected with TOTP Multi-Factor Authentication.', 'success');
                  refreshWaStatus();
                } else {
                  alert((vr && vr.error) || 'Invalid 6-digit MFA code.');
                }
              };
            }
          } else {
            msg.innerHTML = `<span style="color:#dc2626;font-weight:700;">${escHtml((r && r.error) || 'Enrollment failed')}</span>`;
          }
        } catch (e) {
          msg.innerHTML = `<span style="color:#dc2626;">Error: ${escHtml(e.message)}</span>`;
        } finally {
          if (btn.style.display !== 'none') btn.disabled = false;
        }
      };
    }
  }

  async function startWaMfaSetup() {
    const drawer = document.getElementById('waAuthFormDrawer');
    if (!drawer) return;
    drawer.style.display = 'block';
    drawer.dataset.mode = 'mfa';
    const r = await apiCall('/api/wa-auth/mfa/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!r || !r.ok) { alert((r && r.error) || 'Could not start MFA setup.'); return; }
    drawer.innerHTML = `
      <div style="font-size:11.5px;">
        <strong>Add to Google/Microsoft Authenticator:</strong> <code style="user-select:all;background:#f1f5f9;padding:2px 6px;border-radius:4px;">${escHtml(r.totpSecret)}</code>
        <div style="margin-top:6px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <input id="waSetupMfaCode" type="text" maxlength="6" placeholder="6-digit code" style="width:130px;padding:5px 8px;border:1px solid #818cf8;border-radius:6px;font-size:12px;">
          <button type="button" id="btnVerifySetupMfa" style="padding:5px 10px;background:#16a34a;color:#fff;border:none;border-radius:6px;font-size:11.5px;font-weight:700;cursor:pointer;">Activate MFA</button>
        </div>
      </div>`;
    document.getElementById('btnVerifySetupMfa').onclick = async () => {
      const code = document.getElementById('waSetupMfaCode').value.trim();
      const vr = await apiCall('/api/wa-auth/mfa/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ totpCode: code }) });
      if (vr && vr.ok) {
        if (vr.token) setWaAuthToken(vr.token);
        drawer.style.display = 'none';
        showWaNotificationToast('MFA Enabled', 'Authenticator MFA is now active on your account.', 'success');
        refreshWaStatus();
      } else {
        alert((vr && vr.error) || 'Invalid MFA code.');
      }
    };
  }

  async function signOutWaAdminSession() {
    try { await apiCall('/api/wa-auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch (e) {}
    setWaAuthToken('');
    showWaNotificationToast('Admin Signed Out', 'Background WhatsApp connection and global lock remain active and untouched.', 'info', 7000);
    refreshWaStatus();
  }

  async function loadWaSecurityDrawer(tab) {
    const box = document.getElementById('waSecurityDrawerContent');
    if (!box) return;
    if (_activeSecTab === tab && box.style.display === 'block') {
      box.style.display = 'none';
      _activeSecTab = '';
      return;
    }
    _activeSecTab = tab;
    box.style.display = 'block';
    box.innerHTML = '<div style="color:#0284c7;">⏳ Loading...</div>';
    try {
      if (tab === 'history') {
        const r = await apiCall('/api/wa-security/history');
        if (!r || !r.ok) { box.innerHTML = `<div style="color:#b45309;font-weight:700;">🔒 ${escHtml((r && r.error) || 'Sign in as an Admin to view connection history.')}</div>`; return; }
        const list = r.history || [];
        box.innerHTML = list.length === 0 ? '<div style="color:#94a3b8;">No connection history events yet.</div>' : list.map(h => `
          <div style="padding:4px 6px;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span><strong>${escHtml(h.event)}</strong> v${escHtml(h.sessionVersion)} • ${escHtml(h.ownerAdminName || h.ownerAdminEmail)} (${escHtml(h.maskedWhatsappNumber || '—')})</span>
            <span style="color:#64748b;">${escHtml(h.at ? new Date(h.at).toLocaleString() : '')}</span>
          </div>`).join('');
      } else if (tab === 'audit') {
        const r = await apiCall('/api/wa-security/audit-logs?limit=60');
        if (!r || !r.ok) { box.innerHTML = `<div style="color:#b45309;font-weight:700;">🔒 ${escHtml((r && r.error) || 'Sign in as an Admin to view security audit logs.')}</div>`; return; }
        const logs = r.logs || [];
        const hdr = `<div style="font-weight:800;margin-bottom:5px;color:#0f172a;">Audit Tier: ${escHtml((r.accessTier || 'limited').toUpperCase())} (${logs.length} events, append-only)</div>`;
        box.innerHTML = hdr + (logs.length === 0 ? '<div style="color:#94a3b8;">No audit records yet.</div>' : logs.map(l => {
          const sevCol = l.severity === 'critical' ? '#b91c1c' : l.severity === 'warning' ? '#b45309' : '#15803d';
          return `<div style="padding:3px 5px;border-bottom:1px solid #f1f5f9;">
            <span style="color:${sevCol};font-weight:800;">[${escHtml(l.eventType)}]</span>
            <strong>${escHtml(l.outcome)}</strong> by ${escHtml(l.actorEmail || 'system')}
            <span style="color:#64748b;">• ${escHtml(l.occurredAt ? new Date(l.occurredAt).toLocaleString() : '')}</span>
          </div>`;
        }).join(''));
      } else if (tab === 'devices') {
        const r = await apiCall('/api/wa-security/devices');
        if (!r || !r.ok) { box.innerHTML = `<div style="color:#b45309;font-weight:700;">🔒 ${escHtml((r && r.error) || 'Sign in as an Admin to view registered PCs.')}</div>`; return; }
        const canManage = _lastSecuritySnapshot && _lastSecuritySnapshot.permissions && _lastSecuritySnapshot.permissions.manageDevices;
        box.innerHTML = (r.devices || []).map(d => `
          <div style="padding:5px 6px;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span><strong>${escHtml(d.deviceId)}</strong> (${escHtml(d.hostname)}) • v${escHtml(d.secretVersion)} • <em>${escHtml(d.status)}</em> • HB: ${escHtml(formatRelativeIso(d.lastHeartbeatAt))}</span>
            ${canManage ? `<span style="display:flex;gap:4px;">
              <button type="button" data-dev-act="rotate" data-dev-id="${escHtml(d.deviceId)}" style="font-size:10.5px;padding:2px 7px;border-radius:4px;border:1px solid #0284c7;background:#e0f2fe;color:#0369a1;cursor:pointer;">Rotate Token</button>
              <button type="button" data-dev-act="revoke" data-dev-id="${escHtml(d.deviceId)}" style="font-size:10.5px;padding:2px 7px;border-radius:4px;border:1px solid #dc2626;background:#fee2e2;color:#b91c1c;cursor:pointer;">Revoke</button>
            </span>` : ''}
          </div>`).join('');
        box.querySelectorAll('button[data-dev-act]').forEach(btn => {
          btn.onclick = async () => {
            const act = btn.dataset.devAct;
            const deviceId = btn.dataset.devId;
            if (!confirm(`${act.toUpperCase()} device ${deviceId}?`)) return;
            const res = await apiCall('/api/wa-security/devices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: act, deviceId }) });
            alert((res && (res.message || res.error)) || 'Done');
            _activeSecTab = '';
            loadWaSecurityDrawer('devices');
          };
        });
      }
    } catch (e) {
      box.innerHTML = `<div style="color:#dc2626;">Error: ${escHtml(e.message)}</div>`;
    }
  }

  async function refreshWaStatus() {
    const badge = document.getElementById('waStatusBadge');
    const btnStart = document.getElementById('btnStartWaService');
    const btnLogout = document.getElementById('btnLogoutWaService');
    const qrBox = document.getElementById('waQrBox');
    const qrImg = document.getElementById('waQrImg');
    const linkedBanner = document.getElementById('waLinkedBanner');
    const linkedTitle = document.getElementById('waLinkedBannerTitle');
    const linkedText = document.getElementById('waLinkedBannerText');
    const liveText = document.getElementById('waLiveStatusText');
    const logsBox = document.getElementById('waRecentLogs');

    if (_waStatusInFlight) return;
    _waStatusInFlight = true;
    try {
      const res = await apiCall('/api/wa-status');
      _waStatusFailCount = 0;
      const telGridEl = document.getElementById('waTelemetryGrid');
      if (telGridEl) telGridEl.style.opacity = '1';
      const offBannerEl = document.getElementById('waServerOfflineNotice');
      if (offBannerEl) offBannerEl.style.display = 'none';
      const st = res.state || {};
      const sec = res.security || {};
      _lastSecuritySnapshot = sec;
      const perms = sec.permissions || {};
      const status = st.status || (res.running ? 'starting' : 'stopped');
      const canon = (sec.connection && sec.connection.status) || st.canonicalStatus || (res.running ? 'CONNECTION_REQUESTED' : 'DISCONNECTED');
      const who = st.connectedUser || 'Connected';
      const phone = st.maskedWhatsappNumber || st.connectedPhone || '';
      const connectedAt = st.connectedAt || '';
      const linkedEmail = (st.linkedByEmail || '').trim().toLowerCase();
      const prevStatus = _lastWaStatus;
      _lastWaStatus = status;
      _lastWaUser = who;

      let justConnectedNow = false;
      if (status === 'connected') {
        const sessionKey = connectedAt || `${who}|${phone}|${st.updatedAt || ''}`;
        let storedLastNotified = '';
        try { storedLastNotified = localStorage.getItem(LS_LAST_NOTIFIED_CONN_KEY) || ''; } catch (e) {}

        const transitionedFromNonConnected = Boolean(prevStatus && prevStatus !== 'connected');
        const newConnectedAt = Boolean(connectedAt && connectedAt !== storedLastNotified);
        const shouldNotify = (transitionedFromNonConnected || newConnectedAt) && _notifiedConnectedKey !== sessionKey;

        if (shouldNotify) {
          justConnectedNow = true;
          _notifiedConnectedKey = sessionKey;
          try { localStorage.setItem(LS_LAST_NOTIFIED_CONN_KEY, connectedAt || sessionKey); } catch (e) {}
          fireWaConnectedNotifications(who, phone, st, res.config);
        }
      } else {
        if (prevStatus === 'connected' && (status === 'logged_out' || status === 'qr_ready')) {
          showWaNotificationToast('WhatsApp Disconnected', 'Session terminated and lock released.', 'info', 9000);
        }
        if (['qr_ready', 'pairing', 'stopped', 'disconnected', 'logged_out'].includes(status)) {
          _notifiedConnectedKey = '';
        }
      }

      updateHeaderWaButton(status, st, Number(res.binCount || 0), justConnectedNow);
      adjustModalPollRate(status);
      adjustBgPollRate(status);

      if (!badge) return;

      // Update security auth bar, 10-field telemetry grid, Global Lock badge, View-Only notice & Emergency controls
      updateWaAuthBar(sec);
      renderWaTelemetryGrid(sec, st, res.running);

      const lockBadge = document.getElementById('waGlobalLockBadge');
      const viewOnlyNotice = document.getElementById('waViewOnlyLockNotice');
      const btnVerify = document.getElementById('btnVerifyTerminationWa');
      const btnEmerg = document.getElementById('btnEmergencyDisconnectWa');
      const grpLockPill = document.getElementById('waGroupLockPill');
      const selGrp = document.getElementById('selWaGroup');
      const inpGrp = document.getElementById('inpWaGroupName');
      const btnRefGrp = document.getElementById('btnRefreshWaGroups');
      const btnSavGrp = document.getElementById('btnSaveWaGroup');

      if (lockBadge) {
        if (sec.globalLockActive) {
          lockBadge.textContent = sec.isLockOwner ? '🔒 GLOBAL LOCK (YOUR SESSION)' : '🔒 VIEW ONLY / LOCKED';
          lockBadge.style.background = sec.isLockOwner ? '#dcfce7' : '#e2e8f0';
          lockBadge.style.color = sec.isLockOwner ? '#166534' : '#334155';
        } else {
          lockBadge.textContent = '🔓 UNLOCKED';
          lockBadge.style.background = '#e0f2fe';
          lockBadge.style.color = '#0369a1';
        }
      }

      if (viewOnlyNotice) {
        if (sec.globalLockActive && sec.lockMessage) {
          const ownerEmailHint = (sec.connection && sec.connection.ownerAdminEmail) ? ` (${sec.connection.ownerAdminEmail})` : '';
          const signInTip = !sec.authenticated
            ? ` — Sign In above as ${ownerEmailHint || 'the active connection owner'} to disconnect, or as pearwalton@gmail.com for Owner Emergency Disconnect.`
            : '';
          viewOnlyNotice.textContent = `🔒 ${sec.lockMessage}${signInTip}`;
          viewOnlyNotice.style.display = 'block';
        } else {
          viewOnlyNotice.style.display = 'none';
        }
      }

      if (btnVerify) {
        btnVerify.style.display = (['RECOVERY_PENDING', 'CONNECTION_LOST'].includes(canon) && (sec.isPrimaryOwner || sec.isLockOwner) && sec.authenticated) ? 'inline-flex' : 'none';
      }
      if (btnEmerg) {
        btnEmerg.style.display = perms.emergencyDisconnect ? 'inline-flex' : 'none';
      }

      // Enforce Group Configuration Lock visually (strictly mirrored on backend!)
      const canEditGroup = Boolean(perms.modifyGroupSettings);
      if (grpLockPill) grpLockPill.style.display = canEditGroup ? 'none' : 'inline-flex';
      [selGrp, inpGrp, btnRefGrp, btnSavGrp].forEach(el => {
        if (!el) return;
        el.disabled = !canEditGroup;
        el.style.opacity = canEditGroup ? '1' : '0.55';
        el.style.cursor = canEditGroup ? '' : 'not-allowed';
      });

      const canLogout = Boolean(perms.disconnect);
      const stateAgeMs = st.updatedAt ? Math.max(0, Date.now() - Date.parse(st.updatedAt)) : 999999;

      if (status === 'connected') {
        badge.textContent = `🔒 Connected (${who})`;
        badge.style.background = '#dcfce7';
        badge.style.color = '#15803d';
        if (btnStart) btnStart.style.display = 'none';
        if (btnLogout) {
          btnLogout.style.display = 'inline-flex';
          if (canLogout) {
            btnLogout.disabled = false;
            btnLogout.textContent = '🚪 Disconnect WhatsApp';
            btnLogout.style.opacity = '1';
            btnLogout.style.cursor = 'pointer';
            btnLogout.style.background = '#fee2e2';
            btnLogout.style.borderColor = '#ef4444';
            btnLogout.style.color = '#b91c1c';
            btnLogout.title = 'Stop listener, verify session termination, and release global lock';
          } else if (!sec.authenticated) {
            btnLogout.disabled = false;
            btnLogout.textContent = '🔑 Sign In to Disconnect';
            btnLogout.style.opacity = '1';
            btnLogout.style.cursor = 'pointer';
            btnLogout.style.background = '#eef2ff';
            btnLogout.style.borderColor = '#6366f1';
            btnLogout.style.color = '#3730a3';
            btnLogout.title = 'Sign in with your Admin password to disconnect this WhatsApp session';
          } else {
            btnLogout.disabled = true;
            btnLogout.textContent = '🔒 View Only (Locked)';
            btnLogout.style.opacity = '0.55';
            btnLogout.style.cursor = 'not-allowed';
            btnLogout.style.background = '#ffffff';
            btnLogout.style.borderColor = '#cbd5e1';
            btnLogout.style.color = '#dc2626';
            btnLogout.title = sec.lockMessage || `Locked to ${who}. Only the active connection owner can disconnect.`;
          }
        }
        if (qrBox) qrBox.style.display = 'none';
        setProgressCard(false);
        if (linkedBanner) {
          linkedBanner.style.display = 'flex';
          if (linkedTitle) {
            const pClean = phone ? (phone.startsWith('+') ? phone : `+${phone}`) : '';
            const phoneTag = pClean ? ` (${pClean})` : '';
            linkedTitle.textContent = `WhatsApp Connected & Locked to ${who}${phoneTag}`;
          }
          if (linkedText) {
            const grpCount = Array.isArray(st.groups) ? st.groups.length : 0;
            const ownerTag = linkedEmail ? ` • ${linkedEmail}` : '';
            let timeStr = '';
            try {
              if (connectedAt) timeStr = ` • Connected at ${new Date(connectedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
            } catch (e) {}
            linkedText.textContent = `Auto-Sync LIVE${ownerTag}${timeStr}${grpCount ? ` • ${grpCount} groups loaded` : ''} — Until logged out, nobody else can replace this session.`;
          }
        }
        if (liveText) liveText.style.display = 'none';
      } else if (status === 'qr_ready' && st.qrDataUrl) {
        badge.textContent = '📷 Scan QR Code';
        badge.style.background = '#fef3c7';
        badge.style.color = '#b45309';
        if (btnStart) btnStart.style.display = 'none';
        if (btnLogout) {
          btnLogout.style.display = 'inline-flex';
          const canRefreshQr = Boolean(sec.authenticated && sec.isLockOwner);
          btnLogout.disabled = !canRefreshQr;
          btnLogout.style.opacity = canRefreshQr ? '1' : '0.5';
          btnLogout.style.cursor = canRefreshQr ? 'pointer' : 'not-allowed';
          btnLogout.textContent = canRefreshQr ? '🔄 Refresh QR' : '🔒 Locked';
        }
        if (qrImg && st.qrDataUrl !== _lastQrDataUrl) {
          _lastQrDataUrl = st.qrDataUrl;
          qrImg.src = st.qrDataUrl;
        }
        if (qrBox) qrBox.style.display = 'block';
        if (linkedBanner) linkedBanner.style.display = 'none';
        setProgressCard(false);
        if (liveText) {
          liveText.textContent = st.message || 'Scan the QR code with WhatsApp → Linked Devices.';
          liveText.style.display = 'block';
        }
      } else if (status === 'pairing' || status === 'authenticating' || status === 'loading') {
        const pct = typeof st.progress === 'number' && st.progress > 0 ? st.progress : (status === 'pairing' ? 25 : (status === 'authenticating' ? 95 : 50));
        badge.textContent = status === 'pairing'
          ? '📲 QR Scanned!'
          : (status === 'authenticating' ? `🔐 Finalizing ${pct}%` : `⏳ Syncing ${pct}%`);
        badge.style.background = '#dcfce7';
        badge.style.color = '#15803d';
        if (btnStart) btnStart.style.display = 'none';
        if (btnLogout) {
          btnLogout.style.display = (sec.authenticated && sec.isLockOwner) ? 'inline-flex' : 'none';
          btnLogout.disabled = !canLogout;
          btnLogout.style.opacity = canLogout ? '1' : '0.5';
          btnLogout.style.cursor = canLogout ? 'pointer' : 'not-allowed';
          btnLogout.textContent = 'Cancel / Reset';
        }
        if (qrBox) qrBox.style.display = 'none';
        if (linkedBanner) linkedBanner.style.display = 'none';
        setProgressCard(true, {
          title: st.message || 'QR Scanned! Connecting your WhatsApp...',
          percent: pct,
          indeterminate: false,
          steps: [
            '✅ 1. QR Scanned',
            pct >= 94 ? '✅ 2. Chats Synced' : `🔄 2. Syncing Chats (${pct}%)`,
            '⏳ 3. Going Live...'
          ]
        });
        if (liveText) liveText.style.display = 'none';
      } else {
        const isFreshReset = (status === 'logged_out' || status === 'starting') && stateAgeMs < 25000;
        const isBooting = (res.running && (status === 'starting' || status === 'logged_out')) || isFreshReset;
        badge.textContent = status === 'logged_out'
          ? '⚡ Preparing QR...'
          : (isBooting ? '⚡ Generating QR...' : (res.running ? `⏳ ${status}` : '⚪ Stopped (Click Start)'));
        badge.style.background = status === 'error' ? '#fee2e2' : '#e0f2fe';
        badge.style.color = status === 'error' ? '#b91c1c' : '#0369a1';
      if (btnStart) {
        const hideForOwnQr = Boolean(sec.globalLockActive && sec.isLockOwner && status === 'qr_ready' && st.qrDataUrl);
        if ((isBooting && perms.connect) || hideForOwnQr) {
          btnStart.style.display = 'none';
        } else {
          btnStart.style.display = 'inline-flex';
          btnStart.disabled = Boolean(sec.globalLockActive && !sec.isLockOwner);
          btnStart.style.opacity = btnStart.disabled ? '0.5' : '1';
          btnStart.style.cursor = btnStart.disabled ? 'not-allowed' : 'pointer';
          btnStart.textContent = (sec.globalLockActive && sec.isLockOwner && status === 'qr_ready') ? '📷 Show QR Code' : '🔐 CONNECT WHATSAPP';
        }
      }
        if (btnLogout) {
          btnLogout.style.display = (sec.authenticated && sec.isLockOwner) ? 'inline-flex' : 'none';
          btnLogout.disabled = !canLogout;
          btnLogout.style.opacity = canLogout ? '1' : '0.5';
          btnLogout.style.cursor = canLogout ? 'pointer' : 'not-allowed';
          btnLogout.textContent = 'Cancel & Release';
        }
        if (qrBox) qrBox.style.display = 'none';
        if (linkedBanner) linkedBanner.style.display = 'none';
        if (isBooting) {
          setProgressCard(true, {
            title: st.message || 'Starting fast WhatsApp Web engine...',
            percent: null,
            indeterminate: true,
            steps: ['⚡ Fast cache active', '🔄 Generating QR code...']
          });
          if (liveText) liveText.style.display = 'none';
        } else {
          setProgressCard(false);
          if (liveText && st.message) {
            liveText.textContent = st.message;
            liveText.style.display = 'block';
          }
        }
      }

      syncGroupDropdownUI(status, st.groups, res.config);

      if (logsBox) {
        const hist = Array.isArray(res.history) ? res.history : [];
        if (hist.length === 0) {
          logsBox.innerHTML = '<div style="color:#94a3b8;">No WhatsApp group messages auto-synced yet.</div>';
        } else {
          logsBox.innerHTML = hist.slice(0, 8).map(h => `
            <div style="padding:4px 8px; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; gap:8px;">
              <span><strong>FG ${h.fgCode}</strong> (${h.model}) — ${h.remarks}</span>
              <span style="white-space:nowrap; color:${h.sheetResult && h.sheetResult.ok ? '#15803d' : '#dc2626'}; font-weight:700;">
                ${h.sheetResult && h.sheetResult.ok ? '✓ Synced' : '⚠️ Pending'}
              </span>
            </div>
          `).join('');
        }
      }
    } catch (e) {
      _waStatusFailCount += 1;
      if (badge && (_lastGoodApiBase === null || _waStatusFailCount >= 2)) {
        badge.textContent = '⚠️ Local Server Offline';
        badge.style.background = '#fee2e2';
        badge.style.color = '#b91c1c';
        const lockBadgeOff = document.getElementById('waGlobalLockBadge');
        if (lockBadgeOff) {
          lockBadgeOff.textContent = '⚪ SERVER OFFLINE';
          lockBadgeOff.style.background = '#f1f5f9';
          lockBadgeOff.style.color = '#64748b';
        }
        const btnStartOff = document.getElementById('btnStartWaService');
        if (btnStartOff) {
          btnStartOff.style.display = 'inline-flex';
          btnStartOff.disabled = true;
          btnStartOff.style.opacity = '0.5';
          btnStartOff.style.cursor = 'not-allowed';
          btnStartOff.title = 'Start local server (start_server.bat) on this PC first';
        }
        ['btnLogoutWaService', 'btnVerifyTerminationWa', 'btnEmergencyDisconnectWa'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.style.display = 'none';
        });
        const authStatusOff = document.getElementById('waAuthStatusText');
        if (authStatusOff) {
          authStatusOff.textContent = '⚪ Admin security session unavailable while Local Server is offline';
          authStatusOff.style.color = '#64748b';
        }
        ['selWaGroup', 'inpWaGroupName', 'btnRefreshWaGroups', 'btnSaveWaGroup'].forEach(id => {
          const el = document.getElementById(id);
          if (el) {
            el.disabled = true;
            el.style.opacity = '0.55';
            el.style.cursor = 'not-allowed';
          }
        });
        const telGridEl = document.getElementById('waTelemetryGrid');
        if (telGridEl) telGridEl.style.opacity = '0.55';
        const offBannerEl = document.getElementById('waServerOfflineNotice');
        if (offBannerEl) {
          const isRemoteHttps = window.location && window.location.protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname || '');
          offBannerEl.style.display = 'block';
          offBannerEl.innerHTML = isRemoteHttps
            ? '⚠️ <strong>Local Server Unreachable</strong> (showing last known status below). Since you are on GitHub Pages, make sure <code>start_server.bat</code> is running on this PC and Chrome allows Local Network Access — or open <a href="http://localhost:8080/" target="_blank" style="color:#b91c1c;text-decoration:underline;">http://localhost:8080/</a> directly to manage WhatsApp.'
            : '⚠️ <strong>Local Server Unreachable</strong> (showing last known status below). Please run <code>start_server.bat</code> on this PC, then refresh.';
        }
      }
    } finally {
      _waStatusInFlight = false;
    }
  }

  async function controlWa(action, extraPayload) {
    requestBrowserNotificationPermission();
    const badge = document.getElementById('waStatusBadge');
    const liveText = document.getElementById('waLiveStatusText');

    if (badge) {
      badge.textContent = action === 'logout'
        ? '🚪 Disconnecting...'
        : (action === 'emergency_disconnect' ? '🚨 Revoking...' : (action === 'refresh_qr' ? '🔄 Refreshing QR...' : '⚡ Authorizing...'));
      badge.style.background = '#e0f2fe';
      badge.style.color = '#0369a1';
    }
    if (liveText) {
      liveText.textContent = action === 'logout'
        ? 'Stopping listener, verifying termination & releasing lock...'
        : (action === 'emergency_disconnect' ? 'Executing Owner Emergency Disconnect...' : 'Requesting authorized WhatsApp connection lock...');
      liveText.style.display = 'block';
    }
    try {
      const payload = Object.assign({ action }, extraPayload || {});
      const res = await apiCall('/api/wa-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        timeoutMs: 10000
      });
      if (res && res.ok === false && res.error) {
        if (res.authRequired) openWaAuthForm('login');
        showWaNotificationToast('Security Policy', res.error, 'warn', 9000);
        refreshWaStatus();
        return;
      }
      if (res && res.message) {
        showWaNotificationToast('WhatsApp Security', res.message, action === 'emergency_disconnect' ? 'warn' : 'success', 6500);
      }
      adjustModalPollRate('starting');
      setTimeout(refreshWaStatus, 300);
      setTimeout(refreshWaStatus, 900);
      setTimeout(refreshWaStatus, 1800);
    } catch (e) {
      const isRemoteHttps = window.location && window.location.protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname || '');
      const extraHint = isRemoteHttps
        ? '\n\nNote: Since you opened the GitHub Pages URL, make sure start_server.bat is running on THIS PC (and Chrome allows Local Network Access), or open http://localhost:8080/ directly.'
        : '';
      alert('Local server (start_server.bat) must be running to control WhatsApp listener.' + extraHint);
    }
  }

  async function saveWaGroup() {
    const sel = document.getElementById('selWaGroup');
    const inp = document.getElementById('inpWaGroupName');
    const grpSt = document.getElementById('waGroupSaveStatus');
    const gid = sel ? sel.value : '';
    const gname = inp ? inp.value.trim() : '';
    if (grpSt) {
      grpSt.style.display = 'block';
      grpSt.innerHTML = '<span style="color:#0284c7;">⏳ Saving target group...</span>';
    }
    try {
      const saveRes = await apiCall('/api/gsheet-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          whatsappGroupId: gid,
          whatsappGroupIds: gid ? [gid] : [],
          whatsappGroupName: gname,
          whatsappEnabled: true
        })
      });
      if (saveRes && saveRes.ok === false && saveRes.error) {
        if (grpSt) grpSt.innerHTML = `<span style="color:#dc2626;font-weight:700;">🔒 ${escHtml(saveRes.error)}</span>`;
        showWaNotificationToast('Group Config Locked', saveRes.error, 'warn');
        refreshWaStatus();
        return;
      }
      if (grpSt) {
        const label = gname || (gid ? 'Selected Group' : 'All Groups with FG Code messages');
        grpSt.innerHTML = `<span style="color:#15803d;font-weight:700;">✓ Target group saved: "${String(label).replace(/</g, '&lt;')}"</span>`;
      }
      // Broadcast immediately to any open/embedded Cross Verifier Groups section
      try {
        const payload = { type: 'walton-wa-groups-updated', groupId: gid, groupName: gname };
        window.postMessage(payload, '*');
        document.querySelectorAll('iframe[src*="bom_cross_verifier"]').forEach(fr => {
          try { if (fr.contentWindow) fr.contentWindow.postMessage(payload, '*'); } catch (e) {}
        });
      } catch (e) {}
      refreshWaStatus();
    } catch (e) {
      if (grpSt) grpSt.innerHTML = `<span style="color:#dc2626;">❌ Failed to save group: ${e.message}</span>`;
      alert('Failed to save group: ' + e.message);
    }
  }

  async function grantFullOwnership() {
    const name = (document.getElementById('inpNewOwnerName').value || '').trim();
    const email = (document.getElementById('inpNewOwnerEmail').value || '').trim().toLowerCase();
    const out = document.getElementById('ownershipTransferStatus');
    if (!email || !email.includes('@')) {
      out.innerHTML = '<span style="color:#dc2626;font-weight:700;">Please enter a valid Gmail address.</span>';
      return;
    }
    out.innerHTML = '<span style="color:#0284c7;">⏳ Granting App Owner &amp; Google Sheet Editor access...</span>';
    const msgs = [];
    try {
      const rbacRes = await apiCall('/api/rbac/owners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name || email.split('@')[0], email })
      });
      if (rbacRes && rbacRes.status === 'success') {
        msgs.push('✓ Added as Dashboard App Owner');
      }
    } catch (e) {
      msgs.push('⚠️ App RBAC update skipped (local server offline)');
    }
    try {
      const shRes = await postToSheetWebhook({ action: 'add_editor', gid: DEFAULT_GID, email });
      if (shRes && shRes.ok) {
        msgs.push('✓ Added as Google Sheet Editor (click "Transfer Primary Owner in Drive" to transfer full Drive ownership)');
      } else {
        msgs.push(`⚠️ Sheet Editor: ${(shRes && shRes.error) || 'Connect Apps Script URL first'}`);
      }
    } catch (e) {
      msgs.push(`⚠️ Sheet Editor: ${e.message}`);
    }
    out.innerHTML = `<span style="color:#15803d;font-weight:700;">${msgs.join(' | ')}</span>`;
  }

  async function openModal() {
    ensureWaStylesInjected();
    ensureModalInjected();
    requestBrowserNotificationPermission();
    _modalIsOpen = true;
    const modal = document.getElementById('waGsheetModal');
    modal.style.display = 'flex';

    const inpUrl = document.getElementById('inpGsheetWebhookUrl');
    const chkRep = document.getElementById('chkAutoReportSync');
    const chkMail = document.getElementById('chkAutoMailSync');
    const inpGrp = document.getElementById('inpWaGroupName');

    inpUrl.value = getCachedWebhookUrl();
    chkRep.checked = isAutoReportSyncEnabled();
    chkMail.checked = isAutoMailSyncEnabled();

    try {
      const cfg = await apiCall('/api/gsheet-config');
      if (cfg) {
        if (cfg.webhookUrl) {
          inpUrl.value = cfg.webhookUrl;
          setCachedWebhookUrl(cfg.webhookUrl);
        }
        if (typeof cfg.autoSyncOnGenerateReport === 'boolean') chkRep.checked = cfg.autoSyncOnGenerateReport;
        if (typeof cfg.autoMarkMailOnOutlook === 'boolean') chkMail.checked = cfg.autoMarkMailOnOutlook;
        if (inpGrp && cfg.whatsappGroupName) inpGrp.value = cfg.whatsappGroupName;
      }
    } catch (e) {}

    refreshWaStatus();
    startWaDurationTicker();
    adjustModalPollRate(_lastWaStatus || 'starting');
  }

  function closeModal() {
    _modalIsOpen = false;
    const modal = document.getElementById('waGsheetModal');
    if (modal) modal.style.display = 'none';
    if (_qrPollTimer) {
      clearInterval(_qrPollTimer);
      _qrPollTimer = null;
      _qrPollIntervalMs = 0;
    }
    adjustBgPollRate(_lastWaStatus);
  }

  function startBackgroundStatusWatcher() {
    ensureWaStylesInjected();
    // Initial check after dashboard finishes painting
    setTimeout(() => { refreshWaStatus(); }, 500);
    adjustBgPollRate(_lastWaStatus || 'starting');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startBackgroundStatusWatcher);
    } else {
      startBackgroundStatusWatcher();
    }
  }

  async function fetchEmailBin() {
    return await apiCall('/api/wa-email-bin');
  }

  async function completeEmailBinItem(id, fgCode) {
    return await apiCall('/api/wa-email-bin', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ action: 'complete', id: id || '', fgCode: fgCode || '' })
    });
  }

  async function dismissEmailBinItem(id) {
    return await apiCall('/api/wa-email-bin', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ action: 'dismiss', id: id || '' })
    });
  }

  async function markDraftedInEmailBin(id, fgCode, contentHash, draftSubject) {
    return await apiCall('/api/wa-email-bin', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        action: 'mark_drafted',
        id: id || '',
        fgCode: fgCode || '',
        contentHash: contentHash || '',
        draftSubject: draftSubject || ''
      })
    });
  }

  async function scanWaMessages(groupIds, startTs, endTs) {
    return await apiCall('/api/wa-scan-messages', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        groupIds: Array.isArray(groupIds) ? groupIds : [],
        startTs: Number(startTs) || 0,
        endTs: Number(endTs) || 0
      }),
      timeoutMs: 65000
    });
  }

  async function saveGroupIdsConfig(groupIds, firstGroupName) {
    return await apiCall('/api/gsheet-config', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        whatsappGroupIds: Array.isArray(groupIds) ? groupIds : [],
        whatsappGroupId: (Array.isArray(groupIds) && groupIds.length === 1) ? groupIds[0] : '',
        whatsappGroupName: firstGroupName || '',
        whatsappEnabled: true
      })
    });
  }

  async function getWaStatusSnapshot() {
    return await apiCall('/api/wa-status');
  }

  window.WaltonGsheetBridge = {
    openModal,
    closeModal,
    syncObservationRow,
    markMailedInSheet,
    buildRowPayloadFromObs,
    isAutoReportSyncEnabled,
    isAutoMailSyncEnabled,
    getCachedWebhookUrl,
    refreshWaStatus,
    showWaNotificationToast,
    fetchEmailBin,
    completeEmailBinItem,
    dismissEmailBinItem,
    markDraftedInEmailBin,
    scanWaMessages,
    saveGroupIdsConfig,
    getWaStatusSnapshot,
    apiCall
  };
})(window);
