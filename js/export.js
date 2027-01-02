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
        'is-printing-roster',
        'print-paper-58mm',
        'print-paper-80mm',
        'print-paper-a4',
        'print-paper-a4-landscape'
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
    } else if (paperSize === 'a4-landscape') {
      styleEl.textContent = '@media print { @page { size: A4 landscape; margin: 8mm; } }';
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

  const ESCPOS_CODEPAGES = {
    pc437: { key: 'pc437', byte: 0x00, label: 'PC437 (Standar ESC/POS — Default)' },
    cp850: { key: 'cp850', byte: 0x02, label: 'CP850 (Multilingual Latin 1)' },
    wpc1252: { key: 'wpc1252', byte: 0x10, label: 'WPC1252 (Windows Latin 1)' },
    cp858: { key: 'cp858', byte: 0x13, label: 'CP858 (Multilingual + Euro)' },
    raw: { key: 'raw', byte: null, label: 'Tanpa ESC t (ASCII 7-bit Polos)' },
  };

  const DEFAULT_LOGO_SRC = 'assets/wolu-wolu-logo.png';
  const logoRasterCache = new Map();
  let thermalSendQueue = Promise.resolve();
  let lastEscPosDryRun = null;

  function resolveEscPosCodepage(settings) {
    const key = String(settings?.printerCodepage || 'pc437').trim().toLowerCase();
    return ESCPOS_CODEPAGES[key] || ESCPOS_CODEPAGES.pc437;
  }

  function resolveEscPosLineWidth(settings) {
    const explicit = Number(settings?.printerLineWidth);
    if (Number.isFinite(explicit) && explicit >= 24 && explicit <= 64) {
      return Math.round(explicit);
    }
    const paperSize = ['58mm', '80mm', 'a4'].includes(settings?.printerPaperSize) ? settings.printerPaperSize : '58mm';
    return paperSize === '80mm' || paperSize === 'a4' ? 48 : 32;
  }

  function resolveEscPosLogoSpec(settings) {
    const paperSize = ['58mm', '80mm', 'a4'].includes(settings?.printerPaperSize) ? settings.printerPaperSize : '58mm';
    const paperMaxDots = paperSize === '80mm' || paperSize === 'a4' ? 576 : 384;
    const explicit = Number(settings?.printerLogoMaxWidth);
    if (Number.isFinite(explicit) && explicit >= 64 && explicit <= 576) {
      const clampedW = Math.floor(Math.min(explicit, paperMaxDots) / 8) * 8;
      return {
        maxWidthPx: Math.max(64, clampedW),
        maxHeightPx: Math.min(384, Math.max(96, clampedW)),
        paperMaxDots,
      };
    }
    return {
      maxWidthPx: paperMaxDots,
      maxHeightPx: paperSize === '80mm' || paperSize === 'a4' ? 180 : 144,
      paperMaxDots,
    };
  }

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
    let text = String(str ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u00a0\u202f\u2007\t]/g, ' ')
      .replace(/[\u00d7\u2715\u2716]/g, 'x')
      .replace(/\u00f7/g, '/')
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/[\u2022\u00b7\u25cf]/g, '-')
      .replace(/[\u2018\u2019\u2032]/g, "'")
      .replace(/[\u201c\u201d\u2033]/g, '"')
      .replace(/\u2026/g, '...')
      .replace(/[\u2713\u2714]/g, 'OK')
      .replace(/\u2192/g, '->')
      .replace(/\u2264/g, '<=')
      .replace(/\u2265/g, '>=')
      .replace(/\u00b1/g, '+/-');
    if (typeof text.normalize === 'function') {
      text = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    }
    return text.replace(/[^\x20-\x7E\n]/g, '');
  }

  function normalizeSingleLineText(str) {
    return sanitizeEscPosText(str)
      .replace(/\n+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function wrapText(text, width) {
    const maxW = Math.max(8, Math.floor(Number(width) || 32));
    const clean = sanitizeEscPosText(text);
    if (!clean.trim()) return [];
    const lines = [];
    clean.split('\n').forEach((rawParagraph) => {
      const normalized = rawParagraph.replace(/\s+/g, ' ').trim();
      if (!normalized) return;
      const words = normalized.split(' ');
      let current = '';
      words.forEach((word) => {
        if (!word) return;
        if (word.length > maxW) {
          if (current) {
            lines.push(current);
            current = '';
          }
          for (let offset = 0; offset < word.length; offset += maxW) {
            const slice = word.slice(offset, offset + maxW);
            if (slice.length === maxW) {
              lines.push(slice);
            } else {
              current = slice;
            }
          }
          return;
        }
        if (!current) {
          current = word;
        } else if (current.length + 1 + word.length <= maxW) {
          current += ' ' + word;
        } else {
          lines.push(current);
          current = word;
        }
      });
      if (current) lines.push(current);
    });
    return lines;
  }

  function wrapEscPosLines(text, width) {
    return wrapText(text, width);
  }

  function padLeftRight(left, right, width) {
    const maxW = Math.max(8, Math.floor(Number(width) || 32));
    const l = normalizeSingleLineText(left);
    const r = normalizeSingleLineText(right);
    if (!l && !r) return '';
    if (!l) {
      if (r.length >= maxW) return r.slice(0, maxW);
      return ' '.repeat(maxW - r.length) + r;
    }
    if (!r) {
      return l.slice(0, maxW);
    }
    if (l.length + r.length + 1 <= maxW) {
      return l + ' '.repeat(maxW - l.length - r.length) + r;
    }
    if (r.length >= maxW - 1) {
      return r.slice(0, maxW);
    }
    const maxL = Math.max(1, maxW - r.length - 1);
    const clippedL = l.slice(0, maxL).trimEnd();
    const gap = Math.max(1, maxW - clippedL.length - r.length);
    return clippedL + ' '.repeat(gap) + r;
  }

  function padLineTwoCol(left, right, width) {
    return padLeftRight(left, right, width);
  }

  function formatTwoColLines(left, right, width) {
    const maxW = Math.max(8, Math.floor(Number(width) || 32));
    const l = normalizeSingleLineText(left);
    const r = normalizeSingleLineText(right);
    if (!l && !r) return [];
    if (!l) return [padLeftRight('', r, maxW)];
    if (!r) return wrapText(l, maxW);
    if (l.length + r.length + 1 <= maxW) {
      return [padLeftRight(l, r, maxW)];
    }
    const wrappedLeft = wrapText(l, maxW);
    const lastLeft = wrappedLeft[wrappedLeft.length - 1] || '';
    if (lastLeft && lastLeft.length + r.length + 1 <= maxW) {
      wrappedLeft[wrappedLeft.length - 1] = padLeftRight(lastLeft, r, maxW);
      return wrappedLeft;
    }
    wrappedLeft.push(padLeftRight('', r, maxW));
    return wrappedLeft;
  }

  function centerPreviewLine(text, width) {
    const clean = normalizeSingleLineText(text).slice(0, width);
    const pad = Math.max(0, Math.floor((width - clean.length) / 2));
    return ' '.repeat(pad) + clean;
  }

  function buildEscPosInitBytes(settings) {
    const cp = resolveEscPosCodepage(settings);
    const init = [
      0x1b, 0x40,       // ESC @ : Reset printer ke kondisi awal
      0x1b, 0x4d, 0x00, // ESC M 0 : Pilih Font A (12x24 -> 32 col @ 58mm, 48 col @ 80mm)
      0x1d, 0x21, 0x00, // GS ! 0 : Ukuran karakter normal 1x1 (cegah double-width tertinggal)
      0x1b, 0x20, 0x00, // ESC SP 0 : Jarak antar karakter 0 dot
      0x1d, 0x4c, 0x00, 0x00, // GS L 0 0 : Margin kiri 0 dot (cegah teks terpotong kanan)
    ];
    if (cp.byte !== null) {
      init.push(0x1b, 0x74, cp.byte & 0xff); // ESC t n : Set codepage aman
    }
    return init;
  }

  /**
   * Encode RGBA pixel buffer menjadi perintah raster monochrome ESC/POS GS v 0.
   * Lebar otomatis disejajarkan ke kelipatan 8 pixel; piksel transparan di-composite ke putih.
   */
  function encodeMonochromeRasterEscPos(rgbaBytes, widthPx, heightPx, { threshold = 175, trimVertical = true } = {}) {
    const w = Math.max(0, Math.floor(Number(widthPx) || 0));
    const h = Math.max(0, Math.floor(Number(heightPx) || 0));
    if (!rgbaBytes || w <= 0 || h <= 0 || rgbaBytes.length < w * h * 4) {
      return null;
    }
    const paddedWidth = Math.ceil(w / 8) * 8;
    const bytesPerRow = paddedWidth / 8;
    const rows = [];

    for (let y = 0; y < h; y++) {
      const rowBuf = new Uint8Array(bytesPerRow);
      let rowHasInk = false;
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const alpha = (rgbaBytes[idx + 3] ?? 255) / 255;
        const r = Math.round(rgbaBytes[idx] * alpha + 255 * (1 - alpha));
        const g = Math.round(rgbaBytes[idx + 1] * alpha + 255 * (1 - alpha));
        const b = Math.round(rgbaBytes[idx + 2] * alpha + 255 * (1 - alpha));
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum < threshold) {
          rowBuf[x >> 3] |= 0x80 >> (x & 7);
          rowHasInk = true;
        }
      }
      rows.push({ buf: rowBuf, hasInk: rowHasInk });
    }

    let startY = 0;
    let endY = rows.length - 1;
    if (trimVertical) {
      while (startY <= endY && !rows[startY].hasInk) startY++;
      while (endY >= startY && !rows[endY].hasInk) endY--;
      if (startY > endY) return null;
    }

    const finalHeight = endY - startY + 1;
    const header = [
      0x1d, 0x76, 0x30, 0x00, // GS v 0 m=0 (normal)
      bytesPerRow & 0xff,
      (bytesPerRow >> 8) & 0xff,
      finalHeight & 0xff,
      (finalHeight >> 8) & 0xff,
    ];
    const out = new Uint8Array(header.length + finalHeight * bytesPerRow);
    out.set(header, 0);
    let offset = header.length;
    for (let y = startY; y <= endY; y++) {
      out.set(rows[y].buf, offset);
      offset += bytesPerRow;
    }

    return {
      bytes: out,
      widthPx: paddedWidth,
      heightPx: finalHeight,
      bytesPerRow,
    };
  }

  function loadLogoRasterEscPos(src = DEFAULT_LOGO_SRC, settings = {}) {
    const spec = resolveEscPosLogoSpec(settings);
    const cacheKey = `${src}|${spec.maxWidthPx}|${spec.maxHeightPx}`;
    if (logoRasterCache.has(cacheKey)) {
      return Promise.resolve(logoRasterCache.get(cacheKey));
    }
    if (
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function' ||
      typeof global.Image !== 'function'
    ) {
      return Promise.resolve(null);
    }

    return new Promise((resolve) => {
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        if (result) logoRasterCache.set(cacheKey, result);
        resolve(result);
      };
      const timer = typeof setTimeout === 'function' ? setTimeout(() => done(null), 2500) : null;
      const finish = (result) => {
        if (timer && typeof clearTimeout === 'function') clearTimeout(timer);
        done(result);
      };

      try {
        const img = new global.Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try {
            const natW = Number(img.naturalWidth || img.width) || 0;
            const natH = Number(img.naturalHeight || img.height) || 0;
            if (natW <= 0 || natH <= 0) {
              finish(null);
              return;
            }
            const scale = Math.min(1, spec.maxWidthPx / natW, spec.maxHeightPx / natH);
            const rawTargetW = Math.max(8, Math.round(natW * scale));
            const targetW = Math.max(8, Math.floor(Math.min(spec.maxWidthPx, rawTargetW) / 8) * 8);
            const targetH = Math.max(8, Math.round((natH / natW) * targetW));
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
            if (!ctx) {
              finish(null);
              return;
            }
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(img, 0, 0, targetW, targetH);
            const imgData = ctx.getImageData(0, 0, targetW, targetH);
            const raster = encodeMonochromeRasterEscPos(imgData.data, targetW, targetH, {
              threshold: 175,
              trimVertical: true,
            });
            finish(raster);
          } catch (err) {
            finish(null);
          }
        };
        img.onerror = () => finish(null);
        img.src = src;
      } catch (err) {
        finish(null);
      }
    });
  }

  function buildEscPosReceiptPlan(tx, settings, { logoRaster = null } = {}) {
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const s = resolveEffectivePrinterSettings(settings);
    const paperSize = ['58mm', '80mm', 'a4'].includes(s.printerPaperSize) ? s.printerPaperSize : '58mm';
    const cols = resolveEscPosLineWidth(s);
    const codepage = resolveEscPosCodepage(s);
    const copies = Math.max(1, Math.min(3, parseInt(s.printerCopies, 10) || 1));
    const showLogo = s.printerShowLogo !== false;
    const showCashier = s.printerShowCashier !== false;
    const showDiscount = s.printerShowDiscountDetail !== false;
    const autoCutFeed = s.printerAutoCutFeed !== false;
    const footerText = String(
      s.printerFooterText ?? 'Terima kasih sudah berbelanja di Wolu Wolu Pet Store! Barang yang sudah dibeli tidak dapat ditukar.'
    ).trim();

    let resolvedLogo = logoRaster || null;
    if (!resolvedLogo && showLogo) {
      const spec = resolveEscPosLogoSpec(s);
      const cached = logoRasterCache.get(`${DEFAULT_LOGO_SRC}|${spec.maxWidthPx}|${spec.maxHeightPx}`);
      if (cached) resolvedLogo = cached;
    }

    const chunks = [];
    const previewLines = [];
    const pushBytes = (arr) => {
      for (let i = 0; i < arr.length; i++) {
        chunks.push(arr[i] & 0xff);
      }
    };
    const pushTextBytes = (str) => {
      const clean = sanitizeEscPosText(str);
      for (let i = 0; i < clean.length; i++) {
        chunks.push(clean.charCodeAt(i) & 0xff);
      }
    };
    const pushLine = (str = '', { align = 'left', capturePreview = true } = {}) => {
      const clean = str ? sanitizeEscPosText(str).replace(/\n+/g, ' ').slice(0, cols) : '';
      if (clean) pushTextBytes(clean);
      chunks.push(0x0a);
      if (capturePreview) {
        previewLines.push(align === 'center' ? centerPreviewLine(clean, cols) : clean);
      }
    };
    const pushTwoCol = (left, right, capturePreview) => {
      formatTwoColLines(left, right, cols).forEach((ln) => pushLine(ln, { align: 'left', capturePreview }));
    };

    const timeStr = formatDateTime(tx.timestamp, String(tx.timestamp || ''));
    const divider = '-'.repeat(cols);

    for (let copyIdx = 0; copyIdx < copies; copyIdx++) {
      const capturePreview = copyIdx === 0;
      pushBytes(buildEscPosInitBytes(s));
      pushBytes([0x1b, 0x61, 0x01]); // Center

      if (showLogo && resolvedLogo && resolvedLogo.bytes && resolvedLogo.bytes.length) {
        pushBytes(resolvedLogo.bytes);
        chunks.push(0x0a);
        if (capturePreview) {
          previewLines.push(
            centerPreviewLine(`[LOGO ${resolvedLogo.widthPx}x${resolvedLogo.heightPx}px GS v 0]`, cols)
          );
        }
      } else if (showLogo && capturePreview) {
        const spec = resolveEscPosLogoSpec(s);
        previewLines.push(centerPreviewLine(`[LOGO RASTER <=${spec.maxWidthPx}px]`, cols));
      }

      pushBytes([0x1b, 0x45, 0x01]); // Bold on
      wrapText(s.storeName || 'WOLU WOLU PET STORE', cols).forEach((ln) =>
        pushLine(ln, { align: 'center', capturePreview })
      );
      pushBytes([0x1b, 0x45, 0x00]); // Bold off
      wrapText(s.storeAddress || '', cols).forEach((ln) =>
        pushLine(ln, { align: 'center', capturePreview })
      );
      pushLine(divider, { align: 'left', capturePreview });

      pushBytes([0x1b, 0x61, 0x00]); // Left
      if (cols >= 42) {
        pushTwoCol(`No: ${tx.invoiceNo || '-'}`, timeStr, capturePreview);
      } else {
        wrapText(`No: ${tx.invoiceNo || '-'}`, cols).forEach((ln) => pushLine(ln, { capturePreview }));
        wrapText(`Tgl: ${timeStr}`, cols).forEach((ln) => pushLine(ln, { capturePreview }));
      }
      if (showCashier) {
        pushTwoCol(`Kasir: ${tx.cashier || 'Kasir'}`, tx.paymentMethod || 'TUNAI', capturePreview);
      } else {
        pushTwoCol('Metode Bayar', tx.paymentMethod || 'TUNAI', capturePreview);
      }
      pushTwoCol(`Plg: ${tx.customerName || 'Umum'}`, tx.customerType || 'UMUM', capturePreview);
      if (showDiscount && tx.isResellerApplied) {
        pushTwoCol('HARGA TENGKULAK', `-${formatRupiah(tx.resellerDiscountTotal)}`, capturePreview);
      }
      pushLine(divider, { capturePreview });

      (tx.items || []).forEach((it) => {
        const qtyStr = Number.isInteger(it.qty) ? String(it.qty) : formatNumber(it.qty, 2);
        const unitPart = it.unitName ? ` ${it.unitName}` : '';
        const batchBadge = paperSize !== '58mm' && it.batchCode && it.batchCode !== '-' ? ` [${it.batchCode}]` : '';
        wrapText(it.name || '', cols).forEach((ln) => pushLine(ln, { capturePreview }));
        const leftMeta = `${qtyStr}${unitPart} x ${formatRupiah(it.finalUnitPrice)}${batchBadge}`;
        const subStr = formatRupiah(it.subtotal);
        pushTwoCol(leftMeta, subStr, capturePreview);
      });
      pushLine(divider, { capturePreview });

      pushTwoCol('Subtotal', formatRupiah(tx.subtotal), capturePreview);
      if (showDiscount) {
        if ((Number(tx.resellerDiscountTotal) || 0) > 0) {
          pushTwoCol('Pot. Tengkulak', `-${formatRupiah(tx.resellerDiscountTotal)}`, capturePreview);
        }
        const manualDisc = (Number(tx.lineManualDiscountTotal) || 0) + (Number(tx.orderDiscount) || 0);
        if (manualDisc > 0) {
          pushTwoCol('Diskon / Potongan', `-${formatRupiah(manualDisc)}`, capturePreview);
        }
      }
      if ((Number(tx.taxFee) || 0) > 0) {
        pushTwoCol('Pajak / Biaya', formatRupiah(tx.taxFee), capturePreview);
      }

      pushBytes([0x1b, 0x45, 0x01]); // Bold on
      pushTwoCol('TOTAL', formatRupiah(tx.grandTotal), capturePreview);
      pushBytes([0x1b, 0x45, 0x00]); // Bold off

      if (tx.isCredit || String(tx.paymentMethod || '').toUpperCase() === 'TEMPO') {
        const paidNow = tx.paidTotal !== undefined ? Number(tx.paidTotal) || 0 : Number(tx.paidAmount) || 0;
        const remBal = tx.remainingBalance !== undefined
          ? Number(tx.remainingBalance) || 0
          : Math.max(0, (Number(tx.grandTotal) || 0) - paidNow);
        const stTxt = remBal <= 0.005 ? 'LUNAS' : paidNow > 0 ? 'DP / SEBAGIAN' : 'BELUM LUNAS';
        pushTwoCol('Status Tempo', stTxt, capturePreview);
        if (tx.dueDate) pushTwoCol('Jatuh Tempo', tx.dueDate, capturePreview);
        pushTwoCol('DP / Dibayar', formatRupiah(paidNow), capturePreview);
        pushBytes([0x1b, 0x45, 0x01]);
        pushTwoCol('Sisa Piutang', formatRupiah(remBal), capturePreview);
        pushBytes([0x1b, 0x45, 0x00]);
      } else {
        pushTwoCol('Tunai / Bayar', formatRupiah(tx.paidAmount), capturePreview);
        pushTwoCol('Kembalian', formatRupiah(tx.changeAmount), capturePreview);
      }
      if (tx.note) {
        wrapText(`Catatan: ${tx.note}`, cols).forEach((ln) => pushLine(ln, { capturePreview }));
      }

      pushLine(divider, { capturePreview });
      pushBytes([0x1b, 0x61, 0x01]); // Center
      wrapText(footerText, cols).forEach((ln) => pushLine(ln, { align: 'center', capturePreview }));
      if (copies > 1) {
        pushLine(`[Salinan ${copyIdx + 1}/${copies}]`, { align: 'center', capturePreview });
      }
      if (autoCutFeed) {
        pushLine('', { capturePreview: false });
        pushLine('', { capturePreview: false });
        pushLine('', { capturePreview: false });
        pushLine('', { capturePreview: false });
        pushBytes([0x1d, 0x56, 0x42, 0x00]); // GS V 66 0 feed + partial cut
      } else {
        pushLine('', { capturePreview: false });
        pushLine('', { capturePreview: false });
      }
    }

    const bytes = new Uint8Array(chunks);
    const ruler = Array.from({ length: cols }, (_, i) => String((i + 1) % 10)).join('');
    const result = {
      bytes,
      byteLength: bytes.length,
      paperSize,
      cols,
      copies,
      codepage: codepage.key,
      codepageByte: codepage.byte,
      codepageLabel: codepage.label,
      hasLogo: Boolean(showLogo && resolvedLogo && resolvedLogo.bytes && resolvedLogo.bytes.length),
      logoEnabled: showLogo,
      logoDimensions: resolvedLogo ? { widthPx: resolvedLogo.widthPx, heightPx: resolvedLogo.heightPx, bytes: resolvedLogo.bytes.length } : null,
      ruler,
      lines: previewLines,
      text: previewLines.join('\n'),
    };
    lastEscPosDryRun = result;
    return result;
  }

  function buildEscPosReceiptBytes(tx, settings, options = {}) {
    return buildEscPosReceiptPlan(tx, settings, options).bytes;
  }

  async function buildEscPosReceiptPlanAsync(tx, settings) {
    const s = resolveEffectivePrinterSettings(settings);
    let logoRaster = null;
    if (s.printerShowLogo !== false) {
      logoRaster = await loadLogoRasterEscPos(DEFAULT_LOGO_SRC, s).catch(() => null);
    }
    return buildEscPosReceiptPlan(tx, s, { logoRaster });
  }

  async function buildEscPosReceiptBytesAsync(tx, settings) {
    const plan = await buildEscPosReceiptPlanAsync(tx, settings);
    return plan.bytes;
  }

  function dryRunEscPosReceipt(tx, settings, { includeRuler = true, logToDevTools = false, logoRaster = null } = {}) {
    const plan = buildEscPosReceiptPlan(tx, settings, { logoRaster });
    const header = `[DRY-RUN ESC/POS ${plan.paperSize.toUpperCase()} | ${plan.cols} kolom | ${plan.codepage.toUpperCase()} | ${plan.byteLength} bytes | ${plan.copies} salinan]`;
    const body = includeRuler ? `${plan.ruler}\n${plan.text}\n${plan.ruler}` : plan.text;
    const formatted = `${header}\n${body}`;
    if (logToDevTools) {
      const devConsole = typeof global === 'object' && global ? global['console'] : null;
      if (devConsole && typeof devConsole['info'] === 'function') {
        devConsole['info'](formatted);
      }
    }
    return Object.assign({}, plan, { formatted });
  }

  function getLastEscPosDryRun() {
    return lastEscPosDryRun;
  }

  function delayMs(ms) {
    if (!ms || ms <= 0 || typeof setTimeout !== 'function') return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function writeEscPosBytesChunked(bytes, options = {}) {
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (!payload.length) return false;

    if (thermalConn.usbDevice && thermalConn.usbDevice.opened) {
      const chunkSize = Math.max(32, Math.min(1024, Number(options.usbChunkSize) || 256));
      const chunkDelay = options.usbChunkDelayMs !== undefined
        ? Math.max(0, Number(options.usbChunkDelayMs) || 0)
        : payload.length > 512 ? 8 : 0;
      const endpoint = thermalConn.usbEndpointOut || 1;
      for (let offset = 0; offset < payload.length; offset += chunkSize) {
        const chunk = payload.subarray(offset, Math.min(payload.length, offset + chunkSize));
        await thermalConn.usbDevice.transferOut(endpoint, chunk);
        if (chunkDelay > 0 && offset + chunkSize < payload.length) {
          await delayMs(chunkDelay);
        }
      }
      return true;
    }

    if (thermalConn.serialPort && thermalConn.serialPort.writable) {
      const chunkSize = Math.max(32, Math.min(512, Number(options.serialChunkSize) || 128));
      const chunkDelay = options.serialChunkDelayMs !== undefined
        ? Math.max(0, Number(options.serialChunkDelayMs) || 0)
        : payload.length > 128 ? 18 : 0;
      const writer = thermalConn.serialPort.writable.getWriter();
      try {
        for (let offset = 0; offset < payload.length; offset += chunkSize) {
          const chunk = payload.subarray(offset, Math.min(payload.length, offset + chunkSize));
          await writer.write(chunk);
          if (chunkDelay > 0 && offset + chunkSize < payload.length) {
            await delayMs(chunkDelay);
          }
        }
      } finally {
        writer.releaseLock();
      }
      return true;
    }

    return false;
  }

  function sendEscPosBytes(bytes, options = {}) {
    const run = () => writeEscPosBytesChunked(bytes, options);
    const nextJob = thermalSendQueue.then(run, run);
    thermalSendQueue = nextJob.catch(() => false);
    return nextJob;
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
        const dryPreview = buildEscPosReceiptPlan(tx, s);
        const sendPromise = buildEscPosReceiptPlanAsync(tx, s)
          .then((plan) => sendEscPosBytes(plan.bytes))
          .catch(() => false);
        return {
          printed: true,
          method: 'escpos',
          paperSize,
          cols: dryPreview.cols,
          codepage: dryPreview.codepage,
          copies,
          promise: sendPromise,
        };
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
    const cols = resolveEscPosLineWidth(s);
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
      const buildShiftEscPosBytes = (logoRaster) => {
        const divider = '-'.repeat(cols);
        const chunks = [];
        const pushBytes = (arr) => {
          for (let i = 0; i < arr.length; i++) chunks.push(arr[i] & 0xff);
        };
        const pushLine = (str = '') => {
          const clean = sanitizeEscPosText(str).replace(/\n+/g, ' ').slice(0, cols);
          for (let i = 0; i < clean.length; i++) chunks.push(clean.charCodeAt(i) & 0xff);
          chunks.push(0x0a);
        };
        const pushTwoCol = (l, r) => formatTwoColLines(l, r, cols).forEach(pushLine);

        pushBytes(buildEscPosInitBytes(s));
        pushBytes([0x1b, 0x61, 0x01]);
        if (showLogo && logoRaster && logoRaster.bytes && logoRaster.bytes.length) {
          pushBytes(logoRaster.bytes);
          chunks.push(0x0a);
        }
        pushBytes([0x1b, 0x45, 0x01]);
        wrapText(s.storeName || 'WOLU WOLU PET STORE', cols).forEach(pushLine);
        pushLine('REKAP TUTUP SHIFT KASIR');
        pushBytes([0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00]);
        pushLine(divider);
        pushTwoCol('Shift', shift.shiftNo || '-');
        pushTwoCol('Kasir', shift.cashierName || '-');
        pushTwoCol('Buka', fmtDateTime(shift.openedAt));
        pushTwoCol('Tutup', fmtDateTime(shift.closedAt));
        pushLine(divider);
        pushTwoCol('Modal Awal', formatRupiah(shift.openingCash || 0));
        pushTwoCol('Jml Transaksi', `${Number(shift.txCount) || 0} trx`);
        pushTwoCol('Jual Tunai', formatRupiah(shift.cashSalesTotal || 0));
        pushTwoCol('Jual Non-Tunai', formatRupiah(shift.nonCashSalesTotal || 0));
        if ((Number(shift.cashExpenseTotal) || 0) > 0) {
          pushTwoCol('Keluar Kas Laci', `-${formatRupiah(shift.cashExpenseTotal)}`);
        }
        if (cashReturnTotal > 0) {
          pushTwoCol('Retur Tunai', `-${formatRupiah(cashReturnTotal)}`);
        }
        pushTwoCol('Total Omzet', formatRupiah(shift.totalSales || 0));
        pushLine(divider);
        pushBytes([0x1b, 0x45, 0x01]);
        pushTwoCol('Est. Kas Laci', formatRupiah(shift.expectedCash || 0));
        pushTwoCol('Kas Fisik', shift.closingCashActual !== null && shift.closingCashActual !== undefined ? formatRupiah(shift.closingCashActual) : '-');
        pushTwoCol('Selisih Kas', varianceStr);
        pushBytes([0x1b, 0x45, 0x00]);
        if (revLabel && shift.status === 'closed') {
          pushTwoCol('Status Review', revLabel);
          if (shift.reviewedBy) pushTwoCol('Peninjau', shift.reviewedBy);
        }
        if (shift.migrationWarning) {
          wrapText(`Info: ${shift.migrationWarning}`, cols).forEach(pushLine);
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
            pushTwoCol(`${x.c}x ${formatRupiah(x.d, { decimals: 2 })}`, formatRupiah(x.a, { decimals: 2 }));
          });
        }
        if (shift.closeNote) {
          pushLine(divider);
          wrapText(`Catatan: ${shift.closeNote}`, cols).forEach(pushLine);
        }
        pushLine(divider);
        if (autoCutFeed) {
          pushLine();
          pushLine();
          pushLine();
          pushLine();
          pushBytes([0x1d, 0x56, 0x42, 0x00]);
        } else {
          pushLine();
          pushLine();
        }
        return new Uint8Array(chunks);
      };

      const shiftPrintPromise = (showLogo ? loadLogoRasterEscPos(DEFAULT_LOGO_SRC, s).catch(() => null) : Promise.resolve(null))
        .then((logoRaster) => sendEscPosBytes(buildShiftEscPosBytes(logoRaster)))
        .catch(() => false);
      return { printed: true, method: 'escpos', paperSize, cols, promise: shiftPrintPromise };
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

  function printProfitLossReport({ settings, periodLabel, shiftLabel, data, printedBy }) {
    clearReceiptPrintMode();
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const printArea = document.getElementById('printReportArea');
    if (!printArea || !data) return { printed: false };

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.add('is-printing-piket');
    }
    applyReceiptPrintPageStyle('a4');

    const storeName = String(settings?.storeName || 'WOLU WOLU PET STORE').trim() || 'WOLU WOLU PET STORE';
    const storeAddress = String(settings?.storeAddress || '').trim();
    const ownerName = String(settings?.defaultOfficer || '').trim();
    const grossMargin = data.netRevenue > 0 ? (data.grossProfit / data.netRevenue) * 100 : 0;
    const netMargin = data.netRevenue > 0 ? (data.netProfit / data.netRevenue) * 100 : 0;

    const expRowsHtml = (data.expenseBreakdown || []).length
      ? data.expenseBreakdown
        .map(
          (r) => `
        <tr>
          <td>${esc(r.code || '61xx')}</td>
          <td>${esc(r.label)}</td>
          <td class="num">${formatRupiah(r.amount)}</td>
        </tr>`
        )
        .join('')
      : '<tr><td>-</td><td>Tidak ada beban operasional pada periode ini</td><td class="num">Rp 0,00</td></tr>';

    printArea.innerHTML = `
      <div class="piket-print-sheet pnl-print-sheet">
        <div class="print-header piket-print-header">
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:48px;width:auto;" />
            <div>
              <h2 style="margin:0 0 2px;font-size:16px;">LAPORAN LABA RUGI (INCOME STATEMENT)</h2>
              <div style="font-size:13px;"><strong>${esc(storeName)}</strong></div>
              ${storeAddress ? `<div style="font-size:10.5px;color:#333;">${esc(storeAddress)}</div>` : ''}
            </div>
          </div>
          <div class="piket-print-meta">
            <div>Periode: <strong>${esc(periodLabel || '-')}</strong></div>
            <div>Filter Shift: <strong>${esc(shiftLabel || 'Semua Shift')}</strong></div>
            <div>Dicetak: <strong>${esc(formatDateTime(new Date().toISOString()))}</strong>${printedBy ? ` (${esc(printedBy)})` : ''}</div>
          </div>
        </div>

        <table class="print-table">
          <thead>
            <tr>
              <th style="width:90px;">Kode Akun</th>
              <th>Komponen Laba Rugi</th>
              <th class="num" style="width:155px;">Nominal (Rp)</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>4101</strong></td><td>Penjualan Barang (POS)</td><td class="num">${formatRupiah(data.grossSales)}</td></tr>
            <tr><td><strong>4102</strong></td><td>Retur &amp; Potongan Penjualan</td><td class="num">-${formatRupiah(data.salesReturns)}</td></tr>
            ${data.otherRevenue !== 0 ? `<tr><td><strong>4201</strong></td><td>Pendapatan Lain-lain</td><td class="num">${formatRupiah(data.otherRevenue)}</td></tr>` : ''}
            <tr><td colspan="2"><strong>Pendapatan Penjualan Bersih</strong></td><td class="num"><strong>${formatRupiah(data.netRevenue)}</strong></td></tr>

            <tr><td><strong>5101</strong></td><td>Harga Pokok Penjualan (HPP)</td><td class="num">${formatRupiah(data.cogsSales)}</td></tr>
            ${data.cogsOpname !== 0 ? `<tr><td><strong>5102</strong></td><td>Selisih Persediaan / Opname</td><td class="num">${formatRupiah(data.cogsOpname)}</td></tr>` : ''}
            ${data.purchaseReturns > 0 ? `<tr><td>Info</td><td>Penyesuaian Retur Pembelian ke Supplier (Mengurangi Persediaan/Pembelian Neto)</td><td class="num">-${formatRupiah(data.purchaseReturns)}</td></tr>` : ''}
            <tr><td colspan="2"><strong>Total Harga Pokok Penjualan (HPP)</strong></td><td class="num"><strong>${formatRupiah(data.totalCogs)}</strong></td></tr>

            <tr><td colspan="2"><strong>LABA KOTOR (Gross Margin ${formatNumber(grossMargin, 1)}%)</strong></td><td class="num"><strong>${formatRupiah(data.grossProfit)}</strong></td></tr>

            ${expRowsHtml}
            <tr><td colspan="2"><strong>Total Beban Operasional</strong></td><td class="num"><strong>${formatRupiah(data.totalExpenses)}</strong></td></tr>

            <tr><td colspan="2"><strong>${data.netProfit >= 0 ? 'LABA BERSIH' : 'RUGI BERSIH'} (Net Margin ${formatNumber(netMargin, 1)}%)</strong></td><td class="num"><strong>${formatRupiah(data.netProfit)}</strong></td></tr>
          </tbody>
        </table>

        <div class="print-signatures" style="margin-top:24px;">
          <div>
            <div>Disiapkan oleh,</div>
            <div class="sig-box">${esc(printedBy || '........................')}</div>
          </div>
          <div>
            <div>Mengetahui (Owner / Pemilik),</div>
            <div class="sig-box">${ownerName ? esc(ownerName) : '........................'}</div>
          </div>
        </div>
      </div>
    `;

    global.print();
    return { printed: true, paperSize: 'a4' };
  }

  function printSalesReport({
    settings,
    periodLabel,
    itemFilterLabel,
    viewMode,
    groupLabel,
    summary,
    periodRows,
    txRows,
    itemRows,
    canViewMargin,
    printedBy,
  }) {
    clearReceiptPrintMode();
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const printArea = document.getElementById('printReportArea');
    if (!printArea || !summary) return { printed: false };

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.add('is-printing-piket');
    }
    applyReceiptPrintPageStyle('a4');

    const storeName = String(settings?.storeName || 'WOLU WOLU PET STORE').trim() || 'WOLU WOLU PET STORE';
    const storeAddress = String(settings?.storeAddress || '').trim();
    const ownerName = String(settings?.defaultOfficer || '').trim();
    const showMargin = Boolean(canViewMargin);
    const mode = viewMode === 'item' ? 'item' : 'period';
    const isDetailTx = mode === 'period' && groupLabel === 'Detail Nota';
    const modeTitle =
      mode === 'item'
        ? 'LAPORAN PENJUALAN — REKAP PER ITEM'
        : isDetailTx
          ? 'LAPORAN PENJUALAN — DETAIL TRANSAKSI'
          : `LAPORAN PENJUALAN — REKAP PERIODE (${String(groupLabel || 'Harian').toUpperCase()})`;

    const fmtQty = (v) => {
      const n = Number(v) || 0;
      return Math.abs(n - Math.round(n)) < 1e-6 ? formatNumber(n, 0) : formatNumber(n, 2);
    };

    let tableHtml = '';
    if (mode === 'item') {
      const rows = Array.isArray(itemRows) ? itemRows : [];
      const bodyHtml = rows.length
        ? rows
          .map(
            (r) => `
          <tr>
            <td><strong>${esc(r.name)}</strong><div style="font-size:10px;color:#555;">${esc(r.sku || '-')}</div></td>
            <td class="num">${fmtQty(r.totalBaseQty)}</td>
            <td>${esc(r.unitDisplay || r.baseUnit || 'Pcs')}</td>
            <td class="num">${formatRupiah(r.avgPrice)}</td>
            <td class="num">${formatRupiah(r.subtotal)}</td>
            <td class="num">${formatNumber(r.revenueSharePct, 1)}%</td>
            ${showMargin ? `<td class="num">${formatRupiah(r.estHpp)}</td><td class="num">${formatRupiah(r.grossProfit)}</td>` : ''}
          </tr>`
          )
          .join('')
        : `<tr><td colspan="${showMargin ? 8 : 6}" style="text-align:center;color:#555;">Tidak ada data penjualan item pada filter aktif.</td></tr>`;

      tableHtml = `
        <table class="print-table">
          <thead>
            <tr>
              <th>SKU &amp; Produk</th>
              <th class="num" style="width:72px;">Qty</th>
              <th style="width:92px;">Satuan</th>
              <th class="num" style="width:110px;">Rata-Rata</th>
              <th class="num" style="width:120px;">Subtotal</th>
              <th class="num" style="width:75px;">Kontribusi</th>
              ${showMargin ? '<th class="num" style="width:110px;">Est. HPP</th><th class="num" style="width:110px;">Laba Kotor</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${bodyHtml}
            <tr>
              <td><strong>TOTAL (${rows.length} Item)</strong></td>
              <td class="num"><strong>${fmtQty(summary.totalBaseQty)}</strong></td>
              <td>-</td>
              <td class="num">-</td>
              <td class="num"><strong>${formatRupiah(summary.totalRevenue)}</strong></td>
              <td class="num"><strong>${summary.totalRevenue > 0 ? '100,0%' : '0,0%'}</strong></td>
              ${showMargin ? `<td class="num"><strong>${formatRupiah(summary.totalCost)}</strong></td><td class="num"><strong>${formatRupiah(summary.grossProfit)}</strong></td>` : ''}
            </tr>
          </tbody>
        </table>`;
    } else if (isDetailTx) {
      const rows = Array.isArray(txRows) ? txRows : [];
      const bodyHtml = rows.length
        ? rows
          .map(
            (r) => `
          <tr>
            <td><strong>${esc(r.invoiceNo)}</strong></td>
            <td>${esc(r.dateTimeLabel)}</td>
            <td>${esc(r.customerName)}</td>
            <td>${esc(r.paymentMethod)}</td>
            <td class="num">${fmtQty(r.totalBaseQty)}</td>
            <td class="num">${formatRupiah(r.revenue)}</td>
            ${showMargin ? `<td class="num">${formatRupiah(r.estHpp)}</td><td class="num">${formatRupiah(r.grossProfit)}</td>` : ''}
          </tr>`
          )
          .join('')
        : `<tr><td colspan="${showMargin ? 8 : 6}" style="text-align:center;color:#555;">Tidak ada transaksi penjualan pada filter aktif.</td></tr>`;

      tableHtml = `
        <table class="print-table">
          <thead>
            <tr>
              <th>No. Struk</th>
              <th>Tanggal &amp; Jam</th>
              <th>Pelanggan</th>
              <th style="width:72px;">Bayar</th>
              <th class="num" style="width:68px;">Qty</th>
              <th class="num" style="width:120px;">Omzet</th>
              ${showMargin ? '<th class="num" style="width:110px;">Est. HPP</th><th class="num" style="width:110px;">Laba Kotor</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${bodyHtml}
            <tr>
              <td colspan="4"><strong>TOTAL (${summary.txCount} Transaksi)</strong></td>
              <td class="num"><strong>${fmtQty(summary.totalBaseQty)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalRevenue)}</strong></td>
              ${showMargin ? `<td class="num"><strong>${formatRupiah(summary.totalCost)}</strong></td><td class="num"><strong>${formatRupiah(summary.grossProfit)}</strong></td>` : ''}
            </tr>
          </tbody>
        </table>`;
    } else {
      const rows = Array.isArray(periodRows) ? periodRows : [];
      const bodyHtml = rows.length
        ? rows
          .map(
            (r) => `
          <tr>
            <td><strong>${esc(r.label)}</strong></td>
            <td class="num">${formatNumber(r.txCount, 0)}</td>
            <td class="num">${fmtQty(r.totalBaseQty)}</td>
            <td class="num">${formatRupiah(r.avgTxValue)}</td>
            <td class="num">${formatRupiah(r.revenue)}</td>
            ${showMargin ? `<td class="num">${formatRupiah(r.estHpp)}</td><td class="num">${formatRupiah(r.grossProfit)}</td><td class="num">${formatNumber(r.marginPct, 1)}%</td>` : ''}
          </tr>`
          )
          .join('')
        : `<tr><td colspan="${showMargin ? 8 : 5}" style="text-align:center;color:#555;">Tidak ada data penjualan pada periode &amp; filter item ini.</td></tr>`;

      tableHtml = `
        <table class="print-table">
          <thead>
            <tr>
              <th>Periode</th>
              <th class="num" style="width:85px;">Transaksi</th>
              <th class="num" style="width:85px;">Qty Terjual</th>
              <th class="num" style="width:120px;">Rata-Rata / Nota</th>
              <th class="num" style="width:125px;">Total Omzet</th>
              ${showMargin ? '<th class="num" style="width:115px;">Est. HPP</th><th class="num" style="width:115px;">Laba Kotor</th><th class="num" style="width:72px;">Margin</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${bodyHtml}
            <tr>
              <td><strong>TOTAL</strong></td>
              <td class="num"><strong>${formatNumber(summary.txCount, 0)}</strong></td>
              <td class="num"><strong>${fmtQty(summary.totalBaseQty)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.avgTxValue)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalRevenue)}</strong></td>
              ${showMargin ? `<td class="num"><strong>${formatRupiah(summary.totalCost)}</strong></td><td class="num"><strong>${formatRupiah(summary.grossProfit)}</strong></td><td class="num"><strong>${formatNumber(summary.grossMarginPct, 1)}%</strong></td>` : ''}
            </tr>
          </tbody>
        </table>`;
    }

    printArea.innerHTML = `
      <div class="piket-print-sheet pnl-print-sheet sr-print-sheet">
        <div class="print-header piket-print-header">
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:48px;width:auto;" />
            <div>
              <h2 style="margin:0 0 2px;font-size:15.5px;">${esc(modeTitle)}</h2>
              <div style="font-size:13px;"><strong>${esc(storeName)}</strong></div>
              ${storeAddress ? `<div style="font-size:10.5px;color:#333;">${esc(storeAddress)}</div>` : ''}
            </div>
          </div>
          <div class="piket-print-meta">
            <div>Periode: <strong>${esc(periodLabel || '-')}</strong></div>
            <div>Filter Item: <strong>${esc(itemFilterLabel || 'Semua Item')}</strong></div>
            <div>Dicetak: <strong>${esc(formatDateTime(new Date().toISOString()))}</strong>${printedBy ? ` (${esc(printedBy)})` : ''}</div>
          </div>
        </div>

        <table class="print-table" style="margin-bottom:12px;">
          <tbody>
            <tr>
              <td><strong>Total Omzet</strong><br />${formatRupiah(summary.totalRevenue)}</td>
              <td><strong>Jumlah Transaksi</strong><br />${formatNumber(summary.txCount, 0)} nota</td>
              <td><strong>Total Qty Terjual</strong><br />${fmtQty(summary.totalBaseQty)} (${summary.uniqueItemCount || 0} SKU)</td>
              ${showMargin ? `<td><strong>Est. HPP &amp; Laba Kotor</strong><br />HPP: ${formatRupiah(summary.totalCost)} | Laba: ${formatRupiah(summary.grossProfit)} (${formatNumber(summary.grossMarginPct, 1)}%)</td>` : ''}
            </tr>
          </tbody>
        </table>

        ${tableHtml}

        <div class="print-signatures" style="margin-top:24px;">
          <div>
            <div>Disiapkan oleh,</div>
            <div class="sig-box">${esc(printedBy || '........................')}</div>
          </div>
          <div>
            <div>Mengetahui (Owner / Pemilik),</div>
            <div class="sig-box">${ownerName ? esc(ownerName) : '........................'}</div>
          </div>
        </div>
      </div>
    `;

    global.print();
    return { printed: true, paperSize: 'a4' };
  }

  function printPurchaseReport({
    settings,
    periodLabel,
    supplierFilterLabel,
    payStatusLabel,
    itemFilterLabel,
    viewMode,
    groupLabel,
    summary,
    periodRows,
    invoiceRows,
    itemRows,
    printedBy,
  }) {
    clearReceiptPrintMode();
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const printArea = document.getElementById('printReportArea');
    if (!printArea || !summary) return { printed: false };

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.add('is-printing-piket');
    }
    applyReceiptPrintPageStyle('a4');

    const storeName = String(settings?.storeName || 'WOLU WOLU PET STORE').trim() || 'WOLU WOLU PET STORE';
    const storeAddress = String(settings?.storeAddress || '').trim();
    const ownerName = String(settings?.defaultOfficer || '').trim();
    const mode = viewMode === 'item' ? 'item' : 'period';
    const isDetailInvoice = mode === 'period' && groupLabel === 'Detail Faktur';
    const modeTitle =
      mode === 'item'
        ? 'LAPORAN PEMBELIAN — REKAP PER ITEM'
        : isDetailInvoice
          ? 'LAPORAN PEMBELIAN — DETAIL FAKTUR'
          : `LAPORAN PEMBELIAN — REKAP PERIODE (${String(groupLabel || 'Harian').toUpperCase()})`;

    const fmtQty = (v) => {
      const n = Number(v) || 0;
      return Math.abs(n - Math.round(n)) < 1e-6 ? formatNumber(n, 0) : formatNumber(n, 2);
    };

    let tableHtml = '';
    if (mode === 'item') {
      const rows = Array.isArray(itemRows) ? itemRows : [];
      const bodyHtml = rows.length
        ? rows
          .map(
            (r) => `
          <tr>
            <td><strong>${esc(r.name)}</strong><div style="font-size:10px;color:#555;">${esc(r.sku || '-')}</div></td>
            <td class="num">${fmtQty(r.totalBaseQty)}</td>
            <td>${esc(r.unitDisplay || r.baseUnit || 'Pcs')}</td>
            <td class="num">${formatRupiah(r.avgBuyPrice)}</td>
            <td class="num">${formatRupiah(r.subtotal)}</td>
            <td class="num">${formatNumber(r.spendSharePct, 1)}%</td>
            <td>${esc(r.supplierSummary || '-')}</td>
          </tr>`
          )
          .join('')
        : '<tr><td colspan="7" style="text-align:center;color:#555;">Tidak ada data pembelian item pada filter aktif.</td></tr>';

      tableHtml = `
        <table class="print-table">
          <thead>
            <tr>
              <th>SKU &amp; Produk</th>
              <th class="num" style="width:72px;">Qty</th>
              <th style="width:82px;">Satuan</th>
              <th class="num" style="width:110px;">Rata-Rata Beli</th>
              <th class="num" style="width:125px;">Subtotal</th>
              <th class="num" style="width:74px;">Porsi</th>
              <th style="width:130px;">Supplier</th>
            </tr>
          </thead>
          <tbody>
            ${bodyHtml}
            <tr>
              <td><strong>TOTAL (${rows.length} SKU)</strong></td>
              <td class="num"><strong>${fmtQty(summary.totalBaseQty)}</strong></td>
              <td>-</td>
              <td class="num">-</td>
              <td class="num"><strong>${formatRupiah(summary.totalSpend)}</strong></td>
              <td class="num"><strong>${summary.totalSpend > 0 ? '100,0%' : '0,0%'}</strong></td>
              <td>-</td>
            </tr>
          </tbody>
        </table>`;
    } else if (isDetailInvoice) {
      const rows = Array.isArray(invoiceRows) ? invoiceRows : [];
      const bodyHtml = rows.length
        ? rows
          .map(
            (r) => `
          <tr>
            <td><strong>${esc(r.transactionNo)}</strong>${r.invoiceNoteNo && r.invoiceNoteNo !== '-' ? `<div style="font-size:10px;color:#555;">Nota: ${esc(r.invoiceNoteNo)}</div>` : ''}</td>
            <td>${esc(r.purchaseDate)}</td>
            <td>${esc(r.supplierName)}</td>
            <td>${esc(r.statusLabel)}${r.dueDate ? `<div style="font-size:10px;color:#555;">JT: ${esc(r.dueDate)}</div>` : ''}</td>
            <td class="num">${fmtQty(r.totalBaseQty)}</td>
            <td class="num">${formatRupiah(r.totalSpend)}</td>
            <td class="num">${formatRupiah(r.paidAmount)}</td>
            <td class="num">${formatRupiah(r.remainingDebt)}</td>
          </tr>`
          )
          .join('')
        : '<tr><td colspan="8" style="text-align:center;color:#555;">Tidak ada faktur pembelian pada filter aktif.</td></tr>';

      tableHtml = `
        <table class="print-table">
          <thead>
            <tr>
              <th>No. Transaksi</th>
              <th style="width:82px;">Tanggal</th>
              <th>Supplier</th>
              <th style="width:110px;">Status Bayar</th>
              <th class="num" style="width:65px;">Qty</th>
              <th class="num" style="width:115px;">Total Faktur</th>
              <th class="num" style="width:110px;">Terbayar</th>
              <th class="num" style="width:110px;">Sisa Hutang</th>
            </tr>
          </thead>
          <tbody>
            ${bodyHtml}
            <tr>
              <td colspan="4"><strong>TOTAL (${summary.invoiceCount} Faktur)</strong></td>
              <td class="num"><strong>${fmtQty(summary.totalBaseQty)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalSpend)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalPaid)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalRemainingDebt)}</strong></td>
            </tr>
          </tbody>
        </table>`;
    } else {
      const rows = Array.isArray(periodRows) ? periodRows : [];
      const bodyHtml = rows.length
        ? rows
          .map(
            (r) => `
          <tr>
            <td><strong>${esc(r.label)}</strong></td>
            <td class="num">${formatNumber(r.invoiceCount, 0)}</td>
            <td class="num">${fmtQty(r.totalBaseQty)}</td>
            <td class="num">${formatRupiah(r.totalSpend)}</td>
            <td class="num">${formatRupiah(r.totalPaid)}</td>
            <td class="num">${formatRupiah(r.totalRemainingDebt)}</td>
          </tr>`
          )
          .join('')
        : '<tr><td colspan="6" style="text-align:center;color:#555;">Tidak ada data pembelian pada periode &amp; filter ini.</td></tr>';

      tableHtml = `
        <table class="print-table">
          <thead>
            <tr>
              <th>Periode</th>
              <th class="num" style="width:85px;">Jml Faktur</th>
              <th class="num" style="width:85px;">Qty Masuk</th>
              <th class="num" style="width:130px;">Total Pembelian</th>
              <th class="num" style="width:125px;">Terbayar</th>
              <th class="num" style="width:125px;">Sisa Hutang</th>
            </tr>
          </thead>
          <tbody>
            ${bodyHtml}
            <tr>
              <td><strong>TOTAL</strong></td>
              <td class="num"><strong>${formatNumber(summary.invoiceCount, 0)}</strong></td>
              <td class="num"><strong>${fmtQty(summary.totalBaseQty)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalSpend)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalPaid)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalRemainingDebt)}</strong></td>
            </tr>
          </tbody>
        </table>`;
    }

    printArea.innerHTML = `
      <div class="piket-print-sheet pnl-print-sheet sr-print-sheet">
        <div class="print-header piket-print-header">
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:48px;width:auto;" />
            <div>
              <h2 style="margin:0 0 2px;font-size:15.5px;">${esc(modeTitle)}</h2>
              <div style="font-size:13px;"><strong>${esc(storeName)}</strong></div>
              ${storeAddress ? `<div style="font-size:10.5px;color:#333;">${esc(storeAddress)}</div>` : ''}
            </div>
          </div>
          <div class="piket-print-meta">
            <div>Periode: <strong>${esc(periodLabel || '-')}</strong></div>
            <div>Supplier: <strong>${esc(supplierFilterLabel || 'Semua Supplier')}</strong> • Status: <strong>${esc(payStatusLabel || 'Semua Status')}</strong></div>
            <div>Item: <strong>${esc(itemFilterLabel || 'Semua Item')}</strong> • Dicetak: <strong>${esc(formatDateTime(new Date().toISOString()))}</strong>${printedBy ? ` (${esc(printedBy)})` : ''}</div>
          </div>
        </div>

        <table class="print-table" style="margin-bottom:12px;">
          <tbody>
            <tr>
              <td><strong>Total Pembelian</strong><br />${formatRupiah(summary.totalSpend)}</td>
              <td><strong>Jumlah Faktur</strong><br />${formatNumber(summary.invoiceCount, 0)} faktur</td>
              <td><strong>Total Qty Masuk</strong><br />${fmtQty(summary.totalBaseQty)} (${summary.uniqueItemCount || 0} SKU)</td>
              <td><strong>Sisa Hutang Tempo</strong><br />${formatRupiah(summary.totalRemainingDebt)} (${summary.openTempoCount || 0} tempo aktif)</td>
            </tr>
          </tbody>
        </table>

        ${tableHtml}

        <div class="print-signatures" style="margin-top:24px;">
          <div>
            <div>Disiapkan oleh,</div>
            <div class="sig-box">${esc(printedBy || '........................')}</div>
          </div>
          <div>
            <div>Mengetahui (Owner / Pemilik),</div>
            <div class="sig-box">${ownerName ? esc(ownerName) : '........................'}</div>
          </div>
        </div>
      </div>
    `;

    global.print();
    return { printed: true, paperSize: 'a4' };
  }

  function printPayrollSlip({ settings, record, fundingAccountName, printedBy }) {
    clearReceiptPrintMode();
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const printArea = document.getElementById('printReportArea');
    if (!printArea || !record) return { printed: false };

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.add('is-printing-piket');
    }
    applyReceiptPrintPageStyle('a4');

    const storeName = String(settings?.storeName || 'WOLU WOLU PET STORE').trim() || 'WOLU WOLU PET STORE';
    const storeAddress = String(settings?.storeAddress || '').trim();
    const ownerName = String(settings?.defaultOfficer || '').trim();
    const statusLabel =
      record.status === 'PAID' ? 'DIBAYAR (TERPOSTING)' : record.status === 'APPROVED' ? 'DISETUJUI' : 'DRAFT';
    const snap = record.rateSnapshot || {};
    const s1Count = Number(record.shift1Count) || 0;
    const s2Count = Number(record.shift2Count) || 0;
    const midCount = Number(record.shiftMiddleCount) || 0;
    const totShifts = Number(record.totalShifts) || (s1Count + s2Count + midCount);
    const ratePerShift = Number(snap.ratePerShift ?? snap.rateShift1 ?? snap.rateShift2) || 0;
    const shiftDur = Math.max(1, Number(snap.shiftDurationHours) || 8);
    const otRatePerHour = Number(snap.rateOvertimePerHour ?? snap.rateOvertime) || 0;
    const otHours = (Number(record.overtimeMinutes) || 0) / 60;
    const shiftSummaryStr = `Shift 1: ${formatNumber(s1Count, 0)}x • Shift 2: ${formatNumber(s2Count, 0)}x${midCount > 0 ? ` • Shift Middle: ${formatNumber(midCount, 0)}x` : ''} (Total ${formatNumber(totShifts, 0)} shift)`;
    const shiftDetailSub =
      ratePerShift > 0
        ? ` (${formatNumber(totShifts, 0)} shift × ${formatRupiah(ratePerShift)}/shift)`
        : '';
    const otDetailSub =
      otRatePerHour > 0 && (otHours > 0 || Number(record.overtimeCount) > 0)
        ? otHours > 0
          ? ` (${formatNumber(otHours, 1)} jam × ${formatRupiah(otRatePerHour)}/jam)`
          : ` (${formatNumber(record.overtimeCount, 0)}x @ ${formatRupiah(otRatePerHour)}/jam)`
        : '';

    const shiftDetails = Array.isArray(record.shiftDetails) ? record.shiftDetails : [];
    const shiftDetailsTableHtml = shiftDetails.length
      ? `
        <div style="margin:12px 0 6px;font-size:11.5px;font-weight:700;">Rincian Shift Valid (Absensi &amp; Roster Jadwal Shift)</div>
        <table class="print-table" style="margin-bottom:12px;">
          <thead>
            <tr>
              <th style="width:86px;">Tanggal</th>
              <th style="width:92px;">Roster</th>
              <th style="width:84px;">Shift Valid</th>
              <th style="width:110px;">Jam Masuk–Keluar</th>
              <th>Status / Catatan</th>
              <th class="num" style="width:115px;">Tarif Shift</th>
            </tr>
          </thead>
          <tbody>
            ${shiftDetails
        .map(
          (sd) => `
              <tr>
                <td>${esc(sd.date)}</td>
                <td>${esc(sd.rosterShift || '-')}</td>
                <td><strong>${esc(sd.shiftLabel)}</strong></td>
                <td>${esc(sd.clockIn || '-')} – ${esc(sd.clockOut || '-')}</td>
                <td>${esc(sd.status || 'Valid')}${sd.lateMinutes > 0 ? ` • Telat ${sd.lateMinutes}m` : ''}${sd.overtimeMinutes > 0 ? ` • Lembur ${sd.overtimeMinutes}m` : ''}</td>
                <td class="num">${formatRupiah(sd.rateApplied)}</td>
              </tr>`
        )
        .join('')}
            <tr>
              <td colspan="5"><strong>Subtotal Gaji Pokok Shift (${formatNumber(totShifts, 0)} shift: S1 ${formatNumber(s1Count, 0)}x • S2 ${formatNumber(s2Count, 0)}x${midCount > 0 ? ` • MID ${formatNumber(midCount, 0)}x` : ''})</strong></td>
              <td class="num"><strong>${formatRupiah(record.allowanceShift)}</strong></td>
            </tr>
          </tbody>
        </table>`
      : '';

    printArea.innerHTML = `
      <div class="piket-print-sheet pnl-print-sheet payroll-slip-sheet">
        <div class="print-header piket-print-header">
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:48px;width:auto;" />
            <div>
              <h2 style="margin:0 0 2px;font-size:16px;">SLIP GAJI KARYAWAN (PER SHIFT)</h2>
              <div style="font-size:13px;"><strong>${esc(storeName)}</strong></div>
              ${storeAddress ? `<div style="font-size:10.5px;color:#333;">${esc(storeAddress)}</div>` : ''}
            </div>
          </div>
          <div class="piket-print-meta">
            <div>No. Slip: <strong>${esc(record.slipNo || '-')}</strong></div>
            <div>Periode: <strong>${esc(record.periodLabel || record.periodKey || '-')}</strong> (${esc(record.periodFrom)} s/d ${esc(record.periodTo)})</div>
            <div>Status: <strong>${esc(statusLabel)}</strong>${record.paidDate ? ` (${esc(record.paidDate)})` : ''}</div>
          </div>
        </div>

        <table class="print-table" style="margin-bottom:12px;">
          <tbody>
            <tr>
              <td><strong>Nama Karyawan</strong><br />${esc(record.employeeName)} (${esc(record.employeeId || '-')})</td>
              <td><strong>Role / Jabatan</strong><br />${esc(record.employeeRole || '-')} • ${esc(record.employeeJabatan || '-')}</td>
              <td><strong>Ringkasan Shift &amp; Absensi</strong><br />${esc(shiftSummaryStr)}<br />Telat ${formatNumber(record.lateCount, 0)}x (${formatNumber(record.lateMinutes, 0)} mnt) • Lembur ${formatNumber(record.overtimeCount, 0)}x (${formatNumber(record.overtimeMinutes, 0)} mnt)</td>
            </tr>
          </tbody>
        </table>

        ${shiftDetailsTableHtml}

        <table class="print-table">
          <thead>
            <tr>
              <th>Komponen Penerimaan</th>
              <th class="num" style="width:140px;">Nominal (Rp)</th>
              <th>Komponen Potongan</th>
              <th class="num" style="width:140px;">Nominal (Rp)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Gaji Pokok${esc(shiftDetailSub)}</td>
              <td class="num">${formatRupiah(record.allowanceShift)}</td>
              <td>Potongan Terlambat</td>
              <td class="num">${formatRupiah(record.lateDeduction)}</td>
            </tr>
            <tr>
              <td>Uang Lembur${esc(otDetailSub)}</td>
              <td class="num">${formatRupiah(record.overtimePay)}</td>
              <td>Potongan Kasbon</td>
              <td class="num">${formatRupiah(record.kasbonDeduction)}</td>
            </tr>
            <tr>
              <td>Tambahan / Tunjangan (Opsional)</td>
              <td class="num">${formatRupiah(record.baseSalary)}</td>
              <td>Potongan BPJS (Opsional)</td>
              <td class="num">${formatRupiah(record.bpjsDeduction)}</td>
            </tr>
            ${record.otherDeduction > 0 ? `<tr><td></td><td class="num"></td><td>Potongan Lainnya</td><td class="num">${formatRupiah(record.otherDeduction)}</td></tr>` : ''}
            <tr>
              <td><strong>Total Penerimaan</strong></td>
              <td class="num"><strong>${formatRupiah(record.totalEarnings)}</strong></td>
              <td><strong>Total Potongan</strong></td>
              <td class="num"><strong>${formatRupiah(record.totalDeductions)}</strong></td>
            </tr>
            <tr>
              <td colspan="3"><strong>TOTAL GAJI BERSIH DITERIMA (TAKE HOME PAY)</strong></td>
              <td class="num"><strong>${formatRupiah(record.netPay)}</strong></td>
            </tr>
          </tbody>
        </table>

        <div style="margin-top:10px;font-size:11px;color:#333;">
          <div><strong>Snapshot Tarif:</strong> ${formatRupiah(ratePerShift)}/shift (${formatNumber(shiftDur, shiftDur % 1 === 0 ? 0 : 1)} jam) &bull; Lembur ${formatRupiah(otRatePerHour)}/jam${snap.customOvertimeRate ? ' (Override)' : ' (Otomatis)'}${snap.source ? ` &bull; ${esc(snap.source)}` : ''}</div>
          <div style="margin-top:3px;"><strong>Sumber Dana:</strong> ${esc(fundingAccountName || record.fundingAccountCode || '-')}${record.proofRef ? ` &bull; <strong>No. Bukti:</strong> ${esc(record.proofRef)}` : ''}</div>
          ${record.note ? `<div style="margin-top:3px;"><strong>Catatan:</strong> ${esc(record.note)}</div>` : ''}
          <div style="margin-top:3px;">Dicetak: ${esc(formatDateTime(new Date().toISOString()))}${printedBy ? ` oleh ${esc(printedBy)}` : ''}</div>
        </div>

        <div class="print-signatures" style="margin-top:24px;">
          <div>
            <div>Diserahkan oleh (${esc(storeName)}),</div>
            <div class="sig-box">${ownerName ? esc(ownerName) : esc(printedBy || '........................')}</div>
          </div>
          <div>
            <div>Diterima oleh (Karyawan),</div>
            <div class="sig-box">${esc(record.employeeName || '........................')}</div>
          </div>
        </div>
      </div>
    `;

    global.print();
    return { printed: true, paperSize: 'a4' };
  }

  function printPayrollSummary({ settings, periodLabel, statusLabel, records, summary, printedBy }) {
    clearReceiptPrintMode();
    const { formatRupiah, formatNumber } = PetStock.Planner;
    const printArea = document.getElementById('printReportArea');
    if (!printArea || !summary) return { printed: false };

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.add('is-printing-piket');
    }
    applyReceiptPrintPageStyle('a4');

    const storeName = String(settings?.storeName || 'WOLU WOLU PET STORE').trim() || 'WOLU WOLU PET STORE';
    const storeAddress = String(settings?.storeAddress || '').trim();
    const ownerName = String(settings?.defaultOfficer || '').trim();
    const list = Array.isArray(records) ? records : [];

    const rowsHtml = list.length
      ? list
        .map((r) => {
          const stText = r.status === 'PAID' ? 'Dibayar' : r.status === 'APPROVED' ? 'Disetujui' : 'Draft';
          const s1 = Number(r.shift1Count) || 0;
          const s2 = Number(r.shift2Count) || 0;
          const mid = Number(r.shiftMiddleCount) || 0;
          return `
          <tr>
            <td><strong>${esc(r.employeeName)}</strong><div style="font-size:10px;color:#555;">${esc(r.employeeRole)} • ${esc(r.slipNo)}</div></td>
            <td>Shift 1: ${formatNumber(s1, 0)}x • Shift 2: ${formatNumber(s2, 0)}x${mid > 0 ? ` • MID: ${formatNumber(mid, 0)}x` : ''}<div style="font-size:10px;color:#555;">Telat ${formatNumber(r.lateCount, 0)}x • Lembur ${formatNumber(r.overtimeCount, 0)}x</div></td>
            <td class="num">${formatRupiah(r.allowanceShift)}</td>
            <td class="num">${formatRupiah(r.overtimePay)}</td>
            <td class="num">${formatRupiah(r.baseSalary)}</td>
            <td class="num">${formatRupiah(r.totalDeductions)}</td>
            <td class="num"><strong>${formatRupiah(r.netPay)}</strong></td>
            <td>${esc(stText)}</td>
          </tr>`;
        })
        .join('')
      : '<tr><td colspan="8" style="text-align:center;color:#555;">Belum ada data penggajian pada periode terpilih.</td></tr>';

    printArea.innerHTML = `
      <div class="piket-print-sheet pnl-print-sheet sr-print-sheet">
        <div class="print-header piket-print-header">
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:48px;width:auto;" />
            <div>
              <h2 style="margin:0 0 2px;font-size:15.5px;">REKAP PENGGAJIAN KARYAWAN (PER SHIFT)</h2>
              <div style="font-size:13px;"><strong>${esc(storeName)}</strong></div>
              ${storeAddress ? `<div style="font-size:10.5px;color:#333;">${esc(storeAddress)}</div>` : ''}
            </div>
          </div>
          <div class="piket-print-meta">
            <div>Periode: <strong>${esc(periodLabel || '-')}</strong></div>
            <div>Status: <strong>${esc(statusLabel || 'Semua Status')}</strong></div>
            <div>Dicetak: <strong>${esc(formatDateTime(new Date().toISOString()))}</strong>${printedBy ? ` (${esc(printedBy)})` : ''}</div>
          </div>
        </div>

        <table class="print-table">
          <thead>
            <tr>
              <th>Karyawan</th>
              <th style="width:130px;">Rincian Shift</th>
              <th class="num" style="width:100px;">Gaji Pokok</th>
              <th class="num" style="width:88px;">Lembur</th>
              <th class="num" style="width:92px;">Tambahan</th>
              <th class="num" style="width:92px;">Potongan</th>
              <th class="num" style="width:110px;">Gaji Bersih</th>
              <th style="width:68px;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr>
              <td colspan="2"><strong>TOTAL (${list.length} Karyawan)</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalAllowance)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalOvertime)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalBaseSalary)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalDeductions)}</strong></td>
              <td class="num"><strong>${formatRupiah(summary.totalNetPay)}</strong></td>
              <td>-</td>
            </tr>
          </tbody>
        </table>

        <div class="print-signatures" style="margin-top:24px;">
          <div>
            <div>Disiapkan oleh,</div>
            <div class="sig-box">${esc(printedBy || '........................')}</div>
          </div>
          <div>
            <div>Mengetahui (Owner / Pemilik),</div>
            <div class="sig-box">${ownerName ? esc(ownerName) : '........................'}</div>
          </div>
        </div>
      </div>
    `;

    global.print();
    return { printed: true, paperSize: 'a4' };
  }

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('afterprint', clearReceiptPrintMode);
  }

  function printEmployeeRoster({
    settings,
    mode = 'monthly',
    periodLabel = '',
    filterSummary = 'Semua Shift • Semua Role • Semua Status',
    legendItems = [],
    coverageItems = [],
    days = [],
    rows = [],
    printedBy = '',
  }) {
    clearReceiptPrintMode();
    const printArea = document.getElementById('printReportArea');
    if (!printArea) return { printed: false };

    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.add('is-printing-piket', 'is-printing-roster', 'print-paper-a4-landscape');
    }
    applyReceiptPrintPageStyle('a4-landscape');

    const storeName = String(settings?.storeName || 'WOLU WOLU PET STORE').trim() || 'WOLU WOLU PET STORE';
    const storeAddress = String(settings?.storeAddress || '').trim();
    const ownerName = String(settings?.defaultOfficer || '').trim();
    const modeTitle =
      mode === 'monthly'
        ? 'Kalender Bulanan'
        : mode === 'weekly'
          ? 'Kalender Mingguan'
          : 'Jadwal Harian';

    const legendHtml = (legendItems || [])
      .map(
        (item) => `
          <span class="rp-legend-item">
            <span class="rp-chip ${esc(item.colorCls || 'is-off')}${String(item.shortCode || '').length >= 4 ? ' is-compact' : ''}">${esc(item.shortCode)}</span>
            <span>${esc(item.label)}${item.hours ? ` (${esc(item.hours)})` : ''}</span>
          </span>`
      )
      .join('');

    const coverageHtml = (coverageItems || [])
      .map((c) => `<span class="rp-cov-pill ${esc(c.colorCls || 'is-off')}">${esc(c.label)}: <strong>${esc(c.count)}</strong></span>`)
      .join('');

    let tableHtml = '';
    if (mode === 'monthly') {
      const thDays = (days || [])
        .map(
          (d) =>
            `<th class="rp-day-th${d.isWeekend ? ' is-wknd' : ''}${d.isToday ? ' is-today' : ''}"><div>${esc(d.dayNum)}</div><div class="rp-day-sub">${esc(d.dayShort)}</div></th>`
        )
        .join('');
      const bodyRows = (rows || []).length
        ? rows
            .map((r) => {
              const cellsHtml = (r.cells || [])
                .map(
                  (c) =>
                    `<td class="rp-day-td${c.isWeekend ? ' is-wknd' : ''}${c.isToday ? ' is-today' : ''}"><span class="rp-cell-badge ${esc(c.colorCls || 'is-empty')}${String(c.shortCode || '').length >= 4 ? ' is-compact' : ''}">${esc(c.shortCode || '-')}</span></td>`
                )
                .join('');
              const sum = r.summary || {};
              const sumParts = [
                `<span class="rp-sum-chip is-s1">S1:${sum.s1 || 0}</span>`,
                `<span class="rp-sum-chip is-s2">S2:${sum.s2 || 0}</span>`,
                `<span class="rp-sum-chip is-mid">MID:${sum.mid || 0}</span>`,
                sum.full > 0 ? `<span class="rp-sum-chip is-custom is-compact">FULL:${sum.full}</span>` : '',
                sum.flx > 0 ? `<span class="rp-sum-chip is-flex">FLX:${sum.flx}</span>` : '',
                `<span class="rp-sum-chip is-off">OFF:${sum.off || 0}</span>`,
              ]
                .filter(Boolean)
                .join(' ');
              const trCls = [r.isOwner ? 'rp-row-owner' : '', r.isFirstOwner ? 'rp-row-owner-first' : '']
                .filter(Boolean)
                .join(' ');
              return `
                <tr${trCls ? ` class="${trCls}"` : ''}>
                  <td class="rp-staff-td"><strong>${esc(r.name)}</strong><div class="rp-staff-sub">${esc(r.role)}${r.jabatan ? ` • ${esc(r.jabatan)}` : ''}</div></td>
                  ${cellsHtml}
                  <td class="rp-sum-td">${sumParts}</td>
                </tr>`;
            })
            .join('')
        : `<tr><td colspan="${(days || []).length + 2}" style="text-align:center;color:#555;">Tidak ada data karyawan sesuai filter aktif.</td></tr>`;

      tableHtml = `
        <table class="print-table roster-print-table is-monthly">
          <thead>
            <tr>
              <th class="rp-staff-th">Karyawan &amp; Role</th>
              ${thDays}
              <th class="rp-sum-th">Rekap Bulan</th>
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>`;
    } else if (mode === 'weekly') {
      const thDays = (days || [])
        .map(
          (d) =>
            `<th class="rp-wk-th${d.isToday ? ' is-today' : ''}">${esc(d.dayShort)}<div class="rp-day-sub">${esc(d.ddMm)}</div></th>`
        )
        .join('');
      const bodyRows = (rows || []).length
        ? rows
            .map((r) => {
              const cellsHtml = (r.cells || [])
                .map(
                  (c) =>
                    `<td class="rp-wk-td${c.isToday ? ' is-today' : ''}"><div class="rp-wk-box ${esc(c.colorCls || 'is-empty')}"><strong>${esc(c.shiftLabel || '-')}</strong>${c.hours ? `<div class="rp-wk-time">${esc(c.hours)}</div>` : ''}${c.note ? `<div class="rp-wk-note">${esc(c.note)}</div>` : ''}</div></td>`
                )
                .join('');
              const trCls = [r.isOwner ? 'rp-row-owner' : '', r.isFirstOwner ? 'rp-row-owner-first' : '']
                .filter(Boolean)
                .join(' ');
              return `
                <tr${trCls ? ` class="${trCls}"` : ''}>
                  <td class="rp-staff-td"><strong>${esc(r.name)}</strong><div class="rp-staff-sub">${esc(r.role)}${r.jabatan ? ` • ${esc(r.jabatan)}` : ''}</div></td>
                  ${cellsHtml}
                  <td class="rp-sum-td"><strong>${r.workDays || 0} kerja</strong><div class="rp-staff-sub">${r.offDays || 0} libur</div></td>
                </tr>`;
            })
            .join('')
        : '<tr><td colspan="9" style="text-align:center;color:#555;">Tidak ada data karyawan sesuai filter aktif.</td></tr>';

      tableHtml = `
        <table class="print-table roster-print-table is-weekly">
          <thead>
            <tr>
              <th class="rp-staff-th">Karyawan &amp; Role</th>
              ${thDays}
              <th class="rp-sum-th">Ringkasan</th>
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>`;
    } else {
      const bodyRows = (rows || []).length
        ? rows
            .map((r) => {
              const trCls = [r.isOwner ? 'rp-row-owner' : '', r.isFirstOwner ? 'rp-row-owner-first' : '']
                .filter(Boolean)
                .join(' ');
              return `
                <tr${trCls ? ` class="${trCls}"` : ''}>
                  <td class="rp-staff-td"><strong>${esc(r.name)}</strong><div class="rp-staff-sub">${esc(r.role)}${r.jabatan ? ` • ${esc(r.jabatan)}` : ''}</div></td>
                  <td><span class="rp-chip ${esc(r.colorCls || 'is-off')}">${esc(r.shiftLabel || 'Belum Diatur')}</span></td>
                  <td style="white-space:nowrap;">${esc(r.hours || '-')}</td>
                  <td>${esc(r.taskFocus || '-')}${r.note ? `<div class="rp-staff-sub">${esc(r.note)}</div>` : ''}</td>
                  <td>${esc(r.attendanceText || '-')}</td>
                  <td>${esc(r.statusText || '-')}</td>
                </tr>`;
            })
            .join('')
        : '<tr><td colspan="6" style="text-align:center;color:#555;">Tidak ada data karyawan sesuai filter aktif.</td></tr>';

      tableHtml = `
        <table class="print-table roster-print-table is-daily">
          <thead>
            <tr>
              <th style="width:20%;">Karyawan &amp; Role</th>
              <th style="width:14%;">Shift</th>
              <th style="width:14%;">Jam Kerja</th>
              <th style="width:22%;">Penugasan / Area</th>
              <th style="width:18%;">Kehadiran Aktual</th>
              <th style="width:12%;">Status</th>
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>`;
    }

    printArea.innerHTML = `
      <div class="piket-print-sheet roster-print-sheet">
        <div class="print-header piket-print-header roster-print-header">
          <div style="display:flex;align-items:center;gap:10px;">
            <img src="assets/wolu-wolu-logo.png" alt="WOLU WOLU" style="height:40px;width:auto;" />
            <div>
              <h2 style="margin:0 0 2px;font-size:14.5px;letter-spacing:0.01em;">JADWAL SHIFT KARYAWAN — ${esc(storeName)}</h2>
              <div style="font-size:10.5px;color:#334155;">Mode: <strong>${esc(modeTitle)}</strong> • Periode: <strong>${esc(periodLabel || '-')}</strong>${storeAddress ? ` • ${esc(storeAddress)}` : ''}</div>
            </div>
          </div>
          <div class="piket-print-meta" style="text-align:right;font-size:9.5px;line-height:1.45;">
            <div>Filter Aktif: <strong>${esc(filterSummary || 'Semua')}</strong></div>
            <div>Dicetak: <strong>${esc(formatDateTime(new Date().toISOString()))}</strong>${printedBy ? ` (${esc(printedBy)})` : ''}</div>
          </div>
        </div>

        <div class="rp-legend-bar">
          <strong>Kode Shift:</strong>
          ${legendHtml}
        </div>
        ${coverageHtml ? `<div class="rp-cov-bar"><strong>Ringkasan:</strong> ${coverageHtml}</div>` : ''}

        ${tableHtml}

        <div class="roster-print-footer">
          <div>Catatan: Simpan sebagai PDF melalui dialog Print browser ("Save as PDF" / "Simpan sebagai PDF").</div>
          <div class="roster-print-sigs">
            <span>Disusun Oleh: <strong>${esc(printedBy || 'Admin / Owner')}</strong></span>
            <span>Mengetahui: <strong>${esc(ownerName || 'Owner Toko')}</strong></span>
          </div>
        </div>
      </div>
    `;

    global.print();
    return { printed: true, mode, rowsCount: (rows || []).length };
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
    printEmployeeRoster,
    printProfitLossReport,
    printSalesReport,
    printPurchaseReport,
    printPayrollSlip,
    printPayrollSummary,
    connectThermalPrinter,
    getThermalPrinterStatus,
    ESCPOS_CODEPAGES,
    resolveEscPosCodepage,
    resolveEscPosLineWidth,
    resolveEscPosLogoSpec,
    sanitizeEscPosText,
    wrapText,
    padLeftRight,
    formatTwoColLines,
    encodeMonochromeRasterEscPos,
    loadLogoRasterEscPos,
    buildEscPosReceiptPlan,
    buildEscPosReceiptPlanAsync,
    buildEscPosReceiptBytes,
    buildEscPosReceiptBytesAsync,
    dryRunEscPosReceipt,
    getLastEscPosDryRun,
    sendEscPosBytes,
    clearReceiptPrintMode,
  };
})(window);
