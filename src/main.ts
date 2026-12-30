import * as THREE from 'three';
import { TerrainSystem } from './geo/TerrainSystem';
import { AtmosphereSystem, WeatherMode } from './world/AtmosphereSystem';
import { MilitaryPerimeter } from './world/MilitaryPerimeter';
import { LandmarksAndBuildings } from './world/LandmarksAndBuildings';
import { WildlifeAndFlora } from './world/WildlifeAndFlora';
import { VintageRoadMap } from './ui/VintageRoadMap';
import { DrivingKeys, allowRepeat } from './vehicle/DrivingKeys';
import { type InputState, Roadster } from './vehicle/Roadster';
import { AudioAndRadioSystem } from './audio/AudioAndRadioSystem';
import { UfoEncounter } from './ufo/UfoEncounter';

type CamMode = 'chase' | 'cockpit' | 'hood';

class MonumentValleyApp {
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;

  // Heat-haze post-processing
  private renderTarget!: THREE.WebGLRenderTarget;
  private postScene!: THREE.Scene;
  private postCamera!: THREE.OrthographicCamera;
  private postMat!: THREE.ShaderMaterial;

  private terrain!: TerrainSystem;
  private atmosphere!: AtmosphereSystem;
  private perimeter!: MilitaryPerimeter;
  private buildings!: LandmarksAndBuildings;
  private wildlife!: WildlifeAndFlora;
  private roadMap!: VintageRoadMap;
  private roadster!: Roadster;
  private audio!: AudioAndRadioSystem;
  private ufo!: UfoEncounter;
  private mapOpen = false;
  private exhaustTimer = 0;
  private gpPrevButtons: boolean[] = [];

  private camMode: CamMode = 'chase';
  private camPosSmooth = new THREE.Vector3();
  private camLookSmooth = new THREE.Vector3();
  private clock = new THREE.Clock();
  private elapsed = 0;
  private paused = false;

  private readonly input = new DrivingKeys();

  private alertTimeout: number | null = null;
  private spawnInfo!: { pos: THREE.Vector3; yaw: number };

  // DOM refs
  private $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

  public async init(): Promise<void> {
    const ultraMode = new URLSearchParams(window.location.search).has('ultra');
    const container = this.$('canvas-container');
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: ultraMode });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, ultraMode ? 2.0 : 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 26000);

    this.setupHeatHazePost();

    // Load real Monument Valley geospatial data
    this.terrain = new TerrainSystem();
    await this.terrain.load((msg, pct) => {
      this.$('loading-status').textContent = msg;
      this.$('loading-fill').style.width = `${pct}%`;
    }, ultraMode);
    this.scene.add(this.terrain.mesh);
    this.scene.add(this.terrain.roadsGroup);
    this.scene.add(this.terrain.propsGroup);

    this.$('loading-status').textContent = 'Building 1957 Roadster, Military Perimeter & Mars Attacks UFO...';
    this.$('loading-fill').style.width = '92%';

    this.atmosphere = new AtmosphereSystem(this.scene, this.renderer);
    this.perimeter = new MilitaryPerimeter(this.terrain);
    this.scene.add(this.perimeter.group);

    this.buildings = new LandmarksAndBuildings(this.terrain);
    this.scene.add(this.buildings.group);

    this.wildlife = new WildlifeAndFlora(this.terrain);
    this.scene.add(this.wildlife.group);

    this.roadMap = new VintageRoadMap(
      this.$<HTMLCanvasElement>('vintage-map-canvas'),
      this.terrain,
      this.buildings.features
    );

    this.audio = new AudioAndRadioSystem();

    this.roadster = new Roadster({
      onTireBlowout: (wheelName) => {
        this.audio.playTireBlowout();
        const spareMsg =
          this.roadster.sparesRemaining > 0
            ? 'PULL OVER & PRESS [F] TO SWAP YOUR 1 SPARE TIRE!'
            : 'NO SPARES LEFT — YOU ARE CRIPPLED!';
        this.showBanner(`TIRE BLOWOUT (${wheelName})! ${spareMsg}`, '', 5500);
      },
      onSpareComplete: () => {
        this.showBanner('SPARE TIRE MOUNTED — 0 SPARES REMAINING. STAY ON THE ROAD!', '', 4000);
      },
      onPerimeterHit: () => {
        this.showBanner('U.S. MILITARY PERIMETER — RESTRICTED ZONE! TURN BACK IMMEDIATELY!', '', 4000);
      },
      onEmpCutout: () => {
        this.audio.playEmpCutout();
        this.showBanner('WARNING: TRACTOR BEAM EMP — ELECTRICS & ENGINE DEAD!', 'emp', 4500);
      },
      onEmpRecover: () => {
        this.showBanner('ELECTRICS RESTORED — FLOOR IT!', 'ufo', 2800);
      },
      onGearShift: (upshift) => {
        this.audio.playGearShift(upshift);
      },
      onInterruptedRepair: () => {
        this.showBanner('CAUGHT MID-REPAIR! DRIVER, JACK, WRENCH & TIRES LIFTED IN THE BEAM!', 'emp', 5500);
      },
    });
    this.scene.add(this.roadster.group);

    this.spawnInfo = this.terrain.getScenicSpawn();
    this.roadster.spawnAt(this.spawnInfo.pos, this.spawnInfo.yaw);
    const spawnFwd = this.roadster.getForwardVector();
    this.camPosSmooth.copy(this.spawnInfo.pos).addScaledVector(spawnFwd, -8.8).add(new THREE.Vector3(0, 3.0, 0));
    this.camLookSmooth.copy(this.spawnInfo.pos).addScaledVector(spawnFwd, 12).add(new THREE.Vector3(0, 0.55, 0));

    this.ufo = new UfoEncounter(this.scene, () => {
      this.paused = true;
      this.$('end-title').textContent = 'ABDUCTED!';
      this.$('end-desc').textContent =
        'The Martian saucer lifted your 1957 roadster into the Monument Valley sky. Use mesas and speed to evade the tractor beam next time!';
      this.$('end-modal').classList.remove('hidden');
    });

    this.bindUI();
    this.bindInputs();

    this.$('loading-fill').style.width = '100%';
    // Also show gas station & landmark labels cleanly right at start
    this.$('loading-status').textContent = 'Monument Valley Ready — 24×24 km USGS Terrain Loaded!';
    this.$('btn-start-drive').classList.remove('hidden');

    const enterWorld = () => {
      this.audio.unlock();
      this.$('loading-screen').classList.add('hidden');
      this.$('top-hud').classList.remove('hidden');
      this.$('dash-hud').classList.remove('hidden');
      this.showBanner('WELCOME TO MONUMENT VALLEY (1957) — PRESS [M] FOR ROAD MAP, [?] FOR CONTROLS', '', 4800);
    };
    this.$('btn-start-drive').addEventListener('click', enterWorld);

    this.clock.start();
    this.animate();
  }

  private setupHeatHazePost(): void {
    const w = Math.floor(window.innerWidth * this.renderer.getPixelRatio());
    const h = Math.floor(window.innerHeight * this.renderer.getPixelRatio());
    // Linear HDR HalfFloat WebGL2 4x MSAA render target -> proper ACES Filmic tone mapping + sRGB encode!
    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        uTime: { value: 0 },
        uHaze: { value: 0 },
        uEmpGlitch: { value: 0 },
        uExposure: { value: 1.05 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uHaze;
        uniform float uEmpGlitch;
        uniform float uExposure;
        varying vec2 vUv;

        // Narkowicz ACES Filmic tone mapping curve (classic 1957 Kodachrome film shoulder!)
        vec3 acesFilm(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }

        void main() {
          vec2 uv = vUv;
          // Desert heat-haze mirage shimmer concentrated near lower/horizon band
          float band = smoothstep(0.15, 0.48, uv.y) * smoothstep(0.75, 0.45, uv.y);
          float waveX = sin(uv.y * 95.0 - uTime * 5.2 + uv.x * 18.0) * 0.0022 * uHaze * band;
          float waveY = cos(uv.x * 65.0 + uTime * 4.1) * 0.0014 * uHaze * band;
          uv += vec2(waveX, waveY);

          vec3 col;
          if (uEmpGlitch > 0.01) {
            float shift = uEmpGlitch * 0.006 * sin(uTime * 35.0 + uv.y * 40.0);
            float r = texture2D(tDiffuse, uv + vec2(shift, 0.0)).r;
            float g = texture2D(tDiffuse, uv).g;
            float b = texture2D(tDiffuse, uv - vec2(shift, 0.0)).b;
            col = vec3(r, g, b) + vec3(0.04, 0.22, 0.12) * uEmpGlitch * 0.35;
          } else {
            col = texture2D(tDiffuse, uv).rgb;
          }

          // Subtle warm Kodachrome 35mm vignette + ACES Filmic + linear->sRGB output!
          col = acesFilm(col * uExposure);
          float vig = 1.0 - smoothstep(0.62, 1.35, length((vUv - 0.5) * 1.45));
          col *= mix(0.86, 1.0, vig);
          col = pow(col, vec3(1.0 / 2.2));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat);
    this.postScene.add(quad);
  }

  private bindUI(): void {
    const timeSlider = this.$<HTMLInputElement>('time-slider');
    timeSlider.addEventListener('input', () => {
      this.atmosphere.timeOfDay = parseFloat(timeSlider.value);
    });

    const weatherSel = this.$<HTMLSelectElement>('weather-select');
    weatherSel.addEventListener('change', () => {
      this.atmosphere.weather = weatherSel.value as WeatherMode;
    });

    this.$('btn-cam').addEventListener('click', () => this.cycleCamera());
    this.$('btn-map').addEventListener('click', () => this.toggleMap());
    this.$('btn-map-close').addEventListener('click', () => this.toggleMap(false));
    this.$('btn-ufo').addEventListener('click', () => {
      this.audio.unlock();
      this.ufo.triggerNow(this.roadster.position);
      this.showBanner('UNIDENTIFIED FLYING OBJECT INBOUND — EVADE THE BEAM!', 'ufo', 4500);
    });

    this.$('btn-help').addEventListener('click', () => this.$('help-modal').classList.remove('hidden'));
    this.$('btn-help-close').addEventListener('click', () => {
      this.audio.unlock();
      this.$('help-modal').classList.add('hidden');
    });

    this.$('btn-spare').addEventListener('click', () => {
      this.audio.unlock();
      this.roadster.startSpareSwap();
    });

    const radioSlider = this.$<HTMLInputElement>('radio-slider');
    radioSlider.addEventListener('input', () => {
      this.audio.unlock();
      this.audio.frequency = parseInt(radioSlider.value, 10);
      this.audio.triggerTuningStatic();
    });

    document.querySelectorAll<HTMLButtonElement>('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const freq = parseInt(btn.dataset.freq || '600', 10);
        this.audio.frequency = freq;
        radioSlider.value = String(freq);
        this.audio.triggerTuningStatic();
      });
    });

    const radioPwr = this.$('btn-radio-power');
    radioPwr.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.radioPower = !this.audio.radioPower;
      radioPwr.classList.toggle('on', this.audio.radioPower);
    });

    this.$('btn-respawn').addEventListener('click', () => {
      this.paused = false;
      this.$('end-modal').classList.add('hidden');
      this.roadster.spawnAt(this.spawnInfo.pos, this.spawnInfo.yaw);
      this.ufo.reset();
    });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      const pr = this.renderer.getPixelRatio();
      this.renderTarget.setSize(Math.floor(window.innerWidth * pr), Math.floor(window.innerHeight * pr));
    });
  }

  private bindInputs(): void {
    const onKey = (e: KeyboardEvent, down: boolean) => {
      if (down && (e.ctrlKey || e.metaKey || e.altKey)) return;
      // Keep native arrow and Space behaviour on sliders and buttons.
      if (down && e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.matches('input:not([type=range]), textarea, select') ||
           (e.code.startsWith('Arrow') && e.target.matches('input[type=range]')) ||
           (e.code === 'Space' && e.target.matches('button')))) return;
      if (down && !e.repeat) this.audio.unlock();
      if (this.input.update(e.code, down, e.repeat)) {
        e.preventDefault();
        return;
      }
      if (!down || (e.repeat && !allowRepeat(e.code))) return;
      if (e.code === 'KeyC') this.cycleCamera();
      if (e.code === 'KeyM') this.toggleMap();
      if (e.code === 'KeyL') this.roadster.headlightsOn = !this.roadster.headlightsOn;
      if (e.code === 'KeyF') this.roadster.startSpareSwap();
      if (e.code === 'KeyU') {
        this.ufo.triggerNow(this.roadster.position);
        this.showBanner('UNIDENTIFIED FLYING OBJECT INBOUND — EVADE THE BEAM!', 'ufo', 4500);
      }
      if (e.code === 'KeyH') {
        this.roadster.spawnAt(this.spawnInfo.pos, this.spawnInfo.yaw);
        this.showBanner('ROADSTER RETURNED TO US-163', '', 2500);
      }
      if (e.code === 'KeyR') {
        this.audio.frequency = Math.max(540, this.audio.frequency - 15);
        this.$<HTMLInputElement>('radio-slider').value = String(this.audio.frequency);
        this.audio.triggerTuningStatic();
      }
      if (e.code === 'KeyT') {
        this.audio.frequency = Math.min(1350, this.audio.frequency + 15);
        this.$<HTMLInputElement>('radio-slider').value = String(this.audio.frequency);
        this.audio.triggerTuningStatic();
      }
      if (e.key === '?' || e.code === 'Slash') {
        this.$('help-modal').classList.toggle('hidden');
      }
    };
    window.addEventListener('keydown', (e) => onKey(e, true));
    window.addEventListener('keyup', (e) => onKey(e, false));
    window.addEventListener('blur', () => this.input.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.input.clear();
    });
  }

  private toggleMap(force?: boolean): void {
    this.mapOpen = force !== undefined ? force : !this.mapOpen;
    this.$('map-modal').classList.toggle('hidden', !this.mapOpen);
  }

  private cycleCamera(): void {
    const order: CamMode[] = ['chase', 'cockpit', 'hood'];
    this.camMode = order[(order.indexOf(this.camMode) + 1) % order.length];
    const labels: Record<CamMode, string> = { chase: 'Cam: Chase', cockpit: 'Cam: Cockpit', hood: 'Cam: Hood' };
    this.$('btn-cam').textContent = labels[this.camMode];
    this.roadster.setCockpitView(this.camMode === 'cockpit');
  }

  private showBanner(text: string, cls: string, durationMs: number): void {
    const el = this.$('alert-banner');
    el.textContent = text;
    el.className = cls;
    if (this.alertTimeout) window.clearTimeout(this.alertTimeout);
    this.alertTimeout = window.setTimeout(() => el.classList.add('hidden'), durationMs);
  }

  private updateCamera(dt: number, ufoProximity = 0): void {
    const fwd = this.roadster.getForwardVector();
    if (this.camMode === 'chase') {
      // Lower resting look target so full ARIZONA 57 plate & Dagmar bumper sit clearly above the triple-pod gauges;
      // during UFO pursuit pull far back & pitch up so the FULL chrome saucer + 3 stabilizer fins + beam stay in frame!
      const ufoZoom = THREE.MathUtils.smoothstep(ufoProximity, 0.35, 0.85);
      const backDist = 8.8 + ufoZoom * 18.5;
      const upOffset = 3.0 + ufoZoom * 1.4;
      const lookUp = 0.55 + ufoZoom * 10.5;

      const desiredPos = this.roadster.position
        .clone()
        .addScaledVector(fwd, -backDist)
        .add(new THREE.Vector3(0, upOffset, 0));
      const terrainY = this.terrain.getHeight(desiredPos.x, desiredPos.z);
      desiredPos.y = Math.max(desiredPos.y, terrainY + 1.4);

      this.camPosSmooth.lerp(desiredPos, 1 - Math.exp(-dt * 5.5));
      const lookTarget = this.roadster.position.clone().addScaledVector(fwd, 12).add(new THREE.Vector3(0, lookUp, 0));
      this.camLookSmooth.lerp(lookTarget, 1 - Math.exp(-dt * 7.5));
      this.camera.position.copy(this.camPosSmooth);
      this.camera.lookAt(this.camLookSmooth);
    } else if (this.camMode === 'cockpit') {
      const localEye = new THREE.Vector3(0.38, 1.46, -0.22).applyEuler(this.roadster.group.rotation);
      const localLook = new THREE.Vector3(0.38, 1.24, 18.0).applyEuler(this.roadster.group.rotation);
      this.camera.position.copy(this.roadster.position).add(localEye);
      this.camera.lookAt(this.roadster.position.clone().add(localLook));
    } else {
      const localEye = new THREE.Vector3(0, 1.35, 1.45).applyEuler(this.roadster.group.rotation);
      const localLook = new THREE.Vector3(0, 1.25, 22.0).applyEuler(this.roadster.group.rotation);
      this.camera.position.copy(this.roadster.position).add(localEye);
      this.camera.lookAt(this.roadster.position.clone().add(localLook));
    }
  }

  private updateHud(ufoStatus: ReturnType<UfoEncounter['update']>): void {
    // Compass heading
    const deg = ((Math.round(((-this.roadster.yaw * 180) / Math.PI + 180) % 360) + 360) % 360);
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const cardinal = dirs[Math.round(deg / 45) % 8];
    this.$('compass-heading').textContent = `${cardinal} ${String(deg).padStart(3, '0')}°`;

    // Nearest Monument Valley landmark
    let nearest = this.terrain.meta.landmarks[0];
    let minD = Infinity;
    for (const lm of this.terrain.meta.landmarks) {
      const d = Math.hypot(lm.x - this.roadster.position.x, lm.z - this.roadster.position.z);
      if (d < minD) {
        minD = d;
        nearest = lm;
      }
    }
    const miles = (minD / 1609.34).toFixed(1);
    this.$('nearest-landmark').textContent = `${nearest.name} (${miles} mi)`;

    // Surface badge
    const sb = this.$('surface-badge');
    const st = this.roadster.currentSurface.type;
    sb.className = `surface ${st}`;
    sb.textContent = st === 'paved' ? 'UT-47 / US-163' : st === 'dirt' ? 'VALLEY DRIVE' : 'OFF-ROAD HAZARD';

    // Time display
    this.$('time-display').textContent = this.atmosphere.getFormattedTime();
    const slider = this.$<HTMLInputElement>('time-slider');
    if (document.activeElement !== slider) {
      slider.value = this.atmosphere.timeOfDay.toFixed(2);
    }

    // Authentic 1957 Analog Chrome Speedometer, Tachometer & Voltmeter SVG Needles
    const mph = this.roadster.getSpeedMph();
    this.$('speed-val').textContent = String(Math.round(mph)).padStart(3, '0');
    this.$('gear-val').textContent = this.roadster.gearDisplay;
    const speedAngle = -125 + Math.min(1, mph / 120) * 250;
    document.getElementById('speedo-needle-svg')?.setAttribute('transform', `rotate(${speedAngle.toFixed(1)} 70 70)`);

    const tachAngle = -125 + Math.min(1, this.roadster.rpm / 6000) * 250;
    document.getElementById('tach-needle-svg')?.setAttribute('transform', `rotate(${tachAngle.toFixed(1)} 50 50)`);

    const voltAngle = -68 + Math.min(1, this.roadster.voltage / 16) * 136;
    document.getElementById('volt-needle-svg')?.setAttribute('transform', `rotate(${voltAngle.toFixed(1)} 50 50)`);
    this.$('volt-val').textContent = `${this.roadster.voltage.toFixed(1)}V`;
    this.$('elec-status').textContent = this.roadster.electricsAlive ? 'GEN OK' : 'EMP DEAD!';
    this.$('elec-status').style.color = this.roadster.electricsAlive ? '#6ef0d7' : '#ff5c5c';
    document.getElementById('gen-lamp')?.classList.toggle('lit', !this.roadster.electricsAlive);

    // Dim dashboard when EMP hits
    document.querySelectorAll('.dash-panel').forEach((el) => {
      el.classList.toggle('emp-dead', !this.roadster.electricsAlive);
    });

    // Tires, Flat Warning Lamp & Spare
    const ids = ['tire-fl', 'tire-fr', 'tire-rl', 'tire-rr'];
    ids.forEach((id, i) => {
      const pct = Math.round(this.roadster.tires[i] * 100);
      const fill = this.$(id).querySelector('.tfill') as HTMLElement;
      fill.style.width = `${pct}%`;
      fill.style.background = pct <= 0 ? '#ff3b30' : pct < 40 ? '#f4c06d' : '#46e0c2';
    });
    this.$('flat-lamp').classList.toggle('lit', this.roadster.hasBlownTire());
    this.$('spare-status').textContent =
      this.roadster.sparesRemaining > 0 ? 'TRUNK SPARE: 1' : 'TRUNK SPARE: 0';
    this.$('btn-spare').classList.toggle('hidden', !this.roadster.canSwapSpare());

    // Repair progress bar
    this.$('repair-overlay').classList.toggle('hidden', !this.roadster.isRepairing);
    if (this.roadster.isRepairing) {
      this.$('repair-fill').style.width = `${Math.round(this.roadster.repairProgress * 100)}%`;
    }

    // Authentic 1957 Delco AM Radio HUD (needle position, magic eye, active preset)
    this.$('radio-freq').textContent = `${this.audio.frequency} AM`;
    this.$('radio-station').textContent = this.audio.currentStationName;
    const dialPct = THREE.MathUtils.clamp(((this.audio.frequency - 540) / (1350 - 540)) * 100, 1, 99);
    this.$('radio-needle-bar').style.left = `${dialPct.toFixed(1)}%`;
    this.$('radio-magic-eye').classList.toggle('locked', this.audio.signalQuality > 0.45);
    document.querySelectorAll<HTMLButtonElement>('.preset-btn').forEach((btn) => {
      const f = parseInt(btn.dataset.freq || '0', 10);
      btn.classList.toggle('active', Math.abs(this.audio.frequency - f) <= 12);
    });
    this.$('radio-sig-fill').style.width = `${Math.round(this.audio.signalQuality * 100)}%`;
    this.$('radio-sig-fill').style.background = ufoStatus.proximity > 0.35 ? '#ff5c5c' : '#6ef0d7';
  }

  private pollGamepad(): InputState {
    const merged = this.input.snapshot();
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads.find((p) => p && p.connected);
    if (!gp) return merged;

    const ax = gp.axes[0] || 0;
    if (Math.abs(ax) > 0.12) merged.analogSteer = -THREE.MathUtils.clamp(ax, -1, 1);
    const rt = gp.buttons[7]?.value ?? 0;
    const lt = gp.buttons[6]?.value ?? 0;
    if (rt > 0.15) merged.forward = true;
    if (lt > 0.15) merged.backward = true;
    if (gp.buttons[0]?.pressed) merged.handbrake = true;

    const justPressed = (idx: number) => {
      const down = !!gp.buttons[idx]?.pressed;
      const was = !!this.gpPrevButtons[idx];
      this.gpPrevButtons[idx] = down;
      return down && !was;
    };

    if (justPressed(1)) this.toggleMap();
    if (justPressed(2)) this.roadster.startSpareSwap();
    if (justPressed(3)) this.cycleCamera();
    if (justPressed(4)) {
      this.audio.frequency = Math.max(540, this.audio.frequency - 20);
      this.$<HTMLInputElement>('radio-slider').value = String(this.audio.frequency);
      this.audio.triggerTuningStatic();
    }
    if (justPressed(5)) {
      this.audio.frequency = Math.min(1350, this.audio.frequency + 20);
      this.$<HTMLInputElement>('radio-slider').value = String(this.audio.frequency);
      this.audio.triggerTuningStatic();
    }
    if (justPressed(9)) {
      this.ufo.triggerNow(this.roadster.position);
      this.showBanner('UNIDENTIFIED FLYING OBJECT INBOUND — EVADE THE BEAM!', 'ufo', 4500);
    }
    return merged;
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    if (!this.paused) {
      const activeInput = this.pollGamepad();
      this.roadster.update(dt, activeInput, this.terrain);
      const ufoStatus = this.ufo.update(dt, this.elapsed, this.roadster, this.terrain);
      this.atmosphere.update(dt, this.roadster.position, this.elapsed, this.scene);
      this.perimeter.update(this.elapsed, this.atmosphere.sunDir.y, dt);
      this.wildlife.update(dt, this.elapsed, this.roadster.position, this.terrain);

      // Emit realistic 1950s V8 dual-pipe exhaust smoke while engine is running!
      if (this.roadster.electricsAlive) {
        this.exhaustTimer -= dt;
        if (this.exhaustTimer <= 0) {
          this.exhaustTimer = this.roadster.throttleLoad > 0.5 ? 0.045 : 0.11;
          const backDir = this.roadster.getForwardVector().negate();
          const leftPipe = new THREE.Vector3(-0.55, 0.34, -2.46).applyEuler(this.roadster.group.rotation).add(this.roadster.position);
          const rightPipe = new THREE.Vector3(0.55, 0.34, -2.46).applyEuler(this.roadster.group.rotation).add(this.roadster.position);
          this.atmosphere.emitExhaustSmoke(leftPipe, rightPipe, backDir, this.roadster.throttleLoad);
        }
      }

      if (this.mapOpen) {
        this.roadMap.drawLive(
          this.roadster.position,
          this.roadster.yaw,
          ufoStatus.state === 'approaching' || ufoStatus.state === 'pursuing',
          this.ufo.position,
          this.elapsed
        );
      }

      // Update James Dean driver & Starlet passenger gaze, glances, tire-change & UFO floating props!
      let nearestLmPos: THREE.Vector3 | null = null;
      let bestLmDist = Infinity;
      for (const lm of this.terrain.meta.landmarks) {
        const d = Math.hypot(lm.x - this.roadster.position.x, lm.z - this.roadster.position.z);
        if (d < bestLmDist) {
          bestLmDist = d;
          nearestLmPos = new THREE.Vector3(lm.x, this.terrain.getHeight(lm.x, lm.z) + 180, lm.z);
        }
      }
      this.roadster.setCockpitView(this.camMode === 'cockpit');
      this.roadster.updateOccupants({
        elapsed: this.elapsed,
        dt,
        nearestLandmarkPos: nearestLmPos,
        ufoActive: ufoStatus.state === 'approaching' || ufoStatus.state === 'pursuing',
        ufoWorldPos: this.ufo.position,
      });

      // Emit red dust plumes behind rear tires on dirt / off-road
      if (this.roadster.currentSurface.type !== 'paved' && this.roadster.getSpeedMph() > 6 && this.roadster.liftAltitude < 0.3) {
        const fwd = this.roadster.getForwardVector();
        const rearPos = this.roadster.position.clone().addScaledVector(fwd, -1.7);
        this.atmosphere.emitTireDust(rearPos, fwd.clone().multiplyScalar(this.roadster.speedMps), Math.min(1, this.roadster.getSpeedMph() / 35 + this.roadster.slipAmount));
      }

      // Sync terrain shader uniforms
      const u = this.terrain.uniforms;
      u.uSunDir.value.copy(this.atmosphere.sunDir);
      u.uSunColor.value.copy(this.atmosphere.sunColor);
      u.uSkyHorizon.value.copy(this.atmosphere.skyHorizon);
      u.uSkyZenith.value.copy(this.atmosphere.skyZenith);
      u.uFogDensity.value = this.atmosphere.fogDensity;
      u.uCarPos.value.copy(this.roadster.position).add(new THREE.Vector3(0, 0.9, 0));
      u.uCarDir.value.copy(this.roadster.getForwardVector());
      // Auto-dim sealed-beam headlight ground spill in broad daylight so asphalt & stripes shine cleanly!
      const nightHeadlightGain = THREE.MathUtils.clamp(1.0 - (this.atmosphere.sunDir.y - 0.04) * 4.2, 0.0, 1.0);
      u.uHeadlights.value = this.roadster.electricsAlive && this.roadster.headlightsOn ? nightHeadlightGain : 0.0;
      u.uBeamPos.value.copy(ufoStatus.beamWorldPos);
      u.uBeamRadius.value = ufoStatus.beamRadius;
      u.uBeamIntensity.value = ufoStatus.beamIntensity;
      u.uTime.value = this.elapsed;

      // Audio, V8 Engine, Gear Shifts, Tire/Surface Noise, AM Radio & Deep Throbbing UFO Beam
      this.audio.update({
        dt,
        elapsed: this.elapsed,
        rpm: this.roadster.rpm,
        throttleLoad: this.roadster.throttleLoad,
        speedMps: this.roadster.speedMps,
        surface: this.roadster.currentSurface.type,
        lateralSqueal: this.roadster.lateralSqueal,
        electricsAlive: this.roadster.electricsAlive,
        isRepairing: this.roadster.isRepairing,
        carPos: this.roadster.position,
        terrain: this.terrain,
        ufoProximity: ufoStatus.proximity,
        inBeam: ufoStatus.inBeam,
        beamCaptureRatio: ufoStatus.captureRatio,
      });

      // Post-processing uniforms
      this.postMat.uniforms.uTime.value = this.elapsed;
      this.postMat.uniforms.uHaze.value = this.atmosphere.heatHazeStrength;
      this.postMat.uniforms.uEmpGlitch.value = ufoStatus.inBeam ? 0.5 + ufoStatus.captureRatio * 0.5 : 0.0;

      this.updateCamera(dt, ufoStatus.proximity);
      this.updateHud(ufoStatus);
    }

    // Render scene -> Heat Haze Post Pass -> Screen
    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  };
}

new MonumentValleyApp().init().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading-status');
  if (el) el.textContent = `Error: ${err.message}`;
});
