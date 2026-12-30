import * as THREE from 'three';

export type WeatherMode = 'clear' | 'heatwave' | 'dust' | 'monsoon';

export class AtmosphereSystem {
  public timeOfDay = 16.5; // 4:30 PM Kodachrome Golden Hour in Monument Valley!
  public timeSpeed = 0.012; // ~2 hours per real minute (subtle daily cycle)
  public weather: WeatherMode = 'clear';

  public sunLight: THREE.DirectionalLight;
  public ambientLight: THREE.HemisphereLight;
  public skyMesh: THREE.Mesh;
  public starPoints: THREE.Points;
  public dustSystem: THREE.Points;
  public tireDustSystem: THREE.Points;
  public exhaustSystem: THREE.Points;

  public sunDir = new THREE.Vector3(0.6, 0.4, 0.6).normalize();
  public sunColor = new THREE.Color();
  public skyHorizon = new THREE.Color();
  public skyZenith = new THREE.Color();
  public fogDensity = 0.000085;
  public heatHazeStrength = 0.0;

  private skyUniforms = {
    uSunDir: { value: new THREE.Vector3() },
    uHorizonColor: { value: new THREE.Color() },
    uZenithColor: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uCloudCover: { value: 0.18 },
    uTime: { value: 0 },
  };

  // Tire dust ring buffer
  private tireDustCount = 260;
  private tireDustPos: Float32Array;
  private tireDustVel: Float32Array;
  private tireDustLife: Float32Array;
  private tireDustCursor = 0;

  // Ambient dust motes
  private dustCount = 600;
  private dustPos: Float32Array;

  // Dual-pipe 1950s V8 exhaust smoke ring buffer
  private exhaustCount = 180;
  private exhaustPos: Float32Array;
  private exhaustVel: Float32Array;
  private exhaustLife: Float32Array;
  private exhaustCursor = 0;

  // Dynamic Sky PMREM reflection environment for chrome roadster & UFO
  private pmremGen: THREE.PMREMGenerator | null = null;
  private envScene: THREE.Scene;
  private envSkyMesh: THREE.Mesh;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private lastEnvUpdate = -999;

  private makeSoftParticleTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.42)');
    grad.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
    // Sun directional light
    this.sunLight = new THREE.DirectionalLight(0xffe0b2, 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 350;
    const d = 55;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.ambientLight = new THREE.HemisphereLight(0x9ec5e8, 0x7c3f24, 0.75);
    scene.add(this.ambientLight);

    // Physically-inspired Rayleigh/Mie Sky Dome
    const skyGeo = new THREE.SphereGeometry(18000, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uSunDir;
        uniform vec3 uHorizonColor;
        uniform vec3 uZenithColor;
        uniform vec3 uSunColor;
        uniform float uCloudCover;
        uniform float uTime;
        varying vec3 vDir;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.05; a *= 0.5; }
          return v;
        }

        void main() {
          vec3 dir = normalize(vDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uZenithColor, pow(h, 0.55));

          // Mie forward scatter & glowing sun disk
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunHalo = pow(sunDot, 12.0) * 0.45 + pow(sunDot, 120.0) * 0.9;
          float sunDisk = smoothstep(0.9992, 0.9997, sunDot);
          float dayVis = smoothstep(-0.08, 0.08, uSunDir.y);
          col += uSunColor * (sunHalo + sunDisk * 3.0) * dayVis;

          // High desert cirrus/cumulus wisps
          if (dir.y > 0.03) {
            vec2 cuv = dir.xz / (dir.y + 0.18) * 1.4 + vec2(uTime * 0.008, uTime * 0.003);
            float cl = smoothstep(1.0 - uCloudCover, 1.0, fbm(cuv));
            vec3 cloudCol = mix(uHorizonColor * 1.05, uSunColor * 1.15, pow(sunDot, 3.0) * 0.6);
            col = mix(col, cloudCol, cl * smoothstep(0.03, 0.28, dir.y) * 0.72);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    // Offscreen mini sky+ground dome for authentic bright silver chrome reflections (neutral desert floor + azure sky!)
    this.envScene = new THREE.Scene();
    this.envSkyMesh = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), skyMat);
    const envDesert = new THREE.Mesh(
      new THREE.CircleGeometry(49, 24),
      new THREE.MeshBasicMaterial({ color: 0x7a6558, side: THREE.DoubleSide })
    );
    envDesert.rotation.x = -Math.PI / 2;
    envDesert.position.y = -0.5;
    this.envScene.add(this.envSkyMesh, envDesert);
    if (renderer) {
      this.pmremGen = new THREE.PMREMGenerator(renderer);
      this.pmremGen.compileEquirectangularShader();
    }

    // Bortle Class 1 Desert Starfield
    const starCount = 2200;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(0.05 + v * 0.95);
      const r = 16500;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xfff5e4,
      size: 28,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.starPoints = new THREE.Points(starGeo, starMat);
    this.starPoints.frustumCulled = false;
    scene.add(this.starPoints);

    // Wind-blown ambient desert particulates
    this.dustPos = new Float32Array(this.dustCount * 3);
    for (let i = 0; i < this.dustCount; i++) {
      this.dustPos[i * 3] = (Math.random() - 0.5) * 90;
      this.dustPos[i * 3 + 1] = Math.random() * 18;
      this.dustPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    const softSprite = this.makeSoftParticleTexture();
    const dustMat = new THREE.PointsMaterial({
      color: 0xd4855a,
      map: softSprite,
      size: 0.75,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.dustSystem = new THREE.Points(dustGeo, dustMat);
    this.dustSystem.frustumCulled = false;
    scene.add(this.dustSystem);

    // Tire rooster-tail red dust plumes
    this.tireDustPos = new Float32Array(this.tireDustCount * 3);
    this.tireDustVel = new Float32Array(this.tireDustCount * 3);
    this.tireDustLife = new Float32Array(this.tireDustCount);
    this.tireDustPos.fill(-9999);
    const tdGeo = new THREE.BufferGeometry();
    tdGeo.setAttribute('position', new THREE.BufferAttribute(this.tireDustPos, 3));
    const tdMat = new THREE.PointsMaterial({
      color: 0xc86b42,
      map: softSprite,
      size: 3.4,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.tireDustSystem = new THREE.Points(tdGeo, tdMat);
    this.tireDustSystem.frustumCulled = false;
    scene.add(this.tireDustSystem);

    // 1950s Dual-Pipe V8 Exhaust Smoke
    this.exhaustPos = new Float32Array(this.exhaustCount * 3);
    this.exhaustVel = new Float32Array(this.exhaustCount * 3);
    this.exhaustLife = new Float32Array(this.exhaustCount);
    this.exhaustPos.fill(-9999);
    const exGeo = new THREE.BufferGeometry();
    exGeo.setAttribute('position', new THREE.BufferAttribute(this.exhaustPos, 3));
    const exMat = new THREE.PointsMaterial({
      color: 0xd8dce4,
      map: softSprite,
      size: 0.92,
      transparent: true,
      opacity: 0.21,
      depthWrite: false,
    });
    this.exhaustSystem = new THREE.Points(exGeo, exMat);
    this.exhaustSystem.frustumCulled = false;
    scene.add(this.exhaustSystem);
  }

  public emitExhaustSmoke(leftPipe: THREE.Vector3, rightPipe: THREE.Vector3, backDir: THREE.Vector3, throttleLoad: number): void {
    const pipes = [leftPipe, rightPipe];
    const puffs = throttleLoad > 0.5 ? 2 : 1;
    for (let p = 0; p < puffs; p++) {
      for (const pipe of pipes) {
        const i = this.exhaustCursor;
        this.exhaustCursor = (this.exhaustCursor + 1) % this.exhaustCount;
        this.exhaustPos[i * 3] = pipe.x + (Math.random() - 0.5) * 0.12;
        this.exhaustPos[i * 3 + 1] = pipe.y + (Math.random() - 0.5) * 0.08;
        this.exhaustPos[i * 3 + 2] = pipe.z + (Math.random() - 0.5) * 0.12;
        const speed = 1.6 + throttleLoad * 3.8;
        this.exhaustVel[i * 3] = backDir.x * speed + (Math.random() - 0.5) * 0.5;
        this.exhaustVel[i * 3 + 1] = 0.55 + Math.random() * 0.55 + throttleLoad * 0.4;
        this.exhaustVel[i * 3 + 2] = backDir.z * speed + (Math.random() - 0.5) * 0.5;
        this.exhaustLife[i] = 0.75 + Math.random() * 0.65;
      }
    }
  }

  public emitTireDust(pos: THREE.Vector3, carVel: THREE.Vector3, intensity: number): void {
    const count = Math.ceil(intensity * 4);
    for (let n = 0; n < count; n++) {
      const i = this.tireDustCursor;
      this.tireDustCursor = (this.tireDustCursor + 1) % this.tireDustCount;
      this.tireDustPos[i * 3] = pos.x + (Math.random() - 0.5) * 1.4;
      this.tireDustPos[i * 3 + 1] = pos.y + 0.25 + Math.random() * 0.3;
      this.tireDustPos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 1.4;
      this.tireDustVel[i * 3] = -carVel.x * 0.15 + (Math.random() - 0.5) * 2.2;
      this.tireDustVel[i * 3 + 1] = 1.2 + Math.random() * 2.0 * intensity;
      this.tireDustVel[i * 3 + 2] = -carVel.z * 0.15 + (Math.random() - 0.5) * 2.2;
      this.tireDustLife[i] = 1.2 + Math.random() * 1.0;
    }
  }

  public update(dt: number, focusPos: THREE.Vector3, elapsed: number, scene?: THREE.Scene): void {
    this.timeOfDay = (this.timeOfDay + dt * this.timeSpeed) % 24;

    // Monument Valley (36.985°N) solar ephemeris
    const hourAngle = ((this.timeOfDay - 12.0) / 12.0) * Math.PI;
    const lat = THREE.MathUtils.degToRad(36.985);
    const decl = THREE.MathUtils.degToRad(12.0); // Late spring/summer high sun
    const sinElev = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
    const elev = Math.asin(THREE.MathUtils.clamp(sinElev, -1, 1));
    const cosAz = (Math.sin(decl) - Math.sin(lat) * sinElev) / (Math.cos(lat) * Math.cos(elev) + 1e-5);
    let az = Math.acos(THREE.MathUtils.clamp(cosAz, -1, 1));
    if (hourAngle > 0) az = Math.PI * 2 - az;

    this.sunDir.set(Math.cos(elev) * Math.sin(az), Math.sin(elev), -Math.cos(elev) * Math.cos(az)).normalize();
    const dayFactor = THREE.MathUtils.smoothstep(this.sunDir.y, -0.1, 0.22);
    const goldenFactor = Math.exp(-Math.pow((this.sunDir.y - 0.08) / 0.16, 2));

    // Sky & Sun palette (linear HDR values tuned for ACES Filmic -> vivid 1957 Kodachrome Arizona sky!)
    const nightZenith = new THREE.Color(0x01030b);
    const dayZenith = new THREE.Color(0x0f499c);
    const nightHorizon = new THREE.Color(0x060a16);
    const dayHorizon = new THREE.Color(0xc99c72);
    const goldenHorizon = new THREE.Color(0xf57e36);

    this.skyZenith.copy(nightZenith).lerp(dayZenith, dayFactor);
    this.skyHorizon.copy(nightHorizon).lerp(dayHorizon, dayFactor).lerp(goldenHorizon, goldenFactor * 0.62);
    this.sunColor.setHex(0xfff6e0).lerp(new THREE.Color(0xff9642), goldenFactor * 0.72);

    // Weather adjustments
    let cloudCover = 0.18;
    let dustOpacity = 0.18;
    let windSpeed = 4.0;

    if (this.weather === 'clear') {
      this.fogDensity = 0.000072;
      cloudCover = 0.15;
    } else if (this.weather === 'heatwave') {
      this.fogDensity = 0.000105;
      cloudCover = 0.05;
      this.skyHorizon.lerp(new THREE.Color(0xf0b57d), 0.35 * dayFactor);
    } else if (this.weather === 'dust') {
      this.fogDensity = 0.00048;
      cloudCover = 0.45;
      dustOpacity = 0.72;
      windSpeed = 24.0;
      this.skyHorizon.lerp(new THREE.Color(0xc96838), 0.75);
      this.skyZenith.lerp(new THREE.Color(0x9a4d2c), 0.65);
    } else if (this.weather === 'monsoon') {
      this.fogDensity = 0.00022;
      cloudCover = 0.78;
      dustOpacity = 0.3;
      windSpeed = 14.0;
      this.skyZenith.lerp(new THREE.Color(0x282d3c), 0.6);
      this.skyHorizon.lerp(new THREE.Color(0x6c5458), 0.55);
    }

    // Heat haze peaks between 11:00 and 16:30 or in heatwave mode
    const middayHeat = Math.max(0, Math.sin(((this.timeOfDay - 8) / 11) * Math.PI)) * dayFactor;
    this.heatHazeStrength =
      this.weather === 'heatwave' ? 0.55 + middayHeat * 0.45 : this.weather === 'clear' ? middayHeat * 0.45 : middayHeat * 0.12;

    // Update Lights (crisp sunny Colorado Plateau contrast)
    this.sunLight.position.copy(focusPos).addScaledVector(this.sunDir, 140);
    this.sunLight.target.position.copy(focusPos);
    this.sunLight.color.copy(this.sunColor);
    this.sunLight.intensity = 0.18 + dayFactor * 3.1;

    this.ambientLight.color.copy(this.skyZenith).lerp(new THREE.Color(0xdbeeff), 0.35);
    this.ambientLight.groundColor.setHex(0x8c3c1e).multiplyScalar(0.28 + dayFactor * 0.95);
    this.ambientLight.intensity = 0.42 + dayFactor * 0.85;

    // Update Sky Dome & Stars
    this.skyMesh.position.copy(focusPos);
    this.starPoints.position.copy(focusPos);
    (this.starPoints.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - dayFactor * 1.8) * (1 - cloudCover * 0.6);

    this.skyUniforms.uSunDir.value.copy(this.sunDir);
    this.skyUniforms.uHorizonColor.value.copy(this.skyHorizon);
    this.skyUniforms.uZenithColor.value.copy(this.skyZenith);
    this.skyUniforms.uSunColor.value.copy(this.sunColor);
    this.skyUniforms.uCloudCover.value = cloudCover;
    this.skyUniforms.uTime.value = elapsed;

    // Refresh PMREM reflection map every ~2.5s so chrome roadster & UFO reflect live sunset/sky!
    if (this.pmremGen && scene && elapsed - this.lastEnvUpdate > 2.5) {
      this.lastEnvUpdate = elapsed;
      const prev = this.envRT;
      this.envRT = this.pmremGen.fromScene(this.envScene, 0.03);
      scene.environment = this.envRT.texture;
      prev?.dispose();
    }

    // Update ambient dust particles wrapped around focusPos
    (this.dustSystem.material as THREE.PointsMaterial).opacity = dustOpacity * (0.3 + dayFactor * 0.7);
    const dAttr = this.dustSystem.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.dustCount; i++) {
      let x = this.dustPos[i * 3] + windSpeed * dt;
      let y = this.dustPos[i * 3 + 1] + Math.sin(elapsed + i) * 0.4 * dt;
      let z = this.dustPos[i * 3 + 2] + windSpeed * 0.35 * dt;
      if (x - focusPos.x > 45) x -= 90;
      if (x - focusPos.x < -45) x += 90;
      if (z - focusPos.z > 45) z -= 90;
      if (z - focusPos.z < -45) z += 90;
      if (y < focusPos.y - 2 || y > focusPos.y + 18) y = focusPos.y + Math.random() * 14;
      this.dustPos[i * 3] = x;
      this.dustPos[i * 3 + 1] = y;
      this.dustPos[i * 3 + 2] = z;
    }
    dAttr.needsUpdate = true;

    // Update tire dust plumes
    const tAttr = this.tireDustSystem.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.tireDustCount; i++) {
      if (this.tireDustLife[i] > 0) {
        this.tireDustLife[i] -= dt;
        this.tireDustPos[i * 3] += (this.tireDustVel[i * 3] + windSpeed * 0.2) * dt;
        this.tireDustPos[i * 3 + 1] += this.tireDustVel[i * 3 + 1] * dt;
        this.tireDustPos[i * 3 + 2] += this.tireDustVel[i * 3 + 2] * dt;
        this.tireDustVel[i * 3 + 1] *= 0.96;
        if (this.tireDustLife[i] <= 0) {
          this.tireDustPos[i * 3 + 1] = -9999;
        }
      }
    }
    tAttr.needsUpdate = true;

    // Update dual-pipe V8 exhaust smoke puffs
    const eAttr = this.exhaustSystem.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.exhaustCount; i++) {
      if (this.exhaustLife[i] > 0) {
        this.exhaustLife[i] -= dt;
        this.exhaustPos[i * 3] += (this.exhaustVel[i * 3] + windSpeed * 0.12) * dt;
        this.exhaustPos[i * 3 + 1] += this.exhaustVel[i * 3 + 1] * dt;
        this.exhaustPos[i * 3 + 2] += this.exhaustVel[i * 3 + 2] * dt;
        this.exhaustVel[i * 3] *= 0.94;
        this.exhaustVel[i * 3 + 2] *= 0.94;
        if (this.exhaustLife[i] <= 0) {
          this.exhaustPos[i * 3 + 1] = -9999;
        }
      }
    }
    eAttr.needsUpdate = true;
  }

  public getFormattedTime(): string {
    const h = Math.floor(this.timeOfDay) % 24;
    const m = Math.floor((this.timeOfDay - Math.floor(this.timeOfDay)) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
