import * as THREE from 'three';
import { getHeadscarfTexture } from '../utils/ProceduralTextures';

export interface GazeContext {
  elapsed: number;
  dt: number;
  speedMps: number;
  steerAngle: number;
  carWorldPos: THREE.Vector3;
  carYaw: number;
  nearestLandmarkPos: THREE.Vector3 | null;
  ufoActive: boolean;
  ufoWorldPos: THREE.Vector3;
  isRepairing: boolean;
  repairProgress: number;
  blownWheelIdx: number; // 0=FL, 1=FR, 2=RL, 3=RR
  inTractorBeam: boolean;
  liftAltitude: number;
}

interface FloatingProp {
  mesh: THREE.Object3D;
  baseOffset: THREE.Vector3;
  floatOffset: THREE.Vector3;
  spinAxis: THREE.Vector3;
  spinSpeed: number;
  phase: number;
}

export class OccupantsSystem {
  public group = new THREE.Group();

  // Driver (James Dean-alike)
  private driverRoot = new THREE.Group();
  private driverHead = new THREE.Group();
  private driverTorso = new THREE.Group();
  private driverArmL = new THREE.Group();
  private driverArmR = new THREE.Group();

  // Passenger (1950s Starlet)
  private passengerRoot = new THREE.Group();
  private passengerHead = new THREE.Group();
  private passengerTorso = new THREE.Group();
  private scarfTailL!: THREE.Mesh;
  private scarfTailR!: THREE.Mesh;

  // Tire-change 3D props (jack, lug wrench, spare tire, old blown tire)
  private propsRoot = new THREE.Group();
  private jackMesh = new THREE.Group();
  private wrenchMesh = new THREE.Group();
  private spareTireMesh = new THREE.Group();
  private oldTireMesh = new THREE.Group();
  private floatingProps: FloatingProp[] = [];

  // Gaze state
  private glanceTimer = 3.5;
  private glanceActive = 0;
  private driverLookYaw = 0;
  private driverLookPitch = 0;
  private passLookYaw = 0;
  private passLookPitch = 0;

  // Outside/floating state when caught by UFO mid-repair
  public driverOutside = false;
  private caughtOutsideByUfo = false;
  private driverFloatHeight = 0;
  private driverOutsidePos = new THREE.Vector3();

  // Seat coordinates in car-local space (+X = left/driver, -X = right/passenger, +Z = forward)
  private readonly driverSeat = new THREE.Vector3(0.38, 0.80, -0.44);
  private readonly passengerSeat = new THREE.Vector3(-0.38, 0.80, -0.46);

  constructor() {
    this.buildJamesDeanDriver();
    this.buildStarletPassenger();
    this.buildTireChangeProps();

    this.driverRoot.position.copy(this.driverSeat);
    this.passengerRoot.position.copy(this.passengerSeat);
    this.propsRoot.visible = false;

    this.group.add(this.driverRoot, this.passengerRoot, this.propsRoot);
  }

  private buildJamesDeanDriver(): void {
    const skin = new THREE.MeshStandardMaterial({ color: 0xdfb18b, roughness: 0.65 });
    const redJacket = new THREE.MeshStandardMaterial({ color: 0xb8241c, roughness: 0.72 }); // Rebel Without a Cause red jacket!
    const whiteTee = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.85 });
    const denim = new THREE.MeshStandardMaterial({ color: 0x263f66, roughness: 0.85 });
    const darkHair = new THREE.MeshStandardMaterial({ color: 0x1d140e, roughness: 0.45 });
    const shades = new THREE.MeshPhysicalMaterial({ color: 0x111214, roughness: 0.08, metalness: 0.3, clearcoat: 1.0 });

    // Seated denim legs
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.44), denim);
    legs.position.set(0, 0.02, 0.16);
    this.driverRoot.add(legs);

    // Torso (red Harrington jacket open over white T-shirt, rounded 1950s shoulders!)
    this.driverTorso.position.set(0, 0.08, 0);
    const jacketBody = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.16, 0.42, 12), redJacket);
    jacketBody.scale.set(1.12, 1.0, 0.68);
    jacketBody.position.set(0, 0.24, 0);
    const teeFront = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.39, 0.245), whiteTee);
    teeFront.position.set(0, 0.24, 0.005);
    const shoulderCap = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.26, 6, 10), redJacket);
    shoulderCap.rotation.z = Math.PI / 2;
    shoulderCap.position.set(0, 0.41, 0);
    // Popped jacket collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.135, 0.11, 14, 1, true, Math.PI * 0.25, Math.PI * 1.5), redJacket);
    collar.position.set(0, 0.47, -0.02);
    collar.rotation.y = Math.PI;
    this.driverTorso.add(jacketBody, teeFront, shoulderCap, collar);

    // Arms reaching toward steering wheel (+Z)
    const armGeo = new THREE.CylinderGeometry(0.055, 0.048, 0.44, 10);
    armGeo.rotateX(Math.PI / 2);
    const handGeo = new THREE.SphereGeometry(0.052, 10, 10);

    this.driverArmL.position.set(0.22, 0.38, 0.04);
    const armMeshL = new THREE.Mesh(armGeo, redJacket);
    armMeshL.position.set(0, -0.04, 0.22);
    const handL = new THREE.Mesh(handGeo, skin);
    handL.position.set(-0.04, -0.04, 0.44);
    this.driverArmL.add(armMeshL, handL);

    this.driverArmR.position.set(-0.22, 0.38, 0.04);
    const armMeshR = new THREE.Mesh(armGeo, redJacket);
    armMeshR.position.set(0, -0.04, 0.22);
    const handR = new THREE.Mesh(handGeo, skin);
    handR.position.set(0.04, -0.04, 0.44);
    this.driverArmR.add(armMeshR, handR);

    this.driverTorso.add(this.driverArmL, this.driverArmR);

    // Head with sculpted 1950s pompadour & wayfarer shades
    this.driverHead.position.set(0, 0.56, 0.02);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.1, 10), skin);
    neck.position.set(0, -0.05, 0);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 16), skin);
    skull.scale.set(0.92, 1.08, 0.98);
    // Ears for clean silhouette from behind/sides
    const earGeo = new THREE.SphereGeometry(0.024, 8, 8);
    const earL = new THREE.Mesh(earGeo, skin);
    earL.position.set(0.10, 0.0, -0.01);
    const earR = earL.clone();
    earR.position.x = -0.10;
    // Iconic swept-back pompadour wave
    const pompMain = new THREE.Mesh(new THREE.SphereGeometry(0.118, 16, 14), darkHair);
    pompMain.position.set(0, 0.045, -0.018);
    pompMain.scale.set(0.96, 0.85, 1.16);
    const pompWave = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.085, 6, 10), darkHair);
    pompWave.rotation.z = Math.PI / 2;
    pompWave.position.set(0, 0.11, 0.048);
    // Wayfarer shades
    const shadesBar = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.042, 0.038), shades);
    shadesBar.position.set(0, 0.015, 0.102);

    this.driverHead.add(neck, skull, earL, earR, pompMain, pompWave, shadesBar);
    this.driverTorso.add(this.driverHead);
    this.driverRoot.add(this.driverTorso);
  }

  private buildStarletPassenger(): void {
    const skin = new THREE.MeshStandardMaterial({ color: 0xebbfa0, roughness: 0.62 });
    const dress = new THREE.MeshStandardMaterial({ color: 0xf7e3c6, roughness: 0.72 }); // 1950s cream sundress
    const scarfMat = new THREE.MeshStandardMaterial({
      map: getHeadscarfTexture(),
      roughness: 0.48,
      side: THREE.DoubleSide,
    }); // Vintage coral-red polka-dot silk headscarf!
    const blondeHair = new THREE.MeshStandardMaterial({ color: 0xe6be6a, roughness: 0.45 });
    const catEyeFrame = new THREE.MeshStandardMaterial({ color: 0xf7f2e8, roughness: 0.25 });
    const darkLens = new THREE.MeshPhysicalMaterial({ color: 0x161218, roughness: 0.06, clearcoat: 1.0 });
    const lipsMat = new THREE.MeshStandardMaterial({ color: 0xc9202a, roughness: 0.35 });
    const pearlMat = new THREE.MeshStandardMaterial({ color: 0xfff9f0, roughness: 0.15, metalness: 0.2 });

    // Seated skirt/legs
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.42), dress);
    skirt.position.set(0, 0.02, 0.15);
    this.passengerRoot.add(skirt);

    // Torso
    this.passengerTorso.position.set(0, 0.08, 0);
    const bodice = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.15, 0.40, 12), dress);
    bodice.position.set(0, 0.22, 0);
    bodice.scale.set(1.15, 1.0, 0.78);
    // Bare shoulders & arms resting gracefully
    const shoulders = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.36, 10), skin);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.position.set(0, 0.39, 0);
    const pearls = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.012, 8, 16), pearlMat);
    pearls.rotation.x = Math.PI / 2 + 0.25;
    pearls.position.set(0, 0.42, 0.03);
    this.passengerTorso.add(bodice, shoulders, pearls);

    // Head with hair swept up in silk headscarf + cat-eye sunglasses
    this.passengerHead.position.set(0, 0.53, 0.01);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 10), skin);
    neck.position.set(0, -0.05, 0);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 14), skin);
    face.scale.set(0.9, 1.06, 0.95);

    // Hair bun tucked high under headscarf
    const hairFront = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 10), blondeHair);
    hairFront.position.set(0.03, 0.075, 0.055);
    hairFront.scale.set(1.2, 0.55, 0.65);

    // Silk Headscarf dome wrapping her updo + chin tie + fluttering desert tails!
    const scarfDome = new THREE.Mesh(new THREE.SphereGeometry(0.122, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.72), scarfMat);
    scarfDome.position.set(0, 0.035, -0.025);
    scarfDome.rotation.x = -0.35;
    const scarfKnot = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.024, 8, 16), scarfMat);
    scarfKnot.rotation.x = Math.PI / 2 + 0.3;
    scarfKnot.position.set(0, -0.065, 0.01);

    const tailGeo = new THREE.PlaneGeometry(0.085, 0.32, 2, 4);
    tailGeo.translate(0, -0.16, 0);
    this.scarfTailL = new THREE.Mesh(tailGeo, scarfMat);
    this.scarfTailL.position.set(0.05, -0.05, -0.09);
    this.scarfTailL.rotation.x = 0.6;
    this.scarfTailR = new THREE.Mesh(tailGeo, scarfMat);
    this.scarfTailR.position.set(-0.04, -0.05, -0.09);
    this.scarfTailR.rotation.x = 0.7;

    // Classic 1950s Cat-Eye Sunglasses (white frames + dark lenses)
    const catFrame = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.042, 0.03), catEyeFrame);
    catFrame.position.set(0, 0.02, 0.095);
    const lensL = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.036, 0.034), darkLens);
    lensL.position.set(0.046, 0.018, 0.098);
    lensL.rotation.z = 0.14;
    const lensR = lensL.clone();
    lensR.position.x = -0.046;
    lensR.rotation.z = -0.14;

    // Red 1950s lipstick
    const lips = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.014, 0.02), lipsMat);
    lips.position.set(0, -0.045, 0.098);

    this.passengerHead.add(neck, face, hairFront, scarfDome, scarfKnot, this.scarfTailL, this.scarfTailR, catFrame, lensL, lensR, lips);
    this.passengerTorso.add(this.passengerHead);
    this.passengerRoot.add(this.passengerTorso);
  }

  private buildTireChangeProps(): void {
    const redMetal = new THREE.MeshStandardMaterial({ color: 0xcc2218, roughness: 0.35, metalness: 0.6 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xeef3f8, roughness: 0.12, metalness: 0.96 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.9 });
    const whitewall = new THREE.MeshStandardMaterial({ color: 0xeee8da, roughness: 0.6 });

    // 1. Red Hydraulic Scissor Car Jack
    const jackBase = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.45), redMetal);
    const jackArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.12), redMetal);
    jackArm.position.set(0, 0.18, 0);
    const jackHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.55, 8), chrome);
    jackHandle.rotation.z = Math.PI / 2.2;
    jackHandle.position.set(0.26, 0.14, 0);
    this.jackMesh.add(jackBase, jackArm, jackHandle);

    // 2. Chrome 4-Way Cross Lug Wrench
    const bar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.48, 8), chrome);
    const bar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.48, 8), chrome);
    bar2.rotation.z = Math.PI / 2;
    this.wrenchMesh.add(bar1, bar2);

    // 3. Spare & Old Whitewall Tires
    const makeWheel = (flat: boolean) => {
      const g = new THREE.Group();
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.23, 20), rubber);
      r.rotation.z = Math.PI / 2;
      if (flat) r.scale.set(1, 0.75, 0.85);
      const ww = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.24, 20), whitewall);
      ww.rotation.z = Math.PI / 2;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.25, 16), chrome);
      cap.rotation.z = Math.PI / 2;
      g.add(r, ww, cap);
      return g;
    };
    this.spareTireMesh.add(makeWheel(false));
    this.oldTireMesh.add(makeWheel(true));

    this.propsRoot.add(this.jackMesh, this.wrenchMesh, this.spareTireMesh, this.oldTireMesh);

    this.floatingProps = [
      { mesh: this.jackMesh, baseOffset: new THREE.Vector3(), floatOffset: new THREE.Vector3(0.4, 2.2, 0.5), spinAxis: new THREE.Vector3(1, 0.6, 0.3).normalize(), spinSpeed: 1.8, phase: 0.0 },
      { mesh: this.wrenchMesh, baseOffset: new THREE.Vector3(), floatOffset: new THREE.Vector3(-0.3, 3.4, -0.4), spinAxis: new THREE.Vector3(0.3, 1, 0.8).normalize(), spinSpeed: 3.1, phase: 1.4 },
      { mesh: this.spareTireMesh, baseOffset: new THREE.Vector3(), floatOffset: new THREE.Vector3(1.1, 2.8, -0.7), spinAxis: new THREE.Vector3(0.7, 0.2, 1).normalize(), spinSpeed: 1.4, phase: 2.7 },
      { mesh: this.oldTireMesh, baseOffset: new THREE.Vector3(), floatOffset: new THREE.Vector3(-0.9, 1.9, 0.9), spinAxis: new THREE.Vector3(0.2, 0.9, 0.4).normalize(), spinSpeed: 1.6, phase: 4.1 },
    ];
  }

  public setDriverSeatedHidden(hidden: boolean): void {
    this.driverRoot.visible = !hidden || this.driverOutside;
  }

  public reset(): void {
    this.driverOutside = false;
    this.caughtOutsideByUfo = false;
    this.driverFloatHeight = 0;
    this.propsRoot.visible = false;
    this.driverRoot.position.copy(this.driverSeat);
    this.driverRoot.rotation.set(0, 0, 0);
  }

  public update(ctx: GazeContext): void {
    const { dt, elapsed, speedMps, steerAngle, ufoActive, ufoWorldPos, isRepairing, repairProgress, blownWheelIdx, inTractorBeam, liftAltitude } = ctx;

    // 1. Starlet headscarf tails flutter dynamically in desert wind + driving speed!
    const wind = Math.min(1.4, 0.25 + Math.abs(speedMps) * 0.045);
    this.scarfTailL.rotation.x = 0.45 + wind * 0.65 + Math.sin(elapsed * 14) * 0.18 * wind;
    this.scarfTailL.rotation.z = Math.cos(elapsed * 11) * 0.16 * wind;
    this.scarfTailR.rotation.x = 0.55 + wind * 0.65 + Math.cos(elapsed * 15.5) * 0.18 * wind;
    this.scarfTailR.rotation.z = -Math.sin(elapsed * 12) * 0.16 * wind;

    // Wheel local positions for tire-change animation
    const wheelLocal: THREE.Vector3[] = [
      new THREE.Vector3(1.15, 0.0, 1.42),  // FL
      new THREE.Vector3(-1.15, 0.0, 1.42), // FR
      new THREE.Vector3(1.15, 0.0, -1.42), // RL
      new THREE.Vector3(-1.15, 0.0, -1.42),// RR
    ];
    const wPos = wheelLocal[Math.max(0, Math.min(3, blownWheelIdx))];
    const sideSign = wPos.x >= 0 ? 1 : -1;

    // Check if UFO catches the driver WHILE outside changing the tire!
    if ((isRepairing || this.driverOutside) && inTractorBeam) {
      this.caughtOutsideByUfo = true;
    }

    if (this.caughtOutsideByUfo) {
      this.propsRoot.visible = true;
      if (inTractorBeam || liftAltitude > 0.25) {
        // Driver + jack + lug wrench + spare tire + old tire ALL float and tumble awkwardly in the UFO beam!
        this.driverFloatHeight = THREE.MathUtils.lerp(this.driverFloatHeight, Math.max(1.2, liftAltitude * 0.75 + 1.8), dt * 2.2);
        this.driverRoot.position.set(
          wPos.x + sideSign * 0.8 + Math.sin(elapsed * 1.9) * 0.45,
          this.driverFloatHeight + Math.sin(elapsed * 2.7) * 0.35,
          wPos.z + Math.cos(elapsed * 1.6) * 0.4
        );
        // Awkward weightless tumbling & flailing limbs
        this.driverRoot.rotation.set(
          Math.sin(elapsed * 2.1) * 0.65,
          elapsed * 0.9,
          Math.cos(elapsed * 1.8) * 0.55
        );
        this.driverArmL.rotation.set(Math.sin(elapsed * 9) * 0.8 - 0.5, 0, 0.6);
        this.driverArmR.rotation.set(Math.cos(elapsed * 8.5) * 0.8 - 0.5, 0, -0.6);

        // Float & tumble jack, wrench, spare tire, and blown tire!
        for (const fp of this.floatingProps) {
          const targetY = this.driverFloatHeight * 0.85 + fp.floatOffset.y * 0.45 + Math.sin(elapsed * 2.3 + fp.phase) * 0.35;
          fp.mesh.position.set(
            wPos.x + sideSign * 0.6 + fp.floatOffset.x + Math.cos(elapsed * 1.5 + fp.phase) * 0.35,
            targetY,
            wPos.z + fp.floatOffset.z + Math.sin(elapsed * 1.4 + fp.phase) * 0.35
          );
          fp.mesh.rotateOnAxis(fp.spinAxis, fp.spinSpeed * dt);
        }
      } else {
        // Escaped beam — settle back down and climb back into roadster
        this.driverFloatHeight = Math.max(0, this.driverFloatHeight - dt * 5.0);
        if (this.driverFloatHeight <= 0.05) {
          this.caughtOutsideByUfo = false;
          this.driverOutside = false;
          this.propsRoot.visible = false;
          this.driverRoot.position.copy(this.driverSeat);
          this.driverRoot.rotation.set(0, 0, 0);
        }
      }
    } else if (isRepairing) {
      // Detailed animated tire-change sequence!
      this.driverOutside = true;
      this.propsRoot.visible = true;

      this.driverOutsidePos.set(wPos.x + sideSign * 0.62, 0.32, wPos.z);
      this.driverRoot.position.lerp(this.driverOutsidePos, dt * 7);
      // Face the wheel
      this.driverRoot.rotation.set(0.28, sideSign > 0 ? -Math.PI / 2 : Math.PI / 2, 0);

      // Position red hydraulic jack under frame next to wheel
      this.jackMesh.position.set(wPos.x - sideSign * 0.15, 0.05, wPos.z - 0.45);
      this.jackMesh.rotation.set(0, sideSign > 0 ? 0 : Math.PI, 0);
      const jackLift = Math.sin(Math.min(1, repairProgress * 1.2) * Math.PI);
      this.jackMesh.scale.set(1, 0.8 + jackLift * 0.75, 1);

      // Animate lug wrench spinning in driver's hands during loosen (0.15..0.45) & tighten (0.65..0.95)
      const wrenchActive = (repairProgress > 0.12 && repairProgress < 0.48) || (repairProgress > 0.62 && repairProgress < 0.96);
      this.wrenchMesh.position.set(wPos.x + sideSign * 0.18, 0.38, wPos.z);
      this.wrenchMesh.rotation.set(0, sideSign > 0 ? Math.PI / 2 : -Math.PI / 2, wrenchActive ? elapsed * 9.5 : 0);

      // Driver arms pumping jack or cranking lug wrench!
      this.driverArmL.rotation.set(wrenchActive ? Math.sin(elapsed * 9.5) * 0.35 : -0.2, 0, 0);
      this.driverArmR.rotation.set(wrenchActive ? -Math.sin(elapsed * 9.5) * 0.35 : -0.2, 0, 0);

      // Old blown tire slides off & lies on ground; spare tire rolls into place!
      if (repairProgress < 0.5) {
        this.oldTireMesh.position.set(wPos.x + sideSign * (0.08 + repairProgress * 0.9), 0.35, wPos.z + 0.25);
        this.oldTireMesh.rotation.set(0, 0, 0);
        this.spareTireMesh.position.set(wPos.x + sideSign * 0.85, 0.14, wPos.z - 0.85);
        this.spareTireMesh.rotation.set(0, 0, Math.PI / 2);
      } else {
        const t = (repairProgress - 0.5) * 2;
        this.oldTireMesh.position.set(wPos.x + sideSign * 0.95, 0.14, wPos.z + 0.75);
        this.oldTireMesh.rotation.set(0, 0, Math.PI / 2);
        this.spareTireMesh.position.set(
          THREE.MathUtils.lerp(wPos.x + sideSign * 0.85, wPos.x - sideSign * 0.1, t),
          THREE.MathUtils.lerp(0.14, 0.36, t),
          THREE.MathUtils.lerp(wPos.z - 0.85, wPos.z, t)
        );
        this.spareTireMesh.rotation.set(0, 0, THREE.MathUtils.lerp(Math.PI / 2, 0, t));
      }
    } else {
      // Normal seated driving posture
      this.driverOutside = false;
      this.propsRoot.visible = false;
      this.driverRoot.position.lerp(this.driverSeat, dt * 8);
      this.driverRoot.rotation.set(0, 0, -steerAngle * 0.12);

      // Driver hands follow steering wheel rotation
      this.driverArmL.rotation.set(-0.08 + steerAngle * 0.22, -0.1, 0);
      this.driverArmR.rotation.set(-0.08 - steerAngle * 0.22, 0.1, 0);
    }

    // 2. Natural Head-Turning, Eye Glances, Landmark Sightseeing & UFO Tracking!
    this.glanceTimer -= dt;
    if (this.glanceTimer <= 0) {
      this.glanceActive = 2.2 + Math.random() * 1.4; // Warm 2-3s glance at each other
      this.glanceTimer = 7.5 + Math.random() * 6.5;
    }
    if (this.glanceActive > 0) this.glanceActive -= dt;

    let dYaw = steerAngle * 0.55;
    let dPitch = 0;
    let pYaw = Math.sin(elapsed * 0.38) * 0.22;
    let pPitch = 0.04;

    // Priority 1: UFO in the sky -> BOTH look up & track the flying saucer!
    if (ufoActive) {
      const toUfo = ufoWorldPos.clone().sub(ctx.carWorldPos);
      const localYaw = Math.atan2(toUfo.x, toUfo.z) - ctx.carYaw;
      const wrappedYaw = Math.atan2(Math.sin(localYaw), Math.cos(localYaw));
      const horiz = Math.hypot(toUfo.x, toUfo.z);
      const elevPitch = -Math.atan2(toUfo.y, Math.max(4, horiz)); // Negative X rotation looks UP in Three.js!

      pYaw = THREE.MathUtils.clamp(wrappedYaw, -1.25, 1.25);
      pPitch = THREE.MathUtils.clamp(elevPitch, -0.85, 0.25);
      // Driver glances up at UFO too while trying to keep eyes on road
      const driverUfoMix = inTractorBeam ? 1.0 : 0.55 + 0.35 * Math.sin(elapsed * 2.2);
      dYaw = THREE.MathUtils.lerp(dYaw, THREE.MathUtils.clamp(wrappedYaw, -1.1, 1.1), driverUfoMix);
      dPitch = THREE.MathUtils.lerp(0, THREE.MathUtils.clamp(elevPitch, -0.78, 0.2), driverUfoMix);
    } else if (isRepairing) {
      // Starlet turns her head to watch James Dean change the tire!
      pYaw = sideSign > 0 ? 0.95 : -0.75;
      pPitch = 0.28;
      dYaw = 0;
      dPitch = 0.22;
    } else if (this.glanceActive > 0) {
      // Exchanging warm 1950s road-trip glances!
      dYaw = -0.68; // Driver looks right toward passenger
      pYaw = 0.72;  // Passenger looks left toward driver
      pPitch = -0.04;
    } else if (ctx.nearestLandmarkPos) {
      // Sightseeing: turn heads to admire Monument Valley's iconic buttes & mesas!
      const toLm = ctx.nearestLandmarkPos.clone().sub(ctx.carWorldPos);
      const dist = Math.hypot(toLm.x, toLm.z);
      if (dist < 4200) {
        const localYaw = Math.atan2(toLm.x, toLm.z) - ctx.carYaw;
        const wrapped = Math.atan2(Math.sin(localYaw), Math.cos(localYaw));
        if (Math.abs(wrapped) < 1.35) {
          pYaw = THREE.MathUtils.clamp(wrapped, -1.1, 1.1);
          pPitch = -0.14; // Admiring tall mesas
          dYaw = THREE.MathUtils.lerp(dYaw, THREE.MathUtils.clamp(wrapped, -0.7, 0.7), 0.35);
          dPitch = -0.06;
        }
      }
    }

    this.driverLookYaw = THREE.MathUtils.lerp(this.driverLookYaw, dYaw, dt * 4.5);
    this.driverLookPitch = THREE.MathUtils.lerp(this.driverLookPitch, dPitch, dt * 4.5);
    this.passLookYaw = THREE.MathUtils.lerp(this.passLookYaw, pYaw, dt * 4.2);
    this.passLookPitch = THREE.MathUtils.lerp(this.passLookPitch, pPitch, dt * 4.2);

    this.driverHead.rotation.set(this.driverLookPitch, this.driverLookYaw, 0);
    this.passengerHead.rotation.set(this.passLookPitch, this.passLookYaw, 0);
    // Passenger subtly sways with cornering g-force
    this.passengerTorso.rotation.z = THREE.MathUtils.lerp(this.passengerTorso.rotation.z, -steerAngle * Math.min(Math.abs(speedMps), 22) * 0.008, dt * 5);
  }
}
