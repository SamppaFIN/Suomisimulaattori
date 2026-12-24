/** Karttanäkymä: pohjakartta (2D), pisteet (WebGL2, varalla 2D) ja nimikerros (2D). */
import { MOVE_SECONDS } from '../core/engine.js';
import { MODES, SOLDIER, SOLDIER_KIND } from './palette.js';

const WORLD = { x0: 40, y0: 25, x1: 700, y1: 1180 };

const COLORS = {
    sea: '#0b151e', abroad: '#121f2a', land: '#1b2a36', border: '#2f4557', coast: '#3a5468', lostEdge: '#8b6a74', front: '#ff9b8a',
};

const VERTEX = `#version 300 es
layout(location=0) in float px;
layout(location=1) in float py;
layout(location=2) in float x;
layout(location=3) in float y;
layout(location=4) in float movedAt;
layout(location=5) in float kind;
uniform vec4 view;      // skaala, dx, dy, pikselisuhde
uniform vec2 size;
uniform float now;
uniform float duration;
uniform float dotSize;
uniform vec3 colors[5];
uniform float layer;     // 0 = taustaluokka (lapset, eläkeläiset), 1 = muut, 2 = rintamalla olevat
out vec3 color;
out float alpha;
void main() {
    float own = kind < 2.5 ? 1.0 : (kind < 3.5 ? 0.0 : 2.0);
    if (abs(own - layer) > 0.5) {
        gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
        gl_PointSize = 1.0;
        return;
    }
    float t = clamp((now - movedAt) / duration, 0.0, 1.0);
    float e = t * t * (3.0 - 2.0 * t);
    vec2 a = vec2(px, py);
    vec2 b = vec2(x, y);
    vec2 d = b - a;
    vec2 p = mix(a, b, e) + vec2(-d.y, d.x) * 0.12 * sin(e * 3.14159);
    vec2 s = (p * view.x + view.yz) * view.w;
    gl_Position = vec4(s.x / size.x * 2.0 - 1.0, 1.0 - s.y / size.y * 2.0, 0.0, 1.0);
    float moving = step(t, 0.999);
    gl_PointSize = dotSize * (1.0 + 0.5 * moving);
    color = mix(colors[int(kind)], vec3(1.0), 0.45 * moving);
    alpha = 0.88;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 color;
in float alpha;
out vec4 result;
uniform float dotSize;
void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = dotSize < 2.5 ? alpha : alpha * (1.0 - smoothstep(0.72, 1.0, r));
    result = vec4(color * a, a);
}`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export class MapView {
    constructor({ base, dots, labels }, data) {
        this.base = base;
        this.dots = dots;
        this.labels = labels;
        this.data = data;
        this.view = { k: 0.6, x: 0, y: 0 };
        this.insets = { top: 0, right: 0, bottom: 0, left: 0 };
        this.mode = 'toimiala';
        this.year = 1800;
        this.pulses = [];
        this.fallen = [];
        /** Luovutettujen alueiden tila moottorilta: hold = kuuluu Suomeen, held = on joskus kuulunut. */
        this.territory = { hold: {}, held: {} };
        this.marker = null;
        this.touched = false;
        this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.kind = new Uint8Array(130000);
        this.count = 0;
        this.buildPaths();
        try {
            this.initGl();
        } catch (error) {
            console.warn('WebGL ei käytettävissä, pisteet piirretään hitaammin:', error.message);
            const fresh = this.dots.cloneNode();
            this.dots.replaceWith(fresh);
            this.dots = fresh;
            this.gl = null;
            this.ctx = fresh.getContext('2d');
        }
    }

    buildPaths() {
        const path = (rings) => {
            const p = new Path2D();
            for (const r of rings) {
                p.moveTo(r[0] / 10, r[1] / 10);
                for (let i = 2; i < r.length; i += 2) p.lineTo(r[i] / 10, r[i + 1] / 10);
                p.closePath();
            }
            return p;
        };
        const { map } = this.data;
        this.paths = {
            abroad: path(map.naapurit),
            regions: map.maakunnat.map((m) => path(m.renkaat)),
            finland: path(map.maakunnat.flatMap((m) => m.renkaat)),
            lost: map.luovutetut.map((l) => ({ nimi: l.nimi, path: path(l.renkaat) })),
            lakes: path(map.jarvet),
            islands: path(map.saaret),
        };
    }

    // ---------- WebGL ----------

    initGl() {
        const gl = this.dots.getContext('webgl2', { antialias: false, premultipliedAlpha: true });
        if (!gl) {
            this.ctx = this.dots.getContext('2d');
            return;
        }
        const compile = (type, source) => {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
            return shader;
        };
        const program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);
        this.uniforms = Object.fromEntries(['view', 'size', 'now', 'duration', 'dotSize', 'colors', 'layer'].map((n) => [n, gl.getUniformLocation(program, n)]));
        this.buffers = [0, 1, 2, 3, 4, 5].map((slot) => {
            const buffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, this.kind.length * (slot === 5 ? 1 : 4), gl.DYNAMIC_DRAW);
            gl.enableVertexAttribArray(slot);
            if (slot === 5) gl.vertexAttribPointer(slot, 1, gl.UNSIGNED_BYTE, false, 0, 0);
            else gl.vertexAttribPointer(slot, 1, gl.FLOAT, false, 0, 0);
            return buffer;
        });
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(this.uniforms.duration, this.reduced ? 0.001 : MOVE_SECONDS);
        this.gl = gl;
    }

    setMode(mode) {
        this.mode = mode;
    }

    /** Kopioi agenttien tilan näytönohjaimelle. Kutsutaan, kun simulaatio on edennyt. */
    upload(engine) {
        const { luokka } = MODES[this.mode];
        this.count = engine.count;
        for (let i = 0; i < engine.count; i++) this.kind[i] = luokka(engine, i);
        this.soldiers = false;
        if (this.mode !== 'ika') {
            const wars = this.data.wars;
            for (let i = 0; i < engine.count; i++) {
                if (engine.away[i] && wars[engine.away[i] - 1].laji !== 'siirto') {
                    this.kind[i] = SOLDIER_KIND;
                    this.soldiers = true;
                }
            }
        }
        if (!this.reduced) for (const [x, y] of engine.fallenAt) this.fallen.push({ x, y, start: engine.now + Math.random() * 0.7 });
        engine.fallenAt.length = 0;
        this.engine = engine;
        const { gl } = this;
        if (!gl) return;
        [engine.px, engine.py, engine.x, engine.y, engine.movedAt, this.kind].forEach((array, slot) => {
            gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[slot]);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, array.subarray(0, engine.count));
        });
    }

    dotSize() {
        return Math.max(1.15, Math.min(7, 1.05 + (this.view.k - 0.5) * 0.85));
    }

    drawDots(now) {
        const { gl, dots, view } = this;
        const colors = [...MODES[this.mode].luokat.map((c) => c.vari), SOLDIER];
        if (gl) {
            const u = this.uniforms;
            gl.viewport(0, 0, dots.width, dots.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.uniform4f(u.view, view.k, view.x, view.y, this.ratio);
            gl.uniform2f(u.size, dots.width, dots.height);
            gl.uniform1f(u.now, now);
            gl.uniform1f(u.dotSize, Math.max(1.4, this.dotSize() * this.ratio));
            gl.uniform3fv(u.colors, colors.flatMap(rgb));
            // Taustaluokka ensin, jotta työikäisten värit jäävät tiheissäkin kaupungeissa näkyviin
            for (const layer of [0, 1, 2]) {
                gl.uniform1f(u.layer, layer);
                gl.drawArrays(gl.POINTS, 0, this.count);
            }
            return;
        }
        const { ctx, engine } = this;
        ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height);
        if (!engine) return;
        const s = this.dotSize();
        for (const c of [3, 0, 1, 2, SOLDIER_KIND]) {
            ctx.fillStyle = colors[c];
            for (let i = 0; i < this.count; i++) {
                if (this.kind[i] === c) ctx.fillRect(engine.x[i] * view.k + view.x, engine.y[i] * view.k + view.y, s, s);
            }
        }
    }

    // ---------- Pohjakartta ja nimet ----------

    drawBase() {
        const c = this.base.getContext('2d');
        const { view, paths, ratio } = this;
        const { hold, held } = this.territory;
        c.setTransform(ratio, 0, 0, ratio, 0, 0);
        c.fillStyle = COLORS.sea;
        c.fillRect(0, 0, this.width, this.height);
        c.setTransform(ratio * view.k, 0, 0, ratio * view.k, ratio * view.x, ratio * view.y);
        const line = (w) => { c.lineWidth = w / view.k; };
        c.lineJoin = 'round';
        c.fillStyle = COLORS.abroad;
        c.fill(paths.abroad);
        for (const lost of paths.lost) {
            const area = lost.nimi === 'Petsamo' ? 'petsamo' : 'karjala';
            if (hold[area]) {
                c.fillStyle = COLORS.land;
                c.fill(lost.path);
                c.strokeStyle = COLORS.coast;
                line(1);
                c.stroke(lost.path);
            } else if (held[area]) {
                c.strokeStyle = COLORS.lostEdge;
                c.globalAlpha = 0.55;
                line(1);
                c.setLineDash([4 / view.k, 4 / view.k]);
                c.stroke(lost.path);
                c.setLineDash([]);
                c.globalAlpha = 1;
            }
        }
        c.fillStyle = COLORS.land;
        c.fill(paths.finland);
        c.strokeStyle = COLORS.border;
        line(0.8);
        for (const r of paths.regions) c.stroke(r);
        c.fillStyle = COLORS.sea;
        c.fill(paths.lakes);
        c.fillStyle = COLORS.land;
        c.fill(paths.islands);
    }

    /** @param fronts rintamalinjat [[[x, y], ...], ...] karttakoordinaatteina */
    drawLabels(now, places, fronts = []) {
        const c = this.labels.getContext('2d');
        const { view, ratio } = this;
        c.setTransform(ratio, 0, 0, ratio, 0, 0);
        c.clearRect(0, 0, this.width, this.height);
        const at = (x, y) => [x * view.k + view.x, y * view.k + view.y];

        if (this.fallen.length) {
            this.fallen = this.fallen.filter((f) => now - f.start < 1.5);
            c.fillStyle = COLORS.front;
            for (const f of this.fallen) {
                const t = (now - f.start) / 1.5;
                if (t < 0) continue;
                const [x, y] = at(f.x, f.y);
                c.globalAlpha = 1 - t;
                c.beginPath();
                c.arc(x, y, 1.5 + 2.5 * t, 0, Math.PI * 2);
                c.fill();
            }
            c.globalAlpha = 1;
        }
        c.lineJoin = 'round';
        c.lineCap = 'round';
        for (const line of fronts) {
            c.beginPath();
            line.forEach(([x, y], i) => {
                const [sx, sy] = at(x, y);
                if (!i) { c.moveTo(sx, sy); return; }
                // Pehmeä linja: kaaret pisteiden välien keskikohtien kautta
                const [bx, by] = at((line[i - 1][0] + x) / 2, (line[i - 1][1] + y) / 2);
                const [ax, ay] = at(line[i - 1][0], line[i - 1][1]);
                if (i === 1) c.lineTo(bx, by);
                else c.quadraticCurveTo(ax, ay, bx, by);
                if (i === line.length - 1) c.lineTo(sx, sy);
            });
            c.strokeStyle = 'rgba(11, 21, 30, 0.75)';
            c.lineWidth = 6;
            c.stroke();
            c.strokeStyle = COLORS.front;
            c.lineWidth = 2.5;
            c.stroke();
        }

        this.pulses = this.pulses.filter((p) => now - p.start < 3.2);
        for (const p of this.pulses) {
            const [x, y] = at(p.x, p.y);
            const t = (now - p.start) / 3.2;
            c.strokeStyle = `rgba(243, 199, 102, ${0.9 * (1 - t)})`;
            c.lineWidth = 2;
            c.beginPath();
            c.arc(x, y, 6 + t * 46, 0, Math.PI * 2);
            c.stroke();
        }

        c.font = '500 13px Finlandica, system-ui, sans-serif';
        c.textBaseline = 'middle';
        c.lineJoin = 'round';
        const taken = [];
        for (const p of places) {
            const [x, y] = at(p.x, p.y);
            if (x < 0 || y < 0 || x > this.width || y > this.height) continue;
            const w = c.measureText(p.name).width;
            const gap = Math.max(7, p.radius * view.k * 0.9);
            const left = p.name === 'Turku' || p.name === 'Vaasa' || p.name === 'Pori' || p.name === 'Rauma' || p.name === 'Espoo' || p.name === 'Oulu' || p.name === 'Kemi';
            const box = left ? [x - gap - w, y - 8, x - gap, y + 8] : [x + gap, y - 8, x + gap + w, y + 8];
            if (taken.some((t) => box[0] < t[2] + 4 && box[2] > t[0] - 4 && box[1] < t[3] + 1 && box[3] > t[1] - 1)) continue;
            taken.push(box);
            c.strokeStyle = 'rgba(11, 21, 30, 0.85)';
            c.lineWidth = 4;
            c.strokeText(p.name, box[0], y);
            c.fillStyle = '#e4edf2';
            c.fillText(p.name, box[0], y);
        }

        if (this.marker) {
            const m = this.marker;
            const t = Math.min(1, Math.max(0, (now - m.movedAt) / (this.reduced ? 0.001 : MOVE_SECONDS)));
            const e = t * t * (3 - 2 * t);
            const dx = m.x - m.px;
            const dy = m.y - m.py;
            const bend = 0.12 * Math.sin(e * Math.PI);
            const [x, y] = at(m.px + dx * e - dy * bend, m.py + dy * e + dx * bend);
            c.strokeStyle = '#0b151e';
            c.lineWidth = 5;
            c.beginPath();
            c.arc(x, y, 9, 0, Math.PI * 2);
            c.stroke();
            c.strokeStyle = '#ffffff';
            c.lineWidth = 2;
            c.stroke();
        }
    }

    pulse(x, y, now) {
        if (!this.reduced) this.pulses.push({ x, y, start: now });
    }

    // ---------- Koko ja rajaus ----------

    resize() {
        const box = this.base.parentElement.getBoundingClientRect();
        this.width = box.width;
        this.height = box.height;
        this.ratio = Math.min(2, window.devicePixelRatio || 1);
        for (const canvas of [this.base, this.dots, this.labels]) {
            canvas.width = Math.round(box.width * this.ratio);
            canvas.height = Math.round(box.height * this.ratio);
        }
        if (!this.touched) this.fit();
    }

    fit() {
        const { top, right, bottom, left } = this.insets;
        const w = this.width - left - right;
        const h = this.height - top - bottom;
        const k = Math.min(w / (WORLD.x1 - WORLD.x0), h / (WORLD.y1 - WORLD.y0));
        this.view = {
            k,
            x: left + w / 2 - ((WORLD.x0 + WORLD.x1) / 2) * k,
            y: top + h / 2 - ((WORLD.y0 + WORLD.y1) / 2) * k,
        };
        this.minZoom = k * 0.8;
        this.setTouched(false);
    }

    zoomAt(sx, sy, factor) {
        const { view } = this;
        const k = Math.max(this.minZoom || 0.2, Math.min(14, view.k * factor));
        view.x = sx - ((sx - view.x) * k) / view.k;
        view.y = sy - ((sy - view.y) * k) / view.k;
        view.k = k;
        this.setTouched(true);
    }

    /** Kun karttaa on siirretty, pisteet voivat osua tekstien alle: tyyli tummentaa reunat. */
    setTouched(touched) {
        this.touched = touched;
        this.base.parentElement.classList.toggle('siirretty', touched);
    }

    pan(dx, dy) {
        this.view.x += dx;
        this.view.y += dy;
        this.setTouched(true);
    }

    toWorld(sx, sy) {
        return [(sx - this.view.x) / this.view.k, (sy - this.view.y) / this.view.k];
    }
}
