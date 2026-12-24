/** Suomisimulaattori 3.0 – käyttöliittymän kokoaminen ja pelisilmukka. */
import { loadData, eraOf } from './services/data_service.js';
import { END_YEAR, FIRST_FUTURE_YEAR, PER_DOT, START_YEAR, SimulationEngine } from './core/engine.js';
import { MapView } from './render/map_view.js';
import { MODES } from './render/palette.js';
import { Pyramid, TimeChart, fmt, hideTip, showTip } from './render/charts.js';
import { Timeline } from './ui/timeline.js';
import { Government } from './ui/government.js';
import { PersonCard } from './ui/person_card.js';

const $ = (id) => document.getElementById(id);
const GDP_PER_CAPITA_2024 = 49100;
const MONTHS_PER_SECOND = 12;
const MONTH_NAMES = 'tammikuu helmikuu maaliskuu huhtikuu toukokuu kesäkuu heinäkuu elokuu syyskuu lokakuu marraskuu joulukuu'.split(' ');
const clock = () => performance.now() / 1000;

const state = { running: false, speed: 1, carry: 0, last: 0, dirty: true, ready: false, reached: 2024, wanted: null, ended: false };
const frames = new Map(); // historian tilannekuvat kymmenen vuoden välein, tulevaisuuden viiden
let head = null; // pisimmälle pelattu tulevaisuus
let engine; let map; let timeline; let government; let person; let charts; let data;

// ---------- Näkymän päivitys ----------

const shownYear = () => Math.min(END_YEAR, engine.year);
const record = () => {
    const y = engine.year;
    return engine.history.get(engine.economy ? y - 1 : y) || engine.history.get(y - 1) || engine.history.get(START_YEAR);
};

function refreshText() {
    const y = shownYear();
    const r = record();
    $('vuosi').textContent = y;
    $('aikakausi').textContent = eraOf(data.eras, y).nimi;
    $('l-vaki').textContent = fmt.int(engine.count * PER_DOT);
    if (r) {
        $('l-elin').textContent = `${fmt.dec(r.lifeExpectancy)} v`;
        $('l-lapset').textContent = fmt.dec(r.tfr, 2);
        $('l-ika').textContent = `${fmt.dec(r.averageAge)} v`;
        $('l-bkt').textContent = `${fmt.int(Math.round((r.gdpIndex * GDP_PER_CAPITA_2024) / 100) * 100)} €`;
    }
    refreshEvent();
    $('liuku').value = y;
    $('liuku').setAttribute('aria-valuetext', `${y}, ${MONTH_NAMES[engine.month]}`);
}

let eventKey = '';
function refreshEvent() {
    const date = engine.year + engine.month / 12;
    let current = null;
    if (engine.economy) {
        const news = engine.economy.newsLog;
        const n = news[news.length - 1];
        if (!n) current = { vuosi: 2025, otsikko: 'Nyt päätät sinä', teksti: 'Tilastot loppuvat tähän. Säädä Päätökset-välilehdeltä verot, eläkeikä ja palvelut, ja käynnistä aika.' };
        else if (n.tyyppi === 'vaalit') {
            current = { vuosi: n.vuosi, otsikko: `Vaalit ${n.vuosi}`, teksti: n.voitto ? `Hallitus jatkaa. Paikkoja ${n.paikat}/200.` : `Hallitus sai ${n.paikat} paikkaa 200:sta.`, vakava: !n.voitto };
        } else current = n;
    } else {
        for (const e of data.events) if (e.vuosi + (e.kk - 1) / 12 <= date + 1e-6) current = e;
    }
    if (!current) return;
    const key = `${current.vuosi}${current.otsikko}`;
    $('tapahtuma').classList.toggle('vanha', engine.year - current.vuosi > 7);
    if (key === eventKey) return;
    eventKey = key;
    $('tapahtuma-otsikko').textContent = current.otsikko.includes(String(current.vuosi)) || current.vuosi === START_YEAR ? current.otsikko : `${current.vuosi}: ${current.otsikko}`;
    $('tapahtuma-teksti').textContent = current.teksti;
    $('tapahtuma').classList.toggle('vakava', Boolean(current.vakava));
    if (state.running && current.paikka) {
        const p = engine.settlement.places.find((q) => q.name === current.paikka);
        if (p) map.pulse(p.x, p.y, clock());
    }
}

function refreshCharts() {
    const y = shownYear();
    const r = record();
    const last = engine.economy ? END_YEAR : 2024;
    timeline.draw(engine.history, engine.year + engine.month / 12, state.reached);
    if (r && !$('p-vaesto').hidden) {
        charts.pyramid.update(r.pyramid, r.year);
        $('pyramidi-vuosi').textContent = r.year;
        for (const c of [charts.life, charts.urban]) c.update(engine.history, y, START_YEAR, last);
    }
    if (!$('p-talous').hidden) for (const c of [charts.work, charts.gdp, charts.debt, charts.jobless]) c.update(engine.history, y, START_YEAR, last);
    if (!$('p-paatokset').hidden) government.update();
}

/** Kaupungit nimetään suurimmasta alkaen; mitä lähempänä, sitä useampi. */
function labels() {
    const { places, cityCount } = engine.settlement;
    const close = map.view.k > 1.4;
    const limit = close ? cityCount : map.width < 600 ? 5 : 11;
    return places.slice(0, cityCount)
        .map((p, i) => ({ ...p, n: engine.placeCount[i] }))
        .filter((p) => p.n >= 2 && (close || (p.name !== 'Espoo' && p.name !== 'Vantaa')))
        .sort((a, b) => b.n - a.n)
        .slice(0, limit);
}

function redrawAll() {
    state.dirty = true;
    state.baseDirty = true;
    refreshText();
    refreshCharts();
    person.update();
}

// ---------- Silmukka ----------

let chartsAt = 0;
let lastYear = -1;

function frame(ms) {
    requestAnimationFrame(frame);
    const now = ms / 1000;
    const dt = Math.min(0.1, now - state.last);
    state.last = now;
    if (state.running && state.ready) {
        state.carry += dt * MONTHS_PER_SECOND * state.speed;
        const deadline = performance.now() + 24;
        while (state.carry >= 1 && state.running && performance.now() < deadline) {
            state.carry--;
            step();
        }
        if (state.carry > 4) state.carry = 4;
        refreshText();
        person.update();
        if (now - chartsAt > 0.11 && lastYear !== engine.year) {
            chartsAt = now;
            lastYear = engine.year;
            refreshCharts();
        }
    }
    render(now);
}

function render() {
    const now = clock();
    const date = engine.year + engine.month / 12;
    if (state.dirty) {
        map.upload(engine);
        state.dirty = false;
    }
    if (state.baseDirty || Math.abs(date - map.year) > 0.05) {
        const border = [1812, 1920, 1940.2, 1941.9, 1944.7].some((b) => map.year < b !== date < b);
        map.year = date;
        if (state.baseDirty || border) map.drawBase();
        state.baseDirty = false;
    }
    map.drawDots(now);
    map.drawLabels(now, labels());
}

function step() {
    if (engine.year > END_YEAR) { finish(); return; }
    const before = engine.year;
    if (engine.economy) dropAbandonedFuture();
    engine.now = clock();
    engine.tick();
    state.dirty = true;
    if (engine.year === before) return;
    // Vuosi vaihtui
    state.reached = Math.max(2024, engine.year - 1);
    if (engine.year === FIRST_FUTURE_YEAR) {
        pause();
        openTab('paatokset');
        redrawAll();
        return;
    }
    const e = engine.economy;
    if (!e) {
        state.reached = Math.max(state.reached, head ? head.year - 1 : 0);
        return;
    }
    if (engine.year % 5 === 0) frames.set(engine.year, engine.snapshot());
    for (const n of e.news) if (n.tyyppi === 'vaalit' && n.voitto) notice(`Vaalit ${n.vuosi}: hallitus jatkaa, ${n.paikat} paikkaa 200:sta`);
    if (e.lost || engine.year > END_YEAR) { finish(); return; }
    if (e.pending) {
        pause();
        government.showDecision();
        redrawAll();
    }
}

/** Kun aiemmasta vuodesta jatketaan, vanha tulevaisuus unohtuu. */
function dropAbandonedFuture() {
    if (engine.month !== 0) return;
    for (const y of [...frames.keys()]) if (y > engine.year) frames.delete(y);
    for (const y of [...engine.history.keys()]) if (y > engine.year) engine.history.delete(y);
    head = null;
}

function play() {
    if (!state.ready || $('alku').open) return;
    if (engine.economy?.pending) { government.showDecision(); return; }
    if (engine.year > END_YEAR || engine.economy?.lost) { finish(); return; }
    state.running = true;
    paintPlay();
}

function pause() {
    state.running = false;
    state.carry = 0;
    paintPlay();
    try { history.replaceState(null, '', `#${shownYear()}`); } catch { /* upotettu sivu ei aina salli osoitteen muuttamista */ }
}

function paintPlay() {
    $('soita-kuva').setAttribute('d', state.running ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l13 8-13 8z');
    $('soita').setAttribute('aria-label', state.running ? 'Pysäytä' : 'Käynnistä');
}

// ---------- Ajassa siirtyminen ----------

function jump(target) {
    if (!state.ready) return;
    const year = Math.max(START_YEAR, Math.min(END_YEAR, target));
    if (engine.economy && engine.year > FIRST_FUTURE_YEAR && (!head || engine.year > head.year)) head = engine.snapshot();
    const from = year > FIRST_FUTURE_YEAR ? futureFrame(year) : historyFrame(year);
    engine.restore(from);
    engine.now = -1000;
    if (year <= FIRST_FUTURE_YEAR) while (engine.year < year) engine.tick();
    lastYear = engine.year;
    if (!(engine.economy && government.showDecision())) $('paatos').hidden = true;
    redrawAll();
}

function historyFrame(year) {
    let best = frames.get(START_YEAR);
    for (const [y, f] of frames) if (y <= Math.min(year, FIRST_FUTURE_YEAR) && y > best.year) best = f;
    return best;
}

function futureFrame(year) {
    if (head && year >= head.year) return head;
    let best = frames.get(FIRST_FUTURE_YEAR);
    for (const [y, f] of frames) if (y <= year && y > best.year) best = f;
    return best;
}

// ---------- Loppu ----------

function finish() {
    pause();
    const e = engine.economy;
    const stats = engine.history.get(engine.year - 1);
    const { osat, arvosana } = e.grade(stats, engine.history.get(2024));
    const lost = e.lost;
    $('loppu-otsikko').textContent = !lost ? 'Vuosi 2100' : lost.syy === 'velka' ? `Velkakriisi vuonna ${lost.vuosi}` : `Vaalitappio ${lost.vuosi}`;
    $('loppu-teksti').textContent = !lost
        ? `${e.sandbox ? `Hallituksesi kaatui ${2024 + e.inPower}, mutta jatkoit ilman vaaleja.` : `Johdit Suomea ${stats.year - 2024} vuotta.`} Suomessa asuu nyt ${fmt.int(stats.population)} ihmistä.`
        : lost.syy === 'velka'
            ? 'Velka ylitti 200 prosenttia BKT:stä, eikä valtiolle enää lainata rahaa.'
            : `Hallituksesi sai vain ${e.seats} paikkaa 200:sta. Ehdit johtaa Suomea ${lost.vuosi - 2024} vuotta.`;
    $('loppu-arvosana').textContent = String(arvosana).replace('.5', '½');
    $('loppu-osat').replaceChildren(...osat.map((o) => {
        const li = document.createElement('li');
        const name = document.createElement('strong');
        name.textContent = o.nimi;
        const why = document.createElement('span');
        why.textContent = o.selite;
        const grade = document.createElement('b');
        grade.textContent = o.arvosana;
        li.append(name, why, grade);
        return li;
    }));
    $('loppu-lista-otsikko').hidden = !e.log.length;
    $('loppu-paatokset').replaceChildren(...e.log.map((d) => {
        const li = document.createElement('li');
        li.textContent = `${d.vuosi} ${d.otsikko.replace(/\?$/, '')}: ${d.valinta.toLowerCase()}`;
        return li;
    }));
    $('loppu-jatka').hidden = engine.year > END_YEAR;
    if (!$('loppu').open) $('loppu').showModal();
    redrawAll();
}

function restartFuture() {
    $('loppu').close();
    head = null;
    engine.restore(frames.get(FIRST_FUTURE_YEAR));
    engine.rng.state = (Math.random() * 2 ** 32) >>> 0; // uusi onni joka yrityksellä
    dropAbandonedFuture();
    state.reached = 2024;
    government.showDecision();
    openTab('paatokset');
    redrawAll();
}

let noticeTimer;
function notice(text) {
    $('ilmoitus').textContent = text;
    $('ilmoitus').hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { $('ilmoitus').hidden = true; }, 3200);
}

// ---------- Ohjaimet ----------

function openTab(name) {
    for (const tab of document.querySelectorAll('[role=tab]')) {
        const on = tab.id === `t-${name}`;
        tab.setAttribute('aria-selected', on);
        tab.tabIndex = on ? 0 : -1;
        $(tab.getAttribute('aria-controls')).hidden = !on;
    }
    refreshCharts();
}

function radioGroup(container, onPick) {
    const buttons = [...container.querySelectorAll('[role=radio]')];
    const select = (button) => {
        for (const b of buttons) {
            b.setAttribute('aria-checked', b === button);
            b.tabIndex = b === button ? 0 : -1;
        }
        onPick(button);
    };
    buttons.forEach((b, i) => {
        b.tabIndex = b.getAttribute('aria-checked') === 'true' ? 0 : -1;
        b.addEventListener('click', () => select(b));
        b.addEventListener('keydown', (e) => {
            const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (!d) return;
            e.preventDefault();
            const next = buttons[(i + d + buttons.length) % buttons.length];
            next.focus();
            select(next);
        });
    });
}

function setMode(mode) {
    map.setMode(mode);
    $('variselite').replaceChildren(...MODES[mode].luokat.map((l) => {
        const li = document.createElement('li');
        const dot = document.createElement('i');
        dot.style.background = l.vari;
        li.append(dot, l.nimi);
        return li;
    }));
    state.dirty = true;
}

function bindMap() {
    const surface = $('nimet');
    const pointers = new Map();
    let travelled = 0;
    let pinch = 0;
    const local = (e) => {
        const box = surface.getBoundingClientRect();
        return [e.clientX - box.left, e.clientY - box.top];
    };
    surface.addEventListener('pointerdown', (e) => {
        surface.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, local(e));
        if (pointers.size === 1) travelled = 0;
        pinch = 0;
        hideTip();
    });
    surface.addEventListener('pointermove', (e) => {
        const p = local(e);
        const old = pointers.get(e.pointerId);
        if (!old) {
            if (e.pointerType === 'mouse') hoverRegion(p, e);
            return;
        }
        pointers.set(e.pointerId, p);
        travelled += Math.hypot(p[0] - old[0], p[1] - old[1]);
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
            if (pinch) map.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, distance / pinch);
            pinch = distance;
            map.pan((p[0] - old[0]) / 2, (p[1] - old[1]) / 2);
        } else if (travelled > 4) map.pan(p[0] - old[0], p[1] - old[1]);
        state.baseDirty = true;
    });
    const release = (e) => {
        const p = pointers.get(e.pointerId);
        pointers.delete(e.pointerId);
        pinch = 0;
        if (p && e.type === 'pointerup' && travelled <= 5 && !pointers.size) pickPerson(p);
    };
    surface.addEventListener('pointerup', release);
    surface.addEventListener('pointercancel', release);
    surface.addEventListener('pointerleave', hideTip);
    surface.addEventListener('wheel', (e) => {
        e.preventDefault();
        const [x, y] = local(e);
        map.zoomAt(x, y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
        state.baseDirty = true;
    }, { passive: false });
    const centre = (f) => { map.zoomAt(map.insets.left + (map.width - map.insets.left) / 2, map.height / 2, f); state.baseDirty = true; };
    $('lahenna').addEventListener('click', () => centre(1.6));
    $('loitonna').addEventListener('click', () => centre(1 / 1.6));
    $('koko').addEventListener('click', () => { map.fit(); state.baseDirty = true; });
}

function hoverRegion([sx, sy], e) {
    const [x, y] = map.toWorld(sx, sy);
    const { settlement } = engine;
    const region = settlement.regionAt(x, y);
    if (region < 0) { hideTip(); return; }
    let total = 0;
    const rows = [];
    settlement.places.forEach((p, k) => {
        if (p.region !== region) return;
        total += engine.placeCount[k];
        if (p.city && engine.placeCount[k]) rows.push({ nimi: p.name, arvo: fmt.int(engine.placeCount[k] * PER_DOT), n: engine.placeCount[k] });
    });
    if (!total) { hideTip(); return; }
    rows.sort((a, b) => b.n - a.n);
    showTip(e.clientX, e.clientY, settlement.regionNames[region], [{ nimi: 'asukasta', arvo: fmt.int(total * PER_DOT) }, ...rows]);
}

function pickPerson([sx, sy]) {
    const [x, y] = map.toWorld(sx, sy);
    const reach = 16 / map.view.k;
    let best = -1;
    let bestD = reach * reach;
    for (let i = 0; i < engine.count; i++) {
        const d = (engine.x[i] - x) ** 2 + (engine.y[i] - y) ** 2;
        if (d < bestD) { bestD = d; best = i; }
    }
    if (best >= 0) person.follow(best);
}

function layout() {
    const narrow = innerWidth <= 860;
    map.insets = narrow
        ? { left: Math.min(130, innerWidth * 0.3), right: 14, top: 10, bottom: 10 }
        : { left: innerWidth <= 1180 ? 215 : 262, right: 40, top: 14, bottom: 14 };
    map.resize();
    state.baseDirty = true;
    if (state.ready) refreshCharts();
}

function openTable() {
    const columns = [
        ['Vuosi', (r) => r.year], ['Väkiluku', (r) => fmt.int(r.population)], ['Syntyneet', (r) => fmt.int(r.births)], ['Kuolleet', (r) => fmt.int(r.deaths)],
        ['Lapsia/nainen', (r) => fmt.dec(r.tfr, 2)], ['Elinajanodote', (r) => fmt.dec(r.lifeExpectancy)], ['65 v täyttäneet', (r) => fmt.pct(r.shares[2] * 100)],
        ['Kaupungeissa', (r) => fmt.pct(r.urban * 100)], ['Maatalous', (r) => fmt.pct(r.sectors[0] * 100)], ['Teollisuus', (r) => fmt.pct(r.sectors[1] * 100)], ['Palvelut', (r) => fmt.pct(r.sectors[2] * 100)],
        ['BKT/asukas', (r) => `${fmt.int(Math.round((r.gdpIndex * GDP_PER_CAPITA_2024) / 100) * 100)} €`], ['Työttömyys', (r) => `${fmt.dec(r.unemployment)} %`], ['Velka/BKT', (r) => fmt.pct(r.debt)],
    ];
    const row = (tag, cells) => {
        const tr = document.createElement('tr');
        for (const text of cells) tr.append(Object.assign(document.createElement(tag), { textContent: text }));
        return tr;
    };
    const years = [...engine.history.keys()].filter((y) => y % 10 === 0 || y === 2024 || y === state.reached).sort((a, b) => a - b);
    $('taulukko').querySelector('thead').replaceChildren(row('th', columns.map((c) => c[0])));
    $('taulukko').querySelector('tbody').replaceChildren(...years.map((y) => row('td', columns.map((c) => c[1](engine.history.get(y))))));
    $('taulukko').showModal();
}

function bindControls() {
    $('soita').addEventListener('click', () => (state.running ? pause() : play()));
    $('seuraa').addEventListener('click', () => person.random());
    $('hyppaa-2025').addEventListener('click', () => { pause(); jump(FIRST_FUTURE_YEAR); });
    $('avaa-taulukko').addEventListener('click', openTable);
    $('loppu-uusi').addEventListener('click', restartFuture);
    $('loppu-jatka').addEventListener('click', () => {
        engine.economy.continueAfterLoss();
        $('loppu').close();
        redrawAll();
    });
    radioGroup(document.querySelector('.nopeus'), (b) => { state.speed = Number(b.dataset.nopeus); });

    $('varivalinta').append(...Object.entries(MODES).map(([key, m], i) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', textContent: m.nimi });
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', i === 0);
        b.dataset.mode = key;
        return b;
    }));
    radioGroup($('varivalinta'), (b) => setMode(b.dataset.mode));

    const tabs = [...document.querySelectorAll('[role=tab]')];
    tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => openTab(tab.id.slice(2)));
        tab.addEventListener('keydown', (e) => {
            const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!d) return;
            const next = tabs[(i + d + tabs.length) % tabs.length];
            next.focus();
            openTab(next.id.slice(2));
        });
    });

    // Aikajana: vedettäessä siirrytään enintään kerran ruudunpäivitystä kohti
    let target = null;
    let resume = false;
    const go = (year) => {
        if (target === null) requestAnimationFrame(() => { const y = target; target = null; if (y !== shownYear()) jump(y); });
        target = year;
    };
    const slider = $('liuku');
    slider.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        slider.focus({ preventScroll: true });
        slider.setPointerCapture(e.pointerId);
        resume = state.running;
        pause();
        go(timeline.yearAt(e.clientX));
    });
    slider.addEventListener('pointermove', (e) => { if (slider.hasPointerCapture(e.pointerId)) go(timeline.yearAt(e.clientX)); });
    slider.addEventListener('pointerup', () => { if (resume) requestAnimationFrame(() => play()); });
    slider.addEventListener('input', () => { pause(); go(Number(slider.value)); });

    addEventListener('keydown', (e) => {
        if (e.code !== 'Space' || e.target.closest('button, dialog[open]')) return;
        e.preventDefault();
        if (state.running) pause();
        else play();
    });
    addEventListener('hashchange', () => { const y = Number(location.hash.slice(1)); if (y && y !== shownYear()) { pause(); jump(y); } });
    new ResizeObserver(layout).observe($('kartta'));
    document.addEventListener('visibilitychange', () => { if (document.hidden && state.running) pause(); });
}

function createCharts() {
    const pct = (v) => `${Math.round(v * 100)} %`;
    const kilo = (v) => (v >= 1000 ? `${fmt.int(v / 1000)} t` : fmt.int(v));
    charts = {
        pyramid: new Pyramid($('k-pyramidi'), PER_DOT),
        life: new TimeChart($('k-elama'), {
            tick: (v) => fmt.int(v), value: fmt.int,
            series: [{ nimi: 'syntyi', vari: '#3d9be9', arvo: (r) => r.births }, { nimi: 'kuoli', vari: '#e8567c', arvo: (r) => r.deaths }],
        }),
        urban: new TimeChart($('k-kaupunki'), { tick: pct, max: 1, series: [{ nimi: 'mallin 28 kaupungissa', vari: '#3d9be9', arvo: (r) => r.urban }] }),
        work: new TimeChart($('k-tyo'), {
            tick: pct, stacked: true, max: 1,
            series: [
                { nimi: 'maa- ja metsätalous', vari: '#c9941a', arvo: (r) => r.sectors[0] },
                { nimi: 'teollisuus ja rakentaminen', vari: '#e8567c', arvo: (r) => r.sectors[1] },
                { nimi: 'palvelut', vari: '#3d9be9', arvo: (r) => r.sectors[2] },
            ],
        }),
        gdp: new TimeChart($('k-bkt'), { tick: kilo, value: (v) => `${fmt.int(Math.round(v / 100) * 100)} €`, series: [{ nimi: 'asukasta kohti', vari: '#3d9be9', arvo: (r) => r.gdpIndex * GDP_PER_CAPITA_2024 }] }),
        debt: new TimeChart($('k-velka'), { tick: fmt.pct, series: [{ nimi: 'BKT:stä', vari: '#3d9be9', arvo: (r) => r.debt }] }),
        jobless: new TimeChart($('k-tyottomyys'), { tick: fmt.pct, value: (v) => `${fmt.dec(v)} %`, series: [{ nimi: 'työvoimasta', vari: '#3d9be9', arvo: (r) => r.unemployment }] }),
    };
}

// ---------- Käynnistys ----------

/** Laskee historian kertaalleen: kaaviot ja aikajana tarvitsevat sen, ja kartta elää sillä välin taustalla. */
function computeHistory(done) {
    const work = () => {
        const deadline = performance.now() + 22;
        engine.now = clock();
        while (engine.year < FIRST_FUTURE_YEAR && performance.now() < deadline) {
            if (engine.month === 0 && engine.year % 10 === 0) frames.set(engine.year, engine.snapshot());
            engine.tick();
        }
        state.dirty = true;
        $('edistyminen').value = engine.year - START_YEAR;
        refreshText();
        $('lataus').textContent = `Lasketaan historiaa: ${shownYear()}`;
        if (engine.year < FIRST_FUTURE_YEAR) { setTimeout(work, 0); return; }
        frames.set(FIRST_FUTURE_YEAR, engine.snapshot());
        $('lataus').hidden = true;
        $('edistyminen').hidden = true;
        done();
    };
    work();
}

function begin(year) {
    state.wanted = year;
    if (!state.ready) {
        for (const b of document.querySelectorAll('[data-alku]')) b.disabled = true;
        return;
    }
    if ($('alku').open) $('alku').close();
    jump(year);
    if (year === FIRST_FUTURE_YEAR) openTab('paatokset');
    if (year === START_YEAR) play();
}

async function start() {
    const deepLink = Number(location.hash.slice(1));
    if (deepLink >= START_YEAR && deepLink <= FIRST_FUTURE_YEAR) state.wanted = deepLink;
    else $('alku').showModal();
    for (const b of document.querySelectorAll('[data-alku]')) b.addEventListener('click', () => begin(Number(b.dataset.alku)));
    $('alku').addEventListener('cancel', (e) => { e.preventDefault(); begin(START_YEAR); });

    data = await loadData();
    engine = new SimulationEngine(data);
    map = new MapView({ base: $('pohja'), dots: $('pisteet'), labels: $('nimet') }, data);
    timeline = new Timeline($('jana'), $('liuku'), data);
    government = new Government(engine, { onDecide: play });
    person = new PersonCard(engine, map, { onChange: () => {} });
    createCharts();
    bindMap();
    bindControls();
    setMode('toimiala');
    layout();
    requestAnimationFrame(frame);
    computeHistory(() => {
        state.ready = true;
        refreshText();
        refreshCharts();
        if (state.wanted) begin(state.wanted);
    });
}

start().catch((error) => {
    console.error(error);
    if (!$('alku').open) $('alku').showModal();
    $('lataus').hidden = false;
    $('lataus').textContent = `Simulaattori ei käynnistynyt: ${error.message}. Avaa sivu palvelimen kautta, ei suoraan tiedostosta.`;
});
