/**
 * Walton BOM Intelligence System
 * Module: Multi-FG BOM Version Comparison & Advanced Item Analysis Dashboard
 * File: multi_fg_bom_comparator.js
 *
 * Non-destructive extension module — preserves all existing dashboard features.
 * Data sources:
 *   - ACTIVE_BOM_CATALOG (active_bom_catalog.js)
 *   - AVAILABLE_BOMS (boms_manifest.js)
 *   - boms/<FgCode>.json & boms/<FgCode>_<Version>.json
 *   - boms/.prev_month_qty.json (previous month BOM qty snapshot)
 *   - window.RM_WHERE_USED_DATA (optional fallback)
 */
(function (window) {
  'use strict';

  var _initialized = false;
  var _catalog = [];
  var _catalogByCode = new Map();
  var _versionsByFg = new Map();
  var _bomCache = new Map();
  var _prevMonthPromise = null;
  var _prevMonthData = null;
  var _rmMetaMap = null;

  // UI / Selection state
  var _selectedFgs = new Map(); // fgCode -> { item, prevSource, currSource }
  var _orgFilter = 'ALL';
  var _fgSearch = '';
  var _fgRenderLimit = 120;

  // Comparison results
  var _allRows = [];
  var _filteredRows = [];
  var _uniqueRows = [];
  var _filteredUniqueRows = [];
  var _matrixCols = [];
  var _matrixRows = [];
  var _filteredMatrixRows = [];
  var _availableUoms = [];
  var _warnings = [];
  var _validationReport = [];
  var _hasAnyDiscrepancy = false;
  var _kpis = null;
  var _activeKpiKey = '';

  // Filters & Table state
  var _viewMode = 'matrix'; // 'matrix' | 'comparison' | 'unique'
  var _groupByFg = true;
  var _filters = {
    search: '',
    uom: 'ALL',
    category: 'ALL',
    status: 'ALL',
    uniqueMode: 'ALL', // 'ALL' | 'UNIQUE' | 'COMMON'
    fg: 'ALL',
    version: 'ALL'
  };
  var _sort = { col: 'fgCode', dir: 'asc' };
  var _uniqueSort = { col: 'fgCount', dir: 'desc' };
  var _matrixSort = { col: 'itemCode', dir: 'asc' };
  var _colFilters = {
    matrix: {},      // colKey -> { label, mode: 'values'|'nonzero'|'zero', values: Set<string> | null }
    comparison: {},
    unique: {}
  };
  var _baseFilteredRows = [];
  var _baseFilteredUniqueRows = [];
  var _baseFilteredMatrixRows = [];
  var _page = 1;
  var _pageSize = 0; // 0 = Show All Items (100% BOM coverage, nothing hidden by pagination)
  var _isFullTableMode = false;
  var _prevPageSizeBeforeFull = 0;
  var _fullTableFitMode = 'a4'; // 'a4' | 'page' | 'width' | 'scroll'
  var _a4Orientation = 'landscape'; // 'landscape' | 'portrait'
  var _fullTableManualZoom = null; // null = auto-fit, else numeric scale 0.05..1.5
  var _lastFitScale = 1;
  var _justResized = false;
  var _hiddenFullCols = {
    matrix: new Set(),
    comparison: new Set(),
    unique: new Set()
  };
  var _colWidths = (function () {
    try {
      var raw = localStorage.getItem('walton_mfg_col_widths_v1');
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        return {
          matrix: parsed.matrix || {},
          comparison: parsed.comparison || {},
          unique: parsed.unique || {}
        };
      }
    } catch (e) {}
    return { matrix: {}, comparison: {}, unique: {} };
  })();

  // ── Utilities ──────────────────────────────────────────────────────────────
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtQty(n) {
    var num = Number(n);
    if (!isFinite(num)) return '0';
    if (Math.abs(num) < 1e-12) return '0';
    if (Number.isInteger(num)) return num.toLocaleString('en-US');
    var fixed = Math.abs(num) < 0.001 ? num.toFixed(6) : num.toFixed(5);
    return fixed.replace(/\.?0+$/, '');
  }

  function normUom(u) {
    var s = String(u || '').trim().toUpperCase();
    return s || 'N/A';
  }

  function normCategory(comp) {
    // Strictly read Import/Local source fields FIRST — NEVER let MinorCategory/Category name leak into Import/Local!
    var srcFields = comp ? [
      comp.ItemSource, comp.itemSource, comp.Source, comp.Store,
      comp.ImportLocal, comp.importLocal, comp.LocalImport, comp.localImport
    ] : [];
    for (var i = 0; i < srcFields.length; i++) {
      var raw = String(srcFields[i] == null ? '' : srcFields[i]).trim();
      if (!raw) continue;
      var low = raw.toLowerCase();
      if (low.indexOf('import') !== -1 || low === 'imp') return 'Import';
      if (low.indexOf('local') !== -1 || low === 'loc') return 'Local';
      if (low.indexOf('in-house') !== -1 || low.indexOf('inhouse') !== -1 || low.indexOf('sfg') !== -1 || low.indexOf('semi') !== -1 || low === 'sa') return 'In-House (SFG)';
      if (low.indexOf('fg') !== -1 || low.indexOf('finished') !== -1) return 'In-House (FG)';
    }
    // Only inspect Category / MinorCategory if it explicitly names Import/Local/In-House
    var fallbackFields = comp ? [comp.Category, comp.MinorCategory] : [];
    for (var j = 0; j < fallbackFields.length; j++) {
      var fRaw = String(fallbackFields[j] == null ? '' : fallbackFields[j]).trim();
      if (!fRaw) continue;
      var fLow = fRaw.toLowerCase();
      if (fLow === 'import' || fLow === 'imported' || fLow === 'imp') return 'Import';
      if (fLow === 'local' || fLow === 'loc') return 'Local';
      if (fLow.indexOf('in-house') !== -1 || fLow.indexOf('inhouse') !== -1) return 'In-House (SFG)';
    }
    return 'Unspecified';
  }

  /**
   * Resolves Import/Local strictly from authoritative EBS Extend BOM Details
   * (imported parents or window.EBS_EXTEND_BOM_PARENTS) when Store/Source is missing.
   */
  function resolveLineItemSource(comp, bom) {
    var direct = normCategory(comp);
    if (direct !== 'Unspecified') return direct;
    var fgCode = String((bom && bom.ItemCode) || '').trim();
    var ver = String((bom && bom.Version) || '').trim();
    var rmCode = String((comp && comp.RmCode) || '').trim();
    var qty = parseFloat(comp && comp.Qty);
    if (!isFinite(qty)) qty = 0;
    var bucket = _getExtendParentBucket(fgCode, ver);
    if (bucket && rmCode) {
      var rows = Array.isArray(bucket) ? bucket : (bucket[rmCode] || []);
      if (Array.isArray(rows) && rows.length) {
        var best = null;
        var bestDiff = Infinity;
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          if (!row) continue;
          var rRm = String(row.rmCode || row.RmCode || rmCode).trim();
          if (rRm !== rmCode) continue;
          var rq = parseFloat(row.qty != null ? row.qty : row.Qty);
          var diff = isFinite(rq) ? Math.abs(rq - qty) : Infinity;
          if (diff < bestDiff) {
            bestDiff = diff;
            best = row;
          }
        }
        if (best && (best.itemSource || best.ItemSource || best.Store || best.Source)) {
          var srcNorm = normCategory({ itemSource: best.itemSource || best.ItemSource || best.Store || best.Source });
          if (srcNorm !== 'Unspecified') return srcNorm;
        }
      }
    }
    return 'Unspecified';
  }

  /**
   * Resolves Item-wise Minor Category (RM Group) via rm_group_mapping.js (window.getRmGroup).
   */
  function resolveMinorCategory(rmCode, rmName) {
    var code = String(rmCode || '').trim();
    var name = String(rmName || '').trim();
    try {
      if (typeof window.getRmGroup === 'function') {
        var grp = window.getRmGroup(code, name);
        if (grp && String(grp).trim()) return String(grp).trim();
      }
      if (window.RM_CODE_TO_GROUP && window.RM_CODE_TO_GROUP[code]) {
        return String(window.RM_CODE_TO_GROUP[code]).trim();
      }
      if (typeof getRmGroup === 'function') {
        var grp2 = getRmGroup(code, name);
        if (grp2 && String(grp2).trim()) return String(grp2).trim();
      }
    } catch (e) {}
    return 'GENERAL / OTHERS';
  }

  function detectOrg(item) {
    if (!item) return 'RAC';
    var org = String(item.Org || '').trim().toUpperCase();
    var name = String(item.ItemName || '');
    if (/\b(WCM|WDM|WWM|WDC|VRF)\b/i.test(name)) return 'VRF';
    if (org === 'CAC' || org === 'CHILLER') {
      if (/\b(9K|12K|18K|18A|18C|18F|18M|18H|24K|12A|12J|24A|WSI-|WSN-|MSI-|MSN-)\b/i.test(name) &&
          !/\b(Cassette|Ceiling|VRF|Duct|Ducted|Chiller|AHU|Package|FCU|Air Handling)\b/i.test(name)) {
        return 'RAC';
      }
      return 'CAC';
    }
    return org || 'RAC';
  }

  // ── Tab Activation (uses canonical single-view switchView) ────────────────
  window.mfgOnShow = function () {
    initModule();
  };

  window.mfgActivateTab = function () {
    if (typeof window.switchView === 'function') {
      window.switchView('multifgcompare');
      return;
    }
    var allViews = [
      'viewBOMDeviation', 'viewSingleExplorer', 'viewRmWhereUsed',
      'viewProductAnalysis', 'viewFullBomViewer', 'viewMultiFgCompare'
    ];
    for (var i = 0; i < allViews.length; i++) {
      var el = document.getElementById(allViews[i]);
      if (el) el.style.setProperty('display', 'none', 'important');
    }
    var allBtns = [
      'tabBtnDeviation', 'tabBtnExplorer', 'tabBtnWhereUsed',
      'tabBtnProductAnalysis', 'tabBtnFullBomViewer', 'tabBtnMultiFgCompare'
    ];
    for (var j = 0; j < allBtns.length; j++) {
      var b = document.getElementById(allBtns[j]);
      if (b) b.classList.remove('active');
    }
    var v = document.getElementById('viewMultiFgCompare');
    if (v) v.style.setProperty('display', 'block', 'important');
    var tb = document.getElementById('tabBtnMultiFgCompare');
    if (tb) tb.classList.add('active');
    window.mfgOnShow();
  };

  // ── Data Indexing ──────────────────────────────────────────────────────────
  function ensureCatalogIndexed() {
    if (_catalog.length > 0) return _catalog;
    var raw = [];
    try {
      if (typeof ACTIVE_BOM_CATALOG !== 'undefined' && Array.isArray(ACTIVE_BOM_CATALOG)) {
        raw = ACTIVE_BOM_CATALOG;
      } else if (window.ACTIVE_BOM_CATALOG && Array.isArray(window.ACTIVE_BOM_CATALOG)) {
        raw = window.ACTIVE_BOM_CATALOG;
      }
    } catch (e) {}

    _catalog = raw.slice();
    _catalogByCode.clear();
    _versionsByFg.clear();

    var avail = null;
    try {
      if (typeof AVAILABLE_BOMS !== 'undefined' && AVAILABLE_BOMS) avail = AVAILABLE_BOMS;
      else if (window.AVAILABLE_BOMS) avail = window.AVAILABLE_BOMS;
    } catch (e) {}

    // Discover versioned JSON files per FG from AVAILABLE_BOMS Set
    if (avail && typeof avail.forEach === 'function') {
      avail.forEach(function (entry) {
        var s = String(entry || '').trim();
        if (!s || s.indexOf('_') === -1) return;
        var idx = s.indexOf('_');
        var fg = s.slice(0, idx);
        var ver = s.slice(idx + 1);
        if (!ver || ver.toLowerCase() === 'default') return;
        if (!_versionsByFg.has(fg)) _versionsByFg.set(fg, []);
        var arr = _versionsByFg.get(fg);
        if (arr.indexOf(ver) === -1) arr.push(ver);
      });
    }

    for (var i = 0; i < _catalog.length; i++) {
      var it = _catalog[i];
      if (!it || !it.ItemCode) continue;
      var code = String(it.ItemCode).trim();
      if (!_catalogByCode.has(code)) {
        _catalogByCode.set(code, it);
      }
      var cVer = String(it.Version || '').trim();
      if (cVer) {
        if (!_versionsByFg.has(code)) _versionsByFg.set(code, []);
        var vList = _versionsByFg.get(code);
        if (vList.indexOf(cVer) === -1) vList.push(cVer);
      }
    }

    // Sort FGs: models with Version first (actual FG ACs), then numerically
    _catalog.sort(function (a, b) {
      var av = a.Version ? 0 : 1;
      var bv = b.Version ? 0 : 1;
      if (av !== bv) return av - bv;
      return String(a.ItemCode || '').localeCompare(String(b.ItemCode || ''));
    });

    return _catalog;
  }

  function getPrevMonthSnapshot() {
    if (_prevMonthData) return Promise.resolve(_prevMonthData);
    if (_prevMonthPromise) return _prevMonthPromise;
    _prevMonthPromise = fetch('boms/.prev_month_qty.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        _prevMonthData = d && d.qtys ? d : { month: 'Previous Snapshot', qtys: {} };
        return _prevMonthData;
      })
      .catch(function () {
        _prevMonthData = { month: 'Previous Snapshot', qtys: {} };
        return _prevMonthData;
      });
    return _prevMonthPromise;
  }

  function getRmMetaMap() {
    if (_rmMetaMap) return _rmMetaMap;
    try {
      var wu = (typeof RM_WHERE_USED_DATA !== 'undefined' && RM_WHERE_USED_DATA) || window.RM_WHERE_USED_DATA;
      if (wu && wu.meta) {
        _rmMetaMap = wu.meta;
        return _rmMetaMap;
      }
    } catch (e) {}
    return {};
  }

  var _rmSourceCache = null;
  function getRmSourceFromWhereUsed(rmCode) {
    if (!_rmSourceCache) {
      _rmSourceCache = new Map();
      try {
        var wu = (typeof RM_WHERE_USED_DATA !== 'undefined' && RM_WHERE_USED_DATA) || window.RM_WHERE_USED_DATA;
        var usages = (wu && wu.usages) || {};
        for (var k in usages) {
          if (!Object.prototype.hasOwnProperty.call(usages, k)) continue;
          var list = usages[k];
          if (!Array.isArray(list)) continue;
          for (var i = 0; i < list.length; i++) {
            var s = list[i] && list[i][7] ? String(list[i][7]).trim() : '';
            if (s) {
              var sl = s.toLowerCase();
              if (sl.indexOf('import') !== -1) { _rmSourceCache.set(k, 'Import'); break; }
              if (sl.indexOf('local') !== -1) { _rmSourceCache.set(k, 'Local'); break; }
            }
          }
        }
      } catch (e) {}
    }
    return _rmSourceCache.get(rmCode) || '';
  }

  function isBlankOrPlaceholderName(n) {
    if (!n) return true;
    var s = String(n).trim();
    return !s || s.indexOf('RM #') === 0 || s.indexOf('Unknown RM #') === 0;
  }

  function getItemMasterEntry(rmCode) {
    var code = String(rmCode || '').trim();
    var name = '';
    var uom = '';
    var price = 0;
    var source = '';
    if (!code) return { name: '', uom: '', price: 0, source: '' };

    // 1. Active leaf RM metadata (RM_WHERE_USED_DATA)
    var meta = getRmMetaMap();
    var rmM = meta[code];
    if (rmM) {
      if (rmM[0] && String(rmM[0]).trim()) name = String(rmM[0]).trim();
      if (rmM[1] && String(rmM[1]).trim()) uom = String(rmM[1]).trim();
      if (rmM[2] != null) price = parseFloat(rmM[2]) || 0;
    }
    source = getRmSourceFromWhereUsed(code);

    // 2. Live EBS Item Master Fallback (covers all SFG/SA + obsolete/removed RMs + blank names)
    var fbRoot = window.EBS_ITEM_MASTER_FALLBACK;
    var fbItems = fbRoot && fbRoot.items ? fbRoot.items : null;
    var fb = fbItems ? fbItems[code] : null;
    if (fb) {
      if (isBlankOrPlaceholderName(name) && fb[0] && String(fb[0]).trim()) name = String(fb[0]).trim();
      if (!uom && fb[1] && String(fb[1]).trim()) uom = String(fb[1]).trim();
      if (!source && fb[2] && String(fb[2]).trim()) source = String(fb[2]).trim();
    }

    // 3. ACTIVE_BOM_CATALOG fallback (SFG/FG items)
    var catItem = _catalogByCode.get(code);
    if (catItem) {
      if (isBlankOrPlaceholderName(name) && catItem.ItemName) name = String(catItem.ItemName).trim();
      if (!uom && catItem.UOM) uom = String(catItem.UOM).trim();
      if (!source) source = catItem.Version ? 'In-House (FG)' : 'In-House (SFG)';
      if (!price && catItem.RMCost) price = parseFloat(catItem.RMCost) || 0;
    }

    return { name: name, uom: uom, price: price, source: source };
  }

  function getVersionOptionsForFg(fgCode) {
    var item = _catalogByCode.get(fgCode);
    var activeVer = (item && item.Version) ? String(item.Version).trim() : 'Standard';
    var activeMonth = (item && item.ActiveMonth) ? String(item.ActiveMonth) : 'Current';
    var vers = (_versionsByFg.get(fgCode) || []).slice();
    var prevOpts = [
      { value: '__PREV_MONTH__', label: 'Prev Month Snapshot (' + ((_prevMonthData && _prevMonthData.month) || 'Prev') + ')' }
    ];
    var currOpts = [
      { value: '__ACTIVE__', label: 'Active: ' + activeVer + ' (' + activeMonth + ')' }
    ];
    for (var i = 0; i < vers.length; i++) {
      var v = vers[i];
      prevOpts.push({ value: 'FILE:' + fgCode + '_' + v, label: 'Version File: ' + v });
      currOpts.push({ value: 'FILE:' + fgCode + '_' + v, label: 'Version File: ' + v });
    }
    prevOpts.push({ value: '__NONE__', label: 'None (Baseline = 0)' });
    return { prevOpts: prevOpts, currOpts: currOpts, activeVer: activeVer };
  }

  function fetchBomJson(fileStem) {
    if (_bomCache.has(fileStem)) return Promise.resolve(_bomCache.get(fileStem));
    return fetch('boms/' + encodeURIComponent(fileStem) + '.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        _bomCache.set(fileStem, data || null);
        return data || null;
      })
      .catch(function () {
        _bomCache.set(fileStem, null);
        return null;
      });
  }

  function buildBomFromWhereUsedFallback(fgCode, versionHint) {
    try {
      var wu = (typeof RM_WHERE_USED_DATA !== 'undefined' && RM_WHERE_USED_DATA) || window.RM_WHERE_USED_DATA;
      if (!wu || !wu.usages) return null;
      var matched = [];
      var targetCode = String(fgCode).trim();
      var targetVer = String(versionHint || '').trim().toLowerCase();
      var usages = wu.usages;
      for (var rmCode in usages) {
        if (!Object.prototype.hasOwnProperty.call(usages, rmCode)) continue;
        var rows = usages[rmCode];
        if (!Array.isArray(rows)) continue;
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (r && String(r[3]).trim() === targetCode) {
            matched.push({ rmCode: rmCode, row: r });
          }
        }
      }
      if (!matched.length) return null;
      if (targetVer) {
        var verOnly = matched.filter(function (m) {
          return String(m.row[6] || 'Standard').trim().toLowerCase() === targetVer;
        });
        if (verOnly.length) matched = verOnly;
      }
      var meta = wu.meta || {};
      var comps = matched.map(function (m, idx) {
        var r = m.row;
        var master = getItemMasterEntry(m.rmCode);
        var qty = parseFloat(r[9]) || 0;
        var price = parseFloat(r[10]) || master.price || 0;
        var srcVal = r[7] || master.source || '';
        return {
          SL: idx + 1,
          RmCode: String(m.rmCode).trim(),
          RmName: master.name || ('RM #' + m.rmCode),
          UOM: normUom(r[5] || master.uom || 'PCS'),
          Qty: qty,
          Price: price,
          Value: r[11] != null ? (parseFloat(r[11]) || 0) : (qty * price),
          MinorCategory: srcVal,
          Store: srcVal,
          Locator: r[8] || ''
        };
      });
      return {
        ItemCode: targetCode,
        Version: versionHint || 'Standard',
        ActiveMonth: wu.activeMonth || 'Current',
        TotalRMCount: comps.length,
        source: 'RM_WHERE_USED_FALLBACK',
        _isFallback: true,
        Components: comps
      };
    } catch (e) {
      return null;
    }
  }

  function loadBomForSource(fgCode, sourceKey, activeItem, currBomForPrev) {
    var normFg = String(fgCode || '').trim();
    if (sourceKey === '__NONE__') {
      return Promise.resolve({
        ItemCode: normFg,
        Version: 'Baseline(0)',
        TotalRMCount: 0,
        source: 'EMPTY_BASELINE',
        Components: [],
        isEmptyBaseline: true
      });
    }
    if (sourceKey === '__PREV_MONTH__') {
      return getPrevMonthSnapshot().then(function (snap) {
        var qtys = (snap && snap.qtys) || {};
        var monthLabel = (snap && snap.month) || 'Prev Snapshot';
        var ver = String((currBomForPrev && currBomForPrev.Version) || (activeItem && activeItem.Version) || 'Standard').trim();
        var verUpper = ver.toUpperCase();
        var comps = [];
        var currByRm = new Map();
        if (currBomForPrev && Array.isArray(currBomForPrev.Components)) {
          for (var c = 0; c < currBomForPrev.Components.length; c++) {
            var cc = currBomForPrev.Components[c];
            var rc = String(cc.RmCode || '').trim();
            if (rc && !currByRm.has(rc)) currByRm.set(rc, cc);
          }
        }
        // First pass: collect exact-version and Standard matches (case-insensitive & trimmed)
        var exactMatches = new Map();
        var stdMatches = new Map();
        for (var k in qtys) {
          if (!Object.prototype.hasOwnProperty.call(qtys, k)) continue;
          var parts = k.split('|');
          if (parts.length < 3) continue;
          var pRm = String(parts[0] || '').trim();
          var pFg = String(parts[1] || '').trim();
          var pVerUpper = String(parts[2] || '').trim().toUpperCase();
          if (!pRm || pFg !== normFg) continue;
          if (pVerUpper === verUpper) {
            exactMatches.set(pRm, qtys[k]);
          } else if (pVerUpper === 'STANDARD') {
            stdMatches.set(pRm, qtys[k]);
          }
        }
        var chosenMap = new Map();
        exactMatches.forEach(function (v, rm) { chosenMap.set(rm, v); });
        stdMatches.forEach(function (v, rm) {
          if (!chosenMap.has(rm)) chosenMap.set(rm, v);
        });
        chosenMap.forEach(function (rawQty, rmCode) {
          var refCurr = currByRm.get(rmCode);
          var master = getItemMasterEntry(rmCode);
          var qVal = parseFloat(rawQty);
          if (!isFinite(qVal)) qVal = 0;
          var unitP = refCurr ? (parseFloat(refCurr.Price) || 0) : (master.price || 0);
          var resolvedName = (refCurr && !isBlankOrPlaceholderName(refCurr.RmName)) ? refCurr.RmName : (master.name || ('RM #' + rmCode));
          var resolvedCat = (refCurr && (refCurr.ItemSource || refCurr.itemSource || refCurr.Source || refCurr.Store)) || master.source || '';
          comps.push({
            SL: comps.length + 1,
            RmCode: rmCode,
            RmName: resolvedName,
            UOM: normUom((refCurr && refCurr.UOM) || master.uom || 'PCS'),
            Qty: qVal,
            Price: unitP,
            Value: qVal * unitP,
            MinorCategory: (refCurr && refCurr.MinorCategory) || '',
            Store: resolvedCat,
            ItemSource: resolvedCat,
            Locator: ''
          });
        });
        return {
          ItemCode: normFg,
          Version: monthLabel + ' (' + ver + ')',
          ActiveMonth: monthLabel,
          TotalRMCount: comps.length,
          source: 'PREV_MONTH_SNAPSHOT',
          Components: comps,
          isPrevSnapshot: true,
          foundInSnapshot: comps.length > 0
        };
      });
    }
    if (sourceKey && sourceKey.indexOf('FILE:') === 0) {
      var stem = sourceKey.slice(5);
      var hintVer = stem.split('_').slice(1).join('_');
      return fetchBomJson(stem).then(function (data) {
        if (data && Array.isArray(data.Components)) {
          data._sourceType = 'EBS_EXTEND_BOM';
          data._sourceFile = 'boms/' + stem + '.json';
          return data;
        }
        return buildBomFromWhereUsedFallback(normFg, hintVer);
      });
    }
    // Active BOM: load canonical boms/<fgCode>.json; verify version against activeItem.Version
    var expectedVer = (activeItem && activeItem.Version) ? String(activeItem.Version).trim() : '';
    return fetchBomJson(normFg).then(function (data) {
      if (data && Array.isArray(data.Components)) {
        var loadedVer = String(data.Version || '').trim();
        if (expectedVer && loadedVer && loadedVer.toLowerCase() !== expectedVer.toLowerCase()) {
          return fetchBomJson(normFg + '_' + expectedVer).then(function (verData) {
            if (verData && Array.isArray(verData.Components)) {
              verData._sourceType = 'EBS_EXTEND_BOM';
              verData._sourceFile = 'boms/' + normFg + '_' + expectedVer + '.json';
              return verData;
            }
            data._sourceType = 'EBS_EXTEND_BOM';
            data._sourceFile = 'boms/' + normFg + '.json';
            return data;
          });
        }
        data._sourceType = 'EBS_EXTEND_BOM';
        data._sourceFile = 'boms/' + normFg + '.json';
        return data;
      }
      if (expectedVer) {
        return fetchBomJson(normFg + '_' + expectedVer).then(function (verData) {
          if (verData && Array.isArray(verData.Components)) {
            verData._sourceType = 'EBS_EXTEND_BOM';
            verData._sourceFile = 'boms/' + normFg + '_' + expectedVer + '.json';
            return verData;
          }
          return buildBomFromWhereUsedFallback(normFg, expectedVer);
        });
      }
      return buildBomFromWhereUsedFallback(normFg, expectedVer);
    });
  }

  /**
   * Safely aggregates duplicate RmCode lines inside a single (FG, Version) BOM.
   * Preserves every raw EBS line in lines[] for drill-down inspection, tracks qtyByUom
   * so zero quantities are ever dropped across UOM mismatches, and returns exact
   * source-vs-loaded validation metrics.
   */
  function fmtValue(n) {
    var num = Number(n);
    if (!isFinite(num)) return '0.00';
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /**
   * Resolves Parent Code & Parent Name STRICTLY from the real EBS Extend BOM Details source
   * (never from the Present BOM header FG Code / FG Name!).
   * Priority:
   *   1. Direct component fields: ParentCode / ParentName (or ParentItemCode / AssemblyCode)
   *   2. Authoritative EBS Extend BOM Details lookup (imported via UI or window.EBS_EXTEND_BOM_PARENTS)
   *      matched line-by-line by (fgCode, rmCode, qty).
   * If no real EBS Parent exists, returns { code: '', name: '', missing: true }.
   */
  var _importedExtendParents = (function () {
    try {
      var raw = localStorage.getItem('walton_mfg_ebs_extend_parents_v1');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {}
    return {};
  })();

  function _getExtendParentBucket(fgCode, version) {
    var fg = String(fgCode || '').trim();
    var ver = String(version || '').trim().toUpperCase();
    var sources = [_importedExtendParents, window.EBS_EXTEND_BOM_PARENTS || null];
    for (var s = 0; s < sources.length; s++) {
      var root = sources[s];
      if (!root) continue;
      if (ver && root[fg + '|' + ver]) return root[fg + '|' + ver];
      if (root[fg]) return root[fg];
    }
    return null;
  }

  function resolveLineParent(comp, bom, usedIdxSet) {
    var pCode = String(
      (comp && (comp.ParentCode || comp.ParentItemCode || comp.AssemblyCode || comp.parentCode)) || ''
    ).trim();
    var pName = String(
      (comp && (comp.ParentName || comp.ParentItemName || comp.AssemblyName || comp.parentName)) || ''
    ).trim();
    if (pCode) {
      if (!pName) {
        var catIt = _catalogByCode.get(pCode);
        if (catIt && catIt.ItemName) pName = String(catIt.ItemName).trim();
      }
      return { code: pCode, name: pName || pCode, missing: false };
    }

    // Lookup in authoritative EBS Extend BOM Details data (matched strictly by rmCode + qty)
    var fgCode = String((bom && bom.ItemCode) || '').trim();
    var ver = String((bom && bom.Version) || '').trim();
    var rmCode = String((comp && comp.RmCode) || '').trim();
    var qty = parseFloat(comp && comp.Qty);
    if (!isFinite(qty)) qty = 0;
    var bucket = _getExtendParentBucket(fgCode, ver);
    if (bucket && rmCode) {
      var rows = Array.isArray(bucket) ? bucket : (bucket[rmCode] || []);
      if (Array.isArray(rows) && rows.length) {
        // Prefer exact qty match (within 1e-6) not already consumed
        var bestIdx = -1;
        var bestDiff = Infinity;
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          if (!row) continue;
          var rRm = String(row.rmCode || row.RmCode || rmCode).trim();
          if (rRm !== rmCode) continue;
          var key = rRm + ':' + i;
          if (usedIdxSet && usedIdxSet.has(key)) continue;
          var rq = parseFloat(row.qty != null ? row.qty : row.Qty);
          var diff = isFinite(rq) ? Math.abs(rq - qty) : Infinity;
          if (diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
          }
        }
        if (bestIdx !== -1 && (bestDiff <= 1e-6 || rows.length === 1)) {
          var matched = rows[bestIdx];
          if (usedIdxSet) usedIdxSet.add(rmCode + ':' + bestIdx);
          var mc = String(matched.parentCode || matched.ParentCode || '').trim();
          var mn = String(matched.parentName || matched.ParentName || '').trim();
          if (mc) {
            if (!mn) {
              var catM = _catalogByCode.get(mc);
              if (catM && catM.ItemName) mn = String(catM.ItemName).trim();
            }
            return { code: mc, name: mn || mc, missing: false };
          }
        }
      }
    }

    // NEVER fall back to FG Code / FG Name — return honest empty/missing state!
    return { code: '', name: '', missing: true };
  }

  function _saveImportedExtendParents() {
    try {
      localStorage.setItem('walton_mfg_ebs_extend_parents_v1', JSON.stringify(_importedExtendParents));
    } catch (e) {}
  }

  /**
   * Parses an uploaded Oracle EBS 'Extend BOM Details' report (.xls / .html / .xlsx / .csv)
   * containing columns: RM Code, Qty, Parent Code, Parent Name.
   */
  function parseExtendBomDetailsFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (ev) {
      try {
        var content = ev.target.result;
        var text = typeof content === 'string' ? content : new TextDecoder('utf-8').decode(new Uint8Array(content));
        var rowsAoa = [];
        var headerFg = '';
        var headerVer = '';

        // 1. HTML-table based EBS .xls / .html export (matches Oracle EBS Extend BOM Details)
        if (/<tr[\s>]/i.test(text) && /<t[hd][\s>]/i.test(text)) {
          var mFg = text.match(/Item\s*Code\s*:\s*([A-Za-z0-9\-]+)/i);
          if (mFg) headerFg = mFg[1].trim();
          var mVer = text.match(/Version\s*Name\s*:\s*([A-Za-z0-9\-_]+)/i);
          if (mVer) headerVer = mVer[1].trim();
          var parser = new DOMParser();
          var doc = parser.parseFromString(text, 'text/html');
          var trs = doc.querySelectorAll('tr');
          for (var t = 0; t < trs.length; t++) {
            var tds = trs[t].querySelectorAll('th, td');
            if (!tds.length) continue;
            var arr = [];
            for (var c = 0; c < tds.length; c++) {
              arr.push((tds[c].textContent || '').replace(/\s+/g, ' ').trim());
            }
            rowsAoa.push(arr);
          }
        } else if (window.XLSX && typeof window.XLSX.read === 'function') {
          var wb = window.XLSX.read(content, { type: 'array' });
          var ws = wb.Sheets[wb.SheetNames[0]];
          rowsAoa = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
          for (var r0 = 0; r0 < Math.min(8, rowsAoa.length); r0++) {
            var joined = rowsAoa[r0].join(' ');
            var mFg2 = joined.match(/Item\s*Code\s*:\s*([A-Za-z0-9\-]+)/i);
            if (mFg2 && !headerFg) headerFg = mFg2[1].trim();
            var mVer2 = joined.match(/Version\s*Name\s*:\s*([A-Za-z0-9\-_]+)/i);
            if (mVer2 && !headerVer) headerVer = mVer2[1].trim();
          }
        } else {
          alert('Unsupported file format. Please upload an EBS Extend BOM Details (.xls/.xlsx/.html) export.');
          return;
        }

        // Locate header row containing RM Code + Parent Code + Parent Name
        var hIdx = -1;
        var colMap = { rm: -1, qty: -1, pCode: -1, pName: -1, fg: -1, ver: -1 };
        for (var i = 0; i < Math.min(25, rowsAoa.length); i++) {
          var low = rowsAoa[i].map(function (x) { return String(x || '').trim().toLowerCase(); });
          var rmI = low.findIndex(function (x) { return x === 'rm code' || x === 'item code'; });
          var pcI = low.findIndex(function (x) { return x === 'parent code' || x === 'parent item code'; });
          var pnI = low.findIndex(function (x) { return x === 'parent name' || x === 'parent item name'; });
          if (rmI !== -1 && pcI !== -1) {
            hIdx = i;
            colMap.rm = rmI;
            colMap.pCode = pcI;
            colMap.pName = pnI;
            colMap.qty = low.findIndex(function (x) { return x === 'qty' || x === 'quantity' || x === 'bom qty'; });
            colMap.fg = low.findIndex(function (x) { return x === 'fg code' || x === 'fg item code'; });
            colMap.ver = low.findIndex(function (x) { return x === 'version' || x === 'version name'; });
            break;
          }
        }

        if (hIdx === -1) {
          alert('Could not find "RM Code" and "Parent Code" columns in the uploaded file.\nPlease export the EBS "Extend BOM Details" report with Parent Code & Parent Name columns.');
          return;
        }

        if (!headerFg && colMap.fg === -1) {
          var firstFg = _selectedFgs.size === 1 ? Array.from(_selectedFgs.keys())[0] : '';
          headerFg = prompt('Enter FG Item Code for this Extend BOM Details file:', firstFg) || '';
          headerFg = headerFg.trim();
        }
        if (!headerFg && colMap.fg === -1) {
          alert('FG Item Code is required to map Parent Code & Parent Name accurately.');
          return;
        }

        var grouped = {};
        var importedCount = 0;
        for (var r = hIdx + 1; r < rowsAoa.length; r++) {
          var row = rowsAoa[r];
          if (!row || !row.length) continue;
          var rm = String(row[colMap.rm] || '').trim();
          var pc = String(row[colMap.pCode] || '').trim();
          var pn = colMap.pName !== -1 ? String(row[colMap.pName] || '').trim() : '';
          if (!rm || !pc || !/^\d+$/.test(rm)) continue;
          var qRaw = colMap.qty !== -1 ? String(row[colMap.qty] || '').trim() : '0';
          if (qRaw.charAt(0) === '.') qRaw = '0' + qRaw;
          var qVal = parseFloat(qRaw);
          if (!isFinite(qVal)) qVal = 0;
          var fgVal = colMap.fg !== -1 ? String(row[colMap.fg] || '').trim() : headerFg;
          var verVal = colMap.ver !== -1 ? String(row[colMap.ver] || '').trim() : headerVer;
          if (!fgVal) continue;
          var key = verVal ? (fgVal + '|' + verVal.toUpperCase()) : fgVal;
          if (!grouped[key]) grouped[key] = {};
          if (!grouped[key][rm]) grouped[key][rm] = [];
          grouped[key][rm].push({ rmCode: rm, qty: qVal, parentCode: pc, parentName: pn });
          importedCount++;
        }

        if (!importedCount) {
          alert('No valid RM → Parent Code rows found in the uploaded file.');
          return;
        }

        Object.keys(grouped).forEach(function (k) {
          _importedExtendParents[k] = grouped[k];
          var baseFg = k.split('|')[0];
          if (!_importedExtendParents[baseFg]) _importedExtendParents[baseFg] = grouped[k];
        });
        _saveImportedExtendParents();
        alert('✅ Imported ' + importedCount + ' real EBS Parent Code/Name rows across ' + Object.keys(grouped).length + ' FG/Version(s). Refreshing table now...');
        if (_selectedFgs.size > 0) runComparison();
      } catch (err) {
        alert('Failed to parse Extend BOM Details file: ' + (err && err.message ? err.message : err));
      }
    };
    if (/\.xlsx$/i.test(file.name)) reader.readAsArrayBuffer(file);
    else reader.readAsText(file, 'utf-8');
  }

  function triggerExtendBomParentUpload() {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.xls,.xlsx,.html,.htm,.csv';
    inp.onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) parseExtendBomDetailsFile(f);
    };
    inp.click();
  }

  var VALUE_MATCH_TOLERANCE = 0.05; // BDT rounding tolerance (EBS RMCost is 2-decimal rounded)

  function aggregateBomWithStats(bom) {
    var map = new Map();
    var comps = (bom && Array.isArray(bom.Components)) ? bom.Components : [];
    var sourceTotalRmCount = (bom && bom.TotalRMCount != null && bom.TotalRMCount !== '' && isFinite(Number(bom.TotalRMCount)))
      ? Number(bom.TotalRMCount) : null;
    var sourceRmCost = (bom && bom.RMCost != null && bom.RMCost !== '' && isFinite(Number(bom.RMCost)))
      ? Number(bom.RMCost) : null;
    var validCount = 0;
    var invalidCount = 0;
    var zeroQtyCount = 0;
    var totalVal = 0;
    var calcQtyPriceVal = 0;
    var missingParentLines = 0;
    var usedParentIdx = new Set();
    var rawLines = [];

    for (var i = 0; i < comps.length; i++) {
      var c = comps[i];
      if (!c) { invalidCount++; continue; }
      var rmCode = String(c.RmCode || '').trim();
      if (!rmCode) { invalidCount++; continue; }
      var uom = normUom(c.UOM);
      var qty = parseFloat(c.Qty);
      if (!isFinite(qty)) qty = 0;
      if (Math.abs(qty) < 1e-12) zeroQtyCount++;
      var price = parseFloat(c.Price);
      if (!isFinite(price)) price = 0;
      var lineCalc = qty * price;
      calcQtyPriceVal += lineCalc;
      var val = (c.Value != null && c.Value !== '' && isFinite(parseFloat(c.Value))) ? parseFloat(c.Value) : lineCalc;
      totalVal += val;
      var cat = resolveLineItemSource(c, bom);
      var rmNameRaw = String(c.RmName || '').trim();
      if (isBlankOrPlaceholderName(rmNameRaw) || cat === 'Unspecified') {
        var mInfo = getItemMasterEntry(rmCode);
        if (isBlankOrPlaceholderName(rmNameRaw) && mInfo.name) rmNameRaw = mInfo.name;
        if (cat === 'Unspecified' && mInfo.source) cat = normCategory({ Source: mInfo.source });
      }
      var parentInfo = resolveLineParent(c, bom, usedParentIdx);
      if (parentInfo.missing) missingParentLines++;
      validCount++;
      var lineCopy = Object.assign({}, c);
      if (parentInfo.code) {
        lineCopy._resolvedParentCode = parentInfo.code;
        lineCopy._resolvedParentName = parentInfo.name;
      }
      rawLines.push(lineCopy);

      if (!map.has(rmCode)) {
        var qtyByUom = {};
        qtyByUom[uom] = qty;
        var pMap = new Map();
        if (parentInfo.code) pMap.set(parentInfo.code, parentInfo.name);
        map.set(rmCode, {
          rmCode: rmCode,
          rmName: rmNameRaw || ('RM #' + rmCode),
          uom: uom,
          uomsSet: new Set([uom]),
          qtyByUom: qtyByUom,
          parentMap: pMap,
          parentCode: parentInfo.code,
          parentName: parentInfo.name,
          category: cat,
          qty: qty,
          value: val,
          price: price,
          lineCount: 1,
          lines: [c]
        });
      } else {
        var agg = map.get(rmCode);
        agg.uomsSet.add(uom);
        agg.qtyByUom[uom] = (agg.qtyByUom[uom] || 0) + qty;
        if (agg.uom === uom) {
          agg.qty += qty;
        }
        if (parentInfo.code && !agg.parentMap.has(parentInfo.code)) {
          agg.parentMap.set(parentInfo.code, parentInfo.name);
          agg.parentCode = Array.from(agg.parentMap.keys()).join(', ');
          agg.parentName = Array.from(agg.parentMap.values()).join(' | ');
        }
        agg.value += val;
        if (!agg.price && price) agg.price = price;
        if (isBlankOrPlaceholderName(agg.rmName) && !isBlankOrPlaceholderName(rmNameRaw)) agg.rmName = rmNameRaw;
        if (agg.category === 'Unspecified' && cat !== 'Unspecified') agg.category = cat;
        agg.lineCount += 1;
        agg.lines.push(c);
      }
    }

    var multiLineRmCount = 0;
    var intraUomConflictCount = 0;
    map.forEach(function (agg) {
      if (agg.lineCount > 1) multiLineRmCount++;
      if (agg.uomsSet.size > 1) intraUomConflictCount++;
    });

    var isEmptyBaseline = Boolean(bom && bom.isEmptyBaseline);
    var isPrevSnapshot = Boolean(bom && bom.isPrevSnapshot);
    var sourceMismatch = (sourceTotalRmCount !== null && sourceTotalRmCount !== comps.length);
    var valueDiff = (sourceRmCost !== null && !isEmptyBaseline && !isPrevSnapshot) ? (totalVal - sourceRmCost) : null;
    var valueMismatch = (valueDiff !== null && Math.abs(valueDiff) > VALUE_MATCH_TOLERANCE);
    var missingBom = !bom;
    var hasDiscrepancy = Boolean(
      missingBom ||
      sourceMismatch ||
      valueMismatch ||
      invalidCount > 0 ||
      (!isEmptyBaseline && !isPrevSnapshot && comps.length === 0)
    );

    return {
      map: map,
      stats: {
        sourceTotalRmCount: sourceTotalRmCount,
        rawLineCount: comps.length,
        validLineCount: validCount,
        invalidLineCount: invalidCount,
        zeroQtyLineCount: zeroQtyCount,
        uniqueRmCount: map.size,
        multiLineRmCount: multiLineRmCount,
        dupExtraLineCount: Math.max(0, validCount - map.size),
        totalValue: totalVal,
        calcQtyPriceValue: calcQtyPriceVal,
        sourceRmCost: sourceRmCost,
        valueDiff: valueDiff,
        valueMismatch: valueMismatch,
        intraUomConflictCount: intraUomConflictCount,
        missingParentLines: missingParentLines,
        sourceMismatch: sourceMismatch,
        isFallback: Boolean(bom && bom._isFallback),
        sourceFile: (bom && bom._sourceFile) || '',
        sourceType: (bom && (bom._sourceType || bom.source)) || '',
        activeMonth: (bom && bom.ActiveMonth) || '',
        fetchedAt: (bom && bom.FetchedAt) || '',
        hasDiscrepancy: hasDiscrepancy,
        rawLines: rawLines
      }
    };
  }

  function aggregateBomByItemCode(bom) {
    return aggregateBomWithStats(bom).map;
  }

  // ── Comparison Engine ──────────────────────────────────────────────────────
  async function runComparison() {
    var btn = document.getElementById('mfgBtnCompare');
    if (_selectedFgs.size === 0) {
      alert('Please select at least 1 FG Item Code to compare.');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Comparing BOMs...';
    }

    _warnings = [];
    _allRows = [];
    _validationReport = [];
    _hasAnyDiscrepancy = false;
    _colFilters.matrix = {};
    _colFilters.comparison = {};
    _colFilters.unique = {};
    closeColFilterPopover();
    _activeKpiKey = '';
    var versionsCompared = new Set();
    var uomSet = new Set();
    var fgList = Array.from(_selectedFgs.values());

    try {
      for (var i = 0; i < fgList.length; i++) {
        var sel = fgList[i];
        var fgCode = String(sel.item.ItemCode).trim();
        var org = detectOrg(sel.item);

        var currBom = await loadBomForSource(fgCode, sel.currSource, sel.item, null);
        if (!currBom) {
          _warnings.push('Missing current EBS Extend BOM data for FG ' + fgCode + ' (' + (sel.item.ItemName || '') + ').');
          _hasAnyDiscrepancy = true;
        } else if (currBom._isFallback) {
          _warnings.push('FG ' + fgCode + ': loaded from RM_WHERE_USED_DATA fallback instead of dedicated EBS Extend BOM JSON.');
        }
        var prevBom = await loadBomForSource(fgCode, sel.prevSource, sel.item, currBom);
        if (!prevBom) {
          _warnings.push('Missing previous BOM data for FG ' + fgCode + '.');
        } else if (prevBom.isPrevSnapshot && !prevBom.foundInSnapshot) {
          _warnings.push('FG ' + fgCode + ' was not found in previous month snapshot (' + prevBom.Version + '); items appear as NEW ADDED.');
        }

        var currVerLabel = (currBom && currBom.Version) || (sel.item.Version || 'Standard');
        var prevVerLabel = (prevBom && prevBom.Version) || 'N/A';
        versionsCompared.add(fgCode + '::' + currVerLabel);
        if (prevBom && !prevBom.isEmptyBaseline) {
          versionsCompared.add(fgCode + '::' + prevVerLabel);
        }

        var prevRes = aggregateBomWithStats(prevBom);
        var currRes = aggregateBomWithStats(currBom);
        var prevMap = prevRes.map;
        var currMap = currRes.map;
        var pStats = prevRes.stats;
        var cStats = currRes.stats;

        if (cStats.sourceMismatch) {
          _warnings.push('DISCREPANCY on FG ' + fgCode + ' (' + currVerLabel + '): EBS source TotalRMCount (' + cStats.sourceTotalRmCount + ') != loaded Components (' + cStats.rawLineCount + ').');
          _hasAnyDiscrepancy = true;
        }
        if (cStats.valueMismatch) {
          _warnings.push('EXTEND RM VALUE MISMATCH on FG ' + fgCode + ' (' + currVerLabel + '): Dashboard Total (' + fmtValue(cStats.totalValue) + ') != EBS Extend RM Total Value (' + fmtValue(cStats.sourceRmCost) + '), diff = ' + fmtValue(cStats.valueDiff) + '.');
          _hasAnyDiscrepancy = true;
        }
        if (cStats.invalidLineCount > 0) {
          _warnings.push('DISCREPANCY on FG ' + fgCode + ' (' + currVerLabel + '): ' + cStats.invalidLineCount + ' BOM line(s) had empty/invalid RM Code.');
          _hasAnyDiscrepancy = true;
        }
        if (pStats.sourceMismatch) {
          _warnings.push('DISCREPANCY on FG ' + fgCode + ' Prev (' + prevVerLabel + '): source TotalRMCount (' + pStats.sourceTotalRmCount + ') != loaded Components (' + pStats.rawLineCount + ').');
          _hasAnyDiscrepancy = true;
        }
        if (pStats.valueMismatch) {
          _warnings.push('EXTEND RM VALUE MISMATCH on FG ' + fgCode + ' Prev (' + prevVerLabel + '): Dashboard Total (' + fmtValue(pStats.totalValue) + ') != EBS Extend RM Total Value (' + fmtValue(pStats.sourceRmCost) + '), diff = ' + fmtValue(pStats.valueDiff) + '.');
          _hasAnyDiscrepancy = true;
        }
        if (cStats.missingParentLines > 0) {
          _warnings.push('PARENT DATA PENDING on FG ' + fgCode + ' (' + currVerLabel + '): ' + cStats.missingParentLines + ' line(s) lack real EBS "Extend BOM Details" Parent Code/Name (FG Code is NOT substituted). Click "📥 Import Extend BOM Parents" to load exact EBS Parent mapping.');
        }
        if (cStats.hasDiscrepancy) {
          _hasAnyDiscrepancy = true;
        }

        var allItemCodes = new Set();
        prevMap.forEach(function (_, k) { allItemCodes.add(k); });
        currMap.forEach(function (_, k) { allItemCodes.add(k); });

        var fgRemovedCount = 0;
        var fgNewCount = 0;
        var fgIncCount = 0;
        var fgDecCount = 0;
        var fgUnchCount = 0;
        var fgUomChCount = 0;

        allItemCodes.forEach(function (rmCode) {
          var pAgg = prevMap.get(rmCode) || null;
          var cAgg = currMap.get(rmCode) || null;
          var pUom = pAgg ? pAgg.uom : '';
          var cUom = cAgg ? cAgg.uom : '';
          var uomConflict = Boolean(
            (pAgg && cAgg && pUom !== cUom) ||
            (pAgg && pAgg.uomsSet.size > 1) ||
            (cAgg && cAgg.uomsSet.size > 1)
          );
          var displayUom = cUom || pUom || 'N/A';
          uomSet.add(displayUom);
          if (pUom && pUom !== displayUom) uomSet.add(pUom);

          var prevQty = pAgg ? pAgg.qty : 0;
          var currQty = cAgg ? cAgg.qty : 0;
          var diff = null;
          var status = 'NO CHANGE';

          if (uomConflict) {
            status = 'UOM CHANGE';
            diff = null; // NEVER calculate qty diff across mismatched UOMs!
          } else if (!pAgg && cAgg && currQty > 1e-12) {
            status = 'NEW ADDED';
            diff = currQty;
          } else if (pAgg && !cAgg && prevQty > 1e-12) {
            status = 'REMOVED';
            diff = -prevQty;
          } else if (prevQty <= 1e-12 && currQty > 1e-12) {
            status = 'NEW ADDED';
            diff = currQty;
          } else if (prevQty > 1e-12 && currQty <= 1e-12) {
            status = 'REMOVED';
            diff = -prevQty;
          } else {
            diff = currQty - prevQty;
            if (diff > 1e-9) status = 'INCREASED';
            else if (diff < -1e-9) status = 'DECREASED';
            else status = 'NO CHANGE';
          }

          if (status === 'REMOVED') fgRemovedCount++;
          else if (status === 'NEW ADDED') fgNewCount++;
          else if (status === 'INCREASED') fgIncCount++;
          else if (status === 'DECREASED') fgDecCount++;
          else if (status === 'UOM CHANGE') fgUomChCount++;
          else fgUnchCount++;

          var desc = (cAgg && !isBlankOrPlaceholderName(cAgg.rmName)) ? cAgg.rmName
            : ((pAgg && !isBlankOrPlaceholderName(pAgg.rmName)) ? pAgg.rmName : '');
          var cat = (cAgg && cAgg.category !== 'Unspecified') ? cAgg.category
            : ((pAgg && pAgg.category !== 'Unspecified') ? pAgg.category : 'Unspecified');
          if (!desc || cat === 'Unspecified') {
            var masterFallback = getItemMasterEntry(rmCode);
            if (!desc && masterFallback.name) desc = masterFallback.name;
            if (cat === 'Unspecified' && masterFallback.source) cat = normCategory({ Source: masterFallback.source });
          }
          if (!desc) desc = 'RM #' + rmCode;
          var minorCat = resolveMinorCategory(rmCode, desc);

          var fgNameResolved = (currBom && currBom.ItemName) || sel.item.ItemName || fgCode;
          // NEVER substitute FG Code / FG Name as Parent Code / Parent Name!
          var pCodeVal = (cAgg && cAgg.parentCode) ? cAgg.parentCode : ((pAgg && pAgg.parentCode) ? pAgg.parentCode : '');
          var pNameVal = (cAgg && cAgg.parentName) ? cAgg.parentName : ((pAgg && pAgg.parentName) ? pAgg.parentName : '');

          _allRows.push({
            fgCode: fgCode,
            fgName: fgNameResolved,
            parentCode: pCodeVal,
            parentName: pNameVal,
            fgOrg: org,
            fgVersion: currVerLabel,
            prevVersion: prevVerLabel,
            itemCode: rmCode,
            itemDesc: desc,
            minorCategory: minorCat,
            category: cat,
            uom: displayUom,
            prevUom: pUom,
            currUom: cUom,
            uomConflict: uomConflict,
            prevQty: prevQty,
            currQty: currQty,
            qtyDiff: diff,
            status: status,
            prevValue: pAgg ? pAgg.value : 0,
            currValue: cAgg ? cAgg.value : 0,
            prevLines: pAgg ? pAgg.lines : [],
            currLines: cAgg ? cAgg.lines : [],
            prevLineCount: pAgg ? pAgg.lineCount : 0,
            currLineCount: cAgg ? cAgg.lineCount : 0,
            currQtyByUom: cAgg ? cAgg.qtyByUom : null,
            prevQtyByUom: pAgg ? pAgg.qtyByUom : null,
            inCurrBom: Boolean(cAgg),
            inPrevBom: Boolean(pAgg),
            hasPrevBaseline: Boolean(prevBom && !prevBom.isEmptyBaseline)
          });
        });

        _validationReport.push({
          fgCode: fgCode,
          fgName: (currBom && currBom.ItemName) || sel.item.ItemName || fgCode,
          currVersion: currVerLabel,
          prevVersion: prevVerLabel,
          hasPrevBaseline: Boolean(prevBom && !prevBom.isEmptyBaseline),
          currSourceFile: cStats.sourceFile,
          currSourceType: cStats.sourceType,
          currActiveMonth: cStats.activeMonth,
          currFetchedAt: cStats.fetchedAt,
          sourceTotalRmCount: cStats.sourceTotalRmCount,
          rawLoadedCount: cStats.rawLineCount,
          validLineCount: cStats.validLineCount,
          invalidLineCount: cStats.invalidLineCount,
          uniqueActiveCount: cStats.uniqueRmCount,
          multiLineRmCount: cStats.multiLineRmCount,
          dupExtraLineCount: cStats.dupExtraLineCount,
          currTotalValue: cStats.totalValue,
          currCalcQtyPriceValue: cStats.calcQtyPriceValue,
          sourceRmCost: cStats.sourceRmCost,
          currValueDiff: cStats.valueDiff,
          currValueMismatch: cStats.valueMismatch,
          prevTotalValue: pStats.totalValue,
          prevSourceRmCost: pStats.sourceRmCost,
          prevValueMismatch: pStats.valueMismatch,
          prevRawLoadedCount: pStats.rawLineCount,
          prevUniqueCount: pStats.uniqueRmCount,
          unionMasterCount: allItemCodes.size,
          removedCount: fgRemovedCount,
          newAddedCount: fgNewCount,
          increasedCount: fgIncCount,
          decreasedCount: fgDecCount,
          unchangedCount: fgUnchCount,
          uomChangeCount: fgUomChCount,
          hasDiscrepancy: cStats.hasDiscrepancy || pStats.sourceMismatch || pStats.valueMismatch,
          isFallback: cStats.isFallback,
          rawCurrLines: cStats.rawLines,
          rawPrevLines: pStats.rawLines
        });
      }

      _availableUoms = Array.from(uomSet).filter(Boolean).sort();
      buildUniqueConsolidatedRows();
      buildMatrixData();
      computeKpis(versionsCompared.size);
      populateDynamicFilterDropdowns();
      _page = 1;
      applyFiltersAndRender();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⚖️ Compare BOM';
      }
    }
  }

  /**
   * Consolidates Unique Item Codes across selected FGs.
   * CRITICAL RULE: NEVER sums quantities with different UOMs together!
   * Groups strictly by (itemCode, uom).
   */
  function buildUniqueConsolidatedRows() {
    var byKey = new Map();
    var fgCountByItem = new Map();

    for (var i = 0; i < _allRows.length; i++) {
      var r = _allRows[i];
      if (!fgCountByItem.has(r.itemCode)) fgCountByItem.set(r.itemCode, new Set());
      fgCountByItem.get(r.itemCode).add(r.fgCode);

      var key = r.itemCode + '||' + r.uom;
      if (!byKey.has(key)) {
        byKey.set(key, {
          itemCode: r.itemCode,
          itemDesc: r.itemDesc,
          minorCategory: r.minorCategory || resolveMinorCategory(r.itemCode, r.itemDesc),
          parentMap: new Map(),
          category: r.category,
          uom: r.uom,
          fgSet: new Set(),
          versionSet: new Set(),
          breakdown: [],
          totalCurrQty: 0,
          totalPrevQty: 0,
          hasUomConflict: false
        });
      }
      var u = byKey.get(key);
      if (r.parentCode) {
        String(r.parentCode).split(',').forEach(function (pc, idx) {
          var codeT = pc.trim();
          var namesArr = String(r.parentName || '').split('|');
          var nameT = (namesArr[idx] || namesArr[0] || codeT).trim();
          if (codeT && !u.parentMap.has(codeT)) u.parentMap.set(codeT, nameT);
        });
      }
      u.fgSet.add(r.fgCode);
      u.versionSet.add(r.fgVersion);
      if (r.uomConflict) u.hasUomConflict = true;
      u.totalCurrQty += r.currQty;
      u.totalPrevQty += r.prevQty;
      u.breakdown.push({
        fgCode: r.fgCode,
        fgVersion: r.fgVersion,
        prevQty: r.prevQty,
        currQty: r.currQty,
        qtyDiff: r.qtyDiff,
        status: r.status
      });
    }

    _uniqueRows = Array.from(byKey.values()).map(function (u) {
      var uParents = Array.from(u.parentMap.entries()).map(function (kv) { return { code: kv[0], name: kv[1] }; });
      return {
        itemCode: u.itemCode,
        itemDesc: u.itemDesc,
        minorCategory: u.minorCategory || resolveMinorCategory(u.itemCode, u.itemDesc),
        parents: uParents,
        parentCode: uParents.map(function (p) { return p.code; }).join(', '),
        parentName: uParents.map(function (p) { return p.name; }).join(' | '),
        category: u.category,
        uom: u.uom,
        fgCount: u.fgSet.size,
        allUomFgCount: fgCountByItem.get(u.itemCode).size,
        versions: Array.from(u.versionSet).join(', '),
        breakdown: u.breakdown,
        breakdownText: u.breakdown.map(function (b) {
          return b.fgCode + ' (' + b.fgVersion + '): ' + fmtQty(b.currQty) + ' ' + u.uom;
        }).join(' | '),
        totalCurrQty: u.totalCurrQty,
        totalPrevQty: u.totalPrevQty,
        totalDiff: u.hasUomConflict ? null : (u.totalCurrQty - u.totalPrevQty),
        hasUomConflict: u.hasUomConflict,
        isCommon: u.fgSet.size > 1
      };
    });

    // Attach item FG usage count back to _allRows for Unique/Duplicate filtering
    for (var j = 0; j < _allRows.length; j++) {
      var row = _allRows[j];
      row.fgUsageCount = fgCountByItem.get(row.itemCode) ? fgCountByItem.get(row.itemCode).size : 1;
    }
  }

  /**
   * Builds the 4-tier Matrix Compare table dataset:
   *   SL. No. | Item Code | Item Name | UOM | Import/Local | FG Code (Model Name / Ver / Qty) | ...
   * Guarantees 100% union of all unique Item Codes across all selected FGs.
   */
  function buildMatrixData() {
    var colMap = new Map();
    var valByFg = new Map();
    for (var vr = 0; vr < _validationReport.length; vr++) {
      valByFg.set(_validationReport[vr].fgCode, _validationReport[vr]);
    }
    var fgList = Array.from(_selectedFgs.values());
    for (var f = 0; f < fgList.length; f++) {
      var fgCode = String(fgList[f].item.ItemCode).trim();
      var vInfo = valByFg.get(fgCode) || null;
      colMap.set(fgCode, {
        fgCode: fgCode,
        fgName: (vInfo && vInfo.fgName) || fgList[f].item.ItemName || fgCode,
        version: (vInfo && vInfo.currVersion) || (fgList[f].item.Version || 'Standard'),
        prevVersion: (vInfo && vInfo.prevVersion) || '',
        hasPrevBaseline: Boolean(vInfo && vInfo.hasPrevBaseline),
        activeItemCount: 0,
        masterItemCount: 0,
        rawSourceCount: vInfo ? vInfo.sourceTotalRmCount : null,
        rawLoadedCount: vInfo ? vInfo.rawLoadedCount : 0,
        multiLineRmCount: vInfo ? vInfo.multiLineRmCount : 0,
        dupExtraLineCount: vInfo ? vInfo.dupExtraLineCount : 0,
        removedCount: vInfo ? vInfo.removedCount : 0,
        invalidLineCount: vInfo ? vInfo.invalidLineCount : 0,
        currTotalValue: vInfo ? vInfo.currTotalValue : 0,
        sourceRmCost: vInfo ? vInfo.sourceRmCost : null,
        currValueDiff: vInfo ? vInfo.currValueDiff : null,
        currValueMismatch: Boolean(vInfo && vInfo.currValueMismatch),
        prevTotalValue: vInfo ? vInfo.prevTotalValue : 0,
        prevSourceRmCost: vInfo ? vInfo.prevSourceRmCost : null,
        hasDiscrepancy: Boolean(vInfo && vInfo.hasDiscrepancy)
      });
    }

    var rowMap = new Map();
    for (var i = 0; i < _allRows.length; i++) {
      var r = _allRows[i];
      if (colMap.has(r.fgCode)) {
        var colInfo = colMap.get(r.fgCode);
        if (r.fgVersion) colInfo.version = r.fgVersion;
        if (r.fgName && (!colInfo.fgName || colInfo.fgName === r.fgCode)) colInfo.fgName = r.fgName;
        colInfo.masterItemCount += 1;
        if (r.inCurrBom) colInfo.activeItemCount += 1;
      }
      if (!rowMap.has(r.itemCode)) {
        rowMap.set(r.itemCode, {
          itemCode: r.itemCode,
          itemName: r.itemDesc,
          minorCategory: r.minorCategory || resolveMinorCategory(r.itemCode, r.itemDesc),
          parentMap: new Map(),
          parentCode: '',
          parentName: '',
          uom: r.uom,
          category: r.category,
          cells: {},
          statuses: new Set(),
          versions: new Set(),
          uoms: new Set([r.uom]),
          fgCount: 0,
          maxCurrLineCount: 0,
          totalCurrLineCount: 0,
          hasDiffAcrossFgs: false,
          hasUomMismatch: false
        });
      }
      var mx = rowMap.get(r.itemCode);
      if (r.parentCode) {
        String(r.parentCode).split(',').forEach(function (pc, idx) {
          var codeT = pc.trim();
          var namesArr = String(r.parentName || '').split('|');
          var nameT = (namesArr[idx] || namesArr[0] || codeT).trim();
          if (codeT && !mx.parentMap.has(codeT)) mx.parentMap.set(codeT, nameT);
        });
      }
      if ((!mx.itemName || mx.itemName.indexOf('RM #') === 0) && r.itemDesc) {
        mx.itemName = r.itemDesc;
        mx.minorCategory = resolveMinorCategory(r.itemCode, r.itemDesc);
      }
      if (mx.category === 'Unspecified' && r.category !== 'Unspecified') mx.category = r.category;
      mx.uoms.add(r.uom);
      if (r.prevUom) mx.uoms.add(r.prevUom);
      mx.statuses.add(r.status);
      mx.versions.add(r.fgVersion);
      if (r.prevVersion) mx.versions.add(r.prevVersion);
      if (r.currLineCount > mx.maxCurrLineCount) mx.maxCurrLineCount = r.currLineCount;
      mx.totalCurrLineCount += (r.currLineCount || 0);
      mx.cells[r.fgCode] = {
        currQty: r.currQty,
        prevQty: r.prevQty,
        qtyDiff: r.qtyDiff,
        uom: r.uom,
        prevUom: r.prevUom,
        currUom: r.currUom,
        status: r.status,
        uomConflict: r.uomConflict,
        inCurrBom: r.inCurrBom,
        inPrevBom: r.inPrevBom,
        currLineCount: r.currLineCount || 0,
        prevLineCount: r.prevLineCount || 0,
        currLines: r.currLines || [],
        prevLines: r.prevLines || [],
        rawRow: r
      };
    }

    _matrixCols = Array.from(colMap.values());
    _matrixRows = Array.from(rowMap.values()).map(function (mx) {
      var allVals = [];
      var fgCount = 0;
      for (var c = 0; c < _matrixCols.length; c++) {
        var cell = mx.cells[_matrixCols[c].fgCode];
        var val = (cell && isFinite(cell.currQty)) ? cell.currQty : 0;
        allVals.push(val);
        if (cell && (cell.currQty > 1e-12 || cell.uomConflict)) {
          fgCount++;
        }
      }
      mx.parents = Array.from(mx.parentMap.entries()).map(function (kv) { return { code: kv[0], name: kv[1] }; });
      mx.parentCode = mx.parents.map(function (p) { return p.code; }).join(', ');
      mx.parentName = mx.parents.map(function (p) { return p.name; }).join(' | ');
      mx.fgCount = fgCount;
      mx.hasUomMismatch = mx.uoms.size > 1;
      if (allVals.length > 1) {
        var first = allVals[0];
        for (var p = 1; p < allVals.length; p++) {
          if (Math.abs(allVals[p] - first) > 1e-9) { mx.hasDiffAcrossFgs = true; break; }
        }
      }
      return mx;
    });
  }

  function computeKpis(versionsCount) {
    var uniqueCodes = new Set();
    var local = 0, imp = 0, nw = 0, rem = 0, inc = 0, dec = 0, unch = 0, uomCh = 0;
    for (var i = 0; i < _allRows.length; i++) {
      var r = _allRows[i];
      uniqueCodes.add(r.itemCode);
      if (r.category === 'Local') local++;
      else if (r.category === 'Import') imp++;
      if (r.status === 'NEW ADDED') nw++;
      else if (r.status === 'REMOVED') rem++;
      else if (r.status === 'INCREASED') inc++;
      else if (r.status === 'DECREASED') dec++;
      else if (r.status === 'UOM CHANGE') uomCh++;
      else unch++;
    }
    _kpis = {
      selectedFg: _selectedFgs.size,
      versionsCompared: versionsCount,
      totalRecords: _allRows.length,
      uniqueCodes: uniqueCodes.size,
      local: local,
      imp: imp,
      newAdded: nw,
      removed: rem,
      increased: inc,
      decreased: dec,
      unchanged: unch,
      uomChange: uomCh
    };
  }

  // ── Filtering & Sorting ────────────────────────────────────────────────────
  function applyFiltersAndRender() {
    var q = (_filters.search || '').trim().toLowerCase();
    var uom = _filters.uom;
    var cat = _filters.category;
    var st = _filters.status;
    var uniq = _filters.uniqueMode;
    var fg = _filters.fg;
    var ver = _filters.version;

    _filteredRows = _allRows.filter(function (r) {
      if (uom !== 'ALL' && r.uom !== uom && r.prevUom !== uom) return false;
      if (cat !== 'ALL' && r.category !== cat) return false;
      if (st !== 'ALL' && r.status !== st) return false;
      if (uniq === 'UNIQUE' && r.fgUsageCount !== 1) return false;
      if (uniq === 'COMMON' && r.fgUsageCount < 2) return false;
      if (fg !== 'ALL' && r.fgCode !== fg) return false;
      if (ver !== 'ALL' && r.fgVersion !== ver && r.prevVersion !== ver) return false;
      if (q) {
        var hay = (r.itemCode + ' ' + r.itemDesc + ' ' + (r.minorCategory || '') + ' ' + (r.parentCode || '') + ' ' + (r.parentName || '') + ' ' + r.fgCode + ' ' + r.fgName).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    // Save base-filtered arrays (before Excel column header filters) for cascading filter popovers
    _baseFilteredRows = _filteredRows.slice();
    _filteredRows = _baseFilteredRows.filter(function (r) { return matchesColFilters(r, 'comparison'); });

    // Sort comparison rows
    var sCol = _sort.col;
    var sMul = _sort.dir === 'asc' ? 1 : -1;
    _filteredRows.sort(function (a, b) {
      if (_groupByFg && sCol !== 'fgCode') {
        var fgCmp = a.fgCode.localeCompare(b.fgCode);
        if (fgCmp !== 0) return fgCmp;
      }
      var va = a[sCol], vb = b[sCol];
      if (typeof va === 'number' || typeof vb === 'number') {
        var na = va == null ? -1e18 : Number(va);
        var nb = vb == null ? -1e18 : Number(vb);
        if (na !== nb) return (na - nb) * sMul;
      } else {
        var cmp = String(va || '').localeCompare(String(vb || ''));
        if (cmp !== 0) return cmp * sMul;
      }
      return a.itemCode.localeCompare(b.itemCode);
    });

    // Filter unique consolidated rows
    _filteredUniqueRows = _uniqueRows.filter(function (u) {
      if (uom !== 'ALL' && u.uom !== uom) return false;
      if (cat !== 'ALL' && u.category !== cat) return false;
      if (uniq === 'UNIQUE' && u.fgCount !== 1) return false;
      if (uniq === 'COMMON' && u.fgCount < 2) return false;
      if (fg !== 'ALL' && !u.breakdown.some(function (b) { return b.fgCode === fg; })) return false;
      if (ver !== 'ALL' && !u.breakdown.some(function (b) { return b.fgVersion === ver; })) return false;
      if (st !== 'ALL' && !u.breakdown.some(function (b) { return b.status === st; })) return false;
      if (q) {
        var h = (u.itemCode + ' ' + u.itemDesc + ' ' + (u.minorCategory || '') + ' ' + (u.parentCode || '') + ' ' + (u.parentName || '') + ' ' + u.breakdownText).toLowerCase();
        if (h.indexOf(q) === -1) return false;
      }
      return true;
    });

    _baseFilteredUniqueRows = _filteredUniqueRows.slice();
    _filteredUniqueRows = _baseFilteredUniqueRows.filter(function (u) { return matchesColFilters(u, 'unique'); });

    var uCol = _uniqueSort.col;
    var uMul = _uniqueSort.dir === 'asc' ? 1 : -1;
    _filteredUniqueRows.sort(function (a, b) {
      var va = a[uCol], vb = b[uCol];
      if (typeof va === 'number' || typeof vb === 'number') {
        return ((Number(va) || 0) - (Number(vb) || 0)) * uMul;
      }
      return String(va || '').localeCompare(String(vb || '')) * uMul;
    });

    // Filter 3-tier Matrix Compare rows
    _filteredMatrixRows = _matrixRows.filter(function (mx) {
      if (uom !== 'ALL' && !mx.uoms.has(uom)) return false;
      if (cat !== 'ALL' && mx.category !== cat) return false;
      if (st !== 'ALL' && !mx.statuses.has(st)) return false;
      if (uniq === 'UNIQUE' && mx.fgCount !== 1) return false;
      if (uniq === 'COMMON' && mx.fgCount < 2) return false;
      if (fg !== 'ALL') {
        var fCell = mx.cells[fg];
        if (!fCell || (fCell.currQty <= 1e-12 && fCell.prevQty <= 1e-12)) return false;
      }
      if (ver !== 'ALL' && !mx.versions.has(ver)) return false;
      if (q) {
        var mHay = (mx.itemCode + ' ' + mx.itemName + ' ' + (mx.minorCategory || '') + ' ' + (mx.parentCode || '') + ' ' + (mx.parentName || '') + ' ' + mx.category + ' ' + mx.uom).toLowerCase();
        if (mHay.indexOf(q) === -1) return false;
      }
      return true;
    });

    _baseFilteredMatrixRows = _filteredMatrixRows.slice();
    _filteredMatrixRows = _baseFilteredMatrixRows.filter(function (mx) { return matchesColFilters(mx, 'matrix'); });

    var mCol = _matrixSort.col;
    var mMul = _matrixSort.dir === 'asc' ? 1 : -1;
    _filteredMatrixRows.sort(function (a, b) {
      var va = a[mCol], vb = b[mCol];
      if (mCol.indexOf('FG:') === 0) {
        var fk = mCol.slice(3);
        var na = a.cells[fk] ? (Number(a.cells[fk].currQty) || 0) : 0;
        var nb = b.cells[fk] ? (Number(b.cells[fk].currQty) || 0) : 0;
        if (na !== nb) return (na - nb) * mMul;
        return String(a.itemCode || '').localeCompare(String(b.itemCode || ''), undefined, { numeric: true });
      }
      var cmp = String(va || '').localeCompare(String(vb || ''), undefined, { numeric: true });
      if (cmp !== 0) return cmp * mMul;
      return String(a.itemCode || '').localeCompare(String(b.itemCode || ''), undefined, { numeric: true });
    });

    renderWarnings();
    renderKpiCards();
    renderResultsTable();
  }

  // ── UI Rendering ───────────────────────────────────────────────────────────
  function renderShell() {
    var root = document.getElementById('viewMultiFgCompare');
    if (!root || root.dataset.mfgRendered === '1') return;
    root.dataset.mfgRendered = '1';

    root.innerHTML =
      '<div class="mfg-shell">' +
        '<div class="mfg-hero">' +
          '<div class="mfg-hero-left">' +
            '<div class="mfg-hero-title"><span>🧮</span> Multi-FG BOM Version Comparison &amp; Item Analysis</div>' +
            '<div class="mfg-hero-sub">Compare multiple FG models &amp; BOM versions side-by-side — New Added, Removed, Increased, Decreased, UOM Change, Local/Import &amp; Unique Consolidated Analysis</div>' +
          '</div>' +
          '<div class="mfg-source-status-card" id="mfgSourceStatusCard" title="Checking BOM data source...">' +
            '<div class="mfg-source-status-top">' +
              '<span class="mfg-source-dot"></span>' +
              '<span class="mfg-source-title" id="mfgSourceStatusTitle">Source: Checking...</span>' +
              '<span class="mfg-source-tag" id="mfgSourceStatusTag">NOT Live EBS</span>' +
            '</div>' +
            '<div class="mfg-source-sub" id="mfgSourceStatusSub">Loading sync metadata...</div>' +
          '</div>' +
          '<div class="mfg-hero-badges">' +
            '<span class="mfg-pill" id="mfgCatalogBadge">📦 Loading catalog...</span>' +
            '<span class="mfg-pill" id="mfgPrevMonthBadge">🕒 Snapshot: loading...</span>' +
          '</div>' +
        '</div>' +

        '<!-- FG & Version Selection Panel -->' +
        '<div class="mfg-panel">' +
          '<div class="mfg-panel-head">' +
            '<div class="mfg-panel-title"><span>1.</span> Select Multiple FG Models &amp; BOM Versions</div>' +
            '<div class="mfg-row">' +
              '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgBtnBulkPaste">📋 Paste FG Codes</button>' +
              '<button type="button" class="mfg-btn mfg-btn-sm mfg-btn-danger" id="mfgBtnClearAllFg">✕ Clear All</button>' +
            '</div>' +
          '</div>' +
          '<div class="mfg-selector-grid">' +
            '<div class="mfg-subbox">' +
              '<div class="mfg-row">' +
                '<input type="text" class="mfg-input" id="mfgFgSearchInput" placeholder="Search FG Code or Model Name..." style="flex:1; min-width:160px;">' +
                '<select class="mfg-select" id="mfgOrgFilterSel">' +
                  '<option value="ALL">All Org</option>' +
                  '<option value="RAC">RAC</option>' +
                  '<option value="CAC">CAC</option>' +
                  '<option value="VRF">VRF</option>' +
                '</select>' +
                '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgBtnSelectAllVis">Select Visible</button>' +
              '</div>' +
              '<div class="mfg-fg-list" id="mfgFgPickerList"></div>' +
            '</div>' +
            '<div class="mfg-subbox">' +
              '<div class="mfg-row" style="justify-content:space-between;">' +
                '<strong style="font-size:12px;">Selected FGs &amp; Version Mapping (<span id="mfgSelCount">0</span>)</strong>' +
                '<span style="font-size:11px; color:var(--mfg-text-dim);">Pick Previous &amp; Current BOM version per FG</span>' +
              '</div>' +
              '<div class="mfg-selected-list" id="mfgSelectedFgList">' +
                '<div class="mfg-empty" style="padding:26px;">Select 1 or more FG Item Codes from the left panel to begin.</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="mfg-summary-strip">' +
            '<div id="mfgSelectionSummary">No FG selected yet.</div>' +
            '<div class="mfg-row">' +
              '<button type="button" class="mfg-btn" id="mfgBtnResetFilters">↺ Reset Filters</button>' +
              '<button type="button" class="mfg-btn mfg-btn-primary" id="mfgBtnCompare">⚖️ Compare BOM</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div id="mfgWarningsArea"></div>' +

        '<!-- 12 Interactive Summary KPI Cards -->' +
        '<div class="mfg-kpi-grid" id="mfgKpiGrid"></div>' +

        '<!-- Dynamic Filters + View Tabs + Export Bar + Table -->' +
        '<div class="mfg-panel mfg-table-panel" id="mfgTablePanel">' +
          '<div class="mfg-ft-topbar" id="mfgFullTableTopBar" style="display:none;">' +
            '<div class="mfg-ft-left">' +
              '<span class="mfg-ft-title">📋 Full BOM Table View</span>' +
              '<span class="mfg-ft-pill" id="mfgFtViewBadge">Matrix Compare</span>' +
              '<span class="mfg-ft-pill mfg-ft-meta" id="mfgFtMetaBadge"></span>' +
              '<span class="mfg-ft-pill mfg-ft-err" id="mfgFtErrBadge" style="display:none;">❌ Discrepancy</span>' +
            '</div>' +
            '<div class="mfg-ft-right">' +
              '<div class="mfg-ft-seg" role="group" aria-label="Full Table Layout Mode">' +
                '<button type="button" class="mfg-ft-seg-btn is-active" data-ft-mode="scroll" id="mfgFtModeScroll" title="Full-Screen scroll view with frozen header &amp; column drag">📜 Full Screen</button>' +
                '<button type="button" class="mfg-ft-seg-btn" data-ft-mode="a4" id="mfgFtModeA4" title="A4 multi-page layout (1 page wide, auto page breaks, frozen header)">📄 A4 Layout</button>' +
                '<button type="button" class="mfg-ft-seg-btn" data-ft-mode="page" id="mfgFtModePage" title="Fit entire table on 1 screen (zero horizontal &amp; vertical scroll)">⊡ Fit 1 Page</button>' +
                '<button type="button" class="mfg-ft-seg-btn" data-ft-mode="width" id="mfgFtModeWidth" title="Fit all columns horizontally (vertical scroll only)">↔ Fit Width</button>' +
              '</div>' +
              '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgBtnA4Orient" style="display:none;" title="Toggle A4 Landscape / Portrait">▭ Landscape</button>' +
              '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgBtnManageCols" title="Hide or restore columns before printing/exporting">🗂 Columns</button>' +
              '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgBtnFtImportParents" title="Import Oracle EBS Extend BOM Details (.xls/.xlsx/.html) with real Parent Code &amp; Parent Name">📥 EBS Parents</button>' +
              '<div class="mfg-ft-zoom-grp">' +
                '<button type="button" class="mfg-btn mfg-btn-sm mfg-ft-zoom-btn" id="mfgBtnZoomOut" title="Zoom out">−</button>' +
                '<span class="mfg-ft-zoom-lbl" id="mfgFtZoomBadge">A4</span>' +
                '<button type="button" class="mfg-btn mfg-btn-sm mfg-ft-zoom-btn" id="mfgBtnZoomIn" title="Zoom in">+</button>' +
              '</div>' +
              '<input type="text" class="mfg-input mfg-ft-search" id="mfgFullTableSearch" placeholder="Quick search code, parent, description...">' +
              '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgBtnResetWidths" title="Reset all dragged column widths to default">↺ Widths</button>' +
              '<button type="button" class="mfg-btn mfg-btn-print mfg-btn-sm" id="mfgBtnFullPrint" title="Open A4 Print Preview with selected columns &amp; repeated headers">🖨 Print A4</button>' +
              '<button type="button" class="mfg-btn mfg-btn-success mfg-btn-sm" id="mfgBtnFullExport">⬇ Excel</button>' +
              '<button type="button" class="mfg-btn mfg-btn-sm mfg-btn-exit-full" id="mfgBtnFullExit" title="Back to Dashboard (Esc)">✕ Exit</button>' +
            '</div>' +
          '</div>' +
          '<div class="mfg-hidden-cols-bar" id="mfgHiddenColsBar" style="display:none;"></div>' +
          '<div class="mfg-toolbar">' +
            '<div class="mfg-view-tabs">' +
              '<button type="button" class="mfg-view-tab active" data-mfg-view="matrix" id="mfgTabMatrix">📋 Matrix Compare (FG × Qty)</button>' +
              '<button type="button" class="mfg-view-tab" data-mfg-view="comparison" id="mfgTabComparison">📊 Detailed Diff (Prev vs Curr)</button>' +
              '<button type="button" class="mfg-view-tab" data-mfg-view="unique" id="mfgTabUnique">🧩 Unique Item Consolidated</button>' +
            '</div>' +
            '<div class="mfg-row">' +
              '<label style="font-size:11.5px; display:inline-flex; align-items:center; gap:5px; cursor:pointer; font-weight:700;">' +
                '<input type="checkbox" id="mfgChkGroupByFg" checked> Group by FG (Diff)' +
              '</label>' +
              '<select class="mfg-select" id="mfgExportMenuSel" style="font-size:11.5px; font-weight:700;">' +
                '<option value="matrix">📥 Export Matrix Format (5-Tier Excel)</option>' +
                '<option value="all">Export All Detailed Comparison</option>' +
                '<option value="filtered">Export Filtered Results</option>' +
                '<option value="fgwise">Export FG-wise BOM Comparison</option>' +
                '<option value="unique">Export Unique Item Analysis</option>' +
                '<option value="uom">Export UOM Category-wise Report</option>' +
                '<option value="new">Export New Added Items</option>' +
                '<option value="removed">Export Removed Items</option>' +
                '<option value="qtychange">Export Increased / Decreased Items</option>' +
                '<option value="rawlines">Export Raw EBS Extend BOM Lines (All Lines)</option>' +
              '</select>' +
              '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgBtnImportExtendParents" title="Upload Oracle EBS Extend BOM Details (.xls/.xlsx/.html) to load true Parent Code &amp; Parent Name per RM line">📥 Import EBS Parents</button>' +
              '<button type="button" class="mfg-btn mfg-btn-success mfg-btn-sm" id="mfgBtnExportNow">⬇ Download</button>' +
              '<button type="button" class="mfg-btn mfg-btn-print mfg-btn-sm" id="mfgBtnPrintTable" title="Print currently displayed/filtered table (A4 Landscape / Save PDF)">🖨 Print</button>' +
              '<button type="button" class="mfg-btn mfg-btn-sm mfg-btn-exit-full" id="mfgBtnExitFullTop" style="display:none;" title="Exit Full Table View (Esc)">✕ Exit Full Table</button>' +
            '</div>' +
          '</div>' +

          '<div class="mfg-filter-grid" style="margin-bottom:12px;">' +
            '<div class="mfg-field"><label>Search Item / Desc</label><input type="text" class="mfg-input" id="mfgFltSearch" placeholder="Code or description..."></div>' +
            '<div class="mfg-field"><label>UOM (Dynamic)</label><select class="mfg-select" id="mfgFltUom"><option value="ALL">All UOM</option></select></div>' +
            '<div class="mfg-field"><label>Item Category</label><select class="mfg-select" id="mfgFltCat"><option value="ALL">All Categories</option><option value="Local">Local Item</option><option value="Import">Import Item</option><option value="In-House (SFG)">In-House (SFG)</option><option value="In-House (FG)">In-House (FG)</option><option value="Unspecified">Unspecified</option></select></div>' +
            '<div class="mfg-field"><label>Change Status</label><select class="mfg-select" id="mfgFltStatus"><option value="ALL">All Status</option><option value="NEW ADDED">NEW ADDED</option><option value="REMOVED">REMOVED</option><option value="INCREASED">INCREASED</option><option value="DECREASED">DECREASED</option><option value="NO CHANGE">NO CHANGE</option><option value="UOM CHANGE">UOM CHANGE</option></select></div>' +
            '<div class="mfg-field"><label>Unique / Common</label><select class="mfg-select" id="mfgFltUnique"><option value="ALL">All Items</option><option value="UNIQUE">Unique Item Codes Only</option><option value="COMMON">Common / Multi-FG Only</option></select></div>' +
            '<div class="mfg-field"><label>FG Filter</label><select class="mfg-select" id="mfgFltFg"><option value="ALL">All Selected FG</option></select></div>' +
            '<div class="mfg-field"><label>Version Filter</label><select class="mfg-select" id="mfgFltVer"><option value="ALL">All Versions</option></select></div>' +
          '</div>' +

          '<div id="mfgCoverageStrip"></div>' +

          '<div class="mfg-table-wrap" id="mfgTableWrap">' +
            '<div class="mfg-empty">Select FG models &amp; versions above, then click <strong>⚖️ Compare BOM</strong> to view live item-wise analysis.</div>' +
          '</div>' +

          '<div class="mfg-pagination" id="mfgPaginationBar"></div>' +
        '</div>' +
      '</div>';

    bindShellEvents();
  }

  function bindShellEvents() {
    var searchTimer = null;
    document.getElementById('mfgFgSearchInput').addEventListener('input', function (e) {
      clearTimeout(searchTimer);
      var val = e.target.value;
      searchTimer = setTimeout(function () {
        _fgSearch = val;
        _fgRenderLimit = 120;
        renderFgPickerList();
      }, 150);
    });
    document.getElementById('mfgOrgFilterSel').addEventListener('change', function (e) {
      _orgFilter = e.target.value;
      _fgRenderLimit = 120;
      renderFgPickerList();
    });
    document.getElementById('mfgBtnSelectAllVis').onclick = function () {
      var list = getFilteredCatalog().slice(0, 60);
      if (list.length === 0) return;
      for (var i = 0; i < list.length; i++) {
        addSelectedFg(String(list[i].ItemCode).trim());
      }
      renderFgPickerList();
      renderSelectedFgTable();
    };
    document.getElementById('mfgBtnClearAllFg').onclick = function () {
      _selectedFgs.clear();
      renderFgPickerList();
      renderSelectedFgTable();
      if (_allRows.length > 0 || _matrixCols.length > 0 || _kpis !== null) {
        clearComparisonResults();
      }
    };
    document.getElementById('mfgBtnBulkPaste').onclick = function () {
      var raw = prompt('Paste FG Item Codes (comma, space, or newline separated):');
      if (!raw) return;
      var tokens = raw.split(/[\s,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
      var added = 0, missing = [];
      for (var i = 0; i < tokens.length; i++) {
        if (_catalogByCode.has(tokens[i])) {
          addSelectedFg(tokens[i]);
          added++;
        } else {
          missing.push(tokens[i]);
        }
      }
      renderFgPickerList();
      renderSelectedFgTable();
      if (missing.length) {
        alert('Added ' + added + ' FG(s). Not found in active catalog: ' + missing.slice(0, 10).join(', '));
      }
    };
    document.getElementById('mfgBtnCompare').onclick = runComparison;
    document.getElementById('mfgBtnResetFilters').onclick = function () {
      _filters = { search: '', uom: 'ALL', category: 'ALL', status: 'ALL', uniqueMode: 'ALL', fg: 'ALL', version: 'ALL' };
      _colFilters.matrix = {};
      _colFilters.comparison = {};
      _colFilters.unique = {};
      closeColFilterPopover();
      _activeKpiKey = '';
      syncFilterInputsFromState();
      _page = 1;
      applyFiltersAndRender();
    };

    document.getElementById('mfgTabMatrix').onclick = function () {
      _viewMode = 'matrix';
      activateViewTabButton('matrix');
      _page = 1;
      renderResultsTable();
    };
    document.getElementById('mfgTabComparison').onclick = function () {
      _viewMode = 'comparison';
      activateViewTabButton('comparison');
      _page = 1;
      renderResultsTable();
    };
    document.getElementById('mfgTabUnique').onclick = function () {
      _viewMode = 'unique';
      activateViewTabButton('unique');
      _page = 1;
      renderResultsTable();
    };
    document.getElementById('mfgChkGroupByFg').addEventListener('change', function (e) {
      _groupByFg = e.target.checked;
      applyFiltersAndRender();
    });
    document.getElementById('mfgBtnExportNow').onclick = function () {
      var mode = document.getElementById('mfgExportMenuSel').value || 'filtered';
      exportReport(mode);
    };
    document.getElementById('mfgBtnPrintTable').onclick = function () {
      printCurrentTable();
    };
    var exitTopBtn = document.getElementById('mfgBtnExitFullTop');
    if (exitTopBtn) {
      exitTopBtn.onclick = function () { setFullTableMode(false); };
    }
    var ftExitBtn = document.getElementById('mfgBtnFullExit');
    if (ftExitBtn) ftExitBtn.onclick = function () { setFullTableMode(false); };
    var ftExportBtn = document.getElementById('mfgBtnFullExport');
    if (ftExportBtn) {
      ftExportBtn.onclick = function () {
        var mode = _viewMode === 'matrix' ? 'matrix' : (_viewMode === 'unique' ? 'unique' : 'filtered');
        exportReport(mode);
      };
    }
    var impParentsBtn = document.getElementById('mfgBtnImportExtendParents');
    if (impParentsBtn) impParentsBtn.onclick = triggerExtendBomParentUpload;
    var ftImpParentsBtn = document.getElementById('mfgBtnFtImportParents');
    if (ftImpParentsBtn) ftImpParentsBtn.onclick = triggerExtendBomParentUpload;
    var ftResetWBtn = document.getElementById('mfgBtnResetWidths');
    if (ftResetWBtn) {
      ftResetWBtn.onclick = function () { resetColWidths(_viewMode); };
    }
    var ftPrintBtn = document.getElementById('mfgBtnFullPrint');
    if (ftPrintBtn) {
      ftPrintBtn.onclick = function () { printCurrentTable({ respectHidden: true, a4Orientation: _a4Orientation }); };
    }
    var ftOrientBtn = document.getElementById('mfgBtnA4Orient');
    if (ftOrientBtn) {
      ftOrientBtn.onclick = function () {
        _a4Orientation = _a4Orientation === 'landscape' ? 'portrait' : 'landscape';
        ftOrientBtn.textContent = _a4Orientation === 'landscape' ? '▭ Landscape' : '▯ Portrait';
        if (_fullTableFitMode !== 'a4') setFullTableFitMode('a4');
        else applyFullTableFitScale();
      };
    }
    var ftColsBtn = document.getElementById('mfgBtnManageCols');
    if (ftColsBtn) {
      ftColsBtn.onclick = function (e) {
        e.stopPropagation();
        openColManagerPopover(ftColsBtn);
      };
    }
    ['mfgFtModeA4', 'mfgFtModePage', 'mfgFtModeWidth', 'mfgFtModeScroll'].forEach(function (btnId) {
      var b = document.getElementById(btnId);
      if (b) {
        b.onclick = function () { setFullTableFitMode(b.dataset.ftMode || 'a4'); };
      }
    });
    var zOutBtn = document.getElementById('mfgBtnZoomOut');
    if (zOutBtn) {
      zOutBtn.onclick = function () {
        var next = Math.max(0.05, Number((_lastFitScale - 0.1).toFixed(2)));
        _fullTableManualZoom = next;
        applyFullTableFitScale();
      };
    }
    var zInBtn = document.getElementById('mfgBtnZoomIn');
    if (zInBtn) {
      zInBtn.onclick = function () {
        var next = Math.min(1.5, Number((_lastFitScale + 0.1).toFixed(2)));
        _fullTableManualZoom = next;
        applyFullTableFitScale();
      };
    }
    var ftSearchEl = document.getElementById('mfgFullTableSearch');
    var ftSearchTimer = null;
    if (ftSearchEl) {
      ftSearchEl.addEventListener('input', function (e) {
        clearTimeout(ftSearchTimer);
        var val = e.target.value;
        var mainS = document.getElementById('mfgFltSearch');
        if (mainS && mainS.value !== val) mainS.value = val;
        ftSearchTimer = setTimeout(function () {
          _filters.search = val;
          _page = 1;
          applyFiltersAndRender();
        }, 140);
      });
    }

    var fltTimer = null;
    document.getElementById('mfgFltSearch').addEventListener('input', function (e) {
      clearTimeout(fltTimer);
      var v = e.target.value;
      fltTimer = setTimeout(function () {
        _filters.search = v;
        var ftS = document.getElementById('mfgFullTableSearch');
        if (ftS && ftS.value !== v) ftS.value = v;
        _page = 1;
        applyFiltersAndRender();
      }, 160);
    });
    ['mfgFltUom', 'mfgFltCat', 'mfgFltStatus', 'mfgFltUnique', 'mfgFltFg', 'mfgFltVer'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', function () {
        _filters.uom = document.getElementById('mfgFltUom').value;
        _filters.category = document.getElementById('mfgFltCat').value;
        _filters.status = document.getElementById('mfgFltStatus').value;
        _filters.uniqueMode = document.getElementById('mfgFltUnique').value;
        _filters.fg = document.getElementById('mfgFltFg').value;
        _filters.version = document.getElementById('mfgFltVer').value;
        _activeKpiKey = '';
        _page = 1;
        applyFiltersAndRender();
      });
    });
  }

  function syncFilterInputsFromState() {
    document.getElementById('mfgFltSearch').value = _filters.search;
    var ftS = document.getElementById('mfgFullTableSearch');
    if (ftS) ftS.value = _filters.search;
    document.getElementById('mfgFltUom').value = _filters.uom;
    document.getElementById('mfgFltCat').value = _filters.category;
    document.getElementById('mfgFltStatus').value = _filters.status;
    document.getElementById('mfgFltUnique').value = _filters.uniqueMode;
    document.getElementById('mfgFltFg').value = _filters.fg;
    document.getElementById('mfgFltVer').value = _filters.version;
  }

  function getFilteredCatalog() {
    var q = (_fgSearch || '').trim().toLowerCase();
    return _catalog.filter(function (it) {
      if (!it || !it.ItemCode) return false;
      if (_orgFilter !== 'ALL' && detectOrg(it) !== _orgFilter) return false;
      if (q) {
        var hay = (it.ItemCode + ' ' + (it.ItemName || '') + ' ' + (it.Version || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function clearComparisonResults() {
    _allRows = [];
    _filteredRows = [];
    _uniqueRows = [];
    _filteredUniqueRows = [];
    _matrixCols = [];
    _matrixRows = [];
    _filteredMatrixRows = [];
    _availableUoms = [];
    _warnings = [];
    _validationReport = [];
    _hasAnyDiscrepancy = false;
    _kpis = null;
    _activeKpiKey = '';
    _colFilters.matrix = {};
    _colFilters.comparison = {};
    _colFilters.unique = {};
    closeColFilterPopover();
    _page = 1;
    _filters.fg = 'ALL';
    _filters.version = 'ALL';
    _filters.uom = 'ALL';
    populateDynamicFilterDropdowns();
    renderWarnings();
    renderKpiCards();
    renderResultsTable();
  }

  function removeSelectedFg(code) {
    var target = String(code || '').trim();
    if (!target) return;
    var removed = _selectedFgs.delete(target);
    if (!removed) {
      _selectedFgs.forEach(function (_, k) {
        if (String(k || '').trim() === target) {
          _selectedFgs.delete(k);
          removed = true;
        }
      });
    }
    if (!removed) return;
    if (_filters.fg === target) _filters.fg = 'ALL';
    renderFgPickerList();
    renderSelectedFgTable();
    if (_allRows.length > 0 || _matrixCols.length > 0 || _kpis !== null) {
      if (_selectedFgs.size === 0) {
        clearComparisonResults();
      } else {
        runComparison();
      }
    }
  }

  function addSelectedFg(code) {
    code = String(code || '').trim();
    if (!code || _selectedFgs.has(code)) return;
    var item = _catalogByCode.get(code);
    if (!item) return;
    _selectedFgs.set(code, {
      item: item,
      prevSource: '__PREV_MONTH__',
      currSource: '__ACTIVE__'
    });
  }

  function renderFgPickerList() {
    var box = document.getElementById('mfgFgPickerList');
    if (!box) return;
    var list = getFilteredCatalog();
    if (!list.length) {
      box.innerHTML = '<div class="mfg-empty">No matching FG models found.</div>';
      return;
    }
    var slice = list.slice(0, _fgRenderLimit);
    var html = slice.map(function (it) {
      var code = String(it.ItemCode).trim();
      var checked = _selectedFgs.has(code);
      var org = detectOrg(it);
      var orgCls = org === 'CAC' ? 'mfg-org-cac' : (org === 'VRF' ? 'mfg-org-vrf' : 'mfg-org-rac');
      var verTxt = it.Version ? ('v: ' + it.Version) : 'No ver';
      return '<div class="mfg-fg-item ' + (checked ? 'selected' : '') + '" data-fg-code="' + esc(code) + '">' +
        '<input type="checkbox" ' + (checked ? 'checked' : '') + ' style="margin-top:2px; pointer-events:none;">' +
        '<div style="min-width:0; flex:1;">' +
          '<div><span class="mfg-org-tag ' + orgCls + '">' + esc(org) + '</span><span class="mfg-fg-code">' + esc(code) + '</span> <span style="font-size:10.5px;color:var(--mfg-text-dim);">• ' + esc(verTxt) + '</span></div>' +
          '<div class="mfg-fg-meta">' + esc(it.ItemName || '') + '</div>' +
        '</div>' +
      '</div>';
    }).join('');
    if (list.length > _fgRenderLimit) {
      html += '<div style="padding:8px; text-align:center;"><button type="button" class="mfg-btn mfg-btn-sm" id="mfgBtnLoadMoreFg">Load more (' + (list.length - _fgRenderLimit) + ' remaining)</button></div>';
    }
    box.innerHTML = html;

    box.querySelectorAll('.mfg-fg-item').forEach(function (el) {
      el.onclick = function () {
        var c = el.dataset.fgCode;
        if (_selectedFgs.has(c)) _selectedFgs.delete(c);
        else addSelectedFg(c);
        renderFgPickerList();
        renderSelectedFgTable();
      };
    });
    var moreBtn = document.getElementById('mfgBtnLoadMoreFg');
    if (moreBtn) {
      moreBtn.onclick = function () {
        _fgRenderLimit += 150;
        renderFgPickerList();
      };
    }
  }

  function renderSelectedFgTable() {
    var box = document.getElementById('mfgSelectedFgList');
    var cnt = document.getElementById('mfgSelCount');
    var sum = document.getElementById('mfgSelectionSummary');
    if (cnt) cnt.textContent = String(_selectedFgs.size);
    if (!box) return;

    if (_selectedFgs.size === 0) {
      box.innerHTML = '<div class="mfg-empty" style="padding:26px;">Select 1 or more FG Item Codes from the left panel to begin.</div>';
      if (sum) sum.textContent = 'No FG selected yet.';
      return;
    }

    var rows = Array.from(_selectedFgs.values()).map(function (sel) {
      var code = String(sel.item.ItemCode).trim();
      var opts = getVersionOptionsForFg(code);
      var prevOptionsHtml = opts.prevOpts.map(function (o) {
        return '<option value="' + esc(o.value) + '" ' + (sel.prevSource === o.value ? 'selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('');
      var currOptionsHtml = opts.currOpts.map(function (o) {
        return '<option value="' + esc(o.value) + '" ' + (sel.currSource === o.value ? 'selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('');
      var prevSelObj = opts.prevOpts.find(function (o) { return o.value === sel.prevSource; });
      var currSelObj = opts.currOpts.find(function (o) { return o.value === sel.currSource; });
      return '<tr>' +
        '<td class="mfg-sel-fg-cell"><div class="mfg-fg-code">' + esc(code) + '</div><div class="mfg-fg-meta">' + esc(sel.item.ItemName || '') + '</div></td>' +
        '<td><select data-ver-role="prev" data-fg="' + esc(code) + '" title="' + esc(prevSelObj ? prevSelObj.label : '') + '">' + prevOptionsHtml + '</select></td>' +
        '<td><select data-ver-role="curr" data-fg="' + esc(code) + '" title="' + esc(currSelObj ? currSelObj.label : '') + '">' + currOptionsHtml + '</select></td>' +
        '<td><button type="button" class="mfg-btn mfg-btn-sm mfg-btn-danger" data-rm-fg="' + esc(code) + '" title="Remove">✕</button></td>' +
      '</tr>';
    }).join('');

    box.innerHTML = '<table class="mfg-sel-table"><thead><tr><th>FG Code &amp; Model Name</th><th>Previous BOM Version</th><th>Current BOM Version</th><th>Action</th></tr></thead><tbody>' + rows + '</tbody></table>';

    box.querySelectorAll('select[data-ver-role]').forEach(function (selEl) {
      selEl.onchange = function () {
        var fg = selEl.dataset.fg;
        var entry = _selectedFgs.get(fg);
        if (!entry) return;
        if (selEl.dataset.verRole === 'prev') entry.prevSource = selEl.value;
        else entry.currSource = selEl.value;
        var opt = selEl.options[selEl.selectedIndex];
        selEl.title = opt ? opt.text : '';
      };
    });
    box.querySelectorAll('button[data-rm-fg]').forEach(function (btn) {
      btn.onclick = function (e) {
        e.preventDefault();
        e.stopPropagation();
        removeSelectedFg(btn.dataset.rmFg);
      };
    });

    if (sum) {
      var names = Array.from(_selectedFgs.keys()).slice(0, 6).join(', ');
      if (_selectedFgs.size > 6) names += ' +' + (_selectedFgs.size - 6) + ' more';
      sum.innerHTML = '<strong>' + _selectedFgs.size + ' FG selected:</strong> ' + esc(names);
    }
  }

  function renderWarnings() {
    var box = document.getElementById('mfgWarningsArea');
    if (!box) return;
    if (!_warnings.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="mfg-warn"><strong>⚠️ Data Warnings:</strong> ' + _warnings.map(esc).join(' • ') + '</div>';
  }

  function renderKpiCards() {
    var grid = document.getElementById('mfgKpiGrid');
    if (!grid) return;
    if (!_kpis) { grid.innerHTML = ''; return; }

    var cards = [
      { key: 'ALL_FG',    label: 'Total Selected FG',       val: _kpis.selectedFg,       color: '#3b82f6' },
      { key: 'VERSIONS',  label: 'BOM Versions Compared',   val: _kpis.versionsCompared, color: '#6366f1' },
      { key: 'RECORDS',   label: 'Total BOM Item Records',  val: _kpis.totalRecords,     color: '#0284c7' },
      { key: 'UNIQUE',    label: 'Unique Item Codes',       val: _kpis.uniqueCodes,      color: '#14b8a6' },
      { key: 'LOCAL',     label: 'Local Items',             val: _kpis.local,            color: '#0d9488' },
      { key: 'IMPORT',    label: 'Import Items',            val: _kpis.imp,              color: '#818cf8' },
      { key: 'NEW',       label: 'New Added Items',         val: _kpis.newAdded,         color: '#10b981' },
      { key: 'REMOVED',   label: 'Removed Items',           val: _kpis.removed,          color: '#ef4444' },
      { key: 'INCREASED', label: 'Increased Qty Items',     val: _kpis.increased,        color: '#f59e0b' },
      { key: 'DECREASED', label: 'Decreased Qty Items',     val: _kpis.decreased,        color: '#38bdf8' },
      { key: 'UNCHANGED', label: 'Unchanged Items',         val: _kpis.unchanged,        color: '#64748b' },
      { key: 'UOM',       label: 'UOM Changes',             val: _kpis.uomChange,        color: '#a855f7' }
    ];

    grid.innerHTML = cards.map(function (c) {
      var active = _activeKpiKey === c.key ? 'active' : '';
      return '<button type="button" class="mfg-kpi-card ' + active + '" data-kpi-key="' + c.key + '" style="--mfg-kpi-color:' + c.color + ';">' +
        '<div class="mfg-kpi-label">' + esc(c.label) + '</div>' +
        '<div class="mfg-kpi-val">' + c.val.toLocaleString('en-US') + '</div>' +
      '</button>';
    }).join('');

    grid.querySelectorAll('.mfg-kpi-card').forEach(function (btn) {
      btn.onclick = function () {
        var k = btn.dataset.kpiKey;
        if (_activeKpiKey === k) {
          _activeKpiKey = '';
          _filters.category = 'ALL';
          _filters.status = 'ALL';
          _filters.uniqueMode = 'ALL';
        } else {
          _activeKpiKey = k;
          _filters.category = 'ALL';
          _filters.status = 'ALL';
          _filters.uniqueMode = 'ALL';
          if (k === 'UNIQUE') { _viewMode = 'unique'; activateViewTabButton('unique'); }
          else if (k === 'LOCAL') _filters.category = 'Local';
          else if (k === 'IMPORT') _filters.category = 'Import';
          else if (k === 'NEW') _filters.status = 'NEW ADDED';
          else if (k === 'REMOVED') _filters.status = 'REMOVED';
          else if (k === 'INCREASED') _filters.status = 'INCREASED';
          else if (k === 'DECREASED') _filters.status = 'DECREASED';
          else if (k === 'UNCHANGED') _filters.status = 'NO CHANGE';
          else if (k === 'UOM') _filters.status = 'UOM CHANGE';
        }
        syncFilterInputsFromState();
        _page = 1;
        applyFiltersAndRender();
      };
    });
  }

  function activateViewTabButton(mode) {
    closeColFilterPopover();
    var m = document.getElementById('mfgTabMatrix');
    var c = document.getElementById('mfgTabComparison');
    var u = document.getElementById('mfgTabUnique');
    if (m) m.classList.toggle('active', mode === 'matrix');
    if (c) c.classList.toggle('active', mode === 'comparison');
    if (u) u.classList.toggle('active', mode === 'unique');
  }

  function populateDynamicFilterDropdowns() {
    var uomSel = document.getElementById('mfgFltUom');
    var fgSel = document.getElementById('mfgFltFg');
    var verSel = document.getElementById('mfgFltVer');
    if (uomSel) {
      uomSel.innerHTML = '<option value="ALL">All UOM (' + _availableUoms.length + ')</option>' +
        _availableUoms.map(function (u) { return '<option value="' + esc(u) + '">' + esc(u) + '</option>'; }).join('');
      if (_filters.uom !== 'ALL' && _availableUoms.indexOf(_filters.uom) === -1) _filters.uom = 'ALL';
      uomSel.value = _filters.uom;
    }
    if (fgSel) {
      var fgs = Array.from(_selectedFgs.keys());
      fgSel.innerHTML = '<option value="ALL">All Selected FG (' + fgs.length + ')</option>' +
        fgs.map(function (f) { return '<option value="' + esc(f) + '">' + esc(f) + '</option>'; }).join('');
      if (_filters.fg !== 'ALL' && fgs.indexOf(_filters.fg) === -1) _filters.fg = 'ALL';
      fgSel.value = _filters.fg;
    }
    if (verSel) {
      var vers = new Set();
      _allRows.forEach(function (r) { if (r.fgVersion) vers.add(r.fgVersion); if (r.prevVersion) vers.add(r.prevVersion); });
      var vArr = Array.from(vers).sort();
      verSel.innerHTML = '<option value="ALL">All Versions (' + vArr.length + ')</option>' +
        vArr.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; }).join('');
      if (_filters.version !== 'ALL' && vArr.indexOf(_filters.version) === -1) _filters.version = 'ALL';
      verSel.value = _filters.version;
    }
  }

  function statusBadgeHtml(st) {
    var cls = st === 'NEW ADDED' ? 'mfg-st-new'
      : st === 'REMOVED' ? 'mfg-st-removed'
      : st === 'INCREASED' ? 'mfg-st-increased'
      : st === 'DECREASED' ? 'mfg-st-decreased'
      : st === 'UOM CHANGE' ? 'mfg-st-uom'
      : 'mfg-st-unchanged';
    return '<span class="mfg-badge ' + cls + '">' + esc(st) + '</span>';
  }

  function catBadgeHtml(cat) {
    if (cat === 'Local') return '<span class="mfg-badge mfg-cat-local">LOCAL</span>';
    if (cat === 'Import') return '<span class="mfg-badge mfg-cat-import">IMPORT</span>';
    if (cat === 'In-House (SFG)' || cat === 'In-House (FG)') return '<span class="mfg-badge mfg-cat-sfg">' + esc(cat.toUpperCase()) + '</span>';
    return '<span class="mfg-badge mfg-st-unchanged">' + esc(cat) + '</span>';
  }

  function sortIndicator(col, state) {
    if (state.col !== col) return ' <span style="opacity:0.35;">⇅</span>';
    return state.dir === 'asc' ? ' ▲' : ' ▼';
  }

  // ── Excel-Style Column Header Filters ──────────────────────────────────────
  function isNumericColKey(colKey) {
    return colKey.indexOf('FG:') === 0 || colKey === 'prevQty' || colKey === 'currQty' || colKey === 'qtyDiff' || colKey === 'totalCurrQty' || colKey === 'fgCount';
  }

  function getColFilterValue(row, colKey, viewMode) {
    if (!row) return '';
    if (viewMode === 'matrix') {
      if (colKey.indexOf('FG:') === 0) {
        var fk = colKey.slice(3);
        var cell = row.cells && row.cells[fk];
        if (!cell || (cell.currQty <= 1e-12 && !cell.uomConflict)) return '0';
        if (cell.uomConflict || row.hasUomMismatch) return fmtQty(cell.currQty) + ' ' + cell.uom;
        return fmtQty(cell.currQty);
      }
      if (colKey === 'minorCategory') return row.minorCategory || 'GENERAL / OTHERS';
      if (colKey === 'parentCode') return String(row.parentCode || '');
      if (colKey === 'parentName') return String(row.parentName || '');
      if (colKey === 'itemCode') return String(row.itemCode || '');
      if (colKey === 'itemName') return String(row.itemName || '');
      if (colKey === 'uom') return row.hasUomMismatch ? Array.from(row.uoms).join('/') : String(row.uom || '');
      if (colKey === 'category') return String(row.category || 'Unspecified');
      return String(row[colKey] || '');
    }
    if (viewMode === 'unique') {
      if (colKey === 'minorCategory') return row.minorCategory || 'GENERAL / OTHERS';
      if (colKey === 'parentCode') return String(row.parentCode || '');
      if (colKey === 'parentName') return String(row.parentName || '');
      if (colKey === 'fgCount') return String(row.fgCount) + ' FG';
      if (colKey === 'totalCurrQty') return fmtQty(row.totalCurrQty);
      return String(row[colKey] == null ? '' : row[colKey]);
    }
    // comparison
    if (colKey === 'minorCategory') return row.minorCategory || 'GENERAL / OTHERS';
    if (colKey === 'parentCode') return String(row.parentCode || '');
    if (colKey === 'parentName') return String(row.parentName || '');
    if (colKey === 'prevQty') return fmtQty(row.prevQty);
    if (colKey === 'currQty') return fmtQty(row.currQty);
    if (colKey === 'qtyDiff') return row.uomConflict ? (row.prevUom + ' -> ' + row.currUom) : (row.qtyDiff == null ? '0' : fmtQty(row.qtyDiff));
    return String(row[colKey] == null ? '' : row[colKey]);
  }

  function getColNumericValue(row, colKey, viewMode) {
    if (!row) return 0;
    if (viewMode === 'matrix' && colKey.indexOf('FG:') === 0) {
      var cell = row.cells && row.cells[colKey.slice(3)];
      return cell && isFinite(cell.currQty) ? Number(cell.currQty) : 0;
    }
    var raw = row[colKey];
    return isFinite(Number(raw)) ? Number(raw) : 0;
  }

  function matchesColFilters(row, viewMode, skipColKey) {
    var map = _colFilters[viewMode] || {};
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var ck = keys[i];
      if (skipColKey && ck === skipColKey) continue;
      var f = map[ck];
      if (!f) continue;
      if (f.mode === 'nonzero') {
        if (Math.abs(getColNumericValue(row, ck, viewMode)) <= 1e-12) return false;
      } else if (f.mode === 'zero') {
        if (Math.abs(getColNumericValue(row, ck, viewMode)) > 1e-12) return false;
      } else if (f.values instanceof Set) {
        var val = getColFilterValue(row, ck, viewMode);
        if (!f.values.has(val)) return false;
      }
    }
    return true;
  }

  function getActiveColFilterKeys(viewMode) {
    var map = _colFilters[viewMode] || {};
    return Object.keys(map).filter(function (k) {
      var f = map[k];
      return Boolean(f && (f.mode === 'nonzero' || f.mode === 'zero' || (f.values instanceof Set)));
    });
  }

  function thFilterBtnHtml(colKey, label, viewMode) {
    var map = _colFilters[viewMode] || {};
    var active = Boolean(map[colKey] && (map[colKey].mode === 'nonzero' || map[colKey].mode === 'zero' || map[colKey].values instanceof Set));
    return '<button type="button" class="mfg-th-filter-btn' + (active ? ' is-active' : '') + '" data-colfilter="' + esc(colKey) + '" data-collabel="' + esc(label) + '" title="Filter ' + esc(label) + (active ? ' (active)' : '') + '" aria-label="Filter ' + esc(label) + '">' +
      '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M1.5 2.5h13l-5 5.8v4.2l-3 1.5V8.3l-5-5.8z"/></svg>' +
    '</button>';
  }

  function closeColFilterPopover() {
    var existing = document.getElementById('mfgColFilterPopover');
    if (existing) existing.remove();
    document.removeEventListener('mousedown', _onDocMouseDownColFilter, true);
    document.removeEventListener('keydown', _onDocKeyDownColFilter, true);
  }

  function _onDocMouseDownColFilter(e) {
    var pop = document.getElementById('mfgColFilterPopover');
    if (!pop) return;
    if (pop.contains(e.target)) return;
    if (e.target && e.target.closest && e.target.closest('.mfg-th-filter-btn')) return;
    closeColFilterPopover();
  }

  function _onDocKeyDownColFilter(e) {
    if (e.key === 'Escape') closeColFilterPopover();
  }

  function openColFilterPopover(anchorEl, colKey, colLabel, viewMode) {
    var existing = document.getElementById('mfgColFilterPopover');
    if (existing && existing.dataset.colkey === colKey && existing.dataset.view === viewMode) {
      closeColFilterPopover();
      return;
    }
    closeColFilterPopover();

    var baseRows = viewMode === 'matrix' ? _baseFilteredMatrixRows
      : (viewMode === 'unique' ? _baseFilteredUniqueRows : _baseFilteredRows);
    var counts = new Map();
    for (var i = 0; i < baseRows.length; i++) {
      var r = baseRows[i];
      if (!matchesColFilters(r, viewMode, colKey)) continue;
      var v = getColFilterValue(r, colKey, viewMode);
      counts.set(v, (counts.get(v) || 0) + 1);
    }

    var isNum = isNumericColKey(colKey);
    var allVals = Array.from(counts.keys()).sort(function (a, b) {
      if (isNum) {
        var na = parseFloat(String(a).replace(/,/g, ''));
        var nb = parseFloat(String(b).replace(/,/g, ''));
        if (isFinite(na) && isFinite(nb) && na !== nb) return na - nb;
      }
      return String(a).localeCompare(String(b), undefined, { numeric: true });
    });

    var current = (_colFilters[viewMode] && _colFilters[viewMode][colKey]) || null;
    var draftMode = (current && current.mode) ? current.mode : 'values';
    var draftSelected = (current && current.values instanceof Set) ? new Set(current.values) : new Set(allVals);
    var sortState = viewMode === 'matrix' ? _matrixSort : (viewMode === 'unique' ? _uniqueSort : _sort);
    var searchTerm = '';

    var pop = document.createElement('div');
    pop.id = 'mfgColFilterPopover';
    pop.className = 'mfg-cf-popover';
    pop.dataset.colkey = colKey;
    pop.dataset.view = viewMode;
    pop.innerHTML =
      '<div class="mfg-cf-head">' +
        '<span class="mfg-cf-head-title">Filter: ' + esc(colLabel) + '</span>' +
        '<button type="button" class="mfg-cf-close" id="mfgCfCloseBtn" title="Close">✕</button>' +
      '</div>' +
      '<div class="mfg-cf-body">' +
        '<div class="mfg-cf-sort-row">' +
          '<button type="button" class="mfg-cf-sort-btn' + (sortState.col === colKey && sortState.dir === 'asc' ? ' is-active' : '') + '" id="mfgCfSortAsc">' + (isNum ? '↑ Low → High' : '↑ A → Z') + '</button>' +
          '<button type="button" class="mfg-cf-sort-btn' + (sortState.col === colKey && sortState.dir === 'desc' ? ' is-active' : '') + '" id="mfgCfSortDesc">' + (isNum ? '↓ High → Low' : '↓ Z → A') + '</button>' +
        '</div>' +
        (isNum ? (
          '<div class="mfg-cf-quick-row">' +
            '<button type="button" class="mfg-cf-quick-btn' + (draftMode === 'values' ? ' is-active' : '') + '" data-cf-mode="values">All / List</button>' +
            '<button type="button" class="mfg-cf-quick-btn' + (draftMode === 'nonzero' ? ' is-active' : '') + '" data-cf-mode="nonzero">&gt; 0 Only</button>' +
            '<button type="button" class="mfg-cf-quick-btn' + (draftMode === 'zero' ? ' is-active' : '') + '" data-cf-mode="zero">= 0 Only</button>' +
          '</div>'
        ) : '') +
        '<input type="text" class="mfg-cf-search" id="mfgCfSearch" placeholder="Search ' + esc(colLabel) + '..." autocomplete="off">' +
        '<div class="mfg-cf-links">' +
          '<div><button type="button" id="mfgCfSelAll">Select All</button> • <button type="button" id="mfgCfClrAll">Clear</button></div>' +
          '<span id="mfgCfCountInfo"></span>' +
        '</div>' +
        '<div class="mfg-cf-list" id="mfgCfList"></div>' +
      '</div>' +
      '<div class="mfg-cf-foot">' +
        '<button type="button" class="mfg-cf-foot-btn" id="mfgCfClearCol">Clear Filter</button>' +
        '<button type="button" class="mfg-cf-foot-btn primary" id="mfgCfApply">Apply</button>' +
      '</div>';

    document.body.appendChild(pop);

    // Position cleanly under anchor header button (clamped within viewport)
    var rect = anchorEl.getBoundingClientRect();
    var popW = 280;
    var left = rect.left;
    if (left + popW > window.innerWidth - 10) left = Math.max(10, window.innerWidth - popW - 10);
    if (left < 10) left = 10;
    var top = rect.bottom + 6;
    if (top + 380 > window.innerHeight - 10 && rect.top > 320) {
      top = Math.max(10, rect.top - 380);
    }
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';

    function getVisibleVals() {
      var q = searchTerm.trim().toLowerCase();
      if (!q) return allVals;
      return allVals.filter(function (v) { return String(v).toLowerCase().indexOf(q) !== -1; });
    }

    function updateList() {
      var listEl = document.getElementById('mfgCfList');
      var infoEl = document.getElementById('mfgCfCountInfo');
      if (!listEl) return;
      var vis = getVisibleVals();
      if (infoEl) infoEl.textContent = draftSelected.size + ' / ' + allVals.length + ' selected';
      if (!vis.length) {
        listEl.innerHTML = '<div style="padding:14px;text-align:center;color:var(--mfg-text-dim);font-size:11px;">No matching values</div>';
        return;
      }
      var maxRender = 250;
      var slice = vis.slice(0, maxRender);
      var html = slice.map(function (v, idx) {
        var checked = draftSelected.has(v) ? 'checked' : '';
        var display = v === '' ? '(Blank)' : v;
        return '<label class="mfg-cf-opt" title="' + esc(display) + '">' +
          '<span class="mfg-cf-opt-left"><input type="checkbox" data-cf-idx="' + idx + '" ' + checked + '><span class="mfg-cf-opt-text">' + esc(display) + '</span></span>' +
          '<span class="mfg-cf-opt-cnt">' + (counts.get(v) || 0) + '</span>' +
        '</label>';
      }).join('');
      if (vis.length > maxRender) {
        html += '<div style="padding:5px 8px;text-align:center;font-size:10.5px;color:var(--mfg-text-dim);">Showing ' + maxRender + ' of ' + vis.length + ' — refine search above</div>';
      }
      listEl.innerHTML = html;
      listEl.querySelectorAll('input[data-cf-idx]').forEach(function (chk) {
        chk.onchange = function () {
          var val = slice[Number(chk.dataset.cfIdx)];
          draftMode = 'values';
          pop.querySelectorAll('[data-cf-mode]').forEach(function (b) { b.classList.toggle('is-active', b.dataset.cfMode === 'values'); });
          if (chk.checked) draftSelected.add(val);
          else draftSelected.delete(val);
          if (infoEl) infoEl.textContent = draftSelected.size + ' / ' + allVals.length + ' selected';
        };
      });
    }

    updateList();

    var searchEl = document.getElementById('mfgCfSearch');
    if (searchEl) {
      searchEl.focus();
      searchEl.oninput = function (e) {
        searchTerm = e.target.value || '';
        // When typing in search, make it easy to apply just the matching items if user hits Enter
        updateList();
      };
      searchEl.onkeydown = function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (searchTerm.trim()) {
            draftMode = 'values';
            draftSelected = new Set(getVisibleVals());
          }
          document.getElementById('mfgCfApply').click();
        }
      };
    }

    pop.querySelectorAll('[data-cf-mode]').forEach(function (btn) {
      btn.onclick = function () {
        draftMode = btn.dataset.cfMode;
        pop.querySelectorAll('[data-cf-mode]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      };
    });

    document.getElementById('mfgCfSelAll').onclick = function () {
      var vis = getVisibleVals();
      draftMode = 'values';
      vis.forEach(function (v) { draftSelected.add(v); });
      updateList();
    };
    document.getElementById('mfgCfClrAll').onclick = function () {
      var vis = getVisibleVals();
      draftMode = 'values';
      vis.forEach(function (v) { draftSelected.delete(v); });
      updateList();
    };
    document.getElementById('mfgCfSortAsc').onclick = function () {
      sortState.col = colKey;
      sortState.dir = 'asc';
      closeColFilterPopover();
      applyFiltersAndRender();
    };
    document.getElementById('mfgCfSortDesc').onclick = function () {
      sortState.col = colKey;
      sortState.dir = 'desc';
      closeColFilterPopover();
      applyFiltersAndRender();
    };
    document.getElementById('mfgCfClearCol').onclick = function () {
      delete _colFilters[viewMode][colKey];
      closeColFilterPopover();
      _page = 1;
      applyFiltersAndRender();
    };
    document.getElementById('mfgCfApply').onclick = function () {
      if (draftMode === 'nonzero' || draftMode === 'zero') {
        _colFilters[viewMode][colKey] = { label: colLabel, mode: draftMode, values: null };
      } else if (draftSelected.size >= allVals.length && !searchTerm.trim()) {
        delete _colFilters[viewMode][colKey];
      } else {
        _colFilters[viewMode][colKey] = { label: colLabel, mode: 'values', values: new Set(draftSelected) };
      }
      closeColFilterPopover();
      _page = 1;
      applyFiltersAndRender();
    };
    document.getElementById('mfgCfCloseBtn').onclick = closeColFilterPopover;

    setTimeout(function () {
      document.addEventListener('mousedown', _onDocMouseDownColFilter, true);
      document.addEventListener('keydown', _onDocKeyDownColFilter, true);
    }, 0);
  }

  function renderActiveColFilterBarHtml(viewMode) {
    var keys = getActiveColFilterKeys(viewMode);
    if (!keys.length) return '';
    var map = _colFilters[viewMode] || {};
    var chips = keys.map(function (ck) {
      var f = map[ck];
      var desc = f.mode === 'nonzero' ? '> 0' : (f.mode === 'zero' ? '= 0' : (f.values.size === 1 ? Array.from(f.values)[0] : (f.values.size + ' selected')));
      return '<span class="mfg-active-cf-chip">' + esc(f.label || ck) + ': ' + esc(desc) + '<button type="button" data-rm-cf="' + esc(ck) + '" title="Remove filter">×</button></span>';
    }).join('');
    return '<div class="mfg-cf-bar"><span class="mfg-cf-bar-label">Header Filters:</span>' + chips + '<button type="button" class="mfg-cf-clear-all" id="mfgBtnClearColFilters">✕ Clear Header Filters</button></div>';
  }

  function saveColWidths() {
    try { localStorage.setItem('walton_mfg_col_widths_v1', JSON.stringify(_colWidths)); } catch (e) {}
  }

  function resetColWidths(viewMode) {
    _colWidths[viewMode] = {};
    saveColWidths();
    renderResultsTable();
  }

  /**
   * Builds a <colgroup> matching logical column indices for Excel-style resizing.
   * Applies saved widths with table-layout: fixed only when user has resized at least one col.
   */
  function buildColGroupHtml(colCount, viewMode) {
    var saved = _colWidths[viewMode] || {};
    var cols = [];
    for (var i = 0; i < colCount; i++) {
      var w = saved[i];
      cols.push('<col data-col-idx="' + i + '"' + (w ? (' style="width:' + Math.round(w) + 'px;"') : '') + '>');
    }
    return '<colgroup>' + cols.join('') + '</colgroup>';
  }

  /**
   * Attaches drag-to-resize handles onto header cells so users can drag any column
   * (Parent Name, Item Name, FG columns, etc.) wider or narrower while keeping the
   * frozen header and scrolling data columns 100% pixel-aligned.
   */
  function attachColumnResizers(wrap, tableEl, viewMode, headerThs) {
    if (!tableEl || !headerThs || !headerThs.length) return;
    var saved = _colWidths[viewMode] || {};
    var cols = tableEl.querySelectorAll('colgroup col');
    var hasSaved = Object.keys(saved).length > 0;

    // If user previously resized columns, compute exact table width & lock table-layout: fixed
    if (hasSaved && cols.length === headerThs.length) {
      var measured = [];
      for (var m = 0; m < headerThs.length; m++) {
        measured.push(saved[m] ? Number(saved[m]) : Math.max(60, Math.round(headerThs[m].getBoundingClientRect().width || 110)));
      }
      var sumW = 0;
      for (var k = 0; k < cols.length; k++) {
        cols[k].style.width = measured[k] + 'px';
        sumW += measured[k];
      }
      tableEl.style.tableLayout = 'fixed';
      tableEl.style.width = sumW + 'px';
    }

    for (var idx = 0; idx < headerThs.length; idx++) {
      (function (colIdx, th) {
        if (!th || th.querySelector('.mfg-col-resizer')) return;
        var handle = document.createElement('span');
        handle.className = 'mfg-col-resizer';
        handle.dataset.resizeIdx = String(colIdx);
        handle.title = 'Drag to resize column • Double-click to reset';

        handle.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
        });

        handle.addEventListener('dblclick', function (e) {
          e.preventDefault();
          e.stopPropagation();
          if (_colWidths[viewMode] && _colWidths[viewMode][colIdx] != null) {
            delete _colWidths[viewMode][colIdx];
            saveColWidths();
            renderResultsTable();
          }
        });

        handle.addEventListener('pointerdown', function (e) {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          e.preventDefault();
          e.stopPropagation();

          var allCols = tableEl.querySelectorAll('colgroup col');
          if (!allCols.length || allCols.length !== headerThs.length) return;

          // Snapshot every column's current width once on drag start to avoid jumps
          var widths = [];
          var totalW = 0;
          for (var c = 0; c < headerThs.length; c++) {
            var cw = (_colWidths[viewMode] && _colWidths[viewMode][c])
              ? Number(_colWidths[viewMode][c])
              : Math.max(52, Math.round(headerThs[c].getBoundingClientRect().width || 110));
            widths.push(cw);
            allCols[c].style.width = cw + 'px';
            totalW += cw;
          }
          tableEl.style.tableLayout = 'fixed';
          tableEl.style.width = totalW + 'px';

          var startX = e.clientX;
          var startColW = widths[colIdx];
          var startTotalW = totalW;
          handle.classList.add('is-dragging');
          if (document.body && document.body.classList) document.body.classList.add('mfg-is-col-resizing');

          function onMove(ev) {
            var dx = ev.clientX - startX;
            var newW = Math.max(52, Math.min(1200, Math.round(startColW + dx)));
            var diff = newW - startColW;
            allCols[colIdx].style.width = newW + 'px';
            tableEl.style.width = Math.max(300, startTotalW + diff) + 'px';
            if (!_colWidths[viewMode]) _colWidths[viewMode] = {};
            _colWidths[viewMode][colIdx] = newW;
          }

          function onUp() {
            window.removeEventListener('pointermove', onMove, true);
            window.removeEventListener('pointerup', onUp, true);
            window.removeEventListener('pointercancel', onUp, true);
            handle.classList.remove('is-dragging');
            if (document.body && document.body.classList) document.body.classList.remove('mfg-is-col-resizing');
            saveColWidths();
            _justResized = true;
            setTimeout(function () { _justResized = false; }, 140);
          }

          window.addEventListener('pointermove', onMove, true);
          window.addEventListener('pointerup', onUp, true);
          window.addEventListener('pointercancel', onUp, true);
        });

        th.appendChild(handle);
      })(idx, headerThs[idx]);
    }
  }

  function updateFullTableTopBar(total, masterTotal) {
    var topBar = document.getElementById('mfgFullTableTopBar');
    if (!topBar) return;
    topBar.style.display = _isFullTableMode ? 'flex' : 'none';
    if (!_isFullTableMode) return;
    var viewBadge = document.getElementById('mfgFtViewBadge');
    if (viewBadge) {
      viewBadge.textContent = _viewMode === 'matrix' ? 'Matrix Compare' : (_viewMode === 'unique' ? 'Unique Consolidated' : 'Detailed Diff');
    }
    var metaBadge = document.getElementById('mfgFtMetaBadge');
    if (metaBadge) {
      var fgNames = _matrixCols.map(function (c) { return c.fgCode; }).slice(0, 4).join(', ');
      if (_matrixCols.length > 4) fgNames += ' +' + (_matrixCols.length - 4);
      metaBadge.textContent = total.toLocaleString('en-US') + ' / ' + masterTotal.toLocaleString('en-US') + ' rows' + (fgNames ? (' • FG: ' + fgNames) : '');
    }
    var errBadge = document.getElementById('mfgFtErrBadge');
    if (errBadge) {
      errBadge.style.display = _hasAnyDiscrepancy ? 'inline-flex' : 'none';
    }
    var ftS = document.getElementById('mfgFullTableSearch');
    if (ftS && ftS.value !== _filters.search) ftS.value = _filters.search;
  }

  function _onFullTableEsc(e) {
    if (e.key !== 'Escape') return;
    if (document.getElementById('mfgPrintStudioModal')) return;
    if (document.getElementById('mfgColFilterPopover')) return;
    if (document.getElementById('mfgDetailModal')) return;
    setFullTableMode(false);
  }

  var _ftResizeTimer = null;
  function _onFullTableResize() {
    if (!_isFullTableMode) return;
    clearTimeout(_ftResizeTimer);
    _ftResizeTimer = setTimeout(applyFullTableFitScale, 80);
  }

  function getViewColumnDefs(viewMode) {
    if (viewMode === 'matrix') {
      var defs = [
        { key: 'sl', label: 'SL. No.' },
        { key: 'minorCategory', label: 'Minor Category' },
        { key: 'parentCode', label: 'Parent Code' },
        { key: 'parentName', label: 'Parent Name' },
        { key: 'itemCode', label: 'Item Code' },
        { key: 'itemName', label: 'Item Name / Description' },
        { key: 'uom', label: 'UOM' },
        { key: 'category', label: 'Import/Local' }
      ];
      _matrixCols.forEach(function (c) {
        defs.push({ key: 'FG:' + c.fgCode, label: 'FG ' + c.fgCode + ' (' + (c.version || 'Std') + ')', fgCode: c.fgCode });
      });
      return defs;
    }
    if (viewMode === 'unique') {
      return [
        { key: 'sl', label: 'SL' },
        { key: 'minorCategory', label: 'Minor Category' },
        { key: 'parentCode', label: 'Parent Code' },
        { key: 'parentName', label: 'Parent Name' },
        { key: 'itemCode', label: 'Item Code' },
        { key: 'itemDesc', label: 'Item Description' },
        { key: 'category', label: 'Category' },
        { key: 'uom', label: 'UOM' },
        { key: 'fgCount', label: 'Total FG Usage' },
        { key: 'breakdown', label: 'FG-wise Breakdown' },
        { key: 'totalCurrQty', label: 'Consolidated Qty' }
      ];
    }
    return [
      { key: 'sl', label: 'SL' },
      { key: 'minorCategory', label: 'Minor Category' },
      { key: 'parentCode', label: 'Parent Code' },
      { key: 'parentName', label: 'Parent Name' },
      { key: 'itemCode', label: 'Item Code' },
      { key: 'itemDesc', label: 'Item Description' },
      { key: 'fgCode', label: 'FG Code & Model' },
      { key: 'fgVersion', label: 'Version' },
      { key: 'category', label: 'Item Category' },
      { key: 'uom', label: 'UOM' },
      { key: 'prevQty', label: 'Prev Qty' },
      { key: 'currQty', label: 'Curr Qty' },
      { key: 'qtyDiff', label: 'Qty Diff' },
      { key: 'status', label: 'Status' }
    ];
  }

  function isColHiddenInView(colKey, viewMode, forceRespect) {
    if (!forceRespect && !_isFullTableMode) return false;
    var s = _hiddenFullCols[viewMode];
    return Boolean(s && s.has(colKey));
  }

  function hideColInFullView(colKey, viewMode) {
    if (!_hiddenFullCols[viewMode]) _hiddenFullCols[viewMode] = new Set();
    var defs = getViewColumnDefs(viewMode);
    if (_hiddenFullCols[viewMode].size >= defs.length - 1) {
      alert('At least 1 column must remain visible.');
      return;
    }
    _hiddenFullCols[viewMode].add(colKey);
    renderResultsTable();
  }

  function restoreColInFullView(colKey, viewMode) {
    if (_hiddenFullCols[viewMode]) _hiddenFullCols[viewMode].delete(colKey);
    renderResultsTable();
  }

  function restoreAllColsInFullView(viewMode) {
    if (_hiddenFullCols[viewMode]) _hiddenFullCols[viewMode].clear();
    renderResultsTable();
  }

  function thHideBtnHtml(colKey, label) {
    if (!_isFullTableMode) return '';
    return '<button type="button" class="mfg-col-hide-btn" data-hide-col="' + esc(colKey) + '" title="Remove ' + esc(label) + ' from Full Table / Print view (can restore anytime)">×</button>';
  }

  function closeColManagerPopover() {
    var existing = document.getElementById('mfgColManagerPopover');
    if (existing) existing.remove();
    document.removeEventListener('mousedown', _onDocMouseDownColMgr, true);
  }

  function _onDocMouseDownColMgr(e) {
    var pop = document.getElementById('mfgColManagerPopover');
    if (!pop) return;
    if (pop.contains(e.target)) return;
    if (e.target && e.target.closest && e.target.closest('#mfgBtnManageCols')) return;
    closeColManagerPopover();
  }

  function openColManagerPopover(anchorEl) {
    if (document.getElementById('mfgColManagerPopover')) {
      closeColManagerPopover();
      return;
    }
    var defs = getViewColumnDefs(_viewMode);
    var hiddenSet = _hiddenFullCols[_viewMode] || new Set();
    var pop = document.createElement('div');
    pop.id = 'mfgColManagerPopover';
    pop.className = 'mfg-cf-popover mfg-col-mgr-pop';
    pop.innerHTML =
      '<div class="mfg-cf-head">' +
        '<span class="mfg-cf-head-title">Show / Remove Columns (Print View)</span>' +
        '<button type="button" class="mfg-cf-close" id="mfgCmClose" title="Close">✕</button>' +
      '</div>' +
      '<div class="mfg-cf-body">' +
        '<div style="font-size:10.5px;color:var(--mfg-text-dim);margin-bottom:6px;">Removing a column affects <strong>only</strong> Full Table / Print / Export view — original Dashboard data stays untouched.</div>' +
        '<div class="mfg-cf-list" style="max-height:300px;">' +
          defs.map(function (d) {
            var checked = !hiddenSet.has(d.key);
            return '<label class="mfg-cf-opt">' +
              '<span class="mfg-cf-opt-left"><input type="checkbox" data-cm-key="' + esc(d.key) + '"' + (checked ? ' checked' : '') + '><span class="mfg-cf-opt-text">' + esc(d.label) + '</span></span>' +
              '<span class="mfg-cf-opt-cnt">' + (checked ? 'Shown' : 'Hidden') + '</span>' +
            '</label>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="mfg-cf-foot">' +
        '<button type="button" class="mfg-cf-foot-btn" id="mfgCmRestoreAll">↺ Restore All</button>' +
        '<button type="button" class="mfg-cf-foot-btn primary" id="mfgCmDone">Done</button>' +
      '</div>';

    document.body.appendChild(pop);
    var rect = anchorEl.getBoundingClientRect();
    var left = Math.min(Math.max(10, rect.left), window.innerWidth - 295);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(rect.bottom + 6) + 'px';

    pop.querySelectorAll('input[data-cm-key]').forEach(function (chk) {
      chk.onchange = function () {
        var k = chk.dataset.cmKey;
        if (chk.checked) {
          restoreColInFullView(k, _viewMode);
        } else {
          if (hiddenSet.size >= defs.length - 1) {
            chk.checked = true;
            alert('At least 1 column must remain visible.');
            return;
          }
          hideColInFullView(k, _viewMode);
        }
        var lbl = chk.closest('label');
        var st = lbl ? lbl.querySelector('.mfg-cf-opt-cnt') : null;
        if (st) st.textContent = chk.checked ? 'Shown' : 'Hidden';
      };
    });
    document.getElementById('mfgCmRestoreAll').onclick = function () {
      restoreAllColsInFullView(_viewMode);
      closeColManagerPopover();
    };
    document.getElementById('mfgCmDone').onclick = closeColManagerPopover;
    document.getElementById('mfgCmClose').onclick = closeColManagerPopover;
    setTimeout(function () {
      document.addEventListener('mousedown', _onDocMouseDownColMgr, true);
    }, 0);
  }

  function renderHiddenColsBar() {
    var bar = document.getElementById('mfgHiddenColsBar');
    var btn = document.getElementById('mfgBtnManageCols');
    var defs = getViewColumnDefs(_viewMode);
    var hiddenSet = _hiddenFullCols[_viewMode] || new Set();
    if (btn) {
      var visCount = defs.length - hiddenSet.size;
      btn.textContent = '🗂 Columns (' + visCount + '/' + defs.length + ')';
    }
    if (!bar) return;
    if (!_isFullTableMode || hiddenSet.size === 0) {
      bar.style.display = 'none';
      bar.innerHTML = '';
      return;
    }
    var chips = defs.filter(function (d) { return hiddenSet.has(d.key); }).map(function (d) {
      return '<span class="mfg-hidden-col-chip">' + esc(d.label) + ' <button type="button" data-restore-col="' + esc(d.key) + '" title="Restore column">↺</button></span>';
    }).join('');
    bar.style.display = 'flex';
    bar.innerHTML =
      '<span class="mfg-cf-bar-label">Hidden from Print/Full View (' + hiddenSet.size + '):</span>' +
      chips +
      '<button type="button" class="mfg-cf-clear-all" id="mfgBtnRestoreAllCols">↺ Restore All Columns</button>';
    bar.querySelectorAll('button[data-restore-col]').forEach(function (b) {
      b.onclick = function () { restoreColInFullView(b.dataset.restoreCol, _viewMode); };
    });
    var ra = document.getElementById('mfgBtnRestoreAllCols');
    if (ra) ra.onclick = function () { restoreAllColsInFullView(_viewMode); };
  }

  function setFullTableFitMode(mode) {
    _fullTableFitMode = (mode === 'page' || mode === 'width' || mode === 'scroll') ? mode : 'a4';
    _fullTableManualZoom = null;
    ['mfgFtModeA4', 'mfgFtModePage', 'mfgFtModeWidth', 'mfgFtModeScroll'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.classList.toggle('is-active', b.dataset.ftMode === _fullTableFitMode);
    });
    var orientBtn = document.getElementById('mfgBtnA4Orient');
    if (orientBtn) orientBtn.style.display = _fullTableFitMode === 'a4' ? 'inline-flex' : 'none';
    applyFullTableFitScale();
  }

  /**
   * Applies layout scaling inside Full Table View:
   * - 'a4': A4 sheet width (297mm landscape / 210mm portrait), 100% column width fit,
   *         multi-page vertical flow, frozen sticky header on screen, repeated thead on print!
   * - 'page': Fits entire table on 1 screen (zero horizontal & vertical scrollbars).
   * - 'width': Fits all columns horizontally (vertical scroll only).
   * - 'scroll': 100% readable scroll view with frozen header & column drag.
   */
  function applyFullTableFitScale() {
    var panel = document.getElementById('mfgTablePanel');
    var wrap = document.getElementById('mfgTableWrap');
    var zBadge = document.getElementById('mfgFtZoomBadge');
    if (!wrap || !panel) return;

    var tbl = wrap.querySelector('table');
    if (!tbl) return;

    // Reset any prior wrapper/scale first
    panel.classList.remove('is-fit-a4', 'is-a4-portrait', 'is-fit-page', 'is-fit-width', 'is-fit-scroll');
    var oldStage = document.getElementById('mfgFitStage');
    if (oldStage && oldStage.parentNode === wrap) {
      wrap.insertBefore(tbl, oldStage);
      oldStage.remove();
    }
    var oldA4 = document.getElementById('mfgA4Sheet');
    if (oldA4 && oldA4.parentNode === wrap) {
      wrap.insertBefore(tbl, oldA4);
      oldA4.remove();
    }
    tbl.style.transform = '';
    wrap.style.overflow = '';
    wrap.style.overflowX = '';
    wrap.style.overflowY = '';

    if (!_isFullTableMode || (_fullTableFitMode === 'scroll' && _fullTableManualZoom === null)) {
      if (_isFullTableMode) panel.classList.add('is-fit-scroll');
      _lastFitScale = 1;
      if (zBadge) zBadge.textContent = '100%';
      return;
    }

    if (_fullTableFitMode === 'a4' && _fullTableManualZoom === null) {
      panel.classList.add('is-fit-a4');
      if (_a4Orientation === 'portrait') panel.classList.add('is-a4-portrait');
      var sheet = document.createElement('div');
      sheet.id = 'mfgA4Sheet';
      sheet.className = 'mfg-a4-sheet ' + (_a4Orientation === 'portrait' ? 'is-portrait' : 'is-landscape');
      wrap.insertBefore(sheet, tbl);
      sheet.appendChild(tbl);
      // Clear any fixed pixel table width so remaining columns always auto-fit 100% of A4 width
      tbl.style.width = '100%';
      tbl.style.tableLayout = 'fixed';
      _lastFitScale = 1;
      if (zBadge) {
        zBadge.textContent = _a4Orientation === 'portrait' ? 'A4 P' : 'A4 L';
      }
      return;
    }

    if (_fullTableFitMode === 'page') panel.classList.add('is-fit-page');
    else if (_fullTableFitMode === 'width') panel.classList.add('is-fit-width');

    // Wrap table inside stage + scaler so post-scale box matches visual bounds
    var stage = document.createElement('div');
    stage.id = 'mfgFitStage';
    stage.className = 'mfg-fit-stage';
    var scaler = document.createElement('div');
    scaler.id = 'mfgFitScaler';
    scaler.className = 'mfg-fit-scaler';
    wrap.insertBefore(stage, tbl);
    scaler.appendChild(tbl);
    stage.appendChild(scaler);

    // Measure natural unscaled table dimensions
    var tableW = Math.max(1, tbl.scrollWidth || tbl.offsetWidth || 1);
    var tableH = Math.max(1, tbl.scrollHeight || tbl.offsetHeight || 1);
    var availW = Math.max(160, (wrap.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280) - 36) - 6);
    var availH = Math.max(120, (wrap.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720) - 108) - 6);

    var scale = 1;
    if (_fullTableManualZoom !== null) {
      scale = _fullTableManualZoom;
      wrap.style.overflow = 'auto';
    } else if (_fullTableFitMode === 'page') {
      scale = Math.min(1, availW / tableW, availH / tableH);
      wrap.style.overflow = 'hidden';
    } else if (_fullTableFitMode === 'width') {
      scale = Math.min(1, availW / tableW);
      wrap.style.overflowX = 'hidden';
      wrap.style.overflowY = 'auto';
    }
    scale = Math.max(0.05, Math.min(1.5, scale));
    _lastFitScale = scale;

    scaler.style.width = tableW + 'px';
    scaler.style.height = tableH + 'px';
    scaler.style.transform = 'scale(' + scale.toFixed(4) + ')';
    stage.style.width = Math.floor(tableW * scale) + 'px';
    stage.style.height = Math.floor(tableH * scale) + 'px';

    if (zBadge) {
      zBadge.textContent = (_fullTableManualZoom === null ? 'Fit ' : '') + Math.round(scale * 100) + '%';
    }
  }

  function setFullTableMode(enable) {
    var next = Boolean(enable);
    var panel = document.getElementById('mfgTablePanel');
    var exitTopBtn = document.getElementById('mfgBtnExitFullTop');
    var ftTopBar = document.getElementById('mfgFullTableTopBar');
    if (next && !_isFullTableMode) {
      _prevPageSizeBeforeFull = _pageSize;
      _pageSize = 0; // Show 100% of filtered/selected records in Full Table View
      _page = 1;
      _fullTableFitMode = 'scroll'; // Default: full-screen scrollable table (H+V scroll, frozen header, drag columns)
      _fullTableManualZoom = null;
    } else if (!next && _isFullTableMode) {
      _pageSize = _prevPageSizeBeforeFull;
      _page = 1;
      _fullTableManualZoom = null;
      closeColManagerPopover();
    }
    _isFullTableMode = next;
    if (panel) {
      panel.classList.toggle('is-full-table', _isFullTableMode);
      if (!_isFullTableMode) panel.classList.remove('is-fit-a4', 'is-a4-portrait', 'is-fit-page', 'is-fit-width', 'is-fit-scroll');
    }
    if (document.body && document.body.classList) {
      document.body.classList.toggle('mfg-full-table-open', _isFullTableMode);
    }
    if (exitTopBtn) exitTopBtn.style.display = _isFullTableMode ? 'inline-flex' : 'none';
    if (ftTopBar) ftTopBar.style.display = _isFullTableMode ? 'flex' : 'none';
    var orientBtn = document.getElementById('mfgBtnA4Orient');
    if (orientBtn) {
      orientBtn.style.display = _fullTableFitMode === 'a4' ? 'inline-flex' : 'none';
      orientBtn.textContent = _a4Orientation === 'landscape' ? '▭ Landscape' : '▯ Portrait';
    }
    ['mfgFtModeA4', 'mfgFtModePage', 'mfgFtModeWidth', 'mfgFtModeScroll'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.classList.toggle('is-active', b.dataset.ftMode === _fullTableFitMode);
    });
    if (_isFullTableMode) {
      document.addEventListener('keydown', _onFullTableEsc, false);
      if (typeof window.addEventListener === 'function') window.addEventListener('resize', _onFullTableResize, false);
    } else {
      document.removeEventListener('keydown', _onFullTableEsc, false);
      if (typeof window.removeEventListener === 'function') window.removeEventListener('resize', _onFullTableResize, false);
    }
    renderResultsTable();
    var wrap = document.getElementById('mfgTableWrap');
    if (wrap) wrap.scrollTop = 0;
  }

  function renderResultsTable() {
    var wrap = document.getElementById('mfgTableWrap');
    var pagBar = document.getElementById('mfgPaginationBar');
    var covStrip = document.getElementById('mfgCoverageStrip');
    if (!wrap) return;

    if (!_allRows.length) {
      wrap.innerHTML = '<div class="mfg-empty">Select FG models &amp; versions above, then click <strong>⚖️ Compare BOM</strong> to view live item-wise analysis.</div>';
      if (pagBar) pagBar.innerHTML = '';
      if (covStrip) covStrip.innerHTML = '';
      return;
    }

    var masterTotal = _viewMode === 'matrix' ? _matrixRows.length
      : (_viewMode === 'unique' ? _uniqueRows.length : _allRows.length);
    var dataset = _viewMode === 'matrix' ? _filteredMatrixRows
      : (_viewMode === 'unique' ? _filteredUniqueRows : _filteredRows);
    var total = dataset.length;
    var isFiltered = total !== masterTotal;
    updateFullTableTopBar(total, masterTotal);
    renderHiddenColsBar();

    if (covStrip) {
      var totalRawLines = 0;
      for (var cr = 0; cr < _matrixCols.length; cr++) {
        totalRawLines += (_matrixCols[cr].rawLoadedCount || 0);
      }
      var fgChips = _matrixCols.map(function (c) {
        var linePart = '';
        if (c.rawLoadedCount > 0 && c.dupExtraLineCount > 0) {
          linePart = c.rawLoadedCount + ' EBS lines → ' + c.activeItemCount + ' unique active (' + c.multiLineRmCount + ' multi-line, +' + c.dupExtraLineCount + ' summed)';
        } else if (c.rawLoadedCount > 0) {
          linePart = c.activeItemCount + ' active';
        } else {
          linePart = c.activeItemCount + ' active';
        }
        if (c.removedCount > 0) linePart += ' + ' + c.removedCount + ' removed';
        if (c.masterItemCount > c.activeItemCount) linePart += ' = ' + c.masterItemCount + ' union';
        var valPart = '';
        if (c.rawLoadedCount > 0) {
          var valIcon = c.currValueMismatch ? '❌' : (c.sourceRmCost != null ? '✅' : 'ℹ️');
          var valCompareTxt = c.sourceRmCost != null
            ? (c.currValueMismatch ? (' ≠ EBS ' + fmtValue(c.sourceRmCost)) : ' (EBS Match)')
            : '';
          valPart = ' • <span class="' + (c.currValueMismatch ? 'mfg-val-mismatch' : 'mfg-val-ok') + '">Extend RM Value: ' + fmtValue(c.currTotalValue) + valCompareTxt + ' ' + valIcon + '</span>';
        }
        var discIcon = c.hasDiscrepancy ? '⚠️ ' : '';
        var rawBtn = c.rawLoadedCount > 0
          ? (' <button type="button" class="mfg-raw-lines-btn" data-raw-fg="' + esc(c.fgCode) + '" title="Inspect all ' + c.rawLoadedCount + ' raw EBS Extend BOM lines for ' + esc(c.fgCode) + '">📄 Raw (' + c.rawLoadedCount + ')</button>')
          : '';
        return '<span class="mfg-cov-chip' + (c.hasDiscrepancy ? ' is-discrepancy' : '') + '" title="' + esc(c.fgName + ' | Version: ' + c.version + (c.prevVersion ? (' vs ' + c.prevVersion) : '')) + '">' +
          discIcon + '<strong>' + esc(c.fgCode) + '</strong> (' + esc(c.version) + '): ' + linePart + valPart + rawBtn +
        '</span>';
      }).join('');
      var statusMsg = _hasAnyDiscrepancy
        ? ('❌ <strong>Source Discrepancy Detected:</strong> Loaded data does not match EBS source record count — see Data Warnings above before treating comparison as complete.')
        : (isFiltered
          ? ('⚠️ Filtered: showing <strong>' + total.toLocaleString('en-US') + '</strong> of <strong>' + masterTotal.toLocaleString('en-US') + '</strong> master items (click <em>Reset Filters</em> for 100% coverage)')
          : ('✅ <strong>100% BOM Coverage:</strong> <strong>' + masterTotal.toLocaleString('en-US') + '</strong> unique master RM codes across <strong>' + _matrixCols.length + '</strong> selected FG(s)' + (totalRawLines > 0 ? (' — <strong>' + totalRawLines.toLocaleString('en-US') + '</strong> raw EBS lines loaded, zero items omitted') : ' — zero items omitted')));
      covStrip.innerHTML = '<div class="mfg-coverage-strip ' + (_hasAnyDiscrepancy ? 'is-error' : (isFiltered ? 'is-filtered' : '')) + '"><div>' + statusMsg + '</div><div class="mfg-cov-chips">' + fgChips + '</div></div>' + renderActiveColFilterBarHtml(_viewMode);
      covStrip.querySelectorAll('button[data-raw-fg]').forEach(function (b) {
        b.onclick = function (e) {
          e.stopPropagation();
          openRawBomLinesModal(b.dataset.rawFg);
        };
      });
      covStrip.querySelectorAll('button[data-rm-cf]').forEach(function (b) {
        b.onclick = function () {
          delete _colFilters[_viewMode][b.dataset.rmCf];
          _page = 1;
          applyFiltersAndRender();
        };
      });
      var clearCfBtn = document.getElementById('mfgBtnClearColFilters');
      if (clearCfBtn) {
        clearCfBtn.onclick = function () {
          _colFilters[_viewMode] = {};
          closeColFilterPopover();
          _page = 1;
          applyFiltersAndRender();
        };
      }
    }

    var showAll = (_pageSize === 0);
    var effectiveSize = showAll ? Math.max(1, total) : _pageSize;
    var totalPages = showAll ? 1 : Math.max(1, Math.ceil(total / effectiveSize));
    if (_page > totalPages) _page = totalPages;
    var start = showAll ? 0 : (_page - 1) * effectiveSize;
    var pageSlice = showAll ? dataset : dataset.slice(start, start + effectiveSize);

    if (!total) {
      wrap.innerHTML = '<div class="mfg-empty">No items match your active filters. Click <strong>Reset Filters</strong> to view all results.</div>';
      if (pagBar) pagBar.innerHTML = '';
      return;
    }

    if (_viewMode === 'matrix') {
      // 5-tier Matrix Table Format (respects user-hidden columns in Full Table View without modifying Dashboard data!)
      var showMxCol = function (k) { return !isColHiddenInView(k, 'matrix', false); };
      var visFgCols = _matrixCols.filter(function (c) { return showMxCol('FG:' + c.fgCode); });
      var showPCode = showMxCol('parentCode');
      var showPName = showMxCol('parentName');
      var showAnyParent = showPCode || showPName;

      var r0Cols = visFgCols.map(function (c) {
        var icon = c.currValueMismatch ? '❌ MISMATCH' : (c.sourceRmCost != null ? '✅ EBS Match' : 'ℹ️ Calc');
        var tip = 'Dashboard Extend RM Total Value: ' + fmtValue(c.currTotalValue) +
          (c.sourceRmCost != null ? (' | EBS Extend RM Total Value: ' + fmtValue(c.sourceRmCost) + ' | Diff: ' + fmtValue(c.currValueDiff)) : ' | EBS Source RMCost: N/A') +
          (c.hasPrevBaseline && c.prevTotalValue > 0 ? (' | Prev (' + c.prevVersion + '): ' + fmtValue(c.prevTotalValue)) : '');
        return '<th class="mfg-mx-val-th' + (c.currValueMismatch ? ' is-mismatch' : '') + '" title="' + esc(tip) + '">' +
          '<div class="mfg-mx-val-lbl">Extend RM Total Value</div>' +
          '<div class="mfg-mx-val-num">' + fmtValue(c.currTotalValue) + ' <span class="mfg-mx-val-st">' + icon + '</span></div>' +
          (c.currValueMismatch && c.sourceRmCost != null ? ('<div class="mfg-mx-val-ebs">EBS: ' + fmtValue(c.sourceRmCost) + ' (Δ ' + fmtValue(c.currValueDiff) + ')</div>') : '') +
        '</th>';
      }).join('');
      var r1Cols = visFgCols.map(function (c) {
        var fKey = 'FG:' + c.fgCode;
        return '<th class="mfg-mx-fg-col" data-mxsort="' + esc(fKey) + '" title="' + esc(c.fgName) + '"><span class="mfg-th-inner"><span class="mfg-th-label">' + esc(c.fgCode) + sortIndicator(fKey, _matrixSort) + '</span>' + thFilterBtnHtml(fKey, 'FG ' + c.fgCode, 'matrix') + thHideBtnHtml(fKey, 'FG ' + c.fgCode) + '</span></th>';
      }).join('');
      var r2Cols = visFgCols.map(function (c) {
        return '<th title="' + esc(c.fgName) + '">' + esc(c.fgName || c.fgCode) + '</th>';
      }).join('');
      var r3Cols = visFgCols.map(function (c) {
        return '<th title="' + esc(c.fgName) + '">' + esc(c.version || 'Standard') + '</th>';
      }).join('');
      var r4Cols = visFgCols.map(function () {
        return '<th>Qty</th>';
      }).join('');

      var mxFixedHdrParts = [];
      if (showMxCol('sl')) mxFixedHdrParts.push('<th rowspan="5" class="mfg-mx-sl-th" style="min-width:58px;width:64px;"><span class="mfg-th-inner"><span class="mfg-th-label">SL. No.</span>' + thHideBtnHtml('sl', 'SL. No.') + '</span></th>');
      if (showMxCol('minorCategory')) mxFixedHdrParts.push('<th rowspan="5" data-mxsort="minorCategory" style="min-width:140px;max-width:205px;"><span class="mfg-th-inner"><span class="mfg-th-label">Minor Category' + sortIndicator('minorCategory', _matrixSort) + '</span>' + thFilterBtnHtml('minorCategory', 'Minor Category', 'matrix') + thHideBtnHtml('minorCategory', 'Minor Category') + '</span></th>');
      if (showPCode) mxFixedHdrParts.push('<th rowspan="5" data-mxsort="parentCode" style="min-width:105px;width:118px;"><span class="mfg-th-inner"><span class="mfg-th-label">Parent Code' + sortIndicator('parentCode', _matrixSort) + '</span>' + thFilterBtnHtml('parentCode', 'Parent Code', 'matrix') + thHideBtnHtml('parentCode', 'Parent Code') + '</span></th>');
      if (showPName) mxFixedHdrParts.push('<th rowspan="5" data-mxsort="parentName" style="min-width:190px;max-width:280px;"><span class="mfg-th-inner"><span class="mfg-th-label">Parent Name' + sortIndicator('parentName', _matrixSort) + '</span>' + thFilterBtnHtml('parentName', 'Parent Name', 'matrix') + thHideBtnHtml('parentName', 'Parent Name') + '</span></th>');
      if (showMxCol('itemCode')) mxFixedHdrParts.push('<th rowspan="5" data-mxsort="itemCode" style="min-width:105px;width:120px;"><span class="mfg-th-inner"><span class="mfg-th-label">Item Code' + sortIndicator('itemCode', _matrixSort) + '</span>' + thFilterBtnHtml('itemCode', 'Item Code', 'matrix') + thHideBtnHtml('itemCode', 'Item Code') + '</span></th>');
      if (showMxCol('itemName')) mxFixedHdrParts.push('<th rowspan="5" data-mxsort="itemName" style="min-width:210px;"><span class="mfg-th-inner"><span class="mfg-th-label">Item Name / Description' + sortIndicator('itemName', _matrixSort) + '</span>' + thFilterBtnHtml('itemName', 'Item Name', 'matrix') + thHideBtnHtml('itemName', 'Item Name') + '</span></th>');
      if (showMxCol('uom')) mxFixedHdrParts.push('<th rowspan="5" data-mxsort="uom" style="min-width:74px;width:86px;"><span class="mfg-th-inner"><span class="mfg-th-label">UOM' + sortIndicator('uom', _matrixSort) + '</span>' + thFilterBtnHtml('uom', 'UOM', 'matrix') + thHideBtnHtml('uom', 'UOM') + '</span></th>');
      if (showMxCol('category')) mxFixedHdrParts.push('<th rowspan="5" data-mxsort="category" style="min-width:108px;width:124px;"><span class="mfg-th-inner"><span class="mfg-th-label">Import/Local' + sortIndicator('category', _matrixSort) + '</span>' + thFilterBtnHtml('category', 'Import/Local', 'matrix') + thHideBtnHtml('category', 'Import/Local') + '</span></th>');

      var mxThead = '<thead>' +
        '<tr class="mfg-mx-r0">' + mxFixedHdrParts.join('') + r0Cols + '</tr>' +
        '<tr class="mfg-mx-r1">' + r1Cols + '</tr>' +
        '<tr class="mfg-mx-r2">' + r2Cols + '</tr>' +
        '<tr class="mfg-mx-r3">' + r3Cols + '</tr>' +
        '<tr class="mfg-mx-r4">' + r4Cols + '</tr>' +
      '</thead>';

      var mxBody = pageSlice.map(function (mx, i) {
        var qtyTds = visFgCols.map(function (c) {
          var cell = mx.cells[c.fgCode];
          if (!cell) {
            var missTag = _matrixCols.length > 1 ? '<div class="mfg-mx-st-tag mfg-mx-st-missing">NOT IN BOM</div>' : '';
            return '<td class="mfg-mx-qty mfg-mx-qty-missing" title="' + esc(c.fgCode + ' (' + c.fgName + '): Not in BOM (0)') + '">0' + missTag + '</td>';
          }
          if (cell.currQty <= 1e-12 && !cell.uomConflict) {
            var reason = cell.status === 'REMOVED'
              ? ('Removed from ' + c.version + ' (Prev: ' + fmtQty(cell.prevQty) + ' ' + (cell.prevUom || cell.uom) + ' in ' + (c.prevVersion || 'Prev') + ')')
              : 'Qty: 0';
            var zTag = cell.status === 'REMOVED'
              ? '<div class="mfg-mx-st-tag mfg-mx-st-removed">REMOVED</div>'
              : (_matrixCols.length > 1 ? '<div class="mfg-mx-st-tag mfg-mx-st-missing">MISSING</div>' : '');
            return '<td class="mfg-mx-qty mfg-mx-qty-missing' + (cell.status === 'REMOVED' ? ' mfg-mx-cell-removed' : '') + '" title="' + esc(c.fgCode + ' (' + c.version + '): ' + reason) + '">0' + zTag + '</td>';
          }
          if (cell.uomConflict || mx.hasUomMismatch) {
            var uTag = cell.uomConflict ? '<div class="mfg-mx-st-tag mfg-mx-st-uom">UOM!</div>' : '';
            return '<td class="mfg-mx-qty mfg-mx-qty-uom" title="' + esc('UOM: ' + cell.uom + (cell.uomConflict ? (' (Prev: ' + cell.prevUom + ' → Curr: ' + cell.currUom + ')') : '')) + '">' + fmtQty(cell.currQty) + ' ' + esc(cell.uom) + uTag + '</td>';
          }
          var cls = mx.hasDiffAcrossFgs ? 'mfg-mx-qty mfg-mx-qty-diff' : 'mfg-mx-qty';
          var stTag = '';
          if (c.hasPrevBaseline) {
            if (cell.status === 'NEW ADDED') stTag = '<div class="mfg-mx-st-tag mfg-mx-st-new">NEW</div>';
            else if (cell.status === 'INCREASED') stTag = '<div class="mfg-mx-st-tag mfg-mx-st-inc">▲ +' + esc(fmtQty(cell.qtyDiff)) + '</div>';
            else if (cell.status === 'DECREASED') stTag = '<div class="mfg-mx-st-tag mfg-mx-st-dec">▼ ' + esc(fmtQty(cell.qtyDiff)) + '</div>';
          }
          var tipParts = [c.fgCode + ' (' + c.version + '): ' + fmtQty(cell.currQty) + ' ' + cell.uom];
          if (cell.currLineCount > 1) tipParts.push('Sum of ' + cell.currLineCount + ' raw EBS lines');
          if (c.hasPrevBaseline) tipParts.push('Prev: ' + fmtQty(cell.prevQty) + ' ' + (cell.prevUom || cell.uom));
          tipParts.push('Status: ' + cell.status);
          return '<td class="' + cls + '" title="' + esc(tipParts.join(' | ')) + '">' + fmtQty(cell.currQty) + stTag + '</td>';
        }).join('');
        var uomShow = mx.hasUomMismatch ? Array.from(mx.uoms).join('/') : mx.uom;
        var mlineBadge = mx.maxCurrLineCount > 1
          ? ' <span class="mfg-mline-badge" title="Summed from ' + mx.maxCurrLineCount + ' raw EBS Extend BOM lines — click row to view every line">×' + mx.maxCurrLineCount + '</span>'
          : '';
        var pList = (showAnyParent && Array.isArray(mx.parents) && mx.parents.length)
          ? mx.parents
          : [{ code: mx.parentCode || '', name: mx.parentName || '' }];
        var rSpan = showAnyParent ? pList.length : 1;
        var spanAttr = rSpan > 1 ? (' rowspan="' + rSpan + '"') : '';
        var firstRowCls = 'mfg-mx-row' + (rSpan > 1 ? ' mfg-parent-group-first' : '');
        var cells = [];
        if (showMxCol('sl')) cells.push('<td' + spanAttr + ' style="font-weight:700;">' + (start + i + 1) + '</td>');
        if (showMxCol('minorCategory')) cells.push('<td' + spanAttr + ' class="mfg-mx-minor">' + esc(mx.minorCategory || 'GENERAL / OTHERS') + '</td>');
        if (showPCode) cells.push('<td class="mfg-fg-code mfg-mx-parent-code' + (rSpan > 1 ? ' mfg-parent-subcell' : '') + '">' + esc(pList[0].code || '') + '</td>');
        if (showPName) cells.push('<td class="mfg-mx-parent-name' + (rSpan > 1 ? ' mfg-parent-subcell' : '') + '">' + esc(pList[0].name || '') + '</td>');
        if (showMxCol('itemCode')) cells.push('<td' + spanAttr + ' class="mfg-fg-code">' + esc(mx.itemCode) + mlineBadge + '</td>');
        if (showMxCol('itemName')) cells.push('<td' + spanAttr + ' class="mfg-mx-desc">' + esc(mx.itemName) + '</td>');
        if (showMxCol('uom')) cells.push('<td' + spanAttr + ' style="font-weight:700;">' + esc(uomShow) + '</td>');
        if (showMxCol('category')) cells.push('<td' + spanAttr + '>' + catBadgeHtml(mx.category) + '</td>');
        var rowsOut = '<tr class="' + firstRowCls + '" data-mxidx="' + (start + i) + '">' + cells.join('') +
          (rSpan > 1 ? qtyTds.replace(/<td /g, '<td rowspan="' + rSpan + '" ') : qtyTds) +
        '</tr>';
        for (var pIdx = 1; pIdx < rSpan; pIdx++) {
          rowsOut += '<tr class="mfg-mx-row mfg-parent-group-cont" data-mxidx="' + (start + i) + '">' +
            (showPCode ? ('<td class="mfg-fg-code mfg-mx-parent-code mfg-parent-subcell">' + esc(pList[pIdx].code || '') + '</td>') : '') +
            (showPName ? ('<td class="mfg-mx-parent-name mfg-parent-subcell">' + esc(pList[pIdx].name || '') + '</td>') : '') +
          '</tr>';
        }
        return rowsOut;
      }).join('');

      var mxColCount = mxFixedHdrParts.length + visFgCols.length;
      wrap.innerHTML = '<table class="mfg-matrix-table">' + buildColGroupHtml(mxColCount, 'matrix') + mxThead + '<tbody>' + mxBody + '</tbody></table>';
      wrap.querySelectorAll('button[data-hide-col]').forEach(function (btn) {
        btn.onclick = function (e) {
          e.stopPropagation();
          hideColInFullView(btn.dataset.hideCol, 'matrix');
        };
      });
      var mxTblEl = wrap.querySelector('table');
      if (mxTblEl) {
        var mxFixedThs = Array.prototype.slice.call(mxTblEl.querySelectorAll('thead tr.mfg-mx-r0 > th[rowspan="5"]'));
        var mxFgThs = Array.prototype.slice.call(mxTblEl.querySelectorAll('thead tr.mfg-mx-r1 > th.mfg-mx-fg-col'));
        attachColumnResizers(wrap, mxTblEl, 'matrix', mxFixedThs.concat(mxFgThs));
      }
      wrap.querySelectorAll('th[data-mxsort]').forEach(function (th) {
        th.onclick = function (e) {
          if (_justResized) return;
          if (e.target && e.target.closest && e.target.closest('.mfg-th-filter-btn, .mfg-col-resizer')) return;
          var col = th.dataset.mxsort;
          if (_matrixSort.col === col) _matrixSort.dir = _matrixSort.dir === 'asc' ? 'desc' : 'asc';
          else { _matrixSort.col = col; _matrixSort.dir = col.indexOf('FG:') === 0 ? 'desc' : 'asc'; }
          applyFiltersAndRender();
        };
      });
      wrap.querySelectorAll('.mfg-th-filter-btn').forEach(function (btn) {
        btn.onclick = function (e) {
          e.stopPropagation();
          openColFilterPopover(btn, btn.dataset.colfilter, btn.dataset.collabel || btn.dataset.colfilter, 'matrix');
        };
      });
      wrap.querySelectorAll('tr[data-mxidx]').forEach(function (tr) {
        tr.onclick = function () {
          openMatrixDetailModal(_filteredMatrixRows[Number(tr.dataset.mxidx)]);
        };
      });
    } else if (_viewMode === 'unique') {
      var uThead = '<thead><tr>' +
        '<th style="width:60px;">SL</th>' +
        '<th data-usort="minorCategory" style="min-width:150px;"><span class="mfg-th-inner"><span class="mfg-th-label">Minor Category' + sortIndicator('minorCategory', _uniqueSort) + '</span>' + thFilterBtnHtml('minorCategory', 'Minor Category', 'unique') + '</span></th>' +
        '<th data-usort="parentCode" style="min-width:115px;"><span class="mfg-th-inner"><span class="mfg-th-label">Parent Code' + sortIndicator('parentCode', _uniqueSort) + '</span>' + thFilterBtnHtml('parentCode', 'Parent Code', 'unique') + '</span></th>' +
        '<th data-usort="parentName" style="min-width:210px;"><span class="mfg-th-inner"><span class="mfg-th-label">Parent Name' + sortIndicator('parentName', _uniqueSort) + '</span>' + thFilterBtnHtml('parentName', 'Parent Name', 'unique') + '</span></th>' +
        '<th data-usort="itemCode" style="width:120px;"><span class="mfg-th-inner"><span class="mfg-th-label">Item Code' + sortIndicator('itemCode', _uniqueSort) + '</span>' + thFilterBtnHtml('itemCode', 'Item Code', 'unique') + '</span></th>' +
        '<th data-usort="itemDesc" style="min-width:255px;"><span class="mfg-th-inner"><span class="mfg-th-label">Item Description' + sortIndicator('itemDesc', _uniqueSort) + '</span>' + thFilterBtnHtml('itemDesc', 'Item Description', 'unique') + '</span></th>' +
        '<th data-usort="category" style="width:124px;"><span class="mfg-th-inner"><span class="mfg-th-label">Category' + sortIndicator('category', _uniqueSort) + '</span>' + thFilterBtnHtml('category', 'Category', 'unique') + '</span></th>' +
        '<th data-usort="uom" style="width:86px;"><span class="mfg-th-inner"><span class="mfg-th-label">UOM' + sortIndicator('uom', _uniqueSort) + '</span>' + thFilterBtnHtml('uom', 'UOM', 'unique') + '</span></th>' +
        '<th data-usort="fgCount" class="mfg-num" style="width:138px;"><span class="mfg-th-inner"><span class="mfg-th-label">Total FG Usage' + sortIndicator('fgCount', _uniqueSort) + '</span>' + thFilterBtnHtml('fgCount', 'Total FG Usage', 'unique') + '</span></th>' +
        '<th style="min-width:280px;">FG-wise Qty Breakdown</th>' +
        '<th data-usort="totalCurrQty" class="mfg-num" style="width:148px;"><span class="mfg-th-inner"><span class="mfg-th-label">Consolidated Qty' + sortIndicator('totalCurrQty', _uniqueSort) + '</span>' + thFilterBtnHtml('totalCurrQty', 'Consolidated Qty', 'unique') + '</span></th>' +
      '</tr></thead>';
      var uBody = pageSlice.map(function (u, i) {
        var uList = (Array.isArray(u.parents) && u.parents.length)
          ? u.parents
          : [{ code: u.parentCode || '', name: u.parentName || '' }];
        var uSpan = uList.length;
        var usAttr = uSpan > 1 ? (' rowspan="' + uSpan + '"') : '';
        var uHtml = '<tr class="mfg-data-row' + (uSpan > 1 ? ' mfg-parent-group-first' : '') + '" data-uidx="' + (start + i) + '">' +
          '<td' + usAttr + '>' + (start + i + 1) + '</td>' +
          '<td' + usAttr + '><span class="mfg-minor-tag">' + esc(u.minorCategory || 'GENERAL / OTHERS') + '</span></td>' +
          '<td class="mfg-fg-code' + (uSpan > 1 ? ' mfg-parent-subcell' : '') + '">' + esc(uList[0].code || '') + '</td>' +
          '<td class="mfg-mx-parent-name' + (uSpan > 1 ? ' mfg-parent-subcell' : '') + '">' + esc(uList[0].name || '') + '</td>' +
          '<td' + usAttr + ' class="mfg-fg-code">' + esc(u.itemCode) + '</td>' +
          '<td' + usAttr + '>' + esc(u.itemDesc) + '</td>' +
          '<td' + usAttr + '>' + catBadgeHtml(u.category) + '</td>' +
          '<td' + usAttr + '><strong>' + esc(u.uom) + '</strong></td>' +
          '<td' + usAttr + ' class="mfg-num"><strong>' + u.fgCount + ' FG</strong> ' + (u.isCommon ? '<span class="mfg-badge mfg-st-increased">COMMON</span>' : '<span class="mfg-badge mfg-st-unchanged">UNIQUE</span>') + '</td>' +
          '<td' + usAttr + ' style="max-width:340px;font-size:11px;color:var(--mfg-text-muted);">' + esc(u.breakdownText) + '</td>' +
          '<td' + usAttr + ' class="mfg-num"><strong>' + fmtQty(u.totalCurrQty) + ' ' + esc(u.uom) + '</strong></td>' +
        '</tr>';
        for (var up = 1; up < uSpan; up++) {
          uHtml += '<tr class="mfg-data-row mfg-parent-group-cont" data-uidx="' + (start + i) + '">' +
            '<td class="mfg-fg-code mfg-parent-subcell">' + esc(uList[up].code || '') + '</td>' +
            '<td class="mfg-mx-parent-name mfg-parent-subcell">' + esc(uList[up].name || '') + '</td>' +
          '</tr>';
        }
        return uHtml;
      }).join('');
      wrap.innerHTML = '<table class="mfg-table">' + buildColGroupHtml(11, 'unique') + uThead + '<tbody>' + uBody + '</tbody></table>';
      var uTblEl = wrap.querySelector('table');
      if (uTblEl) attachColumnResizers(wrap, uTblEl, 'unique', Array.prototype.slice.call(uTblEl.querySelectorAll('thead th')));
      wrap.querySelectorAll('th[data-usort]').forEach(function (th) {
        th.onclick = function (e) {
          if (_justResized) return;
          if (e.target && e.target.closest && e.target.closest('.mfg-th-filter-btn, .mfg-col-resizer')) return;
          var col = th.dataset.usort;
          if (_uniqueSort.col === col) _uniqueSort.dir = _uniqueSort.dir === 'asc' ? 'desc' : 'asc';
          else { _uniqueSort.col = col; _uniqueSort.dir = col === 'fgCount' || col === 'totalCurrQty' ? 'desc' : 'asc'; }
          applyFiltersAndRender();
        };
      });
      wrap.querySelectorAll('.mfg-th-filter-btn').forEach(function (btn) {
        btn.onclick = function (e) {
          e.stopPropagation();
          openColFilterPopover(btn, btn.dataset.colfilter, btn.dataset.collabel || btn.dataset.colfilter, 'unique');
        };
      });
      wrap.querySelectorAll('tr[data-uidx]').forEach(function (tr) {
        tr.onclick = function () {
          openUniqueDetailModal(_filteredUniqueRows[Number(tr.dataset.uidx)]);
        };
      });
    } else {
      var thead = '<thead><tr>' +
        '<th>SL</th>' +
        '<th data-sort="minorCategory" style="min-width:150px;"><span class="mfg-th-inner"><span class="mfg-th-label">Minor Category' + sortIndicator('minorCategory', _sort) + '</span>' + thFilterBtnHtml('minorCategory', 'Minor Category', 'comparison') + '</span></th>' +
        '<th data-sort="parentCode" style="min-width:110px;"><span class="mfg-th-inner"><span class="mfg-th-label">Parent Code' + sortIndicator('parentCode', _sort) + '</span>' + thFilterBtnHtml('parentCode', 'Parent Code', 'comparison') + '</span></th>' +
        '<th data-sort="parentName" style="min-width:205px;"><span class="mfg-th-inner"><span class="mfg-th-label">Parent Name' + sortIndicator('parentName', _sort) + '</span>' + thFilterBtnHtml('parentName', 'Parent Name', 'comparison') + '</span></th>' +
        '<th data-sort="itemCode"><span class="mfg-th-inner"><span class="mfg-th-label">Item Code' + sortIndicator('itemCode', _sort) + '</span>' + thFilterBtnHtml('itemCode', 'Item Code', 'comparison') + '</span></th>' +
        '<th data-sort="itemDesc" style="min-width:245px;"><span class="mfg-th-inner"><span class="mfg-th-label">Item Description' + sortIndicator('itemDesc', _sort) + '</span>' + thFilterBtnHtml('itemDesc', 'Item Description', 'comparison') + '</span></th>' +
        '<th data-sort="fgCode" style="min-width:195px;"><span class="mfg-th-inner"><span class="mfg-th-label">FG Item Code &amp; Model' + sortIndicator('fgCode', _sort) + '</span>' + thFilterBtnHtml('fgCode', 'FG Code', 'comparison') + '</span></th>' +
        '<th data-sort="fgVersion"><span class="mfg-th-inner"><span class="mfg-th-label">FG Version' + sortIndicator('fgVersion', _sort) + '</span>' + thFilterBtnHtml('fgVersion', 'FG Version', 'comparison') + '</span></th>' +
        '<th data-sort="category"><span class="mfg-th-inner"><span class="mfg-th-label">Item Category' + sortIndicator('category', _sort) + '</span>' + thFilterBtnHtml('category', 'Item Category', 'comparison') + '</span></th>' +
        '<th data-sort="uom"><span class="mfg-th-inner"><span class="mfg-th-label">UOM' + sortIndicator('uom', _sort) + '</span>' + thFilterBtnHtml('uom', 'UOM', 'comparison') + '</span></th>' +
        '<th data-sort="prevQty" class="mfg-num"><span class="mfg-th-inner"><span class="mfg-th-label">Previous Qty' + sortIndicator('prevQty', _sort) + '</span>' + thFilterBtnHtml('prevQty', 'Previous Qty', 'comparison') + '</span></th>' +
        '<th data-sort="currQty" class="mfg-num"><span class="mfg-th-inner"><span class="mfg-th-label">Current Qty' + sortIndicator('currQty', _sort) + '</span>' + thFilterBtnHtml('currQty', 'Current Qty', 'comparison') + '</span></th>' +
        '<th data-sort="qtyDiff" class="mfg-num"><span class="mfg-th-inner"><span class="mfg-th-label">Qty Difference' + sortIndicator('qtyDiff', _sort) + '</span>' + thFilterBtnHtml('qtyDiff', 'Qty Difference', 'comparison') + '</span></th>' +
        '<th data-sort="status"><span class="mfg-th-inner"><span class="mfg-th-label">Change Status' + sortIndicator('status', _sort) + '</span>' + thFilterBtnHtml('status', 'Change Status', 'comparison') + '</span></th>' +
      '</tr></thead>';

      var fgStats = new Map();
      var valByFgDiff = new Map();
      for (var vd = 0; vd < _validationReport.length; vd++) valByFgDiff.set(_validationReport[vd].fgCode, _validationReport[vd]);
      if (_groupByFg) {
        for (var k = 0; k < _filteredRows.length; k++) {
          var fr = _filteredRows[k];
          if (!fgStats.has(fr.fgCode)) fgStats.set(fr.fgCode, { total: 0, added: 0, removed: 0, changed: 0, name: fr.fgName, ver: fr.fgVersion });
          var stObj = fgStats.get(fr.fgCode);
          stObj.total++;
          if (fr.status === 'NEW ADDED') stObj.added++;
          else if (fr.status === 'REMOVED') stObj.removed++;
          else if (fr.status === 'INCREASED' || fr.status === 'DECREASED' || fr.status === 'UOM CHANGE') stObj.changed++;
        }
      }

      var lastFg = '';
      var bodyParts = [];
      for (var i = 0; i < pageSlice.length; i++) {
        var r = pageSlice[i];
        if (_groupByFg && r.fgCode !== lastFg) {
          lastFg = r.fgCode;
          var gs = fgStats.get(r.fgCode);
          var vrGrp = valByFgDiff.get(r.fgCode);
          var valBadgeGrp = vrGrp
            ? (' &nbsp;•&nbsp; Extend RM Total Value: <strong>' + fmtValue(vrGrp.currTotalValue) + '</strong> ' +
                (vrGrp.currValueMismatch
                  ? ('<span class="mfg-badge mfg-st-removed">❌ EBS: ' + fmtValue(vrGrp.sourceRmCost) + '</span>')
                  : (vrGrp.sourceRmCost != null ? '<span class="mfg-badge mfg-st-new">✅ EBS Match</span>' : '')))
            : '';
          bodyParts.push(
            '<tr class="mfg-group-row"><td colspan="14">' +
              '📦 FG ' + esc(r.fgCode) + ' — ' + esc(gs.name) + ' <span style="font-weight:600;color:var(--mfg-text-dim);">(' + esc(gs.ver) + ')</span>' +
              ' &nbsp;•&nbsp; ' + gs.total + ' items' +
              valBadgeGrp +
              ' &nbsp;<span class="mfg-badge mfg-st-new">+' + gs.added + ' Added</span>' +
              ' <span class="mfg-badge mfg-st-removed">-' + gs.removed + ' Removed</span>' +
              ' <span class="mfg-badge mfg-st-increased">' + gs.changed + ' Modified</span>' +
            '</td></tr>'
          );
        }
        var diffHtml = r.uomConflict
          ? '<span class="mfg-badge mfg-st-uom">' + esc(r.prevUom) + ' → ' + esc(r.currUom) + '</span>'
          : (r.qtyDiff > 1e-9 ? '<span class="mfg-diff-pos">+' + fmtQty(r.qtyDiff) + ' ' + esc(r.uom) + '</span>'
            : (r.qtyDiff < -1e-9 ? '<span class="mfg-diff-neg">' + fmtQty(r.qtyDiff) + ' ' + esc(r.uom) + '</span>'
              : '<span style="color:var(--mfg-text-dim);">0</span>'));
        var uomDisplay = r.uomConflict ? esc(r.prevUom + ' / ' + r.currUom) : esc(r.uom);

        bodyParts.push(
          '<tr class="mfg-data-row" data-ridx="' + (start + i) + '">' +
            '<td>' + (start + i + 1) + '</td>' +
            '<td><span class="mfg-minor-tag">' + esc(r.minorCategory || 'GENERAL / OTHERS') + '</span></td>' +
            '<td class="mfg-fg-code">' + esc(r.parentCode || r.fgCode) + '</td>' +
            '<td class="mfg-mx-parent-name">' + esc(r.parentName || r.fgName || '') + '</td>' +
            '<td class="mfg-fg-code">' + esc(r.itemCode) + (r.currLineCount > 1 ? ' <span title="Aggregated from ' + r.currLineCount + ' BOM lines" style="font-size:9.5px;color:#f59e0b;">×' + r.currLineCount + '</span>' : '') + '</td>' +
            '<td>' + esc(r.itemDesc) + '</td>' +
            '<td style="min-width:190px;"><div class="mfg-fg-code">' + esc(r.fgCode) + '</div><div class="mfg-fg-meta">' + esc(r.fgName || '') + '</div></td>' +
            '<td>' + esc(r.fgVersion) + '</td>' +
            '<td>' + catBadgeHtml(r.category) + '</td>' +
            '<td><strong>' + uomDisplay + '</strong></td>' +
            '<td class="mfg-num">' + fmtQty(r.prevQty) + '</td>' +
            '<td class="mfg-num">' + fmtQty(r.currQty) + '</td>' +
            '<td class="mfg-num">' + diffHtml + '</td>' +
            '<td>' + statusBadgeHtml(r.status) + '</td>' +
          '</tr>'
        );
      }

      wrap.innerHTML = '<table class="mfg-table">' + buildColGroupHtml(14, 'comparison') + thead + '<tbody>' + bodyParts.join('') + '</tbody></table>';
      var dTblEl = wrap.querySelector('table');
      if (dTblEl) attachColumnResizers(wrap, dTblEl, 'comparison', Array.prototype.slice.call(dTblEl.querySelectorAll('thead th')));
      wrap.querySelectorAll('th[data-sort]').forEach(function (th) {
        th.onclick = function (e) {
          if (_justResized) return;
          if (e.target && e.target.closest && e.target.closest('.mfg-th-filter-btn, .mfg-col-resizer')) return;
          var col = th.dataset.sort;
          if (_sort.col === col) _sort.dir = _sort.dir === 'asc' ? 'desc' : 'asc';
          else { _sort.col = col; _sort.dir = (col === 'prevQty' || col === 'currQty' || col === 'qtyDiff') ? 'desc' : 'asc'; }
          applyFiltersAndRender();
        };
      });
      wrap.querySelectorAll('.mfg-th-filter-btn').forEach(function (btn) {
        btn.onclick = function (e) {
          e.stopPropagation();
          openColFilterPopover(btn, btn.dataset.colfilter, btn.dataset.collabel || btn.dataset.colfilter, 'comparison');
        };
      });
      wrap.querySelectorAll('tr[data-ridx]').forEach(function (tr) {
        tr.onclick = function () {
          openItemDetailModal(_filteredRows[Number(tr.dataset.ridx)]);
        };
      });
    }

    // Apply Fit-1-Page / Fit-Width scaling after DOM table render when in Full Table Mode
    if (_isFullTableMode) {
      applyFullTableFitScale();
    }

    // Render Pagination Bar
    if (pagBar) {
      var shownTo = showAll ? total : Math.min(total, start + effectiveSize);
      pagBar.innerHTML =
        '<div class="mfg-pag-left">' +
          '<span>Showing <strong>' + (start + 1).toLocaleString('en-US') + '–' + shownTo.toLocaleString('en-US') + '</strong> of <strong>' + total.toLocaleString('en-US') + '</strong> records' + (showAll ? ' <span class="mfg-badge mfg-st-new">ALL VISIBLE</span>' : '') + '</span>' +
          '<button type="button" class="mfg-btn mfg-btn-sm mfg-btn-fulltable' + (_isFullTableMode ? ' is-active' : '') + '" id="mfgBtnFullTable" title="' + (_isFullTableMode ? 'Exit Full Table View (Esc)' : 'Expand table to full screen on this page with frozen header') + '">' +
            (_isFullTableMode ? '✕ Exit Full Table' : '⛶ Show Full Table') +
          '</button>' +
        '</div>' +
        '<div class="mfg-row">' +
          '<select class="mfg-select" id="mfgPageSizeSel" style="padding:4px 8px;font-size:11.5px;">' +
            '<option value="0" ' + (_pageSize === 0 ? 'selected' : '') + '>All Items (100%)</option>' +
            [100, 250, 500, 1000].map(function (sz) {
              return '<option value="' + sz + '" ' + (_pageSize === sz ? 'selected' : '') + '>' + sz + ' / page</option>';
            }).join('') +
          '</select>' +
          '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgPagePrev" ' + (_page <= 1 ? 'disabled' : '') + '>◀ Prev</button>' +
          '<span>Page <strong>' + _page + '</strong> / ' + totalPages + '</span>' +
          '<button type="button" class="mfg-btn mfg-btn-sm" id="mfgPageNext" ' + (_page >= totalPages ? 'disabled' : '') + '>Next ▶</button>' +
        '</div>';
      var ftBtn = document.getElementById('mfgBtnFullTable');
      if (ftBtn) {
        ftBtn.onclick = function () { setFullTableMode(!_isFullTableMode); };
      }
      document.getElementById('mfgPageSizeSel').onchange = function (e) {
        var val = Number(e.target.value);
        _pageSize = isNaN(val) ? 0 : val;
        if (_isFullTableMode) _prevPageSizeBeforeFull = _pageSize;
        _page = 1;
        renderResultsTable();
      };
      document.getElementById('mfgPagePrev').onclick = function () {
        if (_page > 1) { _page--; renderResultsTable(); }
      };
      document.getElementById('mfgPageNext').onclick = function () {
        if (_page < totalPages) { _page++; renderResultsTable(); }
      };
    }
  }

  // ── Row-Click Detailed Modals ──────────────────────────────────────────────
  function closeDetailModal() {
    var existing = document.getElementById('mfgDetailModal');
    if (existing) existing.remove();
  }

  function openItemDetailModal(r) {
    if (!r) return;
    closeDetailModal();
    var crossFg = _allRows.filter(function (x) { return x.itemCode === r.itemCode; });
    var linesHtml = function (lines, title) {
      if (!lines || !lines.length) return '<div style="color:var(--mfg-text-dim);font-size:11.5px;">No lines in ' + title + '.</div>';
      return '<table class="mfg-sel-table"><thead><tr><th>SL</th><th>Qty</th><th>UOM</th><th>Price</th><th>Value</th><th>Store / Locator</th></tr></thead><tbody>' +
        lines.map(function (ln) {
          return '<tr><td>' + esc(ln.SL || '') + '</td><td class="mfg-num">' + fmtQty(ln.Qty) + '</td><td>' + esc(normUom(ln.UOM)) + '</td><td class="mfg-num">' + fmtQty(ln.Price) + '</td><td class="mfg-num">' + fmtQty(ln.Value) + '</td><td>' + esc((ln.ItemSource || ln.itemSource || ln.Source || ln.Store || '') + (ln.Locator ? ' / ' + ln.Locator : '')) + '</td></tr>';
        }).join('') + '</tbody></table>';
    };

    var div = document.createElement('div');
    div.id = 'mfgDetailModal';
    div.className = 'mfg-modal-backdrop';
    div.innerHTML =
      '<div class="mfg-modal">' +
        '<div class="mfg-modal-head">' +
          '<div><div style="font-weight:800;font-size:15px;">Item ' + esc(r.itemCode) + ' — Detailed Comparison</div><div style="font-size:11.5px;color:#cbd5e1;">' + esc(r.itemDesc) + '</div></div>' +
          '<button type="button" id="mfgModalClose" style="background:rgba(255,255,255,0.16);border:none;color:#fff;width:30px;height:30px;border-radius:7px;cursor:pointer;font-size:16px;">✕</button>' +
        '</div>' +
        '<div class="mfg-modal-body">' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;">' +
            '<div class="mfg-subbox"><div class="mfg-kpi-label">FG Code</div><strong>' + esc(r.fgCode) + '</strong></div>' +
            '<div class="mfg-subbox"><div class="mfg-kpi-label">Versions</div><strong>' + esc(r.prevVersion) + ' → ' + esc(r.fgVersion) + '</strong></div>' +
            '<div class="mfg-subbox"><div class="mfg-kpi-label">Category / UOM</div><strong>' + esc(r.category) + ' • ' + esc(r.uom) + '</strong></div>' +
            '<div class="mfg-subbox"><div class="mfg-kpi-label">Status</div>' + statusBadgeHtml(r.status) + '</div>' +
            '<div class="mfg-subbox"><div class="mfg-kpi-label">Prev Qty</div><strong>' + fmtQty(r.prevQty) + '</strong></div>' +
            '<div class="mfg-subbox"><div class="mfg-kpi-label">Curr Qty</div><strong>' + fmtQty(r.currQty) + '</strong></div>' +
          '</div>' +
          '<div><strong>Current BOM Lines (' + r.currLineCount + '):</strong>' + linesHtml(r.currLines, 'Current BOM') + '</div>' +
          '<div><strong>Previous BOM Lines (' + r.prevLineCount + '):</strong>' + linesHtml(r.prevLines, 'Previous BOM') + '</div>' +
          '<div><strong>Usage Across Selected FGs (' + crossFg.length + '):</strong>' +
            '<table class="mfg-sel-table"><thead><tr><th>FG Code</th><th>Version</th><th>UOM</th><th class="mfg-num">Prev Qty</th><th class="mfg-num">Curr Qty</th><th>Status</th></tr></thead><tbody>' +
            crossFg.map(function (x) {
              return '<tr><td class="mfg-fg-code">' + esc(x.fgCode) + '</td><td>' + esc(x.fgVersion) + '</td><td>' + esc(x.uom) + '</td><td class="mfg-num">' + fmtQty(x.prevQty) + '</td><td class="mfg-num">' + fmtQty(x.currQty) + '</td><td>' + statusBadgeHtml(x.status) + '</td></tr>';
            }).join('') + '</tbody></table>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(div);
    div.onclick = function (e) { if (e.target === div) closeDetailModal(); };
    document.getElementById('mfgModalClose').onclick = closeDetailModal;
  }

  function openMatrixDetailModal(mx) {
    if (!mx) return;
    closeDetailModal();
    var fgRowsHtml = _matrixCols.map(function (c) {
      var cell = mx.cells[c.fgCode];
      var fgLabel = '<div class="mfg-fg-code">' + esc(c.fgCode) + '</div><div class="mfg-fg-meta">' + esc(c.fgName || '') + '</div>';
      if (!cell) {
        return '<tr><td class="mfg-sel-fg-cell">' + fgLabel + '</td><td>' + esc(c.version) + '</td><td>—</td><td class="mfg-num">0</td><td class="mfg-num"><strong>0</strong></td><td class="mfg-num">0</td><td>—</td><td><span class="mfg-badge mfg-st-unchanged">NOT IN BOM</span></td></tr>';
      }
      var diffTxt = cell.uomConflict ? ((cell.prevUom || '?') + ' → ' + (cell.currUom || cell.uom)) : (cell.qtyDiff == null ? '0' : ((cell.qtyDiff > 0 ? '+' : '') + fmtQty(cell.qtyDiff)));
      var uomTxt = cell.uomConflict ? ((cell.prevUom || '?') + ' / ' + (cell.currUom || cell.uom)) : cell.uom;
      var lineBadge = cell.currLineCount > 1 ? ('<strong style="color:#d97706;">' + cell.currLineCount + ' lines</strong>') : String(cell.currLineCount || 0);
      return '<tr><td class="mfg-sel-fg-cell">' + fgLabel + '</td><td>' + esc(c.version) + '</td><td>' + esc(uomTxt) + '</td><td class="mfg-num">' + fmtQty(cell.prevQty) + '</td><td class="mfg-num"><strong>' + fmtQty(cell.currQty) + '</strong></td><td class="mfg-num">' + esc(diffTxt) + '</td><td>' + lineBadge + '</td><td>' + statusBadgeHtml(cell.status) + '</td></tr>';
    }).join('');

    var rawSectionsHtml = _matrixCols.map(function (c) {
      var cell = mx.cells[c.fgCode];
      if (!cell || !cell.currLines || !cell.currLines.length) return '';
      if (cell.currLines.length === 1 && !cell.prevLines.length) return '';
      var currTbl = '<table class="mfg-sel-table"><thead><tr><th>SL</th><th>Qty</th><th>UOM</th><th>Price</th><th>Value</th><th>Source / Locator</th></tr></thead><tbody>' +
        cell.currLines.map(function (ln) {
          return '<tr><td>' + esc(ln.SL || '') + '</td><td class="mfg-num">' + fmtQty(ln.Qty) + '</td><td>' + esc(normUom(ln.UOM)) + '</td><td class="mfg-num">' + fmtQty(ln.Price) + '</td><td class="mfg-num">' + fmtQty(ln.Value) + '</td><td>' + esc((ln.ItemSource || ln.itemSource || ln.Source || ln.Store || '') + (ln.Locator ? ' / ' + ln.Locator : '')) + '</td></tr>';
        }).join('') +
        (cell.currLines.length > 1
          ? '<tr style="font-weight:800;background:var(--mfg-card-alt);"><td>SUM</td><td class="mfg-num">' + fmtQty(cell.currQty) + '</td><td>' + esc(cell.uom) + '</td><td colspan="3" style="text-align:left;">' + cell.currLines.length + ' raw EBS Extend BOM lines aggregated into 1 unified RM row</td></tr>'
          : '') +
        '</tbody></table>';
      return '<div style="margin-top:8px;"><strong>Raw EBS Extend BOM Lines — FG ' + esc(c.fgCode) + ' (' + esc(c.version) + ', ' + cell.currLines.length + ' line' + (cell.currLines.length > 1 ? 's' : '') + '):</strong>' + currTbl + '</div>';
    }).join('');

    var div = document.createElement('div');
    div.id = 'mfgDetailModal';
    div.className = 'mfg-modal-backdrop';
    div.innerHTML =
      '<div class="mfg-modal">' +
        '<div class="mfg-modal-head">' +
          '<div><div style="font-weight:800;font-size:15px;">Item ' + esc(mx.itemCode) + ' — Side-by-Side FG Matrix Detail</div><div style="font-size:11.5px;color:#cbd5e1;">' + esc(mx.itemName) + ' • ' + esc(mx.minorCategory || 'GENERAL / OTHERS') + ' • ' + esc(mx.uom) + ' • ' + esc(mx.category) + '</div></div>' +
          '<button type="button" id="mfgModalClose" style="background:rgba(255,255,255,0.16);border:none;color:#fff;width:30px;height:30px;border-radius:7px;cursor:pointer;font-size:16px;">✕</button>' +
        '</div>' +
        '<div class="mfg-modal-body">' +
          '<div><strong>Used in:</strong> ' + mx.fgCount + ' / ' + _matrixCols.length + ' selected FG(s)' + (mx.hasDiffAcrossFgs ? ' &nbsp;<span class="mfg-badge mfg-st-increased">QTY DIFFERS ACROSS FGs</span>' : '') + (mx.hasUomMismatch ? ' &nbsp;<span class="mfg-badge mfg-st-uom">UOM MISMATCH</span>' : '') + (mx.maxCurrLineCount > 1 ? (' &nbsp;<span class="mfg-mline-badge">Multi-line RM (×' + mx.maxCurrLineCount + ')</span>') : '') + '</div>' +
          '<div style="font-size:12px;"><strong>Parent Code:</strong> <span class="mfg-fg-code">' + esc(mx.parentCode || '—') + '</span> &nbsp;•&nbsp; <strong>Parent Name:</strong> ' + esc(mx.parentName || '—') + '</div>' +
          '<table class="mfg-sel-table"><thead><tr><th>FG Code &amp; Model Name</th><th>Version</th><th>UOM</th><th class="mfg-num">Prev Qty</th><th class="mfg-num">Curr Qty</th><th class="mfg-num">Diff</th><th>EBS Lines</th><th>Status</th></tr></thead><tbody>' + fgRowsHtml + '</tbody></table>' +
          rawSectionsHtml +
        '</div>' +
      '</div>';
    document.body.appendChild(div);
    div.onclick = function (e) { if (e.target === div) closeDetailModal(); };
    document.getElementById('mfgModalClose').onclick = closeDetailModal;
  }

  function openRawBomLinesModal(fgCode) {
    var target = String(fgCode || '').trim();
    var rep = _validationReport.find(function (v) { return v.fgCode === target; });
    if (!rep) return;
    closeDetailModal();

    var lines = rep.rawCurrLines || [];
    var countsByRm = new Map();
    for (var i = 0; i < lines.length; i++) {
      var rc = String(lines[i].RmCode || '').trim();
      countsByRm.set(rc, (countsByRm.get(rc) || 0) + 1);
    }

    var div = document.createElement('div');
    div.id = 'mfgDetailModal';
    div.className = 'mfg-modal-backdrop';
    var matchBadge = rep.hasDiscrepancy
      ? '<span class="mfg-badge mfg-st-removed">❌ DISCREPANCY</span>'
      : '<span class="mfg-badge mfg-st-new">✅ EXACT MATCH (' + rep.rawLoadedCount + ' / ' + (rep.sourceTotalRmCount != null ? rep.sourceTotalRmCount : rep.rawLoadedCount) + ')</span>';

    div.innerHTML =
      '<div class="mfg-modal" style="max-width:1180px;">' +
        '<div class="mfg-modal-head">' +
          '<div><div style="font-weight:800;font-size:15px;">Raw EBS Extend BOM Lines — FG ' + esc(rep.fgCode) + ' (' + esc(rep.currVersion) + ')</div><div style="font-size:11.5px;color:#cbd5e1;">' + esc(rep.fgName) + (rep.currSourceFile ? (' • ' + esc(rep.currSourceFile)) : '') + (rep.currActiveMonth ? (' • ' + esc(rep.currActiveMonth)) : '') + '</div></div>' +
          '<button type="button" id="mfgModalClose" style="background:rgba(255,255,255,0.16);border:none;color:#fff;width:30px;height:30px;border-radius:7px;cursor:pointer;font-size:16px;">✕</button>' +
        '</div>' +
        '<div class="mfg-modal-body">' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;background:var(--mfg-card-alt);border:1px solid var(--mfg-border-soft);padding:10px 12px;border-radius:8px;font-size:12px;">' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">' +
              matchBadge +
              '<span><strong>Raw EBS Lines:</strong> ' + rep.rawLoadedCount + '</span>' +
              '<span><strong>Unique Active RMs:</strong> ' + rep.uniqueActiveCount + '</span>' +
              '<span><strong>Multi-Line RMs:</strong> ' + rep.multiLineRmCount + ' (+' + rep.dupExtraLineCount + ' extra lines summed)</span>' +
              '<span><strong>Removed vs Prev:</strong> ' + rep.removedCount + '</span>' +
              '<span><strong>Extend RM Total Value:</strong> ' + fmtValue(rep.currTotalValue) + (rep.sourceRmCost != null ? (' (EBS: ' + fmtValue(rep.sourceRmCost) + (rep.currValueMismatch ? ' ❌ MISMATCH' : ' ✅ MATCH') + ')') : '') + '</span>' +
            '</div>' +
            '<div class="mfg-row">' +
              '<input type="text" id="mfgRawSearch" class="mfg-input" placeholder="Filter RM code or name..." style="padding:5px 9px;font-size:11.5px;min-width:190px;">' +
              '<button type="button" class="mfg-btn mfg-btn-success mfg-btn-sm" id="mfgRawExportBtn">⬇ Export ' + lines.length + ' Lines</button>' +
            '</div>' +
          '</div>' +
          '<div style="max-height:54vh;overflow:auto;border:1px solid var(--mfg-border-soft);border-radius:8px;">' +
            '<table class="mfg-sel-table"><thead><tr><th>SL</th><th>Parent Code</th><th style="text-align:left;">Parent Name</th><th>RM Code</th><th>Lines</th><th style="text-align:left;">Item Description</th><th>UOM</th><th class="mfg-num">Qty</th><th class="mfg-num">Price</th><th class="mfg-num">Value</th><th>Source / Locator</th></tr></thead><tbody id="mfgRawLinesTbody"></tbody></table>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(div);
    div.onclick = function (e) { if (e.target === div) closeDetailModal(); };
    document.getElementById('mfgModalClose').onclick = closeDetailModal;

    function renderRawRows(q) {
      var term = String(q || '').trim().toLowerCase();
      var tbody = document.getElementById('mfgRawLinesTbody');
      if (!tbody) return;
      var filtered = !term ? lines : lines.filter(function (ln) {
        return (String(ln.RmCode || '') + ' ' + String(ln.RmName || '') + ' ' + String(ln.ItemSource || ln.itemSource || ln.Source || ln.Store || '')).toLowerCase().indexOf(term) !== -1;
      });
      tbody.innerHTML = filtered.map(function (ln, idx) {
        var rc = String(ln.RmCode || '').trim();
        var cnt = countsByRm.get(rc) || 1;
        var pInfo = {
          code: ln._resolvedParentCode || ln.ParentCode || ln.ParentItemCode || '',
          name: ln._resolvedParentName || ln.ParentName || ln.ParentItemName || ''
        };
        var pCodeDisp = pInfo.code ? esc(pInfo.code) : '<span style="color:var(--mfg-text-dim);" title="Real EBS Extend BOM Details Parent Code not loaded">—</span>';
        var pNameDisp = pInfo.name ? esc(pInfo.name) : '<span style="color:var(--mfg-text-dim);" title="Click Import EBS Parents to load exact EBS Parent Name">Pending EBS Sync</span>';
        return '<tr' + (cnt > 1 ? ' style="background:rgba(245,158,11,0.08);"' : '') + '>' +
          '<td>' + esc(ln.SL || (idx + 1)) + '</td>' +
          '<td class="mfg-fg-code">' + pCodeDisp + '</td>' +
          '<td style="text-align:left;">' + pNameDisp + '</td>' +
          '<td class="mfg-fg-code">' + esc(rc) + '</td>' +
          '<td>' + (cnt > 1 ? ('<span class="mfg-mline-badge">×' + cnt + '</span>') : '1') + '</td>' +
          '<td style="text-align:left;">' + esc(ln.RmName || '') + '</td>' +
          '<td><strong>' + esc(normUom(ln.UOM)) + '</strong></td>' +
          '<td class="mfg-num">' + fmtQty(ln.Qty) + '</td>' +
          '<td class="mfg-num">' + fmtQty(ln.Price) + '</td>' +
          '<td class="mfg-num">' + fmtQty(ln.Value) + '</td>' +
          '<td>' + esc((ln.Store || ln.MinorCategory || '') + (ln.Locator ? ' / ' + ln.Locator : '')) + '</td>' +
        '</tr>';
      }).join('');
    }
    renderRawRows('');
    document.getElementById('mfgRawSearch').oninput = function (e) { renderRawRows(e.target.value); };
    document.getElementById('mfgRawExportBtn').onclick = function () { exportReport('rawlines', rep.fgCode); };
  }

  function openUniqueDetailModal(u) {
    if (!u) return;
    closeDetailModal();
    var div = document.createElement('div');
    div.id = 'mfgDetailModal';
    div.className = 'mfg-modal-backdrop';
    div.innerHTML =
      '<div class="mfg-modal">' +
        '<div class="mfg-modal-head">' +
          '<div><div style="font-weight:800;font-size:15px;">Unique Item ' + esc(u.itemCode) + ' (' + esc(u.uom) + ')</div><div style="font-size:11.5px;color:#cbd5e1;">' + esc(u.itemDesc) + '</div></div>' +
          '<button type="button" id="mfgModalClose" style="background:rgba(255,255,255,0.16);border:none;color:#fff;width:30px;height:30px;border-radius:7px;cursor:pointer;font-size:16px;">✕</button>' +
        '</div>' +
        '<div class="mfg-modal-body">' +
          '<div><strong>Total FG Usage:</strong> ' + u.fgCount + ' FG &nbsp;•&nbsp; <strong>Total Consolidated Qty (Same UOM):</strong> ' + fmtQty(u.totalCurrQty) + ' ' + esc(u.uom) + '</div>' +
          '<table class="mfg-sel-table"><thead><tr><th>FG Code</th><th>BOM Version</th><th class="mfg-num">Prev Qty</th><th class="mfg-num">Curr Qty</th><th class="mfg-num">Diff</th><th>Status</th></tr></thead><tbody>' +
            u.breakdown.map(function (b) {
              return '<tr><td class="mfg-fg-code">' + esc(b.fgCode) + '</td><td>' + esc(b.fgVersion) + '</td><td class="mfg-num">' + fmtQty(b.prevQty) + '</td><td class="mfg-num">' + fmtQty(b.currQty) + '</td><td class="mfg-num">' + (b.qtyDiff == null ? 'UOM!' : fmtQty(b.qtyDiff)) + '</td><td>' + statusBadgeHtml(b.status) + '</td></tr>';
            }).join('') +
          '</tbody></table>' +
        '</div>' +
      '</div>';
    document.body.appendChild(div);
    div.onclick = function (e) { if (e.target === div) closeDetailModal(); };
    document.getElementById('mfgModalClose').onclick = closeDetailModal;
  }

  // ── 8-Mode Excel Export (SheetJS + CSV fallback) ───────────────────────────
  function mapRowForExport(r, idx) {
    return {
      'SL': idx + 1,
      'Minor Category': r.minorCategory || resolveMinorCategory(r.itemCode, r.itemDesc),
      'Parent Code': r.parentCode || '',
      'Parent Name': r.parentName || '',
      'Item Code': r.itemCode,
      'Item Description': r.itemDesc,
      'FG Item Code': r.fgCode,
      'FG Name': r.fgName,
      'Org': r.fgOrg,
      'Previous Version': r.prevVersion,
      'Current Version': r.fgVersion,
      'Item Category': r.category,
      'UOM': r.uomConflict ? (r.prevUom + ' -> ' + r.currUom) : r.uom,
      'Previous Qty': r.prevQty,
      'Current Qty': r.currQty,
      'Qty Difference': r.uomConflict ? 'UOM CHANGE' : (r.qtyDiff == null ? '' : Number(r.qtyDiff.toFixed(6))),
      'Change Status': r.status
    };
  }

  function exportReport(mode, onlyFgCode) {
    if (!_allRows.length) { alert('Run Compare BOM first before exporting.'); return; }
    var XLSX = window.XLSX;
    var stamp = new Date().toISOString().slice(0, 10);
    var fname = 'Walton_MultiFG_BOM_' + mode + '_' + stamp + '.xlsx';

    var writeSheets = function (sheets) {
      if (XLSX && XLSX.utils && XLSX.writeFile) {
        var wb = XLSX.utils.book_new();
        sheets.forEach(function (sh) {
          var safeName = String(sh.name || 'Sheet').replace(/[:\\/?*\[\]]/g, '_').slice(0, 31);
          var ws = XLSX.utils.json_to_sheet(sh.rows.length ? sh.rows : [{ Info: 'No records' }]);
          XLSX.utils.book_append_sheet(wb, ws, safeName);
        });
        XLSX.writeFile(wb, fname);
      } else {
        // CSV fallback
        var first = sheets[0].rows;
        if (!first.length) return;
        var cols = Object.keys(first[0]);
        var csv = [cols.join(',')].concat(first.map(function (row) {
          return cols.map(function (c) { return '"' + String(row[c] == null ? '' : row[c]).replace(/"/g, '""') + '"'; }).join(',');
        })).join('\n');
        var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fname.replace('.xlsx', '.csv');
        a.click();
      }
    };

    if (mode === 'matrix') {
      // 5-tier merged-header Excel export matching the dashboard layout (respects removed columns only when in Full Table View)
      var expShow = function (k) { return !_isFullTableMode || !isColHiddenInView(k, 'matrix', true); };
      var expFgCols = _matrixCols.filter(function (c) { return expShow('FG:' + c.fgCode); });
      var fixedDefs = [
        { key: 'sl', label: 'SL. No.', w: 8 },
        { key: 'minorCategory', label: 'Minor Category', w: 24 },
        { key: 'parentCode', label: 'Parent Code', w: 14 },
        { key: 'parentName', label: 'Parent Name', w: 36 },
        { key: 'itemCode', label: 'Item Code', w: 14 },
        { key: 'itemName', label: 'Item Name / Description', w: 44 },
        { key: 'uom', label: 'UOM', w: 9 },
        { key: 'category', label: 'Import/Local', w: 14 }
      ].filter(function (d) { return expShow(d.key); });

      var r0 = fixedDefs.map(function (d) { return d.label; });
      var r1 = fixedDefs.map(function () { return ''; });
      var r2 = fixedDefs.map(function () { return ''; });
      var r3 = fixedDefs.map(function () { return ''; });
      var r4 = fixedDefs.map(function () { return ''; });
      expFgCols.forEach(function (c) {
        r0.push('Extend RM Total Value: ' + fmtValue(c.currTotalValue) + (c.currValueMismatch ? ' (MISMATCH vs EBS ' + fmtValue(c.sourceRmCost) + ')' : (c.sourceRmCost != null ? ' (EBS Verified)' : '')));
        r1.push(c.fgCode);
        r2.push(c.fgName || c.fgCode);
        r3.push(c.version || 'Standard');
        r4.push('Qty');
      });
      var aoa = [r0, r1, r2, r3, r4];
      _filteredMatrixRows.forEach(function (mx, i) {
        var valMap = {
          sl: i + 1,
          minorCategory: mx.minorCategory || 'GENERAL / OTHERS',
          parentCode: mx.parentCode || '',
          parentName: mx.parentName || '',
          itemCode: mx.itemCode,
          itemName: mx.itemName,
          uom: mx.hasUomMismatch ? Array.from(mx.uoms).join('/') : mx.uom,
          category: mx.category
        };
        var rowArr = fixedDefs.map(function (d) { return valMap[d.key]; });
        expFgCols.forEach(function (c) {
          var cell = mx.cells[c.fgCode];
          if (!cell || (cell.currQty <= 1e-12 && !cell.uomConflict)) rowArr.push(0);
          else if (cell.uomConflict || mx.hasUomMismatch) rowArr.push(cell.currQty + ' ' + cell.uom);
          else rowArr.push(Number(cell.currQty.toFixed(6)));
        });
        aoa.push(rowArr);
      });
      if (XLSX && XLSX.utils && XLSX.writeFile) {
        var wbM = XLSX.utils.book_new();
        var wsM = XLSX.utils.aoa_to_sheet(aoa);
        wsM['!merges'] = fixedDefs.map(function (_, ci) {
          return { s: { r: 0, c: ci }, e: { r: 4, c: ci } };
        });
        wsM['!cols'] = fixedDefs.map(function (d) { return { wch: d.w }; }).concat(expFgCols.map(function () { return { wch: 30 }; }));
        XLSX.utils.book_append_sheet(wbM, wsM, 'Multi_FG_Matrix');
        XLSX.writeFile(wbM, fname);
      } else {
        var csvM = aoa.map(function (rw) { return rw.map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
        var bl = new Blob([csvM], { type: 'text/csv;charset=utf-8;' });
        var lnk = document.createElement('a');
        lnk.href = URL.createObjectURL(bl);
        lnk.download = fname.replace('.xlsx', '.csv');
        lnk.click();
      }
    } else if (mode === 'all') {
      writeSheets([{ name: 'All Comparison', rows: _allRows.map(mapRowForExport) }]);
    } else if (mode === 'filtered') {
      writeSheets([{ name: 'Filtered Comparison', rows: _filteredRows.map(mapRowForExport) }]);
    } else if (mode === 'new') {
      writeSheets([{ name: 'New Added', rows: _allRows.filter(function (r) { return r.status === 'NEW ADDED'; }).map(mapRowForExport) }]);
    } else if (mode === 'removed') {
      writeSheets([{ name: 'Removed', rows: _allRows.filter(function (r) { return r.status === 'REMOVED'; }).map(mapRowForExport) }]);
    } else if (mode === 'qtychange') {
      writeSheets([{ name: 'Qty Inc-Dec', rows: _allRows.filter(function (r) { return r.status === 'INCREASED' || r.status === 'DECREASED'; }).map(mapRowForExport) }]);
    } else if (mode === 'unique') {
      var uRows = _filteredUniqueRows.map(function (u, i) {
        return {
          'SL': i + 1,
          'Minor Category': u.minorCategory || resolveMinorCategory(u.itemCode, u.itemDesc),
          'Item Code': u.itemCode,
          'Item Description': u.itemDesc,
          'Item Category': u.category,
          'UOM': u.uom,
          'Total FG Usage': u.fgCount,
          'Common / Unique': u.isCommon ? 'COMMON' : 'UNIQUE',
          'FG-wise Qty Breakdown': u.breakdownText,
          'Total Consolidated Qty': Number(u.totalCurrQty.toFixed(6))
        };
      });
      writeSheets([{ name: 'Unique Item Analysis', rows: uRows }]);
    } else if (mode === 'fgwise') {
      var sheets = [];
      _selectedFgs.forEach(function (_, fgCode) {
        var fRows = _allRows.filter(function (r) { return r.fgCode === fgCode; }).map(mapRowForExport);
        sheets.push({ name: 'FG_' + fgCode, rows: fRows });
      });
      writeSheets(sheets);
    } else if (mode === 'rawlines') {
      var targetReports = onlyFgCode
        ? _validationReport.filter(function (v) { return v.fgCode === String(onlyFgCode).trim(); })
        : _validationReport;
      var rawRows = [];
      var valSummary = [];
      targetReports.forEach(function (rep) {
        valSummary.push({
          'FG Code': rep.fgCode,
          'FG Name': rep.fgName,
          'Current Version': rep.currVersion,
          'Previous Version': rep.prevVersion,
          'Source TotalRMCount': rep.sourceTotalRmCount == null ? 'N/A' : rep.sourceTotalRmCount,
          'Raw Lines Loaded': rep.rawLoadedCount,
          'Invalid Lines Skipped': rep.invalidLineCount,
          'Unique Active RMs': rep.uniqueActiveCount,
          'Multi-Line RM Codes': rep.multiLineRmCount,
          'Extra Summed Lines': rep.dupExtraLineCount,
          'Removed vs Prev': rep.removedCount,
          'Union Master Count': rep.unionMasterCount,
          'Extend RM Total Value (Dashboard)': Number((rep.currTotalValue || 0).toFixed(4)),
          'Extend RM Total Value (EBS Source)': rep.sourceRmCost == null ? 'N/A' : rep.sourceRmCost,
          'Value Diff (BDT)': rep.currValueDiff == null ? 'N/A' : Number(rep.currValueDiff.toFixed(4)),
          'Value Verified': rep.currValueMismatch ? 'MISMATCH' : (rep.sourceRmCost == null ? 'NO SOURCE COST' : 'OK (MATCHED)'),
          'Source Count Match': rep.hasDiscrepancy ? 'DISCREPANCY' : 'OK (100%)'
        });
        (rep.rawCurrLines || []).forEach(function (ln, idx) {
          var pInfoExp = {
            code: ln._resolvedParentCode || ln.ParentCode || ln.ParentItemCode || '',
            name: ln._resolvedParentName || ln.ParentName || ln.ParentItemName || ''
          };
          rawRows.push({
            'FG Code': rep.fgCode,
            'Version': rep.currVersion,
            'SL': ln.SL || (idx + 1),
            'Parent Code': pInfoExp.code,
            'Parent Name': pInfoExp.name,
            'RM Code': String(ln.RmCode || '').trim(),
            'Item Description': ln.RmName || '',
            'UOM': normUom(ln.UOM),
            'Qty': parseFloat(ln.Qty) || 0,
            'Price': parseFloat(ln.Price) || 0,
            'Value': parseFloat(ln.Value) || 0,
            'Source': ln.ItemSource || ln.itemSource || ln.Source || ln.Store || '',
            'Locator': ln.Locator || ''
          });
        });
      });
      writeSheets([
        { name: 'Raw_EBS_Lines', rows: rawRows },
        { name: 'Validation_Summary', rows: valSummary }
      ]);
    } else if (mode === 'uom') {
      var uSheets = [];
      _availableUoms.forEach(function (uom) {
        var rows = _allRows.filter(function (r) { return r.uom === uom; }).map(mapRowForExport);
        if (rows.length) uSheets.push({ name: 'UOM_' + uom, rows: rows });
      });
      writeSheets(uSheets.length ? uSheets : [{ name: 'UOM Report', rows: [] }]);
    }
  }

  // ── Executive Print / Save-as-PDF (Current Filtered View) ──────────────────
  function buildActiveFilterSummaryText(viewMode) {
    var parts = [];
    if (_filters.search && _filters.search.trim()) parts.push('Search: "' + _filters.search.trim() + '"');
    if (_filters.uom !== 'ALL') parts.push('UOM: ' + _filters.uom);
    if (_filters.category !== 'ALL') parts.push('Source: ' + _filters.category);
    if (_filters.status !== 'ALL') parts.push('Status: ' + _filters.status);
    if (_filters.uniqueMode !== 'ALL') parts.push('Mode: ' + _filters.uniqueMode);
    if (_filters.fg !== 'ALL') parts.push('FG: ' + _filters.fg);
    if (_filters.version !== 'ALL') parts.push('Version: ' + _filters.version);
    var cfKeys = getActiveColFilterKeys(viewMode);
    var cfMap = _colFilters[viewMode] || {};
    cfKeys.forEach(function (ck) {
      var f = cfMap[ck];
      var d = f.mode === 'nonzero' ? '> 0' : (f.mode === 'zero' ? '= 0' : (f.values.size === 1 ? Array.from(f.values)[0] : (f.values.size + ' selected')));
      parts.push((f.label || ck) + ': ' + d);
    });
    return parts.length ? parts.join(' | ') : 'None (All Items Shown)';
  }

  var PRINT_PRESETS = {
    A4:     { label: 'A4 (210 × 297 mm)',     w: 210, h: 297 },
    A3:     { label: 'A3 (297 × 420 mm)',     w: 297, h: 420 },
    A5:     { label: 'A5 (148 × 210 mm)',     w: 148, h: 210 },
    Letter: { label: 'Letter (216 × 279 mm)', w: 215.9, h: 279.4 },
    Legal:  { label: 'Legal (216 × 356 mm)',  w: 215.9, h: 355.6 },
    Custom: { label: 'Custom Size (mm)',      w: 210, h: 297 }
  };

  function getDefaultPrintLayout() {
    return {
      preset: 'A4',
      orientation: 'landscape', // 'landscape' | 'portrait'
      widthMm: 297,
      heightMm: 210,
      marginTop: 8,
      marginRight: 8,
      marginBottom: 8,
      marginLeft: 8,
      scalePct: 100,
      fontPt: 8.5,
      compact: true,
      showHeader: true,
      repeatThead: true,
      showGuides: true,
      zoomMode: 'fit' // 'fit' | '50' | '75' | '100' | '125'
    };
  }

  function loadSavedPrintLayout() {
    var def = getDefaultPrintLayout();
    try {
      var raw = localStorage.getItem('walton_mfg_print_layout_v1');
      if (!raw) return def;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.keys(def).forEach(function (k) {
          if (parsed[k] !== undefined && parsed[k] !== null) def[k] = parsed[k];
        });
      }
    } catch (e) {}
    return def;
  }

  function savePrintLayout(st) {
    try { localStorage.setItem('walton_mfg_print_layout_v1', JSON.stringify(st)); } catch (e) {}
  }

  function buildPrintTableHtml(dataset, respectHidden) {
    var useHidden = Boolean(respectHidden);
    var showCol = function (k) { return !useHidden || !isColHiddenInView(k, _viewMode, true); };

    if (_viewMode === 'matrix') {
      var visFg = _matrixCols.filter(function (c) { return showCol('FG:' + c.fgCode); });
      var showPC = showCol('parentCode');
      var showPN = showCol('parentName');
      var showAnyP = showPC || showPN;

      var r0 = visFg.map(function (c) {
        var icon = c.currValueMismatch ? 'MISMATCH' : (c.sourceRmCost != null ? 'EBS OK' : 'CALC');
        return '<th class="fg-val">Extend RM: ' + esc(fmtValue(c.currTotalValue)) + ' (' + icon + ')</th>';
      }).join('');
      var r1 = visFg.map(function (c) { return '<th class="fg-col">' + esc(c.fgCode) + '</th>'; }).join('');
      var r2 = visFg.map(function (c) { return '<th class="fg-name">' + esc(c.fgName || c.fgCode) + '</th>'; }).join('');
      var r3 = visFg.map(function (c) { return '<th class="fg-ver">' + esc(c.version || 'Standard') + '</th>'; }).join('');
      var r4 = visFg.map(function () { return '<th class="fg-qty">Qty</th>'; }).join('');

      var hdrFixed = [];
      if (showCol('sl')) hdrFixed.push('<th rowspan="5" style="width:28px;">SL</th>');
      if (showCol('minorCategory')) hdrFixed.push('<th rowspan="5" style="width:82px;">Minor Category</th>');
      if (showPC) hdrFixed.push('<th rowspan="5" style="width:52px;">Parent Code</th>');
      if (showPN) hdrFixed.push('<th rowspan="5" style="width:120px;">Parent Name</th>');
      if (showCol('itemCode')) hdrFixed.push('<th rowspan="5" style="width:54px;">Item Code</th>');
      if (showCol('itemName')) hdrFixed.push('<th rowspan="5" class="c-desc-h">Item Name / Description</th>');
      if (showCol('uom')) hdrFixed.push('<th rowspan="5" style="width:36px;">UOM</th>');
      if (showCol('category')) hdrFixed.push('<th rowspan="5" style="width:62px;">Import/Local</th>');

      var rowsHtml = dataset.map(function (mx, i) {
        var qTds = visFg.map(function (c) {
          var cell = mx.cells[c.fgCode];
          if (!cell || (cell.currQty <= 1e-12 && !cell.uomConflict)) return '<td class="qty-zero">0</td>';
          if (cell.uomConflict || mx.hasUomMismatch) return '<td class="qty-uom">' + esc(fmtQty(cell.currQty) + ' ' + cell.uom) + '</td>';
          return '<td class="' + (mx.hasDiffAcrossFgs ? 'qty-diff' : 'qty-val') + '">' + esc(fmtQty(cell.currQty)) + '</td>';
        }).join('');
        var uomTxt = mx.hasUomMismatch ? Array.from(mx.uoms).join('/') : mx.uom;
        var pList = (showAnyP && Array.isArray(mx.parents) && mx.parents.length)
          ? mx.parents
          : [{ code: mx.parentCode || '', name: mx.parentName || '' }];
        var rSpan = showAnyP ? pList.length : 1;
        var sAttr = rSpan > 1 ? (' rowspan="' + rSpan + '"') : '';
        var tds = [];
        if (showCol('sl')) tds.push('<td' + sAttr + ' class="c-sl">' + (i + 1) + '</td>');
        if (showCol('minorCategory')) tds.push('<td' + sAttr + ' class="c-minor">' + esc(mx.minorCategory || 'GENERAL / OTHERS') + '</td>');
        if (showPC) tds.push('<td class="c-code">' + esc(pList[0].code || '') + '</td>');
        if (showPN) tds.push('<td class="c-desc">' + esc(pList[0].name || '') + '</td>');
        if (showCol('itemCode')) tds.push('<td' + sAttr + ' class="c-code">' + esc(mx.itemCode) + '</td>');
        if (showCol('itemName')) tds.push('<td' + sAttr + ' class="c-desc">' + esc(mx.itemName) + '</td>');
        if (showCol('uom')) tds.push('<td' + sAttr + ' class="c-uom">' + esc(uomTxt) + '</td>');
        if (showCol('category')) tds.push('<td' + sAttr + ' class="c-src">' + esc(mx.category) + '</td>');
        var out = '<tr>' + tds.join('') + (rSpan > 1 ? qTds.replace(/<td /g, '<td rowspan="' + rSpan + '" ') : qTds) + '</tr>';
        for (var pi = 1; pi < rSpan; pi++) {
          out += '<tr>' +
            (showPC ? ('<td class="c-code">' + esc(pList[pi].code || '') + '</td>') : '') +
            (showPN ? ('<td class="c-desc">' + esc(pList[pi].name || '') + '</td>') : '') +
          '</tr>';
        }
        return out;
      }).join('');
      return '<table id="rptTable"><thead>' +
        '<tr class="r0">' + hdrFixed.join('') + r0 + '</tr>' +
        '<tr class="r1">' + r1 + '</tr>' +
        '<tr class="r2">' + r2 + '</tr>' +
        '<tr class="r3">' + r3 + '</tr>' +
        '<tr class="r4">' + r4 + '</tr>' +
      '</thead><tbody>' + rowsHtml + '</tbody></table>';
    }
    if (_viewMode === 'unique') {
      var uRows = dataset.map(function (u, i) {
        return '<tr>' +
          '<td class="c-sl">' + (i + 1) + '</td>' +
          '<td class="c-minor">' + esc(u.minorCategory || 'GENERAL / OTHERS') + '</td>' +
          '<td class="c-code">' + esc(u.parentCode || '') + '</td>' +
          '<td class="c-desc">' + esc(u.parentName || '') + '</td>' +
          '<td class="c-code">' + esc(u.itemCode) + '</td>' +
          '<td class="c-desc">' + esc(u.itemDesc) + '</td>' +
          '<td class="c-src">' + esc(u.category) + '</td>' +
          '<td class="c-uom">' + esc(u.uom) + '</td>' +
          '<td class="c-uom">' + u.fgCount + ' FG (' + (u.isCommon ? 'COMMON' : 'UNIQUE') + ')</td>' +
          '<td class="c-desc">' + esc(u.breakdownText) + '</td>' +
          '<td class="qty-val">' + esc(fmtQty(u.totalCurrQty) + ' ' + u.uom) + '</td>' +
        '</tr>';
      }).join('');
      return '<table id="rptTable"><thead><tr class="r1">' +
        '<th style="width:28px;">SL</th><th style="width:90px;">Minor Category</th><th style="width:58px;">Parent Code</th><th style="width:110px;">Parent Name</th><th style="width:58px;">Item Code</th><th class="c-desc-h">Item Description</th><th style="width:72px;">Source</th><th style="width:40px;">UOM</th><th style="width:68px;">FG Usage</th><th>FG-wise Breakdown</th><th style="width:76px;">Consolidated Qty</th>' +
      '</tr></thead><tbody>' + uRows + '</tbody></table>';
    }
    var dRows = dataset.map(function (r, i) {
      var diffTxt = r.uomConflict ? (r.prevUom + ' -> ' + r.currUom) : (r.qtyDiff == null ? '0' : ((r.qtyDiff > 0 ? '+' : '') + fmtQty(r.qtyDiff) + ' ' + r.uom));
      return '<tr>' +
        '<td class="c-sl">' + (i + 1) + '</td>' +
        '<td class="c-minor">' + esc(r.minorCategory || 'GENERAL / OTHERS') + '</td>' +
        '<td class="c-code">' + esc(r.parentCode || r.fgCode) + '</td>' +
        '<td class="c-desc">' + esc(r.parentName || r.fgName || '') + '</td>' +
        '<td class="c-code">' + esc(r.itemCode) + '</td>' +
        '<td class="c-desc">' + esc(r.itemDesc) + '</td>' +
        '<td class="c-desc"><strong>' + esc(r.fgCode) + '</strong><br><span style="font-size:0.85em;color:#475569;">' + esc(r.fgName || '') + '</span></td>' +
        '<td class="c-uom">' + esc(r.fgVersion) + '</td>' +
        '<td class="c-src">' + esc(r.category) + '</td>' +
        '<td class="c-uom">' + esc(r.uomConflict ? (r.prevUom + '/' + r.currUom) : r.uom) + '</td>' +
        '<td class="qty-val">' + esc(fmtQty(r.prevQty)) + '</td>' +
        '<td class="qty-val">' + esc(fmtQty(r.currQty)) + '</td>' +
        '<td class="' + (r.qtyDiff > 1e-9 ? 'qty-diff' : 'qty-val') + '">' + esc(diffTxt) + '</td>' +
        '<td class="c-src">' + esc(r.status) + '</td>' +
      '</tr>';
    }).join('');
    return '<table id="rptTable"><thead><tr class="r1">' +
      '<th style="width:26px;">SL</th><th style="width:82px;">Minor Category</th><th style="width:52px;">Parent Code</th><th style="width:105px;">Parent Name</th><th style="width:52px;">Item Code</th><th class="c-desc-h">Item Description</th><th>FG Code &amp; Model</th><th style="width:58px;">Version</th><th style="width:66px;">Source</th><th style="width:36px;">UOM</th><th style="width:46px;">Prev Qty</th><th style="width:46px;">Curr Qty</th><th style="width:56px;">Diff</th><th style="width:60px;">Status</th>' +
    '</tr></thead><tbody>' + dRows + '</tbody></table>';
  }

  function buildPrintDynamicCss(st) {
    var padCell = st.compact ? '2.5px 4px' : '5px 6px';
    var printW = Math.max(20, st.widthMm - st.marginLeft - st.marginRight);
    var printH = Math.max(20, st.heightMm - st.marginTop - st.marginBottom);
    var scaleVal = Math.max(0.3, Math.min(2.0, (Number(st.scalePct) || 100) / 100));
    var theadDisp = st.repeatThead ? 'table-header-group' : 'row-group';
    return '' +
      '@page { size: ' + st.widthMm + 'mm ' + st.heightMm + 'mm; margin: ' + st.marginTop + 'mm ' + st.marginRight + 'mm ' + st.marginBottom + 'mm ' + st.marginLeft + 'mm; }\n' +
      'html { background: #475569; }\n' +
      'body { margin: 0; padding: 18px 0 36px; display: flex; flex-direction: column; align-items: center; background: transparent; }\n' +
      '.paper-scaler { transform-origin: top center; transition: transform 0.12s ease; }\n' +
      '.paper-sheet {\n' +
      '  position: relative;\n' +
      '  width: ' + st.widthMm + 'mm;\n' +
      '  min-height: ' + st.heightMm + 'mm;\n' +
      '  padding: ' + st.marginTop + 'mm ' + st.marginRight + 'mm ' + st.marginBottom + 'mm ' + st.marginLeft + 'mm;\n' +
      '  background: #ffffff;\n' +
      '  color: #0f172a;\n' +
      '  box-shadow: 0 14px 40px rgba(2, 6, 23, 0.45);\n' +
      '  box-sizing: border-box;\n' +
      '  overflow: hidden;\n' +
      '}\n' +
      (st.showGuides ? (
        '.paper-sheet::before {\n' +
        '  content: ""; position: absolute;\n' +
        '  top: ' + st.marginTop + 'mm; right: ' + st.marginRight + 'mm; bottom: ' + st.marginBottom + 'mm; left: ' + st.marginLeft + 'mm;\n' +
        '  border: 1px dashed rgba(37, 99, 235, 0.5);\n' +
        '  pointer-events: none; z-index: 5;\n' +
        '}\n' +
        '.page-guides { position: absolute; left: 0; right: 0; top: 0; bottom: 0; pointer-events: none; z-index: 6; }\n' +
        '.page-break-line { position: absolute; left: 0; right: 0; border-top: 2px dashed #ef4444; }\n' +
        '.page-break-tag { position: absolute; right: 4mm; top: -16px; background: #ef4444; color: #fff; font-size: 9px; font-weight: 800; padding: 1px 6px; border-radius: 3px; font-family: Arial, sans-serif; }\n'
      ) : (
        '.page-guides { display: none; }\n'
      )) +
      '.content-wrap { width: ' + printW + 'mm; box-sizing: border-box; overflow: visible; }\n' +
      '.content-scale { width: ' + (100 / scaleVal).toFixed(2) + '%; transform: scale(' + scaleVal + '); transform-origin: top left; }\n' +
      '.rpt-head { display: ' + (st.showHeader ? 'flex' : 'none') + '; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #002b6b; padding-bottom: 5px; margin-bottom: 6px; gap: 10px; }\n' +
      'table { width: 100%; border-collapse: collapse; font-size: ' + st.fontPt + 'pt; table-layout: auto; }\n' +
      'thead { display: ' + theadDisp + '; }\n' +
      'th, td { padding: ' + padCell + '; border: 1px solid #94a3b8; }\n' +
      'tr.r1 th { font-size: ' + st.fontPt + 'pt; }\n' +
      'tr.r2 th, tr.r3 th, tr.r4 th { font-size: ' + Math.max(5.5, st.fontPt - 0.8).toFixed(1) + 'pt; }\n' +
      '/* Preview helper height marker: printableH=' + printH + 'mm */\n' +
      '@media print {\n' +
      '  html, body { background: #ffffff !important; padding: 0 !important; margin: 0 !important; display: block !important; }\n' +
      '  .paper-scaler { transform: none !important; }\n' +
      '  .paper-sheet { width: auto !important; min-height: auto !important; padding: 0 !important; box-shadow: none !important; overflow: visible !important; }\n' +
      '  .paper-sheet::before, .page-guides { display: none !important; }\n' +
      '  .content-wrap { width: 100% !important; }\n' +
      '  .content-scale { width: ' + (100 / scaleVal).toFixed(2) + '% !important; transform: scale(' + scaleVal + ') !important; transform-origin: top left !important; }\n' +
      '  tr { break-inside: avoid !important; page-break-inside: avoid !important; }\n' +
      '}\n';
  }

  function buildPrintPreviewDocument(st, viewLabel, tableHtml, fgSummary, filterTxt, srcText, printedAt, rowCount, masterTotal) {
    return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
      '<title>' + esc(viewLabel) + ' — Walton BOM Print Preview</title>' +
      '<style>' +
        '* { box-sizing: border-box; }' +
        'body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }' +
        '.rpt-title { font-size: 13.5pt; font-weight: 800; color: #002b6b; margin: 0 0 2px; }' +
        '.rpt-meta { font-size: 8pt; color: #334155; line-height: 1.4; }' +
        '.rpt-right { text-align: right; font-size: 7.5pt; color: #475569; white-space: nowrap; line-height: 1.4; }' +
        'th, td { text-align: center; vertical-align: middle; word-break: break-word; overflow-wrap: break-word; }' +
        'tr.r1 th { background: #002b6b; color: #ffffff; font-weight: 800; }' +
        'tr.r2 th { background: #0d3f88; color: #f8fafc; font-weight: 600; line-height: 1.2; }' +
        'tr.r3 th { background: #bddbfa; color: #002154; font-weight: 800; }' +
        'tr.r4 th { background: #dbeafe; color: #002154; font-weight: 800; border-bottom: 2px solid #002b6b; }' +
        'tbody tr:nth-child(even) td { background: #f8fafc; }' +
        'td.c-sl, td.c-uom { font-weight: 700; white-space: nowrap; }' +
        'td.c-code { font-weight: 800; color: #002b6b; white-space: nowrap; }' +
        'td.c-minor { font-weight: 700; font-size: 0.9em; color: #1e3a8a; }' +
        'td.c-desc { text-align: left; }' +
        'td.qty-val { font-family: Consolas, monospace; font-weight: 700; }' +
        'td.qty-zero { font-family: Consolas, monospace; color: #64748b; }' +
        'td.qty-diff { font-family: Consolas, monospace; font-weight: 800; background: #fef9c3 !important; color: #854d0e; }' +
        'td.qty-uom { font-family: Consolas, monospace; font-weight: 800; background: #f3e8ff !important; color: #6b21a8; }' +
        '.rpt-foot { margin-top: 6px; font-size: 7.5pt; color: #64748b; display: flex; justify-content: space-between; }' +
      '</style>' +
      '<style id="mfgDynamicPageStyle">' + buildPrintDynamicCss(st) + '</style>' +
      '</head><body>' +
      '<div class="paper-scaler" id="paperScaler">' +
        '<div class="paper-sheet" id="paperSheet">' +
          '<div class="page-guides" id="pageGuides"></div>' +
          '<div class="content-wrap" id="contentWrap">' +
            '<div class="content-scale" id="contentScale">' +
              '<div class="rpt-head">' +
                '<div>' +
                  '<h1 class="rpt-title">' + esc(viewLabel) + '</h1>' +
                  '<div class="rpt-meta"><strong>Selected FG(s):</strong> ' + esc(fgSummary) + '<br><strong>Active Filters:</strong> ' + esc(filterTxt) + '</div>' +
                '</div>' +
                '<div class="rpt-right">' +
                  '<strong>Walton BOM Intelligence</strong><br>' +
                  'Rows: <strong>' + rowCount.toLocaleString('en-US') + '</strong> / ' + masterTotal.toLocaleString('en-US') + '<br>' +
                  esc(srcText) + '<br>' +
                  'Printed: ' + esc(printedAt) +
                '</div>' +
              '</div>' +
              tableHtml +
              '<div class="rpt-foot"><span>Walton Hi-Tech Industries PLC. — RAC / CAC / Chiller BOM System</span><span>Total Rows: ' + rowCount.toLocaleString('en-US') + '</span></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '</body></html>';
  }

  function closePrintStudio() {
    var existing = document.getElementById('mfgPrintStudioModal');
    if (existing) existing.remove();
    document.removeEventListener('keydown', _onPrintStudioEsc, true);
  }

  function _onPrintStudioEsc(e) {
    if (e.key === 'Escape') closePrintStudio();
  }

  function printCurrentTable(opts) {
    if (!_allRows.length) {
      alert('Run Compare BOM first before printing.');
      return;
    }
    var respectHidden = Boolean((opts && opts.respectHidden) || _isFullTableMode);
    var viewLabel = _viewMode === 'matrix'
      ? 'Multi-FG BOM Matrix Comparison'
      : (_viewMode === 'unique' ? 'Unique Item Consolidated Analysis' : 'Detailed BOM Diff (Prev vs Curr)');
    var dataset = _viewMode === 'matrix' ? _filteredMatrixRows
      : (_viewMode === 'unique' ? _filteredUniqueRows : _filteredRows);
    var masterTotal = _viewMode === 'matrix' ? _matrixRows.length
      : (_viewMode === 'unique' ? _uniqueRows.length : _allRows.length);

    if (!dataset.length) {
      alert('No visible rows match your current filters to print.');
      return;
    }

    closePrintStudio();

    var st = loadSavedPrintLayout();
    if (opts && opts.a4Orientation) {
      st.preset = 'A4';
      st.orientation = opts.a4Orientation === 'portrait' ? 'portrait' : 'landscape';
      st.widthMm = st.orientation === 'portrait' ? 210 : 297;
      st.heightMm = st.orientation === 'portrait' ? 297 : 210;
      st.repeatThead = true;
    }
    var tableHtml = buildPrintTableHtml(dataset, respectHidden);
    var fgSummary = _matrixCols.map(function (c) { return c.fgCode + ' (' + (c.version || 'Standard') + ')'; }).join(', ');
    var srcTitleEl = document.getElementById('mfgSourceStatusTitle');
    var srcText = srcTitleEl ? srcTitleEl.textContent : 'Active BOM Repository';
    var printedAt = new Date().toLocaleString('en-GB', { hour12: true });
    var filterTxt = buildActiveFilterSummaryText(_viewMode);

    var presetOpts = Object.keys(PRINT_PRESETS).map(function (k) {
      return '<option value="' + esc(k) + '"' + (st.preset === k ? ' selected' : '') + '>' + esc(PRINT_PRESETS[k].label) + '</option>';
    }).join('');

    var modal = document.createElement('div');
    modal.id = 'mfgPrintStudioModal';
    modal.className = 'mfg-ps-backdrop';
    modal.innerHTML =
      '<div class="mfg-ps-topbar">' +
        '<div class="mfg-ps-title">🖨 Print Layout &amp; Live Preview Studio <span class="sub">' + dataset.length.toLocaleString('en-US') + ' of ' + masterTotal.toLocaleString('en-US') + ' rows</span></div>' +
        '<div class="mfg-ps-top-actions">' +
          '<button type="button" class="mfg-ps-btn" id="mfgPsReset">↺ Reset</button>' +
          '<button type="button" class="mfg-ps-btn" id="mfgPsNewTab">↗ Open Tab</button>' +
          '<button type="button" class="mfg-ps-btn primary" id="mfgPsPrintNow">🖨 Print / Save PDF</button>' +
          '<button type="button" class="mfg-ps-btn danger" id="mfgPsClose">✕ Close</button>' +
        '</div>' +
      '</div>' +
      '<div class="mfg-ps-workspace">' +
        '<aside class="mfg-ps-sidebar">' +
          '<div class="mfg-ps-section">' +
            '<div class="mfg-ps-sec-title">Paper Size &amp; Orientation</div>' +
            '<div class="mfg-ps-field"><label>Paper Size</label><select id="psPreset">' + presetOpts + '</select></div>' +
            '<div class="mfg-ps-seg">' +
              '<button type="button" class="mfg-ps-seg-btn' + (st.orientation === 'landscape' ? ' is-active' : '') + '" data-ps-orient="landscape">▭ Landscape</button>' +
              '<button type="button" class="mfg-ps-seg-btn' + (st.orientation === 'portrait' ? ' is-active' : '') + '" data-ps-orient="portrait">▯ Portrait</button>' +
            '</div>' +
            '<div class="mfg-ps-grid2">' +
              '<div class="mfg-ps-field"><label>Width (mm)</label><input type="number" id="psWidth" min="60" max="1000" step="0.5" value="' + st.widthMm + '"></div>' +
              '<div class="mfg-ps-field"><label>Height (mm)</label><input type="number" id="psHeight" min="60" max="1000" step="0.5" value="' + st.heightMm + '"></div>' +
            '</div>' +
          '</div>' +

          '<div class="mfg-ps-section">' +
            '<div class="mfg-ps-sec-title">Margins (mm)</div>' +
            '<div class="mfg-ps-chips">' +
              '<button type="button" class="mfg-ps-chip" data-ps-margin="0">0mm</button>' +
              '<button type="button" class="mfg-ps-chip" data-ps-margin="5">Narrow (5)</button>' +
              '<button type="button" class="mfg-ps-chip" data-ps-margin="10">Normal (10)</button>' +
              '<button type="button" class="mfg-ps-chip" data-ps-margin="18">Wide (18)</button>' +
            '</div>' +
            '<div class="mfg-ps-grid2">' +
              '<div class="mfg-ps-field"><label>Top</label><input type="number" id="psMTop" min="0" max="80" step="1" value="' + st.marginTop + '"></div>' +
              '<div class="mfg-ps-field"><label>Bottom</label><input type="number" id="psMBot" min="0" max="80" step="1" value="' + st.marginBottom + '"></div>' +
              '<div class="mfg-ps-field"><label>Left</label><input type="number" id="psMLeft" min="0" max="80" step="1" value="' + st.marginLeft + '"></div>' +
              '<div class="mfg-ps-field"><label>Right</label><input type="number" id="psMRight" min="0" max="80" step="1" value="' + st.marginRight + '"></div>' +
            '</div>' +
          '</div>' +

          '<div class="mfg-ps-section">' +
            '<div class="mfg-ps-sec-title">Scale, Font &amp; Display</div>' +
            '<div class="mfg-ps-field">' +
              '<label><span>Table Scale</span><strong id="psScaleVal">' + st.scalePct + '%</strong></label>' +
              '<input type="range" class="mfg-ps-range" id="psScale" min="35" max="150" step="1" value="' + st.scalePct + '">' +
              '<div class="mfg-ps-chips" style="margin-top:3px;">' +
                '<button type="button" class="mfg-ps-chip" id="psFitWidth">Fit Table Width</button>' +
                '<button type="button" class="mfg-ps-chip" data-ps-scale="75">75%</button>' +
                '<button type="button" class="mfg-ps-chip" data-ps-scale="100">100%</button>' +
              '</div>' +
            '</div>' +
            '<div class="mfg-ps-field">' +
              '<label><span>Font Size</span><strong id="psFontVal">' + st.fontPt + ' pt</strong></label>' +
              '<input type="range" class="mfg-ps-range" id="psFont" min="5.5" max="12" step="0.5" value="' + st.fontPt + '">' +
            '</div>' +
            '<label class="mfg-ps-chk"><input type="checkbox" id="psChkHeader"' + (st.showHeader ? ' checked' : '') + '> Show Report Header</label>' +
            '<label class="mfg-ps-chk"><input type="checkbox" id="psChkRepeat"' + (st.repeatThead ? ' checked' : '') + '> Repeat Table Header Every Page</label>' +
            '<label class="mfg-ps-chk"><input type="checkbox" id="psChkCompact"' + (st.compact ? ' checked' : '') + '> Compact Row Padding</label>' +
            '<label class="mfg-ps-chk"><input type="checkbox" id="psChkGuides"' + (st.showGuides ? ' checked' : '') + '> Show Margin &amp; Page-Break Guides</label>' +
          '</div>' +

          '<div class="mfg-ps-stats" id="mfgPsStats">Calculating page layout...</div>' +
        '</aside>' +

        '<main class="mfg-ps-stage">' +
          '<div class="mfg-ps-stage-bar">' +
            '<span id="mfgPsStageLabel">Live Paper Preview</span>' +
            '<div class="mfg-ps-chips">' +
              '<button type="button" class="mfg-ps-chip' + (st.zoomMode === 'fit' ? ' is-active' : '') + '" data-ps-zoom="fit">Fit Screen</button>' +
              '<button type="button" class="mfg-ps-chip' + (st.zoomMode === '50' ? ' is-active' : '') + '" data-ps-zoom="50">50%</button>' +
              '<button type="button" class="mfg-ps-chip' + (st.zoomMode === '75' ? ' is-active' : '') + '" data-ps-zoom="75">75%</button>' +
              '<button type="button" class="mfg-ps-chip' + (st.zoomMode === '100' ? ' is-active' : '') + '" data-ps-zoom="100">100%</button>' +
              '<button type="button" class="mfg-ps-chip' + (st.zoomMode === '125' ? ' is-active' : '') + '" data-ps-zoom="125">125%</button>' +
            '</div>' +
          '</div>' +
          '<iframe id="mfgPrintPreviewFrame" class="mfg-ps-iframe" title="Live Print Preview"></iframe>' +
        '</main>' +
      '</div>';

    document.body.appendChild(modal);
    document.addEventListener('keydown', _onPrintStudioEsc, true);

    var iframe = document.getElementById('mfgPrintPreviewFrame');
    var docHtml = buildPrintPreviewDocument(st, viewLabel, tableHtml, fgSummary, filterTxt, srcText, printedAt, dataset.length, masterTotal);
    var idoc = iframe.contentWindow.document;
    idoc.open();
    idoc.write(docHtml);
    idoc.close();

    function applyZoomAndGuides() {
      try {
        var iWin = iframe.contentWindow;
        var d = iWin.document;
        var sheet = d.getElementById('paperSheet');
        var scaler = d.getElementById('paperScaler');
        var guides = d.getElementById('pageGuides');
        var contentWrap = d.getElementById('contentWrap');
        if (!sheet || !scaler) return;

        // Calculate mm -> px ratio from rendered sheet
        var sheetWpx = sheet.offsetWidth || 1;
        var pxPerMm = sheetWpx / Math.max(1, st.widthMm);
        var pageHpx = st.heightMm * pxPerMm;
        var contentHpx = (sheet.scrollHeight || pageHpx);
        var estPages = Math.max(1, Math.ceil((contentHpx - 4) / Math.max(1, pageHpx)));

        // Draw dashed red page break lines so user previews exact page splits
        if (guides) {
          if (st.showGuides && estPages > 1) {
            var lines = [];
            for (var p = 1; p < estPages && p <= 40; p++) {
              var y = Math.round(p * pageHpx);
              lines.push('<div class="page-break-line" style="top:' + y + 'px;"><span class="page-break-tag">Page ' + p + ' End / Page ' + (p + 1) + '</span></div>');
            }
            guides.innerHTML = lines.join('');
          } else {
            guides.innerHTML = '';
          }
        }

        // Compute preview zoom
        var zoom = 1;
        if (st.zoomMode === 'fit') {
          var availW = Math.max(240, (iframe.clientWidth || 800) - 48);
          zoom = Math.min(1.25, availW / Math.max(1, sheetWpx));
        } else {
          zoom = Math.max(0.25, Math.min(2.0, (Number(st.zoomMode) || 100) / 100));
        }
        scaler.style.transform = 'scale(' + zoom.toFixed(3) + ')';
        // Adjust bottom margin so scrollbar matches scaled height cleanly
        var scaledExtra = (contentHpx * (zoom - 1));
        scaler.style.marginBottom = Math.round(scaledExtra) + 'px';

        // Overflow check warning
        var tbl = d.getElementById('rptTable');
        var scaledTblW = tbl ? (tbl.scrollWidth * ((Number(st.scalePct) || 100) / 100)) : 0;
        var printableWpx = contentWrap ? contentWrap.clientWidth : sheetWpx;
        var overflowPx = Math.max(0, Math.round(scaledTblW - printableWpx));

        var pW = Math.max(0, st.widthMm - st.marginLeft - st.marginRight).toFixed(1).replace(/\.0$/, '');
        var pH = Math.max(0, st.heightMm - st.marginTop - st.marginBottom).toFixed(1).replace(/\.0$/, '');
        var statsEl = document.getElementById('mfgPsStats');
        if (statsEl) {
          statsEl.innerHTML =
            '<div><strong>Paper:</strong> ' + st.widthMm + ' × ' + st.heightMm + ' mm (' + (st.orientation === 'landscape' ? 'Landscape' : 'Portrait') + ')</div>' +
            '<div><strong>Printable Area:</strong> ' + pW + ' × ' + pH + ' mm</div>' +
            '<div><strong>Estimated Pages:</strong> ' + estPages + ' page(s) • Zoom ' + Math.round(zoom * 100) + '%</div>' +
            (overflowPx > 4
              ? '<div style="color:#fbbf24;font-weight:700;margin-top:3px;">⚠️ Table is wider than page — click <em>Fit Table Width</em> or widen page!</div>'
              : '<div style="color:#34d399;font-weight:700;margin-top:3px;">✅ Fits cleanly inside margins</div>');
        }
        var stageLbl = document.getElementById('mfgPsStageLabel');
        if (stageLbl) {
          stageLbl.textContent = 'Live Preview • ' + st.preset + ' (' + st.widthMm + ' × ' + st.heightMm + ' mm) • ' + (st.orientation === 'landscape' ? 'Landscape' : 'Portrait') + ' • ~' + estPages + ' page(s)';
        }
      } catch (e) {}
    }

    function updateLivePreview() {
      st.widthMm = Math.max(60, Math.min(1000, parseFloat(st.widthMm) || 297));
      st.heightMm = Math.max(60, Math.min(1000, parseFloat(st.heightMm) || 210));
      st.marginTop = Math.max(0, Math.min(80, parseFloat(st.marginTop) || 0));
      st.marginRight = Math.max(0, Math.min(80, parseFloat(st.marginRight) || 0));
      st.marginBottom = Math.max(0, Math.min(80, parseFloat(st.marginBottom) || 0));
      st.marginLeft = Math.max(0, Math.min(80, parseFloat(st.marginLeft) || 0));
      st.scalePct = Math.max(35, Math.min(150, parseFloat(st.scalePct) || 100));
      st.fontPt = Math.max(5.5, Math.min(12, parseFloat(st.fontPt) || 8.5));
      st.orientation = st.widthMm >= st.heightMm ? 'landscape' : 'portrait';
      savePrintLayout(st);

      try {
        var styleTag = iframe.contentWindow.document.getElementById('mfgDynamicPageStyle');
        if (styleTag) styleTag.textContent = buildPrintDynamicCss(st);
      } catch (e) {}

      modal.querySelectorAll('[data-ps-orient]').forEach(function (b) {
        b.classList.toggle('is-active', b.dataset.psOrient === st.orientation);
      });
      var sv = document.getElementById('psScaleVal'); if (sv) sv.textContent = st.scalePct + '%';
      var fv = document.getElementById('psFontVal'); if (fv) fv.textContent = st.fontPt + ' pt';
      setTimeout(applyZoomAndGuides, 20);
    }

    function syncInputs() {
      document.getElementById('psPreset').value = st.preset;
      document.getElementById('psWidth').value = st.widthMm;
      document.getElementById('psHeight').value = st.heightMm;
      document.getElementById('psMTop').value = st.marginTop;
      document.getElementById('psMBot').value = st.marginBottom;
      document.getElementById('psMLeft').value = st.marginLeft;
      document.getElementById('psMRight').value = st.marginRight;
      document.getElementById('psScale').value = st.scalePct;
      document.getElementById('psFont').value = st.fontPt;
      document.getElementById('psChkHeader').checked = st.showHeader;
      document.getElementById('psChkRepeat').checked = st.repeatThead;
      document.getElementById('psChkCompact').checked = st.compact;
      document.getElementById('psChkGuides').checked = st.showGuides;
    }

    // Bind controls
    document.getElementById('psPreset').onchange = function (e) {
      var k = e.target.value;
      st.preset = k;
      if (k !== 'Custom' && PRINT_PRESETS[k]) {
        var p = PRINT_PRESETS[k];
        if (st.orientation === 'landscape') {
          st.widthMm = Math.max(p.w, p.h);
          st.heightMm = Math.min(p.w, p.h);
        } else {
          st.widthMm = Math.min(p.w, p.h);
          st.heightMm = Math.max(p.w, p.h);
        }
        document.getElementById('psWidth').value = st.widthMm;
        document.getElementById('psHeight').value = st.heightMm;
      }
      updateLivePreview();
    };

    modal.querySelectorAll('[data-ps-orient]').forEach(function (btn) {
      btn.onclick = function () {
        var want = btn.dataset.psOrient;
        var a = Math.max(st.widthMm, st.heightMm);
        var b = Math.min(st.widthMm, st.heightMm);
        st.orientation = want;
        st.widthMm = want === 'landscape' ? a : b;
        st.heightMm = want === 'landscape' ? b : a;
        document.getElementById('psWidth').value = st.widthMm;
        document.getElementById('psHeight').value = st.heightMm;
        updateLivePreview();
      };
    });

    ['psWidth', 'psHeight'].forEach(function (id) {
      document.getElementById(id).oninput = function () {
        st.widthMm = parseFloat(document.getElementById('psWidth').value) || st.widthMm;
        st.heightMm = parseFloat(document.getElementById('psHeight').value) || st.heightMm;
        st.preset = 'Custom';
        document.getElementById('psPreset').value = 'Custom';
        updateLivePreview();
      };
    });

    [['psMTop', 'marginTop'], ['psMBot', 'marginBottom'], ['psMLeft', 'marginLeft'], ['psMRight', 'marginRight']].forEach(function (pair) {
      document.getElementById(pair[0]).oninput = function (e) {
        st[pair[1]] = e.target.value === '' ? 0 : (parseFloat(e.target.value) || 0);
        updateLivePreview();
      };
    });

    modal.querySelectorAll('[data-ps-margin]').forEach(function (btn) {
      btn.onclick = function () {
        var m = parseFloat(btn.dataset.psMargin) || 0;
        st.marginTop = m; st.marginBottom = m; st.marginLeft = m; st.marginRight = m;
        document.getElementById('psMTop').value = m;
        document.getElementById('psMBot').value = m;
        document.getElementById('psMLeft').value = m;
        document.getElementById('psMRight').value = m;
        updateLivePreview();
      };
    });

    document.getElementById('psScale').oninput = function (e) {
      st.scalePct = parseFloat(e.target.value) || 100;
      updateLivePreview();
    };
    modal.querySelectorAll('[data-ps-scale]').forEach(function (btn) {
      btn.onclick = function () {
        st.scalePct = parseFloat(btn.dataset.psScale) || 100;
        document.getElementById('psScale').value = st.scalePct;
        updateLivePreview();
      };
    });
    document.getElementById('psFitWidth').onclick = function () {
      try {
        var d = iframe.contentWindow.document;
        var tbl = d.getElementById('rptTable');
        var cw = d.getElementById('contentWrap');
        if (tbl && cw && tbl.scrollWidth > 0) {
          var fit = Math.floor((cw.clientWidth / tbl.scrollWidth) * 100);
          st.scalePct = Math.max(35, Math.min(150, fit));
          document.getElementById('psScale').value = st.scalePct;
          updateLivePreview();
        }
      } catch (e) {}
    };

    document.getElementById('psFont').oninput = function (e) {
      st.fontPt = parseFloat(e.target.value) || 8.5;
      updateLivePreview();
    };
    document.getElementById('psChkHeader').onchange = function (e) { st.showHeader = e.target.checked; updateLivePreview(); };
    document.getElementById('psChkRepeat').onchange = function (e) { st.repeatThead = e.target.checked; updateLivePreview(); };
    document.getElementById('psChkCompact').onchange = function (e) { st.compact = e.target.checked; updateLivePreview(); };
    document.getElementById('psChkGuides').onchange = function (e) { st.showGuides = e.target.checked; updateLivePreview(); };

    modal.querySelectorAll('[data-ps-zoom]').forEach(function (btn) {
      btn.onclick = function () {
        st.zoomMode = btn.dataset.psZoom;
        modal.querySelectorAll('[data-ps-zoom]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        savePrintLayout(st);
        applyZoomAndGuides();
      };
    });

    document.getElementById('mfgPsReset').onclick = function () {
      st = getDefaultPrintLayout();
      syncInputs();
      modal.querySelectorAll('[data-ps-zoom]').forEach(function (b) { b.classList.toggle('is-active', b.dataset.psZoom === st.zoomMode); });
      updateLivePreview();
    };

    document.getElementById('mfgPsPrintNow').onclick = function () {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (e) {
        alert('Print failed: ' + e.message);
      }
    };

    document.getElementById('mfgPsNewTab').onclick = function () {
      var fullHtml = buildPrintPreviewDocument(st, viewLabel, tableHtml, fgSummary, filterTxt, srcText, printedAt, dataset.length, masterTotal);
      var w = window.open('', '_blank', 'width=1200,height=820');
      if (w && w.document) {
        w.document.open();
        w.document.write(fullHtml + '<script>setTimeout(function(){window.print();},300);<\/script>');
        w.document.close();
      } else {
        alert('Popup blocked by browser. Use the "Print / Save PDF" button right here.');
      }
    };

    document.getElementById('mfgPsClose').onclick = closePrintStudio;

    setTimeout(applyZoomAndGuides, 60);
    setTimeout(applyZoomAndGuides, 260);
  }

  function renderDataSourceStatus(prevSnap) {
    var card = document.getElementById('mfgSourceStatusCard');
    var titleEl = document.getElementById('mfgSourceStatusTitle');
    var tagEl = document.getElementById('mfgSourceStatusTag');
    var subEl = document.getElementById('mfgSourceStatusSub');
    if (!card || !titleEl || !subEl) return;

    var gSnap = window.GDRIVE_SYNC_SNAPSHOT || null;
    var hasGdrive = Boolean(gSnap && (gSnap.status === 'completed' || gSnap.folderName || (Array.isArray(gSnap.fileDetails) && gSnap.fileDetails.length > 0)));

    if (hasGdrive) {
      var recentMonth = gSnap.recentMonth || 'Latest';
      var syncTime = gSnap.timestamp ? String(gSnap.timestamp).slice(0, 16) : '';
      var importedFiles = Array.isArray(gSnap.fileDetails)
        ? gSnap.fileDetails.filter(function (f) { return f && f.importStatus === 'Imported'; })
        : [];
      var latestUploadDate = importedFiles.length > 0 ? (importedFiles[0].modifiedDate || '') : '';
      var tags = [];
      importedFiles.forEach(function (f) {
        if (f.tag && tags.indexOf(f.tag) === -1) tags.push(f.tag);
      });

      card.classList.remove('is-local');
      card.classList.add('is-gdrive');
      titleEl.textContent = '☁️ Source: Google Drive Uploaded BOM';
      if (tagEl) tagEl.textContent = 'NOT Live EBS';

      var parts = [recentMonth];
      if (syncTime) parts.push('Synced: ' + syncTime);
      if (latestUploadDate) parts.push('Uploaded: ' + latestUploadDate);
      if (tags.length) parts.push(tags.join(', '));
      subEl.textContent = parts.join(' • ');

      var tooltipLines = [
        'Data Source: Google Drive Recent Uploaded Active BOM (NOT Live Oracle EBS)',
        'Folder: ' + (gSnap.folderName || 'Walton Active BOM Uploads'),
        'Active Month: ' + recentMonth + (syncTime ? ' | Synced at: ' + gSnap.timestamp : ''),
        'Files: ' + (importedFiles.map(function (f) { return f.name + ' (' + (f.modifiedDate || '') + ')'; }).join(', ') || 'RAC, CAC, Chiller'),
        'Prev Baseline: boms/.prev_month_qty.json (' + ((prevSnap && prevSnap.month) || 'Previous Snapshot') + ')'
      ];
      card.title = tooltipLines.join('\n');
    } else {
      card.classList.remove('is-gdrive');
      card.classList.add('is-local');
      titleEl.textContent = '📂 Source: Local Active BOM Repo';
      if (tagEl) tagEl.textContent = 'NOT Live EBS';
      subEl.textContent = 'Reading from ACTIVE_BOM_CATALOG & boms/*.json (No Drive sync snapshot found)';
      card.title = 'Comparing from local pre-extracted Active BOM JSON files (NOT Live Oracle EBS).\nPrev Baseline: boms/.prev_month_qty.json';
    }
  }

  // ── Init ───────────────────────────────────────────────────────────────────
  function initModule() {
    ensureCatalogIndexed();
    renderShell();
    renderDataSourceStatus(_prevMonthData);
    var catBadge = document.getElementById('mfgCatalogBadge');
    if (catBadge) catBadge.textContent = '📦 ' + _catalog.length.toLocaleString('en-US') + ' Active Items';
    if (!_initialized) {
      _initialized = true;
      renderFgPickerList();
      renderSelectedFgTable();
      getPrevMonthSnapshot().then(function (snap) {
        var pb = document.getElementById('mfgPrevMonthBadge');
        if (pb) pb.textContent = '🕒 Prev Snapshot: ' + (snap.month || 'Ready');
        renderDataSourceStatus(snap);
        renderSelectedFgTable();
      });
    }
  }

  window.MultiFgBomComparator = {
    init: initModule,
    activate: window.mfgActivateTab,
    runComparison: runComparison,
    printTable: printCurrentTable,
    openRawBomLinesModal: openRawBomLinesModal,
    setFullTableMode: setFullTableMode,
    setFullTableFitMode: setFullTableFitMode,
    importExtendParents: triggerExtendBomParentUpload,
    hideColInFullView: hideColInFullView,
    restoreColInFullView: restoreColInFullView,
    restoreAllColsInFullView: restoreAllColsInFullView,
    resetColWidths: resetColWidths,
    getValidationReport: function () { return _validationReport.slice(); }
  };
})(window);
