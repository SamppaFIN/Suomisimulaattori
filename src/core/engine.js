/**
 * Suomisimulaattori 3.0 – moottori
 *
 * Yksi agentti vastaa sataa ihmistä. Askel on kuukausi: jokainen agentti käsitellään
 * syntymäkuukautenaan (vanheneminen, kuolema, työ, muutto), ja syntymät sekä
 * maahan- ja maastamuutto jakautuvat tasaisesti kuukausille.
 *
 * Vuosina 1800–2024 syntyvyys, kuolleisuus ja väkiluku seuraavat tilastoja, ja
 * ikärakenne syntyy niistä. Vuodesta 2025 alkaen ohjat ovat pelaajalla (economy.js).
 */
import { Rng, hash01 } from './rng.js';
import { Series } from './series.js';
import { Settlement } from './settlement.js';
import { MAX_AGE, fertilityShape, lifeExpectancy, mortalityTable } from './demography.js';
import { Economy } from './economy.js';

export const PER_DOT = 100;
export const START_YEAR = 1800;
export const FIRST_FUTURE_YEAR = 2025;
export const END_YEAR = 2100;

export const STATUS = { CHILD: 0, EMPLOYED: 1, UNEMPLOYED: 2, PENSIONER: 3, OTHER: 4 };
export const SECTOR = { PRIMARY: 0, INDUSTRY: 1, SERVICES: 2, NONE: 3 };
export const CLASS = { CHILD: 0, LOW: 1, MID: 2, HIGH: 3, PENSIONER: 4 };

const MAX_AGENTS = 130000;
const FIELDS = ['id', 'x', 'y', 'px', 'py', 'movedAt', 'age', 'sex', 'birthMonth', 'place', 'sector', 'status', 'talent', 'foreign'];
const AGES = MAX_AGE + 1;

const workStart = new Series({ 1800: 13, 1920: 15, 1960: 17, 1990: 19, 2024: 20 });
const outsideWork = new Series({ 1800: 0.05, 1950: 0.1, 1980: 0.12, 2024: 0.155 });

/** Tulohajonta: agentin pysyvä ominaisuus (0–255) → kerroin mediaanituloon, likimain lognormaali. */
const SPREAD = Float32Array.from({ length: 256 }, (_, k) => {
    const t = (k + 0.5) / 256;
    const tail = Math.sqrt(-2 * Math.log(Math.min(t, 1 - t))) - 1.177;
    return Math.exp(0.44 * (t < 0.5 ? -tail : tail));
});

export class SimulationEngine {
    constructor(data, { seed = 1917 } = {}) {
        this.data = data;
        this.series = data.series;
        this.seed = seed;
        this.rng = new Rng(seed);
        this.settlement = new Settlement(data);

        this.id = new Uint32Array(MAX_AGENTS);
        this.x = new Float32Array(MAX_AGENTS);
        this.y = new Float32Array(MAX_AGENTS);
        this.px = new Float32Array(MAX_AGENTS);
        this.py = new Float32Array(MAX_AGENTS);
        this.movedAt = new Float32Array(MAX_AGENTS);
        this.age = new Uint8Array(MAX_AGENTS);
        this.sex = new Uint8Array(MAX_AGENTS);
        this.birthMonth = new Uint8Array(MAX_AGENTS);
        this.place = new Uint8Array(MAX_AGENTS);
        this.sector = new Uint8Array(MAX_AGENTS);
        this.status = new Uint8Array(MAX_AGENTS);
        this.talent = new Uint8Array(MAX_AGENTS);
        this.foreign = new Uint8Array(MAX_AGENTS);

        this.placeCount = new Int32Array(this.settlement.places.length);
        this.sectorCount = new Int32Array(4);
        this.history = new Map();
        this.economy = null;
        /** Piirtäjän kello sekunteina; muutot animoidaan tästä hetkestä. */
        this.now = -1000;
        /** Seurattavan ihmisen tunniste ja hänen elämäntapahtumansa. */
        this.trackedId = 0;
        this.onTracked = null;
        this._pos = [0, 0];
        this.reset();
    }

    reset() {
        this.rng.state = this.seed;
        this.year = START_YEAR;
        this.month = 0;
        this.count = 0;
        this.nextId = 1;
        this.birthDebt = 0;
        this.migrationDebt = 0;
        this.economy = null;
        this.settlement.cededFactor = 1;
        this.settlement.drift.fill(1);
        this.settlement.update(START_YEAR);
        this.placeCount.fill(0);
        this.sectorCount.fill(0);
        this.mortalityScale = 1;
        this.updateWorkRules();
        this.createPopulation();
        this.beginYear();
    }

    // ---------- Alkuväestö ----------

    createPopulation() {
        const total = Math.round((this.series.vakiluku.at(START_YEAR - 1) * 1000) / PER_DOT);
        const infant = this.series.imevaiskuolleisuus.at(START_YEAR) / 1000;
        const table = mortalityTable(START_YEAR, infant);
        const weights = [];
        let sum = 0;
        for (let a = 0, alive = 1; a <= MAX_AGE; a++) {
            weights.push((sum += alive * Math.exp(-0.008 * a)));
            alive *= 1 - Math.min(1, (table[a] + table[AGES + a]) / 2);
        }
        for (let n = 0; n < total; n++) {
            const r = this.rng.next() * sum;
            const age = weights.findIndex((w) => w >= r);
            this.addAgent(age, this.pickPlace(total), 0);
        }
    }

    // ---------- Agenttien lisäys ja poisto ----------

    addAgent(age, place, foreign, x, y) {
        if (this.count >= MAX_AGENTS) return -1;
        const i = this.count++;
        this.id[i] = this.nextId++;
        this.age[i] = age;
        this.sex[i] = this.rng.next() < 0.512 ? 1 : 0;
        this.birthMonth[i] = this.rng.int(12);
        this.talent[i] = this.rng.int(256);
        this.foreign[i] = foreign;
        this.place[i] = place;
        this.placeCount[place]++;
        this.sector[i] = SECTOR.NONE;
        this.sectorCount[SECTOR.NONE]++;
        if (x === undefined) {
            this.settlement.sample(place, this.rng, this._pos);
            [x, y] = this._pos;
        }
        this.x[i] = this.px[i] = x;
        this.y[i] = this.py[i] = y;
        this.movedAt[i] = -1000;
        this.updateWork(i);
        return i;
    }

    removeAgent(i, reason) {
        if (this.id[i] === this.trackedId) this.notify(i, reason);
        this.placeCount[this.place[i]]--;
        this.sectorCount[this.sector[i]]--;
        const last = --this.count;
        if (i !== last) for (const f of FIELDS) this[f][i] = this[f][last];
    }

    notify(i, type) {
        if (this.onTracked) this.onTracked({ type, index: i, year: this.year, month: this.month, place: this.place[i], age: this.age[i] });
    }

    // ---------- Vuoden alku: tavoitteet ----------

    histogram() {
        const h = new Uint16Array(AGES * 2);
        for (let i = 0; i < this.count; i++) h[this.sex[i] * AGES + this.age[i]]++;
        return h;
    }

    beginYear() {
        const { year } = this;
        const future = year >= FIRST_FUTURE_YEAR;
        if (future && !this.economy) this.economy = new Economy(this.data, this.histogram(), this.rng);

        this.settlement.update(year);
        const hist = this.histogram();
        const popK = (this.count * PER_DOT) / 1000;
        this.infant = this.series.imevaiskuolleisuus.at(year) / 1000;
        const table = mortalityTable(year, this.infant);
        this.fertility = fertilityShape(year);
        this.yearly = { births: 0, deaths: 0, migration: 0, moves: 0 };
        this.warRisk = 0;

        if (future) {
            const plan = this.economy.demographicPlan(year);
            for (let k = 0; k < table.length; k++) if (k % AGES) table[k] = Math.min(0.6, table[k] * this.mortalityScale * plan.mortality);
            let births = 0;
            for (let a = 15; a < 50; a++) births += hist[a] * this.fertility[a] * plan.tfr;
            this.birthTarget = births;
            this.migrationTarget = plan.migration / PER_DOT;
        } else {
            const targetPop = (this.series.vakiluku.at(year) * 1000) / PER_DOT;
            const meanK = (popK + this.series.vakiluku.at(year)) / 2;
            // Liitosvuosi 1812: uudet asukkaat eivät synny eivätkä kuole vielä meillä
            const baseK = Math.abs(targetPop - this.count) > 0.06 * this.count ? popK : meanK;
            this.birthTarget = (this.series.syntyvyys.at(year) * baseK) / PER_DOT;
            const deaths = (this.series.kuolleisuus.at(year) * baseK) / PER_DOT;

            let men = 0;
            for (let a = 19; a <= 42; a++) men += hist[AGES + a];
            const war = (this.data.warDeaths[year] || 0) / PER_DOT;
            this.warRisk = war / Math.max(1, men);

            let infantDeaths = 0;
            let other = 0;
            for (let s = 0; s < 2; s++) {
                infantDeaths += hist[s * AGES] * this.infant;
                for (let a = 1; a <= MAX_AGE; a++) other += hist[s * AGES + a] * table[s * AGES + a];
            }
            const scale = Math.max(0.35, (deaths - war - infantDeaths) / Math.max(1, other));
            for (let k = 0; k < table.length; k++) if (k % AGES) table[k] = Math.min(0.75, table[k] * scale);
            this.scaleThisYear = scale;
            this.migrationTarget = targetPop - this.count - this.birthTarget + deaths;
        }
        this.table = table;
        this.updateWorkRules();
    }

    /** Työelämän säännöt ja rakenne tänä vuonna. */
    updateWorkRules() {
        const { year } = this;
        const y = Math.min(year, 2024);
        this.workAge = Math.round(workStart.at(y));
        this.pensionAge = this.economy ? this.economy.policy.elakeika : 65;
        this.unemployment = (this.economy ? this.economy.unemployment : this.series.tyottomyys.at(y)) / 100;
        this.outside = outsideWork.at(y);
        const primary = this.economy ? Math.max(1.8, 3.4 - (year - 2024) * 0.03) : this.series.alkutuotanto.at(y);
        const industry = this.economy ? Math.max(14, 20.5 - (year - 2024) * 0.08) : this.series.jalostus.at(y);
        this.sectorShare = [primary / 100, industry / 100, 1 - (primary + industry) / 100];
        this.gdpIndex = this.economy ? this.economy.gdpPerCapitaIndex(this.count) : this.series.bkt.at(y);
        let rural = 0;
        for (let p = this.settlement.cityCount; p < this.placeCount.length; p++) rural += this.placeCount[p];
        const ruralShare = this.count ? rural / this.count : 0.95;
        this.primaryInRural = Math.min(0.97, this.sectorShare[0] / Math.max(0.05, ruralShare));
    }

    // ---------- Kuukausi ----------

    tick() {
        this.scriptedEvents();
        const { month } = this;
        for (let i = this.count - 1; i >= 0; i--) if (this.birthMonth[i] === month) this.birthday(i);

        this.birthDebt += this.birthTarget / 12;
        while (this.birthDebt >= 1) {
            this.birthDebt--;
            this.birth();
        }

        const annexation = Math.abs(this.migrationTarget) > 0.06 * this.count;
        if (annexation) {
            if (month === 0) this.migrationDebt += this.migrationTarget;
        } else {
            this.migrationDebt += this.migrationTarget / 12;
        }
        while (this.migrationDebt >= 1) {
            this.migrationDebt--;
            this.immigrate(annexation);
        }
        while (this.migrationDebt <= -1) {
            this.migrationDebt++;
            this.emigrate();
        }

        if (month === 11) this.endYear();
        else this.month++;
    }

    birthday(i) {
        const a = this.age[i];
        const s = this.sex[i];
        let q = this.table[s * AGES + Math.min(a, MAX_AGE)];
        if (this.warRisk && s === 1 && a >= 19 && a <= 42) q += this.warRisk;
        if (this.rng.next() < q) {
            this.yearly.deaths++;
            this.removeAgent(i, 'kuolema');
            return;
        }
        this.age[i] = Math.min(MAX_AGE, a + 1);
        this.maybeMove(i);
        this.updateWork(i);
    }

    updateWork(i) {
        const a = this.age[i];
        let status;
        if (a < this.workAge) status = STATUS.CHILD;
        else if (a >= this.pensionAge) status = STATUS.PENSIONER;
        else {
            const r = hash01(this.id[i], (this.year + (this.talent[i] & 3)) >> 2);
            if (r < this.outside) status = STATUS.OTHER;
            else if (r < this.outside + this.unemployment * (1 - this.outside)) status = STATUS.UNEMPLOYED;
            else status = STATUS.EMPLOYED;
        }
        this.status[i] = status;

        const old = this.sector[i];
        let next = old;
        if (status === STATUS.CHILD || status === STATUS.PENSIONER) next = SECTOR.NONE;
        else {
            const inCity = this.place[i] < this.settlement.cityCount;
            let redraw = old === SECTOR.NONE || (inCity && old === SECTOR.PRIMARY && this.sectorShare[0] < 0.6);
            if (!redraw) {
                const workers = this.count - this.sectorCount[SECTOR.NONE];
                const surplus = 1 - (this.sectorShare[old] * workers) / Math.max(1, this.sectorCount[old]);
                redraw = surplus > 0 && this.rng.next() < surplus * 2.5;
            }
            if (redraw) next = this.drawSector(inCity);
        }
        if (next !== old) {
            this.sectorCount[old]--;
            this.sectorCount[next]++;
            this.sector[i] = next;
        }
    }

    drawSector(inCity) {
        if (this.rng.next() < (inCity ? 0.005 : this.primaryInRural)) return SECTOR.PRIMARY;
        const [, ind, serv] = this.sectorShare;
        const workers = this.count - this.sectorCount[SECTOR.NONE] || 1;
        // Ohjataan sinne, missä vajaus on suurin
        const lackInd = Math.max(0.001, 2 * ind - this.sectorCount[SECTOR.INDUSTRY] / workers);
        const lackServ = Math.max(0.001, 2 * serv - this.sectorCount[SECTOR.SERVICES] / workers);
        return this.rng.next() < lackInd / (lackInd + lackServ) ? SECTOR.INDUSTRY : SECTOR.SERVICES;
    }

    /** Arpoo paikan tavoiteosuuden ja nykytilanteen erotuksen mukaan. */
    pickPlace(target = this.count) {
        const { share } = this.settlement;
        let sum = 0;
        for (let p = 0; p < share.length; p++) sum += Math.max(0, share[p] * target - this.placeCount[p]);
        if (sum < 1) {
            let r = this.rng.next();
            for (let p = 0; p < share.length; p++) if ((r -= share[p]) <= 0) return p;
            return 0;
        }
        let r = this.rng.next() * sum;
        let pick = 0;
        for (let p = 0; p < share.length; p++) {
            const lack = share[p] * target - this.placeCount[p];
            if (lack > 0) {
                pick = p;
                if ((r -= lack) <= 0) break;
            }
        }
        return pick;
    }

    maybeMove(i) {
        const a = this.age[i];
        if (a > 48) return;
        const p = this.place[i];
        const surplus = 1 - (this.settlement.share[p] * this.count) / Math.max(1, this.placeCount[p]);
        if (surplus <= 0) return;
        const eagerness = a >= 17 && a <= 32 ? 3.2 : 1.1;
        if (this.rng.next() < Math.min(0.75, surplus * eagerness)) this.moveTo(i, this.pickPlace());
    }

    moveTo(i, place) {
        this.placeCount[this.place[i]]--;
        this.placeCount[place]++;
        this.place[i] = place;
        this.settlement.sample(place, this.rng, this._pos);
        this.px[i] = this.x[i];
        this.py[i] = this.y[i];
        [this.x[i], this.y[i]] = this._pos;
        this.movedAt[i] = this.now;
        this.yearly.moves++;
        if (this.id[i] === this.trackedId) this.notify(i, 'muutto');
    }

    birth() {
        for (let k = 0; k < 400; k++) {
            const m = this.rng.int(this.count);
            const a = this.age[m];
            if (this.sex[m] || a < 17 || a > 45 || this.rng.next() > this.fertility[a] / 0.09) continue;
            const x = this.x[m] + this.rng.gauss() * 0.7;
            const y = this.y[m] + this.rng.gauss() * 0.7;
            const land = this.settlement.onLand(x, y);
            const i = this.addAgent(0, this.place[m], 0, land ? x : this.x[m], land ? y : this.y[m]);
            if (i >= 0) {
                this.birthMonth[i] = this.month;
                this.yearly.births++;
            }
            return;
        }
    }

    immigrate(annexation) {
        let age;
        if (annexation) age = this.age[this.rng.int(this.count)];
        else if (this.rng.next() < 0.22) age = this.rng.int(16);
        else age = Math.max(17, Math.min(64, Math.round(28 + this.rng.gauss() * 7.5)));
        const i = this.addAgent(age, this.pickPlace(this.count + (annexation ? this.migrationDebt : 0)), !annexation && this.year >= 1990 ? 1 : 0);
        if (i >= 0) this.yearly.migration++;
    }

    emigrate() {
        for (let k = 0; k < 200; k++) {
            const i = this.rng.int(this.count);
            const a = this.age[i];
            if (a > 45 || (a < 17 && this.rng.next() < 0.7) || this.id[i] === this.trackedId) continue;
            this.yearly.migration--;
            this.removeAgent(i, 'maastamuutto');
            return;
        }
    }

    // ---------- Käsikirjoitetut tapahtumat ----------

    scriptedEvents() {
        const { year, month, settlement } = this;
        if (year === 1940 && month === 2) this.setCeded(0);
        else if (year === 1941 && month === 11) this.setCeded(0.67);
        else if (year === 1944 && month === 8) this.setCeded(0);
        else return;
        settlement.update(year);
        const limit = this.count;
        if (settlement.cededFactor === 0) {
            for (let i = 0; i < limit; i++) if (settlement.places[this.place[i]].ceded) this.moveTo(i, this.pickPlace());
        } else {
            // Paluu: täytetään Karjala satunnaisilla palaajilla
            let need = 0;
            settlement.places.forEach((p, k) => { if (p.ceded) need += settlement.share[k] * this.count; });
            for (let n = 0; n < need; n++) {
                const i = this.rng.int(limit);
                if (settlement.places[this.place[i]].ceded) continue;
                const r = this.rng.next() * need;
                let acc = 0;
                let to = 0;
                for (let k = 0; k < settlement.places.length; k++) {
                    if (!settlement.places[k].ceded) continue;
                    to = k;
                    if ((acc += settlement.share[k] * this.count) >= r) break;
                }
                this.moveTo(i, to);
            }
        }
    }

    setCeded(factor) {
        this.settlement.cededFactor = factor;
    }

    // ---------- Vuoden loppu ----------

    endYear() {
        const { year } = this;
        const record = this.statistics();
        if (this.economy) {
            this.economy.stepYear(year, record, this.rng);
            this.settlement.advanceDrift(this.economy.regionalSupport());
        }
        Object.assign(record, this.publicFinances(year));
        // Tulevaisuuden kuolevuus jatkaa viime vuosien tasolta
        if (year >= 2015 && !this.economy) this.mortalityScale += (this.scaleThisYear - this.mortalityScale) * 0.5;
        this.history.set(year, record);
        this.year++;
        this.month = 0;
        this.beginYear();
    }

    publicFinances(year) {
        if (this.economy) return this.economy.record();
        const s = this.series;
        return {
            gdpIndex: s.bkt.at(year), unemployment: s.tyottomyys.at(year), tax: s.veroaste.at(year),
            spending: s.julkiset_menot.at(year), debt: s.velka.at(year), approval: null,
        };
    }

    /** Todellinen kuukausitulo nykyeuroina (malli). */
    income(i) {
        const st = this.status[i];
        const scale = this.gdpIndex;
        if (st === STATUS.CHILD) return 0;
        const spread = SPREAD[this.talent[i]];
        if (st === STATUS.PENSIONER) return 2050 * scale * Math.sqrt(spread);
        if (st === STATUS.UNEMPLOYED) return 1350 * scale;
        if (st === STATUS.OTHER) return 1000 * scale;
        const a = this.age[i];
        const experience = 0.78 + 0.3 * Math.min(1, Math.max(0, (a - 20) / 25));
        const sector = [0.82, 1.03, 1][this.sector[i]] ?? 1;
        return 3650 * scale * experience * sector * spread;
    }

    classOf(i) {
        const st = this.status[i];
        if (st === STATUS.CHILD) return CLASS.CHILD;
        if (st === STATUS.PENSIONER) return CLASS.PENSIONER;
        if (st !== STATUS.EMPLOYED) return CLASS.LOW;
        const e = this.income(i);
        return e < 2000 ? CLASS.LOW : e < 4500 ? CLASS.MID : CLASS.HIGH;
    }

    statistics() {
        const { count } = this;
        const pyramid = this.histogram();
        const classes = [0, 0, 0, 0, 0];
        const work = [0, 0, 0, 0, 0];
        let ageSum = 0;
        let foreign = 0;
        for (let i = 0; i < count; i++) {
            classes[this.classOf(i)]++;
            work[this.status[i]]++;
            ageSum += this.age[i];
            foreign += this.foreign[i];
        }
        let under15 = 0;
        let over64 = 0;
        let expectedBirths = 0;
        for (let s = 0; s < 2; s++) {
            for (let a = 0; a <= MAX_AGE; a++) {
                const n = pyramid[s * AGES + a];
                if (a < 15) under15 += n;
                else if (a >= 65) over64 += n;
                if (!s && a >= 15 && a < 50) expectedBirths += n * this.fertility[a];
            }
        }
        const workers = count - this.sectorCount[SECTOR.NONE] || 1;
        let urban = 0;
        let centres = 0;
        const regions = new Int32Array(this.settlement.regions.length);
        this.settlement.places.forEach((p, k) => {
            regions[p.region] += this.placeCount[k];
            if (p.city) urban += this.placeCount[k];
            if (p.centre) centres += this.placeCount[k];
        });
        return {
            year: this.year,
            population: count * PER_DOT,
            births: this.yearly.births * PER_DOT,
            deaths: this.yearly.deaths * PER_DOT,
            migration: this.yearly.migration * PER_DOT,
            moves: this.yearly.moves * PER_DOT,
            tfr: this.yearly.births / Math.max(1, expectedBirths),
            lifeExpectancy: lifeExpectancy(this.table),
            averageAge: ageSum / Math.max(1, count) + 0.5,
            dependency: ((under15 + over64) / Math.max(1, count - under15 - over64)) * 100,
            shares: [under15 / count, 1 - (under15 + over64) / count, over64 / count],
            foreign: foreign / count,
            urban: urban / count,
            centres: centres / count,
            sectors: [0, 1, 2].map((s) => this.sectorCount[s] / workers),
            classes: classes.map((n) => n * PER_DOT),
            employed: work[STATUS.EMPLOYED] * PER_DOT,
            regions,
            pyramid,
        };
    }

    // ---------- Tilannekuvat ----------

    snapshot() {
        const agents = {};
        for (const f of FIELDS) agents[f] = this[f].slice(0, this.count);
        return {
            year: this.year, month: this.month, count: this.count, nextId: this.nextId, rng: this.rng.state,
            birthDebt: this.birthDebt, migrationDebt: this.migrationDebt, mortalityScale: this.mortalityScale,
            ceded: this.settlement.cededFactor, drift: this.settlement.drift.slice(),
            economy: this.economy ? this.economy.serialize() : null, agents,
        };
    }

    restore(s) {
        for (const f of FIELDS) this[f].set(s.agents[f]);
        this.movedAt.fill(-1000, 0, s.count);
        Object.assign(this, {
            year: s.year, month: s.month, count: s.count, nextId: s.nextId,
            birthDebt: s.birthDebt, migrationDebt: s.migrationDebt, mortalityScale: s.mortalityScale,
        });
        this.rng.state = s.rng;
        this.settlement.cededFactor = s.ceded;
        this.settlement.drift.set(s.drift);
        this.economy = s.economy ? Economy.deserialize(this.data, s.economy) : null;
        this.placeCount.fill(0);
        this.sectorCount.fill(0);
        for (let i = 0; i < this.count; i++) {
            this.placeCount[this.place[i]]++;
            this.sectorCount[this.sector[i]]++;
        }
        this.beginYear();
    }

    indexOf(id) {
        for (let i = 0; i < this.count; i++) if (this.id[i] === id) return i;
        return -1;
    }
}
