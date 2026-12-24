/**
 * Sodat, vallityöt ja evakkomatkat: keitä on poissa kotoa, missä he ovat ja kuinka moni kaatuu.
 * Aikaleima on kuukausien määrä: vuosi * 12 + kuukausi (0–11). Kartan koordinaatit ovat kilometrejä.
 */
import { hash01 } from './rng.js';
import { project } from './settlement.js';

export const stamp = (text) => {
    const [y, m = 1] = String(text).split('-').map(Number);
    return y * 12 + m - 1;
};

/** Avainkuvat [[aika, arvo], ...] aikajärjestyksessä. */
const frames = (object, map = (v) => v) => Object.entries(object || {}).map(([k, v]) => [stamp(k), map(v)]).sort((a, b) => a[0] - b[0]);

function bracket(list, t) {
    let i = 0;
    while (i + 1 < list.length && list[i + 1][0] <= t) i++;
    const a = list[i];
    const b = list[i + 1];
    return b && t > a[0] ? [a[1], b[1], (t - a[0]) / (b[0] - a[0])] : [a[1], a[1], 0];
}

/** Lukee data/wars.json-tiedoston: perii pohjan, projisoi linjat ja muuttaa ajat aikaleimoiksi. */
export function parseWars(json) {
    const raw = new Map();
    return json.sodat.map((entry, index) => {
        const { historia: _, ...inherited } = raw.get(entry.pohja) || {};
        const s = { ...inherited, ...entry };
        raw.set(entry.id, s);
        return {
            id: s.id, index, nimi: s.nimi, laji: s.laji, selite: s.selite || 'rintamalla', historia: Boolean(s.historia),
            ryhma: s.ryhma || 'sotilaat', molemmat: Boolean(s.molemmat),
            from: stamp(s.alku), to: stamp(s.loppu),
            tempo: frames(s.tahti),
            strength: frames(s.vahvuus),
            losses: new Map(frames(s.tappiot)),
            front: frames(s.rintama, (lines) => lines.map((line) => line.map(([lat, lon]) => project(lat, lon)))),
            paino: s.paino || null, kasauma: s.kasauma || null,
            targets: (s.kohteet || []).map(([lat, lon, w]) => [...project(lat, lon), w]),
        };
    });
}

/** Yhtä aikaa poissa olevien määrä (henkeä). */
export function strengthAt(war, t) {
    if (!war.strength.length || t < war.from || t >= war.to) return 0;
    const [a, b, k] = bracket(war.strength, t);
    return a + (b - a) * k;
}

/** Kuukautta sekunnissa, kun nopeus on 1×; null jos sota ei hidasta aikaa. */
export function tempoAt(war, t) {
    if (!war.tempo.length || t < war.from || t >= war.to) return null;
    return bracket(war.tempo, t)[0];
}

/** Rintamalinjat hetkellä t; t voi olla murtoluku, jolloin linja liikkuu pehmeästi. */
export function frontAt(war, t) {
    if (!war.front.length || t < war.from || t >= war.to) return [];
    const [a, b, k] = bracket(war.front, t);
    return a.map((line, i) => line.map(([x, y], j) => [x + (b[i][j][0] - x) * k, y + (b[i][j][1] - y) * k]));
}

/** Yhden ihmisen paikka joukoissa. Sama ihminen pysyy samassa kohdassa linjaa, vaikka linja siirtyy. */
export function postOf(war, lines, id, homeY, out) {
    const u = hash01(id, 71);
    const v = hash01(id, 72);
    const w = hash01(id, 73);
    if (!lines.length) {
        let sum = 0;
        for (const p of war.targets) sum += p[2];
        let r = u * sum;
        const place = war.targets.find((p) => (r -= p[2]) <= 0) || war.targets[0];
        const spread = war.laji === 'tyomaa' ? 5 : 26;
        const angle = v * Math.PI * 2;
        const far = Math.sqrt(w) * spread;
        out[0] = place[0] + Math.cos(angle) * far;
        out[1] = place[1] + Math.sin(angle) * far * 0.8;
        return;
    }
    let which = 0;
    if (lines.length > 1) {
        let r = u;
        const weights = war.paino || lines.map(() => 1 / lines.length);
        while (which < lines.length - 1 && (r -= weights[which]) > 0) which++;
    }
    const line = lines[which];
    const lengths = [0];
    for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const goal = v ** (war.kasauma?.[which] ?? 1) * lengths[lengths.length - 1];
    let i = 1;
    while (i < line.length - 1 && lengths[i] < goal) i++;
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    const len = Math.max(0.01, lengths[i] - lengths[i - 1]);
    const k = Math.max(0, Math.min(1, (goal - lengths[i - 1]) / len));
    const x = ax + (bx - ax) * k;
    const y = ay + (by - ay) * k;
    // Omat joukot ovat kulkusuunnan oikealla puolella; sisällissodassa puolen ratkaisee kotiseutu
    const side = war.molemmat && homeY < y ? -1 : 1;
    const depth = side * (3 + 17 * w * w);
    out[0] = x - ((by - ay) / len) * depth;
    out[1] = y + ((bx - ax) / len) * depth;
}
