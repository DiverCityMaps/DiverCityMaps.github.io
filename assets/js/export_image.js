// Export of the current map view (network, routes, O/D markers) as a PNG,
// with a footer reporting |NSR|, S(NSR) and the DiverCity score.
// The pure helpers at the top have no DOM access (tested in Node).

// Result of the last route computation, set by finishComputation().
let lastRouteResult = null;

// PRD level for a score, relative to k (same thresholds as the info box).
function prdLevel(prdScore, k) {
    const labels = ['Very Low', 'Low', 'Medium', 'High', 'Very High'];
    const colors = ['#dc2626', '#ea580c', '#6b7280', '#16a34a', '#2563eb'];
    const idx = [0.40, 0.55, 0.70, 0.82].findIndex(t => prdScore < t * k);
    const i = idx === -1 ? 4 : idx;
    return { label: labels[i], color: colors[i] };
}

// File-name-safe slug ("Rome, Italy" -> "rome_italy").
function fileSlug(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'network';
}

// Local date and time for file names ("2026-11-30_143205"), so two exports
// never share a name.
function fileStamp(d) {
    const z = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}

// Footer texts. r: lastRouteResult plus origin/destination [lat, lng],
// distanceKm, city and date (YYYY-MM-DD).
function buildExportSummary(r) {
    const level = prdLevel(r.diverCity, r.k);
    const metrics = [
        `|NSR| ${r.numNSP}`,
        `S(NSR) ${r.spatialSpread.toFixed(2)}`,
        `${r.distanceKm.toFixed(1)} km`
    ];
    if (r.fastestTimeMin !== undefined) metrics.push(`${r.fastestTimeMin} min fastest`);
    const params = [`k=${r.k}`, `p=${r.p}`, `ε=${r.epsilon}`];
    if (r.attractorSpeedMultiplier !== 1) params.push(`attractor speed ×${r.attractorSpeedMultiplier}`);
    const ll = c => `${c[0].toFixed(5)}, ${c[1].toFixed(5)}`;
    return {
        title: 'DiverCity (Potential Route Diversification)',
        score: `${r.diverCity.toFixed(2)} (${level.label})`,
        color: level.color,
        city: r.city || '',
        metrics: metrics.join('  ·  '),
        meta: `O ${ll(r.origin)}  →  D ${ll(r.destination)}  ·  ${params.join(', ')}  ·  ${r.date}`,
        credits: 'Road network © OpenStreetMap contributors (ODbL)  ·  DiverCity Maps'
    };
}

// ── Browser part ────────────────────────────────────────────

// Images and canvases rendered by Leaflet inside the map, in paint order
// (pane z-index, then document order).
function collectMapLayers(container) {
    const els = Array.from(container.querySelectorAll('.leaflet-map-pane img, .leaflet-map-pane canvas'));
    const paneZ = el => {
        const pane = el.parentElement && el.parentElement.closest('.leaflet-pane');
        return pane && pane !== container ? (parseInt(getComputedStyle(pane).zIndex, 10) || 0) : 0;
    };
    return els.map((el, i) => ({ el, i, z: paneZ(el) }))
              .sort((a, b) => a.z - b.z || a.i - b.i)
              .map(o => o.el);
}

// Opacity of an element including its ancestors up to the map container.
function effectiveOpacity(el, container) {
    let o = 1;
    for (let n = el; n && n !== container; n = n.parentElement) {
        const s = getComputedStyle(n);
        if (s.display === 'none' || s.visibility === 'hidden') return 0;
        o *= parseFloat(s.opacity);
    }
    return o;
}

function drawExportFooter(ctx, W, y0, H, s, sum) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, y0, W, H);
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(0, y0, W, Math.max(1, s));

    const pad = 16 * s;
    const font = (size, weight) => `${weight || 400} ${size * s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.textBaseline = 'alphabetic';

    // Row 1: title and score, city on the right
    ctx.textAlign = 'left';
    ctx.font = font(13, 600);
    ctx.fillStyle = '#374151';
    ctx.fillText(sum.title, pad, y0 + 26 * s);
    const tw = ctx.measureText(sum.title).width;
    ctx.font = font(18, 700);
    ctx.fillStyle = sum.color;
    ctx.fillText(sum.score, pad + tw + 10 * s, y0 + 27 * s);
    if (sum.city) {
        ctx.textAlign = 'right';
        ctx.font = font(13, 600);
        ctx.fillStyle = '#374151';
        ctx.fillText(sum.city, W - pad, y0 + 26 * s);
    }

    // Row 2: metrics
    ctx.textAlign = 'left';
    ctx.font = font(13, 500);
    ctx.fillStyle = '#111827';
    ctx.fillText(sum.metrics, pad, y0 + 50 * s);

    // Legend on the right of row 2
    const legend = [['#1e3a8a', 'Near-shortest'], ['#ef4444', 'Non-near-shortest'], ['#f0b842', 'Attractor']];
    ctx.font = font(11, 400);
    let x = W - pad;
    for (let i = legend.length - 1; i >= 0; i--) {
        const [color, label] = legend[i];
        const lw = ctx.measureText(label).width;
        x -= lw;
        ctx.fillStyle = '#4b5563';
        ctx.fillText(label, x, y0 + 50 * s);
        x -= 6 * s + 18 * s;
        ctx.fillStyle = color;
        ctx.fillRect(x, y0 + 45 * s, 18 * s, 3 * s);
        x -= 14 * s;
    }

    // Rows 3-4: origin/destination, parameters, date, credits
    ctx.font = font(11, 400);
    ctx.fillStyle = '#6b7280';
    ctx.fillText(sum.meta, pad, y0 + 70 * s);
    ctx.fillText(sum.credits, pad, y0 + 87 * s);
}

// Canvas with the current map view and the metrics footer.
function renderExportCanvas(date) {
    const container = map.getContainer();
    const box = container.getBoundingClientRect();
    const s = window.devicePixelRatio || 1;
    const W = Math.round(box.width * s);
    const mapH = Math.round(box.height * s);
    const footerH = Math.round(100 * s);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = mapH + footerH;
    const ctx = canvas.getContext('2d');

    // Map background, then every Leaflet image/canvas where it is on screen
    ctx.fillStyle = getComputedStyle(container).backgroundColor || '#f0f0ec';
    ctx.fillRect(0, 0, W, mapH);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, mapH);
    ctx.clip();
    for (const el of collectMapLayers(container)) {
        if (el.tagName === 'IMG' && !(el.complete && el.naturalWidth)) continue;
        const alpha = effectiveOpacity(el, container);
        if (alpha <= 0) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        ctx.globalAlpha = alpha;
        ctx.drawImage(el, (r.left - box.left) * s, (r.top - box.top) * s, r.width * s, r.height * s);
    }
    ctx.globalAlpha = 1;

    // O/D markers (DOM icons, redrawn as in highlightNodes)
    nodeMarkers.forEach((m, i) => {
        const pt = map.latLngToContainerPoint(m.getLatLng());
        const x = pt.x * s, y = pt.y * s;
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = 5 * s;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x, y, 10 * s, 0, 2 * Math.PI); ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = i === 0 ? 'green' : 'red';
        ctx.beginPath(); ctx.arc(x, y, 8 * s, 0, 2 * Math.PI); ctx.fill();
    });
    ctx.restore();

    const o = nodes[selectedNodes[0]], d = nodes[selectedNodes[1]];
    const sum = buildExportSummary(Object.assign({}, lastRouteResult, {
        origin: [o[1], o[0]],
        destination: [d[1], d[0]],
        distanceKm: haversineDistance(o[1], o[0], d[1], d[0]),
        city: currentCity,
        date
    }));
    drawExportFooter(ctx, W, mapH, footerH, s, sum);
    return canvas;
}

function exportMapImage() {
    if (!lastRouteResult || selectedNodes.length < 2) { showToast('⚠ Compute a route first'); return; }
    if (map._animatingZoom) { showToast('⚠ Wait for the map to settle'); return; }

    const stamp = fileStamp(new Date());
    const canvas = renderExportCanvas(stamp.slice(0, 10));

    // toBlob throws a SecurityError if a layer without CORS tainted the canvas
    new Promise((resolve, reject) =>
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('empty image')), 'image/png')
    ).then(blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `divercity_${fileSlug(currentCity)}_${stamp}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        showToast('🖼 Image exported');
    }).catch(err => {
        console.error('[Export] Failed:', err);
        showToast(err && err.name === 'SecurityError'
            ? '⚠ Export failed: a map layer is blocked by the browser'
            : '⚠ Export failed: check console');
    });
}
