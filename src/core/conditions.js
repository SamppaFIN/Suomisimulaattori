/** Ehtolauseet, joilla data-tiedostojen kortit, tapahtumat ja tekstit sidotaan maailman tilaan. */

/**
 * Yksi ehto: "lippu", "!lippu", "avain=arvo", "avain!=arvo", "mittari>=62" tai "mittari<45".
 * @param {(key: string) => any} get palauttaa lipun tai mittarin arvon
 */
function test(condition, get) {
    const compare = /^(\w+)(>=|<|!=|=)(.+)$/.exec(condition);
    if (compare) {
        const [, key, op, value] = compare;
        const v = get(key);
        if (op === '>=') return v >= Number(value);
        if (op === '<') return v < Number(value);
        return (String(v) === value) === (op === '=');
    }
    return condition[0] === '!' ? !get(condition.slice(1)) : Boolean(get(condition));
}

export const holds = (conditions, get) => !conditions || conditions.every((c) => test(c, get));

/** Teksti on joko merkkijono tai lista vaihtoehtoja, joista ensimmäinen ehtonsa täyttävä valitaan. */
export const textOf = (text, get) => (Array.isArray(text) ? text.find((t) => holds(t.ehto, get))?.teksti ?? '' : text || '');
