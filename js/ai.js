(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});

  const CHAT_TO_CART_SYSTEM_PROMPT =
    'Anda adalah asisten kasir pintar untuk toko pakan kucing dan petshop WOLU WOLU POS. Ubah pesan pesanan pelanggan WhatsApp menjadi daftar item belanja berformat JSON valid HANYA berdasarkan KATALOG PRODUK TOKO yang diberikan. ATURAN: 1. Jangan mengarang ID atau nama produk di luar katalog. 2. Perhatikan satuan: \'2 kilo\' untuk kemasan Repack 1kg diubah menjadi qty: 2. \'Curah 500 gr\' diubah menjadi qty: 0.5 pada produk curah. Bedakan tegas antara Karung 20kg dan Repack 1kg. 3. Pahami singkatan petshop: \'wf\' = wet food, \'df\' = dry food, \'rc\' = Royal Canin. 4. Set confidence \'high\' jika merek, rasa, dan ukuran jelas. Set \'low\' jika stok habis atau pesanan ambigu (misal hanya menulis \'pasir 1\' tanpa aroma), lalu isi alternative_product_ids dengan produk pengganti yang mirip. 5. Output wajib JSON murni dengan struktur: {customer_note, items: [{raw_text, product_id, product_name, qty, confidence, alternative_product_ids, reason}]}.';

  const PRICELIST_OCR_SYSTEM_PROMPT =
    'Anda adalah asisten AI Pembanding Harga Distributor (AI Price Comparator) untuk WOLU WOLU POS. Ekstrak daftar harga beli dari foto nota, brosur PDF, atau teks daftar harga WhatsApp distributor. Cocokkan ke KATALOG PRODUK TOKO jika sesuai. Hitung promo bonus (misal "Beli 10 karung gratis 1" => bonus_buy_qty: 10, bonus_free_qty: 1). Output wajib JSON murni dengan struktur: {supplier_name, items: [{raw_name, matched_product_id, matched_product_name, buy_price, min_order_qty, bonus_rule, bonus_buy_qty, bonus_free_qty, notes}]}.';

  const SMART_RESTOCK_SYSTEM_PROMPT =
    'Anda adalah asisten Perencana Kulakan (Smart Restock Assistant) untuk WOLU WOLU POS. Berdasarkan data produk (stok, ROP, Max Stok, Klasifikasi ABC, expired) dan daftar harga efektif distributor setelah promo bonus, rekomendasikan prioritas kulakan paling hemat dalam JSON: {summary, recommendations: [{product_id, product_name, recommended_qty, best_supplier, effective_unit_price, estimated_cost, priority_reason}]}.';

  function buildCompactCatalog(products) {
    return (products || []).map((p) => ({
      id: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      brand: p.brand,
      category: p.category,
      unit: p.unit,
      stock: p.stock,
      sellPrice: p.sellPrice,
      isRepack: p.isRepack,
      keywords: p.keywordsAi || '',
    }));
  }

  function stripJsonFence(text) {
    const cleaned = String(text || '').trim();
    const match = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    return match ? match[1].trim() : cleaned;
  }

  async function callGemini({ apiKey, model, systemPrompt, parts }) {
    const mdl = model || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`Gemini API HTTP ${res.status}: ${errTxt.slice(0, 180)}`);
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!rawText) {
      throw new Error('Respons Gemini API kosong.');
    }
    return JSON.parse(stripJsonFence(rawText));
  }

  // ==================== OFFLINE FALLBACK: CHAT-TO-CART ====================
  function expandPetshopAbbreviations(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/\bwf\b/g, 'wet food')
      .replace(/\bdf\b/g, 'dry food')
      .replace(/\brc\b/g, 'royal canin')
      .replace(/\bblt\b/g, 'bolt')
      .replace(/\bwh\b/g, 'whiskas')
      .replace(/\brpk\b/g, 'repack')
      .replace(/\bsak\b/g, 'karung');
  }

  function extractQtyFromLine(lineLower) {
    // Cek gramasi seperti "500 gr", "500g", "250 gr", "750 gr"
    const gramMatch = lineLower.match(/(\d+(?:[.,]\d+)?)\s*(?:gr|gram|g)\b/);
    if (gramMatch && /curah|kg|kilo|timbang/.test(lineLower)) {
      return Math.round((parseFloat(gramMatch[1].replace(',', '.')) / 1000) * 1000) / 1000;
    }
    if (/setengah\s*(?:kg|kilo)/.test(lineLower)) return 0.5;
    if (/seperempat\s*(?:kg|kilo)/.test(lineLower)) return 0.25;

    // Cek angka di awal atau diikuti satuan ("2 kilo", "1.5 kg", "3 pcs", "2 bks")
    const unitQtyMatch = lineLower.match(/(\d+(?:[.,]\d+)?)\s*(?:kg|kilo|bks|bungkus|pcs|pouch|pack|sak|karung|dus|botol|tube)\b/);
    if (unitQtyMatch) {
      return parseFloat(unitQtyMatch[1].replace(',', '.')) || 1;
    }

    const leadQty = lineLower.match(/^\s*[-*•]?\s*(\d+(?:[.,]\d+)?)\s+(?![0-9])/);
    if (leadQty) {
      return parseFloat(leadQty[1].replace(',', '.')) || 1;
    }

    const trailQty = lineLower.match(/\bx\s*(\d+(?:[.,]\d+)?)\b|\b(\d+(?:[.,]\d+)?)\s*$/);
    if (trailQty) {
      const val = trailQty[1] || trailQty[2];
      if (val && parseFloat(val) <= 100) return parseFloat(val.replace(',', '.')) || 1;
    }

    return 1;
  }

  function offlineParseWhatsAppOrder(rawMessage, products) {
    const lines = String(rawMessage || '')
      .split(/\r?\n|,|;/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2);

    const items = [];

    lines.forEach((rawLine) => {
      // Abaikan sapaan murni
      if (/^(halo|hai|assalam|permisi|kak|min|bang|mas|mbak|tolong|pesan|order|mau|beli)\s*$/i.test(rawLine)) {
        return;
      }

      const expanded = expandPetshopAbbreviations(rawLine);
      const qty = extractQtyFromLine(expanded);
      const tokens = expanded
        .replace(/[^a-z0-9.\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !/^(mau|beli|pesan|order|tolong|yang|dan|pcs|bks|kg|kilo|gr|gram|pack|pouch)$/.test(t));

      if (!tokens.length) return;

      const scored = (products || [])
        .map((p) => {
          const hay = `${p.name} ${p.brand || ''} ${p.category || ''} ${p.keywordsAi || ''} ${p.sku}`.toLowerCase();
          let score = 0;
          tokens.forEach((tok) => {
            if (hay.includes(tok)) {
              score += tok.length >= 4 ? 3 : 2;
            }
          });
          // Bedakan tegas Karung 20kg vs Repack 1kg vs Curah
          if (/20\s*kg|karung/.test(expanded) && /20\s*kg|karung/.test(p.name.toLowerCase())) score += 5;
          if (/repack|1\s*kg|kilo|bks|ecer/.test(expanded) && /repack|1kg/.test(p.name.toLowerCase())) score += 4;
          if (/curah|timbang|500\s*gr|0\.5/.test(expanded) && /curah/.test(p.name.toLowerCase())) score += 5;
          if (/wet food/.test(expanded) && /wet food/.test((p.category || '').toLowerCase())) score += 2;
          if (/dry food/.test(expanded) && /dry food/.test((p.category || '').toLowerCase())) score += 2;
          return { product: p, score };
        })
        .filter((x) => x.score >= 2)
        .sort((a, b) => b.score - a.score);

      if (!scored.length) {
        items.push({
          raw_text: rawLine,
          product_id: '',
          product_name: '(Tidak ditemukan di katalog)',
          qty,
          confidence: 'low',
          alternative_product_ids: (products || []).slice(0, 3).map((p) => p.id),
          reason: 'Kata kunci tidak cocok dengan katalog aktif',
        });
        return;
      }

      const top = scored[0];
      const closeCompetitors = scored.filter((x) => x.score >= top.score - 1 && x.product.id !== top.product.id);
      const isAmbiguous = closeCompetitors.length > 0 && tokens.length <= 2;
      const outOfStock = (Number(top.product.stock) || 0) < qty;

      let confidence = 'high';
      let reason = 'Cocok akurat dengan katalog & stok tersedia';
      if (outOfStock) {
        confidence = 'low';
        reason = `Stok ${top.product.name} tidak cukup (sisa ${top.product.stock} ${top.product.unit})`;
      } else if (isAmbiguous) {
        confidence = 'low';
        reason = 'Pesanan masih ambigu (varian/aroma/kemasan mirip tersedia)';
      }

      items.push({
        raw_text: rawLine,
        product_id: top.product.id,
        product_name: top.product.name,
        qty,
        confidence,
        alternative_product_ids: scored.slice(1, 4).map((x) => x.product.id),
        reason,
      });
    });

    return {
      customer_note: items.length ? 'Parsed otomatis dari chat WhatsApp' : 'Tidak ada item terdeteksi',
      items,
      engine: 'offline',
    };
  }

  async function parseWhatsAppOrder(rawMessage, products, settings) {
    const apiKey = (settings?.geminiApiKey || '').trim();
    if (!apiKey) {
      return offlineParseWhatsAppOrder(rawMessage, products);
    }

    const catalog = buildCompactCatalog(products);
    const userPrompt =
      `KATALOG PRODUK TOKO:\n${JSON.stringify(catalog)}\n\n` +
      `PESAN WHATSAPP PELANGGAN:\n${rawMessage}`;

    try {
      const parsed = await callGemini({
        apiKey,
        model: settings?.geminiModel || 'gemini-2.5-flash',
        systemPrompt: CHAT_TO_CART_SYSTEM_PROMPT,
        parts: [{ text: userPrompt }],
      });
      return Object.assign({ customer_note: '', items: [], engine: 'gemini' }, parsed);
    } catch (err) {
      const fallback = offlineParseWhatsAppOrder(rawMessage, products);
      fallback.customer_note = `Fallback offline (${err.message})`;
      return fallback;
    }
  }

  // ==================== AI PRICE COMPARATOR (OCR / TEXT) ====================
  function offlineParsePricelistText(rawText, products) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    let supplierName = '';
    const items = [];
    const { parseBonusRule } = PetStock.Planner;

    lines.forEach((line) => {
      if (/^(?:supplier|agen|distributor)\s*[:\-]/i.test(line)) {
        supplierName = line.replace(/^(?:supplier|agen|distributor)\s*[:\-]\s*/i, '').trim();
        return;
      }

      const priceMatch = line.match(/(?:rp\.?\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?\s*(?:rb|k|jt))/i);
      if (!priceMatch) return;

      let rawPrice = priceMatch[1].toLowerCase().trim();
      let buyPrice = 0;
      if (/rb|k$/.test(rawPrice)) {
        buyPrice = Math.round(parseFloat(rawPrice.replace(/[^0-9.,]/g, '').replace(',', '.')) * 1000);
      } else if (/jt$/.test(rawPrice)) {
        buyPrice = Math.round(parseFloat(rawPrice.replace(/[^0-9.,]/g, '').replace(',', '.')) * 1000000);
      } else {
        buyPrice = parseInt(rawPrice.replace(/[.,]/g, ''), 10) || 0;
      }

      const bonus = parseBonusRule(line);
      const bonusRuleMatch = line.match(/(?:beli\s*\d+\s*(?:karung|sak|dus|pcs|box)?\s*gratis\s*\d+|\d+\s*\+\s*\d+)/i);
      const moqMatch = line.match(/(?:min(?:imal)?|moq)\s*(\d+)/i);

      const expanded = expandPetshopAbbreviations(line);
      const tokens = expanded
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !/^\d+$/.test(t) && !/^(rp|beli|gratis|min|moq|rb)$/.test(t));

      let bestProd = null;
      let bestScore = 0;
      (products || []).forEach((p) => {
        const hay = `${p.name} ${p.brand || ''} ${p.sku} ${p.keywordsAi || ''}`.toLowerCase();
        let score = 0;
        tokens.forEach((t) => {
          if (hay.includes(t)) score += t.length >= 4 ? 3 : 2;
        });
        if (score > bestScore) {
          bestScore = score;
          bestProd = p;
        }
      });

      items.push({
        raw_name: line.slice(0, 70),
        matched_product_id: bestScore >= 3 && bestProd ? bestProd.id : '',
        matched_product_name: bestScore >= 3 && bestProd ? bestProd.name : '',
        buy_price: buyPrice,
        min_order_qty: moqMatch ? parseInt(moqMatch[1], 10) : bonus.buyQty > 1 ? bonus.buyQty : 1,
        bonus_rule: bonusRuleMatch ? bonusRuleMatch[0] : bonus.freeQty > 0 ? `Beli ${bonus.buyQty} gratis ${bonus.freeQty}` : 'Tanpa bonus',
        bonus_buy_qty: bonus.buyQty,
        bonus_free_qty: bonus.freeQty,
        notes: 'Diekstrak dari teks daftar harga',
      });
    });

    return { supplier_name: supplierName, items, engine: 'offline' };
  }

  async function parsePricelistWithAi({ rawText, fileBase64, mimeType, products, settings }) {
    const apiKey = (settings?.geminiApiKey || '').trim();
    if (!apiKey) {
      if (fileBase64) {
        throw new Error('Upload gambar/PDF membutuhkan Google Gemini API Key di menu Pengaturan (atau tempel teks pricelist WhatsApp untuk mode offline).');
      }
      return offlineParsePricelistText(rawText, products);
    }

    const catalog = buildCompactCatalog(products);
    const parts = [
      {
        text:
          `KATALOG PRODUK TOKO:\n${JSON.stringify(catalog)}\n\n` +
          (rawText ? `TEKS PRICELIST / CATATAN:\n${rawText}` : 'Ekstrak seluruh daftar harga produk dari dokumen/foto lampiran.'),
      },
    ];

    if (fileBase64 && mimeType) {
      parts.push({
        inlineData: {
          mimeType,
          data: fileBase64,
        },
      });
    }

    const parsed = await callGemini({
      apiKey,
      model: settings?.geminiModel || 'gemini-2.5-flash',
      systemPrompt: PRICELIST_OCR_SYSTEM_PROMPT,
      parts,
    });
    return Object.assign({ supplier_name: '', items: [], engine: 'gemini' }, parsed);
  }

  // ==================== CODE 128B BARCODE SVG GENERATOR (OPEN LABEL STYLE) ====================
  const CODE128_PATTERNS = [
    '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
    '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
    '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
    '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
    '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
    '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
    '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
    '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
    '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
    '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
    '114131','311141','411131','211412','211214','211232','2331112'
  ];

  function renderCode128Svg(textValue, height = 44) {
    const clean = String(textValue || '000000')
      .replace(/[^\x20-\x7e]/g, '')
      .slice(0, 32) || '000000';

    const codes = [104]; // Start Code B
    let checksum = 104;
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i) - 32;
      codes.push(code);
      checksum += code * (i + 1);
    }
    codes.push(checksum % 103);
    codes.push(106); // Stop

    const modules = codes.map((c) => CODE128_PATTERNS[c] || CODE128_PATTERNS[0]).join('');
    let x = 8;
    const rects = [];
    for (let i = 0; i < modules.length; i++) {
      const w = parseInt(modules[i], 10) * 1.6;
      if (i % 2 === 0) {
        rects.push(`<rect x="${x.toFixed(1)}" y="2" width="${w.toFixed(1)}" height="${height}" fill="#111"/>`);
      }
      x += w;
    }
    const totalW = Math.ceil(x + 8);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${height + 16}" width="100%" height="${height + 16}" aria-label="Barcode ${PetStock.Charts.escapeHtml(clean)}">
      <rect width="${totalW}" height="${height + 16}" fill="#fff"/>
      ${rects.join('')}
      <text x="${totalW / 2}" y="${height + 13}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="700" fill="#111">${PetStock.Charts.escapeHtml(clean)}</text>
    </svg>`;
  }

  PetStock.AI = {
    CHAT_TO_CART_SYSTEM_PROMPT,
    PRICELIST_OCR_SYSTEM_PROMPT,
    SMART_RESTOCK_SYSTEM_PROMPT,
    parseWhatsAppOrder,
    parsePricelistWithAi,
    renderCode128Svg,
  };
})(window);
