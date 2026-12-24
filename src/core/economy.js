/**
 * Tulevaisuuden talous- ja päätösmalli (2025–2100).
 *
 * Lähtötaso on viritetty vuoden 2024 lukuihin: BKT 276 mrd €, julkiset menot 57,6 % ja
 * velka 82,1 % BKT:stä. Vaikutukset ovat pelimäisiä yksinkertaistuksia, eivät ennusteita.
 * Kaikki eurot ovat vuoden 2024 rahaa. Pelaa toisin -moodissa lähtötaso on pelaajan oma (world.js).
 */
import { MAX_AGE } from './demography.js';
import { holds } from './conditions.js';

const AGES = MAX_AGE + 1;
const GDP_2024 = 276;
const EMPLOYMENT_2024 = 0.765;
/** Kannatus, jolla hallitus saa arviolta tasan puolet 200 paikasta. */
export const ELECTION_LINE = 38.5;
const OTHER_REVENUE = 11.1; // % BKT:stä: omaisuustulot, maksut ym.

export const POLICIES = [
    { id: 'vero', nimi: 'Verotus', yksikko: '% BKT:stä', min: 34, max: 52, askel: 0.5, oletus: 42, ohje: 'Tuo rahaa, mutta hidastaa kasvua ja syö kannatusta.' },
    { id: 'elakeika', nimi: 'Eläkeikä', yksikko: 'v', min: 62, max: 72, askel: 1, oletus: 65, ohje: 'Lisää työvoimaa ja säästää eläkkeissä. Muutokset ovat epäsuosittuja.' },
    { id: 'sote', nimi: 'Terveys ja hoiva', yksikko: '', min: 70, max: 130, askel: 5, oletus: 100, ohje: 'Pidentää elinikää hitaasti ja pitää kansan tyytyväisenä.' },
    { id: 'koulutus', nimi: 'Koulutus ja tutkimus', yksikko: '', min: 60, max: 150, askel: 5, oletus: 100, ohje: 'Nostaa tuottavuutta, mutta vasta 10–20 vuoden viiveellä.' },
    { id: 'perhe', nimi: 'Perhetuet', yksikko: '', min: 40, max: 200, askel: 10, oletus: 100, ohje: 'Voi nostaa syntyvyyttä vähän ja hitaasti.' },
    { id: 'turva', nimi: 'Perusturva', yksikko: '', min: 60, max: 140, askel: 5, oletus: 100, ohje: 'Suojaa pienituloisia, mutta maksaa ja vähentää hieman työllisyyttä.' },
    { id: 'muutto', nimi: 'Nettomaahanmuutto', yksikko: 'hlö/v', min: 0, max: 80000, askel: 5000, oletus: 40000, ohje: 'Kasvattaa työikäisten määrää. Nopea muutos vaatii sopeutumista.' },
    { id: 'alue', nimi: 'Aluetuki', yksikko: '', min: 0, max: 100, askel: 5, oletus: 35, ohje: 'Hidastaa väen keskittymistä kasvukeskuksiin.' },
];

export function defaultPolicy() {
    return Object.fromEntries(POLICIES.map((p) => [p.id, p.oletus]));
}

const sumAges = (h, from, to) => {
    let n = 0;
    for (let a = Math.max(0, from); a <= Math.min(MAX_AGE, to); a++) n += h[a] + h[AGES + a];
    return n;
};

export class Economy {
    /** @param start vaihtoehtohistorian perintö { index, debt, unemployment, flags }; oletus on todellinen vuosi 2024 */
    constructor(data, histogram, rng, start) {
        this.data = data;
        if (!histogram) return;
        this.basePopulation = sumAges(histogram, 0, MAX_AGE);
        this.index0 = start ? start.index : 1;
        /** Talouden koko suhteessa todelliseen vuoteen 2024. */
        this.size = start ? (this.index0 * this.basePopulation) / ((data.series.vakiluku.at(2024) * 1000) / 100) : 1;
        this.flags = start ? start.flags : null;
        const gdp0 = GDP_2024 * this.size;
        this.policy = defaultPolicy();
        this.lastPolicy = { ...this.policy };
        this.debt = (gdp0 * (start ? start.debt : 82.1)) / 100;
        this.gdp = gdp0;
        this.productivity = 1;
        this.unemployment = start ? Math.max(4, start.unemployment + 0.8) : 9.2;
        this.interest = 0.0165;
        this.stock = { koulutus: 100, sote: 100, perhe: 100 };
        this.approval = 52;
        this.habit = { vero: 42, elakeika: 65 };
        this.mood = 4; // uuden hallituksen kuherruskuukausi
        this.spendingShare = 57.6;
        this.incomeTrend = 0.8;
        this.seats = 112;
        this.terms = 0;
        this.lost = null;
        this.sandbox = false;
        this.inPower = 0; // vuosia vallassa ennen tappiota; 0 = hallitus on yhä pystyssä
        this.effects = [];
        this.log = [];
        this.used = [];
        this.nextDecision = 2026 + rng.int(2);
        this.nextShock = 2028 + rng.int(5);
        this.pending = null;
        this.news = [];
        this.newsLog = [];
        this.budget = { elakkeet: 37, sote: 36.5, koulutus: 17, perhe: 7, turva: 14, alue: 1.6, muut: 42.4, korot: 3.7 };
        for (const k of Object.keys(this.budget)) this.budget[k] *= this.size;
        this.revenue = (gdp0 * 53.2) / 100;
        this.spending = (gdp0 * 57.6) / 100;
        this.base = this.measure(histogram);
    }

    static deserialize(data, json) {
        const e = new Economy(data);
        Object.assign(e, structuredClone(json));
        return e;
    }

    serialize() {
        const { data, ...rest } = this;
        return structuredClone(rest);
    }

    /** Väestön tarpeet ja työvoima ikärakenteesta. Yksikkö: agenttia (100 henkeä). */
    measure(h) {
        const ret = this.policy.elakeika;
        const core = sumAges(h, 20, Math.min(64, ret - 1));
        const late = ret > 65 ? sumAges(h, 65, ret - 1) * 0.55 : 0;
        const early = ret < 65 ? sumAges(h, ret, 64) * 0.15 : 0;
        return {
            labour: core + late + early,
            pensioners: sumAges(h, ret, MAX_AGE) + (ret > 65 ? sumAges(h, 65, ret - 1) * 0.35 : 0),
            care: sumAges(h, 0, 64) + sumAges(h, 65, 79) * 2 + sumAges(h, 80, MAX_AGE) * 5.2,
            pupils: sumAges(h, 3, 22),
            children: sumAges(h, 0, 17),
            people: sumAges(h, 0, MAX_AGE),
        };
    }

    /** Voimassa olevien päätösten ja yllätysten yhteisvaikutus tänä vuonna. */
    effect(key, year) {
        let sum = 0;
        for (const e of this.effects) if (e.key === key && year >= e.from && year < e.to) sum += e.value;
        return sum;
    }

    addEffects(effects, year) {
        const lasting = { kasvu: 1, menot: 999, syntyvyys: 999, muutto: 999, alue: 999, tyollisyys: 999, elinika: 999, kuolleisuus: 1 };
        for (const [key, raw] of Object.entries(effects)) {
            const [value, years] = Array.isArray(raw) ? raw : [raw, lasting[key] ?? 1];
            if (key === 'mieliala') this.mood += value;
            else if (key === 'velka') this.debt += value * this.size;
            else this.effects.push({ key, value, from: year, to: year + years });
        }
    }

    regionalSupport() {
        return Math.max(0, Math.min(100, this.policy.alue + this.effect('alue', this.year || 2025)));
    }

    demographicPlan(year) {
        const care = this.stock.sote - 100;
        const years = year - 2024;
        const life = 0.0165 * (1 + care / 60) + this.effect('elinika', year) / 100;
        this.mortality = (this.mortality ?? 1) * (year === this.planned ? 1 : 1 - Math.max(-0.01, life) / (1 + years / 90));
        this.planned = year;
        return {
            tfr: Math.max(0.8, Math.min(2.3, 1.27 + 0.0024 * (this.stock.perhe - 100) + 0.0015 * (this.approval - 50) + this.effect('syntyvyys', year))),
            mortality: this.mortality * (1 + this.effect('kuolleisuus', year) / 100),
            migration: Math.max(-10000, this.policy.muutto + this.effect('muutto', year)),
        };
    }

    gdpPerCapitaIndex(count) {
        return ((this.gdp / (GDP_2024 * this.size)) * this.index0) / ((count || this.basePopulation) / this.basePopulation);
    }

    stepYear(year, stats, rng) {
        const p = this.policy;
        const was = this.lastPolicy;
        this.year = year;
        this.news = [];
        const m = this.measure(stats.pyramid);

        for (const k of ['koulutus', 'sote', 'perhe']) this.stock[k] += (p[k] - this.stock[k]) * (k === 'koulutus' ? 0.07 : 0.14);

        // Työllisyys ja tuotanto
        const shock = this.effect('kasvu', year);
        const structural = 7.4 + 0.22 * (p.vero - 42) + 0.045 * (p.turva - 100) - 0.03 * (this.stock.koulutus - 100) + Math.max(0, p.muutto - 50000) / 25000;
        this.unemployment += (Math.max(3, structural) - this.unemployment) * 0.35 - 0.55 * shock + (rng.next() - 0.5) * 0.5;
        this.unemployment = Math.max(2.5, Math.min(22, this.unemployment));
        const jobs = this.effect('tyollisyys', year);
        const rate = EMPLOYMENT_2024 - 0.008 * (this.unemployment - 8.4) + jobs / 100;
        const growth = 1.0 + 0.022 * (this.stock.koulutus - 100) - 0.045 * (p.vero - 42) - Math.min(0.6, Math.max(0, this.debtRatio() - 100) * 0.004);
        this.productivity *= 1 + growth / 100;
        this.level = (this.level ?? 1) * (1 + shock / 100);
        const before = this.gdp / this.lastPeople;
        this.gdp = GDP_2024 * this.size * (m.labour / this.base.labour) * (rate / EMPLOYMENT_2024) * this.productivity * this.level;
        // Suhdannekuopasta toivutaan osittain
        this.level += (1 - this.level) * 0.12;

        // Julkinen talous, mrd €
        const wage = 1 + 0.88 * (this.productivity - 1);
        const b = this.base;
        this.budget = {
            elakkeet: 37 * (m.pensioners / b.pensioners) * wage,
            sote: 36.5 * (m.care / b.care) * wage * (p.sote / 100),
            koulutus: 17 * (m.pupils / b.pupils) * wage * (p.koulutus / 100),
            perhe: 7 * (m.children / b.children) * wage * (p.perhe / 100),
            turva: (6 + 0.95 * this.unemployment) * (m.people / b.people) * wage * (p.turva / 100),
            alue: 0.045 * p.alue * wage,
            muut: 42.4 * (0.35 * (m.people / b.people) * wage + 0.65 * (this.gdp / (GDP_2024 * this.size))) + this.effect('menot', year) * wage,
        };
        for (const k of Object.keys(this.budget)) this.budget[k] *= this.size;
        const target = Math.min(0.055, 0.026 + Math.max(0, this.debtRatio() - 90) * 0.0002);
        this.interest += (target - this.interest) * 0.12;
        this.budget.korot = this.debt * this.interest;
        const spending = Object.values(this.budget).reduce((s, v) => s + v, 0);
        const revenue = (this.gdp * (p.vero + OTHER_REVENUE)) / 100;
        this.revenue = revenue;
        this.spending = spending;
        this.debt = Math.max(0, this.debt * (1 - 0.018) + spending - revenue);
        this.spendingShare = (spending / this.gdp) * 100;

        // Kannatus
        const perCapita = this.gdp / m.people;
        const net = before ? ((perCapita * (100 - p.vero)) / (before * (100 - was.vero)) - 1) * 100 : 0.8;
        this.lastPeople = m.people;
        this.incomeTrend += (net - this.incomeTrend) * 0.4;
        this.mood -= Math.max(0, p.elakeika - was.elakeika) * 4 + Math.max(0, was.elakeika - p.elakeika) * -1.5;
        this.mood -= Math.max(0, was.sote - p.sote) * 0.25 + Math.max(0, was.turva - p.turva) * 0.18 + Math.max(0, was.koulutus - p.koulutus) * 0.12;
        this.mood *= 0.72;
        // Ihmiset tottuvat: uusi verotus tai eläkeikä harmittaa eniten ensimmäisinä vuosina
        const h = this.habit;
        h.vero += (p.vero - h.vero) * 0.12;
        h.elakeika += (p.elakeika - h.elakeika) * 0.12;
        const goal = 51.5
            + 3.6 * (this.incomeTrend - 0.6)
            + 0.24 * (p.sote - 100) + 0.1 * (p.koulutus - 100) + 0.1 * (p.turva - 100) + 0.05 * (p.perhe - 100) + 0.04 * (p.alue - 35)
            - 1.3 * (p.vero - h.vero) - 0.5 * (h.vero - 42) - 1.6 * (p.elakeika - h.elakeika) - 0.35 * (h.elakeika - 65)
            - 1.1 * (this.unemployment - 7.5)
            - 0.13 * Math.max(0, this.debtRatio() - 90) - 0.15 * Math.max(0, 25 - this.debtRatio())
            - 0.12 * Math.max(0, p.muutto - 50000) / 1000
            - Math.min(3.5, this.terms * 0.6)
            + this.mood;
        this.approval += (goal - this.approval) * 0.4 + (rng.next() - 0.5) * 2;
        this.approval = Math.max(3, Math.min(90, this.approval));
        if (this.sandbox && this.debtRatio() > 250) {
            // Hiekkalaatikossa peli jatkuu velkajärjestelyn kautta
            this.debt = this.gdp * 1.2;
            this.mood -= 15;
            this.news.push({ tyyppi: 'yllatys', vuosi: year, otsikko: 'Velkajärjestely', teksti: 'Velkojat leikkaavat saataviaan, ja valtio aloittaa alusta.', vakava: true });
        }
        this.lastPolicy = { ...p };

        if (this.debtRatio() > 200 && !this.lost && !this.sandbox) {
            this.lost = { vuosi: year, syy: 'velka' };
        } else if (year >= 2027 && (year - 2027) % 4 === 0) this.election(year, rng);

        this.scheduleEvents(year + 1, rng);
        this.newsLog.push(...this.news);
    }

    election(year, rng) {
        this.seats = Math.max(30, Math.min(170, Math.round(100 + (this.approval - ELECTION_LINE) * 1.7 + rng.gauss() * 3)));
        const won = this.seats >= 101;
        this.news.push({ tyyppi: 'vaalit', vuosi: year, paikat: this.seats, voitto: won });
        if (won) this.terms++;
        else if (this.sandbox) this.terms = 0;
        else this.lost = { vuosi: year, syy: 'vaalit' };
    }

    /** Jatka tappion jälkeen ilman vaaleja. Hallituskausi jää siihen, mihin se päättyi. */
    continueAfterLoss() {
        this.inPower = this.lost.vuosi - 2024;
        this.lost = null;
        this.sandbox = true;
    }

    scheduleEvents(year, rng) {
        if (this.pending || this.lost || year > 2097) return;
        if (year >= this.nextDecision) {
            const free = this.data.decisions.filter((d) => !this.used.includes(d.id) && (!this.flags || holds(d.ehto, (key) => this.flags[key])) && (!d.alkaen || year >= d.alkaen));
            if (free.length) {
                this.pending = free[rng.int(free.length)].id;
                this.used.push(this.pending);
            }
            this.nextDecision = year + 3 + rng.int(3);
        } else if (year >= this.nextShock) {
            const shock = this.data.shocks[rng.int(this.data.shocks.length)];
            this.addEffects(shock.vaikutus, year);
            this.news.push({ tyyppi: 'yllatys', vuosi: year, otsikko: shock.otsikko, teksti: shock.teksti, vakava: shock.vakava });
            this.nextShock = year + 5 + rng.int(6);
        }
    }

    decide(option) {
        const card = this.data.decisions.find((d) => d.id === this.pending);
        if (!card) return;
        const choice = card.vaihtoehdot[option];
        this.addEffects(choice.vaikutus, this.year + 1);
        this.log.push({ vuosi: this.year + 1, otsikko: card.otsikko, valinta: choice.nimi });
        this.pending = null;
    }

    debtRatio() {
        return (this.debt / this.gdp) * 100;
    }

    record() {
        return {
            gdp: this.gdp, gdpIndex: this.gdpPerCapitaIndex(this.lastPeople), unemployment: this.unemployment,
            tax: this.policy.vero, spending: this.spendingShare, debt: this.debtRatio(), approval: this.approval,
        };
    }

    /** Loppuarvosana kouluasteikolla 4–10. */
    grade(stats, start) {
        const clamp = (v) => Math.max(0, Math.min(1, v));
        const years = Math.max(1, stats.year - 2024);
        const growth = (Math.pow(this.record().gdpIndex / this.index0, 1 / years) - 1) * 100;
        const outside = (s) => 1 - s.centres;
        const inPower = this.inPower || (this.lost?.vuosi ?? stats.year) - 2024;
        const parts = [
            { nimi: 'Elintaso', arvo: clamp((growth + 0.2) / 1.5), selite: `${growth.toFixed(1).replace('.', ',')} % kasvua vuodessa` },
            { nimi: 'Julkinen talous', arvo: clamp((160 - this.debtRatio()) / 110), selite: `velka ${Math.round(this.debtRatio())} % BKT:stä` },
            { nimi: 'Väestö', arvo: clamp((88 - stats.dependency) / 34), selite: `huoltosuhde ${Math.round(stats.dependency)}` },
            { nimi: 'Hyvinvointi', arvo: clamp((this.stock.sote * 0.45 + this.policy.turva * 0.3 + this.stock.koulutus * 0.25 - 65) / 55), selite: `elinajanodote ${stats.lifeExpectancy.toFixed(1).replace('.', ',')} v` },
            { nimi: 'Koko maa', arvo: clamp(1 - (outside(start) - outside(stats)) / 0.3), selite: `${Math.round(outside(stats) * 100)} % asuu kasvukeskusten ulkopuolella` },
            { nimi: 'Hallituskausi', arvo: clamp(inPower / 76), selite: `${inPower} vuotta vallassa` },
        ];
        // Lyhyt hallituskausi ei riitä hyvään arvosanaan, vaikka maa olisi vielä kunnossa
        const tenure = parts[5].arvo;
        const mean = (parts.slice(0, 5).reduce((s, x) => s + x.arvo, 0) / 5) * (0.35 + 0.65 * tenure);
        return { osat: parts.map((x) => ({ ...x, arvosana: Math.round(4 + 6 * x.arvo) })), arvosana: Math.round((4 + 6 * mean) * 2) / 2 };
    }
}
