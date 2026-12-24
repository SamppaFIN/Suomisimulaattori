import test from 'node:test';
import { exploreAll } from './branching.js';

test('kesän 1944 ja rauhan ajan vaihtoehdot pelautuvat ehjinä', () => {
    exploreAll(1944, ['kevat1944', 'kesa1944', 'lappi1944', 'marshall', 'maaltamuutto', 'kasino', 'eu', 'euro', 'nokia', 'korona', 'nato']);
});
