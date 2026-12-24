/** Harva vuosisarja, jonka väliin jäävät vuodet interpoloidaan lineaarisesti. */
export class Series {
    constructor(points) {
        this.years = Object.keys(points).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
        this.values = this.years.map((y) => points[y]);
    }

    at(year) {
        const { years, values } = this;
        if (year <= years[0]) return values[0];
        const last = years.length - 1;
        if (year >= years[last]) return values[last];
        let lo = 0;
        let hi = last;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (years[mid] <= year) lo = mid;
            else hi = mid;
        }
        const t = (year - years[lo]) / (years[hi] - years[lo]);
        return values[lo] + t * (values[hi] - values[lo]);
    }
}
