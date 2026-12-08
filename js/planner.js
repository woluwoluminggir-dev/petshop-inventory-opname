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
   * Hitung seluruh metrik inventory planner untuk satu produk.
   * @param {Object} product
   * @param {Object} settings
   * @param {number} pendingPoQty Jumlah yang sedang dipesan (PO belum diterima)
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
        ? Math.max(1, maxStock - effectiveStock)
        : 0;

    const overstockQty = status === 'OVERSTOCK' ? Math.max(0, stock - maxStock) : 0;
    const overstockValue = overstockQty * costPrice;
    const stockValue = stock * costPrice;
    const potentialRevenue = stock * sellPrice;

    // Expiry analysis
    const daysUntilExpiry = daysBetweenToday(product.expiryDate);
    let expiryStatus = 'OK';
    let expiryNote = '';
    if (daysUntilExpiry !== null) {
      if (daysUntilExpiry <= 0) {
        expiryStatus = 'EXPIRED';
        expiryNote = 'Sudah Expired';
      } else if (daysUntilExpiry <= expiryWarnDays) {
        expiryStatus = 'NEAR_EXPIRY';
        expiryNote = `Exp ${daysUntilExpiry} hari lagi`;
      } else if (avgDailySales > 0 && daysOfSupply > daysUntilExpiry && stock > 0) {
        expiryStatus = 'SLOW_FOR_EXPIRY';
        expiryNote = `Stok tahan ${Math.round(daysOfSupply)}h > Exp ${daysUntilExpiry}h`;
      }
    }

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
      expiryNote,
    };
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
      `Kami dari *${storeSettings.storeName || 'Toko / Petshop'}* ingin melakukan pemesanan restok (${todayStr}):`,
      '',
    ];
    let total = 0;
    items.forEach((it, idx) => {
      const sub = it.orderQty * it.costPrice;
      total += sub;
      lines.push(
        `${idx + 1}. ${it.name} (${it.sku}) — *${it.orderQty} ${it.unit}*`
      );
    });
    lines.push('');
    lines.push(`Estimasi Total: *${formatRupiah(total)}*`);
    if (storeSettings.storeAddress) {
      lines.push(`Alamat Kirim: ${storeSettings.storeAddress}`);
    }
    lines.push('Mohon konfirmasi ketersediaan & jadwal pengirimannya. Terima kasih 🙏');
    return lines.join('\n');
  }

  PetStock.Planner = {
    formatRupiah,
    formatNumber,
    daysBetweenToday,
    calculateProductMetrics,
    buildPendingPoMap,
    buildWhatsappOrderText,
  };
})(window);
