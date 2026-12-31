// Standalone tests for the pure helpers of the PNG export (no browser, no framework).
// Run: node tests/test_export_image.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/export_image.js'), 'utf8'), ctx, { filename: 'export_image.js' });
const plain = o => JSON.parse(JSON.stringify(o));   // move across realms

const result = {
    numNSP: 4, spatialSpread: 0.5876, diverCity: 2.3504, fastestTimeMin: 23,
    k: 5, p: 0.1, epsilon: 0.3, attractorSpeedMultiplier: 1,
    origin: [41.890210123, 12.492310987], destination: [41.902240456, 12.45390321],
    distanceKm: 3.456, city: 'Rome, Italy', date: '2026-11-30'
};

const tests = [
    ['prdLevel thresholds scale with k (k=5)', () => {
        const lv = x => ctx.prdLevel(x, 5).label;
        assert.strictEqual(lv(0), 'Very Low');
        assert.strictEqual(lv(1.99), 'Very Low');
        assert.strictEqual(lv(2.0), 'Low');        // 0.40 * 5
        assert.strictEqual(lv(2.75), 'Medium');    // 0.55 * 5
        assert.strictEqual(lv(3.5), 'High');       // 0.70 * 5
        assert.strictEqual(lv(4.1), 'Very High');  // 0.82 * 5
        assert.strictEqual(lv(5), 'Very High');
    }],
    ['prdLevel with another k', () => {
        assert.strictEqual(ctx.prdLevel(3.9, 10).label, 'Very Low');
        assert.strictEqual(ctx.prdLevel(8.2, 10).label, 'Very High');
        assert.strictEqual(ctx.prdLevel(8.2, 10).color, '#2563eb');
    }],
    ['fileSlug', () => {
        assert.strictEqual(ctx.fileSlug('Rome, Italy'), 'rome_italy');
        assert.strictEqual(ctx.fileSlug('  São Paulo!! '), 's_o_paulo');
        assert.strictEqual(ctx.fileSlug(''), 'network');
        assert.strictEqual(ctx.fileSlug(undefined), 'network');
    }],
    ['fileStamp uses local date and time, zero-padded', () => {
        assert.strictEqual(ctx.fileStamp(new Date(2026, 0, 5, 9, 3, 7)), '2026-01-05_090307');
        assert.strictEqual(ctx.fileStamp(new Date(2026, 10, 30, 14, 32, 5)), '2026-11-30_143205');
    }],
    ['summary texts', () => {
        const s = plain(ctx.buildExportSummary(result));
        assert.strictEqual(s.score, '2.35 (Low)');
        assert.strictEqual(s.color, '#ea580c');
        assert.strictEqual(s.city, 'Rome, Italy');
        assert.strictEqual(s.metrics, '|NSR| 4  ·  S(NSR) 0.59  ·  3.5 km  ·  23 min fastest');
        assert.strictEqual(s.meta, 'O 41.89021, 12.49231  →  D 41.90224, 12.45390  ·  k=5, p=0.1, ε=0.3  ·  2026-11-30');
        assert.ok(s.credits.includes('OpenStreetMap contributors'));
    }],
    ['summary: no fastest time, major corridor multiplier shown when not 1', () => {
        const s = plain(ctx.buildExportSummary(Object.assign({}, result, { fastestTimeMin: undefined, attractorSpeedMultiplier: 0.8 })));
        assert.ok(!s.metrics.includes('fastest'));
        assert.ok(s.meta.includes('major corridor speed ×0.8'));
    }],
    ['summary: zero routes', () => {
        const s = plain(ctx.buildExportSummary(Object.assign({}, result, { numNSP: 0, spatialSpread: 0, diverCity: 0 })));
        assert.strictEqual(s.score, '0.00 (Very Low)');
        assert.ok(s.metrics.startsWith('|NSR| 0  ·  S(NSR) 0.00'));
    }]
];

let failed = 0;
for (const [name, fn] of tests) {
    try { fn(); console.log('ok  ', name); }
    catch (e) { failed++; console.log('FAIL', name, '\n     ', e.message); }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
