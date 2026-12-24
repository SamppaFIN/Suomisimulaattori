/** Aikajana: väestökäyrä 1800–2100, tapahtumat, omat käännekohdat ja nykyhetki. */
import { END_YEAR, FIRST_FUTURE_YEAR, START_YEAR } from '../core/engine.js';

export class Timeline {
    constructor(canvas, input, data) {
        this.canvas = canvas;
        this.input = input;
        this.events = data.events;
        input.min = START_YEAR;
        input.max = END_YEAR;
    }

    x(year, w) {
        return 6 + ((year - START_YEAR) / (END_YEAR - START_YEAR)) * (w - 12);
    }

    yearAt(clientX) {
        const box = this.canvas.getBoundingClientRect();
        const t = (clientX - box.left - 6) / (box.width - 12);
        return Math.round(START_YEAR + Math.max(0, Math.min(1, t)) * (END_YEAR - START_YEAR));
    }

    /** @param alt vaihtoehtohistoria: { start, real, news, log }, tai null */
    draw(history, year, reached, alt = null) {
        const { canvas } = this;
        const ratio = Math.min(2, devicePixelRatio || 1);
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (!w) return;
        if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
            canvas.width = Math.round(w * ratio);
            canvas.height = Math.round(h * ratio);
        }
        const c = canvas.getContext('2d');
        c.setTransform(ratio, 0, 0, ratio, 0, 0);
        c.clearRect(0, 0, w, h);
        c.font = '12px Finlandica, system-ui, sans-serif';
        const base = h - 18;
        const X = (y) => this.x(y, w);

        // Tulevaisuuden alue
        const f0 = X(FIRST_FUTURE_YEAR);
        c.fillStyle = 'rgba(243, 199, 102, 0.09)';
        c.fillRect(f0, 0, w - 6 - f0, base);
        if (reached < FIRST_FUTURE_YEAR && w > 620 && !alt) {
            c.fillStyle = '#d9c48f';
            c.textAlign = 'center';
            c.fillText('Tästä eteenpäin päätät sinä', (f0 + w - 6) / 2, base / 2 + 4);
        }

        let max = 6.2e6;
        if (alt) for (const r of alt.real.values()) if (r.year < FIRST_FUTURE_YEAR) max = Math.max(max, r.population);
        for (const r of history.values()) if (r.year <= reached) max = Math.max(max, r.population);
        const Y = (p) => base - (p / max) * (base - 13);
        const area = (from, to, color) => {
            c.beginPath();
            c.moveTo(X(from), base);
            for (let y = from; y <= to; y++) {
                const r = history.get(y);
                if (r) c.lineTo(X(y), Y(r.population));
            }
            c.lineTo(X(to), base);
            c.closePath();
            c.fillStyle = color;
            c.fill();
        };
        const lastKnown = Math.min(END_YEAR, reached);
        area(START_YEAR, lastKnown, '#27404f');
        if (year > START_YEAR) area(START_YEAR, Math.min(year, lastKnown), '#5f879f');
        if (alt) {
            // Todellinen väkiluku katkoviivana haarautumisesta eteenpäin
            c.beginPath();
            for (let y = alt.start; y < FIRST_FUTURE_YEAR; y++) {
                const r = alt.real.get(y);
                if (r) c.lineTo(X(y), Y(r.population));
            }
            c.strokeStyle = '#c6d3db';
            c.lineWidth = 1.25;
            c.setLineDash([2, 3]);
            c.stroke();
            c.setLineDash([]);
        }
        const dot = (e, color, r) => {
            c.fillStyle = color;
            c.beginPath();
            c.arc(X(e.vuosi + (e.kk - 1) / 12), 6, r, 0, Math.PI * 2);
            c.fill();
        };
        for (const e of alt ? [...this.events.filter((v) => v.vuosi < alt.start), ...alt.news] : this.events) dot(e, e.vakava ? '#ff9b8a' : '#eef4f7', e.vakava ? 2.6 : 2);
        if (alt) for (const e of alt.log) dot(e, '#f3c766', 3.4);

        c.fillStyle = '#9db0bd';
        c.textBaseline = 'alphabetic';
        const step = w < 460 ? 100 : 50;
        for (let y = START_YEAR; y <= END_YEAR; y += step) {
            c.textAlign = y === START_YEAR ? 'left' : y === END_YEAR ? 'right' : 'center';
            c.fillText(String(y), y === START_YEAR ? 1 : y === END_YEAR ? w - 1 : X(y), h - 3);
        }
        const x = X(Math.min(END_YEAR, year));
        c.strokeStyle = '#f3c766';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, base);
        c.stroke();
        c.fillStyle = '#f3c766';
        c.beginPath();
        c.arc(x, base, 5, 0, Math.PI * 2);
        c.fill();
    }
}
