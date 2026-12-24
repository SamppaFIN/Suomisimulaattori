import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationEngine } from '../src/core/engine.js';
import { POLICIES } from '../src/core/economy.js';
import { data, runTo } from './helpers.js';

const engine = runTo(new SimulationEngine(data), 2025);
const start = engine.snapshot();

function play({ policy = {}, events = false, until = 2101, sandbox = true } = {}) {
    engine.restore(start);
    Object.assign(engine.economy.policy, policy);
    engine.economy.sandbox = sandbox;
    if (!events) engine.economy.nextDecision = engine.economy.nextShock = 9999;
    while (engine.year < until) {
        if (engine.economy.pending) engine.economy.decide(0);
        engine.tick();
    }
    return (y) => engine.history.get(y);
}

test('perusura on lähellä Tilastokeskuksen väestöennustetta 2024', () => {
    const at = play({ until: 2071 });
    assert.ok(Math.abs(at(2060).population / 6.34e6 - 1) < 0.03, `2060: ${at(2060).population}`);
    assert.ok(Math.abs(at(2039).dependency - 60) < 4, `2039: ${at(2039).dependency}`);
    assert.ok(Math.abs(at(2070).dependency - 72) < 8, `2070: ${at(2070).dependency}`);
});

test('talous lähtee vuoden 2024 tasolta', () => {
    const at = play({ until: 2026 });
    assert.ok(Math.abs(at(2025).debt - 85) < 5, `velka ${at(2025).debt}`);
    assert.ok(Math.abs(at(2025).spending - 57.6) < 2.5, `menot ${at(2025).spending}`);
});

test('päätökset vaikuttavat oikeaan suuntaan vuoteen 2045 mennessä', () => {
    const run = (policy) => ({ ...play({ policy, until: 2046 })(2045) });
    const base = run({});
    assert.ok(run({ vero: 46 }).debt < base.debt - 15, 'verot pienentävät velkaa');
    assert.ok(run({ elakeika: 68 }).debt < base.debt - 10, 'eläkeikä pienentää velkaa');
    assert.ok(run({ koulutus: 140 }).gdpIndex > base.gdpIndex, 'koulutus kasvattaa taloutta');
    assert.ok(run({ perhe: 200 }).tfr > base.tfr + 0.08, 'perhetuet nostavat syntyvyyttä');
    assert.ok(run({ muutto: 0 }).population < base.population - 500000, 'maahanmuutto kasvattaa väestöä');
    assert.ok(run({ alue: 100 }).centres < base.centres - 0.02, 'aluetuki hidastaa keskittymistä');
});

test('ääriasennot eivät hajota mallia', () => {
    for (const side of ['min', 'max']) {
        const at = play({ policy: Object.fromEntries(POLICIES.map((p) => [p.id, p[side]])), events: true });
        for (const y of [2030, 2060, 2100]) {
            for (const key of ['population', 'debt', 'gdpIndex', 'unemployment', 'approval', 'lifeExpectancy']) {
                assert.ok(Number.isFinite(at(y)[key]) && at(y)[key] >= 0, `${side} ${y} ${key}: ${at(y)[key]}`);
            }
            assert.ok(at(y).debt < 300 && at(y).gdpIndex > 0.4, `${side} ${y}`);
        }
    }
});

test('tilannekuva säilyttää tulevaisuuden päätökset', () => {
    play({ policy: { vero: 45, elakeika: 67 }, events: true, until: 2040 });
    const snap = engine.snapshot();
    const debt = engine.economy.debt;
    runTo(engine, 2045);
    engine.restore(snap);
    assert.equal(engine.year, 2040);
    assert.equal(engine.economy.policy.elakeika, 67);
    assert.equal(engine.economy.debt, debt);
});

test('päätöskortit ja yllätykset ovat ehjiä', () => {
    const known = new Set(['kasvu', 'menot', 'velka', 'tyollisyys', 'syntyvyys', 'muutto', 'alue', 'elinika', 'mieliala', 'kuolleisuus']);
    for (const d of data.decisions) {
        assert.equal(d.vaihtoehdot.length, 2, d.id);
        for (const v of d.vaihtoehdot) {
            assert.ok(v.nimi && v.seuraus, d.id);
            for (const k of Object.keys(v.vaikutus)) assert.ok(known.has(k), `${d.id}: ${k}`);
        }
    }
    for (const s of data.shocks) for (const k of Object.keys(s.vaikutus)) assert.ok(known.has(k), `${s.otsikko}: ${k}`);
});

test('vaalitappio painaa arvosanaa, myös kun peli jatkuu ilman vaaleja', () => {
    engine.restore(start);
    engine.economy.nextDecision = engine.economy.nextShock = 9999;
    engine.economy.policy.vero = 52;
    engine.economy.policy.elakeika = 72;
    while (!engine.economy.lost) engine.tick();
    const grade = () => engine.economy.grade(engine.history.get(engine.year - 1), engine.history.get(2024));
    assert.equal(engine.economy.lost.vuosi, 2027);
    assert.ok(grade().arvosana <= 6.5, `arvosana ${grade().arvosana}`);
    engine.economy.continueAfterLoss();
    while (engine.year < 2040) engine.tick();
    assert.equal(engine.economy.lost, null);
    assert.equal(grade().osat.at(-1).selite, '3 vuotta vallassa');
});
