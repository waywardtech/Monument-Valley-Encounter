# Monument Valley Encounter

![Greetings from Monument Valley — 1957 vintage Curt Teich, Fallout, and Mars Attacks inspired collectible postcard splash screen](press/postcard.jpg)

**▶ Try it live: https://waywardtech.github.io/Monument-Valley-Encounter/**

**Drive a 1957 convertible across a real 24×24 km USGS 3D Monument Valley — dodge off-road tire blowouts, tune 1950s AM radio, and evade a *Mars Attacks* flying saucer inside a fenced military quarantine zone.**

*You ease the two-tone '57 roadster onto US-163 as the late-afternoon sun drops behind Mitchell Butte. The V8 rumbles through dual chrome tailpipes, 600 AM KCLS Flagstaff crackles out of the dash tube radio, and your passenger's coral silk headscarf flutters in the desert wind. Somewhere out beyond the Mittens, the U.S. Army has fenced the entire valley shut — and something silver just dropped out of the purple sky.*

Built with Three.js, TypeScript, Web Audio API, and a Python geospatial pipeline that bakes real **USGS 3DEP elevation**, **ESRI World Imagery satellite ortho-tiles**, and **OpenStreetMap** road networks into an offline-ready local 3D world.

---

## What's inside

- **Real 24 × 24 km Monument Valley topography (`36.985°N, 110.095°W`):** Built from real USGS 3DEP DEM data (`1438.6 m`–`2057.7 m`, `619 m` vertical relief) and 4K satellite imagery, blended in a custom GLSL shader with procedural **De Chelly & Organ Rock Sandstone** horizontal strata, **real-time GPU heightmap mesa self-shadowing**, Chaikin-smoothed 3D asphalt/dirt road ribbons with **1948 MUTCD white dashed markings**, linear HDR `HalfFloat` `4×` MSAA + ACES Filmic Kodachrome tone mapping, and an optional `?ultra=1` mode (`1024×1024` terrain, `16×` anisotropy, `2.0×` DPR).

![4K Chase view on UT-47 / US-163 showing the 1957 roadster, Valley Rim Gas & Diner, left-side telegraph poles and wires, and chrome ribbed dashboard gauges](press/hero.png)

- **1957 Roadster, James Dean-alike driver & starlet passenger:** Sculpted clearcoat turquoise-and-cream convertible with curved wheel-well arches, wide whitewalls that turn with steering, 4-wheel terrain grounding, 4-speed transmission physics, live **1957 engine-turned chrome triple-pod gauges** (`Tach` / `120 MPH Speedo` / `Voltmeter`), **Delco Wonderbar AM radio**, ribbed metallic push-button controls, crystal-clear panoramic wraparound windshield, animated chrome floor shifter, audible gear-shift clunks, body roll, dual-pipe exhaust smoke, **gamepad/steering-wheel support**, and three cameras (**Chase**, **Cockpit**, **Hood**). Both occupants exchange glances while cruising, turn their heads to admire passing mesas, and track the UFO overhead.

![4K view cruising UT-47 / US-163 at 71 MPH toward Mitchell Butte with smooth Chaikin curves, thin 1948 MUTCD stripes, Burma-Shave rhyme signs on the right shoulder, and telegraph lines safely off the left](press/curve-drive.png)

![4K cockpit view through the panoramic wraparound windshield looking down UT-47 / US-163 past Valley Rim Gas & Diner](press/cockpit.png)

- **Off-road tire blowouts & animated single-spare repair:** Cruise US-163 smoothly or drift the 17-mile Valley Drive dirt loop, but push too far over off-road desert rock and you'll shred a whitewall tire. Pull over and press `F` to watch the driver climb out, lift the corner on a red hydraulic jack, spin a 4-way lug wrench, and mount your **one and only spare** — unless the UFO catches you mid-repair, lifting the driver, jack, wrench, and both tires awkwardly into the beam alongside the car.
- **1950s *Mars Attacks* UFO & EMP abduction:** A lathe-turned chrome saucer with glowing emerald dome, spinning rim lights, volumetric tractor beam, and deep throbbing sub-bass energy sound. Entering the beam kills your electrics (`0.0V`), headlights, AM radio, and engine, lifting the roadster off the desert floor. Weave, drift, or break line-of-sight behind mesas to escape.

![The 1957 roadster tilting and levitating inside the glowing emerald UFO tractor beam with EMP electrical failure](press/ufo-beam.png)

- **Authentic 1950s local AM tube radio & multi-layer audio:** Four period stations (`600 AM KCLS Flagstaff`, `770 AM KOB Albuquerque`, `1160 AM KSL Salt Lake`, `1240 AM CONELRAD Civil Defense`) routed through a Web Audio AM bandpass filter and vacuum-tube waveshaper, with periodic **1950s DJ & Civil Defense voiceovers**, channel-switch static bursts, **real mesa line-of-sight signal occlusion**, UFO theremin interference, V8 gear-shift acoustics, tarmac tire squeals, gravel crunch, and off-road sand/rock impacts.
- **Period 1957 road map, historic 3D landmarks & Army jeep patrols:** Open the folded AAA-style parchment road map (`M`) rendered directly from the USGS elevation contours and OSM roads, showing your live roadster heading and UFO radar blips alongside 3D **Goulding's Trading Post**, **Valley Rim Gas & Diner**, **Navajo Hogans**, **John Ford's Point corral**, **U.S. Military checkpoints** with sweeping night searchlights, and **patrolling olive-drab U.S. Army jeeps** circling the perimeter fence.

![Authentic 1957 folded parchment road and topographic map of Monument Valley showing US-163, Valley Drive, landmarks, buildings, and live roadster location](press/road-map.png)

- **24-hour Monument Valley atmosphere & desert ecosystem:** Real solar ephemeris for Monument Valley with golden hour, Bortle-1 starfield night, weather presets (**Clear Desert**, **Midday Heatwave**, **Haboob Dust Storm**, **Monsoon Twilight**), screen-space **heat-haze mirage** post-processing, live sky-to-PMREM chrome reflections, Colorado Plateau flora (**Utah Juniper**, **Big Sagebrush**, **Yucca**, **Prickly Pear**), and animated **Red-Tailed Hawks**, **Wild Mustangs**, **Coyotes**, and **Jackrabbits**.

---

## Controls

| Key / Button | Action |
| :--- | :--- |
| `W` / `S` or `↑` / `↓` | Throttle / Brake & Reverse |
| `A` / `D` or `←` / `→` | Steer |
| `Space` | Handbrake drift |
| `C` | Cycle camera (Chase / Cockpit / Hood) |
| `M` | Toggle 1957 Road & Topographic Map |
| `F` | Change blown tire (uses your 1 spare) |
| `R` / `T` | Tune AM radio dial down / up |
| `L` | Toggle headlights |
| `U` | Summon UFO encounter immediately |
| `H` | Reset roadster onto US-163 |
| `?` | Toggle controls help |

---

## Quick start

Requires [Node.js](https://nodejs.org) 18+ (all baked Monument Valley geospatial tiles and 1950s public-domain radio clips are included in `public/` so it runs offline out of the box).

```bash
git clone https://github.com/waywardtech/Monument-Valley-Encounter.git
cd Monument-Valley-Encounter
npm install
npm run dev
```

Open **http://localhost:5173/** (or **http://localhost:5173/?ultra=1** for Ultra Photoreal `1024×1024` terrain, `16×` anisotropy, and `2.0×` DPR) in a WebGL2-capable browser, click **HIT THE ROAD →** on the 1957 Monument Valley postcard to unlock Web Audio, and drive.

To serve on your local LAN, Vite is pre-configured with `host: true` — open `http://<your-lan-ip>:5173/` from any device on the same network.

### Regenerating geospatial & radio assets (optional)

Requires Python 3.10+ (`pip install requests numpy pillow`):

```bash
# Re-download USGS 3DEP DEM, 4K ESRI satellite imagery & OSM roads into public/geo/
npm run fetch-geo

# Re-download public-domain 1950s recordings from Internet Archive into public/audio/
python scripts/fetch_radio_audio.py
```

---

## Project layout

```text
├── index.html                        # 1957 Postcard splash, HUD, road map modal
├── scripts/
│   ├── fetch_geo.py                  # USGS 3DEP DEM + ESRI satellite + OSM road baker
│   └── fetch_radio_audio.py          # Internet Archive 1950s public-domain radio fetcher
├── public/
│   ├── geo/                          # Baked heightmap, 4K satellite, surface mask, roads
│   └── audio/                        # Offline 1950s AM station audio clips
├── press/                            # Release screenshots
└── src/
    ├── main.ts                       # Render loop, heat-haze post-pass, camera & HUD
    ├── geo/TerrainSystem.ts          # 768×768 terrain, triplanar sandstone shader, LOS queries
    ├── vehicle/Roadster.ts           # 1957 roadster mesh, 4-speed physics, tire wear & EMP
    ├── vehicle/Occupants.ts          # Driver, starlet, gaze AI, tire-change & UFO float props
    ├── world/AtmosphereSystem.ts     # Solar ephemeris, PMREM sky, weather, dust & exhaust
    ├── world/MilitaryPerimeter.ts    # Fenced quarantine boundary, checkpoints & searchlights
    ├── world/LandmarksAndBuildings.ts# Goulding's, 1957 Gas & Diner, Hogans, US-163 signs
    ├── world/WildlifeAndFlora.ts     # Utah Juniper, Yucca, Cacti, Hawks, Mustangs, Coyotes
    ├── ufo/UfoEncounter.ts           # Lathe chrome saucer, volumetric beam & pursuit AI
    ├── audio/AudioAndRadioSystem.ts  # V8 synth, gear shifts, surfaces, AM DSP, beam drone
    └── ui/VintageRoadMap.ts          # Folded 1957 AAA topographic road map renderer
```

## License

[MIT License](LICENSE) © 2026 Daniel Teixeira-Gomes.
