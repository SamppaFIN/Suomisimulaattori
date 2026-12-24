import test from 'node:test';
import { exploreAll } from './branching.js';

test('1800-luvun ja Ruotsin haaran vaihtoehdot pelautuvat ehjinä', () => {
    exploreAll(1808, ['viapori', 'vanha_suomi', 'turku', 'rautatie', 'nalka', 'torpparit', 'asevelvollisuus', 'unioni', 'aanioikeus', 'maailmansota', 'puolueeton1914']);
});
