import test from 'node:test';
import { exploreAll } from './branching.js';

test('talvisodan ja kesän 1941 vaihtoehdot pelautuvat ehjinä', () => {
    exploreAll(1934, ['linnoitus', 'pohjola', 'vaatimukset', 'maaliskuu1940', 'kesa1941', 'kauttakulku'], { rounds: 40, until: 1950 });
});
