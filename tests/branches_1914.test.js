import test from 'node:test';
import { exploreAll } from './branching.js';

test('itsenäistymisen ja neuvostohaaran vaihtoehdot pelautuvat ehjinä', () => {
    exploreAll(1914, ['kesa1917', 'itsenaisyys', 'kaartit', 'vangit', 'kuningas', 'tartto', 'linnoitus', 'pohjola', 'sapset', 'vapaus']);
});
