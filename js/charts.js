(function (global) {
  'use strict';

  const PetStock = (global.PetStock = global.PetStock || {});

  function renderStatusDonut(container, counts) {
    const total =
      counts.CRITICAL + counts.REORDER + counts.OPTIMAL + counts.OVERSTOCK;

    if (total === 0) {
      container.innerHTML = '<div class="empty-state">Belum ada produk untuk ditampilkan.</div>';
      return;
    }

    const segments = [
      { key: 'CRITICAL', label: 'Kritis / Habis', count: counts.CRITICAL, color: '#dc2626' },
      { key: 'REORDER', label: 'Perlu Restok', count: counts.REORDER, color: '#d97706' },
      { key: 'OPTIMAL', label: 'Stok Aman', count: counts.OPTIMAL, color: '#059669' },
      { key: 'OVERSTOCK', label: 'Overstock', count: counts.OVERSTOCK, color: '#7c3aed' },
    ];

    const r = 62;
    const cx = 84;
    const cy = 84;
    const circumference = 2 * Math.PI * r;
    let offset = 0;

    const circles = segments
      .filter((s) => s.count > 0)
      .map((s) => {
        const len = (s.count / total) * circumference;
        const dashArray = `${len} ${circumference - len}`;
        const el = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="transparent" stroke="${s.color}" stroke-width="22" stroke-dasharray="${dashArray}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})" />`;
        offset += len;
        return el;
      })
      .join('');

    const legendHtml = segments
      .map((s) => {
        const pct = Math.round((s.count / total) * 100);
        return `
          <div class="legend-item">
            <div><span class="legend-dot" style="background:${s.color}"></span>${s.label}</div>
            <div><strong>${s.count}</strong> <span class="muted">(${pct}%)</span></div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="donut-wrap">
        <svg width="168" height="168" viewBox="0 0 168 168" aria-label="Grafik Status Stok">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="transparent" stroke="#f5ece3" stroke-width="22" />
          ${circles}
          <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="22" font-weight="800" fill="#231410">${total}</text>
          <text x="${cx}" y="${cy + 15}" text-anchor="middle" font-size="11" fill="#78594b">Total SKU</text>
        </svg>
        <div class="chart-legend">${legendHtml}</div>
      </div>
    `;
  }

  function renderCategoryBarChart(container, enrichedProducts) {
    if (!enrichedProducts.length) {
      container.innerHTML = '<div class="empty-state">Belum ada data kategori.</div>';
      return;
    }

    const byCat = {};
    enrichedProducts.forEach((p) => {
      const cat = p.category || 'Lainnya';
      if (!byCat[cat]) {
        byCat[cat] = { totalValue: 0, overstockValue: 0 };
      }
      byCat[cat].totalValue += p.metrics.stockValue;
      byCat[cat].overstockValue += p.metrics.overstockValue;
    });

    const rows = Object.entries(byCat)
      .map(([cat, val]) => ({ cat, ...val }))
      .sort((a, b) => b.totalValue - a.totalValue)
      .slice(0, 6);

    const maxVal = Math.max(1, ...rows.map((r) => r.totalValue));
    const { formatRupiah } = PetStock.Planner;

    const html = rows
      .map((r) => {
        const normalVal = Math.max(0, r.totalValue - r.overstockValue);
        const normalPct = (normalVal / maxVal) * 100;
        const overPct = (r.overstockValue / maxVal) * 100;
        return `
          <div>
            <div class="bar-row-label">
              <strong>${escapeHtml(r.cat)}</strong>
              <span>
                ${formatRupiah(r.totalValue)}
                ${r.overstockValue > 0 ? `<span class="muted" style="color:#7c3aed;">(Over: ${formatRupiah(r.overstockValue)})</span>` : ''}
              </span>
            </div>
            <div class="bar-track">
              <div class="bar-normal" style="width:${normalPct.toFixed(1)}%"></div>
              <div class="bar-overstock" style="width:${overPct.toFixed(1)}%"></div>
            </div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="bar-chart-list">
        ${html}
        <div class="muted" style="display:flex;gap:1rem;margin-top:0.25rem;">
          <span><span class="legend-dot" style="background:var(--primary)"></span>Stok Normal</span>
          <span><span class="legend-dot" style="background:var(--overstock)"></span>Modal Tertahan (Overstock)</span>
        </div>
      </div>
    `;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  PetStock.Charts = {
    renderStatusDonut,
    renderCategoryBarChart,
    escapeHtml,
  };
})(window);
