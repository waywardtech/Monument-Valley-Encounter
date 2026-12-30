import * as THREE from 'three';
import { getAsphaltRoadTexture, getDirtRoadTexture } from '../utils/ProceduralTextures';

export interface Landmark {
  name: string;
  lat: number;
  lon: number;
  x: number;
  z: number;
}

export interface GeoMeta {
  centerLat: number;
  centerLon: number;
  worldSizeM: number;
  heightmapRes: number;
  minElevationM: number;
  maxElevationM: number;
  perimeterRadiusM: number;
  landmarks: Landmark[];
}

export interface RoadWay {
  name: string;
  ref: string;
  highway: string;
  points: [number, number][];
}

export interface RoadData {
  paved: RoadWay[];
  dirt: RoadWay[];
}

export type SurfaceType = 'paved' | 'dirt' | 'offroad';

export interface SurfaceSample {
  type: SurfaceType;
  hazard: number; // 0..1 roughness/rockiness
  slope: number;  // 0..1+ tan(angle)
}

export class TerrainSystem {
  public meta!: GeoMeta;
  public roads!: RoadData;
  public smoothPavedPolys: [number, number][][] = [];
  public smoothDirtPolys: [number, number][][] = [];
  public heights!: Float32Array; // meters relative to minElevationM
  public maskData!: Uint8ClampedArray;
  public maskSize = 2048;

  public mesh!: THREE.Mesh;
  public material!: THREE.ShaderMaterial;
  public propsGroup = new THREE.Group();
  public roadsGroup = new THREE.Group();

  private halfSize = 12000;
  private cellSize = 1;

  public uniforms = {
    uSatTex: { value: null as THREE.Texture | null },
    uMaskTex: { value: null as THREE.Texture | null },
    uHeightTex: { value: null as THREE.Texture | null },
    uMaxRelief: { value: 620.0 },
    uSunDir: { value: new THREE.Vector3(0.6, 0.5, 0.6).normalize() },
    uSunColor: { value: new THREE.Color(1.0, 0.9, 0.75) },
    uSkyHorizon: { value: new THREE.Color(0.86, 0.65, 0.48) },
    uSkyZenith: { value: new THREE.Color(0.24, 0.46, 0.78) },
    uFogDensity: { value: 0.000085 },
    uAmbient: { value: new THREE.Color(0.32, 0.25, 0.22) },
    uWorldSize: { value: 24000.0 },
    uCarPos: { value: new THREE.Vector3() },
    uCarDir: { value: new THREE.Vector3(0, 0, -1) },
    uHeadlights: { value: 0.0 },
    uBeamPos: { value: new THREE.Vector3(0, -9999, 0) },
    uBeamRadius: { value: 18.0 },
    uBeamIntensity: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  public async load(onProgress?: (msg: string, pct: number) => void, ultraMode = false): Promise<void> {
    onProgress?.('Loading Monument Valley metadata & road network...', 15);
    const [metaRes, roadsRes, hmRes] = await Promise.all([
      fetch('./geo/meta.json'),
      fetch('./geo/roads.json'),
      fetch('./geo/heightmap.bin'),
    ]);
    this.meta = await metaRes.json();
    this.roads = await roadsRes.json();
    const hmBuf = await hmRes.arrayBuffer();

    this.halfSize = this.meta.worldSizeM / 2;
    this.uniforms.uWorldSize.value = this.meta.worldSizeM;

    const res = this.meta.heightmapRes;
    this.cellSize = this.meta.worldSizeM / (res - 1);
    const u16 = new Uint16Array(hmBuf);
    const relief = this.meta.maxElevationM - this.meta.minElevationM;
    this.uniforms.uMaxRelief.value = relief;
    this.heights = new Float32Array(u16.length);
    for (let i = 0; i < u16.length; i++) {
      this.heights[i] = (u16[i] / 65535.0) * relief;
    }

    // Build compact 512x512 GPU heightmap texture for real-time mesa horizon self-shadowing!
    const hTexRes = 512;
    const hBytes = new Uint8Array(hTexRes * hTexRes * 4);
    for (let y = 0; y < hTexRes; y++) {
      const sy = Math.min(res - 1, Math.floor((y / (hTexRes - 1)) * (res - 1)));
      for (let x = 0; x < hTexRes; x++) {
        const sx = Math.min(res - 1, Math.floor((x / (hTexRes - 1)) * (res - 1)));
        const v = Math.round((this.heights[sy * res + sx] / Math.max(1, relief)) * 255);
        const idx = (y * hTexRes + x) * 4;
        hBytes[idx] = v;
        hBytes[idx + 1] = v;
        hBytes[idx + 2] = v;
        hBytes[idx + 3] = 255;
      }
    }
    const hTex = new THREE.DataTexture(hBytes, hTexRes, hTexRes, THREE.RGBAFormat);
    hTex.minFilter = THREE.LinearFilter;
    hTex.magFilter = THREE.LinearFilter;
    hTex.flipY = true;
    hTex.needsUpdate = true;
    this.uniforms.uHeightTex.value = hTex;

    onProgress?.('Loading 4K ESRI satellite imagery & surface masks...', 45);
    const texLoader = new THREE.TextureLoader();
    const [satTex, maskImg] = await Promise.all([
      texLoader.loadAsync('./geo/satellite.jpg'),
      this.loadImage('./geo/surface_mask.png'),
    ]);

    satTex.colorSpace = THREE.SRGBColorSpace;
    satTex.anisotropy = ultraMode ? 16 : 8;
    satTex.wrapS = THREE.ClampToEdgeWrapping;
    satTex.wrapT = THREE.ClampToEdgeWrapping;
    this.uniforms.uSatTex.value = satTex;

    // Extract surface mask pixels for fast CPU driving/tire queries
    const canvas = document.createElement('canvas');
    canvas.width = maskImg.width;
    canvas.height = maskImg.height;
    this.maskSize = maskImg.width;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(maskImg, 0, 0);
    this.maskData = ctx.getImageData(0, 0, maskImg.width, maskImg.height).data;

    const maskTex = new THREE.Texture(maskImg);
    maskTex.needsUpdate = true;
    maskTex.wrapS = THREE.ClampToEdgeWrapping;
    maskTex.wrapT = THREE.ClampToEdgeWrapping;
    this.uniforms.uMaskTex.value = maskTex;

    onProgress?.(ultraMode ? 'Building Ultra 1024×1024 photoreal terrain mesh...' : 'Building 24×24 km photoreal sandstone terrain mesh...', 70);
    this.buildTerrainMesh(ultraMode);

    onProgress?.('Laying 1957 asphalt highways & graded Valley Drive...', 80);
    this.buildRoadRibbons();

    onProgress?.('Scattering desert boulders & sagebrush...', 86);
    this.buildDesertProps();
  }

  private loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }

  public getHeight(x: number, z: number): number {
    const res = this.meta.heightmapRes;
    const u = ((x + this.halfSize) / this.meta.worldSizeM) * (res - 1);
    const v = ((z + this.halfSize) / this.meta.worldSizeM) * (res - 1);
    const ix = Math.max(0, Math.min(res - 2, Math.floor(u)));
    const iz = Math.max(0, Math.min(res - 2, Math.floor(v)));
    const fx = Math.max(0, Math.min(1, u - ix));
    const fz = Math.max(0, Math.min(1, v - iz));

    const h00 = this.heights[iz * res + ix];
    const h10 = this.heights[iz * res + ix + 1];
    const h01 = this.heights[(iz + 1) * res + ix];
    const h11 = this.heights[(iz + 1) * res + ix + 1];

    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  }

  public getNormal(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
    const eps = 6.0;
    const hL = this.getHeight(x - eps, z);
    const hR = this.getHeight(x + eps, z);
    const hD = this.getHeight(x, z - eps);
    const hU = this.getHeight(x, z + eps);
    return target.set(hL - hR, 2.0 * eps, hD - hU).normalize();
  }

  public getSurface(x: number, z: number): SurfaceSample {
    const u = Math.max(0, Math.min(0.9999, (x + this.halfSize) / this.meta.worldSizeM));
    const v = Math.max(0, Math.min(0.9999, (z + this.halfSize) / this.meta.worldSizeM));
    const px = Math.floor(u * (this.maskSize - 1));
    const py = Math.floor(v * (this.maskSize - 1));
    const idx = (py * this.maskSize + px) * 4;
    const paved = this.maskData[idx];
    const dirt = this.maskData[idx + 1];
    const hazard = this.maskData[idx + 2] / 255.0;

    const n = this.getNormal(x, z);
    const slope = Math.sqrt(Math.max(0, 1 - n.y * n.y)) / Math.max(0.05, n.y);

    let type: SurfaceType = 'offroad';
    if (paved > 80) type = 'paved';
    else if (dirt > 80) type = 'dirt';

    return { type, hazard, slope };
  }

  /** Fast terrain line-of-sight check for AM radio mesa occlusion and UFO evasion */
  public hasLineOfSight(a: THREE.Vector3, b: THREE.Vector3, steps = 28): boolean {
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      if (this.getHeight(x, z) + 2.0 > y) {
        return false;
      }
    }
    return true;
  }

  /** Return the exact visual height including road ribbon lift so tires rest cleanly ON asphalt/dirt! */
  public getDriveHeight(x: number, z: number): number {
    const h = this.getHeight(x, z);
    const surf = this.getSurface(x, z);
    if (surf.type === 'paved') return h + 0.16;
    if (surf.type === 'dirt') return h + 0.09;
    return h;
  }

  /** Find a scenic spawn point on the main paved highway (SR-47 / US-163) aligned to the right-hand lane facing the Mittens */
  public getScenicSpawn(): { pos: THREE.Vector3; yaw: number; roadDir: THREE.Vector3 } {
    const mitten = this.meta.landmarks.find((l) => l.name === 'West Mitten Butte');
    const targetX = mitten ? mitten.x : -1000;
    const targetZ = mitten ? mitten.z : -500;

    let bestPt: [number, number] | null = null;
    let bestDir = new THREE.Vector3(0.75, 0, -0.66).normalize();
    let bestScore = Infinity;

    const pavedPolys =
      this.smoothPavedPolys.length > 0
        ? this.smoothPavedPolys
        : this.roads.paved.map((w) => w.points);
    for (const pts of pavedPolys) {
      if (pts.length < 3) continue;
      for (let i = 1; i < pts.length - 1; i++) {
        const pt = pts[i];
        const dx = pt[0] - targetX;
        const dz = pt[1] - targetZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 1800 && dist < 5000 && Math.hypot(pt[0], pt[1]) < this.meta.perimeterRadiusM - 1500) {
          const score = Math.abs(dist - 3200);
          if (score < bestScore) {
            bestScore = score;
            bestPt = pt;
            const prev = pts[i - 1];
            const next = pts[i + 1];
            const seg = new THREE.Vector3(next[0] - prev[0], 0, next[1] - prev[1]).normalize();
            // Point the roadster roughly toward West Mitten Butte along the actual road!
            const toMitten = new THREE.Vector3(targetX - pt[0], 0, targetZ - pt[1]).normalize();
            bestDir = seg.dot(toMitten) >= 0 ? seg : seg.negate();
          }
        }
      }
    }

    const cx = bestPt ? bestPt[0] : -3729.1;
    const cz = bestPt ? bestPt[1] : 1181.8;
    // Offset slightly into the American RIGHT-hand lane (+right vector when facing bestDir)
    const rightX = -bestDir.z;
    const rightZ = bestDir.x;
    const sx = cx + rightX * 2.2;
    const sz = cz + rightZ * 2.2;
    const sy = this.getHeight(sx, sz) + 0.15;
    const yaw = Math.atan2(bestDir.x, bestDir.z);
    return { pos: new THREE.Vector3(sx, sy, sz), yaw, roadDir: bestDir.clone() };
  }

  /** Find all points where paved roads cross the military perimeter circle */
  public getPerimeterRoadCrossings(): Array<{ pos: THREE.Vector3; dir: THREE.Vector3 }> {
    const R = this.meta.perimeterRadiusM;
    const crossings: Array<{ pos: THREE.Vector3; dir: THREE.Vector3 }> = [];

    for (const way of [...this.roads.paved, ...this.roads.dirt]) {
      const pts = way.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[i + 1];
        const r0 = Math.hypot(x0, z0);
        const r1 = Math.hypot(x1, z1);
        if ((r0 < R && r1 >= R) || (r0 >= R && r1 < R)) {
          const t = (R - r0) / (r1 - r0);
          const cx = x0 + (x1 - x0) * t;
          const cz = z0 + (z1 - z0) * t;
          // Avoid duplicates within 150m
          if (!crossings.some((c) => Math.hypot(c.pos.x - cx, c.pos.z - cz) < 150)) {
            const dir = new THREE.Vector3(x1 - x0, 0, z1 - z0).normalize();
            crossings.push({
              pos: new THREE.Vector3(cx, this.getHeight(cx, cz), cz),
              dir,
            });
          }
        }
      }
    }
    return crossings;
  }

  private buildTerrainMesh(ultraMode = false): void {
    // 768x768 standard (~1.18M tris) or 1024x1024 Ultra (~2.1M tris, 23m vertex spacing across 24km!)
    const segs = ultraMode ? 1024 : 768;
    const geom = new THREE.PlaneGeometry(this.meta.worldSizeM, this.meta.worldSizeM, segs, segs);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.getHeight(x, z));
    }
    geom.computeVertexNormals();

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying vec2 vUv;

        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform sampler2D uSatTex;
        uniform sampler2D uMaskTex;
        uniform sampler2D uHeightTex;
        uniform float uMaxRelief;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSkyZenith;
        uniform float uFogDensity;
        uniform vec3 uAmbient;
        uniform float uWorldSize;
        uniform vec3 uCarPos;
        uniform vec3 uCarDir;
        uniform float uHeadlights;
        uniform vec3 uBeamPos;
        uniform float uBeamRadius;
        uniform float uBeamIntensity;

        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying vec2 vUv;

        // Fast procedural hash & value noise for sedimentary strata & sand micro-detail
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.03;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 N = normalize(vNormal);
          // Avoid black satellite ortho-shadow crushing on flat desert floor
          vec3 satCol = max(pow(max(texture2D(uSatTex, vUv).rgb, vec3(0.001)), vec3(2.2)), vec3(0.065, 0.032, 0.018));
          vec3 mask = texture2D(uMaskTex, vUv).rgb;

          float slope = clamp(1.0 - N.y, 0.0, 1.0);
          float cliffMask = smoothstep(0.14, 0.40, slope);

          // Procedural De Chelly & Organ Rock Sandstone horizontal strata on steep cliffs (linear colors!)
          float warp = fbm(vWorldPos.xz * 0.008) * 14.0;
          float bandCoord = (vWorldPos.y + warp) * 0.14;
          float strata = sin(bandCoord * 3.14159) * 0.5 + 0.5;
          float fineStrata = noise(vec2(vWorldPos.y * 0.55, (vWorldPos.x + vWorldPos.z) * 0.015));
          float verticalJoints = smoothstep(0.60, 0.90, noise(vec2((vWorldPos.x - vWorldPos.z) * 0.045, vWorldPos.y * 0.008)));
          float talusMask = smoothstep(0.07, 0.22, slope) * (1.0 - cliffMask);

          vec3 redSandstone = vec3(0.46, 0.115, 0.048);
          vec3 ochreLayer   = vec3(0.66, 0.23, 0.088);
          vec3 darkVarnish  = vec3(0.14, 0.042, 0.022);
          vec3 talusCol     = vec3(0.40, 0.135, 0.062);
          vec3 cliffCol = mix(redSandstone, ochreLayer, strata * 0.65 + fineStrata * 0.35);
          cliffCol = mix(cliffCol, darkVarnish, verticalJoints * 0.48);

          // Ground micro-detail grain + analytic bump normal (photoreal close-up sandstone & sand ripples)
          float camDist = length(cameraPosition - vWorldPos);
          float detailFade = 1.0 - smoothstep(60.0, 950.0, camDist);
          float sandGrain = fbm(vWorldPos.xz * 0.45) - 0.5;
          float sandRipple = sin((vWorldPos.x * 1.1 + vWorldPos.z * 0.7) + sandGrain * 4.0) * 0.5;
          float pebble = noise(vWorldPos.xz * 3.2) - 0.5;

          // Analytic finite-difference micro-normal for crisp cliff ledges & desert texture
          float h0 = fbm(vWorldPos.xz * 0.35 + vec2(vWorldPos.y * 0.06));
          float hx = fbm((vWorldPos.xz + vec2(0.4, 0.0)) * 0.35 + vec2(vWorldPos.y * 0.06));
          float hz = fbm((vWorldPos.xz + vec2(0.0, 0.4)) * 0.35 + vec2(vWorldPos.y * 0.06));
          float strataBump = cos(bandCoord * 3.14159) * cliffMask * 0.34;
          vec3 bumpOffset = vec3((h0 - hx) * 1.25, strataBump, (h0 - hz) * 1.25) * (0.28 + cliffMask * 0.72) * detailFade;

          vec3 albedo = mix(satCol, talusCol, talusMask * 0.35);
          albedo = mix(albedo, cliffCol, cliffMask * 0.85);
          // Warm Kodachrome 1957 Monument Valley red-earth balance
          albedo *= vec3(1.12, 0.92, 0.80);
          albedo += (sandGrain * 0.055 + pebble * 0.032 + sandRipple * 0.009) * detailFade;

          // Subtle far-field road darkening underneath 3D road ribbons (prevents far clipping gaps)
          float paved = smoothstep(0.42, 0.82, mask.r);
          float dirt  = smoothstep(0.42, 0.82, mask.g) * (1.0 - paved);
          float farRoadBlend = smoothstep(180.0, 650.0, camDist);
          vec3 asphaltCol = vec3(0.065, 0.064, 0.066);
          vec3 dirtCol = vec3(0.38, 0.145, 0.068);
          albedo = mix(albedo, dirtCol, dirt * (0.28 + 0.35 * farRoadBlend));
          albedo = mix(albedo, asphaltCol, paved * (0.35 + 0.45 * farRoadBlend));

          vec3 microN = normalize(N + bumpOffset);

          // Real-time GPU heightmap ray-march for dramatic Monument Valley mesa self-shadowing (Kodachrome soft shadows!)
          float mesaShadow = 1.0;
          if (uSunDir.y > 0.02) {
            vec2 sunStepUv = vec2(uSunDir.x, -uSunDir.z) / uWorldSize;
            float baseH = vWorldPos.y;
            float maxOcc = 0.0;
            for (int s = 1; s <= 16; s++) {
              float distM = float(s) * float(s) * 18.0;
              vec2 sampleUv = vUv + sunStepUv * distM;
              if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) break;
              float sampleH = texture2D(uHeightTex, sampleUv).r * uMaxRelief;
              float rayH = baseH + uSunDir.y * distM + 6.5;
              if (sampleH > rayH) {
                maxOcc = max(maxOcc, clamp((sampleH - rayH) / 55.0, 0.0, 1.0));
              }
            }
            mesaShadow = 1.0 - maxOcc * 0.44;
          }

          // Direct sun lighting + subtle desert quartz glint (calibrated for linear HDR -> ACES!)
          float NdotL = max(dot(microN, uSunDir), 0.0);
          float sunElev = clamp(uSunDir.y, 0.0, 1.0);
          vec3 direct = uSunColor * NdotL * mesaShadow * (0.55 + 1.95 * smoothstep(0.0, 0.25, sunElev));

          vec3 viewToCam = normalize(cameraPosition - vWorldPos);
          vec3 halfVec = normalize(uSunDir + viewToCam);
          float specPow = mix(22.0, 54.0, paved);
          float specStrength = mix(0.025, 0.12, paved) * smoothstep(0.0, 0.2, sunElev);
          vec3 spec = uSunColor * pow(max(dot(microN, halfVec), 0.0), specPow) * specStrength * mesaShadow;

          // Hemisphere ambient (bright Arizona sky top + warm sunlit sandstone bounce prevents crushed black bands!)
          vec3 hemi = mix(vec3(0.42, 0.17, 0.085) * (0.16 + sunElev * 0.95), uSkyZenith * 0.65 + vec3(0.14, 0.12, 0.10), microN.y * 0.5 + 0.5);
          vec3 color = albedo * (direct + hemi * 0.85 + vec3(0.08, 0.045, 0.028) * sunElev) + spec;

          // Roadster sealed-beam incandescent headlights cone on ground (dusk / night!)
          if (uHeadlights > 0.01) {
            vec3 toFrag = vWorldPos - uCarPos;
            float d = length(toFrag);
            if (d < 130.0 && d > 1.0) {
              vec3 dir = toFrag / d;
              float cone = smoothstep(0.80, 0.96, dot(dir, uCarDir));
              float atten = 1.0 / (1.0 + 0.0028 * d * d);
              color += albedo * vec3(1.0, 0.85, 0.58) * cone * atten * 4.5 * uHeadlights;
            }
          }

          // Mars Attacks UFO glowing green/cyan tractor beam illumination on ground
          if (uBeamIntensity > 0.01) {
            float bd = length(vWorldPos.xz - uBeamPos.xz);
            float spot = exp(-(bd * bd) / (uBeamRadius * uBeamRadius * 0.82));
            float ring = smoothstep(uBeamRadius * 1.08, uBeamRadius * 0.88, bd) * smoothstep(uBeamRadius * 0.62, uBeamRadius * 0.88, bd);
            color += vec3(0.08, 1.35, 0.52) * (spot * 1.45 + ring * 0.95) * uBeamIntensity;
          }

          // Physically inspired aerial perspective distance haze
          float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 1.35));
          fogFactor = clamp(fogFactor, 0.0, 0.94);
          vec3 viewDir = normalize(vWorldPos - cameraPosition);
          float sunScatter = pow(max(dot(viewDir, uSunDir), 0.0), 6.0);
          vec3 fogCol = mix(uSkyHorizon, uSunColor, sunScatter * 0.32);
          color = mix(color, fogCol, fogFactor);

          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geom, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** Smooth raw OSM polylines with 2 passes of Chaikin corner-cutting for sweeping engineered highway curves */
  public smoothPolyline(pts: [number, number][], iterations = 2): [number, number][] {
    let cur = pts;
    for (let it = 0; it < iterations; it++) {
      if (cur.length < 3) break;
      const next: [number, number][] = [cur[0]];
      for (let i = 0; i < cur.length - 1; i++) {
        const [x0, z0] = cur[i];
        const [x1, z1] = cur[i + 1];
        next.push([x0 * 0.75 + x1 * 0.25, z0 * 0.75 + z1 * 0.25]);
        next.push([x0 * 0.25 + x1 * 0.75, z0 * 0.25 + z1 * 0.75]);
      }
      next.push(cur[cur.length - 1]);
      cur = next;
    }
    return cur;
  }

  /** Exact geometric check against ALL smoothed paved (halfWidth 4.9m) & dirt (4.4m) road ribbons */
  public isNearAnyRoad(x: number, z: number, marginM = 2.5): boolean {
    const checkList = (polys: [number, number][][], halfW: number) => {
      const thresh = halfW + marginM;
      const threshSq = thresh * thresh;
      for (const pts of polys) {
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, az] = pts[i];
          const [bx, bz] = pts[i + 1];
          // Quick bounding-box reject
          if (x < Math.min(ax, bx) - thresh || x > Math.max(ax, bx) + thresh ||
              z < Math.min(az, bz) - thresh || z > Math.max(az, bz) + thresh) continue;
          const abx = bx - ax;
          const abz = bz - az;
          const abLenSq = abx * abx + abz * abz;
          const t = abLenSq > 0.001 ? Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / abLenSq)) : 0;
          const cx = ax + abx * t;
          const cz = az + abz * t;
          const dx = x - cx;
          const dz = z - cz;
          if (dx * dx + dz * dz < threshSq) return true;
        }
      }
      return false;
    };
    const paved = this.smoothPavedPolys.length > 0 ? this.smoothPavedPolys : this.roads.paved.map((w) => w.points);
    const dirt = this.smoothDirtPolys.length > 0 ? this.smoothDirtPolys : this.roads.dirt.map((w) => w.points);
    return checkList(paved, 4.9) || checkList(dirt, 4.4);
  }

  /** Build crisp 3D terrain-conforming road ribbon meshes along Chaikin-smoothed OSM paved & dirt ways */
  private buildRoadRibbons(): void {
    // Cache exact Chaikin-smoothed polylines so road ribbons, spawn, signs, poles & wires share identical geometry
    this.smoothPavedPolys = this.roads.paved
      .filter((w) => w.points.length >= 2)
      .map((w) => this.smoothPolyline(w.points, 3));
    this.smoothDirtPolys = this.roads.dirt
      .filter((w) => w.points.length >= 2)
      .map((w) => this.smoothPolyline(w.points, 3));

    const buildLayer = (polys: [number, number][][], halfWidth: number, tex: THREE.CanvasTexture, uvLenM: number, yOffset: number, roughness: number, polyOffset: number) => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let vCursor = 0;

      const maxR = this.meta.perimeterRadiusM + 120;
      for (const smoothPts of polys) {
        if (smoothPts.length < 2) continue;
        const resampled: Array<[number, number, number]> = [];
        let distAcc = 0;
        for (let i = 0; i < smoothPts.length - 1; i++) {
          const [x0, z0] = smoothPts[i];
          const [x1, z1] = smoothPts[i + 1];
          if (Math.hypot(x0, z0) > maxR && Math.hypot(x1, z1) > maxR) continue;
          const segLen = Math.hypot(x1 - x0, z1 - z0);
          if (segLen < 0.4) continue;
          const steps = Math.max(1, Math.ceil(segLen / 9.0));
          for (let s = 0; s < steps; s++) {
            const t = s / steps;
            resampled.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, distAcc + segLen * t]);
          }
          distAcc += segLen;
        }
        const last = smoothPts[smoothPts.length - 1];
        if (Math.hypot(last[0], last[1]) <= maxR) {
          resampled.push([last[0], last[1], distAcc]);
        }
        if (resampled.length < 2) continue;

        // Smooth centerline heights slightly to avoid vertical kinks
        const rawY = resampled.map(([x, z]) => this.getHeight(x, z));
        const smoothY = rawY.map((y, i) => {
          const prev = rawY[Math.max(0, i - 1)];
          const next = rawY[Math.min(rawY.length - 1, i + 1)];
          return prev * 0.25 + y * 0.5 + next * 0.25;
        });

        const baseVertex = vCursor;
        for (let i = 0; i < resampled.length; i++) {
          const [x, z, d] = resampled[i];
          const prev = resampled[Math.max(0, i - 1)];
          const next = resampled[Math.min(resampled.length - 1, i + 1)];
          const tx = next[0] - prev[0];
          const tz = next[1] - prev[1];
          const tLen = Math.hypot(tx, tz) || 1;
          const nx = -tz / tLen;
          const nz = tx / tLen;

          const lx = x - nx * halfWidth;
          const lz = z - nz * halfWidth;
          const rx = x + nx * halfWidth;
          const rz = z + nz * halfWidth;
          const cy = Math.max(this.getHeight(x, z), smoothY[i]) + yOffset + 0.03;
          const ly = Math.max(this.getHeight(lx, lz), smoothY[i] - 0.12) + yOffset;
          const ry = Math.max(this.getHeight(rx, rz), smoothY[i] - 0.12) + yOffset;

          positions.push(lx, ly, lz, x, cy, z, rx, ry, rz);
          const v = d / uvLenM;
          uvs.push(0.0, v, 0.5, v, 1.0, v);
          vCursor += 3;
        }

        for (let i = 0; i < resampled.length - 1; i++) {
          const a = baseVertex + i * 3;
          const b = a + 3;
          // Counter-clockwise upward (+Y) winding
          indices.push(a, a + 1, b, a + 1, b + 1, b);
          indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
        }
      }

      if (indices.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.05,
        roughness,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: polyOffset,
        polygonOffsetUnits: polyOffset,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.roadsGroup.add(mesh);
    };

    // Dirt graded roads first (Valley Drive 17-mile scenic loop)
    buildLayer(this.smoothDirtPolys, 4.4, getDirtRoadTexture(), 14.0, 0.08, 0.96, -1);
    // Paved 1957 SR-47 / US-163 highway (9.8m total incl. sandy shoulders -> 24ft asphalt, exact 40ft / 12.2m stripe repeat!)
    buildLayer(this.smoothPavedPolys, 4.9, getAsphaltRoadTexture(), 12.2, 0.14, 0.86, -2);
  }

  private buildDesertProps(): void {
    // 1. Instanced desert sagebrush / scrub
    const bushCount = 3500;
    const bushGeo = new THREE.DodecahedronGeometry(0.85, 0);
    const bushMat = new THREE.MeshStandardMaterial({
      color: 0x4f5c3a,
      roughness: 0.95,
      metalness: 0.0,
    });
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);

    // 2. Instanced red sandstone boulders (off-road tire hazards!)
    const rockCount = 1800;
    const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x8b4228,
      roughness: 0.92,
      metalness: 0.02,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);

    const dummy = new THREE.Object3D();
    let seed = 1957;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const maxR = this.meta.perimeterRadiusM - 250;

    let placedBushes = 0;
    for (let tries = 0; tries < bushCount * 4 && placedBushes < bushCount; tries++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * maxR;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const surf = this.getSurface(x, z);
      if (surf.type !== 'offroad' || surf.slope > 0.32) continue;
      const y = this.getHeight(x, z);
      dummy.position.set(x, y + 0.3, z);
      const sx = 0.6 + rand() * 1.4;
      const sy = 0.4 + rand() * 0.7;
      dummy.scale.set(sx, sy, sx * (0.8 + rand() * 0.4));
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.updateMatrix();
      bushes.setMatrixAt(placedBushes++, dummy.matrix);
    }
    bushes.count = placedBushes;

    let placedRocks = 0;
    for (let tries = 0; tries < rockCount * 4 && placedRocks < rockCount; tries++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * maxR;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const surf = this.getSurface(x, z);
      if (surf.type !== 'offroad' || surf.slope > 0.55) continue;
      const y = this.getHeight(x, z);
      dummy.position.set(x, y + 0.2, z);
      const s = 0.5 + rand() * 2.2;
      dummy.scale.set(s * (0.8 + rand() * 0.6), s * (0.5 + rand() * 0.5), s);
      dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      dummy.updateMatrix();
      rocks.setMatrixAt(placedRocks++, dummy.matrix);
    }
    rocks.count = placedRocks;

    this.propsGroup.add(bushes, rocks);
  }
}
