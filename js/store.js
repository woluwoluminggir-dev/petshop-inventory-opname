(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});
  const STORAGE_KEY = 'petstock_pro_db_v1';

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

  function getDefaultSettings() {
    return {
      storeName: 'WOLU WOLU PET STORE',
      storeAddress: 'Wolu Wolu Pet Store (@woluwolupetindo)',
      defaultOfficer: 'Budi Santoso',
      targetCoverDays: 14,
      safetyBufferDays: 3,
      overstockThresholdPct: 115,
      expiryWarningDays: 60,
    };
  }

  function createDemoProducts() {
    return [
      {
        id: 'p_01',
        sku: 'MK-RC-2KG',
        name: 'Royal Canin Kitten 2kg',
        category: 'Makanan Kucing',
        supplier: 'PT Petindo Makmur',
        unit: 'Pack',
        stock: 2,
        avgDailySales: 1.5,
        leadTimeDays: 3,
        safetyStock: '',
        targetCoverDays: '',
        costPrice: 245000,
        sellPrice: 295000,
        rack: 'Rak A-01',
        expiryDate: isoDateOffset(240),
        notes: 'Best seller dry food kitten',
      },
      {
        id: 'p_02',
        sku: 'MK-WH-POUCH',
        name: 'Whiskas Pouch Tuna 80g',
        category: 'Makanan Kucing',
        supplier: 'PT Mars Petcare Dist',
        unit: 'Pouch',
        stock: 0,
        avgDailySales: 12,
        leadTimeDays: 2,
        safetyStock: 24,
        targetCoverDays: 14,
        costPrice: 6200,
        sellPrice: 8500,
        rack: 'Rak A-02',
        expiryDate: isoDateOffset(190),
        notes: 'Habis terjual pagi ini',
      },
      {
        id: 'p_03',
        sku: 'MK-BLT-20KG',
        name: 'Bolt Cat Tuna Donat 20kg (Karung)',
        category: 'Makanan Kucing',
        supplier: 'CV Sahabat Ternak',
        unit: 'Karung',
        stock: 4,
        avgDailySales: 0.8,
        leadTimeDays: 3,
        safetyStock: 3,
        targetCoverDays: 14,
        costPrice: 365000,
        sellPrice: 430000,
        rack: 'Gudang B-01',
        expiryDate: isoDateOffset(160),
        notes: 'Untuk repack & pembelian karungan',
      },
      {
        id: 'p_04',
        sku: 'MK-PRO-15',
        name: 'Pro Plan Adult Salmon 1.5kg',
        category: 'Makanan Kucing',
        supplier: 'PT Petindo Makmur',
        unit: 'Pack',
        stock: 28,
        avgDailySales: 0.5,
        leadTimeDays: 3,
        safetyStock: 2,
        targetCoverDays: 14,
        costPrice: 185000,
        sellPrice: 225000,
        rack: 'Rak A-03',
        expiryDate: isoDateOffset(45),
        notes: 'Stok berlebih + mendekati expired, jangan restok!',
      },
      {
        id: 'p_05',
        sku: 'MA-PDG-3KG',
        name: 'Pedigree Adult Beef & Veg 3kg',
        category: 'Makanan Anjing',
        supplier: 'PT Mars Petcare Dist',
        unit: 'Pack',
        stock: 5,
        avgDailySales: 1.0,
        leadTimeDays: 2,
        safetyStock: '',
        targetCoverDays: '',
        costPrice: 135000,
        sellPrice: 168000,
        rack: 'Rak B-01',
        expiryDate: isoDateOffset(220),
        notes: '',
      },
      {
        id: 'p_06',
        sku: 'MA-RC-MINI',
        name: 'Royal Canin Mini Adult 2kg',
        category: 'Makanan Anjing',
        supplier: 'PT Petindo Makmur',
        unit: 'Pack',
        stock: 9,
        avgDailySales: 0.6,
        leadTimeDays: 3,
        safetyStock: '',
        targetCoverDays: '',
        costPrice: 230000,
        sellPrice: 278000,
        rack: 'Rak B-02',
        expiryDate: isoDateOffset(260),
        notes: '',
      },
      {
        id: 'p_07',
        sku: 'PS-TOF-7L',
        name: 'Tofu Cat Litter Lavender 7L',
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
        rack: 'Rak C-01',
        expiryDate: '',
        notes: 'Fast moving weekend',
      },
      {
        id: 'p_08',
        sku: 'PS-BEN-25L',
        name: 'Pasir Bentonite Gumpal Kopi 25L',
        category: 'Pasir & Kebersihan',
        supplier: 'UD Karya Anabul',
        unit: 'Karung',
        stock: 22,
        avgDailySales: 1.5,
        leadTimeDays: 2,
        safetyStock: '',
        targetCoverDays: 14,
        costPrice: 72000,
        sellPrice: 95000,
        rack: 'Gudang C-02',
        expiryDate: '',
        notes: '',
      },
      {
        id: 'p_09',
        sku: 'VT-NTR-GEL',
        name: 'Nutri-Plus Gel Vitamin 120g',
        category: 'Vitamin & Obat',
        supplier: 'PT Medika Satwa',
        unit: 'Tube',
        stock: 3,
        avgDailySales: 0.9,
        leadTimeDays: 4,
        safetyStock: 3,
        targetCoverDays: 20,
        costPrice: 98000,
        sellPrice: 129000,
        rack: 'Etalase Kasir',
        expiryDate: isoDateOffset(300),
        notes: 'Lead time agak lama (4 hari)',
      },
      {
        id: 'p_10',
        sku: 'VT-DRM-50ML',
        name: 'Obat Tetes Kutu Revolution Cat',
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
        rack: 'Etalase Kasir',
        expiryDate: isoDateOffset(25),
        notes: 'Mendekati expired, prioritaskan promo',
      },
      {
        id: 'p_11',
        sku: 'VT-FSH-OIL',
        name: 'Salmon Fish Oil Capsule (50s)',
        category: 'Vitamin & Obat',
        supplier: 'PT Medika Satwa',
        unit: 'Botol',
        stock: 35,
        avgDailySales: 0.4,
        leadTimeDays: 3,
        safetyStock: 2,
        targetCoverDays: 14,
        costPrice: 34000,
        sellPrice: 55000,
        rack: 'Rak D-01',
        expiryDate: isoDateOffset(180),
        notes: 'Overstock karena pembelian bulan lalu terlalu banyak',
      },
      {
        id: 'p_12',
        sku: 'GR-SHP-KT',
        name: 'Shampoo Anti Kutu & Jamur 250ml',
        category: 'Grooming & Shampoo',
        supplier: 'CV Grooming Nusantara',
        unit: 'Botol',
        stock: 10,
        avgDailySales: 0.7,
        leadTimeDays: 2,
        safetyStock: '',
        targetCoverDays: 14,
        costPrice: 28000,
        sellPrice: 45000,
        rack: 'Rak D-02',
        expiryDate: isoDateOffset(365),
        notes: '',
      },
      {
        id: 'p_13',
        sku: 'GR-PRFM-LV',
        name: 'Parfum Bulu Anabul Lavender 100ml',
        category: 'Grooming & Shampoo',
        supplier: 'CV Grooming Nusantara',
        unit: 'Botol',
        stock: 19,
        avgDailySales: 0.2,
        leadTimeDays: 2,
        safetyStock: 1,
        targetCoverDays: 14,
        costPrice: 22000,
        sellPrice: 38000,
        rack: 'Rak D-03',
        expiryDate: '',
        notes: 'Slow moving, tahan > 3 bulan',
      },
      {
        id: 'p_14',
        sku: 'AK-KND-60',
        name: 'Kandang Lipat Besi Size L (60cm)',
        category: 'Aksesoris & Kandang',
        supplier: 'UD Karya Anabul',
        unit: 'Pcs',
        stock: 2,
        avgDailySales: 0.4,
        leadTimeDays: 3,
        safetyStock: 2,
        targetCoverDays: 14,
        costPrice: 145000,
        sellPrice: 210000,
        rack: 'Area Display',
        expiryDate: '',
        notes: '',
      },
      {
        id: 'p_15',
        sku: 'AK-LTR-BX',
        name: 'Litter Box Bak Pasir + Sekop',
        category: 'Aksesoris & Kandang',
        supplier: 'UD Karya Anabul',
        unit: 'Pcs',
        stock: 8,
        avgDailySales: 0.5,
        leadTimeDays: 2,
        safetyStock: '',
        targetCoverDays: 14,
        costPrice: 32000,
        sellPrice: 55000,
        rack: 'Rak E-01',
        expiryDate: '',
        notes: '',
      },
      {
        id: 'p_16',
        sku: 'SN-CHU-TNA',
        name: 'Ciao Churu Snack Kucing Tuna (4x14g)',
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
        rack: 'Etalase Kasir',
        expiryDate: isoDateOffset(140),
        notes: 'Sering dibeli impulsif di kasir',
      },
    ];
  }

  function createDemoSuppliers() {
    return [
      {
        id: 'sup_01',
        name: 'PT Petindo Makmur',
        phone: '0811-2233-4455',
        leadTimeDays: 3,
        address: 'Jakarta Barat',
        notes: 'Distributor resmi Royal Canin, Pro Plan, & Ciao Churu',
      },
      {
        id: 'sup_02',
        name: 'PT Mars Petcare Dist',
        phone: '0812-9988-7766',
        leadTimeDays: 2,
        address: 'Bekasi',
        notes: 'Distributor Whiskas & Pedigree',
      },
      {
        id: 'sup_03',
        name: 'CV Sahabat Ternak',
        phone: '0813-4567-8910',
        leadTimeDays: 3,
        address: 'Tangerang',
        notes: 'Pakan karungan & repack',
      },
      {
        id: 'sup_04',
        name: 'UD Karya Anabul',
        phone: '0815-7766-5544',
        leadTimeDays: 2,
        address: 'Depok',
        notes: 'Pasir kucing, litter box, & kandang besi',
      },
      {
        id: 'sup_05',
        name: 'PT Medika Satwa',
        phone: '0817-3344-5566',
        leadTimeDays: 4,
        address: 'Jakarta Selatan',
        notes: 'Vitamin, obat kutu, & suplemen hewan',
      },
      {
        id: 'sup_06',
        name: 'CV Grooming Nusantara',
        phone: '0818-6655-4433',
        leadTimeDays: 2,
        address: 'Bandung',
        notes: 'Shampoo, parfum bulu, & perlengkapan grooming',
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
        phone: '',
        leadTimeDays: Math.max(0, Number(p.leadTimeDays) || 2),
        address: '',
        notes: '',
      });
    });
    return list;
  }

  function createInitialState() {
    const products = createDemoProducts();
    return {
      settings: getDefaultSettings(),
      suppliers: createDemoSuppliers(),
      products,
      opnameDraft: {
        date: todayIso(),
        officer: 'Budi Santoso',
        note: 'Stok Opname Mingguan',
        items: {
          p_01: { physicalQty: 2, reason: '' },
          p_02: { physicalQty: 0, reason: '' },
          p_07: { physicalQty: 10, reason: '1 pack sobek di gudang' },
        },
      },
      opnameHistory: [
        {
          id: 'op_demo_1',
          date: isoDateOffset(-7),
          officer: 'Budi Santoso',
          note: 'Stok Opname Rutin Minggu Lalu',
          totalSkus: 16,
          matchedCount: 14,
          diffCount: 2,
          totalVarianceQty: -2,
          totalVarianceValue: -76000,
          totalSystemValue: 17520000,
          totalPhysicalValue: 17444000,
          stockUpdated: true,
          items: [
            {
              sku: 'PS-TOF-7L',
              name: 'Tofu Cat Litter Lavender 7L',
              unit: 'Pack',
              systemQty: 14,
              physicalQty: 13,
              diffQty: -1,
              diffValue: -38000,
              reason: 'Kemasan bocor saat bongkar muat',
            },
            {
              sku: 'PS-TOF-7L-2',
              name: 'Tofu Cat Litter Matcha 7L',
              unit: 'Pack',
              systemQty: 10,
              physicalQty: 9,
              diffQty: -1,
              diffValue: -38000,
              reason: 'Selisih kasir',
            },
          ],
        },
      ],
      purchaseOrders: [
        {
          id: 'po_demo_1',
          poNumber: 'PO-' + todayIso().replace(/-/g, '') + '-01',
          createdAt: isoDateOffset(-1),
          supplier: 'PT Mars Petcare Dist',
          status: 'PENDING',
          totalCost: 248000,
          items: [
            {
              productId: 'p_02',
              sku: 'MK-WH-POUCH',
              name: 'Whiskas Pouch Tuna 80g',
              unit: 'Pouch',
              qty: 40,
              costPrice: 6200,
            },
          ],
        },
      ],
      movements: [
        {
          id: 'mv_1',
          timestamp: new Date(Date.now() - 3600 * 1000 * 3).toISOString(),
          type: 'SALE',
          productId: 'p_02',
          productName: 'Whiskas Pouch Tuna 80g',
          delta: -10,
          afterStock: 0,
          note: 'Penjualan pagi',
        },
        {
          id: 'mv_2',
          timestamp: new Date(Date.now() - 3600 * 1000 * 24).toISOString(),
          type: 'PO_CREATE',
          productId: 'p_02',
          productName: 'Whiskas Pouch Tuna 80g',
          delta: 0,
          afterStock: 0,
          note: 'Dibuat PO 40 Pouch ke PT Mars Petcare Dist',
        },
      ],
    };
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const init = createInitialState();
        saveState(init);
        return init;
      }
      const parsed = JSON.parse(raw);
      const settings = Object.assign(getDefaultSettings(), parsed.settings || {});
      if (settings.storeName === 'Paw & Care Petshop') {
        settings.storeName = 'WOLU WOLU PET STORE';
      }
      const products = Array.isArray(parsed.products) ? parsed.products : [];
      const suppliers = Array.isArray(parsed.suppliers)
        ? parsed.suppliers
        : deriveSuppliersFromProducts(products);
      return {
        settings,
        suppliers,
        products,
        opnameDraft: parsed.opnameDraft || {
          date: todayIso(),
          officer: parsed.settings?.defaultOfficer || '',
          note: '',
          items: {},
        },
        opnameHistory: Array.isArray(parsed.opnameHistory) ? parsed.opnameHistory : [],
        purchaseOrders: Array.isArray(parsed.purchaseOrders) ? parsed.purchaseOrders : [],
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
      };
    } catch (err) {
      console.error('Gagal membaca localStorage, memuat data default:', err);
      return createInitialState();
    }
  }

  function saveState(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Gagal menyimpan state:', err);
    }
  }

  PetStock.Store = {
    STORAGE_KEY,
    uid,
    todayIso,
    getDefaultSettings,
    createDemoSuppliers,
    createInitialState,
    loadState,
    saveState,
  };
})(window);
