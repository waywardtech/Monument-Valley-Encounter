import * as THREE from 'three';
import { TerrainSystem } from '../geo/TerrainSystem';
import { Roadster } from '../vehicle/Roadster';

export type UfoState = 'dormant' | 'approaching' | 'pursuing' | 'retreating';

export interface UfoStatus {
  state: UfoState;
  proximity: number; // 0..1
  inBeam: boolean;
  captureRatio: number; // 0..1 (1 = abducted)
  beamWorldPos: THREE.Vector3;
  beamRadius: number;
  beamIntensity: number;
}

export class UfoEncounter {
  public group = new THREE.Group();
  public state: UfoState = 'dormant';
  public position = new THREE.Vector3(0, 800, 0);

  private saucerMesh = new THREE.Group();
  private rimLights: THREE.Mesh[] = [];
  private beamMesh!: THREE.Mesh;
  private beamMat!: THREE.ShaderMaterial;

  private spawnCountdown = 48; // First encounter after ~48s (or press U anytime)
  private pursuitTimer = 0;
  private captureTimer = 0;
  private lostSightTimer = 0;
  private beamRadius = 14.5;
  private velocity = new THREE.Vector3();
  private onAbducted: () => void;

  constructor(scene: THREE.Scene, onAbducted: () => void) {
    this.onAbducted = onAbducted;
    this.buildMarsAttacksSaucer();
    this.group.visible = false;
    scene.add(this.group);
  }

  private buildMarsAttacksSaucer(): void {
    // Classic 1950s Retro Chrome "Mars Attacks" Flying Saucer (~22m diameter, lathe-turned hull!)
    const chromeMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6eff7,
      roughness: 0.07,
      metalness: 1.0,
      clearcoat: 0.8,
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x26313a,
      roughness: 0.28,
      metalness: 0.9,
    });
    const domeGlass = new THREE.MeshPhysicalMaterial({
      color: 0x3dffaa,
      emissive: 0x14b866,
      emissiveIntensity: 1.3,
      transparent: true,
      opacity: 0.68,
      roughness: 0.06,
      clearcoat: 1.0,
    });

    // Smooth Lathe-turned aerodynamic saucer profile
    const profile = [
      new THREE.Vector2(0.0, -2.0),
      new THREE.Vector2(3.6, -1.9),
      new THREE.Vector2(7.5, -1.2),
      new THREE.Vector2(11.4, -0.15),
      new THREE.Vector2(11.4, 0.25),
      new THREE.Vector2(7.8, 1.35),
      new THREE.Vector2(4.4, 2.05),
      new THREE.Vector2(3.8, 2.15),
    ];
    const hullGeo = new THREE.LatheGeometry(profile, 48);
    const hullMesh = new THREE.Mesh(hullGeo, chromeMat);
    const lowerAccent = new THREE.Mesh(new THREE.TorusGeometry(7.2, 0.28, 10, 48), darkMetal);
    lowerAccent.rotation.x = Math.PI / 2;
    lowerAccent.position.y = -1.2;
    const rimRing = new THREE.Mesh(new THREE.TorusGeometry(11.35, 0.36, 12, 48), chromeMat);
    rimRing.rotation.x = Math.PI / 2;

    // Iconic Mars Attacks glowing dome + retro spire antenna + 3 classic chrome saucer stabilizer fins
    const dome = new THREE.Mesh(new THREE.SphereGeometry(4.3, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), domeGlass);
    dome.position.y = 1.85;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.24, 3.6, 12), chromeMat);
    spire.position.y = 7.3;
    const spireOrb = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), new THREE.MeshBasicMaterial({ color: 0x4dffaa }));
    spireOrb.position.y = 9.15;
    for (let f = 0; f < 3; f++) {
      const fa = (f / 3) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.2, 2.8), chromeMat);
      fin.position.set(Math.cos(fa) * 9.8, 0.2, Math.sin(fa) * 9.8);
      fin.rotation.y = -fa + Math.PI / 2;
      fin.rotation.x = 0.25;
      this.saucerMesh.add(fin);
    }

    // Underside glowing tractor-beam emitter ring
    const emitterMat = new THREE.MeshBasicMaterial({ color: 0x55ffb8 });
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 0.45, 32), emitterMat);
    emitter.position.y = -2.0;

    this.saucerMesh.add(hullMesh, lowerAccent, rimRing, dome, spire, spireOrb, emitter);

    // 12 pulsing neon rim lights
    const lightGeo = new THREE.SphereGeometry(0.45, 8, 8);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const mat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x4dffaa : 0xff4d6d });
      const orb = new THREE.Mesh(lightGeo, mat);
      orb.position.set(Math.cos(a) * 10.6, 0.15, Math.sin(a) * 10.6);
      this.rimLights.push(orb);
      this.saucerMesh.add(orb);
    }

    this.group.add(this.saucerMesh);

    // Volumetric Green/Cyan Tractor Beam Cone (unit height 1.0 scaled dynamically from UFO underside to exact ground!)
    const beamGeo = new THREE.ConeGeometry(this.beamRadius, 1.0, 32, 1, true);
    beamGeo.translate(0, -0.5, 0);
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormal = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float edge = pow(abs(dot(vNormal, vViewDir)), 0.75);
          float rings = 0.55 + 0.45 * sin(vUv.y * 38.0 + uTime * 9.0);
          float vertFade = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
          vec3 col = mix(vec3(0.1, 0.95, 0.55), vec3(0.55, 1.0, 0.9), rings * 0.5);
          float alpha = edge * vertFade * (0.28 + 0.25 * rings) * uIntensity;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamMesh.position.y = -2.0;
    this.beamMesh.visible = false;
    this.group.add(this.beamMesh);
  }

  public triggerNow(carPos: THREE.Vector3): void {
    if (this.state === 'pursuing' || this.state === 'approaching') return;
    const angle = Math.random() * Math.PI * 2;
    this.position.set(carPos.x + Math.cos(angle) * 520, carPos.y + 150, carPos.z + Math.sin(angle) * 520);
    this.velocity.set(0, 0, 0);
    this.state = 'approaching';
    this.pursuitTimer = 125 + Math.random() * 55; // 2 to 3 minutes active pursuit before leaving!
    this.captureTimer = 0;
    this.lostSightTimer = 0;
    this.beamMesh.visible = false;
    this.group.visible = true;
  }

  public reset(): void {
    this.state = 'dormant';
    this.group.visible = false;
    this.beamMesh.visible = false;
    this.velocity.set(0, 0, 0);
    this.spawnCountdown = 65;
    this.captureTimer = 0;
  }

  public update(dt: number, elapsed: number, roadster: Roadster, terrain: TerrainSystem): UfoStatus {
    const status: UfoStatus = {
      state: this.state,
      proximity: 0,
      inBeam: false,
      captureRatio: 0,
      beamWorldPos: this.position.clone(),
      beamRadius: this.beamRadius,
      beamIntensity: 0,
    };

    if (this.state === 'dormant') {
      this.spawnCountdown -= dt;
      if (this.spawnCountdown <= 0) {
        this.triggerNow(roadster.position);
      }
      roadster.setUfoBeamEffect(false, 0, this.position, dt);
      return status;
    }

    // Spin saucer & pulse Mars Attacks rim lights
    this.saucerMesh.rotation.y += dt * 2.4;
    this.saucerMesh.rotation.z = Math.sin(elapsed * 2.2) * 0.08;
    this.beamMat.uniforms.uTime.value = elapsed;

    const toCar = new THREE.Vector3().subVectors(roadster.position, this.position);
    const horizDist = Math.hypot(toCar.x, toCar.z);
    const groundAtUfo = terrain.getHeight(this.position.x, this.position.z);

    if (this.state === 'approaching') {
      this.beamMesh.visible = false;
      const targetPos = new THREE.Vector3(roadster.position.x, groundAtUfo + 42, roadster.position.z);
      const dir = targetPos.sub(this.position).normalize();
      this.position.addScaledVector(dir, 88 * dt);
      if (horizDist < 110) {
        this.state = 'pursuing';
      }
    } else if (this.state === 'pursuing') {
      this.pursuitTimer -= dt;

      // Check if player broke line-of-sight behind a Monument Valley mesa/butte!
      const hasSight = terrain.hasLineOfSight(this.position, roadster.position.clone().add(new THREE.Vector3(0, 2, 0)), 18);
      if (!hasSight) {
        this.lostSightTimer += dt;
      } else {
        this.lostSightTimer = Math.max(0, this.lostSightTimer - dt * 1.4);
      }

      // Tuned so skilled driving can JUST escape, AND saucer hovers nicely inside Chase camera frame!
      const carFwd = roadster.getForwardVector();
      const lead = hasSight ? Math.min(roadster.speedMps * 0.45, 14) : 0;
      const targetX = roadster.position.x + carFwd.x * lead;
      const targetZ = roadster.position.z + carFwd.z * lead;
      const targetY = Math.max(groundAtUfo + 19, roadster.position.y + 19);

      const desired = new THREE.Vector3(targetX - this.position.x, targetY - this.position.y, targetZ - this.position.z);
      const maxSpeed = hasSight ? 39.5 : 22.0; // Roadster hits 47 m/s on US-163 -> just barely escapable!
      const desiredVel = desired.length() > 0.5 ? desired.normalize().multiplyScalar(maxSpeed) : new THREE.Vector3();
      // Slight saucer inertia so sharp S-turns & drifts throw off its aim!
      this.velocity.lerp(desiredVel, Math.min(1, dt * 1.85));
      this.position.addScaledVector(this.velocity, dt);
      this.position.y = Math.max(this.position.y, groundAtUfo + 18);

      // Tractor beam ONLY emanates from the bottom of the UFO when close, reaching EXACTLY to the ground!
      const closeEnough = horizDist < 42 && hasSight;
      if (closeEnough) {
        const beamHeight = Math.max(4, (this.position.y - 2.0) - groundAtUfo);
        this.beamMesh.visible = true;
        this.beamMesh.scale.set(1, beamHeight, 1);
        status.beamIntensity = THREE.MathUtils.smoothstep(42 - horizDist, 0, 14);
        this.beamMat.uniforms.uIntensity.value = status.beamIntensity;
      } else {
        this.beamMesh.visible = false;
        status.beamIntensity = 0;
        this.beamMat.uniforms.uIntensity.value = 0;
      }

      // Check if roadster is inside the light beam!
      const inBeam = closeEnough && horizDist < this.beamRadius;
      status.inBeam = inBeam;

      if (inBeam) {
        this.captureTimer += dt;
        const liftTarget = Math.min(18.0, (this.captureTimer / 5.5) * 18.0);
        roadster.setUfoBeamEffect(true, liftTarget, this.position, dt);
        status.captureRatio = Math.min(1, this.captureTimer / 5.5);
        if (this.captureTimer >= 5.5) {
          this.state = 'retreating';
          this.onAbducted();
        }
      } else {
        this.captureTimer = Math.max(0, this.captureTimer - dt * 1.8);
        roadster.setUfoBeamEffect(false, 0, this.position, dt);
        status.captureRatio = this.captureTimer / 5.5;
      }

      // Retreat after 2-3 minutes of evasion (or sustained mesa cover), then return later!
      if (this.pursuitTimer <= 0 || this.lostSightTimer > 12.0) {
        this.state = 'retreating';
        roadster.setUfoBeamEffect(false, 0, this.position, dt);
      }
    } else if (this.state === 'retreating') {
      this.beamMat.uniforms.uIntensity.value = 0;
      this.beamMesh.visible = false;
      this.position.y += 65 * dt;
      this.position.x += 80 * dt;
      roadster.setUfoBeamEffect(false, 0, this.position, dt);
      if (this.position.y > groundAtUfo + 650) {
        this.state = 'dormant';
        this.group.visible = false;
        this.spawnCountdown = 85 + Math.random() * 45; // Returns again later!
      }
    }

    this.group.position.copy(this.position);
    status.state = this.state;
    status.proximity = THREE.MathUtils.clamp(1.0 - horizDist / 380, 0, 1);
    status.beamWorldPos.set(this.position.x, terrain.getHeight(this.position.x, this.position.z), this.position.z);
    return status;
  }
}
