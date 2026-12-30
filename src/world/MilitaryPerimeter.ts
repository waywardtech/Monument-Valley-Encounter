import * as THREE from 'three';
import { TerrainSystem } from '../geo/TerrainSystem';
import {
  getChainLinkTexture,
  getCorrugatedTinTexture,
  getSignTexture,
  getStripedBarrierTexture,
} from '../utils/ProceduralTextures';

interface PatrolJeep {
  group: THREE.Group;
  beacon: THREE.Mesh;
  angle: number;
  speedRad: number;
  radius: number;
}

export class MilitaryPerimeter {
  public group = new THREE.Group();
  private searchlights: THREE.Mesh[] = [];
  private patrolJeeps: PatrolJeep[] = [];
  private terrainRef: TerrainSystem;

  constructor(terrain: TerrainSystem) {
    this.terrainRef = terrain;
    const R = terrain.meta.perimeterRadiusM;
    this.buildFenceRing(terrain, R);
    this.buildRoadCheckpoints(terrain);
    this.buildPatrolJeeps(R);
  }

  private buildFenceRing(terrain: TerrainSystem, radius: number): void {
    // 1800 galvanized fence posts around the 64 km circumference (~35m spacing)
    const count = 1800;
    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 4.0, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5c6258, roughness: 0.75, metalness: 0.55 });
    const posts = new THREE.InstancedMesh(postGeo, postMat, count);

    // Authentic alpha-tested diamond chain-link fence panels!
    const panelLen = (2 * Math.PI * radius) / count;
    const panelGeo = new THREE.PlaneGeometry(panelLen, 3.4);
    const panelMat = new THREE.MeshStandardMaterial({
      map: getChainLinkTexture(),
      alphaTest: 0.25,
      transparent: true,
      roughness: 0.65,
      metalness: 0.6,
      side: THREE.DoubleSide,
    });
    const panels = new THREE.InstancedMesh(panelGeo, panelMat, count);

    // Weathered Fallout / 1957 yellow-and-black U.S. Army Restricted Zone signs
    const signCount = Math.floor(count / 10);
    const signGeo = new THREE.BoxGeometry(2.1, 1.1, 0.08);
    const signMat = new THREE.MeshStandardMaterial({
      map: getSignTexture('military', 'U.S. ARMY', 'RESTRICTED ZONE', 'NO TRESPASSING • ORD. 57-B'),
      roughness: 0.52,
      metalness: 0.15,
    });
    const signs = new THREE.InstancedMesh(signGeo, signMat, signCount);

    const dummy = new THREE.Object3D();
    let signIdx = 0;

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      const y = terrain.getHeight(x, z);

      dummy.position.set(x, y + 1.9, z);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);

      const aNext = ((i + 0.5) / count) * Math.PI * 2;
      const px = Math.cos(aNext) * radius;
      const pz = Math.sin(aNext) * radius;
      const py = terrain.getHeight(px, pz);
      dummy.position.set(px, py + 1.75, pz);
      dummy.rotation.set(0, -aNext + Math.PI / 2, 0);
      dummy.updateMatrix();
      panels.setMatrixAt(i, dummy.matrix);

      if (i % 10 === 0 && signIdx < signCount) {
        dummy.position.set(x * 0.998, y + 2.45, z * 0.998);
        dummy.rotation.set(0, -a + Math.PI / 2, 0);
        dummy.updateMatrix();
        signs.setMatrixAt(signIdx++, dummy.matrix);
      }
    }

    this.group.add(posts, panels, signs);
  }

  private buildRoadCheckpoints(terrain: TerrainSystem): void {
    const crossings = terrain.getPerimeterRoadCrossings();
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x454f34, roughness: 0.82 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x9b968a, roughness: 0.95 });
    const sandbagMat = new THREE.MeshStandardMaterial({ color: 0xa69474, roughness: 0.96 });
    const roofMat = new THREE.MeshStandardMaterial({ map: getCorrugatedTinTexture('#53594a'), roughness: 0.72, metalness: 0.35 });
    const stripeMat = new THREE.MeshStandardMaterial({ map: getStripedBarrierTexture(), roughness: 0.45 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0xffe4a8, emissive: 0x805018, emissiveIntensity: 0.45 });
    const warnSignMat = new THREE.MeshStandardMaterial({
      map: getSignTexture('military', 'STOP — CHECKPOINT', 'U.S. ARMY MP', 'AREA CLOSED • 1957'),
      roughness: 0.5,
    });
    const lightConeMat = new THREE.MeshBasicMaterial({
      color: 0xfff4c8,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    for (const c of crossings.slice(0, 12)) {
      const cp = new THREE.Group();
      cp.position.copy(c.pos);
      cp.rotation.y = Math.atan2(c.dir.x, c.dir.z);

      // Concrete roadblocks & stacked burlap sandbags across the highway
      for (const sx of [-4.5, -1.5, 1.5, 4.5]) {
        const barrier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.15, 0.9), concreteMat);
        barrier.position.set(sx, 0.58, 0);
        cp.add(barrier);
      }
      for (let sb = 0; sb < 6; sb++) {
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.36, 0.55), sandbagMat);
        bag.position.set(-5.8 + (sb % 3) * 0.95, 0.18 + Math.floor(sb / 3) * 0.34, -1.4);
        cp.add(bag);
      }

      // Red/white striped gate arm & pivot pedestal
      const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.8, 0.6), oliveMat);
      pedestal.position.set(5.6, 0.9, 0.85);
      const gateArm = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.24, 0.16), stripeMat);
      gateArm.position.set(0.2, 1.55, 0.85);
      const cpSign = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.3, 0.12), warnSignMat);
      cpSign.position.set(0, 2.35, 0.95);
      cp.add(pedestal, gateArm, cpSign);

      // Olive-drab 1957 guardhouse with corrugated roof & lit windows
      const shack = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.8, 3.5), oliveMat);
      shack.position.set(7.6, 1.4, -2.5);
      const shackRoof = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.28, 4.1), roofMat);
      shackRoof.position.set(7.6, 2.95, -2.5);
      const shackWin = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.0, 0.14), winMat);
      shackWin.position.set(7.6, 1.75, -0.72);
      cp.add(shack, shackRoof, shackWin);

      // Tall wooden/steel military watchtower with corrugated roof, railing & sweeping searchlight
      const tower = new THREE.Group();
      tower.position.set(-8.6, 0, -3.5);
      for (const lx of [-1.4, 1.4]) {
        for (const lz of [-1.4, 1.4]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 10.6, 0.24), oliveMat);
          leg.position.set(lx, 5.3, lz);
          tower.add(leg);
        }
      }
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.5, 3.5), oliveMat);
      cab.position.set(0, 11.2, 0);
      const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.28, 4.2), roofMat);
      cabRoof.position.set(0, 12.6, 0);
      const cabWin = new THREE.Mesh(new THREE.BoxGeometry(3.58, 0.85, 3.58), winMat);
      cabWin.position.set(0, 11.55, 0);
      tower.add(cab, cabRoof, cabWin);

      const coneGeo = new THREE.ConeGeometry(8.5, 58, 16, 1, true);
      coneGeo.translate(0, -29, 0);
      coneGeo.rotateX(Math.PI / 2.6);
      const beam = new THREE.Mesh(coneGeo, lightConeMat);
      beam.position.set(0, 12.3, 0);
      tower.add(beam);
      this.searchlights.push(beam);

      cp.add(tower);
      this.group.add(cp);
    }
  }

  /** Classic 1957 Willys M38A1 olive-drab U.S. Army Patrol Jeeps with hood stars, split windshields & red beacons */
  private buildPatrolJeeps(perimeterRadius: number): void {
    const olive = new THREE.MeshStandardMaterial({ color: 0x454f34, roughness: 0.82 });
    const canvasTop = new THREE.MeshStandardMaterial({ color: 0x6b644a, roughness: 0.92 });
    const darkTire = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x99ccd6, transparent: true, opacity: 0.45, roughness: 0.1 });
    const starMat = new THREE.MeshBasicMaterial({ color: 0xf4f1e6 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff0b8 });
    const jerryMat = new THREE.MeshStandardMaterial({ color: 0x3b442b, roughness: 0.8 });

    for (let i = 0; i < 6; i++) {
      const jeep = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.70, 3.45), olive);
      body.position.y = 0.72;
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.22, 1.35), olive);
      hood.position.set(0, 1.08, 0.88);
      const hoodStar = new THREE.Mesh(new THREE.CircleGeometry(0.26, 5), starMat);
      hoodStar.rotation.x = -Math.PI / 2;
      hoodStar.position.set(0, 1.20, 0.92);
      const wsFrame = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.56, 0.08), olive);
      wsFrame.position.set(0, 1.38, 0.28);
      const wsGlass = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.4, 0.10), glassMat);
      wsGlass.position.set(0, 1.40, 0.28);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.42, 0.55), canvasTop);
      seat.position.set(0, 1.05, -0.45);
      const rollbar = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 0.08), olive);
      rollbar.position.set(0, 1.78, -0.58);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), beaconMat.clone());
      beacon.position.set(0, 1.92, -0.58);
      const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12), darkTire);
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0.25, 0.86, -1.80);
      const jerryCan = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.44, 0.36), jerryMat);
      jerryCan.position.set(-0.48, 0.86, -1.80);

      for (const sx of [-0.55, 0.55]) {
        const hl = new THREE.Mesh(new THREE.SphereGeometry(0.10, 8, 8), hlMat);
        hl.position.set(sx, 0.82, 1.74);
        jeep.add(hl);
      }
      for (const wx of [-0.86, 0.86]) {
        for (const wz of [-1.15, 1.15]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 14), darkTire);
          w.rotation.z = Math.PI / 2;
          w.position.set(wx, 0.38, wz);
          jeep.add(w);
        }
      }
      jeep.add(body, hood, hoodStar, wsFrame, wsGlass, seat, rollbar, beacon, spare, jerryCan);
      this.group.add(jeep);

      const dir = i % 2 === 0 ? 1 : -1;
      this.patrolJeeps.push({
        group: jeep,
        beacon,
        angle: (i / 6) * Math.PI * 2,
        speedRad: dir * (13.0 / (perimeterRadius - 32)),
        radius: perimeterRadius - 32,
      });
    }
  }

  public update(elapsed: number, sunY: number, dt = 0.016): void {
    const nightVis = THREE.MathUtils.clamp(1.0 - (sunY + 0.05) * 4.5, 0, 1);
    for (let i = 0; i < this.searchlights.length; i++) {
      const b = this.searchlights[i];
      b.visible = nightVis > 0.05;
      if (b.visible) {
        b.rotation.y = Math.sin(elapsed * 0.45 + i * 1.7) * 1.1;
        (b.material as THREE.MeshBasicMaterial).opacity = 0.16 * nightVis;
      }
    }

    for (let i = 0; i < this.patrolJeeps.length; i++) {
      const j = this.patrolJeeps[i];
      j.angle += j.speedRad * dt;
      const x = Math.cos(j.angle) * j.radius;
      const z = Math.sin(j.angle) * j.radius;
      const y = this.terrainRef.getHeight(x, z);
      j.group.position.set(x, y, z);
      const tangentYaw = Math.atan2(-Math.sin(j.angle) * Math.sign(j.speedRad), Math.cos(j.angle) * Math.sign(j.speedRad));
      j.group.rotation.y = tangentYaw;
      j.beacon.visible = Math.sin(elapsed * 10 + i * 2) > 0;
    }
  }
}
