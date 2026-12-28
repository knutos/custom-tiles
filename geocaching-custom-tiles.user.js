// ==UserScript==
// @name         Geocaching Map – Custom Tile Layers
// @namespace    https://geocaching.com/userscripts/custom-tiles
// @version      1.56.161
// @description:no  Egne kartlag (XYZ/TMS/WMS/WMTS), stedssøk, koordinater, måling og 161 m-sirkler på geocaching.com-kartene
// @description  Any XYZ/TMS/WMS/WMTS layer on the geocaching.com maps (/map and /play/map), with a layer editor (URL auto-detect, capabilities browser, live preview, import/export) plus place/address search, coordinate, measuring and 161 m tools
// @match        https://www.geocaching.com/map/*
// @match        https://www.geocaching.com/play/map*
// @match        https://www.geocaching.com/geocache/*
// @match        https://www.geocaching.com/seek/cache_details.aspx*
// @run-at       document-start
// @grant        none
// @author       Knut Olav Sunde
// @license      MIT
// @homepageURL  https://knutos.github.io/custom-tiles/
// @supportURL   https://github.com/knutos/custom-tiles/issues
// @updateURL    https://knutos.github.io/custom-tiles/geocaching-custom-tiles.user.js
// @downloadURL  https://knutos.github.io/custom-tiles/geocaching-custom-tiles.user.js
// ==/UserScript==

/*
 * MIT License
 *
 * Copyright (c) 2026 Knut Olav Sunde
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
 * associated documentation files (the "Software"), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
 * following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial
 * portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
 * LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
 * EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
 * USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

(function () {
  'use strict';
  // gcctPerf() in the console: where the time goes – the browser's long tasks, time spent in the script's
  // busiest parts, and requests by host and path (no query strings, nothing personal).
  const PERF = { t0: performance.now(), long: { n: 0, ms: 0, max: 0 }, fn: {}, req: {} };
  const timed = (name, f) => function () {
    const t = performance.now();
    try { return f.apply(this, arguments); } finally {
      const d = performance.now() - t, o = PERF.fn[name] || (PERF.fn[name] = { n: 0, ms: 0, max: 0 });
      o.n++; o.ms += d; if (d > o.max) o.max = d;
    }
  };
  try {
    new PerformanceObserver(l => l.getEntries().forEach(e => { PERF.long.n++; PERF.long.ms += e.duration; PERF.long.max = Math.max(PERF.long.max, e.duration); })).observe({ type: 'longtask', buffered: true });
  } catch (e) { /* not supported */ }
  try {
    new PerformanceObserver(l => l.getEntries().forEach(e => {
      try {
        const u = new URL(e.name), k = u.host + u.pathname.replace(/\/\d+\/\d+\/\d+(\.\w+)?$/, '/{z}/{x}/{y}').replace(/GC[0-9A-Z]+/gi, 'GC…').replace(/\d{4,}/g, '…');
        const o = PERF.req[k] || (PERF.req[k] = { n: 0, ms: 0, max: 0 }); o.n++; o.ms += e.duration; o.max = Math.max(o.max, e.duration);
      } catch (err) { /* ignore */ }
    })).observe({ type: 'resource', buffered: true });
  } catch (e) { /* not supported */ }
  window.gcctPerf = () => {
    const r1 = o => Object.fromEntries(Object.entries(o).sort((a, b) => b[1].ms - a[1].ms).slice(0, 25).map(([k, v]) => [k, `${v.n}× ${Math.round(v.ms)} ms (max ${Math.round(v.max)})`]));
    const out = { secondsSinceStart: Math.round((performance.now() - PERF.t0) / 1000), longTasks: `${PERF.long.n}× ${Math.round(PERF.long.ms)} ms (max ${Math.round(PERF.long.max)})`, script: r1(PERF.fn), requests: r1(PERF.req) };
    console.log(JSON.stringify(out, null, 1)); return out;
  };

  const STORE_LAYERS = 'gcct.customLayers';
  const STORE_STATE = 'gcct.state';

  // Built-in presets. Use "Copy & edit" in the panel to customise one.
  // Layer definition fields:
  //   kind: 'xyz' (default) | 'wmts' | 'wms'
  //   url:  xyz  → {z} {x} {y} {-y} {s} {q}(quadkey)
  //         wmts → {TileMatrix} {TileRow} {TileCol}  (+ optional matrixIds {z: id})
  //         wms  → service endpoint; plus layers, styles, format, version, transparent
  const PRESETS = [
    { id: 'kv-topo', name: 'Kartverket Topo', type: 'base',
      url: 'https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png',
      maxNativeZoom: 18, attribution: '© Kartverket' },
    { id: 'kv-grey', name: 'Kartverket Gråtone', type: 'base',
      url: 'https://cache.kartverket.no/v1/wmts/1.0.0/topograatone/default/webmercator/{z}/{y}/{x}.png',
      maxNativeZoom: 18, attribution: '© Kartverket' },
    { id: 'kv-raster', name: 'Kartverket Toporaster', type: 'base',
      url: 'https://cache.kartverket.no/v1/wmts/1.0.0/toporaster/default/webmercator/{z}/{y}/{x}.png',
      maxNativeZoom: 18, attribution: '© Kartverket' },
    // The new topographic service behind norgeskart.no (MapProxy: matrices named '00'..'18').
    ...[['kv-std', 'Kartverket Standard (ny)', 'Kartverket Standard (new)', 'norgeskart_standard'],
        ['kv-gray', 'Kartverket Gråtone (ny)', 'Kartverket Grey (new)', 'norgeskart_gray'],
        ['kv-simple', 'Kartverket Forenklet (beta)', 'Kartverket Simplified (beta)', 'norgeskart_forenklet']].map(([id, no, en, ly]) => ({
      id, name_no: no, name: en, type: 'base', kind: 'wmts',
      url: `https://kart.api.kartverket.no/wmts/1.0.0/${ly}/default/webmercator/{TileMatrix}/{y}/{x}.png`,
      matrixIds: Object.fromEntries(Array.from({ length: 19 }, (_, z) => [z, String(z).padStart(2, '0')])),
      maxNativeZoom: 18, attribution: '© Kartverket' })),
    { id: 'otm', name: 'OpenTopoMap', type: 'base',
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', subdomains: 'abc',
      maxNativeZoom: 17, attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)' },
    { id: 'esri-img', name_no: 'Esri flyfoto', name: 'Esri World Imagery', type: 'base',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maxNativeZoom: 19, attribution: 'Tiles © Esri' },
    { id: 'osm', name: 'OpenStreetMap', type: 'base',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      maxNativeZoom: 19, attribution: '© OpenStreetMap contributors' },
    { id: 'esri-topo', name_no: 'Esri topografisk', name: 'Esri World Topo', type: 'base',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      maxNativeZoom: 18, attribution: 'Tiles © Esri' },

    // --- Overlays ---
    { id: 'kv-ruter', name: 'Turruter (Kartverket)', type: 'overlay', kind: 'wms',
      url: 'https://wms.geonorge.no/skwms1/wms.friluftsruter2', layers: 'Ruter', format: 'image/png',
      version: '1.3.0', transparent: true, attribution: '© Kartverket' },
    { id: 'kv-eiendom', name: 'Eiendomsgrenser (Kartverket)', type: 'overlay', kind: 'wms',
      url: 'https://wms.geonorge.no/skwms1/wms.matrikkel', layers: 'eiendomsgrense,eiendoms_id', format: 'image/png',
      version: '1.3.0', transparent: true, minZoom: 14, attribution: '© Kartverket (CC BY 4.0)' },
    { id: 'esri-hillshade', name_no: 'Terrengskygge (Esri)', name: 'Hillshade (Esri)', type: 'overlay', blend: 'multiply', opacity: 0.6,
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}',
      maxNativeZoom: 16, attribution: 'Hillshade © Esri' },
  ];

  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  // --- Language (English / Norsk bokmål) ------------------------------------
  // English text is written directly in the code; T() swaps in Norwegian when that is chosen.
  // Default: Norwegian if the page or browser is Norwegian, otherwise English. Change it in the layer panel.
  const NO_TEXT = {
    "Map layers": "Kartlag",
    "Edit this layer": "Rediger dette laget",
    "Delete this layer": "Slett dette laget",
    "Make an editable copy": "Lag en kopi du kan redigere",
    "Opacity (drag to make the layer more transparent)": "Synlighet (dra for å gjøre laget mer gjennomsiktig)",
    "Dim the map (drag left to fade it towards white)": "Demp kartet (dra mot venstre for å bleke det mot hvitt)",
    "Dim the selected background map (drag left to fade it towards white)": "Demp det valgte bakgrunnskartet (dra mot venstre for å bleke det mot hvitt)",
    "Opacity of the selected overlays (drag left to make them more transparent)": "Synlighet for de valgte overleggene (dra mot venstre for å gjøre dem mer gjennomsiktige)",
    "Close": "Lukk",
    "Close (Esc)": "Lukk (Esc)",
    "Paste a map address to add it…": "Lim inn en kartadresse for å legge den til …",
    "Add a map layer from this address": "Legg til et kartlag fra denne adressen",
    "Add": "Legg til",
    "Background map": "Bakgrunnskart",
    "Geocaching.com map": "Geocaching.com-kartet",
    "Open geocaching.com’s own map style menu": "Åpne geocaching.coms egen meny for kartstiler",
    "Geocaching.com map styles…": "Geocaching.com-kartstiler …",
    "Overlays": "Overlegg",
    "none": "ingen",
    "Show geocaching.com’s own map buttons too": "Vis også geocaching.coms egne kartknapper",
    "Add your own map layer": "Legg til ditt eget kartlag",
    "＋ New layer": "＋ Nytt lag",
    "Load layers from a file or text": "Hent kartlag fra en fil eller tekst",
    "Import": "Importer",
    "Save your layers to move or share them": "Lagre kartlagene dine for å flytte eller dele dem",
    "Export": "Eksporter",
    "Language": "Språk",
    "Toolbar": "Verktøylinje",
    "Favourite points": "Favorittpoeng",
    "Show ♥ and the number by caches on the map (from zoom 15)": "Vis ♥ og antallet ved cachene på kartet (fra zoom 15)",
    "From": "Fra",
    "favourite points": "favorittpoeng",
    "Show difficulty/terrain (D/T) below caches on the map (from zoom 15)": "Vis vanskelighet/terreng (D/T) under cachene på kartet (fra zoom 15)",
    "Difficulty/terrain (D/T) below the caches on the map (from zoom {z}, on/off)": "Vanskelighet/terreng (D/T) under cachene på kartet (fra zoom {z}, av/på)",
    "D/T is shown from zoom level {z}. Zoom in to see it.": "D/T vises fra zoomnivå {z}. Zoom inn for å se det.",
    "Mark caches nobody has found yet (FTF) on the map (from zoom 15)": "Merk cacher ingen har funnet ennå (FTF) på kartet (fra zoom 15)",
    "Caches nobody has found yet – FTF (from zoom {z}, on/off)": "Cacher ingen har funnet ennå – FTF (fra zoom {z}, av/på)",
    "FTF marks are shown from zoom level {z}. Zoom in to see them.": "FTF-merker vises fra zoomnivå {z}. Zoom inn for å se dem.",
    "Never found – first to find is still open": "Aldri funnet – første funn er fortsatt ledig",
    "Right-click on /play/map opens the site’s own menu (log, add to list, GPX) instead of ours": "Høyreklikk på /play/map åpner nettstedets egen meny (logg, legg i liste, GPX) i stedet for vår",
    "Show the zoom and coordinates at the bottom": "Vis zoom og koordinater nederst",
    "Hide the zoom and coordinates (show them again in Settings)": "Skjul zoom og koordinater (vis dem igjen i Innstillinger)",
    "Settings": "Innstillinger",
    "Right": "Høyre",
    "Left": "Venstre",
    "Top": "Øverst",
    "Bottom": "Nederst",
    "Buttons in": "Knapper i",
    " (default)": " (standard)",
    "Drag to move the toolbar to another edge": "Dra for å flytte verktøylinjen til en annen kant",
    "One line": "Én rekke",
    "Two lines": "To rekker",
    " (automatic)": " (automatisk)",
    "Right, one column": "Høyre, én kolonne",
    "Right, two columns": "Høyre, to kolonner",
    "Left, one column": "Venstre, én kolonne",
    "Left, two columns": "Venstre, to kolonner",
    "Delete “{name}”?": "Slette «{name}»?",
    " (copy)": " (kopi)",
    "Edit map layer": "Rediger kartlag",
    "Add a map layer": "Legg til kartlag",
    "Map source": "Kartkilde",
    "Map address (URL)": "Kartadresse (URL)",
    "Detect": "Gjenkjenn",
    "Paste almost any map link and press <b>Detect</b>. It understands:": "Lim inn nesten hvilken som helst kartlenke og trykk <b>Gjenkjenn</b>. Disse forstås:",
    "tile addresses with <code>{z}</code>, <code>{x}</code> and <code>{y}</code>": "flisadresser med <code>{z}</code>, <code>{x}</code> og <code>{y}</code>",
    "a single map tile copied from the browser’s developer tools": "én enkelt kartflis kopiert fra nettleserens utviklerverktøy",
    "WMS and WMTS services – the list of layers is fetched for you": "WMS- og WMTS-tjenester – lagoversikten hentes automatisk",
    "ArcGIS addresses ending in <code>/MapServer</code>": "ArcGIS-adresser som slutter på <code>/MapServer</code>",
    "How it is shown": "Visning",
    "Name in the layer list": "Navn i lagoversikten",
    "e.g. Turkart Buskerud": "f.eks. Turkart Buskerud",
    "Show as": "Vis som",
    "Overlay on top": "Overlegg oppå kartet",
    "Service type": "Tjenestetype",
    "Map tiles (XYZ)": "Kartfliser (XYZ)",
    "WMTS tiles": "WMTS-fliser",
    "WMS layer names": "WMS-lagnavn",
    "e.g. Ruter": "f.eks. Ruter",
    "Separate several names with commas.": "Skill flere navn med komma.",
    "Transparent background": "Gjennomsiktig bakgrunn",
    "More settings": "Flere innstillinger",
    "Highest zoom with real tiles": "Høyeste zoom med ekte fliser",
    "Closer than this, tiles are enlarged.": "Nærmere enn dette forstørres flisene.",
    "Subdomains for <code>{s}</code>": "Underdomener for <code>{s}</code>",
    "Flip the Y axis (TMS servers)": "Snu Y-aksen (TMS-servere)",
    "Image format": "Bildeformat",
    "WMS version": "WMS-versjon",
    "Styles": "Stiler",
    "Leave empty for the default": "La stå tom for standard",
    "Show from zoom level": "Vis fra zoomnivå",
    "Credit text": "Kildehenvisning",
    "e.g. © Kartverket": "f.eks. © Kartverket",
    "Preview on map": "Forhåndsvis på kartet",
    "Stop preview": "Stopp forhåndsvisning",
    "Cancel": "Avbryt",
    "Geocache": "Geocache",
    "Use clicked point": "Bruk klikkpunktet",
    "Remove pin": "Fjern merkenålen",
    "Your pin": "Merkenål",
    "Pin name": "Navn på merkenålen",
    "Click to rename": "Klikk for å gi nytt navn",
    "Drag to resize": "Dra for å endre høyden",
    "Looking up {code} …": "Slår opp {code} …",
    "Places and addresses": "Steder og adresser",
    "Searching places …": "Søker etter steder …",
    "Place (tag)": "Sted",
    "{code} not found.": "Fant ikke {code}.",
    "Route": "Rute",
    "Route: pick geocaches and pins, and export them as a GPX route": "Rute: velg geocacher og merkenåler, og eksporter dem som en GPX-rute",
    "Search code or name …": "Søk etter kode eller navn …",
    "Geocaches and pins nearest the middle of the map. Click one to add it to the route.": "Geocacher og merkenåler nærmest midten av kartet. Klikk på en for å legge den til i ruta.",
    "No stops yet.": "Ingen stopp ennå.",
    "Sort by nearest": "Sorter etter nærmeste",
    "Clear route": "Glem ruta",
    "Route from here": "Rute herfra",
    "{n} stops · {d}": "{n} stopp · {d}",
    "Solved": "Løst",
    "Found": "Funnet",
    "Owned": "Eiet",
    "Geocaches on the map": "Geocacher på kartet",
    "Cache list and route": "Cacheliste og rute",
    "Fold the site’s side panel away when the map opens": "Fell sammen nettstedets sidepanel når kartet åpnes",
    "Layout": "Utseende",
    "Elevation profile": "Høydeprofil",
    "Fetching heights …": "Henter høyder …",
    "No heights found for this route.": "Fant ingen høyder for denne ruta.",
    "lowest": "lavest",
    "highest": "høyest",
    "Along the straight lines between the stops; heights from Kartverket (Norway) or Open-Meteo.": "Langs de rette linjene mellom stoppene; høyder fra Kartverket (Norge) eller Open-Meteo.",
    "Home": "Hjem",
    "Home (on the map)": "Hjemme",
    "The route service is busy – try again in a moment.": "Ruteberegningen er opptatt – prøv igjen om litt.",
    "Calculated route": "Beregnet rute",
    "By bike from the start as far as a bike may go towards each geocache – not on paths, steps or ski trails – then on foot, the last bit in a straight line, and back to the bike. From OpenStreetMap.": "Med sykkel fra start så langt sykkelen kan mot hver cache – ikke på sti, trapp eller skiløype – så til fots, det siste stykket i luftlinje, og tilbake til sykkelen. Fra OpenStreetMap.",
    "By car from the start as far as the car may go towards each geocache – closed roads, gates, tracks and ski trails stop it – then on foot, the last bit in a straight line, and back to the car. From OpenStreetMap.": "Med bil fra start så langt bilen kan mot hver cache – stengte veger, bommer, traktorveger og skiløyper stopper den – så til fots, det siste stykket i luftlinje, og tilbake til bilen. Fra OpenStreetMap.",
    "Accepted": "Godtatt",
    "See-through": "Gjennomsiktig",
    "of it {d} through the terrain": "av det {d} beste vei gjennom terrenget",
    "to": "til",
    "Order": "Rekkefølge",
    "By car and bike": "Med bil og sykkel",
    "By car as far as the car may go, then by bike as far as a bike may go, the rest on foot – and back by bike to the car. From OpenStreetMap.": "Med bil så langt bilen kan kjøre, så med sykkel så langt sykkelen kan sykles, resten til fots – og tilbake med sykkel til bilen. Fra OpenStreetMap.",
    "Best way through the terrain up to": "Beste vei gjennom terrenget inntil",
    "never": "aldri",
    "Suggest a shorter order of the stops": "Foreslå en kortere rekkefølge på stoppene",
    "road check": "vegsjekk",
    "roads": "veger",
    "from memory": "fra minnet",
    "waited": "ventet",
    "drives": "bilturer",
    "walks": "gåturer",
    "Time used:": "Tidsbruk:",
    "Fetching the roads from OpenStreetMap …": "Henter vegene fra OpenStreetMap …",
    "The roads could not be checked (the road service did not answer), so the car may be shown on tracks and trails. Discard and try again in a minute.": "Vegene kunne ikke sjekkes (vegtjenesten svarte ikke), så bilen kan være lagt på traktorveger og stier. Forkast og prøv igjen om et minutt.",
    "Pause": "Pause",
    "Continue": "Fortsett",
    "Play the route": "Spill av ruta",
    "Stop": "Stopp",
    "Pace": "Tempo",
    "along the calculated route": "langs den beregnede ruta",
    "straight lines, walking pace": "luftlinje, gåtempo",
    "leg {i}": "etappe {i}",
    "where the car is left": "der bilen settes igjen",
    "where the bike is left": "der sykkelen settes igjen",
    "Calculated route – shown on the map": "Beregnet rute – vist i kartet",
    "Along the calculated route; heights from Kartverket (Norway) or Open-Meteo.": "Langs den beregnede ruta; høyder fra Kartverket (Norge) eller Open-Meteo.",
    "Along the calculated route.": "Langs den beregnede ruta.",
    "By car": "Med bil",
    "By bike": "Med sykkel",
    "On foot": "Til fots",
    "by car": "med bil",
    "by bike": "med sykkel",
    "on foot": "til fots",
    "straight line": "luftlinje",
    "A shorter order": "En kortere rekkefølge",
    "Visiting the stops in this order saves about {t} ({b} instead of {a}):": "Besøker du stoppene i denne rekkefølgen, sparer du ca. {t} ({b} i stedet for {a}):",
    "Change the order": "Endre rekkefølgen",
    "Keep my order": "Behold min rekkefølge",
    "about {t}": "ca. {t}",
    "Accept it to measure the legs and the total along it.": "Godta den for å måle etappene og totalen langs den.",
    "Accept": "Godta",
    "Discard": "Forkast",
    "Discard the calculated route": "Forkast den beregnede ruta",
    "How you travel between the geocaches": "Hvordan du kommer deg mellom cachene",
    "Calculate route": "Beregn rute",
    "Along roads and paths, and in a straight line from the nearest point on the path to each geocache. From OpenStreetMap.": "Langs veger og stier, og i luftlinje fra nærmeste punkt på stien til hver cache. Fra OpenStreetMap.",
    "Could not calculate the route: {e}": "Kunne ikke beregne ruta: {e}",
    "stop {n} ({name}) cannot be reached without crossing water": "stopp {n} ({name}) kan ikke nås uten å krysse vann",
    "Checking the order of the stops …": "Sjekker rekkefølgen på stoppene …",
    "Calculating the route …": "Beregner ruta …",
    "Calculating the route … leg {i} of {n}": "Beregner ruta … etappe {i} av {n}",
    "Hide the site’s icon at the posted coordinates": "Skjul nettstedets ikon ved oppgitte koordinater",
    "Solved caches you have found: only the smiley at the solved spot is left (with the marks on)": "Løste cacher du har funnet: bare smilefjeset ved den løste plassen blir igjen (når merkene er på)",
    "Crosshair": "Trådkors",
    "Copy the coordinates": "Kopier koordinatene",
    "Copy the coordinates under the cross": "Kopier koordinatene under krysset",
    "Copy the coordinates – turn on the crosshair first": "Kopier koordinatene – slå på trådkorset først",
    "The right-click menu here": "Høyreklikkmenyen her",
    "The right-click menu at the cross": "Høyreklikkmenyen ved trådkorset",
    "The right-click menu – turn on the crosshair first": "Høyreklikkmenyen – slå på trådkorset først",
    "Crosshair on/off – the coordinates are those under the cross": "Trådkors av/på – koordinatene er punktet under krysset",
    "A cross in the middle of the map; the coordinates at the bottom are those under it": "Et kryss midt på kartet; koordinatene nederst er punktet under det",
    "Previous view ({n} back)": "Forrige utsnitt ({n} tilbake)",
    "<b>Previous view</b> – back to where you were, up to 10 steps.": "<b>Forrige utsnitt</b> – tilbake dit du var, opptil 10 steg.",
    "On the map": "På kartet",
    "Behaviour": "Oppførsel",
    "What is drawn on the map – 161 m circles, marks, favourite points, D/T, FTF and type icons – is chosen with {icon} Show on map in the toolbar.": "Hva som tegnes på kartet – 161 m-sirkler, merker, favorittpoeng, D/T, FTF og typeikoner – velges med {icon} Vis på kartet i verktøylinjen.",
    "Show on map: 161 m circles, marks at solved caches, favourite points, D/T, FTF and type icons": "Vis på kartet: 161 m-sirkler, merker ved løste cacher, favorittpoeng, D/T, FTF og typeikoner",
    "Show on map": "Vis på kartet",
    "161 m circles": "161 m-sirkler",
    "Traditional caches, solved caches and physical stages": "Tradisjonelle cacher, løste cacher og fysiske steg",
    "Marks at solved caches": "Merker ved løste cacher",
    "Smiley when found, blue ? when the icon is elsewhere": "Smilefjes når funnet, blått ? når ikonet er et annet sted",
    "Difficulty/terrain (D/T)": "Vanskelighet/terreng (D/T)",
    "FTF – not found yet": "FTF – ikke funnet ennå",
    "Type icon on solved caches": "Typeikon på løste cacher",
    "The site’s “solved” icon doesn’t show the type": "Nettstedets «løst»-ikon viser ikke typen",
    "Zoom in to {z} to see it": "Zoom inn til {z} for å se det",
    "From zoom {z}": "Fra zoom {z}",
    "points": "poeng",
    "Hide all geocaches with the eye button in the toolbar.": "Skjul alle geocacher med øyeknappen i verktøylinjen.",
    "Help: what the buttons do, right-click and long-press, keys": "Hjelp: hva knappene gjør, høyreklikk og langt trykk, taster",
    "Help": "Hjelp",
    "The toolbar": "Verktøylinjen",
    "<b>Map layers</b> – background maps and overlays; add your own.": "<b>Kartlag</b> – bakgrunnskart og overlegg; legg til dine egne.",
    "<b>Search</b> places, addresses, coordinates and GC codes ( / ). <b>Home</b>, <b>my location</b> and <b>fullscreen</b> follow.": "<b>Søk</b> etter steder, adresser, koordinater og GC-koder ( / ). Deretter <b>hjem</b>, <b>min posisjon</b> og <b>fullskjerm</b>.",
    "<b>Measure</b> – click points (a click on a cache snaps to it), double-click for a new line, Esc to stop.": "<b>Mål</b> – klikk punkter (klikk på en cache festes til den), dobbeltklikk for ny linje, Esc for å stoppe.",
    "<b>Route</b> – geocaches and pins in order, downloaded as GPX for your GPS.": "<b>Rute</b> – geocacher og merkenåler i rekkefølge, lastet ned som GPX til GPS'en.",
    "<b>Geocaches on the map</b> – a list that follows the map (only on /map; /play/map has its own).": "<b>Geocacher på kartet</b> – en liste som følger kartet (bare på /map; /play/map har sin egen).",
    "<b>Show on map</b> – 161 m circles, marks at solved caches, favourite points, D/T, FTF and type icons, each with the zoom it shows from.": "<b>Vis på kartet</b> – 161 m-sirkler, merker ved løste cacher, favorittpoeng, D/T, FTF og typeikoner, hver med zoomnivået den vises fra.",
    "<b>Hide all geocaches</b> to see the map underneath.": "<b>Skjul alle geocacher</b> for å se kartet under.",
    "<b>Clear</b> measurements, single circles and pins.": "<b>Fjern</b> målinger, enkeltsirkler og merkenåler.",
    "<b>Settings</b> – toolbar position, language and how the script behaves.": "<b>Innstillinger</b> – verktøylinjens plassering, språk og hvordan skriptet oppfører seg.",
    "A green edge shows what is on or open.": "En grønn kant viser hva som er på eller åpent.",
    "<b>Right-click</b> – or <b>press and hold</b> on a touch screen – for coordinates in every format, a pin, a single 161 m circle, projection, measuring and Street View. Near a cache it snaps to the cache’s exact coordinates.": "<b>Høyreklikk</b> – eller <b>trykk og hold</b> på en berøringsskjerm – for koordinater i alle formater, merkenål, én 161 m-sirkel, projisering, måling og Street View. Nær en cache festes det til cachens nøyaktige koordinater.",
    "Drag dialogs by their title bar; the layer panel, search and settings open where you left them.": "Dra dialogene etter tittellinjen; kartlagpanelet, søket og innstillingene åpnes der du la dem.",
    "Keys: <b>/</b> search, <b>+</b> <b>−</b> zoom, <b>Esc</b> stops measuring and closes dialogs.": "Taster: <b>/</b> søk, <b>+</b> <b>−</b> zoom, <b>Esc</b> stopper måling og lukker dialoger.",
    "On <b>/play/map</b> the site only searches when you press <i>Search this area</i> – from zoom 15 it is pressed for you when you move the map; the extras follow its icons.": "På <b>/play/map</b> søker nettstedet bare når du trykker <i>Søk i dette området</i> – fra zoom 15 trykkes den for deg når du flytter kartet; tilleggene følger ikonene.",
    "On <b>/map</b> the geocaches load as you pan; the cache list follows the map.": "På <b>/map</b> lastes geocachene mens du flytter kartet; cachelista følger kartet.",
    "Open the user guide (PDF)": "Åpne brukerveiledningen (PDF)",
    "Show a small type icon on solved caches (from zoom 14)": "Vis et lite typeikon på løste cacher (fra zoom 14)",
    "Route window": "Rutevindu",
    "Zoom to it on the map": "Zoom til den på kartet",
    "Open the cache page in a new tab": "Åpne cachesiden i en ny fane",
    "Filter by code or name …": "Filtrer på kode eller navn …",
    "{n} of {m} geocaches on the map": "{n} av {m} geocacher på kartet",
    "{n} geocaches on the map, nearest the middle first": "{n} geocacher på kartet, nærmest midten først",
    "Show on the map and open the cache page": "Vis på kartet og åpne cachesiden",
    "Zoom in to see the geocaches here.": "Zoom inn for å se geocachene her.",
    "No geocaches here yet.": "Ingen geocacher her ennå.",
    "The geocaches are hidden – click the eye button in the toolbar to show them again.": "Geocachene er skjult – klikk på øyeknappen i verktøylinjen for å vise dem igjen.",
    "Geocaches on the map: a list that follows the map – click one to zoom to it": "Geocacher på kartet: en liste som følger kartet – klikk på en for å zoome til den",
    "Pin (tag)": "Nål",
    "In the route": "I ruta",
    "Move up": "Flytt opp",
    "Add to route": "Legg til i ruta",
    "Preview": "Forhåndsvis",
    "Back": "Tilbake",
    "Download GPX route": "Last ned GPX-rute",
    "Save as list": "Lagre som liste",
    "On paper": "På papir",
    "map and list, to print": "kart og liste, til utskrift",
    "A page with a map of the route and everything about the stops, to print or save as PDF": "En side med kart over ruta og alt om stoppene, til å skrive ut eller lagre som PDF",
    "Print": "Skriv ut",
    "The browser blocked the new tab – allow pop-ups for geocaching.com.": "Nettleseren blokkerte den nye fanen – tillat sprettoppvinduer for geocaching.com.",
    "Making the page …": "Lager siden …",
    "Could not make the page: {e}": "Kunne ikke lage siden: {e}",
    "Stops": "Stopp",
    "Made {d} with Geocaching Map – Custom Tile Layers.": "Laget {d} med Geocaching Map – Custom Tile Layers.",
    "through the terrain": "beste vei gjennom terrenget",
    "Take the route with you": "Ta med ruta",
    "On your GPS": "På GPS'en",
    "a GPX file": "en GPX-fil",
    "On Geocaching.com": "På Geocaching.com",
    "a list – also in the app": "en liste – også i appen",
    "Back to the stops": "Tilbake til stoppene",
    "Save": "Lagre",
    "Save the geocaches of the route, in order, as a list on geocaching.com – it shows up under Lists in the Geocaching app": "Lagre geocachene i ruta, i rekkefølge, som en liste på geocaching.com – den dukker opp under Lister i Geocaching-appen",
    "Name of the list": "Navn på listen",
    "Title of the printout": "Tittel på utskriften",
    "Title": "Tittel",
    "Not answering: {list}": "Svarer ikke: {list}",
    "Kartverket's place names (OpenStreetMap is used instead)": "Kartverkets stedsnavnsøk (OpenStreetMap brukes i stedet)",
    "Kartverket's addresses (OpenStreetMap is used instead)": "Kartverkets adressesøk (OpenStreetMap brukes i stedet)",
    "Photon (places abroad)": "Photon (steder i utlandet)",
    "Kartverket's elevation model did not answer, so some bits off the path are straight lines and the times leave out the slope there. Discard and try again in a minute.": "Kartverkets høydemodell svarte ikke, så noen strekninger utenfor sti er rette linjer, og tidene der tar ikke med brattheten. Forkast og prøv igjen om et minutt.",
    "Finding the way through the terrain … {i} of {n}": "Finner veien gjennom terrenget … {i} av {n}",
    "terrain": "terreng",
    "Pace on foot": "Tempo til fots",
    "High": "Høyt",
    "Middle": "Middels",
    "Low": "Lavt",
    "The route": "Ruta",
    "You have a route with {n} stops. Shall it be forgotten too?": "Du har en rute med {n} stopp. Skal den også glemmes?",
    "Clear all, the route too": "Fjern alt, også ruta",
    "Keep the route": "Behold ruta",
    "<b>Clear</b> measurements, single circles, pins – and the route, if you say so.": "<b>Fjern</b> målinger, enkeltsirkler, nåler – og ruta, om du vil.",
    "The background map did not come along": "Bakgrunnskartet kom ikke med",
    "Parallels and meridians, with latitude and longitude in the margin": "Breddesirkler og meridianer, med bredde og lengde i margen",
    "<b>Print the map</b> – what the map shows now, with a title of your own and a scale bar.": "<b>Skriv ut kartet</b> – det kartet viser nå, med egen tittel og målestokk.",
    "Map": "Kart",
    "zoom {z}": "zoom {z}",
    "Print the map": "Skriv ut kartet",
    "Print the map: what it shows now, with a title and a scale bar": "Skriv ut kartet: det som vises nå, med egen tittel og målestokk",
    "A page with what the map shows now – background, caches, labels and what you have drawn – with a scale bar, to print or save as PDF.": "En side med det kartet viser nå – bakgrunn, cacher, merker og det du har tegnet – med målestokk, til å skrive ut eller lagre som PDF.",
    "Make the page": "Lag siden",
    "The title at the top of the printout.": "Tittelen øverst på utskriften.",
    "{n} geocaches go in the list, in the order of the route; pins do not.": "{n} geocacher kommer med i listen, i rutas rekkefølge; merkenåler kommer ikke med.",
    "There are no geocaches in the route.": "Det er ingen geocacher i ruta.",
    "Saving …": "Lagrer …",
    "Saved as the list {link} – {n} geocaches. Open it under Lists in the Geocaching app.": "Lagret som listen {link} – {n} geocacher. Åpne den under Lister i Geocaching-appen.",
    "Could not save the list: {e}": "Kunne ikke lagre listen: {e}",
    "A route of {n} geocaches, made in Geocaching Map – Custom Tile Layers.": "En rute med {n} geocacher, laget i Geocaching Map – Custom Tile Layers.",
    "the site did not answer with a list": "nettstedet svarte ikke med en liste",
    "Full cache data": "Fulle cachedata",
    "Back to the start": "Tilbake til start",
    "End the route at the first stop again": "Avslutt ruta ved første stopp igjen",
    "round trip": "rundtur",
    "Each geocache with description, hint, attributes, logs and additional waypoints, like the GPX file on the cache page. Takes a moment, as every cache page is fetched.": "Hver geocache med beskrivelse, hint, attributter, logger og ekstra veipunkter, som GPX-fila på cachesiden. Tar litt tid, siden hver cacheside hentes.",
    "This is what the GPX file will contain – the map shows the whole route.": "Slik blir GPX-filen – kartet viser hele ruta.",
    "Name in GPS": "Navn i GPS",
    "Description": "Beskrivelse",
    "Coordinates": "Koordinater",
    "Leg": "Etappe",
    "Total": "Totalt",
    "Show on the map": "Vis på kartet",
    "Straight-line distances; the way there is always longer.": "Avstander i luftlinje; veien dit er alltid lengre.",
    "Added to the route: {name}": "Lagt til i ruta: {name}",
    "Geocaches on the map and your pins, nearest the middle first – search to find others. Click one here to add it to the route – or right-click a geocache or pin on the map and choose Add to route.": "Geocacher i kartutsnittet og merkenålene dine, nærmest midten først – søk for å finne andre. Klikk på en her for å legge den til i ruta – eller høyreklikk på en geocache eller nål i kartet og velg Legg til i ruta.",
    "Move down": "Flytt ned",
    "Remove": "Fjern",
    "Download GPX": "Last ned GPX",
    "All pins as GPX ({n})": "Alle merkenåler som GPX ({n})",
    "Pin {n}": "Nål {n}",
    "Zoom": "Zoom",
    "Zoom level – type a number to zoom": "Zoomnivå – skriv et tall for å zoome",
    "Hide all geocaches": "Skjul alle geocacher",
    "Favourite points on the map (from zoom {z}, on/off). The lowest number is set in Settings.": "Favorittpoeng på kartet (fra zoom {z}, av/på). Laveste antall velges i Innstillinger.",
    "Favourite points are shown from zoom level {z}. Zoom in to see them.": "Favorittpoeng vises fra zoomnivå {z}. Zoom inn for å se dem.",
    "Marks at solved caches (from zoom {z}, on/off)": "Merker ved løste cacher (fra zoom {z}, av/på)",
    "Marks are shown from zoom level {z}. Zoom in to see them.": "Merkene vises fra zoomnivå {z}. Zoom inn for å se dem.",
    "Show the geocaches again": "Vis geocachene igjen",
    "Physical stage": "Fysisk steg",
    "Final location": "Endelig plassering",
    "Drag to change the order (or use ↑ ↓)": "Dra for å endre rekkefølgen (eller bruk ↑ ↓)",
    "The overlay at the top of the list is drawn on top.": "Overlegget øverst i listen tegnes øverst.",
    "Geocaching": "Geocaching",
    "Background maps": "Bakgrunnskart",
    "Dimming": "Demping",
    "Opacity": "Synlighet",
    "geocaching.com’s own maps": "geocaching.coms egne kart",
    "Background maps from this script and your own": "Bakgrunnskart fra skriptet og dine egne",
    "Overlays from this script and your own": "Overlegg fra skriptet og dine egne",
    "All of geocaching.com’s maps are removed from the list.": "Alle geocaching.coms kart er fjernet fra listen.",
    "The cache types are not known yet, so no 161 m circles are drawn. (Details: type gcctReport() in the console.)": "Cachetypene er ikke kjent ennå, så ingen 161 m-sirkler tegnes. (Detaljer: skriv gcctReport() i konsollen.)",
    "161 m circles around traditional caches, physical stages and caches with solved coordinates (from zoom {z}). Right-click the map for a single circle anywhere.": "161 m-sirkler rundt tradisjonelle cacher, fysiske steg og cacher med løste koordinater (fra zoom {z}). Høyreklikk på kartet for én sirkel hvor som helst.",
    "Open the cache page": "Åpne cachesiden",
    "Estimated from the cache icon – can be a few metres off.": "Beregnet fra cacheikonet – kan være noen meter unna.",
    "Project a waypoint": "Projiser et veipunkt",
    "From": "Fra",
    "Bearing": "Retning",
    "Distance": "Avstand",
    "Unit": "Enhet",
    "Waypoint": "Veipunkt",
    "Project": "Projiser",
    "Any coordinate format works. Filled in with the point you clicked.": "Alle koordinatformater virker. Fylt ut med punktet du klikket på.",
    "The starting point is not a coordinate I understand.": "Startpunktet er ikke en koordinat jeg forstår.",
    "The bearing must be a number from 0 to 360.": "Retningen må være et tall fra 0 til 360.",
    "The distance must be a number greater than 0.": "Avstanden må være et tall større enn 0.",
    "Delete layer": "Slett kartlag",
    "Delete": "Slett",
    "Remove map": "Fjern kart",
    "Remove": "Fjern",
    "Drag to move": "Dra for å flytte",
    "Save layer": "Lagre laget",
    "Untitled layer": "Kartlag uten navn",
    "Preview: none of the {n} tiles could be loaded. Check the address, layer name and zoom levels.": "Forhåndsvisning: ingen av de {n} flisene kunne lastes. Sjekk adressen, lagnavnet og zoomnivåene.",
    "Preview: {n} tile loaded": "Forhåndsvisning: {n} flis lastet",
    "Preview: {n} tiles loaded": "Forhåndsvisning: {n} fliser lastet",
    ", {n} failed (usually just areas without data).": ", {n} feilet (vanligvis bare områder uten data).",
    "Preview: loading tiles…": "Forhåndsvisning: laster fliser …",
    "Fetching the list of layers…": "Henter lagoversikten …",
    "The server did not let the script read its list of layers directly.": "Serveren lot ikke skriptet lese lagoversikten direkte.",
    "Open {link} in a new tab, select everything (Ctrl+A), copy it, and paste it here:": "Åpne {link} i en ny fane, merk alt (Ctrl+A), kopier og lim det inn her:",
    "the layer list": "lagoversikten",
    "Paste the layer list here": "Lim inn lagoversikten her",
    "Read layer list": "Les lagoversikten",
    "Could not read the layer list ({e}).": "Kunne ikke lese lagoversikten ({e}).",
    "This service has no layers in the projection this map uses (Web Mercator).": "Tjenesten har ingen lag i projeksjonen dette kartet bruker (Web Mercator).",
    "This service lists no layers that can be shown.": "Tjenesten har ingen lag som kan vises.",
    "Type to filter the {n} layers…": "Skriv for å filtrere de {n} lagene …",
    "Hold Ctrl (⌘ on Mac) to choose several layers.": "Hold Ctrl (⌘ på Mac) for å velge flere lag.",
    "Showing “{name}”. Press Save layer to keep it.": "Viser «{name}». Trykk Lagre laget for å beholde det.",
    "Found {n} layers. Choose one in the list.": "Fant {n} lag. Velg ett i listen.",
    "This doesn't look like a map address the script knows. See the list of supported links above.": "Dette ser ikke ut som en kartadresse skriptet kjenner. Se listen over støttede lenker ovenfor.",
    "URL must start with http:// or https://": "Adressen må begynne med http:// eller https://",
    "A WMS layer needs at least one layer name.": "Et WMS-lag trenger minst ett lagnavn.",
    "Unknown placeholder {p} in the URL.": "Ukjent plassholder {p} i adressen.",
    "A WMTS template needs {TileMatrix}, {TileRow} and {TileCol}.": "En WMTS-mal trenger {TileMatrix}, {TileRow} og {TileCol}.",
    "A tile URL needs {z}, {x} and {y} (or {-y}, or {q}).": "En flisadresse trenger {z}, {x} og {y} (eller {-y} eller {q}).",
    "Filled {TileMatrixSet} with \"GoogleMapsCompatible\" – change it if the server names its Web Mercator set differently.": "Fylte inn {TileMatrixSet} med «GoogleMapsCompatible» – endre det hvis serveren kaller Web Mercator-settet noe annet.",
    "ArcGIS cached service – only works if it is tiled in Web Mercator.": "Bufret ArcGIS-tjeneste – fungerer bare hvis den er flislagt i Web Mercator.",
    "Converted a single tile URL to a template (guessed {o} order from the current view) – check the preview.": "Gjorde én flisadresse om til en mal (gjettet rekkefølgen {o} ut fra kartutsnittet) – sjekk forhåndsvisningen.",
    "Converted tile query parameters to a template.": "Gjorde flisparametrene om til en mal.",
    "Import map layers": "Importer kartlag",
    "Paste layers exported from this script, or open a saved <code>.json</code> file. You can also paste a single map address.": "Lim inn kartlag eksportert fra dette skriptet, eller åpne en lagret <code>.json</code>-fil. Du kan også lime inn én enkelt kartadresse.",
    "Paste here": "Lim inn her",
    "…or open a file": "… eller åpne en fil",
    "This is neither exported layer settings nor a map address.": "Dette er verken eksporterte laginnstillinger eller en kartadresse.",
    "Imported layer": "Importert kartlag",
    "Nothing was imported – the layer is already there or not valid.": "Ingenting ble importert – laget finnes allerede eller er ugyldig.",
    "Nothing was imported – the layers are already there or not valid.": "Ingenting ble importert – lagene finnes allerede eller er ugyldige.",
    "Imported {n} layer.": "Importerte {n} lag.",
    "Imported {n} layers.": "Importerte {n} lag.",
    " ({k} skipped)": " ({k} hoppet over)",
    "They are now in the layer panel.": "De ligger nå i kartlagpanelet.",
    "Export map layers": "Eksporter kartlag",
    "Your layer is below.": "Kartlaget ditt står nedenfor.",
    "Your {n} layers are below.": "De {n} kartlagene dine står nedenfor.",
    "Copy the text or save it as a file, then use <b>Import</b> on another computer or share it with a friend.": "Kopier teksten eller lagre den som fil, og bruk <b>Importer</b> på en annen datamaskin eller del den med en venn.",
    "Copy text": "Kopier teksten",
    "Save as file": "Lagre som fil",
    "Copied": "Kopiert",
    "You haven’t added any layers of your own yet. Use <b>＋ New layer</b> in the layer panel to add one.": "Du har ikke lagt til egne kartlag ennå. Bruk <b>＋ Nytt lag</b> i kartlagpanelet for å legge til ett.",
    "Click to switch coordinate format": "Klikk for å bytte koordinatformat",
    "Copy to clipboard": "Kopier",
    "Remove this map from the list": "Fjern dette kartet fra listen",
    "Remove “{name}” from the list? You can bring it back with “Restore removed maps”.": "Fjerne «{name}» fra listen? Du kan hente det tilbake med «Hent tilbake fjernede kart».",
    "Restore removed maps ({n})": "Hent tilbake fjernede kart ({n})",
    "Go home: {name}  (right-click the button to change)": "Gå hjem: {name}  (høyreklikk på knappen for å endre)",
    "Set your home address": "Angi hjemadressen din",
    "Set home address": "Angi hjemadresse",
    "Search for your address and pick it from the list. You can also right-click the map and choose “Set as home”.": "Søk etter adressen din og velg den i listen. Du kan også høyreklikke på kartet og velge «Sett som hjem».",
    "Remove home address": "Fjern hjemadressen",
    "Set as home": "Sett som hjem",
    "Home set: {name}": "Hjem satt: {name}",
    "Pin": "Merk",
    "Project…": "Projiser …",
    "Remove circle": "Fjern sirkelen",
    "161 m circle": "161 m-sirkel",
    "Measure from here": "Mål herfra",
    "Project a waypoint from this point.\n\nType the bearing in degrees and the distance in metres, for example:  45 250": "Projiser et veipunkt fra dette punktet.\n\nSkriv retningen i grader og avstanden i meter, for eksempel:  45 250",
    "Please type two numbers: the bearing in degrees and the distance in metres, for example 45 250.": "Skriv to tall: retningen i grader og avstanden i meter, for eksempel 45 250.",
    "No geocache positions found on this map yet, so no circles can be drawn. (Details: type gcctReport() in the console.)": "Fant ingen cacheposisjoner på kartet ennå, så ingen sirkler kan tegnes. (Detaljer: skriv gcctReport() i konsollen.)",
    "161 m circles are shown from zoom level {z}. Zoom in to see them.": "161 m-sirkler vises fra zoomnivå {z}. Zoom inn for å se dem.",
    "Zoom in  ( + )": "Zoom inn  ( + )",
    "Zoom out  ( − )": "Zoom ut  ( − )",
    "Search place, address or coordinates  ( / )": "Søk etter sted, adresse eller koordinater  ( / )",
    "Measure distance & bearing (click points, double-click for new line, Esc to stop)": "Mål avstand og retning (klikk punkter, dobbeltklikk for ny linje, Esc for å stoppe)",
    "161 m circles around all geocaches (from zoom {z}). Right-click the map for a single circle anywhere.": "161 m-sirkler rundt alle geocacher (fra zoom {z}). Høyreklikk på kartet for én sirkel hvor som helst.",
    "Show my location": "Vis min posisjon",
    "Hide my location": "Skjul min posisjon",
    "Fullscreen": "Fullskjerm",
    "Exit fullscreen": "Avslutt fullskjerm",
    "Clear all drawings": "Fjern alle tegninger",
    "Location unavailable: {e}": "Posisjonen er ikke tilgjengelig: {e}",
    "Find a place": "Finn et sted",
    "Place name, address or coordinates": "Stedsnavn, adresse eller koordinater",
    "Place name, address, coordinates or GC code": "Stedsnavn, adresse, koordinater eller GC-kode",
    "Posted coordinates": "Publiserte koordinater",
    "Solved coordinates": "Løste koordinater",
    "Places in Norway, addresses and places abroad appear as you type. A GC code finds the geocache. Use <b>↑</b> <b>↓</b> and <b>Enter</b> to pick one. Tip: press <b>/</b> on the map to open this box.": "Steder i Norge, adresser og steder i utlandet vises mens du skriver. En GC-kode finner geocachen. Bruk <b>↑</b> <b>↓</b> og <b>Enter</b> for å velge. Tips: trykk <b>/</b> på kartet for å åpne denne boksen.",
    "Search the whole world (OpenStreetMap)": "Søk i hele verden (OpenStreetMap)",
    "Coordinates": "Koordinater",
    "Places in Norway": "Steder i Norge",
    "Addresses in Norway": "Adresser i Norge",
    "Worldwide (OpenStreetMap)": "Hele verden (OpenStreetMap)",
    "Searching…": "Søker …",
    "Place": "Sted",
    "Abroad": "Utland",
    "Fetching {n} geocaches …": "Henter {n} geocacher …",
    "Could not fetch {list} – only in the route, without description.": "Fikk ikke hentet {list} – bare med i ruta, uten beskrivelse.",
    "Route with {n} stops from geocaching.com": "Rute med {n} stopp fra geocaching.com",
    "Some search services did not answer: {list}": "Noen søketjenester svarte ikke: {list}",
    "Places in Norway, addresses and places abroad appear as you type. Use <b>↑</b> <b>↓</b> and <b>Enter</b> to pick one. Tip: press <b>/</b> on the map to open this box.": "Steder i Norge, adresser og steder i utlandet vises mens du skriver. Bruk <b>↑</b> <b>↓</b> og <b>Enter</b> for å velge. Tips: trykk <b>/</b> på kartet for å åpne denne boksen.",
    "Nothing found.": "Ingen treff.",
    "Nothing found in Norway. Press Enter to search the whole world.": "Ingen treff i Norge. Trykk Enter for å søke i hele verden.",
    "The search service did not answer ({e}). Try again in a moment.": "Søketjenesten svarte ikke ({e}). Prøv igjen om litt.",
    "Address": "Adresse",
    "Could not find the cache positions on this page, so no circles can be drawn.": "Fant ikke cacheposisjonene på denne siden, så ingen sirkler kan tegnes."
    };
  function detectLang() {
    const saved = load('gcct.lang', null);
    if (saved === 'en' || saved === 'no') return saved;
    const l = (document.documentElement.lang || navigator.language || 'en').toLowerCase();
    return /^(nb|nn|no)\b/.test(l) ? 'no' : 'en';
  }
  let LANG = detectLang();
  function T(text, vars) {
    let out = (LANG === 'no' && NO_TEXT[text]) || text;
    if (vars) out = out.replace(/\{([\w-]+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    return out;
  }
  const presetName = d => (LANG === 'no' && d.name_no) || d.name;
  // Local date and time for file names (2026-10-28-121305), so several files on one day don't overwrite each other.
  const fileStamp = (n = new Date(), p2 = v => String(v).padStart(2, '0')) => `${n.getFullYear()}-${p2(n.getMonth() + 1)}-${p2(n.getDate())}-${p2(n.getHours())}${p2(n.getMinutes())}${p2(n.getSeconds())}`;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const newId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // Shared look: one set of colours, corner radii and shadows for every part of the interface.
  const UI_TOKENS = `.gcct,.gcct-dlg,.gcct-dock,.gcct-bar,.gcct-pop,.gcct-popup,.gcct-coord,.gcct-toast,.gcct-label{
      --ink:#1f2328;--muted:#59636e;--line:#e1e4e8;--line2:#c4cbd3;--soft:#f5f7f9;--hover:#edf0f3;
      --acc:#0969da;--acc-bg:#e8f2fd;--brand:#1f7a34;--brand-h:#186429;--danger:#c0262d;--danger-bg:#fdecec;
      --r:12px;--rc:8px;--ring:0 0 0 3px rgba(9,105,218,.2);
      --shadow:0 14px 36px rgba(16,24,40,.2),0 2px 6px rgba(16,24,40,.08);--shadow-s:0 2px 10px rgba(16,24,40,.2),0 0 0 1px rgba(16,24,40,.05)}
    @keyframes gcct-in{from{transform:translateY(-6px) scale(.985)}to{transform:none}}`;

  // Line icons (24×24, drawn with the current text colour) – same look in every browser, unlike emoji.
  const ICONS = {
    flag: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
    car: '<path d="M5 16V11.5L7 6.5h10l2 5V16z"/><path d="M5 11.5h14"/><circle cx="8" cy="16.5" r="1.6"/><circle cx="16" cy="16.5" r="1.6"/>',
    bike: '<circle cx="5.5" cy="16.5" r="3.5"/><circle cx="18.5" cy="16.5" r="3.5"/><path d="M5.5 16.5 9 9h6.5l3 7.5"/><path d="M12 16.5 9 9"/><path d="M14 6h2.5l-1 3"/>',
    walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M10 21l2-6 3 3v3"/><path d="M7 12.5l2.5-4.5 4 1 2.5 3.5H18"/><path d="M12 15l.5-5.5"/>',
    route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H16"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    ftf: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
    dt: '<path d="m2 20 7-12 4 6.5 2.5-3.5L22 20Z"/><path d="M7.5 20h9"/>',
    heart: '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8.2 3.4 4.8 6.8 4.6c2.1-.1 3.9 1.1 5.2 3 1.3-1.9 3.1-3.1 5.2-3 3.4.2 5.3 3.6 4.1 6.7-1.8 4.6-9.3 9.2-9.3 9.2Z"/>',
    layers: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4.2-4.2"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="4" cy="18" r="1.2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    ruler: '<path d="M2 17 17 2l5 5L7 22Z"/><path d="m6 13 2.5 2.5M9.5 9.5 12 12M13 6l2.5 2.5"/>',
    circles: '<circle cx="12" cy="12" r="9" stroke-dasharray="3.2 2.4"/><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/>',
    locate: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/><path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22"/>',
    expand: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
    shrink: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
    home: '<path d="M3 11 12 3l9 8"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
    pin: '<path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.8" r="2.3"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.1 4.9-4.9 2.1 2.1-4.9Z"/>',
    ring: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    solved: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1.2" fill="currentColor" stroke="none"/><path d="M8.2 14a4.4 4.4 0 0 0 7.6 0"/>',
    tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9Z"/><circle cx="8" cy="8" r="1.6"/>',
    cross: '<path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>',
    back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.9.7c0 1.8-2.5 2.2-2.5 3.8"/><circle cx="12" cy="17.2" r="1.1" fill="currentColor" stroke="none"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path d="M4 20 20 4"/>',
    person: '<circle cx="12" cy="4.8" r="2.3"/><path d="M9 21v-6.5H7.5V10a2.5 2.5 0 0 1 2.5-2.5h4a2.5 2.5 0 0 1 2.5 2.5v4.5H15V21Z"/>',
    print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    menu: '<circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>',
    copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    pencil: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
    duplicate: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M14.5 12v5M12 14.5h5"/><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
    grip: '<circle cx="9" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.4" fill="currentColor" stroke="none"/>',
    eraser: '<path d="m7 21-4.3-4.3a1.5 1.5 0 0 1 0-2.1l9.9-9.9a1.5 1.5 0 0 1 2.1 0l5.6 5.6a1.5 1.5 0 0 1 0 2.1L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
  };
  const icon = (name, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

  // geocaching.com wraps the whole page in one ASP.NET <form>. Any <button> without a type is a
  // submit button there, and clicking it posts the form and reloads the page. So every button we
  // create gets type="button", and as a safety net we cancel any submit that starts in our UI.
  const OUR_UI = '.gcct, .gcct-dlg, .gcct-bar, .gcct-pop, .gcct-coord';
  // Start with the site's side panel folded away (Settings): the panel is hidden from the very start of
  // the page – by what it looked like last time – and only shown again once it has been folded, without
  // its slide animation. So you never see it open and close.
  // What we know about the site's side panel, one record per map page (/map and /play/map).
  const panelPath = () => { const p = location.pathname.toLowerCase(); return p.startsWith('/play/map') ? '/play/map' : p.startsWith('/map') ? '/map' : p.replace(/\/+$/, ''); };
  // How the fold button looks (its arrow may be text, an icon or a background image that is moved).
  const buttonSig = b => { try { const cs = getComputedStyle(b); return [b.className, b.getAttribute('style') || '', cs.backgroundPosition, cs.backgroundImage.slice(-60), (b.innerHTML || '').replace(/\s+/g, ' ').slice(0, 300)].join('|'); } catch (e) { return ''; } };
  const loadPanelSel = () => {
    try {
      const all = JSON.parse(localStorage.getItem('gcct.panelSels') || '{}') || {};
      const r = all[panelPath()];
      return r && r.v === 4 ? r : null;                      // older records are learnt again (once)
    } catch (e) { return null; }
  };
  const savePanelSel = rec => {
    try {
      const all = JSON.parse(localStorage.getItem('gcct.panelSels') || '{}') || {};
      all[panelPath()] = rec;
      localStorage.setItem('gcct.panelSels', JSON.stringify(all));
    } catch (e) { /* ignore */ }
  };
  // For the console: what the early fold did on this page load (element kinds and sizes only).
  const earlyInfo = { reason: null };
  window.gcctEarlyTest = () => {
    const out = Object.assign({}, earlyInfo);
    try { out.paints = performance.getEntriesByType('paint').map(p => [p.name, Math.round(p.startTime)]); } catch (e) { /* none */ }
    try {
      const k = loadPanelSel();
      out.stored = k;
      const el = k && k.sel && document.querySelector(k.sel.startsWith('#') || k.sel.includes('>') ? k.sel : k.sel.replace(/^([a-z0-9]+\.[\w-]+).*$/i, '$1'));
      out.chain = [];
      for (let q = el, n = 0; q && q !== document.body && n < 6; q = q.parentElement, n++) {
        const r = q.getBoundingClientRect(), cs = getComputedStyle(q);
        out.chain.push([q.tagName.toLowerCase() + (q.id ? '#' + q.id : '') + '.' + [...q.classList].slice(0, 3).join('.'), Math.round(r.left), Math.round(r.width), cs.position, cs.backgroundColor, cs.transform !== 'none' ? cs.transform : '']);
      }
    } catch (e) { out.error = String(e); }
    return out;
  };
  // Switching between /map and /play/map: the map you come from leaves its view and whether its side panel
  // was folded; the map you go to (within 5 minutes) opens with the same view and the panel the same way.
  const HANDOFF_KEY = 'gcct.handoff';
  const HANDOFF = (() => {
    try {
      const h = JSON.parse(localStorage.getItem(HANDOFF_KEY) || 'null'), here = panelPath();
      if (!h || (here !== '/map' && here !== '/play/map') || h.from === here || Date.now() - (h.t || 0) > 5 * 60e3) return null;
      return h;
    } catch (e) { return null; }
  })();
  // The view goes into the address before the site reads it, so the map opens there at once
  // (/play/map: ?lat=&lng=&zoom=, /map: #?ll=lat,lng&z=zoom). The script also sets it again once the map is up.
  try {
    if (HANDOFF && HANDOFF.view && isFinite(HANDOFF.view.lat) && isFinite(HANDOFF.view.lng)) {
      const v = HANDOFF.view, u = new URL(location.href);
      if (panelPath() === '/play/map') {
        u.searchParams.set('lat', v.lat); u.searchParams.set('lng', v.lng); u.searchParams.set('zoom', v.z);
      } else u.hash = `?ll=${v.lat},${v.lng}&z=${Math.round(v.z)}`;
      history.replaceState(history.state, '', u.toString());
    }
  } catch (e) { /* leave the address alone */ }
  // Until the map stands at the carried-over view, its map layers are kept invisible (the controls show),
  // so the site's own first view – often zoomed far out – is never seen.
  let handoffVeil = null;
  try {
    if (HANDOFF && HANDOFF.view) {
      handoffVeil = document.createElement('style');
      handoffVeil.textContent = '.leaflet-map-pane { visibility: hidden !important; }';
      (document.head || document.documentElement).appendChild(handoffVeil);
      setTimeout(() => { if (handoffVeil) { handoffVeil.remove(); handoffVeil = null; } }, 4000);    // never longer
    }
  } catch (e) { handoffVeil = null; }
  const liftHandoffVeil = () => { if (handoffVeil) { handoffVeil.remove(); handoffVeil = null; } };
  window.gcctHandoff = () => { const o = { arrivedWith: HANDOFF, nowStored: JSON.parse(localStorage.getItem(HANDOFF_KEY) || 'null') }; console.log(JSON.stringify(o, null, 1)); return o; };
  const foldWanted = st => (HANDOFF && typeof HANDOFF.folded === 'boolean' ? HANDOFF.folded : !!(st && st.autoRetract));
  const EARLY_PANEL = (() => {
    try {
      const st = JSON.parse(localStorage.getItem(STORE_STATE) || '{}');
      const known = loadPanelSel();
      if (!foldWanted(st)) { earlyInfo.reason = HANDOFF ? 'open on the other map' : 'setting off'; return null; }
      if (!known || !known.sel) { earlyInfo.reason = 'nothing remembered yet'; return null; }
      if (!/^\/(map|play\/map)/i.test(location.pathname)) { earlyInfo.reason = 'not a map page'; return null; }
      earlyInfo.reason = 'active';
      // Only the element's first class: others may not be there yet while the page loads (or come and go).
      const first = q => q && !q.startsWith('#') && !q.includes('>') ? q.replace(/^([a-z0-9]+\.[\w-]+).*$/i, '$1') : q;
      known.sel = first(known.sel); known.toggle = first(known.toggle);
      const css = document.createElement('style');
      css.id = 'gcct-early-panel';
      const noAnim = ` ${known.sel}, ${known.sel} *, ${known.sel} ~ *${known.toggle ? `, ${known.toggle}, ${known.toggle} *` : ''} { transition: none !important; animation: none !important; }`;
      // Only the site's scale bar waits (it moves when the site folds the panel) – never our toolbar.
      const leftCtl = ' .leaflet-control-container .leaflet-left .leaflet-control-scale { visibility: hidden !important; }';
      let showPanel, hold = () => {}, unmirror = () => {}, remirror = () => {};
      if (typeof known.shift === 'number' && known.shift < 0) {
        // We know how far the panel moves when folded: draw it folded from the very first frame, so its
        // edge is there at once and the toolbar is placed beside it straight away. Only the site's own
        // controls at the left (the scale bar) wait until the site has really folded it, then appear.
        // The fold button's arrow is mirrored too (it points the other way when folded) until the site turns it.
        let px = known.shift, mirror = !!(known.toggle && known.foldedSig), held = true;
        const draw = () => { css.textContent = (held ? `${known.sel} { transform: translateX(${px}px) !important; }` : '')
          // (The "scale" property, not "transform": an icon the site turns with a rotation keeps its rotation.)
          + (mirror && known.toggle ? ` ${known.toggle}${known.arrowInside ? ' > *' : ''} { scale: -1 1 !important; }` : '') + noAnim + leftCtl; };
        draw();
        showPanel = () => { held = false; draw(); };
        hold = v => { px = v; held = true; draw(); };                       // exact (sub-pixel) – no rounding jitter
        unmirror = () => { if (mirror) { mirror = false; draw(); } };
        remirror = on => { on = !!(on && known.foldedSig); if (on !== mirror) { mirror = on; draw(); } };
      } else {
        // Not known yet: keep the panel and the controls hidden until it has been folded.
        css.textContent = `${known.sel}${known.toggle ? ', ' + known.toggle : ''}, .leaflet-control-container, .gcct-dock, .gcct-coord { visibility: hidden !important; }` + noAnim;
        showPanel = () => { css.textContent = `.leaflet-control-container, .gcct-dock, .gcct-coord { visibility: hidden !important; }` + noAnim; };
      }
      (document.head || document.documentElement).appendChild(css);
      earlyInfo.css = css.textContent.slice(0, 120);
      earlyInfo.insertedAt = Math.round(performance.now());
      earlyInfo.bodyExisted = !!document.body;
      // How things looked when the page had been built (before the script folds the panel).
      document.addEventListener('DOMContentLoaded', () => {
        try {
          const el = document.querySelector(known.sel);
          earlyInfo.atLoad = el ? { found: true, left: Math.round(el.getBoundingClientRect().left), transform: getComputedStyle(el).transform } : { found: false };
        } catch (e) { earlyInfo.atLoad = String(e); }
      });
      const done = () => { if (!css.isConnected) return; css.remove(); earlyInfo.doneAt = Math.round(performance.now()); };
      setTimeout(done, 12000);                                  // never hide anything for long
      const ep = { done, showPanel, hold, unmirror, remirror, known, folding: false, folded: false, onFolded: null };
      // Fold it for real as soon as the page has been built – usually before the browser first draws it,
      // so the site's slide (and the button's arrow turning) happens before anything is seen.
      // (Just after the site's own start-up code, which sets up the button on the same event.)
      if (typeof known.shift === 'number' && known.shift < 0 && known.toggle) document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
        try {
          const p = document.querySelector(known.sel), b = document.querySelector(known.toggle);
          if (!p || !b) return;                                // not there yet: the script tries again later
          const r0 = p.getBoundingClientRect();
          if (!(r0.width > 100 && r0.right - known.shift > 50)) { ep.folded = true; showPanel(); return; }   // closed already
          ep.folding = true;
          earlyInfo.foldAt = Math.round(performance.now()); earlyInfo.early = true;
          b.click();
          const target = r0.left, t0 = performance.now();
          let ours = known.shift, still = 0, last = null, over = false;
          const near = t => t && t.nodeType === 1 && t !== document.body && t !== document.documentElement &&
            (p.contains(t) || t.contains(p) || (p.parentElement && p.parentElement.contains(t)) || b.contains(t) || t.contains(b)) && !(t.closest && t.closest('.leaflet-container'));
          const finishAll = () => { try { (document.getAnimations ? document.getAnimations() : []).forEach(a => { try { if (near(a.effect && a.effect.target) && a.playState !== 'finished') a.finish(); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ } };
          const keep = () => {
            if (over) return;
            finishAll();
            if (known.foldedSig) remirror(buttonSig(b) !== known.foldedSig);   // the arrow may turn by a class higher up
            const want = target - (p.getBoundingClientRect().left - ours);
            if (Math.abs(want - ours) > 0.01) { ours = want; hold(ours); }
          };
          const mo = new MutationObserver(keep);
          // When the site turns its arrow (the button's content or classes change), our mirroring goes.
          const amo = new MutationObserver(() => remirror(buttonSig(b) !== known.foldedSig));
          amo.observe(b, { attributes: true, childList: true, subtree: true, characterData: true });
          // The arrow may turn by a class anywhere above the button: follow every class change until the fold is over.
          amo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'], subtree: true });
          remirror(buttonSig(b) !== known.foldedSig);
          setTimeout(() => { unmirror(); amo.disconnect(); }, 4000);
          for (let q = p, n = 0; q && n < 4 && q !== document.body; q = q.parentElement, n++) mo.observe(q, { attributes: true, attributeFilter: ['style', 'class'] });
          keep();
          let clicks = 1;
          const step = () => {
            keep();
            const siteLeft = p.getBoundingClientRect().left - ours;
            // The button didn't react yet (the site not ready): press it again, a few times at most.
            if (clicks < 6 && performance.now() - t0 > 300 * clicks && Math.abs(siteLeft - (target - known.shift)) < 3) { b.click(); clicks++; earlyInfo.clicks = clicks; }
            still = last != null && Math.abs(siteLeft - last) < 0.5 ? still + 1 : 0;
            last = siteLeft;
            const moved = Math.abs(siteLeft - (target - known.shift)) > 3;
            if (!moved && performance.now() - t0 > 2000) {
              // The site never reacted this early: stay folded on our own and let the later attempt do it.
              over = true; mo.disconnect(); ep.folding = false; earlyInfo.earlyGaveUp = true;
              if (ours !== known.shift) { ours = known.shift; hold(ours); }
              if (ep.onGiveUp) ep.onGiveUp();
              return;
            }
            if ((still >= 3 && Math.abs(siteLeft - target) < 3) || performance.now() - t0 > 2500) {
              over = true; mo.disconnect(); amo.disconnect(); unmirror(); showPanel();
              earlyInfo.handoverAt = Math.round(performance.now());
              ep.folding = false; ep.folded = true;
              if (ep.onFolded) ep.onFolded();
              return;
            }
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        } catch (e) { earlyInfo.earlyError = String(e); }
      }, 0));
      return ep;
    } catch (e) { return null; }
  })();
  const noSubmit = root => { root.querySelectorAll('button:not([type])').forEach(b => { b.type = 'button'; }); return root; };
  document.addEventListener('submit', e => {
    const src = e.submitter || document.activeElement;
    if (src && src.closest && src.closest(OUR_UI)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // Links to cache pages in our popups. The pages' own scripts (and Leaflet) react to mouse events on the
  // map and can swallow a plain link click or close the popup on mousedown. These listeners are added
  // before the site's own (the script runs at document-start), so we open the page ourselves and stop
  // the event before anything else sees it.
  const gcLink = e => e.target && e.target.closest && e.target.closest('a.gcct-gc');
  ['pointerdown', 'mousedown', 'mouseup', 'pointerup', 'dblclick'].forEach(t => document.addEventListener(t, e => {
    if (gcLink(e)) e.stopImmediatePropagation();
  }, true));
  ['click', 'auxclick'].forEach(t => document.addEventListener(t, e => {
    const a = gcLink(e);
    if (!a || (e.type === 'auxclick' && e.button !== 1)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    window.open(a.href, '_blank', 'noopener');
  }, true));
  document.addEventListener('keydown', e => {
    // Enter in one of our text fields would trigger the site's form ("implicit submission").
    if (e.key === 'Enter' && e.target.closest && e.target.closest(OUR_UI) && /^(INPUT|SELECT)$/.test(e.target.tagName)) e.preventDefault();
  }, true);

  // ---------------------------------------------------------------------------
  // What kind of cache is each GC code? (for the automatic 161 m circles)
  // The map tiles and the hidden cache grid only carry the GC code, so the script reads cache data the
  // site's own pages load anyway: every JSON answer from geocaching.com is scanned for cache objects
  // (code + type + corrected coordinates). On the old browse map, codes still unknown are looked up one
  // by one with the same request the site uses for its cache pop-up. Types are remembered in the
  // browser; solved coordinates only for the session, since you can change them.
  // ---------------------------------------------------------------------------
  const SCRIPT_VERSION = (() => { try { return GM_info.script.version; } catch (e) { return '?'; } })();
  try { localStorage.removeItem('gcct.physical'); } catch (e) { /* the old "Physical here" marks (removed in 1.33) */ }
  const TRADITIONAL = 2;
  const PLAY_MAP = /^\/play\/map/.test(location.pathname);   // the new search map

  const CACHE_INFO = new Map();              // code -> { type, solved, corrected: {lat,lng} | null }
  const seenThisVisit = new Set();           // codes the site has told us about since the page loaded
  const infoStats = { responses: 0, records: 0, lookups: 0, lookupFails: 0, urls: new Set(), keys: new Set(), solvedFields: new Set(), statusFields: new Set() };
  let typeStore = {};
  try { typeStore = JSON.parse(localStorage.getItem('gcct.cacheTypes') || '{}') || {}; } catch (e) { typeStore = {}; }
  Object.entries(typeStore).forEach(([c, t]) => CACHE_INFO.set(c, { type: t, solved: false, corrected: null }));
  // Your solved caches, remembered between visits (in this browser only): the site's search only knows a
  // cache when its posted coordinates are in view, but a puzzle's or Wherigo's final can be far from them.
  // So the mark at the solved position shows even where the posted coordinates are off the map.
  const SOLVED_KEY = 'gcct.solvedCaches', SOLVED_TTL = 60 * 864e5;
  let solvedStore = {};
  try { solvedStore = JSON.parse(localStorage.getItem(SOLVED_KEY) || '{}') || {}; } catch (e) { solvedStore = {}; }
  Object.entries(solvedStore).forEach(([c, e]) => {
    if (!e || !e.c || Date.now() - (e.ts || 0) > SOLVED_TTL) { delete solvedStore[c]; return; }
    const prev = CACHE_INFO.get(c) || {};
    CACHE_INFO.set(c, Object.assign({}, prev, { type: e.t ?? prev.type ?? null, solved: true, corrected: { lat: e.c[0], lng: e.c[1] },
      posted: e.p ? { lat: e.p[0], lng: e.p[1] } : prev.posted, found: e.f, owned: e.o, ownerName: e.ow || prev.ownerName, name: e.n || prev.name, fav: e.fav, diff: e.d, terr: e.te, fromStore: true }));
  });
  let solvedSaveTimer = null;
  function rememberSolved(code, i) {
    try {
      if (i.solved && i.corrected) {
        solvedStore[code] = { c: [+i.corrected.lat.toFixed(6), +i.corrected.lng.toFixed(6)], p: i.posted ? [+i.posted.lat.toFixed(6), +i.posted.lng.toFixed(6)] : null,
          f: i.found, o: i.owned, ow: i.ownerName || undefined, n: i.name, t: i.type, fav: i.fav, d: i.diff, te: i.terr, ts: Date.now() };
      } else if (solvedStore[code]) delete solvedStore[code];          // no longer solved
      else return;
      clearTimeout(solvedSaveTimer);
      solvedSaveTimer = setTimeout(() => { try { localStorage.setItem(SOLVED_KEY, JSON.stringify(solvedStore)); } catch (e) { /* full or blocked */ } }, 1000);
    } catch (e) { /* ignore */ }
  }
  let typeSaveTimer = null;
  function saveTypes() {
    clearTimeout(typeSaveTimer);
    typeSaveTimer = setTimeout(() => {
      try {
        const keys = Object.keys(typeStore);
        if (keys.length > 6000) keys.slice(0, keys.length - 5000).forEach(k => delete typeStore[k]);
        localStorage.setItem('gcct.cacheTypes', JSON.stringify(typeStore));
      } catch (e) { /* storage full or blocked – fine */ }
    }, 1000);
  }
  const toLL = c => {
    if (!c || typeof c !== 'object') return null;
    const lat = +(c.latitude ?? c.lat ?? c.Latitude ?? c.Lat), lng = +(c.longitude ?? c.lng ?? c.lon ?? c.Longitude ?? c.Lng);
    return isFinite(lat) && isFinite(lng) && (lat || lng) ? { lat, lng } : null;
  };
  function typeOf(t) {
    if (t == null) return null;
    if (typeof t === 'number') return t;
    if (typeof t === 'string') return /^\d+$/.test(t) ? +t : /tradi/i.test(t) ? TRADITIONAL : -1;
    if (typeof t === 'object') {
      const v = t.value ?? t.id ?? t.typeId ?? t.geocacheTypeId;
      if (v != null && /^\d+$/.test(String(v))) return +v;
      const txt = String(t.text ?? t.name ?? '');
      return /tradi/i.test(txt) ? TRADITIONAL : txt ? -1 : null;
    }
    return null;
  }
  // Caches that were in an answer from the site's cache search. That search leaves out your own caches,
  // so only this – not any other answer the site gets, e.g. when you hover or click a cache – says "not yours".
  const inSearch = new Set();
  // Your user name, if the page shows it – only compared with a cache's owner here, never stored or sent.
  function myName() {
    try {
      const sp = window.serverParameters && window.serverParameters['user:info'];
      if (sp && typeof sp.username === 'string' && sp.username.trim()) return sp.username.trim().toLowerCase();
      const g = window._gcUser || window.gcUser || (window.chromeSettings && window.chromeSettings.user) || {};
      const n = g.username || g.userName || g.name ||
        ((document.querySelector('.username, .user-name, [data-username], #ctl00_uxLoginStatus_hlHeaderAccount') || {}).dataset || {}).username ||
        (document.querySelector('.username, .user-name') || {}).textContent;
      return typeof n === 'string' && n.trim() ? n.trim().toLowerCase() : null;
    } catch (e) { return null; }
  }
  function recordCache(code, o, src, fromSearch) {
    let prev = CACHE_INFO.get(code) || { type: null, solved: false, corrected: null };
    // A remembered solved cache that the search now answers for: the search's answer decides again.
    if (fromSearch && prev.fromStore) prev = Object.assign({}, prev, { solved: false, corrected: null, fromStore: false });
    const t = typeOf(o.geocacheType ?? o.cacheType ?? o.geocacheTypeId ?? o.cacheTypeId ?? o.typeId ?? o.type);
    const type = t != null && t !== -1 ? t : (prev.type ?? t);
    let { solved, corrected } = prev;
    const cc = o.userCorrectedCoordinates ?? o.correctedCoordinates ?? o.correctedCoords ?? o.userCoordinates;
    const ll = toLL(cc);
    if (ll) { solved = true; corrected = ll; }
    if (o.hasCorrectedCoordinates === true || o.hasUserCorrectedCoordinates === true || o.isCorrected === true ||
        o.corrected === true || o.correctedCoordinatesSet === true || o.hasSolvedCoordinates === true) solved = true;
    // Whatever the site calls it: any field about corrected / solved / user coordinates.
    for (const k in o) {
      if (!/correct|solved|usercoord|modified.?coord/i.test(k)) continue;
      const v = o[k];
      if (v === true) solved = true;
      else if (v && typeof v === 'object') {
        const p = toLL(v) || toLL(v.coordinates) || toLL(v.coords) || toLL(v.location);
        if (p) { solved = true; corrected = p; }
      } else if (typeof v === 'string' && v.trim()) {
        const q = parseCoord(v);
        if (q) { solved = true; corrected = { lat: q[0], lng: q[1] }; }
      }
      if (infoStats.solvedFields.size < 10) infoStats.solvedFields.add(k + ':' + (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v));
    }
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : prev.name;
    // Have you found it, and is it yours? (whatever the site calls it)
    let found = prev.found, owned = prev.owned;
    for (const k in o) {
      const v = o[k];
      if (/^(user)?(has)?(is)?found$|^userfound|^foundbyuser|^isfound/i.test(k) && typeof v === 'boolean') found = v;
      else if (/^(user)?(is)?own(er|ed)$|^userowned|^isowner|^ownedbyuser/i.test(k) && typeof v === 'boolean') owned = v;
      if (/found|own/i.test(k) && infoStats.statusFields.size < 10) infoStats.statusFields.add(k + ':' + (v === null ? 'null' : typeof v));
    }
    if (o.userLog && /found/i.test(String(o.userLog.type || o.userLog))) found = true;
    // The owner's name, whatever the site calls it (compared with yours when filtering My Hides).
    let ownerName = prev.ownerName;
    const ow = o.owner ?? o.ownerUser ?? o.cacheOwner ?? o.placedBy ?? o.ownerName ?? o.ownerUsername ?? o.ownerUserName;
    const on = typeof ow === 'string' ? ow : ow && typeof ow === 'object' ? (ow.username ?? ow.userName ?? ow.name ?? ow.text ?? ow.displayName) : null;
    if (typeof on === 'string' && on.trim()) ownerName = on.trim().toLowerCase();
    // Exact posted coordinates (the old map only lets us estimate them from the cache icon).
    const posted = toLL(o.postedCoordinates) || toLL(o.postedCoords) || toLL(o.coordinates) || toLL(o.location) ||
      (o.latitude != null && o.longitude != null ? toLL(o) : null) || prev.posted || null;
    // Difficulty and terrain: a number, or { text: 1.5, value: "1_5" } on the old map.
    const dtNum = v => {
      if (v == null) return null;
      if (typeof v === 'object') v = v.text ?? v.value ?? v.rating;
      const n = parseFloat(String(v).replace('_', '.').replace(',', '.'));
      return isFinite(n) && n >= 1 && n <= 5 ? n : null;
    };
    const diff = dtNum(o.difficulty ?? o.difficultyRating ?? o.diff) ?? prev.diff ?? null;
    const terr = dtNum(o.terrain ?? o.terrainRating ?? o.terr) ?? prev.terr ?? null;
    // Never found by anyone: the cache search gives the date of the last find, empty when there is none.
    // (The answer may leave the field out altogether when there is no find – a cache-search result then
    // counts as never found too.)
    const searchLike = fromSearch || ('geocacheType' in o && 'favoritePoints' in o && ('postedCoordinates' in o || 'placedDate' in o));
    // A missing find is not always empty: an "empty" date (year 1) or one before the cache was placed counts too.
    const lastFound = 'lastFoundDate' in o ? o.lastFoundDate : prev.lastFound;
    const placed = o.placedDate || prev.placed;
    const noFind = d => {
      if (!d) return true;
      const t = Date.parse(d);
      if (!isFinite(t) || t < Date.UTC(2000, 0, 1)) return true;
      const p = placed && Date.parse(placed);
      return !!(p && isFinite(p) && t < p);
    };
    // An answer without the field (another view of the same cache, e.g. the selected cache on /play/map) only
    // counts as "never found" when nothing better is known – a find date seen earlier wins.
    const neverFound = 'lastFoundDate' in o ? noFind(o.lastFoundDate)
      : prev.lastFound ? noFind(prev.lastFound) : prev.neverFound != null ? prev.neverFound : (searchLike ? true : undefined);
    const status = o.cacheStatus != null ? o.cacheStatus : prev.status;
    // Favourite points, whatever the site calls the field.
    let fav = prev.fav;
    for (const k in o) {
      if (/^(favou?rite|fav)(s|points?|count|pointcount|score)?$/i.test(k) && isFinite(o[k]) && o[k] !== null && o[k] !== '') { fav = Number(o[k]); break; }
    }
    CACHE_INFO.set(code, Object.assign({}, prev, { type, solved, corrected, name, found, owned, ownerName, posted, fav, diff, terr, neverFound, status, lastFound, placed, fromPage: fromSearch ? false : prev.fromPage }));
    if (fromSearch) { inSearch.add(code); rememberSolved(code, CACHE_INFO.get(code)); }
    if (type != null && type !== -1 && typeStore[code] !== type) { typeStore[code] = type; saveTypes(); }
    if (src === 'net') { seenThisVisit.add(code); infoStats.records++; if (infoStats.keys.size < 60) Object.keys(o).forEach(k => infoStats.keys.size < 60 && infoStats.keys.add(k)); }
  }
  function harvest(obj, depth = 0, src = 'net') {
    if (!obj || typeof obj !== 'object' || depth > 9) return;
    if (Array.isArray(obj)) { for (let i = 0; i < obj.length && i < 5000; i++) harvest(obj[i], depth + 1, src); return; }
    const code = [obj.code, obj.gc, obj.referenceCode, obj.geocacheCode, obj.cacheCode].find(v => typeof v === 'string' && /^GC[0-9A-Z]{1,7}$/i.test(v));
    if (code) recordCache(code.toUpperCase(), obj, 'net', src === 'search');
    for (const k in obj) { const v = obj[k]; if (v && typeof v === 'object') harvest(v, depth + 1, src); }
  }
  // The structure of a JSON answer: keys and value types only, a few levels deep (for gcctCacheDebug).
  function shapeOf(v, d = 0) {
    if (v == null) return String(v);
    if (Array.isArray(v)) {
      if (d > 3) return `[${v.length}]`;
      if (!v.length) return ['empty', '×0'];
      if (v.every(x => x && typeof x === 'object' && !Array.isArray(x))) {
        const merged = {};
        v.slice(0, 500).forEach(x => Object.keys(x).forEach(k => { if (!(k in merged) || merged[k] == null) merged[k] = x[k]; }));
        return [shapeOf(merged, d + 1), `×${v.length}`];
      }
      return [shapeOf(v[0], d + 1), `×${v.length}`];
    }
    if (typeof v === 'object') {
      if (d > 3) return '{…}';
      const o = {};
      Object.keys(v).slice(0, 30).forEach(k => { o[k] = shapeOf(v[k], d + 1); });
      return o;
    }
    if (typeof v === 'string') return /^GC[0-9A-Z]+$/i.test(v) ? 'GC-code' : 'text';   // never the value itself
    return typeof v === 'number' ? (Number.isInteger(v) && Math.abs(v) < 100 ? v : 'number') : typeof v;
  }
  const shapes = [];
  // /play/map: the caches in the site's own latest search ("Search this area"), so our marks follow its icons.
  const ownSearchUrls = new Set();
  let siteSearch = null, siteSearchGen = 0, siteSearchPath = null;
  function noteSiteSearch(url, json) {
    try {
      const u = new URL(url, location.href);
      if (ownSearchUrls.has(u.pathname + u.search) || ownSearchUrls.has(url)) return;
      // Any answer that is a list of caches with their positions (whatever the site calls the endpoint).
      const list = json && (Array.isArray(json) ? json : json.results || json.data || json.geocaches || json.items);
      if (!Array.isArray(list) || !list.length) return;
      const isCache = r => r && /^GC[0-9A-Z]+$/i.test(String(r.code || r.referenceCode || '')) && (r.postedCoordinates || r.coordinates || r.location || r.lat != null || r.latitude != null);
      if (!isCache(list[0])) return;
      const codes = list.filter(isCache).map(r => String(r.code || r.referenceCode).toUpperCase());
      siteSearchPath = u.pathname;
      if (!(+u.searchParams.get('skip') > 0) || !siteSearch) siteSearch = new Set();
      codes.forEach(c => siteSearch.add(c));
      siteSearchGen++;
      if (window.__gcctInfoChanged) setTimeout(() => window.__gcctInfoChanged(), 0);
    } catch (e) { /* ignore */ }
  }
  sniffed = timed('sniffed', sniffed);
  function sniffed(url, json) {
    noteSiteSearch(url, json);
    try {
      infoStats.responses++;
      const path = new URL(url, location.href).pathname;
      if (shapes.length < 12 && !/account|email|token|oauth|profile|user|communication|message|lists/i.test(path)) shapes.push({ url: new URL(url, location.href).pathname.replace(/GC[0-9A-Z]+/gi, 'GC…'), shape: shapeOf(json) });
      if (infoStats.urls.size < 25 && !/account|email|token|oauth|profile|communication/i.test(path)) infoStats.urls.add(path.replace(/GC[0-9A-Z]+/gi, 'GC…').replace(/\d{3,}|[0-9a-f-]{20,}/gi, '…'));
      harvest(json);
    } catch (e) { /* never disturb the page */ }
  }
  // /play/map: how the site's own cache searches went. When one is turned away (429 Too Many Requests),
  // ours pause and the site's search is pressed again for you a little later.
  const siteSearchLog = { ok: 0, rateLimited: 0, other: 0, last: null, lastAt: null };
  const statusSeen = new Map();       // url → time, so a request seen by both the hook and the timing list counts once
  function noteSiteStatus(url, status) {
    try {
      const u = new URL(url, location.href);
      if (!/\/search\b/i.test(u.pathname) || ownSearchUrls.has(u.pathname + u.search) || ownSearchUrls.has(url)) return;
      const k = u.href + '|' + status, t0 = statusSeen.get(k);
      if (t0 && Date.now() - t0 < 3000) return;
      statusSeen.set(k, Date.now()); if (statusSeen.size > 50) statusSeen.delete(statusSeen.keys().next().value);
      siteSearchLog.path = u.pathname;
      siteSearchLog.last = status; siteSearchLog.lastAt = new Date().toISOString();
      if (status === 429) { siteSearchLog.rateLimited++; searchNextAt = Math.max(searchNextAt, Date.now() + 120000); if (window.__gcctSiteRateLimited) window.__gcctSiteRateLimited(); }
      else if (status >= 200 && status < 300) { siteSearchLog.ok++; if (window.__gcctSiteSearchOk) window.__gcctSiteSearchOk(); }
      else siteSearchLog.other++;
    } catch (e) { /* ignore */ }
  }
  // The site's requests don't always pass through our fetch hook (it may keep its own copy of fetch), so
  // also watch the browser's list of finished requests: it carries each answer's status (Chrome, Edge).
  if (PLAY_MAP && typeof PerformanceObserver === 'function') {
    try {
      new PerformanceObserver(list => list.getEntries().forEach(en => {
        if (en.initiatorType !== 'fetch' && en.initiatorType !== 'xmlhttprequest') return;
        if (!en.responseStatus || en.__gcctSeen) return;
        en.__gcctSeen = true;
        try {   // for gcctSyncDebug(): the last few request paths of the site, without query or numbers
          const pth = new URL(en.name).pathname.replace(/GC[0-9A-Z]+/gi, 'GC…').replace(/\d{3,}|[0-9a-f-]{20,}/gi, '…');
          if (!/account|email|token|oauth|profile|user|message/i.test(pth)) { const r = siteSearchLog.recent || (siteSearchLog.recent = []); r.push(pth + ' ' + en.responseStatus); if (r.length > 8) r.shift(); }
        } catch (e) { /* ignore */ }
        noteSiteStatus(en.name, en.responseStatus, 'timing');
      })).observe({ type: 'resource', buffered: false });
    } catch (e) { /* not supported */ }
  }
  let siteAuth = null;            // the site's own "Bearer …" header for its web API – kept in memory only
  const sameSite = u => { try { return /(^|\.)geocaching\.com$/i.test(new URL(u, location.href).hostname); } catch (e) { return false; } };
  // fetch()
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch;
    window.fetch = function (input, init) {
      const p = origFetch.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : input && input.url;
        try {
          const h = (init && init.headers) || (input && input.headers);
          const a = h && (typeof h.get === 'function' ? h.get('Authorization') : h.Authorization || h.authorization);
          if (a && /^bearer /i.test(a) && url && sameSite(url)) siteAuth = a;
        } catch (e) { /* ignore */ }
        if (url && sameSite(url)) p.then(r => {
          noteSiteStatus(url, r.status);
          if (/json/i.test(r.headers.get('content-type') || '')) r.clone().json().then(j => sniffed(url, j)).catch(() => {});
        }).catch(() => {});
      } catch (e) { /* ignore */ }
      return p;
    };
  }
  // XMLHttpRequest (jQuery on the old map)
  try {
    const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send, XH = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
      try { if (/^authorization$/i.test(k) && /^bearer /i.test(v) && this.__gcctUrl && sameSite(String(this.__gcctUrl))) siteAuth = v; } catch (e) { /* ignore */ }
      return XH.apply(this, arguments);
    };
    XMLHttpRequest.prototype.open = function (m, url) { this.__gcctUrl = url; return XO.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function () {
      try {
        if (this.__gcctUrl && sameSite(String(this.__gcctUrl))) this.addEventListener('load', () => {
          try {
            if (!/json/i.test(this.getResponseHeader('content-type') || '')) return;
            const j = this.responseType === 'json' ? this.response : (this.responseType === '' || this.responseType === 'text') ? JSON.parse(this.responseText) : null;
            if (j) sniffed(String(this.__gcctUrl), j);
          } catch (e) { /* not JSON after all */ }
        });
      } catch (e) { /* ignore */ }
      return XS.apply(this, arguments);
    };
  } catch (e) { /* ignore */ }
  // Data embedded in the page itself (Next.js and similar)
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('script[type="application/json"]').forEach(sc => { try { harvest(JSON.parse(sc.textContent)); } catch (e) { /* ignore */ } });
  });
  // Ask the site's own cache search (the one the new map uses) for the caches in the current view. The
  // answer holds each cache's code, type and any solved coordinates. Areas already asked are skipped.
  const searchState = { requests: 0, lastStatus: null, lastCount: null, format: null, authUsed: false, error: null };
  const searched = [];
  const searchedAreas = () => searched;
  const searchedComplete = [];     // areas whose search answer was complete (fewer than 500 caches)
  let searchBusy = false;
  // The site answers "429 Too Many Requests" when asked too often – and then its own "Search this area"
  // fails too. So: at most one request every few seconds, a long pause after a 429, and on /play/map
  // never right after the site's own search.
  // /play/map: the site searches by itself when the map opens – ours waits, so the two don't collide.
  let searchNextAt = PLAY_MAP ? Date.now() + 6000 : 0, searchBackoff = 0, searchPending = null, searchPendingT = null;
  const SEARCH_GAP = 5000;
  // On /play/map the site only searches when you press "Search this area": we ask once after it (and once
  // when the map opens), never on our own while you pan.
  let searchTokens = 1;
  window.__gcctSiteSearched = () => { searchTokens = 1; searchNextAt = Math.max(searchNextAt, Date.now() + 3000); };
  async function siteToken() {
    if (siteAuth) return siteAuth;
    try {
      const r = await fetch('/account/oauth/token', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const j = r.ok ? await r.json() : null;
      if (j && j.access_token) siteAuth = 'Bearer ' + j.access_token;
    } catch (e) { /* not available */ }
    return siteAuth;
  }
  async function searchArea(b) {
    if (!b || searchedComplete.some(x => x.contains(b))) return;
    if (PLAY_MAP && searchTokens <= 0 && !searchPendingT) return;
    const wait = searchNextAt - Date.now();
    if (searchBusy || wait > 0) {                 // later, for the latest area asked for
      searchPending = b;
      if (!searchPendingT) searchPendingT = setTimeout(() => { searchPendingT = null; const x = searchPending; searchPending = null; if (x) searchArea(x); }, Math.max(500, wait));
      return;
    }
    const sz = x => (x.getNorth() - x.getSouth()) * (x.getEast() - x.getWest());
    // An earlier answer that hit the 500-cache limit doesn't tell which caches are missing: ask again for
    // this smaller area (unless it is hardly smaller), so your own caches can be told apart.
    const cut = searched.find(x => x.contains(b));
    if (cut && sz(cut) < 3 * sz(b)) return;
    if (PLAY_MAP) searchTokens--;
    searchBusy = true;
    let failed = false;
    searchNextAt = Date.now() + SEARCH_GAP;
    try {
      const area = cut ? b : (b.pad ? b.pad(0.3) : b);
      const n = area.getNorth(), so = area.getSouth(), w = area.getWest(), e = area.getEast();
      const formats = searchState.format ? [searchState.format] : ['nwse', 'swne'];
      for (const f of formats) {
        const box = (f === 'nwse' ? [n, w, so, e] : [so, w, n, e]).map(v => v.toFixed(5)).join(',');
        const url = `/api/proxy/web/search/v2?skip=0&take=500&asc=true&sort=distance&box=${box}`;
        ownSearchUrls.add(url);
        const get = auth => bgFetch(url, { credentials: 'same-origin', headers: Object.assign({ Accept: 'application/json' }, auth ? { Authorization: auth } : {}) });
        searchState.requests++;
        let r = await get(siteAuth);
        if (r.status === 401 || r.status === 403) { const a = await siteToken(); if (a) { searchState.authUsed = true; r = await get(a); } }
        searchState.lastStatus = r.status;
        if (r.status === 429) {
          searchBackoff = Math.min(600000, searchBackoff ? searchBackoff * 2 : 60000);
          searchNextAt = Date.now() + searchBackoff; searchState.error = 'rate limited – pausing ' + Math.round(searchBackoff / 1000) + ' s';
          failed = true; break;
        }
        if (!r.ok) { failed = true; continue; }
        searchBackoff = 0; failed = false;
        const j = await r.json();
        harvest(j, 0, 'search');
        const list = (j && (j.results || j.data || j.geocaches)) || [];
        searchState.lastCount = list.length;
        if (list.length || f === formats[formats.length - 1]) {
          searchState.format = f; searched.push(area);
          if (list.length < 500) searchedComplete.push(area);     // every cache there was in the answer
          break;
        }
      }
    } catch (e) { searchState.error = String(e); failed = true; }
    searchBusy = false;
    if (failed) return;                                   // nothing new – and no new round that asks again
    if (window.__gcctFavKick) window.__gcctFavKick();     // favourite points have arrived
    if (window.__gcctInfoChanged) window.__gcctInfoChanged();
  }
  // Our own background requests to geocaching.com (cache lookups, cache pages) go one at a time, and step
  // aside for the site: they wait until the page has loaded, and when you click or press on the map, the one
  // under way is stopped and the rest wait a few seconds – the site's server answers one request of yours at
  // a time, so ours would otherwise hold up its popup. A stopped request is simply made again later.
  const bgQ = [];
  let bgRun = null, bgPauseUntil = 0, bgLoaded = document.readyState === 'complete';
  if (!bgLoaded) window.addEventListener('load', () => { bgPauseUntil = Math.max(bgPauseUntil, Date.now() + 2000); bgLoaded = true; setTimeout(bgPump, 2100); });
  function bgPump() {
    if (bgRun || !bgQ.length || !bgLoaded) return;
    const wait = bgPauseUntil - Date.now();
    if (wait > 0) { clearTimeout(bgPump.t); bgPump.t = setTimeout(bgPump, wait + 20); return; }
    const job = bgQ.shift(), ctl = new AbortController();
    bgRun = { ctl, job };
    fetch(job.url, Object.assign({}, job.opts, { signal: ctl.signal }))
      .then(r => { bgRun = null; job.res(r); }, e => {
        bgRun = null;
        if (ctl.__pause) bgQ.unshift(job); else job.rej(e);        // stopped for the site: again later
      })
      .finally(() => setTimeout(bgPump, 60));
  }
  window.gcctBgDebug = () => { const o = { queued: bgQ.length, running: bgRun ? new URL(bgRun.job.url, location.href).pathname : null, pausedFor: Math.max(0, bgPauseUntil - Date.now()), pageLoaded: bgLoaded }; console.log(JSON.stringify(o)); return o; };
  function bgFetch(url, opts) { return new Promise((res, rej) => { bgQ.push({ url, opts, res, rej }); bgPump(); }); }
  function bgPause(ms) {
    bgPauseUntil = Math.max(bgPauseUntil, Date.now() + ms);
    if (bgRun) { bgRun.ctl.__pause = true; try { bgRun.ctl.abort(); } catch (e) { /* ignore */ } }
  }
  document.addEventListener('pointerdown', e => {
    const t = e.target;
    if (t && t.closest && t.closest('.leaflet-container') && !t.closest('.gcct-dock, .gcct-dlg, .gcct-coord, .gcct-toast')) bgPause(6000);
  }, true);
  // Old browse map: look up codes the page has not told us about, a few at a time.
  const lookupQueue = [], lookupBusy = new Set(), lookupDone = new Set();
  function lookupTypes(codes) {
    codes.forEach(c => { if (!lookupDone.has(c) && !lookupBusy.has(c) && !lookupQueue.includes(c)) lookupQueue.push(c); });
    while (lookupBusy.size < 1 && lookupQueue.length) {
      const c = lookupQueue.shift();
      lookupBusy.add(c);
      infoStats.lookups++;
      bgFetch('/map/map.details?i=' + encodeURIComponent(c), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(r => (r.ok ? r.json() : Promise.reject(r.status)))
        .then(j => { harvest(j); (j && j.data || []).forEach(d => d && !d.gc && !d.code && recordCache(c, d, 'lookup')); })
        .catch(e => { infoStats.lookupFails++; infoStats.lastLookupError = String(e); })
        .finally(() => { lookupBusy.delete(c); lookupDone.add(c); if (window.__gcctInfoChanged) window.__gcctInfoChanged(); lookupTypes([]); });
    }
  }
  // Physical stages and final locations of multis, mysteries, Wherigos and letterboxes, read from the
  // "Additional Waypoints" list on each cache page (only the ones the owner has made visible – hidden
  // coordinates show as ??? there). Two pages at a time, at most 40 per area, remembered for 14 days.
  const STAGE_TYPES = new Set([3, 8, 5, 1858]);            // multi, mystery, letterbox, Wherigo
  const STAGE_TTL = 14 * 864e5;
  let stageStore = {};
  try { stageStore = JSON.parse(localStorage.getItem('gcct.stages') || '{}') || {}; } catch (e) { stageStore = {}; }
  const stageStats = { pages: 0, fails: 0, lastError: null, withStages: 0 };
  const stageQueue = [], stageBusy = new Set();
  let stageSaveTimer = null;
  function saveStages() {
    clearTimeout(stageSaveTimer);
    stageSaveTimer = setTimeout(() => {
      try {
        const now = Date.now();
        Object.keys(stageStore).forEach(k => { if (now - stageStore[k].t > STAGE_TTL) delete stageStore[k]; });
        localStorage.setItem('gcct.stages', JSON.stringify(stageStore));
      } catch (e) { /* storage full or blocked */ }
    }, 1000);
  }
  // (Finals "at the posted coordinates" remembered by versions before 1.39.22 are dropped.)
  const stagesOf = code => { const e = stageStore[code]; return e && Date.now() - e.t < STAGE_TTL ? e.s.filter(w => !(w[4] === 'posted' && w[2] === 'final')) : null; };
  // Waypoint rows on a cache page: type (from the icon's alt/title or the text), name and coordinates.
  function parseStages(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html'), out = [];
    doc.querySelectorAll('table[id*="Waypoints" i] tr, table.Table.alternatingRow tr, #ctl00_ContentBody_Waypoints tr').forEach(tr => {
      const txt = tr.textContent.replace(/\s+/g, ' ');
      const kindTxt = [...tr.querySelectorAll('img')].map(i => (i.getAttribute('alt') || '') + ' ' + (i.getAttribute('title') || '')).join(' ') + ' ' + txt;
      // The waypoint icon's file name is the same in every language: 219 = physical stage, 220 = final.
      const src = [...tr.querySelectorAll('img')].map(i => i.getAttribute('src') || '').join(' ');
      const kind = /wpttypes\/(?:sm\/)?(?:219\b|stage[^/]*\.|physical[^/]*\.)/i.test(src) ? 'stage' : /wpttypes\/(?:sm\/)?(?:220\b|flag\.|final[^/]*\.)/i.test(src) ? 'final'
        : /wpttypes\/(?:sm\/)?(?:pkg|trailhead|puzzle|waypoint|reference|parking)[^/]*\./i.test(src) ? null
        : /physical stage|stage physique|fysisk/i.test(kindTxt) ? 'stage' : /final location|final|endelig/i.test(kindTxt) ? 'final' : null;
      if (!kind) return;
      const m = txt.match(/[NS]\s*\d{1,2}°\s*\d{1,2}[.,]\d+\s*[EWØV]\s*\d{1,3}°\s*\d{1,2}[.,]\d+/i);
      if (!m) {
        // A physical stage listed with no coordinates of its own (not hidden as ???) is at the posted coordinates.
        // Never a final: a final without coordinates is simply not shown (e.g. Wherigos and mysteries).
        if (kind === 'stage' && !/\?\?\?/.test(txt)) out.push([null, null, kind, ((tr.querySelector('a') || {}).textContent || '').trim().slice(0, 60), 'posted']);
        return;
      }
      const q = parseCoord(m[0].replace(/,/g, '.').replace(/Ø/gi, 'E').replace(/\bV\b/gi, 'W'));
      if (!q) return;
      const a = tr.querySelector('a');
      out.push([+q[0].toFixed(6), +q[1].toFixed(6), kind, ((a && a.textContent) || '').trim().slice(0, 60)]);
    });
    const seen = new Set();
    return out.filter(w => { const k = w[4] === 'posted' ? 'posted' : w[0] + ',' + w[1]; if (seen.has(k)) return false; seen.add(k); return true; });
  }
  // Exact coordinates from a cache page: the posted ones, and your corrected ones if you have set them
  // (the page's userDefinedCoords). Used when the site's cache search hasn't told us – e.g. your own caches.
  function jsonAfter(html, name, max = 20000) {
    const i = html.search(new RegExp('\\b' + name + '\\s*=\\s*\\{'));
    if (i < 0) return null;
    const s = html.indexOf('{', i);
    let depth = 0, inStr = false, esc = false;
    for (let k = s; k < html.length && k < s + max; k++) {
      const ch = html[k];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) { try { return JSON.parse(html.slice(s, k + 1)); } catch (e) { return null; } }
    }
    return null;
  }
  function pageCoords(html) {
    const out = { posted: null, corrected: null };
    const u = jsonAfter(html, 'userDefinedCoords'), d = u && u.data;
    if (d && d.isUserDefined && Array.isArray(d.newLatLng) && d.newLatLng.length === 2) {
      out.corrected = { lat: +d.newLatLng[0], lng: +d.newLatLng[1] };
      const q = d.oldLatLngDisplay && parseCoord(String(d.oldLatLngDisplay).replace(/,/g, '.'));
      if (q) out.posted = { lat: q[0], lng: q[1] };
    }
    if (!out.posted && !out.corrected) {
      const m = jsonAfter(html, 'mapLatLng');
      if (m && isFinite(m.lat) && isFinite(m.lng)) out.posted = { lat: +m.lat, lng: +m.lng };
      else {
        const t = html.match(/id="uxLatLon"[^>]*>([^<]+)</);
        const q = t && parseCoord(t[1].replace(/,/g, '.'));
        if (q) out.posted = { lat: q[0], lng: q[1] };
      }
    }
    return out;
  }
  function applyPageCoords(code, html) {
    const pc = pageCoords(html);
    if (!pc.posted && !pc.corrected) return false;
    const i = Object.assign({ type: null, solved: false, corrected: null }, CACHE_INFO.get(code) || {});
    if (pc.posted) i.posted = pc.posted;
    const fv = html.match(/class="favorite-value"[^>]*>\s*(\d+)/i) || html.match(/(\d+)\s*(?:Favorites|Favoritter)\b/i);
    if (fv && i.fav == null) i.fav = Number(fv[1]);
    // The cache type from the page's type icon (your own caches are left out of the site's search, so their
    // type – and with it the traditionals' 161 m circle – is only known from here).
    if (i.type == null) {
      const tm = html.match(/cache-types\.svg#icon-(\d{1,4})\b/i) || html.match(/id="uxCacheImage"[\s\S]{0,300}?\/images\/wpttypes\/(?:sm\/)?(\d{1,4})\./i);
      if (tm) i.type = Number(tm[1]);
      else if (/title="Traditional (?:Cache|Geocache)"/i.test(html)) i.type = TRADITIONAL;
    }
    // D/T from the star images: stars1_5.gif = 1.5.
    const star = id => { const m = html.match(new RegExp(id + '[\\s\\S]{0,400}?stars(\\d)(?:_(5))?\\.')); return m ? Number(m[1]) + (m[2] ? 0.5 : 0) : null; };
    if (i.diff == null) i.diff = star('uxLegendScale');
    if (i.terr == null) i.terr = star('Localize12');
    const nm = html.match(/id="ctl00_ContentBody_CacheName"[^>]*>([^<]{1,120})</);
    if (nm && !i.name) { const el = document.createElement('textarea'); el.innerHTML = nm[1].trim(); i.name = el.value; }
    const searched = inSearch.has(code);
    // Missing from an answer that hit the 500-cache limit says nothing: not taken as yours then.
    const at = pc.posted && L.latLng ? L.latLng(pc.posted.lat, pc.posted.lng) : null;
    const capped = at && !searchedComplete.some(x => x.contains(at)) && searchedAreas().some(x => x.contains(at));
    if (!searched && !capped) i.fromPage = true;          // not in the site's search: in practice your own caches
    if (pc.corrected) { i.corrected = pc.corrected; i.solved = true; }
    else if (pc.posted && !searched) { i.corrected = null; i.solved = false; }   // the search's answer wins
    CACHE_INFO.set(code, i);
    return true;
  }
  const pageCoordsTried = new Set();
  function fetchPageCoords(code) {
    if (pageCoordsTried.has(code)) return Promise.resolve(false);
    pageCoordsTried.add(code);
    return bgFetch('/geocache/' + encodeURIComponent(code), { credentials: 'same-origin' })
      .then(r => (r.ok ? r.text() : Promise.reject('HTTP ' + r.status)))
      .then(html => { const ok = applyPageCoords(code, html); if (ok && window.__gcctInfoChanged) window.__gcctInfoChanged(); return ok; })
      .catch(() => false);
  }
  // gcctStageTest('GCxxxx') in the console: reads one cache page and shows what the script finds there –
  // the tables and waypoint-like rows on the page, and the stages it picks out. Cache data only.
  window.gcctStageTest = async function (code) {
    const out = { code, cacheType: (CACHE_INFO.get(String(code || '').toUpperCase()) || {}).type ?? null };
    try {
      const r = await fetch('/geocache/' + encodeURIComponent(code), { credentials: 'same-origin' });
      out.status = r.status;
      const html = await r.text();
      out.bytes = html.length;
      const doc = new DOMParser().parseFromString(html, 'text/html');
      out.tables = [...doc.querySelectorAll('table')].slice(0, 12).map(t => `${t.id || '-'} .${t.className || '-'} rows=${t.rows.length}`);
      out.waypointImages = [...new Set([...doc.querySelectorAll('img')].map(i => i.getAttribute('src') || '').filter(x => /wpt|waypoint/i.test(x)))].slice(0, 12);
      out.coordinateTexts = (html.match(/[NS]\s*\d{1,2}°\s*\d{1,2}[.,]\d+\s*[EWØV]\s*\d{1,3}°\s*\d{1,2}[.,]\d+/gi) || []).slice(0, 12);
      out.mentions = ['Physical Stage', 'Final Location', 'Additional Waypoints', 'Waypoints', 'Fysisk', 'Endelig', 'Veipunkt', '__NEXT_DATA__', 'additionalWaypoints', 'waypoints']
        .filter(w => html.includes(w));
      out.found = parseStages(html);
    } catch (e) { out.error = String(e); }
    console.log(JSON.stringify(out, null, 1));
    return out;
  };
  function fetchStages(codes) {
    codes.forEach(c => { if (!stagesOf(c) && !stageBusy.has(c) && !stageQueue.includes(c)) stageQueue.push(c); });
    while (stageBusy.size < 1 && stageQueue.length) {
      const c = stageQueue.shift();
      stageBusy.add(c);
      stageStats.pages++;
      bgFetch('/geocache/' + encodeURIComponent(c), { credentials: 'same-origin' })
        .then(r => (r.ok ? r.text() : Promise.reject('HTTP ' + r.status)))
        .then(html => { pageCoordsTried.add(c); applyPageCoords(c, html); const st = parseStages(html); stageStore[c] = { t: Date.now(), s: st }; if (st.length) stageStats.withStages++; saveStages(); })
        .catch(e => { stageStats.fails++; stageStats.lastError = String(e); stageStore[c] = { t: Date.now() - STAGE_TTL + 36e5, s: [] }; })  // try again in an hour
        .finally(() => { stageBusy.delete(c); if (window.__gcctInfoChanged) window.__gcctInfoChanged(); fetchStages([]); });
    }
  }

  // Which caches get an automatic 161 m circle, and where: traditionals at their position, and any
  // cache with solved (corrected) coordinates at the solved position.
  function circlePosition(code, ll) {
    const i = code && CACHE_INFO.get(code);
    if (!i) return null;
    if (i.solved) return i.corrected || i.posted || ll;
    return i.type === TRADITIONAL ? (i.posted || ll) : null;
  }

  let map = null;
  let cacheHider = null;   // set by init(): hide / show all geocaches (used by the toolbar)
  // Cache pages: only show the chosen map layers on the page's small map – no toolbar, panel or other changes.
  const LITE = /^\/(geocache\/|seek\/cache_details)/i.test(location.pathname);
  const siteCtls = [];   // the site's L.control.layers instances

  // --- Find the Leaflet map instance -------------------------------------
  // Works on the old browse map (/map) and the new search map (/play/map, a single-page app).
  function onMap(m) {
    if (!m || !m.addLayer || m === map) return;
    // Keep the map we already have while it's on the page; take a new one if the app replaced it.
    if (map && map.getContainer && document.contains(map.getContainer())) return;
    map = m;
    // Run after the site has finished its own setup, and never let our errors reach the site's code.
    m.whenReady(() => setTimeout(() => {
      if (map !== m) return;
      try { init(); } catch (e) { console.error('[gcct] init failed', e); }
    }, 0));
  }

  function hookLeaflet(L) {
    if (!L || !L.Map || L.__gcctHooked) return;
    L.__gcctHooked = true;
    L.Map.addInitHook(function () { onMap(this); });
    // A map created before we got here is caught the next time it fires any event (they fire constantly).
    const fire = L.Map.prototype.fire;
    L.Map.prototype.fire = function () {
      if (this !== map) { try { onMap(this); } catch (e) { /* never break the site */ } }
      return fire.apply(this, arguments);
    };
    if (L.Control && L.Control.Layers) L.Control.Layers.addInitHook(function () { siteCtls.push(this); });
    // A site icon the script hides (see "Hide the site's icon at the posted coordinates") is hidden the
    // moment it is made, before it is ever drawn – not a moment later.
    if (L.Marker && L.Marker.prototype._initIcon) {
      const initIcon = L.Marker.prototype._initIcon;
      L.Marker.prototype._initIcon = function () {
        const r = initIcon.apply(this, arguments);
        try { if (!this.__gcct && window.__gcctIconGate) window.__gcctIconGate(this); } catch (e) { /* never break the site */ }
        return r;
      };
    }
  }

  // Catch Leaflet the moment the page defines window.L, before the site can create its map.
  if (!window.L) {
    try {
      let realL;
      Object.defineProperty(window, 'L', {
        configurable: true, enumerable: true,
        get() { return realL; },
        set(v) { realL = v; try { hookLeaflet(v); } catch (e) { /* ignore */ } },
      });
    } catch (e) { /* fall back to polling */ }
  }
  const poll = setInterval(() => {
    if (window.L) hookLeaflet(window.L);
    if (window.MapSettings && window.MapSettings.Map) onMap(window.MapSettings.Map);
    if (map) clearInterval(poll);
  }, 50);
  setTimeout(() => clearInterval(poll), 60000);

  // Troubleshooting: type gcctReport() in the browser console. The report is printed and copied.
  // Where are the cache types on this page? Prints samples of the site's cache data: the structure of the
  // JSON answers the page loaded, a few cache markers, the hidden cache grid and the WebGL map's features.
  window.gcctCacheDebug = function () {
    const vals = [...CACHE_INFO.values()];
    const out = { page: location.pathname, script: SCRIPT_VERSION, cacheSearch: Object.assign({}, searchState, { siteAuthSeen: !!siteAuth }),
      caches: { seenThisVisit: seenThisVisit.size, known: vals.length, traditional: vals.filter(v => v.type === TRADITIONAL).length, solved: vals.filter(v => v.solved).length, solvedWithCoords: vals.filter(v => v.corrected).length },
      solvedFieldsSeen: [...infoStats.solvedFields], foundOwnFieldsSeen: [...infoStats.statusFields],
      foundSolved: vals.filter(v => v.solved && v.found).length, withExactPosition: vals.filter(v => v.posted).length,
      stagePages: Object.assign({ remembered: Object.keys(stageStore).length, queued: stageQueue.length }, stageStats), jsonAnswers: shapes };
    try {
      const L = window.L, markers = [];
      const visit = l => {
        if (!l || markers.length >= 3) return;
        if (L.Marker && l instanceof L.Marker && !(typeof l.getChildCount === 'function')) {
          const o = l.options || {}, ic = (o.icon && o.icon.options) || {};
          markers.push({ optionKeys: Object.keys(o), title: o.title, alt: o.alt, iconKeys: Object.keys(ic), iconUrl: ic.iconUrl, className: ic.className,
            html: ic.html && String(ic.html).slice(0, 300), element: l._icon && l._icon.outerHTML.slice(0, 400),
            extra: Object.keys(l).filter(k => !k.startsWith('_') && typeof l[k] !== 'function').slice(0, 15) });
        } else if (typeof l.getLayers === 'function') l.getLayers().forEach(visit);
      };
      if (map) map.eachLayer(visit);
      out.markers = markers;
      const g = window.MapSettings && window.MapSettings.MapLayers && window.MapSettings.MapLayers.UTFGrid;
      if (g && g._cache) {
        const cells = [];
        Object.values(g._cache).some(t => t && t.data && Object.values(t.data).some(arr => { (arr || []).forEach(x => cells.length < 3 && cells.push(x)); return cells.length >= 3; }));
        out.utfGridSample = cells;
      }
      const gl = [];
      if (map) map.eachLayer(l => { if (l._glMap) gl.push(l._glMap); });
      out.webgl = gl.map(m => {
        const r = { sources: Object.keys((m.getStyle() || {}).sources || {}), layers: ((m.getStyle() || {}).layers || []).map(x => x.id).slice(-25) };
        try {
          r.features = m.queryRenderedFeatures().filter(f => f.properties && Object.keys(f.properties).length).slice(0, 4)
            .map(f => ({ layer: f.layer && f.layer.id, source: f.source, sourceLayer: f.sourceLayer, properties: f.properties }));
        } catch (e) { r.features = String(e); }
        return r;
      });
    } catch (e) { out.error = String(e); }
    const text = JSON.stringify(out, null, 1);
    console.log(text);
    try { navigator.clipboard.writeText(text).then(() => console.log('[gcct] cache debug copied to the clipboard'), () => console.log('[gcct] could not copy – select the text above and copy it')); } catch (e) { /* ignore */ }
    return out;
  };
  window.gcctReport = function () {
    const L = window.L, out = { page: location.pathname, leaflet: L && L.version, mapFound: !!map, script: SCRIPT_VERSION };
    if (map) {
      out.zoom = map.getZoom();
      if (window.__gcctTiles) { try { Object.assign(out, window.__gcctTiles()); } catch (e) { out.tiles = String(e); } }
      if (window.__gcctSiteButtons) { try { out.siteButtons = window.__gcctSiteButtons(); } catch (e) { out.siteButtons = String(e); } }
      const mr = map.getContainer().getBoundingClientRect();
      out.mapBox = `${Math.round(mr.left)},${Math.round(mr.top)} ${Math.round(mr.width)}×${Math.round(mr.height)}`;
      const kinds = {};
      map.eachLayer(l => {
        const k = [L.Marker && l instanceof L.Marker ? 'marker' : L.TileLayer && l instanceof L.TileLayer ? 'tiles' : L.GridLayer && l instanceof L.GridLayer ? 'grid'
          : l._glMap ? 'webgl' : L.LayerGroup && l instanceof L.LayerGroup ? `group(${l.getLayers().length})` : L.Path && l instanceof L.Path ? 'path' : 'other',
          l.options && l.options.pane, String(l._url || '').slice(0, 90)].filter(Boolean).join(' | ');
        kinds[k] = (kinds[k] || 0) + 1;
      });
      out.layers = kinds;
      try {
        out.panes = Object.entries(map.getPanes()).map(([n, el]) =>
          `${n}: z=${getComputedStyle(el).zIndex} children=${el.children.length} canvas=${el.querySelectorAll('canvas').length} img=${el.querySelectorAll('img').length}`);
      } catch (e) { out.panes = String(e); }
      out.layerControls = siteCtls.length;
      out.utfGrid = !!(window.MapSettings && window.MapSettings.MapLayers && window.MapSettings.MapLayers.UTFGrid);
    }
    const vals = [...CACHE_INFO.values()];
    out.cacheInfo = { known: vals.length, withType: vals.filter(v => v.type != null && v.type !== -1).length,
      traditional: vals.filter(v => v.type === TRADITIONAL).length, solved: vals.filter(v => v.solved).length,
      solvedWithCoords: vals.filter(v => v.corrected).length, jsonResponses: infoStats.responses, recordsSeen: infoStats.records,
      cacheSearch: Object.assign({}, searchState), urls: [...infoStats.urls], fields: [...infoStats.keys].join(',') };
    if (window.__gcctAutoStats) { try { out.autoCircles = window.__gcctAutoStats(); } catch (e) { out.autoCircles = String(e); } }
    const text = JSON.stringify(out, null, 2);
    console.log(text);
    try { navigator.clipboard.writeText(text).then(() => console.log('[gcct] report copied to the clipboard'), () => console.log('[gcct] could not copy – select the text above and copy it')); } catch (e) { /* ignore */ }
    return out;
  };

  // ===========================================================================
  // Source detection & capabilities parsing
  // ===========================================================================
  const OGC_PARAMS = /^(service|request|version|layers?|styles?|format|transparent|crs|srs|bbox|width|height|exceptions|bgcolor|tiled|tilematrixset|tilematrix|tilerow|tilecol)$/i;
  function stripOgc(url) {
    const [b, q = ''] = url.split('?');
    const keep = q.split('&').filter(p => p && !OGC_PARAMS.test(p.split('=')[0]));
    return keep.length ? `${b}?${keep.join('&')}` : b;
  }
  const addQ = (u, p) => u + (u.includes('?') ? (/[?&]$/.test(u) ? '' : '&') : '?') + p;

  function quadkey(x, y, z) {
    let q = '';
    for (let i = z; i > 0; i--) {
      const m = 1 << (i - 1);
      q += ((x & m) ? 1 : 0) + ((y & m) ? 2 : 0);
    }
    return q;
  }
  function tileXY(lat, lng, z) {
    const n = 2 ** z, r = lat * Math.PI / 180;
    return {
      x: Math.floor((lng + 180) / 360 * n),
      y: Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n),
    };
  }

  // Turns whatever the user pasted into a (partial) layer definition.
  // Returns { kind, url, name, …fields, note? } or { caps: 'wms'|'wmts', capsUrl, … } or null.
  function analyzeUrl(raw, center) {
    let url = raw.trim().replace(/%7B/gi, '{').replace(/%7D/gi, '}').replace(/\$\{/g, '{');
    if (!url) return null;
    if (/^\/\//.test(url)) url = 'https:' + url;
    else if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    url = url.replace(/\{(zoom|Z|level)\}/g, '{z}').replace(/\{X\}/g, '{x}').replace(/\{Y\}/g, '{y}')
      .replace(/\{-Y\}/g, '{-y}').replace(/\{quad[kK]ey\}|\{QuadKey\}/g, '{q}');

    const host = (url.match(/^https?:\/\/([^/?#:]+)/i) || [])[1] || '';
    const name = host.replace(/^[^.]*\{s\}[^.]*\./, '').replace(/^(www|tiles?|cache|maps?|server|services|[a-d])\./i, '');
    const [base, query = ''] = url.split('?');
    const param = n => { const m = new RegExp('(?:^|&)' + n + '=([^&#]*)', 'i').exec(query); return m ? decodeURIComponent(m[1]) : ''; };
    const svc = param('service').toUpperCase(), req = param('request').toLowerCase();
    // {s} right after a letter/digit (t{s}, mt{s}, server{s}) is usually numbered 0–3, otherwise a/b/c.
    const guessSub = u => !/\{s\}/.test(u) ? '' : /[a-z0-9]\{s\}/i.test(u) ? '0123' : 'abc';
    const xyz = (u, note = '') => ({ kind: 'xyz', name, url: u, tms: false, subdomains: guessSub(u), matrixIds: null, note });

    // WMTS RESTful template
    if (/\{TileMatrix\}/i.test(url)) {
      const unknownSet = /\{TileMatrixSet\}/i.test(url);
      return {
        kind: 'wmts', name, matrixIds: null,
        url: url.replace(/\{Style\}/gi, 'default').replace(/\{TileMatrixSet\}/gi, 'GoogleMapsCompatible'),
        note: unknownSet ? T('Filled {TileMatrixSet} with "GoogleMapsCompatible" – change it if the server names its Web Mercator set differently.') : '',
      };
    }
    // Ordinary XYZ / TMS / quadkey template
    if (/\{z\}|\{q\}/.test(url)) return xyz(url);

    // ArcGIS REST cached service
    const ags = base.match(/^(.*\/rest\/services\/(?:.*\/)?([^/]+)\/(?:MapServer|ImageServer))\/?$/i);
    if (ags) {
      return Object.assign(xyz(ags[1] + '/tile/{z}/{y}/{x}', T('ArcGIS cached service – only works if it is tiled in Web Mercator.')),
        { name: ags[2].replace(/_/g, ' ') });
    }

    // WMTS capabilities / endpoint
    if (svc === 'WMTS' || /WMTSCapabilities\.xml$/i.test(base) || (/\/wmts\/?$/i.test(base) && !query)) {
      const capsUrl = /WMTSCapabilities\.xml$/i.test(base) ? url : addQ(stripOgc(url), 'SERVICE=WMTS&REQUEST=GetCapabilities');
      return { name, caps: 'wmts', capsUrl };
    }

    // WMS (GetMap URL, endpoint or GetCapabilities)
    if (svc === 'WMS' || /wms/i.test(base)) {
      const ep = stripOgc(url), layers = param('layers');
      if (layers && req !== 'getcapabilities') {
        return {
          kind: 'wms', name, url: ep, layers, styles: param('styles'), matrixIds: null,
          format: param('format') || 'image/png', version: param('version') || '1.3.0',
          transparent: param('transparent') ? /true/i.test(param('transparent')) : true,
        };
      }
      return { name, kind: 'wms', url: ep, caps: 'wms', capsUrl: addQ(ep, 'SERVICE=WMS&REQUEST=GetCapabilities') };
    }

    // A single tile copied from DevTools: …/12/2154/1196.png
    const m = base.match(/\/(\d{1,2})\/(\d+)\/(\d+)(\.[a-z0-9]+)?$/i);
    if (m && +m[1] <= 24) {
      const z = +m[1], a = +m[2], b = +m[3], t = tileXY(center.lat, center.lng, z);
      const xyOrder = Math.abs(a - t.x) + Math.abs(b - t.y) <= Math.abs(a - t.y) + Math.abs(b - t.x);
      const u = base.slice(0, m.index) + (xyOrder ? '/{z}/{x}/{y}' : '/{z}/{y}/{x}') + (m[4] || '') + (query ? '?' + query : '');
      return xyz(u, T('Converted a single tile URL to a template (guessed {o} order from the current view) – check the preview.', { o: xyOrder ? 'z/x/y' : 'z/y/x' }));
    }
    // Tile as query parameters: …?z=12&x=2154&y=1196
    if (/(^|&)(z|zoom)=\d+/i.test(query) && /(^|&)x=\d+/i.test(query) && /(^|&)y=\d+/i.test(query)) {
      const q = query.replace(/((?:^|&)(?:z|zoom)=)\d+/i, '$1{z}').replace(/((?:^|&)x=)\d+/i, '$1{x}').replace(/((?:^|&)y=)\d+/i, '$1{y}');
      return xyz(`${base}?${q}`, T('Converted tile query parameters to a template.'));
    }
    return null;
  }

  const XLINK = 'http://www.w3.org/1999/xlink';
  function parseXml(xml) {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('not valid XML');
    return doc;
  }
  const kids = (el, n) => el ? [...el.children].filter(c => c.localName === n) : [];
  const txt = (el, n) => ((kids(el, n)[0] || {}).textContent || '').trim();
  const href = el => el ? (el.getAttributeNS(XLINK, 'href') || el.getAttribute('xlink:href') || '') : '';

  function parseWMTS(xml) {
    const doc = parseXml(xml);
    const contents = doc.getElementsByTagNameNS('*', 'Contents')[0];
    if (!contents) throw new Error('no <Contents> – is this WMTS capabilities?');

    // Web Mercator tile matrix sets → { zoom: matrixIdentifier }
    const sets = {};
    kids(contents, 'TileMatrixSet').forEach(ts => {
      const id = txt(ts, 'Identifier'), crs = txt(ts, 'SupportedCRS');
      if (!/3857|900913|GoogleMaps|webmercator/i.test(`${id} ${crs}`)) return;
      const ids = {};
      kids(ts, 'TileMatrix').forEach(m => {
        const z = Math.round(Math.log2(559082264.0287178 / parseFloat(txt(m, 'ScaleDenominator'))));
        if (z >= 0 && z <= 25) ids[z] = txt(m, 'Identifier');
      });
      if (Object.keys(ids).length) sets[id] = ids;
    });

    let kvp = '';
    for (const op of doc.getElementsByTagNameNS('*', 'Operation')) {
      if (op.getAttribute('name') === 'GetTile') kvp = href(op.getElementsByTagNameNS('*', 'Get')[0]);
    }

    const out = [];
    kids(contents, 'Layer').forEach(ly => {
      const id = txt(ly, 'Identifier'), title = txt(ly, 'Title') || id;
      const styles = kids(ly, 'Style');
      const styleEl = styles.find(s => s.getAttribute('isDefault') === 'true') || styles[0];
      const style = styleEl ? txt(styleEl, 'Identifier') : 'default';
      const formats = kids(ly, 'Format').map(f => f.textContent.trim());
      const res = kids(ly, 'ResourceURL').filter(r => (r.getAttribute('resourceType') || 'tile') === 'tile');
      kids(ly, 'TileMatrixSetLink').forEach(link => {
        const setId = txt(link, 'TileMatrixSet'), ids = sets[setId];
        if (!ids) return;
        let url = '';
        const r = res.find(r => /png/i.test(r.getAttribute('format'))) || res[0];
        if (r) url = r.getAttribute('template');
        else if (kvp) {
          const fmt = formats.find(f => /png/i.test(f)) || formats[0] || 'image/png';
          url = addQ(kvp, `SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${encodeURIComponent(id)}&STYLE=${encodeURIComponent(style)}` +
            `&TILEMATRIXSET=${encodeURIComponent(setId)}&TILEMATRIX={TileMatrix}&TILEROW={TileRow}&TILECOL={TileCol}&FORMAT=${encodeURIComponent(fmt)}`);
        }
        if (!url) return;
        url = url.replace(/\{Style\}/gi, style).replace(/\{TileMatrixSet\}/gi, setId);
        const zs = Object.keys(ids).map(Number);
        out.push({
          label: `${title} [${setId}]`,
          def: { kind: 'wmts', name: title, url, matrixIds: ids, minZoom: Math.min(...zs), maxNativeZoom: Math.max(...zs) },
        });
      });
    });
    return out;
  }

  function parseWMS(xml) {
    const doc = parseXml(xml);
    const version = doc.documentElement.getAttribute('version') || '1.3.0';
    const getMap = doc.getElementsByTagNameNS('*', 'GetMap')[0];
    const formats = kids(getMap, 'Format').map(f => f.textContent.trim());
    const format = formats.find(f => f === 'image/png') || formats.find(f => /png/i.test(f)) || formats[0] || 'image/png';
    const url = getMap ? stripOgc(href(getMap.getElementsByTagNameNS('*', 'OnlineResource')[0])) : '';
    const out = [];
    for (const ly of doc.getElementsByTagNameNS('*', 'Layer')) {
      const name = txt(ly, 'Name');
      if (!name) continue;
      const title = txt(ly, 'Title') || name;
      out.push({
        label: title === name ? name : `${title} (${name})`,
        def: { kind: 'wms', name: title, url, layers: name, styles: '', format, version, transparent: true,
          attribution: txt(kids(ly, 'Attribution')[0], 'Title'), matrixIds: null },
      });
    }
    return out;
  }

  // ===========================================================================
  // Main
  // ===========================================================================
  function init() {
    const L = window.L;
    const state = Object.assign({ base: null, overlays: [], opacity: {}, showSiteSwitcher: false, removed: [], tbSide: 'right', tbCols: 1 }, load(STORE_STATE, {}));
    // The toolbar's edge and rows are remembered for /map and /play/map separately.
    const TB_PAGE = PLAY_MAP ? '/play/map' : '/map';
    const tbMine = state.tbPage && state.tbPage[TB_PAGE];
    if (tbMine) { if (tbMine.side) state.tbSide = tbMine.side; if (tbMine.cols) state.tbCols = tbMine.cols; }
    const saveToolbar = () => {
      state.tbPage = Object.assign({}, (load(STORE_STATE, {}) || {}).tbPage, state.tbPage, { [TB_PAGE]: { side: state.tbSide, cols: state.tbCols } });
      save(STORE_STATE, state);
    };
    // One slider per group, acting on what is selected: dimming of the background map, opacity of the overlays.
    if (typeof state.dimBase !== 'number') state.dimBase = (state.base && state.opacity && state.opacity[state.base]) ?? 1;
    const MIN_DIM = 0.5;                                // background maps are dimmed at most 50 %
    state.dimBase = Math.max(MIN_DIM, Math.min(1, state.dimBase));
    if (typeof state.overlayOpacity !== 'number') state.overlayOpacity = 1;
    state.overlayOpacity = Math.max(MIN_DIM, Math.min(1, state.overlayOpacity));   // overlays: 50–100 % too
    const live = {}; // id -> layer

    // geocaching.com draws the caches as transparent tiles (…/map.png) in the normal tile pane,
    // not as markers. We NEVER remove or hide any of the site's own layers. Instead we stack:
    //   cache tiles      raised above everything of ours
    //   preview          site base + 3
    //   our overlays     site base + 2
    //   our base map     site base + 1   (opaque, so it covers the site's base map)
    //   site base map    untouched
    // Site base layers are taken from the site's own layer switcher when we can see it,
    // otherwise recognised as "not cache tiles" by URL.
    const ours = new Set();                // every layer this script creates
    const role = new WeakMap();            // our layer -> 'base' | 'overlay' | 'preview'

    // The site's own layer switcher (L.control.layers). Caught when it's created, or – if it was
    // created before this script ran – found through the map events it listens to.
    function siteControl() {
      const live = siteCtls.filter(c => c._map === map);
      if (live.length) return live[live.length - 1];
      const LC = L.Control && L.Control.Layers;
      const evs = map._events || map._leaflet_events;          // Leaflet 1.x / 0.7
      if (!LC || !evs) return null;
      for (const type of Object.keys(evs)) {
        for (const h of [].concat(evs[type] || [])) {
          const ctx = h && (h.ctx || h.context);
          if (ctx instanceof LC && ctx._map === map) { siteCtls.push(ctx); return ctx; }
        }
      }
      return null;
    }
    const siteEntries = () => { const c = siteControl(); return c ? Object.values(c._layers || {}).filter(o => o && o.layer) : []; };
    const plainName = n => String(n || '').replace(/<[^>]*>/g, '').trim() || 'Map';
    function siteBaseSet() {
      return new Set(siteEntries().filter(o => !o.overlay).map(o => o.layer));
    }
    // Choose one of the site's own background maps (what its switcher would do).
    function switchSiteBase(layer) {
      siteEntries().forEach(o => { if (!o.overlay && o.layer !== layer && map.hasLayer(o.layer)) map.removeLayer(o.layer); });
      if (!map.hasLayer(layer)) map.addLayer(layer);
      arrange();
      applyLevels();
    }
    // Hide the site's switcher button: its choices are listed in our layer panel instead.
    function applySwitcherVisibility() {
      map.getContainer().classList.toggle('gcct-hide-site-switcher', !state.showSiteSwitcher);
      hideSiteZoom();
      if (typeof layoutControls === 'function') setTimeout(layoutControls, 0);
    }
    // --- The site's own floating map buttons -------------------------------------
    // Find small buttons floating over the map that aren't ours, and recognise them by everything that
    // describes them: text, labels, ids, test-ids, class names and their icon's name (icon sets such as
    // Lucide put e.g. "lucide-plus" / "lucide-locate-fixed" on the SVG).
    //   zoom in / zoom out / my location  → hidden (the toolbar has them)
    //   map style / layers               → made invisible but left in place; the layer panel opens it
    let siteStyleBtn = null;
    function siteSignature(el) {
      // Every attribute (names and values) on the button and its first descendants, plus its text.
      const bits = [el.tagName, el.textContent.trim().slice(0, 24)];
      [el, ...[...el.querySelectorAll('*')].slice(0, 25)].forEach(n => {
        if (n.tagName && n.tagName.toLowerCase() === 'title') bits.push(n.textContent);
        (n.getAttributeNames ? n.getAttributeNames() : []).forEach(a => {
          if (a === 'style' || a === 'd' || a === 'points' || a === 'viewbox') return;   // shapes say nothing useful
          bits.push(a, n.getAttribute(a));
        });
      });
      return bits.filter(Boolean).join(' ').toLowerCase();
    }
    function classifySiteButton(el) {
      const sig = siteSignature(el), text = el.textContent.trim();
      // Exact patterns only: words like "location" or "layer" inside other text also appear on cache icons.
      // (?![a-z]) instead of \b so class names such as "MapBtn_zoomIn__q7" match.
      const end = '(?![a-z])';
      // Icon names: an attribute whose whole value is the name, or an icon-set class like "mdi-plus".
      const iconNames = [];
      [el, ...el.querySelectorAll('*')].slice(0, 26).forEach(n => {
        (n.getAttributeNames ? n.getAttributeNames() : []).forEach(a => {
          const v = String(n.getAttribute(a) || '').trim().toLowerCase();
          if (a === 'class') v.split(/\s+/).forEach(c => { const m = c.match(/^(?:mdi|fa|fas|far|lucide|icon|bi|ti|ri|material-icons?|gc-icon|svg-icon)[-_](.+)$/); if (m) iconNames.push(m[1]); });
          else if (/^(data-icon|data-testid|data-test|name|icon|aria-label|title|alt|href|xlink:href)$/.test(a)) iconNames.push(v.replace(/^#/, ''));
        });
        if (n.tagName && /^(i|span|mat-icon)$/i.test(n.tagName) && n.children.length === 0) iconNames.push(n.textContent.trim().toLowerCase());
      });
      const icon = re => iconNames.some(v => re.test(v));
      if (text === '+' || new RegExp(`zoom[-_ ]?in${end}|zoom inn|forstørr`).test(sig) || icon(/^(plus|add|zoom[-_]?in)$/)) return 'zoomin';
      if (/^[-−–]$/.test(text) || new RegExp(`zoom[-_ ]?out${end}|zoom ut|forminsk`).test(sig) || icon(/^(minus|remove|zoom[-_]?out)$/)) return 'zoomout';
      if (new RegExp(`geolocat|locate[-_ ]?(me|user|control|button|fixed)${end}|(my|your|current|user)[-_ ]?(position|location)${end}`
          + `|show my location|cent(er|re)[-_ ]?(on[-_ ]?)?(me|user|my)${end}|re-?cent(er|re)${end}|location[-_ ]?(button|control|toggle)${end}`
          + `|crosshairs?-gps|gps[-_ ]?(button|fixed|control)${end}|min posisjon|finn meg|din posisjon`).test(sig)
        || icon(/^(locate|locate-fixed|location|my[-_]?location|current[-_]?location|gps|gps[-_]?fixed|crosshairs?(-gps)?|near[-_]?me|navigation|target|crosshair)$/)) return 'locate';
      if (new RegExp(`map[-_ ]?(layers?|type|style|view)${end}|layers?[-_ ]?(button|toggle|switch|picker|control)${end}|basemap|kartlag|karttype`).test(sig)
        || icon(/^(layers?|layers?-outline|layer-group|map-layers?|stack|map)$/)) return 'layers';
      return null;
    }
    const OUR_UI_SEL = '.gcct-dock, .gcct-dlg, .gcct-coord, .gcct-toast, .leaflet-pane, .leaflet-popup, .gcct-site, .leaflet-control-attribution';
    // A clickable thing: a real button/link, or a small element the site made clickable (cursor: pointer).
    function clickableFor(n) {
      const real = n.closest('button, a, [role="button"]');
      if (real) return real;
      // cursor is inherited, so take the OUTERMOST small HTML element that shows a pointer.
      let best = null;
      for (let p = n, i = 0; p && i < 6; p = p.parentElement, i++) {
        const r = p.getBoundingClientRect();
        if (r.width > 64 || r.height > 64) break;
        if (p instanceof HTMLElement && getComputedStyle(p).cursor === 'pointer') best = p;
      }
      return best;
    }
    // Candidates: (1) real buttons and icons anywhere, (2) whatever is actually drawn along the map's
    // left and right edges (probed with elementsFromPoint), so buttons are found however they're built.
    function siteButtonCandidates() {
      const root = map.getContainer(), mr = root.getBoundingClientRect(), cands = new Set();
      // Site buttons already moved into our toolbar (its .gcct-site part) still count as site buttons.
      const ours = n => !!n.closest(OUR_UI_SEL) && !n.closest('.gcct-site');
      const add = n => {
        if (!n || !n.closest || ours(n) || n === root || n.contains(root)) return;
        const el = n.closest('button, a, [role="button"]') || clickableFor(n);
        if (el && !ours(el)) cands.add(el);
      };
      // Cheap tests first: skip anything inside the map's own panes (tiles, cache icons) and anything
      // not near the map's left/right edge, before doing the more expensive checks.
      const edge = n => { const r = n.getBoundingClientRect(); return r.width > 0 && r.top < mr.bottom && r.bottom > mr.top
        && (r.left - mr.left < 140 || mr.right - r.right < 140 || !!n.closest('.gcct-site')); };
      document.querySelectorAll('button, a, [role="button"], svg, img').forEach(n => {
        if (n.closest('.leaflet-pane') || !edge(n)) return;
        if (/^(svg|img)$/i.test(n.tagName)) add(n); else if (!ours(n)) cands.add(n);
      });
      document.querySelectorAll('[data-gcct-hidden], [data-gcct-proxied]').forEach(el => cands.add(el));   // already handled
      if (mr.width > 0 && mr.height > 0 && document.elementsFromPoint) {
        const xs = [mr.right - 22, mr.right - 50, mr.left + 22, mr.left + 50];
        for (let y = mr.top + 8; y < mr.bottom - 4; y += 28) {
          xs.forEach(x => { try { document.elementsFromPoint(x, y).slice(0, 6).forEach(add); } catch (e) { /* ignore */ } });
        }
      }
      return cands;
    }
    // Why (not) a floating map button – used for filtering and for gcctReport().
    function floatingReason(el) {
      if (el.dataset.gcctHidden || el.dataset.gcctProxied) return 'ok (already handled)';
      const root = map.getContainer(), mr = root.getBoundingClientRect(), mapArea = mr.width * mr.height;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return 'not visible';
      if (r.width > 64 || r.height > 64) return `too big (${Math.round(r.width)}×${Math.round(r.height)})`;
      if (r.left < mr.left - 1 || r.right > mr.right + 1 || r.top < mr.top - 1 || r.bottom > mr.bottom + 1) return 'outside the map';
      const coversMap = p => {
        const q = p.getBoundingClientRect();
        const w = Math.min(q.right, mr.right) - Math.max(q.left, mr.left), h = Math.min(q.bottom, mr.bottom) - Math.max(q.top, mr.top);
        return w > 0 && h > 0 && w * h >= 0.6 * mapArea;
      };
      // The first container that is both wide AND tall decides. Narrow columns (e.g. a full-height
      // strip along the map edge that pushes buttons to the bottom) and thin rows are just layout.
      for (let p = el.parentElement; p; p = p.parentElement) {
        const pr = p.getBoundingClientRect();
        if (p === root || p.contains(root)) return 'ok';
        if (pr.width > 140 && pr.height > 90) {
          return coversMap(p) ? 'ok' : `inside a panel (${Math.round(pr.width)}×${Math.round(pr.height)})`;
        }
      }
      return 'no container found';
    }
    function floatingSiteButtons() {
      return [...siteButtonCandidates()].filter(el => floatingReason(el).startsWith('ok'));
    }
    const markHidden = el => { if (el && !el.dataset.gcctHidden) { el.dataset.gcctHidden = el.style.display || '-'; el.style.display = 'none'; } };
    function hideSiteZoom() {
      try {
        // The site's own zoom buttons are always hidden (ours replace them); the setting only brings
        // back its other buttons (location, map style).
        const hide = !state.showSiteSwitcher;
        const isZoom = el => {
          const k = classifySiteButton(el);
          if (k === 'zoomin' || k === 'zoomout') return true;
          return !!(el.matches && el.matches('.leaflet-control-zoom, .leaflet-control-zoom *')) ||
            !![...(el.querySelectorAll ? el.querySelectorAll('button, a, [role="button"]') : [])].find(b => /^zoom(in|out)$/.test(classifySiteButton(b) || ''));
        };
        if (!hide) {
          document.querySelectorAll('[data-gcct-hidden]').forEach(el => {
            if (isZoom(el)) return;
            el.style.display = el.dataset.gcctHidden === '-' ? '' : el.dataset.gcctHidden;
            el.removeAttribute('data-gcct-hidden');
          });
          document.querySelectorAll('[data-gcct-proxied]').forEach(el => {
            el.style.opacity = ''; el.style.pointerEvents = ''; el.removeAttribute('data-gcct-proxied');
          });
          siteStyleBtn = null;
        }
        // Safety rules, so map content (cache icons) is never mistaken for a site button:
        //  · only near the map's left or right edge, where map buttons sit;
        //  · never an element among many similar siblings (icons in a layer, list rows);
        //  · a page has one zoom-in, one zoom-out, one locate and one style button – if more than two
        //    things of one kind match, the match is wrong and none of them is touched.
        const mr = map.getContainer().getBoundingClientRect();
        // (Buttons already moved into our toolbar count as "near the edge" wherever the toolbar is.)
        const nearEdge = el => { if (el.closest && el.closest('.gcct-site')) return true; const r = el.getBoundingClientRect(); return r.left - mr.left < 130 || mr.right - r.right < 130; };
        const crowded = el => { const p = el.parentElement; return !!p && p.children.length > 8; };
        const found = floatingSiteButtons()
          .filter(el => !el.dataset.gcctHidden && !el.dataset.gcctProxied && nearEdge(el) && !crowded(el))
          .map(el => ({ el, kind: classifySiteButton(el) })).filter(x => x.kind);
        const perKind = {};
        found.forEach(x => { perKind[x.kind] = (perKind[x.kind] || 0) + 1; });
        found.filter(x => perKind[x.kind] <= 2 && (hide || x.kind === 'zoomin' || x.kind === 'zoomout')).forEach(({ el, kind }) => {
          if (kind === 'zoomin' || kind === 'zoomout' || kind === 'locate') {
            markHidden(el);
            // Hide now-empty frames around it (a bordered box that only held hidden buttons).
            for (let p = el.parentElement, i = 0; p && i < 3; p = p.parentElement, i++) {
              const r = p.getBoundingClientRect();
              if (p === map.getContainer() || p.contains(map.getContainer()) || r.width > 90 || r.height > 260) break;
              const kids = [...p.children];
              if (kids.length && kids.every(ch => ch.dataset.gcctHidden || getComputedStyle(ch).display === 'none')) markHidden(p); else break;
            }
          } else if (kind === 'layers') {
            el.dataset.gcctProxied = '1';
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
            siteStyleBtn = el;
          }
        });
        // Site buttons already moved into the toolbar's bottom section: same rules, simply hidden there.
        const slot = map.getContainer().querySelector('.gcct-site');
        if (slot) [...slot.querySelectorAll('button, a, [role="button"]')].forEach(el => {
          if (el.dataset.gcctHidden) return;
          const kind = classifySiteButton(el);
          if (!kind || (!hide && kind !== 'zoomin' && kind !== 'zoomout')) return;
          const ctlEl = el.closest('.leaflet-control');
          const target = ctlEl && slot.contains(ctlEl) && ctlEl.querySelectorAll('button, a, [role="button"]').length === 1 ? ctlEl : el;
          if (kind === 'layers') { el.dataset.gcctProxied = '1'; siteStyleBtn = el; }
          markHidden(target);
        });
        if (siteStyleBtn && !siteStyleBtn.isConnected) siteStyleBtn = null;
        if (!siteStyleBtn) siteStyleBtn = document.querySelector('[data-gcct-proxied]');
      } catch (e) { console.error('[gcct] hiding duplicate site buttons failed', e); }
    }
    // Open the site's own map-style menu (its button is invisible but still in place, so the menu
    // appears where it always did).
    function openSiteStyles() {
      if (!siteStyleBtn) return;
      siteStyleBtn.style.pointerEvents = '';
      if (typeof siteStyleBtn.click === 'function') siteStyleBtn.click();
      else siteStyleBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      setTimeout(() => { if (siteStyleBtn) siteStyleBtn.style.pointerEvents = 'none'; }, 0);
    }
    // Grid layers = anything drawn as tiles (image tiles, canvas/vector tiles). Leaflet 0.7 only has TileLayer.
    const zOf = l => Number(l.options && l.options.zIndex) || 1;
    const GridClass = L.GridLayer || L.TileLayer;
    const isTile = l => l instanceof GridClass;
    const CACHE_URL = /map\.(png|info)|geocaching\.com\/map|utfgrid/i;
    // Which of the site's tile layers is its background map?
    //  1. what its own layer switcher calls a base layer;  2. image tiles that aren't cache tiles;
    //  3. otherwise the first tile layer the site added (background maps are added first).
    // Without the site's layer switcher: the site's background is its LOWEST tile layer (background maps are
    // added first), plus any layer from a well-known base-map provider. Every other site tile layer –
    // e.g. cache icons drawn as tiles at an address we don't recognise – is raised above our layers.
    // Which layer the site added first: the order of their containers on the page, else Leaflet's ids.
    function addOrder(a, b) {
      const ca = a.getContainer && a.getContainer(), cb = b.getContainer && b.getContainer();
      if (ca && cb && ca !== cb && ca.isConnected && cb.isConnected) {
        return ca.compareDocumentPosition(cb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
      }
      return L.stamp(a) - L.stamp(b);
    }
    const KNOWN_BASEMAP = /openstreetmap|mapbox|maptiler|arcgisonline|google|thunderforest|stadiamaps|cartocdn|basemaps|here\.com|bing|virtualearth/i;
    function siteBases(site) {
      const fromCtl = siteBaseSet();
      if (fromCtl.size) return fromCtl;
      const cands = site.filter(l => !l._utfGrid && !CACHE_URL.test(l._url || ''))
        .sort((a, b) => zOf(a) - zOf(b) || addOrder(a, b));
      const bases = new Set(cands.slice(0, 1));
      cands.forEach(l => { if (KNOWN_BASEMAP.test(l._url || '')) bases.add(l); });
      return bases;
    }
    // For gcctReport(): how each of the site's tile layers was classified.
    window.__gcctTiles = () => {
      const site = [];
      map.eachLayer(l => { if (isTile(l) && !ours.has(l)) site.push(l); });
      const bases = siteBases(site), gl = [];
      map.eachLayer(l => { if (l._glMap) gl.push(l); });
      return {
        siteTiles: site.map(l => `${bases.has(l) ? 'background' : 'raised (caches?)'} | z${zOf(l)} | ${String(l._url || '(no url: canvas/grid)').slice(0, 110)}`),
        ourLayers: [...ours].map(l => `${role.get(l)} | z${zOf(l)} | ${String(l._url || '').slice(0, 70)}`),
        glLayers: gl.map(l => {
          try { const st = l._glMap.getStyle(); return `${l.options && l.options.pane} | z=${getComputedStyle(l._container || l.getContainer()).zIndex} | ${st.layers.length} style layers: `
            + st.layers.slice(-12).map(x => `${x.id}(${x.type}${x.source ? ',' + x.source : ''})`).join(' '); }
          catch (e) { return 'webgl layer (style not readable)'; }
        }),
      };
    };

    function arrange() {
      try {
        const site = [];
        map.eachLayer(l => { if (isTile(l) && !ours.has(l)) site.push(l); });
        const bases = siteBases(site);
        const bz = Math.max(1, ...site.filter(l => bases.has(l)).map(zOf));
        // Overlays are stacked in the order of the list: the top one is drawn on top.
        const ovIds = byOrder(state.overlays.slice(), id => id, 'overlay');
        const nOv = Math.max(1, ovIds.length);
        const top = bz + 3 + nOv;                              // preview, then the site's other tiles above it
        const want = { base: bz + 1, preview: top };
        ours.forEach(l => {
          let z = want[role.get(l)];
          if (role.get(l) === 'overlay') { const id = Object.keys(live).find(k => live[k] === l); const r = ovIds.indexOf(id); z = bz + 2 + (r < 0 ? 0 : nOv - 1 - r); }
          if (z && zOf(l) !== z && l.setZIndex) l.setZIndex(z);
        });
        // Everything else the site draws as tiles (cache icons) goes above our layers.
        site.filter(l => !bases.has(l)).forEach(l => { if (zOf(l) < top + 7 && l.setZIndex) l.setZIndex(top + 7); });
      } catch (e) { console.error('[gcct] arrange failed', e); }
    }
    // Dimming a background map: our background is always drawn fully opaque (so the geocaching.com map
    // never shines through) and faded towards white with a colour filter. invert → darken by the dim
    // factor → invert maps every colour c to  a·c + (1−a)·white  exactly. No extra elements are added,
    // and at full brightness no filter is set at all. The site's own layers are never hidden.
    function setDim(layer, opacity) {
      const c = layer && ((layer.getContainer && layer.getContainer()) || layer._container);
      if (!c) return;
      c.querySelectorAll(':scope > .gcct-veil').forEach(v => v.remove());     // left over from v1.18.2–1.19.3
      const a = Math.max(0, Math.min(1, Number(opacity)));
      c.style.filter = a < 1 ? `invert(1) brightness(${a}) invert(1)` : '';
    }

    // While one of our backgrounds is selected, the site's own background (tiles only – never the WebGL
    // layer, which also draws the caches) is hidden, so it can't show through while our tiles load.
    // It keeps loading in the background and reappears at once when you switch back to it.
    function setHidden(layer, hide) {
      if (layer && layer._glMap) return setGlHidden(layer, hide);
      const c = layer && ((layer.getContainer && layer.getContainer()) || layer._container);
      if (c) c.style.visibility = hide ? 'hidden' : '';
    }
    // /play/map draws its background with WebGL (MapLibre/Mapbox inside Leaflet). Instead of hiding the
    // whole layer – which could also hide caches drawn there – every style layer that is not about
    // caches is switched off, and switched back on exactly as it was when the site's map is chosen again.
    const GL_KEEP = /geocache|cache|\bgc|waypoint|marker|cluster|user|route|selected|highlight/i;
    function setGlHidden(layer, hide) {
      const m = layer._glMap;
      const saved = layer.__gcctSaved || (layer.__gcctSaved = {});
      layer.__gcctHide = hide;
      const apply = () => {
        try {
          const st = m.getStyle && m.getStyle();
          ((st && st.layers) || []).forEach(sl => {
            if (GL_KEEP.test([sl.id, sl.source, sl['source-layer']].filter(Boolean).join(' '))) return;
            if (layer.__gcctHide) {
              if (!(sl.id in saved)) saved[sl.id] = m.getLayoutProperty(sl.id, 'visibility') || 'visible';
              if (m.getLayoutProperty(sl.id, 'visibility') !== 'none') m.setLayoutProperty(sl.id, 'visibility', 'none');
            } else if (sl.id in saved) {
              m.setLayoutProperty(sl.id, 'visibility', saved[sl.id]);
              delete saved[sl.id];
            }
          });
        } catch (e) { /* style not ready yet – done on the next styledata event */ }
      };
      if (!layer.__gcctStyleHook && m.on) {
        layer.__gcctStyleHook = true;
        m.on('styledata', () => { if (layer.__gcctHide) apply(); });   // the site may load a new style later
      }
      apply();
    }

    // Hide / show all geocaches: the site's cache tiles (/map), cache layers in the WebGL map and the
    // site's markers (/play/map), and our own solved and stage marks. Circles and drawings stay.
    let cachesHidden = false;
    const GL_CACHES = /geocache|cache|\bgc|waypoint|cluster/i;
    const hideCss = document.createElement('style');
    hideCss.textContent = '.gcct-nocache .leaflet-marker-pane>:not([class*="gcct"]),.gcct-nocache .leaflet-shadow-pane>:not([class*="gcct"]),'
      + '.gcct-nocache .gcct-solved,.gcct-nocache .gcct-stage,.gcct-nocache .gcct-autocircle{visibility:hidden!important}';
    document.head.appendChild(hideCss);
    function applyCacheHide() {
      try {
        map.getContainer().classList.toggle('gcct-nocache', cachesHidden);
        const site = [];
        map.eachLayer(l => { if (isTile(l) && !ours.has(l)) site.push(l); });
        const bases = siteBases(site);
        site.filter(l => !bases.has(l)).forEach(l => {
          const c = (l.getContainer && l.getContainer()) || l._container;
          if (c) c.style.visibility = cachesHidden ? 'hidden' : '';
        });
        map.eachLayer(l => {
          if (!l._glMap) return;
          const m = l._glMap, saved = l.__gcctCacheSaved || (l.__gcctCacheSaved = {});
          const apply = () => {
            try {
              (((m.getStyle && m.getStyle()) || {}).layers || []).forEach(sl => {
                if (!GL_CACHES.test([sl.id, sl.source, sl['source-layer']].filter(Boolean).join(' '))) return;
                if (cachesHidden) {
                  if (!(sl.id in saved)) saved[sl.id] = m.getLayoutProperty(sl.id, 'visibility') || 'visible';
                  if (m.getLayoutProperty(sl.id, 'visibility') !== 'none') m.setLayoutProperty(sl.id, 'visibility', 'none');
                } else if (sl.id in saved) { m.setLayoutProperty(sl.id, 'visibility', saved[sl.id]); delete saved[sl.id]; }
              });
            } catch (e) { /* style not ready yet */ }
          };
          if (!l.__gcctCacheHook && m.on) { l.__gcctCacheHook = true; m.on('styledata', () => { if (cachesHidden) apply(); }); }
          apply();
        });
      } catch (e) { console.error('[gcct] hide caches failed', e); }
    }

    cacheHider = { on: () => cachesHidden, set: v => { cachesHidden = !!v; applyCacheHide(); } };
    // The containers of the site's cache tiles (/map): our route line goes in just below them.
    window.__gcctCacheTileEls = () => {
      try {
        const site = [];
        map.eachLayer(l => { if (isTile(l) && !ours.has(l)) site.push(l); });
        const bases = siteBases(site);
        return site.filter(l => !bases.has(l)).map(l => (l.getContainer && l.getContainer()) || l._container).filter(Boolean);
      } catch (e) { return []; }
    };

    let arrangeTimer = null;
    map.on('layeradd', e => {
      if (ours.has(e.layer) || arrangeTimer) return;
      arrangeTimer = setTimeout(() => { arrangeTimer = null; arrange(); applyLevels(); if (cachesHidden) applyCacheHide(); }, 50);   // a new site background is hidden too
    });
    // User picked a map in the site's own switcher → give way to it.
    map.on('baselayerchange', e => {
      try {
        if (!state.base || ours.has(e.layer)) return;
        show(state.base, false);
        if (LITE) return;                 // on a cache page: just give way, never change the saved choice
        state.base = null;
        save(STORE_STATE, state);
        if (ctl._box.classList.contains('open')) render();
      } catch (e2) { console.error('[gcct]', e2); }
    });

    const customs = () => load(STORE_LAYERS, []);
    const allDefs = () => PRESETS.concat(customs());
    const findDef = id => allDefs().find(d => d.id === id);
    // Maps that no longer exist (built-in maps taken out of the script) are dropped from the saved state.
    state.removed = state.removed.filter(id => findDef(id));
    if (!Array.isArray(state.removedSite)) state.removedSite = [];   // geocaching.com's own maps taken off the list
    if (!state.order || typeof state.order !== 'object') state.order = {};  // your order of the lists: { site, base, overlay }
    // Sort a list by the saved order; items not in it keep their place after the ordered ones.
    function byOrder(list, key, group) {
      const ord = (state.order || {})[group] || [];
      return list.map((x, i) => [x, i]).sort((a, b) => {
        const ia = ord.indexOf(key(a[0])), ib = ord.indexOf(key(b[0]));
        return (ia < 0 ? 1e6 + a[1] : ia) - (ib < 0 ? 1e6 + b[1] : ib);
      }).map(x => x[0]);
    }
    state.overlays = state.overlays.filter(id => findDef(id));
    if (state.base && !findDef(state.base)) state.base = null;
    const isCustom = id => customs().some(d => d.id === id);

    // Tile layer that also understands {q} (quadkey), {-y} (also on Leaflet 0.7, which lacks it)
    // and WMTS {TileMatrix}/{TileRow}/{TileCol}.
    // Close the hairline gaps between tiles at fractional zoom levels: make every tile 1 px larger than
    // the size Leaflet gives it (256 px normally, larger when zoomed past the map's own tiles), so
    // neighbours overlap instead of leaving a seam.
    // Tile seams: our tiles are drawn 1 px larger than the size Leaflet gives them (256 px normally,
    // larger when zoomed past a map's own tiles), so neighbours overlap and no gap can open at display
    // scaling such as 110 %/125 % or during zoom animations. Our tiles use normal blending (see the CSS
    // below): with Leaflet 1.9's plus-lighter blending the overlap would add up to bright lines.
    const withNoGap = Base => (Base && Base.prototype._initTile && Base.prototype.getTileSize) ? Base.extend({
      _initTile(tile) {
        Base.prototype._initTile.call(this, tile);
        const size = this.getTileSize();
        if (size && isFinite(size.x)) { tile.style.width = size.x + 1 + 'px'; tile.style.height = size.y + 1 + 'px'; }
      },
    }) : Base;                                   // Leaflet 0.7: leave as it is
    const WmsLayer = withNoGap(L.TileLayer.WMS);
    const GcctLayer = L.TileLayer.extend({
      initialize(url, opts) {
        L.TileLayer.prototype.initialize.call(this, url.replace(/\{TileRow\}/gi, '{y}').replace(/\{TileCol\}/gi, '{x}'), opts);
      },
      getTileUrl(c) {
        const tpl = this._url;
        if (!/\{q\}|\{TileMatrix\}|\{-y\}/i.test(tpl)) return L.TileLayer.prototype.getTileUrl.call(this, c);
        const z = this._getZoomForUrl(), ids = this.options.matrixIds || {};
        this._url = tpl.replace(/\{q\}/g, quadkey(c.x, c.y, z)).replace(/\{TileMatrix\}/gi, ids[z] ?? z)
          .replace(/\{-y\}/g, 2 ** z - 1 - c.y);
        try { return L.TileLayer.prototype.getTileUrl.call(this, c); } finally { this._url = tpl; }
      },
    });
    const GcctTiles = withNoGap(GcctLayer);

    // On cache pages our layers must not raise the map's zoom limit: the site fits its small map to
    // the highest zoom allowed, so a higher limit would zoom it in too far.
    let liteMaxZoom = 22;
    function makeLayer(def, preview) {
      const o = {
        zIndex: 1,
        className: 'gcct-tiles',
        minZoom: Number(def.minZoom) || 0,
        maxZoom: LITE ? liteMaxZoom : 22,
        opacity: preview || def.type === 'base' ? 1 : state.overlayOpacity * (def.opacity ?? 1),
        attribution: def.attribution || '',
      };
      const layer = def.kind === 'wms'
        ? (WmsLayer ? (u, x) => new WmsLayer(u, x) : L.tileLayer.wms)(def.url, Object.assign(o, {
          layers: def.layers || '', styles: def.styles || '', format: def.format || 'image/png',
          transparent: def.transparent !== false, version: def.version || '1.3.0',
        }))
        : new GcctTiles(def.url, Object.assign(o, {
          subdomains: def.subdomains || 'abc',
          maxNativeZoom: Number(def.maxNativeZoom) || 18,
          tms: !!def.tms,
          matrixIds: def.matrixIds || null,
        }));
      if (def.blend) {
        // e.g. hillshade: multiply onto the map below instead of greying it out
        const apply = () => { const c = layer.getContainer && layer.getContainer(); if (c) c.style.mixBlendMode = def.blend; };
        layer.on('add', apply).on('loading', apply).on('load', apply);
      }
      if (def.type === 'base' && !preview) {
        const dim = () => setDim(layer, state.dimBase);
        layer.on('add', dim).on('loading', dim).on('load', dim);
      }
      ours.add(layer);
      role.set(layer, preview ? 'preview' : def.type === 'base' ? 'base' : 'overlay');
      return layer;
    }

    function validate(d) {
      if (!/^https?:\/\//i.test(d.url || '')) return T('URL must start with http:// or https://');
      if (d.kind === 'wms') return d.layers ? '' : T('A WMS layer needs at least one layer name.');
      const left = d.url.match(/\{(?!(?:z|x|-?y|s|r|q|TileMatrix|TileRow|TileCol)\})[^}]*\}/i);
      if (left) return T('Unknown placeholder {p} in the URL.', { p: left[0] });
      if (d.kind === 'wmts') {
        return /\{TileMatrix\}/i.test(d.url) && /\{TileRow\}|\{-?y\}/i.test(d.url) && /\{TileCol\}|\{x\}/i.test(d.url)
          ? '' : T('A WMTS template needs {TileMatrix}, {TileRow} and {TileCol}.');
      }
      if (/\{q\}/.test(d.url)) return '';
      return /\{z\}/.test(d.url) && /\{x\}/.test(d.url) && /\{-?y\}/.test(d.url) ? '' : T('A tile URL needs {z}, {x} and {y} (or {-y}, or {q}).');
    }

    function show(id, on) {
      const def = findDef(id);
      if (on && def) {
        if (!live[id]) live[id] = makeLayer(def);
        live[id].addTo(map);
      } else if (live[id]) {
        map.removeLayer(live[id]);
      }
    }
    // Background slider: dims the selected background – ours, or the site's own map when that is selected.
    // Overlay slider: opacity of every selected overlay (times the layer's own default, e.g. hillshade 60 %).
    function applyLevels() {
      try {
        const site = [];
        map.eachLayer(l => { if (isTile(l) && !ours.has(l)) site.push(l); });
        const siteBg = siteBases(site), ourBase = state.base && live[state.base] && map.hasLayer(live[state.base]) ? live[state.base] : null;
        siteBg.forEach(l => { setDim(l, ourBase ? 1 : state.dimBase); setHidden(l, !!ourBase); });
        map.eachLayer(l => { if (l._glMap) setHidden(l, !!ourBase); });
        if (ourBase) setDim(ourBase, state.dimBase);
        state.overlays.forEach(id => { const d = findDef(id); if (live[id] && d) live[id].setOpacity(state.overlayOpacity * (d.opacity ?? 1)); });
      } catch (e) { console.error('[gcct] levels failed', e); }
    }
    function setBase(id) {
      if (state.base) show(state.base, false);
      state.base = id;
      if (id) show(id, true);
      arrange();
      applyLevels();
      save(STORE_STATE, state);
    }
    function toggleOverlay(id, on) {
      state.overlays = state.overlays.filter(x => x !== id);
      if (on) state.overlays.push(id);
      show(id, on);
      arrange();
      applyLevels();
      save(STORE_STATE, state);
    }
    function forget(id) {
      if (live[id]) { map.removeLayer(live[id]); ours.delete(live[id]); }
      delete live[id];
      if (state.base === id) state.base = null;
      state.overlays = state.overlays.filter(x => x !== id);
    }
    function saveDef(def) {
      const list = customs(), i = list.findIndex(x => x.id === def.id);
      if (i >= 0) list[i] = def; else list.push(def);
      save(STORE_LAYERS, list);
      forget(def.id);
      if (def.type === 'base') setBase(def.id); else toggleOverlay(def.id, true);
    }

    const bgCss = document.createElement('style');
    // Our tiles overlap by 1 px (withNoGap above) and are drawn with normal blending, which covers any
    // hairline gap. Leaflet's own plus-lighter blending is turned off for them, as it would add the
    // overlapping strips up to bright lines. Isolation keeps each layer's drawing separate.
    bgCss.textContent = '.gcct-tiles{isolation:isolate}'
      + '.leaflet-container .gcct-tiles img.leaflet-tile{mix-blend-mode:normal!important}';
    document.head.appendChild(bgCss);

    if (LITE) {
      // Read-only: show the background map and overlays chosen on the big map, nothing else.
      // Keep the site's own extent: same zoom limit as its map, and the view it had before.
      const mz = map.getMaxZoom();
      liteMaxZoom = isFinite(mz) && mz > 0 ? mz : 18;
      let view = null;
      try { view = map._loaded ? { c: map.getCenter(), z: map.getZoom() } : null; } catch (e) { view = null; }
      if (state.base && findDef(state.base)) show(state.base, true);
      state.overlays.filter(id => findDef(id)).forEach(id => show(id, true));
      arrange();
      applyLevels();
      if (view && (map.getZoom() !== view.z || !map.getCenter().equals(view.c))) map.setView(view.c, view.z, { animate: false });
      return;
    }

    // --- Styles -------------------------------------------------------------
    const css = document.createElement('style');
    css.textContent = UI_TOKENS + `
      /* Shared: readable system font, high-contrast text, and resets so geocaching.com's own CSS
         can't shrink or restyle our controls. */
      .gcct,.gcct-dlg{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;color:var(--ink)}
      .gcct *,.gcct-dlg *{box-sizing:border-box;letter-spacing:normal;text-transform:none;font-family:inherit;float:none;text-shadow:none}
      .gcct input[type=radio],.gcct input[type=checkbox],.gcct input[type=range],.gcct-dlg input[type=checkbox],.gcct-dlg input[type=radio]{accent-color:var(--acc)}

      /* Buttons – the same everywhere */
      .gcct button:not(.act),.gcct-dlg button{height:auto;min-height:34px;margin:0;font-size:13.5px;font-weight:500;line-height:1.3;padding:6px 13px;
        border:1px solid var(--line2);border-radius:var(--rc);background:#fff;color:var(--ink);cursor:pointer;white-space:nowrap;
        box-shadow:0 1px 0 rgba(16,24,40,.04);transition:background .12s,border-color .12s,box-shadow .12s}
      .gcct button:not(.act):hover,.gcct-dlg button:hover{background:var(--soft);border-color:#aab3bd}
      .gcct button:not(.act):focus-visible,.gcct-dlg button:focus-visible{outline:0;box-shadow:var(--ring);border-color:var(--acc)}
      .gcct button.primary,.gcct-dlg button.primary{background:var(--brand);border-color:var(--brand);color:#fff;font-weight:600}
      .gcct button.primary:hover,.gcct-dlg button.primary:hover{background:var(--brand-h);border-color:var(--brand-h)}
      .gcct-dlg button.danger{background:var(--danger);border-color:var(--danger);color:#fff;font-weight:600}
      .gcct-dlg button.danger:hover{background:#a51f25;border-color:#a51f25}
      .gcct-dlg button:disabled,.gcct-dlg button:disabled:hover{opacity:.45;cursor:default;background:#fff;border-color:var(--line2)}
      .gcct-dlg button.primary:disabled{background:var(--brand);border-color:var(--brand)}
      .gcct .x,.gcct-dlg .x{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex:none;cursor:pointer;
        font-size:15px;line-height:1;color:var(--muted);border-radius:var(--rc)}
      .gcct .x:hover,.gcct-dlg .x:hover{background:var(--hover);color:var(--ink)}

      /* Text fields – the same everywhere */
      .gcct .quick input,.gcct-dlg input:not([type=checkbox]):not([type=file]):not([type=radio]):not([type=range]),.gcct-dlg select,.gcct-dlg textarea,.gcct label.opt select{
        display:block;width:100%;height:auto;margin:0;font-size:14px;line-height:1.4;padding:7px 10px;
        border:1px solid var(--line2);border-radius:var(--rc);background:#fff;color:var(--ink);box-shadow:none;transition:border-color .12s,box-shadow .12s}
      .gcct .quick input:focus,.gcct-dlg input:focus,.gcct-dlg select:focus,.gcct-dlg textarea:focus,.gcct label.opt select:focus{outline:0;border-color:var(--acc);box-shadow:var(--ring)}
      .gcct .quick input::placeholder,.gcct-dlg input::placeholder{color:#8b949e}

      /* Layer panel */
      .gcct{position:relative;background:transparent;font-size:14px;line-height:1.45;border:0}
      .gcct-btn{display:flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:var(--r);color:var(--tb-ink,#007d46);cursor:pointer;text-decoration:none;transition:background .15s,color .15s}
      .gcct-btn:hover{background:var(--soft);color:var(--tb-ink-h,#005e35)}
      .gcct-btn:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
      .gcct-btn svg{display:block}
      .gcct-panel{display:none;position:absolute;top:0;right:calc(100% + 10px);z-index:1000;padding:0;max-height:75vh;overflow:auto;width:340px;
        background:#fff;border-radius:var(--r);box-shadow:var(--shadow);cursor:auto;overscroll-behavior:contain}
      .gcct-panel.flip{right:auto;left:calc(100% + 10px)}
      .gcct.open .gcct-panel{display:block;animation:gcct-in .14s ease-out}
      .gcct.open .gcct-btn{background:color-mix(in srgb,var(--tb-ink,#007d46) 12%,#fff);color:var(--tb-ink,#007d46)}
      .gcct .phd{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;padding:10px 10px 10px 16px;background:#fff;border-bottom:1px solid var(--line)}
      .gcct .phd b{flex:1;font-size:15.5px;font-weight:650}
      .gcct .pbd{padding:12px 10px 14px}
      .gcct .quick{display:flex;gap:6px;margin:0 6px 4px}
      .gcct .quick input{flex:1;min-width:0;font-size:13.5px}
      .gcct .tabs{display:flex;gap:3px;margin:12px 4px 6px;padding:3px;border-radius:var(--rc);background:var(--soft)}
      .gcct .tabs button.tab{flex:1 1 auto;min-width:0;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:32px;padding:4px 5px;border:0;border-radius:6px;
        background:transparent;box-shadow:none;color:var(--muted);font-size:12.5px;font-weight:600;white-space:nowrap}
      .gcct .tabs button.tab:hover{background:rgba(255,255,255,.6);color:var(--ink)}
      .gcct .tabs button.tab.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(16,24,40,.12)}
      .gcct .tabs .dot{width:6px;height:6px;border-radius:50%;background:var(--acc);flex:none}
      .gcct .tabs .cnt{font-style:normal;font-size:11px;line-height:16px;min-width:16px;padding:0 4px;border-radius:999px;background:var(--acc);color:#fff;text-align:center}
      .gcct .tabpane[hidden],.gcct [hidden]{display:none!important}
      .gcct .row{padding-left:2px}
      .gcct .grip{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:28px;margin-right:-4px;color:var(--muted);
        opacity:.3;cursor:grab;touch-action:none;border-radius:4px}
      .gcct .row:hover .grip,.gcct .grip:focus-visible{opacity:1}
      .gcct .grip:focus-visible{outline:2px solid var(--acc)}
      .gcct .sortable.sorting{cursor:grabbing}
      .gcct .sortable.sorting .row{transition:none}
      .gcct .row.dragging{background:#fff;box-shadow:0 4px 14px rgba(16,24,40,.18);position:relative;z-index:1;cursor:grabbing}
      .gcct .row.dragging .grip{opacity:1;cursor:grabbing}
      .gcct p.note{margin:8px 6px 0;font-size:12px;color:var(--muted)}
      .gcct .tabpane{min-height:120px}
      .gcct .grp{display:flex;align-items:center;gap:10px;margin:12px 6px 6px}
      .gcct .grp h4{flex:1;margin:0}
      .gcct .grp input[type=range]{width:104px;flex:none;margin:0}
      .gcct .grp output{flex:none;min-width:38px;text-align:right;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
      .gcct h4{margin:16px 6px 6px;font-size:11.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
      .gcct label{display:flex;align-items:center;gap:10px;cursor:pointer;min-width:0;margin:0;font-size:14px;font-weight:400;color:var(--ink)}
      .gcct label span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .gcct .row{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:36px;padding:3px 4px 3px 8px;border-radius:var(--rc);transition:background .12s}
      .gcct .row > label{flex:1;align-self:stretch}
      .gcct .row:hover{background:var(--soft)}
      .gcct .row:has(input:checked){background:var(--acc-bg)}
      .gcct .row:has(input:checked) label > span{font-weight:600}
      .gcct .row .tools{display:flex;align-items:center;gap:2px;flex:none}
      @media (hover:hover){.gcct .row .tools{opacity:0;transition:opacity .12s}.gcct .row:hover .tools,.gcct .row:focus-within .tools{opacity:1}}
      .gcct input[type=radio],.gcct input[type=checkbox]{margin:0;width:16px;height:16px;flex:none}
      .gcct .act{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;margin:0;padding:0;line-height:1;border:0;
        background:none;cursor:pointer;font-size:14px;color:var(--muted);border-radius:6px}
      .gcct .act:hover{background:rgba(31,35,40,.08);color:var(--ink)}
      .gcct .act.del:hover{background:var(--danger-bg);color:var(--danger)}
      .gcct .none{display:block;margin:2px 8px;color:var(--muted);font-size:13px}
      .gcct small.src{font-size:11px;font-weight:500;color:var(--muted);margin-left:6px;padding:1px 6px;border-radius:999px;background:rgba(31,35,40,.06)}
      .gcct .stylesrow{min-height:0}
      .gcct .stylesrow:hover{background:none}
      .gcct button.sitestyles{display:block;margin:4px 0 4px 26px;min-height:30px;padding:4px 10px;font-size:13px}
      .gcct button.restore{display:block;min-height:0;margin:10px 6px 0;background:none!important;border:0!important;padding:0!important;box-shadow:none!important;color:var(--acc)!important;text-decoration:underline;font-size:13px!important}
      .gcct .opts{display:grid;gap:10px;margin:14px 6px 0;padding-top:12px;border-top:1px solid var(--line)}
      .gcct label.opt{font-size:13px;color:var(--muted)}
      .gcct label.opt span{white-space:normal}
      .gcct label.opt.lang{justify-content:space-between}
      .gcct label.opt select{width:auto;font-size:13px;padding:4px 8px}
      .gcct .foot{display:flex;gap:6px;margin:14px 6px 0;flex-wrap:wrap}
      .gcct .foot button:first-child{flex:1}

      /* The one toolbar */
      .gcct-dock{display:flex;flex-direction:column;background:#fff;border-radius:var(--r);box-shadow:var(--shadow-s);clear:both}
      .gcct-dock > .gcct,.gcct-dock > .gcct-bar{margin:0!important;float:none!important;clear:none!important;box-shadow:none!important;border-radius:0}
      .gcct-dock > .gcct .gcct-btn{border-radius:0;border-bottom:1px solid var(--line)}
      .gcct-dock > .gcct-bar{background:transparent}
      .leaflet-left > .gcct-dock,.leaflet-left > .gcct-coord{float:left!important}
      .gcct-dock.cols2 > .gcct-bar{display:grid;grid-template-columns:42px 42px}
      .gcct-dock.cols2 > .gcct-bar a{border-bottom:1px solid var(--line)}
      .gcct-dock.cols2 > .gcct-bar a:nth-child(odd){border-right:1px solid var(--line)}
      .gcct-dock.cols2 > .gcct-bar a.sep{border-top:0}
      .gcct-dock.cols2 > .gcct .gcct-btn{width:100%}
      .gcct-dock.cols2 > .gcct-site{display:flex;flex-wrap:wrap;justify-content:center}
      .leaflet-bottom > .gcct-dock{clear:both}
      .gcct-center{position:absolute;left:0;right:0;display:flex;justify-content:center;pointer-events:none;z-index:1001}
      .gcct-center.leaflet-top{top:0}.gcct-center.leaflet-bottom{bottom:0}
      .gcct-center > .gcct-dock{pointer-events:auto;float:none!important;margin-left:0;margin-right:0}
      .gcct-center.leaflet-top > .gcct-dock{margin-top:10px}.gcct-center.leaflet-bottom > .gcct-dock{margin-bottom:10px}
      .gcct-grip{display:flex;align-items:center;justify-content:center;height:13px;cursor:grab;color:#a3acb5;border-bottom:1px solid var(--line);touch-action:none}
      .gcct-grip:hover{color:var(--acc);background:var(--soft)}
      .gcct-grip svg{transform:rotate(90deg)}
      .gcct-dock.horiz > .gcct-grip{height:auto;width:13px;border-bottom:0;border-right:1px solid var(--line)}
      .gcct-dock.horiz > .gcct-grip svg{transform:none}
      .gcct-dock.dragging{opacity:.85;box-shadow:var(--shadow);cursor:grabbing;transition:none}
      .gcct-dropzone{position:absolute;z-index:999;pointer-events:none;background:rgba(9,105,218,.16);border:2px dashed var(--acc);border-radius:10px;transition:all .12s}
      .gcct-dock.horiz{flex-direction:row;align-items:stretch}
      .gcct-dock.horiz > .gcct-bar{flex-direction:row}
      .gcct-dock.horiz > .gcct-bar a{border-bottom:0;border-right:1px solid var(--line)}
      .gcct-dock.horiz > .gcct-bar a.sep{border-top:0;border-left:6px solid var(--soft)}
      .gcct-dock.horiz > .gcct .gcct-btn{border-radius:0;border-bottom:0;border-right:1px solid var(--line);width:42px;height:42px}
      .gcct-dock.horiz.cols2 > .gcct .gcct-btn{height:84px}
      .gcct-site [data-gcct-hidden],.gcct-site[data-gcct-hidden]{display:none!important}
      .leaflet-container .leaflet-control-zoom{display:none!important}
      .gcct-dock.dupes-off .gcct-site .leaflet-control-zoom,.gcct-dock.dupes-off .gcct-site [class*="findmylocation" i],.gcct-dock.dupes-off .gcct-site .leaflet-control-locate{display:none!important}
      .gcct-dock.horiz > .gcct-site{display:flex;flex-direction:row;align-items:center;gap:4px;padding:0 4px;border-left:1px solid var(--line);border-radius:0 var(--r) var(--r) 0}
      .gcct-dock.horiz > .gcct-site > *{margin:0!important;float:none!important;clear:none!important}
      .gcct-dock.horiz > .gcct-site .leaflet-bar{display:flex;flex-direction:row}
      .gcct-dock.horiz > .gcct-site .leaflet-bar a{border-bottom:0;border-right:1px solid #ccc}
      .gcct-dock.horiz > .gcct-site .leaflet-bar a:last-child{border-right:0}
      .gcct-dock.horiz{align-items:center}
      .gcct-dock.horiz > .gcct-grip{align-self:stretch}
      .gcct-dock.horiz.cols2 > .gcct-bar{display:grid;grid-auto-flow:column;grid-template-rows:42px 42px;grid-template-columns:none}
      .gcct-dock.horiz.cols2 > .gcct-bar a{border-bottom:1px solid var(--line);border-right:1px solid var(--line);border-left:0}
      .gcct-dock.horiz.cols2 > .gcct .gcct-btn{width:42px}
      .gcct-panel.up{top:auto;bottom:0}
      .gcct-dock.no-site > .gcct-bar,.gcct-dock > .gcct-site{border-radius:0 0 var(--r) var(--r);overflow:hidden}
      .gcct-dock.horiz.no-site > .gcct-bar{border-radius:0 var(--r) var(--r) 0}
      .gcct-site{display:flex;flex-direction:column;align-items:center;border-top:6px solid var(--soft);background:#fff}
      .gcct-site > .leaflet-control{margin:0!important;float:none!important;clear:none!important;position:static!important;
        box-shadow:none!important;border:0!important;border-radius:0!important;background:transparent!important}
      .gcct-site > .leaflet-control + .leaflet-control{border-top:1px solid var(--line)!important}
      .gcct-site button,.gcct-site a{box-shadow:none!important;border-color:transparent!important;background:transparent!important;
        border-radius:6px!important;margin:2px 0!important;min-width:38px;min-height:38px}
      .gcct-site button:hover,.gcct-site a:hover{background:var(--soft)!important}
      .gcct-hide-site-switcher .leaflet-control-layers,.gcct-hide-site-switcher .leaflet-control-zoom{display:none!important}

      /* Dialogs: a header you can drag, a scrolling body, and a footer with the buttons */
      .gcct-dlg{position:fixed;top:80px;right:70px;z-index:2147483000;width:min(480px,calc(100vw - 20px));max-height:calc(100vh - 100px);
        display:flex;flex-direction:column;overflow:hidden;background:#fff;border-radius:var(--r);box-shadow:var(--shadow);
        padding:0;font-size:14px;line-height:1.5;cursor:auto;text-align:left;animation:gcct-in .14s ease-out}
      .gcct-dlg.sm{width:min(400px,calc(100vw - 20px))}
      .gcct-dlg .rz{position:absolute;left:14px;right:14px;height:9px;cursor:ns-resize;z-index:5;touch-action:none}
      .gcct-dlg .rz-top{top:-2px}
      .gcct-dlg .rz-bottom{bottom:-2px}
      .gcct-dlg .rz-bottom::after{content:"";position:absolute;left:50%;bottom:4px;width:36px;height:3px;margin-left:-18px;border-radius:2px;background:var(--line);opacity:.9}
      .gcct-dlg .rz:hover::after,.gcct-dlg .rz-bottom:hover::after{background:var(--acc)}
      .gcct-dlg.sized .bd{flex:1 1 auto}
      .gcct-route.sized .rt-list,.gcct-route.sized .rt-route,.gcct-route.sized .rt-tbl{max-height:none}
      .gcct-route.sized .rt-list{flex-grow:3}.gcct-route.sized .rt-route{flex-grow:2}
      .gcct-dlg .hd{flex:none;display:flex;align-items:center;gap:10px;padding:10px 10px 10px 20px;border-bottom:1px solid var(--line);cursor:move;user-select:none}
      .gcct-dlg h3{flex:1;margin:0;font-size:16.5px;font-weight:650;line-height:1.3;color:var(--ink)}
      .gcct-dlg .bd{flex:1 1 auto;min-height:0;overflow:auto;padding:16px 20px 18px;overscroll-behavior:contain}
      .gcct-dlg h4.sec{margin:20px 0 10px;font-size:11.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
      .gcct-dlg h4.sec:first-child{margin-top:0}
      .gcct-dlg p{margin:0 0 10px}
      .gcct-dlg .f{display:block;margin:0 0 14px;cursor:default}
      .gcct-dlg .f .l{display:block;font-size:13px;font-weight:600;margin-bottom:5px;color:var(--ink)}
      .gcct-dlg .f .h{display:block;font-size:12.5px;color:var(--muted);margin-top:5px}
      .gcct-dlg .chk{display:flex;align-items:center;gap:8px;margin:0 0 12px;font-size:14px;cursor:pointer}
      .gcct-dlg .favset{margin:4px 0 14px;padding:10px 12px 2px;border:1px solid var(--line);border-radius:var(--rc)}
      .gcct-dlg .favset > b{display:block;margin:0 0 8px;font-size:13px}
      .gcct-dlg .fmin input{width:70px!important;display:inline-block!important}
      .gcct-dlg .row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
      .gcct-dlg .row3{display:grid;grid-template-columns:1fr 1fr 92px;gap:12px}
      .gcct-dlg .sfx{position:relative;display:block}
      .gcct-dlg .sfx input{padding-right:28px!important}
      .gcct-dlg .sfx i{position:absolute;right:10px;top:50%;transform:translateY(-50%);font-style:normal;color:var(--muted);pointer-events:none}
      .gcct-dlg[data-kind=wms] .t-only,.gcct-dlg:not([data-kind=wms]) .wms-only{display:none}
      .gcct-dlg select[size]{padding:4px}
      .gcct-dlg select[size] option{padding:4px 6px;border-radius:4px}
      .gcct-dlg input[type=checkbox]{width:16px;height:16px;margin:0;flex:none}
      .gcct-dlg input[type=file]{font-size:13.5px}
      .gcct-dlg textarea{font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:12.5px;line-height:1.45}
      .gcct-dlg code{font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:12.5px;background:#eff1f3;padding:1px 5px;border-radius:4px}
      .gcct-dlg .urlrow{display:flex;gap:8px}
      .gcct-dlg .urlrow input{flex:1;min-width:0}
      .gcct-dlg .hint{color:var(--muted);font-size:13.5px;margin:6px 0 10px}
      .gcct-dlg ul.hint{padding-left:20px;margin-top:-4px}
      .gcct-dlg ul.hint li{margin:2px 0}
      .gcct-dlg .caps{margin:8px 0 12px;display:grid;gap:8px}
      .gcct-dlg .caps:empty{display:none}
      .gcct-dlg details.more{margin:8px 0 0;border-top:1px solid var(--line);padding-top:12px}
      .gcct-dlg details.more summary{cursor:pointer;font-weight:600;font-size:14px;margin-bottom:12px;color:var(--acc)}
      .gcct-dlg .result{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;margin:2px 0 0;padding:9px 8px 10px 14px;border-radius:var(--rc);background:var(--acc-bg)}
      .gcct-dlg .result .k{flex-basis:100%;font-size:11.5px;font-weight:700;color:var(--acc);text-transform:uppercase;letter-spacing:.06em}
      .gcct-dlg .result code{flex:1;background:none;padding:0;font-size:14px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .gcct-dlg .result.empty code{color:var(--muted)}
      .gcct-dlg button.ic{display:inline-flex;align-items:center;justify-content:center;min-height:32px;width:34px;padding:0;background:rgba(255,255,255,.7)}
      .gcct-dlg .status{margin:14px 0 0;padding:9px 12px;border-radius:var(--rc);font-size:13.5px;background:var(--soft);color:var(--ink)}
      .gcct-dlg .status:empty{display:none}
      .gcct-dlg .status.err{background:var(--danger-bg);color:#a40e26}
      .gcct-dlg .status.ok{background:#dafbe1;color:#116329}
      .gcct-dlg .btns{display:flex;gap:8px;align-items:center;margin:18px -20px -18px;padding:12px 20px;border-top:1px solid var(--line);background:var(--soft)}
      .gcct-dlg .bd > .btns:last-child{position:sticky;bottom:-18px;z-index:2}   /* the buttons stay in view; the rest scrolls */
      .gcct-dlg .btns .sp{flex:1}
      .gcct-dlg a{color:var(--acc)}`;
    document.head.appendChild(css);

    // --- Layer panel ---------------------------------------------------------
    const Ctl = L.Control.extend({
      options: { position: 'topright' },
      onAdd() {
        const box = L.DomUtil.create('div', 'gcct leaflet-control');
        L.DomEvent.disableClickPropagation(box);
        L.DomEvent.disableScrollPropagation(box);
        box.addEventListener('keydown', e => e.stopPropagation());
        box.innerHTML = `<a class="gcct-btn" href="#" role="button" title="${T('Map layers')}" aria-label="${T('Map layers')}">${icon('layers')}</a><div class="gcct-panel"></div>`;
        box.querySelector('.gcct-btn').onclick = e => {
          e.preventDefault();
          if (box.classList.contains('open')) { box.classList.remove('open'); return; }
          box.classList.add('open');
          render();
          // Open in the same place as the dialogs: beside the toolbar, at the top of the map.
          const p = box.querySelector('.gcct-panel');
          p.dataset.posKey = 'layers';
          const pos = besideToolbar(p.offsetWidth || 340, p.offsetHeight || 500);
          // Where you last dragged it (kept inside the window), if you have.
          const sv = load('gcct.dlgPos', {}).layers;
          if (sv && isFinite(sv.left) && isFinite(sv.top)) {
            const vw = document.documentElement.clientWidth;
            pos.left = Math.max(0, Math.min(vw - 120, sv.left)); pos.top = Math.max(0, Math.min(window.innerHeight - 60, sv.top));
            pos.maxHeight = `calc(100vh - ${pos.top + 10}px)`;
          }
          Object.assign(p.style, { position: 'fixed', left: pos.left + 'px', right: 'auto', maxHeight: pos.maxHeight,
            top: pos.top == null ? 'auto' : pos.top + 'px', bottom: pos.top == null ? pos.bottom + 'px' : 'auto' });
          // A moved toolbar (centred at the top or bottom) makes "fixed" relative to the toolbar instead of the
          // window: measure where the panel ended up and correct for that.
          // (Measured with a probe at 0,0 – the panel itself is mid-animation and would be a few px off.)
          const probe = document.createElement('div');
          probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden';
          p.parentNode.appendChild(probe);
          const o = probe.getBoundingClientRect(); probe.remove();
          if (Math.abs(o.left) > 0.5) p.style.left = (pos.left - o.left) + 'px';
          if (pos.top != null) { if (Math.abs(o.top) > 0.5) p.style.top = (pos.top - o.top) + 'px'; }
          else { const r = p.getBoundingClientRect(), dy = (window.innerHeight - r.bottom) - pos.bottom; if (Math.abs(dy) > 1) p.style.bottom = (pos.bottom - dy) + 'px'; }
        };
        this._box = box;
        return box;
      },
    });
    const ctl = new Ctl().addTo(map);
    // While the panel is open, lift the toolbar's control corner above the other corners: Leaflet gives
    // all corners the same z-index, so the bottom corner (coordinate readout, credits) would cover the panel.
    new MutationObserver(() => {
      const corner = ctl._box.closest('.leaflet-top, .leaflet-bottom');
      if (corner) corner.style.zIndex = ctl._box.classList.contains('open') ? '1001' : '';
    }).observe(ctl._box, { attributes: true, attributeFilter: ['class'] });

    let panelTab = ['site', 'base', 'overlay'].includes(load('gcct.tab', '')) ? load('gcct.tab', '') : (state.base ? 'base' : 'site');
    function render() {
      const panel = ctl._box.querySelector('.gcct-panel');
      const defs = allDefs().filter(d => !state.removed.includes(d.id));
      const siteAll = siteEntries(), siteBases = siteAll.filter(o => !o.overlay), siteOverlays = siteAll.filter(o => o.overlay);
      // geocaching.com's own maps can be taken off the list too, keyed by their name.
      const siteKey = o => 'site:' + plainName(o.name);
      const siteShown = o => !state.removedSite.includes(siteKey(o));
      const siteRm = (key, name) => `<span class="tools"><button class="act del" data-rmsite="${esc(key)}" data-name="${esc(name)}" title="${T('Remove this map from the list')}">${icon('x', 16)}</button></span>`;
      const removedCount = state.removed.length + state.removedSite.length;
      const acts = d => isCustom(d.id)
        ? `<button class="act" data-edit="${d.id}" title="${T('Edit this layer')}">${icon('pencil', 16)}</button><button class="act del" data-del="${d.id}" title="${T('Delete this layer')}">${icon('x', 16)}</button>`
        : `<button class="act" data-dup="${d.id}" title="${T('Make an editable copy')}">${icon('duplicate', 16)}</button><button class="act del" data-rm="${d.id}" title="${T('Remove this map from the list')}">${icon('x', 16)}</button>`;
      const grip = `<span class="grip" tabindex="0" role="button" title="${T('Drag to change the order (or use ↑ ↓)')}">${icon('grip', 14)}</span>`;
      const row = (d, input) => `
        <div class="row" data-key="${esc(d.id)}">${grip}
          <label title="${esc(presetName(d))}\n${esc(d.url)}">${input}<span>${esc(presetName(d))}</span></label>
          <span class="tools">${acts(d)}</span>
        </div>`;

      const pctOf = v => Math.round(v * 100) + ' %';
      // The background dimming applies to whichever background is selected, so it is on both background tabs.
      const dimRow = `<div class="grp"><h4>${T('Dimming')}</h4><input type="range" min="${MIN_DIM}" max="1" step="0.05" value="${state.dimBase}" data-grp="base"
          title="${T('Dim the selected background map (drag left to fade it towards white)')}"><output data-out="base">${pctOf(state.dimBase)}</output></div>`;
      panel.innerHTML = `
        <div class="phd"><b>${T('Map layers')}</b><span class="x" title="${T('Close')}">${icon('x', 18)}</span></div>
        <div class="pbd">
        <div class="quick"><input placeholder="${T('Paste a map address to add it…')}"><button title="${T('Add a map layer from this address')}">${T('Add')}</button></div>
        <div class="tabs" role="tablist">
          <button class="tab" data-tab="site" role="tab" title="${T('geocaching.com’s own maps')}">${T('Geocaching')}${!state.base ? '<i class="dot"></i>' : ''}</button>
          <button class="tab" data-tab="base" role="tab" title="${T('Background maps from this script and your own')}">${T('Background maps')}${state.base ? '<i class="dot"></i>' : ''}</button>
          <button class="tab" data-tab="overlay" role="tab" title="${T('Overlays from this script and your own')}">${T('Overlays')}${state.overlays.length ? `<i class="cnt">${state.overlays.length}</i>` : ''}</button>
        </div>
        <section class="tabpane" data-pane="site">
          ${dimRow}
          <div class="sortable" data-group="site">
          ${siteBases.length
            ? byOrder(siteBases.map((o, i) => [o, i]), x => siteKey(x[0]), 'site').map(([o, i]) => siteShown(o) ? `<div class="row" data-key="${esc(siteKey(o))}">${grip}<label title="${esc(plainName(o.name))} (geocaching.com)"><input type="radio" name="gcct-base" value="site:${i}"
                ${!state.base && map.hasLayer(o.layer) ? 'checked' : ''}><span>${esc(plainName(o.name))}</span></label>${siteRm(siteKey(o), plainName(o.name))}</div>` : '').join('')
            : (state.removedSite.includes('site:gc') ? '' : `<div class="row"><label><input type="radio" name="gcct-base" value="" ${!state.base ? 'checked' : ''}><span>${T('Geocaching.com map')}</span></label>${siteRm('site:gc', T('Geocaching.com map'))}</div>`)}
          </div>
          ${siteStyleBtn && !state.removedSite.includes('site:styles') ? `<div class="row stylesrow"><button class="sitestyles" data-a="sitestyles" title="${T('Open geocaching.com’s own map style menu')}">${T('Geocaching.com map styles…')}</button>${siteRm('site:styles', T('Geocaching.com map styles…'))}</div>` : ''}
          ${siteOverlays.some(siteShown) ? `<h4>${T('Overlays')}</h4>` : ''}
          <div class="sortable" data-group="siteov">
          ${byOrder(siteOverlays.map((o, i) => [o, i]), x => siteKey(x[0]), 'siteov').map(([o, i]) => siteShown(o) ? `<div class="row" data-key="${esc(siteKey(o))}">${grip}<label title="${esc(plainName(o.name))} (geocaching.com)"><input type="checkbox" data-sov="${i}"
              ${map.hasLayer(o.layer) ? 'checked' : ''}><span>${esc(plainName(o.name))}</span></label>${siteRm(siteKey(o), plainName(o.name))}</div>` : '').join('')}
          </div>
          <i class="none empty-note">${T('All of geocaching.com’s maps are removed from the list.')}</i>
        </section>
        <section class="tabpane" data-pane="base">
          ${dimRow}
          <div class="sortable" data-group="base">
          ${byOrder(defs.filter(d => d.type === 'base'), d => d.id, 'base').map(d =>
            row(d, `<input type="radio" name="gcct-base" value="${d.id}" ${state.base === d.id ? 'checked' : ''}>`)).join('') || `<i class="none">${T('none')}</i>`}
          </div>
        </section>
        <section class="tabpane" data-pane="overlay">
          <div class="grp"><h4>${T('Opacity')}</h4><input type="range" min="${MIN_DIM}" max="1" step="0.05" value="${state.overlayOpacity}" data-grp="overlay"
            title="${T('Opacity of the selected overlays (drag left to make them more transparent)')}"><output data-out="overlay">${pctOf(state.overlayOpacity)}</output></div>
          <div class="sortable" data-group="overlay">
          ${byOrder(defs.filter(d => d.type === 'overlay'), d => d.id, 'overlay').map(d =>
            row(d, `<input type="checkbox" data-ov="${d.id}" ${state.overlays.includes(d.id) ? 'checked' : ''}>`)).join('') || `<i class="none">${T('none')}</i>`}
          </div>
          <p class="note">${T('The overlay at the top of the list is drawn on top.')}</p>
        </section>
        ${removedCount ? `<button class="restore" data-a="restore">${T('Restore removed maps ({n})', { n: removedCount })}</button>` : ''}
        <div class="foot"><button data-a="new" title="${T('Add your own map layer')}">${T('＋ New layer')}</button><button data-a="imp" title="${T('Load layers from a file or text')}">${T('Import')}</button><button data-a="exp" title="${T('Save your layers to move or share them')}">${T('Export')}</button></div>
        </div>`;
      noSubmit(panel);
      dragBy(panel, panel.querySelector('.phd'));          // the layer panel can be moved like a dialog

      panel.querySelector('.x').onclick = () => ctl._box.classList.remove('open');
      const showTab = t => {
        panel.querySelectorAll('.tab').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
        panel.querySelectorAll('.tabpane').forEach(p => { p.hidden = p.dataset.pane !== t; });
      };
      panel.querySelectorAll('.tab').forEach(b => b.onclick = () => { panelTab = b.dataset.tab; save('gcct.tab', panelTab); showTab(panelTab); });
      // Drag a row by its handle to move it; ↑ / ↓ on a focused handle moves it one step.
      const saveOrder = list => {
        state.order[list.dataset.group] = [...list.querySelectorAll(':scope > .row[data-key]')].map(r => r.dataset.key);
        save(STORE_STATE, state);
        if (list.dataset.group === 'overlay') arrange();
      };
      panel.querySelectorAll('.sortable').forEach(list => {
        list.querySelectorAll(':scope > .row > .grip').forEach(h => {
          const rowEl = h.parentElement;
          h.addEventListener('pointerdown', e => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            // Listen on the document: moving the row in the page releases any pointer capture.
            rowEl.classList.add('dragging');
            list.classList.add('sorting');
            const move = ev => {
              const rows = [...list.querySelectorAll(':scope > .row[data-key]')].filter(r => r !== rowEl);
              const after = rows.find(r => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
              if (after) { if (rowEl.nextElementSibling !== after) list.insertBefore(rowEl, after); }
              else if (rows.length && list.lastElementChild !== rowEl) rows[rows.length - 1].after(rowEl);
            };
            const up = () => {
              document.removeEventListener('pointermove', move, true);
              document.removeEventListener('pointerup', up, true);
              document.removeEventListener('pointercancel', up, true);
              rowEl.classList.remove('dragging');
              list.classList.remove('sorting');
              saveOrder(list);
            };
            document.addEventListener('pointermove', move, true);
            document.addEventListener('pointerup', up, true);
            document.addEventListener('pointercancel', up, true);
          });
          h.addEventListener('keydown', e => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            const sib = e.key === 'ArrowUp' ? rowEl.previousElementSibling : rowEl.nextElementSibling;
            if (!sib || !sib.classList.contains('row')) return;
            if (e.key === 'ArrowUp') list.insertBefore(rowEl, sib); else sib.after(rowEl);
            h.focus();
            saveOrder(list);
          });
        });
      });
      const sitePane = panel.querySelector('[data-pane=site]');
      sitePane.querySelector('.empty-note').hidden = !!sitePane.querySelector('.row');
      showTab(panelTab);
      const q = panel.querySelector('.quick input');
      const quick = () => q.value.trim() && openEditor({ url: q.value.trim() });
      panel.querySelector('.quick button').onclick = quick;
      q.onkeydown = e => { if (e.key === 'Enter') quick(); };

      panel.querySelectorAll('input[name=gcct-base]').forEach(r => r.onchange = () => {
        const v = r.value;
        if (v.startsWith('site:')) { setBase(null); switchSiteBase(siteBases[+v.slice(5)].layer); }
        else setBase(v || null);
      });
      panel.querySelectorAll('[data-sov]').forEach(c => c.onchange = () => {
        const l = siteOverlays[+c.dataset.sov].layer;
        if (c.checked) map.addLayer(l); else map.removeLayer(l);
      });
      const ssb = panel.querySelector('[data-a=sitestyles]');
      if (ssb) ssb.onclick = () => { setBase(null); ctl._box.classList.remove('open'); render(); openSiteStyles(); };
      panel.querySelectorAll('[data-ov]').forEach(c => c.onchange = () => toggleOverlay(c.dataset.ov, c.checked));
      panel.querySelectorAll('[data-grp]').forEach(sl => sl.oninput = () => {
        if (sl.dataset.grp === 'base') state.dimBase = Math.max(MIN_DIM, Number(sl.value)); else state.overlayOpacity = Math.max(MIN_DIM, Number(sl.value));
        const v = sl.dataset.grp === 'base' ? state.dimBase : state.overlayOpacity;
        panel.querySelectorAll(`[data-out=${sl.dataset.grp}]`).forEach(o => { o.textContent = pctOf(v); });
        panel.querySelectorAll(`[data-grp=${sl.dataset.grp}]`).forEach(o => { if (o !== sl) o.value = v; });
        applyLevels();
        save(STORE_STATE, state);
      });
      panel.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openEditor(findDef(b.dataset.edit)));
      panel.querySelectorAll('[data-dup]').forEach(b => b.onclick = () => {
        const d = Object.assign({}, findDef(b.dataset.dup));
        delete d.id;
        d.name = presetName(d) + T(' (copy)');
        openEditor(d);
      });
      panel.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
        const id = b.dataset.del, def = findDef(id);
        askConfirm(T('Delete layer'), T('Delete “{name}”?', { name: def ? presetName(def) : id }), T('Delete'), () => {
          forget(id);
          save(STORE_STATE, state);
          save(STORE_LAYERS, customs().filter(d => d.id !== id));
          render();
        });
      });
      panel.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
        const id = b.dataset.rm, def = findDef(id);
        askConfirm(T('Remove map'), T('Remove “{name}” from the list? You can bring it back with “Restore removed maps”.', { name: def ? presetName(def) : id }), T('Remove'), () => {
          forget(id);
          if (!state.removed.includes(id)) state.removed.push(id);
          save(STORE_STATE, state);
          render();
        });
      });
      const rs = panel.querySelector('[data-a=restore]');
      if (rs) rs.onclick = () => { state.removed = []; state.removedSite = []; save(STORE_STATE, state); render(); };
      panel.querySelectorAll('[data-rmsite]').forEach(b => b.onclick = () => {
        const key = b.dataset.rmsite, name = b.dataset.name;
        askConfirm(T('Remove map'), T('Remove “{name}” from the list? You can bring it back with “Restore removed maps”.', { name }), T('Remove'), () => {
          // A geocaching.com overlay that is switched on is switched off, so it can't be left on out of reach.
          siteOverlays.forEach(o => { if (siteKey(o) === key && map.hasLayer(o.layer)) map.removeLayer(o.layer); });
          if (!state.removedSite.includes(key)) state.removedSite.push(key);
          save(STORE_STATE, state);
          render();
        });
      });
      panel.querySelector('[data-a=new]').onclick = () => openEditor({});
      panel.querySelector('[data-a=imp]').onclick = openImport;
      panel.querySelector('[data-a=exp]').onclick = openExport;
    }

    // --- Floating dialogs ----------------------------------------------------
    let dlgEl = null, dlgGuard = null;
    function closeDialog() {
      if (!dlgEl) return;
      const d = dlgEl;
      dlgEl = null;                         // mark as closed by us before removing
      if (dlgGuard) { dlgGuard.disconnect(); dlgGuard = null; }
      if (d._onClose) d._onClose();
      d.remove();
    }
    const dialogParent = () => document.fullscreenElement || document.documentElement;
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && dlgEl) { e.stopPropagation(); closeDialog(); }
    }, true);
    // The site may remove or hide foreign elements (e.g. when re-rendering its sidebar).
    // Keep our open dialog attached and visible until *we* close it.
    function guardDialog(d) {
      const pin = () => {
        if (dlgEl !== d) return;
        if (!d.isConnected) { console.info('[gcct] dialog was removed by the page – restoring it'); dialogParent().appendChild(d); }
        // Only write when needed – writing the same style again would re-trigger the observer.
        [['display', 'flex'], ['visibility', 'visible'], ['opacity', '1']].forEach(([k, v]) => {
          if (d.style.getPropertyValue(k) !== v || d.style.getPropertyPriority(k) !== 'important') d.style.setProperty(k, v, 'important');
        });
      };
      pin();
      dlgGuard = new MutationObserver(pin);
      dlgGuard.observe(document.documentElement, { childList: true, subtree: true });
      dlgGuard.observe(d, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    }
    // Move a fixed box (dialog, layer panel) by dragging its header. Pointer events on the window,
    // before the page's own handlers, so the site can't swallow them; the drag always ends.
    function dragBy(box, handle) {
      handle.style.cursor = 'move';
      handle.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('.x, button, input, select, a')) return;
        e.preventDefault(); e.stopPropagation();
        const r = box.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
        const mv = ev => {
          if (ev.buttons === 0) return up();
          const vw = document.documentElement.clientWidth;
          box.style.left = Math.max(0, Math.min(vw - 80, ev.clientX - ox)) + 'px';
          box.style.top = Math.max(0, Math.min(window.innerHeight - 50, ev.clientY - oy)) + 'px';
          box.style.right = 'auto'; box.style.bottom = 'auto';     // (from a bottom-anchored start too)
          box.style.maxHeight = `calc(100vh - ${parseInt(box.style.top, 10) + 10}px)`;
          box.dataset.moved = '1';
        };
        const up = () => {
          window.removeEventListener('pointermove', mv, true);
          ['pointerup', 'pointercancel', 'blur'].forEach(ev => window.removeEventListener(ev, up, true));
          if (box.dataset.posKey && box.dataset.moved) savePos(box);
        };
        window.addEventListener('pointermove', mv, true);
        ['pointerup', 'pointercancel', 'blur'].forEach(ev => window.addEventListener(ev, up, true));
      });
    }
    // Dialogs you have dragged (search, settings) open where you left them, also in a later session.
    const POS_KEY = 'gcct.dlgPos';
    function savePos(box) {
      const r = box.getBoundingClientRect(), all = load(POS_KEY, {});
      const cs = getComputedStyle(box);   // the left/top that put it here: the margin is outside the box
      all[box.dataset.posKey] = { left: Math.round(r.left - (parseFloat(cs.marginLeft) || 0)), top: Math.round(r.top - (parseFloat(cs.marginTop) || 0)) };
      save(POS_KEY, all);
    }
    function restorePos(d) {
      const p = d.dataset.posKey && load(POS_KEY, {})[d.dataset.posKey];
      if (!p || !isFinite(p.left) || !isFinite(p.top)) return false;
      const vw = document.documentElement.clientWidth, vh = window.innerHeight, w = d.offsetWidth || 300;
      const left = Math.max(0, Math.min(vw - Math.min(w, 120), p.left)), top = Math.max(0, Math.min(vh - 60, p.top));
      Object.assign(d.style, { left: left + 'px', top: top + 'px', right: 'auto', bottom: 'auto', maxHeight: `calc(100vh - ${top + 10}px)` });
      d.dataset.moved = '1';
      return true;
    }
    // Drag the top or bottom edge of a dialog to make it taller or shorter, upwards or downwards.
    function resizeBy(box) {
      ['top', 'bottom'].forEach(edge => {
        const h = document.createElement('div');
        h.className = 'rz rz-' + edge;
        h.title = T('Drag to resize');
        box.appendChild(h);
        h.addEventListener('pointerdown', e => {
          if (e.button !== 0) return;
          e.preventDefault(); e.stopPropagation();
          const r = box.getBoundingClientRect(), y0 = e.clientY, vh = window.innerHeight, MIN = 160;
          // From here on the dialog has a fixed top and height (also when it started anchored at the bottom).
          Object.assign(box.style, { top: r.top + 'px', bottom: 'auto', height: r.height + 'px', maxHeight: 'none' });
          box.dataset.moved = '1';
          box.classList.add('sized');
          const mv = ev => {
            if (ev.buttons === 0) return up();
            const dy = ev.clientY - y0;
            if (edge === 'bottom') box.style.height = Math.max(MIN, Math.min(vh - r.top - 4, r.height + dy)) + 'px';
            else {
              const top = Math.max(4, Math.min(r.bottom - MIN, r.top + dy));
              box.style.top = top + 'px';
              box.style.height = (r.bottom - top) + 'px';
            }
          };
          const up = () => {
            window.removeEventListener('pointermove', mv, true);
            ['pointerup', 'pointercancel', 'blur'].forEach(ev => window.removeEventListener(ev, up, true));
          };
          window.addEventListener('pointermove', mv, true);
          ['pointerup', 'pointercancel', 'blur'].forEach(ev => window.addEventListener(ev, up, true));
        });
      });
    }
    function openDialog(title, html, opts = {}) {
      closeDialog();
      // Custom element name: no site CSS selector targets it.
      const d = document.createElement('gcct-dialog');
      d.className = 'gcct-dlg' + (opts.small ? ' sm' : '') + (opts.cls ? ' ' + opts.cls : '');
      if (opts.key) d.dataset.posKey = opts.key;
      d.innerHTML = `<div class="hd" title="${T('Drag to move')}"><h3>${esc(title)}</h3><span class="x" title="${T('Close (Esc)')}">${icon('x', 18)}</span></div><div class="bd">${html}</div>`;
      noSubmit(d);
      L.DomEvent.disableClickPropagation(d);
      L.DomEvent.disableScrollPropagation(d);
      d.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') closeDialog(); });
      d.addEventListener('contextmenu', e => e.stopPropagation());
      d.querySelector('.x').onclick = closeDialog;
      // Drag the dialog by its header – anywhere in the window.
      dragBy(d, d.querySelector('.hd'));
      resizeBy(d);
      // Attach to the page (not the map) so the site's sidebar can't cover it.
      // In fullscreen only the fullscreen element is visible, so attach there instead.
      dialogParent().appendChild(d);
      dlgEl = d;
      placeDialog(d);
      guardDialog(d);
      return d;
    }
    // A yes/no question in the same style as the other dialogs (instead of the browser's confirm box).
    function askConfirm(title, msg, okText, onOk) {
      const d = openDialog(title, `<p>${esc(msg)}</p>
        <div class="btns"><span class="sp"></span><button data-a="cancel">${T('Cancel')}</button><button class="danger" data-a="ok">${esc(okText)}</button></div>`, { small: true });
      d.querySelector('[data-a=cancel]').onclick = closeDialog;
      d.querySelector('[data-a=ok]').onclick = () => { closeDialog(); onOk(); };
      placeDialog(d);
      setTimeout(() => d.querySelector('[data-a=ok]').focus(), 0);
    }
    // Put the dialog just left of the layer panel (or the map's right edge), inside the window.
    // Dialogs open beside the toolbar, never on top of it: to its left when it is on the right, to its
    // right when it is on the left, below it at the top and above it at the bottom – inside the window.
    function placeDialog(d) {
      if (d.dataset.posKey && restorePos(d)) return;
      const p = besideToolbar(d.offsetWidth || 440, d.offsetHeight || 300);
      d.style.left = p.left + 'px';
      d.style.right = 'auto';
      d.style.top = p.top == null ? 'auto' : p.top + 'px';
      d.style.bottom = p.top == null ? p.bottom + 'px' : 'auto';
      d.style.maxHeight = p.maxHeight;
    }
    // A side panel: at the map's left or right edge, never in the middle – beside the toolbar when it is
    // on a side, otherwise at the right edge (left if the right edge is taken), as tall as the controls allow.
    function placeSide(d) {
      const mr0 = map.getContainer().getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight, gap = 8;
      // The part of the map you see: right of the site's side panel (it lies over the map) and inside the window.
      let panel = 0;
      try { panel = leftPanelOffset(); } catch (e) { panel = 0; }
      const mr = { left: Math.max(0, mr0.left + panel), right: Math.min(vw, mr0.right), top: Math.max(0, mr0.top), bottom: Math.min(vh, mr0.bottom) };
      const w = d.offsetWidth || 380, tbSide = state.tbSide || 'right', want = state.clSide === 'left' ? 'left' : 'right';
      let tb = null;
      try { tb = dock.getBoundingClientRect(); } catch (e) { tb = null; }
      let obs = [];
      try { obs = collectObstacles([dock]); } catch (e) { /* none */ }
      if (tb) obs.push(tb);
      const ce = toolsUi && toolsUi.coordEl;
      if (ce && ce.offsetWidth) obs.push(ce.getBoundingClientRect());
      obs = obs.filter(o => o.width && o.height);
      const top0 = Math.max(10, mr.top + 10), bot0 = Math.min(vh - 10, mr.bottom - 10);
      // The free height in a column: below what sits in its upper half, above what sits in its lower half.
      const column = left => {
        const across = obs.filter(o => o.left < left + w + gap && o.right > left - gap);
        const mid = (top0 + bot0) / 2;
        const top = Math.max(top0, ...across.filter(o => (o.top + o.bottom) / 2 < mid).map(o => o.bottom + gap));
        const bottom = Math.min(bot0, ...across.filter(o => (o.top + o.bottom) / 2 >= mid).map(o => o.top - gap));
        return { left, top, h: bottom - top };
      };
      // At the chosen edge – beside the toolbar when the toolbar is on that edge.
      let x = want === 'left' ? (tbSide === 'left' && tb ? tb.right + 10 : mr.left + 10)
        : (tbSide === 'right' && tb ? tb.left - 10 - w : mr.right - 10 - w);
      x = Math.max(10, Math.min(vw - w - 10, x));
      const best = column(x);
      Object.assign(d.style, { left: best.left + 'px', right: 'auto', top: best.top + 'px', bottom: 'auto', height: Math.max(200, best.h) + 'px', maxHeight: 'none' });
      d.classList.add('sized');
      // Follow the side panel (opened, closed, resized), the toolbar and the window while it is open.
      if (!d._sideTimer) {
        let sig = '';
        const sigNow = () => { const r = map.getContainer().getBoundingClientRect(); let t = ''; try { const q = dock.getBoundingClientRect(); t = [q.left, q.top, q.width, q.height].map(Math.round).join(','); } catch (e) { /* none */ }
          return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), panelOffsetOf(leftPanelEl, r), t, state.clSide, state.tbSide, innerWidth, innerHeight].join('|'); };
        sig = sigNow();
        d._sideTimer = setInterval(() => {
          if (!d.isConnected) { clearInterval(d._sideTimer); return; }
          if (d.dataset.moved) return;                                   // you moved it yourself: leave it
          let now = '';
          try { now = sigNow(); } catch (e) { return; }
          if (now !== sig) { sig = now; placeSide(d); }
        }, 250);
      }
    }
    // The controls on the map (for keeping a zoomed-to route clear of them), and the side panel's width.
    function mapObstacles() {
      let rects = [];
      try { rects = collectObstacles([dock]); } catch (e) { rects = []; }
      try { rects.push(dock.getBoundingClientRect()); } catch (e) { /* none */ }
      const ce = toolsUi && toolsUi.coordEl;
      if (ce && ce.offsetWidth) rects.push(ce.getBoundingClientRect());
      let panel = 0;
      try { panel = leftPanelOffset(); } catch (e) { panel = 0; }
      return { panel, rects };
    }
    let lastFill = null;
    window.gcctDialogTest = () => lastFill;
    // Stretch a placed dialog up and down as far as the window and the controls around it allow.
    function fillHeight(d) {
      const r = d.getBoundingClientRect(), vh = window.innerHeight, gap = 8;
      if (!r.height) return;
      let obs = [];
      try { obs = collectObstacles([dock]); } catch (e) { /* none */ }
      try { obs.push(dock.getBoundingClientRect()); } catch (e) { /* none */ }
      const ce = toolsUi && toolsUi.coordEl;
      if (ce && ce.offsetWidth) obs.push(ce.getBoundingClientRect());
      const across = obs.filter(o => o.width && o.height && o.left < r.right + gap && o.right > r.left - gap);
      const mapTop = map.getContainer().getBoundingClientRect().top;
      const hi = Math.max(Math.min(r.top, Math.max(10, mapTop + 10)), ...across.filter(o => o.bottom <= r.top + 1).map(o => o.bottom + gap));
      const lo = Math.min(vh - 10, ...across.filter(o => o.top >= r.bottom - 1).map(o => o.top - gap));
      // For gcctDialogTest(): what limited the height (element kinds and positions only).
      const desc = o => o.__el ? `${o.__el.tagName.toLowerCase()}.${String(o.__el.className || '').split(/\s+/).slice(0, 2).join('.')}` : 'box';
      lastFill = { vh, rect: [Math.round(r.top), Math.round(r.bottom), Math.round(r.left), Math.round(r.right)], hi: Math.round(hi), lo: Math.round(lo),
        above: across.filter(o => o.bottom <= r.top + 1).map(o => [desc(o), Math.round(o.top), Math.round(o.bottom)]),
        below: across.filter(o => o.top >= r.bottom - 1).map(o => [desc(o), Math.round(o.top), Math.round(o.bottom)]) };
      if (lo - hi <= r.height) return;
      Object.assign(d.style, { top: hi + 'px', bottom: 'auto', height: (lo - hi) + 'px', maxHeight: 'none' });
      d.classList.add('sized');
    }
    // Where a box of w × h goes next to the toolbar (also used for the layer panel).
    function besideToolbar(w, h) {
      const mapR = map.getContainer().getBoundingClientRect();
      const vw = document.documentElement.clientWidth, vh = window.innerHeight;
      let tb = null, side = 'right';
      try { tb = dock.getBoundingClientRect(); side = state.tbSide || 'right'; } catch (e) { tb = ctl._box.getBoundingClientRect(); }
      const clampX = x => Math.max(10, Math.min(x, vw - w - 10));
      let left, top = Math.max(10, Math.min(mapR.top + 10, vh - 200));
      if (side === 'left') left = clampX(tb.right + 10);
      else if (side === 'top') { left = clampX(tb.left + tb.width / 2 - w / 2); top = Math.min(tb.bottom + 10, vh - 200); }
      else if (side === 'bottom') { left = clampX(tb.left + tb.width / 2 - w / 2); top = Math.max(10, Math.max(mapR.top + 10, tb.top - 10 - h)); }
      else left = clampX((tb.width ? tb.left : mapR.right) - 10 - w);
      let bottomLimit = side === 'bottom' ? tb.top - 10 : vh - 10;
      // Keep clear of other controls (the site's buttons, the coordinate readout): move down or up to
      // the nearest free spot; if there is none, sideways. The dialog may then get shorter (it scrolls).
      try {
        const gap = 8, obs = collectObstacles([dock]);
        const ce = toolsUi && toolsUi.coordEl;
        if (ce && ce.offsetWidth) obs.push(ce.getBoundingClientRect());
        const hits = (l, t2, hh) => obs.some(o => o.left < l + w + gap && o.right > l - gap && o.top < t2 + hh + gap && o.bottom > t2 - gap);
        const minH = Math.min(h, 220);
        if (hits(left, top, Math.min(h, bottomLimit - top))) {
          const ys = [top, ...obs.flatMap(o => [o.bottom + gap, o.top - gap - h])].filter(y => y >= 10 && y + minH <= bottomLimit)
            .sort((a, b) => Math.abs(a - top) - Math.abs(b - top));
          const y = ys.find(y => !hits(left, y, Math.min(h, bottomLimit - y)));
          if (y != null) top = y;
          else {
            const xs = obs.flatMap(o => [o.left - gap - w, o.right + gap]).map(clampX).sort((a, b) => Math.abs(a - left) - Math.abs(b - left));
            const x = xs.find(x => !hits(x, top, Math.min(h, bottomLimit - top)) && !(x < tb.right && x + w > tb.left && top < tb.bottom && top + h > tb.top));
            if (x != null) left = x;
          }
        }
      } catch (e) { /* place as computed */ }
      // At the bottom the box hangs from just above the toolbar and grows upwards as its content grows
      // (search results), up to the top of the map – so everything in it stays visible.
      if (side === 'bottom') {
        const ceiling = Math.max(10, mapR.top + 10);
        return { left, top: null, bottom: vh - (tb.top - 10), maxHeight: `${Math.max(150, tb.top - 10 - ceiling)}px` };
      }
      return { left, top, maxHeight: `${Math.max(150, bottomLimit - top)}px` };
    }
    window.addEventListener('resize', () => { if (dlgEl && !dlgEl.dataset.moved) { if (dlgEl.classList.contains('gcct-route')) placeSide(dlgEl); else placeDialog(dlgEl); } });
    const setStatus = (el, msg, cls = '') => { el.textContent = msg; el.className = 'status ' + cls; };

    // --- Layer editor --------------------------------------------------------
    function openEditor(initDef = {}) {
      const editing = initDef.id && isCustom(initDef.id) ? initDef.id : null;
      const extra = { matrixIds: initDef.matrixIds || null };
      const d = openDialog(editing ? T('Edit map layer') : T('Add a map layer'), `
        <form autocomplete="off" onsubmit="return false">
          <h4 class="sec">${T('Map source')}</h4>
          <label class="f"><span class="l">${T('Map address (URL)')}</span>
            <span class="urlrow"><input name="url" placeholder="https://…/{z}/{x}/{y}.png"><button type="button" data-a="detect">${T('Detect')}</button></span></label>
          <p class="hint">${T('Paste almost any map link and press <b>Detect</b>. It understands:')}</p>
          <ul class="hint">
            <li>${T('tile addresses with <code>{z}</code>, <code>{x}</code> and <code>{y}</code>')}</li>
            <li>${T('a single map tile copied from the browser’s developer tools')}</li>
            <li>${T('WMS and WMTS services – the list of layers is fetched for you')}</li>
            <li>${T('ArcGIS addresses ending in <code>/MapServer</code>')}</li>
          </ul>
          <div class="caps"></div>

          <h4 class="sec">${T('How it is shown')}</h4>
          <label class="f"><span class="l">${T('Name in the layer list')}</span><input name="name" placeholder="${T('e.g. Turkart Buskerud')}"></label>
          <div class="row2">
            <label class="f"><span class="l">${T('Show as')}</span>
              <select name="type"><option value="base">${T('Background map')}</option><option value="overlay">${T('Overlay on top')}</option></select></label>
            <label class="f"><span class="l">${T('Service type')}</span>
              <select name="kind"><option value="xyz">${T('Map tiles (XYZ)')}</option><option value="wmts">${T('WMTS tiles')}</option><option value="wms">WMS</option></select></label>
          </div>
          <div class="wms-only">
            <label class="f"><span class="l">${T('WMS layer names')}</span><input name="layers" placeholder="${T('e.g. Ruter')}">
              <span class="h">${T('Separate several names with commas.')}</span></label>
            <label class="chk"><input type="checkbox" name="transparent" checked> ${T('Transparent background')}</label>
          </div>

          <details class="more"><summary>${T('More settings')}</summary>
            <div class="t-only">
              <div class="row2">
                <label class="f"><span class="l">${T('Highest zoom with real tiles')}</span>
                  <input name="maxNativeZoom" type="number" min="0" max="24" placeholder="18">
                  <span class="h">${T('Closer than this, tiles are enlarged.')}</span></label>
                <label class="f"><span class="l">${T('Subdomains for <code>{s}</code>')}</span><input name="subdomains" placeholder="abc"></label>
              </div>
              <label class="chk"><input type="checkbox" name="tms"> ${T('Flip the Y axis (TMS servers)')}</label>
            </div>
            <div class="wms-only">
              <div class="row2">
                <label class="f"><span class="l">${T('Image format')}</span><input name="format" value="image/png"></label>
                <label class="f"><span class="l">${T('WMS version')}</span><select name="version"><option>1.3.0</option><option>1.1.1</option></select></label>
              </div>
              <label class="f"><span class="l">${T('Styles')}</span><input name="styles" placeholder="${T('Leave empty for the default')}"></label>
            </div>
            <div class="row2">
              <label class="f"><span class="l">${T('Show from zoom level')}</span><input name="minZoom" type="number" min="0" max="24" placeholder="0"></label>
              <label class="f"><span class="l">${T('Credit text')}</span><input name="attribution" placeholder="${T('e.g. © Kartverket')}"></label>
            </div>
          </details>
        </form>
        <div class="status"></div>
        <div class="btns">
          <button data-a="preview">${T('Preview on map')}</button><span class="sp"></span>
          <button data-a="cancel">${T('Cancel')}</button><button data-a="save" class="primary">${T('Save layer')}</button>
        </div>`);

      const form = d.querySelector('form'), F = form.elements;
      const capsBox = d.querySelector('.caps'), statusEl = d.querySelector('.status');
      const st = (m, c) => setStatus(statusEl, m, c);
      const pvBtn = d.querySelector('[data-a=preview]');

      function applyFields(o) {
        for (const [k, v] of Object.entries(o)) {
          const el = F[k];
          if (!el || v == null || k === 'id') continue;
          if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
        }
        if ('matrixIds' in o) extra.matrixIds = o.matrixIds || null;
        d.dataset.kind = F.kind.value;
      }
      function read() {
        const f = Object.fromEntries(new FormData(form));
        const def = {
          id: editing || newId(), name: f.name.trim() || T('Untitled layer'), type: f.type, kind: f.kind,
          url: f.url.trim(), attribution: f.attribution.trim(), minZoom: f.minZoom,
        };
        if (f.kind === 'wms') {
          Object.assign(def, { layers: f.layers.trim(), styles: f.styles.trim(), format: f.format.trim() || 'image/png',
            version: f.version, transparent: !!f.transparent });
        } else {
          Object.assign(def, { subdomains: f.subdomains.trim(), maxNativeZoom: f.maxNativeZoom, tms: !!f.tms });
          if (f.kind === 'wmts' && extra.matrixIds) def.matrixIds = extra.matrixIds;
        }
        // keep preset-only extras (e.g. hillshade blending) when copying or editing
        if (initDef.blend) def.blend = initDef.blend;
        if (initDef.opacity != null) def.opacity = initDef.opacity;
        return def;
      }

      // Preview with tile load/error counters
      let pv = null, pvTimer = null;
      function startPreview() {
        stopPreview();
        const def = read(), err = validate(def);
        if (err) return st(err, 'err');
        let ok = 0, bad = 0;
        const upd = () => {
          if (bad && !ok) st(T('Preview: none of the {n} tiles could be loaded. Check the address, layer name and zoom levels.', { n: bad }), 'err');
          else st(T(ok === 1 ? 'Preview: {n} tile loaded' : 'Preview: {n} tiles loaded', { n: ok }) + (bad ? T(', {n} failed (usually just areas without data).', { n: bad }) : '.'), ok ? 'ok' : '');
        };
        pv = makeLayer(def, true).on('tileload', () => { ok++; upd(); }).on('tileerror', () => { bad++; upd(); }).addTo(map);
        arrange();
        st(T('Preview: loading tiles…'));
        pvBtn.textContent = T('Stop preview');
      }
      function stopPreview() {
        if (pv) { map.removeLayer(pv); ours.delete(pv); pv = null; }
        pvBtn.textContent = T('Preview on map');
      }
      d._onClose = stopPreview;
      form.addEventListener('input', () => {
        d.dataset.kind = F.kind.value;
        if (pv) { clearTimeout(pvTimer); pvTimer = setTimeout(startPreview, 600); }
      });
      pvBtn.onclick = () => (pv ? stopPreview() : startPreview());

      // Capabilities browser
      async function loadCaps(type, capsUrl) {
        capsBox.innerHTML = '';
        st(T('Fetching the list of layers…'));
        try {
          const r = await fetch(capsUrl);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          showPicker(type, await r.text(), capsUrl);
        } catch (e) {
          st(T('The server did not let the script read its list of layers directly.'), 'err');
          capsBox.innerHTML = `
            <div class="hint">${T('Open {link} in a new tab, select everything (Ctrl+A), copy it, and paste it here:',
              { link: `<a href="${esc(capsUrl)}" target="_blank" rel="noopener">${T('the layer list')}</a>` })}</div>
            <textarea rows="4" placeholder="${T('Paste the layer list here')}"></textarea><button type="button">${T('Read layer list')}</button>`;
          capsBox.querySelector('button').onclick = () => showPicker(type, capsBox.querySelector('textarea').value, capsUrl);
        }
      }
      function showPicker(type, xml, capsUrl) {
        let items;
        try { items = type === 'wmts' ? parseWMTS(xml) : parseWMS(xml); } catch (e) { return st(T('Could not read the layer list ({e}).', { e: e.message }), 'err'); }
        if (!items.length) {
          return st(type === 'wmts' ? T('This service has no layers in the projection this map uses (Web Mercator).') : T('This service lists no layers that can be shown.'), 'err');
        }
        items.forEach(i => { if (!i.def.url) i.def.url = stripOgc(capsUrl).replace(/\?$/, ''); });
        capsBox.innerHTML = `<input placeholder="${T('Type to filter the {n} layers…', { n: items.length })}"><select size="8" ${type === 'wms' ? 'multiple' : ''}></select>` +
          (type === 'wms' ? `<div class="hint" style="margin:0">${T('Hold Ctrl (⌘ on Mac) to choose several layers.')}</div>` : '');
        const flt = capsBox.querySelector('input'), sel = capsBox.querySelector('select');
        const fill = () => {
          const s = flt.value.toLowerCase();
          sel.innerHTML = items.map((it, i) => it.label.toLowerCase().includes(s) ? `<option value="${i}">${esc(it.label)}</option>` : '').join('');
        };
        fill();
        flt.oninput = fill;
        sel.onchange = () => {
          const chosen = [...sel.selectedOptions].map(o => items[o.value]);
          if (!chosen.length) return;
          const def = Object.assign({}, chosen[0].def);
          if (chosen.length > 1) {
            def.layers = chosen.map(c => c.def.layers).join(',');
            def.name = chosen.map(c => c.def.name).join(' + ');
          }
          applyFields(def);
          st(T('Showing “{name}”. Press Save layer to keep it.', { name: def.name }), 'ok');
          startPreview();
        };
        st(T('Found {n} layers. Choose one in the list.', { n: items.length }), 'ok');
      }

      async function detect() {
        capsBox.innerHTML = '';
        const r = analyzeUrl(F.url.value, map.getCenter());
        if (!r) return st(T("This doesn't look like a map address the script knows. See the list of supported links above."), 'err');
        const { caps, capsUrl, note, name, ...fields } = r;
        if (name && (!F.name.value || F.name.value === 'Untitled layer' || F.name.value === T('Untitled layer'))) F.name.value = name;
        if (fields.kind === 'wms' && !editing) F.type.value = 'overlay';
        applyFields(fields);
        if (caps) return loadCaps(caps, capsUrl);
        startPreview();
        if (note) st(note);
      }
      d.querySelector('[data-a=detect]').onclick = detect;
      F.url.addEventListener('paste', () => setTimeout(detect, 0));
      F.url.addEventListener('keydown', e => { if (e.key === 'Enter') detect(); });

      d.querySelector('[data-a=cancel]').onclick = closeDialog;
      d.querySelector('[data-a=save]').onclick = () => {
        const def = read(), err = validate(def);
        if (err) return st(err, 'err');
        saveDef(def);
        closeDialog();
        render();
      };

      applyFields(Object.assign({ kind: 'xyz', type: 'base' }, initDef));
      if (!initDef.kind && initDef.url) detect();
      else F.url.focus();
    }

    // --- Import / export -----------------------------------------------------
    function openImport() {
      const d = openDialog(T('Import map layers'), `
        <p class="hint">${T('Paste layers exported from this script, or open a saved <code>.json</code> file. You can also paste a single map address.')}</p>
        <textarea rows="9" placeholder="${T('Paste here')}"></textarea>
        <label class="f" style="margin-top:12px"><span class="l">${T('…or open a file')}</span><input type="file" accept=".json,application/json"></label>
        <div class="status"></div>
        <div class="btns"><span class="sp"></span><button data-a="cancel">${T('Cancel')}</button><button class="primary" data-a="ok">${T('Import')}</button></div>`);
      const ta = d.querySelector('textarea'), statusEl = d.querySelector('.status');
      d.querySelector('input[type=file]').onchange = e => { const f = e.target.files[0]; if (f) f.text().then(t => (ta.value = t)); };
      d.querySelector('[data-a=cancel]').onclick = closeDialog;
      d.querySelector('[data-a=ok]').onclick = () => {
        const text = ta.value.trim();
        if (/^(https?:)?\/\//i.test(text)) return openEditor({ url: text });
        let data;
        try { data = JSON.parse(text); } catch { return setStatus(statusEl, T('This is neither exported layer settings nor a map address.'), 'err'); }
        const list = customs(), ids = new Set(allDefs().map(x => x.id));
        let added = 0, skipped = 0;
        (Array.isArray(data) ? data : [data]).forEach(x => {
          if (!x || typeof x.url !== 'string') { skipped++; return; }
          if (list.some(y => y.url === x.url && (y.layers || '') === (x.layers || ''))) { skipped++; return; }
          const def = Object.assign({}, x);
          if (!def.id || !/^[\w-]+$/.test(def.id) || ids.has(def.id)) def.id = newId();
          if (!['base', 'overlay'].includes(def.type)) def.type = def.kind === 'wms' ? 'overlay' : 'base';
          def.name = def.name || T('Imported layer');
          ids.add(def.id);
          list.push(def);
          added++;
        });
        save(STORE_LAYERS, list);
        render();
        if (!added) return setStatus(statusEl, T(skipped === 1 ? 'Nothing was imported – the layer is already there or not valid.' : 'Nothing was imported – the layers are already there or not valid.'), 'err');
        setStatus(statusEl, T(added === 1 ? 'Imported {n} layer.' : 'Imported {n} layers.', { n: added }).replace(/\.$/, '') + (skipped ? T(' ({k} skipped)', { k: skipped }) : '') + '. ' + T('They are now in the layer panel.'), 'ok');
      };
    }

    function openExport() {
      const list = customs();
      const json = JSON.stringify(list, null, 2);
      const d = openDialog(T('Export map layers'), list.length ? `
        <p class="hint">${T(list.length === 1 ? 'Your layer is below.' : 'Your {n} layers are below.', { n: list.length })}
          ${T('Copy the text or save it as a file, then use <b>Import</b> on another computer or share it with a friend.')}</p>
        <textarea rows="11" readonly></textarea>
        <div class="btns"><button data-a="copy">${T('Copy text')}</button><button data-a="dl">${T('Save as file')}</button>
          <span class="sp"></span><button data-a="cancel">${T('Close')}</button></div>`
        : `<p>${T('You haven’t added any layers of your own yet. Use <b>＋ New layer</b> in the layer panel to add one.')}</p>
           <div class="btns"><span class="sp"></span><button data-a="cancel">${T('Close')}</button></div>`);
      d.querySelector('[data-a=cancel]').onclick = closeDialog;
      if (!list.length) return;
      d.querySelector('textarea').value = json;
      d.querySelector('[data-a=copy]').onclick = e => navigator.clipboard.writeText(json).then(() => (e.target.textContent = T('Copied')));
      d.querySelector('[data-a=dl]').onclick = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        a.download = 'geocaching-map-layers.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
    }

    // Settings: toolbar position, the site's own map buttons, language – one dialog from the toolbar.
    // "Buttons in" shows what the toolbar really looks like: two rows when one doesn't fit right now
    // (the saved choice is kept, so it goes back to one row when there is room).
    function syncLinesSelect() {
      const sel = document.querySelector('.gcct-dlg select[data-a=tbcols]');
      if (!sel) return;
      let auto = false;
      try { auto = state.tbCols !== 2 && dock.classList.contains('cols2'); } catch (e) { /* toolbar not made yet */ }
      const o2 = sel.querySelector('option[value="2"]');
      if (o2) o2.textContent = T('Two lines') + (auto ? T(' (automatic)') : '');
      sel.value = String(auto ? 2 : (state.tbCols || 1));
      fitSelects(sel.closest('.gcct-dlg'));
    }
    // Widen a dialog so the chosen text in each of its menus is shown in full (two menus share a row).
    function fitSelects(d) {
      if (!d) return;
      try {
        const ctx = (fitSelects.c ||= document.createElement('canvas').getContext('2d'));
        let extra = 0;
        d.querySelectorAll('select').forEach(sel => {
          const cs = getComputedStyle(sel), o = sel.options[sel.selectedIndex];
          if (!o) return;
          ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          const need = ctx.measureText(o.textContent).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 28;   // + the arrow
          const lack = need - sel.clientWidth;
          if (lack > 0) extra = Math.max(extra, lack * (sel.closest('.row2') ? 2 : 1));
        });
        // offsetWidth: the opening animation scales the dialog, so its on-screen size is not the real one yet.
        if (extra > 0) {
          d.style.width = Math.min(innerWidth - 20, Math.ceil(d.offsetWidth + extra)) + 'px';
          if (!d.dataset.moved) placeDialog(d);                  // in one go, before it is drawn
        }
      } catch (e) { /* keep the width */ }
    }
    function openSettings() {
      const side = state.tbSide || 'right', lines = state.tbCols || 1;
      const dflt = T(' (default)');
      const sideOpts = [['right', 'Right'], ['left', 'Left'], ['top', 'Top'], ['bottom', 'Bottom']]
        .map(([v, l]) => `<option value="${v}" ${side === v ? 'selected' : ''}>${T(l)}${v === 'right' ? dflt : ''}</option>`).join('');
      const lineOpts = [[1, 'One line'], [2, 'Two lines']].map(([v, l]) => `<option value="${v}" ${lines === v ? 'selected' : ''}>${T(l)}${v === 1 ? dflt : ''}</option>`).join('');
      const d = openDialog(T('Settings'), `
        <h4 class="sec">${T('Layout')}</h4>
        <div class="row2"><label class="f"><span class="l">${T('Toolbar')}</span><select data-a="tbside">${sideOpts}</select></label>
        <label class="f"><span class="l">${T('Buttons in')}</span><select data-a="tbcols">${lineOpts}</select></label></div>
        <label class="f"><span class="l">${T(PLAY_MAP ? 'Route window' : 'Cache list and route')}</span><select data-a="clside"><option value="right" ${state.clSide !== 'left' ? 'selected' : ''}>${T('Right')}${dflt}</option><option value="left" ${state.clSide === 'left' ? 'selected' : ''}>${T('Left')}</option></select></label>
        <label class="f"><span class="l">${T('Language')}</span><select data-a="lang"><option value="en" ${LANG === 'en' ? 'selected' : ''}>English</option><option value="no" ${LANG === 'no' ? 'selected' : ''}>Norsk</option></select></label>
        <label class="chk"><input type="checkbox" data-a="coords" ${state.showCoords !== false ? 'checked' : ''}> ${T('Show the zoom and coordinates at the bottom')}</label>
        <h4 class="sec">${T('On the map')}</h4>
        <p class="hint">${T('What is drawn on the map – 161 m circles, marks, favourite points, D/T, FTF and type icons – is chosen with {icon} Show on map in the toolbar.').replace('{icon}', icon('sliders', 15))}</p>
        <h4 class="sec">${T('Behaviour')}</h4>
        <label class="chk"><input type="checkbox" data-a="sw" ${state.showSiteSwitcher ? 'checked' : ''}> ${T('Show geocaching.com’s own map buttons too')}</label>
        <label class="chk"><input type="checkbox" data-a="autoretract" ${state.autoRetract ? 'checked' : ''}> ${T('Fold the site’s side panel away when the map opens')}</label>
        <label class="chk"><input type="checkbox" data-a="sitemenu" ${state.siteRightClick ? 'checked' : ''}> ${T('Right-click on /play/map opens the site’s own menu (log, add to list, GPX) instead of ours')}</label>
        <div class="btns"><span class="sp"></span><button class="primary" data-a="cancel">${T('Close')}</button></div>`, { small: true, key: 'settings' });
      d.querySelector('[data-a=cancel]').onclick = closeDialog;
      d.querySelector('[data-a=tbside]').onchange = e => { state.tbSide = e.target.value; saveToolbar(); applyToolbarLayout(); };
      const cls = d.querySelector('[data-a=clside]');
      if (cls) cls.onchange = e => { state.clSide = e.target.value; save(STORE_STATE, state); };   // an open list moves at once
      d.querySelector('[data-a=tbcols]').onchange = e => { state.tbCols = +e.target.value; saveToolbar(); applyToolbarLayout(); syncLinesSelect(); };
      syncLinesSelect();
      d.querySelector('[data-a=coords]').onchange = e => setCoordsVisible(e.target.checked);
      d.querySelector('[data-a=autoretract]').onchange = e => { state.autoRetract = e.target.checked; save(STORE_STATE, state); };
      d.querySelector('[data-a=sitemenu]').onchange = e => { state.siteRightClick = e.target.checked; save(STORE_STATE, state); };
      d.querySelector('[data-a=sw]').onchange = e => {
        state.showSiteSwitcher = e.target.checked;
        save(STORE_STATE, state);
        applySwitcherVisibility();
      };
      d.querySelector('[data-a=lang]').onchange = e => {
        LANG = e.target.value;
        save('gcct.lang', LANG);
        render();
        if (toolsUi && toolsUi.relabel) toolsUi.relabel();
        const lb = ctl._box.querySelector('.gcct-btn');
        lb.title = T('Map layers'); lb.setAttribute('aria-label', lb.title);
        openSettings();                      // reopen in the new language
      };
    }

    // The zoom and coordinate readout: shown by default; hidden with its ✕ or in Settings, remembered.
    function setCoordsVisible(on) {
      state.showCoords = !!on;
      save(STORE_STATE, state);
      applyCoordsVisible();
      const cb = document.querySelector('.gcct-dlg input[data-a=coords]');
      if (cb) cb.checked = !!on;
    }
    function applyCoordsVisible() {
      const ce = toolsUi && toolsUi.coordEl;
      if (ce) ce.style.display = state.showCoords === false ? 'none' : '';
      if (window.__gcctCrossSync) window.__gcctCrossSync();
    }

    const toolsUi = addTools(L, { openDialog, closeDialog, fillHeight, placeSide, mapObstacles, openSettings, setCoordsVisible, siteRightClick: () => !!state.siteRightClick,
      favSettings: () => ({ show: state.favShow !== false, min: state.favMin ?? 10 }),
      dtSettings: () => ({ show: state.dtShow !== false }),
      ftfSettings: () => ({ show: state.ftfShow !== false }),
      setFtfShow: on => {
        state.ftfShow = !!on;
        save(STORE_STATE, state);
        const cb = document.querySelector('.gcct-dlg input[data-a=ftfshow]');
        if (cb) cb.checked = !!on;
        if (window.__gcctRefreshFav) window.__gcctRefreshFav();
      },
      setDtShow: on => {
        state.dtShow = !!on;
        save(STORE_STATE, state);
        const cb = document.querySelector('.gcct-dlg input[data-a=dtshow]');
        if (cb) cb.checked = !!on;
        if (window.__gcctRefreshFav) window.__gcctRefreshFav();
      },
      typeBadgeOn: () => state.typeBadge === true,
      setTypeBadge: on => { state.typeBadge = !!on; save(STORE_STATE, state); if (window.__gcctAutoRefresh) window.__gcctAutoRefresh(); },
      setFavMin: n => { state.favMin = Math.max(0, Math.round(n)); save(STORE_STATE, state); if (window.__gcctRefreshFav) window.__gcctRefreshFav(); },
      // The "Show on map" panel: the same settings as before.
      setFavShow: on => {
        state.favShow = !!on;
        save(STORE_STATE, state);
        const cb = document.querySelector('.gcct-dlg input[data-a=favshow]');
        if (cb) cb.checked = !!on;
        if (window.__gcctRefreshFav) window.__gcctRefreshFav();
      } });
    applyCoordsVisible();
    window.__gcctSiteButtons = () => {
      const mr = map.getContainer().getBoundingClientRect();
      return [...siteButtonCandidates()].map(el => {
        const r = el.getBoundingClientRect(), status = floatingReason(el);
        return { d: Math.abs(mr.right - r.right), status,
          line: `${classifySiteButton(el) || '?'} | ${status} | ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)} | `
            + el.outerHTML.replace(/\s+/g, ' ').replace(/ data-dashlane-[a-z]+="[^"]*"/g, '').slice(0, 150) };
      }).filter(x => !/^(too big|not visible|outside the map)/.test(x.status))
        .sort((a, b) => a.d - b.d).slice(0, 15).map(x => x.line);
    };

    // --- One toolbar ------------------------------------------------------------
    // Our layer button, our tools and the site's own small map buttons all live in one "dock" control.
    // Site buttons we duplicate (zoom, locate) are hidden; site buttons we don't (e.g. its map-style
    // button) are moved into the bottom section and keep working – only their container is moved.
    const Dock = L.Control.extend({
      options: { position: 'topright' },
      onAdd() {
        if (this._el) return this._el;               // the same element when moved to the other side
        const d = this._el = L.DomUtil.create('div', 'gcct-dock leaflet-control');
        L.DomEvent.disableClickPropagation(d);
        L.DomEvent.disableScrollPropagation(d);
        return d;
      },
    });
    // Where the toolbar goes: right / left side (vertical), or centred at the top / bottom (horizontal).
    // On the left it is glued to a side panel over the map (e.g. /play/map's search panel); at the top
    // and bottom it is centred in the part of the map that panel leaves free.
    let leftPanelEl = null, lastPanelOff = -1, glueFrame = 0;
    const TB_CORNER = { right: 'topright', left: 'topleft', top: 'topcenter', bottom: 'bottomcenter' };
    const tbCorner = () => TB_CORNER[state.tbSide] || 'topright';
    const tbOnLeft = () => tbCorner() === 'topleft';
    const tbCentred = () => /center$/.test(tbCorner());
    // Leaflet has no centred corners: two of our own, inside its control container.
    function cornerEl(pos) {
      if (map._controlCorners && map._controlCorners[pos]) return map._controlCorners[pos];
      const v = pos.startsWith('top') ? 'top' : 'bottom', h = pos.slice(v.length);
      const root = map.getContainer();
      if (h !== 'center') return root.querySelector(`.leaflet-${v}.leaflet-${h}`);
      let c = root.querySelector(`.gcct-center.leaflet-${v}`);
      if (!c) {
        c = document.createElement('div');
        c.className = `leaflet-${v} gcct-center`;
        (root.querySelector('.leaflet-control-container') || root).appendChild(c);
      }
      return c;
    }
    // Leaflet only knows its four corners: start there, applyToolbarLayout moves it to a centred one.
    const dockCtl = new Dock({ position: tbCentred() ? 'topright' : tbCorner() });
    const dock = dockCtl.addTo(map).getContainer();
    function applyToolbarLayout(initial) {
      const pos = tbCorner(), left = tbOnLeft(), horiz = tbCentred();
      dock.classList.toggle('left', left);
      dock.classList.toggle('horiz', horiz);
      dock.classList.toggle('bottom', state.tbSide === 'bottom');
      dock.classList.toggle('cols2', state.tbCols === 2);
      dock.style.marginLeft = dock.style.marginRight = dock.style.marginTop = '';
      map.getContainer().querySelectorAll('.gcct-center').forEach(c => { c.style.paddingLeft = ''; });
      lastPanelOff = -1;
      // Move the same element into the other corner (keeps everything inside it working).
      const corner = cornerEl(pos);
      if (corner && dock.parentElement !== corner) {
        ctl._box.classList.remove('open');
        corner.insertBefore(dock, corner.firstChild);
        dockCtl.options.position = pos;
      }
      if (!initial) layoutControls();
    }
    applyToolbarLayout(true);
    // Toolbar icons in the site's own green: read from its "Search geocaches" button when there is one.
    function siteGreen() {
      try {
        const el = [...document.querySelectorAll('a, button')].find(b => /^\s*search geocaches\s*$/i.test(b.textContent || ''));
        const c = el && getComputedStyle(el).color, m = c && c.match(/\d+/g);
        if (!m || m.length < 3) return;
        const [r, g, b] = m.map(Number);
        if (!(g > r + 30 && g > b)) return;                         // only a green colour
        dock.style.setProperty('--tb-ink', `rgb(${r},${g},${b})`);
        dock.style.setProperty('--tb-ink-h', `rgb(${Math.round(r * 0.75)},${Math.round(g * 0.75)},${Math.round(b * 0.75)})`);
      } catch (e) { /* keep the default green */ }
    }
    [500, 3000].forEach(ms => setTimeout(siteGreen, ms));
    // Drag the toolbar by its grip to another edge of the map: the nearest edge is shown while dragging.
    const grip = document.createElement('div');
    grip.className = 'gcct-grip';
    grip.innerHTML = icon('grip', 14);
    grip.title = T('Drag to move the toolbar to another edge');
    dock.appendChild(grip);
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const sx = e.clientX, sy = e.clientY, mapEl = map.getContainer();
      const zone = document.createElement('div');
      zone.className = 'gcct-dropzone';
      mapEl.appendChild(zone);
      dock.classList.add('dragging');
      ctl._box.classList.remove('open');
      let target = state.tbSide || 'right';
      // Find the site's side panel now: while the toolbar is on the right nobody has looked for it yet.
      try { leftPanelEl = findLeftPanel(mapEl.getBoundingClientRect()) || leftPanelEl; } catch (err) { /* ignore */ }
      const nearest = (x, y) => {
        const r = mapEl.getBoundingClientRect(), off = panelOffsetOf(leftPanelEl, r);
        const d = { left: x - (r.left + off), right: r.right - x, top: y - r.top, bottom: r.bottom - y };
        // Left and right edges only count in the outer quarter; otherwise top or bottom by height.
        if (d.left < (r.width - off) * 0.25) return 'left';
        if (d.right < (r.width - off) * 0.25) return 'right';
        return d.top < d.bottom ? 'top' : 'bottom';
      };
      const showZone = side => {
        const r = mapEl.getBoundingClientRect(), off = panelOffsetOf(leftPanelEl, r), w = r.width - off, s = zone.style;
        const z = { left: [off + 6, 6, 70, r.height - 12], right: [r.width - 76, 6, 70, r.height - 12],
          top: [off + w * 0.2, 6, w * 0.6, 70], bottom: [off + w * 0.2, r.height - 76, w * 0.6, 70] }[side];
        s.left = z[0] + 'px'; s.top = z[1] + 'px'; s.width = z[2] + 'px'; s.height = z[3] + 'px';
      };
      showZone(target);
      const move = ev => {
        dock.style.transform = `translate(${ev.clientX - sx}px,${ev.clientY - sy}px)`;
        target = nearest(ev.clientX, ev.clientY);
        showZone(target);
      };
      const up = () => {
        document.removeEventListener('pointermove', move, true);
        document.removeEventListener('pointerup', up, true);
        zone.remove();
        dock.classList.remove('dragging');
        dock.style.transform = '';
        if (target !== state.tbSide) {
          state.tbSide = target;
          saveToolbar();
          applyToolbarLayout();
          const sel = document.querySelector('.gcct-dlg select[data-a=tbside]');
          if (sel) sel.value = target;
        }
      };
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerup', up, true);
    });
    const siteSlot = document.createElement('div');
    siteSlot.className = 'gcct-site';
    dock.appendChild(ctl._box);
    if (toolsUi && toolsUi.barEl) dock.appendChild(toolsUi.barEl);
    dock.appendChild(siteSlot);

    function adoptSiteControls() {
      map.getContainer().querySelectorAll('.leaflet-control-container .leaflet-control').forEach(c => {
        if (c === dock || dock.contains(c) || c.closest('.gcct-coord') || c.classList.contains('gcct-coord')) return;
        if (c.matches('.leaflet-control-attribution, .leaflet-control-scale')) return;
        if (c.querySelector('input, select, textarea')) return;            // search boxes etc. stay where they are
        const r = c.getBoundingClientRect();
        if (r.width > 64 || r.height > 260) return;                          // only small button-style controls
        siteSlot.appendChild(c);
      });
      // The site's own zoom and "find my location" controls duplicate ours: hide them outright, by their
      // Leaflet / Groundspeak class names, wherever the toolbar is (unless the site's buttons are wanted).
      dock.classList.toggle('dupes-off', !state.showSiteSwitcher);
      if (!state.showSiteSwitcher) siteSlot.querySelectorAll(':scope > .leaflet-control-zoom, :scope > [class*="findmylocation" i], :scope > .leaflet-control-locate').forEach(markHidden);
      const visible = [...siteSlot.children].some(ch => ch.offsetWidth > 0 && ch.offsetHeight > 0);
      siteSlot.style.display = visible ? '' : 'none';
      dock.classList.toggle('no-site', !visible);
    }

    // Measure what's really on screen and move a group of our controls clear of the site's buttons:
    // down, past things along the top edge (e.g. "Create Route"), otherwise sideways to the left.
    // On the left side: the width of a side panel lying over the map's left edge (e.g. /play/map's
    // "Search for geocaches"), so the toolbar sits right beside it. Found by looking at what is on top
    // at a few points just inside the map's left edge.
    
    function leftPanelOffset() {
      try {
        const mr = map.getContainer().getBoundingClientRect();
        leftPanelEl = findLeftPanel(mr);
        return panelOffsetOf(leftPanelEl, mr);
      } catch (e) { return 0; }
    }
    const ourUi = el => !!(el.closest && el.closest('.gcct-dock, .gcct-dlg, .gcct-coord, .gcct-toast, .gcct-dropzone, .leaflet-popup, .leaflet-control-container'));
    function panelOffsetOf(el, mr) {
      if (!el || !el.isConnected) return 0;
      if (document.fullscreenElement && !document.fullscreenElement.contains(el)) return 0;   // hidden in full screen
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right <= mr.left + 8) return 0;
      // A closed panel may stay in place, only faded out or made invisible.
      if (!panelShown(el)) return 0;
      // Only while it really lies on top of the map: a collapsed panel may still be there, behind it.
      const y = Math.max(mr.top, r.top) + (Math.min(mr.bottom, r.bottom) - Math.max(mr.top, r.top)) / 2;
      const x = Math.max(mr.left + 4, r.right - Math.min(60, r.width / 2));
      const top = (document.elementsFromPoint(x, y) || []).find(q => !ourUi(q));
      const mapEl = map.getContainer();
      // On top of the map there: the panel itself, something inside it, or a wrapper around it (not the page).
      if (!top || top === mapEl || mapEl.contains(top)) return 0;
      if (!(el === top || el.contains(top) || (top.contains(el) && !top.contains(mapEl)))) return 0;
      return Math.max(0, Math.round(r.right - mr.left));
    }
    // The site's own button that folds its side panel away: a small clickable thing at the panel's right
    // edge, preferably one that says so (collapse, hide, toggle …) or shows an arrow.
    function panelToggle(panel) {
      if (!panel) return null;
      const pr = panel.getBoundingClientRect();
      const say = /collapse|hide|toggle|close|minimi|sidebar|panel|skjul|lukk|fold|expand/i;
      // Whatever lies along the panel's right edge (a button, a link, or a strip/tab that reacts to clicks).
      const found = new Set(), edge = [];
      const top = Math.max(0, pr.top), bot = Math.min(window.innerHeight, pr.bottom);
      for (let y = top + 10; y < bot; y += 16) for (let x = pr.right - 14; x <= pr.right + 14; x += 4) {
        (document.elementsFromPoint(x, y) || []).slice(0, 6).forEach(el => {
          for (let q = el, k = 0; q && k < 4 && q !== document.body; q = q.parentElement, k++) {
            if (found.has(q)) break;
            found.add(q); edge.push(q);
          }
        });
      }
      document.querySelectorAll('button, a, [role="button"], [class*="toggle" i], [class*="collapse" i]').forEach(el => { if (!found.has(el)) { found.add(el); edge.push(el); } });
      const cands = edge.filter(el => {
        if (ourUi(el) || el === panel || el.contains(map.getContainer()) || (el.closest && el.closest('.leaflet-pane'))) return false;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || r.width > 80) return false;
        if (r.height > 160 && r.width > 40) return false;                                   // a tall thin strip is fine
        if (r.left > pr.right + 40 || r.right < pr.right - 40) return false;               // at the panel's right edge
        if (r.bottom < pr.top || r.top > pr.bottom) return false;
        const cs = getComputedStyle(el);
        const clicky = /^(BUTTON|A)$/.test(el.tagName) || el.getAttribute('role') === 'button' || cs.cursor === 'pointer' || typeof el.onclick === 'function';
        if (!clicky) return false;
        try { if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; } catch (e) { /* ignore */ }
        return true;
      }).map(el => {
        const cls = el.className && String(el.className.baseVal ?? el.className);
        const txt = [el.getAttribute('aria-label'), el.getAttribute('title'), cls, el.id, el.textContent].filter(Boolean).join(' ');
        const r = el.getBoundingClientRect();
        const says = say.test(txt), arrow = /[‹<«❮◀]|chevron|arrow|caret/i.test(txt + (el.innerHTML || '').slice(0, 300)), strip = r.width <= 40 && r.height >= 100;
        const score = (says ? 4 : 0) + (arrow ? 2 : 0) + (strip ? 3 : 0) + (el.tagName === 'BUTTON' ? 1 : 0);
        // Only something that looks like a fold button – never an ordinary button that happens to be there.
        return { el, score, ok: says || arrow || strip, txt: txt.replace(/\s+/g, ' ').trim().slice(0, 80), size: [Math.round(r.width), Math.round(r.height)] };
      }).filter(c => c.ok).sort((a, b) => b.score - a.score || a.size[0] * a.size[1] - b.size[0] * b.size[1]);
      lastToggleTest = cands.slice(0, 6).map(c => ({ tag: c.el.tagName.toLowerCase(), score: c.score, size: c.size, text: c.txt }));
      return cands.length ? cands[0].el : null;
    }
    let lastToggleTest = null;
    window.gcctPanelTest = () => {
      try {
        const mr = map.getContainer().getBoundingClientRect(), p = findLeftPanel(mr);
        panelToggle(p);
        return { panelFound: !!p, panelWidthOverMap: panelOffsetOf(p, mr), toggleCandidates: lastToggleTest, autoRetract: !!state.autoRetract };
      } catch (e) { return String(e); }
    };
    // Settings: fold the site's side panel away when the map opens – once, within the first seconds.
    // A CSS selector that picks out just this element (an id, or its tag and classes), for the next page load.
    function selectorOf(el) {
      if (!el) return null;
      if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return '#' + el.id;
      const cls = [...el.classList].filter(c => /^[A-Za-z_][\w-]*$/.test(c) && !/active|open|show|hover|focus|collapsed|expanded/i.test(c));
      // A named class (the site's own, like "Sidebar") if that alone picks it out …
      for (const c of cls.filter(c => /[A-Z]/.test(c))) {
        const sel = el.tagName.toLowerCase() + '.' + c;
        try { if (document.querySelectorAll(sel).length === 1) return sel; } catch (e) { /* skip */ }
      }
      // … otherwise its place in the page, from the nearest element with an id (utility classes such as
      // "border" or "flex" are shared by many elements and come and go).
      const steps = [];
      for (let q = el; q && q !== document.body && q !== document.documentElement; q = q.parentElement) {
        if (q.id && /^[A-Za-z][\w-]*$/.test(q.id)) { steps.unshift('#' + q.id); break; }
        const tag = q.tagName.toLowerCase(), sib = q.parentElement ? [...q.parentElement.children].filter(x => x.tagName === q.tagName) : [q];
        steps.unshift(sib.length > 1 ? `${tag}:nth-of-type(${sib.indexOf(q) + 1})` : tag);
        if (steps.length > 12) return null;
      }
      if (!steps.length || !steps[0].startsWith('#')) steps.unshift('body');
      const sel = steps.join(' > ');
      try { return document.querySelectorAll(sel).length === 1 && document.querySelector(sel) === el ? sel : null; } catch (e) { return null; }
    }
    // Remember the panel, its button and how far its right edge moves when folded (for the next page load).
    function rememberFold(p, b, open) {
      // The whole panel box, not just its inside: the outermost element around it with the same right
      // edge (that is not the page or the map), so what is moved is what you see.
      const mapEl = map.getContainer();
      for (let q = p.parentElement; q && q !== document.body; q = q.parentElement) {
        const r = q.getBoundingClientRect();
        if (q.contains(mapEl) || Math.abs(r.right - open.right) > 3 || r.width > open.width + 60) break;
        p = q;
      }
      // The selectors now, while the page still looks as it does when it loads (it may change once folded).
      const sel = selectorOf(p), toggle = selectorOf(b);
      setTimeout(() => {
        try {
          const c = p.getBoundingClientRect(), shift = Math.round((c.right - open.right) * 100) / 100;   // to the sub-pixel
          // How the button looks when folded (its arrow then points the other way), to mirror it until then.
          const foldedSig = buttonSig(b), arrowInside = !!(b.firstElementChild && /^(svg|img|span|i)$/i.test(b.firstElementChild.tagName));
          if (sel && toggle) savePanelSel({ v: 4, sel, toggle, path: panelPath(), shift: shift < -20 ? shift : null, foldedSig, arrowInside });
        } catch (e) { /* ignore */ }
      }, 600);
    }
    function autoRetractPanel() {
      // Show everything once the site and the toolbar have settled after the fold.
      const finish = () => {
        if (!EARLY_PANEL) return;
        setTimeout(() => {
          if (EARLY_PANEL.restoreAnim) EARLY_PANEL.restoreAnim();
          EARLY_PANEL.showPanel();
          // Let the toolbar find the panel's edge and move beside it while still hidden, then show it all.
          let n = 0;
          const settle = () => {
            try { const mr = map.getContainer().getBoundingClientRect(); leftPanelEl = findLeftPanel(mr) || leftPanelEl; layoutControls(); } catch (e) { /* ignore */ }
            if (++n < 3) requestAnimationFrame(settle); else EARLY_PANEL.done();
          };
          requestAnimationFrame(settle);
        }, 40);
      };
      if (!foldWanted(state)) { finish(); if (HANDOFF && HANDOFF.folded === false) openPanelIfFolded(); return; }
      // Hidden from the start: fold it with the button we know from last time, as soon as it is there.
      // Folded already when the page was built (or being folded right now): only show the rest.
      if (EARLY_PANEL && EARLY_PANEL.folded) { finish(); return; }
      if (EARLY_PANEL && EARLY_PANEL.folding) { EARLY_PANEL.onFolded = finish; EARLY_PANEL.onGiveUp = () => setTimeout(autoRetractPanel, 0); return; }
      if (EARLY_PANEL && EARLY_PANEL.known && EARLY_PANEL.known.toggle) {
        const k = EARLY_PANEL.known;
        let n = 0;
        const e = setInterval(() => {
          n++;
          try {
            const p = document.querySelector(k.sel), b = document.querySelector(k.toggle);
            if (p && b) {
              clearInterval(e);
              earlyInfo.foldAt = Math.round(performance.now());
              const mr = map.getContainer().getBoundingClientRect(), shift = k.shift;
              if (typeof shift === 'number' && shift < 0) {
                // Drawn folded by us already. Click the site's button and keep our fold until the site's own
                // has taken over (it may come a moment later): if the site moves the panel by itself too, it
                // would go twice as far – then ours goes at once; otherwise after a short while.
                const r0 = p.getBoundingClientRect();
                const openNow = r0.width > 100 && r0.right - shift > mr.left + 50;          // open under our fold
                if (!openNow) { EARLY_PANEL.showPanel(); finish(); return; }
                b.click();
                // The site slides the panel with a script animation (not CSS): jump straight to its end …
                try { const jq = window.jQuery || window.$; if (jq && jq.fn && jq.fn.finish) { jq(':animated').finish(); earlyInfo.jqFinished = true; } } catch (err) { /* no jQuery */ }
                // … and, if it still moves, hold the panel where it ends up (our shift minus the site's own
                // movement so far) until the site's slide is over; then let go – nothing moves on screen.
                const t0 = performance.now(), target = r0.left;
                let ours = shift, still = 0, last = null, over = false;
                // Hold it still: each time the site's slide moves the panel (it changes its style), correct our
                // fold at once – before the browser draws – so neither the panel nor the toolbar twitches.
                // Any CSS or script animation on the panel, around it or on its button ends at once (the site may
                // slide the area around the panel too, which our "no transitions" rule doesn't reach).
                const near = t => t && t.nodeType === 1 && t !== document.body && t !== document.documentElement &&
                  (p.contains(t) || t.contains(p) || (p.parentElement && p.parentElement.contains(t)) || b.contains(t) || t.contains(b)) && !t.closest('.leaflet-container');
                const finishAll = () => {
                  try { (document.getAnimations ? document.getAnimations() : []).forEach(a => { try { const t = a.effect && a.effect.target; if (near(t) && a.playState !== 'finished') { a.finish(); earlyInfo.finishedAnims = (earlyInfo.finishedAnims || 0) + 1; } } catch (err) { /* ignore */ } }); } catch (err) { /* ignore */ }
                };
                const hold = () => {
                  if (over) return;
                  finishAll();
                  if (k.foldedSig) EARLY_PANEL.remirror(buttonSig(b) !== k.foldedSig);
                  const siteLeft = p.getBoundingClientRect().left - ours;
                  const want = target - siteLeft;
                  if (Math.abs(want - ours) > 0.01) { ours = want; EARLY_PANEL.hold(ours); }
                };
                const mo = new MutationObserver(hold);
                const amo = new MutationObserver(() => EARLY_PANEL.remirror(buttonSig(b) !== k.foldedSig));
                amo.observe(b, { attributes: true, childList: true, subtree: true, characterData: true });
                amo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'], subtree: true });
                EARLY_PANEL.remirror(buttonSig(b) !== k.foldedSig);
                setTimeout(() => { EARLY_PANEL.unmirror(); amo.disconnect(); }, 4000);
                for (let q = p, n = 0; q && n < 4 && q !== document.body; q = q.parentElement, n++) mo.observe(q, { attributes: true, attributeFilter: ['style', 'class'] });
                finishAll();
                const follow = () => {
                  hold();
                  const siteLeft = p.getBoundingClientRect().left - ours;                    // where the site has it
                  still = last != null && Math.abs(siteLeft - last) < 0.5 ? still + 1 : 0;
                  last = siteLeft;
                  const doneSliding = (still >= 3 && Math.abs(siteLeft - target) < 3) || performance.now() - t0 > 2500;
                  if (doneSliding) {
                    over = true; mo.disconnect(); amo.disconnect(); EARLY_PANEL.unmirror();
                    EARLY_PANEL.showPanel();
                    earlyInfo.handoverAt = Math.round(performance.now()); earlyInfo.siteLeftAtHandover = Math.round(siteLeft);
                    requestAnimationFrame(() => { try { earlyInfo.leftAfter = Math.round(p.getBoundingClientRect().left); } catch (err) { /* ignore */ } });
                    finish(); return;
                  }
                  requestAnimationFrame(follow);
                };
                requestAnimationFrame(follow);
                return;
              }
              EARLY_PANEL.showPanel();
              const r = p.getBoundingClientRect();
              if (r.width > 100 && r.right > mr.left + 50) { b.click(); rememberFold(p, b, r); }
              finish();
              return;
            }
          } catch (err) { /* try again */ }
          if (n > 50) { clearInterval(e); EARLY_PANEL.done(); setTimeout(autoRetractPanel2, 50); }   // not found: the usual way
        }, 50);
        return;
      }
      autoRetractPanel2();
    }
    // The other map had its side panel open: open it here too if the site starts with it folded.
    function openPanelIfFolded() {
      let tries = 0;
      const t = setInterval(() => {
        tries++;
        try {
          const mr = map.getContainer().getBoundingClientRect(), k = loadPanelSel();
          const p = (k && k.sel && document.querySelector(k.sel)) || findLeftPanel(mr);
          const b = (k && k.toggle && document.querySelector(k.toggle)) || (p && panelToggle(p));
          if (p && b) {
            clearInterval(t);
            const r = p.getBoundingClientRect();
            if (!(r.width > 100 && r.right > mr.left + 100)) b.click();
            return;
          }
        } catch (e) { /* try again */ }
        if (tries > 60) clearInterval(t);
      }, 100);
    }
    // Leave the view and the panel's state for the other map.
    function writeHandoff(withPanel) {
      try {
        const c = map.getCenter(), z = map.getZoom(), prev = JSON.parse(localStorage.getItem(HANDOFF_KEY) || 'null') || {};
        const rec = { from: panelPath(), t: Date.now(), view: { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6), z } };
        if (withPanel) {
          const mr = map.getContainer().getBoundingClientRect(), k = loadPanelSel();
          const kp = k && k.sel && document.querySelector(k.sel), fp = findLeftPanel(mr);
          // Open = more than 100 px of it over the map (a folded panel can leave its tab showing).
          const open = (kp && (r => r.width > 100 && r.right > mr.left + 100)(kp.getBoundingClientRect())) || (fp && panelOffsetOf(fp, mr) > 100);
          rec.folded = !open;
        } else if (prev.from === rec.from && typeof prev.folded === 'boolean') rec.folded = prev.folded;
        localStorage.setItem(HANDOFF_KEY, JSON.stringify(rec));
      } catch (e) { /* ignore */ }
    }
    map.on('moveend', () => writeHandoff(false));
    window.addEventListener('pagehide', () => writeHandoff(true));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') writeHandoff(true); });
    // Open with the view of the map you came from; the site may set its own view a moment later, so
    // check again while you haven't touched the map yet.
    if (HANDOFF && HANDOFF.view && isFinite(HANDOFF.view.lat) && isFinite(HANDOFF.view.lng)) {
      const v = HANDOFF.view, z = PLAY_MAP ? v.z : Math.round(v.z);
      let touched = false, steady = 0;
      ['pointerdown', 'wheel', 'keydown'].forEach(ev => map.getContainer().addEventListener(ev, () => { touched = true; liftHandoffVeil(); }, { once: true, capture: true }));
      const there = () => {
        const c = map.getCenter(), p = map.latLngToContainerPoint(c), q = map.latLngToContainerPoint(L.latLng(v.lat, v.lng));
        return map.getZoom() === z && Math.hypot(p.x - q.x, p.y - q.y) <= 2;
      };
      const go = () => {
        if (touched) return;
        try { if (!there()) { steady = 0; map.setView([v.lat, v.lng], z, { animate: false }); } } catch (e) { /* not ready */ }
      };
      go(); [300, 1000, 2500].forEach(t => setTimeout(go, t));
      // Show the map once it has stood at the view for a moment (the site may move it once more on its own).
      const check = setInterval(() => {
        try {
          if (touched) { clearInterval(check); return; }
          if (there()) { if (++steady >= 3) { clearInterval(check); liftHandoffVeil(); } } else { steady = 0; go(); }
        } catch (e) { /* not ready */ }
      }, 120);
      setTimeout(() => { clearInterval(check); liftHandoffVeil(); }, 4000);
    }
    function autoRetractPanel2() {
      const finish = () => { if (EARLY_PANEL) setTimeout(EARLY_PANEL.done, 450); };
      let tries = 0;
      const t = setInterval(() => {
        tries++;
        try {
          const mr = map.getContainer().getBoundingClientRect(), p = findLeftPanel(mr);
          if (p && panelOffsetOf(p, mr) > 0) {
            const b = panelToggle(p);
            if (b) {
              const r = p.getBoundingClientRect();
              b.click(); rememberFold(p, b, r); clearInterval(t); finish(); return;
            }
          }
        } catch (e) { /* try again */ }
        if (tries > 100) { clearInterval(t); finish(); }     // about 10 seconds
      }, 100);
    }
    setTimeout(autoRetractPanel, 0);
    function panelShown(el) {
      try {
        if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
        for (let q = el; q && q !== document.body; q = q.parentElement) {
          const cs = getComputedStyle(q);
          if (+cs.opacity < 0.1 || cs.visibility === 'hidden' || cs.display === 'none') return false;
        }
      } catch (e) { /* assume shown */ }
      return true;
    }
    function findLeftPanel(mr) {
      {
        const mapEl = map.getContainer();
        let right = mr.left, best = null;
        [0.3, 0.5, 0.7].forEach(f => {
          const x = mr.left + 4, y = mr.top + mr.height * f;
          let below = false;                         // stop at the map: what lies under it doesn't count
          (document.elementsFromPoint(x, y) || []).forEach(el => {
            if (below || ourUi(el)) return;
            if (el === mapEl || mapEl.contains(el)) { below = true; return; }
            if (el === document.body || el === document.documentElement || el.contains(mapEl)) return;
            if (el.closest('.leaflet-pane, .gcct-dock, .gcct-dlg, .gcct-coord, .gcct-toast, .leaflet-popup')) return;
            const r = el.getBoundingClientRect();
            if (r.height < mr.height * 0.35 || r.width > mr.width * 0.7 || r.left > mr.left + 20 || r.right <= mr.left + 8) return;
            const cs = getComputedStyle(el);
            if (cs.visibility === 'hidden' || +cs.opacity === 0 || cs.pointerEvents === 'none') return;
            if (r.right > right) { right = r.right; best = el; }
          });
        });
        return best;
      }
    }
    // Is the map drawn on top of this element (at the middle of the part that lies over the map)?
    function coveredByMap(el, root, mr) {
      try {
        const q = el.getBoundingClientRect();
        const x = (Math.max(q.left, mr.left) + Math.min(q.right, mr.right)) / 2, y = (Math.max(q.top, mr.top) + Math.min(q.bottom, mr.bottom)) / 2;
        const top = (document.elementsFromPoint(x, y) || []).find(t => !ourUi(t));
        return !!top && (top === root || root.contains(top)) && !(el === top || el.contains(top));
      } catch (e) { return false; }
    }
    // The site's (and other scripts') buttons that our controls must not cover, as screen rectangles.
    function collectObstacles(els) {
      const mine = el => !!(el.closest && el.closest('.gcct, .gcct-bar, .gcct-coord, .gcct-dlg, .gcct-toast, .gcct-dock'));
      const root = map.getContainer(), scope = root.parentElement || root;
      // Anything clickable on top of the map counts – also links styled as buttons (e.g. "Search geocaches")
      // and controls the site places outside the map element itself.
      const mr = root.getBoundingClientRect();
      return [...document.querySelectorAll('.leaflet-control, button, a, [role="button"], [class*="zoom" i], [class*="control" i]')]
        .filter(el => { const q = el.getBoundingClientRect(); return q.right > mr.left && q.left < mr.right && q.bottom > mr.top && q.top < mr.bottom; })
        .filter(el => !el.contains(root))
        .filter(el => !mine(el) && !(el.closest && el.closest('.leaflet-pane, .leaflet-control-scale, .leaflet-control-attribution')) && !els.some(o => el.contains(o) || o.contains(el)))
        // In full screen only what is inside the full-screen map is on screen; the rest of the page is not in the way.
        .filter(el => !document.fullscreenElement || document.fullscreenElement.contains(el))
        // Things we've hidden or made invisible (e.g. the site's style button) are not in the way.
        .filter(el => !el.closest('[data-gcct-hidden], [data-gcct-proxied]'))
        .filter(el => {   // a container whose buttons are all hidden/invisible now is empty space
          if (!el.querySelector('[data-gcct-hidden], [data-gcct-proxied]')) return true;
          return [...el.querySelectorAll('button, a, [role="button"]')].some(b => !b.closest('[data-gcct-hidden], [data-gcct-proxied]'));
        })
        .filter(el => el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : getComputedStyle(el).visibility !== 'hidden')
        // Only what is really on top of the map: a closed side panel's buttons may still lie there, under it.
        .filter(el => root.contains(el) || !coveredByMap(el, root, mr))
        .map(el => { const q = el.getBoundingClientRect(); q.__el = el; return q; })
        .filter(r => r.width > 0 && r.height > 0 && r.width < 300 && r.height < 500);
    }
    // gcctDockDebug() in the console: what the toolbar placement sees (element names and positions only).
    window.gcctDockDebug = function () {
      const R = r => r && [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
      const name = el => el ? (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '')) : null;
      const mr = map.getContainer().getBoundingClientRect(), d = dock.getBoundingClientRect();
      const root = map.getContainer();
      const els = [...document.querySelectorAll('.leaflet-control, button, a, [role="button"], [class*="zoom" i], [class*="control" i]')]
        .filter(el => { const q = el.getBoundingClientRect(); return q.width && q.right > mr.left && q.left < mr.right && q.bottom > d.top - 8 && q.top < d.bottom + 8; });
      const out = { side: state.tbSide, window: [innerWidth, innerHeight], map: R(mr), visibleMap: Object.values(visibleMapRect()).map(Math.round),
        dock: R(d), dockParent: name(dock.parentElement), parentPaddingLeft: dock.parentElement && dock.parentElement.style.paddingLeft,
        translate: dock.style.translate, leftPanel: name(leftPanelEl), leftPanelRect: leftPanelEl && R(leftPanelEl.getBoundingClientRect()),
        panelOffset: panelOffsetOf(leftPanelEl, mr), foundPanelNow: name(findLeftPanel(mr)),
        panelStyle: leftPanelEl && (() => { const cs = getComputedStyle(leftPanelEl); return { opacity: cs.opacity, visibility: cs.visibility, transform: cs.transform, pointerEvents: cs.pointerEvents, shown: panelShown(leftPanelEl) }; })(),
        obstacles: collectObstacles([dock]).map(R),
        inDockRow: els.slice(0, 25).map(el => ({ el: name(el), rect: R(el.getBoundingClientRect()), insideMap: root.contains(el), underMap: !root.contains(el) && coveredByMap(el, root, mr) })) };
      console.log('[gcct] dock', out);
      return out;
    };
    // The part of the map that is actually on screen (the map element can reach below the window).
    function visibleMapRect() {
      const r = map.getContainer().getBoundingClientRect();
      return { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, document.documentElement.clientWidth), bottom: Math.min(r.bottom, window.innerHeight) };
    }
    // The toolbar as near the middle of its edge as possible – vertically on the left and right,
    // sideways at the top and bottom (of the visible map, beside a side panel) – without covering
    // any other control. Returns false if there is no free spot along the edge.
    function placeDock() {
      const side = state.tbSide || 'right', vertical = side === 'left' || side === 'right';
      const vr = visibleMapRect(), gap = 8;
      dock.style.translate = '';
      dock.style.marginRight = '';
      dock.style.marginTop = vertical ? '10px' : '';
      // At the top and bottom the toolbar's row starts beside the side panel: set that first, so the
      // position below is measured from where the row really begins.
      if (!vertical && dock.parentElement) {
        const off0 = panelOffsetOf(leftPanelEl, map.getContainer().getBoundingClientRect());
        dock.parentElement.style.paddingLeft = off0 + 'px';
      }
      if (side === 'left') {
        // Beside the side panel – and beside a folded panel's tab on the left edge (a narrow button there,
        // like /play/map's «›»), so the toolbar can sit in the middle instead of being pushed past it.
        let tab = 0;
        try {
          const mr0 = map.getContainer().getBoundingClientRect(), base = Math.max(vr.left, mr0.left + leftPanelOffset());
          collectObstacles([dock]).forEach(o => { if (o.left <= base + 6 && o.width < 90 && o.right > base) tab = Math.max(tab, o.right - base); });
        } catch (e) { tab = 0; }
        dock.style.marginLeft = 10 + leftPanelOffset() + tab + 'px';
      } else dock.style.marginLeft = '';
      // One row that doesn't fit (a narrow window, or beside an open side panel): two rows instead, for now.
      if (state.tbCols !== 2) {
        dock.classList.remove('cols2');
        const r1 = dock.getBoundingClientRect();
        const mapLeft = map.getContainer().getBoundingClientRect().left;
        const avail = vertical ? vr.bottom - vr.top - 20
          : vr.right - Math.max(vr.left, mapLeft + panelOffsetOf(leftPanelEl, map.getContainer().getBoundingClientRect())) - 20;
        if (r1.width && (vertical ? r1.height : r1.width) > avail) dock.classList.add('cols2');
      }
      const r = dock.getBoundingClientRect();
      if (!r.width || !r.height) return true;
      const obs = collectObstacles([dock]);
      const best = (c, min, max, size, blocks) => {
        if (max < min) return null;
        const clamp = p => Math.max(min, Math.min(max, p));
        const free = p => blocks.every(([a, b]) => p >= b || p + size <= a);
        const cands = [clamp(c), ...blocks.flatMap(([a, b]) => [clamp(a - size), clamp(b)])].filter(free);
        return cands.length ? cands.reduce((x, y) => (Math.abs(y - c) < Math.abs(x - c) ? y : x)) : null;
      };
      if (vertical) {
        const blocks = obs.filter(o => o.left < r.right + gap && o.right > r.left - gap).map(o => [o.top - gap, o.bottom + gap]);
        const min = vr.top + 10, max = vr.bottom - 10 - r.height;
        const top = best(vr.top + (vr.bottom - vr.top - r.height) / 2, min, max, r.height, blocks);
        if (top == null) return false;
        dock.style.marginTop = Math.round(10 + top - r.top) + 'px';
      } else {
        const off = panelOffsetOf(leftPanelEl, map.getContainer().getBoundingClientRect());
        const blocks = obs.filter(o => o.top < r.bottom + gap && o.bottom > r.top - gap).map(o => [o.left - gap, o.right + gap]);
        const min = Math.max(vr.left, map.getContainer().getBoundingClientRect().left + off) + 10, max = vr.right - 10 - r.width;
        // Always centred in the visible map: a site button in the way (like "Search this area") makes the
        // toolbar move just below it (at the top) or above it (at the bottom), not sideways.
        const left = max < min ? min : min + (max - min) / 2;
        let dy = 0;
        for (let k = 0; k < 4; k++) {
          const top = r.top + dy, bottom = r.bottom + dy;
          const hits = obs.filter(o => o.left < left + r.width + gap && o.right > left - gap && o.top < bottom + gap && o.bottom > top - gap);
          if (!hits.length) break;
          dy = side === 'bottom' ? dy + Math.min(...hits.map(o => o.top - gap - bottom)) : dy + Math.max(...hits.map(o => o.bottom + gap - top));
        }
        void blocks;
        if (Math.round(left - r.left) || Math.round(dy)) dock.style.translate = `${Math.round(left - r.left)}px ${Math.round(dy)}px`;
      }
      return true;
    }
    function layoutGroup(els, allowDown, left) {
      els = els.filter(Boolean);
      if (!els.length) return;
      const base = left ? leftPanelOffset() : 0;
      els.forEach(el => { el.style.marginRight = ''; el.style.marginLeft = left ? 10 + base + 'px' : ''; el.style.marginTop = ''; });
      const mine = el => !!(el.closest && el.closest('.gcct, .gcct-bar, .gcct-coord, .gcct-dlg, .gcct-toast, .gcct-dock'));
      const box = () => {
        const rs = els.map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
        return rs.length ? { left: Math.min(...rs.map(r => r.left)), right: Math.max(...rs.map(r => r.right)),
          top: Math.min(...rs.map(r => r.top)), bottom: Math.max(...rs.map(r => r.bottom)) } : null;
      };
      const obstacles = collectObstacles(els);
      let shiftX = 0, shiftY = 0;
      for (let i = 0; i < 6; i++) {                 // each move may reveal the next obstacle
        const ours = box();
        if (!ours) return;
        const hits = obstacles.filter(r => r.left < ours.right && r.right > ours.left && r.top < ours.bottom && r.bottom > ours.top);
        if (!hits.length) break;
        const topHits = allowDown ? hits.filter(r => r.top <= ours.top + 24) : [];
        if (topHits.length) {
          shiftY += Math.max(...topHits.map(r => r.bottom - ours.top)) + 8;
          els[0].style.marginTop = 10 + shiftY + 'px';                 // 10 px = Leaflet's normal margin
        } else {
          shiftX += Math.max(...hits.map(r => left ? r.right - ours.left : ours.right - r.left)) + 8;
          els.forEach(el => { el.style[left ? 'marginLeft' : 'marginRight'] = 10 + (left ? base : 0) + shiftX + 'px'; });
        }
      }
    }
    // The scan is only repeated when the page's controls change (count of buttons and controls, window
    // size, panel open/closed), plus a few times while the page is loading.
    const t0 = Date.now();
    let layoutSig = '';
    layoutIfChanged = timed('layoutIfChanged', layoutIfChanged);
    function layoutIfChanged() {
      const scope = map.getContainer().parentElement || map.getContainer();
      const sig = [scope.getElementsByTagName('button').length, scope.querySelectorAll('[role="button"], .leaflet-control').length,
        innerWidth, innerHeight, ctl._box.classList.contains('open')].join('|');
      if (sig === layoutSig && Date.now() - t0 > 15000) return;
      layoutSig = sig;
      layoutControls();
    }
    // A toolbar at the bottom that would cover the coordinate readout: the readout moves to the top left
    // (beside a side panel, if any), and back to the bottom right for any other toolbar position.
    let coordHome = null;
    function fixCoordOverlap() {
      const ce = toolsUi && toolsUi.coordEl;
      if (!ce) return;
      if (!coordHome && ce.parentElement) coordHome = ce.parentElement;
      const cr = ce.parentElement === coordHome && coordHome.querySelector(':scope > .leaflet-control-attribution');
      if (cr && (cr.compareDocumentPosition(ce) & Node.DOCUMENT_POSITION_FOLLOWING)) coordHome.insertBefore(ce, cr);
      let up = false;
      if (state.tbSide === 'bottom') {
        const mr = map.getContainer().getBoundingClientRect(), b = dock.getBoundingClientRect();
        const w = ce.getBoundingClientRect().width;
        if (toolsUi.coordLeft) up = b.width > 0 && b.left < mr.left + 10 + panelOffsetOf(leftPanelEl, mr) + w + 8;
        else up = b.width > 0 && b.right > mr.right - 10 - w - 8;      // where the readout sits in its own corner
      }
      const want = up ? cornerEl('topleft') : coordHome;
      if (want && ce.parentElement !== want) {
        // Back in its own corner: above the map credits, which always stay at the very bottom.
        const credits = want === coordHome && want.querySelector(':scope > .leaflet-control-attribution');
        if (credits) want.insertBefore(ce, credits); else want.appendChild(ce);
        ce.style.marginLeft = '';
      }
      ce.style.marginBottom = '';
      if (up) ce.style.marginLeft = 10 + panelOffsetOf(leftPanelEl, map.getContainer().getBoundingClientRect()) + 'px';
    }
    function layoutControls() {
      try {
        adoptSiteControls();
        hideSiteZoom();
        adoptSiteControls();                          // re-check visibility after hiding duplicates
        if (!placeDock()) layoutGroup([dock], state.tbSide !== 'bottom', tbOnLeft());
        syncLinesSelect();
        lastDockSig = dockSig();
        if (!(toolsUi && toolsUi.coordEl && toolsUi.coordEl.parentElement === cornerEl('topleft'))) layoutGroup([toolsUi && toolsUi.coordEl], false, toolsUi && toolsUi.coordLeft);
        fixCoordOverlap();
      } catch (e) { console.error('[gcct] layout failed', e); }
    }
    [0, 700, 2000, 5000, 10000].forEach(t => setTimeout(layoutControls, t));
    setInterval(layoutIfChanged, 3000);             // the site's own panels come and go
    // On the left side the toolbar is glued to the site's side panel: its edge is read every frame
    // (cheap), and the panel itself is looked up again twice a second or when it goes away.
    glueFrame = 0;
    let lastCoordOff = -1;
    // On the left and right the toolbar is centred vertically (like top/bottom are centred sideways),
    // but never higher than the site's own buttons allow.
    // Placed again whenever the visible map, the toolbar's size or the side panel changes.
    let lastDockSig = '';
    function dockSig() {
      const v = visibleMapRect();
      return [state.tbSide, Math.round(v.left), Math.round(v.top), Math.round(v.right), Math.round(v.bottom), dock.offsetWidth, dock.offsetHeight,
        panelOffsetOf(leftPanelEl, map.getContainer().getBoundingClientRect())].join('|');
    }
    (function glue() {
      requestAnimationFrame(glue);
      try { if (dockSig() !== lastDockSig && !dock.classList.contains('dragging')) layoutControls(); } catch (e) { /* ignore */ }
      // A coordinate readout at the bottom left (/play/map) follows the side panel every frame too.
      try {
        const ce = toolsUi && toolsUi.coordLeft && toolsUi.coordEl;
        if (ce && ce.parentElement !== cornerEl('topleft') && !tbOnLeft() && !tbCentred()) {
          const mr = map.getContainer().getBoundingClientRect();
          glueFrame++;
          const gone = !leftPanelEl || !leftPanelEl.isConnected || panelOffsetOf(leftPanelEl, mr) === 0;
          if (glueFrame % 30 === 0 || (gone && glueFrame % 6 === 0)) {
            const found = findLeftPanel(mr);
            if (found || !leftPanelEl || !leftPanelEl.isConnected) leftPanelEl = found;
          }
          const off = panelOffsetOf(leftPanelEl, mr);
          if (off !== lastCoordOff) { lastCoordOff = off; layoutGroup([ce], false, true); fixCoordOverlap(); }
        }
      } catch (e) { /* ignore */ }
      if (!tbOnLeft() && !tbCentred()) { lastPanelOff = -1; return; }
      try {
        const mr = map.getContainer().getBoundingClientRect();
        glueFrame++;
        const gone = !leftPanelEl || !leftPanelEl.isConnected || panelOffsetOf(leftPanelEl, mr) === 0;
        if (glueFrame % 30 === 0 || (gone && glueFrame % 6 === 0)) {
          const found = findLeftPanel(mr);
          if (found || !leftPanelEl || !leftPanelEl.isConnected) leftPanelEl = found;
        }
        const off = panelOffsetOf(leftPanelEl, mr);
        if (off === lastPanelOff) return;
        if (tbCentred()) {                                  // centre in the free part of the map
          lastPanelOff = off;
          if (dock.parentElement) dock.parentElement.style.paddingLeft = off + 'px';
          fixCoordOverlap();
          return;
        }
        const delta = off - (lastPanelOff < 0 ? off : lastPanelOff);
        lastPanelOff = off;
        const cur = parseFloat(dock.style.marginLeft) || 10;
        dock.style.marginLeft = Math.max(10, cur + delta) + 'px';
        if (!delta) layoutControls();
      } catch (e) { /* ignore */ }
    })();
    window.addEventListener('resize', layoutControls);
    map.on('resize', layoutControls);
    applySwitcherVisibility();
    setTimeout(applySwitcherVisibility, 1500);   // the site may add its switcher a little later

    // Restore last session
    if (state.base && findDef(state.base)) setBase(state.base);
    else state.base = null;
    state.overlays = state.overlays.filter(id => findDef(id));
    state.overlays.forEach(id => show(id, true));
    arrange();
  }

  // ===========================================================================
  // Geodesy helpers (WGS84 / EUREF89)
  // ===========================================================================
  const RAD = Math.PI / 180;
  const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), EP2 = E2 / (1 - E2), K0 = 0.9996;
  const BANDS = 'CDEFGHJKLMNPQRSTUVWXX';

  // Transverse Mercator with the Krüger series to 6th order (as used by PROJ): accurate to about a
  // millimetre even far outside a zone, so fixed zones (32/33/35) are correct all over Norway.
  const TM = (() => {
    const n = F / (2 - F), n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n;
    const Ahat = A / (1 + n) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
    const alpha = [0,
      n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180 - 127 * n5 / 288 + 7891 * n6 / 37800,
      13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440 + 281 * n5 / 630 - 1983433 * n6 / 1935360,
      61 * n3 / 240 - 103 * n4 / 140 + 15061 * n5 / 26880 + 167603 * n6 / 181440,
      49561 * n4 / 161280 - 179 * n5 / 168 + 6601661 * n6 / 7257600,
      34729 * n5 / 80640 - 3418889 * n6 / 1995840,
      212378941 * n6 / 319334400];
    const beta = [0,
      n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800,
      n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720,
      17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720,
      4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600,
      4583 * n5 / 161280 - 108847 * n6 / 3991680,
      20648693 * n6 / 638668800];
    const delta = [0,
      2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45 + 26 * n5 / 45 - 2854 * n6 / 675,
      7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45 + 2704 * n5 / 315 + 2323 * n6 / 945,
      56 * n3 / 15 - 136 * n4 / 35 - 1262 * n5 / 105 + 73814 * n6 / 2835,
      4279 * n4 / 630 - 332 * n5 / 35 - 399572 * n6 / 14175,
      4174 * n5 / 315 - 144838 * n6 / 6237,
      601676 * n6 / 22275];
    return { Ahat, alpha, beta, delta, e: Math.sqrt(E2) };
  })();

  function toUTM(lat, lon, zone) {
    zone = zone || Math.floor((lon + 180) / 6) + 1;
    const lon0 = (zone - 1) * 6 - 180 + 3;
    const phi = lat * RAD, lam = (lon - lon0) * RAD, s = Math.sin(phi);
    const t = Math.sinh(Math.atanh(s) - TM.e * Math.atanh(TM.e * s));
    const xi1 = Math.atan2(t, Math.cos(lam)), eta1 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let xi = xi1, eta = eta1;
    for (let j = 1; j <= 6; j++) {
      xi += TM.alpha[j] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
      eta += TM.alpha[j] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
    }
    const e = 500000 + K0 * TM.Ahat * eta;
    let nn = K0 * TM.Ahat * xi;
    if (lat < 0) nn += 1e7;
    return { zone, band: BANDS[Math.max(0, Math.min(20, Math.floor((lat + 80) / 8)))], e, n: nn };
  }

  function fromUTM(zone, e, n, south) {
    const lon0 = (zone - 1) * 6 - 180 + 3;
    const xi = (south ? n - 1e7 : n) / (K0 * TM.Ahat), eta = (e - 500000) / (K0 * TM.Ahat);
    let xi1 = xi, eta1 = eta;
    for (let j = 1; j <= 6; j++) {
      xi1 -= TM.beta[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      eta1 -= TM.beta[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
    let phi = chi;
    for (let j = 1; j <= 6; j++) phi += TM.delta[j] * Math.sin(2 * j * chi);
    const lam = Math.atan2(Math.sinh(eta1), Math.cos(xi1));
    return [phi / RAD, lon0 + lam / RAD];
  }

  const pad = (v, w) => String(v).padStart(w, '0');
  function fmtDMM(lat, lon) {
    const f = (v, pos, neg, w) => {
      const h = v < 0 ? neg : pos; v = Math.abs(v);
      let d = Math.floor(v), m = (v - d) * 60;
      if (m.toFixed(3) === '60.000') { d++; m = 0; }
      return `${h} ${pad(d, w)}° ${m.toFixed(3).padStart(6, '0')}`;
    };
    return `${f(lat, 'N', 'S', 2)} ${f(lon, 'E', 'W', 3)}`;
  }
  function fmtDMS(lat, lon) {
    const f = (v, pos, neg) => {
      const h = v < 0 ? neg : pos; v = Math.abs(v);
      const d = Math.floor(v), mf = (v - d) * 60, m = Math.floor(mf), s = (mf - m) * 60;
      return `${h} ${d}° ${pad(m, 2)}′ ${s.toFixed(1).padStart(4, '0')}″`;
    };
    return `${f(lat, 'N', 'S')} ${f(lon, 'E', 'W')}`;
  }
  const fmtDD = (lat, lon) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
  function fmtUTM(lat, lon, zone) {
    const u = toUTM(lat, lon, zone);
    return `${u.zone}${u.band} ${Math.round(u.e)} ${Math.round(u.n)}`;      // e.g. 31U 705083 5644673
  }
  // A fixed UTM zone (32, 33, 35 as on Norwegian maps) only where it gives a sensible value – within one zone
  // width of its own (Norway's UTM 33 reaches about that far). Elsewhere the point's own zone is used.
  const zoneFits = (lon, zone) => Math.abs(lon - (zone * 6 - 183)) <= 9;
  const fixedUTM = zone => (a, b) => (zoneFits(b, zone) ? fmtUTM(a, b, zone) : fmtUTM(a, b));
  const FORMATS = [
    ['DMM', fmtDMM], ['DD', fmtDD], ['DMS', fmtDMS],
    ['UTM', (a, b) => fmtUTM(a, b)],          // the point's own (local) zone only
  ];
  // The format's name as shown: a fixed zone that doesn't fit here is shown as plain UTM.
  const fmtName = (i, ll) => (FORMATS[i][2] && !zoneFits(ll.lng, FORMATS[i][2]) ? 'UTM' : FORMATS[i][0]);

  // Accepts DD, DMM, DMS (with or without N/S/E/W) or UTM "32V 576000 6672000".
  function parseCoord(str) {
    const s = str.trim().toUpperCase().replace(/[°'"′″,;]/g, ' ');
    const utm = s.match(/^(\d{1,2})\s*([C-X])?\s+(\d{5,7}(?:\.\d+)?)\s*E?\s+(\d{6,8}(?:\.\d+)?)\s*N?$/);
    if (utm) {
      const [lat, lon] = fromUTM(+utm[1], +utm[3], +utm[4], utm[2] && utm[2] < 'N');
      return [lat, lon];
    }
    const nums = (s.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    if (![2, 4, 6].includes(nums.length)) return null;
    const k = nums.length / 2;
    const toDeg = arr => arr.reduce((acc, v, i) => acc + Math.abs(v) / 60 ** i, 0) * (arr[0] < 0 ? -1 : 1);
    let lat = toDeg(nums.slice(0, k)), lon = toDeg(nums.slice(k));
    if (/S/.test(s)) lat = -Math.abs(lat);
    if (/\bW|W\s*\d|\d\s*W|V\s*\d/.test(s)) lon = -Math.abs(lon);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return [lat, lon];
  }

  function bearing(a, b) {
    const p1 = a.lat * RAD, p2 = b.lat * RAD, dl = (b.lng - a.lng) * RAD;
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }
  function projectPoint(p, brg, dist) {
    const R = 6371008.8, d = dist / R, th = brg * RAD, p1 = p.lat * RAD, l1 = p.lng * RAD;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(th));
    const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [p2 / RAD, ((l2 / RAD + 540) % 360) - 180];
  }
  const fmtDist = m => m < 1000 ? `${m.toFixed(0)} m` : `${(m / 1000).toFixed(2)} km`;

  // ===========================================================================
  // Map tools
  // ===========================================================================
  function addTools(L, api) {
    const tools = L.layerGroup().addTo(map);
    const ACCENT = '#e6007e';

    const css = document.createElement('style');
    css.textContent = UI_TOKENS + `
      .gcct-coord{background:rgba(255,255,255,.96);padding:5px 11px;border-radius:var(--rc);font:12.5px/1.4 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;
        box-shadow:var(--shadow-s);cursor:pointer;white-space:nowrap;color:var(--ink);transition:background .12s}
      .gcct-coord:hover{background:#fff}
      .gcct-coord{cursor:default}
      .gcct-coord .ctext{cursor:pointer}
      .gcct-coord .zrow{display:flex;align-items:center;gap:6px;margin:0 0 3px;padding:0 0 3px;border-bottom:1px solid var(--line);
        font:600 11px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:var(--muted);cursor:default}
      .gcct-coord .zin{width:48px;height:auto;margin:0;padding:1px 4px;border:1px solid var(--line2);border-radius:5px;background:#fff;color:var(--ink);
        font:12.5px/1.3 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;box-shadow:none}
      .gcct-coord .zin:focus{outline:0;border-color:var(--acc);box-shadow:var(--ring)}
      .gcct-coord .zlab{display:flex;align-items:center;gap:6px;flex:1;margin:0;cursor:default}
      .gcct-coord .cx{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin:-2px -6px 0 4px;border-radius:5px;color:var(--muted);cursor:pointer}
      .gcct-coord .cx:hover{background:var(--hover);color:var(--ink)}
      .gcct-coord .xh{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin:-2px 0 0 0;border-radius:5px;color:var(--muted);cursor:pointer}
      .gcct-coord .xh:hover{background:var(--hover);color:var(--ink)}
      .gcct-coord .xh.on{color:#d0021b;background:#fde8ea}
      .gcct-coord .xc{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin:-2px 0 0 0;border-radius:5px;color:var(--muted);cursor:pointer}
      .gcct-coord .xc:hover{background:var(--hover);color:var(--ink)}
      .gcct-coord .xc.ok{color:#1f7a34;background:#dafbe1}
      .gcct-coord .xc.off{color:#c4cad1;cursor:default;background:none}
      .gcct-coord .xm{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin:-2px 0 0 0;border-radius:5px;color:var(--muted);cursor:pointer}
      .gcct-coord .xm:hover{background:var(--hover);color:var(--ink)}
      .gcct-coord .xm.off{color:#c4cad1;cursor:default;background:none}
      .gcct-bar{display:flex;flex-direction:column;background:#fff;border:0;border-radius:var(--r);overflow:hidden;
        box-shadow:var(--shadow-s);clear:both}
      .gcct-bar a{display:flex;align-items:center;justify-content:center;width:42px;height:42px;margin:0;padding:0;
        color:var(--ink);background:#fff;border:0;border-bottom:1px solid var(--line);border-radius:0;cursor:pointer;text-decoration:none;
        transition:background .15s,color .15s}
      .gcct-bar a:last-child{border-bottom:0}
      .gcct-bar a:hover{background:var(--soft);color:var(--tb-ink-h,#005e35)}
      /* Toolbar icons in the site's green. !important: Leaflet's and the site's own link colours
         (".leaflet-container a", ".leaflet-bar a") must never turn them blue or black. */
      .leaflet-container .gcct-dock .gcct-bar a:not(.active):not(.disabled),.leaflet-container .gcct-dock .gcct .gcct-btn{color:var(--tb-ink,#007d46)!important}
      .leaflet-container .gcct-dock .gcct-bar a:not(.active):not(.disabled):hover,.leaflet-container .gcct-dock .gcct .gcct-btn:hover{color:var(--tb-ink-h,#005e35)!important}
      .leaflet-container .gcct-dock .gcct-bar a svg,.leaflet-container .gcct-dock .gcct-btn svg{color:inherit!important;stroke:currentColor!important}
      .gcct-bar a:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
      .gcct-bar a.active{background:color-mix(in srgb,var(--tb-ink,#007d46) 12%,#fff);color:var(--tb-ink,#007d46);box-shadow:inset 3px 0 0 var(--tb-ink,#007d46)}
      .leaflet-container .gcct-dock .gcct-bar a.active:not(.danger){color:var(--tb-ink,#007d46)!important}   /* on: the toolbar's green */
      .gcct-bar a.active.danger{background:var(--danger-bg);color:var(--danger);box-shadow:inset 3px 0 0 var(--danger)}
      .gcct-bar a.sep{border-top:6px solid var(--soft)}
      .gcct-bar a.dim{opacity:.55}
      .gcct-cross{position:absolute;left:50%;top:50%;width:40px;height:40px;margin:-20px 0 0 -20px;z-index:640;pointer-events:none}
      .gcct-cross svg{display:block}
      .gcct-bar a.open{background:color-mix(in srgb,var(--tb-ink,#007d46) 18%,#fff)}
      .leaflet-container{-webkit-touch-callout:none}
      gcct-showpanel.gcct-showp{position:fixed;z-index:10002;display:block;width:310px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;
        background:#fff;color:#1f2328;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.28),0 0 0 1px rgba(0,0,0,.06);padding:6px 0 4px;
        font:14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;animation:gcct-in .12s ease-out;box-sizing:border-box}
      .gcct-showp .hd{cursor:move;touch-action:none;display:flex;align-items:center;justify-content:space-between;padding:6px 14px 8px;border-bottom:1px solid #eaeef2}
      .gcct-showp .hd b{font-size:15px}
      .gcct-showp .hd .x{cursor:pointer;color:#59636e;display:flex}
      .gcct-showp .row{display:flex;align-items:flex-start;gap:10px;padding:9px 14px;cursor:pointer;border-left:3px solid transparent}
      .gcct-showp .row:hover{background:#f6f8fa}
      .gcct-showp .row.on{border-left-color:#007d46}
      .gcct-showp .row.on.red{border-left-color:#d0021b}
      .gcct-showp .row .i{color:#59636e;display:flex;padding-top:1px}
      .gcct-showp .row.on .i{color:#007d46}
      .gcct-showp .row.on.red .i{color:#d0021b}
      .gcct-showp .row .t{flex:1;display:flex;flex-direction:column;gap:1px;min-width:0}
      .gcct-showp .row .n{font-weight:600}
      .gcct-showp .row .s,.gcct-showp .row .z{font-size:12px;color:#59636e}
      .gcct-showp .row.wait .z{color:#9a6700;font-weight:600}
      .gcct-showp .row .fmin{font-size:12.5px;color:#59636e;margin-top:3px}
      .gcct-showp .row .fmin input{width:52px;padding:2px 5px;margin:0 3px;border:1px solid #d1d9e0;border-radius:6px;font:inherit;color:#1f2328}
      .gcct-showp input.sw{appearance:none;-webkit-appearance:none;flex:none;width:34px;height:20px;border-radius:10px;background:#d1d9e0;position:relative;cursor:pointer;margin:1px 0 0;transition:background .12s}
      .gcct-showp input.sw::after{content:"";position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:left .12s}
      .gcct-showp input.sw:checked{background:#007d46}
      .gcct-showp .row.red input.sw:checked{background:#d0021b}
      .gcct-showp input.sw:checked::after{left:16px}
      .gcct-showp .ft{margin:6px 14px 6px;font-size:12px;color:#59636e}
      .gcct-dlg table.help{border-collapse:collapse;width:100%}
      .gcct-dlg table.help td{padding:5px 6px;vertical-align:top;font-size:13.5px}
      .gcct-dlg table.help td:first-child{width:22px;color:var(--tb-ink,#007d46);padding-left:0}
      .gcct-dlg ul.help{margin:0;padding-left:18px;font-size:13.5px}
      .gcct-dlg ul.help li{margin:4px 0}
      .gcct-bar a.disabled{color:#b6bcc3;cursor:default;background:#fff}
      .gcct-bar svg{display:block;pointer-events:none}
      .gcct-toast{position:fixed;left:50%;bottom:40px;transform:translateX(-50%);z-index:2147483001;max-width:min(520px,90vw);
        background:#1f2328;color:#fff;padding:10px 16px;border-radius:10px;box-shadow:var(--shadow);
        font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;transition:opacity .6s;pointer-events:none}
      .gcct-results{margin:10px -6px 0;max-height:55vh;overflow:auto}
      .gcct-results .gh{font-weight:700;color:var(--muted);margin:14px 6px 4px;font-size:11.5px;text-transform:uppercase;letter-spacing:.06em}
      .gcct-results .gm{color:var(--muted);padding:6px 10px;font-size:13.5px}
      .gcct-results .gr{padding:8px 10px;border-radius:var(--rc);cursor:pointer;display:flex;flex-direction:column;gap:2px}
      .gcct-results .gr b{font-size:14.5px;font-weight:600;color:var(--ink)}
      .gcct-results .gr span{color:var(--muted);font-size:13px}
      .gcct-results .gr.on{background:var(--acc-bg)}
      .gcct-results em.tag{font-style:normal;font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;margin-right:6px;
        background:var(--hover);color:var(--muted)}
      .gcct-results em.tag-place{background:#dafbe1;color:#116329}
      .gcct-results em.tag-addr{background:#ddf4ff;color:#0550ae}
      .gcct-results em.tag-home{background:#fff8c5;color:#7d4e00}
      .gcct-results em.tag-abroad{background:#fbefff;color:#6639ba}
      .gcct-results em.tag-gc{background:#fff1e5;color:#953800}
      .gcct-results .gm.err{color:#d1242f;font-weight:600}
      /* Find a place: the list takes the room left, so the note below it stays in sight */
      .gcct-dlg .bd:has(> .gcct-results){display:flex;flex-direction:column}
      .gcct-dlg .bd:has(> .gcct-results) > *{flex:none}
      .gcct-dlg .bd > .gcct-results{flex:1 1 auto;min-height:80px;max-height:none}
      .gcct-search-err{flex:none;color:#d1242f;font-weight:600;font-size:13px;margin:8px 2px 0;line-height:1.35}
      .gcct-crosshair, .gcct-crosshair .leaflet-interactive{cursor:crosshair!important}
      .gcct-stage{display:flex!important;align-items:center;justify-content:center;border-radius:50%;background:#336699;color:#fff;
        border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.45);box-sizing:border-box;cursor:pointer;transition:transform .12s}
      .gcct-stage.fin{background:#1f7a34}
      .gcct-stage:hover{transform:scale(1.2)}
      .gcct-stage svg{display:block;pointer-events:none}
      .gcct-solved{display:block!important;cursor:pointer;transition:transform .12s}
      .gcct-fav{color:#d1242f;font-weight:700;white-space:nowrap}
      .gcct-favn{color:#1f2328;font-weight:700;white-space:nowrap}
      .gcct-favn .gcct-fav{font-size:1.5em;line-height:1;vertical-align:-0.1em}
      .gcct-favlbl{pointer-events:none!important}
      .gcct-favlbl span{display:inline-flex;align-items:center;gap:2px;color:#1f2328;
        font:600 11px/16px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;white-space:nowrap;
        -webkit-text-stroke:3px #fff;paint-order:stroke fill;   /* a narrow white halo, no box */
        text-shadow:0 0 1px #fff}
      .gcct-favlbl i{font-style:normal;color:#d1242f;font-size:16.5px;line-height:16px}
      .gcct-favlbl span{transform:translateX(-50%)}            /* centred over the cache icon */
      .gcct-nocache .gcct-favlbl,.gcct-nocache .gcct-dtlbl,.gcct-nocache .gcct-ftflbl{visibility:hidden!important}
      .gcct-ftflbl{pointer-events:none!important}
      .gcct-ftflbl span{display:inline-block;transform:translateY(-50%);background:#d1242f;color:#fff;border:1.5px solid #fff;border-radius:999px;
        padding:0 6px;font:600 10px/14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.02em;box-shadow:0 1px 2px rgba(0,0,0,.35);white-space:nowrap}
      .gcct-typelbl{pointer-events:none!important;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px #fff,0 1px 2px rgba(0,0,0,.45)}
      .gcct-typelbl img{display:block;width:13px;height:13px;border-radius:50%;object-fit:contain}
      .gcct-typelbl b{display:flex;align-items:center;justify-content:center;width:13px;height:13px;border-radius:50%;color:#fff;
        font:700 8px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
      .gcct-nocache .gcct-typelbl{visibility:hidden!important}
      .gcct-dtlbl{pointer-events:none!important}
      .gcct-dtlbl span{display:inline-block;transform:translateX(-50%);color:#1f2328;white-space:nowrap;
        font:600 11px/14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
        -webkit-text-stroke:3px #fff;paint-order:stroke fill;text-shadow:0 0 1px #fff}
      .leaflet-pane .gcct-popup,.leaflet-pane .gcct-popup *{pointer-events:auto}
      .gcct-solved.gcct-ghost{background:transparent!important;border:0!important;box-shadow:none!important;opacity:0}
      .gcct-solved:hover{transform:scale(1.15)}
      .gcct-solved .ic{position:absolute;left:1px;top:1px;width:22px;height:22px;display:flex;align-items:center;justify-content:center;
        background:#fff;border:2px solid #fff;border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,.45);box-sizing:border-box;overflow:hidden}
            .gcct-solved .fb{display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:#336699;color:#fff;
        font:600 13px/1 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
            .gcct-solved .tick{position:absolute;left:-3px;bottom:-3px;width:12px;height:12px;border-radius:50%;background:#1f7a34;color:#fff;
        border:1.5px solid #fff;display:flex;align-items:center;justify-content:center;box-sizing:border-box}
      .gcct-solved svg{display:block;pointer-events:none}
      .gcct-solved.sm .ic{width:18px;height:18px;border-width:1.5px;box-shadow:0 1px 3px rgba(0,0,0,.4)}
      .gcct-solved.sm .fb{font-size:11px}
      .gcct-solved.fdm .ic{width:24px;height:24px}
      .gcct-solved.fdm.sm .ic{width:20px;height:20px}
      .gcct-solved .fb.fd{background:#ffd23f;border-radius:50%;box-shadow:inset 0 0 0 1.2px #8a6a00}
      .gcct-solved.dot .ic{width:11px;height:11px;border-width:1.5px;box-shadow:0 1px 2px rgba(0,0,0,.35)}
      .gcct-label{background:rgba(255,255,255,.96);border:1px solid ${ACCENT};border-radius:6px;box-shadow:0 1px 3px rgba(16,24,40,.15);
        padding:2px 8px;font:600 12.5px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;white-space:nowrap;color:#1f2328;width:auto!important;height:auto!important}

      /* Right-click popup: Leaflet's bubble, restyled to match the panel and dialogs */
      .gcct-popup .leaflet-popup-content-wrapper{border-radius:var(--r);box-shadow:var(--shadow);padding:1px;display:flow-root}
      .gcct-popup .leaflet-popup-content{margin:12px 14px 16px}
      .gcct-popup .leaflet-popup-tip{box-shadow:0 3px 8px rgba(16,24,40,.15)}
      .gcct-popup a.leaflet-popup-close-button,.gcct-popup a.leaflet-popup-close-button:visited{display:flex!important;align-items:center;justify-content:center;top:14px;right:10px;
        width:28px;height:28px;padding:0;border:0!important;border-radius:var(--rc);box-shadow:none!important;background:transparent!important;color:var(--muted)!important;
        text-decoration:none!important;opacity:1!important;font:18px/28px system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;text-align:center;transition:background .12s,color .12s}
      .gcct-popup a.leaflet-popup-close-button:hover,.gcct-popup a.leaflet-popup-close-button:focus-visible{background:var(--hover)!important;color:var(--ink)!important;outline:0}
      .gcct-popup a.leaflet-popup-close-button svg{display:block;flex:none}
      .gcct-pop{font:13.5px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:var(--ink)}
      .gcct-pop *{box-sizing:border-box}
      .gcct-pop .r{display:flex;justify-content:space-between;gap:8px;align-items:center}
      .gcct-pop .r.one{justify-content:flex-start;gap:10px;padding-right:38px}
      .gcct-pop .fmt{display:flex;align-items:center;gap:8px;cursor:pointer;padding:5px 8px;margin-left:-8px;border-radius:var(--rc);white-space:nowrap;user-select:none;transition:background .12s}
      .gcct-pop .fmt:hover{background:var(--soft)}
      .gcct-pop .fmt b{flex:none;min-width:52px;text-align:center;font:700 10.5px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;letter-spacing:.04em;color:var(--acc);background:var(--acc-bg);padding:0 7px;border-radius:999px}
      .gcct-pop code{display:inline-block;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:13.5px;color:var(--ink);background:none;padding:0}
      .gcct-pop button{height:auto;min-height:32px;margin:0;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;cursor:pointer;
        padding:5px 10px;border:1px solid var(--line2);border-radius:var(--rc);background:#fff;color:var(--ink);text-align:left;white-space:nowrap;transition:background .12s,border-color .12s}
      .gcct-pop button:hover{background:var(--soft);border-color:#aab3bd}
      .gcct-pop .r button{min-height:30px;padding:3px 8px;flex:none}
      .gcct-pop button{display:inline-flex;align-items:center;gap:8px}
      .gcct-pop button svg,.gcct-dlg button svg,.gcct .act svg,.gcct .x svg{flex:none;display:block}
      .gcct-pop .r button.ic{justify-content:center;width:32px;padding:0}
      .gcct-label svg{display:inline-block;vertical-align:-2px}
      .gcct-dlg .homeline{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
      .gcct-pop .snap{display:flex;align-items:center;gap:8px;margin:0 34px 8px 0;padding:6px 8px 6px 10px;border-radius:var(--rc);background:var(--acc-bg);color:var(--ink);font-size:13px}
      .gcct-pop .snap svg{flex:none;color:var(--acc)}
      .gcct-pop .snap .gcct-fav{color:var(--acc)}               /* blue in the popup; red on the map */
      .gcct-pop .snap .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .gcct-pop .snap a.gc{font-weight:700;color:var(--acc)!important;text-decoration:none;cursor:pointer!important;pointer-events:auto!important}
      .gcct-pop .snap a.gc:hover{text-decoration:underline}
      .gcct-pinlbl{pointer-events:none!important;width:auto!important;height:auto!important}
      .gcct-pinlbl .gcct-label{display:inline-block;transform:translateY(-100%)}
      /* The route window fits any screen: the list of caches and the route share the height there is,
         each scrolling on its own, and the buttons always stay in view. */
      /* … and when even that is too tight (a low window, a zoomed page), the whole window scrolls instead of cutting off the rest */
      .gcct-route .bd{display:flex;flex-direction:column;overflow-x:hidden;overflow-y:auto}
      .gcct-route .bd > *{flex:none}
      .gcct-route .rt-list{flex:1 1 0;min-height:84px;max-height:300px;overflow:auto;border:1px solid var(--line);border-radius:var(--rc);margin-bottom:10px}
      .gcct-route .rt-pv{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow-y:auto;overscroll-behavior:contain}
      .gcct-route .rt-pv > *{flex:none}
      .gcct-route .rt-pv .rt-tbl{max-height:none;overflow-x:auto;overflow-y:visible}
      .gcct-route .bd > .btns{position:static;margin-top:12px}
      @media (max-height:860px){ .gcct-route > .bd > .hint{display:none} .gcct-route .rt-h{margin-top:0} }
      @media (max-width:540px){ .gcct-route th,.gcct-route td{padding:4px!important} .gcct-route th{white-space:normal!important} .gcct-route td.rt-go{overflow-wrap:anywhere} .gcct-route td.mono{font-size:10.5px!important} .gcct-route .rt-desc{font-size:10.5px} }
      .gcct-route .rt-row{display:flex;flex-direction:column;gap:1px;padding:6px 10px;cursor:pointer;border-bottom:1px solid var(--line)}
      .gcct-route .rt-row:last-child{border-bottom:0}
      .gcct-route .rt-row:hover{background:var(--hover)}
      .gcct-route .rt-row.in{opacity:.55;cursor:default}
      .gcct-route .rt-row.on{background:var(--hover);box-shadow:inset 3px 0 0 var(--acc)}
      .gcct-cachelist .cl-list{max-height:none;flex:1 1 0;margin-bottom:0}
      .gcct-cachelist .cl-sum{margin:6px 0 8px}
      .gcct-cachelist .cl-row{position:relative;padding-right:40px}
      .gcct-cachelist .cl-row .rt-t{white-space:normal}
      .gcct-cachelist .cl-row.hov{background:#ffefb0;box-shadow:inset 4px 0 0 #d4a72c}
      .gcct-cachelist .cl-row.on{background:#ffdf73;box-shadow:inset 4px 0 0 #9a6700}
      .gcct-cachelist .cl-row.on.hov{background:#ffd75e}
      .gcct-cachelist .cl-row.on em.tag-owned,.gcct-cachelist .cl-row.hov em.tag-owned{background:#fff;box-shadow:0 0 0 1px #d4a72c inset}
      .gcct-glow{pointer-events:none!important;background:none!important;border:0!important;mix-blend-mode:multiply}
      .gcct-glow span{display:block;width:100%;height:100%;border-radius:50%;
        background:radial-gradient(circle closest-side,rgba(255,176,0,0) 12px,rgba(255,176,0,.8) 14px,rgba(255,176,0,.5) 22px,rgba(255,176,0,.2) 32px,rgba(255,176,0,0) 42px);
        animation:gcct-glow 1.8s ease-in-out infinite alternate}
      @keyframes gcct-glow{from{opacity:.65}to{opacity:1}}
      @media (prefers-reduced-motion:reduce){.gcct-glow span{animation:none}}
      .gcct-cachelist .cl-open{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--acc);cursor:pointer;padding:0}
      .gcct-cachelist .cl-open:hover{background:var(--hover)}
      .gcct-route .rt-t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
      .gcct-route .rt-m{font-size:12px;color:var(--muted)}
      .gcct-route em.tag{font-style:normal;font-size:11px;font-weight:600;padding:0 6px;border-radius:999px;margin-left:4px}
      .gcct-route em.tag-place{background:#dafbe1;color:#116329}
      .gcct-route em.tag-home{background:#fff8c5;color:#7d4e00}
      .gcct-route em.tag-addr{background:#ddf4ff;color:#0550ae}
      .gcct-route em.tag-abroad{background:#fbefff;color:#6639ba}
      .gcct-route .rt-full{display:inline-flex;align-items:center;gap:5px;margin-left:10px;font-size:13px;white-space:nowrap;cursor:pointer}
      .gcct-route .rt-full input{margin:0}
      .gcct-route .rt-pv-btns, .gcct-route .rt-edit-btns{flex-wrap:wrap;row-gap:8px}
      .gcct-route .rt-back{color:var(--muted)}
      .gcct-route .rt-back .rt-n{opacity:.6}
      .gcct-route .bd > .btns.rt-pv-btns{display:block;padding:10px 20px 12px}
      .gcct-route .rt-out-back{margin-top:0!important}
      .gcct-route .tabs{display:flex;gap:3px;margin:0 0 10px;padding:3px;border-radius:var(--rc);background:var(--soft)}
      .gcct-route .tabs button.tab{flex:1 1 0;min-width:0;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:32px;padding:4px 6px;border:0;border-radius:6px;
        background:transparent;box-shadow:none;color:var(--muted);font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .gcct-route .tabs button.tab:hover{background:rgba(255,255,255,.6);color:var(--ink)}
      .gcct-route .tabs button.tab.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(16,24,40,.12)}
      .gcct-route .rt-outpane{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}
      .gcct-route .rt-out-h{font-size:11.5px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin:0 0 6px}
      .gcct-route .rt-out{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--line)}
      .gcct-route .rt-out-l{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.25}
      .gcct-route .rt-out-l span{font-size:12px;color:var(--muted)}
      .gcct-route .rt-out-r{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
      .gcct-route .rt-out .rt-full{margin-left:2px;font-size:12.5px}
      .gcct-route .rt-out-l b{white-space:nowrap}
      .gcct-route .rt-act, .gcct-route .rt-out-back button{display:inline-flex;align-items:center;gap:6px}
      .gcct-route .rt-act{min-width:178px;justify-content:center}
      .gcct-route .rt-out-back{margin-top:10px;display:flex}
      .gcct-route .rt-out:last-of-type{border-bottom:0}
      .gcct-route .rt-bm{margin:8px 0 8px;padding:10px;border:1px solid var(--line);border-radius:8px;background:var(--hover)}
      .gcct-route .rt-bm-row{display:flex;gap:6px} .gcct-route .rt-grid{display:flex;margin:8px 0 0;white-space:normal}
      .gcct-route .rt-bm-row input{flex:1;min-width:0}
      .gcct-route .rt-bm-msg{margin:6px 0 0;font-size:12px;color:var(--muted)}
      .gcct-route .rt-bm-msg:empty{display:none}
      .gcct-route .rt-bm-msg a{color:var(--accent)}
      .gcct-route .rt-ic-place{color:#1a7f37;display:inline-flex;align-items:center;justify-content:center}
      .gcct-route .rt-sec{padding:6px 10px 4px;font-size:11.5px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:var(--muted);background:var(--soft);border-bottom:1px solid var(--line)}
      .gcct-route em.tag-pin{background:#fde7f1;color:#a3165b}
      .gcct-route em.tag-solved{background:#e8f0fa;color:#336699}
      .gcct-route em.tag-found{background:#dafbe1;color:#116329}
      .gcct-route em.tag-owned{background:#fff8c5;color:#7d4e00}
      .gcct-route .rt-h{margin:4px 0 6px;font-size:14px}
      .gcct-route .rt-sum{font-weight:400;color:var(--muted);font-size:13px;margin-left:6px}
      .gcct-route .rt-route{flex:1 1 0;min-height:64px;max-height:260px;margin:0 0 4px;padding-left:0;list-style:none;overflow:auto}
      .gcct-route .rt-n{flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:#8250df;color:#fff;font-size:11px;font-weight:700;margin-right:4px}
      .gcct-route .rt-route li{display:flex;align-items:center;gap:4px;padding:2px 0}
      .gcct-route .rt-route li .rt-t{flex:1}
      .gcct-route .rt-route li button{border:1px solid var(--line);background:#fff;border-radius:6px;width:26px;height:24px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
      .gcct-route .rt-route li button:disabled{opacity:.35;cursor:default}
      .gcct-route .rt-route li.gm{color:var(--muted)}
      .gcct-dlg.gcct-route{width:min(380px,calc(100vw - 20px))}
      .gcct-route th,.gcct-route td{padding:4px 5px!important} .gcct-route th{white-space:normal!important} .gcct-route td.rt-go{overflow-wrap:anywhere}
      .gcct-route td.mono{font-size:11px!important} .gcct-route .rt-desc{font-size:11px}
      .gcct-route .rt-gpx{display:inline-flex;align-items:center;gap:6px}
      .gcct-route .rt-go{cursor:pointer}
      .gcct-route .rt-ic{display:inline-block;width:18px;height:18px;vertical-align:-4px;margin-right:6px;object-fit:contain}
      .gcct-route .rt-ic-pin{color:#c52a7a;display:inline-flex;align-items:center;justify-content:center}
      .gcct-route .rt-ic-dot::before{content:"";display:block;width:10px;height:10px;margin:4px;border-radius:50%;background:#8c959f}
      .gcct-route .rt-go:hover b{text-decoration:underline}
      .gcct-route .rt-leg{color:var(--muted);font-size:11.5px;font-weight:400;white-space:nowrap}
      .gcct-route .rt-prof{margin:0 0 10px}
      .gcct-route .rt-calc{margin:0 0 10px;padding:8px 10px;border:1px solid var(--line);border-radius:var(--rc);background:color-mix(in srgb,#8250df 4%,#fff)}
      .gcct-route .rt-calc-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .gcct-route .rt-calc-row button{display:inline-flex;align-items:center;gap:6px}
      .gcct-route .rt-calc-row select{width:auto;flex:none;margin:0}
      .gcct-route .rt-calc-row svg{color:#8250df;flex:none}
      .gcct-route .rt-calc .hint{margin:6px 0 0}
      .gcct-route .rt-calc .btns{margin:8px 0 0;padding:0;border:0;background:none;position:static;box-shadow:none}
      .gcct-route .rt-calc-p{white-space:nowrap}
      .gcct-route .rt-calc-sum{margin-top:4px}
      .gcct-route .rt-calc-k{display:inline-block;width:16px;height:0;margin:0 4px 3px 2px;vertical-align:middle;border-top:4px solid #8250df}
      .gcct-route .rt-calc-k.k-bike{border-top-color:#1a7f37}
      .gcct-route .rt-calc-k.k-foot{border-top:4px solid #f5a000}
      .gcct-route .rt-calc-k.k-air{border-top:0;height:4px;width:20px;background:repeating-linear-gradient(90deg,#f5a000 0 5px,transparent 5px 8px)}
      .gcct-route .rt-calc-ask p{margin:6px 0}
      .gcct-route .rt-calc-ord{font-size:12px;line-height:1.7}
      .gcct-route .rt-calc-ord span{display:inline-block;min-width:16px;padding:0 3px;border-radius:8px;background:#8250df;color:#fff;font-size:11px;text-align:center;line-height:16px}
      .gcct-route .rt-calc-err{color:#cf222e}
      .gcct-route .rt-ok{display:inline-flex;align-items:center;gap:3px;margin-left:auto;padding:1px 8px 1px 6px;border-radius:10px;background:#dafbe1;color:#1a7f37;font-size:12px;font-weight:600}
      .gcct-route .rt-calc-row .rt-ok svg{color:#1a7f37}
      .gcct-route .rt-calc-time{font-size:11px}
      .gcct-route .rt-calc-opt{display:flex;align-items:center;gap:6px;margin-top:8px;font-size:13px;cursor:pointer}
      .gcct-route .rt-calc-opt input{margin:0}
      .gcct-route .rt-alpha input{flex:1;max-width:180px;accent-color:#8250df;padding:0;margin:0;border:0;background:none;box-shadow:none;height:auto;min-height:0}
      .gcct-route .rt-alpha span{min-width:34px;text-align:right;font-variant-numeric:tabular-nums}
      .gcct-route .rt-calc-opt select{width:auto;margin:0;padding:2px 6px}
      .gcct-route .rt-play{margin:0 0 10px}
      .gcct-route .rt-play button.on{background:color-mix(in srgb,#8250df 12%,#fff);border-color:#8250df;color:#6639ba}
      .gcct-route .rt-play-bar{width:100%;margin:8px 0 2px;accent-color:#8250df}
      .gcct-me{display:flex;align-items:center;justify-content:center;border-radius:50%;background:#f5a000;color:#fff;box-shadow:0 0 0 3px #fff,0 2px 6px rgba(0,0,0,.45)}
      .gcct-me svg{color:#fff}
      .gcct-me-bike{background:#1a7f37}
      .gcct-me-car{background:#8250df}
      .gcct-route .rt-calc-pk{display:inline-flex;width:14px;height:14px;margin:0 4px 0 2px;vertical-align:-2px;font-size:10px;box-shadow:none}
      .gcct-route .rt-prof button{display:inline-flex;align-items:center;gap:6px}
      .gcct-route .rt-prof button.on{background:color-mix(in srgb,#8250df 12%,#fff);border-color:#8250df;color:#6639ba}
      .gcct-route .rt-prof-svg{display:block;max-width:100%;margin:8px 0 4px;border:1px solid var(--line);border-radius:var(--rc);background:#fff;cursor:crosshair}
      .gcct-route .rt-prof-svg .ar{fill:#8250df;fill-opacity:.14}
      .gcct-route .rt-prof-svg .ln{fill:none;stroke:#8250df;stroke-width:1.6;vector-effect:non-scaling-stroke}
      .gcct-route .rt-prof-svg .st{stroke:#8250df;stroke-opacity:.35;stroke-dasharray:2 2;vector-effect:non-scaling-stroke}
      .gcct-route .rt-prof-svg .cur{stroke:#1f2328;stroke-width:1;vector-effect:non-scaling-stroke}
      .gcct-route .rt-prof-svg text{font:9px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;fill:#59636e}
      .gcct-route .rt-prof-svg .sn{text-anchor:middle;fill:#6639ba;font-weight:700}
      .gcct-route .rt-prof-svg .ax{text-anchor:end}
      .gcct-route .rt-climb{color:#6639ba;white-space:nowrap}
      .gcct-route .rt-climb:empty{display:none}
      .gcct-route .rt-prof-sum{font-size:12.5px;color:var(--ink)}
      .gcct-route .rt-prof-at{font-size:12.5px;color:#6639ba;font-weight:600;min-height:1.3em}
      .gcct-route .rt-tbl{max-height:420px;overflow:auto;border:1px solid var(--line);border-radius:var(--rc)}
      .gcct-route table{border-collapse:collapse;width:100%;font-size:12.5px}
      .gcct-route th{position:sticky;top:0;background:var(--soft);text-align:left;font-weight:600;padding:5px 6px;border-bottom:1px solid var(--line);white-space:nowrap}
      .gcct-route td{padding:5px 6px;border-bottom:1px solid var(--line);vertical-align:top}
      .gcct-route tr:last-child td{border-bottom:0}
      .gcct-route td.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;white-space:nowrap}
      .gcct-route .num{text-align:right;white-space:nowrap}
      .gcct-route .rt-desc{color:var(--muted);font-size:11.5px}
      .gcct-route .rt-note{margin-top:8px}
      .gcct-park{display:flex;align-items:center;justify-content:center;border-radius:4px;background:#0969da;color:#fff;font:700 12px/1 system-ui,sans-serif;box-shadow:0 0 0 2px #fff,0 1px 3px rgba(0,0,0,.4)}
      .gcct-park svg{color:#fff}
      .gcct-rtnum{pointer-events:none!important}
      .gcct-rtnum span{display:flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:#8250df;color:#fff;
        font:700 11px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;border:1.5px solid #fff;box-shadow:0 1px 2px rgba(0,0,0,.35);box-sizing:border-box}
      .gcct-pop .snap .pinname-t{cursor:text;border-bottom:1px dashed transparent}
      .gcct-pop .snap .pinname-t:hover{border-bottom-color:var(--acc)}
      .gcct-pop .snap input.pinname{width:100%;min-width:0;box-sizing:border-box;font:600 13px/1.3 inherit;color:var(--ink);background:#fff;border:1px solid var(--line);border-radius:6px;padding:2px 6px}
      .gcct-pop .snap i{font-style:normal;color:var(--muted);cursor:help}
      .gcct-pop .snap button.lnk{flex:none;min-height:0;padding:2px 6px;border:0;background:none;color:var(--acc);text-decoration:underline;font-size:12.5px;cursor:pointer}
      .gcct-pop .snap button.lnk:hover{background:rgba(9,105,218,.08)}
      .gcct-pop .acts{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px;padding-top:10px;border-top:1px solid var(--line)}`;
    document.head.appendChild(css);

    // Leaflet sizes popups between minWidth and maxWidth (default 300 px), which is too narrow for the
    // longest coordinate formats. Allow a wider popup; its content sets the actual width.
    // Our popup lives in its own pane above everything the site draws (on /play/map a WebGL layer can
    // lie above Leaflet's normal popup pane and would take the clicks).
    let popPane = 'popupPane';
    try {
      if (map.createPane) {
        const p = (map.getPane && map.getPane('gcctPopup')) || map.createPane('gcctPopup');
        p.style.zIndex = '1500';
        p.style.pointerEvents = 'none';
        popPane = 'gcctPopup';
      }
    } catch (e) { /* the normal popup pane */ }
    const POPUP_OPTS = { className: 'gcct-popup', maxWidth: 560, minWidth: 320, pane: popPane };
    // Same line icon for the popup's close button as everywhere else.
    map.on('popupopen', e => {
      const p = e.popup, b = p && (p._closeButton || (p._container && p._container.querySelector('.leaflet-popup-close-button')));
      if (b && p.options && /gcct-popup/.test(p.options.className || '')) b.innerHTML = icon('x', 16);
    });

    // --- Cursor coordinate readout -----------------------------------------
    let fmtIdx = Math.min(load('gcct.fmt', 0) | 0, FORMATS.length - 1);   // a former fixed-zone UTM choice becomes UTM
    let lastLL = map.getCenter();
    // Next format, skipping one that would show the same text at this point (e.g. "UTM" and "UTM 32"
    // when the automatic zone is 32), so every click visibly changes the coordinates.
    function nextFormat(ll, idx) {
      const now = FORMATS[idx][1](ll.lat, ll.lng);
      for (let i = 1; i <= FORMATS.length; i++) {
        const j = (idx + i) % FORMATS.length;
        if (FORMATS[j][2] && !zoneFits(ll.lng, FORMATS[j][2])) continue;     // a fixed zone that doesn't fit here
        if (FORMATS[j][1](ll.lat, ll.lng) !== now) return j;
      }
      return idx;
    }
    const COORD_LEFT = PLAY_MAP;
    const Coord = L.Control.extend({
      // Bottom left on /play/map, bottom right on /map.
      options: { position: COORD_LEFT ? 'bottomleft' : 'bottomright' },
      onAdd() {
        const d = L.DomUtil.create('div', 'gcct-coord leaflet-control');
        // The zoom level above the coordinates – type a number (or use the arrows) to zoom.
        d.innerHTML = `<div class="zrow"><label class="zlab"><span class="zl">${T('Zoom')}</span><input class="zin" type="number" step="1" inputmode="numeric"></label>`
 + `<span class="xh" role="button" title="${esc(T('Crosshair on/off – the coordinates are those under the cross'))}">${icon('cross', 13)}</span>`
          + `<span class="xc" role="button" title="${esc(T('Copy the coordinates'))}">${icon('copy', 13)}</span>`
          + `<span class="xm" role="button" title="${esc(T('The right-click menu here'))}">${icon('menu', 13)}</span>`
          + `<span class="cx" role="button" title="${esc(T('Hide the zoom and coordinates (show them again in Settings)'))}">${icon('x', 13)}</span></div><div class="ctext"></div>`;
        d.querySelector('.xh').onclick = e => { e.stopPropagation(); setCross(!crossOn); };
        // Copies the coordinates as shown (in the chosen format, without the format's name).
        d.querySelector('.xc').onclick = e => {
          e.stopPropagation();
          if (!crossOn) return;                                   // only with the crosshair on
          const b = e.currentTarget, [, fn] = FORMATS[fmtIdx], text = fn(lastLL.lat, lastLL.lng);
          const done = () => { b.classList.add('ok'); b.innerHTML = icon('check', 13); setTimeout(() => { b.classList.remove('ok'); b.innerHTML = icon('copy', 13); }, 1000); };
          const fallback = () => { const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;left:-9999px'; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (err) { /* ignore */ } t.remove(); };
          try { navigator.clipboard.writeText(text).then(done, fallback); } catch (err) { fallback(); }
        };
        // The right-click menu at the cross – set a point exactly with the crosshair, then open the menu.
        d.querySelector('.xm').onclick = e => { e.stopPropagation(); if (!crossOn) return; openCoordPopup(crossLL()); };
        d.querySelector('.cx').onclick = e => { e.stopPropagation(); if (api.setCoordsVisible) api.setCoordsVisible(false); };
        L.DomEvent.disableClickPropagation(d);
        L.DomEvent.disableScrollPropagation(d);
        const c = d.querySelector('.ctext'), zi = d.querySelector('.zin');
        c.title = T('Click to switch coordinate format');
        zi.title = T('Zoom level – type a number to zoom');
        c.onclick = () => { fmtIdx = nextFormat(lastLL, fmtIdx); save('gcct.fmt', fmtIdx); updCoord(); };
        const go = () => {
          const v = Number(String(zi.value).replace(',', '.'));
          if (!isFinite(v)) { updZoom(); return; }
          const min = map.getMinZoom ? map.getMinZoom() : 0, max = map.getMaxZoom ? map.getMaxZoom() : 22;
          map.setZoom(Math.max(min, Math.min(max, Math.round(v))));
        };
        zi.addEventListener('change', go);
        zi.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); go(); zi.blur(); } if (e.key === 'Escape') { updZoom(); zi.blur(); } });
        return d;
      },
    });
    const coordCtl = new Coord().addTo(map);
    function updCoord() {
      const [, fn] = FORMATS[fmtIdx], name = fmtName(fmtIdx, lastLL);
      coordCtl.getContainer().querySelector('.ctext').textContent = `${name}: ${fn(lastLL.lat, lastLL.lng)}`;
    }
    function updZoom() {
      const zi = coordCtl.getContainer().querySelector('.zin');
      if (!zi || document.activeElement === zi) return;          // don't overwrite what you are typing
      const z = map.getZoom();
      zi.value = Number.isInteger(z) ? z : z.toFixed(1);
      if (map.getMinZoom) zi.min = map.getMinZoom();
      if (map.getMaxZoom && isFinite(map.getMaxZoom())) zi.max = map.getMaxZoom();
    }
    // The coordinates are those under the mouse; when the map moves or zooms by itself (from a list, a
    // search, the buttons) they follow: the point now under the mouse, or the middle when the mouse is elsewhere.
    let lastPt = null;
    // Crosshair (the small button in the coordinate box, off by default): a cross in the middle of the map, and the coordinates are
    // then those under the cross – move the map to read them, also on a touch screen.
    let crossOn = !!load('gcct.cross', false), crossEl = null;
    function applyCross() {
      if (crossOn && !crossEl) {
        crossEl = document.createElement('div');
        crossEl.className = 'gcct-cross';
        crossEl.innerHTML = '<svg viewBox="0 0 40 40" width="40" height="40"><path d="M20 2v14M20 24v14M2 20h14M24 20h14" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M20 2v14M20 24v14M2 20h14M24 20h14" stroke="#d0021b" stroke-width="2" stroke-linecap="round"/><circle cx="20" cy="20" r="1.8" fill="#d0021b" stroke="#fff" stroke-width="1"/></svg>';
        map.getContainer().appendChild(crossEl);
      }
      // Shown only while the coordinate box is: closing the box hides the cross, reopening it brings it back.
      let boxShown = true;
      try { boxShown = coordCtl.getContainer().style.display !== 'none'; } catch (e) { /* not there yet */ }
      if (crossEl) crossEl.style.display = crossOn && boxShown ? '' : 'none';
      try {
        const cc = coordCtl.getContainer(), xb = cc.querySelector('.xh'), xc = cc.querySelector('.xc');
        if (xb) xb.classList.toggle('on', crossOn);
        if (xc) { xc.classList.toggle('off', !crossOn); xc.title = T(crossOn ? 'Copy the coordinates under the cross' : 'Copy the coordinates – turn on the crosshair first'); }
        const xm = cc.querySelector('.xm');
        if (xm) { xm.classList.toggle('off', !crossOn); xm.title = T(crossOn ? 'The right-click menu at the cross' : 'The right-click menu – turn on the crosshair first'); }
      } catch (e) { /* not there yet */ }
      if (typeof syncShowBtn === 'function') try { syncShowBtn(); } catch (e) { /* not ready */ }
      if (crossOn) { lastPt = null; try { lastLL = crossLL(); updCoord(); } catch (e) { /* not ready */ } }
    }
    function setCross(on) { crossOn = !!on; save('gcct.cross', crossOn); applyCross(); }
    applyCross();
    window.__gcctCrossSync = () => { try { applyCross(); } catch (e) { /* ignore */ } };
    const crossShown = () => crossOn && !!crossEl && crossEl.style.display !== 'none';
    // The point exactly under the cross, from where it is on the screen – the map's middle as Leaflet knows
    // it can be off when the page has changed the map's size without telling Leaflet.
    function crossLL() {
      try {
        if (crossEl && crossEl.style.display !== 'none') {
          const r = crossEl.getBoundingClientRect(), m = map.getContainer().getBoundingClientRect();
          if (r.width) return map.containerPointToLatLng(L.point(r.left + r.width / 2 - m.left, r.top + r.height / 2 - m.top));
        }
      } catch (e) { /* the middle, then */ }
      return map.getCenter();
    }
    map.on('mousemove', e => { if (crossShown()) return; lastLL = e.latlng; lastPt = e.containerPoint || null; updCoord(); });
    map.on('mouseout', () => { lastPt = null; });
    map.on('zoomend', () => { const zi = coordCtl.getContainer().querySelector('.zin'); if (zi && document.activeElement === zi) zi.blur(); });
    const followView = () => {
      try { lastLL = lastPt && !crossShown() ? map.containerPointToLatLng(lastPt) : crossShown() ? crossLL() : map.getCenter(); updCoord(); } catch (e) { /* not ready */ }
      try { updZoom(); } catch (e) { /* not ready */ }
    };
    ['zoom', 'move', 'zoomend', 'moveend'].forEach(ev => map.on(ev, followView));
    updCoord();
    updZoom();

    // --- Helpers -----------------------------------------------------------
    const pins = [];                 // pins on the map – right-clicking one snaps to it, like to a cache
    // Pins and their name labels are only shown from zoom 12 (further out they would clutter the map).
    const PIN_MIN_ZOOM = 12;
    function showPin(m) {
      const hide = map.getZoom() < PIN_MIN_ZOOM;
      [m, m.__label].forEach(l => { const el = l && (l.getElement ? l.getElement() : l._path || l._icon); if (el) el.style.display = hide ? 'none' : ''; });
      try { if (m.setStyle) m.setStyle({ opacity: hide ? 0 : 1, fillOpacity: hide ? 0 : 1 }); } catch (e) { /* ignore */ }
    }
    map.on('zoomend', () => pins.forEach(showPin));
    function pin(ll, color = ACCENT) {
      const m = L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 }).addTo(tools);
      pins.push(m);
      setTimeout(() => showPin(m), 0);
      m.bindPopup(() => coordPopup(m.getLatLng(), m.__pin ? { kind: 'pin', marker: m, clicked: m.getLatLng(), ll: m.getLatLng() } : null), POPUP_OPTS);
      return m;
    }
    // Named pins (set from the popup or the place search): a name label beside them, remembered for this
    // browser session (sessionStorage), and exportable as GPX waypoints – one pin or all of them.
    const PIN_KEY = 'gcct.pins';
    let pinRecs = [];
    try { pinRecs = JSON.parse(sessionStorage.getItem(PIN_KEY) || '[]') || []; } catch (e) { pinRecs = []; }
    const savePins = () => { try { sessionStorage.setItem(PIN_KEY, JSON.stringify(pinRecs)); } catch (e) { /* blocked */ } };
    const pinLabelHtml = name => `${icon('pin', 12)} ${esc(name)}`;
    function namedPin(ll, name, rec) {
      if (!rec) {
        let n = pinRecs.length + 1;
        while (pinRecs.some(r => r.name === T('Pin {n}', { n }))) n++;
        rec = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), name: name || T('Pin {n}', { n }), t: new Date().toISOString() };
        pinRecs.push(rec); savePins();
      }
      const m = pin(L.latLng(rec.lat, rec.lng));
      m.__pin = rec;
      m.__label = pinLabel(L.latLng(rec.lat, rec.lng), pinLabelHtml(rec.name));
      showPin(m);
      return m;
    }
    function removePin(m) {
      tools.removeLayer(m);
      if (m.__label) tools.removeLayer(m.__label);
      if (m.__pin) { pinRecs = pinRecs.filter(r => r.id !== m.__pin.id); savePins(); }
    }
    function renamePin(m, name) {
      if (!m.__pin) return;
      m.__pin.name = name.trim() || m.__pin.name;
      savePins();
      // the route first: a hitch in redrawing the label must not leave the old name in the route
      try { pinRenamedInRoute(m.__pin.id, m.__pin.name, m.__pin); } catch (e) { console.error('[gcct] pin rename in route', e); }
      try { if (m.__label) { tools.removeLayer(m.__label); m.__label = pinLabel(m.getLatLng(), pinLabelHtml(m.__pin.name)); showPin(m); } } catch (e) { console.error('[gcct] pin label', e); }
    }
    const xmlEsc = t => String(t).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
    function downloadGpx(recs, fileName) {
      const wpts = recs.map(r => `  <wpt lat="${r.lat}" lon="${r.lng}">\n    <time>${r.t || new Date().toISOString()}</time>\n    <name>${xmlEsc(r.name)}</name>\n    <sym>Pin, Blue</sym>\n  </wpt>`).join('\n');
      const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Geocaching Map – Custom Tile Layers" xmlns="http://www.topografix.com/GPX/1/1">\n${wpts}\n</gpx>\n`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([gpx], { type: 'application/gpx+xml' }));
      a.download = fileName;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }
    const safeName = t => String(t).replace(/[^\p{L}\p{N}._ -]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'pin';
    function label(ll, html) {
      return L.marker(ll, { interactive: false, clickable: false, icon: L.divIcon({ className: 'gcct-label', html, iconSize: null, iconAnchor: [-10, 10] }) }).addTo(tools);
    }
    // A pin's name: above and to the right of the pin.
    function pinLabel(ll, html) {
      const m = L.marker(ll, { interactive: false, clickable: false, icon: L.divIcon({ className: 'gcct-pinlbl', html: `<span class="gcct-label">${html}</span>`, iconSize: null, iconAnchor: [-6, 5] }) }).addTo(tools);
      pinLabels.add(m);
      m.on('remove', () => pinLabels.delete(m));
      setTimeout(() => { try { placePinLabel(m); } catch (e) { /* not ready */ } }, 0);
      return m;
    }
    // A pin's name never lies on a geocache: its icon, nor its ♥, D/T or FTF label. Tried beside the pin –
    // right, left, above, below, then a little further out – the first free spot wins.
    const pinLabels = new Set();
    function placePinLabel(m) {
      const el = m.getElement ? m.getElement() : m._icon, sp = el && el.firstElementChild;
      if (!el || !sp || el.style.display === 'none') return;
      let p;
      try { p = map.latLngToLayerPoint(m.getLatLng()); } catch (e) { return; }
      const w = sp.offsetWidth, h = sp.offsetHeight;
      if (!w || !h) return;
      const ICON = 13, labelsOn = map.getZoom() >= FAV_MIN_ZOOM;
      const favS = api.favSettings ? api.favSettings() : { show: false }, dtS = api.dtSettings ? api.dtSettings() : { show: false }, ftfS = api.ftfSettings ? api.ftfSettings() : { show: false };
      const circles = [[p, 9]], rects = [], R = 80 + w;
      CACHE_INFO.forEach(i2 => [i2.posted, i2.solved ? i2.corrected : null].forEach(q => {
        if (!q) return;
        let c; try { c = map.latLngToLayerPoint(L.latLng(q.lat, q.lng)); } catch (e) { return; }
        if (Math.abs(c.x - p.x) > R || Math.abs(c.y - p.y) > R) return;
        circles.push([c, ICON]);
        if (!labelsOn) return;
        if (favS.show && i2.fav != null && i2.fav >= (favS.min ?? 10)) { const fw = 14 + 7 * String(i2.fav).length; rects.push([c.x - fw / 2, c.y - 31, c.x + fw / 2, c.y - 13]); }
        if (dtS.show && i2.diff != null && i2.terr != null) { const dw = 7 * `${i2.diff}/${i2.terr}`.length + 4; rects.push([c.x - dw / 2, c.y + 12, c.x + dw / 2, c.y + 28]); }
        if (ftfS.show && i2.neverFound === true && i2.found !== true) rects.push([c.x + 4, c.y - 8, c.x + 36, c.y + 8]);
      }));
      // the other pins' names, where already placed
      pinLabels.forEach(o => { if (o !== m && o.__at) rects.push(o.__at); });
      const free = (x, y) => { const r = [p.x + x, p.y + y, p.x + x + w, p.y + y + h];
        return circles.every(([c, rad]) => Math.hypot(Math.max(r[0] - c.x, 0, c.x - r[2]), Math.max(r[1] - c.y, 0, c.y - r[3])) >= rad + 2)
          && rects.every(q => r[2] + 2 <= q[0] || q[2] + 2 <= r[0] || r[3] + 2 <= q[1] || q[3] + 2 <= r[1]); };
      let at = null;
      for (let g = 0; g <= 60 && !at; g += 6) {
        const tries = [[6 + g, -5], [6 + g, -h + 5], [6 + g, -h / 2], [-6 - w - g, -5], [-6 - w - g, -h + 5], [-6 - w - g, -h / 2],
          [-w / 2, -h - 8 - g], [-w / 2, 8 + g], [6, -h - 4 - g], [6, 4 + g], [-w - 6, -h - 4 - g], [-w - 6, 4 + g]];
        for (const [x, y] of tries) if (free(x, y)) { at = [x, y]; break; }
      }
      if (!at) at = [6, -5];
      el.style.marginLeft = `${Math.round(at[0])}px`;
      el.style.marginTop = `${Math.round(at[1])}px`;
      m.__at = [p.x + at[0], p.y + at[1], p.x + at[0] + w, p.y + at[1] + h];
    }
    const placePinLabels = timed('placePinLabels', () => { pinLabels.forEach(o => (o.__at = null)); pinLabels.forEach(o => { try { placePinLabel(o); } catch (e) { /* not ready */ } }); });
    map.on('zoomend moveend', () => setTimeout(placePinLabels, 0));
    setInterval(() => { if (pinLabels.size) placePinLabels(); }, 2000);     // caches come in after a move
    // Circles are drawn as 180-point polygons computed on the sphere (no line simplification). That avoids L.circle,
    // whose signature differs between Leaflet 0.7 and 1.x, and is exact at any latitude.
    const circles = [];
    function geoCircle(ll, r, style) {
      const c = L.latLng(ll), pts = [];
      for (let b = 0; b < 360; b += 2) pts.push(projectPoint(c, b, r));
      return L.polygon(pts, Object.assign({ interactive: false, clickable: false, smoothFactor: 0, lineJoin: 'round' }, style));
    }
    function circle161(ll) {
      const c = L.latLng(ll);
      const poly = geoCircle(c, 161, { color: '#d00', weight: 2, opacity: 0.9, fillColor: '#d00', fillOpacity: 0.1 }).addTo(tools);
      const dot = L.circleMarker(c, { radius: 3, color: '#d00', weight: 1, fillOpacity: 1, interactive: false, clickable: false }).addTo(tools);
      circles.push({ c, poly, dot });
      return poly;
    }
    // Remove the circle whose centre is closest to ll, if ll lies inside it.
    function removeCircleAt(ll) {
      let best = -1, bd = Infinity;
      circles.forEach((o, i) => { const d = o.c.distanceTo(ll); if (d <= 161 && d < bd) { bd = d; best = i; } });
      if (best < 0) return false;
      const [o] = circles.splice(best, 1);
      tools.removeLayer(o.poly);
      tools.removeLayer(o.dot);
      return true;
    }
    function copy(text, btn) {
      navigator.clipboard.writeText(text).then(() => {
        const old = btn.innerHTML; btn.innerHTML = icon('check', 16); setTimeout(() => (btn.innerHTML = old), 1000);
      });
    }

    // --- Right-click / pin popup ------------------------------------------
    function coordPopup(ll, snap) {
      const box = document.createElement('div');
      box.className = 'gcct-pop';
      if (snap) {
        // Snapped to a geocache: say which, and offer the point that was actually clicked.
        const nm = String(snap.name || '').replace(snap.code || '\u0000', '').replace(/^[\s·:–-]+/, '').trim();
        const sn = document.createElement('div');
        sn.className = 'snap';
        sn.innerHTML = snap.kind === 'pin' ? `${icon('pin', 15)}<span class="t">${snap.marker && snap.marker.__pin ? `<b class="pinname-t" title="${esc(T('Click to rename'))}">${esc(snap.marker.__pin.name)}</b>` : `<b>${esc(T('Your pin'))}</b>`}</span>` : `${icon('pin', 15)}<span class="t">${snap.code ? `<a class="gc gcct-gc" href="https://www.geocaching.com/geocache/${encodeURIComponent(snap.code)}" target="_blank" rel="noopener" title="${esc(T('Open the cache page'))}">${esc(snap.code)}</a>` : `<b>${esc(T('Geocache'))}</b>`}${nm ? ' · ' + esc(nm) : ''}${(() => { const fv = snap.code && (CACHE_INFO.get(snap.code) || {}).fav; return fv != null ? ` <span class="gcct-favn" title="${esc(T('Favourite points'))}"><span class="gcct-fav">♥</span> ${fv}</span>` : ''; })()}${snap.approx ? ` <i title="${esc(T('Estimated from the cache icon – can be a few metres off.'))}">≈</i>` : ''}</span>`;
        const use = document.createElement('button');
        use.type = 'button'; use.className = 'lnk'; use.textContent = T('Use clicked point');
        use.onclick = e => { e.stopPropagation(); openCoordPopup(snap.clicked, false); };
        sn.appendChild(use);
        box.appendChild(sn);
        // The pin's name: click it to rename (Enter or clicking elsewhere keeps it, Esc cancels).
        const pt = sn.querySelector('.pinname-t');
        if (pt) pt.addEventListener('click', e => {
          e.stopPropagation();
          const inp = document.createElement('input');
          inp.className = 'pinname'; inp.title = T('Pin name'); inp.value = snap.marker.__pin.name;
          ['mousedown', 'click', 'dblclick', 'contextmenu'].forEach(ev => inp.addEventListener(ev, x => x.stopPropagation()));
          let done = false;
          const finish = keep => {
            if (done) return; done = true;
            if (keep) renamePin(snap.marker, inp.value);
            pt.textContent = snap.marker.__pin.name;
            inp.replaceWith(pt);
          };
          inp.addEventListener('keydown', x => { x.stopPropagation(); if (x.key === 'Enter') finish(true); else if (x.key === 'Escape') finish(false); });
          inp.addEventListener('blur', () => finish(true));
          pt.replaceWith(inp);
          inp.focus(); inp.select();
        });
      }
      // One line with the coordinates, always opening in DMM; click it to switch notation / system.
      const r = document.createElement('div');
      r.className = 'r one';
      const line = document.createElement('span');
      line.className = 'fmt';
      line.title = T('Click to switch coordinate format');
      let popIdx = 0;                                  // 0 = DMM
      // Room for the longest format at this point (monospace, so 1ch per character).
      const widest = Math.max(...FORMATS.map(([, fn]) => fn(ll.lat, ll.lng).length));
      const show = () => {
        const [, fn] = FORMATS[popIdx], name = fmtName(popIdx, ll);
        line.innerHTML = `<b>${name}</b><code style="min-width:${widest}ch">${fn(ll.lat, ll.lng)}</code>`;
      };
      line.onclick = e => {
        e.stopPropagation();
        popIdx = nextFormat(ll, popIdx);
        show();
      };
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = icon('copy', 16); b.title = T('Copy to clipboard'); b.className = 'ic';
      b.onclick = () => copy(FORMATS[popIdx][1](ll.lat, ll.lng), b);
      show();
      r.appendChild(line);
      r.appendChild(b);
      box.appendChild(r);
      const acts = document.createElement('div');
      acts.className = 'acts';
      const btn = (ico, t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = icon(ico, 16) + `<span>${esc(t)}</span>`; b.onclick = () => { map.closePopup(); fn(); }; acts.appendChild(b); };
      if (snap && snap.kind === 'pin') {
        btn('x', T('Remove pin'), () => removePin(snap.marker));
        if (snap.marker.__pin) btn('download', T('Download GPX'), () => downloadGpx([snap.marker.__pin], safeName(snap.marker.__pin.name) + '.gpx'));
      } else btn('pin', T('Pin'), () => namedPin(ll, snap && snap.code ? snap.code + (snap.name ? ' ' + String(snap.name).replace(snap.code, '').replace(/^[\s·:–-]+/, '').trim() : '') : null));
      if (pinRecs.length) btn('download', T('All pins as GPX ({n})', { n: pinRecs.length }), () => downloadGpx(pinRecs, `pins-${fileStamp()}.gpx`));
      const st = snap && snap.kind === 'pin' && snap.marker && snap.marker.__pin ? { key: 'p:' + snap.marker.__pin.id, kind: 'pin', name: snap.marker.__pin.name, lat: snap.marker.__pin.lat, lng: snap.marker.__pin.lng }
        : snap && snap.code ? { key: 'c:' + snap.code, kind: 'cache', code: snap.code, name: (CACHE_INFO.get(snap.code) || {}).name || snap.name || '', lat: ll.lat, lng: ll.lng } : null;
      // with a route under way: add this pin or geocache to it (this is how stops are added from the map)
      // (a route under way: only "Add to route" – "Route from here" is for starting a new route, with none under way)
      if (route.length && st && !route.some(r => r.key === st.key))
        btn('route', T('Add to route'), () => { if (addStop(st)) toast(T('Added to the route: {name}', { name: st.kind === 'cache' ? st.code : st.name })); });
      // a new route starting at this pin or geocache – or at a new pin here – with the route window open to add the rest
      if (!route.length) btn('route', T('Route from here'), () => {
        let first = st;
        if (!first) { const m = namedPin(ll, null), r = m.__pin; first = { key: 'p:' + r.id, kind: 'pin', name: r.name, lat: r.lat, lng: r.lng }; }
        if (routeOpen()) api.closeDialog();
        route = [];
        addStop(first);
        openRoute();
      });
      btn('compass', T('Project…'), () => projectFrom(ll));
      if (circles.some(o => o.c.distanceTo(ll) <= 161)) btn('x', T('Remove circle'), () => removeCircleAt(ll));
      else btn('ring', T('161 m circle'), () => circle161(ll));
      btn('ruler', T('Measure from here'), () => { setMode('measure'); addMeasurePoint(ll); });
      btn('person', 'Google Street View', () => window.open(`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}`, '_blank', 'noopener'));
      btn('home', T('Set as home'), () => setHome({ lat: ll.lat, lng: ll.lng, name: fmtDMM(ll.lat, ll.lng) }));
      box.appendChild(acts);
      return box;
    }
    // The pin nearest the clicked point, within snapping reach (pixels), or null.
    function nearestPin(ll) {
      try {
        for (let i = pins.length - 1; i >= 0; i--) if (!tools.hasLayer || !tools.hasLayer(pins[i])) pins.splice(i, 1);
        if (map.getZoom() < PIN_MIN_ZOOM) return null;          // hidden this far out
        const at = map.latLngToContainerPoint(ll);
        let best = null, bd = Infinity;
        pins.forEach(m => { const pt = map.latLngToContainerPoint(m.getLatLng()), d = Math.hypot(pt.x - at.x, pt.y - at.y); if (d <= SNAP_PX && d < bd) { bd = d; best = m; } });
        return best ? { m: best, d: bd } : null;
      } catch (e) { return null; }
    }
    function openCoordPopup(clicked, allowSnap = true) {
      // A pin you have set wins when it is at least as near as any cache.
      const pn = allowSnap ? nearestPin(clicked) : null;
      if (pn) {
        const cc = nearestCache(clicked), at = map.latLngToContainerPoint(clicked);
        const cd = cc ? Math.hypot(map.latLngToContainerPoint(cc.ll).x - at.x, map.latLngToContainerPoint(cc.ll).y - at.y) : Infinity;
        if (pn.d <= cd) {
          const ll = pn.m.getLatLng();
          L.popup(POPUP_OPTS).setLatLng(ll).setContent(coordPopup(ll, { clicked, kind: 'pin', marker: pn.m, ll })).openOn(map);
          return;
        }
      }
      const c = allowSnap ? nearestCache(clicked) : null;
      // Position only estimated from the icon (e.g. your own caches, which the site's search leaves out):
      // read the exact posted / corrected coordinates from the cache page first – waiting briefly, so the
      // popup is drawn once. If the page is slow, the open popup is updated in place.
      if (c && c.code && c.approx && !pageCoordsTried.has(c.code)) {
        let shown = null;
        const timer = setTimeout(() => { shown = show(c); }, 700);
        fetchPageCoords(c.code).then(ok => {
          const n = ok ? nearestCache(clicked) : null, use = n && n.code === c.code ? n : c;
          if (!shown) { clearTimeout(timer); show(use); }
          else if (use !== c && map.hasLayer(shown)) shown.setLatLng(use.ll).setContent(coordPopup(use.ll, Object.assign({ clicked }, use)));
        });
        return;
      }
      show(c);
      function show(s) {
        const p = s ? s.ll : clicked;
        return L.popup(POPUP_OPTS).setLatLng(p).setContent(coordPopup(p, s && Object.assign({ clicked }, s))).openOn(map);
      }
    }
    // Setting: on /play/map the site's own right-click menu instead of ours.
    const siteMenu = () => !!(api.siteRightClick && api.siteRightClick()) && /^\/play\//i.test(location.pathname);
    map.on('contextmenu', e => {
      if (siteMenu()) return;
      L.DomEvent.preventDefault(e.originalEvent);
      openCoordPopup(e.latlng);
    });
    // /play/map opens its own menu (Log, Add to a list, GPX …) on a right-click. Catch the right button
    // on the window, before the site's handlers, and open only our popup – on both maps alike.
    const rightClickOnMap = e => {
      const root = map.getContainer(), tgt = e.target;
      return root.contains(tgt) && !(tgt.closest && tgt.closest('.leaflet-popup, .leaflet-control-container, .gcct-dock, .gcct-coord, .gcct-dlg'));
    };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick'].forEach(type => window.addEventListener(type, e => {
      if (e.button === 2 && !siteMenu() && rightClickOnMap(e)) e.stopImmediatePropagation();
    }, true));
    window.addEventListener('contextmenu', e => {
      if (siteMenu() || !rightClickOnMap(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      try { openCoordPopup(map.mouseEventToLatLng(e)); } catch (err) { console.error('[gcct] right-click failed', err); }
    }, true);

    // Projection: a dialog in the same style as the layer editor, with a live preview on the map.
    const PROJ_UNITS = { m: 1, km: 1000, ft: 0.3048 };
    function projectFrom(ll) {
      const d = api.openDialog(T('Project a waypoint'), `
        <form autocomplete="off" onsubmit="return false">
          <label class="f"><span class="l">${T('From')}</span><input name="from" value="${esc(fmtDMM(ll.lat, ll.lng))}">
            <span class="h">${T('Any coordinate format works. Filled in with the point you clicked.')}</span></label>
          <div class="row3">
            <label class="f"><span class="l">${T('Bearing')}</span><span class="sfx"><input name="brg" inputmode="decimal" placeholder="0–360"><i>°</i></span></label>
            <label class="f"><span class="l">${T('Distance')}</span><input name="dist" inputmode="decimal" placeholder="250"></label>
            <label class="f"><span class="l">${T('Unit')}</span><select name="unit"><option value="m">m</option><option value="km">km</option><option value="ft">ft</option></select></label>
          </div>
        </form>
        <div class="result empty"><span class="k">${T('Waypoint')}</span><code>–</code><button type="button" class="ic" data-a="copy" title="${T('Copy to clipboard')}">${icon('copy', 16)}</button></div>
        <div class="status"></div>
        <div class="btns"><span class="sp"></span><button data-a="cancel">${T('Cancel')}</button><button class="primary" data-a="ok">${T('Project')}</button></div>`, { small: true });
      const F = d.querySelector('form').elements, res = d.querySelector('.result'), out = res.querySelector('code');
      const statusEl = d.querySelector('.status'), okB = d.querySelector('[data-a=ok]'), copyB = d.querySelector('[data-a=copy]');
      F.unit.value = PROJ_UNITS[load('gcct.projUnit', 'm')] ? load('gcct.projUnit', 'm') : 'm';
      const num = v => (String(v).trim() === '' ? NaN : Number(String(v).trim().replace(',', '.')));
      let from = null, dest = null, brg = NaN, dist = NaN, prev = [];
      const clearPrev = () => { prev.forEach(l => map.removeLayer(l)); prev = []; };
      function update() {
        const p = parseCoord(F.from.value);
        from = p ? L.latLng(p[0], p[1]) : null;
        brg = num(F.brg.value);
        dist = num(F.dist.value) * PROJ_UNITS[F.unit.value];
        let err = '';
        if (!from) err = T('The starting point is not a coordinate I understand.');
        else if (F.brg.value.trim() && !(brg >= 0 && brg <= 360)) err = T('The bearing must be a number from 0 to 360.');
        else if (F.dist.value.trim() && !(dist > 0)) err = T('The distance must be a number greater than 0.');
        statusEl.textContent = err;
        statusEl.className = 'status' + (err ? ' err' : '');
        dest = !err && brg >= 0 && brg <= 360 && dist > 0 ? L.latLng(projectPoint(from, brg, dist)) : null;
        out.textContent = dest ? fmtDMM(dest.lat, dest.lng) : '–';
        res.classList.toggle('empty', !dest);
        okB.disabled = copyB.disabled = !dest;
        clearPrev();
        if (dest) prev = [
          L.polyline([from, dest], { color: ACCENT, weight: 2, opacity: 0.7, dashArray: '4 4', interactive: false, clickable: false }),
          L.circleMarker(dest, { radius: 6, color: '#fff', weight: 2, fillColor: ACCENT, fillOpacity: 0.6, interactive: false, clickable: false }),
        ].map(l => l.addTo(map));
      }
      function go() {
        if (!dest) return;
        save('gcct.projUnit', F.unit.value);
        const a = from, b = dest, label_ = `${brg}° / ${fmtDist(dist)}`;
        api.closeDialog();
        L.polyline([a, b], { color: ACCENT, weight: 2, dashArray: '4 4' }).addTo(tools);
        pin(a, '#666');
        pin(b).openPopup();
        label(b, label_);
        if (!map.getBounds().contains(b)) map.panTo(b);
      }
      d._onClose = clearPrev;
      ['from', 'brg', 'dist'].forEach(n => { F[n].oninput = update; F[n].onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } }; });
      F.unit.onchange = update;
      okB.onclick = go;
      copyB.onclick = () => dest && copy(fmtDMM(dest.lat, dest.lng), copyB);
      d.querySelector('[data-a=cancel]').onclick = api.closeDialog;
      update();
      setTimeout(() => F.brg.focus(), 0);
    }

    // --- Modes: measure / 161 m circles -----------------------------------
    let mode = null, mLine = null, mPts = [], mLabel = null;
    const btns = {};

    function setMode(m) {
      if (mode === 'measure') finishMeasure();
      mode = mode === m ? null : m;
      Object.entries(btns).forEach(([k, a]) => a.classList.toggle('active', k === mode));
      map.getContainer().classList.toggle('gcct-crosshair', !!mode);
      mode ? map.doubleClickZoom.disable() : map.doubleClickZoom.enable();
    }
    function addMeasurePoint(ll) {
      mPts.push(ll);
      if (!mLine) mLine = L.polyline([], { color: ACCENT, weight: 3, dashArray: '6 4' }).addTo(tools);
      mLine.setLatLngs(mPts);
      L.circleMarker(ll, { radius: 4, color: ACCENT, fillOpacity: 1, interactive: false, clickable: false }).addTo(tools);
      let total = 0;
      for (let i = 1; i < mPts.length; i++) total += L.latLng(mPts[i - 1]).distanceTo(mPts[i]);
      let html = `Σ ${fmtDist(total)}`;
      if (mPts.length > 1) {
        const a = mPts[mPts.length - 2];
        html += ` · ${fmtDist(L.latLng(a).distanceTo(ll))} @ ${bearing(a, ll).toFixed(0)}°`;
      }
      if (mLabel) tools.removeLayer(mLabel);
      mLabel = label(ll, html);
    }
    function finishMeasure() { mLine = null; mPts = []; mLabel = null; }

    // Tool clicks are caught on the map element itself (capture phase), before the site's
    // own click handling (cache popups, UTFGrid) can swallow them. Drags are ignored.
    const mapEl = map.getContainer();
    let down = null;
    const inUi = t => t.closest && t.closest('.leaflet-control, .leaflet-popup, .gcct-dlg');
    mapEl.addEventListener('mousedown', e => { down = mode && !inUi(e.target) ? [e.clientX, e.clientY] : null; }, true);
    mapEl.addEventListener('click', e => {
      if (!mode || !down || inUi(e.target)) return;
      const moved = Math.abs(e.clientX - down[0]) + Math.abs(e.clientY - down[1]);
      down = null;
      if (moved > 5) return;
      e.stopPropagation();
      try {
        const ll = map.mouseEventToLatLng(e);
        if (mode === 'measure') {
          // Clicking a geocache measures from/to its exact coordinates (as the right-click does).
          let c = null;
          try { c = nearestCache(ll); } catch (err) { c = null; }
          addMeasurePoint(c && c.ll ? L.latLng(c.ll.lat, c.ll.lng) : ll);
        }
        else if (mode === 'circle' && !removeCircleAt(ll)) circle161(ll);
      } catch (err) { console.error('[gcct] tool click failed', err); }
    }, true);
    mapEl.addEventListener('dblclick', e => {
      if (!mode || inUi(e.target)) return;
      e.stopPropagation();
      if (mode === 'measure') finishMeasure();
    }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && mode) setMode(mode); });

    // --- Automatic 161 m circles around every geocache -----------------------
    // The browse map draws caches as images, but it also loads a hidden "UTFGrid" per tile: a 64×64
    // grid (4 px cells) saying which cache code covers each cell, keyed "(gx, gy)". We take the
    // centre of all cells belonging to a cache as its position (good to a few metres when zoomed in)
    // and draw a 161 m circle there. Tiles from the highest zoom seen give the best positions.
    const AUTO_MIN_ZOOM = 15;
    const MARK_MIN_ZOOM = 10;    // the blue marks at solved caches: earlier than the circles …
    const MARK_FULL_ZOOM = 14;   // … but small (and without the found tick) below zoom 14 …
    const MARK_DOT_ZOOM = 12;    // … and only a blue dot below zoom 12, like the site's own dots there
    const STAGE_MIN_ZOOM = 15;   // cache pages for stages are only read when zoomed in this far (fewer page loads)
    const autoLayer = L.layerGroup().addTo(map);
    // --- Favourite points on the map ------------------------------------------------------------
    // A small red heart with the number right beside every cache with at least N favourites (from zoom 15).
    const favLayer = L.layerGroup().addTo(map);
    favLayer.__gcct = true;                          // our drawings – never taken for caches
    const FAV_MIN_ZOOM = 15;
    let favSig = '';
    // Kept light so the site's own cache drawing is never held up: nothing happens while the map moves,
    // the cache list is asked for once after a move, and labels are only added or removed when they change.
    let favMoving = false, favLive = new Map();
    // Difficulty/terrain ("1.5/2") just below each cache icon, from the same zoom and for the same caches.
    const dtLayer = L.layerGroup().addTo(map);
    dtLayer.__gcct = true;
    let dtLive = new Map(), dtSig = '';
    // "FTF" on the right of caches nobody has found yet.
    // The FTF badges, D/T and favourite labels always above the cache icons – also above the site's own
    // markers on /play/map (like the selected cache) – but below popups.
    // On /play/map the cache icons are drawn by the site's WebGL layer, which can sit in a pane with a high
    // z-index – so our label pane is lifted above whatever pane holds that layer (and above the marker pane).
    function labelZ() {
      let z = 640;
      try {
        const top = map._mapPane || (map.getPanes && map.getPanes().mapPane);
        map.eachLayer(l => {
          if (!l._glMap) return;
          let el = l._container || (l.getContainer && l.getContainer());
          while (el && el.parentElement && el.parentElement !== top && el !== top) {
            const zz = parseInt(getComputedStyle(el).zIndex, 10); if (zz >= z) z = zz + 1;
            el = el.parentElement;
          }
          if (el && el !== top) { const zz = parseInt(getComputedStyle(el).zIndex, 10); if (zz >= z) z = zz + 1; }
        });
        document.querySelectorAll('.leaflet-map-pane > .leaflet-pane').forEach(p => {
          if (p.classList.contains('leaflet-gcctLabels-pane') || /popup|tooltip|gcctPopup/i.test(p.className)) return;
          if (!p.querySelector('canvas, .leaflet-marker-icon')) return;
          const zz = parseInt(getComputedStyle(p).zIndex, 10); if (zz >= z) z = zz + 1;
        });
      } catch (e) {}
      return z;
    }
    function labelPane() {
      try {
        if (!map.createPane) return {};
        let p = map.getPane('gcctLabels');
        if (!p) { p = map.createPane('gcctLabels'); p.style.pointerEvents = 'none'; }
        const z = String(labelZ()); if (p.style.zIndex !== z) p.style.zIndex = z;
        return { pane: 'gcctLabels' };
      } catch (e) { return {}; }
    }
    window.gcctLabelDebug = () => {
      const out = { labelPaneZ: map.getPane && map.getPane('gcctLabels') ? map.getPane('gcctLabels').style.zIndex : null, panes: [], gl: [] };
      document.querySelectorAll('.leaflet-map-pane > .leaflet-pane').forEach(p => out.panes.push(p.className.replace(/leaflet-pane\s*/, '') + ' z=' + getComputedStyle(p).zIndex +
        (p.querySelector('canvas') ? ' canvas' : '') + ' icons=' + p.querySelectorAll('.leaflet-marker-icon').length));
      map.eachLayer(l => { if (!l._glMap) return; const el = l._container || (l.getContainer && l.getContainer());
        const chain = []; for (let e = el; e && !e.classList.contains('leaflet-container'); e = e.parentElement) chain.push((e.className && String(e.className).split(' ')[0] || e.tagName) + ':' + getComputedStyle(e).zIndex);
        out.gl.push(chain.join(' < ')); });
      console.log(JSON.stringify(out, null, 1)); return out;
    };
    const ftfLayer = L.layerGroup().addTo(map);
    ftfLayer.__gcct = true;
    let ftfLive = new Map(), ftfSig = '';
    const EVENT_TYPES = new Set([6, 13, 453, 1304, 3653, 3773, 3774, 4738, 7005]);   // events: attended, not found
    refreshFav = timed('refreshFav', refreshFav);
    function refreshFav(force, askGrid) {
      try {
        if (favMoving && !force) return;
        const on = api.favSettings ? api.favSettings() : { show: false };
        const dt = api.dtSettings ? api.dtSettings() : { show: false };
        const ftf = api.ftfSettings ? api.ftfSettings() : { show: false };
        const zOk = map.getZoom() >= FAV_MIN_ZOOM;
        if ((!on.show || !zOk) && favLive.size) { favLayer.clearLayers(); favLive = new Map(); favSig = ''; }
        if ((!dt.show || !zOk) && dtLive.size) { dtLayer.clearLayers(); dtLive = new Map(); dtSig = ''; }
        if ((!ftf.show || !zOk) && ftfLive.size) { ftfLayer.clearLayers(); ftfLive = new Map(); ftfSig = ''; }
        if (!zOk || (!on.show && !dt.show && !ftf.show)) return;
        const b = map.getBounds(), view = b.pad ? b.pad(0.1) : b;
        const grid = cacheGrid();
        if (grid && askGrid) requestMissingGrids(grid);   // the old map loads its cache list lazily
        const shown = grid ? [...cachePositions(grid).entries()].map(([code, p]) => ({ code, ll: L.latLng(p.lat, p.lng) })) : markerCaches();
        if (shown.some(c => c.code && !seenThisVisit.has(c.code)) || !shown.length) searchArea(b);
        const iconAt = new Map(shown.filter(c => c.code).map(c => [c.code, c.ll]));
        // Only caches the site actually shows right now: its filters decide which icons are drawn.
        let drawn = null;
        if (grid) drawn = new Set(iconAt.keys());
        else {
          const gl = glDrawnCodes();
          if (gl && gl.size) drawn = gl;
          if (iconAt.size) { drawn = drawn || new Set(); iconAt.forEach((v, k) => drawn.add(k)); }
          const ss = siteShownCodes();                     // /play/map: only where the site has drawn its icon
          if (ss) { drawn = drawn || new Set(); ss.forEach(k => drawn.add(k)); }
        }
        const want = new Map(), wantDt = new Map(), wantFtf = new Map();
        const consider = (i, code, atMark) => {
          if (!i) return;
          // The site's icon at the posted spot is hidden: its labels go with the smiley at the solved spot instead.
          if (!atMark && hidePostedOn && marksOn && i.solved && i.corrected && i.found === true && i.owned !== true) return;
          const q = atMark || ((i.solved && i.corrected && i.found !== true) ? i.corrected : (i.posted || iconAt.get(code)));
          if (!q) return;
          const ll = L.latLng(q.lat, q.lng);
          if (!view.contains(ll)) return;
          const at = `${q.lat.toFixed(6)},${q.lng.toFixed(6)}`;
          if (on.show && i.fav != null && i.fav >= on.min) want.set(`${code}|${i.fav}|${at}`, { ll, fav: i.fav });
          if (dt.show && i.diff != null && i.terr != null) wantDt.set(`${code}|${i.diff}/${i.terr}|${at}`, { ll, txt: `${i.diff}/${i.terr}` });
          // FTF: active caches (not events) that nobody has found yet.
          if (!atMark && ftf.show && i.neverFound === true && (i.status == null || i.status === 0) && !EVENT_TYPES.has(Number(i.type)) && i.found !== true && i.owned !== true && !(window.__gcctLikelyOwn && window.__gcctLikelyOwn(code)))
            wantFtf.set(`${code}|ftf|${at}`, { ll });
        };
        const sf = siteFilter();
        if (drawn) drawn.forEach(code => { if (!filteredOut(code, sf, iconAt.get(code))) consider(CACHE_INFO.get(code), code); });
        else CACHE_INFO.forEach((i, code) => { if (!filteredOut(code, sf)) consider(i, code); });
        // The visible marks at solved caches you have found (the site's icon is back at the posted
        // coordinates): the hearts and D/T there too, while the marks are shown.
        if ((autoOn || marksOn) && map.getZoom() >= AUTO_MIN_ZOOM)
          lastSolved.forEach(m => { if (!m.ghost && !filteredOut(m.code, sf, m.ll)) consider(CACHE_INFO.get(m.code), m.code, m.ll); });
        // Caches on (almost) the same spot: their labels are stacked instead of drawn on top of each other –
        // D/T downwards, hearts upwards.
        const stack = (m, w, h) => {
          const out = new Map(), placed = [];
          [...m.entries()].map(([k, x]) => ({ k, x, p: map.latLngToContainerPoint(x.ll) }))
            .sort((a, b) => a.p.y - b.p.y || a.p.x - b.p.x || (a.k < b.k ? -1 : 1))
            .forEach(e => {
              let n = 0;
              while (placed.some(q => Math.abs(q.x - e.p.x) < w && Math.abs(q.y - (e.p.y + n * h)) < h)) n++;
              placed.push({ x: e.p.x, y: e.p.y + n * h });
              out.set(`${e.k}|${n}`, Object.assign({}, e.x, { n }));
            });
          return out;
        };
        const dtStacked = stack(wantDt, 34, 14);
        wantDt.clear(); dtStacked.forEach((v, k) => wantDt.set(k, v));
        const favStacked = stack(want, 30, 17);
        want.clear(); favStacked.forEach((v, k) => want.set(k, v));
        // FTF as a red badge on the icon's upper right corner.
        const fsig = [...wantFtf.keys()].sort().join(';');
        if (force || fsig !== ftfSig) {
          ftfSig = fsig;
          ftfLive.forEach((m, k) => { if (!wantFtf.has(k)) { ftfLayer.removeLayer(m); ftfLive.delete(k); } });
          wantFtf.forEach((x, k) => {
            if (ftfLive.has(k)) return;
            const m = L.marker(x.ll, { interactive: false, clickable: false, keyboard: false, title: T('Never found – first to find is still open'), ...labelPane(),
              icon: L.divIcon({ className: 'gcct-ftflbl', html: '<span>FTF</span>', iconSize: null, iconAnchor: [-5, 7] }) });
            m.__gcct = true; m.__lbl = { k: 'ftf', ll: x.ll };
            ftfLayer.addLayer(m);
            ftfLive.set(k, m);
          });
        }
        // D/T labels below the icons, kept apart from the hearts.
        const dsig = [...wantDt.keys()].sort().join(';');
        if (force || dsig !== dtSig) {
          dtSig = dsig;
          dtLive.forEach((m, k) => { if (!wantDt.has(k)) { dtLayer.removeLayer(m); dtLive.delete(k); } });
          wantDt.forEach((x, k) => {
            if (dtLive.has(k)) return;
            const m = L.marker(x.ll, { interactive: false, clickable: false, keyboard: false, ...labelPane(),
              icon: L.divIcon({ className: 'gcct-dtlbl', html: `<span>${x.txt}</span>`, iconSize: null, iconAnchor: [0, -9 - x.n * 14] }) });
            m.__gcct = true; m.__lbl = { k: 'dt', ll: x.ll, txt: x.txt, n: x.n };
            dtLayer.addLayer(m);
            dtLive.set(k, m);
          });
        }
        const sig = [on.min, [...want.keys()].sort().join(';')].join('|');
        if (!force && sig === favSig) return;
        favSig = sig;
        favLive.forEach((m, k) => { if (!want.has(k)) { favLayer.removeLayer(m); favLive.delete(k); } });
        want.forEach((x, k) => {
          if (favLive.has(k)) return;
          const m = L.marker(x.ll, { interactive: false, clickable: false, keyboard: false, ...labelPane(),
            icon: L.divIcon({ className: 'gcct-favlbl', html: `<span><i>♥</i>${x.fav}</span>`, iconSize: null, iconAnchor: [0, 27 + x.n * 17] }) });
          m.__gcct = true; m.__lbl = { k: 'fav', ll: x.ll, txt: String(x.fav), n: x.n };
          favLayer.addLayer(m);
          favLive.set(k, m);
        });
      } catch (e) { console.error('[gcct] favourites failed', e); }
    }
    let favTimers = [];
    // For the print page: the labels drawn now (hearts, D/T, FTF), after a fresh look at the map.
    window.__gcctPrintLabels = (fresh) => {
      if (fresh) { favMoving = false; try { refreshFav(true, true); } catch (e) { /* ignore */ } }
      const out = [];
      [favLive, dtLive, ftfLive].forEach(m => m.forEach(mk => { if (mk.__lbl) out.push(mk.__lbl); }));
      return out;
    };
    map.on('movestart zoomstart', () => { favMoving = true; favTimers.forEach(clearTimeout); });
    map.on('moveend zoomend', () => {
      favMoving = false;
      favTimers.forEach(clearTimeout);
      // After the site has drawn its caches: first with what is known, then once more with the cache list.
      // After the site has drawn its caches: ask for the cache list once, then look again a few times as it arrives.
      favTimers = [setTimeout(() => refreshFav(false, true), 500), ...[1100, 1800, 2800, 4200].map(ms => setTimeout(() => refreshFav(), ms))];
    });
    setInterval(() => { if (!document.hidden) refreshFav(); }, 3000);   // filter changes
    [800, 2000].forEach(ms => setTimeout(() => refreshFav(false, ms === 800), ms));   // right after the page loads
    window.__gcctRefreshFav = () => refreshFav(true);
    let favKickT = null;
    window.__gcctFavKick = () => { clearTimeout(favKickT); favKickT = setTimeout(() => refreshFav(), 150); };
    // Marks (solved, stages) live in their own group and are only added or removed when they change, so a
    // mark under the mouse is never rebuilt while you hover or click it.
    const markLayer = L.layerGroup().addTo(map);
    let liveMarks = new Map();
    function syncMarks(wanted) {
      const next = new Map();
      wanted.forEach(([key, make]) => { if (!next.has(key)) next.set(key, liveMarks.get(key) || make()); });
      liveMarks.forEach((l, k) => { if (!next.has(k)) markLayer.removeLayer(l); });
      next.forEach((l, k) => { if (!liveMarks.has(k)) markLayer.addLayer(l); });
      liveMarks = next;
    }
    let fsBtn = null, zoomInBtn = null, zoomOutBtn = null, homeBtn = null;
    let locShown = [], locBtn = null;       // your location on the map, and its button
    const labelled = [];   // [element, () => title] – re-labelled when the language changes
    // Grey out zoom buttons at the map's limits.
    function updZoomBtns() {
      try {
        const z = map.getZoom(), max = map.getMaxZoom ? map.getMaxZoom() : 99, min = map.getMinZoom ? map.getMinZoom() : 0;
        if (zoomInBtn) zoomInBtn.classList.toggle('disabled', z >= max);
        if (zoomOutBtn) zoomOutBtn.classList.toggle('disabled', z <= min);
      } catch (e) { /* ignore */ }
    }
    map.on('zoomend', updZoomBtns);
    let marksOn = !!load('gcct.marks', false), marksBtn = null;   // the marks on their own, without circles
    let autoOn = !!load('gcct.autoCircles', false), autoBtn = null, autoSig = '', autoTimer = null, gridWarned = false;
    const AUTO_STYLE = { color: '#d0021b', weight: 1.5, opacity: 0.85, fillColor: '#d0021b', fillOpacity: 0.07, className: 'gcct-autocircle' };

    function cacheGrid() {
      const ml = window.MapSettings && window.MapSettings.MapLayers;
      if (ml && ml.UTFGrid && ml.UTFGrid._cache) return ml.UTFGrid;
      let g = null;
      map.eachLayer(l => { if (!g && l && l._cache && typeof l._loadTile === 'function') g = l; });
      return g;
    }
    function pixelToLatLng(px, py, z) {
      const n = 256 * 2 ** z;
      return [Math.atan(Math.sinh(Math.PI * (1 - 2 * py / n))) * 180 / Math.PI, px / n * 360 - 180];
    }
    // Ask the site to load grid data for visible cache tiles it hasn't loaded yet.
    // When you change the site's filters (cache types, My Finds, My Hides …) its hidden cache list keeps
    // the old answers. Those are then treated as stale – ignored, and asked for again – so circles,
    // marks and hearts follow the filter at once.
    const staleGrid = new WeakSet();
    const invStats = { count: 0, last: null, reason: null };
    function invalidateGrid(reason) {
      invStats.count++; invStats.last = new Date().toLocaleTimeString(); invStats.reason = typeof reason === 'string' ? reason : 'click';
      const grid = cacheGrid();
      if (!grid || !grid._cache) return;
      // (The site's cache list ignores the sidebar filters, so it is not reloaded or distrusted – the
      // filters are applied by the script itself; this only redraws.)
      if (window.__gcctInfoChanged) window.__gcctInfoChanged();
      setTimeout(() => { if (window.__gcctInfoChanged) window.__gcctInfoChanged(); }, 900);
      setTimeout(() => { if (window.__gcctInfoChanged) window.__gcctInfoChanged(); }, 2200);
    }
    // (Filter changes are seen on the sidebar buttons further down. The site's cache tiles and its
    // clicks are left alone, so nothing here can hold up the site redrawing its icons.)
    let filterChangedAt = 0;
    function requestMissingGrids(grid) {
      // Right after a filter change the site reloads its cache tiles: never ask for anything then.
      if (Date.now() - filterChangedAt < 6000) return;
      document.querySelectorAll('.leaflet-tile-pane img[src*="map.png"]').forEach(img => {
        const q = k => (img.src.match(new RegExp('[?&]' + k + '=(\\d+)')) || [])[1];
        const x = q('x'), y = q('y'), z = q('z');
        if (x == null || y == null || z == null) return;
        const key = `${z}_${x}_${y}`;
        if (Object.prototype.hasOwnProperty.call(grid._cache, key)) return;
        // Ask for each tile once (again only after half a minute, if the answer never came), and only a few at
        // a time: the site doesn't note a tile as asked for until its answer is in, and asking again and again
        // piled up hundreds of requests that held up the site's own (its popup among them).
        const now = Date.now(), t = gridAsked.get(key);
        if (t && now - t < 30000) return;
        let pending = 0;
        gridAsked.forEach((tt, k) => { if (now - tt < 8000 && !Object.prototype.hasOwnProperty.call(grid._cache, k)) pending++; });
        if (pending >= 4) return;
        gridAsked.set(key, now);
        try { grid._loadTile(z, x, y); } catch (e) { /* the site's loader may differ; ignore */ }
      });
    }
    const gridAsked = new Map();
    // code -> { lat, lng, z }
    // The site's hidden cache list can be emptied and slowly reloaded (e.g. after a filter change), but
    // cache positions don't change: remember every position seen this visit and keep using it, so
    // circles, marks and hearts don't vanish while the site reloads. (Filters are applied separately.)
    const knownPos = new Map();
    function cachePositions(grid) {
      const cur = rawCachePositions(grid);
      cur.forEach((p, code) => { const o = knownPos.get(code); if (!o || p.z >= o.z) knownPos.set(code, p); });
      if (!knownPos.size) return cur;
      const b = map.getBounds(), view = b.pad ? b.pad(0.5) : b, out = new Map();
      knownPos.forEach((p, code) => { if (view.contains(L.latLng(p.lat, p.lng))) out.set(code, p); });
      return out;
    }
    function rawCachePositions(grid) {
      const sums = new Map();                         // "code|z" -> [sumPx, sumPy, count, code, z]
      Object.keys(grid._cache).forEach(key => {
        const t = grid._cache[key], ref = key.split('_').map(Number);
        if (!t || !t.data || ref.length !== 3 || ref.some(v => !isFinite(v))) return;
        const [z, tx, ty] = ref;
        Object.keys(t.data).forEach(cell => {
          const m = cell.match(/\((\d+),\s*(\d+)\)/);
          if (!m) return;
          const px = tx * 256 + 4 * +m[1] + 2, py = ty * 256 + 4 * +m[2] + 2;   // cell centre in world pixels
          (t.data[cell] || []).forEach(c => {
            if (!c || !c.i) return;
            const k = c.i + '|' + z, s = sums.get(k) || [0, 0, 0, c.i, z, c.n];
            s[0] += px; s[1] += py; s[2]++;
            sums.set(k, s);
          });
        });
      });
      const best = new Map();
      sums.forEach(([sx, sy, n, code, z, name]) => {
        const prev = best.get(code);
        if (prev && prev.z >= z) return;
        const [lat, lng] = pixelToLatLng(sx / n, sy / n, z);
        best.set(code, { lat, lng, z, name });
      });
      return best;
    }
    // New map (/play/map) and any map without the hidden grid: caches are ordinary Leaflet markers,
    // possibly inside layer or cluster groups. Our own drawings and the site's cluster bubbles are skipped.
    // A GC code from whatever the site put on the marker (title, alt text, icon markup, data).
    function markerCode(l) {
      const o = l.options || {}, ic = o.icon && o.icon.options || {};
      const txt = [o.title, o.alt, o.code, o.cacheCode, o.id, ic.html, ic.className, l.feature && JSON.stringify(l.feature.properties || {}),
        o.data && JSON.stringify(o.data), l._icon && (l._icon.getAttribute('title') || l._icon.getAttribute('aria-label') || l._icon.outerHTML.slice(0, 400))].filter(Boolean).join(' ');
      const m = txt.match(/\bGC[0-9A-HJKMNP-TV-Z]{1,6}\b/i);
      return m ? m[0].toUpperCase() : '';
    }
    // Cache type and "solved" from the marker's icon (file name or class), if the site puts it there.
    function markerHints(l, code) {
      const o = l.options || {}, ic = o.icon && o.icon.options || {};
      const txt = [ic.iconUrl, ic.className, ic.html, l._icon && l._icon.className, l._icon && l._icon.getAttribute && l._icon.getAttribute('src')].filter(Boolean).join(' ');
      if (!txt) return;
      const i = CACHE_INFO.get(code) || { type: null, solved: false, corrected: null };
      let changed = false;
      if (i.type == null) {
        const m = txt.match(/(?:type|cache|gc|icon)[-_/]?(\d{1,4})\b/i);
        const t = /tradi/i.test(txt) ? TRADITIONAL : m ? +m[1] : null;
        if (t != null) { i.type = t; changed = true; }
      }
      if (!i.solved && /correct|solved/i.test(txt)) { i.solved = true; changed = true; }
      if (changed) CACHE_INFO.set(code, i);
    }
    // /play/map draws its cache icons as plain markers without GC codes: a cache counts as shown by the site
    // when one of those markers sits on its posted or corrected position.
    let siteShownCache = null, siteShownAt = 0;
    function siteShownCodes() {
      if (!PLAY_MAP) return null;
      if (siteShownCache && Date.now() - siteShownAt < 250) return siteShownCache;
      const set = new Set(), cell = new Map(), key = (la, ln) => Math.round(la * 2000) + ':' + Math.round(ln * 1000);
      try {
        markerCaches().forEach(c => {
          if (c.code) set.add(c.code);
          const la = c.ll.lat, ln = c.ll.lng;
          for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
            const k = (Math.round(la * 2000) + dy) + ':' + (Math.round(ln * 1000) + dx);
            (cell.get(k) || cell.set(k, []).get(k)).push(c.ll);
          }
        });
        const hit = q => !!q && (cell.get(key(q.lat, q.lng)) || []).some(ll => distM(ll, q) < 8);
        if (cell.size) CACHE_INFO.forEach((i, code) => { if (!set.has(code) && (hit(i.posted) || hit(i.corrected))) set.add(code); });
      } catch (e) { /* ignore */ }
      siteShownCache = set; siteShownAt = Date.now();
      return set;
    }
    // /play/map, Show on map (off by default): hide the site's icon at the posted coordinates of solved caches
    // you have found – our smiley at the solved spot is then the only one. Only while the marks are shown.
    var hidePostedOn = PLAY_MAP && !!load('gcct.hidePosted', false);
    const hiddenIcons = new Set();
    function syncPostedIcons() {
      if (!PLAY_MAP) return;
      const want = new Set();
      if (hidePostedOn && marksOn && map.getZoom() >= MARK_MIN_ZOOM) {
        try {
          markerCaches().forEach(c => {
            const el = c.layer && (c.layer.getElement ? c.layer.getElement() : c.layer._icon);
            if (el && postedSpotAt(c.ll)) want.add(el);
          });
        } catch (e) { /* ignore */ }
      }
      hiddenIcons.forEach(el => { if (!want.has(el)) { el.style.removeProperty('display'); hiddenIcons.delete(el); } });
      want.forEach(el => { if (!hiddenIcons.has(el)) { el.style.setProperty('display', 'none', 'important'); hiddenIcons.add(el); } });
    }
    // The posted spots of found solved caches, in a coarse grid (about 11 m cells) for a quick look-up.
    let spotGrid = null, spotStamp = '';
    const spotKey = (la, ln) => Math.round(la * 1e4) + ':' + Math.round(ln * 1e4);
    function postedSpotAt(ll) {
      const stamp = CACHE_INFO.size + '|' + (window.__gcctInfoGen || 0);
      if (!spotGrid || stamp !== spotStamp || Date.now() - (spotGrid.t || 0) > 2000) {
        spotGrid = new Map(); spotGrid.t = Date.now(); spotStamp = stamp;
        CACHE_INFO.forEach(i => {
          if (i.solved && i.corrected && i.posted && i.found === true && i.owned !== true && distM(i.posted, i.corrected) > 10) {
            const k = spotKey(i.posted.lat, i.posted.lng);
            (spotGrid.get(k) || spotGrid.set(k, []).get(k)).push(i.posted);
          }
        });
      }
      const la = Math.round(ll.lat * 1e4), ln = Math.round(ll.lng * 1e4);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const list = spotGrid.get((la + a) + ':' + (ln + b));
        if (list && list.some(q => distM(q, ll) < 8)) return true;
      }
      return false;
    }
    if (PLAY_MAP) window.__gcctIconGate = m => {
      if (!hidePostedOn || !marksOn || map.getZoom() < MARK_MIN_ZOOM || !m.getLatLng) return;
      const el = m._icon;
      if (el && postedSpotAt(m.getLatLng())) {
        el.style.setProperty('display', 'none', 'important'); hiddenIcons.add(el);
        if (m._shadow) m._shadow.style.setProperty('display', 'none', 'important');
      }
    };
    function setHidePosted(on) { hidePostedOn = !!on; save('gcct.hidePosted', hidePostedOn); syncPostedIcons(); if (window.__gcctFavKick) window.__gcctFavKick(); }
    function markerCaches() {
      const out = [], seen = new Set();
      const visit = l => {
        if (!l || seen.has(l) || l === tools || l === autoLayer || l.__gcct || (tools.hasLayer && tools.hasLayer(l)) || (autoLayer.hasLayer && autoLayer.hasLayer(l))) return;   // our own drawings are not caches
        seen.add(l);
        if (l instanceof L.Marker || (L.CircleMarker && l instanceof L.CircleMarker)) {
          if (typeof l.getChildCount === 'function') return;           // a cluster bubble, not a cache
          // Only icons actually on the map: a group may hold markers that are not drawn (inside a cluster,
          // or left over from an earlier search) – those have no icon to put a circle round.
          if (!l._map) return;
          const ll = l.getLatLng && l.getLatLng();
          if (ll) {
            const code = markerCode(l);
            if (code) markerHints(l, code);
            out.push({ ll: L.latLng(ll.lat, ll.lng), code, name: (l.options && l.options.title) || '', layer: l });
          }
          return;
        }
        if (typeof l.getLayers === 'function') l.getLayers().forEach(visit);  // LayerGroup / MarkerClusterGroup
      };
      map.eachLayer(visit);
      const uniq = new Map();
      out.forEach(c => uniq.set(c.ll.lat.toFixed(6) + ',' + c.ll.lng.toFixed(6), c));
      return [...uniq.values()];
    }
    const markerPositions = () => markerCaches().map(c => c.ll);
    // The geocache under (or within a few pixels of) a point – for snapping the right-click popup.
    // On the old browse map the position is estimated from the cache icon; on the new maps it is exact.
    const SNAP_PX = 12;
    let lastSnapList = [];
    // gcctSnapTest('GCxxxx') in the console: what the script knows about one cache, and where it can snap.
    window.gcctSnapTest = function (code) {
      code = String(code || '').toUpperCase();
      const i = CACHE_INFO.get(code) || null, r = v => v ? [+v.lat.toFixed(6), +v.lng.toFixed(6)] : null;
      const grid = cacheGrid(), g = grid ? cachePositions(grid).get(code) : null;
      const mk = grid ? null : markerCaches().filter(c => c.code === code).map(c => r(c.ll));
      const out = { code, page: location.pathname, known: !!i, type: i && i.type, solved: i && i.solved, owned: i && i.owned, found: i && i.found,
        posted: r(i && i.posted), corrected: r(i && i.corrected), gridIcon: r(g), markers: mk,
        markersOnMapTotal: grid ? null : markerCaches().length, seenThisVisit: seenThisVisit.has(code),
        inSearch: inSearch.has(code), fromPage: !!(i && i.fromPage), pageRead: pageCoordsTried.has(code),
        inCompleteSearchArea: !!(g || (i && i.posted)) && searchedComplete.some(a => a.contains(L.latLng((g || i.posted).lat, (g || i.posted).lng))),
        completeAreas: searchedComplete.length, userNameFound: !!myName(), ownerKnown: !!(i && i.ownerName), ownerIsYou: !!(i && i.ownerName && i.ownerName === myName()),
        likelyOwn: window.__gcctLikelyOwn ? window.__gcctLikelyOwn(code) : null,
        filteredOut: window.__gcctFilteredOut ? window.__gcctFilteredOut(code) : null,
        snapTargetsForCode: lastSnapList.filter(c => c.code === code).map(c => r(c.ll)),
        circlesOn: autoOn, zoom: map.getZoom(), fav: i && i.fav, dt: i ? [i.diff, i.terr] : null, neverFound: i ? i.neverFound : null, lastFoundDate: i ? i.lastFound : null, placedDate: i ? i.placed : null, status: i ? i.status : null, favSettings: api.favSettings ? api.favSettings() : null,
        search: Object.assign({}, searchState), searchedAreas: searched.length,
        marks: lastSolved.filter(m => m.code === code).map(m => ({ at: r(m.ll), invisible: !!m.ghost })),
        markElements: [...document.querySelectorAll('.gcct-solved')].filter(el => (el.title || '').startsWith(code)).map(el => ({ title: el.title, ghost: el.classList.contains('gcct-ghost'), size: [el.offsetWidth, el.offsetHeight], pointerEvents: getComputedStyle(el).pointerEvents })) };
      console.log('[gcct] snap test', out);
      return out;
    };
    // GC codes of all caches the WebGL map (/play/map) has drawn in view, or null when there is none.
    // Every cache the WebGL map (/play/map) shows in view: its code and position.
    // /play/map only searches when you press its "Search this area" button, so after panning our circles,
    // favourites and D/T (from the full search) can show where the site's own icons are missing. From zoom 15
    // the button is pressed for you when the map stops, so icons and extras stay in sync.
    const AUTOSEARCH_MIN_ZOOM = 15;
    const SEARCH_AREA_RE = /^\s*(search this area|søk i dette området|søk i området|sök i det här området|søg i dette område|in diesem bereich suchen|diesen bereich durchsuchen|rechercher dans cette zone|buscar en esta área|buscar en esta zona|cerca in quest'area|zoek in dit gebied|szukaj w tym obszarze|hae tältä alueelta|pesquisar nesta área|vyhledat v této oblasti)\s*$/i;
    function searchAreaButton() {
      const els = document.querySelectorAll('button, [role=button], a');
      for (const el of els) {
        if (el.closest('.gcct-dialog, .gcct-toolbar, [class*=gcct]')) continue;
        const t = (el.textContent || '').replace(/\s+/g, ' ');
        if (t.length > 40 || !SEARCH_AREA_RE.test(t)) continue;
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0 || el.disabled) continue;
        return el;
      }
      return null;
    }
    // /play/map, from zoom 15: "Search this area" is pressed for you when the map has stopped after you
    // move it. The site only allows a few searches a minute, so this is kept sparing:
    //  – only when at least a third of the view is new (not covered by a search in the last 10 minutes),
    //  – only once the map has been still for 1.5 s, and at most one press every 8 s,
    //  – when the site answers "429" (too many searches): no presses for 30 s, then 1, 2, 4 … up to 10 min;
    //    when the pause is over, one press brings the icons back.
    if (PLAY_MAP) {
      const AS_GAP = 8000, AS_IDLE = 1500, NEW_SHARE = 0.33, KEEP = 600000;
      let asTimer = null, asLast = 0, pausedTo = 0, backoff = 0, resumeT = null, lastWasAuto = false;
      const done = [];          // [bounds, time] of searches the site has made
      const test = window.__gcctAutoSearchTest = { clicks: 0, skippedCovered: 0, rateLimited: 0, last: null, pausedUntil: null };
      const moving = () => map._animatingZoom || !!(map.dragging && map.dragging._draggable && map.dragging._draggable._moving);
      // The share of the view that no recent search covers (approximated on a 10 × 10 grid).
      const newShare = v => {
        const now = Date.now();
        while (done.length && now - done[0][1] > KEEP) done.shift();
        const s = v.getSouth(), w = v.getWest(), dy = (v.getNorth() - s) / 10, dx = (v.getEast() - w) / 10;
        let miss = 0;
        for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
          const q = L.latLng(s + (i + 0.5) * dy, w + (j + 0.5) * dx);
          if (!done.some(([b]) => b.contains(q))) miss++;
        }
        return miss / 100;
      };
      const noteSearched = () => { try { done.push([map.getBounds(), Date.now()]); if (done.length > 40) done.shift(); } catch (e) { /* ignore */ } };
      const tryAutoSearch = (force) => {
        asTimer = null;
        if (load(STORE_STATE, {}).autoSearch === false) return;
        if (map.getZoom() < AUTOSEARCH_MIN_ZOOM) return;
        if (moving()) { schedule(); return; }
        const b = searchAreaButton();
        if (!b) return;
        const wait = Math.max(asLast + AS_GAP, pausedTo) - Date.now();
        if (wait > 0) { asTimer = setTimeout(() => tryAutoSearch(force), wait + 50); return; }
        if (!force && newShare(map.getBounds()) < NEW_SHARE) { test.skippedCovered++; return; }
        asLast = Date.now(); test.clicks++; test.last = new Date().toISOString();
        lastWasAuto = true; b.click(); lastWasAuto = false;
        checkOutcome();
      };
      // The site runs its search where the page can't see the answer, so judge by the result: a search that
      // leaves the map without any cache icons (while there are caches here) was most likely turned away.
      let outcomeT = null;
      const iconCount = () => { try { return markerCaches().length + ((glDrawnCodes() || new Set()).size); } catch (e) { return -1; } };
      const checkOutcome = () => {
        clearTimeout(outcomeT);
        outcomeT = setTimeout(() => {
          outcomeT = null;
          if (map.getZoom() < AUTOSEARCH_MIN_ZOOM) return;
          const n = iconCount();
          test.iconsAfter = n;
          let known = 0;
          try { const v = map.getBounds(); CACHE_INFO.forEach(i => { if (i.posted && v.contains(L.latLng(i.posted.lat, i.posted.lng))) known++; }); } catch (e) { /* ignore */ }
          if (n === 0 && known > 0) { test.emptyAnswers = (test.emptyAnswers || 0) + 1; window.__gcctSiteRateLimited(); }
          else if (n > 0) window.__gcctSiteSearchOk();
        }, 6000);
      };
      const schedule = () => { clearTimeout(asTimer); asTimer = setTimeout(() => tryAutoSearch(false), AS_IDLE); };
      map.on('moveend', schedule);
      map.on('movestart zoomstart', () => { clearTimeout(asTimer); asTimer = null; });
      // Every search the site makes (pressed by you or by us) covers the view of that moment.
      document.addEventListener('click', e => {
        try {
          const el = e.target && e.target.closest && e.target.closest('button, [role=button], a');
          if (!el || !SEARCH_AREA_RE.test((el.textContent || '').replace(/\s+/g, ' '))) return;
          noteSearched();
          if (!lastWasAuto) checkOutcome();
          if (!lastWasAuto) asLast = Math.max(asLast, Date.now() - AS_GAP / 2);   // your own press counts too
        } catch (err) { /* ignore */ }
      }, true);
      window.__gcctSiteSearchOk = () => { backoff = 0; };
      let lastLimited = 0;
      window.__gcctSiteRateLimited = () => {
        test.rateLimited++;
        if (Date.now() - lastLimited < 5000) return;   // one search can be several requests
        lastLimited = Date.now();
        backoff = Math.min(600000, backoff ? backoff * 2 : 30000);
        pausedTo = Date.now() + backoff; test.pausedUntil = new Date(pausedTo).toISOString();
        done.pop();                       // that search didn't happen
        clearTimeout(asTimer); asTimer = null;
        clearTimeout(resumeT);
        resumeT = setTimeout(() => { resumeT = null; tryAutoSearch(true); }, backoff + 200);
      };
    }
    // Diagnostics: how does the site draw its cache icons right now? Only counts, layer names and property names.
    window.gcctIconDebug = () => {
      const out = { zoom: map.getZoom(), gl: [], leaflet: {}, dom: {} };
      try {
        map.eachLayer(l => {
          const m = l._glMap;
          if (!m || !m.queryRenderedFeatures) return;
          const by = {};
          (m.queryRenderedFeatures() || []).forEach(f => {
            const id = (f.layer && f.layer.id) || '?';
            const o = by[id] || (by[id] = { n: 0, source: f.source + (f.sourceLayer ? '/' + f.sourceLayer : ''), geom: {}, keys: new Set(), gc: 0, numId: 0 });
            o.n++; const g = f.geometry && f.geometry.type; o.geom[g] = (o.geom[g] || 0) + 1;
            Object.keys(f.properties || {}).slice(0, 25).forEach(k => o.keys.add(k));
            if (/\bGC[0-9A-Z]{1,6}\b/i.test(JSON.stringify(f.properties || {}))) o.gc++;
            if (f.id != null) o.numId++;
          });
          Object.entries(by).filter(([, o]) => o.geom.Point).forEach(([id, o]) => out.gl.push({ layer: id, source: o.source, n: o.n, geom: o.geom, gcInProps: o.gc, withId: o.numId, keys: [...o.keys].join(',') }));
          try { out.glSources = Object.entries(m.getStyle().sources || {}).map(([k, v]) => k + ':' + v.type); } catch (e) { /* ignore */ }
        });
      } catch (e) { out.glError = String(e && e.message || e); }
      try {
        const cnt = {}; map.eachLayer(l => { if (l.__gcct) return; const t = l._glMap ? 'webgl' : L.Marker && l instanceof L.Marker ? 'marker' : L.CircleMarker && l instanceof L.CircleMarker ? 'circleMarker' : L.LayerGroup && l instanceof L.LayerGroup ? 'group' : L.Path && l instanceof L.Path ? 'path' : L.GridLayer && l instanceof L.GridLayer ? 'grid' : 'other'; cnt[t] = (cnt[t] || 0) + 1; });
        out.leaflet = cnt;
        out.markersWithCode = markerCaches().filter(c => c.code).length; out.markersAll = markerCaches().length;
      } catch (e) { /* ignore */ }
      const mc = map.getContainer();
      out.dom = { markerIcons: mc.querySelectorAll('.leaflet-marker-icon:not([class*=gcct])').length, canvases: mc.querySelectorAll('canvas').length,
        imgs: [...new Set([...mc.querySelectorAll('.leaflet-marker-icon:not([class*=gcct]) img, img.leaflet-marker-icon')].map(i => (i.src || '').split('/').pop().split('?')[0]))].slice(0, 10) };
      console.log(JSON.stringify(out, null, 1)); return out;
    };
    function glCachesInView() {
      const out = [];
      try {
        map.eachLayer(l => {
          const m = l._glMap;
          if (!m || !m.queryRenderedFeatures) return;
          (m.queryRenderedFeatures() || []).forEach(f => {
            if (!f.geometry || f.geometry.type !== 'Point') return;
            const mm = JSON.stringify(f.properties || {}).match(/\bGC[0-9A-HJKMNP-TV-Z]{1,6}\b/i);
            if (!mm) return;
            const code = mm[0].toUpperCase(), [lng, lat] = f.geometry.coordinates, i = CACHE_INFO.get(code) || {};
            const q = i.posted && distM(i.posted, { lat, lng }) < 30 ? i.posted : { lat, lng };
            out.push({ code, ll: L.latLng(q.lat, q.lng), name: i.name || '' });
          });
        });
      } catch (e) { /* no WebGL map */ }
      const seen = new Set();
      return out.filter(c => !seen.has(c.code) && seen.add(c.code));
    }
    let glLearnt = 0;
    window.__gcctGlLearnt = () => glLearnt;
    function glDrawnCodes() {
      let set = null;
      try {
        map.eachLayer(l => {
          const m = l._glMap;
          if (!m || !m.queryRenderedFeatures) return;
          set = set || new Set();
          (m.queryRenderedFeatures() || []).forEach(f => {
            const props = f.properties || {}, mm = JSON.stringify(props).match(/\bGC[0-9A-HJKMNP-TV-Z]{1,6}\b/i);
            if (!mm) return;
            const code = mm[0].toUpperCase();
            set.add(code);
            // What the map itself knows about caches the site's search leaves out (your own): the type and
            // the exact posted position – so they get their 161 m circle like any other.
            try {
              const i = CACHE_INFO.get(code);
              if (i && i.type != null && i.posted) return;
              const tv = props.geocacheType ?? props.cacheType ?? props.typeId ?? props.type ?? props.gt;
              const tn = typeof tv === 'number' ? tv : /^\d{1,4}$/.test(String(tv ?? '')) ? Number(tv) : /tradi/i.test(String(tv || props.icon || '')) ? TRADITIONAL : null;
              const pt = f.geometry && f.geometry.type === 'Point' ? f.geometry.coordinates : null;
              const add = {};
              if ((!i || i.type == null) && tn != null) add.type = tn;
              if ((!i || !i.posted) && pt && isFinite(pt[0]) && isFinite(pt[1])) add.posted = { lat: +pt[1], lng: +pt[0] };
              if (Object.keys(add).length) { CACHE_INFO.set(code, Object.assign({ type: null, solved: false, corrected: null }, i || {}, add)); glLearnt++; }
            } catch (e) { /* ignore */ }
          });
        });
      } catch (e) { return null; }
      return set;
    }
    // /play/map draws its caches with WebGL: ask that map which cache features lie under the point.
    // A point feature's geometry is the cache's exact posted position; its properties hold the GC code.
    function glCachesNear(ll) {
      const out = [];
      try {
        map.eachLayer(l => {
          const m = l._glMap;
          if (!m || !m.project || !m.queryRenderedFeatures) return;
          const p = m.project([ll.lng, ll.lat]), r = SNAP_PX + 4;
          (m.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]]) || []).forEach(f => {
            const props = f.properties || {}, s = JSON.stringify(props);
            const mm = s.match(/\bGC[0-9A-HJKMNP-TV-Z]{1,6}\b/i);
            if (!mm || !f.geometry || f.geometry.type !== 'Point') return;
            const code = mm[0].toUpperCase(), [lng, lat] = f.geometry.coordinates, i = CACHE_INFO.get(code) || {};
            // The new map knows each cache's type: keep it (your own caches are not in the site's search).
            if (i.type == null) {
              const tv = props.geocacheType ?? props.cacheType ?? props.typeId ?? props.type ?? props.gt;
              const tn = typeof tv === 'number' ? tv : /^\d{1,4}$/.test(String(tv || '')) ? Number(tv) : /tradi/i.test(String(tv || props.icon || '')) ? TRADITIONAL : null;
              if (tn != null) { CACHE_INFO.set(code, Object.assign({ solved: false, corrected: null }, i, { type: tn })); }
            }
            const name = i.name || props.name || props.title || props.cacheName || '';
            // A solved cache is drawn at its corrected position: use the exact known one when it lies there.
            let at = L.latLng(lat, lng);
            [i.corrected, i.posted].filter(Boolean).forEach(q => { if (distM(q, at) < 3) at = L.latLng(q.lat, q.lng); });
            out.push({ ll: at, code, name: String(name), approx: false });
          });
        });
      } catch (e) { /* no WebGL map here */ }
      return out;
    }
    function nearestCache(ll) {
      try {
        const grid = cacheGrid();
        const list = grid
          ? [...cachePositions(grid).entries()].map(([code, p]) => {
              // The icon is at the posted or at the corrected coordinates (unfound and owned solved caches):
              // use whichever exact position lies at the icon, else the icon's estimated position.
              const i = CACHE_INFO.get(code) || {}, icon = L.latLng(p.lat, p.lng);
              const ex = [i.posted, i.corrected].filter(Boolean).map(q => L.latLng(q.lat, q.lng))
                .filter(q => distM(q, icon) <= 40).sort((a, b) => distM(a, icon) - distM(b, icon))[0];
              return { ll: ex || icon, code, name: p.name || i.name || '', approx: !ex };
            })
          : markerCaches();
        // Every cache the site's search has told us about counts too ("invisible icons"): solved caches at
        // their corrected position, the others at their posted position. Works on both maps, for caches you
        // own as well, whether or not the site draws them as markers, and with the circles off.
        try {
          const b = map.getBounds(), vb = b.pad ? b.pad(0.2) : b;
          CACHE_INFO.forEach((i, code) => {
            const q = i && (i.solved && i.corrected ? i.corrected : i.posted);
            if (q && vb.contains(L.latLng(q.lat, q.lng))) list.push({ ll: L.latLng(q.lat, q.lng), code, name: i.name || '', approx: false });
            // A solved cache whose icon still sits on the posted coordinates (e.g. found): snap there too.
            if (i && i.solved && i.corrected && i.posted && vb.contains(L.latLng(i.posted.lat, i.posted.lng)))
              list.push({ ll: L.latLng(i.posted.lat, i.posted.lng), code, name: i.name || '', approx: false });
          });
        } catch (e) { /* bounds not available */ }
        lastSnapList = list;
        // Solved positions shown with a mark count too, so right-clicking there snaps to the cache.
        lastSolved.forEach(sm => { const i = CACHE_INFO.get(sm.code) || {}; list.push({ ll: sm.ll, code: sm.code, name: i.name || '', approx: false }); });
        lastStages.forEach(w => { const i = CACHE_INFO.get(w.code) || {}; list.push({ ll: w.ll, code: w.code, name: (i.name || '') + (w.name ? ' – ' + w.name : ''), approx: false }); });
        glCachesNear(ll).forEach(c => list.push(c));
        const at = map.latLngToContainerPoint(ll);
        // Nearest within reach – a candidate that knows its GC code wins over one that doesn't.
        let best = null, bd = Infinity;
        const sf = siteFilter();
        list.forEach(c => {
          if (c.code && filteredOut(c.code, sf, c.ll)) return;     // hidden by the site's filters: not there
          const pt = map.latLngToContainerPoint(c.ll), d = Math.hypot(pt.x - at.x, pt.y - at.y);
          if (d > SNAP_PX) return;
          const better = !best || (!!c.code && !best.code) || (!!c.code === !!best.code && d < bd);
          if (better) { bd = d; best = c; }
        });
        if (!best) return null;
        // An estimated icon position, but the exact position of the same cache is known: use the exact one.
        if (best.approx && best.code) {
          let ex = null, ed = Infinity;
          list.forEach(c => { if (c.code === best.code && !c.approx) { const d = distM(c.ll, best.ll); if (d < ed) { ed = d; ex = c; } } });
          if (ex && ed <= 60) return Object.assign({}, ex, { name: best.name || ex.name });
        }
        return best;
      } catch (e) { return null; }
    }
    let noCacheTries = 0, noTypeTries = 0, typeWarned = false, autoStats = null, lastSolved = [], lastStages = [];
    // Small clickable mark at a stage or final: opens the cache page; the circle shows its 161 m.
    function stageMark(w) {
      const i = CACHE_INFO.get(w.code) || {};
      const m = L.marker(w.ll, {
        icon: L.divIcon({ className: 'gcct-stage' + (w.kind === 'final' ? ' fin' : ''), html: w.kind === 'final' ? icon('check', 10) : icon('pin', 10), iconSize: [18, 18], iconAnchor: [9, 9] }),
        title: `${w.code}${i.name ? ' · ' + i.name : ''} – ${w.kind === 'final' ? T('Final location') : T('Physical stage')}${w.name ? ': ' + w.name : ''}`,
        keyboard: false, riseOnHover: true,
      });
      m.__gcct = true;
      m.on('click', e => {
        if (e && e.originalEvent) L.DomEvent.stop(e.originalEvent);
        window.open('https://www.geocaching.com/geocache/' + encodeURIComponent(w.code), '_blank', 'noopener');
      });
      m.on('mouseover', () => window.__gcctMarkHover && window.__gcctMarkHover(w.code));
      m.on('mouseout', () => window.__gcctMarkHover && window.__gcctMarkHover(null));
      return m;
    }
    // Clickable mark at a solved position: opens the cache page in a new tab (right-click works as anywhere else).
    // The clickable mark is only for solved caches you have logged as found (and don't own): their icon
    // has gone back to the posted coordinates, so nothing else marks the solved spot.
    const wantsMark = i => !!(i && i.solved && i.found === true && i.owned !== true);
    // Your own solved caches (owned, or only known from their cache page because the search leaves them
    // out) get the same mark, right on top of the site's icon, so they show the same hover text.
    const ownMark = i => !!(i && i.solved && i.corrected && (i.owned === true || i.fromPage));
    const distM = (a, b) => {                 // metres between two points (haversine)
      const R = 6371008.8, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lng - a.lng) * r;
      const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2;
      return 2 * R * Math.asin(Math.sqrt(h));
    };
    // Mini type icons: the site's own icons when we can see where it keeps them (/play/map), else a coloured dot.
    const TYPE_ICON = { 2: ['traditional', '#02874d', 'T'], 3: ['multi', '#e98300', 'M'], 8: ['mystery', '#2c4d9a', '?'], 5: ['letterbox', '#002f6c', 'L'],
      1858: ['wherigo', '#3d9ad8', 'W'], 137: ['earthcache', '#1a5f8c', 'E'], 4: ['virtual', '#009bbb', 'V'], 11: ['webcam', '#009bbb', 'C'],
      6: ['event', '#ce4d10', 'E'], 13: ['cito', '#4a7c22', 'E'], 453: ['mega', '#ce4d10', 'E'], 7005: ['giga', '#ce4d10', 'E'], 12: ['locationless', '#6b6b6b', 'R'] };
    let siteIconDir;
    function siteIconBase() {
      if (siteIconDir) return siteIconDir;
      const im = document.querySelector('img[src$="/traditional.svg"], img[src$="/mystery.svg"], img[src$="/multi.svg"], img[src$="/solved.svg"], img[src$="/smiley.svg"]');
      if (im) siteIconDir = im.src.replace(/[^/]+$/, '');
      return siteIconDir || null;
    }
    // Solved caches you haven't found (and don't own) whose icon the site draws at the corrected position.
    window.__gcctAutoRefresh = () => { try { refreshAuto(true); } catch (e) { /* ignore */ } };
    function typeBadges(grid, view, sf, marks) {
      const out = [], st = load(STORE_STATE, {});
      if (st.typeBadge !== true || map.getZoom() < FAV_MIN_ZOOM) return out;
      try {
        const gridPos = grid ? cachePositions(grid) : null, shown = !grid ? siteShownCodes() : null;
        CACHE_INFO.forEach((i, code) => {
          if (!i.solved || !i.corrected || i.found === true || i.owned === true || i.type == null) return;
          if (window.__gcctLikelyOwn && window.__gcctLikelyOwn(code)) return;
          const ll = L.latLng(i.corrected.lat, i.corrected.lng);
          if (!view.contains(ll) || filteredOut(code, sf, i.posted)) return;
          if (gridPos) { const g = gridPos.get(code); if (!g || distM(g, ll) > 40) return; }
          else if (!shown || !shown.has(code)) return;
          out.push({ code, ll, type: i.type });
        });
      } catch (e) { /* ignore */ }
      return out;
    }
    function typeBadge(ll, type, left) {
      // The site's type icon, as in the cache list (a coloured dot if it can't be loaded).
      const t = TYPE_ICON[Number(type)] || [null, '#6b6b6b', ''];
      const dot = `<b style="background:${t[1]}"></b>`;
      const html = `<img src="/images/wpttypes/${encodeURIComponent(type)}.gif" alt="" onerror="this.outerHTML=this.dataset.fb" data-fb="${esc(dot)}">`;
      const m = L.marker(ll, { interactive: false, clickable: false, keyboard: false, ...labelPane(),
        icon: L.divIcon({ className: 'gcct-typelbl', html, iconSize: [13, 13], iconAnchor: left ? [16, -3] : [-3, -3] }) });
      m.__gcct = true;
      return m;
    }
    // gcctClickDebug() in the console, then click a cache: what lies under the pointer (tags and classes only).
    window.gcctClickDebug = () => {
      const h = e => {
        document.removeEventListener('pointerdown', h, true);
        const list = document.elementsFromPoint(e.clientX, e.clientY).slice(0, 8).map(el => {
          const cls = String(el.className && el.className.baseVal != null ? el.className.baseVal : el.className || '').split(/\s+/).filter(Boolean).slice(0, 4).join('.');
          const cs = getComputedStyle(el);
          return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} pe=${cs.pointerEvents} z=${cs.zIndex}`;
        });
        console.log('[gcct] under the pointer:\n' + list.join('\n'));
      };
      document.addEventListener('pointerdown', h, true);
      return 'Now click the cache icon once.';
    };
    let lastMapClick = -1e9;
    map.on('click', () => { lastMapClick = performance.now(); });
    function solvedMark(ll, code, ghost, small) {
      const i = CACHE_INFO.get(code) || {}, name = i.name || '';
      if (ghost) {
        // Invisible, the size of the site's icon: the site's icon stays visible and keeps its clicks (they
        // pass on to the map), while hovering shows only our text – the site's own hover text is held back.
        const g = L.marker(ll, {
          icon: L.divIcon({ className: 'gcct-solved gcct-ghost', html: '', iconSize: [24, 24], iconAnchor: [12, 12] }),
          title: `${code}${name ? ' · ' + name : ''} – ${T('Final location')}`, keyboard: false, bubblingMouseEvents: true,
        });
        g.__gcct = true;
        g.on('add', () => {
          const el = g.getElement ? g.getElement() : g._icon;
          if (el) ['mousemove', 'mouseover', 'mouseout', 'pointermove', 'pointerover', 'pointerout'].forEach(ev => el.addEventListener(ev, e => e.stopPropagation()));
          // The map never hears the mouse here, so tell the cache list directly.
          if (el) { el.addEventListener('mouseenter', () => window.__gcctMarkHover && window.__gcctMarkHover(code)); el.addEventListener('mouseleave', () => window.__gcctMarkHover && window.__gcctMarkHover(null)); }
        });
        // The site finds the cache under the pointer from its last mouse move, which the mark held back:
        // tell it where the pointer is just before the click passes on to the map.
        g.on('mousedown click', e => { try { map.fire('mousemove', { latlng: e.latlng || ll, layerPoint: e.layerPoint, containerPoint: e.containerPoint, originalEvent: e.originalEvent }); } catch (err) { /* ignore */ } });
        // The click belongs to the site's icon underneath. On /play/map that icon is a marker of its own: hand
        // the click to it. On /map (older Leaflet) the click is stopped before the map gets it, so the site's
        // popup wouldn't open: pass it on to the map ourselves when the map didn't get it.
        g.on('click', e => {
          const oe = e.originalEvent, el = g.getElement ? g.getElement() : g._icon;
          if (PLAY_MAP && oe && el) {
            let under = null;
            const pe = el.style.pointerEvents;
            try { el.style.pointerEvents = 'none'; under = document.elementFromPoint(oe.clientX, oe.clientY); } finally { el.style.pointerEvents = pe; }
            const icon = under && under.closest && under.closest('.leaflet-marker-icon');
            if (icon && icon !== el && !/gcct/.test(icon.className)) {
              const o = { bubbles: true, cancelable: true, clientX: oe.clientX, clientY: oe.clientY, button: 0, view: window };
              try { icon.dispatchEvent(new MouseEvent('mousedown', o)); icon.dispatchEvent(new MouseEvent('mouseup', o)); icon.dispatchEvent(new MouseEvent('click', o)); } catch (err) { /* ignore */ }
              return;
            }
          }
          const ev = { latlng: e.latlng || ll, layerPoint: e.layerPoint, containerPoint: e.containerPoint, originalEvent: oe };
          setTimeout(() => { if (performance.now() - lastMapClick > 80) { try { map.fire('click', ev); } catch (err) { /* ignore */ } } }, 0);
        });
        return g;
      }
      // A round blue badge with a question mark (solved puzzle), and a small green tick for "found".
      // Zoomed out (12–13): the size of the site's icons there, without the tick; below 12 just a blue dot.
      // Found: a yellow smiley like the site's own "found" icon (with the green tick); otherwise the blue "?".
      const found = i.found === true;
      const face = '<svg viewBox="0 0 24 24" width="100%" height="100%"><circle cx="8.6" cy="9.6" r="1.6" fill="#4a3500"/><circle cx="15.4" cy="9.6" r="1.6" fill="#4a3500"/><path d="M7 13.6c1.2 2.9 3 4.2 5 4.2s3.8-1.3 5-4.2" fill="none" stroke="#4a3500" stroke-width="1.9" stroke-linecap="round"/></svg>';
      const html = small === 'dot' ? `<span class="ic"><span class="fb${found ? ' fd' : ''}"></span></span>`
        : `<span class="ic"><span class="fb${found ? ' fd' : ''}">${found ? face : '?'}</span></span>${found && !small ? `<span class="tick">${icon('check', 8)}</span>` : ''}`;
      // The smiley the size of the site's own "found" icons (a little larger than the blue marks).
      const sz = small === 'dot' ? 13 : found ? (small ? 22 : 26) : small ? 20 : 24;
      const m = L.marker(ll, {
        icon: L.divIcon({ className: 'gcct-solved' + (found && small !== 'dot' ? ' fdm' : '') + (small === 'dot' ? ' dot' : small ? ' sm' : ''), html, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }),
        title: `${code}${name ? ' · ' + name : ''} – ${T('Final location')}`, keyboard: false, riseOnHover: true,
      });
      m.__gcct = true;
      m.on('click', e => {
        if (e && e.originalEvent) L.DomEvent.stop(e.originalEvent);
        window.open('https://www.geocaching.com/geocache/' + encodeURIComponent(code), '_blank', 'noopener');
      });
      // Marks don't pass the mouse on to the map, so tell the cache list directly.
      m.on('mouseover', () => window.__gcctMarkHover && window.__gcctMarkHover(code));
      m.on('mouseout', () => window.__gcctMarkHover && window.__gcctMarkHover(null));
      return m;
    }
    // Caches in view that the site's search left out (typically your own) once it has answered for the
    // area: read their exact posted / corrected coordinates from the cache page, two at a time, at most
    // 20 per view, from zoom 15 – so snapping, circles and the hover text know them without a right-click.
    const pcQueue = [];
    let pcBusy = 0;
    function pumpPageCoords() {
      while (pcBusy < 2 && pcQueue.length) {
        pcBusy++;
        fetchPageCoords(pcQueue.shift()).finally(() => { pcBusy--; pumpPageCoords(); });
      }
    }
    function queueUnseenCaches() {
      try {
        if (map.getZoom() < 15) return;
        const grid = cacheGrid();
        const codes = grid ? [...cachePositions(grid).keys()] : markerCaches().map(c => c.code).filter(Boolean);
        if (!codes.some(c => inSearch.has(c))) return;          // the search hasn't answered here yet
        // With My Hides off, more pages are read: that is how your own caches are recognised.
        const max = siteFilter().hides ? 60 : 20;
        codes.filter(c => !inSearch.has(c) && !pageCoordsTried.has(c) && !pcQueue.includes(c)).slice(0, max).forEach(c => pcQueue.push(c));
        pumpPageCoords();
      } catch (e) { /* ignore */ }
    }
    let pcTimer = null;
    map.on('moveend zoomend', () => { clearTimeout(pcTimer); pcTimer = setTimeout(queueUnseenCaches, 1500); });
    setTimeout(queueUnseenCaches, 3000);

    window.__gcctAutoStats = () => autoStats;
    let circleWhy = [];
    // gcctCircleDebug() in the console: why each circle in view is drawn, and the state of the site's cache list.
    window.gcctCircleDebug = function () {
      const grid = cacheGrid(), z = map.getZoom();
      const keys = grid ? Object.keys(grid._cache) : [];
      const out = { zoom: z, filterRefreshes: invStats, cacheList: grid ? { tiles: keys.length, atThisZoom: keys.filter(k => k.startsWith(z + '_')).length,
        stale: keys.filter(k => staleGrid.has(grid._cache[k])).length, empty: keys.filter(k => !grid._cache[k]).length } : 'none',
        tileImagesInPage: document.querySelectorAll('.leaflet-tile-pane img[src*="map.png"]').length,
        circles: circleWhy.slice(0, 40) };
      const bySrc = {};
      circleWhy.forEach(c => { bySrc[c.from] = (bySrc[c.from] || 0) + 1; });
      out.bySource = bySrc;
      // /play/map: is the site's icon nearest each circle actually visible, and if not, why not.
      let mk = [];
      const iconState = m => {
        const el = m.layer && (m.layer.getElement ? m.layer.getElement() : m.layer._icon);
        if (!el) return 'no element';
        if (hiddenIcons.has(el)) return 'hidden by gcct';
        if (!el.isConnected) return 'not in page';
        const cs = getComputedStyle(el), r = el.getBoundingClientRect();
        if (cs.display === 'none') return 'display none';
        if (cs.visibility === 'hidden') return 'visibility hidden';
        if (+cs.opacity === 0) return 'opacity 0';
        if (r.width < 2 || r.height < 2) return 'size ' + Math.round(r.width) + 'x' + Math.round(r.height);
        const img = el.tagName === 'IMG' ? el : el.querySelector('img, svg, canvas');
        if (!img && !(el.textContent || '').trim() && cs.backgroundImage === 'none') return 'empty (' + el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ')[0] + ')';
        return 'visible';
      };
      if (PLAY_MAP) {
        try {
          mk = markerCaches();
          out.siteIcons = mk.length;
          const g = glDrawnCodes(); out.mapDrawn = g ? g.size : null;
          const st = {}; mk.forEach(m => { const s = iconState(m); st[s] = (st[s] || 0) + 1; });
          out.siteIconStates = st;
          out.hidePosted = hidePostedOn; out.marks = marksOn;
          const one = mk.find(m => m.layer && (m.layer._icon || (m.layer.getElement && m.layer.getElement())));
          if (one) { const el = one.layer._icon || one.layer.getElement(); out.sampleIcon = el.outerHTML.replace(/\s(src|href)="[^"]*"/g, ' $1="…"').slice(0, 300); }
        } catch (e) { out.err = String(e); }
      }
      const nearest = c => {
        if (!mk.length || !c.at) return '';
        let best = null, bd = 1e9;
        mk.forEach(m => { const d = distM(m.ll, { lat: c.at[0], lng: c.at[1] }); if (d < bd) { bd = d; best = m; } });
        let s = best ? ' | nearest site icon ' + Math.round(bd) + ' m: ' + iconState(best) : '';
        // Our own mark (smiley / blue "?") for this cache, if any.
        const ours = [...liveMarks.entries()].filter(([k]) => k.split('|')[1] === c.code && k[0] === 's').map(([, l]) => l);
        if (ours.length) s += ' | gcct mark: ' + iconState({ layer: ours[0] }) + (ours[0]._map ? '' : ' (not on map)');
        else if (CACHE_INFO.get(c.code) && CACHE_INFO.get(c.code).solved) s += ' | gcct mark: none';
        return s;
      };
      out.circlesDrawn = autoLayer.getLayers().length;
      console.log('[gcct] circles ' + JSON.stringify(Object.assign({}, out, { circles: undefined })) + '\n' + circleWhy.slice(0, 40).map(c => c.from + ' ' + c.code + (c.found != null ? ' found=' + c.found : '') + nearest(c)).join('\n'));
      return out;
    };
    window.__gcctInfoChanged = () => { clearTimeout(window.__gcctInfoT); window.__gcctInfoT = setTimeout(() => refreshAuto(), 300); if (window.__gcctFavKick) window.__gcctFavKick(); (window.__gcctInfoHooks || []).forEach(f => { try { f(); } catch (e) { /* ignore */ } }); };
    // The sidebar filters on /map, read from its buttons: a filter that is off has the class
    // "ct_untoggled" (My Finds = ct_mf, My Hides = ct_mo, My DNFs = ct_mdnf, types = ct_toggle with
    // data-typeid). The site's cache list itself ignores these filters, so we apply them ourselves.
    // A click on a filter button is acted on at once: the site only flips the button's class after
    // asking its server, so until then the click's expected result is used.
    const predicted = new WeakMap();              // button -> { wasOff, off, t }
    const isOff = b => {
      const now = b.classList.contains('ct_untoggled') || !b.classList.contains('ct_displayed');
      const p = predicted.get(b);
      if (p && now === p.wasOff && Date.now() - p.t < 5000) return p.off;   // still waiting for the site
      return now;
    };
    document.addEventListener('click', e => {
      const b = e.target && e.target.closest && e.target.closest('button.ct_toggle[data-typeid], button.ct_mf, button.ct_mo, button.ct_mdnf');
      if (!b) return;
      const raw = b.classList.contains('ct_untoggled') || !b.classList.contains('ct_displayed');
      predicted.set(b, { wasOff: raw, off: !isOff(b), t: Date.now() });   // (clicked twice quickly: back again)
      filterChangedAt = Date.now();
      // After the site's own click handling, not before it.
      setTimeout(() => { try { refreshAuto(true); } catch (err) { /* ignore */ } if (window.__gcctRefreshFav) window.__gcctRefreshFav(); }, 0);
    }, true);
    function siteFilter() {
      const off = sel => { const b = document.querySelector(sel); return !!b && isOff(b); };
      const types = new Set([...document.querySelectorAll('button.ct_toggle[data-typeid]')]
        .filter(isOff).map(b => Number(b.dataset.typeid)));
      return { finds: off('button.ct_mf'), hides: off('button.ct_mo'), dnfs: off('button.ct_mdnf'), types,
        sig: [off('button.ct_mf'), off('button.ct_mo'), off('button.ct_mdnf'), [...types].sort().join(',')].join('|') };
    }
    // Your own caches: the site's search leaves them out. So a cache on the map, inside an area whose
    // search answer was complete, that the answer did not contain, is taken to be yours.
    function likelyOwn(code, ll) {
      const i = CACHE_INFO.get(code) || {};
      // Your name as owner counts first – the site's own "owned" flag is not always right.
      if (i.owned === true || i.fromPage || (i.ownerName && i.ownerName === myName())) return true;
      if (i.owned === false) return false;
      if (inSearch.has(code) || !ll) return false;
      const p = L.latLng(ll.lat, ll.lng);
      return searchedComplete.some(a => a.contains(p));
    }
    function filteredOut(code, f, ll) {
      if (!code) return false;
      const i = CACHE_INFO.get(code) || {};
      if (f.finds && i.found === true) return true;
      if (f.hides && likelyOwn(code, ll || i.posted)) return true;
      if (f.types.size && i.type != null && f.types.has(Number(i.type))) return true;
      return false;
    }
    window.__gcctFilteredOut = code => filteredOut(code, siteFilter(), knownPos.get(code));
    window.__gcctLikelyOwn = code => likelyOwn(code, knownPos.get(code) || (CACHE_INFO.get(code) || {}).posted);
    // React the moment a filter button changes state (the site may change it only after asking its server).
    let lastFilterSig = siteFilter().sig;
    new MutationObserver(timed('filterWatch', muts => {
      if (!muts.some(m => m.target.matches && m.target.matches('.ct_toggle, .pt_toggle, .ct_mf, .ct_mo, .ct_mdnf'))) return;
      const s = siteFilter().sig;
      if (s !== lastFilterSig) {
        filterChangedAt = Date.now();
        setTimeout(queueUnseenCaches, 300);
        try { refreshAuto(true); } catch (e) { /* ignore */ }
        if (window.__gcctRefreshFav) window.__gcctRefreshFav();
        if (window.__gcctClRefresh) window.__gcctClRefresh();      // the cache list follows the filters at once
      }
      lastFilterSig = s;
    })).observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });
    // Does the site leave this cache out right now (its sidebar filters)? Only answered where we can
    // tell: on /map, where the site's cache list for that spot is loaded at this zoom but lacks the
    // cache; on /play/map, from the caches its WebGL map has drawn in view. Otherwise "no".
    function siteHides(grid) {
      try {
        if (grid) {
          const z = map.getZoom(), drawn = new Set(rawCachePositions(grid).keys());
          const tileOf = q => { const n = 2 ** z, x = Math.floor((q.lng + 180) / 360 * n), r = q.lat * Math.PI / 180;
            const y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); return `${z}_${x}_${y}`; };
          return (code, q) => { const tl = q && grid._cache[tileOf(q)]; return !!tl && !!tl.data && !drawn.has(code); };
        }
        const gl = glDrawnCodes();
        if (gl && gl.size) {
          const b = map.getBounds();
          return (code, q) => !!q && !gl.has(code) && b.contains(L.latLng(q.lat, q.lng));
        }
      } catch (e) { /* no information */ }
      return () => false;
    }
    // On /play/map the solved-cache icons only come with the site's own search, like its icons do.
    // A cache counts as shown when the site draws its icon now, or its own latest search returned it.
    // The site's search answers can't be read on /play/map, so we note the area it searched: the view when
    // the map opened, and the view each time "Search this area" is pressed (by you or by us). The site only
    // draws icons for that area, so the solved-cache icons are kept to it too.
    let drawnNow = null, syncSkipped = [], searchedArea = null;
    const inSiteSearch = (code, ll) => {
      if (!PLAY_MAP) return true;
      const ss = siteShownCodes();
      const ok = (ss && ss.has(code)) || (!!drawnNow && drawnNow.has(code));
      if (!ok && syncSkipped.length < 30) syncSkipped.push(code);
      return ok;
    };
    // /play/map: when the site adds or removes its cache icons, our extras follow at once.
    if (PLAY_MAP) {
      let iconT = null;
      const iconsChanged = e => {
        const l = e && e.layer;
        if (!l || l.__gcct || !(l instanceof L.Marker || (L.LayerGroup && l instanceof L.LayerGroup))) return;
        clearTimeout(iconT);
        iconT = setTimeout(() => { siteShownCache = null; try { refreshAuto(true); } catch (err) { /* ignore */ } try { syncPostedIcons(); } catch (err) { /* ignore */ } if (window.__gcctFavKick) window.__gcctFavKick(); }, 150);
      };
      map.on('layeradd', iconsChanged);
      map.on('layerremove', iconsChanged);
    }
    if (PLAY_MAP) {
      const noteArea = () => { try { const b = map.getBounds(); searchedArea = b.pad ? b.pad(0.02) : b; } catch (e) { /* not ready */ } };
      const later = () => [300, 1200, 2500].forEach(t => setTimeout(() => { try { refreshAuto(true); } catch (e) { /* ignore */ } }, t));
      if (map._loaded) noteArea(); else map.whenReady ? map.whenReady(noteArea) : map.once('load', noteArea);
      document.addEventListener('click', e => {
        try {
          const b = e.target && e.target.closest && e.target.closest('button, [role=button], a');
          if (!b || !SEARCH_AREA_RE.test((b.textContent || '').replace(/\s+/g, ' '))) return;
          if (window.__gcctSiteSearched) window.__gcctSiteSearched();
          noteArea(); later();
        } catch (err) { /* ignore */ }
      }, true);
    }
    window.gcctSyncDebug = () => {
      const o = { siteSearchPath, siteSearch: siteSearch ? siteSearch.size : null, searches: siteSearchGen, drawnNow: drawnNow ? drawnNow.size : null, siteIcons: (() => { try { return markerCaches().length; } catch (e) { return null; } })(), siteShown: siteShownCodes() ? siteShownCodes().size : null, ourSearch: Object.assign({}, searchState), searchedArea: !!searchedArea, inSearchedArea: searchedArea ? searchedArea.contains(map.getCenter()) : null,
        solvedMarksHeldBack: syncSkipped.length, siteSearches: Object.assign({}, siteSearchLog, { recent: (siteSearchLog.recent || []).slice() }), pressedAgain: window.__gcctAutoSearchTest, zoom: map.getZoom() };
      console.log(JSON.stringify(o, null, 1)); return o;
    };
    refreshAuto = timed('refreshAuto', refreshAuto);
    function refreshAuto(force) {
      try {
        if (!(autoOn || marksOn || (api.typeBadgeOn && api.typeBadgeOn())) || map.getZoom() < MARK_MIN_ZOOM) {
          autoLayer.clearLayers(); syncMarks([]); autoSig = ''; syncPostedIcons();
          if (lastSolved.length) { lastSolved = []; if (window.__gcctFavKick) window.__gcctFavKick(); }
          return;
        }
        const grid = cacheGrid();
        let all, extra = '';
        if (grid) {
          requestMissingGrids(grid);
          all = [...cachePositions(grid).entries()].map(([code, p]) => ({ code, ll: L.latLng(p.lat, p.lng) }));
          extra = Object.keys(grid._cache).length;
        } else {
          all = markerCaches();
          all.forEach(c => { c.src = 'site icon'; });
          // /play/map draws most caches with WebGL, not as markers: add every cache that map shows, at its
          // exact posted position, so each one can get its circle.
          const have = new Set(all.map(c => c.code).filter(Boolean));
          glCachesInView().forEach(c => { if (!have.has(c.code)) { have.add(c.code); c.src = 'map drawing'; all.push(c); } });
          // And every cache the site's own search has returned for this area, at its posted coordinates
          // (the search covers what the map shows, your own caches included).
          try {
            const vb = map.getBounds().pad(0.3), drawnGl = glDrawnCodes();
            const ssc = siteShownCodes();
            const shownGl = drawnGl && drawnGl.size ? drawnGl : ssc;      // when we can tell which the site draws: only those
            CACHE_INFO.forEach((i, code) => {
              if (have.has(code) || !inSearch.has(code) || !i.posted || !vb.contains(L.latLng(i.posted.lat, i.posted.lng))) return;
              if (shownGl && !shownGl.has(code)) return;
              have.add(code); all.push({ code, ll: L.latLng(i.posted.lat, i.posted.lng), name: i.name || '', src: 'site search' });
            });
          } catch (e) { /* no bounds yet */ }
        }
        const sf = siteFilter();
        all = all.filter(c => !filteredOut(c.code, sf, c.ll));
        // Only traditional caches and caches with solved coordinates get a circle.
        // A circle is drawn when any part of it can be in view: its centre may be up to 161 m outside.
        // Solved caches are judged by their solved position, not by where the site draws their icon.
        const bounds0 = map.getBounds(), view0 = bounds0.pad ? bounds0.pad(0.25) : bounds0;
        const mLat = 200 / 111320, mLng = 200 / (111320 * Math.max(0.05, Math.cos(map.getCenter().lat * Math.PI / 180)));
        const near = ll => ll.lat >= bounds0.getSouth() - mLat && ll.lat <= bounds0.getNorth() + mLat &&
          ll.lng >= bounds0.getWest() - mLng && ll.lng <= bounds0.getEast() + mLng;
        const visible = all.filter(c => view0.contains(c.ll));
        // Search each area once per visit: remembered types are not enough, since solved coordinates
        // are only known from the site's current answer.
        if (visible.some(c => !c.code || !inSearch.has(c.code))) searchArea(map.getBounds());
        const pos = [], solvedMarks = [], done = new Set();
        circleWhy = [];
        if (PLAY_MAP) { syncSkipped = []; const g = glDrawnCodes(); drawnNow = g || null; }
        let unknown = 0;
        all.forEach(c => {
          const p = circlePosition(c.code, c.ll);
          if (!p) {
            if (view0.contains(c.ll) && (!c.code || !CACHE_INFO.has(c.code) || CACHE_INFO.get(c.code).type == null)) unknown++;
            return;
          }
          if (c.code) done.add(c.code);
          const sp = L.latLng(p.lat, p.lng);
          if (!near(sp)) return;
          pos.push(sp);
          circleWhy.push({ code: c.code, from: c.src || 'cache list', at: [+sp.lat.toFixed(5), +sp.lng.toFixed(5)] });
          // A solved cache whose icon is elsewhere (found caches go back to the posted coordinates):
          // put a clickable mark in the middle of its circle.
          const ci = c.code && CACHE_INFO.get(c.code);
          // Your own solved caches keep the site's icon: an invisible mark on top of it only gives the hover text.
          if (ci && !inSiteSearch(c.code, sp)) { /* /play/map: the site doesn't show it yet – wait for its search */ }
          else if (ci && wantsMark(ci) && distM(sp, c.ll) > 10) solvedMarks.push({ ll: sp, code: c.code });
          // Every other solved cache (your own, and ones you haven't found) whose icon sits on the corrected spot.
          else if (ci && ci.solved && ci.corrected && !wantsMark(ci) && distM(sp, c.ll) <= 25) solvedMarks.push({ ll: sp, code: c.code, ghost: true });
        });
        // Physical stages and finals from the cache pages (multis, mysteries, Wherigos, letterboxes).
        const wanted = visible.filter(c => c.code && STAGE_TYPES.has((CACHE_INFO.get(c.code) || {}).type) && !stagesOf(c.code)).slice(0, 40).map(c => c.code);
        // Physical stages and finals are only shown with the circles.
        if (autoOn && wanted.length && map.getZoom() >= STAGE_MIN_ZOOM) fetchStages(wanted);
        const stageMarks = [];
        if (autoOn && map.getZoom() >= AUTO_MIN_ZOOM) all.forEach(c => {
          const st = c.code && stagesOf(c.code);
          if (!st) return;
          st.forEach(([la, ln, kind, nm, at]) => {
            const ex = (CACHE_INFO.get(c.code) || {}).posted;
            if (at === 'posted') { la = ex ? ex.lat : c.ll.lat; ln = ex ? ex.lng : c.ll.lng; }
            const sp = L.latLng(la, ln);
            if (!near(sp) || pos.some(q => distM(q, sp) < 5)) return;
            pos.push(sp);
            stageMarks.push({ ll: sp, code: c.code, kind, name: nm });
          });
        });
        lastStages = stageMarks;
        // Solved caches whose icon is not on the map at all right now (zoomed in away from it).
        const hiddenBySite = siteHides(grid);
        CACHE_INFO.forEach((i, code) => {
          if (done.has(code) || !i.solved || !i.corrected || !(seenThisVisit.has(code) || i.fromPage || i.fromStore)) return;
          // Filtered out in the site's sidebar (type, my finds, my hides …): no circle or mark either.
          if (filteredOut(code, sf, i.posted) || hiddenBySite(code, i.found === true ? i.posted : i.corrected)) return;
          // /play/map: where the site's icon for this cache would be in view but the site hasn't drawn it (its
          // search hasn't covered this area yet), no circle or mark either – they come with the site's icons.
          if (PLAY_MAP) {
            const ss = siteShownCodes(), spot = i.found === true ? i.posted : i.corrected;
            if (ss && !ss.has(code) && spot && bounds0.contains(L.latLng(spot.lat, spot.lng))) return;
          }
          const sp = L.latLng(i.corrected.lat, i.corrected.lng);
          if (!near(sp)) return;
          pos.push(sp);
          circleWhy.push({ code, from: 'solved, icon elsewhere', found: i.found, at: [+sp.lat.toFixed(5), +sp.lng.toFixed(5)] });
          // The mark always comes with the circle: the site's icon is elsewhere (often outside the view, where
          // the site doesn't show it), so waiting for it would leave the circle empty.
          if (wantsMark(i) || ownMark(i)) solvedMarks.push({ ll: sp, code });
        });
        autoStats = { caches: all.length, inView: visible.length, circles: autoOn ? pos.length : 0, marks: solvedMarks.length + lastStages.length, unknownType: unknown };
        if (visible.length && unknown === visible.length && !typeWarned && ++noTypeTries === 6) {
          typeWarned = true;
          toast(T('The cache types are not known yet, so no 161 m circles are drawn. (Details: type gcctReport() in the console.)'));
        }
        if (unknown < visible.length) noTypeTries = 0;
        if (!all.length) {
          // Give the site a few seconds to load caches before saying anything.
          if (++noCacheTries === 5 && !gridWarned) {
            gridWarned = true;
            toast(T('No geocache positions found on this map yet, so no circles can be drawn. (Details: type gcctReport() in the console.)'));
            console.warn('[gcct] no cache positions: no UTFGrid and no markers found');
          }
        } else noCacheTries = 0;
        const bounds = map.getBounds();
        const sig = [sf.sig, autoOn, marksOn, map.getZoom(), bounds.toBBoxString ? bounds.toBBoxString() : JSON.stringify(bounds), pos.length, all.length, extra, CACHE_INFO.size, siteSearchGen].join('|');
        if (!force && sig === autoSig) return;
        autoSig = sig;
        autoLayer.clearLayers();
        const view = bounds.pad ? bounds.pad(0.25) : bounds;
        const circlesNow = autoOn && map.getZoom() >= AUTO_MIN_ZOOM;   // at zoom 12–14 only the marks
        const smallMarks = map.getZoom() < MARK_FULL_ZOOM ? (map.getZoom() < MARK_DOT_ZOOM ? 'dot' : 'small') : false;
        if (circlesNow) pos.forEach(ll => autoLayer.addLayer(geoCircle(ll, 161, AUTO_STYLE)));
        const nameOf = c => (CACHE_INFO.get(c) || {}).name || '', foundOf = c => (CACHE_INFO.get(c) || {}).found === true;
        syncMarks([
          ...(marksOn ? solvedMarks : []).filter(m => !(m.ghost && smallMarks)).map(m => [`s|${m.code}|${m.ll.lat.toFixed(6)},${m.ll.lng.toFixed(6)}|${!!m.ghost}|${foundOf(m.code)}|${nameOf(m.code)}|${smallMarks}`, () => solvedMark(m.ll, m.code, m.ghost, smallMarks)]),
          // A small type icon at the bottom right of the site's "solved" icon (not found, not your own):
          // that icon says nothing about the type.
          ...(smallMarks ? [] : typeBadges(grid, view, sf, solvedMarks)).map(m => [`t|${m.code}|${m.ll.lat.toFixed(6)},${m.ll.lng.toFixed(6)}|${m.type}|${m.left ? 'l' : 'r'}`, () => typeBadge(m.ll, m.type, m.left)]),
          ...lastStages.map(m => [`w|${m.code}|${m.ll.lat.toFixed(6)},${m.ll.lng.toFixed(6)}|${m.kind}|${m.name}|${nameOf(m.code)}`, () => stageMark(m)]),
        ]);
        lastSolved = marksOn ? solvedMarks : [];      // the marks button alone decides whether they show
        syncPostedIcons();
        if (window.__gcctFavKick) window.__gcctFavKick();          // hearts and D/T at the marks
      } catch (e) { console.error('[gcct] auto circles failed', e); }
    }
    // --- Previous view: the last 10 places you were on the map --------------------------------------
    let backBtn = null, viewHist = [], viewCur = null, viewTarget = null, viewT = null;
    const VIEW_MAX = 10;
    function syncBackBtn() {
      if (!backBtn) return;
      backBtn.classList.toggle('disabled', !viewHist.length);
      backBtn.title = T('Previous view ({n} back)', { n: viewHist.length });
      backBtn.setAttribute('aria-label', backBtn.title);
    }
    const viewNow = () => ({ c: map.getCenter(), z: map.getZoom() });
    const sameView = (a, b) => {
      if (!a || !b || a.z !== b.z) return false;
      try { const p = map.latLngToContainerPoint(a.c), q = map.latLngToContainerPoint(b.c); return Math.hypot(p.x - q.x, p.y - q.y) < 40; } catch (e) { return false; }
    };
    function noteView() {
      let v;
      try { v = viewNow(); } catch (e) { return; }
      if (viewTarget && sameView(viewTarget, v)) { viewTarget = null; viewCur = v; syncBackBtn(); return; }   // our own jump back
      viewTarget = null;
      if (viewCur && !sameView(viewCur, v)) {
        viewHist.push(viewCur);
        if (viewHist.length > VIEW_MAX) viewHist.shift();
      }
      viewCur = v;
      syncBackBtn();
    }
    // A view counts as soon as the map stops (every zoom step and every pan is a step back).
    map.on('moveend', () => { clearTimeout(viewT); viewT = setTimeout(noteView, 150); });
    if (map._loaded) setTimeout(noteView, 0); else map.whenReady(() => setTimeout(noteView, 0));
    function goBackView() {
      if (!viewHist.length) return;
      const v = viewHist.pop();
      viewCur = v; viewTarget = v;
      if (!sameView(v, viewNow())) map.setView(v.c, v.z, { animate: false });
      syncBackBtn();
    }

    // --- Show on map: one panel for everything drawn on top of the caches ------------------------------
    let showBtn = null, showPanel = null;
    const showItems = () => {
      const fav = api.favSettings ? api.favSettings() : { show: false, min: 10 };
      return [
        { k: 'circles', ic: 'circles', name: T('161 m circles'), sub: T('Traditional caches, solved caches and physical stages'), z: AUTO_MIN_ZOOM, on: autoOn, set: v => setAuto(v), red: true },
        { k: 'marks', ic: 'solved', name: T('Marks at solved caches'), sub: T('Smiley when found, blue ? when the icon is elsewhere'), z: MARK_MIN_ZOOM, on: marksOn, set: v => setMarks(v) },
        { k: 'fav', ic: 'heart', name: T('Favourite points'), sub: null, z: FAV_MIN_ZOOM, on: !!fav.show, set: v => { if (api.setFavShow) api.setFavShow(v); }, min: fav.min },
        { k: 'dt', ic: 'dt', name: T('Difficulty/terrain (D/T)'), sub: null, z: FAV_MIN_ZOOM, on: !!(api.dtSettings && api.dtSettings().show), set: v => { if (api.setDtShow) api.setDtShow(v); } },
        { k: 'ftf', ic: 'flag', name: T('FTF – not found yet'), sub: null, z: FAV_MIN_ZOOM, on: !!(api.ftfSettings && api.ftfSettings().show), set: v => { if (api.setFtfShow) api.setFtfShow(v); } },
        ...(PLAY_MAP ? [{ k: 'hideposted', ic: 'eyeoff', name: T('Hide the site’s icon at the posted coordinates'), sub: T('Solved caches you have found: only the smiley at the solved spot is left (with the marks on)'), z: null, on: hidePostedOn, set: v => setHidePosted(v) }] : []),
        { k: 'type', ic: 'tag', name: T('Type icon on solved caches'), sub: T('The site’s “solved” icon doesn’t show the type'), z: FAV_MIN_ZOOM, on: !!(api.typeBadgeOn && api.typeBadgeOn()), set: v => { if (api.setTypeBadge) api.setTypeBadge(v); } },
      ];
    };
    // Green edge while the panel is open (like Route and the cache list) – favourite points, D/T and FTF
    // are on by default, so "anything on" would be green all the time.
    function syncShowBtn() {
      if (!showBtn) return;
      showBtn.classList.toggle('active', !!(showPanel && showPanel.isConnected));
      if (showPanel && showPanel.isConnected) renderShowPanel();
    }
    window.__gcctFavBtnSync = syncShowBtn;
    map.on('zoomend', syncShowBtn);
    function renderShowPanel() {
      const z = map.getZoom();
      showPanel.innerHTML = `<div class="hd"><b>${esc(T('Show on map'))}</b><span class="x" title="${esc(T('Close (Esc)'))}">${icon('x', 16)}</span></div>` +
        showItems().map(x => {
          const wait = x.on && x.z != null && z < x.z;
          return `<label class="row${x.on ? ' on' : ''}${wait ? ' wait' : ''}${x.red ? ' red' : ''}" data-k="${x.k}"><span class="i">${icon(x.ic, 18)}</span>
            <span class="t"><span class="n">${esc(x.name)}</span>${x.sub ? `<span class="s">${esc(x.sub)}</span>` : ''}
            ${x.z == null ? '' : `<span class="z">${wait ? esc(T('Zoom in to {z} to see it', { z: x.z })) : esc(T('From zoom {z}', { z: x.z }))}</span>`}
            ${x.k === 'fav' ? `<span class="fmin">${esc(T('From'))} <input type="number" min="0" step="1" value="${x.min ?? 10}"> ${esc(T('points'))}</span>` : ''}</span>
            <input type="checkbox" class="sw" ${x.on ? 'checked' : ''}></label>`;
        }).join('') + `<p class="ft">${esc(T('Hide all geocaches with the eye button in the toolbar.'))}</p>`;
      showPanel.querySelector('.x').onclick = closeShowPanel;
      // Drag it by its title bar; the place is remembered (like the dialogs).
      const hd = showPanel.querySelector('.hd');
      hd.title = T('Drag to move');
      hd.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('.x')) return;
        e.preventDefault(); e.stopPropagation();
        const r = showPanel.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
        const mv = ev => {
          if (ev.buttons === 0) return up();
          const vw = document.documentElement.clientWidth;
          showPanel.style.left = Math.max(0, Math.min(vw - 80, ev.clientX - ox)) + 'px';
          showPanel.style.top = Math.max(0, Math.min(innerHeight - 50, ev.clientY - oy)) + 'px';
        };
        const up = () => {
          window.removeEventListener('pointermove', mv, true);
          ['pointerup', 'pointercancel'].forEach(t => window.removeEventListener(t, up, true));
          const q = showPanel.getBoundingClientRect(), all = load('gcct.dlgPos', {});
          all.show = { left: Math.round(q.left), top: Math.round(q.top) };
          save('gcct.dlgPos', all);
        };
        window.addEventListener('pointermove', mv, true);
        ['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, up, true));
      });
      showPanel.querySelectorAll('.row').forEach(r => {
        const it = showItems().find(x => x.k === r.dataset.k);
        r.querySelector('input.sw').onchange = e => { it.set(e.target.checked); syncShowBtn(); };
        const mi = r.querySelector('.fmin input');
        if (mi) {
          ['click', 'mousedown', 'pointerdown'].forEach(ev => mi.addEventListener(ev, e => e.stopPropagation()));
          mi.oninput = () => { const v = Number(mi.value); if (isFinite(v) && v >= 0 && api.setFavMin) api.setFavMin(v); };
        }
      });
    }
    function placeShowPanel() {
      const r = showBtn.getBoundingClientRect(), w = showPanel.offsetWidth || 300, h = showPanel.offsetHeight || 400;
      const vw = document.documentElement.clientWidth, vh = innerHeight;
      // Where you last dragged it (kept inside the window), if you have.
      const sv = load('gcct.dlgPos', {}).show;
      if (sv && isFinite(sv.left) && isFinite(sv.top)) {
        showPanel.style.left = Math.max(0, Math.min(vw - 120, sv.left)) + 'px';
        showPanel.style.top = Math.max(0, Math.min(vh - 60, sv.top)) + 'px';
        return;
      }
      let left, top;
      if (r.left + r.width / 2 > vw / 2) left = r.left - w - 8; else left = r.right + 8;
      top = r.top;
      if (r.width > r.height * 1.5 || r.top < 60 || r.bottom > vh - 60) {     // a toolbar along the top or bottom edge
        left = Math.min(vw - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
        top = r.top < vh / 2 ? r.bottom + 8 : r.top - h - 8;
      }
      showPanel.style.left = Math.max(8, Math.min(vw - w - 8, left)) + 'px';
      showPanel.style.top = Math.max(8, Math.min(vh - h - 8, top)) + 'px';
    }
    function closeShowPanel() { if (showPanel) { showPanel.remove(); showPanel = null; } if (showBtn) showBtn.classList.remove('open', 'active'); }
    function toggleShowPanel() {
      if (showPanel) { closeShowPanel(); return; }
      showPanel = document.createElement('gcct-showpanel');
      showPanel.className = 'gcct-showp';
      L.DomEvent.disableClickPropagation(showPanel);
      L.DomEvent.disableScrollPropagation(showPanel);
      showPanel.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') closeShowPanel(); });
      (document.fullscreenElement || document.body).appendChild(showPanel);
      renderShowPanel();
      placeShowPanel();
      showBtn.classList.add('open', 'active');
    }
    document.addEventListener('pointerdown', e => {
      if (showPanel && !showPanel.contains(e.target) && !(showBtn && showBtn.contains(e.target))) closeShowPanel();
    }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && showPanel) closeShowPanel(); });

    // --- Help: a one-page overview --------------------------------------------------------------------
    function openHelp() {
      const no = LANG === 'no', base = 'https://knutos.github.io/custom-tiles/docs/';
      const guide = base + (no ? 'Geocaching-Map-Custom-Tile-Layers-Brukerveiledning.pdf' : 'Geocaching-Map-Custom-Tile-Layers-Guide.pdf');
      const r = (ic, t) => `<tr><td>${icon(ic, 18)}</td><td>${t}</td></tr>`;
      const d = api.openDialog(T('Help'), `
        <h4 class="sec">${T('The toolbar')}</h4>
        <table class="help">
          ${r('layers', T('<b>Map layers</b> – background maps and overlays; add your own.'))}
          ${r('back', T('<b>Previous view</b> – back to where you were, up to 10 steps.'))}
          ${r('search', T('<b>Search</b> places, addresses, coordinates and GC codes ( / ). <b>Home</b>, <b>my location</b> and <b>fullscreen</b> follow.'))}
          ${r('ruler', T('<b>Measure</b> – click points (a click on a cache snaps to it), double-click for a new line, Esc to stop.'))}
          ${r('route', T('<b>Route</b> – geocaches and pins in order, downloaded as GPX for your GPS.'))}
          ${PLAY_MAP ? '' : r('list', T('<b>Geocaches on the map</b> – a list that follows the map (only on /map; /play/map has its own).'))}
          ${r('print', T('<b>Print the map</b> – what the map shows now, with a title of your own and a scale bar.'))}
          ${r('sliders', T('<b>Show on map</b> – 161 m circles, marks at solved caches, favourite points, D/T, FTF and type icons, each with the zoom it shows from.'))}
          ${r('eyeoff', T('<b>Hide all geocaches</b> to see the map underneath.'))}
          ${r('eraser', T('<b>Clear</b> measurements, single circles, pins – and the route, if you say so.'))}
          ${r('gear', T('<b>Settings</b> – toolbar position, language and how the script behaves.'))}
        </table>
        <p class="hint">${T('A green edge shows what is on or open.')}</p>
        <h4 class="sec">${T('On the map')}</h4>
        <ul class="help">
          <li>${T('<b>Right-click</b> – or <b>press and hold</b> on a touch screen – for coordinates in every format, a pin, a single 161 m circle, projection, measuring and Street View. Near a cache it snaps to the cache’s exact coordinates.')}</li>
          <li>${T('Drag dialogs by their title bar; the layer panel, search and settings open where you left them.')}</li>
          <li>${T('Keys: <b>/</b> search, <b>+</b> <b>−</b> zoom, <b>Esc</b> stops measuring and closes dialogs.')}</li>
          <li>${PLAY_MAP ? T('On <b>/play/map</b> the site only searches when you press <i>Search this area</i> – from zoom 15 it is pressed for you when you move the map; the extras follow its icons.') : T('On <b>/map</b> the geocaches load as you pan; the cache list follows the map.')}</li>
        </ul>
        <div class="btns"><a href="${esc(guide)}" target="_blank" rel="noopener">${T('Open the user guide (PDF)')}</a><span class="sp"></span><button class="primary" data-a="cancel">${T('Close')}</button></div>`, { small: true, key: 'help' });
      d.querySelector('[data-a=cancel]').onclick = () => api.closeDialog && api.closeDialog();
    }

    // --- Touch: press and hold opens the same popup as a right-click -----------------------------------
    (() => {
      const el = map.getContainer();
      let t = null, at = null, fired = 0;
      const cancel = () => { clearTimeout(t); t = null; };
      el.addEventListener('pointerdown', e => {
        if (e.pointerType !== 'touch' || !e.isPrimary) { cancel(); return; }
        if (e.target.closest && e.target.closest('.leaflet-control-container, .leaflet-popup, .gcct-dock, .gcct-coord, .gcct-dlg')) return;
        at = { x: e.clientX, y: e.clientY };
        cancel();
        t = setTimeout(() => {
          t = null;
          if (siteMenu()) return;
          fired = Date.now();
          try { openCoordPopup(map.mouseEventToLatLng({ clientX: at.x, clientY: at.y })); } catch (err) { console.error('[gcct] long-press failed', err); }
        }, 550);
      }, true);
      el.addEventListener('pointermove', e => { if (t && at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 10) cancel(); }, true);
      ['pointerup', 'pointercancel'].forEach(ev => el.addEventListener(ev, cancel, true));
      el.addEventListener('touchstart', e => { if (e.touches.length > 1) cancel(); }, { capture: true, passive: true });
      // The tap that ends a long press must not also count as a click (a cache popup, a measuring point).
      el.addEventListener('click', e => { if (Date.now() - fired < 700) { e.stopPropagation(); e.preventDefault(); } }, true);
    })();

    function setAuto(on) {
      autoOn = on;
      save('gcct.autoCircles', on);
      syncShowBtn();
      restartAuto();
    }
    // Marks at solved caches and stages on their own (they are always shown with the circles).
    function setMarks(on) {
      marksOn = on;
      save('gcct.marks', on);
      syncShowBtn();
      restartAuto();
    }
    function restartAuto() {
      clearInterval(autoTimer);
      if (autoOn || marksOn) autoTimer = setInterval(refreshAuto, 1500);   // picks up grid tiles as the site loads them
      refreshAuto(true);
    }
    map.on('moveend', () => refreshAuto());
    map.on('zoomend', () => refreshAuto());

    // Small message that fades out by itself.
    function toast(msg) {
      const t = document.createElement('div');
      t.className = 'gcct-toast';
      t.textContent = msg;
      (document.fullscreenElement || document.documentElement).appendChild(t);
      setTimeout(() => { t.style.opacity = '0'; }, 3500);
      setTimeout(() => t.remove(), 4200);
    }

    // --- Toolbar -----------------------------------------------------------
    const Bar = L.Control.extend({
      options: { position: 'topright' },
      onAdd() {
        const bar = L.DomUtil.create('div', 'gcct-bar leaflet-control');
        L.DomEvent.disableClickPropagation(bar);
        const add = (key, ico, title, fn) => {
          const raw = title, titleOf = typeof raw === 'function' ? raw : () => T(raw);
          title = titleOf();
          const a = L.DomUtil.create('a', '', bar);
          a.innerHTML = icon(ico); a.title = title; a.href = '#';
          a.setAttribute('role', 'button'); a.setAttribute('aria-label', title);
          labelled.push([a, titleOf]);
          a.onclick = ev => { ev.preventDefault(); fn(); };
          if (key) btns[key] = a;
          return a;
        };
        zoomInBtn = add(null, 'plus', 'Zoom in  ( + )', () => map.zoomIn());
        zoomOutBtn = add(null, 'minus', 'Zoom out  ( − )', () => map.zoomOut());
        backBtn = add(null, 'back', () => T('Previous view ({n} back)', { n: viewHist.length }), goBackView);
        syncBackBtn();
        // Grouped: find your way · tools · what is shown on the map · clear, settings and help.
        add(null, 'search', 'Search place, address or coordinates  ( / )', openSearch).classList.add('sep');
        homeBtn = add(null, 'home', () => { const h = load('gcct.home', null); return h ? T('Go home: {name}  (right-click the button to change)', { name: h.name }) : T('Set your home address'); }, goHome);
        homeBtn.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); openSearch({ home: true }); });
        locBtn = add(null, 'locate', () => T(locShown.length ? 'Hide my location' : 'Show my location'), locate);
        fsBtn = add(null, 'expand', () => T(document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'), fullscreen);
        add('measure', 'ruler', 'Measure distance & bearing (click points, double-click for new line, Esc to stop)', () => setMode('measure')).classList.add('sep');
        const routeBtn = add(null, 'route', 'Route: pick geocaches and pins, and export them as a GPX route', openRoute);
        // The new map (/play/map) has its own list of caches, so the cache list is only on the old one.
        const listBtn = !PLAY_MAP ? add(null, 'list', 'Geocaches on the map: a list that follows the map – click one to zoom to it', openCacheList) : null;
        add(null, 'print', 'Print the map: what it shows now, with a title and a scale bar', openMapPrint);
        // The green edge on Route and the cache list while their window is open.
        setInterval(() => {
          const rt = !!document.querySelector('.gcct-dlg.gcct-route:not(.gcct-cachelist)'), cl = !!document.querySelector('.gcct-dlg.gcct-cachelist');
          if (routeBtn && routeBtn.classList.contains('active') !== rt) routeBtn.classList.toggle('active', rt);
          if (listBtn && listBtn.classList.contains('active') !== cl) listBtn.classList.toggle('active', cl);
        }, 250);
        showBtn = add(null, 'sliders', () => T('Show on map: 161 m circles, marks at solved caches, favourite points, D/T, FTF and type icons'), toggleShowPanel);
        showBtn.classList.add('sep');
        const hidOn = () => !!(cacheHider && cacheHider.on());
        const hideBtn = add(null, 'eyeoff', () => T(hidOn() ? 'Show the geocaches again' : 'Hide all geocaches'), () => {
          if (cacheHider) cacheHider.set(!hidOn());
          hideBtn.innerHTML = icon(hidOn() ? 'eye' : 'eyeoff');
          hideBtn.classList.toggle('active', hidOn());
          hideBtn.title = T(hidOn() ? 'Show the geocaches again' : 'Hide all geocaches');
          hideBtn.setAttribute('aria-label', hideBtn.title);
          if (window.__gcctClRefresh) window.__gcctClRefresh();     // the cache list empties and fills with it
        });
        add(null, 'eraser', 'Clear all drawings', () => {
          const clearDrawings = () => { tools.clearLayers(); circles.length = 0; finishMeasure(); locShown = []; setLocActive(false); pinRecs = []; savePins(); };
          if (!route.length) { clearDrawings(); return; }
          // With a route made: ask whether it goes too (as with Forget the route) – or stays.
          const d = api.openDialog(T('Clear all drawings'), `
            <p>${esc(T('You have a route with {n} stops. Shall it be forgotten too?', { n: route.length }))}</p>
            <div class="btns"><button class="primary" data-a="all">${esc(T('Clear all, the route too'))}</button><button data-a="keep">${esc(T('Keep the route'))}</button><button data-a="no">${esc(T('Cancel'))}</button></div>`, { small: true });
          d.querySelector('[data-a=all]').onclick = () => {
            api.closeDialog(); clearDrawings();
            route = []; routeTitle = ''; saveRoute(); drawRoute();
          };
          d.querySelector('[data-a=keep]').onclick = () => { api.closeDialog(); clearDrawings(); drawRoute(); };
          d.querySelector('[data-a=no]').onclick = () => api.closeDialog();
          setTimeout(() => { try { d.querySelector('[data-a=all]').focus(); } catch (e) { /* gone */ } }, 0);
        }).classList.add('sep');
        add(null, 'gear', 'Settings', () => api.openSettings && api.openSettings());
        add(null, 'help', 'Help: what the buttons do, right-click and long-press, keys', openHelp);
        return bar;
      },
    });
    const barCtl = new Bar().addTo(map);
    updZoomBtns();
    if (autoOn) setTimeout(() => setAuto(true), 0);
    else if (marksOn) setTimeout(() => setMarks(true), 0);


    // --- Place / address / coordinate search --------------------------------
    // One combined list, updated as you type:
    //   coordinates (parsed locally) · place names and addresses in Norway (Kartverket, Geonorge)
    //   · places abroad (Photon by komoot – OpenStreetMap data, made for search-as-you-type).
    const GN = 'https://ws.geonorge.no';
    const titleCase = s => String(s || '').toLowerCase().replace(/(^|[\s-])\p{L}/gu, m => m.toUpperCase());
    async function getJSON(url, signal) {
      const r = await fetch(url, { signal, headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }
    const zoomForType = t => /fylke/i.test(t) ? 9 : /kommune/i.test(t) ? 11 : /^by$|tettsted|bygd|grend/i.test(t) ? 13 : 15;
    // Kartverket's search not answering (down, or slower than 5 s): place names and addresses in Norway from
    // Photon (OpenStreetMap) instead, marked so.
    const gnTimeout = signal => { const c = new AbortController(), t = setTimeout(() => c.abort(), 5000); if (signal) signal.addEventListener('abort', () => c.abort()); return { signal: c.signal, done: () => clearTimeout(t) }; };
    // (each of Kartverket's two searches on its own: after a failure, straight to the stand-in for a minute)
    let gnPlaceDown = 0, gnAddrDown = 0;
    async function searchNorwayPlaces(q, signal) {
      const standIn = async () => Object.assign(await searchPhoton(q, signal, 'place'), { standIn: T("Kartverket's place names (OpenStreetMap is used instead)") });
      if (Date.now() < gnPlaceDown) return standIn();
      let j;
      const to = gnTimeout(signal);
      try { j = await getJSON(`${GN}/stedsnavn/v1/sted?sok=${encodeURIComponent(q)}&fuzzy=true&utkoordsys=4258&treffPerSide=7&side=1`, to.signal); }
      catch (e) { if (signal && signal.aborted) throw e; gnPlaceDown = Date.now() + 60000; return standIn(); }
      finally { to.done(); }
      return (j.navn || []).map(n => {
        const p = n.representasjonspunkt || {}, type = n.navneobjekttype || '';
        const where = [(n.kommuner || []).map(k => k.kommunenavn).join(', '), (n.fylker || []).map(f => f.fylkesnavn).join(', ')]
          .filter((v, i, a) => v && a.indexOf(v) === i).join(', ');
        return { kind: 'place', name: ((n.stedsnavn || [])[0] || {}).skrivemåte || q, sub: [type, where].filter(Boolean).join(' · '),
          lat: Number(p.nord), lng: Number(p['øst']), zoom: zoomForType(type) };
      }).filter(r => isFinite(r.lat) && isFinite(r.lng));
    }
    async function searchNorwayAddresses(q, signal) {
      const standIn = async () => Object.assign(await searchPhoton(q, signal, 'addr'), { standIn: T("Kartverket's addresses (OpenStreetMap is used instead)") });
      if (Date.now() < gnAddrDown) return standIn();
      let j;
      const to = gnTimeout(signal);
      try { j = await getJSON(`${GN}/adresser/v1/sok?sok=${encodeURIComponent(q)}&fuzzy=true&utkoordsys=4258&treffPerSide=5`, to.signal); }
      catch (e) { if (signal && signal.aborted) throw e; gnAddrDown = Date.now() + 60000; return standIn(); }
      finally { to.done(); }
      return (j.adresser || []).map(a => {
        const p = a.representasjonspunkt || {}, kommune = titleCase(a.kommunenavn), post = titleCase(a.poststed);
        return { kind: 'addr', name: a.adressetekst, sub: [[a.postnummer, post].filter(Boolean).join(' '), kommune !== post ? kommune : ''].filter(Boolean).join(' · '),
          lat: Number(p.lat), lng: Number(p.lon), zoom: 17 };
      }).filter(r => isFinite(r.lat) && isFinite(r.lng));
    }
    // Places abroad. Norway is left out here – Kartverket covers it better.
    const photonZoom = t => ({ country: 5, state: 7, county: 9, city: 12, district: 14, locality: 14, street: 16, house: 17 })[t] || 14;
    const searchAbroad = (q, signal) => searchPhoton(q, signal, null);
    // norway: null – places abroad; 'place' / 'addr' – place names or addresses in Norway (standing in)
    async function searchPhoton(q, signal, norway) {
      const c = map.getCenter(), lang = LANG === 'no' ? 'default' : 'en';
      const j = await getJSON(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=${norway ? 12 : 8}&lang=${lang}`
        + `&lat=${c.lat.toFixed(4)}&lon=${c.lng.toFixed(4)}`, signal);
      return (j.features || []).map(f => {
        const p = f.properties || {}, xy = (f.geometry && f.geometry.coordinates) || [];
        if ((String(p.countrycode || '').toUpperCase() === 'NO') !== !!norway) return null;
        if (norway && (norway === 'addr') !== !!p.housenumber) return null;
        const street = [p.street, p.housenumber].filter(Boolean).join(' ');
        const name = p.name || street || p.city || p.county || p.state || p.country;
        const sub = [name !== street ? street : '', [p.postcode, p.city !== name ? p.city : ''].filter(Boolean).join(' '),
          p.county !== name ? p.county : '', p.state !== name ? p.state : '', p.country !== name ? p.country : '']
          .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
        const e = Array.isArray(p.extent) && p.extent.length === 4 ? p.extent.map(Number) : null;   // [minLon, maxLat, maxLon, minLat]
        return { kind: norway ? (p.housenumber ? 'addr' : 'place') : 'abroad', name, sub: norway ? [sub, 'OpenStreetMap'].filter(Boolean).join(' · ') : sub, lat: Number(xy[1]), lng: Number(xy[0]), zoom: photonZoom(p.type),
          bounds: e ? [e[3], e[1], e[0], e[2]] : null };                                           // [south, north, west, east]
      }).filter(r => r && r.name && isFinite(r.lat) && isFinite(r.lng)).slice(0, 6);
    }

    // A geocache by its GC code: from what the script already knows, otherwise from the cache page
    // (read like when you open it yourself). Solved coordinates are offered too when you have them.
    async function searchGC(code, signal) {
      code = code.toUpperCase();
      let i = CACHE_INFO.get(code) || {}, posted = i.posted, corrected = i.solved ? i.corrected : null, name = i.name;
      if (!posted) {
        const r = await fetch('/geocache/' + encodeURIComponent(code), { credentials: 'same-origin', signal });
        if (!r.ok) return [];
        const html = await r.text(), pc = pageCoords(html);
        posted = pc.posted; corrected = pc.corrected || corrected;
        const nm = html.match(/id="ctl00_ContentBody_CacheName"[^>]*>([^<]{1,120})</);
        if (nm && !name) { const el = document.createElement('textarea'); el.innerHTML = nm[1].trim(); name = el.value; }
      }
      const out = [];
      const row = (q, what) => out.push({ kind: 'gc', code, name: code + (name ? ' · ' + name : ''), sub: `${what} · ${fmtDMM(q.lat, q.lng)}`, lat: q.lat, lng: q.lng, zoom: 17 });
      if (corrected) row(corrected, T('Solved coordinates'));
      if (posted) row(posted, T('Posted coordinates'));
      return out;
    }

    let lastSearch = '';
    // --- Home address ----------------------------------------------------------
    function setHome(h) {
      save('gcct.home', h);
      toast(T('Home set: {name}', { name: h.name }));
      if (homeBtn) { homeBtn.title = T('Go home: {name}  (right-click the button to change)', { name: h.name }); homeBtn.setAttribute('aria-label', homeBtn.title); }
    }
    function goHome() {
      const h = load('gcct.home', null);
      if (!h) return openSearch({ home: true });
      const ll = L.latLng(h.lat, h.lng);
      map.setView(ll, Math.max(map.getZoom(), 16));
      // the same red dot as other pins, named Home/Hjemme – never the address on the map
      const m = pin(ll);
      m.__label = pinLabel(ll, esc(LANG === 'no' ? T('Home (on the map)') : 'Home'));
      showPin(m);
    }

    function openSearch(opts = {}) {
      const homeMode = !!opts.home, home = load('gcct.home', null);
      const d = api.openDialog(homeMode ? T('Set home address') : T('Find a place'), `
        <input class="gcct-q" placeholder="${T(homeMode ? 'Place name, address or coordinates' : 'Place name, address, coordinates or GC code')}" value="${homeMode ? '' : esc(lastSearch)}">
        <p class="hint">${homeMode
          ? T('Search for your address and pick it from the list. You can also right-click the map and choose “Set as home”.')
          : T('Places in Norway, addresses and places abroad appear as you type. A GC code finds the geocache. Use <b>↑</b> <b>↓</b> and <b>Enter</b> to pick one. Tip: press <b>/</b> on the map to open this box.')}</p>
        ${homeMode && home ? `<p class="hint homeline">${icon('home', 16)} <b>${esc(home.name)}</b> &nbsp;<button data-a="clearhome">${T('Remove home address')}</button></p>` : ''}
        <div class="gcct-results"></div><div class="gcct-search-err" style="display:none"></div>`, { key: 'search' });
      const ch = d.querySelector('[data-a=clearhome]');
      if (ch) ch.onclick = () => {
        try { localStorage.removeItem('gcct.home'); } catch (e) { /* ignore */ }
        if (homeBtn) { homeBtn.title = T('Set your home address'); homeBtn.setAttribute('aria-label', homeBtn.title); }
        api.closeDialog();
      };
      const q = d.querySelector('.gcct-q'), out = d.querySelector('.gcct-results');
      const SOURCES = [['place', searchNorwayPlaces, 2, 'Kartverket'], ['addr', searchNorwayAddresses, 2, 'Kartverket'], ['abroad', searchAbroad, 3, 'Photon']];
      const TAG = { home: () => T('Home'), gc: () => T('Geocache'), coord: () => T('Coordinates'), place: () => T('Place'), addr: () => T('Address'), abroad: () => T('Abroad') };
      let res = {}, pending = 0, failed = [], items = [], sel = -1, seq = 0, ctrl = null, timer = null, picked = null;

      // Rank all hits together, best match first, whatever service they came from:
      //   1. how well the name matches what you typed (exact → starts with → a word starts with → contains)
      //   2. addresses first if you typed a house number, otherwise places in Norway, then addresses, then abroad
      //   3. bigger areas before smaller ones (county before village before farm)
      const norm = t => String(t || '').toLocaleLowerCase('nb').normalize('NFC').trim();
      function rank(list, text) {
        const t = norm(text), hasNumber = /\d/.test(text);
        const match = r => {
          const n = norm(r.name);
          if (!t) return 4;
          if (n === t) return 0;
          if (n.startsWith(t)) return 1;
          if (n.split(/[\s,\-/]+/).some(w => w.startsWith(t))) return 2;
          return n.includes(t) ? 3 : 4;
        };
        if (list.length && list.every(r => r.kind === 'gc')) return list;      // solved first, then posted
        const kindOrder = hasNumber ? { gc: 0, coord: 0, addr: 1, place: 2, abroad: 3 } : { gc: 0, coord: 0, place: 1, addr: 2, abroad: 3 };
        return list.map((r, i) => ({ r, k: [match(r), kindOrder[r.kind] ?? 9, r.zoom || 15, i] }))
          .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2] || a.k[3] - b.k[3])
          .map(x => x.r);
      }

      function highlight(i) {
        sel = i;
        out.querySelectorAll('.gr').forEach(el => {
          const on = +el.dataset.i === i;
          el.classList.toggle('on', on);
          if (on && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
        });
      }
      function draw() {
        // One ranked list mixing coordinates, places in Norway, addresses and places abroad.
        items = (res.home || []).concat(rank(['gc', 'coord', 'place', 'addr', 'abroad'].flatMap(k => res[k] || []), q.value));
        let html = items.map((r, i) => `<div class="gr" data-i="${i}"><b>${esc(r.name)}</b>
          <span><em class="tag tag-${r.kind}">${esc(TAG[r.kind]())}</em>${esc(r.sub || '')}</span></div>`).join('');
        const text = q.value.trim();
        if (pending) html += `<div class="gm">${esc(T('Searching…'))}</div>`;
        else if (!items.length && text.length >= 2) html += `<div class="gm">${esc(T('Nothing found.'))}</div>`;
        // below the list, outside it, so it is seen however long the list is
        const ev = d.querySelector('.gcct-search-err');
        if (ev) { ev.style.display = failed.length ? '' : 'none'; ev.textContent = failed.length ? T('Not answering: {list}', { list: [...new Set(failed)].join('; ') }) : ''; }
        out.innerHTML = html;
        out.querySelectorAll('.gr').forEach(el => {
          el.onclick = () => choose(items[+el.dataset.i]);
          el.onmouseenter = () => { highlight(+el.dataset.i); picked = items[sel]; };
        });
        // Keep the hit you moved to with ↑/↓ highlighted when more results arrive; otherwise the best hit.
        const keep = picked ? items.indexOf(picked) : -1;
        highlight(items.length ? (keep >= 0 ? keep : 0) : -1);
      }
      function search() {
        clearTimeout(timer);
        timer = null;
        const text = q.value.trim();
        if (!homeMode) lastSearch = text;
        if (ctrl) ctrl.abort();
        ctrl = new AbortController();
        const my = ++seq, signal = ctrl.signal;
        res = {}; failed = []; pending = 0; sel = 0; picked = null;
        // Your home address: when you start typing "hjem" or "home", or part of its name.
        const home = !homeMode && load('gcct.home', null), tl = text.toLowerCase();
        if (home && isFinite(home.lat) && isFinite(home.lng) && tl.length >= 2
          && ('hjem'.startsWith(tl) || 'home'.startsWith(tl) || (tl.length >= 3 && String(home.name || '').toLowerCase().includes(tl))))
          res.home = [{ kind: 'home', name: home.name || T('Home'), sub: fmtDMM(home.lat, home.lng), lat: home.lat, lng: home.lng, zoom: 16 }];
        const ll = text && parseCoord(text);
        if (ll) res.coord = [{ kind: 'coord', name: fmtDMM(ll[0], ll[1]), sub: `${fmtDD(ll[0], ll[1])} · UTM ${fmtUTM(ll[0], ll[1])}`, lat: ll[0], lng: ll[1], zoom: 16 }];
        const gc = !homeMode && /^GC[0-9A-Z]{1,7}$/i.test(text.replace(/\s+/g, '')) ? text.replace(/\s+/g, '') : null;
        if (gc) {
          pending++;
          searchGC(gc, signal).then(list => { if (my === seq) res.gc = list; })
            .catch(e => { if (my === seq && e.name !== 'AbortError') failed.push('geocaching.com'); })
            .finally(() => { if (my === seq) { pending--; draw(); } });
        }
        if (!ll && !gc) SOURCES.forEach(([key, fn, minLen, label]) => {
          if (text.length < minLen) return;
          pending++;
          fn(text, signal).then(list => { if (my === seq) { res[key] = list; if (list.standIn) failed.push(list.standIn); } })
            .catch(e => { if (my === seq && e.name !== 'AbortError') failed.push(label === 'Photon' ? T('Photon (places abroad)') : label); })
            .finally(() => { if (my === seq) { pending--; draw(); } });
        });
        draw();
      }
      function choose(r) {
        if (!r) return;
        api.closeDialog();
        if (homeMode) { setHome({ lat: r.lat, lng: r.lng, name: r.name + (r.sub && r.kind === 'addr' ? ', ' + r.sub.split(' · ')[0] : '') }); goHome(); return; }
        if (r.kind === 'home') { goHome(); return; }
        const ll = L.latLng(r.lat, r.lng);
        if (r.bounds && r.bounds.length === 4 && r.bounds.every(isFinite) && r.bounds[0] !== r.bounds[1]) {
          map.fitBounds([[r.bounds[0], r.bounds[2]], [r.bounds[1], r.bounds[3]]], { maxZoom: 17 });
        } else {
          map.setView(ll, r.zoom || 15);
        }
        namedPin(ll, r.name);
      }

      q.oninput = () => { clearTimeout(timer); timer = setTimeout(search, 300); };
      q.onkeydown = e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (items.length) { highlight((sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length); picked = items[sel]; }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (timer) { search(); return; }                 // typed faster than the search: search first
          if (sel >= 0 && items[sel]) choose(items[sel]);
        }
      };
      setTimeout(() => { q.focus(); q.select(); }, 0);
      if (lastSearch && !homeMode) search();
    }

    // "/" opens the search from anywhere on the page (except while typing in a field).
    document.addEventListener('keydown', e => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = document.activeElement;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      e.preventDefault();
      openSearch();
    });

    // Your location: one click shows it (blue dot and accuracy circle), the next click removes it again.
    function setLocActive(on) {
      if (!locBtn) return;
      locBtn.classList.toggle('active', on);
      locBtn.title = T(on ? 'Hide my location' : 'Show my location');
      locBtn.setAttribute('aria-label', locBtn.title);
    }
    function locate() {
      locShown = locShown.filter(l => !tools.hasLayer || tools.hasLayer(l));     // "Clear all drawings" may have removed it
      if (locShown.length) {
        locShown.forEach(l => { try { tools.removeLayer(l); } catch (e) { /* already gone */ } });
        locShown = [];
        setLocActive(false);
        return;
      }
      map.once('locationfound', e => {
        locShown.forEach(l => { try { tools.removeLayer(l); } catch (err) { /* ignore */ } });
        const c = geoCircle(e.latlng, e.accuracy, { color: '#1976d2', weight: 1, fillOpacity: 0.1 }).addTo(tools);
        locShown = [c, pin(e.latlng, '#1976d2')];
        setLocActive(true);
      });
      map.once('locationerror', e => toast(T('Location unavailable: {e}', { e: e.message })));
      map.locate({ setView: true, maxZoom: 16, enableHighAccuracy: true });
    }

    function fullscreen() {
      const el = map.getContainer();
      if (document.fullscreenElement) document.exitFullscreen();
      else el.requestFullscreen && el.requestFullscreen();
    }
    document.addEventListener('fullscreenchange', () => {
      setTimeout(() => { map.invalidateSize(); window.dispatchEvent(new Event('resize')); }, 200);   // and lay out the toolbar again
      if (fsBtn) {
        const on = !!document.fullscreenElement;
        fsBtn.innerHTML = icon(on ? 'shrink' : 'expand');
        fsBtn.title = T(on ? 'Exit fullscreen' : 'Fullscreen');
        fsBtn.setAttribute('aria-label', fsBtn.title);
      }
    });
    function relabel() {
      labelled.forEach(([a, f]) => { a.title = f(); a.setAttribute('aria-label', a.title); });
      coordCtl.getContainer().querySelector('.ctext').title = T('Click to switch coordinate format');
      coordCtl.getContainer().querySelector('.zin').title = T('Zoom level – type a number to zoom');
      coordCtl.getContainer().querySelector('.zl').textContent = T('Zoom');
    }
    // --- Route ----------------------------------------------------------------------------------------
    // A searchable list of geocaches (solved or not) and pins; pick stops in order, see the route on the map,
    // and download it as a GPX route for a GPS. Kept for this browser tab (sessionStorage).
    const ROUTE_KEY = 'gcct.route';
    let route = [];
    try { route = JSON.parse(sessionStorage.getItem(ROUTE_KEY) || '[]') || []; } catch (e) { route = []; }
    const saveRoute = () => { try { sessionStorage.setItem(ROUTE_KEY, JSON.stringify(route)); } catch (e) { /* blocked */ } };
    // A round trip: back to the first stop at the end (kept for the tab like the route).
    let routeLoop = false;
    try { routeLoop = sessionStorage.getItem('gcct.routeLoop') === '1'; } catch (e) { /* blocked */ }
    const setRouteLoop = on => { routeLoop = !!on; try { sessionStorage.setItem('gcct.routeLoop', routeLoop ? '1' : '0'); } catch (e) { /* blocked */ } };
    // The stops in order, with the start again at the end when the route is a round trip.
    const routeStops = () => routeLoop && route.length > 1 ? route.concat([route[0]]) : route;
    const routeLayer = L.layerGroup().addTo(map);
    routeLayer.__gcct = true;
    const playLayer = L.layerGroup().addTo(map);       // you, during the playback of the route
    playLayer.__gcct = true;
    // The route line is drawn below the cache icons: on /map the icons are tiles, so the line goes into the
    // tile pane just below the site's cache tiles; on /play/map the icons are markers, above it anyway.
    let routeRenderer = null;
    // The dashes of a straight bit fit its length on screen: always a few of them, also zoomed out, where a
    // short line would otherwise be one dash – solid.
    // A straight bit is drawn from the same end whichever way it is walked: there and back on the same line,
    // the dashes then lie on top of each other instead of filling each other's gaps (it looked solid).
    const airPts = pts => { const f = pts[0], l = pts[pts.length - 1]; return (f[0] > l[0] || (f[0] === l[0] && f[1] > l[1])) ? pts.slice().reverse() : pts; };
    function airDash() {
      try {
        routeLayer.eachLayer(pl => {
          if (!pl.__air) return;
          let px = 0;
          for (let i = 1; i < pl.__air.length; i++) px += map.latLngToLayerPoint(L.latLng(pl.__air[i - 1])).distanceTo(map.latLngToLayerPoint(L.latLng(pl.__air[i])));
          const d = Math.max(5, Math.min(10, px / 4)), g = Math.max(4, d * 0.6);
          pl.setStyle({ dashArray: `${d.toFixed(1)} ${g.toFixed(1)}` });
        });
      } catch (e) { /* keep the dashes as they are */ }
    }
    map.on('zoomend', airDash);
    function routeLineOpts() {
      const o = { color: '#8250df', weight: 3, opacity: 0.85, dashArray: '6 6', interactive: false };
      if (PLAY_MAP || !L.svg) return o;
      try { if (!routeRenderer) routeRenderer = L.svg({ pane: 'tilePane', padding: 0.5 }); o.renderer = routeRenderer; } catch (e) { /* default renderer */ }
      return o;
    }
    function tuckRouteLine() {
      try {
        const svg = routeRenderer && routeRenderer._container, els = window.__gcctCacheTileEls ? window.__gcctCacheTileEls() : [];
        if (!svg || !els.length) return;
        const first = els.reduce((a, b) => ((+getComputedStyle(a).zIndex || 0) <= (+getComputedStyle(b).zIndex || 0) ? a : b));
        svg.style.zIndex = getComputedStyle(first).zIndex === 'auto' ? '' : getComputedStyle(first).zIndex;
        svg.style.position = 'absolute';
        if (first.parentElement && svg.nextSibling !== first) first.parentElement.insertBefore(svg, first);
      } catch (e) { /* keep it where it is */ }
    }
    // The route's drawing layer sits among the cache tiles (below the cache icons). When the site clears the
    // tiles it sits among, it goes with them – then a new one is made and the route drawn again.
    routeLineAlive = timed('routeLineAlive', routeLineAlive);
    function routeLineAlive() {
      if (!routeRenderer || !route.length) return;
      const c = routeRenderer._container;
      if (c && c.isConnected) return;
      try { map.removeLayer(routeRenderer); } catch (e) { /* gone already */ }
      routeRenderer = null;
      try { drawRoute(); } catch (e) { /* ignore */ }
    }
    ['zoomend', 'moveend', 'layeradd'].forEach(ev => map.on(ev, () => { if (routeRenderer) setTimeout(() => { routeLineAlive(); tuckRouteLine(); }, 0); }));
    setInterval(routeLineAlive, 1500);
    map.on('zoomend', () => { if (route.length) try { drawRoute(); } catch (e) { /* ignore */ } });
    function drawRoute() {
      routeLayer.clearLayers();
      checkCalc();
      if (!route.length) return;
      const lls = routeStops().map(r => L.latLng(r.lat, r.lng));
      const calcLines = [];
      if (lls.length > 1 && calcValid()) {
        // the calculated route: by car / bike solid, on foot dotted, the straight bits off the path dashed red
        routeCalc.legs.forEach(l => l.segs.forEach(sg => {
          const pl = L.polyline(sg.m === 'air' ? airPts(sg.pts) : sg.pts, Object.assign(routeLineOpts(), { dashArray: null }, CALC_STYLE[sg.m] || CALC_STYLE.air, { opacity: 1 - routeAlpha / 100 }));
          pl.__calcLine = true;
          if (sg.m === 'air') pl.__air = sg.pts;
          routeLayer.addLayer(pl);
          calcLines.push(sg.pts);
        }));
        airDash();
        tuckRouteLine();
      } else if (lls.length > 1) {
        // one line per leg, each drawn from the same end whichever way it goes (there and back on the same line
        // would otherwise fill each other's gaps and look solid)
        for (let k = 1; k < lls.length; k++) {
          const ab = airPts([[lls[k - 1].lat, lls[k - 1].lng], [lls[k].lat, lls[k].lng]]);
          const pl = L.polyline(ab, Object.assign(routeLineOpts(), { opacity: 1 - routeAlpha / 100 })); pl.__calcLine = true; routeLayer.addLayer(pl);
        }
        tuckRouteLine();
      }
      // Each number sits as close to its stop's icon as it can without touching anything: the icon itself,
      // the cache's ♥ (above), D/T (below) and FTF badge (right) as far as they are shown, the icons of
      // caches nearby and the route's lines. Tried on rings around the stop, nearest first.
      const pt = ll => { try { return map.latLngToLayerPoint(ll); } catch (e) { return null; } };
      const z = map.getZoom(), labelsOn = z >= FAV_MIN_ZOOM;
      const favS = api.favSettings ? api.favSettings() : { show: false, min: 10 }, dtS = api.dtSettings ? api.dtSettings() : { show: false };
      const ftfS = api.ftfSettings ? api.ftfSettings() : { show: false };
      const pts = lls.map(pt), segs = [];
      if (calcLines.length) calcLines.forEach(line => { let prev = null; line.forEach(q => { const p2 = pt(L.latLng(q[0], q[1])); if (prev && p2) segs.push([prev, p2]); prev = p2; }); });
      else for (let k = 1; k < pts.length; k++) if (pts[k - 1] && pts[k]) segs.push([pts[k - 1], pts[k]]);
      const segDist = (p, a, b) => { const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy, t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2)) : 0; return Math.hypot(p.x - a.x - t * vx, p.y - a.y - t * vy); };
      const rectDist = (p, r) => Math.hypot(Math.max(r[0] - p.x, 0, p.x - r[2]), Math.max(r[1] - p.y, 0, p.y - r[3]));
      const NUM = 9, ICON = 13;
      // The icons (and their labels) of all known caches near a point, in layer pixels.
      const spotsNear = c => {
        const out = [];
        CACHE_INFO.forEach((i2, code) => {
          [i2.posted, i2.solved ? i2.corrected : null].forEach(q => {
            if (!q) return;
            const p = pt(L.latLng(q.lat, q.lng));
            if (p && Math.abs(p.x - c.x) < 80 && Math.abs(p.y - c.y) < 80) out.push({ p, i: i2, code });
          });
        });
        return out;
      };
      const labelRects = (p, i2) => {
        const rs = [];
        if (!labelsOn || !i2) return rs;
        if (favS.show && i2.fav != null && i2.fav >= (favS.min ?? 10)) { const w = 14 + 7 * String(i2.fav).length; rs.push([p.x - w / 2, p.y - 31, p.x + w / 2, p.y - 13]); }
        if (dtS.show && i2.diff != null && i2.terr != null) { const w = 7 * `${i2.diff}/${i2.terr}`.length + 4; rs.push([p.x - w / 2, p.y + 12, p.x + w / 2, p.y + 28]); }
        if (ftfS.show && i2.neverFound === true && i2.found !== true) rs.push([p.x + 4, p.y - 8, p.x + 36, p.y + 8]);
        return rs;
      };
      const numAt = [], parkAt = [];
      route.forEach((r, i) => {
        const here = pts[i];
        let dx = -21, dy = -10;
        if (here) {
          const circles = [], rects = [];
          spotsNear(here).forEach(o => { circles.push([o.p, ICON]); rects.push(...labelRects(o.p, o.i)); });
          circles.push([here, ICON]);                                   // the stop itself (a pin, an address)
          const near = segs.filter(([a, b]) => segDist(here, a, b) < 90);
          const free = c => circles.every(([p, rad]) => Math.hypot(c.x - p.x, c.y - p.y) >= rad + NUM + 1)
            && rects.every(rc => rectDist(c, rc) >= NUM + 1) && near.every(([a, b]) => segDist(c, a, b) >= NUM + 3);
          let found = null;
          for (let rad = ICON + NUM + 1; rad <= 60 && !found; rad += 1) {
            for (let k = 0; k < 24 && !found; k++) {
              const ang = (-135 + k * 15) * Math.PI / 180, c = { x: here.x + rad * Math.cos(ang), y: here.y + rad * Math.sin(ang) };
              if (free(c)) found = c;
            }
          }
          if (found) { dx = Math.round(found.x - here.x); dy = Math.round(found.y - here.y); }
        }
        const m = L.marker(lls[i], { interactive: false, keyboard: false, ...(typeof labelPane === 'function' ? labelPane() : {}),
          icon: L.divIcon({ className: 'gcct-rtnum', html: `<span>${i + 1}</span>`, iconSize: [18, 18], iconAnchor: [9 - dx, 9 - dy] }) });
        m.__gcct = true;
        routeLayer.addLayer(m);
        if (here) numAt.push({ x: here.x + dx, y: here.y + dy });
      });
      // Where the car (or bike) is left: a "P" (or a bike), once per spot – beside the spot if a cache icon,
      // its labels or a route number is there, with a small dot on the spot itself.
      if (calcLines.length) {
        const seenP = new Set(), PK = 10, spots = [];
        routeCalc.legs.forEach(l => {
          // where the car is left ("P", or a bike when cycling), and with the bike on the car where the bike is left
          if (l.park) spots.push([l.park, routeCalc.mode === 'bike' ? 'bike' : 'car']);
          if (l.bpark) spots.push([l.bpark, 'bike']);
        });
        spots.forEach(([spot, kind]) => {
          const k = kind + spot[0].toFixed(5) + ',' + spot[1].toFixed(5);
          if (seenP.has(k)) return;
          seenP.add(k);
          const ll = L.latLng(spot[0], spot[1]), here = pt(ll);
          let dx = 0, dy = 0;
          if (here) {
            const circles = [], rects = [];
            spotsNear(here).forEach(o => { circles.push([o.p, ICON]); rects.push(...labelRects(o.p, o.i)); });
            pts.forEach(c => { if (c && Math.abs(c.x - here.x) < 90 && Math.abs(c.y - here.y) < 90) circles.push([c, ICON]); });   // the stops (pins, places)
            numAt.forEach(c => circles.push([c, NUM]));
            parkAt.forEach(c => circles.push([c, PK]));
            const free = c => circles.every(([p2, rad]) => Math.hypot(c.x - p2.x, c.y - p2.y) >= rad + PK + 1) && rects.every(rc => rectDist(c, rc) >= PK + 1);
            let found = free(here) ? here : null;
            for (let rad = PK + 4; rad <= 70 && !found; rad += 1) {
              for (let q = 0; q < 24 && !found; q++) {
                const ang = (45 + q * 15) * Math.PI / 180, c = { x: here.x + rad * Math.cos(ang), y: here.y + rad * Math.sin(ang) };
                if (free(c)) found = c;
              }
            }
            if (found) { dx = Math.round(found.x - here.x); dy = Math.round(found.y - here.y); parkAt.push(found); }
          }
          const opts = { interactive: false, keyboard: false, ...(typeof labelPane === 'function' ? labelPane() : {}) };
          if (dx || dy) { const dot = L.circleMarker(ll, Object.assign({ radius: 3, color: '#fff', weight: 1.5, fillColor: '#0969da', fillOpacity: 1 }, opts)); dot.__gcct = true; routeLayer.addLayer(dot); }
          const m = L.marker(ll, Object.assign({}, opts, { icon: L.divIcon({ className: 'gcct-park', html: kind === 'bike' ? icon('bike', 13) : '<b>P</b>', iconSize: [18, 18], iconAnchor: [9 - dx, 9 - dy] }) }));
          m.__gcct = true;
          routeLayer.addLayer(m);
        });
      }
    }
    const fmtDist = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
    // Distance and bearing from the previous stop, e.g. "1.2 km 045°".
    const legTextStraight = (i, pts = routeStops()) => { const a = L.latLng(pts[i - 1].lat, pts[i - 1].lng), b = L.latLng(pts[i].lat, pts[i].lng); return `${fmtDist(distM(a, b))} ${String(Math.round(bearing(a, b)) % 360).padStart(3, '0')}°`; };
    // Zoom to the whole route in the part of the map the dialog leaves free (the widest free side).
    // The part of the map nothing lies on: right of the site's side panel, beside the open dialog (on its
    // widest free side), and clear of the toolbar, the zoom and coordinate box and the site's buttons.
    // Returned as Leaflet padding (top-left and bottom-right, in pixels).
    function freeArea(el) {
      const mr = map.getContainer().getBoundingClientRect(), pad = 24, vw = document.documentElement.clientWidth, vh = window.innerHeight;
      const info = api.mapObstacles ? api.mapObstacles() : { panel: 0, rects: [] };
      const f = { left: Math.max(mr.left + (info.panel || 0), 0), top: Math.max(mr.top, 0), right: Math.min(mr.right, vw), bottom: Math.min(mr.bottom, vh) };
      const inside = o => o.right > f.left && o.left < f.right && o.bottom > f.top && o.top < f.bottom;
      // Cut away the side of the dialog with the least room, keeping the widest free side.
      el = el && el.closest ? (el.closest('.gcct-dlg') || el) : el;
      const r = el && el.getBoundingClientRect && el.getBoundingClientRect();
      if (r && r.width && inside(r)) {
        const free = { left: r.left - f.left, right: f.right - r.right, top: r.top - f.top, bottom: f.bottom - r.bottom };
        const horiz = k => k === 'left' || k === 'right', share = k => free[k] / (horiz(k) ? f.right - f.left : f.bottom - f.top);
        const side = Object.keys(free).sort((a, b) => share(b) - share(a)).find(k => free[k] >= (horiz(k) ? 160 : 120));
        if (side === 'left') f.right = r.left; else if (side === 'right') f.left = r.right;
        else if (side === 'top') f.bottom = r.top; else if (side === 'bottom') f.top = r.bottom;
      }
      // Every control in what is left: cut it off along the edge where that costs least.
      (info.rects || []).filter(o => o && o.width && o.height).forEach(o => {
        if (!inside(o)) return;
        const cuts = [['left', o.right - f.left], ['right', f.right - o.left], ['top', o.bottom - f.top], ['bottom', f.bottom - o.top]]
          .map(([k, d]) => [k, d * ((k === 'left' || k === 'right') ? f.bottom - f.top : f.right - f.left)]).sort((a, b) => a[1] - b[1]);
        const k = cuts[0][0];
        if (k === 'left') f.left = o.right; else if (k === 'right') f.right = o.left; else if (k === 'top') f.top = o.bottom; else f.bottom = o.top;
      });
      if (f.right - f.left < 120 || f.bottom - f.top < 100) return { tl: [pad, pad], br: [pad, pad] };
      return { tl: [f.left - mr.left + pad, f.top - mr.top + pad], br: [mr.right - f.right + pad, mr.bottom - f.bottom + pad] };
    }
    // Centre a point in the free area at zoom z.
    function showInFree(ll, z, avoid) {
      const fa = freeArea(avoid), sz = map.getSize();
      const px = L.point((fa.tl[0] + sz.x - fa.br[0]) / 2, (fa.tl[1] + sz.y - fa.br[1]) / 2);
      map.setView(map.unproject(map.project(ll, z).subtract(px).add(sz.divideBy(2)), z), z);
    }
    function fitRoute(avoid) {
      if (!route.length) return;
      const fa = freeArea(avoid);
      try {
        if (route.length === 1) { showInFree(L.latLng(route[0].lat, route[0].lng), Math.max(map.getZoom(), 15), avoid); return; }
        // the whole calculated route when there is one (it can go well outside the stops), else the stops
        const B = L.latLngBounds(route.map(r => [r.lat, r.lng]));
        if (calcValid()) routeCalc.legs.forEach(l => l.segs.forEach(sg => sg.pts.forEach(q => B.extend(q))));
        map.fitBounds(B, { paddingTopLeft: fa.tl, paddingBottomRight: fa.br, maxZoom: 17 });
      } catch (e) { /* ignore */ }
    }
    const routeLength = () => calcOn() ? routeCalc.legs.reduce((a, l) => a + l.d, 0) : routeStops().reduce((sum, r, i, pts) => i ? sum + distM(L.latLng(pts[i - 1].lat, pts[i - 1].lng), L.latLng(r.lat, r.lng)) : 0, 0);
    // Everything you can pick: pins, and every geocache the script knows a position for (solved ones at the solved spot).
    function routeCandidates() {
      const out = [];
      pinRecs.forEach(r => out.push({ key: 'p:' + r.id, kind: 'pin', name: r.name, lat: r.lat, lng: r.lng }));
      const seen = new Set();
      CACHE_INFO.forEach((i, code) => {
        const q = i && (i.solved && i.corrected ? i.corrected : i.posted || knownPos.get(code));
        if (!q || !isFinite(q.lat)) return;
        seen.add(code);
        out.push({ key: 'c:' + code, kind: 'cache', code, name: i.name || '', lat: +q.lat, lng: +q.lng, solved: !!(i.solved && i.corrected), found: i.found === true, type: i.type, dt: i.diff != null && i.terr != null ? `${i.diff}/${i.terr}` : '' });
      });
      knownPos.forEach((q, code) => { if (!seen.has(code)) out.push({ key: 'c:' + code, kind: 'cache', code, name: q.name || '', lat: q.lat, lng: q.lng }); });
      return out;
    }
    // --- Geocaches in the GPX route, in Groundspeak's format ---------------------
    // Each geocache in the route goes in as a full waypoint like the GPX file on the cache page
    // (GPX 1.0 with the groundspeak:cache extension: description, hint, attributes, logs and the
    // cache's additional waypoints), so a Garmin or other GPS shows it as a paperless geocache.
    // With Premium the cache page's own GPX file is used; otherwise the same is read from the cache page.
    const GS_TYPE = { 2: 'Traditional Cache', 3: 'Multi-cache', 4: 'Virtual Cache', 5: 'Letterbox Hybrid', 6: 'Event Cache', 8: 'Unknown Cache',
      9: 'Project APE Cache', 11: 'Webcam Cache', 12: 'Locationless (Reverse) Cache', 13: 'Cache In Trash Out Event', 137: 'Earthcache',
      453: 'Mega-Event Cache', 1304: 'GPS Adventures Exhibit', 1858: 'Wherigo Cache', 3653: 'Community Celebration Event', 3773: 'Geocaching HQ',
      3774: 'Geocaching HQ Celebration', 4738: 'Geocaching HQ Block Party', 7005: 'Giga-Event Cache' };
    const GS_ATTR = { dogs: 1, fee: 2, rappelling: 3, boat: 4, scuba: 5, kids: 6, onehour: 7, scenic: 8, hiking: 9, climbing: 10, wading: 11,
      swimming: 12, available: 13, night: 14, winter: 15, poisonoak: 17, dangerousanimals: 18, ticks: 19, mine: 20, cliff: 21, hunting: 22,
      danger: 23, wheelchair: 24, parking: 25, public: 26, water: 27, restrooms: 28, phone: 29, picnic: 30, camping: 31, bicycles: 32,
      motorcycles: 33, quads: 34, jeeps: 35, snowmobiles: 36, horses: 37, campfires: 38, thorn: 39, stealth: 40, stroller: 41, firstaid: 42,
      cow: 43, flashlight: 44, landf: 45, rv: 46, field_puzzle: 47, uv: 48, snowshoes: 49, skiis: 50, 's-tool': 51, nightcache: 52,
      parkngrab: 53, abandonedbuilding: 54, hike_short: 55, hike_med: 56, hike_long: 57, fuel: 58, food: 59, wirelessbeacon: 60,
      partnership: 61, seasonal: 62, touristok: 63, treeclimbing: 64, frontyard: 65, teamwork: 66, geotour: 67, bonuscache: 69,
      powertrail: 70, challengecache: 71, hqsolutioncheck: 72 };
    const GS_NS = 'http://www.groundspeak.com/cache/1/0/1';
    const isoDate = v => { if (!v) return ''; const d = new Date(v); return isNaN(d) ? '' : d.toISOString().replace(/\.\d+Z$/, ''); };
    const rot13 = t => t.replace(/[a-z]/gi, c => String.fromCharCode((c <= 'Z' ? 65 : 97) + (c.toLowerCase().charCodeAt(0) - 97 + 13) % 26));
    // Hints on the cache page are ROT13 except text in [brackets].
    const unRot = t => t.split(/(\[[^\]]*\])/).map((p, i) => i % 2 ? p : rot13(p)).join('');
    const textOf = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('br').forEach(b => b.replaceWith('\n')); return c.textContent.replace(/[ \t]+\n/g, '\n').trim(); };
    // A log date as the site shows it (in your own date format) → ISO.
    function logDate(v) {
      const t = String(v || '').trim();
      let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}T19:00:00Z`;
      m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
      if (m) {                                       // dd.mm.yyyy, dd-mm-yyyy; with / mm/dd/yyyy unless the first number is above 12
        const us = t.includes('/') && +m[1] <= 12, day = us ? m[2] : m[1], mon = us ? m[1] : m[2];
        return `${m[3]}-${mon.padStart(2, '0')}-${day.padStart(2, '0')}T19:00:00Z`;
      }
      const d = new Date(t); return isNaN(d) ? '' : d.toISOString().replace(/\.\d+Z$/, 'Z');
    }
    const gcPages = new Map();                        // code -> Promise<{ html, url, doc }>
    function gcPage(code) {
      if (!gcPages.has(code)) gcPages.set(code, fetch('/geocache/' + encodeURIComponent(code), { credentials: 'same-origin' })
        .then(async r => { if (!r.ok) throw new Error('HTTP ' + r.status); const html = await r.text(); return { html, url: r.url || location.href, doc: new DOMParser().parseFromString(html, 'text/html') }; })
        .catch(e => { gcPages.delete(code); throw e; }));
      return gcPages.get(code);
    }
    // The cache page's own GPX file (the "GPX file" button, Premium): a postback of the page's form.
    async function officialGpx(pg) {
      const form = pg.doc.querySelector('form#aspnetForm') || pg.doc.forms[0];
      const btn = pg.doc.querySelector('input[type=submit][name$="btnGPXDL"], input[type=submit][id$="btnGPXDL"]');
      if (!form || !btn) return null;
      const body = new URLSearchParams();
      form.querySelectorAll('input[type=hidden][name]').forEach(i => body.append(i.name, i.value || ''));
      body.append(btn.name, btn.value || 'GPX file');
      const r = await fetch(new URL(form.getAttribute('action') || pg.url, pg.url).href, { method: 'POST', body, credentials: 'same-origin' });
      if (!r.ok) return null;
      const x = new DOMParser().parseFromString(await r.text(), 'application/xml');
      if (x.querySelector('parsererror') || !x.documentElement || x.documentElement.localName !== 'gpx') return null;
      const w = [...x.documentElement.children].filter(e => e.localName === 'wpt');
      return w.length && w.some(e => e.getElementsByTagNameNS(GS_NS, 'cache').length) ? w : null;
    }
    // The same waypoints read from the cache page.
    function pageWpts(code, pg, i) {
      const doc = pg.doc, $ = sel => doc.querySelector(sel), html = pg.html;
      const pc = pageCoords(html), q = pc.posted || i.posted || knownPos.get(code) || {};
      const name = textOf($('#ctl00_ContentBody_CacheName')) || i.name || code;
      const ownerEl = $('#ctl00_ContentBody_mcd1 a'), owner = ownerEl ? ownerEl.textContent.trim() : (i.ownerName || '');
      const tl = $('a[href*="cache_types"][title], a[href*="cache_types"] img[alt]');
      const type = GS_TYPE[i.type] || (tl && (tl.getAttribute('title') || tl.getAttribute('alt'))) || 'Geocache';
      const star = id => { const m = html.match(new RegExp(id + '[\\s\\S]{0,400}?stars(\\d)(?:_(5))?\\.')); return m ? Number(m[1]) + (m[2] ? 0.5 : 0) : null; };
      const diff = i.diff ?? star('uxLegendScale'), terr = i.terr ?? star('Localize12');
      const sz = (html.match(/\/images\/icons\/container\/([a-z_]+)\.(?:gif|png|svg)/i) || [])[1] || '';
      const container = ({ micro: 'Micro', small: 'Small', regular: 'Regular', large: 'Large', other: 'Other', virtual: 'Virtual', not_chosen: 'Not chosen', unknown: 'Unknown' })[sz.toLowerCase()] || 'Not chosen';
      const loc = textOf($('#ctl00_ContentBody_Location')).replace(/^\S+\s+/, '').split(',').map(t => t.trim()).filter(Boolean);
      const country = loc.length ? loc[loc.length - 1] : '', state = loc.length > 1 ? loc.slice(0, -1).join(', ') : '';
      const attrs = [...doc.querySelectorAll('img[src*="/images/attributes/"]')].map(im => {
        const m = (im.getAttribute('src') || '').match(/attributes\/([\w-]+?)-(yes|no)\./i);
        return m && GS_ATTR[m[1].toLowerCase()] ? `        <groundspeak:attribute id="${GS_ATTR[m[1].toLowerCase()]}" inc="${m[2].toLowerCase() === 'yes' ? 1 : 0}">${xmlEsc(im.getAttribute('title') || im.getAttribute('alt') || m[1])}</groundspeak:attribute>` : '';
      }).filter(Boolean);
      const hintEl = $('#div_hint'), dh = $('#ctl00_ContentBody_lnkDH');
      let hint = textOf(hintEl);
      if (hint && !(dh && /^\s*(encrypt|krypter)/i.test(dh.textContent))) hint = unRot(hint);
      const sd = $('#ctl00_ContentBody_ShortDescription'), ld = $('#ctl00_ContentBody_LongDescription');
      const id = (html.match(/[?&]ID=(\d+)/i) || html.match(/"cacheId"\s*:\s*(\d+)/i) || [])[1] || '';
      const st = i.status, available = st == null || st === 0, archived = st === 2 || st === 'Archived';
      const logsJ = jsonAfter(html, 'initalLogs', 2000000) || jsonAfter(html, 'initialLogs', 2000000);
      const logs = ((logsJ && logsJ.data) || []).slice(0, 20).map(l => {
        const tmp = doc.createElement('div'); tmp.innerHTML = String(l.LogText || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n\n');
        return `        <groundspeak:log id="${xmlEsc(l.LogID || '')}">
          <groundspeak:date>${xmlEsc(logDate(l.Visited || l.Created))}</groundspeak:date>
          <groundspeak:type>${xmlEsc(l.LogType || '')}</groundspeak:type>
          <groundspeak:finder id="${xmlEsc(l.AccountID || '')}">${xmlEsc(l.UserName || '')}</groundspeak:finder>
          <groundspeak:text encoded="False">${xmlEsc(tmp.textContent.trim())}</groundspeak:text>
        </groundspeak:log>`;
      });
      const dt = `${diff ?? ''}/${terr ?? ''}`, placed = isoDate(i.placed);
      const out = [`  <wpt lat="${(+q.lat).toFixed(6)}" lon="${(+q.lng).toFixed(6)}">${placed ? `\n    <time>${placed}</time>` : ''}
    <name>${code}</name>
    <desc>${xmlEsc(`${name} by ${owner}, ${type} (${dt})`)}</desc>
    <url>https://www.geocaching.com/geocache/${code}</url>
    <urlname>${xmlEsc(name)}</urlname>
    <sym>Geocache</sym>
    <type>Geocache|${xmlEsc(type)}</type>
    <groundspeak:cache id="${xmlEsc(id)}" available="${available ? 'True' : 'False'}" archived="${archived ? 'True' : 'False'}" xmlns:groundspeak="${GS_NS}">
      <groundspeak:name>${xmlEsc(name)}</groundspeak:name>
      <groundspeak:placed_by>${xmlEsc(owner)}</groundspeak:placed_by>
      <groundspeak:owner>${xmlEsc(owner)}</groundspeak:owner>
      <groundspeak:type>${xmlEsc(type)}</groundspeak:type>
      <groundspeak:container>${container}</groundspeak:container>
      <groundspeak:attributes>${attrs.length ? '\n' + attrs.join('\n') + '\n      ' : ''}</groundspeak:attributes>
      <groundspeak:difficulty>${xmlEsc(diff ?? '')}</groundspeak:difficulty>
      <groundspeak:terrain>${xmlEsc(terr ?? '')}</groundspeak:terrain>
      <groundspeak:country>${xmlEsc(country)}</groundspeak:country>
      <groundspeak:state>${xmlEsc(state)}</groundspeak:state>
      <groundspeak:short_description html="True">${xmlEsc(sd ? sd.innerHTML.trim() : '')}</groundspeak:short_description>
      <groundspeak:long_description html="True">${xmlEsc(ld ? ld.innerHTML.trim() : '')}</groundspeak:long_description>
      <groundspeak:encoded_hints>${xmlEsc(hint)}</groundspeak:encoded_hints>
      <groundspeak:logs>${logs.length ? '\n' + logs.join('\n') + '\n      ' : ''}</groundspeak:logs>
      <groundspeak:travelbugs />
    </groundspeak:cache>
  </wpt>`];
      // Additional waypoints with coordinates (parking, stages …), named like the site does: prefix + code without "GC".
      const tbl = $('#ctl00_ContentBody_Waypoints');
      if (tbl) [...tbl.querySelectorAll('tbody tr')].forEach((tr, k, rows) => {
        const cells = [...tr.children], ctext = cells.map(c => c.textContent.replace(/\s+/g, ' ').trim());
        const cc = ctext.find(t => /[NS]\s*\d{1,2}°\s*\d/.test(t)), ll = cc && parseCoord(cc.replace(/,/g, '.'));
        if (!ll) return;
        const prefix = (ctext.find(t => /^[A-Z0-9]{2}$/.test(t)) || '').trim();
        if (!prefix) return;
        const a = tr.querySelector('a'), wname = a ? a.textContent.trim() : prefix;
        const img = tr.querySelector('img[src*="wpttypes"]'), wtype = (img && (img.getAttribute('title') || img.getAttribute('alt'))) || ((tr.textContent.match(/\(([^)]+)\)/) || [])[1]) || 'Reference Point';
        const next = rows[k + 1], note = next && !/[NS]\s*\d{1,2}°/.test(next.textContent) ? textOf(next.children[next.children.length - 1]) : '';
        out.push(`  <wpt lat="${ll[0].toFixed(6)}" lon="${ll[1].toFixed(6)}">
    <name>${xmlEsc(prefix + code.slice(2))}</name>
    <cmt>${xmlEsc(note)}</cmt>
    <desc>${xmlEsc(wname)}</desc>
    <url>https://www.geocaching.com/geocache/${code}</url>
    <urlname>${xmlEsc(wname)}</urlname>
    <sym>${xmlEsc(wtype)}</sym>
    <type>Waypoint|${xmlEsc(wtype)}</type>
  </wpt>`);
      });
      return out;
    }
    // The waypoints for one geocache as GPX 1.0 text. Solved caches get the solved coordinates.
    async function cacheWpts(code) {
      const i = CACHE_INFO.get(code) || {}, solved = i.solved && i.corrected ? i.corrected : null;
      const pg = await gcPage(code);
      let list = null;
      try {
        const w = await officialGpx(pg);
        if (w) list = w.map(e => {
          const nm = [...e.children].find(c => c.localName === 'name');
          if (nm && nm.textContent.trim() === code) {
            if (solved) { e.setAttribute('lat', solved.lat); e.setAttribute('lon', solved.lng); }
            const sym = [...e.children].find(c => c.localName === 'sym');
            if (sym && i.found === true) sym.textContent = 'Geocache Found';
          }
          return '  ' + new XMLSerializer().serializeToString(e).replace(/ xmlns="http:\/\/www\.topografix\.com\/GPX\/1\/0"/, '');
        });
      } catch (e) { list = null; }
      if (!list) {
        list = pageWpts(code, pg, i);
        if (solved) list[0] = list[0].replace(/^ {2}<wpt lat="[^"]*" lon="[^"]*">/, `  <wpt lat="${solved.lat}" lon="${solved.lng}">`);
        if (i.found === true) list[0] = list[0].replace('<sym>Geocache</sym>', '<sym>Geocache Found</sym>');
      }
      return list;
    }
    // The plain route: only the stops (GPX 1.1).
    // The stops as waypoints too: pins and places (home included) – and in the plain GPX also the geocaches
    // (the full GPX has them with all their data already).
    function stopWpts(withCaches) {
      const seen = new Set(), out = [];
      route.forEach(r => {
        if (r.kind === 'cache' && !withCaches) return;
        const k = r.kind === 'cache' ? r.code : (+r.lat).toFixed(6) + ',' + (+r.lng).toFixed(6);
        if (seen.has(k)) return;
        seen.add(k);
        const sym = r.kind === 'cache' ? ((CACHE_INFO.get(r.code) || {}).found === true ? 'Geocache Found' : 'Geocache') : r.kind === 'place' ? 'Flag, Green' : 'Pin, Blue';
        out.push(`  <wpt lat="${r.lat}" lon="${r.lng}">\n    <name>${xmlEsc(r.kind === 'cache' ? r.code : r.name)}</name>${r.kind === 'cache' && r.name ? `\n    <desc>${xmlEsc(r.name)}</desc>` : ''}\n    <sym>${sym}</sym>${r.kind === 'cache' ? '\n    <type>Geocache</type>' : ''}\n  </wpt>`);
      });
      return out.length ? out.join('\n') + '\n' : '';
    }
    function plainRouteGpx() {
      const pts = routeStops().map(r => `    <rtept lat="${r.lat}" lon="${r.lng}">\n      <name>${xmlEsc(r.kind === 'cache' ? r.code : r.name)}</name>${r.kind === 'cache' && r.name ? `\n      <desc>${xmlEsc(r.name)}</desc>` : ''}\n      <sym>${r.kind === 'cache' ? ((CACHE_INFO.get(r.code) || {}).found === true ? 'Geocache Found' : 'Geocache') : r.kind === 'place' ? 'Flag, Green' : 'Pin, Blue'}</sym>\n    </rtept>`).join('\n');
      const stamp = gpxStamp(), name = `${T('Route')} ${stamp}`;
      return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Geocaching Map – Custom Tile Layers" xmlns="http://www.topografix.com/GPX/1/1">\n${stopWpts(true)}  <rte>\n    <name>${xmlEsc(name)}</name>\n${pts}\n  </rte>\n${calcTrk(stamp)}</gpx>\n`;
    }
    // Date and time to the second in the names, so every route and track in the GPS has its own name.
    const gpxStamp = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };
    // The calculated route (once accepted) goes into the GPX as a track, every point.
    function calcTrk(stamp) {
      if (!calcOn()) return '';                // only an accepted route
      const all = [];
      calcLegLines().forEach((line, i) => line.forEach((p, k) => { if (i && !k) return; all.push(p); }));
      return `  <trk>\n    <name>${xmlEsc(T('Calculated route') + ' ' + stamp)}</name>\n    <trkseg>\n${all.map(p => `      <trkpt lat="${p[0]}" lon="${p[1]}" />`).join('\n')}\n    </trkseg>\n  </trk>\n`;
    }
    async function routeGpx(progress, full) {
      if (!full) return { text: plainRouteGpx(), failed: [] };
      const codes = [...new Set(route.filter(r => r.kind === 'cache').map(r => r.code))];
      const wpts = [], failed = [];
      let done = 0;
      for (let k = 0; k < codes.length; k += 3) {           // three at a time
        const part = await Promise.all(codes.slice(k, k + 3).map(c => cacheWpts(c).catch(() => { failed.push(c); return []; })
          .finally(() => progress && progress(++done, codes.length))));
        part.forEach(l => wpts.push(...l));
      }
      const pts = routeStops().map(r => `    <rtept lat="${r.lat}" lon="${r.lng}">\n      <name>${xmlEsc(r.kind === 'cache' ? r.code : r.name)}</name>${r.kind === 'cache' && r.name ? `\n      <desc>${xmlEsc(r.name)}</desc>` : ''}\n      <sym>${r.kind === 'cache' ? ((CACHE_INFO.get(r.code) || {}).found === true ? 'Geocache Found' : 'Geocache') : r.kind === 'place' ? 'Flag, Green' : 'Pin, Blue'}</sym>\n    </rtept>`).join('\n');
      const stamp = gpxStamp(), name = `${T('Route')} ${stamp}`;
      const lats = route.map(r => r.lat), lngs = route.map(r => r.lng);
      const text = `<?xml version="1.0" encoding="utf-8"?>
<gpx xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="1.0" creator="Geocaching Map – Custom Tile Layers" xsi:schemaLocation="http://www.topografix.com/GPX/1/0 http://www.topografix.com/GPX/1/0/gpx.xsd http://www.groundspeak.com/cache/1/0/1 http://www.groundspeak.com/cache/1/0/1/cache.xsd" xmlns="http://www.topografix.com/GPX/1/0">
  <name>${xmlEsc(name)}</name>
  <desc>${xmlEsc(T('Route with {n} stops from geocaching.com', { n: route.length }))}</desc>
  <url>https://www.geocaching.com</url>
  <time>${new Date().toISOString()}</time>
  <keywords>cache, geocache</keywords>
  <bounds minlat="${Math.min(...lats)}" minlon="${Math.min(...lngs)}" maxlat="${Math.max(...lats)}" maxlon="${Math.max(...lngs)}" />
${wpts.join('\n')}${wpts.length ? '\n' : ''}${stopWpts(false)}  <rte>
    <name>${xmlEsc(name)}</name>
${pts}
  </rte>
${calcTrk(stamp)}</gpx>
`;
      return { text, failed };
    }
    function saveFile(text, fileName, type) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type }));
      a.download = fileName;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }
    // --- Route calculation along roads and paths ------------------------------------------------------
    // From OSRM on OpenStreetMap data (FOSSGIS, routing.openstreetmap.de). By car or bike along roads to the
    // nearest point by each geocache it can reach (a road closed to cars stops the car, not the bike; a bike keeps off paths), the
    // rest on foot along paths, and the last bit in a straight line from the nearest point on the path; then
    // back to the car (or bike) and on. Two caches reached from the same spot are walked between. On foot:
    // roads and paths all the way.
    // A calculated route is first only shown on the map; once accepted, the distances, the total and the
    // elevation profile follow it. Discarded, everything is back to straight lines.
    const OSRM = 'https://routing.openstreetmap.de/routed-';
    const CALC_KEY = 'gcct.routeCalc', MODES = { car: 1, carbike: 1, bike: 1, foot: 1 };
    const OFF_PATH = 0.5;                          // m/s walking where there is no path (about 1.8 km/h)
    let routeCalc = null;
    try { routeCalc = JSON.parse(sessionStorage.getItem(CALC_KEY) || 'null'); } catch (e) { routeCalc = null; }
    const saveCalc = () => { try { if (routeCalc) sessionStorage.setItem(CALC_KEY, JSON.stringify(routeCalc)); else sessionStorage.removeItem(CALC_KEY); } catch (e) { /* full or blocked */ } };
    const stopsSig = () => JSON.stringify(routeStops().map(r => [+(+r.lat).toFixed(6), +(+r.lng).toFixed(6)]));
    // Still the same stops? The same number, each within 3 m of where it was (a nudge in the last decimal, a
    // name looked up again, must not throw the calculation away).
    const sameStops = (a, b) => { try { a = JSON.parse(a); b = JSON.parse(b); } catch (e) { return false; } return a.length === b.length && a.every((p, i) => distM({ lat: p[0], lng: p[1] }, { lat: b[i][0], lng: b[i][1] }) < 3); };
    const calcValid = () => !!(routeCalc && (routeCalc.sig === stopsSig() || sameStops(routeCalc.sig, stopsSig())));
    const calcOn = () => calcValid() && !!routeCalc.accepted;
    // A route that no longer fits the stops (one added, moved, removed) is dropped – and why is noted, for
    // gcctRouteDebug.
    function checkCalc() {
      if (!routeCalc || calcValid()) return;
      try {
        const a = JSON.parse(routeCalc.sig), b = JSON.parse(stopsSig());
        const k = a.findIndex((p, i) => !b[i] || distM({ lat: p[0], lng: p[1] }, { lat: b[i][0], lng: b[i][1] }) >= 3);
        (window.gcctRouteDebug = window.gcctRouteDebug || []).push({ calcDropped: new Date().toISOString(), stopsBefore: a.length, stopsNow: b.length, firstChanged: k, movedM: k >= 0 && b[k] ? Math.round(distM({ lat: a[k][0], lng: a[k][1] }, { lat: b[k][0], lng: b[k][1] })) : null, loop: routeLoop, stack: String(new Error().stack).split('\n').slice(2, 6).map(x => x.trim().replace(/\(.*\//, '(')).join(' < ') });
      } catch (e) { /* ignore */ }
      routeCalc = null; saveCalc();
    }
    // How see-through the route is drawn over the map: 0–90 %.
    let routeAlpha = 15;
    try { const v = localStorage.getItem('gcct.routeAlpha'); if (v != null && isFinite(+v)) routeAlpha = Math.max(0, Math.min(90, +v)); } catch (e) { /* ignore */ }
    const setRouteAlpha = v => {
      routeAlpha = Math.max(0, Math.min(90, Math.round(v)));
      try { localStorage.setItem('gcct.routeAlpha', String(routeAlpha)); } catch (e) { /* ignore */ }
      routeLayer.eachLayer(l => { if (l.__calcLine) l.setStyle({ opacity: 1 - routeAlpha / 100 }); });
    };
    let routeOptimize = true;
    try { routeOptimize = localStorage.getItem('gcct.routeOptimize') !== '0'; } catch (e) { /* ignore */ }
    let routeMode = 'car';
    try { routeMode = localStorage.getItem('gcct.routeMode') || 'car'; } catch (e) { /* ignore */ }
    if (!MODES[routeMode]) routeMode = 'car';
    const osrmCache = new Map();
    let osrmLast = 0;
    // At most three requests at a time, a little apart; the same request twice is asked once.
    let osrmActive = 0;
    const osrmQueue = [];
    const osrmSlot = () => new Promise(res => { const go = () => { if (osrmActive < 3) { osrmActive++; res(); } else osrmQueue.push(go); }; go(); });
    const osrmFree = () => { osrmActive--; const nx = osrmQueue.shift(); if (nx) nx(); };
    function osrm(prof, service, pts, extra) {
      const url = `${OSRM}${prof}/${service}/v1/driving/${pts.map(p => (+p.lng).toFixed(6) + ',' + (+p.lat).toFixed(6)).join(';')}?${extra || ''}`;
      if (osrmCache.has(url)) return osrmCache.get(url);
      const job = (async () => {
        await osrmSlot();
        try {
          for (let t = 0; t < 3; t++) {
            const wait = osrmLast + 80 - Date.now();
            if (wait > 0) await new Promise(res => setTimeout(res, wait));
            osrmLast = Date.now();
            const r = await fetch(url, { headers: { Accept: 'application/json' } });
            if (r.status === 429 || r.status >= 500) { await new Promise(res => setTimeout(res, 1500 * (t + 1))); continue; }
            const body = await r.json().catch(() => null);
            if (!body || body.code !== 'Ok') throw new Error((body && (body.message || body.code)) || ('HTTP ' + r.status));
            return body;
          }
          throw new Error(T('The route service is busy – try again in a moment.'));
        } finally { osrmFree(); }
      })();
      job.catch(() => osrmCache.delete(url));
      if (osrmCache.size > 300) osrmCache.delete(osrmCache.keys().next().value);
      osrmCache.set(url, job);
      return job;
    }
    const ll2 = p => ({ lat: +p.lat, lng: +p.lng });
    const wpt = w => ({ lat: w.location[1], lng: w.location[0] });
    // a → b on one network: straight to where it meets the network, along it, straight on to b.
    // Where the car (or bike) has to stop, asked from Valhalla (FOSSGIS, valhalla1.openstreetmap.de): it
    // lays the drive onto its own road data and tells, for each piece, what kind of way it is (road, track,
    // path …) and where there is a gate or a bollard. Quick – it looks it up in ready-made data.
    const routeDebug = window.gcctRouteDebug = window.gcctRouteDebug || [];   // for gcctRouteDebug in the console
    const VALHALLA = 'https://valhalla1.openstreetmap.de/trace_attributes';
    // The car route never uses footways, paths or cycleways – where Valhalla puts a piece of it on one, that is
    // a sidewalk or a path beside the road it was laid onto, not the road the car drives. So for the car only
    // tracks (and emergency-only ways) count here; closed roads, ski trails and gates are checked below.
    const CAR_NO_USE = new Set(['track', 'emergency_access']);
    // A bike goes on roads, tracks, cycleways, footways, bridleways and mountain-bike trails – not on paths or steps.
    const BIKE_NO_USE = new Set(['path', 'steps', 'elevator', 'escalator', 'platform']);
    const CAR_NO_NODE = new Set(['gate', 'bollard', 'multi_use_pole', 'sump_buster']);
    let valhallaFail = 0;
    const wayTagCache = new Map();
    async function osmWayTags(ids) {
      const out = new Map(), want = ids.filter(id => { if (wayTagCache.has(id)) { out.set(id, wayTagCache.get(id)); return false; } return true; });
      for (let k = 0; k < want.length; k += 100) {
        const chunk = want.slice(k, k + 100);
        try {
          const r = await fetch('https://api.openstreetmap.org/api/0.6/ways.json?ways=' + chunk.join(','), { headers: { Accept: 'application/json' } });
          if (!r.ok) throw new Error('OSM ' + r.status);        // (a way deleted since: the whole chunk is refused)
          ((await r.json()).elements || []).forEach(e => { wayTagCache.set(e.id, e.tags || {}); out.set(e.id, e.tags || {}); });
        } catch (e) { routeDebug.push({ osmTagsError: String(e) }); }
      }
      return out;
    }
    async function vehicleStopValhalla(prof, coords) {
      // a lighter shape for the request: points at least 8 m apart (and their index in the full line)
      const idx = [];
      coords.forEach((c, i) => { const q = idx.length ? coords[idx[idx.length - 1]] : null; if (!q || i === coords.length - 1 || distM({ lat: q[1], lng: q[0] }, { lat: c[1], lng: c[0] }) >= 8) idx.push(i); });
      const body = {
        shape: idx.map(i => ({ lat: +coords[i][1].toFixed(6), lon: +coords[i][0].toFixed(6) })),
        costing: prof === 'car' ? 'auto' : 'bicycle',
        costing_options: prof === 'car' ? { auto: { ignore_access: true, ignore_closures: true } } : { bicycle: { ignore_access: true, ignore_closures: true } },
        shape_match: 'map_snap',
        filters: { attributes: ['edge.use', 'edge.road_class', 'edge.way_id', 'node.type', 'matched.edge_index', 'matched.type'], action: 'include' },
      };
      const t0 = Date.now();
      // text/plain keeps it a "simple" request (no extra preflight round trip); Valhalla reads the JSON anyway
      const r = await fetch(VALHALLA, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
      if (!r.ok) throw new Error('Valhalla ' + r.status);
      const j = await r.json();
      const edges = j.edges || [], mp = j.matched_points || [];
      // The ski trails (lysløyper) and closed roads: Valhalla does not tell, so the tags of the ways are read
      // from OpenStreetMap itself (one quick request for all of them).
      const ids = [...new Set(edges.map(e => e.way_id).filter(Boolean))];
      const tags = await osmWayTags(ids);
      const closedFor = t => {
        if (!t) return null;
        // A ski trail stops car and bike only where it is a trail of its own – a lit trail (lysløype), or a ski
        // trail by name. Many forest roads are ski trails in winter only; on those you drive and cycle as usual.
        const ownTrail = t['piste:type'] && (t.lit === 'yes' || /lysløype|skiløype|lysloype/i.test(t.name || '') || !/^(track|service|unclassified|residential|tertiary|secondary|primary|living_street|road)$/.test(t.highway || ''));
        if (ownTrail && !(prof === 'bike' ? /^(yes|designated|permissive)$/.test(t.bicycle || '') : /^(yes|designated|permissive|destination)$/.test(t.motor_vehicle || t.motorcar || ''))) return 'piste';
        // a closed road (bom, private, forestry …) stops the car; the bike only where bikes are explicitly not allowed
        const a = prof === 'car' ? (t.motor_vehicle || t.motorcar || t.vehicle || t.access) : t.bicycle;
        return a && /^(no|private|forestry|agricultural|delivery|customers|permit|emergency|military|use_sidepath)$/.test(a) ? 'access=' + a : null;
      };
      // Valhalla calls more than paths "path" (a forest road, a footway or bridleway may be one) – and a path
      // marked for bikes (bicycle=designated/yes, a mountain-bike trail) may be ridden: OpenStreetMap's own tags decide.
      const bikeOkPath = t => !!t && (/^(designated|yes|permissive)$/.test(t.bicycle || '') || !/^(path|steps)$/.test(t.highway || 'path') || /^(designated|yes)$/.test(t.mtb || ''));
      const bad = e => (prof === 'car' ? CAR_NO_USE.has(e.use) : BIKE_NO_USE.has(e.use) && !(e.use === 'path' && bikeOkPath(tags.get(e.way_id)))) || !!closedFor(tags.get(e.way_id));
      const uses = [];
      let stop = -1, why = 'ok';
      // Distance along the drive at each point – a mismatch where the drive starts (the car stands by a
      // footway or a square) or a footway crossing the road for a few metres must not stop the car: only a
      // stretch of at least 40 m on a way it may not use counts, and not within the first 80 m.
      const cum = [0];
      for (let p = 1; p < idx.length; p++) cum.push(cum[p - 1] + distM({ lat: coords[idx[p - 1]][1], lng: coords[idx[p - 1]][0] }, { lat: coords[idx[p]][1], lng: coords[idx[p]][0] }));
      const edgeAt = p => { const m = mp[p]; return m && m.type !== 'unmatched' && m.edge_index != null ? edges[m.edge_index] || null : null; };
      for (let p = 0; p < mp.length && stop < 0; p++) {
        const e = edgeAt(p);
        if (!e) continue;
        if (uses[uses.length - 1] !== e.use) uses.push(e.use);
        if (bad(e) && cum[p] >= 80) {
          let q = p; while (q + 1 < mp.length && (!edgeAt(q + 1) || bad(edgeAt(q + 1)))) q++;
          if (cum[q] - cum[p] >= 40 || q === mp.length - 1) { stop = Math.max(0, p - 1); why = closedFor(tags.get(e.way_id)) || e.use; break; }
          continue;
        }
        // a gate or bollard at the end of this piece: stop at the last point before it
        const nx = mp[p + 1];
        if (prof === 'car' && cum[p] >= 80 && e.end_node && CAR_NO_NODE.has(e.end_node.type) && nx && nx.edge_index != null && nx.edge_index !== mp[p].edge_index) { stop = p; why = e.end_node.type; }
      }
      const stopTags = stop >= 0 ? (() => { const e = edgeAt(stop + 1) || edgeAt(stop); const t = e && tags.get(e.way_id); return t ? { way: e.way_id, highway: t.highway, bicycle: t.bicycle, foot: t.foot, piste: t['piste:type'], name: t.name } : null; })() : null;
      routeDebug.push({ prof, valhallaMs: Date.now() - t0, points: idx.length, stopAt: stop, why, ways: uses.join(' > '), stopTags });
      vehicleStopValhalla.okAt = idx.map((ci, p) => [ci, !!edgeAt(p) && !bad(edgeAt(p))]);   // [index in coords, may go there]
      vehicleStopValhalla.bad = stop >= 0 ? coords[idx[Math.min(idx.length - 1, stop + 1)]] : null;   // [lng, lat] where it may not go on
      return stop < 0 ? -1 : idx[stop];
    }
    async function along(prof, a, b) {
      const segs = [], air = (p, q) => { const dd = distM(p, q); if (dd > 2) segs.push({ m: 'air', pts: [[p.lat, p.lng], [q.lat, q.lng]], d: dd, t: dd / OFF_PATH }); };
      if (distM(a, b) < 3) return { segs, end: b };
      const veh = prof === 'car' || prof === 'bike';
      const j = await osrm(prof, 'route', [a, b], 'overview=full&geometries=geojson&steps=false');
      const rt = j.routes[0], sa = wpt(j.waypoints[0]);
      let sb = wpt(j.waypoints[1]), coords = rt.geometry.coordinates, dist = rt.distance, dur = rt.duration, stopped = false;
      if (veh) {
        try {
          const k = valhallaFail >= 3 ? -1 : await vehicleStopValhalla(prof, coords);
          if (k >= 0 && k < coords.length - 1) {
            let full = 0, part = 0;
            for (let i = 1; i < coords.length; i++) { const dd = distM({ lat: coords[i - 1][1], lng: coords[i - 1][0] }, { lat: coords[i][1], lng: coords[i][0] }); full += dd; if (i <= k) part += dd; }
            const f = full ? part / full : 0;
            coords = coords.slice(0, k + 1); dist *= f; dur *= f; stopped = true;
            sb = { lat: coords[k][1], lng: coords[k][0] };
          }
        } catch (e) { valhallaFail++; calcLegs.unchecked = true; routeDebug.push({ valhallaError: String(e) }); }   // keep the route as the service gave it
      }
      air(a, sa);
      // keep the line light: drop points closer than 3 m to the one before
      const g = [];
      coords.forEach(c => { const p = [+c[1].toFixed(6), +c[0].toFixed(6)]; const q = g[g.length - 1]; if (!q || distM({ lat: q[0], lng: q[1] }, { lat: p[0], lng: p[1] }) >= 3) g.push(p); });
      if (g.length > 1 && dist > 0) segs.push({ m: prof, pts: g, d: dist, t: dur });
      air(sb, b);
      return { segs, end: sb, stopped };
    }
    // By bike: the bike route may take a short cut along a path, where the bike has to stop – while the road
    // a walker would follow goes on. So both are tried: the bike route, and the walking route ridden as far as
    // a bike may go; the one that takes the bike closest to the geocache is used.
    const decode6 = str => {           // Valhalla's shapes: an encoded polyline, 6 decimals → [[lng, lat] …]
      const out = []; let i = 0, lat = 0, lng = 0;
      while (i < str.length) {
        for (const k of [0, 1]) {
          let sh = 0, res = 0, c;
          do { c = str.charCodeAt(i++) - 63; res |= (c & 31) << sh; sh += 5; } while (c >= 32);
          const v = res & 1 ? ~(res >> 1) : res >> 1;
          if (k) lng += v; else lat += v;
        }
        out.push([lng / 1e6, lat / 1e6]);
      }
      return out;
    };
    // A line of [lng, lat] ridden by bike from a, as far as a bike may go; then on to b.
    async function rideLine(coords, a, b) {
      let k = -1, bad = null;
      try { k = valhallaFail >= 3 ? -1 : await vehicleStopValhalla('bike', coords); bad = vehicleStopValhalla.bad; } catch (e) { valhallaFail++; }
      if (k >= 0) coords = coords.slice(0, k + 1);
      if (coords.length < 2) return null;
      const g = [];
      coords.forEach(c => { const p = [+c[1].toFixed(6), +c[0].toFixed(6)]; const q = g[g.length - 1]; if (!q || distM({ lat: q[0], lng: q[1] }, { lat: p[0], lng: p[1] }) >= 3) g.push(p); });
      let dd = 0; for (let i = 1; i < g.length; i++) dd += distM({ lat: g[i - 1][0], lng: g[i - 1][1] }, { lat: g[i][0], lng: g[i][1] });
      const sa = { lat: g[0][0], lng: g[0][1] }, end = { lat: g[g.length - 1][0], lng: g[g.length - 1][1] }, segs = [];
      if (distM(a, sa) > 2) segs.push({ m: 'air', pts: [[a.lat, a.lng], [sa.lat, sa.lng]], d: distM(a, sa), t: distM(a, sa) / OFF_PATH });
      if (g.length > 1) segs.push({ m: 'bike', pts: g, d: dd, t: dd / 4 });   // about 14 km/h
      if (distM(end, b) > 2) segs.push({ m: 'air', pts: [[end.lat, end.lng], [b.lat, b.lng]], d: distM(end, b), t: distM(end, b) / OFF_PATH });
      return { segs, end, stopped: k >= 0, bad };
    }
    // By bike: the bike route may take a short cut along a path, where the bike has to stop, while a road goes
    // on. So several ways are tried – the bike route, the walking route ridden as far as a bike may go, and
    // Valhalla's bike route kept away from the spots where the others had to stop – and the one that takes the
    // bike closest to the geocache is used.
    async function bikeAlong(a, b, back) {   // back: the bike rides that brought it to a (to ride back along)
      const cands = [];
      const r1 = await along('bike', a, b);
      r1.bad = r1.stopped ? vehicleStopValhalla.bad : null;
      cands.push(r1);
      try {
        const j = await osrm('foot', 'route', [a, b], 'overview=full&geometries=geojson&steps=false');
        const r2 = await rideLine(j.routes[0].geometry.coordinates, a, b);
        if (r2) cands.push(r2);
      } catch (e) { /* the bike route alone, then */ }
      // The bike is not carried: a way that starts far off (more than 40 m straight across to where the riding
      // begins) only counts if none starts closer.
      const carry = c => (c.segs[0] && c.segs[0].m === 'air' ? c.segs[0].d : 0);
      const ok = c => carry(c) <= 40;
      // the one that gets closest – and of those that get about as close (30 m), the quickest
      const rideT = c => c.segs.reduce((x, sg) => x + (sg.m === 'air' ? 0 : sg.t), 0);
      const best = () => {
        const pool = cands.some(ok) ? cands.filter(ok) : [cands.reduce((x, y) => (carry(y) < carry(x) ? y : x))];
        const dmin = Math.min(...pool.map(c => distM(c.end, b)));
        return pool.filter(c => distM(c.end, b) <= dmin + 30).reduce((x, y) => (rideT(y) < rideT(x) - 5 ? y : x));
      };
      const exclude = cands.filter(c => c.stopped && c.bad).map(c => c.bad);
      for (let tries = 0; tries < 2 && best().stopped && distM(best().end, b) > 300 && exclude.length && valhallaFail < 3; tries++) {
        try {
          const body = { locations: [{ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng }], costing: 'bicycle',
            costing_options: { bicycle: { bicycle_type: 'Hybrid', ignore_access: true, use_roads: 0.6 } },
            exclude_locations: exclude.map(p => ({ lat: p[1], lon: p[0] })), directions_type: 'none' };
          const r = await fetch('https://valhalla1.openstreetmap.de/route', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
          if (!r.ok) throw new Error('Valhalla route ' + r.status);
          const jj = await r.json();
          const r3 = await rideLine(decode6(jj.trip.legs[0].shape), a, b);
          if (!r3) break;
          cands.push(r3);
          routeDebug.push({ bike: 'Valhalla bike route, avoiding ' + exclude.length, reachesWithin: Math.round(distM(r3.end, b)) });
          if (!r3.stopped || !r3.bad) break;
          exclude.push(r3.bad);
        } catch (e) { routeDebug.push({ bikeRouteError: String(e) }); break; }
      }
      // Ride by road to where the walking route leaves the last road a bike may use, and walk the rest from
      // there (e.g. by road to where the path begins) – when the bike routes above go far round to get closer.
      // The walking route is checked as a bike would ride it; the road to that spot is Valhalla's bike route,
      // kept away from the paths the other ways ran into.
      if ((distM(best().end, b) > 300 || rideT(best()) > 600) && valhallaFail < 3) {
        try {
          const j = await osrm('foot', 'route', [a, b], 'overview=full&geometries=geojson&steps=false');
          const fc = j.routes[0].geometry.coordinates;
          await vehicleStopValhalla('bike', fc);
          const okAt = vehicleStopValhalla.okAt || [];
          // the last point of a stretch of at least 30 m the bike may use, not right by the start
          let P = null, run = 0;
          for (let k = okAt.length - 1; k > 0 && !P; k--) {
            const [ci, ok2] = okAt[k], prev = okAt[k - 1];
            if (!ok2 || !prev[1]) { run = 0; continue; }
            run += distM({ lat: fc[prev[0]][1], lng: fc[prev[0]][0] }, { lat: fc[ci][1], lng: fc[ci][0] });
            if (run >= 30) { const q = { lat: fc[ci][1], lng: fc[ci][0] }; if (distM(q, a) > 300) P = q; }
          }
          if (P) {
            const ex = exclude.slice();
            for (let tries = 0; tries < 3; tries++) {
              const body = { locations: [{ lat: a.lat, lon: a.lng }, { lat: P.lat, lon: P.lng }], costing: 'bicycle',
                costing_options: { bicycle: { bicycle_type: 'Hybrid', ignore_access: true, use_roads: 0.6 } },
                exclude_locations: ex.map(p => ({ lat: p[1], lon: p[0] })), directions_type: 'none' };
              const r = await fetch('https://valhalla1.openstreetmap.de/route', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
              if (!r.ok) throw new Error('Valhalla route ' + r.status);
              const r5 = await rideLine(decode6((await r.json()).trip.legs[0].shape), a, b);
              if (!r5) break;
              if (distM(r5.end, P) < 100 || !r5.stopped || !r5.bad) { r5.toPath = true; cands.push(r5); routeDebug.push({ bike: 'by road to where the path begins', reachesWithin: Math.round(distM(r5.end, b)) }); break; }
              ex.push(r5.bad);
            }
          }
        } catch (e) { routeDebug.push({ bikeToPathError: String(e) }); }
      }
      // Every way would start with the bike carried a long way (the bike stands on a way the bike route does
      // not know – where the last ride ended): ride back the way it came first, then on from there.
      if (!cands.some(ok) && back && back.length) {
        try {
          // the way back as one line, and points along it 50, 100, 200 … m back: the first from which the bike
          // route can start right away is used – only as far back as needed
          const line = [];
          reversed(back).forEach(sg => sg.pts.forEach(p => { const q = line[line.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) line.push(p); }));
          let acc = 0, k = 1;
          for (const want of [50, 100, 200, 400, 800, 1600, 3200, Infinity]) {
            while (k < line.length && acc < want) { acc += distM({ lat: line[k - 1][0], lng: line[k - 1][1] }, { lat: line[k][0], lng: line[k][1] }); k++; }
            const p = line[k - 1], from = { lat: p[0], lng: p[1] };
            const on = await along('bike', from, b);
            const lead = on.segs[0] && on.segs[0].m === 'air' ? on.segs[0].d : 0;
            if (lead <= 40) {
              const part = line.slice(0, k);
              let dd = 0; for (let i = 1; i < part.length; i++) dd += distM({ lat: part[i - 1][0], lng: part[i - 1][1] }, { lat: part[i][0], lng: part[i][1] });
              const segs = (part.length > 1 ? [{ m: 'bike', pts: part, d: dd, t: dd / 4 }] : []).concat(on.segs.filter((sg, i) => !(i === 0 && sg.m === 'air')));
              cands.push({ segs, end: on.end, stopped: on.stopped, bad: null });
              routeDebug.push({ bike: 'rode back the way it came first', backM: Math.round(dd) });
              break;
            }
            if (k >= line.length) break;
          }
        } catch (e) { /* ignore */ }
      }
      // Back the same way it came, all of it, and on from there – often quicker than a new way round.
      if (cands.some(ok) && back && back.length) {
        try {
          const line = [];
          reversed(back).forEach(sg => sg.pts.forEach(p => { const q = line[line.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) line.push(p); }));
          if (line.length > 1 && distM({ lat: line[0][0], lng: line[0][1] }, a) <= 40) {
            const p = line[line.length - 1], on = await along('bike', { lat: p[0], lng: p[1] }, b);
            const lead = on.segs[0] && on.segs[0].m === 'air' ? on.segs[0].d : 0;
            if (lead <= 40) {
              let dd = 0; for (let i = 1; i < line.length; i++) dd += distM({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] });
              const segs = [{ m: 'bike', pts: line, d: dd, t: dd / 4 }].concat(on.segs.filter((sg, i) => !(i === 0 && sg.m === 'air')));
              cands.push({ segs, end: on.end, stopped: on.stopped, bad: null, sameWay: true });
            }
          }
        } catch (e) { /* ignore */ }
      }
      // Of the ways that get about as close, the quickest (best()) – and then any that stops further off but
      // is quicker all in all, riding and walking the rest (riding far round to get a little closer does not pay).
      let pick = best();
      try {
        // (ways that stop at the same spot: only the quickest; a way that cannot win even walking the rest at
        // path speed in a straight line is not walked out)
        const pool = [];
        (cands.some(ok) ? cands.filter(ok) : [pick]).forEach(c => {
          const k2 = pool.findIndex(o => distM(o.end, c.end) < 30);
          if (k2 < 0) pool.push(c); else if (c === pick || (pool[k2] !== pick && rideT(c) < rideT(pool[k2]))) pool[k2] = c;
        });
        const low = c => rideT(c) + carry(c) / OFF_PATH + distM(c.end, b) / 1.39;
        const total = async c => rideT(c) + carry(c) / OFF_PATH + (distM(c.end, b) > 25 ? (await walk(c.end, b)).segs.reduce((x, sg) => x + sg.t, 0) : 0);
        const tp = await total(pick);
        const ts = await Promise.all(pool.map(c => (c === pick ? tp : low(c) >= tp - 60 ? Infinity : total(c))));
        let k = ts.indexOf(Math.min(...ts));
        routeDebug.push({ bikeWays: pool.map((c, i) => ({ to: Math.round(distM(c.end, b)), ride: Math.round(rideT(c)), all: Math.round(ts[i]), toPath: !!c.toPath })) });
        if (pool[k] !== pick && ts[k] < tp - 60) { routeDebug.push({ bike: 'quicker to stop sooner and walk', saves: Math.round(tp - ts[k]) }); pick = pool[k]; }
      } catch (e) { /* the closest, then */ }
      if (pick.sameWay) routeDebug.push({ bike: 'back the same way' });
      if (pick !== r1) routeDebug.push({ bike: 'another way ridden', closer: Math.round(distM(r1.end, b) - distM(pick.end, b)) });
      return pick;
    }
    // On foot: along roads and paths – or straight across, up to a distance you choose, when that is quicker:
    // off the path you walk at about 1.8 km/h, on it about 5 km/h, so the path has to be close to three times
    // as long before going straight across pays.
    const ACROSS = 0.5;                       // m/s off the path
    const ACROSS_CHOICES = [0, 100, 250, 500, 1000, 2000, 3000, 5000];
    let acrossMax = 3000;                     // (the way through the terrain is worked out properly now, so far is fine)
    try {
      const v = localStorage.getItem('gcct.routeAcross');
      // 1 km was the old default, kept by many without choosing it: it now means the new default (once)
      if (v === '1000' && !localStorage.getItem('gcct.routeAcross2')) { localStorage.setItem('gcct.routeAcross', '3000'); localStorage.setItem('gcct.routeAcross2', '1'); }
      else if (v != null && ACROSS_CHOICES.includes(+v)) acrossMax = +v;
      localStorage.setItem('gcct.routeAcross2', '1');
    } catch (e) { /* ignore */ }
    // (a plain straight line – when the terrain model can't be had – no longer than 1 km)
    const acrossOk = (dd, viaPathM) => dd > 2 && dd <= Math.min(acrossMax, 1000) && viaPathM / 1.39 > dd / ACROSS;
    // A straight line never goes across water – that would need a boat. Water is read from the map itself:
    // the even light blue of lakes and rivers in Kartverket's topographic map (Norway) or OpenStreetMap's map
    // (elsewhere), zoom 15. The tiles are read once and kept; if the browser will not let them be read, lines are
    // not checked.
    const WATER_Z = 15, waterTiles = new Map();
    let waterOff = null;
    const waterSrc = ll => (ll.lat > 57.8 && ll.lat < 71.5 && ll.lng > 4 && ll.lng < 31.5)
      ? { key: 'kv', url: (z, x, y) => `https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/${z}/${y}/${x}.png`, water: (r, g, b) => b >= 226 && g >= 226 && b - r >= 10 && g - r >= 6 && g - b <= 8,
          // built-up area (light pinkish beige), buildings (brown) and farmland (light yellow)
          built: (r, g, b) => (r >= 220 && r - g >= 0 && r - g <= 12 && g - b >= 40 && g - b <= 75) || (r >= 205 && r - g >= 12 && r - g <= 34 && g - b >= 12 && g - b <= 34) || (r >= 225 && b >= 195 && r - b >= 8 && r - b <= 36 && g - b <= 22 && r >= g) || (r - b >= 50 && r >= 140 && r <= 200 && g >= 110 && g <= 165 && r - g >= 10) }
      : { key: 'osm', url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, water: (r, g, b) => Math.abs(r - 170) <= 8 && Math.abs(g - 211) <= 8 && Math.abs(b - 223) <= 8,
          built: (r, g, b) => (Math.abs(r - 224) <= 5 && Math.abs(g - 223) <= 5 && Math.abs(b - 223) <= 5) || (Math.abs(r - 217) <= 6 && Math.abs(g - 208) <= 6 && Math.abs(b - 201) <= 6) };
    function waterTile(src, x, y) {
      const k = `${src.key}/${x}/${y}`;
      if (!waterTiles.has(k)) waterTiles.set(k, new Promise(res => {
        const im = new Image(), tm = setTimeout(() => res(null), 15000);
        im.crossOrigin = 'anonymous';
        im.onload = () => {
          clearTimeout(tm);
          try { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 256, 256); res(g.getImageData(0, 0, 256, 256).data); }
          catch (e) { if (!waterOff) { waterOff = String(e); routeDebug.push({ waterOff }); } res(null); }
        };
        im.onerror = () => { clearTimeout(tm); if (!waterTile.err++) routeDebug.push({ waterTileError: `${src.key} ${WATER_Z}/${x}/${y}` }); res(null); };
        im.src = src.url(WATER_Z, x, y);
      }));
      return waterTiles.get(k);
    }
    waterTile.err = 0;
    const merc = (lat, lng) => { const n = 256 * 2 ** WATER_Z, sn = Math.sin(lat * Math.PI / 180); return { x: (lng + 180) / 360 * n, y: (0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * n }; };
    // How much of the straight line from a to b is on water, in metres (the first and last 10 m left out: a
    // geocache may be right at the shore). A point is water when it and its neighbours 2 px away have the
    // water's colour – so the hatching of a bog, a stream or a name in blue does not count.
    async function wetM(a, b, step = 5) {
      if (waterOff) return { wet: 0, built: 0 };
      const d = distM(a, b);
      if (d < 25) return { wet: 0, built: 0 };
      const src = waterSrc(a), pts = [];
      // evenly from 10 m in to 10 m short, so the same points are read whichever way the line goes
      const nS = Math.max(1, Math.round((d - 20) / step) + 1), stepM = nS > 1 ? (d - 20) / (nS - 1) : 0;
      for (let k = 0; k < nS; k++) { const t = (10 + k * stepM) / d; pts.push(merc(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t)); }
      step = stepM || step;
      const tiles = new Map(), keys = new Set();
      pts.forEach(p => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].forEach(([dx, dy]) => keys.add(`${Math.floor((p.x + dx) / 256)},${Math.floor((p.y + dy) / 256)}`)));
      await Promise.all([...keys].map(async k => { const [tx, ty] = k.split(',').map(Number); tiles.set(k, await waterTile(src, tx, ty)); }));
      const isW = (px, py) => {
        const tx = Math.floor(px / 256), ty = Math.floor(py / 256), dt = tiles.get(`${tx},${ty}`);
        if (!dt) return false;
        const i = ((Math.floor(py) - ty * 256) * 256 + (Math.floor(px) - tx * 256)) * 4;
        return src.water(dt[i], dt[i + 1], dt[i + 2]);
      };
      const isB = (px, py) => {
        const tx = Math.floor(px / 256), ty = Math.floor(py / 256), dt = tiles.get(`${tx},${ty}`);
        if (!dt) return false;
        const i = ((Math.floor(py) - ty * 256) * 256 + (Math.floor(px) - tx * 256)) * 4;
        return src.built(dt[i], dt[i + 1], dt[i + 2]);
      };
      let wet = 0, built = 0;
      pts.forEach(p => {
        if (isW(p.x, p.y) && isW(p.x + 2, p.y) && isW(p.x - 2, p.y) && isW(p.x, p.y + 2) && isW(p.x, p.y - 2)) wet += step;
        else if (isB(p.x, p.y)) built += step;
      });
      return { wet, built };
    }
    // Console: for each straight bit of the calculated route, how much is counted as water and built-up, and
    // the map colours along it (most common first) – to tune the colour rules. No names or codes.
    window.gcctAirDebug = async () => {
      if (!routeCalc) return 'No calculated route';
      const out = [];
      for (const l of routeCalc.legs) for (const sg of l.segs) {
        if (sg.m !== 'air') continue;
        const a = L.latLng(sg.pts[0][0], sg.pts[0][1]), b = L.latLng(sg.pts[sg.pts.length - 1][0], sg.pts[sg.pts.length - 1][1]);
        const w = await wetM(a, b), src = waterSrc(a), d = distM(a, b), hist = {};
        for (let x = 10; x <= d - 10; x += 8) {
          const t = x / d, p = merc(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t), tx = Math.floor(p.x / 256), ty = Math.floor(p.y / 256);
          const dt = await waterTile(src, tx, ty); if (!dt) continue;
          const i = ((Math.floor(p.y) - ty * 256) * 256 + (Math.floor(p.x) - tx * 256)) * 4, k = `${dt[i]},${dt[i + 1]},${dt[i + 2]}${src.built(dt[i], dt[i + 1], dt[i + 2]) ? ' B' : ''}${src.water(dt[i], dt[i + 1], dt[i + 2]) ? ' W' : ''}`;
          hist[k] = (hist[k] || 0) + 1;
        }
        out.push({ m: Math.round(d), wet: w.wet, built: w.built, colours: Object.entries(hist).sort((x, y) => y[1] - x[1]).slice(0, 12) });
      }
      console.log(JSON.stringify(out, null, 1)); return out;
    };
    // --- The terrain: Kartverket's terrain model and walking times by the slope -------------------------
    // Walking time: Naismith's rule with Langmuir's corrections (as in the author's own terrain app), times the
    // pace chosen (high 1, middle 1.33 – the median of some 2000 walks on ut.no – low 1.67). Off the path it
    // takes about twice as long again (rough ground). Heights: the national terrain model (NHM DTM, WCS) for the
    // best way across the terrain; Kartverket's point heights along the paths.
    const PACES = [1, 1.33, 1.67];
    let routePace = 1.33;
    try { const v = +localStorage.getItem('gcct.routePace'); if (PACES.includes(v)) routePace = v; } catch (e) { /* ignore */ }
    const OFF_TERRAIN = 1.5;                       // off the path: half as long again (heather, bog, scrub)
    const naismith = (d, dz) => {          // seconds for d m on the level and dz m up (+) or down (−), high pace
      let t = d / 1.25;
      if (dz > 0) t += dz * 6;
      else if (dz < 0 && d > 0) { const deg = Math.atan(-dz / d) * 180 / Math.PI; if (deg > 12) t += -dz * 2; else if (deg >= 5) t -= -dz * 2; }
      return Math.max(t, 0.75 * d / 1.25);
    };
    const inNorwayLL = p => p.lat > 57.8 && p.lat < 71.3 && p.lng > 4.2 && p.lng < 31.2;
    // An uncompressed 32-bit float GeoTIFF (stripped or tiled), as the WCS gives it: width, height, values
    // row by row from the north-west corner.
    function readTiff(buf) {
      const v = new DataView(buf), le = v.getUint16(0) === 0x4949;
      const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le), ifd = u32(4), n = u16(ifd), tag = {};
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12, t = u16(e), ty = u16(e + 2), c = u32(e + 4), sz = ty === 3 ? 2 : 4, at = c * sz > 4 ? u32(e + 8) : e + 8;
        const vals = []; for (let k = 0; k < c && k < 100000; k++) vals.push(ty === 3 ? u16(at + k * 2) : u32(at + k * 4));
        tag[t] = vals;
      }
      const W = tag[256][0], H = tag[257][0];
      if ((tag[259] && tag[259][0] !== 1) || (tag[258] && tag[258][0] !== 32) || (tag[339] && tag[339][0] !== 3)) throw new Error('tiff format');
      const z = new Float32Array(W * H), f = o => v.getFloat32(o, le);
      if (tag[322]) {
        const tw = tag[322][0], th = tag[323][0], off = tag[324], across = Math.ceil(W / tw);
        off.forEach((o, k) => {
          const x0 = (k % across) * tw, y0 = Math.floor(k / across) * th;
          for (let y = 0; y < th && y0 + y < H; y++) for (let x = 0; x < tw && x0 + x < W; x++) z[(y0 + y) * W + x0 + x] = f(o + (y * tw + x) * 4);
        });
      } else {
        const rps = tag[278] ? tag[278][0] : H, off = tag[273];
        off.forEach((o, k) => { for (let y = 0; y < rps && k * rps + y < H; y++) for (let x = 0; x < W; x++) z[(k * rps + y) * W + x] = f(o + (y * W + x) * 4); });
      }
      return { W, H, z };
    }
    let dtmBusy = 0;
    const dtmWait = [];
    async function dtmGrid(s, w, n, e, cols, rows) {
      const u = `https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25833?service=WCS&version=1.0.0&request=GetCoverage&coverage=nhm_dtm_topo_25833&crs=EPSG:4326&response_crs=EPSG:4326&bbox=${w.toFixed(6)},${s.toFixed(6)},${e.toFixed(6)},${n.toFixed(6)}&width=${cols}&height=${rows}&format=GeoTIFF`;
      // Two at a time, and once more after a pause if it fails: a busy service answers too many at once with an
      // error the browser only reports as "Failed to fetch".
      const get = async () => { const r = await fetch(u); if (!r.ok) throw new Error('dtm ' + r.status); return r.arrayBuffer(); };
      await new Promise(res => (dtmBusy < 2 ? res() : dtmWait.push(res)));
      dtmBusy++;
      let buf;
      try {
        try { buf = await get(); } catch (e) { await new Promise(r2 => setTimeout(r2, 1500)); buf = await get(); }
      } finally { dtmBusy--; const nx = dtmWait.shift(); if (nx) nx(); }
      const g = readTiff(buf);
      if (g.W !== cols || g.H !== rows) throw new Error('dtm size');
      return g.z;
    }
    // Point heights (Kartverket, 50 at a time; a few requests at once).
    async function ptHeights(pts) {
      const z = new Array(pts.length).fill(null), jobs = [];
      for (let a = 0; a < pts.length; a += 50) jobs.push(a);
      let next = 0;
      const worker = async () => {
        while (next < jobs.length) {
          const a = jobs[next++], ids = []; for (let i = a; i < Math.min(a + 50, pts.length); i++) if (inNorwayLL(pts[i])) ids.push(i);
          if (!ids.length) continue;
          try {
            const j = await getJSON(`${GN}/hoydedata/v1/punkt?koordsys=4258&geojson=false&punkter=${encodeURIComponent(JSON.stringify(ids.map(i => [+pts[i].lng.toFixed(6), +pts[i].lat.toFixed(6)])))}`);
            (j.punkter || []).forEach((p, k) => { if (p && isFinite(p.z) && p.z > -500 && (p.datakilde || p.z !== 0)) z[ids[k]] = +p.z; });
          } catch (e) { /* no heights: level ground is assumed there */ }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      return z;
    }
    // The quickest way on foot straight across the terrain from a to b: A* in 16 directions over the terrain
    // model, in cells of 8–30 m. Closed: steeper than 30° (and one cell round it), water, built-up areas and
    // farmland (as the straight line); a steep side slope costs extra (4 % a degree over 15°). The way may be
    // at most 2.5 times the straight line. Null when it can't be worked out – the straight line is kept then.
    const terrainMemo = new Map();
    let terrainFailed = false;                       // the terrain model did not answer during this calculation
    function terrainWay(a, b) {
      const k = p => `${(+p.lat).toFixed(6)},${(+p.lng).toFixed(6)}`, ka = k(a), kb = k(b), lo = ka < kb ? a : b, hi = ka < kb ? b : a, key = (ka < kb ? ka + '|' + kb : kb + '|' + ka) + '|' + waterOff;
      let job = terrainMemo.get(key);
      // (a failure – the service not answering – is not kept: the next calculation tries again)
      if (!job) { job = terrainWay1(lo, hi).catch(err => { routeDebug.push({ terrainErr: String(err && err.message || err) }); terrainMemo.delete(key); terrainFailed = true; return null; }); terrainMemo.set(key, job); }
      return job.then(w => (!w ? null : k(a) === (ka < kb ? ka : kb) ? w : Object.assign({}, w, { pts: w.pts.slice().reverse(), z: w.z.slice().reverse() })));
    }
    async function terrainWay1(a, b) {
      const dd = distM(a, b);
      if (dd < 40 || !inNorwayLL(a) || !inNorwayLL(b)) return null;
      const t0 = Date.now(), mLat = 111320, mLng = 111320 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
      const pad = Math.max(60, dd * 0.35);
      const s = Math.min(a.lat, b.lat) - pad / mLat, n = Math.max(a.lat, b.lat) + pad / mLat, w = Math.min(a.lng, b.lng) - pad / mLng, e = Math.max(a.lng, b.lng) + pad / mLng;
      const hM = (n - s) * mLat, wM = (e - w) * mLng, c = Math.min(30, Math.max(8, Math.sqrt(hM * wM / 90000)));
      const cols = Math.max(8, Math.round(wM / c)), rows = Math.max(8, Math.round(hM / c)), cx = wM / cols, cy = hM / rows;
      const Z = await dtmGrid(s, w, n, e, cols, rows), N = cols * rows;
      const latOf = j => n - (j + 0.5) * (n - s) / rows, lngOf = i => w + (i + 0.5) * (e - w) / cols;
      const cellOf = p => [Math.min(cols - 1, Math.max(0, Math.floor((p.lng - w) / (e - w) * cols))), Math.min(rows - 1, Math.max(0, Math.floor((n - p.lat) / (n - s) * rows)))];
      // slope of each cell (degrees), from its neighbours
      const slope = new Float32Array(N), block = new Uint8Array(N);
      let bad = 0;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const id = j * cols + i, z0 = Z[id];
        if (!(z0 > -500 && z0 < 9000)) { block[id] = 1; bad++; continue; }
        const zx = (Z[j * cols + Math.min(cols - 1, i + 1)] - Z[j * cols + Math.max(0, i - 1)]) / (cx * ((i > 0 && i < cols - 1) ? 2 : 1));
        const zy = (Z[Math.min(rows - 1, j + 1) * cols + i] - Z[Math.max(0, j - 1) * cols + i]) / (cy * ((j > 0 && j < rows - 1) ? 2 : 1));
        slope[id] = Math.atan(Math.hypot(zx, zy)) * 180 / Math.PI;
      }
      if (bad > N * 0.2) return null;                  // much outside the model (sea, abroad)
      const steep = new Uint8Array(N);
      for (let id = 0; id < N; id++) if (slope[id] > 30) steep[id] = 1;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (steep[j * cols + i]) {
        for (let y = Math.max(0, j - 1); y <= Math.min(rows - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(cols - 1, i + 1); x++) block[y * cols + x] = 1;
      }
      // water and built-up from the map colours (as the straight line is checked)
      if (!waterOff) {
        const src = waterSrc(a), keys = new Set(), P = new Array(N);
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const p = merc(latOf(j), lngOf(i)); P[j * cols + i] = p; [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].forEach(([dx, dy]) => keys.add(`${Math.floor((p.x + dx) / 256)},${Math.floor((p.y + dy) / 256)}`)); }
        const tiles = new Map();
        await Promise.all([...keys].map(async kk => { const [tx, ty] = kk.split(',').map(Number); tiles.set(kk, await waterTile(src, tx, ty)); }));
        const px = (x, y, f) => { const tx = Math.floor(x / 256), ty = Math.floor(y / 256), dt = tiles.get(`${tx},${ty}`); if (!dt) return false; const q = ((Math.floor(y) - ty * 256) * 256 + (Math.floor(x) - tx * 256)) * 4; return f(dt[q], dt[q + 1], dt[q + 2]); };
        const W5 = (x, y) => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([dx, dy]) => px(x + dx, y + dy, src.water));   // as the straight line: the blue lines of a bog are not water
        for (let id = 0; id < N; id++) {
          const p = P[id];
          if (W5(p.x, p.y) || px(p.x, p.y, src.built)) block[id] = 1;
        }
      }
      const [ia, ja] = cellOf(a), [ib, jb] = cellOf(b), A0 = ja * cols + ia, B0 = jb * cols + ib;
      // the ends are where they are: open a little round them (a cache on a steep spot, a car park in town)
      [[ia, ja], [ib, jb]].forEach(([i0, j0]) => { for (let y = Math.max(0, j0 - 2); y <= Math.min(rows - 1, j0 + 2); y++) for (let x = Math.max(0, i0 - 2); x <= Math.min(cols - 1, i0 + 2); x++) block[y * cols + x] = 0; });
      const MOVES = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
      const g = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
      const hMin = 0.75 / 1.25 * OFF_TERRAIN;            // seconds a metre, at the very least
      const hOf = id => Math.hypot(((id % cols) - ib) * cx, (Math.floor(id / cols) - jb) * cy) * hMin;
      // binary heap of [f, id]
      const hf = [], hi = [];
      const push = (f, id) => { let k = hf.length; hf.push(f); hi.push(id); while (k > 0) { const p = (k - 1) >> 1; if (hf[p] <= hf[k]) break; [hf[p], hf[k]] = [hf[k], hf[p]]; [hi[p], hi[k]] = [hi[k], hi[p]]; k = p; } };
      const pop = () => { const id = hi[0], lf = hf.pop(), li = hi.pop(); if (hf.length) { hf[0] = lf; hi[0] = li; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < hf.length && hf[l] < hf[m]) m = l; if (r < hf.length && hf[r] < hf[m]) m = r; if (m === k) break; [hf[m], hf[k]] = [hf[k], hf[m]]; [hi[m], hi[k]] = [hi[k], hi[m]]; k = m; } } return id; };
      g[A0] = 0; push(hOf(A0), A0);
      let found = false, steps = 0;
      while (hf.length) {
        const id = pop();
        if (done[id]) continue;
        done[id] = 1;
        if (id === B0) { found = true; break; }
        if (++steps > 400000) break;
        const i = id % cols, j = Math.floor(id / cols);
        for (const [dx, dy] of MOVES) {
          const x = i + dx, y = j + dy;
          if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
          const nid = y * cols + x;
          if (block[nid] || done[nid]) continue;
          // a knight's move passes two cells on the way: both must be open
          if (Math.abs(dx) + Math.abs(dy) === 3) {
            const c1 = (j + Math.sign(dy) * (Math.abs(dy) === 2 ? 1 : 0)) * cols + i + Math.sign(dx) * (Math.abs(dx) === 2 ? 1 : 0);
            const c2 = (j + Math.sign(dy)) * cols + i + Math.sign(dx);
            if (block[c1] || block[c2]) continue;
          }
          const dist = Math.hypot(dx * cx, dy * cy), sl = slope[nid];
          const side = sl > 15 ? 1 + 0.04 * (sl - 15) : 1;
          const cost = naismith(dist, Z[nid] - Z[id]) * OFF_TERRAIN * side;
          if (g[id] + cost < g[nid]) { g[nid] = g[id] + cost; from[nid] = id; push(g[nid] + hOf(nid), nid); }
        }
      }
      if (!found) { routeDebug.push({ terrain: 'no way', m: Math.round(dd), cells: [cols, rows] }); return null; }
      const cellsPath = []; for (let id = B0; id !== -1; id = from[id]) cellsPath.push(id);
      cellsPath.reverse();
      // the cell centres, with the real ends, thinned out where the way runs straight
      const raw = cellsPath.map(id => [latOf(Math.floor(id / cols)), lngOf(id % cols), Z[id]]);
      raw[0] = [a.lat, a.lng, raw[0][2]]; raw[raw.length - 1] = [b.lat, b.lng, raw[raw.length - 1][2]];
      const keep = new Uint8Array(raw.length); keep[0] = keep[raw.length - 1] = 1;
      const tol = Math.min(cx, cy) * 0.6, xyOf = q => [(q[1] - w) * mLng, (q[0] - s) * mLat];
      const dp = (i0, i1) => {
        if (i1 <= i0 + 1) return;
        const [x0, y0] = xyOf(raw[i0]), [x1, y1] = xyOf(raw[i1]), L2 = Math.hypot(x1 - x0, y1 - y0) || 1;
        let mx = -1, mi = -1;
        for (let k = i0 + 1; k < i1; k++) { const [x, y] = xyOf(raw[k]), dv = Math.abs((x1 - x0) * (y0 - y) - (x0 - x) * (y1 - y0)) / L2; if (dv > mx) { mx = dv; mi = k; } }
        if (mx > tol) { keep[mi] = 1; dp(i0, mi); dp(mi, i1); }
      };
      dp(0, raw.length - 1);
      const pts = [], zs = [];
      raw.forEach((q, k) => { if (keep[k]) { pts.push([q[0], q[1]]); zs.push(q[2]); } });
      let d = 0; for (let k = 1; k < raw.length; k++) d += distM({ lat: raw[k - 1][0], lng: raw[k - 1][1] }, { lat: raw[k][0], lng: raw[k][1] });
      if (d > dd * 2.5) { routeDebug.push({ terrain: 'too long', m: Math.round(dd), way: Math.round(d) }); return null; }
      routeDebug.push({ terrain: Math.round(dd), way: Math.round(d), cell: Math.round(c), ms: Date.now() - t0 });
      return { pts, z: zs, d, t: g[B0] };            // t: at high pace (the pace is put on afterwards)
    }
    // Walking time of a way along roads and paths (and straight bits off them), from heights every 40 m or so.
    async function segsNaismith(segs) {
      const samp = [], at = [];
      segs.forEach((sg, si) => {
        for (let p = 1; p < sg.pts.length; p++) {
          const a = { lat: sg.pts[p - 1][0], lng: sg.pts[p - 1][1] }, b = { lat: sg.pts[p][0], lng: sg.pts[p][1] }, nS = Math.max(1, Math.ceil(distM(a, b) / 40));
          for (let k = p === 1 ? 0 : 1; k <= nS; k++) { samp.push({ lat: a.lat + (b.lat - a.lat) * k / nS, lng: a.lng + (b.lng - a.lng) * k / nS }); at.push(si); }
        }
      });
      const zs = samp.length ? await ptHeights(samp) : [];
      let t = 0;
      for (let i = 1; i < samp.length; i++) {
        if (at[i] !== at[i - 1]) continue;
        const dz = zs[i] != null && zs[i - 1] != null ? zs[i] - zs[i - 1] : 0;
        t += naismith(distM(samp[i - 1], samp[i]), dz) * (segs[at[i]].m === 'air' ? OFF_TERRAIN : 1);
      }
      return t;
    }
    // After the route is worked out: the straight bits follow the terrain, and every bit on foot gets its time
    // from the slope (heights along it).
    async function terrainLegs(legs, progress) {
      const air = [], foot = [];
      legs.forEach(l => l.segs.forEach(sg => { if (sg.terrain) return; if (sg.m === 'air' && sg.d >= 40) air.push(sg); else if (sg.m === 'foot' || sg.m === 'air') foot.push(sg); }));
      let k = 0;
      const one = async sg => {
        const a = { lat: sg.pts[0][0], lng: sg.pts[0][1] }, b = { lat: sg.pts[sg.pts.length - 1][0], lng: sg.pts[sg.pts.length - 1][1] };
        const tw = await terrainWay(a, b);
        if (progress) progress(++k, air.length);
        if (tw) { sg.pts = tw.pts; sg.d = tw.d; sg.t = tw.t * routePace; sg.terrain = true; } else foot.push(sg);
      };
      const q = air.slice(); await Promise.all([0, 1].map(async () => { while (q.length) await one(q.shift()); }));
      // heights along the rest: a point every 20 m or so
      const samp = [], at = [];
      foot.forEach((sg, si) => {
        for (let p = 1; p < sg.pts.length; p++) {
          const a = { lat: sg.pts[p - 1][0], lng: sg.pts[p - 1][1] }, b = { lat: sg.pts[p][0], lng: sg.pts[p][1] }, dd = distM(a, b), nS = Math.max(1, Math.ceil(dd / 20));
          for (let s2 = p === 1 ? 0 : 1; s2 <= nS; s2++) { samp.push({ lat: a.lat + (b.lat - a.lat) * s2 / nS, lng: a.lng + (b.lng - a.lng) * s2 / nS }); at.push(si); }
        }
      });
      const zs = samp.length ? await ptHeights(samp) : [];
      foot.forEach((sg, si) => {
        let t = 0, prev = null, pz = null;
        samp.forEach((p, i) => {
          if (at[i] !== si) return;
          const z = zs[i];
          if (prev) { const dd = distM(prev, p); t += naismith(dd, z != null && pz != null ? z - pz : 0); }
          prev = p; if (z != null) pz = z;
        });
        if (t > 0 || sg.d < 1) sg.t = t * routePace * (sg.m === 'air' ? OFF_TERRAIN : 1);
      });
      legs.forEach(l => { l.d = 0; l.t = 0; l.by = {}; l.segs.forEach(sg => { l.d += sg.d; l.t += sg.t; l.by[sg.m] = (l.by[sg.m] || 0) + sg.d; }); });
      return legs;
    }
    // A straight line goes neither across water nor through built-up areas or farmland (walk the streets and roads).
    // (a few metres of built-up colour are allowed: the edge of the road or yard the line starts from)
    const dry = async (a, b, step) => { const w = await wetM(a, b, step); return w.wet <= 20 && w.built <= Math.max(10, (step || 5) * 1.5); };
    // A walk takes the same way there and back: both directions are worked out and the quicker one is used
    // for both (the services can pick different ways each direction – where the path is joined, a straight
    // bit, which side of a loop). Kept, so the way back comes from memory.
    const walkMemo = new Map();
    function walk(a, b) {
      const k = p => `${(+p.lat).toFixed(6)},${(+p.lng).toFixed(6)}`, ka = k(a), kb = k(b), key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      let job = walkMemo.get(key);
      if (!job) {
        const lo = ka < kb ? a : b, hi = ka < kb ? b : a;
        job = Promise.all([walk1(lo, hi), walk1(hi, lo)]).then(([f, r]) => {
          const tf = f.segs.reduce((x, sg) => x + sg.t, 0), tr = r.segs.reduce((x, sg) => x + sg.t, 0);
          if (Math.abs(tf - tr) > 5) routeDebug.push({ walkBothWays: [Math.round(tf), Math.round(tr)] });
          return tr < tf - 1 ? { segs: reversed(r.segs), end: hi } : f;          // lo → hi
        });
        job.catch(() => walkMemo.delete(key));
        walkMemo.set(key, job);
      }
      return job.then(w => (k(a) === (ka < kb ? ka : kb) ? { segs: w.segs, end: b } : { segs: reversed(w.segs), end: b }));
    }
    async function walk1(a, b) {
      const r = await along('foot', a, b), viaPath = r.segs.reduce((m, sg) => m + sg.d, 0), dd = distM(a, b);
      // Through the terrain, when that is quicker than the way along roads and paths – decided by the real way
      // through it (round the steep bits) and its time by the slope, against the path way at the same pace
      // (on the level; off the path there twice as long).
      if (dd > 40 && dd <= acrossMax) {
        const tw = await terrainWay(a, b);
        if (tw) {
          const tPath = await segsNaismith(r.segs) * routePace, tT = tw.t * routePace;    // the path way with its ups and downs too
          routeDebug.push({ terrainVsPath: [Math.round(tT), Math.round(tPath)] });
          if (tT < tPath) return { segs: [{ m: 'air', pts: tw.pts, d: tw.d, t: tT, terrain: true }], end: b };
        }
      }
      if (acrossOk(dd, viaPath) && await dry(a, b)) return { segs: [{ m: 'air', pts: [[a.lat, a.lng], [b.lat, b.lng]], d: dd, t: dd / ACROSS }], end: b };
      // The "path" way may itself be mostly straight across: the nearest path can be far from both ends, so
      // the way goes far round to walk a few metres on it. Then the straight line is taken when it is quicker.
      const offPath = r.segs.reduce((m, sg) => m + (sg.m === 'air' ? sg.d : 0), 0), tPath = r.segs.reduce((x, sg) => x + sg.t, 0);
      if (dd > 2 && offPath >= Math.min(dd * 0.5, acrossMax) && dd / ACROSS < tPath && await dry(a, b)) return { segs: [{ m: 'air', pts: [[a.lat, a.lng], [b.lat, b.lng]], d: dd, t: dd / ACROSS }], end: b };
      return await cutCorners(a, b, await dryEnds(a, b, r));
    }
    // The bit straight across to the nearest path (and from the last one) may cross a lake – the path nearest
    // is on the other side. Then the nearest path that can be reached on dry land is used instead.
    async function dryEnds(a, b, r) {
      if (waterOff || !r.segs.length) return r;
      const f = r.segs[0], l = r.segs[r.segs.length - 1], P = q => ({ lat: q[0], lng: q[1] });
      const wetA = f.m === 'air' && r.segs.length > 1 && !(await dry(a, P(f.pts[1])));
      const wetB = l.m === 'air' && r.segs.length > 1 && !(await dry(P(l.pts[0]), b));
      if (!wetA && !wetB) return r;
      const alt = async (p, cur) => {
        let j; try { j = await osrm('foot', 'nearest', [p], 'number=25'); } catch (e) { return null; }
        for (const w of j.waypoints || []) {
          const q = wpt(w);
          if (distM(q, cur) < 15 || distM(q, p) > Math.max(acrossMax, 2000)) continue;
          if (await dry(p, q)) return q;
        }
        return null;
      };
      const A2 = wetA ? await alt(a, P(f.pts[1])) : null, B2 = wetB ? await alt(b, P(l.pts[0])) : null;
      routeDebug.push({ dryEnds: [wetA ? !!A2 : null, wetB ? !!B2 : null] });
      if (!A2 && !B2) return r;
      const r2 = await along('foot', A2 || a, B2 || b), segs = [];
      const air = (p, q) => { const x = distM(p, q); if (x > 2) segs.push({ m: 'air', pts: [[p.lat, p.lng], [q.lat, q.lng]], d: x, t: x / ACROSS }); };
      if (A2) air(a, A2);
      segs.push(...r2.segs);
      if (B2) air(B2, b);
      return { segs, end: b };
    }
    // The way to the path goes to its nearest point – even when the path then goes on the way you came from,
    // or comes nearer to where you are going further on. So the point where you join the path (and where
    // you leave it) is chosen by time: straight across to it, and along the path from there.
    async function cutCorners(a, b, r) {
      const k = r.segs.findIndex(sg => sg.m === 'foot');
      if (k < 0 || r.segs.some((sg, i) => i !== k && sg.m !== 'air')) return r;
      const P = r.segs[k].pts.map(q => ({ lat: q[0], lng: q[1] })), n = P.length;
      if (n < 2) return r;
      const cum = [0];
      for (let i = 1; i < n; i++) cum.push(cum[i - 1] + distM(P[i - 1], P[i]));
      const D = cum[n - 1], v = D > 0 ? r.segs[k].t / D : 1 / 1.39;       // seconds per metre on the path
      const a0 = distM(a, P[0]), b0 = distM(P[n - 1], b);
      let i0 = 0, best = a0 / ACROSS;
      for (let i = 1; i < n; i++) { const x = distM(a, P[i]); if (x > Math.max(a0, acrossMax)) continue; const c = x / ACROSS - cum[i] * v; if (c < best - 1 && await dry(a, P[i])) { best = c; i0 = i; } }
      let j0 = n - 1; best = b0 / ACROSS;
      for (let j = n - 2; j > i0; j--) { const x = distM(P[j], b); if (x > Math.max(b0, acrossMax)) continue; const c = x / ACROSS - (D - cum[j]) * v; if (c < best - 1 && await dry(P[j], b)) { best = c; j0 = j; } }
      if (i0 === 0 && j0 === n - 1) return r;
      routeDebug.push({ cutCorners: [Math.round(cum[i0]), Math.round(D - cum[j0])] });
      const segs = [], air = (p, q) => { const x = distM(p, q); if (x > 2) segs.push({ m: 'air', pts: [[p.lat, p.lng], [q.lat, q.lng]], d: x, t: x / ACROSS }); };
      air(a, P[i0]);
      const d = cum[j0] - cum[i0];
      if (j0 > i0 && d > 0) segs.push({ m: 'foot', pts: r.segs[k].pts.slice(i0, j0 + 1), d, t: d * v });
      air(P[j0], b);
      return { segs, end: b };
    }
    // The drives are worked out one after the other (each starts where the last one parked); the walks
    // to and from the car are asked for alongside. The walk back to the car is the walk in, reversed.
    const reversed = segs => segs.slice().reverse().map(sg => Object.assign({}, sg, { pts: sg.pts.slice().reverse() }));
    // Move the car for the next geocache, or walk on from the last one? Decided by time, with the real walks:
    // walking straight on, against walking back to the car, driving and walking in from the new spot. The
    // walks are asked once – later they come from memory.
    const segT = segs => segs.reduce((x, sg) => x + sg.t, 0);
    async function keepCar(A, B, carAt, drv, isCache) {
      // Sooner or later you go back to the car / bike, so the walk back from B counts too: left where it is,
      // that is the walk from B to it; moved, it is the walk in, reversed.
      const [kw, bw, iw, rw] = await Promise.all([walk(A, B), distM(A, carAt) > 25 ? walk(A, carAt) : null,
        isCache && distM(drv.end, B) > 30 ? walk(drv.end, B) : null, distM(B, carAt) > 25 ? walk(B, carAt) : null]);
      const tKeep = segT(kw.segs) + (rw ? segT(rw.segs) : 0);
      const tBack = bw ? segT(bw.segs) : 0;
      const tIn = iw ? segT(iw.segs) : distM(drv.end, B) / OFF_PATH;
      const tDrive = drv.segs.reduce((x, sg) => x + (sg.m === 'air' ? 0 : sg.t), 0);
      const move = tBack + tDrive + 2 * tIn + 60;          // a minute to park and get going
      routeDebug.push({ keepCar: tKeep <= move, walkOn: Math.round(tKeep), moveCar: Math.round(move) });
      return tKeep <= move;
    }
    // Car with the bike on it: drive as far as the car may go, take the bike off and cycle on as far as a bike
    // may go, walk the rest; then back – walk to the bike, cycle to the car – and on. When the car need not be
    // moved for the next one, you go on from where the bike is (or walk, when it is close).
    const vehSegs = r => { const sg = r.segs.slice(); if (sg.length && sg[sg.length - 1].m === 'air') sg.pop(); return sg; };
    async function calcLegsCarBike(stops, progress) {
      const out = [];
      let carAt = wpt((await osrm('car', 'nearest', [ll2(stops[0])], 'number=1')).waypoints[0]), bikeAt = null;   // bikeAt null: on the car
      let trail = [];          // the bike rides since the bike left the car – the way back, reversed
      // From the bike back to the car: by bike all the way – the way it came, if no other way gets there.
      const bikeBack = async from => {
        const r = await bikeAlong(from, carAt, trail);
        const segs = vehSegs(r);
        if (distM(r.end, carAt) > 30) {
          if (trail.length) { segs.length = 0; segs.push(...reversed(trail)); }
          else segs.push(...(await walk(r.end, carAt)).segs);
        }
        trail = [];
        return segs;
      };
      for (let i = 1; i < stops.length; i++) {
        if (progress) progress(i, stops.length - 1);
        const A = ll2(stops[i - 1]), B = ll2(stops[i]), last = i === stops.length - 1, isCache = stops[i].kind === 'cache';
        const segs = [];
        let park = null, bpark = null, at = A;
        const drv = await along('car', carAt, B);
        const moveCar = last ? distM(drv.end, carAt) >= 25 : distM(drv.end, carAt) >= 25 && !(await keepCar(A, B, carAt, drv, isCache));
        if (moveCar) {
          // back to the car – by way of the bike if it is out
          if (bikeAt) { segs.push(...(await walk(at, bikeAt)).segs); segs.push(...(await bikeBack(bikeAt))); bikeAt = null; }
          else if (distM(at, carAt) > 25) segs.push(...(await walk(at, carAt)).segs);
          segs.push(...vehSegs(drv));
          carAt = drv.end; park = [carAt.lat, carAt.lng]; at = carAt;
        } else if (distM(A, B) > 400 || bikeAt) {
          // the car stays: fetch the bike (from the car, or where it was left)
          const bk = bikeAt || carAt;
          if (distM(at, bk) > 25) segs.push(...(await walk(at, bk)).segs);
          at = bk; bikeAt = null;
          // the end of the route: the bike goes back on the car
          if (last && distM(at, carAt) > 25) { segs.push(...(await bikeBack(at))); at = carAt; }
        }
        // on by bike from here, as far as a bike may go – if that is a real stretch
        if (isCache && distM(at, B) > 150 && (moveCar || at !== A)) {
          const ride = await bikeAlong(at, B, trail.length ? trail : null);
          if (distM(ride.end, at) > 100) { const rs = vehSegs(ride); segs.push(...rs); trail.push(...rs.filter(sg => sg.m === 'bike')); at = ride.end; bikeAt = at; bpark = [at.lat, at.lng]; }
          else if (!moveCar && at !== A && !bikeAt) bikeAt = at;      // left where it was fetched
        } else if (!moveCar && at !== A && at !== carAt) bikeAt = at;
        // and the rest on foot
        if (isCache || !moveCar) segs.push(...(await walk(at, B)).segs);
        else if (distM(at, B) > 2) segs.push({ m: 'air', pts: [[at.lat, at.lng], [B.lat, B.lng]], d: distM(at, B), t: distM(at, B) / OFF_PATH });
        if (!segs.length) segs.push({ m: 'air', pts: [[A.lat, A.lng], [B.lat, B.lng]], d: distM(A, B), t: distM(A, B) / OFF_PATH });
        const leg = { segs, d: 0, t: 0, by: {}, park, bpark };
        segs.forEach(sg => { leg.d += sg.d; leg.t += sg.t; leg.by[sg.m] = (leg.by[sg.m] || 0) + sg.d; });
        out.push(leg);
      }
      return out;
    }
    async function calcLegs(stops, mode, progress) {
      walkMemo.clear();                                    // the settings (how far straight across, water) may have changed
      terrainFailed = false;
      if (mode === 'carbike') {
        const keep0 = routeDebug.filter(x => x.orderMs != null).slice(-1);
        routeDebug.length = 0; routeDebug.push(...keep0);
        calcLegs.unchecked = false; valhallaFail = 0;
        const t0 = Date.now(), r = await calcLegsCarBike(stops, progress);
        routeDebug.push({ drivesMs: Date.now() - t0, walksAfterMs: 0 });
        return r;
      }
      const jobs = [];
      let carAt = null, lastIn = null, lastRide = null;   // lastRide: the bike rides of the last leg (bike mode)        // lastIn: { from: park, to: cache, job } of the leg before
      const keep = routeDebug.filter(x => x.orderMs != null).slice(-1);
      routeDebug.length = 0; routeDebug.push(...keep);
      calcLegs.unchecked = false; valhallaFail = 0;
      if (mode !== 'foot') carAt = wpt((await osrm(mode, 'nearest', [ll2(stops[0])], 'number=1')).waypoints[0]);
      const t0legs = Date.now();
      for (let i = 1; i < stops.length; i++) {
        if (progress) progress(i, stops.length - 1);
        const A = ll2(stops[i - 1]), B = ll2(stops[i]);
        let drv = null;
        if (mode !== 'foot') {
          drv = mode === 'bike' ? await bikeAlong(carAt, B, lastRide) : await along(mode, carAt, B);
          // Parked at the same spot for the next one too: no point in moving the car – just walk on.
          // (within 300 m: walk rather than move it – but at the end of the route the car comes along, all the way)
          const last = i === stops.length - 1;
          if (distM(drv.end, carAt) < 25) drv = null;
          else if (!last && await keepCar(A, B, carAt, drv, stops[i].kind === 'cache')) {
            jobs.push(walk(A, B).then(r => ({ segs: r.segs, park: null }))); lastIn = null; continue;
          }
        }
        if (!drv) { jobs.push(walk(A, B).then(r => ({ segs: r.segs, park: null }))); lastIn = null; continue; }
        const from = carAt, park = drv.end;
        let back = null;
        if (distM(A, from) > 25) back = lastIn && distM(lastIn.from, from) < 1 && distM(lastIn.to, A) < 1 ? lastIn.job.then(r => ({ segs: reversed(r.segs) })) : walk(A, from);
        if (drv.segs.length && drv.segs[drv.segs.length - 1].m === 'air') drv.segs.pop();
        if (mode === 'bike') lastRide = drv.segs.filter(sg => sg.m === 'bike');
        let inn = null;
        if ((stops[i].kind === 'cache' || drv.stopped) && distM(park, B) > 30) inn = walk(park, B);
        lastIn = inn ? { from: park, to: B, job: inn } : null;
        const drvSegs = drv.segs;
        jobs.push(Promise.all([back, inn]).then(([bk, inw]) => {
          const segs = [];
          if (bk) segs.push(...bk.segs);
          segs.push(...drvSegs);
          if (inw) segs.push(...inw.segs);
          else if (distM(park, B) > 2) segs.push({ m: 'air', pts: [[park.lat, park.lng], [B.lat, B.lng]], d: distM(park, B), t: distM(park, B) / OFF_PATH });
          return { segs, park: [park.lat, park.lng] };
        }));
        carAt = park;
      }
      const tj = Date.now();
      const done = await Promise.all(jobs);
      routeDebug.push({ drivesMs: tj - t0legs, walksAfterMs: Date.now() - tj });
      return done.map((r, i) => {
        const segs = r.segs.length ? r.segs : [{ m: 'air', pts: [[+stops[i].lat, +stops[i].lng], [+stops[i + 1].lat, +stops[i + 1].lng]], d: 0, t: 0 }];   // the same spot
        const leg = { segs, d: 0, t: 0, by: {}, park: r.park };
        segs.forEach(sg => { leg.d += sg.d; leg.t += sg.t; leg.by[sg.m] = (leg.by[sg.m] || 0) + sg.d; });
        return leg;
      });
    }
    // Travel times between all stops, the same way the legs are worked out (an estimate: the walks to and
    // from the road are counted at the road's distance from each stop).
    async function costMatrix(stops, mode) {
      const pts = stops.map(ll2), n = pts.length;
      const [foot, drv] = await Promise.all([osrm('foot', 'table', pts, 'annotations=duration'), mode === 'foot' ? null : osrm(mode === 'carbike' ? 'car' : mode, 'table', pts, 'annotations=duration')]);   // (distances in a table are slow to work out – not asked)
      const snap = drv ? drv.sources.map(s => s.distance || 0) : [], at = drv ? drv.sources.map(wpt) : [];
      // the walking times leave out the bits off the path at both ends (to and from the nearest path) – add them
      const fsnap = (foot.sources || []).map(s => s.distance || 0);
      // which straight lines would cross water (looked at only where a straight line could be chosen)
      const wetPair = new Set(), chk = [];
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (distM(pts[i], pts[j]) <= Math.max(acrossMax, 3000)) chk.push([i, j]);
      await Promise.all(chk.map(async ([i, j]) => { if (!(await dry(pts[i], pts[j], 20))) { wetPair.add(i * n + j); wetPair.add(j * n + i); } }));
      const c = [];
      for (let i = 0; i < n; i++) {
        c.push([]);
        for (let j = 0; j < n; j++) {
          if (i === j) { c[i].push(0); continue; }
          const fw0 = foot.durations[i][j], dij = distM(pts[i], pts[j]);
          const fw = fw0 == null ? null : fw0 + ((fsnap[i] || 0) + (fsnap[j] || 0)) / OFF_PATH;
          const walk = !wetPair.has(i * n + j) && (fw == null || dij / ACROSS < fw && (dij <= acrossMax || (fsnap[i] || 0) + (fsnap[j] || 0) >= dij * 0.5)) ? dij / ACROSS : fw;   // as walk() decides
          let v = walk;
          // by car / bike: walk back to it from i, drive, walk on to j – unless both are reached from the same spot
          if (drv) { const dv = drv.durations[i][j]; if (dv != null && distM(at[i], at[j]) >= 300) v = Math.min(v, dv + (snap[i] + snap[j]) * 1.4 / 1.2); }
          c[i].push(v == null ? 1e7 : v);
        }
      }
      return c;
    }
    // The best order: the first stop stays first; the last stays last on a round trip or when it is not a
    // geocache (home, a pin, a place). Exact for up to 11 stops in between, otherwise a good approximation.
    function bestOrder(c, n, endFixed) {
      const end = endFixed ? n - 1 : null;
      const mid = []; for (let i = 1; i < n; i++) if (i !== end) mid.push(i);
      const cost = o => { let s = 0; for (let k = 1; k < o.length; k++) s += c[o[k - 1]][o[k]]; return s; };
      const close = o => (routeLoop ? o.concat([0]) : o);
      const total = o => cost(close(o));
      if (mid.length <= 11) {
        const m = mid.length, F = 1 << m, dp = new Float64Array(F * m).fill(Infinity), par = new Int16Array(F * m).fill(-1);
        for (let j = 0; j < m; j++) dp[(1 << j) * m + j] = c[0][mid[j]];
        for (let s = 1; s < F; s++) for (let j = 0; j < m; j++) {
          const v = dp[s * m + j];
          if (!(s & (1 << j)) || v === Infinity) continue;
          for (let k = 0; k < m; k++) if (!(s & (1 << k))) { const t = s | (1 << k), w = v + c[mid[j]][mid[k]]; if (w < dp[t * m + k]) { dp[t * m + k] = w; par[t * m + k] = j; } }
        }
        let bj = -1, bv = Infinity;
        const tail = j => (end != null ? c[mid[j]][end] : routeLoop ? c[mid[j]][0] : 0);
        for (let j = 0; j < m; j++) { const v = dp[(F - 1) * m + j] + tail(j); if (v < bv) { bv = v; bj = j; } }
        const seq = []; let s = F - 1, j = bj;
        while (j >= 0) { seq.unshift(mid[j]); const p = par[s * m + j]; s &= ~(1 << j); j = p; }
        const o = [0].concat(seq); if (end != null) o.push(end);
        return o;
      }
      // nearest neighbour, then 2-opt and moving single stops until nothing improves
      let o = [0]; const rest = mid.slice();
      while (rest.length) { const a = o[o.length - 1]; let bi = 0; rest.forEach((x, k) => { if (c[a][x] < c[a][rest[bi]]) bi = k; }); o.push(rest.splice(bi, 1)[0]); }
      if (end != null) o.push(end);
      const lo = 1, hi = o.length - (end != null ? 2 : 1);
      let best = total(o), better = true, guard = 0;
      while (better && guard++ < 200) {
        better = false;
        for (let a = lo; a < hi; a++) for (let b = a + 1; b <= hi; b++) {
          const t = o.slice(0, a).concat(o.slice(a, b + 1).reverse(), o.slice(b + 1)), v = total(t);
          if (v < best - 0.5) { o = t; best = v; better = true; }
        }
        for (let a = lo; a <= hi; a++) for (let b = lo; b <= hi; b++) {
          if (a === b) continue;
          const t = o.slice(); const x = t.splice(a, 1)[0]; t.splice(b, 0, x); const v = total(t);
          if (v < best - 0.5) { o = t; best = v; better = true; }
        }
      }
      return o;
    }
    const fmtDur = s => { const m = Math.round(s / 60); if (!m) return s > 0 ? '< 1 min' : '0 min'; return m < 60 ? `${m} min` : `${Math.floor(m / 60)} t ${String(m % 60).padStart(2, '0')} min`.replace(' t ', LANG === 'no' ? ' t ' : ' h '); };
    // The legs of the accepted route as polylines ([lat, lng] points), for the elevation profile and the GPX.
    const calcLegLines = () => routeCalc.legs.map(l => { const out = []; l.segs.forEach(s => s.pts.forEach(p => { const q = out[out.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p); })); return out; });
    const CALC_STYLE = {
      car: { color: '#8250df', weight: 4, opacity: 0.85 },
      bike: { color: '#1a7f37', weight: 4, opacity: 0.85 },
      foot: { color: '#f5a000', weight: 4, opacity: 0.85 },
      air: { color: '#f5a000', weight: 4, opacity: 0.85, dashArray: '10 6', lineCap: 'butt' },
    };
    // A route's geocaches as a bookmark list on geocaching.com, through the site's own web API (as its "Add to
    // list" does): the list is made, then the caches put in, in the order of the route.
    async function saveRouteAsList(name) {
      const codes = [...new Set(route.filter(x => x.kind === 'cache' && /^GC[0-9A-Z]+$/i.test(x.code || '')).map(x => x.code.toUpperCase()))];
      if (!codes.length) throw new Error(T('There are no geocaches in the route.'));
      // the page's request token (a cache page has it), and the site's sign-in token as a fallback
      let vt = '';
      try {
        const h = await (await fetch('/geocache/' + codes[0], { credentials: 'same-origin' })).text();
        const m = h.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/) || h.match(/__RequestVerificationToken"\s+type="hidden"\s+value="([^"]+)"/);
        if (m) vt = m[1];
      } catch (e) { /* try without */ }
      const call = async (method, url, body) => {
        const base = { 'Content-Type': 'application/json', Accept: 'application/json' };
        let r = await fetch(url, { method, credentials: 'same-origin', headers: Object.assign({}, base, vt ? { 'X-Verification-Token': vt } : {}), body: JSON.stringify(body) });
        if (r.status === 401 || r.status === 403) {
          const auth = await siteToken();
          if (auth) r = await fetch(url, { method, credentials: 'same-origin', headers: Object.assign({}, base, { Authorization: auth }), body: JSON.stringify(body) });
        }
        if (!r.ok) {
          let msg = '';
          try { const t = await r.text(); const j = JSON.parse(t); msg = j.message || j.Message || j.error || ''; if (!msg) msg = t.slice(0, 160); } catch (e) { /* none */ }
          throw new Error('HTTP ' + r.status + (msg ? ' – ' + msg : ''));
        }
        const t = await r.text();
        try { return t ? JSON.parse(t) : {}; } catch (e) { return {}; }
      };
      const made = await call('POST', '/api/proxy/web/v1/lists', { name, description: T('A route of {n} geocaches, made in Geocaching Map – Custom Tile Layers.', { n: codes.length }), type: { code: 'bm' } });
      const ref = made && (made.referenceCode || made.ReferenceCode);
      if (!ref) throw new Error(T('the site did not answer with a list'));
      await call('PUT', '/api/proxy/web/v1/lists/' + encodeURIComponent(ref) + '/geocaches', codes.map(c => ({ referenceCode: c })));
      routeDebug.push({ savedList: ref, n: codes.length });
      return { ref, n: codes.length };
    }
    let routeDlg = null, routeRefresh = null, routeTitle = "";   // routeTitle: the name given to the list or printout
    const routeOpen = () => !!(routeDlg && routeDlg.isConnected);
    // The list follows the map while the route window is open.
    map.on('moveend', () => { if (routeOpen() && routeRefresh) routeRefresh(); });
    // A pin renamed on the map gets the new name in the route too (and in an open route window).
    // A stop whose own pin is gone (removed, or all drawings cleared) but with a pin now on the very same spot is
    // taken to be that pin: it gets the name, and the pin's key so later renames find it straight away.
    // Console: the pin stops of the route and the pins on the map (names, keys, spots) – to see why a name differs.
    window.gcctPinDebug = () => {
      const out = { stops: route.filter(r => r.kind === 'pin').map(r => ({ key: r.key, name: r.name, lat: r.lat, lng: r.lng })),
        pins: pinRecs.map(p => ({ key: 'p:' + p.id, name: p.name, lat: p.lat, lng: p.lng })),
        markers: pins.filter(m => tools.hasLayer(m)).map(m => ({ key: m.__pin ? 'p:' + m.__pin.id : null, name: m.__pin ? m.__pin.name : null, sameRec: m.__pin ? pinRecs.includes(m.__pin) : null })) };
      console.log(JSON.stringify(out, null, 1)); return out;
    };
    function pinRenamedInRoute(id, name, at) {
      let hit = false;
      const live = new Set(pinRecs.map(p => 'p:' + p.id));
      route.forEach(r => {
        const same = r.key === 'p:' + id || (at && r.kind === 'pin' && !live.has(r.key) && !route.some(q => q.key === 'p:' + id) && distM(L.latLng(r.lat, r.lng), L.latLng(at.lat, at.lng)) < 3);
        if (!same) return;
        if (r.key !== 'p:' + id) { r.key = 'p:' + id; hit = true; }
        if (r.name !== name) { r.name = name; hit = true; }
      });
      if (hit) { saveRoute(); drawRoute(); }
      if (routeOpen() && routeRefresh) routeRefresh();
    }
    function addStop(x) {
      if (!x || route.some(r => r.key === x.key)) return false;
      route.push({ key: x.key, kind: x.kind, code: x.code, name: x.name || '', lat: +(+x.lat).toFixed(6), lng: +(+x.lng).toFixed(6) });
      saveRoute(); drawRoute();
      if (routeOpen() && routeRefresh) routeRefresh();
      return true;
    }
    // What a click or right-click at this point would snap to, as a route stop (a pin or a geocache), or null.
    function stopAt(ll) {
      const pn = nearestPin(ll);
      if (pn && pn.m.__pin) return { key: 'p:' + pn.m.__pin.id, kind: 'pin', name: pn.m.__pin.name, lat: pn.m.__pin.lat, lng: pn.m.__pin.lng };
      const c = nearestCache(ll);
      if (c && c.code) { const i = CACHE_INFO.get(c.code) || {}; return { key: 'c:' + c.code, kind: 'cache', code: c.code, name: i.name || c.name || '', lat: c.ll.lat, lng: c.ll.lng }; }
      return null;
    }
    // A geocache or pin is added to the route from its right-click menu ("Add to route"), or from the list in the
    // route window – a click on the map is left to the site (its own popup).
    // --- Cache list (the old map only) ---------------------------------------------------------------
    // The geocaches on the map you see, nearest the middle first, kept up to date as the map moves and
    // as the site's cache search answers. Click one to zoom to it and open its cache page in a new tab.
    let clDlg = null, clRefresh = null;
    const clOpen = () => !!(clDlg && clDlg.isConnected);
    map.on('moveend', () => { if (clOpen() && clRefresh) clRefresh(); });
    // Hovering a geocache on the map highlights it in the list.
    // Found from the list's own caches (where the list puts them, and where the site draws a found solved
    // cache: its posted coordinates), so every line can light up – a few times a second, and once more
    // when the mouse stops.
    let lastHoverTest = null;
    // For the console: what the last mouse move over the map found for the cache list.
    window.gcctHoverTest = () => lastHoverTest ? Object.assign({}, lastHoverTest, { markHover: lastMarkHover }) : 'Open the cache list and point at a cache first.';
    let lastMarkHover = null;
    let clHover = null, clHoverAt = null, clHoverT = 0, clHoverLast = null, clHoverTimer = null;
    const clHoverNow = () => {
      clHoverTimer = null;
      if (!clOpen() || !clHover || !clHoverAt || !clHoverLast) return;
      clHoverT = Date.now();
      let code = null;
      try { code = clHoverAt(clHoverLast); } catch (err) { code = null; }
      if (!code) { try { const c = nearestCache(clHoverLast); code = c && c.code; } catch (err) { code = null; } }
      clHover(code);
    };
    map.on('mousemove', e => {
      if (!clOpen() || !clHover) return;
      clHoverLast = e.latlng;
      clearTimeout(clHoverTimer);
      if (Date.now() - clHoverT >= 100) clHoverNow();
      else clHoverTimer = setTimeout(clHoverNow, 110);
    });
    map.on('mouseout', () => { if (clOpen() && clHover) clHover(null); });
    window.__gcctClRefresh = () => { if (clOpen() && clRefresh) clRefresh(); };
    window.__gcctMarkHover = code => { if (code) lastMarkHover = code; if (clOpen() && clHover) { clearTimeout(clHoverTimer); clHoverT = Date.now(); clHover(code); } };
    (window.__gcctInfoHooks ||= []).push(() => { if (clOpen() && clRefresh) { clearTimeout(clRefresh.t); clRefresh.t = setTimeout(() => clOpen() && clRefresh(), 400); } });
    function openCacheList() {
      if (clOpen()) { api.closeDialog(); return; }           // the button opens and closes it
      const d = api.openDialog(T('Geocaches on the map'), `
        <input class="gcct-q rt-q" placeholder="${esc(T('Filter by code or name …'))}">
        <p class="hint cl-sum"></p>
        <div class="rt-list cl-list"></div>`, { cls: 'gcct-route gcct-cachelist', small: true });
      const q = d.querySelector('.rt-q'), list = d.querySelector('.cl-list'), sum = d.querySelector('.cl-sum');
      let picked = null, items = [], backView = null, clSearchT = null;
      const typeIcon = c => {
        const t = c.type != null ? c.type : (CACHE_INFO.get(c.code) || {}).type;
        return t != null && t !== -1 ? `<img class="rt-ic" src="/images/wpttypes/${encodeURIComponent(t)}.gif" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'rt-ic rt-ic-dot'}))">`
          : '<span class="rt-ic rt-ic-dot"></span>';
      };
      const tags = c => [c.solved ? `<em class="tag tag-solved">${esc(T('Solved'))}</em>` : '', c.found ? `<em class="tag tag-found">${esc(T('Found'))}</em>` : '',
        window.__gcctLikelyOwn && window.__gcctLikelyOwn(c.code) ? `<em class="tag tag-owned">${esc(T('Owned'))}</em>` : ''].join('');
      function draw() {
        const text = q.value.trim().toLowerCase(), ctr = map.getCenter();
        let bb = null;
        // A little beyond the edges (the size of an icon), so a cache whose icon is only partly in view counts too.
        try { const sz = map.getSize(); bb = map.getBounds().pad(Math.max(20 / Math.max(1, sz.x), 20 / Math.max(1, sz.y))); } catch (e) { try { bb = map.getBounds(); } catch (e2) { bb = null; } }
        // On the map = its solved spot, its posted coordinates or the site's icon is in view (a solved
        // cache's icon may sit at the posted coordinates while the solved spot is elsewhere).
        const spots = x => { const i = CACHE_INFO.get(x.code) || {}, kp = knownPos.get(x.code);
          return [L.latLng(x.lat, x.lng), i.posted && L.latLng(i.posted.lat, i.posted.lng), kp && L.latLng(kp.lat, kp.lng)].filter(Boolean); };
        let c = routeCandidates().filter(x => x.kind === 'cache' && (!bb || spots(x).some(q => bb.contains(q))));
        // All geocaches hidden with the toolbar button: none in the list either.
        const allHidden = !!(cacheHider && cacheHider.on());
        if (allHidden) c = [];
        // Only what the site's sidebar filters let through (cache types, My Finds, My Hides, My DNFs).
        if (window.__gcctFilteredOut) c = c.filter(x => { try { return !window.__gcctFilteredOut(x.code); } catch (e) { return true; } });
        const inView = c.length;
        if (text) c = c.filter(x => (x.code || '').toLowerCase().includes(text) || (x.name || '').toLowerCase().includes(text));
        c.forEach(x => { x.d = distM(ctr, L.latLng(x.lat, x.lng)); const i = CACHE_INFO.get(x.code) || {}; x.fav = i.fav; x.dt = x.dt || (i.diff != null && i.terr != null ? `${i.diff}/${i.terr}` : ''); });
        c.sort((a, b) => a.d - b.d);
        items = c.slice(0, 300);
        // Name, D/T, favourites and tags come from the site's cache search, which the map itself only asks
        // from zoom 15: with the list open, ask it for the view whenever listed caches are missing from it.
        if (items.some(x => !inSearch.has(x.code))) {
          clearTimeout(clSearchT);
          clSearchT = setTimeout(() => { try { if (clOpen()) searchArea(map.getBounds()); } catch (e) { /* ignore */ } }, 350);
        }
        sum.textContent = text ? T('{n} of {m} geocaches on the map', { n: c.length, m: inView }) : T('{n} geocaches on the map, nearest the middle first', { n: inView });
        list.innerHTML = items.map((x, i) => `<div class="rt-row cl-row${picked === x.code ? ' on' : ''}${hovered === x.code ? ' hov' : ''}" data-i="${i}" data-code="${esc(x.code)}" title="${esc(T('Zoom to it on the map'))}">
            <span class="rt-t">${typeIcon(x)}<b>${esc(x.code)}</b>${x.name ? ' · ' + esc(x.name) : ''} ${tags(x)}</span>
            <span class="rt-m">${x.dt ? esc(x.dt) + ' · ' : ''}${x.fav ? '♥ ' + esc(x.fav) + ' · ' : ''}${fmtDist(x.d)}</span>
            <button class="cl-open" title="${esc(T('Open the cache page in a new tab'))}" aria-label="${esc(T('Open the cache page in a new tab'))}">${icon('external', 15)}</button></div>`).join('')
          || `<div class="gm">${esc(allHidden ? T('The geocaches are hidden – click the eye button in the toolbar to show them again.') : map.getZoom() < 12 ? T('Zoom in to see the geocaches here.') : T('No geocaches here yet.'))}</div>`;
        list.querySelectorAll('.rt-row').forEach(el => el.onclick = () => {
          const x = items[+el.dataset.i];
          if (!x) return;
          // The same cache again: let go of it and go back to the view from before you picked one.
          if (picked === x.code) {
            picked = null;
            list.querySelectorAll('.rt-row.on').forEach(r => r.classList.remove('on'));
            clLayer.clearLayers();
            if (backView) { const v = backView; backView = null; map.setView(v.c, v.z); }
            return;
          }
          if (!picked) backView = { c: map.getCenter(), z: map.getZoom() };   // the view to come back to
          picked = x.code;
          list.querySelectorAll('.rt-row.on').forEach(r => r.classList.remove('on'));
          el.classList.add('on');
          // All the way in, and the cache ringed on the map like its row in the list.
          let z = 18;
          try { const mz = map.getMaxZoom(); z = isFinite(mz) && mz > 0 ? mz : 18; } catch (e) { z = 18; }
          const ll = L.latLng(x.lat, x.lng);
          try { showInFree(ll, z, d); } catch (e) { map.setView(ll, z); }
          clMark(ll, x.code);
        });
        list.querySelectorAll('.cl-open').forEach(b => b.onclick = e => {
          e.stopPropagation();
          const x = items[+b.closest('.rt-row').dataset.i];
          if (x) window.open('https://www.geocaching.com/geocache/' + encodeURIComponent(x.code), '_blank', 'noopener');
        });
      }
      // The ring on the map at the cache you picked; gone when the list closes.
      const clLayer = L.layerGroup().addTo(map);
      clLayer.__gcct = true;
      const clMark = (ll, code) => {
        clLayer.clearLayers();
        // A solved cache you have found: the site's icon has gone back to the posted coordinates, so show
        // our mark at the solved spot (as with the marks button) – whether or not the marks are on.
        const i = CACHE_INFO.get(code) || {};
        if (code && i.solved && i.corrected && i.found === true) {
          try { const m = solvedMark(ll, code); m.__gcct = true; clLayer.addLayer(m); } catch (e) { /* no mark */ }
        }
        // A soft glow: warm yellow at the cache fading out to nothing, multiplied onto the map so the icon shows through.
        const glow = L.marker(ll, { pane: 'overlayPane', interactive: false, keyboard: false,
          icon: L.divIcon({ className: 'gcct-glow', html: '<span></span>', iconSize: [84, 84], iconAnchor: [42, 42] }) });
        glow.__gcct = true;
        clLayer.addLayer(glow);
      };
      d._onClose = () => { try { map.removeLayer(clLayer); } catch (e) { /* gone */ } };
      // The list's cache nearest the mouse, within the size of an icon.
      clHoverAt = ll => {
        const at = map.latLngToContainerPoint(ll);
        let best = null, bd = 16;
        lastHoverTest = { at: [Math.round(at.x), Math.round(at.y)], items: items.length, zoom: map.getZoom() };
        items.forEach(x => {
          const i = CACHE_INFO.get(x.code) || {};
          // Where the list has it, its posted coordinates, and where the site's map draws its icon.
          const kp = knownPos.get(x.code);
          [L.latLng(x.lat, x.lng), i.posted && L.latLng(i.posted.lat, i.posted.lng), i.corrected && L.latLng(i.corrected.lat, i.corrected.lng), kp && L.latLng(kp.lat, kp.lng)].filter(Boolean).forEach(q => {
            const p = map.latLngToContainerPoint(q), dd = Math.hypot(p.x - at.x, p.y - at.y);
            if (dd < bd) { bd = dd; best = x.code; }
          });
        });
        if (lastHoverTest) {
          lastHoverTest.found = best;
          // The three list caches nearest the mouse (code, pixels away) – to see why one doesn't light up.
          lastHoverTest.nearest = items.map(x => { const i = CACHE_INFO.get(x.code) || {}, kp = knownPos.get(x.code);
            const ds = [L.latLng(x.lat, x.lng), i.posted && L.latLng(i.posted.lat, i.posted.lng), kp && L.latLng(kp.lat, kp.lng)].filter(Boolean)
              .map(q => { const p = map.latLngToContainerPoint(q); return Math.round(Math.hypot(p.x - at.x, p.y - at.y)); });
            return [x.code, Math.min(...ds), { solved: !!i.solved, found: i.found === true, posted: !!i.posted, icon: !!kp }]; })
            .sort((a, b) => a[1] - b[1]).slice(0, 3);
        }
        return best;
      };
      let hovered = null;
      clHover = code => {
        if (code === hovered) return;
        hovered = code || null;
        list.querySelectorAll('.rt-row.hov').forEach(r => r.classList.remove('hov'));
        if (!hovered) return;
        const el = list.querySelector(`.rt-row[data-code="${CSS.escape(hovered)}"]`);
        if (el) { el.classList.add('hov'); el.scrollIntoView({ block: 'nearest' }); }
      };
      clDlg = d; clRefresh = draw;
      q.oninput = draw;
      q.addEventListener('keydown', e => e.stopPropagation());
      draw();
      if (api.placeSide) api.placeSide(d); else if (api.fillHeight) api.fillHeight(d);
    }
    // --- Printing ---------------------------------------------------------------------------------
    // A copy of what the map shows (the tiles, the site's caches, the script's labels and drawings), for a page
    // of its own. o.box(cp, rect) gives the part to take (default: all of it); o.all also takes the lines and
    // markers the script has drawn (the route print draws the route itself); o.minMs: wait at least so long.
    async function snapMap(o = {}) {
      const root = map.getContainer();
      // Wait for the tiles, and long enough for the cache labels (hearts, D/T) to be drawn for the new view.
      const t0 = Date.now();
      let nCache = -1;
      for (let k = 0; k < (o.tries ? 14 : 64); k++) {  // up to ~9.5 s (2 s when looking again)
        await new Promise(r => setTimeout(r, 150));
        const ims = [...root.querySelectorAll('img.leaflet-tile')], nc = root.querySelectorAll('img[src*="map.png"]').length + (window.__gcctPrintLabels ? window.__gcctPrintLabels(k % 6 === 5).length : 0);
        if (Date.now() - t0 > (o.minMs || 0) && ims.every(im => im.complete) && nc === nCache) break;
        nCache = nc;
      }
      const rr = root.getBoundingClientRect(), cp = ll => map.latLngToContainerPoint(ll);
      const [x0, y0, x1, y1] = o.box ? o.box(cp, rr) : [0, 0, rr.width, rr.height];
      const W = Math.max(50, Math.round(x1 - x0)), H = Math.max(50, Math.round(y1 - y0)), px = v => v.toFixed(1) + 'px';
      // What is drawn where: [stacking key, html]. The key is the z-index of every layer above it, so the
      // copy stacks as the map does (the site's cache tiles are raised above our base map by z-index).
      const below = [], above = [];
      const zKey = el => { const k = []; for (let e = el; e && e !== root; e = e.parentElement) { const z = parseInt(getComputedStyle(e).zIndex, 10); k.unshift(isFinite(z) ? z : 0); } return k; };
      const cmp = (a, b) => { for (let i = 0; i < Math.max(a[0].length, b[0].length); i++) { const d = (a[0][i] || 0) - (b[0][i] || 0); if (d) return d; }
        if (a[3] && b[3] && a[3] !== b[3]) return a[3].compareDocumentPosition(b[3]) & 4 ? -1 : 1;   // same z-index: the order in the page, as on the map
        return a[2] - b[2]; };
      const opOf = el => { let op = 1; for (let e = el; e && e !== root; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return 0; op *= +cs.opacity; } return op; };
      const inBox = r => { const x = r.left - rr.left, y = r.top - rr.top; return !(x + r.width < x0 - 40 || x > x1 + 40 || y + r.height < y0 - 40 || y > y1 + 40); };
      // The route print draws the route itself; the map print takes the route as it is drawn on the map.
      const skip = el => el.closest('.gcct-dlg, .gcct-dock, .leaflet-popup-pane, .leaflet-control-container, .gcct-glow, .gcct-popup, .gcct-favlbl, .gcct-dtlbl, .gcct-ftflbl' + (o.all ? '' : ', .gcct-rtnum, .gcct-park'));
      let seq = 0;
      const why = { tiles: 0, skipped: 0, outside: 0, faint: 0, notLoaded: 0, cacheTiles: 0 };   // shown on the page when no background came along
      root.querySelectorAll('img.leaflet-tile, img.leaflet-marker-icon, canvas').forEach(im => {
        const tile = im.tagName === 'IMG' && im.classList.contains('leaflet-tile');
        if (tile) why.tiles++;
        if (skip(im)) { if (tile) why.skipped++; return; }
        const r = im.getBoundingClientRect();
        if (!r.width || !inBox(r)) { if (tile) why.outside++; return; }
        // A loaded tile counts as fully shown even while it is still fading in: Leaflet fades new tiles in step
        // with the screen, and that stops while this tab is in the background (the print tab is in front).
        const fading = tile && im.complete && im.naturalWidth && im.classList.contains('leaflet-tile-loaded') && getComputedStyle(im).visibility !== 'hidden' && getComputedStyle(im).display !== 'none';
        const op = fading ? opOf(im.parentElement) : opOf(im); if (op < 0.03) { if (tile) why.faint++; return; }
        if (tile && (!im.complete || !im.naturalWidth || !im.classList.contains('leaflet-tile-loaded'))) why.notLoaded++;
        if (tile && /map\.png/.test(im.src)) why.cacheTiles++;
        let src = '';
        if (im.tagName === 'CANVAS') { try { src = im.toDataURL(); } catch (e) { return; } }   // a canvas from another site can't be read
        else { if (!im.complete || !im.naturalWidth) return; if (im.classList.contains('leaflet-tile') && !im.classList.contains('leaflet-tile-loaded')) return; src = im.src; }
        const cache = im.tagName !== 'IMG' || !im.classList.contains('leaflet-tile') || /map\.png/.test(src);
        (cache ? above : below).push([zKey(im), `<img src="${esc(src)}" alt="" style="left:${px(r.left - rr.left - x0)};top:${px(r.top - rr.top - y0)};width:${px(r.width)};height:${px(r.height)};opacity:${op.toFixed(2)}">`, seq++, im]);
      });
      // Labels drawn as HTML (favourite points, D/T, FTF, pin names, solved marks …): copied with their look.
      const styled = (el, top) => {
        const c = el.cloneNode(false), cs = getComputedStyle(el);
        if (c.nodeType === 1) {
          // only what differs from a plain element of the same kind (and what is inherited), to keep the page small
          const base = baseCss[el.tagName] || (baseCss[el.tagName] = (() => { const b = document.createElement(el.tagName); baseBox.appendChild(b); const bs = getComputedStyle(b), o = {}; for (let i = 0; i < bs.length; i++) o[bs[i]] = bs.getPropertyValue(bs[i]); return o; })());
          let css = '';
          for (let i = 0; i < cs.length; i++) {
            const k = cs[i], v = cs.getPropertyValue(k);
            if (/^(transition|animation|cursor|pointer-events|will-change|-webkit-locale|inset)/.test(k)) continue;   // inset-*: shorthands that would undo left/top
            if (top && /^(left|top|right|bottom|margin|transform$|translate)/.test(k)) continue;                   // the marker's place is set below
            if (v === base[k] && !/^(font|color|line-height|letter-spacing|text-|white-space|visibility)/.test(k)) continue;
            css += `${k}:${v};`;
          }
          c.setAttribute('style', css); c.removeAttribute('class'); c.removeAttribute('id');
        }
        el.childNodes.forEach(ch => c.appendChild(ch.nodeType === 1 ? styled(ch, false) : ch.cloneNode(true)));
        return c;
      };
      const baseCss = {}, baseBox = document.body.appendChild(document.createElement('div'));
      baseBox.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
      // The script's own round marks (solved "?", found smiley, green tick) are drawn in SVG, not copied as
      // HTML: Chrome on a Mac prints the copied circles as dark squares.
      let solvedSvg = '';
      const P = (r, k) => (k === 'x' ? r.left - rr.left - x0 : r.top - rr.top - y0);
      const solvedMark = (el, op) => {
        const ic = el.querySelector('.ic'); if (!ic) return;
        const fb = ic.querySelector('.fb'), ri = ic.getBoundingClientRect(), cx = P(ri, 'x') + ri.width / 2, cy = P(ri, 'y') + ri.height / 2, R = ri.width / 2;
        const cs = getComputedStyle(ic), bw = parseFloat(cs.borderTopWidth) || 0, fill = fb ? getComputedStyle(fb).backgroundColor : '#336699';
        let g = `<g opacity="${op.toFixed(2)}"><circle cx="${cx.toFixed(1)}" cy="${(cy + 1).toFixed(1)}" r="${(R + 0.8).toFixed(1)}" fill="#000" fill-opacity=".28"/>`
          + `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${R.toFixed(1)}" fill="${cs.borderTopColor || '#fff'}"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${Math.max(1, R - bw).toFixed(1)}" fill="${fill}"/>`;
        const face = fb && fb.querySelector('svg');
        if (face) { const f = face.cloneNode(true), inner = 2 * Math.max(1, R - bw); f.setAttribute('x', (cx - inner / 2).toFixed(1)); f.setAttribute('y', (cy - inner / 2).toFixed(1)); f.setAttribute('width', inner.toFixed(1)); f.setAttribute('height', inner.toFixed(1)); g += f.outerHTML; }
        else if (fb && fb.textContent.trim()) { const fc = getComputedStyle(fb); g += `<text x="${cx.toFixed(1)}" y="${(cy + parseFloat(fc.fontSize) * 0.36).toFixed(1)}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="600" font-size="${fc.fontSize}" fill="${fc.color}">${esc(fb.textContent.trim())}</text>`; }
        const tk = el.querySelector('.tick');
        if (tk) {
          const rt = tk.getBoundingClientRect(), tx = P(rt, 'x') + rt.width / 2, ty = P(rt, 'y') + rt.height / 2, tr = rt.width / 2, tc = getComputedStyle(tk);
          g += `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="${tr.toFixed(1)}" fill="${tc.borderTopColor || '#fff'}"/><circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="${Math.max(1, tr - (parseFloat(tc.borderTopWidth) || 0)).toFixed(1)}" fill="${tc.backgroundColor}"/>`;
          const ck = tk.querySelector('svg');
          if (ck) { const c2 = ck.cloneNode(true), w = tr * 1.25; c2.setAttribute('x', (tx - w / 2).toFixed(1)); c2.setAttribute('y', (ty - w / 2).toFixed(1)); c2.setAttribute('width', w.toFixed(1)); c2.setAttribute('height', w.toFixed(1)); c2.setAttribute('color', tc.color); g += c2.outerHTML; }
        }
        solvedSvg += g + '</g>';
      };
      root.querySelectorAll('div.leaflet-marker-icon').forEach(el => {
        if (skip(el)) return;
        const r = el.getBoundingClientRect();
        if (!inBox(r)) return;
        const op = opOf(el); if (op < 0.03) return;
        if (el.classList.contains('gcct-solved')) { solvedMark(el, op); return; }
        const c = styled(el, true);
        c.style.position = 'absolute'; c.style.margin = '0'; c.style.transform = 'none';
        c.style.left = px(r.left - rr.left - x0); c.style.top = px(r.top - rr.top - y0); c.style.opacity = op.toFixed(2);
        above.push([zKey(el), c.outerHTML, seq++, el]);
      });
      baseBox.remove();
      // Lines and circles drawn on the map (measurements, 161 m circles, the route …): the map's own SVG, as it is.
      if (o.all) root.querySelectorAll('svg, .leaflet-overlay-pane canvas').forEach(sv => {   // any pane: the route's layer sits among the site's cache tiles
        if (skip(sv) || sv.closest('.leaflet-marker-icon') || (sv.parentElement && sv.parentElement.closest('svg'))) return;
        const r = sv.getBoundingClientRect(); if (!r.width || !inBox(r)) return;
        const op = opOf(sv); if (op < 0.03) return;
        let html;
        if (sv.tagName === 'CANVAS') { try { html = `<img src="${sv.toDataURL()}" alt="">`; } catch (e) { return; } }
        else { const c = sv.cloneNode(true); c.setAttribute('width', r.width); c.setAttribute('height', r.height); html = c.outerHTML; }
        html = html.replace(/^<(svg|img)/, `<$1 style="position:absolute;left:${px(r.left - rr.left - x0)};top:${px(r.top - rr.top - y0)};width:${px(r.width)};height:${px(r.height)};opacity:${op.toFixed(2)};transform:none;overflow:visible"`);
        above.push([zKey(sv), html, seq++, sv]);
      });
      // Hearts with favourite points, D/T and FTF – drawn here as on the map (from zoom 15, when they are on).
      let lbls = solvedSvg;
      const halo = 'stroke="#fff" stroke-width="3" stroke-linejoin="round" paint-order="stroke"';
      (window.__gcctPrintLabels ? window.__gcctPrintLabels(true) : []).forEach(l => {
        const q = cp(l.ll), x = q.x - x0, y = q.y - y0;
        if (x < -20 || y < -40 || x > W + 20 || y > H + 40) return;
        if (l.k === 'fav') lbls += `<text x="${x.toFixed(1)}" y="${(y - 27 - l.n * 17 + 12.5).toFixed(1)}" class="lb" ${halo}><tspan fill="#d1242f" font-size="16.5">♥</tspan>${esc(l.txt)}</text>`;
        else if (l.k === 'dt') lbls += `<text x="${x.toFixed(1)}" y="${(y + 9 + l.n * 14 + 11).toFixed(1)}" class="lb" ${halo}>${esc(l.txt)}</text>`;
        else lbls += `<g transform="translate(${(x + 5).toFixed(1)},${(y - 7).toFixed(1)})"><rect x="0" y="-7" width="27" height="14" rx="7" fill="#d1242f" stroke="#fff" stroke-width="1.5"/><text x="13.5" y="3.5" class="ftf">FTF</text></g>`;
      });
      below.sort(cmp); above.sort(cmp);
      // No background at all: the tiles were not in yet (or still fading in) – look once more, a moment later.
      if (!below.length && (o.tries || 0) < 2) { await new Promise(r => setTimeout(r, 700)); return snapMap(Object.assign({}, o, { tries: (o.tries || 0) + 1, minMs: 0 })); }
      return { W, H, x0, y0, cp, below, above, lbls, why: below.length ? null : Object.assign(why, { zoom: map.getZoom(), box: [x0, y0, x1, y1].map(Math.round), rect: [rr.width, rr.height].map(Math.round) }) };
    }
    // Console: what a map print would take, layer by layer (kind, class, image path, size) – no names or codes.
    window.gcctPrintDebug = async () => {
      const S = await snapMap({ all: true, minMs: 0 }), rows = [];
      const one = (grp, x) => {
        const el = x[3]; if (!el) return;
        const src = el.currentSrc || el.src || '', r = el.getBoundingClientRect();
        rows.push({ grp, tag: el.tagName.toLowerCase(), cls: String(el.className && el.className.baseVal != null ? el.className.baseVal : el.className).slice(0, 80),
          path: src ? (src.startsWith('data:') ? 'data:' : (() => { try { const u = new URL(src); return u.host + u.pathname.replace(/GC[A-Z0-9]{2,}/g, 'GC…').replace(/\d{5,}/g, '#'); } catch (e) { return '?'; } })()) : '',
          size: `${Math.round(r.width)}x${Math.round(r.height)}` });
      };
      S.below.forEach(x => one('below', x)); S.above.forEach(x => one('above', x));
      const sum = {};
      rows.forEach(r => { const k = `${r.grp} ${r.tag} ${r.cls} ${r.path.replace(/\/\d+\/\d+\/\d+/, '/z/x/y')} ${r.size}`; sum[k] = (sum[k] || 0) + 1; });
      console.log(JSON.stringify({ dpr: devicePixelRatio, zoom: map.getZoom(), kinds: sum }, null, 1));
      return sum;
    };
    // A scale bar for the copy: a round length about a fifth of the width, in the copy's own pixels.
    function scaleBarSvg(S) {
      const y = S.H / 2, a = map.containerPointToLatLng([S.x0 + S.W * 0.1, S.y0 + y]), b = map.containerPointToLatLng([S.x0 + S.W * 0.9, S.y0 + y]);
      const mpp = a.distanceTo(b) / (S.W * 0.8);
      if (!(mpp > 0)) return '';
      const want = mpp * S.W / 5, p10 = Math.pow(10, Math.floor(Math.log10(want)));
      const len = [1, 2, 5, 10].map(k => k * p10).filter(v => v <= want).pop() || p10, w = len / mpp;
      // drawn larger on a large copy, so it reads the same on the sheet
      // below the map, in a strip of its own as wide as the map (with its margin), so it scales with it
      const k = Math.max(1, Math.max(S.W, S.H) / 1100), txt = len >= 1000 ? `${len / 1000} km` : `${len} m`, TW = S.W + 2 * (S.gm || 0), sh = 30 * k;
      const x = (S.gm || 0) + 6 * k, yb = sh - 4 * k, h = 6 * k;
      return `<svg class="sbar" viewBox="0 0 ${TW} ${sh}"><g class="sb" font-size="${(11 * k).toFixed(1)}" stroke-width="${k.toFixed(2)}">
        <rect x="${x}" y="${yb - h}" width="${(w / 2).toFixed(1)}" height="${h}" fill="#1f2328"/><rect x="${(x + w / 2).toFixed(1)}" y="${yb - h}" width="${(w / 2).toFixed(1)}" height="${h}" fill="#fff" stroke="#1f2328"/>
        <rect x="${x}" y="${yb - h}" width="${w.toFixed(1)}" height="${h}" fill="none" stroke="#1f2328"/>
        <text x="${x}" y="${yb - h - 4 * k}" text-anchor="middle">0</text><text x="${(x + w).toFixed(1)}" y="${yb - h - 4 * k}" text-anchor="middle">${txt}</text></g></svg>`;
    }
    function mapAttribution() {
      const el = map.getContainer().querySelector('.leaflet-control-attribution');
      return el ? el.textContent.replace(/\s+/g, ' ').replace(/^\s*Leaflet\s*\|?\s*/, '').trim() : '';
    }
    // The map as an SVG figure: tiles, [between], caches and labels, [top], scale bar.
    // Parallels and meridians at a round step in minutes (about every 110–220 px of the copy), with the
    // latitudes and longitudes in the margin around the map (S.gm wide). Web Mercator: straight lines.
    const GRID_STEPS = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
    function gridSvg(S) {
      const m = S.gm, at = (x, y) => map.containerPointToLatLng([S.x0 + x, S.y0 + y]);
      const latTop = at(0, 0).lat, latBot = at(0, S.H).lat, lngL = at(0, 0).lng, lngR = at(S.W, 0).lng;
      const yOf = lat => map.latLngToContainerPoint([lat, lngL]).y - S.y0, xOf = lng => map.latLngToContainerPoint([latTop, lng]).x - S.x0;
      // the same gap both ways, about a sixth of the map's longer side (so some 4–6 lines across on the sheet)
      const gap = Math.max(110, Math.max(S.W, S.H) / 6.5);
      const pick = (span, px) => GRID_STEPS.find(st => px / (span * 60 / st) >= gap) || GRID_STEPS[GRID_STEPS.length - 1];
      const fs = S.gf || 11, tk = fs * 0.5;
      const sLat = pick(latTop - latBot, S.H), sLng = pick(lngR - lngL, S.W);
      const fmt = (v, st, pos, neg) => {
        const h = v < 0 ? neg : pos, a = Math.abs(v), d = Math.floor(a + 1e-9), mi = (a - d) * 60;
        const dec = st < 0.1 ? 2 : st < 1 ? (Math.abs(st * 10 - Math.round(st * 10)) > 1e-6 ? 2 : 1) : 0;
        const mt = Math.abs(mi - 60) < 1e-6 ? 0 : mi;
        return `${h} ${mt === 0 && mi > 30 ? d + 1 : d}°${st >= 60 ? '' : mt.toFixed(dec).padStart(dec ? 3 + dec : 2, '0') + "'"}`;
      };
      let lines = '', labs = '';
      for (let k = Math.ceil(latBot * 60 / sLat); k * sLat / 60 <= latTop; k++) {
        const lat = k * sLat / 60, y = yOf(lat); if (y < 2 || y > S.H - 2) continue;
        lines += `<line x1="0" x2="${S.W}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
        const t = esc(fmt(lat, sLat, 'N', 'S'));
        labs += `<text transform="translate(${-m / 2 + fs * 0.35},${y.toFixed(1)}) rotate(-90)">${t}</text><text transform="translate(${S.W + m / 2 - fs * 0.35},${y.toFixed(1)}) rotate(90)">${t}</text>`
          + `<line class="tk" x1="${-tk}" x2="0" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/><line class="tk" x1="${S.W}" x2="${S.W + tk}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
      }
      for (let k = Math.ceil(lngL * 60 / sLng); k * sLng / 60 <= lngR; k++) {
        const lng = k * sLng / 60, x = xOf(lng); if (x < 2 || x > S.W - 2) continue;
        lines += `<line y1="0" y2="${S.H}" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}"/>`;
        const t = esc(fmt(lng, sLng, 'E', 'W'));
        labs += `<text x="${x.toFixed(1)}" y="${-m / 2 + fs * 0.35}">${t}</text><text x="${x.toFixed(1)}" y="${S.H + m / 2 + fs * 0.35}">${t}</text>`
          + `<line class="tk" y1="${-tk}" y2="0" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}"/><line class="tk" y1="${S.H}" y2="${S.H + tk}" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}"/>`;
      }
      return { lines: `<g class="gl" stroke-width="${(fs / 10).toFixed(2)}" stroke-dasharray="${(fs * 0.6).toFixed(1)} ${(fs * 0.4).toFixed(1)}">${lines}</g>`, labs: `<g class="gx" font-size="${fs.toFixed(1)}" stroke-width="${(fs / 10).toFixed(2)}">${labs}</g>` };
    }
    function mapFigure(S, between, top) {
      if (S.why) console.warn('[gcct] print: no background map', S.why);
      const diag = S.why ? `<p class="attr" style="text-align:left;color:#d1242f">${esc(T('The background map did not come along'))}: ${esc(JSON.stringify(S.why))}</p>` : '';
      return mapFigure0(S, between, top) + diag;
    }
    function mapFigure0(S, between, top) {
      if (S.gm) {
        // with the grid: the map inside, the latitudes and longitudes in a margin around it
        const g = gridSvg(S), m = S.gm;
        return `<div class="mapw"><div class="map grid"><svg viewBox="${-m} ${-m} ${S.W + 2 * m} ${S.H + 2 * m}"><svg x="0" y="0" width="${S.W}" height="${S.H}" viewBox="0 0 ${S.W} ${S.H}" overflow="hidden">`
          + `<foreignObject x="0" y="0" width="${S.W}" height="${S.H}"><div xmlns="http://www.w3.org/1999/xhtml" class="lay">${S.below.map(x => x[1]).join('')}</div></foreignObject>${g.lines}${between || ''}<foreignObject x="0" y="0" width="${S.W}" height="${S.H}"><div xmlns="http://www.w3.org/1999/xhtml" class="lay">${S.above.map(x => x[1]).join('')}</div></foreignObject>${S.lbls}${top || ''}</svg>`
          + `<rect x="0" y="0" width="${S.W}" height="${S.H}" fill="none" stroke="#59636e" stroke-width="1"/>${g.labs}</svg></div>${scaleBarSvg(S)}</div>`;
      }
      return `<div class="mapw"><div class="map"><svg viewBox="0 0 ${S.W} ${S.H}"><foreignObject x="0" y="0" width="${S.W}" height="${S.H}"><div xmlns="http://www.w3.org/1999/xhtml" class="lay">${S.below.map(x => x[1]).join('')}</div></foreignObject>${between || ''}<foreignObject x="0" y="0" width="${S.W}" height="${S.H}"><div xmlns="http://www.w3.org/1999/xhtml" class="lay">${S.above.map(x => x[1]).join('')}</div></foreignObject>${S.lbls}${top || ''}</svg></div>${scaleBarSvg(S)}</div>`;
    }
    const PRINT_CSS = S => `
          @page{size:A4;margin:16mm 18mm 16mm 18mm}
          body{font:10.5pt/1.4 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#1f2328;margin:0 auto;padding:28px 32px;max-width:190mm}
          @media print{body{padding:0;max-width:none}.noprint{display:none}}
          h1{font-size:17pt;margin:0 0 2px} h2{font-size:12pt;margin:14px 0 6px}
          .sub{color:#59636e;margin:0 0 10px}
          .mapw{width:${S.H / S.W > 1.25 ? '72%' : '100%'};margin:0 auto} .mapw .sbar{display:block;width:100%;height:auto;margin-top:4px}
          .map{box-sizing:border-box;position:relative;width:100%;aspect-ratio:${S.W + 2 * (S.gm || 0)}/${S.H + 2 * (S.gm || 0)};overflow:hidden;border:1px solid #c4cbd3;border-radius:6px;background:#fff}
          .map.grid{border:0;border-radius:0;overflow:visible} .map .gl line{stroke:#1f2328;stroke-opacity:.55}
          .map .gx text{font-family:system-ui,sans-serif;font-weight:600;fill:#1f2328;text-anchor:middle} .map .gx .tk{stroke:#59636e}
          .map svg{display:block;width:100%;height:100%} .map .lay{position:relative;width:${S.W}px;height:${S.H}px;overflow:hidden} .map .lay img{position:absolute;max-width:none}
          .map text.n{font:bold 11px system-ui,sans-serif;fill:#fff;text-anchor:middle} .map text.pk{font:bold 11px system-ui,sans-serif;fill:#fff;text-anchor:middle}
          .map text.lb{font:600 11px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;fill:#1f2328;text-anchor:middle} .map text.ftf{font:600 10px system-ui,sans-serif;fill:#fff;text-anchor:middle}
          .map .sb text{font-family:system-ui,sans-serif;font-weight:600;fill:#1f2328}
          .attr{color:#8c959f;font-size:7.5pt;margin:3px 0 0;text-align:right}
          .foot{margin-top:14px;color:#8c959f;font-size:8pt}
          .noprint{position:fixed;top:12px;right:12px} .noprint button{font:600 14px system-ui;padding:8px 16px;border-radius:8px;border:0;background:#1f7a34;color:#fff;cursor:pointer}`;
    const printHead = (title, css) => `<!doctype html><html lang="${LANG === 'no' ? 'nb' : 'en'}"><head><meta charset="utf-8"><base href="${location.origin}/"><title>${esc(title)}</title><style>${css}</style></head><body><div class="noprint"><button onclick="print()">${esc(T('Print'))}</button></div>`;
    const printFoot = () => `<p class="foot">${esc(T('Made {d} with Geocaching Map – Custom Tile Layers.', { d: gpxStamp().slice(0, 16) }))}</p></body></html>`;
    // Opens the tab now (while it is a click – later it would be blocked) and fills it when the page is made.
    async function printTab(make) {
      const w = window.open('', '_blank');
      if (!w) { toast(T('The browser blocked the new tab – allow pop-ups for geocaching.com.')); return; }
      w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(T('Print'))}</title><p style="font:15px system-ui;padding:24px">${esc(T('Making the page …'))}</p>`);
      try { const html = await make(); w.document.open(); w.document.write(html); w.document.close(); }
      catch (err) { try { w.document.body.textContent = T('Could not make the page: {e}', { e: err.message || String(err) }); } catch (e2) { /* closed */ } }
    }
    // The toolbar's Print: what the map shows right now, with a title of your own.
    let mapPrintTitle = '';
    function openMapPrint() {
      const d = api.openDialog(T('Print the map'), `
        <p class="sm">${esc(T('A page with what the map shows now – background, caches, labels and what you have drawn – with a scale bar, to print or save as PDF.'))}</p>
        <label class="f"><span class="l">${esc(T('Title'))}</span><input type="text" data-a="t" maxlength="100"></label>
        <label class="chk"><input type="checkbox" data-a="grid"${load('gcct.printGrid', false) ? ' checked' : ''}> ${esc(T('Parallels and meridians, with latitude and longitude in the margin'))}</label>
        <div class="btns"><button class="primary" data-a="go">${icon('print', 15)} ${esc(T('Make the page'))}</button><button data-a="no">${esc(T('Cancel'))}</button></div>`, { small: true, cls: 'gcct-mapprint' });
      const t = d.querySelector('[data-a=t]'), go = d.querySelector('[data-a=go]');
      t.value = mapPrintTitle || T('Map') + ' ' + gpxStamp().slice(0, 10);
      t.oninput = () => { go.disabled = !t.value.trim(); };
      t.onkeydown = e => { if (e.key === 'Enter') go.click(); };
      d.querySelector('[data-a=no]').onclick = () => api.closeDialog();
      go.onclick = () => {
        const title = t.value.trim(); if (!title) return;
        const grid = d.querySelector('[data-a=grid]').checked; save('gcct.printGrid', grid);
        mapPrintTitle = title; api.closeDialog();
        printTab(() => mapPrintPage(title, grid));
      };
      setTimeout(() => { t.focus(); t.select(); }, 0);
    }
    async function mapPrintPage(title, grid) {
      await new Promise(r => setTimeout(r, 300));          // the dialog gone and the map still
      const S = await snapMap({ all: true, minMs: 0 });
      if (grid) { S.gf = Math.max(11, Math.max(S.W, S.H) / 95); S.gm = Math.round(S.gf * 2); }   // ~2.6 mm text on the sheet
      const c = map.getCenter(), attr = mapAttribution();
      // Landscape for a map wider than it is tall (the usual screen), portrait otherwise; the map as large as
      // the sheet allows below the title.
      const wide = S.W >= S.H;
      const fit = `
          @page{size:A4 ${wide ? 'landscape' : 'portrait'};margin:12mm 14mm}
          body{max-width:${wide ? '277mm' : '190mm'}}
          .mapw{width:min(100%, calc((100vh - 42mm) * ${S.W + 2 * (S.gm || 0)} / ${S.H + 2 * (S.gm || 0)}))}
          @media print{.mapw{width:min(100%, calc((100vh - 44mm) * ${S.W + 2 * (S.gm || 0)} / ${S.H + 2 * (S.gm || 0)}))}}`;
      return printHead(title, PRINT_CSS(S) + fit) + `<h1>${esc(title)}</h1>
          <p class="sub">${esc(fmtDMM(c.lat, c.lng))} · ${esc(T('zoom {z}', { z: map.getZoom() }))}</p>
          ${mapFigure(S)}${attr ? `<p class="attr">${esc(attr)}</p>` : ''}` + printFoot();
    }
    function openRoute() {
      if (routeOpen()) { api.closeDialog(); return; }            // the button opens and closes it
      const d = api.openDialog(T('Route'), `
        <input class="gcct-q rt-q" placeholder="${esc(T('Search code or name …'))}">
        <p class="hint">${esc(T('Geocaches on the map and your pins, nearest the middle first – search to find others. Click one here to add it to the route – or right-click a geocache or pin on the map and choose Add to route.'))}</p>
        <div class="rt-list"></div>
        <h4 class="rt-h">${esc(T('Route'))} <span class="rt-sum"></span></h4>
        <ol class="rt-route"></ol>
        <div class="tabs rt-tabs" role="tablist" style="display:none"><button class="tab on" data-tab="route" role="tab">${esc(T('The route'))}</button><button class="tab" data-tab="out" role="tab">${esc(T('Take the route with you'))}</button></div>
        <div class="rt-pv" style="display:none"></div>
        <div class="btns rt-edit-btns"><button data-a="sort">${esc(T('Sort by nearest'))}</button><button data-a="clear">${esc(T('Clear route'))}</button><label class="rt-full" title="${esc(T('End the route at the first stop again'))}"><input type="checkbox" data-a="loop"> ${esc(T('Back to the start'))}</label><span class="sp"></span><button class="primary" data-a="preview">${esc(T('Preview'))}</button></div>
        <div class="rt-outpane" style="display:none">
          <div class="rt-out"><div class="rt-out-l"><b>${esc(T('On your GPS'))}</b><span>${esc(T('a GPX file'))}</span></div><div class="rt-out-r"><button class="primary rt-act" data-a="gpx">${icon('download', 15)}<span>${esc(T('Download GPX route'))}</span></button><label class="rt-full" title="${esc(T('Each geocache with description, hint, attributes, logs and additional waypoints, like the GPX file on the cache page. Takes a moment, as every cache page is fetched.'))}"><input type="checkbox" data-a="full"> ${esc(T('Full cache data'))}</label></div></div>

          <div class="rt-out"><div class="rt-out-l"><b>${esc(T('On Geocaching.com'))}</b><span>${esc(T('a list – also in the app'))}</span></div><button class="rt-act" data-a="bm" title="${esc(T('Save the geocaches of the route, in order, as a list on geocaching.com – it shows up under Lists in the Geocaching app'))}">${icon('list', 15)}<span>${esc(T('Save as list'))}</span></button></div>
          <div class="rt-bm" style="display:none"><div class="rt-bm-row"><input type="text" data-a="bmname" maxlength="100" aria-label="${esc(T('Name of the list'))}"><button class="primary" data-a="bmsave">${esc(T('Save'))}</button><button data-a="bmcancel">${esc(T('Cancel'))}</button></div><p class="rt-bm-msg"></p></div>
          <div class="rt-out"><div class="rt-out-l"><b>${esc(T('On paper'))}</b><span>${esc(T('map and list, to print'))}</span></div><button class="rt-act" data-a="print" title="${esc(T('A page with a map of the route and everything about the stops, to print or save as PDF'))}">${icon('print', 15)}<span>${esc(T('Print'))}</span></button></div>
          <div class="rt-bm rt-pr" style="display:none"><div class="rt-bm-row"><input type="text" data-a="prname" maxlength="100" aria-label="${esc(T('Title of the printout'))}"><button class="primary" data-a="prgo">${esc(T('Make the page'))}</button><button data-a="prcancel">${esc(T('Cancel'))}</button></div><label class="rt-full rt-grid"><input type="checkbox" data-a="prgrid"> ${esc(T('Parallels and meridians, with latitude and longitude in the margin'))}</label><p class="rt-bm-msg">${esc(T('The title at the top of the printout.'))}</p></div>
        </div>
        <div class="btns rt-pv-btns" style="display:none"><div class="rt-out-back"><button data-a="back">${icon('back', 15)}<span>${esc(T('Back to the stops'))}</span></button></div></div>`, { cls: 'gcct-route' });
      const q = d.querySelector('.rt-q'), list = d.querySelector('.rt-list'), ol = d.querySelector('.rt-route'), sum = d.querySelector('.rt-sum');
      const tag = c => c.kind === 'place' && c.pkind === 'home' ? `<em class="tag tag-pin">${esc(LANG === 'no' ? T('Pin (tag)') : 'Pin')}</em>` : c.kind === 'place' ? `<em class="tag tag-${c.pkind === 'addr' ? 'addr' : c.pkind === 'abroad' ? 'abroad' : 'place'}">${esc(c.pkind === 'addr' ? T('Address') : c.pkind === 'abroad' ? T('Abroad') : T('Place'))}</em>` : c.kind === 'pin' ? `<em class="tag tag-pin">${esc(LANG === 'no' ? T('Pin (tag)') : 'Pin')}</em>` : [c.solved ? `<em class="tag tag-solved">${esc(T('Solved'))}</em>` : '', c.found ? `<em class="tag tag-found">${esc(T('Found'))}</em>` : '',
        c.kind === 'cache' && c.code && window.__gcctLikelyOwn && window.__gcctLikelyOwn(c.code) ? `<em class="tag tag-owned">${esc(T('Owned'))}</em>` : ''].join('');
      const title = c => c.kind === 'pin' || c.kind === 'place' ? esc(c.name) : `<b>${esc(c.code)}</b>${c.name ? ' · ' + esc(c.name) : ''}`;
      // The cache type's own icon from geocaching.com (or a plain dot when the type isn't known); pins get our pin.
      const typeIcon = c => {
        if (c.kind === 'pin' || c.pkind === 'home') return `<span class="rt-ic rt-ic-pin">${icon('pin', 14)}</span>`;
        if (c.kind === 'place') return `<span class="rt-ic rt-ic-place">${icon('flag', 14)}</span>`;
        const t = c.type != null ? c.type : (CACHE_INFO.get(c.code) || {}).type;
        return t != null && t !== -1 ? `<img class="rt-ic" src="/images/wpttypes/${encodeURIComponent(t)}.gif" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'rt-ic rt-ic-dot'}))">`
          : '<span class="rt-ic rt-ic-dot"></span>';
      };
      // A full GC code is looked up anywhere in the world (from what the script knows, else the cache page).
      const looked = new Map();                       // code -> 'busy' | [candidates] | 'none'
      function lookUp(code) {
        if (looked.has(code)) return;
        looked.set(code, 'busy');
        searchGC(code).then(rows => {
          const i = CACHE_INFO.get(code) || {};
          looked.set(code, rows.length ? rows.map((r, k) => ({ key: 'c:' + code, kind: 'cache', code, name: (r.name || '').replace(code, '').replace(/^[\s·]+/, ''),
            lat: r.lat, lng: r.lng, solved: rows.length > 1 && k === 0, found: i.found === true, type: i.type })).slice(0, 1) : 'none');
        }).catch(() => looked.set(code, 'none')).finally(() => { if (routeOpen()) drawList(); });
      }
      // Places and addresses (Kartverket, Photon) – the same sources as Find a place, a moment after typing.
      const placeRes = new Map();                     // text -> 'busy' | [places]
      let placeTimer = null;
      function findPlaces(text) {
        if (placeRes.has(text)) return;
        clearTimeout(placeTimer);
        placeTimer = setTimeout(() => {
          placeRes.set(text, 'busy');
          Promise.allSettled([searchNorwayPlaces(text), searchNorwayAddresses(text), searchAbroad(text)]).then(rs => {
            // Like Find a place: with a house number addresses come first, otherwise place names; then places abroad.
            const [pl, ad, ab] = rs.map(r => r.status === 'fulfilled' ? r.value : []);
            const all = (/\d/.test(text) ? [ad.slice(0, 6), pl.slice(0, 4)] : [pl.slice(0, 5), ad.slice(0, 5)]).concat([ab.slice(0, 3)]).flat();
            placeRes.set(text, all.map(p => ({ key: 'g:' + p.lat.toFixed(5) + ',' + p.lng.toFixed(5), kind: 'place', pkind: p.kind, name: p.name + (p.sub && p.kind === 'addr' ? ', ' + p.sub.split(' · ')[0] : ''), sub: p.kind === 'addr' ? (p.sub || '').split(' · ').slice(1).join(' · ') : (p.sub || ''), lat: p.lat, lng: p.lng })));
            if (routeOpen() && q.value.trim().toLowerCase() === text) drawList();
          });
        }, 350);
      }
      function drawList() {
        const text = q.value.trim().toLowerCase(), ctr = map.getCenter();
        const inRoute = new Set(route.map(r => r.key));
        let c = routeCandidates();
        // Your home address is listed like a pin, named Home/Hjemme: always there, sorted by distance, and found
        // by its name, "hjem", "home" or part of the address.
        const home = load('gcct.home', null), homeName = LANG === 'no' ? T('Home (on the map)') : 'Home';
        if (home && isFinite(home.lat) && isFinite(home.lng))
          c.push({ key: 'g:' + (+home.lat).toFixed(5) + ',' + (+home.lng).toFixed(5), kind: 'place', pkind: 'home', name: homeName, sub: '', lat: +home.lat, lng: +home.lng,
            match: t => t.length >= 2 && (homeName.toLowerCase().startsWith(t) || 'hjem'.startsWith(t) || 'home'.startsWith(t) || (t.length >= 3 && String(home.name || '').toLowerCase().includes(t))) });
        if (text) c = c.filter(x => x.match ? x.match(text) : ((x.code || '').toLowerCase().includes(text) || (x.name || '').toLowerCase().includes(text)));
        else {
          // Without a search: only what is on the map you see (a little beyond the edges), and your pins.
          // Caches remembered from elsewhere are still found by searching for their code or name.
          let bb = null;
          try { bb = map.getBounds().pad(0.15); } catch (e) { bb = null; }
          if (bb) c = c.filter(x => x.kind === 'pin' || x.pkind === 'home' || bb.contains(L.latLng(x.lat, x.lng)));
        }
        const gc = /^gc[0-9a-z]{1,7}$/.test(text) ? text.toUpperCase() : null;
        let extra = '', pre = [];
        if (gc && !c.some(x => x.code === gc)) {
          const st = looked.get(gc);
          if (Array.isArray(st)) pre = st;
          else if (st === 'none') extra = `<div class="gm">${esc(T('{code} not found.', { code: gc }))}</div>`;
          else { extra = `<div class="gm">${esc(T('Looking up {code} …', { code: gc }))}</div>`; lookUp(gc); }
        }
        c.forEach(x => { x.d = distM(ctr, L.latLng(x.lat, x.lng)); });
        c.sort((a, b) => a.d - b.d);
        pre.forEach(x => { x.d = distM(ctr, L.latLng(x.lat, x.lng)); });
        c = pre.concat(c.slice(0, 100));
        // Places and addresses for a text that is not a GC code.
        let places = [], placeNote = '';
        if (text.length >= 3 && !gc) {
          const pr = placeRes.get(text);
          if (Array.isArray(pr)) places = pr.map(x => Object.assign({}, x, { d: distM(ctr, L.latLng(x.lat, x.lng)) }));
          else { placeNote = `<div class="gm">${esc(T('Searching places …'))}</div>`; findPlaces(text); }
        }
        const rowHtml = (x, i) => `<div class="rt-row${inRoute.has(x.key) ? ' in' : ''}" data-i="${i}">
            <span class="rt-t">${typeIcon(x)}${title(x)} ${tag(x)}</span><span class="rt-m">${x.sub ? esc(x.sub) + ' · ' : ''}${x.dt ? esc(x.dt) + ' · ' : ''}${fmtDist(x.d)}${inRoute.has(x.key) ? ' · ' + esc(T('In the route')) : ''}</span></div>`;
        const n0 = c.length;
        c = c.concat(places);
        list.innerHTML = (n0 ? c.slice(0, n0).map(rowHtml).join('') : '')
          + (places.length || placeNote ? `<div class="rt-sec">${esc(T('Places and addresses'))}</div>` + placeNote + places.map((x, k) => rowHtml(x, n0 + k)).join('') : '')
          || (extra ? '' : `<div class="gm">${esc(T('Nothing found.'))}</div>`);
        if (extra) list.insertAdjacentHTML('afterbegin', extra);
        list.querySelectorAll('.rt-row').forEach(el => el.onclick = () => {
          addStop(c[+el.dataset.i]);
        });
      }
      function drawRouteList() {
        // with an accepted calculated route: each leg's distance along it and the time it takes
        const legText = (i, pts) => (calcOn() && routeCalc.legs[i - 1] ? `${fmtDist(routeCalc.legs[i - 1].d)} · ${fmtDur(routeCalc.legs[i - 1].t)}` : legTextStraight(i, pts));
        ol.innerHTML = route.length ? route.map((r, i) => `<li data-i="${i}"><span class="rt-n">${i + 1}</span><span class="rt-t rt-go" title="${esc(T('Show on the map'))}">${typeIcon(r)}${title(r)}${i ? ` <small class="rt-leg">+${legText(i)}</small>` : ''}</span>
            <button data-m="up" title="${esc(T('Move up'))}" ${i ? '' : 'disabled'}>${icon('up', 14)}</button><button data-m="down" title="${esc(T('Move down'))}" ${i < route.length - 1 ? '' : 'disabled'}>${icon('down', 14)}</button><button data-m="del" title="${esc(T('Remove'))}">${icon('x', 14)}</button></li>`).join('')
          : `<li class="gm">${esc(T('No stops yet.'))}</li>`;
        if (routeLoop && route.length > 1) ol.insertAdjacentHTML('beforeend', `<li class="rt-back"><span class="rt-n">1</span><span class="rt-t rt-go" data-go="0" title="${esc(T('Show on the map'))}">${icon('undo', 14)} ${esc(T('Back to the start'))} <small class="rt-leg">+${legText(route.length)}</small></span></li>`);
        sum.textContent = route.length ? T('{n} stops · {d}', { n: route.length, d: fmtDist(routeLength()) }) : '';
        ol.querySelectorAll('.rt-go').forEach(el => el.onclick = () => goStop(el.dataset.go != null ? +el.dataset.go : +el.closest('li').dataset.i));
        ol.querySelectorAll('button[data-m]').forEach(b => b.onclick = () => {
          const i = +b.closest('li').dataset.i, m = b.dataset.m;
          if (m === 'del') route.splice(i, 1);
          else { const j = m === 'up' ? i - 1 : i + 1; [route[i], route[j]] = [route[j], route[i]]; }
          changed();
        });
        d.querySelector('[data-a=preview]').disabled = !route.length;
      }
      // Preview: the whole route on the map, and a table of exactly what goes into the GPX file.
      const pv = d.querySelector('.rt-pv'), editEls = [q, d.querySelector('.hint'), list, d.querySelector('.rt-h'), ol, d.querySelector('.rt-edit-btns')];
      // --- Elevation profile along the route (straight lines between the stops) ---------------------
      // Heights from Kartverket (Norway, from the national elevation model); elsewhere from Open-Meteo
      // (Copernicus 90 m). Climb and descent count only changes of at least 2 m, so noise doesn't add up.
      let profOpen = false, profCache = { sig: '', data: null, busy: false }, profMark = null, profApi = null;
      async function heightsOf(pts) {
        const z = new Array(pts.length).fill(null);
        // Kartverket only for points in and around Norway (elsewhere it answers 0, not "no data").
        const inNorway = p => p.lat > 57.5 && p.lat < 71.5 && p.lng > 4 && p.lng < 31.5;
        const nor = pts.map((p, i) => (inNorway(p) ? i : -1)).filter(i => i >= 0);
        for (let a = 0; a < nor.length; a += 50) {
          const ids = nor.slice(a, a + 50), part = ids.map(i => [+pts[i].lng.toFixed(6), +pts[i].lat.toFixed(6)]);
          try {
            const j = await getJSON(`${GN}/hoydedata/v1/punkt?koordsys=4258&geojson=false&punkter=${encodeURIComponent(JSON.stringify(part))}`);
            (j.punkter || []).forEach((p, k) => { if (p && isFinite(p.z) && p.z > -500 && (p.datakilde || p.z !== 0)) z[ids[k]] = +p.z; });
          } catch (e) { /* not answering: Open-Meteo below */ }
        }
        const miss = z.map((v, i) => (v == null ? i : -1)).filter(i => i >= 0);
        for (let a = 0; a < miss.length; a += 100) {
          const ids = miss.slice(a, a + 100);
          try {
            const j = await getJSON(`https://api.open-meteo.com/v1/elevation?latitude=${ids.map(i => pts[i].lat.toFixed(5)).join(',')}&longitude=${ids.map(i => pts[i].lng.toFixed(5)).join(',')}`);
            (j.elevation || []).forEach((v, k) => { if (isFinite(v)) z[ids[k]] = +v; });
          } catch (e) { /* no heights there */ }
        }
        return z;
      }
      const profSig = () => stopsSig() + (calcValid() ? '|' + routeCalc.id : '');
      // Along the accepted calculated route: points spread evenly along each leg's line.
      function calcSamples() {
        const lines = calcLegLines(), lens = lines.map(line => { let a = 0; for (let k = 1; k < line.length; k++) a += distM({ lat: line[k - 1][0], lng: line[k - 1][1] }, { lat: line[k][0], lng: line[k][1] }); return a; });
        const tot = lens.reduce((a, b) => a + b, 0), n = Math.max(30, Math.min(300, Math.round(tot / 20)));
        const pts = [], at = [], stopAt = [0], stopIdx = [0];
        let acc = 0;
        lines.forEach((line, i) => {
          const len = lens[i], k = Math.max(2, Math.round(n * len / (tot || 1)));
          let seg = 1, segStart = 0;
          for (let j = i ? 1 : 0; j <= k; j++) {
            const want = len * j / k;
            while (seg < line.length - 1) {
              const sl = distM({ lat: line[seg - 1][0], lng: line[seg - 1][1] }, { lat: line[seg][0], lng: line[seg][1] });
              if (segStart + sl >= want) break;
              segStart += sl; seg++;
            }
            const a = line[Math.max(0, seg - 1)], b = line[Math.min(line.length - 1, seg)];
            const sl = distM({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }) || 1, t = Math.max(0, Math.min(1, (want - segStart) / sl));
            pts.push(L.latLng(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)); at.push(acc + want);
          }
          acc += len; stopAt.push(acc); stopIdx.push(pts.length - 1);
        });
        return { pts, at, stopAt, stopIdx, tot };
      }
      function profileSamples() {
        if (calcValid()) return calcSamples();
        const stops = routeStops(), legs = [];
        let tot = 0;
        for (let i = 1; i < stops.length; i++) { const dd = distM(L.latLng(stops[i - 1].lat, stops[i - 1].lng), L.latLng(stops[i].lat, stops[i].lng)); legs.push(dd); tot += dd; }
        const n = Math.max(30, Math.min(200, Math.round(tot / 20)));
        const pts = [], at = [], stopAt = [0], stopIdx = [0];
        let acc = 0;
        legs.forEach((len, i) => {
          const a = stops[i], b = stops[i + 1], k = Math.max(2, Math.round(n * len / (tot || 1)));
          for (let j = i ? 1 : 0; j <= k; j++) { const t = j / k; pts.push(L.latLng(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t)); at.push(acc + len * t); }
          acc += len; stopAt.push(acc); stopIdx.push(pts.length - 1);
        });
        return { pts, at, stopAt, stopIdx, tot };
      }
      // Heights for the route, fetched once per route (the profile and the legs' climb share them).
      function routeHeights(cb) {
        const sig = profSig();
        if (profCache.sig === sig && profCache.data) { cb(profCache.data); return; }
        (profCache.waiters ||= []).push(cb);
        if (profCache.busy === sig) return;
        profCache.busy = sig;
        const smp = profileSamples();
        heightsOf(smp.pts).then(z => {
          const ws = profCache.waiters || [];
          profCache = { sig, data: Object.assign(smp, { z }), busy: false, waiters: [] };
          ws.forEach(f => { try { f(profCache.data); } catch (e) { /* ignore */ } });
        });
      }
      // Climb and descent of one stretch of samples. Changes under 2 m are held back (noise), but what is left
      // at the end is counted, so climb minus descent is exactly the height difference between the ends –
      // and a round trip comes out even.
      function climbOf(z, a, b) {
        let up = 0, down = 0, ref = null;
        for (let i = a; i <= b; i++) { const v = z[i]; if (v == null) continue; if (ref == null) { ref = v; continue; } if (v - ref >= 2) { up += v - ref; ref = v; } else if (ref - v >= 2) { down += ref - v; ref = v; } }
        if (ref == null) return null;
        let first = null, last = null;
        for (let i = a; i <= b && first == null; i++) if (z[i] != null) first = z[i];
        for (let i = b; i >= a && last == null; i--) if (z[i] != null) last = z[i];
        if (last > ref) up += last - ref; else down += ref - last;
        // Whole metres that still add up: climb minus descent is the difference of the rounded end heights,
        // so the legs of a round trip sum to the same climb and descent.
        const diff = Math.round(last) - Math.round(first);
        let u = Math.round(up), dn = u - diff;
        if (dn < 0) { dn = 0; u = diff; }
        return { up: u, down: dn };
      }
      // Each leg in the preview table gets its climb and descent, as soon as the heights have come.
      function showLegClimbs() {
        routeHeights(P => {
          if (!pv.isConnected || pv.style.display === 'none') return;
          let tu = 0, td = 0, any = false;
          pv.querySelectorAll('.rt-climb').forEach(el => {
            const i = +el.dataset.leg, c = climbOf(P.z, P.stopIdx[i - 1], P.stopIdx[i]);
            if (!c) { el.textContent = ''; return; }
            any = true;
            const u = Math.round(c.up), dn = Math.round(c.down);
            tu += u; td += dn;                                    // the total is the sum of what the legs show
            el.textContent = `↑ ${u} m ↓ ${dn} m`;
          });
          const tot = pv.querySelector('.rt-climb-tot');
          if (tot) tot.textContent = any ? ` · ↑ ${Math.round(tu)} m ↓ ${Math.round(td)} m` : '';
        });
      }
      function showProfile() {
        const body = pv.querySelector('.rt-prof-body'), pb = pv.querySelector('[data-a=prof]');
        if (!body) return;
        if (pb) pb.classList.toggle('on', profOpen);
        if (!profOpen) { body.innerHTML = ''; clearProfMark(); return; }
        const sig = profSig();
        if (profCache.sig === sig && profCache.data) { drawProfile(body, profCache.data); return; }
        body.innerHTML = `<div class="gm">${esc(T('Fetching heights …'))}</div>`;
        routeHeights(() => { if (profOpen && pv.isConnected) showProfile(); });
      }
      function clearProfMark() { if (profMark) { routeLayer.removeLayer(profMark); profMark = null; } }
      function drawProfile(body, P) {
        const ok = P.z.map((v, i) => [v, i]).filter(([v]) => v != null);
        if (ok.length < 2) { body.innerHTML = `<div class="gm">${esc(T('No heights found for this route.'))}</div>`; return; }
        // Fill single gaps from the neighbours, so the line is unbroken.
        const z = P.z.map((v, i) => v != null ? v : (ok.reduce((b, [w, j]) => (Math.abs(j - i) < Math.abs(b[1] - i) ? [w, j] : b), ok[0]))[0]);
        // The same as the legs add up to, so the profile and the table agree.
        let up = 0, down = 0;
        for (let k = 1; k < P.stopIdx.length; k++) { const c = climbOf(z, P.stopIdx[k - 1], P.stopIdx[k]); if (c) { up += Math.round(c.up); down += Math.round(c.down); } }
        const lo = Math.min(...z), hi = Math.max(...z), span = Math.max(10, hi - lo);
        const W = Math.max(240, Math.round(body.clientWidth || 320)), H = 120, pl = 34, pr = 8, pt = 8, pbm = 16;
        const X = d0 => pl + (W - pl - pr) * d0 / (P.tot || 1), Y = v => pt + (H - pt - pbm) * (1 - (v - (lo - span * 0.08)) / (span * 1.16));
        const line = z.map((v, i) => `${i ? 'L' : 'M'}${X(P.at[i]).toFixed(1)},${Y(v).toFixed(1)}`).join('');
        const area = `${line}L${X(P.tot).toFixed(1)},${H - pbm}L${X(0).toFixed(1)},${H - pbm}Z`;
        const stopsSvg = P.stopAt.map((d0, i) => `<line x1="${X(d0).toFixed(1)}" x2="${X(d0).toFixed(1)}" y1="${pt}" y2="${H - pbm}" class="st"/><text x="${X(d0).toFixed(1)}" y="${H - 4}" class="sn">${i < route.length ? i + 1 : 1}</text>`).join('');
        body.innerHTML = `<svg class="rt-prof-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
            <path d="${area}" class="ar"/><path d="${line}" class="ln"/>${stopsSvg}
            <text x="${pl - 4}" y="${Y(hi) + 4}" class="ax">${Math.round(hi)}</text><text x="${pl - 4}" y="${Y(lo) + 4}" class="ax">${Math.round(lo)}</text>
            <line class="cur" x1="0" x2="0" y1="${pt}" y2="${H - pbm}" style="display:none"/></svg>
          <div class="rt-prof-sum">↑ ${Math.round(up)} m · ↓ ${Math.round(down)} m · ${esc(T('lowest'))} ${Math.round(lo)} m · ${esc(T('highest'))} ${Math.round(hi)} m · ${esc(fmtDist(P.tot))}</div><div class="rt-prof-at">&nbsp;</div>
          <p class="hint rt-note">${esc(T(calcValid() ? 'Along the calculated route; heights from Kartverket (Norway) or Open-Meteo.' : 'Along the straight lines between the stops; heights from Kartverket (Norway) or Open-Meteo.'))}</p>`;
        const svg = body.querySelector('svg'), cur = svg.querySelector('.cur'), atEl = body.querySelector('.rt-prof-at');
        svg.addEventListener('mousemove', e => {
          const r = svg.getBoundingClientRect(), d0 = Math.max(0, Math.min(P.tot, (((e.clientX - r.left) / r.width) * W - pl) / (W - pl - pr) * P.tot));
          let k = 0; while (k < P.at.length - 1 && P.at[k + 1] < d0) k++;
          const x = X(P.at[k]);
          cur.setAttribute('x1', x); cur.setAttribute('x2', x); cur.style.display = '';
          atEl.textContent = `${fmtDist(P.at[k])}: ${Math.round(z[k])} m`;
          clearProfMark();
          profMark = L.circleMarker(P.pts[k], { radius: 6, color: '#fff', weight: 2, fillColor: '#8250df', fillOpacity: 1, interactive: false, ...(typeof labelPane === 'function' ? labelPane() : {}) });
          profMark.__gcct = true;
          routeLayer.addLayer(profMark);
        });
        svg.addEventListener('mouseleave', () => { cur.style.display = 'none'; atEl.innerHTML = '&nbsp;'; clearProfMark(); });
        // the playback moves the cursor too
        profApi = d0 => {
          if (!svg.isConnected) { profApi = null; return; }
          if (d0 == null) { cur.style.display = 'none'; atEl.innerHTML = '&nbsp;'; return; }
          let k = 0; while (k < P.at.length - 1 && P.at[k + 1] < d0) k++;
          const x = X(Math.min(P.tot, d0));
          cur.setAttribute('x1', x); cur.setAttribute('x2', x); cur.style.display = '';
          atEl.textContent = `${fmtDist(d0)}: ${Math.round(z[k])} m`;
        };
      }
      // --- Route calculation in the preview -----------------------------------------------------------
      const MODE_NAME = { car: 'By car', carbike: 'By car and bike', bike: 'By bike', foot: 'On foot' }, MODE_ICON = { car: 'car', carbike: 'car', bike: 'bike', foot: 'walk' };
      let calcBusy = null, calcAsk = null, calcErr = '', calcToken = 0;
      const stopName = r => (r.kind === 'cache' ? r.code : r.name);
      function drawCalc() {
        const box = pv.querySelector('.rt-calc');
        if (!box) return;
        let html = '';
        if (calcBusy) {
          html = `<div class="rt-calc-row"><span class="gm">${esc(calcBusy.msg)}</span><span class="sp"></span><button data-c="stop">${esc(T('Cancel'))}</button></div>`;
        } else if (calcAsk) {
          html = `<div class="rt-calc-ask"><b>${esc(T('A shorter order'))}</b>
            <p>${esc(T('Visiting the stops in this order saves about {t} ({b} instead of {a}):', calcAsk))}</p>
            <p class="rt-calc-ord">${calcAsk.order.map(i => `<span>${i + 1}</span> ${esc(stopName(route[i]))}`).join(' → ')}${routeLoop ? ' → <span>1</span>' : ''}</p>
            <div class="btns"><button class="primary" data-c="reorder">${esc(T('Change the order'))}</button><button data-c="keep">${esc(T('Keep my order'))}</button></div></div>`;
        } else if (calcValid()) {
          const L0 = routeCalc.legs, D = L0.reduce((a, l) => a + l.d, 0), Tt = L0.reduce((a, l) => a + l.t, 0), by = {};
          L0.forEach(l => Object.keys(l.by).forEach(k => { const kk = k === 'air' ? 'foot' : k; by[kk] = (by[kk] || 0) + l.by[k]; }));   // straight across is on foot too
          const hasAir = L0.some(l => l.segs.some(sg => sg.m === 'air' && sg.d > 5)), airD = L0.reduce((a, l) => a + (l.by.air || 0), 0);
          const parts = ['car', 'bike', 'foot'].filter(k => by[k] > 0).map(k => `<span class="rt-calc-p"><span class="rt-calc-k k-${k}"></span>${esc(T({ car: 'by car', bike: 'by bike', foot: 'on foot' }[k]))} ${esc(fmtDist(by[k]))}</span>`).join(' · ')
            + (hasAir ? ` · <span class="rt-calc-p"><span class="rt-calc-k k-air"></span>${esc(T('of it {d} through the terrain', { d: fmtDist(airD) }))}</span>` : '');
          html = `<div class="rt-calc-row">${icon(MODE_ICON[routeCalc.mode] || 'route', 15)}<b>${esc(T(routeCalc.accepted ? 'Calculated route' : 'Calculated route – shown on the map'))}</b>${routeCalc.accepted ? `<span class="rt-ok">${icon('check', 13)}${esc(T('Accepted'))}</span>` : ''}</div>
            <div class="rt-calc-sum">${esc(fmtDist(D))} · ${esc(T('about {t}', { t: fmtDur(Tt) }))}<br><span class="rt-desc">${parts}${L0.some(l => l.park) ? ` · <span class="rt-calc-p"><span class="gcct-park rt-calc-pk">${routeCalc.mode === 'bike' ? icon('bike', 11) : '<b>P</b>'}</span>${esc(T(routeCalc.mode === 'bike' ? 'where the bike is left' : 'where the car is left'))}</span>` : ''}${L0.some(l => l.bpark) ? ` · <span class="rt-calc-p"><span class="gcct-park rt-calc-pk">${icon('bike', 11)}</span>${esc(T('where the bike is left'))}</span>` : ''}</span></div>
            ${routeCalc.noTerrain ? `<p class="hint rt-calc-err">${esc(T("Kartverket's elevation model did not answer, so some bits off the path are straight lines and the times leave out the slope there. Discard and try again in a minute."))}</p>` : ''}
            ${routeCalc.unchecked ? `<p class="hint rt-calc-err">${esc(T('The roads could not be checked (the road service did not answer), so the car may be shown on tracks and trails. Discard and try again in a minute.'))}</p>` : ''}
            ${routeCalc.accepted ? '' : `<p class="hint">${esc(T('Accept it to measure the legs and the total along it.'))}</p>`}
            <label class="rt-calc-opt rt-alpha">${esc(T('See-through'))} <input type="range" min="0" max="90" step="5" value="${routeAlpha}"> <span>${routeAlpha} %</span></label>
            <div class="btns">${routeCalc.accepted ? '' : `<button class="primary" data-c="accept">${esc(T('Accept'))}</button>`}<button data-c="discard">${esc(T(routeCalc.accepted ? 'Discard the calculated route' : 'Discard'))}</button></div>`;
        } else {
          html = `<div class="rt-calc-row"><select class="rt-mode" title="${esc(T('How you travel between the geocaches'))}">${['car', 'carbike', 'bike', 'foot'].map(m => `<option value="${m}"${m === routeMode ? ' selected' : ''}>${esc(T(MODE_NAME[m]))}</option>`).join('')}</select><button data-c="go">${icon('route', 15)}<span>${esc(T('Calculate route'))}</span></button></div>
            ${routeMode === 'foot' ? `<label class="rt-calc-opt">${esc(T('Pace on foot'))} <select class="rt-pace">${PACES.map((v, k) => `<option value="${v}"${v === routePace ? ' selected' : ''}>${esc(T(['High', 'Middle', 'Low'][k]))}</option>`).join('')}</select></label>
            <label class="rt-calc-opt">${esc(T('Best way through the terrain up to'))} <select class="rt-across">${ACROSS_CHOICES.map(v => `<option value="${v}"${v === acrossMax ? ' selected' : ''}>${v ? fmtDist(v) : esc(T('never'))}</option>`).join('')}</select></label>` : ''}
            <label class="rt-calc-opt rt-alpha">${esc(T('See-through'))} <input type="range" min="0" max="90" step="5" value="${routeAlpha}"> <span>${routeAlpha} %</span></label>
            <label class="rt-calc-opt"><input type="checkbox" class="rt-opt"${routeOptimize ? ' checked' : ''}> ${esc(T('Suggest a shorter order of the stops'))}</label>
            <p class="hint">${esc(T(routeMode === 'carbike' ? 'By car as far as the car may go, then by bike as far as a bike may go, the rest on foot – and back by bike to the car. From OpenStreetMap.' : routeMode === 'foot' ? 'Along roads and paths, and in a straight line from the nearest point on the path to each geocache. From OpenStreetMap.' : (routeMode === 'bike' ? 'By bike from the start as far as a bike may go towards each geocache – not on paths, steps or ski trails – then on foot, the last bit in a straight line, and back to the bike. From OpenStreetMap.' : 'By car from the start as far as the car may go towards each geocache – closed roads, gates, tracks and ski trails stop it – then on foot, the last bit in a straight line, and back to the car. From OpenStreetMap.')))}</p>
            ${calcErr ? `<div class="gm rt-calc-err">${esc(calcErr)}</div>` : ''}`;
        }
        box.innerHTML = html;
        const on = (k, f) => { const b = box.querySelector(`[data-c=${k}]`); if (b) b.onclick = f; };
        const al = box.querySelector('.rt-alpha input');
        if (al) al.oninput = () => { setRouteAlpha(+al.value); const sp = box.querySelector('.rt-alpha span'); if (sp) sp.textContent = routeAlpha + ' %'; };
        const acr = box.querySelector('.rt-across');
        if (acr) acr.onchange = () => { acrossMax = +acr.value; try { localStorage.setItem('gcct.routeAcross', String(acrossMax)); } catch (e) { /* ignore */ } };
        const pc = box.querySelector('.rt-pace');
        if (pc) pc.onchange = () => { routePace = +pc.value; try { localStorage.setItem('gcct.routePace', String(routePace)); } catch (e) { /* ignore */ } };
        const opt = box.querySelector('.rt-opt');
        if (opt) opt.onchange = () => { routeOptimize = opt.checked; try { localStorage.setItem('gcct.routeOptimize', routeOptimize ? '1' : '0'); } catch (e) { /* ignore */ } };
        const sel = box.querySelector('.rt-mode');
        if (sel) sel.onchange = () => { routeMode = sel.value; try { localStorage.setItem('gcct.routeMode', routeMode); } catch (e) { /* ignore */ } drawCalc(); };
        on('go', startCalc);
        on('stop', () => { calcToken++; calcBusy = null; calcAsk = null; drawCalc(); });
        on('keep', () => { const tok = calcAsk.tok; calcAsk = null; runLegs(tok); });
        on('reorder', () => {
          const { order, tok } = calcAsk; calcAsk = null;
          route = order.map(i => route[i]); saveRoute(); drawRoute(); drawRouteList(); drawList();
          runLegs(tok);
        });
        on('accept', () => { routeCalc.accepted = true; saveCalc(); preview(true, false); drawRouteList(); });
        on('discard', () => { routeCalc = null; saveCalc(); drawRoute(); preview(true, false); drawRouteList(); });
      }
      const calcFail = e => { calcBusy = null; calcErr = T('Could not calculate the route: {e}', { e: (e && e.message) || String(e) }); drawCalc(); };
      async function startCalc() {
        const tok = ++calcToken;
        calcErr = ''; calcAsk = null;
        try {
          const n = route.length, endFixed = !routeLoop && route[n - 1].kind !== 'cache';
          const movable = n - 1 - (endFixed ? 1 : 0);
          if (routeOptimize && movable >= 2 && n <= 60) {
            calcBusy = { msg: T('Checking the order of the stops …') }; drawCalc();
            const tm = Date.now();
            const c = await costMatrix(route, routeMode);
            routeDebug.push({ orderMs: Date.now() - tm });
            if (tok !== calcToken) return;
            const o = bestOrder(c, n, endFixed);
            const cost = ord => { let v = 0; for (let k = 1; k < ord.length; k++) v += c[ord[k - 1]][ord[k]]; return routeLoop ? v + c[ord[ord.length - 1]][0] : v; };
            const cur = route.map((r, i) => i), a = cost(cur), b = cost(o);
            if (o.some((x, k) => x !== k) && a - b > 60 && b < a * 0.97) {
              calcBusy = null; calcAsk = { tok, order: o, a: fmtDur(a), b: fmtDur(b), t: fmtDur(a - b) }; drawCalc();
              return;                                   // waits for your answer
            }
          }
          await runLegs(tok);
        } catch (e) { if (tok === calcToken) calcFail(e); }
      }
      async function runLegs(tok) {
        if (tok !== calcToken) return;
        try {
          const stops = routeStops(), sig = stopsSig(), mode = routeMode;
          calcBusy = { msg: T('Calculating the route …') }; drawCalc();
          const legs = await calcLegs(stops, mode, (i, n) => { if (tok === calcToken) { calcBusy = { msg: i ? T('Calculating the route … leg {i} of {n}', { i, n }) : T('Fetching the roads from OpenStreetMap …') }; drawCalc(); } });
          if (tok !== calcToken) return;
          // A stop that can only be reached across water (a geocache on an island, say): no route.
          // (also on foot or by bike along a long straight stretch – a ferry line in OpenStreetMap; a bridge is
          // drawn over the water in the map, so it does not count)
          const wetLeg = async sg => {
            if (sg.m === 'car' || sg.d < 30) return false;
            for (let j = 1; j < sg.pts.length; j++) {
              const p0 = { lat: sg.pts[j - 1][0], lng: sg.pts[j - 1][1] }, p1 = { lat: sg.pts[j][0], lng: sg.pts[j][1] };
              if ((sg.m === 'air' || distM(p0, p1) > 60) && (await wetM(p0, p1)).wet > 20) return true;
            }
            return false;
          };
          for (let i = 0; i < legs.length; i++) for (const sg of legs[i].segs) {
            if (await wetLeg(sg)) {
              const k = routeLoop && i === legs.length - 1 ? 0 : i + 1;
              throw new Error(T('stop {n} ({name}) cannot be reached without crossing water', { n: k + 1, name: stopName(stops[i + 1]) }));
            }
          }
          // the straight bits through the terrain, and the times on foot by the slope
          const tT = Date.now();
          await terrainLegs(legs, (i, n) => { if (tok === calcToken) { calcBusy = { msg: T('Finding the way through the terrain … {i} of {n}', { i, n }) }; drawCalc(); } });
          routeDebug.push({ terrainMs: Date.now() - tT });
          if (tok !== calcToken) return;
          const ms = k => { const x = routeDebug.find(e => e[k] != null); return x ? x[k] : null; }, op = routeDebug.find(e => e.overpass);
          const sec = v => (v == null ? '–' : (v / 1000).toFixed(1) + ' s');
          const vh = routeDebug.filter(e => e.valhallaMs != null).map(e => e.valhallaMs);
          const timing = `${T('Order')} ${sec(ms('orderMs'))} · ${T('drives')} ${sec(ms('drivesMs'))}${vh.length ? ` (${T('road check')} ${sec(vh.reduce((x, y) => x + y, 0))})` : ''} · ${T('walks')} ${sec(ms('walksAfterMs'))} · ${T('terrain')} ${sec(ms('terrainMs'))}`;
          routeCalc = { id: Date.now().toString(36), sig, mode, legs, accepted: false, unchecked: mode !== 'foot' && !!calcLegs.unchecked, noTerrain: terrainFailed, timing };
          saveCalc(); calcBusy = null;
          drawRoute();
          if (routeOpen() && pvOn()) preview(true, false);
          try {
            const b = L.latLngBounds([]);
            legs.forEach(l => l.segs.forEach(sg => sg.pts.forEach(p => b.extend(p))));
            const fa = freeArea(d);
            if (b.isValid()) map.fitBounds(b, { paddingTopLeft: fa.tl, paddingBottomRight: fa.br, maxZoom: 17 });
          } catch (e) { /* ignore */ }
        } catch (e) { if (tok === calcToken) calcFail(e); }
      }
      // --- Playback: you, moving along the route --------------------------------------------------------
      // Along the calculated route when there is one (at its own pace by car, bike and on foot), otherwise
      // along the straight lines at walking pace. The pace is a choice: ×10 … ×600 real time.
      const PLAY_SPEEDS = [10, 30, 60, 120, 300, 600];
      let playSpeed = 60;
      try { playSpeed = +localStorage.getItem('gcct.playSpeed') || 60; } catch (e) { /* ignore */ }
      if (!PLAY_SPEEDS.includes(playSpeed)) playSpeed = 60;
      const play = { on: false, t: 0, tl: null, raf: 0, last: 0, marker: null, sig: '' };
      // The timeline: pieces with points, their cumulated distance and the time each one takes.
      function playTimeline() {
        const pieces = [];
        let T0 = 0, D0 = 0;
        const add = (pts, m, dur, legIdx) => {
          if (pts.length < 2) return;
          const cum = [0];
          for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + distM({ lat: pts[k - 1][0], lng: pts[k - 1][1] }, { lat: pts[k][0], lng: pts[k][1] }));
          const len = cum[cum.length - 1];
          pieces.push({ pts, cum, len, m, t0: T0, t1: T0 + Math.max(0.5, dur), d0: D0, leg: legIdx });
          T0 += Math.max(0.5, dur); D0 += len;
        };
        if (calcValid()) routeCalc.legs.forEach((l, i) => l.segs.forEach(sg => add(sg.pts, sg.m, sg.t, i)));
        else { const st = routeStops(); for (let i = 1; i < st.length; i++) { const a = [+st[i - 1].lat, +st[i - 1].lng], b = [+st[i].lat, +st[i].lng]; add([a, b], 'foot', distM({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }) / 1.3, i - 1); } }
        return { pieces, T: T0, D: D0 };
      }
      function playAt(t) {
        const tl = play.tl, p = tl.pieces.find(x => t <= x.t1) || tl.pieces[tl.pieces.length - 1];
        const f = Math.max(0, Math.min(1, (t - p.t0) / (p.t1 - p.t0))), want = p.len * f;
        let k = 1; while (k < p.cum.length - 1 && p.cum[k] < want) k++;
        const a = p.pts[k - 1], b = p.pts[k], sl = (p.cum[k] - p.cum[k - 1]) || 1, u = Math.max(0, Math.min(1, (want - p.cum[k - 1]) / sl));
        return { ll: L.latLng(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u), m: p.m, d: p.d0 + want, leg: p.leg };
      }
      const clock = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0'); };
      function playMarkerIcon(m) {
        const ic = m === 'car' ? 'car' : m === 'bike' ? 'bike' : 'walk';
        return L.divIcon({ className: 'gcct-me gcct-me-' + (m === 'air' ? 'foot' : m), html: icon(ic, 14), iconSize: [24, 24], iconAnchor: [12, 12] });
      }
      function playShow() {
        const s = playAt(play.t);
        if (!play.marker) {
          play.marker = L.marker(s.ll, { interactive: false, keyboard: false, zIndexOffset: 1000, ...(typeof labelPane === 'function' ? labelPane() : {}), icon: playMarkerIcon(s.m) });
          play.marker.__gcct = true; play.marker.__m = s.m;
          playLayer.addLayer(play.marker);
          clearInterval(play.watch); play.watch = setInterval(() => { if (!d.isConnected) playStop(); }, 1000);
        } else {
          play.marker.setLatLng(s.ll);
          if (play.marker.__m !== s.m) { play.marker.__m = s.m; play.marker.setIcon(playMarkerIcon(s.m)); }
        }
        // keep yourself in view, in the part of the map the dialog leaves free – only while playing (or when
        // you move the slider): a paused or finished playback must not pull the map back when you pan it
        if (play.on || play.follow) try {
          const fa = freeArea(d), sz = map.getSize(), p = map.latLngToContainerPoint(s.ll);
          if (p.x < fa.tl[0] || p.y < fa.tl[1] || p.x > sz.x - fa.br[0] || p.y > sz.y - fa.br[1]) {
            play.panning = true; showInFree(s.ll, map.getZoom(), d); setTimeout(() => { play.panning = false; }, 400);
          }
        } catch (e) { /* ignore */ }
        if (profApi) profApi(s.d);
        const at = pv.querySelector('.rt-play-at');
        if (at) at.textContent = `${clock(play.t)} / ${clock(play.tl.T)} · ${fmtDist(s.d)} · ${T('leg {i}', { i: s.leg + 1 })}`;
        const bar = pv.querySelector('.rt-play-bar');
        if (bar) bar.value = String(Math.round(1000 * play.t / (play.tl.T || 1)));
      }
      function playTick(now) {
        if (!play.on) return;
        if (!d.isConnected) { playStop(); return; }          // the route window was closed
        const dt = Math.min(0.25, (now - play.last) / 1000);
        play.last = now;
        play.t = Math.min(play.tl.T, play.t + dt * playSpeed);
        playShow();
        if (play.t >= play.tl.T) { playStop(); return; }      // at the end: stopped, the map is yours again
        play.raf = requestAnimationFrame(playTick);
      }
      function playStart() {
        const sig = profSig();
        if (!play.tl || play.sig !== sig) { play.tl = playTimeline(); play.sig = sig; play.t = 0; }
        if (!play.tl.pieces.length) return;
        if (play.t >= play.tl.T) play.t = 0;
        play.on = true; play.last = performance.now();
        cancelAnimationFrame(play.raf); play.raf = requestAnimationFrame(playTick);
        drawPlay();
      }
      function playPause() { play.on = false; cancelAnimationFrame(play.raf); drawPlay(); }
      function playStop() {
        play.on = false; cancelAnimationFrame(play.raf); play.t = 0; play.tl = null;
        clearInterval(play.watch);
        if (play.marker) { playLayer.removeLayer(play.marker); play.marker = null; }
        if (profApi) profApi(null);
        drawPlay();
      }
      function drawPlay() {
        const box = pv.querySelector('.rt-play');
        if (!box) return;
        const started = !!play.tl;
        box.innerHTML = `<div class="rt-calc-row">
            <button data-p="${play.on ? 'pause' : 'play'}" class="${play.on ? 'on' : ''}">${play.on ? '❚❚' : '▶'} <span>${esc(T(play.on ? 'Pause' : started ? 'Continue' : 'Play the route'))}</span></button>
            ${started ? `<button data-p="stop" title="${esc(T('Stop'))}">■</button>` : ''}
            <select class="rt-play-speed" title="${esc(T('Pace'))}">${PLAY_SPEEDS.map(v => `<option value="${v}"${v === playSpeed ? ' selected' : ''}>×${v}</option>`).join('')}</select>
            <span class="rt-desc">${esc(T(calcValid() ? 'along the calculated route' : 'straight lines, walking pace'))}</span></div>
          ${started ? `<input type="range" class="rt-play-bar" min="0" max="1000" value="0"><div class="rt-desc rt-play-at">&nbsp;</div>` : ''}`;
        const on = (k, f) => { const b = box.querySelector(`[data-p=${k}]`); if (b) b.onclick = f; };
        on('play', playStart); on('pause', playPause); on('stop', playStop);
        const sel = box.querySelector('.rt-play-speed');
        sel.onchange = () => { playSpeed = +sel.value; try { localStorage.setItem('gcct.playSpeed', String(playSpeed)); } catch (e) { /* ignore */ } };
        const bar = box.querySelector('.rt-play-bar');
        if (bar) bar.oninput = () => { play.t = play.tl.T * (+bar.value) / 1000; play.follow = true; playShow(); play.follow = false; };
        if (started) playShow();
      }
      // The preview in two tabs, as the layers window: the route itself (calculation, playback, profile, stops)
      // and what to take it along on (GPS, Geocaching.com, paper) – so neither has to share the height.
      let pvTab = 'route';
      const pvOn = () => d.querySelector('.rt-tabs').style.display !== 'none';   // in the preview, whichever tab
      function showPvTab(t) {
        if (t) pvTab = t;
        pv.style.display = t === 'route' ? '' : 'none';
        d.querySelector('.rt-outpane').style.display = t === 'out' ? '' : 'none';
        d.querySelectorAll('.rt-tabs .tab').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
      }
      d.querySelectorAll('.rt-tabs .tab').forEach(b => { b.onclick = () => showPvTab(b.dataset.tab); });
      function preview(on, refit = true) {
        editEls.forEach(el => { el.style.display = on ? 'none' : ''; });
        d.querySelector('.rt-pv-btns').style.display = on ? '' : 'none';
        d.querySelector('.rt-tabs').style.display = on ? '' : 'none';
        showPvTab(on ? pvTab : null);
        if (!on) return;
        let tot = 0, totT = 0;
        const pts = routeStops(), cOn = calcOn();
        const rows = pts.map((r, i) => {
          const leg = !i ? 0 : cOn ? routeCalc.legs[i - 1].d : distM(L.latLng(pts[i - 1].lat, pts[i - 1].lng), L.latLng(r.lat, r.lng));
          tot += leg; if (i && cOn) totT += routeCalc.legs[i - 1].t;
          const legTxt = !i ? '' : cOn ? `${fmtDist(leg)} · ${fmtDur(routeCalc.legs[i - 1].t)}` : legTextStraight(i, pts);
          return `<tr data-i="${i % route.length}"><td><span class="rt-n">${i < route.length ? i + 1 : 1}</span></td><td class="rt-go">${typeIcon(r)}<b>${esc(r.kind === 'cache' ? r.code : r.name)}</b>${r.kind === 'cache' && r.name ? `<div class="rt-desc">${esc(r.name)}</div>` : ''}</td>
            <td class="mono">${esc(fmtDMM(r.lat, r.lng)).replace(/[\s\u00a0]+([EW])[\s\u00a0]/, '<br>$1 ')}</td><td class="num">${i ? `${esc(legTxt)}<div class="rt-desc rt-climb" data-leg="${i}"></div><div class="rt-desc">${esc(T('Total'))} ${esc(fmtDist(tot))}${cOn ? ' · ' + esc(fmtDur(totT)) : ''}</div>` : '–'}</td></tr>`;
        }).join('');
        pv.innerHTML = `${route.length > 1 ? '<div class="rt-calc"></div><div class="rt-play"></div>' : ''}<div class="rt-prof">${route.length > 1 ? `<button data-a="prof">${icon('dt', 15)}<span>${esc(T('Elevation profile'))}</span></button>` : ''}<div class="rt-prof-body"></div></div>
          <p class="hint">${esc(T('This is what the GPX file will contain – the map shows the whole route.'))}</p>
          <div class="rt-tbl"><table><thead><tr><th></th><th>${esc(T('Name in GPS'))} / ${esc(T('Description'))}</th><th>${esc(T('Coordinates'))}</th><th class="num">${esc(T('Leg'))}</th></tr></thead><tbody>${rows}</tbody></table></div>
          <p class="hint rt-note">${esc(T('{n} stops · {d}', { n: route.length, d: fmtDist(routeLength()) }))}${routeLoop && route.length > 1 ? ' · ' + esc(T('round trip')) : ''}<span class="rt-climb-tot"></span>${cOn ? ` · ${esc(fmtDur(routeCalc.legs.reduce((a, l) => a + l.t, 0)))} · ${esc(T('Along the calculated route.'))}` : ` · ${esc(T('Straight-line distances; the way there is always longer.'))}`}</p>`;
        pv.querySelectorAll('.rt-go').forEach(el => el.onclick = () => goStop(+el.closest('tr').dataset.i));
        const pb = pv.querySelector('[data-a=prof]');
        if (pb) pb.onclick = () => { profOpen = !profOpen; showProfile(); };
        drawCalc(); drawPlay();
        if (profOpen) showProfile();
        if (route.length > 1) showLegClimbs();
        if (refit) fitRoute(d);
      }
      d.querySelector('[data-a=preview]').onclick = () => preview(true);
      d.querySelector('[data-a=back]').onclick = () => { clearProfMark(); playStop(); preview(false); };
      function changed() { saveRoute(); drawRoute(); drawRouteList(); drawList(); }
      routeDlg = d; routeRefresh = () => { if (play.on || play.panning) return; drawRouteList(); drawList(); if (pvOn()) preview(true, false); };
      d.querySelector('[data-a=sort]').onclick = () => {          // nearest neighbour from the first stop
        if (route.length < 3) return;
        const rest = route.slice(1), out = [route[0]];
        while (rest.length) {
          const last = out[out.length - 1];
          let bi = 0, bd = Infinity;
          rest.forEach((r, i) => { const dd = distM(L.latLng(last.lat, last.lng), L.latLng(r.lat, r.lng)); if (dd < bd) { bd = dd; bi = i; } });
          out.push(rest.splice(bi, 1)[0]);
        }
        route = out; changed();
      };
      d.querySelector('[data-a=clear]').onclick = () => { route = []; routeTitle = ''; changed(); if (api.closeDialog) api.closeDialog(); };
      const loopBox = d.querySelector('[data-a=loop]');
      loopBox.checked = routeLoop;
      loopBox.onchange = () => { setRouteLoop(loopBox.checked); changed(); };
      // Full cache data is a choice, off unless you turn it on (remembered for the session).
      const fullBox = d.querySelector('[data-a=full]');
      try { fullBox.checked = sessionStorage.getItem('gcct.gpxFull') === '1'; } catch (e) { /* ignore */ }
      fullBox.onchange = () => { try { sessionStorage.setItem('gcct.gpxFull', fullBox.checked ? '1' : '0'); } catch (e) { /* ignore */ } };
      // Save as a list on geocaching.com (a bookmark list: it shows up under Lists in the Geocaching app). Only
      // the geocaches go in – pins and the calculated route cannot be in such a list.
      const bmBox = d.querySelector('.rt-bm:not(.rt-pr)'), bmName = d.querySelector('[data-a=bmname]'), bmMsg = d.querySelector('.rt-bm-msg');
      const bmSaveBtn = d.querySelector('[data-a=bmsave]');
      d.querySelector('[data-a=bm]').onclick = () => {
        if (bmBox.style.display !== 'none') { bmBox.style.display = 'none'; return; }
        const n = new Set(route.filter(x => x.kind === 'cache' && /^GC[0-9A-Z]+$/i.test(x.code || '')).map(x => x.code.toUpperCase())).size;
        bmName.value = routeTitle || T('Route') + ' ' + gpxStamp().slice(0, 16);
        if (prBox) prBox.style.display = 'none';
        bmMsg.textContent = n ? T('{n} geocaches go in the list, in the order of the route; pins do not.', { n }) : T('There are no geocaches in the route.');
        bmSaveBtn.disabled = !n;
        bmBox.style.display = '';
        bmName.focus(); bmName.select();
      };
      bmName.oninput = () => { bmSaveBtn.disabled = !bmName.value.trim(); };
      d.querySelector('[data-a=bmcancel]').onclick = () => { bmBox.style.display = 'none'; };
      bmName.onkeydown = e => { if (e.key === 'Enter') bmSaveBtn.click(); if (e.key === 'Escape') { e.stopPropagation(); bmBox.style.display = 'none'; } };
      bmSaveBtn.onclick = async () => {
        const name = bmName.value.trim();
        if (!name || bmSaveBtn.disabled) return;
        routeTitle = name;
        bmSaveBtn.disabled = true; bmMsg.textContent = T('Saving …');
        try {
          const r = await saveRouteAsList(name);
          bmMsg.innerHTML = T('Saved as the list {link} – {n} geocaches. Open it under Lists in the Geocaching app.', {
            link: `<a href="/plan/lists/${encodeURIComponent(r.ref)}" target="_blank" rel="noopener">${esc(name)}</a>`, n: r.n });
          bmSaveBtn.disabled = false;                      // saving again makes another list
        } catch (err) {
          bmMsg.textContent = T('Could not save the list: {e}', { e: err.message || String(err) });
          bmSaveBtn.disabled = false;
        }
      };
      // On paper: a page of its own with a map of the route and everything about the stops, to print.
      // First a title (as for a list; the same name is offered for both), then the page.
      const prBox = d.querySelector('.rt-pr'), prName = d.querySelector('[data-a=prname]'), prGo = d.querySelector('[data-a=prgo]');
      d.querySelector('[data-a=print]').onclick = () => {
        if (!route.length) return;
        if (prBox.style.display !== 'none') { prBox.style.display = 'none'; return; }
        bmBox.style.display = 'none';
        prName.value = routeTitle || T('Route') + ' ' + gpxStamp().slice(0, 10);
        prGo.disabled = false; prBox.style.display = '';
        d.querySelector('[data-a=prgrid]').checked = !!load('gcct.printGrid', false);
        prName.focus(); prName.select();
      };
      prName.oninput = () => { prGo.disabled = !prName.value.trim(); };
      prName.onkeydown = e => { if (e.key === 'Enter') prGo.click(); if (e.key === 'Escape') { e.stopPropagation(); prBox.style.display = 'none'; } };
      d.querySelector('[data-a=prcancel]').onclick = () => { prBox.style.display = 'none'; };
      prGo.onclick = async e => {
        const b = e.currentTarget, title = prName.value.trim();
        if (!route.length || b.disabled || !title) return;
        routeTitle = title;
        const grid = d.querySelector('[data-a=prgrid]').checked; save('gcct.printGrid', grid);
        b.disabled = true;
        try { await printTab(() => routePrintPage(title, grid)); } finally { b.disabled = false; }
      };
      async function routePrintPage(title, grid) {
        const stops = routeStops(), cOn = calcValid(), legs = cOn ? routeCalc.legs : null;   // as on the map: shown, accepted or not
        const lls = stops.map(r => L.latLng(r.lat, r.lng));
        if (cOn) legs.forEach(l => l.segs.forEach(sg => sg.pts.forEach(q => lls.push(L.latLng(q[0], q[1])))));
        const B = L.latLngBounds(lls);
        // The map: the whole route fitted into the map on screen, its tiles copied (the background you have
        // chosen, overlays, the site's caches), then the view put back as it was.
        const was = { c: map.getCenter(), z: map.getZoom() };
        try { if (lls.length > 1) map.fitBounds(B, { padding: [44, 44], maxZoom: 17, animate: false }); else map.setView(lls[0], 16, { animate: false }); } catch (e) { /* ignore */ }
        const S = await snapMap({ minMs: 3200, box: (cp, rr) => {
          const nw = cp(B.getNorthWest()), se = cp(B.getSouthEast()), pad = 30;
          let bx = [Math.max(0, Math.min(nw.x, se.x) - pad), Math.max(0, Math.min(nw.y, se.y) - pad), Math.min(rr.width, Math.max(nw.x, se.x) + pad), Math.min(rr.height, Math.max(nw.y, se.y) + pad)];
          // Never a thin strip: at least 0.6 as high as wide (and half as wide as high), widened evenly
          // round the route as far as the map on screen reaches.
          const grow = (lo, hi, want, max) => {
            if (hi - lo >= want) return [lo, hi];
            want = Math.min(want, max); let a = (lo + hi - want) / 2, b = a + want;
            if (a < 0) { b -= a; a = 0; } if (b > max) { a -= b - max; b = max; }
            return [Math.max(0, a), Math.min(max, b)];
          };
          [bx[1], bx[3]] = grow(bx[1], bx[3], (bx[2] - bx[0]) * 0.6, rr.height);
          [bx[0], bx[2]] = grow(bx[0], bx[2], (bx[3] - bx[1]) * 0.5, rr.width);
          return bx;
        } });
        const { W, H, x0, y0, cp } = S;
        if (grid) { S.gf = Math.max(11, Math.max(S.W, S.H) / 65); S.gm = Math.round(S.gf * 2); }
        const XY = (lat, lng) => { const q = cp(L.latLng(lat, lng)); return [(q.x - x0).toFixed(1), (q.y - y0).toFixed(1)]; };
        let lines = '';
        if (cOn) {
          legs.forEach(l => l.segs.forEach(sg => {
            const st = CALC_STYLE[sg.m] || CALC_STYLE.foot;
            lines += `<polyline points="${(sg.m === 'air' ? airPts(sg.pts) : sg.pts).map(q => XY(q[0], q[1]).join(',')).join(' ')}" fill="none" stroke="${st.color}" stroke-width="4" stroke-linejoin="round" stroke-linecap="${sg.m === 'air' ? 'butt' : 'round'}"${sg.m === 'air' ? ' stroke-dasharray="9 6"' : ''}/>`;
          }));
        } else if (stops.length > 1) {
          lines = stops.slice(1).map((r, i) => airPts([[stops[i].lat, stops[i].lng], [r.lat, r.lng]])).map(ab => `<polyline points="${ab.map(q => XY(q[0], q[1]).join(',')).join(' ')}" fill="none" stroke="#8250df" stroke-width="3" stroke-dasharray="8 6"/>`).join('');
        }
        let marks = '';
        if (cOn) {
          const seen = new Set();
          legs.forEach(l => [[l.park, routeCalc.mode === 'bike' ? 'S' : 'P'], [l.bpark, 'S']].forEach(([sp, k]) => {
            if (!sp) return; const key = k + sp[0].toFixed(5) + sp[1].toFixed(5); if (seen.has(key)) return; seen.add(key);
            const [x, y] = XY(sp[0], sp[1]);
            marks += `<rect x="${x - 8}" y="${y - 8}" width="16" height="16" rx="3" fill="#0b5cad" stroke="#fff" stroke-width="1.5"/><text x="${x}" y="${+y + 4}" class="pk">${k === 'S' ? '🚲' : 'P'}</text>`;
          }));
        }
        // The stop numbers beside the spot, not on it, so the cache icon there is seen: a corner free of the
        // other stops and the numbers already placed, tied to the spot with a short line.
        const spots = route.map(r => XY(r.lat, r.lng).map(Number)), placedN = [];
        const OFF = [[-19, -19], [19, -19], [-19, 19], [19, 19], [0, -27], [-27, 0], [27, 0], [0, 27]];
        route.forEach((r, i) => {
          const [x, y] = spots[i];
          const cost = ([dx, dy]) => { const cx = x + dx, cy = y + dy; let c = 0;
            spots.forEach(([sx, sy], j) => { if (j !== i) { const d = Math.hypot(sx - cx, sy - cy); if (d < 22) c += 22 - d; } });
            placedN.forEach(([px2, py2]) => { const d = Math.hypot(px2 - cx, py2 - cy); if (d < 22) c += 3 * (22 - d); });
            if (cx < 10 || cy < 10 || cx > W - 10 || cy > H - 10) c += 40;
            return c; };
          const o = OFF.reduce((b, q) => (cost(q) < cost(b) ? q : b), OFF[0]), cx = x + o[0], cy = y + o[1];
          placedN.push([cx, cy]);
          const len = Math.hypot(o[0], o[1]), ux = o[0] / len, uy = o[1] / len;   // the line starts outside the icon
          marks += `<line x1="${(x + ux * 12).toFixed(1)}" y1="${(y + uy * 12).toFixed(1)}" x2="${cx}" y2="${cy}" stroke="#8250df" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="9" fill="#8250df" stroke="#fff" stroke-width="2"/><text x="${cx}" y="${cy + 4}" class="n">${i + 1}</text>`;
        });
        try { map.setView(was.c, was.z, { animate: false }); } catch (e) { /* ignore */ }
        // heights, when there are some to be had (as for the elevation profile)
        let P = null;
        if (route.length > 1) P = await Promise.race([new Promise(res => routeHeights(res)), new Promise(res => setTimeout(() => res(null), 9000))]);
        let prof = '', climbs = null;
        if (P && P.z && P.z.some(v => v != null)) {
          const ok = P.z.map((v, i) => [v, i]).filter(([v]) => v != null);
          const z = P.z.map((v, i) => v != null ? v : ok.reduce((bb, [ww, j]) => (Math.abs(j - i) < Math.abs(bb[1] - i) ? [ww, j] : bb), ok[0])[0]);
          climbs = [];
          for (let k = 1; k < P.stopIdx.length; k++) climbs.push(climbOf(z, P.stopIdx[k - 1], P.stopIdx[k]));
          const up = climbs.reduce((a, c) => a + (c ? c.up : 0), 0), dn = climbs.reduce((a, c) => a + (c ? c.down : 0), 0);
          const lo = Math.min(...z), hi = Math.max(...z), span = Math.max(10, hi - lo), PW = 680, PH = 130, pl = 36, pr = 8, pt = 8, pb = 18;
          const X = v => pl + (PW - pl - pr) * v / (P.tot || 1), Y = v => pt + (PH - pt - pb) * (1 - (v - (lo - span * 0.08)) / (span * 1.16));
          const ln = z.map((v, i) => `${i ? 'L' : 'M'}${X(P.at[i]).toFixed(1)},${Y(v).toFixed(1)}`).join('');
          prof = `<h2>${esc(T('Elevation profile'))}</h2><svg viewBox="0 0 ${PW} ${PH}" class="prof"><path d="${ln}L${X(P.tot)},${PH - pb}L${X(0)},${PH - pb}Z" fill="#e9e2fb"/><path d="${ln}" fill="none" stroke="#8250df" stroke-width="2"/>
            ${P.stopAt.map((d0, i) => `<line x1="${X(d0)}" x2="${X(d0)}" y1="${pt}" y2="${PH - pb}" stroke="#999" stroke-dasharray="2 3"/><text x="${X(d0)}" y="${PH - 5}" class="sn">${i < route.length ? i + 1 : 1}</text>`).join('')}
            <text x="${pl - 4}" y="${Y(hi) + 4}" class="ax">${Math.round(hi)}</text><text x="${pl - 4}" y="${Y(lo) + 4}" class="ax">${Math.round(lo)}</text></svg>
            <p class="sm">↑ ${Math.round(up)} m · ↓ ${Math.round(dn)} m · ${esc(T('lowest'))} ${Math.round(lo)} m · ${esc(T('highest'))} ${Math.round(hi)} m</p>`;
        }
        // the stops
        let tot = 0, totT = 0;
        const rows = stops.map((r, i) => {
          const ci = r.kind === 'cache' ? (CACHE_INFO.get(r.code) || {}) : {};
          const leg = !i ? 0 : cOn ? legs[i - 1].d : distM(L.latLng(stops[i - 1].lat, stops[i - 1].lng), L.latLng(r.lat, r.lng));
          tot += leg; if (i && cOn) totT += legs[i - 1].t;
          const c = climbs && i ? climbs[i - 1] : null;
          const dt = ci.diff != null && ci.terr != null ? `${ci.diff}/${ci.terr}` : '';
          return `<tr><td class="n"><span>${i < route.length ? i + 1 : 1}</span></td><td>${typeIcon(r)}</td><td><b>${esc(r.kind === 'cache' ? r.code : r.name)}</b>${r.kind === 'cache' && r.name ? `<div>${esc(r.name)}</div>` : ''}${ci.solved ? `<div class="sm">${esc(T('Solved'))}</div>` : ''}</td>
            <td>${esc(dt)}</td><td class="mono">${esc(fmtDMM(r.lat, r.lng))}</td>
            <td class="r">${i ? `${esc(cOn ? fmtDist(leg) + ' · ' + fmtDur(legs[i - 1].t) : legTextStraight(i, stops))}${c ? `<div class="sm">↑ ${Math.round(c.up)} m ↓ ${Math.round(c.down)} m</div>` : ''}` : '–'}</td>
            <td class="r">${i ? esc(fmtDist(tot) + (cOn ? ' · ' + fmtDur(totT) : '')) : ''}</td></tr>`;
        }).join('');
        const modeTxt = cOn ? T(MODE_NAME[routeCalc.mode] || 'Calculated route') : T('Straight-line distances; the way there is always longer.');
        const legend = cOn ? `<p class="sm lg">${[['car', 'by car'], ['bike', 'by bike'], ['foot', 'on foot'], ['air', 'through the terrain']].filter(([m]) => legs.some(l => l.segs.some(sg => sg.m === m)))
          .map(([m, t]) => `<span><i style="border-top:4px ${m === 'air' ? 'dashed' : 'solid'} ${CALC_STYLE[m].color}"></i>${esc(T(t))}</span>`).join('')}</p>` : '';
        title = title || T('Route') + ' ' + gpxStamp().slice(0, 10);
        return printHead(title, PRINT_CSS(S) + `
          .prof{width:100%;height:auto} .prof text{font:10px system-ui,sans-serif;fill:#59636e} .prof .sn{text-anchor:middle} .prof .ax{text-anchor:end}
          table{width:100%;border-collapse:collapse;font-size:9.5pt} th{text-align:left;border-bottom:1.5px solid #8c959f;padding:4px 5px;font-size:8.5pt;color:#59636e}
          td{border-bottom:1px solid #d8dee4;padding:4px 5px;vertical-align:top} tr{break-inside:avoid}
          td.n span{display:inline-block;min-width:18px;height:18px;border-radius:9px;background:#8250df;color:#fff;font-weight:700;font-size:8.5pt;text-align:center;line-height:18px}
          td.mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:8.5pt;white-space:nowrap} td.r,th.r{text-align:right;white-space:nowrap}
          .sm{color:#59636e;font-size:8.5pt} .rt-ic{width:16px;height:16px;display:inline-block;vertical-align:middle} .rt-ic svg{width:15px;height:15px}
          .lg span{margin-right:12px;white-space:nowrap} .lg i{display:inline-block;width:22px;margin-right:5px;vertical-align:middle}`) + `
          <h1>${esc(title)}</h1>
          <p class="sub">${esc(T('{n} stops · {d}', { n: route.length, d: fmtDist(routeLength()) }))}${cOn ? ' · ' + esc(T('about {t}', { t: fmtDur(totT) })) : ''}${routeLoop && route.length > 1 ? ' · ' + esc(T('round trip')) : ''} · ${esc(modeTxt)}</p>
          ${mapFigure(S, lines, marks)}${legend}${(a => a ? `<p class="attr">${esc(a)}</p>` : '')(mapAttribution())}
          ${prof}
          <h2>${esc(T('Stops'))}</h2>
          <table><thead><tr><th>#</th><th></th><th>${esc(T('Geocache'))}</th><th>D/T</th><th>${esc(T('Coordinates'))}</th><th class="r">${esc(T('Leg'))}</th><th class="r">${esc(T('Total'))}</th></tr></thead><tbody>${rows}</tbody></table>
` + printFoot();
      }
      d.querySelector('[data-a=gpx]').onclick = async e => {
        const b = e.currentTarget;
        if (!route.length || b.disabled) return;
        b.disabled = true;
        try {
          const full = !!(fullBox && fullBox.checked);
          const { text, failed } = await routeGpx((n, of) => { if (n === 1 && of > 1) toast(T('Fetching {n} geocaches …', { n: of })); }, full);
          saveFile(text, `route-${fileStamp()}.gpx`, 'application/gpx+xml');
          if (failed.length) toast(T('Could not fetch {list} – only in the route, without description.', { list: failed.join(', ') }));
        } finally { b.disabled = false; }
      };
      function goStop(i) { const r = route[i]; if (r) { try { showInFree(L.latLng(r.lat, r.lng), Math.max(map.getZoom(), 16), d); } catch (e) { map.setView(L.latLng(r.lat, r.lng), Math.max(map.getZoom(), 16)); } } }
      q.oninput = drawList;
      q.addEventListener('keydown', e => e.stopPropagation());
      drawList(); drawRouteList();
      // At the same edge as the cache list (Settings), as tall as the window allows (drag an edge to make it shorter).
      if (api.placeSide) api.placeSide(d); else if (api.fillHeight) api.fillHeight(d);
      setTimeout(() => q.focus(), 0);
    }
    drawRoute();
    // Pins remembered from earlier in this browser session.
    try { pinRecs.slice().forEach(r => { if (isFinite(r.lat) && isFinite(r.lng)) namedPin(null, null, r); }); } catch (e) { /* ignore */ }
    return { barEl: barCtl.getContainer(), coordEl: coordCtl.getContainer(), coordLeft: COORD_LEFT, relabel };
  }
})();
