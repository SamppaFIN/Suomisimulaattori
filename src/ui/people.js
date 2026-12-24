/** Kuvitteelliset ihmiset: nimi, ammatti ja asuinpaikan kuvaus agentin tunnisteesta ja ajasta. */
import { hash01 } from '../core/rng.js';
import { SECTOR, STATUS } from '../core/engine.js';

// [syntymävuodesta alkaen, naiset, miehet]
const NAMES = [
    [0, 'Maria Anna Liisa Helena Kaisa Kristiina Eeva Riitta Ulla Valpuri Leena Marketta', 'Juho Matti Heikki Antti Erkki Kustaa Tuomas Olli Mikko Pekka Jaakko Taneli'],
    [1880, 'Hilma Ida Aino Hilja Lempi Fanni Saima Alma Selma Olga Anni Elli', 'Kalle Eino Väinö Toivo Juho Emil Oskari Frans Arvo Yrjö Vilho Otto'],
    [1910, 'Aino Helmi Aili Martta Elsa Toini Irja Sylvi Aune Kerttu Laina Vieno', 'Toivo Väinö Eino Veikko Reino Urho Tauno Arvi Lauri Onni Paavo Unto'],
    [1932, 'Ritva Pirkko Eila Marjatta Irma Anneli Leena Raija Seija Liisa Kaarina Helena', 'Pentti Matti Seppo Kalevi Erkki Pekka Jorma Raimo Heikki Antti Martti Esko'],
    [1952, 'Tuula Päivi Tarja Pirjo Merja Sari Eija Marja Riitta Anne Kirsi Arja', 'Timo Jari Markku Kari Juha Ari Hannu Jukka Pasi Harri Jouni Vesa'],
    [1972, 'Sanna Minna Johanna Katja Heidi Hanna Laura Jenni Marika Anna Satu Mari', 'Mika Marko Jani Petri Janne Antti Ville Mikko Toni Tommi Sami Juho'],
    [1992, 'Emma Sara Noora Veera Iida Julia Roosa Jenna Sofia Vilma Ella Milla', 'Niko Jesse Aleksi Joona Eetu Lauri Juho Ville Arttu Valtteri Roope Samu'],
    [2010, 'Aino Eevi Sofia Olivia Lilja Helmi Isla Aada Pihla Kerttu Elsa Venla', 'Leo Elias Oliver Eino Väinö Onni Noel Toivo Vilho Emil Oiva Hugo'],
    [2045, 'Tuuli Sumu Halla Lumi Aava Usva Ilona Meri Saga Hilma Impi Vieno', 'Otso Kaarlo Tuisku Ukko Armas Ilmari Taisto Pyry Kuura Arvo Usko Sulo'],
].map(([from, women, men]) => ({ from, women: women.split(' '), men: men.split(' ') }));

const SWEDISH = [
    [0, 'Maria Anna Lovisa Brita Ulrika Sofia', 'Johan Erik Karl Anders Gustaf Matts'],
    [1900, 'Astrid Gunvor Birgitta Märta Ingrid Karin', 'Bertel Nils Göran Lars Rolf Holger'],
    [1960, 'Annika Camilla Pia Malin Jenny Sofia', 'Kaj Mikael Stefan Tom Patrik Jonas'],
    [2000, 'Alva Ellen Ida Saga Moa Elsa', 'Axel William Liam Oscar Theo Elliot'],
].map(([from, women, men]) => ({ from, women: women.split(' '), men: men.split(' ') }));

const FOREIGN = [
    ['Olena Natalija Iryna Oksana', 'Andrij Oleksandr Dmytro Serhij', 'Kovalenko Ševtšenko Bondarenko Melnyk'],
    ['Kristiina Triin Liis Kadri', 'Martin Tanel Kristjan Rein', 'Tamm Saar Sepp Mägi'],
    ['Olga Jelena Irina Svetlana', 'Sergei Aleksei Ivan Dmitri', 'Ivanov Petrov Smirnov Volkov'],
    ['Fatima Zainab Noor Maryam', 'Ahmed Ali Hassan Omar', 'Al-Hashimi Hussein Karim Saleh'],
    ['Hodan Amina Ifrah Sahra', 'Abdi Mohamed Yusuf Farah', 'Warsame Abdullahi Jama Nur'],
    ['Linh Mai Thu Lan', 'Minh Tuan Duc Nam', 'Nguyen Tran Le Pham'],
    ['Priya Anjali Sunita Maya', 'Arjun Rahul Amit Bikash', 'Sharma Patel Thapa Singh'],
    ['Maria Grace Liza Joy', 'Jose Mark Paolo Carlo', 'Santos Reyes Cruz Garcia'],
].map((row) => row.map((s) => s.split(' ')));

const SURNAMES = 'Korhonen Virtanen Mäkinen Nieminen Mäkelä Hämäläinen Laine Heikkinen Koskinen Järvinen Lehtonen Lehtinen Saarinen Salminen Heinonen Niemi Heikkilä Kinnunen Salonen Turunen Salo Laitinen Tuominen Rantanen Karjalainen Jokinen Mattila Savolainen Lahtinen Ahonen Ojala Leppänen Väisänen Hiltunen Kallio Miettinen Pitkänen Aaltonen Manninen Hakala Koivisto Anttila Laaksonen Hirvonen Räsänen Lehto Partanen Kettunen Vainio Peltola'.split(' ');
const SWEDISH_SURNAMES = 'Johansson Lindholm Nyman Karlsson Andersson Lindström Sjöberg Eriksson Backman Holmberg Söderholm Blomqvist'.split(' ');

// Ammatit pienituloisimmasta suurituloisimpaan
const JOBS = [
    { from: 0, jobs: ['renki tai piika/maatyöläinen/torppari/torppari/talollinen/talollinen/suurtilallinen', 'sahatyöläinen/ruukin työmies/puuseppä/suutari/räätäli/seppä/laivanrakentaja', 'palvelija/ajuri/merimies/sotilas/kauppias/lukkari/virkamies'] },
    { from: 1890, jobs: ['maatyöläinen/metsätyömies/torppari/pienviljelijä/pienviljelijä/talollinen/suurtilallinen', 'tehdastyöläinen/sahatyöläinen/kutoja/kirvesmies/viilaaja/kirjaltaja/konemestari', 'kotiapulainen/pesijä/myyjä/rautatieläinen/konttoristi/kansakoulunopettaja/kauppias'] },
    { from: 1922, jobs: ['maatyöläinen/metsätyömies/pienviljelijä/pienviljelijä/pienviljelijä/talollinen/suurtilallinen', 'tehdastyöläinen/sahatyöläinen/kutoja/kirvesmies/viilaaja/kirjaltaja/konemestari', 'kotiapulainen/pesijä/myyjä/rautatieläinen/konttoristi/kansakoulunopettaja/kauppias'] },
    { from: 1945, jobs: ['metsuri/pienviljelijä/pienviljelijä/karjakko/maanviljelijä/maanviljelijä/tilanomistaja', 'ompelija/tehdastyöläinen/rakennusmies/hitsaaja/sähköasentaja/paperimies/insinööri', 'siivooja/myyjä/linja-autonkuljettaja/konttoristi/sairaanhoitaja/opettaja/lääkäri'] },
    { from: 1985, jobs: ['marjanpoimija/maataloustyöntekijä/karjatilallinen/viljelijä/metsäkoneenkuljettaja/viljelijä/metsänhoitaja', 'kokoonpanija/varastotyöntekijä/rakennustyöntekijä/koneistaja/sähköasentaja/prosessinhoitaja/tuotekehitysinsinööri', 'siivooja/myyjä/lähihoitaja/bussinkuljettaja/sairaanhoitaja/opettaja/ohjelmoija'] },
    { from: 2035, jobs: ['kasvihuonetyöntekijä/luomuviljelijä/viljelijä/hiilimetsuri/droonilentäjä/viljelijä/geeninjalostaja', 'huoltoasentaja/purkutyöntekijä/moduulirakentaja/akkuasentaja/robottihuoltaja/vetyteknikko/materiaali-insinööri', 'kotipalvelija/kuljettaja/hoiva-avustaja/lähihoitaja/opettaja/data-analyytikko/tekoälytarkastaja'] },
].map((e) => ({ from: e.from, jobs: e.jobs.map((s) => s.split('/')) }));

let language = { id: 0, swedish: false };

const era = (list, year) => list.reduce((best, item) => (year >= item.from ? item : best), list[0]);
const pick = (list, r) => list[Math.floor(r * list.length)];

export function birthYear(engine, i) {
    return engine.year - engine.age[i] - (engine.birthMonth[i] >= engine.month ? 1 : 0);
}

export function nameOf(engine, i) {
    const id = engine.id[i];
    const [a, b, c] = [hash01(id, 11), hash01(id, 12), hash01(id, 13)];
    const woman = engine.sex[i] === 0;
    if (engine.foreign[i]) {
        const [women, men, last] = FOREIGN[Math.floor(c * FOREIGN.length)];
        return `${pick(woman ? women : men, a)} ${pick(last, b)}`;
    }
    const born = birthYear(engine, i);
    const region = engine.settlement.regionNames[engine.settlement.places[engine.place[i]].region];
    const share = { Ahvenanmaa: 0.88, Pohjanmaa: 0.5, Uusimaa: 0.09, 'Varsinais-Suomi': 0.06 }[region] || 0;
    // Kieli arvotaan kerran, jotta nimi ei vaihdu muutossa
    const swedish = language.id === id ? language.swedish : c < share;
    language = { id, swedish };
    const set = era(swedish ? SWEDISH : NAMES, born);
    return `${pick(woman ? set.women : set.men, a)} ${pick(swedish ? SWEDISH_SURNAMES : SURNAMES, b)}`;
}

export function workOf(engine, i) {
    const { year } = engine;
    const age = engine.age[i];
    switch (engine.status[i]) {
        case STATUS.CHILD:
            if (age < 7) return 'lapsi';
            if (year < 1870) return 'lapsi, auttaa kotitöissä';
            return age < 16 || year < 1921 ? 'koululainen' : 'opiskelija';
        case STATUS.PENSIONER:
            return year < 1957 ? 'vanhus, elää perheensä luona' : 'eläkeläinen';
        case STATUS.UNEMPLOYED:
            return 'työtön';
        case STATUS.OTHER:
            return year < 1960 ? 'työskentelee kotona' : 'työelämän ulkopuolella';
        default: {
            const sector = engine.sector[i] === SECTOR.NONE ? SECTOR.SERVICES : engine.sector[i];
            const jobs = era(JOBS, year).jobs[sector];
            return jobs[Math.min(jobs.length - 1, Math.floor((engine.talent[i] / 256) * jobs.length))];
        }
    }
}

export function placeOf(engine, placeIndex) {
    const p = engine.settlement.places[placeIndex];
    if (p.city) return p.name;
    if (p.name === 'Luovutettu Karjala') return 'Karjala, maaseutu';
    if (p.name === 'Petsamo') return 'Petsamo';
    return `${p.name}, ${p.name === 'Ahvenanmaa' ? 'saaristo' : 'muu maakunta'}`;
}
