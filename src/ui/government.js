/** Päätökset-välilehti: säätimet, kannatus, budjetti ja päätöskortit. */
import { ELECTION_LINE, POLICIES } from '../core/economy.js';
import { fmt } from '../render/charts.js';

const $ = (id) => document.getElementById(id);
/** Viimeinen vuosi, josta vaihtoehtohistoria voi haarautua: sen jälkeen ei ole enää käännekohtia. */
export const LAST_BRANCH_YEAR = 2022;
const BUDGET = {
    elakkeet: 'Eläkkeet', sote: 'Terveys ja hoiva', koulutus: 'Koulutus', perhe: 'Perheet', turva: 'Perusturva ja työttömyys',
    alue: 'Aluetuki', muut: 'Hallinto, puolustus, tiet', korot: 'Velan korot',
};

const show = (p, v) => {
    if (p.id === 'muutto') return `${fmt.int(v)} ${p.yksikko}`;
    if (p.id === 'vero') return `${fmt.dec(v)} ${p.yksikko}`;
    return p.yksikko ? `${v} ${p.yksikko}` : p.id === 'alue' ? String(v) : `${v} %`;
};

export class Government {
    constructor(engine, { onDecide }) {
        this.engine = engine;
        this.onDecide = onDecide;
        this.inputs = {};
        for (const p of POLICIES) {
            const row = document.createElement('div');
            row.className = 'saadin';
            const label = document.createElement('label');
            label.htmlFor = `s-${p.id}`;
            label.textContent = p.nimi;
            const out = document.createElement('output');
            const input = Object.assign(document.createElement('input'), { type: 'range', id: `s-${p.id}`, min: p.min, max: p.max, step: p.askel, value: p.oletus });
            const hint = document.createElement('p');
            hint.textContent = p.ohje;
            label.append(out);
            row.append(label, input, hint);
            $('saatimet').append(row);
            const paint = () => {
                out.textContent = show(p, Number(input.value));
                out.classList.toggle('muutettu', Number(input.value) !== p.oletus);
            };
            input.addEventListener('input', () => {
                if (engine.economy) engine.economy.policy[p.id] = Number(input.value);
                paint();
            });
            paint();
            this.inputs[p.id] = { input, paint };
        }
        $('kannatus-raja').style.left = `${ELECTION_LINE}%`;
    }

    /** Vastaako näkymä pelitilaa: kutsutaan vuoden vaihtuessa ja kelatessa. */
    update() {
        const e = this.engine.economy;
        $('ennen-2025').hidden = Boolean(e || this.engine.world);
        $('pelaa-toisin').textContent = `Pelaa toisin vuodesta ${Math.min(LAST_BRANCH_YEAR, this.engine.year)}`;
        $('hallitus').hidden = !e;
        if (!e) return;
        for (const [id, { input, paint }] of Object.entries(this.inputs)) {
            if (document.activeElement !== input && Number(input.value) !== e.policy[id]) input.value = e.policy[id];
            paint();
        }
        const { year } = this.engine;
        const next = year <= 2027 ? 2027 : 2027 + Math.ceil((year - 2027) / 4) * 4;
        $('kannatus-luku').textContent = `${Math.round(e.approval)} %`;
        $('kannatus-palkki').style.width = `${e.approval}%`;
        $('kannatus-palkki').parentElement.classList.toggle('heikko', e.approval < ELECTION_LINE + 1);
        $('vaalit-teksti').textContent = e.sandbox
            ? 'Vaalit eivät kaada hallitusta.'
            : `Seuraavat vaalit ${next}. Tarvitset noin ${Math.round(ELECTION_LINE)}\u00a0%.`;
        $('b-tulot').textContent = `${fmt.int(e.revenue)} mrd €`;
        $('b-menot').textContent = `${fmt.int(e.spending)} mrd €`;
        $('b-velka').textContent = `${Math.round(e.debtRatio())} % BKT:stä`;

        const items = Object.entries(e.budget);
        const peak = Math.max(...items.map(([, v]) => v));
        $('menot').replaceChildren(...items.map(([key, v]) => {
            const li = document.createElement('li');
            const name = document.createElement('span');
            name.textContent = BUDGET[key];
            const bar = document.createElement('i');
            bar.style.width = `${Math.max(1, (v / peak) * 100)}%`;
            const value = document.createElement('b');
            value.textContent = fmt.int(v);
            li.append(name, bar, value);
            return li;
        }));
    }

    showDecision() {
        const e = this.engine.economy;
        const card = e && e.data.decisions.find((d) => d.id === e.pending);
        $('paatos').hidden = !card;
        if (!card) return false;
        $('d-laji').hidden = true;
        $('d-otsikko').textContent = card.otsikko;
        $('d-teksti').textContent = card.teksti;
        $('d-vaihtoehdot').replaceChildren(...card.vaihtoehdot.map((v, k) => {
            const button = document.createElement('button');
            button.type = 'button';
            const name = document.createElement('b');
            name.textContent = v.nimi;
            const result = document.createElement('span');
            result.textContent = v.seuraus;
            button.append(name, result);
            button.addEventListener('click', () => {
                e.decide(k);
                $('paatos').hidden = true;
                this.update();
                this.onDecide();
            });
            return button;
        }));
        return true;
    }
}
