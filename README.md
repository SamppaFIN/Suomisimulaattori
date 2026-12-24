# Suomisimulaattori 3.0

Suomi vuodesta 1800 vuoteen 2100 selaimessa. Yksi piste kartalla on sata ihmistä. He syntyvät, muuttavat, tekevät työtä ja kuolevat tilastojen tahdissa vuoteen 2024 asti. Vuodesta 2025 eteenpäin päätökset teet sinä.

## Mitä voit tehdä

- **Katso historia.** Nälkävuodet, sodat, Karjalan evakot, suuri muutto ja lama näkyvät kartalla ja kaavioissa. Aikajanaa voi vetää mihin vuoteen tahansa.
- **Seuraa ihmistä.** Klikkaa pistettä tai paina *Seuraa ihmistä*, niin näet yhden kuvitteellisen elämän vaiheet.
- **Johda Suomea.** Säädä veroja, eläkeikää, palveluja ja maahanmuuttoa, vastaa päätöskortteihin ja pärjää vaaleissa neljän vuoden välein. Peli päättyy vaalitappioon, velkakriisiin (velka yli 200 % BKT:stä) tai vuoteen 2100.

Välilyönti käynnistää ja pysäyttää ajan, nuolinäppäimet siirtävät aikajanaa.

## Käynnistys

Sivu on pelkkiä staattisia tiedostoja ilman käännösvaihetta. Se tarvitsee palvelimen, koska data ladataan `fetch`-kutsuilla:

```sh
npm start        # python3 -m http.server 8000
```

Avaa `http://localhost:8000`. GitHub Pages toimii sellaisenaan. Osoitteen perään voi lisätä vuoden, esimerkiksi `#1940` tai `#2025`.

## Testit

```sh
npm test         # Node 20 tai uudempi, ei riippuvuuksia
```

Testit tarkistavat muun muassa, että väkiluku seuraa tilastoa joka vuosi 1800–2024, käännevuodet osuvat kohdalleen, luovutettu Karjala tyhjenee ja täyttyy oikein, kukaan ei asu järvessä, sama siemen antaa saman historian ja perusura pysyy lähellä Tilastokeskuksen vuoden 2024 väestöennustetta.

## Miten malli toimii

| Osa | Tiedosto | Tehtävä |
|---|---|---|
| Moottori | `src/core/engine.js` | Kuukausiaskel, syntymät, kuolemat, muutot, ammatit, tilannekuvat kelausta varten |
| Väestö | `src/core/demography.js` | Kuolleisuus ja syntyvyys iän mukaan |
| Asutus | `src/core/settlement.js` | Missä ihmiset asuvat minäkin vuonna, luovutetut alueet |
| Talous | `src/core/economy.js` | BKT, verot, menot, velka, kannatus, vaalit, päätökset |
| Kartta | `src/render/map_view.js` | WebGL2-pisteet, varalla tavallinen canvas |

**Historia 1800–2024.** Syntyneet, kuolleet ja väkiluku ohjataan tilastosarjoilla. Ikärakenne, eliniänodote ja keski-ikä syntyvät mallista. Syntyneiden ja kuolleiden erotuksen ja väkiluvun muutoksen väliin jäävä osuus on muuttoliikettä.

**Tulevaisuus 2025–2100.** Väestö elää eteenpäin samalla mallilla. Talouden kasvu, velka ja kannatus riippuvat valinnoista. Kertoimet on viritetty niin, että lähtötaso vastaa vuotta 2024 ja päätökset vaikuttavat uskottavaan suuntaan. Tämä on peli, ei ennuste.

## Tiedot ja niiden tarkkuus

Luvut on koottu tiedostoon `data/history.json`. Väliin jäävät vuodet on interpoloitu.

**Tarkistettu hakutuloksista** (Tilastokeskuksen julkaisut ja niitä siteeraavat lähteet):

- väkiluku 1800, 1850, 1900, 1950, 2023 ja 2024
- kuolleet 1868, syntyneet 1947, syntyneet ja kuolleet 1949 ja 2023
- maatalouden osuus 1880–1950, teollisuuden osuus 1880 ja 1940
- veroaste 1980 ja 2024, julkinen velka ja alijäämä 2024
- Viipurin väkiluku 1812–1939 ja evakkojen määrä
- väestöennusteen 2024 päätulokset

**Arvioita**, jotka kannattaa tarkistaa ennen kuin lukuja lainaa muualle:

- muut vuodet kuin edellä mainitut, erityisesti BKT, työttömyys ja imeväiskuolleisuus 1800-luvulla
- julkinen talous ennen vuotta 1970
- kaupunkien väkiluvut pyöristettyinä ja maakuntien väkiluvut ennen vuotta 1975
- luovutettujen alueiden rajat, jotka on piirretty käsin
- palkat, ammatit ja yksittäisten ihmisten elämät, jotka ovat mallin keksimiä

Lähteitä Tilastokeskukselta:

- [Väestöennuste 31.12.2024](https://stat.fi/fi/julkaisu/cln1i9lg94af80bw1rxn0njfg)
- [Julkisyhteisöjen alijäämä ja velka 2024](https://stat.fi/fi/julkaisu/cm1kci8357j2207w7ed9wpx2k)
- [Kansantalouden vuositilinpito 2024](https://stat.fi/fi/julkaisu/cm1aquw8709du06w2yx3fs6oo)
- [Väestönmuutokset, StatFin-taulukko 12at](https://pxdata.stat.fi/PxWeb/pxweb/fi/StatFin/StatFin__kuol/statfin_kuol_pxt_12at.px)
- [Tietoaika 2/2005: luovutettujen alueiden väestö](https://stat.fi/tup/tietoaika/tilaajat/ta_02_05_luovutetut.html)

Tilastokeskuksen sivuja ei päästy avaamaan versiota tehtäessä, joten yllä tarkistetut luvut on poimittu hakutulosten otteista. Koko sarjan voi korvata suoraan StatFin-taulukolla.

### Kartan rakentaminen uudelleen

`data/map.json` on valmiina. Sen voi rakentaa uudelleen Natural Earthin 10 m -aineistosta:

```sh
pip install shapely pyproj pyshp
python3 tools/build_map.py <natural-earth-kansio> tools/places.json data/map.json
```

Kansiossa pitää olla aineistot `ne_10m_admin_0_countries`, `ne_10m_admin_1_states_provinces`, `ne_10m_lakes` ja `ne_10m_lakes_europe`, kukin omassa alikansiossaan.

## Lisenssit

- Karttapohja: [Natural Earth](https://www.naturalearthdata.com/), public domain
- Paikkojen sijainnit: [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Kirjasin: Finlandica, SIL Open Font License 1.1 (`fonts/OFL.txt`)
