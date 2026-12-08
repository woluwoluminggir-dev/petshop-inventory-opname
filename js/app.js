(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});
  const { Planner, Store, Charts, Export } = PetStock;
  const { escapeHtml } = Charts;
  const { formatRupiah, formatNumber } = Planner;

  let state = Store.loadState();
  let activeTab = 'dashboard';
  // Planner selection state: { [productId]: { selected: boolean, orderQty: number } }
  let plannerSelection = {};
  let plannerInitialized = false;
  let currentViewedOpnameId = null;
  let selectedProductIds = new Set();
  let selectedSupplierIds = new Set();
  let quickAddSupplierTarget = null;

  const TAB_META = {
    dashboard: {
      title: 'Dashboard Ringkasan Stok',
      subtitle: 'Pantau stok kritis, cegah overstock, dan rencanakan belanja restok akurat.',
    },
    opname: {
      title: 'Stok Opname Toko / Petshop',
      subtitle: 'Bandingkan stok sistem dengan stok fisik di rak/gudang dan buat laporan resmi.',
    },
    planner: {
      title: 'Inventory Planner & Rencana Belanja',
      subtitle: 'Hitung jumlah belanja tepat agar tidak kekurangan stok maupun kelebihan stok.',
    },
    products: {
      title: 'Daftar Item / Master Produk',
      subtitle: 'Tambah item satuan atau massal, edit parameter stok, dan hapus daftar item.',
    },
    suppliers: {
      title: 'Daftar Supplier & Distributor',
      subtitle: 'Tambah, ubah, atau hapus daftar supplier beserta kontak WhatsApp dan lead time.',
    },
    history: {
      title: 'Riwayat Stok Opname & Purchase Order',
      subtitle: 'Pantau pesanan dalam pengiriman, arsip laporan opname, dan mutasi stok.',
    },
    settings: {
      title: 'Pengaturan Toko & Backup Data',
      subtitle: 'Atur identitas toko, target hari stok aman, dan cadangkan database Anda.',
    },
  };

  function persist() {
    Store.saveState(state);
  }

  function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  function getEnrichedProducts() {
    const pendingMap = Planner.buildPendingPoMap(state.purchaseOrders);
    return state.products.map((p) => {
      const pendingQty = pendingMap[p.id] || 0;
      const metrics = Planner.calculateProductMetrics(p, state.settings, pendingQty);
      return Object.assign({}, p, { metrics });
    });
  }

  function syncPlannerSelection(enriched) {
    const validIds = new Set(enriched.map((p) => p.id));
    Object.keys(plannerSelection).forEach((id) => {
      if (!validIds.has(id)) delete plannerSelection[id];
    });

    enriched.forEach((p) => {
      if (!plannerSelection[p.id]) {
        const autoSelect =
          !plannerInitialized &&
          (p.metrics.status === 'CRITICAL' || p.metrics.status === 'REORDER');
        plannerSelection[p.id] = {
          selected: autoSelect,
          orderQty: p.metrics.recommendedOrderQty || 1,
        };
      }
    });
    plannerInitialized = true;
  }

  function getStatusBadge(status, label) {
    const map = {
      CRITICAL: 'badge-critical',
      REORDER: 'badge-reorder',
      OPTIMAL: 'badge-optimal',
      OVERSTOCK: 'badge-overstock',
    };
    return `<span class="badge ${map[status] || 'badge-neutral'}">${escapeHtml(label)}</span>`;
  }

  function formatDaysCover(days) {
    if (days === Infinity) return '∞ (Tidak ada jual)';
    if (days <= 0) return '0 hari';
    if (days < 1) return `${Math.round(days * 24)} jam`;
    return `${formatNumber(days, 1)} hari`;
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tab}`);
    });
    const meta = TAB_META[tab] || TAB_META.dashboard;
    document.getElementById('pageTitle').textContent = meta.title;
    document.getElementById('pageSubtitle').textContent = meta.subtitle;
    document.getElementById('sidebar').classList.remove('open');
    renderActiveTab();
  }

  function renderGlobalBadges(enriched) {
    document.getElementById('sidebarStoreName').textContent =
      state.settings.storeName || 'WOLU WOLU PET STORE';

    const restockCount = enriched.filter(
      (p) => p.metrics.status === 'CRITICAL' || p.metrics.status === 'REORDER'
    ).length;

    const restockBadge = document.getElementById('navRestockBadge');
    restockBadge.textContent = restockCount;
    restockBadge.hidden = restockCount === 0;

    // Opname progress badge (uncounted items)
    const draftItems = state.opnameDraft?.items || {};
    const uncounted = enriched.filter((p) => {
      const entry = draftItems[p.id];
      return !entry || entry.physicalQty === '' || entry.physicalQty === null || entry.physicalQty === undefined;
    }).length;
    const opnameBadge = document.getElementById('navOpnameBadge');
    opnameBadge.textContent = uncounted;
    opnameBadge.hidden = uncounted === 0;

    // Sidebar health score: % of SKUs in OPTIMAL
    const optimalCount = enriched.filter((p) => p.metrics.status === 'OPTIMAL').length;
    const pct = enriched.length ? Math.round((optimalCount / enriched.length) * 100) : 0;
    const bar = document.getElementById('sidebarHealthBar');
    bar.style.width = `${pct}%`;
    bar.style.background = pct >= 70 ? '#10b981' : pct >= 45 ? '#f59e0b' : '#ef4444';
    document.getElementById('sidebarHealthMeta').textContent = `${optimalCount} dari ${enriched.length} SKU Optimal (${pct}%)`;
  }

  function getAllSupplierNames(enriched) {
    const masterNames = (state.suppliers || []).map((s) => s.name).filter(Boolean);
    const prodNames = (enriched || []).map((p) => p.supplier).filter(Boolean);
    return [...new Set([...masterNames, ...prodNames])].sort((a, b) => a.localeCompare(b));
  }

  function populateSupplierSelect(selectEl, selectedValue = '') {
    if (!selectEl) return;
    const masterList = (state.suppliers || [])
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
    const names = masterList.map((s) => s.name);
    const options = [];
    if (!names.length) {
      options.push('<option value="Tanpa Supplier">Tanpa Supplier</option>');
    } else {
      options.push('<option value="Tanpa Supplier">Tanpa Supplier</option>');
      masterList.forEach((s) => {
        options.push(`<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`);
      });
    }
    if (selectedValue && selectedValue !== 'Tanpa Supplier' && !names.includes(selectedValue)) {
      options.push(`<option value="${escapeHtml(selectedValue)}">${escapeHtml(selectedValue)}</option>`);
    }
    selectEl.innerHTML = options.join('');
    if (selectedValue) {
      selectEl.value = selectedValue;
    } else if (masterList.length) {
      selectEl.value = masterList[0].name;
    } else {
      selectEl.value = 'Tanpa Supplier';
    }
  }

  function populateFilterDropdowns(enriched) {
    const categories = [...new Set(enriched.map((p) => p.category).filter(Boolean))].sort();
    const suppliers = getAllSupplierNames(enriched);

    ['opnameCategoryFilter', 'productCategoryFilter'].forEach((id) => {
      const sel = document.getElementById(id);
      const prev = sel.value;
      sel.innerHTML =
        '<option value="ALL">Semua Kategori</option>' +
        categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      if (categories.includes(prev)) sel.value = prev;
    });

    const supSel = document.getElementById('plannerSupplierFilter');
    const prevSup = supSel.value;
    supSel.innerHTML =
      '<option value="ALL">Semua Supplier</option>' +
      suppliers.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    if (suppliers.includes(prevSup)) supSel.value = prevSup;

    // Update datalist suggestions
    document.getElementById('supplierSuggestions').innerHTML = suppliers
      .map((s) => `<option value="${escapeHtml(s)}"></option>`)
      .join('');
  }

  function renderActiveTab() {
    const enriched = getEnrichedProducts();
    syncPlannerSelection(enriched);
    renderGlobalBadges(enriched);
    populateFilterDropdowns(enriched);

    if (activeTab === 'dashboard') renderDashboard(enriched);
    else if (activeTab === 'opname') renderOpname(enriched);
    else if (activeTab === 'planner') renderPlanner(enriched);
    else if (activeTab === 'products') renderProducts(enriched);
    else if (activeTab === 'suppliers') renderSuppliers(enriched);
    else if (activeTab === 'history') renderHistory(enriched);
    else if (activeTab === 'settings') renderSettings();
  }

  // ==================== DASHBOARD ====================
  function renderDashboard(enriched) {
    const counts = { CRITICAL: 0, REORDER: 0, OPTIMAL: 0, OVERSTOCK: 0 };
    let totalStockValue = 0;
    let totalOverstockValue = 0;
    let totalRestockBudget = 0;

    enriched.forEach((p) => {
      counts[p.metrics.status] += 1;
      totalStockValue += p.metrics.stockValue;
      totalOverstockValue += p.metrics.overstockValue;
      totalRestockBudget += p.metrics.recommendedCost;
    });

    const pendingPos = state.purchaseOrders.filter((po) => po.status === 'PENDING').length;

    document.getElementById('dashboardKpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Total Nilai Aset Stok</div>
        <div class="kpi-value">${formatRupiah(totalStockValue)}</div>
        <div class="kpi-sub">${enriched.length} SKU aktif &bull; ${pendingPos} PO dalam pengiriman</div>
      </div>
      <div class="kpi-card danger">
        <div class="kpi-label">Perlu Segera Restok</div>
        <div class="kpi-value">${counts.CRITICAL + counts.REORDER} SKU</div>
        <div class="kpi-sub">${counts.CRITICAL} Kritis/Habis &bull; ${counts.REORDER} Masuk ROP</div>
      </div>
      <div class="kpi-card warning">
        <div class="kpi-label">Estimasi Budget Belanja</div>
        <div class="kpi-value">${formatRupiah(totalRestockBudget)}</div>
        <div class="kpi-sub">Untuk mengisi kembali ke batas Max Stok aman</div>
      </div>
      <div class="kpi-card overstock">
        <div class="kpi-label">Modal Tertahan (Overstock)</div>
        <div class="kpi-value">${formatRupiah(totalOverstockValue)}</div>
        <div class="kpi-sub">${counts.OVERSTOCK} SKU kelebihan stok — tahan belanja!</div>
      </div>
    `;

    Charts.renderStatusDonut(document.getElementById('statusDonutChart'), counts);
    Charts.renderCategoryBarChart(document.getElementById('categoryBarChart'), enriched);

    // Priority Restock Table
    const restockList = enriched
      .filter((p) => p.metrics.status === 'CRITICAL' || p.metrics.status === 'REORDER')
      .sort((a, b) => a.metrics.daysOfSupply - b.metrics.daysOfSupply)
      .slice(0, 7);

    const restockBody = document.getElementById('dashRestockBody');
    if (!restockList.length) {
      restockBody.innerHTML =
        '<tr><td colspan="6" class="empty-state">Semua stok dalam kondisi aman, tidak ada yang perlu restok saat ini.</td></tr>';
    } else {
      restockBody.innerHTML = restockList
        .map(
          (p) => `
        <tr class="${p.metrics.status === 'CRITICAL' ? 'row-critical' : ''}">
          <td>
            <div class="prod-title">${escapeHtml(p.name)}</div>
            <div class="prod-sub">${escapeHtml(p.supplier)}</div>
          </td>
          <td class="num"><strong>${p.stock}</strong> ${escapeHtml(p.unit)}${p.metrics.pendingPoQty ? ` <span class="badge badge-info">+${p.metrics.pendingPoQty} PO</span>` : ''}</td>
          <td class="num">${p.metrics.reorderPoint}</td>
          <td class="num">${formatDaysCover(p.metrics.daysOfSupply)}</td>
          <td class="num"><strong>${p.metrics.recommendedOrderQty} ${escapeHtml(p.unit)}</strong></td>
          <td>${getStatusBadge(p.metrics.status, p.metrics.statusLabel)}</td>
        </tr>`
        )
        .join('');
    }

    // Overstock & Expiry Warnings
    const warningList = enriched
      .filter((p) => p.metrics.status === 'OVERSTOCK' || p.metrics.expiryStatus !== 'OK')
      .slice(0, 7);

    const warnBody = document.getElementById('dashWarningBody');
    if (!warningList.length) {
      warnBody.innerHTML =
        '<tr><td colspan="5" class="empty-state">Tidak ada barang overstock atau mendekati kedaluwarsa.</td></tr>';
    } else {
      warnBody.innerHTML = warningList
        .map((p) => {
          const warnBadges = [];
          if (p.metrics.status === 'OVERSTOCK') {
            warnBadges.push(getStatusBadge('OVERSTOCK', `Over +${p.metrics.overstockQty} ${p.unit}`));
          }
          if (p.metrics.expiryStatus !== 'OK') {
            const cls = p.metrics.expiryStatus === 'EXPIRED' ? 'danger' : 'warning';
            warnBadges.push(`<span class="tag-exp ${cls}">⏳ ${escapeHtml(p.metrics.expiryNote)}</span>`);
          }
          return `
            <tr class="${p.metrics.status === 'OVERSTOCK' ? 'row-overstock' : ''}">
              <td>
                <div class="prod-title">${escapeHtml(p.name)}</div>
                <div class="prod-sub">${escapeHtml(p.category)}</div>
              </td>
              <td class="num"><strong>${p.stock}</strong> ${escapeHtml(p.unit)}</td>
              <td class="num">${p.metrics.maxStock}</td>
              <td class="num">${formatDaysCover(p.metrics.daysOfSupply)}</td>
              <td>${warnBadges.join(' ')}</td>
            </tr>
          `;
        })
        .join('');
    }
  }

  // ==================== STOK OPNAME ====================
  function computeOpnameRows(enriched) {
    const draft = state.opnameDraft || { items: {} };
    return enriched.map((p) => {
      const entry = draft.items?.[p.id] || {};
      const hasCount =
        entry.physicalQty !== undefined && entry.physicalQty !== null && entry.physicalQty !== '';
      const physicalQty = hasCount ? Math.max(0, Number(entry.physicalQty) || 0) : null;
      const diffQty = hasCount ? physicalQty - p.stock : 0;
      const diffValue = diffQty * p.costPrice;
      const status = !hasCount ? 'UNCOUNTED' : diffQty === 0 ? 'MATCH' : 'DIFF';
      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        rack: p.rack,
        supplier: p.supplier,
        unit: p.unit,
        costPrice: p.costPrice,
        systemQty: p.stock,
        physicalQty,
        diffQty,
        diffValue,
        reason: entry.reason || '',
        status,
      };
    });
  }

  function computeOpnameSummary(rows) {
    let counted = 0;
    let matchedCount = 0;
    let diffCount = 0;
    let totalVarianceQty = 0;
    let totalVarianceValue = 0;
    let totalSystemValue = 0;
    let totalPhysicalValue = 0;

    rows.forEach((r) => {
      const sysVal = r.systemQty * r.costPrice;
      totalSystemValue += sysVal;
      if (r.status !== 'UNCOUNTED') {
        counted += 1;
        totalPhysicalValue += r.physicalQty * r.costPrice;
        if (r.diffQty === 0) matchedCount += 1;
        else {
          diffCount += 1;
          totalVarianceQty += r.diffQty;
          totalVarianceValue += r.diffValue;
        }
      } else {
        totalPhysicalValue += sysVal;
      }
    });

    return {
      totalSkus: rows.length,
      counted,
      uncounted: rows.length - counted,
      matchedCount,
      diffCount,
      totalVarianceQty,
      totalVarianceValue,
      totalSystemValue,
      totalPhysicalValue,
    };
  }

  function renderOpname(enriched) {
    if (!state.opnameDraft) {
      state.opnameDraft = {
        date: Store.todayIso(),
        officer: state.settings.defaultOfficer || '',
        note: '',
        items: {},
      };
    }

    document.getElementById('opnameDate').value = state.opnameDraft.date || Store.todayIso();
    document.getElementById('opnameOfficer').value = state.opnameDraft.officer || '';
    document.getElementById('opnameNote').value = state.opnameDraft.note || '';

    const allRows = computeOpnameRows(enriched);
    const summary = computeOpnameSummary(allRows);

    const varClass =
      summary.totalVarianceValue < 0 ? 'diff-neg' : summary.totalVarianceValue > 0 ? 'diff-pos' : 'diff-zero';

    document.getElementById('opnameSummaryBar').innerHTML = `
      <div class="opname-stat">
        <span>Progres Hitung</span>
        <strong>${summary.counted} / ${summary.totalSkus} SKU</strong>
      </div>
      <div class="opname-stat">
        <span>Cocok / Ada Selisih</span>
        <strong>${summary.matchedCount} Cocok &bull; <span class="diff-neg">${summary.diffCount} Selisih</span></strong>
      </div>
      <div class="opname-stat">
        <span>Nilai Stok Sistem</span>
        <strong>${formatRupiah(summary.totalSystemValue)}</strong>
      </div>
      <div class="opname-stat">
        <span>Selisih Nilai Opname</span>
        <strong class="${varClass}">${formatRupiah(summary.totalVarianceValue)}</strong>
      </div>
    `;

    const q = document.getElementById('opnameSearch').value.trim().toLowerCase();
    const cat = document.getElementById('opnameCategoryFilter').value;
    const st = document.getElementById('opnameStatusFilter').value;

    const filtered = allRows.filter((r) => {
      if (cat !== 'ALL' && r.category !== cat) return false;
      if (st !== 'ALL' && r.status !== st) return false;
      if (q) {
        const hay = `${r.sku} ${r.name} ${r.supplier} ${r.rack}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const tbody = document.getElementById('opnameTableBody');
    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="empty-state">Tidak ada produk yang cocok dengan filter opname.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((r) => {
        const diffCls = r.diffQty < 0 ? 'diff-neg' : r.diffQty > 0 ? 'diff-pos' : 'diff-zero';
        const diffStr =
          r.status === 'UNCOUNTED'
            ? '-'
            : r.diffQty > 0
              ? `+${r.diffQty}`
              : String(r.diffQty);
        const valStr = r.status === 'UNCOUNTED' ? '-' : formatRupiah(r.diffValue);

        let badge = '<span class="badge badge-neutral">Belum Dihitung</span>';
        if (r.status === 'MATCH') badge = '<span class="badge badge-optimal">✓ Cocok</span>';
        else if (r.status === 'DIFF') {
          badge =
            r.diffQty < 0
              ? '<span class="badge badge-critical">Selisih Kurang</span>'
              : '<span class="badge badge-info">Selisih Lebih</span>';
        }

        const physVal = r.physicalQty !== null ? r.physicalQty : '';

        return `
          <tr data-opname-id="${r.productId}">
            <td>
              <div class="prod-title">${escapeHtml(r.name)}</div>
              <div class="prod-sub">${escapeHtml(r.sku)} &bull; ${escapeHtml(r.unit)}</div>
            </td>
            <td>
              <div>${escapeHtml(r.category)}</div>
              <div class="prod-sub">${escapeHtml(r.rack || '-')}</div>
            </td>
            <td class="num"><strong>${r.systemQty}</strong> ${escapeHtml(r.unit)}</td>
            <td class="num">
              <div class="stepper-input">
                <button type="button" class="opname-dec" data-id="${r.productId}" title="Kurangi 1">−</button>
                <input
                  type="number"
                  min="0"
                  step="1"
                  class="opname-qty-input"
                  data-id="${r.productId}"
                  value="${physVal}"
                  placeholder="..."
                />
                <button type="button" class="opname-inc" data-id="${r.productId}" title="Tambah 1">+</button>
              </div>
            </td>
            <td class="num"><span class="${r.status === 'UNCOUNTED' ? 'muted' : diffCls}">${diffStr}</span></td>
            <td class="num"><span class="${r.status === 'UNCOUNTED' ? 'muted' : diffCls}">${valStr}</span></td>
            <td>
              <input
                type="text"
                class="opname-reason-input"
                data-id="${r.productId}"
                value="${escapeHtml(r.reason)}"
                placeholder="Rusak / expired / salah catat..."
              />
            </td>
            <td>${badge}</td>
          </tr>
        `;
      })
      .join('');
  }

  // ==================== INVENTORY PLANNER ====================
  function renderPlanner(enriched) {
    const q = document.getElementById('plannerSearch').value.trim().toLowerCase();
    const statusFilter = document.getElementById('plannerStatusFilter').value;
    const supFilter = document.getElementById('plannerSupplierFilter').value;

    const counts = { CRITICAL: 0, REORDER: 0, OPTIMAL: 0, OVERSTOCK: 0 };
    enriched.forEach((p) => (counts[p.metrics.status] += 1));

    const selectedItems = [];
    let selectedBudget = 0;
    enriched.forEach((p) => {
      const sel = plannerSelection[p.id];
      if (sel && sel.selected && sel.orderQty > 0) {
        selectedItems.push(Object.assign({}, p, { orderQty: sel.orderQty }));
        selectedBudget += sel.orderQty * p.costPrice;
      }
    });

    document.getElementById('plannerKpis').innerHTML = `
      <div class="kpi-card danger">
        <div class="kpi-label">Kritis / Stok Habis</div>
        <div class="kpi-value">${counts.CRITICAL} SKU</div>
        <div class="kpi-sub">Stok &le; Safety Stock, wajib restok segera</div>
      </div>
      <div class="kpi-card warning">
        <div class="kpi-label">Masuk Titik Pesan (ROP)</div>
        <div class="kpi-value">${counts.REORDER} SKU</div>
        <div class="kpi-sub">Pesan sekarang agar datang sebelum habis</div>
      </div>
      <div class="kpi-card overstock">
        <div class="kpi-label">Overstock (Tahan Belanja)</div>
        <div class="kpi-value">${counts.OVERSTOCK} SKU</div>
        <div class="kpi-sub">Stok melebihi batas Max, jangan dibeli dulu</div>
      </div>
      <div class="kpi-card success">
        <div class="kpi-label">Rencana Belanja Dipilih</div>
        <div class="kpi-value">${formatRupiah(selectedBudget)}</div>
        <div class="kpi-sub">${selectedItems.length} SKU siap dipesan ke supplier</div>
      </div>
    `;

    const filtered = enriched.filter((p) => {
      if (statusFilter === 'NEED_RESTOCK') {
        if (p.metrics.status !== 'CRITICAL' && p.metrics.status !== 'REORDER') return false;
      } else if (statusFilter !== 'ALL' && p.metrics.status !== statusFilter) {
        return false;
      }
      if (supFilter !== 'ALL' && p.supplier !== supFilter) return false;
      if (q) {
        const hay = `${p.sku} ${p.name} ${p.supplier} ${p.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Sort priority: CRITICAL -> REORDER -> OPTIMAL -> OVERSTOCK
    const priority = { CRITICAL: 0, REORDER: 1, OPTIMAL: 2, OVERSTOCK: 3 };
    filtered.sort(
      (a, b) =>
        priority[a.metrics.status] - priority[b.metrics.status] ||
        a.metrics.daysOfSupply - b.metrics.daysOfSupply
    );

    const tbody = document.getElementById('plannerTableBody');
    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="10" class="empty-state">Tidak ada produk pada filter ini. Coba ubah filter ke "Semua Produk".</td></tr>';
    } else {
      tbody.innerHTML = filtered
        .map((p) => {
          const m = p.metrics;
          const sel = plannerSelection[p.id] || { selected: false, orderQty: m.recommendedOrderQty || 1 };
          const rowCls =
            m.status === 'CRITICAL' ? 'row-critical' : m.status === 'OVERSTOCK' ? 'row-overstock' : '';
          const subTotal = sel.selected ? sel.orderQty * p.costPrice : 0;
          const projectedStock = m.effectiveStock + (sel.selected ? sel.orderQty : 0);
          const projectedDays =
            p.avgDailySales > 0 ? projectedStock / p.avgDailySales : projectedStock > 0 ? Infinity : 0;

          const warnings = [];
          if (m.expiryStatus !== 'OK') {
            warnings.push(
              `<span class="tag-exp ${m.expiryStatus === 'EXPIRED' ? 'danger' : 'warning'}">⏳ ${escapeHtml(m.expiryNote)}</span>`
            );
          }
          if (sel.selected && m.maxStock > 0 && projectedStock > m.overstockLimit) {
            warnings.push(
              `<span class="tag-exp warning">⚠️ Melebihi Max (${projectedStock}/${m.maxStock})</span>`
            );
          }

          return `
            <tr class="${rowCls}">
              <td>
                <input type="checkbox" class="planner-row-check" data-id="${p.id}" ${sel.selected ? 'checked' : ''} />
              </td>
              <td>
                <div class="prod-title">${escapeHtml(p.name)}</div>
                <div class="prod-sub">${escapeHtml(p.sku)} &bull; ${escapeHtml(p.supplier)}</div>
                ${warnings.join(' ')}
              </td>
              <td class="num">
                <strong>${p.stock}</strong> ${escapeHtml(p.unit)}
                ${m.pendingPoQty > 0 ? `<div class="prod-sub" style="color:var(--info);">+${m.pendingPoQty} dlm PO</div>` : ''}
              </td>
              <td class="num">${formatNumber(p.avgDailySales, 1)} / hr<div class="prod-sub">LT: ${p.leadTimeDays} hr</div></td>
              <td class="num">${m.reorderPoint} / ${m.maxStock}</td>
              <td class="num">
                ${formatDaysCover(m.daysOfSupply)}
                ${sel.selected && sel.orderQty > 0 ? `<div class="prod-sub" style="color:var(--primary);">→ ${formatDaysCover(projectedDays)}</div>` : ''}
              </td>
              <td>${getStatusBadge(m.status, m.statusLabel)}</td>
              <td class="num">
                ${
                  m.recommendedOrderQty > 0
                    ? `<strong>${m.recommendedOrderQty} ${escapeHtml(p.unit)}</strong>`
                    : m.status === 'OVERSTOCK'
                      ? `<span class="muted" style="color:var(--overstock);">Stop beli (+${m.overstockQty})</span>`
                      : '<span class="muted">0</span>'
                }
              </td>
              <td class="num">
                <input
                  type="number"
                  min="0"
                  step="1"
                  class="qty-plan-input"
                  data-id="${p.id}"
                  value="${sel.orderQty}"
                />
              </td>
              <td class="num"><strong>${formatRupiah(subTotal)}</strong></td>
            </tr>
          `;
        })
        .join('');
    }

    renderSupplierOrderGroups(selectedItems, selectedBudget);
  }

  function renderSupplierOrderGroups(selectedItems, totalBudget) {
    document.getElementById('plannerTotalBudget').textContent = formatRupiah(totalBudget);
    const container = document.getElementById('supplierOrderGroups');

    if (!selectedItems.length) {
      container.innerHTML =
        '<div class="empty-state">Centang produk pada tabel di atas (atau klik <strong>Pilih Otomatis Rekomendasi</strong>) untuk menyusun daftar belanja per supplier.</div>';
      return;
    }

    const bySupplier = {};
    selectedItems.forEach((it) => {
      const sup = it.supplier || 'Supplier Umum';
      if (!bySupplier[sup]) bySupplier[sup] = [];
      bySupplier[sup].push(it);
    });

    container.innerHTML = Object.entries(bySupplier)
      .map(([supplier, items]) => {
        const subTotal = items.reduce((acc, it) => acc + it.orderQty * it.costPrice, 0);
        const supObj = (state.suppliers || []).find((s) => s.name === supplier);
        const phoneTag = supObj?.phone ? ` &bull; WA: ${escapeHtml(supObj.phone)}` : '';
        const listHtml = items
          .map(
            (it) => `
          <li>
            <span>${escapeHtml(it.name)} <strong>(${it.orderQty} ${escapeHtml(it.unit)})</strong></span>
            <span>${formatRupiah(it.orderQty * it.costPrice)}</span>
          </li>`
          )
          .join('');

        return `
          <div class="supplier-card">
            <div class="supplier-card-header">
              <div>
                <strong>🏪 ${escapeHtml(supplier)}</strong>
                <div class="muted">${items.length} SKU dipilih${phoneTag}</div>
              </div>
              <strong>${formatRupiah(subTotal)}</strong>
            </div>
            <ul class="supplier-items-list">${listHtml}</ul>
            <div class="supplier-card-actions">
              <button type="button" class="btn btn-sm btn-outline btn-wa-supplier" data-supplier="${escapeHtml(supplier)}">
                💬 Format WhatsApp
              </button>
              <button type="button" class="btn btn-sm btn-primary btn-create-po" data-supplier="${escapeHtml(supplier)}">
                🚚 Buat PO (Dalam Pengiriman)
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // ==================== DAFTAR ITEM / MASTER PRODUK ====================
  function updateProductBulkUi(visibleIds = []) {
    const validIds = new Set(state.products.map((p) => p.id));
    [...selectedProductIds].forEach((id) => {
      if (!validIds.has(id)) selectedProductIds.delete(id);
    });
    const count = selectedProductIds.size;
    const bulkBtn = document.getElementById('btnBulkDeleteProducts');
    document.getElementById('selectedProductCount').textContent = count;
    bulkBtn.hidden = count === 0;

    const checkAll = document.getElementById('productsCheckAll');
    if (checkAll) {
      checkAll.checked =
        visibleIds.length > 0 && visibleIds.every((id) => selectedProductIds.has(id));
    }
  }

  function deleteProductsByIds(ids) {
    const idSet = new Set(ids);
    const removedCount = state.products.filter((p) => idSet.has(p.id)).length;
    if (!removedCount) return;
    state.products = state.products.filter((p) => !idSet.has(p.id));
    ids.forEach((id) => {
      if (state.opnameDraft?.items) delete state.opnameDraft.items[id];
      delete plannerSelection[id];
      selectedProductIds.delete(id);
    });
    persist();
    showToast(`${removedCount} item berhasil dihapus dari daftar.`);
    renderActiveTab();
  }

  function renderProducts(enriched) {
    const q = document.getElementById('productSearch').value.trim().toLowerCase();
    const cat = document.getElementById('productCategoryFilter').value;
    const sortBy = document.getElementById('productSort').value;

    let list = enriched.filter((p) => {
      if (cat !== 'ALL' && p.category !== cat) return false;
      if (q) {
        const hay = `${p.sku} ${p.name} ${p.category} ${p.supplier} ${p.rack}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'stock_asc') return a.stock - b.stock;
      if (sortBy === 'stock_desc') return b.stock - a.stock;
      if (sortBy === 'value_desc') return b.metrics.stockValue - a.metrics.stockValue;
      if (sortBy === 'expiry_asc') {
        const da = a.metrics.daysUntilExpiry ?? 99999;
        const db = b.metrics.daysUntilExpiry ?? 99999;
        return da - db;
      }
      return a.name.localeCompare(b.name);
    });

    updateProductBulkUi(list.map((p) => p.id));

    const tbody = document.getElementById('productsTableBody');
    if (!list.length) {
      tbody.innerHTML =
        '<tr><td colspan="9" class="empty-state">Belum ada item. Klik "+ Tambah Item Baru" atau "Tambah Banyak Item" untuk memulai.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map((p) => {
        const m = p.metrics;
        let expHtml = '<span class="muted">-</span>';
        if (p.expiryDate) {
          const cls =
            m.expiryStatus === 'EXPIRED'
              ? 'danger'
              : m.expiryStatus !== 'OK'
                ? 'warning'
                : '';
          expHtml = `<div>${escapeHtml(p.expiryDate)}</div>${cls ? `<span class="tag-exp ${cls}">${escapeHtml(m.expiryNote)}</span>` : ''}`;
        }

        const isChecked = selectedProductIds.has(p.id);
        return `
          <tr>
            <td>
              <input type="checkbox" class="prod-row-check" data-id="${p.id}" ${isChecked ? 'checked' : ''} />
            </td>
            <td>
              <div class="prod-title">${escapeHtml(p.name)}</div>
              <div class="prod-sub">${escapeHtml(p.sku)} &bull; Rak: ${escapeHtml(p.rack || '-')}</div>
            </td>
            <td>
              <div>${escapeHtml(p.category)}</div>
              <div class="prod-sub">${escapeHtml(p.supplier || 'Tanpa Supplier')}</div>
            </td>
            <td class="num">
              <strong>${p.stock}</strong> ${escapeHtml(p.unit)}
              <div>${getStatusBadge(m.status, m.statusLabel)}</div>
            </td>
            <td class="num">
              <div>${formatNumber(p.avgDailySales, 1)} / hari</div>
              <div class="prod-sub">Lead time: ${p.leadTimeDays} hari</div>
            </td>
            <td class="num">
              <div>${m.safetyStock} / ${m.reorderPoint} / ${m.maxStock}</div>
              <div class="prod-sub">Target ${m.targetDays} hr</div>
            </td>
            <td class="num">
              <div>Beli: ${formatRupiah(p.costPrice)}</div>
              <div class="prod-sub">Jual: ${formatRupiah(p.sellPrice)}</div>
            </td>
            <td>${expHtml}</td>
            <td>
              <div style="display:flex;gap:0.35rem;">
                <button type="button" class="btn btn-sm btn-outline btn-edit-product" data-id="${p.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-outline btn-delete-product" data-id="${p.id}" style="color:var(--danger);">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // ==================== DAFTAR SUPPLIER ====================
  function updateSupplierBulkUi(visibleIds = []) {
    const validIds = new Set((state.suppliers || []).map((s) => s.id));
    [...selectedSupplierIds].forEach((id) => {
      if (!validIds.has(id)) selectedSupplierIds.delete(id);
    });
    const count = selectedSupplierIds.size;
    const bulkBtn = document.getElementById('btnBulkDeleteSuppliers');
    document.getElementById('selectedSupplierCount').textContent = count;
    bulkBtn.hidden = count === 0;

    const checkAll = document.getElementById('suppliersCheckAll');
    if (checkAll) {
      checkAll.checked =
        visibleIds.length > 0 && visibleIds.every((id) => selectedSupplierIds.has(id));
    }
  }

  function deleteSuppliersByIds(ids) {
    const idSet = new Set(ids);
    const toRemove = (state.suppliers || []).filter((s) => idSet.has(s.id));
    if (!toRemove.length) return;

    const removedNames = new Set(toRemove.map((s) => s.name));
    const affectedProducts = state.products.filter((p) => removedNames.has(p.supplier)).length;

    const msg =
      affectedProducts > 0
        ? `Hapus ${toRemove.length} supplier terpilih?\n\nCatatan: ${affectedProducts} item yang memakai supplier ini akan diubah menjadi "Tanpa Supplier" (item tetap tersimpan).`
        : `Hapus ${toRemove.length} supplier terpilih dari daftar?`;

    if (!confirm(msg)) return;

    state.suppliers = state.suppliers.filter((s) => !idSet.has(s.id));
    if (affectedProducts > 0) {
      state.products.forEach((p) => {
        if (removedNames.has(p.supplier)) {
          p.supplier = 'Tanpa Supplier';
        }
      });
    }
    ids.forEach((id) => selectedSupplierIds.delete(id));
    persist();
    showToast(`${toRemove.length} supplier dihapus.`);
    renderActiveTab();
  }

  function renderSuppliers(enriched) {
    const suppliers = state.suppliers || [];
    const q = document.getElementById('supplierSearch').value.trim().toLowerCase();

    const itemCountMap = {};
    (enriched || state.products).forEach((p) => {
      const key = (p.supplier || '').trim();
      if (key) itemCountMap[key] = (itemCountMap[key] || 0) + 1;
    });

    const avgLeadTime = suppliers.length
      ? suppliers.reduce((s, x) => s + (Number(x.leadTimeDays) || 0), 0) / suppliers.length
      : 0;
    const withPhone = suppliers.filter((s) => (s.phone || '').trim()).length;
    const linkedItems = suppliers.reduce((sum, s) => sum + (itemCountMap[s.name] || 0), 0);

    document.getElementById('supplierKpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Total Supplier</div>
        <div class="kpi-value">${suppliers.length}</div>
        <div class="kpi-sub">Distributor terdaftar</div>
      </div>
      <div class="kpi-card success">
        <div class="kpi-label">Memiliki Kontak WA/Telp</div>
        <div class="kpi-value">${withPhone}</div>
        <div class="kpi-sub">Siap dihubungi saat restok</div>
      </div>
      <div class="kpi-card warning">
        <div class="kpi-label">Rata-rata Lead Time</div>
        <div class="kpi-value">${formatNumber(avgLeadTime, 1)} Hari</div>
        <div class="kpi-sub">Waktu tunggu pengiriman</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Item Terhubung</div>
        <div class="kpi-value">${linkedItems} SKU</div>
        <div class="kpi-sub">Dari total ${state.products.length} item</div>
      </div>
    `;

    const filtered = suppliers
      .filter((s) => {
        if (!q) return true;
        const hay = `${s.name} ${s.phone || ''} ${s.address || ''} ${s.notes || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    updateSupplierBulkUi(filtered.map((s) => s.id));

    const tbody = document.getElementById('suppliersTableBody');
    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="7" class="empty-state">Belum ada supplier. Klik "+ Tambah Supplier Baru" untuk menambahkan.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((s) => {
        const count = itemCountMap[s.name] || 0;
        const isChecked = selectedSupplierIds.has(s.id);
        return `
          <tr>
            <td>
              <input type="checkbox" class="sup-row-check" data-id="${s.id}" ${isChecked ? 'checked' : ''} />
            </td>
            <td>
              <div class="prod-title">${escapeHtml(s.name)}</div>
              <div class="prod-sub">${escapeHtml(s.address || '-')}</div>
            </td>
            <td>${s.phone ? `<strong>${escapeHtml(s.phone)}</strong>` : '<span class="muted">-</span>'}</td>
            <td class="num"><strong>${Number(s.leadTimeDays) || 0}</strong> hari</td>
            <td class="num"><span class="badge badge-neutral">${count} item</span></td>
            <td>${escapeHtml(s.notes || '-')}</td>
            <td>
              <div style="display:flex;gap:0.35rem;">
                <button type="button" class="btn btn-sm btn-outline btn-edit-supplier" data-id="${s.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-outline btn-delete-supplier" data-id="${s.id}" style="color:var(--danger);">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // ==================== RIWAYAT & PO ====================
  function renderHistory() {
    const poContainer = document.getElementById('poListContainer');
    if (!state.purchaseOrders.length) {
      poContainer.innerHTML = '<div class="empty-state">Belum ada Purchase Order (PO).</div>';
    } else {
      poContainer.innerHTML = state.purchaseOrders
        .slice()
        .reverse()
        .map((po) => {
          const isPending = po.status === 'PENDING';
          const itemsSummary = po.items
            .map((it) => `${it.name} (${it.qty} ${it.unit})`)
            .join(', ');
          return `
            <div class="history-item">
              <div>
                <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.2rem;">
                  <strong>${escapeHtml(po.poNumber)}</strong>
                  <span class="badge ${isPending ? 'badge-reorder' : 'badge-optimal'}">
                    ${isPending ? '🚚 Dalam Pengiriman' : '✓ Diterima'}
                  </span>
                </div>
                <div class="prod-sub"><strong>${escapeHtml(po.supplier)}</strong> &bull; ${escapeHtml(po.createdAt)} &bull; Total: ${formatRupiah(po.totalCost)}</div>
                <div class="prod-sub" style="margin-top:0.2rem;">${escapeHtml(itemsSummary)}</div>
              </div>
              <div style="display:flex;gap:0.4rem;flex-shrink:0;">
                ${
                  isPending
                    ? `<button type="button" class="btn btn-sm btn-primary btn-receive-po" data-id="${po.id}">✓ Terima Barang</button>
                       <button type="button" class="btn btn-sm btn-outline btn-cancel-po" data-id="${po.id}">Batal</button>`
                    : `<span class="muted">Selesai</span>`
                }
              </div>
            </div>
          `;
        })
        .join('');
    }

    const opContainer = document.getElementById('opnameHistoryContainer');
    if (!state.opnameHistory.length) {
      opContainer.innerHTML = '<div class="empty-state">Belum ada laporan stok opname yang disimpan.</div>';
    } else {
      opContainer.innerHTML = state.opnameHistory
        .slice()
        .reverse()
        .map((op) => {
          const varCls = op.totalVarianceValue < 0 ? 'diff-neg' : op.totalVarianceValue > 0 ? 'diff-pos' : 'diff-zero';
          return `
            <div class="history-item">
              <div>
                <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.2rem;">
                  <strong>Opname ${escapeHtml(op.date)}</strong>
                  <span class="badge ${op.diffCount === 0 ? 'badge-optimal' : 'badge-reorder'}">
                    ${op.diffCount === 0 ? 'Semua Cocok' : `${op.diffCount} SKU Selisih`}
                  </span>
                </div>
                <div class="prod-sub">Petugas: ${escapeHtml(op.officer || '-')} &bull; ${escapeHtml(op.note || 'Tanpa catatan')}</div>
                <div class="prod-sub">
                  Selisih Nilai: <strong class="${varCls}">${formatRupiah(op.totalVarianceValue)}</strong>
                  ${op.stockUpdated ? ' &bull; Stok Sistem Disinkronkan' : ''}
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-outline btn-view-opname" data-id="${op.id}">Lihat / Cetak</button>
            </div>
          `;
        })
        .join('');
    }

    const mvBody = document.getElementById('stockMovementsBody');
    const recentMoves = (state.movements || []).slice().reverse().slice(0, 30);
    if (!recentMoves.length) {
      mvBody.innerHTML = '<tr><td colspan="6" class="empty-state">Belum ada log pergerakan stok.</td></tr>';
    } else {
      const typeLabel = {
        SALE: '<span class="badge badge-info">Penjualan</span>',
        DAMAGED: '<span class="badge badge-critical">Rusak</span>',
        EXPIRED: '<span class="badge badge-critical">Expired</span>',
        INTERNAL: '<span class="badge badge-neutral">Internal</span>',
        OPNAME: '<span class="badge badge-reorder">Stok Opname</span>',
        PO_CREATE: '<span class="badge badge-neutral">Buat PO</span>',
        PO_RECEIVE: '<span class="badge badge-optimal">Terima PO</span>',
      };
      mvBody.innerHTML = recentMoves
        .map((mv) => {
          const dt = new Date(mv.timestamp);
          const timeStr = isNaN(dt.getTime())
            ? mv.timestamp
            : dt.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
          const deltaStr = mv.delta > 0 ? `+${mv.delta}` : String(mv.delta);
          const cls = mv.delta > 0 ? 'diff-pos' : mv.delta < 0 ? 'diff-neg' : 'muted';
          return `
            <tr>
              <td>${escapeHtml(timeStr)}</td>
              <td>${typeLabel[mv.type] || escapeHtml(mv.type)}</td>
              <td><strong>${escapeHtml(mv.productName)}</strong></td>
              <td class="num"><span class="${cls}">${deltaStr}</span></td>
              <td class="num">${mv.afterStock}</td>
              <td>${escapeHtml(mv.note || '-')}</td>
            </tr>
          `;
        })
        .join('');
    }
  }

  // ==================== SETTINGS ====================
  function renderSettings() {
    const s = state.settings;
    document.getElementById('setStoreName').value = s.storeName || '';
    document.getElementById('setStoreAddress').value = s.storeAddress || '';
    document.getElementById('setDefaultOfficer').value = s.defaultOfficer || '';
    document.getElementById('setTargetCoverDays').value = s.targetCoverDays || 14;
    document.getElementById('setSafetyFactor').value = s.safetyBufferDays ?? 3;
    document.getElementById('setOverstockThreshold').value = s.overstockThresholdPct || 115;
    document.getElementById('setExpiryWarningDays').value = s.expiryWarningDays || 60;
  }

  // ==================== MODALS & ACTIONS ====================
  function openModal(id) {
    document.getElementById(id).hidden = false;
  }

  function closeModal(id) {
    document.getElementById(id).hidden = true;
  }

  function updateModalPlannerPreview() {
    const fakeProd = {
      stock: Number(document.getElementById('prodStock').value) || 0,
      avgDailySales: Number(document.getElementById('prodAvgDailySales').value) || 0,
      leadTimeDays: Number(document.getElementById('prodLeadTime').value) || 0,
      targetCoverDays: document.getElementById('prodTargetDays').value,
      safetyStock: document.getElementById('prodSafetyStock').value,
      costPrice: Number(document.getElementById('prodCostPrice').value) || 0,
      sellPrice: Number(document.getElementById('prodSellPrice').value) || 0,
      expiryDate: document.getElementById('prodExpiry').value,
    };
    const m = Planner.calculateProductMetrics(fakeProd, state.settings, 0);
    document.getElementById('modalPlannerPreview').innerHTML = `
      <strong>Simulasi Planner Otomatis:</strong>
      Safety Stock: <strong>${m.safetyStock}</strong> &bull;
      Titik Pesan Ulang (ROP): <strong>${m.reorderPoint}</strong> &bull;
      Batas Max Stok: <strong>${m.maxStock}</strong> &bull;
      Status Saat Ini: <strong>${m.statusLabel}</strong>
      ${m.recommendedOrderQty > 0 ? ` &bull; Saran Beli: <strong>${m.recommendedOrderQty}</strong>` : ''}
    `;
  }

  function openProductModal(productId = null) {
    const form = document.getElementById('productForm');
    form.reset();
    document.getElementById('prodId').value = '';
    const supSelect = document.getElementById('prodSupplier');
    const saveMoreBtn = document.getElementById('btnSaveAndAddMore');

    if (productId) {
      const p = state.products.find((x) => x.id === productId);
      if (!p) return;
      document.getElementById('productModalTitle').textContent = 'Edit Item / Produk';
      saveMoreBtn.hidden = true;
      document.getElementById('prodId').value = p.id;
      document.getElementById('prodSku').value = p.sku;
      document.getElementById('prodName').value = p.name;
      document.getElementById('prodCategory').value = p.category;
      populateSupplierSelect(supSelect, p.supplier);
      document.getElementById('prodUnit').value = p.unit;
      document.getElementById('prodStock').value = p.stock;
      document.getElementById('prodAvgDailySales').value = p.avgDailySales;
      document.getElementById('prodLeadTime').value = p.leadTimeDays;
      document.getElementById('prodTargetDays').value = p.targetCoverDays || '';
      document.getElementById('prodSafetyStock').value =
        p.safetyStock !== undefined && p.safetyStock !== null ? p.safetyStock : '';
      document.getElementById('prodCostPrice').value = p.costPrice;
      document.getElementById('prodSellPrice').value = p.sellPrice;
      document.getElementById('prodRack').value = p.rack || '';
      document.getElementById('prodExpiry').value = p.expiryDate || '';
      document.getElementById('prodNotes').value = p.notes || '';
    } else {
      document.getElementById('productModalTitle').textContent = 'Tambah Item Baru';
      saveMoreBtn.hidden = false;
      populateSupplierSelect(supSelect);
      const selectedSup = (state.suppliers || []).find((s) => s.name === supSelect.value);
      document.getElementById('prodStock').value = 0;
      document.getElementById('prodAvgDailySales').value = 1;
      document.getElementById('prodLeadTime').value = selectedSup ? selectedSup.leadTimeDays : 2;
      document.getElementById('prodUnit').value = 'Pcs';
      document.getElementById('prodCostPrice').value = 0;
      document.getElementById('prodSellPrice').value = 0;
    }
    updateModalPlannerPreview();
    openModal('productModal');
  }

  function openSupplierModal(supplierId = null, returnTarget = null) {
    quickAddSupplierTarget = returnTarget;
    const form = document.getElementById('supplierForm');
    form.reset();
    document.getElementById('supId').value = '';

    if (supplierId) {
      const s = (state.suppliers || []).find((x) => x.id === supplierId);
      if (!s) return;
      document.getElementById('supplierModalTitle').textContent = 'Edit Supplier';
      document.getElementById('supId').value = s.id;
      document.getElementById('supName').value = s.name;
      document.getElementById('supPhone').value = s.phone || '';
      document.getElementById('supLeadTime').value = Number(s.leadTimeDays) || 0;
      document.getElementById('supAddress').value = s.address || '';
      document.getElementById('supNotes').value = s.notes || '';
    } else {
      document.getElementById('supplierModalTitle').textContent = 'Tambah Supplier Baru';
      document.getElementById('supLeadTime').value = 2;
    }
    openModal('supplierModal');
  }

  function createBulkRowHtml() {
    const masterList = (state.suppliers || []).slice().sort((a, b) => a.name.localeCompare(b.name));
    const supOpts =
      '<option value="Tanpa Supplier">Tanpa Supplier</option>' +
      masterList.map((s) => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('');

    return `
      <tr>
        <td><input type="text" class="bulk-sku" placeholder="MK-001" /></td>
        <td><input type="text" class="bulk-name" placeholder="Nama Item *" /></td>
        <td><input type="text" class="bulk-cat" list="categorySuggestions" value="Makanan Kucing" /></td>
        <td><select class="bulk-sup">${supOpts}</select></td>
        <td><input type="text" class="bulk-unit" list="unitSuggestions" value="Pcs" style="width:72px;" /></td>
        <td class="num"><input type="number" class="bulk-stock" min="0" value="0" style="width:68px;text-align:right;" /></td>
        <td class="num"><input type="number" class="bulk-ads" min="0" step="0.1" value="1" style="width:68px;text-align:right;" /></td>
        <td class="num"><input type="number" class="bulk-cost" min="0" step="100" value="0" style="width:96px;text-align:right;" /></td>
        <td class="num"><input type="number" class="bulk-sell" min="0" step="100" value="0" style="width:96px;text-align:right;" /></td>
        <td><button type="button" class="btn-icon btn-remove-bulk-row" title="Hapus baris">✕</button></td>
      </tr>
    `;
  }

  function openBulkAddItemsModal() {
    const tbody = document.getElementById('bulkAddTableBody');
    tbody.innerHTML = createBulkRowHtml() + createBulkRowHtml() + createBulkRowHtml();
    openModal('bulkAddItemsModal');
  }

  function openQuickSaleModal() {
    const sel = document.getElementById('qsProduct');
    if (!state.products.length) {
      showToast('Tambahkan produk terlebih dahulu.', 'warning');
      return;
    }
    sel.innerHTML = state.products
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        (p) =>
          `<option value="${p.id}">${escapeHtml(p.name)} (Stok: ${p.stock} ${escapeHtml(p.unit)})</option>`
      )
      .join('');
    document.getElementById('qsQty').value = 1;
    document.getElementById('qsNote').value = '';
    openModal('quickSaleModal');
  }

  function logMovement(type, product, delta, note) {
    state.movements.push({
      id: Store.uid('mv'),
      timestamp: new Date().toISOString(),
      type,
      productId: product.id,
      productName: product.name,
      delta,
      afterStock: product.stock,
      note,
    });
    if (state.movements.length > 200) {
      state.movements = state.movements.slice(-200);
    }
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    // Navigation
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.goto));
    });
    document.getElementById('mobileMenuBtn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('open');
    });

    // Modal close buttons
    document.querySelectorAll('.modal-close, [data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close || btn.closest('.modal-backdrop').id));
    });

    // Topbar & Produk/Supplier Buttons
    document.getElementById('btnGlobalAddProduct').addEventListener('click', () => openProductModal());
    document.getElementById('btnAddProductTab').addEventListener('click', () => openProductModal());
    document.getElementById('btnBulkAddProducts').addEventListener('click', openBulkAddItemsModal);
    document.getElementById('btnAddSupplier').addEventListener('click', () => openSupplierModal(null, null));
    document.getElementById('btnQuickAddSupplierFromProd').addEventListener('click', () =>
      openSupplierModal(null, 'productModal')
    );
    document.getElementById('btnQuickSale').addEventListener('click', openQuickSaleModal);

    // Auto-fill lead time when picking a supplier for a new product
    document.getElementById('prodSupplier').addEventListener('change', (e) => {
      if (document.getElementById('prodId').value) return;
      const sup = (state.suppliers || []).find((s) => s.name === e.target.value);
      if (sup) {
        document.getElementById('prodLeadTime').value = Number(sup.leadTimeDays) || 0;
        updateModalPlannerPreview();
      }
    });

    // Product Form Live Preview
    ['prodStock', 'prodAvgDailySales', 'prodLeadTime', 'prodTargetDays', 'prodSafetyStock', 'prodCostPrice', 'prodSellPrice', 'prodExpiry'].forEach(
      (id) => {
        document.getElementById(id).addEventListener('input', updateModalPlannerPreview);
      }
    );

    function saveProductFromForm(keepOpen = false) {
      const form = document.getElementById('productForm');
      if (!form.reportValidity()) return;

      const id = document.getElementById('prodId').value;
      const payload = {
        sku: document.getElementById('prodSku').value.trim(),
        name: document.getElementById('prodName').value.trim(),
        category: document.getElementById('prodCategory').value.trim(),
        supplier: document.getElementById('prodSupplier').value.trim() || 'Tanpa Supplier',
        unit: document.getElementById('prodUnit').value.trim(),
        stock: Math.max(0, Number(document.getElementById('prodStock').value) || 0),
        avgDailySales: Math.max(0, Number(document.getElementById('prodAvgDailySales').value) || 0),
        leadTimeDays: Math.max(0, Number(document.getElementById('prodLeadTime').value) || 0),
        targetCoverDays: document.getElementById('prodTargetDays').value.trim(),
        safetyStock: document.getElementById('prodSafetyStock').value.trim(),
        costPrice: Math.max(0, Number(document.getElementById('prodCostPrice').value) || 0),
        sellPrice: Math.max(0, Number(document.getElementById('prodSellPrice').value) || 0),
        rack: document.getElementById('prodRack').value.trim(),
        expiryDate: document.getElementById('prodExpiry').value,
        notes: document.getElementById('prodNotes').value.trim(),
      };

      if (id) {
        const idx = state.products.findIndex((p) => p.id === id);
        if (idx !== -1) {
          state.products[idx] = Object.assign({}, state.products[idx], payload);
          showToast('Item berhasil diperbarui.');
        }
      } else {
        const newProd = Object.assign({ id: Store.uid('prod') }, payload);
        state.products.push(newProd);
        showToast(`Item "${payload.name}" ditambahkan.`);
      }

      persist();
      renderActiveTab();

      if (keepOpen && !id) {
        const lastSup = payload.supplier;
        const lastCat = payload.category;
        form.reset();
        document.getElementById('prodId').value = '';
        document.getElementById('prodCategory').value = lastCat;
        populateSupplierSelect(document.getElementById('prodSupplier'), lastSup);
        document.getElementById('prodUnit').value = 'Pcs';
        document.getElementById('prodStock').value = 0;
        document.getElementById('prodAvgDailySales').value = 1;
        document.getElementById('prodLeadTime').value = payload.leadTimeDays;
        document.getElementById('prodCostPrice').value = 0;
        document.getElementById('prodSellPrice').value = 0;
        updateModalPlannerPreview();
        document.getElementById('prodSku').focus();
      } else {
        closeModal('productModal');
      }
    }

    // Product Form Submit
    document.getElementById('productForm').addEventListener('submit', (e) => {
      e.preventDefault();
      saveProductFromForm(false);
    });

    document.getElementById('btnSaveAndAddMore').addEventListener('click', () => {
      saveProductFromForm(true);
    });

    // Supplier Form Submit
    document.getElementById('supplierForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('supId').value;
      const name = document.getElementById('supName').value.trim();
      if (!name) return;

      const duplicate = (state.suppliers || []).find(
        (s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase()
      );
      if (duplicate) {
        showToast(`Supplier "${name}" sudah ada dalam daftar.`, 'warning');
        return;
      }

      const payload = {
        name,
        phone: document.getElementById('supPhone').value.trim(),
        leadTimeDays: Math.max(0, Number(document.getElementById('supLeadTime').value) || 0),
        address: document.getElementById('supAddress').value.trim(),
        notes: document.getElementById('supNotes').value.trim(),
      };

      if (id) {
        const idx = (state.suppliers || []).findIndex((s) => s.id === id);
        if (idx !== -1) {
          const oldName = state.suppliers[idx].name;
          state.suppliers[idx] = Object.assign({}, state.suppliers[idx], payload);
          if (oldName !== name) {
            state.products.forEach((p) => {
              if (p.supplier === oldName) p.supplier = name;
            });
          }
          showToast('Data supplier diperbarui.');
        }
      } else {
        state.suppliers = state.suppliers || [];
        state.suppliers.push(Object.assign({ id: Store.uid('sup') }, payload));
        showToast(`Supplier "${name}" ditambahkan.`);
      }

      persist();
      closeModal('supplierModal');

      if (quickAddSupplierTarget === 'productModal') {
        populateSupplierSelect(document.getElementById('prodSupplier'), name);
        if (!document.getElementById('prodId').value) {
          document.getElementById('prodLeadTime').value = payload.leadTimeDays;
          updateModalPlannerPreview();
        }
      }
      quickAddSupplierTarget = null;
      renderActiveTab();
    });

    // Bulk Add Items Modal Actions
    document.getElementById('btnAddBulkRow').addEventListener('click', () => {
      document.getElementById('bulkAddTableBody').insertAdjacentHTML('beforeend', createBulkRowHtml());
    });

    document.getElementById('bulkAddTableBody').addEventListener('click', (e) => {
      const rem = e.target.closest('.btn-remove-bulk-row');
      if (rem) {
        const rows = document.querySelectorAll('#bulkAddTableBody tr');
        if (rows.length > 1) {
          rem.closest('tr').remove();
        } else {
          showToast('Minimal harus ada 1 baris.', 'warning');
        }
      }
    });

    document.getElementById('btnSaveBulkItems').addEventListener('click', () => {
      const rows = [...document.querySelectorAll('#bulkAddTableBody tr')];
      let added = 0;
      rows.forEach((tr, idx) => {
        const name = tr.querySelector('.bulk-name').value.trim();
        if (!name) return;
        let sku = tr.querySelector('.bulk-sku').value.trim();
        if (!sku) {
          sku = `SKU-${String(state.products.length + added + 1).padStart(3, '0')}`;
        }
        const supName = tr.querySelector('.bulk-sup').value || 'Tanpa Supplier';
        const supObj = (state.suppliers || []).find((s) => s.name === supName);
        state.products.push({
          id: Store.uid('prod'),
          sku,
          name,
          category: tr.querySelector('.bulk-cat').value.trim() || 'Umum',
          supplier: supName,
          unit: tr.querySelector('.bulk-unit').value.trim() || 'Pcs',
          stock: Math.max(0, Number(tr.querySelector('.bulk-stock').value) || 0),
          avgDailySales: Math.max(0, Number(tr.querySelector('.bulk-ads').value) || 0),
          leadTimeDays: supObj ? Number(supObj.leadTimeDays) || 2 : 2,
          safetyStock: '',
          targetCoverDays: '',
          costPrice: Math.max(0, Number(tr.querySelector('.bulk-cost').value) || 0),
          sellPrice: Math.max(0, Number(tr.querySelector('.bulk-sell').value) || 0),
          rack: '',
          expiryDate: '',
          notes: '',
        });
        added += 1;
      });

      if (added === 0) {
        showToast('Isi minimal 1 Nama Item untuk disimpan.', 'warning');
        return;
      }

      persist();
      closeModal('bulkAddItemsModal');
      showToast(`${added} item baru berhasil ditambahkan ke daftar.`);
      renderActiveTab();
    });

    // Quick Sale Form Submit
    document.getElementById('quickSaleForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const pid = document.getElementById('qsProduct').value;
      const qty = Math.max(1, Number(document.getElementById('qsQty').value) || 1);
      const type = document.getElementById('qsType').value;
      const note = document.getElementById('qsNote').value.trim();

      const prod = state.products.find((p) => p.id === pid);
      if (!prod) return;
      if (qty > prod.stock) {
        showToast(`Stok tidak cukup! Stok ${prod.name} saat ini ${prod.stock}.`, 'error');
        return;
      }

      prod.stock -= qty;
      logMovement(type, prod, -qty, note || 'Pencatatan barang keluar');
      persist();
      closeModal('quickSaleModal');
      showToast(`Berhasil mencatat ${qty} ${prod.unit} ${prod.name} keluar.`);
      renderActiveTab();
    });

    // Products Table Actions & Bulk Select/Delete
    document.getElementById('productsTableBody').addEventListener('click', (e) => {
      const editBtn = e.target.closest('.btn-edit-product');
      const delBtn = e.target.closest('.btn-delete-product');
      if (editBtn) {
        openProductModal(editBtn.dataset.id);
      } else if (delBtn) {
        const p = state.products.find((x) => x.id === delBtn.dataset.id);
        if (!p) return;
        if (confirm(`Hapus item "${p.name}" dari daftar?`)) {
          deleteProductsByIds([p.id]);
        }
      }
    });

    document.getElementById('productsTableBody').addEventListener('change', (e) => {
      const cb = e.target.closest('.prod-row-check');
      if (!cb) return;
      if (cb.checked) selectedProductIds.add(cb.dataset.id);
      else selectedProductIds.delete(cb.dataset.id);
      const visibleIds = [...document.querySelectorAll('#productsTableBody .prod-row-check')].map(
        (el) => el.dataset.id
      );
      updateProductBulkUi(visibleIds);
    });

    document.getElementById('productsCheckAll').addEventListener('change', (e) => {
      const checked = e.target.checked;
      const visibleIds = [...document.querySelectorAll('#productsTableBody .prod-row-check')].map(
        (el) => el.dataset.id
      );
      visibleIds.forEach((id) => {
        if (checked) selectedProductIds.add(id);
        else selectedProductIds.delete(id);
      });
      renderProducts(getEnrichedProducts());
    });

    document.getElementById('btnBulkDeleteProducts').addEventListener('click', () => {
      const ids = [...selectedProductIds];
      if (!ids.length) return;
      if (confirm(`Hapus ${ids.length} item terpilih dari daftar produk?`)) {
        deleteProductsByIds(ids);
      }
    });

    // Suppliers Table Actions & Bulk Select/Delete
    document.getElementById('supplierSearch').addEventListener('input', () => {
      renderSuppliers(getEnrichedProducts());
    });

    document.getElementById('suppliersTableBody').addEventListener('click', (e) => {
      const editBtn = e.target.closest('.btn-edit-supplier');
      const delBtn = e.target.closest('.btn-delete-supplier');
      if (editBtn) {
        openSupplierModal(editBtn.dataset.id, null);
      } else if (delBtn) {
        deleteSuppliersByIds([delBtn.dataset.id]);
      }
    });

    document.getElementById('suppliersTableBody').addEventListener('change', (e) => {
      const cb = e.target.closest('.sup-row-check');
      if (!cb) return;
      if (cb.checked) selectedSupplierIds.add(cb.dataset.id);
      else selectedSupplierIds.delete(cb.dataset.id);
      const visibleIds = [...document.querySelectorAll('#suppliersTableBody .sup-row-check')].map(
        (el) => el.dataset.id
      );
      updateSupplierBulkUi(visibleIds);
    });

    document.getElementById('suppliersCheckAll').addEventListener('change', (e) => {
      const checked = e.target.checked;
      const visibleIds = [...document.querySelectorAll('#suppliersTableBody .sup-row-check')].map(
        (el) => el.dataset.id
      );
      visibleIds.forEach((id) => {
        if (checked) selectedSupplierIds.add(id);
        else selectedSupplierIds.delete(id);
      });
      renderSuppliers(getEnrichedProducts());
    });

    document.getElementById('btnBulkDeleteSuppliers').addEventListener('click', () => {
      const ids = [...selectedSupplierIds];
      if (ids.length) deleteSuppliersByIds(ids);
    });

    ['productSearch', 'productCategoryFilter', 'productSort'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => renderProducts(getEnrichedProducts()));
    });

    document.getElementById('btnExportProductsCsv').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      const headers = [
        'SKU', 'Nama Produk', 'Kategori', 'Supplier', 'Satuan', 'Stok Sistem',
        'Jual/Hari', 'Lead Time (Hr)', 'Safety Stock', 'ROP', 'Max Stok',
        'Status', 'Harga Beli', 'Harga Jual', 'Expired', 'Rak',
      ];
      const rows = enriched.map((p) => [
        p.sku, p.name, p.category, p.supplier, p.unit, p.stock,
        p.avgDailySales, p.leadTimeDays, p.metrics.safetyStock, p.metrics.reorderPoint, p.metrics.maxStock,
        p.metrics.statusLabel, p.costPrice, p.sellPrice, p.expiryDate || '', p.rack || '',
      ]);
      Export.exportCsv(`master-produk-${Store.todayIso()}.csv`, headers, rows);
      showToast('Master produk diekspor ke CSV.');
    });

    // ==================== OPNAME EVENTS ====================
    ['opnameDate', 'opnameOfficer', 'opnameNote'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        state.opnameDraft.date = document.getElementById('opnameDate').value;
        state.opnameDraft.officer = document.getElementById('opnameOfficer').value;
        state.opnameDraft.note = document.getElementById('opnameNote').value;
        persist();
      });
    });

    ['opnameSearch', 'opnameCategoryFilter', 'opnameStatusFilter'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => renderOpname(getEnrichedProducts()));
    });

    const opnameTbody = document.getElementById('opnameTableBody');
    opnameTbody.addEventListener('input', (e) => {
      const qtyInput = e.target.closest('.opname-qty-input');
      const reasonInput = e.target.closest('.opname-reason-input');
      if (qtyInput) {
        const pid = qtyInput.dataset.id;
        state.opnameDraft.items[pid] = state.opnameDraft.items[pid] || {};
        state.opnameDraft.items[pid].physicalQty =
          qtyInput.value === '' ? '' : Math.max(0, Math.floor(Number(qtyInput.value) || 0));
        persist();
        // Update row metrics without losing focus
        updateSingleOpnameRow(pid);
      } else if (reasonInput) {
        const pid = reasonInput.dataset.id;
        state.opnameDraft.items[pid] = state.opnameDraft.items[pid] || {};
        state.opnameDraft.items[pid].reason = reasonInput.value;
        persist();
      }
    });

    opnameTbody.addEventListener('click', (e) => {
      const inc = e.target.closest('.opname-inc');
      const dec = e.target.closest('.opname-dec');
      if (!inc && !dec) return;
      const pid = (inc || dec).dataset.id;
      const prod = state.products.find((p) => p.id === pid);
      if (!prod) return;
      const entry = (state.opnameDraft.items[pid] = state.opnameDraft.items[pid] || {});
      const current =
        entry.physicalQty === undefined || entry.physicalQty === ''
          ? prod.stock
          : Number(entry.physicalQty) || 0;
      entry.physicalQty = inc ? current + 1 : Math.max(0, current - 1);
      persist();
      renderOpname(getEnrichedProducts());
    });

    document.getElementById('btnOpnameFillAllMatch').addEventListener('click', () => {
      state.products.forEach((p) => {
        const entry = state.opnameDraft.items[p.id];
        if (!entry || entry.physicalQty === '' || entry.physicalQty === undefined || entry.physicalQty === null) {
          state.opnameDraft.items[p.id] = Object.assign({}, entry, { physicalQty: p.stock });
        }
      });
      persist();
      renderActiveTab();
      showToast('Semua item yang masih kosong diisi sesuai stok sistem.');
    });

    document.getElementById('btnOpnameResetDraft').addEventListener('click', () => {
      if (confirm('Kosongkan semua angka stok fisik pada sesi opname ini?')) {
        state.opnameDraft.items = {};
        persist();
        renderActiveTab();
        showToast('Draft opname direset.');
      }
    });

    document.getElementById('btnPrintOpname').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      const rows = computeOpnameRows(enriched);
      const summary = computeOpnameSummary(rows);
      Export.printOpnameReport({
        settings: state.settings,
        date: state.opnameDraft.date || Store.todayIso(),
        officer: state.opnameDraft.officer,
        note: state.opnameDraft.note,
        rows,
        summary,
      });
    });

    document.getElementById('btnExportOpnameCsv').addEventListener('click', () => {
      const rows = computeOpnameRows(getEnrichedProducts());
      const headers = [
        'SKU', 'Nama Produk', 'Kategori', 'Rak', 'Satuan',
        'Stok Sistem', 'Stok Fisik', 'Selisih Qty', 'Harga Modal', 'Selisih Nilai (Rp)', 'Alasan',
      ];
      const csvRows = rows.map((r) => [
        r.sku, r.name, r.category, r.rack || '', r.unit,
        r.systemQty, r.physicalQty ?? '', r.status === 'UNCOUNTED' ? '' : r.diffQty,
        r.costPrice, r.status === 'UNCOUNTED' ? '' : r.diffValue, r.reason,
      ]);
      Export.exportCsv(`laporan-stok-opname-${state.opnameDraft.date || Store.todayIso()}.csv`, headers, csvRows);
      showToast('Laporan stok opname diekspor ke CSV.');
    });

    document.getElementById('btnFinalizeOpname').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      const rows = computeOpnameRows(enriched);
      const summary = computeOpnameSummary(rows);

      if (summary.counted === 0) {
        showToast('Belum ada satupun produk yang dihitung fisiknya!', 'warning');
        return;
      }

      if (
        summary.uncounted > 0 &&
        !confirm(`Masih ada ${summary.uncounted} produk yang belum dihitung. Tetap finalisasi laporan?`)
      ) {
        return;
      }

      const syncStock = confirm(
        `Simpan laporan opname (${summary.diffCount} item selisih, selisih nilai ${formatRupiah(summary.totalVarianceValue)}).\n\nKlik OK untuk sekaligus memperbarui Stok Sistem sesuai hasil Stok Fisik.\nKlik Cancel jika ingin simpan laporan saja tanpa ubah stok sistem.`
      );

      const countedRows = rows.filter((r) => r.status !== 'UNCOUNTED');
      if (syncStock) {
        countedRows.forEach((r) => {
          const prod = state.products.find((p) => p.id === r.productId);
          if (prod && prod.stock !== r.physicalQty) {
            const delta = r.physicalQty - prod.stock;
            prod.stock = r.physicalQty;
            logMovement('OPNAME', prod, delta, r.reason || `Penyesuaian Opname ${state.opnameDraft.date}`);
          }
        });
      }

      const report = {
        id: Store.uid('op'),
        date: state.opnameDraft.date || Store.todayIso(),
        officer: state.opnameDraft.officer || state.settings.defaultOfficer,
        note: state.opnameDraft.note || 'Stok Opname',
        totalSkus: summary.totalSkus,
        counted: summary.counted,
        matchedCount: summary.matchedCount,
        diffCount: summary.diffCount,
        totalVarianceQty: summary.totalVarianceQty,
        totalVarianceValue: summary.totalVarianceValue,
        totalSystemValue: summary.totalSystemValue,
        totalPhysicalValue: summary.totalPhysicalValue,
        stockUpdated: syncStock,
        items: countedRows,
      };

      state.opnameHistory.push(report);
      state.opnameDraft.items = {};
      persist();
      showToast('Laporan stok opname berhasil difinalisasi & disimpan!');
      renderActiveTab();
    });

    // ==================== PLANNER EVENTS ====================
    ['plannerSearch', 'plannerStatusFilter', 'plannerSupplierFilter'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => renderPlanner(getEnrichedProducts()));
    });

    document.getElementById('plannerTableBody').addEventListener('change', (e) => {
      const check = e.target.closest('.planner-row-check');
      const qtyInput = e.target.closest('.qty-plan-input');
      if (check) {
        const pid = check.dataset.id;
        plannerSelection[pid] = plannerSelection[pid] || { selected: false, orderQty: 1 };
        plannerSelection[pid].selected = check.checked;
        if (check.checked && (!plannerSelection[pid].orderQty || plannerSelection[pid].orderQty <= 0)) {
          const prod = getEnrichedProducts().find((x) => x.id === pid);
          plannerSelection[pid].orderQty = prod?.metrics.recommendedOrderQty || 1;
        }
        renderPlanner(getEnrichedProducts());
      } else if (qtyInput) {
        const pid = qtyInput.dataset.id;
        const val = Math.max(0, Math.floor(Number(qtyInput.value) || 0));
        plannerSelection[pid] = plannerSelection[pid] || { selected: false, orderQty: val };
        plannerSelection[pid].orderQty = val;
        if (val > 0) plannerSelection[pid].selected = true;
        renderPlanner(getEnrichedProducts());
      }
    });

    document.getElementById('plannerCheckAll').addEventListener('change', (e) => {
      const checked = e.target.checked;
      document.querySelectorAll('#plannerTableBody .planner-row-check').forEach((cb) => {
        const pid = cb.dataset.id;
        plannerSelection[pid] = plannerSelection[pid] || { selected: false, orderQty: 1 };
        plannerSelection[pid].selected = checked;
      });
      renderPlanner(getEnrichedProducts());
    });

    document.getElementById('btnAutoSelectRestock').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      enriched.forEach((p) => {
        const need = p.metrics.status === 'CRITICAL' || p.metrics.status === 'REORDER';
        plannerSelection[p.id] = {
          selected: need,
          orderQty: need ? p.metrics.recommendedOrderQty : 0,
        };
      });
      renderPlanner(enriched);
      showToast('Produk Kritis & Perlu Restok dipilih otomatis sesuai batas Max Stok.');
    });

    document.getElementById('btnClearSelection').addEventListener('click', () => {
      Object.keys(plannerSelection).forEach((id) => {
        plannerSelection[id].selected = false;
      });
      renderPlanner(getEnrichedProducts());
    });

    document.getElementById('btnPrintRestock').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      const items = enriched
        .filter((p) => plannerSelection[p.id]?.selected && plannerSelection[p.id]?.orderQty > 0)
        .map((p) => Object.assign({}, p, { orderQty: plannerSelection[p.id].orderQty }));
      if (!items.length) {
        showToast('Pilih minimal 1 produk untuk dicetak.', 'warning');
        return;
      }
      const totalBudget = items.reduce((sum, it) => sum + it.orderQty * it.costPrice, 0);
      Export.printRestockPlan({ settings: state.settings, items, totalBudget });
    });

    document.getElementById('btnExportRestockCsv').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      const items = enriched
        .filter((p) => plannerSelection[p.id]?.selected && plannerSelection[p.id]?.orderQty > 0)
        .map((p) => Object.assign({}, p, { orderQty: plannerSelection[p.id].orderQty }));
      if (!items.length) {
        showToast('Pilih minimal 1 produk untuk diekspor.', 'warning');
        return;
      }
      const headers = ['Supplier', 'SKU', 'Nama Produk', 'Stok Kini', 'ROP', 'Max Stok', 'Qty Belanja', 'Satuan', 'Harga Beli', 'Subtotal'];
      const rows = items.map((it) => [
        it.supplier, it.sku, it.name, it.stock, it.metrics.reorderPoint, it.metrics.maxStock,
        it.orderQty, it.unit, it.costPrice, it.orderQty * it.costPrice,
      ]);
      Export.exportCsv(`rencana-belanja-restok-${Store.todayIso()}.csv`, headers, rows);
      showToast('Rencana belanja restok diekspor ke CSV.');
    });

    // Supplier card actions (WhatsApp & Create PO)
    document.getElementById('supplierOrderGroups').addEventListener('click', (e) => {
      const waBtn = e.target.closest('.btn-wa-supplier');
      const poBtn = e.target.closest('.btn-create-po');
      if (!waBtn && !poBtn) return;

      const supplierName = (waBtn || poBtn).dataset.supplier;
      const enriched = getEnrichedProducts();
      const items = enriched
        .filter(
          (p) =>
            (p.supplier || 'Supplier Umum') === supplierName &&
            plannerSelection[p.id]?.selected &&
            plannerSelection[p.id]?.orderQty > 0
        )
        .map((p) => Object.assign({}, p, { orderQty: plannerSelection[p.id].orderQty }));

      if (!items.length) return;

      if (waBtn) {
        document.getElementById('waOrderTitle').textContent = `Format Pesanan — ${supplierName}`;
        document.getElementById('waOrderText').value = Planner.buildWhatsappOrderText(
          supplierName,
          items,
          state.settings
        );
        openModal('waOrderModal');
      } else if (poBtn) {
        const totalCost = items.reduce((s, it) => s + it.orderQty * it.costPrice, 0);
        const poNum = `PO-${Store.todayIso().replace(/-/g, '')}-${String(state.purchaseOrders.length + 1).padStart(2, '0')}`;
        const newPo = {
          id: Store.uid('po'),
          poNumber: poNum,
          createdAt: Store.todayIso(),
          supplier: supplierName,
          status: 'PENDING',
          totalCost,
          items: items.map((it) => ({
            productId: it.id,
            sku: it.sku,
            name: it.name,
            unit: it.unit,
            qty: it.orderQty,
            costPrice: it.costPrice,
          })),
        };
        state.purchaseOrders.push(newPo);
        items.forEach((it) => {
          logMovement('PO_CREATE', it, 0, `Dibuat ${poNum} (${it.orderQty} ${it.unit}) ke ${supplierName}`);
          plannerSelection[it.id].selected = false;
        });
        persist();
        showToast(`${poNum} untuk ${supplierName} disimpan sebagai PO Dalam Pengiriman.`);
        renderActiveTab();
      }
    });

    document.getElementById('btnCopyWaText').addEventListener('click', () => {
      const txt = document.getElementById('waOrderText').value;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(txt).then(() => showToast('Teks pesanan disalin!'));
      } else {
        document.getElementById('waOrderText').select();
        document.execCommand('copy');
        showToast('Teks pesanan disalin!');
      }
    });

    // ==================== HISTORY & PO EVENTS ====================
    document.getElementById('poListContainer').addEventListener('click', (e) => {
      const recBtn = e.target.closest('.btn-receive-po');
      const cancelBtn = e.target.closest('.btn-cancel-po');
      if (recBtn) {
        const po = state.purchaseOrders.find((x) => x.id === recBtn.dataset.id);
        if (!po || po.status !== 'PENDING') return;
        if (!confirm(`Konfirmasi barang dari ${po.poNumber} (${po.supplier}) sudah tiba dan tambahkan ke stok sistem?`)) {
          return;
        }
        po.status = 'RECEIVED';
        po.receivedAt = Store.todayIso();
        po.items.forEach((it) => {
          const prod = state.products.find((p) => p.id === it.productId);
          if (prod) {
            prod.stock += Number(it.qty) || 0;
            logMovement('PO_RECEIVE', prod, Number(it.qty) || 0, `Penerimaan ${po.poNumber}`);
          }
        });
        persist();
        showToast(`Stok dari ${po.poNumber} berhasil ditambahkan!`);
        renderActiveTab();
      } else if (cancelBtn) {
        const po = state.purchaseOrders.find((x) => x.id === cancelBtn.dataset.id);
        if (!po) return;
        if (confirm(`Batalkan & hapus ${po.poNumber}?`)) {
          state.purchaseOrders = state.purchaseOrders.filter((x) => x.id !== po.id);
          persist();
          showToast(`${po.poNumber} dibatalkan.`);
          renderActiveTab();
        }
      }
    });

    document.getElementById('opnameHistoryContainer').addEventListener('click', (e) => {
      const viewBtn = e.target.closest('.btn-view-opname');
      if (!viewBtn) return;
      const op = state.opnameHistory.find((x) => x.id === viewBtn.dataset.id);
      if (!op) return;
      currentViewedOpnameId = op.id;
      document.getElementById('opnameDetailTitle').textContent = `Laporan Stok Opname — ${op.date}`;

      const rowsHtml = (op.items || [])
        .map(
          (r) => `
        <tr>
          <td><strong>${escapeHtml(r.sku)}</strong> - ${escapeHtml(r.name)}</td>
          <td class="num">${r.systemQty} ${escapeHtml(r.unit)}</td>
          <td class="num">${r.physicalQty} ${escapeHtml(r.unit)}</td>
          <td class="num">${r.diffQty > 0 ? '+' + r.diffQty : r.diffQty}</td>
          <td class="num">${formatRupiah(r.diffValue)}</td>
          <td>${escapeHtml(r.reason || '-')}</td>
        </tr>`
        )
        .join('');

      document.getElementById('opnameDetailBody').innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:1.25rem;margin-bottom:1rem;">
          <div><span class="muted">Petugas:</span> <strong>${escapeHtml(op.officer || '-')}</strong></div>
          <div><span class="muted">Catatan:</span> <strong>${escapeHtml(op.note || '-')}</strong></div>
          <div><span class="muted">Selisih Nilai:</span> <strong>${formatRupiah(op.totalVarianceValue)}</strong></div>
        </div>
        <div class="table-responsive">
          <table class="data-table compact">
            <thead>
              <tr>
                <th>Produk</th>
                <th class="num">Sistem</th>
                <th class="num">Fisik</th>
                <th class="num">Selisih</th>
                <th class="num">Selisih Nilai</th>
                <th>Alasan</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `;
      openModal('opnameDetailModal');
    });

    document.getElementById('btnPrintSavedOpname').addEventListener('click', () => {
      const op = state.opnameHistory.find((x) => x.id === currentViewedOpnameId);
      if (!op) return;
      Export.printOpnameReport({
        settings: state.settings,
        date: op.date,
        officer: op.officer,
        note: op.note,
        rows: op.items || [],
        summary: {
          totalSkus: op.totalSkus,
          matchedCount: op.matchedCount,
          diffCount: op.diffCount,
          totalSystemValue: op.totalSystemValue,
          totalPhysicalValue: op.totalPhysicalValue,
          totalVarianceValue: op.totalVarianceValue,
        },
      });
    });

    // ==================== SETTINGS EVENTS ====================
    document.getElementById('settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.settings = {
        storeName: document.getElementById('setStoreName').value.trim() || 'Toko / Petshop',
        storeAddress: document.getElementById('setStoreAddress').value.trim(),
        defaultOfficer: document.getElementById('setDefaultOfficer').value.trim(),
        targetCoverDays: Math.max(3, Number(document.getElementById('setTargetCoverDays').value) || 14),
        safetyBufferDays: Math.max(0, Number(document.getElementById('setSafetyFactor').value) || 0),
        overstockThresholdPct: Math.max(100, Number(document.getElementById('setOverstockThreshold').value) || 115),
        expiryWarningDays: Math.max(7, Number(document.getElementById('setExpiryWarningDays').value) || 60),
      };
      persist();
      renderActiveTab();
      showToast('Pengaturan toko berhasil disimpan.');
    });

    document.getElementById('btnBackupJson').addEventListener('click', () => {
      Export.exportJson(`backup-petstock-${Store.todayIso()}.json`, state);
      showToast('File backup JSON diunduh.');
    });

    document.getElementById('inputRestoreJson').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!Array.isArray(parsed.products)) {
            throw new Error('Format JSON tidak valid.');
          }
          state = Object.assign(Store.createInitialState(), parsed);
          persist();
          plannerInitialized = false;
          renderActiveTab();
          showToast('Data berhasil dipulihkan dari backup!');
        } catch (err) {
          showToast('Gagal membaca file backup: ' + err.message, 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('btnResetDemoData').addEventListener('click', () => {
      if (confirm('Muat ulang data contoh petshop? Data yang ada sekarang akan diganti.')) {
        state = Store.createInitialState();
        persist();
        plannerInitialized = false;
        renderActiveTab();
        showToast('Data contoh petshop berhasil dimuat.');
      }
    });

    document.getElementById('btnClearAllData').addEventListener('click', () => {
      if (confirm('PERINGATAN: Semua item, supplier, riwayat opname, dan PO akan dihapus permanen. Lanjutkan?')) {
        state = {
          settings: state.settings,
          suppliers: [],
          products: [],
          opnameDraft: {
            date: Store.todayIso(),
            officer: state.settings.defaultOfficer || '',
            note: '',
            items: {},
          },
          opnameHistory: [],
          purchaseOrders: [],
          movements: [],
        };
        selectedProductIds.clear();
        selectedSupplierIds.clear();
        persist();
        plannerInitialized = false;
        renderActiveTab();
        showToast('Semua data item, supplier & riwayat dikosongkan.');
      }
    });
  }

  function updateSingleOpnameRow(productId) {
    const enriched = getEnrichedProducts();
    renderGlobalBadges(enriched);
    const allRows = computeOpnameRows(enriched);
    const summary = computeOpnameSummary(allRows);

    const varClass =
      summary.totalVarianceValue < 0 ? 'diff-neg' : summary.totalVarianceValue > 0 ? 'diff-pos' : 'diff-zero';

    document.getElementById('opnameSummaryBar').innerHTML = `
      <div class="opname-stat">
        <span>Progres Hitung</span>
        <strong>${summary.counted} / ${summary.totalSkus} SKU</strong>
      </div>
      <div class="opname-stat">
        <span>Cocok / Ada Selisih</span>
        <strong>${summary.matchedCount} Cocok &bull; <span class="diff-neg">${summary.diffCount} Selisih</span></strong>
      </div>
      <div class="opname-stat">
        <span>Nilai Stok Sistem</span>
        <strong>${formatRupiah(summary.totalSystemValue)}</strong>
      </div>
      <div class="opname-stat">
        <span>Selisih Nilai Opname</span>
        <strong class="${varClass}">${formatRupiah(summary.totalVarianceValue)}</strong>
      </div>
    `;

    const r = allRows.find((x) => x.productId === productId);
    const tr = document.querySelector(`tr[data-opname-id="${productId}"]`);
    if (!r || !tr) return;

    const diffCls = r.diffQty < 0 ? 'diff-neg' : r.diffQty > 0 ? 'diff-pos' : 'diff-zero';
    const diffStr =
      r.status === 'UNCOUNTED' ? '-' : r.diffQty > 0 ? `+${r.diffQty}` : String(r.diffQty);
    const valStr = r.status === 'UNCOUNTED' ? '-' : formatRupiah(r.diffValue);

    let badge = '<span class="badge badge-neutral">Belum Dihitung</span>';
    if (r.status === 'MATCH') badge = '<span class="badge badge-optimal">✓ Cocok</span>';
    else if (r.status === 'DIFF') {
      badge =
        r.diffQty < 0
          ? '<span class="badge badge-critical">Selisih Kurang</span>'
          : '<span class="badge badge-info">Selisih Lebih</span>';
    }

    const cells = tr.querySelectorAll('td');
    cells[4].innerHTML = `<span class="${r.status === 'UNCOUNTED' ? 'muted' : diffCls}">${diffStr}</span>`;
    cells[5].innerHTML = `<span class="${r.status === 'UNCOUNTED' ? 'muted' : diffCls}">${valStr}</span>`;
    cells[7].innerHTML = badge;
  }

  // Init
  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    renderActiveTab();
  });
})(window);
