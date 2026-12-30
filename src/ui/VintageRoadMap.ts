import * as THREE from 'three';
import { TerrainSystem } from '../geo/TerrainSystem';
import { MapFeature } from '../world/LandmarksAndBuildings';

export class VintageRoadMap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private baseMapCanvas: HTMLCanvasElement;
  private worldSize = 24000;
  private halfSize = 12000;

  constructor(canvas: HTMLCanvasElement, terrain: TerrainSystem, features: MapFeature[]) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.worldSize = terrain.meta.worldSizeM;
    this.halfSize = this.worldSize / 2;

    this.baseMapCanvas = document.createElement('canvas');
    this.baseMapCanvas.width = canvas.width;
    this.baseMapCanvas.height = canvas.height;
    this.renderStaticPeriodMap(terrain, features);
  }

  private worldToMap(x: number, z: number): [number, number] {
    const w = this.baseMapCanvas.width;
    const h = this.baseMapCanvas.height;
    const u = (x + this.halfSize) / this.worldSize;
    const v = (z + this.halfSize) / this.worldSize;
    return [u * w, v * h];
  }

  private renderStaticPeriodMap(terrain: TerrainSystem, features: MapFeature[]): void {
    const ctx = this.baseMapCanvas.getContext('2d')!;
    const W = this.baseMapCanvas.width;
    const H = this.baseMapCanvas.height;

    // 1. Aged 1957 AAA / Texaco Parchment Paper Background
    ctx.fillStyle = '#efe2c4';
    ctx.fillRect(0, 0, W, H);

    // 2. Real Topographic Relief Shading & Contour Bands from USGS DEM!
    const imgData = ctx.getImageData(0, 0, W, H);
    const px = imgData.data;
    const relief = Math.max(1, terrain.meta.maxElevationM - terrain.meta.minElevationM);
    for (let py = 0; py < H; py++) {
      for (let pxx = 0; pxx < W; pxx++) {
        const wx = (pxx / W) * this.worldSize - this.halfSize;
        const wz = (py / H) * this.worldSize - this.halfSize;
        const hVal = terrain.getHeight(wx, wz);
        const normH = hVal / relief;
        // Subtle 1950s sepia contour lines every ~45m
        const contour = Math.abs((hVal % 45) - 22.5) < 1.3 ? 0.86 : 1.0;
        const mesaTint = normH > 0.35 ? (normH - 0.35) * 0.65 : 0;

        const r = Math.min(255, Math.round((238 - mesaTint * 62) * contour));
        const g = Math.min(255, Math.round((224 - mesaTint * 95) * contour));
        const b = Math.min(255, Math.round((192 - mesaTint * 105) * contour));
        const idx = (py * W + pxx) * 4;
        px[idx] = r;
        px[idx + 1] = g;
        px[idx + 2] = b;
        px[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);

    // 3. Utah / Arizona State Line (37.000°N)
    const stateLineZ = -(37.0 - terrain.meta.centerLat) * 111320;
    const [, slY] = this.worldToMap(0, stateLineZ);
    ctx.save();
    ctx.strokeStyle = 'rgba(110, 72, 46, 0.55)';
    ctx.setLineDash([10, 5, 2, 5]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, slY);
    ctx.lineTo(W, slY);
    ctx.stroke();
    ctx.fillStyle = '#6c4932';
    ctx.font = 'bold 10px Georgia, serif';
    ctx.fillText('UTAH', W - 78, slY - 6);
    ctx.fillText('ARIZONA', W - 88, slY + 13);
    ctx.restore();

    // 4. Military Restricted Perimeter Fence Ring
    const [cx, cy] = this.worldToMap(0, 0);
    const prPx = (terrain.meta.perimeterRadiusM / this.worldSize) * W;
    ctx.save();
    ctx.strokeStyle = '#9c221b';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, prPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#9c221b';
    ctx.font = 'bold 9px monospace';
    ctx.fillText('RESTRICTED U.S. MILITARY PERIMETER — NO EXIT', cx - 125, cy - prPx - 6);
    ctx.restore();

    // 5. Real OpenStreetMap Dirt Roads (Valley Drive 17-mile Scenic Loop)
    ctx.save();
    ctx.strokeStyle = '#8b5c34';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    for (const way of terrain.roads.dirt) {
      if (way.points.length < 2) continue;
      ctx.beginPath();
      way.points.forEach(([wx, wz], i) => {
        const [mx, my] = this.worldToMap(wx, wz);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.stroke();
    }
    ctx.restore();

    // 6. Real OpenStreetMap Paved Highways (Double-cased 1957 AAA / Rand McNally style!)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Dark ink casing
    ctx.strokeStyle = '#6e160d';
    ctx.lineWidth = 4.8;
    for (const way of terrain.roads.paved) {
      if (way.points.length < 2) continue;
      ctx.beginPath();
      way.points.forEach(([wx, wz], i) => {
        const [mx, my] = this.worldToMap(wx, wz);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.stroke();
    }
    // Red highway fill
    ctx.strokeStyle = '#d13020';
    ctx.lineWidth = 2.8;
    for (const way of terrain.roads.paved) {
      if (way.points.length < 2) continue;
      ctx.beginPath();
      way.points.forEach(([wx, wz], i) => {
        const [mx, my] = this.worldToMap(wx, wz);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.stroke();
    }
    ctx.restore();

    // Authentic tiny route shields on main highway
    const drawShield = (mx: number, my: number, txt: string) => {
      ctx.save();
      ctx.fillStyle = '#faf2dc';
      ctx.strokeStyle = '#1d1d1d';
      ctx.lineWidth = 1.4;
      ctx.fillRect(mx - 12, my - 7, 24, 14);
      ctx.strokeRect(mx - 12, my - 7, 24, 14);
      ctx.fillStyle = '#1d1d1d';
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(txt, mx, my + 3);
      ctx.restore();
    };
    const [s1x, s1y] = this.worldToMap(-4800, -1900);
    const [s2x, s2y] = this.worldToMap(1200, -5600);
    drawShield(s1x, s1y, 'AZ 163');
    drawShield(s2x, s2y, 'UT 47');

    // 7 & 8. Natural Landmarks + Man-Made 1950s Buildings with collision-free label placement!
    const placedBoxes: Array<{ x: number; y: number; w: number; h: number }> = [
      { x: 10, y: 10, w: 235, h: 65 }, // Title cartouche
      { x: W - 75, y: 10, w: 68, h: 68 }, // Compass rose
    ];

    const drawSmartLabel = (mx: number, my: number, text: string, color: string, font: string) => {
      ctx.font = font;
      const w = ctx.measureText(text).width + 4;
      const h = 11;
      const offsets: [number, number][] = [
        [7, 3],
        [-w - 6, 3],
        [-w / 2, -8],
        [-w / 2, 14],
        [7, -9],
        [7, 15],
        [-w - 6, -9],
        [-w - 6, 15],
      ];
      let bestX = mx + 7;
      let bestY = my + 3;
      for (const [ox, oy] of offsets) {
        const bx = mx + ox;
        const by = my + oy - h + 2;
        if (bx < 8 || bx + w > W - 8 || by < 8 || by + h > H - 8) continue;
        const hits = placedBoxes.some(
          (b) => bx < b.x + b.w + 2 && bx + w + 2 > b.x && by < b.y + b.h + 1 && by + h + 1 > b.y
        );
        if (!hits) {
          bestX = mx + ox;
          bestY = my + oy;
          break;
        }
      }
      placedBoxes.push({ x: bestX, y: bestY - h + 2, w, h });
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(239, 226, 196, 0.88)';
      ctx.strokeText(text, bestX, bestY);
      ctx.fillStyle = color;
      ctx.fillText(text, bestX, bestY);
    };

    ctx.save();
    for (const lm of terrain.meta.landmarks) {
      const [mx, my] = this.worldToMap(lm.x, lm.z);
      ctx.fillStyle = '#5a2c16';
      ctx.beginPath();
      ctx.moveTo(mx, my - 4.5);
      ctx.lineTo(mx + 4.5, my + 3.5);
      ctx.lineTo(mx - 4.5, my + 3.5);
      ctx.closePath();
      ctx.fill();
      drawSmartLabel(mx, my, lm.name, '#3c1e10', 'italic bold 9.5px Georgia, serif');
    }

    for (const f of features) {
      const [mx, my] = this.worldToMap(f.x, f.z);
      if (f.kind === 'trading_post' || f.kind === 'gas_station') {
        ctx.fillStyle = f.kind === 'gas_station' ? '#d42e22' : '#2b5876';
        ctx.fillRect(mx - 4.5, my - 4.5, 9, 9);
        ctx.strokeStyle = '#fff8e8';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(mx - 4.5, my - 4.5, 9, 9);
        drawSmartLabel(mx, my, f.name, '#1b2836', 'bold 9.5px sans-serif');
      } else if (f.kind === 'hogan') {
        ctx.fillStyle = '#7c4824';
        ctx.beginPath();
        ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
        ctx.fill();
        drawSmartLabel(mx, my, 'Hogan', '#523018', '9px sans-serif');
      } else if (f.kind === 'overlook') {
        ctx.fillStyle = '#246b53';
        ctx.fillRect(mx - 3.5, my - 3.5, 7, 7);
      } else if (f.kind === 'checkpoint') {
        ctx.fillStyle = '#9c221b';
        ctx.font = 'bold 10px monospace';
        ctx.fillText('✕', mx - 4, my + 4);
      }
    }
    ctx.restore();

    // 9. Folded paper creases + Vintage Border + Compass Rose + Scale Bar
    ctx.save();
    ctx.strokeStyle = 'rgba(92, 66, 38, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 3, 0); ctx.lineTo(W / 3, H);
    ctx.moveTo((W * 2) / 3, 0); ctx.lineTo((W * 2) / 3, H);
    ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
    ctx.stroke();

    // Classic Map Title Cartouche
    ctx.fillStyle = 'rgba(244, 232, 204, 0.92)';
    ctx.fillRect(14, 14, 224, 54);
    ctx.strokeStyle = '#5a3a22';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(14, 14, 224, 54);
    ctx.fillStyle = '#3a1f0f';
    ctx.font = 'bold 13px Georgia, serif';
    ctx.fillText('MONUMENT VALLEY • 1957', 24, 34);
    ctx.font = '10px Georgia, serif';
    ctx.fillText('AAA DESERT HIGHWAY & SCENIC LOOP', 24, 49);
    ctx.font = 'italic 9px Georgia, serif';
    ctx.fillText('Scale: 15 miles across • US-163 Paved', 24, 61);

    // Scale Bar (bottom-left parchment corner)
    const barPx = (8046.72 / this.worldSize) * W; // 5 miles in pixels
    ctx.fillStyle = 'rgba(244, 232, 204, 0.9)';
    ctx.fillRect(14, H - 36, barPx + 24, 24);
    ctx.strokeStyle = '#5a3a22';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(14, H - 36, barPx + 24, 24);
    ctx.strokeStyle = '#2b190d';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(26, H - 19);
    ctx.lineTo(26 + barPx, H - 19);
    ctx.stroke();
    ctx.fillStyle = '#2b190d';
    ctx.font = 'bold 8.5px monospace';
    ctx.fillText('0', 24, H - 24);
    ctx.fillText('2.5', 22 + barPx * 0.5 - 6, H - 24);
    ctx.fillText('5 MI', 18 + barPx - 6, H - 24);

    // Compass Rose (top-right)
    const rx = W - 44;
    const ry = 44;
    ctx.strokeStyle = '#3a1f0f';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(rx, ry, 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#c42b1c';
    ctx.beginPath();
    ctx.moveTo(rx, ry - 18); ctx.lineTo(rx + 4, ry); ctx.lineTo(rx - 4, ry); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#3a1f0f';
    ctx.font = 'bold 10px Georgia, serif';
    ctx.fillText('N', rx - 4, ry - 22);
    ctx.restore();
  }

  public drawLive(carPos: THREE.Vector3, carYaw: number, ufoActive: boolean, ufoPos: THREE.Vector3, elapsed: number): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.baseMapCanvas, 0, 0);

    // Live Roadster Location Marker + Directional Arrow
    const [cx, cy] = this.worldToMap(carPos.x, carPos.z);
    const pulse = 8 + Math.sin(elapsed * 6) * 3;

    ctx.save();
    ctx.strokeStyle = 'rgba(210, 35, 25, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.translate(cx, cy);
    // In world coords +X is East (right), +Z is South (down); forward is (sin(yaw), cos(yaw))
    ctx.rotate(Math.atan2(Math.cos(carYaw), Math.sin(carYaw)) + Math.PI / 2);
    ctx.fillStyle = '#189c92';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Label "YOU" neatly offset below-left to avoid overlapping Mitchell Butte / Gas Station labels
    ctx.save();
    ctx.fillStyle = 'rgba(239, 226, 196, 0.9)';
    ctx.fillRect(cx - 35, cy + 9, 26, 12);
    ctx.fillStyle = '#8a1610';
    ctx.font = 'bold 9.5px monospace';
    ctx.fillText('YOU', cx - 32, cy + 18);
    ctx.restore();

    // Live UFO Radar Blip if active!
    if (ufoActive) {
      const [ux, uy] = this.worldToMap(ufoPos.x, ufoPos.z);
      ctx.save();
      ctx.fillStyle = '#16c96e';
      ctx.strokeStyle = '#063d20';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(ux, uy, 6 + Math.sin(elapsed * 12) * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0b6637';
      ctx.font = 'bold 10px monospace';
      ctx.fillText('UFO!', ux + 9, uy + 4);
      ctx.restore();
    }
  }
}
