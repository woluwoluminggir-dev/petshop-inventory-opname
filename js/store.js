(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});
  const STORAGE_KEY = 'petstock_pro_db_v1';
  const PRINTER_SETTINGS_KEY = 'wolu_pos_printer_settings_v1';
  const SECURITY_SETTINGS_KEY = 'wolu_pos_security_settings_v1';
  const PIKET_STORAGE_KEY = 'wolu_pos_jadwal_piket_v1';
  const ACCOUNTING_STORAGE_KEY = 'wolu_pos_accounting_v1';
  const SESSION_STORAGE_KEY = 'wolu_pos_ephemeral_session_v1';
  const SESSION_SENTINEL_KEY = 'wolu_pos_session_sentinel_v1';
  const POS_AUTO_HOLD_DRAFT_KEY = 'wolu_pos_autohold_draft_v1';
  const POS_RELOAD_CART_KEY = 'wolu_pos_reload_cart_v1';
  const SECURITY_SETTING_FIELDS = [
    'securityAutoLogoutOnClose',
    'securityLockOnHiddenTab',
    'securityHiddenGraceMinutes',
    'securityIdleTimeoutMinutes',
    'securityExemptOwner',
  ];
  const PRINTER_SETTING_FIELDS = [
    'printerPaperSize',
    'printerMethod',
    'printerAutoPrint',
    'printerCopies',
    'printerFooterText',
    'printerShowLogo',
    'printerShowCashier',
    'printerShowDiscountDetail',
    'printerAutoCutFeed',
    'printerCodepage',
    'printerLineWidth',
    'printerLogoMaxWidth',
  ];

  const CASH_DENOMINATIONS = [500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  const DEFAULT_EXPENSE_CATEGORIES = [
    'Listrik & Air',
    'Plastik & Kemasan',
    'Gaji Karyawan',
    'Transportasi/Bensin',
    'Sewa',
    'Lain-lain',
  ];

  function normalizeExpenseCategories(rawCategories, expenses = []) {
    const out = [];
    const seen = new Set();
    const pushCat = (name) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(clean);
    };
    const baseList = Array.isArray(rawCategories) && rawCategories.length ? rawCategories : DEFAULT_EXPENSE_CATEGORIES;
    baseList.forEach(pushCat);
    DEFAULT_EXPENSE_CATEGORIES.forEach(pushCat);
    (expenses || []).forEach((ex) => pushCat(ex?.category));
    return out;
  }

  function normalizeTransactionCreditFields(tx) {
    if (!tx || typeof tx !== 'object') return tx;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const grandTotal = Math.max(0, round2(tx.grandTotal));
    const methodUpper = String(tx.paymentMethod || 'TUNAI').trim().toUpperCase();
    const isCredit = Boolean(tx.isCredit) || methodUpper === 'TEMPO';

    const isVoid = String(tx.status || '').trim().toUpperCase() === 'VOID';

    if (!isCredit) {
      return Object.assign({}, tx, {
        isCredit: false,
        paymentStatus: isVoid ? 'VOID' : 'PAID',
        creditTermDays: 0,
        dueDate: tx.dueDate || '',
        downPaymentAmount: 0,
        downPaymentMethod: '',
        paidTotal: isVoid ? 0 : grandTotal,
        remainingBalance: 0,
        settledAt: isVoid ? null : (tx.settledAt || tx.timestamp || null),
        settlementLogs: Array.isArray(tx.settlementLogs) ? tx.settlementLogs : [],
      });
    }

    const downPaymentAmount = Math.min(grandTotal, Math.max(0, round2(tx.downPaymentAmount ?? tx.paidAmount ?? 0)));
    const dpMethodRaw = String(tx.downPaymentMethod || 'TUNAI').trim().toUpperCase();
    const downPaymentMethod = ['TUNAI', 'QRIS', 'TRANSFER', 'DEBIT'].includes(dpMethodRaw) ? dpMethodRaw : 'TUNAI';
    const rawLogs = Array.isArray(tx.settlementLogs) ? tx.settlementLogs : [];
    const settlementLogs = rawLogs
      .filter((l) => l && typeof l === 'object')
      .map((l) => {
        const payments = Array.isArray(l.payments)
          ? l.payments
            .filter((p) => p && typeof p === 'object' && (Number(p.amount) || 0) > 0)
            .map((p) => ({
              method: ['TUNAI', 'QRIS', 'TRANSFER', 'DEBIT'].includes(String(p.method || '').toUpperCase())
                ? String(p.method).toUpperCase()
                : 'TUNAI',
              amount: Math.max(0, round2(p.amount)),
            }))
          : [];
        const totalCollected = payments.length
          ? round2(payments.reduce((s, p) => s + p.amount, 0))
          : Math.max(0, round2(l.amount ?? l.totalCollected));
        return {
          id: String(l.id || uid('stl')),
          paidAt: String(l.paidAt || new Date().toISOString()),
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(l.date || '')) ? String(l.date) : String(l.paidAt || todayIso()).slice(0, 10),
          amount: totalCollected,
          totalCollected,
          note: String(l.note || ''),
          recordedBy: String(l.recordedBy || 'Kasir'),
          shiftId: String(l.shiftId || ''),
          payments: payments.length ? payments : [{ method: 'TUNAI', amount: totalCollected }],
        };
      })
      .filter((l) => l.amount > 0);

    const settlementsSum = round2(settlementLogs.reduce((s, l) => s + l.amount, 0));
    const paidTotal = Math.min(grandTotal, round2(downPaymentAmount + settlementsSum));
    const remainingBalance = isVoid ? 0 : Math.max(0, round2(grandTotal - paidTotal));
    const paymentStatus = isVoid ? 'VOID' : remainingBalance <= 0.005 ? 'PAID' : paidTotal > 0 ? 'PARTIAL' : 'UNPAID';
    const cleanRemaining = isVoid || remainingBalance <= 0.005 ? 0 : remainingBalance;

    return Object.assign({}, tx, {
      isCredit: true,
      paymentMethod: 'TEMPO',
      creditTermDays: Math.max(0, Math.round(Number(tx.creditTermDays) || 0)),
      dueDate: String(tx.dueDate || ''),
      downPaymentAmount,
      downPaymentMethod,
      paidTotal,
      remainingBalance: cleanRemaining,
      paymentStatus,
      settledAt: cleanRemaining === 0 ? (tx.settledAt || settlementLogs[settlementLogs.length - 1]?.paidAt || tx.timestamp || new Date().toISOString()) : null,
      settlementLogs,
    });
  }

  const CUSTOMER_TYPES = ['UMUM', 'TENGKULAK', 'MEMBER', 'KHUSUS'];

  function normalizeCustomerRecord(c) {
    if (!c || typeof c !== 'object') return null;
    const rawType = String(c.customerType || 'UMUM').trim().toUpperCase();
    const customerType = CUSTOMER_TYPES.includes(rawType) ? rawType : 'UMUM';
    return Object.assign({}, c, {
      id: String(c.id || uid('cust')),
      name: String(c.name || 'Pelanggan').trim() || 'Pelanggan',
      customerType,
      shopName: String(c.shopName || '').trim(),
      shopAddress: String(c.shopAddress || '').trim(),
      phone: String(c.phone || '').trim(),
      pointsBalance: Math.max(0, Number(c.pointsBalance) || 0),
    });
  }

  function normalizeCustomerCustomPrices(rawMap) {
    const out = {};
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    Object.entries(rawMap).forEach(([custId, itemsMap]) => {
      if (!custId || !itemsMap || typeof itemsMap !== 'object') return;
      const cleanItems = {};
      Object.entries(itemsMap).forEach(([prodId, val]) => {
        if (!prodId || val === null || val === undefined) return;
        if (typeof val === 'number') {
          const p = Math.max(0, round2(val));
          cleanItems[prodId] = {
            lastUnitName: '',
            lastUnitPrice: p,
            conversionQty: 1,
            updatedAt: new Date().toISOString(),
            invoiceNo: '',
            byUnit: {},
          };
          return;
        }
        if (typeof val !== 'object') return;
        const lastUnitName = String(val.lastUnitName || val.unitName || '').trim();
        const lastUnitPrice = Math.max(0, round2(val.lastUnitPrice ?? val.unitPrice ?? 0));
        const conversionQty = Math.max(0.001, Number(val.conversionQty) || 1);
        const byUnit = {};
        if (val.byUnit && typeof val.byUnit === 'object') {
          Object.entries(val.byUnit).forEach(([uKey, uEntry]) => {
            if (!uKey || !uEntry || typeof uEntry !== 'object') return;
            const unitName = String(uEntry.unitName || uKey).trim();
            if (!unitName) return;
            byUnit[unitName.toLowerCase()] = {
              unitName,
              unitPrice: Math.max(0, round2(uEntry.unitPrice ?? 0)),
              conversionQty: Math.max(0.001, Number(uEntry.conversionQty) || 1),
              updatedAt: String(uEntry.updatedAt || val.updatedAt || new Date().toISOString()),
              invoiceNo: String(uEntry.invoiceNo || val.invoiceNo || ''),
            };
          });
        }
        if (lastUnitName && !byUnit[lastUnitName.toLowerCase()]) {
          byUnit[lastUnitName.toLowerCase()] = {
            unitName: lastUnitName,
            unitPrice: lastUnitPrice,
            conversionQty,
            updatedAt: String(val.updatedAt || new Date().toISOString()),
            invoiceNo: String(val.invoiceNo || ''),
          };
        }
        cleanItems[prodId] = {
          lastUnitName,
          lastUnitPrice,
          conversionQty,
          updatedAt: String(val.updatedAt || new Date().toISOString()),
          invoiceNo: String(val.invoiceNo || ''),
          byUnit,
        };
      });
      if (Object.keys(cleanItems).length) out[custId] = cleanItems;
    });
    return out;
  }

  function recordCustomerCustomPrice(targetState, customerId, productId, info = {}) {
    if (!targetState || !customerId || !productId) return null;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const unitPrice = Math.max(0, round2(info.unitPrice));
    const unitName = String(info.unitName || '').trim();
    const conversionQty = Math.max(0.001, Number(info.conversionQty) || 1);
    const updatedAt = String(info.updatedAt || new Date().toISOString());
    const invoiceNo = String(info.invoiceNo || '');
    targetState.customerCustomPrices = targetState.customerCustomPrices || {};
    const custMap = (targetState.customerCustomPrices[customerId] = targetState.customerCustomPrices[customerId] || {});
    const prev = custMap[productId] && typeof custMap[productId] === 'object' ? custMap[productId] : {};
    const byUnit = Object.assign({}, prev.byUnit || {});
    if (unitName) {
      byUnit[unitName.toLowerCase()] = {
        unitName,
        unitPrice,
        conversionQty,
        updatedAt,
        invoiceNo,
      };
    }
    custMap[productId] = {
      lastUnitName: unitName || prev.lastUnitName || '',
      lastUnitPrice: unitPrice,
      conversionQty,
      updatedAt,
      invoiceNo,
      byUnit,
    };
    return custMap[productId];
  }

  function getCustomerCustomPrice(source, customerId, productId, unitName = '', conversionQty = 1) {
    if (!source || !customerId || !productId) return null;
    const map = source.customerCustomPrices !== undefined ? source.customerCustomPrices : source;
    const entry = map?.[customerId]?.[productId];
    if (entry === undefined || entry === null) return null;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    if (typeof entry === 'number') {
      const conv = Math.max(0.001, Number(conversionQty) || 1);
      return round2(Math.max(0, entry) * conv);
    }
    const unitKey = String(unitName || '').trim().toLowerCase();
    if (unitKey && entry.byUnit && entry.byUnit[unitKey] && Number.isFinite(Number(entry.byUnit[unitKey].unitPrice))) {
      return round2(Math.max(0, Number(entry.byUnit[unitKey].unitPrice)));
    }
    if (entry.lastUnitPrice !== undefined && entry.lastUnitPrice !== null && Number.isFinite(Number(entry.lastUnitPrice))) {
      const savedConv = Math.max(0.001, Number(entry.conversionQty) || 1);
      const targetConv = Math.max(0.001, Number(conversionQty) || 1);
      if (!unitKey || !entry.lastUnitName || unitKey === String(entry.lastUnitName).trim().toLowerCase()) {
        return round2(Math.max(0, Number(entry.lastUnitPrice)));
      }
      return round2(Math.max(0, (Number(entry.lastUnitPrice) / savedConv) * targetConv));
    }
    return null;
  }

  function normalizePoShortageLogRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const statusRaw = String(raw.status || 'OPEN').trim().toUpperCase();
    const status = ['OPEN', 'SOURCED_ALT', 'RESOLVED'].includes(statusRaw) ? statusRaw : 'OPEN';
    const orderedQty = roundQty(Math.max(0, Number(raw.orderedQty) || 0));
    const receivedQty = roundQty(Math.max(0, Number(raw.receivedQty) || 0));
    const shortageQty = roundQty(
      Math.max(0, raw.shortageQty !== undefined ? Number(raw.shortageQty) || 0 : orderedQty - receivedQty)
    );
    return {
      id: String(raw.id || uid('shrt')),
      createdAt: String(raw.createdAt || new Date().toISOString()),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '').trim()) ? String(raw.date).trim() : todayIso(),
      poId: String(raw.poId || ''),
      poNumber: String(raw.poNumber || '-'),
      purchaseId: String(raw.purchaseId || ''),
      purchaseTransactionNo: String(raw.purchaseTransactionNo || ''),
      supplierName: String(raw.supplierName || 'Tanpa Supplier').trim() || 'Tanpa Supplier',
      productId: String(raw.productId || ''),
      sku: String(raw.sku || '-'),
      name: String(raw.name || 'Item'),
      unit: String(raw.unit || 'Pcs'),
      conversionQty: Math.max(0.001, Number(raw.conversionQty) || 1),
      orderedQty,
      receivedQty,
      shortageQty,
      poPriceSnapshot: Math.max(0, round2(raw.poPriceSnapshot ?? raw.costPrice ?? 0)),
      reason: String(raw.reason || (receivedQty <= 0 ? 'TIDAK_DATANG' : 'KURANG_QTY')).trim(),
      note: String(raw.note || '').trim(),
      status,
      altSupplierName: String(raw.altSupplierName || '').trim(),
      altPoNumber: String(raw.altPoNumber || '').trim(),
      resolvedAt: String(raw.resolvedAt || ''),
      actorName: String(raw.actorName || ''),
      actorRole: String(raw.actorRole || ''),
    };
  }

  function normalizePurchaseOrderPaymentFields(po) {
    if (!po || typeof po !== 'object') return po;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const paymentType = String(po.paymentType || '').trim().toUpperCase() === 'TEMPO' ? 'TEMPO' : 'CASH';
    const totalCost = Math.max(0, round2(po.totalCost));
    const items = Array.isArray(po.items)
      ? po.items.map((it) => {
        if (!it || typeof it !== 'object') return it;
        const cp = Math.max(0, round2(it.costPrice));
        const initCp = it.initialCostPrice !== undefined && it.initialCostPrice !== null ? Math.max(0, round2(it.initialCostPrice)) : cp;
        return Object.assign({}, it, {
          costPrice: cp,
          initialCostPrice: initCp,
          shortClosedQty: roundQty(Math.max(0, Number(it.shortClosedQty) || 0)),
        });
      })
      : [];
    const baseSnapshot = {
      initialSupplier: String(po.initialSupplier || po.supplier || '').trim(),
      initialTotalCost: po.initialTotalCost !== undefined && po.initialTotalCost !== null ? Math.max(0, round2(po.initialTotalCost)) : totalCost,
      items,
    };
    if (paymentType === 'CASH') {
      return Object.assign({}, po, baseSnapshot, {
        paymentType: 'CASH',
        creditTermDays: 0,
        dueDate: '',
        downPaymentAmount: 0,
        downPaymentMethod: '',
        downPaymentFundingSource: '',
      });
    }
    const creditTermDays = Math.max(0, Math.round(Number(po.creditTermDays) || 0));
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(po.dueDate || '').trim()) ? String(po.dueDate).trim() : '';
    const downPaymentAmount = Math.min(totalCost, Math.max(0, round2(po.downPaymentAmount || 0)));
    const dpMethodRaw = String(po.downPaymentMethod || 'TRANSFER').trim().toUpperCase();
    const downPaymentMethod = ['TUNAI', 'TRANSFER', 'QRIS', 'DEBIT'].includes(dpMethodRaw) ? dpMethodRaw : 'TRANSFER';
    const downPaymentFundingSource = String(po.downPaymentFundingSource || '').trim().toUpperCase() === 'POS_DRAWER' ? 'POS_DRAWER' : 'STORE_OWNER';
    return Object.assign({}, po, baseSnapshot, {
      paymentType: 'TEMPO',
      creditTermDays,
      dueDate,
      downPaymentAmount,
      downPaymentMethod,
      downPaymentFundingSource,
    });
  }

  function normalizePurchasePaymentFields(pur) {
    if (!pur || typeof pur !== 'object') return pur;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const grandTotal = Math.max(0, round2(pur.grandTotal));
    const paymentType = String(pur.paymentType || '').trim().toUpperCase() === 'TEMPO' ? 'TEMPO' : 'CASH';

    if (paymentType === 'CASH') {
      return Object.assign({}, pur, {
        paymentType: 'CASH',
        creditTermDays: 0,
        dueDate: '',
        downPaymentAmount: 0,
        downPaymentMethod: '',
        downPaymentFundingSource: '',
        downPaymentShiftId: '',
        paymentLogs: Array.isArray(pur.paymentLogs) ? pur.paymentLogs : [],
        paidTotal: grandTotal,
        remainingBalance: 0,
        paymentStatus: 'PAID',
        settledAt: pur.settledAt || pur.purchaseDate || null,
      });
    }

    const creditTermDays = Math.max(0, Math.round(Number(pur.creditTermDays) || 0));
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(pur.dueDate || '').trim()) ? String(pur.dueDate).trim() : '';
    const downPaymentAmount = Math.min(grandTotal, Math.max(0, round2(pur.downPaymentAmount || 0)));
    const dpMethodRaw = String(pur.downPaymentMethod || 'TRANSFER').trim().toUpperCase();
    const downPaymentMethod = ['TUNAI', 'TRANSFER', 'QRIS', 'DEBIT'].includes(dpMethodRaw) ? dpMethodRaw : 'TRANSFER';
    const downPaymentFundingSource = String(pur.downPaymentFundingSource || '').trim().toUpperCase() === 'POS_DRAWER' ? 'POS_DRAWER' : 'STORE_OWNER';
    const downPaymentShiftId = downPaymentFundingSource === 'POS_DRAWER' ? String(pur.downPaymentShiftId || '') : '';

    const rawLogs = Array.isArray(pur.paymentLogs) ? pur.paymentLogs : [];
    const paymentLogs = rawLogs
      .filter((l) => l && typeof l === 'object')
      .map((l) => {
        const amt = Math.max(0, round2(l.amount));
        const methodRaw = String(l.method || 'TRANSFER').trim().toUpperCase();
        const method = ['TUNAI', 'TRANSFER', 'QRIS', 'DEBIT'].includes(methodRaw) ? methodRaw : 'TRANSFER';
        const fundingSource = String(l.fundingSource || '').trim().toUpperCase() === 'POS_DRAWER' ? 'POS_DRAWER' : 'STORE_OWNER';
        return {
          id: String(l.id || uid('ppay')),
          paidAt: String(l.paidAt || new Date().toISOString()),
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(l.date || '')) ? String(l.date).trim() : todayIso(),
          amount: amt,
          method,
          fundingSource,
          shiftId: fundingSource === 'POS_DRAWER' ? String(l.shiftId || '') : '',
          shiftNo: fundingSource === 'POS_DRAWER' ? String(l.shiftNo || '') : '',
          note: String(l.note || '').trim(),
          recordedBy: String(l.recordedBy || 'Admin'),
        };
      })
      .filter((l) => l.amount > 0);

    const logsSum = round2(paymentLogs.reduce((s, l) => s + l.amount, 0));
    const paidTotal = Math.min(grandTotal, round2(downPaymentAmount + logsSum));
    let remainingBalance = Math.max(0, round2(grandTotal - paidTotal));
    if (remainingBalance <= 0.005) remainingBalance = 0;
    const paymentStatus = remainingBalance === 0 ? 'PAID' : paidTotal > 0 ? 'PARTIAL' : 'UNPAID';

    return Object.assign({}, pur, {
      paymentType: 'TEMPO',
      creditTermDays,
      dueDate,
      downPaymentAmount,
      downPaymentMethod,
      downPaymentFundingSource,
      downPaymentShiftId,
      paymentLogs,
      paidTotal,
      remainingBalance,
      paymentStatus,
      settledAt: remainingBalance === 0 ? (pur.settledAt || paymentLogs[paymentLogs.length - 1]?.paidAt || new Date().toISOString()) : null,
    });
  }

  function normalizeExpenseRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const rawSource = String(raw.fundingSource || '').trim().toUpperCase();
    const fundingSource = rawSource === 'POS_DRAWER' ? 'POS_DRAWER' : 'STORE_OWNER';
    const rawFundAcc = String(raw.fundingAccountCode || '').trim();
    const fundingAccountCode = ['1101', '1102', '1103', '1104', '1105'].includes(rawFundAcc)
      ? rawFundAcc
      : fundingSource === 'POS_DRAWER'
        ? '1101'
        : '1102';
    const amount = Math.max(0, Math.round((Number(raw.amount) || 0) * 100) / 100);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '').trim())
      ? String(raw.date).trim()
      : todayIso();
    const category = String(raw.category || '').trim() || 'Lain-lain';
    const rawExpAcc = String(raw.accountCode || '').trim();
    const accountCode = /^6\d{3}$/.test(rawExpAcc) ? rawExpAcc : '';
    const paymentMethod = String(raw.paymentMethod || (fundingAccountCode === '1103' ? 'TRANSFER' : fundingAccountCode === '1104' ? 'QRIS' : fundingAccountCode === '1105' ? 'EWALLET' : 'TUNAI')).trim().toUpperCase();
    return {
      id: String(raw.id || uid('exp')),
      date,
      category,
      accountCode,
      note: String(raw.note || '').trim(),
      proofRef: String(raw.proofRef || '').trim().slice(0, 60),
      amount,
      paymentMethod,
      fundingSource,
      fundingAccountCode,
      shiftId: fundingSource === 'POS_DRAWER' ? String(raw.shiftId || '') : '',
      shiftNo: fundingSource === 'POS_DRAWER' ? String(raw.shiftNo || '') : '',
      createdBy: String(raw.createdBy || 'Kasir'),
      createdAt: String(raw.createdAt || new Date().toISOString()),
      updatedBy: String(raw.updatedBy || ''),
      updatedAt: raw.updatedAt ? String(raw.updatedAt) : null,
    };
  }

  function createDefaultOpeningBalance() {
    return {
      status: 'DRAFT', // 'DRAFT' | 'POSTED'
      locked: false,
      date: todayIso(),
      cashDrawer: 0,
      cashStore: 0,
      bankBalance: 0,
      qrisBalance: 0,
      ewalletBalance: 0,
      openingAr: 0,
      openingAp: 0,
      equityAmount: 0,
      inventoryItems: [],
      note: '',
      postedAt: null,
      postedBy: '',
      journalId: '',
    };
  }

  function normalizeOpeningBalance(raw) {
    const def = createDefaultOpeningBalance();
    if (!raw || typeof raw !== 'object') return def;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const invItems = Array.isArray(raw.inventoryItems)
      ? raw.inventoryItems
        .filter((it) => it && typeof it === 'object' && it.productId)
        .map((it) => {
          const qty = Math.max(0, roundQty(it.qty));
          const unitCost = Math.max(0, round2(it.unitCost));
          return {
            productId: String(it.productId).trim(),
            sku: String(it.sku || '').trim(),
            name: String(it.name || '').trim(),
            unit: String(it.unit || 'Pcs').trim(),
            qty,
            unitCost,
            batchCode: String(it.batchCode || '').trim(),
            expiryDate: /^\d{4}-\d{2}-\d{2}$/.test(String(it.expiryDate || '').trim()) ? String(it.expiryDate).trim() : '',
            totalValue: round2(qty * unitCost),
          };
        })
        .filter((it) => it.qty > 0)
      : [];
    const cashDrawer = Math.max(0, round2(raw.cashDrawer));
    const cashStore = Math.max(0, round2(raw.cashStore));
    const bankBalance = Math.max(0, round2(raw.bankBalance));
    const qrisBalance = Math.max(0, round2(raw.qrisBalance));
    const ewalletBalance = Math.max(0, round2(raw.ewalletBalance));
    const openingAr = Math.max(0, round2(raw.openingAr));
    const openingAp = Math.max(0, round2(raw.openingAp));
    const invTotal = round2(invItems.reduce((s, it) => s + it.totalValue, 0));
    const totalAssets = round2(cashDrawer + cashStore + bankBalance + qrisBalance + ewalletBalance + openingAr + invTotal);
    const equityAmount = round2(totalAssets - openingAp);
    const locked = Boolean(raw.locked) || String(raw.status || '').toUpperCase() === 'POSTED';
    return {
      status: locked ? 'POSTED' : 'DRAFT',
      locked,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '').trim()) ? String(raw.date).trim() : todayIso(),
      cashDrawer,
      cashStore,
      bankBalance,
      qrisBalance,
      ewalletBalance,
      openingAr,
      openingAp,
      equityAmount,
      inventoryItems: invItems,
      note: String(raw.note || '').trim().slice(0, 240),
      postedAt: raw.postedAt ? String(raw.postedAt) : null,
      postedBy: String(raw.postedBy || '').trim(),
      journalId: String(raw.journalId || '').trim(),
    };
  }

  function normalizeFundTransferRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const amount = Math.max(0, Math.round((Number(raw.amount) || 0) * 100) / 100);
    const fromAccountCode = String(raw.fromAccountCode || '').trim();
    const toAccountCode = String(raw.toAccountCode || '').trim();
    if (amount <= 0 || !fromAccountCode || !toAccountCode || fromAccountCode === toAccountCode) return null;
    return {
      id: String(raw.id || uid('trf')),
      transferNo: String(raw.transferNo || `TRF-${todayIso().replace(/-/g, '')}`),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '').trim()) ? String(raw.date).trim() : todayIso(),
      fromAccountCode,
      toAccountCode,
      amount,
      refNo: String(raw.refNo || '').trim().slice(0, 60),
      note: String(raw.note || '').trim().slice(0, 200),
      shiftId: String(raw.shiftId || '').trim(),
      createdBy: String(raw.createdBy || 'Admin').trim(),
      createdAt: String(raw.createdAt || new Date().toISOString()),
      journalId: String(raw.journalId || '').trim(),
    };
  }

  function normalizeSalesReturnRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const items = Array.isArray(raw.items)
      ? raw.items
        .filter((it) => it && typeof it === 'object' && it.productId)
        .map((it) => ({
          productId: String(it.productId),
          name: String(it.name || ''),
          unitName: String(it.unitName || 'Pcs'),
          conversionQty: Math.max(0.001, Number(it.conversionQty) || 1),
          qty: Math.max(0, roundQty(it.qty)),
          baseQty: Math.max(0, roundQty(it.baseQty !== undefined ? it.baseQty : (Number(it.qty) || 0) * (Number(it.conversionQty) || 1))),
          unitPrice: Math.max(0, round2(it.unitPrice)),
          unitCost: Math.max(0, round2(it.unitCost)),
          subtotal: Math.max(0, round2(it.subtotal)),
          totalCost: Math.max(0, round2(it.totalCost)),
        }))
        .filter((it) => it.qty > 0)
      : [];
    const totalReturnAmount = Math.max(0, round2(raw.totalReturnAmount || items.reduce((s, it) => s + it.subtotal, 0)));
    if (totalReturnAmount <= 0) return null;
    const refundMode = String(raw.refundMode || '').toUpperCase() === 'CUT_AR' ? 'CUT_AR' : 'REFUND';
    return {
      id: String(raw.id || uid('sret')),
      returnNo: String(raw.returnNo || `RJ-${todayIso().replace(/-/g, '')}`),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '').trim()) ? String(raw.date).trim() : todayIso(),
      txId: String(raw.txId || '').trim(),
      invoiceNo: String(raw.invoiceNo || '').trim(),
      customerName: String(raw.customerName || 'Pelanggan Umum').trim(),
      items,
      totalReturnAmount,
      totalCost: Math.max(0, round2(raw.totalCost || items.reduce((s, it) => s + it.totalCost, 0))),
      refundMode,
      refundAccountCode: ['1101', '1102', '1103', '1104', '1105'].includes(String(raw.refundAccountCode || ''))
        ? String(raw.refundAccountCode)
        : '1101',
      restockItems: raw.restockItems !== false,
      reason: String(raw.reason || '').trim().slice(0, 200),
      createdBy: String(raw.createdBy || 'Admin').trim(),
      createdAt: String(raw.createdAt || new Date().toISOString()),
      journalId: String(raw.journalId || '').trim(),
    };
  }

  function normalizePurchaseReturnRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const items = Array.isArray(raw.items)
      ? raw.items
        .filter((it) => it && typeof it === 'object' && it.productId)
        .map((it) => ({
          productId: String(it.productId),
          name: String(it.name || ''),
          unitName: String(it.unitName || 'Pcs'),
          conversionQty: Math.max(0.001, Number(it.conversionQty) || 1),
          qty: Math.max(0, roundQty(it.qty)),
          baseQty: Math.max(0, roundQty(it.baseQty !== undefined ? it.baseQty : (Number(it.qty) || 0) * (Number(it.conversionQty) || 1))),
          unitCost: Math.max(0, round2(it.unitCost)),
          subtotal: Math.max(0, round2(it.subtotal)),
        }))
        .filter((it) => it.qty > 0)
      : [];
    const totalReturnAmount = Math.max(0, round2(raw.totalReturnAmount || items.reduce((s, it) => s + it.subtotal, 0)));
    if (totalReturnAmount <= 0) return null;
    const settlementMode = String(raw.settlementMode || '').toUpperCase() === 'CUT_AP' ? 'CUT_AP' : 'REFUND';
    return {
      id: String(raw.id || uid('pret')),
      returnNo: String(raw.returnNo || `RB-${todayIso().replace(/-/g, '')}`),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '').trim()) ? String(raw.date).trim() : todayIso(),
      purchaseId: String(raw.purchaseId || '').trim(),
      transactionNo: String(raw.transactionNo || '').trim(),
      supplierName: String(raw.supplierName || 'Supplier').trim(),
      items,
      totalReturnAmount,
      settlementMode,
      refundAccountCode: ['1101', '1102', '1103', '1104', '1105'].includes(String(raw.refundAccountCode || ''))
        ? String(raw.refundAccountCode)
        : '1103',
      reason: String(raw.reason || '').trim().slice(0, 200),
      createdBy: String(raw.createdBy || 'Admin').trim(),
      createdAt: String(raw.createdAt || new Date().toISOString()),
      journalId: String(raw.journalId || '').trim(),
    };
  }

  function normalizeJournalEntryRecord(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.lines) || raw.lines.length < 2) return null;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const lines = raw.lines
      .filter((l) => l && typeof l === 'object' && l.accountCode)
      .map((l) => ({
        accountCode: String(l.accountCode).trim().toUpperCase(),
        accountName: String(l.accountName || l.accountCode).trim(),
        debit: Math.max(0, round2(l.debit)),
        credit: Math.max(0, round2(l.credit)),
        note: String(l.note || '').trim().slice(0, 140),
      }))
      .filter((l) => l.debit > 0 || l.credit > 0);
    if (lines.length < 2) return null;
    const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
    const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
    if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.01) return null;
    return {
      id: String(raw.id || uid('jrn')),
      journalNo: String(raw.journalNo || `JRN-${todayIso().replace(/-/g, '')}`),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '').trim()) ? String(raw.date).trim() : todayIso(),
      sourceType: String(raw.sourceType || 'MANUAL').trim().toUpperCase(),
      sourceId: String(raw.sourceId || '').trim(),
      sourceKey: String(raw.sourceKey || '').trim(),
      refNo: String(raw.refNo || '').trim(),
      memo: String(raw.memo || '').trim().slice(0, 240),
      totalDebit,
      totalCredit,
      createdBy: String(raw.createdBy || 'Sistem').trim(),
      createdAt: String(raw.createdAt || new Date().toISOString()),
      lines,
    };
  }

  function loadAccountingStore() {
    const ls = getLocalStorageSafe();
    if (!ls) return null;
    try {
      const raw = ls.getItem(ACCOUNTING_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function saveAccountingStore(stateObj) {
    const ls = getLocalStorageSafe();
    if (!ls || !stateObj || typeof stateObj !== 'object') return;
    try {
      const payload = {
        coa: Array.isArray(stateObj.coa) ? stateObj.coa : [],
        openingBalance: stateObj.openingBalance || createDefaultOpeningBalance(),
        journalEntries: Array.isArray(stateObj.journalEntries) ? stateObj.journalEntries.slice(-2000) : [],
        fundTransfers: Array.isArray(stateObj.fundTransfers) ? stateObj.fundTransfers : [],
        salesReturns: Array.isArray(stateObj.salesReturns) ? stateObj.salesReturns : [],
        purchaseReturns: Array.isArray(stateObj.purchaseReturns) ? stateObj.purchaseReturns : [],
        updatedAt: new Date().toISOString(),
      };
      ls.setItem(ACCOUNTING_STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      // Abaikan bila storage penuh
    }
  }

  function normalizeDenomBreakdown(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = {};
    let hasAny = false;
    CASH_DENOMINATIONS.forEach((denom) => {
      const count = Math.max(0, Math.floor(Number(raw[denom] ?? raw[String(denom)]) || 0));
      if (count > 0) hasAny = true;
      out[String(denom)] = count;
    });
    return hasAny ? out : null;
  }

  function normalizeDenomAmounts(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = {};
    let hasAny = false;
    CASH_DENOMINATIONS.forEach((denom) => {
      const amt = Math.max(0, Math.round((Number(raw[denom] ?? raw[String(denom)]) || 0) * 100) / 100);
      if (amt > 0) hasAny = true;
      out[String(denom)] = amt;
    });
    return hasAny ? out : null;
  }

  function normalizeDenomValidation(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const issues = Array.isArray(raw.issues)
      ? raw.issues
        .filter((x) => x && typeof x === 'object' && Number(x.denom) > 0)
        .map((x) => ({
          denom: Number(x.denom),
          enteredAmount: Math.max(0, Number(x.enteredAmount) || 0),
          remainder: Math.max(0, Number(x.remainder) || 0),
        }))
      : [];
    if (!issues.length && !raw.hasNonMultiple) return null;
    return {
      hasNonMultiple: true,
      status: String(raw.status || 'NON_MULTIPLE_CONFIRMED'),
      confirmedAt: String(raw.confirmedAt || ''),
      note: String(raw.note || ''),
      issues,
    };
  }

  function isoDateOffset(daysOffset) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    return d.toISOString().slice(0, 10);
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function uid(prefix = 'id') {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function roundQty(val) {
    return Math.round((Number(val) || 0) * 1000) / 1000;
  }

  const CASHIER_ROLES = ['Owner', 'Admin', 'Kasir'];
  const CASHIER_SHIFTS = ['Shift 1', 'Shift 2', 'Fleksibel'];
  const SHOP_OPERATIONAL_HOURS = {
    open: '07:00',
    close: '22:00',
    openMin: 7 * 60,
    closeMin: 22 * 60,
    toleranceBeforeOpenMin: 30,
    toleranceAfterCloseMin: 30,
    validLoginStart: '06:30',
    validLoginEnd: '22:30',
    validLoginStartMin: 6 * 60 + 30, // 390 (06:30)
    validLoginEndMin: 22 * 60 + 30, // 1350 (22:30)
    maxNormalWorkDurationHours: 13,
    maxNormalWorkDurationMin: 13 * 60, // 780 (13 jam)
  };
  const SHIFT_WINDOWS = {
    'Shift 1': {
      code: 'SHIFT_1',
      label: 'Shift 1',
      timeRange: '07:00 – 15:00',
      windowRange: '06:45 – 07:00',
      earlyWindowMin: 6 * 60 + 45, // 405 (06:45)
      startMin: 7 * 60, // 420 (07:00)
      endMin: 15 * 60, // 900 (15:00)
      startStr: '07:00',
      endStr: '15:00',
    },
    'Shift 2': {
      code: 'SHIFT_2',
      label: 'Shift 2',
      timeRange: '14:00 – 22:00',
      windowRange: '13:45 – 14:00',
      earlyWindowMin: 13 * 60 + 45, // 825 (13:45)
      startMin: 14 * 60, // 840 (14:00)
      endMin: 22 * 60, // 1320 (22:00)
      startStr: '14:00',
      endStr: '22:00',
    },
    'Shift Middle': {
      code: 'SHIFT_MIDDLE',
      label: 'Shift Middle',
      timeRange: '11:00 – 19:00',
      windowRange: '10:45 – 11:00',
      earlyWindowMin: 10 * 60 + 45, // 645 (10:45)
      startMin: 11 * 60, // 660 (11:00)
      endMin: 19 * 60, // 1140 (19:00)
      startStr: '11:00',
      endStr: '19:00',
    },
    Fleksibel: {
      code: 'FLEKSIBEL',
      label: 'Fleksibel',
      timeRange: '07:00 – 22:00',
      windowRange: '06:45 – 22:00',
      earlyWindowMin: 6 * 60 + 45, // 405 (06:45)
      startMin: 7 * 60, // 420 (07:00)
      endMin: 22 * 60, // 1320 (22:00)
      startStr: '07:00',
      endStr: '22:00',
    },
  };
  const HANDOVER_WINDOW = {
    startMin: 13 * 60 + 45, // 825 (13:45)
    endMin: 15 * 60, // 900 (15:00)
    label: '13:45 – 15:00',
  };

  function toValidDate(dateInput) {
    if (dateInput instanceof Date && !Number.isNaN(dateInput.getTime())) return dateInput;
    if (dateInput) {
      const d = new Date(dateInput);
      if (!Number.isNaN(d.getTime())) return d;
    }
    return new Date();
  }

  function localDateIso(dateInput) {
    const d = toValidDate(dateInput);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatLocalHHmm(dateInput) {
    const d = toValidDate(dateInput);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatDateTimeId(iso, fallback = '-') {
    if (!iso) return fallback;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
  }

  function toLocalIsoDate(val) {
    if (!val) return '';
    const raw = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
    return localDateIso(d);
  }

  function normalizeCashierRole(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (clean === 'owner') return 'Owner';
    if (clean === 'admin') return 'Admin';
    return 'Kasir';
  }

  function toAppRole(cashierRole) {
    const clean = normalizeCashierRole(cashierRole);
    if (clean === 'Owner') return 'owner';
    if (clean === 'Admin') return 'admin';
    return 'cashier';
  }

  function fromAppRole(appRole) {
    const clean = String(appRole || '').trim().toLowerCase();
    if (clean === 'owner') return 'Owner';
    if (clean === 'admin') return 'Admin';
    return 'Kasir';
  }

  const RJAB_PERMISSION_CATALOG = [
    // Kasir (POS)
    { key: 'pos_sell', module: 'Kasir (POS)', label: 'Transaksi Penjualan POS', desc: 'Scan barcode, keranjang belanja, & bayar transaksi.', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'pos_hold_cancel', module: 'Kasir (POS)', label: 'Hold & Batal Keranjang', desc: 'Menunda nota (F8) dan membatalkan draft keranjang (F9).', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'pos_edit_void', module: 'Kasir (POS)', label: 'Edit & Void Transaksi Selesai', desc: 'Mengubah atau membatalkan (VOID) nota selesai di Riwayat POS.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'pos_special_discount', module: 'Kasir (POS)', label: 'Diskon Nota & Harga Khusus', desc: 'Memberi potongan nota atau ubah harga manual Pelanggan Khusus.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'pos_view_margin', module: 'Kasir (POS)', label: 'Lihat HPP & Margin Laba', desc: 'Melihat harga pokok (HPP), modal batch, dan estimasi margin.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'pos_shift_manage', module: 'Kasir (POS)', label: 'Buka, Tutup & Oper Shift Kas', desc: 'Mengelola modal awal, hitung laci, dan serah terima shift.', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'pos_quick_sale', module: 'Kasir (POS)', label: 'Catat Barang Keluar', desc: 'Mencatat barang rusak, expired, atau pemakaian internal.', defaults: { owner: true, admin: true, cashier: true } },
    // Inventori
    { key: 'inv_view_products', module: 'Inventori', label: 'Lihat Daftar Item & Kartu Stok', desc: 'Melihat katalog item, multi-satuan, rak, dan histori stok.', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'kartu_stok.view', module: 'Inventori', label: 'Akses Menu Kartu Stok', desc: 'Melihat menu Kartu Stok dan riwayat mutasi stok per item, SKU, dan batch.', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'inv_manage_items', module: 'Inventori', label: 'Kelola Item, Satuan & Batch FEFO', desc: 'Tambah, edit, hapus produk, master satuan, dan buka karung.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'inv_opname_input', module: 'Inventori', label: 'Input Stok Fisik Opname', desc: 'Menghitung & menyimpan draft stok fisik opname per satuan.', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'inv_opname_approve', module: 'Inventori', label: 'Approve & Finalisasi Stok Opname', desc: 'Memfinalisasi opname dan memperbarui saldo stok sistem.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'inv_planner_po', module: 'Inventori', label: 'Planner & Buat Purchase Order (PO)', desc: 'Menggunakan ROP planner, pembanding agen, dan membuat PO.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'inv_receive_purchase', module: 'Inventori', label: 'Terima Barang PO & Pembelian', desc: 'Konfirmasi penerimaan PO, faktur pembelian & tempo supplier.', defaults: { owner: true, admin: true, cashier: false } },
    // Keuangan & Data
    { key: 'fin_view_reports', module: 'Keuangan & Data', label: 'Dashboard & Laporan Keuangan', desc: 'Melihat nilai persediaan, omzet, laba kotor, & laba bersih.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'fin_manage_expenses', module: 'Keuangan & Data', label: 'Kelola Beban / Pengeluaran', desc: 'Mencatat, mengubah, dan menghapus beban operasional toko.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'fin_receivables', module: 'Keuangan & Data', label: 'Daftar Piutang & Nota Tempo', desc: 'Memantau nota tempo reseller, cicilan, dan pengingat WA.', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'fin_history_audit', module: 'Keuangan & Data', label: 'Riwayat Shift, Opname & Audit Log', desc: 'Melihat riwayat shift, rekap kas, dan log aktivitas pengguna.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'fin_approve_shift', module: 'Keuangan & Data', label: 'Approve / Tolak Selisih Shift', desc: 'Menyetujui atau meminta klarifikasi atas selisih kas shift.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'master_customers_suppliers', module: 'Keuangan & Data', label: 'Kelola Master Pelanggan & Supplier', desc: 'Menambah, mengubah, atau menghapus pelanggan dan distributor.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'sys_settings_rjab', module: 'Keuangan & Data', label: 'Pengaturan Toko & Manajemen RJAB', desc: 'Mengelola akun pengguna, hak akses RJAB, printer, & backup.', defaults: { owner: true, admin: false, cashier: false } },
    // Karyawan — Jadwal Piket & Penggajian
    { key: 'jadwal_piket.view', module: 'Karyawan', label: 'Lihat Menu & Daftar Jadwal Piket', desc: 'Melihat menu Jadwal Piket, status checklist harian, dan mencetak lembar piket fisik.', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'jadwal_piket.check', module: 'Karyawan', label: 'Ceklis Tugas Jadwal Piket', desc: 'Mencentang atau membatalkan status selesai pada checklist tugas piket harian.', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'jadwal_piket.manage', module: 'Karyawan', label: 'Kelola Master Tugas Piket', desc: 'Menambah, mengedit, mengatur urutan, mengarsipkan, atau menghapus master tugas piket.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'penggajian.view', module: 'Karyawan', label: 'Lihat Menu & Rekap Penggajian', desc: 'Membuka sub-menu Penggajian, melihat rincian gaji karyawan, cetak slip gaji, dan ekspor CSV.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'penggajian.process', module: 'Karyawan', label: 'Proses, Setujui & Bayar Penggajian', desc: 'Mengedit komponen gaji, menyetujui slip gaji (Approve), dan memposting pembayaran ke Beban & Jurnal.', defaults: { owner: true, admin: false, cashier: false } },
    // Akuntansi & Keuangan Granular
    { key: 'keuangan.view', module: 'Keuangan & Data', label: 'Akses Menu Keuangan (Kas, Tagihan & Retur)', desc: 'Melihat grup sub-menu Keuangan (Kas/Bank, Beban, Piutang, Hutang, Retur).', defaults: { owner: true, admin: true, cashier: true } },
    { key: 'laporan.view', module: 'Keuangan & Data', label: 'Akses Menu Laporan (Umum / Legacy)', desc: 'Izin umum modul Laporan; menjadi fallback bila izin sub-laporan belum diatur khusus.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'laporan.penjualan.view', module: 'Keuangan & Data', label: 'Lihat Laporan Penjualan', desc: 'Membuka sub-menu Laporan Penjualan, filter periode & per item, ekspor CSV, dan cetak rekap.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'laporan.pembelian.view', module: 'Keuangan & Data', label: 'Lihat Laporan Pembelian', desc: 'Membuka sub-menu Laporan Pembelian, filter periode, supplier, status bayar & item, ekspor CSV, dan cetak.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'akuntansi.view', module: 'Akuntansi', label: 'Akses Menu Akuntansi (Pembukuan & Laporan)', desc: 'Melihat grup sub-menu Akuntansi (Saldo Awal, Jurnal & Buku Besar, Laba Rugi, Laporan Keuangan).', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'laba_rugi.view', module: 'Akuntansi', label: 'Lihat Laporan Laba Rugi', desc: 'Membuka halaman Laba Rugi, filter periode/shift, ekspor CSV, dan cetak laporan Laba Rugi.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'acc_opening_balance', module: 'Akuntansi', label: 'Persediaan Awal & Saldo Awal', desc: 'Mengisi, memposting, dan mengunci saldo awal stok, kas/bank, piutang, hutang & modal.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'acc_payables', module: 'Akuntansi', label: 'Daftar Hutang', desc: 'Memantau tagihan tempo supplier dan mencatat pembayaran/pelunasan hutang.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'acc_cash_bank', module: 'Akuntansi', label: 'Kas, Bank & Mutasi Dana', desc: 'Melihat saldo per akun kas/bank/QRIS/e-wallet dan mencatat mutasi antar akun.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'acc_returns', module: 'Akuntansi', label: 'Retur Penjualan & Pembelian', desc: 'Memproses retur nota POS & retur ke supplier beserta koreksi stok dan jurnal.', defaults: { owner: true, admin: true, cashier: false } },
    { key: 'acc_ledger_coa', module: 'Akuntansi', label: 'Jurnal Umum, Buku Besar & COA', desc: 'Mengelola Chart of Accounts (COA), melihat buku besar, dan posting jurnal penyesuaian.', defaults: { owner: true, admin: true, cashier: false } },
  ];

  const PIKET_SHIFTS = ['Shift 1', 'Shift 2', 'Semua'];

  function normalizePiketShift(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (clean === 'shift 1' || clean === 's1' || clean === 'pagi' || clean === 'shift1') return 'Shift 1';
    if (clean === 'shift 2' || clean === 's2' || clean === 'siang' || clean === 'sore' || clean === 'shift2') return 'Shift 2';
    return 'Semua';
  }

  function normalizePiketTaskRecord(raw, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || raw.name || '').trim();
    if (!title) return null;
    const nowIso = new Date().toISOString();
    const orderNum = Number(raw.sortOrder);
    return {
      id: String(raw.id || uid('pkt')).trim(),
      title: title.slice(0, 160),
      area: (String(raw.area || '').trim() || 'Area Toko').slice(0, 80),
      shift: normalizePiketShift(raw.shift),
      notes: String(raw.notes || '').trim().slice(0, 240),
      sortOrder: Number.isFinite(orderNum) && orderNum > 0 ? Math.round(orderNum) : idx + 1,
      archived: Boolean(raw.archived),
      createdAt: String(raw.createdAt || nowIso),
      updatedAt: String(raw.updatedAt || nowIso),
      createdBy: String(raw.createdBy || 'Owner').trim(),
    };
  }

  function createDefaultPiketTasks() {
    const nowIso = new Date().toISOString();
    const seeds = [
      {
        id: 'pkt_01',
        title: 'Buka toko, sapu & pel lantai area display depan + meja kasir',
        area: 'Display & Kasir',
        shift: 'Shift 1',
        notes: 'Pastikan lantai kering & pintu kaca bersih sebelum jam operasional.',
        sortOrder: 1,
      },
      {
        id: 'pkt_02',
        title: 'Lap debu rak pakan, rapikan kemasan & cek posisi FEFO',
        area: 'Rak Pakan & Aksesoris',
        shift: 'Shift 1',
        notes: 'Majukan kemasan dengan tanggal kedaluwarsa terdekat ke baris depan.',
        sortOrder: 2,
      },
      {
        id: 'pkt_03',
        title: 'Cek pakan & air minum hewan display serta bersihkan litter box',
        area: 'Area Hewan & Grooming',
        shift: 'Semua',
        notes: 'Pastikan kandang kering, tidak berbau, dan air minum selalu penuh.',
        sortOrder: 3,
      },
      {
        id: 'pkt_04',
        title: 'Refill kantong plastik, kertas thermal 58mm & rapikan area kasir',
        area: 'Meja Kasir',
        shift: 'Semua',
        notes: 'Cek kesiapan kertas struk, scanner barcode, dan uang kembalian.',
        sortOrder: 4,
      },
      {
        id: 'pkt_05',
        title: 'Restok rak dari gudang belakang & rapikan karung pakan curah',
        area: 'Gudang & Curah',
        shift: 'Shift 2',
        notes: 'Tutup rapat karung pakan curah agar tetap renyah dan bebas semut.',
        sortOrder: 5,
      },
      {
        id: 'pkt_06',
        title: 'Sapu & pel akhir hari, buang sampah, matikan lampu/AC & kunci pintu',
        area: 'Seluruh Toko',
        shift: 'Shift 2',
        notes: 'Pastikan semua colokan non-esensial mati sebelum tutup toko.',
        sortOrder: 6,
      },
    ];
    return seeds.map((item, idx) =>
      normalizePiketTaskRecord(
        Object.assign({}, item, { archived: false, createdAt: nowIso, updatedAt: nowIso, createdBy: 'Sistem' }),
        idx
      )
    );
  }

  function normalizePiketCheckEntry(raw, fallbackDate = '', fallbackTaskId = '') {
    if (!raw || typeof raw !== 'object') return null;
    const taskId = String(raw.taskId || fallbackTaskId || '').trim();
    const date = String(raw.date || fallbackDate || '').trim();
    if (!taskId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const checked = Boolean(raw.checked);
    const checkedAt = checked ? String(raw.checkedAt || new Date().toISOString()) : '';
    const checkedLocalTime = checked
      ? String(raw.checkedLocalTime || (checkedAt ? formatLocalHHmm(new Date(checkedAt)) : ''))
      : '';
    return {
      taskId,
      date,
      shift: normalizePiketShift(raw.shift),
      checked,
      checkedAt,
      checkedLocalTime,
      checkedById: checked ? String(raw.checkedById || '').trim() : '',
      checkedByName: checked ? String(raw.checkedByName || '').trim() : '',
      checkedByRole: checked ? normalizeCashierRole(raw.checkedByRole || 'Kasir') : '',
      note: String(raw.note || '').trim().slice(0, 200),
      taskTitle: String(raw.taskTitle || '').trim().slice(0, 160),
      taskArea: String(raw.taskArea || '').trim().slice(0, 80),
      taskShift: normalizePiketShift(raw.taskShift || raw.shift),
    };
  }

  function normalizePiketChecklists(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    const dateKeys = Object.keys(raw)
      .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
      .sort()
      .slice(-180);
    dateKeys.forEach((dateIso) => {
      const dayBucket = raw[dateIso];
      if (!dayBucket || typeof dayBucket !== 'object' || Array.isArray(dayBucket)) return;
      const cleanDay = {};
      Object.keys(dayBucket).forEach((tKey) => {
        const entry = normalizePiketCheckEntry(dayBucket[tKey], dateIso, tKey);
        if (entry) {
          cleanDay[entry.taskId] = entry;
        }
      });
      if (Object.keys(cleanDay).length > 0) {
        out[dateIso] = cleanDay;
      }
    });
    return out;
  }

  function createDefaultPayrollSettings() {
    return {
      defaultFundingAccountCode: '1103',
      shiftDurationHours: 8,
      autoLateDeduction: false,
      lateToleranceMinutes: 10,
      defaultShiftAllowanceRate: 75000,
      defaultOvertimeRatePerHour: 9375,
      defaultLateDeductionPerOccasion: 10000,
      roleRates: {
        cashier: { ratePerShift: 75000, rateShift1: 75000, rateShift2: 75000, customOvertimeRate: false, rateOvertimePerHour: 9375, rateOvertime: 9375 },
        admin: { ratePerShift: 90000, rateShift1: 90000, rateShift2: 90000, customOvertimeRate: false, rateOvertimePerHour: 11250, rateOvertime: 11250 },
        owner: { ratePerShift: 0, rateShift1: 0, rateShift2: 0, customOvertimeRate: false, rateOvertimePerHour: 0, rateOvertime: 0 },
      },
      employeeTemplates: {},
    };
  }

  function normalizePayrollSettings(raw) {
    const def = createDefaultPayrollSettings();
    const src = raw && typeof raw === 'object' ? raw : {};
    const round2 = (v) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);
    const validFund = ['1101', '1102', '1103', '1104', '1105'];
    const defaultFundingAccountCode = validFund.includes(String(src.defaultFundingAccountCode || '').trim())
      ? String(src.defaultFundingAccountCode).trim()
      : def.defaultFundingAccountCode;
    const rawDur = Number(src.shiftDurationHours);
    const shiftDurationHours =
      Number.isFinite(rawDur) && rawDur >= 1 && rawDur <= 24 ? Math.round(rawDur * 100) / 100 : def.shiftDurationHours;

    const rawRoleRates = src.roleRates && typeof src.roleRates === 'object' ? src.roleRates : {};
    const roleRates = {};
    ['cashier', 'admin', 'owner'].forEach((rk) => {
      const rr = rawRoleRates[rk] && typeof rawRoleRates[rk] === 'object' ? rawRoleRates[rk] : {};
      const dr = def.roleRates[rk];
      const ratePerShift =
        rr.ratePerShift !== undefined
          ? round2(rr.ratePerShift)
          : rr.rateShift1 !== undefined
            ? round2(rr.rateShift1)
            : rr.rateShift2 !== undefined
              ? round2(rr.rateShift2)
              : dr.ratePerShift;
      const autoOt = round2(ratePerShift / shiftDurationHours);
      const customOvertimeRate = Boolean(rr.customOvertimeRate);
      const manualOt =
        rr.rateOvertimePerHour !== undefined
          ? round2(rr.rateOvertimePerHour)
          : rr.rateOvertime !== undefined
            ? round2(rr.rateOvertime)
            : autoOt;
      const effOt = customOvertimeRate ? manualOt : autoOt;
      roleRates[rk] = {
        ratePerShift,
        rateShift1: ratePerShift,
        rateShift2: ratePerShift,
        customOvertimeRate,
        rateOvertimePerHour: effOt,
        rateOvertime: effOt,
      };
    });

    const rawTemplates = src.employeeTemplates && typeof src.employeeTemplates === 'object' ? src.employeeTemplates : {};
    const employeeTemplates = {};
    Object.entries(rawTemplates).forEach(([empId, tpl]) => {
      if (!empId || !tpl || typeof tpl !== 'object') return;
      const rShift =
        tpl.ratePerShift !== undefined
          ? round2(tpl.ratePerShift)
          : tpl.rateShift1 !== undefined
            ? round2(tpl.rateShift1)
            : tpl.rateShift2 !== undefined
              ? round2(tpl.rateShift2)
              : 0;
      const customOvertimeRate = Boolean(tpl.customOvertimeRate);
      const autoOt = round2(rShift / shiftDurationHours);
      const manualOt =
        tpl.rateOvertimePerHour !== undefined
          ? round2(tpl.rateOvertimePerHour)
          : tpl.rateOvertime !== undefined
            ? round2(tpl.rateOvertime)
            : autoOt;
      const effOt = customOvertimeRate ? manualOt : autoOt;
      const hasExplicitCustom =
        typeof tpl.useCustomRates === 'boolean'
          ? tpl.useCustomRates
          : rShift > 0 || customOvertimeRate;
      employeeTemplates[String(empId).trim()] = {
        useCustomRates: Boolean(hasExplicitCustom),
        ratePerShift: rShift,
        rateShift1: rShift,
        rateShift2: rShift,
        customOvertimeRate,
        rateOvertimePerHour: effOt,
        rateOvertime: effOt,
        baseSalary: round2(tpl.baseSalary),
        shiftAllowanceRate: round2(tpl.shiftAllowanceRate ?? def.defaultShiftAllowanceRate),
        overtimeRatePerHour: effOt,
        lateDeductionRate: round2(tpl.lateDeductionRate ?? def.defaultLateDeductionPerOccasion),
        defaultBpjs: round2(tpl.defaultBpjs),
        defaultNotes: String(tpl.defaultNotes || '').trim().slice(0, 180),
      };
    });
    return {
      defaultFundingAccountCode,
      shiftDurationHours,
      autoLateDeduction: typeof src.autoLateDeduction === 'boolean' ? src.autoLateDeduction : def.autoLateDeduction,
      lateToleranceMinutes:
        src.lateToleranceMinutes !== undefined
          ? Math.max(0, Math.min(180, Math.round(Number(src.lateToleranceMinutes) || 0)))
          : def.lateToleranceMinutes,
      defaultShiftAllowanceRate: src.defaultShiftAllowanceRate !== undefined ? round2(src.defaultShiftAllowanceRate) : def.defaultShiftAllowanceRate,
      defaultOvertimeRatePerHour: src.defaultOvertimeRatePerHour !== undefined ? round2(src.defaultOvertimeRatePerHour) : def.defaultOvertimeRatePerHour,
      defaultLateDeductionPerOccasion:
        src.defaultLateDeductionPerOccasion !== undefined ? round2(src.defaultLateDeductionPerOccasion) : def.defaultLateDeductionPerOccasion,
      roleRates,
      employeeTemplates,
    };
  }

  function resolveEmployeePayrollRates(emp, payrollSettings) {
    const cfg = normalizePayrollSettings(payrollSettings);
    const round2 = (v) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);
    const empId = String(emp?.id || '').trim();
    const appRole = toAppRole(emp?.role || 'Kasir');
    const roleLabel = fromAppRole(appRole);
    const roleDef = cfg.roleRates[appRole] || cfg.roleRates.cashier;
    const tpl = (empId && cfg.employeeTemplates && cfg.employeeTemplates[empId]) || null;
    const useCustom = Boolean(tpl && tpl.useCustomRates);
    const shiftDurationHours = Math.max(1, Number(cfg.shiftDurationHours) || 8);
    const ratePerShift = useCustom ? round2(tpl.ratePerShift) : round2(roleDef.ratePerShift);
    const customOvertimeRate = useCustom ? Boolean(tpl.customOvertimeRate) : Boolean(roleDef.customOvertimeRate);
    const autoOtPerHour = round2(ratePerShift / shiftDurationHours);
    const rateOvertimePerHour = customOvertimeRate
      ? round2(useCustom ? tpl.rateOvertimePerHour : roleDef.rateOvertimePerHour)
      : autoOtPerHour;
    return {
      shiftDurationHours,
      ratePerShift,
      rateShift1: ratePerShift,
      rateShift2: ratePerShift,
      customOvertimeRate,
      rateOvertimePerHour,
      rateOvertime: rateOvertimePerHour,
      latePenaltyRate:
        tpl && tpl.lateDeductionRate !== undefined && tpl.useCustomRates
          ? round2(tpl.lateDeductionRate)
          : round2(cfg.defaultLateDeductionPerOccasion),
      lateToleranceMinutes: Number(cfg.lateToleranceMinutes) || 0,
      autoLateDeduction: Boolean(cfg.autoLateDeduction),
      baseSalary: round2(tpl?.baseSalary),
      defaultBpjs: round2(tpl?.defaultBpjs),
      defaultNotes: String(tpl?.defaultNotes || '').trim(),
      source: useCustom ? 'Tarif Khusus Karyawan' : `Default ${roleLabel}`,
    };
  }

  function normalizePayrollRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const pos2 = (v) => Math.max(0, round2(v));
    const employeeId = String(raw.employeeId || '').trim();
    const employeeName = String(raw.employeeName || '').trim();
    if (!employeeId && !employeeName) return null;
    const periodFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.periodFrom || '').trim())
      ? String(raw.periodFrom).trim()
      : `${todayIso().slice(0, 7)}-01`;
    const periodTo = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.periodTo || '').trim())
      ? String(raw.periodTo).trim()
      : todayIso();
    const periodMode = String(raw.periodMode || '').toUpperCase() === 'CUSTOM' ? 'CUSTOM' : 'MONTH';
    const periodKey = String(raw.periodKey || (periodMode === 'MONTH' ? periodFrom.slice(0, 7) : `${periodFrom}..${periodTo}`)).trim();
    const shift1Count = Math.max(0, Math.round(Number(raw.shift1Count) || 0));
    const shift2Count = Math.max(0, Math.round(Number(raw.shift2Count) || 0));
    const shiftMiddleCount = Math.max(0, Math.round(Number(raw.shiftMiddleCount) || 0));
    const totalShifts = Math.max(shift1Count + shift2Count + shiftMiddleCount, Math.round(Number(raw.totalShifts) || 0));
    const incompleteShiftCount = Math.max(0, Math.round(Number(raw.incompleteShiftCount) || 0));
    const anomalyShiftCount = Math.max(0, Math.round(Number(raw.anomalyShiftCount) || 0));
    const approvedAnomalyCount = Math.max(0, Math.round(Number(raw.approvedAnomalyCount) || 0));
    const pendingOvertimeReviewCount = Math.max(0, Math.round(Number(raw.pendingOvertimeReviewCount) || 0));
    const pendingOvertimeReviewMinutes = Math.max(0, Math.round(Number(raw.pendingOvertimeReviewMinutes) || 0));
    const rawReviewItems = Array.isArray(raw.reviewItems) ? raw.reviewItems : [];
    const reviewItems = rawReviewItems
      .filter((it) => it && typeof it === 'object' && it.attendanceLogId)
      .map((it) => {
        const typ = String(it.type || 'OVERTIME_REVIEW').trim().toUpperCase() === 'ANOMALY' ? 'ANOMALY' : 'OVERTIME_REVIEW';
        const stRaw = String(it.status || 'PENDING').trim().toUpperCase();
        const st = ['PENDING', 'APPROVED', 'REJECTED'].includes(stRaw) ? stRaw : 'PENDING';
        return {
          attendanceLogId: String(it.attendanceLogId || '').trim(),
          type: typ,
          date: String(it.date || '').trim().slice(0, 10),
          shiftLabel: String(it.shiftLabel || 'Shift 1').trim(),
          clockIn: String(it.clockIn || '-').trim(),
          clockOut: String(it.clockOut || '-').trim(),
          rawOvertimeMinutes: Math.max(0, Math.round(Number(it.rawOvertimeMinutes) || 0)),
          approvedMinutes: Math.max(0, Math.round(Number(it.approvedMinutes) || 0)),
          status: st,
          reason: String(it.reason || '').trim().slice(0, 180),
        };
      });
    const billableLateCount = Math.max(0, Math.round(Number(raw.billableLateCount ?? raw.lateCount) || 0));
    const rawShiftDetails = Array.isArray(raw.shiftDetails) ? raw.shiftDetails : [];
    const shiftDetails = rawShiftDetails
      .filter((d) => d && typeof d === 'object' && d.date)
      .map((d) => {
        const rawSlot = String(d.slot || 'S1').trim().toUpperCase();
        const slot = rawSlot === 'S2' ? 'S2' : rawSlot === 'MID' ? 'MID' : 'S1';
        const defaultLbl = slot === 'S2' ? 'Shift 2' : slot === 'MID' ? 'Shift Middle' : 'Shift 1';
        return {
          date: String(d.date || '').trim().slice(0, 10),
          slot,
          shiftLabel: String(d.shiftLabel || defaultLbl).trim(),
          rosterShift: String(d.rosterShift || '-').trim(),
          clockIn: String(d.clockIn || '-').trim(),
          clockOut: String(d.clockOut || '-').trim(),
          status: String(d.status || 'Valid').trim(),
          lateMinutes: Math.max(0, Math.round(Number(d.lateMinutes) || 0)),
          overtimeMinutes: Math.max(0, Math.round(Number(d.overtimeMinutes) || 0)),
          rateApplied: pos2(d.rateApplied),
        };
      });
    const rawSnap = raw.rateSnapshot && typeof raw.rateSnapshot === 'object' ? raw.rateSnapshot : {};
    const snapShiftDur =
      Number.isFinite(Number(rawSnap.shiftDurationHours)) && Number(rawSnap.shiftDurationHours) >= 1
        ? Math.round(Number(rawSnap.shiftDurationHours) * 100) / 100
        : 8;
    const snapRatePerShift = pos2(rawSnap.ratePerShift ?? rawSnap.rateShift1 ?? rawSnap.rateShift2);
    const snapOtPerHour = pos2(rawSnap.rateOvertimePerHour ?? rawSnap.rateOvertime ?? (snapRatePerShift / snapShiftDur));
    const rateSnapshot = {
      shiftDurationHours: snapShiftDur,
      ratePerShift: snapRatePerShift,
      rateShift1: pos2(rawSnap.rateShift1 ?? snapRatePerShift),
      rateShift2: pos2(rawSnap.rateShift2 ?? snapRatePerShift),
      customOvertimeRate: Boolean(rawSnap.customOvertimeRate),
      rateOvertimePerHour: snapOtPerHour,
      rateOvertime: snapOtPerHour,
      latePenaltyRate: pos2(rawSnap.latePenaltyRate),
      lateToleranceMinutes: Math.max(0, Math.round(Number(rawSnap.lateToleranceMinutes) || 0)),
      autoLateDeduction: Boolean(rawSnap.autoLateDeduction),
      source: String(rawSnap.source || '').trim(),
    };
    const shift1Pay = raw.shift1Pay !== undefined ? pos2(raw.shift1Pay) : pos2(shift1Count * rateSnapshot.rateShift1);
    const shift2Pay = raw.shift2Pay !== undefined ? pos2(raw.shift2Pay) : pos2(shift2Count * rateSnapshot.rateShift2);
    const shiftMiddlePay =
      raw.shiftMiddlePay !== undefined ? pos2(raw.shiftMiddlePay) : pos2(shiftMiddleCount * rateSnapshot.ratePerShift);
    const baseSalary = pos2(raw.baseSalary);
    const allowanceShift =
      raw.allowanceShift !== undefined ? pos2(raw.allowanceShift) : pos2(shift1Pay + shift2Pay + shiftMiddlePay);
    const overtimePay = pos2(raw.overtimePay);
    const lateDeduction = pos2(raw.lateDeduction);
    const kasbonDeduction = pos2(raw.kasbonDeduction);
    const bpjsDeduction = pos2(raw.bpjsDeduction);
    const otherDeduction = pos2(raw.otherDeduction);
    const totalEarnings = round2(baseSalary + allowanceShift + overtimePay);
    const totalDeductions = round2(lateDeduction + kasbonDeduction + bpjsDeduction + otherDeduction);
    const netPay = Math.max(0, round2(totalEarnings - totalDeductions));
    const rawStatus = String(raw.status || 'DRAFT').trim().toUpperCase();
    const status = ['DRAFT', 'APPROVED', 'PAID'].includes(rawStatus) ? rawStatus : 'DRAFT';
    const validFund = ['1101', '1102', '1103', '1104', '1105'];
    const fundingAccountCode = validFund.includes(String(raw.fundingAccountCode || '').trim())
      ? String(raw.fundingAccountCode).trim()
      : '1103';
    const nowIso = new Date().toISOString();
    return {
      id: String(raw.id || uid('pay')).trim(),
      slipNo: String(raw.slipNo || `GAJI-${periodKey.replace(/[^0-9A-Za-z]/g, '')}-${(employeeId || 'STF').replace(/[^0-9A-Za-z]/g, '')}`).trim().slice(0, 48),
      periodMode,
      periodKey,
      periodFrom,
      periodTo,
      periodLabel: String(raw.periodLabel || periodKey).trim(),
      employeeId,
      employeeName: employeeName || employeeId,
      employeeRole: normalizeCashierRole(raw.employeeRole),
      employeeJabatan: String(raw.employeeJabatan || '').trim(),
      attendanceDays: Math.max(0, Math.round(Number(raw.attendanceDays) || 0)),
      shift1Count,
      shift2Count,
      shiftMiddleCount,
      totalShifts,
      incompleteShiftCount,
      anomalyShiftCount,
      approvedAnomalyCount,
      pendingOvertimeReviewCount,
      pendingOvertimeReviewMinutes,
      reviewItems,
      shiftDetails,
      lateCount: Math.max(0, Math.round(Number(raw.lateCount) || 0)),
      billableLateCount,
      lateMinutes: Math.max(0, Math.round(Number(raw.lateMinutes) || 0)),
      overtimeCount: Math.max(0, Math.round(Number(raw.overtimeCount) || 0)),
      overtimeMinutes: Math.max(0, Math.round(Number(raw.overtimeMinutes) || 0)),
      earlyLeaveCount: Math.max(0, Math.round(Number(raw.earlyLeaveCount) || 0)),
      rateSnapshot,
      shift1Pay,
      shift2Pay,
      shiftMiddlePay,
      baseSalary,
      allowanceShift,
      overtimePay,
      lateDeduction,
      kasbonDeduction,
      bpjsDeduction,
      otherDeduction,
      totalEarnings,
      totalDeductions,
      netPay,
      manualOverride: Boolean(raw.manualOverride),
      status,
      fundingAccountCode,
      paidDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.paidDate || '').trim()) ? String(raw.paidDate).trim() : '',
      paidAt: raw.paidAt ? String(raw.paidAt) : null,
      paidBy: String(raw.paidBy || '').trim(),
      approvedAt: raw.approvedAt ? String(raw.approvedAt) : null,
      approvedBy: String(raw.approvedBy || '').trim(),
      expenseId: String(raw.expenseId || '').trim(),
      journalId: String(raw.journalId || '').trim(),
      proofRef: String(raw.proofRef || '').trim().slice(0, 60),
      note: String(raw.note || '').trim().slice(0, 240),
      createdAt: String(raw.createdAt || nowIso),
      createdBy: String(raw.createdBy || 'Owner').trim(),
      updatedAt: String(raw.updatedAt || raw.createdAt || nowIso),
      updatedBy: String(raw.updatedBy || raw.createdBy || 'Owner').trim(),
    };
  }

  function loadPiketStore() {
    const ls = getLocalStorageSafe();
    if (!ls) return null;
    try {
      const raw = ls.getItem(PIKET_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const tasks = Array.isArray(parsed.tasks)
        ? parsed.tasks
          .map((t, idx) => normalizePiketTaskRecord(t, idx))
          .filter(Boolean)
          .sort((a, b) => a.sortOrder - b.sortOrder)
        : null;
      const checklists =
        parsed.checklists && typeof parsed.checklists === 'object'
          ? normalizePiketChecklists(parsed.checklists)
          : {};
      return {
        tasks,
        checklists,
        updatedAt: String(parsed.updatedAt || ''),
      };
    } catch (err) {
      return null;
    }
  }

  function savePiketStore({ tasks, checklists } = {}) {
    const ls = getLocalStorageSafe();
    const normTasks = Array.isArray(tasks)
      ? tasks
        .map((t, idx) => normalizePiketTaskRecord(t, idx))
        .filter(Boolean)
        .sort((a, b) => a.sortOrder - b.sortOrder)
      : createDefaultPiketTasks();
    const normChecklists = normalizePiketChecklists(checklists);
    const payload = {
      tasks: normTasks,
      checklists: normChecklists,
      updatedAt: new Date().toISOString(),
    };
    if (ls) {
      try {
        ls.setItem(PIKET_STORAGE_KEY, JSON.stringify(payload));
      } catch (err) {
        // ignore quota errors
      }
    }
    return payload;
  }

  function getDefaultJabatanByRole(role, shiftType = 'Fleksibel') {
    const clean = normalizeCashierRole(role);
    const normShift = normalizeShiftType(shiftType);
    if (clean === 'Owner') return 'Owner Toko';
    if (clean === 'Admin') return 'Admin Operasional';
    if (normShift === 'Shift 1') return 'Kasir Shift 1';
    if (normShift === 'Shift 2') return 'Kasir Shift 2';
    return 'Kasir';
  }

  function sanitizeUsername(raw, fallback = 'user') {
    const base = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '')
      .slice(0, 32);
    if (base) return base;
    return String(fallback || 'user')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '') || 'user';
  }

  function getDefaultRjabMatrix() {
    const rolePermissions = { owner: {}, admin: {}, cashier: {} };
    RJAB_PERMISSION_CATALOG.forEach((perm) => {
      rolePermissions.owner[perm.key] = perm.defaults.owner !== false;
      rolePermissions.admin[perm.key] = Boolean(perm.defaults.admin);
      rolePermissions.cashier[perm.key] = Boolean(perm.defaults.cashier);
    });
    return rolePermissions;
  }

  function normalizeRjabSettings(raw) {
    const defMatrix = getDefaultRjabMatrix();
    const srcMatrix = raw && typeof raw === 'object' && raw.rolePermissions && typeof raw.rolePermissions === 'object'
      ? raw.rolePermissions
      : {};
    const rolePermissions = { owner: {}, admin: {}, cashier: {} };
    ['owner', 'admin', 'cashier'].forEach((roleKey) => {
      const srcRole = srcMatrix[roleKey] && typeof srcMatrix[roleKey] === 'object' ? srcMatrix[roleKey] : {};
      RJAB_PERMISSION_CATALOG.forEach((perm) => {
        if (roleKey === 'owner' && perm.key === 'sys_settings_rjab') {
          rolePermissions[roleKey][perm.key] = true;
        } else if (typeof srcRole[perm.key] === 'boolean') {
          rolePermissions[roleKey][perm.key] = srcRole[perm.key];
        } else if (perm.key === 'kartu_stok.view' && typeof srcRole.inv_view_products === 'boolean') {
          rolePermissions[roleKey][perm.key] = srcRole.inv_view_products;
        } else if (perm.key === 'laporan.view' && typeof srcRole.fin_view_reports === 'boolean') {
          rolePermissions[roleKey][perm.key] = srcRole.fin_view_reports;
        } else if (perm.key === 'laporan.penjualan.view' || perm.key === 'laporan.pembelian.view') {
          if (typeof srcRole['laporan.view'] === 'boolean') {
            rolePermissions[roleKey][perm.key] = srcRole['laporan.view'];
          } else if (typeof srcRole.fin_view_reports === 'boolean') {
            rolePermissions[roleKey][perm.key] = srcRole.fin_view_reports;
          } else {
            rolePermissions[roleKey][perm.key] = defMatrix[roleKey][perm.key];
          }
        } else if (perm.key === 'penggajian.view' && typeof srcRole.fin_manage_expenses === 'boolean') {
          rolePermissions[roleKey][perm.key] = srcRole.fin_manage_expenses;
        } else {
          rolePermissions[roleKey][perm.key] = defMatrix[roleKey][perm.key];
        }
      });
    });
    return {
      enforceRoleAccess: raw && typeof raw.enforceRoleAccess === 'boolean' ? raw.enforceRoleAccess : true,
      rolePermissions,
      updatedAt: raw && raw.updatedAt ? String(raw.updatedAt) : '',
      updatedBy: raw && raw.updatedBy ? String(raw.updatedBy) : '',
    };
  }

  function resolveUserRjabPermissions(userOrRole, rjabSettings) {
    const normSettings = normalizeRjabSettings(rjabSettings);
    if (typeof userOrRole === 'string') {
      const appRole = ['owner', 'admin', 'cashier'].includes(String(userOrRole).toLowerCase())
        ? String(userOrRole).toLowerCase()
        : toAppRole(userOrRole);
      return Object.assign({}, normSettings.rolePermissions[appRole] || normSettings.rolePermissions.cashier);
    }
    const user = userOrRole && typeof userOrRole === 'object' ? userOrRole : null;
    const appRole = user ? toAppRole(user.role) : 'cashier';
    const basePerms = Object.assign({}, normSettings.rolePermissions[appRole] || normSettings.rolePermissions.cashier);
    if (user && user.useCustomPermissions && user.customPermissions && typeof user.customPermissions === 'object') {
      RJAB_PERMISSION_CATALOG.forEach((perm) => {
        if (typeof user.customPermissions[perm.key] === 'boolean') {
          basePerms[perm.key] = user.customPermissions[perm.key];
        }
      });
    }
    if (appRole === 'owner') {
      basePerms.sys_settings_rjab = true;
    }
    return basePerms;
  }

  function normalizeAuditLogRecord(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const actorRole = normalizeCashierRole(entry.actorRole || entry.role || 'Kasir');
    const actorName = String(entry.actorName || entry.userName || 'Sistem').trim() || 'Sistem';
    const actorId = String(entry.actorId || entry.userId || '').trim();
    const actorUsername = String(entry.actorUsername || entry.username || '').trim().replace(/^@+/, '');
    const metadata =
      entry.metadata && typeof entry.metadata === 'object' && !Array.isArray(entry.metadata)
        ? Object.assign({}, entry.metadata)
        : null;
    return {
      id: String(entry.id || uid('aud')),
      timestamp: String(entry.timestamp || new Date().toISOString()),
      userId: actorId,
      username: actorUsername,
      role: actorRole,
      module: String(entry.module || 'SISTEM').trim().toUpperCase(),
      action: String(entry.action || 'ACTIVITY').trim().toUpperCase(),
      refNo: String(entry.refNo || '').trim(),
      summary: String(entry.summary || '').trim(),
      reason: String(entry.reason || '').trim(),
      shiftId: String(entry.shiftId || '').trim(),
      shiftNo: String(entry.shiftNo || '').trim(),
      shiftType: String(entry.shiftType || '').trim(),
      metadata,
      actorId,
      actorUsername,
      actorName,
      actorRole,
      actorJabatan: String(entry.actorJabatan || getDefaultJabatanByRole(actorRole)).trim(),
      authorizedById: String(entry.authorizedById || '').trim(),
      authorizedByName: String(entry.authorizedByName || '').trim(),
      authorizedByRole: entry.authorizedByRole ? normalizeCashierRole(entry.authorizedByRole) : '',
    };
  }

  function normalizeShiftType(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (clean === 'shift 1' || clean === 'shift_1' || clean === '1' || clean === 'pagi') return 'Shift 1';
    if (clean === 'shift 2' || clean === 'shift_2' || clean === '2' || clean === 'sore' || clean === 'siang') return 'Shift 2';
    if (clean === 'shift middle' || clean === 'shift_middle' || clean === 'middle' || clean === 'mid' || clean === 'tengah') {
      return 'Shift Middle';
    }
    return 'Fleksibel';
  }

  function getShiftWindowConfig(shiftType) {
    const norm = normalizeShiftType(shiftType);
    return SHIFT_WINDOWS[norm] || SHIFT_WINDOWS.Fleksibel;
  }

  function isHandoverWindow(dateInput) {
    const d = toValidDate(dateInput);
    const mins = d.getHours() * 60 + d.getMinutes();
    return mins >= HANDOVER_WINDOW.startMin && mins <= HANDOVER_WINDOW.endMin;
  }

  function detectShiftByTime(dateInput, preferredShift = '') {
    const pref = String(preferredShift || '').trim();
    if (pref === 'Shift 1' || pref === 'Shift 2' || pref === 'Shift Middle') return pref;
    const d = toValidDate(dateInput);
    const mins = d.getHours() * 60 + d.getMinutes();
    if (mins < SHIFT_WINDOWS['Shift 2'].earlyWindowMin) return 'Shift 1';
    return 'Shift 2';
  }

  function parseLocalHHmmToMinutes(str) {
    const m = String(str || '').trim().match(/^(\d{2}):(\d{2})$/);
    if (!m) return null;
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function calcDayDiffIso(startIso, endIso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startIso || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(endIso || ''))) return 0;
    const a = new Date(`${startIso}T00:00:00`);
    const b = new Date(`${endIso}T00:00:00`);
    const diff = Math.round((b.getTime() - a.getTime()) / 86400000);
    return Number.isFinite(diff) ? diff : 0;
  }

  function evaluateClockInTime(shiftType, dateInput) {
    const d = toValidDate(dateInput);
    const normShift = normalizeShiftType(shiftType);
    const cfg = getShiftWindowConfig(normShift);
    const mins = d.getHours() * 60 + d.getMinutes();
    const localTime = formatLocalHHmm(d);
    const localDate = localDateIso(d);

    let isTooEarly = false;
    let earlyMinutes = 0;
    let isLate = false;
    let lateMinutes = 0;
    let isClockInAnomaly = false;
    let anomalyReason = '';
    let status = 'Tepat Waktu';
    let message = '';

    const isOutsideOperationalWindow =
      mins < SHOP_OPERATIONAL_HOURS.validLoginStartMin || mins > SHOP_OPERATIONAL_HOURS.validLoginEndMin;

    if (isOutsideOperationalWindow) {
      isClockInAnomaly = true;
      if (mins < SHOP_OPERATIONAL_HOURS.validLoginStartMin) {
        isTooEarly = true;
        earlyMinutes = Math.max(0, cfg.earlyWindowMin - mins);
      }
      status = 'Anomali';
      anomalyReason = `Jam masuk ${localTime} di luar toleransi operasional toko (${SHOP_OPERATIONAL_HOURS.validLoginStart}–${SHOP_OPERATIONAL_HOURS.validLoginEnd})`;
      message = `Anomali / Di Luar Toleransi: ${anomalyReason}. Secara default tidak dihitung ke Penggajian kecuali disetujui Owner.`;
    } else if (mins < cfg.earlyWindowMin) {
      isTooEarly = true;
      earlyMinutes = cfg.earlyWindowMin - mins;
      status = 'Masuk Awal';
      message = `Belum masuk window absen normal ${normShift} (${cfg.windowRange}). Lebih awal ${earlyMinutes} menit.`;
    } else if (normShift === 'Fleksibel') {
      if (mins > cfg.endMin) {
        status = 'Tepat Waktu';
        message = `Absen ${normShift} dalam toleransi tutup toko (${SHOP_OPERATIONAL_HOURS.close}–${SHOP_OPERATIONAL_HOURS.validLoginEnd}) — tercatat ${localTime}.`;
      } else {
        status = 'Tepat Waktu';
        message = `Dalam jam operasional toko (${SHOP_OPERATIONAL_HOURS.open}–${SHOP_OPERATIONAL_HOURS.close}) — Tepat Waktu.`;
      }
    } else if (mins <= cfg.startMin) {
      status = 'Tepat Waktu';
      message = `Dalam window absen normal ${normShift} (${cfg.windowRange}) — Tepat Waktu.`;
    } else {
      isLate = true;
      lateMinutes = mins - cfg.startMin;
      status = 'Terlambat';
      message = `Melewati batas ${cfg.startStr} untuk ${normShift} — Terlambat ${lateMinutes} menit.`;
    }

    return {
      shiftType: normShift,
      localDate,
      localTime,
      minutes: mins,
      scheduledStart: cfg.startStr,
      scheduledEnd: cfg.endStr,
      timeRange: cfg.timeRange,
      windowRange: cfg.windowRange,
      isTooEarly,
      earlyMinutes,
      isLate,
      lateMinutes,
      isClockInAnomaly,
      isAnomaly: isClockInAnomaly,
      anomalyReason,
      status,
      message,
    };
  }

  function evaluateClockOutTime(shiftType, dateInput, options = {}) {
    const d = toValidDate(dateInput);
    const normShift = normalizeShiftType(shiftType);
    const cfg = getShiftWindowConfig(normShift);
    const mins = d.getHours() * 60 + d.getMinutes();
    const localTime = formatLocalHHmm(d);
    const localDate = localDateIso(d);
    const rawGrace = options.overtimeGraceMinutes;
    const overtimeGrace =
      rawGrace !== undefined && rawGrace !== null && rawGrace !== '' && Number.isFinite(Number(rawGrace))
        ? Math.max(0, Math.round(Number(rawGrace)))
        : 15;
    const parsedSchedEnd = parseLocalHHmmToMinutes(options.scheduledEnd);
    const endMin = parsedSchedEnd !== null ? parsedSchedEnd : cfg.endMin;
    const endStr = parsedSchedEnd !== null ? String(options.scheduledEnd).trim() : cfg.endStr;
    const overtimeThresholdMin = endMin + overtimeGrace;

    const clockInDate = String(options.clockInDate || '').trim();
    const dayDiff = clockInDate ? calcDayDiffIso(clockInDate, localDate) : 0;
    const crossedMidnight = Boolean(clockInDate && dayDiff > 0);

    // Hitung durasi kerja aktual (menit) untuk deteksi shift terlalu panjang (> 13 jam / lintas hari)
    let workDurationMinutes = 0;
    if (options.clockInAt) {
      const inDt = new Date(options.clockInAt);
      if (!Number.isNaN(inDt.getTime())) {
        const diffMs = d.getTime() - inDt.getTime();
        if (diffMs >= 0) workDurationMinutes = Math.round(diffMs / 60000);
      }
    }
    if (workDurationMinutes === 0) {
      const inMinParsed = parseLocalHHmmToMinutes(options.clockInLocalTime);
      const refInMin = inMinParsed !== null ? inMinParsed : cfg.startMin;
      if (crossedMidnight) {
        workDurationMinutes = Math.max(0, dayDiff * 1440 + mins - refInMin);
      } else if (mins >= refInMin) {
        workDurationMinutes = mins - refInMin;
      }
    }

    // Hitung menit lembur mentah menggunakan rumus: jamKeluar - (jamSelesaiShift + toleransiKeluar)
    let rawOvertimeMinutes = 0;
    if (crossedMidnight) {
      rawOvertimeMinutes = Math.max(0, dayDiff * 1440 + mins - overtimeThresholdMin);
    } else if (mins > overtimeThresholdMin) {
      rawOvertimeMinutes = mins - overtimeThresholdMin;
    }

    const afterCloseTolerance = mins > SHOP_OPERATIONAL_HOURS.validLoginEndMin;
    const exceededMaxDuration = workDurationMinutes > SHOP_OPERATIONAL_HOURS.maxNormalWorkDurationMin;
    const reviewReasons = [];
    if (crossedMidnight) {
      reviewReasons.push(`Logout lintas hari (${clockInDate} → ${localDate} ${localTime})`);
    } else if (afterCloseTolerance) {
      reviewReasons.push(`Logout melewati batas tutup toko ${SHOP_OPERATIONAL_HOURS.validLoginEnd} (${localTime})`);
    }
    if (exceededMaxDuration) {
      const hrsText = (workDurationMinutes / 60).toFixed(1).replace('.', ',');
      reviewReasons.push(`Durasi kerja ${hrsText} jam melebihi batas ${SHOP_OPERATIONAL_HOURS.maxNormalWorkDurationHours} jam`);
    }
    const needsOvertimeReview = reviewReasons.length > 0;

    let isEarlyLeave = false;
    let earlyLeaveMinutes = 0;
    let isOvertime = false;
    let overtimeMinutes = 0;
    let overtimeReviewStatus = 'NONE';
    let overtimeReviewReason = reviewReasons.join(' • ');
    let status = 'Normal';
    let message = '';

    if (needsOvertimeReview) {
      isOvertime = rawOvertimeMinutes > 0;
      overtimeMinutes = 0; // Ditahan 0 mnt di Penggajian sampai direview Owner
      overtimeReviewStatus = 'PENDING';
      status = 'Perlu Review Lembur';
      message = `Perlu Review Lembur: ${overtimeReviewReason}${rawOvertimeMinutes > 0 ? ` (mentah +${rawOvertimeMinutes} mnt, ditahan di Penggajian hingga direview Owner)` : ''}.`;
    } else if (normShift === 'Fleksibel') {
      if (rawOvertimeMinutes > 0) {
        isOvertime = true;
        overtimeMinutes = rawOvertimeMinutes;
        status = 'Lembur';
        message = `Melewati batas ${endStr} + toleransi ${overtimeGrace} mnt — Lembur sah +${overtimeMinutes} menit.`;
      } else {
        status = 'Normal';
        message = `Absen keluar ${normShift} pada ${localTime} — Normal.`;
      }
    } else if (mins < endMin) {
      isEarlyLeave = true;
      earlyLeaveMinutes = endMin - mins;
      status = 'Pulang Awal';
      message = `Keluar sebelum jam selesai ${normShift} (${endStr}) — Pulang Awal (${earlyLeaveMinutes} menit).`;
    } else if (rawOvertimeMinutes > 0) {
      isOvertime = true;
      overtimeMinutes = rawOvertimeMinutes;
      status = 'Lembur';
      message = `Melewati batas ${endStr} + toleransi ${overtimeGrace} mnt untuk ${normShift} — Lembur sah +${overtimeMinutes} menit.`;
    } else {
      status = 'Normal';
      message = `Selesai ${normShift} (${endStr}) pada ${localTime} — Normal.`;
    }

    return {
      shiftType: normShift,
      localDate,
      localTime,
      minutes: mins,
      scheduledStart: cfg.startStr,
      scheduledEnd: endStr,
      overtimeGraceMinutes: overtimeGrace,
      isEarlyLeave,
      earlyLeaveMinutes,
      isOvertime,
      overtimeMinutes,
      rawOvertimeMinutes,
      workDurationMinutes,
      crossedMidnight,
      needsOvertimeReview,
      overtimeReviewStatus,
      overtimeReviewReason,
      status,
      message,
    };
  }

  function normalizeCashierRecord(c, idx = 0) {
    if (!c || typeof c !== 'object') return null;
    const id = String(c.id || `KSR-${String(idx + 1).padStart(2, '0')}`).trim();
    const nama = String(c.nama ?? c.name ?? '').trim();
    if (!nama) return null;
    const role = normalizeCashierRole(c.role);
    const shift_default = normalizeShiftType(c.shift_default ?? c.shiftDefault);
    const statusRaw = String(c.status || 'Aktif').trim().toLowerCase();
    const status = statusRaw === 'nonaktif' || statusRaw === 'inactive' ? 'Nonaktif' : 'Aktif';
    const username = sanitizeUsername(c.username || c.userName, nama || id);
    const jabatan = String(c.jabatan ?? c.label ?? '').trim() || getDefaultJabatanByRole(role, shift_default);
    const useCustomPermissions = Boolean(c.useCustomPermissions);
    const customPermissions = {};
    if (c.customPermissions && typeof c.customPermissions === 'object') {
      RJAB_PERMISSION_CATALOG.forEach((perm) => {
        if (typeof c.customPermissions[perm.key] === 'boolean') {
          customPermissions[perm.key] = c.customPermissions[perm.key];
        }
      });
    }
    return {
      id: id || `KSR-${String(idx + 1).padStart(2, '0')}`,
      username,
      nama,
      jabatan,
      no_hp: String(c.no_hp ?? c.phone ?? '').trim(),
      role,
      shift_default,
      pin_or_password: String(c.pin_or_password ?? c.pin ?? '1234').trim() || '1234',
      status,
      useCustomPermissions,
      customPermissions,
      createdAt: String(c.createdAt || new Date().toISOString()),
      updatedAt: String(c.updatedAt || c.createdAt || new Date().toISOString()),
    };
  }

  function createDemoCashiers(settings = {}) {
    const primaryCashierName = String(settings?.cashierName || 'Budi').trim() || 'Budi';
    const ownerName = String(settings?.defaultOfficer || 'Owner Wolu').trim() || 'Owner Wolu';
    const nowIso = new Date().toISOString();
    return [
      {
        id: 'KSR-01',
        username: sanitizeUsername(primaryCashierName, 'budi'),
        nama: primaryCashierName,
        jabatan: 'Kasir Shift 1',
        no_hp: '0812-3456-7801',
        role: 'Kasir',
        shift_default: 'Shift 1',
        pin_or_password: '1234',
        status: 'Aktif',
        useCustomPermissions: false,
        customPermissions: {},
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'KSR-02',
        username: 'sinta',
        nama: 'Sinta',
        jabatan: 'Kasir Shift 2',
        no_hp: '0813-9876-5402',
        role: 'Kasir',
        shift_default: 'Shift 2',
        pin_or_password: '1234',
        status: 'Aktif',
        useCustomPermissions: false,
        customPermissions: {},
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'ADM-01',
        username: 'owner',
        nama: ownerName,
        jabatan: 'Owner Toko',
        no_hp: '0811-2233-4400',
        role: 'Owner',
        shift_default: 'Fleksibel',
        pin_or_password: '1234',
        status: 'Aktif',
        useCustomPermissions: false,
        customPermissions: {},
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
  }

  function normalizeAttendanceRecord(log) {
    if (!log || typeof log !== 'object') return null;
    const shiftType = normalizeShiftType(log.shiftType ?? log.shift);
    const cfg = getShiftWindowConfig(shiftType);
    const clockInAt = String(log.clockInAt || new Date().toISOString());
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(log.date || '').trim())
      ? String(log.date).trim()
      : localDateIso(clockInAt);
    const clockInLocalTime = /^\d{2}:\d{2}$/.test(String(log.clockInLocalTime || '').trim())
      ? String(log.clockInLocalTime).trim()
      : formatLocalHHmm(clockInAt);
    const inMin = parseLocalHHmmToMinutes(clockInLocalTime);
    const autoInAnomaly =
      inMin !== null &&
      (inMin < SHOP_OPERATIONAL_HOURS.validLoginStartMin || inMin > SHOP_OPERATIONAL_HOURS.validLoginEndMin);
    const isClockInAnomaly = Boolean(log.isClockInAnomaly) || autoInAnomaly;
    const anomalyApproved = isClockInAnomaly ? Boolean(log.anomalyApproved) : false;
    const clockInAnomalyReason = isClockInAnomaly
      ? String(log.clockInAnomalyReason || '').trim() ||
        `Jam masuk ${clockInLocalTime} di luar toleransi operasional toko (${SHOP_OPERATIONAL_HOURS.validLoginStart}–${SHOP_OPERATIONAL_HOURS.validLoginEnd})`
      : '';
    const inStatusRaw = String(log.clockInStatus || 'Tepat Waktu').trim();
    let clockInStatus = ['Tepat Waktu', 'Terlambat', 'Masuk Awal', 'Anomali'].includes(inStatusRaw)
      ? inStatusRaw
      : 'Tepat Waktu';
    if (isClockInAnomaly) clockInStatus = 'Anomali';

    const scheduledStart = String(log.scheduledStart || cfg.startStr);
    const scheduledEnd = String(log.scheduledEnd || cfg.endStr);
    const clockOutAt = log.clockOutAt ? String(log.clockOutAt) : null;
    const clockOutLocalTime = clockOutAt
      ? (/^\d{2}:\d{2}$/.test(String(log.clockOutLocalTime || '').trim()) ? String(log.clockOutLocalTime).trim() : formatLocalHHmm(clockOutAt))
      : '';
    const outMin = clockOutAt ? parseLocalHHmmToMinutes(clockOutLocalTime) : null;
    const clockOutDate = clockOutAt ? localDateIso(clockOutAt) : '';
    const dayDiff = clockOutAt ? calcDayDiffIso(date, clockOutDate) : 0;
    const crossedMidnight = Boolean(clockOutAt && dayDiff > 0);

    let workDurationMinutes = Math.max(0, Math.round(Number(log.workDurationMinutes) || 0));
    if (clockOutAt && workDurationMinutes === 0) {
      const inDt = new Date(clockInAt);
      const outDt = new Date(clockOutAt);
      if (!Number.isNaN(inDt.getTime()) && !Number.isNaN(outDt.getTime()) && outDt.getTime() >= inDt.getTime()) {
        workDurationMinutes = Math.round((outDt.getTime() - inDt.getTime()) / 60000);
      } else if (inMin !== null && outMin !== null) {
        workDurationMinutes = crossedMidnight
          ? Math.max(0, dayDiff * 1440 + outMin - inMin)
          : Math.max(0, outMin - inMin);
      }
    }

    const storedOvertime = Math.max(0, Math.round(Number(log.overtimeMinutes) || 0));
    let rawOvertimeMinutes = Math.max(
      0,
      Math.round(Number(log.rawOvertimeMinutes !== undefined && log.rawOvertimeMinutes !== null ? log.rawOvertimeMinutes : storedOvertime) || 0)
    );
    const afterCloseTolerance = Boolean(clockOutAt && outMin !== null && outMin > SHOP_OPERATIONAL_HOURS.validLoginEndMin);
    const exceededMaxDuration = Boolean(clockOutAt && workDurationMinutes > SHOP_OPERATIONAL_HOURS.maxNormalWorkDurationMin);
    const legacyExcessiveOvertime = Boolean(clockOutAt && rawOvertimeMinutes > 6 * 60);
    const autoNeedsOtReview = Boolean(
      clockOutAt && (crossedMidnight || afterCloseTolerance || exceededMaxDuration || legacyExcessiveOvertime)
    );
    const needsOvertimeReview = Boolean(clockOutAt && (Boolean(log.needsOvertimeReview) || autoNeedsOtReview));

    if (needsOvertimeReview && rawOvertimeMinutes === 0 && outMin !== null) {
      const endMinParsed = parseLocalHHmmToMinutes(scheduledEnd) ?? cfg.endMin;
      const thresholdMin = endMinParsed + 15;
      if (crossedMidnight) {
        rawOvertimeMinutes = Math.max(0, dayDiff * 1440 + outMin - thresholdMin);
      } else if (outMin > thresholdMin) {
        rawOvertimeMinutes = outMin - thresholdMin;
      }
    }

    let overtimeReviewReason = String(log.overtimeReviewReason || '').trim();
    if (needsOvertimeReview && !overtimeReviewReason) {
      const reasons = [];
      if (crossedMidnight) reasons.push(`Logout lintas hari (${date} → ${clockOutDate} ${clockOutLocalTime})`);
      else if (afterCloseTolerance) reasons.push(`Logout melewati batas tutup toko ${SHOP_OPERATIONAL_HOURS.validLoginEnd} (${clockOutLocalTime})`);
      if (exceededMaxDuration) {
        const hrsText = (workDurationMinutes / 60).toFixed(1).replace('.', ',');
        reasons.push(`Durasi kerja ${hrsText} jam melebihi batas ${SHOP_OPERATIONAL_HOURS.maxNormalWorkDurationHours} jam`);
      }
      if (!reasons.length && legacyExcessiveOvertime) {
        reasons.push(`Durasi lembur tercatat +${rawOvertimeMinutes} menit perlu verifikasi`);
      }
      overtimeReviewReason = reasons.join(' • ');
    }

    const rawRevStatus = String(log.overtimeReviewStatus || '').trim().toUpperCase();
    let overtimeReviewStatus = 'NONE';
    if (needsOvertimeReview) {
      overtimeReviewStatus = ['APPROVED', 'REJECTED', 'PENDING'].includes(rawRevStatus) ? rawRevStatus : 'PENDING';
    }

    const overtimeApprovedMinutes =
      log.overtimeApprovedMinutes !== undefined && log.overtimeApprovedMinutes !== null && log.overtimeApprovedMinutes !== ''
        ? Math.max(0, Math.round(Number(log.overtimeApprovedMinutes) || 0))
        : null;

    const outStatusRaw = String(log.clockOutStatus || '').trim();
    let clockOutStatus = clockOutAt
      ? (['Normal', 'Pulang Awal', 'Lembur', 'Perlu Review Lembur'].includes(outStatusRaw) ? outStatusRaw : 'Normal')
      : '';
    let overtimeMinutes = storedOvertime;

    if (needsOvertimeReview) {
      if (overtimeReviewStatus === 'APPROVED') {
        overtimeMinutes = overtimeApprovedMinutes !== null ? overtimeApprovedMinutes : rawOvertimeMinutes;
        clockOutStatus = overtimeMinutes > 0 ? 'Lembur' : 'Normal';
      } else if (overtimeReviewStatus === 'REJECTED') {
        overtimeMinutes = 0;
        clockOutStatus = 'Normal';
      } else {
        overtimeMinutes = 0;
        clockOutStatus = 'Perlu Review Lembur';
      }
    }

    return {
      id: String(log.id || uid('att')),
      date,
      cashierId: String(log.cashierId || '').trim(),
      cashierName: String(log.cashierName || 'Kasir').trim() || 'Kasir',
      role: normalizeCashierRole(log.role),
      shiftType,
      scheduledStart,
      scheduledEnd,
      clockInAt,
      clockInLocalTime,
      clockInStatus,
      isClockInAnomaly,
      clockInAnomalyReason,
      anomalyApproved,
      anomalyApprovedBy: String(log.anomalyApprovedBy || '').trim(),
      anomalyApprovedAt: log.anomalyApprovedAt ? String(log.anomalyApprovedAt) : null,
      lateMinutes: isClockInAnomaly ? 0 : Math.max(0, Math.round(Number(log.lateMinutes) || 0)),
      earlyMinutes: Math.max(0, Math.round(Number(log.earlyMinutes) || 0)),
      clockOutAt,
      clockOutLocalTime,
      clockOutStatus,
      earlyLeaveMinutes: Math.max(0, Math.round(Number(log.earlyLeaveMinutes) || 0)),
      overtimeMinutes,
      rawOvertimeMinutes,
      workDurationMinutes,
      needsOvertimeReview,
      overtimeReviewStatus,
      overtimeReviewReason,
      overtimeApprovedMinutes,
      overtimeReviewedBy: String(log.overtimeReviewedBy || '').trim(),
      overtimeReviewedAt: log.overtimeReviewedAt ? String(log.overtimeReviewedAt) : null,
      overtimeFormulaVersion: Math.max(1, Math.round(Number(log.overtimeFormulaVersion) || 1)),
      earlyLeaveReason: String(log.earlyLeaveReason || '').trim(),
      shiftId: String(log.shiftId || '').trim(),
      note: String(log.note || '').trim(),
      status: clockOutAt ? 'completed' : 'active',
    };
  }

  function normalizeActiveCashierSession(sess) {
    if (!sess || typeof sess !== 'object') return null;
    const cashierName = String(sess.cashierName || '').trim();
    if (!cashierName) return null;
    const role = normalizeCashierRole(sess.role);
    const shiftType = normalizeShiftType(sess.shiftType);
    const username = sanitizeUsername(sess.username, cashierName);
    const jabatan = String(sess.jabatan || '').trim() || getDefaultJabatanByRole(role, shiftType);
    return {
      cashierId: String(sess.cashierId || '').trim(),
      username,
      cashierName,
      role,
      jabatan,
      shiftType,
      clockInAt: String(sess.clockInAt || new Date().toISOString()),
      clockInLocalTime: /^\d{2}:\d{2}$/.test(String(sess.clockInLocalTime || '').trim())
        ? String(sess.clockInLocalTime).trim()
        : formatLocalHHmm(sess.clockInAt || new Date()),
      clockInStatus: ['Tepat Waktu', 'Terlambat', 'Masuk Awal', 'Anomali'].includes(String(sess.clockInStatus || '').trim())
        ? String(sess.clockInStatus).trim()
        : 'Tepat Waktu',
      lateMinutes: Math.max(0, Math.round(Number(sess.lateMinutes) || 0)),
      attendanceLogId: String(sess.attendanceLogId || '').trim(),
      shiftId: String(sess.shiftId || '').trim(),
    };
  }

  function normalizeShiftHandoverRecord(h) {
    if (!h || typeof h !== 'object') return null;
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const handoverAt = String(h.handoverAt || new Date().toISOString());
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(h.date || '').trim())
      ? String(h.date).trim()
      : localDateIso(handoverAt);
    const handoverLocalTime = /^\d{2}:\d{2}$/.test(String(h.handoverLocalTime || '').trim())
      ? String(h.handoverLocalTime).trim()
      : formatLocalHHmm(handoverAt);
    return {
      id: String(h.id || uid('hnd')),
      date,
      handoverAt,
      handoverLocalTime,
      inHandoverWindow: Boolean(h.inHandoverWindow),
      outgoingCashierId: String(h.outgoingCashierId || '').trim(),
      outgoingCashierName: String(h.outgoingCashierName || '').trim(),
      outgoingShiftType: h.outgoingShiftType ? normalizeShiftType(h.outgoingShiftType) : 'Shift 1',
      outgoingClockInTime: String(h.outgoingClockInTime || '').trim(),
      outgoingClockOutTime:
        String(h.outgoingClockOutStatus || '') === 'Aktif'
          ? String(h.outgoingClockOutTime || '').trim()
          : String(h.outgoingClockOutTime || handoverLocalTime).trim(),
      outgoingClockOutStatus: ['Aktif', 'Normal', 'Pulang Awal', 'Lembur'].includes(String(h.outgoingClockOutStatus || ''))
        ? String(h.outgoingClockOutStatus)
        : 'Normal',
      outgoingEarlyLeaveMinutes: Math.max(0, Math.round(Number(h.outgoingEarlyLeaveMinutes) || 0)),
      outgoingEarlyReason: String(h.outgoingEarlyReason || '').trim(),
      outgoingAttendanceLogId: String(h.outgoingAttendanceLogId || '').trim(),
      outgoingShiftId: String(h.outgoingShiftId || '').trim(),
      outgoingShiftNo: String(h.outgoingShiftNo || '').trim(),
      incomingCashierId: String(h.incomingCashierId || '').trim(),
      incomingCashierName: String(h.incomingCashierName || '').trim(),
      incomingShiftType: h.incomingShiftType ? normalizeShiftType(h.incomingShiftType) : 'Shift 2',
      incomingClockInTime: String(h.incomingClockInTime || handoverLocalTime).trim(),
      incomingClockInStatus: ['Tepat Waktu', 'Terlambat', 'Masuk Awal'].includes(String(h.incomingClockInStatus || ''))
        ? String(h.incomingClockInStatus)
        : 'Tepat Waktu',
      incomingLateMinutes: Math.max(0, Math.round(Number(h.incomingLateMinutes) || 0)),
      incomingShiftId: String(h.incomingShiftId || '').trim(),
      incomingShiftNo: String(h.incomingShiftNo || '').trim(),
      expectedDrawerCash: Math.max(0, round2(h.expectedDrawerCash)),
      handedDrawerCash: Math.max(0, round2(h.handedDrawerCash)),
      depositAmount: Math.max(0, round2(h.depositAmount)),
      drawerVariance: round2(h.drawerVariance),
      handedDenominationBreakdown: normalizeDenomBreakdown(h.handedDenominationBreakdown),
      handedDenominationAmounts: normalizeDenomAmounts(h.handedDenominationAmounts),
      handedDenominationValidation: normalizeDenomValidation(h.handedDenominationValidation),
      heldCount: Math.max(0, Math.round(Number(h.heldCount) || 0)),
      autoHeldCart: Boolean(h.autoHeldCart),
      receivablesCount: Math.max(0, Math.round(Number(h.receivablesCount) || 0)),
      receivablesTotal: Math.max(0, round2(h.receivablesTotal)),
      overdueReceivablesCount: Math.max(0, Math.round(Number(h.overdueReceivablesCount) || 0)),
      note: String(h.note || '').trim(),
    };
  }

  const DEFAULT_SHIFT_TEMPLATES = [
    {
      id: 'shift_1',
      code: 'Shift 1',
      name: 'Shift 1',
      start: '07:00',
      end: '15:00',
      clockInStart: '06:45',
      clockInMax: '07:00',
      colorKey: 's1',
      isOff: false,
      isFlexible: false,
      isFull: false,
      active: true,
      sortOrder: 1,
    },
    {
      id: 'shift_2',
      code: 'Shift 2',
      name: 'Shift 2',
      start: '14:00',
      end: '22:00',
      clockInStart: '13:45',
      clockInMax: '14:00',
      colorKey: 's2',
      isOff: false,
      isMiddle: false,
      isFlexible: false,
      isFull: false,
      active: true,
      sortOrder: 2,
    },
    {
      id: 'shift_middle',
      code: 'Shift Middle',
      name: 'Shift Middle',
      start: '11:00',
      end: '19:00',
      clockInStart: '10:45',
      clockInMax: '11:00',
      colorKey: 'mid',
      isOff: false,
      isMiddle: true,
      isFlexible: false,
      isFull: false,
      active: true,
      sortOrder: 3,
    },
    {
      id: 'flexible',
      code: 'Fleksibel',
      name: 'Shift Fleksibel',
      start: '07:00',
      end: '15:00',
      clockInStart: '06:45',
      clockInMax: '22:00',
      colorKey: 'flex',
      isOff: false,
      isMiddle: false,
      isFlexible: true,
      isFull: false,
      active: true,
      sortOrder: 4,
    },
    {
      id: 'shift_full',
      code: 'Shift Full',
      name: 'Shift Full',
      start: '07:00',
      end: '22:00',
      clockInStart: '06:45',
      clockInMax: '07:00',
      colorKey: 'custom',
      isOff: false,
      isMiddle: false,
      isFlexible: false,
      isFull: true,
      active: true,
      sortOrder: 5,
    },
    {
      id: 'off',
      code: 'Libur',
      name: 'Libur / Off',
      start: '',
      end: '',
      clockInStart: '',
      clockInMax: '',
      colorKey: 'off',
      isOff: true,
      isMiddle: false,
      isFlexible: false,
      isFull: false,
      active: true,
      sortOrder: 6,
    },
  ];

  function getWeekMondayIso(baseDateInput = todayIso()) {
    const baseStr = String(baseDateInput || todayIso()).slice(0, 10);
    const parts = baseStr.split('-').map(Number);
    const d =
      parts.length === 3 && parts.every((n) => Number.isFinite(n))
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date();
    const dow = d.getDay(); // 0=Sun, 1=Mon, ...
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    d.setDate(d.getDate() + diffToMon);
    return localDateIso(d);
  }

  function addDaysToIso(baseDateInput, daysOffset = 0) {
    const baseStr = String(baseDateInput || todayIso()).slice(0, 10);
    const parts = baseStr.split('-').map(Number);
    const d =
      parts.length === 3 && parts.every((n) => Number.isFinite(n))
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date();
    d.setDate(d.getDate() + Math.round(Number(daysOffset) || 0));
    return localDateIso(d);
  }

  function getDaysInMonth(year, month1Based) {
    const y = Number(year);
    const m = Number(month1Based);
    if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return 30;
    return new Date(y, m, 0).getDate();
  }

  function addMonthsToIso(baseDateInput, monthsOffset = 0) {
    const baseStr = String(baseDateInput || todayIso()).slice(0, 10);
    const parts = baseStr.split('-').map(Number);
    const y = parts.length === 3 && Number.isFinite(parts[0]) ? parts[0] : new Date().getFullYear();
    const m = parts.length === 3 && Number.isFinite(parts[1]) ? parts[1] - 1 : new Date().getMonth();
    const d = parts.length === 3 && Number.isFinite(parts[2]) ? parts[2] : new Date().getDate();
    const targetMonthDate = new Date(y, m + Math.round(Number(monthsOffset) || 0), 1);
    const maxDay = getDaysInMonth(targetMonthDate.getFullYear(), targetMonthDate.getMonth() + 1);
    const clampedDay = Math.min(Math.max(1, d), maxDay);
    return localDateIso(new Date(targetMonthDate.getFullYear(), targetMonthDate.getMonth(), clampedDay));
  }

  function getMonthDaysMeta(anchorInput = todayIso()) {
    const str = String(anchorInput || todayIso()).trim();
    const ymMatch = str.match(/^(\d{4})-(\d{2})/);
    const now = new Date();
    const year = ymMatch ? Number(ymMatch[1]) : now.getFullYear();
    const month = ymMatch ? Math.min(12, Math.max(1, Number(ymMatch[2]))) : now.getMonth() + 1;
    const daysCount = getDaysInMonth(year, month);
    const todayStr = todayIso();
    const shortMap = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const fullMap = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const monthNames = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
    ];
    const days = [];
    for (let dayNum = 1; dayNum <= daysCount; dayNum += 1) {
      const dt = new Date(year, month - 1, dayNum);
      const dow = dt.getDay();
      const dateIso = localDateIso(dt);
      days.push({
        date: dateIso,
        dayNum,
        dayShort: shortMap[dow],
        dayFull: fullMap[dow],
        isToday: dateIso === todayStr,
        isWeekend: dow === 0 || dow === 6,
      });
    }
    return {
      year,
      month,
      monthIso: `${year}-${String(month).padStart(2, '0')}`,
      monthLabel: `${monthNames[month - 1]} ${year}`,
      daysCount,
      days,
    };
  }

  function getShortShiftCode(shiftCode, template = null) {
    const raw = String(shiftCode || '').trim();
    if (!raw) return '-';
    const lower = raw.toLowerCase();
    if (template?.isOff || lower === 'libur' || lower === 'off') return 'OFF';
    if (raw === 'Shift 1' || lower === 'shift 1') return 'S1';
    if (raw === 'Shift 2' || lower === 'shift 2') return 'S2';
    if (
      template?.id === 'shift_middle' ||
      template?.isMiddle ||
      lower === 'shift middle' ||
      lower === 'middle' ||
      lower === 'mid'
    ) {
      return 'MID';
    }
    if (template?.id === 'shift_full' || template?.isFull || lower === 'shift full' || lower === 'full') return 'FULL';
    if (template?.id === 'flexible' || template?.isFlexible || lower === 'fleksibel' || lower === 'shift fleksibel') return 'FLX';
    const words = raw.replace(/^shift\s+/i, '').trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return (words[0] || raw).slice(0, 3).toUpperCase();
  }

  function normalizeShiftTemplateRecord(raw, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const rawCode = String(raw.code || raw.name || `Pola ${idx + 1}`).trim();
    if (!rawCode) return null;
    const rawId = String(raw.id || `tpl_${rawCode.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`).trim();
    const lowerCode = rawCode.toLowerCase();
    const isOff = Boolean(raw.isOff) || rawId === 'off' || lowerCode === 'libur' || lowerCode === 'off';
    const isMiddle =
      !isOff &&
      (Boolean(raw.isMiddle) ||
        rawId === 'shift_middle' ||
        lowerCode === 'shift middle' ||
        lowerCode === 'middle' ||
        lowerCode === 'mid');
    const isFull =
      !isOff &&
      !isMiddle &&
      (Boolean(raw.isFull) || rawId === 'shift_full' || lowerCode === 'shift full' || lowerCode === 'full');
    const isFlexible =
      !isOff &&
      !isMiddle &&
      !isFull &&
      (Boolean(raw.isFlexible) || rawId === 'flexible' || lowerCode === 'fleksibel' || lowerCode === 'shift fleksibel');
    const validColors = ['s1', 's2', 'mid', 'flex', 'custom', 'off'];
    const defaultColor = isOff
      ? 'off'
      : rawCode === 'Shift 1'
        ? 's1'
        : rawCode === 'Shift 2'
          ? 's2'
          : isMiddle
            ? 'mid'
            : isFlexible
              ? 'flex'
              : 'custom';
    const colorKey = validColors.includes(raw.colorKey) ? raw.colorKey : defaultColor;
    const normTime = (v, fallback) => {
      if (isOff) return '';
      const s = String(v || '').trim();
      return /^\d{2}:\d{2}$/.test(s) ? s : fallback;
    };
    let cleanName = String(raw.name || rawCode).trim();
    if (rawId === 'shift_1' && cleanName === 'Shift 1 (Pagi–Sore)') cleanName = 'Shift 1';
    if (rawId === 'shift_2' && cleanName === 'Shift 2 (Siang–Malam)') cleanName = 'Shift 2';
    if (rawId === 'shift_middle' && !cleanName) cleanName = 'Shift Middle';
    if (rawId === 'flexible' && cleanName === 'Shift Fleksibel / Full') cleanName = 'Shift Fleksibel';
    if (rawId === 'shift_full' && !cleanName) cleanName = 'Shift Full';
    const defaultStart = isMiddle ? '11:00' : '07:00';
    const defaultEnd = isMiddle ? '19:00' : isFull ? '22:00' : '15:00';
    return {
      id: rawId,
      code: rawCode,
      name: cleanName,
      start: normTime(raw.start, defaultStart),
      end: normTime(raw.end, defaultEnd),
      clockInStart: normTime(raw.clockInStart, normTime(raw.start, defaultStart)),
      clockInMax: normTime(raw.clockInMax, normTime(raw.start, defaultStart)),
      colorKey,
      isOff,
      isMiddle,
      isFlexible,
      isFull,
      active: raw.active !== false,
      sortOrder: Number.isFinite(Number(raw.sortOrder)) ? Number(raw.sortOrder) : idx + 1,
    };
  }

  function normalizeScheduleSettings(raw, appSettings = null) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const rawTemplates = Array.isArray(src.templates) && src.templates.length ? src.templates : DEFAULT_SHIFT_TEMPLATES;
    const byId = new Map();
    rawTemplates.forEach((tpl, idx) => {
      const norm = normalizeShiftTemplateRecord(tpl, idx);
      if (norm) byId.set(norm.id, norm);
    });
    const hadShiftFull = byId.has('shift_full');
    const hadShiftMiddle = byId.has('shift_middle');
    DEFAULT_SHIFT_TEMPLATES.forEach((defTpl, idx) => {
      if (!byId.has(defTpl.id)) {
        byId.set(defTpl.id, normalizeShiftTemplateRecord(defTpl, idx));
      }
    });
    // Migrasi bersih urutan 6 pola inti: Shift 1 -> Shift 2 -> Shift Middle -> Shift Fleksibel -> Shift Full -> Libur / Off
    if (!hadShiftMiddle || !hadShiftFull) {
      const coreOrder = { shift_1: 1, shift_2: 2, shift_middle: 3, flexible: 4, shift_full: 5, off: 6 };
      Object.keys(coreOrder).forEach((cid) => {
        if (byId.has(cid)) {
          byId.get(cid).sortOrder = coreOrder[cid];
        }
      });
    }
    const templates = Array.from(byId.values()).sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99));
    const graceDefault = Number.isFinite(Number(appSettings?.overtimeGraceMinutes))
      ? Math.max(0, Math.round(Number(appSettings.overtimeGraceMinutes)))
      : 15;
    return {
      clockInToleranceMinutes: Number.isFinite(Number(src.clockInToleranceMinutes))
        ? Math.max(0, Math.min(120, Math.round(Number(src.clockInToleranceMinutes))))
        : 15,
      overtimeGraceMinutes: Number.isFinite(Number(src.overtimeGraceMinutes))
        ? Math.max(0, Math.min(180, Math.round(Number(src.overtimeGraceMinutes))))
        : graceDefault,
      handoverStart: /^\d{2}:\d{2}$/.test(String(src.handoverStart || '')) ? String(src.handoverStart) : '13:45',
      handoverEnd: /^\d{2}:\d{2}$/.test(String(src.handoverEnd || '')) ? String(src.handoverEnd) : '15:00',
      strictClockIn: Boolean(src.strictClockIn),
      requireEarlyLeaveReason: src.requireEarlyLeaveReason !== false,
      autoAssignDefaultShift: src.autoAssignDefaultShift !== false,
      templates,
      updatedAt: src.updatedAt || null,
      updatedBy: String(src.updatedBy || '').trim(),
    };
  }

  function normalizeEmployeeRosterRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const date = String(raw.date || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const shiftCode = String(raw.shiftCode || 'Shift 1').trim() || 'Shift 1';
    const lowerShift = shiftCode.toLowerCase();
    const isOff = lowerShift === 'libur' || lowerShift === 'off';
    const isMiddle =
      !isOff && (lowerShift === 'shift middle' || lowerShift === 'middle' || lowerShift === 'mid' || raw.templateId === 'shift_middle');
    const isFull = !isOff && !isMiddle && (lowerShift === 'shift full' || lowerShift === 'full' || raw.templateId === 'shift_full');
    const defaultStart = isOff ? '' : isMiddle ? '11:00' : shiftCode === 'Shift 2' ? '14:00' : '07:00';
    const defaultEnd = isOff ? '' : isMiddle ? '19:00' : shiftCode === 'Shift 2' || isFull ? '22:00' : '15:00';
    const validStatuses = ['Terjadwal', 'Tukar Shift', 'Libur', 'Selesai'];
    const rawStatus = isOff ? 'Libur' : String(raw.status || 'Terjadwal').trim();
    const status = validStatuses.includes(rawStatus) ? rawStatus : isOff ? 'Libur' : 'Terjadwal';
    const role = normalizeCashierRole(raw.role || 'Kasir');
    return {
      id: String(raw.id || `ROS-${uid()}`).trim(),
      date,
      cashierId: String(raw.cashierId || '').trim(),
      employeeName: String(raw.employeeName || '').trim(),
      username: sanitizeUsername(raw.username || raw.employeeName || ''),
      role,
      jabatan: String(raw.jabatan || getDefaultJabatanByRole(role)).trim(),
      shiftCode: isOff ? 'Libur' : isMiddle ? 'Shift Middle' : isFull ? 'Shift Full' : shiftCode,
      templateId: String(
        raw.templateId ||
          (isOff
            ? 'off'
            : isMiddle
              ? 'shift_middle'
              : isFull
                ? 'shift_full'
                : shiftCode === 'Shift 2'
                  ? 'shift_2'
                  : lowerShift === 'fleksibel'
                    ? 'flexible'
                    : 'shift_1')
      ).trim(),
      startTime: isOff ? '' : /^\d{2}:\d{2}$/.test(String(raw.startTime || '')) ? String(raw.startTime) : defaultStart,
      endTime: isOff ? '' : /^\d{2}:\d{2}$/.test(String(raw.endTime || '')) ? String(raw.endTime) : defaultEnd,
      taskFocus: String(raw.taskFocus || (isOff ? 'Hari Libur Mingguan' : role === 'Owner' ? 'Supervisi & Keuangan' : role === 'Admin' ? 'Stok, PO & Kontrol Harga' : 'Kasir POS & Pelayanan')).trim(),
      note: String(raw.note || '').trim(),
      status,
      swappedWithName: String(raw.swappedWithName || '').trim(),
      updatedAt: raw.updatedAt || null,
      updatedBy: String(raw.updatedBy || '').trim(),
    };
  }

  function createDemoEmployeeRoster(cashiers, baseDateInput = todayIso(), opts = {}) {
    const list = Array.isArray(cashiers) ? cashiers.filter((c) => c && c.status !== 'Nonaktif') : [];
    if (!list.length) return [];
    const fullMonth = opts?.fullMonth !== false;
    let targetDates = [];
    if (fullMonth) {
      const monthMeta = getMonthDaysMeta(baseDateInput);
      targetDates = monthMeta.days.map((d) => d.date);
      // Ensure full current week is also covered if baseDateInput sits near month boundary
      const mondayIso = getWeekMondayIso(baseDateInput);
      const monParts = mondayIso.split('-').map(Number);
      const monDt = new Date(monParts[0], monParts[1] - 1, monParts[2]);
      const seen = new Set(targetDates);
      for (let d = 0; d < 7; d += 1) {
        const iso = localDateIso(new Date(monDt.getFullYear(), monDt.getMonth(), monDt.getDate() + d));
        if (!seen.has(iso)) {
          seen.add(iso);
          targetDates.push(iso);
        }
      }
      targetDates.sort();
    } else {
      const mondayIso = getWeekMondayIso(baseDateInput);
      const baseParts = mondayIso.split('-').map(Number);
      const monDate = new Date(baseParts[0], baseParts[1] - 1, baseParts[2]);
      for (let d = 0; d < 7; d += 1) {
        targetDates.push(localDateIso(new Date(monDate.getFullYear(), monDate.getMonth(), monDate.getDate() + d)));
      }
    }
    const records = [];
    list.forEach((emp, empIdx) => {
      const defShift = normalizeShiftType(emp.shift_default || 'Shift 1');
      const role = normalizeCashierRole(emp.role || 'Kasir');
      // Deterministic weekday rest day: Kasir/Admin staggered (e.g. Wed, Thu, Fri...), Owner always active/fleksibel
      const restDow = role === 'Owner' ? -1 : ((empIdx + 3) % 7);
      targetDates.forEach((dateIso) => {
        const parts = dateIso.split('-').map(Number);
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        const isOff = dt.getDay() === restDow;
        const shiftCode = isOff ? 'Libur' : defShift;
        const tpl = DEFAULT_SHIFT_TEMPLATES.find((t) => t.code === shiftCode) || DEFAULT_SHIFT_TEMPLATES[0];
        records.push(
          normalizeEmployeeRosterRecord({
            id: `ROS-${dateIso.replace(/-/g, '')}-${emp.id || empIdx + 1}`,
            date: dateIso,
            cashierId: emp.id || '',
            employeeName: emp.nama,
            username: emp.username,
            role,
            jabatan: emp.jabatan || getDefaultJabatanByRole(role),
            shiftCode: tpl.code,
            templateId: tpl.id,
            startTime: tpl.start,
            endTime: tpl.end,
            taskFocus: tpl.isOff
              ? 'Hari Libur Mingguan'
              : role === 'Owner'
                ? 'Supervisi Operasional & Laporan'
                : role === 'Admin'
                  ? 'Kontrol Stok, PO & Penerimaan'
                  : tpl.code === 'Shift 2'
                    ? 'Kasir POS Sore & Tutup Shift'
                    : 'Kasir POS Pagi & Kebersihan Rak',
            note: '',
            status: tpl.isOff ? 'Libur' : 'Terjadwal',
            updatedAt: new Date().toISOString(),
            updatedBy: 'Sistem',
          })
        );
      });
    });
    return records.filter(Boolean);
  }

  function getDefaultSettings() {
    return {
      storeName: 'WOLU WOLU PET STORE',
      storeAddress: 'Wolu Wolu Pet Store (@woluwolupetindo)',
      defaultOfficer: 'Budi Santoso',
      cashierName: 'Budi',
      activeCashierId: '',
      activeUsername: '',
      activeJabatan: 'Kasir',
      activeRole: 'cashier',
      strictShiftEntryRule: false,
      requireEarlyLeaveReason: false,
      overtimeGraceMinutes: 15,
      targetCoverDays: 14,
      safetyBufferDays: 3,
      overstockThresholdPct: 115,
      expiryWarningDays: 60,
      defaultPackagingCost: 500,
      resellerMinItems: 4,
      resellerMinTotal: 250000,
      resellerDiscountPerPcs: 500,
      geminiApiKey: '',
      geminiModel: 'gemini-2.5-flash',
      printerPaperSize: '58mm',
      printerMethod: 'browser',
      printerAutoPrint: true,
      printerCopies: 1,
      printerFooterText: 'Terima kasih sudah berbelanja di Wolu Wolu Pet Store! Barang yang sudah dibeli tidak dapat ditukar.',
      printerShowLogo: true,
      printerShowCashier: true,
      printerShowDiscountDetail: true,
      printerAutoCutFeed: true,
      printerCodepage: 'pc437',
      printerLineWidth: 0,
      printerLogoMaxWidth: 0,
      securityAutoLogoutOnClose: true,
      securityLockOnHiddenTab: true,
      securityHiddenGraceMinutes: 30,
      securityIdleTimeoutMinutes: 30,
      securityExemptOwner: false,
    };
  }

  function createDemoSuppliers() {
    return [
      {
        id: 'sup_01',
        name: 'PT Petindo Makmur',
        contactPerson: 'Andi Wijaya',
        phone: '0811-2233-4455',
        leadTimeDays: 3,
        paymentTerms: 'Tempo 14 Hari',
        address: 'Jakarta Barat',
        notes: 'Distributor resmi Royal Canin, Pro Plan, & Ciao Churu',
      },
      {
        id: 'sup_02',
        name: 'PT Mars Petcare Dist',
        contactPerson: 'Siti Aminah',
        phone: '0812-9988-7766',
        leadTimeDays: 2,
        paymentTerms: 'Tempo 7 Hari',
        address: 'Bekasi',
        notes: 'Distributor Whiskas & Pedigree',
      },
      {
        id: 'sup_03',
        name: 'CV Sahabat Ternak',
        contactPerson: 'Hendra',
        phone: '0813-4567-8910',
        leadTimeDays: 3,
        paymentTerms: 'Cash / Transfer',
        address: 'Tangerang',
        notes: 'Pakan karungan & repack',
      },
      {
        id: 'sup_04',
        name: 'UD Karya Anabul',
        contactPerson: 'Dewi Lestari',
        phone: '0815-7766-5544',
        leadTimeDays: 2,
        paymentTerms: 'Cash / COD',
        address: 'Depok',
        notes: 'Pasir kucing, litter box, & kandang besi',
      },
      {
        id: 'sup_05',
        name: 'PT Medika Satwa',
        contactPerson: 'drh. Rian',
        phone: '0817-3344-5566',
        leadTimeDays: 4,
        paymentTerms: 'Tempo 14 Hari',
        address: 'Jakarta Selatan',
        notes: 'Vitamin, obat kutu, & suplemen hewan',
      },
      {
        id: 'sup_06',
        name: 'Agen Sumber Rezeki',
        contactPerson: 'Pak Jaya',
        phone: '0818-6655-4433',
        leadTimeDays: 2,
        paymentTerms: 'Cash / Promo Grosir',
        address: 'Bandung',
        notes: 'Spesialis pasir gumpal & promo beli 10 gratis 1',
      },
    ];
  }

  function createDemoCustomers() {
    return [
      {
        id: 'cust_umum',
        name: 'Pelanggan Umum',
        customerType: 'UMUM',
        shopName: '',
        shopAddress: '',
        phone: '',
        pointsBalance: 0,
      },
      {
        id: 'cust_member_1',
        name: 'Rina Kusuma',
        customerType: 'MEMBER',
        shopName: '',
        shopAddress: 'Jl. Melati No. 12',
        phone: '0812-3344-5500',
        pointsBalance: 120,
      },
      {
        id: 'cust_tengkulak_1',
        name: 'H. Ahmad',
        customerType: 'TENGKULAK',
        shopName: 'Toko Berkah Petshop',
        shopAddress: 'Pasar Minggu Blok C-4',
        phone: '0813-8899-0011',
        pointsBalance: 450,
      },
    ];
  }

  function createDemoProducts() {
    return [
      {
        id: 'p_01',
        sku: 'MK-RC-2KG',
        barcode: '3182550702195',
        name: 'Royal Canin Kitten 2kg',
        brand: 'Royal Canin',
        category: 'Dry Food',
        supplier: 'PT Petindo Makmur',
        unit: 'Pack',
        stock: 4,
        avgDailySales: 1.5,
        leadTimeDays: 3,
        safetyStock: '',
        targetCoverDays: '',
        costPrice: 245000,
        sellPrice: 295000,
        hppMethod: 'FEFO',
        pricingMode: 'TIER',
        tierPrices: { umum: 295000, member: 285000, reseller: 278000 },
        qtyTiers: [],
        units: [{ id: 'u_p01_1', unitName: 'Pack', conversionQty: 1, unitBarcode: '3182550702195', unitSellingPrice: 295000 }],
        isRepack: false,
        parentId: '',
        rack: 'Rak A-01',
        expiryDate: isoDateOffset(240),
        keywordsAi: 'rc, royal canin, kitten, df, dry food, 2kg',
        notes: 'Best seller dry food kitten',
      },
      {
        id: 'p_02',
        sku: 'MK-WH-POUCH',
        barcode: '8853301100215',
        name: 'Whiskas Pouch Tuna 85g',
        brand: 'Whiskas',
        category: 'Wet Food',
        supplier: 'PT Mars Petcare Dist',
        unit: 'Pcs',
        stock: 64,
        avgDailySales: 12,
        leadTimeDays: 2,
        safetyStock: 24,
        targetCoverDays: 14,
        costPrice: 6200,
        sellPrice: 7500,
        hppMethod: 'FEFO',
        pricingMode: 'UNIT',
        tierPrices: { umum: 7500, member: 7200, reseller: 7000 },
        qtyTiers: [{ minQty: 24, price: 6900 }],
        units: [
          { id: 'u_p02_1', unitName: 'Pcs', conversionQty: 1, unitBarcode: '8853301100215', unitSellingPrice: 7500 },
          { id: 'u_p02_2', unitName: 'Dus (24 Pcs)', conversionQty: 24, unitBarcode: '8853301100222', unitSellingPrice: 165000 },
        ],
        isRepack: false,
        parentId: '',
        rack: 'Rak B-03',
        expiryDate: isoDateOffset(190),
        keywordsAi: 'wf, wet food, whiskas, pouch, tuna, 85gr, 80gr',
        notes: 'Bisa jual per Pcs atau per Dus isi 24',
      },
      {
        id: 'p_03',
        sku: 'MK-BLT-20KG',
        barcode: '899123450001',
        name: 'Bolt Cat Tuna Donat 20kg (Karung)',
        brand: 'Bolt',
        category: 'Dry Food',
        supplier: 'CV Sahabat Ternak',
        unit: 'Karung',
        stock: 4,
        avgDailySales: 0.8,
        leadTimeDays: 3,
        safetyStock: 3,
        targetCoverDays: 14,
        costPrice: 365000,
        sellPrice: 430000,
        hppMethod: 'FEFO',
        pricingMode: 'SINGLE',
        tierPrices: { umum: 430000, member: 420000, reseller: 410000 },
        qtyTiers: [],
        units: [{ id: 'u_p03_1', unitName: 'Karung', conversionQty: 1, unitBarcode: '899123450001', unitSellingPrice: 430000 }],
        isRepack: false,
        parentId: '',
        rack: 'Gudang B-01',
        expiryDate: isoDateOffset(160),
        keywordsAi: 'bolt, tuna, karung, 20kg, df, dry food',
        notes: 'Karung induk untuk Auto-Repack 1kg & penjualan karungan',
      },
      {
        id: 'p_03r',
        sku: 'ITM001',
        barcode: '899123450012',
        name: 'Bolt Tuna 1kg (Repack)',
        brand: 'Bolt',
        category: 'Dry Food',
        supplier: 'CV Sahabat Ternak',
        unit: 'Bks',
        stock: 18,
        avgDailySales: 4.2,
        leadTimeDays: 1,
        safetyStock: 8,
        targetCoverDays: 14,
        costPrice: 18750,
        sellPrice: 22000,
        hppMethod: 'FEFO',
        pricingMode: 'QTY_TIER',
        tierPrices: { umum: 22000, member: 21500, reseller: 21000 },
        qtyTiers: [
          { minQty: 5, price: 21500 },
          { minQty: 10, price: 20500 },
        ],
        units: [{ id: 'u_p03r_1', unitName: 'Bks', conversionQty: 1, unitBarcode: '899123450012', unitSellingPrice: 22000 }],
        isRepack: true,
        parentId: 'p_03',
        rack: 'Rak A-01',
        expiryDate: isoDateOffset(160),
        keywordsAi: 'bolt, tuna, 1kg, sekilo, 2 kilo, repack, ecer, df',
        notes: 'Hasil pecah karung dari Bolt Cat Tuna 20kg',
      },
      {
        id: 'p_curah',
        sku: 'ITM002',
        barcode: '200000000105',
        name: 'Pakan Curah Salmon (Timbang)',
        brand: 'Curah',
        category: 'Dry Food',
        supplier: 'CV Sahabat Ternak',
        unit: 'Kg',
        stock: 14.5,
        avgDailySales: 2.5,
        leadTimeDays: 2,
        safetyStock: 5,
        targetCoverDays: 14,
        costPrice: 32000,
        sellPrice: 40000,
        hppMethod: 'AVERAGE',
        pricingMode: 'SINGLE',
        tierPrices: { umum: 40000, member: 39000, reseller: 38000 },
        qtyTiers: [],
        units: [{ id: 'u_curah_1', unitName: 'Kg', conversionQty: 1, unitBarcode: '200000000105', unitSellingPrice: 40000 }],
        isRepack: true,
        parentId: '',
        rack: 'Rak A-02',
        expiryDate: isoDateOffset(120),
        keywordsAi: 'curah, salmon, timbang, 500gr, 0.5, kilo, df',
        notes: 'Mendukung qty desimal (mis. 0.5 kg atau 0.75 kg)',
      },
      {
        id: 'p_04',
        sku: 'MK-PRO-15',
        barcode: '885012500412',
        name: 'Pro Plan Adult Salmon 1.5kg',
        brand: 'Pro Plan',
        category: 'Dry Food',
        supplier: 'PT Petindo Makmur',
        unit: 'Pack',
        stock: 28,
        avgDailySales: 0.5,
        leadTimeDays: 3,
        safetyStock: 2,
        targetCoverDays: 14,
        costPrice: 185000,
        sellPrice: 225000,
        hppMethod: 'FEFO',
        pricingMode: 'SINGLE',
        tierPrices: { umum: 225000, member: 220000, reseller: 215000 },
        qtyTiers: [],
        units: [],
        isRepack: false,
        parentId: '',
        rack: 'Rak A-03',
        expiryDate: isoDateOffset(45),
        keywordsAi: 'proplan, pro plan, salmon, 1.5kg, df',
        notes: 'Stok berlebih + mendekati expired (30-60 hari)',
      },
      {
        id: 'p_07',
        sku: 'PS-TOF-7L',
        barcode: '899701230077',
        name: 'Tofu Cat Litter Lavender 7L',
        brand: 'Tofu Litter',
        category: 'Pasir & Kebersihan',
        supplier: 'UD Karya Anabul',
        unit: 'Pack',
        stock: 11,
        avgDailySales: 3.5,
        leadTimeDays: 2,
        safetyStock: 10,
        targetCoverDays: 14,
        costPrice: 38000,
        sellPrice: 52000,
        hppMethod: 'FEFO',
        pricingMode: 'SINGLE',
        tierPrices: { umum: 52000, member: 50000, reseller: 48000 },
        qtyTiers: [],
        units: [],
        isRepack: false,
        parentId: '',
        rack: 'Rak C-01',
        expiryDate: '',
        keywordsAi: 'pasir, tofu, lavender, wangi, 7l, litter',
        notes: 'Fast moving weekend',
      },
      {
        id: 'p_08',
        sku: 'PS-KOPI-10L',
        barcode: '899701230088',
        name: 'Pasir Bentonite Gumpal Kopi 10L',
        brand: 'Markotops',
        category: 'Pasir & Kebersihan',
        supplier: 'Agen Sumber Rezeki',
        unit: 'Sak',
        stock: 9,
        avgDailySales: 3.2,
        leadTimeDays: 2,
        safetyStock: 6,
        targetCoverDays: 14,
        costPrice: 34090,
        sellPrice: 45000,
        hppMethod: 'FEFO',
        pricingMode: 'SINGLE',
        tierPrices: { umum: 45000, member: 44000, reseller: 43000 },
        qtyTiers: [],
        units: [],
        isRepack: false,
        parentId: '',
        rack: 'Gudang C-02',
        expiryDate: '',
        keywordsAi: 'pasir, gumpal, kopi, coffee, 10l, bentonite',
        notes: 'Agen Sumber Rezeki punya promo Beli 10 Gratis 1',
      },
      {
        id: 'p_10',
        sku: 'VT-DRM-50ML',
        barcode: '400722103451',
        name: 'Obat Tetes Kutu Revolution Cat',
        brand: 'Zoetis',
        category: 'Vitamin & Obat',
        supplier: 'PT Medika Satwa',
        unit: 'Pcs',
        stock: 4,
        avgDailySales: 1.2,
        leadTimeDays: 4,
        safetyStock: 4,
        targetCoverDays: 14,
        costPrice: 82000,
        sellPrice: 115000,
        hppMethod: 'FEFO',
        pricingMode: 'SINGLE',
        tierPrices: { umum: 115000, member: 112000, reseller: 110000 },
        qtyTiers: [],
        units: [],
        isRepack: false,
        parentId: '',
        rack: 'Etalase Kasir',
        expiryDate: isoDateOffset(25),
        keywordsAi: 'obat kutu, tetes kutu, revolution, vitamin',
        notes: 'Mendekati expired (< 30 hari), prioritaskan promo!',
      },
      {
        id: 'p_13',
        sku: 'AK-KLG-LNC',
        barcode: '899441122001',
        name: 'Kalung Kucing Lonceng Adjustable',
        brand: 'PetStar',
        category: 'Aksesoris',
        supplier: 'UD Karya Anabul',
        unit: 'Pcs',
        stock: 25,
        avgDailySales: 0.25,
        leadTimeDays: 2,
        safetyStock: 2,
        targetCoverDays: 14,
        costPrice: 6500,
        sellPrice: 12000,
        hppMethod: 'LAST',
        pricingMode: 'SINGLE',
        tierPrices: { umum: 12000, member: 11500, reseller: 11000 },
        qtyTiers: [],
        units: [],
        isRepack: false,
        parentId: '',
        rack: 'Rak D-02',
        expiryDate: '',
        keywordsAi: 'kalung, lonceng, aksesoris, kucing',
        notes: 'Slow moving (Kelas C)',
      },
      {
        id: 'p_16',
        sku: 'SN-CHU-TNA',
        barcode: '4901133718410',
        name: 'Ciao Churu Snack Kucing Tuna (4x14g)',
        brand: 'Inaba',
        category: 'Snack & Treats',
        supplier: 'PT Petindo Makmur',
        unit: 'Pack',
        stock: 6,
        avgDailySales: 4.0,
        leadTimeDays: 3,
        safetyStock: 10,
        targetCoverDays: 14,
        costPrice: 21000,
        sellPrice: 29000,
        hppMethod: 'FEFO',
        pricingMode: 'TIER',
        tierPrices: { umum: 29000, member: 28000, reseller: 27000 },
        qtyTiers: [],
        units: [],
        isRepack: false,
        parentId: '',
        rack: 'Etalase Kasir',
        expiryDate: isoDateOffset(140),
        keywordsAi: 'churu, ciao, snack, tuna, liquid, cat treat',
        notes: 'Fast moving di kasir',
      },
    ];
  }

  function createDemoBatches(products) {
    const batches = [];
    (products || []).forEach((p, idx) => {
      if (p.id === 'p_03r') {
        batches.push({
          id: 'bat_p03r_a',
          productId: 'p_03r',
          batchCode: 'BATCH-A1',
          expiryDate: isoDateOffset(95),
          initialQty: 10,
          remainingQty: 10,
          buyPrice: 18200,
          unitCost: 18200,
          supplierName: p.supplier || 'Tanpa Supplier',
          supplierId: p.supplierId || '',
          receivedAt: isoDateOffset(-20),
          createdAt: isoDateOffset(-20) + 'T08:00:00.000Z',
        });
        batches.push({
          id: 'bat_p03r_b',
          productId: 'p_03r',
          batchCode: 'BATCH-B2',
          expiryDate: isoDateOffset(160),
          initialQty: 8,
          remainingQty: 8,
          buyPrice: 18750,
          unitCost: 18750,
          supplierName: p.supplier || 'Tanpa Supplier',
          supplierId: p.supplierId || '',
          receivedAt: isoDateOffset(-5),
          createdAt: isoDateOffset(-5) + 'T08:00:00.000Z',
        });
      } else if ((Number(p.stock) || 0) > 0) {
        const initQty = Number(p.stock) || 0;
        const unitCost = Number(p.costPrice) || 0;
        batches.push({
          id: `bat_${p.id}_1`,
          productId: p.id,
          batchCode: `B-${String(idx + 1).padStart(2, '0')}A`,
          expiryDate: p.expiryDate || '',
          initialQty: initQty,
          remainingQty: initQty,
          buyPrice: unitCost,
          unitCost,
          supplierName: p.supplier || 'Tanpa Supplier',
          supplierId: p.supplierId || '',
          receivedAt: isoDateOffset(-10),
          createdAt: isoDateOffset(-10) + 'T08:00:00.000Z',
        });
      }
    });
    return batches;
  }

  function createDemoSupplierPrices() {
    return [
      {
        id: 'sp_01',
        supplierId: 'sup_06',
        supplierName: 'Agen Sumber Rezeki',
        productId: 'p_08',
        productName: 'Pasir Bentonite Gumpal Kopi 10L',
        buyPrice: 37500,
        minOrderQty: 10,
        bonusRule: 'Beli 10 gratis 1',
        bonusBuyQty: 10,
        bonusFreeQty: 1,
        effectiveUnitPrice: Math.round((37500 * 10) / 11),
        notes: 'Promo kulakan mingguan',
        updatedAt: todayIso(),
      },
      {
        id: 'sp_02',
        supplierId: 'sup_04',
        supplierName: 'UD Karya Anabul',
        productId: 'p_08',
        productName: 'Pasir Bentonite Gumpal Kopi 10L',
        buyPrice: 36000,
        minOrderQty: 5,
        bonusRule: 'Tanpa bonus',
        bonusBuyQty: 1,
        bonusFreeQty: 0,
        effectiveUnitPrice: 36000,
        notes: 'Harga reguler',
        updatedAt: todayIso(),
      },
      {
        id: 'sp_03',
        supplierId: 'sup_03',
        supplierName: 'CV Sahabat Ternak',
        productId: 'p_03',
        productName: 'Bolt Cat Tuna Donat 20kg (Karung)',
        buyPrice: 365000,
        minOrderQty: 5,
        bonusRule: 'Tanpa bonus',
        bonusBuyQty: 1,
        bonusFreeQty: 0,
        effectiveUnitPrice: 365000,
        notes: 'Harga terbaik karungan',
        updatedAt: todayIso(),
      },
      {
        id: 'sp_04',
        supplierId: 'sup_01',
        supplierName: 'PT Petindo Makmur',
        productId: 'p_03',
        productName: 'Bolt Cat Tuna Donat 20kg (Karung)',
        buyPrice: 378000,
        minOrderQty: 3,
        bonusRule: 'Tempo 14 Hari',
        bonusBuyQty: 1,
        bonusFreeQty: 0,
        effectiveUnitPrice: 378000,
        notes: 'Stok cadangan jika CV Sahabat Ternak kosong',
        updatedAt: todayIso(),
      },
    ];
  }

  function createDemoPurchases() {
    const dt = todayIso();
    return [
      {
        id: 'pur_demo_1',
        transactionNo: 'BL-' + dt.slice(0, 7).replace('-', '') + '-0001',
        purchaseDate: dt,
        supplierId: 'sup_01',
        supplierName: 'PT Petindo Makmur',
        invoiceNoteNo: 'INV-PT-99812',
        notes: 'Restok Dry Food & Churu',
        grandTotal: 1400000,
        createdBy: 'Admin',
        updatedBy: '-',
        items: [
          {
            productId: 'p_01',
            sku: 'MK-RC-2KG',
            name: 'Royal Canin Kitten 2kg',
            unitName: 'Pack',
            qty: 4,
            buyPrice: 245000,
            batchCode: 'B-01A',
            expiryDate: isoDateOffset(240),
            subtotal: 980000,
          },
          {
            productId: 'p_16',
            sku: 'SN-CHU-TNA',
            name: 'Ciao Churu Snack Kucing Tuna (4x14g)',
            unitName: 'Pack',
            qty: 20,
            buyPrice: 21000,
            batchCode: 'B-11A',
            expiryDate: isoDateOffset(140),
            subtotal: 420000,
          },
        ],
      },
    ];
  }

  function deriveSuppliersFromProducts(products) {
    const seen = {};
    const list = [];
    (products || []).forEach((p) => {
      const name = (p.supplier || '').trim();
      if (!name || name === 'Tanpa Supplier' || seen[name.toLowerCase()]) return;
      seen[name.toLowerCase()] = true;
      list.push({
        id: uid('sup'),
        name,
        contactPerson: '',
        phone: '',
        leadTimeDays: Math.max(0, Number(p.leadTimeDays) || 2),
        paymentTerms: 'Cash',
        address: '',
        notes: '',
      });
    });
    return list;
  }

  function normalizeProduct(p, idx = 0) {
    const sellPrice = Math.max(0, Number(p.sellPrice) || 0);
    const costPrice = Math.max(0, Number(p.costPrice) || 0);
    const unit = (p.unit || 'Pcs').trim();
    const rawUnits =
      Array.isArray(p.units) && p.units.length
        ? p.units
        : [
          {
            id: uid('u'),
            unitName: unit,
            conversionQty: 1,
            unitBarcode: p.barcode || p.sku || '',
            unitCostPrice: costPrice,
            unitSellingPrice: sellPrice,
          },
        ];
    const units = rawUnits.map((u, uIdx) => {
      const conv = uIdx === 0 ? 1 : Math.max(0.001, Number(u.conversionQty) || 1);
      const uCost =
        u.unitCostPrice !== undefined && u.unitCostPrice !== null && u.unitCostPrice !== ''
          ? Math.max(0, Number(u.unitCostPrice) || 0)
          : Math.round(costPrice * conv * 100) / 100;
      const uSell =
        u.unitSellingPrice !== undefined && u.unitSellingPrice !== null && u.unitSellingPrice !== ''
          ? Math.max(0, Number(u.unitSellingPrice) || 0)
          : Math.round(sellPrice * conv * 100) / 100;
      return Object.assign({}, u, {
        id: u.id || uid('u'),
        unitName: (u.unitName || (uIdx === 0 ? unit : 'Unit')).trim(),
        conversionQty: conv,
        unitBarcode: u.unitBarcode || '',
        unitCostPrice: uCost,
        unitSellingPrice: uSell,
      });
    });
    const allowRepack =
      p.allowRepack !== undefined
        ? Boolean(p.allowRepack)
        : units.length > 1 && units.some((u) => Number(u.conversionQty) > 1);
    const lowStockModeRaw = String(p.lowStockMode || '').trim().toLowerCase();
    const lowStockMode = ['manual', 'rop', 'hybrid'].includes(lowStockModeRaw) ? lowStockModeRaw : 'hybrid';
    const manualMinStock =
      p.manualMinStock !== null && p.manualMinStock !== undefined && p.manualMinStock !== '' && Number.isFinite(Number(p.manualMinStock))
        ? roundQty(Math.max(0, Number(p.manualMinStock)))
        : '';
    const lastOpnamePhysicalQty =
      p.lastOpnamePhysicalQty !== null &&
        p.lastOpnamePhysicalQty !== undefined &&
        p.lastOpnamePhysicalQty !== '' &&
        Number.isFinite(Number(p.lastOpnamePhysicalQty))
        ? roundQty(Math.max(0, Number(p.lastOpnamePhysicalQty)))
        : null;
    const lastOpnameSystemQty =
      p.lastOpnameSystemQty !== null &&
        p.lastOpnameSystemQty !== undefined &&
        p.lastOpnameSystemQty !== '' &&
        Number.isFinite(Number(p.lastOpnameSystemQty))
        ? roundQty(Math.max(0, Number(p.lastOpnameSystemQty)))
        : null;
    const lastOpnameVariance = Number.isFinite(Number(p.lastOpnameVariance)) ? roundQty(Number(p.lastOpnameVariance)) : 0;
    return Object.assign(
      {
        id: p.id || uid('prod'),
        sku: p.sku || `ITM${String(idx + 1).padStart(3, '0')}`,
        barcode: p.barcode || p.sku || `20000000${String(idx + 1).padStart(4, '0')}`,
        name: p.name || 'Produk Baru',
        brand: p.brand || (p.name ? p.name.split(' ')[0] : 'Umum'),
        category: p.category || 'Dry Food',
        supplier: p.supplier || 'Tanpa Supplier',
        unit,
        stock: roundQty(Math.max(0, Number(p.stock) || 0)),
        avgDailySales: Math.max(0, Number(p.avgDailySales) || 0),
        leadTimeDays: Math.max(0, Number(p.leadTimeDays) || 2),
        safetyStock: p.safetyStock ?? '',
        targetCoverDays: p.targetCoverDays ?? '',
        lowStockMode,
        manualMinStock,
        lastOpnameVerifiedAt: String(p.lastOpnameVerifiedAt || ''),
        lastOpnamePhysicalQty,
        lastOpnameSystemQty,
        lastOpnameVariance,
        lastOpnameBy: String(p.lastOpnameBy || ''),
        lastOpnameSyncedToStock: Boolean(p.lastOpnameSyncedToStock),
        costPrice,
        sellPrice,
        hppMethod: p.hppMethod || 'FEFO',
        pricingMode: p.pricingMode || 'SINGLE',
        flexiblePrice: Boolean(p.flexiblePrice),
        allowRepack,
        tierPrices: Object.assign(
          {
            umum: sellPrice,
            member: Math.max(0, sellPrice - 1000),
            reseller: Math.max(0, sellPrice - 500),
          },
          p.tierPrices || {}
        ),
        qtyTiers: PetStock.Planner?.parseQtyTiers ? PetStock.Planner.parseQtyTiers(p.qtyTiers, unit) : (Array.isArray(p.qtyTiers) ? p.qtyTiers : []),
        units,
        isRepack: Boolean(p.isRepack),
        parentId: p.parentId || '',
        rack: p.rack || '',
        expiryDate: p.expiryDate || '',
        keywordsAi: p.keywordsAi || '',
        notes: p.notes || '',
      },
      p,
      {
        unit,
        units,
        lowStockMode,
        manualMinStock,
        lastOpnameVerifiedAt: String(p.lastOpnameVerifiedAt || ''),
        lastOpnamePhysicalQty,
        lastOpnameSystemQty,
        lastOpnameVariance,
        lastOpnameBy: String(p.lastOpnameBy || ''),
        lastOpnameSyncedToStock: Boolean(p.lastOpnameSyncedToStock),
        flexiblePrice: Boolean(p.flexiblePrice),
        allowRepack,
      }
    );
  }

  const DEFAULT_MASTER_UNITS = [
    { id: 'unit_pcs', name: 'Pcs', note: 'Satuan eceran / per buah' },
    { id: 'unit_bks', name: 'Bks', note: 'Kemasan bungkus eceran' },
    { id: 'unit_kg', name: 'Kg', note: 'Satuan berat kilogram (curah)' },
    { id: 'unit_sak', name: 'Sak', note: 'Kemasan sak / karung' },
    { id: 'unit_karung', name: 'Karung', note: 'Kemasan karung besar' },
    { id: 'unit_box', name: 'Box', note: 'Kemasan kotak / box' },
    { id: 'unit_pack', name: 'Pack', note: 'Kemasan pack / bundel' },
    { id: 'unit_pouch', name: 'Pouch', note: 'Kemasan pouch' },
    { id: 'unit_dus', name: 'Dus', note: 'Kemasan dus / karton' },
    { id: 'unit_botol', name: 'Botol', note: 'Kemasan botol' },
    { id: 'unit_tube', name: 'Tube', note: 'Kemasan tube' },
    { id: 'unit_liter', name: 'Liter', note: 'Satuan volume liter' },
  ];

  function normalizeMasterUnits(rawUnits, products = []) {
    const out = [];
    const seen = new Set();

    function pushUnit(name, note = '', id = '') {
      const cleanName = String(name || '').trim();
      if (!cleanName) return;
      const key = cleanName.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        id: String(id || '').trim() || uid('unit'),
        name: cleanName,
        note: String(note || '').trim(),
      });
    }

    if (Array.isArray(rawUnits) && rawUnits.length) {
      rawUnits.forEach((u) => {
        if (typeof u === 'string') pushUnit(u);
        else if (u && typeof u === 'object') pushUnit(u.name, u.note, u.id);
      });
    } else {
      DEFAULT_MASTER_UNITS.forEach((u) => pushUnit(u.name, u.note, u.id));
    }

    (Array.isArray(products) ? products : []).forEach((p) => {
      if (!p) return;
      if (p.unit) pushUnit(p.unit, 'Digunakan pada master item');
      if (Array.isArray(p.units)) {
        p.units.forEach((u) => {
          if (u && u.unitName) pushUnit(u.unitName, 'Digunakan pada konversi item');
        });
      }
    });

    if (!out.length) {
      DEFAULT_MASTER_UNITS.forEach((u) => pushUnit(u.name, u.note, u.id));
    }

    return out;
  }

  function createInitialState() {
    const migrations = { supplierSyncedFromPurchasesV1: true };
    const products = createDemoProducts().map((p, idx) => normalizeProduct(p, idx));
    const units = normalizeMasterUnits(null, products);
    const batches = createDemoBatches(products);
    const initSettings = getDefaultSettings();
    const initCashiers = createDemoCashiers(initSettings);
    const storedPiket = loadPiketStore();
    return {
      settings: initSettings,
      suppliers: createDemoSuppliers(),
      customers: createDemoCustomers(),
      customerCustomPrices: {},
      cashiers: initCashiers,
      rjabSettings: normalizeRjabSettings(null),
      scheduleSettings: normalizeScheduleSettings(null, initSettings),
      employeeRoster: createDemoEmployeeRoster(initCashiers),
      piketTasks: storedPiket && Array.isArray(storedPiket.tasks) ? storedPiket.tasks : createDefaultPiketTasks(),
      piketChecklists: storedPiket && storedPiket.checklists ? storedPiket.checklists : {},
      payrollSettings: createDefaultPayrollSettings(),
      payrollRecords: [],
      attendanceLogs: [],
      auditLogs: [],
      activeCashierSession: null,
      activeCashierSessions: [],
      migrations,
      units,
      products,
      productBatches: batches,
      repackRecords: [],
      transactions: [],
      heldTransactions: [],
      shifts: [],
      shiftHandovers: [],
      expenses: [],
      expenseCategories: DEFAULT_EXPENSE_CATEGORIES.slice(),
      coa: PetStock.Accounting && typeof PetStock.Accounting.normalizeCoaList === 'function' ? PetStock.Accounting.normalizeCoaList(null) : [],
      openingBalance: createDefaultOpeningBalance(),
      journalEntries: [],
      fundTransfers: [],
      salesReturns: [],
      purchaseReturns: [],
      purchases: createDemoPurchases(),
      supplierPrices: createDemoSupplierPrices(),
      opnameDraft: {
        date: todayIso(),
        officer: 'Budi Santoso',
        note: 'Stok Opname Mingguan',
        items: {
          p_01: { physicalQty: 4, reason: '' },
          p_03r: { physicalQty: 18, reason: '' },
        },
      },
      opnameHistory: [
        {
          id: 'op_demo_1',
          date: isoDateOffset(-7),
          officer: 'Budi Santoso',
          note: 'Stok Opname Rutin Minggu Lalu',
          totalSkus: 11,
          matchedCount: 10,
          diffCount: 1,
          totalVarianceQty: -1,
          totalVarianceValue: -38000,
          totalSystemValue: 11250000,
          totalPhysicalValue: 11212000,
          stockUpdated: true,
          items: [
            {
              sku: 'PS-TOF-7L',
              name: 'Tofu Cat Litter Lavender 7L',
              unit: 'Pack',
              systemQty: 12,
              physicalQty: 11,
              diffQty: -1,
              diffValue: -38000,
              reason: 'Kemasan bocor saat bongkar muat',
            },
          ],
        },
      ],
      purchaseOrders: [
        {
          id: 'po_demo_1',
          poNumber: 'PO-' + todayIso().replace(/-/g, '') + '-01',
          createdAt: isoDateOffset(-1),
          supplier: 'Agen Sumber Rezeki',
          initialSupplier: 'Agen Sumber Rezeki',
          status: 'PENDING',
          totalCost: 340900,
          initialTotalCost: 340900,
          items: [
            {
              productId: 'p_08',
              sku: 'PS-KOPI-10L',
              name: 'Pasir Bentonite Gumpal Kopi 10L',
              unit: 'Sak',
              qty: 10,
              costPrice: 34090,
              initialCostPrice: 34090,
            },
          ],
        },
      ],
      poShortageLogs: [],
      movements: [
        {
          id: 'mv_1',
          timestamp: new Date(Date.now() - 3600 * 1000 * 3).toISOString(),
          type: 'PO_CREATE',
          refNo: 'PO-DEMO-01',
          productId: 'p_08',
          productName: 'Pasir Bentonite Gumpal Kopi 10L',
          batchCode: '-',
          qtyIn: 0,
          qtyOut: 0,
          delta: 0,
          afterStock: 9,
          createdBy: 'Budi',
          note: 'Dibuat PO 10 Sak ke Agen Sumber Rezeki (Promo 10+1)',
        },
      ],
    };
  }

  function syncSuppliersFromExistingPurchases(products, purchases, suppliers) {
    if (!Array.isArray(products) || !Array.isArray(purchases) || !purchases.length) return 0;
    let updatedCount = 0;
    const sortedPurchases = purchases
      .map((pur, idx) => ({ pur, idx }))
      .sort((a, b) => String(a.pur?.purchaseDate || '').localeCompare(String(b.pur?.purchaseDate || '')) || a.idx - b.idx);

    sortedPurchases.forEach(({ pur }) => {
      const cleanName = String(pur?.supplierName || '').trim();
      if (!cleanName || cleanName === 'Tanpa Supplier') return;
      const matchedSup = (suppliers || []).find(
        (s) =>
          (pur.supplierId && s.id === pur.supplierId) ||
          String(s.name || '').trim().toLowerCase() === cleanName.toLowerCase()
      );
      const resolvedName = matchedSup ? matchedSup.name : cleanName;
      const resolvedId = matchedSup?.id || pur.supplierId || '';

      (pur.items || []).forEach((it) => {
        if (!it) return;
        const prod = products.find(
          (p) =>
            (it.productId && p.id === it.productId) ||
            (it.sku && String(p.sku || '').trim().toLowerCase() === String(it.sku).trim().toLowerCase())
        );
        if (prod) {
          if (prod.supplier !== resolvedName || prod.supplierId !== resolvedId) {
            prod.supplier = resolvedName;
            prod.supplierId = resolvedId;
            if ('supplierName' in prod) prod.supplierName = resolvedName;
            updatedCount += 1;
          }
        }
      });
    });
    return updatedCount;
  }

  function normalizeLoadedState(parsed) {
    if (!parsed || typeof parsed !== 'object') {
      return createInitialState();
    }
    const settings = Object.assign(getDefaultSettings(), parsed.settings || {});
    if (settings.storeName === 'Paw & Care Petshop') {
      settings.storeName = 'WOLU WOLU PET STORE';
    }
    if (!['58mm', '80mm', 'a4'].includes(settings.printerPaperSize)) {
      settings.printerPaperSize = '58mm';
    }
    if (!['browser', 'escpos'].includes(settings.printerMethod)) {
      settings.printerMethod = 'browser';
    }
    settings.printerAutoPrint = settings.printerAutoPrint !== false;
    settings.printerCopies = Math.max(1, Math.min(3, parseInt(settings.printerCopies, 10) || 1));
    if (typeof settings.printerFooterText !== 'string') {
      settings.printerFooterText = getDefaultSettings().printerFooterText;
    }
    settings.printerShowLogo = settings.printerShowLogo !== false;
    settings.printerShowCashier = settings.printerShowCashier !== false;
    settings.printerShowDiscountDetail = settings.printerShowDiscountDetail !== false;
    settings.printerAutoCutFeed = settings.printerAutoCutFeed !== false;
    if (!['cashier', 'admin', 'owner'].includes(String(settings.activeRole || '').toLowerCase())) {
      settings.activeRole = 'cashier';
    } else {
      settings.activeRole = String(settings.activeRole).toLowerCase();
    }
    settings.strictShiftEntryRule = Boolean(settings.strictShiftEntryRule);
    settings.requireEarlyLeaveReason = Boolean(settings.requireEarlyLeaveReason);
    settings.overtimeGraceMinutes = Math.max(1, Math.round(Number(settings.overtimeGraceMinutes ?? 15) || 15));
    settings.activeCashierId = String(settings.activeCashierId || '').trim();
    settings.activeUsername = String(settings.activeUsername || '').trim();
    settings.activeJabatan = String(settings.activeJabatan || getDefaultJabatanByRole(fromAppRole(settings.activeRole))).trim();
    const normSec = normalizeSecuritySettings(settings);
    Object.assign(settings, normSec);

    const rjabSettings = normalizeRjabSettings(parsed.rjabSettings);
    const cashiers =
      Array.isArray(parsed.cashiers) && parsed.cashiers.length
        ? parsed.cashiers.map((c, idx) => normalizeCashierRecord(c, idx)).filter(Boolean)
        : createDemoCashiers(settings);
    const scheduleSettings = normalizeScheduleSettings(parsed.scheduleSettings, settings);
    const employeeRoster = Array.isArray(parsed.employeeRoster)
      ? parsed.employeeRoster.map(normalizeEmployeeRosterRecord).filter(Boolean)
      : createDemoEmployeeRoster(cashiers);
    const storedPiket = loadPiketStore();
    const piketTasks = Array.isArray(parsed.piketTasks)
      ? parsed.piketTasks
        .map((t, idx) => normalizePiketTaskRecord(t, idx))
        .filter(Boolean)
        .sort((a, b) => a.sortOrder - b.sortOrder)
      : storedPiket && Array.isArray(storedPiket.tasks)
        ? storedPiket.tasks
        : createDefaultPiketTasks();
    const piketChecklists =
      parsed.piketChecklists && typeof parsed.piketChecklists === 'object' && !Array.isArray(parsed.piketChecklists)
        ? normalizePiketChecklists(parsed.piketChecklists)
        : storedPiket && storedPiket.checklists
          ? storedPiket.checklists
          : {};
    const payrollSettings = normalizePayrollSettings(parsed.payrollSettings);
    const payrollRecords = Array.isArray(parsed.payrollRecords)
      ? parsed.payrollRecords.map(normalizePayrollRecord).filter(Boolean)
      : [];
    const attendanceLogs = Array.isArray(parsed.attendanceLogs)
      ? parsed.attendanceLogs.map(normalizeAttendanceRecord).filter(Boolean)
      : [];
    const auditLogs = Array.isArray(parsed.auditLogs)
      ? parsed.auditLogs.map(normalizeAuditLogRecord).filter(Boolean)
      : [];
    const rawActiveSessions = Array.isArray(parsed.activeCashierSessions)
      ? parsed.activeCashierSessions.map(normalizeActiveCashierSession).filter(Boolean)
      : [];
    const rawActiveSession = normalizeActiveCashierSession(parsed.activeCashierSession);
    const activeCashierSessions = [];
    const seenSessionKeys = new Set();
    const pushUniqueSession = (s) => {
      if (!s) return;
      const key = s.cashierId ? `id:${s.cashierId}` : `name:${String(s.cashierName || '').trim().toLowerCase()}`;
      if (seenSessionKeys.has(key)) return;
      seenSessionKeys.add(key);
      activeCashierSessions.push(s);
    };
    rawActiveSessions.forEach(pushUniqueSession);
    if (rawActiveSession) pushUniqueSession(rawActiveSession);
    const activeCashierSession = rawActiveSession || activeCashierSessions[activeCashierSessions.length - 1] || null;

    const rawProducts = Array.isArray(parsed.products) ? parsed.products : [];
    const products = rawProducts.map((p, idx) => normalizeProduct(p, idx));
    const suppliers = Array.isArray(parsed.suppliers)
      ? parsed.suppliers
      : deriveSuppliersFromProducts(products);
    const customers =
      Array.isArray(parsed.customers) && parsed.customers.length
        ? parsed.customers.map(normalizeCustomerRecord).filter(Boolean)
        : createDemoCustomers();
    const customerCustomPrices = normalizeCustomerCustomPrices(parsed.customerCustomPrices);

    let productBatches = Array.isArray(parsed.productBatches) ? parsed.productBatches : null;
    if (!productBatches) {
      productBatches = createDemoBatches(products);
    }
    const units = normalizeMasterUnits(parsed.units, products);
    const purchases = Array.isArray(parsed.purchases) ? parsed.purchases.map(normalizePurchasePaymentFields) : [];
    const migrations = Object.assign({}, parsed.migrations || {});
    let migratedNow = false;

    // Lengkapi metadata batch (supplierName, supplierId, unitCost, initialQty, createdAt) bila berasal dari versi lama
    productBatches = productBatches.map((b) => {
      const prod = products.find((p) => p.id === b.productId);
      const pur = b.purchaseId ? purchases.find((x) => x.id === b.purchaseId) : null;
      const unitCost =
        b.unitCost !== undefined && b.unitCost !== null
          ? Number(b.unitCost) || 0
          : Number(b.buyPrice) || Number(prod?.costPrice) || 0;
      const supplierName = String(b.supplierName || pur?.supplierName || prod?.supplier || '').trim();
      const supplierId = b.supplierId || pur?.supplierId || prod?.supplierId || '';
      const initialQty =
        b.initialQty !== undefined && b.initialQty !== null
          ? Number(b.initialQty) || 0
          : Number(b.remainingQty) || 0;
      const createdAt =
        b.createdAt || (b.receivedAt ? `${b.receivedAt}T08:00:00.000Z` : '1970-01-01T00:00:00.000Z');
      return Object.assign({}, b, {
        unitCost,
        buyPrice: Number(b.buyPrice) || unitCost,
        initialQty,
        supplierName,
        supplierId,
        createdAt,
      });
    });

    if (!migrations.supplierSyncedFromPurchasesV1) {
      syncSuppliersFromExistingPurchases(products, purchases, suppliers);
      migrations.supplierSyncedFromPurchasesV1 = true;
      migratedNow = true;
    }

    const shifts = Array.isArray(parsed.shifts)
      ? parsed.shifts
        .filter((s) => s && typeof s === 'object')
        .map((s) => {
          const statusVal = s.status === 'closed' ? 'closed' : 'open';
          const varianceVal = Number(s.variance) || 0;
          const approvalStatus = ['not_required', 'pending_review', 'approved', 'rejected'].includes(s.approvalStatus)
            ? s.approvalStatus
            : statusVal === 'closed' && varianceVal !== 0
              ? 'pending_review'
              : 'not_required';
          return {
            id: String(s.id || uid('shf')),
            shiftNo: String(s.shiftNo || ''),
            cashierId: String(s.cashierId || '').trim(),
            cashierName: String(s.cashierName || settings.cashierName || 'Kasir'),
            shiftType: s.shiftType ? normalizeShiftType(s.shiftType) : '',
            attendanceLogId: String(s.attendanceLogId || '').trim(),
            openingCash: Math.max(0, Number(s.openingCash) || 0),
            openedAt: String(s.openedAt || new Date().toISOString()),
            closedAt: s.closedAt ? String(s.closedAt) : null,
            status: statusVal,
            txCount: Math.max(0, Number(s.txCount) || 0),
            cashSalesTotal: Number(s.cashSalesTotal) || 0,
            nonCashSalesTotal: Number(s.nonCashSalesTotal) || 0,
            cashExpenseTotal: Math.max(0, Number(s.cashExpenseTotal) || 0),
            totalSales: Number(s.totalSales) || 0,
            expectedCash: Number(s.expectedCash) || Math.max(0, Number(s.openingCash) || 0),
            closingCashActual: s.closingCashActual !== null && s.closingCashActual !== undefined ? Number(s.closingCashActual) : null,
            variance: varianceVal,
            closeNote: String(s.closeNote || ''),
            approvalStatus,
            reviewedBy: String(s.reviewedBy || ''),
            reviewerRole: ['admin', 'owner'].includes(String(s.reviewerRole || '').toLowerCase()) ? String(s.reviewerRole).toLowerCase() : '',
            reviewedAt: s.reviewedAt ? String(s.reviewedAt) : null,
            reviewNote: String(s.reviewNote || ''),
            openingDenominationBreakdown: normalizeDenomBreakdown(s.openingDenominationBreakdown ?? s.openingCashBreakdown),
            closingDenominationBreakdown: normalizeDenomBreakdown(s.closingDenominationBreakdown ?? s.closingCashBreakdown),
            openingDenominationAmounts: normalizeDenomAmounts(s.openingDenominationAmounts),
            closingDenominationAmounts: normalizeDenomAmounts(s.closingDenominationAmounts),
            openingDenominationValidation: normalizeDenomValidation(s.openingDenominationValidation),
            closingDenominationValidation: normalizeDenomValidation(s.closingDenominationValidation),
          };
        })
      : [];

    const expenses = Array.isArray(parsed.expenses)
      ? parsed.expenses.map(normalizeExpenseRecord).filter(Boolean)
      : [];
    const expenseCategories = normalizeExpenseCategories(parsed.expenseCategories, expenses);
    const storedAcc = loadAccountingStore();
    const rawCoa = Array.isArray(parsed.coa) && parsed.coa.length ? parsed.coa : storedAcc?.coa;
    const coa = PetStock.Accounting && typeof PetStock.Accounting.normalizeCoaList === 'function'
      ? PetStock.Accounting.normalizeCoaList(rawCoa)
      : Array.isArray(rawCoa)
        ? rawCoa
        : [];
    const openingBalance = normalizeOpeningBalance(
      parsed.openingBalance !== undefined ? parsed.openingBalance : storedAcc?.openingBalance
    );
    const rawJournals = Array.isArray(parsed.journalEntries)
      ? parsed.journalEntries
      : Array.isArray(storedAcc?.journalEntries)
        ? storedAcc.journalEntries
        : [];
    const journalEntries = rawJournals.map(normalizeJournalEntryRecord).filter(Boolean).slice(-2000);
    const rawTransfers = Array.isArray(parsed.fundTransfers)
      ? parsed.fundTransfers
      : Array.isArray(storedAcc?.fundTransfers)
        ? storedAcc.fundTransfers
        : [];
    const fundTransfers = rawTransfers.map(normalizeFundTransferRecord).filter(Boolean);
    const rawSalesReturns = Array.isArray(parsed.salesReturns)
      ? parsed.salesReturns
      : Array.isArray(storedAcc?.salesReturns)
        ? storedAcc.salesReturns
        : [];
    const salesReturns = rawSalesReturns.map(normalizeSalesReturnRecord).filter(Boolean);
    const rawPurchaseReturns = Array.isArray(parsed.purchaseReturns)
      ? parsed.purchaseReturns
      : Array.isArray(storedAcc?.purchaseReturns)
        ? storedAcc.purchaseReturns
        : [];
    const purchaseReturns = rawPurchaseReturns.map(normalizePurchaseReturnRecord).filter(Boolean);

    const loadedState = {
      settings,
      suppliers,
      customers,
      customerCustomPrices,
      cashiers,
      rjabSettings,
      scheduleSettings,
      employeeRoster,
      piketTasks,
      piketChecklists,
      payrollSettings,
      payrollRecords,
      attendanceLogs,
      auditLogs,
      activeCashierSession,
      activeCashierSessions,
      migrations,
      units,
      products,
      productBatches,
      repackRecords: Array.isArray(parsed.repackRecords) ? parsed.repackRecords : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions.map(normalizeTransactionCreditFields) : [],
      heldTransactions: Array.isArray(parsed.heldTransactions) ? parsed.heldTransactions : [],
      shifts,
      shiftHandovers: Array.isArray(parsed.shiftHandovers)
        ? parsed.shiftHandovers.map(normalizeShiftHandoverRecord).filter(Boolean)
        : [],
      expenses,
      expenseCategories,
      coa,
      openingBalance,
      journalEntries,
      fundTransfers,
      salesReturns,
      purchaseReturns,
      purchases,
      supplierPrices: Array.isArray(parsed.supplierPrices)
        ? parsed.supplierPrices
        : createDemoSupplierPrices(),
      opnameDraft: parsed.opnameDraft || {
        date: todayIso(),
        officer: settings.defaultOfficer || '',
        note: '',
        items: {},
      },
      opnameHistory: Array.isArray(parsed.opnameHistory) ? parsed.opnameHistory : [],
      purchaseOrders: Array.isArray(parsed.purchaseOrders)
        ? parsed.purchaseOrders.map(normalizePurchaseOrderPaymentFields)
        : [],
      poShortageLogs: Array.isArray(parsed.poShortageLogs)
        ? parsed.poShortageLogs.map(normalizePoShortageLogRecord).filter(Boolean)
        : [],
      movements: Array.isArray(parsed.movements) ? parsed.movements : [],
    };
    products.forEach((p) => {
      if ((Number(p.stock) || 0) > 0) {
        syncActiveLayerFields(loadedState, p);
      }
    });
    if (migratedNow) {
      loadedState._migratedNow = true;
    }
    return loadedState;
  }

  let _lastLoadFromSeed = false;
  let _memoryEphemeralSession = null;

  function getSessionStorageSafe() {
    try {
      const ss = global.sessionStorage;
      if (ss && typeof ss.getItem === 'function' && typeof ss.setItem === 'function') {
        return ss;
      }
    } catch (err) {
      // Abaikan bila sessionStorage dibatasi
    }
    return null;
  }

  function getLocalStorageSafe() {
    try {
      const ls = global.localStorage;
      if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
        return ls;
      }
    } catch (err) {
      // Abaikan bila localStorage dibatasi
    }
    return null;
  }

  function normalizeEphemeralEnvelope(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const sessions = Array.isArray(raw.activeCashierSessions)
      ? raw.activeCashierSessions.map(normalizeActiveCashierSession).filter(Boolean)
      : [];
    const primary = normalizeActiveCashierSession(raw.activeCashierSession) || sessions[sessions.length - 1] || null;
    if (primary && !sessions.some((s) => (s.cashierId && primary.cashierId && s.cashierId === primary.cashierId) || s.cashierName === primary.cashierName)) {
      sessions.push(primary);
    }
    if (!primary && !sessions.length) return null;
    const nowMs = Date.now();
    const authSrc = raw.authSettings && typeof raw.authSettings === 'object' ? raw.authSettings : {};
    return {
      token: String(raw.token || uid('wses')),
      issuedAt: Number.isFinite(Number(raw.issuedAt)) ? Number(raw.issuedAt) : nowMs,
      lastActivityAt: Number.isFinite(Number(raw.lastActivityAt)) ? Number(raw.lastActivityAt) : nowMs,
      hiddenSince: raw.hiddenSince !== null && raw.hiddenSince !== undefined && Number.isFinite(Number(raw.hiddenSince))
        ? Number(raw.hiddenSince)
        : null,
      unloadedAt: raw.unloadedAt !== null && raw.unloadedAt !== undefined && Number.isFinite(Number(raw.unloadedAt))
        ? Number(raw.unloadedAt)
        : null,
      activeCashierSession: primary,
      activeCashierSessions: sessions,
      authSettings: {
        cashierName: String(authSrc.cashierName || primary?.cashierName || 'Kasir'),
        activeCashierId: String(authSrc.activeCashierId || primary?.cashierId || '').trim(),
        activeUsername: String(authSrc.activeUsername || primary?.username || '').trim(),
        activeJabatan: String(authSrc.activeJabatan || primary?.jabatan || getDefaultJabatanByRole(primary?.role || 'Kasir', primary?.shiftType || 'Fleksibel')).trim(),
        activeRole: ['cashier', 'admin', 'owner'].includes(String(authSrc.activeRole || '').toLowerCase())
          ? String(authSrc.activeRole).toLowerCase()
          : toAppRole(primary?.role || 'Kasir'),
      },
    };
  }

  function loadEphemeralSession() {
    const ss = getSessionStorageSafe();
    if (ss) {
      try {
        const raw = ss.getItem(SESSION_STORAGE_KEY);
        if (!raw) {
          _memoryEphemeralSession = null;
          return null;
        }
        const parsed = normalizeEphemeralEnvelope(JSON.parse(raw));
        _memoryEphemeralSession = parsed;
        return parsed;
      } catch (err) {
        _memoryEphemeralSession = null;
        return null;
      }
    }
    return _memoryEphemeralSession ? normalizeEphemeralEnvelope(_memoryEphemeralSession) : null;
  }

  function saveEphemeralSession(envelope) {
    const norm = normalizeEphemeralEnvelope(envelope);
    if (!norm) {
      clearEphemeralSession();
      return null;
    }
    _memoryEphemeralSession = norm;
    const ss = getSessionStorageSafe();
    if (ss) {
      try {
        ss.setItem(SESSION_STORAGE_KEY, JSON.stringify(norm));
      } catch (err) {
        // Fallback ke memori jika kuota sessionStorage penuh
      }
    }
    return norm;
  }

  function clearMemorySession() {
    _memoryEphemeralSession = null;
  }

  function clearEphemeralSession() {
    _memoryEphemeralSession = null;
    const ss = getSessionStorageSafe();
    if (ss && typeof ss.removeItem === 'function') {
      try {
        ss.removeItem(SESSION_STORAGE_KEY);
      } catch (err) {
        // Abaikan error removeItem
      }
    }
  }

  function saveSessionSentinel(meta) {
    const ls = getLocalStorageSafe();
    if (!ls) return;
    try {
      if (!meta || typeof meta !== 'object') {
        if (typeof ls.removeItem === 'function') ls.removeItem(SESSION_SENTINEL_KEY);
        return;
      }
      ls.setItem(SESSION_SENTINEL_KEY, JSON.stringify(meta));
    } catch (err) {
      // Abaikan
    }
  }

  function loadSessionSentinel() {
    const ls = getLocalStorageSafe();
    if (!ls) return null;
    try {
      const raw = ls.getItem(SESSION_SENTINEL_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function clearSessionSentinel() {
    const ls = getLocalStorageSafe();
    if (ls && typeof ls.removeItem === 'function') {
      try {
        ls.removeItem(SESSION_SENTINEL_KEY);
      } catch (err) {
        // Abaikan
      }
    }
  }

  function savePosAutoHoldDraft(draft) {
    const ls = getLocalStorageSafe();
    if (!ls) return;
    try {
      if (!draft || !Array.isArray(draft.items) || !draft.items.length) {
        if (typeof ls.removeItem === 'function') ls.removeItem(POS_AUTO_HOLD_DRAFT_KEY);
        return;
      }
      ls.setItem(POS_AUTO_HOLD_DRAFT_KEY, JSON.stringify(draft));
    } catch (err) {
      // Abaikan
    }
  }

  function loadPosAutoHoldDraft() {
    const ls = getLocalStorageSafe();
    if (!ls) return null;
    try {
      const raw = ls.getItem(POS_AUTO_HOLD_DRAFT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && Array.isArray(parsed.items) && parsed.items.length ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function clearPosAutoHoldDraft() {
    const ls = getLocalStorageSafe();
    if (ls && typeof ls.removeItem === 'function') {
      try {
        ls.removeItem(POS_AUTO_HOLD_DRAFT_KEY);
      } catch (err) {
        // Abaikan
      }
    }
  }

  function savePosReloadCart(draft) {
    const ss = getSessionStorageSafe();
    if (!ss) return;
    try {
      if (!draft || !Array.isArray(draft.items) || !draft.items.length) {
        if (typeof ss.removeItem === 'function') ss.removeItem(POS_RELOAD_CART_KEY);
        return;
      }
      ss.setItem(POS_RELOAD_CART_KEY, JSON.stringify(draft));
    } catch (err) {
      // Abaikan
    }
  }

  function loadPosReloadCart() {
    const ss = getSessionStorageSafe();
    if (!ss) return null;
    try {
      const raw = ss.getItem(POS_RELOAD_CART_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && Array.isArray(parsed.items) && parsed.items.length ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function clearPosReloadCart() {
    const ss = getSessionStorageSafe();
    if (ss && typeof ss.removeItem === 'function') {
      try {
        ss.removeItem(POS_RELOAD_CART_KEY);
      } catch (err) {
        // Abaikan
      }
    }
  }

  function getDefaultPrinterSettings() {
    const def = getDefaultSettings();
    return {
      printerPaperSize: def.printerPaperSize,
      printerMethod: def.printerMethod,
      printerAutoPrint: def.printerAutoPrint,
      printerCopies: def.printerCopies,
      printerFooterText: def.printerFooterText,
      printerShowLogo: def.printerShowLogo,
      printerShowCashier: def.printerShowCashier,
      printerShowDiscountDetail: def.printerShowDiscountDetail,
      printerAutoCutFeed: def.printerAutoCutFeed,
      printerCodepage: def.printerCodepage,
      printerLineWidth: def.printerLineWidth,
      printerLogoMaxWidth: def.printerLogoMaxWidth,
    };
  }

  function hasAnyPrinterSettingField(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return PRINTER_SETTING_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined);
  }

  function normalizePrinterSettings(raw, fallback = null) {
    const def = getDefaultPrinterSettings();
    const base = fallback && typeof fallback === 'object' ? Object.assign({}, def, fallback) : def;
    const src = raw && typeof raw === 'object' ? raw : {};
    const paperVal = src.printerPaperSize !== undefined ? src.printerPaperSize : base.printerPaperSize;
    const methodVal = src.printerMethod !== undefined ? src.printerMethod : base.printerMethod;
    const copiesRaw = src.printerCopies !== undefined ? src.printerCopies : base.printerCopies;
    const footerRaw = src.printerFooterText !== undefined ? src.printerFooterText : base.printerFooterText;
    const cpRaw = String(src.printerCodepage !== undefined ? src.printerCodepage : base.printerCodepage || 'pc437')
      .trim()
      .toLowerCase();
    const validCodepages = ['pc437', 'cp850', 'wpc1252', 'cp858', 'raw'];
    const lineWVal = Number(src.printerLineWidth !== undefined ? src.printerLineWidth : base.printerLineWidth);
    const normLineWidth = Number.isFinite(lineWVal) && lineWVal >= 24 && lineWVal <= 64 ? Math.round(lineWVal) : 0;
    const logoWVal = Number(src.printerLogoMaxWidth !== undefined ? src.printerLogoMaxWidth : base.printerLogoMaxWidth);
    const normLogoMaxWidth =
      Number.isFinite(logoWVal) && logoWVal >= 64 && logoWVal <= 576
        ? Math.floor(Math.round(logoWVal) / 8) * 8
        : 0;
    return {
      printerPaperSize: ['58mm', '80mm', 'a4'].includes(paperVal) ? paperVal : '58mm',
      printerMethod: ['browser', 'escpos'].includes(methodVal) ? methodVal : 'browser',
      printerAutoPrint: (src.printerAutoPrint !== undefined ? src.printerAutoPrint : base.printerAutoPrint) !== false,
      printerCopies: Math.max(1, Math.min(3, parseInt(copiesRaw, 10) || 1)),
      printerFooterText: typeof footerRaw === 'string' ? footerRaw : def.printerFooterText,
      printerShowLogo: (src.printerShowLogo !== undefined ? src.printerShowLogo : base.printerShowLogo) !== false,
      printerShowCashier: (src.printerShowCashier !== undefined ? src.printerShowCashier : base.printerShowCashier) !== false,
      printerShowDiscountDetail: (src.printerShowDiscountDetail !== undefined ? src.printerShowDiscountDetail : base.printerShowDiscountDetail) !== false,
      printerAutoCutFeed: (src.printerAutoCutFeed !== undefined ? src.printerAutoCutFeed : base.printerAutoCutFeed) !== false,
      printerCodepage: validCodepages.includes(cpRaw) ? cpRaw : 'pc437',
      printerLineWidth: normLineWidth,
      printerLogoMaxWidth: normLogoMaxWidth,
    };
  }

  function savePrinterSettings(rawConfig) {
    const norm = normalizePrinterSettings(rawConfig);
    const ls = getLocalStorageSafe();
    if (ls) {
      try {
        ls.setItem(PRINTER_SETTINGS_KEY, JSON.stringify(norm));
      } catch (err) {
        // Abaikan bila storage penuh; konfigurasi tetap aktif di memori state
      }
    }
    return norm;
  }

  function loadPrinterSettings(fallbackSettings = null) {
    const ls = getLocalStorageSafe();
    if (ls) {
      try {
        const raw = ls.getItem(PRINTER_SETTINGS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            return normalizePrinterSettings(parsed, fallbackSettings);
          }
        }
      } catch (err) {
        // Fallback aman ke pengaturan sebelumnya / default
      }
    }
    const migrated = normalizePrinterSettings(fallbackSettings || null);
    if (ls && hasAnyPrinterSettingField(fallbackSettings)) {
      try {
        ls.setItem(PRINTER_SETTINGS_KEY, JSON.stringify(migrated));
      } catch (err) {
        // Abaikan error migrasi
      }
    }
    return migrated;
  }

  function getDefaultSecuritySettings() {
    const def = getDefaultSettings();
    return {
      securityAutoLogoutOnClose: def.securityAutoLogoutOnClose,
      securityLockOnHiddenTab: def.securityLockOnHiddenTab,
      securityHiddenGraceMinutes: def.securityHiddenGraceMinutes,
      securityIdleTimeoutMinutes: def.securityIdleTimeoutMinutes,
      securityExemptOwner: def.securityExemptOwner,
    };
  }

  function hasAnySecuritySettingField(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return SECURITY_SETTING_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined);
  }

  function normalizeSecuritySettings(raw, fallback = null) {
    const def = getDefaultSecuritySettings();
    const base = fallback && typeof fallback === 'object' ? Object.assign({}, def, fallback) : def;
    const src = raw && typeof raw === 'object' ? raw : {};

    const autoLogoutOnClose =
      (src.securityAutoLogoutOnClose !== undefined ? src.securityAutoLogoutOnClose : base.securityAutoLogoutOnClose) !== false;
    const exemptOwner = Boolean(
      src.securityExemptOwner !== undefined ? src.securityExemptOwner : base.securityExemptOwner
    );

    const hasExplicitGrace =
      src.securityHiddenGraceMinutes !== undefined &&
      src.securityHiddenGraceMinutes !== null &&
      src.securityHiddenGraceMinutes !== '';
    const hasExplicitLockToggle = src.securityLockOnHiddenTab !== undefined;

    let hiddenGraceMinutes;
    if (hasExplicitLockToggle && src.securityLockOnHiddenTab === false && (!hasExplicitGrace || Number(src.securityHiddenGraceMinutes) <= 0)) {
      hiddenGraceMinutes = 0;
    } else if (hasExplicitGrace) {
      const parsedGrace = Math.round(Number(src.securityHiddenGraceMinutes));
      hiddenGraceMinutes = Number.isFinite(parsedGrace) && parsedGrace >= 0 ? Math.min(1440, parsedGrace) : def.securityHiddenGraceMinutes;
      if (hasExplicitLockToggle && src.securityLockOnHiddenTab === false) {
        hiddenGraceMinutes = 0;
      }
    } else if (base.securityLockOnHiddenTab === false) {
      hiddenGraceMinutes = 0;
    } else {
      const baseGrace = Math.round(Number(base.securityHiddenGraceMinutes));
      hiddenGraceMinutes = Number.isFinite(baseGrace) && baseGrace >= 0 ? Math.min(1440, baseGrace) : def.securityHiddenGraceMinutes;
    }

    const rawIdleSrc =
      src.securityIdleTimeoutMinutes !== undefined &&
        src.securityIdleTimeoutMinutes !== null &&
        src.securityIdleTimeoutMinutes !== ''
        ? src.securityIdleTimeoutMinutes
        : base.securityIdleTimeoutMinutes;
    const parsedIdle = Math.round(Number(rawIdleSrc));
    const idleTimeoutMinutes =
      Number.isFinite(parsedIdle) && parsedIdle >= 0 ? Math.min(1440, parsedIdle) : def.securityIdleTimeoutMinutes;

    return {
      securityAutoLogoutOnClose: autoLogoutOnClose,
      securityLockOnHiddenTab: hiddenGraceMinutes > 0,
      securityHiddenGraceMinutes: hiddenGraceMinutes,
      securityIdleTimeoutMinutes: idleTimeoutMinutes,
      securityExemptOwner: exemptOwner,
    };
  }

  function saveSecuritySettings(rawConfig) {
    const norm = normalizeSecuritySettings(rawConfig);
    const ls = getLocalStorageSafe();
    if (ls) {
      try {
        ls.setItem(SECURITY_SETTINGS_KEY, JSON.stringify(norm));
      } catch (err) {
        // Abaikan bila storage penuh; konfigurasi tetap aktif di state memori
      }
    }
    return norm;
  }

  function loadSecuritySettings(fallbackSettings = null) {
    const ls = getLocalStorageSafe();
    if (ls) {
      try {
        const raw = ls.getItem(SECURITY_SETTINGS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            return normalizeSecuritySettings(parsed, fallbackSettings);
          }
        }
      } catch (err) {
        // Fallback aman ke pengaturan sebelumnya / default
      }
    }
    const migrated = normalizeSecuritySettings(fallbackSettings || null);
    if (ls && hasAnySecuritySettingField(fallbackSettings)) {
      try {
        ls.setItem(SECURITY_SETTINGS_KEY, JSON.stringify(migrated));
      } catch (err) {
        // Abaikan error migrasi
      }
    }
    return migrated;
  }

  function isOwnerOnlyActiveSession(state) {
    if (!state || typeof state !== 'object') return false;
    const list = Array.isArray(state.activeCashierSessions) ? state.activeCashierSessions.filter(Boolean) : [];
    const primary = state.activeCashierSession || list[list.length - 1] || null;
    const sessions = list.length ? list : primary ? [primary] : [];
    if (!sessions.length) {
      return String(state.settings?.activeRole || '').toLowerCase() === 'owner' && Boolean(state.settings?.activeCashierId);
    }
    return sessions.every((s) => normalizeCashierRole(s.role) === 'Owner');
  }

  function shouldStripSessionForCloseAutoLogout(state) {
    const autoLogoutOnClose = state?.settings?.securityAutoLogoutOnClose !== false;
    if (!autoLogoutOnClose) return false;
    if (state?.settings?.securityExemptOwner === true && isOwnerOnlyActiveSession(state)) {
      return false;
    }
    return true;
  }

  function buildPersistableStateCopy(state) {
    if (!state || typeof state !== 'object') return state;
    if (!shouldStripSessionForCloseAutoLogout(state)) return state;
    const nextSettings = Object.assign({}, state.settings || {}, {
      activeCashierId: '',
      activeUsername: '',
      activeJabatan: 'Belum Login',
      activeRole: 'cashier',
    });
    return Object.assign({}, state, {
      settings: nextSettings,
      activeCashierSession: null,
      activeCashierSessions: [],
    });
  }

  function hasSavedLocalState() {
    return !_lastLoadFromSeed;
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        _lastLoadFromSeed = true;
        const init = createInitialState();
        init.settings = Object.assign({}, init.settings, loadPrinterSettings(init.settings), loadSecuritySettings(init.settings));
        saveState(init);
        return init;
      }
      _lastLoadFromSeed = false;
      const parsed = JSON.parse(raw);
      const loadedState = normalizeLoadedState(parsed);
      // Selalu lindungi & pulihkan pengaturan printer (58mm) & keamanan auto-logout dari key dedicated
      loadedState.settings = Object.assign(
        {},
        loadedState.settings,
        loadPrinterSettings(loadedState.settings),
        loadSecuritySettings(loadedState.settings)
      );
      if (shouldStripSessionForCloseAutoLogout(loadedState)) {
        const ephemeral = loadEphemeralSession();
        if (ephemeral) {
          loadedState.activeCashierSessions = ephemeral.activeCashierSessions;
          loadedState.activeCashierSession = ephemeral.activeCashierSession;
          loadedState.settings.cashierName = ephemeral.authSettings.cashierName;
          loadedState.settings.activeCashierId = ephemeral.authSettings.activeCashierId;
          loadedState.settings.activeUsername = ephemeral.authSettings.activeUsername;
          loadedState.settings.activeJabatan = ephemeral.authSettings.activeJabatan;
          loadedState.settings.activeRole = ephemeral.authSettings.activeRole;
        } else {
          loadedState.activeCashierSession = null;
          loadedState.activeCashierSessions = [];
          loadedState.settings.activeCashierId = '';
          loadedState.settings.activeUsername = '';
          loadedState.settings.activeJabatan = 'Belum Login';
          loadedState.settings.activeRole = 'cashier';
        }
      }
      if (loadedState._migratedNow) {
        delete loadedState._migratedNow;
        saveState(loadedState);
      } else {
        delete loadedState._migratedNow;
      }
      return loadedState;
    } catch (err) {
      _lastLoadFromSeed = true;
      const fallbackInit = createInitialState();
      fallbackInit.settings = Object.assign(
        {},
        fallbackInit.settings,
        loadPrinterSettings(fallbackInit.settings),
        loadSecuritySettings(fallbackInit.settings)
      );
      return fallbackInit;
    }
  }

  function saveState(state) {
    try {
      const ls = getLocalStorageSafe();
      if (ls && state?.settings) {
        let hasDedicatedPrinter = false;
        let hasDedicatedSecurity = false;
        try {
          hasDedicatedPrinter = Boolean(ls.getItem(PRINTER_SETTINGS_KEY));
          hasDedicatedSecurity = Boolean(ls.getItem(SECURITY_SETTINGS_KEY));
        } catch (err) {
          hasDedicatedPrinter = false;
          hasDedicatedSecurity = false;
        }
        if (!hasDedicatedPrinter && hasAnyPrinterSettingField(state.settings)) {
          savePrinterSettings(state.settings);
        }
        if (!hasDedicatedSecurity && hasAnySecuritySettingField(state.settings)) {
          saveSecuritySettings(state.settings);
        }
      }
      if (shouldStripSessionForCloseAutoLogout(state)) {
        const activeList = Array.isArray(state?.activeCashierSessions) ? state.activeCashierSessions.filter(Boolean) : [];
        const primary = state?.activeCashierSession || activeList[activeList.length - 1] || null;
        if (primary || activeList.length) {
          const prevEnv = loadEphemeralSession();
          saveEphemeralSession({
            token: prevEnv?.token || uid('wses'),
            issuedAt: prevEnv?.issuedAt || Date.now(),
            lastActivityAt: prevEnv?.lastActivityAt || Date.now(),
            hiddenSince: prevEnv?.hiddenSince ?? null,
            unloadedAt: prevEnv?.unloadedAt ?? null,
            activeCashierSession: primary,
            activeCashierSessions: activeList.length ? activeList : primary ? [primary] : [],
            authSettings: {
              cashierName: state.settings?.cashierName || primary?.cashierName || 'Kasir',
              activeCashierId: state.settings?.activeCashierId || primary?.cashierId || '',
              activeUsername: state.settings?.activeUsername || primary?.username || '',
              activeJabatan: state.settings?.activeJabatan || primary?.jabatan || 'Kasir',
              activeRole: state.settings?.activeRole || toAppRole(primary?.role || 'Kasir'),
            },
          });
        } else {
          clearEphemeralSession();
        }
      }
      const persistCopy = buildPersistableStateCopy(state);
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(persistCopy));
      if (Array.isArray(state?.piketTasks) || (state?.piketChecklists && typeof state.piketChecklists === 'object')) {
        savePiketStore({
          tasks: state.piketTasks,
          checklists: state.piketChecklists,
        });
      }
      if (state && (Array.isArray(state.journalEntries) || state.openingBalance || Array.isArray(state.fundTransfers))) {
        saveAccountingStore(state);
      }
    } catch (err) {
      // Hindari throw agar alur kasir tetap responsif jika kuota localStorage terbatas
    }
  }

  /**
   * Urutkan batch untuk metode FEFO: tanggal expired terdekat di urutan pertama,
   * batch tanpa tanggal expired di urutan paling akhir.
   */
  function getProductBatchesFefo(state, productId) {
    return (state.productBatches || [])
      .filter((b) => b.productId === productId && (Number(b.remainingQty) || 0) > 0)
      .sort((a, b) => {
        if (a.expiryDate && b.expiryDate) {
          return a.expiryDate.localeCompare(b.expiryDate) || (a.receivedAt || '').localeCompare(b.receivedAt || '');
        }
        if (a.expiryDate && !b.expiryDate) return -1;
        if (!a.expiryDate && b.expiryDate) return 1;
        return (a.receivedAt || '').localeCompare(b.receivedAt || '');
      });
  }

  /**
   * Urutkan batch aktif sesuai metode HPP produk: FIFO, LIFO, AVERAGE (FIFO fisik), atau FEFO.
   */
  function getProductBatchesByMethod(state, product) {
    const productId = typeof product === 'string' ? product : product?.id;
    const method = (typeof product === 'object' ? product?.hppMethod : 'FEFO') || 'FEFO';
    const active = (state.productBatches || [])
      .map((b, idx) => ({ b, idx }))
      .filter((entry) => entry.b.productId === productId && (Number(entry.b.remainingQty) || 0) > 0);

    if (method === 'LIFO') {
      return active
        .sort(
          (a, b) =>
            (b.b.receivedAt || '').localeCompare(a.b.receivedAt || '') ||
            (b.b.createdAt || '').localeCompare(a.b.createdAt || '') ||
            b.idx - a.idx
        )
        .map((entry) => entry.b);
    }
    if (method === 'FIFO' || method === 'AVERAGE') {
      return active
        .sort(
          (a, b) =>
            (a.b.receivedAt || '').localeCompare(b.b.receivedAt || '') ||
            (a.b.createdAt || '').localeCompare(b.b.createdAt || '') ||
            a.idx - b.idx
        )
        .map((entry) => entry.b);
    }
    return getProductBatchesFefo(state, productId);
  }

  /**
   * Hitung HPP Rata-rata Tertimbang (Weighted Average) saat ada stok masuk.
   */
  function computeWeightedAverageCost(oldStock, oldCost, inQty, inBaseCost) {
    const prevQty = Math.max(0, Number(oldStock) || 0);
    const prevCost = Math.max(0, Number(oldCost) || 0);
    const addQty = Math.max(0, Number(inQty) || 0);
    const addCost = Math.max(0, Number(inBaseCost) || 0);
    const totalQty = roundQty(prevQty + addQty);
    const prevValue = Math.round(prevQty * prevCost * 100) / 100;
    const inValue = Math.round(addQty * addCost * 100) / 100;
    const newAvgCost =
      totalQty > 0 ? Math.round(((prevValue + inValue) / totalQty) * 100) / 100 : Math.round(addCost * 100) / 100;
    return {
      prevQty,
      prevCost,
      prevValue,
      inQty: addQty,
      inBaseCost: addCost,
      inValue,
      totalQty,
      newAvgCost,
    };
  }

  function syncActiveLayerFields(state, prod) {
    if (!prod) return;
    const method = prod.hppMethod || 'FEFO';
    if (method !== 'FIFO' && method !== 'LIFO' && method !== 'FEFO') return;
    const activeLayer = getProductBatchesByMethod(state, prod)[0];
    if (!activeLayer) return;
    const nextCost = Number(activeLayer.unitCost ?? activeLayer.buyPrice);
    if (Number.isFinite(nextCost) && nextCost >= 0) {
      prod.costPrice = nextCost;
      if (Array.isArray(prod.units)) {
        prod.units.forEach((u) => {
          const uConv = Math.max(0.001, Number(u.conversionQty) || 1);
          u.unitCostPrice = Math.round(nextCost * uConv * 100) / 100;
        });
      }
    }
    const layerSupName = String(activeLayer.supplierName || '').trim();
    if (layerSupName && layerSupName !== 'Tanpa Supplier' && layerSupName !== 'Belum Ada Pembelian') {
      prod.supplier = layerSupName;
      prod.supplierId = activeLayer.supplierId || prod.supplierId || '';
      if ('supplierName' in prod) prod.supplierName = layerSupName;
    }
  }

  /**
   * Sinkronkan total stok, expired terdekat, HPP aktif, dan supplier aktif produk dari antrean batch-nya.
   */
  function syncProductFromBatches(state, productId) {
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) return;
    const orderedBatches = getProductBatchesByMethod(state, prod);
    if (orderedBatches.length > 0) {
      prod.stock = roundQty(orderedBatches.reduce((sum, b) => sum + (Number(b.remainingQty) || 0), 0));
      const fefoBatches = getProductBatchesFefo(state, productId);
      const nearestExp = fefoBatches.find((b) => b.expiryDate);
      if (nearestExp) prod.expiryDate = nearestExp.expiryDate;
      syncActiveLayerFields(state, prod);
    } else {
      const anyBatch = (state.productBatches || []).some((b) => b.productId === productId);
      if (anyBatch) {
        prod.stock = 0;
      }
    }
  }

  /**
   * Potong stok menggunakan metode aktif produk (FIFO, LIFO, FEFO, AVERAGE, LAST) dan hitung HPP aktual.
   */
  function deductStockFefo(state, product, qtyNeeded) {
    const qty = roundQty(qtyNeeded);
    const method = product?.hppMethod || 'FEFO';
    if (qty <= 0) return { ok: true, deductions: [], costSnapshot: product.costPrice || 0, method };
    if (roundQty(product.stock) + 1e-6 < qty) {
      return { ok: false, error: `Stok ${product.name} tidak mencukupi (tersisa ${product.stock} ${product.unit})` };
    }

    const batches = getProductBatchesByMethod(state, product);
    if (!batches.length) {
      product.stock = roundQty(Math.max(0, product.stock - qty));
      const snap = Number(product.costPrice) || 0;
      return {
        ok: true,
        method,
        deductions: [
          {
            batchId: '',
            batchCode: '-',
            expiryDate: product.expiryDate || '',
            receivedAt: '',
            qty,
            buyPrice: snap,
            afterRemaining: product.stock,
          },
        ],
        costSnapshot: snap,
      };
    }

    let remainingToTake = qty;
    const deductions = [];
    let totalCost = 0;

    for (const batch of batches) {
      if (remainingToTake <= 1e-6) break;
      const avail = Number(batch.remainingQty) || 0;
      const take = roundQty(Math.min(avail, remainingToTake));
      batch.remainingQty = roundQty(avail - take);
      remainingToTake = roundQty(remainingToTake - take);
      const bCost = Number(batch.unitCost ?? batch.buyPrice) || Number(product.costPrice) || 0;
      totalCost += take * bCost;
      deductions.push({
        batchId: batch.id,
        batchCode: batch.batchCode,
        expiryDate: batch.expiryDate || '',
        receivedAt: batch.receivedAt || '',
        supplierName: batch.supplierName || product.supplier || '',
        supplierId: batch.supplierId || product.supplierId || '',
        qty: take,
        buyPrice: bCost,
        afterRemaining: batch.remainingQty,
      });
    }

    // Jika batch lebih sedikit dari stok master (legacy fallback)
    if (remainingToTake > 1e-6) {
      totalCost += remainingToTake * (Number(product.costPrice) || 0);
      deductions.push({
        batchId: '',
        batchCode: 'STOK-AWAL',
        expiryDate: product.expiryDate || '',
        receivedAt: '',
        supplierName: product.supplier || '',
        supplierId: product.supplierId || '',
        qty: remainingToTake,
        buyPrice: Number(product.costPrice) || 0,
        afterRemaining: 0,
      });
    }

    let costSnapshot = Math.round((totalCost / qty) * 100) / 100;
    let totalCostOut = Math.round(totalCost * 100) / 100;
    if (method === 'AVERAGE' || method === 'LAST') {
      costSnapshot = Number(product.costPrice) || costSnapshot;
      totalCostOut = Math.round(costSnapshot * qty * 100) / 100;
    }

    syncProductFromBatches(state, product.id);
    return {
      ok: true,
      method,
      deductions,
      totalCost: totalCostOut,
      costSnapshot: Math.round(costSnapshot * 100) / 100,
    };
  }

  /**
   * Kembalikan stok & batch dari item transaksi POS yang sudah ada (digunakan saat edit transaksi selesai).
   */
  function restoreStockFromTxItems(state, txItems) {
    (txItems || []).forEach((it) => {
      const prod = (state.products || []).find((p) => p.id === it.productId);
      if (!prod) return;
      const baseQty = roundQty(
        it.baseQty !== undefined ? Number(it.baseQty) || 0 : (Number(it.qty) || 0) * Math.max(0.001, Number(it.conversionQty) || 1)
      );
      if (baseQty <= 0) return;

      const prodHasBatches = (state.productBatches || []).some((b) => b.productId === prod.id);
      if (!prodHasBatches) {
        prod.stock = roundQty((Number(prod.stock) || 0) + baseQty);
        return;
      }

      if (Array.isArray(it.layers) && it.layers.length) {
        let legacyRemainder = 0;
        it.layers.forEach((layer) => {
          const lQty = roundQty(Number(layer.qty) || 0);
          if (lQty <= 0) return;
          const batch = layer.batchId ? (state.productBatches || []).find((b) => b.id === layer.batchId) : null;
          if (batch) {
            batch.remainingQty = roundQty((Number(batch.remainingQty) || 0) + lQty);
          } else {
            legacyRemainder = roundQty(legacyRemainder + lQty);
          }
        });
        if (legacyRemainder > 0) {
          const fallbackBatch = (state.productBatches || []).find((b) => b.productId === prod.id);
          if (fallbackBatch) fallbackBatch.remainingQty = roundQty((Number(fallbackBatch.remainingQty) || 0) + legacyRemainder);
        }
      } else if (it.batchId) {
        const batch = (state.productBatches || []).find((b) => b.id === it.batchId);
        if (batch) {
          batch.remainingQty = roundQty((Number(batch.remainingQty) || 0) + baseQty);
        } else {
          const fallbackBatch = (state.productBatches || []).find((b) => b.productId === prod.id);
          if (fallbackBatch) fallbackBatch.remainingQty = roundQty((Number(fallbackBatch.remainingQty) || 0) + baseQty);
        }
      } else {
        const fallbackBatch = (state.productBatches || []).find((b) => b.productId === prod.id);
        if (fallbackBatch) fallbackBatch.remainingQty = roundQty((Number(fallbackBatch.remainingQty) || 0) + baseQty);
      }

      syncProductFromBatches(state, prod.id);
    });
  }

  /**
   * Ambil unit & faktor konversi valid terhadap satuan dasar (selalu > 0).
   */
  function getProductUnitConversion(product, unitName) {
    const baseUnit = String(product?.unit || product?.units?.[0]?.unitName || 'Pcs').trim() || 'Pcs';
    const targetName = String(unitName || baseUnit).trim();
    const matched = (product?.units || []).find(
      (u) => u && String(u.unitName || '').trim().toLowerCase() === targetName.toLowerCase()
    );
    const conv = matched ? Number(matched.conversionQty) : 1;
    const safeConv = Number.isFinite(conv) && conv > 0 ? roundQty(conv) : 1;
    return {
      unitName: matched?.unitName || targetName || baseUnit,
      conversionQty: safeConv,
      unitObj: matched || null,
    };
  }

  /**
   * Konversi qty pada satuan tertentu menjadi base_qty (satuan dasar).
   */
  function toBaseQty(product, qty, unitName) {
    const q = Number(qty) || 0;
    const { conversionQty } = getProductUnitConversion(product, unitName);
    return roundQty(q * conversionQty);
  }

  /**
   * Format ringkasan stok multi-satuan (mis. "50 Pcs • 2 Sak") berdasarkan stok satuan dasar.
   */
  function formatMultiUnitStock(product, baseQtyInput = undefined) {
    const baseUnit = String(product?.unit || product?.units?.[0]?.unitName || 'Pcs').trim() || 'Pcs';
    const baseQty = roundQty(Math.max(0, Number(baseQtyInput !== undefined ? baseQtyInput : product?.stock) || 0));
    const largerUnits = (product?.units || [])
      .filter((u) => u && Number(u.conversionQty) > 1)
      .slice()
      .sort((a, b) => Number(a.conversionQty) - Number(b.conversionQty));

    const fmtQ = (v) => {
      const r = roundQty(v);
      return Number.isInteger(r) ? String(r) : r.toLocaleString('id-ID', { maximumFractionDigits: 3 });
    };

    if (!largerUnits.length) {
      return {
        baseQty,
        baseUnit,
        unitsSummary: '',
        text: `${fmtQ(baseQty)} ${baseUnit}`,
      };
    }

    const parts = largerUnits.map((u) => {
      const conv = Number(u.conversionQty);
      if (baseQty <= 0) return `0 ${u.unitName}`;
      const whole = Math.floor((baseQty + 1e-6) / conv);
      const rem = roundQty(Math.max(0, baseQty - whole * conv));
      if (whole > 0 && rem <= 0.0005) {
        return `${fmtQ(whole)} ${u.unitName}`;
      }
      if (whole > 0) {
        return `${fmtQ(whole)} ${u.unitName} + ${fmtQ(rem)} ${baseUnit}`;
      }
      const frac = roundQty(baseQty / conv);
      return `${fmtQ(frac)} ${u.unitName}`;
    });

    const unitsSummary = parts.join(' • ');
    return {
      baseQty,
      baseUnit,
      unitsSummary,
      text: `${fmtQ(baseQty)} ${baseUnit} • ${unitsSummary}`,
    };
  }

  function inferParentRepackRatio(state, parentProd, childProd) {
    if (!parentProd || !childProd) return 0;
    const explicit = Number(childProd.repackRatio ?? childProd.repackYieldQty ?? 0);
    if (Number.isFinite(explicit) && explicit > 0) return roundQty(explicit);

    const childUnitLower = String(childProd.unit || '').trim().toLowerCase();
    const matchedParentUnit = (parentProd.units || []).find(
      (u) => u && Number(u.conversionQty) > 1 && String(u.unitName || '').trim().toLowerCase() === childUnitLower
    );
    if (matchedParentUnit) return roundQty(Number(matchedParentUnit.conversionQty));

    const rec = (state?.repackRecords || [])
      .slice()
      .reverse()
      .find((r) => r && r.sourceProductId === parentProd.id && r.targetProductId === childProd.id && Number(r.qtySource) > 0 && Number(r.qtyTarget) > 0);
    if (rec) return roundQty(Number(rec.qtyTarget) / Number(rec.qtySource));

    const extractGrams = (text) => {
      const s = String(text || '').toLowerCase();
      const kgMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:kg|kilo|kilogram)\b/);
      if (kgMatch) return parseFloat(kgMatch[1].replace(',', '.')) * 1000;
      const grMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:gr|gram|g)\b/);
      if (grMatch) return parseFloat(grMatch[1].replace(',', '.'));
      return 0;
    };
    const pGrams = extractGrams(`${parentProd.name} ${parentProd.unit}`);
    const cGrams = extractGrams(`${childProd.name} ${childProd.unit}`);
    if (pGrams > 0 && cGrams > 0 && pGrams >= cGrams) {
      return roundQty(pGrams / cGrams);
    }
    return 0;
  }

  /**
   * Pecah kemasan induk otomatis jika stok eceran/repack tidak cukup sementara kemasan induk masih tersedia.
   */
  function autoUnpackFromParentIfNeeded(state, product, requiredBaseQty) {
    const need = roundQty(requiredBaseQty);
    if (!product || need <= roundQty(product.stock) + 1e-6) {
      return { ok: true, unpacked: false };
    }
    if (!product.parentId) {
      return { ok: false, unpacked: false };
    }
    const parentProd = (state.products || []).find((p) => p && p.id === product.parentId);
    if (!parentProd || roundQty(parentProd.stock) <= 0) {
      return { ok: false, unpacked: false };
    }
    const yieldPerParent = inferParentRepackRatio(state, parentProd, product);
    if (!(yieldPerParent > 0)) {
      return { ok: false, unpacked: false };
    }

    const shortfall = roundQty(need - (Number(product.stock) || 0));
    const packsNeeded = Math.ceil((shortfall - 1e-6) / yieldPerParent);
    if (packsNeeded <= 0 || packsNeeded > roundQty(parentProd.stock) + 1e-6) {
      return { ok: false, unpacked: false };
    }

    const parentPrevStock = roundQty(parentProd.stock);
    const parentPrevHpp = Number(parentProd.costPrice) || 0;
    const dedRes = deductStockFefo(state, parentProd, packsNeeded);
    if (!dedRes.ok) {
      return { ok: false, unpacked: false };
    }

    const gainedChildQty = roundQty(packsNeeded * yieldPerParent);
    const totalParentCost = dedRes.totalCost !== undefined ? Number(dedRes.totalCost) : roundQty(dedRes.costSnapshot * packsNeeded);
    const unitHpp = Math.round(totalParentCost / Math.max(0.001, gainedChildQty));
    const childPrevStock = roundQty(product.stock);
    const childPrevHpp = Number(product.costPrice) || 0;
    const firstDed = dedRes.deductions?.[0] || {};
    const inheritedExp = firstDed.expiryDate || parentProd.expiryDate || product.expiryDate || '';

    const childHasBatches = (state.productBatches || []).some((b) => b.productId === product.id);
    let createdBatch = null;
    if (childHasBatches || (state.productBatches || []).some((b) => b.productId === parentProd.id)) {
      state.productBatches = state.productBatches || [];
      if (!childHasBatches && childPrevStock > 0) {
        state.productBatches.push({
          id: uid('bat'),
          productId: product.id,
          batchCode: 'STOK-AWAL',
          expiryDate: product.expiryDate || '',
          initialQty: childPrevStock,
          remainingQty: childPrevStock,
          buyPrice: childPrevHpp,
          unitCost: childPrevHpp,
          supplierName: product.supplier || 'Stok Awal',
          supplierId: product.supplierId || '',
          receivedAt: todayIso(),
          createdAt: new Date().toISOString(),
        });
      }
      createdBatch = {
        id: uid('bat'),
        productId: product.id,
        batchCode: `AUTO-RPK-${todayIso().slice(5).replace('-', '')}`,
        expiryDate: inheritedExp,
        initialQty: gainedChildQty,
        remainingQty: gainedChildQty,
        buyPrice: unitHpp,
        unitCost: unitHpp,
        supplierName: firstDed.supplierName || parentProd.supplier || product.supplier || 'Tanpa Supplier',
        supplierId: firstDed.supplierId || parentProd.supplierId || product.supplierId || '',
        receivedAt: todayIso(),
        createdAt: new Date().toISOString(),
      };
      state.productBatches = state.productBatches || [];
      state.productBatches.push(createdBatch);
      syncProductFromBatches(state, product.id);
      product.stock = roundQty(childPrevStock + gainedChildQty);
    } else {
      product.stock = roundQty(childPrevStock + gainedChildQty);
    }

    if (product.hppMethod === 'AVERAGE') {
      const avgRes = computeWeightedAverageCost(childPrevStock, childPrevHpp, gainedChildQty, unitHpp);
      product.costPrice = avgRes.newAvgCost;
    }

    state.repackRecords = state.repackRecords || [];
    state.repackRecords.push({
      id: uid('rpk'),
      timestamp: new Date().toISOString(),
      sourceProductId: parentProd.id,
      sourceBatchId: firstDed.batchId || '',
      targetProductId: product.id,
      targetBatchId: createdBatch?.id || '',
      qtySource: packsNeeded,
      qtyTarget: gainedChildQty,
      packagingCost: 0,
      unitHpp,
      inheritedExpiry: inheritedExp,
      autoUnpackPos: true,
    });

    return {
      ok: true,
      unpacked: true,
      parentProd,
      packsNeeded,
      gainedChildQty,
      unitHpp,
      totalParentCost,
      parentPrevStock,
      parentPrevHpp,
      childPrevStock,
      childPrevHpp,
      dedRes,
      createdBatch,
      inheritedExp,
    };
  }

  /**
   * Sinkronkan batch stok saat hasil Stok Opname diterapkan agar batch & stok master selalu konsisten.
   */
  function applyOpnameBatchAdjustment(state, product, physicalBaseQty, opts = {}) {
    if (!product) return { prevStock: 0, delta: 0 };
    const prevStock = roundQty(Number(product.stock) || 0);
    const targetQty = roundQty(Math.max(0, Number(physicalBaseQty) || 0));
    const delta = roundQty(targetQty - prevStock);
    if (Math.abs(delta) < 0.0005) {
      product.stock = targetQty;
      return { prevStock, delta: 0 };
    }

    state.productBatches = state.productBatches || [];
    const prodBatches = getProductBatchesByMethod(state, product);
    const cost = Number(product.costPrice) || 0;

    if (delta > 0) {
      const allProdBatches = state.productBatches.filter((b) => b.productId === product.id);
      if (allProdBatches.length > 0) {
        const newestBatch = prodBatches[prodBatches.length - 1] || allProdBatches[allProdBatches.length - 1];
        if (newestBatch) {
          newestBatch.remainingQty = roundQty((Number(newestBatch.remainingQty) || 0) + delta);
        }
      } else {
        state.productBatches.push({
          id: uid('bat'),
          productId: product.id,
          batchCode: `OPN-${todayIso().slice(5).replace('-', '')}`,
          expiryDate: product.expiryDate || '',
          initialQty: targetQty,
          remainingQty: targetQty,
          buyPrice: cost,
          unitCost: cost,
          supplierName: product.supplier || 'Penyesuaian Opname',
          supplierId: product.supplierId || '',
          receivedAt: opts.date || todayIso(),
          createdAt: new Date().toISOString(),
        });
      }
      syncProductFromBatches(state, product.id);
    } else if (delta < 0) {
      let remToDeduct = Math.abs(delta);
      for (const b of prodBatches) {
        if (remToDeduct <= 1e-6) break;
        const avail = Number(b.remainingQty) || 0;
        const take = roundQty(Math.min(avail, remToDeduct));
        b.remainingQty = roundQty(avail - take);
        remToDeduct = roundQty(remToDeduct - take);
      }
      syncProductFromBatches(state, product.id);
    }
    product.stock = targetQty;
    return { prevStock, delta };
  }

  PetStock.Store = {
    STORAGE_KEY,
    PRINTER_SETTINGS_KEY,
    PRINTER_SETTING_FIELDS,
    SECURITY_SETTINGS_KEY,
    SECURITY_SETTING_FIELDS,
    PIKET_STORAGE_KEY,
    PIKET_SHIFTS,
    ACCOUNTING_STORAGE_KEY,
    SESSION_STORAGE_KEY,
    SESSION_SENTINEL_KEY,
    POS_AUTO_HOLD_DRAFT_KEY,
    POS_RELOAD_CART_KEY,
    uid,
    todayIso,
    roundQty,
    DEFAULT_MASTER_UNITS,
    DEFAULT_EXPENSE_CATEGORIES,
    CASH_DENOMINATIONS,
    CUSTOMER_TYPES,
    CASHIER_ROLES,
    CASHIER_SHIFTS,
    RJAB_PERMISSION_CATALOG,
    SHOP_OPERATIONAL_HOURS,
    SHIFT_WINDOWS,
    HANDOVER_WINDOW,
    localDateIso,
    formatLocalHHmm,
    formatDateTimeId,
    toLocalIsoDate,
    normalizeCashierRole,
    toAppRole,
    fromAppRole,
    getDefaultJabatanByRole,
    sanitizeUsername,
    getDefaultRjabMatrix,
    normalizeRjabSettings,
    resolveUserRjabPermissions,
    normalizeAuditLogRecord,
    normalizeShiftType,
    getShiftWindowConfig,
    isHandoverWindow,
    detectShiftByTime,
    evaluateClockInTime,
    evaluateClockOutTime,
    normalizeCashierRecord,
    createDemoCashiers,
    normalizeAttendanceRecord,
    normalizeActiveCashierSession,
    normalizeShiftHandoverRecord,
    DEFAULT_SHIFT_TEMPLATES,
    getWeekMondayIso,
    addDaysToIso,
    getDaysInMonth,
    addMonthsToIso,
    getMonthDaysMeta,
    getShortShiftCode,
    isoDateOffset,
    normalizeShiftTemplateRecord,
    normalizeScheduleSettings,
    normalizeEmployeeRosterRecord,
    createDemoEmployeeRoster,
    normalizePiketShift,
    normalizePiketTaskRecord,
    createDefaultPiketTasks,
    normalizePiketCheckEntry,
    normalizePiketChecklists,
    loadPiketStore,
    savePiketStore,
    normalizeCustomerRecord,
    normalizeCustomerCustomPrices,
    recordCustomerCustomPrice,
    getCustomerCustomPrice,
    normalizeExpenseCategories,
    normalizeExpenseRecord,
    createDefaultPayrollSettings,
    normalizePayrollSettings,
    resolveEmployeePayrollRates,
    normalizePayrollRecord,
    createDefaultOpeningBalance,
    normalizeOpeningBalance,
    normalizeFundTransferRecord,
    normalizeSalesReturnRecord,
    normalizePurchaseReturnRecord,
    normalizeJournalEntryRecord,
    loadAccountingStore,
    saveAccountingStore,
    normalizeTransactionCreditFields,
    normalizePoShortageLogRecord,
    normalizePurchaseOrderPaymentFields,
    normalizePurchasePaymentFields,
    normalizeDenomBreakdown,
    normalizeDenomAmounts,
    normalizeDenomValidation,
    normalizeMasterUnits,
    syncSuppliersFromExistingPurchases,
    getDefaultSettings,
    createDemoSuppliers,
    createDemoCustomers,
    createInitialState,
    normalizeProduct,
    normalizeLoadedState,
    hasSavedLocalState,
    loadState,
    saveState,
    getDefaultPrinterSettings,
    normalizePrinterSettings,
    loadPrinterSettings,
    savePrinterSettings,
    getDefaultSecuritySettings,
    normalizeSecuritySettings,
    loadSecuritySettings,
    saveSecuritySettings,
    buildPersistableStateCopy,
    loadEphemeralSession,
    saveEphemeralSession,
    clearEphemeralSession,
    clearMemorySession,
    saveSessionSentinel,
    loadSessionSentinel,
    clearSessionSentinel,
    savePosAutoHoldDraft,
    loadPosAutoHoldDraft,
    clearPosAutoHoldDraft,
    savePosReloadCart,
    loadPosReloadCart,
    clearPosReloadCart,
    getProductBatchesFefo,
    getProductBatchesByMethod,
    computeWeightedAverageCost,
    syncProductFromBatches,
    restoreStockFromTxItems,
    deductStockFefo,
    getProductUnitConversion,
    toBaseQty,
    formatMultiUnitStock,
    autoUnpackFromParentIfNeeded,
    applyOpnameBatchAdjustment,
  };
})(window);
