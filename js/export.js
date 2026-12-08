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
    // UTF-8 BOM for Excel compatibility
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
      .map(
        (it, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>${esc(it.supplier)}</td>
        <td><strong>${esc(it.sku)}</strong> - ${esc(it.name)}</td>
        <td class="num">${it.stock} ${esc(it.unit)}</td>
        <td class="num">${it.metrics.reorderPoint} / ${it.metrics.maxStock}</td>
        <td class="num"><strong>${it.orderQty} ${esc(it.unit)}</strong></td>
        <td class="num">${formatRupiah(it.costPrice)}</td>
        <td class="num"><strong>${formatRupiah(it.orderQty * it.costPrice)}</strong></td>
      </tr>`
      )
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

  PetStock.Export = {
    exportCsv,
    exportJson,
    printOpnameReport,
    printRestockPlan,
  };
})(window);
