(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});

  function escapeCsvCell(val) {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function downloadBlob(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCsv(filename, headers, rows) {
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => r.map(escapeCsvCell).join(',')),
    ];
    const csvContent = '\uFEFF' + lines.join('\r\n');
    downloadBlob(filename, csvContent, 'text/csv;charset=utf-8;');
  }

  function exportJson(filename, dataObj) {
    downloadBlob(filename, JSON.stringify(dataObj, null, 2), 'application/json');
  }

  function esc(str) {
    return PetStock.Charts.escapeHtml(str);
  }

  function printOpnameReport({ settings, date, officer, note, rows, summary }) {
    const { formatRupiah } = PetStock.Planner;
    const printArea = document.getElementById('printReportArea');

    const tableRows = rows
      .map(
        (r, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td><strong>${esc(r.sku)}</strong></td>
        <td>${esc(r.name)}</td>
        <td>${esc(r.unit)}</td>
        <td class="num">${r.systemQty}</td>
        <td class="num">${r.physicalQty !== null && r.physicalQty !== '' ? r.physicalQty : '-'}</td>
        <td class="num">${r.diffQty > 0 ? '+' + r.diffQty : r.diffQty}</td>
        <td class="num">${formatRupiah(r.diffValue)}</td>
        <td>${esc(r.reason || '-')}</td>
      </tr>`
      )
      .join('');

    printArea.innerHTML = `
      <div class="print-header">
        <div style="display:flex;align-items:center;gap:14px;">
          <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:56px;width:auto;" />
          <div>
            <h2>LAPORAN STOK OPNAME BARANG</h2>
            <div><strong>${esc(settings.storeName)}</strong></div>
            <div>${esc(settings.storeAddress || '')}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div>Tanggal Opname: <strong>${esc(date)}</strong></div>
          <div>Petugas: <strong>${esc(officer || '-')}</strong></div>
          <div>Catatan: ${esc(note || '-')}</div>
        </div>
      </div>

      <div style="display:flex;gap:20px;margin:10px 0;font-size:12px;">
        <div>Total SKU: <strong>${summary.totalSkus}</strong></div>
        <div>Cocok: <strong>${summary.matchedCount}</strong></div>
        <div>Ada Selisih: <strong>${summary.diffCount}</strong></div>
        <div>Nilai Sistem: <strong>${formatRupiah(summary.totalSystemValue)}</strong></div>
        <div>Nilai Fisik: <strong>${formatRupiah(summary.totalPhysicalValue)}</strong></div>
        <div>Selisih Nilai: <strong>${formatRupiah(summary.totalVarianceValue)}</strong></div>
      </div>

      <table class="print-table">
        <thead>
          <tr>
            <th class="num">No</th>
            <th>SKU</th>
            <th>Nama Produk</th>
            <th>Satuan</th>
            <th class="num">Stok Sistem</th>
            <th class="num">Stok Fisik</th>
            <th class="num">Selisih Qty</th>
            <th class="num">Selisih Nilai</th>
            <th>Catatan / Alasan</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>

      <div class="print-signatures">
        <div>
          <div>Dibuat oleh (Petugas Opname),</div>
          <div class="sig-box">${esc(officer || '........................')}</div>
        </div>
        <div>
          <div>Mengetahui (Pemilik / Kepala Toko),</div>
          <div class="sig-box">${esc(settings.defaultOfficer || '........................')}</div>
        </div>
      </div>
    `;

    global.print();
  }

  function printRestockPlan({ settings, items, totalBudget }) {
    const { formatRupiah } = PetStock.Planner;
    const printArea = document.getElementById('printReportArea');
    const today = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const tableRows = items
      .map((it, idx) => {
        const unitCost = it.effectiveCostPrice || it.costPrice;
        return `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>${esc(it.supplier)}</td>
        <td><strong>${esc(it.sku)}</strong> - ${esc(it.name)}</td>
        <td class="num">${it.stock} ${esc(it.unit)}</td>
        <td class="num">${it.metrics.reorderPoint} / ${it.metrics.maxStock}</td>
        <td class="num"><strong>${it.orderQty} ${esc(it.unit)}</strong></td>
        <td class="num">${formatRupiah(unitCost)}</td>
        <td class="num"><strong>${formatRupiah(it.orderQty * unitCost)}</strong></td>
      </tr>`;
      })
      .join('');

    printArea.innerHTML = `
      <div class="print-header">
        <div style="display:flex;align-items:center;gap:14px;">
          <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:56px;width:auto;" />
          <div>
            <h2>RENCANA BELANJA RESTOK (INVENTORY PLANNER)</h2>
            <div><strong>${esc(settings.storeName)}</strong></div>
            <div>${esc(settings.storeAddress || '')}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div>Tanggal Cetak: <strong>${esc(today)}</strong></div>
          <div>Jumlah Item Dipilih: <strong>${items.length} SKU</strong></div>
          <div>Total Estimasi Budget: <strong>${formatRupiah(totalBudget)}</strong></div>
        </div>
      </div>

      <table class="print-table">
        <thead>
          <tr>
            <th class="num">No</th>
            <th>Supplier</th>
            <th>SKU &amp; Nama Produk</th>
            <th class="num">Stok Kini</th>
            <th class="num">ROP / Max</th>
            <th class="num">Qty Belanja</th>
            <th class="num">Harga Beli</th>
            <th class="num">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows}
          <tr>
            <td colspan="7" class="num"><strong>TOTAL ESTIMASI BELANJA</strong></td>
            <td class="num"><strong>${formatRupiah(totalBudget)}</strong></td>
          </tr>
        </tbody>
      </table>
    `;

    global.print();
  }

  /**
   * Cetak Struk Kasir Thermal 80mm.
   */
  function printPosReceipt(tx, settings) {
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const printArea = document.getElementById('printReportArea');
    const dt = new Date(tx.timestamp);
    const timeStr = isNaN(dt.getTime())
      ? tx.timestamp
      : dt.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });

    const itemsHtml = (tx.items || [])
      .map((it) => {
        const qtyStr = Number.isInteger(it.qty) ? String(it.qty) : formatNumber(it.qty, 2);
        return `
          <div class="receipt-item">
            <div class="receipt-item-name">${esc(it.name)}</div>
            <div class="receipt-item-meta">
              <span>${qtyStr} ${esc(it.unitName)} × ${formatRupiah(it.finalUnitPrice)}${it.batchCode && it.batchCode !== '-' ? ` [${esc(it.batchCode)}]` : ''}</span>
              <strong>${formatRupiah(it.subtotal)}</strong>
            </div>
          </div>
        `;
      })
      .join('');

    printArea.innerHTML = `
      <div class="thermal-receipt-80">
        <div class="receipt-center">
          <strong>${esc(settings.storeName || 'WOLU WOLU PET STORE')}</strong>
          <div>${esc(settings.storeAddress || '')}</div>
        </div>
        <div class="receipt-divider"></div>
        <div class="receipt-meta-row"><span>No: ${esc(tx.invoiceNo)}</span><span>${esc(timeStr)}</span></div>
        <div class="receipt-meta-row"><span>Kasir: ${esc(tx.cashier || 'Kasir')}</span><span>Bayar: ${esc(tx.paymentMethod || 'TUNAI')}</span></div>
        <div class="receipt-meta-row">
          <span>Pelanggan: ${esc(tx.customerName || 'Umum')}</span>
          <span>${esc(tx.customerType || 'UMUM')}</span>
        </div>
        ${tx.isResellerApplied ? `<div class="receipt-badge">✓ HARGA TENGKULAK AKTIF (Hemat ${formatRupiah(tx.resellerDiscountTotal)})</div>` : ''}
        <div class="receipt-divider"></div>
        ${itemsHtml}
        <div class="receipt-divider"></div>
        <div class="receipt-total-row"><span>Subtotal</span><span>${formatRupiah(tx.subtotal)}</span></div>
        ${tx.resellerDiscountTotal > 0 ? `<div class="receipt-total-row"><span>Potongan Tengkulak</span><span>-${formatRupiah(tx.resellerDiscountTotal)}</span></div>` : ''}
        ${(Number(tx.lineManualDiscountTotal) || 0) + (Number(tx.orderDiscount) || 0) > 0 ? `<div class="receipt-total-row"><span>Diskon / Potongan</span><span>-${formatRupiah((Number(tx.lineManualDiscountTotal) || 0) + (Number(tx.orderDiscount) || 0))}</span></div>` : ''}
        ${(Number(tx.taxFee) || 0) > 0 ? `<div class="receipt-total-row"><span>Pajak / Biaya</span><span>${formatRupiah(tx.taxFee)}</span></div>` : ''}
        <div class="receipt-total-row grand"><strong>TOTAL</strong><strong>${formatRupiah(tx.grandTotal)}</strong></div>
        <div class="receipt-total-row"><span>Tunai / Bayar</span><span>${formatRupiah(tx.paidAmount)}</span></div>
        <div class="receipt-total-row"><span>Kembalian</span><span>${formatRupiah(tx.changeAmount)}</span></div>
        ${tx.note ? `<div style="margin-top:4px;font-size:10px;">Catatan: ${esc(tx.note)}</div>` : ''}
        <div class="receipt-divider"></div>
        <div class="receipt-center">
          <div>Terima kasih telah berbelanja di</div>
          <strong>${esc(settings.storeName || 'WOLU WOLU PET STORE')}</strong>
          <div style="margin-top:4px;font-size:10px;">Barang yang sudah dibeli tidak dapat ditukar kecuali cacat kemasan.</div>
        </div>
      </div>
    `;

    global.print();
  }

  /**
   * Cetak Stiker Label Barcode Direct Thermal (Open Label Style).
   */
  function printBarcodeLabels(labels, settings) {
    const { formatRupiah } = PetStock.Planner;
    const { renderCode128Svg } = PetStock.AI;
    const printArea = document.getElementById('printReportArea');

    const stickers = [];
    labels.forEach((lbl) => {
      const count = Math.max(1, Math.min(100, parseInt(lbl.copies, 10) || 1));
      for (let i = 0; i < count; i++) {
        stickers.push(`
          <div class="barcode-sticker">
            <div class="sticker-store">${esc(settings.storeName || 'WOLU WOLU POS')}</div>
            <div class="sticker-name">${esc(lbl.name)}</div>
            <div class="sticker-svg">${renderCode128Svg(lbl.barcode, 34)}</div>
            <div class="sticker-footer">
              <strong>${formatRupiah(lbl.sellPrice)}</strong>
              <span>${lbl.expiryDate ? 'EXP: ' + esc(lbl.expiryDate) : esc(lbl.rack || lbl.sku)}</span>
            </div>
          </div>
        `);
      }
    });

    printArea.innerHTML = `<div class="barcode-sheet">${stickers.join('')}</div>`;
    global.print();
  }

  PetStock.Export = {
    exportCsv,
    exportJson,
    printOpnameReport,
    printRestockPlan,
    printPosReceipt,
    printBarcodeLabels,
  };
})(window);
