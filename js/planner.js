(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});

  function roundCurrency(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  /**
   * Parse input harga Rupiah bergaya Indonesia ("Rp 12.345,67", "19000,5", "19.000")
   * maupun angka/desimal standar menjadi number valid dengan presisi hingga 2 desimal.
   */
  function parseRupiah(value) {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? roundCurrency(value) : 0;
    }
    let str = String(value ?? '').trim();
    if (!str) return 0;

    const isNegative = str.startsWith('-');
    str = str.replace(/rp/gi, '').replace(/[^\d.,]/g, '');
    if (!str) return 0;

    const hasDot = str.includes('.');
    const hasComma = str.includes(',');

    if (hasDot && hasComma) {
      const lastDot = str.lastIndexOf('.');
      const lastComma = str.lastIndexOf(',');
      if (lastComma > lastDot) {
        // Format Indonesia: 12.345,67
        str = str.replace(/\./g, '').replace(',', '.');
      } else {
        // Format US: 12,345.67
        str = str.replace(/,/g, '');
      }
    } else if (hasComma) {
      const parts = str.split(',');
      if (parts.length === 2 && parts[1].length <= 2) {
        // Koma desimal Indonesia: 19000,5 atau 12345,67
        str = parts[0] + '.' + parts[1];
      } else if (parts.length > 2) {
        const dec = parts.pop();
        str = parts.join('') + (dec.length <= 2 ? '.' + dec : dec);
      } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3) {
        str = parts.join('');
      } else {
        str = str.replace(',', '.');
      }
    } else if (hasDot) {
      const parts = str.split('.');
      if (parts.length > 2) {
        // Pemisah ribuan berulang: 1.250.000
        str = parts.join('');
      } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0') {
        // Pemisah ribuan tunggal bergaya Indonesia: 19.000 / 430.000
        str = parts.join('');
      }
      // Jika 1 atau 2 digit setelah titik (mis. 12345.67 atau 19000.5), biarkan sebagai desimal
    }

    const num = parseFloat(str);
    if (!Number.isFinite(num)) return 0;
    return roundCurrency(isNegative ? -num : num);
  }

  /**
   * Format angka ke Rupiah Indonesia dengan 2 angka desimal (titik ribuan, koma desimal).
   * Contoh: Rp 20.000,00 atau Rp 0,00.
   * @param {number|string} amount
   * @param {{ decimals?: number|'auto', showPrefix?: boolean }} options
   */
  function formatRupiah(amount, options = {}) {
    const { decimals = 2, showPrefix = true } = options;
    const val = typeof amount === 'string' ? parseRupiah(amount) : roundCurrency(amount);
    const sign = val < 0 ? '-' : '';
    const absVal = Math.abs(val);

    let fracDigits = 2;
    if (typeof decimals === 'number') {
      fracDigits = Math.max(0, Math.min(2, decimals));
    }

    const formatted = absVal.toLocaleString('id-ID', {
      minimumFractionDigits: fracDigits,
      maximumFractionDigits: fracDigits,
    });
    return (showPrefix ? sign + 'Rp ' : sign) + formatted;
  }

  function formatRupiahInput(amount) {
    return formatRupiah(amount, { decimals: 2, showPrefix: true });
  }

  /**
   * Format input Rupiah secara live saat kasir mengetik dengan mempertahankan
   * tanda koma desimal (maks 2 digit) dan menghitung posisi kursor baru yang stabil.
   */
  function formatLiveRupiahTyping(rawValue, caretPos = null) {
    const str = String(rawValue ?? '');
    const pos = caretPos === null || caretPos === undefined ? str.length : Math.max(0, Math.min(str.length, caretPos));
    const commaIdx = str.indexOf(',');
    const hasDecimal = commaIdx !== -1;

    // Hitung karakter bermakna (digit + koma desimal pertama) sebelum kursor
    let sigBefore = 0;
    let seenFirstComma = false;
    for (let i = 0; i < pos; i++) {
      const ch = str[i];
      if (/\d/.test(ch)) {
        sigBefore += 1;
      } else if (ch === ',' && !seenFirstComma) {
        seenFirstComma = true;
        sigBefore += 1;
      }
    }

    let intDigits = '';
    let decDigits = '';
    let prependedZero = false;

    if (hasDecimal) {
      const rawInt = str.slice(0, commaIdx).replace(/\D/g, '');
      if (!rawInt) {
        intDigits = '0';
        prependedZero = true;
      } else {
        intDigits = rawInt.replace(/^0+(?=\d)/, '') || '0';
      }
      decDigits = str.slice(commaIdx + 1).replace(/\D/g, '').slice(0, 2);
    } else {
      const rawInt = str.replace(/\D/g, '');
      if (!rawInt) return { formatted: '', caret: 0 };
      intDigits = rawInt.replace(/^0+(?=\d)/, '') || '0';
    }

    if (prependedZero && seenFirstComma) {
      sigBefore += 1;
    }

    const intFormatted = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const formatted = 'Rp ' + intFormatted + (hasDecimal ? ',' + decDigits : '');

    let newCaret = formatted.length;
    if (sigBefore <= 0) {
      newCaret = Math.min(3, formatted.length);
    } else {
      let seen = 0;
      for (let i = 0; i < formatted.length; i++) {
        if (/\d/.test(formatted[i]) || formatted[i] === ',') {
          seen += 1;
          if (seen === sigBefore) {
            newCaret = i + 1;
            break;
          }
        }
      }
    }

    return { formatted, caret: newCaret };
  }

  function parseQtyTiers(raw, fallbackUnit = '') {
    const cleanFallback = String(fallbackUnit || '').trim();
    if (Array.isArray(raw)) {
      return raw
        .map((t) => {
          const minQty = Math.max(0.01, Number(t?.minQty) || 0);
          const price = Math.max(0, parseRupiah(t?.price));
          const unitName = String(t?.unitName || cleanFallback || '').trim();
          return minQty > 0 && price >= 0 ? { unitName, minQty, price } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.minQty - b.minQty);
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw
        .split(',')
        .map((part) => {
          const [left, pr] = part.split(':').map((x) => x.trim());
          if (!left || pr === undefined) return null;
          let minQty = 0;
          let unitName = cleanFallback;
          if (left.includes('@')) {
            const [mPart, uPart] = left.split('@').map((x) => x.trim());
            minQty = Number(mPart) || 0;
            if (uPart) unitName = uPart;
          } else {
            minQty = Number(left) || 0;
          }
          const price = parseRupiah(pr);
          return minQty > 0 ? { unitName, minQty, price } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.minQty - b.minQty);
    }
    return [];
  }

  function formatNumber(num, decimals = 0) {
    const n = Number(num) || 0;
    return n.toLocaleString('id-ID', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function daysBetweenToday(dateStr) {
    if (!dateStr) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(dateStr + 'T00:00:00');
    if (isNaN(target.getTime())) return null;
    return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  }

  /**
   * Hitung seluruh metrik inventory planner & peringatan FEFO untuk satu produk.
   */
  function calculateProductMetrics(product, settings, pendingPoQty = 0) {
    const stock = Math.max(0, Number(product.stock) || 0);
    const avgDailySales = Math.max(0, Number(product.avgDailySales) || 0);
    const leadTime = Math.max(0, Number(product.leadTimeDays) || 0);
    const costPrice = Math.max(0, Number(product.costPrice) || 0);
    const sellPrice = Math.max(0, Number(product.sellPrice) || 0);
    const targetDays = Math.max(1, Number(product.targetCoverDays) || Number(settings.targetCoverDays) || 14);
    const safetyBufferDays = Math.max(0, Number(settings.safetyBufferDays) ?? 3);
    const overstockPct = Math.max(100, Number(settings.overstockThresholdPct) || 115) / 100;
    const expiryWarnDays = Math.max(1, Number(settings.expiryWarningDays) || 60);

    const hasManualSafety =
      product.safetyStock !== null &&
      product.safetyStock !== undefined &&
      product.safetyStock !== '';

    const safetyStock = hasManualSafety
      ? Math.max(0, Math.round(Number(product.safetyStock) || 0))
      : Math.ceil(avgDailySales * safetyBufferDays);

    const reorderPoint =
      avgDailySales > 0
        ? Math.ceil(avgDailySales * leadTime) + safetyStock
        : safetyStock;

    const maxStock =
      avgDailySales > 0
        ? Math.max(reorderPoint + 1, Math.ceil(avgDailySales * targetDays) + safetyStock)
        : safetyStock > 0
          ? safetyStock * 2
          : 0;

    const effectiveStock = stock + Math.max(0, Number(pendingPoQty) || 0);
    const daysOfSupply =
      avgDailySales > 0
        ? stock / avgDailySales
        : stock > 0
          ? Infinity
          : 0;

    const effectiveDaysOfSupply =
      avgDailySales > 0
        ? effectiveStock / avgDailySales
        : effectiveStock > 0
          ? Infinity
          : 0;

    const overstockLimit = maxStock === 0 ? 0 : Math.ceil(maxStock * overstockPct);

    let status = 'OPTIMAL';
    let statusLabel = 'Stok Aman';

    if (stock === 0 || (avgDailySales > 0 && effectiveStock <= safetyStock)) {
      status = 'CRITICAL';
      statusLabel = stock === 0 ? 'Stok Habis' : 'Kritis';
    } else if (avgDailySales > 0 && effectiveStock <= reorderPoint) {
      status = 'REORDER';
      statusLabel = 'Perlu Restok';
    } else if (stock > overstockLimit) {
      status = 'OVERSTOCK';
      statusLabel = avgDailySales === 0 ? 'Slow Moving / Over' : 'Overstock';
    }

    const recommendedOrderQty =
      status === 'CRITICAL' || status === 'REORDER'
        ? Math.max(1, Math.ceil(maxStock - effectiveStock))
        : 0;

    const orderPlan = getRecommendedOrderPlan(product, recommendedOrderQty);

    const overstockQty = status === 'OVERSTOCK' ? Math.max(0, stock - maxStock) : 0;
    const overstockValue = overstockQty * costPrice;
    const stockValue = stock * costPrice;
    const potentialRevenue = stock * sellPrice;

    // Peringatan Dini Kedaluwarsa (Merah < 30 hari, Kuning 30-60 hari)
    const daysUntilExpiry = daysBetweenToday(product.expiryDate);
    let expiryStatus = 'OK';
    let expirySeverity = 'none'; // none | warning | danger
    let expiryNote = '';
    if (daysUntilExpiry !== null) {
      if (daysUntilExpiry <= 0) {
        expiryStatus = 'EXPIRED';
        expirySeverity = 'danger';
        expiryNote = 'Sudah Expired';
      } else if (daysUntilExpiry < 30) {
        expiryStatus = 'EXPIRY_CRITICAL';
        expirySeverity = 'danger';
        expiryNote = `Exp < 30h (${daysUntilExpiry} hr) — Promo!`;
      } else if (daysUntilExpiry <= expiryWarnDays) {
        expiryStatus = 'NEAR_EXPIRY';
        expirySeverity = 'warning';
        expiryNote = `Exp ${daysUntilExpiry} hari lagi`;
      } else if (avgDailySales > 0 && daysOfSupply > daysUntilExpiry && stock > 0) {
        expiryStatus = 'SLOW_FOR_EXPIRY';
        expirySeverity = 'warning';
        expiryNote = `Stok tahan ${Math.round(daysOfSupply)}h > Exp ${daysUntilExpiry}h`;
      }
    }

    // Potensi Dead Stock (> 60 hari atau tidak bergerak dengan stok > 0)
    const isDeadStock = stock > 0 && (daysOfSupply === Infinity || daysOfSupply > 60);

    // Klasifikasi Stok Menipis & Habis (Mode: manual | rop | hybrid + Pre-PO Opname terverifikasi)
    const lowStockModeRaw = String(product.lowStockMode || 'hybrid').trim().toLowerCase();
    const lowStockMode = ['manual', 'rop', 'hybrid'].includes(lowStockModeRaw) ? lowStockModeRaw : 'hybrid';
    const hasManualMin =
      product.manualMinStock !== null &&
      product.manualMinStock !== undefined &&
      product.manualMinStock !== '' &&
      Number.isFinite(Number(product.manualMinStock));
    const manualMinStock = hasManualMin ? Math.max(0, Number(product.manualMinStock)) : null;

    const verifyValidDays = Math.max(1, Number(settings.opnameVerifyValidDays) || 7);
    let verifiedAgeDays = null;
    if (product.lastOpnameVerifiedAt) {
      const vt = new Date(product.lastOpnameVerifiedAt).getTime();
      if (Number.isFinite(vt)) verifiedAgeDays = Math.floor((Date.now() - vt) / 86400000);
    }
    const hasVerifiedOpname = Boolean(
      product.lastOpnameVerifiedAt &&
      verifiedAgeDays !== null &&
      verifiedAgeDays <= verifyValidDays &&
      product.lastOpnamePhysicalQty !== null &&
      product.lastOpnamePhysicalQty !== undefined &&
      Number.isFinite(Number(product.lastOpnamePhysicalQty))
    );
    const verifiedPhysicalQty = hasVerifiedOpname ? Math.max(0, Number(product.lastOpnamePhysicalQty)) : null;
    const effectiveBaseStockForPlan =
      hasVerifiedOpname && !product.lastOpnameSyncedToStock ? verifiedPhysicalQty : stock;
    const verifiedEffectiveStock = effectiveBaseStockForPlan + Math.max(0, Number(pendingPoQty) || 0);

    const ropNearThreshold =
      reorderPoint > 0
        ? Math.max(reorderPoint + 2, Math.ceil(reorderPoint * 1.25))
        : 0;
    const manualTriggered = hasManualMin && effectiveBaseStockForPlan <= manualMinStock;
    const ropTriggered =
      effectiveBaseStockForPlan <= 0 ||
      (avgDailySales > 0 && verifiedEffectiveStock <= reorderPoint);
    const ropNearTriggered =
      avgDailySales > 0 &&
      verifiedEffectiveStock > reorderPoint &&
      verifiedEffectiveStock <= ropNearThreshold;

    let lowStockAlertLevel = 'SAFE';
    let lowStockAlertLabel = 'Stok Aman';
    if (effectiveBaseStockForPlan <= 0) {
      lowStockAlertLevel = 'OUT_OF_STOCK';
      lowStockAlertLabel = 'Habis (0)';
    } else if (
      (lowStockMode === 'manual' && manualTriggered) ||
      (lowStockMode === 'rop' && ropTriggered) ||
      (lowStockMode === 'hybrid' && (manualTriggered || ropTriggered))
    ) {
      lowStockAlertLevel = 'LOW_STOCK';
      lowStockAlertLabel = 'Menipis';
    } else if (lowStockMode !== 'manual' && ropNearTriggered) {
      lowStockAlertLevel = 'NEAR_ROP';
      lowStockAlertLabel = 'Mendekati ROP';
    }

    let lowStockTriggerSource = 'NONE';
    if (effectiveBaseStockForPlan <= 0) {
      lowStockTriggerSource = 'OUT';
    } else if (lowStockMode === 'hybrid' && manualTriggered && (ropTriggered || ropNearTriggered)) {
      lowStockTriggerSource = 'BOTH';
    } else if (lowStockMode !== 'rop' && manualTriggered) {
      lowStockTriggerSource = 'MANUAL';
    } else if (lowStockMode !== 'manual' && (ropTriggered || ropNearTriggered)) {
      lowStockTriggerSource = 'ROP';
    }

    const isLowStockWatch = lowStockAlertLevel !== 'SAFE';
    const verifiedTargetStock = Math.max(
      maxStock,
      hasManualMin ? Math.max(manualMinStock * 2, manualMinStock + 1) : 0,
      ropNearThreshold
    );
    const verifiedRecommendedBaseQty = isLowStockWatch
      ? Math.max(1, Math.ceil(Math.max(verifiedTargetStock - verifiedEffectiveStock, 1)))
      : 0;
    const verifiedOrderPlan = getRecommendedOrderPlan(product, verifiedRecommendedBaseQty);

    return {
      stock,
      pendingPoQty,
      effectiveStock,
      avgDailySales,
      leadTime,
      targetDays,
      safetyStock,
      reorderPoint,
      maxStock,
      overstockLimit,
      daysOfSupply,
      effectiveDaysOfSupply,
      status,
      statusLabel,
      recommendedOrderQty,
      recommendedUnit: orderPlan.unitName,
      recommendedUnitQty: orderPlan.orderQty,
      recommendedConversionQty: orderPlan.conversionQty,
      recommendedIsWholesale: orderPlan.isWholesale,
      defaultOrderUnit: orderPlan.defaultUnitName,
      defaultOrderConversionQty: orderPlan.defaultConversionQty,
      recommendedCost: (orderPlan.equivalentBaseQty || recommendedOrderQty) * costPrice,
      lowStockMode,
      manualMinStock,
      hasVerifiedOpname,
      verifiedAgeDays,
      verifiedPhysicalQty,
      effectiveBaseStockForPlan,
      verifiedEffectiveStock,
      ropNearThreshold,
      manualTriggered,
      ropTriggered,
      ropNearTriggered,
      lowStockAlertLevel,
      lowStockAlertLabel,
      lowStockTriggerSource,
      isLowStockWatch,
      verifiedRecommendedBaseQty,
      verifiedRecommendedUnit: verifiedOrderPlan.unitName,
      verifiedRecommendedUnitQty: verifiedOrderPlan.orderQty,
      verifiedRecommendedConversionQty: verifiedOrderPlan.conversionQty,
      verifiedRecommendedCost: (verifiedOrderPlan.equivalentBaseQty || verifiedRecommendedBaseQty) * costPrice,
      overstockQty,
      overstockValue,
      stockValue,
      potentialRevenue,
      daysUntilExpiry,
      expiryStatus,
      expirySeverity,
      expiryNote,
      isDeadStock,
      monthlyRevenue: avgDailySales * 30 * sellPrice,
    };
  }

  function getPreferredWholesaleUnit(product) {
    const units = Array.isArray(product?.units) ? product.units : [];
    const bulkUnits = units.filter((u) => u && String(u.unitName || '').trim() && Number(u.conversionQty) > 1);
    if (!bulkUnits.length) return null;
    const sakMatches = bulkUnits
      .filter((u) => /\b(sak|karung|zak|bal)\b/i.test(String(u.unitName || '')))
      .sort((a, b) => Number(b.conversionQty) - Number(a.conversionQty));
    if (sakMatches.length) return sakMatches[0];
    const packMatches = bulkUnits
      .filter((u) => /\b(dus|karton|ctn|box|krat|ball|pack|lusin)\b/i.test(String(u.unitName || '')))
      .sort((a, b) => Number(b.conversionQty) - Number(a.conversionQty));
    if (packMatches.length) return packMatches[0];
    return null;
  }

  function getRecommendedOrderPlan(product, recommendedBaseQty) {
    const baseQty = Math.max(0, Math.round(Number(recommendedBaseQty) || 0));
    const baseUnit = String(product?.unit || 'Pcs').trim() || 'Pcs';
    const wholesaleUnit = getPreferredWholesaleUnit(product);
    if (wholesaleUnit) {
      const conv = Math.max(1, Number(wholesaleUnit.conversionQty) || 1);
      const unitName = String(wholesaleUnit.unitName).trim();
      const orderQty = baseQty > 0 ? Math.max(1, Math.ceil(baseQty / conv)) : 0;
      return {
        unitName,
        conversionQty: conv,
        orderQty,
        defaultUnitName: unitName,
        defaultConversionQty: conv,
        isWholesale: true,
        equivalentBaseQty: orderQty * conv,
      };
    }
    return {
      unitName: baseUnit,
      conversionQty: 1,
      orderQty: baseQty,
      defaultUnitName: baseUnit,
      defaultConversionQty: 1,
      isWholesale: false,
      equivalentBaseQty: baseQty,
    };
  }

  function convertOrderQtyForUnitChange(prevQty, prevConv, nextConv) {
    const q = Math.max(0, Number(prevQty) || 0);
    const pConv = Math.max(0.001, Number(prevConv) || 1);
    const nConv = Math.max(0.001, Number(nextConv) || 1);
    if (q <= 0) return 0;
    if (Math.abs(pConv - nConv) < 0.0001) return q;
    const baseEquiv = q * pConv;
    if (nConv > pConv) {
      return Math.max(1, Math.ceil(baseEquiv / nConv));
    }
    return Math.round((baseEquiv / nConv) * 1000) / 1000;
  }

  /**
   * Klasifikasi 3 Tier (Tier A, Tier B, Tier C) berbasis Pareto omzet 30 hari (80% / 95% / 100%).
   */
  const PRODUCT_TIERS = [
    { tier: 'A', label: 'Tier A', shortLabel: 'Tier A', desc: 'Kontributor omzet teratas (top 80% Pareto).' },
    { tier: 'B', label: 'Tier B', shortLabel: 'Tier B', desc: 'Kontributor omzet menengah (80%–95% Pareto).' },
    { tier: 'C', label: 'Tier C', shortLabel: 'Tier C', desc: 'Kontributor omzet sisanya atau perputaran lambat.' },
  ];

  function getTierMeta(tierCode) {
    const clean = String(tierCode || 'C').trim().toUpperCase();
    return PRODUCT_TIERS.find((t) => t.tier === clean) || PRODUCT_TIERS[2];
  }

  function attachAbcClasses(enrichedProducts) {
    const totalRev = enrichedProducts.reduce((s, p) => s + (p.metrics.monthlyRevenue || 0), 0);
    const sorted = enrichedProducts
      .slice()
      .sort((a, b) => b.metrics.monthlyRevenue - a.metrics.monthlyRevenue);

    let cumulative = 0;
    const classMap = {};
    const tierMap = {};
    sorted.forEach((p) => {
      const rev = p.metrics.monthlyRevenue || 0;
      cumulative += rev;
      let autoClass = 'C';
      if (totalRev > 0 && rev > 0 && !p.metrics.isDeadStock) {
        const ratio = (cumulative - rev * 0.5) / totalRev;
        autoClass = ratio <= 0.8 ? 'A' : ratio <= 0.95 ? 'B' : 'C';
      }
      classMap[p.id] = autoClass;

      const manualTier = String(p.tierOverride || '').trim().toUpperCase();
      tierMap[p.id] = ['A', 'B', 'C'].includes(manualTier) ? manualTier : autoClass;
    });

    enrichedProducts.forEach((p) => {
      p.metrics.abcClass = classMap[p.id] || 'C';
      const tierCode = tierMap[p.id] || 'C';
      p.metrics.tierClass = tierCode;
      p.metrics.tierMeta = getTierMeta(tierCode);
    });
    return enrichedProducts;
  }

  function buildPendingPoMap(purchaseOrders) {
    const map = {};
    (purchaseOrders || []).forEach((po) => {
      if (po.status === 'PENDING' || po.status === 'PARTIAL') {
        (po.items || []).forEach((item) => {
          const ordered = Math.max(0, Number(item.qty) || 0);
          const received = Math.max(0, Number(item.receivedQty) || 0);
          const shortClosed = Math.max(0, Number(item.shortClosedQty) || 0);
          const remaining = Math.max(0, ordered - received - shortClosed);
          const conv = Math.max(0.001, Number(item.conversionQty) || 1);
          if (remaining > 0) {
            map[item.productId] = (map[item.productId] || 0) + remaining * conv;
          }
        });
      }
    });
    return map;
  }

  function buildWhatsappOrderText(supplierName, items, storeSettings = {}) {
    const storeName = String(storeSettings?.storeName || 'WOLU WOLU PET STORE').trim().toUpperCase() || 'WOLU WOLU PET STORE';
    const cleanSupplier = String(supplierName || 'Supplier').trim().toUpperCase() || 'SUPPLIER';
    const list = Array.isArray(items) ? items : [];

    const lines = [
      `Halo *${cleanSupplier}*, mohon info stok & konfirmasi order *${storeName}*:`,
      '',
    ];

    let total = 0;
    list.forEach((it, idx) => {
      const unitCost = roundCurrency(it.effectiveCostPrice !== undefined ? it.effectiveCostPrice : it.costPrice);
      const qty = Number(it.orderQty) || 0;
      const sub = roundCurrency(qty * unitCost);
      total = roundCurrency(total + sub);
      const itemName = String(it.name || '-').trim().toUpperCase();
      const unitLabel = String(it.orderUnit || it.unit || 'PCS').trim().toUpperCase() || 'PCS';
      const qtyStr = Number.isInteger(qty) ? String(qty) : formatNumber(qty, 2);

      lines.push(`${idx + 1} ${itemName} *${qtyStr} ${unitLabel}*`);
    });

    lines.push('');
    lines.push(`Total: ${list.length} item | Est: ${formatRupiah(total)}`);
    return lines.join('\n');
  }

  function buildCombinedWhatsappOrderText(groupedBySupplier, storeSettings = {}) {
    const entries = Object.entries(groupedBySupplier || {}).filter(([, arr]) => Array.isArray(arr) && arr.length > 0);
    if (!entries.length) return '';
    if (entries.length === 1) {
      return buildWhatsappOrderText(entries[0][0], entries[0][1], storeSettings);
    }
    const storeName = String(storeSettings?.storeName || 'WOLU WOLU PET STORE').trim().toUpperCase() || 'WOLU WOLU PET STORE';

    const lines = [
      `Halo *DISTRIBUTOR / SUPPLIER*, mohon info stok & konfirmasi order *${storeName}*:`,
      '',
    ];

    let grandTotal = 0;
    let totalItems = 0;
    entries.forEach(([supName, items]) => {
      const cleanSup = String(supName || 'SUPPLIER').trim().toUpperCase();
      lines.push(`*${cleanSup}*`);
      let supTotal = 0;
      items.forEach((it, idx) => {
        const unitCost = roundCurrency(it.effectiveCostPrice !== undefined ? it.effectiveCostPrice : it.costPrice);
        const qty = Number(it.orderQty) || 0;
        const sub = roundCurrency(qty * unitCost);
        supTotal = roundCurrency(supTotal + sub);
        grandTotal = roundCurrency(grandTotal + sub);
        totalItems += 1;
        const itemName = String(it.name || '-').trim().toUpperCase();
        const unitLabel = String(it.orderUnit || it.unit || 'PCS').trim().toUpperCase() || 'PCS';
        const qtyStr = Number.isInteger(qty) ? String(qty) : formatNumber(qty, 2);
        lines.push(`${idx + 1} ${itemName} *${qtyStr} ${unitLabel}*`);
      });
      lines.push(`Subtotal: ${formatRupiah(supTotal)}`);
      lines.push('');
    });

    lines.push(`Total: ${totalItems} item | Est: ${formatRupiah(grandTotal)}`);
    return lines.join('\n');
  }

  // ==================== AI PRICE COMPARATOR HELPERS ====================
  function parseBonusRule(ruleText) {
    const txt = String(ruleText || '').toLowerCase();
    // Pola: "beli 10 gratis 1" atau "10 + 1" atau "buy 10 get 1"
    const m1 = txt.match(/(?:beli|buy)?\s*(\d+)\s*(?:karung|sak|dus|pcs|box)?\s*(?:gratis|free|\+|bonus)\s*(\d+)/i);
    if (m1) {
      const buyQty = Math.max(1, parseInt(m1[1], 10) || 1);
      const freeQty = Math.max(0, parseInt(m1[2], 10) || 0);
      return { buyQty, freeQty };
    }
    return { buyQty: 1, freeQty: 0 };
  }

  function computeEffectivePrice(buyPrice, bonusBuyQty = 1, bonusFreeQty = 0) {
    const price = Math.max(0, parseRupiah(buyPrice));
    const b = Math.max(1, Number(bonusBuyQty) || 1);
    const f = Math.max(0, Number(bonusFreeQty) || 0);
    if (f <= 0) return roundCurrency(price);
    return roundCurrency((price * b) / (b + f));
  }

  function getBestOffersByProduct(supplierPrices, purchases = [], products = []) {
    const prodMap = {};
    (products || []).forEach((p) => {
      if (p && p.id) prodMap[p.id] = p;
    });

    // Map per productId -> supplierKey -> { offer, lowestHistory, latestHistory, displayName }
    const productSuppliers = {};
    function ensureSlot(productId, supplierName) {
      const supName = String(supplierName || '').trim();
      if (!productId || !supName) return null;
      const supKey = supName.toLowerCase();
      if (!productSuppliers[productId]) productSuppliers[productId] = {};
      if (!productSuppliers[productId][supKey]) {
        productSuppliers[productId][supKey] = {
          supplierName: supName,
          offer: null,
          lowestHistory: null,
          latestHistory: null,
        };
      }
      return productSuppliers[productId][supKey];
    }

    (supplierPrices || []).forEach((sp) => {
      if (!sp || !sp.productId || !sp.supplierName) return;
      const slot = ensureSlot(sp.productId, sp.supplierName);
      if (!slot) return;
      const basePrice = Math.max(0, Number(sp.effectiveUnitPrice) || Number(sp.buyPrice) || 0);
      if (!slot.offer || basePrice < slot.offer.effectiveUnitPrice) {
        slot.offer = Object.assign({}, sp, {
          effectiveUnitPrice: basePrice,
          sourceType: 'OFFER',
          sourceLabel: 'Penawaran Agen',
        });
      }
    });

    (purchases || []).forEach((pur, purIdx) => {
      if (!pur || !pur.supplierName) return;
      const purDate = String(pur.purchaseDate || '');
      (pur.items || []).forEach((it) => {
        if (!it || !it.productId) return;
        const prod = prodMap[it.productId];
        let conv = Number(it.conversionQty) || 0;
        if (conv <= 0 && prod && Array.isArray(prod.units) && it.unitName) {
          const uMatch = prod.units.find(
            (u) => String(u.unitName || '').trim().toLowerCase() === String(it.unitName).trim().toLowerCase()
          );
          if (uMatch) conv = Number(uMatch.conversionQty) || 0;
        }
        if (conv <= 0) conv = 1;

        const rawBuyPrice = Math.max(0, Number(it.buyPrice) || 0);
        const baseCost =
          it.baseCostPrice !== undefined && Number(it.baseCostPrice) > 0
            ? roundCurrency(Number(it.baseCostPrice))
            : roundCurrency(rawBuyPrice / conv);
        if (baseCost <= 0) return;

        const slot = ensureSlot(it.productId, pur.supplierName);
        if (!slot) return;

        const entry = {
          productId: it.productId,
          supplierName: pur.supplierName.trim(),
          effectiveUnitPrice: baseCost,
          buyPrice: rawBuyPrice,
          rawUnitName: it.unitName || prod?.unit || 'Pcs',
          conversionQty: conv,
          purchaseDate: purDate,
          txNo: pur.transactionNo || '',
          orderIdx: purIdx,
        };

        if (
          !slot.lowestHistory ||
          baseCost < slot.lowestHistory.effectiveUnitPrice ||
          (Math.abs(baseCost - slot.lowestHistory.effectiveUnitPrice) < 0.01 &&
            purDate >= slot.lowestHistory.purchaseDate)
        ) {
          slot.lowestHistory = entry;
        }

        if (
          !slot.latestHistory ||
          purDate > slot.latestHistory.purchaseDate ||
          (purDate === slot.latestHistory.purchaseDate && purIdx >= slot.latestHistory.orderIdx)
        ) {
          slot.latestHistory = entry;
        }
      });
    });

    const bestMap = {};
    Object.entries(productSuppliers).forEach(([productId, supSlots]) => {
      const mergedList = Object.values(supSlots)
        .map((slot) => {
          const offer = slot.offer;
          const low = slot.lowestHistory;
          const lat = slot.latestHistory;

          if (offer && (!low || offer.effectiveUnitPrice <= low.effectiveUnitPrice)) {
            return Object.assign({}, offer, {
              sourceType: 'OFFER',
              sourceLabel: 'Penawaran Agen',
              lastBuyPrice: lat ? lat.effectiveUnitPrice : null,
              lastBuyDate: lat ? lat.purchaseDate : '',
              lowestHistoryPrice: low ? low.effectiveUnitPrice : null,
            });
          }

          if (low) {
            const sameAsLast = lat && Math.abs(low.effectiveUnitPrice - lat.effectiveUnitPrice) < 0.01;
            const sourceType = sameAsLast ? 'HISTORY_LAST' : 'HISTORY_CHEAPEST';
            const sourceLabel = sameAsLast ? 'Terakhir Beli' : 'Termurah (Riwayat)';
            return {
              id: `hist_${productId}_${slot.supplierName}`,
              supplierName: slot.supplierName,
              productId,
              buyPrice: low.buyPrice,
              effectiveUnitPrice: low.effectiveUnitPrice,
              rawUnitName: low.rawUnitName,
              conversionQty: low.conversionQty,
              bonusRule: low.txNo ? `Faktur ${low.txNo}` : 'Riwayat Pembelian',
              purchaseDate: low.purchaseDate,
              lastBuyPrice: lat ? lat.effectiveUnitPrice : low.effectiveUnitPrice,
              lastBuyDate: lat ? lat.purchaseDate : low.purchaseDate,
              offerPrice: offer ? offer.effectiveUnitPrice : null,
              sourceType,
              sourceLabel,
            };
          }

          return offer;
        })
        .filter(Boolean)
        .sort((a, b) => (Number(a.effectiveUnitPrice) || 0) - (Number(b.effectiveUnitPrice) || 0));

      if (!mergedList.length) return;
      if (mergedList[0].sourceType === 'HISTORY_LAST') {
        mergedList[0].sourceLabel = 'Termurah (Riwayat)';
      }

      const bySupplier = {};
      mergedList.forEach((item) => {
        bySupplier[String(item.supplierName || '').trim().toLowerCase()] = item;
      });

      bestMap[productId] = {
        cheapest: mergedList[0],
        runnerUp: mergedList[1] || null,
        all: mergedList,
        bySupplier,
      };
    });

    return bestMap;
  }

  // ==================== 4 MODE HARGA & VALIDASI TENGKULAK ====================
  function getLowestPricePerBaseUnit(product) {
    const candidates = [Number(product.sellPrice) || 0];
    if (product.tierPrices) {
      ['umum', 'member', 'reseller'].forEach((k) => {
        const v = Number(product.tierPrices[k]);
        if (v > 0) candidates.push(v);
      });
    }
    parseQtyTiers(product.qtyTiers, product.unit).forEach((t) => {
      const v = Number(t.price);
      if (v <= 0) return;
      const tierUnit = String(t.unitName || product.unit || '').trim().toLowerCase();
      const matchedUnit = (product.units || []).find(
        (u) => String(u.unitName || '').trim().toLowerCase() === tierUnit
      );
      const conv = Math.max(0.001, Number(matchedUnit?.conversionQty) || 1);
      candidates.push(roundCurrency(v / conv));
    });
    const baseUnitObj = (product.units || []).find((u) => Number(u.conversionQty) === 1);
    if (baseUnitObj && Number(baseUnitObj.unitSellingPrice) > 0) {
      candidates.push(Number(baseUnitObj.unitSellingPrice));
    }
    const positive = candidates.filter((v) => v > 0);
    return positive.length ? Math.min(...positive) : 0;
  }

  function resolveRegularUnitPrice(product, unitObj, qty, customer) {
    const conv = Math.max(0.001, Number(unitObj?.conversionQty) || 1);
    const mode = product.pricingMode || 'SINGLE';
    const custType = customer?.customerType || 'UMUM';

    if (mode === 'UNIT' && unitObj && Number(unitObj.unitSellingPrice) >= 0) {
      if (Number(unitObj.unitSellingPrice) > 0) {
        return roundCurrency(Number(unitObj.unitSellingPrice));
      }
    }

    if (mode === 'TIER' && product.tierPrices) {
      let basePrice = Number(product.tierPrices.umum) || Number(product.sellPrice) || 0;
      if (custType === 'MEMBER' && Number(product.tierPrices.member) > 0) {
        basePrice = Number(product.tierPrices.member);
      } else if (custType === 'TENGKULAK' && Number(product.tierPrices.reseller) > 0) {
        basePrice = Number(product.tierPrices.reseller);
      }
      return roundCurrency(basePrice * conv);
    }

    const rawTiers = Array.isArray(product.qtyTiers)
      ? product.qtyTiers
      : parseQtyTiers(product.qtyTiers, product.unit);
    if (mode === 'QTY_TIER' && rawTiers.length) {
      const targetUnitName = String(unitObj?.unitName || product.unit || '').trim();
      const targetUnitLower = targetUnitName.toLowerCase();
      const baseUnitLower = String(product.unit || '').trim().toLowerCase();

      // 1. Cari tier khusus untuk satuan yang dipilih di transaksi kasir (cocokkan qty dalam satuan tersebut)
      const explicitUnitTiers = parseQtyTiers(
        rawTiers.filter((t) => {
          const tUnit = String(t?.unitName || product.unit || '').trim().toLowerCase();
          return Boolean(tUnit) && tUnit === targetUnitLower;
        }),
        targetUnitName
      );
      if (explicitUnitTiers.length) {
        const matched = explicitUnitTiers
          .slice()
          .filter((t) => qty >= (Number(t.minQty) || 0) && Number(t.price) > 0)
          .sort((a, b) => Number(b.minQty) - Number(a.minQty))[0];
        if (matched) return roundCurrency(Number(matched.price));
      }

      // 2. Fallback kompatibilitas data lama tanpa unitName ketika memakai satuan konversi
      if (!explicitUnitTiers.length && targetUnitLower !== baseUnitLower && !(unitObj && Number(unitObj.unitSellingPrice) > 0)) {
        const legacyTiers = parseQtyTiers(
          rawTiers.filter((t) => !String(t?.unitName || '').trim())
        );
        if (legacyTiers.length) {
          const baseQty = qty * conv;
          const matchedLegacy = legacyTiers
            .slice()
            .filter((t) => baseQty >= (Number(t.minQty) || 0) && Number(t.price) > 0)
            .sort((a, b) => Number(b.minQty) - Number(a.minQty))[0];
          if (matchedLegacy) return roundCurrency(Number(matchedLegacy.price) * conv);
        }
      }
    }

    // Default / SINGLE
    if (unitObj && conv !== 1 && Number(unitObj.unitSellingPrice) > 0) {
      return roundCurrency(Number(unitObj.unitSellingPrice));
    }
    return roundCurrency((Number(product.sellPrice) || 0) * conv);
  }

  function resolveCustomerCustomUnitPrice(customPricesMap, customerId, productId, unitName, conv = 1) {
    if (!customPricesMap || !customerId || !productId) return null;
    if (PetStock.Store && typeof PetStock.Store.getCustomerCustomPrice === 'function') {
      return PetStock.Store.getCustomerCustomPrice(customPricesMap, customerId, productId, unitName, conv);
    }
    const entry = customPricesMap?.[customerId]?.[productId];
    if (entry === undefined || entry === null) return null;
    if (typeof entry === 'number') return roundCurrency(Math.max(0, entry) * conv);
    const unitKey = String(unitName || '').trim().toLowerCase();
    if (unitKey && entry.byUnit && entry.byUnit[unitKey] && Number.isFinite(Number(entry.byUnit[unitKey].unitPrice))) {
      return roundCurrency(Math.max(0, Number(entry.byUnit[unitKey].unitPrice)));
    }
    if (entry.lastUnitPrice !== undefined && entry.lastUnitPrice !== null && Number.isFinite(Number(entry.lastUnitPrice))) {
      const savedConv = Math.max(0.001, Number(entry.conversionQty) || 1);
      if (!unitKey || !entry.lastUnitName || unitKey === String(entry.lastUnitName).trim().toLowerCase()) {
        return roundCurrency(Math.max(0, Number(entry.lastUnitPrice)));
      }
      return roundCurrency(Math.max(0, (Number(entry.lastUnitPrice) / savedConv) * conv));
    }
    return null;
  }

  /**
   * Evaluasi keranjang POS + validasi 4 aturan harga Tengkulak secara bersamaan:
   * 1. Pelanggan terdaftar bertipe TENGKULAK dan memiliki shopName terisi
   * 2. Keranjang memuat >= 4 jenis item yang berbeda
   * 3. Harga Tengkulak = Harga Terendah per Pcs - Rp 500
   * 4. Total akhir setelah potongan >= Rp 250.000
   */
  function evaluatePosCart(cartItems, products, customer, settings, extraOptions = {}) {
    const minItems = Math.max(1, Number(settings?.resellerMinItems) || 4);
    const minTotal = Math.max(0, Number(settings?.resellerMinTotal) || 250000);
    const discPerPcs = Math.max(0, Number(settings?.resellerDiscountPerPcs) || 500);

    const distinctProductIds = new Set(cartItems.map((it) => it.productId));
    const distinctCount = distinctProductIds.size;
    const isSpecialCustomer = customer?.customerType === 'KHUSUS';
    const customPricesMap = extraOptions?.customerCustomPrices || null;

    const lines = cartItems.map((item) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return null;
      const units = product.units || [];
      const unitObj =
        units.find(
          (u) => String(u.unitName || '').trim().toLowerCase() === String(item.unitName || '').trim().toLowerCase()
        ) ||
        units[0] || {
          unitName: product.unit,
          conversionQty: 1,
          unitSellingPrice: product.sellPrice,
        };
      const conv = Math.max(0.001, Number(unitObj.conversionQty) || 1);
      const qty = Math.max(0, Number(item.qty) || 0);
      const allowManualPrice = Boolean(product.flexiblePrice) || isSpecialCustomer;
      const hasManualPrice =
        allowManualPrice &&
        item.manualUnitPrice !== undefined &&
        item.manualUnitPrice !== null &&
        Number.isFinite(Number(item.manualUnitPrice));
      const historicalCustomPrice = isSpecialCustomer
        ? resolveCustomerCustomUnitPrice(customPricesMap, customer.id, product.id, unitObj.unitName, conv)
        : null;
      const regularUnitPrice = hasManualPrice
        ? roundCurrency(Math.max(0, Number(item.manualUnitPrice)))
        : historicalCustomPrice !== null
          ? historicalCustomPrice
          : resolveRegularUnitPrice(product, unitObj, qty, customer);
      const lowestPerPcs = getLowestPricePerBaseUnit(product);
      const tengkulakUnitPrice = roundCurrency(Math.max(0, lowestPerPcs - discPerPcs) * conv);
      const grossSubtotal = roundCurrency(qty * regularUnitPrice);
      const rawManualDiscount = Math.max(0, Number(item.manualDiscount) || 0);
      const manualDiscount = roundCurrency(Math.min(grossSubtotal, rawManualDiscount));

      return {
        cartLineId: item.cartLineId,
        product,
        productId: product.id,
        sku: product.sku,
        barcode: product.barcode || '',
        category: product.category || '-',
        name: product.name,
        unitName: unitObj.unitName,
        conversionQty: conv,
        qty,
        baseQty: Math.round(qty * conv * 1000) / 1000,
        regularUnitPrice,
        tengkulakUnitPrice: Math.min(regularUnitPrice, tengkulakUnitPrice),
        appliedUnitPrice: regularUnitPrice,
        isTengkulakPrice: false,
        isPriceEditable: allowManualPrice,
        isCustomCustomerPrice: isSpecialCustomer && (hasManualPrice || historicalCustomPrice !== null),
        hasHistoricalCustomPrice: isSpecialCustomer && historicalCustomPrice !== null,
        grossSubtotal,
        tengkulakDiscount: 0,
        manualDiscount,
        lineDiscount: manualDiscount,
        subtotal: roundCurrency(Math.max(0, grossSubtotal - manualDiscount)),
      };
    }).filter(Boolean);

    const regularSubtotal = roundCurrency(lines.reduce((sum, l) => sum + l.grossSubtotal, 0));
    const tengkulakProjectedTotal = roundCurrency(
      lines.reduce((sum, l) => sum + roundCurrency(l.qty * l.tengkulakUnitPrice), 0)
    );

    const isRegisteredTengkulak =
      Boolean(customer) &&
      customer.customerType === 'TENGKULAK' &&
      Boolean((customer.shopName || '').trim());
    const hasEnoughItems = distinctCount >= minItems;
    const meetsMinSpend = tengkulakProjectedTotal >= minTotal;

    const isResellerApplied = isRegisteredTengkulak && hasEnoughItems && meetsMinSpend && lines.length > 0;

    if (isResellerApplied) {
      lines.forEach((l) => {
        l.appliedUnitPrice = l.tengkulakUnitPrice;
        l.isTengkulakPrice = l.tengkulakUnitPrice < l.regularUnitPrice;
        const appliedGross = roundCurrency(l.qty * l.appliedUnitPrice);
        l.tengkulakDiscount = roundCurrency(Math.max(0, l.grossSubtotal - appliedGross));
        l.manualDiscount = roundCurrency(Math.min(appliedGross, l.manualDiscount));
        l.lineDiscount = roundCurrency(l.tengkulakDiscount + l.manualDiscount);
        l.subtotal = roundCurrency(Math.max(0, appliedGross - l.manualDiscount));
      });
    }

    const itemsNetSubtotal = roundCurrency(lines.reduce((sum, l) => sum + l.subtotal, 0));
    const resellerSavings = roundCurrency(lines.reduce((sum, l) => sum + l.tengkulakDiscount, 0));
    const lineManualDiscountTotal = roundCurrency(lines.reduce((sum, l) => sum + l.manualDiscount, 0));
    const orderDiscount = roundCurrency(Math.min(itemsNetSubtotal, Math.max(0, Number(extraOptions?.orderDiscount) || 0)));
    const taxFee = roundCurrency(Math.max(0, Number(extraOptions?.taxFee) || 0));
    const totalDiscount = roundCurrency(resellerSavings + lineManualDiscountTotal + orderDiscount);
    const grandTotal = roundCurrency(Math.max(0, itemsNetSubtotal - orderDiscount + taxFee));

    return {
      lines,
      distinctCount,
      regularSubtotal,
      itemsNetSubtotal,
      tengkulakProjectedTotal,
      grandTotal,
      resellerSavings,
      lineManualDiscountTotal,
      orderDiscount,
      taxFee,
      totalDiscount,
      validation: {
        isRegisteredTengkulak,
        hasEnoughItems,
        meetsMinSpend,
        minItems,
        minTotal,
        discPerPcs,
        isResellerApplied,
      },
    };
  }

  function calculateUnitMarkupPct(costPrice, sellPrice) {
    const hpp = Number(costPrice);
    const sell = Number(sellPrice);
    if (!Number.isFinite(hpp) || hpp <= 0 || !Number.isFinite(sell)) return null;
    return ((sell - hpp) / hpp) * 100;
  }

  function formatUnitMarkupPct(pct) {
    if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) return '-';
    const val = Number(pct);
    const abs = Math.abs(val);
    const decimals = abs > 0 && abs < 0.1 ? 2 : 1;
    const factor = decimals === 2 ? 100 : 10;
    const rounded = Math.round(val * factor) / factor;
    const normalized = Math.abs(rounded) < 1e-9 ? 0 : rounded;
    const sign = normalized > 0 ? '+' : '';
    const numStr = formatNumber(normalized, decimals);
    return `${sign}${numStr}%`;
  }

  function parsePercentInput(raw) {
    if (raw === null || raw === undefined) return null;
    const s = String(raw)
      .replace(/%/g, '')
      .replace(/\s+/g, '')
      .trim();
    if (!s || s === '-' || s === '+') return null;
    const normalized = s.includes(',') && s.includes('.')
      ? s.replace(/\./g, '').replace(',', '.')
      : s.replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  }

  function applyPriceRounding(price, step = 0) {
    const val = Math.max(0, Number(price) || 0);
    const s = Math.max(0, Number(step) || 0);
    if (val <= 0) return 0;
    if (s <= 0) return roundCurrency(val);
    const rounded = Math.round(val / s) * s;
    return rounded > 0 ? rounded : s;
  }

  function calculateSellingPriceFromMarkup(costPrice, markupPct, roundStep = 0) {
    const hpp = Math.max(0, Number(costPrice) || 0);
    if (hpp <= 0 || markupPct === null || markupPct === undefined || !Number.isFinite(Number(markupPct))) {
      return 0;
    }
    const rawSell = hpp * (1 + Number(markupPct) / 100);
    if (rawSell <= 0) return 0;
    return applyPriceRounding(rawSell, roundStep);
  }

  PetStock.Planner = {
    roundCurrency,
    parseRupiah,
    formatRupiah,
    formatRupiahInput,
    formatLiveRupiahTyping,
    calculateUnitMarkupPct,
    formatUnitMarkupPct,
    parsePercentInput,
    applyPriceRounding,
    calculateSellingPriceFromMarkup,
    parseQtyTiers,
    formatNumber,
    daysBetweenToday,
    getPreferredWholesaleUnit,
    getRecommendedOrderPlan,
    convertOrderQtyForUnitChange,
    calculateProductMetrics,
    PRODUCT_TIERS,
    getTierMeta,
    attachAbcClasses,
    buildPendingPoMap,
    buildWhatsappOrderText,
    buildCombinedWhatsappOrderText,
    parseBonusRule,
    computeEffectivePrice,
    getBestOffersByProduct,
  };

  PetStock.Pricing = {
    getLowestPricePerBaseUnit,
    resolveRegularUnitPrice,
    resolveCustomerCustomUnitPrice,
    evaluatePosCart,
  };
})(window);
