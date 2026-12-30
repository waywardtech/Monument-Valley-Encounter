import * as THREE from 'three';
import { SurfaceSample, TerrainSystem } from '../geo/TerrainSystem';
import { GazeContext, OccupantsSystem } from './Occupants';
import {
  get3DDashPanelTexture,
  getContactShadowTexture,
  getPleatedLeatherTexture,
  getWhitewallSidewallTexture,
} from '../utils/ProceduralTextures';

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
  private whipAntenna!: THREE.Object3D;
  private contactShadow!: THREE.Mesh;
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
    this.build1957RoadsterMesh();
    this.bodyGroup.add(this.occupants.group);
  }

  private build1957RoadsterMesh(): void {
    // Classic 1957 Tropical Turquoise & India Ivory Convertible (Clearcoat + Mirror Chrome)
    const bodyPaint = new THREE.MeshPhysicalMaterial({
      color: 0x1ea398, // Iconic 1957 GM Tropical Turquoise
      roughness: 0.14,
      metalness: 0.30,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const creamPaint = new THREE.MeshPhysicalMaterial({
      color: 0xf6ebd4, // 1957 India Ivory cove insert
      roughness: 0.18,
      metalness: 0.10,
      clearcoat: 0.9,
      clearcoatRoughness: 0.09,
    });
    const chrome = new THREE.MeshStandardMaterial({
      color: 0xeef3f8,
      roughness: 0.14,
      metalness: 0.92,
      envMapIntensity: 0.72,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      map: getPleatedLeatherTexture(),
      roughness: 0.62,
      metalness: 0.04,
    });
    const canvasBootMat = new THREE.MeshStandardMaterial({
      color: 0xefe3ca,
      roughness: 0.85,
      metalness: 0.0,
    });
    const darkInterior = new THREE.MeshStandardMaterial({
      color: 0x1a1512,
      roughness: 0.88,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbeaf2,
      transparent: true,
      opacity: 0.10,
      roughness: 0.03,
      metalness: 0.0,
      clearcoat: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.dashGlowMat = new THREE.MeshStandardMaterial({
      map: get3DDashPanelTexture(),
      emissive: 0x3ad9bc,
      emissiveMap: get3DDashPanelTexture(),
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.3,
    });

    // Soft elliptical grounded contact shadow under the roadster chassis
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.55, 5.5),
      new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.04;
    this.group.add(this.contactShadow);

    // Undercarriage dark floorpan so wheel arches have solid depth
    const underpan = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.20, 4.35), darkInterior);
    underpan.position.set(0, 0.38, 0);
    this.bodyGroup.add(underpan);

    // Sculpted side quarter panels with generous curved wheel-well arches so front wheels visibly turn with ZERO clipping!
    const makeSideWallShape = () => {
      const s = new THREE.Shape();
      s.moveTo(-2.22, 0.44);
      s.lineTo(-1.92, 0.42);
      s.absarc(-1.42, 0.40, 0.50, Math.PI, 0, true); // rear wheel well (radius 0.50m clears 0.37m tire cleanly)
      s.lineTo(0.92, 0.40);
      s.absarc(1.42, 0.40, 0.50, Math.PI, 0, true); // front wheel well (plenty of clearance for ±35° steering!)
      s.lineTo(2.26, 0.44);
      s.quadraticCurveTo(2.34, 0.72, 2.22, 0.89);
      s.lineTo(0.58, 0.94);
      s.quadraticCurveTo(0.28, 0.92, 0.05, 0.84);
      s.lineTo(-0.76, 0.86);
      s.quadraticCurveTo(-1.25, 0.98, -2.26, 1.18);
      s.quadraticCurveTo(-2.36, 0.88, -2.22, 0.44);
      return s;
    };
    const sideExtrude = new THREE.ExtrudeGeometry(makeSideWallShape(), {
      depth: 0.19,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.035,
      bevelSegments: 3,
      curveSegments: 16,
    });
    // Rotate so Shape +X maps to World +Z (forward), thickness along X
    sideExtrude.rotateY(-Math.PI / 2);

    const leftWall = new THREE.Mesh(sideExtrude, bodyPaint);
    leftWall.position.set(0.89, 0, 0); // outer edge near +0.94, inner well cleared nicely for steering tires!
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;

    const rightWall = new THREE.Mesh(sideExtrude, bodyPaint);
    rightWall.position.set(-0.70, 0, 0);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    this.bodyGroup.add(leftWall, rightWall);

    // Swept India Ivory side cove inserts (tapered 1957 Bel Air / Corvette side sweep!)
    const coveShape = new THREE.Shape();
    coveShape.moveTo(-2.12, 0.56);
    coveShape.lineTo(0.88, 0.62);
    coveShape.quadraticCurveTo(0.98, 0.72, 0.84, 0.84);
    coveShape.lineTo(-2.10, 0.96);
    coveShape.quadraticCurveTo(-2.18, 0.76, -2.12, 0.56);
    const coveGeo = new THREE.ExtrudeGeometry(coveShape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    coveGeo.rotateY(-Math.PI / 2);
    const coveL = new THREE.Mesh(coveGeo, creamPaint);
    coveL.position.set(0.975, 0, 0);
    const coveR = new THREE.Mesh(coveGeo, creamPaint);
    coveR.position.set(-0.945, 0, 0);
    this.bodyGroup.add(coveL, coveR);

    // Stainless-steel sweeping side spears framing the cove & fin edge
    for (const sx of [-0.975, 0.975]) {
      const spearTop = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.032, 3.35), chrome);
      spearTop.position.set(sx, 0.90, -0.58);
      spearTop.rotation.x = 0.045;
      const spearLow = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.028, 3.0), chrome);
      spearLow.position.set(sx, 0.58, -0.62);
      spearLow.rotation.x = -0.02;
      const finCap = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.042, 1.48), chrome);
      finCap.position.set(sx * 0.92, 1.07, -1.56);
      finCap.rotation.x = 0.16;
      this.bodyGroup.add(spearTop, spearLow, finCap);
    }

    // Contoured rounded hood (+Z forward) with twin 1957 Bel Air wind-split chrome rockets
    const hoodGeo = new THREE.BoxGeometry(1.42, 0.24, 1.72, 6, 2, 4);
    const hp = hoodGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < hp.count; i++) {
      const hx = hp.getX(i);
      const hy = hp.getY(i);
      const hz = hp.getZ(i);
      if (hy > 0) {
        // Crown across center + gentle slope forward
        const crown = (1 - (hx / 0.72) ** 2) * 0.095;
        const slope = -hz * 0.04;
        hp.setY(i, hy + crown + slope);
      }
    }
    hoodGeo.computeVertexNormals();
    const hood = new THREE.Mesh(hoodGeo, bodyPaint);
    hood.position.set(0, 0.87, 1.38);
    hood.castShadow = true;
    this.bodyGroup.add(hood);

    // Chrome hood crest + twin wind-split jet ornaments
    const centerOrn = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.42, 8), chrome);
    centerOrn.rotation.x = Math.PI / 2;
    centerOrn.position.set(0, 1.05, 1.98);
    this.bodyGroup.add(centerOrn);
    for (const wx of [-0.42, 0.42]) {
      const split = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.045, 0.72), chrome);
      split.position.set(wx, 1.03, 1.72);
      split.rotation.x = 0.04;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.16, 8), chrome);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(wx, 1.02, 2.12);
      this.bodyGroup.add(split, tip);
    }

    // Contoured rear trunk deck curving gently between the twin tailfins
    const trunkGeo = new THREE.BoxGeometry(1.44, 0.28, 1.48, 6, 2, 4);
    const tp = trunkGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < tp.count; i++) {
      const tx = tp.getX(i);
      const ty = tp.getY(i);
      const tz = tp.getZ(i);
      if (ty > 0) {
        const crown = (1 - (tx / 0.73) ** 2) * 0.075;
        const slope = tz * 0.075;
        tp.setY(i, ty + crown + slope);
      }
    }
    trunkGeo.computeVertexNormals();
    const trunk = new THREE.Mesh(trunkGeo, bodyPaint);
    trunk.position.set(0, 0.80, -1.52);
    trunk.castShadow = true;
    this.bodyGroup.add(trunk);

    // Classic 1957 Rear V-Emblem & recessed license plate bay
    const vLeft = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.03), chrome);
    vLeft.position.set(-0.12, 0.82, -2.27);
    vLeft.rotation.z = -0.32;
    const vRight = vLeft.clone();
    vRight.position.x = 0.12;
    vRight.rotation.z = 0.32;
    this.bodyGroup.add(vLeft, vRight);

    // Curved front & rear wraparound chrome bumpers with iconic 1957 Dagmar bullet guards!
    const bumperCurveF = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.17, 0.22), chrome);
    bumperCurveF.position.set(0, 0.44, 2.38);
    const bumperCurveR = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.18, 0.24), chrome);
    bumperCurveR.position.set(0, 0.46, -2.36);
    this.bodyGroup.add(bumperCurveF, bumperCurveR);

    for (const bx of [-0.56, 0.56]) {
      // Dagmar bumper bullets front & rear
      const dagBaseF = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 0.24, 12), chrome);
      dagBaseF.rotation.x = Math.PI / 2;
      dagBaseF.position.set(bx, 0.47, 2.48);
      const dagTipF = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), chrome);
      dagTipF.position.set(bx, 0.47, 2.60);
      const dagRear = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.14), chrome);
      dagRear.position.set(bx, 0.50, -2.47);
      this.bodyGroup.add(dagBaseF, dagTipF, dagRear);
    }

    // Wide 1957 egg-crate chrome grille with oval surround & amber parking lights
    const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.26, 0.08), darkInterior);
    grilleBg.position.set(0, 0.65, 2.28);
    const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.05, 0.12), chrome);
    grilleBar.position.set(0, 0.65, 2.32);
    const grilleTop = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.04, 0.12), chrome);
    grilleTop.position.set(0, 0.78, 2.32);
    const grilleBot = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.04, 0.12), chrome);
    grilleBot.position.set(0, 0.52, 2.32);
    this.bodyGroup.add(grilleBg, grilleBar, grilleTop, grilleBot);
    for (const gx of [-0.52, -0.26, 0, 0.26, 0.52]) {
      const vert = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.24, 0.11), chrome);
      vert.position.set(gx, 0.65, 2.31);
      this.bodyGroup.add(vert);
    }

    // Dual chrome exhaust tips nestled inside rear bumper cutouts
    const exhGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.34, 12);
    exhGeo.rotateX(Math.PI / 2);
    const exhL = new THREE.Mesh(exhGeo, chrome);
    exhL.position.set(-0.56, 0.35, -2.42);
    const exhR = exhL.clone();
    exhR.position.x = 0.56;
    this.bodyGroup.add(exhL, exhR);

    // Open Convertible Cockpit: inner floor, pleated tuck-and-roll bench seat & folded canvas boot cover!
    const cockpitTub = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.36, 1.48), darkInterior);
    cockpitTub.position.set(0, 0.62, -0.15);
    this.bodyGroup.add(cockpitTub);

    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.22, 0.62), leatherMat);
    seatBase.position.set(0, 0.76, -0.44);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.48, 0.17), leatherMat);
    seatBack.position.set(0, 1.02, -0.74);
    seatBack.rotation.x = -0.18;
    // Folded cream canvas convertible top boot neatly behind the backrest
    const bootCover = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.42, 12), canvasBootMat);
    bootCover.rotation.z = Math.PI / 2;
    bootCover.scale.set(0.85, 1, 1.35);
    bootCover.position.set(0, 1.02, -0.94);
    this.bodyGroup.add(seatBase, seatBack, bootCover);

    // Chrome antenna whip on rear left quarter panel (vibrates with speed!)
    this.whipAntenna = new THREE.Group();
    this.whipAntenna.position.set(0.84, 1.02, -1.35);
    const antBase = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.06, 8), chrome);
    const antMast = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.009, 1.15, 6), chrome);
    antMast.position.y = 0.6;
    const antTip = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), chrome);
    antTip.position.y = 1.18;
    this.whipAntenna.add(antBase, antMast, antTip);
    this.bodyGroup.add(this.whipAntenna);

    // Sculpted 1957 double-cowl Dashboard with padded leather eyebrow + readable 3D gauges & Delco faceplate
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.25, 0.36), bodyPaint);
    dash.position.set(0, 0.94, 0.46);
    const dashPad = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.06, 0.38), new THREE.MeshStandardMaterial({ color: 0x6b3a1e, roughness: 0.78 }));
    dashPad.position.set(0, 1.07, 0.46);
    const dashPanel = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.16, 0.04), this.dashGlowMat);
    dashPanel.position.set(0, 0.95, 0.275);

    const dialFaceMat = new THREE.MeshStandardMaterial({
      color: 0x0b1413,
      emissive: 0x2ca894,
      emissiveIntensity: 0.72,
      roughness: 0.18,
    });
    const needleMat = new THREE.MeshBasicMaterial({ color: 0xff4526 });
    const makeAnalogDial = (xPos: number, r = 0.068) => {
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(r, 0.011, 10, 24), chrome);
      bezel.position.set(xPos, 0.97, 0.252);
      const face = new THREE.Mesh(new THREE.CircleGeometry(r - 0.006, 24), dialFaceMat);
      face.position.set(xPos, 0.97, 0.250);
      face.rotation.y = Math.PI;
      const pivot = new THREE.Group();
      pivot.position.set(xPos, 0.97, 0.244);
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.008, r * 0.78, 0.005), needleMat);
      pin.position.y = r * 0.32;
      pivot.add(pin);
      this.bodyGroup.add(bezel, face, pivot);
      return pivot;
    };
    this.speedoNeedle = makeAnalogDial(0.46, 0.072);
    this.tachNeedle = makeAnalogDial(0.28, 0.056);

    // Chrome floor shifter with white Bakelite ball knob
    this.gearStick = new THREE.Group();
    this.gearStick.position.set(0.05, 0.68, 0.04);
    const stickShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.38, 8), chrome);
    stickShaft.position.y = 0.19;
    const stickKnob = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), creamPaint);
    stickKnob.position.y = 0.39;
    this.gearStick.add(stickShaft, stickKnob);
    this.bodyGroup.add(dash, dashPad, dashPanel, this.gearStick);

    // Dished 3-spoke 1957 steering wheel with chrome horn ring (left-hand drive)
    const wheelPivot = new THREE.Group();
    wheelPivot.position.set(0.38, 1.05, 0.16);
    wheelPivot.rotation.x = -0.35;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.021, 10, 28), creamPaint);
    const hornRing = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.008, 8, 24), chrome);
    hornRing.position.z = -0.015;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.05, 14), chrome);
    hub.rotation.x = Math.PI / 2;
    for (let s = 0; s < 3; s++) {
      const a = (s * Math.PI * 2) / 3 + Math.PI / 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.18, 0.018), chrome);
      spoke.position.set(Math.cos(a) * 0.095, Math.sin(a) * 0.095, -0.01);
      spoke.rotation.z = a - Math.PI / 2;
      wheelPivot.add(spoke);
    }
    wheelPivot.add(rim, hornRing, hub);
    this.steeringWheel = wheelPivot;
    this.bodyGroup.add(wheelPivot);

    // Curved wraparound 1957 panoramic windshield with EXACT-matched TubeGeometry chrome top/bottom rails!
    const arcPtsTop: THREE.Vector3[] = [];
    const arcPtsBot: THREE.Vector3[] = [];
    const segs = 20;
    for (let i = 0; i <= segs; i++) {
      const ang = -0.80 + (i / segs) * 1.60;
      const sx = Math.sin(ang) * 1.02;
      const sz = -0.44 + Math.cos(ang) * 1.02;
      arcPtsTop.push(new THREE.Vector3(sx, 1.46, sz));
      arcPtsBot.push(new THREE.Vector3(sx * 1.03, 1.02, sz + 0.02));
    }
    const wsArc = new THREE.CylinderGeometry(1.02, 1.06, 0.44, 24, 1, true, -0.80, 1.60);
    const wsGlass = new THREE.Mesh(wsArc, glassMat);
    wsGlass.position.set(0, 1.24, -0.44);
    const wsTopTrim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPtsTop), 24, 0.024, 8, false), chrome);
    const wsBotTrim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPtsBot), 24, 0.024, 8, false), chrome);

    // Swept chrome vent-window A-pillars cleanly connecting top & bottom rails
    for (const side of [0, segs]) {
      const pTop = arcPtsTop[side];
      const pBot = arcPtsBot[side];
      const pillar = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(pBot, pTop), 4, 0.022, 8, false), chrome);
      this.bodyGroup.add(pillar);
    }
    // Dual chrome windshield wipers resting neatly along curved lower glass
    for (const wx of [-0.26, 0.24]) {
      const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.014, 0.014), chrome);
      wiper.position.set(wx, 1.07, 0.56);
      wiper.rotation.z = 0.12;
      this.bodyGroup.add(wiper);
    }
    // Framed chrome interior rearview mirror with authentic silver-blue mirror glass face!
    const rvStem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.11, 6), chrome);
    rvStem.position.set(0, 1.42, 0.54);
    const rvHousing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.068, 0.028), chrome);
    rvHousing.position.set(0, 1.36, 0.54);
    const rvGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.21, 0.052),
      new THREE.MeshStandardMaterial({ color: 0xc2d8ea, roughness: 0.16, metalness: 0.55, side: THREE.DoubleSide })
    );
    rvGlass.position.set(0, 1.36, 0.524);
    const sideMirror = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.026, 14), chrome);
    sideMirror.rotation.x = Math.PI / 2;
    sideMirror.position.set(0.96, 1.03, 0.62);
    this.bodyGroup.add(wsGlass, wsTopTrim, wsBotTrim, rvStem, rvHousing, rvGlass, sideMirror);

    // Textured authentic "ARIZONA 1957 • MV-1957" rear license plate
    const plateCanvas = document.createElement('canvas');
    plateCanvas.width = 256;
    plateCanvas.height = 128;
    const pctx = plateCanvas.getContext('2d')!;
    pctx.fillStyle = '#ebbc38';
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
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.38, metalness: 0.25 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.025), plateMat);
    plate.position.set(0, 0.62, -2.31);
    this.bodyGroup.add(plate);

    // Hooded 1957 Headlamps with chrome eyebrows + amber parking lamps
    const hlMat = new THREE.MeshStandardMaterial({
      color: 0xfff6dc,
      emissive: 0xffe096,
      emissiveIntensity: 2.0,
    });
    const amberMat = new THREE.MeshStandardMaterial({ color: 0xff981a, emissive: 0xc26200, emissiveIntensity: 0.5 });
    const hlGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.07, 18);
    hlGeo.rotateX(Math.PI / 2);
    for (const sx of [-0.74, 0.74]) {
      const brow = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.32, 16, 1, true, 0, Math.PI), bodyPaint);
      brow.rotation.x = Math.PI / 2;
      brow.rotation.z = Math.PI / 2;
      brow.position.set(sx, 0.80, 2.22);
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.026, 10, 20), chrome);
      bezel.position.set(sx, 0.78, 2.31);
      const lens = new THREE.Mesh(hlGeo, hlMat.clone());
      lens.position.set(sx, 0.78, 2.29);
      const park = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), amberMat);
      park.position.set(sx * 0.78, 0.65, 2.32);
      this.headlightMeshes.push(lens);
      this.bodyGroup.add(brow, bezel, lens, park);
    }

    // Iconic 1957 Chrome Rocket-Pod Taillights & white backup lamps
    const tlMat = new THREE.MeshStandardMaterial({
      color: 0xff2211,
      emissive: 0xff1608,
      emissiveIntensity: 1.5,
    });
    const backupMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e6, emissive: 0x807c70, emissiveIntensity: 0.25 });
    for (const sx of [-0.80, 0.80]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 0.24, 14), chrome);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(sx, 0.90, -2.26);
      const tl = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.11, 14), tlMat.clone());
      tl.rotation.x = -Math.PI / 2;
      tl.position.set(sx, 0.90, -2.40);
      const bk = new THREE.Mesh(new THREE.CircleGeometry(0.055, 12), backupMat);
      bk.rotation.y = Math.PI;
      bk.position.set(sx, 0.72, -2.31);
      this.taillightMeshes.push(tl);
      this.bodyGroup.add(pod, tl, bk);
    }

    // 4 Authentic Wide-Whitewall Tires with Textured Sidewalls & Spun-Chrome Spinner Hubcaps!
    // Slightly wider track (±0.93) so front whitewalls clearly peek & turn cleanly inside wheel arches!
    const rubberTreadMat = new THREE.MeshStandardMaterial({ color: 0x161618, roughness: 0.92 });
    const wwSideMat = new THREE.MeshStandardMaterial({ map: getWhitewallSidewallTexture(), roughness: 0.52 });
    const wheelOffsets: [number, number, number][] = [
      [0.93, 0.37, 1.42],  // FL (left is +X when facing +Z)
      [-0.93, 0.37, 1.42], // FR
      [0.93, 0.37, -1.42], // RL
      [-0.93, 0.37, -1.42],// RR
    ];

    wheelOffsets.forEach(([wx, wy, wz], i) => {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      const wheel = new THREE.Group();

      // Multi-material cylinder: [tread, top cap, bottom cap]
      const tireGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.24, 28);
      tireGeo.rotateZ(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeo, [rubberTreadMat, wwSideMat, wwSideMat]);
      tire.castShadow = true;

      // Spun chrome hubcap + knockoff spinner bar
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.165, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), chrome);
      const sideSign = wx > 0 ? 1 : -1;
      cap.rotation.z = sideSign > 0 ? -Math.PI / 2 : Math.PI / 2;
      cap.scale.set(1, 0.38, 1);
      cap.position.x = sideSign * 0.122;

      const spinner = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.028, 0.18), chrome);
      spinner.position.x = sideSign * 0.185;

      wheel.add(tire, cap, spinner);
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

    if (this.isRepairing) {
      this.speedMps = 0;
      this.throttleLoad = 0;
      this.lateralSqueal = 0;
      this.repairProgress += clampedDt / 5.5;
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

    // Steering input (keyboard or analog gamepad stick) — crisp visual lock ±35° even while parked!
    const keySteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const targetSteer = input.analogSteer && Math.abs(input.analogSteer) > 0.05 ? input.analogSteer : keySteer;
    const steerLimit = 0.62 / (1 + Math.abs(this.speedMps) * 0.018);
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer * steerLimit, clampedDt * 9.5);
    this.steeringWheel.rotation.z = -this.steerAngle * 3.8;

    const maxSpeed =
      blownCount > 0
        ? 7.2
        : this.currentSurface.type === 'paved'
        ? 47.0
        : this.currentSurface.type === 'dirt'
        ? 27.5
        : 18.0;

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
      if (this.speedMps > 1.0) accel -= 24.0;
      else if (engineAccel > 0) accel -= 7.5;
    }
    if (input.handbrake) accel -= Math.sign(this.speedMps) * 18.0;

    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const normal = terrain.getNormal(this.position.x, this.position.z);
    const slopeAlongFwd = -(normal.x * fwd.x + normal.z * fwd.z);
    accel -= slopeAlongFwd * 15.0;

    if (this.currentSurface.slope > 0.62 && slopeAlongFwd > 0.25) {
      this.speedMps *= 0.82;
    }

    this.speedMps += accel * clampedDt;
    const drag = (rollingDrag + Math.abs(this.speedMps) * 0.014) * clampedDt;
    if (Math.abs(this.speedMps) <= drag && !input.forward && !input.backward) {
      this.speedMps = 0;
    } else {
      this.speedMps -= Math.sign(this.speedMps) * Math.min(Math.abs(this.speedMps), drag);
    }
    this.speedMps = THREE.MathUtils.clamp(this.speedMps, -12, maxSpeed);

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

    const nextX = this.position.x + Math.sin(this.yaw) * this.speedMps * clampedDt;
    const nextZ = this.position.z + Math.cos(this.yaw) * this.speedMps * clampedDt;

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

    // 4-wheel exact terrain + road ribbon sampling so tires NEVER clip through asphalt, dirt, or desert crests!
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const sampleWheelY = (lx: number, lz: number) => {
      const wx = this.position.x + lx * cosY + lz * sinY;
      const wz = this.position.z - lx * sinY + lz * cosY;
      return terrain.getDriveHeight(wx, wz);
    };
    const hFL = sampleWheelY(0.93, 1.42);
    const hFR = sampleWheelY(-0.93, 1.42);
    const hRL = sampleWheelY(0.93, -1.42);
    const hRR = sampleWheelY(-0.93, -1.42);
    const hCenter = terrain.getDriveHeight(this.position.x, this.position.z);
    const avg4 = (hFL + hFR + hRL + hRR) * 0.25;
    // Plant rubber solidly ON top of the road crown (no clipping, no floating!)
    const groundY = Math.max(hCenter, avg4) + 0.015;
    this.position.y = groundY + this.liftAltitude;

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
            const bias = 0.75 + ((i * 37 + Math.floor(this.position.x)) % 10) * 0.06;
            this.tires[i] = Math.max(0, this.tires[i] - wearRate * bias * clampedDt);
            if (this.tires[i] === 0) {
              this.events.onTireBlowout?.(names[i]);
              break;
            }
          }
        }
      }
    }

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

    // Exact 4-wheel pitch & roll derived from the actual wheel contact points on the road/terrain!
    const roadPitch = Math.atan2(((hRL + hRR) * 0.5) - ((hFL + hFR) * 0.5), 2.84);
    const roadRoll = Math.atan2(((hFL + hRL) * 0.5) - ((hFR + hRR) * 0.5), 1.86);
    const targetPitch = THREE.MathUtils.clamp(roadPitch, -0.5, 0.5) - accel * 0.004;
    const blownRoll = (this.tires[0] <= 0 || this.tires[2] <= 0 ? 0.06 : 0) - (this.tires[1] <= 0 || this.tires[3] <= 0 ? 0.06 : 0);
    const targetRoll =
      THREE.MathUtils.clamp(roadRoll, -0.5, 0.5) +
      this.steerAngle * Math.min(absSpeed, 25) * 0.0045 +
      blownRoll;

    if (this.liftAltitude > 0.3) {
      const t = performance.now() * 0.002;
      this.pitch = THREE.MathUtils.lerp(this.pitch, Math.sin(t * 1.3) * 0.22, clampedDt * 3);
      this.roll = THREE.MathUtils.lerp(this.roll, Math.cos(t * 1.7) * 0.25, clampedDt * 3);
    } else {
      const offroadBounce = this.currentSurface.type === 'offroad' ? Math.sin(performance.now() * 0.025) * Math.min(absSpeed, 15) * 0.0025 : 0;
      this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch + offroadBounce, clampedDt * 7.5);
      this.roll = THREE.MathUtils.lerp(this.roll, targetRoll + offroadBounce * 0.7, clampedDt * 7.5);
    }

    // Subtle speed-based bend on the rear chrome whip radio antenna!
    this.whipAntenna.rotation.x = THREE.MathUtils.lerp(
      this.whipAntenna.rotation.x,
      -Math.min(0.45, this.speedMps * 0.012) + Math.sin(performance.now() * 0.018) * 0.015,
      clampedDt * 8
    );

    const lightPower = this.electricsAlive && this.headlightsOn ? 1.0 : this.empRecoverTimer > 0 && !this.inTractorBeam ? (Math.random() > 0.65 ? 0.4 : 0) : 0;
    for (const m of this.headlightMeshes) {
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = lightPower * 2.4;
    }
    for (const m of this.taillightMeshes) {
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = this.electricsAlive ? (input.backward ? 3.8 : 1.3) : 0;
    }
    this.dashGlowMat.emissiveIntensity = this.electricsAlive ? 0.65 : 0;

    this.syncTransform(clampedDt);
  }

  private syncTransform(dt: number): void {
    this.group.position.copy(this.position);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = this.yaw;
    this.group.rotation.x = this.pitch;
    this.group.rotation.z = this.roll;

    // Fade contact shadow as roadster gets lifted off the ground by the UFO beam
    this.contactShadow.visible = this.liftAltitude < 4.5;
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.68 * (1 - this.liftAltitude / 4.5));

    const speedFrac = THREE.MathUtils.clamp(this.getSpeedMph() / 110, 0, 1);
    const rpmFrac = THREE.MathUtils.clamp(this.rpm / 5600, 0, 1);
    this.speedoNeedle.rotation.z = 2.1 - speedFrac * 4.2;
    this.tachNeedle.rotation.z = 2.1 - rpmFrac * 4.2;
    const targetStickX = this.gearDisplay === 'R' ? -0.22 : this.gearDisplay === 'N' ? 0 : (this.currentGear % 2 === 1 ? 0.2 : -0.18);
    const targetStickZ = this.currentGear >= 3 ? -0.14 : 0.1;
    this.gearStick.rotation.x = THREE.MathUtils.lerp(this.gearStick.rotation.x, targetStickX, dt * 10);
    this.gearStick.rotation.z = THREE.MathUtils.lerp(this.gearStick.rotation.z, targetStickZ, dt * 10);

    this.wheelSpin += (this.speedMps / 0.37) * dt;
    // Rotate front wheel knuckles cleanly left/right on steering input (FL & FR pivots)
    this.frontWheelPivots[0].rotation.order = 'YXZ';
    this.frontWheelPivots[1].rotation.order = 'YXZ';
    this.frontWheelPivots[0].rotation.y = this.steerAngle;
    this.frontWheelPivots[1].rotation.y = this.steerAngle;
    for (let i = 0; i < 4; i++) {
      const flat = this.tires[i] <= 0;
      this.wheelMeshes[i].rotation.x = this.wheelSpin;
      this.wheelMeshes[i].scale.set(1, flat ? 0.80 : 1, flat ? 0.80 : 1);
      // Keep bottom of flattened tire resting on road instead of floating/sinking
      this.wheelMeshes[i].position.y = flat ? -0.37 * 0.20 : 0;
    }
  }

  public getForwardVector(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).normalize();
  }

  public getSpeedMph(): number {
    return Math.abs(this.speedMps) * 2.23694;
  }
}
