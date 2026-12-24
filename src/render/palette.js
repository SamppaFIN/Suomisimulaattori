/** Kartan pisteiden värit. Tarkistettu värinäön kannalta (kolme luokkaa kaikki parit, rampit yhdellä sävyllä). */
import { CLASS, SECTOR, STATUS } from '../core/engine.js';

export const NEUTRAL = '#6f8290';
/** Rintamalla olevat näkyvät omalla värillään, paitsi ikänäkymässä, jossa vaalein sävy on jo lapsilla. */
export const SOLDIER = '#ffffff';
export const SOLDIER_KIND = 4;

export const MODES = {
    toimiala: {
        nimi: 'Työ',
        luokat: [
            { nimi: 'Maa- ja metsätalous', vari: '#c9941a' },
            { nimi: 'Teollisuus', vari: '#e8567c' },
            { nimi: 'Palvelut', vari: '#3d9be9' },
            { nimi: 'Lapset ja eläkeläiset', vari: NEUTRAL },
        ],
        luokka: (e, i) => (e.sector[i] === SECTOR.NONE ? 3 : e.sector[i]),
    },
    tulot: {
        nimi: 'Tulot',
        luokat: [
            { nimi: 'Alle 2 000 €/kk tai ilman työtä', vari: '#8a6432' },
            { nimi: '2 000–4 500 €/kk', vari: '#cf9a3c' },
            { nimi: 'Yli 4 500 €/kk', vari: '#ffe0a0' },
            { nimi: 'Lapset ja eläkeläiset', vari: '#566a78' },
        ],
        luokka: (e, i) => {
            const c = e.classOf(i);
            return c === CLASS.LOW ? 0 : c === CLASS.MID ? 1 : c === CLASS.HIGH ? 2 : 3;
        },
    },
    ika: {
        nimi: 'Ikä',
        luokat: [
            { nimi: '0–14 v', vari: '#e2f8f3' },
            { nimi: '15–39 v', vari: '#93dbd0' },
            { nimi: '40–64 v', vari: '#46aca4' },
            { nimi: '65 v tai yli', vari: '#277f7c' },
        ],
        luokka: (e, i) => (e.age[i] < 15 ? 0 : e.age[i] < 40 ? 1 : e.age[i] < 65 ? 2 : 3),
    },
};

export { STATUS };
