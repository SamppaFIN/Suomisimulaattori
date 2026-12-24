/** Lataa data-kansion tiedostot. Node-testit antavat oman lukufunktion fetchin tilalle. */
import { Series } from '../core/series.js';
import { parseWars } from '../core/war.js';

const FILES = ['map', 'history', 'places', 'events', 'decisions', 'wars', 'crossroads'];

async function fetchJson(name) {
    const response = await fetch(new URL(`../../data/${name}.json`, import.meta.url));
    if (!response.ok) throw new Error(`data/${name}.json: ${response.status}`);
    return response.json();
}

export async function loadData(read = fetchJson) {
    const [map, history, places, events, decisions, wars, crossroads] = await Promise.all(FILES.map((f) => read(f)));
    const series = {};
    for (const [key, value] of Object.entries(history)) {
        if (typeof value === 'object') series[key] = new Series(value);
    }
    return {
        map,
        series,
        wars: parseWars(wars),
        crossroads,
        places,
        eras: events.aikakaudet,
        events: events.tapahtumat,
        decisions: decisions.paatokset,
        shocks: decisions.yllatykset,
    };
}

export function eraOf(eras, year) {
    let current = eras[0];
    for (const era of eras) if (year >= era.vuosi) current = era;
    return current;
}
