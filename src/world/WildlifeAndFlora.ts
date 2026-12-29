import * as THREE from 'three';
import { TerrainSystem } from '../geo/TerrainSystem';

interface HawkAgent {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radius: number;
  altitude: number;
  speed: number;
  phase: number;
}

interface GroundAnimal {
  group: THREE.Group;
  kind: 'mustang' | 'coyote' | 'jackrabbit';
  x: number;
  z: number;
  yaw: number;
  speed: number;
  phase: number;
  homeX: number;
  homeZ: number;
}

export class WildlifeAndFlora {
  public group = new THREE.Group();
  private hawks: HawkAgent[] = [];
  private animals: GroundAnimal[] = [];

  constructor(terrain: TerrainSystem) {
    this.buildColoradoPlateauFlora(terrain);
    this.buildSoaringHawks(terrain);
    this.buildGroundFauna(terrain);
  }

  private buildColoradoPlateauFlora(terrain: TerrainSystem): void {
    let seed = 195704;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const dummy = new THREE.Object3D();
    const maxR = terrain.meta.perimeterRadiusM - 300;

    // 1. Utah Juniper Trees (gnarled reddish bark + muted dusty-olive evergreen crowns on mesa benches)
    const juniperCount = 750;
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 2.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3e2b, roughness: 0.95 });
    const crownGeo = new THREE.DodecahedronGeometry(1.75, 1);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x485838, roughness: 0.92 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, juniperCount);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, juniperCount);

    let placedJunipers = 0;
    for (let t = 0; t < juniperCount * 5 && placedJunipers < juniperCount; t++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * maxR;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const surf = terrain.getSurface(x, z);
      const y = terrain.getHeight(x, z);
      // Utah Junipers thrive on higher sandy benches & talus foothills
      if (surf.type !== 'offroad' || surf.slope > 0.38 || y < 55) continue;

      const s = 0.7 + rand() * 1.1;
      dummy.position.set(x, y + 1.0 * s, z);
      dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(placedJunipers, dummy.matrix);

      dummy.position.set(x, y + 2.5 * s, z);
      dummy.scale.set(s * 1.25, s * 0.85, s * 1.15);
      dummy.updateMatrix();
      crowns.setMatrixAt(placedJunipers, dummy.matrix);
      placedJunipers++;
    }
    trunks.count = placedJunipers;
    crowns.count = placedJunipers;

    // 2. Banana / Soapweed Yucca (spiky desert starbursts + creamy flower stalks)
    const yuccaCount = 1400;
    const yuccaGeo = new THREE.ConeGeometry(0.65, 1.15, 7);
    const yuccaMat = new THREE.MeshStandardMaterial({ color: 0x5c6e44, roughness: 0.85 });
    const yuccas = new THREE.InstancedMesh(yuccaGeo, yuccaMat, yuccaCount);

    let placedYucca = 0;
    for (let t = 0; t < yuccaCount * 4 && placedYucca < yuccaCount; t++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * maxR;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const surf = terrain.getSurface(x, z);
      if (surf.type !== 'offroad' || surf.slope > 0.3) continue;
      const y = terrain.getHeight(x, z);
      const s = 0.55 + rand() * 0.9;
      dummy.position.set(x, y + 0.45 * s, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      yuccas.setMatrixAt(placedYucca++, dummy.matrix);
    }
    yuccas.count = placedYucca;

    // 3. Prickly Pear Cactus Clusters (Opuntia)
    const cactusCount = 1200;
    const cactusGeo = new THREE.BoxGeometry(0.45, 0.55, 0.14);
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x4b6e3a, roughness: 0.88 });
    const cacti = new THREE.InstancedMesh(cactusGeo, cactusMat, cactusCount);

    let placedCacti = 0;
    for (let t = 0; t < cactusCount * 4 && placedCacti < cactusCount; t++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * maxR;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const surf = terrain.getSurface(x, z);
      if (surf.type !== 'offroad' || surf.slope > 0.25) continue;
      const y = terrain.getHeight(x, z);
      const s = 0.6 + rand() * 0.8;
      dummy.position.set(x, y + 0.25 * s, z);
      dummy.rotation.set(0.15, rand() * Math.PI * 2, (rand() - 0.5) * 0.3);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      cacti.setMatrixAt(placedCacti++, dummy.matrix);
    }
    cacti.count = placedCacti;

    this.group.add(trunks, crowns, yuccas, cacti);
  }

  private buildSoaringHawks(terrain: TerrainSystem): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4a2e1d, roughness: 0.85 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x6b4328, roughness: 0.85, side: THREE.DoubleSide });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x9e3a20, roughness: 0.8 }); // Red-tailed hawk!

    const spawn = terrain.getScenicSpawn();
    const spots: [number, number][] = [
      [spawn.pos.x + 120, spawn.pos.z + 180],
      [spawn.pos.x - 220, spawn.pos.z + 320],
      ...terrain.meta.landmarks.slice(0, 8).map((l) => [l.x, l.z] as [number, number]),
    ];

    spots.forEach(([cx, cz], idx) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.1, 6), bodyMat);
      body.rotation.x = Math.PI / 2;
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, 0.35), tailMat);
      tail.position.set(0, 0, -0.62);

      const wingGeo = new THREE.BoxGeometry(1.35, 0.05, 0.42);
      wingGeo.translate(0.68, 0, 0);
      const wingL = new THREE.Mesh(wingGeo, wingMat);
      const wingGeoR = new THREE.BoxGeometry(1.35, 0.05, 0.42);
      wingGeoR.translate(-0.68, 0, 0);
      const wingR = new THREE.Mesh(wingGeoR, wingMat);

      g.add(body, tail, wingL, wingR);
      this.group.add(g);

      const baseY = terrain.getHeight(cx, cz);
      this.hawks.push({
        group: g,
        wingL,
        wingR,
        centerX: cx,
        centerZ: cz,
        radius: 90 + (idx % 4) * 55,
        altitude: baseY + 75 + (idx % 3) * 45,
        speed: 0.24 + (idx % 3) * 0.07,
        phase: idx * 1.3,
      });
    });
  }

  private buildGroundFauna(terrain: TerrainSystem): void {
    const spawn = terrain.getScenicSpawn();

    // 1. Wild Navajo Mustangs (small herd near scenic US-163 overlook & John Ford's Point)
    const horseCoats = [0x6e3d24, 0x3a261b, 0xc9a87c, 0x8a4b2a, 0xdad2c4, 0x4e3222];
    const jfp = terrain.meta.landmarks.find((l) => l.name === "John Ford's Point");
    const herdCenters: [number, number][] = [
      [spawn.pos.x + 85, spawn.pos.z + 95],
      [spawn.pos.x + 96, spawn.pos.z + 82],
      [spawn.pos.x + 108, spawn.pos.z + 102],
      [jfp ? jfp.x + 35 : -500, jfp ? jfp.z + 25 : 2100],
      [jfp ? jfp.x + 48 : -480, jfp ? jfp.z + 32 : 2115],
      [jfp ? jfp.x + 28 : -515, jfp ? jfp.z + 40 : 2090],
    ];
    herdCenters.forEach(([hx, hz], i) => {
      const mat = new THREE.MeshStandardMaterial({ color: horseCoats[i % horseCoats.length], roughness: 0.85 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b1410, roughness: 0.9 });
      const g = new THREE.Group();
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 1.75), mat);
      torso.position.set(0, 1.25, 0);
      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.82, 0.36), mat);
      neck.position.set(0, 1.65, 0.85);
      neck.rotation.x = 0.42;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.56), mat);
      head.position.set(0, 1.98, 1.15);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.03, 0.85, 6), darkMat);
      tail.position.set(0, 1.05, -0.95);
      tail.rotation.x = -0.35;
      for (const lx of [-0.22, 0.22]) {
        for (const lz of [-0.62, 0.62]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.95, 6), mat);
          leg.position.set(lx, 0.48, lz);
          g.add(leg);
        }
      }
      g.add(torso, neck, head, tail);
      this.group.add(g);
      this.animals.push({ group: g, kind: 'mustang', x: hx, z: hz, yaw: i * 1.1, speed: 2.2, phase: i * 1.7, homeX: hx, homeZ: hz });
    });

    // 2. Desert Coyotes (6 prowling desert flats)
    const coyoteMat = new THREE.MeshStandardMaterial({ color: 0x9c8262, roughness: 0.9 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const cx = spawn.pos.x + Math.cos(a) * (140 + i * 55);
      const cz = spawn.pos.z + Math.sin(a) * (140 + i * 55);
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.95), coyoteMat);
      body.position.y = 0.55;
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.35, 6), coyoteMat);
      head.rotation.x = Math.PI / 2;
      head.position.set(0, 0.72, 0.58);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.03, 0.48, 6), coyoteMat);
      tail.position.set(0, 0.5, -0.58);
      tail.rotation.x = -0.65;
      g.add(body, head, tail);
      this.group.add(g);
      this.animals.push({ group: g, kind: 'coyote', x: cx, z: cz, yaw: a, speed: 4.5, phase: i * 2.1, homeX: cx, homeZ: cz });
    }

    // 3. Desert Jackrabbits (14 bounding through sagebrush near roads!)
    const rabbitMat = new THREE.MeshStandardMaterial({ color: 0xa68e74, roughness: 0.9 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const r = 45 + (i % 5) * 45;
      const rx = spawn.pos.x + Math.cos(a) * r;
      const rz = spawn.pos.z + Math.sin(a) * r;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), rabbitMat);
      body.scale.set(0.85, 0.85, 1.35);
      body.position.y = 0.18;
      const earL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.05), rabbitMat);
      earL.position.set(0.05, 0.38, 0.12);
      earL.rotation.x = -0.25;
      const earR = earL.clone();
      earR.position.x = -0.05;
      g.add(body, earL, earR);
      this.group.add(g);
      this.animals.push({ group: g, kind: 'jackrabbit', x: rx, z: rz, yaw: a, speed: 6.5, phase: i * 0.9, homeX: rx, homeZ: rz });
    }
  }

  public update(dt: number, elapsed: number, carPos: THREE.Vector3, terrain: TerrainSystem): void {
    // 1. Update soaring red-tailed hawks
    for (const h of this.hawks) {
      const angle = elapsed * h.speed + h.phase;
      const x = h.centerX + Math.cos(angle) * h.radius;
      const z = h.centerZ + Math.sin(angle) * h.radius;
      const y = h.altitude + Math.sin(elapsed * 0.6 + h.phase) * 8.0;
      h.group.position.set(x, y, z);
      h.group.rotation.y = -angle;
      h.group.rotation.z = 0.18; // Banking into thermal turn
      const flap = Math.sin(elapsed * 4.5 + h.phase) * 0.22;
      h.wingL.rotation.z = flap;
      h.wingR.rotation.z = -flap;
    }

    // 2. Update ground fauna (spook & bound away when roadster approaches!)
    for (const a of this.animals) {
      const dx = a.x - carPos.x;
      const dz = a.z - carPos.z;
      const dist = Math.hypot(dx, dz);

      let moveSpeed = a.kind === 'jackrabbit' ? 0.5 : 0.8;
      if (dist < 42) {
        // Flee away from approaching roadster!
        a.yaw = Math.atan2(dx, dz);
        moveSpeed = a.speed * 1.45;
      } else {
        // Gentle wandering around home territory
        const toHomeX = a.homeX - a.x;
        const toHomeZ = a.homeZ - a.z;
        if (Math.hypot(toHomeX, toHomeZ) > 95) {
          a.yaw = Math.atan2(toHomeX, toHomeZ);
        } else {
          a.yaw += Math.sin(elapsed * 0.4 + a.phase) * 0.35 * dt;
        }
      }

      a.x += Math.sin(a.yaw) * moveSpeed * dt;
      a.z += Math.cos(a.yaw) * moveSpeed * dt;
      const y = terrain.getHeight(a.x, a.z);
      const hop = a.kind === 'jackrabbit' ? Math.abs(Math.sin(elapsed * (dist < 42 ? 14 : 4) + a.phase)) * (dist < 42 ? 0.55 : 0.12) : Math.abs(Math.sin(elapsed * 5 + a.phase)) * 0.06;
      a.group.position.set(a.x, y + hop, a.z);
      a.group.rotation.y = a.yaw;
    }
  }
}
