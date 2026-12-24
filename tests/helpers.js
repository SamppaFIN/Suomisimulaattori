import fs from 'node:fs/promises';
import { loadData } from '../src/services/data_service.js';

export const readJson = async (name) => JSON.parse(await fs.readFile(new URL(`../data/${name}.json`, import.meta.url)));
export const data = await loadData(readJson);

export function runTo(engine, year) {
    while (engine.year < year) engine.tick();
    return engine;
}

export const near = (actual, expected, tolerance) => Math.abs(actual - expected) <= tolerance * Math.abs(expected);
