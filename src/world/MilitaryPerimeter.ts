import * as THREE from 'three';
import { TerrainSystem } from '../geo/TerrainSystem';

export class MilitaryPerimeter {
  public group = new THREE.Group();
  private searchlights: THREE.Mesh[] = [];

  constructor(terrain: TerrainSystem) {
    const R = terrain.meta.perimeterRadiusM;
    this.buildFenceRing(terrain, R);
    this.buildRoadCheckpoints(terrain);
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

  public update(elapsed: number, sunY: number): void {
    const nightVis = THREE.MathUtils.clamp(1.0 - (sunY + 0.05) * 4.5, 0, 1);
    for (let i = 0; i < this.searchlights.length; i++) {
      const b = this.searchlights[i];
      b.visible = nightVis > 0.05;
      if (b.visible) {
        b.rotation.y = Math.sin(elapsed * 0.45 + i * 1.7) * 1.1;
        (b.material as THREE.MeshBasicMaterial).opacity = 0.16 * nightVis;
      }
    }
  }
}
