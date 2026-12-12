(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});

  function formatRupiah(amount) {
    const val = Math.round(Number(amount) || 0);
    const sign = val < 0 ? '-' : '';
    return sign + 'Rp ' + Math.abs(val).toLocaleString('id-ID');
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
      recommendedCost: recommendedOrderQty * costPrice,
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

  /**
   * Klasifikasi ABC berdasarkan kontribusi omzet 30 hari (Pareto 80% / 95% / 100%).
   */
  function attachAbcClasses(enrichedProducts) {
    const totalRev = enrichedProducts.reduce((s, p) => s + (p.metrics.monthlyRevenue || 0), 0);
    const sorted = enrichedProducts
      .slice()
      .sort((a, b) => b.metrics.monthlyRevenue - a.metrics.monthlyRevenue);

    let cumulative = 0;
    const classMap = {};
    sorted.forEach((p) => {
      const rev = p.metrics.monthlyRevenue || 0;
      cumulative += rev;
      if (totalRev <= 0 || rev <= 0 || p.metrics.isDeadStock) {
        classMap[p.id] = 'C';
      } else {
        const ratio = (cumulative - rev * 0.5) / totalRev;
        classMap[p.id] = ratio <= 0.8 ? 'A' : ratio <= 0.95 ? 'B' : 'C';
      }
    });

    enrichedProducts.forEach((p) => {
      p.metrics.abcClass = classMap[p.id] || 'C';
    });
    return enrichedProducts;
  }

  function buildPendingPoMap(purchaseOrders) {
    const map = {};
    (purchaseOrders || []).forEach((po) => {
      if (po.status === 'PENDING') {
        (po.items || []).forEach((item) => {
          map[item.productId] = (map[item.productId] || 0) + (Number(item.qty) || 0);
        });
      }
    });
    return map;
  }

  function buildWhatsappOrderText(supplierName, items, storeSettings) {
    const todayStr = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
    const lines = [
      `Halo *${supplierName}*,`,
      `Kami dari *${storeSettings.storeName || 'WOLU WOLU PET STORE'}* ingin melakukan pemesanan restok (${todayStr}):`,
      '',
    ];
    let total = 0;
    items.forEach((it, idx) => {
      const unitCost = it.effectiveCostPrice || it.costPrice;
      const sub = it.orderQty * unitCost;
      total += sub;
      lines.push(`${idx + 1}. ${it.name} (${it.sku}) — *${it.orderQty} ${it.unit}*`);
    });
    lines.push('');
    lines.push(`Estimasi Total: *${formatRupiah(total)}*`);
    if (storeSettings.storeAddress) {
      lines.push(`Alamat Kirim: ${storeSettings.storeAddress}`);
    }
    lines.push('Mohon konfirmasi ketersediaan & jadwal pengirimannya. Terima kasih 🙏');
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
    const price = Math.max(0, Number(buyPrice) || 0);
    const b = Math.max(1, Number(bonusBuyQty) || 1);
    const f = Math.max(0, Number(bonusFreeQty) || 0);
    if (f <= 0) return Math.round(price);
    return Math.round((price * b) / (b + f));
  }

  function getBestOffersByProduct(supplierPrices) {
    const grouped = {};
    (supplierPrices || []).forEach((sp) => {
      if (!sp.productId) return;
      if (!grouped[sp.productId]) grouped[sp.productId] = [];
      grouped[sp.productId].push(sp);
    });
    const bestMap = {};
    Object.entries(grouped).forEach(([productId, list]) => {
      const sorted = list
        .slice()
        .sort((a, b) => (Number(a.effectiveUnitPrice) || a.buyPrice) - (Number(b.effectiveUnitPrice) || b.buyPrice));
      bestMap[productId] = {
        cheapest: sorted[0],
        runnerUp: sorted[1] || null,
        all: sorted,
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
    (product.qtyTiers || []).forEach((t) => {
      const v = Number(t.price);
      if (v > 0) candidates.push(v);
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

    if (mode === 'UNIT' && unitObj && Number(unitObj.unitSellingPrice) > 0) {
      return Math.round(Number(unitObj.unitSellingPrice));
    }

    if (mode === 'TIER' && product.tierPrices) {
      let basePrice = Number(product.tierPrices.umum) || Number(product.sellPrice) || 0;
      if (custType === 'MEMBER' && Number(product.tierPrices.member) > 0) {
        basePrice = Number(product.tierPrices.member);
      } else if (custType === 'TENGKULAK' && Number(product.tierPrices.reseller) > 0) {
        basePrice = Number(product.tierPrices.reseller);
      }
      return Math.round(basePrice * conv);
    }

    if (mode === 'QTY_TIER' && Array.isArray(product.qtyTiers) && product.qtyTiers.length) {
      const baseQty = qty * conv;
      const matched = product.qtyTiers
        .slice()
        .filter((t) => baseQty >= (Number(t.minQty) || 0) && Number(t.price) > 0)
        .sort((a, b) => Number(b.minQty) - Number(a.minQty))[0];
      if (matched) return Math.round(Number(matched.price) * conv);
    }

    // Default / SINGLE
    if (unitObj && conv !== 1 && Number(unitObj.unitSellingPrice) > 0) {
      return Math.round(Number(unitObj.unitSellingPrice));
    }
    return Math.round((Number(product.sellPrice) || 0) * conv);
  }

  /**
   * Evaluasi keranjang POS + validasi 4 aturan harga Tengkulak secara bersamaan:
   * 1. Pelanggan terdaftar bertipe TENGKULAK dan memiliki shopName terisi
   * 2. Keranjang memuat >= 4 jenis item yang berbeda
   * 3. Harga Tengkulak = Harga Terendah per Pcs - Rp 500
   * 4. Total akhir setelah potongan >= Rp 250.000
   */
  function evaluatePosCart(cartItems, products, customer, settings) {
    const minItems = Math.max(1, Number(settings?.resellerMinItems) || 4);
    const minTotal = Math.max(0, Number(settings?.resellerMinTotal) || 250000);
    const discPerPcs = Math.max(0, Number(settings?.resellerDiscountPerPcs) || 500);

    const distinctProductIds = new Set(cartItems.map((it) => it.productId));
    const distinctCount = distinctProductIds.size;

    const lines = cartItems.map((item) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return null;
      const units = product.units || [];
      const unitObj = units.find((u) => u.unitName === item.unitName) || units[0] || {
        unitName: product.unit,
        conversionQty: 1,
        unitSellingPrice: product.sellPrice,
      };
      const conv = Math.max(0.001, Number(unitObj.conversionQty) || 1);
      const qty = Math.max(0, Number(item.qty) || 0);
      const regularUnitPrice = resolveRegularUnitPrice(product, unitObj, qty, customer);
      const lowestPerPcs = getLowestPricePerBaseUnit(product);
      const tengkulakUnitPrice = Math.round(Math.max(0, lowestPerPcs - discPerPcs) * conv);

      return {
        cartLineId: item.cartLineId,
        product,
        productId: product.id,
        sku: product.sku,
        name: product.name,
        unitName: unitObj.unitName,
        conversionQty: conv,
        qty,
        baseQty: Math.round(qty * conv * 1000) / 1000,
        regularUnitPrice,
        tengkulakUnitPrice: Math.min(regularUnitPrice, tengkulakUnitPrice),
        appliedUnitPrice: regularUnitPrice,
        isTengkulakPrice: false,
        subtotal: Math.round(qty * regularUnitPrice),
      };
    }).filter(Boolean);

    const regularSubtotal = lines.reduce((sum, l) => sum + l.subtotal, 0);
    const tengkulakProjectedTotal = lines.reduce(
      (sum, l) => sum + Math.round(l.qty * l.tengkulakUnitPrice),
      0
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
        l.subtotal = Math.round(l.qty * l.appliedUnitPrice);
      });
    }

    const grandTotal = lines.reduce((sum, l) => sum + l.subtotal, 0);
    const resellerSavings = Math.max(0, regularSubtotal - grandTotal);

    return {
      lines,
      distinctCount,
      regularSubtotal,
      tengkulakProjectedTotal,
      grandTotal,
      resellerSavings,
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

  PetStock.Planner = {
    formatRupiah,
    formatNumber,
    daysBetweenToday,
    calculateProductMetrics,
    attachAbcClasses,
    buildPendingPoMap,
    buildWhatsappOrderText,
    parseBonusRule,
    computeEffectivePrice,
    getBestOffersByProduct,
  };

  PetStock.Pricing = {
    getLowestPricePerBaseUnit,
    resolveRegularUnitPrice,
    evaluatePosCart,
  };
})(window);
