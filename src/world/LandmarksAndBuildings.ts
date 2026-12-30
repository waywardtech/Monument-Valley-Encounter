import * as THREE from 'three';
import { TerrainSystem } from '../geo/TerrainSystem';
import {
  getCorrugatedTinTexture,
  getGasGlobeTexture,
  getJuniperLogTexture,
  getNavajoRugTexture,
  getPorcelainTileTexture,
  getRouteShieldTexture,
  getSandstoneMasonryTexture,
  getSignTexture,
} from '../utils/ProceduralTextures';

export interface MapFeature {
  name: string;
  kind: 'trading_post' | 'gas_station' | 'hogan' | 'overlook' | 'checkpoint';
  x: number;
  z: number;
}

export class LandmarksAndBuildings {
  public group = new THREE.Group();
  public features: MapFeature[] = [];

  constructor(terrain: TerrainSystem) {
    this.buildHistoricSites(terrain);
    this.buildHighwaySignposts(terrain);
    this.buildBurmaShaveAndUtilityPoles(terrain);
  }

  private buildHistoricSites(terrain: TerrainSystem): void {
    // 1. Goulding's Trading Post & Lodge (historic 1923–1957 Westerns HQ, real NW bench)
    const gouldings = { x: -7200, z: -2400 };
    this.features.push({ name: "Goulding's Trading Post", kind: 'trading_post', ...gouldings });
    this.group.add(this.makeTradingPost(terrain, gouldings.x, gouldings.z));

    // 2. 1957 Valley Rim Gas & Diner positioned cleanly off the RIGHT shoulder facing DIRECTLY onto the highway!
    const spawn = terrain.getScenicSpawn();
    const rightX = -spawn.roadDir.z;
    const rightZ = spawn.roadDir.x;
    const gasX = spawn.pos.x + spawn.roadDir.x * 58 + rightX * 16.5;
    const gasZ = spawn.pos.z + spawn.roadDir.z * 58 + rightZ * 16.5;
    this.features.push({ name: 'Valley Rim Gas & Diner', kind: 'gas_station', x: gasX, z: gasZ });
    this.group.add(this.make1950sGasStation(terrain, gasX, gasZ, spawn.yaw));

    // 3. John Ford's Point Overlook Corral, Hitching Post & Routed Timber Plaque
    const jfp = terrain.meta.landmarks.find((l) => l.name === "John Ford's Point");
    if (jfp) {
      this.features.push({ name: "John Ford's Point Corral", kind: 'overlook', x: jfp.x, z: jfp.z });
      this.group.add(this.makeOverlookCorral(terrain, jfp.x, jfp.z));
    }

    // 4. Traditional Navajo Hogan Homesteads (octagonal juniper-log & red-earth hogans + ramada shade)
    const hoganCoords: [string, number, number][] = [
      ['Navajo Hogan (Mitten Flat)', -1850, -280],
      ['Navajo Hogan (Valley Drive)', 950, 1450],
      ['Navajo Hogan (Totem Flat)', 3100, 4200],
      ['Navajo Hogan (Sentinel Bench)', -2400, -3200],
    ];
    for (const [name, hx, hz] of hoganCoords) {
      this.features.push({ name, kind: 'hogan', x: hx, z: hz });
      this.group.add(this.makeNavajoHogan(terrain, hx, hz));
    }

    // 5. Record military roadblock checkpoints for the road map
    const crossings = terrain.getPerimeterRoadCrossings();
    crossings.slice(0, 6).forEach((c, idx) => {
      this.features.push({
        name: `U.S. Army Checkpoint ${idx + 1}`,
        kind: 'checkpoint',
        x: c.pos.x,
        z: c.pos.z,
      });
    });
  }

  private makeTradingPost(terrain: TerrainSystem, x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const y = terrain.getHeight(x, z);
    g.position.set(x, y, z);

    const sandstoneMat = new THREE.MeshStandardMaterial({
      map: getSandstoneMasonryTexture(),
      roughness: 0.92,
    });
    const timberMat = new THREE.MeshStandardMaterial({
      map: getJuniperLogTexture(),
      roughness: 0.88,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      map: getCorrugatedTinTexture('#7e3226'),
      roughness: 0.72,
      metalness: 0.25,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xffd79a,
      emissive: 0x804b14,
      emissiveIntensity: 0.55,
      roughness: 0.2,
    });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x3a3a38, roughness: 0.65, metalness: 0.65 });

    // Ground dirt pad so lodge sits cleanly on slope
    const foundation = new THREE.Mesh(new THREE.BoxGeometry(19.5, 2.2, 16.5), sandstoneMat);
    foundation.position.set(0, -0.7, 1.5);
    g.add(foundation);

    // Main two-story Monument Valley sandstone trading post
    const mainBldg = new THREE.Mesh(new THREE.BoxGeometry(16, 6.2, 10), sandstoneMat);
    mainBldg.position.set(0, 3.1, 0);
    mainBldg.castShadow = true;
    mainBldg.receiveShadow = true;

    // Pitched corrugated tin roof + projecting timber vigas (classic Southwest territorial style)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.45, 11.4), roofMat);
    roof.position.set(0, 6.35, 0);
    for (let vx = -7.0; vx <= 7.0; vx += 1.75) {
      const viga = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 11.6, 8), timberMat);
      viga.rotation.x = Math.PI / 2;
      viga.position.set(vx, 5.75, 0);
      g.add(viga);
    }

    // Covered wooden porch with timber posts & cross-braces
    const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.4, 4.2), timberMat);
    porchDeck.position.set(0, 0.2, 6.8);
    const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.3, 4.2), roofMat);
    porchRoof.position.set(0, 3.55, 6.8);
    porchRoof.rotation.x = 0.08;
    for (const px of [-7.4, -3.7, 0, 3.7, 7.4]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 3.4, 8), timberMat);
      post.position.set(px, 1.85, 8.5);
      g.add(post);
    }

    // Multi-pane warm lit windows + front door
    for (const wx of [-4.6, 4.6]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 0.18), timberMat);
      frame.position.set(wx, 2.2, 5.04);
      const win = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.4, 0.20), glassMat);
      win.position.set(wx, 2.2, 5.06);
      const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.45, 0.22), timberMat);
      mullionV.position.set(wx, 2.2, 5.07);
      const mullionH = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.08, 0.22), timberMat);
      mullionH.position.set(wx, 2.2, 5.07);
      g.add(frame, win, mullionV, mullionH);
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.6, 0.18), timberMat);
    door.position.set(0, 1.6, 5.05);
    g.add(door);

    // Colorful geometric Navajo Rug display rack hanging on porch!
    for (const [rx, v] of [[-2.0, 0], [2.0, 1]] as [number, number][]) {
      const rug = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 2.4),
        new THREE.MeshStandardMaterial({ map: getNavajoRugTexture(v), side: THREE.DoubleSide, roughness: 0.9 })
      );
      rug.position.set(rx, 1.9, 8.52);
      g.add(rug);
    }

    // Vintage wood-stave desert water tower with steel tension hoops & X-braced legs
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3.4, 16), timberMat);
    tank.position.set(12.2, 8.2, -2);
    for (const hy of [6.9, 7.8, 8.7, 9.5]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(2.24, 0.05, 6, 18), steelMat);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.set(12.2, hy, -2);
      g.add(hoop);
    }
    const tankCap = new THREE.Mesh(new THREE.ConeGeometry(2.55, 1.5, 16), roofMat);
    tankCap.position.set(12.2, 10.65, -2);
    for (const lx of [-1.45, 1.45]) {
      for (const lz of [-1.45, 1.45]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 7.2, 0.24), timberMat);
        leg.position.set(12.2 + lx, 3.4, -2 + lz);
        g.add(leg);
      }
    }

    // Hand-painted historic Trading Post sign
    const tpSignTex = getSignTexture('overlook', "GOULDING'S", 'TRADING POST & LODGE', 'MONUMENT VALLEY • EST. 1923');
    const tpSign = new THREE.Mesh(
      new THREE.BoxGeometry(9.4, 2.1, 0.18),
      new THREE.MeshStandardMaterial({ map: tpSignTex, roughness: 0.72 })
    );
    tpSign.position.set(0, 4.5, 8.6);

    g.add(mainBldg, roof, porchDeck, porchRoof, tank, tankCap, tpSign);
    return g;
  }

  private make1950sGasStation(terrain: TerrainSystem, x: number, z: number, yaw: number): THREE.Group {
    const g = new THREE.Group();
    const y = terrain.getHeight(x, z);
    g.position.set(x, y, z);
    // Face local +Z (canopy, ETHYL/REGULAR pumps & diner glass) DIRECTLY toward the highway (-right)!
    g.rotation.y = yaw + Math.PI / 2;

    const porcelainMat = new THREE.MeshStandardMaterial({
      map: getPorcelainTileTexture(),
      roughness: 0.28,
      metalness: 0.15,
    });
    const tealTrim = new THREE.MeshStandardMaterial({ color: 0x1e857c, roughness: 0.32, metalness: 0.25 });
    const redTrim = new THREE.MeshStandardMaterial({ color: 0xc92a22, roughness: 0.32, metalness: 0.18 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xeef3f8, roughness: 0.1, metalness: 0.96 });
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x45403d, roughness: 0.9 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xffe4aa,
      emissive: 0x996528,
      emissiveIntensity: 0.55,
      roughness: 0.15,
    });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });

    // Paved concrete/tarmac pull-off apron (sunk cleanly into desert shoulder!)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(24, 2.2, 16), asphaltMat);
    apron.position.set(0, -1.04, 2.2);
    apron.receiveShadow = true;
    g.add(apron);

    // Main 1957 Streamline Moderne porcelain-enamel service office + garage bay
    const office = new THREE.Mesh(new THREE.BoxGeometry(12.2, 4.0, 6.2), porcelainMat);
    office.position.set(0, 2.0, -2.5);
    office.castShadow = true;
    office.receiveShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.55, 6.6), tealTrim);
    fascia.position.set(0, 3.85, -2.5);
    const redBand = new THREE.Mesh(new THREE.BoxGeometry(12.65, 0.22, 6.65), redTrim);
    redBand.position.set(0, 3.5, -2.5);

    // Big plate-glass office window & corrugated garage bay door
    const win = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.1, 0.14), glassMat);
    win.position.set(-3.1, 1.85, 0.65);
    const bayDoor = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 2.8, 0.16),
      new THREE.MeshStandardMaterial({ map: getCorrugatedTinTexture('#b8b0a0'), roughness: 0.6, metalness: 0.4 })
    );
    bayDoor.position.set(3.2, 1.45, 0.62);

    // Stainless-steel 1957 Diner neon awning over office window
    const awning = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.18, 1.2), chrome);
    awning.position.set(-3.1, 3.15, 1.15);
    awning.rotation.x = 0.25;

    // Cantilevered Streamline Moderne fuel canopy with porcelain trim & glowing underside tube light!
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.5, 5.6), porcelainMat);
    canopy.position.set(0, 3.75, 3.2);
    canopy.castShadow = true;
    const canopyTrim = new THREE.Mesh(new THREE.BoxGeometry(12.7, 0.28, 5.8), redTrim);
    canopyTrim.position.set(0, 4.02, 3.2);
    const tubeLight = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, 0.08, 0.4),
      new THREE.MeshBasicMaterial({ color: 0xfff7dd })
    );
    tubeLight.position.set(0, 3.48, 3.2);

    const colL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 3.7, 12), chrome);
    colL.position.set(-4.6, 1.85, 4.8);
    const colR = colL.clone();
    colR.position.x = 4.6;

    // Twin detailed 1957 Tokheim/Wayne rounded gas pumps with glowing "ETHYL" & "REGULAR" globes!
    const island = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.24, 1.55), new THREE.MeshStandardMaterial({ color: 0xb8b2a6 }));
    island.position.set(0, 0.12, 3.6);
    const globes: Array<[number, string, string]> = [
      [-1.7, 'ETHYL', '#b82218'],
      [1.7, 'REGULAR', '#1e7870'],
    ];
    for (const [px, label, color] of globes) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.62, 0.52), redTrim);
      pump.position.set(px, 1.02, 3.6);
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.56), new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
      face.position.set(px, 1.32, 3.6);
      const chromeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 0.56), chrome);
      chromeTrim.position.set(px, 1.72, 3.6);
      const globeMat = new THREE.MeshStandardMaterial({
        map: getGasGlobeTexture(label, color),
        emissive: 0xffe4aa,
        emissiveIntensity: 0.55,
        roughness: 0.2,
      });
      const globe = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.16, 18), globeMat);
      globe.rotation.x = Math.PI / 2;
      globe.position.set(px, 2.08, 3.6);
      const hose = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.025, 6, 14, Math.PI), rubberMat);
      hose.position.set(px + 0.38, 1.05, 3.6);
      hose.rotation.z = -Math.PI / 2;
      g.add(pump, face, chromeTrim, globe, hose);
    }

    // Classic 1950s red soda cooler & stacked oil drums outside garage bay
    const cooler = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.92, 0.72), redTrim);
    cooler.position.set(-5.6, 0.46, 1.35);
    g.add(cooler);
    for (const [dx, dz] of [[5.8, 1.2], [6.4, 1.4], [6.1, 1.8]]) {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.95, 12), tealTrim);
      drum.position.set(dx, 0.48, dz);
      g.add(drum);
    }

    // Fascia service sign + Tall cantilevered retro 1957 neon pylon sign!
    const fasciaSignTex = getSignTexture('diner', 'SERVICE • TIRES', 'LUBRICATION • COLD SODA', 'AAA APPROVED');
    const fasciaSign = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 1.15, 0.16),
      new THREE.MeshStandardMaterial({ map: fasciaSignTex, roughness: 0.3 })
    );
    fasciaSign.position.set(0, 4.78, 5.8);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 8.2, 12), chrome);
    pole.position.set(-8.6, 4.1, 6.2);
    const gasSignTex = getSignTexture('diner', 'VALLEY RIM GAS', 'DINER • ICE COLD SODA', '1957 • OPEN 24 HRS');
    const signBox = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 2.0, 0.38),
      new THREE.MeshStandardMaterial({ map: gasSignTex, emissive: 0x551810, emissiveIntensity: 0.65, roughness: 0.3 })
    );
    signBox.position.set(-8.6, 7.6, 6.2);

    g.add(office, fascia, redBand, win, bayDoor, awning, canopy, canopyTrim, tubeLight, colL, colR, island, fasciaSign, pole, signBox);
    return g;
  }

  private makeNavajoHogan(terrain: TerrainSystem, x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const y = terrain.getHeight(x, z);
    g.position.set(x, y, z);

    const logMat = new THREE.MeshStandardMaterial({ map: getJuniperLogTexture(), roughness: 0.94 });
    const adobeMat = new THREE.MeshStandardMaterial({ color: 0xa45e3d, roughness: 0.97 });
    const blanketMat = new THREE.MeshStandardMaterial({ map: getNavajoRugTexture(0), side: THREE.DoubleSide, roughness: 0.92 });
    const stoveMat = new THREE.MeshStandardMaterial({ color: 0x3b3835, roughness: 0.7, metalness: 0.6 });

    // Grounded earthen plinth
    const base = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 1.4, 8), adobeMat);
    base.position.y = -0.5;
    g.add(base);

    // Traditional octagonal stacked juniper-log hogan with red-earth corbeled dome & east-facing door (+X)
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.65, 2.25, 8), logMat);
    wall.position.y = 1.12;
    wall.castShadow = true;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3.52, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.45), adobeMat);
    dome.position.y = 1.9;
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.8, 1.35), logMat);
    doorFrame.position.set(3.45, 0.9, 0);
    const doorBlanket = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.55), blanketMat);
    doorBlanket.rotation.y = Math.PI / 2;
    doorBlanket.position.set(4.06, 0.85, 0);
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.0, 8), stoveMat);
    chimney.position.set(0, 5.05, 0);

    // Adjacent timber shade ramada (traditional desert sun shelter)
    for (const lx of [-2.0, 2.0]) {
      for (const lz of [-1.4, 1.4]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.2, 6), logMat);
        post.position.set(lx - 7.5, 1.1, lz + 4.2);
        g.add(post);
      }
    }
    const ramadaRoof = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.22, 3.4), logMat);
    ramadaRoof.position.set(-7.5, 2.25, 4.2);

    g.add(wall, dome, doorFrame, doorBlanket, chimney, ramadaRoof);
    return g;
  }

  private makeOverlookCorral(terrain: TerrainSystem, x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const y = terrain.getHeight(x, z);
    g.position.set(x, y, z);

    const woodMat = new THREE.MeshStandardMaterial({ map: getJuniperLogTexture(), roughness: 0.92 });
    // Rustic wooden split-rail corral with horizontal rails
    const count = 7;
    const r = 6.5;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 1.4 - 0.7;
      const px = Math.cos(a) * r;
      const pz = Math.sin(a) * r;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.6, 6), woodMat);
      post.position.set(px, 0.8, pz);
      g.add(post);
      if (i < count - 1) {
        const a2 = ((i + 1) / count) * Math.PI * 1.4 - 0.7;
        const p2x = Math.cos(a2) * r;
        const p2z = Math.sin(a2) * r;
        const len = Math.hypot(p2x - px, p2z - pz);
        for (const ry of [0.55, 1.15]) {
          const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, len, 6), woodMat);
          rail.position.set((px + p2x) / 2, ry, (pz + p2z) / 2);
          rail.rotation.z = Math.PI / 2;
          rail.rotation.y = -Math.atan2(p2z - pz, p2x - px);
          g.add(rail);
        }
      }
    }

    // Routed wooden overlook plaque
    const signTex = getSignTexture('overlook', "JOHN FORD'S POINT", 'ELEVATION 5,564 FT', 'NAVAJO TRIBAL LAND • 1957');
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 1.2, 0.12),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.78 })
    );
    board.position.set(0, 1.65, 5.2);
    const spL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6), woodMat);
    spL.position.set(-1.1, 0.8, 5.2);
    const spR = spL.clone();
    spR.position.x = 1.1;
    g.add(board, spL, spR);
    return g;
  }

  private buildHighwaySignposts(terrain: TerrainSystem): void {
    // Authentic 1957 black-and-white UTAH 47 / ARIZONA route shields along the paved highway
    const postMat = new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.9 });
    const utahMat = new THREE.MeshStandardMaterial({ map: getRouteShieldTexture('UTAH', '47'), roughness: 0.45 });
    const azMat = new THREE.MeshStandardMaterial({ map: getRouteShieldTexture('ARIZ', '163'), roughness: 0.45 });
    const diamondMat = new THREE.MeshStandardMaterial({
      map: getSignTexture('diamond', 'SOFT', 'SHOULDER'),
      roughness: 0.42,
    });

    const isNearFeature = (x: number, z: number, minDist = 20): boolean =>
      this.features.some((f) => Math.hypot(f.x - x, f.z - z) < minDist);

    const pts: Array<[number, number, number]> = [];
    const pavedPolys =
      terrain.smoothPavedPolys.length > 0
        ? terrain.smoothPavedPolys
        : terrain.roads.paved.map((w) => w.points);
    for (const wayPts of pavedPolys) {
      let acc = 0;
      for (let i = 0; i < wayPts.length - 1; i++) {
        const [x, z] = wayPts[i];
        const [nx, nz] = wayPts[i + 1];
        const segLen = Math.hypot(nx - x, nz - z);
        if (acc >= 160 && segLen > 0.2 && Math.hypot(x, z) < terrain.meta.perimeterRadiusM - 300) {
          pts.push([x, z, Math.atan2(nx - x, nz - z)]);
          acc = 0;
        } else {
          acc += segLen;
        }
      }
    }

    const postGeo = new THREE.CylinderGeometry(0.075, 0.09, 2.5, 6);
    const shieldGeo = new THREE.BoxGeometry(0.68, 0.78, 0.06);
    const count = Math.min(pts.length, 64);
    const posts = new THREE.InstancedMesh(postGeo, postMat, count);
    let placedCount = 0;
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const [x, z, yaw] = pts[i];
      const rx = -Math.cos(yaw);
      const rz = Math.sin(yaw);
      const ox = x + rx * 7.8;
      const oz = z + rz * 7.8;
      if (terrain.isNearAnyRoad(ox, oz, 2.2) || isNearFeature(ox, oz, 22)) continue;
      const y = terrain.getHeight(ox, oz);

      dummy.position.set(ox, y + 1.25, oz);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(placedCount++, dummy.matrix);

      // Authentic shield / diamond signs on individual planes facing oncoming drivers
      const isDiamond = i % 4 === 2;
      const isNorth = oz < -(37.0 - terrain.meta.centerLat) * 111320;
      const signMesh = new THREE.Mesh(
        isDiamond ? new THREE.BoxGeometry(0.68, 0.68, 0.05) : shieldGeo,
        isDiamond ? diamondMat : isNorth ? utahMat : azMat
      );
      signMesh.position.set(ox - Math.sin(yaw) * 0.11, y + 2.25, oz - Math.cos(yaw) * 0.11);
      signMesh.rotation.y = yaw + Math.PI;
      if (isDiamond) signMesh.rotation.z = Math.PI / 4;
      this.group.add(signMesh);
    }
    posts.count = placedCount;
    this.group.add(posts);
  }

  /** Classic 1957 roadside Burma-Shave rhyme signs & telegraph poles strictly following the OUTER side of the actual curving highway! */
  private buildBurmaShaveAndUtilityPoles(terrain: TerrainSystem): void {
    const spawn = terrain.getScenicSpawn();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3e27, roughness: 0.92 });
    const wireMat = new THREE.LineBasicMaterial({ color: 0x26221e, transparent: true, opacity: 0.72 });
    const isNearFeature = (x: number, z: number, minDist = 22): boolean =>
      this.features.some((f) => Math.hypot(f.x - x, f.z - z) < minDist);

    // Use the exact cached Chaikin-smoothed paved highway polyline rendered by TerrainSystem
    const pavedPolys =
      terrain.smoothPavedPolys.length > 0
        ? terrain.smoothPavedPolys
        : terrain.roads.paved.map((w) => terrain.smoothPolyline(w.points, 3));
    let smoothPts = pavedPolys[0];
    let sStart = 0;
    let sBest = Infinity;
    for (const poly of pavedPolys) {
      if (poly.length < 4) continue;
      for (let i = 0; i < poly.length; i++) {
        const d = Math.hypot(poly[i][0] - spawn.pos.x, poly[i][1] - spawn.pos.z);
        if (d < sBest) {
          sBest = d;
          smoothPts = poly;
          sStart = i;
        }
      }
    }

    // Determine forward index direction along smoothed highway matching spawn.roadDir
    const pA = smoothPts[Math.max(0, sStart - 1)];
    const pB = smoothPts[Math.min(smoothPts.length - 1, sStart + 1)];
    const wayDir = new THREE.Vector3(pB[0] - pA[0], 0, pB[1] - pA[1]).normalize();
    const stepSign = wayDir.dot(spawn.roadDir) >= 0 ? 1 : -1;

    // Collect samples with tangent (tx, tz) ALWAYS pointing in the forward spawn.roadDir direction
    const samples: Array<{ x: number; z: number; tx: number; tz: number; d: number }> = [];
    const collect = (dir: number, maxLen: number) => {
      const fwdSign = dir === stepSign ? 1 : -1;
      let acc = 0;
      let idx = sStart;
      const out: Array<{ x: number; z: number; tx: number; tz: number; d: number }> = [];
      while (idx + dir >= 0 && idx + dir < smoothPts.length && acc < maxLen) {
        const [x0, z0] = smoothPts[idx];
        const [x1, z1] = smoothPts[idx + dir];
        const segLen = Math.hypot(x1 - x0, z1 - z0);
        if (segLen > 0.2) {
          const tx = ((x1 - x0) / segLen) * fwdSign;
          const tz = ((z1 - z0) / segLen) * fwdSign;
          out.push({ x: x1, z: z1, tx, tz, d: (acc + segLen) * fwdSign });
          acc += segLen;
        }
        idx += dir;
      }
      return out;
    };
    const behind = collect(-stepSign, 140).reverse();
    const ahead = collect(stepSign, 900);
    samples.push(...behind, ...ahead);

    // 1. Place 5-board 1957 Burma-Shave rhyme along the RIGHT shoulder past Valley Rim Gas & Diner!
    const rhymes: Array<[string, string]> = [
      ['FLYING SAUCERS', 'IN THE SKY'],
      ['KEEP YOUR EYES', 'ON US-163'],
      ['OFF-ROAD ROCKS', 'WILL POP A TIRE'],
      ['WITH ONLY', 'ONE SPARE LEFT'],
      ['BURMA-SHAVE', '1957'],
    ];
    rhymes.forEach(([l1, l2], idx) => {
      const targetD = 125 + idx * 34;
      const smp = samples.find((s) => s.d >= targetD);
      if (!smp) return;
      // In Three.js (+X East, +Y Up, +Z South): driver RIGHT = F x U = (-tz, 0, tx)
      const rx = -smp.tz;
      const rz = smp.tx;
      const sx = smp.x + rx * 7.8;
      const sz = smp.z + rz * 7.8;
      if (terrain.isNearAnyRoad(sx, sz, 2.2) || isNearFeature(sx, sz, 20)) return;
      const sy = terrain.getHeight(sx, sz);
      const yaw = Math.atan2(smp.tx, smp.tz);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 2.2, 6), woodMat);
      post.position.set(sx, sy + 1.1, sz);
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.85, 0.08),
        new THREE.MeshStandardMaterial({ map: getSignTexture('burma', l1, l2), roughness: 0.55 })
      );
      board.position.set(sx - smp.tx * 0.11, sy + 1.95, sz - smp.tz * 0.11);
      board.rotation.y = yaw + Math.PI;
      this.group.add(post, board);
    });

    // 2. Place weathered telegraph poles strictly along the LEFT outer side of the ACTUAL smoothed highway,
    //    guaranteed clear of ALL paved & dirt roads, buildings, and with zero wires crossing asphalt!
    const poleSpacing = 42;
    let lastPlacedD = -9999;
    let prevTops: [THREE.Vector3, THREE.Vector3] | null = null;
    for (const smp of samples) {
      if (smp.d - lastPlacedD < poleSpacing) continue;
      // In Three.js (+X East, +Y Up, +Z South): driver LEFT = U x F = (tz, 0, -tx)
      const leftX = smp.tz;
      const leftZ = -smp.tx;

      // Try progressive lateral setbacks so poles stay well outside paved/dirt ribbons even on tight bends
      let px = 0;
      let pz = 0;
      let foundSpot = false;
      for (const offset of [12.5, 16.0, 19.5]) {
        const cx = smp.x + leftX * offset;
        const cz = smp.z + leftZ * offset;
        if (!terrain.isNearAnyRoad(cx, cz, 3.8) && !isNearFeature(cx, cz, 22)) {
          px = cx;
          pz = cz;
          foundSpot = true;
          break;
        }
      }
      if (!foundSpot) {
        prevTops = null;
        continue;
      }

      const py = terrain.getHeight(px, pz);
      const yaw = Math.atan2(smp.tx, smp.tz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 8.8, 7), woodMat);
      pole.position.set(px, py + 4.3, pz);
      const crossarm = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.14), woodMat);
      crossarm.position.set(px, py + 8.1, pz);
      crossarm.rotation.y = yaw;
      this.group.add(pole, crossarm);

      const offX = leftX * 0.92;
      const offZ = leftZ * 0.92;
      const insL = new THREE.Vector3(px - offX, py + 8.2, pz - offZ);
      const insR = new THREE.Vector3(px + offX, py + 8.2, pz + offZ);

      // Verify BOTH wire chords stay strictly clear of ALL smoothed paved & dirt roads along 17 sample points (~2.6m steps)
      if (prevTops) {
        let wireSafe = true;
        for (const [a, b] of [[prevTops[0], insL], [prevTops[1], insR]]) {
          for (let s = 1; s < 16; s++) {
            const t = s / 16;
            const wx = a.x + (b.x - a.x) * t;
            const wz = a.z + (b.z - a.z) * t;
            if (terrain.isNearAnyRoad(wx, wz, 2.0)) {
              wireSafe = false;
              break;
            }
          }
          if (!wireSafe) break;
        }
        if (wireSafe) {
          for (const [a, b] of [[prevTops[0], insL], [prevTops[1], insR]]) {
            const mid = a.clone().lerp(b, 0.5);
            mid.y -= 0.62;
            const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
            const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(8));
            this.group.add(new THREE.Line(geo, wireMat));
          }
        }
      }
      prevTops = [insL, insR];
      lastPlacedD = smp.d;
    }
  }
}
