/**
 * Asutusmalli: missä ihmiset asuvat ja minne he muuttavat.
 * Paikka on joko kaupunki tai maakunnan maaseutu (kaikki muu kuin mallin kaupungit).
 */
import { Series } from './series.js';

const CELL = 0.5; // km
const W = 830;
const H = 1230;
const COLS = W / CELL;
const ROWS = H / CELL;

const GROWTH_CENTRES = new Set(['Helsinki', 'Espoo', 'Vantaa', 'Tampere', 'Turku', 'Oulu', 'Jyväskylä', 'Kuopio']);
const CEDED = new Set(['Luovutettu Karjala', 'Petsamo']);

/** ETRS-TM35FIN (Krügerin sarja), palauttaa kartan kilometrit kuten tools/build_map.py. */
export function project(lat, lon) {
    const f = 1 / 298.257222101;
    const n = f / (2 - f);
    const A = (6378137 / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
    const alpha = [n / 2 - (2 / 3) * n ** 2 + (5 / 16) * n ** 3, (13 / 48) * n ** 2 - (3 / 5) * n ** 3, (61 / 240) * n ** 3];
    const phi = (lat * Math.PI) / 180;
    const lam = ((lon - 27) * Math.PI) / 180;
    const e = Math.sqrt(f * (2 - f));
    const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
    const xi = Math.atan2(t, Math.cos(lam));
    const eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let N = xi;
    let E = eta;
    alpha.forEach((a, i) => {
        const k = 2 * (i + 1);
        N += a * Math.sin(k * xi) * Math.cosh(k * eta);
        E += a * Math.cos(k * xi) * Math.sinh(k * eta);
    });
    return [(500000 + 0.9996 * A * E) / 1000 - 40, 7810 - (0.9996 * A * N) / 1000];
}

function fillRing(ring, paint) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 1; i < ring.length; i += 2) {
        minY = Math.min(minY, ring[i]);
        maxY = Math.max(maxY, ring[i]);
    }
    const r0 = Math.max(0, Math.floor(minY / 10 / CELL));
    const r1 = Math.min(ROWS - 1, Math.ceil(maxY / 10 / CELL));
    const xs = [];
    for (let row = r0; row <= r1; row++) {
        const y = (row + 0.5) * CELL * 10;
        xs.length = 0;
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
            const y0 = ring[i + 1];
            const y1 = ring[j + 1];
            if (y0 > y !== y1 > y) xs.push(ring[i] + ((y - y0) / (y1 - y0)) * (ring[j] - ring[i]));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const c0 = Math.max(0, Math.ceil(xs[k] / 10 / CELL - 0.5));
            const c1 = Math.min(COLS - 1, Math.floor(xs[k + 1] / 10 / CELL - 0.5));
            for (let c = c0; c <= c1; c++) paint(row * COLS + c);
        }
    }
}

export class Settlement {
    constructor(data) {
        const { map, places } = data;
        this.total = data.series.vakiluku;
        this.regionNames = [...map.maakunnat.map((m) => m.nimi), 'Luovutettu Karjala', 'Petsamo'];
        const shapes = [...map.maakunnat, ...map.luovutetut.filter((l) => CEDED.has(l.nimi))];

        // Rasteri: 0 = vesi tai ulkomaat, muuten maakunnan indeksi + 1
        this.grid = new Uint8Array(COLS * ROWS);
        const byName = new Map(shapes.map((s) => [s.nimi, s]));
        this.regionNames.forEach((name, i) => {
            for (const ring of byName.get(name).renkaat) fillRing(ring, (c) => { this.grid[c] = i + 1; });
        });
        const land = this.grid.slice();
        for (const ring of map.jarvet) fillRing(ring, (c) => { this.grid[c] = 0; });
        for (const ring of map.saaret) fillRing(ring, (c) => { this.grid[c] = land[c]; });

        this.regions = this.regionNames.map((name) => {
            const shape = byName.get(name);
            const box = [Infinity, Infinity, -Infinity, -Infinity];
            for (const ring of shape.renkaat) {
                for (let i = 0; i < ring.length; i += 2) {
                    box[0] = Math.min(box[0], ring[i] / 10);
                    box[1] = Math.min(box[1], ring[i + 1] / 10);
                    box[2] = Math.max(box[2], ring[i] / 10);
                    box[3] = Math.max(box[3], ring[i + 1] / 10);
                }
            }
            let sum = 0;
            const towns = shape.taajamat.map(([x, y, w]) => ({ x, y, cum: (sum += 12 + w) }));
            return { name, box, towns, total: sum, series: new Series(places.maakunnat[name]) };
        });

        this.places = places.kaupungit.map((c) => {
            const [x, y] = project(c.lat, c.lon);
            return {
                name: c.nimi, city: true, region: this.regionNames.indexOf(c.maakunta), x, y,
                series: new Series(c.vaki), ceded: CEDED.has(c.maakunta), centre: GROWTH_CENTRES.has(c.nimi), radius: 2,
            };
        });
        this.cityCount = this.places.length;
        this.regions.forEach((r, i) => {
            this.places.push({ name: r.name, city: false, region: i, ceded: CEDED.has(r.name), centre: false });
        });
        this.share = new Float64Array(this.places.length);
        this.drift = new Float64Array(this.places.length).fill(1);
        /** Pelaa toisin: paikan vetovoima suhteessa todelliseen, ja tavoite, jota kohti se liikkuu. */
        this.weight = new Float64Array(this.places.length).fill(1);
        this.weightGoal = new Float64Array(this.places.length).fill(1);
        this.resetTerritory();
    }

    /** Luovutetut alueet: kuinka suuri osa alueen väestä asuu siellä (0 = ei kuulu Suomeen). */
    resetTerritory() {
        this.hold = { karjala: 0, petsamo: 0 };
        this.held = { karjala: false, petsamo: false };
    }

    territoryOf(place) {
        return !place.ceded ? null : this.regionNames[place.region] === 'Petsamo' ? 'petsamo' : 'karjala';
    }

    onLand(x, y, region = -1) {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const v = this.grid[Math.floor(y / CELL) * COLS + Math.floor(x / CELL)];
        return region < 0 ? v > 0 : v === region + 1;
    }

    /** Maakunnan indeksi pisteessä tai -1. */
    regionAt(x, y) {
        if (x < 0 || y < 0 || x >= W || y >= H) return -1;
        return this.grid[Math.floor(y / CELL) * COLS + Math.floor(x / CELL)] - 1;
    }

    /** Laskee kunkin paikan tavoiteosuuden väestöstä annettuna vuonna. */
    update(year) {
        const { places, regions, share } = this;
        const y = Math.min(year, 2024);
        const rural = regions.map((r) => r.series.at(y));
        // Luovutettujen alueiden väki tunnetaan tarkasti; muu väestö jaetaan suhteessa
        const total = this.total.at(y);
        let cededShare = 0;
        let sum = 0;
        places.forEach((p, i) => {
            let v;
            if (p.city) {
                v = p.series.at(y);
                rural[p.region] -= v;
                p.radius = 1.4 + 0.3 * Math.sqrt(v);
            } else {
                v = Math.max(0.2, rural[p.region]);
            }
            if (p.ceded) {
                share[i] = (v * this.hold[this.territoryOf(p)]) / total;
                cededShare += share[i];
            } else {
                share[i] = v * this.drift[i] * this.weight[i];
                sum += share[i];
            }
        });
        places.forEach((p, i) => { if (!p.ceded) share[i] *= (1 - cededShare) / sum; });
    }

    advanceWeights() {
        for (let i = 0; i < this.weight.length; i++) this.weight[i] += (this.weightGoal[i] - this.weight[i]) * 0.06;
    }

    /** Tulevaisuudessa kasvukeskukset vetävät väkeä; aluepolitiikka hidastaa keskittymistä. */
    advanceDrift(regionalSupport) {
        const pull = (100 - regionalSupport) / 65;
        this.places.forEach((p, i) => {
            const g = p.city ? (p.centre ? 0.007 : -0.0015) : -0.009;
            this.drift[i] *= 1 + g * pull;
        });
    }

    /** Arpoo asuinpaikan koordinaatit. Tulos kirjoitetaan taulukkoon out. */
    sample(placeIndex, rng, out) {
        const p = this.places[placeIndex];
        if (p.city) {
            for (let k = 0; k < 14; k++) {
                const spread = rng.next() < 0.7 ? 0.55 : 1.15;
                const x = p.x + rng.gauss() * p.radius * spread;
                const y = p.y + rng.gauss() * p.radius * spread * 0.85;
                if (this.onLand(x, y)) { out[0] = x; out[1] = y; return; }
            }
            out[0] = p.x; out[1] = p.y;
            return;
        }
        const r = this.regions[p.region];
        const north = r.name === 'Lappi' || r.name === 'Petsamo';
        for (let k = 0; k < 40; k++) {
            let x;
            let y;
            if (r.towns.length && rng.next() < (north ? 0.88 : 0.66)) {
                const pick = rng.next() * r.total;
                const town = r.towns.find((t) => t.cum >= pick) || r.towns[0];
                const sigma = north ? 9 : 5.5;
                x = town.x + rng.gauss() * sigma;
                y = town.y + rng.gauss() * sigma;
            } else {
                x = r.box[0] + rng.next() * (r.box[2] - r.box[0]);
                y = r.box[1] + rng.next() * (r.box[3] - r.box[1]);
            }
            if (this.onLand(x, y, p.region)) { out[0] = x; out[1] = y; return; }
        }
        const t = r.towns[0];
        out[0] = t ? t.x : (r.box[0] + r.box[2]) / 2;
        out[1] = t ? t.y : (r.box[1] + r.box[3]) / 2;
    }
}
