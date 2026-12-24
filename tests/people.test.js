import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationEngine } from '../src/core/engine.js';
import { workOf } from '../src/ui/people.js';
import { data, runTo } from './helpers.js';

test('torppareita on ennen torpparivapautusta mutta ei sen jälkeen', () => {
    const engine = runTo(new SimulationEngine(data), 1905);
    const crofters = () => {
        let n = 0;
        for (let i = 0; i < engine.count; i++) if (/torppari/.test(workOf(engine, i))) n++;
        return n;
    };
    assert.ok(crofters() > 500, `1905: ${crofters()}`);
    runTo(engine, 1930);
    assert.equal(crofters(), 0);
});
