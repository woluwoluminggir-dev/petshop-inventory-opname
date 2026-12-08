# PetStock Pro — Aplikasi Stok Opname & Inventory Planner Toko / Petshop

Aplikasi web offline-ready untuk mencatat **Stok Opname** toko/petshop dan merencanakan **Belanja Restok (Inventory Planner)** agar tidak terjadi **kekurangan stok (stockout)** maupun **kelebihan stok (overstock)**.

## Fitur Utama

1. **Dashboard Kesehatan Stok**
   - Ringkasan nilai aset stok, SKU kritis/perlu restok, estimasi budget belanja, dan modal tertahan akibat overstock.
   - Grafik distribusi status stok dan nilai modal tertahan per kategori.
   - Daftar prioritas belanja dan peringatan overstock / mendekati kedaluwarsa (expired).

2. **Stok Opname & Laporan Resmi**
   - Input **Stok Fisik** cepat dengan tombol `− / +` atau ketik langsung.
   - Otomatis menghitung **Selisih Qty** dan **Selisih Nilai (Rp)** serta catatan alasan selisih.
   - Finalisasi laporan opname ke arsip riwayat dengan opsi sinkronisasi otomatis ke stok sistem.
   - **Cetak Laporan A4** (lengkap kolom tanda tangan) dan **Export CSV** kompatibel dengan Excel.

3. **Inventory Planner (Anti Overstock & Stockout)**
   - Menghitung otomatis **Safety Stock**, **Reorder Point (ROP)**, dan **Batas Max Stok**:
     - `Safety Stock = Rata-rata Jual/Hari × Safety Buffer (hari)` (atau isi manual per produk)
     - `ROP = (Rata-rata Jual/Hari × Lead Time Supplier) + Safety Stock`
     - `Max Stok = (Rata-rata Jual/Hari × Target Hari Cover) + Safety Stock`
     - `Saran Beli = Max Stok − (Stok Saat Ini + PO Dalam Pengiriman)`
   - Memperhitungkan **PO Dalam Pengiriman** agar tidak terjadi double-order.
   - Peringatan khusus **Overstock** (tahan belanja) dan **Mendekati Expired** (cegah stok menumpuk sebelum kedaluwarsa).
   - Pengelompokan daftar belanja per **Supplier**, salin **Format Pesanan WhatsApp**, dan catat **Purchase Order (PO)** hingga barang diterima.

4. **Master Produk, Log Mutasi & Backup JSON**
   - Tambah/edit/hapus produk dengan simulasi ROP & Max Stok secara langsung.
   - Pencatatan barang keluar cepat (penjualan, rusak, expired, pemakaian internal).
   - Backup & restore seluruh database toko ke file `.json`.

## Cara Menjalankan

1. **Cara Termudah (Tanpa Server):**
   Buka file `index.html` langsung di browser (Chrome / Safari / Edge).

2. **Via Server Lokal (macOS):**
   Jalankan `start.command` (klik dua kali di Finder) atau lewat terminal:
   ```bash
   ruby server.rb
   ```
   Lalu buka `http://127.0.0.1:8090` di browser.
