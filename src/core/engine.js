/**
 * Suomisimulaattori 3.1 – moottori
 *
 * Yksi agentti vastaa sataa ihmistä. Askel on kuukausi: jokainen agentti käsitellään
 * syntymäkuukautenaan (vanheneminen, kuolema, työ, muutto), ja syntymät sekä
 * maahan- ja maastamuutto jakautuvat tasaisesti kuukausille.
 *
 * Vuosina 1800–2024 syntyvyys, kuolleisuus ja väkiluku seuraavat tilastoja, ja
 * ikärakenne syntyy niistä. Vuodesta 2025 alkaen ohjat ovat pelaajalla (economy.js).
 * Pelaa toisin -moodissa (world.js) samat luvut muuttuvat vuosittaisiksi todennäköisyyksiksi,
 * joita pelaajan valinnat muokkaavat.
 */
import { Rng, hash01 } from './rng.js';
import { Series } from './series.js';
import { Settlement } from './settlement.js';
import { MAX_AGE, fertilityShape, lifeExpectancy, mortalityTable } from './demography.js';
import { Economy } from './economy.js';
import { World } from './world.js';
import { frontAt, postOf, strengthAt, tempoAt } from './war.js';

export const PER_DOT = 100;
export const START_YEAR = 1800;
export const FIRST_FUTURE_YEAR = 2025;
export const END_YEAR = 2100;
/** Muuton animaation kesto kartalla. */
export const MOVE_SECONDS = 1.6;
/** Kuinka suuri osa matkasta (0–1) on kuljettu, kun lähdöstä on kulunut näin monta sekuntia. */
export function moveEase(seconds) {
    const t = Math.max(0, Math.min(1, seconds / MOVE_SECONDS));
    return t * t * (3 - 2 * t);
}

export const STATUS = { CHILD: 0, EMPLOYED: 1, UNEMPLOYED: 2, PENSIONER: 3, OTHER: 4 };
export const SECTOR = { PRIMARY: 0, INDUSTRY: 1, SERVICES: 2, NONE: 3 };
export const CLASS = { CHILD: 0, LOW: 1, MID: 2, HIGH: 3, PENSIONER: 4 };

const MAX_AGENTS = 130000;
const FIELDS = ['id', 'x', 'y', 'px', 'py', 'movedAt', 'age', 'sex', 'birthMonth', 'place', 'sector', 'status', 'talent', 'foreign', 'away'];
/** Animaation lähtöpaikkoja ei tallenneta tilannekuviin. */
const SAVED = FIELDS.filter((f) => f !== 'px' && f !== 'py' && f !== 'movedAt');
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
        /** 0 = kotona, muuten sodan tai siirron järjestysnumero + 1 (data.wars). */
        this.away = new Uint8Array(MAX_AGENTS);

        this.placeCount = new Int32Array(this.settlement.places.length);
        this.sectorCount = new Int32Array(4);
        this.history = new Map();
        this.economy = null;
        this.world = null;
        /** Todellisen historian vuosittaiset luvut, joista vaihtoehtohistoria lähtee. */
        this.baseline = new Map();
        this.awayCount = new Int32Array(data.wars.length + 1);
        this.fallenBy = new Int32Array(data.wars.length + 1);
        /** Kaatuneiden paikat piirtäjälle: [x, y], yksi merkintä on sata ihmistä. */
        this.fallenAt = [];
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
        this.world = null;
        this.warDebt = 0;
        /** Kuolleet miinus odotusarvo: satunnaisvaihtelu oikaistaan muuttoliikkeessä, ettei se kertaudu vuosisadassa. */
        this.luck = 0;
        this.lastLuck = 0;
        this.awayCount.fill(0);
        this.fallenBy.fill(0);
        this.settlement.resetTerritory();
        this.settlement.drift.fill(1);
        this.settlement.weight.fill(1);
        this.settlement.weightGoal.fill(1);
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
        this.away[i] = 0;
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
        if (this.away[i]) this.awayCount[this.away[i]]--;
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
        this.yearly = { births: 0, deaths: 0, migration: 0, moves: 0, fallen: 0 };
        if (this.year >= FIRST_FUTURE_YEAR && !this.economy) {
            this.economy = new Economy(this.data, this.histogram(), this.rng, this.world?.legacy());
        }
        this.planYear();
    }

    /** Laskee vuoden syntyvyyden, kuolevuuden ja muuttoliikkeen. Kutsutaan uudelleen, jos pelaajan päätös muuttaa niitä. */
    planYear() {
        const { year } = this;
        const future = year >= FIRST_FUTURE_YEAR;
        this.settlement.update(year);
        const hist = this.histogram();
        const popK = (this.count * PER_DOT) / 1000;
        this.infant = this.series.imevaiskuolleisuus.at(year) / 1000;
        const table = mortalityTable(year, this.infant);
        this.fertility = fertilityShape(year);

        if (future) {
            const plan = this.economy.demographicPlan(year);
            for (let k = 0; k < table.length; k++) if (k % AGES) table[k] = Math.min(0.6, table[k] * this.mortalityScale * plan.mortality);
            let births = 0;
            for (let a = 15; a < 50; a++) births += hist[a] * this.fertility[a] * plan.tfr;
            this.birthTarget = births;
            this.migrationTarget = plan.migration / PER_DOT;
        } else if (this.world) {
            this.world.plan(this, hist, table);
        } else {
            const targetPop = (this.series.vakiluku.at(year) * 1000) / PER_DOT;
            const meanK = (popK + this.series.vakiluku.at(year)) / 2;
            // Liitosvuosi 1812: uudet asukkaat eivät synny eivätkä kuole vielä meillä
            const baseK = Math.abs(targetPop - this.count) > 0.06 * this.count ? popK : meanK;
            this.birthTarget = (this.series.syntyvyys.at(year) * baseK) / PER_DOT;
            const deaths = (this.series.kuolleisuus.at(year) * baseK) / PER_DOT;

            let war = 0;
            for (const w of this.campaigns()) for (const [t, n] of w.losses) if (Math.floor(t / 12) === year) war += n / PER_DOT;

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
            let mothers = 0;
            for (let a = 15; a < 50; a++) mothers += hist[a] * this.fertility[a];
            const annexed = Math.abs(this.migrationTarget) > 0.06 * this.count;
            if (!this.baseline.has(year)) this.baseline.set(year, {
                tfr: this.birthTarget / Math.max(1, mothers), scale, infant: this.infant, count: this.count,
                migration: annexed ? 0 : this.migrationTarget - this.lastLuck, annexed: annexed ? this.migrationTarget : 0,
            });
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
        this.unemployment = (this.economy ? this.economy.unemployment : this.world ? this.world.unemployment(y) : this.series.tyottomyys.at(y)) / 100;
        this.outside = outsideWork.at(y);
        const primary = this.economy ? Math.max(1.8, 3.4 - (year - 2024) * 0.03) : this.series.alkutuotanto.at(y);
        const industry = this.economy ? Math.max(14, 20.5 - (year - 2024) * 0.08) : this.series.jalostus.at(y);
        this.sectorShare = [primary / 100, industry / 100, 1 - (primary + industry) / 100];
        this.gdpIndex = this.economy ? this.economy.gdpPerCapitaIndex(this.count) : this.world ? this.world.gdpIndex(y) : this.series.bkt.at(y);
        let rural = 0;
        for (let p = this.settlement.cityCount; p < this.placeCount.length; p++) rural += this.placeCount[p];
        const ruralShare = this.count ? rural / this.count : 0.95;
        this.primaryInRural = Math.min(0.97, this.sectorShare[0] / Math.max(0.05, ruralShare));
    }

    // ---------- Kuukausi ----------

    tick() {
        if (!this.world) this.scriptedEvents();
        this.runCampaigns();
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
        if (this.world) this.world.check(this);
    }

    // ---------- Sodat ja siirrot ----------

    get stamp() {
        return this.year * 12 + this.month;
    }

    /** Käynnissä olevan historian sodat ja siirrot. */
    campaigns() {
        if (this.world) return this.world.campaigns(this.data.wars);
        this.realWars ??= this.data.wars.filter((w) => w.historia);
        return this.realWars;
    }

    activeCampaigns() {
        const t = this.stamp;
        return this.campaigns().filter((w) => t >= w.from && t < w.to);
    }

    /** Hitain käynnissä olevan sodan tahti (kk/s) tai null rauhan aikana. */
    tempo() {
        const t = this.stamp;
        let slow = null;
        for (const w of this.campaigns()) {
            const v = tempoAt(w, t);
            if (v !== null) slow = Math.min(slow ?? v, v);
        }
        return slow;
    }

    runCampaigns() {
        const t = this.stamp;
        const list = this.campaigns();
        // Ensin ne, joiden sota on ohi: seuraavaan sotaan tai kotiin
        for (let k = 1; k < this.awayCount.length; k++) {
            if (!this.awayCount[k] || list.some((w) => w.index === k - 1 && t >= w.from && t < w.to)) continue;
            const next = this.data.wars[k - 1].laji === 'sota' && list.find((w) => w.laji === 'sota' && t >= w.from && t < w.to && !this.awayCount[w.index + 1]);
            if (next) this.transfer(k, next.index + 1);
            else this.sendHome(k, 0);
        }
        for (const w of list) {
            if (t < w.from || t >= w.to) continue;
            const key = w.index + 1;
            // Kuukauden aikana siirrytään sinne, missä rintama on sen lopussa
            const lines = frontAt(w, Math.min(t + 1, w.to - 0.01));
            if (this.awayCount[key] && lines.length) this.moveFront(w, key, lines);
            const goal = Math.round(strengthAt(w, t) / PER_DOT);
            if (goal > this.awayCount[key]) this.callUp(w, key, lines, goal);
            else if (goal < this.awayCount[key]) this.sendHome(key, goal);
            const losses = w.losses.get(t);
            if (losses) {
                this.warDebt += losses / PER_DOT;
                for (; this.warDebt >= 1; this.warDebt--) this.fall(key);
            }
        }
    }

    suits(i, group) {
        const a = this.age[i];
        if (group === 'lapset') return a >= 1 && a <= 12;
        if (group === 'lappi') return this.settlement.regionNames[this.settlement.places[this.place[i]].region] === 'Lappi';
        return this.sex[i] === 1 && a >= 18 && a <= 45;
    }

    callUp(w, key, lines, goal) {
        const tries = (goal - this.awayCount[key]) * 80;
        for (let n = 0; n < tries && this.awayCount[key] < goal; n++) {
            const i = this.rng.int(this.count);
            if (this.away[i] || !this.suits(i, w.ryhma)) continue;
            this.away[i] = key;
            this.awayCount[key]++;
            postOf(w, lines, this.id[i], this.y[i], this._pos);
            this.shift(i, this._pos[0], this._pos[1]);
            if (this.id[i] === this.trackedId) this.notify(i, w.laji === 'sota' ? 'rintamalle' : w.ryhma === 'lapset' ? 'sotalapsi' : w.ryhma === 'lappi' ? 'evakko' : 'vallityo');
        }
    }

    /** Sota vaihtuu toiseen: joukot siirtyvät suoraan uudelle rintamalle käymättä kotona. */
    transfer(from, to) {
        for (let i = 0; i < this.count; i++) if (this.away[i] === from) this.away[i] = to;
        this.awayCount[to] = this.awayCount[from];
        this.awayCount[from] = 0;
    }

    sendHome(key, goal) {
        for (let i = this.count - 1; i >= 0 && this.awayCount[key] > goal; i--) {
            // Osa kotiutetaan: arvotaan, jotta sama väki ei aina palaa ensin
            if (this.away[i] !== key || (goal && this.rng.next() > 1 - goal / (this.awayCount[key] + 1) + 0.15)) continue;
            this.away[i] = 0;
            this.awayCount[key]--;
            this.settlement.sample(this.place[i], this.rng, this._pos);
            this.shift(i, this._pos[0], this._pos[1]);
            if (this.id[i] === this.trackedId) this.notify(i, 'kotiin');
        }
    }

    moveFront(w, key, lines) {
        for (let i = 0; i < this.count; i++) {
            if (this.away[i] !== key) continue;
            const home = w.molemmat ? this.homeY(i) : 0;
            postOf(w, lines, this.id[i], home, this._pos);
            if (Math.hypot(this._pos[0] - this.x[i], this._pos[1] - this.y[i]) > 5) this.shift(i, this._pos[0], this._pos[1]);
        }
    }

    /** Kotipaikan sijainti pohjois–etelä-suunnassa. */
    homeY(i) {
        const p = this.settlement.places[this.place[i]];
        if (p.city) return p.y;
        const { box } = this.settlement.regions[p.region];
        return (box[1] + box[3]) / 2;
    }

    /** Siirtää pisteen. Jos edellinen matka on kesken, uusi alkaa siitä, missä piste juuri nyt näkyy. */
    shift(i, x, y) {
        const e = moveEase(this.now - this.movedAt[i]);
        this.px[i] += (this.x[i] - this.px[i]) * e;
        this.py[i] += (this.y[i] - this.py[i]) * e;
        this.x[i] = x;
        this.y[i] = y;
        this.movedAt[i] = this.now;
    }

    /** Sata ihmistä kuolee sodassa: rintamalla olevista, tai jos heitä ei ole, asevelvollisuusikäisistä miehistä. */
    fall(key) {
        const front = this.awayCount[key] > 0;
        for (let n = 0; n < 4000; n++) {
            const i = this.rng.int(this.count);
            if (front ? this.away[i] !== key : this.away[i] || !this.suits(i, 'sotilaat')) continue;
            if (this.fallenAt.length < 400) {
                const e = moveEase(this.now - this.movedAt[i]);
                this.fallenAt.push([this.px[i] + (this.x[i] - this.px[i]) * e, this.py[i] + (this.y[i] - this.py[i]) * e]);
            }
            this.yearly.deaths++;
            this.yearly.fallen++;
            this.fallenBy[key]++;
            this.lastWar = key - 1;
            this.removeAgent(i, 'kaatui');
            return;
        }
    }

    birthday(i) {
        const a = this.age[i];
        const s = this.sex[i];
        const q = this.table[s * AGES + Math.min(a, MAX_AGE)];
        this.luck -= q;
        if (this.rng.next() < q) {
            this.luck++;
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
        if (a > 48 || this.away[i]) return;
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
        // Rintamalla tai evakossa oleva palaa aikanaan uuteen kotiin
        if (!this.away[i]) {
            this.settlement.sample(place, this.rng, this._pos);
            this.shift(i, this._pos[0], this._pos[1]);
        }
        this.yearly.moves++;
        if (this.id[i] === this.trackedId) this.notify(i, 'muutto');
    }

    birth() {
        for (let k = 0; k < 400; k++) {
            const m = this.rng.int(this.count);
            const a = this.age[m];
            if (this.sex[m] || a < 17 || a > 45 || this.rng.next() > this.fertility[a] / 0.09) continue;
            if (this.away[m]) {
                const child = this.addAgent(0, this.place[m], 0);
                if (child < 0) return;
                this.birthMonth[child] = this.month;
                this.yearly.births++;
                return;
            }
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
            if (a > 45 || this.away[i] || (a < 17 && this.rng.next() < 0.7) || this.id[i] === this.trackedId) continue;
            this.yearly.migration--;
            this.removeAgent(i, 'maastamuutto');
            return;
        }
    }

    // ---------- Käsikirjoitetut tapahtumat ----------

    scriptedEvents() {
        const { year, month } = this;
        if (year === 1812 && month === 0) this.setTerritory('karjala', 1);
        else if (year === 1920 && month === 9) this.setTerritory('petsamo', 1);
        else if (year === 1940 && month === 2) this.setTerritory('karjala', 0);
        else if (year === 1941 && month === 11) this.setTerritory('karjala', 0.67);
        else if (year === 1944 && month === 8) {
            this.setTerritory('karjala', 0);
            this.setTerritory('petsamo', 0);
        }
    }

    /** Alue liitetään, luovutetaan tai palautetaan: 0 = luovutettu, muuten osuus väestä, joka asuu siellä. */
    setTerritory(name, factor) {
        const { settlement } = this;
        const before = settlement.hold[name];
        const known = settlement.held[name];
        if (before === factor) return;
        settlement.hold[name] = factor;
        if (factor) settlement.held[name] = true;
        settlement.update(this.year);
        const inside = settlement.places.map((p) => settlement.territoryOf(p) === name);
        const limit = this.count;
        if (!factor) {
            for (let i = 0; i < limit; i++) if (inside[this.place[i]]) this.moveTo(i, this.pickPlace());
        } else if (known && factor > before) {
            // Paluu: täytetään alue satunnaisilla palaajilla
            let need = 0;
            inside.forEach((yes, k) => { if (yes) need += settlement.share[k] * this.count - this.placeCount[k]; });
            for (let n = 0; n < need; n++) {
                const i = this.rng.int(limit);
                if (inside[this.place[i]]) continue;
                const r = this.rng.next() * need;
                let acc = 0;
                let to = 0;
                for (let k = 0; k < inside.length; k++) {
                    if (!inside[k]) continue;
                    to = k;
                    if ((acc += settlement.share[k] * this.count) >= r) break;
                }
                this.moveTo(i, to);
            }
        }
    }

    /** Uusi alue tuo asukkaansa mukanaan (Vanha Suomi 1812). */
    annex(agents) {
        this.migrationDebt += agents;
        for (; this.migrationDebt >= 1; this.migrationDebt--) this.immigrate(true);
    }

    // ---------- Vuoden loppu ----------

    endYear() {
        const { year } = this;
        const record = this.statistics();
        if (this.economy) {
            this.economy.stepYear(year, record, this.rng);
            this.settlement.advanceDrift(this.economy.regionalSupport());
        }
        if (this.world) this.world.stepYear(this);
        Object.assign(record, this.publicFinances(year));
        // Tulevaisuuden kuolevuus jatkaa viime vuosien tasolta
        if (year >= 2015 && !this.economy) this.mortalityScale += (this.scaleThisYear - this.mortalityScale) * 0.5;
        this.history.set(year, record);
        this.lastLuck = this.luck;
        this.luck = 0;
        this.year++;
        this.month = 0;
        this.beginYear();
    }

    publicFinances(year) {
        if (this.economy) return this.economy.record();
        if (this.world) return this.world.record(year);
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
            fallen: this.yearly.fallen * PER_DOT,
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
        for (const f of SAVED) agents[f] = this[f].slice(0, this.count);
        return {
            year: this.year, month: this.month, count: this.count, nextId: this.nextId, rng: this.rng.state,
            birthDebt: this.birthDebt, migrationDebt: this.migrationDebt, mortalityScale: this.mortalityScale,
            hold: { ...this.settlement.hold }, held: { ...this.settlement.held }, drift: this.settlement.drift.slice(),
            weight: this.settlement.weight.slice(), weightGoal: this.settlement.weightGoal.slice(),
            warDebt: this.warDebt, luck: this.luck, lastLuck: this.lastLuck, fallenBy: this.fallenBy.slice(), yearly: { ...this.yearly },
            economy: this.economy ? this.economy.serialize() : null, world: this.world ? this.world.serialize() : null, agents,
        };
    }

    restore(s) {
        for (const f of SAVED) this[f].set(s.agents[f]);
        this.px.set(s.agents.x);
        this.py.set(s.agents.y);
        this.movedAt.fill(-1000, 0, s.count);
        Object.assign(this, {
            year: s.year, month: s.month, count: s.count, nextId: s.nextId,
            birthDebt: s.birthDebt, migrationDebt: s.migrationDebt, mortalityScale: s.mortalityScale,
        });
        this.rng.state = s.rng;
        this.settlement.hold = { ...s.hold };
        this.settlement.held = { ...s.held };
        this.settlement.drift.set(s.drift);
        this.settlement.weight.set(s.weight);
        this.settlement.weightGoal.set(s.weightGoal);
        this.warDebt = s.warDebt;
        this.luck = s.luck;
        this.lastLuck = s.lastLuck;
        this.fallenBy.set(s.fallenBy);
        this.fallenAt.length = 0;
        this.world = s.world ? World.deserialize(this.data, this.baseline, s.world) : null;
        this.economy = s.economy ? Economy.deserialize(this.data, s.economy) : null;
        this.placeCount.fill(0);
        this.sectorCount.fill(0);
        this.awayCount.fill(0);
        for (let i = 0; i < this.count; i++) {
            if (this.away[i]) this.awayCount[this.away[i]]++;
            this.placeCount[this.place[i]]++;
            this.sectorCount[this.sector[i]]++;
        }
        this.beginYear();
        this.yearly = { ...s.yearly };
    }

    indexOf(id) {
        for (let i = 0; i < this.count; i++) if (this.id[i] === id) return i;
        return -1;
    }
}
