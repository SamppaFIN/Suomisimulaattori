# Suomisimulaattori 3.1

Suomi vuodesta 1800 vuoteen 2100 selaimessa. Yksi piste kartalla on sata ihmistä. He syntyvät, muuttavat, tekevät työtä ja kuolevat tilastojen tahdissa vuoteen 2024 asti. Vuodesta 2025 eteenpäin päätökset teet sinä, ja halutessasi jo aiemmin.

## Mitä voit tehdä

- **Katso historia.** Nälkävuodet, sodat, Karjalan evakot, suuri muutto ja lama näkyvät kartalla ja kaavioissa. Aikajanaa voi vetää mihin vuoteen tahansa.
- **Seuraa sotia.** Suomen sota, molemmat maailmansodat ja sisällissota kulkevat kartalla kuukausi kerrallaan. Rintamalinjat liikkuvat, miehet lähtevät ja palaavat, ja kaatuneet, sotalapset ja evakot näkyvät. Aika hidastuu sodan ajaksi.
- **Pelaa historia toisin.** Haaraudu mistä tahansa vuodesta 1800–2022 ja valitse itse käännekohdissa, esimerkiksi Viapori 1808, viljan osto 1867, kesä 1917 tai Moskovan vaatimukset 1939. Osa valinnoista voi epäonnistua, ja puolustuskyky ja kansan eripura vaikuttavat todennäköisyyteen. Todellinen historia kulkee rinnalla vertailukohtana, ja jokaisen valinnan voi tehdä uudelleen. Oma Suomesi jatkuu lopuksi vuoteen 2100.
- **Seuraa ihmistä.** Klikkaa pistettä tai paina *Seuraa ihmistä*, niin näet yhden kuvitteellisen elämän vaiheet.
- **Johda Suomea.** Säädä veroja, eläkeikää, palveluja ja maahanmuuttoa, vastaa päätöskortteihin ja pärjää vaaleissa neljän vuoden välein. Peli päättyy vaalitappioon, velkakriisiin (velka yli 200 % BKT:stä) tai vuoteen 2100.

Välilyönti käynnistää ja pysäyttää ajan, nuolinäppäimet siirtävät aikajanaa.

## Käynnistys

Sivu on pelkkiä staattisia tiedostoja ilman käännösvaihetta. Se tarvitsee palvelimen, koska data ladataan `fetch`-kutsuilla:

```sh
npm start        # python3 -m http.server 8000
```

Avaa `http://localhost:8000`. GitHub Pages toimii sellaisenaan. Osoitteen perään voi lisätä vuoden, esimerkiksi `#1940` tai `#2025`. `#toisin-1939` aloittaa oman historian vuodesta 1939.

## Testit

```sh
npm test         # Node 20 tai uudempi, ei riippuvuuksia
```

Testit tarkistavat muun muassa, että väkiluku seuraa tilastoa joka vuosi 1800–2024, käännevuodet osuvat kohdalleen, luovutettu Karjala tyhjenee ja täyttyy oikein, kukaan ei asu järvessä, sama siemen antaa saman historian ja perusura pysyy lähellä Tilastokeskuksen vuoden 2024 väestöennustetta. Sodista tarkistetaan kaatuneiden määrät ja se, että kaikki palaavat kotiin. Vaihtoehtohistoriasta pelataan läpi joka käännekohdan joka vaihtoehto, sekä onnistunut että epäonnistunut.

## Miten malli toimii

| Osa | Tiedosto | Tehtävä |
|---|---|---|
| Moottori | `src/core/engine.js` | Kuukausiaskel, syntymät, kuolemat, muutot, ammatit, tilannekuvat kelausta varten |
| Väestö | `src/core/demography.js` | Kuolleisuus ja syntyvyys iän mukaan |
| Asutus | `src/core/settlement.js` | Missä ihmiset asuvat minäkin vuonna, luovutetut alueet |
| Sodat | `src/core/war.js`, `data/wars.json` | Vahvuudet, tappiot ja rintamalinjat kuukausittain |
| Vaihtoehtohistoria | `src/core/world.js`, `data/crossroads.json` | Käännekohdat, valintojen seuraukset, painopiste |
| Talous | `src/core/economy.js` | BKT, verot, menot, velka, kannatus, vaalit, päätökset |
| Kartta | `src/render/map_view.js` | WebGL2-pisteet, varalla tavallinen canvas |

**Historia 1800–2024.** Syntyneet, kuolleet ja väkiluku ohjataan tilastosarjoilla. Ikärakenne, eliniänodote ja keski-ikä syntyvät mallista. Syntyneiden ja kuolleiden erotuksen ja väkiluvun muutoksen väliin jäävä osuus on muuttoliikettä.

**Sodat.** Jokainen sota on aikataulu: montako on poissa kotoa, montako kuolee kuukaudessa ja missä rintama kulkee. Kaatuneet poimitaan rintamalla olevista, joten sota näkyy ikäpyramidissa.

**Pelaa toisin.** Todellisesta historiasta mitataan joka vuoden syntyvyys, kuolevuus ja muuttoliike. Haarassa ne ovat lähtötaso, jota valinnat muuttavat. Jos valitset joka kerta kuten historiassa, vuoden 2024 väkiluku osuu muutaman prosentin päähän todellisesta. Seuraukset ovat keksittyjä: ne on arvioitu peliä varten, ei tutkittu.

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
- kaatuneet talvisodassa (noin 26 000), jatkosodassa (noin 59 000–63 000) ja Lapin sodassa (noin 1 000)
- vuoden 1918 vankileirit, sotalasten määrä (noin 80 000), Lapin evakot (noin 100 000) ja ensimmäisen maailmansodan vallityöt (noin 100 000 miestä)
- Moskovan vaatimukset 1939 ja rauhanehdot keväällä 1944

**Arvioita**, jotka kannattaa tarkistaa ennen kuin lukuja lainaa muualle:

- muut vuodet kuin edellä mainitut, erityisesti BKT, työttömyys ja imeväiskuolleisuus 1800-luvulla
- julkinen talous ennen vuotta 1970
- kaupunkien väkiluvut pyöristettyinä ja maakuntien väkiluvut ennen vuotta 1975
- luovutettujen alueiden rajat, jotka on piirretty käsin
- palkat, ammatit ja yksittäisten ihmisten elämät, jotka ovat mallin keksimiä
- sotien rintamalinjat, joukkojen vahvuudet ja kuolleiden jako kuukausille

**Keksittyä** on kaikki, mitä Pelaa toisin -moodissa seuraa valinnoista, joita ei oikeasti tehty.

Lähteitä Tilastokeskukselta:

- [Väestöennuste 31.12.2024](https://stat.fi/fi/julkaisu/cln1i9lg94af80bw1rxn0njfg)
- [Julkisyhteisöjen alijäämä ja velka 2024](https://stat.fi/fi/julkaisu/cm1kci8357j2207w7ed9wpx2k)
- [Kansantalouden vuositilinpito 2024](https://stat.fi/fi/julkaisu/cm1aquw8709du06w2yx3fs6oo)
- [Väestönmuutokset, StatFin-taulukko 12at](https://pxdata.stat.fi/PxWeb/pxweb/fi/StatFin/StatFin__kuol/statfin_kuol_pxt_12at.px)
- [Tietoaika 2/2005: luovutettujen alueiden väestö](https://stat.fi/tup/tietoaika/tilaajat/ta_02_05_luovutetut.html)

Lähteitä sodista:

- [Suomen sodat 1939–1945, Kaleva](https://www.kaleva.fi/suomen-sodat-1939-1945/2198949) ja [luettelo Suomen sodista, Wikipedia](https://en.wikipedia.org/wiki/List_of_wars_involving_Finland)
- [Ensimmäisen maailmansodan vallityöt, Yle](https://yle.fi/a/20-152597) ja [kaatuneet suomalaiset, Yle](https://yle.fi/a/3-11075778)
- [Vuoden 1918 vankileirit, Wikipedia](https://en.wikipedia.org/wiki/Finnish_Civil_War_prison_camps)
- [Sotalapset](https://en.wikipedia.org/wiki/Finnish_war_children) ja [Lapin sota](https://en.wikipedia.org/wiki/Lapland_War), Wikipedia
- [Neuvostoliiton ehdotukset 14.10.1939](https://www.histdoc.net/pdf/NKID1939-10-14.pdf) ja [rauhanehdot 1944, Yle](https://yle.fi/a/20-150059)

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
