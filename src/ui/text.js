/** Pieni alkukirjain lauseen keskelle, paitsi erisnimiin. */
const NAMES = /^(Android|EU|Helsinki|Itä-Karjala|Lapi|Lappi|Nato|Ryti|Saksa|Suome|Suomi|Venäjä|Windows)/;
export const lowerFirst = (text) => (NAMES.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1));
