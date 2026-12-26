// Walton Active BOM Explorer, Floor Cross-Verifier & Deviation Analyzer Logic

(function () {
  'use strict';

  // -------------------------------------------------------------
  // Data State
  // -------------------------------------------------------------
  const allItems = typeof ACTIVE_BOM_CATALOG !== 'undefined' ? ACTIVE_BOM_CATALOG : [];
  const bomCache = typeof BOM_CACHE !== 'undefined' ? BOM_CACHE : {};
  const availableBoms = typeof AVAILABLE_BOMS !== 'undefined' ? AVAILABLE_BOMS : new Set();
  let filteredItems = [...allItems];
  let selectedItem = null;
  let currentBomData = null;
  let activeTableComponents = [];

  // Single Explorer Pagination
  let currentPage = 1;
  const pageSize = 25;

  // Deviation State & Slicers
  let currentDevFilter = 'DIFF'; // 'DIFF' | 'ADDED' | 'REMOVED' | 'CHANGED' | 'SAME' | 'ALL'
  let currentCategoryFilter = 'ALL';
  let currentCostFilter = 'ALL'; // 'ALL' | 'INCREASE' | 'SAVINGS' | 'ZERO'
  let currentRmGroupFilter = 'ALL';
  let isGroupedView = false;
  let currentDeviationData = null;

  // -------------------------------------------------------------
  // DOM Elements - Mode Navigation
  // -------------------------------------------------------------
  const tabBtnDeviation = document.getElementById('tabBtnDeviation');
  const tabBtnExplorer = document.getElementById('tabBtnExplorer');
  const tabBtnWhereUsed = document.getElementById('tabBtnWhereUsed');
  const tabBtnProductAnalysis = document.getElementById('tabBtnProductAnalysis');
  const viewBOMDeviation = document.getElementById('viewBOMDeviation');
  const viewSingleExplorer = document.getElementById('viewSingleExplorer');
  const viewRmWhereUsed = document.getElementById('viewRmWhereUsed');
  const viewProductAnalysis = document.getElementById('viewProductAnalysis');

  // -------------------------------------------------------------
  // DOM Elements & State - RM Where-Used Finder
  // -------------------------------------------------------------
  const whereUsedRmCode = document.getElementById('whereUsedRmCode');
  const btnClearWhereUsedRm = document.getElementById('btnClearWhereUsedRm');
  const whereUsedRmNameInput = document.getElementById('whereUsedRmNameInput');
  const btnClearWhereUsedRmName = document.getElementById('btnClearWhereUsedRmName');
  const whereUsedRmSuggestDropdown = document.getElementById('whereUsedRmSuggestDropdown');
  const wuRmNameMatchBadge = document.getElementById('wuRmNameMatchBadge');
  const whereUsedOrgFilter = document.getElementById('whereUsedOrgFilter');
  const whereUsedTypeFilter = document.getElementById('whereUsedTypeFilter');
  const btnSearchWhereUsed = document.getElementById('btnSearchWhereUsed');
  const btnResetWhereUsed = document.getElementById('btnResetWhereUsed');
  const whereUsedLoadingNotice = document.getElementById('whereUsedLoadingNotice');
  const whereUsedEmptyPrompt = document.getElementById('whereUsedEmptyPrompt');
  const whereUsedResultsSection = document.getElementById('whereUsedResultsSection');
  const wuHeaderRmCode = document.getElementById('wuHeaderRmCode');
  const wuHeaderRmName = document.getElementById('wuHeaderRmName');
  const wuHeaderUom = document.getElementById('wuHeaderUom');
  const wuHeaderUnitPrice = document.getElementById('wuHeaderUnitPrice');
  const wuHeaderTotalCount = document.getElementById('wuHeaderTotalCount');
  const wuHeaderRacCount = document.getElementById('wuHeaderRacCount');
  const wuHeaderCacCount = document.getElementById('wuHeaderCacCount');
  const wuHeaderChillerCount = document.getElementById('wuHeaderChillerCount');
  const wuHeaderTotalValue = document.getElementById('wuHeaderTotalValue');
  const wuPageSizeSelect = document.getElementById('wuPageSizeSelect');
  const btnExportWhereUsedXlsx = document.getElementById('btnExportWhereUsedXlsx');
  const btnExportWhereUsedCsv = document.getElementById('btnExportWhereUsedCsv');
  const wuTableSearchInput = document.getElementById('wuTableSearchInput');
  const whereUsedTable = document.getElementById('whereUsedTable');
  const whereUsedTableBody = document.getElementById('whereUsedTableBody');
  const whereUsedTableFoot = document.getElementById('whereUsedTableFoot');
  const wuFootPageQty = document.getElementById('wuFootPageQty');
  const wuFootPageValue = document.getElementById('wuFootPageValue');
  const wuPageStart = document.getElementById('wuPageStart');
  const wuPageEnd = document.getElementById('wuPageEnd');
  const wuPageTotal = document.getElementById('wuPageTotal');
  const wuFilteredNote = document.getElementById('wuFilteredNote');
  const wuRawTotal = document.getElementById('wuRawTotal');
  const wuPaginationControls = document.getElementById('wuPaginationControls');
  const wuQuickFilterBar = document.getElementById('wuQuickFilterBar');

  let whereUsedActiveRm = '';
  let whereUsedCurrentRows = [];
  let whereUsedFilteredRows = [];
  let whereUsedCurrentPage = 1;
  let whereUsedPageSize = 25;
  let wuFilterUnit = 'ALL';   // 'ALL' | 'INDOOR' | 'OUTDOOR'
  let wuFilterCoil = 'ALL';   // 'ALL' | 'MICROCHANNEL' | 'TUBE_FIN'
  let wuFilterTon = 'ALL';    // 'ALL' | string

  // -------------------------------------------------------------
  // DOM Elements - Deviation Analyzer & Slicers
  // -------------------------------------------------------------
  const devBeforeItemCode = document.getElementById('devBeforeItemCode');
  const btnClearBeforeCode = document.getElementById('btnClearBeforeCode');
  const devBeforeVersion = document.getElementById('devBeforeVersion');
  const beforeStatusBadge = document.getElementById('beforeStatusBadge');
  const beforeModelInfo = document.getElementById('beforeModelInfo');

  const devAfterItemCode = document.getElementById('devAfterItemCode');
  const btnClearAfterCode = document.getElementById('btnClearAfterCode');
  const devAfterVersion = document.getElementById('devAfterVersion');
  const afterStatusBadge = document.getElementById('afterStatusBadge');
  const afterModelInfo = document.getElementById('afterModelInfo');

  const btnActionCompare = document.getElementById('btnActionCompare');
  const btnSwapBeforeAfter = document.getElementById('btnSwapBeforeAfter');
  const btnCloneBeforeToAfter = document.getElementById('btnCloneBeforeToAfter');
  const btnLoadSampleDev = document.getElementById('btnLoadSampleDev');
  const btnClearAllFilters = document.getElementById('btnClearAllFilters');
  const catalogCodeList = document.getElementById('catalogCodeList');

  // Slicers
  const slicerStatusPills = document.querySelectorAll('#slicerStatusPills .slicer-pill');
  const countFilterDiff = document.getElementById('countFilterDiff');
  const countFilterAdded = document.getElementById('countFilterAdded');
  const countFilterRemoved = document.getElementById('countFilterRemoved');
  const countFilterChanged = document.getElementById('countFilterChanged');
  const countFilterSame = document.getElementById('countFilterSame');
  const countFilterAll = document.getElementById('countFilterAll');

  const slicerCategory = document.getElementById('slicerCategory');
  const slicerCost = document.getElementById('slicerCost');
  const devTableSearch = document.getElementById('devTableSearch');
  const filterRmNameDesc = document.getElementById('filterRmNameDesc');
  const btnClearRmNameFilter = document.getElementById('btnClearRmNameFilter');
  const slicerRmGroup = document.getElementById('slicerRmGroup');
  const btnResetSlicers = document.getElementById('btnResetSlicers');
  const btnToggleGroupView = document.getElementById('btnToggleGroupView');
  const textToggleGroupView = document.getElementById('textToggleGroupView');

  // Deviation Results
  const deviationResultsSection = document.getElementById('deviationResultsSection');
  const devMatchCountText = document.getElementById('devMatchCountText');
  const kpiBeforeCost = document.getElementById('kpiBeforeCost');
  const kpiBeforeCount = document.getElementById('kpiBeforeCount');
  const kpiAfterCost = document.getElementById('kpiAfterCost');
  const kpiAfterCount = document.getElementById('kpiAfterCount');
  const kpiCostDiffCard = document.getElementById('kpiCostDiffCard');
  const kpiCostDiff = document.getElementById('kpiCostDiff');
  const kpiCostDiffPct = document.getElementById('kpiCostDiffPct');
  const kpiAddedCount = document.getElementById('kpiAddedCount');
  const kpiRemovedCount = document.getElementById('kpiRemovedCount');
  const kpiChangedCount = document.getElementById('kpiChangedCount');

  const deviationTableBody = document.getElementById('deviationTableBody');
  const btnExportDevExcel = document.getElementById('btnExportDevExcel');
  const btnExportDevCsv = document.getElementById('btnExportDevCsv');

  // -------------------------------------------------------------
  // DOM Elements - Single BOM Explorer & Floor Physical Audit Box
  // -------------------------------------------------------------
  const searchItemCode = document.getElementById('searchItemCode');
  const btnClearItemCode = document.getElementById('btnClearItemCode');
  const searchVersion = document.getElementById('searchVersion');
  const btnClearVersion = document.getElementById('btnClearVersion');
  const btnResetSearch = document.getElementById('btnResetSearch');
  const filterOrg = document.getElementById('filterOrg');
  const filterCache = document.getElementById('filterCache');
  const resultsCountText = document.getElementById('resultsCountText');
  const catalogListContainer = document.getElementById('catalogListContainer');
  const pageIndicator = document.getElementById('pageIndicator');
  const pageSummary = document.getElementById('pageSummary');
  const btnPrevPage = document.getElementById('btnPrevPage');
  const btnNextPage = document.getElementById('btnNextPage');

  // Floor Observation Message Box Elements (Marked in Orange by User)
  const txtFloorObsMsg = document.getElementById('txtFloorObsMsg');
  const btnLoadSampleFloorMsg = document.getElementById('btnLoadSampleFloorMsg');
  const btnClearFloorMsg = document.getElementById('btnClearFloorMsg');
  const btnGenerateFloorReport = document.getElementById('btnGenerateFloorReport');
  const floorMsgParsedBadge = document.getElementById('floorMsgParsedBadge');

  // Floor Deviation Report Elements
  const floorDeviationReportSection = document.getElementById('floorDeviationReportSection');
  const floorReportSubtitle = document.getElementById('floorReportSubtitle');
  const btnExportFloorExcel = document.getElementById('btnExportFloorExcel');
  const btnExportFloorCsv = document.getElementById('btnExportFloorCsv');
  const btnCloseFloorReport = document.getElementById('btnCloseFloorReport');
  const kpiFloorBomCost = document.getElementById('kpiFloorBomCost');
  const kpiFloorAuditedCount = document.getElementById('kpiFloorAuditedCount');
  const kpiFloorObsCost = document.getElementById('kpiFloorObsCost');
  const kpiFloorCostDiffCard = document.getElementById('kpiFloorCostDiffCard');
  const kpiFloorCostDiff = document.getElementById('kpiFloorCostDiff');
  const kpiFloorCostDiffPct = document.getElementById('kpiFloorCostDiffPct');
  const kpiFloorExcessCount = document.getElementById('kpiFloorExcessCount');
  const kpiFloorSavingsCount = document.getElementById('kpiFloorSavingsCount');
  const kpiFloorMatchCount = document.getElementById('kpiFloorMatchCount');
  const kpiFloorUnlistedCount = document.getElementById('kpiFloorUnlistedCount');

  const countFloorAll = document.getElementById('countFloorAll');
  const countFloorDiff = document.getElementById('countFloorDiff');
  const countFloorExcess = document.getElementById('countFloorExcess');
  const countFloorSavings = document.getElementById('countFloorSavings');
  const countFloorMatch = document.getElementById('countFloorMatch');
  const countFloorUnlisted = document.getElementById('countFloorUnlisted');

  const floorReportSearch = document.getElementById('floorReportSearch');
  const floorReportTableBody = document.getElementById('floorReportTableBody');

  // Floor Audit State
  let currentFloorObsData = null;
  let currentFloorFilter = 'ALL';
  const floorAuditedMap = new Map();

  // Related Platform Sibling Models & Concern R&I Email Elements
  const relatedVersionsContainer = document.getElementById('relatedVersionsContainer');
  const relatedVersionsBadge = document.getElementById('relatedVersionsBadge');
  const relatedPlatformSummary = document.getElementById('relatedPlatformSummary');
  const relatedSiblingsList = document.getElementById('relatedSiblingsList');
  const btnCopyRelatedCodes = document.getElementById('btnCopyRelatedCodes');
  const btnOpenRiEmailModal = document.getElementById('btnOpenRiEmailModal');
  const btnOpenRiEmailTop = document.getElementById('btnOpenRiEmailTop');
  const relatedOtherCollapsible = document.getElementById('relatedOtherCollapsible');
  const relatedOtherToggleBtn = document.getElementById('relatedOtherToggleBtn');
  const relatedOtherSiblingsList = document.getElementById('relatedOtherSiblingsList');

  // Concern R&I Email Modal Elements
  const riEmailModal = document.getElementById('riEmailModal');
  const btnCloseRiEmailModal = document.getElementById('btnCloseRiEmailModal');
  const btnCloseRiEmailModalBottom = document.getElementById('btnCloseRiEmailModalBottom');
  const riEmailSubject = document.getElementById('riEmailSubject');
  const btnCopySubject = document.getElementById('btnCopySubject');
  const riEmailTo = document.getElementById('riEmailTo');
  const btnCopyEmailTo = document.getElementById('btnCopyEmailTo');
  const riEmailCc = document.getElementById('riEmailCc');
  const btnCopyEmailCc = document.getElementById('btnCopyEmailCc');
  const riActivePresetBadge = document.getElementById('riActivePresetBadge');
  const btnApplyPresetTo = document.getElementById('btnApplyPresetTo');
  const btnAppendPresetTo = document.getElementById('btnAppendPresetTo');
  const btnApplyPresetCc = document.getElementById('btnApplyPresetCc');
  const btnAppendPresetCc = document.getElementById('btnAppendPresetCc');
  const riEmailToCount = document.getElementById('riEmailToCount');
  const btnAddEmailTo = document.getElementById('btnAddEmailTo');
  const btnCleanEmailTo = document.getElementById('btnCleanEmailTo');
  const btnClearEmailTo = document.getElementById('btnClearEmailTo');
  const riEmailCcCount = document.getElementById('riEmailCcCount');
  const btnAddEmailCc = document.getElementById('btnAddEmailCc');
  const btnCleanEmailCc = document.getElementById('btnCleanEmailCc');
  const btnClearEmailCc = document.getElementById('btnClearEmailCc');
  const btnResetDefaultRecipients = document.getElementById('btnResetDefaultRecipients');
  const modalSelectedFgCount = document.getElementById('modalSelectedFgCount');
  const modalSiblingBadges = document.getElementById('modalSiblingBadges');
  const riEmailPreviewContainer = document.getElementById('riEmailPreviewContainer');
  const btnCopyEmailHtml = document.getElementById('btnCopyEmailHtml');
  const btnCopyEmailText = document.getElementById('btnCopyEmailText');
  const btnOpenInOutlook = document.getElementById('btnOpenInOutlook');
  const btnSelectEmailContent = document.getElementById('btnSelectEmailContent');
  const emailCopiedFeedback = document.getElementById('emailCopiedFeedback');

  // Related Models State
  let currentRelatedData = null;
  let selectedSiblingCodes = new Set();

  // Stats Ribbon
  const statTotal = document.getElementById('statTotal');
  const statRac = document.getElementById('statRac');
  const statCac = document.getElementById('statCac');
  const statLoadedBoms = document.getElementById('statLoadedBoms');
  const badgeTotalItems = document.getElementById('badgeTotalItems');

  // Workspace
  const emptyState = document.getElementById('emptyState');
  const selectedModelView = document.getElementById('selectedModelView');
  const mItemName = document.getElementById('mItemName');
  const mItemCode = document.getElementById('mItemCode');
  const mVersion = document.getElementById('mVersion');
  const mOrg = document.getElementById('mOrg');
  const mUOM = document.getElementById('mUOM');
  const mRMCost = document.getElementById('mRMCost');
  const mTotalRM = document.getElementById('mTotalRM');
  const btnLiveEbs = document.getElementById('btnLiveEbs');
  const btnCompareCurrentModel = document.getElementById('btnCompareCurrentModel');
  const notLoadedNotice = document.getElementById('notLoadedNotice');
  const cmdCode = document.getElementById('cmdCode');
  const cmdVer = document.getElementById('cmdVer');
  const btnCopyCmd = document.getElementById('btnCopyCmd');

  // Single BOM Floor Cross-Verification
  const inputVerifyRmCode = document.getElementById('inputVerifyRmCode');
  const inputPhysicalQty = document.getElementById('inputPhysicalQty');
  const btnRunVerification = document.getElementById('btnRunVerification');
  const btnClearVerification = document.getElementById('btnClearVerification');
  const verifyResultCard = document.getElementById('verifyResultCard');

  // Single BOM Table
  const bomTableSearch = document.getElementById('bomTableSearch');
  const componentCountBadge = document.getElementById('componentCountBadge');
  const bomTableBody = document.getElementById('bomTableBody');
  const btnExportExcel = document.getElementById('btnExportExcel');
  const btnExportCsv = document.getElementById('btnExportCsv');

  // -------------------------------------------------------------
  // Initialization
  // -------------------------------------------------------------
  function init() {
    // Mode Switchers - Bind immediately so tabs are guaranteed clickable under all conditions
    const btnDev = tabBtnDeviation || document.getElementById('tabBtnDeviation');
    const btnExp = tabBtnExplorer || document.getElementById('tabBtnExplorer');
    const btnWu = tabBtnWhereUsed || document.getElementById('tabBtnWhereUsed');

    if (btnDev) {
      btnDev.onclick = (e) => { e.preventDefault(); switchView('deviation'); };
    }
    if (btnExp) {
      btnExp.onclick = (e) => { e.preventDefault(); switchView('explorer'); };
    }
    if (btnWu) {
      btnWu.onclick = (e) => { e.preventDefault(); switchView('whereused'); };
    }
    const btnProd = tabBtnProductAnalysis || document.getElementById('tabBtnProductAnalysis');
    if (btnProd) {
      btnProd.onclick = (e) => { e.preventDefault(); switchView('productanalysis'); };
    }

    try { updateStats(); } catch (e) { console.warn('updateStats warning:', e); }
    try { populateCatalogDatalist(); } catch (e) { console.warn('populateCatalogDatalist warning:', e); }
    try { applyFilters(); } catch (e) { console.warn('applyFilters warning:', e); }
    try { bindEvents(); } catch (e) { console.warn('bindEvents warning:', e); }
    try { bindDeviationEvents(); } catch (e) { console.warn('bindDeviationEvents warning:', e); }
    try { bindWhereUsedEvents(); } catch (e) { console.warn('bindWhereUsedEvents warning:', e); }
    try { initWaEmailBin(); } catch (e) { console.warn('initWaEmailBin warning:', e); }

    const btnSyncStatus = document.getElementById('btnSyncStatus');
    if (btnSyncStatus) {
      btnSyncStatus.addEventListener('click', () => {
        alert("Walton EBS Component Database:\n\n• 3,406 Active BOMs downloaded and ready.\n• All raw material components cached in /boms/*.json.\n\nTo run daily automatic sync with Walton EBS, execute in PowerShell:\n.\\sync_all_boms.ps1");
      });
    }

    const urlParams = new URLSearchParams(window.location.search);
    const mode = urlParams.get('mode');

    if (mode === 'explorer') {
      switchView('explorer');
      const queryItem = urlParams.get('item');
      const queryVer = urlParams.get('version');
      if (queryItem || queryVer) {
        if (queryItem && searchItemCode) searchItemCode.value = queryItem;
        if (queryVer && searchVersion) searchVersion.value = queryVer;
        applyFilters();
        if (filteredItems.length > 0) {
          selectItem(filteredItems[0]);
        }
      }
    } else if (mode === 'whereused') {
      switchView('whereused');
      const rmQuery = urlParams.get('rm') || urlParams.get('rmCode');
      const rmNameQuery = urlParams.get('rmName') || urlParams.get('name');
      const orgParam = urlParams.get('org');
      const typeParam = urlParams.get('type');
      if (orgParam && whereUsedOrgFilter) whereUsedOrgFilter.value = orgParam;
      if (typeParam && whereUsedTypeFilter) whereUsedTypeFilter.value = typeParam;
      if (rmQuery) {
        if (whereUsedRmCode) whereUsedRmCode.value = rmQuery;
        runWhereUsedSearch(rmQuery);
      } else if (rmNameQuery) {
        if (whereUsedRmNameInput) whereUsedRmNameInput.value = rmNameQuery;
        executeWhereUsedFromInputs();
      }
    } else if (mode === 'productanalysis' || mode === 'product') {
      switchView('productanalysis');
      const prodQuery = urlParams.get('product') || urlParams.get('cat');
      if (prodQuery && window.ProductBomAnalyzer) {
        window.ProductBomAnalyzer.mapProductData(prodQuery);
      }
    } else if (mode === 'fullbomviewer') {
      switchView('fullbomviewer');
    } else if (mode === 'multifgcompare') {
      switchView('multifgcompare');
    } else if (mode === 'deviation') {
      // Deviation View
      switchView('deviation');
      const bCode = urlParams.get('before');
      const bVer = urlParams.get('beforeVer');
      const aCode = urlParams.get('after');
      const aVer = urlParams.get('afterVer');

      if (bCode && aCode) {
        devBeforeItemCode.value = bCode;
        handleCodeInput('before');
        if (bVer) devBeforeVersion.value = bVer;
        updateModelInfoDisplay('before');

        devAfterItemCode.value = aCode;
        handleCodeInput('after');
        if (aVer) devAfterVersion.value = aVer;
        updateModelInfoDisplay('after');

        runBOMDeviationAnalysis();
      } else {
        loadSampleDeviation();
      }
    } else {
      // Default to BOM Deviation View
      switchView('deviation');
      loadSampleDeviation();
    }
  }

  // -------------------------------------------------------------
  // View Switching (Tabs) — Strictly manages ALL 6 views
  // -------------------------------------------------------------
  function switchView(mode) {
    const registry = Array.isArray(window.__BOM_VERIFIER_VIEWS) && window.__BOM_VERIFIER_VIEWS.length
      ? window.__BOM_VERIFIER_VIEWS
      : [
          { mode: 'deviation',       btnId: 'tabBtnDeviation',       viewId: 'viewBOMDeviation' },
          { mode: 'explorer',        btnId: 'tabBtnExplorer',        viewId: 'viewSingleExplorer' },
          { mode: 'whereused',       btnId: 'tabBtnWhereUsed',       viewId: 'viewRmWhereUsed' },
          { mode: 'productanalysis', btnId: 'tabBtnProductAnalysis', viewId: 'viewProductAnalysis' },
          { mode: 'fullbomviewer',   btnId: 'tabBtnFullBomViewer',   viewId: 'viewFullBomViewer' },
          { mode: 'multifgcompare',  btnId: 'tabBtnMultiFgCompare',  viewId: 'viewMultiFgCompare' }
        ];

    const normalized = String(mode || 'deviation').toLowerCase();
    const matched = registry.find(it => it.mode === normalized) || registry[0];

    // Hide ALL 6 views & clear ALL active tab states first
    registry.forEach(it => {
      const b = document.getElementById(it.btnId);
      const v = document.getElementById(it.viewId);
      if (b) b.classList.remove('active');
      if (v) v.style.setProperty('display', 'none', 'important');
    });

    const activeBtn = document.getElementById(matched.btnId);
    const activeView = document.getElementById(matched.viewId);
    if (activeBtn) activeBtn.classList.add('active');
    if (activeView) activeView.style.setProperty('display', 'block', 'important');
    window.__ACTIVE_VERIFIER_MODE = matched.mode;

    if (matched.mode === 'productanalysis') {
      if (window.ProductBomAnalyzer && window.ProductBomAnalyzer.init) {
        try { window.ProductBomAnalyzer.init(); } catch (e) { console.warn(e); }
      }
    } else if (matched.mode === 'whereused') {
      try { ensureWhereUsedDataReady(); } catch (e) { console.warn(e); }
    } else if (matched.mode === 'fullbomviewer') {
      if (window.fbvOnShow) {
        try { window.fbvOnShow(); } catch (e) { console.warn(e); }
      }
      const si = document.getElementById('fbvSearchInput');
      if (si) setTimeout(() => si.focus(), 100);
    } else if (matched.mode === 'multifgcompare') {
      if (window.mfgOnShow) {
        try { window.mfgOnShow(); } catch (e) { console.warn(e); }
      }
    }
  }

  window.switchView = switchView;
  window.switchToExplorerView = () => switchView('explorer');
  window.switchToDeviationView = () => switchView('deviation');
  window.switchToWhereUsedView = () => switchView('whereused');
  window.switchToProductAnalysisView = () => switchView('productanalysis');
  window.switchToFullBomViewer = () => switchView('fullbomviewer');
  window.switchToMultiFgCompareView = () => switchView('multifgcompare');
  window.generateFloorDeviationReport = () => generateFloorDeviationReport();
  window.openRiEmailModal = () => openRiEmailModal();
  window.closeRiEmailModal = () => closeRiEmailModal();
  window.openInOutlookClient = () => openInOutlookClient();
  window.copyEmailRichHtml = () => copyEmailRichHtml();
  window.copyEmailPlainText = () => copyEmailPlainText();

  function showDashboardToast(msg) {
    let toast = document.getElementById('toastNotice');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toastNotice';
      toast.style.cssText = 'position:fixed;bottom:20px;right:20px;background:#0f172a;color:#fff;padding:10px 18px;border-radius:8px;font-size:13px;z-index:99999;box-shadow:0 4px 12px rgba(0,0,0,0.2);';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.display = 'block';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { toast.style.display = 'none'; }, 3200);
  }
  window.showDashboardToast = showDashboardToast;

  // -------------------------------------------------------------
  // Active BOM Folder Processor & Reloader
  // -------------------------------------------------------------
  let _activeBomReloadPoll = null;
  async function triggerActiveBomReload() {
    if (_activeBomReloadPoll) {
      showDashboardToast("Active BOM extraction is already running...");
      return;
    }
    showDashboardToast("Processing 'All Active BOM' folder (RAC.xls, CAC.xls & Chiller.xls)...");
    try {
      const res = await fetch('/api/reload-active-boms?_t=' + Date.now(), { method: 'POST', cache: 'no-store' });
      let initData = {};
      try { initData = await res.json(); } catch (e) { }
      if (!res.ok || initData.status === 'error') {
        showDashboardToast("❌ Reload error: " + (initData.message || ('HTTP ' + res.status)));
        return;
      }

      const startedTs = initData.timestamp || '';
      let lastPct = -1;
      let pollCount = 0;
      _activeBomReloadPoll = setInterval(async () => {
        pollCount++;
        try {
          const stRes = await fetch('/api/active-bom-status?_t=' + Date.now(), { cache: 'no-store' });
          if (stRes.ok) {
            const st = await stRes.json();
            if (st && st.status === 'processing' && typeof st.progress === 'number' && st.progress !== lastPct) {
              lastPct = st.progress;
              showDashboardToast(`⏳ Processing Active BOMs (${st.progress}%): ${st.message || ''}`);
            }
            const isFresh = !startedTs || !st.timestamp || st.timestamp >= startedTs || pollCount >= 4;
            if (st && st.status === 'completed' && pollCount >= 1 && isFresh) {
              clearInterval(_activeBomReloadPoll);
              _activeBomReloadPoll = null;
              showDashboardToast(`✓ All Active BOMs (${st.totalBoms || '3,718'} models) successfully updated! Reloading view...`);
              setTimeout(() => { window.location.reload(); }, 900);
              return;
            } else if (st && st.status === 'error' && pollCount >= 1) {
              clearInterval(_activeBomReloadPoll);
              _activeBomReloadPoll = null;
              showDashboardToast(`❌ Active BOM extraction error: ${st.message || 'Check server logs'}`);
              return;
            }
          }
        } catch (e) { }

        if (pollCount > 240) {
          clearInterval(_activeBomReloadPoll);
          _activeBomReloadPoll = null;
          showDashboardToast("Active BOM extraction timed out. Please refresh to check latest data.");
        }
      }, 1500);
    } catch (e) {
      showDashboardToast("Note: Please ensure the local web server is running.");
    }
  }
  window.triggerActiveBomReload = triggerActiveBomReload;

  function triggerErpPortalLogin() {
    triggerActiveBomReload();
  }
  window.triggerErpPortalLogin = triggerErpPortalLogin;

  // -------------------------------------------------------------
  // BOM Cache & Fetch Helpers
  // -------------------------------------------------------------
  function getCachedBomByKey(itemCode, version) {
    if (!itemCode) return null;
    const code = String(itemCode).trim();
    const ver = (version || '').trim();

    if (ver && bomCache[`${code}_${ver}`]) {
      return bomCache[`${code}_${ver}`];
    }
    if (bomCache[`${code}_default`]) {
      return bomCache[`${code}_default`];
    }
    if (bomCache[code]) {
      return bomCache[code];
    }

    const allKeys = Object.keys(bomCache);
    if (ver) {
      const matchKey = allKeys.find(k => k.toLowerCase() === `${code}_${ver}`.toLowerCase());
      if (matchKey) return bomCache[matchKey];
    }
    const matchPrefix = allKeys.find(k => k.startsWith(`${code}_`) || k === code);
    if (matchPrefix) return bomCache[matchPrefix];

    return null;
  }

  function isItemAvailable(itemCode, version) {
    if (!itemCode) return false;
    const code = String(itemCode).trim();
    const ver = (version || '').trim();
    if (bomCache[`${code}_${ver}`] || bomCache[`${code}_default`] || bomCache[code]) return true;
    if (availableBoms.has(`${code}_${ver}`) || availableBoms.has(code) || availableBoms.has(`${code}_default`) || availableBoms.has(`${code}_Standard`)) return true;
    for (const key of availableBoms) {
      if (key.startsWith(`${code}_`) || key === code) return true;
    }
    return false;
  }

  function isItemCached(item) {
    if (!item) return false;
    return isItemAvailable(item.ItemCode, item.Version);
  }

  function getCachedBom(item) {
    if (!item) return null;
    return getCachedBomByKey(item.ItemCode, item.Version);
  }

  let whereUsedFgIndex = null;
  let whereUsedFgIndexSig = '';

  function getWhereUsedFgIndex(wuData) {
    if (!wuData || !wuData.usages) return null;
    const sig = `${wuData.syncedAt || ''}|${wuData.totalUsages || ''}`;
    if (whereUsedFgIndex && whereUsedFgIndexSig === sig) {
      return whereUsedFgIndex;
    }
    const idxMap = new Map();
    const usages = wuData.usages;
    for (const rmCode in usages) {
      if (!Object.prototype.hasOwnProperty.call(usages, rmCode)) continue;
      const rows = usages[rmCode];
      if (!Array.isArray(rows)) continue;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const fgCode = row && row[3] != null ? String(row[3]).trim() : '';
        if (!fgCode) continue;
        let bucket = idxMap.get(fgCode);
        if (!bucket) {
          bucket = [];
          idxMap.set(fgCode, bucket);
        }
        bucket.push({ rmCode: String(rmCode).trim(), row });
      }
    }
    whereUsedFgIndex = idxMap;
    whereUsedFgIndexSig = sig;
    return whereUsedFgIndex;
  }

  function buildBomFromWhereUsed(itemCode, version) {
    const wuData = getWhereUsedData();
    if (!wuData || !wuData.usages) return null;
    const code = String(itemCode || '').trim();
    if (!code) return null;

    const idxMap = getWhereUsedFgIndex(wuData);
    const entries = idxMap ? idxMap.get(code) : null;
    if (!entries || entries.length === 0) return null;

    const reqVer = (version || '').trim().toLowerCase();
    let matchedEntries = entries;
    if (reqVer) {
      const exact = entries.filter(e => String(e.row[6] || 'Standard').trim().toLowerCase() === reqVer);
      if (exact.length > 0) {
        matchedEntries = exact;
      } else {
        const partial = entries.filter(e => String(e.row[6] || 'Standard').trim().toLowerCase().includes(reqVer));
        if (partial.length > 0) matchedEntries = partial;
      }
    } else {
      // Group to first available version so duplicate versions aren't merged
      const firstVer = String(entries[0].row[6] || 'Standard').trim().toLowerCase();
      matchedEntries = entries.filter(e => String(e.row[6] || 'Standard').trim().toLowerCase() === firstVer);
    }

    if (!matchedEntries.length) return null;

    const metaMap = wuData.meta || {};
    let totalValue = 0;
    const components = matchedEntries.map((entry, idx) => {
      const r = entry.row;
      const rmCode = entry.rmCode;
      const meta = metaMap[rmCode];
      const fbItems = (window.EBS_ITEM_MASTER_FALLBACK && window.EBS_ITEM_MASTER_FALLBACK.items) || null;
      const fb = fbItems ? fbItems[rmCode] : null;
      const rmName = (meta && meta[0]) ? meta[0] : ((fb && fb[0]) ? fb[0] : `RM #${rmCode}`);
      const uom = r[5] || (meta && meta[1]) || (fb && fb[1]) || 'PCS';
      const qty = parseFloat(r[9]) || 0;
      const price = (parseFloat(r[10]) || (meta ? parseFloat(meta[2]) : 0)) || 0;
      const value = r[11] != null ? (parseFloat(r[11]) || 0) : (qty * price);
      const store = r[7] || (fb && fb[2]) || '';
      const locator = r[8] || '';
      totalValue += value;
      return {
        SL: idx + 1,
        MajorCategory: '',
        MinorCategory: store,
        RmCode: rmCode,
        RmName: rmName,
        UOM: uom,
        Qty: qty,
        Price: price,
        Value: value,
        Store: store,
        Locator: locator
      };
    });

    const firstRow = matchedEntries[0].row;
    const resolvedVer = firstRow[6] && firstRow[6] !== 'Standard' ? String(firstRow[6]).trim() : (version || '');
    const catItem = allItems.find(it =>
      String(it.ItemCode).trim() === code &&
      (!resolvedVer || String(it.Version || '').trim().toLowerCase() === resolvedVer.toLowerCase())
    ) || allItems.find(it => String(it.ItemCode).trim() === code);

    const activeMonth = (catItem && catItem.ActiveMonth) || wuData.activeMonth || '';
    const bomObj = {
      ItemCode: code,
      ItemName: (catItem && catItem.ItemName) || firstRow[4] || '',
      Version: (catItem && catItem.Version) || resolvedVer || 'Standard',
      Org: (catItem && catItem.Org) || firstRow[0] || 'RAC',
      UnitCode: (catItem && catItem.UnitCode) || ((firstRow[0] === 'CAC' || firstRow[0] === 'Chiller') ? '205' : '202'),
      BomId: (catItem && catItem.BomId) || '',
      RMCost: (catItem && catItem.RMCost) || Math.round(totalValue * 100) / 100,
      ActiveMonth: activeMonth,
      TotalRMCount: components.length,
      Components: components,
      _freshLoaded: true,
      _source: 'rm_where_used_data'
    };

    const key = bomObj.Version ? `${code}_${bomObj.Version}` : code;
    bomCache[key] = bomObj;
    const trimmedVer = (version || '').trim();
    if (trimmedVer) bomCache[`${code}_${trimmedVer}`] = bomObj;
    if (!bomCache[code]) bomCache[code] = bomObj;
    return bomObj;
  }

  async function getOrFetchBom(itemCode, version) {
    if (!itemCode) return null;
    const code = String(itemCode).trim();
    const ver = (version || '').trim();
    const targetActiveMonth = (allItems[0] && allItems[0].ActiveMonth) || '';
    const isFileProtocol = typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';

    let bom = getCachedBomByKey(code, ver);
    if (bom && bom.Components && bom.Components.length > 0) {
      if (bom._freshLoaded || (isFileProtocol && (!targetActiveMonth || bom.ActiveMonth === targetActiveMonth))) {
        return bom;
      }
    }

    if (!isFileProtocol) {
      const candidateFiles = [];
      if (ver) {
        candidateFiles.push(`${code}_${ver}.json`);
      }

      // Check availableBoms for exact version match before falling back to generic code.json
      if (availableBoms && availableBoms.size > 0) {
        for (const key of availableBoms) {
          if (ver && key.toLowerCase() === `${code}_${ver}`.toLowerCase()) {
            const fn = `${key}.json`;
            if (!candidateFiles.includes(fn)) candidateFiles.unshift(fn);
          }
        }
      }

      candidateFiles.push(`${code}_Standard.json`, `${code}_default.json`, `${code}.json`);
      if (availableBoms && availableBoms.size > 0) {
        for (const key of availableBoms) {
          if (key.startsWith(`${code}_`)) {
            const fn = `${key}.json`;
            if (!candidateFiles.includes(fn)) candidateFiles.push(fn);
          }
        }
      }

      const syncedAt = (typeof RM_WHERE_USED_DATA !== 'undefined' && RM_WHERE_USED_DATA && RM_WHERE_USED_DATA.syncedAt) || '';
      const cacheBust = encodeURIComponent((targetActiveMonth || 'live') + '_' + (syncedAt || '0'));
      for (const filename of candidateFiles) {
        try {
          const res = await fetch('boms/' + encodeURIComponent(filename) + '?v=' + cacheBust, { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            if (data && data.Components && data.Components.length > 0) {
              data._freshLoaded = true;
              const key = ver ? `${code}_${ver}` : code;
              bomCache[key] = data;
              bomCache[`${code}_${data.Version || ver}`] = data;
              return data;
            }
          }
        } catch (err) {
          // Fallback to next candidate
        }
      }
    }

    // Reconstruct directly from in-memory RM_WHERE_USED_DATA (works 100% offline & on file://)
    let wuBom = buildBomFromWhereUsed(code, ver);
    if (!wuBom && !getWhereUsedData() && typeof ensureWhereUsedDataReadyAsync === 'function') {
      await ensureWhereUsedDataReadyAsync(20000);
      wuBom = buildBomFromWhereUsed(code, ver);
    }
    if (wuBom && wuBom.Components && wuBom.Components.length > 0) {
      return wuBom;
    }

    if (bom && bom.Components && bom.Components.length > 0) {
      return bom;
    }
    return null;
  }

  function updateStats() {
    if (statTotal) statTotal.textContent = allItems.length.toLocaleString();
    if (badgeTotalItems) badgeTotalItems.textContent = `${allItems.length.toLocaleString()} Items`;

    const activeMonthEl = document.getElementById('badgeActiveMonth');
    const latestMonth = (allItems[0] && allItems[0].ActiveMonth) || (typeof RM_WHERE_USED_DATA !== 'undefined' && RM_WHERE_USED_DATA.activeMonth) || '';
    if (activeMonthEl && latestMonth) {
      activeMonthEl.textContent = `📅 Active Month: ${latestMonth}`;
    }

    const racCount = allItems.filter(i => i.Org === 'RAC').length;
    const cacCount = allItems.filter(i => i.Org === 'CAC').length;
    if (statRac) statRac.textContent = racCount.toLocaleString();
    if (statCac) statCac.textContent = cacCount.toLocaleString();

    const loadedCount = Math.max(Object.keys(bomCache).length, availableBoms.size);
    if (statLoadedBoms) statLoadedBoms.textContent = loadedCount.toLocaleString();
  }

  function populateCatalogDatalist() {
    if (!catalogCodeList) return;
    catalogCodeList.innerHTML = '';
    const seen = new Set();
    const fragment = document.createDocumentFragment();

    allItems.forEach(item => {
      if (item.ItemCode && !seen.has(item.ItemCode)) {
        seen.add(item.ItemCode);
        const opt = document.createElement('option');
        opt.value = item.ItemCode;
        const shortName = item.ItemName ? item.ItemName.substring(0, 42) : '';
        opt.label = `${item.ItemCode} - ${shortName}`;
        fragment.appendChild(opt);
      }
    });

    catalogCodeList.appendChild(fragment);
  }

  // -------------------------------------------------------------
  // Deviation View: Input & Version Handlers
  // -------------------------------------------------------------
  function handleCodeInput(side) {
    const isBefore = side === 'before';
    const codeInput = isBefore ? devBeforeItemCode : devAfterItemCode;
    const clearBtn = isBefore ? btnClearBeforeCode : btnClearAfterCode;
    const verSelect = isBefore ? devBeforeVersion : devAfterVersion;
    const infoPill = isBefore ? beforeModelInfo : afterModelInfo;
    const badge = isBefore ? beforeStatusBadge : afterStatusBadge;

    if (!codeInput || !verSelect) return;
    const code = (codeInput.value || '').trim();
    if (clearBtn) clearBtn.style.display = code ? 'block' : 'none';

    verSelect.innerHTML = '<option value="">Select Version</option>';

    if (!code) {
      if (infoPill) infoPill.innerHTML = '<span style="color: #94a3b8;">Enter Item Code to preview model info</span>';
      if (badge) {
        badge.textContent = 'Not Selected';
        badge.style.background = '#94a3b8';
      }
      return;
    }

    const matches = allItems.filter(it => String(it.ItemCode).trim() === code);

    if (matches.length === 0) {
      if (infoPill) infoPill.innerHTML = `<span style="color: #ef4444; font-weight: 600;">⚠️ Item Code #${escapeHtml(code)} not found in Active Catalog</span>`;
      if (badge) {
        badge.textContent = 'Not Found';
        badge.style.background = '#ef4444';
      }
      return;
    }

    const versions = [];
    matches.forEach(m => {
      const v = (m.Version || 'Standard').trim();
      if (!versions.includes(v)) versions.push(v);
    });

    versions.forEach(v => {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      verSelect.appendChild(opt);
    });

    if (versions.length > 0) {
      verSelect.value = versions[0];
    }

    updateModelInfoDisplay(side);
  }

  function updateModelInfoDisplay(side) {
    const isBefore = side === 'before';
    const codeInput = isBefore ? devBeforeItemCode : devAfterItemCode;
    const verSelect = isBefore ? devBeforeVersion : devAfterVersion;
    const infoPill = isBefore ? beforeModelInfo : afterModelInfo;
    const badge = isBefore ? beforeStatusBadge : afterStatusBadge;

    if (!codeInput || !verSelect || !infoPill || !badge) return;
    const code = (codeInput.value || '').trim();
    const ver = (verSelect.value || '').trim();

    if (!code) return;

    const item = allItems.find(it =>
      String(it.ItemCode).trim() === code &&
      ((it.Version || 'Standard').trim().toLowerCase() === ver.toLowerCase() || !ver)
    ) || allItems.find(it => String(it.ItemCode).trim() === code);

    if (!item) return;

    const cachedBom = getCachedBomByKey(code, ver);
    const available = isItemAvailable(code, ver);
    if (cachedBom && cachedBom.Components && cachedBom.Components.length > 0) {
      badge.textContent = `🟢 Ready (${cachedBom.Components.length} RMs)`;
      badge.style.background = '#10b981';
    } else if (available) {
      badge.textContent = '🟢 Ready (Downloaded)';
      badge.style.background = '#10b981';
    } else {
      badge.textContent = '🟡 Online Only (EBS)';
      badge.style.background = '#f59e0b';
    }

    infoPill.innerHTML = `
      <div style="font-weight: 700; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(item.ItemName)}">
        ${escapeHtml(item.ItemName)}
      </div>
      <div style="display: flex; gap: 8px; margin-top: 3px; font-size: 11.5px; opacity: 0.9; flex-wrap: wrap;">
        <span><strong>Org:</strong> ${item.Org || '-'}</span>
        <span><strong>UOM:</strong> ${item.UOM || 'PCS'}</span>
        <span><strong>Cost:</strong> ৳${formatNum(item.RMCost)}</span>
      </div>
    `;
  }

  // -------------------------------------------------------------
  // Helper Actions (Swap, Clone, Sample, Clear Filters)
  // -------------------------------------------------------------
  function swapBeforeAfter() {
    const bCode = devBeforeItemCode.value;
    const bVer = devBeforeVersion.value;
    const aCode = devAfterItemCode.value;
    const aVer = devAfterVersion.value;

    devBeforeItemCode.value = aCode;
    handleCodeInput('before');
    devBeforeVersion.value = aVer;
    updateModelInfoDisplay('before');

    devAfterItemCode.value = bCode;
    handleCodeInput('after');
    devAfterVersion.value = bVer;
    updateModelInfoDisplay('after');

    if (currentDeviationData) {
      runBOMDeviationAnalysis();
    }
  }

  function cloneBeforeToAfter() {
    const bCode = (devBeforeItemCode.value || '').trim();
    if (!bCode) {
      alert('Please enter a Before Item Code first.');
      return;
    }

    devAfterItemCode.value = bCode;
    handleCodeInput('after');

    const bVer = devBeforeVersion.value;
    const options = Array.from(devAfterVersion.options).map(o => o.value).filter(v => v);
    if (options.length > 1) {
      const otherVer = options.find(v => v !== bVer) || options[0];
      devAfterVersion.value = otherVer;
    }
    updateModelInfoDisplay('after');
  }

  function loadSampleDeviation() {
    // 448516: FREDO-0201 vs FREDO-0302
    devBeforeItemCode.value = '448516';
    handleCodeInput('before');
    devBeforeVersion.value = 'FREDO-0201';
    updateModelInfoDisplay('before');

    devAfterItemCode.value = '448516';
    handleCodeInput('after');
    devAfterVersion.value = 'FREDO-0302';
    updateModelInfoDisplay('after');

    runBOMDeviationAnalysis();
  }

  function clearAllFilters() {
    devBeforeItemCode.value = '';
    handleCodeInput('before');
    devAfterItemCode.value = '';
    handleCodeInput('after');

    resetSlicers();
    if (deviationResultsSection) {
      deviationResultsSection.style.display = 'none';
    }
    currentDeviationData = null;
  }

  function resetSlicers() {
    currentDevFilter = 'DIFF';
    currentCategoryFilter = 'ALL';
    currentCostFilter = 'ALL';
    currentRmGroupFilter = 'ALL';
    if (devTableSearch) devTableSearch.value = '';
    if (filterRmNameDesc) filterRmNameDesc.value = '';
    if (btnClearRmNameFilter) btnClearRmNameFilter.style.display = 'none';

    slicerStatusPills.forEach(p => {
      p.classList.remove('active');
      if (p.getAttribute('data-filter') === 'DIFF') p.classList.add('active');
    });

    if (slicerCategory) slicerCategory.value = 'ALL';
    if (slicerCost) slicerCost.value = 'ALL';
    if (slicerRmGroup) slicerRmGroup.value = 'ALL';

    if (currentDeviationData) {
      renderDeviationTable();
    }
  }

  // -------------------------------------------------------------
  // Intelligent RM Component Subsystem Classifier & Badges
  // -------------------------------------------------------------
  const RM_GROUP_CONFIG = {
    'CARTON': { label: 'CARTON', icon: '📦', bg: '#fae8ff', color: '#86198f', border: '#f5d0fe', order: 1 },
    'PCB': { label: 'PCB', icon: '📟', bg: '#f3e8ff', color: '#6b21a8', border: '#d8b4fe', order: 2 },
    'Motor': { label: 'Motor', icon: '⚙️', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc', order: 3 },
    'MOTOR': { label: 'Motor', icon: '⚙️', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc', order: 3 },
    'STEPPER MOTOR': { label: 'STEPPER MOTOR', icon: '🔄', bg: '#e0f2fe', color: '#0284c7', border: '#bae6fd', order: 4 },
    'COMPRESSOR': { label: 'COMPRESSOR', icon: '🗜️', bg: '#ecfdf5', color: '#047857', border: '#a7f3d0', order: 5 },
    'CABLE': { label: 'CABLE', icon: '🔌', bg: '#e0e7ff', color: '#3730a3', border: '#c7d2fe', order: 6 },
    'Service Cable': { label: 'Service Cable', icon: '🔌', bg: '#e0e7ff', color: '#3730a3', border: '#c7d2fe', order: 7 },
    'Power Cable': { label: 'Power Cable', icon: '🔌', bg: '#e0e7ff', color: '#3730a3', border: '#c7d2fe', order: 8 },
    'STICKER': { label: 'STICKER', icon: '🏷️', bg: '#fdf4ff', color: '#a21caf', border: '#f0abfc', order: 9 },
    'Combine Sticker': { label: 'Combine Sticker', icon: '🏷️', bg: '#fdf4ff', color: '#a21caf', border: '#f0abfc', order: 10 },
    'BARCODE LABEL': { label: 'BARCODE LABEL', icon: '🏷️', bg: '#fdf4ff', color: '#a21caf', border: '#f0abfc', order: 11 },
    'BARCODE RIBBON': { label: 'BARCODE RIBBON', icon: '🏷️', bg: '#fdf4ff', color: '#a21caf', border: '#f0abfc', order: 12 },
    'Sensor': { label: 'Sensor', icon: '🌡️', bg: '#ffedd5', color: '#c2410c', border: '#fed7aa', order: 13 },
    'SENSOR': { label: 'Sensor', icon: '🌡️', bg: '#ffedd5', color: '#c2410c', border: '#fed7aa', order: 13 },
    'SHEET METAL': { label: 'SHEET METAL', icon: '🏗️', bg: '#f1f5f9', color: '#334155', border: '#cbd5e1', order: 14 },
    'ALUZINC SHEET': { label: 'ALUZINC SHEET', icon: '🏗️', bg: '#f1f5f9', color: '#334155', border: '#cbd5e1', order: 15 },
    'Display': { label: 'Display', icon: '🖥️', bg: '#ede9fe', color: '#5b21b6', border: '#ddd6fe', order: 16 },
    'Display Cover': { label: 'Display Cover', icon: '🖥️', bg: '#ede9fe', color: '#5b21b6', border: '#ddd6fe', order: 17 },
    'evaporator': { label: 'Evaporator', icon: '❄️', bg: '#cffafe', color: '#0e7490', border: '#a5f3fc', order: 18 },
    'EVAPORATOR': { label: 'Evaporator', icon: '❄️', bg: '#cffafe', color: '#0e7490', border: '#a5f3fc', order: 18 },
    'Evaporator': { label: 'Evaporator', icon: '❄️', bg: '#cffafe', color: '#0e7490', border: '#a5f3fc', order: 18 },
    'CONDENSER': { label: 'CONDENSER', icon: '🧊', bg: '#ccfbf1', color: '#0f766e', border: '#99f6e4', order: 19 },
    'Top Panel': { label: 'Top Panel', icon: '🚪', bg: '#f8fafc', color: '#1e293b', border: '#e2e8f0', order: 20 },
    'Front Panel': { label: 'Front Panel', icon: '🚪', bg: '#f8fafc', color: '#1e293b', border: '#e2e8f0', order: 21 },
    'Side Cover': { label: 'Side Cover', icon: '🛡️', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1', order: 22 },
    'Back Net': { label: 'Back Net', icon: '🛡️', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1', order: 23 },
    'Front Net': { label: 'Front Net', icon: '🛡️', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1', order: 24 },
    'COPPER TUBE': { label: 'COPPER TUBE', icon: '🪈', bg: '#fed7aa', color: '#9a3412', border: '#fdba74', order: 25 },
    'CAPILLARY TUBE': { label: 'CAPILLARY TUBE', icon: '🪈', bg: '#fed7aa', color: '#9a3412', border: '#fdba74', order: 26 },
    'Service Pipe': { label: 'Service Pipe', icon: '🪈', bg: '#fed7aa', color: '#9a3412', border: '#fdba74', order: 27 },
    'SCREW': { label: 'SCREW', icon: '🔩', bg: '#f8fafc', color: '#475569', border: '#e2e8f0', order: 28 },
    'ODU BASE': { label: 'ODU BASE', icon: '🧱', bg: '#fef3c7', color: '#92400e', border: '#fde68a', order: 29 },
    'IDU BASE': { label: 'IDU BASE', icon: '🧱', bg: '#fef3c7', color: '#92400e', border: '#fde68a', order: 30 },
    'MANUAL': { label: 'MANUAL', icon: '📖', bg: '#fef9c3', color: '#854d0e', border: '#fde047', order: 31 },
    'SERVICE VALVE': { label: 'SERVICE VALVE', icon: '🚰', bg: '#dbeafe', color: '#1d4ed8', border: '#bfdbfe', order: 32 },
    'VALVE': { label: 'VALVE', icon: '🚰', bg: '#dbeafe', color: '#1d4ed8', border: '#bfdbfe', order: 32 },
    'CONNECTOR': { label: 'CONNECTOR', icon: '🔗', bg: '#e0e7ff', color: '#4338ca', border: '#c7d2fe', order: 33 },
    'CHEMICAL': { label: 'CHEMICAL', icon: '🧪', bg: '#ffe4e6', color: '#be123c', border: '#fecdd3', order: 34 },
    'PAINT': { label: 'PAINT', icon: '🎨', bg: '#ffe4e6', color: '#be123c', border: '#fecdd3', order: 35 },
    'INK': { label: 'INK', icon: '🖋️', bg: '#ffe4e6', color: '#be123c', border: '#fecdd3', order: 36 },
    'INSULATION PIPE': { label: 'INSULATION PIPE', icon: '🧥', bg: '#ecfccb', color: '#4d7c0f', border: '#d9f99d', order: 37 },
    'REMOTE': { label: 'REMOTE', icon: '📱', bg: '#f3e8ff', color: '#7e22ce', border: '#e9d5ff', order: 38 },
    'HEADER': { label: 'HEADER', icon: '🔀', bg: '#ccfbf1', color: '#115e59', border: '#99f6e4', order: 39 },
    'CAPACITOR': { label: 'CAPACITOR', icon: '🔋', bg: '#fef08a', color: '#854d0e', border: '#fde047', order: 40 },
    'FAN': { label: 'FAN', icon: '🌀', bg: '#e0f2fe', color: '#0284c7', border: '#7dd3fc', order: 41 },
    'Blower': { label: 'Blower', icon: '🌀', bg: '#e0f2fe', color: '#0284c7', border: '#7dd3fc', order: 42 },
    'Louver': { label: 'Louver', icon: '🪟', bg: '#f1f5f9', color: '#334155', border: '#cbd5e1', order: 43 },
    'Vertical Vane': { label: 'Vertical Vane', icon: '🪟', bg: '#f1f5f9', color: '#334155', border: '#cbd5e1', order: 44 },
    'Other': { label: 'Other RM', icon: '🧩', bg: '#f1f5f9', color: '#64748b', border: '#cbd5e1', order: 99 }
  };

  function classifyRmComponent(name, code, category) {
    // 1. Primary Source: Exact Master Mapping from Excel Sheet (RAC NEW BOM CHECK...4.xlsm)
    if (code && typeof RM_CODE_TO_GROUP !== 'undefined') {
      const cleanCode = String(code).trim();
      if (RM_CODE_TO_GROUP[cleanCode]) {
        return RM_CODE_TO_GROUP[cleanCode];
      }
    }

    if (!name) return 'Other';
    const n = String(name).toLowerCase();
    const c = String(category || '').toLowerCase();

    // 2. Secondary Source: Rule-based classification adhering to the Excel's Group definitions
    if (/\b(carton|box|kraft|liner|paper|poly|packaging)\b/i.test(n) || /\bpackaging\b/i.test(c)) {
      if (/\b(sticker|label|barcode|ribbon)\b/i.test(n)) return 'STICKER';
      if (/\bmanual\b/i.test(n)) return 'MANUAL';
      return 'CARTON';
    }

    if (/\b(pcba?|mother\s*board|main\s*board|control\s*board|display\s*board|driver\s*board|inverter\s*board|power\s*board|filter\s*board|terminal\s*block|connector)\b/i.test(n)) {
      if (/\bconnector\b/i.test(n)) return 'CONNECTOR';
      return 'PCB';
    }

    if (/\b(stepper\s*motor)\b/i.test(n)) return 'STEPPER MOTOR';
    if (/\b(motor|bldc|fan\s*motor)\b/i.test(n)) return 'Motor';
    if (/\b(fan|blower|propeller)\b/i.test(n)) return 'FAN';

    if (/\b(sensor|thermistor|ambient\s*temp|temp\s*sensor|temperature\s*sensor|coil\s*sensor|probe)\b/i.test(n)) {
      return 'Sensor';
    }

    if (/\b(compressor)\b/i.test(n)) return 'COMPRESSOR';

    if (/\b(service\s*cable)\b/i.test(n)) return 'Service Cable';
    if (/\b(power\s*cable|power\s*cord)\b/i.test(n)) return 'Power Cable';
    if (/\b(cable|wire\s*harness|lead\s*wire)\b/i.test(n) && !/\b(gi\s*wire|stitching\s*wire|flat\s*wire)\b/i.test(n)) {
      return 'CABLE';
    }

    if (/\b(sticker|label|barcode|ribbon)\b/i.test(n)) return 'STICKER';
    if (/\b(manual|warranty)\b/i.test(n)) return 'MANUAL';
    if (/\b(remote)\b/i.test(n)) return 'REMOTE';

    if (/\b(evaporator|evap|cooling\s*coil)\b/i.test(n)) return 'EVAPORATOR';
    if (/\b(condenser|condensor|outdoor\s*coil|microchannel)\b/i.test(n)) return 'CONDENSER';

    if (/\b(service\s*pipe)\b/i.test(n)) return 'Service Pipe';
    if (/\b(copper\s*tube|copper\s*pipe)\b/i.test(n)) return 'COPPER TUBE';
    if (/\b(capillary)\b/i.test(n)) return 'CAPILLARY TUBE';
    if (/\b(insulation\s*pipe|rubber\s*insulation)\b/i.test(n)) return 'INSULATION PIPE';

    if (/\b(service\s*valve|expansion\s*valve|4-way\s*valve|valve)\b/i.test(n)) return 'SERVICE VALVE';

    if (/\b(idu\s*base|indoor\s*base)\b/i.test(n)) return 'IDU BASE';
    if (/\b(odu\s*base|outdoor\s*base|base\s*pan|chassis)\b/i.test(n)) return 'ODU BASE';

    if (/\b(top\s*panel|top\s*cover)\b/i.test(n)) return 'Top Panel';
    if (/\b(front\s*panel|front\s*cover)\b/i.test(n)) return 'Front Panel';
    if (/\b(side\s*cover|side\s*panel)\b/i.test(n)) return 'Side Cover';
    if (/\b(back\s*net)\b/i.test(n)) return 'Back Net';
    if (/\b(front\s*net)\b/i.test(n)) return 'Front Net';
    if (/\b(display)\b/i.test(n)) return 'Display';
    if (/\b(louver|vertical\s*vane|vane)\b/i.test(n)) return 'Louver';

    if (/\b(screw|bolt|nut|washer|m\d+[\.-]\d+|self\s*tapping)\b/i.test(n)) return 'SCREW';
    if (/\b(sheet\s*metal|aluzinc|galvanized)\b/i.test(n)) return 'SHEET METAL';
    if (/\b(capacitor)\b/i.test(n)) return 'CAPACITOR';

    if (/\b(paint)\b/i.test(n)) return 'PAINT';
    if (/\b(ink)\b/i.test(n)) return 'INK';
    if (/\b(resin|solvent|thinner|chemical|glue|borax|sohaga|caustic|anti-fungus)\b/i.test(n) || /\bchemical\b/i.test(c)) {
      return 'CHEMICAL';
    }

    return 'Other';
  }

  function getGroupBadge(groupKey) {
    if (!groupKey) groupKey = 'Other';
    const conf = RM_GROUP_CONFIG[groupKey] || {
      label: groupKey,
      icon: '🧩',
      bg: '#f8fafc',
      color: '#334155',
      border: '#cbd5e1'
    };
    const icon = conf.icon || '🧩';
    const label = conf.label || groupKey;
    return `<span style="display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700; background: ${conf.bg}; color: ${conf.color}; border: 1px solid ${conf.border}; white-space: nowrap;">${icon} ${escapeHtml(label)}</span>`;
  }

  // -------------------------------------------------------------
  // BOM Deviation Core Analysis Engine
  // -------------------------------------------------------------
  async function runBOMDeviationAnalysis() {
    const beforeCode = (devBeforeItemCode.value || '').trim();
    const beforeVer = (devBeforeVersion.value || '').trim();
    const afterCode = (devAfterItemCode.value || '').trim();
    const afterVer = (devAfterVersion.value || '').trim();

    if (!beforeCode || !afterCode) {
      alert('Please enter both Before and After Item Codes.');
      return;
    }

    const originalBtnText = btnActionCompare ? btnActionCompare.innerHTML : '';
    if (btnActionCompare) {
      btnActionCompare.disabled = true;
      btnActionCompare.innerHTML = `<span>⏳</span> Comparing...`;
    }

    try {
      const [beforeBom, afterBom] = await Promise.all([
        getOrFetchBom(beforeCode, beforeVer),
        getOrFetchBom(afterCode, afterVer)
      ]);

      if (!beforeBom || !beforeBom.Components || beforeBom.Components.length === 0) {
        alert(`⚠️ Before BOM for Item #${beforeCode} (${beforeVer || 'Standard'}) could not be loaded.\n\nPlease verify this item in Walton EBS.`);
        return;
      }

      if (!afterBom || !afterBom.Components || afterBom.Components.length === 0) {
        alert(`⚠️ After BOM for Item #${afterCode} (${afterVer || 'Standard'}) could not be loaded.\n\nPlease verify this item in Walton EBS.`);
        return;
      }

      if (beforeStatusBadge) {
        beforeStatusBadge.textContent = `🟢 Ready (${beforeBom.Components.length} RMs)`;
        beforeStatusBadge.style.background = '#10b981';
      }
      if (afterStatusBadge) {
        afterStatusBadge.textContent = `🟢 Ready (${afterBom.Components.length} RMs)`;
        afterStatusBadge.style.background = '#10b981';
      }

      // Map components by RM Code
      const beforeMap = new Map();
      beforeBom.Components.forEach(c => {
        beforeMap.set(String(c.RmCode).trim(), c);
      });

      const afterMap = new Map();
      afterBom.Components.forEach(c => {
        afterMap.set(String(c.RmCode).trim(), c);
      });

      const allRmCodes = new Set([...beforeMap.keys(), ...afterMap.keys()]);
      const deviations = [];

      let totalBeforeCost = 0;
      let totalAfterCost = 0;
      let addedCount = 0;
      let removedCount = 0;
      let changedCount = 0;
      let sameCount = 0;

      allRmCodes.forEach(rmCode => {
        const b = beforeMap.get(rmCode);
        const a = afterMap.get(rmCode);

        const bQty = b ? (parseFloat(b.Qty) || 0) : 0;
        const aQty = a ? (parseFloat(a.Qty) || 0) : 0;
        const bPrice = b ? (parseFloat(b.Price) || 0) : 0;
        const aPrice = a ? (parseFloat(a.Price) || 0) : 0;
        const price = aPrice || bPrice;

        const bVal = b ? (parseFloat(b.Value) || (bQty * bPrice)) : 0;
        const aVal = a ? (parseFloat(a.Value) || (aQty * aPrice)) : 0;

        totalBeforeCost += bVal;
        totalAfterCost += aVal;

        const deltaQty = aQty - bQty;
        const costImpact = aVal - bVal;

        let type = 'SAME';
        if (!b && a) {
          type = 'ADDED';
          addedCount++;
        } else if (b && !a) {
          type = 'REMOVED';
          removedCount++;
        } else if (Math.abs(deltaQty) > 0.00001) {
          type = 'CHANGED';
          changedCount++;
        } else {
          type = 'SAME';
          sameCount++;
        }

        const itemRmName = (a && a.RmName) || (b && b.RmName) || '';
        const itemMajorCat = (a && a.MajorCategory) || (b && b.MajorCategory) || '';
        const rmGroup = classifyRmComponent(itemRmName, rmCode, itemMajorCat);

        deviations.push({
          type,
          rmGroup,
          rmCode,
          rmName: itemRmName,
          majorCategory: itemMajorCat,
          minorCategory: (a && a.MinorCategory) || (b && b.MinorCategory) || '',
          uom: (a && a.UOM) || (b && b.UOM) || '',
          beforeQty: b ? bQty : null,
          afterQty: a ? aQty : null,
          deltaQty,
          price,
          costImpact
        });
      });

      // Sort order: ADDED -> REMOVED -> CHANGED -> SAME, then by abs(costImpact) descending
      const typeOrder = { 'ADDED': 1, 'REMOVED': 2, 'CHANGED': 3, 'SAME': 4 };
      deviations.sort((x, y) => {
        if (typeOrder[x.type] !== typeOrder[y.type]) {
          return typeOrder[x.type] - typeOrder[y.type];
        }
        return Math.abs(y.costImpact) - Math.abs(x.costImpact);
      });

      const costDiff = totalAfterCost - totalBeforeCost;
      const diffPct = totalBeforeCost > 0 ? ((costDiff / totalBeforeCost) * 100) : 0;

      currentDeviationData = {
        beforeCode,
        beforeVer,
        afterCode,
        afterVer,
        beforeBom,
        afterBom,
        deviations,
        totalBeforeCost,
        totalAfterCost,
        costDiff,
        diffPct,
        counts: {
          added: addedCount,
          removed: removedCount,
          changed: changedCount,
          same: sameCount,
          diff: addedCount + removedCount + changedCount,
          total: deviations.length
        }
      };

      // Update KPI Ribbon
      if (kpiBeforeCost) kpiBeforeCost.textContent = `৳${formatNum(totalBeforeCost, 2)}`;
      if (kpiBeforeCount) kpiBeforeCount.textContent = `${beforeMap.size} components`;

      if (kpiAfterCost) kpiAfterCost.textContent = `৳${formatNum(totalAfterCost, 2)}`;
      if (kpiAfterCount) kpiAfterCount.textContent = `${afterMap.size} components`;

      const diffSign = costDiff > 0 ? '+' : '';
      if (kpiCostDiff) kpiCostDiff.textContent = `${diffSign}৳${formatNum(costDiff, 2)}`;
      if (kpiCostDiffPct) kpiCostDiffPct.textContent = `${diffSign}${diffPct.toFixed(2)}% variance`;

      if (kpiCostDiffCard && kpiCostDiff) {
        kpiCostDiffCard.classList.remove('is-increase', 'is-savings', 'is-neutral');
        kpiCostDiffCard.style.borderLeft = '';
        if (costDiff > 0.01) {
          kpiCostDiffCard.classList.add('is-increase');
          kpiCostDiff.style.color = '#b91c1c';
        } else if (costDiff < -0.01) {
          kpiCostDiffCard.classList.add('is-savings');
          kpiCostDiff.style.color = '#15803d';
        } else {
          kpiCostDiffCard.classList.add('is-neutral');
          kpiCostDiff.style.color = (document.documentElement.getAttribute('data-theme') === 'light') ? '#0f172a' : '#ffffff';
        }
      }

      if (kpiAddedCount) kpiAddedCount.textContent = addedCount;
      if (kpiRemovedCount) kpiRemovedCount.textContent = removedCount;
      if (kpiChangedCount) kpiChangedCount.textContent = changedCount;

      // Slicer Count Badges
      if (countFilterDiff) countFilterDiff.textContent = currentDeviationData.counts.diff;
      if (countFilterAdded) countFilterAdded.textContent = addedCount;
      if (countFilterRemoved) countFilterRemoved.textContent = removedCount;
      if (countFilterChanged) countFilterChanged.textContent = changedCount;
      if (countFilterSame) countFilterSame.textContent = sameCount;
      if (countFilterAll) countFilterAll.textContent = deviations.length;

      // Populate Category Slicer
      if (slicerCategory) {
        const categories = [...new Set(deviations.map(d => d.majorCategory).filter(Boolean))].sort();
        slicerCategory.innerHTML = `<option value="ALL">All Categories (${deviations.length})</option>`;
        categories.forEach(cat => {
          const count = deviations.filter(d => d.majorCategory === cat).length;
          const opt = document.createElement('option');
          opt.value = cat;
          opt.textContent = `${cat} (${count})`;
          slicerCategory.appendChild(opt);
        });
        slicerCategory.value = currentCategoryFilter;
      }

      // Populate RM Group Slicer (PCB, Motor, Sensor, Cable, etc.)
      if (slicerRmGroup) {
        const distinctGroups = [...new Set(deviations.map(d => d.rmGroup))];
        distinctGroups.sort((a, b) => {
          const orderA = (RM_GROUP_CONFIG[a] && RM_GROUP_CONFIG[a].order) || 99;
          const orderB = (RM_GROUP_CONFIG[b] && RM_GROUP_CONFIG[b].order) || 99;
          return orderA - orderB;
        });

        slicerRmGroup.innerHTML = `<option value="ALL">All RM Groups (${deviations.length})</option>`;
        distinctGroups.forEach(grp => {
          const count = deviations.filter(d => d.rmGroup === grp).length;
          const conf = RM_GROUP_CONFIG[grp] || RM_GROUP_CONFIG['Other'];
          const opt = document.createElement('option');
          opt.value = grp;
          opt.textContent = `${conf.icon} ${conf.label} (${count})`;
          slicerRmGroup.appendChild(opt);
        });
        slicerRmGroup.value = currentRmGroupFilter;
      }

      // Show Results Section
      if (deviationResultsSection) {
        deviationResultsSection.style.display = 'block';
      }

      renderDeviationTable();
    } finally {
      if (btnActionCompare) {
        btnActionCompare.disabled = false;
        btnActionCompare.innerHTML = originalBtnText;
      }
    }
  }

  // -------------------------------------------------------------
  // Deviation Table Rendering (With Slicers, RM Name Search & Green Marking)
  // -------------------------------------------------------------
  function highlightMatchText(text, query) {
    if (!text) return '-';
    if (!query) return escapeHtml(String(text));
    const str = String(text);
    const safeQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${safeQuery})`, 'gi');
    return escapeHtml(str).replace(regex, '<mark class="search-highlight">$1</mark>');
  }

  // Purely presentational pagination state for Deviation Details table (zero change to business logic / exports)
  let _devCurrentPage = 1;
  let _devRowsPerPage = 50;
  let _devLastFilterSig = '';
  let _devPaginationBound = false;

  function _bindDevPaginationOnce() {
    if (_devPaginationBound) return;
    _devPaginationBound = true;
    const prevBtn = document.getElementById('btnDevPrevPage');
    const nextBtn = document.getElementById('btnDevNextPage');
    const sizeSel = document.getElementById('devRowsPerPageSelect');
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (_devCurrentPage > 1) {
          _devCurrentPage--;
          renderDeviationTable();
        }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        _devCurrentPage++;
        renderDeviationTable();
      });
    }
    if (sizeSel) {
      sizeSel.addEventListener('change', () => {
        const v = sizeSel.value;
        _devRowsPerPage = (v === 'ALL') ? 0 : (parseInt(v, 10) || 50);
        _devCurrentPage = 1;
        renderDeviationTable();
      });
    }
  }

  function renderDeviationTable() {
    if (!currentDeviationData || !deviationTableBody) return;
    _bindDevPaginationOnce();
    deviationTableBody.innerHTML = '';

    const rawSearch = (filterRmNameDesc ? filterRmNameDesc.value : '') ||
      (devTableSearch ? devTableSearch.value : '');
    const searchQuery = rawSearch.trim().toLowerCase();

    if (btnClearRmNameFilter) {
      btnClearRmNameFilter.style.display = rawSearch ? 'block' : 'none';
    }

    let list = currentDeviationData.deviations;

    // 1. Filter by Change Type Slicer
    if (currentDevFilter === 'DIFF') {
      list = list.filter(d => d.type !== 'SAME');
    } else if (currentDevFilter !== 'ALL') {
      list = list.filter(d => d.type === currentDevFilter);
    }

    // 2. Filter by Category Slicer
    if (currentCategoryFilter !== 'ALL') {
      list = list.filter(d => d.majorCategory === currentCategoryFilter);
    }

    // 3. Filter by Cost Impact Slicer
    if (currentCostFilter === 'INCREASE') {
      list = list.filter(d => d.costImpact > 0.01);
    } else if (currentCostFilter === 'SAVINGS') {
      list = list.filter(d => d.costImpact < -0.01);
    } else if (currentCostFilter === 'ZERO') {
      list = list.filter(d => Math.abs(d.costImpact) <= 0.01);
    }

    // 4. Filter by RM Group Slicer
    if (currentRmGroupFilter !== 'ALL') {
      list = list.filter(d => d.rmGroup === currentRmGroupFilter);
    }

    // 5. Filter by RM Name / Description & RM Code Search Query
    if (searchQuery) {
      list = list.filter(d =>
        (d.rmName && d.rmName.toLowerCase().includes(searchQuery)) ||
        (d.rmCode && d.rmCode.toLowerCase().includes(searchQuery)) ||
        (d.majorCategory && d.majorCategory.toLowerCase().includes(searchQuery)) ||
        (d.minorCategory && d.minorCategory.toLowerCase().includes(searchQuery)) ||
        (d.rmGroup && d.rmGroup.toLowerCase().includes(searchQuery))
      );
    }

    // Reset page when filter signature changes
    const filterSig = [currentDevFilter, currentCategoryFilter, currentCostFilter, currentRmGroupFilter, searchQuery, list.length, isGroupedView ? 'G' : 'F'].join('|');
    if (filterSig !== _devLastFilterSig) {
      _devLastFilterSig = filterSig;
      _devCurrentPage = 1;
    }

    if (devMatchCountText) {
      if (searchQuery) {
        devMatchCountText.innerHTML = `Showing <strong style="color: #1565d8;">${list.length}</strong> of ${currentDeviationData.deviations.length} components matching <span style="background: #dbeafe; color: #1e40af; padding: 2px 7px; border-radius: 4px; font-size: 12px; font-weight: 600;">"${escapeHtml(rawSearch)}"</span>`;
      } else {
        devMatchCountText.innerHTML = `Showing <strong style="color: #1565d8;">${list.length}</strong> of ${currentDeviationData.deviations.length} components matching active slicers`;
      }
    }

    const pgPrev = document.getElementById('btnDevPrevPage');
    const pgNext = document.getElementById('btnDevNextPage');
    const pgInfo = document.getElementById('devPageInfoText');

    if (list.length === 0) {
      if (pgInfo) pgInfo.textContent = 'Page 0 of 0';
      if (pgPrev) pgPrev.disabled = true;
      if (pgNext) pgNext.disabled = true;
      deviationTableBody.innerHTML = `
        <tr>
          <td colspan="12" style="text-align: center; padding: 36px; color: #64748b; font-size: 13.5px;">
            🔍 No components found matching <strong style="color: #0f172a;">"${escapeHtml(rawSearch || 'selected slicers')}"</strong>.<br>
            <button onclick="document.getElementById('btnClearRmNameFilter') ? document.getElementById('btnClearRmNameFilter').click() : document.getElementById('btnResetSlicers').click()" style="margin-top: 10px; padding: 6px 14px; background: #1565d8; color: #ffffff; border: none; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 12.5px;">
              ✕ Clear Search Filter
            </button>
          </td>
        </tr>
      `;
      return;
    }

    function createRow(d) {
      const tr = document.createElement('tr');
      if (d.type === 'ADDED') tr.className = 'diff-added';
      else if (d.type === 'REMOVED') tr.className = 'diff-removed';
      else if (d.type === 'CHANGED') tr.className = 'diff-changed';

      // Change Type Badge
      let badgeHtml = '';
      if (d.type === 'ADDED') badgeHtml = '<span class="diff-badge added">● Added</span>';
      else if (d.type === 'REMOVED') badgeHtml = '<span class="diff-badge removed">● Removed</span>';
      else if (d.type === 'CHANGED') badgeHtml = '<span class="diff-badge changed">● Qty Changed</span>';
      else badgeHtml = '<span class="diff-badge same">● Unchanged</span>';

      // Delta Qty formatting
      let deltaQtyHtml = '';
      if (d.type === 'ADDED') {
        deltaQtyHtml = `<span class="val-qty-added">+${formatNum(d.afterQty, 4)}</span>`;
      } else if (d.type === 'REMOVED') {
        deltaQtyHtml = `<span class="val-qty-removed">-${formatNum(d.beforeQty, 4)}</span>`;
      } else if (d.type === 'CHANGED') {
        const sign = d.deltaQty > 0 ? '+' : '';
        const cls = d.deltaQty > 0 ? 'val-qty-increase' : 'val-qty-decrease';
        deltaQtyHtml = `<span class="${cls}">${sign}${formatNum(d.deltaQty, 4)}</span>`;
      } else {
        deltaQtyHtml = '<span class="val-cost-zero">0</span>';
      }

      // Cost Impact formatting
      let costImpactHtml = '';
      if (d.costImpact > 0.005) {
        costImpactHtml = `<span class="val-cost-increase">+৳${formatNum(d.costImpact, 2)}</span>`;
      } else if (d.costImpact < -0.005) {
        costImpactHtml = `<span class="val-cost-savings">-৳${formatNum(Math.abs(d.costImpact), 2)}</span>`;
      } else {
        costImpactHtml = '<span class="val-cost-zero">৳0.00</span>';
      }

      const safeCode = escapeHtml(d.rmCode || '');
      tr.innerHTML = `
        <td class="center-cell">${badgeHtml}</td>
        <td>${getGroupBadge(d.rmGroup)}</td>
        <td class="center-cell"><strong class="rm-code-cell">${highlightMatchText(d.rmCode, searchQuery)}</strong></td>
        <td style="font-weight: 500; max-width: 380px;" title="${escapeHtml(d.rmName || '')}">${highlightMatchText(d.rmName, searchQuery)}</td>
        <td class="center-cell"><span class="category-pill">${highlightMatchText(d.majorCategory || '-', searchQuery)}</span></td>
        <td class="center-cell">${escapeHtml(d.uom || '')}</td>
        <td class="num-cell dev-before-qty" style="text-align: right;">${d.beforeQty !== null ? formatNum(d.beforeQty, 4) : '-'}</td>
        <td class="num-cell dev-after-qty" style="text-align: right;">${d.afterQty !== null ? formatNum(d.afterQty, 4) : '-'}</td>
        <td class="num-cell" style="text-align: right;">${deltaQtyHtml}</td>
        <td class="num-cell dev-price" style="text-align: right;">৳${formatNum(d.price, 2)}</td>
        <td class="num-cell" style="text-align: right;">${costImpactHtml}</td>
        <td class="center-cell" style="white-space: nowrap;">
          <button type="button" class="erp-tbl-action-btn" data-copy-rm="${safeCode}" title="Copy RM Code ${safeCode}">📋</button>
          <button type="button" class="erp-tbl-action-btn" data-wu-rm="${safeCode}" title="Find ${safeCode} in RM Where-Used" style="margin-left: 3px;">🔬</button>
        </td>
      `;
      return tr;
    }

    const bindRowActions = () => {
      deviationTableBody.querySelectorAll('[data-copy-rm]').forEach(btn => {
        btn.onclick = () => {
          const code = btn.getAttribute('data-copy-rm');
          if (!code) return;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code).catch(() => {});
          }
          if (typeof showToast === 'function') showToast(`Copied RM Code: ${code}`);
          else {
            const old = btn.textContent;
            btn.textContent = '✓';
            setTimeout(() => { btn.textContent = old; }, 900);
          }
        };
      });
      deviationTableBody.querySelectorAll('[data-wu-rm]').forEach(btn => {
        btn.onclick = () => {
          const code = btn.getAttribute('data-wu-rm');
          if (!code) return;
          if (typeof window.switchView === 'function') window.switchView('whereused');
          const wuInput = document.getElementById('wuSearchInput') || document.getElementById('searchWhereUsedRm');
          if (wuInput) {
            wuInput.value = code;
            wuInput.dispatchEvent(new Event('input', { bubbles: true }));
            const wuBtn = document.getElementById('btnSearchWhereUsed');
            if (wuBtn) wuBtn.click();
          }
        };
      });
    };

    if (isGroupedView) {
      if (pgInfo) pgInfo.textContent = `Grouped view (${list.length} items)`;
      if (pgPrev) pgPrev.disabled = true;
      if (pgNext) pgNext.disabled = true;

      const groupsMap = new Map();
      list.forEach(d => {
        const g = d.rmGroup || 'Other';
        if (!groupsMap.has(g)) groupsMap.set(g, []);
        groupsMap.get(g).push(d);
      });

      const sortedGroupKeys = Array.from(groupsMap.keys()).sort((a, b) => {
        const orderA = (RM_GROUP_CONFIG[a] && RM_GROUP_CONFIG[a].order) || 99;
        const orderB = (RM_GROUP_CONFIG[b] && RM_GROUP_CONFIG[b].order) || 99;
        return orderA - orderB;
      });

      sortedGroupKeys.forEach(grpKey => {
        const items = groupsMap.get(grpKey);
        const conf = RM_GROUP_CONFIG[grpKey] || RM_GROUP_CONFIG['Other'];
        const groupCostImpact = items.reduce((sum, it) => sum + (it.costImpact || 0), 0);
        const impactSign = groupCostImpact > 0.005 ? '+' : '';
        const impactColor = groupCostImpact > 0.005 ? '#b91c1c' : (groupCostImpact < -0.005 ? '#047857' : '#64748b');

        const headerTr = document.createElement('tr');
        headerTr.className = 'group-header-row';
        headerTr.innerHTML = `
          <td colspan="12" style="background: ${conf.bg}; border-left: 6px solid ${conf.color}; padding: 10px 14px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
              <span style="font-size: 13px; font-weight: 800; color: ${conf.color}; display: inline-flex; align-items: center; gap: 6px;">
                ${conf.icon} ${conf.label} Subsystem
                <span style="font-size: 11px; font-weight: 700; background: #ffffff; color: ${conf.color}; padding: 2px 9px; border-radius: 12px; border: 1px solid ${conf.border}; margin-left: 6px;">
                  ${items.length} ${items.length === 1 ? 'component' : 'components'}
                </span>
              </span>
              <span style="font-size: 12px; font-weight: 700; color: ${impactColor};">
                Subsystem Cost Impact: ${impactSign}৳${formatNum(groupCostImpact, 2)}
              </span>
            </div>
          </td>
        `;
        deviationTableBody.appendChild(headerTr);
        items.forEach(d => deviationTableBody.appendChild(createRow(d)));
      });
    } else {
      const perPage = _devRowsPerPage > 0 ? _devRowsPerPage : list.length;
      const totalPages = Math.max(1, Math.ceil(list.length / perPage));
      if (_devCurrentPage > totalPages) _devCurrentPage = totalPages;
      if (_devCurrentPage < 1) _devCurrentPage = 1;

      const startIdx = (_devCurrentPage - 1) * perPage;
      const pageItems = list.slice(startIdx, startIdx + perPage);

      if (pgInfo) pgInfo.textContent = `Page ${_devCurrentPage} of ${totalPages}`;
      if (pgPrev) pgPrev.disabled = (_devCurrentPage <= 1);
      if (pgNext) pgNext.disabled = (_devCurrentPage >= totalPages);

      pageItems.forEach(d => deviationTableBody.appendChild(createRow(d)));
    }
    bindRowActions();
  }

  // -------------------------------------------------------------
  // Single Explorer Logic (Optional Secondary View)
  // -------------------------------------------------------------
  function updateVersionDropdown() {
    if (!searchVersion) return;
    const codeQuery = (searchItemCode.value || '').trim().toLowerCase();
    const currentSelectedVer = searchVersion.value;

    searchVersion.innerHTML = '';

    if (!codeQuery) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '-- All Versions --';
      searchVersion.appendChild(opt);
      return;
    }

    const matchingItems = allItems.filter(item => {
      const c = (item.ItemCode || '').toLowerCase();
      return c === codeQuery || c.startsWith(codeQuery);
    });

    const versions = [];
    matchingItems.forEach(item => {
      const ver = (item.Version || 'Standard').trim();
      if (!versions.some(v => v.name.toLowerCase() === ver.toLowerCase())) {
        versions.push({
          name: ver,
          item: item,
          cached: isItemCached(item)
        });
      }
    });

    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = versions.length > 0 ? `-- Select Version (${versions.length} available) --` : '-- No Versions Found --';
    searchVersion.appendChild(defaultOpt);

    versions.forEach(v => {
      const opt = document.createElement('option');
      opt.value = v.name;
      opt.textContent = `${v.name} ${v.cached ? '⚡' : '🌐'} (৳${formatNum(v.item.RMCost)})`;
      searchVersion.appendChild(opt);
    });

    // Retain previous selection if valid
    if (currentSelectedVer && versions.some(v => v.name.toLowerCase() === currentSelectedVer.toLowerCase())) {
      searchVersion.value = currentSelectedVer;
    }
  }

  function applyFilters(triggeredByVersionChange = false) {
    if (!searchItemCode || !searchVersion) return;
    const codeQuery = (searchItemCode.value || '').trim().toLowerCase();
    const verQuery = (searchVersion.value || '').trim().toLowerCase();
    const org = filterOrg ? filterOrg.value : 'ALL';
    const cacheOnly = filterCache ? filterCache.value === 'CACHED' : false;

    filteredItems = allItems.filter(item => {
      if (org !== 'ALL' && item.Org !== org) return false;
      if (cacheOnly && !isItemCached(item)) return false;

      if (codeQuery) {
        const itemCodeStr = (item.ItemCode || '').toLowerCase();
        const itemNameStr = (item.ItemName || '').toLowerCase();
        if (!itemCodeStr.includes(codeQuery) && !itemNameStr.includes(codeQuery)) return false;
      }

      if (verQuery) {
        const itemVerStr = (item.Version || 'Standard').toLowerCase();
        if (itemVerStr !== verQuery && !itemVerStr.includes(verQuery)) return false;
      }

      return true;
    });

    currentPage = 1;
    if (resultsCountText) {
      resultsCountText.textContent = `Showing ${filteredItems.length.toLocaleString()} of ${allItems.length.toLocaleString()} models`;
    }
    if (btnClearItemCode) btnClearItemCode.style.display = codeQuery ? 'block' : 'none';

    renderCatalogList();

    // Auto-open BOM if single match or user selected a version
    if (filteredItems.length === 1 && (codeQuery.length >= 4 || verQuery || triggeredByVersionChange)) {
      selectItem(filteredItems[0]);
    }
  }

  function renderCatalogList() {
    if (!catalogListContainer) return;
    catalogListContainer.innerHTML = '';

    const totalPages = Math.ceil(filteredItems.length / pageSize) || 1;
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    if (pageIndicator) pageIndicator.textContent = `Page ${currentPage} of ${totalPages}`;
    if (pageSummary) pageSummary.textContent = `${currentPage} / ${totalPages}`;
    if (btnPrevPage) btnPrevPage.disabled = currentPage <= 1;
    if (btnNextPage) btnNextPage.disabled = currentPage >= totalPages;

    const startIdx = (currentPage - 1) * pageSize;
    const pageItems = filteredItems.slice(startIdx, startIdx + pageSize);

    if (pageItems.length === 0) {
      catalogListContainer.innerHTML = `<div style="padding: 24px; text-align: center; color: #94a3b8; font-size: 13px;">No matching models found.</div>`;
      return;
    }

    pageItems.forEach(item => {
      const card = document.createElement('div');
      card.className = 'catalog-item-card';
      if (selectedItem && selectedItem.ItemCode === item.ItemCode && selectedItem.Version === item.Version) {
        card.classList.add('active');
      }

      const cached = isItemCached(item);

      card.innerHTML = `
        <div class="card-top">
          <span class="item-code-badge">#${item.ItemCode}</span>
          <span class="org-pill ${(item.Org || '').toLowerCase()}">${item.Org || '-'}</span>
        </div>
        <div class="card-name" title="${escapeHtml(item.ItemName)}">${escapeHtml(item.ItemName)}</div>
        <div class="card-bottom">
          <span class="version-tag">${escapeHtml(item.Version || 'Standard')}</span>
          <div>
            ${cached ? '<span class="cached-indicator">⚡ Ready</span>' : ''}
            <span class="rm-cost-text" style="margin-left: 6px;">৳${formatNum(item.RMCost)}</span>
          </div>
        </div>
      `;

      card.addEventListener('click', () => selectItem(item));
      catalogListContainer.appendChild(card);
    });
  }

  async function selectItem(item) {
    selectedItem = item;
    document.querySelectorAll('.catalog-item-card').forEach(c => c.classList.remove('active'));
    renderCatalogList();

    if (emptyState) emptyState.style.display = 'none';
    if (selectedModelView) selectedModelView.style.display = 'block';

    if (mItemName) mItemName.textContent = item.ItemName || 'Unnamed Model';
    if (mItemCode) mItemCode.textContent = item.ItemCode || '-';
    if (mVersion) mVersion.textContent = item.Version || 'Standard';
    if (mOrg) mOrg.textContent = item.Org || '-';
    if (mUOM) mUOM.textContent = item.UOM || 'PCS';
    if (mRMCost) mRMCost.textContent = formatNum(item.RMCost);

    if (searchVersion && item.Version) {
      const hasOpt = Array.from(searchVersion.options).some(o => o.value.toLowerCase() === (item.Version || '').toLowerCase());
      if (hasOpt) searchVersion.value = item.Version;
    }

    const cleanUrl = (item.RmUrl || '').replace(/[\r\n\t]+/g, '').trim();
    if (btnLiveEbs) btnLiveEbs.href = `https://webs.waltonbd.com/1225/${cleanUrl}`;

    if (inputVerifyRmCode) inputVerifyRmCode.value = '';
    if (inputPhysicalQty) inputPhysicalQty.value = '';
    if (verifyResultCard) verifyResultCard.style.display = 'none';
    if (bomTableSearch) bomTableSearch.value = '';

    if (mTotalRM) mTotalRM.textContent = '⏳ Loading...';
    if (bomTableBody) {
      bomTableBody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:30px; color:#64748b;">⏳ Loading BOM components...</td></tr>`;
    }

    const cached = await getOrFetchBom(item.ItemCode, item.Version);
    if (cached && cached.Components && cached.Components.length > 0) {
      currentBomData = cached;
      if (notLoadedNotice) notLoadedNotice.style.display = 'none';
      if (mTotalRM) mTotalRM.textContent = `${cached.Components.length} Raw Materials`;
      activeTableComponents = [...cached.Components];
      renderBomTable();

      // If user had already generated a report for this model or typed text, auto-sync
      if (currentFloorObsData && currentFloorObsData.itemCode === item.ItemCode) {
        generateFloorDeviationReport();
      }
    } else {
      currentBomData = null;
      if (notLoadedNotice) notLoadedNotice.style.display = 'block';
      if (cmdCode) cmdCode.textContent = item.ItemCode;
      if (cmdVer) cmdVer.textContent = item.Version || '';
      if (mTotalRM) mTotalRM.textContent = 'Not Cached';
      activeTableComponents = [];
      if (bomTableBody) {
        bomTableBody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:30px; color:#64748b;">Detailed BOM components available on Walton EBS.</td></tr>`;
      }
      if (componentCountBadge) componentCountBadge.textContent = '0 components';
      if (floorDeviationReportSection) floorDeviationReportSection.style.display = 'none';
    }
  }

  function renderBomTable(filterQuery = '') {
    if (!bomTableBody) return;
    bomTableBody.innerHTML = '';
    const q = (filterQuery || '').trim().toLowerCase();

    let list = activeTableComponents;
    if (q) {
      list = list.filter(c => {
        const grp = classifyRmComponent(c.RmName, c.RmCode, c.MajorCategory);
        return (c.RmCode && c.RmCode.toLowerCase().includes(q)) ||
          (c.RmName && c.RmName.toLowerCase().includes(q)) ||
          (c.MajorCategory && c.MajorCategory.toLowerCase().includes(q)) ||
          (c.MinorCategory && c.MinorCategory.toLowerCase().includes(q)) ||
          (grp && grp.toLowerCase().includes(q));
      });
    }

    if (componentCountBadge) {
      componentCountBadge.textContent = `${list.length} of ${activeTableComponents.length} components`;
    }

    list.forEach(c => {
      const grp = classifyRmComponent(c.RmName, c.RmCode, c.MajorCategory);
      const audit = floorAuditedMap.get(String(c.RmCode).trim());

      let auditBadgeHtml = '';
      let rowClass = '';
      if (audit) {
        if (audit.status === 'EXCESS') {
          rowClass = 'floor-row-excess';
          auditBadgeHtml = `<span class="bom-audited-badge" style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5;" title="Floor Obs: ${audit.physicalQty} | Excess: +${audit.deltaQty.toFixed(4)}">🔴 Floor: ${formatNum(audit.physicalQty, 4)} (+${formatNum(audit.deltaQty, 4)})</span>`;
        } else if (audit.status === 'SAVINGS') {
          rowClass = 'floor-row-savings';
          auditBadgeHtml = `<span class="bom-audited-badge" style="background:#dcfce7; color:#15803d; border:1px solid #86efac;" title="Floor Obs: ${audit.physicalQty} | Savings: ${audit.deltaQty.toFixed(4)}">🟢 Floor: ${formatNum(audit.physicalQty, 4)} (${formatNum(audit.deltaQty, 4)})</span>`;
        } else if (audit.status === 'MATCH') {
          rowClass = 'floor-row-match';
          auditBadgeHtml = `<span class="bom-audited-badge" style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1;" title="Floor Obs: Exact match">⚪ Floor: ${formatNum(audit.physicalQty, 4)} (=)</span>`;
        }
      }

      const tr = document.createElement('tr');
      if (rowClass) tr.className = rowClass;
      tr.setAttribute('data-rmcode', c.RmCode);
      tr.innerHTML = `
        <td class="center-cell" style="font-weight: 600; color: #64748b;">${c.SL}</td>
        <td class="center-cell">${getGroupBadge(grp)}</td>
        <td class="center-cell"><span class="category-pill">${escapeHtml(c.MajorCategory || grp || 'RAW MATERIAL')}</span></td>
        <td><span style="font-size: 10.5px; padding: 2px 6px; border-radius: 4px; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(c.MinorCategory || c.Store || '')}">${escapeHtml(c.MinorCategory || c.Store || '-')}</span></td>
        <td class="center-cell"><strong class="rm-code-cell" style="cursor: pointer;" onclick="document.getElementById('inputVerifyRmCode').value='${c.RmCode}'; document.getElementById('btnRunVerification').click();" title="Click to verify ${c.RmCode}">${c.RmCode}</strong></td>
        <td class="desc-cell" style="font-weight: 600;">${escapeHtml(c.RmName)} ${auditBadgeHtml}</td>
        <td class="center-cell" style="font-size: 11px; font-weight: 600; color: #64748b;">${c.UOM}</td>
        <td class="num-cell" style="font-weight: 700;">${formatNum(c.Qty, 4)}</td>
        <td class="num-cell dev-price">৳${formatNum(c.Price, 2)}</td>
        <td class="num-cell" style="font-weight: 700; color: #0284c7;">৳${formatNum(c.Value, 2)}</td>
      `;
      bomTableBody.appendChild(tr);
    });
  }

  function runCrossVerification() {
    const rawRmCode = (inputVerifyRmCode.value || '').trim();
    if (!rawRmCode) {
      alert('Please enter an RM Code to verify.');
      return;
    }

    document.querySelectorAll('#bomTableBody tr').forEach(r => r.classList.remove('highlight-found'));

    if (!currentBomData || !currentBomData.Components) {
      verifyResultCard.className = 'verify-result-card warning';
      verifyResultCard.style.display = 'block';
      verifyResultCard.innerHTML = `⚠️ Detailed BOM not cached offline.`;
      return;
    }

    const matched = currentBomData.Components.find(c => String(c.RmCode).trim() === rawRmCode);
    const physicalQtyVal = parseFloat(inputPhysicalQty.value);
    const hasPhysicalQty = !isNaN(physicalQtyVal);

    if (matched) {
      const row = document.querySelector(`#bomTableBody tr[data-rmcode="${matched.RmCode}"]`);
      if (row) {
        row.classList.add('highlight-found');
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }

      let varianceHtml = '';
      if (hasPhysicalQty) {
        const diff = physicalQtyVal - parseFloat(matched.Qty);
        varianceHtml = `<div style="margin-top:6px;">Physical: <strong>${physicalQtyVal}</strong> | BOM: <strong>${matched.Qty}</strong> (${matched.UOM}) &rarr; <strong>Diff: ${diff.toFixed(4)}</strong></div>`;
      }

      verifyResultCard.className = 'verify-result-card success';
      verifyResultCard.style.display = 'block';
      verifyResultCard.innerHTML = `
        <strong>✅ MATCH FOUND: [RM: ${matched.RmCode}]</strong><br>
        ${escapeHtml(matched.RmName)} | Standard Qty: ${formatNum(matched.Qty, 4)} ${matched.UOM}
        ${varianceHtml}
      `;
    } else {
      const wuData = getWhereUsedData();
      const meta = (wuData && wuData.meta && wuData.meta[rawRmCode]) ? wuData.meta[rawRmCode] : null;
      if (meta) {
        verifyResultCard.className = 'verify-result-card warning';
        verifyResultCard.style.display = 'block';
        verifyResultCard.innerHTML = `
          <strong>⚠️ NOT IN THIS MODEL'S BOM!</strong><br>
          RM Code <strong>#${escapeHtml(rawRmCode)}</strong> (<em>${escapeHtml(meta[0])}</em>) is a verified Active RM in Walton's BOM files, but is <strong>NOT listed</strong> in this specific model's active BOM.
        `;
      } else {
        verifyResultCard.className = 'verify-result-card danger';
        verifyResultCard.style.display = 'block';
        verifyResultCard.innerHTML = `<strong>❌ Data khuje pawa jayni!</strong> RM Code #${escapeHtml(rawRmCode)} does not exist in any All Active BOM files.`;
      }
    }
  }

  // -------------------------------------------------------------
  // Floor Physical Observation Message Parsing & Report Engine
  // -------------------------------------------------------------
  function matchBomComponentByDesc(desc, bomByName) {
    if (!desc || !bomByName || bomByName.length === 0) return null;
    const d = desc.trim().toLowerCase();
    if (!d) return null;

    // 1. Direct substring match
    const direct = bomByName.find(b => b.name.includes(d) || d.includes(b.name));
    if (direct) return direct;

    // 2. Punctuation-normalized substring & token match
    const normalize = s => s.toLowerCase().replace(/[-–—_,.:()\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
    const dNorm = normalize(d);
    if (!dNorm) return null;

    const normSub = bomByName.find(b => {
      const bn = normalize(b.name);
      return bn.includes(dNorm) || dNorm.includes(bn);
    });
    if (normSub) return normSub;

    const stopTokens = new Set(['is', 'are', 'was', 'were', 'the', 'a', 'an', 'in', 'of', 'for', 'to', 'and', 'or', 'with', 'on', 'at', 'by', 'x', 'pcs', 'pc', 'kg', 'gm', 'mtr', 'm', 'set', 'nos', 'ft', 'inch']);
    const tokens = dNorm.split(/\s+/).filter(t => (t.length >= 2 || /\d/.test(t)) && !stopTokens.has(t));
    if (tokens.length === 0) return null;

    let best = null;
    let bestScore = 0;
    for (let i = 0; i < bomByName.length; i++) {
      const b = bomByName[i];
      const bn = normalize(b.name);
      let hits = 0;
      for (let j = 0; j < tokens.length; j++) {
        if (bn.includes(tokens[j])) hits++;
      }
      const ratio = hits / tokens.length;
      const minRequired = tokens.length === 1 ? 1 : Math.ceil(tokens.length * 0.75);
      if (hits >= minRequired && ratio > bestScore) {
        bestScore = ratio;
        best = b;
      }
    }
    return best;
  }

  // -------------------------------------------------------------
  // Floor Physical Observation Message Parsing & Report Engine
  // -------------------------------------------------------------
  function parseFloorObservationMessage(rawText, bomComponents = []) {
    if (!rawText) return { headerInfo: {}, obsMap: new Map() };

    // Combine multi-line wrapped text (e.g. from WhatsApp where an item or sentence is broken across lines)
    const rawLines = rawText.split(/\r?\n/);
    const combinedLines = [];
    rawLines.forEach(l => {
      const trimmed = l.trim();
      if (!trimmed) return;
      const prevLine = combinedLines.length > 0 ? combinedLines[combinedLines.length - 1] : '';
      const prevIsHeader = /^(?:fg\s*(?:item\s*)?code|model|outdoor\s*version|bom\s*version|version|physical\s*qty\s*message)/i.test(prevLine) && !/(?:physically|mentioned\s*in\s*bom)/i.test(prevLine);
      const prevHasCompleteObs = /(?:physically\s*(?:not\s*)?(?:use[ds]?|in\s*use)|mentioned\s*in\s*bom.*physically)/i.test(prevLine);
      const currIsCompleteObs = /(?:mentioned\s*in\s*bom|physically\s*(?:not\s*)?use)/i.test(trimmed);
      const isNewEntry = /^(?:\(?\d+[\)\.\:]|\[\d+\]|item\s*code|rm\s*code|fg\s*code|model\s*:|version\s*:|outdoor\s*version|physical\s*qty)/i.test(trimmed) ||
        prevIsHeader ||
        (prevHasCompleteObs && currIsCompleteObs);
      if (isNewEntry || combinedLines.length === 0) {
        combinedLines.push(trimmed);
      } else {
        combinedLines[combinedLines.length - 1] += ' ' + trimmed;
      }
    });

    const obsMap = new Map();
    const headerInfo = { fgCode: null, version: null, model: null };

    // Build lookup maps from current BOM if available
    const bomByCode = new Map();
    const bomByName = [];
    if (bomComponents && bomComponents.length > 0) {
      bomComponents.forEach(c => {
        const codeKey = String(c.RmCode).trim();
        bomByCode.set(codeKey, c);
        if (c.RmName) {
          bomByName.push({
            code: codeKey,
            name: c.RmName.toLowerCase(),
            component: c
          });
        }
      });
    }

    combinedLines.forEach(line => {
      let rawLine = line.trim();
      if (!rawLine) return;

      // Detect Header Info (e.g. FG Code : 486948, Outdoor version : 2326, Model : ...)
      const fgMatch = rawLine.match(/\bfg\s*(?:code|item\s*code)?\s*[:=]\s*([0-9]{5,10})/i);
      if (fgMatch) headerInfo.fgCode = fgMatch[1].trim();

      const verMatch = rawLine.match(/(?:outdoor\s*version|bom\s*version|version)\s*[:=]\s*([A-Za-z0-9_-]+)/i);
      if (verMatch) headerInfo.version = verMatch[1].trim();

      const modelMatch = rawLine.match(/model\s*[:=]\s*([A-Za-z0-9_-]+)/i);
      if (modelMatch) headerInfo.model = modelMatch[1].trim();

      // Skip lines that are purely header titles
      if (/^(physical\s*qty|model\s*:|outdoor\s*version|fg\s*code)/i.test(rawLine) && !rawLine.includes('item code') && !rawLine.includes('physically')) {
        return;
      }

      let code = null;
      let qty = null;
      let msgBomQty = null;
      let msgUom = '';
      let note = '';
      let desc = '';

      // Extract BOM qty & UOM stated in the message (e.g. "is mentioned in bom 0.00625 pcs" / "mentioned in Bom 1 set")
      if (/\bnot\s*(?:mentioned|listed|given|shown)?\s*in\s*bom\b/i.test(rawLine)) {
        msgBomQty = 0;
      } else {
        const bomQtyMatch = rawLine.match(/\b(?:mentioned|listed|given|shown)?\s*(?:in\s*bom|bom\s*(?:qty|quantity))\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)\s*(pcs?|pc|kg|gm|g|ltr|mtr|m|set|nos|rol|sheet|ft|inch)?\b/i);
        if (bomQtyMatch) {
          msgBomQty = parseFloat(bomQtyMatch[1]);
          if (bomQtyMatch[2]) msgUom = bomQtyMatch[2].toUpperCase().replace(/^PC$/, 'PCS');
        }
      }

      // Check for tolerance note, e.g. "(6% tolerance added )"
      const tolMatch = rawLine.match(/\(([^)]*tolerance[^)]*)\)/i);
      if (tolMatch) {
        note = tolMatch[1].trim();
      }

      // 1. Detect Item Code if present
      const codeMatch = rawLine.match(/(?:item\s*code|rm\s*code|code)\s*[:=-]?\s*([0-9]{4,10})/i);
      if (codeMatch) {
        code = codeMatch[1].trim();
      } else {
        const standaloneCode = rawLine.match(/(?:^|[\(\[\s])([0-9]{5,8})(?:[\)\]\s:]|$)/);
        if (standaloneCode) {
          code = standaloneCode[1].trim();
        }
      }

      // 2. Determine Physical Quantity
      // Check "physically not use" / "not used" / "physically not" -> Qty = 0
      if (/physically\s*not(?:\s*(?:use[ds]?|in\s*use|found|present|available|needed|installed))?|not\s*(?:physically\s*)?use[ds]?|not\s*use[ds]\s*physically|zero\s*use|0\s*(?:pcs|pc|qty)/i.test(rawLine)) {
        qty = 0;
        if (!note) note = 'Mentioned in BOM but physically not used';
      }
      // Check "physically use 10 pcs" / "physically used 3.875" / "actual use 10"
      else if (/(?:physically|actual|floor)\s*(?:use|used|usage)?\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i.test(rawLine)) {
        const qm = rawLine.match(/(?:physically|actual|floor)\s*(?:use|used|usage)?\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i);
        qty = parseFloat(qm[1]);
      }
      // Check "physical qty: 10"
      else if (/physical\s*(?:qty|quantity|count)\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i.test(rawLine)) {
        const qm = rawLine.match(/physical\s*(?:qty|quantity|count)\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i);
        qty = parseFloat(qm[1]);
      }
      // Check simple format: "113039 0.08" or "113039: 0.08"
      else if (code) {
        const afterCode = rawLine.substring(rawLine.indexOf(code) + code.length).trim();
        const simpleQtyMatch = afterCode.match(/^[:=\s,\t-]+([0-9]+(?:\.[0-9]+)?)(?:\s*(?:pcs|pc|kg|gm|mtr|m|set|nos))?\s*$/i);
        if (simpleQtyMatch) {
          qty = parseFloat(simpleQtyMatch[1]);
        }
      }

      // Default fallback if "not" is present in line
      if (code && qty === null) {
        if (/not/i.test(rawLine)) {
          qty = 0;
          if (!note) note = 'Physically not used on floor';
        } else if (/(?:use|used|qty)/i.test(rawLine)) {
          const anyNum = rawLine.match(/\b([0-9]+(?:\.[0-9]+)?)\s*(?:pcs|pc|kg|gm|mtr|m|set|nos)?\b/);
          if (anyNum && anyNum[1] !== code) {
            qty = parseFloat(anyNum[1]);
          }
        }
      }

      // 3. Handle lines without item code (e.g. "(9) 12K Earthing Cable is physically use..." or "insulation pipe 5/8 id 3/8 is mentioned in Bom ... physically use ...")
      if (!code) {
        if (/physically\s*(?:not\s*)?(?:use[ds]?|in\s*use)/i.test(rawLine)) {
          let cleanedDesc = rawLine
            .replace(/^[\(\[]?\d+[\)\]\.\s]*/, '')
            .replace(/\b(?:is|are|was|were)?\s*(?:mentioned|listed|given|shown)?\s*in\s*bom\b.*$/i, '')
            .replace(/\b(?:is|are)?\s*physically\s*(?:not\s*)?(?:use[ds]?|in\s*use)\b.*$/i, '')
            .replace(/[-–—:\s]+$/, '')
            .trim();

          if (cleanedDesc) {
            desc = cleanedDesc;
            const matchedByName = matchBomComponentByDesc(desc, bomByName);
            if (matchedByName) {
              code = matchedByName.code;
              note = `Matched by description: ${desc}`;
            } else {
              code = 'UNLISTED-' + (obsMap.size + 1);
              note = 'Physically used on floor but not mentioned in BOM';
            }
            if (qty === null) qty = 1;
          }
        }
      }

      // 4. Intelligent fuzzy typo correction (e.g. user typed 179714 Cable Tie -> BOM RM is 170714)
      if (code && !bomByCode.has(code) && !code.startsWith('UNLISTED') && bomByName.length > 0) {
        const descMatch = rawLine.match(new RegExp(code + "\\s+([A-Za-z0-9\\s\\-\\.,×x/]+?)\\s+(?:is\\s*mentioned|mentioned|physically)", "i"));
        if (descMatch) {
          const potentialName = descMatch[1].trim().toLowerCase();
          if (potentialName.length > 3) {
            const matchedByName = matchBomComponentByDesc(potentialName, bomByName);
            if (matchedByName) {
              const origCode = code;
              code = matchedByName.code;
              note = (note ? note + ' | ' : '') + `Typed Code: ${origCode} -> Auto-resolved to BOM RM #${code}`;
            }
          }
        }
      }

      // 5. Save to obsMap
      if (code && qty !== null) {
        if (obsMap.has(code)) {
          obsMap.get(code).qty += qty;
          if (msgBomQty !== null && obsMap.get(code).msgBomQty === null) obsMap.get(code).msgBomQty = msgBomQty;
          if (msgUom && !obsMap.get(code).msgUom) obsMap.get(code).msgUom = msgUom;
          if (note) obsMap.get(code).note = (obsMap.get(code).note ? obsMap.get(code).note + '; ' : '') + note;
        } else {
          obsMap.set(code, { rmCode: code, qty, msgBomQty, msgUom, note, desc: desc || '' });
        }
      }
    });

    return { headerInfo, obsMap };
  }

  function updateFloorMsgBadge() {
    if (!floorMsgParsedBadge || !txtFloorObsMsg) return;
    const raw = txtFloorObsMsg.value.trim();
    if (!raw) {
      floorMsgParsedBadge.textContent = '0 codes entered';
      return;
    }
    const comps = currentBomData && currentBomData.Components ? currentBomData.Components : [];
    const { headerInfo, obsMap } = parseFloorObservationMessage(raw, comps);
    if (headerInfo && headerInfo.fgCode) {
      floorMsgParsedBadge.textContent = `FG: ${headerInfo.fgCode} | ${obsMap.size} items`;
    } else {
      floorMsgParsedBadge.textContent = `${obsMap.size} codes parsed`;
    }
  }

  async function loadSampleFloorObservation() {
    const sampleMsg = `Physical Qty Message Box. example.FG Code : 486948
Model : Walton-WSI-WSI12AJB2-DMEX-2326

Outdoor version : 2326

(1) item code : 487164 Walton User Manual is mentioned in BOM but physically not use.

(2) item code : 179714 Cable Tie 150mm is mentioned in BOM 8 pcs but physically use 10 pcs.

(3) item code : 170715 Rubber Mud is mentioned in BOM 2 pcs but physically use 3.875 pcs.

(4) item code : 216762 Green Ink 2250C is mentioned in BOM but physically not use.

(5) item code : 236949 Door Fixing Tape is mentioned in BOM but physically not use.

(6) item code : 282175 Fan Stand Condenser Support is mentioned in BOM but physically not use.

(7) item code : 355457 M4-07×8 Screw is mentioned in BOM 2 pcs but physically use 3 pcs.

(8) item code : 178623 R-32 Refrigerant is mentioned in BOM 0.583 gm but physically use 0.318 kg. (6% tolerance added )

(9) 12K Earthing Cable is physically use but not mentioned in BOM.`;

    if (txtFloorObsMsg) {
      txtFloorObsMsg.value = sampleMsg;
      updateFloorMsgBadge();
    }

    await generateFloorDeviationReport();
  }

  async function generateFloorDeviationReport() {
    const rawMsg = txtFloorObsMsg ? txtFloorObsMsg.value.trim() : '';
    if (!rawMsg) {
      alert("Please paste or type floor physical observations in the message box.\n\nTip: Click '⚡ Sample Msg' to test with instant sample data.");
      return;
    }

    // Step 1: Pre-parse to see if message contains FG Code & Version
    let comps = currentBomData && currentBomData.Components ? currentBomData.Components : [];
    let parsedResult = parseFloorObservationMessage(rawMsg, comps);

    const { headerInfo } = parsedResult;
    const needsBomLoad = !currentBomData || !currentBomData.Components || currentBomData.Components.length === 0;
    let unmatchedHeaderFg = null;

    if (headerInfo && headerInfo.fgCode) {
      const targetCode = headerInfo.fgCode.trim();
      const currentCode = selectedItem ? String(selectedItem.ItemCode).trim() : '';
      const targetVer = (headerInfo.version || '').trim();
      const currentVer = selectedItem ? String(selectedItem.Version || '').trim() : '';

      if (needsBomLoad || targetCode !== currentCode || (targetVer && !currentVer.toLowerCase().includes(targetVer.toLowerCase()))) {
        const match = allItems.find(it =>
          String(it.ItemCode).trim() === targetCode &&
          (!targetVer || (it.Version || '').toLowerCase().includes(targetVer.toLowerCase()))
        ) || allItems.find(it => String(it.ItemCode).trim() === targetCode);

        if (match) {
          if (searchItemCode) searchItemCode.value = match.ItemCode;
          updateVersionDropdown();
          if (searchVersion && match.Version) searchVersion.value = match.Version;
          applyFilters();
          await selectItem(match);
          comps = currentBomData && currentBomData.Components ? currentBomData.Components : [];
          parsedResult = parseFloorObservationMessage(rawMsg, comps);
        } else {
          // Fallback: check if BOM can be reconstructed directly from RM_WHERE_USED_DATA or cache
          const directBom = await getOrFetchBom(targetCode, targetVer);
          if (directBom && directBom.Components && directBom.Components.length > 0) {
            const syntheticItem = {
              ItemCode: directBom.ItemCode || targetCode,
              ItemName: directBom.ItemName || `FG #${targetCode}`,
              Version: directBom.Version || targetVer || 'Standard',
              Org: directBom.Org || 'RAC',
              UOM: 'PCS',
              RMCost: directBom.RMCost || 0
            };
            selectedItem = syntheticItem;
            currentBomData = directBom;
            activeTableComponents = [...directBom.Components];
            if (emptyState) emptyState.style.display = 'none';
            if (selectedModelView) selectedModelView.style.display = 'block';
            if (mItemName) mItemName.textContent = syntheticItem.ItemName;
            if (mItemCode) mItemCode.textContent = syntheticItem.ItemCode;
            if (mVersion) mVersion.textContent = syntheticItem.Version;
            if (mOrg) mOrg.textContent = syntheticItem.Org;
            if (mUOM) mUOM.textContent = syntheticItem.UOM;
            if (mRMCost) mRMCost.textContent = formatNum(syntheticItem.RMCost);
            if (mTotalRM) mTotalRM.textContent = `${directBom.Components.length} Raw Materials`;
            renderBomTable();
            comps = currentBomData.Components;
            parsedResult = parseFloorObservationMessage(rawMsg, comps);
          } else {
            unmatchedHeaderFg = targetCode;
          }
        }
      }
    } else if (needsBomLoad && selectedItem) {
      await selectItem(selectedItem);
      comps = currentBomData && currentBomData.Components ? currentBomData.Components : [];
      parsedResult = parseFloorObservationMessage(rawMsg, comps);
    }

    if (!currentBomData || !currentBomData.Components || currentBomData.Components.length === 0) {
      if (unmatchedHeaderFg) {
        alert(`FG Item Code "${unmatchedHeaderFg}" was not found in the Active BOM repository.\n\nPlease verify the FG Code or select an active model from the left catalog.`);
      } else if (headerInfo && headerInfo.fgCode) {
        alert(`Could not load BOM components for FG #${headerInfo.fgCode}${headerInfo.version ? ' (' + headerInfo.version + ')' : ''}.\n\nPlease ensure the RM database finished loading and try again.`);
      } else {
        alert("Please select an FG Item Code and Version to open a BOM first.");
      }
      return;
    }

    const { obsMap } = parsedResult;
    if (obsMap.size === 0) {
      alert("Could not detect any RM Codes and Quantities in the message.\n\nPlease format entries as:\nRM_CODE QTY\nor sentences like:\n(1) item code : 487164 ... physically not use.\n(2) item code : 179714 ... physically use 10 pcs.");
      return;
    }

    // Ensure All Active BOM repository RM data is loaded
    let wuData = getWhereUsedData();
    if (!wuData && typeof ensureWhereUsedDataReadyAsync === 'function') {
      try {
        wuData = await ensureWhereUsedDataReadyAsync(15000);
      } catch (e) { }
    }

    floorAuditedMap.clear();
    const bomComponents = currentBomData.Components;
    const bomMap = new Map();
    bomComponents.forEach(c => bomMap.set(String(c.RmCode).trim(), c));

    const rows = [];
    let totalBomCost = 0;
    let totalObsCost = 0;
    let excessCount = 0;
    let savingsCount = 0;
    let matchCount = 0;
    let unlistedCount = 0;

    obsMap.forEach((obs, code) => {
      const matched = bomMap.get(code);
      if (matched) {
        const bomQty = parseFloat(matched.Qty) || 0;
        const physicalQty = obs.qty;
        const deltaQty = physicalQty - bomQty;
        const price = parseFloat(matched.Price) || 0;
        const bomValue = bomQty * price;
        const physicalValue = physicalQty * price;
        const costDeviation = deltaQty * price;

        totalBomCost += bomValue;
        totalObsCost += physicalValue;

        let status = 'MATCH';
        if (deltaQty > 0.000001) {
          status = 'EXCESS';
          excessCount++;
        } else if (deltaQty < -0.000001) {
          status = 'SAVINGS';
          savingsCount++;
        } else {
          matchCount++;
        }

        const rmGroup = classifyRmComponent(matched.RmName, matched.RmCode, matched.MajorCategory);

        const rowItem = {
          status,
          rmGroup,
          rmCode: matched.RmCode,
          rmName: matched.RmName,
          note: obs.note || '',
          majorCategory: matched.MajorCategory,
          minorCategory: matched.MinorCategory,
          uom: matched.UOM,
          bomQty,
          physicalQty,
          deltaQty,
          price,
          costDeviation,
          isRepoActive: true
        };
        rows.push(rowItem);
        floorAuditedMap.set(code, rowItem);
      } else {
        // Not in this specific model's active BOM! Cross-analyze with All Active BOM repository files
        const meta = (wuData && wuData.meta && wuData.meta[code]) ? wuData.meta[code] : null;
        const fbMap = (window.EBS_ITEM_MASTER_FALLBACK && window.EBS_ITEM_MASTER_FALLBACK.items) || null;
        const fbEntry = fbMap ? fbMap[code] : null;
        const msgBomQty = (obs.msgBomQty !== null && obs.msgBomQty !== undefined && !isNaN(obs.msgBomQty)) ? Number(obs.msgBomQty) : 0;
        const msgUomVal = obs.msgUom || '';

        if (meta || fbEntry) {
          // The RM/SFG code IS present in Active BOM or live EBS Item Master, but not in this model
          unlistedCount++;
          const realName = (meta && meta[0]) || (fbEntry && fbEntry[0]) || (obs.desc || `RM #${code}`);
          const realUom = (meta && meta[1]) || (fbEntry && fbEntry[1]) || msgUomVal || 'PCS';
          const realPrice = (meta && parseFloat(meta[2])) || 0;
          const bomQtyVal = msgBomQty > 0 ? msgBomQty : 0;
          const deltaVal = obs.qty - bomQtyVal;
          const bomCostVal = bomQtyVal * realPrice;
          const obsCostVal = obs.qty * realPrice;
          const costDev = obsCostVal - bomCostVal;
          totalBomCost += bomCostVal;
          totalObsCost += obsCostVal;
          const rmGroup = classifyRmComponent(realName, code, '');
          const baseNote = obs.note ? `${obs.note} ` : '';
          const unlistedNote = bomQtyVal > 0
            ? `${baseNote}(BOM Qty ${formatNum(bomQtyVal, 6)} from message — not listed in this model's active BOM)`
            : (obs.note ? `${obs.note} (Active in Walton Active BOM repository, but not listed in this model)` : 'Observed on floor but not listed in active BOM');

          const rowItem = {
            status: 'UNLISTED',
            rmGroup,
            rmCode: code,
            rmName: realName,
            note: unlistedNote,
            majorCategory: 'Active RM (Other Models)',
            minorCategory: 'Not in Model BOM',
            uom: realUom,
            bomQty: bomQtyVal,
            physicalQty: obs.qty,
            deltaQty: deltaVal,
            price: realPrice,
            costDeviation: costDev,
            isRepoActive: true,
            bomQtyFromMessage: bomQtyVal > 0
          };
          rows.push(rowItem);
          floorAuditedMap.set(code, rowItem);
        } else {
          // Completely NOT FOUND in any All Active BOM files!
          unlistedCount++;
          const unknownName = obs.desc || `Unknown RM #${code}`;
          const rmGroup = classifyRmComponent(unknownName, code, '');
          const bomQtyVal = msgBomQty > 0 ? msgBomQty : 0;
          const deltaVal = obs.qty - bomQtyVal;
          const notFoundNote = bomQtyVal > 0
            ? `${obs.note ? obs.note + ' ' : ''}(BOM Qty ${formatNum(bomQtyVal, 6)} from message — ❌ Not found in All Active BOM files)`
            : (obs.note ? `${obs.note} (❌ Data khuje pawa jayni - Not in All Active BOM files)` : '❌ Data khuje pawa jayni (Not found in All Active BOM repository)');

          const rowItem = {
            status: 'NOT_FOUND',
            rmGroup,
            rmCode: code.startsWith('UNLISTED') ? 'Unlisted' : code,
            rmName: unknownName,
            note: notFoundNote,
            majorCategory: 'Floor Extra',
            minorCategory: 'Not Found',
            uom: msgUomVal || 'PCS',
            bomQty: bomQtyVal,
            physicalQty: obs.qty,
            deltaQty: deltaVal,
            price: 0,
            costDeviation: 0,
            isRepoActive: false,
            bomQtyFromMessage: bomQtyVal > 0
          };
          rows.push(rowItem);
          floorAuditedMap.set(code, rowItem);
        }
      }
    });

    const netCostDeviation = totalObsCost - totalBomCost;
    const diffPct = totalBomCost > 0 ? (netCostDeviation / totalBomCost) * 100 : 0;
    const diffCount = excessCount + savingsCount + unlistedCount;

    currentFloorObsData = {
      itemCode: selectedItem ? selectedItem.ItemCode : '',
      version: selectedItem ? selectedItem.Version : '',
      itemName: selectedItem ? selectedItem.ItemName : '',
      rows,
      counts: {
        all: rows.length,
        diff: diffCount,
        excess: excessCount,
        savings: savingsCount,
        match: matchCount,
        unlisted: unlistedCount
      },
      kpis: {
        totalBomCost,
        totalObsCost,
        netCostDeviation,
        diffPct
      }
    };

    // Update KPI UI
    if (kpiFloorBomCost) kpiFloorBomCost.textContent = `৳${formatNum(totalBomCost, 2)}`;
    if (kpiFloorAuditedCount) kpiFloorAuditedCount.textContent = `${rows.length} items audited`;
    if (kpiFloorObsCost) kpiFloorObsCost.textContent = `৳${formatNum(totalObsCost, 2)}`;

    if (kpiFloorCostDiff) {
      const sign = netCostDeviation > 0.005 ? '+' : (netCostDeviation < -0.005 ? '-' : '');
      kpiFloorCostDiff.textContent = `${sign}৳${formatNum(Math.abs(netCostDeviation), 2)}`;
    }
    if (kpiFloorCostDiffPct) {
      const sign = diffPct > 0.005 ? '+' : (diffPct < -0.005 ? '-' : '');
      kpiFloorCostDiffPct.textContent = `${sign}${formatNum(Math.abs(diffPct), 2)}%`;
    }

    if (kpiFloorCostDiffCard) {
      if (netCostDeviation > 0.01) {
        kpiFloorCostDiffCard.style.background = '#fef2f2';
        kpiFloorCostDiffCard.style.borderColor = '#fca5a5';
        if (kpiFloorCostDiff) kpiFloorCostDiff.style.color = '#dc2626';
        if (kpiFloorCostDiffPct) kpiFloorCostDiffPct.style.color = '#b91c1c';
      } else if (netCostDeviation < -0.01) {
        kpiFloorCostDiffCard.style.background = '#ecfdf5';
        kpiFloorCostDiffCard.style.borderColor = '#86efac';
        if (kpiFloorCostDiff) kpiFloorCostDiff.style.color = '#15803d';
        if (kpiFloorCostDiffPct) kpiFloorCostDiffPct.style.color = '#166534';
      } else {
        kpiFloorCostDiffCard.style.background = '#f8fafc';
        kpiFloorCostDiffCard.style.borderColor = '#cbd5e1';
        if (kpiFloorCostDiff) kpiFloorCostDiff.style.color = '#475569';
        if (kpiFloorCostDiffPct) kpiFloorCostDiffPct.style.color = '#64748b';
      }
    }

    if (kpiFloorExcessCount) kpiFloorExcessCount.textContent = excessCount;
    if (kpiFloorSavingsCount) kpiFloorSavingsCount.textContent = savingsCount;
    if (kpiFloorMatchCount) kpiFloorMatchCount.textContent = matchCount;
    if (kpiFloorUnlistedCount) kpiFloorUnlistedCount.textContent = unlistedCount;

    if (countFloorAll) countFloorAll.textContent = rows.length;
    if (countFloorDiff) countFloorDiff.textContent = diffCount;
    if (countFloorExcess) countFloorExcess.textContent = excessCount;
    if (countFloorSavings) countFloorSavings.textContent = savingsCount;
    if (countFloorMatch) countFloorMatch.textContent = matchCount;
    if (countFloorUnlisted) countFloorUnlisted.textContent = unlistedCount;

    if (floorReportSubtitle && selectedItem) {
      floorReportSubtitle.textContent = `Audited ${rows.length} floor observations against #${selectedItem.ItemCode} (${selectedItem.Version || 'Standard'}) - ${selectedItem.ItemName || ''}`;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (selectedModelView) selectedModelView.style.display = 'block';

    if (floorDeviationReportSection) {
      floorDeviationReportSection.style.display = 'block';
      setTimeout(() => {
        floorDeviationReportSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }

    currentFloorFilter = 'ALL';
    const slicerPills = document.querySelectorAll('#floorReportSlicers .slicer-pill');
    slicerPills.forEach(p => {
      p.classList.remove('active');
      if (p.getAttribute('data-floor-filter') === 'ALL') p.classList.add('active');
    });

    renderFloorReportTable();
    renderRelatedVersions();
    renderBomTable();
    try { renderRiEmailPreview(); } catch (e) { }

    // Option B: Auto-sync parsed 1-row observation to Google Sheet if configured & enabled
    if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.isAutoReportSyncEnabled()) {
      pushFloorObservationToGoogleSheet(false);
    }
  }

  async function pushFloorObservationToGoogleSheet(manualTrigger = false) {
    if (!window.WaltonGsheetBridge || !selectedItem || !currentFloorObsData) {
      if (manualTrigger) alert('Please generate a floor deviation report first.');
      return;
    }
    const statusEl = document.getElementById('floorSheetSyncStatus');
    if (statusEl) {
      statusEl.style.display = 'inline-block';
      statusEl.style.color = '#0284c7';
      statusEl.textContent = '⏳ Syncing Sheet...';
    }
    try {
      const res = await window.WaltonGsheetBridge.syncObservationRow(selectedItem, currentFloorObsData);
      if (res && res.ok) {
        if (statusEl) {
          statusEl.style.color = '#15803d';
          statusEl.textContent = `✓ Sheet ${res.mode === 'updated' ? 'Updated' : 'Added'} (Sl #${res.slNo || '-'})`;
        }
      } else if (res && res.notConfigured) {
        if (manualTrigger) {
          window.WaltonGsheetBridge.openModal();
        } else if (statusEl) {
          statusEl.style.display = 'none';
        }
      } else {
        if (statusEl) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = '⚠️ Sheet Sync Error';
        }
        if (manualTrigger) alert('Google Sheet sync failed: ' + ((res && res.error) || 'Unknown error'));
      }
    } catch (err) {
      if (statusEl) statusEl.style.display = 'none';
      if (manualTrigger) alert('Google Sheet sync failed: ' + err.message);
    }
  }

  function renderFloorReportTable() {
    if (!floorReportTableBody || !currentFloorObsData) return;
    floorReportTableBody.innerHTML = '';

    const searchQuery = (floorReportSearch ? floorReportSearch.value : '').trim().toLowerCase();
    let rows = currentFloorObsData.rows;

    if (currentFloorFilter === 'DIFF') {
      rows = rows.filter(r => r.status === 'EXCESS' || r.status === 'SAVINGS' || r.status === 'UNLISTED' || r.status === 'NOT_FOUND');
    } else if (currentFloorFilter === 'EXCESS') {
      rows = rows.filter(r => r.status === 'EXCESS');
    } else if (currentFloorFilter === 'SAVINGS') {
      rows = rows.filter(r => r.status === 'SAVINGS');
    } else if (currentFloorFilter === 'MATCH') {
      rows = rows.filter(r => r.status === 'MATCH');
    } else if (currentFloorFilter === 'UNLISTED') {
      rows = rows.filter(r => r.status === 'UNLISTED' || r.status === 'NOT_FOUND');
    }

    if (searchQuery) {
      rows = rows.filter(r =>
        (r.rmCode && r.rmCode.toLowerCase().includes(searchQuery)) ||
        (r.rmName && r.rmName.toLowerCase().includes(searchQuery)) ||
        (r.rmGroup && r.rmGroup.toLowerCase().includes(searchQuery)) ||
        (r.note && r.note.toLowerCase().includes(searchQuery)) ||
        (r.majorCategory && r.majorCategory.toLowerCase().includes(searchQuery)) ||
        (r.status && r.status.toLowerCase().includes(searchQuery))
      );
    }

    if (rows.length === 0) {
      const queryText = searchQuery ? ` for "${escapeHtml(searchQuery)}"` : '';
      floorReportTableBody.innerHTML = `
        <tr>
          <td colspan="11" style="text-align: center; padding: 28px 16px; background: #fff1f2; border: 1.5px dashed #fca5a5; border-radius: 8px;">
            <div style="font-size: 26px; margin-bottom: 6px;">🔍⚠️</div>
            <div style="font-size: 14px; font-weight: 700; color: #991b1b; margin-bottom: 4px;">
              kono data khuje pawa jayni (No matching items found${queryText})
            </div>
            <div style="font-size: 12px; color: #64748b;">
              Status: Checked against active BOM repository files in 'All Active BOM'. Please verify the Item Code, RM Name, or clear the search filter.
            </div>
          </td>
        </tr>`;
      return;
    }

    let sl = 1;
    rows.forEach(r => {
      const tr = document.createElement('tr');
      let statusBadge = '';
      let costDiffHtml = '';
      let qtyDiffHtml = '';

      if (r.status === 'EXCESS') {
        tr.className = 'floor-row-excess';
        statusBadge = `<span class="diff-badge removed" style="background:#fef2f2; color:#dc2626; border:1px solid #f87171; font-weight:800; font-size:11px; padding:3px 8px; border-radius:999px;">🔴 Excess</span>`;
        qtyDiffHtml = `<strong class="val-cost-increase">+${formatNum(r.deltaQty, 4)}</strong>`;
        costDiffHtml = `<strong class="val-cost-increase">+৳${formatNum(r.costDeviation, 2)}</strong>`;
      } else if (r.status === 'SAVINGS') {
        tr.className = 'floor-row-savings';
        statusBadge = `<span class="diff-badge added" style="background:#ecfdf5; color:#047857; border:1px solid #10b981; font-weight:800; font-size:11px; padding:3px 8px; border-radius:999px;">🟢 Savings</span>`;
        qtyDiffHtml = `<strong class="val-cost-savings">${formatNum(r.deltaQty, 4)}</strong>`;
        costDiffHtml = `<strong class="val-cost-savings">-৳${formatNum(Math.abs(r.costDeviation), 2)}</strong>`;
      } else if (r.status === 'MATCH') {
        tr.className = 'floor-row-match';
        statusBadge = `<span class="diff-badge same" style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; font-weight:800; font-size:11px; padding:3px 8px; border-radius:999px;">⚪ Match</span>`;
        qtyDiffHtml = `<span class="val-cost-zero">0.00</span>`;
        costDiffHtml = `<span class="val-cost-zero">৳0.00</span>`;
      } else if (r.status === 'UNLISTED') {
        tr.className = 'floor-row-unlisted';
        statusBadge = `<span class="diff-badge changed" style="background:#fef3c7; color:#b45309; border:1px solid #f59e0b; font-weight:800; font-size:11px; padding:3px 8px; border-radius:999px;">⚠️ Not in BOM</span>`;
        if (r.deltaQty > 0.000001) {
          qtyDiffHtml = `<strong class="val-qty-increase">+${formatNum(r.deltaQty, 6)}</strong>`;
          costDiffHtml = r.price > 0 ? `<strong class="val-cost-increase">+৳${formatNum(r.costDeviation, 2)}</strong>` : `<span class="val-qty-increase" style="font-size: 11px;">Unlisted RM</span>`;
        } else if (r.deltaQty < -0.000001) {
          qtyDiffHtml = `<strong class="val-cost-savings">${formatNum(r.deltaQty, 6)}</strong>`;
          costDiffHtml = r.price > 0 ? `<strong class="val-cost-savings">-৳${formatNum(Math.abs(r.costDeviation), 2)}</strong>` : `<span class="val-cost-savings" style="font-size: 11px;">From Msg</span>`;
        } else {
          qtyDiffHtml = `<span class="val-cost-zero">0</span>`;
          costDiffHtml = `<span class="val-cost-zero">৳0.00</span>`;
        }
      } else if (r.status === 'NOT_FOUND') {
        tr.className = 'floor-row-unlisted';
        tr.style.backgroundColor = '#fff1f2';
        statusBadge = `<span style="background:#fee2e2; color:#991b1b; border:1.5px solid #ef4444; font-weight:800; font-size:11px; padding:3px 8px; border-radius:999px; display:inline-flex; align-items:center; gap:3px;">❌ Not Found</span>`;
        qtyDiffHtml = r.deltaQty > 0.000001
          ? `<strong style="color:#b91c1c;">+${formatNum(r.deltaQty, 6)}</strong>`
          : (r.deltaQty < -0.000001 ? `<strong style="color:#15803d;">${formatNum(r.deltaQty, 6)}</strong>` : `<span style="color:#64748b;">0</span>`);
        costDiffHtml = `<span style="color:#991b1b; font-size:11px; font-weight:700;">Data Khuje Pawa Jayni</span>`;
      }

      const noteColor = (r.status === 'NOT_FOUND') ? '#b91c1c' : (r.status === 'UNLISTED' ? '#b45309' : '#64748b');
      const noteIcon = (r.status === 'NOT_FOUND') ? '❌' : (r.status === 'UNLISTED' ? '⚠️' : '📝');
      const noteHtml = r.note ? `<div style="font-size: 11px; color: ${noteColor}; margin-top: 3px; font-style: italic;">${noteIcon} ${escapeHtml(r.note)}</div>` : '';

      let rmNameExtra = '';
      if (r.status === 'NOT_FOUND') {
        rmNameExtra = `<span style="font-size: 10px; background: #fee2e2; color: #991b1b; padding: 1px 6px; border-radius: 4px; font-weight: 700; margin-left: 6px;">Active BOM e nei</span>`;
      } else if (r.status === 'UNLISTED') {
        rmNameExtra = `<span style="font-size: 10px; background: #fef3c7; color: #92400e; padding: 1px 6px; border-radius: 4px; font-weight: 700; margin-left: 6px;">Repo Active RM</span>`;
      }

      tr.innerHTML = `
        <td class="center-cell" style="font-weight: 600; color: #64748b;">${sl++}</td>
        <td class="center-cell">${statusBadge}</td>
        <td class="center-cell">${getGroupBadge(r.rmGroup)}</td>
        <td class="center-cell"><strong style="color: #0284c7; font-family: monospace; font-size: 11.5px;">${r.rmCode}</strong></td>
        <td class="desc-cell">
          <div style="font-weight: 600; color: #1e293b;">${escapeHtml(r.rmName)} ${rmNameExtra}</div>
          ${noteHtml}
        </td>
        <td class="center-cell" style="font-weight: 600; color: #475569;">${r.uom}</td>
        <td class="num-cell">${formatNum(r.bomQty, 6)}</td>
        <td class="num-cell" style="font-weight: 700; background: #fffbeb; color: #92400e;">${formatNum(r.physicalQty, 6)}</td>
        <td class="num-cell">${qtyDiffHtml}</td>
        <td class="num-cell" style="color: #64748b;">৳${formatNum(r.price, 2)}</td>
        <td class="num-cell">${costDiffHtml}</td>
        <td class="center-cell">
          <button type="button" class="btn-floor-row-remove" data-row-idx="${currentFloorObsData && Array.isArray(currentFloorObsData.rows) ? currentFloorObsData.rows.indexOf(r) : -1}"
            style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5; border-radius:5px; padding:3px 7px; font-size:10.5px; font-weight:700; cursor:pointer; white-space:nowrap;"
            title="Remove this row from table & email (can restore from Deleted History)">
            🗑 Remove
          </button>
        </td>
      `;
      const btnRem = tr.querySelector('.btn-floor-row-remove');
      if (btnRem) {
        btnRem.onclick = () => {
          const idx = parseInt(btnRem.getAttribute('data-row-idx'), 10);
          if (!isNaN(idx) && idx >= 0) removeFloorObsRow(idx);
        };
      }
      floorReportTableBody.appendChild(tr);
    });
    renderDeletedRowsHistoryUI();
  }

  // -------------------------------------------------------------
  // Individual Row Remove, Edit, Recalculate & Back History / Restore
  // -------------------------------------------------------------
  const LS_DELETED_ROWS_KEY = 'walton_bom_deleted_rows_v1';
  let _deletedFloorObsRowsMap = (() => {
    try { return JSON.parse(localStorage.getItem(LS_DELETED_ROWS_KEY) || '{}') || {}; } catch (e) { return {}; }
  })();
  let _riTableEditMode = false;
  let _floorHistOpen = false;
  let _riHistOpen = false;

  function persistDeletedRowsMap() {
    try { localStorage.setItem(LS_DELETED_ROWS_KEY, JSON.stringify(_deletedFloorObsRowsMap)); } catch (e) {}
  }

  function getActiveObsReportKey() {
    if (selectedItem) return `${String(selectedItem.ItemCode || '').trim()}|${String(selectedItem.Version || '').trim()}`;
    if (currentFloorObsData) return `${String(currentFloorObsData.itemCode || '').trim()}|${String(currentFloorObsData.version || '').trim()}`;
    return 'default';
  }

  function getDeletedRowsForActiveReport() {
    const key = getActiveObsReportKey();
    if (!Array.isArray(_deletedFloorObsRowsMap[key])) _deletedFloorObsRowsMap[key] = [];
    return _deletedFloorObsRowsMap[key];
  }

  function getLatestBomSourceLabel() {
    const wu = window.RM_WHERE_USED_DATA || {};
    const month = wu.activeMonth || 'Latest Active BOM';
    const files = Array.isArray(wu.sourceFiles) && wu.sourceFiles.length ? wu.sourceFiles.join(', ') : 'All Active BOM files';
    return `${month} (${files})`;
  }

  function recalculateFloorObsTotals() {
    if (!currentFloorObsData || !Array.isArray(currentFloorObsData.rows)) return;
    let totalBomCost = 0;
    let totalObsCost = 0;
    let excessCount = 0;
    let savingsCount = 0;
    let matchCount = 0;
    let unlistedCount = 0;

    currentFloorObsData.rows.forEach(r => {
      if (!r) return;
      const bQty = Number(r.bomQty) || 0;
      const pQty = Number(r.physicalQty) || 0;
      const price = Number(r.price) || 0;
      r.bomQty = bQty;
      r.physicalQty = pQty;
      r.price = price;
      r.deltaQty = pQty - bQty;
      r.costDeviation = r.deltaQty * price;

      if (r.status === 'NOT_FOUND' && price <= 0 && bQty <= 0) {
        unlistedCount++;
      } else if (r.status === 'UNLISTED' || (bQty === 0 && r.status !== 'MATCH' && r.status !== 'NOT_FOUND')) {
        unlistedCount++;
        totalBomCost += bQty * price;
        totalObsCost += pQty * price;
      } else {
        totalBomCost += bQty * price;
        totalObsCost += pQty * price;
        if (Math.abs(r.deltaQty) < 0.000001) {
          r.status = 'MATCH';
          matchCount++;
        } else if (r.deltaQty > 0) {
          r.status = 'EXCESS';
          excessCount++;
        } else {
          r.status = 'SAVINGS';
          savingsCount++;
        }
      }
    });

    const netCostDeviation = totalObsCost - totalBomCost;
    const diffPct = totalBomCost > 0 ? (netCostDeviation / totalBomCost) * 100 : 0;
    currentFloorObsData.kpis = { totalBomCost, totalObsCost, netCostDeviation, diffPct };
    currentFloorObsData.counts = {
      all: currentFloorObsData.rows.length,
      diff: excessCount + savingsCount + unlistedCount,
      excess: excessCount,
      savings: savingsCount,
      match: matchCount,
      unlisted: unlistedCount
    };

    // Update KPI cards on screen if present
    const elBom = document.getElementById('floorKpiBomCost');
    const elObs = document.getElementById('floorKpiObsCost');
    const elNet = document.getElementById('floorKpiNetCost');
    if (elBom) elBom.textContent = `৳${formatNum(totalBomCost, 2)}`;
    if (elObs) elObs.textContent = `৳${formatNum(totalObsCost, 2)}`;
    if (elNet) {
      const sign = netCostDeviation > 0.005 ? '+' : (netCostDeviation < -0.005 ? '-' : '');
      elNet.textContent = `${sign}৳${formatNum(Math.abs(netCostDeviation), 2)}`;
    }
  }

  function removeFloorObsRow(rowIndex) {
    if (!currentFloorObsData || !Array.isArray(currentFloorObsData.rows)) return;
    if (rowIndex < 0 || rowIndex >= currentFloorObsData.rows.length) return;
    const target = currentFloorObsData.rows[rowIndex];
    const ok = confirm(
      `Remove this row from the table & email?\n\n` +
      `Item Code: ${target.rmCode}\n` +
      `Description: ${target.rmName}\n\n` +
      `Tip: You can restore it anytime to its exact original position from "Deleted History".`
    );
    if (!ok) return;

    const cloned = JSON.parse(JSON.stringify(target));
    const hist = getDeletedRowsForActiveReport();
    hist.unshift({
      row: cloned,
      originalIndex: rowIndex,
      slBefore: rowIndex + 1,
      deletedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    });
    if (hist.length > 100) hist.length = 100;
    persistDeletedRowsMap();

    currentFloorObsData.rows.splice(rowIndex, 1);
    recalculateFloorObsTotals();
    try { renderFloorReportTable(currentFloorObsData.rows); } catch (e) {}
    try { renderRiEmailPreview(); } catch (e) {}
    renderDeletedRowsHistoryUI();
  }

  function restoreFloorObsRow(histIdx) {
    if (!currentFloorObsData || !Array.isArray(currentFloorObsData.rows)) return;
    const hist = getDeletedRowsForActiveReport();
    if (histIdx < 0 || histIdx >= hist.length) return;
    const entry = hist.splice(histIdx, 1)[0];
    persistDeletedRowsMap();

    const insertAt = Math.max(0, Math.min(Number(entry.originalIndex) || 0, currentFloorObsData.rows.length));
    currentFloorObsData.rows.splice(insertAt, 0, entry.row);
    recalculateFloorObsTotals();
    try { renderFloorReportTable(currentFloorObsData.rows); } catch (e) {}
    try { renderRiEmailPreview(); } catch (e) {}
    renderDeletedRowsHistoryUI();
  }

  function restoreAllFloorObsRows() {
    if (!currentFloorObsData || !Array.isArray(currentFloorObsData.rows)) return;
    const hist = getDeletedRowsForActiveReport();
    if (!hist.length) return;
    // Sort ascending by originalIndex so every row returns to its exact original position
    const sorted = hist.splice(0, hist.length).sort((a, b) => (a.originalIndex || 0) - (b.originalIndex || 0));
    sorted.forEach(entry => {
      const insertAt = Math.max(0, Math.min(Number(entry.originalIndex) || 0, currentFloorObsData.rows.length));
      currentFloorObsData.rows.splice(insertAt, 0, entry.row);
    });
    persistDeletedRowsMap();
    recalculateFloorObsTotals();
    try { renderFloorReportTable(currentFloorObsData.rows); } catch (e) {}
    try { renderRiEmailPreview(); } catch (e) {}
    renderDeletedRowsHistoryUI();
  }

  function clearFloorObsDeletedHistory() {
    const hist = getDeletedRowsForActiveReport();
    if (!hist.length) return;
    if (!confirm(`Permanently clear ${hist.length} deleted row(s) from history?`)) return;
    hist.length = 0;
    persistDeletedRowsMap();
    renderDeletedRowsHistoryUI();
  }

  function buildDeletedHistoryTableHtml(hist, prefix) {
    if (!hist.length) return '<div style="font-size:11.5px; color:#64748b; padding:4px;">No deleted rows in history.</div>';
    const rowsHtml = hist.map((entry, idx) => {
      const r = entry.row || {};
      return `
        <tr style="border-bottom:1px solid #fde68a; background:#ffffff;">
          <td style="padding:4px 7px; text-align:center; font-weight:700; color:#92400e;">#${entry.slBefore || (entry.originalIndex + 1)}</td>
          <td style="padding:4px 7px; font-weight:700; color:#0284c7; font-family:monospace;">${escapeHtml(r.rmCode || '')}</td>
          <td style="padding:4px 7px; color:#0f172a;">${escapeHtml(r.rmName || '')}</td>
          <td style="padding:4px 7px; text-align:center;">${escapeHtml(r.uom || 'PCS')}</td>
          <td style="padding:4px 7px; text-align:right;">${formatNum(r.bomQty, 4)}</td>
          <td style="padding:4px 7px; text-align:right; font-weight:700;">${formatNum(r.physicalQty, 4)}</td>
          <td style="padding:4px 7px; text-align:right;">৳${formatNum(r.price, 2)}</td>
          <td style="padding:4px 7px; text-align:center; color:#64748b; white-space:nowrap;">${escapeHtml(entry.deletedAt || '')}</td>
          <td style="padding:4px 7px; text-align:center;">
            <button type="button" class="${prefix}-restore-btn" data-hist-idx="${idx}" style="background:#15803d; color:#fff; border:none; border-radius:4px; padding:3px 8px; font-size:10.5px; font-weight:700; cursor:pointer; white-space:nowrap;">↩ Restore</button>
          </td>
        </tr>
      `;
    }).join('');
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; flex-wrap:wrap; gap:6px;">
        <strong style="font-size:11.5px; color:#92400e;">↩ Deleted Items History (${hist.length}) — Restores to original position</strong>
        <div style="display:flex; gap:6px;">
          <button type="button" class="${prefix}-restore-all" style="background:#15803d; color:#fff; border:none; border-radius:5px; padding:3px 9px; font-size:10.5px; font-weight:700; cursor:pointer;">↩ Restore All</button>
          <button type="button" class="${prefix}-clear-hist" style="background:#fff; color:#dc2626; border:1px solid #fca5a5; border-radius:5px; padding:3px 9px; font-size:10.5px; font-weight:700; cursor:pointer;">🗑 Clear History</button>
        </div>
      </div>
      <table style="width:100%; border-collapse:collapse; font-size:11px; font-family:Calibri,Arial,sans-serif;">
        <thead>
          <tr style="background:#fef3c7; color:#78350f;">
            <th style="padding:4px 7px;">Prev SL</th>
            <th style="padding:4px 7px;">Item Code</th>
            <th style="padding:4px 7px; text-align:left;">Description</th>
            <th style="padding:4px 7px;">UOM</th>
            <th style="padding:4px 7px; text-align:right;">BOM Qty</th>
            <th style="padding:4px 7px; text-align:right;">Phys Qty</th>
            <th style="padding:4px 7px; text-align:right;">Price</th>
            <th style="padding:4px 7px;">Deleted At</th>
            <th style="padding:4px 7px;">Restore</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  }

  function wireDeletedHistoryPanelEvents(container, prefix) {
    if (!container) return;
    container.querySelectorAll(`.${prefix}-restore-btn`).forEach(btn => {
      btn.onclick = () => restoreFloorObsRow(parseInt(btn.getAttribute('data-hist-idx'), 10));
    });
    const bAll = container.querySelector(`.${prefix}-restore-all`);
    if (bAll) bAll.onclick = restoreAllFloorObsRows;
    const bClr = container.querySelector(`.${prefix}-clear-hist`);
    if (bClr) bClr.onclick = clearFloorObsDeletedHistory;
  }

  function renderDeletedRowsHistoryUI() {
    const hist = getDeletedRowsForActiveReport();
    const srcLabel = getLatestBomSourceLabel();

    // 1. On-screen Floor Deviation Table bar & panel
    const floorBar = document.getElementById('floorDeletedHistoryBar');
    const floorPanel = document.getElementById('floorDeletedHistoryPanel');
    if (floorBar) {
      floorBar.innerHTML = `
        <span style="color:#0369a1; font-weight:700;">📂 Latest BOM Source: ${escapeHtml(srcLabel)}</span>
        <div style="display:flex; gap:6px; align-items:center;">
          ${hist.length > 0 ? `<button type="button" id="btnFloorHistToggle" style="background:#fef3c7; color:#92400e; border:1px solid #f59e0b; border-radius:5px; padding:3px 9px; font-size:11px; font-weight:700; cursor:pointer;">↩ Deleted History (${hist.length}) ${_floorHistOpen ? '▴' : '▾'}</button>` : '<span style="color:#64748b; font-size:11px;">No deleted rows</span>'}
        </div>
      `;
      const bT = document.getElementById('btnFloorHistToggle');
      if (bT) {
        bT.onclick = () => {
          _floorHistOpen = !_floorHistOpen;
          renderDeletedRowsHistoryUI();
        };
      }
    }
    if (floorPanel) {
      if (hist.length > 0 && _floorHistOpen) {
        floorPanel.style.display = 'block';
        floorPanel.innerHTML = buildDeletedHistoryTableHtml(hist, 'fl-hist');
        wireDeletedHistoryPanelEvents(floorPanel, 'fl-hist');
      } else {
        floorPanel.style.display = 'none';
      }
    }

    // 2. Final Email Preview Modal bar & panel
    const riSrc = document.getElementById('riLatestBomSourceBadge');
    if (riSrc) riSrc.textContent = `📂 Source: ${srcLabel}`;
    const riBtn = document.getElementById('btnRiDeletedHistoryToggle');
    const riPanel = document.getElementById('riDeletedHistoryPanel');
    if (riBtn) {
      if (hist.length > 0) {
        riBtn.style.display = 'inline-flex';
        riBtn.textContent = `↩ Deleted History (${hist.length}) ${_riHistOpen ? '▴' : '▾'}`;
        riBtn.onclick = () => {
          _riHistOpen = !_riHistOpen;
          renderDeletedRowsHistoryUI();
        };
      } else {
        riBtn.style.display = 'none';
        _riHistOpen = false;
      }
    }
    if (riPanel) {
      if (hist.length > 0 && _riHistOpen) {
        riPanel.style.display = 'block';
        riPanel.innerHTML = buildDeletedHistoryTableHtml(hist, 'ri-hist');
        wireDeletedHistoryPanelEvents(riPanel, 'ri-hist');
      } else {
        riPanel.style.display = 'none';
      }
    }
  }

  function exportFloorReportToExcel() {
    if (!currentFloorObsData || !currentFloorObsData.rows) {
      alert('No floor report data to export. Please generate report first.');
      return;
    }
    const { itemCode, version, itemName, rows, kpis, counts } = currentFloorObsData;
    const filename = `Floor_Deviation_Report_${itemCode}_${version || 'Std'}.xlsx`;

    let sl = 1;
    const exportRows = rows.map(r => ({
      "SL": sl++,
      "Audit Status": (r.status === 'NOT_FOUND' ? 'Not Found in Active BOM' : (r.status === 'UNLISTED' ? 'Not in BOM (Active RM)' : r.status)),
      "RM Group": (RM_GROUP_CONFIG[r.rmGroup] ? RM_GROUP_CONFIG[r.rmGroup].label : r.rmGroup),
      "RM Code": r.rmCode,
      "RM Name": r.rmName,
      "Audit Observation / Note": r.note || '',
      "Major Category": r.majorCategory || '',
      "UOM": r.uom,
      "Standard BOM Qty": r.bomQty,
      "Physical Floor Qty": r.physicalQty,
      "Delta Qty": r.deltaQty,
      "Unit Price (BDT)": r.price,
      "Cost Deviation (BDT)": r.costDeviation
    }));

    const wsRows = XLSX.utils.json_to_sheet(exportRows);

    const summaryData = [
      { "Metric": "Finished Good Item Code", "Value": itemCode },
      { "Metric": "BOM Version", "Value": version || 'Standard' },
      { "Metric": "Model Description", "Value": itemName },
      { "Metric": "Standard BOM Cost (Audited Items)", "Value": kpis.totalBomCost },
      { "Metric": "Physical Floor Cost (Audited Items)", "Value": kpis.totalObsCost },
      { "Metric": "Net Cost Deviation (BDT)", "Value": kpis.netCostDeviation },
      { "Metric": "Net Cost Variance (%)", "Value": `${kpis.diffPct.toFixed(2)}%` },
      { "Metric": "🔴 Excess Items (Floor > BOM)", "Value": counts.excess },
      { "Metric": "🟢 Savings Items (Floor < BOM)", "Value": counts.savings },
      { "Metric": "⚪ Exact Match Items", "Value": counts.match },
      { "Metric": "⚠️ Unlisted in BOM", "Value": counts.unlisted },
      { "Metric": "Total Audited Components", "Value": counts.all }
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryData);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsSummary, "Audit Summary");
    XLSX.utils.book_append_sheet(wb, wsRows, "Floor vs BOM Deviations");
    XLSX.writeFile(wb, filename);
  }

  function exportFloorReportToCsv() {
    if (!currentFloorObsData || !currentFloorObsData.rows) {
      alert('No floor report data to export. Please generate report first.');
      return;
    }
    const { itemCode, version, rows } = currentFloorObsData;
    const filename = `Floor_Deviation_Report_${itemCode}_${version || 'Std'}.csv`;

    let sl = 1;
    const exportRows = rows.map(r => ({
      "SL": sl++,
      "Audit Status": r.status,
      "RM Group": (RM_GROUP_CONFIG[r.rmGroup] ? RM_GROUP_CONFIG[r.rmGroup].label : r.rmGroup),
      "RM Code": r.rmCode,
      "RM Name": r.rmName,
      "Audit Observation / Note": r.note || '',
      "Major Category": r.majorCategory || '',
      "UOM": r.uom,
      "Standard BOM Qty": r.bomQty,
      "Physical Floor Qty": r.physicalQty,
      "Delta Qty": r.deltaQty,
      "Unit Price (BDT)": r.price,
      "Cost Deviation (BDT)": r.costDeviation
    }));

    const csv = Papa.unparse(exportRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
  }

  function exportFloorReportToHtml() {
    if (!currentFloorObsData || !currentFloorObsData.rows) {
      alert('No floor report data to export. Please generate report first.');
      return;
    }
    const { itemCode, version, itemName } = currentFloorObsData;
    const filename = `Floor_Deviation_Report_${itemCode}_${version || 'Std'}.html`;
    const emailHtml = buildRiEmailHtml();

    const fullDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Floor Deviation Report - #${itemCode} (${version || 'Standard'})</title>
  <style>
    body { font-family: Calibri, Arial, sans-serif; margin: 28px; background: #ffffff; color: #0f172a; }
    h2 { margin-top: 0; color: #0284c7; }
  </style>
</head>
<body>
  <h2>Walton Hi-Tech Industries PLC - BOM Physical Deviation Report</h2>
  <p><strong>FG Item Code:</strong> #${itemCode} | <strong>Model:</strong> ${escapeHtml(itemName)} | <strong>Version:</strong> ${escapeHtml(version || 'Standard')}</p>
  <hr style="border: none; border-top: 1px solid #cbd5e1; margin-bottom: 16px;">
  ${emailHtml}
</body>
</html>`;

    const blob = new Blob([fullDoc], { type: 'text/html;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
  }

  // -------------------------------------------------------------
  // Related Platform Versions & Official Concern R&I Email Generator
  // -------------------------------------------------------------
  function getRelatedModels(targetItem, catalog = allItems) {
    if (!targetItem) {
      return {
        target: null,
        seriesKey: '',
        verSuffix: '',
        unit: '',
        primarySiblings: [],
        otherSiblings: []
      };
    }

    const code = String(targetItem.ItemCode || '').trim();
    const ver = String(targetItem.Version || '').trim();
    const name = String(targetItem.ItemName || '').trim();

    // 1. Extract version suffix (e.g. 1015 from DIMND-1015, 1216 from OCNUS-1216, 2326 from DIMND-2326)
    let verSuffix = '';
    const verMatch = ver.match(/\b(\d{3,4})\b/) || ver.match(/(\d{3,4})/);
    if (verMatch) {
      verSuffix = verMatch[1];
    }

    // 2. Extract series key:
    // Pattern A: WSI24BMB2, WSI12AJB2, WSN18KB, WCD60FS
    // Pattern B: WSI-OCEANUS...-12J, WSN-DIAMOND-12J -> Capacity 12J
    let seriesKey = '';
    let capacityKey = '';
    let seriesDisplay = '';

    const seriesMatch = name.match(/\b(W[SN][I|N|C]\d{2}[A-Z0-9]+)\b/i) || name.match(/\b([A-Z]{3,4}\d{2}[A-Z0-9]+)\b/i);
    if (seriesMatch) {
      seriesKey = seriesMatch[1].toUpperCase();
      seriesDisplay = seriesKey;
    } else {
      const capMatch = name.match(/\b(W[SN]I\s*-[A-Za-z0-9\(\)\s]+-(\d{2}[A-Z]*))\b/i);
      if (capMatch) {
        capacityKey = capMatch[2].toUpperCase();
        seriesDisplay = `WSI-${capacityKey}`;
      } else {
        const simpleCap = name.match(/\b(\d{2}[A-Z]{1,3})\b/i);
        if (simpleCap) {
          capacityKey = simpleCap[1].toUpperCase();
          seriesDisplay = capacityKey;
        }
      }
    }

    const isOutdoor = /Outdoor/i.test(name);
    const isIndoor = /Indoor/i.test(name);
    const unit = isOutdoor ? 'Outdoor' : (isIndoor ? 'Indoor' : '');

    const matchingSameUnit = [];
    const matchingOtherUnit = [];
    const seenSameUnit = new Set();
    const seenOtherUnit = new Set();

    // Always put target item first in primarySiblings
    matchingSameUnit.push(targetItem);
    seenSameUnit.add(`${code}_${ver}`);

    catalog.forEach(it => {
      if (!it || !it.ItemCode) return;
      const itCode = String(it.ItemCode).trim();
      const itVer = String(it.Version || '').trim();
      const itName = String(it.ItemName || '').trim();
      const key = `${itCode}_${itVer}`;

      if (key === `${code}_${ver}`) return; // Target already added

      let itSuffix = '';
      const m = itVer.match(/\b(\d{3,4})\b/) || itVer.match(/(\d{3,4})/);
      if (m) itSuffix = m[1];

      const itOutdoor = /Outdoor/i.test(itName);
      const itIndoor = /Indoor/i.test(itName);
      const itUnit = itOutdoor ? 'Outdoor' : (itIndoor ? 'Indoor' : '');

      let isSibling = false;

      // Rule 1: Matching series/capacity AND matching version suffix
      if (verSuffix && itSuffix && itSuffix === verSuffix) {
        if (seriesKey && itName.toUpperCase().includes(seriesKey)) {
          isSibling = true;
        } else if (capacityKey && itName.toUpperCase().includes(capacityKey) && /W[SN]I/i.test(itName)) {
          isSibling = true;
        }
      }

      // Rule 2: Same item code with alternative version
      const isSameCodeOtherVer = (itCode === code && itVer !== ver);

      if (isSibling) {
        if (unit && itUnit === unit) {
          if (!seenSameUnit.has(key)) {
            matchingSameUnit.push(it);
            seenSameUnit.add(key);
          }
        } else {
          if (!seenOtherUnit.has(key)) {
            matchingOtherUnit.push(it);
            seenOtherUnit.add(key);
          }
        }
      } else if (isSameCodeOtherVer) {
        if (!seenOtherUnit.has(key)) {
          matchingOtherUnit.push(it);
          seenOtherUnit.add(key);
        }
      }
    });

    return {
      target: targetItem,
      seriesKey: seriesDisplay || 'AC',
      verSuffix: verSuffix || (targetItem.Version || 'Std'),
      unit: unit || 'Unit',
      primarySiblings: matchingSameUnit,
      otherSiblings: matchingOtherUnit
    };
  }

  function formatCodesWithAmpersand(codeArray) {
    if (!codeArray || codeArray.length === 0) return '';
    if (codeArray.length === 1) return codeArray[0];
    if (codeArray.length === 2) return `${codeArray[0]} & ${codeArray[1]}`;
    const allButLast = codeArray.slice(0, -1).join(',');
    return `${allButLast} & ${codeArray[codeArray.length - 1]}`;
  }

  function getOrderedSelectedCodes() {
    if (!currentRelatedData || !selectedItem) {
      return selectedItem ? [String(selectedItem.ItemCode).trim()] : [];
    }
    const targetCode = String(selectedItem.ItemCode).trim();
    const list = [];
    if (selectedSiblingCodes.has(targetCode)) {
      list.push(targetCode);
    }
    currentRelatedData.primarySiblings.forEach(it => {
      const c = String(it.ItemCode).trim();
      if (c !== targetCode && selectedSiblingCodes.has(c)) {
        list.push(c);
      }
    });
    return list;
  }

  function buildRiEmailSubject() {
    if (!selectedItem) return '';
    const series = currentRelatedData ? currentRelatedData.seriesKey : 'RAC';
    const unit = currentRelatedData ? currentRelatedData.unit : '';
    const ver = currentRelatedData ? currentRelatedData.verSuffix : (selectedItem.Version || '');
    const mid = [series, unit, ver].filter(Boolean).join('-');

    const codes = getOrderedSelectedCodes();
    const codesStr = formatCodesWithAmpersand(codes);
    return `RE: Regarding Physical BOM Trail Observation Report of ${mid} (Item Code: ${codesStr} )`;
  }

  function updateRiEmailSubject() {
    const subject = buildRiEmailSubject();
    if (riEmailSubject) riEmailSubject.value = subject;
    const codes = getOrderedSelectedCodes();
    if (modalSelectedFgCount) {
      modalSelectedFgCount.textContent = `(${codes.length} Models: ${codes.join(', ')})`;
    }
    renderModalSiblingBadges();
    renderRiEmailPreview();
  }

  function renderRelatedVersions() {
    if (!selectedItem) return;
    currentRelatedData = getRelatedModels(selectedItem, allItems);
    selectedSiblingCodes = new Set(currentRelatedData.primarySiblings.map(it => String(it.ItemCode).trim()));

    const count = currentRelatedData.primarySiblings.length;
    if (relatedVersionsBadge) {
      relatedVersionsBadge.textContent = `${count} ${count === 1 ? 'Model' : 'Models'}`;
    }

    if (relatedPlatformSummary) {
      const p = currentRelatedData.seriesKey;
      const u = currentRelatedData.unit;
      const v = currentRelatedData.verSuffix;
      relatedPlatformSummary.innerHTML = `Platform: <strong>${escapeHtml(p)}</strong> | Type: <strong>${escapeHtml(u)}</strong> | Version Suffix: <strong>${escapeHtml(v)}</strong>`;
    }

    if (relatedSiblingsList) {
      relatedSiblingsList.innerHTML = '';
      currentRelatedData.primarySiblings.forEach(it => {
        const itCode = String(it.ItemCode).trim();
        const isTarget = (itCode === String(selectedItem.ItemCode).trim() && String(it.Version) === String(selectedItem.Version));
        const isChecked = selectedSiblingCodes.has(itCode);

        const chip = document.createElement('label');
        chip.style.cssText = `display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 6px; font-size: 12px; cursor: pointer; user-select: none; transition: all 0.15s; border: 1.5px solid ${isTarget ? '#16a34a' : '#cbd5e1'}; background: ${isTarget ? '#f0fdf4' : '#ffffff'};`;

        chip.innerHTML = `
          <input type="checkbox" value="${itCode}" ${isChecked ? 'checked' : ''} style="cursor: pointer;" data-sibling-code="${itCode}">
          <strong style="color: #0369a1;">#${itCode}</strong>
          <span style="color: #334155; max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(it.ItemName)} (${escapeHtml(it.Version)})">${escapeHtml(it.ItemName)} (${escapeHtml(it.Version)})</span>
          ${isTarget ? '<span style="font-size: 10px; background: #16a34a; color: white; padding: 1px 5px; border-radius: 999px; font-weight: 700;">AUDITED</span>' : ''}
        `;

        const cb = chip.querySelector('input[type="checkbox"]');
        cb.addEventListener('change', (e) => {
          if (e.target.checked) {
            selectedSiblingCodes.add(itCode);
          } else {
            selectedSiblingCodes.delete(itCode);
          }
          updateRiEmailSubject();
        });

        relatedSiblingsList.appendChild(chip);
      });
    }

    // Other siblings (Indoor / Alternative versions)
    if (relatedOtherCollapsible && relatedOtherSiblingsList) {
      const otherCount = currentRelatedData.otherSiblings.length;
      if (otherCount > 0) {
        relatedOtherCollapsible.style.display = 'block';
        if (relatedOtherToggleBtn) {
          relatedOtherToggleBtn.textContent = `▶ View ${otherCount} other related platform models (Indoor / Alternative Suffixes)`;
        }
        relatedOtherSiblingsList.innerHTML = '';
        currentRelatedData.otherSiblings.forEach(it => {
          const itCode = String(it.ItemCode).trim();
          const chip = document.createElement('div');
          chip.style.cssText = `display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; font-size: 11.5px; border: 1px solid #e2e8f0; background: #f8fafc; color: #475569;`;
          chip.innerHTML = `<strong style="color: #475569;">#${itCode}</strong> <span style="max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(it.ItemName)}">${escapeHtml(it.ItemName)} (${escapeHtml(it.Version)})</span>`;
          relatedOtherSiblingsList.appendChild(chip);
        });
      } else {
        relatedOtherCollapsible.style.display = 'none';
      }
    }
  }

  function renderModalSiblingBadges() {
    if (!modalSiblingBadges || !currentRelatedData) return;
    modalSiblingBadges.innerHTML = '';
    currentRelatedData.primarySiblings.forEach(it => {
      const itCode = String(it.ItemCode).trim();
      const isTarget = (itCode === String(selectedItem.ItemCode).trim() && String(it.Version) === String(selectedItem.Version));
      const isChecked = selectedSiblingCodes.has(itCode);

      const badge = document.createElement('label');
      badge.style.cssText = `display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 4px; font-size: 11px; cursor: pointer; border: 1px solid ${isChecked ? '#3b82f6' : '#cbd5e1'}; background: ${isChecked ? '#dbeafe' : '#f8fafc'}; color: ${isChecked ? '#1e40af' : '#64748b'};`;
      badge.innerHTML = `
        <input type="checkbox" value="${itCode}" ${isChecked ? 'checked' : ''} style="cursor: pointer; transform: scale(0.9);">
        <strong>#${itCode}</strong> (${escapeHtml(it.Version)})
      `;

      const cb = badge.querySelector('input[type="checkbox"]');
      cb.addEventListener('change', (e) => {
        if (e.target.checked) {
          selectedSiblingCodes.add(itCode);
        } else {
          selectedSiblingCodes.delete(itCode);
        }
        if (relatedSiblingsList) {
          const mainCb = relatedSiblingsList.querySelector(`input[data-sibling-code="${itCode}"]`);
          if (mainCb) mainCb.checked = e.target.checked;
        }
        updateRiEmailSubject();
      });

      modalSiblingBadges.appendChild(badge);
    });
  }

  function buildRiEmailHtml(options = {}) {
    if (!selectedItem || !currentFloorObsData) return '';
    const interactive = Boolean(options && options.interactive);
    const editMode = Boolean(interactive && _riTableEditMode);
    const target = selectedItem;
    const targetCode = String(target.ItemCode).trim();
    const kpis = currentFloorObsData.kpis || { totalBomCost: 0, totalObsCost: 0, netCostDeviation: 0, diffPct: 0 };

    const totalDiffColor = kpis.netCostDeviation > 0.01 ? '#dc2626' : (kpis.netCostDeviation < -0.01 ? '#16a34a' : '#475569');
    const totalDiffSign = kpis.netCostDeviation > 0.005 ? '+' : (kpis.netCostDeviation < -0.005 ? '-' : '');

    // Target model line (Cyan highlight #00ffff)
    let targetHtml = `<div style="background-color: #00ffff; padding: 4px 8px; font-weight: bold; margin-bottom: 3px; font-family: Calibri, Arial, sans-serif; font-size: 13.5px; color: #000000; border-left: 4px solid #0891b2;">FG Code : ${escapeHtml(target.ItemCode)} Model : ${escapeHtml(target.ItemName)}; Version : ${escapeHtml(target.Version)}</div>`;

    // Sibling model lines (Yellow highlight #ffff00)
    let siblingsHtml = '';
    if (currentRelatedData && currentRelatedData.primarySiblings) {
      currentRelatedData.primarySiblings.forEach(it => {
        const c = String(it.ItemCode).trim();
        if (c !== targetCode && selectedSiblingCodes.has(c)) {
          siblingsHtml += `<div style="background-color: #ffff00; padding: 4px 8px; font-weight: bold; margin-bottom: 3px; font-family: Calibri, Arial, sans-serif; font-size: 13.5px; color: #000000; border-left: 4px solid #ca8a04;">FG Code: ${escapeHtml(it.ItemCode)}-${escapeHtml(it.ItemName)}; ${escapeHtml(it.Version)}</div>`;
        }
      });
    }

    // Discrepancy items for the table (Excess, Savings, Zero usage, Unlisted, Not Found)
    const discrepancyRows = currentFloorObsData.rows.filter(r => r.status === 'EXCESS' || r.status === 'SAVINGS' || r.status === 'UNLISTED' || r.status === 'NOT_FOUND');
    const tableRows = discrepancyRows.length > 0 ? discrepancyRows : currentFloorObsData.rows;

    let rowsHtml = '';
    let sl = 1;
    tableRows.forEach(r => {
      const actualIdx = currentFloorObsData.rows.indexOf(r);
      let remarks = '';
      if (r.customRemarks !== undefined && r.customRemarks !== null && String(r.customRemarks).trim() !== '') {
        remarks = escapeHtml(r.customRemarks);
      } else if (r.status === 'NOT_FOUND') {
        remarks = '❌ Data khuje pawa jayni (Item not found in All Active BOM files)';
      } else if (r.status === 'UNLISTED') {
        remarks = '⚠️ Physical item observed on floor but not listed in this model\'s active BOM';
      } else if (r.physicalQty === 0) {
        remarks = 'Not Used Physically';
      } else if (r.deltaQty > 0) {
        const diffStr = Number.isInteger(r.deltaQty) ? String(r.deltaQty) : formatNum(r.deltaQty, 4);
        remarks = `Physical usage is ${diffStr} ${escapeHtml(r.uom)} higher than BOM`;
      } else if (r.deltaQty < 0) {
        remarks = 'Physical usage is lower than BOM';
        if (r.note && /tolerance/i.test(r.note)) {
          remarks += ` (${escapeHtml(r.note)})`;
        }
      } else {
        remarks = 'Matched with BOM';
      }
      const rawRemarksText = (r.customRemarks !== undefined && r.customRemarks !== null) ? String(r.customRemarks) : remarks.replace(/<[^>]+>/g, '');

      const bomQtyStr = Number.isInteger(r.bomQty) ? String(r.bomQty) : formatNum(r.bomQty, 8).replace(/\.?0+$/, '');
      const physQtyStr = Number.isInteger(r.physicalQty) ? String(r.physicalQty) : formatNum(r.physicalQty, 8).replace(/\.?0+$/, '');

      // Δ Qty formatting
      let deltaQtyHtml = '';
      if (r.deltaQty > 0.000001) {
        deltaQtyHtml = `<strong style="color: #dc2626;">+${formatNum(r.deltaQty, 6)}</strong>`;
      } else if (r.deltaQty < -0.000001) {
        deltaQtyHtml = `<strong style="color: #16a34a;">${formatNum(r.deltaQty, 6)}</strong>`;
      } else {
        deltaQtyHtml = `<span style="color: #64748b;">0</span>`;
      }

      // Price formatting
      const priceHtml = r.price > 0 ? `৳${formatNum(r.price, 2)}` : `<span style="color: #94a3b8;">৳0.00</span>`;

      // Cost Deviation formatting
      let costDevHtml = '';
      if (r.status === 'NOT_FOUND' && r.price <= 0 && r.bomQty <= 0) {
        costDevHtml = `<span style="color: #dc2626; font-size: 11px; font-weight: 700;">Data Khuje Pawa Jayni</span>`;
      } else if (r.status === 'UNLISTED') {
        if (r.deltaQty > 0.000001) {
          costDevHtml = r.price > 0 ? `<strong style="color: #dc2626;">+৳${formatNum(r.costDeviation, 2)}</strong>` : `<span style="color: #b45309; font-size: 11px; font-weight: 600;">Unlisted RM</span>`;
        } else if (r.deltaQty < -0.000001) {
          costDevHtml = r.price > 0 ? `<strong style="color: #16a34a;">-৳${formatNum(Math.abs(r.costDeviation), 2)}</strong>` : `<span style="color: #16a34a; font-size: 11px; font-weight: 600;">From Msg</span>`;
        } else {
          costDevHtml = `<span style="color: #64748b;">৳0.00</span>`;
        }
      } else if (r.costDeviation > 0.005) {
        costDevHtml = `<strong style="color: #dc2626;">+৳${formatNum(r.costDeviation, 2)}</strong>`;
      } else if (r.costDeviation < -0.005) {
        costDevHtml = `<strong style="color: #16a34a;">-৳${formatNum(Math.abs(r.costDeviation), 2)}</strong>`;
      } else {
        costDevHtml = `<span style="color: #64748b;">৳0.00</span>`;
      }

      const rowBg = (sl % 2 === 0) ? '#f8fafc' : '#ffffff';
      const descCell = editMode
        ? `<input type="text" class="ri-inline-edit" data-row-idx="${actualIdx}" data-field="rmName" value="${escapeHtml(r.rmName)}" style="width:100%;box-sizing:border-box;font-size:12px;padding:3px 5px;border:1px solid #93c5fd;border-radius:4px;">`
        : escapeHtml(r.rmName);
      const uomCell = editMode
        ? `<input type="text" class="ri-inline-edit" data-row-idx="${actualIdx}" data-field="uom" value="${escapeHtml(r.uom)}" style="width:52px;text-align:center;font-size:11.5px;padding:3px 3px;border:1px solid #93c5fd;border-radius:4px;">`
        : escapeHtml(r.uom);
      const bomCell = editMode
        ? `<input type="number" step="any" class="ri-inline-edit" data-row-idx="${actualIdx}" data-field="bomQty" value="${r.bomQty}" style="width:68px;text-align:center;font-size:12px;padding:3px 3px;border:1px solid #93c5fd;border-radius:4px;">`
        : bomQtyStr;
      const physCell = editMode
        ? `<input type="number" step="any" class="ri-inline-edit" data-row-idx="${actualIdx}" data-field="physicalQty" value="${r.physicalQty}" style="width:68px;text-align:center;font-size:12px;font-weight:700;padding:3px 3px;border:1px solid #f59e0b;border-radius:4px;background:#fffbeb;">`
        : physQtyStr;
      const priceCell = editMode
        ? `<input type="number" step="any" class="ri-inline-edit" data-row-idx="${actualIdx}" data-field="price" value="${r.price}" style="width:74px;text-align:center;font-size:12px;padding:3px 3px;border:1px solid #93c5fd;border-radius:4px;">`
        : priceHtml;
      const remCell = editMode
        ? `<input type="text" class="ri-inline-edit" data-row-idx="${actualIdx}" data-field="customRemarks" value="${escapeHtml(rawRemarksText)}" style="width:100%;box-sizing:border-box;font-size:11.5px;padding:3px 5px;border:1px solid #93c5fd;border-radius:4px;">`
        : remarks;

      const removeColHtml = interactive
        ? `<td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 6px; text-align: center; vertical-align: middle;">
            <button type="button" class="btn-ri-row-remove" data-row-idx="${actualIdx}" style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5; border-radius:5px; padding:4px 8px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;" title="Remove this row from table & email (can restore from Deleted History)">🗑 Remove</button>
          </td>`
        : '';

      rowsHtml += `
        <tr bgcolor="${rowBg}" style="background-color: ${rowBg};">
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 6px; text-align: center; vertical-align: middle; font-size: 12.5px; font-weight: 600; color: #64748b;">${sl++}</td>
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 8px; text-align: center; vertical-align: middle; font-size: 13px; font-weight: 700; color: #0284c7;">${escapeHtml(r.rmCode)}</td>
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 12px; text-align: left; vertical-align: middle; font-size: 12.5px; line-height: 1.35; color: #0f172a;">${descCell}</td>
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 6px; text-align: center; vertical-align: middle; font-size: 12.5px; font-weight: 600; color: #475569;">${uomCell}</td>
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 6px; text-align: center; vertical-align: middle; font-size: 12.5px; font-weight: 600; color: #1e293b;">${bomCell}</td>
          <td bgcolor="#fef3c7" style="background-color: #fef3c7; border: 1px solid #cbd5e1; padding: 7px 8px; text-align: center; vertical-align: middle; font-size: 13px; font-weight: 800; color: #92400e;">${physCell}</td>
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 6px; text-align: center; vertical-align: middle; font-size: 12.5px;">${deltaQtyHtml}</td>
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 8px; text-align: center; vertical-align: middle; font-size: 12.5px; font-family: Calibri, Arial, sans-serif; font-weight: 600; color: #334155;">${priceCell}</td>
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 8px; text-align: center; vertical-align: middle; font-size: 12.5px;">${costDevHtml}</td>
          <td bgcolor="${rowBg}" style="background-color: ${rowBg}; border: 1px solid #cbd5e1; padding: 7px 12px; text-align: left; vertical-align: middle; font-size: 12px; color: #334155; line-height: 1.35;">${remCell}</td>
          ${removeColHtml}
        </tr>`;
    });

    const netBgColor = kpis.netCostDeviation > 0.01 ? '#fee2e2' : '#dcfce7';
    const removeThHtml = interactive
      ? `<th bgcolor="#991b1b" style="background-color: #991b1b; border: 1px solid #94a3b8; padding: 9px 8px; width: 88px; text-align: center; vertical-align: middle; color: #ffffff;">Remove</th>`
      : '';
    const removeTfHtml = interactive
      ? `<td bgcolor="#f1f5f9" style="background-color: #f1f5f9; border: 1px solid #cbd5e1; border-top: 2px solid #0f172a; padding: 9px 6px; text-align: center; font-size: 11px; color: #64748b;">—</td>`
      : '';

    return `
      <div style="font-family: Calibri, Arial, sans-serif; font-size: 13.5px; color: #000000; background-color: #ffffff; line-height: 1.45;">
        <p style="margin: 0 0 4px 0; font-weight: bold; font-size: 14px; color: #000000;">Dear Concern/Sir,</p>
        <p style="margin: 0 0 6px 0; color: #000000;">Greetings of the day. Hope you are doing well.</p>
        <p style="margin: 0 0 12px 0; color: #000000;">The following discrepancies have been identified between the BOM and actual physical usage.</p>

        <div style="margin-bottom: 12px;">
          ${targetHtml}
          ${siblingsHtml}
        </div>

        <!-- Financial Summary Card -->
        <table border="1" bordercolor="#cbd5e1" cellpadding="8" cellspacing="0" width="100%" style="border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; margin-top: 10px; margin-bottom: 12px; font-family: Calibri, Arial, sans-serif; font-size: 12.5px; border: 1px solid #cbd5e1; background-color: #f8fafc; width: 100%;">
          <tr>
            <td bgcolor="#f8fafc" style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 8px 14px; text-align: center; vertical-align: middle;">
              <div style="color: #64748b; font-size: 11px; text-transform: uppercase; font-weight: 600; margin-bottom: 2px;">Standard BOM Cost</div>
              <strong style="font-size: 14px; color: #0f172a;">৳${formatNum(kpis.totalBomCost, 2)}</strong>
            </td>
            <td bgcolor="#fef3c7" style="background-color: #fef3c7; border: 1px solid #cbd5e1; padding: 8px 14px; text-align: center; vertical-align: middle; color: #92400e;">
              <div style="color: #b45309; font-size: 11px; text-transform: uppercase; font-weight: 700; margin-bottom: 2px;">Floor Observed Cost</div>
              <strong style="font-size: 14px; color: #92400e;">৳${formatNum(kpis.totalObsCost, 2)}</strong>
            </td>
            <td bgcolor="${netBgColor}" style="background-color: ${netBgColor}; border: 1px solid #cbd5e1; padding: 8px 16px; text-align: center; vertical-align: middle; color: ${totalDiffColor};">
              <div style="font-size: 11px; text-transform: uppercase; font-weight: 700; margin-bottom: 2px; color: ${totalDiffColor};">Net Cost Deviation (Δ)</div>
              <strong style="font-size: 14px; color: ${totalDiffColor};">${totalDiffSign}৳${formatNum(Math.abs(kpis.netCostDeviation), 2)} (${kpis.diffPct.toFixed(2)}%)</strong>
            </td>
          </tr>
        </table>

        <!-- Observation Table with Deviation & Costing -->
        <table border="1" bordercolor="#cbd5e1" cellpadding="7" cellspacing="0" width="100%" style="border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; width: 100%; font-family: Calibri, Arial, sans-serif; font-size: 12.5px; border: 1px solid #cbd5e1; margin-top: 8px; margin-bottom: 14px;">
          <thead>
            <tr bgcolor="#1e3a8a" style="background-color: #1e3a8a; color: #ffffff; font-weight: bold; text-align: center;">
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 6px; width: 34px; text-align: center; vertical-align: middle; color: #ffffff;">SL</th>
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 8px; width: 80px; text-align: center; vertical-align: middle; color: #ffffff;">Item Code</th>
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 12px; text-align: left; vertical-align: middle; color: #ffffff;">Item Description</th>
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 6px; width: 48px; text-align: center; vertical-align: middle; color: #ffffff;">UOM</th>
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 8px; width: 75px; text-align: center; vertical-align: middle; color: #ffffff;">BOM Qty</th>
              <th bgcolor="#d97706" style="background-color: #d97706; border: 1px solid #b45309; padding: 9px 8px; width: 95px; text-align: center; vertical-align: middle; color: #ffffff;">Physical Use Qty</th>
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 8px; width: 75px; text-align: center; vertical-align: middle; color: #ffffff;">Δ Qty</th>
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 8px; width: 85px; text-align: center; vertical-align: middle; color: #ffffff;">Price (৳)</th>
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 10px; width: 105px; text-align: center; vertical-align: middle; color: #ffffff;">Cost Deviation (৳)</th>
              <th bgcolor="#1e3a8a" style="background-color: #1e3a8a; border: 1px solid #94a3b8; padding: 9px 12px; text-align: left; vertical-align: middle; color: #ffffff;">BOM Remarks</th>
              ${removeThHtml}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr bgcolor="#f1f5f9" style="background-color: #f1f5f9; font-weight: bold;">
              <td colspan="4" bgcolor="#f1f5f9" style="background-color: #f1f5f9; border: 1px solid #cbd5e1; border-top: 2px solid #0f172a; padding: 9px 12px; text-align: right; vertical-align: middle; font-weight: 700; font-size: 12.5px; color: #0f172a;">Total Cost Impact:</td>
              <td bgcolor="#f1f5f9" style="background-color: #f1f5f9; border: 1px solid #cbd5e1; border-top: 2px solid #0f172a; padding: 9px 6px; text-align: center; vertical-align: middle; font-size: 12.5px; font-weight: 700; color: #334155;">৳${formatNum(kpis.totalBomCost, 2)}</td>
              <td bgcolor="#fef3c7" style="background-color: #fef3c7; border: 1px solid #cbd5e1; border-top: 2px solid #0f172a; padding: 9px 6px; text-align: center; vertical-align: middle; font-size: 13px; font-weight: 800; color: #92400e;">৳${formatNum(kpis.totalObsCost, 2)}</td>
              <td bgcolor="#f1f5f9" style="background-color: #f1f5f9; border: 1px solid #cbd5e1; border-top: 2px solid #0f172a; padding: 9px 6px; text-align: center; vertical-align: middle; font-size: 12px; color: #64748b;">-</td>
              <td bgcolor="#f1f5f9" style="background-color: #f1f5f9; border: 1px solid #cbd5e1; border-top: 2px solid #0f172a; padding: 9px 6px; text-align: center; vertical-align: middle; font-size: 12px; color: #64748b;">-</td>
              <td bgcolor="#f1f5f9" style="background-color: #f1f5f9; border: 1px solid #cbd5e1; border-top: 2px solid #0f172a; padding: 9px 8px; text-align: center; vertical-align: middle; font-size: 13px; font-weight: 800; color: ${totalDiffColor};">
                ${totalDiffSign}৳${formatNum(Math.abs(kpis.netCostDeviation), 2)}
              </td>
              <td bgcolor="#f1f5f9" style="background-color: #f1f5f9; border: 1px solid #cbd5e1; border-top: 2px solid #0f172a; padding: 9px 12px; text-align: left; vertical-align: middle; font-size: 12px; font-weight: 700; color: ${totalDiffColor};">
                ${kpis.netCostDeviation > 0.01 ? '🔴 Net Cost Increase' : (kpis.netCostDeviation < -0.01 ? '🟢 Net Cost Savings' : '⚪ Cost Neutral')} (${kpis.diffPct.toFixed(2)}%)
              </td>
              ${removeTfHtml}
            </tr>
          </tfoot>
        </table>

        <p style="margin: 14px 0 6px 0; font-size: 13px; color: #334155;">Please review and take necessary actions accordingly.</p>
      </div>
    `;
  }

  function buildRiEmailPlainText() {
    if (!selectedItem || !currentFloorObsData) return '';
    const target = selectedItem;
    const targetCode = String(target.ItemCode).trim();
    const kpis = currentFloorObsData.kpis || { totalBomCost: 0, totalObsCost: 0, netCostDeviation: 0, diffPct: 0 };
    const totalDiffSign = kpis.netCostDeviation > 0.005 ? '+' : (kpis.netCostDeviation < -0.005 ? '-' : '');

    let text = `Dear Concern/Sir,\nGreetings of the day. Hope you are doing well.\nThe following discrepancies have been identified between the BOM and actual physical usage.\n\n`;
    text += `FG Code : ${target.ItemCode} Model : ${target.ItemName}; Version : ${target.Version}\n`;

    if (currentRelatedData && currentRelatedData.primarySiblings) {
      currentRelatedData.primarySiblings.forEach(it => {
        const c = String(it.ItemCode).trim();
        if (c !== targetCode && selectedSiblingCodes.has(c)) {
          text += `FG Code: ${it.ItemCode}-${it.ItemName}; ${it.Version}\n`;
        }
      });
    }

    text += `\nCost Summary: Standard BOM: BDT ${formatNum(kpis.totalBomCost, 2)} | Floor Observed: BDT ${formatNum(kpis.totalObsCost, 2)} | Net Cost Deviation: ${totalDiffSign}BDT ${formatNum(Math.abs(kpis.netCostDeviation), 2)} (${kpis.diffPct.toFixed(2)}%)\n\n`;

    text += `SL | Item Code | Item Description | UOM | BOM Qty | Physical Use Qty | Delta Qty | Price (BDT) | Cost Deviation (BDT) | BOM Remarks\n`;

    const discrepancyRows = currentFloorObsData.rows.filter(r => r.status === 'EXCESS' || r.status === 'SAVINGS' || r.status === 'UNLISTED' || r.status === 'NOT_FOUND');
    const tableRows = discrepancyRows.length > 0 ? discrepancyRows : currentFloorObsData.rows;

    let sl = 1;
    tableRows.forEach(r => {
      let remarks = '';
      if (r.status === 'UNLISTED') remarks = 'Physical item used but not mentioned in BOM';
      else if (r.physicalQty === 0) remarks = 'Not Used Physically';
      else if (r.deltaQty > 0) remarks = `Physical usage is ${r.deltaQty} ${r.uom} higher than BOM`;
      else if (r.deltaQty < 0) {
        remarks = 'Physical usage is lower than BOM';
        if (r.note && /tolerance/i.test(r.note)) remarks += ` (${r.note})`;
      } else remarks = 'Matched with BOM';

      const deltaStr = r.deltaQty > 0 ? `+${r.deltaQty}` : `${r.deltaQty}`;
      const costDevStr = r.status === 'UNLISTED' ? 'Unlisted' : (r.costDeviation > 0 ? `+${formatNum(r.costDeviation, 2)}` : (r.costDeviation < 0 ? `-${formatNum(Math.abs(r.costDeviation), 2)}` : '0.00'));

      text += `${sl++} | ${r.rmCode} | ${r.rmName} | ${r.uom} | ${r.bomQty} | ${r.physicalQty} | ${deltaStr} | ${formatNum(r.price, 2)} | ${costDevStr} | ${remarks}\n`;
    });

    text += `\nTotal Cost Impact: BOM Cost: BDT ${formatNum(kpis.totalBomCost, 2)} | Floor Cost: BDT ${formatNum(kpis.totalObsCost, 2)} | Net Cost Deviation: ${totalDiffSign}BDT ${formatNum(Math.abs(kpis.netCostDeviation), 2)} (${kpis.diffPct.toFixed(2)}%)\n`;
    text += `\nPlease review and take necessary actions accordingly.\n`;
    return text;
  }

  // ==========================================
  // CONCERN R&I EMAIL PRESETS & RECIPIENTS
  // ==========================================
  const RI_EMAIL_PRESETS = {
    rac12k: {
      id: 'rac12k',
      label: '12K R&I Concern',
      group: 'RAC',
      emails: 'Nayan Chandra Podder <nayan38056@waltonplc.com>; Mostofa Fahim Iqbal <rac.rni.design-sd33@waltonplc.com>; Md. Alamgir Hossain <alamgir5101@waltonplc.com>; Md. Zweel Rana <zweel29766@waltonplc.com>; Shikder Mejbah Ahmed Mubin <ac.rni.design-eed10@waltonplc.com>; Md. Shafiul Alam <ac.rnd.ede1@waltonplc.com>; Md. Shofikul Islam <rac.rni.arnd-cp1@waltonplc.com>; Md. Arif Shahriar <arif41043@waltonplc.com>; rac.rni.dar-dev7@waltonplc.com; ariful19219@waltonplc.com; Jobayer Ahmed <jobayer68016@waltonplc.com>; rac.r&i@waltonplc.com'
    },
    rac18k: {
      id: 'rac18k',
      label: '18K R&I Concern',
      group: 'RAC',
      emails: 'Md. Moniruzzaman Khan <moniruzzaman37091@waltonplc.com>; Rasel Ahmed <rasel39766@waltonplc.com>; Md. Sadid Hossain <ac.rnd.design-cd5@waltonplc.com>; Md. Mobassar Rahman <mobassar40760@waltonplc.com>; Md. Yousuf Ali <ac.r&d.design-eedo1@waltonplc.com>; Muzahidul Islam <muzahidul39301@waltonplc.com>; rashed.hossain66063@waltonplc.com; Md. Zweel Rana <zweel29766@waltonplc.com>; Shikder Mejbah Ahmed Mubin <ac.rni.design-eed10@waltonplc.com>; Md. Shafiul Alam <ac.rnd.ede1@waltonplc.com>; Md. Shofikul Islam <rac.rni.arnd-cp1@waltonplc.com>; Md. Arif Shahriar <arif41043@waltonplc.com>; rac.rni.dar-dev7@waltonplc.com; ariful19219@waltonplc.com; Jobayer Ahmed <jobayer68016@waltonplc.com>; rac.r&i@waltonplc.com'
    },
    rac24k: {
      id: 'rac24k',
      label: '24K R&I Concern',
      group: 'RAC',
      emails: 'Sheik Enamul Haque <enamul41053@waltonplc.com>; Md. Khurshid Alam <khurshid35866@waltonplc.com>; Md. Sameul Islam Shakib <Sameul67123@waltonplc.com>; Shikder Mejbah Ahmed Mubin <ac.rni.design-eed10@waltonplc.com>; Md. Rashed Hossain <Rashed.hossain66063@waltonplc.com>; Muzahidul Islam <muzahidul39301@waltonplc.com>; rashed.hossain66063@waltonplc.com; Md. Zweel Rana <zweel29766@waltonplc.com>; Md. Shafiul Alam <ac.rnd.ede1@waltonplc.com>; Md. Shofikul Islam <rac.rni.arnd-cp1@waltonplc.com>; Md. Arif Shahriar <arif41043@waltonplc.com>; rac.rni.dar-dev7@waltonplc.com; ariful19219@waltonplc.com; Jobayer Ahmed <jobayer68016@waltonplc.com>; rac.r&i@waltonplc.com'
    },
    lcacStructure: {
      id: 'lcacStructure',
      label: 'LCAC R&I Concern (STRUCTURE)',
      group: 'LCAC',
      emails: 'Md. Nahin Pramanik <nahin38232@waltonplc.com>; Mehrab Murshed <cac.rni.arnd-fd1@waltonplc.com>; Dibakar Das <ac.rnd.design-cd7@waltonplc.com>; 68922 M. A. Hakim Chowdhury <cac.rni.arnd-cd11@waltonplc.com>; Md. Jubair Hussain <jubair16084@waltonplc.com>; Shamim Akter Mugdho <mugdho37873@waltonplc.com>; Minhaz Hossain Ridoy <cac.rni.arnd-fd2@waltonplc.com>; Anisur Rahman <ac.rnd.design-sd6@waltonplc.com>; Md. Asaduzzaman <cac.rni.dar-fd3@waltonplc.com>; LCAC.rni@waltonplc.com'
    },
    lcacElectrical: {
      id: 'lcacElectrical',
      label: 'LCAC R&I Concern (Electrical)',
      group: 'LCAC',
      emails: 'Roknuzzaman <cac.rni.ee-ard5@waltonplc.com>; Sadman Ul Azrof <cac.rni.ee-arndcom1@waltonplc.com>; Md. Ashikur Rahaman Bhuiyan <ac.rnd.design-eed4@waltonplc.com>; Md. Mahbub Alam <mahbub42313@waltonplc.com>; Md. Nahin Pramanik <nahin38232@waltonplc.com>; Md. Jubair Hussain <jubair16084@waltonplc.com>; Md. Ariful Islam <cac.rni.dar-sd4@waltonplc.com>; Shamim Akter Mugdho <mugdho37873@waltonplc.com>; Minhaz Hossain Ridoy <cac.rni.arnd-fd2@waltonplc.com>; Anisur Rahman <ac.rnd.design-sd6@waltonplc.com>; Md. Asaduzzaman <cac.rni.dar-fd3@waltonplc.com>; LCAC.rni@waltonplc.com'
    },
    lcacCooling: {
      id: 'lcacCooling',
      label: 'LCAC R&I Concern (Cooling)',
      group: 'LCAC',
      emails: 'Dibakar Das <ac.rnd.design-cd7@waltonplc.com>; Md. Sumon Reza <ac.rnd.design-cd2@waltonplc.com>; Abu Rana <cac.rni.arnd-cd8@waltonplc.com>; Md. Jubair Hussain <jubair16084@waltonplc.com>; Md. Nahin Pramanik <nahin38232@waltonplc.com>; Shamim Akter Mugdho <mugdho37873@waltonplc.com>; Minhaz Hossain Ridoy <cac.rni.arnd-fd2@waltonplc.com>; Anisur Rahman <ac.rnd.design-sd6@waltonplc.com>; Md. Asaduzzaman <cac.rni.dar-fd3@waltonplc.com>; Mehrab Murshed <cac.rni.arnd-fd1@waltonplc.com>; cac.rni@waltonplc.com; LCAC.rni@waltonplc.com'
    }
  };

  const DEFAULT_RI_CC_EMAILS = 'Shamim Ahmmed; Kamrul Hasan Chowdhury; Abdul Aowal; Ariful Islam; Md. Zweel Rana; Ariful Islam; Md Monjur Hossain; Md. Abdullah Al Masum; 51931 Mohammad Arif Talukder; Tanmoy Das; Md. Rafiul Anam; Md. Pearul Islam; Tanmoy Das; Md. Mohiuddin; Md. Alamgir Hossain; Md. Arif Shahriar; Md. Khurshid Alam; Md. Mobassar Rahman';

  let currentActivePresetKey = 'rac18k';

  function countEmailsInString(text) {
    if (!text) return 0;
    return text.split(/;|\n/).map(s => s.trim()).filter(Boolean).length;
  }

  function cleanAndDeduplicateEmails(text) {
    if (!text) return '';
    const items = text.split(/;|\n/).map(s => s.trim()).filter(Boolean);
    const seen = new Set();
    const result = [];
    items.forEach(raw => {
      const match = raw.match(/<([^>]+)>/);
      const emailOnly = (match ? match[1] : raw).toLowerCase().trim();
      if (!seen.has(emailOnly)) {
        seen.add(emailOnly);
        result.push(raw);
      }
    });
    return result.join('; ');
  }

  function updateRiRecipientsCountBadges() {
    const toCount = countEmailsInString(riEmailTo ? riEmailTo.value : '');
    const ccCount = countEmailsInString(riEmailCc ? riEmailCc.value : '');
    if (riEmailToCount) riEmailToCount.textContent = `${toCount} ${toCount === 1 ? 'recipient' : 'recipients'}`;
    if (riEmailCcCount) riEmailCcCount.textContent = `${ccCount} ${ccCount === 1 ? 'recipient' : 'recipients'}`;
  }

  function detectAppropriateRiPreset(item) {
    if (!item) return 'rac18k';
    const name = ((item.ItemName || '') + ' ' + (item.Platform || '') + ' ' + (item.Series || '')).toUpperCase();
    const ou = String(item.OperatingUnit || item.OU || '').toUpperCase();
    const isLcac = /CAC|LCAC|CASSETTE|CEILING|DUCT|FLOOR STAND|HEXACOMB|WCI/i.test(name) || /CAC|COMMERCIAL/i.test(ou);

    if (isLcac) {
      return 'lcacStructure';
    }

    if (/12K|12000|1\.0\s*TON|1\s*TON/i.test(name)) return 'rac12k';
    if (/24K|24000|2\.0\s*TON|2\s*TON/i.test(name)) return 'rac24k';
    if (/18K|18000|1\.5\s*TON|1\.5TON/i.test(name)) return 'rac18k';

    return 'rac18k';
  }

  function setActivePresetVisual(presetKey) {
    currentActivePresetKey = presetKey;
    const preset = RI_EMAIL_PRESETS[presetKey];
    if (riActivePresetBadge && preset) {
      riActivePresetBadge.textContent = preset.label;
      riActivePresetBadge.style.background = preset.group === 'LCAC' ? '#7c3aed' : '#2563eb';
    }
    document.querySelectorAll('.ri-preset-btn').forEach(btn => {
      const p = btn.getAttribute('data-preset');
      if (p === presetKey) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
  }

  function applyPresetEmails(presetKey, targetField = 'to', append = false) {
    const preset = RI_EMAIL_PRESETS[presetKey];
    if (!preset) return;
    setActivePresetVisual(presetKey);

    const targetEl = (targetField === 'cc') ? riEmailCc : riEmailTo;
    if (!targetEl) return;

    if (append) {
      const existing = targetEl.value.trim();
      const combined = existing ? `${existing}; ${preset.emails}` : preset.emails;
      targetEl.value = cleanAndDeduplicateEmails(combined);
    } else {
      targetEl.value = preset.emails;
    }

    updateRiRecipientsCountBadges();
  }

  function renderRiEmailPreview() {
    if (!riEmailPreviewContainer) return;
    riEmailPreviewContainer.innerHTML = buildRiEmailHtml({ interactive: true });
    riEmailPreviewContainer.querySelectorAll('.btn-ri-row-remove').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.getAttribute('data-row-idx'), 10);
        if (!isNaN(idx) && idx >= 0) removeFloorObsRow(idx);
      };
    });
    riEmailPreviewContainer.querySelectorAll('.ri-inline-edit').forEach(inp => {
      inp.onchange = () => {
        if (!currentFloorObsData || !Array.isArray(currentFloorObsData.rows)) return;
        const idx = parseInt(inp.getAttribute('data-row-idx'), 10);
        const field = inp.getAttribute('data-field');
        const row = currentFloorObsData.rows[idx];
        if (!row || !field) return;
        if (field === 'bomQty' || field === 'physicalQty' || field === 'price') {
          const val = parseFloat(inp.value);
          row[field] = isNaN(val) ? 0 : val;
        } else {
          row[field] = String(inp.value || '');
        }
        recalculateFloorObsTotals();
        try { renderFloorReportTable(currentFloorObsData.rows); } catch (e) {}
        renderRiEmailPreview();
      };
    });
    const btnEditToggle = document.getElementById('btnRiToggleEditMode');
    if (btnEditToggle) {
      btnEditToggle.textContent = _riTableEditMode ? '✅ Done Editing' : '✏️ Edit Values';
      btnEditToggle.style.background = _riTableEditMode ? '#15803d' : '#ffffff';
      btnEditToggle.style.color = _riTableEditMode ? '#ffffff' : '#0284c7';
      btnEditToggle.style.borderColor = _riTableEditMode ? '#15803d' : '#0284c7';
      btnEditToggle.onclick = () => {
        _riTableEditMode = !_riTableEditMode;
        renderRiEmailPreview();
      };
    }
    renderDeletedRowsHistoryUI();
  }

  function openRiEmailModal() {
    if (!currentFloorObsData || !selectedItem) {
      alert('Please run floor observation audit first by clicking "Generate Report (Cost & Qty Deviation)".');
      return;
    }
    updateRiEmailSubject();

    // Auto-detect matching preset for the current audited model
    const detectedKey = detectAppropriateRiPreset(selectedItem);
    setActivePresetVisual(detectedKey);

    // Populate To if empty or if containing old hardcoded defaults
    if (riEmailTo) {
      const val = riEmailTo.value.trim();
      if (!val || val.includes('Md. Moniruzzaman Khan; Rasel Ahmed; Md. Yousuf Ali; Md. Sadid Hossain')) {
        const preset = RI_EMAIL_PRESETS[detectedKey];
        if (preset) riEmailTo.value = preset.emails;
      }
    }

    // Populate CC if empty
    if (riEmailCc && !riEmailCc.value.trim()) {
      riEmailCc.value = DEFAULT_RI_CC_EMAILS;
    }

    updateRiRecipientsCountBadges();
    renderRiEmailPreview();
    if (riEmailModal) riEmailModal.classList.add('show');
  }

  function closeRiEmailModal() {
    if (riEmailModal) riEmailModal.classList.remove('show');
  }

  async function copyEmailRichHtml() {
    const htmlFragment = buildRiEmailHtml();
    const previewBox = document.getElementById('riEmailPreviewContainer');
    const sourceHtml = htmlFragment || (previewBox ? previewBox.innerHTML : '');
    if (!sourceHtml) return;

    let copied = false;

    // Method 1: Clean off-screen light-mode container + execCommand('copy')
    // Produces native Windows CF_HTML without inheriting page dark-mode CSS or modal styles.
    let tempHost = null;
    try {
      tempHost = document.createElement('div');
      tempHost.setAttribute('contenteditable', 'true');
      tempHost.style.cssText = 'position: fixed; left: -99999px; top: 0; width: 920px; background: #ffffff; color: #000000; font-family: Calibri, Arial, sans-serif; z-index: -1; opacity: 0.01;';
      tempHost.innerHTML = sourceHtml;
      document.body.appendChild(tempHost);

      const range = document.createRange();
      range.selectNodeContents(tempHost);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      copied = document.execCommand('copy');
      sel.removeAllRanges();
    } catch (e) {
      console.warn('execCommand offscreen copy failed:', e);
    } finally {
      if (tempHost && tempHost.parentNode) {
        tempHost.parentNode.removeChild(tempHost);
      }
    }

    // Method 2: Fallback to navigator.clipboard only if execCommand failed
    if (!copied) {
      try {
        if (navigator.clipboard && window.ClipboardItem) {
          const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Calibri,Arial,sans-serif;color:#000000;background:#ffffff;}table{border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;}</style></head><body><!--StartFragment-->${sourceHtml}<!--EndFragment--></body></html>`;
          const blobHtml = new Blob([fullHtml], { type: 'text/html' });
          const blobPlain = new Blob([buildRiEmailPlainText()], { type: 'text/plain' });
          await navigator.clipboard.write([
            new ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobPlain })
          ]);
          copied = true;
        }
      } catch (err) {
        console.warn('navigator.clipboard fallback failed:', err);
      }
    }

    if (emailCopiedFeedback) {
      emailCopiedFeedback.style.display = 'inline-block';
      emailCopiedFeedback.style.background = '#dcfce7';
      emailCopiedFeedback.style.border = '1.5px solid #22c55e';
      emailCopiedFeedback.style.color = '#15803d';
      emailCopiedFeedback.style.padding = '6px 14px';
      emailCopiedFeedback.style.borderRadius = '6px';
      emailCopiedFeedback.innerHTML = '✓ <strong>Formatted Table Copied!</strong> Go to Outlook and press <strong>Ctrl + V</strong> in your message body.';
      setTimeout(() => {
        emailCopiedFeedback.style.display = 'none';
      }, 7000);
    }
  }

  function selectEmailContent() {
    const previewBox = document.getElementById('riEmailPreviewContainer');
    if (previewBox) {
      try {
        const range = document.createRange();
        range.selectNodeContents(previewBox);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) { }
    }
    copyEmailRichHtml();
  }

  function copyEmailPlainText() {
    const plain = buildRiEmailPlainText();
    navigator.clipboard.writeText(plain).then(() => {
      if (emailCopiedFeedback) {
        emailCopiedFeedback.style.display = 'inline-block';
        emailCopiedFeedback.textContent = '✓ Copied plain text to clipboard!';
        setTimeout(() => {
          emailCopiedFeedback.style.display = 'none';
        }, 3000);
      }
    });
  }

  async function openInOutlookClient() {
    if (!currentFloorObsData || !selectedItem) {
      alert('Please run floor observation audit first by clicking "Generate Report (Cost & Qty Deviation)".');
      return;
    }

    // Ensure recipients & subject are populated even if user clicked sidebar "Outlook" directly without opening Email Modal
    const detectedKey = detectAppropriateRiPreset(selectedItem);
    const defaultTo = (RI_EMAIL_PRESETS[detectedKey] && RI_EMAIL_PRESETS[detectedKey].emails) || '';
    const to = (riEmailTo && riEmailTo.value.trim()) ? riEmailTo.value.trim() : defaultTo;
    const cc = (riEmailCc && riEmailCc.value.trim()) ? riEmailCc.value.trim() : DEFAULT_RI_CC_EMAILS;
    const subject = (riEmailSubject && riEmailSubject.value.trim()) ? riEmailSubject.value.trim() : buildRiEmailSubject();
    const htmlBody = buildRiEmailHtml();

    if (riEmailTo && !riEmailTo.value.trim()) riEmailTo.value = to;
    if (riEmailCc && !riEmailCc.value.trim()) riEmailCc.value = cc;
    if (riEmailSubject && !riEmailSubject.value.trim()) riEmailSubject.value = subject;

    // 1. Copy rich HTML to clipboard immediately as safety net
    copyEmailRichHtml();

    const btnModalOutlook = document.getElementById('btnOpenInOutlook');
    const origBtnHtml = btnModalOutlook ? btnModalOutlook.innerHTML : '';
    if (btnModalOutlook) {
      btnModalOutlook.disabled = true;
      btnModalOutlook.innerHTML = '<span>⏳</span> Opening Outlook...';
    }

    try {
      // 2. Call local backend API (supports both http://localhost:8080 and file:// origin!)
      // Use text/plain to keep fetch a CORS simple request (avoids OPTIONS/PNA preflight blocks from file://)
      const apiEndpoints = [];
      if (window.location && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
        apiEndpoints.push('/api/open-outlook');
      }
      if (!apiEndpoints.includes('http://localhost:8080/api/open-outlook')) {
        apiEndpoints.push('http://localhost:8080/api/open-outlook');
      }
      apiEndpoints.push('http://127.0.0.1:8080/api/open-outlook');
      apiEndpoints.push('http://localhost:8081/api/open-outlook');

      const payloadJson = JSON.stringify({ to, cc, subject, htmlBody });
      let lastErr = '';
      let serverRespondedError = '';
      for (const endpoint of apiEndpoints) {
        try {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), 25000) : null;
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: payloadJson,
            signal: controller ? controller.signal : undefined
          });
          if (timer) clearTimeout(timer);
          if (resp.ok) {
            const data = await resp.json();
            if (data && data.success) {
              // Automatically record Mail Subject, Mail Date & Status = "Sent from Email" in Google Sheet
              if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.isAutoMailSyncEnabled()) {
                window.WaltonGsheetBridge.markMailedInSheet(selectedItem, currentFloorObsData, subject).catch(() => {});
              }
              // Remove processed FG message from WhatsApp Email-Ready Bin (decreases 1 by 1)
              consumeActiveEmailBinItem(selectedItem && selectedItem.ItemCode).catch(() => {});
              if (emailCopiedFeedback) {
                emailCopiedFeedback.style.display = 'inline-block';
                emailCopiedFeedback.style.background = '#f0fdf4';
                emailCopiedFeedback.style.border = '1.5px solid #22c55e';
                emailCopiedFeedback.style.color = '#15803d';
                emailCopiedFeedback.style.padding = '8px 16px';
                emailCopiedFeedback.style.borderRadius = '6px';
                emailCopiedFeedback.innerHTML = '⚡ <strong>Outlook Compose Window Opened!</strong><br><span style="font-size: 11.5px;">Full email with formatted table, To, CC & Subject is ready to send in Outlook.</span>';
                setTimeout(() => { emailCopiedFeedback.style.display = 'none'; }, 8000);
              }
              return;
            } else if (data && data.error) {
              serverRespondedError = data.error;
              lastErr = data.error;
              break;
            }
          } else {
            lastErr = `HTTP ${resp.status}`;
          }
        } catch (e) {
          lastErr = e && e.message ? e.message : String(e);
        }
      }

      console.warn('Direct Outlook API call failed across all endpoints:', lastErr);

      // Helper for top-level form POST bridge (bypasses CORS/PNA even if browser blocks fetch from file://)
      window._submitOutlookFormBridge = function () {
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = 'http://localhost:8080/api/open-outlook-form';
        form.target = '_blank';
        form.style.display = 'none';
        const inp = document.createElement('input');
        inp.type = 'hidden';
        inp.name = 'payload';
        inp.value = payloadJson;
        form.appendChild(inp);
        document.body.appendChild(form);
        form.submit();
        setTimeout(() => form.remove(), 1500);
      };

      // 3. Fallback if local server is stopped or Outlook COM reported an error
      downloadEmlDraftFile(to, cc, subject, htmlBody);

      const plainText = buildRiEmailPlainText();
      let mailtoUri = `mailto:${encodeURIComponent(to)}?cc=${encodeURIComponent(cc)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(plainText)}`;
      if (mailtoUri.length > 1950) {
        const shortBody = `Dear Concern/Sir,\nGreetings of the day.\n\nPlease find the Physical BOM Trail Observation Report.\n(The complete rich colored table with Deviations & Costing has been copied to your clipboard—simply press Ctrl+V in this message body to paste it).\n\nPlease review and take necessary actions accordingly.`;
        mailtoUri = `mailto:${encodeURIComponent(to)}?cc=${encodeURIComponent(cc)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(shortBody)}`;
      }
      window.open(mailtoUri, '_blank');

      if (emailCopiedFeedback) {
        emailCopiedFeedback.style.display = 'inline-block';
        emailCopiedFeedback.style.background = serverRespondedError ? '#fef2f2' : '#eff6ff';
        emailCopiedFeedback.style.border = serverRespondedError ? '1.5px solid #ef4444' : '1.5px solid #3b82f6';
        emailCopiedFeedback.style.color = serverRespondedError ? '#b91c1c' : '#1e40af';
        emailCopiedFeedback.style.padding = '8px 16px';
        emailCopiedFeedback.style.borderRadius = '6px';
        if (serverRespondedError) {
          emailCopiedFeedback.innerHTML = `⚠️ <strong>Outlook COM Error:</strong> ${escapeHtml(serverRespondedError)}<br><span style="font-size: 11.5px;">Saved <strong>.eml</strong> draft &amp; copied formatted table to clipboard (press <strong>Ctrl + V</strong>).</span>`;
        } else {
          emailCopiedFeedback.innerHTML = `📧 <strong>Browser blocked local fetch (${escapeHtml(lastErr || 'connection error')}) — saved .eml draft.</strong><br><span style="font-size: 11.5px;">Click <a href="javascript:void(0)" onclick="window._submitOutlookFormBridge()" style="color:#0369a1;font-weight:700;text-decoration:underline;">⚡ Open via Direct Local Bridge</a>, open from <a href="http://localhost:8080/" target="_blank" style="color:#0369a1;font-weight:700;text-decoration:underline;">http://localhost:8080/</a>, or run <strong>start_server.bat</strong>.</span>`;
        }
        setTimeout(() => { emailCopiedFeedback.style.display = 'none'; }, 12000);
      }
    } finally {
      if (btnModalOutlook) {
        btnModalOutlook.disabled = false;
        btnModalOutlook.innerHTML = origBtnHtml;
      }
    }
  }

  function downloadEmlDraftFile(to, cc, subject, htmlBody) {
    const emlLines = [
      'X-Unsent: 1',
      `To: ${to}`,
      `Cc: ${cc}`,
      `Subject: ${subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      '<!DOCTYPE html>',
      '<html>',
      '<head><meta charset="utf-8"></head>',
      '<body>',
      htmlBody,
      '</body>',
      '</html>'
    ];
    const blob = new Blob([emlLines.join('\r\n')], { type: 'message/rfc822' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Observation_Report_${(selectedItem && selectedItem.ItemCode) || 'BOM'}.eml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function copyRelatedFgCodes() {
    const codes = getOrderedSelectedCodes();
    if (codes.length === 0) {
      alert('No related codes selected.');
      return;
    }
    const text = codes.join(', ');
    navigator.clipboard.writeText(text).then(() => {
      alert(`Copied ${codes.length} FG Codes to clipboard:\n${text}`);
    });
  }

  function downloadEmailReportHtml() {
    if (!selectedItem || !currentFloorObsData) {
      alert('Please generate the floor observation report first.');
      return;
    }
    const filename = `Concern_RI_Email_Report_${selectedItem.ItemCode}_${selectedItem.Version || 'Std'}.html`;
    const emailHtml = buildRiEmailHtml();
    const subject = riEmailSubject ? riEmailSubject.value : buildRiEmailSubject();

    const fullDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(subject)}</title>
  <style>
    body { font-family: Calibri, Arial, sans-serif; margin: 30px; background: #ffffff; color: #000000; line-height: 1.45; }
    .email-subject { font-size: 15px; font-weight: bold; background: #f1f5f9; padding: 10px 14px; border-left: 4px solid #0284c7; margin-bottom: 20px; }
  </style>
</head>
<body>
  <div class="email-subject">Subject: ${escapeHtml(subject)}</div>
  ${emailHtml}
</body>
</html>`;

    const blob = new Blob([fullDoc], { type: 'text/html;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
  }

  // -------------------------------------------------------------
  // Exports
  // -------------------------------------------------------------
  function exportDeviationToExcel() {
    if (!currentDeviationData || !currentDeviationData.deviations) {
      alert('No deviation data to export. Please run comparison first.');
      return;
    }

    const { beforeCode, beforeVer, afterCode, afterVer, deviations, totalBeforeCost, totalAfterCost, costDiff, diffPct } = currentDeviationData;
    const filename = `BOM_Deviation_${beforeCode}_${beforeVer || 'Std'}_vs_${afterCode}_${afterVer || 'Std'}.xlsx`;

    let sl = 1;
    const exportRows = deviations.map(d => ({
      "SL": sl++,
      "Change Type": d.type,
      "RM Group": (RM_GROUP_CONFIG[d.rmGroup] ? RM_GROUP_CONFIG[d.rmGroup].label : d.rmGroup),
      "RM Code": d.rmCode,
      "RM Name": d.rmName,
      "Major Category": d.majorCategory,
      "Minor Category": d.minorCategory,
      "UOM": d.uom,
      "Before Qty": d.beforeQty !== null ? d.beforeQty : 0,
      "After Qty": d.afterQty !== null ? d.afterQty : 0,
      "Delta Qty": d.deltaQty,
      "Unit Price (BDT)": d.price,
      "Cost Impact (BDT)": d.costImpact
    }));

    const ws = XLSX.utils.json_to_sheet(exportRows);

    const summaryData = [
      { "Metric": "Comparison", "Value": `Before: #${beforeCode} (${beforeVer || 'Std'}) vs After: #${afterCode} (${afterVer || 'Std'})` },
      { "Metric": "Before Total Cost (BDT)", "Value": totalBeforeCost },
      { "Metric": "After Total Cost (BDT)", "Value": totalAfterCost },
      { "Metric": "Cost Variance (BDT)", "Value": costDiff },
      { "Metric": "Cost Variance (%)", "Value": `${diffPct.toFixed(2)}%` },
      { "Metric": "🟢 Added Components", "Value": currentDeviationData.counts.added },
      { "Metric": "🔴 Removed Components", "Value": currentDeviationData.counts.removed },
      { "Metric": "🟡 Qty Changed Components", "Value": currentDeviationData.counts.changed },
      { "Metric": "⚪ Unchanged Components", "Value": currentDeviationData.counts.same },
      { "Metric": "Total Combined Components", "Value": currentDeviationData.counts.total }
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryData);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsSummary, "Deviation Summary");
    XLSX.utils.book_append_sheet(wb, ws, "Component Deviations");
    XLSX.writeFile(wb, filename);
  }

  function exportDeviationToCsv() {
    if (!currentDeviationData || !currentDeviationData.deviations) {
      alert('No deviation data to export. Please run comparison first.');
      return;
    }

    const { beforeCode, beforeVer, afterCode, afterVer, deviations } = currentDeviationData;
    const filename = `BOM_Deviation_${beforeCode}_${beforeVer || 'Std'}_vs_${afterCode}_${afterVer || 'Std'}.csv`;

    let sl = 1;
    const exportRows = deviations.map(d => ({
      "SL": sl++,
      "Change Type": d.type,
      "RM Group": (RM_GROUP_CONFIG[d.rmGroup] ? RM_GROUP_CONFIG[d.rmGroup].label : d.rmGroup),
      "RM Code": d.rmCode,
      "RM Name": d.rmName,
      "Major Category": d.majorCategory,
      "Minor Category": d.minorCategory,
      "UOM": d.uom,
      "Before Qty": d.beforeQty !== null ? d.beforeQty : 0,
      "After Qty": d.afterQty !== null ? d.afterQty : 0,
      "Delta Qty": d.deltaQty,
      "Unit Price (BDT)": d.price,
      "Cost Impact (BDT)": d.costImpact
    }));

    const csv = Papa.unparse(exportRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
  }

  function exportSingleExcel() {
    if (!currentBomData || !currentBomData.Components) return;
    const filename = `BOM_${selectedItem.ItemCode}_${selectedItem.Version || 'Std'}.xlsx`;
    const rows = currentBomData.Components.map(c => ({
      "SL": c.SL, "Major Category": c.MajorCategory, "Minor Category": c.MinorCategory,
      "RM Code": c.RmCode, "RM Name": c.RmName, "UOM": c.UOM,
      "BOM Qty": c.Qty, "Price": c.Price, "Value": c.Value
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "BOM Components");
    XLSX.writeFile(wb, filename);
  }

  function exportSingleCsv() {
    if (!currentBomData || !currentBomData.Components) return;
    const filename = `BOM_${selectedItem.ItemCode}_${selectedItem.Version || 'Std'}.csv`;
    const rows = currentBomData.Components.map(c => ({
      "SL": c.SL, "Major Category": c.MajorCategory, "Minor Category": c.MinorCategory,
      "RM Code": c.RmCode, "RM Name": c.RmName, "UOM": c.UOM,
      "BOM Qty": c.Qty, "Price": c.Price, "Value": c.Value
    }));
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
  }

  // -------------------------------------------------------------
  // -------------------------------------------------------------
  // MODULE: RM WHERE-USED FINDER (RAC / CAC / CHILLER)
  // -------------------------------------------------------------

  const WU_TON_MAP = {
    '09': '0.75 Ton (9K)',
    '12': '1.0 Ton (12K)',
    '15': '1.5 Ton (18K)',
    '18': '1.5 Ton (18K)',
    '20': '2.0 Ton (24K)',
    '24': '2.0 Ton (24K)',
    '27': '2.25 Ton (27K)',
    '30': '2.5 Ton (30K)',
    '36': '3.0 Ton (36K)',
    '42': '3.5 Ton (42K)',
    '48': '4.0 Ton (48K)',
    '60': '5.0 Ton (60K)'
  };

  function deduceProductSize(name) {
    if (!name) return '-';
    const m = String(name).toUpperCase();

    // 1. Dual TR / K range e.g. 1.5TR/2TR, 30K/36K
    const mKRange = m.match(/(\d{2,3})K\s*\/\s*(\d{2,3})K/);
    if (mKRange) {
      const k1 = parseInt(mKRange[1], 10), k2 = parseInt(mKRange[2], 10);
      return `${k1}K/${k2}K (${Math.round(k1 / 1.2) / 10}-${Math.round(k2 / 1.2) / 10} Ton)`;
    }

    const mTrRange = m.match(/(\d+(?:\.\d+)?)\s*TR\s*\/\s*(\d+(?:\.\d+)?)\s*TR\b/);
    if (mTrRange) {
      return `${mTrRange[1]} - ${mTrRange[2]} Ton`;
    }

    // 2. Direct Ton / TR with optional BTU rating in model
    // e.g. 153K Condenser(12.8 Ton), (8 Ton), 16 Ton, 25.6 Ton, 1.5 Ton
    const mTon = m.match(/(\d+(?:\.\d+)?)\s*(?:TON|TR)\b/);
    const mK = m.match(/(?:^|[\s/_\-\(])(\d{2,3})K\b/);
    if (mTon && mK) {
      const val = parseFloat(mTon[1]);
      return `${mK[1]}K (${val} Ton)`;
    } else if (mTon) {
      const val = parseFloat(mTon[1]);
      const tonToK = { 0.75: '9K', 1: '12K', 1.5: '18K', 2: '24K', 2.5: '30K', 3: '36K', 3.5: '42K', 4: '48K', 5: '60K' };
      if (tonToK[val]) return `${val} Ton (${tonToK[val]})`;
      return `${val} Ton`;
    } else if (mK) {
      const kVal = parseInt(mK[1], 10);
      const approxTon = Math.round((kVal / 12) * 10) / 10;
      return `${kVal}K (${approxTon} Ton)`;
    }

    // 3. VRF kW rating or WCM/WCI 112, 140, 160, 280, etc.
    const mKw = m.match(/\b(\d+(?:\.\d+)?)\s*KW\b/);
    if (mKw) return `${mKw[1]} kW`;

    const mVrf = m.match(/WC[MI](\d{2,3})[A-Z]/);
    if (mVrf) {
      const vrfVal = parseInt(mVrf[1], 10);
      const kwVal = vrfVal > 20 ? (vrfVal / 10) : vrfVal;
      const approxTon = Math.round((kwVal / 3.517) * 10) / 10;
      return `${kwVal} kW (${approxTon} Ton)`;
    }

    // 4. HP match e.g. 10HP, 16HP, 20HP, 24HP, 26HP, 28HP, 30HP
    const mHp = m.match(/\b(\d+(?:\.\d+)?)\s*HP\b/);
    if (mHp) return `${mHp[1]} HP`;

    // 5. Model code patterns (Walton, Marcel, ACC, ITEL, Kelvinator, Rangs):
    // e.g.: -12J, -18M, -24H, -24C, -18F, -12A, -60Z, -48CD, -48N3, -24V1, -60V1, BEW-DC18KRNV, SAFE-ST18KR, RAC-20INVSH, SSN12AJB2
    const mCode = m.match(/(?:^|[\s\-_/A-Z])(09|12|15|18|20|24|27|30|36|42|48|60)(?:K|KR|INV|[A-Z]{1,3}[0-9]*)/);
    if (mCode && WU_TON_MAP[mCode[1]]) {
      return WU_TON_MAP[mCode[1]];
    }

    // 6. Walton Chassis indicators
    if (m.includes('J ODU') || m.includes('ODU J') || m.includes('A IDU')) return '1.0 Ton (12K)';
    if (m.includes('M ODU') || m.includes('ODU M') || m.includes('B IDU')) return '1.5 Ton (18K)';
    if (m.includes('H ODU') || m.includes('ODU H') || m.includes('H MFC') || m.includes('H OUTDOOR') || m.includes('C IDU')) return '2.0 Ton (24K)';

    return '-';
  }

  function getWhereUsedData() {
    if (typeof RM_WHERE_USED_DATA !== 'undefined' && RM_WHERE_USED_DATA) return RM_WHERE_USED_DATA;
    if (typeof window !== 'undefined' && window.RM_WHERE_USED_DATA) return window.RM_WHERE_USED_DATA;
    try {
      if (typeof window !== 'undefined' && window.parent && window.parent !== window && window.parent.RM_WHERE_USED_DATA) {
        window.RM_WHERE_USED_DATA = window.parent.RM_WHERE_USED_DATA;
        return window.RM_WHERE_USED_DATA;
      }
    } catch (e) { }
    return null;
  }

  let whereUsedLoadPromise = null;

  function ensureWhereUsedDataReadyAsync(timeoutMs = 20000) {
    const existing = getWhereUsedData();
    if (existing) {
      if (whereUsedLoadingNotice) whereUsedLoadingNotice.style.display = 'none';
      return Promise.resolve(existing);
    }

    if (!whereUsedLoadPromise) {
      whereUsedLoadPromise = new Promise(resolve => {
        if (whereUsedLoadingNotice) whereUsedLoadingNotice.style.display = 'block';

        let script = document.querySelector('script[src*="rm_where_used_data.js"]');
        if (!script) {
          script = document.createElement('script');
          script.src = 'rm_where_used_data.js?v=20261207_06';
          document.head.appendChild(script);
        }

        let settled = false;
        const finish = (val) => {
          if (settled) return;
          settled = true;
          clearInterval(checkInterval);
          clearTimeout(timer);
          if (val && whereUsedLoadingNotice) whereUsedLoadingNotice.style.display = 'none';
          if (!val) whereUsedLoadPromise = null;
          resolve(val);
        };

        const checkInterval = setInterval(() => {
          const d = getWhereUsedData();
          if (d) finish(d);
        }, 50);

        const timer = setTimeout(() => {
          finish(getWhereUsedData());
        }, timeoutMs);

        script.addEventListener('error', () => {
          if (whereUsedLoadingNotice) {
            whereUsedLoadingNotice.innerHTML = `
              <div style="color: #dc2626; font-weight: 700; font-size: 14px;">⚠️ Failed to load rm_where_used_data.js</div>
              <div style="font-size: 12px; color: #64748b; margin-top: 4px;">Please ensure the file exists in workspace.</div>
            `;
          }
          finish(null);
        }, { once: true });
      });
    }

    return whereUsedLoadPromise;
  }

  function ensureWhereUsedDataReady(callback) {
    ensureWhereUsedDataReadyAsync(20000).then(data => {
      if (data && callback) callback(data);
    });
  }
  window.ensureWhereUsedDataReady = ensureWhereUsedDataReady;
  window.ensureWhereUsedDataReadyAsync = ensureWhereUsedDataReadyAsync;

  let wuRmSuggestDebounceTimer = null;
  let wuRmSuggestActiveIndex = -1;
  let wuRmCurrentSuggestions = [];

  function searchRmByName(query, limit = 30) {
    const data = getWhereUsedData();
    if (!data || !data.meta) return [];
    const q = (query || '').trim().toLowerCase();
    if (!q) return [];

    const qTokens = q.split(/\s+/).filter(Boolean);
    const matches = [];

    for (const [code, meta] of Object.entries(data.meta)) {
      const name = (meta[0] || '').toLowerCase();
      // Token match: check if every token exists in name or code
      const allTokensMatch = qTokens.every(tok => name.includes(tok) || code.includes(tok));
      if (allTokensMatch) {
        const usages = (data.usages && data.usages[code]) ? data.usages[code].length : 0;
        matches.push({
          code,
          name: meta[0],
          uom: meta[1],
          price: parseFloat(meta[2]) || 0,
          usages
        });
        if (matches.length >= 120) break;
      }
    }

    // Sort by: exact start with query, then by usages count descending
    matches.sort((a, b) => {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      const aStarts = aName.startsWith(q) || a.code === q ? 1 : 0;
      const bStarts = bName.startsWith(q) || b.code === q ? 1 : 0;
      if (aStarts !== bStarts) return bStarts - aStarts;
      return b.usages - a.usages;
    });

    return matches.slice(0, limit);
  }

  function renderRmSuggestions(matches) {
    if (!whereUsedRmSuggestDropdown) return;
    wuRmCurrentSuggestions = matches || [];
    wuRmSuggestActiveIndex = -1;

    if (!matches || matches.length === 0) {
      whereUsedRmSuggestDropdown.style.display = 'none';
      if (wuRmNameMatchBadge) wuRmNameMatchBadge.style.display = 'none';
      return;
    }

    if (wuRmNameMatchBadge) {
      wuRmNameMatchBadge.textContent = `${matches.length} matches`;
      wuRmNameMatchBadge.style.display = 'inline';
    }

    let html = '';
    matches.forEach((item, idx) => {
      html += `
        <div class="rm-suggest-item" data-index="${idx}" data-code="${escapeHtml(item.code)}">
          <span class="rm-suggest-code">${escapeHtml(item.code)}</span>
          <span class="rm-suggest-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
          <div class="rm-suggest-meta">
            <span class="rm-suggest-pill">${escapeHtml(item.uom)}</span>
            <span class="rm-suggest-pill" style="color: #0369a1; font-weight: 700;">&#2547;${formatNum(item.price, 2)}</span>
            <span class="rm-suggest-pill" style="background: #f0fdf4; color: #15803d; font-weight: 700;">${item.usages} models</span>
          </div>
        </div>
      `;
    });

    whereUsedRmSuggestDropdown.innerHTML = html;
    whereUsedRmSuggestDropdown.style.display = 'block';

    whereUsedRmSuggestDropdown.querySelectorAll('.rm-suggest-item').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.getAttribute('data-index'), 10);
        selectRmSuggestion(idx);
      });
    });
  }

  function selectRmSuggestionItem(item) {
    if (!item) return;
    if (whereUsedRmCode) whereUsedRmCode.value = item.code;
    if (whereUsedRmNameInput) whereUsedRmNameInput.value = item.name;
    if (btnClearWhereUsedRm) btnClearWhereUsedRm.style.display = 'block';
    if (btnClearWhereUsedRmName) btnClearWhereUsedRmName.style.display = 'block';
    if (whereUsedRmSuggestDropdown) whereUsedRmSuggestDropdown.style.display = 'none';
    if (wuRmNameMatchBadge) wuRmNameMatchBadge.style.display = 'none';
    runWhereUsedSearch(item.code);
  }

  function selectRmSuggestion(index) {
    if (!wuRmCurrentSuggestions || !wuRmCurrentSuggestions[index]) return;
    selectRmSuggestionItem(wuRmCurrentSuggestions[index]);
  }

  function handleRmNameInput() {
    if (!whereUsedRmNameInput) return;
    const val = whereUsedRmNameInput.value.trim();
    if (btnClearWhereUsedRmName) {
      btnClearWhereUsedRmName.style.display = val ? 'block' : 'none';
    }

    if (!val) {
      if (whereUsedRmSuggestDropdown) whereUsedRmSuggestDropdown.style.display = 'none';
      if (wuRmNameMatchBadge) wuRmNameMatchBadge.style.display = 'none';
      return;
    }

    ensureWhereUsedDataReady(() => {
      clearTimeout(wuRmSuggestDebounceTimer);
      wuRmSuggestDebounceTimer = setTimeout(() => {
        const matches = searchRmByName(val, 30);
        renderRmSuggestions(matches);
      }, 120);
    });
  }

  function executeWhereUsedFromInputs() {
    const code = whereUsedRmCode ? whereUsedRmCode.value.trim() : '';
    if (code) {
      runWhereUsedSearch(code);
      return;
    }
    const nameVal = whereUsedRmNameInput ? whereUsedRmNameInput.value.trim() : '';
    if (nameVal) {
      ensureWhereUsedDataReady(() => {
        const matches = searchRmByName(nameVal, 5);
        if (matches.length > 0) {
          wuRmCurrentSuggestions = matches;
          selectRmSuggestionItem(matches[0]);
        } else {
          alert(`No raw material found matching "${nameVal}". Please try another keyword.`);
        }
      });
    }
  }

  function runWhereUsedSearch(targetCode) {
    const rawCode = targetCode || (whereUsedRmCode ? whereUsedRmCode.value : '');
    const code = String(rawCode).trim();

    if (!code) {
      if (whereUsedEmptyPrompt) whereUsedEmptyPrompt.style.display = 'block';
      if (whereUsedResultsSection) whereUsedResultsSection.style.display = 'none';
      return;
    }

    whereUsedActiveRm = code;
    if (whereUsedRmCode) whereUsedRmCode.value = code;
    if (btnClearWhereUsedRm) btnClearWhereUsedRm.style.display = 'block';

    wuFilterUnit = 'ALL';
    wuFilterCoil = 'ALL';
    wuFilterTon = 'ALL';
    if (wuTableSearchInput) wuTableSearchInput.value = '';

    ensureWhereUsedDataReady(() => {
      const data = getWhereUsedData();
      if (!data) return;

      const meta = data.meta ? data.meta[code] : null;
      const allUsages = (data.usages && data.usages[code]) ? data.usages[code] : [];

      if (!meta && allUsages.length === 0) {
        if (whereUsedEmptyPrompt) {
          whereUsedEmptyPrompt.style.display = 'block';
          whereUsedEmptyPrompt.innerHTML = `
            <div style="font-size: 40px; margin-bottom: 12px;">⚠️</div>
            <div style="font-size: 16px; font-weight: 700; color: #b91c1c; margin-bottom: 6px;">RM Code "${escapeHtml(code)}" Not Found</div>
            <div style="font-size: 13px; color: #64748b; max-width: 500px; margin: 0 auto 14px;">
              No BOM records currently utilize Raw Material Item Code <strong>${escapeHtml(code)}</strong> across active RAC, CAC, or Chiller models.
            </div>
            <button type="button" class="btn" onclick="document.querySelector('.wu-sample-btn[data-rm=\\'113039\\']').click()"
                    style="padding: 8px 16px; font-size: 12.5px; background: #0284c7; color: white; border: none; border-radius: 6px; cursor: pointer;">
              ⚡ Try Sample 113039 (Heat Shrink)
            </button>
          `;
        }
        if (whereUsedResultsSection) whereUsedResultsSection.style.display = 'none';
        return;
      }

      // Populate Header Card (EBS layout matching media_1789451453162.png)
      const rmName = meta ? meta[0] : (allUsages[0] ? allUsages[0][9] : 'Unknown');
      const uom = meta ? meta[1] : (allUsages[0] ? allUsages[0][5] : 'PCS');
      const unitPrice = meta ? parseFloat(meta[2]) : (allUsages[0] ? parseFloat(allUsages[0][10]) : 0);

      if (wuHeaderRmCode) wuHeaderRmCode.textContent = code;
      if (wuHeaderRmName) wuHeaderRmName.textContent = rmName;
      if (wuHeaderUom) wuHeaderUom.textContent = uom;
      if (wuHeaderUnitPrice) wuHeaderUnitPrice.textContent = formatNum(unitPrice, 4);

      if (whereUsedRmNameInput) whereUsedRmNameInput.value = rmName;
      if (btnClearWhereUsedRmName) btnClearWhereUsedRmName.style.display = 'block';
      if (whereUsedRmSuggestDropdown) whereUsedRmSuggestDropdown.style.display = 'none';
      if (wuRmNameMatchBadge) wuRmNameMatchBadge.style.display = 'none';

      // Filter by Org & Product Type
      applyWhereUsedFilters();

      if (whereUsedEmptyPrompt) whereUsedEmptyPrompt.style.display = 'none';
      if (whereUsedResultsSection) whereUsedResultsSection.style.display = 'block';
    });
  }

  function classifyWhereUsedRow(r) {
    if (!r) return { unit: 'Indoor', isMicrochannel: false, coil: 'Tube & Fin', tonKey: '-', tonNum: 999 };
    const org = r[0] || '';
    const pType = r[1] || '';
    const pSize = (r[2] && r[2] !== '-') ? r[2] : deduceProductSize(r[4]);
    const pCode = r[3] || '';
    const pModel = r[4] || '';
    const ver = r[6] || '';
    const subInv = r[7] || '';
    const loc = r[8] || '';

    const comb = `${pModel} ${ver} ${subInv} ${loc}`.toLowerCase();

    // 1. Unit Type: Indoor vs Outdoor
    let unit = 'Indoor';
    if (/\b(outdoor|odu|condenser|condensor)\b/i.test(comb)) {
      unit = 'Outdoor';
    } else if (/\b(indoor|lndoor|idu|evaporator|cassette|ceiling)\b/i.test(comb) || comb.includes('cooling')) {
      unit = 'Indoor';
    }

    // 2. Microchannel vs Tube & Fin
    // In Walton AC manufacturing, MFC = Microchannel Condenser / Heat Exchanger
    const isMicrochannel = /\b(mfc|mchx|micro-?channel)\b/i.test(comb) || comb.includes('hx micro') || comb.includes('micron');
    const coil = isMicrochannel ? 'Microchannel' : 'Tube & Fin';

    // 3. Ton Capacity
    const sizeStr = (pSize && pSize !== '-') ? pSize : pModel;
    let tonKey = '-';
    let tonNum = 999;

    const mTon = sizeStr.match(/(\d+(?:\.\d+)?)\s*(?:Ton|TR)\b/i);
    if (mTon) {
      const val = parseFloat(mTon[1]);
      tonNum = val;
      tonKey = (val < 10 && val % 1 === 0) ? `${val.toFixed(1)} Ton` : `${val} Ton`;
    } else {
      const mK = sizeStr.match(/(?:^|[\s/_\-\(])(09|12|15|18|20|24|27|30|36|42|48|60)K\b/i);
      if (mK) {
        const kMap = {
          '09': { key: '0.75 Ton', num: 0.75 },
          '12': { key: '1.0 Ton', num: 1.0 },
          '15': { key: '1.25 Ton', num: 1.25 },
          '18': { key: '1.5 Ton', num: 1.5 },
          '20': { key: '1.7 Ton', num: 1.7 },
          '24': { key: '2.0 Ton', num: 2.0 },
          '27': { key: '2.25 Ton', num: 2.25 },
          '30': { key: '2.5 Ton', num: 2.5 },
          '36': { key: '3.0 Ton', num: 3.0 },
          '42': { key: '3.5 Ton', num: 3.5 },
          '48': { key: '4.0 Ton', num: 4.0 },
          '60': { key: '5.0 Ton', num: 5.0 }
        };
        const mapped = kMap[mK[1].padStart(2, '0')];
        if (mapped) {
          tonKey = mapped.key;
          tonNum = mapped.num;
        } else {
          tonKey = `${mK[1]}K`;
          tonNum = parseInt(mK[1], 10);
        }
      } else {
        const mHp = sizeStr.match(/\b(\d+(?:\.\d+)?)\s*HP\b/i);
        if (mHp) {
          tonKey = `${mHp[1]} HP`;
          tonNum = parseFloat(mHp[1]) * 0.8;
        } else {
          const mKw = sizeStr.match(/\b(\d+(?:\.\d+)?)\s*kW\b/i);
          if (mKw) {
            tonKey = `${mKw[1]} kW`;
            tonNum = parseFloat(mKw[1]) / 3.517;
          }
        }
      }
    }

    return { unit, isMicrochannel, coil, tonKey, tonNum };
  }

  function renderWhereUsedQuickFilterBar() {
    if (!wuQuickFilterBar) return;
    if (!whereUsedCurrentRows || whereUsedCurrentRows.length === 0) {
      wuQuickFilterBar.innerHTML = '';
      wuQuickFilterBar.style.display = 'none';
      return;
    }

    // Calculate counts across current rows (respecting current Org & Product Type)
    let countIndoor = 0;
    let countOutdoor = 0;
    let countMicrochannel = 0;
    let countTubeFin = 0;
    const tonMap = {};

    whereUsedCurrentRows.forEach(r => {
      const meta = classifyWhereUsedRow(r);
      if (meta.unit === 'Outdoor') {
        countOutdoor++;
      } else {
        countIndoor++;
      }

      if (meta.isMicrochannel) {
        countMicrochannel++;
      } else {
        countTubeFin++;
      }

      if (meta.tonKey && meta.tonKey !== '-') {
        if (!tonMap[meta.tonKey]) {
          tonMap[meta.tonKey] = { key: meta.tonKey, count: 0, num: meta.tonNum };
        }
        tonMap[meta.tonKey].count++;
      }
    });

    // Sort tons by capacity ascending
    const sortedTons = Object.values(tonMap).sort((a, b) => a.num - b.num);

    const total = whereUsedCurrentRows.length;
    const isAnyFilterActive = (wuFilterUnit !== 'ALL' || wuFilterCoil !== 'ALL' || wuFilterTon !== 'ALL');

    let html = `
      <div class="wu-qf-header">
        <div class="wu-qf-header-title">
          <span style="font-size: 14px;">⚡</span>
          <span>Smart Auto-Suggestion Filters:</span>
          <span class="wu-qf-header-hint">(Click any button to filter instantly)</span>
        </div>
        ${isAnyFilterActive ? `
          <button type="button" class="wu-qf-reset-btn" id="btnResetWuQuickFilters" title="Clear all active quick filters">
            <span>✕</span> Reset Suggestions
          </button>
        ` : ''}
      </div>

      <!-- ROW 1: UNIT TYPE (INDOOR / OUTDOOR) -->
      <div class="wu-qf-row">
        <span class="wu-qf-label"><span>🏢</span> Unit Type:</span>
        <button type="button" class="wu-qf-btn btn-all ${wuFilterUnit === 'ALL' ? 'active' : ''}" data-type="unit" data-val="ALL" title="Show all unit types">
          All Units <span class="wu-qf-count">${total}</span>
        </button>
        <button type="button" class="wu-qf-btn btn-unit-indoor ${wuFilterUnit === 'INDOOR' ? 'active' : ''}" data-type="unit" data-val="INDOOR" title="Filter to Indoor Units (IDU / Evaporator)">
          🏠 Indoor <span class="wu-qf-count">${countIndoor}</span>
        </button>
        <button type="button" class="wu-qf-btn btn-unit-outdoor ${wuFilterUnit === 'OUTDOOR' ? 'active' : ''}" data-type="unit" data-val="OUTDOOR" title="Filter to Outdoor Units (ODU / Condenser)">
          🌳 Outdoor <span class="wu-qf-count">${countOutdoor}</span>
        </button>
      </div>

      <!-- ROW 2: COIL / HEAT EXCHANGER (MICROCHANNEL) -->
      <div class="wu-qf-row">
        <span class="wu-qf-label"><span>🔄</span> Coil Type:</span>
        <button type="button" class="wu-qf-btn btn-all ${wuFilterCoil === 'ALL' ? 'active' : ''}" data-type="coil" data-val="ALL" title="Show all coil designs">
          All Coils <span class="wu-qf-count">${total}</span>
        </button>
        <button type="button" class="wu-qf-btn btn-coil-mc ${wuFilterCoil === 'MICROCHANNEL' ? 'active' : ''}" data-type="coil" data-val="MICROCHANNEL" title="Filter to Microchannel models (MFC / Parallel Flow)">
          ⚡ Microchannel <span class="wu-qf-count">${countMicrochannel}</span>
        </button>
        <button type="button" class="wu-qf-btn btn-coil-tf ${wuFilterCoil === 'TUBE_FIN' ? 'active' : ''}" data-type="coil" data-val="TUBE_FIN" title="Filter to Tube & Fin conventional copper coil models">
          🌀 Tube & Fin <span class="wu-qf-count">${countTubeFin}</span>
        </button>
      </div>
    `;

    // ROW 3: CAPACITY / TON
    if (sortedTons.length > 0) {
      html += `
        <div class="wu-qf-row">
          <span class="wu-qf-label"><span>❄️</span> Capacity (Ton):</span>
          <button type="button" class="wu-qf-btn btn-all ${wuFilterTon === 'ALL' ? 'active' : ''}" data-type="ton" data-val="ALL" title="Show all sizes">
            All Tons <span class="wu-qf-count">${total}</span>
          </button>
      `;
      sortedTons.forEach(t => {
        const isActive = (wuFilterTon === t.key);
        html += `
          <button type="button" class="wu-qf-btn btn-ton ${isActive ? 'active' : ''}" data-type="ton" data-val="${escapeHtml(t.key)}" title="Filter to ${escapeHtml(t.key)} models">
            ${escapeHtml(t.key)} <span class="wu-qf-count">${t.count}</span>
          </button>
        `;
      });
      html += `</div>`;
    }

    wuQuickFilterBar.innerHTML = html;
    wuQuickFilterBar.style.display = 'flex';

    // Event handlers for quick filter buttons
    wuQuickFilterBar.querySelectorAll('.wu-qf-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.getAttribute('data-type');
        const val = btn.getAttribute('data-val');

        if (type === 'unit') {
          wuFilterUnit = (wuFilterUnit === val && val !== 'ALL') ? 'ALL' : val;
        } else if (type === 'coil') {
          wuFilterCoil = (wuFilterCoil === val && val !== 'ALL') ? 'ALL' : val;
        } else if (type === 'ton') {
          wuFilterTon = (wuFilterTon === val && val !== 'ALL') ? 'ALL' : val;
        }

        whereUsedCurrentPage = 1;
        filterAndRenderWhereUsedTable();
        renderWhereUsedQuickFilterBar();
      });
    });

    const resetBtn = document.getElementById('btnResetWuQuickFilters');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        wuFilterUnit = 'ALL';
        wuFilterCoil = 'ALL';
        wuFilterTon = 'ALL';
        whereUsedCurrentPage = 1;
        filterAndRenderWhereUsedTable();
        renderWhereUsedQuickFilterBar();
      });
    }
  }

  function applyWhereUsedFilters() {
    const data = getWhereUsedData();
    if (!data || !whereUsedActiveRm) return;

    const allUsages = (data.usages && data.usages[whereUsedActiveRm]) ? data.usages[whereUsedActiveRm] : [];
    const selectedOrg = whereUsedOrgFilter ? whereUsedOrgFilter.value : 'ALL';
    const selectedType = whereUsedTypeFilter ? whereUsedTypeFilter.value : 'ALL';

    // Calculate global stats across all usages of this RM
    let racCount = 0;
    let cacCount = 0;
    let chillerCount = 0;
    let totalBOMValue = 0;

    allUsages.forEach(u => {
      const org = u[0];
      const model = u[4] || '';
      const isChiller = org === 'Chiller' || model.toLowerCase().includes('chiller');
      if (isChiller) chillerCount++;
      else if (org === 'RAC') racCount++;
      else if (org === 'CAC') cacCount++;
      totalBOMValue += (parseFloat(u[11]) || 0);
    });

    if (wuHeaderTotalCount) wuHeaderTotalCount.textContent = allUsages.length;
    if (wuHeaderRacCount) wuHeaderRacCount.textContent = racCount;
    if (wuHeaderCacCount) wuHeaderCacCount.textContent = cacCount;
    if (wuHeaderChillerCount) wuHeaderChillerCount.textContent = chillerCount;
    if (wuHeaderTotalValue) wuHeaderTotalValue.textContent = formatNum(totalBOMValue, 2);

    // Filter rows by Org & Product Type
    whereUsedCurrentRows = allUsages.filter(u => {
      const org = u[0];
      const type = u[1];
      const model = u[4] || '';
      const isChiller = org === 'Chiller' || model.toLowerCase().includes('chiller');

      // Org filter
      if (selectedOrg === 'RAC' && (org !== 'RAC' || isChiller)) return false;
      if (selectedOrg === 'CAC' && (org !== 'CAC' || isChiller)) return false;
      if (selectedOrg === 'Chiller' && !isChiller) return false;

      // Type filter
      if (selectedType !== 'ALL' && type !== selectedType) return false;

      return true;
    });

    whereUsedCurrentPage = 1;
    renderWhereUsedQuickFilterBar();
    filterAndRenderWhereUsedTable();
  }

  function filterAndRenderWhereUsedTable() {
    const filterText = (wuTableSearchInput ? wuTableSearchInput.value : '').toLowerCase().trim();

    whereUsedFilteredRows = whereUsedCurrentRows.filter(r => {
      const meta = classifyWhereUsedRow(r);

      // 1. Unit filter
      if (wuFilterUnit === 'INDOOR' && meta.unit !== 'Indoor') return false;
      if (wuFilterUnit === 'OUTDOOR' && meta.unit !== 'Outdoor') return false;

      // 2. Coil filter
      if (wuFilterCoil === 'MICROCHANNEL' && !meta.isMicrochannel) return false;
      if (wuFilterCoil === 'TUBE_FIN' && meta.isMicrochannel) return false;

      // 3. Ton filter
      if (wuFilterTon !== 'ALL' && meta.tonKey !== wuFilterTon) return false;

      // 4. Search text filter
      if (filterText) {
        const rowSize = (r[2] && r[2] !== '-') ? r[2] : deduceProductSize(r[4]);
        const matchText = (r[0] && r[0].toLowerCase().includes(filterText)) ||
          (r[1] && r[1].toLowerCase().includes(filterText)) ||
          (rowSize && String(rowSize).toLowerCase().includes(filterText)) ||
          (r[3] && String(r[3]).toLowerCase().includes(filterText)) ||
          (r[4] && r[4].toLowerCase().includes(filterText)) ||
          (r[6] && r[6].toLowerCase().includes(filterText)) ||
          (r[7] && r[7].toLowerCase().includes(filterText)) ||
          (r[8] && r[8].toLowerCase().includes(filterText)) ||
          (meta.unit.toLowerCase().includes(filterText)) ||
          (meta.coil.toLowerCase().includes(filterText)) ||
          (meta.tonKey.toLowerCase().includes(filterText));
        if (!matchText) return false;
      }

      return true;
    });

    const isFiltered = (whereUsedFilteredRows.length !== whereUsedCurrentRows.length) || (wuFilterUnit !== 'ALL' || wuFilterCoil !== 'ALL' || wuFilterTon !== 'ALL' || !!filterText);
    if (wuFilteredNote) {
      if (isFiltered) {
        wuFilteredNote.style.display = 'inline';
        if (wuRawTotal) wuRawTotal.textContent = whereUsedCurrentRows.length;
      } else {
        wuFilteredNote.style.display = 'none';
      }
    }

    renderWhereUsedTablePage();
  }

  function renderWhereUsedTablePage() {
    if (!whereUsedTableBody) return;

    const total = whereUsedFilteredRows.length;
    const size = parseInt(wuPageSizeSelect ? wuPageSizeSelect.value : '25', 10);
    const isAll = size === -1;

    let totalPages = isAll ? 1 : Math.ceil(total / size);
    if (totalPages < 1) totalPages = 1;
    if (whereUsedCurrentPage > totalPages) whereUsedCurrentPage = totalPages;
    if (whereUsedCurrentPage < 1) whereUsedCurrentPage = 1;

    const startIdx = isAll ? 0 : (whereUsedCurrentPage - 1) * size;
    const endIdx = isAll ? total : Math.min(startIdx + size, total);
    const pageRows = whereUsedFilteredRows.slice(startIdx, endIdx);

    if (pageRows.length === 0) {
      whereUsedTableBody.innerHTML = `
        <tr>
          <td colspan="15" style="text-align: center; padding: 36px 12px; color: #64748b;">
            <div style="font-size: 24px; margin-bottom: 6px;">🔍</div>
            <div style="font-weight: 700; font-size: 14px; color: #334155;">No matching BOM models found</div>
            <div style="font-size: 12px; margin-top: 4px;">Try changing the quick suggestion buttons, search filter, or organization dropdown.</div>
          </td>
        </tr>
      `;
      if (wuPageStart) wuPageStart.textContent = '0';
      if (wuPageEnd) wuPageEnd.textContent = '0';
      if (wuPageTotal) wuPageTotal.textContent = total;
      if (wuFootPageQty) wuFootPageQty.textContent = '0';
      if (wuFootPageValue) wuFootPageValue.textContent = '৳0.00';
      renderWhereUsedPagination(0, 1);
      return;
    }

    let pageSumQty = 0;
    let pageSumValue = 0;

    let html = '';
    for (let i = 0; i < pageRows.length; i++) {
      const r = pageRows[i];
      const sl = startIdx + i + 1;
      const org = r[0];
      const pType = r[1];
      const pModel = r[4];
      const pSize = (r[2] && r[2] !== '-') ? r[2] : deduceProductSize(pModel);
      const pCode = r[3];
      const uom = r[5];
      const ver = r[6];
      const subInv = r[7];
      const loc = r[8];
      const qty = parseFloat(r[9]) || 0;
      const price = parseFloat(r[10]) || 0;
      const val = parseFloat(r[11]) || 0;

      pageSumQty += qty;
      pageSumValue += val;

      const orgBadgeClass = org === 'RAC' ? 'badge-org-rac' : (org === 'CAC' ? 'badge-org-cac' : 'badge-org-chiller');
      const typeBadgeClass = pType === 'SEMI FINISHED' ? 'badge-type-sfg' : 'badge-type-fg';

      const meta = classifyWhereUsedRow(r);
      const unitBadge = meta.unit === 'Outdoor'
        ? `<span class="wu-tag wu-tag-odu" data-filter-type="unit" data-filter-val="OUTDOOR" title="Click to filter by Outdoor Unit">🌳 Outdoor</span>`
        : `<span class="wu-tag wu-tag-idu" data-filter-type="unit" data-filter-val="INDOOR" title="Click to filter by Indoor Unit">🏠 Indoor</span>`;
      const coilBadge = meta.isMicrochannel
        ? `<span class="wu-tag wu-tag-mc" data-filter-type="coil" data-filter-val="MICROCHANNEL" title="Click to filter by Microchannel (MFC)">⚡ Microchannel</span>`
        : (meta.unit === 'Outdoor' ? `<span class="wu-tag wu-tag-tf" data-filter-type="coil" data-filter-val="TUBE_FIN" title="Click to filter by Tube & Fin">🌀 Tube & Fin</span>` : '');

      html += `
        <tr>
          <td style="text-align: center; color: #64748b; font-weight: 600; vertical-align: middle;">${sl}</td>
          <td style="text-align: center; vertical-align: middle;"><span class="${orgBadgeClass}">${escapeHtml(org)}</span></td>
          <td style="text-align: center; vertical-align: middle;"><span class="${typeBadgeClass}">${escapeHtml(pType)}</span></td>
          <td style="text-align: center; font-weight: 700; color: #0f172a; vertical-align: middle;">${escapeHtml(pSize || '-')}</td>
          <td style="text-align: center; vertical-align: middle;">
            <a class="ebs-link wu-open-model-link" data-code="${escapeHtml(pCode)}" data-ver="${escapeHtml(ver)}" title="Click to open full BOM in Single BOM Explorer">
              ${escapeHtml(pCode)}
            </a>
          </td>
          <td class="td-left cell-model" style="text-align: left; font-weight: 500; min-width: 260px; max-width: 440px; vertical-align: middle; white-space: normal; word-break: break-word; overflow-wrap: break-word;" title="${escapeHtml(pModel)}">
            <div style="font-weight: 600; line-height: 1.35; white-space: normal; word-break: break-word; overflow-wrap: break-word;">${escapeHtml(pModel)}</div>
            <div style="display: flex; gap: 4px; margin-top: 4px; flex-wrap: wrap; align-items: center;">
              ${unitBadge}
              ${coilBadge}
            </div>
          </td>
          <td class="cell-uom" style="width: 55px; min-width: 55px; max-width: 65px; text-align: center; color: #475569; vertical-align: middle; white-space: nowrap;">${escapeHtml(uom)}</td>
          <td style="text-align: center; font-family: monospace; font-weight: 700; color: #0284c7; vertical-align: middle;">${escapeHtml(ver || 'Standard')}</td>
          <td style="text-align: center; font-family: monospace; font-weight: 600; color: #475569; vertical-align: middle;">${escapeHtml(whereUsedActiveRm)}</td>
          <td class="td-left cell-rm-name" style="text-align: left; min-width: 180px; max-width: 320px; vertical-align: middle; white-space: normal; word-break: break-word; overflow-wrap: break-word;" title="${escapeHtml(wuHeaderRmName ? wuHeaderRmName.textContent : '')}">
            <div style="white-space: normal; word-break: break-word; overflow-wrap: break-word;">${escapeHtml(wuHeaderRmName ? wuHeaderRmName.textContent : '')}</div>
          </td>
          <td class="col-subinv" style="text-align: center; font-weight: 600; color: #334155; vertical-align: middle;">${escapeHtml(subInv || '-')}</td>
          <td class="col-location" style="text-align: center; font-weight: 600; color: #334155; vertical-align: middle;">${escapeHtml(loc || '-')}</td>
          <td class="num-cell" style="text-align: center; font-weight: 700; vertical-align: middle;">${formatNum(qty, 4)}</td>
          <td class="num-cell dev-price" style="text-align: center; font-family: monospace; font-weight: 600; vertical-align: middle;">${formatNum(price, 4)}</td>
          <td class="num-cell" style="text-align: center; font-family: monospace; font-weight: 700; color: #16a34a; vertical-align: middle;">&#2547;${formatNum(val, 4)}</td>
        </tr>
      `;
    }

    whereUsedTableBody.innerHTML = html;

    if (wuPageStart) wuPageStart.textContent = startIdx + 1;
    if (wuPageEnd) wuPageEnd.textContent = endIdx;
    if (wuPageTotal) wuPageTotal.textContent = total;
    if (wuFootPageQty) wuFootPageQty.textContent = formatNum(pageSumQty, 4);
    if (wuFootPageValue) wuFootPageValue.textContent = '\u09F3' + formatNum(pageSumValue, 2);

    renderWhereUsedPagination(total, totalPages);

    // Attach click handlers to open in Single BOM Explorer
    whereUsedTableBody.querySelectorAll('.wu-open-model-link').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const code = link.getAttribute('data-code');
        const ver = link.getAttribute('data-ver');
        openModelInSingleExplorer(code, ver);
      });
    });

    // Attach click handlers to inline badges for quick filtering
    whereUsedTableBody.querySelectorAll('.wu-tag').forEach(tag => {
      tag.addEventListener('click', (e) => {
        e.stopPropagation();
        const fType = tag.getAttribute('data-filter-type');
        const fVal = tag.getAttribute('data-filter-val');
        if (fType === 'unit') {
          wuFilterUnit = (wuFilterUnit === fVal) ? 'ALL' : fVal;
        } else if (fType === 'coil') {
          wuFilterCoil = (wuFilterCoil === fVal) ? 'ALL' : fVal;
        }
        whereUsedCurrentPage = 1;
        filterAndRenderWhereUsedTable();
        renderWhereUsedQuickFilterBar();
      });
    });
  }

  function renderWhereUsedPagination(total, totalPages) {
    if (!wuPaginationControls) return;

    if (totalPages <= 1) {
      wuPaginationControls.innerHTML = '';
      return;
    }

    let pButtons = '';

    // Previous Button
    pButtons += `
      <button type="button" class="btn-util" style="padding: 4px 8px;" ${whereUsedCurrentPage === 1 ? 'disabled' : ''} id="wuBtnPrev">
        ‹ Prev
      </button>
    `;

    // Page number buttons
    const maxButtons = 7;
    let startPage = Math.max(1, whereUsedCurrentPage - 3);
    let endPage = Math.min(totalPages, startPage + maxButtons - 1);
    if (endPage - startPage < maxButtons - 1) {
      startPage = Math.max(1, endPage - maxButtons + 1);
    }

    if (startPage > 1) {
      pButtons += `<button type="button" class="btn-util wu-page-btn" data-page="1" style="padding: 4px 8px;">1</button>`;
      if (startPage > 2) pButtons += `<span style="padding: 0 4px; color: #94a3b8;">...</span>`;
    }

    for (let p = startPage; p <= endPage; p++) {
      const isActive = p === whereUsedCurrentPage;
      pButtons += `
        <button type="button" class="btn-util wu-page-btn ${isActive ? 'active' : ''}" data-page="${p}"
                style="padding: 4px 10px; ${isActive ? 'background: #0284c7; color: white; border-color: #0284c7; font-weight: 700;' : ''}">
          ${p}
        </button>
      `;
    }

    if (endPage < totalPages) {
      if (endPage < totalPages - 1) pButtons += `<span style="padding: 0 4px; color: #94a3b8;">...</span>`;
      pButtons += `<button type="button" class="btn-util wu-page-btn" data-page="${totalPages}" style="padding: 4px 8px;">${totalPages}</button>`;
    }

    // Next Button
    pButtons += `
      <button type="button" class="btn-util" style="padding: 4px 8px;" ${whereUsedCurrentPage === totalPages ? 'disabled' : ''} id="wuBtnNext">
        Next ›
      </button>
    `;

    wuPaginationControls.innerHTML = pButtons;

    // Attach pagination clicks
    const prevBtn = wuPaginationControls.querySelector('#wuBtnPrev');
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (whereUsedCurrentPage > 1) {
          whereUsedCurrentPage--;
          renderWhereUsedTablePage();
        }
      });
    }

    const nextBtn = wuPaginationControls.querySelector('#wuBtnNext');
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (whereUsedCurrentPage < totalPages) {
          whereUsedCurrentPage++;
          renderWhereUsedTablePage();
        }
      });
    }

    wuPaginationControls.querySelectorAll('.wu-page-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        whereUsedCurrentPage = parseInt(btn.getAttribute('data-page'), 10);
        renderWhereUsedTablePage();
      });
    });
  }

  function openModelInSingleExplorer(code, ver) {
    if (!code) return;
    switchView('explorer');
    if (searchItemCode) {
      searchItemCode.value = code;
    }
    applyFilters();
    const match = filteredItems.find(it => it.ItemCode === code && (!ver || it.Version === ver));
    if (match) {
      selectItem(match);
    } else if (filteredItems.length > 0) {
      selectItem(filteredItems[0]);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  window.openModelInSingleExplorer = openModelInSingleExplorer;

  function exportWhereUsedToExcel() {
    if (!whereUsedFilteredRows || whereUsedFilteredRows.length === 0) {
      alert('No records available to export.');
      return;
    }

    const rmName = wuHeaderRmName ? wuHeaderRmName.textContent : '';
    const uom = wuHeaderUom ? wuHeaderUom.textContent : '';

    const exportData = [
      ['WALTON EBS - ITEM USED IN BOM REPORT'],
      [`RM Item Code: ${whereUsedActiveRm}`, `RM Name: ${rmName}`, `UOM: ${uom}`],
      [`Generated At: ${new Date().toLocaleString()}`, `Total Records: ${whereUsedFilteredRows.length}`],
      [],
      ['SL', 'Org', 'Product Type', 'Product Size', 'Product Code', 'Product Model', 'UOM', 'Version', 'RM Code', 'RM Name', 'Supply Sub-Inventory', 'Supply Location', 'Qty', 'Price (৳)', 'Value (৳)']
    ];

    whereUsedFilteredRows.forEach((r, idx) => {
      exportData.push([
        idx + 1,
        r[0], // Org
        r[1], // Product Type
        (r[2] && r[2] !== '-') ? r[2] : deduceProductSize(r[4]), // Product Size
        r[3], // Product Code
        r[4], // Product Model
        r[5], // UOM
        r[6], // Version
        whereUsedActiveRm, // RM Code
        rmName, // RM Name
        r[7], // Sub-Inventory
        r[8], // Location
        r[9], // Qty
        r[10], // Price
        r[11]  // Value
      ]);
    });

    if (typeof XLSX !== 'undefined') {
      const ws = XLSX.utils.aoa_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Item Used In BOM');
      const filename = `Walton_EBS_RM_Where_Used_${whereUsedActiveRm}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      XLSX.writeFile(wb, filename);
    } else {
      exportWhereUsedToCsv();
    }
  }

  function exportWhereUsedToCsv() {
    if (!whereUsedFilteredRows || whereUsedFilteredRows.length === 0) return;

    const rmName = wuHeaderRmName ? wuHeaderRmName.textContent : '';
    const headers = ['SL', 'Org', 'Product Type', 'Product Size', 'Product Code', 'Product Model', 'UOM', 'Version', 'RM Code', 'RM Name', 'Supply Sub-Inventory', 'Supply Location', 'Qty', 'Price (BDT)', 'Value (BDT)'];

    const rows = whereUsedFilteredRows.map((r, idx) => [
      idx + 1,
      r[0],
      r[1],
      (r[2] && r[2] !== '-') ? r[2] : deduceProductSize(r[4]),
      r[3],
      `"${(r[4] || '').replace(/"/g, '""')}"`,
      r[5],
      r[6],
      whereUsedActiveRm,
      `"${rmName.replace(/"/g, '""')}"`,
      r[7],
      r[8],
      r[9],
      r[10],
      r[11]
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Walton_EBS_RM_Where_Used_${whereUsedActiveRm}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
  }

  function bindWhereUsedEvents() {
    if (tabBtnWhereUsed) {
      tabBtnWhereUsed.onclick = (e) => { e.preventDefault(); switchView('whereused'); };
    }

    if (btnSearchWhereUsed) {
      btnSearchWhereUsed.addEventListener('click', executeWhereUsedFromInputs);
    }

    if (whereUsedRmCode) {
      whereUsedRmCode.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          executeWhereUsedFromInputs();
        }
      });
      whereUsedRmCode.addEventListener('input', () => {
        const code = whereUsedRmCode.value.trim();
        if (btnClearWhereUsedRm) {
          btnClearWhereUsedRm.style.display = code ? 'block' : 'none';
        }
        // Auto-populate RM Name if exact code is found in index
        const data = getWhereUsedData();
        if (data && data.meta && data.meta[code]) {
          if (whereUsedRmNameInput) whereUsedRmNameInput.value = data.meta[code][0];
          if (btnClearWhereUsedRmName) btnClearWhereUsedRmName.style.display = 'block';
          if (whereUsedRmSuggestDropdown) whereUsedRmSuggestDropdown.style.display = 'none';
          if (wuRmNameMatchBadge) wuRmNameMatchBadge.style.display = 'none';
        }
      });
    }

    if (whereUsedRmNameInput) {
      whereUsedRmNameInput.addEventListener('input', handleRmNameInput);
      whereUsedRmNameInput.addEventListener('focus', () => {
        if (whereUsedRmNameInput.value.trim()) handleRmNameInput();
      });

      whereUsedRmNameInput.addEventListener('keydown', (e) => {
        if (whereUsedRmSuggestDropdown && whereUsedRmSuggestDropdown.style.display !== 'none') {
          const items = whereUsedRmSuggestDropdown.querySelectorAll('.rm-suggest-item');
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            wuRmSuggestActiveIndex = Math.min(wuRmSuggestActiveIndex + 1, items.length - 1);
            items.forEach((it, idx) => it.classList.toggle('active', idx === wuRmSuggestActiveIndex));
            if (items[wuRmSuggestActiveIndex]) items[wuRmSuggestActiveIndex].scrollIntoView({ block: 'nearest' });
            return;
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            wuRmSuggestActiveIndex = Math.max(wuRmSuggestActiveIndex - 1, 0);
            items.forEach((it, idx) => it.classList.toggle('active', idx === wuRmSuggestActiveIndex));
            if (items[wuRmSuggestActiveIndex]) items[wuRmSuggestActiveIndex].scrollIntoView({ block: 'nearest' });
            return;
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (wuRmSuggestActiveIndex >= 0 && wuRmSuggestActiveIndex < wuRmCurrentSuggestions.length) {
              selectRmSuggestion(wuRmSuggestActiveIndex);
            } else if (wuRmCurrentSuggestions.length > 0) {
              selectRmSuggestion(0);
            } else {
              executeWhereUsedFromInputs();
            }
            return;
          } else if (e.key === 'Escape') {
            whereUsedRmSuggestDropdown.style.display = 'none';
            return;
          }
        }

        if (e.key === 'Enter') {
          e.preventDefault();
          executeWhereUsedFromInputs();
        }
      });
    }

    if (btnClearWhereUsedRm) {
      btnClearWhereUsedRm.addEventListener('click', () => {
        if (whereUsedRmCode) whereUsedRmCode.value = '';
        btnClearWhereUsedRm.style.display = 'none';
        if (whereUsedRmCode) whereUsedRmCode.focus();
      });
    }

    if (btnClearWhereUsedRmName) {
      btnClearWhereUsedRmName.addEventListener('click', () => {
        if (whereUsedRmNameInput) whereUsedRmNameInput.value = '';
        btnClearWhereUsedRmName.style.display = 'none';
        if (whereUsedRmSuggestDropdown) whereUsedRmSuggestDropdown.style.display = 'none';
        if (wuRmNameMatchBadge) wuRmNameMatchBadge.style.display = 'none';
        if (whereUsedRmNameInput) whereUsedRmNameInput.focus();
      });
    }

    // Close suggest dropdown on click outside
    document.addEventListener('click', (e) => {
      if (whereUsedRmSuggestDropdown && !whereUsedRmSuggestDropdown.contains(e.target) && e.target !== whereUsedRmNameInput) {
        whereUsedRmSuggestDropdown.style.display = 'none';
      }
    });

    if (btnResetWhereUsed) {
      btnResetWhereUsed.addEventListener('click', () => {
        if (whereUsedRmCode) whereUsedRmCode.value = '';
        if (whereUsedRmNameInput) whereUsedRmNameInput.value = '';
        if (btnClearWhereUsedRm) btnClearWhereUsedRm.style.display = 'none';
        if (btnClearWhereUsedRmName) btnClearWhereUsedRmName.style.display = 'none';
        if (whereUsedRmSuggestDropdown) whereUsedRmSuggestDropdown.style.display = 'none';
        if (wuRmNameMatchBadge) wuRmNameMatchBadge.style.display = 'none';
        if (whereUsedOrgFilter) whereUsedOrgFilter.value = 'ALL';
        if (whereUsedTypeFilter) whereUsedTypeFilter.value = 'ALL';
        if (wuTableSearchInput) wuTableSearchInput.value = '';
        if (whereUsedEmptyPrompt) whereUsedEmptyPrompt.style.display = 'block';
        if (whereUsedResultsSection) whereUsedResultsSection.style.display = 'none';
        if (wuQuickFilterBar) {
          wuQuickFilterBar.innerHTML = '';
          wuQuickFilterBar.style.display = 'none';
        }
        wuFilterUnit = 'ALL';
        wuFilterCoil = 'ALL';
        wuFilterTon = 'ALL';
        whereUsedActiveRm = '';
        whereUsedCurrentRows = [];
        whereUsedFilteredRows = [];
      });
    }

    if (whereUsedOrgFilter) {
      whereUsedOrgFilter.addEventListener('change', () => {
        if (whereUsedActiveRm) applyWhereUsedFilters();
      });
    }

    if (whereUsedTypeFilter) {
      whereUsedTypeFilter.addEventListener('change', () => {
        if (whereUsedActiveRm) applyWhereUsedFilters();
      });
    }

    if (wuPageSizeSelect) {
      wuPageSizeSelect.addEventListener('change', () => {
        whereUsedCurrentPage = 1;
        renderWhereUsedTablePage();
      });
    }

    if (wuTableSearchInput) {
      wuTableSearchInput.addEventListener('input', () => {
        filterAndRenderWhereUsedTable();
      });
    }

    if (btnExportWhereUsedXlsx) {
      btnExportWhereUsedXlsx.addEventListener('click', exportWhereUsedToExcel);
    }

    if (btnExportWhereUsedCsv) {
      btnExportWhereUsedCsv.addEventListener('click', exportWhereUsedToCsv);
    }

    // Toggle Supply Sub-Inventory & Location columns
    let isSubInvLocVisible = false;
    const btnToggleSubInvLoc = document.getElementById('btnToggleSubInvLoc');
    const textToggleSubInvLoc = document.getElementById('textToggleSubInvLoc');
    const iconToggleSubInvLoc = document.getElementById('iconToggleSubInvLoc');
    const whereUsedTable = document.getElementById('whereUsedTable');
    const wuFootColspan = document.getElementById('wuFootColspan');

    if (btnToggleSubInvLoc) {
      btnToggleSubInvLoc.addEventListener('click', () => {
        isSubInvLocVisible = !isSubInvLocVisible;
        if (whereUsedTable) {
          whereUsedTable.classList.toggle('show-subinv-loc', isSubInvLocVisible);
        }
        if (textToggleSubInvLoc) {
          textToggleSubInvLoc.textContent = isSubInvLocVisible ? 'Hide Sub-Inv & Location' : 'Show Sub-Inv & Location';
        }
        if (iconToggleSubInvLoc) {
          iconToggleSubInvLoc.textContent = isSubInvLocVisible ? '🙈' : '👁️';
        }
        if (wuFootColspan) {
          wuFootColspan.colSpan = isSubInvLocVisible ? 12 : 10;
        }
        if (isSubInvLocVisible) {
          btnToggleSubInvLoc.style.background = '#e0f2fe';
          btnToggleSubInvLoc.style.borderColor = '#0284c7';
          btnToggleSubInvLoc.style.color = '#0369a1';
        } else {
          btnToggleSubInvLoc.style.background = '#ffffff';
          btnToggleSubInvLoc.style.borderColor = '#0284c7';
          btnToggleSubInvLoc.style.color = '#0284c7';
        }
      });

      // Check URL param to optionally open with subinv & location visible
      try {
        const wuParams = new URLSearchParams(window.location.search);
        if (wuParams.get('showSubInv') === '1') {
          btnToggleSubInvLoc.click();
        }
      } catch (e) {
        // ignore
      }
    }

    // Sample chips
    document.querySelectorAll('.wu-sample-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const rm = btn.getAttribute('data-rm');
        if (whereUsedRmCode) whereUsedRmCode.value = rm;
        runWhereUsedSearch(rm);
      });
    });
  }

  // -------------------------------------------------------------
  // Event Bindings
  // -------------------------------------------------------------
  function bindDeviationEvents() {
    // Mode Switchers (single handler prevents double/triple switching)
    if (tabBtnDeviation) tabBtnDeviation.onclick = (e) => { e.preventDefault(); switchView('deviation'); };
    if (tabBtnExplorer) tabBtnExplorer.onclick = (e) => { e.preventDefault(); switchView('explorer'); };
    if (btnCompareCurrentModel) {
      btnCompareCurrentModel.addEventListener('click', () => {
        if (!selectedItem) return;
        switchView('deviation');
        devBeforeItemCode.value = selectedItem.ItemCode;
        handleCodeInput('before');
        if (selectedItem.Version) devBeforeVersion.value = selectedItem.Version;
        updateModelInfoDisplay('before');
        cloneBeforeToAfter();
      });
    }

    // Input listeners Before & After
    if (devBeforeItemCode) {
      devBeforeItemCode.addEventListener('input', () => handleCodeInput('before'));
      devBeforeItemCode.addEventListener('change', () => handleCodeInput('before'));
    }
    if (btnClearBeforeCode) {
      btnClearBeforeCode.addEventListener('click', () => {
        devBeforeItemCode.value = '';
        handleCodeInput('before');
        devBeforeItemCode.focus();
      });
    }
    if (devBeforeVersion) {
      devBeforeVersion.addEventListener('change', () => updateModelInfoDisplay('before'));
    }

    if (devAfterItemCode) {
      devAfterItemCode.addEventListener('input', () => handleCodeInput('after'));
      devAfterItemCode.addEventListener('change', () => handleCodeInput('after'));
    }
    if (btnClearAfterCode) {
      btnClearAfterCode.addEventListener('click', () => {
        devAfterItemCode.value = '';
        handleCodeInput('after');
        devAfterItemCode.focus();
      });
    }
    if (devAfterVersion) {
      devAfterVersion.addEventListener('change', () => updateModelInfoDisplay('after'));
    }

    // Helper Buttons
    if (btnActionCompare) btnActionCompare.addEventListener('click', runBOMDeviationAnalysis);
    if (btnSwapBeforeAfter) btnSwapBeforeAfter.addEventListener('click', swapBeforeAfter);
    if (btnCloneBeforeToAfter) btnCloneBeforeToAfter.addEventListener('click', cloneBeforeToAfter);
    if (btnLoadSampleDev) btnLoadSampleDev.addEventListener('click', loadSampleDeviation);
    if (btnClearAllFilters) btnClearAllFilters.addEventListener('click', clearAllFilters);

    // Slicers
    slicerStatusPills.forEach(pill => {
      pill.addEventListener('click', () => {
        slicerStatusPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        currentDevFilter = pill.getAttribute('data-filter') || 'DIFF';
        renderDeviationTable();
      });
    });

    if (slicerCategory) {
      slicerCategory.addEventListener('change', () => {
        currentCategoryFilter = slicerCategory.value;
        renderDeviationTable();
      });
    }

    if (slicerCost) {
      slicerCost.addEventListener('change', () => {
        currentCostFilter = slicerCost.value;
        renderDeviationTable();
      });
    }

    if (slicerRmGroup) {
      slicerRmGroup.addEventListener('change', () => {
        currentRmGroupFilter = slicerRmGroup.value;
        renderDeviationTable();
      });
    }

    if (btnToggleGroupView) {
      btnToggleGroupView.addEventListener('click', () => {
        isGroupedView = !isGroupedView;
        if (textToggleGroupView) {
          textToggleGroupView.textContent = isGroupedView ? 'Flat Table View' : 'Group by RM Type';
        }
        if (btnToggleGroupView) {
          if (isGroupedView) {
            btnToggleGroupView.style.background = '#2563eb';
            btnToggleGroupView.style.color = '#ffffff';
            btnToggleGroupView.style.borderColor = '#1d4ed8';
          } else {
            btnToggleGroupView.style.background = '#eff6ff';
            btnToggleGroupView.style.color = '#1e40af';
            btnToggleGroupView.style.borderColor = '#93c5fd';
          }
        }
        renderDeviationTable();
      });
    }

    if (filterRmNameDesc) {
      filterRmNameDesc.addEventListener('input', () => {
        const val = filterRmNameDesc.value;
        if (devTableSearch) devTableSearch.value = val;
        if (btnClearRmNameFilter) btnClearRmNameFilter.style.display = val ? 'block' : 'none';
        renderDeviationTable();
      });
    }

    if (btnClearRmNameFilter) {
      btnClearRmNameFilter.addEventListener('click', () => {
        if (filterRmNameDesc) filterRmNameDesc.value = '';
        if (devTableSearch) devTableSearch.value = '';
        btnClearRmNameFilter.style.display = 'none';
        renderDeviationTable();
        if (filterRmNameDesc) filterRmNameDesc.focus();
      });
    }

    if (devTableSearch) {
      devTableSearch.addEventListener('input', () => {
        const val = devTableSearch.value;
        if (filterRmNameDesc) filterRmNameDesc.value = val;
        if (btnClearRmNameFilter) btnClearRmNameFilter.style.display = val ? 'block' : 'none';
        renderDeviationTable();
      });
    }

    if (btnResetSlicers) {
      btnResetSlicers.addEventListener('click', resetSlicers);
    }

    // Exports
    if (btnExportDevExcel) btnExportDevExcel.addEventListener('click', exportDeviationToExcel);
    if (btnExportDevCsv) btnExportDevCsv.addEventListener('click', exportDeviationToCsv);
  }

  function bindEvents() {
    if (searchItemCode) {
      searchItemCode.addEventListener('input', () => {
        updateVersionDropdown();
        applyFilters();
      });
    }

    if (searchVersion) {
      searchVersion.addEventListener('change', () => {
        const selectedVer = (searchVersion.value || '').trim();
        applyFilters(true);

        if (selectedVer) {
          const codeQuery = (searchItemCode ? searchItemCode.value : '').trim().toLowerCase();
          const match = filteredItems.find(it => (it.Version || 'Standard').toLowerCase() === selectedVer.toLowerCase()) ||
            allItems.find(it => (it.ItemCode || '').toLowerCase() === codeQuery && (it.Version || 'Standard').toLowerCase() === selectedVer.toLowerCase());
          if (match) {
            selectItem(match);
          }
        }
      });
    }

    if (filterOrg) filterOrg.addEventListener('change', applyFilters);
    if (filterCache) filterCache.addEventListener('change', applyFilters);

    if (btnClearItemCode) {
      btnClearItemCode.addEventListener('click', () => {
        searchItemCode.value = '';
        updateVersionDropdown();
        applyFilters();
        searchItemCode.focus();
      });
    }

    if (btnClearVersion) {
      btnClearVersion.addEventListener('click', () => {
        if (searchVersion) searchVersion.value = '';
        applyFilters();
      });
    }

    if (btnResetSearch) {
      btnResetSearch.addEventListener('click', () => {
        if (searchItemCode) searchItemCode.value = '';
        if (searchVersion) {
          searchVersion.innerHTML = '<option value="">-- All Versions --</option>';
          searchVersion.value = '';
        }
        if (filterOrg) filterOrg.value = 'ALL';
        if (filterCache) filterCache.value = 'ALL';
        applyFilters();
      });
    }

    if (btnPrevPage) {
      btnPrevPage.addEventListener('click', () => {
        if (currentPage > 1) { currentPage--; renderCatalogList(); }
      });
    }

    if (btnNextPage) {
      btnNextPage.addEventListener('click', () => {
        const totalPages = Math.ceil(filteredItems.length / pageSize);
        if (currentPage < totalPages) { currentPage++; renderCatalogList(); }
      });
    }

    // Floor Physical Observation Events
    if (txtFloorObsMsg) {
      txtFloorObsMsg.addEventListener('input', updateFloorMsgBadge);
      txtFloorObsMsg.addEventListener('paste', () => setTimeout(updateFloorMsgBadge, 50));
    }

    if (btnLoadSampleFloorMsg) {
      btnLoadSampleFloorMsg.addEventListener('click', loadSampleFloorObservation);
    }

    if (btnClearFloorMsg) {
      btnClearFloorMsg.addEventListener('click', () => {
        if (txtFloorObsMsg) txtFloorObsMsg.value = '';
        updateFloorMsgBadge();
        floorAuditedMap.clear();
        renderBomTable();
        if (floorDeviationReportSection) floorDeviationReportSection.style.display = 'none';
        currentFloorObsData = null;
      });
    }

    if (btnGenerateFloorReport) {
      btnGenerateFloorReport.addEventListener('click', generateFloorDeviationReport);
    }

    if (btnCloseFloorReport) {
      btnCloseFloorReport.addEventListener('click', () => {
        if (floorDeviationReportSection) floorDeviationReportSection.style.display = 'none';
      });
    }

    if (btnExportFloorExcel) {
      btnExportFloorExcel.addEventListener('click', exportFloorReportToExcel);
    }

    if (btnExportFloorCsv) {
      btnExportFloorCsv.addEventListener('click', exportFloorReportToCsv);
    }

    const btnExportFloorHtml = document.getElementById('btnExportFloorHtml');
    if (btnExportFloorHtml) {
      btnExportFloorHtml.addEventListener('click', exportFloorReportToHtml);
    }

    if (floorReportSearch) {
      floorReportSearch.addEventListener('input', renderFloorReportTable);
    }

    const floorSlicerPills = document.querySelectorAll('#floorReportSlicers .slicer-pill');
    floorSlicerPills.forEach(pill => {
      pill.addEventListener('click', () => {
        floorSlicerPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        currentFloorFilter = pill.getAttribute('data-floor-filter') || 'ALL';
        renderFloorReportTable();
      });
    });

    if (btnRunVerification) btnRunVerification.addEventListener('click', runCrossVerification);
    if (inputVerifyRmCode) {
      inputVerifyRmCode.addEventListener('keydown', e => { if (e.key === 'Enter') runCrossVerification(); });
    }
    if (inputPhysicalQty) {
      inputPhysicalQty.addEventListener('keydown', e => { if (e.key === 'Enter') runCrossVerification(); });
    }

    if (btnClearVerification) {
      btnClearVerification.addEventListener('click', () => {
        if (inputVerifyRmCode) inputVerifyRmCode.value = '';
        if (inputPhysicalQty) inputPhysicalQty.value = '';
        if (verifyResultCard) verifyResultCard.style.display = 'none';
        document.querySelectorAll('#bomTableBody tr').forEach(r => r.classList.remove('highlight-found'));
      });
    }

    if (bomTableSearch) {
      bomTableSearch.addEventListener('input', e => renderBomTable(e.target.value));
    }

    if (btnCopyCmd) {
      btnCopyCmd.addEventListener('click', () => {
        const cmd = document.getElementById('cmdFetchScript').innerText;
        navigator.clipboard.writeText(cmd).then(() => {
          btnCopyCmd.textContent = 'Copied!';
          setTimeout(() => { btnCopyCmd.textContent = 'Copy'; }, 2000);
        });
      });
    }

    if (btnExportExcel) btnExportExcel.addEventListener('click', exportSingleExcel);
    if (btnExportCsv) btnExportCsv.addEventListener('click', exportSingleCsv);

    // Related Platform Versions & Concern R&I Email Events
    if (btnCopyRelatedCodes) btnCopyRelatedCodes.addEventListener('click', copyRelatedFgCodes);
    if (btnOpenRiEmailModal) btnOpenRiEmailModal.addEventListener('click', openRiEmailModal);
    if (btnOpenRiEmailTop) btnOpenRiEmailTop.addEventListener('click', openRiEmailModal);

    if (relatedOtherToggleBtn && relatedOtherSiblingsList) {
      relatedOtherToggleBtn.addEventListener('click', () => {
        const isHidden = relatedOtherSiblingsList.style.display === 'none';
        relatedOtherSiblingsList.style.display = isHidden ? 'flex' : 'none';
        const otherCount = currentRelatedData ? currentRelatedData.otherSiblings.length : 0;
        relatedOtherToggleBtn.textContent = isHidden
          ? `▼ Hide other related platform models (${otherCount})`
          : `▶ View ${otherCount} other related platform models (Indoor / Alternative Suffixes)`;
      });
    }

    // Concern R&I Email Modal Events
    if (btnCloseRiEmailModal) btnCloseRiEmailModal.addEventListener('click', closeRiEmailModal);
    if (btnCloseRiEmailModalBottom) btnCloseRiEmailModalBottom.addEventListener('click', closeRiEmailModal);
    if (riEmailModal) {
      riEmailModal.addEventListener('click', (e) => {
        if (e.target === riEmailModal) closeRiEmailModal();
      });
    }

    if (btnCopySubject) {
      btnCopySubject.addEventListener('click', () => {
        if (riEmailSubject) {
          navigator.clipboard.writeText(riEmailSubject.value).then(() => {
            btnCopySubject.textContent = 'Copied!';
            setTimeout(() => { btnCopySubject.textContent = '📋 Copy'; }, 2000);
          });
        }
      });
    }

    if (btnCopyEmailTo) {
      btnCopyEmailTo.addEventListener('click', () => {
        if (riEmailTo) {
          navigator.clipboard.writeText(riEmailTo.value).then(() => {
            btnCopyEmailTo.textContent = 'Copied!';
            setTimeout(() => { btnCopyEmailTo.textContent = '📋 Copy'; }, 2000);
          });
        }
      });
    }

    if (btnCopyEmailCc) {
      btnCopyEmailCc.addEventListener('click', () => {
        if (riEmailCc) {
          navigator.clipboard.writeText(riEmailCc.value).then(() => {
            btnCopyEmailCc.textContent = 'Copied!';
            setTimeout(() => { btnCopyEmailCc.textContent = '📋 Copy'; }, 2000);
          });
        }
      });
    }

    // Preset selection buttons
    document.querySelectorAll('.ri-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const pKey = btn.getAttribute('data-preset');
        if (pKey) applyPresetEmails(pKey, 'to', false);
      });
    });

    if (btnApplyPresetTo) {
      btnApplyPresetTo.addEventListener('click', () => applyPresetEmails(currentActivePresetKey, 'to', false));
    }
    if (btnAppendPresetTo) {
      btnAppendPresetTo.addEventListener('click', () => applyPresetEmails(currentActivePresetKey, 'to', true));
    }
    if (btnApplyPresetCc) {
      btnApplyPresetCc.addEventListener('click', () => applyPresetEmails(currentActivePresetKey, 'cc', false));
    }
    if (btnAppendPresetCc) {
      btnAppendPresetCc.addEventListener('click', () => applyPresetEmails(currentActivePresetKey, 'cc', true));
    }

    // Add email prompt
    if (btnAddEmailTo) {
      btnAddEmailTo.addEventListener('click', () => {
        const val = prompt('Enter recipient name and email (e.g. John Doe <john@waltonplc.com>):');
        if (val && val.trim()) {
          const cur = riEmailTo ? riEmailTo.value.trim() : '';
          if (riEmailTo) riEmailTo.value = cur ? `${cur}; ${val.trim()}` : val.trim();
          updateRiRecipientsCountBadges();
        }
      });
    }
    if (btnAddEmailCc) {
      btnAddEmailCc.addEventListener('click', () => {
        const val = prompt('Enter CC recipient name and email (e.g. John Doe <john@waltonplc.com>):');
        if (val && val.trim()) {
          const cur = riEmailCc ? riEmailCc.value.trim() : '';
          if (riEmailCc) riEmailCc.value = cur ? `${cur}; ${val.trim()}` : val.trim();
          updateRiRecipientsCountBadges();
        }
      });
    }

    // Clean & dedup
    if (btnCleanEmailTo) {
      btnCleanEmailTo.addEventListener('click', () => {
        if (riEmailTo) {
          riEmailTo.value = cleanAndDeduplicateEmails(riEmailTo.value);
          updateRiRecipientsCountBadges();
        }
      });
    }
    if (btnCleanEmailCc) {
      btnCleanEmailCc.addEventListener('click', () => {
        if (riEmailCc) {
          riEmailCc.value = cleanAndDeduplicateEmails(riEmailCc.value);
          updateRiRecipientsCountBadges();
        }
      });
    }

    // Clear
    if (btnClearEmailTo) {
      btnClearEmailTo.addEventListener('click', () => {
        if (confirm('Clear all "To" recipients?')) {
          if (riEmailTo) riEmailTo.value = '';
          updateRiRecipientsCountBadges();
        }
      });
    }
    if (btnClearEmailCc) {
      btnClearEmailCc.addEventListener('click', () => {
        if (confirm('Clear all "Cc" recipients?')) {
          if (riEmailCc) riEmailCc.value = '';
          updateRiRecipientsCountBadges();
        }
      });
    }

    // Reset to model defaults
    if (btnResetDefaultRecipients) {
      btnResetDefaultRecipients.addEventListener('click', () => {
        const detectedKey = detectAppropriateRiPreset(selectedItem);
        applyPresetEmails(detectedKey, 'to', false);
        if (riEmailCc) riEmailCc.value = DEFAULT_RI_CC_EMAILS;
        updateRiRecipientsCountBadges();
      });
    }

    // Live typing / editing updates
    if (riEmailTo) {
      riEmailTo.addEventListener('input', updateRiRecipientsCountBadges);
    }
    if (riEmailCc) {
      riEmailCc.addEventListener('input', updateRiRecipientsCountBadges);
    }

    if (btnCopyEmailHtml) btnCopyEmailHtml.addEventListener('click', copyEmailRichHtml);
    if (btnCopyEmailText) btnCopyEmailText.addEventListener('click', copyEmailPlainText);
    const btnDownloadEmailHtml = document.getElementById('btnDownloadEmailHtml');
    if (btnDownloadEmailHtml) btnDownloadEmailHtml.addEventListener('click', downloadEmailReportHtml);
    if (btnOpenInOutlook) btnOpenInOutlook.addEventListener('click', openInOutlookClient);
    if (btnSelectEmailContent) btnSelectEmailContent.addEventListener('click', selectEmailContent);

    const btnSyncFloorToSheet = document.getElementById('btnSyncFloorToSheet');
    if (btnSyncFloorToSheet) {
      btnSyncFloorToSheet.addEventListener('click', () => pushFloorObservationToGoogleSheet(true));
    }

    const btnMarkMailedInSheet = document.getElementById('btnMarkMailedInSheet');
    if (btnMarkMailedInSheet) {
      btnMarkMailedInSheet.addEventListener('click', async () => {
        if (!window.WaltonGsheetBridge || !selectedItem || !currentFloorObsData) return;
        const subject = riEmailSubject && riEmailSubject.value.trim() ? riEmailSubject.value.trim() : buildRiEmailSubject();
        const res = await window.WaltonGsheetBridge.markMailedInSheet(selectedItem, currentFloorObsData, subject);
        if (emailCopiedFeedback) {
          emailCopiedFeedback.style.display = 'inline-block';
          if (res && res.ok) {
            emailCopiedFeedback.style.background = '#f0fdf4';
            emailCopiedFeedback.style.border = '1.5px solid #22c55e';
            emailCopiedFeedback.style.color = '#15803d';
            emailCopiedFeedback.innerHTML = '✓ <strong>Sheet Updated:</strong> Mail Subject, Mail Date &amp; <strong>Sent from Email</strong> saved!';
            consumeActiveEmailBinItem(selectedItem && selectedItem.ItemCode).catch(() => {});
          } else if (res && res.notConfigured) {
            window.WaltonGsheetBridge.openModal();
          } else {
            emailCopiedFeedback.style.background = '#fef2f2';
            emailCopiedFeedback.style.border = '1.5px solid #ef4444';
            emailCopiedFeedback.style.color = '#b91c1c';
            emailCopiedFeedback.textContent = '⚠️ Sheet update failed: ' + ((res && res.error) || 'Unknown error');
          }
          setTimeout(() => { emailCopiedFeedback.style.display = 'none'; }, 7000);
        }
      });
    }

    // Owners & System Status Modal
    const ownersModal = document.getElementById('ownersModal');
    const btnOwnersStatus = document.getElementById('btnOwnersStatus');
    const btnSyncStatus = document.getElementById('btnSyncStatus');
    const btnCloseOwnersModal = document.getElementById('btnCloseOwnersModal');
    const btnModalClose = document.getElementById('btnModalClose');

    const openOwnersModal = () => { if (ownersModal) ownersModal.classList.add('show'); };
    const closeOwnersModal = () => { if (ownersModal) ownersModal.classList.remove('show'); };

    if (btnOwnersStatus) btnOwnersStatus.addEventListener('click', openOwnersModal);
    if (btnSyncStatus) btnSyncStatus.addEventListener('click', openOwnersModal);
    if (btnCloseOwnersModal) btnCloseOwnersModal.addEventListener('click', closeOwnersModal);
    if (btnModalClose) btnModalClose.addEventListener('click', closeOwnersModal);
    if (ownersModal) {
      ownersModal.addEventListener('click', (e) => {
        if (e.target === ownersModal) closeOwnersModal();
      });
    }

    // Sidebar Full Window Toggle
    const btnToggleSidebar = document.getElementById('btnToggleSidebar');
    if (btnToggleSidebar) {
      btnToggleSidebar.addEventListener('click', () => {
        const verifierGrid = document.querySelector('.verifier-grid');
        const icon = document.getElementById('toggleSidebarIcon');
        const txt = document.getElementById('toggleSidebarText');
        if (verifierGrid) {
          verifierGrid.classList.toggle('sidebar-collapsed');
          const isCollapsed = verifierGrid.classList.contains('sidebar-collapsed');
          if (icon) icon.textContent = isCollapsed ? '▶' : '◀';
          if (txt) txt.textContent = isCollapsed ? 'Show Sidebar' : 'Full Window';
          btnToggleSidebar.title = isCollapsed ? 'Show Left Catalog Sidebar' : 'Hide Sidebar for 100% Full Window Table View';
        }
      });
    }
  }

  // -------------------------------------------------------------
  // Utilities
  // -------------------------------------------------------------
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatNum(num, decimals = 2) {
    if (num === null || num === undefined || isNaN(num)) return '0';
    return Number(num).toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: decimals
    });
  }

  // -------------------------------------------------------------
  // WhatsApp Group Email-Ready Bin, Date/Time Scanner & Outlook Draft Engine
  // Covers all 12 workflow steps: Connection, Multi-Group Selection, Date/Time Filter,
  // FG Detection, Message Extraction, AI Email Formatting, Individual & Bulk Drafts,
  // Direct Outlook Drafts Folder Save, Review & Edit, Duplicate Control & Summary Strip
  // -------------------------------------------------------------
  let _waEmailBinItems = [];
  let _waEmailBinMeta = { pendingCount: 0, draftedInBinCount: 0, draftedTotalCount: 0, sentTotalCount: 0, lastScan: null };
  let _waKnownGroups = [];
  let _waSelectedGroupIds = [];
  let _waActiveGroupFilter = ''; // '' = all selected groups, else specific groupId for per-group management
  let _waConnected = false;
  let _activeEmailBinItemId = '';
  let _activeEmailBinItem = null;
  let _waEmailBinPollTimer = null;
  let _lastWaBinSig = '';
  let _waLastScanStats = null;
  let _waBulkDraftRunning = false;
  let _waBinSortMode = 'date_desc';
  let _waSelectedCostMonth = '';
  let _waBinMessagesExpanded = false; // Default HIDDEN: accumulate count in notification badge until user clicks Unhide
  try {
    _waBinMessagesExpanded = localStorage.getItem('walton_wa_bin_expanded_v1') === '1';
  } catch (e) {}

  function setWaBinMessagesExpanded(expand) {
    _waBinMessagesExpanded = Boolean(expand);
    try { localStorage.setItem('walton_wa_bin_expanded_v1', _waBinMessagesExpanded ? '1' : '0'); } catch (e) {}
    renderWaEmailBin(_waEmailBinItems);
  }
  window.toggleWaBinMessages = function (forceState) {
    const next = (typeof forceState === 'boolean') ? forceState : !_waBinMessagesExpanded;
    setWaBinMessagesExpanded(next);
  };
  let _waVerifierPerm = { isOwner: true, isGuest: false, allowedTopics: ['observation', 'monthly_cost_saving', 'wa_observations', 'modification', 'cross_verification', 'page2_tracking', 'exports_sync'] };

  function hasVerifierTopic(topicId) {
    if (_waVerifierPerm.isOwner) return true;
    const t = String(topicId || '').trim().toLowerCase();
    if (!t || t === 'observation') return true;
    return Array.isArray(_waVerifierPerm.allowedTopics) && _waVerifierPerm.allowedTopics.includes(t);
  }

  function applyVerifierTopicPermissions() {
    // Sync from parent window RBAC if embedded inside index.html iframe
    try {
      const pRbac = (window.parent && window.parent !== window && window.parent.RBAC) ? window.parent.RBAC : window.RBAC;
      if (pRbac && pRbac.initialized) {
        _waVerifierPerm = {
          isOwner: Boolean(pRbac.isOwner && pRbac.isOwner()),
          isGuest: Boolean(pRbac.isGuestMode && pRbac.isGuestMode()),
          allowedTopics: Array.isArray(pRbac.allowedTopics) ? [...pRbac.allowedTopics] : ['observation']
        };
      }
    } catch (e) {}

    const canCost = hasVerifierTopic('monthly_cost_saving');
    const canWaObs = hasVerifierTopic('wa_observations');
    const canExport = hasVerifierTopic('exports_sync');

    const costCard = document.getElementById('waMonthlyCostSavingCard');
    const listEl = document.getElementById('waEmailBinList');
    const restNotice = document.getElementById('waBinRestrictedNotice');
    const btnFetch = document.getElementById('btnWaBinFetchMessages');
    const btnDrafts = document.getElementById('btnWaBinCreateAllDrafts');
    const btnGrp = document.getElementById('btnWaBinGroupPicker');

    if (costCard) costCard.style.display = canCost ? 'flex' : 'none';
    if (btnFetch) btnFetch.style.display = canWaObs ? '' : 'none';
    if (btnDrafts) btnDrafts.style.display = (canWaObs && canExport) ? '' : 'none';
    if (btnGrp) btnGrp.style.display = canWaObs ? '' : 'none';

    if (restNotice) {
      if (!canWaObs && !canCost) {
        restNotice.style.display = 'block';
        restNotice.innerHTML = '🔒 <strong>Restricted Section (Guest Mode):</strong> You do not have permission to view WhatsApp Observation Messages or Monthly Cost Saving Summary. Please ask a Dashboard Owner to grant access.';
      } else if (!canWaObs) {
        restNotice.style.display = 'block';
        restNotice.innerHTML = '🔒 <strong>WhatsApp Observation Messages:</strong> Access restricted by Owner. You can view the authorized Monthly Cost Saving Summary above.';
      } else {
        restNotice.style.display = 'none';
      }
    }
    if (listEl && !canWaObs) {
      listEl.style.display = 'none';
    }
  }

  function getItemTimestampMs(it) {
    if (!it) return 0;
    if (it.timestampSec && !isNaN(Number(it.timestampSec))) return Number(it.timestampSec) * 1000;
    if (it.receivedAt) {
      const p = Date.parse(it.receivedAt);
      if (!isNaN(p)) return p;
    }
    if (it.observationDate) {
      const m = String(it.observationDate).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
    }
    return 0;
  }

  function getItemMonthInfo(it) {
    const ms = getItemTimestampMs(it);
    const dt = ms > 0 ? new Date(ms) : new Date();
    const key = (it.costAnalysis && it.costAnalysis.monthKey) || `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const label = (it.costAnalysis && it.costAnalysis.monthLabel) || `${months[dt.getMonth()]} ${dt.getFullYear()}`;
    return { key, label };
  }

  function formatBdt(val) {
    const n = Number(val) || 0;
    return `৳${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function formatDateHeading(it) {
    const ms = getItemTimestampMs(it);
    if (!ms) return it.observationDate || 'Unknown Date';
    const d = new Date(ms);
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  }

  function renderMonthlyCostSavingSummary(items) {
    const card = document.getElementById('waMonthlyCostSavingCard');
    const selMonth = document.getElementById('waCostMonthSelect');
    const pillSave = document.getElementById('waCostTotalSavingPill');
    const pillInc = document.getElementById('waCostTotalIncreasePill');
    const pillNet = document.getElementById('waCostNetPill');
    const pillCnt = document.getElementById('waCostObsCountPill');
    const detailsWrap = document.getElementById('waCostSavingDetailsWrap');
    if (!card || !selMonth) return;

    const arr = Array.isArray(items) ? items : [];
    const monthMap = new Map();
    arr.forEach(it => {
      const m = getItemMonthInfo(it);
      if (!monthMap.has(m.key)) monthMap.set(m.key, m.label);
    });
    const now = new Date();
    const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (!monthMap.has(curKey)) monthMap.set(curKey, `${months[now.getMonth()]} ${now.getFullYear()}`);

    const sortedKeys = [...monthMap.keys()].sort((a, b) => b.localeCompare(a));
    if (!_waSelectedCostMonth || !monthMap.has(_waSelectedCostMonth)) {
      _waSelectedCostMonth = sortedKeys.includes(curKey) ? curKey : sortedKeys[0];
    }

    const optSig = sortedKeys.join('|');
    if (selMonth.dataset.sig !== optSig) {
      selMonth.dataset.sig = optSig;
      selMonth.innerHTML = sortedKeys.map(k => `<option value="${escapeHtml(k)}">${escapeHtml(monthMap.get(k))}</option>`).join('');
    }
    selMonth.value = _waSelectedCostMonth;

    const monthItems = arr
      .filter(it => getItemMonthInfo(it).key === _waSelectedCostMonth)
      .sort((a, b) => getItemTimestampMs(b) - getItemTimestampMs(a));

    let totalSave = 0;
    let totalInc = 0;
    let savingObsCount = 0;
    monthItems.forEach(it => {
      const ca = it.costAnalysis || {};
      const sv = Number(ca.totalSavingBdt) || 0;
      const ic = Number(ca.totalIncreaseBdt) || 0;
      totalSave += sv;
      totalInc += ic;
      if (sv > 0.01) savingObsCount++;
    });
    const net = totalSave - totalInc;

    if (pillSave) pillSave.textContent = `Saved: ${formatBdt(totalSave)}`;
    if (pillInc) pillInc.textContent = `Increase: ${formatBdt(totalInc)}`;
    if (pillNet) {
      pillNet.textContent = `Net: ${net >= 0 ? '+' : ''}${formatBdt(net)}`;
      pillNet.style.background = net >= 0 ? '#dcfce7' : '#fee2e2';
      pillNet.style.color = net >= 0 ? '#15803d' : '#b91c1c';
    }
    if (pillCnt) pillCnt.textContent = `${savingObsCount} saving obs / ${monthItems.length} total`;

    if (detailsWrap) {
      if (!monthItems.length) {
        detailsWrap.innerHTML = '<div style="font-size:11px; color:#64748b; padding:6px;">No observations recorded for this month yet.</div>';
      } else {
        const rowsHtml = monthItems.map(it => {
          const ca = it.costAnalysis || {};
          const sv = Number(ca.totalSavingBdt) || 0;
          const ic = Number(ca.totalIncreaseBdt) || 0;
          const nt = sv - ic;
          const lineItems = Array.isArray(ca.items) ? ca.items : [];
          const lineSummary = lineItems.length > 0
            ? lineItems.map(li => {
                const tag = li.impactBdt > 0.01
                  ? `<span style="color:#15803d;font-weight:700;">-${formatBdt(li.impactBdt)}</span>`
                  : (li.impactBdt < -0.01 ? `<span style="color:#b45309;font-weight:700;">+${formatBdt(Math.abs(li.impactBdt))}</span>` : '<span style="color:#64748b;">replace/0</span>');
                return `<span>${escapeHtml(li.rmCode)} (${li.bomQty}→${li.physQty}) ${tag}</span>`;
              }).join(' • ')
            : '<span style="color:#94a3b8;">No qty change / Check completed</span>';
          return `
            <tr style="border-bottom:1px solid #d1fae5; background:${sv > 0.01 ? '#ffffff' : '#f8fafc'};">
              <td style="padding:5px 7px; white-space:nowrap; font-size:11px;">${escapeHtml(it.observationDate || '')}</td>
              <td style="padding:5px 7px; white-space:nowrap; font-weight:700; color:#0369a1; font-size:11px;">${escapeHtml(it.fgCode || '')}</td>
              <td style="padding:5px 7px; font-size:11px; min-width:160px;">${escapeHtml(it.model || '')}</td>
              <td style="padding:5px 7px; white-space:nowrap; text-align:right; font-weight:800; color:#15803d; font-size:11px;">${sv > 0 ? formatBdt(sv) : '-'}</td>
              <td style="padding:5px 7px; white-space:nowrap; text-align:right; font-weight:700; color:#b45309; font-size:11px;">${ic > 0 ? formatBdt(ic) : '-'}</td>
              <td style="padding:5px 7px; white-space:nowrap; text-align:right; font-weight:800; color:${nt >= 0 ? '#15803d' : '#b91c1c'}; font-size:11px;">${nt >= 0 ? '+' : ''}${formatBdt(nt)}</td>
              <td style="padding:5px 7px; font-size:10.5px; color:#334155;">${lineSummary}</td>
            </tr>
          `;
        }).join('');
        detailsWrap.innerHTML = `
          <table style="width:100%; border-collapse:collapse; font-family:Inter,Segoe UI,sans-serif;">
            <thead>
              <tr style="background:#d1fae5; color:#065f46; font-size:10.5px; text-align:left;">
                <th style="padding:5px 7px;">Date</th>
                <th style="padding:5px 7px;">FG Code</th>
                <th style="padding:5px 7px;">Model</th>
                <th style="padding:5px 7px; text-align:right;">Cost Saving</th>
                <th style="padding:5px 7px; text-align:right;">Cost Increase</th>
                <th style="padding:5px 7px; text-align:right;">Net Impact</th>
                <th style="padding:5px 7px;">Item-wise Details (BOM Price Based)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        `;
      }
    }
  }

  const LS_WA_BIN_FILTER_KEY = 'walton_wa_bin_filters_v1';

  function getLocalDateISO(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function loadWaBinFilters() {
    try {
      const raw = localStorage.getItem(LS_WA_BIN_FILTER_KEY);
      if (raw) return JSON.parse(raw) || {};
    } catch (e) {}
    return {};
  }

  function saveWaBinFilters(patch) {
    try {
      const cur = loadWaBinFilters();
      localStorage.setItem(LS_WA_BIN_FILTER_KEY, JSON.stringify(Object.assign({}, cur, patch || {})));
    } catch (e) {}
  }

  function showWaBinProgress(msg, variant = 'info') {
    const el = document.getElementById('waBinProgressBar');
    if (!el) return;
    if (!msg) {
      el.style.display = 'none';
      el.textContent = '';
      return;
    }
    el.style.display = 'block';
    if (variant === 'success') {
      el.style.background = '#dcfce7';
      el.style.borderColor = '#22c55e';
      el.style.color = '#14532d';
    } else if (variant === 'warn') {
      el.style.background = '#fef3c7';
      el.style.borderColor = '#f59e0b';
      el.style.color = '#92400e';
    } else if (variant === 'error') {
      el.style.background = '#fee2e2';
      el.style.borderColor = '#ef4444';
      el.style.color = '#991b1b';
    } else {
      el.style.background = '#e0f2fe';
      el.style.borderColor = '#7dd3fc';
      el.style.color = '#0369a1';
    }
    el.textContent = msg;
  }

  async function apiBinCall(method = 'GET', bodyObj = null) {
    if (window.WaltonGsheetBridge) {
      if (method === 'GET' && window.WaltonGsheetBridge.fetchEmailBin) {
        return await window.WaltonGsheetBridge.fetchEmailBin();
      }
      if (method === 'POST' && bodyObj && bodyObj.action === 'complete' && window.WaltonGsheetBridge.completeEmailBinItem) {
        return await window.WaltonGsheetBridge.completeEmailBinItem(bodyObj.id, bodyObj.fgCode);
      }
      if (method === 'POST' && bodyObj && bodyObj.action === 'dismiss' && window.WaltonGsheetBridge.dismissEmailBinItem) {
        return await window.WaltonGsheetBridge.dismissEmailBinItem(bodyObj.id);
      }
      if (method === 'POST' && bodyObj && bodyObj.action === 'mark_drafted' && window.WaltonGsheetBridge.markDraftedInEmailBin) {
        return await window.WaltonGsheetBridge.markDraftedInEmailBin(bodyObj.id, bodyObj.fgCode, bodyObj.contentHash, bodyObj.draftSubject);
      }
    }
    const opts = { method, cache: 'no-store' };
    if (method === 'POST' && bodyObj) {
      opts.headers = { 'Content-Type': 'text/plain;charset=UTF-8' };
      opts.body = JSON.stringify(bodyObj);
    }
    const urls = ['/api/wa-email-bin', 'http://localhost:8080/api/wa-email-bin', 'http://127.0.0.1:8080/api/wa-email-bin'];
    for (const u of urls) {
      try {
        const r = await fetch(u, opts);
        if (r.ok) return await r.json();
      } catch (e) {}
    }
    return null;
  }

  async function postToOutlookApi(payload) {
    const endpoints = [];
    if (window.location && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
      endpoints.push('/api/open-outlook');
    }
    if (!endpoints.includes('http://localhost:8080/api/open-outlook')) endpoints.push('http://localhost:8080/api/open-outlook');
    endpoints.push('http://127.0.0.1:8080/api/open-outlook');
    endpoints.push('http://localhost:8081/api/open-outlook');
    let lastErr = '';
    for (const u of endpoints) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const t = ctrl ? setTimeout(() => ctrl.abort(), 18000) : null;
        const r = await fetch(u, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify(payload),
          signal: ctrl ? ctrl.signal : undefined
        });
        if (t) clearTimeout(t);
        if (r.ok) {
          const data = await r.json();
          if (data && data.success) return data;
          lastErr = (data && data.error) || 'Outlook rejected request';
        }
      } catch (e) {
        lastErr = e.message || 'Server unreachable';
      }
    }
    return { success: false, error: lastErr || 'Could not reach local Outlook bridge (start_server.bat)' };
  }

  function formatBinEmailSubjectPreview(item) {
    const fg = String((item && item.fgCode) || '').trim();
    const matched = allItems.find(it =>
      String(it.ItemCode).trim() === fg &&
      (!item.version || String(it.Version || '').toLowerCase().includes(String(item.version).toLowerCase()))
    ) || allItems.find(it => String(it.ItemCode).trim() === fg);
    if (matched) {
      const rel = getRelatedModels(matched, allItems);
      const mid = [rel.seriesKey, rel.unit, rel.verSuffix].filter(Boolean).join('-');
      const codes = rel.primarySiblings.map(it => String(it.ItemCode).trim());
      return `RE: Regarding Physical BOM Trail Observation Report of ${mid} (Item Code: ${formatCodesWithAmpersand(codes)} )`;
    }
    const ver = (item && item.version) ? `-${item.version}` : '';
    return `RE: Regarding Physical BOM Trail Observation Report of ${(item && item.model) || 'AC'}${ver} (Item Code: ${fg} )`;
  }

  /**
   * Smart AI/Structured Email HTML builder for a WhatsApp FG message:
   * Uses full BOM Deviation Report when RM lines match active BOM,
   * otherwise builds a clean Walton-standard HTML summary email directly from the WhatsApp message!
   */
  function buildStructuredFallbackEmailHtml(binItem, matchedItem) {
    const fg = escapeHtml(binItem.fgCode || '');
    const modelName = escapeHtml((matchedItem && matchedItem.ItemName) || binItem.model || `FG #${binItem.fgCode}`);
    const ver = escapeHtml((matchedItem && matchedItem.Version) || binItem.version || 'Standard');
    const org = escapeHtml((matchedItem && matchedItem.Org) || binItem.org || 'RAC');
    const groupName = escapeHtml(binItem.groupName || 'WhatsApp Group');
    const sender = escapeHtml(binItem.sender || 'Worker');
    const obsDate = escapeHtml(binItem.observationDate || '');
    const timeStr = binItem.receivedAt ? escapeHtml(new Date(binItem.receivedAt).toLocaleString()) : obsDate;
    const rawHtml = escapeHtml(binItem.rawMessage || '').replace(/\r?\n/g, '<br/>');
    const parsedSummary = binItem.summaryPreview
      ? `<tr><td style="padding:7px 10px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:bold;width:190px;">Detected Items Summary</td><td style="padding:7px 10px;border:1px solid #cbd5e1;">${escapeHtml(binItem.summaryPreview)}</td></tr>`
      : '';

    return `
      <div style="font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#0f172a;line-height:1.45;">
        <p style="margin:0 0 10px 0;">Dear Concerned Team,</p>
        <p style="margin:0 0 12px 0;">
          Please find below the Physical BOM / Floor Observation received via WhatsApp (<strong>${groupName}</strong>) for your kind review and necessary action:
        </p>
        <table style="border-collapse:collapse;width:100%;max-width:780px;font-size:10.5pt;margin-bottom:14px;">
          <thead>
            <tr style="background:#0f172a;color:#ffffff;">
              <th colspan="2" style="padding:8px 10px;border:1px solid #0f172a;text-align:left;">BOM Floor Observation Details (FG Code: ${fg})</th>
            </tr>
          </thead>
          <tbody>
            <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:bold;width:190px;">FG Item Code</td><td style="padding:7px 10px;border:1px solid #cbd5e1;font-weight:bold;color:#0369a1;">${fg}</td></tr>
            <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:bold;">Model</td><td style="padding:7px 10px;border:1px solid #cbd5e1;">${modelName}</td></tr>
            <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:bold;">Version / Org</td><td style="padding:7px 10px;border:1px solid #cbd5e1;">${ver} / ${org}</td></tr>
            <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:bold;">Reported By / Source</td><td style="padding:7px 10px;border:1px solid #cbd5e1;">${sender} (${groupName})</td></tr>
            <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:bold;">Observation Time</td><td style="padding:7px 10px;border:1px solid #cbd5e1;">${timeStr}</td></tr>
            ${parsedSummary}
            <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:bold;vertical-align:top;">Original WhatsApp Message</td><td style="padding:7px 10px;border:1px solid #cbd5e1;background:#fffbeb;">${rawHtml}</td></tr>
          </tbody>
        </table>
        <p style="margin:0 0 8px 0;">Kindly review the above observation and update the active BOM accordingly if required.</p>
        <p style="margin:0;">Best Regards,<br/><strong>BOM Verification &amp; Intelligence Team</strong></p>
      </div>
    `;
  }

  function getGroupDisplayNameById(gid) {
    const clean = String(gid || '').trim();
    if (!clean) return 'Unknown Group';
    const g = _waKnownGroups.find(x => x.id === clean);
    if (g && g.name) return g.name;
    const fromBin = _waEmailBinItems.find(x => x && x.groupId === clean && x.groupName);
    if (fromBin && fromBin.groupName) return fromBin.groupName;
    return clean;
  }

  function renderConnectedGroupChipsBar() {
    const bar = document.getElementById('waConnectedGroupChipsBar');
    const host = document.getElementById('waConnectedGroupChips');
    if (!bar || !host) return;
    if (!_waSelectedGroupIds.length) {
      bar.style.display = 'none';
      host.innerHTML = '';
      return;
    }
    bar.style.display = 'flex';
    const allCounts = new Map();
    let totalInSelected = 0;
    _waEmailBinItems.forEach(it => {
      if (!it) return;
      const g = it.groupId || '';
      if (_waSelectedGroupIds.includes(g)) {
        totalInSelected++;
        allCounts.set(g, (allCounts.get(g) || 0) + 1);
      }
    });

    const parts = [];
    if (_waSelectedGroupIds.length > 1) {
      const isAll = !_waActiveGroupFilter;
      parts.push(`
        <button type="button" class="wa-grp-chip-filter" data-gid="" style="padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:800;cursor:pointer;border:1px solid ${isAll ? '#0284c7' : '#cbd5e1'};background:${isAll ? '#0284c7' : '#ffffff'};color:${isAll ? '#ffffff' : '#334155'};">
          All (${totalInSelected})
        </button>
      `);
    }
    _waSelectedGroupIds.forEach(gid => {
      const name = getGroupDisplayNameById(gid);
      const cnt = allCounts.get(gid) || 0;
      const isActive = (_waSelectedGroupIds.length === 1) || (_waActiveGroupFilter === gid);
      parts.push(`
        <span style="display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:700;border:1px solid ${isActive ? '#0284c7' : '#93c5fd'};background:${isActive ? '#e0f2fe' : '#ffffff'};color:${isActive ? '#0369a1' : '#334155'};">
          <button type="button" class="wa-grp-chip-filter" data-gid="${escapeHtml(gid)}" style="border:none;background:transparent;color:inherit;font-weight:700;font-size:10.5px;cursor:pointer;padding:0;" title="View & manage messages for ${escapeHtml(name)}">
            ${escapeHtml(name)} <span style="opacity:0.8;">(${cnt})</span>
          </button>
          <button type="button" class="wa-grp-chip-remove" data-gid="${escapeHtml(gid)}" style="border:none;background:transparent;color:#dc2626;font-weight:900;font-size:10px;cursor:pointer;padding:0 1px;" title="Remove ${escapeHtml(name)} from selection">✕</button>
        </span>
      `);
    });
    host.innerHTML = parts.join('');
    host.querySelectorAll('.wa-grp-chip-filter').forEach(btn => {
      btn.onclick = () => {
        const gid = btn.getAttribute('data-gid') || '';
        _waActiveGroupFilter = (_waSelectedGroupIds.length > 1) ? gid : '';
        renderWaEmailBin(_waEmailBinItems);
      };
    });
    host.querySelectorAll('.wa-grp-chip-remove').forEach(btn => {
      btn.onclick = async () => {
        const gid = btn.getAttribute('data-gid') || '';
        _waSelectedGroupIds = _waSelectedGroupIds.filter(x => x !== gid);
        if (_waActiveGroupFilter === gid) _waActiveGroupFilter = '';
        updateWaGroupPickerLabel();
        saveWaBinFilters({ selectedGroupIds: _waSelectedGroupIds });
        try {
          if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.saveGroupIdsConfig) {
            const firstName = _waSelectedGroupIds.length ? getGroupDisplayNameById(_waSelectedGroupIds[0]) : '';
            await window.WaltonGsheetBridge.saveGroupIdsConfig(_waSelectedGroupIds, firstName);
          }
        } catch (e) {}
        renderWaBinGroupCheckList((document.getElementById('inpWaBinGrpSearch') || {}).value || '');
        renderWaEmailBin(_waEmailBinItems);
      };
    });
  }

  function updateWaGroupPickerLabel() {
    const lbl = document.getElementById('waBinGroupPickerLabel');
    if (lbl) {
      if (_waSelectedGroupIds.length === 0) {
        lbl.textContent = 'Select Groups';
      } else if (_waSelectedGroupIds.length === 1) {
        const nm = getGroupDisplayNameById(_waSelectedGroupIds[0]);
        lbl.textContent = nm.length > 22 ? nm.slice(0, 20) + '…' : nm;
      } else {
        lbl.textContent = `${_waSelectedGroupIds.length} Groups Selected`;
      }
    }
    renderConnectedGroupChipsBar();
  }

  function renderWaBinGroupCheckList(searchQuery = '') {
    const box = document.getElementById('waBinGroupCheckList');
    if (!box) return;
    if (!_waKnownGroups.length) {
      box.innerHTML = `<div style="font-size:11px;color:#64748b;padding:6px;">${_waConnected ? 'No groups loaded yet — click 🔄.' : 'Connect WhatsApp first to list groups.'}</div>`;
      return;
    }
    const q = String(searchQuery || '').trim().toLowerCase();
    const filtered = q ? _waKnownGroups.filter(g => (g.name || '').toLowerCase().includes(q)) : _waKnownGroups;
    if (!filtered.length) {
      box.innerHTML = '<div style="font-size:11px;color:#94a3b8;padding:6px;">No matching groups.</div>';
      return;
    }
    box.innerHTML = filtered.map(g => {
      const checked = _waSelectedGroupIds.includes(g.id);
      return `
        <label style="display:flex;align-items:center;gap:6px;padding:3px 5px;border-radius:5px;cursor:pointer;font-size:11.5px;color:#0f172a;background:${checked ? '#e0f2fe' : 'transparent'};">
          <input type="checkbox" class="wa-bin-grp-chk" value="${escapeHtml(g.id)}" ${checked ? 'checked' : ''} style="margin:0;">
          <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(g.name)}">${escapeHtml(g.name)}</span>
        </label>
      `;
    }).join('');
    box.querySelectorAll('.wa-bin-grp-chk').forEach(chk => {
      chk.onchange = () => {
        const id = chk.value;
        if (chk.checked) {
          if (!_waSelectedGroupIds.includes(id)) _waSelectedGroupIds.push(id);
        } else {
          _waSelectedGroupIds = _waSelectedGroupIds.filter(x => x !== id);
        }
        updateWaGroupPickerLabel();
        saveWaBinFilters({ selectedGroupIds: _waSelectedGroupIds });
        renderWaEmailBin(_waEmailBinItems);
      };
    });
  }

  async function syncWaConnectionAndGroups(forceRefreshGroups = false) {
    const pill = document.getElementById('waBinConnPill');
    try {
      let stRes = null;
      if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.getWaStatusSnapshot) {
        try { stRes = await window.WaltonGsheetBridge.getWaStatusSnapshot(); } catch (e) {}
      }
      if (!stRes) {
        const urls = ['/api/wa-status', 'http://localhost:8080/api/wa-status', 'http://127.0.0.1:8080/api/wa-status'];
        for (const u of urls) {
          try {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const t = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
            const r = await fetch(u, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
            if (t) clearTimeout(t);
            if (r.ok) { stRes = await r.json(); break; }
          } catch (e) {}
        }
      }
      if (!stRes) {
        if (pill) {
          pill.textContent = '⚠️ Server Offline';
          pill.style.background = '#fee2e2';
          pill.style.color = '#b91c1c';
        }
        return;
      }
      const st = stRes.state || {};
      const cfg = stRes.config || {};
      _waConnected = (st.status === 'connected');
      if (Array.isArray(st.groups) && st.groups.length > 0) {
        _waKnownGroups = st.groups;
      }

      // Initialize or sync selected groups automatically from Target Group / saved config
      const saved = loadWaBinFilters();
      const cfgIds = Array.isArray(cfg.whatsappGroupIds) ? cfg.whatsappGroupIds.map(x => String(x || '').trim()).filter(Boolean) : [];
      if (_waSelectedGroupIds.length === 0) {
        if (Array.isArray(saved.selectedGroupIds) && saved.selectedGroupIds.length > 0) {
          _waSelectedGroupIds = saved.selectedGroupIds.slice();
        } else if (cfgIds.length > 0) {
          _waSelectedGroupIds = cfgIds.slice();
        } else if (cfg.whatsappGroupId) {
          _waSelectedGroupIds = [String(cfg.whatsappGroupId).trim()];
        } else if (cfg.whatsappGroupName && _waKnownGroups.length > 0) {
          const lower = cfg.whatsappGroupName.toLowerCase();
          const m = _waKnownGroups.find(g => (g.name || '').toLowerCase().includes(lower));
          if (m) _waSelectedGroupIds = [m.id];
        }
      }
      // Keep active per-group tab valid
      if (_waActiveGroupFilter && !_waSelectedGroupIds.includes(_waActiveGroupFilter)) {
        _waActiveGroupFilter = '';
      }

      if (pill) {
        if (_waConnected) {
          pill.textContent = `🟢 WA: ${st.connectedUser || 'Connected'} (${_waKnownGroups.length})`;
          pill.style.background = '#dcfce7';
          pill.style.color = '#15803d';
          pill.title = `Connected to ${st.connectedUser || 'WhatsApp'} — ${_waKnownGroups.length} groups available. Click to manage.`;
        } else {
          pill.textContent = '⚠️ WA Offline (Connect)';
          pill.style.background = '#fef3c7';
          pill.style.color = '#b45309';
          pill.title = 'Click to connect WhatsApp QR';
        }
      }
      updateWaGroupPickerLabel();
      if (forceRefreshGroups) {
        const q = (document.getElementById('inpWaBinGrpSearch') || {}).value || '';
        renderWaBinGroupCheckList(q);
      }
    } catch (e) {
      if (pill) {
        pill.textContent = '⚠️ Server Offline';
        pill.style.background = '#fee2e2';
        pill.style.color = '#b91c1c';
      }
    }
  }

  let _waBinShowAllDates = false;

  function getActiveWaBinFilterRange() {
    const inpSD = document.getElementById('waBinStartDate');
    const inpST = document.getElementById('waBinStartTime');
    const inpED = document.getElementById('waBinEndDate');
    const inpET = document.getElementById('waBinEndTime');
    const startDate = (inpSD && inpSD.value) || '';
    const startTime = (inpST && inpST.value) || '00:00';
    const endDate = (inpED && inpED.value) || '';
    const endTime = (inpET && inpET.value) || '23:59';
    let startMs = 0;
    let endMs = Infinity;
    if (!_waBinShowAllDates && startDate) {
      const s = new Date(`${startDate}T${startTime}:00`).getTime();
      if (!isNaN(s)) startMs = s;
    }
    if (!_waBinShowAllDates && endDate) {
      const e = new Date(`${endDate}T${endTime}:59.999`).getTime();
      if (!isNaN(e)) endMs = e;
    }
    return {
      activeDateFilter: !_waBinShowAllDates && Boolean(startDate || endDate),
      startDate,
      startTime,
      endDate,
      endTime,
      startMs,
      endMs
    };
  }

  function getFilteredWaBinItems(items) {
    const all = Array.isArray(items) ? items : [];
    const range = getActiveWaBinFilterRange();
    const selGroups = Array.isArray(_waSelectedGroupIds) ? _waSelectedGroupIds.filter(Boolean) : [];

    const filtered = all.filter(it => {
      if (!it) return false;
      // Filter by active single-group chip OR selected group(s)
      if (_waActiveGroupFilter && it.groupId && it.groupId !== _waActiveGroupFilter) {
        return false;
      } else if (!_waActiveGroupFilter && selGroups.length > 0 && it.groupId && !selGroups.includes(it.groupId)) {
        return false;
      }
      // Filter strictly by selected From/To Date + Time range
      if (range.activeDateFilter) {
        const ms = getItemTimestampMs(it);
        if (ms <= 0) return false;
        if (ms < range.startMs || ms > range.endMs) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (_waBinSortMode === 'date_asc') return getItemTimestampMs(a) - getItemTimestampMs(b);
      if (_waBinSortMode === 'saving_desc') {
        const sa = Number((a && a.costAnalysis && a.costAnalysis.totalSavingBdt) || 0);
        const sb = Number((b && b.costAnalysis && b.costAnalysis.totalSavingBdt) || 0);
        if (sb !== sa) return sb - sa;
      }
      return getItemTimestampMs(b) - getItemTimestampMs(a);
    });
    return filtered;
  }

  function updatePresetButtonStyles() {
    const btnAll = document.getElementById('btnWaBinPresetAll');
    if (btnAll) {
      btnAll.style.background = _waBinShowAllDates ? '#0284c7' : '#ffffff';
      btnAll.style.color = _waBinShowAllDates ? '#ffffff' : '#475569';
      btnAll.style.borderColor = _waBinShowAllDates ? '#0284c7' : '#cbd5e1';
    }
  }

  function renderWaBinSummaryStrip(filteredItems) {
    const sumEl = document.getElementById('waEmailBinSummary');
    if (!sumEl) return;
    const scan = _waLastScanStats || _waEmailBinMeta.lastScan;
    const totalStored = _waEmailBinItems.length;
    const shownArr = Array.isArray(filteredItems) ? filteredItems : getFilteredWaBinItems(_waEmailBinItems);
    const pendingShown = shownArr.length;
    const draftedBin = shownArr.filter(x => x && x.draftCreated).length;
    const sentTotal = Number(_waEmailBinMeta.sentTotalCount) || 0;
    const draftedTotal = Number(_waEmailBinMeta.draftedTotalCount) || draftedBin;
    const range = getActiveWaBinFilterRange();

    if (!scan && totalStored === 0 && draftedTotal === 0 && sentTotal === 0) {
      sumEl.innerHTML = `<span id="waEmailBinSubtitle" style="color:#64748b;">Select WhatsApp group(s) + Date/Time range, then click <strong>Fetch Messages</strong> to detect FG Codes &amp; create Outlook Drafts.</span>`;
      return;
    }

    const msgCount = scan ? (scan.totalInRange || 0) : totalStored;
    const fgCount = scan ? (scan.fgMessagesFound || 0) : totalStored;
    const dupCount = scan ? (scan.duplicatesSkipped || 0) : 0;
    const draftedLabel = draftedTotal > draftedBin ? `${draftedBin} / ${draftedTotal}` : `${draftedBin}`;
    const lastScanTxt = scan && scan.scannedAt
      ? new Date(scan.scannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : '';
    const grpTxt = scan && Array.isArray(scan.groupsScanned) && scan.groupsScanned.length > 0
      ? ` • ${scan.groupsScanned.length} grp`
      : '';
    const rangeTxt = range.activeDateFilter
      ? `Showing ${pendingShown} of ${totalStored} stored`
      : `All Dates: ${totalStored} stored`;

    sumEl.innerHTML = `
      <div style="width:100%;">
        <div class="erp-kpi-row">
          <div class="erp-kpi-card kpi-blue" title="Messages scanned in the selected date/time range">
            <span class="erp-kpi-icon">💬</span>
            <div class="erp-kpi-body">
              <div class="erp-kpi-val">${msgCount}</div>
              <div class="erp-kpi-label">Messages in Range</div>
            </div>
          </div>
          <div class="erp-kpi-card kpi-purple" title="Messages with detected FG Codes">
            <span class="erp-kpi-icon">🎯</span>
            <div class="erp-kpi-body">
              <div class="erp-kpi-val">${fgCount}</div>
              <div class="erp-kpi-label">FG Detected</div>
            </div>
          </div>
          <div class="erp-kpi-card kpi-amber" title="Duplicate messages or drafts skipped automatically">
            <span class="erp-kpi-icon">🛡️</span>
            <div class="erp-kpi-body">
              <div class="erp-kpi-val">${dupCount}</div>
              <div class="erp-kpi-label">Duplicates Skipped</div>
            </div>
          </div>
          <div class="erp-kpi-card kpi-green" title="Observations waiting in the active filtered view">
            <span class="erp-kpi-icon">⏳</span>
            <div class="erp-kpi-body">
              <div class="erp-kpi-val">${pendingShown}</div>
              <div class="erp-kpi-label">Pending</div>
            </div>
          </div>
          <div class="erp-kpi-card kpi-violet" title="Outlook Drafts created for observations">
            <span class="erp-kpi-icon">📝</span>
            <div class="erp-kpi-body">
              <div class="erp-kpi-val">${draftedLabel}</div>
              <div class="erp-kpi-label">Drafts Created</div>
            </div>
          </div>
        </div>
        <div class="erp-kpi-meta-strip">
          <span class="erp-kpi-meta-pill">📅 ${escapeHtml(rangeTxt)}</span>
          ${sentTotal > 0 ? `<span class="erp-kpi-meta-pill" style="background:#f3e8ff;color:#6d28d9;">✅ Sent: ${sentTotal}</span>` : ''}
          ${lastScanTxt ? `<span>Last scan: ${escapeHtml(lastScanTxt)}${escapeHtml(grpTxt)}</span>` : ''}
        </div>
      </div>
    `;
  }

  function renderWaEmailBin(items) {
    const badge = document.getElementById('waEmailBinCountBadge');
    const listEl = document.getElementById('waEmailBinList');
    if (!badge || !listEl) return;

    const allStored = Array.isArray(items) ? items : [];
    // Strictly filter & sort by the active Date/Time range, selected Group(s), and Sort dropdown
    const rawArr = getFilteredWaBinItems(allStored);
    const range = getActiveWaBinFilterRange();

    const count = rawArr.length;
    badge.textContent = range.activeDateFilter && allStored.length !== count
      ? `${count} / ${allStored.length} Pending`
      : `${count} Pending`;
    badge.style.background = count > 0 ? '#d97706' : '#64748b';
    badge.title = range.activeDateFilter
      ? `Showing ${count} message(s) between ${range.startDate} ${range.startTime} and ${range.endDate} ${range.endTime} (out of ${allStored.length} total stored)`
      : `Showing all ${count} stored pending message(s)`;

    // Immediately sync top notification bell count badge (accumulates silently even while messages are hidden)
    const notifDot = document.getElementById('erpNotifDot');
    if (notifDot) {
      notifDot.textContent = count > 99 ? '99+' : String(count);
      notifDot.classList.toggle('visible', count > 0);
    }

    // Update Unhide / Hide toggle button label & styling
    const toggleBtn = document.getElementById('btnToggleWaBinMessages');
    if (toggleBtn) {
      if (_waBinMessagesExpanded) {
        toggleBtn.textContent = `🙈 Hide Messages (${count}) ▴`;
        toggleBtn.style.background = '#e2e8f0';
        toggleBtn.style.color = '#0f172a';
        toggleBtn.style.borderColor = '#94a3b8';
      } else {
        toggleBtn.textContent = count > 0 ? `👁️ Unhide Messages (${count}) ▾` : '👁️ Show Messages (0) ▾';
        toggleBtn.style.background = count > 0 ? '#f59e0b' : '#f1f5f9';
        toggleBtn.style.color = count > 0 ? '#0f172a' : '#475569';
        toggleBtn.style.borderColor = count > 0 ? '#d97706' : '#cbd5e1';
      }
    }

    updatePresetButtonStyles();
    renderConnectedGroupChipsBar();
    renderWaBinSummaryStrip(rawArr);
    const groupScopedForCost = allStored.filter(it => {
      if (!it) return false;
      if (_waActiveGroupFilter && it.groupId && it.groupId !== _waActiveGroupFilter) return false;
      if (!_waActiveGroupFilter && _waSelectedGroupIds.length > 0 && it.groupId && !_waSelectedGroupIds.includes(it.groupId)) return false;
      return true;
    });
    renderMonthlyCostSavingSummary(groupScopedForCost);
    applyVerifierTopicPermissions();

    const collapsedNotice = document.getElementById('waBinCollapsedNotice');

    if (!hasVerifierTopic('wa_observations')) {
      if (collapsedNotice) { collapsedNotice.style.display = 'none'; collapsedNotice.innerHTML = ''; }
      listEl.style.display = 'none';
      listEl.innerHTML = '';
      return;
    }

    // If messages are hidden (default), keep #waEmailBinList empty — only show compact notification bar
    if (!_waBinMessagesExpanded) {
      listEl.style.display = 'none';
      listEl.innerHTML = '';
      if (collapsedNotice) {
        if (count > 0) {
          const isDark = (document.documentElement.getAttribute('data-theme') || 'dark') !== 'light';
          collapsedNotice.style.background = isDark ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb';
          collapsedNotice.style.borderColor = isDark ? 'rgba(251, 191, 36, 0.5)' : '#f59e0b';
          collapsedNotice.style.color = isDark ? '#fde68a' : '#92400e';
          collapsedNotice.style.display = 'flex';
          collapsedNotice.innerHTML = `
            <span>🔔 <strong>${count}</strong> pending observation message${count === 1 ? '' : 's'} accumulated in notification (hidden by default).</span>
            <button type="button" id="btnWaBinInlineUnhide" style="padding:4px 11px; font-size:11.5px; font-weight:800; background:#2563eb; color:#ffffff; border:none; border-radius:6px; cursor:pointer; white-space:nowrap;">
              👁️ Unhide &amp; Add Messages (${count})
            </button>
          `;
          const inlineBtn = document.getElementById('btnWaBinInlineUnhide');
          if (inlineBtn) inlineBtn.onclick = () => setWaBinMessagesExpanded(true);
        } else if (allStored.length > 0 && range.activeDateFilter) {
          collapsedNotice.style.display = 'flex';
          collapsedNotice.innerHTML = `<span>No saved FG messages in <strong>${escapeHtml(range.startDate)} → ${escapeHtml(range.endDate)}</strong> (${allStored.length} stored in other dates).</span>`;
        } else {
          collapsedNotice.style.display = 'none';
          collapsedNotice.innerHTML = '';
        }
      }
      return;
    }

    if (collapsedNotice) {
      collapsedNotice.style.display = 'none';
      collapsedNotice.innerHTML = '';
    }

    if (count === 0) {
      if (allStored.length > 0 && range.activeDateFilter) {
        listEl.style.display = 'flex';
        listEl.innerHTML = `<div style="padding:12px 14px; background:#f8fafc; border:1px dashed #94a3b8; border-radius:8px; font-size:12px; color:#475569; text-align:center;">No saved FG messages in <strong>${escapeHtml(range.startDate)} ${escapeHtml(range.startTime)} → ${escapeHtml(range.endDate)} ${escapeHtml(range.endTime)}</strong> (${allStored.length} total in other dates). Click <strong>Fetch Messages</strong> to scan WhatsApp or <strong>All</strong> to view all saved messages.</div>`;
      } else {
        listEl.style.display = 'none';
        listEl.innerHTML = '';
      }
      return;
    }

    const canExport = hasVerifierTopic('exports_sync');
    const showCost = hasVerifierTopic('monthly_cost_saving');
    const groupByDate = (_waBinSortMode === 'date_desc' || _waBinSortMode === 'date_asc');

    // Pre-count items per date heading for clean divider labels
    const dateCounts = new Map();
    rawArr.forEach(it => {
      const dh = formatDateHeading(it);
      dateCounts.set(dh, (dateCounts.get(dh) || 0) + 1);
    });

    listEl.style.display = 'flex';
    let lastHeading = '';
    const htmlChunks = [];

    rawArr.forEach((it, idx) => {
      if (groupByDate) {
        const heading = formatDateHeading(it);
        if (heading !== lastHeading) {
          lastHeading = heading;
          const dc = dateCounts.get(heading) || 1;
          htmlChunks.push(`
            <div class="erp-date-group-header" style="margin-top:${idx === 0 ? '0' : '6px'};">
              <span>📅 ${escapeHtml(heading)}</span>
              <span class="erp-date-group-count">${dc} Observation${dc === 1 ? '' : 's'}</span>
            </div>
          `);
        }
      }

      const dtObj = it.receivedAt ? new Date(it.receivedAt) : null;
      const dateTimeStr = dtObj && !isNaN(dtObj.getTime())
        ? `${dtObj.toLocaleDateString('en-GB')} ${dtObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : (it.observationDate || '');
      const subj = formatBinEmailSubjectPreview(it);
      const isActive = _activeEmailBinItemId && _activeEmailBinItemId === it.id;
      const isDrafted = Boolean(it.draftCreated);
      const ca = it.costAnalysis || {};
      const sv = Number(ca.totalSavingBdt) || 0;
      const ic = Number(ca.totalIncreaseBdt) || 0;
      const previewLine = (it.summaryPreview || it.rawMessage || '').replace(/\s+/g, ' ').slice(0, 160);
      const cardStateCls = isActive ? 'erp-obs-card is-active' : (isDrafted ? 'erp-obs-card is-drafted' : 'erp-obs-card');
      htmlChunks.push(`
        <div class="${cardStateCls}" data-bin-id="${escapeHtml(it.id)}">
          <div class="erp-obs-info">
            <div class="erp-obs-top">
              <span class="erp-obs-id-badge">#${idx + 1} FG ${escapeHtml(it.fgCode)}</span>
              <strong class="erp-obs-model">${escapeHtml(it.model || '')}</strong>
              ${it.version ? `<span class="erp-obs-ver-badge">${escapeHtml(it.version)}</span>` : ''}
              ${it.groupName ? `<span class="erp-obs-team-badge">👥 ${escapeHtml(it.groupName)}</span>` : ''}
              <span class="erp-obs-meta">👤 ${escapeHtml(it.sender || 'Worker')} ${dateTimeStr ? '• ' + escapeHtml(dateTimeStr) : ''}</span>
              ${(showCost && sv > 0.01) ? `<span style="font-size: 10px; background: #dcfce7; color: #15803d; border: 1px solid #86efac; padding: 1px 7px; border-radius: 999px; font-weight: 800;">💰 Save ${formatBdt(sv)}</span>` : ''}
              ${(showCost && ic > 0.01) ? `<span style="font-size: 10px; background: #fef3c7; color: #b45309; border: 1px solid #fcd34d; padding: 1px 7px; border-radius: 999px; font-weight: 700;">⚠️ +${formatBdt(ic)}</span>` : ''}
              ${isDrafted ? `<span style="font-size: 10px; background: #dcfce7; color: #15803d; padding: 1px 7px; border-radius: 999px; font-weight: 800;">📝 Draft Saved</span>` : ''}
              ${it.sheetSynced ? `<span style="font-size: 10px; background: #dcfce7; color: #15803d; padding: 1px 6px; border-radius: 4px; font-weight: 700;">✓ Sheet${it.sheetSlNo ? ' #' + escapeHtml(String(it.sheetSlNo)) : ''}</span>` : ''}
            </div>
            <div class="erp-obs-subject" title="${escapeHtml(subj)}">
              📧 ${escapeHtml(subj)}
            </div>
            <div class="erp-obs-desc" title="${escapeHtml(it.rawMessage || '')}">
              ${escapeHtml(previewLine)}
            </div>
          </div>
          ${canExport ? `
          <div class="erp-obs-actions">
            <button type="button" class="btn-bin-preview" data-bin-id="${escapeHtml(it.id)}" style="background: #1d5ed8; color: #ffffff; border: none; cursor: pointer;" title="Review & Edit email before saving draft or sending">
              👁️ Review &amp; Edit
            </button>
            <button type="button" class="btn-bin-draft" data-bin-id="${escapeHtml(it.id)}" style="background: ${isDrafted ? '#64748b' : '#15803d'}; color: #ffffff; border: none; cursor: pointer;" title="${isDrafted ? 'Draft already created (click to re-create with confirmation)' : 'Save directly to Microsoft Outlook Drafts folder'}">
              ${isDrafted ? '📝 Re-Draft' : '📝 Save Draft'}
            </button>
            <button type="button" class="btn-bin-outlook" data-bin-id="${escapeHtml(it.id)}" style="background: #0284c7; color: #ffffff; border: none; cursor: pointer;" title="Open email-ready report in Outlook, mark Sent from Email in Sheet, and remove from Bin">
              📧 Send Outlook
            </button>
            <button type="button" class="btn-bin-dismiss" data-bin-id="${escapeHtml(it.id)}" style="cursor: pointer;" title="Remove from bin without emailing">
              ✕
            </button>
          </div>` : ''}
        </div>
      `);
    });
    listEl.innerHTML = htmlChunks.join('');

    listEl.querySelectorAll('.btn-bin-preview').forEach(btn => {
      btn.onclick = () => {
        const it = _waEmailBinItems.find(x => x.id === btn.getAttribute('data-bin-id'));
        if (it) loadBinItemIntoWorkspace(it, 'preview');
      };
    });
    listEl.querySelectorAll('.btn-bin-draft').forEach(btn => {
      btn.onclick = () => {
        const it = _waEmailBinItems.find(x => x.id === btn.getAttribute('data-bin-id'));
        if (it) saveSingleBinItemDraft(it, { allowDuplicateConfirm: true });
      };
    });
    listEl.querySelectorAll('.btn-bin-outlook').forEach(btn => {
      btn.onclick = () => {
        const it = _waEmailBinItems.find(x => x.id === btn.getAttribute('data-bin-id'));
        if (it) loadBinItemIntoWorkspace(it, 'outlook');
      };
    });
    listEl.querySelectorAll('.btn-bin-dismiss').forEach(btn => {
      btn.onclick = () => dismissWaEmailBinItem(btn.getAttribute('data-bin-id'));
    });
  }

  async function fetchAndRenderWaEmailBin(forceRender = false) {
    try {
      const res = await apiBinCall('GET');
      if (!res || !res.ok) return;
      const items = Array.isArray(res.pending) ? res.pending : [];
      _waEmailBinMeta = {
        pendingCount: Number(res.pendingCount || items.length),
        draftedInBinCount: Number(res.draftedInBinCount || 0),
        draftedTotalCount: Number(res.draftedTotalCount || 0),
        sentTotalCount: Number(res.sentTotalCount || 0),
        lastScan: res.lastScan || null
      };
      if (!_waLastScanStats && res.lastScan) _waLastScanStats = res.lastScan;
      const sig = items.map(x => `${x.id}|${x.fgCode}|${x.draftCreated}|${x.sheetSynced}|${_activeEmailBinItemId === x.id}`).join('\n') + `|${_waEmailBinMeta.draftedTotalCount}|${_waEmailBinMeta.sentTotalCount}`;
      _waEmailBinItems = items;
      if (forceRender || sig !== _lastWaBinSig) {
        _lastWaBinSig = sig;
        renderWaEmailBin(items);
      }
    } catch (e) {}
  }

  async function prepareEmailPackageForBinItem(binItem) {
    const fg = String((binItem && binItem.fgCode) || '').trim();
    const matched = allItems.find(it =>
      String(it.ItemCode).trim() === fg &&
      (!binItem.version || String(it.Version || '').toLowerCase().includes(String(binItem.version).toLowerCase()))
    ) || allItems.find(it => String(it.ItemCode).trim() === fg) || null;

    if (txtFloorObsMsg) {
      txtFloorObsMsg.value = binItem.rawMessage || `FG Code : ${binItem.fgCode}`;
      try { updateFloorMsgBadge(); } catch (e) {}
    }

    let htmlBody = '';
    let subject = formatBinEmailSubjectPreview(binItem);
    let to = '';
    let cc = DEFAULT_RI_CC_EMAILS;

    // Clear any previous item's observation so we never reuse stale data during bulk drafting
    currentFloorObsData = null;

    // Try full BOM Deviation AI processing first
    try {
      await generateFloorDeviationReport();
      if (currentFloorObsData && selectedItem) {
        const detectedKey = detectAppropriateRiPreset(selectedItem);
        to = (RI_EMAIL_PRESETS[detectedKey] && RI_EMAIL_PRESETS[detectedKey].emails) || '';
        cc = (riEmailCc && riEmailCc.value.trim()) ? riEmailCc.value.trim() : DEFAULT_RI_CC_EMAILS;
        setActivePresetVisual(detectedKey);
        if (riEmailTo && to) riEmailTo.value = to;
        if (riEmailCc) riEmailCc.value = cc;
        updateRiEmailSubject();
        updateRiRecipientsCountBadges();
        subject = (riEmailSubject && riEmailSubject.value.trim()) ? riEmailSubject.value.trim() : buildRiEmailSubject();
        htmlBody = buildRiEmailHtml();
      }
    } catch (e) {}

    // Smart structured fallback if WhatsApp message contains an FG Code without full RM qty rows
    if (!htmlBody) {
      const detectedKey = matched ? detectAppropriateRiPreset(matched) : 'rac';
      to = (RI_EMAIL_PRESETS[detectedKey] && RI_EMAIL_PRESETS[detectedKey].emails) || '';
      cc = DEFAULT_RI_CC_EMAILS;
      if (riEmailTo && to) riEmailTo.value = to;
      if (riEmailCc) riEmailCc.value = cc;
      if (riEmailSubject) riEmailSubject.value = subject;
      htmlBody = buildStructuredFallbackEmailHtml(binItem, matched);
    }

    return { to, cc, subject, htmlBody };
  }

  async function saveSingleBinItemDraft(binItem, opts = {}) {
    if (!binItem) return { ok: false, error: 'No message item' };
    if (binItem.draftCreated && !opts.skipConfirm) {
      if (opts.allowDuplicateConfirm) {
        const proceed = confirm(`Draft already created for FG ${binItem.fgCode} (${binItem.sender || 'Worker'}).\n\nCreate a duplicate draft again?`);
        if (!proceed) return { ok: false, skippedDuplicate: true };
      } else {
        return { ok: false, skippedDuplicate: true };
      }
    }

    _activeEmailBinItemId = binItem.id;
    _activeEmailBinItem = binItem;
    if (!opts.silent) showWaBinProgress(`📝 Preparing Outlook Draft for FG ${binItem.fgCode} (${binItem.model || ''})...`, 'info');

    const pkg = opts.customPayload || await prepareEmailPackageForBinItem(binItem);
    const res = await postToOutlookApi({
      to: pkg.to,
      cc: pkg.cc,
      subject: pkg.subject,
      htmlBody: pkg.htmlBody,
      saveAsDraft: true,
      openAfterSave: Boolean(opts.openAfterSave)
    });

    if (res && res.success) {
      await apiBinCall('POST', {
        action: 'mark_drafted',
        id: binItem.id,
        fgCode: binItem.fgCode,
        contentHash: binItem.contentHash || '',
        draftSubject: pkg.subject
      });
      binItem.draftCreated = true;
      binItem.draftSubject = pkg.subject;
      if (!opts.silent) {
        await fetchAndRenderWaEmailBin(true);
        showWaBinProgress(`✅ Saved Draft to Microsoft Outlook Drafts folder for FG ${binItem.fgCode}!`, 'success');
        if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.showWaNotificationToast) {
          window.WaltonGsheetBridge.showWaNotificationToast('Outlook Draft Saved!', `FG ${binItem.fgCode} saved directly to Outlook Drafts folder.`, 'success', 7000);
        }
      }
      return { ok: true, subject: pkg.subject };
    } else {
      const errMsg = (res && res.error) || 'Failed to save draft in Outlook';
      if (!opts.silent) showWaBinProgress(`❌ Draft failed for FG ${binItem.fgCode}: ${errMsg}`, 'error');
      return { ok: false, error: errMsg };
    }
  }

  async function createAllOutlookDrafts() {
    if (_waBulkDraftRunning) return;
    const scopedItems = getFilteredWaBinItems(_waEmailBinItems);
    if (!scopedItems.length) {
      showWaBinProgress('⚠️ No FG messages in the selected Date/Time range. Adjust range or click "Fetch Messages"!', 'warn');
      return;
    }
    const candidates = scopedItems.filter(x => x && !x.draftCreated);
    const skippedAlready = scopedItems.length - candidates.length;
    if (!candidates.length) {
      showWaBinProgress(`🛡️ Duplicate Control: All ${scopedItems.length} message(s) in this range already have Outlook Drafts!`, 'warn');
      return;
    }

    _waBulkDraftRunning = true;
    const btn = document.getElementById('btnWaBinCreateAllDrafts');
    const origText = btn ? btn.innerHTML : '';
    if (btn) btn.disabled = true;

    let created = 0;
    let failed = 0;
    for (let i = 0; i < candidates.length; i++) {
      const it = candidates[i];
      if (btn) btn.innerHTML = `⏳ Drafting ${i + 1}/${candidates.length}...`;
      showWaBinProgress(`📝 Creating Outlook Draft ${i + 1}/${candidates.length}: FG ${it.fgCode} (${it.model || ''})...`, 'info');
      const r = await saveSingleBinItemDraft(it, { silent: true, allowDuplicateConfirm: false });
      if (r && r.ok) created++;
      else if (r && r.skippedDuplicate) { /* counted via skippedAlready */ }
      else failed++;
    }

    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origText || '📝 Create All Drafts';
    }
    _waBulkDraftRunning = false;
    await fetchAndRenderWaEmailBin(true);

    const summaryMsg = `✅ Bulk Drafts Complete: ${created} saved to Outlook Drafts` +
      (skippedAlready ? ` • ${skippedAlready} duplicate(s) skipped` : '') +
      (failed ? ` • ${failed} failed` : '');
    showWaBinProgress(summaryMsg, failed > 0 && created === 0 ? 'error' : 'success');
    if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.showWaNotificationToast) {
      window.WaltonGsheetBridge.showWaNotificationToast('Outlook Drafts Ready!', summaryMsg.replace(/^✅\s*/, ''), 'success', 10000);
    }
  }

  async function fetchMessagesByDateTimeFilter() {
    const startDate = (document.getElementById('waBinStartDate') || {}).value || '';
    const startTime = (document.getElementById('waBinStartTime') || {}).value || '00:00';
    const endDate = (document.getElementById('waBinEndDate') || {}).value || '';
    const endTime = (document.getElementById('waBinEndTime') || {}).value || '23:59';

    if (!startDate || !endDate) {
      showWaBinProgress('⚠️ Please select both Start Date and End Date.', 'warn');
      return;
    }

    const startMs = new Date(`${startDate}T${startTime}:00`).getTime();
    const endMs = new Date(`${endDate}T${endTime}:59`).getTime();
    if (isNaN(startMs) || isNaN(endMs) || startMs > endMs) {
      showWaBinProgress('⚠️ Invalid Date/Time range (Start must be before End).', 'warn');
      return;
    }

    saveWaBinFilters({ startDate, startTime, endDate, endTime, selectedGroupIds: _waSelectedGroupIds });

    await syncWaConnectionAndGroups(false);
    if (!_waConnected) {
      showWaBinProgress('⚠️ WhatsApp is not connected. Click the WA status badge to scan QR first.', 'warn');
      if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.openModal) window.WaltonGsheetBridge.openModal();
      return;
    }

    if (_waSelectedGroupIds.length === 0) {
      showWaBinProgress('⚠️ Please select at least 1 WhatsApp Group from the "Groups" dropdown!', 'warn');
      const pop = document.getElementById('waBinGroupPopover');
      if (pop) {
        pop.style.display = 'flex';
        renderWaBinGroupCheckList('');
      }
      return;
    }

    const btnFetch = document.getElementById('btnWaBinFetchMessages');
    const origLabel = btnFetch ? btnFetch.innerHTML : '';
    if (btnFetch) {
      btnFetch.disabled = true;
      btnFetch.innerHTML = '⏳ Scanning...';
    }
    showWaBinProgress(`🔍 Scanning ${_waSelectedGroupIds.length} group(s) from ${startDate} ${startTime} to ${endDate} ${endTime}...`, 'info');

    try {
      let res = null;
      if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.scanWaMessages) {
        res = await window.WaltonGsheetBridge.scanWaMessages(_waSelectedGroupIds, Math.floor(startMs / 1000), Math.floor(endMs / 1000));
      } else {
        const r = await fetch('/api/wa-scan-messages', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({ groupIds: _waSelectedGroupIds, startTs: Math.floor(startMs / 1000), endTs: Math.floor(endMs / 1000) })
        });
        if (r.ok) res = await r.json();
      }

      if (!res || !res.ok) {
        showWaBinProgress(`❌ Scan failed: ${(res && res.error) || 'Could not reach WhatsApp listener'}`, 'error');
        return;
      }

      _waLastScanStats = res;
      await fetchAndRenderWaEmailBin(true);

      const errPart = Array.isArray(res.errors) && res.errors.length > 0 ? ` • Errors: ${res.errors.length}` : '';
      const hiddenHint = (!_waBinMessagesExpanded && (res.fgMessagesFound || 0) > 0) ? ' • Held in Notification (click Unhide to show)' : '';
      showWaBinProgress(
        `✅ Scan Done! Messages: ${res.totalInRange || 0} • FG Detected: ${res.fgMessagesFound || 0} • Added: ${res.addedToBin || 0} • Duplicates Skipped: ${res.duplicatesSkipped || 0}${hiddenHint}${errPart}`,
        (res.fgMessagesFound || 0) > 0 ? 'success' : 'warn'
      );
    } catch (e) {
      showWaBinProgress(`❌ Scan error: ${e.message}`, 'error');
    } finally {
      if (btnFetch) {
        btnFetch.disabled = false;
        btnFetch.innerHTML = origLabel || '🔍 Fetch Messages';
      }
    }
  }

  async function loadBinItemIntoWorkspace(binItem, mode = 'preview') {
    if (!binItem) return;
    _activeEmailBinItemId = binItem.id;
    _activeEmailBinItem = binItem;
    renderWaEmailBin(_waEmailBinItems);

    const pkg = await prepareEmailPackageForBinItem(binItem);

    // Ensure modal preview displays fallback HTML cleanly if no structured RM deviation rows were parsed
    if (!currentFloorObsData) {
      const previewEl = document.getElementById('riEmailPreviewContainer');
      if (previewEl) previewEl.innerHTML = pkg.htmlBody;
      const modalEl = document.getElementById('riEmailModal');
      if (modalEl && mode !== 'outlook') modalEl.style.display = 'flex';
      if (mode === 'outlook') {
        const res = await postToOutlookApi({ to: pkg.to, cc: pkg.cc, subject: pkg.subject, htmlBody: pkg.htmlBody, saveAsDraft: false });
        if (res && res.success) {
          await consumeActiveEmailBinItem(binItem.fgCode);
        }
      }
      return;
    }

    if (mode === 'outlook') {
      await openInOutlookClient();
    } else {
      openRiEmailModal();
    }
  }

  async function consumeActiveEmailBinItem(fgCode) {
    const code = String(fgCode || '').trim();
    const targetId = _activeEmailBinItemId || ((_waEmailBinItems.find(x => String(x.fgCode).trim() === code) || {}).id) || '';
    if (!targetId && !code) return;
    try {
      const res = await apiBinCall('POST', { action: 'complete', id: targetId, fgCode: code });
      if (res && res.ok) {
        if (targetId && _activeEmailBinItemId === targetId) {
          _activeEmailBinItemId = '';
          _activeEmailBinItem = null;
        }
        await fetchAndRenderWaEmailBin(true);
        if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.refreshWaStatus) {
          window.WaltonGsheetBridge.refreshWaStatus();
        }
      }
    } catch (e) {}
  }

  async function dismissWaEmailBinItem(id) {
    if (!id) return;
    try {
      const res = await apiBinCall('POST', { action: 'dismiss', id });
      if (res && res.ok) {
        if (_activeEmailBinItemId === id) {
          _activeEmailBinItemId = '';
          _activeEmailBinItem = null;
        }
        await fetchAndRenderWaEmailBin(true);
        if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.refreshWaStatus) {
          window.WaltonGsheetBridge.refreshWaStatus();
        }
      }
    } catch (e) {}
  }

  function initWaEmailBin() {
    const today = getLocalDateISO(new Date());
    const saved = loadWaBinFilters();
    const inpSD = document.getElementById('waBinStartDate');
    const inpST = document.getElementById('waBinStartTime');
    const inpED = document.getElementById('waBinEndDate');
    const inpET = document.getElementById('waBinEndTime');
    if (inpSD) inpSD.value = saved.startDate || today;
    if (inpST) inpST.value = saved.startTime || '00:00';
    if (inpED) inpED.value = saved.endDate || today;
    if (inpET) inpET.value = saved.endTime || '23:59';
    _waBinShowAllDates = Boolean(saved.showAllDates);

    [inpSD, inpST, inpED, inpET].forEach(el => {
      if (!el) return;
      el.addEventListener('change', () => {
        _waBinShowAllDates = false;
        saveWaBinFilters({
          startDate: inpSD ? inpSD.value : today,
          startTime: inpST ? inpST.value : '00:00',
          endDate: inpED ? inpED.value : today,
          endTime: inpET ? inpET.value : '23:59',
          showAllDates: false
        });
        renderWaEmailBin(_waEmailBinItems);
      });
    });

    const btnToday = document.getElementById('btnWaBinPresetToday');
    if (btnToday) btnToday.onclick = () => {
      _waBinShowAllDates = false;
      const d = getLocalDateISO(new Date());
      if (inpSD) inpSD.value = d;
      if (inpED) inpED.value = d;
      if (inpST) inpST.value = '00:00';
      if (inpET) inpET.value = '23:59';
      saveWaBinFilters({ startDate: d, endDate: d, startTime: '00:00', endTime: '23:59', showAllDates: false });
      renderWaEmailBin(_waEmailBinItems);
    };
    const btnYday = document.getElementById('btnWaBinPresetYesterday');
    if (btnYday) btnYday.onclick = () => {
      _waBinShowAllDates = false;
      const dt = new Date(Date.now() - 86400000);
      const d = getLocalDateISO(dt);
      if (inpSD) inpSD.value = d;
      if (inpED) inpED.value = d;
      if (inpST) inpST.value = '00:00';
      if (inpET) inpET.value = '23:59';
      saveWaBinFilters({ startDate: d, endDate: d, startTime: '00:00', endTime: '23:59', showAllDates: false });
      renderWaEmailBin(_waEmailBinItems);
    };
    const btnAll = document.getElementById('btnWaBinPresetAll');
    if (btnAll) btnAll.onclick = () => {
      _waBinShowAllDates = !_waBinShowAllDates;
      saveWaBinFilters({ showAllDates: _waBinShowAllDates });
      renderWaEmailBin(_waEmailBinItems);
    };

    const btnGrpPicker = document.getElementById('btnWaBinGroupPicker');
    const pop = document.getElementById('waBinGroupPopover');
    const inpSearch = document.getElementById('inpWaBinGrpSearch');
    if (btnGrpPicker && pop) {
      btnGrpPicker.onclick = async (e) => {
        e.stopPropagation();
        const opening = pop.style.display !== 'flex';
        pop.style.display = opening ? 'flex' : 'none';
        if (opening) {
          await syncWaConnectionAndGroups(true);
          if (inpSearch) inpSearch.focus();
        }
      };
      document.addEventListener('click', (e) => {
        if (pop.style.display === 'flex' && !pop.contains(e.target) && !btnGrpPicker.contains(e.target)) {
          pop.style.display = 'none';
        }
      });
    }
    const btnGrpClose = document.getElementById('btnWaBinGrpClose');
    if (btnGrpClose && pop) btnGrpClose.onclick = () => { pop.style.display = 'none'; };
    const btnGrpRef = document.getElementById('btnWaBinGrpRefresh');
    if (btnGrpRef) btnGrpRef.onclick = () => syncWaConnectionAndGroups(true);
    if (inpSearch) inpSearch.addEventListener('input', () => renderWaBinGroupCheckList(inpSearch.value));

    const btnSelAll = document.getElementById('btnWaBinGrpSelectAll');
    if (btnSelAll) btnSelAll.onclick = () => {
      const q = (inpSearch ? inpSearch.value : '').trim().toLowerCase();
      const vis = q ? _waKnownGroups.filter(g => (g.name || '').toLowerCase().includes(q)) : _waKnownGroups;
      vis.forEach(g => { if (!_waSelectedGroupIds.includes(g.id)) _waSelectedGroupIds.push(g.id); });
      updateWaGroupPickerLabel();
      saveWaBinFilters({ selectedGroupIds: _waSelectedGroupIds });
      renderWaBinGroupCheckList(q);
      renderWaEmailBin(_waEmailBinItems);
    };
    const btnClr = document.getElementById('btnWaBinGrpClear');
    if (btnClr) btnClr.onclick = () => {
      _waSelectedGroupIds = [];
      updateWaGroupPickerLabel();
      saveWaBinFilters({ selectedGroupIds: [] });
      renderWaBinGroupCheckList(inpSearch ? inpSearch.value : '');
      renderWaEmailBin(_waEmailBinItems);
    };
    const btnSaveGrp = document.getElementById('btnWaBinGrpSave');
    if (btnSaveGrp) btnSaveGrp.onclick = async () => {
      const firstName = (() => {
        if (!_waSelectedGroupIds.length) return '';
        const g = _waKnownGroups.find(x => x.id === _waSelectedGroupIds[0]);
        return g ? g.name : '';
      })();
      saveWaBinFilters({ selectedGroupIds: _waSelectedGroupIds });
      try {
        if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.saveGroupIdsConfig) {
          await window.WaltonGsheetBridge.saveGroupIdsConfig(_waSelectedGroupIds, firstName);
        }
      } catch (e) {}
      if (pop) pop.style.display = 'none';
      showWaBinProgress(`✅ Saved ${_waSelectedGroupIds.length} WhatsApp group(s) for Auto-Sync & Message Fetch.`, 'success');
    };

    const pill = document.getElementById('waBinConnPill');
    if (pill) pill.onclick = () => {
      if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.openModal) window.WaltonGsheetBridge.openModal();
    };

    const btnFetch = document.getElementById('btnWaBinFetchMessages');
    if (btnFetch) btnFetch.onclick = fetchMessagesByDateTimeFilter;

    const btnBulkDraft = document.getElementById('btnWaBinCreateAllDrafts');
    if (btnBulkDraft) btnBulkDraft.onclick = createAllOutlookDrafts;

    const btnRef = document.getElementById('btnRefreshWaEmailBin');
    if (btnRef) btnRef.addEventListener('click', () => {
      syncWaConnectionAndGroups(false);
      fetchAndRenderWaEmailBin(true);
    });

    const btnToggleMsgs = document.getElementById('btnToggleWaBinMessages');
    if (btnToggleMsgs) btnToggleMsgs.addEventListener('click', () => {
      setWaBinMessagesExpanded(!_waBinMessagesExpanded);
    });

    // Review & Edit Modal: Save directly to Microsoft Outlook Drafts folder
    const btnSaveDraftModal = document.getElementById('btnSaveOutlookDraft');
    if (btnSaveDraftModal) {
      btnSaveDraftModal.onclick = async () => {
        const previewEl = document.getElementById('riEmailPreviewContainer');
        const to = (riEmailTo && riEmailTo.value.trim()) || '';
        const cc = (riEmailCc && riEmailCc.value.trim()) || DEFAULT_RI_CC_EMAILS;
        const subject = (riEmailSubject && riEmailSubject.value.trim()) || (currentFloorObsData ? buildRiEmailSubject() : 'Physical BOM Observation Report');
        const htmlBody = currentFloorObsData ? buildRiEmailHtml() : (previewEl ? previewEl.innerHTML : '');
        if (!htmlBody) {
          alert('No email content ready yet. Please generate a report or select a message first.');
          return;
        }
        const origHtml = btnSaveDraftModal.innerHTML;
        btnSaveDraftModal.disabled = true;
        btnSaveDraftModal.innerHTML = '<span>⏳</span> Saving Draft...';
        try {
          if (_activeEmailBinItem) {
            await saveSingleBinItemDraft(_activeEmailBinItem, {
              allowDuplicateConfirm: true,
              customPayload: { to, cc, subject, htmlBody }
            });
          } else {
            const res = await postToOutlookApi({ to, cc, subject, htmlBody, saveAsDraft: true });
            if (res && res.success) {
              showWaBinProgress(`✅ Saved Draft directly to Microsoft Outlook Drafts folder: "${subject}"`, 'success');
              if (window.WaltonGsheetBridge && window.WaltonGsheetBridge.showWaNotificationToast) {
                window.WaltonGsheetBridge.showWaNotificationToast('Saved to Outlook Drafts!', subject, 'success', 8000);
              }
            } else {
              alert('Could not save Outlook Draft: ' + ((res && res.error) || 'Check Outlook Desktop & start_server.bat'));
            }
          }
        } finally {
          btnSaveDraftModal.disabled = false;
          btnSaveDraftModal.innerHTML = origHtml;
        }
      };
    }

    const selSort = document.getElementById('waBinSortSelect');
    if (selSort) {
      if (saved.sortMode) _waBinSortMode = saved.sortMode;
      selSort.value = _waBinSortMode;
      selSort.onchange = () => {
        _waBinSortMode = selSort.value || 'date_desc';
        saveWaBinFilters({ sortMode: _waBinSortMode });
        renderWaEmailBin(_waEmailBinItems);
      };
    }

    const selCostMonth = document.getElementById('waCostMonthSelect');
    if (selCostMonth) {
      selCostMonth.onchange = () => {
        _waSelectedCostMonth = selCostMonth.value;
        renderMonthlyCostSavingSummary(_waEmailBinItems);
      };
    }

    const btnToggleCost = document.getElementById('btnToggleCostDetails');
    const costDetailsWrap = document.getElementById('waCostSavingDetailsWrap');
    if (btnToggleCost && costDetailsWrap) {
      btnToggleCost.onclick = () => {
        const opening = costDetailsWrap.style.display === 'none' || !costDetailsWrap.style.display;
        costDetailsWrap.style.display = opening ? 'block' : 'none';
        btnToggleCost.textContent = opening ? '📊 Hide Saving Details ▴' : '📊 View Saving Details ▾';
      };
    }

    // Listen for live RBAC topic permission updates & WhatsApp group changes
    window.addEventListener('message', (ev) => {
      if (!ev || !ev.data) return;
      if (ev.data.type === 'walton-rbac-topics') {
        _waVerifierPerm = {
          isOwner: Boolean(ev.data.isOwner),
          isGuest: Boolean(ev.data.isGuest),
          allowedTopics: Array.isArray(ev.data.allowedTopics) ? [...ev.data.allowedTopics] : ['observation']
        };
        applyVerifierTopicPermissions();
        renderWaEmailBin(_waEmailBinItems);
      } else if (ev.data.type === 'walton-wa-groups-updated') {
        const newGid = String(ev.data.groupId || '').trim();
        if (newGid && !_waSelectedGroupIds.includes(newGid)) {
          _waSelectedGroupIds.push(newGid);
          saveWaBinFilters({ selectedGroupIds: _waSelectedGroupIds });
        }
        syncWaConnectionAndGroups(true).then(() => renderWaEmailBin(_waEmailBinItems));
      }
    });

    applyVerifierTopicPermissions();
    syncWaConnectionAndGroups(false);
    fetchAndRenderWaEmailBin(true);
    if (_waEmailBinPollTimer) clearInterval(_waEmailBinPollTimer);
    _waEmailBinPollTimer = setInterval(() => {
      if (!_waBulkDraftRunning) {
        fetchAndRenderWaEmailBin(false);
        syncWaConnectionAndGroups(false);
      }
    }, 6000);
  }

  // -------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
