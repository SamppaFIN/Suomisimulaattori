/** Vaihtoehtohistorian testien yhteiset apurit. */
import assert from 'node:assert/strict';
import { SimulationEngine } from '../src/core/engine.js';
import { World } from '../src/core/world.js';
import { data } from './helpers.js';

/** Laskee todellisen historian ja ottaa tilannekuvan pyydetyistä alkuvuosista. */
export function realHistory(years) {
    const engine = new SimulationEngine(data);
    const start = new Map();
    while (engine.year < 2025) {
        if (engine.month === 0 && years.includes(engine.year)) start.set(engine.year, engine.snapshot());
        engine.tick();
    }
    const real = new Map(engine.history);

    /** Pelaa haaran vuoteen until. decide saa kortin ja tekee valinnan; oletus palauttaa vaihtoehdon indeksin. */
    const play = (from, pick, until = 2025) => {
        engine.restore(start.get(from));
        engine.history = new Map([...real].filter(([y]) => y < from));
        World.branch(engine);
        while (engine.year < until) {
            if (engine.world.pending && !engine.economy) engine.world.decide(engine, pick(engine.world.card(), engine));
            else if (engine.economy?.pending) engine.economy.decide(0);
            else {
                if (engine.economy?.lost) engine.economy.continueAfterLoss();
                engine.tick();
            }
        }
        return engine.world;
    };
    return { engine, real, start, play };
}

/**
 * Käy läpi kaikki tulokset, joihin annetuista alkuvuosista pääsee: joka vaihtoehto ja arvottavista
 * sekä onnistuminen että epäonnistuminen. Tarkistaa, että maailma pysyy joka haarassa järkevänä.
 * @param only korttien tunnisteet, jotka tämän ajon on nähtävä kokonaan
 * @param until vuosi, johon asti kukin kierros pelataan
 */
export function exploreAll(from, only, { rounds = 30, until = 2024 } = {}) {
    const { engine, real, play } = realHistory([from]);
    const { next } = Object.getPrototypeOf(engine.rng);
    const outcomes = new Map();
    for (const c of data.crossroads.kaanteet) {
        if (!only.includes(c.id)) continue;
        c.vaihtoehdot.forEach((o, k) => { for (const luck of o.onni ? [true, false] : [null]) outcomes.set(`${c.id}/${k}/${luck}`, 0); });
    }
    const missed = () => [...outcomes].filter(([, n]) => !n).map(([k]) => k);
    for (let round = 0; round < rounds && missed().length; round++) {
        const world = play(from, (card) => {
            // Ensin näkemättömät tulokset; jos kaikki on nähty, joka toinen kierros kulkee historian mukaan
            const list = card.vaihtoehdot.flatMap((o) => (o.onni === null ? [[o.indeksi, null]] : [[o.indeksi, true], [o.indeksi, false]]));
            const fresh = list.filter(([k, luck]) => outcomes.get(`${card.id}/${k}/${luck}`) === 0);
            const past = card.vaihtoehdot.find((o) => o.historia);
            const pool = fresh.length ? fresh : past && round % 2 ? [[past.indeksi, null]] : list;
            const [k, luck] = pool[(round * 7 + card.id.length) % pool.length];
            if (outcomes.has(`${card.id}/${k}/${luck}`)) outcomes.set(`${card.id}/${k}/${luck}`, 1);
            // Pakotetaan arpa: moottori palauttaa normaalin satunnaisuuden heti valinnan jälkeen
            if (luck !== null) engine.rng.next = () => { delete engine.rng.next; return luck ? 0 : 0.9999; };
            return k;
        }, until);
        assert.equal(engine.rng.next, next);
        for (const d of world.log) assert.ok(d.teksti, `${d.id}: tyhjä teksti`);
        for (const d of world.news) assert.ok(d.teksti && d.otsikko, `${d.vuosi}: tyhjä uutinen`);
        const path = `${from}: ${world.log.map((d) => `${d.id}=${d.valinta}${d.onnistui ?? ''}`).join(' > ')}`;
        const r = engine.history.get(until - 1);
        assert.ok(r.population > 3e6 && r.population < 9e6, `${r.population} ${path}`);
        const wealth = r.gdpIndex / real.get(until - 1).gdpIndex;
        assert.ok(wealth > 0.3 && wealth < 1.8, `${wealth} ${path}`);
        if (until > 2000) assert.equal(world.flags.valta, 'oma', path);
        assert.ok(engine.away.subarray(0, engine.count).every((v) => v === 0), `joku jäi matkalle: ${path}`);
    }
    assert.deepEqual(missed(), []);
}
