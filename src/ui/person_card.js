/** Seuratun ihmisen kortti ja elämänkaari. */
import { SECTOR, STATUS } from '../core/engine.js';
import { fmt } from '../render/charts.js';
import { birthYear, nameOf, placeOf, workOf } from './people.js';
import { lowerFirst } from './text.js';

const $ = (id) => document.getElementById(id);

export class PersonCard {
    constructor(engine, view, { onChange }) {
        this.engine = engine;
        this.view = view;
        this.onChange = onChange;
        this.life = [];
        engine.onTracked = (e) => this.event(e);
        $('ihminen-sulje').addEventListener('click', () => this.clear());
        $('i-uusi').addEventListener('click', () => this.random());
    }

    get active() {
        return !$('ihminen').hidden;
    }

    /** Valitsee nuoren ihmisen, jotta elämää on seurattavana. */
    random() {
        const { engine } = this;
        let best = -1;
        for (let k = 0; k < 400; k++) {
            const i = Math.floor(Math.random() * engine.count);
            best = i;
            if (engine.age[i] >= 1 && engine.age[i] <= 22) break;
        }
        this.follow(best);
    }

    follow(i) {
        const { engine } = this;
        if (i < 0) return;
        engine.trackedId = engine.id[i];
        this.dead = false;
        this.name = nameOf(engine, i);
        this.born = birthYear(engine, i);
        const abroad = engine.foreign[i];
        const home = placeOf(engine, engine.place[i]);
        this.life = engine.age[i] ? [[this.born, abroad ? 'syntyi ulkomailla' : 'syntyi'], [engine.year, `koti: ${home}`]] : [[this.born, `syntyi: ${home}`]];
        this.sector = engine.sector[i];
        this.status = engine.status[i];
        $('ihminen').hidden = false;
        this.update();
        this.onChange();
    }

    clear() {
        this.engine.trackedId = 0;
        this.view.marker = null;
        $('ihminen').hidden = true;
        this.onChange();
    }

    event({ type, index, year, place }) {
        if (type === 'muutto') this.life.push([year, `muutti: ${placeOf(this.engine, place)}`]);
        const war = this.engine.data.wars[this.engine.away[index] - 1];
        if (type === 'rintamalle') this.life.push([year, `lähti rintamalle: ${lowerFirst(war.nimi)}`]);
        if (type === 'vallityo') this.life.push([year, 'lähti vallitöihin']);
        if (type === 'sotalapsi') this.life.push([year, 'lähti sotalapseksi Ruotsiin']);
        if (type === 'evakko') this.life.push([year, 'lähti evakkoon Lapista']);
        if (type === 'kotiin') this.life.push([year, `palasi: ${placeOf(this.engine, place)}`]);
        if (type === 'kuolema' || type === 'kaatui') {
            const cause = this.engine.data.wars[this.engine.lastWar]?.nimi;
            this.life.push([year, type === 'kaatui' ? `kuoli: ${lowerFirst(cause || 'sota')}` : 'kuoli']);
            this.dead = true;
            this.deadText = `Eli ${year - this.born}-vuotiaaksi. Viimeinen kotipaikka: ${placeOf(this.engine, this.engine.place[index])}.`;
            this.engine.trackedId = 0;
            this.view.marker = null;
            this.render();
        }
    }

    update() {
        const { engine } = this;
        if (!this.active || this.dead) return;
        const i = engine.indexOf(engine.trackedId);
        if (i < 0) {
            this.clear();
            return;
        }
        this.view.marker = { x: engine.x[i], y: engine.y[i], px: engine.px[i], py: engine.py[i], movedAt: engine.movedAt[i] };
        const status = engine.status[i];
        const sector = engine.sector[i];
        const { year } = engine;
        // Kelaus taaksepäin: tulevat tapahtumat eivät ole vielä sattuneet
        this.life = this.life.filter(([y], k) => k === 0 || y <= year);
        if (status !== this.status || (sector !== this.sector && sector !== SECTOR.NONE)) {
            if (status === STATUS.EMPLOYED) this.life.push([year, `työ: ${workOf(engine, i)}`]);
            else if (status === STATUS.UNEMPLOYED) this.life.push([year, 'jäi työttömäksi']);
            else if (status === STATUS.PENSIONER) this.life.push([year, year < 1957 ? 'jäi pois töistä' : 'jäi eläkkeelle']);
            this.status = status;
            this.sector = sector;
        }
        this.age = engine.age[i];
        const war = engine.data.wars[engine.away[i] - 1];
        const income = engine.income(i);
        this.text = `${this.age} v, ${workOf(engine, i)}. ${war ? `Nyt ${war.selite.replace('sotalasta', 'sotalapsena').replace('evakkoa Lapista', 'evakossa')}, koti ${placeOf(engine, engine.place[i])}` : placeOf(engine, engine.place[i])}.${income > 0 ? ` Tulot noin ${fmt.int(Math.round(income / 10) * 10)} €/kk nykyrahassa.` : ''}`;
        this.render();
    }

    render() {
        $('i-nimi').textContent = this.name;
        $('i-kuvaus').textContent = this.dead ? this.deadText : this.text;
        const key = `${this.life.length}/${this.life[this.life.length - 1]}/${this.name}`;
        if (key === this.key) return;
        this.key = key;
        $('i-elama').replaceChildren(...this.life.map(([year, text]) => {
            const li = document.createElement('li');
            const b = document.createElement('b');
            b.textContent = year;
            const span = document.createElement('span');
            span.textContent = text;
            li.append(b, span);
            return li;
        }));
        $('i-elama').scrollTop = 1e6;
    }
}
