/** Ikäryhmittäinen kuolevuus ja hedelmällisyys eri aikakausina. */
import { Series } from './series.js';

export const MAX_AGE = 109;

const child = new Series({ 1800: 0.03, 1870: 0.026, 1900: 0.017, 1930: 0.006, 1950: 0.0015, 1980: 0.0004, 2024: 0.00012 });
const adult = new Series({ 1800: 0.008, 1900: 0.0065, 1930: 0.0045, 1950: 0.0018, 1980: 0.0009, 2024: 0.0004 });
const old60 = new Series({ 1800: 0.036, 1900: 0.028, 1950: 0.02, 1980: 0.0125, 2000: 0.0085, 2024: 0.0062 });
const slope = new Series({ 1800: 0.085, 1900: 0.088, 1950: 0.094, 1980: 0.1, 2024: 0.112 });
const sexGap = new Series({ 1800: 1.07, 1900: 1.1, 1950: 1.45, 1975: 1.7, 2000: 1.5, 2024: 1.35 });
const motherAge = new Series({ 1800: 31, 1940: 30, 1970: 26.5, 2000: 30, 2024: 31.5 });

/** Kuolemantodennäköisyys vuodessa. sex: 0 nainen, 1 mies. */
export function baseMortality(age, sex, year, infant) {
    if (age === 0) return infant;
    if (age >= 105) return 0.6;
    const y = Math.min(year, 2024);
    let q = adult.at(y) + old60.at(y) * Math.exp(slope.at(y) * (age - 60));
    if (age < 15) q = adult.at(y) * 0.3 + child.at(y) * Math.exp(-0.28 * (age - 1));
    if (age >= 15) {
        const gap = Math.sqrt(sexGap.at(y));
        q *= sex ? gap : 1 / gap;
    }
    return Math.min(0.6, q);
}

/** Taulukko kaikille i'ille: [nainen 0..109, mies 0..109]. */
export function mortalityTable(year, infant) {
    const table = new Float64Array((MAX_AGE + 1) * 2);
    for (let sex = 0; sex < 2; sex++) {
        for (let a = 0; a <= MAX_AGE; a++) table[sex * (MAX_AGE + 1) + a] = baseMortality(a, sex, year, infant);
    }
    return table;
}

export function lifeExpectancy(table) {
    let sum = 0;
    for (let sex = 0; sex < 2; sex++) {
        let alive = 1;
        let years = 0;
        for (let a = 0; a <= MAX_AGE; a++) {
            const q = Math.min(1, table[sex * (MAX_AGE + 1) + a]);
            years += alive * (1 - q * (a === 0 ? 0.8 : 0.5));
            alive *= 1 - q;
        }
        sum += years / 2;
    }
    return sum;
}

/** Hedelmällisyyden ikäjakauma, summa = 1. */
export function fertilityShape(year) {
    const mean = motherAge.at(year);
    const shape = new Float64Array(50);
    let sum = 0;
    for (let a = 15; a < 50; a++) sum += shape[a] = Math.exp(-(((a - mean) / 7.2) ** 2));
    for (let a = 15; a < 50; a++) shape[a] /= sum;
    return shape;
}
