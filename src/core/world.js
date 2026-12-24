/**
 * Vaihtoehtohistoria: Pelaa toisin -moodin maailma.
 *
 * Todellisesta historiasta on mitattu joka vuodelle syntyvyys, kuolevuus ja muuttoliike
 * (engine.baseline). Täällä ne ovat lähtötaso, jota pelaajan valinnat muokkaavat, ja väestö
 * kehittyy siitä omia teitään. Jos kaikki valinnat ovat historiallisia, tulos on lähes sama kuin
 * oikeasti. Vaihtoehtojen seuraukset ovat keksittyjä, eivät tutkimustietoa.
 */
import { MAX_AGE } from './demography.js';
import { Series } from './series.js';
import { stamp } from './war.js';
import { holds, textOf } from './conditions.js';

const AGES = MAX_AGE + 1;
const LAST_YEAR = 2024;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Valtion painopiste: hidas, pysyvä suunta. Vaikutus on täysi, kun varanto on 1. */
export const FOCUSES = [
    { id: 'tasapaino', nimi: 'Tasapaino', selite: 'Kuten historiassa.' },
    { id: 'terveys', nimi: 'Terveys', selite: 'Kuolevuus laskee, kasvu hidastuu vähän.', nopeus: 0.09, kuolevuus: -9, kasvu: -0.05 },
    { id: 'koulu', nimi: 'Koulut', selite: 'Kasvu nopeutuu vasta vuosikymmenten päästä.', nopeus: 0.05, kasvu: 0.16, jako: -4 },
    { id: 'teollisuus', nimi: 'Teollisuus', selite: 'Kasvu nopeutuu heti, kuolevuus ja eripura nousevat.', nopeus: 0.18, kasvu: 0.1, kuolevuus: 2, jako: 8 },
    { id: 'puolustus', nimi: 'Puolustus', selite: 'Puolustuskyky paranee, kasvu hidastuu.', nopeus: 0.2, varustus: 18, kasvu: -0.12 },
];

export class World {
    constructor(data, baseline) {
        this.data = data;
        this.baseline = baseline;
        const base = data.crossroads.perustaso;
        data.crossroads.sarjat ??= { varustus: new Series(base.varustus), jako: new Series(base.jako) };
    }

    /** Haarautuu todellisesta historiasta moottorin nykyhetkeen (vuoden alku). */
    static branch(engine) {
        const w = new World(engine.data, engine.baseline);
        Object.assign(w, {
            start: engine.year, year: engine.year,
            flags: { valta: 'ruotsi' }, effects: [], smooth: [], wars: {}, queue: [],
            level: 1, debtDelta: 0, varustus: 0, jako: 0,
            focus: 'tasapaino', stock: Object.fromEntries(FOCUSES.map((f) => [f.id, 0])),
            pending: null, log: [], news: [],
        });
        // Historian omat valinnat tähän asti
        const now = engine.stamp;
        for (const card of w.data.crossroads.kaanteet) {
            if (stamp(card.aika) >= now || !holds(card.ehto, w.get)) continue;
            const option = card.vaihtoehdot.find((o) => o.historia);
            if (!option) continue;
            w.recall(option.vaikutus);
            for (const later of option.ajastus || []) {
                if (stamp(later.aika) < now) w.recall(later.vaikutus);
                else w.queue.push({ t: stamp(later.aika), ...later });
            }
        }
        engine.world = w;
        w.check(engine);
        engine.planYear();
        return w;
    }

    /** Menneen valinnan jäljet: tila ja käynnissä olevat sodat. Alueet ovat jo moottorin tilassa. */
    recall(effects) {
        Object.assign(this.flags, effects.tila);
        this.addWars(effects.sodat);
    }

    static deserialize(data, baseline, json) {
        return Object.assign(new World(data, baseline), structuredClone(json));
    }

    serialize() {
        const { data, baseline, get, warList, ...rest } = this;
        return structuredClone(rest);
    }

    /** Lipun tai mittarin arvo ehtoja varten. */
    get = (key) => (key === 'varustus' || key === 'jako' ? this.meter(key) : this.flags[key]);

    meter(key, year = this.year) {
        const focus = FOCUSES.reduce((sum, f) => sum + (f[key] || 0) * this.stock[f.id], 0);
        return clamp(this.data.crossroads.sarjat[key].at(year) + this[key] + focus, 0, 100);
    }

    effect(key, year = this.year) {
        let sum = 0;
        for (const e of this.effects) if (e.key === key && year >= e.from && year < e.to) sum += e.value;
        for (const f of FOCUSES) sum += (f[key] || 0) * this.stock[f.id];
        return sum;
    }

    /** Lähtötason arvo, josta on poistettu osa historian piikistä, jos pelaaja vältti sen syyn. */
    smoothed(name, year, value) {
        let v = value(year);
        for (const s of this.smooth) {
            if (s.sarja !== name || year <= s.alku || year >= s.loppu || year < s.from) continue;
            const k = (year - s.alku) / (s.loppu - s.alku);
            const calm = value(s.alku) + (value(s.loppu) - value(s.alku)) * k;
            // Kuolevuutta tasoitetaan vain alaspäin
            if (name !== 'kuolevuus' || calm < v) v += (calm - v) * s.maara;
        }
        return v;
    }

    base(year) {
        return this.baseline.get(clamp(year, 1800, LAST_YEAR));
    }

    // ---------- Vuosi ----------

    /** Asettaa moottorille vuoden syntyvyyden, kuolevuuden ja muuttoliikkeen. */
    plan(engine, hist, table) {
        const { year } = engine;
        this.year = year;
        const b = this.base(year);
        const mortality = 1 + this.effect('kuolevuus') / 100;
        const scale = this.smoothed('kuolevuus', year, (y) => this.base(y).scale) * mortality;
        for (let k = 0; k < table.length; k++) table[k] = Math.min(0.75, table[k] * (k % AGES ? scale : mortality));
        engine.scaleThisYear = scale;

        const tfr = this.smoothed('syntyvyys', year, (y) => this.base(y).tfr) * (1 + this.effect('syntyvyys') / 100);
        let mothers = 0;
        for (let a = 15; a < 50; a++) mothers += hist[a] * engine.fertility[a];
        engine.birthTarget = mothers * tfr;

        let migration = (b.migration * engine.count) / b.count;
        if (migration < 0) migration *= 1 + clamp(this.effect('lahto'), -100, 200) / 100;
        const limit = engine.count * 0.05;
        engine.migrationTarget = clamp(migration + this.effect('muutto') / 100 + engine.lastLuck, -limit, limit);
    }

    gdpIndex(year) {
        return this.smoothed('bkt', year, (y) => this.data.series.bkt.at(y)) * this.level;
    }

    unemployment(year) {
        return clamp(this.smoothed('tyottomyys', year, (y) => this.data.series.tyottomyys.at(y)) + this.effect('tyottomyys', year), 1, 25);
    }

    debt(year) {
        return Math.max(0, this.smoothed('velka', year, (y) => this.data.series.velka.at(y)) + this.debtDelta);
    }

    stepYear(engine) {
        engine.settlement.advanceWeights();
        if (engine.economy) return;
        this.level *= 1 + this.effect('kasvu') / 100;
        this.debtDelta *= 0.96;
        this.varustus *= 0.97;
        this.jako *= 0.96;
        for (const f of FOCUSES) if (f.nopeus) this.stock[f.id] += ((this.focus === f.id ? 1 : 0) - this.stock[f.id]) * f.nopeus;
    }

    record(year) {
        const s = this.data.series;
        return {
            gdpIndex: this.gdpIndex(year), unemployment: this.unemployment(year), tax: s.veroaste.at(year), spending: s.julkiset_menot.at(year),
            debt: this.debt(year), approval: null, varustus: this.meter('varustus', year), jako: this.meter('jako', year),
        };
    }

    /** Perintö tulevaisuudelle: mistä talousmalli (economy.js) jatkaa vuonna 2025. */
    legacy() {
        return { index: this.gdpIndex(LAST_YEAR), debt: this.debt(LAST_YEAR), unemployment: this.unemployment(LAST_YEAR), flags: { ...this.flags } };
    }

    // ---------- Sodat ----------

    addWars(list) {
        for (const item of list || []) {
            const { id, alku, loppu } = typeof item === 'string' ? { id: item } : item;
            this.wars[id] = { from: alku ? stamp(alku) : null, to: loppu ? stamp(loppu) : null };
        }
        this.warList = null;
    }

    campaigns(wars) {
        this.warList ??= wars.filter((w) => this.wars[w.id]).map((w) => ({ ...w, from: this.wars[w.id].from ?? w.from, to: this.wars[w.id].to ?? w.to }));
        return this.warList;
    }

    // ---------- Käännekohdat ----------

    /** Kuukauden vaihtuessa: ajastetut seuraukset, tapahtumat ja mahdollinen uusi käännekohta. */
    check(engine) {
        const t = engine.stamp;
        this.year = engine.year;
        if (engine.year > LAST_YEAR || t < this.start * 12) return;
        let changed = false;
        for (const item of this.queue.filter((q) => q.t <= t)) {
            this.apply(engine, item.vaikutus);
            if (item.uutinen) this.tell(engine, item.uutinen);
            changed = true;
        }
        this.queue = this.queue.filter((q) => q.t > t);

        for (const e of this.data.events) {
            if (e.vuosi * 12 + e.kk - 1 === t && holds(e.ehto, this.get)) {
                this.tell(engine, { ...e, teksti: e.toisin || e.teksti });
                if (e.vaikutus) { this.apply(engine, e.vaikutus); changed = true; }
            }
        }
        for (const e of this.data.crossroads.tapahtumat) {
            if (stamp(e.aika) !== t || !holds(e.ehto, this.get)) continue;
            this.tell(engine, e);
            if (e.vaikutus) { this.apply(engine, e.vaikutus); changed = true; }
        }
        const next = this.data.crossroads.kaanteet.find((c) => stamp(c.aika) === t && holds(c.ehto, this.get) && !this.log.some((d) => d.id === c.id));
        if (next) this.pending = next.id;
        if (changed && engine.world) engine.planYear();
    }

    tell(engine, { otsikko, teksti, vakava, paikka }) {
        this.news.push({ vuosi: engine.year, kk: engine.month + 1, otsikko, teksti: textOf(teksti, this.get), vakava: Boolean(vakava), paikka });
    }

    /** Avoin käännekohta näytettävässä muodossa: vain mahdolliset vaihtoehdot. */
    card() {
        const c = this.data.crossroads.kaanteet.find((x) => x.id === this.pending);
        if (!c) return null;
        return {
            id: c.id, aika: c.aika, paikka: c.paikka, otsikko: c.otsikko, teksti: textOf(c.teksti, this.get),
            vaihtoehdot: c.vaihtoehdot.map((o, k) => ({ o, k })).filter(({ o }) => holds(o.ehto, this.get)).map(({ o, k }) => ({
                indeksi: k, nimi: o.nimi, historia: Boolean(o.historia), seuraus: textOf(o.seuraus, this.get), onni: o.onni ? this.chance(o.onni) : null,
            })),
        };
    }

    chance(luck) {
        let p = luck.pohja + (luck.varustus || 0) * (this.meter('varustus') - 45) + (luck.jako || 0) * (this.meter('jako') - 60);
        for (const [flag, bonus] of Object.entries(luck.liput || {})) if (this.flags[flag]) p += bonus;
        return Math.round(clamp(p, 0.05, 0.95) * 20) / 20;
    }

    /** Pelaajan valinta. Palauttaa tuloksen: onnistuiko, ja mitä siitä seurasi. */
    decide(engine, index) {
        const card = this.data.crossroads.kaanteet.find((x) => x.id === this.pending);
        const option = card?.vaihtoehdot[index];
        if (!option) return null;
        this.pending = null;
        const p = option.onni ? this.chance(option.onni) : null;
        const success = p === null ? null : engine.rng.next() < p;
        const outcome = success === null ? option : success ? option.onnistuu : option.epaonnistuu;
        // Tekstin ehdot katsotaan ennen vaikutuksia: ne kertovat, mitä juuri menetettiin tai saatiin
        const teksti = textOf(outcome.teksti, this.get) || textOf(option.seuraus, this.get);
        this.apply(engine, outcome.vaikutus);
        for (const later of outcome.ajastus || []) this.queue.push({ t: stamp(later.aika), ...later });
        const entry = { id: card.id, vuosi: engine.year, kk: engine.month + 1, otsikko: card.otsikko, valinta: option.nimi, historia: Boolean(option.historia), onnistui: success, onni: p, teksti };
        this.log.push(entry);
        this.news.push({ vuosi: engine.year, kk: engine.month + 1, otsikko: option.nimi, teksti, vakava: success === false, paikka: card.paikka });
        engine.planYear();
        return entry;
    }

    apply(engine, v) {
        const year = engine.year;
        if (v.poista) this.effects = this.effects.filter((e) => !v.poista.includes(e.tunnus));
        if (v.paketti) this.apply(engine, this.data.crossroads.paketit[v.paketti]);
        Object.assign(this.flags, v.tila);
        for (const key of ['kasvu', 'kuolevuus', 'syntyvyys', 'lahto', 'muutto', 'tyottomyys']) {
            if (!v[key]) continue;
            const [value, years] = v[key];
            this.effects.push({ key, value, from: year, to: year + years, tunnus: v.tunnus });
        }
        for (const s of v.tasoita || []) this.smooth.push({ ...s, from: year });
        this.level *= 1 + (v.taso || 0) / 100;
        this.debtDelta += v.velka || 0;
        this.varustus += v.varustus || 0;
        this.jako += v.jako || 0;
        for (const [name, weight] of Object.entries(v.paino || {})) {
            const k = engine.settlement.places.findIndex((p) => p.name === name);
            engine.settlement.weightGoal[k] *= weight;
        }
        for (const [id, end] of Object.entries(v.lopeta || {})) if (this.wars[id]) this.wars[id].to = stamp(end);
        this.addWars(v.sodat);
        for (const [name, share] of Object.entries(v.alueet || {})) {
            // Karjalaa ei voi vallata takaisin, jos Vanhaa Suomea ei koskaan liitetty
            if (name === 'karjala' && share && !this.flags.vanha_suomi) continue;
            const first = !engine.settlement.held[name];
            engine.setTerritory(name, share);
            if (name === 'karjala' && share && first) engine.annex(this.base(1812).annexed);
        }
    }

    /** Seuraavan näillä näkymin tulevan käännekohdan vuosi. */
    next(now) {
        const card = this.data.crossroads.kaanteet.find((c) => stamp(c.aika) > now && holds(c.ehto, this.get));
        return card ? Number(card.aika.slice(0, 4)) : null;
    }

    era(year, real) {
        const own = this.data.crossroads.aikakaudet.find((e) => year >= e.vuosi && year < (e.loppu ?? 2025) && holds(e.ehto, this.get));
        return own ? own.nimi : real;
    }
}
