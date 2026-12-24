import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationEngine, PER_DOT } from '../src/core/engine.js';
import { project } from '../src/core/settlement.js';
import { data, near, runTo } from './helpers.js';

const engine = new SimulationEngine(data);
const snapshots = {};
while (engine.year < 2025) {
    if (engine.month === 0 && [1939, 1941, 1943, 1950].includes(engine.year)) snapshots[engine.year] = engine.snapshot();
    engine.tick();
}
const at = (y) => engine.history.get(y);
const cededPopulation = (year, area = 'karjala') => {
    const s = snapshots[year];
    let n = 0;
    for (const p of s.agents.place) if (engine.settlement.territoryOf(engine.settlement.places[p]) === area) n++;
    return n * PER_DOT;
};

test('karttaprojektio vastaa ETRS-TM35FINiä (pyproj)', () => {
    const [x, y] = project(60.17, 24.94); // pyproj: E 385700.4, N 6672126.7
    assert.ok(Math.abs(x - 345.7) < 0.1, `x ${x}`);
    assert.ok(Math.abs(y - 1137.86) < 0.1, `y ${y}`);
});

test('väkiluku seuraa tilastoa joka vuosi', () => {
    for (let y = 1800; y <= 2024; y++) {
        const target = data.series.vakiluku.at(y) * 1000;
        assert.ok(near(at(y).population, target, 0.012), `${y}: ${at(y).population} / ${target}`);
    }
});

test('käännekohdat näkyvät: nälkävuosi 1868 ja suuret ikäluokat 1947', () => {
    assert.ok(near(at(1868).deaths, 137720, 0.06), `1868: ${at(1868).deaths}`);
    assert.ok(near(at(1947).births, 108168, 0.03), `1947: ${at(1947).births}`);
    assert.ok(near(at(1918).deaths, 95102, 0.08), `1918: ${at(1918).deaths}`);
});

test('vuoden 2024 ikärakenne syntyy mallista eikä ole karannut', () => {
    const r = at(2024);
    assert.ok(Math.abs(r.shares[0] - 0.147) < 0.02, `0–14: ${r.shares[0]}`);
    assert.ok(Math.abs(r.shares[2] - 0.234) < 0.02, `65+: ${r.shares[2]}`);
    assert.ok(Math.abs(r.averageAge - 44) < 1.5, `keski-ikä: ${r.averageAge}`);
    assert.ok(Math.abs(r.lifeExpectancy - 81.8) < 1.5, `elinajanodote: ${r.lifeExpectancy}`);
    assert.ok(Math.abs(r.tfr - 1.25) < 0.12, `hedelmällisyys: ${r.tfr}`);
});

test('elinkeinorakenne seuraa tilastoa', () => {
    for (const y of [1880, 1920, 1950, 1970, 2000, 2024]) {
        assert.ok(Math.abs(at(y).sectors[0] * 100 - data.series.alkutuotanto.at(y)) < 3, `${y}: ${at(y).sectors[0]}`);
    }
});

test('Karjala: asuttu 1939, tyhjä 1941, osin palattu 1943, tyhjä 1950', () => {
    assert.ok(cededPopulation(1939) > 380000, `${cededPopulation(1939)}`);
    assert.equal(cededPopulation(1941), 0);
    assert.ok(near(cededPopulation(1943), 280000, 0.12), `${cededPopulation(1943)}`);
    assert.equal(cededPopulation(1950), 0);
    // Petsamo pysyi Suomessa talvisodan yli ja luovutettiin 1944
    assert.ok(cededPopulation(1943, 'petsamo') > 3000);
    assert.equal(cededPopulation(1950, 'petsamo'), 0);
});

test('ihmiset asuvat maalla eivätkä järvissä', () => {
    let wet = 0;
    for (let i = 0; i < engine.count; i++) if (!engine.settlement.onLand(engine.x[i], engine.y[i])) wet++;
    assert.ok(wet / engine.count < 0.01, `${wet}`);
});

test('sama siemen antaa saman historian, ja tilannekuvasta voi jatkaa', () => {
    const a = runTo(new SimulationEngine(data), 1830);
    const snap = a.snapshot();
    runTo(a, 1840);
    const b = new SimulationEngine(data);
    b.restore(snap);
    runTo(b, 1840);
    assert.equal(a.count, b.count);
    assert.deepEqual(a.history.get(1839).pyramid, b.history.get(1839).pyramid);
    assert.deepEqual(a.x.slice(0, a.count), b.x.slice(0, b.count));
});
