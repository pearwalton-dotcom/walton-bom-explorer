/**
 * Walton BOM — Full BOM Viewer Module
 * full_bom_viewer.js — v20261029_02
 *
 * Item Name / Item Code দিয়ে search করুন → Full BOM দেখুন
 */
(function(window) {
  'use strict';

  var _catalog    = [];
  var _currentBom = null;
  var _currentItem= null;
  var _searchTimer= null;

  // ── Tab Activation (completely standalone, no switchView dependency) ──────
  window.fbvActivateTab = function() {
    // Hide all known view panels
    var allViews = [
      'viewBOMDeviation', 'viewSingleExplorer',
      'viewRmWhereUsed', 'viewProductAnalysis', 'viewFullBomViewer', 'viewMultiFgCompare'
    ];
    for (var i = 0; i < allViews.length; i++) {
      var el = document.getElementById(allViews[i]);
      if (el) el.style.display = 'none';
    }
    // Remove active from all mode tabs
    var allBtns = [
      'tabBtnDeviation', 'tabBtnExplorer',
      'tabBtnWhereUsed', 'tabBtnProductAnalysis', 'tabBtnFullBomViewer', 'tabBtnMultiFgCompare'
    ];
    for (var j = 0; j < allBtns.length; j++) {
      var btn = document.getElementById(allBtns[j]);
      if (btn) btn.classList.remove('active');
    }
    // Show Full BOM Viewer
    var v = document.getElementById('viewFullBomViewer');
    if (v) v.style.display = 'block';
    var b = document.getElementById('tabBtnFullBomViewer');
    if (b) b.classList.add('active');
    // Focus search
    var si = document.getElementById('fbvSearchInput');
    if (si) setTimeout(function() { si.focus(); }, 150);
    // Update catalog info
    updateCatalogInfo();
  };

  // Also integrate with switchView if it exists
  var _origSwitchView = window.switchView;
  window.switchView = function(mode) {
    if (mode === 'fullbomviewer') {
      window.fbvActivateTab();
    } else if (typeof _origSwitchView === 'function') {
      _origSwitchView(mode);
    }
  };

  // ── Catalog ───────────────────────────────────────────────────────────────
  function getCatalog() {
    if (_catalog.length) return _catalog;
    try {
      // active_bom_catalog.js uses 'const' so it's in global scope but not on window
      if (typeof ACTIVE_BOM_CATALOG !== 'undefined' && ACTIVE_BOM_CATALOG.length) {
        _catalog = ACTIVE_BOM_CATALOG;
      } else if (window.ACTIVE_BOM_CATALOG && window.ACTIVE_BOM_CATALOG.length) {
        _catalog = window.ACTIVE_BOM_CATALOG;
      }
    } catch(e) {}
    return _catalog;
  }

  function updateCatalogInfo() {
    var cnt = getCatalog().length;
    var el;
    el = document.getElementById('fbvCatalogInfo');
    if (el) el.textContent = cnt ? cnt.toLocaleString() + ' active items loaded' : 'Catalog loading...';
    el = document.getElementById('fbvTotalCatalogCount');
    if (el) el.textContent = cnt ? ('📦 ' + cnt.toLocaleString() + ' items') : '';
  }

  // ── Search ────────────────────────────────────────────────────────────────
  window.fbvOnSearchInput = function(val) {
    clearTimeout(_searchTimer);
    var q  = (val || '').trim();
    var dd = document.getElementById('fbvDropdown');
    if (!q || q.length < 2) {
      if (dd) dd.style.display = 'none';
      return;
    }
    _searchTimer = setTimeout(function() { fbvDoSearch(q); }, 220);
  };

  function fbvDoSearch(q) {
    var cat = getCatalog();
    var dd  = document.getElementById('fbvDropdown');
    if (!cat.length) {
      if (dd) {
        dd.innerHTML = '<div style="padding:14px;color:#f59e0b;font-size:13px;">⏳ Catalog এখনো load হচ্ছে...</div>';
        dd.style.display = 'block';
      }
      return;
    }
    var ql      = q.toLowerCase();
    var matches = [];
    for (var i = 0; i < cat.length && matches.length < 60; i++) {
      var c = cat[i];
      if ((c.ItemName && c.ItemName.toLowerCase().indexOf(ql) !== -1) ||
          (c.ItemCode && String(c.ItemCode).indexOf(q)        !== -1)) {
        matches.push(c);
      }
    }
    fbvRenderDropdown(matches);
  }

  function fbvRenderDropdown(matches) {
    var dd = document.getElementById('fbvDropdown');
    if (!dd) return;
    if (!matches.length) {
      dd.innerHTML = '<div style="padding:14px;color:#94a3b8;font-size:13px;">কোনো result পাওয়া যায়নি।</div>';
      dd.style.display = 'block';
      return;
    }
    var rows = [];
    for (var i = 0; i < matches.length; i++) {
      var c    = matches[i];
      var name = (c.ItemName || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      var code = String(c.ItemCode || '');
      var org  = c.Org || '';
      if (org === 'CAC') {
        var isRac = /\b(9K|12K|18K|18A|18C|18F|18M|18H|24K|12A|12J|24A|WSI-|WSN-|MSI-|MSN-)\b/i.test(c.ItemName || '') &&
                    !/\b(Cassette|Ceiling|VRF|Duct|Ducted|Chiller|AHU|Package|FCU|Air Handling)\b/i.test(c.ItemName || '');
        if (isRac) org = 'RAC';
      }
      var ver  = c.Version || 'Standard';
      var bg   = org === 'RAC' ? '#0284c7' : '#0d9488';
      rows.push(
        '<div onclick="fbvSelectItem(\'' + code + '\')" ' +
        'style="padding:9px 14px;cursor:pointer;border-bottom:1px solid #f1f5f9;' +
        'display:flex;align-items:center;gap:10px;" ' +
        'onmouseover="this.style.background=\'#fef9ee\'" ' +
        'onmouseout="this.style.background=\'\'">' +
        '<span style="font-size:11px;font-weight:800;background:' + bg + ';color:#fff;' +
        'padding:2px 7px;border-radius:4px;white-space:nowrap;">' + org + '</span>' +
        '<span style="font-size:12px;color:#64748b;white-space:nowrap;font-family:monospace;">' + code + '</span>' +
        '<span style="font-size:13px;font-weight:600;color:#1e293b;flex:1;">' + name + '</span>' +
        '<span style="font-size:11px;color:#94a3b8;">' + ver + '</span>' +
        '</div>'
      );
    }
    if (matches.length >= 60) {
      rows.push('<div style="padding:8px 14px;font-size:11.5px;color:#f59e0b;font-weight:600;">আরো নির্দিষ্ট করে search করুন...</div>');
    }
    dd.innerHTML = rows.join('');
    dd.style.display = 'block';
  }

  // ── Select Item ──────────────────────────────────────────────────────────
  window.fbvSelectItem = function(itemCode) {
    var dd = document.getElementById('fbvDropdown');
    var si = document.getElementById('fbvSearchInput');
    if (dd) dd.style.display = 'none';

    var cat  = getCatalog();
    var item = null;
    for (var i = 0; i < cat.length; i++) {
      if (String(cat[i].ItemCode) === String(itemCode)) { item = cat[i]; break; }
    }
    if (!item) { alert('Item পাওয়া যায়নি: ' + itemCode); return; }
    _currentItem = item;
    if (si) si.value = item.ItemName || itemCode;

    var bc = document.getElementById('fbvBomCard');
    var es = document.getElementById('fbvEmptyState');
    var tb = document.getElementById('fbvBomTbody');
    var cf = document.getElementById('fbvComponentFilter');
    var fc = document.getElementById('fbvFilterCount');
    var nr = document.getElementById('fbvNoResult');

    if (es) es.style.display = 'none';
    if (bc) bc.style.display = 'block';
    if (cf) cf.value = '';
    if (fc) fc.textContent = '';
    if (nr) nr.style.display = 'none';

    function setEl(id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; }
    var effectiveOrg = item.Org || '';
    if (effectiveOrg === 'CAC') {
      var isRacItem = /\b(9K|12K|18K|18A|18C|18F|18M|18H|24K|12A|12J|24A|WSI-|WSN-|MSI-|MSN-)\b/i.test(item.ItemName || '') &&
                      !/\b(Cassette|Ceiling|VRF|Duct|Ducted|Chiller|AHU|Package|FCU|Air Handling)\b/i.test(item.ItemName || '');
      if (isRacItem) effectiveOrg = 'RAC';
    }
    setEl('fbvItemName',    item.ItemName || '—');
    setEl('fbvItemCode',    '# ' + (item.ItemCode || '—'));
    setEl('fbvItemOrg',     '🏭 ' + (effectiveOrg || '—'));
    setEl('fbvItemVersion', item.Version || 'Standard');
    setEl('fbvItemUom',     item.UOM || '');
    setEl('fbvSumComponents', '⏳');
    setEl('fbvSumValue',    '⏳');
    setEl('fbvSumRmCost',   item.RMCost ? ('BDT ' + Number(item.RMCost).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})) : '—');
    setEl('fbvSumFetched',  'Loading...');
    if (tb) tb.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:28px;color:#94a3b8;">⏳ BOM লোড হচ্ছে...</td></tr>';

    function buildFbvBomFromWhereUsed(code, ver) {
      var wu = null;
      try {
        if (typeof RM_WHERE_USED_DATA !== 'undefined' && RM_WHERE_USED_DATA) wu = RM_WHERE_USED_DATA;
        else if (window.RM_WHERE_USED_DATA) wu = window.RM_WHERE_USED_DATA;
        else if (window.parent && window.parent !== window && window.parent.RM_WHERE_USED_DATA) wu = window.parent.RM_WHERE_USED_DATA;
      } catch (e) {}
      if (!wu || !wu.usages) return null;

      var targetCode = String(code).trim();
      var targetVer = String(ver || '').trim().toLowerCase();
      var matched = [];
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
        var verRows = matched.filter(function(m) {
          return String(m.row[6] || 'Standard').trim().toLowerCase() === targetVer;
        });
        if (verRows.length) matched = verRows;
      }
      var meta = wu.meta || {};
      var comps = matched.map(function(m, idx) {
        var r = m.row;
        var rmMeta = meta[m.rmCode];
        var qty = parseFloat(r[9]) || 0;
        var price = (parseFloat(r[10]) || (rmMeta ? parseFloat(rmMeta[2]) : 0)) || 0;
        var val = r[11] != null ? (parseFloat(r[11]) || 0) : (qty * price);
        return {
          SL: idx + 1,
          MajorCategory: '',
          MinorCategory: r[7] || '',
          RmCode: m.rmCode,
          RmName: (rmMeta && rmMeta[0]) ? rmMeta[0] : ('RM #' + m.rmCode),
          UOM: r[5] || (rmMeta && rmMeta[1]) || 'PCS',
          Qty: qty,
          Price: price,
          Value: val,
          Store: r[7] || '',
          Locator: r[8] || ''
        };
      });
      return {
        ItemCode: targetCode,
        ItemName: item.ItemName || '',
        Version: item.Version || 'Standard',
        ActiveMonth: item.ActiveMonth || wu.activeMonth || '',
        TotalRMCount: comps.length,
        Components: comps
      };
    }

    function tryFallbackBom() {
      var wuBom = buildFbvBomFromWhereUsed(itemCode, item.Version);
      if (wuBom && wuBom.Components && wuBom.Components.length) {
        fbvRenderBom(wuBom);
        return true;
      }
      if (typeof window.ensureWhereUsedDataReadyAsync === 'function') {
        window.ensureWhereUsedDataReadyAsync(15000).then(function() {
          var delayed = buildFbvBomFromWhereUsed(itemCode, item.Version);
          if (delayed && delayed.Components && delayed.Components.length) {
            fbvRenderBom(delayed);
          } else {
            if (tb) tb.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:28px;color:#ef4444;">⚠️ BOM file পাওয়া যায়নি (boms/' + itemCode + '.json)</td></tr>';
            setEl('fbvSumComponents', '—');
            setEl('fbvSumValue', '—');
            setEl('fbvSumFetched', '—');
          }
        });
        return true;
      }
      return false;
    }

    if (window.location && window.location.protocol === 'file:') {
      if (!tryFallbackBom()) {
        if (tb) tb.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:28px;color:#ef4444;">⚠️ BOM file পাওয়া যায়নি (boms/' + itemCode + '.json)</td></tr>';
        setEl('fbvSumComponents', '—');
        setEl('fbvSumValue', '—');
        setEl('fbvSumFetched', '—');
      }
      return;
    }

    fetch('boms/' + itemCode + '.json')
      .then(function(r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function(data) { fbvRenderBom(data); })
      .catch(function() {
        if (!tryFallbackBom()) {
          if (tb) tb.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:28px;color:#ef4444;">⚠️ BOM file পাওয়া যায়নি (boms/' + itemCode + '.json)</td></tr>';
          setEl('fbvSumComponents', '—');
          setEl('fbvSumValue', '—');
          setEl('fbvSumFetched', '—');
        }
      });
  };

  function fbvRenderBom(data) {
    _currentBom  = data.Components || data.components || [];
    var fetched  = data.FetchedAt  || data.fetchedAt  || '—';
    var activeMonth = data.ActiveMonth || _currentItem?.ActiveMonth || 'November 2026';
    var rmCount  = data.TotalRMCount || _currentBom.length;
    var totalVal = 0;
    for (var i = 0; i < _currentBom.length; i++) totalVal += parseFloat(_currentBom[i].Value) || 0;

    function setEl(id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; }
    setEl('fbvSumComponents', rmCount.toLocaleString());
    setEl('fbvSumFetched',    fetched);
    setEl('fbvSumValue',      'BDT ' + totalVal.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}));

    var badge = document.getElementById('fbvActiveMonthBadge');
    if (badge) badge.textContent = activeMonth;

    var monthPill = document.getElementById('fbvItemMonth');
    if (monthPill) monthPill.textContent = '📅 Active BOM: ' + activeMonth;

    fbvRenderRows(_currentBom);
  }

  function fbvRenderRows(rows) {
    var tb = document.getElementById('fbvBomTbody');
    var nr = document.getElementById('fbvNoResult');
    var fc = document.getElementById('fbvFilterCount');
    if (!rows || !rows.length) {
      if (tb) tb.innerHTML = '';
      if (nr) nr.style.display = 'block';
      if (fc) fc.textContent = '0 component';
      return;
    }
    if (nr) nr.style.display = 'none';
    if (fc) fc.textContent = rows.length.toLocaleString() + ' component';
    var html = [];
    for (var i = 0; i < rows.length; i++) {
      var r    = rows[i];
      var bg   = (i % 2 === 0) ? '#ffffff' : '#f8fafc';
      var val  = parseFloat(r.Value) || 0;
      var price= parseFloat(r.Price) || 0;
      var qty  = parseFloat(r.Qty)   || 0;
      var vc   = val > 5000 ? '#dc2626' : (val > 1000 ? '#d97706' : '#1e293b');
      var cat  = r.MinorCategory || r.MajorCategory || '';
      var loc  = [r.Store, r.Locator].filter(Boolean).join(' › ') || '—';
      var rmN  = (r.RmName  || '—').replace(/</g, '&lt;');
      html.push(
        '<tr style="background:' + bg + ';" ' +
        'onmouseover="this.style.background=\'#eff6ff\'" ' +
        'onmouseout="this.style.background=\'' + bg + '\'">' +
        '<td style="padding:7px 8px;text-align:center;color:#94a3b8;font-size:12px;border-right:1px solid #f1f5f9;">' + (i+1) + '</td>' +
        '<td style="padding:7px 8px;font-family:monospace;font-size:12.5px;color:#0284c7;font-weight:700;border-right:1px solid #f1f5f9;white-space:nowrap;">' + (r.RmCode||'—') + '</td>' +
        '<td style="padding:7px 8px;font-size:13px;font-weight:600;color:#1e293b;border-right:1px solid #f1f5f9;">' + rmN + '</td>' +
        '<td style="padding:7px 8px;text-align:center;font-size:12px;color:#475569;border-right:1px solid #f1f5f9;">' + (r.UOM||'—') + '</td>' +
        '<td style="padding:7px 8px;text-align:right;font-size:13px;font-weight:700;color:#0f172a;border-right:1px solid #f1f5f9;">' + qty.toLocaleString() + '</td>' +
        '<td style="padding:7px 8px;text-align:right;font-size:12.5px;color:#64748b;border-right:1px solid #f1f5f9;">' + price.toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3}) + '</td>' +
        '<td style="padding:7px 8px;text-align:right;font-size:13px;font-weight:700;color:' + vc + ';border-right:1px solid #f1f5f9;">' + val.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}) + '</td>' +
        '<td style="padding:7px 8px;font-size:12px;color:#475569;border-right:1px solid #f1f5f9;">' + cat + '</td>' +
        '<td style="padding:7px 8px;font-size:12px;color:#64748b;">' + loc + '</td>' +
        '</tr>'
      );
    }
    if (tb) tb.innerHTML = html.join('');
  }

  // ── Component Filter ──────────────────────────────────────────────────────
  window.fbvFilterComponents = function(val) {
    if (!_currentBom) return;
    var q = (val || '').trim().toLowerCase();
    if (!q) { fbvRenderRows(_currentBom); return; }
    var out = [];
    for (var i = 0; i < _currentBom.length; i++) {
      var r = _currentBom[i];
      if ((r.RmName  && r.RmName.toLowerCase().indexOf(q)  !== -1) ||
          (r.RmCode  && String(r.RmCode).indexOf(q)        !== -1) ||
          (r.MinorCategory && r.MinorCategory.toLowerCase().indexOf(q) !== -1) ||
          (r.Store   && r.Store.toLowerCase().indexOf(q)   !== -1)) {
        out.push(r);
      }
    }
    fbvRenderRows(out);
  };

  // ── Clear ─────────────────────────────────────────────────────────────────
  window.fbvClearAll = function() {
    ['fbvSearchInput','fbvComponentFilter'].forEach(function(id){
      var el = document.getElementById(id); if (el) el.value = '';
    });
    var dd = document.getElementById('fbvDropdown');   if (dd) dd.style.display = 'none';
    var bc = document.getElementById('fbvBomCard');    if (bc) bc.style.display = 'none';
    var es = document.getElementById('fbvEmptyState'); if (es) es.style.display = 'block';
    _currentBom  = null;
    _currentItem = null;
  };

  // ── Export CSV ────────────────────────────────────────────────────────────
  window.fbvExportCsv = function() {
    if (!_currentBom || !_currentItem) return;
    var lines = ['SL,RM Code,RM Name,UOM,Qty,Unit Price,Total Value,Category,Store,Locator'];
    for (var i = 0; i < _currentBom.length; i++) {
      var r = _currentBom[i];
      lines.push([
        i+1,
        r.RmCode||'',
        '"'+(r.RmName||'').replace(/"/g,'""')+'"',
        r.UOM||'',
        r.Qty||0,
        r.Price||0,
        r.Value||0,
        '"'+(r.MinorCategory||r.MajorCategory||'').replace(/"/g,'""')+'"',
        '"'+(r.Store||'').replace(/"/g,'""')+'"',
        '"'+(r.Locator||'').replace(/"/g,'""')+'"'
      ].join(','));
    }
    var blob = new Blob(['\uFEFF'+lines.join('\r\n')], {type:'text/csv;charset=utf-8'});
    var a    = document.createElement('a');
    a.href   = URL.createObjectURL(blob);
    a.download = 'FullBOM_'+(_currentItem.ItemCode||'item')+'_'+
      (_currentItem.ItemName||'').replace(/[^a-zA-Z0-9\-]/g,'_').slice(0,30)+'.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){ document.body.removeChild(a); }, 200);
  };

  // ── Outside click closes dropdown ─────────────────────────────────────────
  document.addEventListener('click', function(e) {
    var dd = document.getElementById('fbvDropdown');
    if (!dd || dd.style.display === 'none') return;
    var si = document.getElementById('fbvSearchInput');
    if (si && si.contains(e.target)) return;
    if (dd.contains(e.target)) return;
    dd.style.display = 'none';
  });

  // ── Init ──────────────────────────────────────────────────────────────────
  function fbvInit() {
    updateCatalogInfo();
    if (!getCatalog().length) {
      var tries = 0;
      var t = setInterval(function() {
        updateCatalogInfo();
        if (getCatalog().length || ++tries >= 30) clearInterval(t);
      }, 500);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fbvInit);
  } else {
    fbvInit();
  }

})(window);
