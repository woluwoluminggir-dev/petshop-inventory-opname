(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});
  const { Planner, Pricing, Store, Charts, Export, AI } = PetStock;
  const { escapeHtml } = Charts;
  const { formatRupiah, formatRupiahInput, formatLiveRupiahTyping, parseRupiah, parseQtyTiers, formatNumber } = Planner;

  let state = Store.loadState();
  let activeTab = 'pos';
  let plannerSelection = {};
  let plannerInitialized = false;
  let plannerRecommendationsOpen = false;
  let plannerPopupOpen = false;
  let plannerPopupStatusFilter = 'ALL';
  let plannerPopupSupplierFilter = 'ALL';
  let plannerPopupActiveIndex = 0;
  let plannerPopupItems = [];
  let plannerManualSelectedProductId = '';
  let plannerManualUnitTouched = false;
  let currentViewedOpnameId = null;
  let activeProductId = null;
  let selectedProductIds = new Set();
  let selectedSupplierIds = new Set();
  let quickAddSupplierTarget = null;
  let unitModalContext = null;

  // POS State
  let posCategoryChip = 'ALL';
  let posCart = []; // [{ cartLineId, productId, unitName, qty, manualUnitPrice?, manualDiscount? }]
  let posCustomerId = state.customers?.[0]?.id || 'cust_umum';
  let lastAiChatItems = [];
  let lastAiPricelistResult = null;
  let lastUpdatedCartLineId = null;
  let activePosCartLineId = null;
  let posCartHighlightTimer = null;
  let posOrderDiscount = 0;
  let posTaxFee = 0;
  let posTxNote = '';
  let posPickerBrand = 'ALL';
  let posPickerInStockOnly = false;
  let posPickerFilteredIds = [];
  let posPickerSelectedIdx = 0;
  let posSearchDebounceTimer = null;
  let selectedPosHistoryTxId = null;
  let posTxEditDraft = null;
  let expandedPoIds = new Set();
  let shiftOpenResumeCheckout = false;
  let shiftHistoryFilter = 'ALL';
  let activeReviewShiftId = null;
  let financePeriodMode = 'MONTH';
  let financeDateFrom = '';
  let financeDateTo = '';
  let financeCategoryFilter = 'ALL';
  let receivablesStatusFilter = 'ALL';
  let activeHistoryCustomerId = null;
  let cashierSubView = 'master';
  let employeeSubView = 'roster';
  let isKaryawanNavExpanded = false;
  let isStokNavExpanded = false;
  let isOrderNavExpanded = false;
  let opnameScopeIds = null; // Set productId saat mode Pre-PO Opname aktif
  let lowStockSelectedIds = new Set();
  let poReceiveCheckMode = false;
  let poCreateUnverifiedIds = [];
  let employeeRosterMode = 'monthly';
  let employeeAnchorDate = Store.todayIso();
  let selectedRosterCell = null;
  let activeClosingShiftId = null;
  let pendingSupervisorAuth = null;
  let loginRoleFilter = 'ALL';

  // Sidebar Root State (Single Source of Truth pada #appShell)
  const SIDEBAR_STORAGE_KEY = 'wolu_pos_sidebar_collapsed_v1';
  let isSidebarCollapsed = readSidebarCollapsedPref();
  let isMobileSidebarOpen = false;
  let sidebarBindingsCleanup = null;

  function readSidebarCollapsedPref() {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch (err) {
      return false;
    }
  }

  function writeSidebarCollapsedPref(collapsed) {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? 'true' : 'false');
    } catch (err) {
      // Abaikan jika penyimpanan lokal dibatasi lingkungan
    }
  }

  function isNarrowViewport() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(max-width: 820px)').matches;
    }
    return typeof window !== 'undefined' && Number(window.innerWidth) > 0 && Number(window.innerWidth) <= 820;
  }

  function applySidebarState() {
    const appShell = document.getElementById('appShell');
    const sidebar = document.getElementById('sidebar');
    const toggleBtn = document.getElementById('mobileMenuBtn');
    const backdrop = document.getElementById('sidebarBackdrop');
    if (!appShell || !sidebar) return;

    const narrow = isNarrowViewport();
    const collapsedDesktop = !narrow && isSidebarCollapsed;
    const openMobile = narrow && isMobileSidebarOpen;
    const isVisible = narrow ? openMobile : !collapsedDesktop;

    appShell.classList.toggle('sidebar-collapsed', collapsedDesktop);
    appShell.classList.toggle('sidebar-mobile-open', openMobile);
    sidebar.classList.toggle('open', openMobile);
    sidebar.setAttribute('aria-hidden', isVisible ? 'false' : 'true');

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', isVisible ? 'true' : 'false');
      toggleBtn.setAttribute('aria-label', isVisible ? 'Sembunyikan Sidebar Menu' : 'Tampilkan Sidebar Menu');
      toggleBtn.classList.toggle('is-active', !isVisible);
    }
    if (backdrop) {
      backdrop.hidden = !openMobile;
      backdrop.setAttribute('aria-hidden', openMobile ? 'false' : 'true');
    }
  }

  function toggleSidebar() {
    if (isNarrowViewport()) {
      isMobileSidebarOpen = !isMobileSidebarOpen;
    } else {
      isSidebarCollapsed = !isSidebarCollapsed;
      writeSidebarCollapsedPref(isSidebarCollapsed);
    }
    applySidebarState();
  }

  function getNativeFullscreenElement() {
    if (typeof document === 'undefined') return null;
    return (
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement ||
      null
    );
  }

  let isFallbackFullscreen = false;

  function isAppFullscreenActive() {
    return Boolean(getNativeFullscreenElement()) || isFallbackFullscreen;
  }

  function syncFullscreenUi() {
    const nativeActive = Boolean(getNativeFullscreenElement());
    if (nativeActive && isFallbackFullscreen) {
      isFallbackFullscreen = false;
    }
    const active = nativeActive || isFallbackFullscreen;
    if (typeof document !== 'undefined') {
      if (document.documentElement && document.documentElement.classList) {
        document.documentElement.classList.toggle('is-app-fullscreen', active);
      }
      if (document.body && document.body.classList) {
        document.body.classList.toggle('is-app-fullscreen', active);
        document.body.classList.toggle('is-fullscreen-fallback', !nativeActive && isFallbackFullscreen);
      }
    }
    const btn = document.getElementById('btnPosFullscreen');
    if (btn) {
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-fullscreen-active', active);
      const fsTitle = active ? 'Exit Full Screen' : 'Full Screen';
      btn.setAttribute('title', fsTitle);
      btn.setAttribute('aria-label', fsTitle);
      const enterSvg = btn.querySelector ? btn.querySelector('.fs-svg-enter') : null;
      const exitSvg = btn.querySelector ? btn.querySelector('.fs-svg-exit') : null;
      const iconEl = btn.querySelector ? btn.querySelector('.fs-icon') : null;
      if (enterSvg && exitSvg) {
        enterSvg.hidden = active;
        exitSvg.hidden = !active;
      } else if (iconEl) {
        iconEl.textContent = '';
        iconEl.innerHTML = uiIconHtml(active ? 'minimize-2' : 'maximize-2', { size: 16 });
      } else {
        btn.textContent = '';
        btn.innerHTML = uiIconHtml(active ? 'minimize-2' : 'maximize-2', { size: 16 });
      }
    }
  }

  async function toggleAppFullscreen() {
    const active = isAppFullscreenActive();
    if (active) {
      if (getNativeFullscreenElement()) {
        try {
          const exitFn =
            document.exitFullscreen ||
            document.webkitExitFullscreen ||
            document.mozCancelFullScreen ||
            document.msExitFullscreen;
          if (typeof exitFn === 'function') {
            await exitFn.call(document);
          }
        } catch (err) {
          // Abaikan error browser policy saat keluar fullscreen
        }
      }
      isFallbackFullscreen = false;
      syncFullscreenUi();
      return;
    }

    const targetEl =
      (typeof document !== 'undefined' && (document.documentElement || document.body)) || null;
    const reqFn =
      targetEl &&
      (targetEl.requestFullscreen ||
        targetEl.webkitRequestFullscreen ||
        targetEl.mozRequestFullScreen ||
        targetEl.msRequestFullscreen);

    if (typeof reqFn === 'function') {
      try {
        await reqFn.call(targetEl);
        isFallbackFullscreen = false;
        syncFullscreenUi();
        return;
      } catch (err) {
        // Fallback aman jika diblokir browser policy / iframe
      }
    }

    isFallbackFullscreen = true;
    syncFullscreenUi();
    showToast('Mode Layar Penuh fallback diaktifkan (F10 / Esc untuk keluar).', 'info');
  }

  function closeMobileSidebar() {
    if (!isMobileSidebarOpen) return;
    isMobileSidebarOpen = false;
    applySidebarState();
  }

  function bindSidebarEvents() {
    if (typeof sidebarBindingsCleanup === 'function') {
      sidebarBindingsCleanup();
      sidebarBindingsCleanup = null;
    }

    const toggleBtn = document.getElementById('mobileMenuBtn');
    const backdrop = document.getElementById('sidebarBackdrop');

    const onToggleClick = (e) => {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      toggleSidebar();
    };

    const onBackdropClick = () => {
      closeMobileSidebar();
    };

    const onSidebarKeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key || '').toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
        return;
      }
      if (e.key === 'Escape' && isNarrowViewport() && isMobileSidebarOpen && !document.querySelector('.modal-backdrop:not([hidden])')) {
        closeMobileSidebar();
      }
    };

    const onWindowResize = () => {
      if (!isNarrowViewport() && isMobileSidebarOpen) {
        isMobileSidebarOpen = false;
      }
      applySidebarState();
    };

    const cleanup = () => {
      if (toggleBtn && typeof toggleBtn.removeEventListener === 'function') {
        toggleBtn.removeEventListener('click', onToggleClick);
      }
      if (backdrop && typeof backdrop.removeEventListener === 'function') {
        backdrop.removeEventListener('click', onBackdropClick);
      }
      if (typeof document.removeEventListener === 'function') {
        document.removeEventListener('keydown', onSidebarKeydown);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', onWindowResize);
        window.removeEventListener('pagehide', cleanup);
        window.removeEventListener('beforeunload', cleanup);
      }
    };

    if (toggleBtn) toggleBtn.addEventListener('click', onToggleClick);
    if (backdrop) backdrop.addEventListener('click', onBackdropClick);
    document.addEventListener('keydown', onSidebarKeydown);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', onWindowResize);
      window.addEventListener('pagehide', cleanup);
      window.addEventListener('beforeunload', cleanup);
    }

    sidebarBindingsCleanup = cleanup;
    applySidebarState();
  }

  function focusNoScroll(el) {
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch (err) {
      el.focus();
    }
  }

  function isEditingPaymentAmount(activeEl = document.activeElement) {
    if (!activeEl) return false;
    return (
      activeEl.id === 'posPaidAmount' ||
      activeEl.id === 'posOrderDiscountInput' ||
      activeEl.id === 'posTaxFeeInput' ||
      Boolean(activeEl.closest && activeEl.closest('.pos-pay-inputs'))
    );
  }

  function isPosPaymentOrProtectedFocus(activeEl = document.activeElement) {
    if (document.querySelector('.modal-backdrop:not([hidden])')) return true;
    if (!activeEl || activeEl === document.body) return false;
    if (activeEl.id === 'posSearchInput') return false;
    if (isEditingPaymentAmount(activeEl)) return true;
    const tag = activeEl.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(activeEl.isContentEditable);
  }

  const TAB_META = {
    pos: {
      title: 'WOLU WOLU POS',
      subtitle: 'Kasir Grosir & Ecer • Scan Barcode & Pakan Curah',
    },
    dashboard: {
      title: 'Dashboard Kesehatan Stok & ABC',
      subtitle: 'Pantau stok kritis, klasifikasi ABC, peringatan FEFO (< 30-60 hari), dan potensi dead stock.',
    },
    opname: {
      title: 'Stok Opname Toko / Petshop',
      subtitle: 'Bandingkan stok sistem dengan stok fisik di rak/gudang dan buat laporan resmi.',
    },
    lowstock: {
      title: 'Stok Menipis & Habis',
      subtitle: 'Pantau item habis, menipis, dan mendekati ROP; cek fisik sebelum PO lalu masukkan ke Rencana PO.',
    },
    planner: {
      title: 'Inventory Planner & Pembanding Harga Agen',
      subtitle: 'Hitung ROP, ABC, tambah item manual ke draft order, dan buat Purchase Order (PO).',
    },
    po: {
      title: 'Purchase Order (PO) & Penerimaan Barang',
      subtitle: 'Pantau PO terbuka/parsial, konfirmasi kedatangan & edit harga sebelum masuk Daftar Pembelian.',
    },
    products: {
      title: 'Daftar Item, Multi-Satuan & Batch FEFO',
      subtitle: 'Kelola master item, lokasi rak, sistem HPP, 4 mode harga jual, duplikasi, kartu stok & barcode.',
    },
    purchases: {
      title: 'Daftar Pembelian (Faktur Distributor)',
      subtitle: 'Catat faktur barang masuk, perbarui batch kedaluwarsa, HPP, serta jejak user buat/ubah.',
    },
    customers: {
      title: 'Daftar Pelanggan',
      subtitle: 'Kelola Pelanggan Umum, Pelanggan Tengkulak, Pelanggan Member, dan Pelanggan Khusus beserta riwayat transaksi.',
    },
    cashiers: {
      title: 'Daftar Akun, Shift & Manajemen RJAB',
      subtitle: 'Kelola akun Owner/Admin/Kasir, jabatan, matriks hak akses (RJAB), & absensi shift (07:00–22:00).',
    },
    employees: {
      title: 'Manajemen Karyawan & Jadwal Shift',
      subtitle: 'Roster mingguan/harian, pola jam shift, penugasan staf, serah terima kas & status absensi.',
    },
    receivables: {
      title: 'Daftar Piutang & Nota Tempo',
      subtitle: 'Pantau nota tempo, jatuh tempo reseller, pelunasan multi-metode, dan pengingat WhatsApp.',
    },
    suppliers: {
      title: 'Daftar Supplier & Distributor',
      subtitle: 'Kelola distributor beserta kontak WhatsApp, termin pembayaran, dan lead time.',
    },
    history: {
      title: 'Riwayat & Audit Operasional',
      subtitle: 'Pantau riwayat shift kasir & rekonsiliasi kas, arsip stok opname, dan log kartu stok.',
    },
    stocklog: {
      title: 'Log Aktivitas Stok (Opname & Kartu Stok)',
      subtitle: 'Riwayat laporan stok opname dan log mutasi kartu stok (penjualan FEFO, pembelian/PO, repack & opname).',
    },
    finance: {
      title: 'Laporan Keuangan & Laba Bersih',
      subtitle: 'Analisis nilai persediaan real-time, omzet, HPP, laba kotor, beban operasional, dan laba bersih.',
    },
    settings: {
      title: 'Pengaturan Toko, Kasir & Gemini AI',
      subtitle: 'Atur identitas toko, aturan tengkulak, API Key Google Gemini, dan backup JSON.',
    },
  };

  const CLOUD_API_URL = '/api/state';
  const cloudSync = {
    supported:
      typeof fetch === 'function' &&
      typeof window !== 'undefined' &&
      Boolean(window.location) &&
      /^https?:$/i.test(String(window.location.protocol || '')),
    status: 'local', // 'local' | 'syncing' | 'synced' | 'offline' | 'conflict'
    revision: 0,
    updatedAt: null,
    updatedBy: '',
    pendingPush: false,
    forceNextPush: false,
    persistSeq: 0,
    pushTimer: null,
    pollTimer: null,
    inFlight: false,
  };

  function formatSyncTimestamp(iso) {
    if (!iso) return '-';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return String(iso);
    return dt.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
  }

  function renderCloudSyncStatus() {
    const pill = document.getElementById('cloudSyncPill');
    const badge = document.getElementById('cloudSyncDetailBadge');
    const metaEl = document.getElementById('cloudSyncDetailMeta');

    const statusMap = {
      synced: {
        pillCls: 'is-synced',
        pillIcon: 'cloud',
        pillText: `Rev #${cloudSync.revision || 1}`,
        badgeCls: 'badge-optimal',
        badgeText: 'Tersinkron ke Cloud D1',
      },
      syncing: {
        pillCls: 'is-syncing',
        pillIcon: 'refresh-cw',
        pillText: 'Sync...',
        badgeCls: 'badge-info',
        badgeText: 'Sedang Sinkronisasi...',
      },
      offline: {
        pillCls: 'is-offline',
        pillIcon: 'alert-triangle',
        pillText: cloudSync.pendingPush ? 'Offline (Pending)' : 'Offline',
        badgeCls: 'badge-reorder',
        badgeText: 'Offline (Tersimpan Lokal)',
      },
      conflict: {
        pillCls: 'is-conflict',
        pillIcon: 'alert-triangle',
        pillText: 'Konflik',
        badgeCls: 'badge-critical',
        badgeText: 'Perlu Pilih Data Terbaru',
      },
      local: {
        pillCls: 'is-offline',
        pillIcon: 'save',
        pillText: 'Lokal',
        badgeCls: 'badge-neutral',
        badgeText: 'Lokal Browser',
      },
    };
    const cfg = statusMap[cloudSync.status] || statusMap.local;

    if (pill) {
      pill.className = `status-pill cloud-sync-pill ${cfg.pillCls}`;
      pill.textContent = cfg.pillText;
      pill.innerHTML = `${uiIconHtml(cfg.pillIcon, { size: 13 })}<span>${escapeHtml(cfg.pillText)}</span>`;
    }
    if (badge) {
      badge.className = `badge ${cfg.badgeCls}`;
      badge.textContent = cfg.badgeText;
    }
    if (metaEl) {
      if (cloudSync.status === 'synced') {
        metaEl.textContent = `Revisi aktif: #${cloudSync.revision || 1} • Pembaruan terakhir: ${formatSyncTimestamp(cloudSync.updatedAt)} oleh ${cloudSync.updatedBy || 'Kasir'} • Total SKU tersimpan: ${(state.products || []).length} item.`;
      } else if (cloudSync.status === 'conflict') {
        metaEl.textContent = 'Ada perubahan di perangkat lain yang lebih baru dari sesi ini. Klik "Tarik Data dari Cloud" untuk memakai data server, atau "Sinkronkan / Timpa Cloud" untuk mengirim data lokal Anda.';
      } else if (cloudSync.status === 'offline') {
        metaEl.textContent = 'Koneksi ke server Cloud terputus sementara. Perubahan tetap aman di browser ini dan akan dikirim ulang saat online.';
      } else if (cloudSync.status === 'syncing') {
        metaEl.textContent = 'Menghubungkan & menyinkronkan data toko dengan database Cloudflare D1...';
      } else {
        metaEl.textContent = 'Berjalan dalam mode penyimpanan lokal browser (endpoint Cloud /api/state tidak aktif di lingkungan ini). Gunakan Export/Import JSON di bawah untuk memindahkan data.';
      }
    }
  }

  function applyCloudSnapshotToLocal(rawState, meta = {}) {
    const prevSessions = Array.isArray(state.activeCashierSessions) ? state.activeCashierSessions.slice() : [];
    const prevPrimary = state.activeCashierSession ? Object.assign({}, state.activeCashierSession) : null;
    const prevAuthSettings = {
      cashierName: state.settings?.cashierName || '',
      activeCashierId: state.settings?.activeCashierId || '',
      activeUsername: state.settings?.activeUsername || '',
      activeJabatan: state.settings?.activeJabatan || '',
      activeRole: state.settings?.activeRole || 'cashier',
    };

    const nextState = Store.normalizeLoadedState(rawState);
    if (nextState.settings?.securityAutoLogoutOnClose !== false) {
      // Jangan adopsi sesi login perangkat lain dari Cloud; pertahankan hanya sesi lokal tab ini jika masih valid & aktif
      const activeCashierMap = new Map(
        (nextState.cashiers || [])
          .filter((c) => c && c.status === 'Aktif')
          .map((c) => [c.id, c])
      );
      const validLocalSessions = prevSessions.filter(
        (s) => s && (!s.cashierId || activeCashierMap.has(s.cashierId))
      );
      const validPrimary =
        (prevPrimary && (!prevPrimary.cashierId || activeCashierMap.has(prevPrimary.cashierId))
          ? prevPrimary
          : validLocalSessions[validLocalSessions.length - 1]) || null;

      nextState.activeCashierSessions = validLocalSessions;
      nextState.activeCashierSession = validPrimary;
      if (validPrimary) {
        nextState.settings.cashierName = prevAuthSettings.cashierName || validPrimary.cashierName;
        nextState.settings.activeCashierId = prevAuthSettings.activeCashierId || validPrimary.cashierId || '';
        nextState.settings.activeUsername = prevAuthSettings.activeUsername || validPrimary.username || '';
        nextState.settings.activeJabatan = prevAuthSettings.activeJabatan || validPrimary.jabatan || 'Kasir';
        nextState.settings.activeRole = prevAuthSettings.activeRole || Store.toAppRole(validPrimary.role);
      } else {
        nextState.settings.activeCashierId = '';
        nextState.settings.activeUsername = '';
        nextState.settings.activeJabatan = 'Belum Login';
        nextState.settings.activeRole = 'cashier';
      }
    }

    state = nextState;
    Store.saveState(state);
    cloudSync.revision = Number(meta.revision) || 1;
    cloudSync.updatedAt = meta.updatedAt || null;
    cloudSync.updatedBy = meta.updatedBy || '';
    cloudSync.pendingPush = false;
    cloudSync.forceNextPush = false;
    cloudSync.status = 'synced';
    plannerInitialized = false;
    selectedProductIds.clear();
    selectedSupplierIds.clear();
    syncAuthGateUi();
    if (isUserAuthenticated()) {
      renderActiveTab();
    } else {
      renderShiftStatusBanner();
      applyRjabAccessControls();
    }
    renderCloudSyncStatus();
  }

  async function pushStateToCloud() {
    if (!cloudSync.supported || cloudSync.inFlight) return false;
    cloudSync.inFlight = true;
    const sentSeq = cloudSync.persistSeq;
    const useForce = Boolean(cloudSync.forceNextPush);
    cloudSync.status = 'syncing';
    renderCloudSyncStatus();

    try {
      const stateForCloud =
        typeof Store.buildPersistableStateCopy === 'function' ? Store.buildPersistableStateCopy(state) : state;
      const res = await fetch(CLOUD_API_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          state: stateForCloud,
          baseRevision: cloudSync.revision,
          force: useForce,
          updatedBy: state.settings?.cashierName || state.settings?.defaultOfficer || 'Kasir',
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data?.conflict) {
        cloudSync.status = 'conflict';
        cloudSync.pendingPush = false;
        renderCloudSyncStatus();
        showToast('Perubahan lain terdeteksi di Cloud! Klik status Cloud untuk sinkronisasi.', 'warning');
        return false;
      }

      if (!res.ok || !data?.ok) {
        if (res.status === 404 || res.status === 503) {
          cloudSync.status = 'local';
          cloudSync.pendingPush = false;
          renderCloudSyncStatus();
          return false;
        }
        throw new Error(data?.error || `HTTP ${res.status}`);
      }

      cloudSync.revision = Number(data.revision) || cloudSync.revision + 1;
      cloudSync.updatedAt = data.updatedAt || new Date().toISOString();
      cloudSync.updatedBy = data.updatedBy || '';
      cloudSync.forceNextPush = false;
      cloudSync.status = 'synced';
      if (cloudSync.persistSeq === sentSeq) {
        cloudSync.pendingPush = false;
      } else {
        cloudSync.pendingPush = true;
      }
      renderCloudSyncStatus();
      return true;
    } catch (err) {
      cloudSync.status = 'offline';
      renderCloudSyncStatus();
      return false;
    } finally {
      cloudSync.inFlight = false;
      if (cloudSync.pendingPush && cloudSync.status === 'synced') {
        scheduleCloudPush(120);
      }
    }
  }

  function scheduleCloudPush(delayMs = 300) {
    if (!cloudSync.supported) return;
    if (cloudSync.pushTimer) clearTimeout(cloudSync.pushTimer);
    cloudSync.pushTimer = setTimeout(() => {
      cloudSync.pushTimer = null;
      pushStateToCloud();
    }, delayMs);
  }

  async function pullStateFromCloud({ silent = false, checkMetaFirst = false } = {}) {
    if (!cloudSync.supported || cloudSync.inFlight) return false;
    if (checkMetaFirst && cloudSync.pendingPush) return false;

    try {
      if (checkMetaFirst) {
        const metaRes = await fetch(`${CLOUD_API_URL}?metaOnly=1`, { cache: 'no-store' });
        if (!metaRes.ok) {
          if (metaRes.status === 404 || metaRes.status === 503) {
            cloudSync.status = 'local';
            renderCloudSyncStatus();
          }
          return false;
        }
        const meta = await metaRes.json().catch(() => ({}));
        if (!meta?.exists || Number(meta.revision) <= Number(cloudSync.revision)) {
          if (meta?.exists && cloudSync.status !== 'synced' && cloudSync.status !== 'conflict') {
            cloudSync.status = 'synced';
            renderCloudSyncStatus();
          }
          return false;
        }
      }

      if (!silent) {
        cloudSync.status = 'syncing';
        renderCloudSyncStatus();
      }
      const res = await fetch(CLOUD_API_URL, { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 404 || res.status === 503) {
          cloudSync.status = 'local';
          renderCloudSyncStatus();
          return false;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json().catch(() => ({}));
      if (data?.exists && data?.state) {
        const changed = Number(data.revision) !== Number(cloudSync.revision);
        applyCloudSnapshotToLocal(data.state, data);
        if (!silent || changed) {
          showToast(
            silent
              ? `Data toko diperbarui dari sinkronisasi Cloud (Rev #${data.revision}).`
              : `Data berhasil ditarik dari Cloud (Rev #${data.revision}).`
          );
        }
        return true;
      }
      if (!silent) {
        showToast('Database Cloud masih kosong.', 'info');
      }
      cloudSync.status = 'synced';
      renderCloudSyncStatus();
      return false;
    } catch (err) {
      cloudSync.status = 'offline';
      renderCloudSyncStatus();
      if (!silent) {
        showToast('Gagal menarik data Cloud: ' + err.message, 'error');
      }
      return false;
    }
  }

  async function initCloudSync() {
    if (!cloudSync.supported) {
      cloudSync.status = 'local';
      renderCloudSyncStatus();
      return;
    }
    cloudSync.status = 'syncing';
    renderCloudSyncStatus();

    try {
      const res = await fetch(CLOUD_API_URL, { cache: 'no-store' });
      if (!res.ok) {
        cloudSync.status = res.status === 404 || res.status === 503 ? 'local' : 'offline';
        renderCloudSyncStatus();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (data?.exists && data?.state) {
        // Cloud sudah memiliki data: selalu pakai data Cloud agar desktop baru/lain tidak pernah menimpa Cloud dengan seed awal
        applyCloudSnapshotToLocal(data.state, data);
      } else {
        // Database Cloud benar-benar kosong: inisialisasi sekali dari state lokal saat ini (dengan baseRevision: 0 agar aman dari race condition)
        cloudSync.revision = 0;
        const initStateForCloud =
          typeof Store.buildPersistableStateCopy === 'function' ? Store.buildPersistableStateCopy(state) : state;
        const initRes = await fetch(CLOUD_API_URL, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            state: initStateForCloud,
            baseRevision: 0,
            force: false,
            updatedBy: state.settings?.cashierName || state.settings?.defaultOfficer || 'Admin',
          }),
        });
        const initData = await initRes.json().catch(() => ({}));
        if (initRes.status === 409 && initData?.state) {
          applyCloudSnapshotToLocal(initData.state, initData);
        } else if (initRes.ok && initData?.ok) {
          cloudSync.revision = Number(initData.revision) || 1;
          cloudSync.updatedAt = initData.updatedAt || new Date().toISOString();
          cloudSync.updatedBy = initData.updatedBy || '';
          cloudSync.status = 'synced';
          renderCloudSyncStatus();
        } else {
          cloudSync.status = 'offline';
          renderCloudSyncStatus();
        }
      }

      if (cloudSync.pollTimer) clearInterval(cloudSync.pollTimer);
      cloudSync.pollTimer = setInterval(() => {
        if (!isUserAuthenticated()) return;
        const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not([hidden])'));
        if (!hasOpenModal && !cloudSync.pendingPush && cloudSync.status !== 'conflict') {
          pullStateFromCloud({ silent: true, checkMetaFirst: true });
        }
      }, 20000);

      if (typeof window.addEventListener === 'function') {
        window.addEventListener('online', () => {
          if (cloudSync.pendingPush) {
            pushStateToCloud();
          } else if (isUserAuthenticated()) {
            pullStateFromCloud({ silent: true, checkMetaFirst: true });
          }
        });
      }
      if (typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            if (!isUserAuthenticated()) return;
            const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not([hidden])'));
            if (!hasOpenModal && !cloudSync.pendingPush && cloudSync.status !== 'conflict') {
              pullStateFromCloud({ silent: true, checkMetaFirst: true });
            }
          }
        });
      }
    } catch (err) {
      cloudSync.status = 'offline';
      renderCloudSyncStatus();
    }
  }

  function persist(opts = {}) {
    Store.saveState(state);
    if (isUserAuthenticated()) {
      updateSessionSentinelFromState();
    }
    cloudSync.persistSeq += 1;
    if (cloudSync.supported && !opts.skipCloud) {
      cloudSync.pendingPush = true;
      if (opts.forceCloud) {
        cloudSync.forceNextPush = true;
      }
      if (cloudSync.status !== 'conflict' || opts.forceCloud) {
        scheduleCloudPush(opts.immediate ? 20 : 300);
      }
    }
  }

  const UI_ICON_PATHS = {
    'x': '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    'save': '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
    'shield': '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    'lock': '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'unlock': '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    'key-round': '<path d="M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
    'printer': '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
    'sparkles': '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
    'refresh-cw': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    'receipt': '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M13 16H8"/>',
    'check-circle-2': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'pencil': '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
    'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    'tag': '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
    'trash-2': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    'log-out': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    'cloud': '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    'alert-triangle': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    'calculator': '<rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/>',
    'credit-card': '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>',
    'truck': '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
    'clipboard-list': '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
    'store': '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/>',
    'package': '<path d="M16.5 9.4 7.55 4.24"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" y1="22" x2="12" y2="12"/>',
    'x-circle': '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
    'ban': '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
    'clock': '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    'user': '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    'bar-chart-3': '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    'scale': '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
    'search': '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    'message-circle': '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    'circle-dollar-sign': '<circle cx="12" cy="12" r="10"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 18V6"/>',
    'star': '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    'link': '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    'info': '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    'circle-dot': '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>',
    'history': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
    'zap': '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    'plus': '<path d="M5 12h14"/><path d="M12 5v14"/>',
    'chevron-up': '<path d="m18 15-6-6-6 6"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'eye': '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    'eye-off': '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
    'maximize-2': '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
    'minimize-2': '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
    'calendar': '<rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>',
    'users': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    'arrow-left-right': '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
    'copy': '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  };

  function uiIconHtml(name, { size = 15, cls = '' } = {}) {
    const paths = UI_ICON_PATHS[name] || '';
    if (!paths) return '';
    const sizeCls = size >= 18 ? 'ui-icon-lg' : size <= 15 ? 'ui-icon-sm' : '';
    const allCls = ['ui-icon', sizeCls, cls].filter(Boolean).join(' ');
    return `<span class="${allCls}" aria-hidden="true"><svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${paths}</svg></span>`;
  }

  function stripEmojiPrefix(text) {
    return String(text || '').replace(/^[\s\u{1F300}-\u{1FAFF}\u2600-\u27BF]+/gu, '').trim();
  }

  function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const cleanMsg = stripEmojiPrefix(message);
    const iconName =
      type === 'error' ? 'x-circle' : type === 'warning' ? 'alert-triangle' : type === 'info' ? 'info' : 'check-circle-2';
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = cleanMsg;
    el.innerHTML = `${uiIconHtml(iconName, { size: 16 })}<span>${escapeHtml(cleanMsg)}</span>`;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function formatQty(val) {
    const num = Number(val) || 0;
    return Number.isInteger(num) ? String(num) : formatNumber(num, 2);
  }

  function getEnrichedProducts() {
    const pendingMap = Planner.buildPendingPoMap(state.purchaseOrders);
    const list = state.products.map((p) => {
      const pendingQty = pendingMap[p.id] || 0;
      const metrics = Planner.calculateProductMetrics(p, state.settings, pendingQty);
      return Object.assign({}, p, { metrics });
    });
    return Planner.attachAbcClasses(list);
  }

  function syncPlannerSelection(enriched) {
    const validIds = new Set(enriched.map((p) => p.id));
    Object.keys(plannerSelection).forEach((id) => {
      if (!validIds.has(id)) delete plannerSelection[id];
    });
    enriched.forEach((p) => {
      const useVerified = Boolean(p.metrics.hasVerifiedOpname && p.metrics.isLowStockWatch && p.metrics.verifiedRecommendedUnitQty > 0);
      const recUnit = (useVerified ? p.metrics.verifiedRecommendedUnit : p.metrics.recommendedUnit) || p.metrics.defaultOrderUnit || p.unit || 'Pcs';
      const recQtyRaw = useVerified ? p.metrics.verifiedRecommendedUnitQty : p.metrics.recommendedUnitQty;
      const recQty = recQtyRaw > 0 ? recQtyRaw : 1;
      if (!plannerSelection[p.id]) {
        plannerSelection[p.id] = {
          selected: false,
          orderQty: recQty,
          unitName: recUnit,
          supplierOverride: '',
          manualAdded: false,
        };
      } else if (!plannerSelection[p.id].unitName) {
        plannerSelection[p.id].unitName = recUnit;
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

  function getAbcBadge(abcClass) {
    const cls = abcClass === 'A' ? 'badge-optimal' : abcClass === 'B' ? 'badge-info' : 'badge-neutral';
    return `<span class="badge ${cls}">Kelas ${escapeHtml(abcClass || 'C')}</span>`;
  }

  function formatDaysCover(days) {
    if (days === Infinity) return '∞ (Tidak ada jual)';
    if (days <= 0) return '0 hari';
    if (days < 1) return `${Math.round(days * 24)} jam`;
    return `${formatNumber(days, 1)} hari`;
  }

  function isKaryawanGroupTab(tab = activeTab) {
    return tab === 'employees' || tab === 'cashiers';
  }

  function isStokGroupTab(tab = activeTab) {
    return tab === 'lowstock' || tab === 'opname' || tab === 'stocklog';
  }

  function isOrderGroupTab(tab = activeTab) {
    return tab === 'planner' || tab === 'po';
  }

  function getActiveSubmenuKey() {
    if (activeTab === 'employees') return 'employees';
    if (activeTab === 'cashiers') {
      if (cashierSubView === 'rjab') return 'cashiers:rjab';
      if (cashierSubView === 'attendance' || cashierSubView === 'handovers') return 'cashiers:attendance';
      return 'cashiers:master';
    }
    if (activeTab === 'lowstock' || activeTab === 'opname' || activeTab === 'stocklog') return activeTab;
    if (activeTab === 'planner' || activeTab === 'po') return activeTab;
    return '';
  }

  function syncAccordionGroupDom(groupId, toggleId, submenuId, isExpanded, hasActiveChild) {
    const groupEl = document.getElementById(groupId);
    const toggleBtn = document.getElementById(toggleId);
    const submenuEl = document.getElementById(submenuId);
    if (groupEl && groupEl.classList) {
      groupEl.classList.toggle('is-expanded', isExpanded);
      groupEl.classList.toggle('has-active-child', hasActiveChild);
    }
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
      if (toggleBtn.classList) {
        toggleBtn.classList.toggle('has-active-child', hasActiveChild);
      }
    }
    if (submenuEl) {
      submenuEl.hidden = !isExpanded;
    }
  }

  function syncKaryawanNavUi({ autoExpandIfActive = false } = {}) {
    const hasActiveKaryawan = isKaryawanGroupTab(activeTab);
    const hasActiveStok = isStokGroupTab(activeTab);
    const hasActiveOrder = isOrderGroupTab(activeTab);
    if (autoExpandIfActive) {
      if (hasActiveKaryawan) isKaryawanNavExpanded = true;
      if (hasActiveStok) isStokNavExpanded = true;
      if (hasActiveOrder) isOrderNavExpanded = true;
    }
    syncAccordionGroupDom('navKaryawanGroup', 'navKaryawanGroupToggle', 'navKaryawanSubmenu', isKaryawanNavExpanded, hasActiveKaryawan);
    syncAccordionGroupDom('navStokGroup', 'navStokGroupToggle', 'navStokSubmenu', isStokNavExpanded, hasActiveStok);
    syncAccordionGroupDom('navOrderGroup', 'navOrderGroupToggle', 'navOrderSubmenu', isOrderNavExpanded, hasActiveOrder);

    const activeKey = getActiveSubmenuKey();
    document.querySelectorAll('.nav-subitem').forEach((btn) => {
      const subKey = btn.dataset?.subkey || '';
      const isAct = Boolean(activeKey) && subKey === activeKey;
      if (btn.classList) btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-current', isAct ? 'page' : 'false');
    });
  }

  const SECURITY_AUDIT_BEACON_URL = '/api/audit-beacon';
  const securityGuard = {
    lastActivityAt: Date.now(),
    hiddenSinceMs: null,
    idleTimer: null,
    hiddenLockTimer: null,
    heartbeatTimer: null,
    pageUnloadHandled: false,
    bound: false,
    pendingLockNotice: null, // { title, reason, detail, timestamp, autoHeldInvoiceNo }
  };

  function getSecurityPolicy() {
    const s = state.settings || {};
    const autoLogoutOnClose = s.securityAutoLogoutOnClose !== false;
    const lockOnHiddenTab = s.securityLockOnHiddenTab !== false;
    const rawGrace = Math.round(Number(s.securityHiddenGraceMinutes));
    const hiddenGraceMinutes = Number.isFinite(rawGrace) && rawGrace >= 1 ? Math.min(120, rawGrace) : 5;
    const rawIdle = Math.round(Number(s.securityIdleTimeoutMinutes));
    const idleTimeoutMinutes = Number.isFinite(rawIdle) && rawIdle >= 0 ? Math.min(480, rawIdle) : 30;
    return {
      autoLogoutOnClose,
      lockOnHiddenTab,
      hiddenGraceMinutes,
      idleTimeoutMinutes,
    };
  }

  function getNextPosInvoiceNo() {
    return `INV-${Store.todayIso().replace(/-/g, '')}-${String((state.transactions || []).length + 1).padStart(3, '0')}`;
  }

  function buildCurrentPosDraftPayload(reason = 'auto_logout') {
    if (!Array.isArray(posCart) || !posCart.length) return null;
    const invoiceNo = getNextPosInvoiceNo();
    const customer = (state.customers || []).find((c) => c.id === posCustomerId);
    const custName = customer?.shopName || customer?.name || 'Pelanggan Umum';
    const actor = getActiveUserActor();
    return {
      id: Store.uid('hold'),
      invoiceDraftNo: invoiceNo,
      label: `Auto-Hold #${invoiceNo} • ${custName} (${posCart.length} item)`,
      timestamp: new Date().toISOString(),
      customerId: posCustomerId,
      orderDiscount: Math.max(0, Number(posOrderDiscount) || 0),
      taxFee: Math.max(0, Number(posTaxFee) || 0),
      note: String(posTxNote || '').trim(),
      autoSavedReason: String(reason || ''),
      autoSavedBy: actor.name || getActiveCashierName(),
      items: posCart.map((it) => Object.assign({}, it)),
    };
  }

  function clearActivePosCartStateAndInputs() {
    posCart = [];
    lastUpdatedCartLineId = null;
    activePosCartLineId = null;
    posOrderDiscount = 0;
    posTaxFee = 0;
    posTxNote = '';
    const paidEl = document.getElementById('posPaidAmount');
    if (paidEl) paidEl.value = '';
    const discIn = document.getElementById('posOrderDiscountInput');
    if (discIn) discIn.value = '';
    const taxIn = document.getElementById('posTaxFeeInput');
    if (taxIn) taxIn.value = '';
    const noteIn = document.getElementById('posTxNoteInput');
    if (noteIn) noteIn.value = '';
  }

  function autoHoldActivePosCartForSecurity(reason = 'idle_timeout') {
    const draft = buildCurrentPosDraftPayload(reason);
    if (!draft) return null;
    state.heldTransactions = Array.isArray(state.heldTransactions) ? state.heldTransactions : [];
    state.heldTransactions.push(draft);
    if (typeof Store.savePosAutoHoldDraft === 'function') {
      Store.savePosAutoHoldDraft(draft);
    }
    clearActivePosCartStateAndInputs();
    return draft;
  }

  function promoteLocalAutoHoldDraftIfPresent(reason = 'browser_close') {
    if (typeof Store.loadPosAutoHoldDraft !== 'function') return null;
    const draft = Store.loadPosAutoHoldDraft();
    if (!draft || !Array.isArray(draft.items) || !draft.items.length) return null;
    state.heldTransactions = Array.isArray(state.heldTransactions) ? state.heldTransactions : [];
    const alreadyExists = state.heldTransactions.some(
      (h) =>
        h &&
        ((draft.id && h.id === draft.id) ||
          (draft.invoiceDraftNo && h.invoiceDraftNo === draft.invoiceDraftNo && h.timestamp === draft.timestamp))
    );
    if (!alreadyExists) {
      state.heldTransactions.push(
        Object.assign({}, draft, {
          autoSavedReason: draft.autoSavedReason || reason,
        })
      );
    }
    if (typeof Store.clearPosAutoHoldDraft === 'function') {
      Store.clearPosAutoHoldDraft();
    }
    return draft;
  }

  function sendSecurityAuditBeacon(payload) {
    if (!payload || typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false;
    try {
      const jsonStr = JSON.stringify(payload);
      const body = typeof Blob === 'function' ? new Blob([jsonStr], { type: 'application/json' }) : jsonStr;
      return Boolean(navigator.sendBeacon(SECURITY_AUDIT_BEACON_URL, body));
    } catch (err) {
      return false;
    }
  }

  function updateSessionSentinelFromState(extra = {}) {
    if (typeof Store.saveSessionSentinel !== 'function') return;
    const policy = getSecurityPolicy();
    if (!policy.autoLogoutOnClose || !isUserAuthenticated()) {
      if (typeof Store.clearSessionSentinel === 'function') Store.clearSessionSentinel();
      return;
    }
    const actor = getActiveUserActor();
    const activeShift = getActiveShift();
    Store.saveSessionSentinel(
      Object.assign(
        {
          hadActiveSession: true,
          actorId: actor.id || '',
          actorUsername: actor.username || '',
          actorName: actor.name || 'Kasir',
          actorRole: actor.role || 'Kasir',
          actorJabatan: actor.jabatan || 'Kasir',
          shiftId: activeShift?.id || '',
          shiftNo: activeShift?.shiftNo || '',
          shiftType: activeShift?.shiftType || actor.shiftType || '',
          updatedAt: new Date().toISOString(),
        },
        extra
      )
    );
  }

  function syncEphemeralSessionTimestamps({ unloadedAt = null } = {}) {
    if (!isUserAuthenticated() || typeof Store.saveEphemeralSession !== 'function') return;
    const policy = getSecurityPolicy();
    if (!policy.autoLogoutOnClose) return;
    const prevEnv = typeof Store.loadEphemeralSession === 'function' ? Store.loadEphemeralSession() : null;
    const sessions = getActiveCashierSessions();
    const primary = state.activeCashierSession || sessions[sessions.length - 1] || null;
    if (!primary) return;
    Store.saveEphemeralSession({
      token: prevEnv?.token || Store.uid('wses'),
      issuedAt: prevEnv?.issuedAt || Date.now(),
      lastActivityAt: securityGuard.lastActivityAt || Date.now(),
      hiddenSince: securityGuard.hiddenSinceMs,
      unloadedAt,
      activeCashierSession: primary,
      activeCashierSessions: sessions,
      authSettings: {
        cashierName: state.settings?.cashierName || primary.cashierName || 'Kasir',
        activeCashierId: state.settings?.activeCashierId || primary.cashierId || '',
        activeUsername: state.settings?.activeUsername || primary.username || '',
        activeJabatan: state.settings?.activeJabatan || primary.jabatan || 'Kasir',
        activeRole: state.settings?.activeRole || Store.toAppRole(primary.role),
      },
    });
  }

  function clearPrivateViewsDom() {
    [
      'dashboardKpis',
      'dashRestockBody',
      'dashWarningBody',
      'financeKpis',
      'expenseTableBody',
      'expenseCategorySummaryBody',
      'productsTableBody',
      'posCartItems',
      'receivablesTableBody',
      'purchasesTableBody',
      'shiftHistoryBody',
      'auditLogsTableBody',
      'plannerTableBody',
      'stockMovementsBody',
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    });
  }

  function resetActiveTabToPosWithoutRender() {
    activeTab = 'pos';
    const appShell = document.getElementById('appShell');
    if (appShell && appShell.classList) appShell.classList.toggle('is-pos-active', true);
    document.querySelectorAll('.nav-item').forEach((btn) => {
      if (!btn.dataset?.tab) return;
      btn.classList.toggle('active', btn.dataset.tab === 'pos');
    });
    syncKaryawanNavUi({ autoExpandIfActive: false });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'tab-pos');
    });
    const floatingBarEl = document.getElementById('productsFloatingBar');
    if (floatingBarEl && floatingBarEl.classList) {
      floatingBarEl.classList.remove('is-visible');
    }
  }

  function renderLoginSecurityNotice() {
    const boxEl = document.getElementById('loginSecurityNotice');
    const titleEl = document.getElementById('loginSecurityNoticeTitle');
    const detailEl = document.getElementById('loginSecurityNoticeDetail');
    const notice = securityGuard.pendingLockNotice;
    if (!boxEl) return;
    if (!notice) {
      boxEl.hidden = true;
      if (detailEl) detailEl.textContent = '';
      return;
    }
    boxEl.hidden = false;
    if (titleEl) titleEl.textContent = notice.title || 'Sesi berakhir demi keamanan.';
    if (detailEl) detailEl.textContent = notice.detail || '';
  }

  function formatSecurityReasonDetail(reason, { activeShift = null, autoHeldInvoiceNo = '' } = {}) {
    const policy = getSecurityPolicy();
    let base = '';
    if (reason === 'browser_close') {
      base = 'Tab / Chrome sebelumnya ditutup (browser_close).';
    } else if (reason === 'visibility_timeout') {
      base = `Aplikasi ditinggalkan atau minimize lebih dari ${policy.hiddenGraceMinutes} menit (visibility_timeout).`;
    } else if (reason === 'idle_timeout') {
      base = `Tidak ada aktivitas selama ${policy.idleTimeoutMinutes} menit (idle_timeout).`;
    } else if (reason === 'manual_lock') {
      base = 'Layar dikunci secara manual (manual_lock).';
    } else {
      base = `Sesi dikunci otomatis (${reason}).`;
    }
    const extras = [];
    if (autoHeldInvoiceNo) {
      extras.push(`Transaksi aktif #${autoHeldInvoiceNo} diamankan otomatis ke daftar Hold (F8).`);
    }
    if (activeShift && activeShift.status === 'open') {
      extras.push(`Shift ${activeShift.shiftNo || activeShift.shiftType || 'Aktif'} tetap berjalan — silakan login kembali untuk melanjutkan.`);
    }
    return [base, ...extras].join(' ');
  }

  function stopSecuritySessionWatchers() {
    if (securityGuard.idleTimer) {
      clearTimeout(securityGuard.idleTimer);
      securityGuard.idleTimer = null;
    }
    if (securityGuard.hiddenLockTimer) {
      clearTimeout(securityGuard.hiddenLockTimer);
      securityGuard.hiddenLockTimer = null;
    }
    if (securityGuard.heartbeatTimer) {
      clearInterval(securityGuard.heartbeatTimer);
      securityGuard.heartbeatTimer = null;
    }
  }

  function scheduleSecurityIdleTimer() {
    if (securityGuard.idleTimer) {
      clearTimeout(securityGuard.idleTimer);
      securityGuard.idleTimer = null;
    }
    if (!isUserAuthenticated()) return;
    const policy = getSecurityPolicy();
    if (policy.idleTimeoutMinutes <= 0) return;
    const idleLimitMs = policy.idleTimeoutMinutes * 60 * 1000;
    const elapsed = Math.max(0, Date.now() - (securityGuard.lastActivityAt || Date.now()));
    const remaining = idleLimitMs - elapsed;
    if (remaining <= 0) {
      triggerSecurityAutoLogout('idle_timeout');
      return;
    }
    securityGuard.idleTimer = setTimeout(() => {
      securityGuard.idleTimer = null;
      checkSecurityTimeoutsNow();
    }, remaining);
  }

  function startSecuritySessionWatchers() {
    stopSecuritySessionWatchers();
    if (!isUserAuthenticated()) return;
    if (!securityGuard.lastActivityAt) securityGuard.lastActivityAt = Date.now();
    scheduleSecurityIdleTimer();
    if (typeof setInterval === 'function') {
      securityGuard.heartbeatTimer = setInterval(() => {
        checkSecurityTimeoutsNow();
      }, 30000);
    }
  }

  function checkSecurityTimeoutsNow() {
    if (!isUserAuthenticated()) return false;
    const policy = getSecurityPolicy();
    const nowMs = Date.now();
    if (policy.lockOnHiddenTab && securityGuard.hiddenSinceMs) {
      const graceMs = policy.hiddenGraceMinutes * 60 * 1000;
      if (nowMs - securityGuard.hiddenSinceMs >= graceMs) {
        triggerSecurityAutoLogout('visibility_timeout');
        return true;
      }
    }
    if (policy.idleTimeoutMinutes > 0) {
      const idleMs = policy.idleTimeoutMinutes * 60 * 1000;
      if (nowMs - (securityGuard.lastActivityAt || nowMs) >= idleMs) {
        triggerSecurityAutoLogout('idle_timeout');
        return true;
      }
    }
    return false;
  }

  function handleSecurityUserActivity(eventType = 'click') {
    if (!isUserAuthenticated()) return;
    const nowMs = Date.now();
    const isHighFreq = eventType === 'mousemove' || eventType === 'scroll';
    if (isHighFreq && nowMs - (securityGuard.lastActivityAt || 0) < 1000) {
      return;
    }
    if (checkSecurityTimeoutsNow()) return;
    securityGuard.lastActivityAt = nowMs;
    syncEphemeralSessionTimestamps();
    scheduleSecurityIdleTimer();
  }

  function triggerSecurityAutoLogout(reason = 'idle_timeout', opts = {}) {
    const wasAuthed = isUserAuthenticated();
    if (!wasAuthed && !opts.fromSentinel) return false;

    const nowIso = opts.timestamp || new Date().toISOString();
    const actor = opts.actor || getActiveUserActor();
    const activeShift = opts.activeShift !== undefined ? opts.activeShift : getActiveShift();
    const autoHeldDraft = opts.autoHeldDraft !== undefined ? opts.autoHeldDraft : autoHoldActivePosCartForSecurity(reason);
    const autoHeldInvoiceNo = autoHeldDraft?.invoiceDraftNo || '';

    const shiftSummary = activeShift
      ? `${activeShift.shiftNo || activeShift.id} (${activeShift.shiftType || 'Shift Aktif'})`
      : 'Tidak ada shift aktif';
    const holdSummary = autoHeldInvoiceNo ? ` • Transaksi #${autoHeldInvoiceNo} diamankan ke Hold` : '';
    const auditAction = reason === 'manual_lock' ? 'SESSION_LOCK' : 'AUTO_LOGOUT';

    recordAuditLog({
      module: 'AUTH',
      action: auditAction,
      refNo: activeShift?.shiftNo || reason,
      reason,
      shiftId: activeShift?.id || '',
      shiftNo: activeShift?.shiftNo || '',
      shiftType: activeShift?.shiftType || actor.shiftType || '',
      actorOverride: actor,
      timestamp: nowIso,
      summary: `Sesi berakhir demi keamanan • Alasan: ${reason} • Shift Aktif: ${shiftSummary}${holdSummary}`,
    });

    // Akhiri sesi login layar saja — Shift kasir & absensi aktif TETAP berjalan agar bisa dilanjutkan setelah login ulang
    state.activeCashierSessions = [];
    state.activeCashierSession = null;
    syncPrimaryActiveSession(null, { clearAuthSettings: true });
    if (typeof Store.clearEphemeralSession === 'function') Store.clearEphemeralSession();
    if (typeof Store.clearPosReloadCart === 'function') Store.clearPosReloadCart();
    if (typeof Store.clearSessionSentinel === 'function') Store.clearSessionSentinel();
    stopSecuritySessionWatchers();
    securityGuard.hiddenSinceMs = null;

    securityGuard.pendingLockNotice = {
      title: 'Sesi berakhir demi keamanan.',
      reason,
      detail: formatSecurityReasonDetail(reason, { activeShift, autoHeldInvoiceNo }),
      timestamp: nowIso,
      autoHeldInvoiceNo,
    };

    selectedPosHistoryTxId = null;
    posTxEditDraft = null;
    clearPrivateViewsDom();
    closeAllOverlaysForAuthTransition({ exceptModalId: 'cashierLoginModal' });
    resetActiveTabToPosWithoutRender();
    persist({ immediate: true });
    renderShiftStatusBanner();
    applyRjabAccessControls();
    syncAuthGateUi({ focusPin: true });
    return true;
  }

  function handleSecurityVisibilityChange() {
    if (!isUserAuthenticated()) return;
    const policy = getSecurityPolicy();
    const vis = typeof document !== 'undefined' ? document.visibilityState : 'visible';
    if (vis === 'hidden') {
      if (!policy.lockOnHiddenTab) return;
      if (!securityGuard.hiddenSinceMs) {
        securityGuard.hiddenSinceMs = Date.now();
        syncEphemeralSessionTimestamps();
      }
      if (securityGuard.hiddenLockTimer) {
        clearTimeout(securityGuard.hiddenLockTimer);
        securityGuard.hiddenLockTimer = null;
      }
      const graceMs = policy.hiddenGraceMinutes * 60 * 1000;
      securityGuard.hiddenLockTimer = setTimeout(() => {
        securityGuard.hiddenLockTimer = null;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          triggerSecurityAutoLogout('visibility_timeout');
        }
      }, graceMs);
    } else if (vis === 'visible') {
      if (securityGuard.hiddenLockTimer) {
        clearTimeout(securityGuard.hiddenLockTimer);
        securityGuard.hiddenLockTimer = null;
      }
      if (checkSecurityTimeoutsNow()) return;
      securityGuard.hiddenSinceMs = null;
      securityGuard.lastActivityAt = Date.now();
      syncEphemeralSessionTimestamps();
      scheduleSecurityIdleTimer();
    }
  }

  function handleSecurityPageUnload(e) {
    if (securityGuard.pageUnloadHandled) return;
    if (!isUserAuthenticated()) return;
    securityGuard.pageUnloadHandled = true;

    const draft = buildCurrentPosDraftPayload('browser_close');
    if (draft) {
      if (typeof Store.savePosReloadCart === 'function') Store.savePosReloadCart(draft);
      if (typeof Store.savePosAutoHoldDraft === 'function') Store.savePosAutoHoldDraft(draft);
    } else {
      if (typeof Store.clearPosReloadCart === 'function') Store.clearPosReloadCart();
    }

    const policy = getSecurityPolicy();
    if (!policy.autoLogoutOnClose) return;

    const nowIso = new Date().toISOString();
    const actor = getActiveUserActor();
    const activeShift = getActiveShift();

    // Tandai waktu unload pada sessionStorage (tetap bertahan saat F5, otomatis terhapus browser saat tutup Chrome)
    syncEphemeralSessionTimestamps({ unloadedAt: Date.now() });
    updateSessionSentinelFromState({
      closedAt: nowIso,
      reason: 'browser_close',
      autoHoldInvoiceNo: draft?.invoiceDraftNo || '',
    });

    // Bersihkan cache sesi di memori runtime
    if (typeof Store.clearMemorySession === 'function') {
      Store.clearMemorySession();
    }

    // Kirim catatan audit ringan via sendBeacon bila tersedia
    sendSecurityAuditBeacon({
      type: 'AUTO_LOGOUT',
      reason: 'browser_close',
      user: actor.name,
      userId: actor.id,
      username: actor.username,
      role: actor.role,
      jabatan: actor.jabatan,
      shiftId: activeShift?.id || '',
      shiftNo: activeShift?.shiftNo || '',
      shiftType: activeShift?.shiftType || actor.shiftType || '',
      autoHoldInvoiceNo: draft?.invoiceDraftNo || '',
      persisted: Boolean(e?.persisted),
      timestamp: nowIso,
    });
  }

  function reconcileEphemeralSessionOnMount() {
    const policy = getSecurityPolicy();
    const nowMs = Date.now();
    securityGuard.pageUnloadHandled = false;

    if (!policy.autoLogoutOnClose) {
      // Mode persist aktif: tetap cek timeout bila ada sesi aktif & pulihkan reload cart jika ada
      const reloadCart = typeof Store.loadPosReloadCart === 'function' ? Store.loadPosReloadCart() : null;
      if (reloadCart && isUserAuthenticated()) {
        posCart = reloadCart.items.map((it) => Object.assign({}, it));
        if (reloadCart.customerId) posCustomerId = reloadCart.customerId;
        posOrderDiscount = Math.max(0, Number(reloadCart.orderDiscount) || 0);
        posTaxFee = Math.max(0, Number(reloadCart.taxFee) || 0);
        posTxNote = String(reloadCart.note || '');
        if (typeof Store.clearPosReloadCart === 'function') Store.clearPosReloadCart();
        if (typeof Store.clearPosAutoHoldDraft === 'function') Store.clearPosAutoHoldDraft();
      }
      if (isUserAuthenticated()) {
        securityGuard.lastActivityAt = nowMs;
        startSecuritySessionWatchers();
      }
      return;
    }

    const ephemeral = typeof Store.loadEphemeralSession === 'function' ? Store.loadEphemeralSession() : null;
    if (ephemeral && Array.isArray(ephemeral.activeCashierSessions) && ephemeral.activeCashierSessions.length) {
      // Validasi ulang akun masih terdaftar & Aktif
      const activeCashiers = new Map(
        (state.cashiers || [])
          .filter((c) => c && c.status === 'Aktif')
          .map((c) => [c.id, c])
      );
      const validSessions = ephemeral.activeCashierSessions.filter(
        (s) => s && (!s.cashierId || activeCashiers.has(s.cashierId))
      );

      if (!validSessions.length) {
        state.activeCashierSessions = [];
        state.activeCashierSession = null;
        syncPrimaryActiveSession(null, { clearAuthSettings: true });
        if (typeof Store.clearEphemeralSession === 'function') Store.clearEphemeralSession();
        if (typeof Store.clearSessionSentinel === 'function') Store.clearSessionSentinel();
        return;
      }

      const validPrimary =
        validSessions.find((s) => isSameCashierSession(s, ephemeral.activeCashierSession)) ||
        validSessions[validSessions.length - 1];
      state.activeCashierSessions = validSessions;
      state.activeCashierSession = validPrimary;
      syncPrimaryActiveSession(validPrimary);

      securityGuard.lastActivityAt = ephemeral.lastActivityAt || nowMs;
      securityGuard.hiddenSinceMs = ephemeral.hiddenSince ?? null;

      // Cek apakah grace period tab tersembunyi atau batas idle sudah terlewati sebelum reload selesai
      if (policy.lockOnHiddenTab && securityGuard.hiddenSinceMs) {
        const graceMs = policy.hiddenGraceMinutes * 60 * 1000;
        if (nowMs - securityGuard.hiddenSinceMs >= graceMs) {
          const promotedDraft = promoteLocalAutoHoldDraftIfPresent('visibility_timeout');
          triggerSecurityAutoLogout('visibility_timeout', { autoHeldDraft: promotedDraft });
          return;
        }
      }
      if (policy.idleTimeoutMinutes > 0) {
        const idleMs = policy.idleTimeoutMinutes * 60 * 1000;
        if (nowMs - securityGuard.lastActivityAt >= idleMs) {
          const promotedDraft = promoteLocalAutoHoldDraftIfPresent('idle_timeout');
          triggerSecurityAutoLogout('idle_timeout', { autoHeldDraft: promotedDraft });
          return;
        }
      }

      // Reload biasa (F5) masih dalam batas valid: pertahankan sesi & pulihkan keranjang aktif tanpa memutus transaksi!
      const reloadCart = typeof Store.loadPosReloadCart === 'function' ? Store.loadPosReloadCart() : null;
      if (reloadCart) {
        posCart = reloadCart.items.map((it) => Object.assign({}, it));
        if (reloadCart.customerId) posCustomerId = reloadCart.customerId;
        posOrderDiscount = Math.max(0, Number(reloadCart.orderDiscount) || 0);
        posTaxFee = Math.max(0, Number(reloadCart.taxFee) || 0);
        posTxNote = String(reloadCart.note || '');
        if (typeof Store.clearPosReloadCart === 'function') Store.clearPosReloadCart();
        if (typeof Store.clearPosAutoHoldDraft === 'function') Store.clearPosAutoHoldDraft();
      }
      securityGuard.hiddenSinceMs = null;
      securityGuard.lastActivityAt = nowMs;
      syncEphemeralSessionTimestamps({ unloadedAt: null });
      updateSessionSentinelFromState();
      startSecuritySessionWatchers();
      return;
    }

    // Tidak ada sesi ephemeral (tutup Chrome / buka tab baru): pastikan sesi bersih dan deteksi sentinel browser_close!
    state.activeCashierSessions = [];
    state.activeCashierSession = null;
    syncPrimaryActiveSession(null, { clearAuthSettings: true });
    if (typeof Store.clearPosReloadCart === 'function') Store.clearPosReloadCart();

    const sentinel = typeof Store.loadSessionSentinel === 'function' ? Store.loadSessionSentinel() : null;
    if (sentinel && sentinel.hadActiveSession) {
      if (typeof Store.clearSessionSentinel === 'function') Store.clearSessionSentinel();
      const promotedDraft = promoteLocalAutoHoldDraftIfPresent('browser_close');
      const matchedShift =
        (sentinel.shiftId && (state.shifts || []).find((s) => s && s.id === sentinel.shiftId)) ||
        getOpenShifts()[0] ||
        null;
      const sentinelActor = {
        id: sentinel.actorId || '',
        username: sentinel.actorUsername || '',
        name: sentinel.actorName || 'Kasir',
        role: Store.normalizeCashierRole(sentinel.actorRole || 'Kasir'),
        jabatan: sentinel.actorJabatan || 'Kasir',
        shiftType: sentinel.shiftType || '',
      };
      triggerSecurityAutoLogout('browser_close', {
        fromSentinel: true,
        actor: sentinelActor,
        activeShift: matchedShift,
        autoHeldDraft: promotedDraft,
        timestamp: sentinel.closedAt || new Date().toISOString(),
      });
    } else {
      // Tetap promosikan draft auto-hold bila tertinggal di localStorage
      const orphanDraft = promoteLocalAutoHoldDraftIfPresent('browser_close');
      if (orphanDraft) {
        persist({ skipCloud: true });
      }
    }
  }

  function bindSecuritySessionGuards() {
    if (securityGuard.bound) return;
    securityGuard.bound = true;

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleSecurityVisibilityChange);
      ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach((evtName) => {
        document.addEventListener(evtName, () => handleSecurityUserActivity(evtName), { passive: true, capture: true });
      });
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', handleSecurityPageUnload);
      window.addEventListener('beforeunload', handleSecurityPageUnload);
      window.addEventListener('pageshow', (e) => {
        securityGuard.pageUnloadHandled = false;
        if (e && e.persisted) {
          reconcileEphemeralSessionOnMount();
          syncAuthGateUi({ focusPin: !isUserAuthenticated() });
          if (isUserAuthenticated()) renderActiveTab();
        }
      });
    }
  }

  function requireAuthGuard() {
    if (isUserAuthenticated()) return true;
    const appShell = document.getElementById('appShell');
    if (appShell) appShell.hidden = true;
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.add('is-auth-locked');
    }
    clearPrivateViewsDom();
    syncAuthGateUi({ focusPin: false });
    return false;
  }

  function switchTab(tab) {
    if (!requireAuthGuard()) {
      return;
    }
    if (!canAccessTab(tab)) {
      const roleLabel = Store.fromAppRole(getActiveUserRole());
      const metaBlocked = TAB_META[tab] || { title: tab };
      showToast(`Akses menu "${metaBlocked.title}" dibatasi untuk role ${roleLabel} (RJAB).`, 'warning');
      if (tab !== 'pos') {
        tab = 'pos';
      } else {
        return;
      }
    }
    activeTab = tab;
    const appShell = document.getElementById('appShell');
    if (appShell) appShell.classList.toggle('is-pos-active', tab === 'pos');
    document.querySelectorAll('.nav-item').forEach((btn) => {
      if (!btn.dataset?.tab) return;
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    syncKaryawanNavUi({ autoExpandIfActive: true });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      const isTarget = panel.id === `tab-${tab}` || (tab === 'stocklog' && panel.id === 'tab-history');
      panel.classList.toggle('active', isTarget);
    });
    const meta = TAB_META[tab] || TAB_META.pos;
    const titleEl = document.getElementById('pageTitle');
    titleEl.classList.toggle('is-brand-title', tab === 'pos');
    if (tab === 'pos') {
      titleEl.innerHTML = '<span class="brand-wordmark">WOLU WOLU</span> <span class="brand-pos-tag">POS</span>';
    } else {
      titleEl.textContent = meta.title;
    }
    document.getElementById('pageSubtitle').textContent = meta.subtitle;
    closeMobileSidebar();
    const floatingBarEl = document.getElementById('productsFloatingBar');
    if (floatingBarEl && tab !== 'products' && floatingBarEl.classList) {
      floatingBarEl.classList.remove('is-visible');
    }
    renderActiveTab();
    if (tab === 'pos' && !isPosPaymentOrProtectedFocus()) {
      focusNoScroll(document.getElementById('posSearchInput'));
    }
  }

  function getOpenShifts() {
    return (state.shifts || []).filter((s) => s && s.status === 'open');
  }

  function getActiveShift() {
    const openList = getOpenShifts();
    if (!openList.length) return null;
    const sess = state.activeCashierSession;
    if (sess) {
      if (sess.shiftId) {
        const byId = openList.find((s) => s.id === sess.shiftId);
        if (byId) return byId;
      }
      if (sess.cashierId) {
        const byCid = openList.find((s) => s.cashierId && s.cashierId === sess.cashierId);
        if (byCid) return byCid;
      }
      if (sess.cashierName) {
        const cleanSessName = sess.cashierName.trim().toLowerCase();
        const byName = openList.find((s) => String(s.cashierName || '').trim().toLowerCase() === cleanSessName);
        if (byName) return byName;
      }
    }
    return openList[openList.length - 1] || null;
  }

  function getOutgoingOpenShifts() {
    const openList = getOpenShifts();
    if (!openList.length) return [];
    const sess = state.activeCashierSession;
    if (!sess) return [];
    const sessName = String(sess.cashierName || '').trim().toLowerCase();
    return openList.filter((s) => {
      if (sess.shiftId && s.id === sess.shiftId) return false;
      if (sess.cashierId && s.cashierId && s.cashierId === sess.cashierId) return false;
      if (sessName && String(s.cashierName || '').trim().toLowerCase() === sessName) return false;
      return true;
    });
  }

  function findCashierByIdOrName({ cashierId = '', cashierName = '', username = '' } = {}) {
    const list = state.cashiers || [];
    if (cashierId) {
      const byId = list.find((c) => c && c.id === cashierId);
      if (byId) return byId;
    }
    const cleanUser = String(username || '').trim().replace(/^@+/, '').toLowerCase();
    if (cleanUser) {
      const byUser = list.find(
        (c) =>
          c &&
          (String(c.username || '').trim().toLowerCase() === cleanUser ||
            String(c.id || '').trim().toLowerCase() === cleanUser)
      );
      if (byUser) return byUser;
    }
    const cleanName = String(cashierName || '').trim().toLowerCase();
    if (cleanName) {
      const byName = list.find((c) => c && String(c.nama || '').trim().toLowerCase() === cleanName);
      if (byName) return byName;
    }
    return null;
  }

  function getSessionIdentityKey(sess) {
    if (!sess) return '';
    if (sess.cashierId) return `id:${sess.cashierId}`;
    const cleanName = String(sess.cashierName || '').trim().toLowerCase();
    return cleanName ? `name:${cleanName}` : '';
  }

  function isSameCashierSession(a, b) {
    if (!a || !b) return false;
    if (a.attendanceLogId && b.attendanceLogId && a.attendanceLogId === b.attendanceLogId) return true;
    const ka = getSessionIdentityKey(a);
    const kb = getSessionIdentityKey(b);
    return Boolean(ka && kb && ka === kb);
  }

  function getActiveCashierSessions() {
    const hasArray = Array.isArray(state.activeCashierSessions);
    const raw = hasArray ? state.activeCashierSessions : [];
    const list = [];
    const seen = new Set();
    const pushUnique = (s) => {
      if (!s || !s.cashierName) return;
      const key = getSessionIdentityKey(s);
      if (!key || seen.has(key)) return;
      seen.add(key);
      list.push(s);
    };
    raw.forEach(pushUnique);
    if (!hasArray && state.activeCashierSession) pushUnique(state.activeCashierSession);
    state.activeCashierSessions = list;
    return list;
  }

  function closeAllOverlaysForAuthTransition({ exceptModalId = '' } = {}) {
    pendingSupervisorAuth = null;
    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.modal-backdrop').forEach((m) => {
        if (m && m.id && m.id !== exceptModalId) {
          m.hidden = true;
        }
      });
    }
    const pop = document.getElementById('topbarProfilePopover');
    if (pop) pop.hidden = true;
    const statusPill = document.getElementById('onlineStatusPill');
    if (statusPill && typeof statusPill.setAttribute === 'function') {
      statusPill.setAttribute('aria-expanded', 'false');
    }
    closeMobileSidebar();
  }

  function isUserAuthenticated() {
    return getActiveCashierSessions().length > 0;
  }

  function setLoginErrorBanner(msg = '') {
    const errEl = document.getElementById('loginErrorBanner');
    if (!errEl) return;
    const clean = String(msg || '').trim();
    errEl.textContent = clean;
    errEl.hidden = !clean;
  }

  function setLoginPinVisibility(show) {
    const pinEl = document.getElementById('loginCashierPinInput');
    const btnEl = document.getElementById('btnToggleLoginPin');
    const isShown = Boolean(show);
    if (pinEl) pinEl.type = isShown ? 'text' : 'password';
    if (btnEl) {
      if (typeof btnEl.setAttribute === 'function') {
        btnEl.setAttribute('aria-pressed', isShown ? 'true' : 'false');
        btnEl.setAttribute('aria-label', isShown ? 'Sembunyikan Sandi' : 'Tampilkan Sandi');
      }
      const showIcon = typeof btnEl.querySelector === 'function' ? btnEl.querySelector('.auth-eye-icon-show') : null;
      const hideIcon = typeof btnEl.querySelector === 'function' ? btnEl.querySelector('.auth-eye-icon-hide') : null;
      if (showIcon) showIcon.hidden = isShown;
      if (hideIcon) hideIcon.hidden = !isShown;
      if (!showIcon && !hideIcon) {
        btnEl.textContent = isShown ? 'Sembunyikan' : 'Tampilkan';
        btnEl.innerHTML = uiIconHtml(isShown ? 'eye-off' : 'eye', { size: 16 });
      }
    }
  }

  function syncAuthGateUi({ focusPin = false } = {}) {
    const authed = isUserAuthenticated();
    const appShell = document.getElementById('appShell');
    const loginModal = document.getElementById('cashierLoginModal');
    const backBtn = document.getElementById('btnLoginBackToApp');
    const closeBtn = document.getElementById('btnCloseLoginModal');
    const footerBackBtn = document.getElementById('btnLoginFooterBack');
    const sidebarLogoutBtn = document.getElementById('btnSidebarLogout');

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.toggle('is-auth-locked', !authed);
    }
    if (appShell) appShell.hidden = !authed;
    if (backBtn) backBtn.hidden = !authed;
    if (closeBtn) closeBtn.hidden = !authed;
    if (footerBackBtn) footerBackBtn.hidden = !authed;
    if (sidebarLogoutBtn) sidebarLogoutBtn.hidden = !authed;

    if (!authed) {
      stopSecuritySessionWatchers();
      closeAllOverlaysForAuthTransition({ exceptModalId: 'cashierLoginModal' });
      setLoginErrorBanner('');
      renderLoginSecurityNotice();
      loginRoleFilter = 'ALL';
      const activeCashiers = (state.cashiers || []).filter((c) => c && c.status === 'Aktif');
      if (activeCashiers.length) {
        renderLoginRoleAccounts({ ignoreExistingSelect: true });
        const unameEl = document.getElementById('loginUsernameInput');
        if (unameEl) unameEl.value = '';
        const pinEl = document.getElementById('loginCashierPinInput');
        if (pinEl) pinEl.value = '';
        setLoginPinVisibility(false);
      }
      if (loginModal) {
        loginModal.hidden = false;
        syncBodyModalLock();
      }
      if (focusPin) {
        const unameEl = document.getElementById('loginUsernameInput');
        focusNoScroll(unameEl || document.getElementById('loginCashierPinInput'));
      }
    } else {
      securityGuard.pendingLockNotice = null;
      renderLoginSecurityNotice();
      updateSessionSentinelFromState();
      if (loginModal && !loginModal.hidden) {
        syncBodyModalLock();
      }
    }
  }

  function performDirectLogout() {
    const sessions = getActiveCashierSessions().slice();
    const nowDate = new Date();
    const loggedOutNames = [];
    sessions.forEach((sess) => {
      if (!sess) return;
      const res = performCashierClockOut({
        attendanceLogId: sess.attendanceLogId || '',
        cashierId: sess.cashierId || '',
        cashierName: sess.cashierName || '',
        shiftId: sess.shiftId || '',
        shiftType: sess.shiftType || '',
        nowDate,
        earlyLeaveReason: '',
        note: 'Logout via sidebar',
        logoutSession: true,
        allowEmptyEarlyReason: true,
      });
      if (res?.ok && sess.cashierName) {
        loggedOutNames.push(sess.cashierName);
      }
    });
    state.activeCashierSessions = [];
    state.activeCashierSession = null;
    syncPrimaryActiveSession(null, { clearAuthSettings: true });
    if (typeof Store.clearEphemeralSession === 'function') Store.clearEphemeralSession();
    if (typeof Store.clearSessionSentinel === 'function') Store.clearSessionSentinel();
    if (typeof Store.clearPosReloadCart === 'function') Store.clearPosReloadCart();
    stopSecuritySessionWatchers();
    securityGuard.pendingLockNotice = null;
    selectedPosHistoryTxId = null;
    posTxEditDraft = null;
    cashierSubView = 'master';
    employeeSubView = 'roster';
    isKaryawanNavExpanded = false;
    isStokNavExpanded = false;
    isOrderNavExpanded = false;
    opnameScopeIds = null;
    selectedRosterCell = null;
    clearPrivateViewsDom();
    closeAllOverlaysForAuthTransition({ exceptModalId: 'cashierLoginModal' });
    persist();
    resetActiveTabToPosWithoutRender();
    renderGlobalBadges(getEnrichedProducts());
    syncAuthGateUi({ focusPin: true });
    const who = loggedOutNames.length ? ` (${loggedOutNames.join(', ')})` : '';
    showToast(`Logout berhasil${who}. Silakan login kembali untuk masuk ke sistem.`);
  }

  function syncPrimaryActiveSession(preferredSession = null, { clearAuthSettings = false } = {}) {
    const sessions = getActiveCashierSessions();
    if (!sessions.length) {
      state.activeCashierSession = null;
      if (clearAuthSettings) {
        state.settings.activeCashierId = '';
        state.settings.activeUsername = '';
        state.settings.activeJabatan = 'Belum Login';
        state.settings.activeRole = 'cashier';
      }
      return null;
    }
    let primary = null;
    if (preferredSession) {
      primary = sessions.find((s) => isSameCashierSession(s, preferredSession)) || null;
    }
    if (!primary && state.activeCashierSession) {
      primary = sessions.find((s) => isSameCashierSession(s, state.activeCashierSession)) || null;
    }
    if (!primary) {
      primary = sessions[sessions.length - 1] || null;
    }
    state.activeCashierSession = primary;
    if (primary) {
      state.settings.cashierName = primary.cashierName;
      state.settings.activeCashierId = primary.cashierId || '';
      state.settings.activeUsername = primary.username || Store.sanitizeUsername(primary.cashierName);
      state.settings.activeJabatan = primary.jabatan || Store.getDefaultJabatanByRole(primary.role, primary.shiftType);
      state.settings.activeRole = Store.toAppRole(primary.role);
    }
    return primary;
  }

  function formatShiftCodeShort(shiftType) {
    const norm = Store.normalizeShiftType(shiftType);
    if (norm === 'Shift 1') return 'S1';
    if (norm === 'Shift 2') return 'S2';
    return 'Flk';
  }

  function getActiveCashierName() {
    if (state.activeCashierSession?.cashierName) {
      return state.activeCashierSession.cashierName;
    }
    const sessions = getActiveCashierSessions();
    if (sessions.length) {
      return sessions[sessions.length - 1].cashierName;
    }
    const activeShift = getActiveShift();
    return activeShift?.cashierName || state.settings?.cashierName || state.settings?.defaultOfficer || 'Kasir';
  }

  function formatShiftTimeShort(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }

  function formatShiftDateTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
  }

  function computeShiftSummary(shift) {
    const openingCash = Math.max(0, Number(shift?.openingCash) || 0);
    if (!shift) {
      return {
        openingCash: 0,
        txCount: 0,
        cashSalesTotal: 0,
        nonCashSalesTotal: 0,
        cashExpenseTotal: 0,
        totalSales: 0,
        expectedCash: 0,
      };
    }
    const txs = (state.transactions || []).filter((t) => {
      if (!t || t.status === 'VOID' || t.shiftId === 'NONE') return false;
      if (t.shiftId) return t.shiftId === shift.id;
      const ts = String(t.timestamp || '');
      if (shift.openedAt && ts < shift.openedAt) return false;
      if (shift.closedAt && ts > shift.closedAt) return false;
      return true;
    });
    let cashSalesTotal = 0;
    let nonCashSalesTotal = 0;
    txs.forEach((t) => {
      const method = String(t.paymentMethod || 'TUNAI').trim().toUpperCase();
      const isCredit = Boolean(t.isCredit) || method === 'TEMPO';
      if (isCredit) {
        const dp = Math.max(0, Number(t.downPaymentAmount) || 0);
        if (dp > 0) {
          const dpMethod = String(t.downPaymentMethod || 'TUNAI').trim().toUpperCase();
          if (dpMethod === 'TUNAI' || dpMethod === 'CASH') cashSalesTotal += dp;
          else nonCashSalesTotal += dp;
        }
        return;
      }
      const amt = Number(t.grandTotal) || 0;
      if (method === 'TUNAI' || method === 'CASH') {
        cashSalesTotal += amt;
      } else {
        nonCashSalesTotal += amt;
      }
    });

    (state.transactions || []).forEach((t) => {
      if (!t || t.status === 'VOID' || !Array.isArray(t.settlementLogs)) return;
      t.settlementLogs.forEach((log) => {
        if (!log || log.shiftId !== shift.id) return;
        const payments = Array.isArray(log.payments) && log.payments.length
          ? log.payments
          : [{ method: 'TUNAI', amount: Number(log.amount) || 0 }];
        payments.forEach((p) => {
          const amt = Math.max(0, Number(p?.amount) || 0);
          if (amt <= 0) return;
          const m = String(p?.method || 'TUNAI').trim().toUpperCase();
          if (m === 'TUNAI' || m === 'CASH') cashSalesTotal += amt;
          else nonCashSalesTotal += amt;
        });
      });
    });
    const expenseCashOutTotal = (state.expenses || []).reduce((sum, exp) => {
      if (!exp || exp.fundingSource !== 'POS_DRAWER') return sum;
      if (exp.shiftId !== shift.id) return sum;
      return sum + (Math.max(0, Number(exp.amount) || 0));
    }, 0);
    const purchaseDrawerOutTotal = (state.purchases || []).reduce((sum, pur) => {
      if (!pur) return sum;
      let sub = 0;
      if (pur.paymentType === 'TEMPO' && pur.downPaymentFundingSource === 'POS_DRAWER' && pur.downPaymentShiftId === shift.id) {
        sub += Math.max(0, Number(pur.downPaymentAmount) || 0);
      }
      if (Array.isArray(pur.paymentLogs)) {
        pur.paymentLogs.forEach((log) => {
          if (log && log.fundingSource === 'POS_DRAWER' && log.shiftId === shift.id) {
            sub += Math.max(0, Number(log.amount) || 0);
          }
        });
      }
      return sum + sub;
    }, 0);
    const cashExpenseTotal = Planner.roundCurrency(expenseCashOutTotal + purchaseDrawerOutTotal);
    const totalSales = Planner.roundCurrency(cashSalesTotal + nonCashSalesTotal);
    const expectedCash = Planner.roundCurrency(openingCash + cashSalesTotal - cashExpenseTotal);
    return {
      openingCash,
      txCount: txs.length,
      cashSalesTotal: Planner.roundCurrency(cashSalesTotal),
      nonCashSalesTotal: Planner.roundCurrency(nonCashSalesTotal),
      cashExpenseTotal: Planner.roundCurrency(cashExpenseTotal),
      totalSales,
      expectedCash,
    };
  }

  function recomputeClosedShiftCash(shiftId) {
    if (!shiftId) return;
    const shift = (state.shifts || []).find((s) => s && s.id === shiftId);
    if (!shift) return;
    const sum = computeShiftSummary(shift);
    shift.cashExpenseTotal = sum.cashExpenseTotal;
    shift.expectedCash = sum.expectedCash;
    if (shift.status === 'closed' && shift.closingCashActual !== null && shift.closingCashActual !== undefined) {
      shift.variance = Planner.roundCurrency((Number(shift.closingCashActual) || 0) - sum.expectedCash);
      if (shift.variance === 0 && shift.approvalStatus === 'pending_review') {
        shift.approvalStatus = 'not_required';
      } else if (shift.variance !== 0 && shift.approvalStatus === 'not_required') {
        shift.approvalStatus = 'pending_review';
      }
    }
  }

  function renderShiftStatusBanner() {
    const activeShift = getActiveShift();
    const sessions = getActiveCashierSessions();
    const sess = state.activeCashierSession || sessions[sessions.length - 1] || null;
    const outgoingSessions = sess ? sessions.filter((s) => !isSameCashierSession(s, sess)) : [];
    const outgoing = getOutgoingOpenShifts();
    const pillEl = document.getElementById('posShiftStatusPill');
    const actionBtn = document.getElementById('btnPosShiftAction');
    const operBtn = document.getElementById('btnPosOperShift');
    const historyBtn = document.getElementById('btnHistoryShiftAction');
    const sessionPill = document.getElementById('onlineStatusPill');
    const cashierNameEl = document.getElementById('topbarCashierName');
    const shiftMetaEl = document.getElementById('topbarCashierShiftMeta');
    const authBtn = document.getElementById('btnCashierAuthAction');
    const outgoingLogoutBtn = document.getElementById('btnOutgoingCashierLogout');
    const handoverPill = document.getElementById('topbarHandoverPill');

    const popoverCashierEl = document.getElementById('popoverCashierSummary');
    const popoverUserDetailEl = document.getElementById('popoverUserDetail');
    const popoverShiftEl = document.getElementById('popoverShiftSummary');
    const popoverPermEl = document.getElementById('popoverPermSummary');
    const popoverLogoutBtn = document.getElementById('btnPopoverLogout');
    const jabatanChipEl = document.getElementById('topbarJabatanChip');
    const actor = getActiveUserActor();

    if (sessionPill) {
      sessionPill.classList.toggle('is-logged-in', sessions.length > 0);
    }
    if (jabatanChipEl) {
      const cleanJabatan =
        actor.role === 'Owner' && (!actor.jabatan || actor.jabatan === 'Owner Toko')
          ? 'Owner'
          : actor.jabatan || actor.role;
      jabatanChipEl.textContent = sessions.length > 0 ? cleanJabatan : (actor.appRole !== 'cashier' ? cleanJabatan : 'Belum Login');
    }
    if (cashierNameEl) {
      if (sessions.length > 1) {
        cashierNameEl.textContent = `${sessions.length} Aktif: ${sessions
          .map((s) => `${s.cashierName} (${formatShiftCodeShort(s.shiftType)})`)
          .join(' & ')}`;
      } else if (sess) {
        cashierNameEl.textContent = sess.cashierName;
      } else if (activeShift) {
        cashierNameEl.textContent = activeShift.cashierName;
      } else {
        cashierNameEl.textContent = actor.appRole !== 'cashier' ? `Mode ${actor.role}` : 'Belum Login';
      }
    }
    if (shiftMetaEl) {
      if (sessions.length > 1) {
        shiftMetaEl.hidden = false;
        shiftMetaEl.textContent = activeShift
          ? `• ${activeShift.shiftType || 'Shift Aktif'}`
          : `• ${sess?.shiftType || 'Shift Aktif'}`;
      } else if (sess) {
        shiftMetaEl.hidden = false;
        shiftMetaEl.textContent = activeShift
          ? `• ${activeShift.shiftType || sess.shiftType || 'Shift'}`
          : `• ${sess.shiftType || 'Shift Belum Dibuka'}`;
      } else if (activeShift) {
        shiftMetaEl.hidden = false;
        shiftMetaEl.textContent = `• ${activeShift.shiftType || 'Shift Aktif'}`;
      } else {
        shiftMetaEl.hidden = false;
        shiftMetaEl.textContent = '• Shift Belum Dibuka';
      }
    }
    if (popoverCashierEl) {
      popoverCashierEl.textContent =
        sessions.length > 1
          ? `${sessions.length} Kasir Aktif: ${sessions.map((s) => `${s.cashierName} (${formatShiftCodeShort(s.shiftType)})`).join(' & ')}`
          : sess
            ? `${sess.cashierName} (${sess.role || 'Kasir'}) • Masuk ${sess.clockInLocalTime}`
            : `Belum Login (${actor.appRole !== 'cashier' ? `Mode ${actor.role}` : 'Tampilan Awal'})`;
    }
    if (popoverUserDetailEl) {
      const unamePart = sess && actor.username ? `@${actor.username}` : 'Sesi Publik';
      const jabPart = sessions.length > 0 ? actor.jabatan : 'Belum Login';
      popoverUserDetailEl.textContent = `${unamePart} • Role: ${actor.role} • Jabatan: ${jabPart}`;
    }
    if (popoverShiftEl) {
      popoverShiftEl.textContent = activeShift
        ? `Shift Aktif: ${activeShift.cashierName} • ${activeShift.shiftType || 'Shift'} • Sejak ${formatShiftTimeShort(activeShift.openedAt)}`
        : 'Shift Belum Dibuka';
    }
    if (popoverPermEl) {
      const perms = getEffectivePermissions();
      const allowedList = (Store.RJAB_PERMISSION_CATALOG || []).filter((p) => perms[p.key]);
      popoverPermEl.textContent = `Hak Akses Aktif: ${allowedList.length}/${(Store.RJAB_PERMISSION_CATALOG || []).length} izin (${actor.role})`;
    }
    if (popoverLogoutBtn) {
      popoverLogoutBtn.hidden = sessions.length === 0;
    }
    function setBtnLabelAndSvg(btnEl, labelText, activeSvgSel = '', inactiveSvgSel = '') {
      if (!btnEl) return;
      const lbl = typeof btnEl.querySelector === 'function' ? btnEl.querySelector('.btn-label') : null;
      if (lbl) lbl.textContent = labelText;
      else btnEl.textContent = labelText;
      if (activeSvgSel && typeof btnEl.querySelector === 'function') {
        const aEl = btnEl.querySelector(activeSvgSel);
        if (aEl) aEl.hidden = false;
      }
      if (inactiveSvgSel && typeof btnEl.querySelector === 'function') {
        const iEl = btnEl.querySelector(inactiveSvgSel);
        if (iEl) iEl.hidden = true;
      }
    }

    if (outgoingLogoutBtn) {
      if (outgoingSessions.length > 0) {
        const outSess = outgoingSessions[0];
        outgoingLogoutBtn.hidden = false;
        outgoingLogoutBtn.dataset.cashierId = outSess.cashierId || '';
        outgoingLogoutBtn.dataset.cashierName = outSess.cashierName || '';
        setBtnLabelAndSvg(outgoingLogoutBtn, `Logout ${outSess.cashierName} (${formatShiftCodeShort(outSess.shiftType)})`);
        outgoingLogoutBtn.title = `Logout & catat Absen Keluar ${outSess.cashierName} (${outSess.shiftType})`;
      } else {
        outgoingLogoutBtn.hidden = true;
        outgoingLogoutBtn.dataset.cashierId = '';
        outgoingLogoutBtn.dataset.cashierName = '';
      }
    }
    if (authBtn) {
      if (sess) {
        authBtn.classList.add('is-logged-in');
        setBtnLabelAndSvg(authBtn, sessions.length > 1 ? `Logout ${sess.cashierName}` : 'Logout', '.auth-svg-logout', '.auth-svg-login');
        authBtn.title = `Logout ${sess.cashierName} (${sess.shiftType}) & catat jam absen keluar`;
      } else {
        authBtn.classList.remove('is-logged-in');
        setBtnLabelAndSvg(authBtn, 'Login', '.auth-svg-login', '.auth-svg-logout');
        authBtn.title = 'Login Kasir (Absen Masuk) atau Oper Shift';
      }
    }
    if (operBtn) {
      operBtn.hidden = (!sess && !activeShift) || sessions.length >= 2;
      setBtnLabelAndSvg(operBtn, 'Oper');
    }
    if (handoverPill) {
      if (outgoing.length > 0) {
        const out = outgoing[0];
        const winCfg = Store.getShiftWindowConfig(out.shiftType || 'Shift 1');
        handoverPill.hidden = false;
        handoverPill.dataset.shiftId = out.id;
        handoverPill.textContent = `Rekap ${out.shiftType || 'Shift'} (${out.cashierName}) • Batas ${winCfg.endStr}`;
      } else {
        handoverPill.hidden = true;
        handoverPill.dataset.shiftId = '';
        handoverPill.textContent = '';
      }
    }
    if (pillEl) {
      if (activeShift) {
        pillEl.className = 'status-pill shift-status-pill topbar-unified-status is-shift-open';
      } else {
        pillEl.className = 'status-pill shift-status-pill topbar-unified-status is-shift-closed';
      }
    }
    if (actionBtn) {
      if (activeShift) {
        const isOwnOrNoSess =
          !sess ||
          (activeShift.cashierId && sess.cashierId && activeShift.cashierId === sess.cashierId) ||
          String(activeShift.cashierName || '').trim().toLowerCase() === String(sess.cashierName || '').trim().toLowerCase();
        if (!isOwnOrNoSess && Store.isHandoverWindow(new Date())) {
          actionBtn.className = 'btn btn-outline btn-shift-toggle is-shift-closed';
          setBtnLabelAndSvg(actionBtn, `Buka ${sess.shiftType || 'Shift'}`, '.shift-svg-unlock', '.shift-svg-lock');
          actionBtn.title = `Buka laci shift untuk ${sess.cashierName} (rekap shift ${activeShift.cashierName} tetap berjalan)`;
        } else {
          actionBtn.className = 'btn btn-outline btn-shift-toggle is-shift-open';
          setBtnLabelAndSvg(actionBtn, 'Tutup Shift', '.shift-svg-lock', '.shift-svg-unlock');
          actionBtn.title = `Tutup shift ${activeShift.cashierName} & rekonsiliasi laci kas`;
        }
      } else {
        actionBtn.className = 'btn btn-outline btn-shift-toggle is-shift-closed';
        setBtnLabelAndSvg(actionBtn, 'Buka Shift', '.shift-svg-unlock', '.shift-svg-lock');
        actionBtn.title = 'Mulai shift kasir & catat modal awal laci kas';
      }
    }
    if (historyBtn) {
      const hLbl = activeShift ? 'Tutup Shift Aktif' : 'Buka Shift Baru';
      historyBtn.textContent = hLbl;
      historyBtn.innerHTML = `${uiIconHtml(activeShift ? 'lock' : 'unlock', { size: 15 })}<span>${hLbl}</span>`;
    }
  }

  const TAB_PERMISSION_MAP = {
    pos: ['pos_sell'],
    dashboard: ['fin_view_reports'],
    cashiers: [],
    employees: [],
    products: ['inv_view_products'],
    opname: ['inv_opname_input', 'inv_opname_approve'],
    lowstock: ['inv_view_products'],
    planner: ['inv_planner_po'],
    po: ['inv_planner_po', 'inv_receive_purchase'],
    purchases: ['inv_receive_purchase'],
    receivables: ['fin_receivables'],
    finance: ['fin_view_reports'],
    history: ['fin_history_audit'],
    stocklog: ['inv_view_products', 'inv_opname_input', 'inv_opname_approve', 'fin_history_audit'],
    suppliers: ['master_customers_suppliers'],
    customers: ['master_customers_suppliers'],
    settings: ['sys_settings_rjab'],
  };

  function getActiveUserRole() {
    const r = String(state.settings?.activeRole || 'cashier').trim().toLowerCase();
    return ['cashier', 'admin', 'owner'].includes(r) ? r : 'cashier';
  }

  function isAdminOrOwnerRole() {
    const role = getActiveUserRole();
    return role === 'admin' || role === 'owner';
  }

  function getActiveUserActor() {
    const sess = state.activeCashierSession;
    const appRole = getActiveUserRole();
    const roleLabel = Store.fromAppRole(appRole);
    const matched = sess
      ? findCashierByIdOrName({ cashierId: sess.cashierId, cashierName: sess.cashierName, username: sess.username })
      : findCashierByIdOrName({ cashierId: state.settings?.activeCashierId, cashierName: state.settings?.cashierName });
    const name = sess?.cashierName || state.settings?.cashierName || state.settings?.defaultOfficer || roleLabel;
    const username =
      sess?.username ||
      (matched && Store.toAppRole(matched.role) === appRole ? matched.username : '') ||
      state.settings?.activeUsername ||
      Store.sanitizeUsername(name);
    const jabatan =
      sess?.jabatan ||
      (matched && Store.toAppRole(matched.role) === appRole ? matched.jabatan : '') ||
      state.settings?.activeJabatan ||
      Store.getDefaultJabatanByRole(roleLabel, sess?.shiftType || 'Fleksibel');
    return {
      id: sess?.cashierId || (matched && Store.toAppRole(matched.role) === appRole ? matched.id : ''),
      username,
      name,
      role: roleLabel,
      appRole,
      jabatan,
      shiftType: sess?.shiftType || '',
    };
  }

  function getEffectivePermissions() {
    const appRole = getActiveUserRole();
    const rjab = Store.normalizeRjabSettings(state.rjabSettings);
    const sess = state.activeCashierSession;
    if (sess) {
      const matched = findCashierByIdOrName({ cashierId: sess.cashierId, cashierName: sess.cashierName });
      if (matched && Store.toAppRole(matched.role) === appRole) {
        return Store.resolveUserRjabPermissions(matched, rjab);
      }
    }
    return Store.resolveUserRjabPermissions(appRole, rjab);
  }

  function hasPermission(permKey) {
    const rjab = Store.normalizeRjabSettings(state.rjabSettings);
    if (!rjab.enforceRoleAccess) return true;
    const perms = getEffectivePermissions();
    return Boolean(perms[permKey]);
  }

  function canAccessTab(tab) {
    const reqs = TAB_PERMISSION_MAP[tab];
    if (!reqs || !reqs.length) return true;
    const rjab = Store.normalizeRjabSettings(state.rjabSettings);
    if (!rjab.enforceRoleAccess) return true;
    const perms = getEffectivePermissions();
    return reqs.some((k) => Boolean(perms[k]));
  }

  function getPermissionMeta(permKey) {
    return (Store.RJAB_PERMISSION_CATALOG || []).find((p) => p.key === permKey) || { key: permKey, label: permKey, module: 'Sistem' };
  }

  function recordAuditLog({
    module = 'SISTEM',
    action = 'ACTIVITY',
    refNo = '',
    summary = '',
    reason = '',
    shiftId = '',
    shiftNo = '',
    shiftType = '',
    actorOverride = null,
    timestamp = '',
    authorizedBy = null,
  } = {}) {
    state.auditLogs = Array.isArray(state.auditLogs) ? state.auditLogs : [];
    const actor = actorOverride || getActiveUserActor();
    const entry = Store.normalizeAuditLogRecord({
      id: Store.uid('aud'),
      timestamp: timestamp || new Date().toISOString(),
      module,
      action,
      refNo,
      summary,
      reason,
      shiftId,
      shiftNo,
      shiftType,
      actorId: actor.id,
      actorUsername: actor.username,
      actorName: actor.name,
      actorRole: actor.role,
      actorJabatan: actor.jabatan,
      authorizedById: authorizedBy?.id || '',
      authorizedByName: authorizedBy?.nama || authorizedBy?.name || '',
      authorizedByRole: authorizedBy?.role || '',
    });
    if (entry) {
      state.auditLogs.push(entry);
      if (state.auditLogs.length > 800) {
        state.auditLogs = state.auditLogs.slice(-800);
      }
    }
    return entry;
  }

  function openSupervisorAuthModal({ permKey, actionLabel, onAuthorized }) {
    const rjab = Store.normalizeRjabSettings(state.rjabSettings);
    const eligibleAccounts = (state.cashiers || []).filter((c) => {
      if (!c || c.status !== 'Aktif') return false;
      const appRole = Store.toAppRole(c.role);
      if (appRole !== 'owner' && appRole !== 'admin') return false;
      if (!permKey) return true;
      return Boolean(Store.resolveUserRjabPermissions(c, rjab)[permKey]);
    });
    const permMeta = getPermissionMeta(permKey);
    const descEl = document.getElementById('supAuthActionDesc');
    if (descEl) {
      descEl.textContent = `${actionLabel || permMeta.label} dibatasi untuk role ${Store.fromAppRole(getActiveUserRole())}.`;
    }
    const badgeEl = document.getElementById('supAuthPermBadge');
    if (badgeEl) {
      badgeEl.textContent = `Izin diperlukan: ${permMeta.label} (${permMeta.module})`;
    }
    const accSel = document.getElementById('supAuthAccountSelect');
    if (accSel) {
      if (eligibleAccounts.length) {
        accSel.innerHTML = eligibleAccounts
          .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nama)} (${escapeHtml(c.role)} • ${escapeHtml(c.jabatan || c.role)})</option>`)
          .join('');
      } else {
        accSel.innerHTML = '<option value="">Tidak ada akun Admin/Owner berwenang</option>';
      }
    }
    const pinEl = document.getElementById('supAuthPinInput');
    if (pinEl) pinEl.value = '';
    const reasonEl = document.getElementById('supAuthReasonInput');
    if (reasonEl) reasonEl.value = '';
    pendingSupervisorAuth = { permKey, actionLabel: actionLabel || permMeta.label, onAuthorized };
    openModal('supervisorAuthModal');
    if (pinEl) focusNoScroll(pinEl);
  }

  function guardPermission(permKey, actionLabel, callback) {
    if (hasPermission(permKey)) {
      return callback(null);
    }
    openSupervisorAuthModal({
      permKey,
      actionLabel,
      onAuthorized: (authorizer, reason) => callback(authorizer, reason),
    });
    return false;
  }

  function applyRjabAccessControls() {
    const canManageRjab = hasPermission('sys_settings_rjab');
    const canManageItems = hasPermission('inv_manage_items');
    const canApproveOpname = hasPermission('inv_opname_approve');
    const canEditVoidPos = hasPermission('pos_edit_void');
    const canManageShift = hasPermission('pos_shift_manage');
    const canHoldCancel = hasPermission('pos_hold_cancel');
    const canQuickSale = hasPermission('pos_quick_sale');
    const canSpecialDisc = hasPermission('pos_special_discount');
    const canCreatePo = hasPermission('inv_planner_po');
    const canReceivePurchase = hasPermission('inv_receive_purchase');
    const canManageCustSup = hasPermission('master_customers_suppliers');

    [...document.querySelectorAll('.nav-item'), ...document.querySelectorAll('.nav-subitem')].forEach((btn) => {
      const tab = btn.dataset?.tab;
      if (!tab) return;
      const allowed = canAccessTab(tab);
      if (btn.classList) btn.classList.toggle('is-rjab-restricted', !allowed);
      btn.hidden = !allowed;
    });
    const karyawanGroupEl = document.getElementById('navKaryawanGroup');
    if (karyawanGroupEl) {
      const canSeeKaryawanGroup = canAccessTab('employees') || canAccessTab('cashiers');
      if (karyawanGroupEl.classList) karyawanGroupEl.classList.toggle('is-rjab-restricted', !canSeeKaryawanGroup);
      karyawanGroupEl.hidden = !canSeeKaryawanGroup;
    }
    const stokGroupEl = document.getElementById('navStokGroup');
    if (stokGroupEl) {
      const canSeeStokGroup = canAccessTab('lowstock') || canAccessTab('opname') || canAccessTab('stocklog');
      if (stokGroupEl.classList) stokGroupEl.classList.toggle('is-rjab-restricted', !canSeeStokGroup);
      stokGroupEl.hidden = !canSeeStokGroup;
    }
    const orderGroupEl = document.getElementById('navOrderGroup');
    if (orderGroupEl) {
      const canSeeOrderGroup = canAccessTab('planner') || canAccessTab('po');
      if (orderGroupEl.classList) orderGroupEl.classList.toggle('is-rjab-restricted', !canSeeOrderGroup);
      orderGroupEl.hidden = !canSeeOrderGroup;
    }

    const toggleElState = (id, allowed, lockedTitle = '') => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.tagName === 'BUTTON' || el.tagName === 'INPUT' || el.tagName === 'SELECT') {
        if (!allowed && lockedTitle) el.title = lockedTitle;
      }
      if (el.classList) el.classList.toggle('is-rjab-locked', !allowed);
    };

    toggleElState('btnAddProductTab', canManageItems, 'Perlu izin Kelola Item (Admin/Owner)');
    toggleElState('btnBulkDeleteProducts', canManageItems, 'Perlu izin Kelola Item (Admin/Owner)');
    toggleElState('btnFinalizeOpname', canApproveOpname, 'Finalisasi Opname memerlukan izin Approve Opname');
    toggleElState('btnPosHistoryEdit', canEditVoidPos, 'Edit transaksi memerlukan otorisasi Admin/Owner');
    toggleElState('btnPosHistoryVoid', canEditVoidPos, 'Void transaksi memerlukan otorisasi Admin/Owner');
    toggleElState('btnPosShiftAction', canManageShift, 'Manajemen Shift dibatasi oleh RJAB');
    toggleElState('btnPosOperShift', canManageShift, 'Oper Shift dibatasi oleh RJAB');
    toggleElState('btnPosHold', canHoldCancel, 'Hold transaksi dibatasi oleh RJAB');
    toggleElState('btnPosClear', canHoldCancel, 'Batal keranjang dibatasi oleh RJAB');
    toggleElState('btnQuickSale', canQuickSale, 'Barang keluar dibatasi oleh RJAB');
    toggleElState('btnAddCashier', canManageRjab, 'Pengelolaan akun khusus Owner (RJAB)');
    toggleElState('btnCreateBatchPo', canCreatePo, 'Pembuatan PO dibatasi oleh RJAB');

    const topRecBtn = document.getElementById('btnTopReceivables');
    if (topRecBtn) topRecBtn.hidden = !canAccessTab('receivables');
    const quickSaleBtn = document.getElementById('btnQuickSale');
    if (quickSaleBtn) quickSaleBtn.hidden = !canQuickSale;
    const posHistBtn = document.getElementById('btnPosHistory');
    if (posHistBtn) posHistBtn.hidden = !hasPermission('pos_sell');

    const orderDiscEl = document.getElementById('posOrderDiscountInput');
    if (orderDiscEl) {
      orderDiscEl.readOnly = !canSpecialDisc;
      orderDiscEl.title = canSpecialDisc ? 'Potongan nota manual (Rp)' : 'Potongan nota dibatasi untuk role ini (RJAB)';
    }

    const rjabTabNotice = document.getElementById('cashierMasterRoleNotice');
    if (rjabTabNotice) {
      if (canManageRjab) {
        rjabTabNotice.className = 'shift-role-notice is-unlocked';
        rjabTabNotice.innerHTML = `${uiIconHtml('unlock', { size: 15, cls: 'ui-icon-success' })}<span>Mode <strong>${escapeHtml(getActiveUserActor().role)}</strong> aktif — Anda dapat mengelola akun, jabatan, status aktif, dan izin khusus RJAB.</span>`;
      } else {
        rjabTabNotice.className = 'shift-role-notice is-locked';
        rjabTabNotice.innerHTML = `${uiIconHtml('lock', { size: 15 })}<span>Pengelolaan akun &amp; izin RJAB dikontrol oleh <strong>Owner</strong>. Anda tetap dapat melakukan Login / Absen &amp; melihat log.</span>`;
      }
    }
    const rjabMatrixNotice = document.getElementById('rjabOwnerNotice');
    if (rjabMatrixNotice) {
      if (canManageRjab) {
        rjabMatrixNotice.className = 'shift-role-notice is-unlocked';
        rjabMatrixNotice.innerHTML = `${uiIconHtml('unlock', { size: 15, cls: 'ui-icon-success' })}<span>Mode <strong>Owner</strong> aktif — Centang atau hapus centang izin pada matriks di bawah untuk mengatur batasan per role.</span>`;
      } else {
        rjabMatrixNotice.className = 'shift-role-notice is-locked';
        rjabMatrixNotice.innerHTML = `${uiIconHtml('lock', { size: 15 })}<span>Perubahan Matriks Hak Akses RJAB hanya dapat dilakukan oleh Role <strong>Owner</strong>.</span>`;
      }
    }
    const addCashierBtn = document.getElementById('btnAddCashier');
    if (addCashierBtn) addCashierBtn.disabled = !canManageRjab;
    const resetRjabBtn = document.getElementById('btnResetRjabDefaults');
    if (resetRjabBtn) resetRjabBtn.disabled = !canManageRjab;
    const enforceCheckEl = document.getElementById('rjabEnforceAccessCheck');
    if (enforceCheckEl) enforceCheckEl.disabled = !canManageRjab;

    const addSupBtn = document.getElementById('btnAddSupplier');
    if (addSupBtn) addSupBtn.disabled = !canManageCustSup;
    const addCustBtn = document.getElementById('btnAddCustomer');
    if (addCustBtn) addCustBtn.disabled = !canManageCustSup;
    const addPurBtn = document.getElementById('btnAddPurchase');
    if (addPurBtn) addPurBtn.disabled = !canReceivePurchase;
  }

  function syncRoleSelectorUi() {
    const role = getActiveUserRole();
    const roleSel = document.getElementById('activeRoleSelect');
    const roleChip = document.getElementById('topbarRoleChip');
    const labelMap = { cashier: 'Kasir', admin: 'Admin', owner: 'Owner' };
    if (roleSel && roleSel.value !== role) roleSel.value = role;
    if (roleChip) {
      roleChip.hidden = true;
      roleChip.textContent = `${labelMap[role] || 'Kasir'} ▾`;
      if (roleChip.classList) {
        roleChip.classList.toggle('is-privileged', role === 'admin' || role === 'owner');
      }
    }
  }

  function renderGlobalBadges(enriched) {
    document.getElementById('sidebarStoreName').textContent =
      state.settings.storeName || 'WOLU WOLU POS';
    document.getElementById('topbarCashierName').textContent = getActiveCashierName();
    syncRoleSelectorUi();
    renderShiftStatusBanner();
    applyRjabAccessControls();

    const restockCount = enriched.filter(
      (p) => p.metrics.status === 'CRITICAL' || p.metrics.status === 'REORDER'
    ).length;
    const restockBadge = document.getElementById('navRestockBadge');
    restockBadge.textContent = restockCount;
    restockBadge.hidden = restockCount === 0;

    const openPoCount = (state.purchaseOrders || []).filter((po) => po.status === 'PENDING' || po.status === 'PARTIAL').length;
    const poBadge = document.getElementById('navPendingPoBadge');
    if (poBadge) {
      poBadge.textContent = openPoCount;
      poBadge.hidden = openPoCount === 0;
    }

    const lowWatchList = getLowStockWatchList(enriched);
    const lowOutCount = lowWatchList.filter((p) => p.metrics.lowStockAlertLevel === 'OUT_OF_STOCK').length;
    const lowBadge = document.getElementById('navLowStockBadge');
    if (lowBadge) {
      lowBadge.textContent = String(lowWatchList.length);
      lowBadge.hidden = lowWatchList.length === 0;
      lowBadge.classList.toggle('danger', lowOutCount > 0);
      lowBadge.title = `${lowOutCount} habis \u2022 ${lowWatchList.length - lowOutCount} menipis / mendekati ROP`;
    }

    const openShortCount = getOpenShortageLogs().length;
    const shortBadge = document.getElementById('navShortageBadge');
    if (shortBadge) {
      shortBadge.textContent = String(openShortCount);
      shortBadge.hidden = openShortCount === 0;
    }
    const shortPill = document.getElementById('topbarShortagePill');
    if (shortPill) {
      shortPill.hidden = openShortCount === 0;
      shortPill.innerHTML = `${uiIconHtml('alert-triangle', { size: 14 })}<span>${openShortCount} item PO tidak datang</span>`;
    }

    const todayIsoStr = Store.todayIso();
    const creditTxs = (state.transactions || []).filter((t) => t && (t.isCredit || String(t.paymentMethod || '').toUpperCase() === 'TEMPO'));
    const unpaidCredit = creditTxs.filter((t) => (Number(t.remainingBalance) || 0) > 0.005);
    const overdueCredit = unpaidCredit.filter((t) => t.dueDate && String(t.dueDate) < todayIsoStr);
    const navRecBadge = document.getElementById('navReceivablesBadge');
    if (navRecBadge) {
      navRecBadge.textContent = String(unpaidCredit.length);
      navRecBadge.hidden = unpaidCredit.length === 0;
      navRecBadge.classList.toggle('danger', overdueCredit.length > 0);
    }
    const topRecBadge = document.getElementById('topReceivablesBadge');
    if (topRecBadge) {
      topRecBadge.textContent = String(unpaidCredit.length);
      topRecBadge.hidden = unpaidCredit.length === 0;
      topRecBadge.className = `badge ${overdueCredit.length > 0 ? 'badge-critical' : 'badge-reorder'}`;
    }
    const topRecBtn = document.getElementById('btnTopReceivables');
    if (topRecBtn) {
      topRecBtn.title = overdueCredit.length > 0
        ? `${overdueCredit.length} piutang jatuh tempo terlewati (${unpaidCredit.length} total aktif)`
        : unpaidCredit.length > 0
          ? `${unpaidCredit.length} nota tempo belum lunas`
          : 'Buka Daftar Piutang / Nota Tempo';
    }

    const heldCount = (state.heldTransactions || []).length;
    const holdBadge = document.getElementById('navPosHoldBadge');
    holdBadge.textContent = heldCount;
    holdBadge.hidden = heldCount === 0;
    const posHeldSpan = document.getElementById('posHeldCount');
    if (posHeldSpan) posHeldSpan.textContent = heldCount;

    const draftItems = state.opnameDraft?.items || {};
    const uncounted = enriched.filter((p) => {
      const entry = draftItems[p.id];
      return !entry || entry.physicalQty === '' || entry.physicalQty === null || entry.physicalQty === undefined;
    }).length;
    const opnameBadge = document.getElementById('navOpnameBadge');
    opnameBadge.textContent = uncounted;
    opnameBadge.hidden = uncounted === 0;

    const stokParentLowBadge = document.getElementById('navStokParentLowBadge');
    if (stokParentLowBadge) {
      stokParentLowBadge.textContent = String(lowWatchList.length);
      stokParentLowBadge.hidden = lowWatchList.length === 0;
    }
    const stokParentOpBadge = document.getElementById('navStokParentOpnameBadge');
    if (stokParentOpBadge) {
      stokParentOpBadge.textContent = String(uncounted);
      stokParentOpBadge.hidden = uncounted === 0;
    }
    const orderParentRestockBadge = document.getElementById('navOrderParentRestockBadge');
    if (orderParentRestockBadge) {
      orderParentRestockBadge.textContent = String(restockCount);
      orderParentRestockBadge.hidden = restockCount === 0;
    }
    const orderParentPoBadge = document.getElementById('navOrderParentPoBadge');
    if (orderParentPoBadge) {
      const poAlertVal = openPoCount > 0 ? openPoCount : openShortCount;
      orderParentPoBadge.textContent = String(poAlertVal);
      orderParentPoBadge.hidden = poAlertVal === 0;
      if (orderParentPoBadge.classList) {
        orderParentPoBadge.classList.toggle('danger', openShortCount > 0);
      }
    }

    const activeDraftCount = enriched.filter((p) => plannerSelection[p.id]?.selected && plannerSelection[p.id]?.orderQty > 0).length;
    const plannerSwitchVal = activeDraftCount > 0 ? `${activeDraftCount} Draft` : (restockCount > 0 ? String(restockCount) : '');
    ['orderSwitchPlannerBadge', 'orderSwitchPlannerBadge2'].forEach((bid) => {
      const el = document.getElementById(bid);
      if (el) {
        el.textContent = plannerSwitchVal;
        el.hidden = !plannerSwitchVal;
      }
    });
    ['orderSwitchPoBadge1', 'orderSwitchPoBadge2'].forEach((bid) => {
      const el = document.getElementById(bid);
      if (el) {
        el.textContent = String(openPoCount);
        el.hidden = openPoCount === 0;
      }
    });

    const outgoing = getOutgoingOpenShifts();
    const openShiftsCount = getOpenShifts().length;
    const activeAttCount = (state.attendanceLogs || []).filter((l) => l && !l.clockOutAt).length;
    const combinedShiftAttCount = outgoing.length > 0
      ? outgoing.length
      : Math.max(activeAttCount, openShiftsCount);

    const navCashierBadge = document.getElementById('navCashierHandoverBadge');
    if (navCashierBadge) {
      const badgeVal = outgoing.length > 0 ? outgoing.length : activeAttCount;
      navCashierBadge.textContent = String(badgeVal);
      navCashierBadge.hidden = badgeVal === 0;
      navCashierBadge.classList.toggle('danger', outgoing.length > 0);
    }

    const navEmployeeBadge = document.getElementById('navEmployeeTodayBadge');
    if (navEmployeeBadge) {
      const todayStr = Store.todayIso();
      const activeEmpIds = new Set(
        (state.cashiers || [])
          .filter((c) => c && c.status !== 'Nonaktif')
          .map((c) => c.id)
      );
      const scheduledToday = (state.employeeRoster || []).filter(
        (r) =>
          r &&
          r.date === todayStr &&
          r.shiftCode !== 'Libur' &&
          r.status !== 'Libur' &&
          (!r.cashierId || activeEmpIds.has(r.cashierId))
      ).length;
      navEmployeeBadge.textContent = String(scheduledToday);
      navEmployeeBadge.hidden = scheduledToday === 0;
    }

    const navKaryawanActiveBadge = document.getElementById('navKaryawanActiveBadge');
    const navKaryawanActiveCount = document.getElementById('navKaryawanActiveCount');
    if (navKaryawanActiveBadge) {
      if (navKaryawanActiveCount) {
        navKaryawanActiveCount.textContent = String(combinedShiftAttCount);
      } else {
        navKaryawanActiveBadge.textContent = String(combinedShiftAttCount);
      }
      navKaryawanActiveBadge.hidden = combinedShiftAttCount === 0;
      if (navKaryawanActiveBadge.classList) {
        navKaryawanActiveBadge.classList.toggle('danger', outgoing.length > 0);
      }
      navKaryawanActiveBadge.title = outgoing.length > 0
        ? `${outgoing.length} shift menunggu rekap oper shift • ${activeAttCount} absensi aktif`
        : `${activeAttCount} absensi aktif • ${openShiftsCount} shift kasir berjalan`;
    }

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
    const masterList = (state.suppliers || []).slice().sort((a, b) => a.name.localeCompare(b.name));
    const names = masterList.map((s) => s.name);
    const cleanSel = String(selectedValue || '').trim();
    const matchedName = cleanSel
      ? names.find((n) => n.toLowerCase() === cleanSel.toLowerCase()) || cleanSel
      : '';
    const options = ['<option value="Tanpa Supplier">Tanpa Supplier</option>'];
    masterList.forEach((s) => {
      options.push(`<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`);
    });
    if (matchedName && matchedName !== 'Tanpa Supplier' && !names.some((n) => n.toLowerCase() === matchedName.toLowerCase())) {
      options.push(`<option value="${escapeHtml(matchedName)}">${escapeHtml(matchedName)}</option>`);
    }
    selectEl.innerHTML = options.join('');
    selectEl.value = matchedName || (masterList.length ? masterList[0].name : 'Tanpa Supplier');
  }

  function updateProductSupplierFromPurchase(prod, supplierId = '', supplierName = '') {
    if (!prod) return;
    const cleanName = String(supplierName || '').trim();
    const matchedSup = (state.suppliers || []).find(
      (s) =>
        (supplierId && s.id === supplierId) ||
        (cleanName && String(s.name || '').trim().toLowerCase() === cleanName.toLowerCase())
    );
    const resolvedName = matchedSup ? matchedSup.name : cleanName;
    if (resolvedName && resolvedName !== 'Tanpa Supplier') {
      prod.supplier = resolvedName;
      prod.supplierId = matchedSup?.id || supplierId || prod.supplierId || '';
      if ('supplierName' in prod) prod.supplierName = resolvedName;
    }
  }

  function populateFilterDropdowns(enriched) {
    const categories = [...new Set(enriched.map((p) => p.category).filter(Boolean))].sort();
    const brands = [...new Set(enriched.map((p) => p.brand).filter(Boolean))].sort();
    const racks = [...new Set(enriched.map((p) => p.rack).filter(Boolean))].sort();
    const suppliers = getAllSupplierNames(enriched);

    ['opnameCategoryFilter', 'productCategoryFilter', 'posCategoryFilter'].forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML =
        `<option value="ALL">${id === 'posCategoryFilter' ? 'Semua Jenis' : 'Semua Kategori'}</option>` +
        categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      if (categories.includes(prev)) sel.value = prev;
    });

    ['productBrandFilter', 'posPickerBrandFilter'].forEach((id) => {
      const brandSel = document.getElementById(id);
      if (!brandSel) return;
      const prev = brandSel.value;
      brandSel.innerHTML =
        '<option value="ALL">Semua Merk</option>' +
        brands.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
      if (brands.includes(prev)) brandSel.value = prev;
    });

    const rackSel = document.getElementById('productRackFilter');
    if (rackSel) {
      const prev = rackSel.value;
      rackSel.innerHTML =
        '<option value="ALL">Semua Rak</option>' +
        racks.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');
      if (racks.includes(prev)) rackSel.value = prev;
    }

    const supSel = document.getElementById('plannerSupplierFilter');
    if (supSel) {
      const prevSup = supSel.value;
      supSel.innerHTML =
        '<option value="ALL">Semua Supplier</option>' +
        suppliers.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
      if (suppliers.includes(prevSup)) supSel.value = prevSup;
    }

    const dl = document.getElementById('supplierSuggestions');
    if (dl) {
      dl.innerHTML = suppliers.map((s) => `<option value="${escapeHtml(s)}"></option>`).join('');
    }
  }

  function logMovement(type, product, delta, note, extra = {}) {
    const actor = getActiveUserActor();
    state.movements.push({
      id: Store.uid('mv'),
      timestamp: extra.timestamp || new Date().toISOString(),
      type,
      refNo: extra.refNo || '',
      productId: product.id,
      productName: product.name,
      batchId: extra.batchId || '',
      batchCode: extra.batchCode || '-',
      unitName: extra.unitName || product.unit || 'Pcs',
      txQty: extra.txQty !== undefined ? Store.roundQty(extra.txQty) : Store.roundQty(Math.abs(delta)),
      conversionQty: Math.max(0.001, Number(extra.conversionQty) || 1),
      supplierName: extra.supplierName || '',
      customerName: extra.customerName || '',
      txPrice: extra.txPrice !== undefined ? Number(extra.txPrice) : null,
      txBasePrice: extra.txBasePrice !== undefined ? Number(extra.txBasePrice) : null,
      hppMethod: extra.hppMethod || product.hppMethod || 'FEFO',
      prevStock: extra.prevStock !== undefined ? Store.roundQty(extra.prevStock) : null,
      prevHpp: extra.prevHpp !== undefined ? Number(extra.prevHpp) : null,
      afterHpp: extra.afterHpp !== undefined ? Number(extra.afterHpp) : Number(product.costPrice) || 0,
      hppCalc: extra.hppCalc || null,
      qtyIn: delta > 0 ? Store.roundQty(delta) : 0,
      qtyOut: delta < 0 ? Store.roundQty(Math.abs(delta)) : 0,
      delta: Store.roundQty(delta),
      afterStock: Store.roundQty(product.stock),
      createdBy: extra.createdBy || actor.name || state.settings.cashierName || state.settings.defaultOfficer || 'Kasir',
      createdByRole: extra.createdByRole || actor.role || 'Kasir',
      createdByJabatan: extra.createdByJabatan || actor.jabatan || 'Kasir',
      note,
    });
    if (state.movements.length > 400) {
      state.movements = state.movements.slice(-400);
    }
  }

  function renderActiveTab() {
    if (!requireAuthGuard()) {
      renderShiftStatusBanner();
      applyRjabAccessControls();
      return;
    }
    if (!canAccessTab(activeTab)) {
      switchTab('pos');
      return;
    }
    const enriched = getEnrichedProducts();
    syncMasterUnitDatalist();
    syncPlannerSelection(enriched);
    renderGlobalBadges(enriched);
    populateFilterDropdowns(enriched);

    if (activeTab === 'pos') renderPos(enriched);
    else if (activeTab === 'dashboard') renderDashboard(enriched);
    else if (activeTab === 'opname') renderOpname(enriched);
    else if (activeTab === 'lowstock') renderLowStock(enriched);
    else if (activeTab === 'planner') renderPlanner(enriched);
    else if (activeTab === 'po') renderPurchaseOrders();
    else if (activeTab === 'products') renderProducts(enriched);
    else if (activeTab === 'purchases') renderPurchases();
    else if (activeTab === 'customers') renderCustomers();
    else if (activeTab === 'cashiers') renderCashiersTab();
    else if (activeTab === 'employees') renderEmployeesTab();
    else if (activeTab === 'receivables') renderReceivables();
    else if (activeTab === 'suppliers') renderSuppliers(enriched);
    else if (activeTab === 'history' || activeTab === 'stocklog') renderHistory();
    else if (activeTab === 'finance') renderFinance(enriched);
    else if (activeTab === 'settings') renderSettings();

    const posHistoryModalEl = document.getElementById('posHistoryModal');
    if (posHistoryModalEl && !posHistoryModalEl.hidden) {
      renderPosHistoryModal();
    }
  }

  // ==================== TAB 0: KASIR (POS) ====================
  function getCustomerTypeLabel(customerType) {
    const t = String(customerType || 'UMUM').trim().toUpperCase();
    if (t === 'TENGKULAK') return 'Pelanggan Tengkulak';
    if (t === 'MEMBER') return 'Pelanggan Member';
    if (t === 'KHUSUS') return 'Pelanggan Khusus';
    return 'Pelanggan Umum';
  }

  function getCustomerBadgeClass(customerType) {
    const t = String(customerType || 'UMUM').trim().toUpperCase();
    if (t === 'TENGKULAK') return 'badge-reorder';
    if (t === 'MEMBER') return 'badge-optimal';
    if (t === 'KHUSUS') return 'badge-info';
    return 'badge-neutral';
  }

  function populatePosCustomerSelect() {
    const sel = document.getElementById('posCustomerSelect');
    const ptsBadge = document.getElementById('posCustomerPointsBadge');
    const customers = state.customers || [];
    if (!customers.some((c) => c.id === posCustomerId)) {
      posCustomerId = customers[0]?.id || '';
    }
    if (sel) {
      sel.innerHTML = customers
        .map((c) => `<option value="${c.id}">${escapeHtml(c.name || 'Pelanggan')}</option>`)
        .join('');
      sel.value = posCustomerId;
    }
    if (ptsBadge) {
      const activeCust = customers.find((c) => c.id === posCustomerId) || customers[0] || null;
      const pts = Math.max(0, Number(activeCust?.pointsBalance) || 0);
      ptsBadge.textContent = `Poin: ${pts.toLocaleString('id-ID')}`;
    }
  }

  function getPosExtraPricingOptions() {
    return {
      orderDiscount: Math.max(0, Number(posOrderDiscount) || 0),
      taxFee: Math.max(0, Number(posTaxFee) || 0),
      customerCustomPrices: state.customerCustomPrices || {},
    };
  }

  function getPosQuickQty() {
    const qtyEl = document.getElementById('posQuickQtyInput');
    const parsed = Store.roundQty(qtyEl ? qtyEl.value : 1);
    return parsed > 0 ? parsed : 1;
  }

  function resetPosQuickQty() {
    const qtyEl = document.getElementById('posQuickQtyInput');
    if (qtyEl) qtyEl.value = '1';
  }

  function addToPosCart(productId, qtyToAdd = 1, unitName = null, opts = {}) {
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) return false;
    if ((Number(prod.stock) || 0) <= 0) {
      if (opts.clearSearch) {
        const searchEl = document.getElementById('posSearchInput');
        if (searchEl) searchEl.value = '';
      }
      showToast(`Stok ${prod.name} sedang habis!`, 'error');
      return false;
    }

    const safeQty = Math.max(0.01, Store.roundQty(qtyToAdd) || 1);
    const targetUnit = unitName || (prod.units?.[0]?.unitName || prod.unit);
    const existing = posCart.find((it) => it.productId === productId && it.unitName === targetUnit);
    if (existing) {
      existing.qty = Store.roundQty(existing.qty + safeQty);
      lastUpdatedCartLineId = existing.cartLineId;
      activePosCartLineId = existing.cartLineId;
    } else {
      const cartLineId = Store.uid('cl');
      posCart.push({
        cartLineId,
        productId,
        unitName: targetUnit,
        qty: safeQty,
        manualDiscount: 0,
      });
      lastUpdatedCartLineId = cartLineId;
      activePosCartLineId = cartLineId;
    }

    if (opts.clearSearch) {
      const searchEl = document.getElementById('posSearchInput');
      if (searchEl) searchEl.value = '';
    }
    if (opts.resetQuickQty) {
      resetPosQuickQty();
    }
    renderPos(getEnrichedProducts());
    return true;
  }

  function getFilteredPosPickerProducts(enriched, rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    return (enriched || []).filter((p) => {
      if (posCategoryChip !== 'ALL' && p.category !== posCategoryChip) return false;
      if (posPickerBrand !== 'ALL' && p.brand !== posPickerBrand) return false;
      if (posPickerInStockOnly && (Number(p.stock) || 0) <= 0) return false;
      if (q) {
        const unitBarcodes = (p.units || []).map((u) => u.unitBarcode || '').join(' ');
        const hay = `${p.sku} ${p.barcode || ''} ${unitBarcodes} ${p.name} ${p.brand || ''} ${p.category || ''} ${p.keywordsAi || ''} ${p.rack || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderPosItemPicker(enriched) {
    const pickerSearch = document.getElementById('posPickerSearchInput');
    const body = document.getElementById('posItemPickerBody');
    const countEl = document.getElementById('posPickerCountMeta');
    const qtyHintEl = document.getElementById('posPickerQtyHint');
    if (!body) return;

    const q = pickerSearch ? pickerSearch.value : '';
    const filtered = getFilteredPosPickerProducts(enriched || getEnrichedProducts(), q);
    posPickerFilteredIds = filtered.map((p) => p.id);
    if (!filtered.length) {
      posPickerSelectedIdx = -1;
    } else if (posPickerSelectedIdx < 0 || posPickerSelectedIdx >= filtered.length) {
      posPickerSelectedIdx = 0;
    }

    const catSel = document.getElementById('posCategoryFilter');
    if (catSel) catSel.value = posCategoryChip;
    const brandSel = document.getElementById('posPickerBrandFilter');
    if (brandSel) brandSel.value = posPickerBrand;
    const inStockChk = document.getElementById('posPickerInStockOnly');
    if (inStockChk) inStockChk.checked = posPickerInStockOnly;

    if (countEl) countEl.textContent = `${filtered.length} item ditemukan`;
    if (qtyHintEl) qtyHintEl.textContent = `Qty masuk: ${formatQty(getPosQuickQty())}`;

    if (!filtered.length) {
      body.innerHTML = '<tr><td colspan="8" class="empty-state">Tidak ada item yang cocok dengan pencarian/filter.</td></tr>';
      return;
    }

    const customer = (state.customers || []).find((c) => c.id === posCustomerId);
    body.innerHTML = filtered
      .map((p, idx) => {
        const out = (Number(p.stock) || 0) <= 0;
        const baseUnitObj = p.units?.[0] || { unitName: p.unit, conversionQty: 1, unitSellingPrice: p.sellPrice };
        const displayPrice = Pricing.resolveRegularUnitPrice(p, baseUnitObj, 1, customer);
        const isSel = idx === posPickerSelectedIdx;
        const expTag =
          p.metrics.expirySeverity === 'danger'
            ? ' <span class="tag-exp danger">Exp &lt;30h</span>'
            : p.metrics.expirySeverity === 'warning'
              ? ' <span class="tag-exp warning">Exp 30-60h</span>'
              : '';
        const mu = Store.formatMultiUnitStock(p);
        const muSub = mu.unitsSummary ? `<div class="prod-sub tabular-nums" title="${escapeHtml(mu.text)}">${escapeHtml(mu.unitsSummary)}</div>` : '';
        return `
          <tr class="pos-picker-row ${isSel ? 'is-picker-selected' : ''} ${out ? 'is-out-of-stock' : ''}" data-id="${p.id}" data-picker-idx="${idx}">
            <td><strong>${escapeHtml(p.sku)}</strong></td>
            <td class="mono">${escapeHtml(p.barcode || '-')}</td>
            <td>
              <div style="font-weight:700;">${escapeHtml(p.name)}</div>
              ${p.brand ? `<div class="prod-sub">${escapeHtml(p.brand)}</div>` : ''}
            </td>
            <td>${escapeHtml(p.rack || '-')}</td>
            <td class="num"><strong>${formatQty(p.stock)}</strong>${out ? ' <span class="badge badge-critical">Habis</span>' : ''}${expTag}${muSub}</td>
            <td class="col-center">${escapeHtml(p.unit)}</td>
            <td>${escapeHtml(p.category || '-')}</td>
            <td class="num"><strong>${formatRupiah(displayPrice)}</strong></td>
          </tr>
        `;
      })
      .join('');

    const wrap = document.getElementById('posPickerTableWrap');
    if (wrap && posPickerSelectedIdx >= 0 && body.children && body.children[posPickerSelectedIdx]) {
      const rowEl = body.children[posPickerSelectedIdx];
      const top = Number(rowEl.offsetTop) || 0;
      const height = Number(rowEl.offsetHeight) || 36;
      const clientH = Number(wrap.clientHeight) || 320;
      if (top < wrap.scrollTop) {
        wrap.scrollTop = Math.max(0, top - 4);
      } else if (top + height > wrap.scrollTop + clientH) {
        wrap.scrollTop = Math.max(0, top + height - clientH + 4);
      }
    }
  }

  function openPosItemPicker(initialQuery) {
    const pickerSearch = document.getElementById('posPickerSearchInput');
    if (pickerSearch) {
      if (initialQuery !== undefined) {
        pickerSearch.value = String(initialQuery);
      }
    }
    posPickerSelectedIdx = 0;
    renderPosItemPicker(getEnrichedProducts());
    openModal('posItemPickerModal');
    if (pickerSearch) {
      focusNoScroll(pickerSearch);
      const len = pickerSearch.value.length;
      if (typeof pickerSearch.setSelectionRange === 'function') {
        pickerSearch.setSelectionRange(len, len);
      }
    }
  }

  function closePosItemPickerAndRefocus() {
    const editingPay = isEditingPaymentAmount(document.activeElement);
    closeModal('posItemPickerModal');
    if (activeTab === 'pos' && !editingPay && !document.querySelector('.modal-backdrop:not([hidden])')) {
      focusNoScroll(document.getElementById('posSearchInput'));
    }
  }

  function confirmPosPickerSelection(productIdOverride = null) {
    const targetId =
      productIdOverride ||
      (posPickerSelectedIdx >= 0 ? posPickerFilteredIds[posPickerSelectedIdx] : posPickerFilteredIds[0]);
    if (!targetId) {
      showToast('Pilih salah satu item terlebih dahulu.', 'warning');
      return false;
    }
    const editingPay = isEditingPaymentAmount(document.activeElement);
    const qtyToAdd = getPosQuickQty();
    const ok = addToPosCart(targetId, qtyToAdd, null, { clearSearch: true, resetQuickQty: true });
    if (ok) {
      closeModal('posItemPickerModal');
      if (activeTab === 'pos' && !editingPay && !document.querySelector('.modal-backdrop:not([hidden])')) {
        focusNoScroll(document.getElementById('posSearchInput'));
      }
    }
    return ok;
  }

  function getSelectedPosCartLine() {
    if (!posCart.length) return null;
    return posCart.find((it) => it.cartLineId === activePosCartLineId) || posCart[posCart.length - 1];
  }

  function openPosItemInfoModal(productId, mode = 'detail') {
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) {
      openPosItemPicker();
      return;
    }
    const batches = Store.getProductBatchesByMethod(state, prod.id, prod.hppMethod || 'FEFO');
    const customer = (state.customers || []).find((c) => c.id === posCustomerId);
    const units = prod.units || [{ unitName: prod.unit, conversionQty: 1, unitSellingPrice: prod.sellPrice, unitCostPrice: prod.costPrice }];

    const titleEl = document.getElementById('posItemInfoTitle');
    const bodyEl = document.getElementById('posItemInfoBody');
    const addBtn = document.getElementById('btnPosInfoAddOne');
    if (titleEl) {
      titleEl.textContent = mode === 'price' ? `Lihat Harga — ${prod.name}` : `Detail Item & Batch — ${prod.name}`;
    }

    const canViewMargin = hasPermission('pos_view_margin');
    const unitsRows = units
      .map((u) => {
        const regPrice = Pricing.resolveRegularUnitPrice(prod, u, 1, customer);
        const hppUnit = Math.round((Number(prod.costPrice) || 0) * (Number(u.conversionQty) || 1));
        return `
          <tr>
            <td><strong>${escapeHtml(u.unitName)}</strong></td>
            <td class="num">${formatQty(u.conversionQty)} ${escapeHtml(prod.unit)}</td>
            <td class="mono">${escapeHtml(u.unitBarcode || prod.barcode || '-')}</td>
            <td class="num">${canViewMargin ? formatRupiah(hppUnit) : `<span class="rjab-masked-value">${uiIconHtml('lock', { size: 13, cls: 'ui-icon-muted' })} Terbatas</span>`}</td>
            <td class="num"><strong>${formatRupiah(regPrice)}</strong></td>
          </tr>`;
      })
      .join('');

    const tiers = Array.isArray(prod.qtyTiers) ? prod.qtyTiers : parseQtyTiers(prod.qtyTierRule);
    const tierHtml = tiers.length
      ? `<div style="margin-top:0.75rem;">
          <strong>Harga Grosir Bertingkat</strong>
          <div class="po-item-breakdown" style="margin-top:0.35rem;">
            ${tiers
              .map(
                (t) =>
                  `<span class="po-item-chip">Min ${formatQty(t.minQty)} ${escapeHtml(t.unitName || prod.unit)} → <strong>${formatRupiah(t.price)}</strong></span>`
              )
              .join('')}
          </div>
        </div>`
      : '';

    const batchHtml = batches.length
      ? batches
          .map(
            (b) => `
          <tr>
            <td><strong>${escapeHtml(b.batchCode)}</strong></td>
            <td>${escapeHtml(b.supplierName || prod.supplier || '-')}</td>
            <td>${escapeHtml(b.expiryDate || '-')}</td>
            <td class="num">${formatQty(b.remainingQty)} ${escapeHtml(prod.unit)}</td>
            <td class="num">${canViewMargin ? formatRupiah(b.unitCost !== undefined ? b.unitCost : b.buyPrice) : `<span class="rjab-masked-value">${uiIconHtml('lock', { size: 13, cls: 'ui-icon-muted' })} Terbatas</span>`}</td>
          </tr>`
          )
          .join('')
      : '<tr><td colspan="5" class="empty-state">Tidak ada batch stok aktif.</td></tr>';

    if (bodyEl) {
      bodyEl.innerHTML = `
        <div class="sc-summary-header" style="margin-bottom:0.75rem;">
          <div class="sc-stat-box"><span class="sc-stat-label">Kode / SKU</span><span class="sc-stat-val">${escapeHtml(prod.sku)}</span></div>
          <div class="sc-stat-box"><span class="sc-stat-label">Barcode</span><span class="sc-stat-val mono">${escapeHtml(prod.barcode || '-')}</span></div>
          <div class="sc-stat-box"><span class="sc-stat-label">Stok Tersedia</span><span class="sc-stat-val">${formatQty(prod.stock)} ${escapeHtml(prod.unit)}</span></div>
          <div class="sc-stat-box"><span class="sc-stat-label">Rak / Jenis</span><span class="sc-stat-val">${escapeHtml(prod.rack || '-')} / ${escapeHtml(prod.category || '-')}</span></div>
          <div class="sc-stat-box"><span class="sc-stat-label">HPP Aktif (${escapeHtml(prod.hppMethod || 'FEFO')})</span><span class="sc-stat-val">${canViewMargin ? formatRupiah(prod.costPrice) : `<span class="rjab-masked-value">${uiIconHtml('lock', { size: 13, cls: 'ui-icon-muted' })} Terbatas</span>`}</span></div>
          <div class="sc-stat-box"><span class="sc-stat-label">Supplier Aktif</span><span class="sc-stat-val">${escapeHtml(prod.supplier || '-')}</span></div>
        </div>

        <strong style="display:block;margin-bottom:0.35rem;">Daftar Satuan &amp; Harga (${escapeHtml(customer?.customerType || 'UMUM')})</strong>
        <div class="table-wrap" style="margin-bottom:0.75rem;">
          <table class="data-table compact-grid-table">
            <thead>
              <tr><th>Satuan</th><th class="num">Konversi</th><th>Barcode</th><th class="num">HPP</th><th class="num">Harga Jual</th></tr>
            </thead>
            <tbody>${unitsRows}</tbody>
          </table>
        </div>

        ${prod.priceMode === 'LEVEL' ? `<div class="po-item-breakdown" style="margin-bottom:0.75rem;">
          <span class="po-item-chip">Umum: <strong>${formatRupiah(prod.priceUmum || prod.sellPrice)}</strong></span>
          <span class="po-item-chip">Member: <strong>${formatRupiah(prod.priceMember || prod.sellPrice)}</strong></span>
          <span class="po-item-chip">Reseller: <strong>${formatRupiah(prod.priceReseller || prod.sellPrice)}</strong></span>
        </div>` : ''}

        ${tierHtml}

        <strong style="display:block;margin:0.75rem 0 0.35rem;">Antrean Batch (${escapeHtml(prod.hppMethod || 'FEFO')})</strong>
        <div class="table-wrap">
          <table class="data-table compact-grid-table">
            <thead>
              <tr><th>Batch</th><th>Supplier</th><th>Expired</th><th class="num">Sisa</th><th class="num">HPP / ${escapeHtml(prod.unit)}</th></tr>
            </thead>
            <tbody>${batchHtml}</tbody>
          </table>
        </div>
      `;
    }

    if (addBtn) {
      addBtn.hidden = false;
      addBtn.dataset.productId = prod.id;
    }
    openModal('posItemInfoModal');
  }

  function renderPos(enriched) {
    populatePosCustomerSelect();

    const categories = ['ALL', ...new Set(enriched.map((p) => p.category).filter(Boolean))];
    if (!categories.includes(posCategoryChip)) posCategoryChip = 'ALL';
    const catFilterEl = document.getElementById('posCategoryFilter');
    if (catFilterEl) catFilterEl.value = posCategoryChip;

    const pickerModal = document.getElementById('posItemPickerModal');
    if (pickerModal && !pickerModal.hidden) {
      renderPosItemPicker(enriched);
    }

    const customer = (state.customers || []).find((c) => c.id === posCustomerId);
    const evalRes = Pricing.evaluatePosCart(
      posCart,
      state.products,
      customer,
      state.settings,
      getPosExtraPricingOptions()
    );
    const v = evalRes.validation;

    const statusEl = document.getElementById('posTengkulakStatus');
    if (customer?.customerType === 'KHUSUS') {
      const txt = `Pelanggan Khusus (${customer.name}) — Kolom Harga dapat diketik manual & otomatis menyimpan/memuat harga terakhir per item.`;
      statusEl.hidden = false;
      statusEl.className = 'tengkulak-banner active';
      statusEl.textContent = txt;
      statusEl.innerHTML = `${uiIconHtml('star', { size: 15, cls: 'ui-icon-accent' })}<span>${escapeHtml(txt)}</span>`;
    } else if (!customer || customer.customerType !== 'TENGKULAK') {
      statusEl.hidden = true;
      statusEl.className = 'tengkulak-banner neutral';
      statusEl.textContent = '';
      statusEl.innerHTML = '';
    } else if (!v.isRegisteredTengkulak) {
      const txt = 'Pelanggan Tengkulak wajib memiliki Nama Toko terdaftar di Master Pelanggan.';
      statusEl.hidden = false;
      statusEl.className = 'tengkulak-banner pending';
      statusEl.textContent = txt;
      statusEl.innerHTML = `${uiIconHtml('alert-triangle', { size: 15, cls: 'ui-icon-warn' })}<span>${escapeHtml(txt)}</span>`;
    } else if (v.isResellerApplied) {
      const txt = `PROMO TENGKULAK AKTIF (${customer.shopName}): ${evalRes.distinctCount} jenis >= ${v.minItems} & Total >= ${formatRupiah(v.minTotal)} (Potongan -${formatRupiah(v.discPerPcs)}/pcs)`;
      statusEl.hidden = false;
      statusEl.className = 'tengkulak-banner active';
      statusEl.textContent = txt;
      statusEl.innerHTML = `${uiIconHtml('check-circle-2', { size: 15, cls: 'ui-icon-success' })}<span>${escapeHtml(txt)}</span>`;
    } else {
      const needJenis = Math.max(0, v.minItems - evalRes.distinctCount);
      const needRp = Math.max(0, v.minTotal - evalRes.tengkulakProjectedTotal);
      const txt = `Tengkulak (${customer.shopName}): ${evalRes.distinctCount}/${v.minItems} jenis` +
        (needJenis > 0 ? ` (kurang ${needJenis} jenis)` : '') +
        (needRp > 0 ? ` • kurang ${formatRupiah(needRp)} lagi` : ' • syarat nominal terpenuhi');
      statusEl.hidden = false;
      statusEl.className = 'tengkulak-banner pending';
      statusEl.textContent = txt;
      statusEl.innerHTML = `${uiIconHtml('clock', { size: 15, cls: 'ui-icon-warn' })}<span>${escapeHtml(txt)}</span>`;
    }

    const nextInvoiceNo = `INV-${Store.todayIso().replace(/-/g, '')}-${String((state.transactions || []).length + 1).padStart(3, '0')}`;
    document.getElementById('posInvoiceTitle').textContent = `#${nextInvoiceNo}`;
    const txDateEl = document.getElementById('posTxDateVal');
    if (txDateEl) {
      txDateEl.textContent = new Date().toLocaleDateString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    }
    const totalQtyCount = Store.roundQty(evalRes.lines.reduce((sum, l) => sum + (Number(l.qty) || 0), 0));
    document.getElementById('posCartMeta').textContent =
      evalRes.distinctCount > 0
        ? `${evalRes.distinctCount} jenis item • ${formatQty(totalQtyCount)} qty`
        : '0 jenis item';

    if (activePosCartLineId && !evalRes.lines.some((l) => l.cartLineId === activePosCartLineId)) {
      activePosCartLineId = evalRes.lines.length ? evalRes.lines[evalRes.lines.length - 1].cartLineId : null;
    }

    const cartContainer = document.getElementById('posCartItems');
    const scrollContainer = document.getElementById('posCartScrollWrap') || cartContainer;
    const prevCartScrollTop = scrollContainer.scrollTop;
    const highlightLineId = lastUpdatedCartLineId;
    lastUpdatedCartLineId = null;

    if (!evalRes.lines.length) {
      cartContainer.innerHTML =
        `<tr><td colspan="10" class="empty-state">Belum ada item transaksi. Scan barcode, ketik nama/kode item lalu Enter, atau klik <strong>${uiIconHtml('clipboard-list', { size: 14 })} Daftar Item (F1)</strong>.</td></tr>`;
    } else {
      cartContainer.innerHTML = evalRes.lines
        .map((line, idx) => {
          const batches = Store.getProductBatchesFefo(state, line.productId);
          const topBatch = batches[0];
          const batchInfo = topBatch
            ? `${escapeHtml(line.product.hppMethod || 'FEFO')}: ${escapeHtml(topBatch.batchCode)}${topBatch.expiryDate ? ' • Exp ' + escapeHtml(topBatch.expiryDate) : ''}`
            : `Stok: ${formatQty(line.product.stock)} ${escapeHtml(line.product.unit)}`;
          const unitOptions = (line.product.units || [])
            .map(
              (u) =>
                `<option value="${escapeHtml(u.unitName)}" ${u.unitName === line.unitName ? 'selected' : ''}>${escapeHtml(u.unitName)}</option>`
            )
            .join('');
          const isSpecialCustomer = customer?.customerType === 'KHUSUS';
          const priceEditable = Boolean(line.isPriceEditable || line.product.flexiblePrice || isSpecialCustomer);
          const cartRawLine = posCart.find((x) => x.cartLineId === line.cartLineId);
          const hasManualOverride = cartRawLine && cartRawLine.manualUnitPrice !== undefined && cartRawLine.manualUnitPrice !== null;
          const specialHintBadge = isSpecialCustomer && line.hasHistoricalCustomPrice && !hasManualOverride
            ? '<div class="pos-special-price-badge">*Harga sebelumnya</div>'
            : '';
          const priceControlHtml = priceEditable
            ? `<input type="text" inputmode="decimal" class="pos-line-price-input rupiah-input rupiah-live tabular-nums" data-line-id="${line.cartLineId}" value="${escapeHtml(formatRupiahInput(line.appliedUnitPrice))}" title="${isSpecialCustomer ? 'Harga khusus pelanggan (ketik manual & tersimpan otomatis)' : 'Harga jual fleksibel (ubah manual)'}" />`
            : `<span class="num tabular-nums pos-price-static">${formatRupiah(line.appliedUnitPrice)}</span>`;
          const priceDisplayHtml = `<div class="pos-price-cell-wrap">${priceControlHtml}${specialHintBadge}</div>`;
          const discValueStr = line.manualDiscount > 0 ? formatRupiahInput(line.manualDiscount) : '';
          const isSel = line.cartLineId === activePosCartLineId;
          const displayCode = line.sku || line.barcode || '-';
          const codeTooltip = line.barcode && line.barcode !== line.sku
            ? `${line.sku} | Barcode: ${line.barcode}`
            : displayCode;

          return `
            <tr class="pos-cart-line ${isSel ? 'is-selected' : ''}" data-line-id="${line.cartLineId}">
              <td class="col-center pos-col-no">${idx + 1}</td>
              <td class="pos-col-code">
                <strong class="pos-code-sku" title="${escapeHtml(codeTooltip)}">${escapeHtml(displayCode)}</strong>
              </td>
              <td class="pos-col-name">
                <div class="pos-cart-item-title" title="${escapeHtml(line.name)}">${escapeHtml(line.name)}</div>
                <div class="pos-cart-item-sub">
                  <span class="pos-fefo-pill" title="${batchInfo}">${batchInfo}</span>
                  ${line.isTengkulakPrice ? `<span class="badge badge-optimal">Tengkulak -${formatRupiah(v.discPerPcs)}/pcs</span>` : ''}
                </div>
              </td>
              <td class="col-center pos-col-type"><span class="pos-col-type-text" title="${escapeHtml(line.category || '-')}">${escapeHtml(line.category || '-')}</span></td>
              <td class="col-center pos-col-qty">
                <div class="pos-qty-group">
                  <button type="button" class="btn btn-sm btn-outline pos-qty-dec" data-line-id="${line.cartLineId}" title="Kurangi">−</button>
                  <input type="number" min="0.01" step="any" class="pos-qty-input" data-line-id="${line.cartLineId}" value="${line.qty}" />
                  <button type="button" class="btn btn-sm btn-outline pos-qty-inc" data-line-id="${line.cartLineId}" title="Tambah">+</button>
                </div>
              </td>
              <td class="col-center pos-col-unit">
                ${unitOptions ? `<select class="pos-unit-select" data-line-id="${line.cartLineId}">${unitOptions}</select>` : `<span>${escapeHtml(line.unitName)}</span>`}
              </td>
              <td class="col-center pos-col-price">${priceDisplayHtml}</td>
              <td class="num pos-col-disc">
                <input type="text" inputmode="decimal" class="pos-line-disc-input rupiah-input rupiah-live" data-line-id="${line.cartLineId}" value="${escapeHtml(discValueStr)}" placeholder="0" title="Potongan diskon baris (Rp)" />
                ${line.tengkulakDiscount > 0 ? `<div class="prod-sub diff-zero">Tengkulak: -${formatRupiah(line.tengkulakDiscount)}</div>` : ''}
              </td>
              <td class="num pos-col-total"><div class="pos-line-subtotal">${formatRupiah(line.subtotal)}</div></td>
              <td class="col-center pos-col-aksi"><button type="button" class="btn-icon pos-remove-line" data-line-id="${line.cartLineId}" title="Hapus baris" aria-label="Hapus ${escapeHtml(line.name)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button></td>
            </tr>
          `;
        })
        .join('');

      if (highlightLineId) {
        const updatedEl = Array.from(cartContainer.children).find((el) => el.dataset.lineId === highlightLineId);
        if (updatedEl) {
          updatedEl.classList.add('is-just-updated');
          if (posCartHighlightTimer) clearTimeout(posCartHighlightTimer);
          posCartHighlightTimer = setTimeout(() => {
            updatedEl.classList.remove('is-just-updated');
          }, 950);

          const lineTop = updatedEl.offsetTop;
          const lineBottom = lineTop + updatedEl.offsetHeight;
          const maxScroll = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
          let nextScroll = Math.min(prevCartScrollTop, maxScroll);
          if (lineTop < nextScroll) {
            nextScroll = Math.max(0, lineTop - 6);
          } else if (lineBottom > nextScroll + scrollContainer.clientHeight) {
            nextScroll = Math.min(maxScroll, Math.max(0, lineBottom - scrollContainer.clientHeight + 6));
          }
          scrollContainer.scrollTop = nextScroll;
        } else {
          scrollContainer.scrollTop = prevCartScrollTop;
        }
      } else {
        scrollContainer.scrollTop = prevCartScrollTop;
      }
    }

    const activeLine = evalRes.lines.find((l) => l.cartLineId === activePosCartLineId) || evalRes.lines[evalRes.lines.length - 1] || null;
    const btnRmSel = document.getElementById('btnPosRemoveSelected');
    const btnDetail = document.getElementById('btnPosLineDetail');
    const hintEl = document.getElementById('posSelectedLineHint');
    if (btnRmSel) btnRmSel.disabled = !activeLine;
    if (btnDetail) btnDetail.disabled = !activeLine;
    if (hintEl) {
      hintEl.textContent = activeLine
        ? `Baris aktif: ${activeLine.name} (${formatQty(activeLine.qty)} ${activeLine.unitName})`
        : 'Klik baris pada tabel untuk melihat Detail Item / Lihat Harga atau Hapus Detail.';
    }

    document.getElementById('posSubtotalVal').textContent = formatRupiah(evalRes.regularSubtotal);
    const discRow = document.getElementById('posDiscountRow');
    discRow.hidden = evalRes.resellerSavings <= 0;
    document.getElementById('posDiscountVal').textContent = '-' + formatRupiah(evalRes.resellerSavings);
    document.getElementById('posGrandTotalVal').textContent = formatRupiah(evalRes.grandTotal);

    const orderDiscEl = document.getElementById('posOrderDiscountInput');
    if (orderDiscEl && document.activeElement !== orderDiscEl) {
      orderDiscEl.value = posOrderDiscount > 0 ? formatRupiahInput(posOrderDiscount) : '';
    }
    const taxFeeEl = document.getElementById('posTaxFeeInput');
    if (taxFeeEl && document.activeElement !== taxFeeEl) {
      taxFeeEl.value = posTaxFee > 0 ? formatRupiahInput(posTaxFee) : '';
    }
    const noteEl = document.getElementById('posTxNoteInput');
    if (noteEl && document.activeElement !== noteEl) {
      noteEl.value = posTxNote;
    }

    syncPosPaymentModeUi(evalRes.grandTotal);
  }

  function syncPosPaymentModeUi(grandTotalOverride = null) {
    const methodEl = document.getElementById('posPaymentMethod');
    const method = String(methodEl?.value || 'TUNAI').toUpperCase();
    const isTempo = method === 'TEMPO';

    const paidGroup = document.getElementById('posPaidGroup');
    const quickCashBar = document.getElementById('posQuickCashBar');
    const tempoBox = document.getElementById('posTempoBox');
    const daysEl = document.getElementById('posTempoDaysInput');
    const dueEl = document.getElementById('posTempoDueDateInput');
    if (paidGroup) paidGroup.hidden = isTempo;
    if (quickCashBar) quickCashBar.hidden = isTempo;
    if (tempoBox) tempoBox.hidden = !isTempo;

    if (isTempo && dueEl && !dueEl.value) {
      const days = Math.max(0, Math.round(Number(daysEl?.value) ?? 14));
      dueEl.value = shiftIsoDateDays(Store.todayIso(), days);
    }

    let grandTotal = grandTotalOverride;
    if (grandTotal === null || grandTotal === undefined) {
      const gtText = document.getElementById('posGrandTotalVal')?.textContent || '0';
      grandTotal = parseRupiah(gtText);
    }
    updatePosChangeDisplay(grandTotal);
  }

  function updatePosChangeDisplay(grandTotal) {
    const method = String(document.getElementById('posPaymentMethod')?.value || 'TUNAI').toUpperCase();
    const labelEl = document.getElementById('posChangeLabel');
    const el = document.getElementById('posChangeVal');
    if (!el) return;

    if (method === 'TEMPO') {
      const dpRaw = document.getElementById('posTempoDpInput')?.value.trim() || '';
      const dp = dpRaw === '' ? 0 : Math.max(0, parseRupiah(dpRaw));
      const remaining = Planner.roundCurrency(grandTotal - dp);
      if (labelEl) labelEl.textContent = dp > grandTotal ? 'Kelebihan DP:' : 'Sisa Piutang:';
      el.textContent = formatRupiah(Math.max(0, remaining));
      el.style.color = dp > grandTotal ? 'var(--danger)' : remaining > 0 ? '#b45309' : 'var(--success)';
      return;
    }

    if (labelEl) labelEl.textContent = 'Kembalian:';
    const paidInput = document.getElementById('posPaidAmount');
    const raw = paidInput.value.trim();
    const paid = raw === '' ? grandTotal : Math.max(0, parseRupiah(raw));
    const change = paid - grandTotal;
    el.textContent = formatRupiah(change);
    el.style.color = change < 0 ? 'var(--danger)' : 'var(--success)';
  }

  function checkoutPos(opts = {}) {
    const customer = (state.customers || []).find((c) => c.id === posCustomerId);
    const evalRes = Pricing.evaluatePosCart(
      posCart,
      state.products,
      customer,
      state.settings,
      getPosExtraPricingOptions()
    );
    if (!evalRes.lines.length) {
      showToast('Keranjang kasir masih kosong.', 'warning');
      return;
    }

    const activeShift = getActiveShift();
    if (!activeShift && !opts?.bypassShiftCheck) {
      openModal('shiftRequiredModal');
      showToast('Shift kasir belum dibuka. Buka shift atau konfirmasi lanjut tanpa shift.', 'warning');
      return;
    }

    // Validasi stok total per item (termasuk beberapa satuan berbeda dari item yang sama) & auto-pecah kemasan induk bila perlu
    const needBaseByPid = {};
    for (const line of evalRes.lines) {
      needBaseByPid[line.productId] = Store.roundQty((needBaseByPid[line.productId] || 0) + line.baseQty);
    }
    const autoUnpackMessages = [];
    for (const [pid, totalNeedBase] of Object.entries(needBaseByPid)) {
      const prod = (state.products || []).find((p) => p.id === pid);
      if (!prod) continue;
      if (totalNeedBase > Store.roundQty(prod.stock) + 1e-6) {
        const unpackRes = Store.autoUnpackFromParentIfNeeded(state, prod, totalNeedBase);
        if (unpackRes.ok && unpackRes.unpacked) {
          const parent = unpackRes.parentProd;
          const refNo = `AUTO-RPK-${Store.todayIso().replace(/-/g, '')}`;
          const firstDed = unpackRes.dedRes?.deductions?.[0] || {};
          logMovement(
            'REPACK_OUT',
            parent,
            -unpackRes.packsNeeded,
            `Auto-pecah kemasan POS menjadi ${formatQty(unpackRes.gainedChildQty)} ${prod.unit} ${prod.name}`,
            {
              refNo,
              batchId: firstDed.batchId || '',
              batchCode: firstDed.batchCode || '-',
              unitName: parent.unit,
              txQty: unpackRes.packsNeeded,
              conversionQty: 1,
              txPrice: Number(unpackRes.dedRes?.costSnapshot) || Number(parent.costPrice) || 0,
              txBasePrice: Number(unpackRes.dedRes?.costSnapshot) || Number(parent.costPrice) || 0,
              hppMethod: parent.hppMethod || 'FEFO',
              prevStock: unpackRes.parentPrevStock,
              prevHpp: unpackRes.parentPrevHpp,
              afterHpp: Number(parent.costPrice) || unpackRes.parentPrevHpp,
            }
          );
          logMovement(
            'REPACK_IN',
            prod,
            unpackRes.gainedChildQty,
            `Masuk otomatis dari ${formatQty(unpackRes.packsNeeded)} ${parent.unit} ${parent.name}`,
            {
              refNo,
              batchId: unpackRes.createdBatch?.id || '',
              batchCode: unpackRes.createdBatch?.batchCode || '-',
              unitName: prod.unit,
              txQty: unpackRes.gainedChildQty,
              conversionQty: 1,
              txPrice: unpackRes.unitHpp,
              txBasePrice: unpackRes.unitHpp,
              hppMethod: prod.hppMethod || 'FEFO',
              prevStock: unpackRes.childPrevStock,
              prevHpp: unpackRes.childPrevHpp,
              afterHpp: Number(prod.costPrice) || unpackRes.unitHpp,
            }
          );
          autoUnpackMessages.push(`${formatQty(unpackRes.packsNeeded)} ${parent.unit} ${parent.name} → +${formatQty(unpackRes.gainedChildQty)} ${prod.unit}`);
        } else {
          const mu = Store.formatMultiUnitStock(prod);
          showToast(`Stok ${prod.name} kurang! Dibutuhkan ${formatQty(totalNeedBase)} ${prod.unit}, tersedia ${mu.text}.`, 'error');
          return;
        }
      }
    }
    if (autoUnpackMessages.length) {
      showToast(`Auto-pecah kemasan: ${autoUnpackMessages.join('; ')}`, 'info');
    }

    const paymentMethod = String(document.getElementById('posPaymentMethod').value || 'TUNAI').toUpperCase();
    const isTempo = paymentMethod === 'TEMPO';
    let paidAmount = 0;
    let changeAmount = 0;
    let creditTermDays = 0;
    let dueDate = '';
    let downPaymentAmount = 0;
    let downPaymentMethod = '';
    let paidTotal = 0;
    let remainingBalance = 0;
    let paymentStatus = 'PAID';

    if (isTempo) {
      creditTermDays = Math.max(0, Math.round(Number(document.getElementById('posTempoDaysInput')?.value) || 0));
      const rawDue = String(document.getElementById('posTempoDueDateInput')?.value || '').trim();
      dueDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDue) ? rawDue : shiftIsoDateDays(Store.todayIso(), creditTermDays);
      const dpRaw = document.getElementById('posTempoDpInput')?.value.trim() || '';
      downPaymentAmount = dpRaw === '' ? 0 : Planner.roundCurrency(Math.max(0, parseRupiah(dpRaw)));
      if (downPaymentAmount > evalRes.grandTotal + 0.005) {
        showToast('DP / Uang Muka tidak boleh melebihi total tagihan!', 'error');
        return;
      }
      downPaymentMethod = String(document.getElementById('posTempoDpMethodSelect')?.value || 'TUNAI').toUpperCase();
      paidTotal = downPaymentAmount;
      remainingBalance = Planner.roundCurrency(Math.max(0, evalRes.grandTotal - downPaymentAmount));
      if (remainingBalance <= 0.005) remainingBalance = 0;
      paymentStatus = remainingBalance === 0 ? 'PAID' : downPaymentAmount > 0 ? 'PARTIAL' : 'UNPAID';
      paidAmount = downPaymentAmount;
      changeAmount = 0;
    } else {
      const paidRaw = document.getElementById('posPaidAmount').value.trim();
      paidAmount = paidRaw === '' ? evalRes.grandTotal : Math.max(0, parseRupiah(paidRaw));
      if (paidAmount < evalRes.grandTotal) {
        showToast('Nominal pembayaran masih kurang dari total tagihan!', 'error');
        return;
      }
      changeAmount = Planner.roundCurrency(paidAmount - evalRes.grandTotal);
      paidTotal = evalRes.grandTotal;
      remainingBalance = 0;
      paymentStatus = 'PAID';
    }

    const invoiceNo = `INV-${Store.todayIso().replace(/-/g, '')}-${String((state.transactions || []).length + 1).padStart(3, '0')}`;
    const actor = getActiveUserActor();
    const cashier = actor.name || getActiveCashierName();
    const txItems = [];

    for (const line of evalRes.lines) {
      const prevStock = Store.roundQty(line.product.stock);
      const prevHpp = Number(line.product.costPrice) || 0;
      const res = Store.deductStockFefo(state, line.product, line.baseQty);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      const primaryBatch = res.deductions[0] || {};
      const method = line.product.hppMethod || 'FEFO';
      const totalLineCost =
        res.totalCost !== undefined ? Math.round(res.totalCost) : Math.round(res.costSnapshot * line.baseQty);
      const supplierListStr = [...new Set((res.deductions || []).map((d) => d.supplierName).filter(Boolean))].join(', ');
      txItems.push({
        productId: line.productId,
        sku: line.sku,
        name: line.name,
        unitName: line.unitName,
        conversionQty: line.conversionQty,
        batchId: primaryBatch.batchId || '',
        batchCode: primaryBatch.batchCode || '-',
        expiryDate: primaryBatch.expiryDate || '',
        supplierName: supplierListStr || line.product.supplier || '',
        qty: line.qty,
        baseQty: line.baseQty,
        baseSellingPrice: line.regularUnitPrice,
        finalUnitPrice: line.appliedUnitPrice,
        lineDiscount: line.lineDiscount,
        manualDiscount: line.manualDiscount,
        costSnapshot: Math.round(res.costSnapshot * line.conversionQty),
        totalCost: totalLineCost,
        subtotal: line.subtotal,
        layers: res.deductions,
      });

      const txBasePrice = Planner.roundCurrency(line.appliedUnitPrice / Math.max(0.001, line.conversionQty));
      logMovement('SALE', line.product, -line.baseQty, `Penjualan Kasir ${invoiceNo} (${customer?.name || 'Umum'})`, {
        refNo: invoiceNo,
        batchId: primaryBatch.batchId || '',
        batchCode: primaryBatch.batchCode || '-',
        unitName: line.unitName,
        txQty: line.qty,
        conversionQty: line.conversionQty,
        supplierName: supplierListStr || line.product.supplier || '',
        customerName: customer?.shopName || customer?.name || 'Umum',
        txPrice: line.appliedUnitPrice,
        txBasePrice,
        hppMethod: method,
        prevStock,
        prevHpp,
        afterHpp: Number(line.product.costPrice) || 0,
        hppCalc: {
          kind: method === 'AVERAGE' ? 'AVERAGE_OUT' : `${method}_OUT`,
          costSnapshot: res.costSnapshot,
          totalCost: totalLineCost,
          qtyOut: line.baseQty,
          layers: res.deductions,
        },
        createdBy: cashier,
      });
    }

    // Tambah poin loyalitas (1 poin per Rp 10.000) untuk non-Umum
    if (customer && customer.customerType !== 'UMUM') {
      customer.pointsBalance = (Number(customer.pointsBalance) || 0) + Math.floor(evalRes.grandTotal / 10000);
    }

    // Simpan harga historis per customer_id dan item_id untuk Pelanggan Khusus
    const txTimestamp = new Date().toISOString();
    if (customer && customer.customerType === 'KHUSUS') {
      evalRes.lines.forEach((line) => {
        Store.recordCustomerCustomPrice(state, customer.id, line.productId, {
          unitName: line.unitName,
          unitPrice: line.appliedUnitPrice,
          conversionQty: line.conversionQty,
          invoiceNo,
          updatedAt: txTimestamp,
        });
      });
    }

    const tx = {
      id: Store.uid('tx'),
      invoiceNo,
      timestamp: txTimestamp,
      shiftId: activeShift ? activeShift.id : 'NONE',
      cashier,
      cashierId: actor.id,
      cashierUsername: actor.username,
      cashierRole: actor.role,
      cashierJabatan: actor.jabatan,
      createdBy: cashier,
      createdByRole: actor.role,
      createdByJabatan: actor.jabatan,
      updatedBy: '-',
      updatedAt: null,
      editLogs: [],
      customerId: customer?.id || '',
      customerName: customer?.shopName || customer?.name || 'Umum',
      customerType: customer?.customerType || 'UMUM',
      isResellerApplied: evalRes.validation.isResellerApplied,
      resellerDiscountTotal: evalRes.resellerSavings,
      lineManualDiscountTotal: evalRes.lineManualDiscountTotal,
      orderDiscount: evalRes.orderDiscount,
      taxFee: evalRes.taxFee,
      note: String(posTxNote || '').trim(),
      subtotal: evalRes.regularSubtotal,
      grandTotal: evalRes.grandTotal,
      paymentMethod,
      isCredit: isTempo,
      creditTermDays,
      dueDate,
      downPaymentAmount,
      downPaymentMethod,
      paidTotal,
      remainingBalance,
      paymentStatus,
      settledAt: remainingBalance === 0 ? new Date().toISOString() : null,
      settlementLogs: [],
      paidAmount,
      changeAmount,
      items: txItems,
    };

    state.transactions = state.transactions || [];
    state.transactions.push(tx);
    recordAuditLog({
      module: 'POS',
      action: 'SALE',
      refNo: invoiceNo,
      summary: `Penjualan POS ${txItems.length} baris • ${formatRupiah(evalRes.grandTotal)} (${paymentMethod}) — Pelanggan: ${tx.customerName}`,
    });
    posCart = [];
    lastUpdatedCartLineId = null;
    activePosCartLineId = null;
    posOrderDiscount = 0;
    posTaxFee = 0;
    posTxNote = '';
    document.getElementById('posPaidAmount').value = '';
    const dpIn = document.getElementById('posTempoDpInput');
    if (dpIn) dpIn.value = '';
    const daysIn = document.getElementById('posTempoDaysInput');
    if (daysIn) daysIn.value = '14';
    const dueIn = document.getElementById('posTempoDueDateInput');
    if (dueIn) dueIn.value = shiftIsoDateDays(Store.todayIso(), 14);
    const payMethodSel = document.getElementById('posPaymentMethod');
    if (payMethodSel) payMethodSel.value = 'TUNAI';
    const discIn = document.getElementById('posOrderDiscountInput');
    if (discIn) discIn.value = '';
    const taxIn = document.getElementById('posTaxFeeInput');
    if (taxIn) taxIn.value = '';
    const noteIn = document.getElementById('posTxNoteInput');
    if (noteIn) noteIn.value = '';
    resetPosQuickQty();
    persist();
    renderActiveTab();
    showToast(
      isTempo
        ? `Nota Tempo ${invoiceNo} disimpan (Sisa piutang: ${formatRupiah(remainingBalance)}, Jatuh tempo: ${dueDate}).`
        : `Transaksi ${invoiceNo} selesai (${formatRupiah(tx.grandTotal)})!`
    );

    if (state.settings?.printerAutoPrint !== false) {
      const printRes = Export.printPosReceipt(tx, state.settings);
      if (printRes?.escposDisconnected) {
        showToast('Printer Direct ESC/POS belum terhubung — memakai Dialog Browser sebagai cadangan.', 'warning');
      }
    }
    if (activeTab === 'pos' && !isPosPaymentOrProtectedFocus()) {
      focusNoScroll(document.getElementById('posSearchInput'));
    }
  }

  function holdCurrentCart() {
    if (!posCart.length) {
      showToast('Keranjang masih kosong untuk di-hold.', 'warning');
      return;
    }
    const customer = (state.customers || []).find((c) => c.id === posCustomerId);
    state.heldTransactions = state.heldTransactions || [];
    state.heldTransactions.push({
      id: Store.uid('hold'),
      label: `${customer?.shopName || customer?.name || 'Umum'} (${posCart.length} item)`,
      timestamp: new Date().toISOString(),
      customerId: posCustomerId,
      items: posCart.map((it) => Object.assign({}, it)),
    });
    posCart = [];
    persist();
    renderActiveTab();
    showToast('Transaksi disimpan ke daftar Hold (F8).');
  }

  function openHeldCartsModal() {
    const list = state.heldTransactions || [];
    const body = document.getElementById('heldCartsBody');
    if (!list.length) {
      body.innerHTML = '<div class="empty-state">Tidak ada transaksi yang sedang di-hold.</div>';
    } else {
      body.innerHTML = list
        .map(
          (h) => `
          <div class="history-item" style="margin-bottom:0.65rem;">
            <div>
              <strong>${escapeHtml(h.label)}</strong>
              <div class="prod-sub">${escapeHtml(new Date(h.timestamp).toLocaleTimeString('id-ID'))}</div>
            </div>
            <div class="table-actions-group">
              <button type="button" class="btn btn-sm btn-primary btn-resume-hold" data-id="${h.id}">Lanjutkan</button>
              <button type="button" class="btn btn-sm btn-danger-outline btn-delete-hold" data-id="${h.id}">Hapus</button>
            </div>
          </div>
        `
        )
        .join('');
    }
    openModal('heldCartsModal');
  }

  // ==================== DASHBOARD ====================
  function renderDashboard(enriched) {
    const counts = { CRITICAL: 0, REORDER: 0, OPTIMAL: 0, OVERSTOCK: 0 };
    let totalStockValue = 0;
    let totalOverstockValue = 0;
    let totalRestockBudget = 0;
    let deadStockCount = 0;

    enriched.forEach((p) => {
      counts[p.metrics.status] += 1;
      totalStockValue += p.metrics.stockValue;
      totalOverstockValue += p.metrics.overstockValue;
      totalRestockBudget += p.metrics.recommendedCost;
      if (p.metrics.isDeadStock) deadStockCount += 1;
    });

    const nearExpiryBatches = (state.productBatches || []).filter((b) => {
      if ((Number(b.remainingQty) || 0) <= 0 || !b.expiryDate) return false;
      const d = Planner.daysBetweenToday(b.expiryDate);
      return d !== null && d <= 60;
    }).length;

    document.getElementById('dashboardKpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Total Nilai Aset Stok</div>
        <div class="kpi-value">${formatRupiah(totalStockValue)}</div>
        <div class="kpi-sub">${enriched.length} SKU aktif &bull; ${nearExpiryBatches} batch &le; 60 hari exp</div>
      </div>
      <div class="kpi-card danger">
        <div class="kpi-label">Perlu Segera Order (ROP)</div>
        <div class="kpi-value">${counts.CRITICAL + counts.REORDER} SKU</div>
        <div class="kpi-sub">${counts.CRITICAL} Kritis/Habis &bull; ${counts.REORDER} Masuk ROP</div>
      </div>
      <div class="kpi-card warning">
        <div class="kpi-label">Estimasi Budget Kulakan</div>
        <div class="kpi-value">${formatRupiah(totalRestockBudget)}</div>
        <div class="kpi-sub">Untuk isi ulang ke Max Stok aman</div>
      </div>
      <div class="kpi-card overstock">
        <div class="kpi-label">Potensi Dead Stock (&gt; 60 Hr)</div>
        <div class="kpi-value">${deadStockCount} SKU</div>
        <div class="kpi-sub">Modal overstock: ${formatRupiah(totalOverstockValue)}</div>
      </div>
    `;

    Charts.renderStatusDonut(document.getElementById('statusDonutChart'), counts);
    Charts.renderCategoryBarChart(document.getElementById('categoryBarChart'), enriched);

    const restockList = enriched
      .filter((p) => p.metrics.status === 'CRITICAL' || p.metrics.status === 'REORDER')
      .sort((a, b) => a.metrics.daysOfSupply - b.metrics.daysOfSupply)
      .slice(0, 7);

    const restockBody = document.getElementById('dashRestockBody');
    restockBody.innerHTML = !restockList.length
      ? '<tr><td colspan="6" class="empty-state">Semua stok aman.</td></tr>'
      : restockList
          .map(
            (p) => `
          <tr class="${p.metrics.status === 'CRITICAL' ? 'row-critical' : ''}">
            <td>
              <div class="prod-title">${escapeHtml(p.name)}</div>
              <div class="prod-sub">${escapeHtml(p.supplier)}</div>
            </td>
            <td class="num"><strong>${formatQty(p.stock)}</strong> ${escapeHtml(p.unit)}</td>
            <td class="num">${p.metrics.reorderPoint}</td>
            <td class="num">${formatDaysCover(p.metrics.daysOfSupply)}</td>
            <td class="num"><strong>${p.metrics.recommendedOrderQty} ${escapeHtml(p.unit)}</strong></td>
            <td>${getAbcBadge(p.metrics.abcClass)} ${getStatusBadge(p.metrics.status, p.metrics.statusLabel)}</td>
          </tr>`
          )
          .join('');

    const warningList = enriched
      .filter((p) => p.metrics.expirySeverity !== 'none' || p.metrics.isDeadStock || p.metrics.status === 'OVERSTOCK')
      .slice(0, 7);

    const warnBody = document.getElementById('dashWarningBody');
    warnBody.innerHTML = !warningList.length
      ? '<tr><td colspan="4" class="empty-state">Tidak ada barang mendekati expired atau dead stock.</td></tr>'
      : warningList
          .map((p) => {
            const badges = [];
            if (p.metrics.expirySeverity !== 'none') {
              badges.push(`<span class="tag-exp ${p.metrics.expirySeverity}">${escapeHtml(p.metrics.expiryNote)}</span>`);
            }
            if (p.metrics.isDeadStock) {
              badges.push('<span class="badge badge-overstock">Kelas C / Dead Stock &gt;60h</span>');
            }
            return `
              <tr>
                <td>
                  <div class="prod-title">${escapeHtml(p.name)}</div>
                  <div class="prod-sub">${escapeHtml(p.category)}</div>
                </td>
                <td class="num"><strong>${formatQty(p.stock)}</strong> ${escapeHtml(p.unit)}</td>
                <td class="num">${formatDaysCover(p.metrics.daysOfSupply)}</td>
                <td>${badges.join(' ')}</td>
              </tr>`;
          })
          .join('');
  }

  // ==================== STOK OPNAME ====================
  function getProductOpnameUnits(p) {
    const baseUnit = String(p?.unit || 'Pcs').trim() || 'Pcs';
    const rawUnits = Array.isArray(p?.units) && p.units.length
      ? p.units
      : [{ unitName: baseUnit, conversionQty: 1 }];
    const normalized = rawUnits.map((u, idx) => ({
      unitName: String(u?.unitName || (idx === 0 ? baseUnit : 'Unit')).trim() || baseUnit,
      conversionQty: idx === 0 ? 1 : Math.max(0.001, Number(u?.conversionQty) || 1),
    }));
    const seen = new Set();
    return normalized
      .filter((u) => {
        const key = u.unitName.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.conversionQty - b.conversionQty);
  }

  function decomposeBaseQtyForOpname(p, baseQty) {
    const units = getProductOpnameUnits(p);
    const counts = {};
    if (units.length <= 1) {
      counts[units[0].unitName] = Store.roundQty(Math.max(0, Number(baseQty) || 0));
      return counts;
    }
    let rem = Store.roundQty(Math.max(0, Number(baseQty) || 0));
    const desc = units.slice().sort((a, b) => b.conversionQty - a.conversionQty);
    desc.forEach((u, idx) => {
      if (idx === desc.length - 1 || u.conversionQty <= 1) {
        counts[u.unitName] = Store.roundQty(rem / u.conversionQty);
        rem = 0;
      } else {
        const whole = Math.floor((rem + 1e-6) / u.conversionQty);
        counts[u.unitName] = whole;
        rem = Store.roundQty(Math.max(0, rem - whole * u.conversionQty));
      }
    });
    return counts;
  }

  function resolveOpnameEntryPhysicalQty(p, entry) {
    if (!entry || typeof entry !== 'object') return { hasCount: false, physicalQty: null, unitCounts: null };
    const units = getProductOpnameUnits(p);
    const uc = entry.unitCounts;
    if (units.length > 1 && uc && typeof uc === 'object') {
      const hasAnyUnitVal = units.some((u) => uc[u.unitName] !== undefined && uc[u.unitName] !== null && uc[u.unitName] !== '');
      if (hasAnyUnitVal) {
        const totalBase = Store.roundQty(
          units.reduce((sum, u) => sum + Math.max(0, Number(uc[u.unitName]) || 0) * u.conversionQty, 0)
        );
        return { hasCount: true, physicalQty: totalBase, unitCounts: uc };
      }
    }
    const hasSingle = entry.physicalQty !== undefined && entry.physicalQty !== null && entry.physicalQty !== '';
    return {
      hasCount: hasSingle,
      physicalQty: hasSingle ? Math.max(0, Store.roundQty(Number(entry.physicalQty) || 0)) : null,
      unitCounts: uc || null,
    };
  }

  function computeOpnameRows(enriched) {
    const draft = state.opnameDraft || { items: {} };
    return enriched.map((p) => {
      const entry = draft.items?.[p.id] || {};
      const resolved = resolveOpnameEntryPhysicalQty(p, entry);
      const hasCount = resolved.hasCount;
      const physicalQty = resolved.physicalQty;
      const diffQty = hasCount ? Store.roundQty(physicalQty - p.stock) : 0;
      const diffValue = diffQty * p.costPrice;
      const status = !hasCount ? 'UNCOUNTED' : Math.abs(diffQty) < 0.001 ? 'MATCH' : 'DIFF';
      const multiUnitSystem = Store.formatMultiUnitStock(p, p.stock);
      const multiUnitPhysical = hasCount ? Store.formatMultiUnitStock(p, physicalQty) : null;
      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        rack: p.rack,
        supplier: p.supplier,
        unit: p.unit,
        units: getProductOpnameUnits(p),
        costPrice: p.costPrice,
        systemQty: p.stock,
        physicalQty,
        unitCounts: resolved.unitCounts,
        multiUnitSystem,
        multiUnitPhysical,
        diffQty,
        diffValue,
        reason: entry.reason || '',
        status,
      };
    });
  }

  function scopeOpnameRows(rows) {
    if (!opnameScopeIds) return rows;
    return rows.filter((r) => opnameScopeIds.has(r.productId));
  }

  function syncOpnamePrePoUi() {
    const banner = document.getElementById('opnamePrePoBanner');
    const active = Boolean(opnameScopeIds);
    if (banner) {
      banner.hidden = !active;
      const meta = document.getElementById('opnamePrePoMeta');
      if (meta && active) {
        meta.textContent = `${opnameScopeIds.size} item menipis/habis terpilih \u2022 isi stok fisik per satuan, lalu simpan verifikasi. Stok sistem tidak diubah kecuali Anda memilih sinkronisasi.`;
      }
    }
    const finalizeBtn = document.getElementById('btnFinalizeOpname');
    if (finalizeBtn) finalizeBtn.hidden = active;
  }

  function updateOpnameSummaryBarOnly(allRows) {
    const summaryEl = document.getElementById('opnameSummaryBar');
    if (!summaryEl) return;
    const summary = computeOpnameSummary(scopeOpnameRows(allRows));
    const varClass = summary.totalVarianceValue < 0 ? 'diff-neg' : summary.totalVarianceValue > 0 ? 'diff-pos' : 'diff-zero';
    summaryEl.innerHTML = `
      <div class="opname-stat"><span>Progres Hitung</span><strong>${summary.counted} / ${summary.totalSkus} SKU</strong></div>
      <div class="opname-stat"><span>Cocok / Ada Selisih</span><strong>${summary.matchedCount} Cocok &bull; <span class="diff-neg">${summary.diffCount} Selisih</span></strong></div>
      <div class="opname-stat"><span>Nilai Stok Sistem</span><strong>${formatRupiah(summary.totalSystemValue)}</strong></div>
      <div class="opname-stat"><span>Selisih Nilai Opname</span><strong class="${varClass}">${formatRupiah(summary.totalVarianceValue)}</strong></div>
    `;
  }

  function updateOpnameRowLiveDisplay(pid) {
    const enriched = getEnrichedProducts();
    const allRows = computeOpnameRows(enriched);
    updateOpnameSummaryBarOnly(allRows);
    const r = allRows.find((x) => x.productId === pid);
    const rowEl = document.querySelector(`#opnameTableBody tr[data-opname-id="${pid}"]`);
    if (!r || !rowEl) return;

    const diffCls = r.diffQty < 0 ? 'diff-neg' : r.diffQty > 0 ? 'diff-pos' : 'diff-zero';
    const diffStr = r.status === 'UNCOUNTED' ? '-' : r.diffQty > 0 ? `+${r.diffQty}` : String(r.diffQty);
    const valStr = r.status === 'UNCOUNTED' ? '-' : formatRupiah(r.diffValue);
    let badge = '<span class="badge badge-neutral">Belum Dihitung</span>';
    if (r.status === 'MATCH') badge = `<span class="badge badge-optimal">${uiIconHtml('check', { size: 13 })}<span>Cocok</span></span>`;
    else if (r.status === 'DIFF') {
      badge = r.diffQty < 0 ? '<span class="badge badge-critical">Selisih Kurang</span>' : '<span class="badge badge-info">Selisih Lebih</span>';
    }

    const totalEl = rowEl.querySelector?.(`[data-opname-total-for="${pid}"]`);
    if (totalEl) {
      totalEl.innerHTML = r.status === 'UNCOUNTED'
        ? 'Isi jumlah fisik satuan di atas'
        : `Total: <strong>${formatQty(r.physicalQty)}</strong> ${escapeHtml(r.unit)}${r.multiUnitPhysical?.unitsSummary ? ` • ${escapeHtml(r.multiUnitPhysical.unitsSummary)}` : ''}`;
    }
    const diffQtyEl = rowEl.querySelector?.('[data-opname-diff-qty]');
    if (diffQtyEl) diffQtyEl.innerHTML = `<span class="${r.status === 'UNCOUNTED' ? 'muted' : diffCls}">${diffStr}</span>`;
    const diffValEl = rowEl.querySelector?.('[data-opname-diff-val]');
    if (diffValEl) diffValEl.innerHTML = `<span class="${r.status === 'UNCOUNTED' ? 'muted' : diffCls}">${valStr}</span>`;
    const statusEl = rowEl.querySelector?.('[data-opname-status]');
    if (statusEl) statusEl.innerHTML = badge;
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
        if (r.status === 'MATCH') matchedCount += 1;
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
      totalVarianceQty: Store.roundQty(totalVarianceQty),
      totalVarianceValue,
      totalSystemValue,
      totalPhysicalValue,
    };
  }

  function renderOpname(enriched) {
    if (!state.opnameDraft) {
      state.opnameDraft = { date: Store.todayIso(), officer: state.settings.defaultOfficer || '', note: '', items: {} };
    }
    document.getElementById('opnameDate').value = state.opnameDraft.date || Store.todayIso();
    document.getElementById('opnameOfficer').value = state.opnameDraft.officer || '';
    document.getElementById('opnameNote').value = state.opnameDraft.note || '';

    const allRows = scopeOpnameRows(computeOpnameRows(enriched));
    syncOpnamePrePoUi();
    const summary = computeOpnameSummary(allRows);
    const varClass = summary.totalVarianceValue < 0 ? 'diff-neg' : summary.totalVarianceValue > 0 ? 'diff-pos' : 'diff-zero';

    document.getElementById('opnameSummaryBar').innerHTML = `
      <div class="opname-stat"><span>Progres Hitung</span><strong>${summary.counted} / ${summary.totalSkus} SKU</strong></div>
      <div class="opname-stat"><span>Cocok / Ada Selisih</span><strong>${summary.matchedCount} Cocok &bull; <span class="diff-neg">${summary.diffCount} Selisih</span></strong></div>
      <div class="opname-stat"><span>Nilai Stok Sistem</span><strong>${formatRupiah(summary.totalSystemValue)}</strong></div>
      <div class="opname-stat"><span>Selisih Nilai Opname</span><strong class="${varClass}">${formatRupiah(summary.totalVarianceValue)}</strong></div>
    `;

    const q = document.getElementById('opnameSearch').value.trim().toLowerCase();
    const cat = document.getElementById('opnameCategoryFilter').value;
    const st = document.getElementById('opnameStatusFilter').value;

    const filtered = allRows.filter((r) => {
      if (cat !== 'ALL' && r.category !== cat) return false;
      if (st !== 'ALL' && r.status !== st) return false;
      if (q && !`${r.sku} ${r.name} ${r.supplier} ${r.rack}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const tbody = document.getElementById('opnameTableBody');
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Tidak ada produk yang cocok dengan filter opname.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((r) => {
        const diffCls = r.diffQty < 0 ? 'diff-neg' : r.diffQty > 0 ? 'diff-pos' : 'diff-zero';
        const diffStr = r.status === 'UNCOUNTED' ? '-' : r.diffQty > 0 ? `+${r.diffQty}` : String(r.diffQty);
        const valStr = r.status === 'UNCOUNTED' ? '-' : formatRupiah(r.diffValue);
        let badge = '<span class="badge badge-neutral">Belum Dihitung</span>';
        if (r.status === 'MATCH') badge = `<span class="badge badge-optimal">${uiIconHtml('check', { size: 13 })}<span>Cocok</span></span>`;
        else if (r.status === 'DIFF') {
          badge = r.diffQty < 0 ? '<span class="badge badge-critical">Selisih Kurang</span>' : '<span class="badge badge-info">Selisih Lebih</span>';
        }
        const physVal = r.physicalQty !== null ? r.physicalQty : '';
        const sysSub = r.multiUnitSystem?.unitsSummary
          ? `<div class="prod-sub tabular-nums">${escapeHtml(r.multiUnitSystem.unitsSummary)}</div>`
          : '';
        let physicalInputHtml = '';
        if (r.units && r.units.length > 1) {
          const uc = r.unitCounts || (r.physicalQty !== null ? decomposeBaseQtyForOpname(r, r.physicalQty) : {});
          const unitInputsHtml = r.units
            .map((u) => {
              const val = uc[u.unitName] !== undefined && uc[u.unitName] !== null && uc[u.unitName] !== '' ? uc[u.unitName] : '';
              return `<label class="opname-unit-field" title="1 ${escapeHtml(u.unitName)} = ${formatQty(u.conversionQty)} ${escapeHtml(r.unit)}"><input type="number" min="0" step="any" class="opname-unit-qty-input" data-id="${r.productId}" data-unit="${escapeHtml(u.unitName)}" data-conv="${u.conversionQty}" value="${val}" placeholder="0" /><span class="opname-unit-tag">${escapeHtml(u.unitName)}</span></label>`;
            })
            .join('');
          const totalLine = r.status === 'UNCOUNTED'
            ? 'Isi jumlah fisik satuan di atas'
            : `Total: <strong>${formatQty(r.physicalQty)}</strong> ${escapeHtml(r.unit)}${r.multiUnitPhysical?.unitsSummary ? ` • ${escapeHtml(r.multiUnitPhysical.unitsSummary)}` : ''}`;
          physicalInputHtml = `<div class="opname-multi-unit-box"><div class="opname-multi-unit-grid">${unitInputsHtml}</div><div class="opname-phys-total tabular-nums" data-opname-total-for="${r.productId}">${totalLine}</div></div>`;
        } else {
          physicalInputHtml = `
              <div class="stepper-input">
                <button type="button" class="opname-dec" data-id="${r.productId}" aria-label="Kurangi">−</button>
                <input type="number" min="0" step="any" class="opname-qty-input" data-id="${r.productId}" value="${physVal}" placeholder="..." />
                <button type="button" class="opname-inc" data-id="${r.productId}" aria-label="Tambah">+</button>
              </div>`;
        }

        return `
          <tr data-opname-id="${r.productId}">
            <td class="opname-col-prod"><div class="prod-title">${escapeHtml(r.name)}</div><div class="prod-sub">${escapeHtml(r.sku)} &bull; ${escapeHtml(r.unit)}</div></td>
            <td class="opname-col-cat"><div>${escapeHtml(r.category)}</div><div class="prod-sub">${escapeHtml(r.rack || '-')}</div></td>
            <td class="num opname-col-sys"><strong>${formatQty(r.systemQty)}</strong> ${escapeHtml(r.unit)}${sysSub}</td>
            <td class="num opname-col-phys">${physicalInputHtml}</td>
            <td class="num opname-col-diffqty" data-opname-diff-qty><span class="${r.status === 'UNCOUNTED' ? 'muted' : diffCls}">${diffStr}</span></td>
            <td class="num opname-col-diffval" data-opname-diff-val><span class="${r.status === 'UNCOUNTED' ? 'muted' : diffCls}">${valStr}</span></td>
            <td class="opname-col-reason"><input type="text" class="opname-reason-input" data-id="${r.productId}" value="${escapeHtml(r.reason)}" placeholder="Rusak / expired / salah catat..." /></td>
            <td class="col-center opname-col-status" data-opname-status>${badge}</td>
          </tr>`;
      })
      .join('');
  }

  // ==================== STOK MENIPIS & HABIS, PRE-PO OPNAME, RIWAYAT TIDAK DATANG ====================
  const LOW_STOCK_LEVEL_META = {
    OUT_OF_STOCK: { label: 'Habis (0)', cls: 'badge-critical', rank: 0 },
    LOW_STOCK: { label: 'Menipis', cls: 'badge-reorder', rank: 1 },
    NEAR_ROP: { label: 'Mendekati ROP', cls: 'badge-info', rank: 2 },
  };

  function getLowStockWatchList(enriched) {
    return (enriched || []).filter((p) => p && p.metrics && p.metrics.isLowStockWatch);
  }

  function getOpenShortageLogs() {
    return (state.poShortageLogs || []).filter((l) => l && l.status === 'OPEN');
  }

  function getLowStockTriggerLabel(src) {
    if (src === 'OUT') return 'Stok 0';
    if (src === 'MANUAL') return 'Batas manual';
    if (src === 'BOTH') return 'Manual + ROP';
    if (src === 'ROP') return 'Perhitungan ROP';
    return '-';
  }

  function getVisibleLowStockRows(enriched) {
    const q = (document.getElementById('lowStockSearch')?.value || '').trim().toLowerCase();
    const level = document.getElementById('lowStockLevelFilter')?.value || 'ALL';
    const verify = document.getElementById('lowStockVerifyFilter')?.value || 'ALL';
    return getLowStockWatchList(enriched)
      .filter((p) => {
        const m = p.metrics;
        if (level !== 'ALL' && m.lowStockAlertLevel !== level) return false;
        if (verify === 'UNVERIFIED' && m.hasVerifiedOpname) return false;
        if (verify === 'VERIFIED' && !m.hasVerifiedOpname) return false;
        if (q && !`${p.sku} ${p.name} ${p.supplier} ${p.brand}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const ra = LOW_STOCK_LEVEL_META[a.metrics.lowStockAlertLevel]?.rank ?? 9;
        const rb = LOW_STOCK_LEVEL_META[b.metrics.lowStockAlertLevel]?.rank ?? 9;
        if (ra !== rb) return ra - rb;
        return String(a.name).localeCompare(String(b.name));
      });
  }

  function updateLowStockBulkButtons(visibleRows) {
    const selCount = [...lowStockSelectedIds].filter((id) => visibleRows.some((p) => p.id === id)).length;
    const total = visibleRows.length;
    const opBtn = document.getElementById('btnLowStockBulkOpname');
    const poBtn = document.getElementById('btnLowStockBulkPo');
    const opLbl = document.getElementById('btnLowStockBulkOpnameLabel');
    const poLbl = document.getElementById('btnLowStockBulkPoLabel');
    const suffix = selCount > 0 ? `${selCount} terpilih` : `Semua ${total}`;
    if (opBtn) opBtn.disabled = total === 0;
    if (poBtn) poBtn.disabled = total === 0;
    if (opLbl) opLbl.textContent = `Cek Fisik (Pre-PO Opname) \u2022 ${suffix}`;
    if (poLbl) poLbl.textContent = `Masukkan ke Rencana PO \u2022 ${suffix}`;
    const checkAll = document.getElementById('lowStockCheckAll');
    if (checkAll) checkAll.checked = total > 0 && visibleRows.every((p) => lowStockSelectedIds.has(p.id));
  }

  function renderLowStock(enriched) {
    const all = getLowStockWatchList(enriched);
    const validIds = new Set(all.map((p) => p.id));
    [...lowStockSelectedIds].forEach((id) => {
      if (!validIds.has(id)) lowStockSelectedIds.delete(id);
    });

    const outCount = all.filter((p) => p.metrics.lowStockAlertLevel === 'OUT_OF_STOCK').length;
    const lowCount = all.filter((p) => p.metrics.lowStockAlertLevel === 'LOW_STOCK').length;
    const nearCount = all.filter((p) => p.metrics.lowStockAlertLevel === 'NEAR_ROP').length;
    const unverifiedCount = all.filter((p) => !p.metrics.hasVerifiedOpname).length;
    const estCost = Planner.roundCurrency(all.reduce((s, p) => s + (Number(p.metrics.verifiedRecommendedCost) || 0), 0));

    const kpiEl = document.getElementById('lowStockKpis');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="kpi-card ${outCount ? 'danger' : ''}"><div class="kpi-label">Habis (0)</div><div class="kpi-value tabular-nums">${outCount} SKU</div><div class="kpi-sub">Stok efektif nol</div></div>
        <div class="kpi-card ${lowCount ? 'warning' : ''}"><div class="kpi-label">Menipis</div><div class="kpi-value tabular-nums">${lowCount} SKU</div><div class="kpi-sub">Di bawah batas manual / ROP</div></div>
        <div class="kpi-card"><div class="kpi-label">Mendekati ROP</div><div class="kpi-value tabular-nums">${nearCount} SKU</div><div class="kpi-sub">Segera siapkan PO</div></div>
        <div class="kpi-card ${unverifiedCount ? 'warning' : 'success'}"><div class="kpi-label">Belum Dicek Fisik</div><div class="kpi-value tabular-nums">${unverifiedCount} SKU</div><div class="kpi-sub">Estimasi kebutuhan ${formatRupiah(estCost)}</div></div>
      `;
    }

    const rows = getVisibleLowStockRows(enriched);
    const tbody = document.getElementById('lowStockTableBody');
    if (!tbody) return;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">${all.length ? 'Tidak ada item yang cocok dengan filter.' : 'Semua stok aman. Tidak ada item habis, menipis, atau mendekati ROP.'}</td></tr>`;
      updateLowStockBulkButtons(rows);
      return;
    }

    tbody.innerHTML = rows
      .map((p) => {
        const m = p.metrics;
        const meta = LOW_STOCK_LEVEL_META[m.lowStockAlertLevel] || LOW_STOCK_LEVEL_META.LOW_STOCK;
        const pendingTag = m.pendingPoQty > 0 ? `<div class="prod-sub" style="color:var(--info);">+${formatQty(m.pendingPoQty)} ${escapeHtml(p.unit)} PO berjalan</div>` : '';
        let physHtml;
        if (m.hasVerifiedOpname) {
          const variance = Number(p.lastOpnameVariance) || 0;
          const varCls = variance < 0 ? 'diff-neg' : variance > 0 ? 'diff-pos' : 'diff-zero';
          const varTxt = variance === 0 ? 'Cocok' : `${variance > 0 ? '+' : ''}${formatQty(variance)} selisih`;
          physHtml = `<strong>${formatQty(m.verifiedPhysicalQty)}</strong> ${escapeHtml(p.unit)}<div class="prod-sub"><span class="${varCls}">${varTxt}</span> \u2022 ${escapeHtml(String(p.lastOpnameVerifiedAt).slice(0, 10))}</div>`;
        } else if (p.lastOpnameVerifiedAt) {
          physHtml = '<span class="badge badge-neutral">Perlu cek ulang</span><div class="prod-sub">Verifikasi sudah kedaluwarsa</div>';
        } else {
          physHtml = '<span class="badge badge-neutral">Belum dicek</span>';
        }
        const ropBadge = m.ropTriggered
          ? '<span class="badge badge-reorder">ROP: Perlu restok</span>'
          : m.ropNearTriggered
            ? '<span class="badge badge-info">ROP: Mendekati</span>'
            : '<span class="badge badge-optimal">ROP: Aman</span>';
        const manualBadge = m.manualMinStock !== null
          ? (m.manualTriggered ? '<span class="badge badge-critical">Manual: \u2264 min</span>' : '<span class="badge badge-optimal">Manual: Aman</span>')
          : '';
        const minVal = p.manualMinStock === '' || p.manualMinStock === undefined || p.manualMinStock === null ? '' : p.manualMinStock;
        const modeOpts = [['hybrid', 'Hybrid'], ['rop', 'ROP'], ['manual', 'Manual']]
          .map(([v, l]) => `<option value="${v}" ${m.lowStockMode === v ? 'selected' : ''}>${l}</option>`)
          .join('');
        return `
          <tr data-id="${escapeHtml(p.id)}">
            <td class="col-center"><input type="checkbox" class="ls-row-check" data-id="${escapeHtml(p.id)}" ${lowStockSelectedIds.has(p.id) ? 'checked' : ''} /></td>
            <td><div class="prod-title">${escapeHtml(p.name)}</div><div class="prod-sub">${escapeHtml(p.sku)} \u2022 ${escapeHtml(p.supplier || '-')}</div></td>
            <td class="num tabular-nums"><strong>${formatQty(p.stock)}</strong> ${escapeHtml(p.unit)}${pendingTag}</td>
            <td class="num tabular-nums">${physHtml}</td>
            <td>
              <div class="ls-limit-edit">
                <select class="ls-mode-select" data-id="${escapeHtml(p.id)}" aria-label="Mode menipis ${escapeHtml(p.name)}">${modeOpts}</select>
                <input type="number" class="ls-min-input tabular-nums" data-id="${escapeHtml(p.id)}" min="0" step="any" value="${escapeHtml(String(minVal))}" placeholder="Min" aria-label="Batas minimum manual ${escapeHtml(p.name)}" />
              </div>
              <div class="prod-sub tabular-nums">ROP ${formatQty(m.reorderPoint)} \u2022 Safety ${formatQty(m.safetyStock)}</div>
              <div class="ls-badges">${ropBadge}${manualBadge}</div>
            </td>
            <td><span class="badge ${meta.cls}">${meta.label}</span><div class="prod-sub">${escapeHtml(getLowStockTriggerLabel(m.lowStockTriggerSource))}</div></td>
            <td class="num tabular-nums"><strong>${formatQty(m.verifiedRecommendedUnitQty)} ${escapeHtml(m.verifiedRecommendedUnit)}</strong><div class="prod-sub">${formatRupiah(m.verifiedRecommendedCost)}</div><div class="prod-sub">${m.hasVerifiedOpname ? 'Basis stok fisik' : 'Basis stok sistem'}</div></td>
            <td class="col-center ls-actions">
              <button type="button" class="btn btn-sm btn-outline btn-ls-opname" data-id="${escapeHtml(p.id)}">Cek Fisik</button>
              <button type="button" class="btn btn-sm btn-primary btn-ls-po" data-id="${escapeHtml(p.id)}">Ke Rencana PO</button>
            </td>
          </tr>`;
      })
      .join('');
    updateLowStockBulkButtons(rows);
  }

  function resolveLowStockTargetIds() {
    const enriched = getEnrichedProducts();
    const rows = getVisibleLowStockRows(enriched);
    const selected = rows.filter((p) => lowStockSelectedIds.has(p.id));
    return (selected.length ? selected : rows).map((p) => p.id);
  }

  function openPrePoOpname(ids) {
    const valid = (ids || []).filter((id) => state.products.some((p) => p.id === id));
    if (!valid.length) {
      showToast('Pilih minimal 1 item menipis/habis untuk dicek fisik.', 'warning');
      return;
    }
    opnameScopeIds = new Set(valid);
    if (!state.opnameDraft) {
      state.opnameDraft = { date: Store.todayIso(), officer: '', note: '', items: {} };
    }
    const actor = getActiveUserActor();
    state.opnameDraft.date = Store.todayIso();
    if (!state.opnameDraft.officer) state.opnameDraft.officer = actor.name || state.settings.defaultOfficer || '';
    state.opnameDraft.note = `Pre-PO Opname (${valid.length} item menipis/habis)`;
    persist();
    switchTab('opname');
    showToast(`Mode Pre-PO Opname: ${valid.length} item. Isi stok fisik lalu simpan verifikasi.`, 'info');
  }

  function exitPrePoOpname() {
    opnameScopeIds = null;
    if (state.opnameDraft && String(state.opnameDraft.note || '').startsWith('Pre-PO Opname')) {
      state.opnameDraft.note = '';
    }
    persist();
    renderActiveTab();
  }

  function savePrePoVerification({ goToPlanner = false } = {}) {
    if (!opnameScopeIds) return;
    guardPermission('inv_opname_input', 'Simpan Verifikasi Pre-PO Opname', (authorizedBy) => {
      const rows = scopeOpnameRows(computeOpnameRows(getEnrichedProducts()));
      const counted = rows.filter((r) => r.status !== 'UNCOUNTED');
      if (!counted.length) {
        showToast('Belum ada item yang dihitung fisiknya.', 'warning');
        return;
      }
      const uncounted = rows.length - counted.length;
      if (uncounted > 0 && !confirm(`Masih ada ${uncounted} item belum dihitung. Simpan verifikasi untuk ${counted.length} item yang sudah dihitung?`)) {
        return;
      }
      const diffCount = counted.filter((r) => r.status === 'DIFF').length;
      const syncStock = diffCount > 0 && confirm(`${diffCount} item punya selisih. OK = perbarui stok sistem sesuai fisik. Batal = hanya simpan verifikasi (stok sistem tidak diubah).`);
      const actor = getActiveUserActor();
      const nowIso = new Date().toISOString();
      const opDate = state.opnameDraft?.date || Store.todayIso();
      const summary = computeOpnameSummary(rows);

      counted.forEach((r) => {
        const prod = state.products.find((p) => p.id === r.productId);
        if (!prod) return;
        const systemBefore = Store.roundQty(Number(prod.stock) || 0);
        if (syncStock && Math.abs(systemBefore - r.physicalQty) >= 0.001) {
          const prevHpp = Number(prod.costPrice) || 0;
          const adj = Store.applyOpnameBatchAdjustment(state, prod, r.physicalQty, { date: opDate });
          const phySummary = r.multiUnitPhysical?.text || `${formatQty(r.physicalQty)} ${prod.unit}`;
          logMovement('OPNAME', prod, adj.delta, `Pre-PO Opname ${opDate} (Fisik: ${phySummary})`, {
            unitName: prod.unit,
            txQty: Math.abs(adj.delta),
            conversionQty: 1,
            txPrice: prevHpp,
            txBasePrice: prevHpp,
            hppMethod: prod.hppMethod || 'FEFO',
            prevStock: adj.prevStock,
            prevHpp,
            afterHpp: Number(prod.costPrice) || prevHpp,
          });
        }
        prod.lastOpnameVerifiedAt = nowIso;
        prod.lastOpnamePhysicalQty = r.physicalQty;
        prod.lastOpnameSystemQty = systemBefore;
        prod.lastOpnameVariance = Store.roundQty(r.physicalQty - systemBefore);
        prod.lastOpnameBy = actor.name || '';
        prod.lastOpnameSyncedToStock = Boolean(syncStock);
        if (state.opnameDraft?.items) delete state.opnameDraft.items[r.productId];
      });

      const opId = Store.uid('op');
      state.opnameHistory.push({
        id: opId,
        type: 'PRE_PO',
        date: opDate,
        officer: state.opnameDraft?.officer || actor.name || state.settings.defaultOfficer,
        officerRole: actor.role,
        officerJabatan: actor.jabatan,
        authorizedBy: authorizedBy ? `${authorizedBy.nama} (${authorizedBy.role})` : '',
        note: state.opnameDraft?.note || 'Pre-PO Opname',
        totalSkus: summary.totalSkus,
        counted: summary.counted,
        matchedCount: summary.matchedCount,
        diffCount: summary.diffCount,
        totalVarianceQty: summary.totalVarianceQty,
        totalVarianceValue: summary.totalVarianceValue,
        totalSystemValue: summary.totalSystemValue,
        totalPhysicalValue: summary.totalPhysicalValue,
        stockUpdated: Boolean(syncStock),
        items: counted,
      });
      recordAuditLog({
        module: 'OPNAME',
        action: 'PRE_PO_VERIFY',
        refNo: opId,
        summary: `Verifikasi Pre-PO Opname ${counted.length} item (${diffCount} selisih, ${formatRupiah(summary.totalVarianceValue)}, stok sistem diperbarui: ${syncStock ? 'Ya' : 'Tidak'})`,
        authorizedBy,
      });
      const verifiedIds = counted.map((r) => r.productId);
      opnameScopeIds = null;
      if (state.opnameDraft) state.opnameDraft.note = '';
      persist();
      if (goToPlanner) {
        const refreshed = getEnrichedProducts().filter((p) => verifiedIds.includes(p.id) && p.metrics.isLowStockWatch);
        if (refreshed.length) {
          addLowStockItemsToPlannerDraft(refreshed.map((p) => p.id));
          return;
        }
      }
      showToast(`Verifikasi Pre-PO tersimpan untuk ${counted.length} item. Saran order kini memakai stok fisik terverifikasi.`);
      switchTab('lowstock');
    });
  }

  function addLowStockItemsToPlannerDraft(ids) {
    const targets = getEnrichedProducts().filter((p) => (ids || []).includes(p.id));
    if (!targets.length) {
      showToast('Tidak ada item menipis/habis untuk dimasukkan ke Rencana PO.', 'warning');
      return;
    }
    const unverified = targets.filter((p) => !p.metrics.hasVerifiedOpname);
    if (unverified.length) {
      if (!isAdminOrOwnerRole()) {
        showToast(`${unverified.length} item belum dicek fisik. Lakukan Cek Fisik (Pre-PO Opname) dahulu; hanya Owner/Admin yang dapat melanjutkan tanpa cek fisik.`, 'warning');
        return;
      }
      if (!confirm(`${unverified.length} dari ${targets.length} item belum dicek fisik (qty memakai stok sistem). Lanjutkan ke Rencana PO tanpa cek fisik?`)) {
        return;
      }
    }
    targets.forEach((p) => {
      const m = p.metrics;
      const prev = plannerSelection[p.id] || {};
      plannerSelection[p.id] = Object.assign({}, prev, {
        selected: true,
        orderQty: Store.roundQty(m.verifiedRecommendedUnitQty > 0 ? m.verifiedRecommendedUnitQty : 1),
        unitName: m.verifiedRecommendedUnit || m.recommendedUnit || p.unit || 'Pcs',
        supplierOverride: prev.supplierOverride || '',
        manualAdded: true,
        fromLowStock: true,
      });
    });
    plannerInitialized = true;
    recordAuditLog({
      module: 'PO',
      action: 'PO_DRAFT_FROM_LOWSTOCK',
      refNo: 'RENCANA-PO',
      summary: `${targets.length} item menipis/habis masuk Rencana PO (${targets.length - unverified.length} berbasis stok fisik terverifikasi).`,
    });
    persist();
    lowStockSelectedIds.clear();
    switchTab('planner');
    showToast(`${targets.length} item masuk Draft PO (Planner). Periksa supplier & qty lalu terbitkan PO.`);
  }

  function renderPoShortageLog() {
    const tbody = document.getElementById('poShortageBody');
    if (!tbody) return;
    const logs = (state.poShortageLogs || []).slice().reverse();
    const filter = document.getElementById('poShortageStatusFilter')?.value || 'OPEN';
    const filtered = filter === 'ALL' ? logs : logs.filter((l) => l.status === filter);
    const openCount = getOpenShortageLogs().length;
    const badge = document.getElementById('poShortageCountBadge');
    if (badge) {
      badge.textContent = String(openCount);
      badge.hidden = openCount === 0;
    }
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Belum ada item tidak datang / kurang pada filter ini.</td></tr>';
      return;
    }
    const statusMap = {
      OPEN: '<span class="badge badge-critical">Belum ditangani</span>',
      SOURCED_ALT: '<span class="badge badge-info">Cari supplier lain</span>',
      RESOLVED: '<span class="badge badge-optimal">Selesai</span>',
    };
    tbody.innerHTML = filtered
      .map((l) => {
        const reasonTxt = l.reason === 'TIDAK_DATANG' ? 'Tidak datang' : 'Qty kurang';
        const alt = l.altSupplierName
          ? `<div class="prod-sub">Alternatif: ${escapeHtml(l.altSupplierName)}${l.altPoNumber ? ` (${escapeHtml(l.altPoNumber)})` : ''}</div>`
          : '';
        const note = l.note ? `<div class="prod-sub">${escapeHtml(l.note)}</div>` : '';
        const actions = l.status === 'RESOLVED'
          ? '<span class="muted">-</span>'
          : `<div class="po-shortage-actions">
              <button type="button" class="btn btn-sm btn-primary btn-shortage-alt" data-id="${escapeHtml(l.id)}">Cari di Supplier Lain</button>
              <button type="button" class="btn btn-sm btn-outline btn-shortage-resolve" data-id="${escapeHtml(l.id)}">Tandai Selesai</button>
            </div>`;
        return `
          <tr>
            <td class="tabular-nums" style="white-space:nowrap;">${escapeHtml(l.date)}</td>
            <td><strong>${escapeHtml(l.poNumber)}</strong><div class="prod-sub">${escapeHtml(l.supplierName)}</div></td>
            <td><div class="prod-title">${escapeHtml(l.name)}</div><div class="prod-sub">${escapeHtml(l.sku)}</div></td>
            <td class="num tabular-nums">${formatQty(l.orderedQty)} ${escapeHtml(l.unit)}</td>
            <td class="num tabular-nums">${formatQty(l.receivedQty)} ${escapeHtml(l.unit)}</td>
            <td class="num tabular-nums"><strong class="diff-neg">${formatQty(l.shortageQty)} ${escapeHtml(l.unit)}</strong></td>
            <td class="num tabular-nums">${formatRupiah(l.poPriceSnapshot)}<div class="prod-sub">/ ${escapeHtml(l.unit)}</div></td>
            <td>${escapeHtml(reasonTxt)} ${statusMap[l.status] || ''}${alt}${note}</td>
            <td class="col-center">${actions}</td>
          </tr>`;
      })
      .join('');
  }

  function searchAlternativeSupplierForShortage(logId) {
    const log = (state.poShortageLogs || []).find((l) => l.id === logId);
    if (!log) return;
    const prod = state.products.find((p) => p.id === log.productId);
    if (!prod) {
      showToast('Item tidak ditemukan di Daftar Item.', 'warning');
      return;
    }
    const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
    const conv = getPlannerProductUnitConversion(prod, log.unit);
    const matchedUnit = (prod.units || []).find((u) => String(u.unitName).toLowerCase() === String(log.unit).toLowerCase()) || null;
    const options = buildProductAgentOptions(prod, bestOffers, conv, matchedUnit)
      .filter((o) => String(o.supplierName).trim().toLowerCase() !== String(log.supplierName).trim().toLowerCase())
      .sort((a, b) => a.unitCost - b.unitCost);
    const alt = options[0] || null;
    plannerSelection[prod.id] = Object.assign({}, plannerSelection[prod.id] || {}, {
      selected: true,
      orderQty: Store.roundQty(Math.max(0.01, log.shortageQty)),
      unitName: log.unit,
      supplierOverride: alt ? alt.supplierName : '',
      manualAdded: true,
      fromShortage: log.id,
    });
    plannerInitialized = true;
    log.status = 'SOURCED_ALT';
    log.altSupplierName = alt ? alt.supplierName : '';
    recordAuditLog({
      module: 'PO',
      action: 'PO_SHORTAGE_ALT_SUPPLIER',
      refNo: log.poNumber,
      summary: `${log.name}: kurang ${formatQty(log.shortageQty)} ${log.unit} dari ${log.supplierName}; draft PO alternatif ${alt ? `ke ${alt.supplierName} (${formatRupiah(alt.unitCost)}/${log.unit})` : 'dibuat tanpa supplier alternatif, pilih manual di Planner'}.`,
    });
    persist();
    switchTab('planner');
    showToast(
      alt
        ? `Draft PO ${log.name} dibuat ke ${alt.supplierName} (${formatRupiah(alt.unitCost)}/${log.unit}). Bandingkan harga di Planner.`
        : `Belum ada supplier alternatif tercatat untuk ${log.name}. Pilih supplier & bandingkan harga di Planner.`,
      alt ? 'success' : 'info'
    );
  }

  function resolveShortageLog(logId) {
    const log = (state.poShortageLogs || []).find((l) => l.id === logId);
    if (!log) return;
    log.status = 'RESOLVED';
    log.resolvedAt = new Date().toISOString();
    recordAuditLog({
      module: 'PO',
      action: 'PO_SHORTAGE_RESOLVE',
      refNo: log.poNumber,
      summary: `Item tidak datang ${log.name} (${formatQty(log.shortageQty)} ${log.unit}) ditandai selesai.`,
    });
    persist();
    renderActiveTab();
  }

  // ==================== INVENTORY PLANNER & COMPARE ====================
  function getAgentSourceBadgeClass(sourceType) {
    if (sourceType === 'OFFER') return 'is-offer';
    if (sourceType === 'HISTORY_CHEAPEST' || sourceType === 'HISTORY_LAST') return 'is-history';
    if (sourceType === 'MANUAL') return 'is-manual';
    return 'is-master';
  }

  function buildProductAgentOptions(p, bestOffers, conv = 1, matchedUnit = null) {
    const offerGroup = bestOffers?.[p.id];
    const seen = new Set();
    const list = [];

    function pushOpt(opt) {
      const name = String(opt?.supplierName || '').trim();
      if (!name) return;
      const lower = name.toLowerCase();
      if (seen.has(lower)) return;
      seen.add(lower);
      list.push(opt);
    }

    (offerGroup?.all || []).forEach((entry) => {
      const basePrice = Math.max(0, Number(entry.effectiveUnitPrice) || Number(entry.buyPrice) || 0);
      pushOpt({
        supplierName: entry.supplierName,
        basePrice,
        unitCost: Planner.roundCurrency(basePrice * conv),
        sourceType: entry.sourceType || 'OFFER',
        sourceLabel: entry.sourceLabel || 'Penawaran Agen',
        bonusRule: entry.bonusRule || '',
        purchaseDate: entry.purchaseDate || '',
        lastBuyPrice: entry.lastBuyPrice ?? null,
        lastBuyDate: entry.lastBuyDate || '',
      });
    });

    const masterUnitCost =
      matchedUnit && matchedUnit.unitCostPrice !== undefined && matchedUnit.unitCostPrice !== null
        ? Planner.roundCurrency(Number(matchedUnit.unitCostPrice) || 0)
        : Planner.roundCurrency((Number(p.costPrice) || 0) * conv);
    const masterBaseCost = Math.max(0, Number(p.costPrice) || 0);

    if (p.supplier && p.supplier !== 'Tanpa Supplier') {
      pushOpt({
        supplierName: p.supplier,
        basePrice: masterBaseCost,
        unitCost: masterUnitCost,
        sourceType: 'MASTER',
        sourceLabel: 'Master Item',
        bonusRule: '',
        purchaseDate: '',
      });
    }

    (state.suppliers || [])
      .slice()
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
      .forEach((s) => {
        if (!s?.name) return;
        pushOpt({
          supplierName: s.name,
          basePrice: masterBaseCost,
          unitCost: masterUnitCost,
          sourceType: 'SUPPLIER_MASTER',
          sourceLabel: 'Daftar Supplier',
          bonusRule: '',
          purchaseDate: '',
        });
      });

    if (!list.length) {
      pushOpt({
        supplierName: p.supplier || 'Tanpa Supplier',
        basePrice: masterBaseCost,
        unitCost: masterUnitCost,
        sourceType: 'MASTER',
        sourceLabel: 'Master Item',
        bonusRule: '',
        purchaseDate: '',
      });
    }

    return list;
  }

  function resolvePlannerOrderEntry(p, sel, bestOffers) {
    const units = (p.units || []).length
      ? p.units
      : [{ unitName: p.unit || 'Pcs', conversionQty: 1, unitCostPrice: p.costPrice }];
    const targetUnitName = (sel?.unitName || p.unit || units[0]?.unitName || 'Pcs').trim();
    const matchedUnit = units.find((u) => String(u.unitName).toLowerCase() === targetUnitName.toLowerCase());
    const conv = matchedUnit ? Math.max(0.001, Number(matchedUnit.conversionQty) || 1) : 1;
    const offerGroup = bestOffers?.[p.id];
    const cheapest = offerGroup?.cheapest || null;
    const runnerUp = offerGroup?.runnerUp || null;
    const agentOptions = buildProductAgentOptions(p, bestOffers, conv, matchedUnit);

    const overrideSup = String(sel?.supplierOverride || '').trim();
    let chosenOpt = null;
    if (overrideSup) {
      chosenOpt =
        agentOptions.find((o) => o.supplierName.toLowerCase() === overrideSup.toLowerCase()) || {
          supplierName: overrideSup,
          basePrice: Math.max(0, Number(p.costPrice) || 0),
          unitCost:
            matchedUnit && matchedUnit.unitCostPrice !== undefined && matchedUnit.unitCostPrice !== null
              ? Planner.roundCurrency(Number(matchedUnit.unitCostPrice) || 0)
              : Planner.roundCurrency((Number(p.costPrice) || 0) * conv),
          sourceType: 'MANUAL',
          sourceLabel: 'Pilihan Manual',
          bonusRule: '',
        };
    } else if (cheapest) {
      chosenOpt =
        agentOptions.find((o) => o.supplierName.toLowerCase() === cheapest.supplierName.toLowerCase()) ||
        agentOptions[0];
    } else {
      chosenOpt = agentOptions[0];
    }

    const isOverride = Boolean(
      overrideSup && (!cheapest || overrideSup.toLowerCase() !== cheapest.supplierName.toLowerCase())
    );
    const sourceType = isOverride && chosenOpt.sourceType === 'SUPPLIER_MASTER' ? 'MANUAL' : chosenOpt.sourceType;
    const sourceLabel = chosenOpt.sourceLabel || 'Master Item';

    return {
      units,
      unitObj: matchedUnit || null,
      unitName: matchedUnit?.unitName || targetUnitName,
      conversionQty: conv,
      effectiveSup: chosenOpt.supplierName,
      unitCost: chosenOpt.unitCost,
      basePrice: chosenOpt.basePrice,
      sourceType,
      sourceLabel,
      bonusRule: chosenOpt.bonusRule || '',
      purchaseDate: chosenOpt.purchaseDate || '',
      isOverride,
      cheapest,
      runnerUp,
      agentOptions,
    };
  }

  function getPlannerProductUnitConversion(prod, unitName) {
    if (!prod) return 1;
    const units = Array.isArray(prod.units) && prod.units.length
      ? prod.units
      : [{ unitName: prod.unit || 'Pcs', conversionQty: 1 }];
    const target = String(unitName || prod.unit || '').trim().toLowerCase();
    const matched = units.find((u) => String(u.unitName || '').trim().toLowerCase() === target);
    return matched ? Math.max(0.001, Number(matched.conversionQty) || 1) : 1;
  }

  function applyPlannerUnitChange(pid, nextUnitName) {
    const p = state.products.find((x) => x.id === pid);
    if (!p || !nextUnitName) return;
    const prev = plannerSelection[pid] || {
      selected: true,
      orderQty: 1,
      unitName: p.unit || 'Pcs',
      supplierOverride: '',
      manualAdded: false,
    };
    const prevConv = getPlannerProductUnitConversion(p, prev.unitName || p.unit || 'Pcs');
    const nextConv = getPlannerProductUnitConversion(p, nextUnitName);
    const convertedQty = Planner.convertOrderQtyForUnitChange(prev.orderQty || 1, prevConv, nextConv);
    plannerSelection[pid] = Object.assign({}, prev, {
      selected: true,
      unitName: nextUnitName,
      orderQty: Store.roundQty(Math.max(0.01, convertedQty || 1)),
    });
    renderPlanner(getEnrichedProducts());
  }

  function populatePlannerManualAddOptions(enriched) {
    const prodSel = document.getElementById('plannerManualProduct');
    const supSel = document.getElementById('plannerManualSupplier');
    const popupSupSel = document.getElementById('plannerPopupSupplierFilter');
    const list = (enriched || getEnrichedProducts()).slice().sort((a, b) => a.name.localeCompare(b.name));

    if (prodSel) {
      const prevPid = prodSel.value || plannerManualSelectedProductId;
      if (!list.length) {
        prodSel.innerHTML = '<option value="">(Tidak ada item)</option>';
      } else {
        prodSel.innerHTML =
          '<option value="">(Pilih item...)</option>' +
          list
            .map((p) => `<option value="${p.id}">[${escapeHtml(p.sku)}] ${escapeHtml(p.name)} — Stok: ${formatQty(p.stock)} ${escapeHtml(p.unit)} (${escapeHtml(p.supplier)})</option>`)
            .join('');
        if (prevPid && list.some((x) => x.id === prevPid)) {
          prodSel.value = prevPid;
        } else {
          prodSel.value = '';
        }
      }
    }

    const supNames = getAllSupplierNames(list).filter(
      (s) => s && s !== 'Tanpa Supplier' && s.toLowerCase() !== 'belum ada pembelian'
    );
    if (popupSupSel) {
      const prevPopupSup = plannerPopupSupplierFilter || popupSupSel.value || 'ALL';
      popupSupSel.innerHTML =
        '<option value="ALL">Semua Supplier / Agen</option>' +
        '<option value="__NO_PURCHASE__">Belum Ada Pembelian</option>' +
        supNames.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
      const validVal =
        prevPopupSup === 'ALL' || prevPopupSup === '__NO_PURCHASE__' || supNames.includes(prevPopupSup)
          ? prevPopupSup
          : 'ALL';
      popupSupSel.value = validVal;
      plannerPopupSupplierFilter = validVal;
    }

    if (supSel) {
      syncPlannerManualSupplierOptions(list);
    }

    syncPlannerManualUnitSelect({ preserveUnit: true });
    updatePlannerManualPreview(list);
    if (plannerPopupOpen) {
      renderPlannerManualPopup(list);
    }
  }

  function syncPlannerManualSupplierOptions(enriched = null) {
    const supSel = document.getElementById('plannerManualSupplier');
    const prodSel = document.getElementById('plannerManualProduct');
    const unitSel = document.getElementById('plannerManualUnit');
    if (!supSel) return;
    const pool = enriched || getEnrichedProducts();
    const pid = (prodSel?.value || plannerManualSelectedProductId || '').trim();
    const prod = pool.find((x) => x.id === pid) || null;
    const prevSup = supSel.value;
    const supNames = getAllSupplierNames(pool);

    if (prod) {
      const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
      const unitName = unitSel?.value || prod.metrics?.defaultOrderUnit || prod.unit || 'Pcs';
      const resolved = resolvePlannerOrderEntry(prod, { unitName, supplierOverride: '' }, bestOffers);
      const best = resolved.cheapest;
      const defaultLabel = best
        ? `(Termurah: ${best.supplierName} — ${formatRupiah(resolved.unitCost)}/${resolved.unitName})`
        : `(Ikut Supplier: ${resolved.effectiveSup} — ${formatRupiah(resolved.unitCost)}/${resolved.unitName})`;
      const agentMap = new Map(resolved.agentOptions.map((o) => [o.supplierName.toLowerCase(), o]));
      supSel.innerHTML =
        `<option value="">${escapeHtml(defaultLabel)}</option>` +
        supNames
          .map((s) => {
            const opt = agentMap.get(s.toLowerCase());
            const suffix = opt ? ` — ${formatRupiah(opt.unitCost)} (${opt.sourceLabel})` : '';
            return `<option value="${escapeHtml(s)}">${escapeHtml(s)}${escapeHtml(suffix)}</option>`;
          })
          .join('');
    } else {
      supSel.innerHTML =
        '<option value="">(Ikut Supplier Termurah / Terakhir)</option>' +
        supNames.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    }

    if (prevSup && supNames.includes(prevSup)) {
      supSel.value = prevSup;
    } else {
      supSel.value = '';
    }
  }

  function syncPlannerManualUnitSelect({ preferWholesale = false, preserveUnit = false } = {}) {
    const prodSel = document.getElementById('plannerManualProduct');
    const unitSel = document.getElementById('plannerManualUnit');
    if (!prodSel || !unitSel) return;
    const pid = (prodSel.value || plannerManualSelectedProductId || '').trim();
    const p = state.products.find((x) => x.id === pid);
    if (!p) {
      unitSel.innerHTML = buildUnitSelectOptionsHtml('Pcs');
      return;
    }
    const prevUnit = preserveUnit ? unitSel.value : '';
    const wholesaleUnit = preferWholesale ? Planner.getPreferredWholesaleUnit(p) : null;
    const targetUnit = prevUnit || wholesaleUnit?.unitName || p.unit || 'Pcs';
    unitSel.innerHTML = buildProductAndMasterUnitOptionsHtml(p, targetUnit, { showConvDetail: false });
    if (targetUnit) {
      ensureSelectHasOption(unitSel, targetUnit);
    }
  }

  function updatePlannerManualPreview(enriched = null) {
    const previewEl = document.getElementById('plannerManualPricePreview');
    const metaEl = document.getElementById('plannerManualSelectedMeta');
    const prodSel = document.getElementById('plannerManualProduct');
    const unitSel = document.getElementById('plannerManualUnit');
    const qtyEl = document.getElementById('plannerManualQty');
    const supSel = document.getElementById('plannerManualSupplier');
    const pool = enriched || getEnrichedProducts();
    const pid = (prodSel?.value || plannerManualSelectedProductId || '').trim();
    const prod = pool.find((x) => x.id === pid) || null;

    if (!prod) {
      if (previewEl) previewEl.innerHTML = '<strong>Rp 0,00</strong><span class="preview-sub">Belum ada item dipilih</span>';
      if (metaEl) metaEl.textContent = 'Ketik SKU / nama barang lalu pilih dari pop-up pencarian instan.';
      return;
    }
    const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
    const unitName = (unitSel?.value || prod.unit || 'Pcs').trim();
    const supplierOverride = (supSel?.value || '').trim();
    const qty = Math.max(0.01, Number(qtyEl?.value) || 1);
    const resolved = resolvePlannerOrderEntry(prod, { unitName, supplierOverride }, bestOffers);
    const sub = Planner.roundCurrency(qty * resolved.unitCost);

    if (previewEl) {
      previewEl.innerHTML = `<strong>${formatRupiah(sub)}</strong><span class="preview-sub">${formatRupiah(resolved.unitCost)} / ${escapeHtml(resolved.unitName)}</span>`;
    }
    if (metaEl) {
      metaEl.innerHTML = `Dipilih: <strong>[${escapeHtml(prod.sku)}] ${escapeHtml(prod.name)}</strong> &bull; Stok: <strong>${formatQty(prod.stock)} ${escapeHtml(prod.unit)}</strong> &bull; Agen: ${escapeHtml(resolved.effectiveSup)} (${escapeHtml(resolved.sourceLabel)})`;
    }
  }

  function getPurchasedProductIdsSet() {
    const set = new Set();
    (state.purchases || []).forEach((pur) => {
      (pur?.items || []).forEach((it) => {
        if (it?.productId) set.add(it.productId);
      });
    });
    return set;
  }

  function openPlannerManualPopup(enriched = null, { focusSearch = false } = {}) {
    const popup = document.getElementById('plannerManualSearchPopup');
    if (!popup) return;
    const pool = enriched || getEnrichedProducts();
    const popupSupSel = document.getElementById('plannerPopupSupplierFilter');
    if (popupSupSel && (!popupSupSel.innerHTML || popupSupSel.options?.length <= 2)) {
      populatePlannerManualAddOptions(pool);
    }
    const modalSearchEl = document.getElementById('plannerModalSearchInput');
    const triggerSearchEl = document.getElementById('plannerManualSearch');
    const selectedProd = plannerManualSelectedProductId ? pool.find((x) => x.id === plannerManualSelectedProductId) : null;
    const selectedFormatted = selectedProd ? `[${selectedProd.sku}] ${selectedProd.name}` : '';
    if (modalSearchEl && !plannerPopupOpen) {
      const trigVal = (triggerSearchEl?.value || '').trim();
      modalSearchEl.value = trigVal && trigVal !== selectedFormatted ? trigVal : '';
    }
    plannerPopupOpen = true;
    openModal('plannerManualSearchPopup');
    renderPlannerManualPopup(pool);
    if (focusSearch) {
      const focusTarget = modalSearchEl || triggerSearchEl;
      if (focusTarget) {
        focusNoScroll(focusTarget);
        if (typeof focusTarget.setSelectionRange === 'function') {
          const len = String(focusTarget.value || '').length;
          try {
            focusTarget.setSelectionRange(len, len);
          } catch (_) {}
        }
      }
    }
  }

  function closePlannerManualPopup() {
    plannerPopupOpen = false;
    const modalSearchEl = document.getElementById('plannerModalSearchInput');
    if (modalSearchEl) modalSearchEl.value = '';
    closeModal('plannerManualSearchPopup');
  }

  function renderPlannerManualPopup(enriched = null) {
    const popup = document.getElementById('plannerManualSearchPopup');
    const listEl = document.getElementById('plannerPopupList');
    const countEl = document.getElementById('plannerPopupCount');
    const filterWrap = document.getElementById('plannerPopupFilters');
    const modalSearchEl = document.getElementById('plannerModalSearchInput');
    const searchEl = document.getElementById('plannerManualSearch');
    if (!popup || !listEl) return;

    if (filterWrap && typeof filterWrap.querySelectorAll === 'function') {
      filterWrap.querySelectorAll('.planner-pf-chip').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset?.popupFilter === plannerPopupStatusFilter);
      });
    }

    const pool = enriched || getEnrichedProducts();
    const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
    const purchasedPids = getPurchasedProductIdsSet();
    const selectedProd = plannerManualSelectedProductId ? pool.find((x) => x.id === plannerManualSelectedProductId) : null;
    const selectedFormatted = selectedProd ? `[${selectedProd.sku}] ${selectedProd.name}` : '';
    const modalVal = (modalSearchEl?.value || '').trim();
    const triggerVal = (searchEl?.value || '').trim();
    const rawSearch = modalSearchEl ? modalVal : (triggerVal !== selectedFormatted ? triggerVal : '');
    const q = rawSearch ? rawSearch.toLowerCase() : '';

    const filtered = pool
      .map((p) => {
        const defUnit = p.metrics?.defaultOrderUnit || p.unit || 'Pcs';
        const resolved = resolvePlannerOrderEntry(p, { unitName: defUnit, supplierOverride: '' }, bestOffers);
        const normProdSup = String(p.supplier || '').trim().toLowerCase();
        const isUnassignedSup = !normProdSup || normProdSup === 'tanpa supplier' || normProdSup === 'belum ada pembelian';
        const hasNoPurchase = isUnassignedSup && !purchasedPids.has(p.id) && !resolved.cheapest;
        return { p, resolved, hasNoPurchase };
      })
      .filter(({ p, resolved, hasNoPurchase }) => {
        if (plannerPopupStatusFilter === 'CRITICAL' && p.metrics.status !== 'CRITICAL') return false;
        if (plannerPopupStatusFilter === 'NEED_RESTOCK' && p.metrics.status !== 'CRITICAL' && p.metrics.status !== 'REORDER') return false;
        if (plannerPopupStatusFilter === 'OVERSTOCK' && p.metrics.status !== 'OVERSTOCK') return false;
        if (plannerPopupSupplierFilter === '__NO_PURCHASE__') {
          if (!hasNoPurchase) return false;
        } else if (plannerPopupSupplierFilter !== 'ALL') {
          if (hasNoPurchase) return false;
          const targetSup = plannerPopupSupplierFilter.toLowerCase();
          if (
            String(p.supplier || '').toLowerCase() !== targetSup &&
            String(resolved.effectiveSup || '').toLowerCase() !== targetSup
          ) {
            return false;
          }
        }
        if (q) {
          const agenSearch = hasNoPurchase ? 'belum ada pembelian' : `${p.supplier || ''} ${resolved.effectiveSup || ''}`;
          const hay = `${p.sku} ${p.barcode || ''} ${p.name} ${p.brand || ''} ${p.category || ''} ${agenSearch}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    const prio = { CRITICAL: 0, REORDER: 1, OPTIMAL: 2, OVERSTOCK: 3 };
    filtered.sort((a, b) => prio[a.p.metrics.status] - prio[b.p.metrics.status] || a.p.name.localeCompare(b.p.name));

    const displayList = filtered.slice(0, 80);
    plannerPopupItems = displayList;
    if (plannerPopupActiveIndex >= displayList.length) plannerPopupActiveIndex = 0;
    if (plannerPopupActiveIndex < 0) plannerPopupActiveIndex = 0;

    if (countEl) {
      countEl.textContent = filtered.length > displayList.length
        ? `${displayList.length} dari ${filtered.length} item`
        : `${filtered.length} item`;
    }

    if (!displayList.length) {
      listEl.innerHTML = '<div class="empty-state" style="padding:1.25rem;">Tidak ada produk yang cocok dengan pencarian atau filter.</div>';
      return;
    }

    listEl.innerHTML = displayList
      .map(({ p, resolved, hasNoPurchase }, idx) => {
        const m = p.metrics;
        const activeCls = idx === plannerPopupActiveIndex ? ' is-active' : '';
        const stockText = `Stok: ${formatQty(p.stock)} ${escapeHtml(p.unit)}`;
        const agenLabel = hasNoPurchase
          ? 'Belum Ada Pembelian'
          : `${escapeHtml(resolved.effectiveSup)} (${escapeHtml(resolved.sourceLabel)})`;
        return `
          <button type="button" class="planner-popup-item${activeCls}" role="option" aria-selected="${idx === plannerPopupActiveIndex ? 'true' : 'false'}" data-id="${escapeHtml(p.id)}" data-idx="${idx}">
            <div class="planner-popup-item-top">
              <span class="planner-popup-item-title"><span class="planner-popup-sku">[${escapeHtml(p.sku)}]</span> ${escapeHtml(p.name)}</span>
              ${getStatusBadge(m.status, m.statusLabel)}
            </div>
            <div class="planner-popup-item-meta">
              <span><strong>${stockText}</strong> &bull; Agen: ${agenLabel}</span>
              <span class="planner-popup-price tabular-nums">${formatRupiah(resolved.unitCost)} / ${escapeHtml(resolved.unitName)}</span>
            </div>
          </button>
        `;
      })
      .join('');

    if (typeof listEl.querySelector === 'function') {
      const activeEl = listEl.querySelector('.planner-popup-item.is-active');
      if (activeEl && typeof activeEl.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function selectPlannerManualProduct(productId, { focusQty = true } = {}) {
    const enriched = getEnrichedProducts();
    const prod = enriched.find((x) => x.id === productId);
    if (!prod) return;

    plannerManualSelectedProductId = prod.id;
    const prodSel = document.getElementById('plannerManualProduct');
    const searchEl = document.getElementById('plannerManualSearch');
    const qtyEl = document.getElementById('plannerManualQty');
    const supSel = document.getElementById('plannerManualSupplier');

    if (prodSel) {
      ensureSelectHasOption(prodSel, prod.id);
      prodSel.value = prod.id;
    }
    if (searchEl) {
      searchEl.value = `[${prod.sku}] ${prod.name}`;
    }
    closePlannerManualPopup();
    syncPlannerManualUnitSelect({
      preferWholesale: !plannerManualUnitTouched,
      preserveUnit: plannerManualUnitTouched,
    });
    if (supSel) {
      supSel.value = '';
      syncPlannerManualSupplierOptions(enriched);
    }
    if (qtyEl && !(Number(qtyEl.value) > 0)) {
      qtyEl.value = '1';
    }
    updatePlannerManualPreview(enriched);

    if (focusQty && qtyEl) {
      focusNoScroll(qtyEl);
      if (typeof qtyEl.select === 'function') qtyEl.select();
    }
  }

  function confirmManualPlannerAdd() {
    const manualProdEl = document.getElementById('plannerManualProduct');
    const searchEl = document.getElementById('plannerManualSearch');
    const unitSel = document.getElementById('plannerManualUnit');
    const qtyEl = document.getElementById('plannerManualQty');
    const supEl = document.getElementById('plannerManualSupplier');

    const pid = (manualProdEl?.value || plannerManualSelectedProductId || (plannerPopupOpen && plannerPopupItems[plannerPopupActiveIndex]?.p?.id) || '').trim();
    const prod = state.products.find((p) => p.id === pid);
    if (!prod) {
      showToast('Pilih produk terlebih dahulu dari pencarian item.', 'warning');
      if (searchEl) focusNoScroll(searchEl);
      return;
    }

    const unitName = (unitSel ? unitSel.value : prod.unit) || prod.unit || 'Pcs';
    const orderQty = Store.roundQty(Math.max(0.01, Number(qtyEl ? qtyEl.value : 1) || 1));
    const supplierOverride = supEl ? supEl.value.trim() : '';

    plannerSelection[prod.id] = {
      selected: true,
      orderQty,
      unitName,
      supplierOverride,
      manualAdded: true,
    };

    plannerManualSelectedProductId = '';
    plannerManualUnitTouched = false;
    if (manualProdEl) manualProdEl.value = '';
    if (searchEl) searchEl.value = '';
    if (qtyEl) qtyEl.value = '1';
    if (supEl) supEl.value = '';
    closePlannerManualPopup();

    showToast(`"${prod.name}" (${formatQty(orderQty)} ${unitName}) masuk ke Draft PO.`);
    renderPlanner(getEnrichedProducts());
  }

  function renderPlannerManualDraftTable(enriched, bestOffers) {
    const tbody = document.getElementById('plannerManualDraftBody');
    const countBadge = document.getElementById('plannerDraftCountBadge');
    const subBadge = document.getElementById('plannerDraftSubtotalBadge');
    if (!tbody) return;

    const draftRows = enriched
      .filter((p) => plannerSelection[p.id]?.selected && plannerSelection[p.id]?.orderQty > 0)
      .sort((a, b) => {
        const aMan = plannerSelection[a.id]?.manualAdded ? -1 : 0;
        const bMan = plannerSelection[b.id]?.manualAdded ? -1 : 0;
        if (aMan !== bMan) return aMan - bMan;
        return a.name.localeCompare(b.name);
      });

    let totalDraftBudget = 0;
    draftRows.forEach((p) => {
      const sel = plannerSelection[p.id];
      const resolved = resolvePlannerOrderEntry(p, sel, bestOffers);
      totalDraftBudget = Planner.roundCurrency(totalDraftBudget + sel.orderQty * resolved.unitCost);
    });

    if (countBadge) countBadge.textContent = `${draftRows.length} SKU`;
    if (subBadge) subBadge.textContent = formatRupiah(totalDraftBudget);

    if (!draftRows.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Belum ada item di Draft PO. Cari dan tambahkan item pada kolom di atas, atau buka Rekomendasi Belanja di bawah.</td></tr>';
      return;
    }

    tbody.innerHTML = draftRows
      .map((p) => {
        const sel = plannerSelection[p.id];
        const resolved = resolvePlannerOrderEntry(p, sel, bestOffers);
        const unitCost = resolved.unitCost;
        const subTotal = Planner.roundCurrency(sel.orderQty * unitCost);
        const best = resolved.cheapest;
        const badgeCls = getAgentSourceBadgeClass(resolved.sourceType);
        const supOptsHtml = resolved.agentOptions
          .map((opt) => {
            const isSel = opt.supplierName.toLowerCase() === String(resolved.effectiveSup || '').toLowerCase();
            const isBestMark = best && opt.supplierName.toLowerCase() === best.supplierName.toLowerCase() ? ' (Termurah)' : '';
            return `<option value="${escapeHtml(opt.supplierName)}" ${isSel ? 'selected' : ''}>${escapeHtml(opt.supplierName)}${isBestMark}</option>`;
          })
          .join('');
        const fullSupTitle = `${resolved.effectiveSup} — ${formatRupiah(unitCost)}/${resolved.unitName} (${resolved.sourceLabel})`;
        const unitOptions = buildProductAndMasterUnitOptionsHtml(p, resolved.unitName, { showConvDetail: false });
        const originLabel = sel.manualAdded ? 'Manual' : 'Rekomendasi';

        return `
          <tr data-product-id="${escapeHtml(p.id)}">
            <td>
              <div class="draft-prod-col">
                <div class="prod-title">${escapeHtml(p.name)}</div>
                <div class="prod-sub tabular-nums">${escapeHtml(p.sku)} &bull; Stok: ${formatQty(p.stock)} ${escapeHtml(p.unit)} &bull; ${originLabel}</div>
              </div>
            </td>
            <td>
              <div class="draft-sup-col">
                <select class="draft-sup-select" data-id="${escapeHtml(p.id)}" title="${escapeHtml(fullSupTitle)}">${supOptsHtml}</select>
                <div class="planner-draft-sup-meta tabular-nums">${escapeHtml(resolved.sourceLabel)} &bull; ${formatRupiah(unitCost)}/${escapeHtml(resolved.unitName)}</div>
              </div>
            </td>
            <td class="num">
              <div class="draft-qty-wrap">
                <input type="number" min="0.01" step="any" class="draft-qty-input tabular-nums" data-id="${escapeHtml(p.id)}" value="${sel.orderQty}" aria-label="Qty Order ${escapeHtml(p.name)}" />
                <select class="draft-unit-select" data-id="${escapeHtml(p.id)}" aria-label="Satuan Order ${escapeHtml(p.name)}">${unitOptions}</select>
              </div>
            </td>
            <td class="num col-num tabular-nums">
              <div class="draft-price-val"><strong>${formatRupiah(unitCost)}</strong></div>
              <div class="prod-sub">/ ${escapeHtml(resolved.unitName)}</div>
            </td>
            <td class="num col-num tabular-nums">
              <strong class="draft-subtotal-val">${formatRupiah(subTotal)}</strong>
            </td>
            <td class="col-center col-actions-td is-compact-actions">
              <button type="button" class="btn btn-sm btn-danger-outline btn-remove-draft-item" data-id="${escapeHtml(p.id)}" title="Hapus item dari Draft PO">Hapus</button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderPlanner(enriched) {
    const q = document.getElementById('plannerSearch').value.trim().toLowerCase();
    const statusFilter = document.getElementById('plannerStatusFilter').value;
    const supFilter = document.getElementById('plannerSupplierFilter').value;
    const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);

    const manualBar = document.getElementById('plannerManualAddBar');
    if (manualBar && !manualBar.hidden) {
      populatePlannerManualAddOptions(enriched);
    }

    const counts = { CRITICAL: 0, REORDER: 0, OPTIMAL: 0, OVERSTOCK: 0 };
    enriched.forEach((p) => (counts[p.metrics.status] += 1));
    const urgentCount = counts.CRITICAL + counts.REORDER;

    // Update collapsible Recommendations toggle state & label
    const recSection = document.getElementById('plannerRecommendSection');
    const recToggleBtn = document.getElementById('btnTogglePlannerRecommendations');
    const recToggleLabel = document.getElementById('plannerRecToggleLabel');
    if (recSection) recSection.hidden = !plannerRecommendationsOpen;
    if (recToggleBtn) recToggleBtn.setAttribute('aria-expanded', plannerRecommendationsOpen ? 'true' : 'false');
    if (recToggleLabel) {
      const countSummary =
        counts.CRITICAL > 0 && counts.REORDER > 0
          ? `${urgentCount} SKU • ${counts.CRITICAL} Kritis`
          : counts.CRITICAL > 0
            ? `${counts.CRITICAL} SKU Kritis`
            : `${urgentCount} SKU Perlu Restok`;
      recToggleLabel.textContent = plannerRecommendationsOpen
        ? `Sembunyikan Rekomendasi Belanja (${countSummary})`
        : `Tampilkan Rekomendasi Belanja (${countSummary})`;
    }

    const selectedItems = [];
    let selectedBudget = 0;
    enriched.forEach((p) => {
      const sel = plannerSelection[p.id];
      if (sel && sel.selected && sel.orderQty > 0) {
        const resolved = resolvePlannerOrderEntry(p, sel, bestOffers);
        selectedItems.push(
          Object.assign({}, p, {
            orderQty: sel.orderQty,
            orderUnit: resolved.unitName,
            orderConversionQty: resolved.conversionQty,
            unit: resolved.unitName,
            supplier: resolved.effectiveSup,
            effectiveCostPrice: resolved.unitCost,
          })
        );
        selectedBudget = Planner.roundCurrency(selectedBudget + sel.orderQty * resolved.unitCost);
      }
    });

    document.getElementById('plannerKpis').innerHTML = `
      <div class="kpi-card danger"><div class="kpi-label">Kritis / Habis</div><div class="kpi-value tabular-nums">${counts.CRITICAL} SKU</div><div class="kpi-sub">Stok &le; Safety Stock</div></div>
      <div class="kpi-card warning"><div class="kpi-label">Masuk ROP</div><div class="kpi-value tabular-nums">${counts.REORDER} SKU</div><div class="kpi-sub">Wajib restok sebelum habis</div></div>
      <div class="kpi-card overstock"><div class="kpi-label">Overstock</div><div class="kpi-value tabular-nums">${counts.OVERSTOCK} SKU</div><div class="kpi-sub">Tahan belanja agar modal sehat</div></div>
      <div class="kpi-card success"><div class="kpi-label">Rencana Belanja Dipilih</div><div class="kpi-value tabular-nums">${formatRupiah(selectedBudget)}</div><div class="kpi-sub">${selectedItems.length} SKU di Draft PO aktif</div></div>
    `;

    renderPlannerManualDraftTable(enriched, bestOffers);

    const filtered = enriched.filter((p) => {
      const sel = plannerSelection[p.id];
      const isManualSelected = Boolean(sel && sel.manualAdded && sel.selected);
      const resolved = resolvePlannerOrderEntry(p, sel, bestOffers);
      const effSup = resolved.effectiveSup || p.supplier;
      if (!isManualSelected) {
        if (statusFilter === 'NEED_RESTOCK') {
          if (p.metrics.status !== 'CRITICAL' && p.metrics.status !== 'REORDER') return false;
        } else if (statusFilter !== 'ALL' && p.metrics.status !== statusFilter) {
          return false;
        }
      }
      if (supFilter !== 'ALL' && p.supplier !== supFilter && effSup !== supFilter) return false;
      if (q && !`${p.sku} ${p.name} ${effSup} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const priority = { CRITICAL: 0, REORDER: 1, OPTIMAL: 2, OVERSTOCK: 3 };
    filtered.sort((a, b) => {
      const aMan = plannerSelection[a.id]?.manualAdded ? -1 : 0;
      const bMan = plannerSelection[b.id]?.manualAdded ? -1 : 0;
      if (aMan !== bMan) return aMan - bMan;
      return priority[a.metrics.status] - priority[b.metrics.status] || a.metrics.daysOfSupply - b.metrics.daysOfSupply;
    });

    const tbody = document.getElementById('plannerTableBody');
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-state">Tidak ada produk pada filter ini. Gunakan pencarian Tambah Item Manual di atas untuk menambah item ke Draft PO.</td></tr>';
    } else {
      tbody.innerHTML = filtered
        .map((p) => {
          const m = p.metrics;
          const defaultUnit = m.recommendedUnit || m.defaultOrderUnit || p.unit || 'Pcs';
          const defaultQty = m.recommendedUnitQty > 0 ? m.recommendedUnitQty : 1;
          const sel = plannerSelection[p.id] || { selected: false, orderQty: defaultQty, unitName: defaultUnit };
          const resolved = resolvePlannerOrderEntry(p, sel, bestOffers);
          const best = resolved.cheapest;
          const runner = resolved.runnerUp;
          const unitCost = resolved.unitCost;
          const subTotal = sel.selected ? Planner.roundCurrency(sel.orderQty * unitCost) : 0;

          const supOptsHtml = resolved.agentOptions
            .map((opt) => {
              const isSel = opt.supplierName.toLowerCase() === String(resolved.effectiveSup || '').toLowerCase();
              const isBestMark = best && opt.supplierName.toLowerCase() === best.supplierName.toLowerCase() ? 'Terbaik: ' : '';
              return `<option value="${escapeHtml(opt.supplierName)}" ${isSel ? 'selected' : ''}>${isBestMark}${escapeHtml(opt.supplierName)} — ${formatRupiah(opt.unitCost)} (${escapeHtml(opt.sourceLabel)})</option>`;
            })
            .join('');

          const badgeCls = getAgentSourceBadgeClass(resolved.sourceType);
          const isAutoBestSelected = best && resolved.effectiveSup.toLowerCase() === best.supplierName.toLowerCase();
          const savingHint =
            isAutoBestSelected && runner && runner.effectiveUnitPrice > best.effectiveUnitPrice
              ? ` • Hemat ${formatRupiah(Planner.roundCurrency((runner.effectiveUnitPrice - best.effectiveUnitPrice) * resolved.conversionQty))}/${resolved.unitName} vs ${escapeHtml(runner.supplierName)}`
              : resolved.bonusRule
                ? ` • ${escapeHtml(resolved.bonusRule)}`
                : resolved.purchaseDate
                  ? ` • ${escapeHtml(resolved.purchaseDate)}`
                  : '';
          const compareHtml = `
            <div class="planner-compare-cell">
              <select class="planner-sup-select" data-id="${p.id}" title="Pilih / ganti agen untuk item ini">${supOptsHtml}</select>
              <div class="compare-source-meta">
                <span class="compare-source-badge ${badgeCls}">${escapeHtml(resolved.sourceLabel)}</span>
                <span><strong>${formatRupiah(unitCost)}</strong>/${escapeHtml(resolved.unitName)}${savingHint}</span>
              </div>
            </div>`;
          const manualBadge = sel.manualAdded ? ' <span class="badge badge-compact badge-info">Manual</span>' : '';
          const unitOptions = buildProductAndMasterUnitOptionsHtml(p, resolved.unitName);
          const recBuyHtml =
            m.recommendedUnitQty > 0
              ? `<strong>${formatQty(m.recommendedUnitQty)} ${escapeHtml(m.recommendedUnit)}</strong>`
              : '<span class="muted">0</span>';

          return `
            <tr class="${m.status === 'CRITICAL' ? 'row-critical' : m.status === 'OVERSTOCK' ? 'row-overstock' : ''}">
              <td><input type="checkbox" class="planner-row-check" data-id="${p.id}" ${sel.selected ? 'checked' : ''} /></td>
              <td>
                <div class="prod-title">${escapeHtml(p.name)}</div>
                <div class="prod-sub">${escapeHtml(p.sku)} &bull; ${getAbcBadge(m.abcClass)}</div>
              </td>
              <td class="num tabular-nums"><strong>${formatQty(p.stock)}</strong> ${escapeHtml(p.unit)}${m.pendingPoQty > 0 ? `<div class="prod-sub" style="color:var(--info);">+${formatQty(m.pendingPoQty)} PO</div>` : ''}</td>
              <td class="num tabular-nums">${formatNumber(p.avgDailySales, 1)}/hr<div class="prod-sub">LT ${p.leadTimeDays}h</div></td>
              <td class="num tabular-nums">${m.reorderPoint} / ${m.maxStock}</td>
              <td>${compareHtml}</td>
              <td>${getStatusBadge(m.status, m.statusLabel)}${manualBadge}</td>
              <td class="num tabular-nums">${recBuyHtml}</td>
              <td class="num">
                <div style="display:inline-flex;align-items:center;gap:0.28rem;">
                  <input type="number" min="0" step="any" class="qty-plan-input tabular-nums" data-id="${p.id}" value="${sel.orderQty}" />
                  <select class="unit-plan-select" data-id="${p.id}">${unitOptions}</select>
                </div>
              </td>
              <td class="num tabular-nums"><strong>${formatRupiah(subTotal)}</strong></td>
            </tr>`;
        })
        .join('');
    }

    renderSupplierPriceCompare(bestOffers);
    renderSupplierOrderGroups(selectedItems, selectedBudget);
  }

  function renderSupplierPriceCompare(bestOffers) {
    const tbody = document.getElementById('supplierPriceCompareBody');
    const list = (state.supplierPrices || []).slice().sort((a, b) => a.productName.localeCompare(b.productName) || a.effectiveUnitPrice - b.effectiveUnitPrice);
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Belum ada penawaran harga agen. Klik "Scan AI OCR Pricelist" atau "+ Input Harga Agen".</td></tr>';
      return;
    }
    tbody.innerHTML = list
      .map((sp) => {
        const isCheapest = bestOffers[sp.productId]?.cheapest?.id === sp.id;
        return `
          <tr>
            <td><strong>${escapeHtml(sp.productName)}</strong></td>
            <td>${escapeHtml(sp.supplierName)}</td>
            <td class="num">${formatRupiah(sp.buyPrice)}</td>
            <td class="num">${sp.minOrderQty || 1}</td>
            <td>${escapeHtml(sp.bonusRule || 'Tanpa bonus')}</td>
            <td class="num"><strong>${formatRupiah(sp.effectiveUnitPrice)}</strong></td>
            <td>${isCheapest ? `<span class="badge badge-optimal">${uiIconHtml('check', { size: 12 })} Termurah</span>` : '<span class="badge badge-neutral">Pembanding</span>'}</td>
            <td class="col-center col-actions-td is-compact-actions">
              <div class="table-actions-group">
                <button type="button" class="btn btn-sm btn-danger-outline btn-del-sp" data-id="${sp.id}">Hapus</button>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  function renderSupplierOrderGroups(selectedItems, totalBudget) {
    document.getElementById('plannerTotalBudget').textContent = formatRupiah(totalBudget);
    const batchWaBtn = document.getElementById('btnOpenBatchWaModal');
    if (batchWaBtn) {
      batchWaBtn.disabled = !selectedItems.length;
    }
    const batchPoBtn = document.getElementById('btnOpenBatchPoModal');
    if (batchPoBtn) {
      batchPoBtn.disabled = !selectedItems.length;
      const lbl = selectedItems.length
        ? `Buat PO Semua Terpilih (${selectedItems.length})`
        : 'Buat PO Semua Terpilih';
      batchPoBtn.innerHTML = `${uiIconHtml('truck', { size: 15 })}<span>${lbl}</span>`;
    }
    const container = document.getElementById('supplierOrderGroups');

    if (!selectedItems.length) {
      container.innerHTML = '<div class="empty-state">Tambahkan item ke Draft PO di atas atau pilih rekomendasi untuk menyusun pesanan per supplier.</div>';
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
        const subTotal = Planner.roundCurrency(
          items.reduce((acc, it) => acc + it.orderQty * (it.effectiveCostPrice || it.costPrice), 0)
        );
        const supObj = (state.suppliers || []).find((s) => String(s.name || '').toLowerCase() === String(supplier || '').toLowerCase());
        const phoneTag = supObj?.phone ? ` &bull; WA: ${escapeHtml(supObj.phone)}` : '';
        const listHtml = items
          .map((it) => {
            const lineCost = it.effectiveCostPrice !== undefined ? it.effectiveCostPrice : it.costPrice;
            const lineSub = Planner.roundCurrency(it.orderQty * lineCost);
            return `<li><span>${escapeHtml(it.name)} <strong class="tabular-nums">(${formatQty(it.orderQty)} ${escapeHtml(it.unit)})</strong></span><span>${formatRupiah(lineSub)}</span></li>`;
          })
          .join('');
        return `
          <div class="supplier-card">
            <div class="supplier-card-header">
              <div class="supplier-card-title-wrap">
                <div class="supplier-card-title">${uiIconHtml('store', { size: 15, cls: 'ui-icon-muted' })}<span>${escapeHtml(supplier)}</span></div>
                <div class="muted" style="font-size:12px;margin-top:0.15rem;">${items.length} SKU${phoneTag}</div>
              </div>
              <strong class="supplier-card-total">${formatRupiah(subTotal)}</strong>
            </div>
            <ul class="supplier-items-list">${listHtml}</ul>
            <div class="supplier-card-actions">
              <button type="button" class="btn btn-sm btn-outline btn-wa-supplier" data-supplier="${escapeHtml(supplier)}">${uiIconHtml('message-circle', { size: 15 })}<span>Format WhatsApp</span></button>
              <button type="button" class="btn btn-sm btn-primary btn-create-po" data-supplier="${escapeHtml(supplier)}">${uiIconHtml('truck', { size: 15 })}<span>Buat PO</span></button>
            </div>
          </div>`;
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
    document.getElementById('selectedProductCount').textContent = count;
    document.getElementById('btnBulkDeleteProducts').hidden = count === 0;
    const checkAll = document.getElementById('productsCheckAll');
    if (checkAll) {
      checkAll.checked = visibleIds.length > 0 && visibleIds.every((id) => selectedProductIds.has(id));
    }
    const floatingBar = document.getElementById('productsFloatingBar');
    if (floatingBar && floatingBar.classList) {
      const hasRow = Boolean(activeProductId && state.products.some((p) => p.id === activeProductId));
      floatingBar.classList.toggle('is-visible', activeTab === 'products' && (hasRow || count > 0));
    }
  }

  function getPricingSchemeCompactLabel(p) {
    if (p.pricingMode === 'QTY_TIER') {
      const cnt = (p.qtyTiers || []).length;
      return cnt ? `Grosir Qty (${cnt})` : 'Grosir Qty';
    }
    if (p.pricingMode === 'TIER') {
      return p.tierPrices ? `Level (M: ${formatRupiah(p.tierPrices.member)})` : 'Level Harga';
    }
    if (p.pricingMode === 'UNIT') return 'Multi-Satuan';
    return 'Satu Harga';
  }

  function syncActiveProductActionBar(visibleList = null) {
    if (activeProductId && !state.products.some((p) => p.id === activeProductId)) {
      activeProductId = null;
    }
    const pool = Array.isArray(visibleList) ? visibleList : state.products;
    const activeProd = activeProductId ? pool.find((p) => p.id === activeProductId) || null : null;

    const tbody = document.getElementById('productsTableBody');
    if (tbody && typeof tbody.querySelectorAll === 'function') {
      tbody.querySelectorAll('tr[data-id]').forEach((row) => {
        row.classList.toggle('is-selected', Boolean(activeProd && row.dataset.id === activeProd.id));
      });
    }

    const actionIds = [
      'btnProdActionEdit',
      'btnProdActionDuplicate',
      'btnProdActionCard',
      'btnProdActionLabel',
      'btnProdActionDelete',
    ];
    actionIds.forEach((btnId) => {
      const btn = document.getElementById(btnId);
      if (btn) btn.disabled = !activeProd;
    });

    const hintEl = document.getElementById('activeProductHint');
    if (hintEl) {
      hintEl.innerHTML = activeProd
        ? `Item dipilih: <strong>[${escapeHtml(activeProd.sku)}] ${escapeHtml(activeProd.name)}</strong>`
        : 'Pilih satu item pada tabel untuk menjalankan aksi';
    }
    const floatingBar = document.getElementById('productsFloatingBar');
    if (floatingBar && floatingBar.classList) {
      floatingBar.classList.toggle('is-visible', activeTab === 'products' && Boolean(activeProd || selectedProductIds.size > 0));
    }
  }

  function deleteProductsByIds(ids) {
    const idSet = new Set(ids);
    const removedCount = state.products.filter((p) => idSet.has(p.id)).length;
    if (!removedCount) return;
    state.products = state.products.filter((p) => !idSet.has(p.id));
    state.productBatches = (state.productBatches || []).filter((b) => !idSet.has(b.productId));
    ids.forEach((id) => {
      if (state.opnameDraft?.items) delete state.opnameDraft.items[id];
      delete plannerSelection[id];
      selectedProductIds.delete(id);
    });
    if (activeProductId && idSet.has(activeProductId)) {
      activeProductId = null;
    }
    persist();
    showToast(`${removedCount} item berhasil dihapus.`);
    renderActiveTab();
  }

  function renderProducts(enriched) {
    const q = document.getElementById('productSearch').value.trim().toLowerCase();
    const cat = document.getElementById('productCategoryFilter').value;
    const brand = document.getElementById('productBrandFilter').value;
    const rack = document.getElementById('productRackFilter').value;
    const sortBy = document.getElementById('productSort').value;

    const list = enriched.filter((p) => {
      if (cat !== 'ALL' && p.category !== cat) return false;
      if (brand !== 'ALL' && p.brand !== brand) return false;
      if (rack !== 'ALL' && p.rack !== rack) return false;
      if (q) {
        const hay = `${p.sku} ${p.barcode || ''} ${p.name} ${p.brand || ''} ${p.category} ${p.supplier} ${p.rack || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'sku') return a.sku.localeCompare(b.sku);
      if (sortBy === 'brand') return (a.brand || '').localeCompare(b.brand || '');
      if (sortBy === 'category') return (a.category || '').localeCompare(b.category || '');
      if (sortBy === 'stock_asc') return a.stock - b.stock;
      if (sortBy === 'expiry_asc') return (a.metrics.daysUntilExpiry ?? 99999) - (b.metrics.daysUntilExpiry ?? 99999);
      return a.name.localeCompare(b.name);
    });

    updateProductBulkUi(list.map((p) => p.id));

    const summaryEl = document.getElementById('productsSummaryMeta');
    if (summaryEl) {
      summaryEl.textContent = list.length === enriched.length
        ? `${list.length} item`
        : `${list.length} dari ${enriched.length} item`;
    }

    const tbody = document.getElementById('productsTableBody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="17" class="empty-state">Tidak ada item yang cocok.</td></tr>';
      syncActiveProductActionBar(list);
      return;
    }

    const canViewMargin = hasPermission('pos_view_margin');
    tbody.innerHTML = list
      .map((p) => {
        const m = p.metrics;
        const isChecked = selectedProductIds.has(p.id);
        const isActiveRow = activeProductId === p.id;
        const unitCount = (p.units || []).length;
        const baseUnitObj = (p.units || []).find((u) => Number(u.conversionQty) === 1) || p.units?.[0];
        const effectiveDisplaySell = Pricing.resolveRegularUnitPrice(p, baseUnitObj || { unitName: p.unit, conversionQty: 1, unitSellingPrice: p.sellPrice }, 1, null);
        const statusClsMap = {
          CRITICAL: 'badge-critical',
          REORDER: 'badge-reorder',
          OPTIMAL: 'badge-optimal',
          OVERSTOCK: 'badge-overstock',
        };
        const compactStatus = `<span class="badge badge-compact ${statusClsMap[m.status] || 'badge-neutral'}">${escapeHtml(m.statusLabel)}</span>`;
        const typeBadge = p.isRepack
          ? '<span class="badge badge-compact badge-info">Repack/Curah</span>'
          : '<span class="badge badge-compact badge-neutral">Utama</span>';
        const unitLabel = unitCount > 1 ? `${escapeHtml(p.unit)} (+${unitCount - 1})` : escapeHtml(p.unit);
        const expInline = p.expiryDate
          ? `<span class="tag-exp ${m.expirySeverity !== 'none' ? m.expirySeverity : ''}" title="Expired: ${escapeHtml(p.expiryDate)}">Exp ${escapeHtml(p.expiryDate)}</span>`
          : '';
        const notesText = p.notes ? escapeHtml(p.notes) : (expInline ? '' : '-');
        const mu = Store.formatMultiUnitStock(p);
        const muSub = mu.unitsSummary
          ? `<div class="prod-sub tabular-nums" title="${escapeHtml(mu.text)}">${escapeHtml(mu.unitsSummary)}</div>`
          : '';
        const hppDisplay = canViewMargin ? formatRupiah(p.costPrice) : `<span class="rjab-masked-value" title="HPP disembunyikan oleh RJAB">${uiIconHtml('lock', { size: 13, cls: 'ui-icon-muted' })} Terbatas</span>`;
        return `
          <tr data-id="${p.id}" class="${isActiveRow ? 'is-selected' : ''}">
            <td class="col-center"><input type="checkbox" class="prod-row-check" data-id="${p.id}" ${isChecked ? 'checked' : ''} /></td>
            <td class="col-mono"><strong>${escapeHtml(p.sku)}</strong></td>
            <td class="col-mono prod-sub">${escapeHtml(p.barcode || '-')}</td>
            <td class="col-name" title="${escapeHtml(p.name)}"><strong>${escapeHtml(p.name)}</strong></td>
            <td>${escapeHtml(p.rack || '-')}</td>
            <td class="num col-num tabular-nums" title="${escapeHtml(mu.text)}"><strong>${formatQty(p.stock)}</strong> ${compactStatus}${muSub}</td>
            <td class="num col-num tabular-nums">${formatQty(m.safetyStock)}</td>
            <td class="col-center">${unitLabel}</td>
            <td>${escapeHtml(p.category)}</td>
            <td>${escapeHtml(p.brand || '-')}</td>
            <td>${typeBadge}</td>
            <td class="num col-num tabular-nums">${hppDisplay}</td>
            <td class="num col-num tabular-nums"><strong>${formatRupiah(effectiveDisplaySell)}</strong></td>
            <td><span class="prod-sub">${escapeHtml(getPricingSchemeCompactLabel(p))}</span></td>
            <td><span class="badge badge-compact badge-neutral">${escapeHtml(p.hppMethod || 'FEFO')}</span></td>
            <td class="col-notes" title="${escapeHtml((p.notes || '') + (p.expiryDate ? ' • Exp: ' + p.expiryDate : ''))}">${notesText}${expInline}</td>
            <td>${escapeHtml(p.supplier)}</td>
          </tr>`;
      })
      .join('');

    syncActiveProductActionBar(list);
  }

  // ==================== DAFTAR PEMBELIAN (FAKTUR) ====================
  function filterPurchasesByPeriod(purchases) {
    const period = document.getElementById('purchasePeriodFilter').value;
    const today = Store.todayIso();
    const now = new Date();
    const fromCustom = document.getElementById('purchaseDateFrom').value;
    const toCustom = document.getElementById('purchaseDateTo').value;

    return (purchases || []).filter((pur) => {
      const d = pur.purchaseDate || '';
      if (period === 'TODAY') return d === today;
      if (period === 'WEEK') {
        const dt = new Date(d + 'T00:00:00');
        const diff = (now - dt) / (1000 * 60 * 60 * 24);
        return diff >= 0 && diff <= 7;
      }
      if (period === 'MONTH') return d.slice(0, 7) === today.slice(0, 7);
      if (period === 'YEAR') return d.slice(0, 4) === today.slice(0, 4);
      if (period === 'CUSTOM') {
        if (fromCustom && d < fromCustom) return false;
        if (toCustom && d > toCustom) return false;
      }
      return true;
    });
  }

  function diffIsoDays(baseIso, targetIso) {
    const cleanBase = /^\d{4}-\d{2}-\d{2}$/.test(String(baseIso || '').trim()) ? String(baseIso).trim() : '';
    const cleanTarget = /^\d{4}-\d{2}-\d{2}$/.test(String(targetIso || '').trim()) ? String(targetIso).trim() : '';
    if (!cleanBase || !cleanTarget) return null;
    const d1 = new Date(cleanBase + 'T00:00:00');
    const d2 = new Date(cleanTarget + 'T00:00:00');
    if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return null;
    return Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
  }

  function getFundingSourceLabel(code) {
    return String(code || '').trim().toUpperCase() === 'POS_DRAWER' ? 'Kas Laci POS' : 'Kas Toko / Owner';
  }

  function getSupplierPayMethodLabel(code) {
    const c = String(code || 'TRANSFER').trim().toUpperCase();
    if (c === 'TUNAI' || c === 'CASH') return 'Tunai (Cash)';
    if (c === 'QRIS') return 'QRIS';
    if (c === 'DEBIT') return 'Kartu Debit';
    return 'Transfer Bank';
  }

  const PO_CREATE_TEMPO_CFG = {
    paymentTypeId: 'poCreatePaymentType',
    tempoFieldsId: 'poCreateTempoFields',
    balancePillId: 'poCreateBalancePreview',
    daysId: 'poCreateTempoDays',
    dueDateId: 'poCreateDueDate',
    dpAmountId: 'poCreateDpAmount',
    dpMethodId: 'poCreateDpMethod',
    dpFundingId: 'poCreateDpFunding',
    getBaseDate: () => Store.todayIso(),
    getTotal: () => {
      let total = 0;
      document.querySelectorAll('#poCreateItemsBody tr[data-product-id]').forEach((tr) => {
        const cb = tr.querySelector('.po-create-check');
        if (!cb || !cb.checked) return;
        const qty = Math.max(0, Number(tr.querySelector('.po-create-qty')?.value) || 0);
        const price = Math.max(0, parseRupiah(tr.querySelector('.po-create-price')?.value || 0));
        if (qty > 0) total = Planner.roundCurrency(total + Planner.roundCurrency(qty * price));
      });
      return total;
    },
  };

  const PO_REC_TEMPO_CFG = {
    paymentTypeId: 'poRecPaymentType',
    tempoFieldsId: 'poRecTempoFields',
    balancePillId: 'poRecBalancePill',
    balanceSummaryId: 'poRecBalanceSummary',
    balanceValId: 'poRecBalanceVal',
    daysId: 'poRecTempoDays',
    dueDateId: 'poRecDueDate',
    dpAmountId: 'poRecDpAmount',
    dpMethodId: 'poRecDpMethod',
    dpFundingId: 'poRecDpFunding',
    getBaseDate: () => document.getElementById('poRecDate')?.value || Store.todayIso(),
    getTotal: () => {
      let total = 0;
      document.querySelectorAll('#poReceiveItemsBody tr[data-po-idx]').forEach((tr) => {
        const cb = tr.querySelector('.po-rec-check');
        if (!cb || !cb.checked) return;
        const qty = Math.max(0, Number(tr.querySelector('.po-rec-qty')?.value) || 0);
        const price = Math.max(0, parseRupiah(tr.querySelector('.po-rec-price')?.value || 0));
        total = Planner.roundCurrency(total + Planner.roundCurrency(qty * price));
      });
      return total;
    },
  };

  const PUR_MODAL_TEMPO_CFG = {
    paymentTypeId: 'purPaymentType',
    tempoFieldsId: 'purTempoFields',
    balancePillId: 'purBalancePill',
    balanceSummaryId: 'purBalanceWrap',
    balanceValId: 'purBalanceDisplay',
    daysId: 'purTempoDays',
    dueDateId: 'purDueDate',
    dpAmountId: 'purDpAmount',
    dpMethodId: 'purDpMethod',
    dpFundingId: 'purDpFunding',
    getBaseDate: () => document.getElementById('purDate')?.value || Store.todayIso(),
    getTotal: () => {
      let total = 0;
      document.querySelectorAll('#purchaseItemsBody tr').forEach((tr) => {
        const qty = Number(tr.querySelector('.pur-item-qty')?.value) || 0;
        const price = Number(tr.querySelector('.pur-item-price')?.value) || 0;
        total = Planner.roundCurrency(total + Planner.roundCurrency(qty * price));
      });
      return total;
    },
  };

  function syncTempoPaymentFormUi(cfg, explicitTotal = null) {
    if (!cfg) return;
    const payTypeEl = document.getElementById(cfg.paymentTypeId);
    const fieldsEl = document.getElementById(cfg.tempoFieldsId);
    const pillEl = document.getElementById(cfg.balancePillId);
    const summaryEl = cfg.balanceSummaryId ? document.getElementById(cfg.balanceSummaryId) : null;
    const summaryValEl = cfg.balanceValId ? document.getElementById(cfg.balanceValId) : null;
    const dpEl = document.getElementById(cfg.dpAmountId);

    const isTempo = String(payTypeEl?.value || 'CASH').toUpperCase() === 'TEMPO';
    if (fieldsEl) fieldsEl.hidden = !isTempo;
    if (pillEl) pillEl.hidden = !isTempo;
    if (summaryEl) summaryEl.hidden = !isTempo;

    const total = explicitTotal !== null ? Math.max(0, Number(explicitTotal) || 0) : Math.max(0, cfg.getTotal ? cfg.getTotal() : 0);
    const dp = isTempo ? Math.max(0, parseRupiah(dpEl?.value || 0)) : 0;
    const rem = Planner.roundCurrency(Math.max(0, total - dp));
    const isOver = isTempo && dp > total + 0.005;

    if (pillEl) {
      pillEl.textContent = isOver
        ? `DP melebihi total (${formatRupiah(dp)} > ${formatRupiah(total)})`
        : `Sisa Kewajiban: ${formatRupiah(rem)}`;
      if (pillEl.classList) pillEl.classList.toggle('is-danger', isOver);
    }
    if (summaryValEl) {
      summaryValEl.textContent = formatRupiah(rem);
    }
  }

  function populateTempoPaymentControls(cfg, data = {}) {
    if (!cfg) return;
    const payType = String(data.paymentType || '').toUpperCase() === 'TEMPO' ? 'TEMPO' : 'CASH';
    const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(String(data.baseDate || '').trim())
      ? String(data.baseDate).trim()
      : (cfg.getBaseDate ? cfg.getBaseDate() : Store.todayIso());
    const days = data.creditTermDays !== undefined && data.creditTermDays !== null && payType === 'TEMPO'
      ? Math.max(0, Math.round(Number(data.creditTermDays) || 0))
      : (Number(data.creditTermDays) > 0 ? Math.round(Number(data.creditTermDays)) : 14);
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(data.dueDate || '').trim())
      ? String(data.dueDate).trim()
      : shiftIsoDateDays(baseDate, days);
    const dp = Math.max(0, Number(data.downPaymentAmount) || 0);

    const payTypeEl = document.getElementById(cfg.paymentTypeId);
    const daysEl = document.getElementById(cfg.daysId);
    const dueEl = document.getElementById(cfg.dueDateId);
    const dpEl = document.getElementById(cfg.dpAmountId);
    const methodEl = document.getElementById(cfg.dpMethodId);
    const fundingEl = document.getElementById(cfg.dpFundingId);

    if (payTypeEl) payTypeEl.value = payType;
    if (daysEl) daysEl.value = String(days);
    if (dueEl) dueEl.value = dueDate;
    if (dpEl) dpEl.value = dp > 0 ? formatRupiahInput(dp) : '';
    if (methodEl) methodEl.value = data.downPaymentMethod || 'TRANSFER';
    if (fundingEl) fundingEl.value = data.downPaymentFundingSource || 'STORE_OWNER';
    syncTempoPaymentFormUi(cfg);
  }

  function readTempoPaymentPayload(cfg, grandTotal) {
    const total = Math.max(0, Planner.roundCurrency(grandTotal));
    const payType = String(document.getElementById(cfg.paymentTypeId)?.value || 'CASH').toUpperCase() === 'TEMPO' ? 'TEMPO' : 'CASH';
    if (payType === 'CASH') {
      return {
        ok: true,
        paymentType: 'CASH',
        creditTermDays: 0,
        dueDate: '',
        downPaymentAmount: 0,
        downPaymentMethod: '',
        downPaymentFundingSource: '',
        downPaymentShiftId: '',
      };
    }

    const baseDate = cfg.getBaseDate ? cfg.getBaseDate() : Store.todayIso();
    const rawDays = Math.max(0, Math.round(Number(document.getElementById(cfg.daysId)?.value) || 0));
    const rawDue = String(document.getElementById(cfg.dueDateId)?.value || '').trim();
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDue) ? rawDue : shiftIsoDateDays(baseDate, rawDays);
    const dp = Planner.roundCurrency(Math.max(0, parseRupiah(document.getElementById(cfg.dpAmountId)?.value || 0)));
    if (dp > total + 0.005) {
      return {
        ok: false,
        error: `Nominal DP (${formatRupiah(dp)}) tidak boleh melebihi total faktur (${formatRupiah(total)})!`,
      };
    }
    const dpMethod = document.getElementById(cfg.dpMethodId)?.value || 'TRANSFER';
    const dpFunding = document.getElementById(cfg.dpFundingId)?.value || 'STORE_OWNER';
    return {
      ok: true,
      paymentType: 'TEMPO',
      creditTermDays: rawDays,
      dueDate,
      downPaymentAmount: dp,
      downPaymentMethod: dpMethod,
      downPaymentFundingSource: dpFunding,
    };
  }

  function bindTempoPaymentEvents(cfg, baseDateInputId = '') {
    if (!cfg) return;
    const payTypeEl = document.getElementById(cfg.paymentTypeId);
    const daysEl = document.getElementById(cfg.daysId);
    const dueEl = document.getElementById(cfg.dueDateId);
    const dpEl = document.getElementById(cfg.dpAmountId);
    const baseEl = baseDateInputId ? document.getElementById(baseDateInputId) : null;

    payTypeEl?.addEventListener('change', () => {
      if (String(payTypeEl.value || '').toUpperCase() === 'TEMPO' && dueEl && !dueEl.value) {
        const base = cfg.getBaseDate ? cfg.getBaseDate() : Store.todayIso();
        const days = Math.max(0, Math.round(Number(daysEl?.value) || 14));
        dueEl.value = shiftIsoDateDays(base, days);
      }
      syncTempoPaymentFormUi(cfg);
    });

    baseEl?.addEventListener('change', () => {
      if (!dueEl || !daysEl) return;
      const base = cfg.getBaseDate ? cfg.getBaseDate() : Store.todayIso();
      const days = Math.max(0, Math.round(Number(daysEl.value) || 0));
      dueEl.value = shiftIsoDateDays(base, days);
    });

    daysEl?.addEventListener('input', () => {
      const base = cfg.getBaseDate ? cfg.getBaseDate() : Store.todayIso();
      const days = Math.max(0, Math.round(Number(daysEl.value) || 0));
      if (dueEl) dueEl.value = shiftIsoDateDays(base, days);
      syncTempoPaymentFormUi(cfg);
    });

    dueEl?.addEventListener('change', () => {
      const base = cfg.getBaseDate ? cfg.getBaseDate() : Store.todayIso();
      const diff = diffIsoDays(base, dueEl.value);
      if (diff !== null && daysEl) daysEl.value = String(Math.max(0, diff));
      syncTempoPaymentFormUi(cfg);
    });

    dpEl?.addEventListener('input', () => {
      const caretBefore = dpEl.selectionStart;
      const { formatted, caret } = formatLiveRupiahTyping(dpEl.value, caretBefore);
      if (dpEl.value !== formatted) {
        dpEl.value = formatted;
        if (typeof dpEl.setSelectionRange === 'function') {
          dpEl.setSelectionRange(caret, caret);
        }
      }
      syncTempoPaymentFormUi(cfg);
    });
  }

  function buildDueCountdownBadge(dueDate, isPaid, settledAt = null) {
    if (isPaid) {
      return `<span class="badge badge-optimal">${uiIconHtml('check', { size: 12 })} Lunas${settledAt ? ` (${escapeHtml(toLocalIsoDate(settledAt))})` : ''}</span>`;
    }
    if (!dueDate) return '<span class="muted">-</span>';
    const diffDays = Planner.daysBetweenToday(dueDate);
    if (diffDays === null) return '<span class="muted">-</span>';
    if (diffDays < 0) return `<span class="badge badge-critical">Terlambat ${Math.abs(diffDays)} hari</span>`;
    if (diffDays === 0) return '<span class="badge badge-reorder">Jatuh tempo hari ini</span>';
    return `<span class="badge badge-info">Sisa ${diffDays} hari</span>`;
  }

  function renderPurchases() {
    const period = document.getElementById('purchasePeriodFilter').value;
    document.getElementById('purchaseDateFrom').hidden = period !== 'CUSTOM';
    document.getElementById('purchaseDateTo').hidden = period !== 'CUSTOM';

    const todayStr = Store.todayIso();
    const allNormalized = (state.purchases || []).map((p) => Store.normalizePurchasePaymentFields(p));
    let tempoCount = 0;
    let unpaidCount = 0;
    let totalPayable = 0;
    let overdueCount = 0;
    let overdueTotal = 0;

    allNormalized.forEach((pur) => {
      if (pur.paymentType === 'TEMPO') tempoCount += 1;
      const rem = Math.max(0, Number(pur.remainingBalance) || 0);
      if (pur.paymentType === 'TEMPO' && rem > 0.005) {
        unpaidCount += 1;
        totalPayable = Planner.roundCurrency(totalPayable + rem);
        if (pur.dueDate && String(pur.dueDate) < todayStr) {
          overdueCount += 1;
          overdueTotal = Planner.roundCurrency(overdueTotal + rem);
        }
      }
    });

    const alertEl = document.getElementById('purchaseOverdueAlert');
    if (alertEl) {
      if (overdueCount > 0) {
        alertEl.hidden = false;
        alertEl.innerHTML = `
          <span class="ui-inline-row">${uiIconHtml('alert-triangle', { size: 15, cls: 'ui-icon-danger' })}<span><strong>Jatuh Tempo Supplier:</strong> Ada <strong>${overdueCount} faktur pembelian tempo</strong> melewati tanggal jatuh tempo (Total sisa: <strong class="tabular-nums">${formatRupiah(overdueTotal)}</strong>).</span></span>
          <button type="button" class="btn btn-sm btn-danger btn-pur-show-overdue">Lihat Jatuh Tempo</button>
        `;
      } else {
        alertEl.hidden = true;
        alertEl.innerHTML = '';
      }
    }

    const q = document.getElementById('purchaseSearch').value.trim().toLowerCase();
    const payFilter = document.getElementById('purchasePayStatusFilter')?.value || 'ALL';
    const list = filterPurchasesByPeriod(allNormalized).filter((pur) => {
      const rem = Math.max(0, Number(pur.remainingBalance) || 0);
      const isPaid = rem <= 0.005 || pur.paymentStatus === 'PAID';
      const isTempoOpen = pur.paymentType === 'TEMPO' && !isPaid;
      const isOverdue = isTempoOpen && Boolean(pur.dueDate) && String(pur.dueDate) < todayStr;
      if (payFilter === 'PAID' && !isPaid) return false;
      if (payFilter === 'UNPAID_TEMPO' && !isTempoOpen) return false;
      if (payFilter === 'OVERDUE' && !isOverdue) return false;
      if (!q) return true;
      return `${pur.transactionNo} ${pur.supplierName} ${pur.invoiceNoteNo || ''} ${pur.notes || ''} ${pur.dueDate || ''}`
        .toLowerCase()
        .includes(q);
    });

    const totalVal = list.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0);
    document.getElementById('purchaseKpis').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Faktur Pembelian (Filter)</div>
        <div class="kpi-value tabular-nums">${list.length}</div>
        <div class="kpi-sub tabular-nums">Total nilai belanja: ${formatRupiah(totalVal)}</div>
      </div>
      <div class="kpi-card warning">
        <div class="kpi-label">Tempo / Belum Lunas</div>
        <div class="kpi-value tabular-nums">${unpaidCount}</div>
        <div class="kpi-sub tabular-nums">Dari total ${tempoCount} faktur tempo</div>
      </div>
      <div class="kpi-card ${totalPayable > 0 ? 'warning' : 'success'}">
        <div class="kpi-label">Total Sisa Hutang Supplier</div>
        <div class="kpi-value tabular-nums">${formatRupiah(totalPayable)}</div>
        <div class="kpi-sub">Kewajiban pembayaran ke distributor</div>
      </div>
      <div class="kpi-card ${overdueCount > 0 ? 'danger' : 'success'}">
        <div class="kpi-label">Jatuh Tempo Terlewati</div>
        <div class="kpi-value tabular-nums">${formatRupiah(overdueTotal)}</div>
        <div class="kpi-sub tabular-nums">${overdueCount} faktur melewati jatuh tempo</div>
      </div>
    `;

    const tbody = document.getElementById('purchasesTableBody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Belum ada transaksi pembelian pada filter ini.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .slice()
      .reverse()
      .map((pur) => {
        const isTempo = pur.paymentType === 'TEMPO';
        const grand = Math.max(0, Number(pur.grandTotal) || 0);
        const paid = Math.max(0, Number(pur.paidTotal) || 0);
        const rem = Math.max(0, Number(pur.remainingBalance) || 0);
        const isPaid = !isTempo || rem <= 0.005;

        let payStatusHtml = `<span class="badge badge-optimal pur-badge-nowrap">${uiIconHtml('check', { size: 12 })} Tunai / Lunas</span>`;
        if (isTempo) {
          if (isPaid) {
            payStatusHtml = `<span class="badge badge-optimal pur-badge-nowrap" title="Klik Riwayat untuk melihat detail pelunasan">${uiIconHtml('check-circle-2', { size: 12 })} Lunas (Tempo)</span>`;
          } else {
            const statusBadge = paid > 0
              ? '<span class="badge badge-reorder pur-badge-nowrap">Tempo • Sebagian</span>'
              : '<span class="badge badge-critical pur-badge-nowrap">Tempo • Belum Lunas</span>';
            const dueMeta = pur.dueDate
              ? `<span class="pur-status-due tabular-nums">JT: <strong>${escapeHtml(pur.dueDate)}</strong></span> ${buildDueCountdownBadge(pur.dueDate, false)}`
              : '';
            const balLine = `<div class="pur-status-meta">Terbayar: ${formatRupiah(paid)} &bull; Sisa: <strong>${formatRupiah(rem)}</strong></div>`;
            payStatusHtml = `
              <div class="pur-status-cell">
                <div class="pur-status-top">${statusBadge}${dueMeta}</div>
                ${balLine}
              </div>`;
          }
        }

        const payActionBtn = isTempo
          ? rem > 0.005
            ? `<button type="button" class="btn btn-sm btn-primary btn-pay-purchase" data-id="${pur.id}">${uiIconHtml('credit-card', { size: 15 })}<span>Bayar / Lunasi</span></button>`
            : `<button type="button" class="btn btn-sm btn-outline btn-pay-purchase" data-id="${pur.id}" title="Lihat riwayat pelunasan">Riwayat</button>`
          : '';

        const noteText = `${pur.notes || '-'} (${(pur.items || []).length} item)`;
        return `
        <tr>
          <td class="pur-nowrap pur-fit">
            <strong>${escapeHtml(pur.transactionNo)}</strong>
            ${pur.poNumber ? `<div class="pur-po-sub">${escapeHtml(pur.poNumber)}</div>` : ''}
          </td>
          <td class="pur-nowrap pur-fit tabular-nums">${escapeHtml(pur.purchaseDate)}</td>
          <td class="pur-col-sup"><span class="pur-truncate-sup" title="${escapeHtml(pur.supplierName || '-')}">${escapeHtml(pur.supplierName || '-')}</span></td>
          <td class="pur-nowrap pur-fit">${escapeHtml(pur.invoiceNoteNo || '-')}</td>
          <td class="pur-col-note"><span class="pur-truncate-note" title="${escapeHtml(noteText)}">${escapeHtml(pur.notes || '-')} <span class="muted">(${(pur.items || []).length} item)</span></span></td>
          <td class="num tabular-nums pur-nowrap pur-fit"><strong>${formatRupiah(pur.grandTotal)}</strong></td>
          <td class="col-center pur-nowrap pur-fit pur-status-td">${payStatusHtml}</td>
          <td class="prod-sub pur-nowrap pur-fit">${escapeHtml(pur.createdBy || '-')} / ${escapeHtml(pur.updatedBy || '-')}</td>
          <td class="col-center pur-col-aksi pur-fit">
            <div class="pur-actions-inline">
              ${payActionBtn}
              <button type="button" class="btn btn-sm btn-outline btn-edit-purchase" data-id="${pur.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger-outline btn-del-purchase" data-id="${pur.id}">Hapus</button>
            </div>
          </td>
        </tr>`;
      })
      .join('');
  }

  function updatePurchasePayShiftNotice() {
    const noticeEl = document.getElementById('purPayShiftNotice');
    if (!noticeEl) return;
    const funding = document.getElementById('purPayFundingSelect')?.value || 'STORE_OWNER';
    const amt = Math.max(0, parseRupiah(document.getElementById('purPayAmountInput')?.value || 0));
    if (funding !== 'POS_DRAWER') {
      noticeEl.hidden = true;
      noticeEl.textContent = '';
      return;
    }
    const activeShift = getActiveShift();
    noticeEl.hidden = false;
    if (activeShift) {
      const txt = `Dana Kas Laci POS (${formatRupiah(amt)}) otomatis mengurangi estimasi kas laci shift aktif ${activeShift.cashierName} (${activeShift.shiftNo || activeShift.id}).`;
      noticeEl.textContent = txt;
      noticeEl.innerHTML = `${uiIconHtml('check-circle-2', { size: 14, cls: 'ui-icon-success' })}<span>Dana <strong>Kas Laci POS (${formatRupiah(amt)})</strong> otomatis mengurangi estimasi kas laci shift aktif <strong>${escapeHtml(activeShift.cashierName)}</strong> (${escapeHtml(activeShift.shiftNo || activeShift.id)}).</span>`;
    } else {
      const txt = 'Belum ada shift kasir aktif. Pembayaran tetap dicatat sebagai pengeluaran Kas Laci POS tanpa memotong shift aktif.';
      noticeEl.textContent = txt;
      noticeEl.innerHTML = `${uiIconHtml('alert-triangle', { size: 14, cls: 'ui-icon-warn' })}<span>${escapeHtml(txt)}</span>`;
    }
  }

  function openPurchasePayModal(purId) {
    const rawPur = (state.purchases || []).find((x) => x.id === purId);
    if (!rawPur) return;
    const pur = Store.normalizePurchasePaymentFields(rawPur);
    const grand = Math.max(0, Number(pur.grandTotal) || 0);
    const paid = Math.max(0, Number(pur.paidTotal) || 0);
    const rem = Math.max(0, Number(pur.remainingBalance) || 0);

    document.getElementById('purPayId').value = pur.id;
    const purPayTitleEl = document.getElementById('purPayModalTitle');
    const purPayTitleTxt = rem <= 0.005 ? 'Riwayat Pembayaran Tempo Supplier' : 'Pembayaran / Pelunasan Tempo Supplier';
    if (purPayTitleEl) {
      purPayTitleEl.textContent = purPayTitleTxt;
      purPayTitleEl.innerHTML = `${uiIconHtml(rem <= 0.005 ? 'history' : 'credit-card', { size: 17, cls: 'ui-icon-muted' })}<span>${escapeHtml(purPayTitleTxt)}</span>`;
    }
    document.getElementById('purPayMeta').textContent =
      `${pur.transactionNo} • ${pur.supplierName || 'Tanpa Supplier'} • Jatuh Tempo: ${pur.dueDate || '-'}`;
    document.getElementById('purPayGrandTotal').textContent = formatRupiah(grand);
    document.getElementById('purPayAlreadyPaid').textContent = formatRupiah(paid);
    document.getElementById('purPayBalanceDue').textContent = formatRupiah(rem);

    const dateEl = document.getElementById('purPayDateInput');
    const amtEl = document.getElementById('purPayAmountInput');
    const methodEl = document.getElementById('purPayMethodSelect');
    const fundingEl = document.getElementById('purPayFundingSelect');
    const noteEl = document.getElementById('purPayNoteInput');
    const fullBtn = document.getElementById('btnPurPayFull');
    const submitBtn = document.getElementById('btnConfirmPurchasePay');

    if (dateEl) dateEl.value = Store.todayIso();
    if (amtEl) amtEl.value = rem > 0.005 ? formatRupiahInput(rem) : '';
    if (methodEl) methodEl.value = 'TRANSFER';
    if (fundingEl) fundingEl.value = 'STORE_OWNER';
    if (noteEl) noteEl.value = '';

    const isLocked = rem <= 0.005;
    [dateEl, amtEl, methodEl, fundingEl, noteEl, fullBtn].forEach((el) => {
      if (el) el.disabled = isLocked;
    });
    if (submitBtn) submitBtn.hidden = isLocked;

    const histBox = document.getElementById('purPayHistoryBox');
    const logs = Array.isArray(pur.paymentLogs) ? pur.paymentLogs : [];
    if (histBox) {
      if (logs.length || (Number(pur.downPaymentAmount) || 0) > 0) {
        histBox.hidden = false;
        const dpLine = (Number(pur.downPaymentAmount) || 0) > 0
          ? `<li><strong>DP Awal (${escapeHtml(pur.purchaseDate)}):</strong> <span class="tabular-nums">${formatRupiah(pur.downPaymentAmount)}</span> via ${escapeHtml(getSupplierPayMethodLabel(pur.downPaymentMethod))} &bull; ${escapeHtml(getFundingSourceLabel(pur.downPaymentFundingSource))}</li>`
          : '';
        const logLines = logs
          .map((l) => `<li><strong>${escapeHtml(l.date)}:</strong> <span class="tabular-nums">${formatRupiah(l.amount)}</span> via ${escapeHtml(getSupplierPayMethodLabel(l.method))} &bull; ${escapeHtml(getFundingSourceLabel(l.fundingSource))}${l.note ? ` — ${escapeHtml(l.note)}` : ''} <span class="muted">(${escapeHtml(l.recordedBy || 'Admin')})</span></li>`)
          .join('');
        histBox.innerHTML = `<strong>Riwayat Pembayaran ke Supplier:</strong><ul style="margin:0.3rem 0 0 1.1rem;">${dpLine}${logLines}</ul>`;
      } else {
        histBox.hidden = true;
        histBox.innerHTML = '';
      }
    }

    updatePurchasePayShiftNotice();
    openModal('purchasePayModal');
  }

  function submitPurchasePayment() {
    const purId = document.getElementById('purPayId')?.value || '';
    const idx = (state.purchases || []).findIndex((x) => x.id === purId);
    if (idx === -1) return false;

    const currentPur = Store.normalizePurchasePaymentFields(state.purchases[idx]);
    const balanceDue = Math.max(0, Number(currentPur.remainingBalance) || 0);
    if (balanceDue <= 0.005) {
      showToast('Faktur pembelian ini sudah berstatus Lunas.', 'info');
      closeModal('purchasePayModal');
      return false;
    }

    const payAmount = Planner.roundCurrency(Math.max(0, parseRupiah(document.getElementById('purPayAmountInput')?.value || 0)));
    if (payAmount <= 0) {
      showToast('Masukkan nominal pembayaran supplier lebih dari Rp 0,00.', 'warning');
      return false;
    }
    if (payAmount > balanceDue + 0.005) {
      showToast(`Nominal bayar (${formatRupiah(payAmount)}) melebihi sisa kewajiban (${formatRupiah(balanceDue)})!`, 'error');
      return false;
    }

    const payDate = document.getElementById('purPayDateInput')?.value || Store.todayIso();
    const method = document.getElementById('purPayMethodSelect')?.value || 'TRANSFER';
    const fundingSource = document.getElementById('purPayFundingSelect')?.value === 'POS_DRAWER' ? 'POS_DRAWER' : 'STORE_OWNER';
    const note = document.getElementById('purPayNoteInput')?.value.trim() || '';
    const actor = getActiveCashierName();
    const nowIso = new Date().toISOString();
    const activeShift = getActiveShift();

    const nextLogs = Array.isArray(currentPur.paymentLogs) ? currentPur.paymentLogs.slice() : [];
    nextLogs.push({
      id: Store.uid('ppay'),
      paidAt: nowIso,
      date: payDate,
      amount: payAmount,
      method,
      fundingSource,
      shiftId: fundingSource === 'POS_DRAWER' && activeShift ? activeShift.id : '',
      shiftNo: fundingSource === 'POS_DRAWER' && activeShift ? (activeShift.shiftNo || '') : '',
      note,
      recordedBy: actor,
    });

    const updated = Store.normalizePurchasePaymentFields(
      Object.assign({}, currentPur, {
        paymentLogs: nextLogs,
        updatedBy: actor,
      })
    );
    state.purchases[idx] = updated;
    if (fundingSource === 'POS_DRAWER' && activeShift) {
      recomputeClosedShiftCash(activeShift.id);
    }

    persist();
    closeModal('purchasePayModal');
    renderActiveTab();
    renderShiftStatusBanner();
    showToast(
      updated.remainingBalance <= 0.005
        ? `Faktur ${updated.transactionNo} (${updated.supplierName}) LUNAS dibayar ${formatRupiah(payAmount)}!`
        : `Cicilan ${formatRupiah(payAmount)} untuk ${updated.transactionNo} dicatat. Sisa kewajiban: ${formatRupiah(updated.remainingBalance)}.`
    );
    return true;
  }

  // ==================== DAFTAR PELANGGAN ====================
  function renderCustomers() {
    const customers = state.customers || [];
    const q = document.getElementById('customerSearch').value.trim().toLowerCase();
    const filterEl = document.getElementById('customerTypeFilter');
    const tFilter = filterEl ? filterEl.value : 'ALL';

    const tabsWrap = document.getElementById('customerCategoryTabs');
    if (tabsWrap && typeof tabsWrap.querySelectorAll === 'function') {
      tabsWrap.querySelectorAll('.btn-cust-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset?.custType === tFilter);
      });
    }

    const umumCount = customers.filter((c) => (c.customerType || 'UMUM') === 'UMUM').length;
    const tengkulakCount = customers.filter((c) => c.customerType === 'TENGKULAK').length;
    const memberCount = customers.filter((c) => c.customerType === 'MEMBER').length;
    const khususCount = customers.filter((c) => c.customerType === 'KHUSUS').length;
    document.getElementById('customerKpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Total Pelanggan</div><div class="kpi-value tabular-nums">${customers.length}</div><div class="kpi-sub">Semua kelompok terdaftar</div></div>
      <div class="kpi-card"><div class="kpi-label">Pelanggan Umum</div><div class="kpi-value tabular-nums">${umumCount}</div><div class="kpi-sub">Harga reguler / standar</div></div>
      <div class="kpi-card warning"><div class="kpi-label">Pelanggan Tengkulak</div><div class="kpi-value tabular-nums">${tengkulakCount}</div><div class="kpi-sub">Wajib Nama Toko untuk promo grosir</div></div>
      <div class="kpi-card success"><div class="kpi-label">Pelanggan Member</div><div class="kpi-value tabular-nums">${memberCount}</div><div class="kpi-sub">Level harga Member &amp; poin</div></div>
      <div class="kpi-card"><div class="kpi-label">Pelanggan Khusus</div><div class="kpi-value tabular-nums">${khususCount}</div><div class="kpi-sub">Harga manual &amp; auto-load riwayat harga</div></div>
    `;

    const filtered = customers.filter((c) => {
      const cType = c.customerType || 'UMUM';
      if (tFilter !== 'ALL' && cType !== tFilter) return false;
      if (q && !`${c.name} ${c.shopName || ''} ${c.phone || ''} ${c.shopAddress || ''} ${getCustomerTypeLabel(cType)}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const tbody = document.getElementById('customersTableBody');
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Tidak ada pelanggan yang cocok pada kelompok ini.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((c) => {
        const cType = c.customerType || 'UMUM';
        const badgeCls = getCustomerBadgeClass(cType);
        const typeLabel = getCustomerTypeLabel(cType);
        const savedPriceCount = cType === 'KHUSUS' ? Object.keys(state.customerCustomPrices?.[c.id] || {}).length : 0;
        const customPriceNote = cType === 'KHUSUS' && savedPriceCount > 0
          ? `<div class="prod-sub">${savedPriceCount} harga item tersimpan</div>`
          : '';
        return `
          <tr>
            <td><strong>${escapeHtml(c.name)}</strong>${customPriceNote}</td>
            <td><span class="badge ${badgeCls}">${escapeHtml(typeLabel)}</span></td>
            <td>${c.shopName ? `<strong>${escapeHtml(c.shopName)}</strong>` : '<span class="muted">-</span>'}</td>
            <td>${escapeHtml(c.phone || '-')}</td>
            <td class="num tabular-nums"><strong>${c.pointsBalance || 0}</strong></td>
            <td>${escapeHtml(c.shopAddress || '-')}</td>
            <td class="col-center col-actions-td">
              <div class="table-actions-group">
                <button type="button" class="btn btn-sm btn-outline btn-customer-history" data-id="${c.id}">${uiIconHtml('history', { size: 15 })}<span>Riwayat Transaksi</span></button>
                <button type="button" class="btn btn-sm btn-outline btn-edit-customer" data-id="${c.id}">Edit</button>
                ${c.id !== 'cust_umum' ? `<button type="button" class="btn btn-sm btn-danger-outline btn-del-customer" data-id="${c.id}">Hapus</button>` : ''}
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  // ==================== DAFTAR KASIR & ABSENSI OTOMATIS ====================
  function getCashierRoleBadgeClass(role) {
    const r = Store.normalizeCashierRole(role);
    if (r === 'Owner') return 'badge-reorder';
    if (r === 'Admin') return 'badge-info';
    return 'badge-optimal';
  }

  function getClockInStatusBadgeHtml(log) {
    if (!log) return '<span class="muted">-</span>';
    const st = log.clockInStatus || 'Tepat Waktu';
    if (st === 'Terlambat') {
      const m = Number(log.lateMinutes) || 0;
      return `<span class="badge badge-critical">${uiIconHtml('alert-triangle', { size: 12 })} Terlambat${m > 0 ? ` (+${m} mnt)` : ''}</span>`;
    }
    if (st === 'Masuk Awal') {
      const m = Number(log.earlyMinutes) || 0;
      return `<span class="badge badge-info">${uiIconHtml('clock', { size: 12 })} Masuk Awal${m > 0 ? ` (-${m} mnt)` : ''}</span>`;
    }
    return `<span class="badge badge-optimal">${uiIconHtml('check-circle-2', { size: 12 })} Tepat Waktu</span>`;
  }

  function getClockOutStatusBadgeHtml(log) {
    if (!log || !log.clockOutAt) {
      return `<span class="badge badge-info">${uiIconHtml('circle-dot', { size: 12 })} Masih Bertugas</span>`;
    }
    const st = log.clockOutStatus || 'Normal';
    if (st === 'Pulang Awal') {
      const m = Number(log.earlyLeaveMinutes) || 0;
      return `<span class="badge badge-reorder">${uiIconHtml('alert-triangle', { size: 12 })} Pulang Awal${m > 0 ? ` (-${m} mnt)` : ''}</span>`;
    }
    if (st === 'Lembur') {
      const m = Number(log.overtimeMinutes) || 0;
      return `<span class="badge badge-info">${uiIconHtml('clock', { size: 12 })} Lembur${m > 0 ? ` (+${m} mnt)` : ''}</span>`;
    }
    return `<span class="badge badge-optimal">${uiIconHtml('check-circle-2', { size: 12 })} Normal</span>`;
  }

  function performCashierClockIn({
    cashier = null,
    cashierName = '',
    cashierRole = '',
    shiftType = 'AUTO',
    pin = '',
    nowDate = null,
    note = '',
    confirmEarly = false,
    allowBypassPin = false,
    allowEarlyWithoutConfirm = false,
    shiftId = '',
    keepExistingActiveSessions = false,
  } = {}) {
    const targetCashier =
      cashier ||
      findCashierByIdOrName({
        cashierId: '',
        cashierName: cashierName || cashier?.nama || '',
      });

    if (targetCashier && targetCashier.status === 'Nonaktif') {
      return { ok: false, error: `Kasir "${targetCashier.nama}" berstatus Nonaktif dan tidak dapat login.` };
    }

    if (!allowBypassPin && targetCashier) {
      if (String(pin || '').trim() !== String(targetCashier.pin_or_password || '').trim()) {
        return { ok: false, error: 'PIN / Password kasir salah!' };
      }
    }

    const now = nowDate ? new Date(nowDate) : new Date();
    const prefShift = targetCashier?.shift_default || 'Fleksibel';
    const resolvedShift =
      !shiftType || shiftType === 'AUTO'
        ? Store.detectShiftByTime(now, prefShift)
        : Store.normalizeShiftType(shiftType);

    const evalIn = Store.evaluateClockInTime(resolvedShift, now);

    if (evalIn.isTooEarly) {
      const prelimRole = Store.normalizeCashierRole(targetCashier?.role || cashierRole || 'Kasir');
      if (state.settings?.strictShiftEntryRule && !['Owner', 'Admin'].includes(prelimRole)) {
        return {
          ok: false,
          blocked: true,
          evalIn,
          error: `Aturan ketat toko aktif: ${evalIn.message}`,
        };
      }
      if (!confirmEarly && !allowEarlyWithoutConfirm) {
        return {
          ok: false,
          needsEarlyConfirm: true,
          evalIn,
          error: evalIn.message,
        };
      }
    }

    const finalName = String(targetCashier?.nama || cashierName || 'Kasir').trim() || 'Kasir';
    const finalId = String(targetCashier?.id || '').trim();
    const finalRole = Store.normalizeCashierRole(targetCashier?.role || cashierRole || Store.fromAppRole(getActiveUserRole()));
    const finalUsername = Store.sanitizeUsername(targetCashier?.username, finalName);
    const finalJabatan = String(targetCashier?.jabatan || '').trim() || Store.getDefaultJabatanByRole(finalRole, evalIn.shiftType);

    state.attendanceLogs = state.attendanceLogs || [];

    // Cegah duplikasi jika kasir yang sama sudah punya sesi absen aktif di hari ini (termasuk saat login ulang setelah Session Lock / Auto-Logout)
    const ownOpenShiftPre = getOpenShifts().find(
      (s) =>
        (finalId && s.cashierId === finalId) ||
        String(s.cashierName || '').trim().toLowerCase() === finalName.toLowerCase()
    );
    const existingActiveLog = state.attendanceLogs.find(
      (l) =>
        l &&
        !l.clockOutAt &&
        l.date === evalIn.localDate &&
        ((finalId && l.cashierId === finalId) || l.cashierName.trim().toLowerCase() === finalName.toLowerCase()) &&
        (l.shiftType === evalIn.shiftType || (ownOpenShiftPre && l.shiftId === ownOpenShiftPre.id))
    );

    const prevSess = state.activeCashierSession;
    const isHandoverSwitch = Boolean(
      prevSess &&
        ((finalId && prevSess.cashierId !== finalId) ||
          prevSess.cashierName.trim().toLowerCase() !== finalName.toLowerCase()) &&
        (Store.isHandoverWindow(now) || getOpenShifts().length > 0)
    );

    let attLog = existingActiveLog;
    if (!attLog) {
      const combinedNoteParts = [];
      if (note && String(note).trim()) combinedNoteParts.push(String(note).trim());
      if (evalIn.isTooEarly) combinedNoteParts.push(`Masuk awal (-${evalIn.earlyMinutes} mnt sebelum ${evalIn.windowRange})`);
      if (isHandoverSwitch && prevSess) {
        combinedNoteParts.push(`Oper shift dari ${prevSess.cashierName}`);
      }
      attLog = Store.normalizeAttendanceRecord({
        id: Store.uid('att'),
        date: evalIn.localDate,
        cashierId: finalId,
        cashierName: finalName,
        role: finalRole,
        shiftType: evalIn.shiftType,
        scheduledStart: evalIn.scheduledStart,
        scheduledEnd: evalIn.scheduledEnd,
        clockInAt: now.toISOString(),
        clockInLocalTime: evalIn.localTime,
        clockInStatus: evalIn.status,
        lateMinutes: evalIn.lateMinutes,
        earlyMinutes: evalIn.earlyMinutes,
        clockOutAt: null,
        clockOutLocalTime: '',
        clockOutStatus: '',
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        earlyLeaveReason: '',
        shiftId: String(shiftId || ''),
        note: combinedNoteParts.join(' • '),
        status: 'active',
      });
      state.attendanceLogs.push(attLog);
    } else {
      if (shiftId && !attLog.shiftId) attLog.shiftId = String(shiftId);
      if (note && String(note).trim()) {
        attLog.note = attLog.note ? `${attLog.note} • ${String(note).trim()}` : String(note).trim();
      }
    }

    // Jika tidak sedang oper shift saat kasir sebelumnya masih punya rekap terbuka, pastikan link shift konsisten
    let linkedShiftId = String(shiftId || attLog.shiftId || '');
    if (!linkedShiftId) {
      const ownOpenShift = getOpenShifts().find(
        (s) =>
          (finalId && s.cashierId === finalId) ||
          String(s.cashierName || '').trim().toLowerCase() === finalName.toLowerCase()
      );
      if (ownOpenShift) linkedShiftId = ownOpenShift.id;
    }

    const prevSessList = keepExistingActiveSessions ? getActiveCashierSessions() : [];
    const newSession = {
      cashierId: finalId,
      username: finalUsername,
      cashierName: finalName,
      role: finalRole,
      jabatan: finalJabatan,
      shiftType: evalIn.shiftType,
      clockInAt: attLog.clockInAt,
      clockInLocalTime: attLog.clockInLocalTime,
      clockInStatus: attLog.clockInStatus,
      lateMinutes: attLog.lateMinutes,
      attendanceLogId: attLog.id,
      shiftId: linkedShiftId,
    };
    const filteredPrev = prevSessList.filter((s) => !isSameCashierSession(s, newSession));
    filteredPrev.push(newSession);
    state.activeCashierSessions = filteredPrev;
    state.activeCashierSession = newSession;

    state.settings.cashierName = finalName;
    state.settings.activeCashierId = finalId;
    state.settings.activeUsername = finalUsername;
    state.settings.activeJabatan = finalJabatan;
    state.settings.activeRole = Store.toAppRole(finalRole);
    securityGuard.pendingLockNotice = null;
    securityGuard.lastActivityAt = Date.now();
    securityGuard.hiddenSinceMs = null;
    securityGuard.pageUnloadHandled = false;
    syncEphemeralSessionTimestamps({ unloadedAt: null });
    updateSessionSentinelFromState();
    startSecuritySessionWatchers();
    recordAuditLog({
      module: 'AUTH',
      action: 'LOGIN',
      refNo: finalId || finalUsername,
      shiftId: linkedShiftId,
      shiftNo: ownOpenShiftPre?.shiftNo || '',
      shiftType: evalIn.shiftType,
      summary: `Login ${finalName} (${finalRole} • ${finalJabatan}) • ${evalIn.shiftType} (${evalIn.status})`,
    });

    return {
      ok: true,
      evalIn,
      attendanceLog: attLog,
      session: state.activeCashierSession,
      sessions: state.activeCashierSessions,
      isHandoverSwitch,
    };
  }

  function performCashierClockOut({
    attendanceLogId = '',
    cashierId = '',
    cashierName = '',
    shiftId = '',
    shiftType = '',
    nowDate = null,
    earlyLeaveReason = '',
    note = '',
    logoutSession = true,
    allowEmptyEarlyReason = false,
  } = {}) {
    const now = nowDate ? new Date(nowDate) : new Date();
    state.attendanceLogs = state.attendanceLogs || [];
    const activeSessions = getActiveCashierSessions();
    const hasExplicitTarget = Boolean(attendanceLogId || shiftId || cashierId || cashierName);
    const targetNameLower = String(cashierName || '').trim().toLowerCase();
    const matchedSession = activeSessions.find(
      (s) =>
        (attendanceLogId && s.attendanceLogId === attendanceLogId) ||
        (shiftId && s.shiftId === shiftId) ||
        (cashierId && s.cashierId === cashierId) ||
        (targetNameLower && String(s.cashierName || '').trim().toLowerCase() === targetNameLower)
    );
    const sess = matchedSession || (!hasExplicitTarget ? state.activeCashierSession : null);

    let targetLog = null;
    if (attendanceLogId) {
      targetLog = state.attendanceLogs.find((l) => l && l.id === attendanceLogId);
    }
    if (!targetLog && sess?.attendanceLogId) {
      targetLog = state.attendanceLogs.find((l) => l && !l.clockOutAt && l.id === sess.attendanceLogId);
    }
    if (!targetLog && shiftId) {
      targetLog = state.attendanceLogs.find((l) => l && !l.clockOutAt && l.shiftId === shiftId);
    }
    const lookupName = String(cashierName || sess?.cashierName || '').trim().toLowerCase();
    const lookupId = String(cashierId || sess?.cashierId || '').trim();
    if (!targetLog && lookupId) {
      for (let i = state.attendanceLogs.length - 1; i >= 0; i--) {
        const l = state.attendanceLogs[i];
        if (l && !l.clockOutAt && l.cashierId === lookupId) {
          targetLog = l;
          break;
        }
      }
    }
    if (!targetLog && lookupName) {
      for (let i = state.attendanceLogs.length - 1; i >= 0; i--) {
        const l = state.attendanceLogs[i];
        if (l && !l.clockOutAt && String(l.cashierName || '').trim().toLowerCase() === lookupName) {
          targetLog = l;
          break;
        }
      }
    }

    const resolvedShiftType = Store.normalizeShiftType(
      targetLog?.shiftType || shiftType || sess?.shiftType || Store.detectShiftByTime(now)
    );
    const evalOut = Store.evaluateClockOutTime(resolvedShiftType, now, {
      overtimeGraceMinutes: state.settings?.overtimeGraceMinutes ?? 15,
      clockInDate: targetLog?.date || Store.localDateIso(now),
    });

    const cleanReason = String(earlyLeaveReason || '').trim();
    if (evalOut.isEarlyLeave && state.settings?.requireEarlyLeaveReason && !cleanReason && !allowEmptyEarlyReason) {
      return {
        ok: false,
        needsReason: true,
        evalOut,
        error: 'Alasan pulang awal wajib diisi sebelum logout / tutup shift.',
      };
    }

    if (targetLog) {
      const noteParts = [];
      if (targetLog.note) noteParts.push(targetLog.note);
      if (cleanReason) noteParts.push(`Alasan pulang awal: ${cleanReason}`);
      if (note && String(note).trim()) noteParts.push(String(note).trim());

      targetLog.clockOutAt = now.toISOString();
      targetLog.clockOutLocalTime = evalOut.localTime;
      targetLog.clockOutStatus = evalOut.status;
      targetLog.earlyLeaveMinutes = evalOut.earlyLeaveMinutes;
      targetLog.overtimeMinutes = evalOut.overtimeMinutes;
      targetLog.earlyLeaveReason = cleanReason;
      targetLog.status = 'completed';
      if (shiftId && !targetLog.shiftId) targetLog.shiftId = String(shiftId);
      targetLog.note = noteParts.join(' • ');
    } else if (cashierName || sess) {
      const matchedCashier = findCashierByIdOrName({ cashierId: lookupId, cashierName: cashierName || sess?.cashierName });
      const fallbackName = String(matchedCashier?.nama || cashierName || sess?.cashierName || 'Kasir').trim();
      const noteParts = [];
      if (cleanReason) noteParts.push(`Alasan pulang awal: ${cleanReason}`);
      if (note && String(note).trim()) noteParts.push(String(note).trim());
      targetLog = Store.normalizeAttendanceRecord({
        id: Store.uid('att'),
        date: evalOut.localDate,
        cashierId: matchedCashier?.id || lookupId,
        cashierName: fallbackName,
        role: matchedCashier?.role || sess?.role || 'Kasir',
        shiftType: resolvedShiftType,
        scheduledStart: evalOut.scheduledStart,
        scheduledEnd: evalOut.scheduledEnd,
        clockInAt: now.toISOString(),
        clockInLocalTime: evalOut.localTime,
        clockInStatus: 'Tepat Waktu',
        lateMinutes: 0,
        earlyMinutes: 0,
        clockOutAt: now.toISOString(),
        clockOutLocalTime: evalOut.localTime,
        clockOutStatus: evalOut.status,
        earlyLeaveMinutes: evalOut.earlyLeaveMinutes,
        overtimeMinutes: evalOut.overtimeMinutes,
        earlyLeaveReason: cleanReason,
        shiftId: String(shiftId || ''),
        note: noteParts.join(' • '),
        status: 'completed',
      });
      state.attendanceLogs.push(targetLog);
    }

    // Sinkronkan riwayat oper shift bila kasir Shift 1 sebelumnya masih berstatus "Aktif"
    if (Array.isArray(state.shiftHandovers)) {
      state.shiftHandovers.forEach((h) => {
        if (!h || h.outgoingClockOutStatus !== 'Aktif') return;
        const matchHandover =
          (targetLog && h.outgoingAttendanceLogId && h.outgoingAttendanceLogId === targetLog.id) ||
          (shiftId && h.outgoingShiftId && h.outgoingShiftId === shiftId) ||
          (lookupId && h.outgoingCashierId && h.outgoingCashierId === lookupId) ||
          (lookupName && String(h.outgoingCashierName || '').trim().toLowerCase() === lookupName);
        if (matchHandover) {
          h.outgoingClockOutTime = evalOut.localTime;
          h.outgoingClockOutStatus = evalOut.status;
          h.outgoingEarlyLeaveMinutes = evalOut.earlyLeaveMinutes;
          h.outgoingEarlyReason = cleanReason;
        }
      });
    }

    if (logoutSession) {
      const remaining = activeSessions.filter((s) => {
        if (sess && isSameCashierSession(s, sess)) return false;
        if (targetLog && s.attendanceLogId && s.attendanceLogId === targetLog.id) return false;
        if (lookupId && s.cashierId && s.cashierId === lookupId) return false;
        if (lookupName && String(s.cashierName || '').trim().toLowerCase() === lookupName) return false;
        return true;
      });
      state.activeCashierSessions = remaining;
      if (state.activeCashierSession && !remaining.some((s) => isSameCashierSession(s, state.activeCashierSession))) {
        state.activeCashierSession = null;
      }
      syncPrimaryActiveSession(remaining[remaining.length - 1] || null, { clearAuthSettings: remaining.length === 0 });
      recordAuditLog({
        module: 'AUTH',
        action: 'LOGOUT',
        refNo: lookupId || targetLog?.cashierId || '',
        summary: `Logout ${targetLog?.cashierName || cashierName || 'Pengguna'} (${resolvedShiftType}) • ${evalOut.status}`,
      });
    }

    return {
      ok: true,
      evalOut,
      attendanceLog: targetLog,
    };
  }

  function renderCashiersTab() {
    const cashiers = state.cashiers || [];
    const logs = state.attendanceLogs || [];
    const todayLocal = Store.localDateIso(new Date());
    const todayLogs = logs.filter((l) => l && l.date === todayLocal);
    const activeCashiersCount = cashiers.filter((c) => c && c.status === 'Aktif').length;
    const onTimeToday = todayLogs.filter((l) => l.clockInStatus === 'Tepat Waktu').length;
    const lateToday = todayLogs.filter((l) => l.clockInStatus === 'Terlambat').length;
    const activeAttCount = logs.filter((l) => l && !l.clockOutAt).length;
    const sessions = getActiveCashierSessions();
    const sess = state.activeCashierSession || sessions[sessions.length - 1] || null;
    const outgoing = getOutgoingOpenShifts();
    const activeLoginValue =
      sessions.length > 1
        ? sessions.map((s) => escapeHtml(s.cashierName)).join(' &amp; ')
        : sess
          ? escapeHtml(sess.cashierName)
          : 'Belum Login';
    const activeLoginSub =
      sessions.length > 1
        ? `${sessions.length} aktif: ${sessions.map((s) => `${escapeHtml(s.cashierName)} (${escapeHtml(s.shiftType)})`).join(' • ')}`
        : sess
          ? `${escapeHtml(sess.shiftType)} • Masuk ${escapeHtml(sess.clockInLocalTime)}${outgoing.length ? ` • ${outgoing.length} shift menunggu rekap` : ''}`
          : 'Klik Login / Oper Shift untuk absen masuk';

    const kpiEl = document.getElementById('cashierKpis');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="kpi-card"><div class="kpi-label">Total Kasir Aktif</div><div class="kpi-value tabular-nums">${activeCashiersCount} / ${cashiers.length}</div><div class="kpi-sub">Owner, Admin &amp; Kasir terdaftar</div></div>
        <div class="kpi-card success"><div class="kpi-label">Absen Masuk Hari Ini</div><div class="kpi-value tabular-nums">${todayLogs.length}</div><div class="kpi-sub">${activeAttCount} masih bertugas saat ini</div></div>
        <div class="kpi-card ${lateToday > 0 ? 'warning' : ''}"><div class="kpi-label">Kedisiplinan Hari Ini</div><div class="kpi-value tabular-nums">${onTimeToday} Tepat / ${lateToday} Telat</div><div class="kpi-sub">Shift 1 (06:45–07:00) • Shift 2 (13:45–14:00)</div></div>
        <div class="kpi-card"><div class="kpi-label">Kasir Login Saat Ini</div><div class="kpi-value" style="font-size:16px;">${activeLoginValue}</div><div class="kpi-sub">${activeLoginSub}</div></div>
      `;
    }

    const subTabsEl = document.getElementById('cashierSubTabs');
    if (subTabsEl && typeof subTabsEl.querySelectorAll === 'function') {
      subTabsEl.querySelectorAll('.btn-cust-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset?.cashierView === cashierSubView);
      });
    }
    const masterPane = document.getElementById('cashierMasterPane');
    const rjabPane = document.getElementById('cashierRjabPane');
    const attPane = document.getElementById('cashierAttendancePane');
    const handoversPane = document.getElementById('cashierHandoversPane');
    if (masterPane) masterPane.hidden = cashierSubView !== 'master';
    if (rjabPane) rjabPane.hidden = cashierSubView !== 'rjab';
    if (attPane) attPane.hidden = cashierSubView !== 'attendance';
    if (handoversPane) handoversPane.hidden = cashierSubView !== 'handovers';
    syncKaryawanNavUi();

    const activeAttBadge = document.getElementById('cashierActiveAttendanceBadge');
    if (activeAttBadge) {
      activeAttBadge.textContent = String(activeAttCount);
      activeAttBadge.hidden = activeAttCount === 0;
    }

    const handoversCount = (state.shiftHandovers || []).length;
    const handoversBadge = document.getElementById('cashierHandoversBadge');
    if (handoversBadge) {
      handoversBadge.textContent = String(handoversCount);
      handoversBadge.hidden = handoversCount === 0;
    }

    const panelLogoutBtn = document.getElementById('btnCashierPanelLogout');
    if (panelLogoutBtn) {
      panelLogoutBtn.hidden = sessions.length === 0;
    }

    renderCashiersMasterTable();
    renderRjabMatrixTable();
    renderAttendanceLogsTable();
    renderShiftHandoversTable();
  }

  function renderShiftHandoversTable() {
    const tbody = document.getElementById('handoversTableBody');
    if (!tbody) return;
    const q = (document.getElementById('handoverSearch')?.value || '').trim().toLowerCase();
    const list = (state.shiftHandovers || []).slice().reverse().filter((h) => {
      if (!h) return false;
      if (!q) return true;
      return `${h.date} ${h.handoverLocalTime} ${h.outgoingCashierName} ${h.incomingCashierName} ${h.outgoingShiftNo || ''} ${h.incomingShiftNo || ''} ${h.note || ''} ${h.outgoingEarlyReason || ''}`
        .toLowerCase()
        .includes(q);
    });

    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Belum ada riwayat Oper Shift (Serah Terima Kasir).</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map((h) => {
        const outBadge =
          h.outgoingClockOutStatus === 'Aktif'
            ? `<span class="badge badge-info">${uiIconHtml('circle-dot', { size: 12 })} Masih Aktif (Menunggu Logout)</span>`
            : h.outgoingClockOutStatus === 'Pulang Awal'
              ? `<span class="badge badge-reorder">${uiIconHtml('alert-triangle', { size: 12 })} Pulang Awal${h.outgoingEarlyLeaveMinutes ? ` (-${h.outgoingEarlyLeaveMinutes} mnt)` : ''}</span>`
              : h.outgoingClockOutStatus === 'Lembur'
                ? `<span class="badge badge-info">${uiIconHtml('clock', { size: 12 })} Lembur</span>`
                : `<span class="badge badge-optimal">${uiIconHtml('check-circle-2', { size: 12 })} Normal</span>`;
        const outTimeDesc =
          h.outgoingClockOutStatus === 'Aktif'
            ? `Masuk ${escapeHtml(h.outgoingClockInTime || '-')}`
            : `Keluar ${escapeHtml(h.outgoingClockOutTime || '-')}`;
        const inBadge =
          h.incomingClockInStatus === 'Terlambat'
            ? `<span class="badge badge-critical">${uiIconHtml('alert-triangle', { size: 12 })} Terlambat${h.incomingLateMinutes ? ` (+${h.incomingLateMinutes} mnt)` : ''}</span>`
            : h.incomingClockInStatus === 'Masuk Awal'
              ? `<span class="badge badge-info">${uiIconHtml('clock', { size: 12 })} Masuk Awal</span>`
              : `<span class="badge badge-optimal">${uiIconHtml('check-circle-2', { size: 12 })} Tepat Waktu</span>`;
        const varLabel =
          h.drawerVariance === 0
            ? '<span class="badge badge-optimal">Pas</span>'
            : `<span class="badge ${h.drawerVariance > 0 ? 'badge-reorder' : 'badge-critical'}">${h.drawerVariance > 0 ? '+' : ''}${formatRupiah(h.drawerVariance)}</span>`;
        const noteText = [h.outgoingEarlyReason ? `Alasan pulang awal: ${h.outgoingEarlyReason}` : '', h.note || ''].filter(Boolean).join(' • ') || '-';
        return `
          <tr>
            <td class="tabular-nums" style="white-space:nowrap;">
              <strong>${escapeHtml(h.date)}</strong>
              <div class="prod-sub">${escapeHtml(h.handoverLocalTime)} WIB${h.inHandoverWindow ? ' • Masa Oper (13:45–15:00)' : ''}</div>
            </td>
            <td>
              <strong>${escapeHtml(h.outgoingCashierName || '-')}</strong> (${escapeHtml(h.outgoingShiftType)})
              <div class="prod-sub">${outTimeDesc} &bull; ${outBadge}</div>
            </td>
            <td>
              <strong>${escapeHtml(h.incomingCashierName || '-')}</strong> (${escapeHtml(h.incomingShiftType)})
              <div class="prod-sub">Masuk ${escapeHtml(h.incomingClockInTime)} &bull; ${inBadge}</div>
            </td>
            <td class="num tabular-nums">
              <div>Laci: <strong>${formatRupiah(h.handedDrawerCash)}</strong></div>
              ${h.depositAmount > 0 ? `<div class="prod-sub">Setoran: ${formatRupiah(h.depositAmount)}</div>` : ''}
              <div class="prod-sub">Est: ${formatRupiah(h.expectedDrawerCash)} &bull; ${varLabel}</div>
            </td>
            <td class="tabular-nums" style="font-size:12px;">
              <div>Hold: <strong>${h.heldCount}</strong>${h.autoHeldCart ? ' <span class="badge badge-info">Auto-Hold</span>' : ''}</div>
              <div class="prod-sub">Piutang: ${h.receivablesCount} nota (${formatRupiah(h.receivablesTotal)})</div>
            </td>
            <td>${escapeHtml(noteText)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function renderCashiersMasterTable() {
    const tbody = document.getElementById('cashiersTableBody');
    if (!tbody) return;
    const cashiers = state.cashiers || [];
    const logs = state.attendanceLogs || [];
    const rjabSettings = Store.normalizeRjabSettings(state.rjabSettings);
    const canManageRjab = hasPermission('sys_settings_rjab');

    const jabFilterEl = document.getElementById('cashierJabatanFilter');
    if (jabFilterEl) {
      const prevVal = jabFilterEl.value || 'ALL';
      const uniqueJabs = [...new Set(cashiers.map((c) => String(c?.jabatan || '').trim()).filter(Boolean))].sort();
      const opts = [
        '<option value="ALL">Semua Jabatan / Shift</option>',
        '<option value="SHIFT:Shift 1">Shift: Shift 1</option>',
        '<option value="SHIFT:Shift 2">Shift: Shift 2</option>',
        '<option value="SHIFT:Fleksibel">Shift: Fleksibel</option>',
      ];
      uniqueJabs.forEach((j) => {
        opts.push(`<option value="JAB:${escapeHtml(j)}">Jabatan: ${escapeHtml(j)}</option>`);
      });
      jabFilterEl.innerHTML = opts.join('');
      const hasPrev = opts.some((o) => o.indexOf(`value="${escapeHtml(prevVal)}"`) !== -1);
      jabFilterEl.value = hasPrev ? prevVal : 'ALL';
    }

    const q = (document.getElementById('cashierSearch')?.value || '').trim().toLowerCase();
    const roleFilter = document.getElementById('cashierRoleFilter')?.value || 'ALL';
    const jabFilter = document.getElementById('cashierJabatanFilter')?.value || 'ALL';
    const statusFilter = document.getElementById('cashierStatusFilter')?.value || 'ALL';
    const permFilter = document.getElementById('cashierPermFilter')?.value || 'ALL';
    const sessions = getActiveCashierSessions();

    const filtered = cashiers.filter((c) => {
      if (!c) return false;
      if (roleFilter !== 'ALL' && c.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (jabFilter && jabFilter !== 'ALL') {
        if (jabFilter.startsWith('SHIFT:')) {
          const reqShift = jabFilter.slice(6);
          if (c.shift_default !== reqShift) return false;
        } else if (jabFilter.startsWith('JAB:')) {
          const reqJab = jabFilter.slice(4).toLowerCase();
          if (String(c.jabatan || '').trim().toLowerCase() !== reqJab) return false;
        } else {
          const fLow = jabFilter.toLowerCase();
          if (String(c.jabatan || '').trim().toLowerCase() !== fLow && String(c.shift_default || '').trim().toLowerCase() !== fLow) {
            return false;
          }
        }
      }
      if (permFilter && permFilter !== 'ALL') {
        const effPerms = Store.resolveUserRjabPermissions(c, rjabSettings);
        if (!effPerms[permFilter]) return false;
      }
      if (
        q &&
        !`${c.id} ${c.username || ''} ${c.nama} ${c.jabatan || ''} ${c.no_hp || ''} ${c.role} ${c.shift_default}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });

    const summaryEl = document.getElementById('cashierFilterSummary');
    if (summaryEl) {
      summaryEl.textContent = `Menampilkan ${filtered.length} dari ${cashiers.length} akun`;
    }

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Tidak ada akun pengguna yang sesuai filter RJAB.</td></tr>';
      return;
    }

    const totalPermCatalog = (Store.RJAB_PERMISSION_CATALOG || []).length;
    tbody.innerHTML = filtered
      .map((c) => {
        const isCurrent = sessions.some(
          (s) => (s.cashierId && s.cashierId === c.id) || String(s.cashierName || '').trim().toLowerCase() === c.nama.toLowerCase()
        );
        const effPerms = Store.resolveUserRjabPermissions(c, rjabSettings);
        const grantedCount = Object.values(effPerms).filter(Boolean).length;
        const latestLog = [...logs]
          .reverse()
          .find((l) => l && ((l.cashierId && l.cashierId === c.id) || String(l.cashierName || '').trim().toLowerCase() === c.nama.toLowerCase()));
        const lastAttText = latestLog
          ? `${escapeHtml(latestLog.date)} • ${escapeHtml(latestLog.clockInLocalTime)}${latestLog.clockOutLocalTime ? `–${escapeHtml(latestLog.clockOutLocalTime)}` : ' (Aktif)'}`
          : 'Belum ada absen';
        const statusBadge =
          c.status === 'Aktif'
            ? '<span class="badge badge-optimal">Aktif</span>'
            : '<span class="badge badge-neutral">Nonaktif</span>';
        const toggleLabel = c.status === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan';
        const jabatanLabel = c.jabatan || Store.getDefaultJabatanByRole(c.role, c.shift_default);
        const permChipHtml = c.useCustomPermissions
          ? `<span class="badge badge-info" title="Akun ini memakai izin khusus (override RJAB)">Kustom ${grantedCount}/${totalPermCatalog} izin</span>`
          : `<span class="badge badge-neutral">${grantedCount}/${totalPermCatalog} izin</span>`;
        const manageDisabledAttr = canManageRjab ? '' : 'disabled title="Perubahan akun RJAB khusus Owner"';
        return `
          <tr>
            <td>
              <strong>${escapeHtml(c.id)}</strong>
              <div class="prod-sub">@${escapeHtml(c.username || Store.sanitizeUsername(c.nama))}</div>
            </td>
            <td>
              <strong>${escapeHtml(c.nama)}</strong>
              ${isCurrent ? ' <span class="badge badge-optimal">Sedang Login</span>' : ''}
              <div class="prod-sub">${escapeHtml(jabatanLabel)}</div>
            </td>
            <td class="tabular-nums">${escapeHtml(c.no_hp || '-')}</td>
            <td><span class="badge ${getCashierRoleBadgeClass(c.role)}">${escapeHtml(c.role)}</span></td>
            <td><span class="badge badge-neutral">${escapeHtml(c.shift_default)}</span></td>
            <td>${statusBadge}</td>
            <td class="tabular-nums" style="font-size:12px;">
              <div>${permChipHtml}</div>
              <div class="prod-sub">${lastAttText}</div>
            </td>
            <td class="col-center col-actions-td">
              <div class="table-actions-group">
                ${
                  c.status === 'Aktif'
                    ? `<button type="button" class="btn btn-sm ${isCurrent ? 'btn-outline' : 'btn-primary'} btn-cashier-login" data-id="${escapeHtml(c.id)}">${uiIconHtml(isCurrent ? 'refresh-cw' : 'key-round', { size: 15 })}<span>${isCurrent ? 'Shift' : 'Login'}</span></button>`
                    : ''
                }
                <button type="button" class="btn btn-sm btn-outline btn-edit-cashier" data-id="${escapeHtml(c.id)}" ${manageDisabledAttr}>Edit</button>
                <button type="button" class="btn btn-sm btn-outline btn-toggle-cashier-status" data-id="${escapeHtml(c.id)}" ${manageDisabledAttr}>${toggleLabel}</button>
                <button type="button" class="btn btn-sm btn-danger-outline btn-del-cashier" data-id="${escapeHtml(c.id)}" ${manageDisabledAttr}>Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderRjabMatrixTable() {
    const tbody = document.getElementById('rjabMatrixTableBody');
    if (!tbody) return;
    const rjab = Store.normalizeRjabSettings(state.rjabSettings);
    const canManage = hasPermission('sys_settings_rjab');
    const enforceEl = document.getElementById('rjabEnforceAccessCheck');
    if (enforceEl) {
      enforceEl.checked = Boolean(rjab.enforceRoleAccess);
      enforceEl.disabled = !canManage;
    }

    const q = (document.getElementById('rjabMatrixSearch')?.value || '').trim().toLowerCase();
    const roleFilter = document.getElementById('rjabMatrixRoleFilter')?.value || 'ALL';
    const moduleFilter = document.getElementById('rjabMatrixModuleFilter')?.value || 'ALL';
    const permFilter = document.getElementById('rjabMatrixPermFilter')?.value || 'ALL';

    const showOwnerCol = roleFilter === 'ALL' || roleFilter === 'Owner';
    const showAdminCol = roleFilter === 'ALL' || roleFilter === 'Admin';
    const showCashierCol = roleFilter === 'ALL' || roleFilter === 'Kasir';

    const matrixTable = tbody.closest ? tbody.closest('table') : null;
    if (matrixTable && typeof matrixTable.querySelectorAll === 'function') {
      matrixTable.querySelectorAll('th.rjab-col-owner').forEach((th) => th.classList?.toggle('is-hidden-col', !showOwnerCol));
      matrixTable.querySelectorAll('th.rjab-col-admin').forEach((th) => th.classList?.toggle('is-hidden-col', !showAdminCol));
      matrixTable.querySelectorAll('th.rjab-col-cashier').forEach((th) => th.classList?.toggle('is-hidden-col', !showCashierCol));
    }

    const targetRoleKey = roleFilter === 'Owner' ? 'owner' : roleFilter === 'Admin' ? 'admin' : roleFilter === 'Kasir' ? 'cashier' : null;
    const catalog = Store.RJAB_PERMISSION_CATALOG || [];
    const filtered = catalog.filter((perm) => {
      if (moduleFilter !== 'ALL' && perm.module !== moduleFilter) return false;
      if (permFilter !== 'ALL') {
        const checkAllowed = (rk) => Boolean(rjab.rolePermissions?.[rk]?.[perm.key]);
        if (permFilter === 'ALLOWED') {
          if (targetRoleKey ? !checkAllowed(targetRoleKey) : !(checkAllowed('owner') || checkAllowed('admin') || checkAllowed('cashier'))) {
            return false;
          }
        } else if (permFilter === 'RESTRICTED') {
          if (targetRoleKey ? checkAllowed(targetRoleKey) : checkAllowed('owner') && checkAllowed('admin') && checkAllowed('cashier')) {
            return false;
          }
        }
      }
      if (q && !`${perm.key} ${perm.module} ${perm.label} ${perm.desc}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const metaEl = document.getElementById('rjabMatrixCountMeta');
    if (metaEl) {
      metaEl.textContent = `Menampilkan ${filtered.length} dari ${catalog.length} aturan akses`;
    }

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Tidak ada aturan hak akses RJAB yang sesuai filter.</td></tr>';
      return;
    }

    const renderRoleCell = (perm, roleKey, clsName) => {
      const checked = Boolean(rjab.rolePermissions?.[roleKey]?.[perm.key]);
      const lockedSelf = roleKey === 'owner' && perm.key === 'sys_settings_rjab';
      const disabledAttr = !canManage || lockedSelf ? 'disabled' : '';
      return `
        <td class="col-center ${clsName}" ${(roleKey === 'owner' && !showOwnerCol) || (roleKey === 'admin' && !showAdminCol) || (roleKey === 'cashier' && !showCashierCol) ? 'hidden' : ''}>
          <label class="rjab-perm-toggle-label ${checked ? 'is-checked' : ''}" title="${lockedSelf ? 'Owner selalu memegang akses Manajemen RJAB' : canManage ? 'Klik untuk ubah hak akses' : 'Khusus Owner'}">
            <input type="checkbox" class="rjab-matrix-perm-check" data-role-key="${roleKey}" data-perm-key="${escapeHtml(perm.key)}" ${checked ? 'checked' : ''} ${disabledAttr} />
            <span>${checked ? 'Ya' : 'Tidak'}</span>
          </label>
        </td>`;
    };

    tbody.innerHTML = filtered
      .map((perm) => {
        const modBadgeCls = perm.module === 'Kasir (POS)' ? 'badge-info' : perm.module === 'Inventori' ? 'badge-reorder' : 'badge-optimal';
        return `
          <tr>
            <td><span class="badge ${modBadgeCls}">${escapeHtml(perm.module)}</span></td>
            <td>
              <strong>${escapeHtml(perm.label)}</strong>
              <div class="prod-sub">${escapeHtml(perm.desc)}</div>
            </td>
            ${renderRoleCell(perm, 'owner', 'rjab-col-owner')}
            ${renderRoleCell(perm, 'admin', 'rjab-col-admin')}
            ${renderRoleCell(perm, 'cashier', 'rjab-col-cashier')}
          </tr>
        `;
      })
      .join('');
  }

  function renderCashierCustomPermBox(roleLabel, useCustom, customMap = {}) {
    const boxEl = document.getElementById('cashierCustomPermBox');
    const toggleEl = document.getElementById('cashierCustomPermToggle');
    if (toggleEl) toggleEl.checked = Boolean(useCustom);
    if (!boxEl) return;
    boxEl.hidden = !useCustom;
    const rolePerms = Store.resolveUserRjabPermissions(roleLabel, state.rjabSettings);
    boxEl.innerHTML = (Store.RJAB_PERMISSION_CATALOG || [])
      .map((perm) => {
        const val = customMap && typeof customMap[perm.key] === 'boolean' ? customMap[perm.key] : Boolean(rolePerms[perm.key]);
        return `
          <label class="rjab-custom-perm-item">
            <input type="checkbox" class="cashier-custom-perm-check" data-perm-key="${escapeHtml(perm.key)}" ${val ? 'checked' : ''} />
            <span><strong>${escapeHtml(perm.label)}</strong><br/><span class="muted">${escapeHtml(perm.module)}</span></span>
          </label>
        `;
      })
      .join('');
  }

  function getFilteredAttendanceLogs() {
    const logs = (state.attendanceLogs || []).slice().reverse();
    const q = (document.getElementById('attendanceSearch')?.value || '').trim().toLowerCase();
    const dateQuick = document.getElementById('attendanceDateQuick')?.value || 'ALL';
    const dateSpecific = (document.getElementById('attendanceDateFilter')?.value || '').trim();
    const cashierFilter = document.getElementById('attendanceCashierFilter')?.value || 'ALL';
    const inStatusFilter = document.getElementById('attendanceInStatusFilter')?.value || 'ALL';
    const outStatusFilter = document.getElementById('attendanceOutStatusFilter')?.value || 'ALL';
    const todayLocal = Store.localDateIso(new Date());
    const min7d = new Date();
    min7d.setDate(min7d.getDate() - 6);
    const min7dStr = Store.localDateIso(min7d);

    return logs.filter((l) => {
      if (!l) return false;
      if (dateSpecific && l.date !== dateSpecific) return false;
      if (!dateSpecific) {
        if (dateQuick === 'TODAY' && l.date !== todayLocal) return false;
        if (dateQuick === '7D' && l.date < min7dStr) return false;
      }
      if (cashierFilter !== 'ALL') {
        const matchId = l.cashierId && l.cashierId === cashierFilter;
        const matchName = l.cashierName && l.cashierName === cashierFilter;
        if (!matchId && !matchName) return false;
      }
      if (inStatusFilter !== 'ALL' && l.clockInStatus !== inStatusFilter) return false;
      if (outStatusFilter !== 'ALL') {
        if (outStatusFilter === 'ACTIVE') {
          if (l.clockOutAt) return false;
        } else if (l.clockOutStatus !== outStatusFilter) {
          return false;
        }
      }
      if (q && !`${l.date} ${l.cashierId} ${l.cashierName} ${l.shiftType} ${l.clockInStatus} ${l.clockOutStatus} ${l.earlyLeaveReason || ''} ${l.note || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }

  function renderAttendanceLogsTable() {
    const cashierFilterEl = document.getElementById('attendanceCashierFilter');
    if (cashierFilterEl) {
      const prevVal = cashierFilterEl.value || 'ALL';
      const seen = new Set();
      const opts = ['<option value="ALL">Semua Kasir</option>'];
      (state.cashiers || []).forEach((c) => {
        if (!c || seen.has(c.id)) return;
        seen.add(c.id);
        opts.push(`<option value="${escapeHtml(c.id)}">${escapeHtml(c.nama)} (${escapeHtml(c.id)})</option>`);
      });
      (state.attendanceLogs || []).forEach((l) => {
        if (!l) return;
        const key = l.cashierId || l.cashierName;
        if (!key || seen.has(key)) return;
        seen.add(key);
        opts.push(`<option value="${escapeHtml(key)}">${escapeHtml(l.cashierName)}</option>`);
      });
      cashierFilterEl.innerHTML = opts.join('');
      cashierFilterEl.value = Array.from(cashierFilterEl.options || []).some((o) => o.value === prevVal) ? prevVal : 'ALL';
    }

    const tbody = document.getElementById('attendanceLogsTableBody');
    if (!tbody) return;
    const filtered = getFilteredAttendanceLogs();
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Belum ada log absensi kasir yang cocok dengan filter ini.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((l) => {
        const winCfg = Store.getShiftWindowConfig(l.shiftType);
        const noteText = [l.earlyLeaveReason ? `Alasan: ${l.earlyLeaveReason}` : '', l.note || ''].filter(Boolean).join(' • ') || '-';
        return `
          <tr>
            <td class="tabular-nums" style="white-space:nowrap;"><strong>${escapeHtml(l.date)}</strong></td>
            <td>
              <strong>${escapeHtml(l.cashierName)}</strong>
              <div class="prod-sub">${escapeHtml(l.cashierId || '-')} &bull; ${escapeHtml(l.role || 'Kasir')}</div>
            </td>
            <td style="white-space:nowrap;">
              <strong>${escapeHtml(l.shiftType)}</strong>
              <div class="prod-sub tabular-nums">${escapeHtml(winCfg.timeRange)}</div>
            </td>
            <td class="col-center tabular-nums"><strong>${escapeHtml(l.clockInLocalTime || '-')}</strong></td>
            <td>${getClockInStatusBadgeHtml(l)}</td>
            <td class="col-center tabular-nums">${l.clockOutAt ? `<strong>${escapeHtml(l.clockOutLocalTime)}</strong>` : '<span class="muted">-</span>'}</td>
            <td>${getClockOutStatusBadgeHtml(l)}</td>
            <td>${escapeHtml(noteText)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function exportAttendanceLogsCsv() {
    const rows = getFilteredAttendanceLogs();
    if (!rows.length) {
      showToast('Tidak ada log absensi untuk diekspor.', 'warning');
      return;
    }
    const headers = [
      'Tanggal',
      'ID Kasir',
      'Nama Kasir',
      'Role',
      'Shift',
      'Jam Kerja',
      'Jam Masuk',
      'Status Masuk',
      'Telat (Menit)',
      'Jam Keluar',
      'Status Keluar',
      'Pulang Awal (Menit)',
      'Lembur (Menit)',
      'Alasan Pulang Awal',
      'Catatan',
    ];
    const dataRows = rows.map((l) => [
      l.date,
      l.cashierId || '-',
      l.cashierName,
      l.role || 'Kasir',
      l.shiftType,
      `${l.scheduledStart || '-'} - ${l.scheduledEnd || '-'}`,
      l.clockInLocalTime || '-',
      l.clockInStatus,
      l.lateMinutes || 0,
      l.clockOutLocalTime || '-',
      l.clockOutStatus || 'Masih Bertugas',
      l.earlyLeaveMinutes || 0,
      l.overtimeMinutes || 0,
      l.earlyLeaveReason || '',
      l.note || '',
    ]);
    if (typeof Export.exportCsv === 'function') {
      Export.exportCsv(`log-absensi-kasir-${Store.localDateIso(new Date())}.csv`, headers, dataRows);
      showToast(`Log absensi (${rows.length} baris) diunduh dalam format CSV.`);
    }
  }

  // ==================== TAB 6C: KARYAWAN (ROSTER & PENJADWALAN) ====================
  function getEmployeeScheduleSettings() {
    state.scheduleSettings = Store.normalizeScheduleSettings(state.scheduleSettings, state.settings);
    return state.scheduleSettings;
  }

  function getShiftTemplatesList({ activeOnly = false } = {}) {
    const sched = getEmployeeScheduleSettings();
    const list = Array.isArray(sched.templates) ? sched.templates : [];
    return activeOnly ? list.filter((t) => t && t.active !== false) : list;
  }

  function getEmployeeWeekDays(anchorIso) {
    const mondayIso = Store.getWeekMondayIso(anchorIso || Store.todayIso());
    const parts = mondayIso.split('-').map(Number);
    const monDate = new Date(parts[0], parts[1] - 1, parts[2]);
    const todayStr = Store.todayIso();
    const shortNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    const fullNames = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const dt = new Date(monDate.getFullYear(), monDate.getMonth(), monDate.getDate() + i);
      const iso = Store.localDateIso(dt);
      const dd = String(dt.getDate()).padStart(2, '0');
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      days.push({
        date: iso,
        dayShort: shortNames[i],
        dayFull: fullNames[i],
        ddMm: `${dd}/${mm}`,
        isToday: iso === todayStr,
      });
    }
    return days;
  }

  function findRosterEntry(cashierId, employeeName, dateIso) {
    const list = Array.isArray(state.employeeRoster) ? state.employeeRoster : [];
    const targetName = String(employeeName || '').trim().toLowerCase();
    return (
      list.find((r) => {
        if (!r || r.date !== dateIso) return false;
        if (cashierId && r.cashierId && r.cashierId === cashierId) return true;
        return targetName && String(r.employeeName || '').trim().toLowerCase() === targetName;
      }) || null
    );
  }

  function getLiveAttendanceForEmployeeDate(cashier, dateIso) {
    if (!cashier) return { log: null, isActiveSession: false };
    const logs = Array.isArray(state.attendanceLogs) ? state.attendanceLogs : [];
    const targetName = String(cashier.nama || '').trim().toLowerCase();
    const matched = logs.filter((l) => {
      if (!l || l.date !== dateIso) return false;
      if (cashier.id && l.cashierId && l.cashierId === cashier.id) return true;
      return targetName && String(l.cashierName || '').trim().toLowerCase() === targetName;
    });
    const log = matched.length ? matched[matched.length - 1] : null;
    const todayStr = Store.todayIso();
    const activeSessions = dateIso === todayStr ? getActiveCashierSessions() : [];
    const isActiveSession = activeSessions.some(
      (s) =>
        (cashier.id && s.cashierId === cashier.id) ||
        (targetName && String(s.cashierName || '').trim().toLowerCase() === targetName)
    );
    return { log, isActiveSession };
  }

  function getShiftCellColorClass(entry, tpl) {
    if (!entry) return 'is-empty';
    if (entry.shiftCode === 'Libur' || entry.status === 'Libur' || tpl?.isOff) return 'is-off';
    const key = tpl?.colorKey || (entry.shiftCode === 'Shift 1' ? 's1' : entry.shiftCode === 'Shift 2' ? 's2' : entry.shiftCode === 'Fleksibel' ? 'flex' : 'custom');
    if (key === 's1') return 'is-s1';
    if (key === 's2') return 'is-s2';
    if (key === 'flex') return 'is-flex';
    if (key === 'off') return 'is-off';
    return 'is-custom';
  }

  function populateEmployeeShiftFilterSelect() {
    const sel = document.getElementById('empRosterShiftFilter');
    if (!sel) return;
    const prev = sel.value || 'ALL';
    const templates = getShiftTemplatesList();
    sel.innerHTML = [
      '<option value="ALL">Semua Shift</option>',
      ...templates.map((t) => `<option value="${escapeHtml(t.code)}">${escapeHtml(t.name)}</option>`),
    ].join('');
    const valid = templates.some((t) => t.code === prev) || prev === 'ALL';
    sel.value = valid ? prev : 'ALL';
  }

  function getFilteredEmployeeCashiers() {
    const cashiers = (state.cashiers || []).filter((c) => c && c.status !== 'Nonaktif');
    const q = (document.getElementById('empRosterSearch')?.value || '').trim().toLowerCase();
    const shiftFilter = document.getElementById('empRosterShiftFilter')?.value || 'ALL';
    const roleFilter = document.getElementById('empRosterRoleFilter')?.value || 'ALL';
    const statusFilter = document.getElementById('empRosterStatusFilter')?.value || 'ALL';
    const anchorDate = employeeAnchorDate || Store.todayIso();
    const datesToCheck =
      employeeRosterMode === 'daily'
        ? [anchorDate]
        : employeeRosterMode === 'monthly'
          ? Store.getMonthDaysMeta(anchorDate).days.map((d) => d.date)
          : getEmployeeWeekDays(anchorDate).map((d) => d.date);

    return cashiers.filter((c) => {
      if (roleFilter !== 'ALL' && Store.normalizeCashierRole(c.role) !== roleFilter) {
        return false;
      }
      const entries = datesToCheck.map((d) => findRosterEntry(c.id, c.nama, d));
      if (q) {
        const hay = [
          c.nama,
          c.username,
          c.jabatan,
          c.role,
          c.shift_default,
          ...entries.map((e) => (e ? `${e.shiftCode} ${e.taskFocus} ${e.note}` : '')),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (shiftFilter !== 'ALL') {
        const hasShiftMatch = entries.some((e) => e && e.shiftCode === shiftFilter);
        if (!hasShiftMatch) return false;
      }
      if (statusFilter !== 'ALL') {
        const attDate = employeeRosterMode === 'daily' ? anchorDate : Store.todayIso();
        const attInfo = getLiveAttendanceForEmployeeDate(c, attDate);
        const log = attInfo.log;
        if (statusFilter === 'TERJADWAL') {
          if (!entries.some((e) => e && e.shiftCode !== 'Libur' && e.status !== 'Libur')) return false;
        } else if (statusFilter === 'LIBUR') {
          if (!entries.some((e) => e && (e.shiftCode === 'Libur' || e.status === 'Libur'))) return false;
        } else if (statusFilter === 'TUKAR') {
          if (!entries.some((e) => e && e.status === 'Tukar Shift')) return false;
        } else if (statusFilter === 'HADIR') {
          if (!log && !attInfo.isActiveSession) return false;
        } else if (statusFilter === 'TELAT') {
          if (!log || log.clockInStatus !== 'Terlambat') return false;
        }
      }
      return true;
    });
  }

  function renderEmployeesTab() {
    const todayStr = Store.todayIso();
    if (!employeeAnchorDate || !/^\d{4}-\d{2}-\d{2}$/.test(employeeAnchorDate)) {
      employeeAnchorDate = todayStr;
    }

    const cashiers = (state.cashiers || []).filter((c) => c && c.status !== 'Nonaktif');
    const rosterList = Array.isArray(state.employeeRoster) ? state.employeeRoster : [];
    const todayEntries = cashiers.map((c) => findRosterEntry(c.id, c.nama, todayStr)).filter(Boolean);
    const workingToday = todayEntries.filter((e) => e.shiftCode !== 'Libur' && e.status !== 'Libur');
    const offTodayCount = todayEntries.filter((e) => e.shiftCode === 'Libur' || e.status === 'Libur').length;
    const s1Today = workingToday.filter((e) => e.shiftCode === 'Shift 1').length;
    const s2Today = workingToday.filter((e) => e.shiftCode === 'Shift 2').length;
    const flexToday = workingToday.length - s1Today - s2Today;

    const todayLogs = (state.attendanceLogs || []).filter((l) => l && l.date === todayStr);
    const lateToday = todayLogs.filter((l) => l.clockInStatus === 'Terlambat').length;
    const activeAttCount = (state.attendanceLogs || []).filter((l) => l && !l.clockOutAt).length;
    const sched = getEmployeeScheduleSettings();
    const handoversCount = (state.shiftHandovers || []).length;

    const kpiGrid = document.getElementById('employeeKpiGrid');
    if (kpiGrid) {
      kpiGrid.innerHTML = `
        <div class="kpi-card"><div class="kpi-label">Terjadwal Hari Ini</div><div class="kpi-value tabular-nums">${workingToday.length} / ${cashiers.length}</div><div class="kpi-sub">Libur / Off hari ini: ${offTodayCount} staf • Total jadwal tersimpan: ${rosterList.length}</div></div>
        <div class="kpi-card success"><div class="kpi-label">Komposisi Shift Hari Ini</div><div class="kpi-value tabular-nums">${s1Today} S1 • ${s2Today} S2 • ${flexToday} Lain</div><div class="kpi-sub">Shift 1 (07:00–15:00) • Shift 2 (14:00–22:00)</div></div>
        <div class="kpi-card ${lateToday > 0 ? 'warning' : ''}"><div class="kpi-label">Kehadiran &amp; Kedisiplinan</div><div class="kpi-value tabular-nums">${todayLogs.length} Hadir / ${lateToday} Telat</div><div class="kpi-sub">${activeAttCount} staf masih aktif bertugas di POS</div></div>
        <div class="kpi-card"><div class="kpi-label">Oper Shift &amp; Toleransi</div><div class="kpi-value tabular-nums" style="font-size:17px;">${escapeHtml(sched.handoverStart)}–${escapeHtml(sched.handoverEnd)} WIB</div><div class="kpi-sub">Toleransi masuk ${sched.clockInToleranceMinutes} mnt • ${handoversCount} riwayat oper</div></div>
      `;
    }

    const subTabsEl = document.getElementById('employeeSubTabs');
    if (subTabsEl && typeof subTabsEl.querySelectorAll === 'function') {
      subTabsEl.querySelectorAll('.btn-cust-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset?.empView === employeeSubView);
      });
    }
    const rosterPane = document.getElementById('empRosterPane');
    const schedulePane = document.getElementById('empSchedulePane');
    const handoverPane = document.getElementById('empHandoverPane');
    if (rosterPane) rosterPane.hidden = employeeSubView !== 'roster';
    if (schedulePane) schedulePane.hidden = employeeSubView !== 'schedule';
    if (handoverPane) handoverPane.hidden = employeeSubView !== 'handover';

    const attBadge = document.getElementById('empActiveAttBadge');
    if (attBadge) {
      attBadge.textContent = String(activeAttCount);
      attBadge.hidden = activeAttCount === 0;
    }

    const canEdit = isAdminOrOwnerRole();
    const roleNotice = document.getElementById('empEditRoleNotice');
    if (roleNotice) roleNotice.hidden = canEdit;
    ['btnAddRosterEntry', 'btnSwapRosterShift', 'btnCopyPrevWeekRoster', 'btnSaveScheduleSettings', 'btnGenerateDefaultWeekRoster', 'btnAddShiftTemplate'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = !canEdit;
    });

    const anchorInput = document.getElementById('empAnchorDate');
    if (anchorInput) {
      if (anchorInput.value !== employeeAnchorDate) anchorInput.value = employeeAnchorDate;
      anchorInput.hidden = employeeRosterMode === 'monthly';
    }
    const monthInput = document.getElementById('empAnchorMonth');
    if (monthInput) {
      const ym = String(employeeAnchorDate || todayStr).slice(0, 7);
      if (monthInput.value !== ym) monthInput.value = ym;
      monthInput.hidden = employeeRosterMode !== 'monthly';
    }
    const prevLbl = document.getElementById('btnEmpPrevLabel');
    const thisBtn = document.getElementById('btnEmpThisWeek');
    const nextLbl = document.getElementById('btnEmpNextLabel');
    if (prevLbl) {
      prevLbl.textContent = employeeRosterMode === 'monthly' ? 'Bulan Lalu' : employeeRosterMode === 'weekly' ? 'Minggu Lalu' : 'Kemarin';
    }
    if (thisBtn) {
      thisBtn.textContent = employeeRosterMode === 'monthly' ? 'Bulan Ini' : employeeRosterMode === 'weekly' ? 'Minggu Ini' : 'Hari Ini';
    }
    if (nextLbl) {
      nextLbl.textContent = employeeRosterMode === 'monthly' ? 'Bulan Depan' : employeeRosterMode === 'weekly' ? 'Minggu Depan' : 'Besok';
    }

    const monthlyBtn = document.getElementById('btnEmpViewMonthly');
    const weeklyBtn = document.getElementById('btnEmpViewWeekly');
    const dailyBtn = document.getElementById('btnEmpViewDaily');
    if (monthlyBtn) monthlyBtn.classList.toggle('active', employeeRosterMode === 'monthly');
    if (weeklyBtn) weeklyBtn.classList.toggle('active', employeeRosterMode === 'weekly');
    if (dailyBtn) dailyBtn.classList.toggle('active', employeeRosterMode === 'daily');

    populateEmployeeShiftFilterSelect();
    renderEmployeeRosterView();
    renderEmployeeScheduleSettings();
    renderEmployeeHandoverBridge();
  }

  function renderEmployeeCellDetailCard() {
    const card = document.getElementById('empCellDetailCard');
    if (!card) return;
    if (!selectedRosterCell || selectedRosterCell.closed || !selectedRosterCell.cashierId || !selectedRosterCell.date) {
      card.hidden = true;
      card.innerHTML = '';
      return;
    }
    const cashier = (state.cashiers || []).find((c) => c && c.id === selectedRosterCell.cashierId);
    if (!cashier) {
      card.hidden = true;
      return;
    }
    const dateIso = selectedRosterCell.date;
    const entry = findRosterEntry(cashier.id, cashier.nama, dateIso);
    const templates = getShiftTemplatesList();
    const tpl = entry ? templates.find((t) => t.id === entry.templateId || t.code === entry.shiftCode) : null;
    const shortCode = entry ? Store.getShortShiftCode(entry.shiftCode, tpl) : '-';
    const sched = getEmployeeScheduleSettings();
    const attInfo = getLiveAttendanceForEmployeeDate(cashier, dateIso);
    const log = attInfo.log;
    const canEdit = isAdminOrOwnerRole();
    const parts = dateIso.split('-').map(Number);
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const dayLabel = dayNames[dt.getDay()] || '';
    const isToday = dateIso === Store.todayIso();

    const shiftHours = entry
      ? entry.shiftCode === 'Libur' || entry.status === 'Libur'
        ? 'Libur / Off'
        : `${entry.startTime || '-'} – ${entry.endTime || '-'} WIB`
      : 'Belum diatur jadwal';
    const toleranceInfo = tpl && !tpl.isOff
      ? `Masuk: ${tpl.clockInStart || tpl.start}–${tpl.clockInMax || tpl.start} (Toleransi ${sched.clockInToleranceMinutes} mnt) • Oper Shift: ${sched.handoverStart}–${sched.handoverEnd}`
      : `Window Oper Shift Toko: ${sched.handoverStart}–${sched.handoverEnd} WIB`;
    const attDesc = log
      ? `Masuk ${log.clockInLocalTime || '-'} (${log.clockInStatus})${log.clockOutLocalTime ? ` • Keluar ${log.clockOutLocalTime} (${log.clockOutStatus || 'Normal'})` : ' • Masih Bertugas'}`
      : attInfo.isActiveSession
        ? 'Sedang Login & Aktif di Kasir POS'
        : dateIso > Store.todayIso()
          ? 'Belum masuk tanggal tugas'
          : 'Belum ada log absen pada tanggal ini';
    const statusChip = !entry
      ? '<span class="badge badge-neutral">Belum Diatur</span>'
      : entry.status === 'Tukar Shift'
        ? `<span class="badge badge-reorder">Tukar Shift${entry.swappedWithName ? ` dengan ${escapeHtml(entry.swappedWithName)}` : ''}</span>`
        : entry.shiftCode === 'Libur' || entry.status === 'Libur'
          ? '<span class="badge badge-neutral">Libur / OFF</span>'
          : log?.clockInStatus === 'Terlambat'
            ? `<span class="badge badge-critical">Terlambat (+${log.lateMinutes || 0} mnt)</span>`
            : log
              ? '<span class="badge badge-optimal">Hadir / Tercatat</span>'
              : '<span class="badge badge-info">Terjadwal</span>';

    card.hidden = false;
    card.innerHTML = `
      <div class="emp-detail-head">
        <div>
          <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
            <strong>${escapeHtml(cashier.nama)}</strong>
            <span class="badge ${getCashierRoleBadgeClass(cashier.role)}">${escapeHtml(cashier.role)}</span>
            <span class="badge badge-neutral tabular-nums">${escapeHtml(dayLabel)}, ${escapeHtml(dateIso)}${isToday ? ' (Hari Ini)' : ''}</span>
            ${statusChip}
          </div>
          <div class="prod-sub" style="margin-top:0.2rem;">@${escapeHtml(cashier.username || Store.sanitizeUsername(cashier.nama))} • ${escapeHtml(cashier.jabatan || '')}</div>
        </div>
        <div class="emp-detail-actions">
          ${canEdit ? `<button type="button" class="btn btn-sm btn-primary" id="btnEmpDetailEdit">${entry ? 'Edit Jadwal Ini' : 'Atur Jadwal Ini'}</button>` : ''}
          ${canEdit ? `<button type="button" class="btn btn-sm btn-outline" id="btnEmpDetailSwap">Tukar Shift</button>` : ''}
          <button type="button" class="btn btn-sm btn-outline" id="btnEmpDetailClose">Tutup</button>
        </div>
      </div>
      <div class="emp-detail-grid">
        <div class="emp-detail-box">
          <div class="emp-detail-label">Shift &amp; Jam Kerja</div>
          <div><span class="emp-legend-chip ${getShiftCellColorClass(entry, tpl).replace('is-empty', 'is-off')}" style="margin-right:0.3rem;">${escapeHtml(shortCode)}</span> <strong>${escapeHtml(entry ? entry.shiftCode : 'Belum Diatur')}</strong></div>
          <div class="prod-sub tabular-nums" style="margin-top:0.2rem;">${escapeHtml(shiftHours)}</div>
        </div>
        <div class="emp-detail-box">
          <div class="emp-detail-label">Penugasan / Jobdesk</div>
          <div><strong>${escapeHtml(entry?.taskFocus || (entry?.shiftCode === 'Libur' ? 'Hari Libur Mingguan' : '-'))}</strong></div>
          <div class="prod-sub" style="margin-top:0.2rem;">${escapeHtml(entry?.note || 'Tidak ada catatan khusus')}</div>
        </div>
        <div class="emp-detail-box">
          <div class="emp-detail-label">Toleransi &amp; Oper Shift</div>
          <div style="font-size:11.5px;line-height:1.35;">${escapeHtml(toleranceInfo)}</div>
        </div>
        <div class="emp-detail-box">
          <div class="emp-detail-label">Status Absensi Aktual</div>
          <div class="tabular-nums" style="font-size:11.5px;line-height:1.35;">${escapeHtml(attDesc)}</div>
        </div>
      </div>
    `;
  }

  function renderEmployeeRosterView() {
    const anchorIso = employeeAnchorDate || Store.todayIso();
    const monthMeta = Store.getMonthDaysMeta(anchorIso);
    const weekDays = getEmployeeWeekDays(anchorIso);
    const templates = getShiftTemplatesList();
    const tplByCode = new Map(templates.map((t) => [t.code, t]));
    const tplById = new Map(templates.map((t) => [t.id, t]));
    const filteredCashiers = getFilteredEmployeeCashiers();
    const canEdit = isAdminOrOwnerRole();
    const todayStr = Store.todayIso();

    const rangeEl = document.getElementById('empWeekRangeLabel');
    if (rangeEl) {
      rangeEl.textContent =
        employeeRosterMode === 'monthly'
          ? `${monthMeta.monthLabel} (${monthMeta.daysCount} Hari)`
          : employeeRosterMode === 'daily'
            ? `Tanggal: ${anchorIso}`
            : `${weekDays[0].dayShort} ${weekDays[0].ddMm} – ${weekDays[6].dayShort} ${weekDays[6].ddMm}`;
    }

    const metaEl = document.getElementById('empRosterCountMeta');
    if (metaEl) {
      metaEl.textContent = `${filteredCashiers.length} karyawan`;
    }

    // Legend bar
    const legendEl = document.getElementById('empShiftLegendBar');
    if (legendEl) {
      const tplLegend = templates
        .filter((t) => t && t.active !== false)
        .map((t) => {
          const shortCode = Store.getShortShiftCode(t.code, t);
          const colorCls = t.isOff ? 'is-off' : t.colorKey === 's1' ? 'is-s1' : t.colorKey === 's2' ? 'is-s2' : t.colorKey === 'flex' ? 'is-flex' : 'is-custom';
          const hourTxt = t.isOff ? 'Libur' : `${t.start}–${t.end}`;
          return `<span class="emp-legend-item"><span class="emp-legend-chip ${colorCls}">${escapeHtml(shortCode)}</span> <span>${escapeHtml(t.code)} (${escapeHtml(hourTxt)})</span></span>`;
        });
      legendEl.innerHTML = `
        <strong style="font-size:11.5px;color:#475569;">Kode Shift:</strong>
        ${tplLegend.join('')}
        <span class="emp-legend-item"><span class="emp-legend-dot is-present"></span> Hadir</span>
        <span class="emp-legend-item"><span class="emp-legend-dot is-late"></span> Telat</span>
        <span class="emp-legend-item"><span class="emp-legend-dot is-swap"></span> Tukar Shift</span>
        <span class="emp-legend-item"><span class="emp-legend-dot is-today"></span> Hari Ini</span>
      `;
    }

    // Shift distribution coverage bar
    const covEl = document.getElementById('empShiftCoverageBar');
    if (covEl) {
      const datesForCount =
        employeeRosterMode === 'monthly'
          ? monthMeta.days.map((d) => d.date)
          : employeeRosterMode === 'daily'
            ? [anchorIso]
            : weekDays.map((d) => d.date);
      const countMap = new Map();
      templates.forEach((t) => countMap.set(t.code, 0));
      let unsetCount = 0;
      filteredCashiers.forEach((c) => {
        datesForCount.forEach((d) => {
          const entry = findRosterEntry(c.id, c.nama, d);
          if (!entry) {
            unsetCount += 1;
            return;
          }
          countMap.set(entry.shiftCode, (countMap.get(entry.shiftCode) || 0) + 1);
        });
      });
      const pills = templates.map((t) => {
        const cnt = countMap.get(t.code) || 0;
        const cls = t.isOff ? 'is-off' : t.colorKey === 's1' ? 'is-s1' : t.colorKey === 's2' ? 'is-s2' : t.colorKey === 'flex' ? 'is-flex' : 'is-custom';
        return `<span class="emp-cov-pill ${cls}">${escapeHtml(t.code)}: <strong class="tabular-nums">${cnt}</strong></span>`;
      });
      if (unsetCount > 0) {
        pills.push(`<span class="emp-cov-pill is-off">Belum Diatur: <strong class="tabular-nums">${unsetCount}</strong></span>`);
      }
      const modeTitle = employeeRosterMode === 'monthly' ? `Bulan ${monthMeta.monthLabel}` : employeeRosterMode === 'daily' ? 'Hari Ini' : 'Minggu Ini';
      covEl.innerHTML = `<span class="muted" style="font-size:12px;font-weight:600;">Ringkasan ${escapeHtml(modeTitle)}:</span>${pills.join('')}`;
    }

    const monthlyWrap = document.getElementById('empMonthlyRosterWrap');
    const weeklyWrap = document.getElementById('empWeeklyRosterWrap');
    const dailyWrap = document.getElementById('empDailyRosterWrap');
    if (monthlyWrap) monthlyWrap.hidden = employeeRosterMode !== 'monthly';
    if (weeklyWrap) weeklyWrap.hidden = employeeRosterMode !== 'weekly';
    if (dailyWrap) dailyWrap.hidden = employeeRosterMode !== 'daily';

    if (employeeRosterMode === 'monthly' && !selectedRosterCell && filteredCashiers.length && monthMeta.days.some((d) => d.date === todayStr)) {
      const actor = getActiveUserActor();
      const targetEmp = filteredCashiers.find((c) => c.id === actor.id || c.nama === actor.name) || filteredCashiers[0];
      const todaySlot = findRosterEntry(targetEmp.id, targetEmp.nama, todayStr);
      selectedRosterCell = { cashierId: targetEmp.id, date: todayStr, entryId: todaySlot?.id || '' };
    }

    // Monthly table render (28/29/30/31 days)
    const monthHead = document.getElementById('empMonthlyRosterHead');
    const monthBody = document.getElementById('empMonthlyRosterBody');
    if (monthHead && monthBody) {
      monthHead.innerHTML = `
        <tr>
          <th class="emp-m-staff-col">Karyawan &amp; Jabatan</th>
          ${monthMeta.days
            .map((d) => {
              const colCls = ['emp-m-day-th', d.isWeekend ? 'is-weekend-col' : '', d.isToday ? 'is-today-col' : ''].filter(Boolean).join(' ');
              return `<th class="${colCls}" title="${escapeHtml(d.dayFull)}, ${escapeHtml(d.date)}"><div style="font-weight:700;" class="tabular-nums">${d.dayNum}</div><div class="prod-sub" style="font-size:10px;">${escapeHtml(d.dayShort)}</div></th>`;
            })
            .join('')}
          <th class="emp-m-sum-col">Rekap Bulan</th>
        </tr>
      `;
      if (!filteredCashiers.length) {
        monthBody.innerHTML = `<tr><td colspan="${monthMeta.daysCount + 2}" class="empty-state">Tidak ada karyawan yang sesuai filter roster bulan ini.</td></tr>`;
      } else {
        monthBody.innerHTML = filteredCashiers
          .map((c) => {
            let s1Cnt = 0;
            let s2Cnt = 0;
            let flexCnt = 0;
            let offCnt = 0;
            let otherCnt = 0;
            const dayCells = monthMeta.days
              .map((d) => {
                const entry = findRosterEntry(c.id, c.nama, d.date);
                const tpl = entry ? tplById.get(entry.templateId) || tplByCode.get(entry.shiftCode) : null;
                const colorCls = getShiftCellColorClass(entry, tpl);
                const attInfo = getLiveAttendanceForEmployeeDate(c, d.date);
                const shortCode = entry ? Store.getShortShiftCode(entry.shiftCode, tpl) : '-';
                if (entry) {
                  if (entry.shiftCode === 'Libur' || entry.status === 'Libur' || tpl?.isOff) offCnt += 1;
                  else if (entry.shiftCode === 'Shift 1') s1Cnt += 1;
                  else if (entry.shiftCode === 'Shift 2') s2Cnt += 1;
                  else if (entry.shiftCode === 'Fleksibel') flexCnt += 1;
                  else otherCnt += 1;
                }
                let dotHtml = '';
                if (attInfo.log) {
                  dotHtml = `<span class="emp-m-dot ${attInfo.log.clockInStatus === 'Terlambat' ? 'is-late' : 'is-present'}"></span>`;
                } else if (attInfo.isActiveSession) {
                  dotHtml = '<span class="emp-m-dot is-present"></span>';
                } else if (entry && entry.status === 'Tukar Shift') {
                  dotHtml = '<span class="emp-m-dot is-swap"></span>';
                }
                const isSelected =
                  selectedRosterCell &&
                  !selectedRosterCell.closed &&
                  selectedRosterCell.cashierId === c.id &&
                  selectedRosterCell.date === d.date;
                const tdCls = ['emp-m-day-td', d.isWeekend ? 'is-weekend-col' : '', d.isToday ? 'is-today-col' : ''].filter(Boolean).join(' ');
                const btnCls = ['emp-m-cell-btn', colorCls, 'btn-monthly-cell', isSelected ? 'is-selected' : ''].filter(Boolean).join(' ');
                const tipParts = [
                  `${c.nama} (${d.dayFull}, ${d.date})`,
                  entry ? `${entry.shiftCode}${entry.startTime ? ` ${entry.startTime}–${entry.endTime}` : ''}` : 'Belum Diatur',
                  entry?.taskFocus || '',
                  attInfo.log ? `Absen ${attInfo.log.clockInLocalTime} (${attInfo.log.clockInStatus})` : '',
                ].filter(Boolean);
                return `
                  <td class="${tdCls}">
                    <button type="button" class="${btnCls}"
                      data-cashier-id="${escapeHtml(c.id)}"
                      data-date="${escapeHtml(d.date)}"
                      data-entry-id="${escapeHtml(entry?.id || '')}"
                      title="${escapeHtml(tipParts.join(' • '))}">
                      <span>${escapeHtml(shortCode)}</span>
                      ${dotHtml}
                    </button>
                  </td>
                `;
              })
              .join('');

            const extraWork = flexCnt + otherCnt;
            return `
              <tr>
                <td class="emp-m-staff-col">
                  <strong>${escapeHtml(c.nama)}</strong>
                  <div class="prod-sub"><span class="badge ${getCashierRoleBadgeClass(c.role)}">${escapeHtml(c.role)}</span> ${escapeHtml(c.jabatan || '')}</div>
                </td>
                ${dayCells}
                <td class="emp-m-sum-col tabular-nums">
                  <div class="emp-m-sum-chips">
                    <span class="emp-sum-tag is-s1" title="Shift 1">S1:${s1Cnt}</span>
                    <span class="emp-sum-tag is-s2" title="Shift 2">S2:${s2Cnt}</span>
                    ${extraWork > 0 ? `<span class="emp-sum-tag is-flex" title="Fleksibel / Pola Lain">FLX:${extraWork}</span>` : ''}
                    <span class="emp-sum-tag is-off" title="Libur / Off">OFF:${offCnt}</span>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    // Weekly table render
    const weekHead = document.getElementById('empWeeklyRosterHead');
    const weekBody = document.getElementById('empWeeklyRosterBody');
    if (weekHead && weekBody) {
      weekHead.innerHTML = `
        <tr>
          <th class="emp-staff-col">Karyawan &amp; Jabatan</th>
          ${weekDays
            .map(
              (d) =>
                `<th class="emp-day-col ${d.isToday ? 'is-today-col' : ''}"><div>${escapeHtml(d.dayShort)}</div><div class="prod-sub tabular-nums">${escapeHtml(d.ddMm)}</div></th>`
            )
            .join('')}
          <th style="min-width:115px;">Ringkasan</th>
        </tr>
      `;
      if (!filteredCashiers.length) {
        weekBody.innerHTML = '<tr><td colspan="9" class="empty-state">Tidak ada karyawan yang sesuai filter roster.</td></tr>';
      } else {
        weekBody.innerHTML = filteredCashiers
          .map((c) => {
            let workDays = 0;
            let offDays = 0;
            const cells = weekDays
              .map((d) => {
                const entry = findRosterEntry(c.id, c.nama, d.date);
                const tpl = entry ? tplById.get(entry.templateId) || tplByCode.get(entry.shiftCode) : null;
                const colorCls = getShiftCellColorClass(entry, tpl);
                const attInfo = getLiveAttendanceForEmployeeDate(c, d.date);
                if (entry) {
                  if (entry.shiftCode === 'Libur' || entry.status === 'Libur') offDays += 1;
                  else workDays += 1;
                }
                let metaHtml = '';
                if (entry && entry.status === 'Tukar Shift') {
                  metaHtml = `<span class="emp-cell-meta is-swap">Tukar${entry.swappedWithName ? `: ${escapeHtml(entry.swappedWithName.split(' ')[0])}` : ''}</span>`;
                } else if (attInfo.log) {
                  const late = attInfo.log.clockInStatus === 'Terlambat';
                  metaHtml = `<span class="emp-cell-meta ${late ? 'is-late' : 'is-present'}">${late ? `Telat +${attInfo.log.lateMinutes}m` : `Masuk ${escapeHtml(attInfo.log.clockInLocalTime)}`}</span>`;
                } else if (attInfo.isActiveSession) {
                  metaHtml = '<span class="emp-cell-meta is-present">Aktif di POS</span>';
                } else if (entry && entry.taskFocus) {
                  metaHtml = `<span class="emp-cell-meta">${escapeHtml(entry.taskFocus)}</span>`;
                }
                const cellInner = entry
                  ? `<span class="emp-cell-shift">${escapeHtml(entry.shiftCode)}</span>
                     <span class="emp-cell-time">${entry.shiftCode === 'Libur' ? 'Libur / Off' : `${escapeHtml(entry.startTime)}–${escapeHtml(entry.endTime)}`}</span>
                     ${metaHtml}`
                  : `<span class="emp-cell-time">+ Atur</span>`;
                const titleTip = entry
                  ? `${c.nama} (${d.date}): ${entry.shiftCode} ${entry.startTime ? `${entry.startTime}-${entry.endTime}` : ''}${entry.taskFocus ? ` • ${entry.taskFocus}` : ''}`
                  : `Tambah jadwal ${c.nama} pada ${d.date}`;
                return `
                  <td class="${d.isToday ? 'is-today-col' : ''}">
                    <button type="button" class="emp-day-cell-btn ${colorCls} btn-roster-cell"
                      data-cashier-id="${escapeHtml(c.id)}"
                      data-date="${escapeHtml(d.date)}"
                      data-entry-id="${escapeHtml(entry?.id || '')}"
                      title="${escapeHtml(titleTip)}"
                      ${canEdit ? '' : 'aria-disabled="true"'}>
                      ${cellInner}
                    </button>
                  </td>
                `;
              })
              .join('');

            return `
              <tr>
                <td class="emp-staff-col">
                  <strong>${escapeHtml(c.nama)}</strong>
                  <div class="prod-sub"><span class="badge ${getCashierRoleBadgeClass(c.role)}">${escapeHtml(c.role)}</span> ${escapeHtml(c.jabatan || '')}</div>
                </td>
                ${cells}
                <td class="tabular-nums" style="font-size:12px;">
                  <div><strong>${workDays} hari</strong> kerja</div>
                  <div class="prod-sub">${offDays} hari libur • Default: ${escapeHtml(c.shift_default)}</div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    // Daily table render
    const dailyBody = document.getElementById('empDailyRosterBody');
    if (dailyBody) {
      if (!filteredCashiers.length) {
        dailyBody.innerHTML = '<tr><td colspan="7" class="empty-state">Tidak ada karyawan yang sesuai filter pada tanggal ini.</td></tr>';
      } else {
        dailyBody.innerHTML = filteredCashiers
          .map((c) => {
            const entry = findRosterEntry(c.id, c.nama, anchorIso);
            const tpl = entry ? tplById.get(entry.templateId) || tplByCode.get(entry.shiftCode) : null;
            const attInfo = getLiveAttendanceForEmployeeDate(c, anchorIso);
            const log = attInfo.log;
            const shiftLabel = entry ? entry.shiftCode : 'Belum Diatur';
            const timeLabel = entry
              ? entry.shiftCode === 'Libur'
                ? '-'
                : `${entry.startTime || '-'} – ${entry.endTime || '-'}`
              : '-';
            const attCellHtml = log
              ? `<div>Masuk: <strong>${escapeHtml(log.clockInLocalTime || '-')}</strong>${log.clockOutLocalTime ? ` • Keluar: <strong>${escapeHtml(log.clockOutLocalTime)}</strong>` : ' • <span class="badge badge-info">Aktif</span>'}</div>
                 <div class="prod-sub">${escapeHtml(log.clockInStatus || '')}${log.clockOutStatus ? ` • ${escapeHtml(log.clockOutStatus)}` : ''}</div>`
              : attInfo.isActiveSession
                ? '<span class="badge badge-optimal">Sedang Login POS</span>'
                : '<span class="muted">Belum ada catatan absen</span>';
            const statusBadge = !entry
              ? '<span class="badge badge-neutral">Belum Diatur</span>'
              : entry.status === 'Libur' || entry.shiftCode === 'Libur'
                ? '<span class="badge badge-neutral">Libur</span>'
                : entry.status === 'Tukar Shift'
                  ? `<span class="badge badge-reorder">Tukar Shift${entry.swappedWithName ? ` (${escapeHtml(entry.swappedWithName)})` : ''}</span>`
                  : log?.clockInStatus === 'Terlambat'
                    ? `<span class="badge badge-critical">Terlambat (+${log.lateMinutes || 0} mnt)</span>`
                    : log
                      ? '<span class="badge badge-optimal">Hadir</span>'
                      : '<span class="badge badge-info">Terjadwal</span>';

            return `
              <tr>
                <td>
                  <strong>${escapeHtml(c.nama)}</strong>
                  <div class="prod-sub"><span class="badge ${getCashierRoleBadgeClass(c.role)}">${escapeHtml(c.role)}</span> @${escapeHtml(c.username || Store.sanitizeUsername(c.nama))}</div>
                </td>
                <td><span class="emp-cov-pill ${getShiftCellColorClass(entry, tpl).replace('is-empty', 'is-off')}">${escapeHtml(shiftLabel)}</span></td>
                <td class="tabular-nums" style="white-space:nowrap;">${escapeHtml(timeLabel)}</td>
                <td>
                  <div>${escapeHtml(entry?.taskFocus || (entry?.shiftCode === 'Libur' ? 'Hari Libur' : '-'))}</div>
                  ${entry?.note ? `<div class="prod-sub">${escapeHtml(entry.note)}</div>` : ''}
                </td>
                <td class="tabular-nums" style="font-size:12px;">${attCellHtml}</td>
                <td>${statusBadge}</td>
                <td class="col-center col-actions-td">
                  <div class="table-actions-group">
                    <button type="button" class="btn btn-sm btn-outline btn-roster-cell"
                      data-cashier-id="${escapeHtml(c.id)}"
                      data-date="${escapeHtml(anchorIso)}"
                      data-entry-id="${escapeHtml(entry?.id || '')}"
                      ${canEdit ? '' : 'disabled title="Edit jadwal khusus Admin / Owner"'}>${entry ? 'Edit' : 'Atur'}</button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('');
      }
    }

    renderEmployeeCellDetailCard();
  }

  function renderEmployeeScheduleSettings() {
    const sched = getEmployeeScheduleSettings();
    const canEdit = isAdminOrOwnerRole();
    const tolIn = document.getElementById('schedClockInTolInput');
    const graceOut = document.getElementById('schedOvertimeGraceInput');
    const handStart = document.getElementById('schedHandoverStartInput');
    const handEnd = document.getElementById('schedHandoverEndInput');
    const reqEarly = document.getElementById('schedRequireEarlyReasonCheck');
    const strictIn = document.getElementById('schedStrictClockInCheck');
    const autoDef = document.getElementById('schedAutoDefaultShiftCheck');
    if (tolIn) { tolIn.value = String(sched.clockInToleranceMinutes); tolIn.disabled = !canEdit; }
    if (graceOut) { graceOut.value = String(sched.overtimeGraceMinutes); graceOut.disabled = !canEdit; }
    if (handStart) { handStart.value = sched.handoverStart; handStart.disabled = !canEdit; }
    if (handEnd) { handEnd.value = sched.handoverEnd; handEnd.disabled = !canEdit; }
    if (reqEarly) { reqEarly.checked = Boolean(sched.requireEarlyLeaveReason); reqEarly.disabled = !canEdit; }
    if (strictIn) { strictIn.checked = Boolean(sched.strictClockIn); strictIn.disabled = !canEdit; }
    if (autoDef) { autoDef.checked = Boolean(sched.autoAssignDefaultShift); autoDef.disabled = !canEdit; }

    const tbody = document.getElementById('empTemplatesTableBody');
    if (!tbody) return;
    const templates = getShiftTemplatesList();
    const coreIds = new Set(['shift_1', 'shift_2', 'flexible', 'off']);
    tbody.innerHTML = templates
      .map((t) => {
        const isCore = coreIds.has(t.id);
        const timeStr = t.isOff ? 'Libur / Off' : `${t.start} – ${t.end}`;
        const winStr = t.isOff ? '-' : `${t.clockInStart} – ${t.clockInMax}`;
        const statusBadge = t.active !== false
          ? '<span class="badge badge-optimal">Aktif</span>'
          : '<span class="badge badge-neutral">Nonaktif</span>';
        return `
          <tr>
            <td>
              <strong>${escapeHtml(t.code)}</strong>
              <div class="prod-sub">${escapeHtml(t.name)}</div>
            </td>
            <td class="tabular-nums" style="white-space:nowrap;">${escapeHtml(timeStr)}</td>
            <td class="tabular-nums" style="white-space:nowrap;">${escapeHtml(winStr)}</td>
            <td>${statusBadge}</td>
            <td class="col-center col-actions-td">
              <div class="table-actions-group">
                <button type="button" class="btn btn-sm btn-outline btn-edit-shift-tpl" data-id="${escapeHtml(t.id)}" ${canEdit ? '' : 'disabled'}>Edit</button>
                ${isCore ? '' : `<button type="button" class="btn btn-sm btn-danger-outline btn-del-shift-tpl" data-id="${escapeHtml(t.id)}" ${canEdit ? '' : 'disabled'}>Hapus</button>`}
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderEmployeeHandoverBridge() {
    const todayStr = Store.todayIso();
    const dateBadge = document.getElementById('empTodaySyncDateBadge');
    if (dateBadge) dateBadge.textContent = todayStr;

    const cashiers = (state.cashiers || []).filter((c) => c && c.status !== 'Nonaktif');
    const syncBody = document.getElementById('empTodaySyncTableBody');
    if (syncBody) {
      if (!cashiers.length) {
        syncBody.innerHTML = '<tr><td colspan="4" class="empty-state">Belum ada akun karyawan aktif.</td></tr>';
      } else {
        syncBody.innerHTML = cashiers
          .map((c) => {
            const entry = findRosterEntry(c.id, c.nama, todayStr);
            const attInfo = getLiveAttendanceForEmployeeDate(c, todayStr);
            const log = attInfo.log;
            const schedTxt = entry
              ? entry.shiftCode === 'Libur'
                ? '<span class="badge badge-neutral">Libur</span>'
                : `<strong>${escapeHtml(entry.shiftCode)}</strong> <span class="prod-sub tabular-nums">${escapeHtml(entry.startTime)}–${escapeHtml(entry.endTime)}</span>`
              : `<span class="muted">Belum dijadwalkan (Default: ${escapeHtml(c.shift_default)})</span>`;
            const attTxt = log
              ? `<strong>${escapeHtml(log.clockInLocalTime || '-')}</strong>${log.clockOutLocalTime ? ` – ${escapeHtml(log.clockOutLocalTime)}` : ' (Aktif)'} <span class="badge ${log.clockInStatus === 'Terlambat' ? 'badge-critical' : 'badge-optimal'}">${escapeHtml(log.clockInStatus)}</span>`
              : attInfo.isActiveSession
                ? '<span class="badge badge-optimal">Sedang Aktif di POS</span>'
                : '<span class="muted">Belum Absen Masuk</span>';
            const noteTxt = [entry?.taskFocus || '', log?.earlyLeaveReason || '', log?.note || entry?.note || ''].filter(Boolean).join(' • ') || '-';
            return `
              <tr>
                <td><strong>${escapeHtml(c.nama)}</strong> <span class="badge ${getCashierRoleBadgeClass(c.role)}">${escapeHtml(c.role)}</span></td>
                <td>${schedTxt}</td>
                <td class="tabular-nums">${attTxt}</td>
                <td style="font-size:12px;">${escapeHtml(noteTxt)}</td>
              </tr>
            `;
          })
          .join('');
      }
    }

    const handBody = document.getElementById('empRecentHandoversTableBody');
    if (handBody) {
      const recent = (state.shiftHandovers || []).slice(-8).reverse();
      if (!recent.length) {
        handBody.innerHTML = '<tr><td colspan="5" class="empty-state">Belum ada riwayat Oper Shift / serah terima kas.</td></tr>';
      } else {
        handBody.innerHTML = recent
          .map((h) => `
            <tr>
              <td class="tabular-nums" style="white-space:nowrap;"><strong>${escapeHtml(h.date)}</strong> <div class="prod-sub">${escapeHtml(h.handoverLocalTime || '-')} WIB</div></td>
              <td><strong>${escapeHtml(h.outgoingCashierName || '-')}</strong> <div class="prod-sub">${escapeHtml(h.outgoingClockOutStatus || '-')}</div></td>
              <td><strong>${escapeHtml(h.incomingCashierName || '-')}</strong> <div class="prod-sub">${escapeHtml(h.incomingClockInStatus || '-')}</div></td>
              <td class="num tabular-nums"><strong>${formatRupiah(h.handedDrawerCash || 0)}</strong><div class="prod-sub">Selisih: ${formatRupiah(h.drawerVariance || 0)}</div></td>
              <td style="font-size:12px;">${escapeHtml(h.note || h.outgoingEarlyReason || '-')}</td>
            </tr>
          `)
          .join('');
      }
    }
  }

  function applyRosterTemplateFields(templateId) {
    const templates = getShiftTemplatesList();
    const tpl = templates.find((t) => t.id === templateId || t.code === templateId) || templates[0];
    if (!tpl) return;
    const startEl = document.getElementById('rosterStartTimeInput');
    const endEl = document.getElementById('rosterEndTimeInput');
    const statusEl = document.getElementById('rosterStatusSelect');
    if (startEl) {
      startEl.value = tpl.isOff ? '' : tpl.start || '07:00';
      startEl.disabled = Boolean(tpl.isOff);
    }
    if (endEl) {
      endEl.value = tpl.isOff ? '' : tpl.end || '15:00';
      endEl.disabled = Boolean(tpl.isOff);
    }
    if (statusEl) {
      statusEl.value = tpl.isOff ? 'Libur' : 'Terjadwal';
    }
  }

  function openRosterEntryModal({ entryId = '', cashierId = '', date = '' } = {}) {
    if (!isAdminOrOwnerRole()) {
      showToast('Perubahan jadwal shift hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    const cashiers = (state.cashiers || []).filter((c) => c && c.status !== 'Nonaktif');
    if (!cashiers.length) {
      showToast('Belum ada karyawan aktif pada daftar kasir.', 'warning');
      return;
    }
    const templates = getShiftTemplatesList({ activeOnly: true });
    const empSel = document.getElementById('rosterEmployeeSelect');
    const tplSel = document.getElementById('rosterTemplateSelect');
    if (empSel) {
      empSel.innerHTML = cashiers
        .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nama)} (${escapeHtml(c.role)} • ${escapeHtml(c.shift_default)})</option>`)
        .join('');
    }
    if (tplSel) {
      tplSel.innerHTML = templates
        .map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}${t.isOff ? '' : ` (${escapeHtml(t.start)}–${escapeHtml(t.end)})`}</option>`)
        .join('');
    }

    const list = Array.isArray(state.employeeRoster) ? state.employeeRoster : [];
    const targetDate = date || employeeAnchorDate || Store.todayIso();
    let existing = entryId ? list.find((r) => r && r.id === entryId) : null;
    if (!existing && cashierId) {
      existing = findRosterEntry(cashierId, '', targetDate);
    }

    const idEl = document.getElementById('rosterEntryIdInput');
    const dateEl = document.getElementById('rosterDateInput');
    const startEl = document.getElementById('rosterStartTimeInput');
    const endEl = document.getElementById('rosterEndTimeInput');
    const statusEl = document.getElementById('rosterStatusSelect');
    const taskEl = document.getElementById('rosterTaskInput');
    const noteEl = document.getElementById('rosterNoteInput');
    const delBtn = document.getElementById('btnDeleteRosterEntry');
    const titleEl = document.getElementById('rosterEntryModalTitle');

    if (existing) {
      if (idEl) idEl.value = existing.id;
      if (empSel) empSel.value = existing.cashierId || cashiers[0].id;
      if (dateEl) dateEl.value = existing.date;
      const matchedTpl = templates.find((t) => t.id === existing.templateId || t.code === existing.shiftCode) || templates[0];
      if (tplSel && matchedTpl) tplSel.value = matchedTpl.id;
      applyRosterTemplateFields(matchedTpl?.id);
      if (startEl && !matchedTpl?.isOff) startEl.value = existing.startTime || matchedTpl?.start || '07:00';
      if (endEl && !matchedTpl?.isOff) endEl.value = existing.endTime || matchedTpl?.end || '15:00';
      if (statusEl) statusEl.value = existing.status || 'Terjadwal';
      if (taskEl) taskEl.value = existing.taskFocus || '';
      if (noteEl) noteEl.value = existing.note || '';
      if (delBtn) delBtn.hidden = false;
      if (titleEl) titleEl.innerHTML = `${uiIconHtml('calendar', { size: 18 })} Edit Jadwal Shift Karyawan`;
    } else {
      const chosenEmp = cashiers.find((c) => c.id === cashierId) || cashiers[0];
      const defTpl = templates.find((t) => t.code === chosenEmp.shift_default) || templates[0];
      if (idEl) idEl.value = '';
      if (empSel) empSel.value = chosenEmp.id;
      if (dateEl) dateEl.value = targetDate;
      if (tplSel && defTpl) tplSel.value = defTpl.id;
      applyRosterTemplateFields(defTpl?.id);
      if (taskEl) taskEl.value = chosenEmp.role === 'Owner' ? 'Supervisi & Laporan' : chosenEmp.role === 'Admin' ? 'Stok & Pembelian' : 'Kasir POS & Pelayanan';
      if (noteEl) noteEl.value = '';
      if (delBtn) delBtn.hidden = true;
      if (titleEl) titleEl.innerHTML = `${uiIconHtml('calendar', { size: 18 })} Tambah Jadwal Shift Karyawan`;
    }
    openModal('rosterEntryModal');
  }

  function saveRosterEntryFromForm() {
    if (!isAdminOrOwnerRole()) {
      showToast('Perubahan jadwal shift hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    const idVal = document.getElementById('rosterEntryIdInput')?.value.trim() || '';
    const cashierId = document.getElementById('rosterEmployeeSelect')?.value || '';
    const dateVal = document.getElementById('rosterDateInput')?.value || '';
    const tplId = document.getElementById('rosterTemplateSelect')?.value || '';
    const statusVal = document.getElementById('rosterStatusSelect')?.value || 'Terjadwal';
    const startVal = document.getElementById('rosterStartTimeInput')?.value || '';
    const endVal = document.getElementById('rosterEndTimeInput')?.value || '';
    const taskVal = document.getElementById('rosterTaskInput')?.value.trim() || '';
    const noteVal = document.getElementById('rosterNoteInput')?.value.trim() || '';

    const cashier = (state.cashiers || []).find((c) => c.id === cashierId);
    if (!cashier || !/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      showToast('Pilih karyawan dan tanggal jadwal yang valid.', 'warning');
      return;
    }
    const tpl = getShiftTemplatesList().find((t) => t.id === tplId) || getShiftTemplatesList()[0];
    const actor = getActiveUserActor();
    if (!Array.isArray(state.employeeRoster)) state.employeeRoster = [];

    const existingIdx = state.employeeRoster.findIndex(
      (r) => r && ((idVal && r.id === idVal) || (r.cashierId === cashier.id && r.date === dateVal))
    );
    const nextRec = Store.normalizeEmployeeRosterRecord({
      id: existingIdx >= 0 ? state.employeeRoster[existingIdx].id : undefined,
      date: dateVal,
      cashierId: cashier.id,
      employeeName: cashier.nama,
      username: cashier.username,
      role: cashier.role,
      jabatan: cashier.jabatan,
      shiftCode: tpl?.code || 'Shift 1',
      templateId: tpl?.id || 'shift_1',
      startTime: tpl?.isOff ? '' : startVal || tpl?.start || '07:00',
      endTime: tpl?.isOff ? '' : endVal || tpl?.end || '15:00',
      taskFocus: taskVal || (tpl?.isOff ? 'Hari Libur Mingguan' : 'Kasir POS & Pelayanan'),
      note: noteVal,
      status: tpl?.isOff ? 'Libur' : statusVal,
      updatedAt: new Date().toISOString(),
      updatedBy: actor.name,
    });
    if (existingIdx >= 0) {
      state.employeeRoster[existingIdx] = nextRec;
    } else {
      state.employeeRoster.push(nextRec);
    }
    recordAuditLog({
      module: 'Karyawan',
      action: existingIdx >= 0 ? 'ROSTER_UPDATE' : 'ROSTER_CREATE',
      refNo: nextRec.id,
      summary: `Jadwal ${cashier.nama} (${dateVal}) diatur ke ${nextRec.shiftCode}.`,
    });
    persist();
    closeModal('rosterEntryModal');
    renderEmployeesTab();
    renderGlobalBadges(getEnrichedProducts());
    showToast(`Jadwal ${cashier.nama} (${dateVal}: ${nextRec.shiftCode}) berhasil disimpan.`);
  }

  function deleteRosterEntryById(entryId) {
    if (!isAdminOrOwnerRole()) {
      showToast('Hapus jadwal hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    if (!entryId || !Array.isArray(state.employeeRoster)) return;
    const target = state.employeeRoster.find((r) => r && r.id === entryId);
    if (!target) return;
    state.employeeRoster = state.employeeRoster.filter((r) => r && r.id !== entryId);
    recordAuditLog({
      module: 'Karyawan',
      action: 'ROSTER_DELETE',
      refNo: entryId,
      summary: `Jadwal ${target.employeeName} (${target.date}) dihapus.`,
    });
    persist();
    closeModal('rosterEntryModal');
    renderEmployeesTab();
    renderGlobalBadges(getEnrichedProducts());
    showToast(`Jadwal ${target.employeeName} tanggal ${target.date} dihapus.`);
  }

  function updateRosterSwapPreview() {
    const box = document.getElementById('rosterSwapPreviewBox');
    if (!box) return;
    const dateVal = document.getElementById('rosterSwapDateInput')?.value || Store.todayIso();
    const empAId = document.getElementById('rosterSwapEmpASelect')?.value || '';
    const empBId = document.getElementById('rosterSwapEmpBSelect')?.value || '';
    const empA = (state.cashiers || []).find((c) => c.id === empAId);
    const empB = (state.cashiers || []).find((c) => c.id === empBId);
    if (!empA || !empB) {
      box.textContent = 'Pilih dua karyawan untuk melihat detail tukar shift.';
      return;
    }
    if (empA.id === empB.id) {
      box.innerHTML = '<strong>Pilih dua karyawan yang berbeda untuk menukar shift.</strong>';
      return;
    }
    const slotA = findRosterEntry(empA.id, empA.nama, dateVal);
    const slotB = findRosterEntry(empB.id, empB.nama, dateVal);
    const descA = slotA ? `${slotA.shiftCode}${slotA.startTime ? ` (${slotA.startTime}–${slotA.endTime})` : ''}` : `${empA.shift_default} (Default)`;
    const descB = slotB ? `${slotB.shiftCode}${slotB.startTime ? ` (${slotB.startTime}–${slotB.endTime})` : ''}` : `${empB.shift_default} (Default)`;
    box.innerHTML = `<strong>${escapeHtml(empA.nama)}</strong> [${escapeHtml(descA)}] ↔ <strong>${escapeHtml(empB.nama)}</strong> [${escapeHtml(descB)}] pada <strong>${escapeHtml(dateVal)}</strong>.`;
  }

  function openRosterSwapModal() {
    if (!isAdminOrOwnerRole()) {
      showToast('Tukar shift karyawan hanya dapat diproses oleh Admin atau Owner.', 'warning');
      return;
    }
    const cashiers = (state.cashiers || []).filter((c) => c && c.status !== 'Nonaktif');
    if (cashiers.length < 2) {
      showToast('Dibutuhkan minimal 2 karyawan aktif untuk tukar shift.', 'warning');
      return;
    }
    const dateEl = document.getElementById('rosterSwapDateInput');
    const empASel = document.getElementById('rosterSwapEmpASelect');
    const empBSel = document.getElementById('rosterSwapEmpBSelect');
    const reasonEl = document.getElementById('rosterSwapReasonInput');
    if (dateEl) dateEl.value = employeeAnchorDate || Store.todayIso();
    const optsHtml = cashiers
      .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nama)} (${escapeHtml(c.role)})</option>`)
      .join('');
    if (empASel) {
      empASel.innerHTML = optsHtml;
      empASel.value = cashiers[0].id;
    }
    if (empBSel) {
      empBSel.innerHTML = optsHtml;
      empBSel.value = cashiers[1].id;
    }
    if (reasonEl) reasonEl.value = '';
    updateRosterSwapPreview();
    openModal('rosterSwapModal');
  }

  function saveRosterSwapFromForm() {
    if (!isAdminOrOwnerRole()) {
      showToast('Tukar shift hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    const dateVal = document.getElementById('rosterSwapDateInput')?.value || '';
    const empAId = document.getElementById('rosterSwapEmpASelect')?.value || '';
    const empBId = document.getElementById('rosterSwapEmpBSelect')?.value || '';
    const reasonVal = document.getElementById('rosterSwapReasonInput')?.value.trim() || '';
    const empA = (state.cashiers || []).find((c) => c.id === empAId);
    const empB = (state.cashiers || []).find((c) => c.id === empBId);
    if (!empA || !empB || empA.id === empB.id || !/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      showToast('Pilih tanggal dan 2 karyawan yang berbeda.', 'warning');
      return;
    }
    if (!Array.isArray(state.employeeRoster)) state.employeeRoster = [];
    const templates = getShiftTemplatesList();
    const buildFallbackSlot = (emp) => {
      const defCode = Store.normalizeShiftType(emp.shift_default || 'Shift 1');
      const tpl = templates.find((t) => t.code === defCode) || templates[0];
      return Store.normalizeEmployeeRosterRecord({
        date: dateVal,
        cashierId: emp.id,
        employeeName: emp.nama,
        username: emp.username,
        role: emp.role,
        jabatan: emp.jabatan,
        shiftCode: tpl.code,
        templateId: tpl.id,
        startTime: tpl.start,
        endTime: tpl.end,
        status: tpl.isOff ? 'Libur' : 'Terjadwal',
      });
    };

    const slotA = findRosterEntry(empA.id, empA.nama, dateVal) || buildFallbackSlot(empA);
    const slotB = findRosterEntry(empB.id, empB.nama, dateVal) || buildFallbackSlot(empB);
    const actor = getActiveUserActor();
    const nowIso = new Date().toISOString();

    const newSlotA = Store.normalizeEmployeeRosterRecord({
      id: slotA.id,
      date: dateVal,
      cashierId: empA.id,
      employeeName: empA.nama,
      username: empA.username,
      role: empA.role,
      jabatan: empA.jabatan,
      shiftCode: slotB.shiftCode,
      templateId: slotB.templateId,
      startTime: slotB.startTime,
      endTime: slotB.endTime,
      taskFocus: slotB.taskFocus,
      note: reasonVal ? `Tukar shift: ${reasonVal}` : `Tukar shift dengan ${empB.nama}`,
      status: 'Tukar Shift',
      swappedWithName: empB.nama,
      updatedAt: nowIso,
      updatedBy: actor.name,
    });
    const newSlotB = Store.normalizeEmployeeRosterRecord({
      id: slotB.id,
      date: dateVal,
      cashierId: empB.id,
      employeeName: empB.nama,
      username: empB.username,
      role: empB.role,
      jabatan: empB.jabatan,
      shiftCode: slotA.shiftCode,
      templateId: slotA.templateId,
      startTime: slotA.startTime,
      endTime: slotA.endTime,
      taskFocus: slotA.taskFocus,
      note: reasonVal ? `Tukar shift: ${reasonVal}` : `Tukar shift dengan ${empA.nama}`,
      status: 'Tukar Shift',
      swappedWithName: empA.nama,
      updatedAt: nowIso,
      updatedBy: actor.name,
    });

    const upsertSlot = (rec) => {
      const idx = state.employeeRoster.findIndex((r) => r && ((r.id === rec.id) || (r.cashierId === rec.cashierId && r.date === rec.date)));
      if (idx >= 0) state.employeeRoster[idx] = rec;
      else state.employeeRoster.push(rec);
    };
    upsertSlot(newSlotA);
    upsertSlot(newSlotB);

    recordAuditLog({
      module: 'Karyawan',
      action: 'ROSTER_SWAP',
      refNo: dateVal,
      summary: `Tukar shift (${dateVal}): ${empA.nama} → ${newSlotA.shiftCode}, ${empB.nama} → ${newSlotB.shiftCode}.`,
    });
    persist();
    closeModal('rosterSwapModal');
    renderEmployeesTab();
    renderGlobalBadges(getEnrichedProducts());
    showToast(`Tukar shift ${empA.nama} & ${empB.nama} pada ${dateVal} berhasil disimpan.`);
  }

  function copyPreviousWeekRoster() {
    if (!isAdminOrOwnerRole()) {
      showToast('Salin jadwal hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    const anchorIso = employeeAnchorDate || Store.todayIso();
    if (!Array.isArray(state.employeeRoster)) state.employeeRoster = [];
    const actor = getActiveUserActor();
    let copiedCount = 0;
    let refLabel = '';

    if (employeeRosterMode === 'monthly') {
      const targetMonth = Store.getMonthDaysMeta(anchorIso);
      const prevAnchor = Store.addMonthsToIso(anchorIso, -1);
      const prevMonth = Store.getMonthDaysMeta(prevAnchor);
      refLabel = targetMonth.monthLabel;

      targetMonth.days.forEach((td, idx) => {
        const srcDay = prevMonth.days[idx] || prevMonth.days[prevMonth.days.length - 1];
        if (!srcDay) return;
        const sourceEntries = state.employeeRoster.filter((r) => r && r.date === srcDay.date);
        sourceEntries.forEach((src) => {
          const existingIdx = state.employeeRoster.findIndex(
            (r) => r && r.date === td.date && ((src.cashierId && r.cashierId === src.cashierId) || r.employeeName === src.employeeName)
          );
          const cloned = Store.normalizeEmployeeRosterRecord({
            ...src,
            id: existingIdx >= 0 ? state.employeeRoster[existingIdx].id : `ROS-${td.date.replace(/-/g, '')}-${src.cashierId || Store.uid()}`,
            date: td.date,
            status: src.shiftCode === 'Libur' ? 'Libur' : 'Terjadwal',
            swappedWithName: '',
            updatedAt: new Date().toISOString(),
            updatedBy: actor.name,
          });
          if (existingIdx >= 0) state.employeeRoster[existingIdx] = cloned;
          else state.employeeRoster.push(cloned);
          copiedCount += 1;
        });
      });

      if (!copiedCount) {
        showToast(`Tidak ditemukan data roster pada ${prevMonth.monthLabel} untuk disalin.`, 'warning');
        return;
      }
      recordAuditLog({
        module: 'Karyawan',
        action: 'ROSTER_COPY_MONTH',
        refNo: targetMonth.monthIso,
        summary: `Menyalin ${copiedCount} jadwal dari ${prevMonth.monthLabel} ke ${targetMonth.monthLabel}.`,
      });
    } else {
      const targetDays = getEmployeeWeekDays(anchorIso);
      const targetMonday = targetDays[0].date;
      const prevMonday = Store.addDaysToIso(targetMonday, -7);
      const prevDays = getEmployeeWeekDays(prevMonday);
      refLabel = targetMonday;

      prevDays.forEach((pd, idx) => {
        const targetDate = targetDays[idx].date;
        const sourceEntries = state.employeeRoster.filter((r) => r && r.date === pd.date);
        sourceEntries.forEach((src) => {
          const existingIdx = state.employeeRoster.findIndex(
            (r) => r && r.date === targetDate && ((src.cashierId && r.cashierId === src.cashierId) || r.employeeName === src.employeeName)
          );
          const cloned = Store.normalizeEmployeeRosterRecord({
            ...src,
            id: existingIdx >= 0 ? state.employeeRoster[existingIdx].id : `ROS-${targetDate.replace(/-/g, '')}-${src.cashierId || Store.uid()}`,
            date: targetDate,
            status: src.shiftCode === 'Libur' ? 'Libur' : 'Terjadwal',
            swappedWithName: '',
            updatedAt: new Date().toISOString(),
            updatedBy: actor.name,
          });
          if (existingIdx >= 0) state.employeeRoster[existingIdx] = cloned;
          else state.employeeRoster.push(cloned);
          copiedCount += 1;
        });
      });

      if (!copiedCount) {
        showToast('Tidak ditemukan data roster pada minggu sebelumnya untuk disalin.', 'warning');
        return;
      }
      recordAuditLog({
        module: 'Karyawan',
        action: 'ROSTER_COPY_WEEK',
        refNo: targetMonday,
        summary: `Menyalin ${copiedCount} jadwal dari minggu ${prevMonday} ke minggu ${targetMonday}.`,
      });
    }

    persist();
    renderEmployeesTab();
    renderGlobalBadges(getEnrichedProducts());
    showToast(`Berhasil menyalin ${copiedCount} slot jadwal ke periode ${refLabel}.`);
  }

  function generateDefaultWeekRoster() {
    if (!isAdminOrOwnerRole()) {
      showToast('Generate roster otomatis hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    const anchor = employeeAnchorDate || Store.todayIso();
    const cashiers = (state.cashiers || []).filter((c) => c && c.status !== 'Nonaktif');
    if (!cashiers.length) {
      showToast('Belum ada karyawan aktif.', 'warning');
      return;
    }
    const generated = Store.createDemoEmployeeRoster(cashiers, anchor, { fullMonth: true });
    if (!Array.isArray(state.employeeRoster)) state.employeeRoster = [];
    let addedCount = 0;
    generated.forEach((rec) => {
      const exists = state.employeeRoster.some(
        (r) => r && r.date === rec.date && ((rec.cashierId && r.cashierId === rec.cashierId) || r.employeeName === rec.employeeName)
      );
      if (!exists) {
        state.employeeRoster.push(rec);
        addedCount += 1;
      }
    });
    const monthMeta = Store.getMonthDaysMeta(anchor);
    recordAuditLog({
      module: 'Karyawan',
      action: 'ROSTER_GENERATE_DEFAULT',
      refNo: monthMeta.monthIso,
      summary: `Mengisi ${addedCount} slot jadwal default periode ${monthMeta.monthLabel}.`,
    });
    persist();
    renderEmployeesTab();
    renderGlobalBadges(getEnrichedProducts());
    showToast(addedCount > 0 ? `${addedCount} slot jadwal default ${monthMeta.monthLabel} berhasil diisi.` : `Seluruh slot ${monthMeta.monthLabel} sudah terisi.`);
  }

  function exportEmployeeRosterCsv() {
    const anchorIso = employeeAnchorDate || Store.todayIso();
    const days = employeeRosterMode === 'monthly'
      ? Store.getMonthDaysMeta(anchorIso).days
      : employeeRosterMode === 'daily'
        ? [{ date: anchorIso, dayFull: anchorIso }]
        : getEmployeeWeekDays(anchorIso);
    const cashiers = getFilteredEmployeeCashiers();
    if (!cashiers.length) {
      showToast('Tidak ada data karyawan untuk diekspor.', 'warning');
      return;
    }
    const headers = ['Tanggal', 'Hari', 'ID Staf', 'Nama Karyawan', 'Role', 'Jabatan', 'Shift', 'Jam Mulai', 'Jam Selesai', 'Status', 'Penugasan', 'Catatan'];
    const rows = [];
    days.forEach((d) => {
      cashiers.forEach((c) => {
        const entry = findRosterEntry(c.id, c.nama, d.date);
        rows.push([
          d.date,
          d.dayFull || d.date,
          c.id,
          c.nama,
          c.role,
          c.jabatan || '',
          entry ? entry.shiftCode : 'Belum Diatur',
          entry ? entry.startTime || '-' : '-',
          entry ? entry.endTime || '-' : '-',
          entry ? entry.status : '-',
          entry ? entry.taskFocus || '-' : '-',
          entry ? entry.note || '' : '',
        ]);
      });
    });
    if (typeof Export.exportCsv === 'function') {
      Export.exportCsv(`roster-karyawan-${Store.getWeekMondayIso(anchorIso)}.csv`, headers, rows);
      showToast(`Roster karyawan (${rows.length} baris) berhasil diekspor ke CSV.`);
    }
  }

  function saveEmployeeScheduleSettingsFromForm() {
    if (!isAdminOrOwnerRole()) {
      showToast('Pengaturan penjadwalan hanya dapat diubah oleh Admin atau Owner.', 'warning');
      return;
    }
    const sched = getEmployeeScheduleSettings();
    const tolIn = Number(document.getElementById('schedClockInTolInput')?.value);
    const graceOut = Number(document.getElementById('schedOvertimeGraceInput')?.value);
    const handStart = document.getElementById('schedHandoverStartInput')?.value || '13:45';
    const handEnd = document.getElementById('schedHandoverEndInput')?.value || '15:00';
    const reqEarly = Boolean(document.getElementById('schedRequireEarlyReasonCheck')?.checked);
    const strictIn = Boolean(document.getElementById('schedStrictClockInCheck')?.checked);
    const autoDef = Boolean(document.getElementById('schedAutoDefaultShiftCheck')?.checked);
    const actor = getActiveUserActor();

    state.scheduleSettings = Store.normalizeScheduleSettings(
      {
        ...sched,
        clockInToleranceMinutes: Number.isFinite(tolIn) ? tolIn : sched.clockInToleranceMinutes,
        overtimeGraceMinutes: Number.isFinite(graceOut) ? graceOut : sched.overtimeGraceMinutes,
        handoverStart: handStart,
        handoverEnd: handEnd,
        requireEarlyLeaveReason: reqEarly,
        strictClockIn: strictIn,
        autoAssignDefaultShift: autoDef,
        updatedAt: new Date().toISOString(),
        updatedBy: actor.name,
      },
      state.settings
    );
    state.settings.overtimeGraceMinutes = state.scheduleSettings.overtimeGraceMinutes;

    recordAuditLog({
      module: 'Karyawan',
      action: 'SCHEDULE_SETTINGS_SAVE',
      refNo: 'SCHED',
      summary: `Pengaturan penjadwalan disimpan (Toleransi masuk ${state.scheduleSettings.clockInToleranceMinutes} mnt, lembur ${state.scheduleSettings.overtimeGraceMinutes} mnt).`,
    });
    persist();
    renderEmployeesTab();
    showToast('Pengaturan penjadwalan shift & toleransi kehadiran berhasil disimpan.');
  }

  function openShiftTemplateModal(tplId = null) {
    if (!isAdminOrOwnerRole()) {
      showToast('Kelola pola shift hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    const templates = getShiftTemplatesList();
    const existing = tplId ? templates.find((t) => t.id === tplId) : null;
    const idEl = document.getElementById('shiftTplIdInput');
    const codeEl = document.getElementById('shiftTplCodeInput');
    const nameEl = document.getElementById('shiftTplNameInput');
    const startEl = document.getElementById('shiftTplStartInput');
    const endEl = document.getElementById('shiftTplEndInput');
    const inStartEl = document.getElementById('shiftTplClockInStartInput');
    const inMaxEl = document.getElementById('shiftTplClockInMaxInput');
    const colorEl = document.getElementById('shiftTplColorSelect');
    const activeEl = document.getElementById('shiftTplActiveCheck');
    const titleEl = document.getElementById('shiftTemplateModalTitle');

    if (existing) {
      if (idEl) idEl.value = existing.id;
      if (codeEl) codeEl.value = existing.code;
      if (nameEl) nameEl.value = existing.name;
      if (startEl) startEl.value = existing.start || '';
      if (endEl) endEl.value = existing.end || '';
      if (inStartEl) inStartEl.value = existing.clockInStart || '';
      if (inMaxEl) inMaxEl.value = existing.clockInMax || '';
      if (colorEl) colorEl.value = existing.colorKey || 'custom';
      if (activeEl) activeEl.checked = existing.active !== false;
      if (titleEl) titleEl.innerHTML = `${uiIconHtml('clock', { size: 18 })} Edit Pola Shift`;
    } else {
      if (idEl) idEl.value = '';
      if (codeEl) codeEl.value = '';
      if (nameEl) nameEl.value = '';
      if (startEl) startEl.value = '10:00';
      if (endEl) endEl.value = '18:00';
      if (inStartEl) inStartEl.value = '09:45';
      if (inMaxEl) inMaxEl.value = '10:00';
      if (colorEl) colorEl.value = 'custom';
      if (activeEl) activeEl.checked = true;
      if (titleEl) titleEl.innerHTML = `${uiIconHtml('clock', { size: 18 })} Tambah Pola Shift Baru`;
    }
    openModal('shiftTemplateModal');
  }

  function saveShiftTemplateFromForm() {
    if (!isAdminOrOwnerRole()) {
      showToast('Simpan pola shift hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    const sched = getEmployeeScheduleSettings();
    const idVal = document.getElementById('shiftTplIdInput')?.value.trim() || '';
    const codeVal = document.getElementById('shiftTplCodeInput')?.value.trim() || '';
    const nameVal = document.getElementById('shiftTplNameInput')?.value.trim() || '';
    const startVal = document.getElementById('shiftTplStartInput')?.value || '10:00';
    const endVal = document.getElementById('shiftTplEndInput')?.value || '18:00';
    const inStartVal = document.getElementById('shiftTplClockInStartInput')?.value || startVal;
    const inMaxVal = document.getElementById('shiftTplClockInMaxInput')?.value || startVal;
    const colorVal = document.getElementById('shiftTplColorSelect')?.value || 'custom';
    const activeVal = Boolean(document.getElementById('shiftTplActiveCheck')?.checked);

    if (!codeVal || !nameVal) {
      showToast('Kode shift dan nama pola wajib diisi.', 'warning');
      return;
    }
    const list = sched.templates.slice();
    const idx = idVal ? list.findIndex((t) => t.id === idVal) : -1;
    const newTpl = Store.normalizeShiftTemplateRecord(
      {
        id: idVal || `tpl_${codeVal.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Store.uid().slice(-4)}`,
        code: codeVal,
        name: nameVal,
        start: startVal,
        end: endVal,
        clockInStart: inStartVal,
        clockInMax: inMaxVal,
        colorKey: colorVal,
        isOff: colorVal === 'off' || codeVal.toLowerCase() === 'libur',
        active: activeVal,
        sortOrder: idx >= 0 ? list[idx].sortOrder : list.length + 1,
      },
      list.length
    );
    if (idx >= 0) list[idx] = newTpl;
    else list.push(newTpl);

    state.scheduleSettings = Store.normalizeScheduleSettings({ ...sched, templates: list }, state.settings);
    recordAuditLog({
      module: 'Karyawan',
      action: idx >= 0 ? 'SHIFT_TEMPLATE_UPDATE' : 'SHIFT_TEMPLATE_CREATE',
      refNo: newTpl.id,
      summary: `Pola shift "${newTpl.name}" disimpan.`,
    });
    persist();
    closeModal('shiftTemplateModal');
    renderEmployeesTab();
    showToast(`Pola shift "${newTpl.name}" berhasil disimpan.`);
  }

  function deleteShiftTemplateById(tplId) {
    if (!isAdminOrOwnerRole()) {
      showToast('Hapus pola shift hanya dapat dilakukan oleh Admin atau Owner.', 'warning');
      return;
    }
    const coreIds = new Set(['shift_1', 'shift_2', 'flexible', 'off']);
    if (!tplId || coreIds.has(tplId)) {
      showToast('Pola shift inti toko tidak dapat dihapus.', 'warning');
      return;
    }
    const sched = getEmployeeScheduleSettings();
    const target = sched.templates.find((t) => t.id === tplId);
    if (!target) return;
    const nextTemplates = sched.templates.filter((t) => t.id !== tplId);
    state.scheduleSettings = Store.normalizeScheduleSettings({ ...sched, templates: nextTemplates }, state.settings);
    recordAuditLog({
      module: 'Karyawan',
      action: 'SHIFT_TEMPLATE_DELETE',
      refNo: tplId,
      summary: `Pola shift "${target.name}" dihapus.`,
    });
    persist();
    renderEmployeesTab();
    showToast(`Pola shift "${target.name}" dihapus.`);
  }

  function openCashierModal(cashierId = null) {
    if (!hasPermission('sys_settings_rjab')) {
      showToast('Pengelolaan akun & RJAB khusus Owner.', 'warning');
      return;
    }
    const form = document.getElementById('cashierForm');
    if (form && typeof form.reset === 'function') form.reset();
    const origEl = document.getElementById('cashierEditOriginalId');
    const idEl = document.getElementById('cashierIdInput');
    const usernameEl = document.getElementById('cashierUsernameInput');
    const nameEl = document.getElementById('cashierNameInput');
    const jabatanEl = document.getElementById('cashierJabatanInput');
    const phoneEl = document.getElementById('cashierPhoneInput');
    const roleEl = document.getElementById('cashierRoleInput');
    const shiftEl = document.getElementById('cashierShiftDefaultInput');
    const statusEl = document.getElementById('cashierStatusInput');
    const pinEl = document.getElementById('cashierPinInput');
    const titleEl = document.getElementById('cashierModalTitle');

    if (cashierId) {
      const c = (state.cashiers || []).find((x) => x && x.id === cashierId);
      if (!c) return;
      if (titleEl) titleEl.textContent = `Edit Akun RJAB — ${c.nama}`;
      if (origEl) origEl.value = c.id;
      if (idEl) idEl.value = c.id;
      if (usernameEl) usernameEl.value = c.username || Store.sanitizeUsername(c.nama);
      if (nameEl) nameEl.value = c.nama;
      if (jabatanEl) jabatanEl.value = c.jabatan || Store.getDefaultJabatanByRole(c.role, c.shift_default);
      if (phoneEl) phoneEl.value = c.no_hp || '';
      if (roleEl) roleEl.value = c.role || 'Kasir';
      if (shiftEl) shiftEl.value = c.shift_default || 'Shift 1';
      if (statusEl) statusEl.value = c.status || 'Aktif';
      if (pinEl) pinEl.value = c.pin_or_password || '1234';
      renderCashierCustomPermBox(c.role || 'Kasir', Boolean(c.useCustomPermissions), c.customPermissions || {});
    } else {
      const nextNum = (state.cashiers || []).length + 1;
      const suggestedId = `KSR-${String(nextNum).padStart(2, '0')}`;
      if (titleEl) titleEl.textContent = 'Tambah Akun Pengguna Baru (RJAB)';
      if (origEl) origEl.value = '';
      if (idEl) idEl.value = suggestedId;
      if (usernameEl) usernameEl.value = '';
      if (jabatanEl) jabatanEl.value = 'Kasir Shift 1';
      if (roleEl) roleEl.value = 'Kasir';
      if (shiftEl) shiftEl.value = 'Shift 1';
      if (statusEl) statusEl.value = 'Aktif';
      if (pinEl) pinEl.value = '1234';
      renderCashierCustomPermBox('Kasir', false, {});
    }
    openModal('cashierModal');
    if (nameEl) focusNoScroll(nameEl);
  }

  function updateLoginAttendancePreview(nowDate = new Date()) {
    const selEl = document.getElementById('loginCashierSelect');
    const shiftSelEl = document.getElementById('loginShiftTypeSelect');
    const timeBoxEl = document.getElementById('loginCurrentTimeBox');
    const previewEl = document.getElementById('loginAttendancePreview');
    const earlyWrapEl = document.getElementById('loginEarlyConfirmWrap');
    const earlyCheckEl = document.getElementById('loginEarlyConfirmCheck');
    const earlyLabelEl = document.getElementById('loginEarlyConfirmLabel');
    const handoverEl = document.getElementById('loginHandoverNotice');
    const roleBadgeEl = document.getElementById('loginSelectedRoleBadge');

    const cashier = findCashierByIdOrName({ cashierId: selEl?.value || '' });
    if (roleBadgeEl) {
      if (cashier) {
        const jab = cashier.jabatan || Store.getDefaultJabatanByRole(cashier.role, cashier.shift_default);
        roleBadgeEl.innerHTML = `<span class="badge ${getCashierRoleBadgeClass(cashier.role)}">${escapeHtml(cashier.role)}</span> &bull; <strong>${escapeHtml(jab)}</strong> <span class="muted">(@${escapeHtml(cashier.username || Store.sanitizeUsername(cashier.nama))})</span>`;
      } else {
        roleBadgeEl.textContent = '-';
      }
    }
    const quickBar = document.getElementById('loginQuickAccountBar');
    if (quickBar && typeof quickBar.querySelectorAll === 'function') {
      quickBar.querySelectorAll('.login-quick-chip').forEach((chip) => {
        chip.classList.toggle('is-selected', Boolean(cashier && chip.dataset?.id === cashier.id));
      });
    }
    const rawShiftChoice = shiftSelEl?.value || 'AUTO';
    const resolvedShift =
      rawShiftChoice === 'AUTO'
        ? Store.detectShiftByTime(nowDate, cashier?.shift_default || 'Fleksibel')
        : Store.normalizeShiftType(rawShiftChoice);
    const evalIn = Store.evaluateClockInTime(resolvedShift, nowDate);

    if (timeBoxEl) {
      timeBoxEl.textContent = `${evalIn.localDate} • ${evalIn.localTime} WIB (Waktu Perangkat)`;
    }

    const outgoing = getOpenShifts().filter(
      (s) => !cashier || (s.cashierId !== cashier.id && String(s.cashierName || '').trim().toLowerCase() !== cashier.nama.toLowerCase())
    );
    if (handoverEl) {
      if (outgoing.length > 0 && Store.isHandoverWindow(nowDate)) {
        const txt = `Pergantian Shift (13:45–15:00): Shift aktif "${outgoing[0].cashierName}" tetap dibiarkan menyelesaikan rekap kas hingga jam 15:00, dan transaksi kasir yang sedang berjalan tidak akan dimatikan.`;
        handoverEl.hidden = false;
        handoverEl.textContent = txt;
        handoverEl.innerHTML = `${uiIconHtml('refresh-cw', { size: 14, cls: 'ui-icon-accent' })}<span>${escapeHtml(txt)}</span>`;
      } else if (outgoing.length > 0) {
        const txt = `Catatan: Terdapat shift laci terbuka milik "${outgoing[0].cashierName}". Login oper shift tidak akan menghapus keranjang belanja yang sedang aktif.`;
        handoverEl.hidden = false;
        handoverEl.textContent = txt;
        handoverEl.innerHTML = `${uiIconHtml('info', { size: 14, cls: 'ui-icon-muted' })}<span>${escapeHtml(txt)}</span>`;
      } else {
        handoverEl.hidden = true;
      }
    }

    if (previewEl) {
      previewEl.classList.remove('is-ontime', 'is-late', 'is-too-early');
      if (evalIn.isTooEarly) {
        previewEl.classList.add('is-too-early');
      } else if (evalIn.isLate) {
        previewEl.classList.add('is-late');
      } else {
        previewEl.classList.add('is-ontime');
      }
      previewEl.innerHTML = `
        <div><strong>Shift Terpilih:</strong> ${escapeHtml(evalIn.shiftType)} (${escapeHtml(evalIn.timeRange)}) &bull; Window Normal: ${escapeHtml(evalIn.windowRange)}</div>
        <div><strong>Status Absen Masuk:</strong> ${escapeHtml(evalIn.status)}${evalIn.isLate ? ` (+${evalIn.lateMinutes} menit)` : evalIn.isTooEarly ? ` (-${evalIn.earlyMinutes} menit)` : ''}</div>
        <div style="font-size:11.5px;opacity:0.9;">${escapeHtml(evalIn.message)}</div>
      `;
    }

    if (earlyWrapEl) {
      const strict = Boolean(state.settings?.strictShiftEntryRule);
      earlyWrapEl.hidden = !evalIn.isTooEarly || strict;
      if (earlyLabelEl && evalIn.isTooEarly) {
        const txt = strict
          ? `Login diblokir aturan ketat toko sebelum ${evalIn.windowRange}.`
          : `Belum masuk window absen normal (${evalIn.windowRange}). Centang untuk konfirmasi tetap login & catat "Masuk Awal".`;
        earlyLabelEl.textContent = txt;
        earlyLabelEl.innerHTML = `${uiIconHtml(strict ? 'ban' : 'alert-triangle', { size: 14, cls: strict ? 'ui-icon-danger' : 'ui-icon-warn' })}<span>${escapeHtml(txt)}</span>`;
      }
      if (!evalIn.isTooEarly && earlyCheckEl) {
        earlyCheckEl.checked = false;
      }
    }
  }

  function renderLoginRoleAccounts({ preferredId = '', ignoreExistingSelect = false } = {}) {
    const allActive = (state.cashiers || []).filter((c) => c && c.status === 'Aktif');
    const roleBar = document.getElementById('loginRoleFilterBar');
    if (roleBar && typeof roleBar.querySelectorAll === 'function') {
      roleBar.querySelectorAll('.auth-role-tab').forEach((btn) => {
        btn.classList.toggle('active', (btn.dataset?.loginRole || 'ALL') === loginRoleFilter);
      });
    }
    const filtered = loginRoleFilter === 'ALL'
      ? allActive
      : allActive.filter((c) => Store.normalizeCashierRole(c.role) === loginRoleFilter);

    const selEl = document.getElementById('loginCashierSelect');
    const quickBar = document.getElementById('loginQuickAccountBar');
    const currSel = preferredId || (!ignoreExistingSelect ? (selEl?.value || '') : '');
    const selectedTarget =
      (currSel && filtered.find((c) => c.id === currSel)) ||
      filtered.find((c) => c.id !== state.activeCashierSession?.cashierId) ||
      filtered[0] ||
      null;

    if (selEl) {
      if (filtered.length) {
        selEl.innerHTML = filtered
          .map((c) => {
            const jab = c.jabatan || Store.getDefaultJabatanByRole(c.role, c.shift_default);
            return `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nama)} (@${escapeHtml(c.username || Store.sanitizeUsername(c.nama))}) — ${escapeHtml(c.role)} • ${escapeHtml(jab)}</option>`;
          })
          .join('');
        if (selectedTarget) selEl.value = selectedTarget.id;
      } else {
        selEl.innerHTML = `<option value="">Belum ada akun aktif untuk role ${escapeHtml(loginRoleFilter)}</option>`;
        selEl.value = '';
      }
    }

    if (quickBar) {
      if (filtered.length) {
        quickBar.innerHTML = filtered
          .map((c) => {
            const jab = c.jabatan || Store.getDefaultJabatanByRole(c.role, c.shift_default);
            const isSel = selectedTarget && selectedTarget.id === c.id;
            return `
              <button type="button" class="login-quick-chip ${isSel ? 'is-selected' : ''}" data-id="${escapeHtml(c.id)}">
                <span><strong>${escapeHtml(c.nama)}</strong> <span class="badge ${getCashierRoleBadgeClass(c.role)}">${escapeHtml(c.role)}</span></span>
                <span class="login-quick-chip-meta">${escapeHtml(jab)} &bull; @${escapeHtml(c.username || Store.sanitizeUsername(c.nama))}</span>
              </button>
            `;
          })
          .join('');
      } else {
        quickBar.innerHTML = `<div class="muted" style="font-size:12px;">Belum ada akun aktif untuk role <strong>${escapeHtml(loginRoleFilter)}</strong>. Owner dapat menambah akun baru di menu <strong>Akun, Shift &amp; RJAB</strong>.</div>`;
      }
    }
    return selectedTarget;
  }

  function openCashierLoginModal({ cashierId = '' } = {}) {
    const activeCashiers = (state.cashiers || []).filter((c) => c && c.status === 'Aktif');
    if (!activeCashiers.length) {
      showToast('Tidak ada akun pengguna berstatus Aktif. Tambahkan atau aktifkan akun terlebih dahulu.', 'warning');
      switchTab('cashiers');
      return;
    }

    closeAllOverlaysForAuthTransition({ exceptModalId: 'cashierLoginModal' });
    setLoginErrorBanner('');
    loginRoleFilter = 'ALL';
    const selectedTarget = renderLoginRoleAccounts({ preferredId: cashierId, ignoreExistingSelect: true });

    const unameEl = document.getElementById('loginUsernameInput');
    if (unameEl) {
      unameEl.value = cashierId && selectedTarget ? (selectedTarget.username || selectedTarget.id) : '';
    }
    const pinEl = document.getElementById('loginCashierPinInput');
    if (pinEl) pinEl.value = '';
    setLoginPinVisibility(false);

    const authed = isUserAuthenticated();
    const backBtn = document.getElementById('btnLoginBackToApp');
    const closeBtn = document.getElementById('btnCloseLoginModal');
    const footerBackBtn = document.getElementById('btnLoginFooterBack');
    if (backBtn) backBtn.hidden = !authed;
    if (closeBtn) closeBtn.hidden = !authed;
    if (footerBackBtn) footerBackBtn.hidden = !authed;

    openModal('cashierLoginModal');
    focusNoScroll(cashierId ? pinEl : (unameEl || pinEl));
  }

  function getSelectedLogoutSession() {
    const sessions = getActiveCashierSessions();
    if (!sessions.length) return null;
    const selEl = document.getElementById('logoutTargetCashierSelect');
    const selectedKey = selEl && !document.getElementById('logoutTargetGroup')?.hidden ? selEl.value : '';
    if (selectedKey) {
      const found = sessions.find((s) => getSessionIdentityKey(s) === selectedKey);
      if (found) return found;
    }
    return state.activeCashierSession || sessions[sessions.length - 1] || null;
  }

  function updateLogoutAttendancePreview(nowDate = new Date()) {
    const sess = getSelectedLogoutSession();
    const metaEl = document.getElementById('logoutCashierMeta');
    const previewEl = document.getElementById('logoutAttendancePreview');
    const earlyGroupEl = document.getElementById('logoutEarlyReasonGroup');
    const earlyReqEl = document.getElementById('logoutEarlyReasonReqLabel');
    const openShiftWarnEl = document.getElementById('logoutOpenShiftWarning');
    const closeFirstBtn = document.getElementById('btnLogoutCloseShiftFirst');

    if (!sess) return;
    if (metaEl) {
      metaEl.textContent = `${sess.cashierId || '-'} • ${sess.cashierName} (${sess.role}) • ${sess.shiftType} • Masuk ${sess.clockInLocalTime}`;
    }
    const activeLog = (state.attendanceLogs || []).find((l) => l && l.id === sess.attendanceLogId);
    const evalOut = Store.evaluateClockOutTime(sess.shiftType, nowDate, {
      overtimeGraceMinutes: state.settings?.overtimeGraceMinutes ?? 15,
      clockInDate: activeLog?.date || Store.localDateIso(sess.clockInAt),
    });

    if (previewEl) {
      previewEl.classList.remove('is-ontime', 'is-early-leave', 'is-overtime');
      if (evalOut.isEarlyLeave) previewEl.classList.add('is-early-leave');
      else if (evalOut.isOvertime) previewEl.classList.add('is-overtime');
      else previewEl.classList.add('is-ontime');
      previewEl.innerHTML = `
        <div><strong>Sesi Aktif:</strong> ${escapeHtml(sess.cashierName)} (${escapeHtml(sess.shiftType)}) &bull; Masuk: ${escapeHtml(sess.clockInLocalTime)} (${escapeHtml(sess.clockInStatus)})</div>
        <div><strong>Jam Keluar Saat Ini:</strong> ${escapeHtml(evalOut.localTime)} &bull; <strong>Status Keluar:</strong> ${escapeHtml(evalOut.status)}${evalOut.isEarlyLeave ? ` (-${evalOut.earlyLeaveMinutes} mnt sebelum ${evalOut.scheduledEnd})` : evalOut.isOvertime ? ` (+${evalOut.overtimeMinutes} mnt)` : ''}</div>
        <div style="font-size:11.5px;opacity:0.9;">${escapeHtml(evalOut.message)}</div>
      `;
    }

    if (earlyGroupEl) {
      earlyGroupEl.hidden = !evalOut.isEarlyLeave;
      if (earlyReqEl) {
        earlyReqEl.textContent = state.settings?.requireEarlyLeaveReason ? '(Wajib)' : '(Opsional)';
      }
    }

    const ownOpenShift = getOpenShifts().find(
      (s) =>
        (sess.shiftId && s.id === sess.shiftId) ||
        (sess.cashierId && s.cashierId && s.cashierId === sess.cashierId) ||
        String(s.cashierName || '').trim().toLowerCase() === sess.cashierName.toLowerCase()
    );
    if (openShiftWarnEl) {
      if (ownOpenShift) {
        const txt = `Laci Kas ${ownOpenShift.shiftNo} (${ownOpenShift.cashierName}) masih berstatus Terbuka. Disarankan klik "Tutup Shift & Rekap Kas Dulu" agar rekap kasir & absen keluar tercatat bersamaan.`;
        openShiftWarnEl.hidden = false;
        openShiftWarnEl.textContent = txt;
        openShiftWarnEl.innerHTML = `${uiIconHtml('circle-dollar-sign', { size: 14, cls: 'ui-icon-warn' })}<span>${escapeHtml(txt)}</span>`;
      } else {
        openShiftWarnEl.hidden = true;
      }
    }
    if (closeFirstBtn) {
      closeFirstBtn.hidden = !ownOpenShift;
      closeFirstBtn.dataset.shiftId = ownOpenShift ? ownOpenShift.id : '';
    }
  }

  function openCashierLogoutModal({ cashierId = '', cashierName = '' } = {}) {
    const sessions = getActiveCashierSessions();
    if (!sessions.length) {
      openCashierLoginModal();
      return;
    }
    const cleanTargetName = String(cashierName || '').trim().toLowerCase();
    const preselected =
      sessions.find(
        (s) =>
          (cashierId && s.cashierId === cashierId) ||
          (cleanTargetName && String(s.cashierName || '').trim().toLowerCase() === cleanTargetName)
      ) ||
      state.activeCashierSession ||
      sessions[sessions.length - 1];

    const targetGroup = document.getElementById('logoutTargetGroup');
    const targetSel = document.getElementById('logoutTargetCashierSelect');
    if (targetSel) {
      targetSel.innerHTML = sessions
        .map(
          (s) =>
            `<option value="${escapeHtml(getSessionIdentityKey(s))}">${escapeHtml(s.cashierName)} (${escapeHtml(s.shiftType)} • Masuk ${escapeHtml(s.clockInLocalTime)})</option>`
        )
        .join('');
      if (preselected) targetSel.value = getSessionIdentityKey(preselected);
    }
    if (targetGroup) {
      targetGroup.hidden = sessions.length <= 1;
    }

    const reasonEl = document.getElementById('logoutEarlyLeaveReasonInput');
    if (reasonEl) reasonEl.value = '';
    const noteEl = document.getElementById('logoutNoteInput');
    if (noteEl) noteEl.value = '';
    updateLogoutAttendancePreview(new Date());
    openModal('cashierLogoutModal');
  }

  function getOperHandoverContext(nowDate = new Date()) {
    const sess = state.activeCashierSession;
    const activeShift = getActiveShift();
    const outgoingShift = activeShift || getOpenShifts()[0] || null;
    const outgoingName =
      sess?.cashierName ||
      outgoingShift?.cashierName ||
      state.settings?.cashierName ||
      state.settings?.defaultOfficer ||
      'Kasir';
    const outgoingCashier = findCashierByIdOrName({
      cashierId: sess?.cashierId || outgoingShift?.cashierId || '',
      cashierName: outgoingName,
    });
    const inHandover = Store.isHandoverWindow(nowDate);
    const outgoingShiftType = Store.normalizeShiftType(
      sess?.shiftType || outgoingShift?.shiftType || outgoingCashier?.shift_default || (inHandover ? 'Shift 1' : Store.detectShiftByTime(nowDate))
    );
    const activeAttLog =
      (sess?.attendanceLogId && (state.attendanceLogs || []).find((l) => l && l.id === sess.attendanceLogId)) ||
      (outgoingShift?.attendanceLogId && (state.attendanceLogs || []).find((l) => l && l.id === outgoingShift.attendanceLogId)) ||
      (state.attendanceLogs || []).slice().reverse().find(
        (l) =>
          l &&
          !l.clockOutAt &&
          ((outgoingCashier?.id && l.cashierId === outgoingCashier.id) ||
            String(l.cashierName || '').trim().toLowerCase() === String(outgoingName || '').trim().toLowerCase())
      ) ||
      null;

    const clockInDate = activeAttLog?.date || Store.localDateIso(outgoingShift?.openedAt || sess?.clockInAt || nowDate);
    const evalOut = Store.evaluateClockOutTime(outgoingShiftType, nowDate, {
      overtimeGraceMinutes: state.settings?.overtimeGraceMinutes ?? 15,
      clockInDate,
    });
    const expectedDrawerCash = outgoingShift ? computeShiftSummary(outgoingShift).expectedCash : 0;

    return {
      sess,
      outgoingShift,
      outgoingName,
      outgoingCashier,
      outgoingShiftType,
      activeAttLog,
      evalOut,
      expectedDrawerCash,
      inHandover,
    };
  }

  function updateOperShiftPreview(nowDate = new Date()) {
    const ctx = getOperHandoverContext(nowDate);
    const bannerEl = document.getElementById('operShiftWindowBanner');
    if (bannerEl) {
      if (ctx.inHandover) {
        const txt = `Masa Pergantian Shift Aktif (${Store.HANDOVER_WINDOW.label}) • Jam sekarang ${ctx.evalOut.localTime} WIB — Window absen masuk Shift 2: 13:45–14:00 (maks. 14:00).`;
        bannerEl.className = 'shift-meta-notice is-handover';
        bannerEl.textContent = txt;
        bannerEl.innerHTML = `${uiIconHtml('refresh-cw', { size: 14, cls: 'ui-icon-accent' })}<span>${escapeHtml(txt)}</span>`;
      } else {
        const txt = `Di luar jam pergantian reguler (13:45–15:00) • Jam sekarang ${ctx.evalOut.localTime} WIB — Oper shift tetap mencatat absen keluar & masuk secara akurat.`;
        bannerEl.className = 'shift-meta-notice is-warning';
        bannerEl.textContent = txt;
        bannerEl.innerHTML = `${uiIconHtml('info', { size: 14, cls: 'ui-icon-warn' })}<span>${escapeHtml(txt)}</span>`;
      }
    }

    const cartBox = document.getElementById('operActiveCartNotice');
    const cartSummaryEl = document.getElementById('operActiveCartSummaryText');
    const holdChk = document.getElementById('operHoldActiveCartCheck');
    const hasCart = Array.isArray(posCart) && posCart.length > 0;
    if (cartBox) cartBox.hidden = !hasCart;
    if (hasCart && cartSummaryEl) {
      const cust = (state.customers || []).find((c) => c.id === posCustomerId);
      const evalRes = Pricing.evaluatePosCart(posCart, state.products, cust, state.settings, getPosExtraPricingOptions());
      cartSummaryEl.textContent = `${posCart.length} baris item • Total sementara ${formatRupiah(evalRes.grandTotal)} (${cust?.name || 'Pelanggan Umum'}).`;
    }

    const outBox = document.getElementById('operOutgoingInfoBox');
    if (outBox) {
      outBox.classList.remove('is-ontime', 'is-early-leave', 'is-overtime');
      outBox.classList.add('is-ontime');
      const clockInDisplay = ctx.sess?.clockInLocalTime || ctx.activeAttLog?.clockInLocalTime || (ctx.outgoingShift ? formatShiftTimeShort(ctx.outgoingShift.openedAt) : '-');
      outBox.innerHTML = `
        <div><strong>Kasir Bertugas:</strong> ${escapeHtml(ctx.outgoingName)} (${escapeHtml(ctx.outgoingShiftType)})</div>
        <div><strong>Masuk:</strong> ${escapeHtml(clockInDisplay)} &bull; <strong>Oper Pukul:</strong> ${escapeHtml(ctx.evalOut.localTime)} WIB</div>
        <div><strong>Status Setelah Oper:</strong> Tetap Aktif (2 kasir aktif hingga ${escapeHtml(ctx.outgoingName)} klik Logout)</div>
      `;
    }

    const inSel = document.getElementById('operIncomingCashierSelect');
    const inShiftSel = document.getElementById('operIncomingShiftSelect');
    const inCashier = findCashierByIdOrName({ cashierId: inSel?.value || '' });
    const rawShiftChoice = inShiftSel?.value || 'AUTO';
    const resolvedInShift =
      rawShiftChoice === 'AUTO'
        ? (ctx.inHandover ? 'Shift 2' : Store.detectShiftByTime(nowDate, inCashier?.shift_default || 'Fleksibel'))
        : Store.normalizeShiftType(rawShiftChoice);
    const evalIn = Store.evaluateClockInTime(resolvedInShift, nowDate);

    const inBox = document.getElementById('operIncomingEvalBox');
    if (inBox) {
      inBox.classList.remove('is-ontime', 'is-late', 'is-too-early');
      if (evalIn.isTooEarly) inBox.classList.add('is-too-early');
      else if (evalIn.isLate) inBox.classList.add('is-late');
      else inBox.classList.add('is-ontime');
      inBox.innerHTML = `
        <div><strong>Shift Masuk:</strong> ${escapeHtml(evalIn.shiftType)} (${escapeHtml(evalIn.timeRange)})</div>
        <div><strong>Status Absen Masuk:</strong> ${escapeHtml(evalIn.status)}${evalIn.isLate ? ` (+${evalIn.lateMinutes} menit setelah ${evalIn.scheduledStart})` : evalIn.isTooEarly ? ` (-${evalIn.earlyMinutes} menit)` : ` (${evalIn.windowRange})`}</div>
      `;
    }

    const earlyWrap = document.getElementById('operEarlyConfirmWrap');
    const earlyChk = document.getElementById('operEarlyConfirmCheck');
    const earlyLbl = document.getElementById('operEarlyConfirmLabel');
    if (earlyWrap) {
      const strict = Boolean(state.settings?.strictShiftEntryRule);
      earlyWrap.hidden = !evalIn.isTooEarly || strict;
      if (earlyLbl && evalIn.isTooEarly) {
        const txt = `Belum masuk window normal (${evalIn.windowRange}). Centang untuk konfirmasi tetap login lebih awal.`;
        earlyLbl.textContent = txt;
        earlyLbl.innerHTML = `${uiIconHtml('alert-triangle', { size: 14, cls: 'ui-icon-warn' })}<span>${escapeHtml(txt)}</span>`;
      }
      if (!evalIn.isTooEarly && earlyChk) earlyChk.checked = false;
    }

    const expEl = document.getElementById('operExpectedDrawerEl');
    if (expEl) expEl.textContent = formatRupiah(ctx.expectedDrawerCash);

    const willHold = hasCart && Boolean(holdChk?.checked);
    const baseHoldCount = (state.heldTransactions || []).length;
    const holdEl = document.getElementById('operHoldStatusEl');
    if (holdEl) {
      holdEl.textContent = willHold ? `${baseHoldCount} + 1 baru` : `${baseHoldCount} transaksi`;
    }

    const unpaidCredit = (state.transactions || []).filter(
      (t) => t && (t.isCredit || String(t.paymentMethod || '').toUpperCase() === 'TEMPO') && (Number(t.remainingBalance) || 0) > 0.005
    );
    const todayIsoStr = Store.todayIso();
    const overdueCount = unpaidCredit.filter((t) => t.dueDate && String(t.dueDate) < todayIsoStr).length;
    const recEl = document.getElementById('operReceivablesStatusEl');
    if (recEl) {
      recEl.textContent = `${unpaidCredit.length} nota${overdueCount > 0 ? ` (${overdueCount} JT)` : ''}`;
    }

    updateOperHandoverVarianceNotice(ctx.expectedDrawerCash);
  }

  function updateOperHandoverVarianceNotice(expectedDrawerCash) {
    const noticeEl = document.getElementById('operHandoverVarianceNotice');
    if (!noticeEl) return;
    const exp = expectedDrawerCash !== undefined ? Number(expectedDrawerCash) || 0 : getOperHandoverContext(new Date()).expectedDrawerCash;
    const drawerCash = Math.max(0, parseRupiah(document.getElementById('operDrawerCashInput')?.value || '0'));
    const depositCash = Math.max(0, parseRupiah(document.getElementById('operDepositAmountInput')?.value || '0'));
    const accounted = Planner.roundCurrency(drawerCash + depositCash);
    const variance = Planner.roundCurrency(accounted - exp);

    if (variance === 0) {
      const txt = `Total Serah Terima (Laci ${formatRupiah(drawerCash)} + Setoran ${formatRupiah(depositCash)}) = ${formatRupiah(accounted)} — Pas dengan Estimasi Laci.`;
      noticeEl.className = 'shift-meta-notice is-ontime';
      noticeEl.textContent = txt;
      noticeEl.innerHTML = `${uiIconHtml('check-circle-2', { size: 14, cls: 'ui-icon-success' })}<span>${escapeHtml(txt)}</span>`;
    } else if (variance > 0) {
      const txt = `Total Serah Terima ${formatRupiah(accounted)} vs Estimasi ${formatRupiah(exp)} — Selisih Lebih +${formatRupiah(variance)}.`;
      noticeEl.className = 'shift-meta-notice is-warning';
      noticeEl.textContent = txt;
      noticeEl.innerHTML = `${uiIconHtml('alert-triangle', { size: 14, cls: 'ui-icon-warn' })}<span>${escapeHtml(txt)}</span>`;
    } else {
      const txt = `Total Serah Terima ${formatRupiah(accounted)} vs Estimasi ${formatRupiah(exp)} — Selisih Kurang ${formatRupiah(variance)}.`;
      noticeEl.className = 'shift-meta-notice is-danger';
      noticeEl.textContent = txt;
      noticeEl.innerHTML = `${uiIconHtml('alert-triangle', { size: 14, cls: 'ui-icon-danger' })}<span>${escapeHtml(txt)}</span>`;
    }
  }

  function openOperShiftModal() {
    const activeCashiers = (state.cashiers || []).filter((c) => c && c.status === 'Aktif');
    if (!activeCashiers.length) {
      showToast('Tambahkan atau aktifkan kasir terlebih dahulu sebelum Oper Shift.', 'warning');
      switchTab('cashiers');
      return;
    }

    const nowDate = new Date();
    const ctx = getOperHandoverContext(nowDate);
    const inSel = document.getElementById('operIncomingCashierSelect');
    if (inSel) {
      const candidates = activeCashiers.filter((c) => {
        if (activeCashiers.length <= 1) return true;
        if (ctx.outgoingCashier && c.id === ctx.outgoingCashier.id) return false;
        return String(c.nama || '').trim().toLowerCase() !== String(ctx.outgoingName || '').trim().toLowerCase();
      });
      const listToUse = candidates.length ? candidates : activeCashiers;
      inSel.innerHTML = listToUse
        .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nama)} (${escapeHtml(c.role)} • ${escapeHtml(c.shift_default)})</option>`)
        .join('');
      const preferred =
        listToUse.find((c) => c.shift_default === 'Shift 2') ||
        listToUse[0];
      if (preferred) inSel.value = preferred.id;
    }

    const pinEl = document.getElementById('operIncomingPinInput');
    if (pinEl) pinEl.value = '';
    const shiftSel = document.getElementById('operIncomingShiftSelect');
    if (shiftSel) shiftSel.value = 'AUTO';
    const earlyChk = document.getElementById('operEarlyConfirmCheck');
    if (earlyChk) earlyChk.checked = false;
    const holdChk = document.getElementById('operHoldActiveCartCheck');
    if (holdChk) holdChk.checked = true;
    const noteEl = document.getElementById('operHandoverNoteInput');
    if (noteEl) noteEl.value = '';
    const drawerIn = document.getElementById('operDrawerCashInput');
    if (drawerIn) drawerIn.value = 'Rp 0,00';
    const depositIn = document.getElementById('operDepositAmountInput');
    if (depositIn) depositIn.value = formatRupiahInput(0);
    if (operShiftDenomCtrl) operShiftDenomCtrl.reset();

    updateOperShiftPreview(nowDate);
    openModal('operShiftModal');
    if (pinEl) focusNoScroll(pinEl);
  }

  function submitOperShift({ confirmDenomMismatch = false, mismatchNote = '' } = {}) {
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const ctx = getOperHandoverContext(nowDate);

    if (Array.isArray(posCart) && posCart.length > 0 && !document.getElementById('operHoldActiveCartCheck')?.checked) {
      showToast('Selesaikan transaksi di kasir atau centang "Hold Transaksi Aktif" sebelum Oper Shift.', 'warning');
      return false;
    }

    const incomingCashierId = document.getElementById('operIncomingCashierSelect')?.value || '';
    const incomingCashier = findCashierByIdOrName({ cashierId: incomingCashierId });
    if (!incomingCashier || incomingCashier.status !== 'Aktif') {
      showToast('Pilih kasir pengganti yang berstatus Aktif.', 'error');
      return false;
    }

    const pin = document.getElementById('operIncomingPinInput')?.value || '';
    if (String(pin).trim() !== String(incomingCashier.pin_or_password || '').trim()) {
      showToast('PIN / Password kasir pengganti salah!', 'error');
      focusNoScroll(document.getElementById('operIncomingPinInput'));
      return false;
    }

    const rawShiftChoice = document.getElementById('operIncomingShiftSelect')?.value || 'AUTO';
    const resolvedInShift =
      rawShiftChoice === 'AUTO'
        ? (ctx.inHandover ? 'Shift 2' : Store.detectShiftByTime(nowDate, incomingCashier.shift_default || 'Fleksibel'))
        : Store.normalizeShiftType(rawShiftChoice);
    const evalIn = Store.evaluateClockInTime(resolvedInShift, nowDate);
    const confirmEarly = Boolean(document.getElementById('operEarlyConfirmCheck')?.checked);

    if (evalIn.isTooEarly) {
      if (state.settings?.strictShiftEntryRule) {
        showToast(`Aturan ketat toko aktif: ${evalIn.message}`, 'error');
        return false;
      }
      if (!confirmEarly) {
        updateOperShiftPreview(nowDate);
        showToast(evalIn.message, 'warning');
        focusNoScroll(document.getElementById('operEarlyConfirmCheck'));
        return false;
      }
    }

    const denomIssues = operShiftDenomCtrl ? operShiftDenomCtrl.getInvalidRows() : [];
    if (denomIssues.length > 0 && !confirmDenomMismatch) {
      openShiftDenomMismatchWarning('oper', denomIssues);
      return false;
    }

    const handedDrawerCash = Planner.roundCurrency(
      Math.max(0, operShiftDenomCtrl ? operShiftDenomCtrl.getTotal() : parseRupiah(document.getElementById('operDrawerCashInput')?.value || '0'))
    );
    const depositAmount = Planner.roundCurrency(Math.max(0, parseRupiah(document.getElementById('operDepositAmountInput')?.value || '0')));
    const totalAccounted = Planner.roundCurrency(handedDrawerCash + depositAmount);
    const drawerVariance = Planner.roundCurrency(totalAccounted - ctx.expectedDrawerCash);
    const baseHandoverNote = document.getElementById('operHandoverNoteInput')?.value.trim() || '';
    const cleanMismatchNote = String(mismatchNote || '').trim();
    const handoverNote = cleanMismatchNote
      ? baseHandoverNote
        ? `${baseHandoverNote} | Pecahan non-kelipatan: ${cleanMismatchNote}`
        : `Pecahan non-kelipatan: ${cleanMismatchNote}`
      : baseHandoverNote;

    const denomBreakdown = operShiftDenomCtrl ? operShiftDenomCtrl.getBreakdown() : null;
    const denomAmounts = operShiftDenomCtrl ? operShiftDenomCtrl.getAmounts() : null;
    const validationMeta =
      denomIssues.length > 0
        ? {
            hasNonMultiple: true,
            status: 'NON_MULTIPLE_CONFIRMED',
            confirmedAt: nowIso,
            note: cleanMismatchNote,
            issues: denomIssues.map((x) => ({
              denom: x.denom,
              enteredAmount: x.enteredAmount,
              remainder: x.remainder,
            })),
          }
        : null;

    // 1. Auto-hold active POS cart if present
    let autoHeldCart = false;
    if (Array.isArray(posCart) && posCart.length > 0 && document.getElementById('operHoldActiveCartCheck')?.checked) {
      const cust = (state.customers || []).find((c) => c.id === posCustomerId);
      state.heldTransactions = state.heldTransactions || [];
      state.heldTransactions.push({
        id: Store.uid('hold'),
        label: `${cust?.shopName || cust?.name || 'Umum'} (${posCart.length} item) [Oper Shift]`,
        timestamp: nowIso,
        customerId: posCustomerId,
        items: posCart.map((it) => Object.assign({}, it)),
      });
      posCart = [];
      posOrderDiscount = 0;
      posTaxFee = 0;
      posTxNote = '';
      autoHeldCart = true;
    }

    // 2. Keep outgoing cashier (Shift 1) active during handover until explicit Logout (e.g. at/after 15:00)
    const handoverLocalTime = ctx.evalOut?.localTime || formatShiftTimeShort(nowIso);
    if (ctx.activeAttLog && !ctx.activeAttLog.clockOutAt) {
      const handoverAudit = `Oper Shift ke ${incomingCashier.nama} pkl ${handoverLocalTime}${handoverNote ? ` • ${handoverNote}` : ''}`;
      ctx.activeAttLog.note = ctx.activeAttLog.note ? `${ctx.activeAttLog.note} • ${handoverAudit}` : handoverAudit;
    }
    const existingSessions = getActiveCashierSessions();
    const hasOutgoingSession = existingSessions.some(
      (s) =>
        (ctx.outgoingCashier?.id && s.cashierId === ctx.outgoingCashier.id) ||
        String(s.cashierName || '').trim().toLowerCase() === String(ctx.outgoingName || '').trim().toLowerCase()
    );
    if (!hasOutgoingSession && ctx.outgoingName) {
      existingSessions.push({
        cashierId: ctx.outgoingCashier?.id || '',
        cashierName: ctx.outgoingName,
        role: ctx.outgoingCashier?.role || 'Kasir',
        shiftType: ctx.outgoingShiftType,
        clockInAt: ctx.activeAttLog?.clockInAt || ctx.outgoingShift?.openedAt || nowIso,
        clockInLocalTime: ctx.activeAttLog?.clockInLocalTime || (ctx.outgoingShift ? formatShiftTimeShort(ctx.outgoingShift.openedAt) : handoverLocalTime),
        clockInStatus: ctx.activeAttLog?.clockInStatus || 'Tepat Waktu',
        lateMinutes: ctx.activeAttLog?.lateMinutes || 0,
        attendanceLogId: ctx.activeAttLog?.id || '',
        shiftId: ctx.outgoingShift?.id || '',
      });
      state.activeCashierSessions = existingSessions;
    }

    // 3. Close outgoing open drawer shift cleanly
    let outgoingShiftId = '';
    let outgoingShiftNo = '';
    if (ctx.outgoingShift) {
      const summary = computeShiftSummary(ctx.outgoingShift);
      const outVar = Planner.roundCurrency(totalAccounted - summary.expectedCash);
      const outNoteParts = [`Oper shift ke ${incomingCashier.nama}`];
      outNoteParts.push(`Laci serah: ${formatRupiah(handedDrawerCash)}`);
      if (depositAmount > 0) outNoteParts.push(`Setoran: ${formatRupiah(depositAmount)}`);
      if (handoverNote) outNoteParts.push(handoverNote);

      Object.assign(ctx.outgoingShift, summary, {
        status: 'closed',
        closedAt: nowIso,
        closingCashActual: totalAccounted,
        variance: outVar,
        closeNote: outNoteParts.join(' | '),
        approvalStatus: outVar === 0 ? 'not_required' : 'pending_review',
        reviewedBy: '',
        reviewerRole: '',
        reviewedAt: null,
        reviewNote: '',
        closingDenominationBreakdown: denomBreakdown,
        closingDenominationAmounts: denomAmounts,
        closingDenominationValidation: validationMeta,
      });
      outgoingShiftId = ctx.outgoingShift.id;
      outgoingShiftNo = ctx.outgoingShift.shiftNo || '';
    }

    // 4. Auto-Login & Auto-Active Shift 2 alongside Shift 1 (no second login / Buka Shift needed)
    const newShiftId = Store.uid('shf');
    const clockInRes = performCashierClockIn({
      cashier: incomingCashier,
      shiftType: resolvedInShift,
      pin,
      nowDate,
      note: `Terima Oper Shift dari ${ctx.outgoingName}${handoverNote ? ` • ${handoverNote}` : ''}`,
      confirmEarly: true,
      allowBypassPin: true,
      allowEarlyWithoutConfirm: true,
      shiftId: newShiftId,
      keepExistingActiveSessions: true,
    });
    if (!clockInRes.ok) {
      showToast(clockInRes.error || 'Gagal mengaktifkan kasir pengganti.', 'error');
      return false;
    }

    state.shifts = state.shifts || [];
    const incomingShiftNo = `SHF-${Store.todayIso().replace(/-/g, '')}-${String(state.shifts.length + 1).padStart(2, '0')}`;
    const incomingShiftId = newShiftId;
    state.shifts.push({
      id: newShiftId,
      shiftNo: incomingShiftNo,
      cashierId: incomingCashier.id,
      cashierName: incomingCashier.nama,
      shiftType: clockInRes.evalIn.shiftType,
      attendanceLogId: clockInRes.attendanceLog?.id || '',
      handoverFromShiftId: outgoingShiftId,
      openingCash: handedDrawerCash,
      openedAt: nowIso,
      closedAt: null,
      status: 'open',
      txCount: 0,
      cashSalesTotal: 0,
      nonCashSalesTotal: 0,
      cashExpenseTotal: 0,
      totalSales: 0,
      expectedCash: handedDrawerCash,
      closingCashActual: null,
      variance: 0,
      closeNote: '',
      approvalStatus: 'not_required',
      reviewedBy: '',
      reviewerRole: '',
      reviewedAt: null,
      reviewNote: '',
      openingDenominationBreakdown: denomBreakdown,
      openingDenominationAmounts: denomAmounts,
      openingDenominationValidation: validationMeta,
      closingDenominationBreakdown: null,
      closingDenominationAmounts: null,
      closingDenominationValidation: null,
    });
    if (state.activeCashierSession) state.activeCashierSession.shiftId = newShiftId;
    const inSessInList = getActiveCashierSessions().find((s) => isSameCashierSession(s, state.activeCashierSession));
    if (inSessInList) inSessInList.shiftId = newShiftId;
    if (clockInRes.attendanceLog) clockInRes.attendanceLog.shiftId = newShiftId;

    // 5. Save Oper Shift history record
    const unpaidCredit = (state.transactions || []).filter(
      (t) => t && (t.isCredit || String(t.paymentMethod || '').toUpperCase() === 'TEMPO') && (Number(t.remainingBalance) || 0) > 0.005
    );
    const todayIsoStr = Store.todayIso();
    const overdueCredit = unpaidCredit.filter((t) => t.dueDate && String(t.dueDate) < todayIsoStr);
    const receivablesTotal = Planner.roundCurrency(unpaidCredit.reduce((s, t) => s + (Number(t.remainingBalance) || 0), 0));

    state.shiftHandovers = state.shiftHandovers || [];
    state.shiftHandovers.push(
      Store.normalizeShiftHandoverRecord({
        id: Store.uid('hnd'),
        date: clockInRes.evalIn.localDate,
        handoverAt: nowIso,
        handoverLocalTime: clockInRes.evalIn.localTime,
        inHandoverWindow: ctx.inHandover,
        outgoingCashierId: ctx.outgoingCashier?.id || '',
        outgoingCashierName: ctx.outgoingName,
        outgoingShiftType: ctx.outgoingShiftType,
        outgoingClockInTime: ctx.sess?.clockInLocalTime || ctx.activeAttLog?.clockInLocalTime || '',
        outgoingClockOutTime: '',
        outgoingClockOutStatus: 'Aktif',
        outgoingEarlyLeaveMinutes: 0,
        outgoingEarlyReason: '',
        outgoingAttendanceLogId: ctx.activeAttLog?.id || ctx.sess?.attendanceLogId || '',
        outgoingShiftId,
        outgoingShiftNo,
        incomingCashierId: incomingCashier.id,
        incomingCashierName: incomingCashier.nama,
        incomingShiftType: clockInRes.evalIn.shiftType,
        incomingClockInTime: clockInRes.evalIn.localTime,
        incomingClockInStatus: clockInRes.evalIn.status,
        incomingLateMinutes: clockInRes.evalIn.lateMinutes,
        incomingShiftId,
        incomingShiftNo,
        expectedDrawerCash: ctx.expectedDrawerCash,
        handedDrawerCash,
        depositAmount,
        drawerVariance,
        handedDenominationBreakdown: denomBreakdown,
        handedDenominationAmounts: denomAmounts,
        handedDenominationValidation: validationMeta,
        heldCount: (state.heldTransactions || []).length,
        autoHeldCart,
        receivablesCount: unpaidCredit.length,
        receivablesTotal,
        overdueReceivablesCount: overdueCredit.length,
        note: handoverNote,
      })
    );

    persist();
    closeModal('operShiftModal');
    renderActiveTab();
    renderGlobalBadges(getEnrichedProducts());
    const inBadge = clockInRes.evalIn.isLate
      ? `Terlambat +${clockInRes.evalIn.lateMinutes} mnt`
      : clockInRes.evalIn.status;
    showToast(
      `Oper Shift: ${ctx.outgoingName} & ${incomingCashier.nama} kini aktif bersamaan (${clockInRes.evalIn.shiftType}: ${inBadge}, Saldo Awal ${formatRupiah(handedDrawerCash)}). ${ctx.outgoingName} tetap aktif hingga klik Logout.${autoHeldCart ? ' • Keranjang aktif otomatis di-Hold.' : ''}`
    );
    return true;
  }

  function renderCustomerHistoryModal() {
    if (!activeHistoryCustomerId) return;
    const customer = (state.customers || []).find((c) => c.id === activeHistoryCustomerId);
    if (!customer) return;

    const allTxs = (state.transactions || [])
      .filter((tx) => {
        if (!tx) return false;
        if (tx.customerId && tx.customerId === customer.id) return true;
        if (customer.id === 'cust_umum' && !tx.customerId && String(tx.customerType || 'UMUM').toUpperCase() === 'UMUM') {
          return true;
        }
        return false;
      })
      .slice()
      .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));

    let totalSpend = 0;
    let totalPaid = 0;
    let totalDebt = 0;
    allTxs.forEach((rawTx) => {
      const tx = rawTx.isCredit || String(rawTx.paymentMethod || '').toUpperCase() === 'TEMPO'
        ? Store.normalizeTransactionCreditFields(rawTx)
        : rawTx;
      const grand = Math.max(0, Number(tx.grandTotal) || 0);
      totalSpend = Planner.roundCurrency(totalSpend + grand);
      if (tx.isCredit || String(rawTx.paymentMethod || '').toUpperCase() === 'TEMPO') {
        const paid = Math.max(0, Number(tx.paidTotal) || 0);
        const rem = Math.max(0, Number(tx.remainingBalance) || 0);
        totalPaid = Planner.roundCurrency(totalPaid + paid);
        totalDebt = Planner.roundCurrency(totalDebt + rem);
      } else {
        totalPaid = Planner.roundCurrency(totalPaid + grand);
      }
    });

    const summaryEl = document.getElementById('custHistorySummary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <div class="kpi-card"><div class="kpi-label">Total Transaksi</div><div class="kpi-value tabular-nums">${allTxs.length}</div><div class="kpi-sub">Nota pembelian tercatat</div></div>
        <div class="kpi-card success"><div class="kpi-label">Total Nilai Belanja</div><div class="kpi-value tabular-nums">${formatRupiah(totalSpend)}</div><div class="kpi-sub">Akumulasi semua transaksi</div></div>
        <div class="kpi-card"><div class="kpi-label">Total Sudah Dibayar</div><div class="kpi-value tabular-nums">${formatRupiah(totalPaid)}</div><div class="kpi-sub">Tunai, Non-Tunai, DP &amp; Pelunasan</div></div>
        <div class="kpi-card ${totalDebt > 0 ? 'warning' : 'success'}"><div class="kpi-label">Sisa Piutang / Tempo</div><div class="kpi-value tabular-nums">${formatRupiah(totalDebt)}</div><div class="kpi-sub">${totalDebt > 0 ? 'Menunggu pelunasan tempo' : 'Tidak ada tunggakan'}</div></div>
      `;
    }

    const q = String(document.getElementById('custHistorySearchInput')?.value || '').trim().toLowerCase();
    const filteredTxs = allTxs.filter((tx) => {
      if (!q) return true;
      const itemsHay = (tx.items || []).map((it) => `${it.sku || ''} ${it.name || ''} ${it.unitName || ''}`).join(' ');
      return `${tx.invoiceNo || ''} ${tx.timestamp || ''} ${tx.paymentMethod || ''} ${itemsHay}`.toLowerCase().includes(q);
    });

    const countEl = document.getElementById('custHistoryCountMeta');
    if (countEl) {
      countEl.textContent = `Menampilkan ${filteredTxs.length} dari ${allTxs.length} transaksi`;
    }

    const bodyEl = document.getElementById('custHistoryListBody');
    if (!bodyEl) return;
    if (!filteredTxs.length) {
      bodyEl.innerHTML = `<div class="empty-state">${allTxs.length ? 'Tidak ada transaksi yang cocok dengan pencarian.' : 'Pelanggan ini belum memiliki riwayat transaksi.'}</div>`;
      return;
    }

    bodyEl.innerHTML = filteredTxs
      .map((rawTx) => {
        const isCredit = Boolean(rawTx.isCredit || String(rawTx.paymentMethod || '').toUpperCase() === 'TEMPO');
        const tx = isCredit ? Store.normalizeTransactionCreditFields(rawTx) : rawTx;
        const dateFormatted = new Date(tx.timestamp).toLocaleString('id-ID', {
          dateStyle: 'medium',
          timeStyle: 'short',
        });

        let payStatusBadge = `<span class="badge badge-optimal">${uiIconHtml('check-circle-2', { size: 12 })} Lunas (${escapeHtml(tx.paymentMethod || 'TUNAI')})</span>`;
        if (isCredit) {
          const rem = Math.max(0, Number(tx.remainingBalance) || 0);
          if (rem <= 0.005) {
            payStatusBadge = `<span class="badge badge-optimal">${uiIconHtml('check-circle-2', { size: 12 })} Lunas (Tempo)</span>`;
          } else if ((Number(tx.paidTotal) || 0) > 0) {
            payStatusBadge = `<span class="badge badge-reorder">${uiIconHtml('clock', { size: 12 })} Tempo • Sebagian (Sisa ${formatRupiah(rem)})</span>`;
          } else {
            payStatusBadge = `<span class="badge badge-critical">${uiIconHtml('x-circle', { size: 12 })} Tempo • Belum Lunas (${formatRupiah(rem)})</span>`;
          }
        }

        const itemsRowsHtml = (tx.items || [])
          .map((it, idx) => {
            const unitPrice = Number(it.finalUnitPrice ?? it.baseSellingPrice ?? 0) || 0;
            const lineDisc = Number(it.lineDiscount ?? it.manualDiscount ?? 0) || 0;
            const sub = Number(it.subtotal) || Planner.roundCurrency((Number(it.qty) || 0) * unitPrice - lineDisc);
            return `
              <tr>
                <td class="col-center">${idx + 1}</td>
                <td><strong>${escapeHtml(it.name || '-')}</strong>${it.sku ? `<div class="prod-sub">${escapeHtml(it.sku)}</div>` : ''}</td>
                <td class="num tabular-nums"><strong>${formatQty(it.qty)}</strong> ${escapeHtml(it.unitName || '')}</td>
                <td class="num tabular-nums">${formatRupiah(unitPrice)}</td>
                <td class="num tabular-nums">${lineDisc > 0 ? `-${formatRupiah(lineDisc)}` : '-'}</td>
                <td class="num tabular-nums"><strong>${formatRupiah(sub)}</strong></td>
              </tr>`;
          })
          .join('');

        return `
          <div class="cust-history-card">
            <div class="cust-history-card-head">
              <div class="cust-history-card-title">
                <strong>${escapeHtml(tx.invoiceNo)}</strong>
                <span class="muted">&bull; ${escapeHtml(dateFormatted)}</span>
                <span class="muted">&bull; Kasir: ${escapeHtml(tx.cashier || tx.createdBy || '-')}</span>
                ${isCredit && tx.dueDate ? `<span class="muted">&bull; Jatuh Tempo: ${escapeHtml(tx.dueDate)}</span>` : ''}
              </div>
              <div class="cust-history-card-total">
                ${payStatusBadge}
                <strong class="tabular-nums" style="color:var(--primary);font-size:14.5px;">Total: ${formatRupiah(tx.grandTotal)}</strong>
              </div>
            </div>
            <div class="cust-history-items-wrap">
              <table class="data-table compact cust-history-items-table">
                <thead>
                  <tr>
                    <th class="col-center" style="width:36px;">No</th>
                    <th>Nama Item</th>
                    <th class="num">Qty &amp; Satuan</th>
                    <th class="num">Harga Satuan</th>
                    <th class="num">Potongan</th>
                    <th class="num">Subtotal</th>
                  </tr>
                </thead>
                <tbody>${itemsRowsHtml || '<tr><td colspan="6" class="empty-state">Tidak ada rincian item.</td></tr>'}</tbody>
              </table>
            </div>
          </div>`;
      })
      .join('');
  }

  function openCustomerHistoryModal(customerId) {
    const customer = (state.customers || []).find((c) => c.id === customerId);
    if (!customer) return;
    activeHistoryCustomerId = customer.id;
    const typeLabel = getCustomerTypeLabel(customer.customerType);
    const titleEl = document.getElementById('custHistoryModalTitle');
    const metaEl = document.getElementById('custHistoryModalMeta');
    const searchEl = document.getElementById('custHistorySearchInput');
    if (titleEl) {
      const txt = `Riwayat Transaksi — ${customer.name}`;
      titleEl.textContent = txt;
      titleEl.innerHTML = `${uiIconHtml('history', { size: 17, cls: 'ui-icon-muted' })}<span>${escapeHtml(txt)}</span>`;
    }
    if (metaEl) {
      const parts = [typeLabel];
      if (customer.shopName) parts.push(`Toko: ${customer.shopName}`);
      if (customer.phone) parts.push(`HP: ${customer.phone}`);
      if (customer.shopAddress) parts.push(customer.shopAddress);
      metaEl.textContent = parts.join(' • ');
    }
    if (searchEl) searchEl.value = '';
    renderCustomerHistoryModal();
    openModal('customerHistoryModal');
  }

  // ==================== DAFTAR SUPPLIER ====================
  function updateSupplierBulkUi(visibleIds = []) {
    const validIds = new Set((state.suppliers || []).map((s) => s.id));
    [...selectedSupplierIds].forEach((id) => {
      if (!validIds.has(id)) selectedSupplierIds.delete(id);
    });
    const count = selectedSupplierIds.size;
    document.getElementById('selectedSupplierCount').textContent = count;
    document.getElementById('btnBulkDeleteSuppliers').hidden = count === 0;
    const checkAll = document.getElementById('suppliersCheckAll');
    if (checkAll) checkAll.checked = visibleIds.length > 0 && visibleIds.every((id) => selectedSupplierIds.has(id));
  }

  function deleteSuppliersByIds(ids) {
    const idSet = new Set(ids);
    const toRemove = (state.suppliers || []).filter((s) => idSet.has(s.id));
    if (!toRemove.length) return;
    const removedNames = new Set(toRemove.map((s) => s.name));
    const affectedProducts = state.products.filter((p) => removedNames.has(p.supplier)).length;
    const msg =
      affectedProducts > 0
        ? `Hapus ${toRemove.length} supplier terpilih? (${affectedProducts} item akan menjadi "Tanpa Supplier")`
        : `Hapus ${toRemove.length} supplier terpilih?`;
    if (!confirm(msg)) return;

    state.suppliers = state.suppliers.filter((s) => !idSet.has(s.id));
    if (affectedProducts > 0) {
      state.products.forEach((p) => {
        if (removedNames.has(p.supplier)) p.supplier = 'Tanpa Supplier';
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

    const avgLeadTime = suppliers.length ? suppliers.reduce((s, x) => s + (Number(x.leadTimeDays) || 0), 0) / suppliers.length : 0;
    const withPhone = suppliers.filter((s) => (s.phone || '').trim()).length;
    const linkedItems = suppliers.reduce((sum, s) => sum + (itemCountMap[s.name] || 0), 0);

    document.getElementById('supplierKpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Total Supplier</div><div class="kpi-value">${suppliers.length}</div><div class="kpi-sub">Distributor terdaftar</div></div>
      <div class="kpi-card success"><div class="kpi-label">Kontak WA/Telp</div><div class="kpi-value">${withPhone}</div><div class="kpi-sub">Siap dihubungi restok</div></div>
      <div class="kpi-card warning"><div class="kpi-label">Rata-rata Lead Time</div><div class="kpi-value">${formatNumber(avgLeadTime, 1)} Hari</div><div class="kpi-sub">Waktu kirim agen</div></div>
      <div class="kpi-card"><div class="kpi-label">Item Terhubung</div><div class="kpi-value">${linkedItems} SKU</div><div class="kpi-sub">Dari ${state.products.length} item</div></div>
    `;

    const filtered = suppliers
      .filter((s) => !q || `${s.name} ${s.contactPerson || ''} ${s.phone || ''} ${s.address || ''} ${s.notes || ''}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));

    updateSupplierBulkUi(filtered.map((s) => s.id));
    const tbody = document.getElementById('suppliersTableBody');
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Belum ada supplier.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((s) => {
        const count = itemCountMap[s.name] || 0;
        const isChecked = selectedSupplierIds.has(s.id);
        return `
          <tr>
            <td><input type="checkbox" class="sup-row-check" data-id="${s.id}" ${isChecked ? 'checked' : ''} /></td>
            <td><div class="prod-title">${escapeHtml(s.name)}</div><div class="prod-sub">${escapeHtml(s.address || '-')}</div></td>
            <td><div>${escapeHtml(s.contactPerson || '-')}</div><div class="prod-sub">${escapeHtml(s.phone || '-')}</div></td>
            <td class="num"><strong>${Number(s.leadTimeDays) || 0}</strong> hari<div class="prod-sub">${escapeHtml(s.paymentTerms || 'Cash')}</div></td>
            <td class="num"><span class="badge badge-neutral">${count} item</span></td>
            <td>${escapeHtml(s.notes || '-')}</td>
            <td class="col-center col-actions-td is-compact-actions">
              <div class="table-actions-group">
                <button type="button" class="btn btn-sm btn-outline btn-edit-supplier" data-id="${s.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger-outline btn-delete-supplier" data-id="${s.id}">Hapus</button>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  // ==================== PURCHASE ORDER (PO) ====================
  function renderPurchaseOrders() {
    const pos = state.purchaseOrders || [];
    renderPoShortageLog();
    const pendingCount = pos.filter((p) => p.status === 'PENDING').length;
    const partialCount = pos.filter((p) => p.status === 'PARTIAL').length;
    const receivedCount = pos.filter((p) => p.status === 'RECEIVED').length;
    const openTotal = pos
      .filter((p) => p.status === 'PENDING' || p.status === 'PARTIAL')
      .reduce((sum, p) => {
        const remVal = (p.items || []).reduce((s, it) => {
          const remQty = Math.max(0, (Number(it.qty) || 0) - (Number(it.receivedQty) || 0) - (Number(it.shortClosedQty) || 0));
          return s + remQty * (Number(it.costPrice) || 0);
        }, 0);
        return sum + remVal;
      }, 0);

    const tempoOpenPos = pos.filter((p) => (p.status === 'PENDING' || p.status === 'PARTIAL') && p.paymentType === 'TEMPO');
    const tempoOpenCount = tempoOpenPos.length;

    const kpiEl = document.getElementById('poKpis');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="kpi-card warning"><div class="kpi-label">Menunggu Kedatangan</div><div class="kpi-value tabular-nums">${pendingCount} PO</div><div class="kpi-sub">Belum ada barang masuk</div></div>
        <div class="kpi-card"><div class="kpi-label">Diterima Sebagian</div><div class="kpi-value tabular-nums">${partialCount} PO</div><div class="kpi-sub">Sebagian item masih backorder</div></div>
        <div class="kpi-card success"><div class="kpi-label">Selesai Diterima</div><div class="kpi-value tabular-nums">${receivedCount} PO</div><div class="kpi-sub">Sudah tercatat ke Pembelian</div></div>
        <div class="kpi-card"><div class="kpi-label">Estimasi Sisa PO Terbuka</div><div class="kpi-value tabular-nums">${formatRupiah(openTotal)}</div><div class="kpi-sub tabular-nums">${tempoOpenCount ? `${tempoOpenCount} PO bertempo aktif` : 'Nilai barang belum tiba'}</div></div>
      `;
    }

    const q = (document.getElementById('poSearch')?.value || '').trim().toLowerCase();
    const statusFilter = document.getElementById('poStatusFilter')?.value || 'OPEN';
    const filtered = pos.filter((po) => {
      if (statusFilter === 'OPEN' && po.status !== 'PENDING' && po.status !== 'PARTIAL') return false;
      if (statusFilter === 'TEMPO' && po.paymentType !== 'TEMPO') return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'OPEN' && statusFilter !== 'TEMPO' && po.status !== statusFilter) return false;
      if (q) {
        const itemNames = (po.items || []).map((it) => `${it.sku} ${it.name}`).join(' ');
        if (!`${po.poNumber} ${po.supplier} ${itemNames}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    const poContainer = document.getElementById('poListContainer');
    if (!poContainer) return;
    if (!filtered.length) {
      poContainer.innerHTML = '<div class="empty-state">Tidak ada Purchase Order (PO) pada filter ini. Buat PO dari menu Planner &amp; Compare.</div>';
      return;
    }

    poContainer.innerHTML = filtered
      .slice()
      .reverse()
      .map((po) => {
        const isOpen = po.status === 'PENDING' || po.status === 'PARTIAL';
        const badgeCls =
          po.status === 'RECEIVED'
            ? 'badge-optimal'
            : po.status === 'PARTIAL'
              ? 'badge-info'
              : 'badge-reorder';
        const statusText =
          po.status === 'RECEIVED'
            ? `${uiIconHtml('check', { size: 12 })} Selesai`
            : po.status === 'PARTIAL'
              ? `${uiIconHtml('package', { size: 12 })} Diterima Sebagian`
              : `${uiIconHtml('truck', { size: 12 })} Menunggu Kedatangan`;
        const isExpanded = expandedPoIds.has(po.id);
        const itemCount = (po.items || []).length;
        const receiptsNote = (po.receipts || []).length
          ? `<div class="prod-sub" style="margin-top:0.25rem;">Faktur masuk: ${po.receipts.map((r) => `<strong>${escapeHtml(r.transactionNo)}</strong> (${formatRupiah(r.grandTotal)})`).join(', ')}</div>`
          : '';
        let checkPanelHtml = '';
        if (isExpanded) {
          const itemRowsHtml = (po.items || [])
            .map((it, idx) => {
              const ord = Math.max(0, Number(it.qty) || 0);
              const rec = Math.max(0, Number(it.receivedQty) || 0);
              const sc = Math.max(0, Number(it.shortClosedQty) || 0);
              const rem = Math.max(0, Store.roundQty(ord - rec - sc));
              const done = rem <= 0.001;
              const unitCost = Number(it.costPrice) || 0;
              const initCost = Number(it.initialCostPrice);
              const initPriceTag = Number.isFinite(initCost) && Math.abs(initCost - unitCost) > 0.004
                ? `<div class="prod-sub tabular-nums">PO awal: ${formatRupiah(initCost)}</div>`
                : '';
              const lineTotal = Planner.roundCurrency(ord * unitCost);
              const statusBadge = done && rec <= 0.001 && sc > 0.001
                ? '<span class="badge badge-critical">Tidak Datang</span>'
                : done
                ? `<span class="badge badge-optimal">${uiIconHtml('check', { size: 12 })} Diterima</span>`
                : rec > 0 || po.status === 'PARTIAL'
                  ? `<span class="badge badge-info">Masuk ${formatQty(rec)} • Sisa ${formatQty(rem)}</span>`
                  : '<span class="badge badge-reorder">Menunggu</span>';
              return `
                <tr>
                  <td class="col-center">${idx + 1}</td>
                  <td><strong>${escapeHtml(it.sku || '-')}</strong></td>
                  <td>${escapeHtml(it.name || '-')}</td>
                  <td class="num"><strong>${formatQty(ord)} ${escapeHtml(it.unit || '')}</strong></td>
                  <td>${statusBadge}${sc > 0.001 && !(done && rec <= 0.001) ? ` <span class="badge badge-critical">Tidak datang ${formatQty(sc)}</span>` : ''}</td>
                  <td class="num">${formatRupiah(unitCost)}${initPriceTag}</td>
                  <td class="num"><strong>${formatRupiah(lineTotal)}</strong></td>
                </tr>`;
            })
            .join('');
          checkPanelHtml = `
            <div class="po-check-panel" data-po-id="${po.id}">
              <div class="po-check-panel-head">
                <strong class="ui-inline-row">${uiIconHtml('clipboard-list', { size: 14, cls: 'ui-icon-muted' })}<span>Daftar Barang PO (${itemCount} item)</span></strong>
                <button type="button" class="btn btn-sm btn-outline btn-close-po-check" data-id="${po.id}">${uiIconHtml('x', { size: 15 })}<span>Tutup</span></button>
              </div>
              <div class="po-check-table">
                <table class="data-table compact-grid-table">
                  <thead>
                    <tr>
                      <th class="col-center" style="width:40px;">No</th>
                      <th>Kode / SKU</th>
                      <th>Nama Item</th>
                      <th class="num">Qty PO</th>
                      <th>Status Penerimaan</th>
                      <th class="num">Harga Satuan</th>
                      <th class="num">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>${itemRowsHtml || '<tr><td colspan="7" class="empty-state">Tidak ada item pada PO ini.</td></tr>'}</tbody>
                </table>
              </div>
            </div>`;
        }
        const normPo = Store.normalizePurchaseOrderPaymentFields(po);
        const isPoTempo = normPo.paymentType === 'TEMPO';
        const poOpenShort = getOpenShortageLogs().filter((l) => l.poId === po.id).length;
        const shortPoBadge = poOpenShort
          ? `<span class="badge badge-critical">${uiIconHtml('alert-triangle', { size: 12 })} ${poOpenShort} item tidak datang</span>`
          : po.closedWithShortage
            ? '<span class="badge badge-neutral">Ada kekurangan (ditangani)</span>'
            : '';
        const initSupTxt = normPo.initialSupplier && normPo.initialSupplier.toLowerCase() !== String(po.supplier || '').toLowerCase()
          ? ` &bull; Supplier awal: ${escapeHtml(normPo.initialSupplier)}`
          : '';
        const poDp = Math.max(0, Number(normPo.downPaymentAmount) || 0);
        const poBal = Planner.roundCurrency(Math.max(0, (Number(normPo.totalCost) || 0) - poDp));
        const payTermBadge = isPoTempo
          ? `<span class="badge badge-reorder">${uiIconHtml('clock', { size: 12 })} Tempo ${normPo.creditTermDays || 0} hari</span>${normPo.dueDate && isOpen ? ` ${buildDueCountdownBadge(normPo.dueDate, false)}` : ''}`
          : `<span class="badge badge-optimal">${uiIconHtml('check', { size: 12 })} Tunai / Lunas</span>`;
        const tempoMetaLine = isPoTempo
          ? `<div class="prod-sub tabular-nums">Jatuh Tempo PO: <strong>${escapeHtml(normPo.dueDate || '-')}</strong>${poDp > 0 ? ` &bull; Rencana DP: ${formatRupiah(poDp)} (${escapeHtml(getSupplierPayMethodLabel(normPo.downPaymentMethod))})` : ''} &bull; Sisa Kewajiban: <strong>${formatRupiah(poBal)}</strong></div>`
          : '';
        return `
          <div class="history-item po-card-item">
            <div class="po-card-top">
              <div style="flex:1;min-width:0;">
                <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.2rem;flex-wrap:wrap;">
                  <strong>${escapeHtml(po.poNumber)}</strong>
                  <span class="badge ${badgeCls}">${statusText}</span>
                  ${payTermBadge}
                  <span class="badge badge-neutral">${itemCount} item</span>
                  ${shortPoBadge}
                </div>
                <div class="prod-sub tabular-nums"><strong>${escapeHtml(po.supplier)}</strong> &bull; Tgl PO: ${escapeHtml(po.createdAt)} &bull; Nilai PO: <strong>${formatRupiah(po.totalCost)}</strong>${initSupTxt}</div>
                ${tempoMetaLine}
                ${receiptsNote}
              </div>
              <div class="po-card-actions">
                <button type="button" class="btn btn-sm btn-outline btn-check-po ${isExpanded ? 'is-active' : ''}" data-id="${po.id}" aria-expanded="${isExpanded ? 'true' : 'false'}" title="Lihat / sembunyikan daftar barang pada PO ini">${isExpanded ? `${uiIconHtml('chevron-up', { size: 15 })}<span>Tutup</span>` : `${uiIconHtml('search', { size: 15 })}<span>CEK</span>`}</button>
                ${isOpen ? `<button type="button" class="btn btn-sm btn-outline btn-check-arrival" data-id="${po.id}" title="Cek qty & harga barang yang datang">${uiIconHtml('clipboard-list', { size: 15 })}<span>Cek Barang Datang</span></button>` : ''}
                ${isOpen ? `<button type="button" class="btn btn-sm btn-primary btn-receive-po" data-id="${po.id}">${uiIconHtml('package', { size: 15 })}<span>Terima Barang</span></button>` : ''}
                <button type="button" class="btn btn-sm btn-outline btn-wa-po" data-id="${po.id}" title="Kirim ulang / salin teks WA">${uiIconHtml('message-circle', { size: 15 })}<span>WA</span></button>
                ${po.status === 'PENDING' ? `<button type="button" class="btn btn-sm btn-danger-outline btn-cancel-po" data-id="${po.id}">Batal</button>` : ''}
              </div>
            </div>
            ${checkPanelHtml}
          </div>`;
      })
      .join('');
  }

  function recordNewPurchaseTransaction({
    supplierId = '',
    supplierName = 'Tanpa Supplier',
    purchaseDate,
    invoiceNoteNo = '',
    notes = '',
    items = [],
    poId = '',
    poNumber = '',
    paymentType = 'CASH',
    creditTermDays = 0,
    dueDate = '',
    downPaymentAmount = 0,
    downPaymentMethod = 'TRANSFER',
    downPaymentFundingSource = 'STORE_OWNER',
    downPaymentShiftId = '',
  }) {
    const user = state.settings.cashierName || state.settings.defaultOfficer || 'Admin';
    const purDate = purchaseDate || Store.todayIso();
    const txNo = `BL-${purDate.slice(0, 7).replace('-', '')}-${String((state.purchases || []).length + 1).padStart(4, '0')}`;
    const grandTotal = Planner.roundCurrency(items.reduce((s, it) => s + (Number(it.subtotal) || 0), 0));
    const activeShift = getActiveShift();
    const resolvedDpShiftId =
      paymentType === 'TEMPO' && Number(downPaymentAmount) > 0 && downPaymentFundingSource === 'POS_DRAWER'
        ? (downPaymentShiftId || activeShift?.id || '')
        : '';

    const newPur = Store.normalizePurchasePaymentFields({
      id: Store.uid('pur'),
      transactionNo: txNo,
      purchaseDate: purDate,
      supplierId,
      supplierName: supplierName || 'Tanpa Supplier',
      invoiceNoteNo,
      notes,
      poId,
      poNumber,
      grandTotal,
      paymentType,
      creditTermDays,
      dueDate,
      downPaymentAmount,
      downPaymentMethod,
      downPaymentFundingSource,
      downPaymentShiftId: resolvedDpShiftId,
      paymentLogs: [],
      createdBy: user,
      updatedBy: '-',
      items: [],
    });

    items.forEach((it) => {
      const conv = Math.max(0.001, Number(it.conversionQty) || 1);
      const qty = Store.roundQty(Math.max(0.001, Number(it.qty) || 0));
      const baseQty = Store.roundQty(it.baseQty !== undefined ? Number(it.baseQty) : qty * conv);
      const buyPrice = Math.max(0, Number(it.buyPrice) || 0);
      const hppBuyPrice = it.hppBuyPrice !== undefined && it.hppBuyPrice !== null ? Math.max(0, Number(it.hppBuyPrice) || 0) : buyPrice;
      const baseCostPrice = Planner.roundCurrency(hppBuyPrice / conv);
      const batchId = Store.uid('bat');
      const batchCode = it.batchCode || `${poNumber || 'BL'}-${purDate.slice(5).replace('-', '')}`;
      const prod = state.products.find(
        (p) =>
          (it.productId && p.id === it.productId) ||
          (it.sku && String(p.sku || '').trim().toLowerCase() === String(it.sku).trim().toLowerCase())
      );
      const prevStock = prod ? Store.roundQty(prod.stock) : 0;
      const prevHpp = prod ? Number(prod.costPrice) || 0 : 0;
      const method = prod?.hppMethod || 'FEFO';

      const matchedBatchSup = (state.suppliers || []).find(
        (s) =>
          (supplierId && s.id === supplierId) ||
          (supplierName && String(s.name || '').trim().toLowerCase() === String(supplierName).trim().toLowerCase())
      );
      const batchSupName = matchedBatchSup ? matchedBatchSup.name : (supplierName || prod?.supplier || 'Tanpa Supplier');
      const batchSupId = matchedBatchSup?.id || supplierId || prod?.supplierId || '';

      state.productBatches.push({
        id: batchId,
        productId: prod ? prod.id : it.productId,
        batchCode,
        expiryDate: it.expiryDate || '',
        remainingQty: baseQty,
        initialQty: baseQty,
        buyPrice: baseCostPrice,
        unitCost: baseCostPrice,
        supplierName: batchSupName,
        supplierId: batchSupId,
        receivedAt: purDate,
        createdAt: new Date().toISOString(),
        purchaseId: newPur.id,
      });

      newPur.items.push(
        Object.assign({}, it, {
          qty,
          baseQty,
          conversionQty: conv,
          buyPrice,
          baseCostPrice,
          batchCode,
          batchId,
          subtotal: Planner.roundCurrency(qty * buyPrice),
        })
      );

      if (prod) {
        let nextHpp = baseCostPrice;
        let hppCalc = null;

        if (method === 'AVERAGE' && typeof Store.computeWeightedAverageCost === 'function') {
          const avgRes = Store.computeWeightedAverageCost(prevStock, prevHpp, baseQty, baseCostPrice);
          nextHpp = avgRes.newAvgCost;
          hppCalc = { kind: 'AVERAGE_IN', avgFormula: avgRes };
          prod.costPrice = nextHpp;
          updateProductSupplierFromPurchase(prod, supplierId, supplierName);
          if (Array.isArray(prod.units)) {
            prod.units.forEach((u) => {
              const uConv = Math.max(0.001, Number(u.conversionQty) || 1);
              u.unitCostPrice = Planner.roundCurrency(nextHpp * uConv);
            });
          }
          Store.syncProductFromBatches(state, prod.id);
        } else if (method === 'LAST') {
          nextHpp = baseCostPrice;
          hppCalc = {
            kind: 'LAST_IN',
            layers: [{ batchCode, receivedAt: purDate, expiryDate: it.expiryDate || '', qty: baseQty, buyPrice: baseCostPrice, afterRemaining: baseQty }],
          };
          prod.costPrice = nextHpp;
          updateProductSupplierFromPurchase(prod, supplierId, supplierName);
          if (Array.isArray(prod.units)) {
            prod.units.forEach((u) => {
              const uConv = Math.max(0.001, Number(u.conversionQty) || 1);
              u.unitCostPrice = Planner.roundCurrency(nextHpp * uConv);
            });
          }
          Store.syncProductFromBatches(state, prod.id);
        } else {
          // FIFO, LIFO, FEFO: sumber kebenaran HPP & Supplier aktif selalu mengikuti antrean batch via syncProductFromBatches
          Store.syncProductFromBatches(state, prod.id);
          nextHpp = Number(prod.costPrice) || baseCostPrice;
          hppCalc = {
            kind: `${method}_IN`,
            layers: [{ batchCode, receivedAt: purDate, expiryDate: it.expiryDate || '', qty: baseQty, buyPrice: baseCostPrice, afterRemaining: baseQty }],
          };
        }
        const moveType = poNumber ? 'PO_RECEIVE' : 'PURCHASE';
        const moveNote = poNumber
          ? `Penerimaan ${poNumber} (${qty} ${it.unitName || prod.unit}) -> ${txNo}`
          : `Pembelian ${txNo} (${supplierName || '-'})`;
        logMovement(moveType, prod, baseQty, moveNote, {
          refNo: poNumber || txNo,
          batchId,
          batchCode,
          unitName: it.unitName || prod.unit,
          txQty: qty,
          conversionQty: conv,
          supplierName: supplierName || 'Tanpa Supplier',
          txPrice: buyPrice,
          txBasePrice: baseCostPrice,
          hppMethod: method,
          prevStock,
          prevHpp,
          afterHpp: nextHpp,
          hppCalc,
          createdBy: user,
        });
      }
    });

    state.purchases = state.purchases || [];
    state.purchases.push(newPur);
    return newPur;
  }

  function getPoRecRowConv(tr) {
    const prod = state.products.find((p) => p.id === tr.dataset.productId);
    const unitName = tr.querySelector('.po-rec-unit')?.value;
    const unitObj = (prod?.units || []).find(
      (u) => String(u.unitName).toLowerCase() === String(unitName || '').toLowerCase()
    );
    return Math.max(0.001, Number(unitObj?.conversionQty) || Number(tr.dataset.poConv) || 1);
  }

  function updatePoReceiveTotals() {
    const tbody = document.getElementById('poReceiveItemsBody');
    if (!tbody) return;
    let selectedCount = 0;
    let backorderCount = 0;
    let shortCount = 0;
    let totalVariance = 0;
    let varianceItemCount = 0;
    let grandTotal = 0;

    tbody.querySelectorAll('tr[data-po-idx]').forEach((tr) => {
      const cb = tr.querySelector('.po-rec-check');
      const checked = Boolean(cb && cb.checked);
      tr.classList.toggle('is-unchecked', !checked);
      const qtyIn = tr.querySelector('.po-rec-qty');
      const priceIn = tr.querySelector('.po-rec-price');
      const unitSel = tr.querySelector('.po-rec-unit');
      const batchIn = tr.querySelector('.po-rec-batch');
      const expIn = tr.querySelector('.po-rec-exp');
      const subEl = tr.querySelector('.po-rec-sub');

      [qtyIn, priceIn, unitSel, batchIn, expIn].forEach((el) => {
        if (el) el.disabled = !checked;
      });

      const shortClose = Boolean(tr.dataset && tr.dataset.shortClose === '1');
      tr.classList.toggle('is-short-closed', shortClose);
      const shortBtn = tr.querySelector('.btn-po-rec-short');
      if (shortBtn) shortBtn.textContent = shortClose ? 'Batal Tutup' : 'Tidak Datang';
      const diffEl = tr.querySelector('.po-rec-diff');
      const poPriceEl = tr.querySelector('.po-rec-poprice');
      const poBaseRaw = tr.dataset ? tr.dataset.poPriceBase : undefined;
      const hasPoBase = poBaseRaw !== undefined && poBaseRaw !== '' && Number.isFinite(Number(poBaseRaw));
      const qtyVal = Math.max(0, Number(qtyIn ? qtyIn.value : 0) || 0);
      const priceVal = Math.max(0, parseRupiah(priceIn ? priceIn.value : 0));
      if (hasPoBase) {
        const poUnitPrice = Planner.roundCurrency(Number(poBaseRaw) * getPoRecRowConv(tr));
        const diff = Planner.roundCurrency(priceVal - poUnitPrice);
        if (poPriceEl) poPriceEl.textContent = formatRupiah(poUnitPrice);
        if (diffEl) {
          if (!checked || qtyVal <= 0) diffEl.innerHTML = '<span class="muted">-</span>';
          else if (Math.abs(diff) < 0.005) diffEl.innerHTML = '<span class="muted">Sama</span>';
          else diffEl.innerHTML = `<span class="${diff > 0 ? 'diff-neg' : 'diff-pos'}">${diff > 0 ? '+' : '-'}${formatRupiah(Math.abs(diff))}</span>`;
        }
        if (checked && qtyVal > 0 && Math.abs(diff) >= 0.005) {
          totalVariance = Planner.roundCurrency(totalVariance + diff * qtyVal);
          varianceItemCount += 1;
        }
      }
      if (shortClose) shortCount += 1;

      if (checked && qtyVal > 0) {
        selectedCount += 1;
        const sub = Planner.roundCurrency(qtyVal * priceVal);
        grandTotal = Planner.roundCurrency(grandTotal + sub);
        if (subEl) subEl.innerHTML = `<strong>${formatRupiah(sub)}</strong>`;
      } else if (shortClose) {
        if (subEl) subEl.innerHTML = '<span class="badge badge-critical">Tidak datang</span>';
      } else {
        backorderCount += 1;
        if (subEl) subEl.innerHTML = '<span class="muted">Backorder</span>';
      }
    });

    const summaryEl = document.getElementById('poRecSummaryMeta');
    const totalEl = document.getElementById('poRecGrandTotal');
    if (summaryEl) summaryEl.textContent = `${selectedCount} item diterima • ${backorderCount} item backorder${shortCount ? ` • ${shortCount} item tidak datang` : ''}`;
    const varianceEl = document.getElementById('poRecPriceVarianceSummary');
    if (varianceEl) {
      if (Math.abs(totalVariance) >= 0.005) {
        varianceEl.hidden = false;
        varianceEl.innerHTML = `Selisih harga datang vs PO: <strong class="${totalVariance > 0 ? 'diff-neg' : 'diff-pos'}">${totalVariance > 0 ? '+' : '-'}${formatRupiah(Math.abs(totalVariance))}</strong> pada ${varianceItemCount} item (${totalVariance > 0 ? 'harga naik' : 'harga turun'})`;
      } else {
        varianceEl.hidden = true;
        varianceEl.textContent = '';
      }
    }
    if (totalEl) totalEl.textContent = formatRupiah(grandTotal);
    syncTempoPaymentFormUi(PO_REC_TEMPO_CFG, grandTotal);

    const checkAllEl = document.getElementById('poRecCheckAll');
    if (checkAllEl) {
      const allCbs = [...tbody.querySelectorAll('.po-rec-check')];
      checkAllEl.checked = allCbs.length > 0 && allCbs.every((c) => c.checked);
    }
  }

  function openPoReceiveModal(poId, { checkMode = false } = {}) {
    const po = (state.purchaseOrders || []).find((x) => x.id === poId);
    if (!po || (po.status !== 'PENDING' && po.status !== 'PARTIAL')) return;

    document.getElementById('poRecId').value = po.id;
    document.getElementById('poReceiveSubInfo').textContent = `${po.poNumber} • Supplier: ${po.supplier} • Tgl PO: ${po.createdAt}`;
    document.getElementById('poRecDate').value = Store.todayIso();
    populateSupplierSelect(document.getElementById('poRecSupplier'), po.supplier || '');
    document.getElementById('poRecInvoiceNo').value = '';
    document.getElementById('poRecNotes').value = `Penerimaan barang dari ${po.poNumber}`;
    const normPo = Store.normalizePurchaseOrderPaymentFields(po);
    const hasPrevReceipts = Array.isArray(po.receipts) && po.receipts.length > 0;
    populateTempoPaymentControls(PO_REC_TEMPO_CFG, {
      paymentType: normPo.paymentType,
      creditTermDays: normPo.paymentType === 'TEMPO' ? (normPo.creditTermDays || 14) : 14,
      dueDate: normPo.paymentType === 'TEMPO' ? normPo.dueDate : '',
      downPaymentAmount: normPo.paymentType === 'TEMPO' && !hasPrevReceipts ? normPo.downPaymentAmount : 0,
      downPaymentMethod: normPo.downPaymentMethod || 'TRANSFER',
      downPaymentFundingSource: normPo.downPaymentFundingSource || 'STORE_OWNER',
      baseDate: Store.todayIso(),
    });

    const rowsHtml = (po.items || [])
      .map((it, idx) => {
        const remQty = Math.max(0, Store.roundQty((Number(it.qty) || 0) - (Number(it.receivedQty) || 0) - (Number(it.shortClosedQty) || 0)));
        if (remQty <= 0.001) return '';
        const prod = state.products.find((p) => p.id === it.productId || (it.sku && p.sku === it.sku));
        const unitOpts = buildProductAndMasterUnitOptionsHtml(prod, it.unit || prod?.unit || 'Pcs', {
          fallbackConv: it.conversionQty || 1,
        });
        const poConv = Math.max(0.001, Number(it.conversionQty) || 1);
        const poInitPrice = Math.max(0, Number(it.initialCostPrice !== undefined && it.initialCostPrice !== null ? it.initialCostPrice : it.costPrice) || 0);
        const poPriceBase = poInitPrice / poConv;
        const defaultPrice = checkMode ? poInitPrice : Math.max(0, Number(it.costPrice) || 0);
        const qtyInitial = checkMode ? '' : remQty;
        return `
          <tr data-po-idx="${idx}" data-product-id="${escapeHtml(it.productId)}" data-po-conv="${poConv}" data-po-price-base="${poPriceBase}" data-rem-qty="${remQty}" data-short-close="0">
            <td class="col-center"><input type="checkbox" class="po-rec-check" checked /></td>
            <td>
              <div class="prod-title">${escapeHtml(it.name)}</div>
              <div class="prod-sub">${escapeHtml(it.sku || '-')} • Dipesan: ${formatQty(it.qty)} ${escapeHtml(it.unit)}${Number(it.receivedQty) > 0 ? ` • Sudah masuk: ${formatQty(it.receivedQty)}` : ''}</div>
            </td>
            <td><select class="po-rec-unit">${unitOpts}</select></td>
            <td class="num col-num">${formatQty(remQty)} ${escapeHtml(it.unit)}</td>
            <td class="num"><input type="number" min="0" step="any" class="po-rec-qty" value="${qtyInitial}" placeholder="${remQty}" /></td>
            <td class="num col-num po-rec-poprice tabular-nums">${formatRupiah(poInitPrice)}</td>
            <td class="num"><input type="text" inputmode="decimal" class="po-rec-price rupiah-input" value="${escapeHtml(formatRupiahInput(defaultPrice))}" /></td>
            <td class="num col-num po-rec-diff tabular-nums"><span class="muted">-</span></td>
            <td>
              <div class="po-receive-batch-cell">
                <input type="text" class="po-rec-batch" value="${escapeHtml(po.poNumber)}" placeholder="Kode Batch" />
                <input type="date" class="po-rec-exp" value="${escapeHtml(prod?.expiryDate || '')}" />
              </div>
            </td>
            <td class="num col-num po-rec-sub"><strong>${formatRupiah((checkMode ? 0 : remQty) * defaultPrice)}</strong></td>
            <td class="col-center"><button type="button" class="btn btn-sm btn-danger-outline btn-po-rec-short" title="Tutup sisa item ini sebagai tidak datang / kurang (tercatat di riwayat)">Tidak Datang</button></td>
          </tr>`;
      })
      .filter(Boolean)
      .join('');

    if (!rowsHtml) {
      showToast('Semua item pada PO ini sudah diterima.', 'info');
      return;
    }

    document.getElementById('poReceiveItemsBody').innerHTML = rowsHtml;
    poReceiveCheckMode = Boolean(checkMode);
    const recModeBadge = document.getElementById('poRecModeBadge');
    if (recModeBadge) recModeBadge.hidden = !poReceiveCheckMode;
    const recApplyHpp = document.getElementById('poRecApplyHpp');
    if (recApplyHpp) recApplyHpp.checked = true;
    const recShortNote = document.getElementById('poRecShortNote');
    if (recShortNote) recShortNote.value = '';
    updatePoReceiveTotals();
    openModal('poReceiveModal');
  }

  // ==================== RIWAYAT TRANSAKSI POS (MODAL), EDIT SELESAI & AUDIT LOG ====================
  function renderPosHistoryModal() {
    const txBody = document.getElementById('posTransactionsBody');
    if (!txBody) return;
    const allTxs = (state.transactions || []).slice().reverse();
    const q = String(document.getElementById('posHistorySearchInput')?.value || '').trim().toLowerCase();
    const dateMode = document.getElementById('posHistoryDateFilter')?.value || 'ALL';
    const todayPrefix = Store.todayIso();

    const filtered = allTxs.filter((t) => {
      if (dateMode === 'TODAY') {
        const ts = String(t.timestamp || '');
        const localIso = ts ? new Date(ts).toLocaleDateString('sv-SE') : '';
        if (!ts.startsWith(todayPrefix) && localIso !== todayPrefix) return false;
      }
      if (q) {
        const itemsText = (t.items || []).map((it) => `${it.name || ''} ${it.sku || ''}`).join(' ');
        const hay = `${t.invoiceNo || ''} ${t.customerName || ''} ${t.customerType || ''} ${t.cashier || ''} ${t.createdBy || ''} ${t.updatedBy || ''} ${t.paymentMethod || ''} ${itemsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (selectedPosHistoryTxId && !filtered.some((t) => t.id === selectedPosHistoryTxId)) {
      selectedPosHistoryTxId = null;
    }

    const selTx = selectedPosHistoryTxId ? filtered.find((t) => t.id === selectedPosHistoryTxId) : null;
    const isVoidSelected = Boolean(selTx && selTx.status === 'VOID');
    const editBtn = document.getElementById('btnPosHistoryEdit');
    if (editBtn) {
      editBtn.disabled = !selTx || isVoidSelected;
    }
    const voidBtn = document.getElementById('btnPosHistoryVoid');
    if (voidBtn) {
      voidBtn.disabled = !selTx || isVoidSelected;
    }

    const summaryEl = document.getElementById('posHistorySummaryMeta');
    const totalShown = filtered.reduce((s, t) => (t.status === 'VOID' ? s : s + (Number(t.grandTotal) || 0)), 0);
    const voidCount = filtered.filter((t) => t.status === 'VOID').length;
    if (summaryEl) {
      summaryEl.textContent =
        `Menampilkan ${filtered.length} dari ${allTxs.length} transaksi • Total Aktif: ${formatRupiah(totalShown)}` +
        (voidCount ? ` (${voidCount} void)` : '') +
        (selTx ? ` • Dipilih: ${selTx.invoiceNo}${isVoidSelected ? ' [VOID]' : ''}` : ' • Klik baris untuk Edit / Void');
    }

    if (!filtered.length) {
      txBody.innerHTML = '<tr><td colspan="8" class="empty-state">Tidak ada transaksi kasir POS yang cocok.</td></tr>';
      return;
    }

    txBody.innerHTML = filtered
      .map((t) => {
        const isVoid = t.status === 'VOID';
        const userBuat = t.createdBy || t.cashier || '-';
        const userUbah = t.updatedBy && t.updatedBy !== '-' ? t.updatedBy : '-';
        const editCount = Array.isArray(t.editLogs) ? t.editLogs.length : 0;
        const isEdited = userUbah !== '-' || editCount > 0;
        const isSel = t.id === selectedPosHistoryTxId;
        const editedBadgeHtml = isVoid
          ? `<div class="hist-inv-badge"><span class="badge badge-critical" title="${escapeHtml(t.voidReason || 'Transaksi dibatalkan')}">VOID / BATAL</span></div>`
          : isEdited
            ? `<div class="hist-inv-badge"><span class="badge badge-reorder" title="${editCount > 0 ? `${editCount}x diedit` : 'Pernah diedit'}">Diedit${editCount > 1 ? ` (${editCount}x)` : ''}</span></div>`
            : '';
        const updatedAtShort = isEdited && t.updatedAt ? formatSyncTimestamp(t.updatedAt) : '';
        const auditHtml = isEdited
          ? `<div class="hist-audit-line" title="Buat: ${escapeHtml(userBuat)}">Buat: <strong>${escapeHtml(userBuat)}</strong></div><div class="hist-audit-sub" title="Ubah: ${escapeHtml(userUbah)}${updatedAtShort ? ` • ${escapeHtml(updatedAtShort)}` : ''}">Ubah: <strong>${escapeHtml(userUbah)}</strong>${updatedAtShort ? ` • ${escapeHtml(updatedAtShort)}` : ''}</div>`
          : `<div class="hist-audit-line" title="Dibuat oleh ${escapeHtml(userBuat)}">Buat: <strong>${escapeHtml(userBuat)}</strong></div>`;
        const payStatusPill = (t.isCredit || String(t.paymentMethod || '').toUpperCase() === 'TEMPO')
          ? (Number(t.remainingBalance) || 0) <= 0.005
            ? '<div class="hist-pay-stack"><span class="badge badge-optimal">TEMPO</span><div class="hist-pay-sub is-settled">LUNAS</div></div>'
            : `<div class="hist-pay-stack"><span class="badge badge-reorder">TEMPO</span><div class="hist-pay-sub tabular-nums">Sisa ${formatRupiah(t.remainingBalance || 0)}</div></div>`
          : `<span class="badge badge-info">${escapeHtml(t.paymentMethod || 'TUNAI')}</span>`;
        const paperLabel = state.settings?.printerPaperSize === '80mm' ? '80mm' : state.settings?.printerPaperSize === 'a4' ? 'A4' : '58mm';
        return `
          <tr class="pos-history-row ${isSel ? 'is-selected' : ''}" data-tx-id="${t.id}">
            <td class="col-hist-inv tabular-nums"><div class="hist-inv-no" title="${escapeHtml(t.invoiceNo)}"><strong>${escapeHtml(t.invoiceNo)}</strong></div>${editedBadgeHtml}</td>
            <td class="col-hist-time tabular-nums">${escapeHtml(new Date(t.timestamp).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }))}</td>
            <td class="col-hist-cust"><div class="col-hist-cust-row"><span class="col-hist-cust-name" title="${escapeHtml(t.customerName)}">${escapeHtml(t.customerName)}</span><span class="badge badge-neutral">${escapeHtml(t.customerType)}</span></div></td>
            <td class="col-hist-cashier" title="${escapeHtml(t.cashier || userBuat)}">${escapeHtml(t.cashier || userBuat)}</td>
            <td class="col-hist-pay">${payStatusPill}</td>
            <td class="num col-hist-total tabular-nums"><strong>${formatRupiah(t.grandTotal)}</strong></td>
            <td class="col-hist-audit">${auditHtml}</td>
            <td class="col-center col-hist-aksi"><button type="button" class="btn btn-sm btn-outline btn-reprint-tx" data-id="${t.id}" title="Cetak Ulang Struk ${paperLabel}">${uiIconHtml('printer', { size: 15 })}<span>Struk ${paperLabel}</span></button></td>
          </tr>`;
      })
      .join('');
  }

  function openPosHistoryModal() {
    renderPosHistoryModal();
    openModal('posHistoryModal');
    const searchEl = document.getElementById('posHistorySearchInput');
    if (searchEl) focusNoScroll(searchEl);
  }

  function computeTxEditTotals() {
    if (!posTxEditDraft) return { itemsSubtotal: 0, orderDiscount: 0, taxFee: 0, grandTotal: 0, paidAmount: 0, changeAmount: 0 };
    const itemsSubtotal = Planner.roundCurrency(
      (posTxEditDraft.lines || []).reduce((sum, l) => {
        const gross = Planner.roundCurrency((Number(l.qty) || 0) * (Number(l.unitPrice) || 0));
        const disc = Planner.roundCurrency(Math.min(gross, Math.max(0, Number(l.lineDiscount) || 0)));
        l.subtotal = Planner.roundCurrency(Math.max(0, gross - disc));
        return sum + l.subtotal;
      }, 0)
    );
    const orderDiscount = Planner.roundCurrency(Math.min(itemsSubtotal, Math.max(0, Number(posTxEditDraft.orderDiscount) || 0)));
    const taxFee = Planner.roundCurrency(Math.max(0, Number(posTxEditDraft.taxFee) || 0));
    const grandTotal = Planner.roundCurrency(Math.max(0, itemsSubtotal - orderDiscount + taxFee));
    const paidAmount = Planner.roundCurrency(Math.max(0, Number(posTxEditDraft.paidAmount) || 0));
    const changeAmount = Planner.roundCurrency(paidAmount - grandTotal);
    return { itemsSubtotal, orderDiscount, taxFee, grandTotal, paidAmount, changeAmount };
  }

  function updateTxEditSummaryDisplay() {
    const totals = computeTxEditTotals();
    const subEl = document.getElementById('txEditSubtotalVal');
    const grandEl = document.getElementById('txEditGrandTotalVal');
    const changeEl = document.getElementById('txEditChangeVal');
    if (subEl) subEl.textContent = formatRupiah(totals.itemsSubtotal);
    if (grandEl) grandEl.textContent = formatRupiah(totals.grandTotal);
    if (changeEl) {
      changeEl.textContent = formatRupiah(totals.changeAmount);
      changeEl.style.color = totals.changeAmount < 0 ? 'var(--danger)' : 'var(--success)';
    }
    if (posTxEditDraft) {
      (posTxEditDraft.lines || []).forEach((l) => {
        const cell = document.querySelector(`#txEditItemsBody tr[data-line-idx="${l._rowKey}"] .tx-edit-line-sub`);
        if (cell) cell.textContent = formatRupiah(l.subtotal);
      });
    }
  }

  function renderTxEditAuditLogs(tx) {
    const listEl = document.getElementById('txEditAuditLogList');
    const countEl = document.getElementById('txEditLogCount');
    if (!listEl) return;
    const logs = Array.isArray(tx?.editLogs) ? tx.editLogs.slice().reverse() : [];
    if (countEl) countEl.textContent = `${logs.length} perubahan`;
    if (!logs.length) {
      listEl.innerHTML = '<div class="muted" style="font-size:12px;">Belum ada riwayat perubahan pada transaksi ini.</div>';
      return;
    }
    listEl.innerHTML = logs
      .map(
        (lg) => `
        <div class="tx-edit-audit-entry">
          <div class="tx-edit-audit-head">
            <span class="ui-inline-row">${uiIconHtml('user', { size: 13, cls: 'ui-icon-muted' })}<span>${escapeHtml(lg.changedBy || '-')}</span></span>
            <span class="muted">${escapeHtml(formatSyncTimestamp(lg.changedAt))}</span>
          </div>
          <ul class="tx-edit-audit-changes">
            ${(lg.changes || []).map((ch) => `<li>${escapeHtml(ch)}</li>`).join('')}
          </ul>
        </div>`
      )
      .join('');
  }

  function renderPosTxEditDraft() {
    if (!posTxEditDraft) return;
    const body = document.getElementById('txEditItemsBody');
    if (!body) return;

    if (!posTxEditDraft.lines.length) {
      body.innerHTML = '<tr><td colspan="8" class="empty-state">Belum ada item pada transaksi ini. Tambahkan item di atas.</td></tr>';
    } else {
      body.innerHTML = posTxEditDraft.lines
        .map((line, idx) => {
          line._rowKey = line.lineId;
          const prod = (state.products || []).find((p) => p.id === line.productId);
          const units = prod?.units?.length
            ? prod.units
            : [{ unitName: line.unitName || prod?.unit || 'Pcs', conversionQty: line.conversionQty || 1 }];
          const unitOptions = units
            .map(
              (u) =>
                `<option value="${escapeHtml(u.unitName)}" ${String(u.unitName).toLowerCase() === String(line.unitName).toLowerCase() ? 'selected' : ''}>${escapeHtml(u.unitName)}</option>`
            )
            .join('');
          const gross = Planner.roundCurrency((Number(line.qty) || 0) * (Number(line.unitPrice) || 0));
          const disc = Planner.roundCurrency(Math.min(gross, Math.max(0, Number(line.lineDiscount) || 0)));
          line.subtotal = Planner.roundCurrency(Math.max(0, gross - disc));
          return `
            <tr data-line-idx="${escapeHtml(line.lineId)}">
              <td><strong>${escapeHtml(line.sku)}</strong></td>
              <td>${escapeHtml(line.name)}</td>
              <td class="col-center">
                <input type="number" min="0.01" step="any" class="tx-edit-qty" data-idx="${idx}" value="${line.qty}" style="width:82px;text-align:center;font-weight:700;" />
              </td>
              <td class="col-center">
                <select class="tx-edit-unit" data-idx="${idx}">${unitOptions}</select>
              </td>
              <td class="num">
                <input type="text" inputmode="decimal" class="tx-edit-price rupiah-input rupiah-live" data-idx="${idx}" value="${escapeHtml(formatRupiahInput(line.unitPrice))}" style="width:118px;" />
              </td>
              <td class="num">
                <input type="text" inputmode="decimal" class="tx-edit-disc rupiah-input rupiah-live" data-idx="${idx}" value="${line.lineDiscount > 0 ? escapeHtml(formatRupiahInput(line.lineDiscount)) : ''}" placeholder="0" style="width:110px;" />
              </td>
              <td class="num"><strong class="tx-edit-line-sub">${formatRupiah(line.subtotal)}</strong></td>
              <td class="col-center"><button type="button" class="btn-icon tx-edit-del-row" data-idx="${idx}" title="Hapus item" aria-label="Hapus item">${uiIconHtml('x', { size: 15 })}</button></td>
            </tr>`;
        })
        .join('');
    }
    updateTxEditSummaryDisplay();
  }

  function openPosTxEditModal(txId) {
    const tx = (state.transactions || []).find((t) => t.id === txId);
    if (!tx) {
      showToast('Transaksi tidak ditemukan.', 'error');
      return;
    }

    posTxEditDraft = {
      txId: tx.id,
      customerId: tx.customerId || state.customers?.[0]?.id || 'cust_umum',
      paymentMethod: tx.paymentMethod || 'TUNAI',
      paidAmount: Number(tx.paidAmount) || Number(tx.grandTotal) || 0,
      orderDiscount: Number(tx.orderDiscount) || 0,
      taxFee: Number(tx.taxFee) || 0,
      note: tx.note || '',
      lines: (tx.items || []).map((it) => {
        const lineDisc =
          it.lineDiscount !== undefined
            ? Number(it.lineDiscount) || 0
            : Math.max(0, Planner.roundCurrency((Number(it.qty) || 0) * (Number(it.finalUnitPrice) || 0) - (Number(it.subtotal) || 0)));
        return {
          lineId: Store.uid('txl'),
          productId: it.productId,
          sku: it.sku || '',
          name: it.name || '',
          unitName: it.unitName || 'Pcs',
          conversionQty: Math.max(0.001, Number(it.conversionQty) || 1),
          qty: Store.roundQty(Number(it.qty) || 1),
          unitPrice: Number(it.finalUnitPrice ?? it.baseSellingPrice) || 0,
          lineDiscount: lineDisc,
          subtotal: Number(it.subtotal) || 0,
        };
      }),
    };

    document.getElementById('txEditInvoiceTitle').textContent = `#${tx.invoiceNo}`;
    document.getElementById('txEditInvoiceNo').textContent = tx.invoiceNo;
    document.getElementById('txEditTimestamp').textContent = new Date(tx.timestamp).toLocaleString('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    document.getElementById('txEditCreatedBy').textContent = tx.createdBy || tx.cashier || '-';
    const updText =
      tx.updatedBy && tx.updatedBy !== '-'
        ? `${tx.updatedBy}${tx.updatedAt ? ` (${formatSyncTimestamp(tx.updatedAt)})` : ''}`
        : '-';
    document.getElementById('txEditUpdatedBy').textContent = updText;

    const custSel = document.getElementById('txEditCustomerSelect');
    if (custSel) {
      custSel.innerHTML = (state.customers || [])
        .map((c) => `<option value="${c.id}">${escapeHtml(c.shopName || c.name)} [${escapeHtml(c.customerType)}]</option>`)
        .join('');
      if ((state.customers || []).some((c) => c.id === posTxEditDraft.customerId)) {
        custSel.value = posTxEditDraft.customerId;
      }
    }

    const prodSel = document.getElementById('txEditAddProductSelect');
    if (prodSel) {
      prodSel.innerHTML = (state.products || [])
        .map((p) => `<option value="${p.id}">${escapeHtml(p.sku)} — ${escapeHtml(p.name)} (Stok: ${formatQty(p.stock)} ${escapeHtml(p.unit)})</option>`)
        .join('');
    }
    const addQtyEl = document.getElementById('txEditAddQtyInput');
    if (addQtyEl) addQtyEl.value = '1';

    const methodSel = document.getElementById('txEditPaymentMethod');
    if (methodSel) methodSel.value = posTxEditDraft.paymentMethod;
    const paidEl = document.getElementById('txEditPaidAmountInput');
    if (paidEl) paidEl.value = posTxEditDraft.paidAmount > 0 ? formatRupiahInput(posTxEditDraft.paidAmount) : '';
    const orderDiscEl = document.getElementById('txEditOrderDiscountInput');
    if (orderDiscEl) orderDiscEl.value = posTxEditDraft.orderDiscount > 0 ? formatRupiahInput(posTxEditDraft.orderDiscount) : '';
    const taxEl = document.getElementById('txEditTaxFeeInput');
    if (taxEl) taxEl.value = posTxEditDraft.taxFee > 0 ? formatRupiahInput(posTxEditDraft.taxFee) : '';
    const noteEl = document.getElementById('txEditNoteInput');
    if (noteEl) noteEl.value = posTxEditDraft.note;

    renderTxEditAuditLogs(tx);
    renderPosTxEditDraft();
    openModal('posTxEditModal');
  }

  function buildTxEditDiffChanges(oldTx, newTxData) {
    const changes = [];
    if ((oldTx.customerName || 'Umum') !== (newTxData.customerName || 'Umum')) {
      changes.push(`Pelanggan: ${oldTx.customerName || 'Umum'} → ${newTxData.customerName || 'Umum'}`);
    }
    if ((oldTx.paymentMethod || 'TUNAI') !== (newTxData.paymentMethod || 'TUNAI')) {
      changes.push(`Metode Bayar: ${oldTx.paymentMethod || 'TUNAI'} → ${newTxData.paymentMethod || 'TUNAI'}`);
    }
    if ((Number(oldTx.grandTotal) || 0) !== (Number(newTxData.grandTotal) || 0)) {
      changes.push(`Total Bayar: ${formatRupiah(oldTx.grandTotal)} → ${formatRupiah(newTxData.grandTotal)}`);
    }
    if ((Number(oldTx.paidAmount) || 0) !== (Number(newTxData.paidAmount) || 0)) {
      changes.push(`Jumlah Bayar: ${formatRupiah(oldTx.paidAmount)} → ${formatRupiah(newTxData.paidAmount)}`);
    }
    if ((Number(oldTx.orderDiscount) || 0) !== (Number(newTxData.orderDiscount) || 0)) {
      changes.push(`Potongan Nota: ${formatRupiah(oldTx.orderDiscount || 0)} → ${formatRupiah(newTxData.orderDiscount || 0)}`);
    }
    if ((Number(oldTx.taxFee) || 0) !== (Number(newTxData.taxFee) || 0)) {
      changes.push(`Pajak / Biaya: ${formatRupiah(oldTx.taxFee || 0)} → ${formatRupiah(newTxData.taxFee || 0)}`);
    }
    if (String(oldTx.note || '') !== String(newTxData.note || '')) {
      changes.push(`Catatan: "${oldTx.note || '-'}" → "${newTxData.note || '-'}"`);
    }

    const oldMap = new Map();
    (oldTx.items || []).forEach((it) => {
      const k = `${it.productId}::${String(it.unitName || '').toLowerCase()}`;
      oldMap.set(k, it);
    });
    const newMap = new Map();
    (newTxData.items || []).forEach((it) => {
      const k = `${it.productId}::${String(it.unitName || '').toLowerCase()}`;
      newMap.set(k, it);
    });

    newMap.forEach((nIt, k) => {
      const oIt = oldMap.get(k);
      if (!oIt) {
        changes.push(`Tambah item: ${nIt.name} (${formatQty(nIt.qty)} ${nIt.unitName} @ ${formatRupiah(nIt.finalUnitPrice)})`);
      } else {
        const parts = [];
        if (Store.roundQty(oIt.qty) !== Store.roundQty(nIt.qty)) {
          parts.push(`qty ${formatQty(oIt.qty)} → ${formatQty(nIt.qty)} ${nIt.unitName}`);
        }
        if ((Number(oIt.finalUnitPrice) || 0) !== (Number(nIt.finalUnitPrice) || 0)) {
          parts.push(`harga ${formatRupiah(oIt.finalUnitPrice)} → ${formatRupiah(nIt.finalUnitPrice)}`);
        }
        if ((Number(oIt.lineDiscount) || 0) !== (Number(nIt.lineDiscount) || 0)) {
          parts.push(`potongan ${formatRupiah(oIt.lineDiscount || 0)} → ${formatRupiah(nIt.lineDiscount || 0)}`);
        }
        if (parts.length) {
          changes.push(`Ubah item ${nIt.name}: ${parts.join(', ')}`);
        }
      }
    });

    oldMap.forEach((oIt, k) => {
      if (!newMap.has(k)) {
        changes.push(`Hapus item: ${oIt.name} (${formatQty(oIt.qty)} ${oIt.unitName})`);
      }
    });

    return changes;
  }

  function savePosTxEdit() {
    if (!posTxEditDraft) return false;
    const txIdx = (state.transactions || []).findIndex((t) => t.id === posTxEditDraft.txId);
    if (txIdx === -1) {
      showToast('Transaksi tidak ditemukan.', 'error');
      return false;
    }
    const oldTx = state.transactions[txIdx];
    const draftLines = (posTxEditDraft.lines || []).filter((l) => (Number(l.qty) || 0) > 0);
    if (!draftLines.length) {
      showToast('Transaksi harus memiliki minimal 1 item.', 'warning');
      return false;
    }

    const totals = computeTxEditTotals();
    if (totals.paidAmount < totals.grandTotal) {
      showToast('Jumlah Bayar masih kurang dari Total Bayar!', 'error');
      return false;
    }

    // Validasi stok total sebelum menyentuh stok/batch
    const oldBaseByProd = {};
    (oldTx.items || []).forEach((it) => {
      const bq = Store.roundQty(it.baseQty !== undefined ? Number(it.baseQty) || 0 : (Number(it.qty) || 0) * Math.max(0.001, Number(it.conversionQty) || 1));
      oldBaseByProd[it.productId] = Store.roundQty((oldBaseByProd[it.productId] || 0) + bq);
    });
    const newBaseByProd = {};
    draftLines.forEach((l) => {
      const prod = (state.products || []).find((p) => p.id === l.productId);
      const unitObj = (prod?.units || []).find((u) => String(u.unitName).toLowerCase() === String(l.unitName).toLowerCase());
      const conv = Math.max(0.001, Number(unitObj?.conversionQty ?? l.conversionQty) || 1);
      l.conversionQty = conv;
      l.baseQty = Store.roundQty((Number(l.qty) || 0) * conv);
      newBaseByProd[l.productId] = Store.roundQty((newBaseByProd[l.productId] || 0) + l.baseQty);
    });

    for (const [pid, needBase] of Object.entries(newBaseByProd)) {
      const prod = (state.products || []).find((p) => p.id === pid);
      if (!prod) continue;
      const availAfterRestore = Store.roundQty((Number(prod.stock) || 0) + (oldBaseByProd[pid] || 0));
      if (needBase > availAfterRestore + 1e-6) {
        showToast(`Stok ${prod.name} tidak mencukupi! Dibutuhkan ${needBase} ${prod.unit}, tersedia maksimal ${availAfterRestore}.`, 'error');
        return false;
      }
    }

    const editorName = state.settings?.cashierName || state.settings?.defaultOfficer || 'Kasir';
    const customer = (state.customers || []).find((c) => c.id === posTxEditDraft.customerId);
    const prevStockByProd = {};
    const prevHppByProd = {};
    const allPids = new Set([...Object.keys(oldBaseByProd), ...Object.keys(newBaseByProd)]);
    allPids.forEach((pid) => {
      const p = (state.products || []).find((x) => x.id === pid);
      if (p) {
        prevStockByProd[pid] = Store.roundQty(p.stock);
        prevHppByProd[pid] = Number(p.costPrice) || 0;
      }
    });

    // 1. Kembalikan stok & batch dari transaksi lama, lalu potong ulang sesuai item baru
    Store.restoreStockFromTxItems(state, oldTx.items || []);

    const newTxItems = [];
    for (const line of draftLines) {
      const prod = (state.products || []).find((p) => p.id === line.productId);
      if (!prod) continue;
      const res = Store.deductStockFefo(state, prod, line.baseQty);
      if (!res.ok) {
        showToast(res.error, 'error');
        return false;
      }
      const primaryBatch = res.deductions[0] || {};
      const totalLineCost =
        res.totalCost !== undefined ? Math.round(res.totalCost) : Math.round(res.costSnapshot * line.baseQty);
      const supplierListStr = [...new Set((res.deductions || []).map((d) => d.supplierName).filter(Boolean))].join(', ');
      newTxItems.push({
        productId: prod.id,
        sku: prod.sku,
        name: prod.name,
        unitName: line.unitName,
        conversionQty: line.conversionQty,
        batchId: primaryBatch.batchId || '',
        batchCode: primaryBatch.batchCode || '-',
        expiryDate: primaryBatch.expiryDate || '',
        supplierName: supplierListStr || prod.supplier || '',
        qty: Store.roundQty(line.qty),
        baseQty: line.baseQty,
        baseSellingPrice: Number(line.unitPrice) || 0,
        finalUnitPrice: Number(line.unitPrice) || 0,
        lineDiscount: Number(line.lineDiscount) || 0,
        manualDiscount: Number(line.lineDiscount) || 0,
        costSnapshot: Math.round(res.costSnapshot * line.conversionQty),
        totalCost: totalLineCost,
        subtotal: line.subtotal,
        layers: res.deductions,
      });
    }

    const updatedTxPayload = {
      customerId: customer?.id || posTxEditDraft.customerId || '',
      customerName: customer?.shopName || customer?.name || 'Umum',
      customerType: customer?.customerType || 'UMUM',
      paymentMethod: posTxEditDraft.paymentMethod || 'TUNAI',
      orderDiscount: totals.orderDiscount,
      taxFee: totals.taxFee,
      note: String(posTxEditDraft.note || '').trim(),
      subtotal: totals.itemsSubtotal,
      grandTotal: totals.grandTotal,
      paidAmount: totals.paidAmount,
      changeAmount: totals.changeAmount,
      items: newTxItems,
    };

    const changes = buildTxEditDiffChanges(oldTx, updatedTxPayload);
    if (!changes.length) {
      showToast('Tidak ada perubahan pada transaksi ini.', 'info');
      closeModal('posTxEditModal');
      posTxEditDraft = null;
      return true;
    }

    // Catat selisih mutasi stok ke log Kartu Stok untuk item yang berubah qty-nya
    allPids.forEach((pid) => {
      const oldQty = oldBaseByProd[pid] || 0;
      const newQty = newBaseByProd[pid] || 0;
      const delta = Store.roundQty(oldQty - newQty);
      if (Math.abs(delta) > 1e-6) {
        const prod = (state.products || []).find((x) => x.id === pid);
        if (prod) {
          logMovement('ADJUST', prod, delta, `Edit Transaksi Kasir ${oldTx.invoiceNo} (${oldQty} → ${newQty} ${prod.unit})`, {
            refNo: oldTx.invoiceNo,
            unitName: prod.unit,
            txQty: Math.abs(delta),
            conversionQty: 1,
            customerName: updatedTxPayload.customerName,
            hppMethod: prod.hppMethod || 'FEFO',
            prevStock: prevStockByProd[pid],
            prevHpp: prevHppByProd[pid],
            afterHpp: Number(prod.costPrice) || 0,
            createdBy: editorName,
          });
        }
      }
    });

    const nowIso = new Date().toISOString();
    const actor = getActiveUserActor();
    const editLogs = Array.isArray(oldTx.editLogs) ? oldTx.editLogs.slice() : [];
    editLogs.push({
      id: Store.uid('tlog'),
      changedAt: nowIso,
      changedBy: editorName,
      changedByRole: actor.role,
      changedByJabatan: actor.jabatan,
      changes,
    });

    state.transactions[txIdx] = Object.assign({}, oldTx, updatedTxPayload, {
      createdBy: oldTx.createdBy || oldTx.cashier || editorName,
      updatedBy: editorName,
      updatedByRole: actor.role,
      updatedByJabatan: actor.jabatan,
      updatedAt: nowIso,
      editLogs,
    });

    if (customer && customer.customerType === 'KHUSUS') {
      newTxItems.forEach((it) => {
        Store.recordCustomerCustomPrice(state, customer.id, it.productId, {
          unitName: it.unitName,
          unitPrice: it.finalUnitPrice,
          conversionQty: it.conversionQty,
          invoiceNo: oldTx.invoiceNo,
          updatedAt: nowIso,
        });
      });
    }

    recordAuditLog({
      module: 'POS',
      action: 'POS_EDIT',
      refNo: oldTx.invoiceNo,
      summary: `Edit transaksi ${oldTx.invoiceNo}: ${changes.slice(0, 3).join('; ')}`,
    });

    persist();
    posTxEditDraft = null;
    closeModal('posTxEditModal');
    renderActiveTab();
    renderPosHistoryModal();
    showToast(`Transaksi ${oldTx.invoiceNo} diperbarui & log perubahan dicatat.`);
    return true;
  }

  function voidPosTransaction(txId, customReason = '', authorizedBy = null) {
    const txIdx = (state.transactions || []).findIndex((t) => t && t.id === txId);
    if (txIdx === -1) {
      showToast('Transaksi tidak ditemukan.', 'error');
      return false;
    }
    const tx = state.transactions[txIdx];
    if (tx.status === 'VOID') {
      showToast(`Transaksi ${tx.invoiceNo} sudah berstatus VOID.`, 'warning');
      return false;
    }

    const actorName = getActiveCashierName();
    const cleanReason = String(customReason || '').trim() || 'Void / Pembatalan Transaksi Kasir';
    const prevStockByProd = {};
    const prevHppByProd = {};
    (tx.items || []).forEach((it) => {
      const p = (state.products || []).find((x) => x.id === it.productId);
      if (p) {
        prevStockByProd[p.id] = Store.roundQty(p.stock);
        prevHppByProd[p.id] = Number(p.costPrice) || 0;
      }
    });

    // Kembalikan stok & batch sesuai konversi satuan asli setiap baris transaksi
    Store.restoreStockFromTxItems(state, tx.items || []);

    (tx.items || []).forEach((it) => {
      const prod = (state.products || []).find((p) => p.id === it.productId);
      if (!prod) return;
      const conv = Math.max(0.001, Number(it.conversionQty) || 1);
      const baseQty = Store.roundQty(it.baseQty !== undefined ? Number(it.baseQty) || 0 : (Number(it.qty) || 0) * conv);
      if (baseQty <= 0) return;
      logMovement('RETURN', prod, baseQty, `Void Transaksi ${tx.invoiceNo} (${formatQty(it.qty)} ${it.unitName || prod.unit}) • ${cleanReason}`, {
        refNo: tx.invoiceNo,
        unitName: it.unitName || prod.unit,
        txQty: Store.roundQty(it.qty),
        conversionQty: conv,
        customerName: tx.customerName || 'Umum',
        hppMethod: prod.hppMethod || 'FEFO',
        prevStock: prevStockByProd[prod.id],
        prevHpp: prevHppByProd[prod.id],
        afterHpp: Number(prod.costPrice) || prevHppByProd[prod.id],
        createdBy: actorName,
      });
    });

    // Kembalikan poin loyalitas pelanggan non-umum bila sempat ditambah
    if (tx.customerId) {
      const cust = (state.customers || []).find((c) => c.id === tx.customerId);
      if (cust && cust.customerType !== 'UMUM') {
        const earnedPts = Math.floor((Number(tx.grandTotal) || 0) / 10000);
        cust.pointsBalance = Math.max(0, (Number(cust.pointsBalance) || 0) - earnedPts);
      }
    }

    const nowIso = new Date().toISOString();
    const actor = getActiveUserActor();
    const editLogs = Array.isArray(tx.editLogs) ? tx.editLogs.slice() : [];
    const authSuffix = authorizedBy ? ` • Otorisasi: ${authorizedBy.nama} (${authorizedBy.role})` : '';
    editLogs.push({
      id: Store.uid('tlog'),
      changedAt: nowIso,
      changedBy: actorName,
      changedByRole: actor.role,
      changedByJabatan: actor.jabatan,
      changes: [`Transaksi di-VOID (${cleanReason}${authSuffix}) — seluruh stok dikembalikan ke gudang.`],
    });

    state.transactions[txIdx] = Object.assign({}, tx, {
      status: 'VOID',
      paymentStatus: 'VOID',
      remainingBalance: 0,
      voidedAt: nowIso,
      voidedBy: actorName,
      voidedByRole: actor.role,
      voidReason: cleanReason,
      updatedBy: actorName,
      updatedByRole: actor.role,
      updatedAt: nowIso,
      editLogs,
    });

    recordAuditLog({
      module: 'POS',
      action: 'POS_VOID',
      refNo: tx.invoiceNo,
      summary: `VOID transaksi ${tx.invoiceNo} (${formatRupiah(tx.grandTotal)}) — ${cleanReason}`,
      authorizedBy,
    });

    if (posTxEditDraft && posTxEditDraft.txId === tx.id) {
      posTxEditDraft = null;
      closeModal('posTxEditModal');
    }
    persist();
    renderActiveTab();
    renderPosHistoryModal();
    renderGlobalBadges(getEnrichedProducts());
    showToast(`Transaksi ${tx.invoiceNo} dibatalkan (VOID) & seluruh stok dikembalikan.`);
    return true;
  }

  function renderHistory() {
    const isStockOnlyLog = activeTab === 'stocklog';
    const shiftCard = document.getElementById('shiftHistoryCard');
    if (shiftCard) shiftCard.hidden = isStockOnlyLog;
    const histAuditCard = document.getElementById('historyAuditLogCard');
    if (histAuditCard) histAuditCard.hidden = isStockOnlyLog;
    const stockLogQuickBar = document.getElementById('stockLogQuickBar');
    if (stockLogQuickBar) stockLogQuickBar.hidden = !isStockOnlyLog;

    const shiftBody = document.getElementById('shiftHistoryBody');
    if (shiftBody) {
      const canApproveVariance = hasPermission('fin_approve_shift');
      const activeRoleLabel = Store.fromAppRole(getActiveUserRole());
      const roleNoticeEl = document.getElementById('shiftApprovalRoleNotice');
      if (roleNoticeEl) {
        if (canApproveVariance) {
          const txt = `Mode ${activeRoleLabel} Aktif — Dapat memproses persetujuan / penolakan selisih shift.`;
          roleNoticeEl.className = 'shift-role-notice is-unlocked';
          roleNoticeEl.textContent = txt;
          roleNoticeEl.innerHTML = `${uiIconHtml('unlock', { size: 15, cls: 'ui-icon-success' })}<span>${escapeHtml(txt)}</span>`;
        } else {
          const txt = 'Persetujuan selisih khusus Admin / Owner (Mode saat ini: Kasir).';
          roleNoticeEl.className = 'shift-role-notice is-locked';
          roleNoticeEl.textContent = txt;
          roleNoticeEl.innerHTML = `${uiIconHtml('lock', { size: 15 })}<span>${escapeHtml(txt)}</span>`;
        }
      }

      const getResolvedApprovalStatus = (s) => {
        if (!s || s.status !== 'closed') return 'not_required';
        if (s.approvalStatus === 'approved' || s.approvalStatus === 'rejected') return s.approvalStatus;
        return (Number(s.variance) || 0) === 0 ? 'not_required' : 'pending_review';
      };

      const allShiftsRev = (state.shifts || []).slice().reverse();
      const pendingCount = allShiftsRev.filter((s) => getResolvedApprovalStatus(s) === 'pending_review').length;
      const pendingBadge = document.getElementById('shiftPendingReviewBadge');
      if (pendingBadge) {
        pendingBadge.textContent = String(pendingCount);
        pendingBadge.hidden = pendingCount === 0;
      }
      const filterBar = document.getElementById('shiftFilterBar');
      if (filterBar && typeof filterBar.querySelectorAll === 'function') {
        filterBar.querySelectorAll('.btn-shift-filter').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset?.shiftFilter === shiftHistoryFilter);
        });
      }

      const shifts = allShiftsRev.filter((s) => {
        if (shiftHistoryFilter === 'HAS_VARIANCE') {
          return s.status === 'closed' && (Number(s.variance) || 0) !== 0;
        }
        if (shiftHistoryFilter === 'PENDING_REVIEW') {
          return getResolvedApprovalStatus(s) === 'pending_review';
        }
        return true;
      });

      if (!shifts.length) {
        const emptyMsg = allShiftsRev.length
          ? 'Tidak ada shift yang cocok dengan filter ini.'
          : `Belum ada riwayat shift kasir. Klik <strong>${uiIconHtml('unlock', { size: 13 })} Buka Shift</strong> di header untuk memulai shift pertama.`;
        shiftBody.innerHTML = `<tr><td colspan="11" class="empty-state">${emptyMsg}</td></tr>`;
      } else {
        shiftBody.innerHTML = shifts
          .map((s) => {
            const isOpen = s.status === 'open';
            const sum = computeShiftSummary(s);
            const actualCash = !isOpen && s.closingCashActual !== null && s.closingCashActual !== undefined ? Number(s.closingCashActual) : null;
            const variance = actualCash !== null ? actualCash - sum.expectedCash : 0;
            const approvalSt = getResolvedApprovalStatus(Object.assign({}, s, { variance }));
            const statusBadge = isOpen
              ? '<span class="badge badge-optimal">Aktif</span>'
              : '<span class="badge badge-neutral">Ditutup</span>';
            let varianceHtml = '<span class="muted">Menunggu tutup</span>';
            if (!isOpen && actualCash !== null) {
              if (variance === 0) {
                varianceHtml = '<span class="badge badge-optimal">Pas (Rp 0,00)</span>';
              } else if (variance > 0) {
                varianceHtml = `<span class="badge badge-reorder">+${formatRupiah(variance)} (Lebih)</span>`;
              } else {
                varianceHtml = `<span class="badge badge-critical">${formatRupiah(variance)} (Kurang)</span>`;
              }
            }
            let reviewBadgeHtml = '<span class="badge badge-info">Shift Berjalan</span>';
            if (!isOpen) {
              if (approvalSt === 'not_required') {
                reviewBadgeHtml = '<span class="badge badge-optimal">Pas / Balance</span>';
              } else if (approvalSt === 'pending_review') {
                reviewBadgeHtml = `<span class="badge badge-reorder">${uiIconHtml('clock', { size: 12 })} Menunggu Review</span>`;
              } else if (approvalSt === 'approved') {
                reviewBadgeHtml = `<span class="badge badge-optimal">${uiIconHtml('check-circle-2', { size: 12 })} Disetujui</span>`;
              } else if (approvalSt === 'rejected') {
                reviewBadgeHtml = `<span class="badge badge-critical">${uiIconHtml('x-circle', { size: 12 })} Ditolak / Klarifikasi</span>`;
              }
            }
            const reviewMetaHtml =
              !isOpen && (approvalSt === 'approved' || approvalSt === 'rejected') && (s.reviewedBy || s.reviewNote)
                ? `<div class="prod-sub">${s.reviewedBy ? `Oleh: ${escapeHtml(s.reviewedBy)}${s.reviewerRole ? ` (${s.reviewerRole === 'owner' ? 'Owner' : 'Admin'})` : ''}` : ''}${s.reviewedAt ? ` • ${escapeHtml(formatShiftDateTime(s.reviewedAt))}` : ''}</div>${s.reviewNote ? `<div class="prod-sub">Cat: ${escapeHtml(s.reviewNote)}</div>` : ''}`
                : !isOpen && approvalSt === 'pending_review' && !canApproveVariance
                  ? `<div class="prod-sub diff-neg ui-inline-row">${uiIconHtml('lock', { size: 12, cls: 'ui-icon-danger' })}<span>Persetujuan selisih khusus Admin / Owner</span></div>`
                  : '';

            const openBd = s.openingDenominationBreakdown || s.openingCashBreakdown || null;
            const closeBd = s.closingDenominationBreakdown || s.closingCashBreakdown || null;
            const openAmts = s.openingDenominationAmounts || null;
            const closeAmts = s.closingDenominationAmounts || null;
            const openVal = s.openingDenominationValidation || null;
            const closeVal = s.closingDenominationValidation || null;
            const formatDenomList = (bd, amts) => {
              if (amts && typeof amts === 'object') {
                const parts = Object.keys(amts)
                  .map((k) => {
                    const d = Number(k) || 0;
                    const a = Number(amts[k]) || 0;
                    const c = d > 0 ? Math.floor(a / d) : 0;
                    const isMismatch = d > 0 && a > 0 && Math.round((a % d) * 100) !== 0;
                    return { d, a, c, isMismatch };
                  })
                  .filter((x) => x.d > 0 && x.a > 0)
                  .sort((a, b) => b.d - a.d)
                  .map((x) =>
                    x.isMismatch
                      ? `${formatRupiah(x.a, { decimals: 2 })} pada ${formatRupiah(x.d, { decimals: 2 })} ${uiIconHtml('alert-triangle', { size: 12, cls: 'ui-icon-warn' })}`
                      : `${x.c} × ${formatRupiah(x.d, { decimals: 2 })}`
                  );
                if (parts.length) return parts.join(' &bull; ');
              }
              if (!bd || typeof bd !== 'object') return '';
              const parts = Object.keys(bd)
                .map((k) => ({ d: Number(k) || 0, c: Number(bd[k]) || 0 }))
                .filter((x) => x.d > 0 && x.c > 0)
                .sort((a, b) => b.d - a.d)
                .map((x) => `${x.c} × ${formatRupiah(x.d, { decimals: 2 })}`);
              return parts.join(' &bull; ');
            };
            const openBdText = formatDenomList(openBd, openAmts);
            const closeBdText = formatDenomList(closeBd, closeAmts);
            const hasAnyDenom = Boolean(openBdText || closeBdText || openVal || closeVal);
            const denomToggleBtn = hasAnyDenom
              ? `<button type="button" class="btn btn-sm btn-outline btn-toggle-shift-denom" data-id="${s.id}" title="Lihat detail rincian pecahan uang">${uiIconHtml('calculator', { size: 15 })}<span>Rincian</span>${openVal || closeVal ? ` ${uiIconHtml('alert-triangle', { size: 13, cls: 'ui-icon-warn' })}` : ''}</button>`
              : '';
            const reviewBtnHtml =
              !isOpen && variance !== 0
                ? canApproveVariance
                  ? approvalSt === 'pending_review'
                    ? `<button type="button" class="btn btn-sm btn-primary btn-review-shift" data-id="${s.id}">${uiIconHtml('scale', { size: 15 })}<span>Review</span></button>`
                    : `<button type="button" class="btn btn-sm btn-outline btn-review-shift" data-id="${s.id}" title="Ubah atau lihat review admin">${uiIconHtml('pencil', { size: 15 })}<span>Review</span></button>`
                  : `<button type="button" class="btn btn-sm btn-outline btn-review-shift" data-id="${s.id}" disabled title="Persetujuan selisih khusus Admin / Owner">${uiIconHtml('lock', { size: 15 })}<span>Review (Admin/Owner)</span></button>`
                : '';
            const actionHtml = isOpen
              ? `<div class="table-actions-group"><button type="button" class="btn btn-sm btn-outline btn-close-shift-row" data-id="${s.id}">${uiIconHtml('lock', { size: 15 })}<span>Tutup</span></button><button type="button" class="btn btn-sm btn-outline btn-icon-sm btn-print-shift" data-id="${s.id}" title="Cetak Rekap Sementara" aria-label="Cetak Rekap Sementara">${uiIconHtml('printer', { size: 15 })}</button>${denomToggleBtn}</div>`
              : `<div class="table-actions-group"><button type="button" class="btn btn-sm btn-outline btn-print-shift" data-id="${s.id}">${uiIconHtml('printer', { size: 15 })}<span>Rekap 58mm</span></button>${reviewBtnHtml}${denomToggleBtn}</div>`;
            const detailRowHtml = hasAnyDenom
              ? `
                <tr class="shift-denom-detail-row" id="shiftDetailRow_${s.id}" hidden>
                  <td colspan="11">
                    <div class="shift-denom-detail-box">
                      ${openBdText ? `<div><strong>Rincian Pecahan Modal Awal:</strong> ${openBdText}</div>` : ''}
                      ${openVal ? `<div class="diff-neg"><strong>Validasi Modal Awal:</strong> Pecahan non-kelipatan dikonfirmasi${openVal.note ? ` — ${escapeHtml(openVal.note)}` : ''}</div>` : ''}
                      ${closeBdText ? `<div><strong>Rincian Pecahan Kas Fisik:</strong> ${closeBdText}</div>` : ''}
                      ${closeVal ? `<div class="diff-neg"><strong>Validasi Kas Fisik:</strong> Pecahan non-kelipatan dikonfirmasi${closeVal.note ? ` — ${escapeHtml(closeVal.note)}` : ''}</div>` : ''}
                    </div>
                  </td>
                </tr>`
              : '';
            return `
              <tr>
                <td class="shift-col-no"><strong>${escapeHtml(s.shiftNo || s.id)}</strong><div class="shift-sub-badge">${statusBadge}</div></td>
                <td class="shift-col-cashier"><strong>${escapeHtml(s.cashierName || '-')}</strong></td>
                <td class="shift-col-time">
                  <div>Buka: ${escapeHtml(formatShiftDateTime(s.openedAt))}</div>
                  <div class="shift-cell-meta">Tutup: ${isOpen ? 'Masih berjalan' : escapeHtml(formatShiftDateTime(s.closedAt))}</div>
                </td>
                <td class="num shift-col-sales">
                  <strong>${sum.txCount} trx &bull; ${formatRupiah(sum.totalSales)}</strong>
                  <div class="shift-cell-meta">Tunai: ${formatRupiah(sum.cashSalesTotal)} | Non: ${formatRupiah(sum.nonCashSalesTotal)}</div>
                </td>
                <td class="num shift-col-money">
                  <strong>${formatRupiah(sum.openingCash)}</strong>
                  ${openBdText ? '<div class="shift-cell-meta">Ada rincian pecahan</div>' : ''}
                </td>
                <td class="num shift-col-money">
                  <strong>${formatRupiah(sum.expectedCash)}</strong>
                  ${sum.cashExpenseTotal > 0 ? `<div class="shift-cell-meta diff-neg">Keluar Laci: -${formatRupiah(sum.cashExpenseTotal)}</div>` : ''}
                </td>
                <td class="num shift-col-money">
                  ${actualCash !== null ? `<strong>${formatRupiah(actualCash)}</strong>` : '<span class="muted">-</span>'}
                  ${closeBdText ? '<div class="shift-cell-meta">Ada rincian pecahan</div>' : ''}
                </td>
                <td class="num shift-col-variance">${varianceHtml}</td>
                <td class="shift-col-review">${reviewBadgeHtml}${reviewMetaHtml}</td>
                <td class="shift-col-note">${escapeHtml(s.closeNote || '-')}</td>
                <td class="col-center col-actions-td shift-col-aksi">${actionHtml}</td>
              </tr>${detailRowHtml}`;
          })
          .join('');
      }
    }

    renderOpnameHistoryList();
    renderStockMovementsLog();
    renderAuditLogsTable();
  }

  function renderOpnameHistoryList() {
    const opContainer = document.getElementById('opnameHistoryContainer');
    if (!opContainer) return;
    const allOps = (state.opnameHistory || []).slice().reverse();
    const q = (document.getElementById('opnameHistSearch')?.value || '').trim().toLowerCase();
    const stFilter = document.getElementById('opnameHistStatusFilter')?.value || 'ALL';
    const dtFilter = (document.getElementById('opnameHistDateFilter')?.value || '').trim();

    const filtered = allOps.filter((op) => {
      if (!op) return false;
      const isMatchAll = Number(op.diffCount || 0) === 0;
      if (stFilter === 'MATCH' && !isMatchAll) return false;
      if (stFilter === 'DIFF' && isMatchAll) return false;
      if (dtFilter && String(op.date || '').slice(0, 10) !== dtFilter) return false;
      if (q && !`${op.date || ''} ${op.officer || ''} ${op.note || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const countEl = document.getElementById('opnameHistoryCountBadge');
    if (countEl) {
      countEl.textContent = filtered.length === allOps.length ? `${allOps.length} laporan` : `${filtered.length} dari ${allOps.length} laporan`;
    }

    if (!filtered.length) {
      opContainer.innerHTML = `<div class="empty-state">${allOps.length ? 'Tidak ada laporan stok opname yang cocok dengan filter.' : 'Belum ada laporan stok opname.'}</div>`;
      return;
    }

    const rowsHtml = filtered
      .map((op) => {
        const varCls = op.totalVarianceValue < 0 ? 'diff-neg' : op.totalVarianceValue > 0 ? 'diff-pos' : 'diff-zero';
        const countedNum = op.counted !== undefined ? Number(op.counted) : Array.isArray(op.items) ? op.items.length : 0;
        const matchedNum = op.matchedCount !== undefined ? Number(op.matchedCount) : Math.max(0, countedNum - Number(op.diffCount || 0));
        const diffNum = Number(op.diffCount || 0);
        const statusBadge =
          diffNum === 0
            ? `<span class="badge badge-optimal">${uiIconHtml('check', { size: 13 })}<span>Semua Cocok</span></span>`
            : `<span class="badge badge-reorder">${uiIconHtml('alert-triangle', { size: 13 })}<span>${diffNum} SKU Selisih</span></span>`;
        const stockSyncNote = op.stockUpdated === false ? 'Tanpa ubah stok sistem' : 'Stok sistem disinkronkan';
        return `
          <tr>
            <td class="oph-col-date">
              <strong>Opname ${escapeHtml(op.date || '-')}</strong>
              <div class="shift-cell-meta">${escapeHtml(op.note || 'Stok Opname')} &bull; ${escapeHtml(stockSyncNote)}</div>
            </td>
            <td class="oph-col-officer">
              <strong>${escapeHtml(op.officer || '-')}</strong>
              ${op.officerRole ? `<div class="shift-cell-meta">${escapeHtml(op.officerRole)}</div>` : ''}
            </td>
            <td class="oph-col-sku">
              <strong>${countedNum} SKU terhitung</strong>
              <div class="shift-cell-meta">${matchedNum} cocok${diffNum > 0 ? ` &bull; ${diffNum} selisih` : ''}</div>
            </td>
            <td class="num oph-col-val">
              <strong class="${varCls}">${formatRupiah(op.totalVarianceValue)}</strong>
            </td>
            <td class="col-center oph-col-status">${statusBadge}</td>
            <td class="col-center col-actions-td is-compact-actions oph-col-aksi">
              <div class="table-actions-group">
                <button type="button" class="btn btn-sm btn-outline btn-view-opname" data-id="${op.id}">${uiIconHtml('printer', { size: 15 })}<span>Lihat / Cetak</span></button>
              </div>
            </td>
          </tr>`;
      })
      .join('');

    opContainer.innerHTML = `
      <div class="table-responsive shift-table-wrap">
        <table class="data-table opname-history-table">
          <thead>
            <tr>
              <th class="oph-col-date">Tanggal &amp; Catatan Sesi</th>
              <th class="oph-col-officer">Petugas</th>
              <th class="oph-col-sku">Ringkasan SKU</th>
              <th class="num oph-col-val">Selisih Nilai</th>
              <th class="col-center oph-col-status">Status</th>
              <th class="col-center col-actions-th oph-col-aksi">Aksi</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>`;
  }

  function renderStockMovementsLog() {
    const mvBody = document.getElementById('stockMovementsBody');
    if (!mvBody) return;
    const allMoves = (state.movements || []).slice().reverse();
    const q = (document.getElementById('stockMoveSearch')?.value || '').trim().toLowerCase();
    const typeFilter = document.getElementById('stockMoveTypeFilter')?.value || 'ALL';
    const dateFrom = (document.getElementById('stockMoveDateFrom')?.value || '').trim();
    const dateTo = (document.getElementById('stockMoveDateTo')?.value || '').trim();

    const filtered = allMoves.filter((mv) => {
      if (!mv) return false;
      const t = String(mv.type || '').toUpperCase();
      if (typeFilter === 'SALE' && t !== 'SALE') return false;
      if (typeFilter === 'INBOUND' && t !== 'PURCHASE' && t !== 'PO_RECEIVE') return false;
      if (typeFilter === 'OPNAME' && t !== 'OPNAME') return false;
      if (typeFilter === 'REPACK' && t !== 'REPACK_IN' && t !== 'REPACK_OUT') return false;
      if (typeFilter === 'OUTBOUND' && !['DAMAGED', 'EXPIRED', 'INTERNAL', 'PO_CREATE'].includes(t)) return false;

      const mvIso = toLocalIsoDate(mv.timestamp);
      if (dateFrom && mvIso && mvIso < dateFrom) return false;
      if (dateTo && mvIso && mvIso > dateTo) return false;

      if (q) {
        const prod = (state.products || []).find((p) => p.id === mv.productId);
        const hay = `${prod?.sku || ''} ${mv.productName || ''} ${mv.batchCode || ''} ${mv.refNo || ''} ${mv.createdBy || ''} ${mv.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const countEl = document.getElementById('stockMoveCountMeta');
    if (countEl) {
      const shown = Math.min(filtered.length, 80);
      countEl.textContent = filtered.length === allMoves.length
        ? `${shown} dari ${allMoves.length} mutasi terbaru`
        : `${shown} dari ${filtered.length} cocok (${allMoves.length} total)`;
    }

    const recentMoves = filtered.slice(0, 80);
    if (!recentMoves.length) {
      mvBody.innerHTML = `<tr><td colspan="7" class="empty-state">${allMoves.length ? 'Tidak ada log mutasi yang cocok dengan filter ini.' : 'Belum ada log pergerakan stok.'}</td></tr>`;
      return;
    }

    const canViewMargin = hasPermission('pos_view_margin');
    const typeLabel = {
      SALE: '<span class="badge badge-info">Penjualan</span>',
      DAMAGED: '<span class="badge badge-critical">Rusak</span>',
      EXPIRED: '<span class="badge badge-critical">Expired</span>',
      INTERNAL: '<span class="badge badge-neutral">Internal</span>',
      OPNAME: '<span class="badge badge-reorder">Opname</span>',
      PO_CREATE: '<span class="badge badge-neutral">Buat PO</span>',
      PO_RECEIVE: '<span class="badge badge-optimal">Terima PO</span>',
      PURCHASE: '<span class="badge badge-optimal">Pembelian</span>',
      REPACK_OUT: '<span class="badge badge-reorder">Repack Buka</span>',
      REPACK_IN: '<span class="badge badge-optimal">Repack Hasil</span>',
    };

    mvBody.innerHTML = recentMoves
      .map((mv) => {
        const prod = (state.products || []).find((p) => p.id === mv.productId);
        const baseUnit = String(prod?.unit || 'Pcs').toUpperCase();
        const skuTag = prod?.sku ? `<span class="muted">${escapeHtml(prod.sku)}</span> &bull; ` : '';
        const timeStr = new Date(mv.timestamp).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
        const deltaNum = Number(mv.delta) || 0;
        const sign = deltaNum > 0 ? '+' : deltaNum < 0 ? '-' : '';
        const cls = deltaNum > 0 ? 'diff-pos' : deltaNum < 0 ? 'diff-neg' : 'muted';
        const txUnit = String(mv.unitName || baseUnit).toUpperCase();
        const conv = Math.max(0.001, Number(mv.conversionQty) || 1);
        const isMultiUnit = txUnit !== baseUnit || Math.abs(conv - 1) > 0.001;
        const txQtyVal = mv.txQty !== undefined ? Number(mv.txQty) : Math.abs(deltaNum);
        const deltaHtml = isMultiUnit && mv.txQty !== undefined
          ? `<strong class="${cls}">${sign}${formatQty(txQtyVal)} ${escapeHtml(txUnit)}</strong><div class="shift-cell-meta">(= ${sign}${formatQty(Math.abs(deltaNum))} ${escapeHtml(baseUnit)})</div>`
          : `<strong class="${cls}">${sign}${formatQty(Math.abs(deltaNum))} ${escapeHtml(baseUnit)}</strong>`;

        const hppRaw = mv.txBasePrice !== null && mv.txBasePrice !== undefined ? mv.txBasePrice : mv.afterHpp;
        const hppHtml = canViewMargin
          ? hppRaw !== null && hppRaw !== undefined
            ? `<strong>${formatRupiah(hppRaw)}</strong><div class="shift-cell-meta">/${escapeHtml(baseUnit)}${mv.hppMethod ? ` (${escapeHtml(mv.hppMethod)})` : ''}</div>`
            : '<span class="muted">-</span>'
          : `<span class="rjab-masked-value">${uiIconHtml('lock', { size: 13, cls: 'ui-icon-muted' })} Terbatas</span>`;

        return `
          <tr>
            <td class="smv-col-time">${escapeHtml(timeStr)}</td>
            <td class="smv-col-type">${typeLabel[mv.type] || escapeHtml(mv.type)}<div class="shift-cell-meta">${escapeHtml(mv.refNo || '-')}</div></td>
            <td class="smv-col-prod"><div class="prod-title">${escapeHtml(mv.productName)}</div><div class="shift-cell-meta">${skuTag}Batch: ${escapeHtml(mv.batchCode || '-')}</div></td>
            <td class="num smv-col-delta">${deltaHtml}</td>
            <td class="num smv-col-after"><strong>${formatQty(mv.afterStock)} ${escapeHtml(baseUnit)}</strong></td>
            <td class="num smv-col-hpp">${hppHtml}</td>
            <td class="smv-col-note"><strong>${escapeHtml(mv.createdBy || '-')}</strong>${mv.createdByRole ? ` <span class="badge badge-neutral">${escapeHtml(mv.createdByRole)}</span>` : ''}<div class="shift-cell-meta">${escapeHtml(mv.note || '-')}</div></td>
          </tr>`;
      })
      .join('');
  }

  function renderAuditLogsTable() {
    const tbody = document.getElementById('auditLogsTableBody');
    if (!tbody) return;
    const allLogs = (state.auditLogs || []).slice().reverse();
    const q = (document.getElementById('auditSearchInput')?.value || '').trim().toLowerCase();
    const roleFilter = document.getElementById('auditRoleFilter')?.value || 'ALL';
    const modFilter = document.getElementById('auditModuleFilter')?.value || 'ALL';

    const filtered = allLogs.filter((l) => {
      if (!l) return false;
      if (roleFilter !== 'ALL' && l.actorRole !== roleFilter) return false;
      if (modFilter !== 'ALL' && l.module !== modFilter) return false;
      if (
        q &&
        !`${l.actorName} ${l.actorUsername || ''} ${l.actorRole} ${l.actorJabatan || ''} ${l.module} ${l.action} ${l.reason || ''} ${l.shiftNo || ''} ${l.refNo || ''} ${l.summary || ''} ${l.authorizedByName || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });

    const countEl = document.getElementById('auditCountMeta');
    if (countEl) {
      countEl.textContent = filtered.length === allLogs.length ? `${allLogs.length} log tercatat` : `${filtered.length} dari ${allLogs.length} log`;
    }

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Belum ada log aktivitas pengguna yang cocok.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .slice(0, 120)
      .map((l) => {
        const timeStr = new Date(l.timestamp).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
        const roleCls = getCashierRoleBadgeClass(l.actorRole);
        const reasonBadgeHtml = l.reason
          ? `<span class="audit-reason-badge">${escapeHtml(l.reason)}</span>`
          : '';
        const shiftMetaHtml = l.shiftNo
          ? `<div class="prod-sub">Shift Aktif: <strong>${escapeHtml(l.shiftNo)}</strong>${l.shiftType ? ` (${escapeHtml(l.shiftType)})` : ''}</div>`
          : '';
        const authHtml = l.authorizedByName
          ? `<div class="prod-sub ui-inline-row">${uiIconHtml('shield', { size: 12, cls: 'ui-icon-muted' })}<span>Otorisasi: <strong>${escapeHtml(l.authorizedByName)}</strong> (${escapeHtml(l.authorizedByRole || 'Admin')})</span></div>`
          : '';
        return `
          <tr>
            <td class="tabular-nums" style="white-space:nowrap;">${escapeHtml(timeStr)}</td>
            <td>
              <strong>${escapeHtml(l.actorName)}</strong>
              ${l.actorUsername ? `<div class="prod-sub">@${escapeHtml(l.actorUsername)}</div>` : ''}
            </td>
            <td>
              <span class="badge ${roleCls}">${escapeHtml(l.actorRole)}</span>
              <div class="prod-sub">${escapeHtml(l.actorJabatan || '-')}</div>
            </td>
            <td>
              <span class="badge badge-neutral">${escapeHtml(l.module)}</span>
              <div class="prod-sub">${escapeHtml(l.action)}${reasonBadgeHtml}</div>
            </td>
            <td>
              ${l.refNo ? `<strong>${escapeHtml(l.refNo)}</strong> &bull; ` : ''}${escapeHtml(l.summary || '-')}
              ${shiftMetaHtml}
              ${authHtml}
            </td>
          </tr>`;
      })
      .join('');
  }

  // ==================== TAB 8B: LAPORAN KEUANGAN & BEBAN OPERASIONAL ====================
  function toLocalIsoDate(val) {
    if (!val) return '';
    const raw = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function shiftIsoDateDays(baseIso, deltaDays) {
    const clean = /^\d{4}-\d{2}-\d{2}$/.test(String(baseIso || '')) ? baseIso : Store.todayIso();
    const d = new Date(clean + 'T00:00:00');
    d.setDate(d.getDate() + deltaDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function resolveFinanceDateRange() {
    const today = Store.todayIso();
    if (financePeriodMode === 'TODAY') {
      return { mode: 'TODAY', from: today, to: today, label: `Hari Ini (${today})` };
    }
    if (financePeriodMode === 'WEEK') {
      const from = shiftIsoDateDays(today, -6);
      return { mode: 'WEEK', from, to: today, label: `7 Hari Terakhir (${from} s/d ${today})` };
    }
    if (financePeriodMode === 'CUSTOM') {
      let from = financeDateFrom || today.slice(0, 7) + '-01';
      let to = financeDateTo || today;
      if (from && to && from > to) {
        const tmp = from;
        from = to;
        to = tmp;
      }
      return { mode: 'CUSTOM', from, to, label: `Kustom (${from} s/d ${to})` };
    }
    const monthStart = today.slice(0, 7) + '-01';
    const [yStr, mStr] = today.split('-');
    const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
    const monthEnd = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;
    return { mode: 'MONTH', from: monthStart, to: monthEnd, label: `Bulan Ini (${monthStart} s/d ${monthEnd})` };
  }

  function getExpenseCategoriesList() {
    if (typeof Store.normalizeExpenseCategories === 'function') {
      state.expenseCategories = Store.normalizeExpenseCategories(state.expenseCategories, state.expenses);
      return state.expenseCategories;
    }
    return ['Listrik & Air', 'Plastik & Kemasan', 'Gaji Karyawan', 'Transportasi/Bensin', 'Sewa', 'Lain-lain'];
  }

  function computeRealtimeInventoryValuation() {
    let totalValue = 0;
    let totalUnits = 0;
    let activeSkuCount = 0;
    (state.products || []).forEach((p) => {
      const stock = Math.max(0, Number(p?.stock) || 0);
      if (stock <= 0) return;
      activeSkuCount += 1;
      totalUnits += stock;

      const batches = (state.productBatches || []).filter((b) => b && b.productId === p.id && (Number(b.remainingQty) || 0) > 0);
      let coveredQty = 0;
      let prodVal = 0;
      batches.forEach((b) => {
        if (coveredQty >= stock) return;
        const avail = Math.max(0, Number(b.remainingQty) || 0);
        const take = Math.min(avail, stock - coveredQty);
        const unitCost = Math.max(0, Number(b.unitCost ?? b.buyPrice) || 0);
        prodVal += take * unitCost;
        coveredQty += take;
      });
      if (coveredQty < stock) {
        prodVal += (stock - coveredQty) * Math.max(0, Number(p.costPrice) || 0);
      }
      totalValue += prodVal;
    });
    return {
      totalValue: Planner.roundCurrency(totalValue),
      totalUnits: Store.roundQty(totalUnits),
      activeSkuCount,
    };
  }

  function updateExpenseShiftNotice() {
    const fundingSel = document.getElementById('expenseFundingSelect');
    const noticeEl = document.getElementById('expenseShiftNotice');
    if (!fundingSel || !noticeEl) return;
    if (fundingSel.value !== 'POS_DRAWER') {
      noticeEl.hidden = true;
      noticeEl.textContent = '';
      return;
    }
    const activeShift = getActiveShift();
    noticeEl.hidden = false;
    if (activeShift) {
      const sum = computeShiftSummary(activeShift);
      const txt = `Shift aktif: ${activeShift.cashierName} (${activeShift.shiftNo || activeShift.id}) • Estimasi kas laci saat ini: ${formatRupiah(sum.expectedCash)} (otomatis terpotong setelah disimpan).`;
      noticeEl.className = 'shift-meta-notice';
      noticeEl.textContent = txt;
      noticeEl.innerHTML = `${uiIconHtml('check-circle-2', { size: 14, cls: 'ui-icon-success' })}<span>Shift aktif: <strong>${escapeHtml(activeShift.cashierName)}</strong> (${escapeHtml(activeShift.shiftNo || activeShift.id)}) &bull; Estimasi kas laci saat ini: <strong class="tabular-nums">${formatRupiah(sum.expectedCash)}</strong> (otomatis terpotong setelah disimpan).</span>`;
    } else {
      const txt = 'Belum ada shift kasir aktif. Pengeluaran tetap dicatat sebagai sumber Kas Laci POS tanpa memotong shift aktif.';
      noticeEl.className = 'shift-meta-notice';
      noticeEl.textContent = txt;
      noticeEl.innerHTML = `${uiIconHtml('alert-triangle', { size: 14, cls: 'ui-icon-warn' })}<span>Belum ada shift kasir aktif. Pengeluaran tetap dicatat sebagai sumber <strong>Kas Laci POS</strong> tanpa memotong shift aktif.</span>`;
    }
  }

  function populateExpenseCategoryControls(selectedCat = '') {
    const cats = getExpenseCategoriesList();
    const modalSel = document.getElementById('expenseCategorySelect');
    if (modalSel) {
      const prev = selectedCat || modalSel.value || cats[0] || 'Lain-lain';
      modalSel.innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      if (cats.includes(prev)) modalSel.value = prev;
      else if (cats.length) modalSel.value = cats[0];
    }
    const filterSel = document.getElementById('finExpenseCategoryFilter');
    if (filterSel) {
      filterSel.innerHTML =
        '<option value="ALL">Semua Kategori Beban</option>' +
        cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      filterSel.value = financeCategoryFilter === 'ALL' || cats.includes(financeCategoryFilter) ? financeCategoryFilter : 'ALL';
      financeCategoryFilter = filterSel.value;
    }
  }

  function openExpenseModal(expenseId = null) {
    const modal = document.getElementById('expenseModal');
    const form = document.getElementById('expenseForm');
    if (!modal || !form) return;
    const isEdit = Boolean(expenseId);
    if (isEdit && !isAdminOrOwnerRole()) {
      showToast('Edit pengeluaran hanya diizinkan pada mode Admin atau Owner.', 'warning');
      return;
    }
    const existing = isEdit ? (state.expenses || []).find((x) => x.id === expenseId) : null;
    if (isEdit && !existing) return;

    form.reset();
    document.getElementById('expenseId').value = existing ? existing.id : '';
    const expModalTitle = document.getElementById('expenseModalTitle');
    if (expModalTitle) {
      const t = existing ? 'Edit Pengeluaran Operasional' : 'Catat Pengeluaran Operasional';
      expModalTitle.textContent = t;
      expModalTitle.innerHTML = `${uiIconHtml(existing ? 'pencil' : 'plus', { size: 17, cls: 'ui-icon-muted' })}<span>${escapeHtml(t)}</span>`;
    }
    document.getElementById('expenseDateInput').value = existing?.date || Store.todayIso();
    document.getElementById('expenseAmountInput').value = existing ? formatRupiahInput(existing.amount) : '';
    document.getElementById('expenseFundingSelect').value = existing?.fundingSource || 'STORE_OWNER';
    document.getElementById('expenseNoteInput').value = existing?.note || '';

    const newCatRow = document.getElementById('expenseNewCatRow');
    const newCatIn = document.getElementById('expenseNewCatInput');
    if (newCatRow) newCatRow.hidden = true;
    if (newCatIn) newCatIn.value = '';

    populateExpenseCategoryControls(existing?.category || '');
    updateExpenseShiftNotice();
    openModal('expenseModal');
  }

  function renderFinance() {
    const kpiContainer = document.getElementById('financeKpis');
    if (!kpiContainer) return;

    const range = resolveFinanceDateRange();
    const fromInput = document.getElementById('finDateFrom');
    const toInput = document.getElementById('finDateTo');
    if (fromInput && fromInput.value !== range.from) fromInput.value = range.from;
    if (toInput && toInput.value !== range.to) toInput.value = range.to;
    financeDateFrom = range.from;
    financeDateTo = range.to;

    const labelEl = document.getElementById('finActivePeriodLabel');
    if (labelEl) labelEl.textContent = range.label;

    const periodBar = document.getElementById('finPeriodBar');
    if (periodBar && typeof periodBar.querySelectorAll === 'function') {
      periodBar.querySelectorAll('.btn-fin-period').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset?.finPeriod === range.mode);
      });
    }

    populateExpenseCategoryControls();

    const inPeriod = (dateStr) => {
      const d = toLocalIsoDate(dateStr);
      if (!d) return false;
      if (range.from && d < range.from) return false;
      if (range.to && d > range.to) return false;
      return true;
    };

    const periodTxs = (state.transactions || []).filter((t) => t && t.status !== 'VOID' && inPeriod(t.timestamp));
    let totalSales = 0;
    let cashSales = 0;
    let nonCashSales = 0;
    let outstandingPeriodCredit = 0;
    let totalHpp = 0;
    let totalSoldItems = 0;

    periodTxs.forEach((t) => {
      const grand = Number(t.grandTotal) || 0;
      totalSales += grand;
      const method = String(t.paymentMethod || 'TUNAI').trim().toUpperCase();
      const isCredit = Boolean(t.isCredit) || method === 'TEMPO';
      if (isCredit) {
        const dp = Math.max(0, Number(t.downPaymentAmount) || 0);
        if (dp > 0) {
          const dpMethod = String(t.downPaymentMethod || 'TUNAI').trim().toUpperCase();
          if (dpMethod === 'TUNAI' || dpMethod === 'CASH') cashSales += dp;
          else nonCashSales += dp;
        }
        outstandingPeriodCredit += Math.max(0, Number(t.remainingBalance) || 0);
      } else if (method === 'TUNAI' || method === 'CASH') {
        cashSales += grand;
      } else {
        nonCashSales += grand;
      }
      (t.items || []).forEach((it) => {
        totalSoldItems += 1;
        totalHpp += it.totalCost !== undefined ? Number(it.totalCost) || 0 : (Number(it.costSnapshot) || 0) * (Number(it.qty) || 0);
      });
    });

    (state.transactions || []).forEach((t) => {
      if (!t || t.status === 'VOID' || !Array.isArray(t.settlementLogs)) return;
      t.settlementLogs.forEach((log) => {
        if (!log || !inPeriod(log.date || log.paidAt)) return;
        const payments = Array.isArray(log.payments) && log.payments.length
          ? log.payments
          : [{ method: 'TUNAI', amount: Number(log.amount) || 0 }];
        payments.forEach((p) => {
          const amt = Math.max(0, Number(p?.amount) || 0);
          if (amt <= 0) return;
          const m = String(p?.method || 'TUNAI').trim().toUpperCase();
          if (m === 'TUNAI' || m === 'CASH') cashSales += amt;
          else nonCashSales += amt;
        });
      });
    });

    totalSales = Planner.roundCurrency(totalSales);
    cashSales = Planner.roundCurrency(cashSales);
    nonCashSales = Planner.roundCurrency(nonCashSales);
    outstandingPeriodCredit = Planner.roundCurrency(outstandingPeriodCredit);
    totalHpp = Planner.roundCurrency(totalHpp);

    const grossProfit = Planner.roundCurrency(totalSales - totalHpp);
    const grossMarginPct = totalSales > 0 ? (grossProfit / totalSales) * 100 : 0;

    const periodExpenses = (state.expenses || []).filter((e) => e && inPeriod(e.date));
    let totalExpenses = 0;
    let posDrawerExpenses = 0;
    let storeOwnerExpenses = 0;
    periodExpenses.forEach((ex) => {
      const amt = Math.max(0, Number(ex.amount) || 0);
      totalExpenses += amt;
      if (ex.fundingSource === 'POS_DRAWER') posDrawerExpenses += amt;
      else storeOwnerExpenses += amt;
    });
    totalExpenses = Planner.roundCurrency(totalExpenses);
    posDrawerExpenses = Planner.roundCurrency(posDrawerExpenses);
    storeOwnerExpenses = Planner.roundCurrency(storeOwnerExpenses);

    const netProfit = Planner.roundCurrency(grossProfit - totalExpenses);
    const invVal = computeRealtimeInventoryValuation();

    kpiContainer.innerHTML = `
      <div class="kpi-card info">
        <div class="kpi-label">Nilai Persediaan Barang (Real-time)</div>
        <div class="kpi-value tabular-nums">${formatRupiah(invVal.totalValue)}</div>
        <div class="kpi-sub tabular-nums">${invVal.activeSkuCount} SKU tersedia &bull; ${formatQty(invVal.totalUnits)} unit modal HPP</div>
      </div>
      <div class="kpi-card success">
        <div class="kpi-label">Total Penjualan (Omzet / Uang Masuk)</div>
        <div class="kpi-value tabular-nums">${formatRupiah(totalSales)}</div>
        <div class="kpi-sub tabular-nums">Tunai: ${formatRupiah(cashSales)} &bull; Non-Tunai: ${formatRupiah(nonCashSales)}${outstandingPeriodCredit > 0 ? ` &bull; Piutang: ${formatRupiah(outstandingPeriodCredit)}` : ''}</div>
      </div>
      <div class="kpi-card warning">
        <div class="kpi-label">Total HPP (Modal Barang Terjual)</div>
        <div class="kpi-value tabular-nums">${formatRupiah(totalHpp)}</div>
        <div class="kpi-sub tabular-nums">${periodTxs.length} transaksi &bull; ${totalSoldItems} item terjual</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Laba Kotor (Gross Profit)</div>
        <div class="kpi-value tabular-nums">${formatRupiah(grossProfit)}</div>
        <div class="kpi-sub tabular-nums">Margin kotor: ${formatNumber(grossMarginPct, 1)}% (Penjualan &minus; HPP)</div>
      </div>
      <div class="kpi-card danger">
        <div class="kpi-label">Total Beban / Pengeluaran Operasional</div>
        <div class="kpi-value tabular-nums">${formatRupiah(totalExpenses)}</div>
        <div class="kpi-sub tabular-nums">Laci POS: ${formatRupiah(posDrawerExpenses)} &bull; Kas Toko: ${formatRupiah(storeOwnerExpenses)}</div>
      </div>
      <div class="kpi-card ${netProfit >= 0 ? 'success is-profit' : 'danger is-loss'}">
        <div class="kpi-label">Laba Bersih (Net Profit)</div>
        <div class="kpi-value tabular-nums">${formatRupiah(netProfit)}</div>
        <div class="kpi-sub tabular-nums">${netProfit >= 0 ? 'Status: Untung Bersih' : 'Status: Rugi Bersih'} (Laba Kotor &minus; Beban)</div>
      </div>
    `;

    const canManageExpenses = hasPermission('fin_manage_expenses');
    const roleLabel = Store.fromAppRole(getActiveUserRole());
    const roleNotice = document.getElementById('expenseRoleNotice');
    if (roleNotice) {
      if (canManageExpenses) {
        const txt = `Mode ${roleLabel} Aktif — Dapat mengedit atau menghapus catatan pengeluaran.`;
        roleNotice.className = 'shift-role-notice is-unlocked';
        roleNotice.textContent = txt;
        roleNotice.innerHTML = `${uiIconHtml('unlock', { size: 15, cls: 'ui-icon-success' })}<span>${escapeHtml(txt)}</span>`;
      } else {
        const txt = 'Edit & Hapus pengeluaran khusus Admin / Owner (Mode saat ini: Kasir).';
        roleNotice.className = 'shift-role-notice is-locked';
        roleNotice.textContent = txt;
        roleNotice.innerHTML = `${uiIconHtml('lock', { size: 15 })}<span>${escapeHtml(txt)}</span>`;
      }
    }

    const filteredExpenses = periodExpenses
      .filter((ex) => financeCategoryFilter === 'ALL' || ex.category === financeCategoryFilter)
      .slice()
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const listMeta = document.getElementById('finExpenseListMeta');
    if (listMeta) {
      listMeta.textContent = `${filteredExpenses.length} catatan pengeluaran pada periode terpilih`;
    }

    const expTbody = document.getElementById('expenseTableBody');
    if (expTbody) {
      if (!filteredExpenses.length) {
        expTbody.innerHTML = '<tr><td colspan="7" class="empty-state">Belum ada catatan pengeluaran operasional pada periode ini.</td></tr>';
      } else {
        expTbody.innerHTML = filteredExpenses
          .map((ex) => {
            const fundBadge =
              ex.fundingSource === 'POS_DRAWER'
                ? `<span class="badge badge-reorder">Kas Laci POS</span>${ex.shiftNo ? `<div class="prod-sub">${escapeHtml(ex.shiftNo)}</div>` : ''}`
                : '<span class="badge badge-neutral">Kas Toko / Owner</span>';
            const userInfo = `<strong>${escapeHtml(ex.createdBy || '-')}</strong>${ex.updatedBy ? `<div class="prod-sub">Ubah: ${escapeHtml(ex.updatedBy)}</div>` : ''}`;
            const actionsHtml = canManageExpenses
              ? `<div class="table-actions-group"><button type="button" class="btn btn-sm btn-outline btn-icon-sm btn-edit-expense" data-id="${ex.id}" title="Edit pengeluaran" aria-label="Edit pengeluaran">${uiIconHtml('pencil', { size: 15 })}</button><button type="button" class="btn btn-sm btn-danger-outline btn-icon-sm btn-del-expense" data-id="${ex.id}" title="Hapus pengeluaran" aria-label="Hapus pengeluaran">${uiIconHtml('trash-2', { size: 15 })}</button></div>`
              : `<div class="table-actions-group"><button type="button" class="btn btn-sm btn-outline btn-icon-sm btn-edit-expense" disabled title="Khusus Admin / Owner" aria-label="Khusus Admin / Owner">${uiIconHtml('lock', { size: 15 })}</button></div>`;
            return `
              <tr>
                <td class="tabular-nums">${escapeHtml(ex.date)}</td>
                <td><span class="badge badge-compact badge-info">${escapeHtml(ex.category)}</span></td>
                <td>${escapeHtml(ex.note || '-')}</td>
                <td>${fundBadge}</td>
                <td class="num tabular-nums"><strong>${formatRupiah(ex.amount)}</strong></td>
                <td>${userInfo}</td>
                <td class="col-center col-actions-td is-compact-actions">${actionsHtml}</td>
              </tr>`;
          })
          .join('');
      }
    }

    const catSumEl = document.getElementById('expenseCategorySummaryBody');
    if (catSumEl) {
      if (!periodExpenses.length) {
        catSumEl.innerHTML = '<div class="empty-state">Belum ada beban operasional pada periode terpilih.</div>';
      } else {
        const grouped = {};
        periodExpenses.forEach((ex) => {
          const cat = ex.category || 'Lain-lain';
          if (!grouped[cat]) grouped[cat] = { category: cat, count: 0, total: 0 };
          grouped[cat].count += 1;
          grouped[cat].total += Math.max(0, Number(ex.amount) || 0);
        });
        const rows = Object.values(grouped).sort((a, b) => b.total - a.total);
        const maxCat = Math.max(1, ...rows.map((r) => r.total));
        catSumEl.innerHTML =
          rows
            .map((r) => {
              const sharePct = totalExpenses > 0 ? (r.total / totalExpenses) * 100 : 0;
              const barPct = (r.total / maxCat) * 100;
              return `
                <div class="finance-cat-row">
                  <div class="finance-cat-head">
                    <span><strong>${escapeHtml(r.category)}</strong> <span class="muted">(${r.count}x)</span></span>
                    <span class="tabular-nums"><strong>${formatRupiah(r.total)}</strong> <span class="muted">(${formatNumber(sharePct, 1)}%)</span></span>
                  </div>
                  <div class="finance-cat-track">
                    <div class="finance-cat-fill" style="width:${barPct.toFixed(1)}%"></div>
                  </div>
                </div>`;
            })
            .join('') +
          `<div class="pos-summary-row" style="border-top:1px solid var(--border);padding-top:0.55rem;margin-top:0.25rem;font-weight:700;">
            <span>Total Beban Periode</span>
            <span class="tabular-nums">${formatRupiah(totalExpenses)}</span>
          </div>`;
      }
    }
  }

  // ==================== TAB 7B: DAFTAR PIUTANG & PELUNASAN MULTI-METODE ====================
  function getCreditTransactionsList() {
    return (state.transactions || []).filter(
      (t) => t && t.status !== 'VOID' && (t.isCredit || String(t.paymentMethod || '').toUpperCase() === 'TEMPO')
    );
  }

  function renderReceivables() {
    const tbody = document.getElementById('receivablesTableBody');
    const kpiEl = document.getElementById('receivablesKpis');
    if (!tbody || !kpiEl) return;

    const allCredit = getCreditTransactionsList().slice().reverse();
    const todayStr = Store.todayIso();
    let activeCount = 0;
    let totalOutstanding = 0;
    let overdueCount = 0;
    let overdueTotal = 0;
    let totalCollected = 0;

    allCredit.forEach((tx) => {
      const grand = Math.max(0, Number(tx.grandTotal) || 0);
      const paid = tx.paidTotal !== undefined ? Math.max(0, Number(tx.paidTotal) || 0) : Math.max(0, Number(tx.downPaymentAmount) || 0);
      const rem = tx.remainingBalance !== undefined ? Math.max(0, Number(tx.remainingBalance) || 0) : Math.max(0, grand - paid);
      totalCollected += paid;
      if (rem > 0.005) {
        activeCount += 1;
        totalOutstanding += rem;
        if (tx.dueDate && String(tx.dueDate) < todayStr) {
          overdueCount += 1;
          overdueTotal += rem;
        }
      }
    });

    const alertEl = document.getElementById('receivablesOverdueAlert');
    if (alertEl) {
      if (overdueCount > 0) {
        alertEl.hidden = false;
        alertEl.innerHTML = `
          <span class="ui-inline-row">${uiIconHtml('alert-triangle', { size: 15, cls: 'ui-icon-danger' })}<span><strong>Peringatan Jatuh Tempo:</strong> Terdapat <strong>${overdueCount} nota tempo</strong> melewati tanggal jatuh tempo (Total sisa: <strong class="tabular-nums">${formatRupiah(overdueTotal)}</strong>).</span></span>
          <button type="button" class="btn btn-sm btn-danger btn-rec-show-overdue">Lihat Jatuh Tempo</button>
        `;
      } else {
        alertEl.hidden = true;
        alertEl.innerHTML = '';
      }
    }

    const overdueBadge = document.getElementById('recOverdueBadge');
    if (overdueBadge) {
      overdueBadge.textContent = String(overdueCount);
      overdueBadge.hidden = overdueCount === 0;
    }

    const filterBar = document.getElementById('recStatusFilterBar');
    if (filterBar && typeof filterBar.querySelectorAll === 'function') {
      filterBar.querySelectorAll('.btn-rec-filter').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset?.recFilter === receivablesStatusFilter);
      });
    }

    kpiEl.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Nota Tempo Belum Lunas</div>
        <div class="kpi-value tabular-nums">${activeCount}</div>
        <div class="kpi-sub tabular-nums">Dari total ${allCredit.length} nota tempo</div>
      </div>
      <div class="kpi-card warning">
        <div class="kpi-label">Total Sisa Piutang Berjalan</div>
        <div class="kpi-value tabular-nums">${formatRupiah(totalOutstanding)}</div>
        <div class="kpi-sub">Menunggu pelunasan pelanggan/reseller</div>
      </div>
      <div class="kpi-card danger">
        <div class="kpi-label">Piutang Jatuh Tempo Terlewati</div>
        <div class="kpi-value tabular-nums">${formatRupiah(overdueTotal)}</div>
        <div class="kpi-sub tabular-nums">${overdueCount} nota melewati jatuh tempo</div>
      </div>
      <div class="kpi-card success">
        <div class="kpi-label">Sudah Dibayar (DP + Pelunasan)</div>
        <div class="kpi-value tabular-nums">${formatRupiah(totalCollected)}</div>
        <div class="kpi-sub">Total dana masuk dari transaksi tempo</div>
      </div>
    `;

    const q = String(document.getElementById('receivablesSearch')?.value || '').trim().toLowerCase();
    const filtered = allCredit.filter((tx) => {
      const rem = tx.remainingBalance !== undefined
        ? Math.max(0, Number(tx.remainingBalance) || 0)
        : Math.max(0, (Number(tx.grandTotal) || 0) - (Number(tx.paidTotal) || 0));
      const isPaid = rem <= 0.005;
      const isOverdue = !isPaid && Boolean(tx.dueDate) && String(tx.dueDate) < todayStr;
      if (receivablesStatusFilter === 'OPEN' && isPaid) return false;
      if (receivablesStatusFilter === 'OVERDUE' && !isOverdue) return false;
      if (receivablesStatusFilter === 'PAID' && !isPaid) return false;
      if (q) {
        const hay = `${tx.invoiceNo || ''} ${tx.customerName || ''} ${tx.customerType || ''} ${tx.dueDate || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const metaEl = document.getElementById('receivablesListMeta');
    if (metaEl) {
      metaEl.textContent = `Menampilkan ${filtered.length} dari ${allCredit.length} nota tempo`;
    }

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-state">Tidak ada nota tempo / piutang yang cocok dengan filter ini.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((tx) => {
        const grand = Math.max(0, Number(tx.grandTotal) || 0);
        const paid = tx.paidTotal !== undefined ? Math.max(0, Number(tx.paidTotal) || 0) : Math.max(0, Number(tx.downPaymentAmount) || 0);
        const rem = tx.remainingBalance !== undefined ? Math.max(0, Number(tx.remainingBalance) || 0) : Math.max(0, grand - paid);
        const isPaid = rem <= 0.005;
        const diffDays = tx.dueDate ? Planner.daysBetweenToday(tx.dueDate) : null;

        let dueDaysBadge = '<span class="muted">-</span>';
        if (isPaid) {
          dueDaysBadge = `<span class="badge badge-optimal">Selesai${tx.settledAt ? ` (${escapeHtml(toLocalIsoDate(tx.settledAt))})` : ''}</span>`;
        } else if (diffDays !== null) {
          if (diffDays < 0) {
            dueDaysBadge = `<span class="badge badge-critical">Terlambat ${Math.abs(diffDays)} hari</span>`;
          } else if (diffDays === 0) {
            dueDaysBadge = '<span class="badge badge-reorder">Jatuh tempo hari ini</span>';
          } else {
            dueDaysBadge = `<span class="badge badge-info">Sisa ${diffDays} hari</span>`;
          }
        }

        const statusBadge = isPaid
          ? `<span class="badge badge-optimal">${uiIconHtml('check-circle-2', { size: 12 })} Lunas</span>`
          : paid > 0
            ? '<span class="badge badge-reorder">Sebagian (DP)</span>'
            : '<span class="badge badge-critical">Belum Lunas</span>';

        const logs = Array.isArray(tx.settlementLogs) ? tx.settlementLogs : [];
        const dpInfo = (Number(tx.downPaymentAmount) || 0) > 0
          ? `<div class="prod-sub">DP (${escapeHtml(tx.downPaymentMethod || 'TUNAI')}): ${formatRupiah(tx.downPaymentAmount)}</div>`
          : '';
        const logInfo = logs.length
          ? `<div class="prod-sub">${logs.length}x pelunasan (${escapeHtml(logs[logs.length - 1].payments.map((p) => p.method).join(' + '))})</div>`
          : '';

        const actionBtns = isPaid
          ? `<div class="table-actions-group"><button type="button" class="btn btn-sm btn-outline btn-rec-pay" data-id="${tx.id}" title="Lihat riwayat pelunasan">${uiIconHtml('history', { size: 15 })}<span>Detail</span></button><button type="button" class="btn btn-sm btn-outline btn-icon-sm btn-rec-print" data-id="${tx.id}" title="Cetak struk" aria-label="Cetak struk">${uiIconHtml('printer', { size: 15 })}</button></div>`
          : `<div class="table-actions-group"><button type="button" class="btn btn-sm btn-primary btn-rec-pay" data-id="${tx.id}">${uiIconHtml('credit-card', { size: 15 })}<span>Bayar / Lunasi</span></button><button type="button" class="btn btn-sm btn-outline btn-rec-wa" data-id="${tx.id}" title="Kirim / Salin pengingat WhatsApp">${uiIconHtml('message-circle', { size: 15 })}<span>WA</span></button><button type="button" class="btn btn-sm btn-outline btn-icon-sm btn-rec-print" data-id="${tx.id}" title="Cetak struk" aria-label="Cetak struk">${uiIconHtml('printer', { size: 15 })}</button></div>`;

        return `
          <tr>
            <td><strong>${escapeHtml(tx.invoiceNo)}</strong></td>
            <td class="tabular-nums">${escapeHtml(toLocalIsoDate(tx.timestamp))}</td>
            <td><strong>${escapeHtml(tx.customerName || 'Umum')}</strong> <span class="badge badge-compact badge-neutral">${escapeHtml(tx.customerType || 'UMUM')}</span></td>
            <td class="num tabular-nums">${formatRupiah(grand)}</td>
            <td class="num tabular-nums"><strong>${formatRupiah(paid)}</strong>${dpInfo}${logInfo}</td>
            <td class="num tabular-nums"><strong class="${isPaid ? 'diff-pos' : 'diff-neg'}">${formatRupiah(rem)}</strong></td>
            <td class="tabular-nums">${escapeHtml(tx.dueDate || '-')}</td>
            <td>${dueDaysBadge}</td>
            <td>${statusBadge}</td>
            <td class="col-center col-actions-td">${actionBtns}</td>
          </tr>`;
      })
      .join('');
  }

  function getReceivablePayCheckedRows() {
    const list = document.getElementById('recPayMethodList');
    if (!list) return [];
    const checks = typeof list.querySelectorAll === 'function' ? [...list.querySelectorAll('.rec-pay-check')] : [];
    const amounts = typeof list.querySelectorAll === 'function' ? [...list.querySelectorAll('.rec-pay-amount')] : [];
    return ['TUNAI', 'QRIS', 'TRANSFER', 'DEBIT'].map((method) => {
      const cb = checks.find((x) => x.dataset?.method === method) || null;
      const inp = amounts.find((x) => x.dataset?.method === method) || null;
      const rowEl = cb?.closest ? cb.closest('.rec-pay-method-row') : null;
      return { method, cb, inp, rowEl };
    });
  }

  function updateReceivablePayLiveSummary() {
    const txId = document.getElementById('recPayTxId')?.value || '';
    const tx = (state.transactions || []).find((x) => x.id === txId);
    const balanceDue = tx
      ? Math.max(0, Number(tx.remainingBalance) ?? ((Number(tx.grandTotal) || 0) - (Number(tx.paidTotal) || 0)))
      : 0;

    const rows = getReceivablePayCheckedRows();
    let totalEntered = 0;
    let cashEntered = 0;
    rows.forEach(({ method, cb, inp }) => {
      if (!cb || !cb.checked || !inp) return;
      const val = Math.max(0, parseRupiah(inp.value));
      totalEntered += val;
      if (method === 'TUNAI') cashEntered += val;
    });
    totalEntered = Planner.roundCurrency(totalEntered);
    cashEntered = Planner.roundCurrency(cashEntered);

    const remainingAfter = Planner.roundCurrency(Math.max(0, balanceDue - totalEntered));
    const enteredEl = document.getElementById('recPayTotalEntered');
    const remEl = document.getElementById('recPayRemainingAfter');
    if (enteredEl) {
      enteredEl.textContent = formatRupiah(totalEntered);
      enteredEl.style.color = totalEntered > balanceDue + 0.005 ? 'var(--danger)' : 'var(--text)';
    }
    if (remEl) {
      remEl.textContent = formatRupiah(remainingAfter);
    }

    const shiftNotice = document.getElementById('recPayShiftNotice');
    if (shiftNotice) {
      if (cashEntered > 0) {
        const activeShift = getActiveShift();
        shiftNotice.hidden = false;
        if (activeShift) {
          const txt = `Porsi Tunai (${formatRupiah(cashEntered)}) otomatis menambah estimasi kas laci shift aktif ${activeShift.cashierName} (${activeShift.shiftNo || activeShift.id}).`;
          shiftNotice.textContent = txt;
          shiftNotice.innerHTML = `${uiIconHtml('check-circle-2', { size: 14, cls: 'ui-icon-success' })}<span>Porsi <strong>Tunai (${formatRupiah(cashEntered)})</strong> otomatis menambah estimasi kas laci shift aktif <strong>${escapeHtml(activeShift.cashierName)}</strong> (${escapeHtml(activeShift.shiftNo || activeShift.id)}).</span>`;
        } else {
          const txt = `Belum ada shift aktif. Porsi Tunai (${formatRupiah(cashEntered)}) dicatat ke penerimaan kas tanpa memengaruhi shift aktif.`;
          shiftNotice.textContent = txt;
          shiftNotice.innerHTML = `${uiIconHtml('alert-triangle', { size: 14, cls: 'ui-icon-warn' })}<span>Belum ada shift aktif. Porsi <strong>Tunai (${formatRupiah(cashEntered)})</strong> dicatat ke penerimaan kas tanpa memengaruhi shift aktif.</span>`;
        }
      } else {
        shiftNotice.hidden = true;
        shiftNotice.textContent = '';
      }
    }

    return { totalEntered, cashEntered, balanceDue, remainingAfter };
  }

  function syncReceivablePayMethodRowStates({ changedMethod = '', justChecked = false } = {}) {
    const txId = document.getElementById('recPayTxId')?.value || '';
    const tx = (state.transactions || []).find((x) => x.id === txId);
    const balanceDue = tx
      ? Math.max(0, Number(tx.remainingBalance) ?? ((Number(tx.grandTotal) || 0) - (Number(tx.paidTotal) || 0)))
      : 0;

    const rows = getReceivablePayCheckedRows();
    let otherCheckedSum = 0;
    rows.forEach(({ method, cb, inp, rowEl }) => {
      const checked = Boolean(cb && cb.checked);
      if (rowEl && rowEl.classList) rowEl.classList.toggle('is-checked', checked);
      if (inp) {
        inp.disabled = !checked;
        if (!checked) {
          inp.value = '';
        } else if (method !== changedMethod) {
          otherCheckedSum += Math.max(0, parseRupiah(inp.value));
        }
      }
    });

    if (changedMethod && justChecked) {
      const target = rows.find((r) => r.method === changedMethod);
      if (target && target.inp) {
        const remForThis = Planner.roundCurrency(Math.max(0, balanceDue - otherCheckedSum));
        if (remForThis > 0) {
          target.inp.value = formatRupiahInput(remForThis);
        }
      }
    }
    updateReceivablePayLiveSummary();
  }

  function fillRemainingIntoReceivableMethod(targetMethod) {
    const txId = document.getElementById('recPayTxId')?.value || '';
    const tx = (state.transactions || []).find((x) => x.id === txId);
    if (!tx) return;
    const balanceDue = Math.max(0, Number(tx.remainingBalance) ?? ((Number(tx.grandTotal) || 0) - (Number(tx.paidTotal) || 0)));

    const rows = getReceivablePayCheckedRows();
    let otherSum = 0;
    rows.forEach(({ method, cb, inp }) => {
      if (method === targetMethod) {
        if (cb) cb.checked = true;
      } else if (cb && cb.checked && inp) {
        otherSum += Math.max(0, parseRupiah(inp.value));
      }
    });
    const targetRow = rows.find((r) => r.method === targetMethod);
    if (targetRow && targetRow.inp) {
      targetRow.inp.disabled = false;
      const rem = Planner.roundCurrency(Math.max(0, balanceDue - otherSum));
      targetRow.inp.value = rem > 0 ? formatRupiahInput(rem) : formatRupiahInput(0);
    }
    syncReceivablePayMethodRowStates();
  }

  function openReceivablePayModal(txId) {
    const tx = (state.transactions || []).find((x) => x.id === txId);
    if (!tx) return;
    const grand = Math.max(0, Number(tx.grandTotal) || 0);
    const paid = tx.paidTotal !== undefined ? Math.max(0, Number(tx.paidTotal) || 0) : Math.max(0, Number(tx.downPaymentAmount) || 0);
    const rem = tx.remainingBalance !== undefined ? Math.max(0, Number(tx.remainingBalance) || 0) : Math.max(0, grand - paid);

    document.getElementById('recPayTxId').value = tx.id;
    const recTitleEl = document.getElementById('recPayModalTitle');
    if (recTitleEl) {
      const t = rem <= 0.005 ? 'Riwayat Pelunasan Piutang' : 'Pelunasan Piutang Nota Tempo';
      recTitleEl.textContent = t;
      recTitleEl.innerHTML = `${uiIconHtml(rem <= 0.005 ? 'history' : 'credit-card', { size: 17, cls: 'ui-icon-muted' })}<span>${escapeHtml(t)}</span>`;
    }
    document.getElementById('recPayMeta').textContent = `${tx.invoiceNo} • ${tx.customerName || 'Umum'} • Jatuh Tempo: ${tx.dueDate || '-'}`;
    document.getElementById('recPayGrandTotal').textContent = formatRupiah(grand);
    document.getElementById('recPayAlreadyPaid').textContent = formatRupiah(paid);
    document.getElementById('recPayBalanceDue').textContent = formatRupiah(rem);
    document.getElementById('recPayDateInput').value = Store.todayIso();
    document.getElementById('recPayNoteInput').value = '';

    const rows = getReceivablePayCheckedRows();
    rows.forEach(({ method, cb, inp }) => {
      const isTunai = method === 'TUNAI' && rem > 0.005;
      if (cb) {
        cb.checked = isTunai;
        cb.disabled = rem <= 0.005;
      }
      if (inp) {
        inp.value = isTunai ? formatRupiahInput(rem) : '';
        inp.disabled = !isTunai || rem <= 0.005;
      }
    });

    const submitBtn = document.getElementById('btnConfirmReceivablePay');
    if (submitBtn) submitBtn.hidden = rem <= 0.005;

    const histBox = document.getElementById('recPayHistoryBox');
    const logs = Array.isArray(tx.settlementLogs) ? tx.settlementLogs : [];
    if (histBox) {
      if (logs.length || (Number(tx.downPaymentAmount) || 0) > 0) {
        histBox.hidden = false;
        const dpLine = (Number(tx.downPaymentAmount) || 0) > 0
          ? `<li><strong>DP Awal (${escapeHtml(toLocalIsoDate(tx.timestamp))}):</strong> ${formatRupiah(tx.downPaymentAmount)} via ${escapeHtml(tx.downPaymentMethod || 'TUNAI')}</li>`
          : '';
        const logLines = logs
          .map((l) => {
            const splitStr = (l.payments || []).map((p) => `${escapeHtml(p.method)}: ${formatRupiah(p.amount)}`).join(' + ');
            return `<li><strong>${escapeHtml(l.date)}:</strong> ${formatRupiah(l.amount)} (${splitStr})${l.note ? ` — ${escapeHtml(l.note)}` : ''}</li>`;
          })
          .join('');
        histBox.innerHTML = `<strong>Riwayat Pembayaran Nota Ini:</strong><ul style="margin:0.3rem 0 0 1.1rem;">${dpLine}${logLines}</ul>`;
      } else {
        histBox.hidden = true;
        histBox.innerHTML = '';
      }
    }

    syncReceivablePayMethodRowStates();
    openModal('receivablePayModal');
  }

  function submitReceivablePayment() {
    const txId = document.getElementById('recPayTxId')?.value || '';
    const tx = (state.transactions || []).find((x) => x.id === txId);
    if (!tx) return false;

    const grand = Math.max(0, Number(tx.grandTotal) || 0);
    const prevPaid = tx.paidTotal !== undefined ? Math.max(0, Number(tx.paidTotal) || 0) : Math.max(0, Number(tx.downPaymentAmount) || 0);
    const balanceDue = tx.remainingBalance !== undefined ? Math.max(0, Number(tx.remainingBalance) || 0) : Math.max(0, grand - prevPaid);
    if (balanceDue <= 0.005) {
      showToast('Nota tempo ini sudah berstatus Lunas.', 'info');
      closeModal('receivablePayModal');
      return false;
    }

    const rows = getReceivablePayCheckedRows();
    const payments = [];
    rows.forEach(({ method, cb, inp }) => {
      if (!cb || !cb.checked || !inp) return;
      const amt = Planner.roundCurrency(Math.max(0, parseRupiah(inp.value)));
      if (amt > 0) payments.push({ method, amount: amt });
    });

    if (!payments.length) {
      showToast('Centang minimal satu metode pembayaran dan masukkan nominal lebih dari Rp 0,00.', 'warning');
      return false;
    }

    const totalCollected = Planner.roundCurrency(payments.reduce((s, p) => s + p.amount, 0));
    if (totalCollected > balanceDue + 0.005) {
      showToast(`Total pembayaran (${formatRupiah(totalCollected)}) melebihi sisa piutang (${formatRupiah(balanceDue)})!`, 'error');
      return false;
    }

    const payDate = document.getElementById('recPayDateInput')?.value || Store.todayIso();
    const payNote = document.getElementById('recPayNoteInput')?.value.trim() || '';
    const actor = getActiveCashierName();
    const nowIso = new Date().toISOString();
    const activeShift = getActiveShift();
    const hasCashPortion = payments.some((p) => p.method === 'TUNAI' && p.amount > 0);
    const cashPortion = Planner.roundCurrency(
      payments.filter((p) => p.method === 'TUNAI').reduce((s, p) => s + p.amount, 0)
    );

    tx.settlementLogs = Array.isArray(tx.settlementLogs) ? tx.settlementLogs : [];
    tx.settlementLogs.push({
      id: Store.uid('stl'),
      paidAt: nowIso,
      date: payDate,
      amount: totalCollected,
      totalCollected,
      note: payNote,
      recordedBy: actor,
      shiftId: hasCashPortion && activeShift ? activeShift.id : '',
      payments,
    });

    tx.paidTotal = Math.min(grand, Planner.roundCurrency(prevPaid + totalCollected));
    let nextBalance = Planner.roundCurrency(Math.max(0, grand - tx.paidTotal));
    if (nextBalance <= 0.005) nextBalance = 0;
    tx.remainingBalance = nextBalance;
    tx.paymentStatus = nextBalance === 0 ? 'PAID' : 'PARTIAL';
    tx.settledAt = nextBalance === 0 ? nowIso : null;
    tx.updatedBy = actor;
    tx.updatedAt = nowIso;

    persist();
    closeModal('receivablePayModal');
    renderActiveTab();

    const statusMsg = nextBalance === 0
      ? `Pelunasan ${tx.invoiceNo} sebesar ${formatRupiah(totalCollected)} disimpan — Status: LUNAS!`
      : `Pembayaran ${tx.invoiceNo} sebesar ${formatRupiah(totalCollected)} disimpan — Sisa piutang: ${formatRupiah(nextBalance)}.`;
    const shiftExtra = hasCashPortion && activeShift ? ` (Kas laci shift +${formatRupiah(cashPortion)})` : '';
    showToast(statusMsg + shiftExtra);
    return true;
  }

  function sendReceivableWaReminder(txId) {
    const tx = (state.transactions || []).find((x) => x.id === txId);
    if (!tx) return;
    const grand = Math.max(0, Number(tx.grandTotal) || 0);
    const paid = tx.paidTotal !== undefined ? Math.max(0, Number(tx.paidTotal) || 0) : Math.max(0, Number(tx.downPaymentAmount) || 0);
    const rem = tx.remainingBalance !== undefined ? Math.max(0, Number(tx.remainingBalance) || 0) : Math.max(0, grand - paid);
    const diffDays = tx.dueDate ? Planner.daysBetweenToday(tx.dueDate) : null;
    const dueLabel = diffDays !== null && diffDays < 0
      ? `${tx.dueDate} (Terlambat ${Math.abs(diffDays)} hari)`
      : diffDays === 0
        ? `${tx.dueDate} (Jatuh tempo hari ini)`
        : tx.dueDate || '-';

    const storeName = state.settings?.storeName || 'WOLU WOLU PET STORE';
    const msg = [
      `Halo Kak *${tx.customerName || 'Pelanggan'}*,`,
      `Pengingat tagihan nota tempo *${tx.invoiceNo}* dari *${storeName}*:`,
      `- Total Tagihan: *${formatRupiah(grand)}*`,
      `- Sudah Dibayar / DP: *${formatRupiah(paid)}*`,
      `- Sisa Piutang: *${formatRupiah(rem)}*`,
      `- Jatuh Tempo: *${dueLabel}*`,
      `Mohon konfirmasinya jika sudah melakukan pembayaran. Terima kasih!`,
    ].join('\n');

    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(msg).catch(() => {});
    }

    const cust = (state.customers || []).find((c) => c.id === tx.customerId);
    const digits = String(cust?.phone || '').replace(/\D/g, '');
    const waPhone = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
    if (waPhone && waPhone.length >= 9 && typeof global.open === 'function') {
      global.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
      showToast(`Pengingat WA untuk ${tx.customerName} dibuka & pesan disalin.`);
    } else {
      showToast(`Pesan pengingat piutang ${tx.invoiceNo} disalin! (Lengkapi No. HP pelanggan untuk kirim langsung via WhatsApp)`);
    }
  }

  function syncPrinterSettingsUiState() {
    const paperEl = document.getElementById('setPrinterPaperSize');
    const methodEl = document.getElementById('setPrinterMethod');
    const escposBar = document.getElementById('printerEscposBar');
    const badgeEl = document.getElementById('printerPaperBadge');
    const testBtn = document.getElementById('btnPrinterTestPrint');
    const statusText = document.getElementById('printerUsbStatusText');

    const paperSize = paperEl?.value || state.settings?.printerPaperSize || '58mm';
    const method = methodEl?.value || state.settings?.printerMethod || 'browser';
    if (escposBar) {
      escposBar.hidden = method !== 'escpos';
    }
    const labelMap = { '58mm': 'Thermal 58mm', '80mm': 'Thermal 80mm', a4: 'A4 / Standar' };
    if (badgeEl) {
      badgeEl.textContent = labelMap[paperSize] || 'Thermal 58mm';
    }
    if (testBtn) {
      const btnSuffix = paperSize === '80mm' ? '80mm' : paperSize === 'a4' ? 'A4' : '58mm';
      const lbl = `Test Print Struk ${btnSuffix}`;
      testBtn.textContent = lbl;
      testBtn.innerHTML = `${uiIconHtml('receipt', { size: 15 })}<span>${escapeHtml(lbl)}</span>`;
    }
    if (statusText && typeof Export?.getThermalPrinterStatus === 'function') {
      const st = Export.getThermalPrinterStatus();
      if (st.connected) {
        statusText.textContent = `Terhubung (${st.mode === 'webserial' ? 'Web Serial' : 'WebUSB'}): ${st.deviceLabel}`;
      } else if (!st.webUsbSupported && !st.webSerialSupported) {
        statusText.textContent = 'Browser saat ini tidak mendukung WebUSB/Web Serial (gunakan Chrome/Edge HTTPS atau pilih Dialog Browser).';
      } else {
        statusText.textContent = 'Belum terhubung. Klik tombol di samping untuk memilih printer thermal USB atau Serial/COM.';
      }
    }
  }

  function readPrinterSettingsFromForm() {
    const defaults = Store.getDefaultSettings();
    const paperEl = document.getElementById('setPrinterPaperSize');
    const methodEl = document.getElementById('setPrinterMethod');
    const autoPrintEl = document.getElementById('setPrinterAutoPrint');
    const copiesEl = document.getElementById('setPrinterCopies');
    const footerEl = document.getElementById('setPrinterFooterText');
    const logoEl = document.getElementById('setPrinterShowLogo');
    const cashierEl = document.getElementById('setPrinterShowCashier');
    const discEl = document.getElementById('setPrinterShowDiscount');
    const cutEl = document.getElementById('setPrinterAutoCutFeed');

    const paperVal = paperEl?.value || state.settings?.printerPaperSize || defaults.printerPaperSize;
    const methodVal = methodEl?.value || state.settings?.printerMethod || defaults.printerMethod;
    return {
      printerPaperSize: ['58mm', '80mm', 'a4'].includes(paperVal) ? paperVal : '58mm',
      printerMethod: ['browser', 'escpos'].includes(methodVal) ? methodVal : 'browser',
      printerAutoPrint: autoPrintEl ? Boolean(autoPrintEl.checked) : state.settings?.printerAutoPrint !== false,
      printerCopies: Math.max(1, Math.min(3, parseInt(copiesEl?.value, 10) || Number(state.settings?.printerCopies) || 1)),
      printerFooterText: footerEl ? footerEl.value : (state.settings?.printerFooterText ?? defaults.printerFooterText),
      printerShowLogo: logoEl ? Boolean(logoEl.checked) : state.settings?.printerShowLogo !== false,
      printerShowCashier: cashierEl ? Boolean(cashierEl.checked) : state.settings?.printerShowCashier !== false,
      printerShowDiscountDetail: discEl ? Boolean(discEl.checked) : state.settings?.printerShowDiscountDetail !== false,
      printerAutoCutFeed: cutEl ? Boolean(cutEl.checked) : state.settings?.printerAutoCutFeed !== false,
    };
  }

  function syncSecuritySettingsUiState() {
    const autoCloseEl = document.getElementById('setSecurityAutoLogoutOnClose');
    const lockHiddenEl = document.getElementById('setSecurityLockOnHiddenTab');
    const graceEl = document.getElementById('setSecurityHiddenGraceMinutes');
    const idleEl = document.getElementById('setSecurityIdleTimeoutMinutes');
    const badgeEl = document.getElementById('securityStatusBadge');

    const policy = getSecurityPolicy();
    const autoClose = autoCloseEl ? Boolean(autoCloseEl.checked) : policy.autoLogoutOnClose;
    const lockHidden = lockHiddenEl ? Boolean(lockHiddenEl.checked) : policy.lockOnHiddenTab;
    const graceMin = graceEl && Number(graceEl.value) >= 1 ? Math.round(Number(graceEl.value)) : policy.hiddenGraceMinutes;
    const idleMin = idleEl && idleEl.value !== '' && Number.isFinite(Number(idleEl.value))
      ? Math.max(0, Math.round(Number(idleEl.value)))
      : policy.idleTimeoutMinutes;

    if (graceEl) graceEl.disabled = !lockHidden;
    if (badgeEl) {
      const parts = [autoClose ? 'Auto-Logout ON' : 'Auto-Logout OFF'];
      if (lockHidden) parts.push(`Tab ${graceMin}m`);
      if (idleMin > 0) parts.push(`Idle ${idleMin}m`);
      badgeEl.className = `badge ${autoClose || lockHidden || idleMin > 0 ? 'badge-optimal' : 'badge-neutral'}`;
      badgeEl.textContent = parts.join(' • ');
    }
  }

  function readSecuritySettingsFromForm() {
    const policy = getSecurityPolicy();
    const autoCloseEl = document.getElementById('setSecurityAutoLogoutOnClose');
    const lockHiddenEl = document.getElementById('setSecurityLockOnHiddenTab');
    const graceEl = document.getElementById('setSecurityHiddenGraceMinutes');
    const idleEl = document.getElementById('setSecurityIdleTimeoutMinutes');
    const rawGrace = graceEl && graceEl.value !== '' ? Math.round(Number(graceEl.value)) : policy.hiddenGraceMinutes;
    const rawIdle = idleEl && idleEl.value !== '' ? Math.round(Number(idleEl.value)) : policy.idleTimeoutMinutes;
    return {
      securityAutoLogoutOnClose: autoCloseEl ? Boolean(autoCloseEl.checked) : policy.autoLogoutOnClose,
      securityLockOnHiddenTab: lockHiddenEl ? Boolean(lockHiddenEl.checked) : policy.lockOnHiddenTab,
      securityHiddenGraceMinutes: Number.isFinite(rawGrace) && rawGrace >= 1 ? Math.min(120, rawGrace) : 5,
      securityIdleTimeoutMinutes: Number.isFinite(rawIdle) && rawIdle >= 0 ? Math.min(480, rawIdle) : 30,
    };
  }

  // ==================== SETTINGS ====================
  function renderSettings() {
    const s = state.settings;
    document.getElementById('setStoreName').value = s.storeName || '';
    document.getElementById('setCashierName').value = s.cashierName || '';
    document.getElementById('setStoreAddress').value = s.storeAddress || '';
    document.getElementById('setDefaultOfficer').value = s.defaultOfficer || '';
    document.getElementById('setTargetCoverDays').value = s.targetCoverDays || 14;
    document.getElementById('setSafetyFactor').value = s.safetyBufferDays ?? 3;
    document.getElementById('setOverstockThreshold').value = s.overstockThresholdPct || 115;
    document.getElementById('setExpiryWarningDays').value = s.expiryWarningDays || 60;
    document.getElementById('setDefaultPackagingCost').value = s.defaultPackagingCost ?? 500;
    document.getElementById('setResellerMinItems').value = s.resellerMinItems ?? 4;
    document.getElementById('setResellerMinTotal').value = s.resellerMinTotal ?? 250000;
    document.getElementById('setResellerDiscount').value = s.resellerDiscountPerPcs ?? 500;
    document.getElementById('setGeminiApiKey').value = s.geminiApiKey || '';
    document.getElementById('setGeminiModel').value = s.geminiModel || 'gemini-2.5-flash';

    const defaults = Store.getDefaultSettings();
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v;
    };
    const setChk = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(v);
    };
    setVal('setPrinterPaperSize', s.printerPaperSize || defaults.printerPaperSize);
    setVal('setPrinterMethod', s.printerMethod || defaults.printerMethod);
    setChk('setPrinterAutoPrint', s.printerAutoPrint !== false);
    setVal('setPrinterCopies', String(s.printerCopies || defaults.printerCopies || 1));
    setVal('setPrinterFooterText', s.printerFooterText ?? defaults.printerFooterText);
    setChk('setPrinterShowLogo', s.printerShowLogo !== false);
    setChk('setPrinterShowCashier', s.printerShowCashier !== false);
    setChk('setPrinterShowDiscount', s.printerShowDiscountDetail !== false);
    setChk('setPrinterAutoCutFeed', s.printerAutoCutFeed !== false);
    setChk('setStrictShiftEntryRule', Boolean(s.strictShiftEntryRule));
    setChk('setRequireEarlyLeaveReason', Boolean(s.requireEarlyLeaveReason));
    syncPrinterSettingsUiState();

    const secPolicy = getSecurityPolicy();
    setChk('setSecurityAutoLogoutOnClose', secPolicy.autoLogoutOnClose);
    setChk('setSecurityLockOnHiddenTab', secPolicy.lockOnHiddenTab);
    setVal('setSecurityHiddenGraceMinutes', String(secPolicy.hiddenGraceMinutes));
    setVal('setSecurityIdleTimeoutMinutes', String(secPolicy.idleTimeoutMinutes));
    syncSecuritySettingsUiState();

    const rjabSumEl = document.getElementById('settingsRjabSummary');
    if (rjabSumEl) {
      const cashiers = state.cashiers || [];
      const countByRole = (r) => cashiers.filter((c) => c && c.role === r && c.status === 'Aktif').length;
      const rjabCfg = Store.normalizeRjabSettings(state.rjabSettings);
      rjabSumEl.innerHTML = `
        <div>
          <strong>Akun Aktif:</strong> Owner: <strong>${countByRole('Owner')}</strong> &bull; Admin: <strong>${countByRole('Admin')}</strong> &bull; Kasir: <strong>${countByRole('Kasir')}</strong>
          &bull; Proteksi RJAB: <span class="badge ${rjabCfg.enforceRoleAccess ? 'badge-optimal' : 'badge-neutral'}">${rjabCfg.enforceRoleAccess ? 'Aktif' : 'Nonaktif'}</span>
        </div>
        <div class="muted">Role aktif saat ini: <strong>${escapeHtml(getActiveUserActor().role)}</strong> (${escapeHtml(getActiveUserActor().jabatan)})</div>
      `;
    }

    renderMasterUnits();
    renderCloudSyncStatus();
  }

  function createShiftDenomController({
    prefix,
    cashInputId,
    rowsId,
    totalId,
    badgeId,
    resetBtnId,
    warnBannerId,
    onCashSynced,
  }) {
    const denoms = Store.CASH_DENOMINATIONS || [500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
    const counts = {};
    const amounts = {};
    denoms.forEach((d) => {
      counts[d] = 0;
      amounts[d] = 0;
    });

    function checkMultiple(denom, amt) {
      const cleanAmt = Math.max(0, Math.round((Number(amt) || 0) * 100) / 100);
      if (cleanAmt <= 0) return null;
      const rem = Math.round((cleanAmt % denom) * 100) / 100;
      if (rem === 0) return null;
      const down = Math.floor(cleanAmt / denom) * denom;
      const up = Math.ceil(cleanAmt / denom) * denom;
      let nearest = Math.round(cleanAmt / denom) * denom;
      if (nearest <= 0) nearest = up;
      return {
        denom,
        enteredAmount: cleanAmt,
        remainder: rem,
        down,
        up,
        nearest,
      };
    }

    function formatEstCount(denom, amt) {
      const cleanAmt = Math.max(0, Number(amt) || 0);
      if (cleanAmt <= 0) return '0';
      const ratio = cleanAmt / denom;
      const isExact = Math.abs(ratio - Math.round(ratio)) < 0.0001;
      return isExact ? String(Math.round(ratio)) : `~${formatQty(Math.round(ratio * 100) / 100)}`;
    }

    function getInvalidRows() {
      const issues = [];
      denoms.forEach((d) => {
        const issue = checkMultiple(d, amounts[d]);
        if (issue) issues.push(issue);
      });
      return issues;
    }

    function getTotal() {
      return denoms.reduce((sum, d) => sum + Math.max(0, Number(amounts[d]) || 0), 0);
    }

    function getBreakdown() {
      return Store.normalizeDenomBreakdown(counts);
    }

    function getAmounts() {
      return Store.normalizeDenomAmounts(amounts);
    }

    function buildIssueActionButtonsHtml(issue) {
      const d = issue.denom;
      const nearestBtn = `<button type="button" class="btn btn-sm btn-outline btn-denom-round" data-denom="${d}" data-target-val="${issue.nearest}">Bulatkan ke Kelipatan Terdekat (${formatRupiah(issue.nearest, { decimals: 2 })})</button>`;
      const altVal = issue.down !== issue.nearest ? issue.down : issue.up;
      const altLabel =
        issue.down !== issue.nearest
          ? `Sesuaikan ke Bawah (${formatRupiah(issue.down, { decimals: 2 })})`
          : `Bulatkan ke Atas (${formatRupiah(issue.up, { decimals: 2 })})`;
      const altBtn = `<button type="button" class="btn btn-sm btn-outline btn-denom-round" data-denom="${d}" data-target-val="${altVal}">${altLabel}</button>`;
      return nearestBtn + ' ' + altBtn;
    }

    function updateUiSummary() {
      const total = getTotal();
      const totalStr = formatRupiah(total, { decimals: 2 });
      const totalEl = document.getElementById(totalId);
      const badgeEl = document.getElementById(badgeId);
      const warnBannerEl = document.getElementById(warnBannerId);
      if (totalEl) totalEl.textContent = totalStr;

      const issues = getInvalidRows();
      if (badgeEl) {
        let badgeTxt = `Total Pecahan: ${totalStr}`;
        if (issues.length > 0) {
          badgeTxt += ` • ${issues.length} non-kelipatan`;
        }
        badgeEl.textContent = badgeTxt;
        badgeEl.innerHTML = issues.length > 0
          ? `Total Pecahan: ${escapeHtml(totalStr)} &bull; ${uiIconHtml('alert-triangle', { size: 13, cls: 'ui-icon-warn' })} <span>${issues.length} non-kelipatan</span>`
          : `Total Pecahan: ${escapeHtml(totalStr)}`;
      }
      if (warnBannerEl) {
        if (!issues.length) {
          warnBannerEl.hidden = true;
          warnBannerEl.innerHTML = '';
        } else {
          warnBannerEl.hidden = false;
          warnBannerEl.innerHTML = issues
            .map(
              (issue) => `
              <div class="denom-warn-inline" style="margin-bottom:4px;">
                <span class="denom-warn-msg">${uiIconHtml('alert-triangle', { size: 13, cls: 'ui-icon-warn' })}<span>Bukan kelipatan ${formatRupiah(issue.denom, { decimals: 2 })} (sisa ${formatRupiah(issue.remainder, { decimals: 2 })})</span></span>
                <div class="denom-quick-actions">${buildIssueActionButtonsHtml(issue)}</div>
              </div>`
            )
            .join('');
        }
      }
    }

    function updateRowDom(d) {
      const tbody = document.getElementById(rowsId);
      if (!tbody || typeof tbody.querySelector !== 'function') return;
      const row = tbody.querySelector(`[data-denom-row="${d}"]`);
      const warnRow = tbody.querySelector(`[data-denom-warn="${d}"]`);
      const issue = checkMultiple(d, amounts[d]);
      if (row) {
        if (row.classList) row.classList.toggle('is-denom-warn-row', Boolean(issue));
        const aIn = row.querySelector?.('.denom-amount-input');
        const qEst = row.querySelector?.('.denom-qty-est');
        if (aIn && aIn.classList) aIn.classList.toggle('is-denom-warning', Boolean(issue));
        if (qEst) qEst.textContent = formatEstCount(d, amounts[d]);
      }
      if (warnRow) {
        if (!issue) {
          warnRow.hidden = true;
          warnRow.innerHTML = '';
        } else {
          warnRow.hidden = false;
          warnRow.innerHTML = `
            <td colspan="3">
              <div class="denom-warn-inline">
                <span class="denom-warn-msg">${uiIconHtml('alert-triangle', { size: 13, cls: 'ui-icon-warn' })}<span>Bukan kelipatan ${formatRupiah(d, { decimals: 2 })} (sisa ${formatRupiah(issue.remainder, { decimals: 2 })})</span></span>
                <div class="denom-quick-actions">${buildIssueActionButtonsHtml(issue)}</div>
              </div>
            </td>
          `;
        }
      }
    }

    function renderRows() {
      const tbody = document.getElementById(rowsId);
      if (!tbody) return;
      tbody.innerHTML = denoms
        .map((d) => {
          const amt = amounts[d] || 0;
          const issue = checkMultiple(d, amt);
          const warnCls = issue ? 'is-denom-warning' : '';
          const rowWarnCls = issue ? 'is-denom-warn-row' : '';
          const amtDisplay = amt > 0 ? formatRupiahInput(amt) : '';
          const estStr = formatEstCount(d, amt);
          return `
            <tr data-denom-row="${d}" class="${rowWarnCls}">
              <td><strong>${formatRupiah(d, { decimals: 2 })}</strong></td>
              <td class="num">
                <input type="text" inputmode="decimal" class="rupiah-input rupiah-live denom-amount-input ${warnCls}" data-denom="${d}" value="${escapeHtml(amtDisplay)}" placeholder="Rp 0,00" aria-label="Nominal ${formatRupiah(d, { decimals: 2 })}" />
              </td>
              <td class="col-center">
                <span class="denom-qty-est" data-denom-est="${d}">${escapeHtml(estStr)}</span>
              </td>
            </tr>
            <tr class="denom-warn-row" data-denom-warn="${d}" ${issue ? '' : 'hidden'}>
              ${
                issue
                  ? `<td colspan="3"><div class="denom-warn-inline"><span class="denom-warn-msg">${uiIconHtml('alert-triangle', { size: 13, cls: 'ui-icon-warn' })}<span>Bukan kelipatan ${formatRupiah(d, { decimals: 2 })} (sisa ${formatRupiah(issue.remainder, { decimals: 2 })})</span></span><div class="denom-quick-actions">${buildIssueActionButtonsHtml(issue)}</div></div></td>`
                  : ''
              }
            </tr>
          `;
        })
        .join('');
      updateUiSummary();
    }

    function syncCashField() {
      const total = getTotal();
      const cashEl = document.getElementById(cashInputId);
      if (cashEl) {
        cashEl.value = formatRupiahInput(total);
      }
      updateUiSummary();
      if (typeof onCashSynced === 'function') onCashSynced(total);
    }

    function applyRowAmount(denom, targetAmt, { updateInputs = true } = {}) {
      const cleanAmt = Math.max(0, Math.round((Number(targetAmt) || 0) * 100) / 100);
      amounts[denom] = cleanAmt;
      counts[denom] = Math.floor(cleanAmt / denom);
      if (updateInputs) {
        const tbody = document.getElementById(rowsId);
        const row = tbody && typeof tbody.querySelector === 'function' ? tbody.querySelector(`[data-denom-row="${denom}"]`) : null;
        const aIn = row?.querySelector?.('.denom-amount-input');
        const qEst = row?.querySelector?.('.denom-qty-est');
        if (aIn) aIn.value = cleanAmt > 0 ? formatRupiahInput(cleanAmt) : '';
        if (qEst) qEst.textContent = formatEstCount(denom, cleanAmt);
      }
      updateRowDom(denom);
      syncCashField();
    }

    function focusRow(denom = 500) {
      const tbody = document.getElementById(rowsId);
      const row = tbody && typeof tbody.querySelector === 'function' ? tbody.querySelector(`[data-denom-row="${denom}"]`) : null;
      const aIn = row?.querySelector?.('.denom-amount-input');
      if (aIn) {
        focusNoScroll(aIn);
        if (typeof aIn.select === 'function') aIn.select();
      }
    }

    function reset() {
      denoms.forEach((d) => {
        counts[d] = 0;
        amounts[d] = 0;
      });
      renderRows();
      syncCashField();
    }

    function bind() {
      renderRows();
      document.getElementById(resetBtnId)?.addEventListener('click', () => reset());

      const tbody = document.getElementById(rowsId);
      const warnBannerEl = document.getElementById(warnBannerId);

      const handleDenomFieldInput = (e) => {
        const inputEl = e.target;
        const denom = Number(inputEl?.dataset?.denom || 0);
        if (!denom || !Object.prototype.hasOwnProperty.call(amounts, denom)) return;

        if (typeof inputEl.selectionStart === 'number' || typeof inputEl.value === 'string') {
          const caretBefore = inputEl.selectionStart ?? String(inputEl.value || '').length;
          const { formatted, caret } = formatLiveRupiahTyping(inputEl.value, caretBefore);
          if (inputEl.value !== formatted) {
            inputEl.value = formatted;
            if (typeof inputEl.setSelectionRange === 'function') inputEl.setSelectionRange(caret, caret);
          }
        }
        const rawAmt = String(inputEl.value || '').trim();
        const parsedAmt = rawAmt === '' ? 0 : Math.max(0, parseRupiah(rawAmt));
        amounts[denom] = parsedAmt;
        counts[denom] = Math.floor(parsedAmt / denom);
        updateRowDom(denom);
        syncCashField();
      };

      const handleQuickRoundClick = (e) => {
        const roundBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-denom-round') : null;
        if (!roundBtn) return;
        const denom = Number(roundBtn.dataset?.denom || 0);
        const targetVal = Number(roundBtn.dataset?.targetVal);
        if (!denom || Number.isNaN(targetVal)) return;
        applyRowAmount(denom, targetVal, { updateInputs: true });
      };

      tbody?.addEventListener('input', handleDenomFieldInput);
      tbody?.addEventListener('change', handleDenomFieldInput);
      tbody?.addEventListener('click', handleQuickRoundClick);
      warnBannerEl?.addEventListener('click', handleQuickRoundClick);
    }

    return {
      prefix,
      bind,
      reset,
      renderRows,
      syncCashField,
      applyRowAmount,
      focusRow,
      getInvalidRows,
      getTotal,
      getBreakdown,
      getAmounts,
      getCounts: () => Object.assign({}, counts),
    };
  }

  let openShiftDenomCtrl = null;
  let closeShiftDenomCtrl = null;
  let operShiftDenomCtrl = null;
  let pendingDenomWarnContext = null;

  function openShiftDenomMismatchWarning(mode, issues) {
    pendingDenomWarnContext = { mode, issues, firstInvalidDenom: issues[0]?.denom || 500 };
    const listEl = document.getElementById('shiftDenomWarnList');
    if (listEl) {
      listEl.innerHTML = issues
        .map(
          (x) =>
            `<li>Pecahan <strong>${formatRupiah(x.denom, { decimals: 2 })}</strong>: Nominal <strong>${formatRupiah(x.enteredAmount, { decimals: 2 })}</strong> (sisa ${formatRupiah(x.remainder, { decimals: 2 })})</li>`
        )
        .join('');
    }
    const noteEl = document.getElementById('shiftDenomWarnNoteInput');
    if (noteEl) noteEl.value = '';
    openModal('shiftDenomWarningModal');
  }

  function updateCloseShiftVariancePreview() {
    const activeShift = activeClosingShiftId
      ? (state.shifts || []).find((s) => s && s.id === activeClosingShiftId && s.status === 'open') || getActiveShift()
      : getActiveShift();
    const box = document.getElementById('closeShiftVarianceBox');
    const badge = document.getElementById('closeShiftVarianceBadge');
    const valEl = document.getElementById('closeShiftVarianceVal');
    const actualInput = document.getElementById('shiftClosingActualInput');
    if (!activeShift || !box || !badge || !valEl || !actualInput) return;

    const summary = computeShiftSummary(activeShift);
    const raw = actualInput.value.trim();
    const actualCash = raw === '' ? 0 : Math.max(0, parseRupiah(raw));
    const variance = actualCash - summary.expectedCash;

    box.classList.remove('is-match', 'is-over', 'is-short');
    if (raw === '') {
      box.classList.add('is-over');
      badge.className = 'badge badge-neutral';
      badge.textContent = 'Menunggu input';
      valEl.textContent = formatRupiah(-summary.expectedCash);
      return;
    }

    if (variance === 0) {
      box.classList.add('is-match');
      badge.className = 'badge badge-optimal';
      badge.textContent = 'Pas (Rp 0,00)';
      valEl.textContent = 'Rp 0,00';
    } else if (variance > 0) {
      box.classList.add('is-over');
      badge.className = 'badge badge-reorder';
      badge.textContent = 'Selisih Lebih';
      valEl.textContent = '+' + formatRupiah(variance);
    } else {
      box.classList.add('is-short');
      badge.className = 'badge badge-critical';
      badge.textContent = 'Selisih Kurang';
      valEl.textContent = formatRupiah(variance);
    }
  }

  function updateOpenShiftAttendancePreview(nowDate = new Date()) {
    const previewEl = document.getElementById('openShiftAttendancePreview');
    const shiftSel = document.getElementById('openShiftTypeSelect');
    if (!previewEl) return;
    const shiftType = shiftSel?.value || Store.detectShiftByTime(nowDate);
    const evalIn = Store.evaluateClockInTime(shiftType, nowDate);
    previewEl.className = `shift-meta-notice ${
      evalIn.isTooEarly ? 'is-danger' : evalIn.isLate ? 'is-warning' : 'is-ontime'
    }`;
    previewEl.textContent = `${evalIn.localTime} WIB • ${evalIn.status}${
      evalIn.isLate ? ` (+${evalIn.lateMinutes} menit)` : evalIn.isTooEarly ? ` (-${evalIn.earlyMinutes} menit)` : ''
    } (${evalIn.windowRange})`;
  }

  function updateCloseShiftAttendancePreview(targetShift, nowDate = new Date()) {
    const previewEl = document.getElementById('closeShiftAttendancePreview');
    const reasonGroupEl = document.getElementById('closeShiftEarlyReasonGroup');
    const reqLabelEl = document.getElementById('shiftEarlyReasonReqLabel');
    if (!targetShift) return;

    const resolvedShiftType = Store.normalizeShiftType(
      targetShift.shiftType || state.activeCashierSession?.shiftType || Store.detectShiftByTime(targetShift.openedAt)
    );
    const evalOut = Store.evaluateClockOutTime(resolvedShiftType, nowDate, {
      overtimeGraceMinutes: state.settings?.overtimeGraceMinutes ?? 15,
      clockInDate: Store.localDateIso(targetShift.openedAt),
    });

    if (previewEl) {
      previewEl.className = `shift-meta-notice ${
        evalOut.isEarlyLeave ? 'is-warning' : evalOut.isOvertime ? 'is-handover' : 'is-ontime'
      }`;
      previewEl.textContent = `Absen Keluar (${resolvedShiftType} • Batas ${evalOut.scheduledEnd}): ${evalOut.localTime} WIB — Status: ${evalOut.status}${
        evalOut.isEarlyLeave ? ` (${evalOut.earlyLeaveMinutes} menit lebih awal)` : evalOut.isOvertime ? ` (+${evalOut.overtimeMinutes} menit)` : ''
      }`;
    }
    if (reasonGroupEl) {
      reasonGroupEl.hidden = !evalOut.isEarlyLeave;
    }
    if (reqLabelEl) {
      reqLabelEl.textContent = state.settings?.requireEarlyLeaveReason ? '(Wajib)' : '(Opsional)';
    }
  }

  function openOpenShiftModal({ resumeCheckout = false, forceNew = false } = {}) {
    const existing = getActiveShift();
    const sess = state.activeCashierSession;
    const isOwnOrNoSess =
      !existing ||
      !sess ||
      (existing.cashierId && sess.cashierId && existing.cashierId === sess.cashierId) ||
      String(existing.cashierName || '').trim().toLowerCase() === String(sess.cashierName || '').trim().toLowerCase();
    if (existing && !forceNew && isOwnOrNoSess) {
      openCloseShiftModal(existing.id);
      return;
    }
    shiftOpenResumeCheckout = Boolean(resumeCheckout);
    const form = document.getElementById('openShiftForm');
    if (form && typeof form.reset === 'function') form.reset();

    const activeCashiers = (state.cashiers || []).filter((c) => c && c.status === 'Aktif');
    const cashierSelectEl = document.getElementById('shiftCashierSelect');
    const cashierEl = document.getElementById('shiftCashierName');
    const cashEl = document.getElementById('shiftOpeningCashInput');
    const timeEl = document.getElementById('openShiftTimePreview');
    const shiftTypeSel = document.getElementById('openShiftTypeSelect');

    const defaultName = sess?.cashierName || state.settings?.cashierName || state.settings?.defaultOfficer || 'Kasir';
    const matchedCashier = findCashierByIdOrName({
      cashierId: sess?.cashierId || state.settings?.activeCashierId || '',
      cashierName: defaultName,
    });

    if (cashierSelectEl) {
      cashierSelectEl.innerHTML =
        activeCashiers
          .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nama)} (${escapeHtml(c.role)} • ${escapeHtml(c.shift_default)})</option>`)
          .join('') + '<option value="__CUSTOM__">Input Nama Manual</option>';
      cashierSelectEl.value = matchedCashier && matchedCashier.status === 'Aktif' ? matchedCashier.id : '__CUSTOM__';
    }
    if (cashierEl) {
      cashierEl.value = matchedCashier?.nama || defaultName;
    }
    if (shiftTypeSel) {
      shiftTypeSel.value = sess?.shiftType || Store.detectShiftByTime(new Date(), matchedCashier?.shift_default || 'Fleksibel');
    }
    if (cashEl) cashEl.value = '';
    if (timeEl) {
      timeEl.textContent = `Waktu Buka: ${formatShiftDateTime(new Date().toISOString())}`;
    }
    updateOpenShiftAttendancePreview(new Date());
    if (openShiftDenomCtrl) openShiftDenomCtrl.reset();
    openModal('openShiftModal');
    if (openShiftDenomCtrl) openShiftDenomCtrl.focusRow(500);
  }

  function openCloseShiftModal(targetShiftId = null) {
    const activeShift = targetShiftId
      ? (state.shifts || []).find((s) => s && s.id === targetShiftId && s.status === 'open') || getActiveShift()
      : getActiveShift();
    if (!activeShift) {
      openOpenShiftModal();
      return;
    }
    activeClosingShiftId = activeShift.id;
    const summary = computeShiftSummary(activeShift);
    const metaEl = document.getElementById('closeShiftCashierMeta');
    if (metaEl) {
      const shiftTag = activeShift.shiftType ? ` • ${activeShift.shiftType}` : '';
      metaEl.textContent = `${activeShift.shiftNo || '-'} • Kasir: ${activeShift.cashierName}${shiftTag} • Buka: ${formatShiftDateTime(activeShift.openedAt)}`;
    }
    const setText = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setText('closeShiftOpeningCash', formatRupiah(summary.openingCash));
    setText('closeShiftTxCount', `${summary.txCount} transaksi`);
    setText('closeShiftCashSales', formatRupiah(summary.cashSalesTotal));
    setText('closeShiftNonCashSales', formatRupiah(summary.nonCashSalesTotal));
    setText('closeShiftCashExpenses', summary.cashExpenseTotal > 0 ? `-${formatRupiah(summary.cashExpenseTotal)}` : formatRupiah(0));
    setText('closeShiftExpectedCash', formatRupiah(summary.expectedCash));

    const noteIn = document.getElementById('shiftCloseNoteInput');
    if (noteIn) noteIn.value = '';
    const reasonIn = document.getElementById('shiftEarlyLeaveReasonInput');
    if (reasonIn) reasonIn.value = '';
    const logoutChk = document.getElementById('closeShiftAlsoLogoutCheck');
    if (logoutChk) logoutChk.checked = true;
    updateCloseShiftAttendancePreview(activeShift, new Date());
    if (closeShiftDenomCtrl) closeShiftDenomCtrl.reset();
    updateCloseShiftVariancePreview();
    openModal('closeShiftModal');
    if (closeShiftDenomCtrl) closeShiftDenomCtrl.focusRow(500);
  }

  // ==================== MODALS & HELPERS ====================
  function syncBodyModalLock() {
    const hasOpenModal = [...document.querySelectorAll('.modal-backdrop')].some((el) => !el.hidden);
    document.body.classList.toggle('modal-open', hasOpenModal);
  }

  function openModal(id) {
    const backdrop = document.getElementById(id);
    if (!backdrop) return;
    backdrop.hidden = false;
    const bodyEl = backdrop.querySelector('.prod-modal-content') || backdrop.querySelector('.modal-body');
    if (bodyEl) bodyEl.scrollTop = 0;
    syncBodyModalLock();
  }

  function closeModal(id) {
    if (id === 'cashierLoginModal' && !isUserAuthenticated()) {
      syncAuthGateUi();
      return;
    }
    if (id === 'plannerManualSearchPopup') {
      plannerPopupOpen = false;
    }
    const backdrop = document.getElementById(id);
    if (!backdrop) return;
    backdrop.hidden = true;
    syncBodyModalLock();
  }

  const DEFAULT_MASTER_UNIT_LIST = ['Pcs', 'Bks', 'Kg', 'Sak', 'Karung', 'Box', 'Pack', 'Pouch', 'Dus', 'Botol', 'Tube', 'Liter'];

  function ensureUnitsInitialized() {
    if (!Array.isArray(state.units) || !state.units.length) {
      if (typeof Store.normalizeMasterUnits === 'function') {
        state.units = Store.normalizeMasterUnits(state.units, state.products);
      } else {
        state.units = DEFAULT_MASTER_UNIT_LIST.map((name, i) => ({ id: `unit_${i + 1}`, name, note: '' }));
      }
    }
    return state.units;
  }

  function getMasterUnits() {
    return ensureUnitsInitialized();
  }

  function getMasterUnitNames() {
    const seen = new Set();
    const names = [];
    getMasterUnits().forEach((u) => {
      const clean = String(u?.name || '').trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        names.push(clean);
      }
    });
    return names.length ? names : DEFAULT_MASTER_UNIT_LIST.slice();
  }

  function findMasterUnitByName(unitName) {
    const target = String(unitName || '').trim().toLowerCase();
    if (!target) return null;
    return getMasterUnits().find((u) => String(u.name || '').trim().toLowerCase() === target) || null;
  }

  function countProductsUsingUnit(unitName) {
    const target = String(unitName || '').trim().toLowerCase();
    if (!target) return 0;
    let count = 0;
    (state.products || []).forEach((p) => {
      if (!p) return;
      const usesBase = String(p.unit || '').trim().toLowerCase() === target;
      const usesConv = Array.isArray(p.units) && p.units.some((u) => String(u?.unitName || '').trim().toLowerCase() === target);
      if (usesBase || usesConv) count += 1;
    });
    return count;
  }

  function syncMasterUnitDatalist() {
    const dl = document.getElementById('unitSuggestions');
    if (!dl) return;
    dl.innerHTML = getMasterUnitNames()
      .map((u) => `<option value="${escapeHtml(u)}"></option>`)
      .join('');
  }

  function ensureSelectHasOption(selectEl, unitValue) {
    if (!selectEl) return;
    const val = String(unitValue || '').trim();
    if (!val) return;
    const exists = Array.from(selectEl.options || []).some(
      (opt) => String(opt.value).toLowerCase() === val.toLowerCase()
    );
    if (!exists && typeof document.createElement === 'function') {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = val.toUpperCase();
      if (typeof selectEl.appendChild === 'function') selectEl.appendChild(opt);
    }
    const matched = Array.from(selectEl.options || []).find(
      (opt) => String(opt.value).toLowerCase() === val.toLowerCase()
    );
    selectEl.value = matched ? matched.value : val;
  }

  function buildUnitSelectOptionsHtml(selectedUnit) {
    const val = String(selectedUnit || getMasterUnitNames()[0] || 'Pcs').trim() || 'Pcs';
    const opts = getMasterUnitNames();
    if (!opts.some((o) => o.toLowerCase() === val.toLowerCase())) {
      opts.push(val);
    }
    return opts
      .map((u) => {
        const isSel = u.toLowerCase() === val.toLowerCase();
        return `<option value="${escapeHtml(u)}" ${isSel ? 'selected' : ''}>${escapeHtml(u.toUpperCase())}</option>`;
      })
      .join('');
  }

  function populateUnitSelect(selectEl, selectedUnit) {
    if (!selectEl) return;
    const target = selectedUnit !== undefined && selectedUnit !== null ? selectedUnit : selectEl.value;
    selectEl.innerHTML = buildUnitSelectOptionsHtml(target || getMasterUnitNames()[0] || 'Pcs');
    if (target) ensureSelectHasOption(selectEl, target);
  }

  function buildProductAndMasterUnitOptionsHtml(prod, selectedUnit = '', opts = {}) {
    const fallbackConv = Math.max(0.001, Number(opts.fallbackConv) || 1);
    const baseName = String(prod?.unit || selectedUnit || 'Pcs').trim() || 'Pcs';
    const prodUnits = Array.isArray(prod?.units) && prod.units.length
      ? prod.units
      : [{ unitName: baseName, conversionQty: fallbackConv }];
    const entries = [];
    const seen = new Set();

    prodUnits.forEach((u) => {
      const uName = String(u?.unitName || '').trim();
      if (!uName) return;
      const lower = uName.toLowerCase();
      if (seen.has(lower)) return;
      seen.add(lower);
      entries.push({ unitName: uName, conversionQty: Math.max(0.001, Number(u.conversionQty) || 1) });
    });

    getMasterUnitNames().forEach((uName) => {
      const lower = uName.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        entries.push({ unitName: uName, conversionQty: 1 });
      }
    });

    const target = String(selectedUnit || entries[0]?.unitName || 'Pcs').trim();
    if (target && !seen.has(target.toLowerCase())) {
      entries.push({ unitName: target, conversionQty: fallbackConv });
    }

    return entries
      .map((u) => {
        const isSel = u.unitName.toLowerCase() === target.toLowerCase();
        const label =
          opts.showConvDetail && u.conversionQty > 1
            ? `${escapeHtml(u.unitName)} (= ${formatQty(u.conversionQty)} × ${escapeHtml(baseName)})`
            : escapeHtml(u.unitName);
        return `<option value="${escapeHtml(u.unitName)}" data-conv="${u.conversionQty}" ${isSel ? 'selected' : ''}>${label}</option>`;
      })
      .join('');
  }

  function propagateUnitRename(oldName, newName) {
    const oldLower = String(oldName || '').trim().toLowerCase();
    const cleanNew = String(newName || '').trim();
    if (!oldLower || !cleanNew || oldName === cleanNew) return 0;
    let updatedProducts = 0;

    (state.products || []).forEach((p) => {
      if (!p) return;
      let touched = false;
      if (String(p.unit || '').trim().toLowerCase() === oldLower) {
        p.unit = cleanNew;
        touched = true;
      }
      if (Array.isArray(p.units)) {
        p.units.forEach((u) => {
          if (u && String(u.unitName || '').trim().toLowerCase() === oldLower) {
            u.unitName = cleanNew;
            touched = true;
          }
        });
      }
      if (Array.isArray(p.qtyTiers)) {
        p.qtyTiers.forEach((t) => {
          if (t && String(t.unitName || '').trim().toLowerCase() === oldLower) {
            t.unitName = cleanNew;
            touched = true;
          }
        });
      }
      if (touched) updatedProducts += 1;
    });

    (posCart || []).forEach((line) => {
      if (line && String(line.unitName || '').trim().toLowerCase() === oldLower) {
        line.unitName = cleanNew;
      }
    });

    Object.keys(plannerSelection || {}).forEach((pid) => {
      const sel = plannerSelection[pid];
      if (sel && String(sel.unitName || '').trim().toLowerCase() === oldLower) {
        sel.unitName = cleanNew;
      }
    });

    (state.purchaseOrders || []).forEach((po) => {
      if (!po || (po.status !== 'PENDING' && po.status !== 'PARTIAL')) return;
      (po.items || []).forEach((it) => {
        if (it && String(it.unit || '').trim().toLowerCase() === oldLower) {
          it.unit = cleanNew;
        }
      });
    });

    return updatedProducts;
  }

  function saveMasterUnitRecord({ id = '', name = '', note = '' }) {
    const units = getMasterUnits();
    const cleanName = String(name || '').trim();
    const cleanNote = String(note || '').trim();
    if (!cleanName) {
      return { ok: false, error: 'Kode / nama satuan tidak boleh kosong.' };
    }

    const dup = units.find(
      (u) => u.id !== id && String(u.name || '').trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) {
      return { ok: false, error: `Satuan "${dup.name}" sudah ada di Master Satuan.` };
    }

    if (id) {
      const existing = units.find((u) => u.id === id);
      if (!existing) {
        return { ok: false, error: 'Data satuan tidak ditemukan.' };
      }
      const oldName = existing.name;
      existing.name = cleanName;
      existing.note = cleanNote;
      const updatedItemsCount = oldName !== cleanName ? propagateUnitRename(oldName, cleanName) : 0;
      return { ok: true, unit: existing, isEdit: true, oldName, updatedItemsCount };
    }

    const created = { id: Store.uid('unit'), name: cleanName, note: cleanNote };
    units.push(created);
    return { ok: true, unit: created, isEdit: false, oldName: '', updatedItemsCount: 0 };
  }

  function deleteMasterUnitRecord(unitId) {
    const units = getMasterUnits();
    const idx = units.findIndex((u) => u.id === unitId);
    if (idx === -1) return { ok: false, error: 'Satuan tidak ditemukan.' };
    if (units.length <= 1) {
      return { ok: false, error: 'Minimal harus ada 1 satuan aktif di Master Satuan.' };
    }
    const target = units[idx];
    const usedCount = countProductsUsingUnit(target.name);
    if (usedCount > 0) {
      return {
        ok: false,
        usedCount,
        error: `Satuan "${target.name}" masih dipakai oleh ${usedCount} item aktif sehingga tidak dapat dihapus.`,
      };
    }
    units.splice(idx, 1);
    return { ok: true, removed: target };
  }

  function refreshProductModalUnitControls(opts = {}) {
    const baseSel = document.getElementById('prodUnit');
    const rowEls = getUnitGridRows();
    const oldLower = opts.oldName ? String(opts.oldName).trim().toLowerCase() : '';
    const newName = opts.newName ? String(opts.newName).trim() : '';

    if (baseSel) {
      let nextBase = baseSel.value || getMasterUnitNames()[0] || 'Pcs';
      if (opts.overrideBaseUnit) nextBase = opts.overrideBaseUnit;
      else if (oldLower && nextBase.toLowerCase() === oldLower && newName) nextBase = newName;
      populateUnitSelect(baseSel, nextBase);
    }

    rowEls.forEach((row, idx) => {
      const nameSel = row.querySelector('.u-name');
      if (!nameSel) return;
      let nextVal = nameSel.value || 'Pcs';
      if (idx === 0 && opts.overrideBaseUnit) {
        nextVal = opts.overrideBaseUnit;
      } else if (opts.overrideRowIndex === idx && opts.overrideRowUnit) {
        nextVal = opts.overrideRowUnit;
      } else if (oldLower && nextVal.toLowerCase() === oldLower && newName) {
        nextVal = newName;
      }
      populateUnitSelect(nameSel, nextVal);
    });

    if (opts.overrideRowIndex === 0 && opts.overrideRowUnit && baseSel) {
      populateUnitSelect(baseSel, opts.overrideRowUnit);
    }

    refreshUnitGridMeta({
      renamedFrom: opts.oldName,
      renamedTo: opts.newName,
    });
  }

  function renderMasterUnits() {
    const tbody = document.getElementById('masterUnitsTableBody');
    const countInfo = document.getElementById('masterUnitCountInfo');
    if (!tbody) return;

    const searchInput = document.getElementById('masterUnitSearch');
    const q = (searchInput ? searchInput.value : '').trim().toLowerCase();
    const allUnits = getMasterUnits();
    const filtered = q
      ? allUnits.filter((u) => `${u.name} ${u.note || ''}`.toLowerCase().includes(q))
      : allUnits;

    if (countInfo) {
      countInfo.textContent = `${allUnits.length} satuan terdaftar`;
    }

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Tidak ada satuan yang cocok dengan pencarian.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((u) => {
        const usedCount = countProductsUsingUnit(u.name);
        const usedBadge =
          usedCount > 0
            ? `<span class="badge badge-compact badge-info">${usedCount} item</span>`
            : '<span class="muted">0 item</span>';
        const delDisabledTitle =
          usedCount > 0
            ? `Tidak bisa dihapus: dipakai ${usedCount} item aktif`
            : 'Hapus satuan ini';
        return `
          <tr data-unit-id="${escapeHtml(u.id)}">
            <td><strong>${escapeHtml(u.name)}</strong> <span class="muted" style="font-size:11px;">(${escapeHtml(u.name.toUpperCase())})</span></td>
            <td>${u.note ? escapeHtml(u.note) : '<span class="muted">-</span>'}</td>
            <td class="num">${usedBadge}</td>
            <td class="col-center col-actions-td is-compact-actions">
              <div class="table-actions-group">
                <button type="button" class="btn btn-sm btn-outline btn-edit-master-unit" data-id="${escapeHtml(u.id)}">${uiIconHtml('pencil', { size: 15 })}<span>Edit</span></button>
                <button type="button" class="btn btn-sm btn-danger-outline btn-icon-sm btn-del-master-unit" data-id="${escapeHtml(u.id)}" ${usedCount > 0 ? 'data-locked="1"' : ''} title="${escapeHtml(delDisabledTitle)}" aria-label="${escapeHtml(delDisabledTitle)}">${uiIconHtml('trash-2', { size: 15 })}</button>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  function openUnitModal(unitIdOrName = null, context = null) {
    unitModalContext = context || { kind: 'settings' };
    const form = document.getElementById('unitForm');
    if (!form) return;
    form.reset();

    let unitObj = null;
    if (unitIdOrName) {
      unitObj =
        getMasterUnits().find((u) => u.id === unitIdOrName) ||
        findMasterUnitByName(unitIdOrName);
    }

    const titleEl = document.getElementById('unitModalTitle');
    const idEl = document.getElementById('unitId');
    const nameEl = document.getElementById('unitNameInput');
    const noteEl = document.getElementById('unitNoteInput');
    const hintEl = document.getElementById('unitUsageHint');

    if (unitObj) {
      titleEl.textContent = `Edit Satuan "${unitObj.name}"`;
      idEl.value = unitObj.id;
      nameEl.value = unitObj.name;
      noteEl.value = unitObj.note || '';
      const usedCount = countProductsUsingUnit(unitObj.name);
      hintEl.textContent =
        usedCount > 0
          ? `Satuan ini sedang dipakai oleh ${usedCount} item aktif. Perubahan nama akan otomatis disinkronkan tanpa mengubah nilai konversi atau riwayat faktur lama.`
          : 'Satuan ini belum dipakai item mana pun.';
    } else {
      titleEl.textContent = 'Tambah Satuan Baru';
      idEl.value = '';
      nameEl.value = '';
      noteEl.value = '';
      hintEl.textContent = 'Satuan baru akan otomatis tersedia di Form Item, Tabel Konversi, Planner, PO, dan Pembelian.';
    }

    openModal('unitModal');
    setTimeout(() => {
      if (nameEl) {
        nameEl.focus();
        if (typeof nameEl.select === 'function') nameEl.select();
      }
    }, 20);
  }

  function formatUnitConversionLabel(unitName) {
    const clean = String(unitName || '').trim().toUpperCase();
    if (!clean) return '1 UNIT';
    // Hindari penulisan ganda seperti "1 1 KG" jika nama satuan sudah diawali angka (mis. "1 KG", "500 GRAM")
    if (/^\d+(?:[.,]\d+)?\s+/.test(clean)) return clean;
    return `1 ${clean}`;
  }

  function formatUnitConversionFormula(unitName, conv, baseUnitName) {
    const left = formatUnitConversionLabel(unitName);
    const qty = formatQty(Math.max(0.001, Number(conv) || 1));
    const baseUpper = String(baseUnitName || 'Pcs').trim().toUpperCase();
    return `${left} = ${qty} × ${baseUpper}`;
  }

  function createUnitRowHtml(u = {}, rowIndex = 0, baseUnitName = 'Pcs') {
    const isBase = rowIndex === 0;
    const unitName = (u.unitName || (isBase ? baseUnitName : 'Sak')).trim();
    const conv = isBase ? 1 : Math.max(0.001, Number(u.conversionQty) || 1);
    const costVal = u.unitCostPrice ?? 0;
    const sellVal = u.unitSellingPrice ?? 0;
    const convHint = isBase ? 'Basis 1' : formatUnitConversionFormula(unitName, conv, baseUnitName);
    return `
      <tr class="unit-row-grid ${isBase ? 'is-base-unit-row' : 'is-conv-unit-row'}" data-prev-unit="${escapeHtml(unitName)}">
        <td class="col-unit">
          <div class="u-name-wrap">
            <select class="u-name">${buildUnitSelectOptionsHtml(unitName)}</select>
            <button type="button" class="btn btn-outline btn-unit-inline btn-edit-row-unit" title="Edit satuan ini" aria-label="Edit satuan ini">${uiIconHtml('pencil', { size: 13 })}</button>
            <button type="button" class="btn btn-outline btn-unit-inline btn-add-row-unit" title="Tambah satuan baru">+</button>
          </div>
        </td>
        <td class="col-type">
          <span class="badge badge-compact ${isBase ? 'badge-optimal' : 'badge-info'}">${isBase ? 'Satuan Dasar' : 'Konversi'}</span>
        </td>
        <td class="num col-conv tabular-nums">
          <input type="number" class="u-conv tabular-nums" min="0.001" step="any" value="${conv}" ${isBase ? 'readonly tabindex="-1"' : ''} />
          <div class="unit-conv-hint tabular-nums">${escapeHtml(convHint)}</div>
        </td>
        <td class="col-barcode">
          <div class="u-barcode-wrap">
            <input type="text" class="u-barcode" placeholder="Barcode satuan" value="${escapeHtml(u.unitBarcode || '')}" />
            <button type="button" class="btn btn-outline btn-sm btn-gen-unit-barcode" title="Buat barcode otomatis untuk satuan ini" aria-label="Buat barcode otomatis">${uiIconHtml('zap', { size: 13 })}</button>
          </div>
        </td>
        <td class="num col-hpp tabular-nums">
          <input type="text" inputmode="decimal" class="u-cost rupiah-input tabular-nums" placeholder="Rp 0,00" value="${escapeHtml(formatRupiahInput(costVal))}" />
        </td>
        <td class="num col-sell tabular-nums">
          <div class="u-sell-wrap">
            <input type="text" inputmode="decimal" class="u-price rupiah-input tabular-nums" placeholder="Rp 0,00" value="${escapeHtml(formatRupiahInput(sellVal))}" />
            <span class="unit-sell-status" title="Status sinkronisasi harga"></span>
          </div>
        </td>
        <td class="col-center col-action">
          ${isBase ? `<span class="unit-lock-indicator" title="Satuan dasar terkunci" aria-label="Satuan dasar terkunci">${uiIconHtml('lock', { size: 14, cls: 'ui-icon-muted' })}</span>` : `<button type="button" class="btn-icon btn-del-unit" title="Hapus satuan konversi" aria-label="Hapus satuan konversi">${uiIconHtml('trash-2', { size: 15 })}</button>`}
        </td>
      </tr>`;
  }

  function getUnitGridRows() {
    return [...document.querySelectorAll('#prodUnitsList tr.unit-row-grid')];
  }

  function getBaseUnitMetricsFromGrid() {
    const rows = getUnitGridRows();
    const baseRow = rows[0];
    if (!baseRow) return { costPrice: 0, sellPrice: 0 };
    const costEl = baseRow.querySelector('.u-cost');
    const sellEl = baseRow.querySelector('.u-price');
    return {
      costPrice: Math.max(0, parseRupiah(costEl ? costEl.value : 0)),
      sellPrice: Math.max(0, parseRupiah(sellEl ? sellEl.value : 0)),
    };
  }

  function getSelectedProductPricingMode() {
    const checked = document.querySelector('input[name="prodPricingMode"]:checked');
    return checked ? checked.value : 'SINGLE';
  }

  function setSelectedProductPricingMode(mode) {
    const target = mode === 'UNIT' || mode === 'QTY_TIER' ? mode : 'SINGLE';
    document.querySelectorAll('input[name="prodPricingMode"]').forEach((r) => {
      r.checked = r.value === target;
    });
    const tierPanel = document.getElementById('prodQtyTierPanel');
    if (tierPanel) tierPanel.hidden = target !== 'QTY_TIER';
    refreshUnitGridMeta();
  }

  function refreshUnitGridMeta(opts = {}) {
    const baseSel = document.getElementById('prodUnit');
    const baseUnit = (baseSel && baseSel.value ? baseSel.value : 'Pcs').trim() || 'Pcs';
    const stockUnitLbl = document.getElementById('prodStockUnitLabel');
    if (stockUnitLbl) stockUnitLbl.textContent = baseUnit;

    const mode = getSelectedProductPricingMode();
    const rows = getUnitGridRows();
    const convSummaries = [];
    rows.forEach((row, idx) => {
      const nameSel = row.querySelector('.u-name');
      const convIn = row.querySelector('.u-conv');
      const hintEl = row.querySelector('.unit-conv-hint');
      const sellStatusEl = row.querySelector('.unit-sell-status');
      if (idx === 0 && nameSel && nameSel.value.toLowerCase() !== baseUnit.toLowerCase()) {
        ensureSelectHasOption(nameSel, baseUnit);
      }
      const uName = (nameSel ? nameSel.value : baseUnit).trim() || baseUnit;
      row.dataset.prevUnit = uName;
      const conv = idx === 0 ? 1 : Math.max(0.001, Number(convIn ? convIn.value : 1) || 1);
      if (hintEl) {
        hintEl.textContent = idx === 0 ? 'Basis 1' : formatUnitConversionFormula(uName, conv, baseUnit);
      }
      if (sellStatusEl) {
        if (idx === 0) {
          sellStatusEl.innerHTML = uiIconHtml(mode === 'QTY_TIER' ? 'bar-chart-3' : 'check', { size: 13, cls: 'ui-icon-muted' });
          sellStatusEl.title = mode === 'QTY_TIER' ? 'Harga dasar (tier grosir aktif)' : 'Harga jual satuan dasar';
        } else {
          sellStatusEl.innerHTML = uiIconHtml(mode === 'UNIT' ? 'pencil' : mode === 'QTY_TIER' ? 'bar-chart-3' : 'link', { size: 13, cls: 'ui-icon-muted' });
          sellStatusEl.title =
            mode === 'UNIT'
              ? 'Harga per satuan aktif'
              : mode === 'QTY_TIER'
                ? 'Mengikuti aturan grosir satuan ini atau harga satuan'
                : 'Sinkron proporsional dengan satuan dasar';
        }
      }
      if (idx > 0 && conv > 1) {
        convSummaries.push(formatUnitConversionFormula(uName, conv, baseUnit));
      }
    });

    if (!opts.skipTierSync) {
      syncQtyTierBlocksWithGrid(opts);
    }

    const allowBox = document.getElementById('prodAutoRepackBox');
    const allowCb = document.getElementById('prodAllowRepack');
    const allowHint = document.getElementById('prodAllowRepackHint');
    const hasMulti = rows.length > 1;
    if (allowCb) {
      allowCb.disabled = !hasMulti;
      if (!hasMulti) {
        allowCb.checked = false;
      } else if (opts.autoEnableOnAdd) {
        allowCb.checked = true;
      }
    }
    if (allowBox) {
      allowBox.classList.toggle('is-enabled', Boolean(hasMulti && allowCb && allowCb.checked));
    }
    if (allowHint) {
      allowHint.textContent = hasMulti
        ? (convSummaries.length
            ? `Otomatis memecah ${convSummaries.join(', ')} di menu stok tanpa perlu bikin 2 SKU terpisah.`
            : `Item memiliki ${rows.length} satuan terhubung dalam master SKU ini.`)
        : 'Tambahkan minimal 1 satuan konversi (misal SAK = 25) untuk mengaktifkan Buka Karung / Repack pada SKU ini.';
    }
  }

  function renderUnitGridRows(unitRows, baseUnitName) {
    const listEl = document.getElementById('prodUnitsList');
    if (!listEl) return;
    const rows = Array.isArray(unitRows) && unitRows.length
      ? unitRows
      : [{ unitName: baseUnitName || 'Pcs', conversionQty: 1, unitBarcode: '', unitCostPrice: 0, unitSellingPrice: 0 }];
    listEl.innerHTML = rows.map((u, idx) => createUnitRowHtml(u, idx, baseUnitName)).join('');
    refreshUnitGridMeta({ skipTierSync: true });
  }

  function getActiveProductUnitEntriesForTiers() {
    const baseSel = document.getElementById('prodUnit');
    const fallbackBase = (baseSel && baseSel.value ? baseSel.value : getMasterUnitNames()[0] || 'Pcs').trim() || 'Pcs';
    const rows = getUnitGridRows();
    if (!rows.length) {
      const baseSell = getBaseUnitMetricsFromGrid().sellPrice;
      return [{ index: 0, roleLabel: 'Satuan Dasar', unitName: fallbackBase, conv: 1, sellPrice: baseSell }];
    }
    const entries = [];
    const seen = new Set();
    rows.forEach((row, idx) => {
      const uName = ((row.querySelector('.u-name')?.value || (idx === 0 ? fallbackBase : '')) + '').trim() || fallbackBase;
      const lower = uName.toLowerCase();
      if (seen.has(lower)) return;
      seen.add(lower);
      const conv = idx === 0 ? 1 : Math.max(0.001, Number(row.querySelector('.u-conv')?.value) || 1);
      const sellPrice = Math.max(0, parseRupiah(row.querySelector('.u-price')?.value || 0));
      entries.push({
        index: idx,
        roleLabel: idx === 0 ? 'Satuan Dasar' : `Konversi ${idx}`,
        unitName: uName,
        conv,
        sellPrice,
      });
    });
    return entries;
  }

  function buildQtyTierUnitSelectHtml(selectedUnit, activeUnitEntries) {
    const entries = Array.isArray(activeUnitEntries) && activeUnitEntries.length
      ? activeUnitEntries
      : getActiveProductUnitEntriesForTiers();
    const names = entries.map((e) => e.unitName);
    const target = String(selectedUnit || names[0] || 'Pcs').trim();
    if (target && !names.some((n) => n.toLowerCase() === target.toLowerCase())) {
      names.push(target);
    }
    return names
      .map((uName) => {
        const isSel = uName.toLowerCase() === target.toLowerCase();
        return `<option value="${escapeHtml(uName)}" ${isSel ? 'selected' : ''}>${escapeHtml(uName.toUpperCase())}</option>`;
      })
      .join('');
  }

  function createQtyTierRowHtml(t = {}, unitLabel = 'Pcs', activeUnitEntries = null) {
    const rowUnit = String(t.unitName || unitLabel || 'Pcs').trim() || 'Pcs';
    const minVal = t.minQty !== undefined && t.minQty !== null && t.minQty !== '' ? t.minQty : '';
    const priceVal = t.price !== undefined && t.price !== null && t.price !== '' ? formatRupiahInput(t.price) : '';
    return `
      <div class="qty-tier-row">
        <div class="qty-tier-qty-wrap">
          <span class="muted" style="white-space:nowrap;">Min</span>
          <input type="number" min="0.01" step="any" class="qt-min tabular-nums" placeholder="1" value="${escapeHtml(minVal)}" />
          <select class="qt-unit">${buildQtyTierUnitSelectHtml(rowUnit, activeUnitEntries)}</select>
        </div>
        <input type="text" inputmode="decimal" class="qt-price rupiah-input tabular-nums" placeholder="Harga Tier (mis. Rp 19.000,00)" value="${escapeHtml(priceVal)}" />
        <button type="button" class="btn-icon btn-del-qty-tier" title="Hapus tier harga" aria-label="Hapus tier harga">${uiIconHtml('x', { size: 15 })}</button>
      </div>`;
  }

  function readQtyTierDraftsFromDom() {
    const rows = [...document.querySelectorAll('#prodQtyTiersList .qty-tier-row')];
    return rows.map((row) => {
      const unitVal = (row.querySelector('.qt-unit')?.value || '').trim();
      const minRaw = row.querySelector('.qt-min')?.value ?? '';
      const priceRaw = (row.querySelector('.qt-price')?.value || '').trim();
      const priceVal = /\d/.test(priceRaw) ? Math.max(0, parseRupiah(priceRaw)) : '';
      return {
        unitName: unitVal,
        minQty: minRaw,
        price: priceVal,
      };
    });
  }

  function renderQtyTierBlocks(tierDrafts, fallbackBaseUnit = 'Pcs') {
    const listEl = document.getElementById('prodQtyTiersList');
    if (!listEl) return;
    const entries = getActiveProductUnitEntriesForTiers();
    const baseEntry = entries[0] || { unitName: fallbackBaseUnit || 'Pcs', conv: 1, sellPrice: 0 };
    const baseUnitName = baseEntry.unitName;

    const drafts = (Array.isArray(tierDrafts) ? tierDrafts : []).map((t) => ({
      unitName: String(t?.unitName || baseUnitName).trim() || baseUnitName,
      minQty: t?.minQty !== undefined && t?.minQty !== null ? t.minQty : '',
      price: t?.price !== undefined && t?.price !== null ? t.price : '',
    }));

    const blocksHtml = entries
      .map((entry, idx) => {
        const entryLower = entry.unitName.toLowerCase();
        const unitTiers = drafts.filter((d) => String(d.unitName || baseUnitName).trim().toLowerCase() === entryLower);
        const convMeta =
          idx === 0
            ? 'Basis 1'
            : formatUnitConversionFormula(entry.unitName, entry.conv, baseUnitName);
        const rowsHtml = unitTiers.length
          ? unitTiers.map((t) => createQtyTierRowHtml(t, entry.unitName, entries)).join('')
          : `<div class="qty-tier-empty">Belum ada tier grosir khusus untuk <strong>${escapeHtml(entry.unitName.toUpperCase())}</strong> (memakai harga satuan ${formatRupiah(entry.sellPrice)}). Klik <strong>Tambah Tier / Aturan Harga</strong> untuk menambah aturan jumlah.</div>`;

        return `
          <div class="qty-tier-unit-block ${idx === 0 ? 'is-base-block' : ''}" data-unit-group="${escapeHtml(entry.unitName)}">
            <div class="qty-tier-block-head">
              <div class="qty-tier-block-title">
                <span class="badge badge-compact ${idx === 0 ? 'badge-optimal' : 'badge-info'}">${escapeHtml(entry.roleLabel)}</span>
                <strong>${escapeHtml(entry.unitName.toUpperCase())}</strong>
                <span class="muted">(${escapeHtml(convMeta)})</span>
              </div>
              <button type="button" class="btn btn-xs btn-outline btn-add-tier-for-unit" data-unit-name="${escapeHtml(entry.unitName)}">${uiIconHtml('plus', { size: 15 })}<span>Tambah Tier / Aturan Harga</span></button>
            </div>
            <div class="qty-tier-rows">
              ${rowsHtml}
            </div>
          </div>`;
      })
      .join('');

    listEl.innerHTML = blocksHtml;
  }

  function renderQtyTierRows(tiers, unitLabel) {
    const parsed = parseQtyTiers(tiers, unitLabel || 'Pcs');
    renderQtyTierBlocks(parsed, unitLabel || 'Pcs');
  }

  function syncQtyTierBlocksWithGrid(opts = {}) {
    const entries = getActiveProductUnitEntriesForTiers();
    const baseUnitName = entries[0]?.unitName || 'Pcs';
    const activeNamesLower = new Set(entries.map((e) => e.unitName.toLowerCase()));
    const renamedFromLower = opts.renamedFrom ? String(opts.renamedFrom).trim().toLowerCase() : '';
    const renamedTo = opts.renamedTo ? String(opts.renamedTo).trim() : '';
    const removedLower = opts.removedUnitName ? String(opts.removedUnitName).trim().toLowerCase() : '';

    let drafts = readQtyTierDraftsFromDom();
    if (renamedFromLower && renamedTo) {
      drafts = drafts.map((d) =>
        String(d.unitName || '').trim().toLowerCase() === renamedFromLower
          ? Object.assign({}, d, { unitName: renamedTo })
          : d
      );
    }
    if (removedLower) {
      drafts = drafts.filter((d) => String(d.unitName || '').trim().toLowerCase() !== removedLower);
    }
    drafts = drafts.filter((d) => activeNamesLower.has(String(d.unitName || baseUnitName).trim().toLowerCase()));

    renderQtyTierBlocks(drafts, baseUnitName);
  }

  function syncQtyTierUnitLabels(opts = {}) {
    syncQtyTierBlocksWithGrid(opts);
  }

  const PRODUCT_TAB_LABELS = {
    general: 'Data Umum',
    pricing: 'Satuan & Harga Jual',
    stock: 'Stok & Planner',
  };

  function setProductModalTab(tabKey = 'general') {
    const modal = document.getElementById('productModal');
    if (!modal) return;
    const targetKey = PRODUCT_TAB_LABELS[tabKey] ? tabKey : 'general';
    modal.querySelectorAll('.prod-modal-tab').forEach((btn) => {
      const active = btn.dataset.prodTab === targetKey;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    modal.querySelectorAll('.prod-tab-pane').forEach((pane) => {
      const active = pane.dataset.prodPane === targetKey;
      pane.classList.toggle('active', active);
    });
    const contentEl = document.getElementById('prodModalContent');
    if (contentEl) contentEl.scrollTop = 0;
  }

  function updateModalPlannerPreview() {
    const basePrices = getBaseUnitMetricsFromGrid();
    const fakeProd = {
      stock: Number(document.getElementById('prodStock').value) || 0,
      avgDailySales: Number(document.getElementById('prodAvgDailySales').value) || 0,
      leadTimeDays: Number(document.getElementById('prodLeadTime').value) || 0,
      targetCoverDays: document.getElementById('prodTargetDays').value,
      safetyStock: document.getElementById('prodSafetyStock').value,
      costPrice: basePrices.costPrice,
      sellPrice: basePrices.sellPrice,
      expiryDate: document.getElementById('prodExpiry').value,
    };
    const m = Planner.calculateProductMetrics(fakeProd, state.settings, 0);
    const statusCls =
      m.status === 'CRITICAL'
        ? 'status-critical'
        : m.status === 'REORDER'
          ? 'status-reorder'
          : m.status === 'OPTIMAL'
            ? 'status-optimal'
            : '';
    document.getElementById('modalPlannerPreview').innerHTML = `
      <strong>Simulasi Planner:</strong>
      <span class="planner-pill-badge">Safety: <strong>${m.safetyStock}</strong></span>
      <span class="planner-pill-badge">ROP: <strong>${m.reorderPoint}</strong></span>
      <span class="planner-pill-badge">Max: <strong>${m.maxStock}</strong></span>
      <span class="planner-pill-badge ${statusCls}">Status: <strong>${m.statusLabel}</strong></span>
      ${m.recommendedOrderQty > 0 ? `<span class="planner-pill-badge status-reorder">Saran Beli: <strong>${m.recommendedOrderQty}</strong></span>` : ''}
    `;
  }

  function openProductModal(productId = null, duplicateFromId = null) {
    const form = document.getElementById('productForm');
    form.reset();
    document.getElementById('prodId').value = '';
    setProductModalTab('general');
    const supDisplayEl = document.getElementById('prodActiveSupplierDisplay');
    const unitSelect = document.getElementById('prodUnit');
    const parentSelect = document.getElementById('prodParentId');
    parentSelect.innerHTML =
      '<option value="">(Tidak Ada / Produk Utama)</option>' +
      state.products
        .filter((x) => x.id !== productId)
        .map((x) => `<option value="${x.id}">${escapeHtml(x.name)}</option>`)
        .join('');

    const sourceId = productId || duplicateFromId;
    const saveMoreBtn = document.getElementById('btnSaveAndAddMore');
    const flexEl = document.getElementById('prodFlexiblePrice');
    const allowRepackEl = document.getElementById('prodAllowRepack');

    if (sourceId) {
      const p = state.products.find((x) => x.id === sourceId);
      if (!p) return;
      document.getElementById('productModalTitle').textContent = productId ? 'Edit Item / Produk' : 'Duplikasi Item Baru';
      saveMoreBtn.hidden = Boolean(productId);
      document.getElementById('prodId').value = productId ? p.id : '';
      document.getElementById('prodSku').value = productId ? p.sku : `${p.sku}-COPY`;
      document.getElementById('prodBarcode').value = productId ? p.barcode || '' : '';
      document.getElementById('prodName').value = productId ? p.name : `${p.name} (Salinan)`;
      document.getElementById('prodCategory').value = p.category;
      document.getElementById('prodBrand').value = p.brand || '';
      if (supDisplayEl) {
        supDisplayEl.value =
          p.supplier && p.supplier !== 'Tanpa Supplier'
            ? p.supplier
            : 'Belum ada transaksi pembelian';
      }
      populateUnitSelect(unitSelect, p.unit || 'Pcs');
      document.getElementById('prodStock').value = productId ? p.stock : 0;
      document.getElementById('prodAvgDailySales').value = p.avgDailySales;
      document.getElementById('prodLeadTime').value = p.leadTimeDays;
      document.getElementById('prodTargetDays').value = p.targetCoverDays || '';
      document.getElementById('prodSafetyStock').value = p.safetyStock !== undefined && p.safetyStock !== null ? p.safetyStock : '';
      const lowModeEl = document.getElementById('prodLowStockMode');
      if (lowModeEl) lowModeEl.value = p.lowStockMode || 'hybrid';
      const manualMinEl = document.getElementById('prodManualMinStock');
      if (manualMinEl) manualMinEl.value = p.manualMinStock !== undefined && p.manualMinStock !== null ? p.manualMinStock : '';
      document.getElementById('prodHppMethod').value = p.hppMethod || 'FEFO';
      setSelectedProductPricingMode(p.pricingMode || 'SINGLE');
      if (flexEl) flexEl.checked = Boolean(p.flexiblePrice);
      document.getElementById('prodRack').value = p.rack || '';
      document.getElementById('prodExpiry').value = p.expiryDate || '';
      document.getElementById('prodParentId').value = p.parentId || '';
      document.getElementById('prodIsRepack').checked = Boolean(p.isRepack);
      document.getElementById('prodKeywordsAi').value = p.keywordsAi || '';
      document.getElementById('prodNotes').value = p.notes || '';
      const rawUnits = (p.units || []).length
        ? p.units.map((u, idx) =>
            Object.assign({}, u, {
              unitCostPrice:
                u.unitCostPrice !== undefined && u.unitCostPrice !== null
                  ? u.unitCostPrice
                  : Planner.roundCurrency((Number(p.costPrice) || 0) * (idx === 0 ? 1 : Number(u.conversionQty) || 1)),
            })
          )
        : [
            {
              unitName: p.unit || 'Pcs',
              conversionQty: 1,
              unitBarcode: p.barcode || p.sku,
              unitCostPrice: p.costPrice || 0,
              unitSellingPrice: p.sellPrice || 0,
            },
          ];
      if (allowRepackEl) {
        allowRepackEl.checked =
          rawUnits.length > 1 &&
          (p.allowRepack !== undefined ? Boolean(p.allowRepack) : rawUnits.some((u) => Number(u.conversionQty) > 1));
      }
      renderUnitGridRows(rawUnits, p.unit || 'Pcs');
      renderQtyTierRows(p.qtyTiers, p.unit || 'Pcs');
    } else {
      document.getElementById('productModalTitle').textContent = 'Tambah Item Baru';
      saveMoreBtn.hidden = false;
      if (supDisplayEl) {
        supDisplayEl.value = 'Otomatis dari Daftar Pembelian / Batch FIFO';
      }
      document.getElementById('prodStock').value = 0;
      document.getElementById('prodAvgDailySales').value = 1;
      document.getElementById('prodLeadTime').value = 2;
      const newLowModeEl = document.getElementById('prodLowStockMode');
      if (newLowModeEl) newLowModeEl.value = 'hybrid';
      const newManualMinEl = document.getElementById('prodManualMinStock');
      if (newManualMinEl) newManualMinEl.value = '';
      populateUnitSelect(unitSelect, 'Pcs');
      setSelectedProductPricingMode('SINGLE');
      if (flexEl) flexEl.checked = false;
      if (allowRepackEl) allowRepackEl.checked = false;
      renderUnitGridRows(
        [{ unitName: 'Pcs', conversionQty: 1, unitBarcode: '', unitCostPrice: 0, unitSellingPrice: 0 }],
        'Pcs'
      );
      renderQtyTierRows([], 'Pcs');
    }
    updateModalPlannerPreview();
    openModal('productModal');
  }

  function getStockCardMethodBadgeClass(method) {
    const m = String(method || 'FEFO').toUpperCase();
    if (m === 'FIFO') return 'is-fifo';
    if (m === 'LIFO') return 'is-lifo';
    if (m === 'AVERAGE') return 'is-average';
    return 'is-fefo';
  }

  function getStockCardTypeLabel(type) {
    const map = {
      PURCHASE: 'Pembelian',
      PO_RECEIVE: 'Terima PO',
      INITIAL_BATCH: 'Stok Awal Batch',
      SALE: 'Penjualan POS',
      REPACK_IN: 'Repack Masuk',
      REPACK_OUT: 'Repack Keluar',
      OPNAME: 'Stok Opname',
      DAMAGED: 'Rusak / Bocor',
      EXPIRED: 'Kedaluwarsa',
      INTERNAL: 'Pemakaian Internal',
    };
    return map[type] || type || 'Mutasi';
  }

  function getStockCardTypeCategory(type) {
    if (type === 'PURCHASE' || type === 'PO_RECEIVE' || type === 'INITIAL_BATCH') return 'IN';
    if (type === 'SALE' || type === 'DAMAGED' || type === 'EXPIRED' || type === 'INTERNAL') return 'OUT';
    if (type === 'REPACK_IN' || type === 'REPACK_OUT') return 'REPACK';
    if (type === 'OPNAME') return 'OPNAME';
    return 'OTHER';
  }

  function buildStockCardTimeline(product) {
    const method = (product.hppMethod || 'FEFO').toUpperCase();
    const baseUnit = product.unit || 'Pcs';
    const logged = (state.movements || [])
      .filter((m) => m.productId === product.id && m.type !== 'PO_CREATE')
      .map((m) => Object.assign({}, m));

    const knownBatchKeys = new Set();
    logged.forEach((m) => {
      if (m.batchId) knownBatchKeys.add(m.batchId);
      if (m.batchCode && m.batchCode !== '-' && m.qtyIn > 0) knownBatchKeys.add(`code:${m.batchCode}`);
    });

    // Sertakan batch awal / pembelian yang belum memiliki log movement agar riwayat kartu stok utuh
    const synthesized = [];
    (state.productBatches || [])
      .filter((b) => b.productId === product.id)
      .forEach((b) => {
        if (knownBatchKeys.has(b.id) || (b.batchCode && knownBatchKeys.has(`code:${b.batchCode}`))) return;
        const qtyIn = Store.roundQty(Number(b.initialQty ?? b.remainingQty) || 0);
        if (qtyIn <= 0) return;
        let purMatch = null;
        let purItem = null;
        if (b.purchaseId) {
          purMatch = (state.purchases || []).find((pur) => pur.id === b.purchaseId);
          purItem = purMatch?.items?.find((it) => it.productId === product.id && (it.batchId === b.id || it.batchCode === b.batchCode));
        }
        const dt = (purMatch?.purchaseDate || b.receivedAt || Store.todayIso()) + 'T08:00:00.000Z';
        const txUnit = purItem?.unitName || baseUnit;
        const conv = Math.max(0.001, Number(purItem?.conversionQty) || 1);
        const txQty = purItem?.qty !== undefined ? purItem.qty : Store.roundQty(qtyIn / conv);
        const baseCost = Number(b.buyPrice) || Number(product.costPrice) || 0;
        const txPrice = purItem?.buyPrice !== undefined ? Number(purItem.buyPrice) : Planner.roundCurrency(baseCost * conv);
        synthesized.push({
          id: `syn_${b.id}`,
          timestamp: dt,
          type: purMatch ? (purMatch.poNumber ? 'PO_RECEIVE' : 'PURCHASE') : 'INITIAL_BATCH',
          refNo: purMatch?.poNumber || purMatch?.transactionNo || b.batchCode,
          productId: product.id,
          batchId: b.id,
          batchCode: b.batchCode,
          expiryDate: b.expiryDate || '',
          unitName: txUnit,
          txQty,
          conversionQty: conv,
          supplierName: purMatch?.supplierName || product.supplier || '',
          txPrice,
          txBasePrice: baseCost,
          hppMethod: method,
          qtyIn,
          qtyOut: 0,
          delta: qtyIn,
          createdBy: purMatch?.createdBy || 'Sistem',
          note: purMatch ? `Pembelian ${purMatch.transactionNo}` : `Batch Awal (${b.batchCode})`,
          _synthesized: true,
        });
      });

    const combined = [...synthesized, ...logged].sort((a, b) =>
      String(a.timestamp || '').localeCompare(String(b.timestamp || ''))
    );

    // Simulasi HPP & layer virtual untuk baris lama yang belum memiliki hppCalc / afterHpp
    let vStock = 0;
    let vAvgHpp = Number(product.costPrice) || 0;
    const vLayers = [];

    return combined.map((row) => {
      const r = Object.assign({}, row);
      const delta = Number(r.delta) || 0;
      const prevStock = r.prevStock !== null && r.prevStock !== undefined ? r.prevStock : vStock;
      const prevHpp = r.prevHpp !== null && r.prevHpp !== undefined ? r.prevHpp : vAvgHpp;
      const afterStock = r.afterStock !== undefined && r.afterStock !== null ? r.afterStock : Store.roundQty(Math.max(0, prevStock + delta));

      if (delta > 0) {
        const inBase = r.txBasePrice !== null && r.txBasePrice !== undefined ? Number(r.txBasePrice) : prevHpp;
        const bInfo = {
          batchCode: r.batchCode || '-',
          receivedAt: String(r.timestamp || '').slice(0, 10),
          expiryDate: r.expiryDate || '',
          qty: delta,
          buyPrice: inBase,
          remaining: delta,
        };
        vLayers.push(bInfo);

        if (!r.hppCalc) {
          if (method === 'AVERAGE') {
            const avgRes = Store.computeWeightedAverageCost(prevStock, prevHpp, delta, inBase);
            r.hppCalc = { kind: 'AVERAGE_IN', avgFormula: avgRes };
            if (r.afterHpp === null || r.afterHpp === undefined) r.afterHpp = avgRes.newAvgCost;
          } else {
            r.hppCalc = { kind: `${method}_IN`, layers: [bInfo] };
            if (r.afterHpp === null || r.afterHpp === undefined) {
              r.afterHpp = method === 'FIFO' && vLayers.length > 1 ? vLayers[0].buyPrice : inBase;
            }
          }
        }
      } else if (delta < 0) {
        const qtyOut = Math.abs(delta);
        if (!r.hppCalc) {
          if (method === 'AVERAGE') {
            r.hppCalc = {
              kind: 'AVERAGE_OUT',
              costSnapshot: prevHpp,
              qtyOut,
              totalCost: Planner.roundCurrency(qtyOut * prevHpp),
            };
            if (r.afterHpp === null || r.afterHpp === undefined) r.afterHpp = prevHpp;
          } else {
            const ordered = vLayers
              .filter((l) => l.remaining > 0)
              .sort((a, b) => {
                if (method === 'LIFO') return String(b.receivedAt).localeCompare(String(a.receivedAt));
                if (method === 'FEFO' && a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate);
                return String(a.receivedAt).localeCompare(String(b.receivedAt));
              });
            let rem = qtyOut;
            let tot = 0;
            const taken = [];
            for (const lay of ordered) {
              if (rem <= 1e-6) break;
              const tk = Store.roundQty(Math.min(lay.remaining, rem));
              lay.remaining = Store.roundQty(lay.remaining - tk);
              rem = Store.roundQty(rem - tk);
              tot += tk * lay.buyPrice;
              taken.push({
                batchCode: lay.batchCode,
                receivedAt: lay.receivedAt,
                expiryDate: lay.expiryDate,
                qty: tk,
                buyPrice: lay.buyPrice,
                afterRemaining: lay.remaining,
              });
            }
            const snap = qtyOut > 0 ? Math.round((tot / qtyOut) * 100) / 100 : prevHpp;
            r.hppCalc = { kind: `${method}_OUT`, costSnapshot: snap, totalCost: Planner.roundCurrency(tot), qtyOut, layers: taken };
            if (r.afterHpp === null || r.afterHpp === undefined) {
              const nextTop = ordered.find((l) => l.remaining > 0);
              r.afterHpp = nextTop ? nextTop.buyPrice : snap;
            }
          }
        }
      }

      if (r.afterHpp === null || r.afterHpp === undefined) {
        r.afterHpp = prevHpp;
      }
      r.prevStock = prevStock;
      r.prevHpp = prevHpp;
      r.afterStock = afterStock;
      vStock = afterStock;
      vAvgHpp = r.afterHpp;
      return r;
    });
  }

  function renderHppCalculationDetail(row, baseUnit, productMethod) {
    const method = String(row.hppMethod || productMethod || 'FEFO').toUpperCase();
    const calc = row.hppCalc;
    const baseU = String(baseUnit || 'Pcs').toUpperCase();
    if (!calc) {
      return `<div class="muted">HPP aktif: <strong>${formatRupiah(row.afterHpp)}/${escapeHtml(baseU)}</strong></div>`;
    }

    if (calc.avgFormula) {
      const f = calc.avgFormula;
      const summaryTxt = `HPP Rata-rata: ${formatRupiah(f.prevCost)} → <strong>${formatRupiah(f.newAvgCost)}/${escapeHtml(baseU)}</strong>`;
      return `
        <details class="sc-calc-details">
          <summary>${uiIconHtml('calculator', { size: 14, cls: 'ui-icon-muted' })} <span>${summaryTxt}</span></summary>
          <div class="sc-calc-box tabular-nums">
            <div><strong>Rumus AVERAGE Tertimbang:</strong></div>
            <div>((Stok Lama × HPP Lama) + (Qty Masuk × Harga Beli Baru)) ÷ Total Qty</div>
            <div class="sc-avg-formula tabular-nums">((${formatQty(f.prevQty)} × ${formatRupiah(f.prevCost)}) + (${formatQty(f.inQty)} × ${formatRupiah(f.inBaseCost)})) ÷ ${formatQty(f.totalQty)} = <strong>${formatRupiah(f.newAvgCost)}</strong> / ${escapeHtml(baseU)}</div>
          </div>
        </details>`;
    }

    if (calc.kind === 'AVERAGE_OUT') {
      return `
        <details class="sc-calc-details">
          <summary>${uiIconHtml('calculator', { size: 14, cls: 'ui-icon-muted' })} <span>Keluar @ HPP Rata-rata <strong>${formatRupiah(calc.costSnapshot)}/${escapeHtml(baseU)}</strong></span></summary>
          <div class="sc-calc-box tabular-nums">
            <div>Metode <strong>AVERAGE</strong> menggunakan HPP berjalan saat transaksi:</div>
            <div class="sc-avg-formula tabular-nums">${formatQty(calc.qtyOut)} ${escapeHtml(baseU)} × ${formatRupiah(calc.costSnapshot)} = Total HPP <strong>${formatRupiah(calc.totalCost)}</strong></div>
          </div>
        </details>`;
    }

    const layers = Array.isArray(calc.layers) ? calc.layers : [];
    const isOut = (Number(row.delta) || 0) < 0;
    const orderDesc =
      method === 'LIFO'
        ? 'Urutan LIFO (Batch terbaru terpakai lebih dulu)'
        : method === 'FIFO'
          ? 'Urutan FIFO (Batch terawal terpakai lebih dulu)'
          : method === 'FEFO'
            ? 'Urutan FEFO (Expired terdekat terpakai lebih dulu)'
            : `Metode ${method}`;

    if (isOut && layers.length) {
      const summaryTxt = `${method}: ${layers.length} batch • HPP ${formatRupiah(calc.costSnapshot)}/${escapeHtml(baseU)}`;
      const itemsHtml = layers
        .map((l) => {
          const dtTag = l.receivedAt ? `masuk ${escapeHtml(l.receivedAt)}` : l.expiryDate ? `exp ${escapeHtml(l.expiryDate)}` : '';
          const supTag = l.supplierName ? ` • ${escapeHtml(l.supplierName)}` : '';
          return `<li>Batch <strong>${escapeHtml(l.batchCode || '-')}</strong>${dtTag || supTag ? ` (${[dtTag, l.supplierName ? escapeHtml(l.supplierName) : ''].filter(Boolean).join(', ')})` : ''} @ ${formatRupiah(l.buyPrice)}: terpakai <strong>${formatQty(l.qty)} ${escapeHtml(baseU)}</strong>${l.afterRemaining !== undefined ? `, sisa batch <strong>${formatQty(l.afterRemaining)} ${escapeHtml(baseU)}</strong>` : ''}</li>`;
        })
        .join('');
      return `
        <details class="sc-calc-details">
          <summary>${uiIconHtml('package', { size: 14, cls: 'ui-icon-muted' })} <span>${summaryTxt}</span></summary>
          <div class="sc-calc-box">
            <div><strong>${escapeHtml(orderDesc)}:</strong></div>
            <ul class="sc-layer-list">${itemsHtml}</ul>
            <div style="margin-top:0.25rem;">HPP Keluar Rata-rata: <strong>${formatRupiah(calc.costSnapshot)}/${escapeHtml(baseU)}</strong> (Total HPP: <strong>${formatRupiah(calc.totalCost)}</strong>)</div>
          </div>
        </details>`;
    }

    if (!isOut && layers.length) {
      const l = layers[0];
      const summaryTxt = `Masuk Batch ${escapeHtml(l.batchCode || '-')} @ ${formatRupiah(l.buyPrice)}/${escapeHtml(baseU)}`;
      return `
        <details class="sc-calc-details">
          <summary>${uiIconHtml('download', { size: 14, cls: 'ui-icon-muted' })} <span>${summaryTxt}</span></summary>
          <div class="sc-calc-box">
            <div><strong>Layer Stok Masuk (${escapeHtml(method)}):</strong></div>
            <div>Batch <strong>${escapeHtml(l.batchCode || '-')}</strong>${l.receivedAt ? ` (masuk ${escapeHtml(l.receivedAt)})` : ''}${l.expiryDate ? ` &bull; Exp ${escapeHtml(l.expiryDate)}` : ''} sebanyak <strong>+${formatQty(l.qty)} ${escapeHtml(baseU)}</strong> @ <strong>${formatRupiah(l.buyPrice)}/${escapeHtml(baseU)}</strong>.</div>
          </div>
        </details>`;
    }

    return `<div class="muted">${escapeHtml(orderDesc)} &bull; HPP ${formatRupiah(row.afterHpp)}/${escapeHtml(baseU)}</div>`;
  }

  let currentStockCardProductId = null;

  function renderStockCardBody() {
    const p = state.products.find((x) => x.id === currentStockCardProductId);
    const bodyEl = document.getElementById('stockCardBody');
    if (!p || !bodyEl) return;

    const method = (p.hppMethod || 'FEFO').toUpperCase();
    const baseUnit = p.unit || 'Pcs';
    const baseUpper = baseUnit.toUpperCase();

    const dateFrom = document.getElementById('scDateFrom')?.value || '';
    const dateTo = document.getElementById('scDateTo')?.value || '';
    const typeFilter = document.getElementById('scTypeFilter')?.value || 'ALL';

    const orderedBatches =
      typeof Store.getProductBatchesByMethod === 'function'
        ? Store.getProductBatchesByMethod(state, p)
        : Store.getProductBatchesFefo(state, p.id);
    const allProductBatches = orderedBatches.length
      ? orderedBatches
      : (state.productBatches || []).filter((b) => b.productId === p.id);

    const batchRows = allProductBatches.length
      ? allProductBatches
          .map((b, idx) => {
            const d = Planner.daysBetweenToday(b.expiryDate);
            const expTag =
              d === null
                ? '-'
                : d <= 0
                  ? '<span class="tag-exp danger">Expired</span>'
                  : d < 30
                    ? `<span class="tag-exp danger">&lt;30h (${d}h)</span>`
                    : d <= 60
                      ? `<span class="tag-exp warning">${d} hari</span>`
                      : `${d} hari`;
            const priorityTag =
              idx === 0 && Number(b.remainingQty) > 0
                ? `<span class="badge badge-compact badge-optimal">Prioritas #1 (${escapeHtml(method)})</span>`
                : '';
            return `
              <tr>
                <td><strong>${escapeHtml(b.batchCode)}</strong> ${priorityTag}</td>
                <td>${escapeHtml(b.supplierName || p.supplier || '-')}</td>
                <td>${escapeHtml(b.receivedAt || '-')}</td>
                <td>${escapeHtml(b.expiryDate || '-')} ${expTag}</td>
                <td class="num tabular-nums">${b.initialQty !== undefined ? formatQty(b.initialQty) : '-'} ${escapeHtml(baseUnit)}</td>
                <td class="num tabular-nums"><strong>${formatQty(b.remainingQty)}</strong> ${escapeHtml(baseUnit)}</td>
                <td class="num tabular-nums">${formatRupiah(b.unitCost ?? b.buyPrice)}</td>
              </tr>`;
          })
          .join('')
      : '<tr><td colspan="7" class="empty-state">Belum ada catatan batch khusus (menggunakan stok master).</td></tr>';

    const timelineAsc = buildStockCardTimeline(p);
    const timelineFiltered = timelineAsc
      .slice()
      .reverse()
      .filter((m) => {
        const dt = String(m.timestamp || '').slice(0, 10);
        if (dateFrom && dt && dt < dateFrom) return false;
        if (dateTo && dt && dt > dateTo) return false;
        if (typeFilter !== 'ALL' && getStockCardTypeCategory(m.type) !== typeFilter) return false;
        return true;
      });

    const moveRows = timelineFiltered.length
      ? timelineFiltered
          .map((m) => {
            const isOut = (Number(m.delta) || 0) < 0;
            const isIn = (Number(m.delta) || 0) > 0;
            const conv = Math.max(0.001, Number(m.conversionQty) || 1);
            const txUnit = m.unitName || baseUnit;
            const txQty = m.txQty !== undefined ? m.txQty : Math.abs(m.delta || 0);
            const sign = isIn ? '+' : isOut ? '-' : '';
            const baseQtyDisplay = `${sign}${formatQty(Math.abs(m.delta || 0))} ${escapeHtml(baseUpper)}`;
            const qtyCellHtml =
              txUnit.toLowerCase() !== baseUnit.toLowerCase() || Math.abs(conv - 1) > 0.001
                ? `<div class="${isIn ? 'sc-qty-in' : isOut ? 'sc-qty-out' : ''}">${sign}${formatQty(txQty)} ${escapeHtml(txUnit.toUpperCase())}</div>
                   <div class="prod-sub">(= ${baseQtyDisplay})</div>`
                : `<div class="${isIn ? 'sc-qty-in' : isOut ? 'sc-qty-out' : ''}">${baseQtyDisplay}</div>`;

            const partyInfo = m.customerName && m.supplierName
              ? `Pelanggan: ${escapeHtml(m.customerName)} &bull; Batch Supplier: ${escapeHtml(m.supplierName)}`
              : m.supplierName
                ? `Supplier: ${escapeHtml(m.supplierName)}`
                : m.customerName
                  ? `Pelanggan: ${escapeHtml(m.customerName)}`
                  : '';
            const txPriceHtml =
              m.txPrice !== null && m.txPrice !== undefined
                ? `<div>${isIn ? 'Beli' : 'Trans'}: <strong>${formatRupiah(m.txPrice)}</strong>/${escapeHtml(txUnit.toUpperCase())}</div>`
                : '';
            const hppTransitionHtml =
              m.prevHpp !== null && m.prevHpp !== undefined && Math.abs(m.prevHpp - m.afterHpp) > 0.01
                ? `<div class="prod-sub">HPP: ${formatRupiah(m.prevHpp)} &rarr; <strong>${formatRupiah(m.afterHpp)}</strong>/${escapeHtml(baseUpper)}</div>`
                : `<div class="prod-sub">HPP: <strong>${formatRupiah(m.afterHpp)}</strong>/${escapeHtml(baseUpper)}</div>`;

            return `
              <tr>
                <td>
                  <div><strong>${escapeHtml(new Date(m.timestamp).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }))}</strong></div>
                  <div class="prod-sub">
                    <span class="badge badge-compact ${isIn ? 'badge-optimal' : isOut ? 'badge-critical' : 'badge-neutral'}">${escapeHtml(getStockCardTypeLabel(m.type))}</span>
                    ${m.refNo ? ` <strong>${escapeHtml(m.refNo)}</strong>` : ''}
                  </div>
                  ${partyInfo ? `<div class="prod-sub">${partyInfo}</div>` : ''}
                  <div class="prod-sub">${escapeHtml(m.createdBy || '-')} &bull; ${escapeHtml(m.note || '-')}</div>
                </td>
                <td class="num tabular-nums">${qtyCellHtml}</td>
                <td class="num tabular-nums"><strong>${formatQty(m.afterStock)}</strong> ${escapeHtml(baseUpper)}</td>
                <td class="num tabular-nums">${txPriceHtml}${hppTransitionHtml}</td>
                <td>${renderHppCalculationDetail(m, baseUnit, method)}</td>
              </tr>`;
          })
          .join('')
      : '<tr><td colspan="5" class="empty-state">Tidak ada riwayat mutasi stok yang cocok dengan filter ini.</td></tr>';

    const convInfo =
      (p.units || []).length > 1
        ? p.units
            .slice(1)
            .map((u) => formatUnitConversionFormula(u.unitName, u.conversionQty, baseUnit))
            .join(' • ')
        : 'Satuan tunggal';

    const tbodyMovesEl = document.getElementById('scMovementsBody');
    const countInfoEl = document.getElementById('scMoveCountInfo');
    if (tbodyMovesEl && bodyEl.querySelector('#scMovementsBody')) {
      tbodyMovesEl.innerHTML = moveRows;
      if (countInfoEl) countInfoEl.textContent = `Menampilkan ${timelineFiltered.length} dari ${timelineAsc.length} mutasi`;
      return;
    }

    const totalVal = Planner.roundCurrency((Number(p.stock) || 0) * (Number(p.costPrice) || 0));
    bodyEl.innerHTML = `
      <div class="sc-summary-header">
        <div class="sc-stat-box">
          <span class="sc-stat-label">Kode SKU / Barcode</span>
          <span class="sc-stat-val">${escapeHtml(p.sku)} <span class="muted" style="font-size:12px;">(${escapeHtml(p.barcode || '-')})</span></span>
        </div>
        <div class="sc-stat-box">
          <span class="sc-stat-label">Metode HPP Aktif</span>
          <span class="sc-hpp-badge ${getStockCardMethodBadgeClass(method)}">${escapeHtml(method)}</span>
        </div>
        <div class="sc-stat-box">
          <span class="sc-stat-label">Satuan Dasar &amp; Konversi</span>
          <span class="sc-stat-val">${escapeHtml(baseUpper)}</span>
          <span class="prod-sub">${escapeHtml(convInfo)}</span>
        </div>
        <div class="sc-stat-box">
          <span class="sc-stat-label">Total Sisa Stok Saat Ini</span>
          <span class="sc-stat-val tabular-nums">${formatQty(p.stock)} ${escapeHtml(baseUpper)}</span>
        </div>
        <div class="sc-stat-box">
          <span class="sc-stat-label">HPP Aktif / Berjalan</span>
          <span class="sc-stat-val tabular-nums" style="color:var(--primary);">${formatRupiah(p.costPrice)} / ${escapeHtml(baseUpper)}</span>
          <span class="prod-sub tabular-nums">Nilai Stok: <strong>${formatRupiah(totalVal)}</strong></span>
        </div>
      </div>

      <div class="sc-filter-bar">
        <div class="sc-filter-field">
          <label for="scDateFrom">Dari Tanggal</label>
          <input type="date" id="scDateFrom" value="${escapeHtml(dateFrom)}" />
        </div>
        <div class="sc-filter-field">
          <label for="scDateTo">Sampai Tanggal</label>
          <input type="date" id="scDateTo" value="${escapeHtml(dateTo)}" />
        </div>
        <div class="sc-filter-field">
          <label for="scTypeFilter">Jenis Mutasi</label>
          <select id="scTypeFilter">
            <option value="ALL" ${typeFilter === 'ALL' ? 'selected' : ''}>Semua Mutasi</option>
            <option value="IN" ${typeFilter === 'IN' ? 'selected' : ''}>Masuk / Pembelian</option>
            <option value="OUT" ${typeFilter === 'OUT' ? 'selected' : ''}>Keluar / Penjualan</option>
            <option value="REPACK" ${typeFilter === 'REPACK' ? 'selected' : ''}>Repack / Buka Karung</option>
            <option value="OPNAME" ${typeFilter === 'OPNAME' ? 'selected' : ''}>Stok Opname / Penyesuaian</option>
          </select>
        </div>
        <button type="button" class="btn btn-sm btn-outline" id="btnScResetFilter">${uiIconHtml('refresh-cw', { size: 15 })}<span>Reset Filter</span></button>
        <span class="muted" id="scMoveCountInfo" style="margin-left:auto;font-size:12px;">Menampilkan ${timelineFiltered.length} dari ${timelineAsc.length} mutasi</span>
      </div>

      <h4 style="margin-bottom:0.4rem;">Riwayat Pergerakan Stok &amp; Perubahan HPP (${escapeHtml(method)})</h4>
      <div class="table-responsive" style="margin-bottom:1rem;">
        <table class="data-table compact sc-move-table">
          <thead>
            <tr>
              <th style="min-width:210px;">Tanggal &amp; Referensi / Keterangan</th>
              <th class="num" style="min-width:110px;">Pergerakan Qty</th>
              <th class="num" style="min-width:95px;">Saldo Stok</th>
              <th class="num" style="min-width:165px;">Harga Mutasi &amp; HPP Berjalan</th>
              <th style="min-width:255px;">Rincian Batch / Perhitungan (${escapeHtml(method)})</th>
            </tr>
          </thead>
          <tbody id="scMovementsBody">${moveRows}</tbody>
        </table>
      </div>

      <h4 style="margin-bottom:0.4rem;">Daftar Layer / Batch Aktif (${escapeHtml(method)})</h4>
      <div class="table-responsive">
        <table class="data-table compact">
          <thead>
            <tr>
              <th>Kode Batch</th>
              <th>Supplier</th>
              <th>Tanggal Masuk</th>
              <th>Expired</th>
              <th class="num">Qty Awal</th>
              <th class="num">Sisa Qty</th>
              <th class="num">HPP Batch / Unit</th>
            </tr>
          </thead>
          <tbody>${batchRows}</tbody>
        </table>
      </div>
    `;

    ['scDateFrom', 'scDateTo', 'scTypeFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', renderStockCardBody);
    });
    const resetBtn = document.getElementById('btnScResetFilter');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (document.getElementById('scDateFrom')) document.getElementById('scDateFrom').value = '';
        if (document.getElementById('scDateTo')) document.getElementById('scDateTo').value = '';
        if (document.getElementById('scTypeFilter')) document.getElementById('scTypeFilter').value = 'ALL';
        renderStockCardBody();
      });
    }
  }

  function openStockCardModal(productId) {
    const p = state.products.find((x) => x.id === productId);
    if (!p) return;
    currentStockCardProductId = productId;
    const method = (p.hppMethod || 'FEFO').toUpperCase();
    document.getElementById('stockCardTitle').textContent = `Kartu Stok & Rincian HPP (${method}) — ${p.name}`;
    document.getElementById('stockCardBody').innerHTML = '';
    renderStockCardBody();
    openModal('stockCardModal');
  }

  // ==================== AUTO-REPACK (BUKA KARUNG) ====================
  function openRepackModal() {
    const srcSel = document.getElementById('repSourceProduct');
    const tgtSel = document.getElementById('repTargetProduct');
    const sources = state.products.filter((p) => (Number(p.stock) || 0) > 0);
    if (!sources.length) {
      showToast('Tidak ada produk berstok yang bisa dibuka karungnya.', 'warning');
      return;
    }

    srcSel.innerHTML = sources
      .map((p) => `<option value="${p.id}">${escapeHtml(p.name)} (Stok: ${formatQty(p.stock)} ${escapeHtml(p.unit)})</option>`)
      .join('');
    const defaultKarung = sources.find((p) => /karung|20kg/i.test(p.name)) || sources[0];
    srcSel.value = defaultKarung.id;

    tgtSel.innerHTML =
      '<option value="__NEW__">+ Buat Produk Repack Baru Otomatis (1kg)</option>' +
      state.products
        .map((p) => `<option value="${p.id}">${escapeHtml(p.name)} (Stok: ${formatQty(p.stock)} ${escapeHtml(p.unit)})</option>`)
        .join('');

    const defaultChild = state.products.find((p) => p.parentId === defaultKarung.id || (p.isRepack && p.id !== defaultKarung.id));
    if (defaultChild) tgtSel.value = defaultChild.id;

    document.getElementById('repQtySource').value = 1;
    document.getElementById('repQtyTarget').value = 20;
    document.getElementById('repPackagingCost').value = (Number(state.settings.defaultPackagingCost) || 500) * 20;

    refreshRepackBatches();
    openModal('repackModal');
  }

  function refreshRepackBatches() {
    const srcId = document.getElementById('repSourceProduct').value;
    const srcProd = state.products.find((p) => p.id === srcId);
    const batchSel = document.getElementById('repSourceBatch');
    const batches = Store.getProductBatchesFefo(state, srcId);
    if (batches.length) {
      batchSel.innerHTML = batches
        .map((b) => `<option value="${b.id}">${escapeHtml(b.batchCode)} • Sisa ${formatQty(b.remainingQty)} • Exp: ${escapeHtml(b.expiryDate || '-')} • HPP ${formatRupiah(b.buyPrice)}</option>`)
        .join('');
    } else {
      batchSel.innerHTML = `<option value="">Stok Induk (${formatQty(srcProd?.stock || 0)}) • Exp: ${escapeHtml(srcProd?.expiryDate || '-')}</option>`;
    }
    updateRepackPreview();
  }

  function updateRepackPreview() {
    const srcId = document.getElementById('repSourceProduct').value;
    const batchId = document.getElementById('repSourceBatch').value;
    const srcProd = state.products.find((p) => p.id === srcId);
    const batch = (state.productBatches || []).find((b) => b.id === batchId);
    const qtySrc = Math.max(0.01, Number(document.getElementById('repQtySource').value) || 1);
    const qtyTgt = Math.max(0.01, Number(document.getElementById('repQtyTarget').value) || 1);
    const packCost = Math.max(0, Number(document.getElementById('repPackagingCost').value) || 0);

    const buyPerKarung = batch ? Number(batch.buyPrice) || srcProd?.costPrice || 0 : srcProd?.costPrice || 0;
    const totalModal = buyPerKarung * qtySrc + packCost;
    const hppPerUnit = Math.round(totalModal / qtyTgt);
    const exp = batch?.expiryDate || srcProd?.expiryDate || '-';

    document.getElementById('repackPreviewBox').innerHTML = `
      <strong>Simulasi Auto-Repack:</strong>
      Modal Karung (${formatRupiah(buyPerKarung)} × ${qtySrc}) + Kemasan (${formatRupiah(packCost)}) = <strong>${formatRupiah(totalModal)}</strong><br/>
      <strong>HPP Baru per Bungkus/Kg:</strong> ${formatRupiah(hppPerUnit)} &bull;
      <strong>Pewarisan Expired:</strong> ${escapeHtml(exp)}
    `;
  }

  // ==================== OPEN LABEL BARCODE ====================
  function openBarcodeModal(productId = null) {
    const sel = document.getElementById('bcProductSelect');
    if (!state.products.length) {
      showToast('Tambahkan item terlebih dahulu.', 'warning');
      return;
    }
    sel.innerHTML = state.products
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.sku)})</option>`)
      .join('');
    if (productId) sel.value = productId;
    syncBarcodeInputsFromProduct();
    openModal('barcodeModal');
  }

  function syncBarcodeInputsFromProduct() {
    const p = state.products.find((x) => x.id === document.getElementById('bcProductSelect').value);
    if (!p) return;
    document.getElementById('bcCodeInput').value = p.barcode || `2000${String(Date.now()).slice(-8)}`;
    document.getElementById('bcExpiryInput').value = p.expiryDate || '';
    updateBarcodePreview();
  }

  function updateBarcodePreview() {
    const p = state.products.find((x) => x.id === document.getElementById('bcProductSelect').value);
    if (!p) return;
    const code = document.getElementById('bcCodeInput').value.trim() || p.sku;
    const exp = document.getElementById('bcExpiryInput').value;
    document.getElementById('bcPreviewBox').innerHTML = `
      <div class="barcode-sticker">
        <div class="sticker-store">${escapeHtml(state.settings.storeName || 'WOLU WOLU POS')}</div>
        <div class="sticker-name">${escapeHtml(p.name)}</div>
        <div>${AI.renderCode128Svg(code, 38)}</div>
        <div class="sticker-footer">
          <strong>${formatRupiah(p.sellPrice)}</strong>
          <span>${exp ? 'EXP: ' + escapeHtml(exp) : escapeHtml(p.rack || p.sku)}</span>
        </div>
      </div>`;
  }

  // ==================== AI CHAT-TO-CART & PRICELIST MODALS ====================
  function renderAiChatPreview(result) {
    const box = document.getElementById('aiChatPreviewBox');
    const items = result?.items || [];
    lastAiChatItems = items.map((it) => Object.assign({}, it));
    document.getElementById('btnApplyAiCart').disabled = !items.length;

    if (!items.length) {
      box.innerHTML = '<div class="empty-state">Tidak ada item pesanan yang dapat dikenali dari teks WhatsApp tersebut.</div>';
      return;
    }

    const headerNote = `<div class="muted" style="margin-bottom:0.5rem;">Mode: <strong>${result.engine === 'gemini' ? 'Google Gemini AI' : 'Parser Offline Lokal'}</strong> &bull; ${escapeHtml(result.customer_note || '')}</div>`;
    const prodOptions = (selectedId) =>
      state.products
        .map((p) => `<option value="${p.id}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(p.name)} (Stok: ${formatQty(p.stock)} ${escapeHtml(p.unit)})</option>`)
        .join('');

    box.innerHTML =
      headerNote +
      items
        .map((it, idx) => {
          const isHigh = it.confidence === 'high' && it.product_id;
          const alts = (it.alternative_product_ids || [])
            .map((id) => state.products.find((p) => p.id === id))
            .filter(Boolean)
            .map((p) => p.name)
            .join(', ');
          return `
            <div class="ai-preview-item ${isHigh ? 'conf-high' : 'conf-low'}" data-idx="${idx}">
              <div style="display:flex;justify-content:space-between;gap:0.5rem;align-items:center;">
                <strong>Teks WA: "${escapeHtml(it.raw_text)}"</strong>
                <span class="badge ${isHigh ? 'badge-optimal' : 'badge-reorder'}">${isHigh ? `${uiIconHtml('check', { size: 12 })} Pasti (Hijau)` : `${uiIconHtml('alert-triangle', { size: 12 })} Cek / Ambigu (Kuning)`}</span>
              </div>
              <div style="display:flex;gap:0.5rem;align-items:center;">
                <select class="ai-item-prod" data-idx="${idx}" style="flex:1;">
                  <option value="">-- Abaikan --</option>
                  ${prodOptions(it.product_id)}
                </select>
                <input type="number" min="0.01" step="any" class="ai-item-qty" data-idx="${idx}" value="${it.qty || 1}" style="width:90px;" />
              </div>
              <div class="prod-sub">${escapeHtml(it.reason || '')}${alts ? ` &bull; Alternatif: ${escapeHtml(alts)}` : ''}</div>
            </div>`;
        })
        .join('');
  }

  function renderAiPricelistPreview(res) {
    lastAiPricelistResult = res;
    const items = res?.items || [];
    document.getElementById('btnSaveAiPricelist').disabled = !items.length;
    const box = document.getElementById('aiPricelistResultBox');
    if (!items.length) {
      box.innerHTML = '<div class="empty-state">Tidak ada baris harga yang berhasil diekstrak.</div>';
      return;
    }

    const supName = document.getElementById('aiPriceSupplierOverride').value.trim() || res.supplier_name || 'Agen Baru';
    const prodOpts = (selId) =>
      '<option value="">-- Pilih Produk Katalog --</option>' +
      state.products.map((p) => `<option value="${p.id}" ${p.id === selId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');

    box.innerHTML = `
      <div class="muted" style="margin-bottom:0.5rem;">Supplier terdeteksi: <strong>${escapeHtml(supName)}</strong> (${res.engine === 'gemini' ? 'Gemini Vision' : 'Parser Teks Offline'})</div>
      <div class="table-responsive">
        <table class="data-table compact">
          <thead><tr><th>Teks Nota / Brosur</th><th>Cocokkan Produk</th><th class="num">Harga Beli</th><th>Bonus</th><th class="num">Efektif Bersih</th></tr></thead>
          <tbody>
            ${items
              .map((it, idx) => {
                const eff = Planner.computeEffectivePrice(it.buy_price, it.bonus_buy_qty || 1, it.bonus_free_qty || 0);
                return `
                  <tr>
                    <td>${escapeHtml(it.raw_name)}</td>
                    <td><select class="ai-sp-prod" data-idx="${idx}">${prodOpts(it.matched_product_id)}</select></td>
                    <td class="num">${formatRupiah(it.buy_price)}</td>
                    <td>${escapeHtml(it.bonus_rule || '-')}</td>
                    <td class="num"><strong>${formatRupiah(eff)}</strong></td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`;
  }

  // ==================== PURCHASE MODAL ====================
  function createPurchaseRowHtml(item = {}) {
    const sortedProds = state.products.slice().sort((a, b) => a.name.localeCompare(b.name));
    const selectedProd =
      sortedProds.find((p) => p.id === item.productId) ||
      sortedProds[0] ||
      null;
    const prodOpts = sortedProds
      .map((p) => `<option value="${p.id}" ${p.id === selectedProd?.id ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.unit)})</option>`)
      .join('');
    const unitOpts = buildProductAndMasterUnitOptionsHtml(
      selectedProd,
      item.unitName || selectedProd?.unit || 'Pcs',
      { fallbackConv: item.conversionQty || 1 }
    );
    return `
      <tr>
        <td><select class="pur-item-prod" required>${prodOpts}</select></td>
        <td><select class="pur-item-unit">${unitOpts}</select></td>
        <td class="num"><input type="number" class="pur-item-qty" min="0.01" step="any" value="${item.qty ?? 1}" style="width:78px;text-align:right;" required /></td>
        <td class="num"><input type="number" class="pur-item-price" min="0" step="100" value="${item.buyPrice ?? 0}" style="width:105px;text-align:right;" required /></td>
        <td><input type="text" class="pur-item-batch" value="${escapeHtml(item.batchCode || 'B-' + Store.todayIso().replace(/-/g, '').slice(2))}" style="width:105px;" /></td>
        <td><input type="date" class="pur-item-exp" value="${escapeHtml(item.expiryDate || '')}" /></td>
        <td class="num pur-item-sub">Rp 0,00</td>
        <td><button type="button" class="btn-icon btn-del-pur-row" title="Hapus baris" aria-label="Hapus baris">${uiIconHtml('x', { size: 15 })}</button></td>
      </tr>`;
  }

  function updatePurchaseTotalPreview() {
    let total = 0;
    document.querySelectorAll('#purchaseItemsBody tr').forEach((tr) => {
      const q = Number(tr.querySelector('.pur-item-qty').value) || 0;
      const p = Number(tr.querySelector('.pur-item-price').value) || 0;
      const sub = Planner.roundCurrency(q * p);
      total = Planner.roundCurrency(total + sub);
      tr.querySelector('.pur-item-sub').textContent = formatRupiah(sub);
    });
    document.getElementById('purGrandTotalDisplay').textContent = formatRupiah(total);
    syncTempoPaymentFormUi(PUR_MODAL_TEMPO_CFG, total);
  }

  function openPurchaseModal(purchaseId = null) {
    if (!state.products.length) {
      showToast('Tambahkan minimal 1 item produk sebelum mencatat pembelian.', 'warning');
      return;
    }
    const form = document.getElementById('purchaseForm');
    form.reset();
    document.getElementById('purId').value = '';
    const supSel = document.getElementById('purSupplier');
    supSel.innerHTML = (state.suppliers || [])
      .map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`)
      .join('');
    if (!supSel.options.length) supSel.innerHTML = '<option value="">Tanpa Supplier</option>';

    const tbody = document.getElementById('purchaseItemsBody');
    let tempoSeed = { paymentType: 'CASH', creditTermDays: 14, baseDate: Store.todayIso() };
    if (purchaseId) {
      const rawPur = (state.purchases || []).find((x) => x.id === purchaseId);
      if (!rawPur) return;
      const pur = Store.normalizePurchasePaymentFields(rawPur);
      document.getElementById('purchaseModalTitle').textContent = `Edit Pembelian ${pur.transactionNo}`;
      document.getElementById('purId').value = pur.id;
      document.getElementById('purDate').value = pur.purchaseDate;
      const matchedPurSup = (state.suppliers || []).find(
        (s) =>
          (pur.supplierId && s.id === pur.supplierId) ||
          (pur.supplierName && String(s.name || '').trim().toLowerCase() === String(pur.supplierName).trim().toLowerCase())
      );
      if (matchedPurSup) {
        supSel.value = matchedPurSup.id;
      } else if (pur.supplierName) {
        const extraOpt = document.createElement('option');
        extraOpt.value = pur.supplierName;
        extraOpt.textContent = pur.supplierName;
        if (typeof supSel.appendChild === 'function') supSel.appendChild(extraOpt);
        supSel.value = pur.supplierName;
      } else {
        supSel.value = '';
      }
      document.getElementById('purInvoiceNote').value = pur.invoiceNoteNo || '';
      document.getElementById('purNotes').value = pur.notes || '';
      tbody.innerHTML = (pur.items || []).map(createPurchaseRowHtml).join('');
      tempoSeed = {
        paymentType: pur.paymentType,
        creditTermDays: pur.paymentType === 'TEMPO' ? (pur.creditTermDays || 14) : 14,
        dueDate: pur.paymentType === 'TEMPO' ? pur.dueDate : '',
        downPaymentAmount: pur.paymentType === 'TEMPO' ? pur.downPaymentAmount : 0,
        downPaymentMethod: pur.downPaymentMethod || 'TRANSFER',
        downPaymentFundingSource: pur.downPaymentFundingSource || 'STORE_OWNER',
        baseDate: pur.purchaseDate || Store.todayIso(),
      };
    } else {
      document.getElementById('purchaseModalTitle').textContent = 'Catat Pembelian Barang Masuk (Faktur)';
      document.getElementById('purDate').value = Store.todayIso();
      const firstProd = state.products[0];
      tbody.innerHTML = createPurchaseRowHtml({ productId: firstProd?.id, qty: 1, buyPrice: firstProd?.costPrice || 0 });
    }
    populateTempoPaymentControls(PUR_MODAL_TEMPO_CFG, tempoSeed);
    updatePurchaseTotalPreview();
    openModal('purchaseModal');
  }

  // ==================== CUSTOMER & SUPPLIER MODALS ====================
  function openCustomerModal(customerId = null) {
    const form = document.getElementById('customerForm');
    form.reset();
    document.getElementById('custId').value = '';
    if (customerId) {
      const c = (state.customers || []).find((x) => x.id === customerId);
      if (!c) return;
      document.getElementById('customerModalTitle').textContent = 'Edit Pelanggan';
      document.getElementById('custId').value = c.id;
      document.getElementById('custName').value = c.name;
      document.getElementById('custType').value = c.customerType;
      document.getElementById('custShopName').value = c.shopName || '';
      document.getElementById('custPhone').value = c.phone || '';
      document.getElementById('custPoints').value = c.pointsBalance || 0;
      document.getElementById('custAddress').value = c.shopAddress || '';
    } else {
      document.getElementById('customerModalTitle').textContent = 'Tambah Pelanggan Baru';
      document.getElementById('custType').value = 'MEMBER';
    }
    const selCustType = document.getElementById('custType').value;
    document.getElementById('custShopReqMark').hidden = selCustType !== 'TENGKULAK';
    const specialHint = document.getElementById('custSpecialHint');
    if (specialHint) specialHint.hidden = selCustType !== 'KHUSUS';
    openModal('customerModal');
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
      document.getElementById('supContactPerson').value = s.contactPerson || '';
      document.getElementById('supPhone').value = s.phone || '';
      document.getElementById('supLeadTime').value = Number(s.leadTimeDays) || 0;
      document.getElementById('supPaymentTerms').value = s.paymentTerms || '';
      document.getElementById('supAddress').value = s.address || '';
      document.getElementById('supNotes').value = s.notes || '';
    } else {
      document.getElementById('supplierModalTitle').textContent = 'Tambah Supplier Baru';
      document.getElementById('supLeadTime').value = 2;
      document.getElementById('supPaymentTerms').value = 'Cash / Transfer';
    }
    openModal('supplierModal');
  }

  function createBulkRowHtml() {
    const masterList = (state.suppliers || []).slice().sort((a, b) => a.name.localeCompare(b.name));
    const supOpts = '<option value="Tanpa Supplier">Tanpa Supplier</option>' + masterList.map((s) => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('');
    return `
      <tr>
        <td><input type="text" class="bulk-sku" placeholder="ITM001" /></td>
        <td><input type="text" class="bulk-name" placeholder="Nama Item *" /></td>
        <td><input type="text" class="bulk-cat" list="categorySuggestions" value="Dry Food" /></td>
        <td><select class="bulk-sup">${supOpts}</select></td>
        <td><input type="text" class="bulk-unit" list="unitSuggestions" value="Pcs" style="width:72px;" /></td>
        <td class="num"><input type="number" class="bulk-stock" min="0" step="any" value="0" style="width:68px;text-align:right;" /></td>
        <td class="num"><input type="number" class="bulk-ads" min="0" step="0.1" value="1" style="width:68px;text-align:right;" /></td>
        <td class="num"><input type="number" class="bulk-cost" min="0" step="100" value="0" style="width:96px;text-align:right;" /></td>
        <td class="num"><input type="number" class="bulk-sell" min="0" step="100" value="0" style="width:96px;text-align:right;" /></td>
        <td><button type="button" class="btn-icon btn-remove-bulk-row" title="Hapus baris" aria-label="Hapus baris">${uiIconHtml('x', { size: 15 })}</button></td>
      </tr>`;
  }

  function openBulkAddItemsModal() {
    document.getElementById('bulkAddTableBody').innerHTML = createBulkRowHtml() + createBulkRowHtml() + createBulkRowHtml();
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
      .map((p) => `<option value="${p.id}">${escapeHtml(p.name)} (Stok: ${formatQty(p.stock)} ${escapeHtml(p.unit)})</option>`)
      .join('');
    document.getElementById('qsQty').value = 1;
    document.getElementById('qsNote').value = '';
    openModal('quickSaleModal');
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    bindSidebarEvents();
    document.querySelectorAll('.nav-item').forEach((btn) => {
      if (!btn.dataset?.tab) return;
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.getElementById('navKaryawanGroupToggle')?.addEventListener('click', () => {
      isKaryawanNavExpanded = !isKaryawanNavExpanded;
      syncKaryawanNavUi();
    });
    document.getElementById('navStokGroupToggle')?.addEventListener('click', () => {
      isStokNavExpanded = !isStokNavExpanded;
      syncKaryawanNavUi();
    });
    document.getElementById('navOrderGroupToggle')?.addEventListener('click', () => {
      isOrderNavExpanded = !isOrderNavExpanded;
      syncKaryawanNavUi();
    });
    document.querySelectorAll('.nav-subitem').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetTab = btn.dataset?.tab;
        if (!targetTab) return;
        if (targetTab === 'cashiers' && btn.dataset?.cashierView) {
          cashierSubView = btn.dataset.cashierView;
        } else if (targetTab === 'employees' && btn.dataset?.empView) {
          employeeSubView = btn.dataset.empView;
        }
        switchTab(targetTab);
      });
    });
    document.querySelectorAll('[data-goto]').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.goto)));
    document.querySelectorAll('.modal-close, [data-close]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const modalId = btn.dataset.close || btn.closest('.modal-backdrop').id;
        const editingPay = isEditingPaymentAmount(document.activeElement);
        closeModal(modalId);
        if (
          (modalId === 'posHistoryModal' || modalId === 'posItemPickerModal') &&
          activeTab === 'pos' &&
          !editingPay &&
          !document.querySelector('.modal-backdrop:not([hidden])')
        ) {
          focusNoScroll(document.getElementById('posSearchInput'));
        }
      })
    );

    // Topbar & quick-action buttons
    document.getElementById('btnAddProductTab')?.addEventListener('click', () => {
      guardPermission('inv_manage_items', 'Tambah Item / Produk Baru', () => openProductModal());
    });
    document.getElementById('btnBulkAddProducts')?.addEventListener('click', () => {
      guardPermission('inv_manage_items', 'Tambah Banyak Item', () => openBulkAddItemsModal());
    });
    document.getElementById('btnPosFullscreen')?.addEventListener('click', () => {
      toggleAppFullscreen();
    });
    document.getElementById('btnPosHistory')?.addEventListener('click', openPosHistoryModal);
    document.getElementById('posHistorySearchInput')?.addEventListener('input', renderPosHistoryModal);
    document.getElementById('posHistoryDateFilter')?.addEventListener('change', renderPosHistoryModal);
    document.addEventListener('fullscreenchange', syncFullscreenUi);
    document.addEventListener('webkitfullscreenchange', syncFullscreenUi);
    document.getElementById('btnPosOpenBarcode')?.addEventListener('click', () => openBarcodeModal());
    document.getElementById('btnOpenBarcodeFromProducts')?.addEventListener('click', () => openBarcodeModal());
    document.getElementById('btnQuickSale')?.addEventListener('click', openQuickSaleModal);
    document.getElementById('btnAddSupplier').addEventListener('click', () => openSupplierModal(null, null));
    document.getElementById('btnQuickAddSupplierFromProd')?.addEventListener('click', () => openSupplierModal(null, 'productModal'));

    // Keyboard shortcuts for Kasir POS
    document.addEventListener('keydown', (e) => {
      if (activeTab !== 'pos') return;
      const txEditModal = document.getElementById('posTxEditModal');
      if (txEditModal && !txEditModal.hidden) {
        if (e.key === 'Escape') {
          e.preventDefault();
          posTxEditDraft = null;
          closeModal('posTxEditModal');
        }
        return;
      }
      const posHistoryModal = document.getElementById('posHistoryModal');
      if (posHistoryModal && !posHistoryModal.hidden) {
        if (e.key === 'Escape') {
          e.preventDefault();
          const editingPay = isEditingPaymentAmount(document.activeElement);
          closeModal('posHistoryModal');
          if (!editingPay && !document.querySelector('.modal-backdrop:not([hidden])')) {
            focusNoScroll(document.getElementById('posSearchInput'));
          }
        }
        return;
      }
      const pickerModal = document.getElementById('posItemPickerModal');
      if (pickerModal && !pickerModal.hidden) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closePosItemPickerAndRefocus();
          return;
        }
        if (e.key === 'Escape' && isFallbackFullscreen && !getNativeFullscreenElement() && !document.querySelector('.modal-backdrop:not([hidden])')) {
        e.preventDefault();
        isFallbackFullscreen = false;
        syncFullscreenUi();
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        toggleAppFullscreen();
        return;
      }
      if (e.key === 'F1') {
          e.preventDefault();
          focusNoScroll(document.getElementById('posPickerSearchInput'));
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (posPickerFilteredIds.length) {
            posPickerSelectedIdx = Math.min(posPickerFilteredIds.length - 1, Math.max(0, posPickerSelectedIdx + 1));
            renderPosItemPicker(getEnrichedProducts());
          }
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (posPickerFilteredIds.length) {
            posPickerSelectedIdx = Math.max(0, posPickerSelectedIdx - 1);
            renderPosItemPicker(getEnrichedProducts());
          }
          return;
        }
        if (e.key === 'Enter' && e.target?.id !== 'posPickerSearchInput') {
          e.preventDefault();
          confirmPosPickerSelection();
          return;
        }
        return;
      }

      if (e.key === 'Escape' && isFallbackFullscreen && !getNativeFullscreenElement() && !document.querySelector('.modal-backdrop:not([hidden])')) {
        e.preventDefault();
        isFallbackFullscreen = false;
        syncFullscreenUi();
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        toggleAppFullscreen();
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        const searchVal = document.getElementById('posSearchInput')?.value || '';
        openPosItemPicker(searchVal);
      } else if (e.key === 'F2') {
        e.preventDefault();
        focusNoScroll(document.getElementById('posCustomerSelect'));
      } else if (e.key === 'F3') {
        e.preventDefault();
        openModal('aiChatCartModal');
      } else if (e.key === 'F4') {
        e.preventDefault();
        openRepackModal();
      } else if (e.key === 'F5') {
        e.preventDefault();
        openBarcodeModal();
      } else if (e.key === 'F6') {
        e.preventDefault();
        const paidInput = document.getElementById('posPaidAmount');
        focusNoScroll(paidInput);
        if (paidInput && typeof paidInput.select === 'function') paidInput.select();
      } else if (e.key === 'F8') {
        e.preventDefault();
        holdCurrentCart();
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (posCart.length && confirm('Kosongkan keranjang kasir saat ini?')) {
          posCart = [];
          lastUpdatedCartLineId = null;
          activePosCartLineId = null;
          posOrderDiscount = 0;
          posTaxFee = 0;
          posTxNote = '';
          resetPosQuickQty();
          renderPos(getEnrichedProducts());
        }
      } else if (e.key === 'F12') {
        e.preventDefault();
        checkoutPos();
      }
    });

    // POS Events
    const posSearch = document.getElementById('posSearchInput');
    const posQuickQtyEl = document.getElementById('posQuickQtyInput');
    const paidEl = document.getElementById('posPaidAmount');

    function processPosBarcodeOrSearch(rawCode, qtyOverride = null) {
      const code = String(rawCode || '').trim();
      if (!code) return false;
      const lowerCode = code.toLowerCase();
      const qtyToAdd = qtyOverride !== null && qtyOverride !== undefined ? qtyOverride : getPosQuickQty();

      // Barcode scan / SKU exact match (unit barcode, product barcode, or SKU)
      for (const p of state.products) {
        const matchedUnit = (p.units || []).find((u) => u.unitBarcode && u.unitBarcode.toLowerCase() === lowerCode);
        if (matchedUnit) {
          addToPosCart(p.id, qtyToAdd, matchedUnit.unitName, { clearSearch: true, resetQuickQty: true });
          return true;
        }
        if ((p.barcode && p.barcode.toLowerCase() === lowerCode) || p.sku.toLowerCase() === lowerCode) {
          addToPosCart(p.id, qtyToAdd, null, { clearSearch: true, resetQuickQty: true });
          return true;
        }
      }

      // Fallback: if exact 1 item matches by name on Enter, add directly
      const matches = state.products.filter((p) => p.name.toLowerCase().includes(lowerCode));
      if (matches.length === 1) {
        addToPosCart(matches[0].id, qtyToAdd, null, { clearSearch: true, resetQuickQty: true });
        return true;
      }
      return false;
    }

    if (posQuickQtyEl) {
      posQuickQtyEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          focusNoScroll(posSearch);
          if (posSearch && typeof posSearch.select === 'function') posSearch.select();
        }
      });
    }

    posSearch.addEventListener('input', () => {
      if (posSearchDebounceTimer) {
        clearTimeout(posSearchDebounceTimer);
        posSearchDebounceTimer = null;
      }
      const val = posSearch.value;
      if (val.trim().length > 0 && activeTab === 'pos') {
        posSearchDebounceTimer = setTimeout(() => {
          posSearchDebounceTimer = null;
          const modalEl = document.getElementById('posItemPickerModal');
          if (activeTab === 'pos' && posSearch.value.trim().length > 0 && (!modalEl || modalEl.hidden)) {
            openPosItemPicker(posSearch.value);
          }
        }, 220);
      }
    });

    posSearch.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        openPosItemPicker(posSearch.value);
        return;
      }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (posSearchDebounceTimer) {
        clearTimeout(posSearchDebounceTimer);
        posSearchDebounceTimer = null;
      }
      const code = posSearch.value.trim();
      if (!code) {
        openPosItemPicker('');
        return;
      }
      const found = processPosBarcodeOrSearch(code);
      if (found) {
        if (!isPosPaymentOrProtectedFocus()) {
          focusNoScroll(posSearch);
        }
      } else {
        const enriched = getEnrichedProducts();
        const pickerMatches = getFilteredPosPickerProducts(enriched, code);
        if (pickerMatches.length > 0) {
          openPosItemPicker(code);
        } else {
          showToast(`Item atau barcode "${code}" tidak ditemukan.`, 'warning');
          if (!isPosPaymentOrProtectedFocus()) {
            focusNoScroll(posSearch);
            if (typeof posSearch.select === 'function') posSearch.select();
          }
        }
      }
    });

    // Dukungan scan barcode cepat beruntun saat fokus tidak berada di input nominal/pembayaran/form lain
    let barcodeWedgeBuffer = '';
    let barcodeWedgeLastTime = 0;
    document.addEventListener('keydown', (e) => {
      if (activeTab !== 'pos') {
        barcodeWedgeBuffer = '';
        return;
      }
      const activeEl = document.activeElement;
      if (activeEl === posSearch || isPosPaymentOrProtectedFocus(activeEl)) {
        barcodeWedgeBuffer = '';
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || (e.key && e.key.startsWith('F') && e.key.length > 1)) {
        return;
      }

      const now = Date.now();
      if (e.key === 'Enter') {
        if (barcodeWedgeBuffer.length >= 3 && now - barcodeWedgeLastTime <= 120) {
          e.preventDefault();
          const scannedCode = barcodeWedgeBuffer;
          barcodeWedgeBuffer = '';
          posSearch.value = scannedCode;
          const found = processPosBarcodeOrSearch(scannedCode);
          if (!found) {
            showToast(`Item atau barcode "${scannedCode}" tidak ditemukan.`, 'warning');
          }
          if (!isPosPaymentOrProtectedFocus()) {
            focusNoScroll(posSearch);
            if (!found && typeof posSearch.select === 'function') posSearch.select();
          }
        } else {
          barcodeWedgeBuffer = '';
        }
        return;
      }

      if (e.key && e.key.length === 1) {
        if (now - barcodeWedgeLastTime > 80) {
          barcodeWedgeBuffer = '';
        }
        barcodeWedgeBuffer += e.key;
        barcodeWedgeLastTime = now;
      } else {
        barcodeWedgeBuffer = '';
      }
    });

    // Lindungi fokus Jumlah Bayar (Rp) & input aktif POS agar tombol/baris keranjang tidak mencuri fokus
    const tabPosEl = document.getElementById('tab-pos');
    tabPosEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const nonStealingBtn = e.target.closest(
        '.pos-qty-inc, .pos-qty-dec, .pos-remove-line, .pos-cash-btn, #btnPosRemoveSelected'
      );
      if (!nonStealingBtn) return;
      const activeEl = document.activeElement;
      if (isEditingPaymentAmount(activeEl) || activeEl === posSearch || (activeEl && activeEl.classList && activeEl.classList.contains('pos-qty-input'))) {
        e.preventDefault();
      }
    });

    const btnOpenPicker = document.getElementById('btnPosOpenItemPicker');
    if (btnOpenPicker) {
      btnOpenPicker.addEventListener('click', () => {
        if (posSearchDebounceTimer) {
          clearTimeout(posSearchDebounceTimer);
          posSearchDebounceTimer = null;
        }
        openPosItemPicker(posSearch.value);
      });
    }

    const pickerSearchEl = document.getElementById('posPickerSearchInput');
    if (pickerSearchEl) {
      pickerSearchEl.addEventListener('input', () => {
        posPickerSelectedIdx = 0;
        renderPosItemPicker(getEnrichedProducts());
      });
      pickerSearchEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmPosPickerSelection();
        }
      });
    }

    document.getElementById('posCategoryFilter')?.addEventListener('change', (e) => {
      posCategoryChip = e.target.value;
      posPickerSelectedIdx = 0;
      renderPosItemPicker(getEnrichedProducts());
    });
    document.getElementById('posPickerBrandFilter')?.addEventListener('change', (e) => {
      posPickerBrand = e.target.value;
      posPickerSelectedIdx = 0;
      renderPosItemPicker(getEnrichedProducts());
    });
    document.getElementById('posPickerInStockOnly')?.addEventListener('change', (e) => {
      posPickerInStockOnly = Boolean(e.target.checked);
      posPickerSelectedIdx = 0;
      renderPosItemPicker(getEnrichedProducts());
    });

    const pickerBody = document.getElementById('posItemPickerBody');
    if (pickerBody) {
      pickerBody.addEventListener('mousedown', (e) => {
        if (e.button === 0 && isEditingPaymentAmount(document.activeElement)) {
          e.preventDefault();
        }
      });
      pickerBody.addEventListener('click', (e) => {
        const row = e.target.closest('.pos-picker-row');
        if (!row) return;
        const idx = parseInt(row.dataset.pickerIdx, 10);
        if (!Number.isNaN(idx)) posPickerSelectedIdx = idx;
        confirmPosPickerSelection(row.dataset.id);
      });
    }

    document.getElementById('btnPosPickerConfirm')?.addEventListener('click', () => confirmPosPickerSelection());
    document.getElementById('btnPosInfoAddOne')?.addEventListener('click', (e) => {
      const pid = e.currentTarget?.dataset?.productId;
      if (pid) {
        addToPosCart(pid, getPosQuickQty(), null, { resetQuickQty: true });
        closeModal('posItemInfoModal');
      }
    });

    document.getElementById('btnPosRemoveSelected')?.addEventListener('click', () => {
      const line = getSelectedPosCartLine();
      if (!line) return;
      posCart = posCart.filter((x) => x.cartLineId !== line.cartLineId);
      if (activePosCartLineId === line.cartLineId) activePosCartLineId = null;
      renderPos(getEnrichedProducts());
    });
    document.getElementById('btnPosLineDetail')?.addEventListener('click', () => {
      const line = getSelectedPosCartLine();
      if (!line) {
        showToast('Pilih item di keranjang terlebih dahulu.', 'warning');
        return;
      }
      openPosItemInfoModal(line.productId, 'detail');
    });
    document.getElementById('btnPosCheckPrice')?.addEventListener('click', () => {
      const line = getSelectedPosCartLine();
      if (line) {
        openPosItemInfoModal(line.productId, 'price');
      } else {
        openPosItemPicker('');
      }
    });

    document.getElementById('posCustomerSelect').addEventListener('change', (e) => {
      posCustomerId = e.target.value;
      posCart.forEach((line) => {
        if (line && Object.prototype.hasOwnProperty.call(line, 'manualUnitPrice')) {
          delete line.manualUnitPrice;
        }
      });
      renderPos(getEnrichedProducts());
    });
    document.getElementById('btnPosAddCustomer').addEventListener('click', () => openCustomerModal(null));

    const posCartEl = document.getElementById('posCartItems');
    posCartEl.addEventListener('click', (e) => {
      const rm = e.target.closest('.pos-remove-line');
      const inc = e.target.closest('.pos-qty-inc');
      const dec = e.target.closest('.pos-qty-dec');
      if (rm) {
        posCart = posCart.filter((x) => x.cartLineId !== rm.dataset.lineId);
        if (activePosCartLineId === rm.dataset.lineId) activePosCartLineId = null;
        renderPos(getEnrichedProducts());
        return;
      }
      if (inc || dec) {
        const line = posCart.find((x) => x.cartLineId === (inc || dec).dataset.lineId);
        if (!line) return;
        const step = line.unitName === 'Kg' ? 0.5 : 1;
        line.qty = inc ? Store.roundQty(line.qty + step) : Math.max(0.01, Store.roundQty(line.qty - step));
        activePosCartLineId = line.cartLineId;
        renderPos(getEnrichedProducts());
        return;
      }
      const row = e.target.closest('.pos-cart-line');
      if (row && !e.target.closest('input, select, button')) {
        activePosCartLineId = row.dataset.lineId;
        posCartEl.querySelectorAll('.pos-cart-line').forEach((tr) => {
          tr.classList.toggle('is-selected', tr.dataset.lineId === activePosCartLineId);
        });
        const selLine = posCart.find((x) => x.cartLineId === activePosCartLineId);
        const selProd = selLine ? state.products.find((p) => p.id === selLine.productId) : null;
        const hintEl = document.getElementById('posSelectedLineHint');
        if (hintEl && selLine && selProd) {
          hintEl.textContent = `Baris aktif: ${selProd.name} (${formatQty(selLine.qty)} ${selLine.unitName})`;
        }
      }
    });
    posCartEl.addEventListener('input', (e) => {
      const priceIn = e.target.closest('.pos-line-price-input');
      if (!priceIn) return;
      const caretBefore = priceIn.selectionStart;
      const { formatted, caret } = formatLiveRupiahTyping(priceIn.value, caretBefore);
      if (priceIn.value !== formatted) {
        priceIn.value = formatted;
        if (typeof priceIn.setSelectionRange === 'function') {
          priceIn.setSelectionRange(caret, caret);
        }
      }
      const line = posCart.find((x) => x.cartLineId === priceIn.dataset.lineId);
      if (line) {
        line.manualUnitPrice = Math.max(0, parseRupiah(priceIn.value));
        activePosCartLineId = line.cartLineId;
        const evalRes = refreshPosTotalsOnly();
        const evalLine = (evalRes.lines || []).find((l) => l.cartLineId === line.cartLineId);
        const tr = priceIn.closest('tr');
        const subEl = tr ? tr.querySelector('.pos-line-subtotal') : null;
        if (evalLine && subEl) {
          subEl.textContent = formatRupiah(evalLine.subtotal);
        }
      }
    });
    posCartEl.addEventListener('change', (e) => {
      const qtyIn = e.target.closest('.pos-qty-input');
      const unitSel = e.target.closest('.pos-unit-select');
      const priceIn = e.target.closest('.pos-line-price-input');
      const discIn = e.target.closest('.pos-line-disc-input');
      if (qtyIn) {
        const line = posCart.find((x) => x.cartLineId === qtyIn.dataset.lineId);
        if (line) {
          line.qty = Math.max(0.01, Store.roundQty(qtyIn.value));
          activePosCartLineId = line.cartLineId;
          renderPos(getEnrichedProducts());
        }
      } else if (unitSel) {
        const line = posCart.find((x) => x.cartLineId === unitSel.dataset.lineId);
        if (line) {
          line.unitName = unitSel.value;
          delete line.manualUnitPrice;
          activePosCartLineId = line.cartLineId;
          renderPos(getEnrichedProducts());
        }
      } else if (priceIn) {
        const line = posCart.find((x) => x.cartLineId === priceIn.dataset.lineId);
        if (line) {
          line.manualUnitPrice = Math.max(0, parseRupiah(priceIn.value));
          activePosCartLineId = line.cartLineId;
          renderPos(getEnrichedProducts());
        }
      } else if (discIn) {
        const line = posCart.find((x) => x.cartLineId === discIn.dataset.lineId);
        if (line) {
          line.manualDiscount = Math.max(0, parseRupiah(discIn.value));
          activePosCartLineId = line.cartLineId;
          renderPos(getEnrichedProducts());
        }
      }
    });

    function refreshPosTotalsOnly() {
      const customer = (state.customers || []).find((c) => c.id === posCustomerId);
      const evalRes = Pricing.evaluatePosCart(
        posCart,
        state.products,
        customer,
        state.settings,
        getPosExtraPricingOptions()
      );
      document.getElementById('posSubtotalVal').textContent = formatRupiah(evalRes.regularSubtotal);
      const discRow = document.getElementById('posDiscountRow');
      discRow.hidden = evalRes.resellerSavings <= 0;
      document.getElementById('posDiscountVal').textContent = '-' + formatRupiah(evalRes.resellerSavings);
      document.getElementById('posGrandTotalVal').textContent = formatRupiah(evalRes.grandTotal);
      updatePosChangeDisplay(evalRes.grandTotal);
      return evalRes;
    }

    function bindPosSummaryRupiahInput(el, onValueChange) {
      if (!el) return;
      el.addEventListener('keydown', (e) => {
        if (e.key === '.' && !el.value.includes(',')) {
          e.preventDefault();
          const val = el.value;
          const start = el.selectionStart ?? val.length;
          const end = el.selectionEnd ?? start;
          const nextRaw = val.slice(0, start) + ',' + val.slice(end);
          const { formatted, caret } = formatLiveRupiahTyping(nextRaw, start + 1);
          el.value = formatted;
          if (typeof el.setSelectionRange === 'function') el.setSelectionRange(caret, caret);
          onValueChange(parseRupiah(el.value));
        }
      });
      el.addEventListener('input', () => {
        const caretBefore = el.selectionStart;
        const { formatted, caret } = formatLiveRupiahTyping(el.value, caretBefore);
        if (el.value !== formatted) {
          el.value = formatted;
          if (typeof el.setSelectionRange === 'function') el.setSelectionRange(caret, caret);
        }
        onValueChange(parseRupiah(el.value));
      });
    }

    bindPosSummaryRupiahInput(document.getElementById('posOrderDiscountInput'), (val) => {
      if ((Number(val) || 0) > 0 && !hasPermission('pos_special_discount')) {
        const el = document.getElementById('posOrderDiscountInput');
        if (el) el.value = posOrderDiscount > 0 ? formatRupiahInput(posOrderDiscount) : '';
        guardPermission('pos_special_discount', 'Berikan Diskon / Potongan Nota', () => {
          posOrderDiscount = Math.max(0, Number(val) || 0);
          if (el) el.value = posOrderDiscount > 0 ? formatRupiahInput(posOrderDiscount) : '';
          refreshPosTotalsOnly();
        });
        return;
      }
      posOrderDiscount = Math.max(0, Number(val) || 0);
      refreshPosTotalsOnly();
    });
    bindPosSummaryRupiahInput(document.getElementById('posTaxFeeInput'), (val) => {
      posTaxFee = Math.max(0, Number(val) || 0);
      refreshPosTotalsOnly();
    });
    openShiftDenomCtrl = createShiftDenomController({
      prefix: 'open',
      cashInputId: 'shiftOpeningCashInput',
      rowsId: 'openShiftDenomRows',
      totalId: 'openShiftDenomTotal',
      badgeId: 'openShiftDenomBadge',
      resetBtnId: 'btnResetOpenDenom',
      warnBannerId: 'openShiftDenomWarnBanner',
    });
    openShiftDenomCtrl.bind();

    closeShiftDenomCtrl = createShiftDenomController({
      prefix: 'close',
      cashInputId: 'shiftClosingActualInput',
      rowsId: 'closeShiftDenomRows',
      totalId: 'closeShiftDenomTotal',
      badgeId: 'closeShiftDenomBadge',
      resetBtnId: 'btnResetCloseDenom',
      warnBannerId: 'closeShiftDenomWarnBanner',
      onCashSynced: () => updateCloseShiftVariancePreview(),
    });
    closeShiftDenomCtrl.bind();

    operShiftDenomCtrl = createShiftDenomController({
      prefix: 'oper',
      cashInputId: 'operDrawerCashInput',
      rowsId: 'operShiftDenomRows',
      totalId: 'operShiftDenomTotal',
      badgeId: 'operShiftDenomBadge',
      resetBtnId: 'btnResetOperDenom',
      warnBannerId: 'operShiftDenomWarnBanner',
      onCashSynced: () => updateOperHandoverVarianceNotice(),
    });
    operShiftDenomCtrl.bind();

    // Cashier Shift Events
    document.getElementById('btnPosShiftAction')?.addEventListener('click', () => {
      const activeShift = getActiveShift();
      const sess = state.activeCashierSession;
      if (activeShift) {
        const isOwnOrNoSess =
          !sess ||
          (activeShift.cashierId && sess.cashierId && activeShift.cashierId === sess.cashierId) ||
          String(activeShift.cashierName || '').trim().toLowerCase() === String(sess.cashierName || '').trim().toLowerCase();
        if (!isOwnOrNoSess && Store.isHandoverWindow(new Date())) {
          openOpenShiftModal({ forceNew: true });
        } else {
          openCloseShiftModal(activeShift.id);
        }
      } else {
        openOpenShiftModal();
      }
    });
    document.getElementById('btnHistoryShiftAction')?.addEventListener('click', () => {
      const activeShift = getActiveShift();
      if (activeShift) openCloseShiftModal(activeShift.id);
      else openOpenShiftModal();
    });
    document.getElementById('btnShiftReqOpenNow')?.addEventListener('click', () => {
      closeModal('shiftRequiredModal');
      openOpenShiftModal({ resumeCheckout: true });
    });
    document.getElementById('btnShiftReqContinueAnyway')?.addEventListener('click', () => {
      closeModal('shiftRequiredModal');
      checkoutPos({ bypassShiftCheck: true });
    });

    function submitOpenShift({ confirmDenomMismatch = false, mismatchNote = '' } = {}) {
      const issues = openShiftDenomCtrl ? openShiftDenomCtrl.getInvalidRows() : [];
      if (issues.length > 0 && !confirmDenomMismatch) {
        openShiftDenomMismatchWarning('open', issues);
        return;
      }

      const cashierName = document.getElementById('shiftCashierName')?.value.trim() || state.settings?.cashierName || 'Kasir';
      const selectId = document.getElementById('shiftCashierSelect')?.value || '';
      const bySelect = selectId && selectId !== '__CUSTOM__' ? findCashierByIdOrName({ cashierId: selectId }) : null;
      const matchedCashier =
        bySelect && bySelect.nama.toLowerCase() === cashierName.toLowerCase()
          ? bySelect
          : findCashierByIdOrName({ cashierName });

      const nowDate = new Date();
      const nowIso = nowDate.toISOString();
      const chosenShiftType = document.getElementById('openShiftTypeSelect')?.value || '';
      const resolvedShiftType = chosenShiftType
        ? Store.normalizeShiftType(chosenShiftType)
        : Store.detectShiftByTime(nowDate, matchedCashier?.shift_default || 'Fleksibel');

      const openingCash = openShiftDenomCtrl ? Math.max(0, openShiftDenomCtrl.getTotal()) : 0;
      const shiftId = Store.uid('shf');
      const clockInRes = performCashierClockIn({
        cashier: matchedCashier,
        cashierName,
        cashierRole: matchedCashier?.role || Store.fromAppRole(getActiveUserRole()),
        shiftType: resolvedShiftType,
        nowDate,
        allowBypassPin: true,
        allowEarlyWithoutConfirm: true,
        shiftId,
      });
      if (!clockInRes.ok) {
        showToast(clockInRes.error || 'Gagal mencatat absen masuk shift.', 'error');
        return;
      }

      state.shifts = state.shifts || [];
      const validationMeta =
        issues.length > 0
          ? {
              hasNonMultiple: true,
              status: 'NON_MULTIPLE_CONFIRMED',
              confirmedAt: nowIso,
              note: String(mismatchNote || '').trim(),
              issues: issues.map((x) => ({
                denom: x.denom,
                enteredAmount: x.enteredAmount,
                remainder: x.remainder,
              })),
            }
          : null;

      const newShift = {
        id: shiftId,
        shiftNo: `SHF-${Store.todayIso().replace(/-/g, '')}-${String(state.shifts.length + 1).padStart(2, '0')}`,
        cashierId: matchedCashier?.id || '',
        cashierName,
        shiftType: clockInRes.evalIn.shiftType,
        attendanceLogId: clockInRes.attendanceLog?.id || '',
        openingCash,
        openedAt: nowIso,
        closedAt: null,
        status: 'open',
        txCount: 0,
        cashSalesTotal: 0,
        nonCashSalesTotal: 0,
        cashExpenseTotal: 0,
        totalSales: 0,
        expectedCash: openingCash,
        closingCashActual: null,
        variance: 0,
        closeNote: '',
        approvalStatus: 'not_required',
        reviewedBy: '',
        reviewerRole: '',
        reviewedAt: null,
        reviewNote: '',
        openingDenominationBreakdown: openShiftDenomCtrl ? openShiftDenomCtrl.getBreakdown() : null,
        openingDenominationAmounts: openShiftDenomCtrl ? openShiftDenomCtrl.getAmounts() : null,
        openingDenominationValidation: validationMeta,
        closingDenominationBreakdown: null,
        closingDenominationAmounts: null,
        closingDenominationValidation: null,
      };
      state.shifts.push(newShift);
      if (state.activeCashierSession) {
        state.activeCashierSession.shiftId = newShift.id;
        const sInList = getActiveCashierSessions().find((s) => isSameCashierSession(s, state.activeCashierSession));
        if (sInList) sInList.shiftId = newShift.id;
      }
      recordAuditLog({
        module: 'SHIFT',
        action: 'SHIFT_OPEN',
        refNo: newShift.shiftNo,
        summary: `Buka Shift ${cashierName} (${clockInRes.evalIn.shiftType}) • Modal Awal ${formatRupiah(openingCash)}`,
      });
      persist();
      closeModal('openShiftModal');
      renderActiveTab();
      renderGlobalBadges(getEnrichedProducts());
      const attBadgeText = clockInRes.evalIn.isLate
        ? `Absen: Terlambat +${clockInRes.evalIn.lateMinutes} mnt`
        : clockInRes.evalIn.isTooEarly
          ? `Absen: Masuk Awal`
          : `Absen: Tepat Waktu`;
      showToast(`Shift ${cashierName} (${clockInRes.evalIn.shiftType}) dibuka • ${attBadgeText} • Modal awal: ${formatRupiah(openingCash)}.`);

      const shouldResume = shiftOpenResumeCheckout;
      shiftOpenResumeCheckout = false;
      if (shouldResume && posCart.length) {
        checkoutPos();
      } else if (activeTab === 'pos' && !isPosPaymentOrProtectedFocus()) {
        focusNoScroll(document.getElementById('posSearchInput'));
      }
    }

    function submitCloseShift({ confirmDenomMismatch = false, mismatchNote = '' } = {}) {
      const activeShift = activeClosingShiftId
        ? (state.shifts || []).find((s) => s && s.id === activeClosingShiftId && s.status === 'open') || getActiveShift()
        : getActiveShift();
      if (!activeShift) {
        activeClosingShiftId = null;
        closeModal('closeShiftModal');
        return;
      }
      const issues = closeShiftDenomCtrl ? closeShiftDenomCtrl.getInvalidRows() : [];
      if (issues.length > 0 && !confirmDenomMismatch) {
        openShiftDenomMismatchWarning('close', issues);
        return;
      }

      const nowDate = new Date();
      const closedAtIso = nowDate.toISOString();
      const earlyReason = document.getElementById('shiftEarlyLeaveReasonInput')?.value.trim() || '';
      const alsoLogout = Boolean(document.getElementById('closeShiftAlsoLogoutCheck')?.checked ?? true);
      const clockOutRes = performCashierClockOut({
        attendanceLogId: activeShift.attendanceLogId || '',
        cashierId: activeShift.cashierId || '',
        cashierName: activeShift.cashierName || '',
        shiftId: activeShift.id,
        shiftType: activeShift.shiftType || state.activeCashierSession?.shiftType || Store.detectShiftByTime(activeShift.openedAt),
        nowDate,
        earlyLeaveReason: earlyReason,
        note: `Tutup Shift ${activeShift.shiftNo || ''}`.trim(),
        logoutSession: alsoLogout,
      });
      if (!clockOutRes.ok) {
        showToast(clockOutRes.error || 'Gagal mencatat absen keluar shift.', 'warning');
        if (clockOutRes.needsReason) {
          focusNoScroll(document.getElementById('shiftEarlyLeaveReasonInput'));
        }
        return;
      }

      const actualCash = closeShiftDenomCtrl ? Math.max(0, closeShiftDenomCtrl.getTotal()) : 0;
      const summary = computeShiftSummary(activeShift);
      const variance = actualCash - summary.expectedCash;
      const baseNote = document.getElementById('shiftCloseNoteInput')?.value.trim() || '';
      const cleanMismatchNote = String(mismatchNote || '').trim();
      const noteSegments = [];
      if (baseNote) noteSegments.push(baseNote);
      if (earlyReason) noteSegments.push(`Pulang awal: ${earlyReason}`);
      if (cleanMismatchNote) noteSegments.push(`Pecahan non-kelipatan: ${cleanMismatchNote}`);
      const closeNote = noteSegments.join(' | ');
      const shouldPrint = Boolean(document.getElementById('closeShiftAutoPrintCheck')?.checked);
      const validationMeta =
        issues.length > 0
          ? {
              hasNonMultiple: true,
              status: 'NON_MULTIPLE_CONFIRMED',
              confirmedAt: closedAtIso,
              note: cleanMismatchNote,
              issues: issues.map((x) => ({
                denom: x.denom,
                enteredAmount: x.enteredAmount,
                remainder: x.remainder,
              })),
            }
          : null;

      const approvalStatus = variance === 0 ? 'not_required' : 'pending_review';
      Object.assign(activeShift, summary, {
        status: 'closed',
        closedAt: closedAtIso,
        closingCashActual: actualCash,
        variance,
        closeNote,
        approvalStatus,
        reviewedBy: '',
        reviewerRole: '',
        reviewedAt: null,
        reviewNote: '',
        closingDenominationBreakdown: closeShiftDenomCtrl ? closeShiftDenomCtrl.getBreakdown() : null,
        closingDenominationAmounts: closeShiftDenomCtrl ? closeShiftDenomCtrl.getAmounts() : null,
        closingDenominationValidation: validationMeta,
      });
      recordAuditLog({
        module: 'SHIFT',
        action: 'SHIFT_CLOSE',
        refNo: activeShift.shiftNo || activeShift.id,
        summary: `Tutup Shift ${activeShift.cashierName} • Kas Fisik ${formatRupiah(actualCash)} • Selisih ${variance >= 0 ? '+' : ''}${formatRupiah(variance)} (${approvalStatus})`,
      });
      activeClosingShiftId = null;
      persist();
      closeModal('closeShiftModal');
      renderActiveTab();
      renderGlobalBadges(getEnrichedProducts());
      showToast(
        variance === 0
          ? `Shift ${activeShift.cashierName} ditutup (${clockOutRes.evalOut.status}) — Kas Pas / Balance (Rp 0,00).`
          : `Shift ${activeShift.cashierName} ditutup (${clockOutRes.evalOut.status}) — Selisih ${variance > 0 ? '+' : ''}${formatRupiah(variance)} (Menunggu Review Admin).`
      );
      if (shouldPrint && typeof Export.printShiftSummary === 'function') {
        Export.printShiftSummary(activeShift, state.settings);
      }
      syncAuthGateUi({ focusPin: !isUserAuthenticated() });
    }

    document.getElementById('btnShiftDenomWarnFix')?.addEventListener('click', () => {
      const ctx = pendingDenomWarnContext;
      pendingDenomWarnContext = null;
      closeModal('shiftDenomWarningModal');
      if (!ctx) return;
      const ctrl = ctx.mode === 'close' ? closeShiftDenomCtrl : ctx.mode === 'oper' ? operShiftDenomCtrl : openShiftDenomCtrl;
      if (ctrl) ctrl.focusRow(ctx.firstInvalidDenom);
    });
    document.getElementById('btnShiftDenomWarnConfirmSave')?.addEventListener('click', () => {
      const ctx = pendingDenomWarnContext;
      const note = document.getElementById('shiftDenomWarnNoteInput')?.value.trim() || '';
      pendingDenomWarnContext = null;
      closeModal('shiftDenomWarningModal');
      if (!ctx) return;
      if (ctx.mode === 'close') {
        submitCloseShift({ confirmDenomMismatch: true, mismatchNote: note });
      } else if (ctx.mode === 'oper') {
        submitOperShift({ confirmDenomMismatch: true, mismatchNote: note });
      } else {
        submitOpenShift({ confirmDenomMismatch: true, mismatchNote: note });
      }
    });

    document.getElementById('openShiftForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitOpenShift();
    });
    document.getElementById('btnCloseShiftPrintOnly')?.addEventListener('click', () => {
      const activeShift = getActiveShift();
      if (!activeShift) return;
      const summary = computeShiftSummary(activeShift);
      const actualCash = closeShiftDenomCtrl ? Math.max(0, closeShiftDenomCtrl.getTotal()) : 0;
      const note = document.getElementById('shiftCloseNoteInput')?.value.trim() || '';
      const previewShift = Object.assign({}, activeShift, summary, {
        closingCashActual: actualCash,
        variance: actualCash - summary.expectedCash,
        closeNote: note,
        closingDenominationBreakdown: closeShiftDenomCtrl ? closeShiftDenomCtrl.getBreakdown() : null,
        closingDenominationAmounts: closeShiftDenomCtrl ? closeShiftDenomCtrl.getAmounts() : null,
      });
      if (typeof Export.printShiftSummary === 'function') {
        Export.printShiftSummary(previewShift, state.settings);
      }
    });
    document.getElementById('closeShiftForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitCloseShift();
    });
    function syncShiftReviewModalPermissions() {
      const allowed = hasPermission('fin_approve_shift');
      const lockNotice = document.getElementById('shiftReviewRoleLockNotice');
      const reviewerEl = document.getElementById('shiftReviewerNameInput');
      const noteEl = document.getElementById('shiftReviewNoteInput');
      const approveBtn = document.getElementById('btnShiftApprove');
      const rejectBtn = document.getElementById('btnShiftReject');
      if (lockNotice) lockNotice.hidden = allowed;
      if (reviewerEl) reviewerEl.disabled = !allowed;
      if (noteEl) noteEl.disabled = !allowed;
      if (approveBtn) approveBtn.disabled = !allowed;
      if (rejectBtn) rejectBtn.disabled = !allowed;
    }

    function openShiftReviewModal(shiftId) {
      const s = (state.shifts || []).find((x) => x.id === shiftId);
      if (!s || s.status !== 'closed') return;
      if (!hasPermission('fin_approve_shift')) {
        showToast('Persetujuan selisih khusus Admin / Owner (RJAB). Ubah mode aktif atau login Admin/Owner terlebih dahulu.', 'warning');
      }
      activeReviewShiftId = s.id;
      const variance = Number(s.variance) || 0;
      const expectedCash = Number(s.expectedCash) || 0;
      const actualCash = Number(s.closingCashActual) || 0;

      const metaEl = document.getElementById('shiftReviewMeta');
      if (metaEl) {
        metaEl.textContent = `${s.shiftNo || s.id} • Kasir: ${s.cashierName || '-'} • Tutup: ${formatShiftDateTime(s.closedAt)}`;
      }
      const expEl = document.getElementById('shiftReviewExpected');
      if (expEl) expEl.textContent = formatRupiah(expectedCash);
      const actEl = document.getElementById('shiftReviewActual');
      if (actEl) actEl.textContent = formatRupiah(actualCash);
      const varEl = document.getElementById('shiftReviewVariance');
      if (varEl) varEl.textContent = variance > 0 ? `+${formatRupiah(variance)}` : formatRupiah(variance);
      const closeNoteEl = document.getElementById('shiftReviewCloseNote');
      if (closeNoteEl) closeNoteEl.textContent = `Catatan Kasir: ${s.closeNote || '-'}`;

      const badgeEl = document.getElementById('shiftReviewCurrentBadge');
      if (badgeEl) {
        if (s.approvalStatus === 'approved') {
          badgeEl.className = 'badge badge-optimal';
          badgeEl.textContent = 'Disetujui';
        } else if (s.approvalStatus === 'rejected') {
          badgeEl.className = 'badge badge-critical';
          badgeEl.textContent = 'Ditolak / Klarifikasi';
        } else {
          badgeEl.className = 'badge badge-reorder';
          badgeEl.textContent = 'Menunggu Review';
        }
      }
      const reviewerEl = document.getElementById('shiftReviewerNameInput');
      if (reviewerEl) {
        reviewerEl.value = s.reviewedBy || state.settings?.defaultOfficer || state.settings?.cashierName || 'Admin';
      }
      const noteEl = document.getElementById('shiftReviewNoteInput');
      if (noteEl) noteEl.value = s.reviewNote || '';
      syncShiftReviewModalPermissions();
      openModal('shiftReviewModal');
      if (noteEl && isAdminOrOwnerRole()) focusNoScroll(noteEl);
    }

    function submitShiftReviewDecision(decision) {
      if (!hasPermission('fin_approve_shift')) {
        showToast('Akses ditolak: Persetujuan selisih khusus Admin / Owner (RJAB).', 'warning');
        syncShiftReviewModalPermissions();
        return false;
      }
      const s = (state.shifts || []).find((x) => x.id === activeReviewShiftId);
      if (!s) {
        closeModal('shiftReviewModal');
        return false;
      }
      const reviewerRole = getActiveUserRole();
      const reviewer = document.getElementById('shiftReviewerNameInput')?.value.trim() || state.settings?.defaultOfficer || 'Admin';
      const reviewNote = document.getElementById('shiftReviewNoteInput')?.value.trim() || '';
      if (decision === 'rejected' && !reviewNote) {
        showToast('Isi Catatan Reviewer / Admin sebagai alasan penolakan atau klarifikasi.', 'warning');
        return false;
      }
      s.approvalStatus = decision === 'approved' ? 'approved' : 'rejected';
      s.reviewedBy = reviewer;
      s.reviewerRole = reviewerRole;
      s.reviewedAt = new Date().toISOString();
      s.reviewNote = reviewNote;
      recordAuditLog({
        module: 'SHIFT',
        action: 'SHIFT_REVIEW',
        refNo: s.shiftNo || s.id,
        summary: `Review Selisih Shift ${s.shiftNo || s.cashierName}: ${decision === 'approved' ? 'Disetujui' : 'Ditolak / Klarifikasi'}${reviewNote ? ` (${reviewNote})` : ''}`,
      });
      persist();
      closeModal('shiftReviewModal');
      activeReviewShiftId = null;
      renderHistory();
      showToast(
        decision === 'approved'
          ? `Selisih shift ${s.shiftNo || s.cashierName} disetujui oleh ${reviewer} (${reviewerRole === 'owner' ? 'Owner' : 'Admin'}).`
          : `Shift ${s.shiftNo || s.cashierName} ditolak / diminta klarifikasi oleh ${reviewer} (${reviewerRole === 'owner' ? 'Owner' : 'Admin'}).`,
        decision === 'approved' ? 'success' : 'warning'
      );
      return true;
    }

    document.getElementById('activeRoleSelect')?.addEventListener('change', (e) => {
      const prevRole = getActiveUserRole();
      const nextRole = ['cashier', 'admin', 'owner'].includes(String(e.target.value || '').toLowerCase())
        ? String(e.target.value).toLowerCase()
        : 'cashier';
      const applyRoleSwitch = (authorizer = null) => {
        state.settings.activeRole = nextRole;
        state.settings.activeJabatan = Store.getDefaultJabatanByRole(Store.fromAppRole(nextRole), state.activeCashierSession?.shiftType || 'Fleksibel');
        const pop = document.getElementById('topbarProfilePopover');
        if (pop) pop.hidden = true;
        document.getElementById('onlineStatusPill')?.setAttribute?.('aria-expanded', 'false');
        recordAuditLog({
          module: 'AUTH',
          action: 'ROLE_SWITCH',
          refNo: nextRole.toUpperCase(),
          summary: `Ganti Mode Peran aktif: ${Store.fromAppRole(prevRole)} → ${Store.fromAppRole(nextRole)}`,
          authorizedBy: authorizer,
        });
        persist();
        renderGlobalBadges(getEnrichedProducts());
        if (!canAccessTab(activeTab)) {
          switchTab('pos');
        } else {
          renderActiveTab();
        }
        const reviewModal = document.getElementById('shiftReviewModal');
        if (reviewModal && !reviewModal.hidden) syncShiftReviewModalPermissions();
        const labelMap = { cashier: 'Kasir', admin: 'Admin', owner: 'Owner' };
        showToast(`Mode peran aktif: ${labelMap[nextRole]}.`);
      };

      const sess = state.activeCashierSession;
      const rank = { cashier: 1, admin: 2, owner: 3 };
      const sessRank = sess ? rank[Store.toAppRole(sess.role)] || 1 : 0;
      // Bila ada sesi user aktif yang bukan Owner dan mencoba naik ke role di atas levelnya, wajib otorisasi PIN!
      if (sess && rank[nextRole] > sessRank) {
        e.target.value = prevRole;
        const permKey = nextRole === 'owner' ? 'sys_settings_rjab' : 'fin_approve_shift';
        openSupervisorAuthModal({
          permKey,
          actionLabel: `Beralih ke Mode ${Store.fromAppRole(nextRole)}`,
          onAuthorized: (authorizer) => {
            e.target.value = nextRole;
            applyRoleSwitch(authorizer);
          },
        });
        return;
      }
      applyRoleSwitch(null);
    });

    document.getElementById('shiftFilterBar')?.addEventListener('click', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-shift-filter') : null;
      if (!btn || !btn.dataset?.shiftFilter) return;
      shiftHistoryFilter = btn.dataset.shiftFilter;
      renderHistory();
    });
    document.getElementById('btnShiftApprove')?.addEventListener('click', () => submitShiftReviewDecision('approved'));
    document.getElementById('btnShiftReject')?.addEventListener('click', () => submitShiftReviewDecision('rejected'));

    document.getElementById('shiftHistoryBody')?.addEventListener('click', (e) => {
      const reviewBtn = e.target.closest('.btn-review-shift');
      if (reviewBtn) {
        openShiftReviewModal(reviewBtn.dataset.id);
        return;
      }
      const denomBtn = e.target.closest('.btn-toggle-shift-denom');
      if (denomBtn) {
        const detailRow = document.getElementById(`shiftDetailRow_${denomBtn.dataset.id}`);
        if (detailRow) detailRow.hidden = !detailRow.hidden;
        return;
      }
      const printBtn = e.target.closest('.btn-print-shift');
      if (printBtn) {
        const s = (state.shifts || []).find((x) => x.id === printBtn.dataset.id);
        if (s && typeof Export.printShiftSummary === 'function') {
          const payload = s.status === 'open' ? Object.assign({}, s, computeShiftSummary(s)) : s;
          Export.printShiftSummary(payload, state.settings);
        }
        return;
      }
      const closeBtn = e.target.closest('.btn-close-shift-row');
      if (closeBtn) {
        openCloseShiftModal(closeBtn.dataset.id);
      }
    });
    document.getElementById('posTxNoteInput')?.addEventListener('input', (e) => {
      posTxNote = e.target.value;
    });

    // Izinkan tombol titik '.' memicu koma desimal ',' bila belum ada koma
    paidEl.addEventListener('keydown', (e) => {
      if (e.key === '.') {
        e.preventDefault();
        const val = paidEl.value;
        if (!val.includes(',')) {
          const start = paidEl.selectionStart ?? val.length;
          const end = paidEl.selectionEnd ?? start;
          const nextRaw = val.slice(0, start) + ',' + val.slice(end);
          const { formatted, caret } = formatLiveRupiahTyping(nextRaw, start + 1);
          paidEl.value = formatted;
          if (typeof paidEl.setSelectionRange === 'function') {
            paidEl.setSelectionRange(caret, caret);
          }
          refreshPosTotalsOnly();
        }
      }
    });

    paidEl.addEventListener('input', () => {
      const caretBefore = paidEl.selectionStart;
      const { formatted, caret } = formatLiveRupiahTyping(paidEl.value, caretBefore);
      if (paidEl.value !== formatted) {
        paidEl.value = formatted;
        if (typeof paidEl.setSelectionRange === 'function') {
          paidEl.setSelectionRange(caret, caret);
        }
      }
      refreshPosTotalsOnly();
    });

    document.getElementById('posQuickCashBar').addEventListener('click', (e) => {
      const btn = e.target.closest('.pos-cash-btn');
      if (!btn) return;
      const evalRes = refreshPosTotalsOnly();
      const mode = btn.dataset.cash;
      if (mode === 'CLEAR') {
        paidEl.value = '';
      } else if (mode === 'EXACT') {
        paidEl.value = formatRupiahInput(evalRes.grandTotal);
      } else {
        paidEl.value = formatRupiahInput(parseRupiah(mode));
      }
      updatePosChangeDisplay(evalRes.grandTotal);
      focusNoScroll(paidEl);
    });
    document.getElementById('btnPosHold').addEventListener('click', holdCurrentCart);
    document.getElementById('btnPosViewHeld').addEventListener('click', openHeldCartsModal);
    document.getElementById('btnPosClear').addEventListener('click', () => {
      if (!posCart.length || confirm('Batalkan dan kosongkan keranjang belanja?')) {
        posCart = [];
        lastUpdatedCartLineId = null;
        activePosCartLineId = null;
        posOrderDiscount = 0;
        posTaxFee = 0;
        posTxNote = '';
        document.getElementById('posPaidAmount').value = '';
        const discIn = document.getElementById('posOrderDiscountInput');
        if (discIn) discIn.value = '';
        const taxIn = document.getElementById('posTaxFeeInput');
        if (taxIn) taxIn.value = '';
        const noteIn = document.getElementById('posTxNoteInput');
        if (noteIn) noteIn.value = '';
        resetPosQuickQty();
        renderPos(getEnrichedProducts());
      }
    });
    document.getElementById('btnPosCheckout').addEventListener('click', checkoutPos);

    document.getElementById('heldCartsBody').addEventListener('click', (e) => {
      const resBtn = e.target.closest('.btn-resume-hold');
      const delBtn = e.target.closest('.btn-delete-hold');
      if (resBtn) {
        const h = (state.heldTransactions || []).find((x) => x.id === resBtn.dataset.id);
        if (!h) return;
        posCart = (h.items || []).map((it) => Object.assign({}, it));
        if (h.customerId) posCustomerId = h.customerId;
        posOrderDiscount = Math.max(0, Number(h.orderDiscount) || 0);
        posTaxFee = Math.max(0, Number(h.taxFee) || 0);
        posTxNote = String(h.note || '');
        const discIn = document.getElementById('posOrderDiscountInput');
        if (discIn) discIn.value = posOrderDiscount > 0 ? formatRupiahInput(posOrderDiscount) : '';
        const taxIn = document.getElementById('posTaxFeeInput');
        if (taxIn) taxIn.value = posTaxFee > 0 ? formatRupiahInput(posTaxFee) : '';
        const noteIn = document.getElementById('posTxNoteInput');
        if (noteIn) noteIn.value = posTxNote;
        state.heldTransactions = state.heldTransactions.filter((x) => x.id !== h.id);
        if (typeof Store.loadPosAutoHoldDraft === 'function' && Store.loadPosAutoHoldDraft()?.id === h.id) {
          Store.clearPosAutoHoldDraft();
        }
        persist();
        closeModal('heldCartsModal');
        renderActiveTab();
        showToast('Keranjang Hold dipulihkan.');
      } else if (delBtn) {
        if (typeof Store.loadPosAutoHoldDraft === 'function' && Store.loadPosAutoHoldDraft()?.id === delBtn.dataset.id) {
          Store.clearPosAutoHoldDraft();
        }
        state.heldTransactions = (state.heldTransactions || []).filter((x) => x.id !== delBtn.dataset.id);
        persist();
        openHeldCartsModal();
        renderGlobalBadges(getEnrichedProducts());
      }
    });

    // AI Chat-to-Cart Modal Events
    document.getElementById('btnOpenAiChatCart').addEventListener('click', () => {
      document.getElementById('aiChatPreviewBox').innerHTML = '';
      document.getElementById('btnApplyAiCart').disabled = true;
      openModal('aiChatCartModal');
    });
    document.getElementById('btnFillSampleWa').addEventListener('click', () => {
      document.getElementById('aiWaInput').value =
        'Halo kak mau pesan:\n- bolt tuna repack 2 kilo\n- wf whiskas tuna 4 pouch\n- pakan curah salmon 500 gr\n- pasir 1';
    });
    document.getElementById('btnRunAiChatParse').addEventListener('click', async () => {
      const txt = document.getElementById('aiWaInput').value.trim();
      if (!txt) {
        showToast('Tempel pesan WhatsApp pelanggan terlebih dahulu.', 'warning');
        return;
      }
      const btn = document.getElementById('btnRunAiChatParse');
      btn.disabled = true;
      btn.textContent = 'Memproses AI...';
      try {
        const res = await AI.parseWhatsAppOrder(txt, state.products, state.settings);
        renderAiChatPreview(res);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Proses ke Pratinjau Keranjang';
        btn.innerHTML = `${uiIconHtml('sparkles', { size: 15 })}<span>Proses ke Pratinjau Keranjang</span>`;
      }
    });
    document.getElementById('aiChatPreviewBox').addEventListener('change', (e) => {
      const idx = Number(e.target.dataset.idx);
      if (isNaN(idx) || !lastAiChatItems[idx]) return;
      if (e.target.classList.contains('ai-item-prod')) {
        lastAiChatItems[idx].product_id = e.target.value;
      } else if (e.target.classList.contains('ai-item-qty')) {
        lastAiChatItems[idx].qty = Math.max(0.01, Number(e.target.value) || 1);
      }
    });
    document.getElementById('btnApplyAiCart').addEventListener('click', () => {
      let added = 0;
      lastAiChatItems.forEach((it) => {
        if (it.product_id) {
          addToPosCart(it.product_id, Math.max(0.01, Number(it.qty) || 1));
          added += 1;
        }
      });
      closeModal('aiChatCartModal');
      if (added) showToast(`${added} item dari AI Chat-to-Cart masuk ke keranjang!`);
    });

    // Auto-Repack Events
    document.getElementById('repSourceProduct').addEventListener('change', refreshRepackBatches);
    ['repSourceBatch', 'repQtySource', 'repQtyTarget', 'repPackagingCost'].forEach((id) => {
      document.getElementById(id).addEventListener('input', updateRepackPreview);
    });
    document.getElementById('repackForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const srcId = document.getElementById('repSourceProduct').value;
      const batchId = document.getElementById('repSourceBatch').value;
      const tgtId = document.getElementById('repTargetProduct').value;
      const qtySrc = Math.max(0.01, Store.roundQty(document.getElementById('repQtySource').value));
      const qtyTgt = Math.max(0.01, Store.roundQty(document.getElementById('repQtyTarget').value));
      const packCost = Math.max(0, Number(document.getElementById('repPackagingCost').value) || 0);

      const srcProd = state.products.find((p) => p.id === srcId);
      if (!srcProd) return;
      if (qtySrc > Store.roundQty(srcProd.stock) + 1e-6) {
        showToast(`Stok ${srcProd.name} tidak cukup (tersisa ${srcProd.stock}).`, 'error');
        return;
      }

      let sourceBatch = (state.productBatches || []).find((b) => b.id === batchId);
      let inheritedExp = sourceBatch?.expiryDate || srcProd.expiryDate || '';
      let srcBuyPrice = sourceBatch ? Number(sourceBatch.buyPrice) || srcProd.costPrice : srcProd.costPrice;
      const srcPrevStock = Store.roundQty(srcProd.stock);
      const srcPrevHpp = Number(srcProd.costPrice) || 0;

      if (sourceBatch) {
        if (qtySrc > Number(sourceBatch.remainingQty) + 1e-6) {
          showToast(`Stok batch ${sourceBatch.batchCode} hanya tersisa ${sourceBatch.remainingQty}.`, 'error');
          return;
        }
        sourceBatch.remainingQty = Store.roundQty(sourceBatch.remainingQty - qtySrc);
        Store.syncProductFromBatches(state, srcProd.id);
      } else {
        const dedRes = Store.deductStockFefo(state, srcProd, qtySrc);
        if (!dedRes.ok) {
          showToast(dedRes.error, 'error');
          return;
        }
      }

      const unitHpp = Math.round((srcBuyPrice * qtySrc + packCost) / qtyTgt);
      let tgtProd = state.products.find((p) => p.id === tgtId);
      if (tgtId === '__NEW__' || !tgtProd) {
        tgtProd = Store.normalizeProduct({
          id: Store.uid('prod'),
          sku: `${srcProd.sku}-RPK`,
          barcode: `2000${String(Date.now()).slice(-8)}`,
          name: `${srcProd.name.replace(/\(Karung\)/i, '').trim()} (Repack 1kg)`,
          brand: srcProd.brand,
          category: srcProd.category,
          supplier: srcProd.supplier,
          unit: 'Bks',
          stock: 0,
          avgDailySales: Math.max(1, srcProd.avgDailySales * 10),
          leadTimeDays: 1,
          costPrice: unitHpp,
          sellPrice: Math.ceil((unitHpp * 1.2) / 500) * 500,
          hppMethod: srcProd.hppMethod || 'FEFO',
          pricingMode: 'SINGLE',
          isRepack: true,
          parentId: srcProd.id,
          rack: srcProd.rack,
          expiryDate: inheritedExp,
          notes: `Repack otomatis dari ${srcProd.name}`,
        });
        state.products.push(tgtProd);
      }

      const tgtPrevStock = Store.roundQty(tgtProd.stock);
      const tgtPrevHpp = Number(tgtProd.costPrice) || 0;
      const newBatch = {
        id: Store.uid('bat'),
        productId: tgtProd.id,
        batchCode: `RPK-${Store.todayIso().replace(/-/g, '').slice(2)}`,
        expiryDate: inheritedExp,
        initialQty: qtyTgt,
        remainingQty: qtyTgt,
        buyPrice: unitHpp,
        unitCost: unitHpp,
        supplierName: sourceBatch?.supplierName || srcProd.supplier || tgtProd.supplier || 'Tanpa Supplier',
        supplierId: sourceBatch?.supplierId || srcProd.supplierId || tgtProd.supplierId || '',
        receivedAt: Store.todayIso(),
        createdAt: new Date().toISOString(),
      };
      state.productBatches = state.productBatches || [];
      state.productBatches.push(newBatch);

      const tgtMethod = tgtProd.hppMethod || 'FEFO';
      let tgtHppCalc = {
        kind: `${tgtMethod}_IN`,
        layers: [{ batchCode: newBatch.batchCode, receivedAt: newBatch.receivedAt, expiryDate: inheritedExp, qty: qtyTgt, buyPrice: unitHpp, afterRemaining: qtyTgt }],
      };
      if (tgtMethod === 'AVERAGE' && typeof Store.computeWeightedAverageCost === 'function') {
        const avgRes = Store.computeWeightedAverageCost(tgtPrevStock, tgtPrevHpp, qtyTgt, unitHpp);
        tgtProd.costPrice = avgRes.newAvgCost;
        tgtHppCalc = { kind: 'AVERAGE_IN', avgFormula: avgRes };
      } else {
        tgtProd.costPrice = unitHpp;
      }
      Store.syncProductFromBatches(state, tgtProd.id);

      const refNo = `RPK-${Store.todayIso().replace(/-/g, '')}-${String((state.repackRecords || []).length + 1).padStart(2, '0')}`;
      state.repackRecords = state.repackRecords || [];
      state.repackRecords.push({
        id: Store.uid('rpk'),
        timestamp: new Date().toISOString(),
        sourceProductId: srcProd.id,
        sourceBatchId: sourceBatch?.id || '',
        targetProductId: tgtProd.id,
        targetBatchId: newBatch.id,
        qtySource: qtySrc,
        qtyTarget: qtyTgt,
        packagingCost: packCost,
        unitHpp,
        inheritedExpiry: inheritedExp,
        createdBy: state.settings.cashierName || 'Kasir',
      });

      logMovement('REPACK_OUT', srcProd, -qtySrc, `Buka karung menjadi ${qtyTgt} ${tgtProd.unit} ${tgtProd.name}`, {
        refNo,
        batchId: sourceBatch?.id || '',
        batchCode: sourceBatch?.batchCode || '-',
        unitName: srcProd.unit,
        txQty: qtySrc,
        conversionQty: 1,
        txPrice: srcBuyPrice,
        txBasePrice: srcBuyPrice,
        hppMethod: srcProd.hppMethod || 'FEFO',
        prevStock: srcPrevStock,
        prevHpp: srcPrevHpp,
        afterHpp: Number(srcProd.costPrice) || srcPrevHpp,
        hppCalc: {
          kind: `${srcProd.hppMethod || 'FEFO'}_OUT`,
          costSnapshot: srcBuyPrice,
          totalCost: Planner.roundCurrency(srcBuyPrice * qtySrc),
          qtyOut: qtySrc,
          layers: [{
            batchCode: sourceBatch?.batchCode || '-',
            receivedAt: sourceBatch?.receivedAt || '',
            expiryDate: inheritedExp,
            qty: qtySrc,
            buyPrice: srcBuyPrice,
            afterRemaining: sourceBatch ? sourceBatch.remainingQty : srcProd.stock,
          }],
        },
      });
      logMovement('REPACK_IN', tgtProd, qtyTgt, `Hasil repack dari ${srcProd.name} (HPP ${formatRupiah(unitHpp)}, Exp ${inheritedExp || '-'})`, {
        refNo,
        batchId: newBatch.id,
        batchCode: newBatch.batchCode,
        unitName: tgtProd.unit,
        txQty: qtyTgt,
        conversionQty: 1,
        txPrice: unitHpp,
        txBasePrice: unitHpp,
        hppMethod: tgtMethod,
        prevStock: tgtPrevStock,
        prevHpp: tgtPrevHpp,
        afterHpp: Number(tgtProd.costPrice) || unitHpp,
        hppCalc: tgtHppCalc,
      });

      persist();
      closeModal('repackModal');
      renderActiveTab();
      showToast(`Auto-Repack selesai! ${qtyTgt} ${tgtProd.unit} ditambahkan (HPP ${formatRupiah(unitHpp)}).`);
    });

    // Open Label Barcode Modal Events
    document.getElementById('bcProductSelect').addEventListener('change', syncBarcodeInputsFromProduct);
    ['bcCodeInput', 'bcExpiryInput'].forEach((id) => document.getElementById(id).addEventListener('input', updateBarcodePreview));
    document.getElementById('btnBcGenerateCode').addEventListener('click', () => {
      document.getElementById('bcCodeInput').value = `2000${String(Date.now()).slice(-8)}`;
      updateBarcodePreview();
    });
    document.getElementById('btnBcSaveToProduct').addEventListener('click', () => {
      const p = state.products.find((x) => x.id === document.getElementById('bcProductSelect').value);
      if (!p) return;
      p.barcode = document.getElementById('bcCodeInput').value.trim() || p.sku;
      if (p.units?.[0]) p.units[0].unitBarcode = p.barcode;
      persist();
      renderActiveTab();
      showToast(`Barcode ${p.barcode} disimpan ke ${p.name}.`);
    });
    document.getElementById('btnBcPrintStickers').addEventListener('click', () => {
      const p = state.products.find((x) => x.id === document.getElementById('bcProductSelect').value);
      if (!p) return;
      Export.printBarcodeLabels(
        [
          {
            name: p.name,
            sku: p.sku,
            rack: p.rack,
            barcode: document.getElementById('bcCodeInput').value.trim() || p.sku,
            sellPrice: p.sellPrice,
            expiryDate: document.getElementById('bcExpiryInput').value,
            copies: document.getElementById('bcCopies').value,
          },
        ],
        state.settings
      );
    });

    // Global Indonesian Rupiah blur formatter
    document.addEventListener('focusout', (e) => {
      const inp = e.target.closest('.rupiah-input');
      if (!inp) return;
      if (inp.value.trim() === '' && !inp.required) return;
      if (inp.id === 'posPaidAmount' && inp.value.replace(/[^0-9]/g, '') === '') {
        inp.value = '';
        return;
      }
      const parsed = parseRupiah(inp.value);
      inp.value = formatRupiahInput(parsed);
    });

    // Product Modal Events (3-Tab Unified Grid Layout)
    const prodModalSidebar = document.querySelector('#productModal .prod-modal-sidebar');
    if (prodModalSidebar) {
      prodModalSidebar.addEventListener('click', (e) => {
        const tabBtn = e.target.closest('.prod-modal-tab');
        if (!tabBtn) return;
        setProductModalTab(tabBtn.dataset.prodTab);
      });
    }
    document.getElementById('btnGenProdBarcode').addEventListener('click', () => {
      const newCode = `2000${String(Date.now()).slice(-8)}`;
      const mainBcEl = document.getElementById('prodBarcode');
      const prevMainBc = mainBcEl.value.trim();
      mainBcEl.value = newCode;
      const rows = getUnitGridRows();
      for (let idx = 1; idx < rows.length; idx++) {
        const convEl = rows[idx]?.querySelector('.u-conv');
        const rawConv = String(convEl?.value ?? '').trim();
        const convVal = Number(rawConv);
        if (rawConv === '' || !Number.isFinite(convVal) || convVal <= 0) {
          setProductModalTab('pricing');
          focusNoScroll(convEl);
          showToast('Faktor konversi satuan tidak boleh 0 atau negatif.', 'error');
          return false;
        }
      }

      const baseRow = rows[0];
      const baseBcEl = baseRow ? baseRow.querySelector('.u-barcode') : null;
      if (baseBcEl && (!baseBcEl.value.trim() || baseBcEl.value.trim() === prevMainBc)) {
        baseBcEl.value = newCode;
      }
    });

    const pricingModeGroup = document.getElementById('prodPricingModeGroup');
    if (pricingModeGroup) {
      pricingModeGroup.addEventListener('change', (e) => {
        const radio = e.target.closest('input[name="prodPricingMode"]');
        if (radio) setSelectedProductPricingMode(radio.value);
      });
    }

    const baseUnitEl = document.getElementById('prodUnit');
    baseUnitEl.addEventListener('change', () => {
      const rows = getUnitGridRows();
      for (let idx = 1; idx < rows.length; idx++) {
        const convEl = rows[idx]?.querySelector('.u-conv');
        const rawConv = String(convEl?.value ?? '').trim();
        const convVal = Number(rawConv);
        if (rawConv === '' || !Number.isFinite(convVal) || convVal <= 0) {
          setProductModalTab('pricing');
          focusNoScroll(convEl);
          showToast('Faktor konversi satuan tidak boleh 0 atau negatif.', 'error');
          return false;
        }
      }

      const baseRow = rows[0];
      const prevBaseName = baseRow?.dataset.prevUnit || baseRow?.querySelector('.u-name')?.value || '';
      const nextBaseName = (baseUnitEl.value || '').trim() || 'Pcs';
      if (baseRow) {
        ensureSelectHasOption(baseRow.querySelector('.u-name'), nextBaseName);
      }
      refreshUnitGridMeta({ renamedFrom: prevBaseName, renamedTo: nextBaseName });
    });

    const allowRepackCb = document.getElementById('prodAllowRepack');
    if (allowRepackCb) {
      allowRepackCb.addEventListener('change', () => refreshUnitGridMeta());
    }

    function addQtyTierRuleForUnit(targetUnitName) {
      const entries = getActiveProductUnitEntriesForTiers();
      const targetName = String(targetUnitName || entries[0]?.unitName || 'Pcs').trim();
      const matchedEntry =
        entries.find((e) => e.unitName.toLowerCase() === targetName.toLowerCase()) || entries[0];
      const drafts = readQtyTierDraftsFromDom();
      const sameUnitDrafts = drafts.filter(
        (d) => String(d.unitName || '').trim().toLowerCase() === matchedEntry.unitName.toLowerCase()
      );
      const maxPrevQty = sameUnitDrafts.reduce((mx, d) => Math.max(mx, Number(d.minQty) || 0), 0);
      const nextMinQty = sameUnitDrafts.length ? maxPrevQty + 1 : 1;
      drafts.push({
        unitName: matchedEntry.unitName,
        minQty: nextMinQty,
        price: matchedEntry.sellPrice || 0,
      });
      renderQtyTierBlocks(drafts, entries[0]?.unitName || 'Pcs');
    }

    document.getElementById('btnAddQtyTierRow').addEventListener('click', () => {
      const unitLabel = document.getElementById('prodUnit').value.trim() || 'Pcs';
      addQtyTierRuleForUnit(unitLabel);
    });
    const qtyTiersListEl = document.getElementById('prodQtyTiersList');
    qtyTiersListEl.addEventListener('click', (e) => {
      const addForUnitBtn = e.target.closest('.btn-add-tier-for-unit');
      if (addForUnitBtn) {
        addQtyTierRuleForUnit(addForUnitBtn.dataset.unitName);
        return;
      }
      const btn = e.target.closest('.btn-del-qty-tier');
      if (!btn) return;
      btn.closest('.qty-tier-row').remove();
      syncQtyTierBlocksWithGrid();
    });
    qtyTiersListEl.addEventListener('change', (e) => {
      if (e.target.closest('.qt-unit')) {
        syncQtyTierBlocksWithGrid();
      }
    });

    function appendProductUnitConversionRow(preferredUnit = '') {
      const rows = getUnitGridRows();
      const baseUnit = document.getElementById('prodUnit').value.trim() || 'Pcs';
      const basePrices = getBaseUnitMetricsFromGrid();
      const suggestedUnit = preferredUnit || (rows.length === 1 && baseUnit.toLowerCase() !== 'sak' ? 'Sak' : 'Box');
      const newHtml = createUnitRowHtml(
        {
          unitName: suggestedUnit,
          conversionQty: 1,
          unitBarcode: '',
          unitCostPrice: basePrices.costPrice,
          unitSellingPrice: basePrices.sellPrice,
        },
        rows.length,
        baseUnit
      );
      document.getElementById('prodUnitsList').insertAdjacentHTML('beforeend', newHtml);
      const updatedRows = getUnitGridRows();
      const addedRow = updatedRows[updatedRows.length - 1];
      if (addedRow) {
        const costEl = addedRow.querySelector('.u-cost');
        const sellEl = addedRow.querySelector('.u-price');
        if (costEl) {
          costEl.dataset.autoCost = String(basePrices.costPrice);
          delete costEl.dataset.manualCost;
        }
        if (sellEl) {
          sellEl.dataset.autoSell = String(basePrices.sellPrice);
          delete sellEl.dataset.manualSell;
        }
      }
      refreshUnitGridMeta({ autoEnableOnAdd: true });
    }

    document.getElementById('btnAddProductUnitRow').addEventListener('click', () => {
      appendProductUnitConversionRow('');
    });

    const btnQuickAddBaseUnit = document.getElementById('btnQuickAddBaseUnit');
    if (btnQuickAddBaseUnit) {
      btnQuickAddBaseUnit.addEventListener('click', () => {
        openUnitModal(null, { kind: 'prodBase' });
      });
    }
    const btnQuickEditBaseUnit = document.getElementById('btnQuickEditBaseUnit');
    if (btnQuickEditBaseUnit) {
      btnQuickEditBaseUnit.addEventListener('click', () => {
        const curBase = (document.getElementById('prodUnit')?.value || getMasterUnitNames()[0] || 'Pcs').trim();
        openUnitModal(curBase, { kind: 'prodBase' });
      });
    }
    const btnQuickAddGridUnit = document.getElementById('btnQuickAddGridUnit');
    if (btnQuickAddGridUnit) {
      btnQuickAddGridUnit.addEventListener('click', () => {
        openUnitModal(null, { kind: 'prodGridNewRow' });
      });
    }

    function handleUnitGridChange(e) {
      const row = e.target.closest('tr.unit-row-grid');
      if (!row) return;
      const rows = getUnitGridRows();
      const rowIdx = rows.indexOf(row);
      const baseRow = rows[0];
      if (!baseRow) return;

      const uNameSel = e.target.closest('.u-name');
      const uConvIn = e.target.closest('.u-conv');
      const uCostIn = e.target.closest('.u-cost');
      const uPriceIn = e.target.closest('.u-price');

      if (uNameSel) {
        const prevUnitName = row.dataset.prevUnit || '';
        const nextUnitName = (uNameSel.value || '').trim() || 'Pcs';
        if (rowIdx === 0) {
          ensureSelectHasOption(document.getElementById('prodUnit'), nextUnitName);
        }
        refreshUnitGridMeta({ renamedFrom: prevUnitName, renamedTo: nextUnitName });
        return;
      }

      if (uConvIn) {
        if (rowIdx === 0) {
          uConvIn.value = '1';
        }
        const conv = rowIdx === 0 ? 1 : Math.max(0.001, Number(uConvIn.value) || 1);
        const baseCost = Math.max(0, parseRupiah(baseRow.querySelector('.u-cost').value));
        const baseSell = Math.max(0, parseRupiah(baseRow.querySelector('.u-price').value));
        const rowCostEl = row.querySelector('.u-cost');
        const rowSellEl = row.querySelector('.u-price');
        const curRowCost = Math.max(0, parseRupiah(rowCostEl.value));
        const curRowSell = Math.max(0, parseRupiah(rowSellEl.value));

        if (rowIdx > 0) {
          const prevAutoCost = Number(rowCostEl.dataset.autoCost || 0);
          const prevAutoSell = Number(rowSellEl.dataset.autoSell || 0);
          if (baseCost > 0 && (!rowCostEl.dataset.manualCost || curRowCost === 0 || Math.abs(curRowCost - prevAutoCost) < 0.01)) {
            const calcCost = Planner.roundCurrency(baseCost * conv);
            rowCostEl.value = formatRupiahInput(calcCost);
            rowCostEl.dataset.autoCost = String(calcCost);
            delete rowCostEl.dataset.manualCost;
          } else if (baseCost === 0 && curRowCost > 0) {
            const derivedBase = Planner.roundCurrency(curRowCost / conv);
            baseRow.querySelector('.u-cost').value = formatRupiahInput(derivedBase);
          }

          if (baseSell > 0 && (!rowSellEl.dataset.manualSell || curRowSell === 0 || Math.abs(curRowSell - prevAutoSell) < 0.01)) {
            const calcSell = Planner.roundCurrency(baseSell * conv);
            rowSellEl.value = formatRupiahInput(calcSell);
            rowSellEl.dataset.autoSell = String(calcSell);
            delete rowSellEl.dataset.manualSell;
          } else if (baseSell === 0 && curRowSell > 0) {
            const derivedBaseSell = Planner.roundCurrency(curRowSell / conv);
            baseRow.querySelector('.u-price').value = formatRupiahInput(derivedBaseSell);
          }
        }
        refreshUnitGridMeta();
        updateModalPlannerPreview();
        return;
      }

      if (uCostIn) {
        const enteredCost = Math.max(0, parseRupiah(uCostIn.value));
        if (rowIdx === 0) {
          // HPP Satuan Dasar diubah -> hitung otomatis semua baris konversi yang belum override
          rows.forEach((otherRow, idx) => {
            if (idx === 0) return;
            const conv = Math.max(0.001, Number(otherRow.querySelector('.u-conv').value) || 1);
            const otherCostEl = otherRow.querySelector('.u-cost');
            const curVal = Math.max(0, parseRupiah(otherCostEl.value));
            const prevAuto = Number(otherCostEl.dataset.autoCost || 0);
            if (!otherCostEl.dataset.manualCost || curVal === 0 || Math.abs(curVal - prevAuto) < 0.01) {
              const suggested = Planner.roundCurrency(enteredCost * conv);
              otherCostEl.value = formatRupiahInput(suggested);
              otherCostEl.dataset.autoCost = String(suggested);
              delete otherCostEl.dataset.manualCost;
            }
          });
        } else {
          // HPP Satuan Konversi diubah (mis. 1 SAK = 420.000, konversi = 25) -> bagi ke HPP Satuan Dasar (16.800)
          const conv = Math.max(0.001, Number(row.querySelector('.u-conv').value) || 1);
          const derivedBaseCost = Planner.roundCurrency(enteredCost / conv);
          const baseCostEl = baseRow.querySelector('.u-cost');
          baseCostEl.value = formatRupiahInput(derivedBaseCost);
          uCostIn.dataset.autoCost = String(enteredCost);
          delete uCostIn.dataset.manualCost;

          rows.forEach((otherRow, idx) => {
            if (idx === 0 || otherRow === row) return;
            const otherConv = Math.max(0.001, Number(otherRow.querySelector('.u-conv').value) || 1);
            const otherCostEl = otherRow.querySelector('.u-cost');
            if (!otherCostEl.dataset.manualCost) {
              const suggested = Planner.roundCurrency(derivedBaseCost * otherConv);
              otherCostEl.value = formatRupiahInput(suggested);
              otherCostEl.dataset.autoCost = String(suggested);
            }
          });
        }
        updateModalPlannerPreview();
        return;
      }

      if (uPriceIn) {
        const enteredSell = Math.max(0, parseRupiah(uPriceIn.value));
        if (rowIdx === 0) {
          rows.forEach((otherRow, idx) => {
            if (idx === 0) return;
            const conv = Math.max(0.001, Number(otherRow.querySelector('.u-conv').value) || 1);
            const otherSellEl = otherRow.querySelector('.u-price');
            const curVal = Math.max(0, parseRupiah(otherSellEl.value));
            const prevAuto = Number(otherSellEl.dataset.autoSell || 0);
            if (!otherSellEl.dataset.manualSell || curVal === 0 || Math.abs(curVal - prevAuto) < 0.01) {
              const suggested = Planner.roundCurrency(enteredSell * conv);
              otherSellEl.value = formatRupiahInput(suggested);
              otherSellEl.dataset.autoSell = String(suggested);
            }
          });
        } else {
          uPriceIn.dataset.manualSell = '1';
        }
        // Perbarui hint harga default pada blok grosir satuan yang belum memiliki tier tanpa mereset input yang sedang diketik
        const activeFocus = typeof document !== 'undefined' ? document.activeElement : null;
        if (!activeFocus || !activeFocus.closest || !activeFocus.closest('#prodQtyTiersList')) {
          const unitGroupEl = [...document.querySelectorAll('#prodQtyTiersList .qty-tier-unit-block')][rowIdx];
          const emptyEl = unitGroupEl ? unitGroupEl.querySelector('.qty-tier-empty') : null;
          if (emptyEl) {
            const uLabel = (row.querySelector('.u-name')?.value || 'Pcs').trim().toUpperCase();
            const rowSell = Math.max(0, parseRupiah(row.querySelector('.u-price')?.value || 0));
            emptyEl.innerHTML = `Belum ada tier grosir khusus untuk <strong>${escapeHtml(uLabel)}</strong> (memakai harga satuan ${formatRupiah(rowSell)}). Klik <strong>Tambah Tier / Aturan Harga</strong> untuk menambah aturan jumlah.`;
          }
        }
        updateModalPlannerPreview();
      }
    }

    const prodUnitsListEl = document.getElementById('prodUnitsList');
    prodUnitsListEl.addEventListener('input', handleUnitGridChange);
    prodUnitsListEl.addEventListener('change', handleUnitGridChange);
    prodUnitsListEl.addEventListener('click', (e) => {
      const editUnitBtn = e.target.closest('.btn-edit-row-unit');
      if (editUnitBtn) {
        const row = editUnitBtn.closest('tr.unit-row-grid');
        const rows = getUnitGridRows();
        const idx = rows.indexOf(row);
        const curName = row?.querySelector('.u-name')?.value || 'Pcs';
        openUnitModal(curName, { kind: 'prodGridRow', rowIndex: idx });
        return;
      }

      const addUnitBtn = e.target.closest('.btn-add-row-unit');
      if (addUnitBtn) {
        const row = addUnitBtn.closest('tr.unit-row-grid');
        const rows = getUnitGridRows();
        const idx = rows.indexOf(row);
        openUnitModal(null, { kind: 'prodGridRow', rowIndex: idx });
        return;
      }

      const genBtn = e.target.closest('.btn-gen-unit-barcode');
      if (genBtn) {
        const row = genBtn.closest('tr.unit-row-grid');
        const rows = getUnitGridRows();
        const idx = rows.indexOf(row);
        const bcEl = row ? row.querySelector('.u-barcode') : null;
        if (bcEl) {
          const code = `2000${String(Date.now() + Math.max(0, idx) * 17).slice(-8)}`;
          bcEl.value = code;
          if (idx === 0) {
            const mainBc = document.getElementById('prodBarcode');
            if (mainBc && !mainBc.value.trim()) mainBc.value = code;
          }
        }
        return;
      }

      const delBtn = e.target.closest('.btn-del-unit');
      if (!delBtn) return;
      const rows = getUnitGridRows();
      const row = delBtn.closest('tr.unit-row-grid');
      if (rows.indexOf(row) === 0) {
        showToast('Satuan Dasar pada baris pertama tidak bisa dihapus.', 'warning');
        return;
      }
      if (rows.length > 1) {
        const removedUnitName = row.querySelector('.u-name')?.value || row.dataset.prevUnit || '';
        row.remove();
        refreshUnitGridMeta({ removedUnitName });
      } else {
        showToast('Minimal harus ada 1 satuan.', 'warning');
      }
    });

    document.getElementById('prodSupplier')?.addEventListener('change', (e) => {
      if (document.getElementById('prodId').value) return;
      const sup = (state.suppliers || []).find((s) => s.name === e.target.value);
      if (sup) {
        document.getElementById('prodLeadTime').value = Number(sup.leadTimeDays) || 0;
        updateModalPlannerPreview();
      }
    });
    ['prodStock', 'prodAvgDailySales', 'prodLeadTime', 'prodTargetDays', 'prodSafetyStock', 'prodExpiry'].forEach((id) =>
      document.getElementById(id).addEventListener('input', updateModalPlannerPreview)
    );

    function validateProductModalFields() {
      const paneOrder = ['general', 'pricing', 'stock'];
      const modal = document.getElementById('productModal');
      for (const paneKey of paneOrder) {
        const pane = modal?.querySelector(`.prod-tab-pane[data-prod-pane="${paneKey}"]`);
        if (!pane) continue;
        const fields = pane.querySelectorAll('input, select, textarea');
        for (const field of fields) {
          if (field.disabled) continue;
          if (typeof field.checkValidity === 'function' && !field.checkValidity()) {
            setProductModalTab(paneKey);
            focusNoScroll(field);
            if (typeof field.reportValidity === 'function') field.reportValidity();
            showToast(`Lengkapi isian wajib di tab "${PRODUCT_TAB_LABELS[paneKey]}" terlebih dahulu.`, 'warning');
            return false;
          }
        }
      }

      const rows = getUnitGridRows();
      for (let idx = 1; idx < rows.length; idx++) {
        const convEl = rows[idx]?.querySelector('.u-conv');
        const rawConv = String(convEl?.value ?? '').trim();
        const convVal = Number(rawConv);
        if (rawConv === '' || !Number.isFinite(convVal) || convVal <= 0) {
          setProductModalTab('pricing');
          focusNoScroll(convEl);
          showToast('Faktor konversi satuan tidak boleh 0 atau negatif.', 'error');
          return false;
        }
      }

      const baseRow = rows[0];
      const baseCostEl = baseRow ? baseRow.querySelector('.u-cost') : null;
      const baseSellEl = baseRow ? baseRow.querySelector('.u-price') : null;
      const costRaw = baseCostEl ? baseCostEl.value.trim() : '';
      const sellRaw = baseSellEl ? baseSellEl.value.trim() : '';
      if (!/\d/.test(costRaw) || !/\d/.test(sellRaw)) {
        setProductModalTab('pricing');
        const target = !/\d/.test(costRaw) ? baseCostEl : baseSellEl;
        focusNoScroll(target);
        showToast('Harga Pokok dan Harga Jual Satuan Dasar wajib diisi angka yang valid.', 'error');
        return false;
      }
      return true;
    }

    function saveProductFromForm(keepOpen = false) {
      const form = document.getElementById('productForm');
      if (!validateProductModalFields()) return;

      const id = document.getElementById('prodId').value;
      const baseUnit = document.getElementById('prodUnit').value.trim() || 'Pcs';
      const rows = getUnitGridRows();
      const baseRow = rows[0];
      const costRaw = baseRow ? baseRow.querySelector('.u-cost').value.trim() : '0';
      const sellRaw = baseRow ? baseRow.querySelector('.u-price').value.trim() : '0';

      const costPrice = Math.max(0, parseRupiah(costRaw));
      let sellPrice = Math.max(0, parseRupiah(sellRaw));
      const barcode = document.getElementById('prodBarcode').value.trim() || document.getElementById('prodSku').value.trim();
      const pricingMode = getSelectedProductPricingMode();

      const units = rows
        .map((row, idx) => {
          const uName = (idx === 0 ? baseUnit : row.querySelector('.u-name').value.trim()) || baseUnit;
          const uConv = idx === 0 ? 1 : Math.max(0.001, Number(row.querySelector('.u-conv').value) || 1);
          const uCostRaw = row.querySelector('.u-cost').value.trim();
          const uPriceRaw = row.querySelector('.u-price').value.trim();
          const uCost = uCostRaw !== '' && /\d/.test(uCostRaw)
            ? Math.max(0, parseRupiah(uCostRaw))
            : Planner.roundCurrency(costPrice * uConv);
          const uPrice = uPriceRaw !== '' && /\d/.test(uPriceRaw)
            ? Math.max(0, parseRupiah(uPriceRaw))
            : Planner.roundCurrency(sellPrice * uConv);
          const uBc = row.querySelector('.u-barcode').value.trim();
          return {
            id: Store.uid('u'),
            unitName: uName,
            conversionQty: uConv,
            unitBarcode: uBc || (idx === 0 ? barcode : ''),
            unitCostPrice: uCost,
            unitSellingPrice: uPrice,
          };
        })
        .filter((u) => u.unitName);

      if (units[0] && units[0].unitSellingPrice >= 0) {
        sellPrice = units[0].unitSellingPrice;
      }

      const qtyTiers = [...document.querySelectorAll('#prodQtyTiersList .qty-tier-row')]
        .map((row) => {
          const unitName = (row.querySelector('.qt-unit')?.value || baseUnit).trim() || baseUnit;
          const minQty = Number(row.querySelector('.qt-min').value) || 0;
          const priceRaw = row.querySelector('.qt-price').value.trim();
          const price = /\d/.test(priceRaw) ? Math.max(0, parseRupiah(priceRaw)) : -1;
          return minQty > 0 && price >= 0 ? { unitName, minQty, price } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.unitName.localeCompare(b.unitName) || a.minQty - b.minQty);

      const stockVal = Store.roundQty(Math.max(0, Number(document.getElementById('prodStock').value) || 0));
      const expiryDate = document.getElementById('prodExpiry').value;
      const existingProd = id ? state.products.find((p) => p.id === id) : null;
      const prevTiers = existingProd?.tierPrices || {};
      const allowRepack = units.length > 1 && Boolean(document.getElementById('prodAllowRepack')?.checked);

      const payload = {
        sku: document.getElementById('prodSku').value.trim(),
        barcode,
        name: document.getElementById('prodName').value.trim(),
        category: document.getElementById('prodCategory').value.trim(),
        brand: document.getElementById('prodBrand').value.trim() || 'Umum',
        supplier: existingProd ? (existingProd.supplier || 'Belum Ada Pembelian') : 'Belum Ada Pembelian',
        supplierId: existingProd ? (existingProd.supplierId || '') : '',
        unit: baseUnit,
        stock: stockVal,
        avgDailySales: Math.max(0, Number(document.getElementById('prodAvgDailySales').value) || 0),
        leadTimeDays: Math.max(0, Number(document.getElementById('prodLeadTime').value) || 0),
        targetCoverDays: document.getElementById('prodTargetDays').value.trim(),
        safetyStock: document.getElementById('prodSafetyStock').value.trim(),
        lowStockMode: ['manual', 'rop', 'hybrid'].includes(String(document.getElementById('prodLowStockMode')?.value || '').trim())
          ? String(document.getElementById('prodLowStockMode').value).trim()
          : 'hybrid',
        manualMinStock: (() => {
          const raw = String(document.getElementById('prodManualMinStock')?.value ?? '').trim();
          return raw === '' || !Number.isFinite(Number(raw)) ? '' : Store.roundQty(Math.max(0, Number(raw)));
        })(),
        costPrice,
        sellPrice,
        hppMethod: document.getElementById('prodHppMethod').value,
        pricingMode,
        flexiblePrice: Boolean(document.getElementById('prodFlexiblePrice')?.checked),
        allowRepack,
        tierPrices: {
          umum: sellPrice,
          member: prevTiers.member !== undefined ? prevTiers.member : sellPrice,
          reseller: prevTiers.reseller !== undefined ? prevTiers.reseller : sellPrice,
        },
        qtyTiers,
        units: units.length
          ? units
          : [{ id: Store.uid('u'), unitName: baseUnit, conversionQty: 1, unitBarcode: barcode, unitCostPrice: costPrice, unitSellingPrice: sellPrice }],
        rack: document.getElementById('prodRack').value.trim(),
        expiryDate,
        parentId: document.getElementById('prodParentId').value,
        isRepack: document.getElementById('prodIsRepack').checked,
        keywordsAi: document.getElementById('prodKeywordsAi').value.trim(),
        notes: document.getElementById('prodNotes').value.trim(),
      };

      if (id) {
        const idx = state.products.findIndex((p) => p.id === id);
        if (idx !== -1) {
          const prevProd = state.products[idx];
          const oldCost = Number(prevProd.costPrice) || 0;
          const oldStock = Number(prevProd.stock) || 0;
          state.products[idx] = Object.assign({}, prevProd, payload);

          // Sinkronkan batch FEFO aktif bila harga pokok atau stok diedit langsung dari form
          const activeBatches = Store.getProductBatchesFefo(state, id);
          if (Math.abs(costPrice - oldCost) > 0.001 && activeBatches.length) {
            if (activeBatches.length === 1) {
              activeBatches[0].buyPrice = costPrice;
              activeBatches[0].unitCost = costPrice;
            } else {
              activeBatches.forEach((b) => {
                if (Math.abs((Number(b.unitCost ?? b.buyPrice) || 0) - oldCost) < 0.001) {
                  b.buyPrice = costPrice;
                  b.unitCost = costPrice;
                }
              });
            }
          }
          if (Math.abs(stockVal - oldStock) >= 0.001) {
            const delta = Store.roundQty(stockVal - oldStock);
            if (activeBatches.length) {
              const targetBatch = activeBatches[activeBatches.length - 1];
              targetBatch.remainingQty = Store.roundQty(Math.max(0, (Number(targetBatch.remainingQty) || 0) + delta));
            } else if (stockVal > 0) {
              state.productBatches.push({
                id: Store.uid('bat'),
                productId: id,
                batchCode: `EDIT-${Store.todayIso().slice(5).replace('-', '')}`,
                expiryDate,
                initialQty: stockVal,
                remainingQty: stockVal,
                buyPrice: costPrice,
                unitCost: costPrice,
                supplierName: payload.supplier || 'Tanpa Supplier',
                supplierId: prevProd.supplierId || '',
                receivedAt: Store.todayIso(),
                createdAt: new Date().toISOString(),
              });
            }
            logMovement('OPNAME', state.products[idx], delta, 'Penyesuaian stok via Edit Item', {
              unitName: payload.unit,
              txQty: Math.abs(delta),
              conversionQty: 1,
              txPrice: costPrice,
              txBasePrice: costPrice,
              hppMethod: payload.hppMethod,
              prevStock: oldStock,
              prevHpp: oldCost,
              afterHpp: costPrice,
            });
          }
          Store.syncProductFromBatches(state, id);
          showToast(`Item "${payload.name}" berhasil diperbarui.`);
        }
      } else {
        const newProd = Store.normalizeProduct(Object.assign({ id: Store.uid('prod') }, payload));
        state.products.push(newProd);
        if (stockVal > 0) {
          state.productBatches.push({
            id: Store.uid('bat'),
            productId: newProd.id,
            batchCode: `INIT-${Store.todayIso().slice(5).replace('-', '')}`,
            expiryDate,
            initialQty: stockVal,
            remainingQty: stockVal,
            buyPrice: costPrice,
            unitCost: costPrice,
            supplierName: payload.supplier || 'Tanpa Supplier',
            supplierId: newProd.supplierId || '',
            receivedAt: Store.todayIso(),
            createdAt: new Date().toISOString(),
          });
        }
        showToast(`Item "${payload.name}" ditambahkan.`);
      }

      persist();
      renderActiveTab();
      if (keepOpen && !id) {
        form.reset();
        document.getElementById('prodId').value = '';
        setProductModalTab('general');
        populateUnitSelect(document.getElementById('prodUnit'), 'Pcs');
        setSelectedProductPricingMode('SINGLE');
        if (document.getElementById('prodFlexiblePrice')) document.getElementById('prodFlexiblePrice').checked = false;
        if (document.getElementById('prodAllowRepack')) document.getElementById('prodAllowRepack').checked = false;
        renderUnitGridRows(
          [{ unitName: 'Pcs', conversionQty: 1, unitBarcode: '', unitCostPrice: 0, unitSellingPrice: 0 }],
          'Pcs'
        );
        renderQtyTierRows([], 'Pcs');
        updateModalPlannerPreview();
        document.getElementById('prodSku').focus();
      } else {
        closeModal('productModal');
      }
    }

    document.getElementById('productForm').addEventListener('submit', (e) => {
      e.preventDefault();
      saveProductFromForm(false);
    });
    document.getElementById('btnSaveAndAddMore').addEventListener('click', () => saveProductFromForm(true));

    // Products Table Row Selection & Bottom Horizontal Action Bar
    const productsTbody = document.getElementById('productsTableBody');
    productsTbody.addEventListener('click', (e) => {
      if (e.target.closest('input.prod-row-check')) return;
      const row = e.target.closest('tr[data-id]');
      if (!row) return;
      activeProductId = row.dataset.id;
      syncActiveProductActionBar();
    });
    productsTbody.addEventListener('dblclick', (e) => {
      if (e.target.closest('input.prod-row-check')) return;
      const row = e.target.closest('tr[data-id]');
      if (!row) return;
      activeProductId = row.dataset.id;
      syncActiveProductActionBar();
      guardPermission('inv_manage_items', 'Edit Item / Produk', () => openProductModal(row.dataset.id));
    });

    const runSelectedProductAction = (handler) => {
      if (!activeProductId) return;
      const p = state.products.find((x) => x.id === activeProductId);
      if (!p) {
        activeProductId = null;
        syncActiveProductActionBar();
        return;
      }
      handler(p);
    };
    const btnProdEdit = document.getElementById('btnProdActionEdit');
    const btnProdDup = document.getElementById('btnProdActionDuplicate');
    const btnProdCard = document.getElementById('btnProdActionCard');
    const btnProdLabel = document.getElementById('btnProdActionLabel');
    const btnProdDel = document.getElementById('btnProdActionDelete');
    if (btnProdEdit) {
      btnProdEdit.addEventListener('click', () =>
        runSelectedProductAction((p) => guardPermission('inv_manage_items', `Edit Item ${p.name}`, () => openProductModal(p.id)))
      );
    }
    if (btnProdDup) {
      btnProdDup.addEventListener('click', () =>
        runSelectedProductAction((p) => guardPermission('inv_manage_items', `Duplikasi Item ${p.name}`, () => openProductModal(null, p.id)))
      );
    }
    if (btnProdCard) btnProdCard.addEventListener('click', () => runSelectedProductAction((p) => openStockCardModal(p.id)));
    if (btnProdLabel) btnProdLabel.addEventListener('click', () => runSelectedProductAction((p) => openBarcodeModal(p.id)));
    if (btnProdDel) {
      btnProdDel.addEventListener('click', () =>
        runSelectedProductAction((p) =>
          guardPermission('inv_manage_items', `Hapus Item ${p.name}`, () => {
            if (confirm(`Hapus item "${p.name}" dari daftar?`)) deleteProductsByIds([p.id]);
          })
        )
      );
    }
    document.getElementById('btnClearProductSelection')?.addEventListener('click', () => {
      activeProductId = null;
      selectedProductIds.clear();
      updateProductBulkUi([]);
      syncActiveProductActionBar();
      renderProducts(getEnrichedProducts());
    });

    document.getElementById('productsTableBody').addEventListener('change', (e) => {
      const cb = e.target.closest('.prod-row-check');
      if (!cb) return;
      if (cb.checked) selectedProductIds.add(cb.dataset.id);
      else selectedProductIds.delete(cb.dataset.id);
      updateProductBulkUi([...document.querySelectorAll('#productsTableBody .prod-row-check')].map((el) => el.dataset.id));
    });
    document.getElementById('productsCheckAll').addEventListener('change', (e) => {
      const checked = e.target.checked;
      [...document.querySelectorAll('#productsTableBody .prod-row-check')].forEach((el) => {
        if (checked) selectedProductIds.add(el.dataset.id);
        else selectedProductIds.delete(el.dataset.id);
      });
      renderProducts(getEnrichedProducts());
    });
    document.getElementById('btnBulkDeleteProducts').addEventListener('click', () => {
      const ids = [...selectedProductIds];
      if (!ids.length) return;
      guardPermission('inv_manage_items', `Hapus ${ids.length} Item Terpilih`, () => {
        if (confirm(`Hapus ${ids.length} item terpilih?`)) deleteProductsByIds(ids);
      });
    });
    ['productSearch', 'productCategoryFilter', 'productBrandFilter', 'productRackFilter', 'productSort'].forEach((id) =>
      document.getElementById(id).addEventListener('input', () => renderProducts(getEnrichedProducts()))
    );
    document.getElementById('btnExportProductsCsv').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      const headers = [
        'Kode Item',
        'Barcode',
        'Nama Item',
        'Jenis',
        'Merk',
        'Rak',
        'Supplier',
        'Satuan Dasar',
        'Stok',
        'Harga Pokok',
        'Harga Jual',
        'Sistem HPP',
        'Mode Harga',
        'Konversi Multi-Satuan',
        'Aturan Grosir Bertingkat',
        'Expired',
      ];
      const rows = enriched.map((p) => {
        const unitsSummary = (p.units || [])
          .map((u) => `${u.unitName} (x${u.conversionQty}, BC:${u.unitBarcode || '-'}, HPP:${u.unitCostPrice || 0}, Jual:${u.unitSellingPrice || 0})`)
          .join(' | ');
        const tierSummary = (p.qtyTiers || [])
          .map((t) => `${t.unitName || p.unit} >=${t.minQty}: ${t.price}`)
          .join(' | ');
        return [
          p.sku,
          p.barcode,
          p.name,
          p.category,
          p.brand,
          p.rack,
          p.supplier,
          p.unit,
          p.stock,
          p.costPrice,
          p.sellPrice,
          p.hppMethod,
          p.pricingMode || p.priceMode,
          unitsSummary,
          tierSummary,
          p.expiryDate,
        ];
      });
      Export.exportCsv(`master-item-${Store.todayIso()}.csv`, headers, rows);
      showToast('Master item lengkap (multi-satuan & grosir) diekspor ke CSV.');
    });

    // Bulk Add Items
    document.getElementById('btnAddBulkRow').addEventListener('click', () =>
      document.getElementById('bulkAddTableBody').insertAdjacentHTML('beforeend', createBulkRowHtml())
    );
    document.getElementById('bulkAddTableBody').addEventListener('click', (e) => {
      const rem = e.target.closest('.btn-remove-bulk-row');
      if (rem && document.querySelectorAll('#bulkAddTableBody tr').length > 1) rem.closest('tr').remove();
    });
    document.getElementById('btnSaveBulkItems').addEventListener('click', () => {
      const rows = [...document.querySelectorAll('#bulkAddTableBody tr')];
      let added = 0;
      rows.forEach((tr) => {
        const name = tr.querySelector('.bulk-name').value.trim();
        if (!name) return;
        const sku = tr.querySelector('.bulk-sku').value.trim() || `ITM${String(state.products.length + added + 1).padStart(3, '0')}`;
        const supName = tr.querySelector('.bulk-sup').value || 'Tanpa Supplier';
        const supObj = (state.suppliers || []).find((s) => s.name === supName);
        const prod = Store.normalizeProduct({
          id: Store.uid('prod'),
          sku,
          name,
          category: tr.querySelector('.bulk-cat').value.trim() || 'Dry Food',
          supplier: supName,
          unit: tr.querySelector('.bulk-unit').value.trim() || 'Pcs',
          stock: Store.roundQty(Math.max(0, Number(tr.querySelector('.bulk-stock').value) || 0)),
          avgDailySales: Math.max(0, Number(tr.querySelector('.bulk-ads').value) || 0),
          leadTimeDays: supObj ? Number(supObj.leadTimeDays) || 2 : 2,
          costPrice: Math.max(0, Number(tr.querySelector('.bulk-cost').value) || 0),
          sellPrice: Math.max(0, Number(tr.querySelector('.bulk-sell').value) || 0),
        });
        state.products.push(prod);
        added += 1;
      });
      if (!added) {
        showToast('Isi minimal 1 Nama Item.', 'warning');
        return;
      }
      persist();
      closeModal('bulkAddItemsModal');
      showToast(`${added} item baru ditambahkan.`);
      renderActiveTab();
    });

    // Quick Stock Out
    document.getElementById('quickSaleForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const pid = document.getElementById('qsProduct').value;
      const qty = Math.max(0.01, Store.roundQty(document.getElementById('qsQty').value));
      const type = document.getElementById('qsType').value;
      const note = document.getElementById('qsNote').value.trim();
      const prod = state.products.find((p) => p.id === pid);
      if (!prod) return;
      const prevStock = Store.roundQty(prod.stock);
      const prevHpp = Number(prod.costPrice) || 0;
      const res = Store.deductStockFefo(state, prod, qty);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      const method = prod.hppMethod || 'FEFO';
      logMovement(type, prod, -qty, note || 'Barang keluar manual', {
        batchId: res.deductions[0]?.batchId || '',
        batchCode: res.deductions[0]?.batchCode || '-',
        unitName: prod.unit,
        txQty: qty,
        conversionQty: 1,
        txPrice: res.costSnapshot,
        txBasePrice: res.costSnapshot,
        hppMethod: method,
        prevStock,
        prevHpp,
        afterHpp: Number(prod.costPrice) || prevHpp,
        hppCalc: {
          kind: method === 'AVERAGE' ? 'AVERAGE_OUT' : `${method}_OUT`,
          costSnapshot: res.costSnapshot,
          totalCost: Planner.roundCurrency(res.costSnapshot * qty),
          qtyOut: qty,
          layers: res.deductions,
        },
      });
      persist();
      closeModal('quickSaleModal');
      showToast(`${formatQty(qty)} ${prod.unit} ${prod.name} dicatat keluar (${method}).`);
      renderActiveTab();
    });

    // Purchases Events
    document.getElementById('btnAddPurchase').addEventListener('click', () => openPurchaseModal(null));
    ['purchaseSearch', 'purchasePeriodFilter', 'purchaseDateFrom', 'purchaseDateTo'].forEach((id) =>
      document.getElementById(id).addEventListener('input', renderPurchases)
    );
    document.getElementById('purchasePayStatusFilter')?.addEventListener('change', renderPurchases);
    document.getElementById('purchaseOverdueAlert')?.addEventListener('click', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-pur-show-overdue') : null;
      if (btn) {
        const sel = document.getElementById('purchasePayStatusFilter');
        if (sel) sel.value = 'OVERDUE';
        renderPurchases();
      }
    });
    bindTempoPaymentEvents(PUR_MODAL_TEMPO_CFG, 'purDate');

    const purPayAmtEl = document.getElementById('purPayAmountInput');
    if (purPayAmtEl) {
      purPayAmtEl.addEventListener('input', () => {
        const caretBefore = purPayAmtEl.selectionStart;
        const { formatted, caret } = formatLiveRupiahTyping(purPayAmtEl.value, caretBefore);
        if (purPayAmtEl.value !== formatted) {
          purPayAmtEl.value = formatted;
          if (typeof purPayAmtEl.setSelectionRange === 'function') {
            purPayAmtEl.setSelectionRange(caret, caret);
          }
        }
        updatePurchasePayShiftNotice();
      });
    }
    document.getElementById('purPayFundingSelect')?.addEventListener('change', updatePurchasePayShiftNotice);
    document.getElementById('btnPurPayFull')?.addEventListener('click', () => {
      const purId = document.getElementById('purPayId')?.value || '';
      const pur = (state.purchases || []).find((x) => x.id === purId);
      if (!pur) return;
      const norm = Store.normalizePurchasePaymentFields(pur);
      const amtEl = document.getElementById('purPayAmountInput');
      if (amtEl) amtEl.value = formatRupiahInput(norm.remainingBalance || 0);
      updatePurchasePayShiftNotice();
    });
    document.getElementById('purchasePayForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitPurchasePayment();
    });
    document.getElementById('btnAddPurchaseRow').addEventListener('click', () => {
      const first = state.products[0];
      document.getElementById('purchaseItemsBody').insertAdjacentHTML(
        'beforeend',
        createPurchaseRowHtml({ productId: first?.id, qty: 1, buyPrice: first?.costPrice || 0 })
      );
      updatePurchaseTotalPreview();
    });
    document.getElementById('purchaseItemsBody').addEventListener('change', (e) => {
      const tr = e.target.closest('tr');
      if (!tr) return;
      if (e.target.classList.contains('pur-item-prod')) {
        const p = state.products.find((x) => x.id === e.target.value);
        if (p) {
          const unitSel = tr.querySelector('.pur-item-unit');
          if (unitSel) {
            unitSel.innerHTML = buildProductAndMasterUnitOptionsHtml(p, p.unit || 'Pcs');
          }
          tr.querySelector('.pur-item-price').value = p.costPrice || 0;
        }
        updatePurchaseTotalPreview();
        return;
      }
      if (e.target.classList.contains('pur-item-unit')) {
        const pid = tr.querySelector('.pur-item-prod')?.value;
        const p = state.products.find((x) => x.id === pid);
        if (p) {
          const unitObj = (p.units || []).find(
            (u) => String(u.unitName).toLowerCase() === String(e.target.value).toLowerCase()
          );
          const conv = Math.max(0.001, Number(unitObj?.conversionQty) || 1);
          const suggested =
            unitObj?.unitCostPrice !== undefined && unitObj?.unitCostPrice !== null
              ? unitObj.unitCostPrice
              : Planner.roundCurrency((Number(p.costPrice) || 0) * conv);
          tr.querySelector('.pur-item-price').value = suggested;
        }
        updatePurchaseTotalPreview();
      }
    });
    document.getElementById('purchaseItemsBody').addEventListener('input', (e) => {
      if (e.target.classList.contains('pur-item-prod')) {
        const p = state.products.find((x) => x.id === e.target.value);
        if (p) e.target.closest('tr').querySelector('.pur-item-price').value = p.costPrice;
      }
      updatePurchaseTotalPreview();
    });
    document.getElementById('purchaseItemsBody').addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-del-pur-row');
      if (btn && document.querySelectorAll('#purchaseItemsBody tr').length > 1) {
        btn.closest('tr').remove();
        updatePurchaseTotalPreview();
      }
    });
    document.getElementById('purchaseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const purId = document.getElementById('purId').value;
      const supId = document.getElementById('purSupplier').value;
      const supObj = (state.suppliers || []).find(
        (s) => s.id === supId || (supId && String(s.name || '').trim().toLowerCase() === String(supId).trim().toLowerCase())
      );
      const fallbackSupName = supId && supId !== 'Tanpa Supplier' ? supId : 'Tanpa Supplier';
      const user = state.settings.cashierName || state.settings.defaultOfficer || 'Admin';
      const rows = [...document.querySelectorAll('#purchaseItemsBody tr')];
      const items = [];

      rows.forEach((tr) => {
        const pid = tr.querySelector('.pur-item-prod').value;
        const prod = state.products.find((p) => p.id === pid);
        const unitSel = tr.querySelector('.pur-item-unit');
        const unitName = (unitSel ? unitSel.value : prod?.unit) || prod?.unit || 'Pcs';
        const unitObj = (prod?.units || []).find(
          (u) => String(u.unitName).toLowerCase() === String(unitName).toLowerCase()
        );
        const conv = Math.max(0.001, Number(unitObj?.conversionQty) || 1);
        const qty = Store.roundQty(Math.max(0.01, Number(tr.querySelector('.pur-item-qty').value) || 0));
        const buyPrice = Math.max(0, Number(tr.querySelector('.pur-item-price').value) || 0);
        const batchCode = tr.querySelector('.pur-item-batch').value.trim() || `B-${Store.todayIso().slice(5).replace('-', '')}`;
        const expiryDate = tr.querySelector('.pur-item-exp').value;
        if (prod && qty > 0) {
          items.push({
            productId: prod.id,
            sku: prod.sku,
            name: prod.name,
            unitName,
            conversionQty: conv,
            qty,
            baseQty: Store.roundQty(qty * conv),
            buyPrice,
            batchCode,
            expiryDate,
            subtotal: Planner.roundCurrency(qty * buyPrice),
          });
        }
      });

      if (!items.length) return;
      const grandTotal = Planner.roundCurrency(items.reduce((s, it) => s + it.subtotal, 0));
      const purDate = document.getElementById('purDate').value || Store.todayIso();
      const payTerms = readTempoPaymentPayload(PUR_MODAL_TEMPO_CFG, grandTotal);
      if (!payTerms.ok) {
        showToast(payTerms.error, 'warning');
        return;
      }

      if (purId) {
        const idx = (state.purchases || []).findIndex((x) => x.id === purId);
        if (idx !== -1) {
          const existingPur = state.purchases[idx];
          const prevShiftId = existingPur.downPaymentShiftId || '';
          const resolvedSupName = supObj?.name || fallbackSupName;
          const resolvedSupId = supObj?.id || supId || '';
          const linkedBatches = (state.productBatches || []).filter((b) => b.purchaseId === purId);
          const affectedProds = new Set(linkedBatches.map((b) => b.productId));
          const usedBatchIds = new Set();

          items.forEach((it) => {
            const prod = state.products.find(
              (p) =>
                (it.productId && p.id === it.productId) ||
                (it.sku && String(p.sku || '').trim().toLowerCase() === String(it.sku).trim().toLowerCase())
            );
            if (!prod) return;
            affectedProds.add(prod.id);
            const baseCostPrice = Planner.roundCurrency(it.buyPrice / Math.max(0.001, it.conversionQty || 1));
            const matchingBatch = linkedBatches.find((b) => b.productId === prod.id && !usedBatchIds.has(b.id));
            if (matchingBatch) {
              usedBatchIds.add(matchingBatch.id);
              const soldQty = Math.max(0, Store.roundQty((Number(matchingBatch.initialQty) || 0) - (Number(matchingBatch.remainingQty) || 0)));
              matchingBatch.initialQty = it.baseQty;
              matchingBatch.remainingQty = Store.roundQty(Math.max(0, it.baseQty - soldQty));
              matchingBatch.unitCost = baseCostPrice;
              matchingBatch.buyPrice = baseCostPrice;
              matchingBatch.supplierName = resolvedSupName;
              matchingBatch.supplierId = resolvedSupId;
              matchingBatch.receivedAt = purDate;
              matchingBatch.expiryDate = it.expiryDate || '';
              matchingBatch.batchCode = it.batchCode || matchingBatch.batchCode;
            } else {
              const newBatchId = Store.uid('bat');
              usedBatchIds.add(newBatchId);
              state.productBatches.push({
                id: newBatchId,
                productId: prod.id,
                batchCode: it.batchCode || `${purDate.slice(5).replace('-', '')}`,
                expiryDate: it.expiryDate || '',
                remainingQty: it.baseQty,
                initialQty: it.baseQty,
                buyPrice: baseCostPrice,
                unitCost: baseCostPrice,
                supplierName: resolvedSupName,
                supplierId: resolvedSupId,
                receivedAt: purDate,
                createdAt: new Date().toISOString(),
                purchaseId: purId,
              });
            }
          });

          // Hapus batch dari item yang dihapus saat edit faktur (hanya bila belum terjual)
          state.productBatches = (state.productBatches || []).filter((b) => {
            if (b.purchaseId !== purId || usedBatchIds.has(b.id)) return true;
            const sold = Math.max(0, Store.roundQty((Number(b.initialQty) || 0) - (Number(b.remainingQty) || 0)));
            return sold > 0;
          });

          const activeShift = getActiveShift();
          const nextDpShiftId =
            payTerms.paymentType === 'TEMPO' &&
            payTerms.downPaymentAmount > 0 &&
            payTerms.downPaymentFundingSource === 'POS_DRAWER'
              ? (prevShiftId || activeShift?.id || '')
              : '';

          state.purchases[idx] = Store.normalizePurchasePaymentFields(
            Object.assign({}, existingPur, {
              purchaseDate: purDate,
              supplierId: resolvedSupId,
              supplierName: resolvedSupName,
              invoiceNoteNo: document.getElementById('purInvoiceNote').value.trim(),
              notes: document.getElementById('purNotes').value.trim(),
              grandTotal,
              paymentType: payTerms.paymentType,
              creditTermDays: payTerms.creditTermDays,
              dueDate: payTerms.dueDate,
              downPaymentAmount: payTerms.downPaymentAmount,
              downPaymentMethod: payTerms.downPaymentMethod,
              downPaymentFundingSource: payTerms.downPaymentFundingSource,
              downPaymentShiftId: nextDpShiftId,
              paymentLogs: Array.isArray(existingPur.paymentLogs) ? existingPur.paymentLogs : [],
              updatedBy: user,
              items,
            })
          );
          if (prevShiftId) recomputeClosedShiftCash(prevShiftId);
          if (nextDpShiftId && nextDpShiftId !== prevShiftId) recomputeClosedShiftCash(nextDpShiftId);

          affectedProds.forEach((pid) => {
            const prod = state.products.find((p) => p.id === pid);
            if (!prod) return;
            Store.syncProductFromBatches(state, pid);
            const m = prod.hppMethod || 'FEFO';
            if (m === 'AVERAGE' || m === 'LAST') {
              const matchIt = items.find((x) => x.productId === pid || x.sku === prod.sku);
              if (matchIt && m === 'LAST') {
                const c = Planner.roundCurrency(matchIt.buyPrice / Math.max(0.001, matchIt.conversionQty || 1));
                prod.costPrice = c;
                if (Array.isArray(prod.units)) {
                  prod.units.forEach((u) => {
                    u.unitCostPrice = Planner.roundCurrency(c * Math.max(0.001, Number(u.conversionQty) || 1));
                  });
                }
              }
              updateProductSupplierFromPurchase(prod, resolvedSupId, resolvedSupName);
            }
          });
          showToast('Faktur pembelian, syarat pembayaran, batch FIFO & HPP berhasil diperbarui.');
        }
      } else {
        const resolvedSupName = supObj?.name || fallbackSupName;
        const newPur = recordNewPurchaseTransaction({
          supplierId: supObj?.id || supId,
          supplierName: resolvedSupName,
          purchaseDate: purDate,
          invoiceNoteNo: document.getElementById('purInvoiceNote').value.trim(),
          notes: document.getElementById('purNotes').value.trim(),
          items,
          paymentType: payTerms.paymentType,
          creditTermDays: payTerms.creditTermDays,
          dueDate: payTerms.dueDate,
          downPaymentAmount: payTerms.downPaymentAmount,
          downPaymentMethod: payTerms.downPaymentMethod,
          downPaymentFundingSource: payTerms.downPaymentFundingSource,
        });
        if (newPur.downPaymentShiftId) recomputeClosedShiftCash(newPur.downPaymentShiftId);
        showToast(
          newPur.paymentType === 'TEMPO'
            ? `Pembelian tempo ${newPur.transactionNo} disimpan (Sisa kewajiban: ${formatRupiah(newPur.remainingBalance)})!`
            : `Pembelian ${newPur.transactionNo} disimpan & batch FEFO ditambahkan!`
        );
      }

      persist();
      closeModal('purchaseModal');
      renderActiveTab();
      renderShiftStatusBanner();
      renderProducts(getEnrichedProducts());
    });

    document.getElementById('purchasesTableBody').addEventListener('click', (e) => {
      const payBtn = e.target.closest('.btn-pay-purchase');
      const editBtn = e.target.closest('.btn-edit-purchase');
      const delBtn = e.target.closest('.btn-del-purchase');
      if (payBtn) {
        openPurchasePayModal(payBtn.dataset.id);
      } else if (editBtn) {
        openPurchaseModal(editBtn.dataset.id);
      } else if (delBtn) {
        const pur = (state.purchases || []).find((x) => x.id === delBtn.dataset.id);
        if (!pur) return;
        const linkedBatches = (state.productBatches || []).filter((b) => b.purchaseId === pur.id);
        const alreadySold = linkedBatches.some((b) => Number(b.remainingQty) < Number(b.initialQty || b.remainingQty));
        if (alreadySold) {
          showToast('Tidak dapat menghapus faktur ini karena stok batch sudah sebagian terjual!', 'error');
          return;
        }
        if (!confirm(`Hapus faktur ${pur.transactionNo} dan batalkan stok batch yang masuk?`)) return;
        const affectedShifts = new Set();
        if (pur.downPaymentShiftId) affectedShifts.add(pur.downPaymentShiftId);
        (pur.paymentLogs || []).forEach((l) => {
          if (l && l.shiftId) affectedShifts.add(l.shiftId);
        });
        const affectedProds = new Set(linkedBatches.map((b) => b.productId));
        state.productBatches = (state.productBatches || []).filter((b) => b.purchaseId !== pur.id);
        affectedProds.forEach((pid) => Store.syncProductFromBatches(state, pid));
        state.purchases = state.purchases.filter((x) => x.id !== pur.id);
        affectedShifts.forEach((sid) => recomputeClosedShiftCash(sid));
        persist();
        renderActiveTab();
        renderShiftStatusBanner();
        showToast(`Faktur ${pur.transactionNo} dihapus.`);
      }
    });

    // Customers Events
    document.getElementById('btnAddCustomer').addEventListener('click', () => openCustomerModal(null));
    ['customerSearch', 'customerTypeFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', renderCustomers);
      if (id === 'customerTypeFilter') el.addEventListener('change', renderCustomers);
    });
    document.getElementById('customerCategoryTabs')?.addEventListener('click', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-cust-tab') : null;
      if (!btn || !btn.dataset?.custType) return;
      const filterEl = document.getElementById('customerTypeFilter');
      if (filterEl) filterEl.value = btn.dataset.custType;
      renderCustomers();
    });
    document.getElementById('custType').addEventListener('change', (e) => {
      document.getElementById('custShopReqMark').hidden = e.target.value !== 'TENGKULAK';
      const specialHint = document.getElementById('custSpecialHint');
      if (specialHint) specialHint.hidden = e.target.value !== 'KHUSUS';
    });
    document.getElementById('custHistorySearchInput')?.addEventListener('input', renderCustomerHistoryModal);
    document.getElementById('customerForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('custId').value;
      const customerType = document.getElementById('custType').value;
      const shopName = document.getElementById('custShopName').value.trim();
      if (customerType === 'TENGKULAK' && !shopName) {
        showToast('Nama Toko wajib diisi untuk pelanggan kategori Tengkulak!', 'error');
        document.getElementById('custShopName').focus();
        return;
      }
      const payload = {
        name: document.getElementById('custName').value.trim(),
        customerType,
        shopName,
        phone: document.getElementById('custPhone').value.trim(),
        pointsBalance: Math.max(0, Number(document.getElementById('custPoints').value) || 0),
        shopAddress: document.getElementById('custAddress').value.trim(),
      };
      if (id) {
        const idx = state.customers.findIndex((c) => c.id === id);
        if (idx !== -1) state.customers[idx] = Object.assign({}, state.customers[idx], payload);
        showToast('Data pelanggan diperbarui.');
      } else {
        const newCust = Object.assign({ id: Store.uid('cust') }, payload);
        state.customers.push(newCust);
        posCustomerId = newCust.id;
        showToast(`Pelanggan "${payload.name}" ditambahkan.`);
      }
      persist();
      closeModal('customerModal');
      renderActiveTab();
    });
    document.getElementById('customersTableBody').addEventListener('click', (e) => {
      const histBtn = e.target.closest('.btn-customer-history');
      const editBtn = e.target.closest('.btn-edit-customer');
      const delBtn = e.target.closest('.btn-del-customer');
      if (histBtn) openCustomerHistoryModal(histBtn.dataset.id);
      else if (editBtn) openCustomerModal(editBtn.dataset.id);
      else if (delBtn && confirm('Hapus pelanggan ini?')) {
        state.customers = state.customers.filter((c) => c.id !== delBtn.dataset.id);
        persist();
        renderActiveTab();
      }
    });

    // Supplier Events
    document.getElementById('supplierForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('supId').value;
      const name = document.getElementById('supName').value.trim();
      if (!name) return;
      const payload = {
        name,
        contactPerson: document.getElementById('supContactPerson').value.trim(),
        phone: document.getElementById('supPhone').value.trim(),
        leadTimeDays: Math.max(0, Number(document.getElementById('supLeadTime').value) || 0),
        paymentTerms: document.getElementById('supPaymentTerms').value.trim(),
        address: document.getElementById('supAddress').value.trim(),
        notes: document.getElementById('supNotes').value.trim(),
      };
      if (id) {
        const idx = state.suppliers.findIndex((s) => s.id === id);
        if (idx !== -1) state.suppliers[idx] = Object.assign({}, state.suppliers[idx], payload);
        showToast('Supplier diperbarui.');
      } else {
        state.suppliers.push(Object.assign({ id: Store.uid('sup') }, payload));
        showToast(`Supplier "${name}" ditambahkan.`);
      }
      persist();
      closeModal('supplierModal');
      quickAddSupplierTarget = null;
      renderActiveTab();
    });
    document.getElementById('supplierSearch').addEventListener('input', () => renderSuppliers(getEnrichedProducts()));
    document.getElementById('suppliersTableBody').addEventListener('click', (e) => {
      const editBtn = e.target.closest('.btn-edit-supplier');
      const delBtn = e.target.closest('.btn-delete-supplier');
      if (editBtn) openSupplierModal(editBtn.dataset.id, null);
      else if (delBtn) deleteSuppliersByIds([delBtn.dataset.id]);
    });
    document.getElementById('suppliersTableBody').addEventListener('change', (e) => {
      const cb = e.target.closest('.sup-row-check');
      if (!cb) return;
      if (cb.checked) selectedSupplierIds.add(cb.dataset.id);
      else selectedSupplierIds.delete(cb.dataset.id);
      updateSupplierBulkUi([...document.querySelectorAll('#suppliersTableBody .sup-row-check')].map((el) => el.dataset.id));
    });
    document.getElementById('suppliersCheckAll').addEventListener('change', (e) => {
      const checked = e.target.checked;
      [...document.querySelectorAll('#suppliersTableBody .sup-row-check')].forEach((el) => {
        if (checked) selectedSupplierIds.add(el.dataset.id);
        else selectedSupplierIds.delete(el.dataset.id);
      });
      renderSuppliers(getEnrichedProducts());
    });
    document.getElementById('btnBulkDeleteSuppliers').addEventListener('click', () => {
      const ids = [...selectedSupplierIds];
      if (ids.length) deleteSuppliersByIds(ids);
    });

    // Planner & AI Price Comparator Events
    document.getElementById('btnOpenAiPricelist').addEventListener('click', () => {
      document.getElementById('aiPricelistResultBox').innerHTML = '';
      document.getElementById('btnSaveAiPricelist').disabled = true;
      openModal('aiPricelistModal');
    });
    document.getElementById('btnSamplePricelist').addEventListener('click', () => {
      document.getElementById('aiPriceTextInput').value =
        'Supplier: Agen Sumber Rezeki\nPasir Bentonite Gumpal Kopi 10L Rp 37.500 beli 10 gratis 1\nBolt Cat Tuna Donat 20kg Rp 360.000 min 5';
    });
    document.getElementById('btnRunAiPricelist').addEventListener('click', async () => {
      const rawText = document.getElementById('aiPriceTextInput').value.trim();
      const file = document.getElementById('aiPriceFileInput').files?.[0];
      if (!rawText && !file) {
        showToast('Unggah foto/PDF atau tempel teks pricelist terlebih dahulu.', 'warning');
        return;
      }
      const btn = document.getElementById('btnRunAiPricelist');
      btn.disabled = true;
      btn.textContent = 'Mengekstrak...';
      try {
        let fileBase64 = '';
        let mimeType = '';
        if (file) {
          mimeType = file.type || 'image/jpeg';
          fileBase64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }
        const res = await AI.parsePricelistWithAi({ rawText, fileBase64, mimeType, products: state.products, settings: state.settings });
        renderAiPricelistPreview(res);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Ekstrak & Hitung Harga Efektif';
        btn.innerHTML = `${uiIconHtml('sparkles', { size: 15 })}<span>Ekstrak &amp; Hitung Harga Efektif</span>`;
      }
    });
    document.getElementById('aiPricelistResultBox').addEventListener('change', (e) => {
      const sel = e.target.closest('.ai-sp-prod');
      if (!sel || !lastAiPricelistResult?.items) return;
      const idx = Number(sel.dataset.idx);
      const p = state.products.find((x) => x.id === sel.value);
      lastAiPricelistResult.items[idx].matched_product_id = p ? p.id : '';
      lastAiPricelistResult.items[idx].matched_product_name = p ? p.name : '';
    });
    document.getElementById('btnSaveAiPricelist').addEventListener('click', () => {
      if (!lastAiPricelistResult?.items?.length) return;
      const supName = document.getElementById('aiPriceSupplierOverride').value.trim() || lastAiPricelistResult.supplier_name || 'Agen Baru';
      let saved = 0;
      lastAiPricelistResult.items.forEach((it) => {
        if (!it.matched_product_id) return;
        const prod = state.products.find((p) => p.id === it.matched_product_id);
        if (!prod) return;
        const bQty = Math.max(1, Number(it.bonus_buy_qty) || 1);
        const fQty = Math.max(0, Number(it.bonus_free_qty) || 0);
        const eff = Planner.computeEffectivePrice(it.buy_price, bQty, fQty);
        state.supplierPrices.push({
          id: Store.uid('sp'),
          supplierId: '',
          supplierName: supName,
          productId: prod.id,
          productName: prod.name,
          buyPrice: Number(it.buy_price) || 0,
          minOrderQty: Number(it.min_order_qty) || 1,
          bonusRule: it.bonus_rule || 'Tanpa bonus',
          bonusBuyQty: bQty,
          bonusFreeQty: fQty,
          effectiveUnitPrice: eff,
          notes: it.notes || '',
          updatedAt: Store.todayIso(),
        });
        saved += 1;
      });
      if (!saved) {
        showToast('Cocokkan minimal 1 baris ke produk katalog sebelum menyimpan.', 'warning');
        return;
      }
      persist();
      closeModal('aiPricelistModal');
      renderActiveTab();
      showToast(`${saved} penawaran harga agen disimpan & dibandingkan otomatis!`);
    });

    document.getElementById('btnAddSupplierPriceManual').addEventListener('click', () => {
      document.getElementById('spProduct').innerHTML = state.products.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
      document.getElementById('spSupplier').innerHTML = (state.suppliers || []).map((s) => `<option value="${s.name}">${escapeHtml(s.name)}</option>`).join('');
      const p0 = state.products[0];
      document.getElementById('spBuyPrice').value = p0?.costPrice || 0;
      document.getElementById('spBonusBuy').value = 1;
      document.getElementById('spBonusFree').value = 0;
      document.getElementById('spEffectivePreview').textContent = `Harga Efektif: ${formatRupiah(p0?.costPrice || 0)}`;
      openModal('supplierPriceModal');
    });
    ['spBuyPrice', 'spBonusBuy', 'spBonusFree'].forEach((id) =>
      document.getElementById(id).addEventListener('input', () => {
        const eff = Planner.computeEffectivePrice(
          document.getElementById('spBuyPrice').value,
          document.getElementById('spBonusBuy').value,
          document.getElementById('spBonusFree').value
        );
        document.getElementById('spEffectivePreview').textContent = `Harga Efektif Bersih: ${formatRupiah(eff)}`;
      })
    );
    document.getElementById('supplierPriceForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const prod = state.products.find((p) => p.id === document.getElementById('spProduct').value);
      const supName = document.getElementById('spSupplier').value;
      if (!prod) return;
      const buyPrice = Math.max(0, Number(document.getElementById('spBuyPrice').value) || 0);
      const bQty = Math.max(1, Number(document.getElementById('spBonusBuy').value) || 1);
      const fQty = Math.max(0, Number(document.getElementById('spBonusFree').value) || 0);
      state.supplierPrices.push({
        id: Store.uid('sp'),
        supplierId: '',
        supplierName: supName,
        productId: prod.id,
        productName: prod.name,
        buyPrice,
        minOrderQty: Math.max(1, Number(document.getElementById('spMoq').value) || 1),
        bonusRule: fQty > 0 ? `Beli ${bQty} gratis ${fQty}` : 'Tanpa bonus',
        bonusBuyQty: bQty,
        bonusFreeQty: fQty,
        effectiveUnitPrice: Planner.computeEffectivePrice(buyPrice, bQty, fQty),
        updatedAt: Store.todayIso(),
      });
      persist();
      closeModal('supplierPriceModal');
      renderActiveTab();
      showToast('Penawaran harga distributor disimpan.');
    });
    document.getElementById('supplierPriceCompareBody').addEventListener('click', (e) => {
      const del = e.target.closest('.btn-del-sp');
      if (del) {
        state.supplierPrices = (state.supplierPrices || []).filter((x) => x.id !== del.dataset.id);
        persist();
        renderActiveTab();
      }
    });

    // Opname Events
    ['opnameDate', 'opnameOfficer', 'opnameNote'].forEach((id) =>
      document.getElementById(id).addEventListener('input', () => {
        state.opnameDraft.date = document.getElementById('opnameDate').value;
        state.opnameDraft.officer = document.getElementById('opnameOfficer').value;
        state.opnameDraft.note = document.getElementById('opnameNote').value;
        persist();
      })
    );
    ['opnameSearch', 'opnameCategoryFilter', 'opnameStatusFilter'].forEach((id) =>
      document.getElementById(id).addEventListener('input', () => renderOpname(getEnrichedProducts()))
    );
    const opnameTbody = document.getElementById('opnameTableBody');
    opnameTbody.addEventListener('input', (e) => {
      const unitInput = e.target.closest('.opname-unit-qty-input');
      const qtyInput = e.target.closest('.opname-qty-input');
      const reasonInput = e.target.closest('.opname-reason-input');
      if (unitInput) {
        const pid = unitInput.dataset.id;
        const unitName = unitInput.dataset.unit;
        const prod = (state.products || []).find((p) => p.id === pid);
        const entry = (state.opnameDraft.items[pid] = state.opnameDraft.items[pid] || {});
        entry.unitCounts = Object.assign({}, entry.unitCounts || {});
        if (unitInput.value === '') {
          entry.unitCounts[unitName] = '';
        } else {
          entry.unitCounts[unitName] = Math.max(0, Store.roundQty(unitInput.value));
        }
        if (prod) {
          const resolved = resolveOpnameEntryPhysicalQty(prod, entry);
          entry.physicalQty = resolved.hasCount ? resolved.physicalQty : '';
        }
        persist();
        updateOpnameRowLiveDisplay(pid);
        renderGlobalBadges(getEnrichedProducts());
      } else if (qtyInput) {
        const pid = qtyInput.dataset.id;
        state.opnameDraft.items[pid] = state.opnameDraft.items[pid] || {};
        state.opnameDraft.items[pid].physicalQty = qtyInput.value === '' ? '' : Math.max(0, Store.roundQty(qtyInput.value));
        persist();
        updateOpnameRowLiveDisplay(pid);
        renderGlobalBadges(getEnrichedProducts());
      } else if (reasonInput) {
        const pid = reasonInput.dataset.id;
        state.opnameDraft.items[pid] = state.opnameDraft.items[pid] || {};
        state.opnameDraft.items[pid].reason = reasonInput.value;
        persist();
      }
    });
    opnameTbody.addEventListener('change', (e) => {
      if (e.target.closest('.opname-qty-input') || e.target.closest('.opname-unit-qty-input')) {
        renderOpname(getEnrichedProducts());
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
      const current = entry.physicalQty === undefined || entry.physicalQty === '' ? prod.stock : Number(entry.physicalQty) || 0;
      entry.physicalQty = inc ? Store.roundQty(current + 1) : Math.max(0, Store.roundQty(current - 1));
      persist();
      renderOpname(getEnrichedProducts());
    });
    document.getElementById('btnOpnameFillAllMatch').addEventListener('click', () => {
      state.products.forEach((p) => {
        if (opnameScopeIds && !opnameScopeIds.has(p.id)) return;
        const entry = state.opnameDraft.items[p.id];
        const resolved = resolveOpnameEntryPhysicalQty(p, entry);
        if (!resolved.hasCount) {
          state.opnameDraft.items[p.id] = Object.assign({}, entry, {
            physicalQty: p.stock,
            unitCounts: decomposeBaseQtyForOpname(p, p.stock),
          });
        }
      });
      persist();
      renderActiveTab();
      showToast('Semua item kosong diisi sesuai stok sistem.');
    });
    document.getElementById('btnOpnameResetDraft').addEventListener('click', () => {
      if (confirm('Kosongkan draft stok fisik?')) {
        state.opnameDraft.items = {};
        persist();
        renderActiveTab();
      }
    });
    document.getElementById('btnPrintOpname').addEventListener('click', () => {
      const rows = computeOpnameRows(getEnrichedProducts());
      Export.printOpnameReport({
        settings: state.settings,
        date: state.opnameDraft.date || Store.todayIso(),
        officer: state.opnameDraft.officer,
        note: state.opnameDraft.note,
        rows,
        summary: computeOpnameSummary(rows),
      });
    });
    document.getElementById('btnExportOpnameCsv').addEventListener('click', () => {
      const rows = computeOpnameRows(getEnrichedProducts());
      Export.exportCsv(
        `laporan-stok-opname-${state.opnameDraft.date || Store.todayIso()}.csv`,
        ['SKU', 'Nama Produk', 'Kategori', 'Rak', 'Satuan', 'Stok Sistem', 'Stok Fisik', 'Selisih Qty', 'Harga Modal', 'Selisih Nilai', 'Alasan'],
        rows.map((r) => [r.sku, r.name, r.category, r.rack || '', r.unit, r.systemQty, r.physicalQty ?? '', r.diffQty, r.costPrice, r.diffValue, r.reason])
      );
      showToast('Laporan stok opname diekspor ke CSV.');
    });
    document.getElementById('btnFinalizeOpname').addEventListener('click', () => {
      const executeOpnameFinalize = (authorizedBy = null) => {
        const rows = computeOpnameRows(getEnrichedProducts());
        const summary = computeOpnameSummary(rows);
        if (summary.counted === 0) {
          showToast('Belum ada item yang dihitung fisiknya.', 'warning');
          return;
        }
        if (summary.uncounted > 0 && !confirm(`Masih ada ${summary.uncounted} item belum dihitung. Tetap finalisasi?`)) return;
        const syncStock = confirm(`Simpan laporan opname (${summary.diffCount} selisih, ${formatRupiah(summary.totalVarianceValue)}).\n\nOK = Perbarui Stok Sistem sekaligus.`);
        const countedRows = rows.filter((r) => r.status !== 'UNCOUNTED');
        if (syncStock) {
          countedRows.forEach((r) => {
            const prod = state.products.find((p) => p.id === r.productId);
            if (prod && Math.abs(prod.stock - r.physicalQty) >= 0.001) {
              const prevHpp = Number(prod.costPrice) || 0;
              const adj = Store.applyOpnameBatchAdjustment(state, prod, r.physicalQty, {
                date: state.opnameDraft.date || Store.todayIso(),
              });
              const phySummary = r.multiUnitPhysical?.text || `${formatQty(r.physicalQty)} ${prod.unit}`;
              const opNote = r.reason
                ? `${r.reason} (Fisik: ${phySummary})`
                : `Penyesuaian Opname ${state.opnameDraft.date} (Fisik: ${phySummary})`;
              logMovement('OPNAME', prod, adj.delta, opNote, {
                unitName: prod.unit,
                txQty: Math.abs(adj.delta),
                conversionQty: 1,
                txPrice: prevHpp,
                txBasePrice: prevHpp,
                hppMethod: prod.hppMethod || 'FEFO',
                prevStock: adj.prevStock,
                prevHpp,
                afterHpp: Number(prod.costPrice) || prevHpp,
              });
            }
          });
        }
        const actor = getActiveUserActor();
        const verifiedNowIso = new Date().toISOString();
        countedRows.forEach((r) => {
          const prod = state.products.find((p) => p.id === r.productId);
          if (!prod) return;
          prod.lastOpnameVerifiedAt = verifiedNowIso;
          prod.lastOpnamePhysicalQty = r.physicalQty;
          prod.lastOpnameSystemQty = r.systemQty;
          prod.lastOpnameVariance = r.diffQty;
          prod.lastOpnameBy = state.opnameDraft.officer || actor.name || '';
          prod.lastOpnameSyncedToStock = Boolean(syncStock);
        });
        const opId = Store.uid('op');
        state.opnameHistory.push({
          id: opId,
          date: state.opnameDraft.date || Store.todayIso(),
          officer: state.opnameDraft.officer || actor.name || state.settings.defaultOfficer,
          officerRole: actor.role,
          officerJabatan: actor.jabatan,
          authorizedBy: authorizedBy ? `${authorizedBy.nama} (${authorizedBy.role})` : '',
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
        });
        recordAuditLog({
          module: 'OPNAME',
          action: 'OPNAME_FINALIZE',
          refNo: opId,
          summary: `Finalisasi Opname (${countedRows.length} item, ${summary.diffCount} selisih, Stok diperbarui: ${syncStock ? 'Ya' : 'Tidak'})`,
          authorizedBy,
        });
        state.opnameDraft.items = {};
        persist();
        showToast('Laporan stok opname difinalisasi.');
        renderActiveTab();
      };
      guardPermission('inv_opname_approve', 'Approve & Finalisasi Stok Opname', executeOpnameFinalize);
    });

    // Planner Table, Manual Add Item Popup, Draft PO & Supplier PO Events
    ['plannerSearch', 'plannerStatusFilter', 'plannerSupplierFilter'].forEach((id) =>
      document.getElementById(id)?.addEventListener('input', () => renderPlanner(getEnrichedProducts()))
    );

    const btnToggleRec = document.getElementById('btnTogglePlannerRecommendations');
    if (btnToggleRec) {
      btnToggleRec.addEventListener('click', () => {
        plannerRecommendationsOpen = !plannerRecommendationsOpen;
        renderPlanner(getEnrichedProducts());
      });
    }

    const btnToggleManualAdd = document.getElementById('btnToggleManualPlannerAdd');
    const btnCloseManualAdd = document.getElementById('btnCloseManualPlannerAdd');
    const manualAddBar = document.getElementById('plannerManualAddBar');
    if (btnToggleManualAdd && manualAddBar) {
      btnToggleManualAdd.addEventListener('click', () => {
        manualAddBar.hidden = false;
        populatePlannerManualAddOptions(getEnrichedProducts());
        openPlannerManualPopup(getEnrichedProducts(), { focusSearch: true });
      });
    }
    if (btnCloseManualAdd && manualAddBar) {
      btnCloseManualAdd.addEventListener('click', () => {
        plannerManualSelectedProductId = '';
        plannerManualUnitTouched = false;
        const prodEl = document.getElementById('plannerManualProduct');
        const searchEl = document.getElementById('plannerManualSearch');
        const qtyEl = document.getElementById('plannerManualQty');
        const supEl = document.getElementById('plannerManualSupplier');
        if (prodEl) prodEl.value = '';
        if (searchEl) searchEl.value = '';
        if (qtyEl) qtyEl.value = '1';
        if (supEl) supEl.value = '';
        closePlannerManualPopup();
        updatePlannerManualPreview(getEnrichedProducts());
      });
    }

    const manualSearchEl = document.getElementById('plannerManualSearch');
    const modalSearchInputEl = document.getElementById('plannerModalSearchInput');
    const btnOpenItemModalEl = document.getElementById('btnOpenPlannerItemModal');
    const manualPopupModalEl = document.getElementById('plannerManualSearchPopup');
    const manualProdEl = document.getElementById('plannerManualProduct');
    const manualUnitEl = document.getElementById('plannerManualUnit');
    const manualQtyEl = document.getElementById('plannerManualQty');
    const manualSupEl = document.getElementById('plannerManualSupplier');
    const popupFiltersEl = document.getElementById('plannerPopupFilters');
    const popupSupFilterEl = document.getElementById('plannerPopupSupplierFilter');
    const popupListEl = document.getElementById('plannerPopupList');

    const handlePlannerModalSearchKeydown = (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!plannerPopupOpen) openPlannerManualPopup(getEnrichedProducts(), { focusSearch: true });
        else if (plannerPopupItems.length) {
          plannerPopupActiveIndex = (plannerPopupActiveIndex + 1) % plannerPopupItems.length;
          renderPlannerManualPopup(getEnrichedProducts());
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!plannerPopupOpen) openPlannerManualPopup(getEnrichedProducts(), { focusSearch: true });
        else if (plannerPopupItems.length) {
          plannerPopupActiveIndex = (plannerPopupActiveIndex - 1 + plannerPopupItems.length) % plannerPopupItems.length;
          renderPlannerManualPopup(getEnrichedProducts());
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!plannerPopupOpen) openPlannerManualPopup(getEnrichedProducts(), { focusSearch: false });
        const chosen = plannerPopupItems[plannerPopupActiveIndex] || plannerPopupItems[0];
        if (chosen && chosen.p) {
          selectPlannerManualProduct(chosen.p.id, { focusQty: true });
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePlannerManualPopup();
      }
    };

    if (btnOpenItemModalEl) {
      btnOpenItemModalEl.addEventListener('click', () => {
        openPlannerManualPopup(getEnrichedProducts(), { focusSearch: true });
      });
    }
    if (manualSearchEl) {
      manualSearchEl.addEventListener('click', () => {
        openPlannerManualPopup(getEnrichedProducts(), { focusSearch: true });
      });
      manualSearchEl.addEventListener('input', () => {
        if (modalSearchInputEl) modalSearchInputEl.value = manualSearchEl.value;
        plannerPopupActiveIndex = 0;
        openPlannerManualPopup(getEnrichedProducts(), { focusSearch: true });
      });
      manualSearchEl.addEventListener('keydown', handlePlannerModalSearchKeydown);
    }
    if (modalSearchInputEl) {
      modalSearchInputEl.addEventListener('input', () => {
        plannerPopupActiveIndex = 0;
        openPlannerManualPopup(getEnrichedProducts(), { focusSearch: false });
      });
      modalSearchInputEl.addEventListener('keydown', handlePlannerModalSearchKeydown);
    }

    if (popupFiltersEl) {
      popupFiltersEl.addEventListener('click', (e) => {
        const chip = typeof e.target?.closest === 'function' ? e.target.closest('.planner-pf-chip') : null;
        if (!chip || !chip.dataset?.popupFilter) return;
        plannerPopupStatusFilter = chip.dataset.popupFilter;
        plannerPopupActiveIndex = 0;
        openPlannerManualPopup(getEnrichedProducts(), { focusSearch: true });
      });
    }
    if (popupSupFilterEl) {
      popupSupFilterEl.addEventListener('change', (e) => {
        plannerPopupSupplierFilter = e.target.value || 'ALL';
        plannerPopupActiveIndex = 0;
        openPlannerManualPopup(getEnrichedProducts(), { focusSearch: false });
      });
    }
    if (popupListEl) {
      popupListEl.addEventListener('click', (e) => {
        const btn = typeof e.target?.closest === 'function' ? e.target.closest('.planner-popup-item') : null;
        if (!btn || !btn.dataset?.id) return;
        selectPlannerManualProduct(btn.dataset.id, { focusQty: true });
      });
    }
    if (manualPopupModalEl) {
      manualPopupModalEl.addEventListener('click', (e) => {
        if (e.target === manualPopupModalEl) {
          closePlannerManualPopup();
        }
      });
    }

    if (manualProdEl) {
      manualProdEl.addEventListener('change', () => {
        plannerManualSelectedProductId = manualProdEl.value || '';
        syncPlannerManualUnitSelect({ preferWholesale: false, preserveUnit: plannerManualUnitTouched });
        syncPlannerManualSupplierOptions(getEnrichedProducts());
        updatePlannerManualPreview(getEnrichedProducts());
      });
    }
    if (manualUnitEl) {
      manualUnitEl.addEventListener('change', () => {
        plannerManualUnitTouched = true;
        syncPlannerManualSupplierOptions(getEnrichedProducts());
        updatePlannerManualPreview(getEnrichedProducts());
      });
    }
    if (manualQtyEl) {
      manualQtyEl.addEventListener('input', () => updatePlannerManualPreview(getEnrichedProducts()));
      manualQtyEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmManualPlannerAdd();
        }
      });
    }
    if (manualSupEl) {
      manualSupEl.addEventListener('change', () => updatePlannerManualPreview(getEnrichedProducts()));
    }

    const btnConfirmManualAdd = document.getElementById('btnConfirmManualPlannerAdd');
    if (btnConfirmManualAdd) {
      btnConfirmManualAdd.addEventListener('click', confirmManualPlannerAdd);
    }

    const draftBody = document.getElementById('plannerManualDraftBody');
    if (draftBody) {
      draftBody.addEventListener('change', (e) => {
        const qtyInput = typeof e.target?.closest === 'function' ? e.target.closest('.draft-qty-input') : null;
        const unitSelect = typeof e.target?.closest === 'function' ? e.target.closest('.draft-unit-select') : null;
        const supSelect = typeof e.target?.closest === 'function' ? e.target.closest('.draft-sup-select') : null;
        if (qtyInput) {
          const pid = qtyInput.dataset.id;
          const p = state.products.find((x) => x.id === pid);
          const val = Store.roundQty(Math.max(0, Number(qtyInput.value) || 0));
          const prev = plannerSelection[pid] || { unitName: p?.unit || 'Pcs', manualAdded: true };
          plannerSelection[pid] = Object.assign({}, prev, { selected: val > 0, orderQty: val });
          renderPlanner(getEnrichedProducts());
        } else if (unitSelect) {
          applyPlannerUnitChange(unitSelect.dataset.id, unitSelect.value);
        } else if (supSelect) {
          const pid = supSelect.dataset.id;
          const p = state.products.find((x) => x.id === pid);
          const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
          const cheapestName = bestOffers[pid]?.cheapest?.supplierName || '';
          const chosenSup = supSelect.value.trim();
          plannerSelection[pid] = plannerSelection[pid] || { selected: true, orderQty: 1, unitName: p?.unit || 'Pcs', manualAdded: true };
          plannerSelection[pid].supplierOverride =
            cheapestName && chosenSup.toLowerCase() === cheapestName.toLowerCase() ? '' : chosenSup;
          renderPlanner(getEnrichedProducts());
        }
      });
      draftBody.addEventListener('click', (e) => {
        const delBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-remove-draft-item') : null;
        if (!delBtn || !delBtn.dataset?.id) return;
        const pid = delBtn.dataset.id;
        if (plannerSelection[pid]) {
          plannerSelection[pid].selected = false;
          plannerSelection[pid].manualAdded = false;
        }
        renderPlanner(getEnrichedProducts());
        showToast('Item dihapus dari Draft PO.');
      });
    }

    document.getElementById('plannerTableBody').addEventListener('change', (e) => {
      const check = e.target.closest('.planner-row-check');
      const qtyInput = e.target.closest('.qty-plan-input');
      const unitSelect = e.target.closest('.unit-plan-select');
      const supSelect = e.target.closest('.planner-sup-select');
      if (check) {
        const pid = check.dataset.id;
        const p = state.products.find((x) => x.id === pid);
        const defaultUnit = p?.metrics?.recommendedUnit || p?.unit || 'Pcs';
        plannerSelection[pid] = plannerSelection[pid] || { selected: false, orderQty: 1, unitName: defaultUnit };
        plannerSelection[pid].selected = check.checked;
        renderPlanner(getEnrichedProducts());
      } else if (qtyInput) {
        const pid = qtyInput.dataset.id;
        const p = state.products.find((x) => x.id === pid);
        const val = Store.roundQty(Math.max(0, Number(qtyInput.value) || 0));
        const prev = plannerSelection[pid] || { unitName: p?.unit || 'Pcs' };
        plannerSelection[pid] = Object.assign({}, prev, { selected: val > 0, orderQty: val });
        renderPlanner(getEnrichedProducts());
      } else if (unitSelect) {
        applyPlannerUnitChange(unitSelect.dataset.id, unitSelect.value);
      } else if (supSelect) {
        const pid = supSelect.dataset.id;
        const p = state.products.find((x) => x.id === pid);
        const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
        const cheapestName = bestOffers[pid]?.cheapest?.supplierName || '';
        const chosenSup = supSelect.value.trim();
        plannerSelection[pid] = plannerSelection[pid] || { selected: false, orderQty: 1, unitName: p?.unit || 'Pcs' };
        plannerSelection[pid].supplierOverride =
          cheapestName && chosenSup.toLowerCase() === cheapestName.toLowerCase() ? '' : chosenSup;
        renderPlanner(getEnrichedProducts());
      }
    });
    document.getElementById('plannerCheckAll').addEventListener('change', (e) => {
      const checked = e.target.checked;
      document.querySelectorAll('#plannerTableBody .planner-row-check').forEach((cb) => {
        plannerSelection[cb.dataset.id] = plannerSelection[cb.dataset.id] || { selected: false, orderQty: 1 };
        plannerSelection[cb.dataset.id].selected = checked;
      });
      renderPlanner(getEnrichedProducts());
    });
    document.getElementById('btnAutoSelectRestock').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      plannerRecommendationsOpen = true;
      enriched.forEach((p) => {
        const m = p.metrics;
        const need =
          m.status === 'CRITICAL' ||
          m.status === 'REORDER' ||
          m.lowStockAlertLevel === 'OUT_OF_STOCK' ||
          m.lowStockAlertLevel === 'LOW_STOCK';
        const useVerified = Boolean(m.hasVerifiedOpname && m.verifiedRecommendedUnitQty > 0);
        const recUnit = (useVerified ? m.verifiedRecommendedUnit : m.recommendedUnit) || m.verifiedRecommendedUnit || m.defaultOrderUnit || p.unit || 'Pcs';
        const rawRecQty = useVerified ? m.verifiedRecommendedUnitQty : (m.recommendedUnitQty || m.verifiedRecommendedUnitQty);
        const recQty = need ? (rawRecQty > 0 ? rawRecQty : 1) : 0;
        plannerSelection[p.id] = {
          selected: need,
          orderQty: recQty,
          unitName: recUnit,
          supplierOverride: '',
          manualAdded: false,
          fromLowStock: need && m.isLowStockWatch,
        };
      });
      renderPlanner(enriched);
    });
    document.getElementById('btnClearSelection').addEventListener('click', () => {
      Object.keys(plannerSelection).forEach((id) => {
        plannerSelection[id].selected = false;
        plannerSelection[id].manualAdded = false;
      });
      renderPlanner(getEnrichedProducts());
    });
    document.getElementById('btnPrintRestock').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
      const items = enriched
        .filter((p) => plannerSelection[p.id]?.selected && plannerSelection[p.id]?.orderQty > 0)
        .map((p) => {
          const resolved = resolvePlannerOrderEntry(p, plannerSelection[p.id], bestOffers);
          return Object.assign({}, p, {
            orderQty: plannerSelection[p.id].orderQty,
            unit: resolved.unitName,
            supplier: resolved.effectiveSup,
            effectiveCostPrice: resolved.unitCost,
          });
        });
      if (!items.length) return showToast('Pilih minimal 1 item.', 'warning');
      const totalBudget = items.reduce((s, it) => s + it.orderQty * it.effectiveCostPrice, 0);
      Export.printRestockPlan({ settings: state.settings, items, totalBudget });
    });
    document.getElementById('btnExportRestockCsv').addEventListener('click', () => {
      const enriched = getEnrichedProducts();
      const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
      const items = enriched
        .filter((p) => plannerSelection[p.id]?.selected && plannerSelection[p.id]?.orderQty > 0)
        .map((p) => {
          const resolved = resolvePlannerOrderEntry(p, plannerSelection[p.id], bestOffers);
          return { p, resolved, orderQty: plannerSelection[p.id].orderQty };
        });
      if (!items.length) return showToast('Pilih minimal 1 item.', 'warning');
      Export.exportCsv(
        `rencana-belanja-${Store.todayIso()}.csv`,
        ['Supplier', 'SKU', 'Nama Produk', 'Qty Belanja', 'Satuan', 'Harga Beli'],
        items.map(({ p, resolved, orderQty }) => [resolved.effectiveSup, p.sku, p.name, orderQty, resolved.unitName, resolved.unitCost])
      );
    });

    function updatePoCreatePreview() {
      const tbody = document.getElementById('poCreateItemsBody');
      if (!tbody) return;
      const rows = [...tbody.querySelectorAll('tr[data-product-id]')];
      const bySup = {};
      let checkedCount = 0;

      rows.forEach((tr) => {
        const cb = tr.querySelector('.po-create-check');
        const checked = Boolean(cb && cb.checked);
        tr.classList.toggle('is-unchecked', !checked);
        const qtyIn = tr.querySelector('.po-create-qty');
        const supSel = tr.querySelector('.po-create-sup');
        const priceIn = tr.querySelector('.po-create-price');
        const subEl = tr.querySelector('.po-create-sub');

        [qtyIn, supSel, priceIn].forEach((el) => {
          if (el) el.disabled = !checked;
        });

        const qty = Math.max(0, Number(qtyIn ? qtyIn.value : 0) || 0);
        const price = Math.max(0, parseRupiah(priceIn ? priceIn.value : 0));
        const sub = Planner.roundCurrency(qty * price);
        if (subEl) subEl.innerHTML = checked ? `<strong>${formatRupiah(sub)}</strong>` : '<span class="muted">-</span>';

        if (checked && qty > 0) {
          checkedCount += 1;
          const supName = (supSel ? supSel.value : '').trim() || 'Supplier Umum';
          if (!bySup[supName]) bySup[supName] = { count: 0, total: 0 };
          bySup[supName].count += 1;
          bySup[supName].total = Planner.roundCurrency(bySup[supName].total + sub);
        }
      });

      const previewEl = document.getElementById('poCreateGroupingPreview');
      if (previewEl) {
        const supEntries = Object.entries(bySup);
        if (!supEntries.length) {
          previewEl.textContent = 'Centang minimal 1 item dengan Qty > 0 untuk menerbitkan PO.';
        } else if (supEntries.length === 1) {
          const [supName, info] = supEntries[0];
          previewEl.innerHTML = `<strong>1 PO</strong> ke <strong>${escapeHtml(supName)}</strong> (${info.count} SKU &bull; Total <strong>${formatRupiah(info.total)}</strong>)`;
        } else {
          const desc = supEntries
            .map(([sup, info]) => `${escapeHtml(sup)} (${info.count} SKU • ${formatRupiah(info.total)})`)
            .join(', ');
          previewEl.innerHTML = `<strong>${supEntries.length} PO terpisah</strong> akan diterbitkan (${checkedCount} item): ${desc}`;
        }
      }

      const checkAll = document.getElementById('poCreateCheckAll');
      if (checkAll) {
        const allCbs = [...tbody.querySelectorAll('.po-create-check')];
        checkAll.checked = allCbs.length > 0 && allCbs.every((c) => c.checked);
      }
      const checkedGrandTotal = Object.values(bySup).reduce((s, info) => Planner.roundCurrency(s + info.total), 0);
      syncTempoPaymentFormUi(PO_CREATE_TEMPO_CFG, checkedGrandTotal);
    }

    let activeWaModalPhone = '';

    function buildWaOrderModalForSelection(filterSupplierName = null) {
      const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
      const selectedEntries = getEnrichedProducts()
        .filter((p) => plannerSelection[p.id]?.selected && plannerSelection[p.id]?.orderQty > 0)
        .map((p) => {
          const sel = plannerSelection[p.id];
          const resolved = resolvePlannerOrderEntry(p, sel, bestOffers);
          return Object.assign({}, p, {
            orderQty: sel.orderQty,
            orderUnit: resolved.unitName,
            unit: resolved.unitName,
            baseUnit: p.unit || 'Pcs',
            conversionQty: resolved.conversionQty,
            orderConversionQty: resolved.conversionQty,
            supplier: resolved.effectiveSup || 'Supplier Umum',
            effectiveCostPrice: resolved.unitCost,
          });
        });

      const targetNorm = filterSupplierName ? String(filterSupplierName).trim().toLowerCase() : '';
      const filtered = targetNorm
        ? selectedEntries.filter((it) => String(it.supplier || '').trim().toLowerCase() === targetNorm)
        : selectedEntries;

      if (!filtered.length) {
        showToast('Pilih minimal 1 item di Draft PO terlebih dahulu.', 'warning');
        return;
      }

      const bySupplier = {};
      filtered.forEach((it) => {
        const sup = it.supplier || 'Supplier Umum';
        if (!bySupplier[sup]) bySupplier[sup] = [];
        bySupplier[sup].push(it);
      });
      const supNames = Object.keys(bySupplier);
      const seq = (state.purchaseOrders || []).length + 1;

      const waExtBtn = document.getElementById('btnOpenWaExternal');
      if (filterSupplierName || supNames.length === 1) {
        const singleSup = filterSupplierName || supNames[0];
        const supObj = (state.suppliers || []).find((s) => String(s.name || '').trim().toLowerCase() === String(singleSup).trim().toLowerCase());
        activeWaModalPhone = String(supObj?.phone || '').replace(/[^\d]/g, '').replace(/^0/, '62');
        document.getElementById('waOrderTitle').textContent = `Format Pesanan — ${singleSup}`;
        document.getElementById('waOrderText').value = Planner.buildWhatsappOrderText(singleSup, bySupplier[singleSup] || filtered, state.settings);
      } else {
        activeWaModalPhone = '';
        document.getElementById('waOrderTitle').textContent = `Format Pesanan Gabungan (${supNames.length} Supplier)`;
        document.getElementById('waOrderText').value = Planner.buildCombinedWhatsappOrderText(bySupplier, state.settings);
      }
      if (waExtBtn) waExtBtn.hidden = !activeWaModalPhone;
      openModal('waOrderModal');
    }

    function openPoCreateModal(filterSupplierName = null) {
      const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
      const filterNorm = filterSupplierName ? String(filterSupplierName).trim().toLowerCase() : '';
      const selectedEntries = getEnrichedProducts()
        .map((p) => {
          const sel = plannerSelection[p.id];
          if (!sel?.selected || !(sel?.orderQty > 0)) return null;
          const resolved = resolvePlannerOrderEntry(p, sel, bestOffers);
          if (filterNorm && String(resolved.effectiveSup || 'Supplier Umum').trim().toLowerCase() !== filterNorm) {
            return null;
          }
          return { p, sel, resolved };
        })
        .filter(Boolean);

      if (!selectedEntries.length) {
        showToast('Pilih minimal 1 item dengan Qty > 0 untuk membuat Purchase Order (PO).', 'warning');
        return;
      }

      const subInfo = document.getElementById('poCreateSubInfo');
      poCreateUnverifiedIds = selectedEntries
        .filter(({ p }) => p.metrics && p.metrics.isLowStockWatch && !p.metrics.hasVerifiedOpname)
        .map(({ p }) => p.id);
      const unverifiedWarnEl = document.getElementById('poCreateUnverifiedWarn');
      if (unverifiedWarnEl) {
        if (poCreateUnverifiedIds.length) {
          const names = selectedEntries
            .filter(({ p }) => poCreateUnverifiedIds.includes(p.id))
            .slice(0, 3)
            .map(({ p }) => p.name)
            .join(', ');
          unverifiedWarnEl.hidden = false;
          unverifiedWarnEl.innerHTML = `${uiIconHtml('alert-triangle', { size: 15 })}<span><strong>${poCreateUnverifiedIds.length} item menipis/habis belum dicek fisik</strong> (${escapeHtml(names)}${poCreateUnverifiedIds.length > 3 ? ', ...' : ''}). Qty memakai stok sistem. ${isAdminOrOwnerRole() ? 'Owner/Admin dapat melanjutkan tanpa cek fisik.' : 'Hanya Owner/Admin yang dapat melanjutkan tanpa cek fisik.'}</span><button type="button" class="btn btn-sm btn-outline" id="btnPoCreateGoPrePo">Cek Fisik Dulu</button>`;
        } else {
          unverifiedWarnEl.hidden = true;
          unverifiedWarnEl.innerHTML = '';
        }
      }
      if (subInfo) {
        subInfo.textContent = filterSupplierName
          ? `Draf PO untuk ${filterSupplierName} (${selectedEntries.length} item) — Anda masih bisa mengganti agen per item atau mengelompokkan ulang sebelum PO diterbitkan.`
          : `${selectedEntries.length} item terpilih — periksa atau ganti agen/supplier per item sebelum menerbitkan Purchase Order.`;
      }

      const allSupNames = getAllSupplierNames(selectedEntries.map((e) => e.p));
      selectedEntries.forEach((e) => {
        e.resolved.agentOptions.forEach((opt) => {
          if (opt.supplierName && !allSupNames.some((s) => s.toLowerCase() === opt.supplierName.toLowerCase())) {
            allSupNames.push(opt.supplierName);
          }
        });
      });
      allSupNames.sort((a, b) => a.localeCompare(b));

      const bulkSel = document.getElementById('poCreateBulkSupplier');
      if (bulkSel) {
        bulkSel.innerHTML = allSupNames.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
        if (filterSupplierName && allSupNames.includes(filterSupplierName)) {
          bulkSel.value = filterSupplierName;
        }
      }

      const tbody = document.getElementById('poCreateItemsBody');
      if (tbody) {
        tbody.innerHTML = selectedEntries
          .map(({ p, sel, resolved }) => {
            const supOpts = resolved.agentOptions
              .map((opt) => {
                const isSel = opt.supplierName.toLowerCase() === resolved.effectiveSup.toLowerCase();
                return `<option value="${escapeHtml(opt.supplierName)}" data-cost="${opt.unitCost}" data-source-label="${escapeHtml(opt.sourceLabel)}" data-source-type="${escapeHtml(opt.sourceType)}" ${isSel ? 'selected' : ''}>${escapeHtml(opt.supplierName)} — ${formatRupiah(opt.unitCost)} (${escapeHtml(opt.sourceLabel)})</option>`;
              })
              .join('');
            const badgeCls = getAgentSourceBadgeClass(resolved.sourceType);
            return `
              <tr data-product-id="${escapeHtml(p.id)}" data-conv="${resolved.conversionQty}" data-unit="${escapeHtml(resolved.unitName)}">
                <td class="col-center"><input type="checkbox" class="po-create-check" checked /></td>
                <td>
                  <div class="prod-title">${escapeHtml(p.name)}</div>
                  <div class="prod-sub">${escapeHtml(p.sku)}</div>
                </td>
                <td class="num"><input type="number" min="0.01" step="any" class="po-create-qty" value="${sel.orderQty}" /></td>
                <td><strong>${escapeHtml(resolved.unitName)}</strong></td>
                <td><select class="po-create-sup">${supOpts}</select></td>
                <td class="po-create-source-cell"><span class="compare-source-badge ${badgeCls}">${escapeHtml(resolved.sourceLabel)}</span></td>
                <td class="num"><input type="text" inputmode="decimal" class="po-create-price rupiah-input" value="${escapeHtml(formatRupiahInput(resolved.unitCost))}" /></td>
                <td class="num col-num po-create-sub"><strong>${formatRupiah(sel.orderQty * resolved.unitCost)}</strong></td>
              </tr>`;
          })
          .join('');
      }

      populateTempoPaymentControls(PO_CREATE_TEMPO_CFG, {
        paymentType: 'CASH',
        creditTermDays: 14,
        downPaymentAmount: 0,
        downPaymentMethod: 'TRANSFER',
        downPaymentFundingSource: 'STORE_OWNER',
        baseDate: Store.todayIso(),
      });
      updatePoCreatePreview();
      openModal('poCreateModal');
    }

    const btnOpenBatchWaModal = document.getElementById('btnOpenBatchWaModal');
    if (btnOpenBatchWaModal) {
      btnOpenBatchWaModal.addEventListener('click', () => buildWaOrderModalForSelection(null));
    }

    const btnOpenBatchPoModal = document.getElementById('btnOpenBatchPoModal');
    if (btnOpenBatchPoModal) {
      btnOpenBatchPoModal.addEventListener('click', () => openPoCreateModal(null));
    }

    const poCreateCheckAll = document.getElementById('poCreateCheckAll');
    if (poCreateCheckAll) {
      poCreateCheckAll.addEventListener('change', (e) => {
        const checked = e.target.checked;
        document.querySelectorAll('#poCreateItemsBody .po-create-check').forEach((cb) => {
          cb.checked = checked;
        });
        updatePoCreatePreview();
      });
    }

    const btnApplyPoBulkSupplier = document.getElementById('btnApplyPoBulkSupplier');
    if (btnApplyPoBulkSupplier) {
      btnApplyPoBulkSupplier.addEventListener('click', () => {
        const bulkVal = (document.getElementById('poCreateBulkSupplier')?.value || '').trim();
        if (!bulkVal) return;
        const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
        document.querySelectorAll('#poCreateItemsBody tr[data-product-id]').forEach((tr) => {
          const cb = tr.querySelector('.po-create-check');
          if (!cb || !cb.checked) return;
          const supSel = tr.querySelector('.po-create-sup');
          if (supSel) {
            ensureSelectHasOption(supSel, bulkVal);
            const pid = tr.dataset.productId;
            const conv = Math.max(0.001, Number(tr.dataset.conv) || 1);
            const unitName = tr.dataset.unit || 'Pcs';
            const prod = state.products.find((p) => p.id === pid);
            if (prod) {
              const resolved = resolvePlannerOrderEntry(prod, { unitName, supplierOverride: bulkVal }, bestOffers);
              const priceIn = tr.querySelector('.po-create-price');
              const srcCell = tr.querySelector('.po-create-source-cell');
              if (priceIn) priceIn.value = formatRupiahInput(resolved.unitCost || Planner.roundCurrency((Number(prod.costPrice) || 0) * conv));
              if (srcCell) {
                srcCell.innerHTML = `<span class="compare-source-badge ${getAgentSourceBadgeClass(resolved.sourceType)}">${escapeHtml(resolved.sourceLabel)}</span>`;
              }
            }
          }
        });
        updatePoCreatePreview();
      });
    }

    const poCreateBody = document.getElementById('poCreateItemsBody');
    if (poCreateBody) {
      poCreateBody.addEventListener('change', (e) => {
        const supSel = e.target.closest('.po-create-sup');
        if (supSel) {
          const tr = supSel.closest('tr[data-product-id]');
          const pid = tr?.dataset.productId;
          const unitName = tr?.dataset.unit || 'Pcs';
          const prod = state.products.find((p) => p.id === pid);
          if (tr && prod) {
            const bestOffers = Planner.getBestOffersByProduct(state.supplierPrices, state.purchases, state.products);
            const resolved = resolvePlannerOrderEntry(prod, { unitName, supplierOverride: supSel.value }, bestOffers);
            const priceIn = tr.querySelector('.po-create-price');
            const srcCell = tr.querySelector('.po-create-source-cell');
            if (priceIn) priceIn.value = formatRupiahInput(resolved.unitCost);
            if (srcCell) {
              srcCell.innerHTML = `<span class="compare-source-badge ${getAgentSourceBadgeClass(resolved.sourceType)}">${escapeHtml(resolved.sourceLabel)}</span>`;
            }
          }
        }
        updatePoCreatePreview();
      });
      poCreateBody.addEventListener('input', () => updatePoCreatePreview());
    }

    const poCreateForm = document.getElementById('poCreateForm');
    if (poCreateForm) {
      poCreateForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const rows = [...document.querySelectorAll('#poCreateItemsBody tr[data-product-id]')];
        if (poCreateUnverifiedIds.length && !isAdminOrOwnerRole()) {
          showToast('Ada item menipis/habis yang belum dicek fisik. Hanya Owner/Admin yang dapat menerbitkan PO tanpa cek fisik.', 'warning');
          return;
        }
        const groupedBySup = {};

        rows.forEach((tr) => {
          const cb = tr.querySelector('.po-create-check');
          if (!cb || !cb.checked) return;
          const pid = tr.dataset.productId;
          const prod = state.products.find((p) => p.id === pid);
          if (!prod) return;
          const qty = Store.roundQty(Math.max(0, Number(tr.querySelector('.po-create-qty')?.value) || 0));
          if (qty <= 0) return;

          const supName = (tr.querySelector('.po-create-sup')?.value || '').trim() || prod.supplier || 'Supplier Umum';
          const unit = tr.dataset.unit || prod.unit || 'Pcs';
          const conversionQty = Math.max(0.001, Number(tr.dataset.conv) || 1);
          const costPrice = Math.max(0, parseRupiah(tr.querySelector('.po-create-price')?.value || 0));
          if (!groupedBySup[supName]) groupedBySup[supName] = [];
          groupedBySup[supName].push({ prod, qty, unit, conversionQty, costPrice });
        });

        const supGroups = Object.entries(groupedBySup);
        if (!supGroups.length) {
          showToast('Centang minimal 1 item dengan Qty > 0 untuk menerbitkan PO.', 'warning');
          return;
        }

        const allPoTotal = Planner.roundCurrency(
          supGroups.reduce(
            (sum, [, grp]) => sum + grp.reduce((s, it) => s + it.qty * it.costPrice, 0),
            0
          )
        );
        const poPayTerms = readTempoPaymentPayload(PO_CREATE_TEMPO_CFG, allPoTotal);
        if (!poPayTerms.ok) {
          showToast(poPayTerms.error, 'warning');
          return;
        }

        const createdPoNumbers = [];
        let remainingDpToAllocate = poPayTerms.downPaymentAmount;
        supGroups.forEach(([supplierName, groupItems], grpIdx) => {
          const totalCost = Planner.roundCurrency(
            groupItems.reduce((s, it) => s + it.qty * it.costPrice, 0)
          );
          let groupDp = 0;
          if (poPayTerms.paymentType === 'TEMPO' && remainingDpToAllocate > 0 && allPoTotal > 0) {
            if (grpIdx === supGroups.length - 1) {
              groupDp = Math.min(totalCost, Planner.roundCurrency(remainingDpToAllocate));
            } else {
              groupDp = Math.min(totalCost, Planner.roundCurrency((totalCost / allPoTotal) * poPayTerms.downPaymentAmount));
              remainingDpToAllocate = Math.max(0, Planner.roundCurrency(remainingDpToAllocate - groupDp));
            }
          }
          const poNum = `PO-${Store.todayIso().replace(/-/g, '')}-${String(state.purchaseOrders.length + 1).padStart(2, '0')}`;
          createdPoNumbers.push(poNum);
          state.purchaseOrders.push(
            Store.normalizePurchaseOrderPaymentFields({
              id: Store.uid('po'),
              poNumber: poNum,
              createdAt: Store.todayIso(),
              supplier: supplierName,
              status: 'PENDING',
              totalCost,
              initialSupplier: supplierName,
              initialTotalCost: totalCost,
              sourceLowStock: groupItems.some((it) => plannerSelection[it.prod.id]?.fromLowStock),
              paymentType: poPayTerms.paymentType,
              creditTermDays: poPayTerms.creditTermDays,
              dueDate: poPayTerms.dueDate,
              downPaymentAmount: groupDp,
              downPaymentMethod: poPayTerms.downPaymentMethod,
              downPaymentFundingSource: poPayTerms.downPaymentFundingSource,
              receipts: [],
              items: groupItems.map((it) => {
                const mm = Planner.calculateProductMetrics(it.prod, state.settings, 0);
                return {
                  productId: it.prod.id,
                  sku: it.prod.sku,
                  name: it.prod.name,
                  unit: it.unit,
                  conversionQty: it.conversionQty || 1,
                  qty: it.qty,
                  receivedQty: 0,
                  costPrice: it.costPrice,
                  initialCostPrice: it.costPrice,
                  basisSource: mm.hasVerifiedOpname ? 'FISIK_TERVERIFIKASI' : 'SISTEM',
                  basisStockQty: mm.effectiveBaseStockForPlan,
                };
              }),
            })
          );
          groupItems.forEach((it) => {
            logMovement('PO_CREATE', it.prod, 0, `Dibuat ${poNum} (${it.qty} ${it.unit}) ke ${supplierName}`, { refNo: poNum });
            const shrtId = plannerSelection[it.prod.id]?.fromShortage;
            if (shrtId) {
              const matchedLog = (state.poShortageLogs || []).find((l) => l && l.id === shrtId);
              if (matchedLog) {
                matchedLog.status = 'SOURCED_ALT';
                matchedLog.altSupplierName = supplierName;
                matchedLog.altPoNumber = poNum;
              }
            }
            if (plannerSelection[it.prod.id]) {
              plannerSelection[it.prod.id].selected = false;
              plannerSelection[it.prod.id].manualAdded = false;
              plannerSelection[it.prod.id].fromShortage = '';
              plannerSelection[it.prod.id].supplierOverride = supplierName;
            }
          });
        });

        persist();
        closeModal('poCreateModal');
        const createdSummaryText =
          createdPoNumbers.length === 1
            ? `${createdPoNumbers[0]} berhasil dibuat untuk ${supGroups[0][0]} (${formatRupiah(allPoTotal)}).`
            : `${createdPoNumbers.length} PO berhasil diterbitkan (${createdPoNumbers.join(', ')}) dengan estimasi total ${formatRupiah(allPoTotal)}.`;
        showToast(`${createdSummaryText} Tersinkron ke menu Purchase Order (PO).`);

        const poBanner = document.getElementById('plannerPoCreatedBanner');
        if (poBanner) {
          poBanner.hidden = false;
          poBanner.innerHTML = `
            <div class="banner-info">
              ${uiIconHtml('check-circle-2', { size: 16 })}
              <span><strong>PO Berhasil Dibuat:</strong> ${escapeHtml(createdSummaryText)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:0.45rem;flex-shrink:0;">
              <button type="button" class="btn btn-sm btn-primary" id="btnGoToPoAfterCreate">${uiIconHtml('truck', { size: 14 })}<span>Lihat di Purchase Order (PO)</span></button>
              <button type="button" class="btn btn-sm btn-outline" id="btnDismissPoCreatedBanner">Tutup</button>
            </div>
          `;
        }

        renderGlobalBadges(getEnrichedProducts());
        if (typeof renderPurchaseOrders === 'function') renderPurchaseOrders();
        renderActiveTab();
      });
    }

    document.getElementById('plannerPoCreatedBanner')?.addEventListener('click', (e) => {
      const target = e.target;
      const goBtn = typeof target?.closest === 'function' ? target.closest('#btnGoToPoAfterCreate') : target?.id === 'btnGoToPoAfterCreate' ? target : null;
      if (goBtn) {
        const poBanner = document.getElementById('plannerPoCreatedBanner');
        if (poBanner) poBanner.hidden = true;
        switchTab('po');
        return;
      }
      const closeBtn = typeof target?.closest === 'function' ? target.closest('#btnDismissPoCreatedBanner') : target?.id === 'btnDismissPoCreatedBanner' ? target : null;
      if (closeBtn) {
        const poBanner = document.getElementById('plannerPoCreatedBanner');
        if (poBanner) poBanner.hidden = true;
      }
    });

    document.getElementById('supplierOrderGroups').addEventListener('click', (e) => {
      const waBtn = e.target.closest('.btn-wa-supplier');
      const poBtn = e.target.closest('.btn-create-po');
      if (!waBtn && !poBtn) return;
      const supplierName = (waBtn || poBtn).dataset.supplier;
      if (poBtn) {
        openPoCreateModal(supplierName);
        return;
      }
      buildWaOrderModalForSelection(supplierName);
    });

    document.getElementById('btnOpenWaExternal')?.addEventListener('click', () => {
      const txt = document.getElementById('waOrderText')?.value || '';
      if (!txt.trim()) return;
      const baseWa = activeWaModalPhone ? `https://wa.me/${activeWaModalPhone}` : 'https://wa.me/';
      window.open(`${baseWa}?text=${encodeURIComponent(txt)}`, '_blank', 'noopener');
    });

    document.getElementById('btnCopyWaText').addEventListener('click', () => {
      const txt = document.getElementById('waOrderText').value;
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => showToast('Teks pesanan WhatsApp disalin!'));
    });

    // PO Page & Goods Receipt Events
    bindTempoPaymentEvents(PO_CREATE_TEMPO_CFG);
    bindTempoPaymentEvents(PO_REC_TEMPO_CFG, 'poRecDate');
    ['poSearch', 'poStatusFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', renderPurchaseOrders);
        if (id === 'poStatusFilter') el.addEventListener('change', renderPurchaseOrders);
      }
    });

    document.getElementById('poListContainer').addEventListener('click', (e) => {
      const checkBtn = e.target.closest('.btn-check-po');
      const closeCheckBtn = e.target.closest('.btn-close-po-check');
      const recBtn = e.target.closest('.btn-receive-po');
      const arrivalBtn = e.target.closest('.btn-check-arrival');
      const waBtn = e.target.closest('.btn-wa-po');
      const cancelBtn = e.target.closest('.btn-cancel-po');
      if (checkBtn) {
        const pid = checkBtn.dataset.id;
        if (expandedPoIds.has(pid)) expandedPoIds.delete(pid);
        else expandedPoIds.add(pid);
        renderPurchaseOrders();
      } else if (closeCheckBtn) {
        expandedPoIds.delete(closeCheckBtn.dataset.id);
        renderPurchaseOrders();
      } else if (arrivalBtn) {
        openPoReceiveModal(arrivalBtn.dataset.id, { checkMode: true });
      } else if (recBtn) {
        openPoReceiveModal(recBtn.dataset.id);
      } else if (waBtn) {
        const po = state.purchaseOrders.find((x) => x.id === waBtn.dataset.id);
        if (!po) return;
        const waItems = (po.items || []).map((it) => ({
          sku: it.sku,
          name: it.name,
          unit: it.unit,
          orderQty: Math.max(0, Store.roundQty((Number(it.qty) || 0) - (Number(it.receivedQty) || 0))) || it.qty,
          costPrice: it.costPrice,
          effectiveCostPrice: it.costPrice,
        }));
        const supObj = (state.suppliers || []).find((s) => String(s.name || '').trim().toLowerCase() === String(po.supplier || '').trim().toLowerCase());
        activeWaModalPhone = String(supObj?.phone || '').replace(/[^\d]/g, '').replace(/^0/, '62');
        const waExtBtn = document.getElementById('btnOpenWaExternal');
        if (waExtBtn) waExtBtn.hidden = !activeWaModalPhone;
        document.getElementById('waOrderTitle').textContent = `Format Pesanan — ${po.poNumber} (${po.supplier})`;
        document.getElementById('waOrderText').value = Planner.buildWhatsappOrderText(po.supplier, waItems, state.settings);
        openModal('waOrderModal');
      } else if (cancelBtn) {
        const po = state.purchaseOrders.find((x) => x.id === cancelBtn.dataset.id);
        if (po && po.status === 'PENDING' && confirm(`Batalkan ${po.poNumber}?`)) {
          state.purchaseOrders = state.purchaseOrders.filter((x) => x.id !== po.id);
          persist();
          renderActiveTab();
        }
      }
    });

    const poRecCheckAll = document.getElementById('poRecCheckAll');
    if (poRecCheckAll) {
      poRecCheckAll.addEventListener('change', (e) => {
        const checked = e.target.checked;
        document.querySelectorAll('#poReceiveItemsBody .po-rec-check').forEach((cb) => {
          cb.checked = checked;
        });
        updatePoReceiveTotals();
      });
    }

    const poRecBody = document.getElementById('poReceiveItemsBody');
    if (poRecBody) {
      poRecBody.addEventListener('change', (e) => {
        const unitSel = e.target.closest('.po-rec-unit');
        if (unitSel) {
          const tr = unitSel.closest('tr[data-po-idx]');
          const pid = tr?.dataset.productId;
          const prod = state.products.find((p) => p.id === pid);
          const unitObj = (prod?.units || []).find((u) => String(u.unitName).toLowerCase() === String(unitSel.value).toLowerCase());
          const newConv = Math.max(0.001, Number(unitObj?.conversionQty) || 1);
          const priceIn = tr?.querySelector('.po-rec-price');
          if (priceIn) {
            const suggestedPrice =
              unitObj?.unitCostPrice !== undefined && unitObj?.unitCostPrice !== null
                ? unitObj.unitCostPrice
                : Planner.roundCurrency((Number(prod?.costPrice) || 0) * newConv);
            priceIn.value = formatRupiahInput(suggestedPrice);
          }
        }
        updatePoReceiveTotals();
      });
      poRecBody.addEventListener('input', () => updatePoReceiveTotals());
      poRecBody.addEventListener('click', (e) => {
        const shortBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-po-rec-short') : null;
        if (!shortBtn) return;
        const tr = shortBtn.closest('tr[data-po-idx]');
        if (!tr) return;
        const nowFlag = tr.dataset.shortClose !== '1';
        tr.dataset.shortClose = nowFlag ? '1' : '0';
        const cb = tr.querySelector('.po-rec-check');
        const qtyIn = tr.querySelector('.po-rec-qty');
        const rem = Math.max(0, Number(tr.dataset.remQty) || 0);
        const curQty = Math.max(0, Number(qtyIn ? qtyIn.value : 0) || 0);
        if (cb) cb.checked = true;
        if (qtyIn) {
          if (nowFlag) {
            qtyIn.value = curQty > 0 && curQty < rem - 0.001 ? String(curQty) : '0';
          } else {
            qtyIn.value = poReceiveCheckMode ? '' : tr.dataset.remQty || '';
          }
        }
        updatePoReceiveTotals();
      });
    }

    // Riwayat Item Tidak Datang / Kurang
    document.getElementById('poShortageStatusFilter')?.addEventListener('change', renderPoShortageLog);
    document.getElementById('poShortageBody')?.addEventListener('click', (e) => {
      const closest = (sel) => (typeof e.target?.closest === 'function' ? e.target.closest(sel) : null);
      const altBtn = closest('.btn-shortage-alt');
      if (altBtn) {
        searchAlternativeSupplierForShortage(altBtn.dataset.id);
        return;
      }
      const resBtn = closest('.btn-shortage-resolve');
      if (resBtn) resolveShortageLog(resBtn.dataset.id);
    });
    document.getElementById('topbarShortagePill')?.addEventListener('click', () => {
      const f = document.getElementById('poShortageStatusFilter');
      if (f) f.value = 'OPEN';
      switchTab('po');
      const card = document.getElementById('poShortageCard');
      if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Stok Menipis & Habis + Pre-PO Opname
    ['lowStockSearch', 'lowStockLevelFilter', 'lowStockVerifyFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => renderLowStock(getEnrichedProducts()));
      el.addEventListener('change', () => renderLowStock(getEnrichedProducts()));
    });
    const lowBody = document.getElementById('lowStockTableBody');
    if (lowBody) {
      lowBody.addEventListener('click', (e) => {
        const closest = (sel) => (typeof e.target?.closest === 'function' ? e.target.closest(sel) : null);
        const opBtn = closest('.btn-ls-opname');
        if (opBtn) {
          openPrePoOpname([opBtn.dataset.id]);
          return;
        }
        const poBtn = closest('.btn-ls-po');
        if (poBtn) addLowStockItemsToPlannerDraft([poBtn.dataset.id]);
      });
      lowBody.addEventListener('change', (e) => {
        const closest = (sel) => (typeof e.target?.closest === 'function' ? e.target.closest(sel) : null);
        const chk = closest('.ls-row-check');
        if (chk) {
          if (chk.checked) lowStockSelectedIds.add(chk.dataset.id);
          else lowStockSelectedIds.delete(chk.dataset.id);
          updateLowStockBulkButtons(getVisibleLowStockRows(getEnrichedProducts()));
          return;
        }
        const modeSel = closest('.ls-mode-select');
        const minIn = closest('.ls-min-input');
        const el = modeSel || minIn;
        if (!el) return;
        const pid = el.dataset.id;
        const newVal = el.value;
        const apply = () => {
          const p = state.products.find((x) => x.id === pid);
          if (!p) return;
          if (modeSel) {
            p.lowStockMode = ['manual', 'rop', 'hybrid'].includes(newVal) ? newVal : 'hybrid';
          } else {
            const raw = String(newVal).trim();
            p.manualMinStock = raw === '' || !Number.isFinite(Number(raw)) ? '' : Store.roundQty(Math.max(0, Number(raw)));
          }
          recordAuditLog({
            module: 'ITEM',
            action: 'LOWSTOCK_LIMIT',
            refNo: p.sku,
            summary: `${p.name}: mode menipis ${p.lowStockMode || 'hybrid'}, batas manual ${p.manualMinStock === '' || p.manualMinStock === undefined ? '-' : formatQty(p.manualMinStock)} ${p.unit}.`,
          });
          persist();
          renderActiveTab();
        };
        if (hasPermission('inv_manage_items')) apply();
        else {
          renderActiveTab();
          guardPermission('inv_manage_items', 'Ubah Mode / Batas Stok Menipis', apply);
        }
      });
    }
    document.getElementById('lowStockCheckAll')?.addEventListener('change', (e) => {
      const rows = getVisibleLowStockRows(getEnrichedProducts());
      rows.forEach((p) => {
        if (e.target.checked) lowStockSelectedIds.add(p.id);
        else lowStockSelectedIds.delete(p.id);
      });
      renderLowStock(getEnrichedProducts());
    });
    document.getElementById('btnLowStockBulkOpname')?.addEventListener('click', () => openPrePoOpname(resolveLowStockTargetIds()));
    document.getElementById('btnLowStockBulkPo')?.addEventListener('click', () => addLowStockItemsToPlannerDraft(resolveLowStockTargetIds()));
    document.getElementById('btnSavePrePoVerify')?.addEventListener('click', () => savePrePoVerification({ goToPlanner: false }));
    document.getElementById('btnSavePrePoAndPlanPo')?.addEventListener('click', () => savePrePoVerification({ goToPlanner: true }));
    document.getElementById('btnExitPrePoOpname')?.addEventListener('click', exitPrePoOpname);
    document.getElementById('poCreateUnverifiedWarn')?.addEventListener('click', (e) => {
      const goBtn = typeof e.target?.closest === 'function' ? e.target.closest('#btnPoCreateGoPrePo') : null;
      if (!goBtn) return;
      const ids = poCreateUnverifiedIds.slice();
      closeModal('poCreateModal');
      openPrePoOpname(ids);
    });

    const poReceiveForm = document.getElementById('poReceiveForm');
    if (poReceiveForm) {
      poReceiveForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const poId = document.getElementById('poRecId').value;
        const po = (state.purchaseOrders || []).find((x) => x.id === poId);
        if (!po) return;

        const rows = [...document.querySelectorAll('#poReceiveItemsBody tr[data-po-idx]')];
        const purchaseItems = [];
        const updatesByPoIdx = [];
        const shortageEntries = [];
        const applyHppEl = document.getElementById('poRecApplyHpp');
        const applyHpp = applyHppEl ? applyHppEl.checked !== false : true;

        rows.forEach((tr) => {
          const cb = tr.querySelector('.po-rec-check');
          const poIdx = Number(tr.dataset.poIdx);
          const poItem = po.items[poIdx];
          if (!poItem) return;
          if (tr.dataset.shortClose === '1') shortageEntries.push({ poItem });
          if (!cb || !cb.checked) return;

          const prod = state.products.find((p) => p.id === poItem.productId);
          const unitSel = tr.querySelector('.po-rec-unit');
          const unitName = (unitSel ? unitSel.value : poItem.unit) || poItem.unit || 'Pcs';
          const unitObj = (prod?.units || []).find((u) => String(u.unitName).toLowerCase() === String(unitName).toLowerCase());
          const recConv = Math.max(0.001, Number(unitObj?.conversionQty) || Number(tr.dataset.poConv) || 1);
          const qty = Store.roundQty(Math.max(0, Number(tr.querySelector('.po-rec-qty')?.value) || 0));
          if (qty <= 0) return;

          const buyPrice = Math.max(0, parseRupiah(tr.querySelector('.po-rec-price')?.value));
          const poBaseRaw = tr.dataset.poPriceBase;
          const hasPoBase = poBaseRaw !== undefined && poBaseRaw !== '' && Number.isFinite(Number(poBaseRaw));
          const poPriceUnit = hasPoBase ? Planner.roundCurrency(Number(poBaseRaw) * recConv) : null;
          const priceVariance = poPriceUnit !== null ? Planner.roundCurrency(buyPrice - poPriceUnit) : 0;
          const hppBuyPrice = !applyHpp && poPriceUnit !== null ? poPriceUnit : buyPrice;
          const batchCode = (tr.querySelector('.po-rec-batch')?.value || '').trim() || po.poNumber;
          const expiryDate = (tr.querySelector('.po-rec-exp')?.value || '').trim();
          const baseQty = Store.roundQty(qty * recConv);
          const poConv = Math.max(0.001, Number(poItem.conversionQty) || 1);
          const receivedInPoUnit = Store.roundQty(baseQty / poConv);

          purchaseItems.push({
            productId: poItem.productId,
            sku: poItem.sku,
            name: poItem.name,
            unitName,
            conversionQty: recConv,
            qty,
            baseQty,
            buyPrice,
            batchCode,
            expiryDate,
            subtotal: Planner.roundCurrency(qty * buyPrice),
            poBuyPrice: poPriceUnit,
            priceVariance,
            priceVarianceTotal: Planner.roundCurrency(priceVariance * qty),
            hppBuyPrice,
          });
          updatesByPoIdx.push({ poItem, receivedInPoUnit, unitName, buyPrice, recConv, poConv });
        });

        if (!purchaseItems.length && !shortageEntries.length) {
          showToast('Centang minimal 1 item dengan Qty > 0 yang benar-benar diterima, atau tandai item Tidak Datang.', 'warning');
          return;
        }

        const recGrandTotal = Planner.roundCurrency(purchaseItems.reduce((s, it) => s + (Number(it.subtotal) || 0), 0));
        const recPayTerms = purchaseItems.length ? readTempoPaymentPayload(PO_REC_TEMPO_CFG, recGrandTotal) : { ok: true };
        if (!recPayTerms.ok) {
          showToast(recPayTerms.error, 'warning');
          return;
        }

        const recDate = document.getElementById('poRecDate').value || Store.todayIso();
        const recSupInput = (document.getElementById('poRecSupplier')?.value || '').trim();
        const resolvedSupplierName =
          recSupInput && recSupInput !== 'Tanpa Supplier' ? recSupInput : po.supplier || 'Tanpa Supplier';
        const invoiceNoteNo = document.getElementById('poRecInvoiceNo').value.trim() || po.poNumber;
        const notes = document.getElementById('poRecNotes').value.trim() || `Penerimaan ${po.poNumber}`;
        const supObj = (state.suppliers || []).find(
          (s) => String(s.name || '').trim().toLowerCase() === resolvedSupplierName.toLowerCase()
        );
        if (resolvedSupplierName && resolvedSupplierName !== 'Tanpa Supplier') {
          po.supplier = supObj?.name || resolvedSupplierName;
        }

        const newPur = !purchaseItems.length ? null : recordNewPurchaseTransaction({
          supplierId: supObj?.id || '',
          supplierName: supObj?.name || resolvedSupplierName,
          purchaseDate: recDate,
          invoiceNoteNo,
          notes,
          items: purchaseItems,
          poId: po.id,
          poNumber: po.poNumber,
          paymentType: recPayTerms.paymentType,
          creditTermDays: recPayTerms.creditTermDays,
          dueDate: recPayTerms.dueDate,
          downPaymentAmount: recPayTerms.downPaymentAmount,
          downPaymentMethod: recPayTerms.downPaymentMethod,
          downPaymentFundingSource: recPayTerms.downPaymentFundingSource,
        });
        if (newPur && newPur.downPaymentShiftId) recomputeClosedShiftCash(newPur.downPaymentShiftId);

        updatesByPoIdx.forEach(({ poItem, receivedInPoUnit, unitName, buyPrice, recConv, poConv }) => {
          poItem.receivedQty = Store.roundQty((Number(poItem.receivedQty) || 0) + receivedInPoUnit);
          if (String(unitName).toLowerCase() === String(poItem.unit || '').toLowerCase() || Math.abs(recConv - poConv) < 0.001) {
            poItem.costPrice = buyPrice;
          }
        });

        const priceVarianceTotal = Planner.roundCurrency(
          purchaseItems.reduce((s, it) => s + (Number(it.priceVarianceTotal) || 0), 0)
        );
        const noteShort = (document.getElementById('poRecShortNote')?.value || '').trim();
        const actorForShort = getActiveUserActor();
        const shortLogsCreated = [];
        const seenShort = new Set();
        shortageEntries.forEach(({ poItem }) => {
          if (seenShort.has(poItem)) return;
          seenShort.add(poItem);
          const ordered = Number(poItem.qty) || 0;
          const recQ = Number(poItem.receivedQty) || 0;
          const closedBefore = Number(poItem.shortClosedQty) || 0;
          const shortQty = Store.roundQty(Math.max(0, ordered - recQ - closedBefore));
          if (shortQty <= 0.001) return;
          poItem.shortClosedQty = Store.roundQty(closedBefore + shortQty);
          const logRec = Store.normalizePoShortageLogRecord({
            date: recDate,
            poId: po.id,
            poNumber: po.poNumber,
            purchaseId: newPur ? newPur.id : '',
            purchaseTransactionNo: newPur ? newPur.transactionNo : '',
            supplierName: po.supplier,
            productId: poItem.productId,
            sku: poItem.sku,
            name: poItem.name,
            unit: poItem.unit,
            conversionQty: poItem.conversionQty || 1,
            orderedQty: ordered,
            receivedQty: recQ,
            shortageQty: shortQty,
            poPriceSnapshot: poItem.initialCostPrice !== undefined && poItem.initialCostPrice !== null ? poItem.initialCostPrice : poItem.costPrice,
            reason: recQ <= 0.001 ? 'TIDAK_DATANG' : 'KURANG_QTY',
            note: noteShort,
            status: 'OPEN',
            actorName: actorForShort.name,
            actorRole: actorForShort.role,
          });
          state.poShortageLogs = state.poShortageLogs || [];
          state.poShortageLogs.push(logRec);
          shortLogsCreated.push(logRec);
          recordAuditLog({
            module: 'PO',
            action: 'PO_SHORTAGE',
            refNo: po.poNumber,
            summary: `${poItem.name}: ${formatQty(shortQty)} ${poItem.unit} ${recQ <= 0.001 ? 'tidak datang' : 'kurang'} dari ${po.supplier} (dipesan ${formatQty(ordered)}, datang ${formatQty(recQ)}).`,
          });
        });

        const itemsList = po.items || [];
        const allFulfilled = itemsList.every(
          (it) => (Number(it.receivedQty) || 0) + (Number(it.shortClosedQty) || 0) >= (Number(it.qty) || 0) - 0.001
        );
        const anyReceived = itemsList.some((it) => (Number(it.receivedQty) || 0) > 0.001);
        po.status = allFulfilled ? 'RECEIVED' : anyReceived ? 'PARTIAL' : 'PENDING';
        if (itemsList.some((it) => (Number(it.shortClosedQty) || 0) > 0.001)) po.closedWithShortage = true;
        if (allFulfilled) po.receivedAt = recDate;
        else if (newPur) po.lastReceivedAt = recDate;
        po.receipts = po.receipts || [];
        if (newPur) {
          po.receipts.push({
            purchaseId: newPur.id,
            transactionNo: newPur.transactionNo,
            receivedAt: recDate,
            grandTotal: newPur.grandTotal,
            priceVarianceTotal,
            hppUpdatedFromArrivalPrice: applyHpp,
          });
          recordAuditLog({
            module: 'PO',
            action: 'PO_RECEIVE',
            refNo: po.poNumber,
            summary: `Penerimaan ${po.poNumber} → ${newPur.transactionNo} (${purchaseItems.length} item, ${formatRupiah(newPur.grandTotal)}${poReceiveCheckMode ? ', mode cek barang datang' : ''}).`,
          });
          if (Math.abs(priceVarianceTotal) >= 0.005) {
            recordAuditLog({
              module: 'PO',
              action: 'PO_PRICE_VARIANCE',
              refNo: po.poNumber,
              summary: `Selisih harga datang vs PO ${priceVarianceTotal > 0 ? '+' : '-'}${formatRupiah(Math.abs(priceVarianceTotal))}; HPP/batch ${applyHpp ? 'memakai harga datang' : 'tetap memakai harga PO'}.`,
            });
          }
        }

        persist();
        closeModal('poReceiveModal');
        renderShiftStatusBanner();
        const shortTail = shortLogsCreated.length ? ` ${shortLogsCreated.length} item tidak datang/kurang tercatat di Riwayat Item Tidak Datang.` : '';
        const varTail = Math.abs(priceVarianceTotal) >= 0.005 ? ` Selisih harga ${priceVarianceTotal > 0 ? '+' : '-'}${formatRupiah(Math.abs(priceVarianceTotal))} dicatat.` : '';
        if (!newPur) {
          showToast(`${po.poNumber}: tidak ada barang masuk.${shortTail}`, 'warning');
        } else {
          showToast(
            (allFulfilled
              ? `${po.poNumber} selesai diterima & masuk ke Daftar Pembelian (${newPur.transactionNo})!`
              : `${po.poNumber} diterima sebagian → masuk ke Daftar Pembelian (${newPur.transactionNo}), item lain tersisa sebagai backorder.`) + shortTail + varTail
          );
        }
        renderActiveTab();
        renderProducts(getEnrichedProducts());
      });
    }

    // History, Edit Selesai, Audit Log & Reprint
    const txHistBody = document.getElementById('posTransactionsBody');
    txHistBody.addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-reprint-tx');
      if (btn) {
        const tx = (state.transactions || []).find((x) => x.id === btn.dataset.id);
        if (tx) Export.printPosReceipt(tx, state.settings);
        return;
      }
      const row = e.target.closest('.pos-history-row');
      if (row && row.dataset.txId) {
        selectedPosHistoryTxId = row.dataset.txId;
        renderPosHistoryModal();
      }
    });
    txHistBody.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      const row = e.target.closest('.pos-history-row');
      if (row && row.dataset.txId) {
        selectedPosHistoryTxId = row.dataset.txId;
        guardPermission('pos_edit_void', 'Edit Transaksi POS', () => openPosTxEditModal(row.dataset.txId));
      }
    });
    document.getElementById('btnPosHistoryEdit')?.addEventListener('click', () => {
      if (selectedPosHistoryTxId) {
        guardPermission('pos_edit_void', 'Edit Transaksi POS', () => openPosTxEditModal(selectedPosHistoryTxId));
      }
    });
    document.getElementById('btnPosHistoryVoid')?.addEventListener('click', () => {
      if (!selectedPosHistoryTxId) return;
      const tx = (state.transactions || []).find((x) => x.id === selectedPosHistoryTxId);
      if (!tx || tx.status === 'VOID') return;
      guardPermission('pos_edit_void', `Void / Batalkan Transaksi ${tx.invoiceNo}`, (authorizedBy, authReason) => {
        if (confirm(`Batalkan (VOID) transaksi ${tx.invoiceNo} senilai ${formatRupiah(tx.grandTotal)} dan kembalikan seluruh stok ke gudang?`)) {
          voidPosTransaction(tx.id, authReason || 'Dibatalkan dari Riwayat Transaksi', authorizedBy);
        }
      });
    });

    document.getElementById('btnTxEditAddItem')?.addEventListener('click', () => {
      if (!posTxEditDraft) return;
      const pid = document.getElementById('txEditAddProductSelect')?.value;
      const qty = Math.max(0.01, Store.roundQty(document.getElementById('txEditAddQtyInput')?.value || 1));
      const prod = (state.products || []).find((p) => p.id === pid);
      if (!prod) return;
      const unitObj = prod.units?.[0] || { unitName: prod.unit || 'Pcs', conversionQty: 1, unitSellingPrice: prod.sellPrice };
      const customer = (state.customers || []).find((c) => c.id === posTxEditDraft.customerId);
      const existing = posTxEditDraft.lines.find(
        (l) => l.productId === prod.id && String(l.unitName).toLowerCase() === String(unitObj.unitName).toLowerCase()
      );
      if (existing) {
        existing.qty = Store.roundQty(existing.qty + qty);
      } else {
        const unitPrice = Pricing.resolveRegularUnitPrice(prod, unitObj, qty, customer);
        posTxEditDraft.lines.push({
          lineId: Store.uid('txl'),
          productId: prod.id,
          sku: prod.sku,
          name: prod.name,
          unitName: unitObj.unitName,
          conversionQty: Math.max(0.001, Number(unitObj.conversionQty) || 1),
          qty,
          unitPrice,
          lineDiscount: 0,
          subtotal: Planner.roundCurrency(qty * unitPrice),
        });
      }
      renderPosTxEditDraft();
    });

    const txEditBody = document.getElementById('txEditItemsBody');
    if (txEditBody) {
      txEditBody.addEventListener('click', (e) => {
        const del = e.target.closest('.tx-edit-del-row');
        if (del && posTxEditDraft) {
          const idx = parseInt(del.dataset.idx, 10);
          if (!Number.isNaN(idx)) {
            posTxEditDraft.lines.splice(idx, 1);
            renderPosTxEditDraft();
          }
        }
      });
      txEditBody.addEventListener('input', (e) => {
        if (!posTxEditDraft) return;
        const idx = parseInt(e.target?.dataset?.idx, 10);
        if (Number.isNaN(idx) || !posTxEditDraft.lines[idx]) return;
        const line = posTxEditDraft.lines[idx];
        if (e.target.classList.contains('tx-edit-qty')) {
          line.qty = Math.max(0.01, Store.roundQty(e.target.value));
          updateTxEditSummaryDisplay();
        } else if (e.target.classList.contains('tx-edit-price')) {
          const { formatted, caret } = formatLiveRupiahTyping(e.target.value, e.target.selectionStart);
          if (e.target.value !== formatted) {
            e.target.value = formatted;
            if (typeof e.target.setSelectionRange === 'function') e.target.setSelectionRange(caret, caret);
          }
          line.unitPrice = Math.max(0, parseRupiah(e.target.value));
          updateTxEditSummaryDisplay();
        } else if (e.target.classList.contains('tx-edit-disc')) {
          const { formatted, caret } = formatLiveRupiahTyping(e.target.value, e.target.selectionStart);
          if (e.target.value !== formatted) {
            e.target.value = formatted;
            if (typeof e.target.setSelectionRange === 'function') e.target.setSelectionRange(caret, caret);
          }
          line.lineDiscount = Math.max(0, parseRupiah(e.target.value));
          updateTxEditSummaryDisplay();
        }
      });
      txEditBody.addEventListener('change', (e) => {
        if (!posTxEditDraft) return;
        const idx = parseInt(e.target?.dataset?.idx, 10);
        if (Number.isNaN(idx) || !posTxEditDraft.lines[idx]) return;
        const line = posTxEditDraft.lines[idx];
        if (e.target.classList.contains('tx-edit-unit')) {
          const prod = (state.products || []).find((p) => p.id === line.productId);
          const unitObj = (prod?.units || []).find((u) => String(u.unitName).toLowerCase() === String(e.target.value).toLowerCase());
          const customer = (state.customers || []).find((c) => c.id === posTxEditDraft.customerId);
          line.unitName = unitObj?.unitName || e.target.value;
          line.conversionQty = Math.max(0.001, Number(unitObj?.conversionQty) || 1);
          if (prod && unitObj) {
            line.unitPrice = Pricing.resolveRegularUnitPrice(prod, unitObj, line.qty, customer);
          }
          renderPosTxEditDraft();
        }
      });
    }

    document.getElementById('txEditCustomerSelect')?.addEventListener('change', (e) => {
      if (posTxEditDraft) posTxEditDraft.customerId = e.target.value;
    });
    document.getElementById('txEditPaymentMethod')?.addEventListener('change', (e) => {
      if (posTxEditDraft) posTxEditDraft.paymentMethod = e.target.value;
    });
    document.getElementById('txEditNoteInput')?.addEventListener('input', (e) => {
      if (posTxEditDraft) posTxEditDraft.note = e.target.value;
    });
    bindPosSummaryRupiahInput(document.getElementById('txEditOrderDiscountInput'), (val) => {
      if (posTxEditDraft) {
        posTxEditDraft.orderDiscount = Math.max(0, Number(val) || 0);
        updateTxEditSummaryDisplay();
      }
    });
    bindPosSummaryRupiahInput(document.getElementById('txEditTaxFeeInput'), (val) => {
      if (posTxEditDraft) {
        posTxEditDraft.taxFee = Math.max(0, Number(val) || 0);
        updateTxEditSummaryDisplay();
      }
    });
    bindPosSummaryRupiahInput(document.getElementById('txEditPaidAmountInput'), (val) => {
      if (posTxEditDraft) {
        posTxEditDraft.paidAmount = Math.max(0, Number(val) || 0);
        updateTxEditSummaryDisplay();
      }
    });
    document.getElementById('btnTxEditExactPaid')?.addEventListener('click', () => {
      if (!posTxEditDraft) return;
      const totals = computeTxEditTotals();
      posTxEditDraft.paidAmount = totals.grandTotal;
      const paidIn = document.getElementById('txEditPaidAmountInput');
      if (paidIn) paidIn.value = formatRupiahInput(totals.grandTotal);
      updateTxEditSummaryDisplay();
    });
    document.getElementById('btnTxEditSave')?.addEventListener('click', () => {
      guardPermission('pos_edit_void', 'Simpan Perubahan Transaksi POS', () => savePosTxEdit());
    });
    document.getElementById('btnTxEditVoid')?.addEventListener('click', () => {
      if (!posTxEditDraft) return;
      const tx = (state.transactions || []).find((x) => x.id === posTxEditDraft.txId);
      if (!tx || tx.status === 'VOID') return;
      guardPermission('pos_edit_void', `Void / Batalkan Transaksi ${tx.invoiceNo}`, (authorizedBy, authReason) => {
        if (confirm(`Batalkan (VOID) transaksi ${tx.invoiceNo} senilai ${formatRupiah(tx.grandTotal)} dan kembalikan seluruh stok ke gudang?`)) {
          const noteReason = document.getElementById('txEditNoteInput')?.value.trim() || '';
          voidPosTransaction(tx.id, noteReason || authReason || 'Dibatalkan kasir', authorizedBy);
        }
      });
    });
    document.getElementById('btnTxEditPrint')?.addEventListener('click', () => {
      if (!posTxEditDraft) return;
      const tx = (state.transactions || []).find((x) => x.id === posTxEditDraft.txId);
      if (tx) Export.printPosReceipt(tx, state.settings);
    });

    document.getElementById('opnameHistoryContainer').addEventListener('click', (e) => {
      const viewBtn = e.target.closest('.btn-view-opname');
      if (!viewBtn) return;
      const op = state.opnameHistory.find((x) => x.id === viewBtn.dataset.id);
      if (!op) return;
      currentViewedOpnameId = op.id;
      document.getElementById('opnameDetailTitle').textContent = `Laporan Stok Opname — ${op.date}`;
      const rowsHtml = (op.items || [])
        .map((r) => `<tr><td><strong>${escapeHtml(r.sku)}</strong> &bull; ${escapeHtml(r.name)}</td><td class="num tabular-nums">${formatQty(r.systemQty)} ${escapeHtml(r.unit)}</td><td class="num tabular-nums">${formatQty(r.physicalQty)} ${escapeHtml(r.unit)}</td><td class="num tabular-nums">${formatQty(r.diffQty)}</td><td class="num tabular-nums">${formatRupiah(r.diffValue)}</td><td>${escapeHtml(r.reason || '-')}</td></tr>`)
        .join('');
      document.getElementById('opnameDetailBody').innerHTML = `<div class="table-responsive"><table class="data-table compact"><thead><tr><th>Produk</th><th class="num">Sistem</th><th class="num">Fisik</th><th class="num">Selisih</th><th class="num">Selisih Nilai</th><th>Alasan</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
      openModal('opnameDetailModal');
    });
    document.getElementById('btnPrintSavedOpname').addEventListener('click', () => {
      const op = state.opnameHistory.find((x) => x.id === currentViewedOpnameId);
      if (op) Export.printOpnameReport({ settings: state.settings, date: op.date, officer: op.officer, note: op.note, rows: op.items || [], summary: op });
    });

    // Settings Events
    document.getElementById('settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.settings = Object.assign({}, state.settings, readPrinterSettingsFromForm(), {
        storeName: document.getElementById('setStoreName').value.trim() || 'WOLU WOLU POS',
        cashierName: document.getElementById('setCashierName').value.trim() || 'Budi',
        storeAddress: document.getElementById('setStoreAddress').value.trim(),
        defaultOfficer: document.getElementById('setDefaultOfficer').value.trim(),
        targetCoverDays: Math.max(3, Number(document.getElementById('setTargetCoverDays').value) || 14),
        safetyBufferDays: Math.max(0, Number(document.getElementById('setSafetyFactor').value) || 0),
        overstockThresholdPct: Math.max(100, Number(document.getElementById('setOverstockThreshold').value) || 115),
        expiryWarningDays: Math.max(7, Number(document.getElementById('setExpiryWarningDays').value) || 60),
        defaultPackagingCost: Math.max(0, Number(document.getElementById('setDefaultPackagingCost').value) || 0),
        resellerMinItems: Math.max(1, Number(document.getElementById('setResellerMinItems').value) || 4),
        resellerMinTotal: Math.max(0, Number(document.getElementById('setResellerMinTotal').value) || 250000),
        resellerDiscountPerPcs: Math.max(0, Number(document.getElementById('setResellerDiscount').value) || 500),
        strictShiftEntryRule: Boolean(document.getElementById('setStrictShiftEntryRule')?.checked),
        requireEarlyLeaveReason: Boolean(document.getElementById('setRequireEarlyLeaveReason')?.checked),
        geminiApiKey: document.getElementById('setGeminiApiKey').value.trim(),
        geminiModel: document.getElementById('setGeminiModel').value || 'gemini-2.5-flash',
      });
      recordAuditLog({
        module: 'RJAB',
        action: 'SETTINGS_SAVE',
        refNo: 'PENGATURAN',
        summary: `Pengaturan toko & parameter operasional diperbarui (${state.settings.storeName}).`,
      });
      persist();
      renderActiveTab();
      showToast('Pengaturan WOLU WOLU POS berhasil disimpan.');
    });

    // Security Auto-Logout & Session Lock Settings Events
    [
      'setSecurityAutoLogoutOnClose',
      'setSecurityLockOnHiddenTab',
      'setSecurityHiddenGraceMinutes',
      'setSecurityIdleTimeoutMinutes',
    ].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', syncSecuritySettingsUiState);
    });

    document.getElementById('securitySettingsForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const nextSec = readSecuritySettingsFromForm();
      state.settings = Object.assign({}, state.settings, nextSec);
      recordAuditLog({
        module: 'AUTH',
        action: 'SECURITY_SETTINGS_SAVE',
        refNo: 'KEAMANAN',
        summary: `Pengaturan keamanan sesi diperbarui: Auto-logout tutup Chrome=${nextSec.securityAutoLogoutOnClose ? 'ON' : 'OFF'}, Kunci tab/minimize=${nextSec.securityLockOnHiddenTab ? `ON (${nextSec.securityHiddenGraceMinutes} mnt)` : 'OFF'}, Batas idle=${nextSec.securityIdleTimeoutMinutes > 0 ? `${nextSec.securityIdleTimeoutMinutes} mnt` : 'Nonaktif'}.`,
      });
      securityGuard.lastActivityAt = Date.now();
      securityGuard.hiddenSinceMs = null;
      if (nextSec.securityAutoLogoutOnClose) {
        syncEphemeralSessionTimestamps({ unloadedAt: null });
        updateSessionSentinelFromState();
      } else {
        if (typeof Store.clearSessionSentinel === 'function') Store.clearSessionSentinel();
      }
      persist();
      startSecuritySessionWatchers();
      renderSettings();
      showToast('Pengaturan Keamanan Sesi & Auto-Logout berhasil disimpan.');
    });

    document.getElementById('btnLockSessionNow')?.addEventListener('click', () => {
      triggerSecurityAutoLogout('manual_lock');
    });

    document.getElementById('btnOpenRjabFromSettings')?.addEventListener('click', () => {
      cashierSubView = 'rjab';
      switchTab('cashiers');
    });

    // Thermal & Receipt Printer Settings Events
    document.getElementById('setPrinterPaperSize')?.addEventListener('change', syncPrinterSettingsUiState);
    document.getElementById('setPrinterMethod')?.addEventListener('change', syncPrinterSettingsUiState);

    document.getElementById('printerSettingsForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      state.settings = Object.assign({}, state.settings, readPrinterSettingsFromForm());
      persist();
      renderSettings();
      showToast('Pengaturan Printer Struk & Termal disimpan & disinkronkan.');
    });

    document.getElementById('btnPrinterConnectUsb')?.addEventListener('click', async () => {
      if (typeof Export.connectThermalPrinter !== 'function') return;
      const res = await Export.connectThermalPrinter();
      syncPrinterSettingsUiState();
      if (res.ok) {
        showToast(`Printer termal terhubung (${res.mode === 'webserial' ? 'Web Serial' : 'WebUSB'}): ${res.deviceLabel}`);
      } else {
        showToast(res.error || 'Gagal menghubungkan printer USB.', 'warning');
      }
    });

    document.getElementById('btnPrinterTestPrint')?.addEventListener('click', () => {
      const livePrinterSettings = Object.assign({}, state.settings, readPrinterSettingsFromForm());
      const paperLabel = livePrinterSettings.printerPaperSize === '80mm'
        ? '80MM'
        : livePrinterSettings.printerPaperSize === 'a4'
          ? 'A4'
          : '58MM';
      const testTx = {
        id: 'tx_test_print',
        invoiceNo: `TEST-${paperLabel}-001`,
        timestamp: new Date().toISOString(),
        cashier: document.getElementById('setCashierName')?.value.trim() || livePrinterSettings.cashierName || 'Budi',
        customerName: 'Pelanggan Umum',
        customerType: 'UMUM',
        isResellerApplied: false,
        resellerDiscountTotal: 0,
        lineManualDiscountTotal: 1000,
        orderDiscount: 0,
        taxFee: 0,
        note: 'Test print konfigurasi printer struk termal.',
        subtotal: 38000,
        grandTotal: 37000,
        paymentMethod: 'TUNAI',
        paidAmount: 50000,
        changeAmount: 13000,
        items: [
          {
            name: 'Bolt Cat Tuna Donat 500gr (Repack)',
            qty: 2,
            unitName: 'Pcs',
            finalUnitPrice: 19000,
            subtotal: 38000,
            batchCode: '-',
          },
        ],
      };
      const storeOverride = {
        storeName: document.getElementById('setStoreName')?.value.trim() || livePrinterSettings.storeName,
        storeAddress: document.getElementById('setStoreAddress')?.value.trim() || livePrinterSettings.storeAddress,
      };
      const printRes = Export.printPosReceipt(testTx, Object.assign({}, livePrinterSettings, storeOverride));
      if (printRes?.method === 'escpos') {
        showToast(`Test Print Struk ${paperLabel} dikirim langsung via ESC/POS!`);
      } else if (printRes?.escposDisconnected) {
        showToast('Printer Direct ESC/POS belum terhubung — memakai Dialog Browser untuk Test Print.', 'warning');
      }
    });

    document.getElementById('cloudSyncPill')?.addEventListener('click', () => {
      if (cloudSync.status === 'conflict') {
        switchTab('settings');
      } else if (cloudSync.pendingPush) {
        pushStateToCloud();
      } else if (cloudSync.supported) {
        pullStateFromCloud({ silent: false, checkMetaFirst: false });
      } else {
        switchTab('settings');
      }
    });
    document.getElementById('btnCloudPullNow')?.addEventListener('click', async () => {
      if (cloudSync.pendingPush || cloudSync.status === 'conflict') {
        if (!confirm('Tarik data terbaru dari Cloud D1? Perubahan lokal yang belum tersinkron pada sesi ini akan digantikan oleh data Cloud.')) {
          return;
        }
      }
      cloudSync.pendingPush = false;
      cloudSync.forceNextPush = false;
      await pullStateFromCloud({ silent: false, checkMetaFirst: false });
    });
    document.getElementById('btnCloudPushForce')?.addEventListener('click', async () => {
      if (!cloudSync.supported) {
        showToast('Sinkronisasi Cloud tidak aktif di lingkungan lokal file://.', 'warning');
        return;
      }
      if (!confirm('Simpan & timpa database Cloud D1 dengan seluruh data di perangkat ini sekarang?')) {
        return;
      }
      cloudSync.forceNextPush = true;
      cloudSync.pendingPush = true;
      const ok = await pushStateToCloud();
      if (ok) {
        showToast(`Seluruh data lokal tersinkron ke Cloud D1 (Rev #${cloudSync.revision}).`);
      }
    });

    document.getElementById('btnBackupJson').addEventListener('click', () => {
      const payload = Object.assign(
        {
          backupFormat: 'wolu-pos-v2',
          exportedAt: new Date().toISOString(),
          storeName: state.settings?.storeName || 'WOLU WOLU PET STORE',
        },
        state
      );
      Export.exportJson(`backup-wolu-pos-${Store.todayIso()}.json`, payload);
      showToast('File backup lengkap (.json) diunduh.');
    });
    document.getElementById('inputRestoreJson').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsedRaw = JSON.parse(reader.result);
          const candidate = parsedRaw && typeof parsedRaw === 'object' && parsedRaw.state && Array.isArray(parsedRaw.state.products)
            ? parsedRaw.state
            : parsedRaw;
          if (!candidate || !Array.isArray(candidate.products)) {
            throw new Error('Format JSON tidak valid (daftar produk tidak ditemukan).');
          }
          if (!confirm(`Pulihkan ${candidate.products.length} item dan seluruh data dari "${file.name}"? Data saat ini (termasuk di Cloud D1 bila aktif) akan diperbarui.`)) {
            return;
          }
          state = Store.normalizeLoadedState(candidate);
          delete state._migratedNow;
          posCart = [];
          activeProductId = null;
          selectedProductIds.clear();
          selectedSupplierIds.clear();
          persist({ forceCloud: true, immediate: true });
          plannerInitialized = false;
          renderActiveTab();
          showToast(`Data berhasil dipulihkan (${state.products.length} item) & disinkronkan!`);
        } catch (err) {
          showToast('Gagal membaca file backup: ' + err.message, 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });
    document.getElementById('btnResetDemoData').addEventListener('click', () => {
      if (confirm('Muat ulang data contoh WOLU WOLU POS? Data sekarang akan diganti.')) {
        state = Store.createInitialState();
        posCart = [];
        activeProductId = null;
        selectedProductIds.clear();
        selectedSupplierIds.clear();
        persist({ forceCloud: true, immediate: true });
        plannerInitialized = false;
        renderActiveTab();
        showToast('Data contoh WOLU WOLU POS berhasil dimuat.');
      }
    });
    document.getElementById('btnClearAllData').addEventListener('click', () => {
      if (confirm('PERINGATAN: Kosongkan semua item, batch, transaksi, pembelian, dan riwayat?')) {
        state = {
          settings: state.settings,
          suppliers: [],
          customers: [{ id: 'cust_umum', name: 'Pelanggan Umum', customerType: 'UMUM', shopName: '', shopAddress: '', phone: '', pointsBalance: 0 }],
          cashiers: Array.isArray(state.cashiers) && state.cashiers.length ? state.cashiers : Store.createDemoCashiers(state.settings),
          attendanceLogs: [],
          activeCashierSession: null,
          activeCashierSessions: [],
          units: getMasterUnits(),
          products: [],
          productBatches: [],
          repackRecords: [],
          transactions: [],
          heldTransactions: [],
          shifts: [],
          shiftHandovers: [],
          expenses: [],
          expenseCategories: (Store.DEFAULT_EXPENSE_CATEGORIES || []).slice(),
          purchases: [],
          supplierPrices: [],
          opnameDraft: { date: Store.todayIso(), officer: state.settings.defaultOfficer || '', note: '', items: {} },
          opnameHistory: [],
          purchaseOrders: [],
          poShortageLogs: [],
          movements: [],
        };
        posCart = [];
        activeProductId = null;
        selectedProductIds.clear();
        selectedSupplierIds.clear();
        persist({ forceCloud: true, immediate: true });
        plannerInitialized = false;
        renderActiveTab();
        showToast('Semua data operasional dikosongkan.');
      }
    });

    // Master Satuan Events
    const btnAddMasterUnit = document.getElementById('btnAddMasterUnit');
    if (btnAddMasterUnit) {
      btnAddMasterUnit.addEventListener('click', () => openUnitModal(null, { kind: 'settings' }));
    }
    const masterUnitSearchEl = document.getElementById('masterUnitSearch');
    if (masterUnitSearchEl) {
      masterUnitSearchEl.addEventListener('input', renderMasterUnits);
    }
    const masterUnitsTbody = document.getElementById('masterUnitsTableBody');
    if (masterUnitsTbody) {
      masterUnitsTbody.addEventListener('click', (e) => {
        const editBtn = e.target.closest('.btn-edit-master-unit');
        if (editBtn) {
          openUnitModal(editBtn.dataset.id, { kind: 'settings' });
          return;
        }
        const delBtn = e.target.closest('.btn-del-master-unit');
        if (delBtn) {
          const uObj = getMasterUnits().find((u) => u.id === delBtn.dataset.id);
          if (!uObj) return;
          const used = countProductsUsingUnit(uObj.name);
          if (used > 0) {
            showToast(`Satuan "${uObj.name}" masih dipakai oleh ${used} item aktif sehingga tidak dapat dihapus.`, 'error');
            return;
          }
          if (!confirm(`Hapus satuan "${uObj.name}" dari Master Satuan?`)) return;
          const res = deleteMasterUnitRecord(uObj.id);
          if (!res.ok) {
            showToast(res.error, 'error');
            return;
          }
          persist();
          syncMasterUnitDatalist();
          refreshProductModalUnitControls();
          renderMasterUnits();
          showToast(`Satuan "${res.removed.name}" dihapus dari Master Satuan.`);
        }
      });
    }

    const unitForm = document.getElementById('unitForm');
    if (unitForm) {
      unitForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const unitId = document.getElementById('unitId').value.trim();
        const name = document.getElementById('unitNameInput').value.trim();
        const note = document.getElementById('unitNoteInput').value.trim();
        const res = saveMasterUnitRecord({ id: unitId, name, note });
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }

        const savedName = res.unit.name;
        const ctx = unitModalContext || { kind: 'settings' };
        persist();
        syncMasterUnitDatalist();
        closeModal('unitModal');

        const prodModalEl = document.getElementById('productModal');
        const isProdModalOpen = Boolean(prodModalEl && !prodModalEl.hidden);
        if (isProdModalOpen) {
          if (!res.isEdit && ctx.kind === 'prodBase') {
            refreshProductModalUnitControls({ overrideBaseUnit: savedName });
          } else if (!res.isEdit && ctx.kind === 'prodGridRow' && typeof ctx.rowIndex === 'number') {
            refreshProductModalUnitControls({ overrideRowIndex: ctx.rowIndex, overrideRowUnit: savedName });
          } else if (!res.isEdit && ctx.kind === 'prodGridNewRow') {
            refreshProductModalUnitControls();
            appendProductUnitConversionRow(savedName);
          } else {
            refreshProductModalUnitControls({ oldName: res.oldName, newName: savedName });
          }
        }

        if (activeTab === 'planner') syncPlannerManualUnitSelect();
        renderActiveTab();

        if (res.isEdit) {
          const extra = res.updatedItemsCount > 0 ? ` (${res.updatedItemsCount} item disinkronkan)` : '';
          showToast(`Satuan "${savedName}" diperbarui${extra}.`);
        } else {
          showToast(`Satuan "${savedName}" ditambahkan ke Master Satuan.`);
        }
        unitModalContext = null;
      });
    }

    // Laporan Keuangan & Pencatatan Pengeluaran Operasional
    document.getElementById('finPeriodBar')?.addEventListener('click', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-fin-period') : null;
      if (!btn || !btn.dataset?.finPeriod) return;
      financePeriodMode = btn.dataset.finPeriod;
      if (financePeriodMode === 'CUSTOM') {
        const fromEl = document.getElementById('finDateFrom');
        const toEl = document.getElementById('finDateTo');
        if (fromEl?.value) financeDateFrom = fromEl.value;
        if (toEl?.value) financeDateTo = toEl.value;
      }
      renderFinance();
    });

    const handleCustomFinanceDateChange = () => {
      financePeriodMode = 'CUSTOM';
      financeDateFrom = document.getElementById('finDateFrom')?.value || '';
      financeDateTo = document.getElementById('finDateTo')?.value || '';
      renderFinance();
    };
    document.getElementById('finDateFrom')?.addEventListener('change', handleCustomFinanceDateChange);
    document.getElementById('finDateTo')?.addEventListener('change', handleCustomFinanceDateChange);
    document.getElementById('finExpenseCategoryFilter')?.addEventListener('change', (e) => {
      financeCategoryFilter = e.target.value || 'ALL';
      renderFinance();
    });

    document.getElementById('btnAddExpense')?.addEventListener('click', () => openExpenseModal(null));
    document.getElementById('expenseFundingSelect')?.addEventListener('change', updateExpenseShiftNotice);
    document.getElementById('btnToggleAddExpenseCat')?.addEventListener('click', () => {
      const row = document.getElementById('expenseNewCatRow');
      const inp = document.getElementById('expenseNewCatInput');
      if (!row) return;
      row.hidden = !row.hidden;
      if (!row.hidden && inp) inp.focus();
    });
    document.getElementById('btnSaveExpenseCat')?.addEventListener('click', () => {
      const inp = document.getElementById('expenseNewCatInput');
      const rawName = String(inp?.value || '').trim();
      if (!rawName) {
        showToast('Masukkan nama kategori beban terlebih dahulu.', 'warning');
        return;
      }
      const cats = getExpenseCategoriesList();
      const existingMatch = cats.find((c) => c.toLowerCase() === rawName.toLowerCase());
      const finalName = existingMatch || rawName;
      if (!existingMatch) {
        cats.push(finalName);
        state.expenseCategories = cats;
        persist();
      }
      populateExpenseCategoryControls(finalName);
      const row = document.getElementById('expenseNewCatRow');
      if (row) row.hidden = true;
      if (inp) inp.value = '';
      showToast(`Kategori beban "${finalName}" ditambahkan.`);
    });

    document.getElementById('expenseForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const editId = document.getElementById('expenseId')?.value.trim() || '';
      if (editId && !isAdminOrOwnerRole()) {
        showToast('Edit pengeluaran hanya diizinkan pada mode Admin atau Owner.', 'warning');
        return;
      }
      const dateVal = document.getElementById('expenseDateInput')?.value || Store.todayIso();
      const categoryVal = String(document.getElementById('expenseCategorySelect')?.value || '').trim() || 'Lain-lain';
      const fundingVal = document.getElementById('expenseFundingSelect')?.value === 'POS_DRAWER' ? 'POS_DRAWER' : 'STORE_OWNER';
      const noteVal = document.getElementById('expenseNoteInput')?.value.trim() || '';
      const amountVal = Planner.roundCurrency(Math.max(0, parseRupiah(document.getElementById('expenseAmountInput')?.value || 0)));
      if (amountVal <= 0) {
        showToast('Nominal pengeluaran harus lebih dari Rp 0,00.', 'warning');
        return;
      }

      state.expenses = state.expenses || [];
      const cats = getExpenseCategoriesList();
      if (!cats.some((c) => c.toLowerCase() === categoryVal.toLowerCase())) {
        cats.push(categoryVal);
        state.expenseCategories = cats;
      }

      const actorName = getActiveCashierName();
      const nowIso = new Date().toISOString();
      const activeShift = getActiveShift();
      const affectedShiftIds = new Set();

      if (editId) {
        const idx = state.expenses.findIndex((x) => x.id === editId);
        if (idx === -1) return;
        const prev = state.expenses[idx];
        if (prev.shiftId) affectedShiftIds.add(prev.shiftId);

        let nextShiftId = '';
        let nextShiftNo = '';
        if (fundingVal === 'POS_DRAWER') {
          if (prev.fundingSource === 'POS_DRAWER' && prev.shiftId) {
            nextShiftId = prev.shiftId;
            nextShiftNo = prev.shiftNo || '';
          } else if (activeShift) {
            nextShiftId = activeShift.id;
            nextShiftNo = activeShift.shiftNo || '';
          }
          if (nextShiftId) affectedShiftIds.add(nextShiftId);
        }

        state.expenses[idx] = Object.assign({}, prev, {
          date: dateVal,
          category: categoryVal,
          note: noteVal,
          amount: amountVal,
          fundingSource: fundingVal,
          shiftId: nextShiftId,
          shiftNo: nextShiftNo,
          updatedBy: actorName,
          updatedAt: nowIso,
        });
        affectedShiftIds.forEach((sid) => recomputeClosedShiftCash(sid));
        persist();
        closeModal('expenseModal');
        renderActiveTab();
        showToast(`Pengeluaran ${categoryVal} (${formatRupiah(amountVal)}) diperbarui.`);
      } else {
        const linkedShift = fundingVal === 'POS_DRAWER' ? activeShift : null;
        if (linkedShift) affectedShiftIds.add(linkedShift.id);
        const rec = {
          id: Store.uid('exp'),
          date: dateVal,
          category: categoryVal,
          note: noteVal,
          amount: amountVal,
          fundingSource: fundingVal,
          shiftId: linkedShift ? linkedShift.id : '',
          shiftNo: linkedShift ? (linkedShift.shiftNo || '') : '',
          createdBy: actorName,
          createdAt: nowIso,
          updatedBy: '',
          updatedAt: null,
        };
        state.expenses.push(rec);
        affectedShiftIds.forEach((sid) => recomputeClosedShiftCash(sid));
        persist();
        closeModal('expenseModal');
        renderActiveTab();
        if (linkedShift) {
          showToast(`Pengeluaran ${formatRupiah(amountVal)} dicatat & memotong estimasi kas shift ${linkedShift.shiftNo || linkedShift.cashierName}.`);
        } else {
          showToast(`Pengeluaran ${categoryVal} (${formatRupiah(amountVal)}) berhasil dicatat.`);
        }
      }
    });

    document.getElementById('expenseTableBody')?.addEventListener('click', (e) => {
      const editBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-edit-expense') : null;
      if (editBtn) {
        if (!isAdminOrOwnerRole()) {
          showToast('Edit pengeluaran hanya diizinkan pada mode Admin atau Owner.', 'warning');
          return;
        }
        openExpenseModal(editBtn.dataset.id);
        return;
      }
      const delBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-del-expense') : null;
      if (delBtn) {
        if (!isAdminOrOwnerRole()) {
          showToast('Hapus pengeluaran hanya diizinkan pada mode Admin atau Owner.', 'warning');
          return;
        }
        const ex = (state.expenses || []).find((x) => x.id === delBtn.dataset.id);
        if (!ex) return;
        if (!confirm(`Hapus catatan pengeluaran "${ex.category}" sebesar ${formatRupiah(ex.amount)}?`)) return;
        state.expenses = (state.expenses || []).filter((x) => x.id !== ex.id);
        if (ex.shiftId) recomputeClosedShiftCash(ex.shiftId);
        persist();
        renderActiveTab();
      } else {
        showToast(`Pengeluaran ${ex.category} (${formatRupiah(ex.amount)}) dihapus.`);
      }
    });

    // ==================== DAFTAR PIUTANG & PELUNASAN MULTI-METODE ====================
    document.getElementById('btnTopReceivables')?.addEventListener('click', () => {
      switchTab('receivables');
    });
    document.getElementById('posPaymentMethod')?.addEventListener('change', () => {
      syncPosPaymentModeUi();
    });
    document.getElementById('posTempoDaysInput')?.addEventListener('input', (e) => {
      const days = Math.max(0, Math.round(Number(e.target.value) || 0));
      const dueEl = document.getElementById('posTempoDueDateInput');
      if (dueEl) dueEl.value = shiftIsoDateDays(Store.todayIso(), days);
    });
    document.getElementById('posTempoDueDateInput')?.addEventListener('change', (e) => {
      const dueVal = String(e.target.value || '').trim();
      const daysEl = document.getElementById('posTempoDaysInput');
      if (!dueVal || !daysEl) return;
      const diff = Planner.daysBetweenToday(dueVal);
      if (diff !== null) daysEl.value = String(Math.max(0, diff));
    });
    const tempoDpEl = document.getElementById('posTempoDpInput');
    if (tempoDpEl) {
      tempoDpEl.addEventListener('input', () => {
        const caretBefore = tempoDpEl.selectionStart;
        const { formatted, caret } = formatLiveRupiahTyping(tempoDpEl.value, caretBefore);
        if (tempoDpEl.value !== formatted) {
          tempoDpEl.value = formatted;
          if (typeof tempoDpEl.setSelectionRange === 'function') {
            tempoDpEl.setSelectionRange(caret, caret);
          }
        }
        syncPosPaymentModeUi();
      });
    }

    document.getElementById('receivablesSearch')?.addEventListener('input', renderReceivables);
    document.getElementById('recStatusFilterBar')?.addEventListener('click', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-rec-filter') : null;
      if (!btn || !btn.dataset?.recFilter) return;
      receivablesStatusFilter = btn.dataset.recFilter;
      renderReceivables();
    });
    document.getElementById('receivablesOverdueAlert')?.addEventListener('click', (e) => {
      const filterBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-rec-show-overdue') : null;
      if (filterBtn) {
        receivablesStatusFilter = 'OVERDUE';
        renderReceivables();
      }
    });
    document.getElementById('receivablesTableBody')?.addEventListener('click', (e) => {
      const payBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-rec-pay') : null;
      if (payBtn) {
        openReceivablePayModal(payBtn.dataset.id);
        return;
      }
      const waBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-rec-wa') : null;
      if (waBtn) {
        sendReceivableWaReminder(waBtn.dataset.id);
        return;
      }
      const printBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-rec-print') : null;
      if (printBtn) {
        const tx = (state.transactions || []).find((x) => x.id === printBtn.dataset.id);
        if (tx) Export.printReceipt(tx, state.settings);
      }
    });

    const recPayList = document.getElementById('recPayMethodList');
    if (recPayList) {
      recPayList.addEventListener('change', (e) => {
        const cb = typeof e.target?.closest === 'function' ? e.target.closest('.rec-pay-check') : null;
        if (!cb) return;
        syncReceivablePayMethodRowStates({ changedMethod: cb.dataset.method, justChecked: cb.checked });
      });
      recPayList.addEventListener('input', (e) => {
        const inp = typeof e.target?.closest === 'function' ? e.target.closest('.rec-pay-amount') : null;
        if (!inp) return;
        const caretBefore = inp.selectionStart;
        const { formatted, caret } = formatLiveRupiahTyping(inp.value, caretBefore);
        if (inp.value !== formatted) {
          inp.value = formatted;
          if (typeof inp.setSelectionRange === 'function') {
            inp.setSelectionRange(caret, caret);
          }
        }
        updateReceivablePayLiveSummary();
      });
      recPayList.addEventListener('click', (e) => {
        const pasBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-rec-fill-rem') : null;
        if (!pasBtn) return;
        fillRemainingIntoReceivableMethod(pasBtn.dataset.method);
      });
    }
    document.getElementById('receivablePayForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitReceivablePayment();
    });

    // Daftar Kasir & Absensi Otomatis Events
    const setProfilePopoverOpen = (open) => {
      const pop = document.getElementById('topbarProfilePopover');
      const btn = document.getElementById('onlineStatusPill');
      if (pop) pop.hidden = !open;
      if (btn && typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
    };
    document.getElementById('onlineStatusPill')?.addEventListener('click', (e) => {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      const pop = document.getElementById('topbarProfilePopover');
      setProfilePopoverOpen(pop ? Boolean(pop.hidden) : false);
    });
    document.getElementById('topbarProfilePopover')?.addEventListener('click', (e) => {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    });
    document.getElementById('btnPopoverSwitchCashier')?.addEventListener('click', () => {
      setProfilePopoverOpen(false);
      openCashierLoginModal();
    });
    document.getElementById('btnPopoverLogout')?.addEventListener('click', () => {
      setProfilePopoverOpen(false);
      openCashierLogoutModal();
    });
    document.addEventListener('click', (e) => {
      const anchor = document.getElementById('topbarProfileAnchor');
      const pop = document.getElementById('topbarProfilePopover');
      if (!pop || pop.hidden) return;
      if (anchor && typeof anchor.contains === 'function' && anchor.contains(e.target)) return;
      setProfilePopoverOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setProfilePopoverOpen(false);
    });
    document.getElementById('btnCashierAuthAction')?.addEventListener('click', () => {
      const sessions = getActiveCashierSessions();
      if (sessions.length) openCashierLogoutModal();
      else openCashierLoginModal();
    });
    document.getElementById('btnOutgoingCashierLogout')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      openCashierLogoutModal({
        cashierId: btn?.dataset?.cashierId || '',
        cashierName: btn?.dataset?.cashierName || '',
      });
    });
    document.getElementById('topbarHandoverPill')?.addEventListener('click', (e) => {
      const shiftId = e.currentTarget?.dataset?.shiftId || '';
      if (shiftId) openCloseShiftModal(shiftId);
    });
    document.getElementById('btnPosOperShift')?.addEventListener('click', () => openOperShiftModal());
    document.getElementById('btnCashierPanelOperShift')?.addEventListener('click', () => openOperShiftModal());
    document.getElementById('handoverSearch')?.addEventListener('input', renderShiftHandoversTable);
    document.getElementById('operIncomingCashierSelect')?.addEventListener('change', () => updateOperShiftPreview(new Date()));
    document.getElementById('operIncomingShiftSelect')?.addEventListener('change', () => updateOperShiftPreview(new Date()));
    document.getElementById('operHoldActiveCartCheck')?.addEventListener('change', () => updateOperShiftPreview(new Date()));
    document.getElementById('btnOperReturnToCart')?.addEventListener('click', () => {
      closeModal('operShiftModal');
      switchTab('pos');
      showToast('Silakan selesaikan pembayaran transaksi aktif terlebih dahulu sebelum Oper Shift.');
    });
    const depositEl = document.getElementById('operDepositAmountInput');
    if (depositEl) {
      depositEl.addEventListener('input', () => {
        const caretBefore = depositEl.selectionStart;
        const { formatted, caret } = formatLiveRupiahTyping(depositEl.value, caretBefore);
        if (depositEl.value !== formatted) {
          depositEl.value = formatted;
          if (typeof depositEl.setSelectionRange === 'function') {
            depositEl.setSelectionRange(caret, caret);
          }
        }
        updateOperHandoverVarianceNotice();
      });
    }
    document.getElementById('operShiftForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitOperShift();
    });

    document.getElementById('shiftCashierSelect')?.addEventListener('change', (e) => {
      const val = e.target.value;
      const nameIn = document.getElementById('shiftCashierName');
      const shiftSel = document.getElementById('openShiftTypeSelect');
      if (val && val !== '__CUSTOM__') {
        const c = findCashierByIdOrName({ cashierId: val });
        if (c) {
          if (nameIn) nameIn.value = c.nama;
          if (shiftSel) shiftSel.value = Store.detectShiftByTime(new Date(), c.shift_default);
          updateOpenShiftAttendancePreview(new Date());
        }
      } else if (nameIn) {
        focusNoScroll(nameIn);
      }
    });
    document.getElementById('openShiftTypeSelect')?.addEventListener('change', () => {
      updateOpenShiftAttendancePreview(new Date());
    });

    document.getElementById('cashierSubTabs')?.addEventListener('click', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-cust-tab') : null;
      if (!btn || !btn.dataset?.cashierView) return;
      cashierSubView = btn.dataset.cashierView;
      renderCashiersTab();
    });
    document.getElementById('btnAddCashier')?.addEventListener('click', () => openCashierModal(null));
    document.getElementById('btnCashierPanelLogin')?.addEventListener('click', () => openCashierLoginModal());
    document.getElementById('btnCashierPanelLogout')?.addEventListener('click', () => openCashierLogoutModal());

    ['cashierSearch', 'cashierRoleFilter', 'cashierJabatanFilter', 'cashierStatusFilter', 'cashierPermFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', renderCashiersMasterTable);
      if (el.tagName === 'SELECT') el.addEventListener('change', renderCashiersMasterTable);
    });
    document.getElementById('btnResetCashierFilters')?.addEventListener('click', () => {
      const s = document.getElementById('cashierSearch'); if (s) s.value = '';
      const r = document.getElementById('cashierRoleFilter'); if (r) r.value = 'ALL';
      const j = document.getElementById('cashierJabatanFilter'); if (j) j.value = 'ALL';
      const st = document.getElementById('cashierStatusFilter'); if (st) st.value = 'ALL';
      const p = document.getElementById('cashierPermFilter'); if (p) p.value = 'ALL';
      renderCashiersMasterTable();
    });

    ['rjabMatrixSearch', 'rjabMatrixRoleFilter', 'rjabMatrixModuleFilter', 'rjabMatrixPermFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', renderRjabMatrixTable);
      if (el.tagName === 'SELECT') el.addEventListener('change', renderRjabMatrixTable);
    });
    document.getElementById('btnResetRjabMatrixFilter')?.addEventListener('click', () => {
      const s = document.getElementById('rjabMatrixSearch'); if (s) s.value = '';
      const r = document.getElementById('rjabMatrixRoleFilter'); if (r) r.value = 'ALL';
      const m = document.getElementById('rjabMatrixModuleFilter'); if (m) m.value = 'ALL';
      const p = document.getElementById('rjabMatrixPermFilter'); if (p) p.value = 'ALL';
      renderRjabMatrixTable();
    });
    document.getElementById('rjabEnforceAccessCheck')?.addEventListener('change', (e) => {
      if (!hasPermission('sys_settings_rjab') && getActiveUserRole() !== 'owner') {
        e.target.checked = true;
        showToast('Pengaturan RJAB hanya dapat diubah oleh Owner.', 'warning');
        return;
      }
      state.rjabSettings = Store.normalizeRjabSettings(state.rjabSettings);
      state.rjabSettings.enforceRoleAccess = Boolean(e.target.checked);
      state.rjabSettings.updatedAt = new Date().toISOString();
      state.rjabSettings.updatedBy = getActiveUserActor().name;
      recordAuditLog({
        module: 'RJAB',
        action: 'RJAB_ENFORCE_TOGGLE',
        refNo: 'RJAB',
        summary: `Proteksi Akses RJAB ${state.rjabSettings.enforceRoleAccess ? 'diaktifkan' : 'dinonaktifkan'}.`,
      });
      persist();
      renderGlobalBadges(getEnrichedProducts());
      renderRjabMatrixTable();
      showToast(`Proteksi akses RJAB ${state.rjabSettings.enforceRoleAccess ? 'diaktifkan' : 'dinonaktifkan'}.`);
    });
    document.getElementById('btnResetRjabDefaults')?.addEventListener('click', () => {
      if (!hasPermission('sys_settings_rjab')) {
        showToast('Pengaturan RJAB khusus Owner.', 'warning');
        return;
      }
      if (!confirm('Kembalikan matriks hak akses Owner, Admin, dan Kasir ke pengaturan standar?')) return;
      state.rjabSettings = Store.normalizeRjabSettings(null);
      state.rjabSettings.updatedAt = new Date().toISOString();
      state.rjabSettings.updatedBy = getActiveUserActor().name;
      recordAuditLog({
        module: 'RJAB',
        action: 'RJAB_MATRIX_RESET',
        refNo: 'RJAB',
        summary: 'Matriks hak akses RJAB dikembalikan ke pengaturan standar.',
      });
      persist();
      renderGlobalBadges(getEnrichedProducts());
      renderRjabMatrixTable();
      renderCashiersMasterTable();
      showToast('Matriks RJAB dikembalikan ke default.');
    });
    document.getElementById('rjabMatrixTableBody')?.addEventListener('change', (e) => {
      const cb = e.target.closest('.rjab-matrix-perm-check');
      if (!cb) return;
      if (!hasPermission('sys_settings_rjab')) {
        cb.checked = !cb.checked;
        showToast('Perubahan Matriks RJAB hanya diizinkan untuk Owner.', 'warning');
        return;
      }
      const roleKey = cb.dataset.roleKey;
      const permKey = cb.dataset.permKey;
      if (!roleKey || !permKey) return;
      if (roleKey === 'owner' && permKey === 'sys_settings_rjab') {
        cb.checked = true;
        showToast('Owner harus selalu memiliki akses Manajemen RJAB.', 'warning');
        return;
      }
      state.rjabSettings = Store.normalizeRjabSettings(state.rjabSettings);
      state.rjabSettings.rolePermissions[roleKey][permKey] = Boolean(cb.checked);
      state.rjabSettings.updatedAt = new Date().toISOString();
      state.rjabSettings.updatedBy = getActiveUserActor().name;
      const permMeta = getPermissionMeta(permKey);
      recordAuditLog({
        module: 'RJAB',
        action: 'RJAB_MATRIX_UPDATE',
        refNo: `${roleKey.toUpperCase()}:${permKey}`,
        summary: `Ubah izin RJAB "${permMeta.label}" untuk ${Store.fromAppRole(roleKey)} → ${cb.checked ? 'Diizinkan' : 'Dibatasi'}`,
      });
      persist();
      renderGlobalBadges(getEnrichedProducts());
      renderRjabMatrixTable();
      renderCashiersMasterTable();
    });

    ['opnameHistSearch', 'opnameHistStatusFilter', 'opnameHistDateFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', renderOpnameHistoryList);
      if (el.tagName === 'SELECT' || id === 'opnameHistDateFilter') el.addEventListener('change', renderOpnameHistoryList);
    });
    document.getElementById('btnResetOpnameHistFilters')?.addEventListener('click', () => {
      const s = document.getElementById('opnameHistSearch'); if (s) s.value = '';
      const st = document.getElementById('opnameHistStatusFilter'); if (st) st.value = 'ALL';
      const dt = document.getElementById('opnameHistDateFilter'); if (dt) dt.value = '';
      renderOpnameHistoryList();
    });

    ['stockMoveSearch', 'stockMoveTypeFilter', 'stockMoveDateFrom', 'stockMoveDateTo'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', renderStockMovementsLog);
      if (el.tagName === 'SELECT' || el.type === 'date') el.addEventListener('change', renderStockMovementsLog);
    });
    document.getElementById('btnResetStockMoveFilters')?.addEventListener('click', () => {
      const s = document.getElementById('stockMoveSearch'); if (s) s.value = '';
      const tp = document.getElementById('stockMoveTypeFilter'); if (tp) tp.value = 'ALL';
      const df = document.getElementById('stockMoveDateFrom'); if (df) df.value = '';
      const dt = document.getElementById('stockMoveDateTo'); if (dt) dt.value = '';
      renderStockMovementsLog();
    });

    ['auditSearchInput', 'auditRoleFilter', 'auditModuleFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', renderAuditLogsTable);
      if (el.tagName === 'SELECT') el.addEventListener('change', renderAuditLogsTable);
    });
    document.getElementById('btnResetAuditFilters')?.addEventListener('click', () => {
      const s = document.getElementById('auditSearchInput'); if (s) s.value = '';
      const r = document.getElementById('auditRoleFilter'); if (r) r.value = 'ALL';
      const m = document.getElementById('auditModuleFilter'); if (m) m.value = 'ALL';
      renderAuditLogsTable();
    });

    document.getElementById('cashierCustomPermToggle')?.addEventListener('change', (e) => {
      const box = document.getElementById('cashierCustomPermBox');
      if (box) box.hidden = !e.target.checked;
    });
    document.getElementById('cashierRoleInput')?.addEventListener('change', (e) => {
      const roleVal = Store.normalizeCashierRole(e.target.value);
      const shiftVal = Store.normalizeShiftType(document.getElementById('cashierShiftDefaultInput')?.value);
      const jabEl = document.getElementById('cashierJabatanInput');
      if (jabEl && (!jabEl.value.trim() || ['Kasir', 'Kasir Shift 1', 'Kasir Shift 2', 'Admin Operasional', 'Owner Toko'].includes(jabEl.value.trim()))) {
        jabEl.value = Store.getDefaultJabatanByRole(roleVal, shiftVal);
      }
      const toggleEl = document.getElementById('cashierCustomPermToggle');
      if (toggleEl && !toggleEl.checked) {
        renderCashierCustomPermBox(roleVal, false, {});
      }
    });

    ['attendanceSearch', 'attendanceDateQuick', 'attendanceDateFilter', 'attendanceCashierFilter', 'attendanceInStatusFilter', 'attendanceOutStatusFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', renderAttendanceLogsTable);
      if (el.tagName === 'SELECT' || id === 'attendanceDateFilter') {
        el.addEventListener('change', renderAttendanceLogsTable);
      }
    });
    document.getElementById('btnExportAttendanceCsv')?.addEventListener('click', exportAttendanceLogsCsv);

    document.getElementById('cashierForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!hasPermission('sys_settings_rjab')) {
        showToast('Pengelolaan akun pengguna & RJAB khusus Owner.', 'warning');
        return;
      }
      const origId = document.getElementById('cashierEditOriginalId')?.value.trim() || '';
      const newId = document.getElementById('cashierIdInput')?.value.trim() || '';
      const nama = document.getElementById('cashierNameInput')?.value.trim() || '';
      const rawUsername = document.getElementById('cashierUsernameInput')?.value.trim() || '';
      const username = Store.sanitizeUsername(rawUsername, nama || newId);
      const no_hp = document.getElementById('cashierPhoneInput')?.value.trim() || '';
      const role = Store.normalizeCashierRole(document.getElementById('cashierRoleInput')?.value);
      const shift_default = Store.normalizeShiftType(document.getElementById('cashierShiftDefaultInput')?.value);
      const rawJabatan = document.getElementById('cashierJabatanInput')?.value.trim() || '';
      const jabatan = rawJabatan || Store.getDefaultJabatanByRole(role, shift_default);
      const status = document.getElementById('cashierStatusInput')?.value === 'Nonaktif' ? 'Nonaktif' : 'Aktif';
      const pin_or_password = document.getElementById('cashierPinInput')?.value.trim() || '';
      const useCustomPermissions = Boolean(document.getElementById('cashierCustomPermToggle')?.checked);
      const customPermissions = {};
      if (useCustomPermissions) {
        const checks = document.querySelectorAll('#cashierCustomPermBox .cashier-custom-perm-check');
        checks.forEach((cb) => {
          if (cb.dataset?.permKey) {
            customPermissions[cb.dataset.permKey] = Boolean(cb.checked);
          }
        });
      }

      if (!newId || !nama || !pin_or_password) {
        showToast('ID Akun, Nama, dan PIN/Password wajib diisi!', 'error');
        return;
      }

      state.cashiers = state.cashiers || [];
      const dupId = state.cashiers.find(
        (c) => c && c.id.toLowerCase() === newId.toLowerCase() && c.id !== origId
      );
      if (dupId) {
        showToast(`ID Akun "${newId}" sudah dipakai oleh ${dupId.nama}. Gunakan kode lain.`, 'error');
        return;
      }
      const dupUser = state.cashiers.find(
        (c) => c && String(c.username || '').toLowerCase() === username && c.id !== origId
      );
      if (dupUser) {
        showToast(`Username "@${username}" sudah digunakan oleh ${dupUser.nama}. Gunakan username lain.`, 'error');
        return;
      }

      const nowIso = new Date().toISOString();
      if (origId) {
        const idx = state.cashiers.findIndex((c) => c && c.id === origId);
        if (idx !== -1) {
          state.cashiers[idx] = Store.normalizeCashierRecord(
            Object.assign({}, state.cashiers[idx], {
              id: newId,
              username,
              nama,
              jabatan,
              no_hp,
              role,
              shift_default,
              pin_or_password,
              status,
              useCustomPermissions,
              customPermissions,
              updatedAt: nowIso,
            }),
            idx
          );
          getActiveCashierSessions().forEach((s) => {
            if (s.cashierId === origId) {
              s.cashierId = newId;
              s.username = username;
              s.cashierName = nama;
              s.jabatan = jabatan;
              s.role = role;
            }
          });
          syncPrimaryActiveSession();
          recordAuditLog({
            module: 'RJAB',
            action: 'RJAB_ACCOUNT_SAVE',
            refNo: newId,
            summary: `Perbarui akun "${nama}" (@${username}) • Role: ${role} • Jabatan: ${jabatan} • Status: ${status}${useCustomPermissions ? ' [Izin Kustom]' : ''}`,
          });
          showToast(`Data akun "${nama}" (${role}) diperbarui.`);
        }
      } else {
        const created = Store.normalizeCashierRecord(
          {
            id: newId,
            username,
            nama,
            jabatan,
            no_hp,
            role,
            shift_default,
            pin_or_password,
            status,
            useCustomPermissions,
            customPermissions,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          state.cashiers.length
        );
        state.cashiers.push(created);
        recordAuditLog({
          module: 'RJAB',
          action: 'RJAB_ACCOUNT_SAVE',
          refNo: newId,
          summary: `Tambah akun baru "${nama}" (@${username}) • Role: ${role} • Jabatan: ${jabatan}`,
        });
        showToast(`Akun "${nama}" (${role} • @${username}) ditambahkan.`);
      }
      persist();
      closeModal('cashierModal');
      renderGlobalBadges(getEnrichedProducts());
      renderActiveTab();
    });

    document.getElementById('cashiersTableBody')?.addEventListener('click', (e) => {
      const loginBtn = e.target.closest('.btn-cashier-login');
      if (loginBtn) {
        openCashierLoginModal({ cashierId: loginBtn.dataset.id });
        return;
      }
      const editBtn = e.target.closest('.btn-edit-cashier');
      if (editBtn) {
        if (!hasPermission('sys_settings_rjab')) {
          showToast('Edit akun & hak akses khusus Owner.', 'warning');
          return;
        }
        openCashierModal(editBtn.dataset.id);
        return;
      }
      const toggleBtn = e.target.closest('.btn-toggle-cashier-status');
      if (toggleBtn) {
        if (!hasPermission('sys_settings_rjab')) {
          showToast('Ubah status akun khusus Owner.', 'warning');
          return;
        }
        const c = findCashierByIdOrName({ cashierId: toggleBtn.dataset.id });
        if (!c) return;
        c.status = c.status === 'Aktif' ? 'Nonaktif' : 'Aktif';
        c.updatedAt = new Date().toISOString();
        recordAuditLog({
          module: 'RJAB',
          action: 'RJAB_ACCOUNT_STATUS',
          refNo: c.id,
          summary: `Ubah status akun "${c.nama}" (${c.role}) → ${c.status}`,
        });
        persist();
        renderActiveTab();
        showToast(`Status akun "${c.nama}" diubah menjadi ${c.status}.`);
        return;
      }
      const delBtn = e.target.closest('.btn-del-cashier');
      if (delBtn) {
        if (!hasPermission('sys_settings_rjab')) {
          showToast('Hapus akun khusus Owner.', 'warning');
          return;
        }
        const c = findCashierByIdOrName({ cashierId: delBtn.dataset.id });
        if (!c) return;
        if (!confirm(`Hapus akun "${c.nama}" (${c.id})? Riwayat absensi & audit historis tetap dipertahankan.`)) return;
        state.cashiers = (state.cashiers || []).filter((x) => x && x.id !== c.id);
        state.activeCashierSessions = getActiveCashierSessions().filter((s) => s.cashierId !== c.id);
        if (state.activeCashierSession?.cashierId === c.id) {
          state.activeCashierSession = null;
        }
        syncPrimaryActiveSession(null, { clearAuthSettings: getActiveCashierSessions().length === 0 });
        recordAuditLog({
          module: 'RJAB',
          action: 'RJAB_ACCOUNT_DELETE',
          refNo: c.id,
          summary: `Hapus akun "${c.nama}" (${c.role} • @${c.username || c.id})`,
        });
        persist();
        renderGlobalBadges(getEnrichedProducts());
        renderActiveTab();
        syncAuthGateUi({ focusPin: !isUserAuthenticated() });
        showToast(`Akun "${c.nama}" dihapus.`);
      }
    });

    document.getElementById('btnToggleLoginPin')?.addEventListener('click', () => {
      const pinEl = document.getElementById('loginCashierPinInput');
      if (!pinEl) return;
      setLoginPinVisibility(pinEl.type === 'password');
      focusNoScroll(pinEl);
    });

    document.getElementById('btnSidebarLogout')?.addEventListener('click', () => {
      performDirectLogout();
    });

    document.getElementById('loginUsernameInput')?.addEventListener('input', (e) => {
      setLoginErrorBanner('');
      const q = String(e.target.value || '').trim();
      if (!q) return;
      const matched = findCashierByIdOrName({
        cashierId: q.replace(/^@+/, ''),
        username: q,
        cashierName: q,
      });
      if (matched && matched.status === 'Aktif') {
        const selEl = document.getElementById('loginCashierSelect');
        if (selEl) selEl.value = matched.id;
      }
    });

    document.getElementById('loginCashierSelect')?.addEventListener('change', () => {
      setLoginErrorBanner('');
      const selEl = document.getElementById('loginCashierSelect');
      const unameEl = document.getElementById('loginUsernameInput');
      const c = findCashierByIdOrName({ cashierId: selEl?.value || '' });
      if (unameEl && c) {
        unameEl.value = c.username || c.id || '';
      }
      focusNoScroll(document.getElementById('loginCashierPinInput'));
    });

    document.getElementById('loginCashierPinInput')?.addEventListener('input', () => {
      setLoginErrorBanner('');
    });

    document.getElementById('supervisorAuthForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!pendingSupervisorAuth) {
        closeModal('supervisorAuthModal');
        return;
      }
      const authId = document.getElementById('supAuthAccountSelect')?.value || '';
      const pin = String(document.getElementById('supAuthPinInput')?.value || '').trim();
      const reason = String(document.getElementById('supAuthReasonInput')?.value || '').trim();
      const authorizer = findCashierByIdOrName({ cashierId: authId });
      if (!authorizer || authorizer.status !== 'Aktif') {
        showToast('Pilih akun Admin / Owner yang aktif.', 'error');
        return;
      }
      if (pin !== String(authorizer.pin_or_password || '').trim()) {
        showToast('PIN / Password otorisasi salah!', 'error');
        return;
      }
      const rjab = Store.normalizeRjabSettings(state.rjabSettings);
      const authPerms = Store.resolveUserRjabPermissions(authorizer, rjab);
      if (pendingSupervisorAuth.permKey && !authPerms[pendingSupervisorAuth.permKey]) {
        showToast(`Akun "${authorizer.nama}" tidak memiliki izin untuk aksi ini.`, 'error');
        return;
      }
      const ctx = pendingSupervisorAuth;
      pendingSupervisorAuth = null;
      recordAuditLog({
        module: 'AUTH',
        action: 'SUPERVISOR_OVERRIDE',
        refNo: ctx.permKey || '',
        summary: `Otorisasi "${ctx.actionLabel}" disetujui oleh ${authorizer.nama} (${authorizer.role})${reason ? ` • Alasan: ${reason}` : ''}`,
        authorizedBy: authorizer,
      });
      persist();
      closeModal('supervisorAuthModal');
      showToast(`Otorisasi disetujui oleh ${authorizer.nama} (${authorizer.role}).`);
      if (typeof ctx.onAuthorized === 'function') {
        ctx.onAuthorized(authorizer, reason);
      }
    });

    document.getElementById('cashierLoginForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      setLoginErrorBanner('');
      const rawUsername = String(document.getElementById('loginUsernameInput')?.value || '').trim();
      const selectedId = document.getElementById('loginCashierSelect')?.value || '';
      const pinEl = document.getElementById('loginCashierPinInput');
      const pin = String(pinEl?.value || '');

      let cashier = null;
      if (rawUsername) {
        const cleanHandle = rawUsername.replace(/^@+/, '');
        cashier = findCashierByIdOrName({
          cashierId: cleanHandle,
          username: cleanHandle,
          cashierName: rawUsername,
        });
        if (!cashier) {
          const msg = `Akun "${rawUsername}" tidak ditemukan.`;
          setLoginErrorBanner(msg);
          showToast(msg, 'error');
          focusNoScroll(document.getElementById('loginUsernameInput'));
          return;
        }
      } else {
        cashier = findCashierByIdOrName({ cashierId: selectedId });
      }

      if (!cashier) {
        const msg = 'Pilih atau ketik akun terlebih dahulu.';
        setLoginErrorBanner(msg);
        showToast(msg, 'error');
        focusNoScroll(document.getElementById('loginUsernameInput'));
        return;
      }

      if (!pin.trim()) {
        const msg = 'Masukkan PIN atau kata sandi.';
        setLoginErrorBanner(msg);
        showToast(msg, 'error');
        focusNoScroll(pinEl);
        return;
      }

      const res = performCashierClockIn({
        cashier,
        shiftType: 'AUTO',
        pin,
        nowDate: new Date(),
        note: '',
        confirmEarly: true,
        allowEarlyWithoutConfirm: true,
      });

      if (!res.ok) {
        const msg = res.error || 'Login gagal.';
        setLoginErrorBanner(msg);
        showToast(msg, 'error');
        focusNoScroll(pinEl);
        return;
      }

      setLoginErrorBanner('');
      persist();
      closeAllOverlaysForAuthTransition();
      syncAuthGateUi();
      switchTab('pos');

      const stLabel =
        res.evalIn.status === 'Terlambat'
          ? `Terlambat +${res.evalIn.lateMinutes} menit`
          : res.evalIn.status === 'Masuk Awal'
            ? `Masuk Awal (-${res.evalIn.earlyMinutes} menit)`
            : 'Tepat Waktu';
      showToast(
        `Selamat datang, ${res.session.cashierName} (${res.session.role} • ${res.session.jabatan}) — Masuk ${res.evalIn.localTime} (${stLabel}).`
      );
    });

    document.getElementById('btnLogoutCloseShiftFirst')?.addEventListener('click', (e) => {
      const targetShiftId = e.currentTarget?.dataset?.shiftId || getActiveShift()?.id || '';
      closeModal('cashierLogoutModal');
      if (targetShiftId) {
        openCloseShiftModal(targetShiftId);
      }
    });

    document.getElementById('logoutTargetCashierSelect')?.addEventListener('change', () => updateLogoutAttendancePreview(new Date()));

    document.getElementById('cashierLogoutForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const sess = getSelectedLogoutSession();
      if (!sess) {
        closeModal('cashierLogoutModal');
        return;
      }
      const earlyReason = document.getElementById('logoutEarlyLeaveReasonInput')?.value.trim() || '';
      const note = document.getElementById('logoutNoteInput')?.value.trim() || '';
      const res = performCashierClockOut({
        attendanceLogId: sess.attendanceLogId || '',
        cashierId: sess.cashierId || '',
        cashierName: sess.cashierName,
        shiftId: sess.shiftId || '',
        shiftType: sess.shiftType,
        nowDate: new Date(),
        earlyLeaveReason: earlyReason,
        note,
        logoutSession: true,
      });
      if (!res.ok) {
        updateLogoutAttendancePreview(new Date());
        showToast(res.error || 'Gagal mencatat absen keluar.', 'warning');
        if (res.needsReason) {
          focusNoScroll(document.getElementById('logoutEarlyLeaveReasonInput'));
        }
        return;
      }

      const remainingList = getActiveCashierSessions();
      if (remainingList.length === 0) {
        if (typeof Store.clearEphemeralSession === 'function') Store.clearEphemeralSession();
        if (typeof Store.clearSessionSentinel === 'function') Store.clearSessionSentinel();
        if (typeof Store.clearPosReloadCart === 'function') Store.clearPosReloadCart();
        stopSecuritySessionWatchers();
        securityGuard.pendingLockNotice = null;
        selectedPosHistoryTxId = null;
        posTxEditDraft = null;
        cashierSubView = 'master';
        employeeSubView = 'roster';
        isKaryawanNavExpanded = false;
        isStokNavExpanded = false;
        isOrderNavExpanded = false;
        opnameScopeIds = null;
        selectedRosterCell = null;
        clearPrivateViewsDom();
        closeAllOverlaysForAuthTransition();
        persist();
        resetActiveTabToPosWithoutRender();
      } else {
        closeAllOverlaysForAuthTransition();
        updateSessionSentinelFromState();
        persist();
        renderActiveTab();
      }
      renderGlobalBadges(getEnrichedProducts());
      syncAuthGateUi({ focusPin: remainingList.length === 0 });
      const remainingMsg = remainingList.length
        ? ` • ${remainingList.map((s) => `${s.cashierName} (${s.shiftType})`).join(' & ')} tetap aktif.`
        : ' • Sesi dikembalikan ke tampilan awal website.';
      showToast(
        `Logout ${sess.cashierName} berhasil • Jam Keluar ${res.evalOut.localTime} (${res.evalOut.status})${remainingMsg}`
      );
    });

    // ==================== EVENT BINDINGS: KARYAWAN (ROSTER & PENJADWALAN) ====================
    document.getElementById('employeeSubTabs')?.addEventListener('click', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-cust-tab') : null;
      if (!btn || !btn.dataset?.empView) return;
      employeeSubView = btn.dataset.empView;
      renderEmployeesTab();
    });

    document.getElementById('btnEmpViewMonthly')?.addEventListener('click', () => {
      employeeRosterMode = 'monthly';
      renderEmployeesTab();
    });
    document.getElementById('btnEmpViewWeekly')?.addEventListener('click', () => {
      employeeRosterMode = 'weekly';
      renderEmployeesTab();
    });
    document.getElementById('btnEmpViewDaily')?.addEventListener('click', () => {
      employeeRosterMode = 'daily';
      renderEmployeesTab();
    });
    document.getElementById('btnEmpPrevWeek')?.addEventListener('click', () => {
      if (employeeRosterMode === 'monthly') {
        employeeAnchorDate = Store.addMonthsToIso(employeeAnchorDate || Store.todayIso(), -1);
      } else {
        const stepDays = employeeRosterMode === 'daily' ? -1 : -7;
        employeeAnchorDate = Store.addDaysToIso(employeeAnchorDate || Store.todayIso(), stepDays);
      }
      selectedRosterCell = null;
      renderEmployeesTab();
    });
    document.getElementById('btnEmpThisWeek')?.addEventListener('click', () => {
      employeeAnchorDate = Store.todayIso();
      selectedRosterCell = null;
      renderEmployeesTab();
    });
    document.getElementById('btnEmpNextWeek')?.addEventListener('click', () => {
      if (employeeRosterMode === 'monthly') {
        employeeAnchorDate = Store.addMonthsToIso(employeeAnchorDate || Store.todayIso(), 1);
      } else {
        const stepDays = employeeRosterMode === 'daily' ? 1 : 7;
        employeeAnchorDate = Store.addDaysToIso(employeeAnchorDate || Store.todayIso(), stepDays);
      }
      selectedRosterCell = null;
      renderEmployeesTab();
    });
    document.getElementById('empAnchorMonth')?.addEventListener('change', (e) => {
      if (e.target.value && /^\d{4}-\d{2}$/.test(e.target.value)) {
        employeeAnchorDate = `${e.target.value}-01`;
        selectedRosterCell = null;
        renderEmployeesTab();
      }
    });
    document.getElementById('empAnchorDate')?.addEventListener('change', (e) => {
      if (e.target.value) {
        employeeAnchorDate = e.target.value;
        selectedRosterCell = null;
        renderEmployeesTab();
      }
    });

    ['empRosterSearch', 'empRosterShiftFilter', 'empRosterRoleFilter', 'empRosterStatusFilter'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', renderEmployeeRosterView);
      if (el.tagName === 'SELECT') el.addEventListener('change', renderEmployeeRosterView);
    });
    document.getElementById('btnResetEmpRosterFilters')?.addEventListener('click', () => {
      const s = document.getElementById('empRosterSearch'); if (s) s.value = '';
      const sh = document.getElementById('empRosterShiftFilter'); if (sh) sh.value = 'ALL';
      const r = document.getElementById('empRosterRoleFilter'); if (r) r.value = 'ALL';
      const st = document.getElementById('empRosterStatusFilter'); if (st) st.value = 'ALL';
      renderEmployeeRosterView();
    });

    document.getElementById('btnAddRosterEntry')?.addEventListener('click', () => openRosterEntryModal({}));
    document.getElementById('btnSwapRosterShift')?.addEventListener('click', openRosterSwapModal);
    document.getElementById('btnCopyPrevWeekRoster')?.addEventListener('click', copyPreviousWeekRoster);
    document.getElementById('btnExportRosterCsv')?.addEventListener('click', exportEmployeeRosterCsv);

    const handleRosterCellClick = (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-roster-cell') : null;
      if (!btn) return;
      selectedRosterCell = {
        entryId: btn.dataset.entryId || '',
        cashierId: btn.dataset.cashierId || '',
        date: btn.dataset.date || '',
      };
      renderEmployeeCellDetailCard();
      if (isAdminOrOwnerRole()) {
        openRosterEntryModal({
          entryId: btn.dataset.entryId || '',
          cashierId: btn.dataset.cashierId || '',
          date: btn.dataset.date || '',
        });
      }
    };
    document.getElementById('empMonthlyRosterBody')?.addEventListener('click', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-monthly-cell') : null;
      if (!btn) return;
      selectedRosterCell = {
        entryId: btn.dataset.entryId || '',
        cashierId: btn.dataset.cashierId || '',
        date: btn.dataset.date || '',
      };
      renderEmployeeRosterView();
    });
    document.getElementById('empMonthlyRosterBody')?.addEventListener('dblclick', (e) => {
      const btn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-monthly-cell') : null;
      if (!btn || !isAdminOrOwnerRole()) return;
      openRosterEntryModal({
        entryId: btn.dataset.entryId || '',
        cashierId: btn.dataset.cashierId || '',
        date: btn.dataset.date || '',
      });
    });
    document.getElementById('empCellDetailCard')?.addEventListener('click', (e) => {
      const target = e.target;
      const editBtn = typeof target?.closest === 'function' ? target.closest('#btnEmpDetailEdit') : target?.id === 'btnEmpDetailEdit' ? target : null;
      if (editBtn && selectedRosterCell) {
        openRosterEntryModal({
          entryId: selectedRosterCell.entryId || '',
          cashierId: selectedRosterCell.cashierId || '',
          date: selectedRosterCell.date || '',
        });
        return;
      }
      const swapBtn = typeof target?.closest === 'function' ? target.closest('#btnEmpDetailSwap') : target?.id === 'btnEmpDetailSwap' ? target : null;
      if (swapBtn && selectedRosterCell) {
        employeeAnchorDate = selectedRosterCell.date || employeeAnchorDate;
        openRosterSwapModal();
        return;
      }
      const closeBtn = typeof target?.closest === 'function' ? target.closest('#btnEmpDetailClose') : target?.id === 'btnEmpDetailClose' ? target : null;
      if (closeBtn) {
        selectedRosterCell = { closed: true };
        renderEmployeeRosterView();
      }
    });
    document.getElementById('empWeeklyRosterBody')?.addEventListener('click', handleRosterCellClick);
    document.getElementById('empDailyRosterBody')?.addEventListener('click', handleRosterCellClick);

    document.getElementById('rosterTemplateSelect')?.addEventListener('change', (e) => {
      applyRosterTemplateFields(e.target.value);
    });
    document.getElementById('rosterEntryForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      saveRosterEntryFromForm();
    });
    document.getElementById('btnDeleteRosterEntry')?.addEventListener('click', () => {
      const id = document.getElementById('rosterEntryIdInput')?.value || '';
      deleteRosterEntryById(id);
    });

    ['rosterSwapDateInput', 'rosterSwapEmpASelect', 'rosterSwapEmpBSelect'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', updateRosterSwapPreview);
    });
    document.getElementById('rosterSwapForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      saveRosterSwapFromForm();
    });

    document.getElementById('empScheduleSettingsForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      saveEmployeeScheduleSettingsFromForm();
    });
    document.getElementById('btnGenerateDefaultWeekRoster')?.addEventListener('click', generateDefaultWeekRoster);
    document.getElementById('btnAddShiftTemplate')?.addEventListener('click', () => openShiftTemplateModal(null));
    document.getElementById('empTemplatesTableBody')?.addEventListener('click', (e) => {
      const editBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-edit-shift-tpl') : null;
      if (editBtn) {
        openShiftTemplateModal(editBtn.dataset.id || null);
        return;
      }
      const delBtn = typeof e.target?.closest === 'function' ? e.target.closest('.btn-del-shift-tpl') : null;
      if (delBtn) {
        deleteShiftTemplateById(delBtn.dataset.id || '');
      }
    });
    document.getElementById('shiftTemplateForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      saveShiftTemplateFromForm();
    });

    document.getElementById('btnEmpTriggerOperShift')?.addEventListener('click', () => {
      if (typeof openOperShiftModal === 'function') openOperShiftModal();
    });
    document.getElementById('btnEmpGoAttendance')?.addEventListener('click', () => {
      cashierSubView = 'attendance';
      switchTab('cashiers');
    });
    document.getElementById('btnEmpGoHandovers')?.addEventListener('click', () => {
      cashierSubView = 'handovers';
      switchTab('cashiers');
    });
    document.getElementById('btnEmpGoCashiersMaster')?.addEventListener('click', () => {
      cashierSubView = 'master';
      switchTab('cashiers');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const appShell = document.getElementById('appShell');
    if (appShell) appShell.classList.toggle('is-pos-active', activeTab === 'pos');
    closeModal('posItemPickerModal');
    closeModal('plannerManualSearchPopup');
    closeModal('posItemInfoModal');
    closeModal('posHistoryModal');
    closeModal('posTxEditModal');
    closeModal('cashierModal');
    closeModal('cashierLoginModal');
    closeModal('cashierLogoutModal');
    closeModal('operShiftModal');
    closeModal('supervisorAuthModal');
    closeModal('rosterEntryModal');
    closeModal('rosterSwapModal');
    closeModal('shiftTemplateModal');
    closeModal('topbarProfilePopover');
    bindEvents();
    bindSecuritySessionGuards();
    reconcileEphemeralSessionOnMount();
    syncKaryawanNavUi({ autoExpandIfActive: true });
    syncFullscreenUi();
    syncAuthGateUi({ focusPin: !isUserAuthenticated() });
    if (isUserAuthenticated()) {
      renderActiveTab();
    } else {
      renderShiftStatusBanner();
      applyRjabAccessControls();
    }
    renderCloudSyncStatus();
    initCloudSync();
    if (isUserAuthenticated() && activeTab === 'pos' && !isPosPaymentOrProtectedFocus()) {
      focusNoScroll(document.getElementById('posSearchInput'));
    }
  });
})(window);
