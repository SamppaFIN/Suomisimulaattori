/** Suomisimulaattori 3.1 – käyttöliittymän kokoaminen ja pelisilmukka. */
import { loadData, eraOf } from './services/data_service.js';
import { END_YEAR, FIRST_FUTURE_YEAR, PER_DOT, START_YEAR, SimulationEngine, moveEase } from './core/engine.js';
import { MapView } from './render/map_view.js';
import { World } from './core/world.js';
import { frontAt, strengthAt } from './core/war.js';
import { MODES, SOLDIER } from './render/palette.js';
import { lowerFirst } from './ui/text.js';
import { Pyramid, TimeChart, fmt, hideTip, showTip } from './render/charts.js';
import { Timeline } from './ui/timeline.js';
import { Government, LAST_BRANCH_YEAR } from './ui/government.js';
import { Alternative } from './ui/alternative.js';
import { radioGroup } from './ui/radio.js';
import { PersonCard } from './ui/person_card.js';

const $ = (id) => document.getElementById(id);
const GDP_PER_CAPITA_2024 = 49100;
const MONTHS_PER_SECOND = 12;
const MONTH_NAMES = 'tammikuu helmikuu maaliskuu huhtikuu toukokuu kesäkuu heinäkuu elokuu syyskuu lokakuu marraskuu joulukuu'.split(' ');
const clock = () => performance.now() / 1000;

const FUTURE = FIRST_FUTURE_YEAR * 12;

const state = { running: false, speed: 1, carry: 0, last: 0, dirty: true, ready: false, wanted: null, rush: false };

/**
 * Yksi historian kulku. Todellinen on aina olemassa; Pelaa toisin -moodi luo rinnalle toisen.
 * Aikaleimat ovat kuukausia (vuosi * 12 + kuukausi).
 * frames: tilannekuvat, joista kelaus jatkaa; head: pisimmälle pelattu hetki;
 * edits: hetket, joina pelaaja muutti maailmaa; before: tilanne ennen kutakin valintaa.
 */
const newRun = (start, alt, history) => ({ start, alt, history, frames: new Map(), head: null, far: start * 12, reached: 2024, edits: new Set(), before: new Map() });
let real; let run;
let engine; let map; let timeline; let government; let alternative; let person; let charts; let data;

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
    const era = eraOf(data.eras, y).nimi;
    $('aikakausi').textContent = engine.world ? engine.world.era(y, era) : era;
    refreshWar();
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

const soldierKey = document.createElement('li');
soldierKey.id = 'selite-sota';
soldierKey.hidden = true;
soldierKey.append(Object.assign(document.createElement('i'), { style: `background:${SOLDIER}` }), 'Rintamalla');

/** Sotarivi: missä kuussa ollaan, paljonko väkeä on poissa kotoa ja montako on kuollut. */
let warKey = '';
function refreshWar() {
    const t = engine.stamp;
    const list = engine.year > 2024 ? [] : engine.campaigns().filter((w) => engine.awayCount[w.index + 1] || (t > w.from && t < w.to && engine.fallenBy[w.index + 1]))
        .sort((a, b) => (a.laji === 'siirto') - (b.laji === 'siirto'));
    const wars = list.filter((w) => w.laji !== 'siirto');
    const lead = wars[0] || list[0];
    const rows = [];
    for (const w of list) {
        const away = Math.round(strengthAt(w, Math.max(w.from, t - 1)) / 1000) * 1000;
        if (away) rows.push([fmt.int(away), w.laji === 'sota' && w.molemmat ? 'aseissa molemmin puolin' : w.selite]);
        const fallen = engine.fallenBy[w.index + 1] * PER_DOT;
        if (fallen) rows.push([fmt.int(fallen), wars.length > 1 ? `kuollut (${lowerFirst(w.nimi)})` : 'kuollut']);
    }
    const title = lead && rows.length ? `${lead.nimi}, ${MONTH_NAMES[engine.month]} ${engine.year}` : '';
    const key = title + rows.join('|');
    if (key === warKey) return;
    warKey = key;
    soldierKey.lastChild.textContent = lead?.laji === 'tyomaa' ? 'Vallitöissä' : 'Rintamalla';
    $('sota').hidden = !title;
    $('sota-nimi').textContent = title;
    $('sota-luvut').replaceChildren(...rows.map(([n, text]) => {
        const li = document.createElement('li');
        li.append(Object.assign(document.createElement('b'), { textContent: n }), ` ${text}`);
        return li;
    }));
}

let eventKey = '';
function refreshEvent() {
    const date = engine.year + engine.month / 12;
    let current = null;
    if (engine.economy) {
        const news = engine.economy.newsLog;
        const n = news[news.length - 1];
        if (!n) current = { vuosi: 2025, otsikko: 'Nyt päätät sinä', teksti: engine.world ? 'Tästä jatkat omasta Suomestasi. Säädä Päätökset-välilehdeltä verot, eläkeikä ja palvelut, ja käynnistä aika.' : 'Tilastot loppuvat tähän. Säädä Päätökset-välilehdeltä verot, eläkeikä ja palvelut, ja käynnistä aika.' };
        else if (n.tyyppi === 'vaalit') {
            current = { vuosi: n.vuosi, otsikko: `Vaalit ${n.vuosi}`, teksti: n.voitto ? `Hallitus jatkaa. Paikkoja ${n.paikat}/200.` : `Hallitus sai ${n.paikat} paikkaa 200:sta.`, vakava: !n.voitto };
        } else current = n;
    } else if (engine.world) {
        current = engine.world.news.at(-1) || { vuosi: run.start, otsikko: 'Historia haarautuu', teksti: 'Tästä eteenpäin käännekohdissa valitset sinä.' };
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
    const ghost = run.alt ? { history: real.history, from: run.start } : null;
    const world = engine.world;
    timeline.draw(engine.history, engine.year + engine.month / 12, run.reached, world && { start: run.start, real: real.history, news: world.news, log: world.log });
    if (r && !$('p-vaesto').hidden) {
        charts.pyramid.update(r.pyramid, r.year);
        $('pyramidi-vuosi').textContent = r.year;
        for (const c of [charts.life, charts.urban]) c.update(engine.history, y, START_YEAR, last, ghost);
    }
    if (!$('p-talous').hidden) for (const c of [charts.work, charts.gdp, charts.debt, charts.jobless]) c.update(engine.history, y, START_YEAR, last, ghost);
    $('rinnalla').hidden = !run.alt || !$('p-paatokset').hidden;
    if (!$('p-paatokset').hidden) {
        government.update();
        $('toisin-valinnat').hidden = !world;
        alternative.update(run, real.history, engine.stamp >= run.far);
    }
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
        // Sodissa aika kulkee hitaammin, jotta rintaman ehtii nähdä
        state.carry += dt * (engine.tempo() ?? MONTHS_PER_SECOND) * state.speed;
        const deadline = performance.now() + 24;
        while ((state.rush || state.carry >= 1) && state.running && performance.now() < deadline) {
            state.carry = Math.max(0, state.carry - 1);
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

let territoryKey = '';
function render() {
    const now = clock();
    if (state.dirty) {
        map.upload(engine);
        $('selite-sota').hidden = !map.soldiers;
        const { hold, held } = engine.settlement;
        const key = [hold.karjala > 0, hold.petsamo > 0, held.karjala, held.petsamo].join();
        if (key !== territoryKey) {
            territoryKey = key;
            map.territory = { hold: { ...hold }, held: { ...held } };
            state.baseDirty = true;
        }
        state.dirty = false;
    }
    if (state.baseDirty) {
        map.drawBase();
        state.baseDirty = false;
    }
    map.drawDots(now);
    map.drawLabels(now, labels(), fronts(now));
}

/** Rintamalinjat juuri nyt. Linja siirtyy samalla liikkeellä kuin sotilaat, joten ne pysyvät yhdessä. */
const moving = new Map();
function fronts(now) {
    if (engine.year > 2024) return [];
    const t = engine.stamp - 1; // viimeksi laskettu kuukausi
    return engine.campaigns().filter((w) => w.front.length && t >= w.from && t < w.to).flatMap((w) => {
        let m = moving.get(w.index);
        if (m?.t !== t) {
            const to = frontAt(w, Math.min(t + 1, w.to - 0.01));
            const follows = m && t > m.t && t - m.t < 6;
            m = { t, to, from: follows ? m.shown : to, at: engine.now };
            moving.set(w.index, m);
        }
        const e = map.reduced ? 1 : moveEase(now - m.at);
        const path = (bend) => m.to.map((line, i) => line.map(([x, y], j) => {
            const [a, b] = m.from[i][j];
            return [a + (x - a) * e - (y - b) * bend, b + (y - b) * e + (x - a) * bend];
        }));
        m.shown = path(0);
        return path(0.12 * Math.sin(e * Math.PI)); // sama kaari kuin pisteillä (map_view.js)
    });
}

function step() {
    if (engine.year > END_YEAR) { finish(); return; }
    const before = engine.year;
    if (engine.economy) dropAbandonedFuture();
    engine.now = clock();
    engine.tick();
    state.dirty = true;
    const t = engine.stamp;
    if (run.alt && !engine.economy) {
        // Jo pelattu osuus toistetaan samoin valinnoin
        if (t <= run.far && run.edits.has(t)) engine.restore(run.frames.get(t));
        run.far = Math.max(run.far, t);
        run.reached = Math.floor(run.far / 12) - 1;
        if (engine.world.pending) {
            pause();
            alternative.showCard();
            redrawAll();
            return;
        }
    }
    if (engine.year === before) return;
    // Vuosi vaihtui
    if (engine.year === FIRST_FUTURE_YEAR) {
        if (run.alt) run.frames.set(FUTURE, engine.snapshot());
        run.reached = 2024;
        pause();
        openTab('paatokset');
        redrawAll();
        if (run.alt) alternative.showSummary(run, real.history);
        return;
    }
    const e = engine.economy;
    if (!e) {
        if (run.alt && engine.year % 10 === 0 && !run.frames.has(t)) run.frames.set(t, engine.snapshot());
        return;
    }
    run.reached = engine.year - 1;
    if (engine.year % 5 === 0) run.frames.set(t, engine.snapshot());
    for (const n of e.news) if (n.tyyppi === 'vaalit' && n.voitto) notice(`Vaalit ${n.vuosi}: hallitus jatkaa, ${n.paikat} paikkaa 200:sta`);
    if (e.lost || engine.year > END_YEAR) { finish(); return; }
    if (e.pending) {
        pause();
        government.showDecision();
        redrawAll();
    }
}

/** Unohtaa kaiken hetken t jälkeen. */
function forgetAfter(t) {
    for (const key of [...run.frames.keys()]) if (key > t) run.frames.delete(key);
    for (const y of [...run.history.keys()]) if (y * 12 + 11 >= t) run.history.delete(y);
    for (const key of [...run.edits]) if (key > t) run.edits.delete(key);
    run.head = null;
    run.far = t;
}

/** Kun aiemmasta vuodesta jatketaan, vanha tulevaisuus unohtuu. */
function dropAbandonedFuture() {
    if (engine.month === 0) forgetAfter(engine.stamp);
}

function play() {
    if (!state.ready || $('alku').open) return;
    if (engine.economy?.pending) { government.showDecision(); return; }
    if (engine.world?.pending) { alternative.showCard(); return; }
    $('paatos').hidden = true;
    if (engine.year > END_YEAR || engine.economy?.lost) { finish(); return; }
    state.running = true;
    paintPlay();
}

function pause() {
    state.running = false;
    state.rush = false;
    state.carry = 0;
    paintPlay();
    try { history.replaceState(null, '', run.alt ? `#toisin-${run.start}` : `#${shownYear()}`); } catch { /* upotettu sivu ei aina salli osoitteen muuttamista */ }
}

function paintPlay() {
    $('soita-kuva').setAttribute('d', state.running ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l13 8-13 8z');
    $('soita').setAttribute('aria-label', state.running ? 'Pysäytä' : 'Käynnistä');
}

// ---------- Ajassa siirtyminen ----------

function jump(target) {
    if (!state.ready) return;
    const now = engine.stamp;
    if ((run.alt || (engine.economy && now > FUTURE)) && (!run.head || now >= run.head.year * 12 + run.head.month)) run.head = engine.snapshot();
    const t = Math.max(run.start, Math.min(END_YEAR, target)) * 12;
    const { head } = run;
    const headAt = head ? head.year * 12 + head.month : Infinity;
    engine.restore(t >= headAt ? head : bestFrame(t));
    engine.now = -1000;
    // Historia lasketaan tarkasti haluttuun vuoteen; tulevaisuudessa pysähdytään lähimpään tallennettuun
    if (t <= FUTURE) while (engine.stamp < Math.min(t, headAt) && !engine.world?.pending) engine.tick();
    engine.fallenAt.length = 0;
    lastYear = engine.year;
    if (!(engine.economy && government.showDecision()) && !alternative.showCard()) $('paatos').hidden = true;
    redrawAll();
}

/** Viimeisin tilannekuva, joka ei ole hetken t jälkeen. */
function bestFrame(t) {
    let at = run.start * 12;
    for (const key of run.frames.keys()) if (key <= t && key > at) at = key;
    return run.frames.get(at);
}

// ---------- Pelaa toisin ----------

/** Haarauttaa todellisesta historiasta oman, joka alkaa vuoden alusta. */
function branch(year) {
    pause();
    if (run.alt) leaveBranch();
    const start = Math.max(START_YEAR, Math.min(LAST_BRANCH_YEAR, year));
    jump(start);
    run = newRun(start, true, new Map([...real.history].filter(([y]) => y < start)));
    run.reached = start - 1;
    engine.history = run.history;
    World.branch(engine);
    run.frames.set(run.far, engine.snapshot());
    showBranch();
    if (!alternative.showCard()) play();
}

function leaveBranch() {
    const year = Math.min(FIRST_FUTURE_YEAR, engine.year);
    run = real;
    engine.history = real.history;
    // Ei tallenneta vaihtoehtoista hetkeä todellisen historian jatkoksi
    engine.restore(bestFrame(FUTURE));
    showBranch();
    jump(year);
}

function showBranch() {
    $('haara').hidden = !run.alt;
    eventKey = '';
    redrawAll();
}

function decideCrossroads(option) {
    const t = engine.stamp;
    run.before.set(engine.world.pending, engine.snapshot());
    const result = engine.world.decide(engine, option);
    run.frames.set(t, engine.snapshot());
    run.edits.add(t);
    run.far = Math.max(run.far, t);
    redrawAll();
    return result;
}

/** Palaa valinnan hetkeen. Kaikki sen jälkeinen pelataan uudelleen. */
function redo(id) {
    pause();
    const snapshot = run.before.get(id);
    const t = snapshot.year * 12 + snapshot.month;
    forgetAfter(t);
    run.frames.set(t, snapshot);
    run.edits.add(t);
    engine.restore(snapshot);
    engine.now = -1000;
    run.reached = snapshot.year - 1;
    alternative.showCard();
    redrawAll();
}

function changeFocus(id) {
    if (engine.world.focus === id || engine.economy) return;
    engine.world.focus = id;
    const t = engine.stamp;
    run.frames.set(t, engine.snapshot());
    run.edits.add(t);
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
        li.textContent = `${d.vuosi} ${d.otsikko.replace(/\?$/, '')}: ${lowerFirst(d.valinta)}`;
        return li;
    }));
    $('loppu-jatka').hidden = engine.year > END_YEAR;
    if (!$('loppu').open) $('loppu').showModal();
    redrawAll();
}

function restartFuture() {
    $('loppu').close();
    run.head = null;
    engine.restore(run.frames.get(FUTURE));
    engine.rng.state = (Math.random() * 2 ** 32) >>> 0; // uusi onni joka yrityksellä
    dropAbandonedFuture();
    run.reached = 2024;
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

function setMode(mode) {
    map.setMode(mode);
    $('variselite').replaceChildren(...MODES[mode].luokat.map((l) => {
        const li = document.createElement('li');
        const dot = document.createElement('i');
        dot.style.background = l.vari;
        li.append(dot, l.nimi);
        return li;
    }), soldierKey);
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
    const years = [...engine.history.keys()].filter((y) => y % 10 === 0 || y === 2024 || y === run.reached).sort((a, b) => a - b);
    $('taulukko').querySelector('thead').replaceChildren(row('th', columns.map((c) => c[0])));
    $('taulukko').querySelector('tbody').replaceChildren(...years.map((y) => row('td', columns.map((c) => c[1](engine.history.get(y))))));
    $('taulukko').showModal();
}

function bindControls() {
    $('soita').addEventListener('click', () => (state.running ? pause() : play()));
    $('seuraa').addEventListener('click', () => person.random());
    $('hyppaa-2025').addEventListener('click', () => { pause(); jump(FIRST_FUTURE_YEAR); });
    $('avaa-taulukko').addEventListener('click', openTable);
    $('pelaa-toisin').addEventListener('click', () => branch(engine.year));
    $('seuraava').addEventListener('click', () => { play(); state.rush = state.running; });
    for (const id of ['palaa', 'yhteenveto-palaa']) {
        $(id).addEventListener('click', () => {
            pause();
            $('yhteenveto').close();
            leaveBranch();
        });
    }
    $('yhteenveto-jatka').addEventListener('click', () => $('yhteenveto').close());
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
    addEventListener('hashchange', () => {
        const link = readLink();
        if (!link) return;
        pause();
        if (link.alt) branch(link.year);
        else {
            if (run.alt) leaveBranch();
            if (link.year !== shownYear()) jump(link.year);
        }
    });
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
            if (engine.month === 0 && engine.year % 10 === 0) real.frames.set(engine.stamp, engine.snapshot());
            engine.tick();
        }
        state.dirty = true;
        $('edistyminen').value = engine.year - START_YEAR;
        refreshText();
        $('lataus').textContent = `Lasketaan historiaa: ${shownYear()}`;
        if (engine.year < FIRST_FUTURE_YEAR) { setTimeout(work, 0); return; }
        engine.fallenAt.length = 0;
        real.frames.set(FUTURE, engine.snapshot());
        $('lataus').hidden = true;
        $('edistyminen').hidden = true;
        done();
    };
    work();
}

/** Osoitteen lopussa voi olla vuosi (#1940) tai haarautuminen (#toisin-1914). */
function readLink() {
    const m = /^#(toisin-)?(\d{4})$/.exec(location.hash);
    if (!m) return null;
    const year = Number(m[2]);
    const last = m[1] ? LAST_BRANCH_YEAR : END_YEAR;
    return year >= START_YEAR && year <= last ? { alt: Boolean(m[1]), year } : null;
}

function begin(wanted) {
    state.wanted = wanted;
    if (!state.ready) {
        for (const b of document.querySelectorAll('#alku button')) b.disabled = true;
        return;
    }
    if ($('alku').open) $('alku').close();
    if (wanted.alt) {
        openTab('paatokset');
        branch(wanted.year);
        return;
    }
    jump(wanted.year);
    if (wanted.year === FIRST_FUTURE_YEAR) openTab('paatokset');
    if (wanted.year === START_YEAR) play();
}

async function start() {
    const link = readLink();
    if (link && link.year <= FIRST_FUTURE_YEAR) state.wanted = link;
    else $('alku').showModal();
    for (const b of document.querySelectorAll('[data-alku]')) b.addEventListener('click', () => begin({ year: Number(b.dataset.alku) }));
    for (const b of document.querySelectorAll('[data-toisin]')) b.addEventListener('click', () => begin({ year: Number(b.dataset.toisin), alt: true }));
    $('alku').addEventListener('cancel', (e) => { e.preventDefault(); begin({ year: START_YEAR }); });

    data = await loadData();
    engine = new SimulationEngine(data);
    run = real = newRun(START_YEAR, false, engine.history);
    map = new MapView({ base: $('pohja'), dots: $('pisteet'), labels: $('nimet') }, data);
    timeline = new Timeline($('jana'), $('liuku'), data);
    government = new Government(engine, { onDecide: play });
    alternative = new Alternative(engine, { decide: decideCrossroads, continue: play, redo, focus: changeFocus });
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
