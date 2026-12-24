import test from 'node:test';
import assert from 'node:assert/strict';
import { PER_DOT, SimulationEngine } from '../src/core/engine.js';
import { frontAt, stamp, strengthAt } from '../src/core/war.js';
import { data, near, readJson } from './helpers.js';

const engine = new SimulationEngine(data);
const war = (id) => data.wars.find((w) => w.id === id);
const seen = {};
while (engine.year < 1950) {
    engine.tick();
    if (engine.year < 1914 && engine.year > 1809) continue;
    const away = {};
    for (const w of data.wars) if (engine.awayCount[w.index + 1]) away[w.id] = engine.awayCount[w.index + 1] * PER_DOT;
    seen[`${engine.year}-${engine.month}`] = away; // tilanne edellisen kuukauden lopussa
}

test('sotakuolleet osuvat lähteiden lukuihin', () => {
    const dead = (id) => engine.fallenBy[war(id).index + 1] * PER_DOT;
    assert.ok(near(dead('talvisota'), 26000, 0.01), `${dead('talvisota')}`);
    assert.ok(near(dead('jatkosota'), 61000, 0.01), `${dead('jatkosota')}`);
    assert.ok(near(dead('lapinsota'), 1000, 0.1), `${dead('lapinsota')}`);
    assert.ok(near(dead('sisallissota') + dead('vankileirit'), 32000, 0.01));
    assert.equal(engine.history.get(1940).fallen, 20000);
});

test('rintamalle lähdetään ja sieltä palataan', () => {
    assert.ok(seen['1940-1'].talvisota > 280000);
    assert.ok(near(seen['1941-8'].jatkosota, 470000, 0.1), `${seen['1941-8'].jatkosota}`);
    assert.ok(seen['1944-10'].sotalapset > 45000);
    assert.ok(near(seen['1944-11'].lapin_evakot, 100000, 0.03));
    assert.deepEqual(seen['1935-0'], {});
    assert.deepEqual(seen['1948-0'], {});
    for (let i = 0; i < engine.count; i++) assert.equal(engine.away[i], 0);
});

test('rintamalinjat liikkuvat ja sotilaat ovat niiden vieressä', () => {
    const lane = (id, time) => frontAt(war(id), stamp(time))[1];
    // Kannaksen rintama vetäytyy länteen helmi–maaliskuussa 1940 ja uudelleen kesällä 1944
    assert.ok(lane('talvisota', '1940-03')[3][0] < lane('talvisota', '1939-12')[3][0]);
    assert.ok(lane('jatkosota', '1944-07')[3][0] < lane('jatkosota', '1944-05')[3][0] - 50);

    const e = new SimulationEngine(data);
    while (e.year < 1942) e.tick();
    const key = war('jatkosota').index + 1;
    const points = frontAt(war('jatkosota'), stamp('1941-12')).flat();
    let far = 0;
    for (let i = 0; i < e.count; i++) {
        if (e.away[i] === key && !points.some(([x, y]) => Math.hypot(x - e.x[i], y - e.y[i]) < 110)) far++;
    }
    assert.ok(far < e.awayCount[key] * 0.02, `${far} kaukana rintamasta`);
});

test('sotatiedosto on ehjä', async () => {
    const raw = await readJson('wars');
    assert.equal(new Set(raw.sodat.map((s) => s.id)).size, raw.sodat.length);
    for (const w of data.wars) {
        assert.ok(w.nimi && w.from < w.to, w.id);
        for (const t of w.losses.keys()) assert.ok(t >= w.from && t < w.to, `${w.id}: tappioita sodan ulkopuolella ${t}`);
        const shape = (lines) => lines.map((l) => l.length).join();
        for (const [, lines] of w.front) assert.equal(shape(lines), shape(w.front[0][1]), w.id);
        if (w.laji === 'sota') assert.ok(w.front.length && strengthAt(w, w.from) > 0 && w.tempo.length, w.id);
        if (w.laji === 'siirto' || w.laji === 'tyomaa') assert.ok(w.targets.length, w.id);
    }
});
