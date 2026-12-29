import * as THREE from 'three';
import { TerrainSystem } from '../geo/TerrainSystem';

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
  }

  private buildHistoricSites(terrain: TerrainSystem): void {
    // 1. Goulding's Trading Post & Lodge (historic 1923-1950s John Ford Westerns HQ, NW of Mittens)
    const gouldings = { x: -7200, z: -2400 };
    this.features.push({ name: "Goulding's Trading Post", kind: 'trading_post', ...gouldings });
    this.group.add(this.makeTradingPost(terrain, gouldings.x, gouldings.z));

    // 2. 1957 Roadside Filling Station & Diner right alongside US-163 near spawn
    const spawn = terrain.getScenicSpawn();
    const gasX = spawn.pos.x + 28;
    const gasZ = spawn.pos.z + 22;
    this.features.push({ name: 'Valley Rim Gas & Diner', kind: 'gas_station', x: gasX, z: gasZ });
    this.group.add(this.make1950sGasStation(terrain, gasX, gasZ, spawn.yaw));

    // 3. John Ford's Point Overlook Corral & Hitching Post
    const jfp = terrain.meta.landmarks.find((l) => l.name === "John Ford's Point");
    if (jfp) {
      this.features.push({ name: "John Ford's Point Corral", kind: 'overlook', x: jfp.x, z: jfp.z });
      this.group.add(this.makeOverlookCorral(terrain, jfp.x, jfp.z));
    }

    // 4. Traditional Navajo Hogan Homesteads (respectfully placed on valley flats)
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

  private makeSignTexture(bg: string, fg: string, line1: string, line2: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.font = 'bold 44px Georgia, serif';
    ctx.fillText(line1, 256, 74);
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(line2, 256, 122);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeTradingPost(terrain: TerrainSystem, x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const y = terrain.getHeight(x, z);
    g.position.set(x, y, z);

    const sandstoneMat = new THREE.MeshStandardMaterial({ color: 0x9c5a3c, roughness: 0.92 });
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x5c3a24, roughness: 0.88 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x7c2d22, roughness: 0.8 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xffd79a, emissive: 0x704214, emissiveIntensity: 0.45 });

    // Main two-story stone lodge
    const mainBldg = new THREE.Mesh(new THREE.BoxGeometry(16, 6.2, 10), sandstoneMat);
    mainBldg.position.set(0, 3.1, 0);
    mainBldg.castShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.7, 11.2), roofMat);
    roof.position.set(0, 6.5, 0);

    // Covered wooden trading-post porch + pillars
    const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.35, 3.8), timberMat);
    porchRoof.position.set(0, 3.4, 6.6);
    for (const px of [-7.4, -3.7, 0, 3.7, 7.4]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.4, 8), timberMat);
      post.position.set(px, 1.7, 8.2);
      g.add(post);
    }

    // Warm lit trading-post windows
    for (const wx of [-4.5, 0, 4.5]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.5, 0.12), glassMat);
      win.position.set(wx, 2.2, 5.05);
      g.add(win);
    }

    // Wooden desert water tower beside lodge
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3.2, 14), timberMat);
    tank.position.set(12, 8.2, -2);
    const tankCap = new THREE.Mesh(new THREE.ConeGeometry(2.5, 1.4, 14), roofMat);
    tankCap.position.set(12, 10.5, -2);
    for (const lx of [-1.4, 1.4]) {
      for (const lz of [-1.4, 1.4]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 6.8, 0.24), timberMat);
        leg.position.set(12 + lx, 3.4, -2 + lz);
        g.add(leg);
      }
    }

    // Historic painted wooden Trading Post sign
    const tpSignTex = this.makeSignTexture('#4b2c1a', '#f6e2b8', "GOULDING'S", 'TRADING POST & LODGE • EST. 1923');
    const tpSign = new THREE.Mesh(
      new THREE.BoxGeometry(9.2, 2.0, 0.16),
      new THREE.MeshStandardMaterial({ map: tpSignTex, roughness: 0.7 })
    );
    tpSign.position.set(0, 4.4, 8.3);

    g.add(mainBldg, roof, porchRoof, tank, tankCap, tpSign);
    return g;
  }

  private make1950sGasStation(terrain: TerrainSystem, x: number, z: number, yaw: number): THREE.Group {
    const g = new THREE.Group();
    const y = terrain.getHeight(x, z);
    g.position.set(x, y, z);
    g.rotation.y = yaw + Math.PI / 2;

    const stuccoMat = new THREE.MeshStandardMaterial({ color: 0xf0e6d2, roughness: 0.78 });
    const redTrim = new THREE.MeshStandardMaterial({ color: 0xc92a22, roughness: 0.4 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xeaf0f5, roughness: 0.15, metalness: 0.92 });
    const neonMat = new THREE.MeshStandardMaterial({
      color: 0xff5a3c,
      emissive: 0xff3b22,
      emissiveIntensity: 1.6,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xffe4aa,
      emissive: 0x996528,
      emissiveIntensity: 0.5,
    });

    // Classic 1950s Streamline Moderne service station box
    const office = new THREE.Mesh(new THREE.BoxGeometry(10.5, 3.8, 5.8), stuccoMat);
    office.position.set(0, 1.9, -2.5);
    office.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(10.7, 0.45, 6.0), redTrim);
    stripe.position.set(0, 3.5, -2.5);

    // Big service-bay window
    const win = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.0, 0.12), glassMat);
    win.position.set(-2.2, 1.8, 0.45);

    // Cantilevered canopy over fuel island
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.45, 5.2), stuccoMat);
    canopy.position.set(0, 3.65, 3.0);
    const canopyTrim = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.25, 5.4), redTrim);
    canopyTrim.position.set(0, 3.9, 3.0);

    const colL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 3.65, 10), chrome);
    colL.position.set(-4.2, 1.82, 4.4);
    const colR = colL.clone();
    colR.position.x = 4.2;

    // Twin 1950s rounded red gas pumps on concrete island
    const island = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.22, 1.4), new THREE.MeshStandardMaterial({ color: 0x99958c }));
    island.position.set(0, 0.11, 3.4);
    for (const px of [-1.4, 1.4]) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.55, 0.46), redTrim);
      pump.position.set(px, 0.98, 3.4);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), neonMat);
      globe.position.set(px, 1.92, 3.4);
      g.add(pump, globe);
    }

    // Tall roadside glowing "VALLEY RIM GAS • DINER" retro pylon sign
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 7.2, 10), chrome);
    pole.position.set(-6.5, 3.6, 5.0);
    const gasSignTex = this.makeSignTexture('#b8241c', '#fff4d2', 'VALLEY RIM GAS', 'DINER • ICE COLD SODA • 1957');
    const signBox = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.6, 0.35),
      new THREE.MeshStandardMaterial({ map: gasSignTex, emissive: 0x551810, emissiveIntensity: 0.65, roughness: 0.35 })
    );
    signBox.position.set(-6.5, 7.2, 5.0);

    g.add(office, stripe, win, canopy, canopyTrim, colL, colR, island, pole, signBox);
    return g;
  }

  private makeNavajoHogan(terrain: TerrainSystem, x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const y = terrain.getHeight(x, z);
    g.position.set(x, y, z);

    const adobeMat = new THREE.MeshStandardMaterial({ color: 0x9f6443, roughness: 0.96 });
    const logMat = new THREE.MeshStandardMaterial({ color: 0x5c3c26, roughness: 0.92 });

    // Traditional octagonal timber & red-earth hogan with domed roof and east-facing doorway (+X)
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 2.2, 8), logMat);
    wall.position.y = 1.1;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3.45, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.45), adobeMat);
    dome.position.y = 1.9;
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.7, 1.2), logMat);
    doorFrame.position.set(3.4, 0.85, 0);
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.9, 8), new THREE.MeshStandardMaterial({ color: 0x3a3634 }));
    chimney.position.set(0, 4.9, 0);

    g.add(wall, dome, doorFrame, chimney);
    return g;
  }

  private makeOverlookCorral(terrain: TerrainSystem, x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const y = terrain.getHeight(x, z);
    g.position.set(x, y, z);

    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6e4d34, roughness: 0.92 });
    // Rustic wooden split-rail corral & hitching post
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 1.2 - 0.6;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.5, 6), woodMat);
      post.position.set(Math.cos(a) * 6.5, 0.75, Math.sin(a) * 6.5);
      g.add(post);
    }
    const hitchBar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 8), woodMat);
    hitchBar.rotation.z = Math.PI / 2;
    hitchBar.position.set(0, 1.15, 4.5);
    const hL = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.3, 6), woodMat);
    hL.position.set(-1.9, 0.65, 4.5);
    const hR = hL.clone();
    hR.position.x = 1.9;
    g.add(hitchBar, hL, hR);
    return g;
  }

  private buildHighwaySignposts(terrain: TerrainSystem): void {
    // Place classic wooden US-163 mileposts along the paved highway
    const postMat = new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.9 });
    const shieldMat = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.5 });

    const pts: [number, number][] = [];
    for (const way of terrain.roads.paved) {
      for (let i = 0; i < way.points.length; i += 8) {
        const [x, z] = way.points[i];
        if (Math.hypot(x, z) < terrain.meta.perimeterRadiusM - 300) {
          pts.push([x, z]);
        }
      }
    }
    const count = Math.min(pts.length, 90);
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.09, 2.2, 6), postMat, count);
    const shields = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.62, 0.06), shieldMat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const [x, z] = pts[i];
      const ox = x + 9.5;
      const oz = z + 9.5;
      const y = terrain.getHeight(ox, oz);
      dummy.position.set(ox, y + 1.1, oz);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(ox, y + 1.95, oz);
      dummy.updateMatrix();
      shields.setMatrixAt(i, dummy.matrix);
    }
    this.group.add(posts, shields);
  }
}
