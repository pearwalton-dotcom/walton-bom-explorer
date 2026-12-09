/**
 * Walton BOM Dashboard — Page 2: Daily Category-wise Tracking Dashboard
 * 
 * Purpose:
 * Shows a Daily Category-wise Work Count History in a clean, responsive,
 * and data-driven matrix table:
 *   - Rows = Date (DD-MMM-YYYY)
 *   - Columns = Categories (Read dynamically from connected Google Sheet data)
 *   - Cell Value = Number of completed works/items for that category on that date
 *   - Daily Total = Sum of all category counts for that specific date
 * 
 * Features:
 *   - Owner-only access enforcement (UI + API)
 *   - Dynamic category extraction from Google Sheet data
 *   - Real-time live update with Google Sheet sync
 *   - Historical data retention with non-destructive updates
 *   - Date-wise sorting (latest first by default)
 *   - Date range picker and quick filter chips
 *   - Search / filter by date/day
 *   - Sticky Date column and sticky table header
 *   - Subtle highlight for Today's row
 *   - Summary KPI cards for daily velocity & grand totals
 *   - CSV / Excel export
 */

(function(window) {
  'use strict';

  // State Management for Page 2
  const Page2State = {
    searchQuery: '',
    startDate: '',
    endDate: '',
    quickFilter: 'all',
    sortField: 'date',
    sortOrder: 'desc', // 'desc' = latest date first
    cachedMatrix: [],
    dynamicCategories: [],
    lastSyncTime: null,
    isLoading: false,
    errorMessage: null
  };

  /**
   * Robust Date Normalizer
   * Accepts various date formats: DD/MM/YYYY, YYYY-MM-DD, DD-MMM-YYYY, DD-MMM
   * Returns normalized object: { display: '27-Oct-2026', iso: '2026-10-27', dayOfWeek: 'Tue', ... }
   */
  function normalizeDate(rawDate) {
    if (!rawDate) return null;
    let s = String(rawDate).trim();
    if (!s || s === '—' || s === '-' || s === 'null' || s === 'undefined' || s.length < 3) return null;

    // Remove any trailing time portion if present (e.g. "26/10/2026 14:30:00" -> "26/10/2026")
    if (s.includes(' ')) {
      const parts = s.split(/\s+/);
      if (parts[0] && (parts[0].includes('/') || parts[0].includes('-'))) {
        s = parts[0].trim();
      }
    }

    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const MONTH_MAP = {
      'jan': 0, 'january': 0,
      'feb': 1, 'february': 1,
      'mar': 2, 'march': 2,
      'apr': 3, 'april': 3,
      'may': 4,
      'jun': 5, 'june': 5,
      'jul': 6, 'july': 6,
      'aug': 7, 'august': 7,
      'sep': 8, 'september': 8,
      'oct': 9, 'october': 9,
      'nov': 10, 'november': 10,
      'dec': 11, 'december': 11
    };

    let day = null, month = null, year = 2026;

    // Pattern 1: DD/MM/YYYY or DD-MM-YYYY or D/M/YYYY (with optional time)
    let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+.*)?$/);
    if (m) {
      day = parseInt(m[1], 10);
      month = parseInt(m[2], 10) - 1;
      year = parseInt(m[3], 10);
    } else {
      // Pattern 2: YYYY-MM-DD
      m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s+.*)?$/);
      if (m) {
        year = parseInt(m[1], 10);
        month = parseInt(m[2], 10) - 1;
        day = parseInt(m[3], 10);
      } else {
        // Pattern 3: DD-MMM-YYYY or DD-MMM (e.g. "27-Oct-2026" or "15-Jan")
        m = s.match(/^(\d{1,2})[\/\-\s]+([a-zA-Z]{3,})(?:[\/\-\s]+(\d{2,4}))?(?:\s+.*)?$/);
        if (m) {
          day = parseInt(m[1], 10);
          const mStr = m[2].toLowerCase();
          if (MONTH_MAP[mStr] !== undefined) {
            month = MONTH_MAP[mStr];
          } else {
            for (let k in MONTH_MAP) {
              if (mStr.startsWith(k)) { month = MONTH_MAP[k]; break; }
            }
          }
          if (m[3]) {
            let y = parseInt(m[3], 10);
            year = y < 100 ? 2000 + y : y;
          }
        }
      }
    }

    if (day === null || month === null || isNaN(day) || isNaN(month) || month < 0 || month > 11 || day < 1 || day > 31) {
      return null;
    }

    // Filter out historical noise before year 2026 if desired, but keep valid 2026 dates
    if (year < 2024 || year > 2030) return null;

    const dt = new Date(year, month, day);
    const padDay = String(day).padStart(2, '0');
    const padMon = String(month + 1).padStart(2, '0');
    const monName = MONTH_NAMES[month];
    const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dayOfWeek = DAYS_SHORT[dt.getDay()] || '';

    return {
      display: `${padDay}-${monName}-${year}`,
      iso: `${year}-${padMon}-${padDay}`,
      dayOfWeek: dayOfWeek,
      year: year,
      monthIndex: month,
      monthCode: `${monName} ${String(year).slice(-2)}`,
      timestamp: dt.getTime()
    };
  }

  /**
   * Helper to format today's date in ISO
   */
  function getTodayIso() {
    const d = new Date();
    const padDay = String(d.getDate()).padStart(2, '0');
    const padMon = String(d.getMonth() + 1).padStart(2, '0');
    return `${d.getFullYear()}-${padMon}-${padDay}`;
  }

  /**
   * Build Daily Category Matrix
   * Maps Date + Category dynamically from all connected Google Sheet datasets
   */
  function buildDailyCategoryMatrix() {
    let rawObs = [];
    if (typeof window !== 'undefined' && window.AppState && Array.isArray(window.AppState.rawData) && window.AppState.rawData.length > 0) {
      rawObs = window.AppState.rawData;
    } else if (typeof window !== 'undefined' && window.EMBEDDED_BOM_DATA && Array.isArray(window.EMBEDDED_BOM_DATA) && window.EMBEDDED_BOM_DATA.length > 0) {
      rawObs = window.EMBEDDED_BOM_DATA;
    } else if (typeof EMBEDDED_BOM_DATA !== 'undefined' && Array.isArray(EMBEDDED_BOM_DATA)) {
      rawObs = EMBEDDED_BOM_DATA;
    }

    let mails = [];
    if (typeof window !== 'undefined' && window.AppState && window.AppState.multiSheetRecords && Array.isArray(window.AppState.multiSheetRecords.mails) && window.AppState.multiSheetRecords.mails.length > 0) {
      mails = window.AppState.multiSheetRecords.mails;
    } else if (typeof window !== 'undefined' && window.EMBEDDED_FINDING_MAILS && Array.isArray(window.EMBEDDED_FINDING_MAILS) && window.EMBEDDED_FINDING_MAILS.length > 0) {
      mails = window.EMBEDDED_FINDING_MAILS;
    } else if (typeof EMBEDDED_FINDING_MAILS !== 'undefined' && Array.isArray(EMBEDDED_FINDING_MAILS)) {
      mails = EMBEDDED_FINDING_MAILS;
    }

    let convs = [];
    if (typeof window !== 'undefined' && window.AppState && window.AppState.multiSheetRecords && Array.isArray(window.AppState.multiSheetRecords.conversions) && window.AppState.multiSheetRecords.conversions.length > 0) {
      convs = window.AppState.multiSheetRecords.conversions;
    } else if (typeof window !== 'undefined' && window.EMBEDDED_CONVERSIONS && Array.isArray(window.EMBEDDED_CONVERSIONS) && window.EMBEDDED_CONVERSIONS.length > 0) {
      convs = window.EMBEDDED_CONVERSIONS;
    } else if (typeof EMBEDDED_CONVERSIONS !== 'undefined' && Array.isArray(EMBEDDED_CONVERSIONS)) {
      convs = EMBEDDED_CONVERSIONS;
    }

    let uploads = [];
    if (typeof window !== 'undefined' && window.AppState && window.AppState.multiSheetRecords && Array.isArray(window.AppState.multiSheetRecords.uploads) && window.AppState.multiSheetRecords.uploads.length > 0) {
      uploads = window.AppState.multiSheetRecords.uploads;
    } else if (typeof window !== 'undefined' && window.AppState && window.AppState.multiSheetRecords && Array.isArray(window.AppState.multiSheetRecords.bomUploads) && window.AppState.multiSheetRecords.bomUploads.length > 0) {
      uploads = window.AppState.multiSheetRecords.bomUploads;
    }

    // 1. Build Mail No -> Date lookup for Observations
    const mailDateMap = new Map();
    mails.forEach(m => {
      const num = String(m.mailNo || '').replace('#', '').trim();
      const norm = normalizeDate(m.date);
      if (num && norm) {
        mailDateMap.set(num, norm);
      }
    });

    // 2. Initialize Matrix map: isoDate -> { dateInfo, counts: { category: number }, total: number }
    const dateMap = new Map();

    function getOrCreateDateEntry(norm) {
      if (!dateMap.has(norm.iso)) {
        dateMap.set(norm.iso, {
          dateInfo: norm,
          counts: {},
          total: 0
        });
      }
      return dateMap.get(norm.iso);
    }

    // Dynamic Category registry
    const categorySet = new Set([
      'BOM vs Physical Observation',
      'BOM Findings Mail',
      'BOM Conversion',
      'FG BOM Upload',
      'SFG BOM Upload'
    ]);

    // 3. Process Category 1: BOM vs Physical Observation
    rawObs.forEach(obs => {
      // Primary: Column R "Updated Date and Time" from BOM VS Physical Observation sheet (GID 1588891488)
      const rawDate = obs.updatedDateTime || obs.date || obs['Updated Date and Time'] || obs['Updated Date & Time'] || obs['Updated Date'];
      let norm = normalizeDate(rawDate);
      // Secondary fallback only if Column R is blank: Mail Date lookup by Mail No
      if (!norm) {
        const mailNo = String(obs.mailNo || '').trim();
        if (mailNo && mailDateMap.has(mailNo)) {
          norm = mailDateMap.get(mailNo);
        }
      }
      if (norm) {
        const cat = 'BOM vs Physical Observation';
        categorySet.add(cat);
        const entry = getOrCreateDateEntry(norm);
        entry.counts[cat] = (entry.counts[cat] || 0) + 1;
        entry.total += 1;
      }
    });

    // 4. Process Category 2: BOM Findings Mail
    mails.forEach(m => {
      const norm = normalizeDate(m.date);
      if (norm) {
        const cat = 'BOM Findings Mail';
        categorySet.add(cat);
        const entry = getOrCreateDateEntry(norm);
        entry.counts[cat] = (entry.counts[cat] || 0) + 1;
        entry.total += 1;
      }
    });

    // 5. Process Category 3: BOM Conversion
    convs.forEach(c => {
      const norm = normalizeDate(c.date);
      if (norm) {
        const cat = 'BOM Conversion';
        categorySet.add(cat);
        const entry = getOrCreateDateEntry(norm);
        entry.counts[cat] = (entry.counts[cat] || 0) + 1;
        entry.total += 1;
      }
    });

    // 6. Process Categories 4 & 5: FG and SFG BOM Upload
    if (uploads && uploads.length > 0) {
      uploads.forEach(u => {
        const norm = normalizeDate(u.date);
        if (norm) {
          const pType = String(u.type || '').toUpperCase();
          const isSfg = pType.includes('SFG') || pType.includes('SEMI');
          const cat = isSfg ? 'SFG BOM Upload' : 'FG BOM Upload';
          categorySet.add(cat);
          const entry = getOrCreateDateEntry(norm);
          entry.counts[cat] = (entry.counts[cat] || 0) + 1;
          entry.total += 1;
        }
      });
    }

    // 7. Process any additional categories in multiSheetMaterials or future dynamic tabs
    if (window.AppState && window.AppState.multiSheetMaterials && Array.isArray(window.AppState.multiSheetMaterials)) {
      window.AppState.multiSheetMaterials.forEach(mat => {
        const norm = normalizeDate(mat.Date || mat.date);
        if (norm) {
          const cat = 'Material Wise Verification';
          categorySet.add(cat);
          const entry = getOrCreateDateEntry(norm);
          entry.counts[cat] = (entry.counts[cat] || 0) + 1;
          entry.total += 1;
        }
      });
    }

    // Ordered categories: standard ones first, then any newly discovered dynamic categories
    const standardOrder = [
      'BOM vs Physical Observation',
      'BOM Findings Mail',
      'BOM Conversion',
      'FG BOM Upload',
      'SFG BOM Upload'
    ];
    const extraCategories = Array.from(categorySet).filter(c => !standardOrder.includes(c));
    const dynamicCategories = [...standardOrder.filter(c => categorySet.has(c)), ...extraCategories];

    // Convert map to array
    const matrix = Array.from(dateMap.values());

    Page2State.cachedMatrix = matrix;
    Page2State.dynamicCategories = dynamicCategories;
    Page2State.lastSyncTime = new Date();

    return { matrix, dynamicCategories };
  }

  /**
   * Filter and Sort Matrix based on current Page2State
   */
  function getFilteredAndSortedMatrix() {
    const { matrix, dynamicCategories } = (Page2State.cachedMatrix.length > 0 && Page2State.dynamicCategories.length > 0)
      ? { matrix: Page2State.cachedMatrix, dynamicCategories: Page2State.dynamicCategories }
      : buildDailyCategoryMatrix();

    let filtered = [...matrix];

    // Quick Filter Chips
    const today = new Date();
    const todayIso = getTodayIso();

    if (Page2State.quickFilter === 'today') {
      filtered = filtered.filter(row => row.dateInfo.iso === todayIso);
    } else if (Page2State.quickFilter === 'last7') {
      const past7 = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      filtered = filtered.filter(row => row.dateInfo.iso >= past7);
    } else if (Page2State.quickFilter === 'last30') {
      const past30 = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      filtered = filtered.filter(row => row.dateInfo.iso >= past30);
    } else if (Page2State.quickFilter === 'runningMonth' || Page2State.quickFilter === 'thisMonth') {
      const padMon = String(today.getMonth() + 1).padStart(2, '0');
      const runningPrefix = `${today.getFullYear()}-${padMon}`;
      const matched = filtered.filter(row => row.dateInfo.iso.startsWith(runningPrefix));
      filtered = matched.length > 0 ? matched : filtered.filter(row => row.dateInfo.iso.startsWith(runningPrefix));
    } else if (Page2State.quickFilter === 'oct26') {
      filtered = filtered.filter(row => row.dateInfo.iso.startsWith('2026-10'));
    } else if (Page2State.quickFilter === 'sep26') {
      filtered = filtered.filter(row => row.dateInfo.iso.startsWith('2026-09'));
    } else if (Page2State.quickFilter === 'aug26') {
      filtered = filtered.filter(row => row.dateInfo.iso.startsWith('2026-08'));
    }

    // Date Range Picker Filter
    if (Page2State.startDate) {
      filtered = filtered.filter(row => row.dateInfo.iso >= Page2State.startDate);
    }
    if (Page2State.endDate) {
      filtered = filtered.filter(row => row.dateInfo.iso <= Page2State.endDate);
    }

    // Search Query Filter (Matches display date, day of week, or month)
    if (Page2State.searchQuery) {
      const q = Page2State.searchQuery.toLowerCase().trim();
      filtered = filtered.filter(row => {
        return row.dateInfo.display.toLowerCase().includes(q) ||
               row.dateInfo.dayOfWeek.toLowerCase().includes(q) ||
               row.dateInfo.monthCode.toLowerCase().includes(q) ||
               row.dateInfo.iso.includes(q);
      });
    }

    // Sorting
    filtered.sort((a, b) => {
      let comparison = 0;
      if (Page2State.sortField === 'date') {
        comparison = a.dateInfo.iso.localeCompare(b.dateInfo.iso);
      } else if (Page2State.sortField === 'total') {
        comparison = a.total - b.total;
      } else if (Page2State.dynamicCategories.includes(Page2State.sortField)) {
        const cat = Page2State.sortField;
        const valA = a.counts[cat] || 0;
        const valB = b.counts[cat] || 0;
        comparison = valA - valB;
      }

      return Page2State.sortOrder === 'asc' ? comparison : -comparison;
    });

    return { filtered, dynamicCategories };
  }

  /**
   * Main Render Controller for Page 2
   */
  function renderPage2Dashboard() {
    // 1. Enforce Owner Role Authorization
    if (window.RBAC && typeof window.RBAC.isOwner === 'function' && !window.RBAC.isOwner()) {
      showPage2AccessDenied();
      return;
    }
    showPage2Authorized();

    const container = document.getElementById('page2Container');
    if (!container) return;

    // Build or update the data matrix
    const { filtered, dynamicCategories } = getFilteredAndSortedMatrix();

    // 2. Render Top Summary KPI Cards
    renderPage2KpiCards(filtered, Page2State.cachedMatrix);

    // 3. Render Table Header, Rows, and Footer Totals
    renderPage2Table(filtered, dynamicCategories);

    // 4. Update Sync Telemetry Badge
    updatePage2SyncBadge();

    // 5. Update Running Month Chip Dynamic Label
    updateRunningMonthChipLabel();
  }

  /**
   * Render Top KPI Cards for Page 2
   */
  function renderPage2KpiCards(filteredRows, allRows) {
    const todayIso = getTodayIso();
    const todayEntry = allRows.find(r => r.dateInfo.iso === todayIso);
    const todayTotal = todayEntry ? todayEntry.total : 0;

    let grandTotalFiltered = 0;
    filteredRows.forEach(r => { grandTotalFiltered += r.total; });

    const activeDays = filteredRows.length;
    const dailyAvg = activeDays > 0 ? (grandTotalFiltered / activeDays).toFixed(1) : '0';

    let peakDay = '—';
    let peakCount = 0;
    filteredRows.forEach(r => {
      if (r.total > peakCount) {
        peakCount = r.total;
        peakDay = `${r.dateInfo.display} (${r.total})`;
      }
    });

    const elToday = document.getElementById('p2KpiTodayWork');
    if (elToday) elToday.textContent = todayTotal.toLocaleString();

    const elTotal = document.getElementById('p2KpiTotalLogged');
    if (elTotal) elTotal.textContent = grandTotalFiltered.toLocaleString();

    const elDays = document.getElementById('p2KpiActiveDays');
    if (elDays) elDays.textContent = activeDays.toLocaleString();

    const elAvg = document.getElementById('p2KpiDailyAvg');
    if (elAvg) elAvg.textContent = dailyAvg;

    const elPeak = document.getElementById('p2KpiPeakDay');
    if (elPeak) elPeak.textContent = peakDay;
  }

  /**
   * Category Column Icon & Color Theme Mapping
   */
  function getCategoryTheme(catName) {
    switch (catName) {
      case 'BOM vs Physical Observation':
        return { icon: '📊', color: '#0284c7', bg: 'rgba(2, 132, 199, 0.12)', border: '#0284c7' };
      case 'BOM Findings Mail':
        return { icon: '✉️', color: '#ea580c', bg: 'rgba(234, 88, 12, 0.12)', border: '#ea580c' };
      case 'BOM Conversion':
        return { icon: '🔄', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.12)', border: '#38bdf8' };
      case 'FG BOM Upload':
        return { icon: '📦', color: '#10b981', bg: 'rgba(16, 185, 129, 0.12)', border: '#10b981' };
      case 'SFG BOM Upload':
        return { icon: '🧩', color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.12)', border: '#8b5cf6' };
      default:
        return { icon: '📑', color: '#06b6d4', bg: 'rgba(6, 182, 212, 0.12)', border: '#06b6d4' };
    }
  }

  /**
   * Render Page 2 Table
   */
  function renderPage2Table(filteredRows, dynamicCategories) {
    const thead = document.getElementById('page2TableThead');
    const tbody = document.getElementById('page2TableTbody');
    const tfoot = document.getElementById('page2TableTfoot');
    const emptyState = document.getElementById('page2EmptyState');
    const tableWrapper = document.getElementById('page2TableWrapper');

    if (!thead || !tbody) return;

    if (filteredRows.length === 0) {
      if (emptyState) emptyState.style.display = 'flex';
      if (tableWrapper) tableWrapper.style.display = 'none';
      return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (tableWrapper) tableWrapper.style.display = 'block';

    // 1. Build Thead Row
    const isDateSorted = Page2State.sortField === 'date';
    const dateArrow = isDateSorted ? (Page2State.sortOrder === 'asc' ? '▲' : '▼') : '↕';

    let theadHtml = `
      <tr>
        <th class="p2-th-sticky p2-th-date" onclick="window.handlePage2Sort('date')" title="Click to sort by date">
          <div class="p2-th-inner">
            <span>📅 Date</span>
            <span class="p2-sort-icon ${isDateSorted ? 'active' : ''}">${dateArrow}</span>
          </div>
        </th>
    `;

    dynamicCategories.forEach(cat => {
      const isCatSorted = Page2State.sortField === cat;
      const catArrow = isCatSorted ? (Page2State.sortOrder === 'asc' ? '▲' : '▼') : '↕';
      const theme = getCategoryTheme(cat);

      theadHtml += `
        <th class="p2-th-cat" onclick="window.handlePage2Sort('${cat}')" title="Click to sort by ${cat}">
          <div class="p2-th-inner">
            <span class="p2-th-icon">${theme.icon}</span>
            <span class="p2-th-label">${cat}</span>
            <span class="p2-sort-icon ${isCatSorted ? 'active' : ''}">${catArrow}</span>
          </div>
        </th>
      `;
    });

    const isTotalSorted = Page2State.sortField === 'total';
    const totalArrow = isTotalSorted ? (Page2State.sortOrder === 'asc' ? '▲' : '▼') : '↕';

    theadHtml += `
        <th class="p2-th-total" onclick="window.handlePage2Sort('total')" title="Click to sort by daily total">
          <div class="p2-th-inner">
            <span>⚡ Daily Total</span>
            <span class="p2-sort-icon ${isTotalSorted ? 'active' : ''}">${totalArrow}</span>
          </div>
        </th>
      </tr>
    `;
    thead.innerHTML = theadHtml;

    // 2. Build Tbody Rows
    const todayIso = getTodayIso();
    const colTotals = {};
    dynamicCategories.forEach(cat => { colTotals[cat] = 0; });
    let grandDailyTotal = 0;

    let tbodyHtml = '';
    filteredRows.forEach((row, idx) => {
      const isToday = row.dateInfo.iso === todayIso;
      const dayClass = isToday ? 'p2-row-today' : (idx % 2 === 0 ? 'p2-row-even' : 'p2-row-odd');
      
      tbodyHtml += `
        <tr class="p2-data-row ${dayClass}" data-iso="${row.dateInfo.iso}">
          <td class="p2-td-sticky p2-td-date">
            <div class="p2-date-cell">
              <span class="p2-date-text">${row.dateInfo.display}</span>
              <span class="p2-day-badge">${row.dateInfo.dayOfWeek}</span>
              ${isToday ? '<span class="p2-today-pill">Today</span>' : ''}
            </div>
          </td>
      `;

      dynamicCategories.forEach(cat => {
        const val = row.counts[cat] || 0;
        colTotals[cat] += val;

        const cellDisplay = val > 0 ? val.toLocaleString() : '<span class="p2-zero-dash">—</span>';
        const cellClass = val > 0 ? 'p2-val-positive' : 'p2-val-zero';

        tbodyHtml += `<td class="p2-td-val ${cellClass}">${cellDisplay}</td>`;
      });

      grandDailyTotal += row.total;

      tbodyHtml += `
          <td class="p2-td-total">
            <span class="p2-total-badge ${row.total > 0 ? 'active' : 'zero'}">${row.total.toLocaleString()}</span>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = tbodyHtml;

    // 3. Build Tfoot Summary Row (Grand Totals)
    if (tfoot) {
      let tfootHtml = `
        <tr class="p2-tfoot-row">
          <td class="p2-td-sticky p2-tfoot-label">
            <div class="p2-tfoot-total-wrap">
              <strong>Grand Total (${filteredRows.length} Days)</strong>
            </div>
          </td>
      `;

      dynamicCategories.forEach(cat => {
        const totalVal = colTotals[cat] || 0;
        tfootHtml += `
          <td class="p2-tfoot-val">
            <strong>${totalVal.toLocaleString()}</strong>
          </td>
        `;
      });

      tfootHtml += `
          <td class="p2-tfoot-grand">
            <span class="p2-grand-total-pill">${grandDailyTotal.toLocaleString()}</span>
          </td>
        </tr>
      `;
      tfoot.innerHTML = tfootHtml;
    }

    // Update row count indicator
    const countEl = document.getElementById('page2FilteredCount');
    if (countEl) countEl.textContent = `Showing ${filteredRows.length} date records`;
  }

  /**
   * Update Last Sync Telemetry Badge
   */
  function updatePage2SyncBadge() {
    const badge = document.getElementById('page2SyncBadge');
    if (!badge) return;

    if (Page2State.lastSyncTime) {
      const timeStr = Page2State.lastSyncTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      badge.innerHTML = `<span>🟢</span> <span>Synchronized with Google Sheet (${timeStr})</span>`;
      badge.className = 'page2-sync-badge active';
    } else {
      badge.innerHTML = `<span>⏳</span> <span>Connecting...</span>`;
      badge.className = 'page2-sync-badge';
    }
  }

  /**
   * Toggle Access Denied Card without clobbering innerHTML
   */
  function showPage2AccessDenied() {
    const mainContent = document.getElementById('page2MainContent');
    const deniedCard = document.getElementById('page2AccessDeniedCard');
    if (mainContent) mainContent.style.display = 'none';
    if (deniedCard) deniedCard.style.display = 'flex';
  }

  function showPage2Authorized() {
    const mainContent = document.getElementById('page2MainContent');
    const deniedCard = document.getElementById('page2AccessDeniedCard');
    if (mainContent) mainContent.style.display = 'block';
    if (deniedCard) deniedCard.style.display = 'none';
  }

  /**
   * Export Table Data to CSV
   */
  function exportPage2ToCsv() {
    const { filtered, dynamicCategories } = getFilteredAndSortedMatrix();
    if (!filtered || filtered.length === 0) {
      if (typeof window.showToast === 'function') window.showToast('No data available to export', 'warning');
      return;
    }

    const headers = ['Date', 'Day', ...dynamicCategories, 'Daily Total'];
    const csvRows = [headers.join(',')];

    filtered.forEach(row => {
      const line = [
        `"${row.dateInfo.display}"`,
        `"${row.dateInfo.dayOfWeek}"`
      ];

      dynamicCategories.forEach(cat => {
        line.push(row.counts[cat] || 0);
      });

      line.push(row.total);
      csvRows.push(line.join(','));
    });

    const csvContent = '\uFEFF' + csvRows.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Walton_Daily_Category_Tracking_${getTodayIso()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    if (typeof window.showToast === 'function') {
      window.showToast('📥 Daily Category-wise Tracking CSV downloaded successfully!', 'success');
    }
  }

  // Event Handlers attached to window
  window.handlePage2Search = function(query) {
    Page2State.searchQuery = query || '';
    renderPage2Dashboard();
  };

  window.handlePage2DateRange = function(start, end) {
    Page2State.startDate = start || '';
    Page2State.endDate = end || '';
    renderPage2Dashboard();
  };

  window.handlePage2QuickFilter = function(filterKey) {
    Page2State.quickFilter = filterKey;

    // Reset date pickers when quick chip is selected
    const startInput = document.getElementById('p2FilterStartDate');
    const endInput = document.getElementById('p2FilterEndDate');
    if (startInput) startInput.value = '';
    if (endInput) endInput.value = '';
    Page2State.startDate = '';
    Page2State.endDate = '';

    // Update chip active classes
    document.querySelectorAll('.p2-filter-chip').forEach(chip => {
      chip.classList.toggle('active', chip.getAttribute('data-filter') === filterKey);
    });

    renderPage2Dashboard();
  };

  window.handlePage2Sort = function(field) {
    if (Page2State.sortField === field) {
      Page2State.sortOrder = Page2State.sortOrder === 'asc' ? 'desc' : 'asc';
    } else {
      Page2State.sortField = field;
      Page2State.sortOrder = field === 'date' ? 'desc' : 'desc';
    }
    renderPage2Dashboard();
  };

  window.resetPage2Filters = function() {
    Page2State.searchQuery = '';
    Page2State.startDate = '';
    Page2State.endDate = '';
    Page2State.quickFilter = 'all';
    Page2State.sortField = 'date';
    Page2State.sortOrder = 'desc';

    const searchInput = document.getElementById('p2SearchInput');
    if (searchInput) searchInput.value = '';
    const startInput = document.getElementById('p2FilterStartDate');
    if (startInput) startInput.value = '';
    const endInput = document.getElementById('p2FilterEndDate');
    if (endInput) endInput.value = '';

    document.querySelectorAll('.p2-filter-chip').forEach(chip => {
      chip.classList.toggle('active', chip.getAttribute('data-filter') === 'all');
    });

    renderPage2Dashboard();
  };

  function updateRunningMonthChipLabel() {
    const chip = document.getElementById('p2RunningMonthChip');
    if (!chip) return;
    const now = new Date();
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    chip.textContent = `${monthNames[now.getMonth()]} ${now.getFullYear()} (Running Month)`;
  }

  window.exportPage2Csv = exportPage2ToCsv;

  window.refreshPage2TrackingData = function() {
    buildDailyCategoryMatrix();
    if (window.currentDashboardPage === 2) {
      renderPage2Dashboard();
    }
  };

  window.renderPage2Dashboard = renderPage2Dashboard;

  // Initialize Page 2 on DOMContentLoaded
  document.addEventListener('DOMContentLoaded', () => {
    // Check if initial cache exists and pre-build matrix
    try {
      updateRunningMonthChipLabel();
      buildDailyCategoryMatrix();
    } catch (e) {
      console.warn('[Page 2] Initial build warning:', e);
    }
  });

})(window);
