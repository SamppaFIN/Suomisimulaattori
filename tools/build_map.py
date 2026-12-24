#!/usr/bin/env python3
"""Rakentaa data/map.json-tiedoston avoimista paikkatiedoista.

Lähteet
  * Natural Earth 1:10m (public domain): maakunnat, maat, järvet
  * GeoNames (CC BY 4.0) npm-paketin all-the-cities kautta: taajamat

Luovutettujen alueiden (Karjala, Salla, Petsamo) itärajat on piirretty tähän
käsin suuntaa-antavasti. Länsi- ja rannikkorajat tulevat Natural Earthista.

Käyttö:
  pip install shapely pyproj pyshp
  python3 tools/build_map.py <natural-earth-kansio> tools/places.json data/map.json

Koordinaatisto: ETRS-TM35FIN, yksikkö kilometri, y kasvaa etelään.
"""
import json
import sys

import shapefile
import shapely
from pyproj import Transformer
from shapely.geometry import MultiPolygon, Point, Polygon, box, shape
from shapely.ops import unary_union

NE, PLACES, OUT = sys.argv[1:4]
E0, N0 = 40.0, 7810.0  # origo kilometreinä
_tm = Transformer.from_crs(4326, 3067, always_xy=True)


def project(lon, lat):
    e, n = _tm.transform(lon, lat)
    return e / 1000 - E0, N0 - n / 1000


def to_world(geom):
    return shapely.make_valid(shapely.transform(geom, project, interleaved=False))


def read(name):
    r = shapefile.Reader(f"{NE}/{name}/{name}.shp", encoding="utf-8")
    fields = [f[0] for f in r.fields[1:]]
    for s in r.iterShapeRecords():
        yield dict(zip(fields, s.record)), s.shape


REGIONS = {
    "Uusimaa": "Uusimaa",
    "Finland Proper": "Varsinais-Suomi",
    "Satakunta": "Satakunta",
    "Tavastia Proper": "Kanta-Häme",
    "Pirkanmaa": "Pirkanmaa",
    "Päijät-Häme": "Päijät-Häme",
    "Kymenlaakso": "Kymenlaakso",
    "South Karelia": "Etelä-Karjala",
    "Southern Savonia": "Etelä-Savo",
    "Northern Savonia": "Pohjois-Savo",
    "North Karelia": "Pohjois-Karjala",
    "Central Finland": "Keski-Suomi",
    "Southern Ostrobothnia": "Etelä-Pohjanmaa",
    "Ostrobothnia": "Pohjanmaa",
    "Central Ostrobothnia": "Keski-Pohjanmaa",
    "Northern Ostrobothnia": "Pohjois-Pohjanmaa",
    "Kainuu": "Kainuu",
    "Lapland": "Lappi",
}

# (lat, lon) – leikataan myöhemmin Venäjän maa-alueella
CEDED = {
    "Luovutettu Karjala": [
        [(60.0, 28.3), (60.1, 29.7), (60.17, 29.93), (60.15, 30.01), (60.28, 30.1),
         (60.42, 30.2), (60.46, 30.45), (60.5, 30.9), (60.6, 31.3), (61.0, 32.0),
         (61.22, 32.17), (61.4, 32.35), (61.7, 32.5), (61.8, 32.75), (61.86, 33.02),
         (61.98, 33.05), (62.1, 32.85), (62.25, 32.65), (62.5, 32.15), (62.75, 31.8),
         (62.93, 31.55), (62.7, 31.0), (61.5, 28.6), (60.9, 27.7), (60.4, 27.6)],
        [(59.9, 26.6), (59.9, 28.9), (60.25, 28.9), (60.25, 26.6)],
    ],
    "Petsamo": [
        [(68.5, 28.3), (68.45, 28.75), (68.55, 29.6), (68.75, 30.5), (69.0, 31.2),
         (69.3, 31.8), (69.5, 31.95), (69.65, 32.0), (69.8, 32.0), (70.0, 32.0),
         (70.05, 30.6), (69.5, 28.9), (68.9, 28.2)],
    ],
    "Salla": [
        [(67.69, 29.95), (67.35, 30.7), (67.0, 31.0), (66.7, 30.75), (66.4, 30.4),
         (66.12, 30.0), (66.2, 29.5), (66.9, 28.9), (67.4, 29.4)],
    ],
}


def polys(geom, min_area=0.0):
    if geom.is_empty:
        return []
    parts = geom.geoms if hasattr(geom, "geoms") else [geom]
    out = []
    for p in parts:
        if isinstance(p, (MultiPolygon,)):
            out += polys(p, min_area)
        elif isinstance(p, Polygon) and p.area >= min_area:
            out.append(p)
    return out


def rings(geom, min_area=0.0, prec=1):
    """Ulkoringit litteinä kokonaislukulistoina (0,1 km)."""
    out = []
    for p in polys(geom, min_area):
        flat = []
        for x, y in p.exterior.coords[:-1]:
            a, b = round(x * 10**prec), round(y * 10**prec)
            if flat[-2:] != [a, b]:
                flat += [a, b]
        if len(flat) >= 6:
            out.append(flat)
    return out


def main():
    region_geoms, aland = {}, []
    for d, s in read("ne_10m_admin_1_states_provinces"):
        if d["adm0_a3"] == "FIN" and d["name"] in REGIONS:
            region_geoms[REGIONS[d["name"]]] = to_world(shape(s))
        elif d["adm0_a3"] in ("ALD", "FIN"):
            aland.append(to_world(shape(s)))
    region_geoms["Ahvenanmaa"] = unary_union(aland)
    names = list(region_geoms)
    simplified = shapely.coverage_simplify([region_geoms[n] for n in names], 0.7)
    region_geoms = dict(zip(names, simplified))
    finland = unary_union(list(region_geoms.values())).buffer(0.05)

    view = box(-1100, -500, 1900, 2000)
    neighbours, russia = [], None
    for d, s in read("ne_10m_admin_0_countries"):
        if d["ADM0_A3"] in ("SWE", "NOR", "RUS", "EST", "LVA", "LTU", "DNK", "POL", "BLR"):
            g = shape(s)
            g = shapely.make_valid(g).intersection(box(4, 53, 50, 72.5))
            g = to_world(g)
            if d["ADM0_A3"] == "RUS":
                russia = g
            neighbours.append(g)
    neigh = unary_union(neighbours).difference(finland.buffer(0.4)).intersection(view)

    ceded = {}
    for name, shapes in CEDED.items():
        g = unary_union([Polygon([project(lon, lat) for lat, lon in ring]) for ring in shapes])
        ceded[name] = g.intersection(russia).difference(finland).buffer(-0.2).buffer(0.2).simplify(0.6)

    lakes_in, lakes_out = [], []
    home = unary_union([finland, *ceded.values()]).buffer(5)
    for layer in ("ne_10m_lakes", "ne_10m_lakes_europe"):
        for d, s in read(layer):
            b = s.bbox
            if b[0] > 40 or b[2] < 8 or b[1] > 71 or b[3] < 57:
                continue
            g = to_world(shape(s))
            if g.intersects(home):
                lakes_in.append(g)
            elif g.area > 120:
                lakes_out.append(g)
    lakes_in = unary_union(lakes_in).simplify(0.45)
    lakes_out = unary_union(lakes_out).simplify(2)

    # Taajamat: [x, y, paino] maakunnittain; käytetään maaseudun asutuksen sijoitteluun
    ceded_solid = {n: g for n, g in ceded.items()}
    towns = {n: [] for n in [*names, *ceded_solid]}
    for name, cc, lon, lat, pop, _ in json.load(open(PLACES, encoding="utf-8")):
        p = Point(*project(lon, lat))
        table = region_geoms if cc == "FI" else ceded_solid
        for rn, g in table.items():
            if g.distance(p) < 2:
                towns[rn].append([round(p.x, 1), round(p.y, 1), max(1, round(pop**0.5))])
                break

    data = {
        "yksikko": "0.1 km, ETRS-TM35FIN, origo E 40 km / N 7810 km",
        "lahteet": "Natural Earth (public domain), GeoNames (CC BY 4.0)",
        "maakunnat": [
            {"nimi": n, "renkaat": rings(region_geoms[n], 1.2), "taajamat": towns[n],
             "keski": [round(v, 1) for v in region_geoms[n].representative_point().coords[0]]}
            for n in names
        ],
        "luovutetut": [
            {"nimi": n, "renkaat": rings(g, 3), "taajamat": towns[n]} for n, g in ceded.items()
        ],
        "jarvet": rings(lakes_in, 5) + rings(lakes_out, 100),
        "saaret": rings(MultiPolygon([Polygon(r) for p in polys(lakes_in, 100) for r in p.interiors
                                      if Polygon(r).area > 12]), 0),
        "naapurit": rings(neigh.simplify(1.6), 25),
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print({n: (len(m["renkaat"]), len(m["taajamat"])) for n, m in
           [(m["nimi"], m) for m in data["maakunnat"] + data["luovutetut"]]})
    print("järvet", len(data["jarvet"]), "saaret", len(data["saaret"]), "naapurit", len(data["naapurit"]))
    print("Suomi", [round(v) for v in finland.bounds], round(finland.area), "km²")
    print({n: round(g.area) for n, g in ceded.items()})


main()
