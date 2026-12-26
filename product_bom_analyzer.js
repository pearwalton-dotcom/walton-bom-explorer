/**
 * Walton BOM Automation & Intelligence System
 * Module: Product-Wise BOM Analysis Engine (product_bom_analyzer.js)
 *
 * Scans all Active Finished Goods (FG) and Semi-Finished Goods (SFG) BOM records,
 * dynamically detects product categories & variants, and performs centralized mapping:
 * Product -> RM Code -> RM Name/Variant -> FG/SFG -> BOM Quantity -> Price -> BOM Value
 *
 * Includes:
 * - Dynamic category auto-detection & smart typeahead suggestions
 * - Management Summary KPI Cards (Unique RMs, Variants, FG/SFG count, Total BOM Value)
 * - Multi-dimensional filtered & sortable table with column visibility & pagination
 * - Expandable RM Details modal with complete FG/SFG usage tree
 * - "Similar RM / Possible Duplicate" intelligent detection
 * - Price spread comparison (Lowest, Highest, Diff, Diff %)
 * - Interactive visual relationship flow (Product -> RM -> FG/SFG)
 * - Export to Excel (.xlsx via SheetJS)
 */

(function(window) {
  'use strict';

  // Standard Oracle EBS / Walton Active BOM Finished Goods (FG) and Semi-Finished Goods (SFG) Products
  const FG_PRODUCTS = [
    'AIR CONDITIONER',
    'BOLT',
    'CABLE',
    'ELECTRIC CONDUIT',
    'FREEZER',
    'MOLD',
    'REFRIGERATOR',
    'REMOTE',
    'SAMPLE AC',
    'SCREW',
    'SPARE PARTS',
    'SPARE PARTS & OTHERS',
    'SS-PIANO SERIES',
    'VRF AIR CONDITIONER'
  ];

  const SFG_PRODUCTS = [
    'ABS',
    'AIR CONDITIONER',
    'BARCODE',
    'BELT',
    'BLENDER',
    'CABLE',
    'CARTON',
    'CHEMICAL',
    'COMPOUND',
    'COMPRESSOR JACKET',
    'COOLING',
    'CRANKCASE',
    'DOOR SHEET',
    'EXTRUSION',
    'FOAM',
    'FRIDGE LOGO',
    'FRIDGE POWER CORD',
    'GRANULE',
    'PIPE',
    'PLASTIC',
    'PLASTIC PART',
    'POLYMER',
    'POLYTHENE',
    'POWER CABLE',
    'PP',
    'SCREW',
    'SERVICE CABLE',
    'SHEET METAL',
    'SPARE PARTS',
    'SPRING',
    'STICKER',
    'STRAINER',
    'SUPER WIRE',
    'TAPE',
    'THINNER',
    'TUBE',
    'WIRE'
  ];

  // Private state
  const state = {
    isInitialized: false,
    selectedCategory: 'ALL',     // 'ALL' | 'FG' | 'SFG'
    selectedProduct: 'ALL',      // 'ALL' or specific product minor category
    selectedGroup: 'ALL',        // 'ALL' or specific Google Sheet group name
    activeProduct: 'All Active BOMs', // Display title
    detectedCategories: [],     // Array of { key, label, countRms, countModels, sampleCodes }
    categoryIndex: {},          // key -> category obj
    allMappedItems: [],         // All raw line items for activeProduct & category
    filteredItems: [],          // After active filters applied
    activeFilter: {
      category: '',
      org: 'ALL',
      group: 'ALL',
      rmCode: '',
      rmName: '',
      variant: 'ALL',
      fgSfg: 'ALL',
      fgSfgCode: '',
      modelName: '',
      tableSearch: ''
    },
    sortColumn: 'val',
    sortAsc: false,
    currentPage: 1,
    pageSize: 25,
    activeSubView: 'table', // 'table' | 'duplicates' | 'price' | 'flow'
    similarClusters: [],    // Clusters of similar/duplicate RMs
    priceStats: null,       // Price spread statistics
    colVisibility: {
      rmCode: true,
      rmName: true,
      variant: true,
      fgSfg: true,
      fgSfgCode: true,
      pModel: true,
      qty: true,
      uom: true,
      price: true,
      val: true,
      actions: true
    }
  };

  /**
   * Dynamically populates the Product (Item Minor Category) dropdown based on Select Category (FG / SFG / ALL)
   */
  function populateProductDropdown() {
    const selCat = document.getElementById('prodSelectCategory');
    const selProd = document.getElementById('prodSelectMinorCategory');
    if (!selProd) return;

    const currentCat = selCat ? selCat.value : (state.selectedCategory || 'ALL');
    let productList = [];

    if (currentCat === 'FG') {
      productList = [...FG_PRODUCTS];
    } else if (currentCat === 'SFG') {
      productList = [...SFG_PRODUCTS];
    } else {
      const set = new Set([...FG_PRODUCTS, ...SFG_PRODUCTS]);
      productList = Array.from(set).sort();
    }

    let html = `<option value="ALL">All Item Minor Category</option>`;
    productList.forEach(p => {
      const isSel = (state.selectedProduct && state.selectedProduct.toUpperCase() === p.toUpperCase()) ? 'selected' : '';
      html += `<option value="${escapeHtml(p)}" ${isSel}>${escapeHtml(p)}</option>`;
    });

    selProd.innerHTML = html;
  }

  /**
   * Populates the Material Group dropdowns (#prodSelectGroup and #prodFilterGroup)
   * using UNIQUE Oracle EBS Minor Category values from window.EBS_MINOR_CATEGORIES_LIST
   * (falls back to window.RM_GROUPS_LIST only if EBS minor catalog is unavailable).
   */
  function populateGroupDropdown() {
    const selGroup = document.getElementById('prodSelectGroup');
    const filterGroup = document.getElementById('prodFilterGroup');
    const hasEbs = (typeof window !== 'undefined' && Array.isArray(window.EBS_MINOR_CATEGORIES_LIST) && window.EBS_MINOR_CATEGORIES_LIST.length > 0);
    const groups = hasEbs
      ? Array.from(new Set(window.EBS_MINOR_CATEGORIES_LIST.map(g => String(g || '').trim().toUpperCase()).filter(Boolean))).sort()
      : ((typeof window !== 'undefined' && Array.isArray(window.RM_GROUPS_LIST)) ? window.RM_GROUPS_LIST : []);
    const counts = (hasEbs && window.EBS_MINOR_META && window.EBS_MINOR_META.counts) ? window.EBS_MINOR_META.counts : {};

    if (selGroup) {
      let html = hasEbs
        ? `<option value="ALL">All EBS Minor Categories (${groups.length} Unique)</option>`
        : '<option value="ALL">All Groups (Google Sheet Mapped)</option>';
      groups.forEach(g => {
        const isSel = (state.selectedGroup && state.selectedGroup.toUpperCase() === g.toUpperCase()) ? 'selected' : '';
        const cntLabel = counts[g] ? ` (${counts[g]})` : '';
        html += `<option value="${escapeHtml(g)}" ${isSel}>${escapeHtml(g)}${cntLabel}</option>`;
      });
      selGroup.innerHTML = html;
      selGroup.value = state.selectedGroup || 'ALL';
    }

    if (filterGroup) {
      let fHtml = hasEbs ? `<option value="ALL">All Minor Categories (${groups.length})</option>` : '<option value="ALL">All Groups</option>';
      groups.forEach(g => {
        const isSel = (state.activeFilter && state.activeFilter.group && state.activeFilter.group.toUpperCase() === g.toUpperCase()) ? 'selected' : '';
        fHtml += `<option value="${escapeHtml(g)}" ${isSel}>${escapeHtml(g)}</option>`;
      });
      filterGroup.innerHTML = fHtml;
      filterGroup.value = (state.activeFilter && state.activeFilter.group) || 'ALL';
    }
  }

  // Helper to safely access where-used active BOM dataset
  function getWhereUsedData() {
    if (typeof window !== 'undefined' && window.RM_WHERE_USED_DATA) return window.RM_WHERE_USED_DATA;
    if (typeof RM_WHERE_USED_DATA !== 'undefined' && RM_WHERE_USED_DATA) return RM_WHERE_USED_DATA;
    return null;
  }

  // Helper formatting functions
  function formatNum(num, dec = 2) {
    if (num === null || num === undefined || isNaN(num)) return '0.00';
    return Number(num).toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec
    });
  }

  function formatCurrency(num, dec = 2) {
    return '৳' + formatNum(num, dec);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Common stop-words for category detection
  const STOPWORDS = new Set([
    'for', 'with', 'and', 'the', 'type', 'part', 'side', 'color', 'model',
    'walton', 'size', 'standard', 'common', 'white', 'black', 'blue',
    'gray', 'grey', 'made', 'used', 'from', 'each', 'high', 'item', 'unit',
    'main', 'only', 'total', 'like', 'back', 'top', 'bottom', 'left', 'right'
  ]);

  /**
   * Scan all active RM metadata from window.RM_WHERE_USED_DATA and build dynamic category index.
   */
  function buildCategoryIndex() {
    const data = getWhereUsedData();
    if (!data || !data.meta) return;

    const catMap = new Map();
    const usages = data.usages || {};

    for (const [code, meta] of Object.entries(data.meta)) {
      const name = meta[0] || '';
      // Clean name of special punctuation
      const clean = name.replace(/[\(\)\[\]\/\,\-\:\*\.]/g, ' ');
      const words = clean.split(/\s+/).map(w => w.trim()).filter(w => w.length > 2);

      const usageList = usages[code] || [];
      const modelCount = usageList.length;

      for (let i = 0; i < words.length; i++) {
        const w1 = words[i].toLowerCase();
        if (STOPWORDS.has(w1) || /^\d+$/.test(w1)) continue;

        // 1-word candidate
        if (!catMap.has(w1)) {
          catMap.set(w1, {
            key: w1,
            label: words[i].charAt(0).toUpperCase() + words[i].slice(1),
            codes: new Set(),
            models: new Set()
          });
        }
        const c1 = catMap.get(w1);
        c1.codes.add(code);
        usageList.forEach(u => c1.models.add(u[3]));

        // 2-word phrase candidate
        if (i + 1 < words.length) {
          const w2 = words[i + 1].toLowerCase();
          if (!STOPWORDS.has(w2) && !/^\d+$/.test(w2)) {
            const phraseKey = `${w1} ${w2}`;
            if (!catMap.has(phraseKey)) {
              catMap.set(phraseKey, {
                key: phraseKey,
                label: `${words[i].charAt(0).toUpperCase() + words[i].slice(1)} ${words[i + 1].charAt(0).toUpperCase() + words[i + 1].slice(1)}`,
                codes: new Set(),
                models: new Set()
              });
            }
            const c2 = catMap.get(phraseKey);
            c2.codes.add(code);
            usageList.forEach(u => c2.models.add(u[3]));
          }
        }
      }
    }

    // Convert map to sorted array (minimum 2 RM codes)
    const list = [];
    for (const [k, v] of catMap.entries()) {
      if (v.codes.size >= 2) {
        list.push({
          key: k,
          label: v.label,
          countRms: v.codes.size,
          countModels: v.models.size,
          sampleCodes: Array.from(v.codes).slice(0, 5)
        });
      }
    }

    // Sort by RM count descending, then models count
    list.sort((a, b) => b.countRms - a.countRms || b.countModels - a.countModels);

    state.detectedCategories = list;
    state.categoryIndex = {};
    list.forEach(c => { state.categoryIndex[c.key] = c; });
  }

  /**
   * Smart variant extractor from RM name & parent FG/SFG capacity.
   */
  function extractVariant(rmName, parentSize = '') {
    if (!rmName) return parentSize || 'Standard';
    const tokens = [];

    // 1. Capacity / Ton e.g. 1.5 Ton, 1.5T, 12K, 18K, 24K, 30K
    const mTon = rmName.match(/\b(?:\d+(?:\.\d+)?)\s*(?:Ton|TR|HP|kW)\b|\b(?:09|12|15|18|20|24|27|30|36|42|48|60)K\b|\b(?:\d+(?:\.\d+)?)\s*T\b/gi);
    if (mTon) tokens.push(...mTon);

    // 2. Physical Dimensions e.g. 7mm, 5mm, 10mm, (146X8)mm, M4x12, 1/2", 3/8"
    const mDim = rmName.match(/\(?\d+(?:\.\d+)?\s*[xX*]\s*\d+(?:\.\d+)?\)?\s*mm|\b\d+(?:\.\d+)?\s*mm\b|\bM\d+(?:\.\d+)?\s*(?:[xX*]\s*\d+)?\b|\b\d+(?:\.\d+)?\s*t\b|\b\d+\/\d+["\']?\b/gi);
    if (mDim) tokens.push(...mDim);

    // 3. Electrical / Technical Specs e.g. 35W, 35Watt, 450V, 5uF, 2.5 kv
    const mElec = rmName.match(/\b\d+(?:\.\d+)?\s*(?:W|Watt|Watts|V|Volt|Volts|uF|mfd|kV|A|Amp)\b/gi);
    if (mElec) tokens.push(...mElec);

    // 4. Special Tech / Material e.g. Microchannel, MFC, Inverter, Non-Inv, Copper, Aluminium
    const mSpec = rmName.match(/\b(MFC|Microchannel|Inverter|Non-?Inv|Copper|Aluminium|Aluminum)\b/gi);
    if (mSpec) tokens.push(...mSpec);

    // De-duplicate preserving order
    const seen = new Set();
    const cleanTokens = [];
    for (const t of tokens) {
      const clean = t.replace(/[()]/g, '').trim();
      const lower = clean.toLowerCase();
      if (!seen.has(lower) && clean.length > 0) {
        seen.add(lower);
        cleanTokens.push(clean);
      }
    }

    if (cleanTokens.length > 0) {
      return cleanTokens.join(' / ');
    }

    if (parentSize && parentSize !== '-') {
      return parentSize;
    }

    return 'Standard';
  }

  /**
   * Search / Auto-suggest product categories based on user query
   */
  function searchCategories(query, limit = 20) {
    const q = (query || '').trim().toLowerCase();
    if (!q) return state.detectedCategories.slice(0, limit);

    const exactStart = [];
    const contains = [];

    for (const cat of state.detectedCategories) {
      const k = cat.key;
      const l = cat.label.toLowerCase();
      if (k.startsWith(q) || l.startsWith(q)) {
        exactStart.push(cat);
      } else if (k.includes(q) || l.includes(q)) {
        contains.push(cat);
      }
      if (exactStart.length + contains.length >= limit * 2) break;
    }

    return [...exactStart, ...contains].slice(0, limit);
  }

  /**
   * Main Mapping: Load all RMs and usages from the 3 Active BOM files (RAC.xls, CAC.xls, Chiller.xls)
   * dynamically filtered by Select Category (Finished Goods / Semi Finished Goods), Product, and Material Group.
   */
  function mapProductData(productKeyword, categoryFilter, groupFilter) {
    const data = getWhereUsedData();
    if (!data || !data.meta) return;

    if (categoryFilter !== undefined && categoryFilter !== null) {
      state.selectedCategory = categoryFilter;
      const elCat = document.getElementById('prodSelectCategory');
      if (elCat && elCat.value !== categoryFilter) {
        elCat.value = categoryFilter;
      }
    }
    const activeCat = state.selectedCategory || 'ALL';

    if (groupFilter !== undefined && groupFilter !== null) {
      state.selectedGroup = groupFilter;
      const elGrp = document.getElementById('prodSelectGroup');
      if (elGrp && elGrp.value !== groupFilter) {
        elGrp.value = groupFilter;
      }
    }
    const activeGroup = state.selectedGroup || 'ALL';

    // Normalize product keyword
    let term = (productKeyword !== undefined && productKeyword !== null ? String(productKeyword) : (state.selectedProduct || 'ALL')).trim();
    if (term === '' || term.toLowerCase() === 'all' || term.toLowerCase() === 'all item minor category') {
      term = 'ALL';
    }
    state.selectedProduct = term;

    // Display title
    let titleText = 'All Active BOM Records';
    if (activeGroup !== 'ALL') {
      titleText = `EBS Minor Category: ${activeGroup}`;
    } else if (term !== 'ALL') {
      titleText = term;
    }
    state.activeProduct = titleText;

    const titleEl = document.getElementById('prodAnalysisTitleProduct');
    if (titleEl) {
      if (activeGroup !== 'ALL') {
        titleEl.textContent = `MINOR CAT: ${activeGroup.toUpperCase()}`;
      } else if (term !== 'ALL') {
        titleEl.textContent = term.toUpperCase();
      } else {
        titleEl.textContent = 'ALL ACTIVE BOMS';
      }
    }

    const termUpper = term.toUpperCase();
    const isAll = term === 'ALL';
    const tokens = isAll ? [] : termUpper.split(/\s+/).filter(Boolean);

    // Build flattened line-item rows from the 3 Active BOM reports (RAC.xls, CAC.xls, Chiller.xls)
    const flatRows = [];
    const matchedRMs = [];
    const seenRmCodes = new Set();

    for (const [code, meta] of Object.entries(data.meta)) {
      const rmName = meta[0] || '';
      const rmNameUpper = rmName.toUpperCase();
      const usages = (data.usages && data.usages[code]) ? data.usages[code] : [];

      // Determine exact Oracle EBS Minor Category (fallback to RM Group map if code not found)
      const itemGroup = (typeof window.getEbsMinorCategory === 'function')
        ? window.getEbsMinorCategory(code, rmName)
        : ((typeof window.getRmGroup === 'function') ? window.getRmGroup(code, rmName) : 'UNSPECIFIED');

      // 0. Primary Material Group filter check
      if (activeGroup !== 'ALL' && itemGroup.toUpperCase() !== activeGroup.toUpperCase()) {
        continue;
      }

      usages.forEach(u => {
        // u = [ org, pType, pSize, pCode, pModel, uom, ver, subInv, loc, qty, price, val ]
        const org = u[0] || 'RAC';
        const pType = (u[1] || 'FINISHED GOODS').toUpperCase();
        const isSfg = pType.includes('SEMI') || pType === 'SA';
        const isFg = !isSfg;
        const pTypeShort = isSfg ? 'SFG' : 'FG';

        // 1. Category Filter check (FG / SFG / ALL)
        if (activeCat === 'FG' && !isFg) return;
        if (activeCat === 'SFG' && !isSfg) return;

        // 2. Product Filter check (Item Minor Category / Model Name / Component Keyword)
        const pModel = u[4] || '';
        const pModelUpper = pModel.toUpperCase();
        const pCode = u[3] || '';

        let isMatch = isAll;
        if (!isMatch) {
          if (termUpper === 'TUBE' || termUpper === 'PIPE') {
            isMatch = rmNameUpper.includes('TUBE') || rmNameUpper.includes('PIPE') || pModelUpper.includes('TUBE') || pModelUpper.includes('PIPE');
          } else if (termUpper === 'SCREW' || termUpper === 'BOLT') {
            isMatch = rmNameUpper.includes('SCREW') || rmNameUpper.includes('BOLT') || pModelUpper.includes('SCREW') || pModelUpper.includes('BOLT');
          } else if (termUpper === 'FOAM' || termUpper === 'INSULATION') {
            isMatch = rmNameUpper.includes('FOAM') || rmNameUpper.includes('INSULATION') || pModelUpper.includes('FOAM') || pModelUpper.includes('INSULATION');
          } else if (termUpper === 'CABLE' || termUpper === 'WIRE') {
            isMatch = rmNameUpper.includes('CABLE') || rmNameUpper.includes('WIRE') || pModelUpper.includes('CABLE') || pModelUpper.includes('WIRE');
          } else {
            isMatch = rmNameUpper.includes(termUpper) || pModelUpper.includes(termUpper) || code.includes(termUpper) || pCode.includes(termUpper);
            if (!isMatch && tokens.length > 1) {
              isMatch = tokens.every(tok => rmNameUpper.includes(tok) || pModelUpper.includes(tok));
            }
          }
        }

        if (isMatch) {
          if (!seenRmCodes.has(code)) {
            seenRmCodes.add(code);
            matchedRMs.push({
              code,
              name: rmName,
              group: itemGroup,
              uom: meta[1] || 'PCS',
              price: parseFloat(meta[2]) || 0,
              usages
            });
          }

          const pSize = (u[2] && u[2] !== '-') ? u[2] : '';
          const uom = u[5] || meta[1] || 'PCS';
          const ver = u[6] || 'Standard';
          const subInv = u[7] || '';
          const loc = u[8] || '';
          const qty = parseFloat(u[9]) || 0;
          const price = (u[10] !== undefined && u[10] !== null) ? parseFloat(u[10]) : (parseFloat(meta[2]) || 0);
          const val = qty * price;
          const variant = extractVariant(rmName, pSize);

          flatRows.push({
            rmCode: code,
            rmName,
            group: itemGroup,
            category: isAll ? pTypeShort : term,
            variant,
            pType,
            pTypeShort,
            pCode,
            pModel,
            pSize,
            uom,
            ver,
            subInv,
            loc,
            qty,
            price,
            val,
            org
          });
        }
      });
    }

    state.allMappedItems = flatRows;

    // Build similar RM / duplicate clusters
    detectSimilarAndDuplicateRMs(matchedRMs);

    // Compute price spread stats
    computePriceComparisonStats(matchedRMs);

    // Populate variant filter options
    populateVariantFilterOptions();

    // Reset pagination and apply filters
    state.currentPage = 1;
    applyFilters();
  }

  /**
   * Detect Similar RMs & Possible Duplicates within the selected product.
   */
  function detectSimilarAndDuplicateRMs(matchedRMs) {
    const clusterMap = new Map();

    matchedRMs.forEach(rm => {
      // Normalize RM name for fuzzy spec clustering
      let s = rm.name.toLowerCase();
      s = s.replace(/[\(\)\[\]\/\,\-\:\*\.]/g, ' ');
      s = s.replace(/\bassy\b/g, 'assembly');
      s = s.replace(/\bcmn\b/g, 'common');
      s = s.replace(/\binv\b/g, 'inverter');
      s = s.replace(/\bnon inv\b/g, 'non inverter');
      s = s.replace(/\bton\b/g, 't');
      s = s.replace(/\btr\b/g, 't');
      s = s.replace(/\s+/g, ' ').trim();

      const words = s.split(' ').filter(w => w.length > 1 && !STOPWORDS.has(w));
      words.sort();
      const clusterKey = words.join(' ');

      if (!clusterMap.has(clusterKey)) {
        clusterMap.set(clusterKey, []);
      }
      clusterMap.get(clusterKey).push(rm);
    });

    const duplicates = [];
    for (const [key, rms] of clusterMap.entries()) {
      if (rms.length > 1) {
        const prices = rms.map(r => r.price).filter(p => p > 0);
        const minP = prices.length ? Math.min(...prices) : 0;
        const maxP = prices.length ? Math.max(...prices) : 0;
        const diff = maxP - minP;
        const diffPct = minP > 0 ? (diff / minP) * 100 : 0;

        duplicates.push({
          clusterKey: key,
          rms,
          minPrice: minP,
          maxPrice: maxP,
          priceDiff: diff,
          priceDiffPct: diffPct,
          totalUsages: rms.reduce((acc, r) => acc + (r.usages ? r.usages.length : 0), 0)
        });
      }
    }

    // Sort by largest price difference % descending
    duplicates.sort((a, b) => b.priceDiffPct - a.priceDiffPct);
    state.similarClusters = duplicates;
  }

  /**
   * Calculate price spread statistics across the product and by variant.
   */
  function computePriceComparisonStats(matchedRMs) {
    if (matchedRMs.length === 0) {
      state.priceStats = null;
      return;
    }

    const prices = matchedRMs.map(r => r.price).filter(p => p > 0);
    const minPrice = prices.length ? Math.min(...prices) : 0;
    const maxPrice = prices.length ? Math.max(...prices) : 0;
    const diff = maxPrice - minPrice;
    const diffPct = minPrice > 0 ? (diff / minPrice) * 100 : 0;

    // Variant breakdown
    const variantMap = new Map();
    matchedRMs.forEach(rm => {
      const v = extractVariant(rm.name);
      if (!variantMap.has(v)) {
        variantMap.set(v, []);
      }
      variantMap.get(v).push(rm);
    });

    const variantBreakdown = [];
    for (const [variant, rms] of variantMap.entries()) {
      const vPrices = rms.map(r => r.price).filter(p => p > 0);
      const vMin = vPrices.length ? Math.min(...vPrices) : 0;
      const vMax = vPrices.length ? Math.max(...vPrices) : 0;
      const vDiff = vMax - vMin;
      const vDiffPct = vMin > 0 ? (vDiff / vMin) * 100 : 0;
      const avgP = vPrices.length ? (vPrices.reduce((a, b) => a + b, 0) / vPrices.length) : 0;

      variantBreakdown.push({
        variant,
        rmCount: rms.length,
        minPrice: vMin,
        maxPrice: vMax,
        avgPrice: avgP,
        diff: vDiff,
        diffPct: vDiffPct,
        rms
      });
    }

    variantBreakdown.sort((a, b) => b.rmCount - a.rmCount);

    state.priceStats = {
      minPrice,
      maxPrice,
      priceDiff: diff,
      priceDiffPct: diffPct,
      variantBreakdown
    };
  }

  /**
   * Populate Type / Variant select filter dynamically based on current product.
   */
  function populateVariantFilterOptions() {
    const sel = document.getElementById('prodFilterVariant');
    if (!sel) return;

    const variants = new Set();
    state.allMappedItems.forEach(it => {
      if (it.variant) variants.add(it.variant);
    });

    const sorted = Array.from(variants).sort();
    let opts = '<option value="ALL">All Types / Variants</option>';
    sorted.forEach(v => {
      opts += `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`;
    });

    sel.innerHTML = opts;
    sel.value = state.activeFilter.variant || 'ALL';
  }

  /**
   * Filter and sort active dataset.
   */
  function applyFilters() {
    const f = state.activeFilter;
    const catF = (f.category || '').toLowerCase().trim();
    const orgF = (f.org || 'ALL');
    const groupF = (f.group || 'ALL');
    const rmCodeF = (f.rmCode || '').toLowerCase().trim();
    const rmNameF = (f.rmName || '').toLowerCase().trim();
    const fgSfgF = f.fgSfg;
    const fgSfgCodeF = (f.fgSfgCode || '').toLowerCase().trim();
    const modelNameF = (f.modelName || '').toLowerCase().trim();
    const searchF = (f.tableSearch || '').toLowerCase().trim();
    const variantF = f.variant;

    const filtered = state.allMappedItems.filter(item => {
      if (catF && !item.category.toLowerCase().includes(catF)) return false;
      if (orgF !== 'ALL' && (item.org || '').toUpperCase() !== orgF.toUpperCase()) return false;
      if (groupF !== 'ALL' && item.group.toUpperCase() !== groupF.toUpperCase()) return false;
      if (rmCodeF && !item.rmCode.toLowerCase().includes(rmCodeF)) return false;
      if (rmNameF && !item.rmName.toLowerCase().includes(rmNameF)) return false;
      if (variantF !== 'ALL' && item.variant !== variantF) return false;
      if (fgSfgF === 'FG' && item.pTypeShort !== 'FG') return false;
      if (fgSfgF === 'SFG' && item.pTypeShort !== 'SFG') return false;
      if (fgSfgCodeF && !item.pCode.toLowerCase().includes(fgSfgCodeF)) return false;
      if (modelNameF && !item.pModel.toLowerCase().includes(modelNameF)) return false;

      if (searchF) {
        const text = `${item.rmCode} ${item.group} ${item.rmName} ${item.variant} ${item.org} ${item.ver} ${item.pCode} ${item.pModel} ${item.uom}`.toLowerCase();
        if (!text.includes(searchF)) return false;
      }

      return true;
    });

    // Sorting
    filtered.sort((a, b) => {
      let va = a[state.sortColumn];
      let vb = b[state.sortColumn];

      if (typeof va === 'string') va = va.toLowerCase();
      if (typeof vb === 'string') vb = vb.toLowerCase();

      if (va < vb) return state.sortAsc ? -1 : 1;
      if (va > vb) return state.sortAsc ? 1 : -1;
      return 0;
    });

    state.filteredItems = filtered;

    // Render all views
    renderKPICards();
    renderCurrentSubView();
  }

  /**
   * Render dynamic management summary KPI cards at top.
   */
  function renderKPICards() {
    const uniqueRMs = new Set();
    const uniqueVariants = new Set();
    const uniqueModels = new Set();
    let fgCount = 0;
    let sfgCount = 0;
    let totalBOMValue = 0;

    state.filteredItems.forEach(item => {
      uniqueRMs.add(item.rmCode);
      if (item.variant) uniqueVariants.add(item.variant);
      if (item.pCode && item.pCode !== '-') {
        uniqueModels.add(item.pCode);
        if (item.pTypeShort === 'SFG') sfgCount++;
        else fgCount++;
      }
      totalBOMValue += (item.val || 0);
    });

    // Card 1 – Unique RM Codes
    const elRMs = document.getElementById('prodKpiUniqueRms');
    if (elRMs) elRMs.textContent = formatNum(uniqueRMs.size, 0);

    // Card 2 – Product Types / Variants
    const elVars = document.getElementById('prodKpiVariants');
    if (elVars) elVars.textContent = formatNum(uniqueVariants.size, 0);

    // Card 3 – FG/SFG Usage
    const elModels = document.getElementById('prodKpiModels');
    if (elModels) elModels.textContent = formatNum(uniqueModels.size, 0);

    const elModelSub = document.getElementById('prodKpiModelsSub');
    if (elModelSub) {
      elModelSub.textContent = `${fgCount} FG rows • ${sfgCount} SFG rows`;
    }

    // Card 4 – Total BOM Value
    const elVal = document.getElementById('prodKpiTotalValue');
    if (elVal) elVal.textContent = formatCurrency(totalBOMValue, 2);

    // Update product title tag
    const elTitle = document.getElementById('prodAnalysisTitleProduct');
    if (elTitle) {
      elTitle.textContent = (state.activeProduct || 'All').toUpperCase();
    }

    // Update duplicates badge counter
    const dupBadge = document.getElementById('prodSubNavDuplicatesCount');
    if (dupBadge) {
      dupBadge.textContent = state.similarClusters.length;
      dupBadge.style.display = state.similarClusters.length > 0 ? 'inline-block' : 'none';
    }
  }

  /**
   * Render the currently active sub-view tab.
   */
  function renderCurrentSubView() {
    const tabTable = document.getElementById('prodSubViewTable');
    const tabDups = document.getElementById('prodSubViewDuplicates');
    const tabPrice = document.getElementById('prodSubViewPrice');
    const tabFlow = document.getElementById('prodSubViewFlow');

    if (tabTable) tabTable.style.display = state.activeSubView === 'table' ? 'block' : 'none';
    if (tabDups) tabDups.style.display = state.activeSubView === 'duplicates' ? 'block' : 'none';
    if (tabPrice) tabPrice.style.display = state.activeSubView === 'price' ? 'block' : 'none';
    if (tabFlow) tabFlow.style.display = state.activeSubView === 'flow' ? 'block' : 'none';

    // Update tab button active states
    document.querySelectorAll('.prod-sub-tab-btn').forEach(btn => {
      const view = btn.getAttribute('data-view');
      if (view === state.activeSubView) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    if (state.activeSubView === 'table') {
      renderTable();
    } else if (state.activeSubView === 'duplicates') {
      renderDuplicatesView();
    } else if (state.activeSubView === 'price') {
      renderPriceComparisonView();
    } else if (state.activeSubView === 'flow') {
      renderRelationshipFlowView();
    }
  }

  /**
   * Render Detailed Product Analysis Table with pagination, column toggles, and sorting.
   */
  function renderTable() {
    const tbody = document.getElementById('prodAnalysisTableBody');
    if (!tbody) return;

    const total = state.filteredItems.length;
    const pageSize = state.pageSize === -1 ? total : state.pageSize;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    if (state.currentPage > totalPages) state.currentPage = totalPages;
    if (state.currentPage < 1) state.currentPage = 1;

    const startIdx = (state.currentPage - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, total);
    const pageRows = state.filteredItems.slice(startIdx, endIdx);

    // Update Showing counters
    const elStart = document.getElementById('prodPageStart');
    const elEnd = document.getElementById('prodPageEnd');
    const elTotal = document.getElementById('prodPageTotal');
    if (elStart) elStart.textContent = total === 0 ? '0' : String(startIdx + 1);
    if (elEnd) elEnd.textContent = String(endIdx);
    if (elTotal) elTotal.textContent = String(total);

    if (pageRows.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="13" style="text-align: center; padding: 48px 16px;">
            <div style="font-size: 32px; margin-bottom: 8px;">🔍</div>
            <div class="prod-empty-title">No matching BOM records found</div>
            <div class="prod-empty-sub">Try adjusting your search criteria, product selection, or filters.</div>
          </td>
        </tr>
      `;
      renderPagination(0, 1);
      return;
    }

    let html = '';
    pageRows.forEach((row, idx) => {
      const sl = startIdx + idx + 1;
      const typeBadgeClass = row.pTypeShort === 'SFG' ? 'badge-type-sfg' : 'badge-type-fg';
      const orgBadgeClass = row.org === 'RAC' ? 'badge-org-rac' : (row.org === 'CAC' ? 'badge-org-cac' : 'badge-org-chiller');

      html += `
        <tr class="prod-table-row">
          <td class="prod-row-sl">${sl}</td>
          
          <!-- RM Code (Clickable) -->
          <td style="text-align: center;">
            <button type="button" class="btn-rm-code-pill" onclick="window.ProductBomAnalyzer.openRmDetailModal('${escapeHtml(row.rmCode)}')" title="Click to inspect complete BOM usage breakdown for RM ${escapeHtml(row.rmCode)}">
              <span>🔬</span> ${escapeHtml(row.rmCode)}
            </button>
          </td>

          <!-- Material Group (Oracle EBS Minor Category) -->
          <td style="text-align: center;">
            <span class="prod-group-pill" title="EBS Minor Category: ${escapeHtml(row.group)}">${escapeHtml(row.group)}</span>
          </td>

          <!-- RM Name / Description -->
          <td style="text-align: left; font-weight: 600; max-width: 320px; line-height: 1.35;" title="${escapeHtml(row.rmName)}">
            <div class="prod-row-rm-name">${escapeHtml(row.rmName)}</div>
            <div class="prod-row-rm-sub">
              <span class="${orgBadgeClass}" style="font-size: 9.5px; padding: 1px 5px;">${escapeHtml(row.org)}</span>
              <span style="margin-left: 4px;">Sub-Inv: ${escapeHtml(row.subInv || '-')}</span>
            </div>
          </td>

          <!-- Type / Variant -->
          <td style="text-align: center;">
            <span class="prod-variant-pill" title="Detected specification variant">${escapeHtml(row.variant)}</span>
          </td>

          <!-- FG/SFG Type -->
          <td style="text-align: center;">
            <span class="${typeBadgeClass}">${escapeHtml(row.pTypeShort)}</span>
          </td>

          <!-- FG/SFG Code (Clickable link to Single BOM Explorer) -->
          <td style="text-align: center; font-family: monospace; font-weight: 700;">
            ${row.pCode !== '-' ? `
              <a href="javascript:void(0)" class="prod-fg-link" onclick="window.ProductBomAnalyzer.openInSingleExplorer('${escapeHtml(row.pCode)}', '${escapeHtml(row.ver)}')" title="Click to view full BOM for ${escapeHtml(row.pCode)} in Single BOM Explorer">
                ${escapeHtml(row.pCode)}
              </a>
            ` : '-'}
          </td>

          <!-- BOM Version -->
          <td style="text-align: center;">
            <span class="prod-ver-pill" title="BOM Version: ${escapeHtml(row.ver || 'Standard')}">
              ${escapeHtml(row.ver || 'Standard')}
            </span>
          </td>

          <!-- FG/SFG Name / Model -->
          <td style="text-align: left; max-width: 340px; font-weight: 500; line-height: 1.3;" title="${escapeHtml(row.pModel)}">
            <div class="prod-row-model-name">${escapeHtml(row.pModel)}</div>
            ${row.pSize ? `<div class="prod-row-model-size">⚡ ${escapeHtml(row.pSize)}</div>` : ''}
          </td>

          <!-- BOM Qty -->
          <td class="prod-row-qty">
            ${formatNum(row.qty, 4)}
          </td>

          <!-- Unit -->
          <td class="prod-row-uom">
            ${escapeHtml(row.uom)}
          </td>

          <!-- Unit Price -->
          <td class="prod-row-price">
            ${formatCurrency(row.price, 2)}
          </td>

          <!-- BOM Value -->
          <td class="prod-row-val">
            ${formatCurrency(row.val, 2)}
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html;
    renderPagination(total, totalPages);
  }

  /**
   * Render table pagination controls.
   */
  function renderPagination(total, totalPages) {
    const container = document.getElementById('prodPaginationControls');
    if (!container) return;

    if (total === 0 || totalPages <= 1) {
      container.innerHTML = '';
      return;
    }

    let html = `
      <button type="button" class="wu-page-btn ${state.currentPage === 1 ? 'disabled' : ''}" onclick="window.ProductBomAnalyzer.goToPage(${state.currentPage - 1})" ${state.currentPage === 1 ? 'disabled' : ''}>
        ‹ Prev
      </button>
    `;

    // Window of pages
    const cur = state.currentPage;
    const startP = Math.max(1, cur - 2);
    const endP = Math.min(totalPages, cur + 2);

    if (startP > 1) {
      html += `<button type="button" class="wu-page-btn" onclick="window.ProductBomAnalyzer.goToPage(1)">1</button>`;
      if (startP > 2) html += `<span style="padding: 0 4px; color: #94a3b8;">…</span>`;
    }

    for (let p = startP; p <= endP; p++) {
      html += `
        <button type="button" class="wu-page-btn ${p === cur ? 'active' : ''}" onclick="window.ProductBomAnalyzer.goToPage(${p})">
          ${p}
        </button>
      `;
    }

    if (endP < totalPages) {
      if (endP < totalPages - 1) html += `<span style="padding: 0 4px; color: #94a3b8;">…</span>`;
      html += `<button type="button" class="wu-page-btn" onclick="window.ProductBomAnalyzer.goToPage(${totalPages})">${totalPages}</button>`;
    }

    html += `
      <button type="button" class="wu-page-btn ${state.currentPage === totalPages ? 'disabled' : ''}" onclick="window.ProductBomAnalyzer.goToPage(${state.currentPage + 1})" ${state.currentPage === totalPages ? 'disabled' : ''}>
        Next ›
      </button>
    `;

    container.innerHTML = html;
  }

  /**
   * Render Similar RM / Possible Duplicate View.
   */
  function renderDuplicatesView() {
    const container = document.getElementById('prodDuplicatesContainer');
    if (!container) return;

    if (!state.similarClusters || state.similarClusters.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 48px 20px; background: #ffffff; border: 1.5px dashed #cbd5e1; border-radius: 8px;">
          <div style="font-size: 36px; margin-bottom: 8px;">✨</div>
          <div style="font-size: 16px; font-weight: 700; color: #0f172a;">No Duplicate / Similar RMs Detected</div>
          <div style="font-size: 13px; color: #64748b; margin-top: 4px;">
            Every raw material code linked to <strong>${escapeHtml(state.activeProduct)}</strong> has distinct naming and specifications.
          </div>
        </div>
      `;
      return;
    }

    let html = `
      <div style="background: #fffbeb; border: 1.5px solid #fde68a; border-radius: 8px; padding: 12px 16px; margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
        <div style="display: flex; align-items: center; gap: 10px;">
          <span style="font-size: 24px;">⚠️</span>
          <div>
            <div style="font-weight: 800; font-size: 14px; color: #92400e;">
              ${state.similarClusters.length} Possible Similar / Duplicate RM Clusters Identified
            </div>
            <div style="font-size: 12px; color: #b45309; margin-top: 2px;">
              These raw materials share identical or very close specifications under different RM codes. Review unit prices and usage variance.
            </div>
          </div>
        </div>
        <span style="font-size: 11px; background: #f59e0b; color: white; padding: 3px 10px; border-radius: 999px; font-weight: 700;">
          DECISION SUPPORT LAYER
        </span>
      </div>

      <div style="display: grid; grid-template-columns: 1fr; gap: 16px;">
    `;

    state.similarClusters.forEach((cluster, idx) => {
      const isHighDiff = cluster.priceDiffPct > 15;
      const diffBadgeColor = isHighDiff ? '#dc2626' : '#d97706';
      const diffBgColor = isHighDiff ? '#fef2f2' : '#fffbeb';

      html += `
        <div class="prod-duplicate-card prod-table-wrap" style="padding: 16px; margin-bottom: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px; border-bottom: 1px solid rgba(56, 189, 248, 0.2); padding-bottom: 10px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 13px; font-weight: 800; background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 6px;">Cluster #${idx + 1}</span>
              <span class="prod-main-title" style="font-size: 14px;">${escapeHtml(cluster.rms[0].name)}</span>
              <span style="font-size: 11px; background: #0284c7; color: #ffffff; padding: 2px 6px; border-radius: 4px; font-weight: 600;">${cluster.rms.length} RM Codes</span>
            </div>

            <div style="display: flex; gap: 8px; align-items: center;">
              <div style="background: ${diffBgColor}; border: 1px solid ${diffBadgeColor}; color: ${diffBadgeColor}; font-weight: 700; font-size: 12px; padding: 3px 10px; border-radius: 6px;">
                Price Variance: ${formatCurrency(cluster.priceDiff, 2)} (${cluster.priceDiffPct.toFixed(1)}%)
              </div>
            </div>
          </div>

          <!-- Comparison Table -->
          <div style="overflow-x: auto;">
            <table class="table-custom prod-analysis-table" style="width: 100%; border-collapse: collapse; font-size: 12.5px;">
              <thead class="prod-table-head">
                <tr style="font-size: 11.5px; text-transform: uppercase;">
                  <th style="padding: 8px 10px; text-align: left;">RM Code</th>
                  <th style="padding: 8px 10px; text-align: left;">RM Description</th>
                  <th style="padding: 8px 10px; text-align: center;">UOM</th>
                  <th style="padding: 8px 10px; text-align: right;">Unit Price</th>
                  <th style="padding: 8px 10px; text-align: center;">Active BOM Models</th>
                  <th style="padding: 8px 10px; text-align: center;">Action</th>
                </tr>
              </thead>
              <tbody>
      `;

      cluster.rms.forEach(r => {
        const uCount = r.usages ? r.usages.length : 0;
        const isMin = r.price === cluster.minPrice;
        const isMax = r.price === cluster.maxPrice && cluster.priceDiff > 0;

        html += `
          <tr class="prod-table-row">
            <td style="padding: 8px 10px; font-family: monospace; font-weight: 700; color: #0284c7;">
              <button type="button" class="btn-rm-code-pill" onclick="window.ProductBomAnalyzer.openRmDetailModal('${escapeHtml(r.code)}')" style="font-size: 11px;">
                ${escapeHtml(r.code)}
              </button>
            </td>
            <td class="prod-row-rm-name" style="padding: 8px 10px; font-weight: 600;">
              ${escapeHtml(r.name)}
            </td>
            <td class="prod-row-uom" style="padding: 8px 10px; text-align: center;">${escapeHtml(r.uom)}</td>
            <td style="padding: 8px 10px; text-align: right; font-family: monospace; font-weight: 700;">
              ${formatCurrency(r.price, 2)}
              ${isMin ? `<span style="margin-left: 4px; font-size: 9.5px; background: #dcfce7; color: #15803d; padding: 1px 4px; border-radius: 3px;">LOWEST</span>` : ''}
              ${isMax ? `<span style="margin-left: 4px; font-size: 9.5px; background: #fee2e2; color: #b91c1c; padding: 1px 4px; border-radius: 3px;">HIGHEST</span>` : ''}
            </td>
            <td style="padding: 8px 10px; text-align: center; font-weight: 700; color: #0284c7;">
              ${uCount} models
            </td>
            <td style="padding: 8px 10px; text-align: center;">
              <button type="button" class="btn btn-outline" style="padding: 3px 8px; font-size: 11px; cursor: pointer;" onclick="window.ProductBomAnalyzer.openRmDetailModal('${escapeHtml(r.code)}')">
                View Usage Tree
              </button>
            </td>
          </tr>
        `;
      });

      html += `
              </tbody>
            </table>
          </div>
        </div>
      `;
    });

    html += `</div>`;
    container.innerHTML = html;
  }

  /**
   * Render Price Comparison View (Lowest, Highest, Diff, Spread).
   */
  function renderPriceComparisonView() {
    const container = document.getElementById('prodPriceComparisonContainer');
    if (!container) return;

    const stats = state.priceStats;
    if (!stats || !stats.variantBreakdown || stats.variantBreakdown.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px; color: #64748b;">
          No pricing data available for this selection.
        </div>
      `;
      return;
    }

    let html = `
      <!-- Top Spread Summary Cards -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 20px;">
        <div style="background: #f0fdf4; border: 1.5px solid #86efac; border-radius: 8px; padding: 14px;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #166534;">Lowest Unit Price</div>
          <div style="font-size: 22px; font-weight: 800; color: #15803d; margin-top: 4px;">${formatCurrency(stats.minPrice, 2)}</div>
          <div style="font-size: 11px; color: #166534; margin-top: 2px;">Minimum active procurement price</div>
        </div>

        <div style="background: #fef2f2; border: 1.5px solid #fca5a5; border-radius: 8px; padding: 14px;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #991b1b;">Highest Unit Price</div>
          <div style="font-size: 22px; font-weight: 800; color: #b91c1c; margin-top: 4px;">${formatCurrency(stats.maxPrice, 2)}</div>
          <div style="font-size: 11px; color: #991b1b; margin-top: 2px;">Maximum active procurement price</div>
        </div>

        <div style="background: #f8fafc; border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 14px;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #475569;">Price Difference</div>
          <div style="font-size: 22px; font-weight: 800; color: #0284c7; margin-top: 4px;">${formatCurrency(stats.priceDiff, 2)}</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">Highest Price - Lowest Price</div>
        </div>

        <div style="background: #fffbeb; border: 1.5px solid #fde68a; border-radius: 8px; padding: 14px;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #92400e;">Price Variance %</div>
          <div style="font-size: 22px; font-weight: 800; color: #d97706; margin-top: 4px;">${stats.priceDiffPct.toFixed(1)}%</div>
          <div style="font-size: 11px; color: #92400e; margin-top: 2px;">(Variance / Lowest Price) × 100</div>
        </div>
      </div>

      <!-- Variant-by-Variant Breakdown Table -->
      <div class="prod-table-wrap">
        <div class="prod-table-head" style="padding: 12px 16px; border-bottom: 1px solid #cbd5e1; font-weight: 700; font-size: 14px; display: flex; justify-content: space-between; align-items: center;">
          <span class="prod-main-title" style="font-size: 14px;">Variant-by-Variant Price Spread & Benchmarks</span>
          <span style="font-size: 11.5px; color: #94a3b8; font-weight: 500;">${stats.variantBreakdown.length} Variants Analyzed</span>
        </div>

        <div style="overflow-x: auto;">
          <table class="table-custom prod-analysis-table" style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <thead class="prod-table-head">
              <tr style="font-size: 11.5px; text-transform: uppercase;">
                <th style="padding: 10px; text-align: left;">Product Variant</th>
                <th style="padding: 10px; text-align: center;">RM Count</th>
                <th style="padding: 10px; text-align: right;">Lowest Price</th>
                <th style="padding: 10px; text-align: right;">Average Price</th>
                <th style="padding: 10px; text-align: right;">Highest Price</th>
                <th style="padding: 10px; text-align: right;">Variance (৳)</th>
                <th style="padding: 10px; text-align: center;">Variance %</th>
                <th style="padding: 10px; text-align: center;">Price Spread Bar</th>
              </tr>
            </thead>
            <tbody>
    `;

    stats.variantBreakdown.forEach(v => {
      const isHighVar = v.diffPct > 15;
      const barPct = stats.maxPrice > 0 ? Math.min(100, Math.max(10, (v.maxPrice / stats.maxPrice) * 100)) : 0;

      html += `
        <tr class="prod-table-row">
          <td class="prod-row-model-name" style="padding: 10px; font-weight: 700;">
            ${escapeHtml(v.variant)}
          </td>
          <td style="padding: 10px; text-align: center;">
            <span style="background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 999px; font-weight: 700; font-size: 11px;">
              ${v.rmCount} RMs
            </span>
          </td>
          <td style="padding: 10px; text-align: right; font-family: monospace; font-weight: 600; color: #16a34a;">
            ${formatCurrency(v.minPrice, 2)}
          </td>
          <td style="padding: 10px; text-align: right; font-family: monospace; color: #475569;">
            ${formatCurrency(v.avgPrice, 2)}
          </td>
          <td style="padding: 10px; text-align: right; font-family: monospace; font-weight: 700; color: #b91c1c;">
            ${formatCurrency(v.maxPrice, 2)}
          </td>
          <td style="padding: 10px; text-align: right; font-family: monospace; font-weight: 700; color: #0284c7;">
            ${formatCurrency(v.diff, 2)}
          </td>
          <td style="padding: 10px; text-align: center;">
            <span style="font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 4px; ${isHighVar ? 'background: #fee2e2; color: #b91c1c;' : 'background: #f1f5f9; color: #475569;'}">
              ${v.diffPct.toFixed(1)}%
            </span>
          </td>
          <td style="padding: 10px; text-align: center; min-width: 140px;">
            <div style="background: #e2e8f0; height: 8px; border-radius: 4px; overflow: hidden; width: 100%;">
              <div style="background: ${isHighVar ? '#ef4444' : '#0284c7'}; width: ${barPct}%; height: 100%;"></div>
            </div>
          </td>
        </tr>
      `;
    });

    html += `
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.innerHTML = html;
  }

  /**
   * Render Relationship Flow View (Product -> RM Codes -> FG/SFG Models).
   */
  function renderRelationshipFlowView() {
    const container = document.getElementById('prodFlowContainer');
    if (!container) return;

    // Group items by RM Code
    const rmMap = new Map();
    state.allMappedItems.forEach(item => {
      if (!rmMap.has(item.rmCode)) {
        rmMap.set(item.rmCode, {
          rmCode: item.rmCode,
          rmName: item.rmName,
          variant: item.variant,
          price: item.price,
          uom: item.uom,
          usages: []
        });
      }
      if (item.pCode && item.pCode !== '-') {
        rmMap.get(item.rmCode).usages.push(item);
      }
    });

    const uniqueRms = Array.from(rmMap.values());
    const totalUsages = state.allMappedItems.filter(i => i.pCode !== '-').length;

    let html = `
      <div style="padding: 16px; background: #f8fafc; border: 1.5px solid #cbd5e1; border-radius: 8px; margin-bottom: 16px;">
        <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 6px;">
          Product → RM Codes → FG/SFG Relationship Pipeline
        </div>
        <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
          <div style="background: #0284c7; color: white; padding: 8px 16px; border-radius: 8px; font-weight: 800; font-size: 15px; display: inline-flex; align-items: center; gap: 6px;">
            <span>📦</span> ${escapeHtml(state.activeProduct.toUpperCase())}
          </div>
          <span style="font-size: 20px; color: #94a3b8;">➔</span>
          <div style="background: #ffffff; border: 1.5px solid #0284c7; color: #0284c7; padding: 8px 14px; border-radius: 8px; font-weight: 700; font-size: 13.5px;">
            ${uniqueRms.length} Unique RM Codes
          </div>
          <span style="font-size: 20px; color: #94a3b8;">➔</span>
          <div style="background: #ffffff; border: 1.5px solid #10b981; color: #047857; padding: 8px 14px; border-radius: 8px; font-weight: 700; font-size: 13.5px;">
            Used across ${totalUsages} Active BOM Lines
          </div>
        </div>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 14px;">
    `;

    uniqueRms.slice(0, 30).forEach(rm => {
      html += `
        <div class="prod-flow-card">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span style="font-family: monospace; font-weight: 800; color: #0284c7; font-size: 13.5px;">
                RM-${escapeHtml(rm.rmCode)}
              </span>
              <span style="font-size: 11px; background: #e0f2fe; color: #0369a1; padding: 1px 7px; border-radius: 999px; font-weight: 700;">
                ${escapeHtml(rm.variant)}
              </span>
            </div>
            <div class="prod-flow-name" style="font-weight: 600; font-size: 12.5px; line-height: 1.35; margin-bottom: 8px;">
              ${escapeHtml(rm.rmName)}
            </div>
            <div class="prod-flow-sub" style="font-size: 11.5px; margin-bottom: 10px;">
              Procurement: <strong class="prod-flow-price" style="color: #0284c7;">${formatCurrency(rm.price, 2)}</strong> / ${escapeHtml(rm.uom)}
            </div>
          </div>

          <div style="border-top: 1px dashed #e2e8f0; padding-top: 8px; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 700; color: #16a34a;">
              Used in ${rm.usages.length} BOM Models
            </span>
            <button type="button" class="btn btn-outline" style="padding: 4px 10px; font-size: 11.5px; cursor: pointer;" onclick="window.ProductBomAnalyzer.openRmDetailModal('${escapeHtml(rm.rmCode)}')">
              Explore Tree ➔
            </button>
          </div>
        </div>
      `;
    });

    if (uniqueRms.length > 30) {
      html += `
        <div style="grid-column: 1 / -1; text-align: center; padding: 12px; color: #64748b; font-size: 12.5px;">
          Showing top 30 of ${uniqueRms.length} RM codes in relationship flow view. Use the table search to filter to specific components.
        </div>
      `;
    }

    html += `</div>`;
    container.innerHTML = html;
  }

  /**
   * Open the detailed RM Drawer / Modal showing full usage hierarchy.
   */
  function openRmDetailModal(rmCode) {
    const data = getWhereUsedData();
    if (!data || !data.meta) return;

    const meta = data.meta[rmCode];
    const allUsages = (data.usages && data.usages[rmCode]) ? data.usages[rmCode] : [];

    const modal = document.getElementById('prodRmDetailModal');
    if (!modal) return;

    const rmName = meta ? meta[0] : 'Unknown';
    const uom = meta ? meta[1] : 'PCS';
    const price = meta ? parseFloat(meta[2]) : 0;
    const variant = extractVariant(rmName);

    let totalVal = 0;
    let racCount = 0;
    let cacCount = 0;
    let chillerCount = 0;

    allUsages.forEach(u => {
      const org = u[0] || 'RAC';
      const isChiller = org === 'Chiller' || (u[4] && u[4].toLowerCase().includes('chiller'));
      if (isChiller) chillerCount++;
      else if (org === 'RAC') racCount++;
      else if (org === 'CAC') cacCount++;
      totalVal += (parseFloat(u[11]) || 0);
    });

    document.getElementById('prodModalRmCode').textContent = rmCode;
    document.getElementById('prodModalRmName').textContent = rmName;
    document.getElementById('prodModalCategory').textContent = state.activeProduct;
    document.getElementById('prodModalVariant').textContent = variant;
    document.getElementById('prodModalUom').textContent = uom;
    document.getElementById('prodModalPrice').textContent = formatCurrency(price, 4);
    document.getElementById('prodModalTotalBoms').textContent = String(allUsages.length);
    document.getElementById('prodModalTotalValue').textContent = formatCurrency(totalVal, 2);

    // Populate usage table
    const tbody = document.getElementById('prodModalUsageTableBody');
    if (tbody) {
      if (allUsages.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="7" style="text-align: center; padding: 24px; color: #64748b;">
              No active Finished Goods or Semi-Finished Goods currently link this RM code.
            </td>
          </tr>
        `;
      } else {
        let html = '';
        allUsages.forEach((u, idx) => {
          const org = u[0];
          const pType = u[1];
          const pSize = u[2];
          const pCode = u[3];
          const pModel = u[4];
          const rowUom = u[5];
          const ver = u[6] || 'Standard';
          const qty = parseFloat(u[9]) || 0;
          const uPrice = parseFloat(u[10]) || price;
          const val = parseFloat(u[11]) || (qty * uPrice);

          const typeBadge = pType.includes('SEMI') ? 'badge-type-sfg' : 'badge-type-fg';
          const orgBadge = org === 'RAC' ? 'badge-org-rac' : (org === 'CAC' ? 'badge-org-cac' : 'badge-org-chiller');

          html += `
            <tr class="prod-table-row">
              <td class="prod-row-sl">${idx + 1}</td>
              <td style="text-align: center;"><span class="${orgBadge}">${escapeHtml(org)}</span></td>
              <td style="text-align: center;"><span class="${typeBadge}">${escapeHtml(pType.includes('SEMI') ? 'SFG' : 'FG')}</span></td>
              <td style="text-align: center; font-family: monospace; font-weight: 700;">
                <a href="javascript:void(0)" class="prod-fg-link" onclick="window.ProductBomAnalyzer.openInSingleExplorer('${escapeHtml(pCode)}', '${escapeHtml(ver)}')" title="Click to view full BOM in Single BOM Explorer">
                  ${escapeHtml(pCode)}
                </a>
              </td>
              <td class="prod-row-model-name" style="text-align: left; max-width: 300px; font-weight: 500;">
                <div>${escapeHtml(pModel)}</div>
                ${pSize && pSize !== '-' ? `<div class="prod-row-model-size">⚡ ${escapeHtml(pSize)}</div>` : ''}
              </td>
              <td class="prod-row-qty" style="text-align: right; font-family: monospace; font-weight: 700;">
                ${formatNum(qty, 4)} ${escapeHtml(rowUom)}
              </td>
              <td class="prod-row-val" style="text-align: right; font-family: monospace; font-weight: 700;">
                ${formatCurrency(val, 2)}
              </td>
            </tr>
          `;
        });
        tbody.innerHTML = html;
      }
    }

    modal.style.display = 'flex';
  }

  function closeRmDetailModal() {
    const modal = document.getElementById('prodRmDetailModal');
    if (modal) modal.style.display = 'none';
  }

  /**
   * Helper to open model inside Single BOM Explorer.
   */
  function openInSingleExplorer(code, ver) {
    closeRmDetailModal();
    if (typeof window.openModelInSingleExplorer === 'function') {
      window.openModelInSingleExplorer(code, ver);
    } else if (typeof window.switchToExplorerView === 'function') {
      window.switchToExplorerView();
      const input = document.getElementById('searchItemCode');
      if (input) {
        input.value = code;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  /**
   * Export to Excel (.xlsx via SheetJS).
   */
  function exportToExcel() {
    if (!window.XLSX) {
      alert('SheetJS (XLSX) library is not loaded. Cannot generate Excel file.');
      return;
    }

    if (state.filteredItems.length === 0) {
      alert('No data available to export.');
      return;
    }

    const rows = state.filteredItems.map((item, idx) => ({
      'SL': idx + 1,
      'Product Category': item.category,
      'RM Code': item.rmCode,
      'Material Group': item.group || 'GENERAL / OTHERS',
      'RM Description': item.rmName,
      'Type / Variant': item.variant,
      'FG / SFG': item.pTypeShort,
      'FG/SFG Code': item.pCode,
      'BOM Version': item.ver || 'Standard',
      'FG/SFG Name / Model': item.pModel,
      'Capacity / Size': item.pSize,
      'BOM Quantity': item.qty,
      'Unit of Measure': item.uom,
      'Unit Price (BDT)': item.price,
      'BOM Value (BDT)': item.val,
      'Organization': item.org,
      'Sub Inventory': item.subInv
    }));

    const ws = window.XLSX.utils.json_to_sheet(rows);

    // Auto-fit column widths
    const colWidths = [
      { wch: 6 },  // SL
      { wch: 18 }, // Product Category
      { wch: 12 }, // RM Code
      { wch: 22 }, // Material Group
      { wch: 40 }, // RM Description
      { wch: 18 }, // Variant
      { wch: 10 }, // FG/SFG
      { wch: 14 }, // Code
      { wch: 12 }, // BOM Version
      { wch: 45 }, // Model
      { wch: 16 }, // Size
      { wch: 14 }, // Qty
      { wch: 10 }, // Unit
      { wch: 15 }, // Price
      { wch: 16 }, // Value
      { wch: 12 }, // Org
      { wch: 18 }  // SubInv
    ];
    ws['!cols'] = colWidths;

    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, 'Product BOM Analysis');

    const dateStr = new Date().toISOString().slice(0, 10);
    const cleanProd = state.activeProduct.replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `Walton_Product_BOM_Analysis_${cleanProd}_${dateStr}.xlsx`;

    window.XLSX.writeFile(wb, filename);
  }

  /**
   * Reset all filter inputs.
   */
  function clearAllFilters() {
    state.activeFilter = {
      category: '',
      org: 'ALL',
      group: 'ALL',
      rmCode: '',
      rmName: '',
      variant: 'ALL',
      fgSfg: 'ALL',
      fgSfgCode: '',
      modelName: '',
      tableSearch: ''
    };

    const elRmCode = document.getElementById('prodFilterRmCode');
    const elOrg = document.getElementById('prodFilterOrg');
    const elGroup = document.getElementById('prodFilterGroup');
    const elRmName = document.getElementById('prodFilterRmName');
    const elVariant = document.getElementById('prodFilterVariant');
    const elFgSfg = document.getElementById('prodFilterFgSfg');
    const elFgSfgCode = document.getElementById('prodFilterFgSfgCode');
    const elModel = document.getElementById('prodFilterModelName');
    const elSearch = document.getElementById('prodTableSearchInput');

    if (elRmCode) elRmCode.value = '';
    if (elOrg) elOrg.value = 'ALL';
    if (elGroup) elGroup.value = 'ALL';
    if (elRmName) elRmName.value = '';
    if (elVariant) elVariant.value = 'ALL';
    if (elFgSfg) elFgSfg.value = 'ALL';
    if (elFgSfgCode) elFgSfgCode.value = '';
    if (elModel) elModel.value = '';
    if (elSearch) elSearch.value = '';

    ['prodSuggestRmCode', 'prodSuggestRmName', 'prodSuggestFgSfgCode', 'prodSuggestModelName'].forEach(id => {
      const d = document.getElementById(id);
      if (d) d.style.display = 'none';
    });

    state.currentPage = 1;
    applyFilters();
  }

  /**
   * Setup UI event listeners for search input, auto-suggestions, and filters.
   */
  function bindEvents() {
    const searchInput = document.getElementById('prodMainSearchInput');
    const suggestDropdown = document.getElementById('prodSearchSuggestDropdown');
    const btnSearch = document.getElementById('btnProdSearchExecute');

    // Typeahead search
    let suggestDebounce = null;
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        clearTimeout(suggestDebounce);
        suggestDebounce = setTimeout(() => {
          const val = searchInput.value.trim();
          if (!val) {
            if (suggestDropdown) suggestDropdown.style.display = 'none';
            return;
          }
          const matches = searchCategories(val, 15);
          renderSuggestions(matches);
        }, 100);
      });

      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = searchInput.value.trim();
          if (val) {
            if (suggestDropdown) suggestDropdown.style.display = 'none';
            mapProductData(val);
          }
        }
      });
    }

    // Oracle EBS Classification Material Group Dropdown & Filter Button
    const selGroup = document.getElementById('prodSelectGroup');
    const btnApplyCat = document.getElementById('btnApplyCategoryFilter');

    if (selGroup) {
      selGroup.addEventListener('change', () => {
        state.selectedGroup = selGroup.value;
        mapProductData('ALL', 'ALL', selGroup.value);
      });
    }

    if (btnApplyCat) {
      btnApplyCat.addEventListener('click', () => {
        const grp = selGroup ? selGroup.value : (state.selectedGroup || 'ALL');
        mapProductData('ALL', 'ALL', grp);
      });
    }

    if (btnSearch) {
      btnSearch.addEventListener('click', () => {
        const val = searchInput ? searchInput.value.trim() : '';
        const grp = selGroup ? selGroup.value : (state.selectedGroup || 'ALL');
        if (val) {
          if (suggestDropdown) suggestDropdown.style.display = 'none';
          mapProductData(val, 'ALL', grp);
        } else {
          mapProductData('ALL', 'ALL', grp);
        }
      });
    }

    // Close suggest dropdown when clicking outside
    document.addEventListener('click', (e) => {
      if (suggestDropdown && !suggestDropdown.contains(e.target) && e.target !== searchInput) {
        suggestDropdown.style.display = 'none';
      }
    });

    // Sub-view tab switching
    document.querySelectorAll('.prod-sub-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const view = btn.getAttribute('data-view');
        if (view) {
          state.activeSubView = view;
          renderCurrentSubView();
        }
      });
    });

    // Table search
    const tableSearch = document.getElementById('prodTableSearchInput');
    if (tableSearch) {
      tableSearch.addEventListener('input', () => {
        state.activeFilter.tableSearch = tableSearch.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    // Advanced compact filters
    const fRmCode = document.getElementById('prodFilterRmCode');
    if (fRmCode) {
      fRmCode.addEventListener('input', () => {
        state.activeFilter.rmCode = fRmCode.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    const fOrg = document.getElementById('prodFilterOrg');
    if (fOrg) {
      fOrg.addEventListener('change', () => {
        state.activeFilter.org = fOrg.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    const fGroup = document.getElementById('prodFilterGroup');
    if (fGroup) {
      fGroup.addEventListener('change', () => {
        state.activeFilter.group = fGroup.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    const fRmName = document.getElementById('prodFilterRmName');
    if (fRmName) {
      fRmName.addEventListener('input', () => {
        state.activeFilter.rmName = fRmName.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    const fVariant = document.getElementById('prodFilterVariant');
    if (fVariant) {
      fVariant.addEventListener('change', () => {
        state.activeFilter.variant = fVariant.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    const fFgSfg = document.getElementById('prodFilterFgSfg');
    if (fFgSfg) {
      fFgSfg.addEventListener('change', () => {
        state.activeFilter.fgSfg = fFgSfg.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    const fFgCode = document.getElementById('prodFilterFgSfgCode');
    if (fFgCode) {
      fFgCode.addEventListener('input', () => {
        state.activeFilter.fgSfgCode = fFgCode.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    const fModel = document.getElementById('prodFilterModelName');
    if (fModel) {
      fModel.addEventListener('input', () => {
        state.activeFilter.modelName = fModel.value;
        state.currentPage = 1;
        applyFilters();
      });
    }

    const btnClear = document.getElementById('btnProdClearFilters');
    if (btnClear) {
      btnClear.addEventListener('click', clearAllFilters);
    }

    const btnExport = document.getElementById('btnProdExportExcel');
    if (btnExport) {
      btnExport.addEventListener('click', exportToExcel);
    }

    // Page size dropdown
    const selPageSize = document.getElementById('prodPageSizeSelect');
    if (selPageSize) {
      selPageSize.addEventListener('change', () => {
        state.pageSize = parseInt(selPageSize.value, 10);
        state.currentPage = 1;
        renderTable();
      });
    }

    // Table sorting headers
    document.querySelectorAll('.prod-sort-th').forEach(th => {
      th.addEventListener('click', () => {
        const col = th.getAttribute('data-sort');
        if (state.sortColumn === col) {
          state.sortAsc = !state.sortAsc;
        } else {
          state.sortColumn = col;
          state.sortAsc = true;
        }

        // Update indicators
        document.querySelectorAll('.prod-sort-th').forEach(t => {
          t.classList.remove('sort-asc', 'sort-desc');
        });
        th.classList.add(state.sortAsc ? 'sort-asc' : 'sort-desc');

        applyFilters();
      });
    });

    // Close modal
    const btnCloseModal = document.getElementById('btnCloseProdRmModal');
    if (btnCloseModal) {
      btnCloseModal.addEventListener('click', closeRmDetailModal);
    }

    // Initialize intelligent dropdown suggestions for filter bar
    initFilterSuggestions();
  }

  /**
   * Helper to highlight matching text in suggestions
   */
  function highlightMatch(text, query) {
    if (!text) return '';
    if (!query) return escapeHtml(text);
    const escapedText = escapeHtml(text);
    const escapedQuery = escapeHtml(query.trim());
    if (!escapedQuery) return escapedText;
    const regex = new RegExp('(' + escapedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    return escapedText.replace(regex, '<span style="background:rgba(254,240,138,0.7); color:#854d0e; font-weight:800; border-radius:2px; padding:0 2px;">$1</span>');
  }

  /**
   * Smart Dropdown Suggestions for Product BOM Analysis Filters
   * Supports: RM Code, RM Name / Keyword, FG/SFG Code, Model / Product Name
   */
  function initFilterSuggestions() {
    const configs = [
      {
        inputId: 'prodFilterRmCode',
        dropdownId: 'prodSuggestRmCode',
        filterKey: 'rmCode',
        minWidth: '290px',
        getItems: (query) => {
          const q = (query || '').toLowerCase().trim();
          const itemsMap = new Map();
          const source = (state.allMappedItems && state.allMappedItems.length > 0) ? state.allMappedItems : null;

          if (source) {
            for (let i = 0; i < source.length; i++) {
              const it = source[i];
              if (!it.rmCode) continue;
              const code = it.rmCode;
              const name = it.rmName || '';
              if (!q || code.toLowerCase().includes(q) || name.toLowerCase().includes(q)) {
                if (!itemsMap.has(code)) {
                  itemsMap.set(code, {
                    code: code,
                    name: name,
                    uom: it.uom || '',
                    count: 1
                  });
                } else {
                  itemsMap.get(code).count++;
                }
              }
              if (itemsMap.size >= 80) break;
            }
          } else if (typeof window !== 'undefined' && window.RM_WHERE_USED_DATA) {
            const wu = window.RM_WHERE_USED_DATA;
            const keys = Object.keys(wu);
            for (let i = 0; i < keys.length; i++) {
              const code = keys[i];
              const meta = wu[code] ? wu[code][0] : null;
              const name = meta ? (meta[0] || '') : '';
              if (!q || code.toLowerCase().includes(q) || name.toLowerCase().includes(q)) {
                itemsMap.set(code, {
                  code: code,
                  name: name,
                  uom: meta ? meta[1] : '',
                  count: wu[code].length - 1
                });
              }
              if (itemsMap.size >= 50) break;
            }
          }

          const list = Array.from(itemsMap.values());
          list.sort((a, b) => {
            if (q) {
              const aStarts = a.code.toLowerCase().startsWith(q) ? 1 : 0;
              const bStarts = b.code.toLowerCase().startsWith(q) ? 1 : 0;
              if (aStarts !== bStarts) return bStarts - aStarts;
            }
            return b.count - a.count;
          });
          return list.slice(0, 15);
        },
        renderItem: (item, query) => `
          <div class="prod-filter-suggest-item" data-value="${escapeHtml(item.code)}">
            <div style="display:flex; align-items:center; gap:8px; overflow:hidden;">
              <span class="btn-rm-code-pill" style="font-size:11.5px; padding:2px 6px;">${highlightMatch(item.code, query)}</span>
              <span style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(item.name)}">${highlightMatch(item.name, query)}</span>
            </div>
            <span style="font-size:10px; background:rgba(2,132,199,0.1); color:#0284c7; padding:1px 6px; border-radius:4px; font-weight:700; white-space:nowrap;">${item.count} items</span>
          </div>
        `
      },
      {
        inputId: 'prodFilterRmName',
        dropdownId: 'prodSuggestRmName',
        filterKey: 'rmName',
        minWidth: '340px',
        getItems: (query) => {
          const q = (query || '').toLowerCase().trim();
          const nameMap = new Map();
          const source = (state.allMappedItems && state.allMappedItems.length > 0) ? state.allMappedItems : null;

          if (source) {
            for (let i = 0; i < source.length; i++) {
              const it = source[i];
              if (!it.rmName) continue;
              const name = it.rmName;
              const code = it.rmCode || '';
              if (!q || name.toLowerCase().includes(q) || code.toLowerCase().includes(q)) {
                if (!nameMap.has(name)) {
                  nameMap.set(name, {
                    name: name,
                    sampleCode: code,
                    count: 1
                  });
                } else {
                  nameMap.get(name).count++;
                }
              }
              if (nameMap.size >= 80) break;
            }
          } else if (typeof window !== 'undefined' && window.RM_WHERE_USED_DATA) {
            const wu = window.RM_WHERE_USED_DATA;
            const keys = Object.keys(wu);
            for (let i = 0; i < keys.length; i++) {
              const code = keys[i];
              const meta = wu[code] ? wu[code][0] : null;
              const name = meta ? (meta[0] || '') : '';
              if (!q || name.toLowerCase().includes(q) || code.toLowerCase().includes(q)) {
                if (!nameMap.has(name)) {
                  nameMap.set(name, {
                    name: name,
                    sampleCode: code,
                    count: wu[code].length - 1
                  });
                }
              }
              if (nameMap.size >= 50) break;
            }
          }

          const list = Array.from(nameMap.values());
          list.sort((a, b) => {
            if (q) {
              const aStarts = a.name.toLowerCase().startsWith(q) ? 1 : 0;
              const bStarts = b.name.toLowerCase().startsWith(q) ? 1 : 0;
              if (aStarts !== bStarts) return bStarts - aStarts;
            }
            return b.count - a.count;
          });
          return list.slice(0, 15);
        },
        renderItem: (item, query) => `
          <div class="prod-filter-suggest-item" data-value="${escapeHtml(item.name)}">
            <div style="display:flex; flex-direction:column; gap:2px; overflow:hidden;">
              <span style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(item.name)}">${highlightMatch(item.name, query)}</span>
              <span style="font-size:10.5px; color:#64748b; font-family:monospace;">RM Code: ${escapeHtml(item.sampleCode)}</span>
            </div>
            <span style="font-size:10px; background:rgba(16,185,129,0.12); color:#10b981; padding:1px 6px; border-radius:4px; font-weight:700; white-space:nowrap;">${item.count} rows</span>
          </div>
        `
      },
      {
        inputId: 'prodFilterFgSfgCode',
        dropdownId: 'prodSuggestFgSfgCode',
        filterKey: 'fgSfgCode',
        minWidth: '310px',
        getItems: (query) => {
          const q = (query || '').toLowerCase().trim();
          const codeMap = new Map();
          const source = (state.allMappedItems && state.allMappedItems.length > 0) ? state.allMappedItems : null;

          if (source) {
            for (let i = 0; i < source.length; i++) {
              const it = source[i];
              if (!it.pCode || it.pCode === '-') continue;
              const pCode = it.pCode;
              const pModel = it.pModel || '';
              if (!q || pCode.toLowerCase().includes(q) || pModel.toLowerCase().includes(q)) {
                if (!codeMap.has(pCode)) {
                  codeMap.set(pCode, {
                    pCode: pCode,
                    pModel: pModel,
                    pType: it.pTypeShort || 'FG',
                    org: it.org || '',
                    count: 1
                  });
                } else {
                  codeMap.get(pCode).count++;
                }
              }
              if (codeMap.size >= 80) break;
            }
          } else if (typeof window !== 'undefined' && Array.isArray(window.ACTIVE_BOM_CATALOG)) {
            const cat = window.ACTIVE_BOM_CATALOG;
            for (let i = 0; i < cat.length; i++) {
              const m = cat[i];
              const code = m.ItemCode || '';
              const model = m.Model || m.Description || '';
              if (!q || code.toLowerCase().includes(q) || model.toLowerCase().includes(q)) {
                if (!codeMap.has(code)) {
                  codeMap.set(code, {
                    pCode: code,
                    pModel: model,
                    pType: 'FG',
                    org: m.Org || '',
                    count: 1
                  });
                }
              }
              if (codeMap.size >= 50) break;
            }
          }

          const list = Array.from(codeMap.values());
          list.sort((a, b) => {
            if (q) {
              const aStarts = a.pCode.toLowerCase().startsWith(q) ? 1 : 0;
              const bStarts = b.pCode.toLowerCase().startsWith(q) ? 1 : 0;
              if (aStarts !== bStarts) return bStarts - aStarts;
            }
            return b.count - a.count;
          });
          return list.slice(0, 15);
        },
        renderItem: (item, query) => {
          const isFg = item.pType === 'FG';
          const badgeBg = isFg ? 'rgba(16,185,129,0.15)' : 'rgba(168,85,247,0.15)';
          const badgeColor = isFg ? '#10b981' : '#a855f7';
          return `
            <div class="prod-filter-suggest-item" data-value="${escapeHtml(item.pCode)}">
              <div style="display:flex; align-items:center; gap:8px; overflow:hidden;">
                <span class="btn-rm-code-pill" style="font-size:11.5px; padding:2px 6px;">${highlightMatch(item.pCode, query)}</span>
                <span style="font-size:10px; font-weight:800; padding:1px 5px; border-radius:4px; background:${badgeBg}; color:${badgeColor};">${escapeHtml(item.pType)}</span>
                <span style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(item.pModel)}">${highlightMatch(item.pModel, query)}</span>
              </div>
              <span style="font-size:10px; color:#64748b; white-space:nowrap;">${escapeHtml(item.org)}</span>
            </div>
          `;
        }
      },
      {
        inputId: 'prodFilterModelName',
        dropdownId: 'prodSuggestModelName',
        filterKey: 'modelName',
        minWidth: '350px',
        getItems: (query) => {
          const q = (query || '').toLowerCase().trim();
          const modelMap = new Map();
          const source = (state.allMappedItems && state.allMappedItems.length > 0) ? state.allMappedItems : null;

          if (source) {
            for (let i = 0; i < source.length; i++) {
              const it = source[i];
              if (!it.pModel || it.pModel === '-') continue;
              const pModel = it.pModel;
              const pCode = it.pCode || '';
              if (!q || pModel.toLowerCase().includes(q) || pCode.toLowerCase().includes(q)) {
                if (!modelMap.has(pModel)) {
                  modelMap.set(pModel, {
                    pModel: pModel,
                    sampleCode: pCode,
                    pType: it.pTypeShort || 'FG',
                    org: it.org || '',
                    count: 1
                  });
                } else {
                  modelMap.get(pModel).count++;
                }
              }
              if (modelMap.size >= 80) break;
            }
          } else if (typeof window !== 'undefined' && Array.isArray(window.ACTIVE_BOM_CATALOG)) {
            const cat = window.ACTIVE_BOM_CATALOG;
            for (let i = 0; i < cat.length; i++) {
              const m = cat[i];
              const model = m.Model || m.Description || '';
              const code = m.ItemCode || '';
              if (!q || model.toLowerCase().includes(q) || code.toLowerCase().includes(q)) {
                if (!modelMap.has(model)) {
                  modelMap.set(model, {
                    pModel: model,
                    sampleCode: code,
                    pType: 'FG',
                    org: m.Org || '',
                    count: 1
                  });
                }
              }
              if (modelMap.size >= 50) break;
            }
          }

          const list = Array.from(modelMap.values());
          list.sort((a, b) => {
            if (q) {
              const aStarts = a.pModel.toLowerCase().startsWith(q) ? 1 : 0;
              const bStarts = b.pModel.toLowerCase().startsWith(q) ? 1 : 0;
              if (aStarts !== bStarts) return bStarts - aStarts;
            }
            return b.count - a.count;
          });
          return list.slice(0, 15);
        },
        renderItem: (item, query) => {
          const isFg = item.pType === 'FG';
          const badgeBg = isFg ? 'rgba(16,185,129,0.15)' : 'rgba(168,85,247,0.15)';
          const badgeColor = isFg ? '#10b981' : '#a855f7';
          return `
            <div class="prod-filter-suggest-item" data-value="${escapeHtml(item.pModel)}">
              <div style="display:flex; flex-direction:column; gap:2px; overflow:hidden;">
                <span style="font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(item.pModel)}">${highlightMatch(item.pModel, query)}</span>
                <div style="display:flex; gap:6px; align-items:center; font-size:10.5px; color:#64748b;">
                  <span>Code: ${escapeHtml(item.sampleCode)}</span>
                  <span>•</span>
                  <span>${escapeHtml(item.org)}</span>
                </div>
              </div>
              <span style="font-size:10px; font-weight:800; padding:1px 5px; border-radius:4px; background:${badgeBg}; color:${badgeColor}; white-space:nowrap;">${escapeHtml(item.pType)}</span>
            </div>
          `;
        }
      }
    ];

    configs.forEach(cfg => {
      const input = document.getElementById(cfg.inputId);
      const dropdown = document.getElementById(cfg.dropdownId);
      if (!input || !dropdown) return;

      if (cfg.minWidth) {
        dropdown.style.minWidth = cfg.minWidth;
      }

      let activeIndex = -1;

      function closeDropdown() {
        dropdown.style.display = 'none';
        activeIndex = -1;
      }

      function openDropdown() {
        const query = input.value;
        const matches = cfg.getItems(query);
        if (!matches || matches.length === 0) {
          closeDropdown();
          return;
        }

        let html = '';
        matches.forEach((item) => {
          html += cfg.renderItem(item, query);
        });

        dropdown.innerHTML = html;
        dropdown.style.display = 'block';

        const items = dropdown.querySelectorAll('.prod-filter-suggest-item');
        items.forEach((el) => {
          el.addEventListener('mousedown', (e) => {
            e.preventDefault(); // prevent blur before click
            const val = el.getAttribute('data-value');
            input.value = val;
            state.activeFilter[cfg.filterKey] = val;
            state.currentPage = 1;
            applyFilters();
            closeDropdown();
          });
        });
      }

      input.addEventListener('focus', () => {
        openDropdown();
      });

      input.addEventListener('input', () => {
        openDropdown();
      });

      input.addEventListener('keydown', (e) => {
        const items = dropdown.querySelectorAll('.prod-filter-suggest-item');
        if (dropdown.style.display === 'block' && items.length > 0) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            activeIndex = (activeIndex + 1) % items.length;
            updateActiveItem(items);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            activeIndex = (activeIndex - 1 + items.length) % items.length;
            updateActiveItem(items);
          } else if (e.key === 'Enter') {
            if (activeIndex >= 0 && items[activeIndex]) {
              e.preventDefault();
              const val = items[activeIndex].getAttribute('data-value');
              input.value = val;
              state.activeFilter[cfg.filterKey] = val;
              state.currentPage = 1;
              applyFilters();
              closeDropdown();
            }
          } else if (e.key === 'Escape') {
            closeDropdown();
          }
        }
      });

      input.addEventListener('blur', () => {
        setTimeout(closeDropdown, 200);
      });

      function updateActiveItem(items) {
        items.forEach((it, i) => {
          if (i === activeIndex) {
            it.classList.add('active');
            it.scrollIntoView({ block: 'nearest' });
          } else {
            it.classList.remove('active');
          }
        });
      }
    });

    // Global document click to close any open suggest dropdowns
    document.addEventListener('click', (e) => {
      configs.forEach(cfg => {
        const input = document.getElementById(cfg.inputId);
        const dropdown = document.getElementById(cfg.dropdownId);
        if (dropdown && input && !input.contains(e.target) && !dropdown.contains(e.target)) {
          dropdown.style.display = 'none';
        }
      });
    });
  }

  /**
   * Render suggestion items in the search dropdown.
   */
  function renderSuggestions(matches) {
    const dropdown = document.getElementById('prodSearchSuggestDropdown');
    if (!dropdown) return;

    if (!matches || matches.length === 0) {
      dropdown.innerHTML = `
        <div style="padding: 12px 14px; font-size: 13px; color: #64748b; text-align: center;">
          No matching product categories detected. Press Enter to search as custom keyword.
        </div>
      `;
      dropdown.style.display = 'block';
      return;
    }

    let html = '';
    matches.forEach(item => {
      html += `
        <div class="prod-suggest-item" onclick="window.ProductBomAnalyzer.selectCategoryFromSuggest('${escapeHtml(item.key)}')">
          <div style="font-weight: 700; color: #0f172a; font-size: 13.5px;">${escapeHtml(item.label)}</div>
          <div style="display: flex; gap: 8px; align-items: center; margin-top: 2px;">
            <span style="font-size: 11px; background: #e0f2fe; color: #0369a1; padding: 1px 7px; border-radius: 999px; font-weight: 700;">
              ${item.countRms} RM Codes
            </span>
            <span style="font-size: 11px; background: #f0fdf4; color: #166534; padding: 1px 7px; border-radius: 999px; font-weight: 700;">
              ${item.countModels} Active Models
            </span>
          </div>
        </div>
      `;
    });

    dropdown.innerHTML = html;
    dropdown.style.display = 'block';
  }

  function selectCategoryFromSuggest(categoryKey) {
    const dropdown = document.getElementById('prodSearchSuggestDropdown');
    const input = document.getElementById('prodMainSearchInput');
    if (dropdown) dropdown.style.display = 'none';

    const catObj = state.categoryIndex[categoryKey];
    const label = catObj ? catObj.label : categoryKey;
    if (input) input.value = label;

    mapProductData(label);
  }

  function goToPage(p) {
    state.currentPage = p;
    renderTable();
  }

  let isEventsBound = false;

  /**
   * Module initialization
   */
  function init() {
    const loadingNotice = document.getElementById('prodLoadingNotice');
    const data = getWhereUsedData();

    if (!data) {
      if (loadingNotice) loadingNotice.style.display = 'block';
      if (window.ensureWhereUsedDataReady) {
        window.ensureWhereUsedDataReady(() => {
          if (loadingNotice) loadingNotice.style.display = 'none';
          init();
        });
      } else {
        setTimeout(init, 100);
      }
      return;
    }

    if (loadingNotice) loadingNotice.style.display = 'none';

    if (!isEventsBound) {
      bindEvents();
      isEventsBound = true;
    }

    populateGroupDropdown();

    if (state.detectedCategories.length === 0) {
      buildCategoryIndex();
    }

    mapProductData('ALL', 'ALL', state.selectedGroup || 'ALL');
    state.isInitialized = true;
  }

  // Public API
  window.ProductBomAnalyzer = {
    init,
    mapProductData,
    selectCategoryFromSuggest,
    openRmDetailModal,
    closeRmDetailModal,
    openInSingleExplorer,
    exportToExcel,
    clearAllFilters,
    goToPage
  };

  // Auto-init on DOMContentLoaded if active
  document.addEventListener('DOMContentLoaded', () => {
    // Lazy init or init when tab is clicked
  });

})(window);
