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

  function formatDateTime(iso, fallback = '-') {
    if (PetStock.Store && typeof PetStock.Store.formatDateTimeId === 'function') {
      return PetStock.Store.formatDateTimeId(iso, fallback);
    }
    if (!iso) return fallback;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
  }

  function resolveEffectivePrinterSettings(settings) {
    const base = settings && typeof settings === 'object' ? settings : {};
    if (PetStock.Store && typeof PetStock.Store.loadPrinterSettings === 'function') {
      const persisted = PetStock.Store.loadPrinterSettings(base);
      return Object.assign({}, persisted, base, PetStock.Store.normalizePrinterSettings(base, persisted));
    }
    return base;
  }

  function clearReceiptPrintMode() {
    if (typeof document === 'undefined') return;
    if (document.body && document.body.classList) {
      document.body.classList.remove(
        'is-printing-receipt',
        'is-printing-piket',
        'print-paper-58mm',
        'print-paper-80mm',
        'print-paper-a4'
      );
    }
    const styleEl = typeof document.getElementById === 'function'
      ? document.getElementById('dynamicPrintPageStyle')
      : null;
    if (styleEl) styleEl.textContent = '';
  }

  function applyReceiptPrintPageStyle(paperSize) {
    if (typeof document === 'undefined' || !document.head || typeof document.createElement !== 'function') return;
    let styleEl = typeof document.getElementById === 'function'
      ? document.getElementById('dynamicPrintPageStyle')
      : null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamicPrintPageStyle';
      document.head.appendChild(styleEl);
    }
    if (paperSize === '58mm') {
      styleEl.textContent = '@media print { @page { size: 58mm auto; margin: 0mm; } }';
    } else if (paperSize === '80mm') {
      styleEl.textContent = '@media print { @page { size: 80mm auto; margin: 2mm; } }';
    } else {
      styleEl.textContent = '@media print { @page { size: A4 portrait; margin: 10mm; } }';
    }
  }

  const thermalConn = {
    mode: null, // 'webusb' | 'webserial'
    usbDevice: null,
    usbInterfaceNumber: 0,
    usbEndpointOut: 1,
    serialPort: null,
    deviceLabel: '',
  };

  function getThermalPrinterStatus() {
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    const usbOpen = Boolean(thermalConn.usbDevice && thermalConn.usbDevice.opened);
    const serialOpen = Boolean(thermalConn.serialPort && (thermalConn.serialPort.writable || thermalConn.mode === 'webserial'));
    return {
      connected: usbOpen || serialOpen,
      mode: thermalConn.mode,
      deviceLabel: thermalConn.deviceLabel || '',
      webUsbSupported: Boolean(nav.usb && typeof nav.usb.requestDevice === 'function'),
      webSerialSupported: Boolean(nav.serial && typeof nav.serial.requestPort === 'function'),
    };
  }

  function sanitizeEscPosText(str) {
    return String(str ?? '')
      .replace(/×/g, 'x')
      .replace(/[•·]/g, '-')
      .replace(/[✓✔]/g, 'OK')
      .replace(/[^\x20-\x7E\n]/g, ' ');
  }

  function padLineTwoCol(left, right, width) {
    const l = sanitizeEscPosText(left);
    const r = sanitizeEscPosText(right);
    if (l.length + r.length + 1 <= width) {
      return l + ' '.repeat(width - l.length - r.length) + r;
    }
    const maxL = Math.max(4, width - r.length - 1);
    return l.slice(0, maxL) + ' ' + r;
  }

  function wrapEscPosLines(text, width) {
    const clean = sanitizeEscPosText(text).trim();
    if (!clean) return [];
    const lines = [];
    clean.split(/\r?\n/).forEach((rawLine) => {
      let cur = rawLine.trim();
      while (cur.length > width) {
        let cut = cur.lastIndexOf(' ', width);
        if (cut <= 0) cut = width;
        lines.push(cur.slice(0, cut).trim());
        cur = cur.slice(cut).trim();
      }
      if (cur) lines.push(cur);
    });
    return lines;
  }

  function buildEscPosReceiptBytes(tx, settings) {
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const s = resolveEffectivePrinterSettings(settings);
    const paperSize = ['58mm', '80mm', 'a4'].includes(s.printerPaperSize) ? s.printerPaperSize : '58mm';
    const cols = paperSize === '80mm' ? 48 : 32;
    const copies = Math.max(1, Math.min(3, parseInt(s.printerCopies, 10) || 1));
    const showCashier = s.printerShowCashier !== false;
    const showDiscount = s.printerShowDiscountDetail !== false;
    const autoCutFeed = s.printerAutoCutFeed !== false;
    const footerText = (s.printerFooterText || 'Terima kasih sudah berbelanja di Wolu Wolu Pet Store! Barang yang sudah dibeli tidak dapat ditukar.').trim();

    const chunks = [];
    const pushBytes = (arr) => chunks.push.apply(chunks, arr);
    const pushText = (str) => {
      const clean = sanitizeEscPosText(str);
      for (let i = 0; i < clean.length; i++) {
        chunks.push(clean.charCodeAt(i) & 0xff);
      }
    };
    const pushLine = (str = '') => {
      if (str) pushText(str);
      chunks.push(0x0a);
    };

    const timeStr = formatDateTime(tx.timestamp, String(tx.timestamp || ''));
    const divider = '-'.repeat(cols);

    for (let copyIdx = 0; copyIdx < copies; copyIdx++) {
      pushBytes([0x1b, 0x40]); // ESC @ initialize
      pushBytes([0x1b, 0x61, 0x01]); // Center
      pushBytes([0x1b, 0x45, 0x01]); // Bold on
      wrapEscPosLines(s.storeName || 'WOLU WOLU PET STORE', cols).forEach(pushLine);
      pushBytes([0x1b, 0x45, 0x00]); // Bold off
      wrapEscPosLines(s.storeAddress || '', cols).forEach(pushLine);
      pushLine(divider);

      pushBytes([0x1b, 0x61, 0x00]); // Left
      pushLine(padLineTwoCol(`No:${tx.invoiceNo || '-'}`, timeStr, cols));
      if (showCashier) {
        pushLine(padLineTwoCol(`Kasir: ${tx.cashier || 'Kasir'}`, tx.paymentMethod || 'TUNAI', cols));
      } else {
        pushLine(padLineTwoCol('Metode Bayar', tx.paymentMethod || 'TUNAI', cols));
      }
      pushLine(padLineTwoCol(`Plg: ${tx.customerName || 'Umum'}`, tx.customerType || 'UMUM', cols));
      if (showDiscount && tx.isResellerApplied) {
        pushLine(padLineTwoCol('TENGKULAK AKTIF', `-${formatRupiah(tx.resellerDiscountTotal)}`, cols));
      }
      pushLine(divider);

      (tx.items || []).forEach((it) => {
        const qtyStr = Number.isInteger(it.qty) ? String(it.qty) : formatNumber(it.qty, 2);
        wrapEscPosLines(it.name || '', cols).forEach(pushLine);
        const leftMeta = `${qtyStr} ${it.unitName || ''} x ${formatRupiah(it.finalUnitPrice)}`;
        const subStr = formatRupiah(it.subtotal);
        if (leftMeta.length + subStr.length + 1 <= cols) {
          pushLine(padLineTwoCol(leftMeta, subStr, cols));
        } else {
          wrapEscPosLines(leftMeta, cols).forEach(pushLine);
          pushLine(padLineTwoCol('', subStr, cols));
        }
      });
      pushLine(divider);

      pushLine(padLineTwoCol('Subtotal', formatRupiah(tx.subtotal), cols));
      if (showDiscount) {
        if ((Number(tx.resellerDiscountTotal) || 0) > 0) {
          pushLine(padLineTwoCol('Pot. Tengkulak', `-${formatRupiah(tx.resellerDiscountTotal)}`, cols));
        }
        const manualDisc = (Number(tx.lineManualDiscountTotal) || 0) + (Number(tx.orderDiscount) || 0);
        if (manualDisc > 0) {
          pushLine(padLineTwoCol('Diskon/Potongan', `-${formatRupiah(manualDisc)}`, cols));
        }
      }
      if ((Number(tx.taxFee) || 0) > 0) {
        pushLine(padLineTwoCol('Pajak/Biaya', formatRupiah(tx.taxFee), cols));
      }

      pushBytes([0x1b, 0x45, 0x01]);
      pushLine(padLineTwoCol('TOTAL', formatRupiah(tx.grandTotal), cols));
      pushBytes([0x1b, 0x45, 0x00]);
      if (tx.isCredit || String(tx.paymentMethod || '').toUpperCase() === 'TEMPO') {
        const paidNow = tx.paidTotal !== undefined ? Number(tx.paidTotal) || 0 : Number(tx.paidAmount) || 0;
        const remBal = tx.remainingBalance !== undefined
          ? Number(tx.remainingBalance) || 0
          : Math.max(0, (Number(tx.grandTotal) || 0) - paidNow);
        const stTxt = remBal <= 0.005 ? 'LUNAS' : paidNow > 0 ? 'DP / SEBAGIAN' : 'BELUM LUNAS';
        pushLine(padLineTwoCol('Status Tempo', stTxt, cols));
        if (tx.dueDate) pushLine(padLineTwoCol('Jatuh Tempo', tx.dueDate, cols));
        pushLine(padLineTwoCol('DP / Dibayar', formatRupiah(paidNow), cols));
        pushBytes([0x1b, 0x45, 0x01]);
        pushLine(padLineTwoCol('Sisa Piutang', formatRupiah(remBal), cols));
        pushBytes([0x1b, 0x45, 0x00]);
      } else {
        pushLine(padLineTwoCol('Bayar', formatRupiah(tx.paidAmount), cols));
        pushLine(padLineTwoCol('Kembalian', formatRupiah(tx.changeAmount), cols));
      }
      if (tx.note) {
        wrapEscPosLines(`Catatan: ${tx.note}`, cols).forEach(pushLine);
      }

      pushLine(divider);
      pushBytes([0x1b, 0x61, 0x01]);
      wrapEscPosLines(footerText, cols).forEach(pushLine);
      if (copies > 1) {
        pushLine(`[Salinan ${copyIdx + 1}/${copies}]`);
      }
      if (autoCutFeed) {
        pushLine();
        pushLine();
        pushLine();
        pushLine();
        pushBytes([0x1d, 0x56, 0x42, 0x00]); // GS V 66 0 feed + partial cut
      } else {
        pushLine();
      }
    }

    return new Uint8Array(chunks);
  }

  async function sendEscPosBytes(bytes) {
    if (thermalConn.usbDevice && thermalConn.usbDevice.opened) {
      await thermalConn.usbDevice.transferOut(thermalConn.usbEndpointOut || 1, bytes);
      return true;
    }
    if (thermalConn.serialPort && thermalConn.serialPort.writable) {
      const writer = thermalConn.serialPort.writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }
      return true;
    }
    return false;
  }

  async function connectThermalPrinter() {
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    if (nav.usb && typeof nav.usb.requestDevice === 'function') {
      try {
        let device = null;
        try {
          device = await nav.usb.requestDevice({
            filters: [
              { classCode: 7 },
              { vendorId: 0x04b8 },
              { vendorId: 0x0416 },
              { vendorId: 0x0483 },
              { vendorId: 0x1fc9 },
              { vendorId: 0x0fe6 },
              { vendorId: 0x1a86 },
              { vendorId: 0x6868 },
              { vendorId: 0x0525 },
              { vendorId: 0x20d1 },
            ],
          });
        } catch (filterErr) {
          if (filterErr && filterErr.name === 'NotFoundError' && nav.serial) {
            throw filterErr;
          }
          device = await nav.usb.requestDevice({ filters: [] });
        }
        await device.open();
        if (!device.configuration) {
          await device.selectConfiguration(1);
        }
        let targetIface = 0;
        let targetEp = 1;
        let found = false;
        const ifaces = device.configuration?.interfaces || [];
        for (const iface of ifaces) {
          for (const alt of iface.alternates || []) {
            const outEp = (alt.endpoints || []).find((ep) => ep.direction === 'out');
            if (outEp) {
              targetIface = iface.interfaceNumber;
              targetEp = outEp.endpointNumber;
              found = true;
              break;
            }
          }
          if (found) break;
        }
        await device.claimInterface(targetIface);
        await device.transferOut(targetEp, new Uint8Array([0x1b, 0x40]));
        thermalConn.mode = 'webusb';
        thermalConn.usbDevice = device;
        thermalConn.usbInterfaceNumber = targetIface;
        thermalConn.usbEndpointOut = targetEp;
        thermalConn.serialPort = null;
        thermalConn.deviceLabel = [device.manufacturerName, device.productName].filter(Boolean).join(' ') || `USB Printer (${device.vendorId})`;
        return { ok: true, mode: 'webusb', deviceLabel: thermalConn.deviceLabel };
      } catch (err) {
        if (!nav.serial || typeof nav.serial.requestPort !== 'function') {
          return { ok: false, error: err?.message || 'Gagal menghubungkan printer WebUSB.' };
        }
      }
    }

    if (nav.serial && typeof nav.serial.requestPort === 'function') {
      try {
        const port = await nav.serial.requestPort();
        if (!port.readable && !port.writable) {
          await port.open({ baudRate: 9600 });
        }
        thermalConn.mode = 'webserial';
        thermalConn.serialPort = port;
        thermalConn.usbDevice = null;
        thermalConn.deviceLabel = 'Printer Thermal Serial/USB-COM (9600 baud)';
        await sendEscPosBytes(new Uint8Array([0x1b, 0x40]));
        return { ok: true, mode: 'webserial', deviceLabel: thermalConn.deviceLabel };
      } catch (err) {
        return { ok: false, error: err?.message || 'Koneksi Web Serial dibatalkan atau gagal.' };
      }
    }

    return {
      ok: false,
      error: 'Browser/lingkungan ini tidak mendukung WebUSB maupun Web Serial. Gunakan Chrome/Edge HTTPS atau pilih Metode Cetak Dialog Browser.',
    };
  }

  function printOpnameReport({ settings, date, officer, note, rows, summary }) {
    clearReceiptPrintMode();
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
    clearReceiptPrintMode();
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
   * Cetak Struk Kasir Thermal 58mm / 80mm / A4 atau Direct ESC/POS.
   */
  function printPosReceipt(tx, settings) {
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const s = resolveEffectivePrinterSettings(settings);
    const paperSize = ['58mm', '80mm', 'a4'].includes(s.printerPaperSize) ? s.printerPaperSize : '58mm';
    const copies = Math.max(1, Math.min(3, parseInt(s.printerCopies, 10) || 1));
    const showLogo = s.printerShowLogo !== false;
    const showCashier = s.printerShowCashier !== false;
    const showDiscount = s.printerShowDiscountDetail !== false;
    const autoCutFeed = s.printerAutoCutFeed !== false;
    const footerText = String(
      s.printerFooterText ?? 'Terima kasih sudah berbelanja di Wolu Wolu Pet Store! Barang yang sudah dibeli tidak dapat ditukar.'
    ).trim();

    if (s.printerMethod === 'escpos') {
      const status = getThermalPrinterStatus();
      if (status.connected) {
        const bytes = buildEscPosReceiptBytes(tx, s);
        sendEscPosBytes(bytes).catch(() => {});
        return { printed: true, method: 'escpos', paperSize, copies };
      }
    }

    const printArea = document.getElementById('printReportArea');
    const timeStr = formatDateTime(tx.timestamp, String(tx.timestamp || ''));

    const itemsHtml = (tx.items || [])
      .map((it) => {
        const qtyStr = Number.isInteger(it.qty) ? String(it.qty) : formatNumber(it.qty, 2);
        const batchBadge = paperSize !== '58mm' && it.batchCode && it.batchCode !== '-' ? ` [${esc(it.batchCode)}]` : '';
        return `
          <div class="receipt-item">
            <div class="receipt-item-name">${esc(it.name)}</div>
            <div class="receipt-item-meta">
              <span class="receipt-item-calc">${qtyStr} ${esc(it.unitName)} × ${formatRupiah(it.finalUnitPrice)}${batchBadge}</span>
              <strong class="receipt-item-sub">${formatRupiah(it.subtotal)}</strong>
            </div>
          </div>
        `;
      })
      .join('');

    const totalDiscount = (Number(tx.lineManualDiscountTotal) || 0) + (Number(tx.orderDiscount) || 0);
    const footerHtml = esc(footerText).replace(/\r?\n/g, '<br>');

    const singleReceiptHtml = `
      <div class="thermal-receipt receipt-${paperSize}">
        <div class="receipt-center">
          ${showLogo ? '<img src="assets/wolu-wolu-logo.png" alt="Logo Toko" class="receipt-logo-bw" />' : ''}
          <strong>${esc(s.storeName || 'WOLU WOLU PET STORE')}</strong>
          ${s.storeAddress ? `<div>${esc(s.storeAddress)}</div>` : ''}
        </div>
        <div class="receipt-divider"></div>
        <div class="receipt-meta-row"><span>No: ${esc(tx.invoiceNo)}</span><span>${esc(timeStr)}</span></div>
        <div class="receipt-meta-row">
          ${showCashier ? `<span>Kasir: ${esc(tx.cashier || 'Kasir')}</span>` : '<span>Metode Bayar</span>'}
          <span>${esc(tx.paymentMethod || 'TUNAI')}</span>
        </div>
        <div class="receipt-meta-row">
          <span>Pelanggan: ${esc(tx.customerName || 'Umum')}</span>
          <span>${esc(tx.customerType || 'UMUM')}</span>
        </div>
        ${showDiscount && tx.isResellerApplied ? `<div class="receipt-badge">✓ HARGA TENGKULAK AKTIF (Hemat ${formatRupiah(tx.resellerDiscountTotal)})</div>` : ''}
        <div class="receipt-divider"></div>
        ${itemsHtml}
        <div class="receipt-divider"></div>
        <div class="receipt-total-row"><span>Subtotal</span><span>${formatRupiah(tx.subtotal)}</span></div>
        ${showDiscount && (Number(tx.resellerDiscountTotal) || 0) > 0 ? `<div class="receipt-total-row"><span>Pot. Tengkulak</span><span>-${formatRupiah(tx.resellerDiscountTotal)}</span></div>` : ''}
        ${showDiscount && totalDiscount > 0 ? `<div class="receipt-total-row"><span>Diskon / Potongan</span><span>-${formatRupiah(totalDiscount)}</span></div>` : ''}
        ${(Number(tx.taxFee) || 0) > 0 ? `<div class="receipt-total-row"><span>Pajak / Biaya</span><span>${formatRupiah(tx.taxFee)}</span></div>` : ''}
        <div class="receipt-total-row grand"><strong>TOTAL</strong><strong>${formatRupiah(tx.grandTotal)}</strong></div>
        ${(() => {
          const isTempo = Boolean(tx.isCredit) || String(tx.paymentMethod || '').toUpperCase() === 'TEMPO';
          if (!isTempo) {
            return `
              <div class="receipt-total-row"><span>Tunai / Bayar</span><span>${formatRupiah(tx.paidAmount)}</span></div>
              <div class="receipt-total-row"><span>Kembalian</span><span>${formatRupiah(tx.changeAmount)}</span></div>
            `;
          }
          const paidNow = tx.paidTotal !== undefined ? Number(tx.paidTotal) || 0 : Number(tx.paidAmount) || 0;
          const remBal = tx.remainingBalance !== undefined
            ? Number(tx.remainingBalance) || 0
            : Math.max(0, (Number(tx.grandTotal) || 0) - paidNow);
          const stTxt = remBal <= 0.005 ? 'LUNAS' : paidNow > 0 ? 'DP / SEBAGIAN' : 'BELUM LUNAS';
          return `
            <div class="receipt-total-row"><span>Status Tempo</span><strong>${esc(stTxt)}</strong></div>
            ${tx.dueDate ? `<div class="receipt-total-row"><span>Jatuh Tempo</span><span>${esc(tx.dueDate)}</span></div>` : ''}
            <div class="receipt-total-row"><span>DP / Sudah Dibayar</span><span>${formatRupiah(paidNow)}</span></div>
            <div class="receipt-total-row"><span>Sisa Piutang</span><strong>${formatRupiah(remBal)}</strong></div>
          `;
        })()}
        ${tx.note ? `<div style="margin-top:3px;font-size:9.5px;">Catatan: ${esc(tx.note)}</div>` : ''}
        <div class="receipt-divider"></div>
        <div class="receipt-center">
          <div class="receipt-footer-text">${footerHtml}</div>
        </div>
        ${autoCutFeed ? '<div class="receipt-feed-tail" aria-hidden="true"><span>- - - - - - - - - - - - - - - -</span></div>' : ''}
      </div>
    `;

    const copyBlocks = [];
    for (let i = 0; i < copies; i++) {
      copyBlocks.push(`<div class="receipt-copy-page ${i < copies - 1 ? 'has-next-copy' : ''}">${singleReceiptHtml}</div>`);
    }

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      clearReceiptPrintMode();
      document.body.classList.add('is-printing-receipt', `print-paper-${paperSize}`);
    }
    applyReceiptPrintPageStyle(paperSize);
    printArea.innerHTML = copyBlocks.join('');

    global.print();
    return {
      printed: true,
      method: 'browser',
      escposDisconnected: s.printerMethod === 'escpos',
      paperSize,
      copies,
    };
  }

  /**
   * Cetak Rekap Shift Kasir (58mm / sesuai ukuran kertas).
   */
  function printShiftSummary(shift, settings) {
    const { formatRupiah } = PetStock.Planner;
    const s = resolveEffectivePrinterSettings(settings);
    const paperSize = ['58mm', '80mm', 'a4'].includes(s.printerPaperSize) ? s.printerPaperSize : '58mm';
    const cols = paperSize === '80mm' ? 48 : 32;
    const showLogo = s.printerShowLogo !== false;
    const autoCutFeed = s.printerAutoCutFeed !== false;
    const printArea = document.getElementById('printReportArea');

    const fmtDateTime = (iso) => formatDateTime(iso, '-');

    const variance = Number(shift.variance) || 0;
    const cashReturnTotal = Math.max(0, Number(shift.cashReturnTotal) || 0);
    const resolvedApproval =
      shift.status !== 'closed'
        ? 'open'
        : shift.approvalStatus === 'approved' || shift.approvalStatus === 'rejected'
          ? shift.approvalStatus
          : variance === 0
            ? 'not_required'
            : 'pending_review';
    const stMap = {
      not_required: 'Pas / Balance',
      pending_review: 'Menunggu Review Admin',
      approved: 'Disetujui Admin',
      rejected: 'Ditolak / Klarifikasi',
    };
    const revLabel = stMap[resolvedApproval] || '';
    const varianceStr =
      variance === 0
        ? 'Rp 0,00 (PAS)'
        : variance > 0
          ? `+${formatRupiah(variance)} (LEBIH)`
          : `${formatRupiah(variance)} (KURANG)`;

    if (s.printerMethod === 'escpos' && getThermalPrinterStatus().connected) {
      const divider = '-'.repeat(cols);
      const chunks = [];
      const pushBytes = (arr) => chunks.push.apply(chunks, arr);
      const pushLine = (str = '') => {
        const clean = sanitizeEscPosText(str);
        for (let i = 0; i < clean.length; i++) chunks.push(clean.charCodeAt(i) & 0xff);
        chunks.push(0x0a);
      };
      pushBytes([0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01]);
      wrapEscPosLines(s.storeName || 'WOLU WOLU PET STORE', cols).forEach(pushLine);
      pushLine('REKAP TUTUP SHIFT KASIR');
      pushBytes([0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00]);
      pushLine(divider);
      pushLine(padLineTwoCol('Shift', shift.shiftNo || '-', cols));
      pushLine(padLineTwoCol('Kasir', shift.cashierName || '-', cols));
      pushLine(padLineTwoCol('Buka', fmtDateTime(shift.openedAt), cols));
      pushLine(padLineTwoCol('Tutup', fmtDateTime(shift.closedAt), cols));
      pushLine(divider);
      pushLine(padLineTwoCol('Modal Awal', formatRupiah(shift.openingCash || 0), cols));
      pushLine(padLineTwoCol('Jml Transaksi', `${Number(shift.txCount) || 0} trx`, cols));
      pushLine(padLineTwoCol('Jual Tunai', formatRupiah(shift.cashSalesTotal || 0), cols));
      pushLine(padLineTwoCol('Jual Non-Tunai', formatRupiah(shift.nonCashSalesTotal || 0), cols));
      if ((Number(shift.cashExpenseTotal) || 0) > 0) {
        pushLine(padLineTwoCol('Keluar Kas Laci', `-${formatRupiah(shift.cashExpenseTotal)}`, cols));
      }
      if (cashReturnTotal > 0) {
        pushLine(padLineTwoCol('Retur Tunai', `-${formatRupiah(cashReturnTotal)}`, cols));
      }
      pushLine(padLineTwoCol('Total Omzet', formatRupiah(shift.totalSales || 0), cols));
      pushLine(divider);
      pushBytes([0x1b, 0x45, 0x01]);
      pushLine(padLineTwoCol('Est. Kas Laci', formatRupiah(shift.expectedCash || 0), cols));
      pushLine(padLineTwoCol('Kas Fisik', shift.closingCashActual !== null && shift.closingCashActual !== undefined ? formatRupiah(shift.closingCashActual) : '-', cols));
      pushLine(padLineTwoCol('Selisih Kas', varianceStr, cols));
      pushBytes([0x1b, 0x45, 0x00]);
      if (revLabel && shift.status === 'closed') {
        pushLine(padLineTwoCol('Status Review', revLabel, cols));
        if (shift.reviewedBy) pushLine(padLineTwoCol('Peninjau', shift.reviewedBy, cols));
      }
      if (shift.migrationWarning) {
        wrapEscPosLines(`Info: ${shift.migrationWarning}`, cols).forEach(pushLine);
      }
      const extractEscDenomRows = () => {
        const amts = shift.closingDenominationAmounts || (shift.status !== 'closed' ? shift.openingDenominationAmounts : null);
        const bd = shift.closingDenominationBreakdown || shift.closingCashBreakdown || (shift.status !== 'closed' ? shift.openingDenominationBreakdown : null);
        const isOpeningOnly = !shift.closingDenominationAmounts && !shift.closingDenominationBreakdown && !shift.closingCashBreakdown && shift.status !== 'closed';
        let rows = [];
        if (bd && typeof bd === 'object') {
          rows = Object.keys(bd)
            .map((k) => {
              const d = Number(k) || 0;
              const c = Math.max(0, Math.floor(Number(bd[k]) || 0));
              const a = amts && amts[k] !== undefined ? Number(amts[k]) || 0 : c * d;
              return { d, c, a };
            })
            .filter((x) => x.d > 0 && (x.c > 0 || x.a > 0))
            .sort((a, b) => b.d - a.d);
        } else if (amts && typeof amts === 'object') {
          rows = Object.keys(amts)
            .map((k) => {
              const d = Number(k) || 0;
              const a = Number(amts[k]) || 0;
              return { d, c: d > 0 ? Math.floor(a / d) : 0, a };
            })
            .filter((x) => x.d > 0 && x.a > 0)
            .sort((a, b) => b.d - a.d);
        }
        return { rows, title: isOpeningOnly ? 'Rincian Pecahan Modal Awal:' : 'Rincian Pecahan Fisik:' };
      };
      const escDenomInfo = extractEscDenomRows();
      if (escDenomInfo.rows.length) {
        pushLine(divider);
        pushLine(escDenomInfo.title);
        escDenomInfo.rows.forEach((x) => {
          pushLine(padLineTwoCol(`${x.c}x ${formatRupiah(x.d, { decimals: 2 })}`, formatRupiah(x.a, { decimals: 2 }), cols));
        });
      }
      if (shift.closeNote) {
        pushLine(divider);
        wrapEscPosLines(`Catatan: ${shift.closeNote}`, cols).forEach(pushLine);
      }
      pushLine(divider);
      if (autoCutFeed) {
        pushLine();
        pushLine();
        pushLine();
        pushBytes([0x1d, 0x56, 0x42, 0x00]);
      } else {
        pushLine();
      }
      sendEscPosBytes(new Uint8Array(chunks)).catch(() => {});
      return { printed: true, method: 'escpos', paperSize };
    }

    const html = `
      <div class="receipt-copy-page">
        <div class="thermal-receipt receipt-${paperSize}">
          <div class="receipt-center">
            ${showLogo ? '<img src="assets/wolu-wolu-logo.png" alt="Logo Toko" class="receipt-logo-bw" />' : ''}
            <strong>${esc(s.storeName || 'WOLU WOLU PET STORE')}</strong>
            <div style="font-weight:700;margin-top:2px;">REKAP SHIFT KASIR</div>
          </div>
          <div class="receipt-divider"></div>
          <div class="receipt-meta-row"><span>No Shift</span><span>${esc(shift.shiftNo || '-')}</span></div>
          <div class="receipt-meta-row"><span>Kasir</span><strong>${esc(shift.cashierName || '-')}</strong></div>
          <div class="receipt-meta-row"><span>Status</span><strong>${shift.status === 'closed' ? 'DITUTUP' : 'AKTIF'}</strong></div>
          <div class="receipt-meta-row"><span>Buka</span><span>${esc(fmtDateTime(shift.openedAt))}</span></div>
          <div class="receipt-meta-row"><span>Tutup</span><span>${esc(fmtDateTime(shift.closedAt))}</span></div>
          <div class="receipt-divider"></div>
          <div class="receipt-total-row"><span>Modal Awal Laci</span><span>${formatRupiah(shift.openingCash || 0)}</span></div>
          <div class="receipt-total-row"><span>Jumlah Transaksi</span><span>${Number(shift.txCount) || 0} trx</span></div>
          <div class="receipt-total-row"><span>Penjualan Tunai</span><span>${formatRupiah(shift.cashSalesTotal || 0)}</span></div>
          <div class="receipt-total-row"><span>Penjualan Non-Tunai</span><span>${formatRupiah(shift.nonCashSalesTotal || 0)}</span></div>
          ${(Number(shift.cashExpenseTotal) || 0) > 0 ? `<div class="receipt-total-row"><span>Pengeluaran Kas Laci</span><span>-${formatRupiah(shift.cashExpenseTotal)}</span></div>` : ''}
          ${cashReturnTotal > 0 ? `<div class="receipt-total-row"><span>Retur Tunai</span><span>-${formatRupiah(cashReturnTotal)}</span></div>` : ''}
          <div class="receipt-total-row"><span>Total Omzet Shift</span><strong>${formatRupiah(shift.totalSales || 0)}</strong></div>
          <div class="receipt-divider"></div>
          <div class="receipt-total-row"><span>Estimasi Kas Laci</span><strong>${formatRupiah(shift.expectedCash || 0)}</strong></div>
          <div class="receipt-total-row"><span>Uang Tunai Fisik</span><strong>${shift.closingCashActual !== null && shift.closingCashActual !== undefined ? formatRupiah(shift.closingCashActual) : '-'}</strong></div>
          <div class="receipt-total-row grand"><span>SELISIH KAS</span><strong>${esc(varianceStr)}</strong></div>
          ${(() => {
            if (!revLabel || shift.status !== 'closed') return '';
            const roleSuffix = shift.reviewerRole ? ` (${shift.reviewerRole === 'owner' ? 'Owner' : 'Admin'})` : '';
            return `
              <div class="receipt-meta-row" style="font-size:9.5px;"><span>Status Review</span><strong>${esc(revLabel)}</strong></div>
              ${shift.reviewedBy ? `<div class="receipt-meta-row" style="font-size:9.5px;"><span>Peninjau</span><span>${esc(shift.reviewedBy)}${esc(roleSuffix)}</span></div>` : ''}
              ${shift.reviewNote ? `<div style="font-size:9.5px;margin-top:2px;">Cat. Review: ${esc(shift.reviewNote)}</div>` : ''}
            `;
          })()}
          ${shift.migrationWarning ? `<div style="font-size:9px;margin-top:3px;">Catatan Data: ${esc(shift.migrationWarning)}</div>` : ''}
          ${(() => {
            const hasClosing = Boolean(shift.closingDenominationAmounts || shift.closingDenominationBreakdown || shift.closingCashBreakdown);
            const amts = hasClosing ? shift.closingDenominationAmounts : shift.openingDenominationAmounts;
            const bd = hasClosing
              ? (shift.closingDenominationBreakdown || shift.closingCashBreakdown)
              : shift.openingDenominationBreakdown;
            const sectionHeading = hasClosing ? 'Rincian Pecahan Fisik:' : 'Rincian Pecahan Modal Awal (Oper Shift):';
            let rows = [];
            if (bd && typeof bd === 'object') {
              rows = Object.keys(bd)
                .map((k) => {
                  const d = Number(k) || 0;
                  const c = Math.max(0, Math.floor(Number(bd[k]) || 0));
                  const a = amts && amts[k] !== undefined ? Number(amts[k]) || 0 : c * d;
                  return { d, c, a };
                })
                .filter((x) => x.d > 0 && (x.c > 0 || x.a > 0))
                .sort((a, b) => b.d - a.d);
            } else if (amts && typeof amts === 'object') {
              rows = Object.keys(amts)
                .map((k) => {
                  const d = Number(k) || 0;
                  const a = Number(amts[k]) || 0;
                  return { d, c: d > 0 ? Math.floor(a / d) : 0, a };
                })
                .filter((x) => x.d > 0 && x.a > 0)
                .sort((a, b) => b.d - a.d);
            }
            if (!rows.length) return '';
            const valMeta = hasClosing ? shift.closingDenominationValidation : shift.openingDenominationValidation;
            return `
              <div class="receipt-divider"></div>
              <div style="font-size:9.5px;font-weight:700;margin-bottom:2px;">${sectionHeading}</div>
              ${rows.map((x) => `<div class="receipt-meta-row"><span>${x.c} x ${formatRupiah(x.d, { decimals: 2 })}${x.a % x.d !== 0 ? ' *' : ''}</span><span>${formatRupiah(x.a, { decimals: 2 })}</span></div>`).join('')}
              ${valMeta && valMeta.hasNonMultiple ? `<div style="font-size:9px;margin-top:2px;">* Pecahan non-kelipatan dikonfirmasi${valMeta.note ? ': ' + esc(valMeta.note) : ''}</div>` : ''}
            `;
          })()}
          ${shift.closeNote ? `<div style="margin-top:4px;font-size:9.5px;">Catatan: ${esc(shift.closeNote)}</div>` : ''}
          <div class="receipt-divider"></div>
          <div class="receipt-center receipt-footer-text">Dicetak: ${esc(fmtDateTime(new Date().toISOString()))}</div>
          ${autoCutFeed ? '<div class="receipt-feed-tail" aria-hidden="true"><span>- - - - - - - - - - - - - - - -</span></div>' : ''}
        </div>
      </div>
    `;

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      clearReceiptPrintMode();
      document.body.classList.add('is-printing-receipt', `print-paper-${paperSize}`);
    }
    applyReceiptPrintPageStyle(paperSize);
    printArea.innerHTML = html;
    global.print();
    return { printed: true, method: 'browser', paperSize };
  }

  /**
   * Cetak Stiker Label Barcode Direct Thermal (Open Label Style).
   */
  function printBarcodeLabels(labels, settings) {
    clearReceiptPrintMode();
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

  function printPiketSchedule({ settings, date, dateLabel, shiftLabel, rows, summary, printedBy }) {
    clearReceiptPrintMode();
    const printArea = document.getElementById('printReportArea');
    if (!printArea) return { printed: false };

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.add('is-printing-piket');
    }
    applyReceiptPrintPageStyle('a4');

    const storeName = String(settings?.storeName || 'WOLU WOLU PET STORE').trim() || 'WOLU WOLU PET STORE';
    const storeAddress = String(settings?.storeAddress || '').trim();
    const ownerName = String(settings?.defaultOfficer || '').trim();
    const list = Array.isArray(rows) ? rows : [];
    const totalCount = Number(summary?.total ?? list.length) || 0;
    const doneCount = Number(summary?.done ?? list.filter((r) => r && r.checked).length) || 0;
    const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

    const checkedBoxSvg =
      '<span class="piket-print-box is-checked" aria-label="Selesai"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg></span>';
    const emptyBoxHtml = '<span class="piket-print-box" aria-label="Belum"></span>';

    const tableRows = list.length
      ? list
          .map((r, idx) => {
            const shiftTxt = r.shift === 'Semua' ? 'Semua / Harian' : String(r.shift || 'Semua');
            const logTxt = r.checked
              ? `<strong>${esc(r.checkedLocalTime || '-')}</strong>${r.checkedByName ? ` &bull; ${esc(r.checkedByName)}` : ''}`
              : '<span class="piket-print-blank-line">____ : ____ / ................</span>';
            return `
        <tr>
          <td class="piket-print-num">${idx + 1}</td>
          <td class="piket-print-check-cell">${r.checked ? checkedBoxSvg : emptyBoxHtml}</td>
          <td>
            <div class="piket-print-task-title">${esc(r.title)}</div>
            ${r.notes ? `<div class="piket-print-task-note">${esc(r.notes)}</div>` : ''}
          </td>
          <td class="piket-print-area">${esc(r.area || '-')}</td>
          <td class="piket-print-shift">${esc(shiftTxt)}</td>
          <td class="piket-print-log">${logTxt}</td>
          <td class="piket-print-paraf"></td>
        </tr>`;
          })
          .join('')
      : '<tr><td colspan="7" style="text-align:center;padding:14px;">Belum ada tugas piket pada filter terpilih.</td></tr>';

    printArea.innerHTML = `
      <div class="piket-print-sheet">
        <div class="print-header piket-print-header">
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:50px;width:auto;" />
            <div>
              <h2 style="margin:0 0 2px;font-size:16px;letter-spacing:0.02em;">JADWAL &amp; CHECKLIST PIKET HARIAN</h2>
              <div style="font-size:13px;"><strong>${esc(storeName)}</strong></div>
              ${storeAddress ? `<div style="font-size:10.5px;color:#333;">${esc(storeAddress)}</div>` : ''}
            </div>
          </div>
          <div class="piket-print-meta">
            <div>Tanggal / Periode: <strong>${esc(dateLabel || date || '-')}</strong></div>
            <div>Shift: <strong>${esc(shiftLabel || 'Semua Shift')}</strong></div>
            <div>Progres: <strong>${doneCount} / ${totalCount} Selesai (${pct}%)</strong></div>
            <div>Dicetak: <strong>${esc(formatDateTime(new Date().toISOString()))}</strong>${printedBy ? ` (${esc(printedBy)})` : ''}</div>
          </div>
        </div>

        <table class="print-table piket-print-table">
          <thead>
            <tr>
              <th style="width:32px;text-align:center;">No</th>
              <th style="width:42px;text-align:center;">Cek</th>
              <th>Tugas Piket &amp; Standar Kerja</th>
              <th style="width:115px;">Area</th>
              <th style="width:82px;text-align:center;">Shift</th>
              <th style="width:128px;">Waktu &amp; Petugas</th>
              <th style="width:66px;text-align:center;">Paraf</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>

        <div class="piket-print-notes-box">
          <strong>Catatan Lapangan / Kendala Kebersihan &amp; Operasional:</strong>
          <div class="piket-print-notes-line"></div>
          <div class="piket-print-notes-line"></div>
        </div>

        <div class="print-signatures piket-print-signatures">
          <div class="piket-sig-col">
            <div class="piket-sig-role">Petugas Piket Shift 1</div>
            <div class="sig-box">( ................................ )</div>
          </div>
          <div class="piket-sig-col">
            <div class="piket-sig-role">Petugas Piket Shift 2</div>
            <div class="sig-box">( ................................ )</div>
          </div>
          <div class="piket-sig-col">
            <div class="piket-sig-role">Penanggung Jawab / Owner</div>
            <div class="sig-box">${ownerName ? esc(ownerName) : '( ................................ )'}</div>
          </div>
        </div>
      </div>
    `;

    global.print();
    return { printed: true, paperSize: 'a4', count: list.length };
  }

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('afterprint', clearReceiptPrintMode);
  }

  PetStock.Export = {
    exportCsv,
    exportJson,
    printOpnameReport,
    printRestockPlan,
    printPosReceipt,
    printShiftSummary,
    printBarcodeLabels,
    printPiketSchedule,
    connectThermalPrinter,
    getThermalPrinterStatus,
    buildEscPosReceiptBytes,
    clearReceiptPrintMode,
  };
})(window);
