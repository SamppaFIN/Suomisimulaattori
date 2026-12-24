import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/core/world.js';
import { stamp } from '../src/core/war.js';
import { data, near } from './helpers.js';
import { realHistory } from './branching.js';

const { engine, real, start, play } = realHistory([1800, 1867, 1914, 1939, 1944, 1990]);
const cards = data.crossroads.kaanteet;
const historical = (card) => (card.vaihtoehdot.find((o) => o.historia) || card.vaihtoehdot[0]).indeksi;
const choose = (wanted) => (card) => wanted[card.id] ?? historical(card);

test('historialliset valinnat toistavat historian', () => {
    for (const [from, tolerance] of [[1800, 0.06], [1914, 0.04], [1944, 0.02], [1990, 0.015]]) {
        const world = play(from, historical);
        const mine = engine.history.get(2024);
        assert.ok(near(mine.population, real.get(2024).population, tolerance), `${from}: ${mine.population}`);
        assert.ok(near(mine.gdpIndex, 1, 0.001), `${from}: ${mine.gdpIndex}`);
        assert.ok(near(mine.debt, real.get(2024).debt, 0.01), `${from}: ${mine.debt}`);
        assert.ok(world.log.every((d) => d.historia), from);
        assert.equal(engine.settlement.hold.karjala, 0);
    }
});

test('vuodesta 1800 pelaten kaikki historian käännekohdat tulevat vastaan', () => {
    const world = play(1800, historical);
    const missed = cards.filter((c) => c.vaihtoehdot.some((o) => o.historia) && !world.log.some((d) => d.id === c.id)).map((c) => c.id);
    assert.deepEqual(missed, []);
});

test('viljan osto 1867 pelastaa ihmisiä', () => {
    play(1867, choose({ nalka: 1 }), 1872);
    const deaths = (h) => [1866, 1867, 1868].reduce((s, y) => s + h.get(y).deaths, 0);
    assert.ok(deaths(engine.history) < deaths(real) - 40000, `${deaths(engine.history)} / ${deaths(real)}`);
    assert.ok(engine.history.get(1871).population > real.get(1871).population + 40000);
});

test('rauha 1941 säästää, Karjala pysyy, jos raja pitää', () => {
    for (let seed = 1; ; seed++) {
        engine.restore(start.get(1939));
        engine.history = new Map(real);
        engine.rng.state = seed * 7919;
        const world = World.branch(engine);
        while (!world.pending) engine.tick();
        const result = world.decide(engine, 1);
        if (!result.onnistui) { assert.ok(seed < 40); continue; }
        while (!world.pending) engine.tick();
        assert.equal(world.pending, 'kauttakulku');
        assert.equal(engine.year, 1941);
        assert.equal([...engine.history.values()].filter((r) => r.year >= 1939 && r.year < 1941).reduce((s, r) => s + r.fallen, 0), 0);
        assert.equal(engine.settlement.hold.karjala, 1);
        break;
    }
});

test('oma historia jatkuu tulevaisuuteen omalta lähtötasoltaan', () => {
    play(1914, choose({ kaartit: 1 }), 2060); // punaiset voittavat
    const r = engine.history.get(2025);
    assert.ok(r.gdpIndex < 0.8 && r.gdpIndex > 0.3, `${r.gdpIndex}`);
    assert.ok(near(r.gdpIndex, engine.history.get(2024).gdpIndex, 0.06));
    assert.ok(near(engine.economy.spendingShare, 57.6, 0.25), `${engine.economy.spendingShare}`);
    const { arvosana } = engine.economy.grade(engine.history.get(2059), engine.history.get(2024));
    assert.ok(arvosana >= 4 && arvosana <= 10);
});

test('sota on käynnissä jo ennen käännekohtaa, ja joukot siirtyvät suoraan seuraavaan', () => {
    engine.restore(start.get(1800));
    engine.history = new Map(real);
    const world = World.branch(engine);
    while (!world.pending) engine.tick();
    assert.equal(world.pending, 'viapori');
    const [war, short] = ['suomensota', 'suomensota_lyhyt'].map((id) => data.wars.find((w) => w.id === id).index + 1);
    assert.ok(engine.awayCount[war] > 80);
    engine.rng.next = () => { delete engine.rng.next; return 0; }; // linnoitus kestää
    world.decide(engine, 1);
    const soldiers = new Set([...engine.away.subarray(0, engine.count)].flatMap((k, i) => (k === war ? [engine.id[i]] : [])));
    engine.tick();
    assert.equal(engine.awayCount[war], 0);
    let same = 0;
    for (let i = 0; i < engine.count; i++) if (engine.away[i] === short && soldiers.has(engine.id[i])) same++;
    assert.ok(same > soldiers.size * 0.9, `${same} / ${soldiers.size}`);
});

test('tilannekuva säilyttää haaran ja sen arpaonnen', () => {
    engine.restore(start.get(1939));
    engine.history = new Map(real);
    World.branch(engine);
    while (!engine.world.pending) engine.tick();
    engine.world.decide(engine, 1);
    const shot = engine.snapshot();
    const run = () => {
        while (engine.stamp < stamp('1941-06')) engine.tick();
        return [engine.count, engine.world.log.at(-1).onnistui, engine.world.news.length, engine.x[1000]];
    };
    const first = run();
    engine.restore(shot);
    assert.deepEqual(run(), first);
});

test('käännekohdat ja viittaukset ovat ehjiä', () => {
    const wars = new Set(data.wars.map((w) => w.id));
    const places = new Set(data.places.kaupungit.map((p) => p.nimi));
    const keys = new Set(['kasvu', 'taso', 'kuolevuus', 'syntyvyys', 'lahto', 'muutto', 'tyottomyys', 'velka', 'varustus', 'jako', 'tasoita', 'paino', 'sodat', 'lopeta', 'tila', 'alueet', 'paketti', 'poista']);
    const check = (id, v = {}) => {
        for (const k of Object.keys(v)) assert.ok(keys.has(k), `${id}: tuntematon vaikutus ${k}`);
        for (const w of v.sodat || []) assert.ok(wars.has(w.id || w), `${id}: ${w.id || w}`);
        for (const w of Object.keys(v.lopeta || {})) assert.ok(wars.has(w), `${id}: ${w}`);
        for (const p of Object.keys(v.paino || {})) assert.ok(places.has(p), `${id}: ${p}`);
        for (const s of v.tasoita || []) assert.ok(['kuolevuus', 'syntyvyys', 'bkt', 'tyottomyys', 'velka'].includes(s.sarja) && s.alku < s.loppu, id);
        for (const k of ['kasvu', 'kuolevuus', 'syntyvyys', 'lahto', 'muutto', 'tyottomyys']) if (v[k]) assert.equal(v[k].length, 2, `${id}: ${k}`);
        if (v.paketti) assert.ok(data.crossroads.paketit[v.paketti], id);
    };
    assert.equal(new Set(cards.map((c) => c.id)).size, cards.length);
    for (const c of cards) {
        assert.ok(c.otsikko && c.teksti && c.vaihtoehdot.length >= 2 && c.vaihtoehdot.length <= 3, c.id);
        assert.ok(c.vaihtoehdot.filter((o) => o.historia).length <= 1, c.id);
        if (c.paikka) assert.ok(places.has(c.paikka), c.paikka);
        for (const o of c.vaihtoehdot) {
            assert.ok(o.nimi && o.seuraus, c.id);
            assert.equal(Boolean(o.onni), Boolean(o.onnistuu && o.epaonnistuu), `${c.id}: ${o.nimi}`);
            for (const outcome of o.onni ? [o.onnistuu, o.epaonnistuu] : [o]) {
                check(c.id, outcome.vaikutus);
                if (!o.historia) assert.ok(outcome.teksti, `${c.id}: ${o.nimi}`);
                for (const later of outcome.ajastus || []) {
                    assert.ok(stamp(later.aika) >= stamp(c.aika), c.id);
                    check(c.id, later.vaikutus);
                }
            }
        }
    }
    for (const e of data.crossroads.tapahtumat) check(e.otsikko, e.vaikutus);
});
