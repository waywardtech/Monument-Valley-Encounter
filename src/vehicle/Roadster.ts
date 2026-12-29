import * as THREE from 'three';
import { SurfaceSample, TerrainSystem } from '../geo/TerrainSystem';
import { GazeContext, OccupantsSystem } from './Occupants';

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  analogSteer?: number; // -1 (right) to +1 (left)
}

export interface RoadsterEvents {
  onTireBlowout?: (wheelName: string) => void;
  onSpareComplete?: () => void;
  onPerimeterHit?: () => void;
  onEmpCutout?: () => void;
  onEmpRecover?: () => void;
  onGearShift?: (upshift: boolean) => void;
  onInterruptedRepair?: () => void;
}

export class Roadster {
  public group = new THREE.Group();
  public bodyGroup = new THREE.Group();
  public position = new THREE.Vector3();
  public velocity = new THREE.Vector3();
  public yaw = 0;
  public speedMps = 0; // signed forward speed
  public steerAngle = 0;

  // Tires: FL, FR, RL, RR (1.0 = healthy, 0.0 = blown)
  public tires: [number, number, number, number] = [1, 1, 1, 1];
  public sparesRemaining = 1;
  public isRepairing = false;
  public repairProgress = 0;

  // Electrics & UFO EMP state
  public headlightsOn = true;
  public electricsAlive = true;
  public voltage = 12.6;
  public inTractorBeam = false;
  public liftAltitude = 0;
  private empRecoverTimer = 0;
  private wasInBeam = false;

  // Surface & drivetrain telemetry
  public currentSurface: SurfaceSample = { type: 'paved', hazard: 0, slope: 0 };
  public slipAmount = 0;
  public lateralSqueal = 0;
  public throttleLoad = 0;
  public gearDisplay = 'N';
  public currentGear = 1;
  public rpm = 800;
  public occupants = new OccupantsSystem();
  private shiftCutTimer = 0;
  private prevGear = 1;
  private activeBlownWheelIdx = 0;

  // Visual sub-parts
  private wheelMeshes: THREE.Object3D[] = [];
  private frontWheelPivots: THREE.Object3D[] = [];
  private steeringWheel!: THREE.Object3D;
  private speedoNeedle!: THREE.Object3D;
  private tachNeedle!: THREE.Object3D;
  private gearStick!: THREE.Object3D;
  private headlightMeshes: THREE.Mesh[] = [];
  private taillightMeshes: THREE.Mesh[] = [];
  private dashGlowMat!: THREE.MeshStandardMaterial;

  // Suspension smoothing
  private pitch = 0;
  private roll = 0;
  private wheelSpin = 0;
  private perimeterWarnCooldown = 0;
  private events: RoadsterEvents;

  constructor(events: RoadsterEvents = {}) {
    this.events = events;
    this.group.add(this.bodyGroup);
    this.build1950sRoadsterMesh();
    this.bodyGroup.add(this.occupants.group);
  }

  private build1950sRoadsterMesh(): void {
    // Classic 1957 Two-Tone Turquoise & Cream Roadster Convertible (Physical Clearcoat + Chrome)
    const bodyPaint = new THREE.MeshPhysicalMaterial({
      color: 0x229b91, // 1957 tropical turquoise
      roughness: 0.16,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const creamPaint = new THREE.MeshPhysicalMaterial({
      color: 0xf6ecd8,
      roughness: 0.2,
      metalness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });
    const chrome = new THREE.MeshStandardMaterial({
      color: 0xf4f8fc,
      roughness: 0.06,
      metalness: 1.0,
    });
    const leather = new THREE.MeshStandardMaterial({
      color: 0x8f4d28,
      roughness: 0.72,
      metalness: 0.04,
    });
    const darkInterior = new THREE.MeshStandardMaterial({
      color: 0x1b1512,
      roughness: 0.85,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xaadbe6,
      transparent: true,
      opacity: 0.32,
      roughness: 0.05,
      metalness: 0.1,
      clearcoat: 1.0,
    });
    this.dashGlowMat = new THREE.MeshStandardMaterial({
      color: 0x1a2824,
      emissive: 0x46e0c2,
      emissiveIntensity: 0.8,
      roughness: 0.3,
    });

    // Main lower chassis body (4.7m long, 1.85m wide)
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.56, 4.65), bodyPaint);
    lowerBody.position.set(0, 0.62, 0);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.bodyGroup.add(lowerBody);

    // Cream side coves (iconic 1957 Corvette / Bel Air styling)
    const coveL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 2.35), creamPaint);
    coveL.position.set(-0.91, 0.62, 0.15);
    const coveR = coveL.clone();
    coveR.position.x = 0.91;
    this.bodyGroup.add(coveL, coveR);

    // Chrome side spears
    const spearL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.045, 4.1), chrome);
    spearL.position.set(-0.92, 0.77, 0);
    const spearR = spearL.clone();
    spearR.position.x = 0.92;
    this.bodyGroup.add(spearL, spearR);

    // Long sculpted 1950s hood (+Z is forward)
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.24, 1.75), bodyPaint);
    hood.position.set(0, 0.92, 1.28);
    hood.rotation.x = 0.04;
    this.bodyGroup.add(hood);

    // Hood scoop / chrome ornament
    const hoodOrn = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.38, 6), chrome);
    hoodOrn.rotation.x = Math.PI / 2;
    hoodOrn.position.set(0, 1.07, 1.85);
    this.bodyGroup.add(hoodOrn);

    // Rear deck / trunk with spare tire bulge
    const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.22, 1.38), bodyPaint);
    trunk.position.set(0, 0.91, -1.55);
    this.bodyGroup.add(trunk);

    // Iconic 1950s Tailfins!
    const finGeo = new THREE.BoxGeometry(0.14, 0.34, 1.45);
    const finL = new THREE.Mesh(finGeo, bodyPaint);
    finL.position.set(-0.84, 1.01, -1.56);
    finL.rotation.x = -0.1;
    const finR = finL.clone();
    finR.position.x = 0.84;
    this.bodyGroup.add(finL, finR);

    // Chrome fin caps
    const finTrimL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 1.48), chrome);
    finTrimL.position.set(-0.84, 1.18, -1.56);
    finTrimL.rotation.x = -0.1;
    const finTrimR = finTrimL.clone();
    finTrimR.position.x = 0.84;
    this.bodyGroup.add(finTrimL, finTrimR);

    // Chrome front & rear bumpers + classic egg-crate grille
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.18, 0.24), chrome);
    frontBumper.position.set(0, 0.44, 2.38);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.18, 0.24), chrome);
    rearBumper.position.set(0, 0.44, -2.38);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.24, 0.08), chrome);
    grille.position.set(0, 0.68, 2.32);
    this.bodyGroup.add(frontBumper, rearBumper, grille);

    // Dual chrome exhaust pipes
    const exhGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.35, 10);
    exhGeo.rotateX(Math.PI / 2);
    const exhL = new THREE.Mesh(exhGeo, chrome);
    exhL.position.set(-0.55, 0.34, -2.42);
    const exhR = exhL.clone();
    exhR.position.x = 0.55;
    this.bodyGroup.add(exhL, exhR);

    // Open Convertible Cockpit
    const cockpitTub = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.35, 1.45), darkInterior);
    cockpitTub.position.set(0, 0.72, -0.15);
    this.bodyGroup.add(cockpitTub);

    // Tan leather bench seat & backrest
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 0.6), leather);
    seatBase.position.set(0, 0.78, -0.45);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.52, 0.18), leather);
    seatBack.position.set(0, 1.05, -0.74);
    seatBack.rotation.x = -0.18;
    this.bodyGroup.add(seatBase, seatBack);

    // Dashboard & glowing 3D analog instrument cluster (Speedometer + Tachometer with live needles!)
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.26, 0.36), bodyPaint);
    dash.position.set(0, 0.96, 0.46);
    const dashPanel = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.14, 0.04), this.dashGlowMat);
    dashPanel.position.set(0, 0.98, 0.28);

    const dialFaceMat = new THREE.MeshStandardMaterial({
      color: 0x0d1514,
      emissive: 0x268274,
      emissiveIntensity: 0.65,
      roughness: 0.2,
    });
    const needleMat = new THREE.MeshBasicMaterial({ color: 0xff4526 });
    const makeAnalogDial = (xPos: number) => {
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.01, 8, 20), chrome);
      bezel.position.set(xPos, 0.99, 0.258);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.062, 20), dialFaceMat);
      face.position.set(xPos, 0.99, 0.255);
      face.rotation.y = Math.PI;
      const pivot = new THREE.Group();
      pivot.position.set(xPos, 0.99, 0.25);
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.052, 0.006), needleMat);
      pin.position.y = 0.022;
      pivot.add(pin);
      this.bodyGroup.add(bezel, face, pivot);
      return pivot;
    };
    this.speedoNeedle = makeAnalogDial(0.46);
    this.tachNeedle = makeAnalogDial(0.30);

    // Chrome floor shifter that moves with gear shifts
    this.gearStick = new THREE.Group();
    this.gearStick.position.set(0.04, 0.72, 0.06);
    const stickShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.34, 8), chrome);
    stickShaft.position.y = 0.17;
    const stickKnob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), creamPaint);
    stickKnob.position.y = 0.35;
    this.gearStick.add(stickShaft, stickKnob);

    // Sculpted chrome bumperettes & grille teeth + curved fender eyebrows
    for (const gx of [-0.48, -0.24, 0, 0.24, 0.48]) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.22, 0.09), chrome);
      tooth.position.set(gx, 0.68, 2.34);
      this.bodyGroup.add(tooth);
    }
    for (const bx of [-0.52, 0.52]) {
      const bFront = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.14), chrome);
      bFront.position.set(bx, 0.48, 2.48);
      const bRear = bFront.clone();
      bRear.position.z = -2.48;
      this.bodyGroup.add(bFront, bRear);
    }
    for (const sx of [-0.68, 0.68]) {
      const hoodBrow = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.34, 14, 1, true, 0, Math.PI), bodyPaint);
      hoodBrow.rotation.x = Math.PI / 2;
      hoodBrow.rotation.z = Math.PI / 2;
      hoodBrow.position.set(sx, 0.80, 2.24);
      this.bodyGroup.add(hoodBrow);
    }

    this.bodyGroup.add(dash, dashPanel, this.gearStick);

    // Steering wheel (left-hand drive)
    const wheelPivot = new THREE.Group();
    wheelPivot.position.set(0.38, 1.06, 0.18);
    wheelPivot.rotation.x = -0.35;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.02, 8, 24), creamPaint);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), chrome);
    hub.rotation.x = Math.PI / 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.02), chrome);
    wheelPivot.add(rim, hub, spoke);
    this.steeringWheel = wheelPivot;
    this.bodyGroup.add(wheelPivot);

    // Wraparound 1950s Windshield
    const wsFrame = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.05, 0.06), chrome);
    wsFrame.position.set(0, 1.44, 0.42);
    const wsGlass = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.44, 0.03), glassMat);
    wsGlass.position.set(0, 1.24, 0.52);
    wsGlass.rotation.x = -0.45;
    const pillarL = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.48, 8), chrome);
    pillarL.position.set(-0.77, 1.24, 0.52);
    pillarL.rotation.x = -0.45;
    const pillarR = pillarL.clone();
    pillarR.position.x = 0.77;
    // Chrome interior rear-view mirror & driver side mirror + 1957 AZ license plate
    const rvMirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.03), chrome);
    rvMirror.position.set(0, 1.38, 0.40);
    const sideMirror = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.025, 12), chrome);
    sideMirror.rotation.x = Math.PI / 2;
    sideMirror.position.set(0.95, 1.04, 0.65);
    // Textured authentic "ARIZONA 1957" rear license plate
    const plateCanvas = document.createElement('canvas');
    plateCanvas.width = 256;
    plateCanvas.height = 128;
    const pctx = plateCanvas.getContext('2d')!;
    pctx.fillStyle = '#e8b938';
    pctx.fillRect(0, 0, 256, 128);
    pctx.strokeStyle = '#1b2028';
    pctx.lineWidth = 8;
    pctx.strokeRect(6, 6, 244, 116);
    pctx.fillStyle = '#1b2028';
    pctx.font = 'bold 22px sans-serif';
    pctx.textAlign = 'center';
    pctx.fillText('ARIZONA 57', 128, 36);
    pctx.font = 'bold 54px monospace';
    pctx.fillText('MV-1957', 128, 98);
    const plateTex = new THREE.CanvasTexture(plateCanvas);
    plateTex.colorSpace = THREE.SRGBColorSpace;
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4, metalness: 0.25 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.02), plateMat);
    plate.position.set(0, 0.56, -2.35);
    this.bodyGroup.add(wsFrame, wsGlass, pillarL, pillarR, rvMirror, sideMirror, plate);

    // Headlights (round chrome bezels + glowing lenses)
    const hlMat = new THREE.MeshStandardMaterial({
      color: 0xfff6dc,
      emissive: 0xffe4a0,
      emissiveIntensity: 2.2,
    });
    const hlGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16);
    hlGeo.rotateX(Math.PI / 2);
    for (const sx of [-0.68, 0.68]) {
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 8, 16), chrome);
      bezel.position.set(sx, 0.78, 2.33);
      const lens = new THREE.Mesh(hlGeo, hlMat.clone());
      lens.position.set(sx, 0.78, 2.31);
      this.headlightMeshes.push(lens);
      this.bodyGroup.add(bezel, lens);
    }

    // Taillights (classic chrome rocket pods)
    const tlMat = new THREE.MeshStandardMaterial({
      color: 0xff2211,
      emissive: 0xff1808,
      emissiveIntensity: 1.5,
    });
    for (const sx of [-0.84, 0.84]) {
      const tl = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), tlMat.clone());
      tl.position.set(sx, 0.96, -2.31);
      this.taillightMeshes.push(tl);
      this.bodyGroup.add(tl);
    }

    // 4 Whitewall Tires + Chrome Hubcaps
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.9 });
    const whitewallMat = new THREE.MeshStandardMaterial({ color: 0xeee8da, roughness: 0.6 });
    const wheelOffsets: [number, number, number][] = [
      [0.92, 0.36, 1.42],  // FL (left is +X when facing +Z)
      [-0.92, 0.36, 1.42], // FR
      [0.92, 0.36, -1.42], // RL
      [-0.92, 0.36, -1.42],// RR
    ];

    wheelOffsets.forEach(([wx, wy, wz], i) => {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      const wheel = new THREE.Group();

      const rubber = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 20), tireMat);
      rubber.rotation.z = Math.PI / 2;
      rubber.castShadow = true;

      const ww = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.25, 20), whitewallMat);
      ww.rotation.z = Math.PI / 2;

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.265, 16), chrome);
      cap.rotation.z = Math.PI / 2;

      wheel.add(rubber, ww, cap);
      pivot.add(wheel);
      this.group.add(pivot);
      this.wheelMeshes.push(wheel);
      if (i < 2) this.frontWheelPivots.push(pivot);
    });
  }

  public spawnAt(pos: THREE.Vector3, yaw: number): void {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.speedMps = 0;
    this.tires = [1, 1, 1, 1];
    this.sparesRemaining = 1;
    this.isRepairing = false;
    this.repairProgress = 0;
    this.electricsAlive = true;
    this.voltage = 12.6;
    this.inTractorBeam = false;
    this.liftAltitude = 0;
    this.empRecoverTimer = 0;
    this.currentGear = 1;
    this.prevGear = 1;
    this.shiftCutTimer = 0;
    this.occupants.reset();
    this.syncTransform(0);
  }

  public hasBlownTire(): boolean {
    return this.tires.some((t) => t <= 0);
  }

  public canSwapSpare(): boolean {
    return this.hasBlownTire() && this.sparesRemaining > 0 && Math.abs(this.speedMps) < 1.8 && !this.inTractorBeam && !this.isRepairing;
  }

  public startSpareSwap(): boolean {
    if (!this.canSwapSpare()) return false;
    const idx = this.tires.findIndex((t) => t <= 0);
    this.activeBlownWheelIdx = idx >= 0 ? idx : 0;
    this.isRepairing = true;
    this.repairProgress = 0;
    return true;
  }

  public getBlownWheelIndex(): number {
    const idx = this.tires.findIndex((t) => t <= 0);
    return idx >= 0 ? idx : this.activeBlownWheelIdx;
  }

  public setCockpitView(isCockpit: boolean): void {
    // Keep starlet passenger visible next to you in cockpit view; hide only driver mesh while seated
    this.occupants.setDriverSeatedHidden(isCockpit);
  }

  public updateOccupants(ctx: Omit<GazeContext, 'blownWheelIdx' | 'isRepairing' | 'repairProgress' | 'inTractorBeam' | 'liftAltitude' | 'speedMps' | 'steerAngle' | 'carWorldPos' | 'carYaw'>): void {
    this.occupants.update({
      ...ctx,
      speedMps: this.speedMps,
      steerAngle: this.steerAngle,
      carWorldPos: this.position,
      carYaw: this.yaw,
      isRepairing: this.isRepairing,
      repairProgress: this.repairProgress,
      blownWheelIdx: this.getBlownWheelIndex(),
      inTractorBeam: this.inTractorBeam,
      liftAltitude: this.liftAltitude,
    });
  }

  public setUfoBeamEffect(inBeam: boolean, liftHeight: number, beamCenter: THREE.Vector3, dt: number): void {
    this.inTractorBeam = inBeam;
    if (inBeam) {
      if (!this.wasInBeam) {
        this.events.onEmpCutout?.();
      }
      if (this.isRepairing) {
        this.isRepairing = false;
        this.events.onInterruptedRepair?.();
      }
      this.electricsAlive = false;
      this.voltage = Math.max(0, this.voltage - dt * 26);
      this.empRecoverTimer = 2.2;
      this.liftAltitude = THREE.MathUtils.lerp(this.liftAltitude, liftHeight, dt * 2.5);
      // Gentle magnetic pull toward beam center when lifted
      if (liftHeight > 0.4) {
        this.position.x = THREE.MathUtils.lerp(this.position.x, beamCenter.x, dt * 0.7);
        this.position.z = THREE.MathUtils.lerp(this.position.z, beamCenter.z, dt * 0.7);
      }
    } else {
      this.liftAltitude = Math.max(0, this.liftAltitude - dt * 9.5);
      if (this.empRecoverTimer > 0) {
        this.empRecoverTimer -= dt;
        this.voltage = 2.5 + Math.random() * 4.0;
        if (this.empRecoverTimer <= 0) {
          this.electricsAlive = true;
          this.voltage = 12.6;
          this.events.onEmpRecover?.();
        }
      } else {
        this.electricsAlive = true;
        this.voltage = 12.6;
      }
    }
    this.wasInBeam = inBeam;
  }

  public update(dt: number, input: InputState, terrain: TerrainSystem): void {
    const clampedDt = Math.min(dt, 0.05);
    if (this.perimeterWarnCooldown > 0) this.perimeterWarnCooldown -= clampedDt;

    // Handle spare tire swap progress (animated 5.5s sequence so you can watch James Dean work!)
    if (this.isRepairing) {
      this.speedMps = 0;
      this.throttleLoad = 0;
      this.lateralSqueal = 0;
      this.repairProgress += clampedDt / 5.5;
      // Visibly lift the roadster on the hydraulic jack!
      const jackSide = this.activeBlownWheelIdx % 2 === 0 ? 1 : -1;
      const jackCurve = Math.sin(Math.min(1, this.repairProgress * 1.15) * Math.PI);
      this.roll = THREE.MathUtils.lerp(this.roll, -jackSide * 0.095 * jackCurve, clampedDt * 6);
      this.position.y = terrain.getHeight(this.position.x, this.position.z) + 0.16 * jackCurve;
      if (this.repairProgress >= 1.0) {
        this.isRepairing = false;
        this.repairProgress = 0;
        const idx = this.tires.findIndex((t) => t <= 0);
        if (idx >= 0) this.tires[idx] = 1.0;
        this.sparesRemaining = Math.max(0, this.sparesRemaining - 1);
        this.events.onSpareComplete?.();
      }
      this.syncTransform(clampedDt);
      return;
    }

    this.currentSurface = terrain.getSurface(this.position.x, this.position.z);
    const blownCount = this.tires.filter((t) => t <= 0).length;

    // Steering input (keyboard or analog gamepad stick)
    const keySteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const targetSteer = input.analogSteer && Math.abs(input.analogSteer) > 0.05 ? input.analogSteer : keySteer;
    const steerLimit = 0.56 / (1 + Math.abs(this.speedMps) * 0.032);
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer * steerLimit, clampedDt * 8.0);
    this.steeringWheel.rotation.z = -this.steerAngle * 3.8;

    // Engine power & surface characteristics
    const maxSpeed =
      blownCount > 0
        ? 7.2 // ~16 mph crippled limp on rim
        : this.currentSurface.type === 'paved'
        ? 47.0 // ~105 mph on US-163
        : this.currentSurface.type === 'dirt'
        ? 27.5 // ~61 mph on Valley Drive
        : 18.0; // ~40 mph off-road desert

    if (this.shiftCutTimer > 0) this.shiftCutTimer -= clampedDt;
    const shiftTorqueMult = this.shiftCutTimer > 0 ? 0.12 : 1.0;
    const engineAccel = this.electricsAlive && this.liftAltitude < 0.35 ? (blownCount > 0 ? 5.5 : 15.2 * shiftTorqueMult) : 0;
    this.throttleLoad = input.forward && engineAccel > 0 ? 1.0 : 0.0;
    const rollingDrag =
      this.currentSurface.type === 'paved' ? 0.32 : this.currentSurface.type === 'dirt' ? 0.65 : 1.45;

    let accel = 0;
    if (input.forward && engineAccel > 0) {
      accel += engineAccel * (1 - Math.max(0, this.speedMps) / maxSpeed);
    }
    if (input.backward) {
      if (this.speedMps > 1.0) {
        accel -= 24.0; // Brakes work even without electrics (hydraulic!)
      } else if (engineAccel > 0) {
        accel -= 7.5; // Reverse
      }
    }
    if (input.handbrake) {
      accel -= Math.sign(this.speedMps) * 18.0;
    }

    // Terrain slope gravity effect
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const normal = terrain.getNormal(this.position.x, this.position.z);
    const slopeAlongFwd = -(normal.x * fwd.x + normal.z * fwd.z);
    accel -= slopeAlongFwd * 15.0;

    // Prevent climbing vertical sandstone cliffs
    if (this.currentSurface.slope > 0.62 && slopeAlongFwd > 0.25) {
      this.speedMps *= 0.82;
    }

    // Apply acceleration + drag
    this.speedMps += accel * clampedDt;
    const drag = (rollingDrag + Math.abs(this.speedMps) * 0.014) * clampedDt;
    if (Math.abs(this.speedMps) <= drag && !input.forward && !input.backward) {
      this.speedMps = 0;
    } else {
      this.speedMps -= Math.sign(this.speedMps) * Math.min(Math.abs(this.speedMps), drag);
    }
    this.speedMps = THREE.MathUtils.clamp(this.speedMps, -12, maxSpeed);

    // Steering & blown-tire pull
    const blownPull =
      (this.tires[0] <= 0 || this.tires[2] <= 0 ? 0.22 : 0) -
      (this.tires[1] <= 0 || this.tires[3] <= 0 ? 0.22 : 0);

    if (this.liftAltitude < 0.35 && Math.abs(this.speedMps) > 0.15) {
      const turnDir = this.speedMps >= 0 ? 1 : -1;
      const grip = this.currentSurface.type === 'paved' ? 1.0 : this.currentSurface.type === 'dirt' ? 0.82 : 0.72;
      const driftBoost = input.handbrake ? 1.45 : 1.0;
      const yawRate = (this.steerAngle + blownPull) * (this.speedMps / 2.8) * 0.68 * grip * driftBoost;
      this.yaw += yawRate * clampedDt * turnDir;
      this.slipAmount = Math.min(1, (Math.abs(this.steerAngle) * Math.abs(this.speedMps) * 0.06 + (input.handbrake ? 0.7 : 0)) * (this.currentSurface.type === 'paved' ? 0.2 : 1.0));
      const turnLateral = Math.abs(this.steerAngle) * Math.max(0, Math.abs(this.speedMps) - 10) * 0.085;
      const brakeLock = (input.handbrake || (input.backward && this.speedMps > 14)) ? 0.75 : 0;
      this.lateralSqueal = this.currentSurface.type === 'paved' ? THREE.MathUtils.clamp(turnLateral + brakeLock - 0.18, 0, 1) : 0;
    } else {
      this.slipAmount = 0;
      this.lateralSqueal = 0;
    }

    // Move roadster
    const nextX = this.position.x + Math.sin(this.yaw) * this.speedMps * clampedDt;
    const nextZ = this.position.z + Math.cos(this.yaw) * this.speedMps * clampedDt;

    // Enforce Military Perimeter Fence boundary
    const maxR = terrain.meta.perimeterRadiusM - 14;
    const distFromCenter = Math.hypot(nextX, nextZ);
    if (distFromCenter > maxR) {
      const scale = maxR / distFromCenter;
      this.position.x = nextX * scale;
      this.position.z = nextZ * scale;
      this.speedMps *= -0.25;
      if (this.perimeterWarnCooldown <= 0) {
        this.perimeterWarnCooldown = 4.0;
        this.events.onPerimeterHit?.();
      }
    } else {
      this.position.x = nextX;
      this.position.z = nextZ;
    }

    const groundY = terrain.getHeight(this.position.x, this.position.z);
    this.position.y = groundY + this.liftAltitude;

    // Surface-aware off-road tire wear & blowout!
    const absSpeed = Math.abs(this.speedMps);
    if (this.liftAltitude < 0.2 && absSpeed > 2.0) {
      let wearRate = 0;
      if (this.currentSurface.type === 'offroad') {
        wearRate = (0.018 + this.currentSurface.hazard * 0.085 + this.currentSurface.slope * 0.05) * (absSpeed / 12.0);
      } else if (this.currentSurface.type === 'dirt' && absSpeed > 22.0) {
        wearRate = 0.0018;
      }

      if (wearRate > 0) {
        const names = ['Front-Left', 'Front-Right', 'Rear-Left', 'Rear-Right'];
        for (let i = 0; i < 4; i++) {
          if (this.tires[i] > 0) {
            // Slight random bias per tire so one blows dramatically first
            const bias = 0.75 + ((i * 37 + Math.floor(this.position.x)) % 10) * 0.06;
            this.tires[i] = Math.max(0, this.tires[i] - wearRate * bias * clampedDt);
            if (this.tires[i] === 0) {
              this.events.onTireBlowout?.(names[i]);
              break; // one blowout at a time
            }
          }
        }
      }
    }

    // Realistic 4-speed 1950s V8 Transmission with distinct gear-shift RPM drops & torque pauses
    const mph = absSpeed * 2.23694;
    if (!this.electricsAlive) {
      this.rpm = THREE.MathUtils.lerp(this.rpm, 0, clampedDt * 6);
      this.gearDisplay = 'OFF';
    } else if (this.speedMps < -0.5) {
      this.gearDisplay = 'R';
      this.rpm = THREE.MathUtils.lerp(this.rpm, 1050 + mph * 105, clampedDt * 8);
    } else if (mph < 1.2 && !input.forward) {
      this.gearDisplay = 'N';
      this.currentGear = 1;
      this.rpm = THREE.MathUtils.lerp(this.rpm, 720 + Math.sin(performance.now() * 0.018) * 35, clampedDt * 8);
    } else {
      let targetGear = this.currentGear;
      if (mph < 22) targetGear = 1;
      else if (mph < 46) targetGear = 2;
      else if (mph < 74) targetGear = 3;
      else targetGear = 4;

      if (targetGear !== this.prevGear) {
        const upshift = targetGear > this.prevGear;
        this.currentGear = targetGear;
        this.prevGear = targetGear;
        this.shiftCutTimer = upshift ? 0.22 : 0.12;
        this.events.onGearShift?.(upshift);
      }

      const gearRanges: [number, number][] = [
        [0, 26],
        [16, 52],
        [38, 80],
        [62, 110],
      ];
      const [lo, hi] = gearRanges[this.currentGear - 1];
      const gearFrac = THREE.MathUtils.clamp((mph - lo) / Math.max(1, hi - lo), 0, 1);
      const targetRpm = 1150 + gearFrac * 3950 + (input.forward ? 320 : 0);
      this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, clampedDt * (this.shiftCutTimer > 0 ? 14 : 7));
      this.gearDisplay = String(this.currentGear);
    }

    // Suspension pitch/roll from terrain normal + body roll + blown tire sag
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const targetPitch = Math.asin(THREE.MathUtils.clamp(-(normal.x * fwd.x + normal.z * fwd.z), -0.5, 0.5)) - accel * 0.004;
    const blownRoll = (this.tires[0] <= 0 || this.tires[2] <= 0 ? 0.07 : 0) - (this.tires[1] <= 0 || this.tires[3] <= 0 ? 0.07 : 0);
    const targetRoll =
      Math.asin(THREE.MathUtils.clamp(normal.x * right.x + normal.z * right.z, -0.5, 0.5)) +
      this.steerAngle * Math.min(absSpeed, 25) * 0.005 +
      blownRoll;

    if (this.liftAltitude > 0.3) {
      // Eerie swaying when lifted by UFO tractor beam
      const t = performance.now() * 0.002;
      this.pitch = THREE.MathUtils.lerp(this.pitch, Math.sin(t * 1.3) * 0.22, clampedDt * 3);
      this.roll = THREE.MathUtils.lerp(this.roll, Math.cos(t * 1.7) * 0.25, clampedDt * 3);
    } else {
      const offroadBounce = this.currentSurface.type === 'offroad' ? Math.sin(performance.now() * 0.025) * Math.min(absSpeed, 15) * 0.0025 : 0;
      this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch + offroadBounce, clampedDt * 7.5);
      this.roll = THREE.MathUtils.lerp(this.roll, targetRoll + offroadBounce * 0.7, clampedDt * 7.5);
    }

    // Update headlights & dashboard glow (flicker/die on EMP!)
    const lightPower = this.electricsAlive && this.headlightsOn ? 1.0 : this.empRecoverTimer > 0 && !this.inTractorBeam ? (Math.random() > 0.65 ? 0.4 : 0) : 0;
    for (const m of this.headlightMeshes) {
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = lightPower * 2.5;
    }
    for (const m of this.taillightMeshes) {
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = this.electricsAlive ? (input.backward ? 3.5 : 1.2) : 0;
    }
    this.dashGlowMat.emissiveIntensity = this.electricsAlive ? 0.85 : 0;

    this.syncTransform(clampedDt);
  }

  private syncTransform(dt: number): void {
    this.group.position.copy(this.position);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = this.yaw;
    this.group.rotation.x = this.pitch;
    this.group.rotation.z = this.roll;

    // Animate live 3D cockpit speedometer, tachometer needles & gear shifter!
    const speedFrac = THREE.MathUtils.clamp(this.getSpeedMph() / 110, 0, 1);
    const rpmFrac = THREE.MathUtils.clamp(this.rpm / 5600, 0, 1);
    this.speedoNeedle.rotation.z = 2.1 - speedFrac * 4.2;
    this.tachNeedle.rotation.z = 2.1 - rpmFrac * 4.2;
    const targetStickX = this.gearDisplay === 'R' ? -0.22 : this.gearDisplay === 'N' ? 0 : (this.currentGear % 2 === 1 ? 0.2 : -0.18);
    const targetStickZ = this.currentGear >= 3 ? -0.14 : 0.1;
    this.gearStick.rotation.x = THREE.MathUtils.lerp(this.gearStick.rotation.x, targetStickX, dt * 10);
    this.gearStick.rotation.z = THREE.MathUtils.lerp(this.gearStick.rotation.z, targetStickZ, dt * 10);

    // Wheel spin & front wheel steering
    this.wheelSpin += (this.speedMps / 0.36) * dt;
    this.frontWheelPivots[0].rotation.y = this.steerAngle;
    this.frontWheelPivots[1].rotation.y = this.steerAngle;
    for (let i = 0; i < 4; i++) {
      this.wheelMeshes[i].rotation.x = this.wheelSpin;
      // Visually flatten blown tire slightly
      this.wheelMeshes[i].scale.set(1, this.tires[i] <= 0 ? 0.78 : 1, this.tires[i] <= 0 ? 0.78 : 1);
    }
  }

  public getForwardVector(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).normalize();
  }

  public getSpeedMph(): number {
    return Math.abs(this.speedMps) * 2.23694;
  }
}
