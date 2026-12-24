/** Pelaa toisin -moodin näkymät: käännekohdan kortti, seuraukset, vertailu todelliseen ja valintojen lista. */
import { FOCUSES } from '../core/world.js';
import { fmt } from '../render/charts.js';
import { radioGroup } from './radio.js';
import { lowerFirst } from './text.js';

const $ = (id) => document.getElementById(id);
const MONTHS = 'tammikuu helmikuu maaliskuu huhtikuu toukokuu kesäkuu heinäkuu elokuu syyskuu lokakuu marraskuu joulukuu'.split(' ');
const GDP_PER_CAPITA_2024 = 49100;

const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
};
const euros = (r) => `${fmt.int(Math.round((r.gdpIndex * GDP_PER_CAPITA_2024) / 100) * 100)} €`;

export class Alternative {
    /** @param on { decide, continue, redo, focus, rush } */
    constructor(engine, on) {
        this.engine = engine;
        this.on = on;
        $('painopiste').append(...FOCUSES.map((f, i) => {
            const b = el('button', f.nimi);
            b.type = 'button';
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', i === 0);
            b.dataset.id = f.id;
            return b;
        }));
        this.focus = radioGroup($('painopiste'), (b) => {
            on.focus(b.dataset.id);
            this.paintFocus();
        });
    }

    paintFocus() {
        const { focus } = this.engine.world;
        this.focus.mark(this.focus.buttons.find((b) => b.dataset.id === focus));
        $('painopiste-selite').textContent = FOCUSES.find((f) => f.id === focus).selite;
    }

    // ---------- Käännekohdan kortti ----------

    showCard() {
        const card = this.engine.world?.card();
        if (!card) return false;
        const [y, m] = card.aika.split('-').map(Number);
        $('d-laji').hidden = false;
        $('d-laji').textContent = `Käännekohta, ${MONTHS[m - 1]} ${y}`;
        $('d-otsikko').textContent = card.otsikko;
        $('d-teksti').textContent = card.teksti;
        $('d-vaihtoehdot').replaceChildren(...card.vaihtoehdot.map((o) => {
            const button = el('button');
            button.type = 'button';
            button.dataset.indeksi = o.indeksi;
            button.append(el('b', o.nimi), el('span', o.seuraus));
            if (o.historia) button.append(el('span', 'Näin kävi oikeasti', 'oikeasti'));
            if (o.onni !== null) button.append(el('span', `Onnistuu ${Math.round(o.onni * 100)} %:n todennäköisyydellä`, 'onni'));
            button.addEventListener('click', () => {
                const result = this.on.decide(o.indeksi);
                if (result.historia) {
                    $('paatos').hidden = true;
                    this.on.continue();
                } else this.showResult(result);
            });
            return button;
        }));
        $('paatos').hidden = false;
        $('paatos').scrollTop = 0;
        return true;
    }

    showResult(result) {
        $('d-laji').hidden = false;
        $('d-laji').textContent = result.valinta;
        $('d-otsikko').textContent = result.onnistui === null ? 'Historia kääntyy' : result.onnistui ? 'Se onnistui' : 'Se epäonnistui';
        $('d-teksti').textContent = result.teksti;
        const next = el('button', 'Jatka', 'ensisijainen');
        next.type = 'button';
        next.addEventListener('click', () => {
            $('paatos').hidden = true;
            this.on.continue();
        });
        $('d-vaihtoehdot').replaceChildren(next);
        $('paatos').hidden = false;
        next.focus({ preventScroll: true });
    }

    // ---------- Välilehti ----------

    /** @param run nykyinen haara: { start, history }; @param live ollaanko pisimmälle pelatussa hetkessä */
    update(run, realHistory, live) {
        const { world, economy, year } = this.engine;
        $('toisin').hidden = !world;
        if (!world) return;
        $('toisin-otsikko').textContent = `Sinun Suomesi vuodesta ${run.start}`;
        $('toisin-ohjaus').hidden = Boolean(economy);
        const last = Math.min(2024, year - 1);
        const mine = run.history.get(last);
        const real = realHistory.get(last);
        $('vertailu').hidden = last < run.start;
        if (last >= run.start) this.compare($('vertailu'), run, realHistory, mine, real);

        if (!economy) {
            this.paintFocus();
            for (const b of this.focus.buttons) b.disabled = !live;
            $('painopiste-lukko').hidden = live;
            for (const key of ['varustus', 'jako']) {
                const v = world.meter(key);
                $(`m-${key}`).textContent = Math.round(v);
                $(`m-${key}-palkki`).style.width = `${v}%`;
            }
            const next = world.next(this.engine.stamp);
            $('seuraava').hidden = !live || Boolean(world.pending);
            $('seuraava').textContent = next ? `Siirry seuraavaan käännekohtaan (${next})` : 'Siirry vuoteen 2025';
        }

        const key = `${world.log.length}/${world.log.at(-1)?.id}/${world.log.at(-1)?.valinta}`;
        if (key === this.logKey) return;
        this.logKey = key;
        $('valinnat-otsikko').hidden = !world.log.length;
        $('valinnat').replaceChildren(...world.log.map((d) => {
            const li = el('li', undefined, d.historia ? 'sama' : '');
            const text = el('div');
            text.append(el('b', `${d.vuosi} ${d.otsikko}`), el('span', `${d.valinta}${d.onnistui === null ? '' : d.onnistui ? ', onnistui' : ', epäonnistui'}`));
            const redo = el('button', 'Valitse toisin');
            redo.type = 'button';
            redo.setAttribute('aria-label', `Valitse toisin: ${d.otsikko} ${d.vuosi}`);
            redo.addEventListener('click', () => this.on.redo(d.id));
            li.append(text, redo);
            return li;
        }).reverse());
    }

    compare(table, run, realHistory, mine, real) {
        const war = (history) => {
            let n = 0;
            for (let y = run.start; y <= mine.year; y++) n += history.get(y)?.fallen || 0;
            return n;
        };
        const rows = [
            ['Väkiluku', fmt.int(mine.population), fmt.int(real.population)],
            ['BKT asukasta kohti', euros(mine), euros(real)],
            ['Elinajanodote', `${fmt.dec(mine.lifeExpectancy)} v`, `${fmt.dec(real.lifeExpectancy)} v`],
            ['Velka BKT:stä', fmt.pct(mine.debt), fmt.pct(real.debt)],
            ['Kuollut sodissa', fmt.int(war(run.history)), fmt.int(war(realHistory))],
        ];
        const head = el('tr');
        head.append(el('th', String(mine.year)), el('th', 'Sinun Suomesi'), el('th', 'Oikeasti'));
        table.replaceChildren(head, ...rows.map(([name, a, b]) => {
            const tr = el('tr');
            const th = el('th', name);
            th.scope = 'row';
            tr.append(th, el('td', a), el('td', b));
            return tr;
        }));
    }

    // ---------- Yhteenveto vuonna 2025 ----------

    showSummary(run, realHistory) {
        const mine = run.history.get(2024);
        const real = realHistory.get(2024);
        const { log } = this.engine.world;
        const different = log.filter((d) => !d.historia);
        const wealth = mine.gdpIndex / real.gdpIndex;
        const people = mine.population / real.population;
        const word = (v, more, less) => (v > 1.03 ? more : v < 0.97 ? less : null);
        const parts = [word(people, 'väkirikkaampi', 'harvemmin asuttu'), word(wealth, 'rikkaampi', 'köyhempi')].filter(Boolean);
        $('yhteenveto-teksti').textContent = `${different.length ? `Teit ${different.length === 1 ? 'yhden valinnan' : `${different.length} valintaa`} toisin kuin historiassa.` : 'Valitsit joka kerta kuten historiassa.'} ${parts.length ? `Suomesi on ${parts.join(' ja ')} kuin todellinen.` : 'Suomesi on lähes samanlainen kuin todellinen.'}`;
        this.compare($('yhteenveto-vertailu'), run, realHistory, mine, real);
        $('yhteenveto-lista-otsikko').hidden = !different.length;
        $('yhteenveto-lista').replaceChildren(...different.map((d) => el('li', `${d.vuosi} ${d.otsikko.replace(/\?$/, '')}: ${lowerFirst(d.valinta)}${d.onnistui === false ? ', epäonnistui' : ''}`)));
        if (!$('yhteenveto').open) $('yhteenveto').showModal();
    }
}
