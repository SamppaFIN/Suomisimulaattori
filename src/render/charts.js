/** Pienet kaaviot: aikasarja, pinottu alue ja väestöpyramidi. Canvas 2D, osoitintuki ja vihjelaatikko. */

const INK = { text: '#eef4f7', dim: '#9db0bd', grid: '#223442', axis: '#3b5264', surface: '#0f1c27' };
const FONT = '12px Finlandica, system-ui, sans-serif';

export const fmt = {
    int: (v) => Math.round(v).toLocaleString('fi-FI'),
    dec: (v, n = 1) => v.toLocaleString('fi-FI', { minimumFractionDigits: n, maximumFractionDigits: n }),
    pct: (v) => `${Math.round(v)} %`,
    millions: (v) => `${(v / 1e6).toLocaleString('fi-FI', { maximumFractionDigits: 1 })} milj.`,
};

const tip = () => document.getElementById('vihje');

export function showTip(x, y, title, rows) {
    const el = tip();
    el.replaceChildren();
    const head = document.createElement('div');
    head.className = 'vihje-otsikko';
    head.textContent = title;
    el.append(head);
    for (const { vari, nimi, arvo } of rows) {
        const row = document.createElement('div');
        row.className = 'vihje-rivi';
        if (vari) {
            const key = document.createElement('i');
            key.style.background = vari;
            row.append(key);
        }
        const value = document.createElement('b');
        value.textContent = arvo;
        const name = document.createElement('span');
        name.textContent = nimi;
        row.append(value, name);
        el.append(row);
    }
    el.hidden = false;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x + 14 + w > innerWidth ? x - w - 14 : x + 14))}px`;
    el.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, y - h / 2))}px`;
}

export function hideTip() {
    tip().hidden = true;
}

function prepare(canvas) {
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
    }
    const c = canvas.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, h);
    c.font = FONT;
    return { c, w, h };
}

function niceMax(v) {
    const p = 10 ** Math.floor(Math.log10(Math.max(1e-6, v)));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * p) return m * p;
    return 10 * p;
}

/**
 * Aikakaavio. series: [{ nimi, vari, arvo: (record) => number }], pinottu: piirretään osuuksina.
 */
export class TimeChart {
    constructor(canvas, { series, tick, value, stacked = false, max = null }) {
        Object.assign(this, { canvas, series, tick, value: value || tick, stacked, max });
        this.hover = null;
        canvas.addEventListener('pointermove', (e) => this.point(e));
        canvas.addEventListener('pointerdown', (e) => this.point(e));
        canvas.addEventListener('pointerleave', () => { this.hover = null; hideTip(); this.draw(); });
    }

    point(e) {
        if (!this.history) return;
        const box = this.canvas.getBoundingClientRect();
        const year = Math.round(this.y0 + ((e.clientX - box.left - this.left) / this.plotW) * (this.y1 - this.y0));
        const record = this.history.get(year);
        const real = this.ghost && year >= this.ghost.from ? this.ghost.history.get(year) : null;
        if (!record && !real) { this.hover = null; hideTip(); this.draw(); return; }
        this.hover = year;
        this.draw();
        const rows = record ? this.series.map((s) => ({ vari: s.vari, nimi: s.nimi, arvo: this.value(s.arvo(record)) })) : [];
        if (real) rows.push(...this.series.map((s) => ({ nimi: `${s.nimi} oikeasti`, arvo: this.value(s.arvo(real)) })));
        showTip(e.clientX, e.clientY, String(year), rows);
    }

    /** @param ghost todellinen historia vertailuksi: { history, from }, piirretään katkoviivalla */
    update(history, year, first, last, ghost = null) {
        Object.assign(this, { history, year, y0: first, y1: last, ghost });
        this.draw();
    }

    draw() {
        if (!this.history || !this.canvas.clientWidth) return;
        const { c, w, h } = prepare(this.canvas);
        const records = [];
        for (let y = this.y0; y <= this.y1; y++) {
            const r = this.history.get(y);
            if (r) records.push(r);
        }
        if (!records.length) return;
        const shadow = this.ghost ? [...this.ghost.history.values()].filter((r) => r.year >= this.ghost.from && r.year <= Math.min(2024, this.y1)) : [];
        let top = this.max;
        if (!top) {
            let m = 0;
            for (const list of [records, shadow]) for (const r of list) for (const s of this.series) m = Math.max(m, s.arvo(r));
            top = niceMax(m);
        }
        const ticks = [0, top / 2, top];
        this.left = Math.ceil(Math.max(...ticks.map((t) => c.measureText(this.tick(t)).width))) + 8;
        const bottom = 18;
        const plotH = h - bottom - 8;
        this.plotW = w - this.left - 4;
        const X = (y) => this.left + ((y - this.y0) / (this.y1 - this.y0)) * this.plotW;
        const Y = (v) => 8 + plotH * (1 - Math.min(1, v / top));

        c.textBaseline = 'middle';
        c.textAlign = 'right';
        for (const t of ticks) {
            c.strokeStyle = t ? INK.grid : INK.axis;
            c.lineWidth = 1;
            c.beginPath();
            c.moveTo(this.left, Math.round(Y(t)) + 0.5);
            c.lineTo(w - 4, Math.round(Y(t)) + 0.5);
            c.stroke();
            c.fillStyle = INK.dim;
            c.fillText(this.tick(t), this.left - 6, Y(t));
        }
        c.textAlign = 'center';
        c.textBaseline = 'alphabetic';
        const step = this.y1 - this.y0 > 150 ? 50 : 25;
        for (let y = Math.ceil(this.y0 / step) * step; y <= this.y1; y += step) {
            const tw = c.measureText(String(y)).width / 2;
            c.fillText(String(y), Math.min(w - tw - 1, Math.max(this.left + tw, X(y))), h - 3);
        }

        if (shadow.length && !this.stacked) {
            c.save();
            c.globalAlpha = 0.6;
            c.setLineDash([2, 4]);
            this.drawLines(c, shadow, X, Y, 1.5);
            c.restore();
        }
        // Tuleva osa historiasta näkyy himmeänä
        for (const pass of ['tuleva', 'mennyt']) {
            c.save();
            c.beginPath();
            const split = X(this.year);
            if (pass === 'mennyt') c.rect(0, 0, split, h);
            else c.rect(split, 0, w, h);
            c.clip();
            c.globalAlpha = pass === 'mennyt' ? 1 : 0.28;
            if (this.stacked) this.drawStack(c, records, X, Y);
            else this.drawLines(c, records, X, Y);
            c.restore();
        }
        c.strokeStyle = INK.dim;
        c.lineWidth = 1;
        const mark = this.hover ?? this.year;
        c.beginPath();
        c.moveTo(Math.round(X(mark)) + 0.5, 8);
        c.lineTo(Math.round(X(mark)) + 0.5, 8 + plotH);
        c.stroke();
        const record = this.history.get(mark);
        if (record && !this.stacked) {
            for (const s of this.series) {
                c.beginPath();
                c.arc(X(mark), Y(s.arvo(record)), 4, 0, Math.PI * 2);
                c.fillStyle = s.vari;
                c.strokeStyle = INK.surface;
                c.lineWidth = 2;
                c.stroke();
                c.fill();
            }
        }
    }

    drawLines(c, records, X, Y, width = 2) {
        c.lineJoin = 'round';
        c.lineWidth = width;
        for (const s of this.series) {
            c.strokeStyle = s.vari;
            c.beginPath();
            records.forEach((r, i) => (i ? c.lineTo(X(r.year), Y(s.arvo(r))) : c.moveTo(X(r.year), Y(s.arvo(r)))));
            c.stroke();
        }
    }

    drawStack(c, records, X, Y) {
        const base = records.map(() => 0);
        for (const s of this.series) {
            const next = records.map((r, i) => base[i] + s.arvo(r));
            c.beginPath();
            records.forEach((r, i) => (i ? c.lineTo(X(r.year), Y(next[i])) : c.moveTo(X(r.year), Y(next[i]))));
            for (let i = records.length - 1; i >= 0; i--) c.lineTo(X(records[i].year), Y(base[i]));
            c.closePath();
            c.fillStyle = s.vari;
            c.fill();
            c.strokeStyle = INK.surface;
            c.lineWidth = 2;
            c.stroke();
            next.forEach((v, i) => { base[i] = v; });
        }
    }
}

/** Väestöpyramidi yhden vuoden ikäluokin: naiset vasemmalla, miehet oikealla. */
export class Pyramid {
    constructor(canvas, perDot) {
        this.canvas = canvas;
        this.perDot = perDot;
        this.max = 60;
        const move = (e) => this.point(e);
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerdown', move);
        canvas.addEventListener('pointerleave', () => { this.hover = null; hideTip(); this.draw(); });
    }

    point(e) {
        if (!this.data) return;
        const box = this.canvas.getBoundingClientRect();
        const age = Math.floor((box.height - 18 - (e.clientY - box.top)) / this.rowH);
        if (age < 0 || age > 100) { this.hover = null; hideTip(); this.draw(); return; }
        this.hover = age;
        this.draw();
        const n = this.data.length / 2;
        showTip(e.clientX, e.clientY, `${age}-vuotiaat, syntyneet ${this.year - age}`, [
            { nimi: 'naista', arvo: fmt.int(this.data[age] * this.perDot) },
            { nimi: 'miestä', arvo: fmt.int(this.data[n + age] * this.perDot) },
        ]);
    }

    update(data, year) {
        this.data = data;
        this.year = year;
        this.draw();
    }

    draw() {
        if (!this.data || !this.canvas.clientWidth) return;
        const { c, w, h } = prepare(this.canvas);
        const n = this.data.length / 2;
        let peak = 40;
        for (const v of this.data) peak = Math.max(peak, v);
        const goal = niceMax(peak);
        // Pehmeä muutos vuodesta toiseen, mutta ajassa hypättäessä heti oikea mittakaava
        this.max = Math.abs(goal - this.max) > this.max * 0.25 ? goal : this.max + (goal - this.max) * 0.5;
        if (Math.abs(goal - this.max) < 1) this.max = goal;
        const mid = w / 2;
        const gutter = 13;
        const half = mid - gutter - 2;
        this.rowH = (h - 18 - 14) / 101;
        const Y = (age) => h - 18 - (age + 1) * this.rowH;
        c.strokeStyle = INK.grid;
        c.lineWidth = 1;
        c.textBaseline = 'middle';
        c.textAlign = 'center';
        for (let a = 0; a <= 100; a += 20) {
            const y = Math.round(Y(a) + this.rowH / 2) + 0.5;
            c.beginPath();
            c.moveTo(0, y); c.lineTo(mid - gutter, y);
            c.moveTo(mid + gutter, y); c.lineTo(w, y);
            c.stroke();
            c.fillStyle = INK.dim;
            c.fillText(String(a), mid, y);
        }
        for (let a = 0; a <= 100; a++) {
            const lit = this.hover === a;
            const women = (this.data[a] / this.max) * half;
            const men = (this.data[n + a] / this.max) * half;
            const bar = Math.max(0.8, this.rowH * 0.78);
            c.fillStyle = lit ? '#ffffff' : a < 15 ? '#93dbd0' : a < 65 ? '#46aca4' : '#277f7c';
            c.fillRect(mid - gutter - women, Y(a), women, bar);
            c.fillRect(mid + gutter, Y(a), men, bar);
        }
        c.textBaseline = 'alphabetic';
        c.fillStyle = INK.dim;
        c.textAlign = 'left';
        c.fillText('Naiset', 0, h - 3);
        c.textAlign = 'right';
        c.fillText('Miehet', w, h - 3);
        c.textAlign = 'center';
        c.fillText('ikä', mid, h - 3);
    }
}
