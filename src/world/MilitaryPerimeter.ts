import * as THREE from 'three';
import { TerrainSystem } from '../geo/TerrainSystem';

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
    // Place fence posts every ~32m around the 64 km circumference (~2000 posts)
    const count = 1800;
    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 3.8, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5c6158, roughness: 0.85, metalness: 0.4 });
    const posts = new THREE.InstancedMesh(postGeo, postMat, count);

    // Horizontal barbed-wire / chain-link fence panels between posts
    const panelLen = (2 * Math.PI * radius) / count;
    const panelGeo = new THREE.PlaneGeometry(panelLen, 3.2);
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0x767c72,
      roughness: 0.7,
      metalness: 0.5,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
    });
    const panels = new THREE.InstancedMesh(panelGeo, panelMat, count);

    // Warning signs every 10th post
    const signCount = Math.floor(count / 10);
    const signGeo = new THREE.BoxGeometry(1.6, 0.9, 0.08);
    const signMat = new THREE.MeshStandardMaterial({
      color: 0xd93829,
      emissive: 0x3a0804,
      roughness: 0.6,
    });
    const signs = new THREE.InstancedMesh(signGeo, signMat, signCount);

    const dummy = new THREE.Object3D();
    let signIdx = 0;

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      const y = terrain.getHeight(x, z);

      dummy.position.set(x, y + 1.8, z);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);

      // Panel mid-point to next post
      const aNext = ((i + 0.5) / count) * Math.PI * 2;
      const px = Math.cos(aNext) * radius;
      const pz = Math.sin(aNext) * radius;
      const py = terrain.getHeight(px, pz);
      dummy.position.set(px, py + 1.65, pz);
      dummy.rotation.set(0, -aNext + Math.PI / 2, 0);
      dummy.updateMatrix();
      panels.setMatrixAt(i, dummy.matrix);

      if (i % 10 === 0 && signIdx < signCount) {
        dummy.position.set(x * 0.999, y + 2.3, z * 0.999);
        dummy.rotation.set(0, -a + Math.PI / 2, 0);
        dummy.updateMatrix();
        signs.setMatrixAt(signIdx++, dummy.matrix);
      }
    }

    this.group.add(posts, panels, signs);
  }

  private buildRoadCheckpoints(terrain: TerrainSystem): void {
    const crossings = terrain.getPerimeterRoadCrossings();
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x454e34, roughness: 0.85 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x9b988e, roughness: 0.95 });
    const stripeRed = new THREE.MeshStandardMaterial({ color: 0xd12c1d, roughness: 0.5 });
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
      const yaw = Math.atan2(c.dir.x, c.dir.z);
      cp.rotation.y = yaw;

      // Concrete roadblocks across the highway
      for (const sx of [-4.5, -1.5, 1.5, 4.5]) {
        const barrier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.2, 0.9), concreteMat);
        barrier.position.set(sx, 0.6, 0);
        cp.add(barrier);
      }

      // Red/white striped gate arm
      const gateArm = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.22, 0.16), stripeRed);
      gateArm.position.set(0, 1.55, 0.7);
      cp.add(gateArm);

      // Olive-drab 1950s guard shack
      const shack = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.8, 3.4), oliveMat);
      shack.position.set(7.5, 1.4, -2.5);
      cp.add(shack);

      // Tall wooden/steel military watchtower
      const tower = new THREE.Group();
      tower.position.set(-8.5, 0, -3.5);
      for (const lx of [-1.4, 1.4]) {
        for (const lz of [-1.4, 1.4]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 10.5, 0.24), oliveMat);
          leg.position.set(lx, 5.25, lz);
          tower.add(leg);
        }
      }
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 3.4), oliveMat);
      cab.position.set(0, 11.2, 0);
      tower.add(cab);

      // Sweeping searchlight beam
      const coneGeo = new THREE.ConeGeometry(8.5, 55, 16, 1, true);
      coneGeo.translate(0, -27.5, 0);
      coneGeo.rotateX(Math.PI / 2.6);
      const beam = new THREE.Mesh(coneGeo, lightConeMat);
      beam.position.set(0, 12.2, 0);
      tower.add(beam);
      this.searchlights.push(beam);

      cp.add(tower);
      this.group.add(cp);
    }
  }

  private buildPatrolJeeps(perimeterRadius: number): void {
    const olive = new THREE.MeshStandardMaterial({ color: 0x454f34, roughness: 0.85 });
    const darkTire = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
    const starMat = new THREE.MeshBasicMaterial({ color: 0xf4f1e6 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff0b8 });

    for (let i = 0; i < 6; i++) {
      const jeep = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.72, 3.45), olive);
      body.position.y = 0.72;
      const hoodStar = new THREE.Mesh(new THREE.CircleGeometry(0.24, 5), starMat);
      hoodStar.rotation.x = -Math.PI / 2;
      hoodStar.position.set(0, 1.09, 0.95);
      const ws = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.55, 0.08), olive);
      ws.position.set(0, 1.32, 0.35);
      const rollbar = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 0.08), olive);
      rollbar.position.set(0, 1.75, -0.55);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), beaconMat.clone());
      beacon.position.set(0, 1.9, -0.55);
      const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12), darkTire);
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0, 0.85, -1.8);

      for (const sx of [-0.55, 0.55]) {
        const hl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), hlMat);
        hl.position.set(sx, 0.82, 1.74);
        jeep.add(hl);
      }
      for (const wx of [-0.85, 0.85]) {
        for (const wz of [-1.15, 1.15]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 12), darkTire);
          w.rotation.z = Math.PI / 2;
          w.position.set(wx, 0.38, wz);
          jeep.add(w);
        }
      }
      jeep.add(body, hoodStar, ws, rollbar, beacon, spare);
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

    // Update patrolling U.S. Army Jeeps around the perimeter fence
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
