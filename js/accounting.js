(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});

  const DEFAULT_COA = [
    // ASET (1xxx)
    { code: '1101', name: 'Kas Laci POS / Shift', type: 'ASSET', normalSide: 'DEBIT', subType: 'cash_drawer', isCashBank: true, isSystem: true },
    { code: '1102', name: 'Kas Toko / Owner', type: 'ASSET', normalSide: 'DEBIT', subType: 'cash_store', isCashBank: true, isSystem: true },
    { code: '1103', name: 'Rekening Bank Toko', type: 'ASSET', normalSide: 'DEBIT', subType: 'bank', isCashBank: true, isSystem: true },
    { code: '1104', name: 'Saldo QRIS', type: 'ASSET', normalSide: 'DEBIT', subType: 'qris', isCashBank: true, isSystem: true },
    { code: '1105', name: 'E-Wallet (OVO / GoPay / Dana)', type: 'ASSET', normalSide: 'DEBIT', subType: 'ewallet', isCashBank: true, isSystem: true },
    { code: '1201', name: 'Piutang Dagang (AR)', type: 'ASSET', normalSide: 'DEBIT', subType: 'ar', isCashBank: false, isSystem: true },
    { code: '1301', name: 'Persediaan Barang Dagang', type: 'ASSET', normalSide: 'DEBIT', subType: 'inventory', isCashBank: false, isSystem: true },
    // KEWAJIBAN (2xxx)
    { code: '2101', name: 'Hutang Dagang (AP)', type: 'LIABILITY', normalSide: 'CREDIT', subType: 'ap', isCashBank: false, isSystem: true },
    { code: '2102', name: 'Hutang Biaya / Lainnya', type: 'LIABILITY', normalSide: 'CREDIT', subType: 'other_liability', isCashBank: false, isSystem: true },
    // MODAL / EKUITAS (3xxx)
    { code: '3101', name: 'Modal Awal Pemilik', type: 'EQUITY', normalSide: 'CREDIT', subType: 'equity', isCashBank: false, isSystem: true },
    { code: '3201', name: 'Laba Ditahan', type: 'EQUITY', normalSide: 'CREDIT', subType: 'retained_earnings', isCashBank: false, isSystem: true },
    // PENDAPATAN (4xxx)
    { code: '4101', name: 'Penjualan Barang (POS)', type: 'REVENUE', normalSide: 'CREDIT', subType: 'sales', isCashBank: false, isSystem: true },
    { code: '4102', name: 'Retur & Potongan Penjualan', type: 'REVENUE', normalSide: 'DEBIT', subType: 'sales_return', isCashBank: false, isSystem: true },
    { code: '4201', name: 'Pendapatan Lain-lain', type: 'REVENUE', normalSide: 'CREDIT', subType: 'other_revenue', isCashBank: false, isSystem: true },
    // HPP (5xxx)
    { code: '5101', name: 'Harga Pokok Penjualan (HPP)', type: 'COGS', normalSide: 'DEBIT', subType: 'cogs', isCashBank: false, isSystem: true },
    { code: '5102', name: 'Selisih Persediaan / Opname', type: 'COGS', normalSide: 'DEBIT', subType: 'inventory_adj', isCashBank: false, isSystem: true },
    // BEBAN OPERASIONAL (6xxx)
    { code: '6101', name: 'Beban Listrik & Air', type: 'EXPENSE', normalSide: 'DEBIT', subType: 'expense', isCashBank: false, isSystem: true },
    { code: '6102', name: 'Beban Plastik & Kemasan', type: 'EXPENSE', normalSide: 'DEBIT', subType: 'expense', isCashBank: false, isSystem: true },
    { code: '6103', name: 'Beban Gaji Karyawan', type: 'EXPENSE', normalSide: 'DEBIT', subType: 'expense', isCashBank: false, isSystem: true },
    { code: '6104', name: 'Beban Transportasi / Bensin', type: 'EXPENSE', normalSide: 'DEBIT', subType: 'expense', isCashBank: false, isSystem: true },
    { code: '6105', name: 'Beban Sewa Tempat', type: 'EXPENSE', normalSide: 'DEBIT', subType: 'expense', isCashBank: false, isSystem: true },
    { code: '6106', name: 'Beban Kebersihan & Pemeliharaan', type: 'EXPENSE', normalSide: 'DEBIT', subType: 'expense', isCashBank: false, isSystem: true },
    { code: '6199', name: 'Beban Operasional Lain-lain', type: 'EXPENSE', normalSide: 'DEBIT', subType: 'expense', isCashBank: false, isSystem: true },
  ];

  const CASH_BANK_ACCOUNT_CODES = ['1101', '1102', '1103', '1104', '1105'];

  function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
  }

  function todayIso() {
    if (PetStock.Store && typeof PetStock.Store.todayIso === 'function') {
      return PetStock.Store.todayIso();
    }
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function uid(prefix = 'acc') {
    if (PetStock.Store && typeof PetStock.Store.uid === 'function') {
      return PetStock.Store.uid(prefix);
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function toIsoDate(val) {
    if (PetStock.Store && typeof PetStock.Store.toLocalIsoDate === 'function') {
      return PetStock.Store.toLocalIsoDate(val) || todayIso();
    }
    const str = String(val || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
    return todayIso();
  }

  function normalizeCoaList(rawCoa) {
    const byCode = new Map();
    DEFAULT_COA.forEach((acc) => {
      byCode.set(acc.code, Object.assign({}, acc));
    });
    if (Array.isArray(rawCoa)) {
      rawCoa.forEach((item) => {
        if (!item || typeof item !== 'object') return;
        const code = String(item.code || '').trim().toUpperCase().slice(0, 12);
        const name = String(item.name || '').trim().slice(0, 100);
        if (!code || !name) return;
        const validTypes = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE'];
        const type = validTypes.includes(String(item.type || '').toUpperCase())
          ? String(item.type).toUpperCase()
          : 'EXPENSE';
        const defaultNormal = type === 'ASSET' || type === 'COGS' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
        const normalSide = ['DEBIT', 'CREDIT'].includes(String(item.normalSide || '').toUpperCase())
          ? String(item.normalSide).toUpperCase()
          : defaultNormal;
        const existing = byCode.get(code);
        byCode.set(code, {
          code,
          name,
          type: existing ? existing.type : type,
          normalSide: existing ? existing.normalSide : normalSide,
          subType: String(item.subType || existing?.subType || 'custom'),
          isCashBank: existing ? existing.isCashBank : Boolean(item.isCashBank),
          isSystem: Boolean(existing?.isSystem),
        });
      });
    }
    return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
  }

  function getCoaMap(state) {
    const list = normalizeCoaList(state?.coa);
    const map = new Map();
    list.forEach((a) => map.set(a.code, a));
    return map;
  }

  function getAccountName(state, code) {
    const map = getCoaMap(state);
    return map.get(String(code || '').trim())?.name || String(code || '-');
  }

  function resolveCashAccountCodeFromPayment(method, fundingSource = 'STORE_OWNER', explicitAccountCode = '') {
    const explicit = String(explicitAccountCode || '').trim();
    if (CASH_BANK_ACCOUNT_CODES.includes(explicit)) return explicit;
    const fs = String(fundingSource || '').trim().toUpperCase();
    if (fs === 'POS_DRAWER' || fs === '1101') return '1101';
    if (fs === 'BANK' || fs === '1103') return '1103';
    if (fs === 'QRIS' || fs === '1104') return '1104';
    if (fs === 'EWALLET' || fs === '1105') return '1105';
    const m = String(method || '').trim().toUpperCase();
    if (m === 'QRIS') return '1104';
    if (m === 'EWALLET' || m === 'E-WALLET' || m === 'OVO' || m === 'GOPAY' || m === 'DANA') return '1105';
    if (m === 'TRANSFER' || m === 'DEBIT' || m === 'BANK' || m === 'KARTU') return '1103';
    if (fs === 'STORE_OWNER' || fs === '1102') return '1102';
    return '1101';
  }

  function resolvePosReceiptAccountCode(method) {
    const m = String(method || 'TUNAI').trim().toUpperCase();
    if (m === 'QRIS') return '1104';
    if (m === 'EWALLET' || m === 'E-WALLET' || m === 'OVO' || m === 'GOPAY' || m === 'DANA') return '1105';
    if (m === 'TRANSFER' || m === 'DEBIT' || m === 'BANK' || m === 'KARTU') return '1103';
    return '1101';
  }

  function resolveExpenseAccountCode(category, explicitCode = '') {
    const exp = String(explicitCode || '').trim();
    if (/^6\d{3}$/.test(exp)) return exp;
    const cat = String(category || '').trim().toLowerCase();
    if (cat.includes('listrik') || cat.includes('air') || cat.includes('internet')) return '6101';
    if (cat.includes('plastik') || cat.includes('kemasan') || cat.includes('packing')) return '6102';
    if (cat.includes('gaji') || cat.includes('upah') || cat.includes('bonus') || cat.includes('karyawan')) return '6103';
    if (cat.includes('transport') || cat.includes('bensin') || cat.includes('kirim') || cat.includes('ongkir')) return '6104';
    if (cat.includes('sewa') || cat.includes('kontrak')) return '6105';
    if (cat.includes('kebersihan') || cat.includes('perawatan') || cat.includes('maintenance')) return '6106';
    return '6199';
  }

  function generateJournalNo(state, dateIso) {
    const cleanDate = toIsoDate(dateIso).replace(/-/g, '');
    const prefix = `JRN-${cleanDate}-`;
    const list = Array.isArray(state?.journalEntries) ? state.journalEntries : [];
    let maxSeq = 0;
    list.forEach((j) => {
      const no = String(j?.journalNo || '');
      if (no.startsWith(prefix)) {
        const n = parseInt(no.slice(prefix.length), 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    });
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }

  function buildJournalEntry(state, {
    id = '',
    journalNo = '',
    date = '',
    sourceType = 'MANUAL',
    sourceId = '',
    sourceKey = '',
    refNo = '',
    memo = '',
    createdBy = 'Owner',
    createdAt = '',
    lines = [],
  } = {}) {
    const coaMap = getCoaMap(state);
    const cleanLines = (Array.isArray(lines) ? lines : [])
      .map((ln) => {
        if (!ln || typeof ln !== 'object') return null;
        const accountCode = String(ln.accountCode || '').trim().toUpperCase();
        if (!accountCode) return null;
        const debit = Math.max(0, round2(ln.debit));
        const credit = Math.max(0, round2(ln.credit));
        if (debit <= 0 && credit <= 0) return null;
        return {
          accountCode,
          accountName: String(ln.accountName || coaMap.get(accountCode)?.name || accountCode),
          debit,
          credit,
          note: String(ln.note || '').trim().slice(0, 140),
        };
      })
      .filter(Boolean);

    if (cleanLines.length < 2) {
      return { ok: false, error: 'Jurnal membutuhkan minimal 2 baris (Debit dan Kredit).' };
    }
    const totalDebit = round2(cleanLines.reduce((s, l) => s + l.debit, 0));
    const totalCredit = round2(cleanLines.reduce((s, l) => s + l.credit, 0));
    if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.01) {
      return {
        ok: false,
        error: `Jurnal tidak seimbang (Debit ${totalDebit.toFixed(2)} != Kredit ${totalCredit.toFixed(2)}).`,
      };
    }

    const cleanDate = toIsoDate(date);
    return {
      ok: true,
      entry: {
        id: String(id || uid('jrn')),
        journalNo: String(journalNo || generateJournalNo(state, cleanDate)),
        date: cleanDate,
        sourceType: String(sourceType || 'MANUAL').trim().toUpperCase(),
        sourceId: String(sourceId || '').trim(),
        sourceKey: String(sourceKey || '').trim(),
        refNo: String(refNo || '').trim(),
        memo: String(memo || '').trim().slice(0, 240),
        totalDebit,
        totalCredit,
        createdBy: String(createdBy || 'Sistem').trim(),
        createdAt: String(createdAt || new Date().toISOString()),
        lines: cleanLines,
      },
    };
  }

  function upsertSourceJournal(state, payload) {
    if (!state || typeof state !== 'object') return { ok: false, error: 'State tidak tersedia.' };
    state.journalEntries = Array.isArray(state.journalEntries) ? state.journalEntries : [];
    const key = String(payload?.sourceKey || '').trim();
    const existingIdx = key
      ? state.journalEntries.findIndex((j) => j && j.sourceKey === key)
      : -1;
    const prev = existingIdx >= 0 ? state.journalEntries[existingIdx] : null;
    const built = buildJournalEntry(
      state,
      Object.assign({}, payload, {
        id: prev ? prev.id : payload?.id,
        journalNo: prev ? prev.journalNo : payload?.journalNo,
        createdAt: prev ? prev.createdAt : payload?.createdAt,
      })
    );
    if (!built.ok) return built;
    if (existingIdx >= 0) {
      state.journalEntries[existingIdx] = built.entry;
    } else {
      state.journalEntries.push(built.entry);
      if (state.journalEntries.length > 2000) {
        state.journalEntries = state.journalEntries.slice(-2000);
      }
    }
    return built;
  }

  function removeSourceJournal(state, sourceKey) {
    if (!state || !Array.isArray(state.journalEntries) || !sourceKey) return false;
    const before = state.journalEntries.length;
    state.journalEntries = state.journalEntries.filter((j) => !j || j.sourceKey !== sourceKey);
    return state.journalEntries.length !== before;
  }

  // ==================== AUTO-POSTING JOURNAL BUILDERS ====================
  function postOpeningBalanceJournal(state, openingDoc, actorName = 'Owner') {
    if (!openingDoc || typeof openingDoc !== 'object') return { ok: false, error: 'Data saldo awal kosong.' };
    const lines = [];
    const addDr = (code, amt, note) => {
      const v = round2(amt);
      if (v > 0) lines.push({ accountCode: code, debit: v, credit: 0, note });
    };
    const addCr = (code, amt, note) => {
      const v = round2(amt);
      if (v > 0) lines.push({ accountCode: code, debit: 0, credit: v, note });
    };

    const invTotal = round2(
      (Array.isArray(openingDoc.inventoryItems) ? openingDoc.inventoryItems : []).reduce(
        (s, it) => s + Math.max(0, round2(it.totalValue !== undefined ? it.totalValue : (Number(it.qty) || 0) * (Number(it.unitCost) || 0))),
        0
      )
    );
    addDr('1101', openingDoc.cashDrawer, 'Saldo awal Kas Laci POS');
    addDr('1102', openingDoc.cashStore, 'Saldo awal Kas Toko / Owner');
    addDr('1103', openingDoc.bankBalance, 'Saldo awal Rekening Bank');
    addDr('1104', openingDoc.qrisBalance, 'Saldo awal QRIS');
    addDr('1105', openingDoc.ewalletBalance, 'Saldo awal E-Wallet');
    addDr('1201', openingDoc.openingAr, 'Piutang Dagang Awal');
    addDr('1301', invTotal, `Persediaan Awal (${(openingDoc.inventoryItems || []).length} SKU)`);

    const totalAssets = round2(
      lines.reduce((s, l) => s + l.debit, 0)
    );
    const openingAp = Math.max(0, round2(openingDoc.openingAp));
    addCr('2101', openingAp, 'Hutang Dagang Awal');

    const equity = round2(totalAssets - openingAp);
    if (equity > 0) {
      addCr('3101', equity, 'Modal Awal Pemilik (Neraca Pembuka)');
    } else if (equity < 0) {
      addDr('3101', Math.abs(equity), 'Defisit Modal Awal (Neraca Pembuka)');
    }

    if (lines.length < 2) {
      return { ok: false, error: 'Masukkan minimal satu saldo awal (> Rp 0,00) sebelum posting.' };
    }

    return upsertSourceJournal(state, {
      date: openingDoc.date || todayIso(),
      sourceType: 'OPENING',
      sourceId: 'opening_balance',
      sourceKey: 'OPENING:MAIN',
      refNo: 'SALDO-AWAL',
      memo: openingDoc.note ? `Saldo Awal Neraca — ${openingDoc.note}` : 'Posting Saldo Awal & Persediaan Awal Neraca',
      createdBy: actorName,
      lines,
    });
  }

  function postPosSaleJournal(state, tx, actorName = '') {
    if (!tx || tx.status === 'VOID') return { ok: false };
    const grand = round2(tx.grandTotal);
    if (grand <= 0) return { ok: false };

    const lines = [];
    const method = String(tx.paymentMethod || 'TUNAI').trim().toUpperCase();
    const isCredit = Boolean(tx.isCredit) || method === 'TEMPO';

    if (isCredit) {
      const dp = Math.min(grand, Math.max(0, round2(tx.downPaymentAmount || 0)));
      const arAmt = round2(grand - dp);
      if (dp > 0) {
        const dpAcc = resolvePosReceiptAccountCode(tx.downPaymentMethod || 'TUNAI');
        lines.push({ accountCode: dpAcc, debit: dp, credit: 0, note: `DP Tempo ${tx.invoiceNo}` });
      }
      if (arAmt > 0) {
        lines.push({ accountCode: '1201', debit: arAmt, credit: 0, note: `Piutang ${tx.customerName || 'Pelanggan'}` });
      }
    } else {
      const accCode = resolvePosReceiptAccountCode(method);
      lines.push({ accountCode: accCode, debit: grand, credit: 0, note: `Penjualan ${method} ${tx.invoiceNo}` });
    }
    lines.push({ accountCode: '4101', debit: 0, credit: grand, note: `Pendapatan POS ${tx.invoiceNo}` });

    const totalCost = round2(
      (tx.items || []).reduce((s, it) => {
        const lineC = it.totalCost !== undefined ? Number(it.totalCost) || 0 : (Number(it.costSnapshot) || 0) * (Number(it.qty) || 0);
        return s + Math.max(0, lineC);
      }, 0)
    );
    if (totalCost > 0) {
      lines.push({ accountCode: '5101', debit: totalCost, credit: 0, note: `HPP POS ${tx.invoiceNo}` });
      lines.push({ accountCode: '1301', debit: 0, credit: totalCost, note: `Keluar persediaan ${tx.invoiceNo}` });
    }

    return upsertSourceJournal(state, {
      date: toIsoDate(tx.timestamp),
      sourceType: 'POS_SALE',
      sourceId: tx.id,
      sourceKey: `POS_SALE:${tx.id}`,
      refNo: tx.invoiceNo || tx.id,
      memo: `Penjualan POS ${tx.invoiceNo || ''} (${tx.customerName || 'Pelanggan Umum'} • ${method})`,
      createdBy: actorName || tx.cashier || 'Kasir',
      lines,
    });
  }

  function postPosVoidJournal(state, tx, actorName = '') {
    if (!tx) return { ok: false };
    const orig = (state?.journalEntries || []).find((j) => j && j.sourceKey === `POS_SALE:${tx.id}`);
    if (!orig || !Array.isArray(orig.lines) || !orig.lines.length) {
      return { ok: false };
    }
    const reversedLines = orig.lines.map((l) => ({
      accountCode: l.accountCode,
      debit: l.credit,
      credit: l.debit,
      note: `Void ${tx.invoiceNo || ''}`,
    }));
    return upsertSourceJournal(state, {
      date: todayIso(),
      sourceType: 'POS_VOID',
      sourceId: tx.id,
      sourceKey: `POS_VOID:${tx.id}`,
      refNo: `VOID-${tx.invoiceNo || tx.id}`,
      memo: `Pembalikan VOID Transaksi POS ${tx.invoiceNo || ''}`,
      createdBy: actorName || 'Admin',
      lines: reversedLines,
    });
  }

  function postPurchaseJournal(state, pur, actorName = '') {
    if (!pur) return { ok: false };
    const grand = round2(pur.grandTotal);
    if (grand <= 0) return { ok: false };

    const lines = [
      { accountCode: '1301', debit: grand, credit: 0, note: `Pembelian stok ${pur.transactionNo || pur.id}` },
    ];
    const isTempo = String(pur.paymentType || '').toUpperCase() === 'TEMPO';
    if (isTempo) {
      const dp = Math.min(grand, Math.max(0, round2(pur.downPaymentAmount || 0)));
      const apAmt = round2(grand - dp);
      if (dp > 0) {
        const dpAcc = resolveCashAccountCodeFromPayment(pur.downPaymentMethod || 'TRANSFER', pur.downPaymentFundingSource || 'STORE_OWNER');
        lines.push({ accountCode: dpAcc, debit: 0, credit: dp, note: `DP Pembelian ${pur.supplierName || ''}` });
      }
      if (apAmt > 0) {
        lines.push({ accountCode: '2101', debit: 0, credit: apAmt, note: `Hutang supplier ${pur.supplierName || ''}` });
      }
    } else {
      const payAcc = resolveCashAccountCodeFromPayment(pur.paymentMethod || 'TRANSFER', pur.fundingSource || 'STORE_OWNER', pur.fundingAccountCode);
      lines.push({ accountCode: payAcc, debit: 0, credit: grand, note: `Pembelian tunai ${pur.supplierName || ''}` });
    }

    return upsertSourceJournal(state, {
      date: toIsoDate(pur.purchaseDate || pur.createdAt),
      sourceType: 'PURCHASE',
      sourceId: pur.id,
      sourceKey: `PURCHASE:${pur.id}`,
      refNo: pur.transactionNo || pur.noteNo || pur.id,
      memo: `Pembelian Stok ${pur.transactionNo || ''} — ${pur.supplierName || 'Supplier'} (${isTempo ? 'Tempo' : 'Lunas'})`,
      createdBy: actorName || pur.createdBy || 'Admin',
      lines,
    });
  }

  function postApPaymentJournal(state, pur, payLog, actorName = '') {
    if (!pur || !payLog) return { ok: false };
    const amt = round2(payLog.amount);
    if (amt <= 0) return { ok: false };
    const creditAcc = resolveCashAccountCodeFromPayment(payLog.method, payLog.fundingSource, payLog.fundingAccountCode);
    return upsertSourceJournal(state, {
      date: toIsoDate(payLog.date || payLog.paidAt),
      sourceType: 'AP_PAYMENT',
      sourceId: payLog.id,
      sourceKey: `AP_PAY:${payLog.id}`,
      refNo: pur.transactionNo || pur.id,
      memo: `Pembayaran Hutang Supplier ${pur.supplierName || ''} (${pur.transactionNo || ''}) via ${payLog.method || 'TRANSFER'}`,
      createdBy: actorName || payLog.recordedBy || 'Admin',
      lines: [
        { accountCode: '2101', debit: amt, credit: 0, note: `Bayar hutang ${pur.supplierName || ''}` },
        { accountCode: creditAcc, debit: 0, credit: amt, note: `Sumber dana ${payLog.method || 'TRANSFER'}` },
      ],
    });
  }

  function postArPaymentJournal(state, tx, settleLog, actorName = '') {
    if (!tx || !settleLog) return { ok: false };
    const payments = Array.isArray(settleLog.payments) && settleLog.payments.length
      ? settleLog.payments
      : [{ method: 'TUNAI', amount: round2(settleLog.amount || settleLog.totalCollected) }];
    const lines = [];
    let total = 0;
    payments.forEach((p) => {
      const amt = round2(p?.amount);
      if (amt <= 0) return;
      total = round2(total + amt);
      const acc = resolvePosReceiptAccountCode(p.method);
      lines.push({ accountCode: acc, debit: amt, credit: 0, note: `Terima piutang ${p.method || 'TUNAI'}` });
    });
    if (total <= 0) return { ok: false };
    lines.push({ accountCode: '1201', debit: 0, credit: total, note: `Pelunasan ${tx.invoiceNo || ''} (${tx.customerName || ''})` });
    return upsertSourceJournal(state, {
      date: toIsoDate(settleLog.date || settleLog.paidAt),
      sourceType: 'AR_PAYMENT',
      sourceId: settleLog.id,
      sourceKey: `AR_PAY:${settleLog.id}`,
      refNo: tx.invoiceNo || tx.id,
      memo: `Pelunasan Piutang ${tx.invoiceNo || ''} — ${tx.customerName || 'Pelanggan'}`,
      createdBy: actorName || settleLog.recordedBy || 'Kasir',
      lines,
    });
  }

  function postExpenseJournal(state, expense, actorName = '') {
    if (!expense) return { ok: false };
    const amt = round2(expense.amount);
    if (amt <= 0) return { ok: false };
    const expAcc = resolveExpenseAccountCode(expense.category, expense.accountCode);
    const creditAcc = resolveCashAccountCodeFromPayment(
      expense.paymentMethod || (expense.fundingSource === 'POS_DRAWER' ? 'TUNAI' : ''),
      expense.fundingSource,
      expense.fundingAccountCode
    );
    return upsertSourceJournal(state, {
      date: toIsoDate(expense.date),
      sourceType: 'EXPENSE',
      sourceId: expense.id,
      sourceKey: `EXPENSE:${expense.id}`,
      refNo: expense.proofRef || expense.id,
      memo: `Beban ${expense.category}${expense.note ? ` — ${expense.note}` : ''}`,
      createdBy: actorName || expense.updatedBy || expense.createdBy || 'Admin',
      lines: [
        { accountCode: expAcc, debit: amt, credit: 0, note: expense.category || 'Beban Operasional' },
        { accountCode: creditAcc, debit: 0, credit: amt, note: `Sumber dana ${getAccountName(state, creditAcc)}` },
      ],
    });
  }

  function postFundTransferJournal(state, transfer, actorName = '') {
    if (!transfer) return { ok: false };
    const amt = round2(transfer.amount);
    if (amt <= 0 || !transfer.fromAccountCode || !transfer.toAccountCode || transfer.fromAccountCode === transfer.toAccountCode) {
      return { ok: false, error: 'Akun asal dan tujuan mutasi harus berbeda dengan nominal > Rp 0,00.' };
    }
    return upsertSourceJournal(state, {
      date: toIsoDate(transfer.date),
      sourceType: 'FUND_TRANSFER',
      sourceId: transfer.id,
      sourceKey: `TRANSFER:${transfer.id}`,
      refNo: transfer.transferNo || transfer.refNo || transfer.id,
      memo: `Mutasi Dana ${getAccountName(state, transfer.fromAccountCode)} -> ${getAccountName(state, transfer.toAccountCode)}${transfer.note ? ` (${transfer.note})` : ''}`,
      createdBy: actorName || transfer.createdBy || 'Admin',
      lines: [
        { accountCode: transfer.toAccountCode, debit: amt, credit: 0, note: `Masuk dari ${getAccountName(state, transfer.fromAccountCode)}` },
        { accountCode: transfer.fromAccountCode, debit: 0, credit: amt, note: `Keluar ke ${getAccountName(state, transfer.toAccountCode)}` },
      ],
    });
  }

  function postSalesReturnJournal(state, retDoc, actorName = '') {
    if (!retDoc) return { ok: false };
    const amt = round2(retDoc.totalReturnAmount);
    if (amt <= 0) return { ok: false };
    const creditAcc = retDoc.refundMode === 'CUT_AR'
      ? '1201'
      : resolveCashAccountCodeFromPayment('', '', retDoc.refundAccountCode || '1101');
    const lines = [
      { accountCode: '4102', debit: amt, credit: 0, note: `Retur penjualan ${retDoc.invoiceNo || ''}` },
      {
        accountCode: creditAcc,
        debit: 0,
        credit: amt,
        note: retDoc.refundMode === 'CUT_AR' ? `Potong piutang ${retDoc.customerName || ''}` : `Refund retur ${retDoc.returnNo || ''}`,
      },
    ];
    const totalCost = round2(retDoc.totalCost || 0);
    if (retDoc.restockItems !== false && totalCost > 0) {
      lines.push({ accountCode: '1301', debit: totalCost, credit: 0, note: `Stok kembali retur ${retDoc.returnNo || ''}` });
      lines.push({ accountCode: '5101', debit: 0, credit: totalCost, note: `Koreksi HPP retur ${retDoc.returnNo || ''}` });
    }
    return upsertSourceJournal(state, {
      date: toIsoDate(retDoc.date),
      sourceType: 'SALES_RETURN',
      sourceId: retDoc.id,
      sourceKey: `SRET:${retDoc.id}`,
      refNo: retDoc.returnNo || retDoc.invoiceNo || retDoc.id,
      memo: `Retur Penjualan ${retDoc.returnNo || ''} (${retDoc.invoiceNo || ''} • ${retDoc.customerName || 'Pelanggan'})`,
      createdBy: actorName || retDoc.createdBy || 'Admin',
      lines,
    });
  }

  function postPurchaseReturnJournal(state, retDoc, actorName = '') {
    if (!retDoc) return { ok: false };
    const amt = round2(retDoc.totalReturnAmount);
    if (amt <= 0) return { ok: false };
    const debitAcc = retDoc.settlementMode === 'CUT_AP'
      ? '2101'
      : resolveCashAccountCodeFromPayment('', '', retDoc.refundAccountCode || '1103');
    return upsertSourceJournal(state, {
      date: toIsoDate(retDoc.date),
      sourceType: 'PURCHASE_RETURN',
      sourceId: retDoc.id,
      sourceKey: `PRET:${retDoc.id}`,
      refNo: retDoc.returnNo || retDoc.transactionNo || retDoc.id,
      memo: `Retur Pembelian ${retDoc.returnNo || ''} (${retDoc.supplierName || 'Supplier'} • ${retDoc.transactionNo || ''})`,
      createdBy: actorName || retDoc.createdBy || 'Admin',
      lines: [
        {
          accountCode: debitAcc,
          debit: amt,
          credit: 0,
          note: retDoc.settlementMode === 'CUT_AP' ? `Potong hutang ${retDoc.supplierName || ''}` : `Refund supplier ${retDoc.supplierName || ''}`,
        },
        { accountCode: '1301', debit: 0, credit: amt, note: `Keluar stok retur pembelian ${retDoc.returnNo || ''}` },
      ],
    });
  }

  function postOpnameAdjustmentJournal(state, opnameRec, actorName = '') {
    if (!opnameRec) return { ok: false };
    const variance = round2(opnameRec.totalVarianceValue || 0);
    if (Math.abs(variance) < 0.01) return { ok: false };
    const absVal = Math.abs(variance);
    const lines = variance > 0
      ? [
          { accountCode: '1301', debit: absVal, credit: 0, note: 'Surplus stok opname' },
          { accountCode: '5102', debit: 0, credit: absVal, note: 'Selisih persediaan (surplus)' },
        ]
      : [
          { accountCode: '5102', debit: absVal, credit: 0, note: 'Selisih persediaan (susut)' },
          { accountCode: '1301', debit: 0, credit: absVal, note: 'Koreksi susut stok opname' },
        ];
    return upsertSourceJournal(state, {
      date: toIsoDate(opnameRec.date),
      sourceType: 'OPNAME',
      sourceId: opnameRec.id,
      sourceKey: `OPNAME:${opnameRec.id}`,
      refNo: opnameRec.id || 'OPNAME',
      memo: `Penyesuaian Stok Opname (${opnameRec.officer || 'Petugas'})`,
      createdBy: actorName || opnameRec.officer || 'Admin',
      lines,
    });
  }

  // ==================== REPORTING & LEDGER COMPUTATIONS ====================
  function filterJournals(state, { fromDate = '', toDate = '' } = {}) {
    const list = Array.isArray(state?.journalEntries) ? state.journalEntries : [];
    return list
      .filter((j) => {
        if (!j || !Array.isArray(j.lines)) return false;
        const d = toIsoDate(j.date);
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        return true;
      })
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  }

  function computeSignedDelta(normalSide, debit, credit) {
    return normalSide === 'CREDIT' ? round2(credit - debit) : round2(debit - credit);
  }

  function computeTrialBalance(state, { fromDate = '', toDate = '' } = {}) {
    const coaList = normalizeCoaList(state?.coa);
    const byCode = new Map();
    coaList.forEach((acc) => {
      byCode.set(acc.code, Object.assign({}, acc, {
        debit: 0,
        credit: 0,
        balance: 0,
      }));
    });

    const entries = filterJournals(state, { fromDate, toDate });
    entries.forEach((j) => {
      j.lines.forEach((ln) => {
        const code = String(ln.accountCode || '').trim();
        if (!byCode.has(code)) {
          byCode.set(code, {
            code,
            name: ln.accountName || code,
            type: 'EXPENSE',
            normalSide: 'DEBIT',
            subType: 'custom',
            isCashBank: false,
            isSystem: false,
            debit: 0,
            credit: 0,
            balance: 0,
          });
        }
        const row = byCode.get(code);
        row.debit = round2(row.debit + (Number(ln.debit) || 0));
        row.credit = round2(row.credit + (Number(ln.credit) || 0));
      });
    });

    const rows = [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
    let totalDebit = 0;
    let totalCredit = 0;
    rows.forEach((r) => {
      r.balance = computeSignedDelta(r.normalSide, r.debit, r.credit);
      totalDebit = round2(totalDebit + r.debit);
      totalCredit = round2(totalCredit + r.credit);
    });
    return {
      rows,
      byCode,
      totalDebit,
      totalCredit,
      isBalanced: Math.abs(totalDebit - totalCredit) <= 0.01,
      journalCount: entries.length,
    };
  }

  function computeAccountLedger(state, accountCode, { fromDate = '', toDate = '' } = {}) {
    const code = String(accountCode || '').trim().toUpperCase();
    const coaMap = getCoaMap(state);
    const acc = coaMap.get(code) || { code, name: code, type: 'ASSET', normalSide: 'DEBIT' };
    const allBefore = fromDate ? filterJournals(state, { toDate: '' }).filter((j) => toIsoDate(j.date) < fromDate) : [];
    let openingBalance = 0;
    allBefore.forEach((j) => {
      j.lines.forEach((ln) => {
        if (ln.accountCode === code) {
          openingBalance = round2(openingBalance + computeSignedDelta(acc.normalSide, ln.debit, ln.credit));
        }
      });
    });

    const entries = filterJournals(state, { fromDate, toDate });
    let running = openingBalance;
    let totalDebit = 0;
    let totalCredit = 0;
    const movements = [];

    entries.forEach((j) => {
      j.lines.forEach((ln) => {
        if (ln.accountCode !== code) return;
        const dr = round2(ln.debit);
        const cr = round2(ln.credit);
        totalDebit = round2(totalDebit + dr);
        totalCredit = round2(totalCredit + cr);
        running = round2(running + computeSignedDelta(acc.normalSide, dr, cr));
        movements.push({
          journalId: j.id,
          journalNo: j.journalNo,
          date: j.date,
          sourceType: j.sourceType,
          refNo: j.refNo,
          memo: ln.note || j.memo,
          debit: dr,
          credit: cr,
          runningBalance: running,
          createdBy: j.createdBy,
        });
      });
    });

    return {
      account: acc,
      openingBalance,
      totalDebit,
      totalCredit,
      endingBalance: running,
      movements,
    };
  }

  function computeIncomeStatement(state, { fromDate = '', toDate = '' } = {}) {
    const tb = computeTrialBalance(state, { fromDate, toDate });
    const salesRow = tb.byCode.get('4101') || { balance: 0 };
    const returnRow = tb.byCode.get('4102') || { balance: 0 }; // normal DEBIT (contra revenue)
    const otherRevRows = tb.rows.filter((r) => r.type === 'REVENUE' && r.code !== '4101' && r.code !== '4102');
    const otherRevenue = round2(otherRevRows.reduce((s, r) => s + r.balance, 0));

    const grossSales = round2(salesRow.balance);
    const salesReturns = round2(returnRow.balance);
    const netRevenue = round2(grossSales - salesReturns + otherRevenue);

    const cogsRows = tb.rows.filter((r) => r.type === 'COGS');
    const totalCogs = round2(cogsRows.reduce((s, r) => s + r.balance, 0));
    const grossProfit = round2(netRevenue - totalCogs);

    const expenseRows = tb.rows.filter((r) => r.type === 'EXPENSE' && (r.debit > 0 || r.credit > 0 || r.balance !== 0));
    const totalExpenses = round2(expenseRows.reduce((s, r) => s + r.balance, 0));
    const netProfit = round2(grossProfit - totalExpenses);

    return {
      grossSales,
      salesReturns,
      otherRevenue,
      netRevenue,
      cogsRows,
      totalCogs,
      grossProfit,
      expenseRows,
      totalExpenses,
      netProfit,
      journalCount: tb.journalCount,
    };
  }

  function computeBalanceSheet(state, { asOfDate = '' } = {}) {
    const tb = computeTrialBalance(state, { fromDate: '', toDate: asOfDate });
    const incomeToDate = computeIncomeStatement(state, { fromDate: '', toDate: asOfDate });

    const assetRows = tb.rows.filter((r) => r.type === 'ASSET');
    const liabilityRows = tb.rows.filter((r) => r.type === 'LIABILITY');
    const equityRows = tb.rows.filter((r) => r.type === 'EQUITY');

    const totalAssets = round2(assetRows.reduce((s, r) => s + r.balance, 0));
    const totalLiabilities = round2(liabilityRows.reduce((s, r) => s + r.balance, 0));
    const baseEquity = round2(equityRows.reduce((s, r) => s + r.balance, 0));
    const currentEarnings = incomeToDate.netProfit;
    const totalEquity = round2(baseEquity + currentEarnings);
    const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
    const diff = round2(totalAssets - totalLiabilitiesAndEquity);

    return {
      asOfDate: asOfDate || todayIso(),
      assetRows,
      liabilityRows,
      equityRows,
      totalAssets,
      totalLiabilities,
      baseEquity,
      currentEarnings,
      totalEquity,
      totalLiabilitiesAndEquity,
      diff,
      isBalanced: Math.abs(diff) <= 0.01,
    };
  }

  function computeCashBankBalances(state, { asOfDate = '' } = {}) {
    const tb = computeTrialBalance(state, { fromDate: '', toDate: asOfDate });
    const accounts = tb.rows.filter((r) => r.isCashBank || CASH_BANK_ACCOUNT_CODES.includes(r.code));
    const totalCashBank = round2(accounts.reduce((s, a) => s + a.balance, 0));
    return {
      accounts,
      totalCashBank,
      byCode: new Map(accounts.map((a) => [a.code, a])),
    };
  }

  function computeCashFlowStatement(state, { fromDate = '', toDate = '' } = {}) {
    const cashCodes = new Set(
      normalizeCoaList(state?.coa)
        .filter((a) => a.isCashBank || CASH_BANK_ACCOUNT_CODES.includes(a.code))
        .map((a) => a.code)
    );
    const allJournals = filterJournals(state, { fromDate: '', toDate: '' });

    let openingCash = 0;
    let operatingIn = 0;
    let operatingOut = 0;
    let financingIn = 0;
    let financingOut = 0;
    let transferVolume = 0;
    const breakdown = {
      salesAndArIn: 0,
      purchaseAndApOut: 0,
      expensesOut: 0,
      returnsNet: 0,
      otherOperatingNet: 0,
    };

    allJournals.forEach((j) => {
      const d = toIsoDate(j.date);
      let cashNet = 0;
      let cashDebit = 0;
      let cashCredit = 0;
      j.lines.forEach((ln) => {
        if (!cashCodes.has(ln.accountCode)) return;
        cashDebit = round2(cashDebit + (Number(ln.debit) || 0));
        cashCredit = round2(cashCredit + (Number(ln.credit) || 0));
        cashNet = round2(cashNet + (Number(ln.debit) || 0) - (Number(ln.credit) || 0));
      });
      if (cashDebit === 0 && cashCredit === 0) return;

      if (fromDate && d < fromDate) {
        openingCash = round2(openingCash + cashNet);
        return;
      }
      if (toDate && d > toDate) return;

      const src = String(j.sourceType || 'MANUAL').toUpperCase();
      if (src === 'FUND_TRANSFER') {
        transferVolume = round2(transferVolume + cashDebit);
        return;
      }
      if (src === 'OPENING') {
        if (cashNet >= 0) financingIn = round2(financingIn + cashNet);
        else financingOut = round2(financingOut + Math.abs(cashNet));
        return;
      }

      if (cashNet >= 0) operatingIn = round2(operatingIn + cashNet);
      else operatingOut = round2(operatingOut + Math.abs(cashNet));

      if (src === 'POS_SALE' || src === 'AR_PAYMENT' || src === 'POS_VOID') {
        breakdown.salesAndArIn = round2(breakdown.salesAndArIn + cashNet);
      } else if (src === 'PURCHASE' || src === 'AP_PAYMENT') {
        breakdown.purchaseAndApOut = round2(breakdown.purchaseAndApOut + Math.abs(cashNet));
      } else if (src === 'EXPENSE') {
        breakdown.expensesOut = round2(breakdown.expensesOut + Math.abs(cashNet));
      } else if (src === 'SALES_RETURN' || src === 'PURCHASE_RETURN') {
        breakdown.returnsNet = round2(breakdown.returnsNet + cashNet);
      } else {
        breakdown.otherOperatingNet = round2(breakdown.otherOperatingNet + cashNet);
      }
    });

    const netOperating = round2(operatingIn - operatingOut);
    const netFinancing = round2(financingIn - financingOut);
    const netChange = round2(netOperating + netFinancing);
    const endingCash = round2(openingCash + netChange);

    return {
      openingCash,
      operatingIn,
      operatingOut,
      netOperating,
      financingIn,
      financingOut,
      netFinancing,
      transferVolume,
      netChange,
      endingCash,
      breakdown,
    };
  }

  function syncLegacyOperationalJournals(state, actorName = 'Sistem') {
    if (!state || typeof state !== 'object') return 0;
    let added = 0;
    const hasKey = (k) => (state.journalEntries || []).some((j) => j && j.sourceKey === k);

    if (state.openingBalance && state.openingBalance.locked && !hasKey('OPENING:MAIN')) {
      const r = postOpeningBalanceJournal(state, state.openingBalance, actorName);
      if (r.ok) added++;
    }
    (state.transactions || []).forEach((tx) => {
      if (!tx || tx.status === 'VOID') return;
      if (!hasKey(`POS_SALE:${tx.id}`)) {
        const r = postPosSaleJournal(state, tx, tx.cashier || actorName);
        if (r.ok) added++;
      }
      (tx.settlementLogs || []).forEach((log) => {
        if (log && !hasKey(`AR_PAY:${log.id}`)) {
          const r = postArPaymentJournal(state, tx, log, log.recordedBy || actorName);
          if (r.ok) added++;
        }
      });
    });
    (state.purchases || []).forEach((pur) => {
      if (!pur) return;
      if (!hasKey(`PURCHASE:${pur.id}`)) {
        const r = postPurchaseJournal(state, pur, pur.createdBy || actorName);
        if (r.ok) added++;
      }
      (pur.paymentLogs || []).forEach((log) => {
        if (log && !hasKey(`AP_PAY:${log.id}`)) {
          const r = postApPaymentJournal(state, pur, log, log.recordedBy || actorName);
          if (r.ok) added++;
        }
      });
    });
    (state.expenses || []).forEach((ex) => {
      if (ex && !hasKey(`EXPENSE:${ex.id}`)) {
        const r = postExpenseJournal(state, ex, ex.createdBy || actorName);
        if (r.ok) added++;
      }
    });
    (state.fundTransfers || []).forEach((tr) => {
      if (tr && !hasKey(`TRANSFER:${tr.id}`)) {
        const r = postFundTransferJournal(state, tr, tr.createdBy || actorName);
        if (r.ok) added++;
      }
    });
    (state.salesReturns || []).forEach((sr) => {
      if (sr && !hasKey(`SRET:${sr.id}`)) {
        const r = postSalesReturnJournal(state, sr, sr.createdBy || actorName);
        if (r.ok) added++;
      }
    });
    (state.purchaseReturns || []).forEach((pr) => {
      if (pr && !hasKey(`PRET:${pr.id}`)) {
        const r = postPurchaseReturnJournal(state, pr, pr.createdBy || actorName);
        if (r.ok) added++;
      }
    });
    return added;
  }

  PetStock.Accounting = {
    DEFAULT_COA,
    CASH_BANK_ACCOUNT_CODES,
    normalizeCoaList,
    getCoaMap,
    getAccountName,
    resolveCashAccountCodeFromPayment,
    resolvePosReceiptAccountCode,
    resolveExpenseAccountCode,
    generateJournalNo,
    buildJournalEntry,
    upsertSourceJournal,
    removeSourceJournal,
    postOpeningBalanceJournal,
    postPosSaleJournal,
    postPosVoidJournal,
    postPurchaseJournal,
    postApPaymentJournal,
    postArPaymentJournal,
    postExpenseJournal,
    postFundTransferJournal,
    postSalesReturnJournal,
    postPurchaseReturnJournal,
    postOpnameAdjustmentJournal,
    computeTrialBalance,
    computeAccountLedger,
    computeIncomeStatement,
    computeBalanceSheet,
    computeCashBankBalances,
    computeCashFlowStatement,
    syncLegacyOperationalJournals,
  };
})(window);
