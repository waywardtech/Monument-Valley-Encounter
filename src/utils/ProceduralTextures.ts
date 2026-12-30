import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finishTex(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Weathered 1957 bituminous asphalt — accurate 1948 MUTCD scale (24ft paved, 4in white edge & 15ft/25ft dashed centerline!) */
export function getAsphaltRoadTexture(): THREE.CanvasTexture {
  const key = 'asphalt_1957_v2';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(512, 512);
  const rand = seededRand(195701);

  // Across 512px (= 9.8m total width): ~7.3m (24ft) asphalt pavement from x=66..446, red-earth verges outside
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0.0, 'rgba(152,78,44,0.0)');
  grad.addColorStop(0.07, 'rgba(148,76,44,0.88)');
  grad.addColorStop(0.12, 'rgba(66,60,58,1.0)');
  grad.addColorStop(0.15, '#3b3939');
  grad.addColorStop(0.5, '#373536');
  grad.addColorStop(0.85, '#3b3939');
  grad.addColorStop(0.88, 'rgba(66,60,58,1.0)');
  grad.addColorStop(0.93, 'rgba(148,76,44,0.88)');
  grad.addColorStop(1.0, 'rgba(152,78,44,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle darker polished twin wheel tracks in both lanes
  for (const laneX of [138, 198, 314, 374]) {
    const wg = ctx.createLinearGradient(laneX - 20, 0, laneX + 20, 0);
    wg.addColorStop(0, 'rgba(0,0,0,0)');
    wg.addColorStop(0.5, 'rgba(16,15,15,0.32)');
    wg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wg;
    ctx.fillRect(laneX - 20, 0, 40, 512);
  }

  // Crushed stone & blown red-sand aggregate speckles
  for (let i = 0; i < 16000; i++) {
    const x = 32 + rand() * 448;
    const y = rand() * 512;
    const edgeDust = Math.abs(x - 256) > 176 ? (Math.abs(x - 256) - 176) / 54 : 0;
    if (edgeDust > 0 && rand() < edgeDust * 0.85) {
      const r = 135 + Math.floor(rand() * 45);
      const g = 68 + Math.floor(rand() * 32);
      const b = 38 + Math.floor(rand() * 20);
      ctx.fillStyle = `rgba(${r},${g},${b},0.65)`;
    } else {
      const v = 38 + Math.floor(rand() * 64);
      const warm = Math.floor(rand() * 12);
      ctx.fillStyle = `rgba(${v + warm},${v + Math.floor(warm * 0.5)},${v},0.46)`;
    }
    const sz = rand() > 0.86 ? 2 : 1;
    ctx.fillRect(x, y, sz, sz);
  }

  // Hairline tar-sealed thermal cracks
  ctx.strokeStyle = 'rgba(20,18,18,0.58)';
  ctx.lineWidth = 1.4;
  for (let k = 0; k < 4; k++) {
    let cx = 92 + rand() * 328;
    let cy = rand() * 512;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 9; s++) {
      cx += (rand() - 0.5) * 30;
      cy += 20 + rand() * 26;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Authentic 1957 4-inch (~0.10m) white edge lines -> 5px wide on 512px (=9.8m) canvas
  ctx.fillStyle = 'rgba(232,226,208,0.62)';
  ctx.fillRect(76, 0, 5, 512);
  ctx.fillRect(431, 0, 5, 512);

  // Authentic 1957 MUTCD dashed white centerline: 15ft stripe / 25ft gap (= 40ft / 12.2m repeat!)
  // 15 / 40 * 512 = 192px single dash per tile, 5px wide (~4 inches)
  ctx.fillStyle = 'rgba(240,235,216,0.90)';
  ctx.fillRect(253.5, 48, 5, 192);

  // Grit wear across painted stripes so they look genuinely sun-baked
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = `rgba(58,54,52,${0.25 + rand() * 0.45})`;
    const x = rand() > 0.35 ? 252 + rand() * 8 : rand() > 0.5 ? 75 + rand() * 7 : 430 + rand() * 7;
    ctx.fillRect(x, rand() * 512, 1.5 + rand() * 2, 1.5 + rand() * 2);
  }

  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
  cache.set(key, tex);
  return tex;
}

/** Graded terracotta-red dirt two-track road (17-mile Valley Drive) with ruts & soft feathered edges */
export function getDirtRoadTexture(): THREE.CanvasTexture {
  const key = 'dirt_road_1957';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(512, 512);
  const rand = seededRand(195702);

  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0.0, 'rgba(155,76,42,0.0)');
  grad.addColorStop(0.14, 'rgba(164,82,46,0.72)');
  grad.addColorStop(0.28, 'rgba(176,94,54,0.92)');
  grad.addColorStop(0.5, 'rgba(168,86,48,0.88)');
  grad.addColorStop(0.72, 'rgba(176,94,54,0.92)');
  grad.addColorStop(0.86, 'rgba(164,82,46,0.72)');
  grad.addColorStop(1.0, 'rgba(155,76,42,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Darker compacted tire ruts
  for (const rutX of [165, 347]) {
    const rg = ctx.createLinearGradient(rutX - 42, 0, rutX + 42, 0);
    rg.addColorStop(0, 'rgba(92,38,18,0)');
    rg.addColorStop(0.5, 'rgba(92,38,18,0.42)');
    rg.addColorStop(1, 'rgba(92,38,18,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(rutX - 42, 0, 84, 512);
  }

  // Washboard ripples & loose sandstone gravel
  for (let y = 0; y < 512; y += 16) {
    ctx.fillStyle = `rgba(110,46,24,${0.05 + rand() * 0.06})`;
    ctx.fillRect(80, y, 352, 5);
  }
  for (let i = 0; i < 12000; i++) {
    const x = 40 + rand() * 432;
    const edgeFade = Math.min(1, (256 - Math.abs(x - 256)) / 80);
    if (rand() > edgeFade) continue;
    const r = 120 + Math.floor(rand() * 88);
    const g = 55 + Math.floor(rand() * 52);
    const b = 30 + Math.floor(rand() * 32);
    ctx.fillStyle = `rgba(${r},${g},${b},0.6)`;
    const sz = rand() > 0.88 ? 3 : rand() > 0.5 ? 2 : 1;
    ctx.fillRect(x, rand() * 512, sz, sz);
  }

  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
  cache.set(key, tex);
  return tex;
}

/** Alpha-tested diamond chain-link fence texture with weathered steel & rust patina */
export function getChainLinkTexture(): THREE.CanvasTexture {
  const key = 'chainlink';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  ctx.strokeStyle = '#9aa198';
  ctx.lineWidth = 3.2;
  const step = 32;
  for (let i = -256; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, 256);
    ctx.lineTo(i + 256, 0);
    ctx.stroke();
  }
  // Top tension rail + barbed-wire glint
  ctx.fillStyle = '#6f756b';
  ctx.fillRect(0, 0, 256, 8);
  ctx.fillRect(0, 248, 256, 8);

  const tex = finishTex(c, 8, 2, true);
  cache.set(key, tex);
  return tex;
}

/** Hand-dressed Monument Valley sandstone masonry for Goulding's Trading Post */
export function getSandstoneMasonryTexture(): THREE.CanvasTexture {
  const key = 'sandstone_masonry';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(512, 512);
  const rand = seededRand(1923);

  // Mortar bed
  ctx.fillStyle = '#734530';
  ctx.fillRect(0, 0, 512, 512);

  let y = 0;
  let row = 0;
  while (y < 512) {
    const rh = 34 + Math.floor(rand() * 20);
    let x = row % 2 === 0 ? 0 : -28;
    while (x < 512) {
      const rw = 64 + Math.floor(rand() * 52);
      const r = 148 + Math.floor(rand() * 44);
      const g = 82 + Math.floor(rand() * 32);
      const b = 52 + Math.floor(rand() * 22);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x + 2, y + 2, rw - 4, rh - 4);
      // Stone grain speckles
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,220,185,0.12)' : 'rgba(52,22,12,0.18)';
        ctx.fillRect(x + 3 + rand() * (rw - 6), y + 3 + rand() * (rh - 6), 3, 2);
      }
      x += rw;
    }
    y += rh;
    row++;
  }

  const tex = finishTex(c, 2, 1, true);
  cache.set(key, tex);
  return tex;
}

/** Stacked horizontal juniper logs with mud chinking for traditional Navajo Hogans */
export function getJuniperLogTexture(): THREE.CanvasTexture {
  const key = 'juniper_logs';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  const rand = seededRand(195705);

  ctx.fillStyle = '#8b4e30'; // red earth mud chinking
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 26) {
    const lg = ctx.createLinearGradient(0, y, 0, y + 22);
    lg.addColorStop(0, '#4a3120');
    lg.addColorStop(0.45, '#734d33');
    lg.addColorStop(1, '#382214');
    ctx.fillStyle = lg;
    ctx.fillRect(0, y + 2, 256, 20);
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = `rgba(32,18,10,${0.18 + rand() * 0.25})`;
      ctx.fillRect(rand() * 256, y + 3 + rand() * 18, 12 + rand() * 28, 1.5);
    }
  }
  const tex = finishTex(c, 2, 1, true);
  cache.set(key, tex);
  return tex;
}

/** Weathered corrugated tin roof texture */
export function getCorrugatedTinTexture(tint = '#8a392a'): THREE.CanvasTexture {
  const key = `corrugated_${tint}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 12) {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x, 0, 4, 256);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 6, 0, 5, 256);
  }
  const rand = seededRand(195709);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = `rgba(98,42,20,${0.12 + rand() * 0.25})`;
    ctx.fillRect(rand() * 256, rand() * 256, 4 + rand() * 12, 2 + rand() * 10);
  }
  const tex = finishTex(c, 3, 2, true);
  cache.set(key, tex);
  return tex;
}

/** Glossy 1957 Streamline Moderne porcelain-enamel steel panels for Gas Station */
export function getPorcelainTileTexture(): THREE.CanvasTexture {
  const key = 'porcelain_1957';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#efe5cf';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(130,118,98,0.45)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
  }
  for (let x = 0; x <= 256; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
  }
  const rand = seededRand(195711);
  for (let i = 0; i < 250; i++) {
    ctx.fillStyle = 'rgba(148,88,52,0.08)';
    ctx.fillRect(rand() * 256, 160 + rand() * 96, 6 + rand() * 14, 3 + rand() * 8);
  }
  const tex = finishTex(c, 3, 1, true);
  cache.set(key, tex);
  return tex;
}

/** Classic diagonal red & white 1957 military checkpoint gate stripes */
export function getStripedBarrierTexture(): THREE.CanvasTexture {
  const key = 'striped_barrier';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#c82419';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 24, 64);
    ctx.lineTo(x + 56, 0);
    ctx.lineTo(x + 32, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = finishTex(c, 2, 1, true);
  cache.set(key, tex);
  return tex;
}

/** Colorful geometric Navajo rug texture for Goulding's porch display */
export function getNavajoRugTexture(variant = 0): THREE.CanvasTexture {
  const key = `navajo_rug_${variant}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(128, 256);
  const palettes = [
    ['#9e2a1f', '#f0e2c4', '#262322', '#2f7a72'],
    ['#b85224', '#f2e6cf', '#382a20', '#7c2b22'],
  ];
  const [p0, p1, p2, p3] = palettes[variant % palettes.length];
  ctx.fillStyle = p1;
  ctx.fillRect(0, 0, 128, 256);
  ctx.strokeStyle = p2;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 112, 240);
  ctx.fillStyle = p0;
  ctx.fillRect(20, 24, 88, 20);
  ctx.fillRect(20, 212, 88, 20);
  // Central diamond motif
  ctx.fillStyle = p0;
  ctx.beginPath();
  ctx.moveTo(64, 64); ctx.lineTo(106, 128); ctx.lineTo(64, 192); ctx.lineTo(22, 128);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = p3;
  ctx.beginPath();
  ctx.moveTo(64, 92); ctx.lineTo(86, 128); ctx.lineTo(64, 164); ctx.lineTo(42, 128);
  ctx.closePath(); ctx.fill();
  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  cache.set(key, tex);
  return tex;
}

/** Authentic 1957 tuck-and-roll pleated saddle-tan leather upholstery */
export function getPleatedLeatherTexture(): THREE.CanvasTexture {
  const key = 'leather_pleat';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#995229';
  ctx.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 24) {
    const g = ctx.createLinearGradient(x, 0, x + 24, 0);
    g.addColorStop(0.0, '#4f240e');
    g.addColorStop(0.18, '#a85b30');
    g.addColorStop(0.5, '#ba6d3d');
    g.addColorStop(0.82, '#a3562b');
    g.addColorStop(1.0, '#4a210c');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 24, 128);
  }
  const tex = finishTex(c, 2, 1, true);
  cache.set(key, tex);
  return tex;
}

/** Authentic 1957 wide-whitewall tire sidewall texture */
export function getWhitewallSidewallTexture(): THREE.CanvasTexture {
  const key = 'whitewall_1957';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  const cx = 128, cy = 128;
  ctx.fillStyle = '#171718';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle rubber sheen ring
  ctx.strokeStyle = '#252628';
  ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(cx, cy, 114, 0, Math.PI * 2); ctx.stroke();
  // Iconic wide 1957 whitewall band
  ctx.fillStyle = '#f2ebda';
  ctx.beginPath(); ctx.arc(cx, cy, 98, 0, Math.PI * 2); ctx.fill();
  // Painted turquoise steel rim lip
  ctx.fillStyle = '#1e8a81';
  ctx.beginPath(); ctx.arc(cx, cy, 67, 0, Math.PI * 2); ctx.fill();
  // Inner hub dark seam
  ctx.fillStyle = '#2a2e30';
  ctx.beginPath(); ctx.arc(cx, cy, 56, 0, Math.PI * 2); ctx.fill();

  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  cache.set(key, tex);
  return tex;
}

/** Vintage 1950s coral polka-dot silk headscarf texture */
export function getHeadscarfTexture(): THREE.CanvasTexture {
  const key = 'headscarf_1957';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#e04f46';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(255,246,226,0.92)';
  for (let y = 12; y < 128; y += 26) {
    for (let x = (Math.floor(y / 26) % 2) * 13 + 8; x < 128; x += 26) {
      ctx.beginPath(); ctx.arc(x, y, 4.2, 0, Math.PI * 2); ctx.fill();
    }
  }
  const tex = finishTex(c, 2, 2, true);
  cache.set(key, tex);
  return tex;
}

/** Authentic 1957 US / Utah / Arizona black-and-white route shield */
export function getRouteShieldTexture(header: string, number: string): THREE.CanvasTexture {
  const key = `shield_${header}_${number}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(192, 224);
  ctx.fillStyle = '#f2ead4';
  ctx.fillRect(0, 0, 192, 224);
  ctx.strokeStyle = '#181818';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 172, 204);
  // Shield top arch
  ctx.fillStyle = '#181818';
  ctx.fillRect(10, 10, 172, 56);
  ctx.fillStyle = '#f2ead4';
  ctx.textAlign = 'center';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(header, 96, 48);
  ctx.fillStyle = '#161616';
  ctx.font = 'bold 84px Georgia, serif';
  ctx.fillText(number, 96, 158);
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('1957', 96, 196);
  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  cache.set(key, tex);
  return tex;
}

/** Weathered 1957 Burma-Shave / Military / Park / Warning sign texture */
export function getSignTexture(
  style: 'military' | 'burma' | 'overlook' | 'diamond' | 'diner',
  line1: string,
  line2 = '',
  line3 = ''
): THREE.CanvasTexture {
  const key = `sign_${style}_${line1}_${line2}_${line3}`;
  if (cache.has(key)) return cache.get(key)!;
  const w = style === 'diamond' ? 256 : 512;
  const h = style === 'diamond' ? 256 : 192;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(line1.length * 9137 + h);

  if (style === 'military') {
    ctx.fillStyle = '#e5b832';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1c1914';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#1c1914';
    ctx.textAlign = 'center';
    ctx.font = 'bold 38px Impact, sans-serif';
    ctx.fillText(line1, w / 2, 72);
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(line2, w / 2, 118);
    if (line3) {
      ctx.font = 'bold 20px monospace';
      ctx.fillText(line3, w / 2, 154);
    }
  } else if (style === 'burma') {
    ctx.fillStyle = '#a81e17';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f7ecd2';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#fff5dc';
    ctx.textAlign = 'center';
    ctx.font = 'bold 48px Georgia, serif';
    ctx.fillText(line1, w / 2, line2 ? 84 : 114);
    if (line2) {
      ctx.font = 'bold 38px Georgia, serif';
      ctx.fillText(line2, w / 2, 140);
    }
  } else if (style === 'overlook') {
    ctx.fillStyle = '#4e311d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e5cf9c';
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.fillStyle = '#f5e4bc';
    ctx.textAlign = 'center';
    ctx.font = 'bold 40px Georgia, serif';
    ctx.fillText(line1, w / 2, 78);
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(line2, w / 2, 126);
    if (line3) {
      ctx.font = 'italic 20px Georgia, serif';
      ctx.fillText(line3, w / 2, 158);
    }
  } else if (style === 'diamond') {
    ctx.fillStyle = '#eab628';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = 12;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.fillStyle = '#181818';
    ctx.textAlign = 'center';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText(line1, w / 2, line2 ? 115 : 142);
    if (line2) ctx.fillText(line2, w / 2, 168);
  } else {
    ctx.fillStyle = '#b8241c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fff2ce';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#fff6dc';
    ctx.textAlign = 'center';
    ctx.font = 'bold 48px Georgia, serif';
    ctx.fillText(line1, w / 2, 78);
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(line2, w / 2, 124);
    if (line3) {
      ctx.fillStyle = '#ffd670';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(line3, w / 2, 160);
    }
  }

  // Subtle desert weathering & rust specks
  for (let i = 0; i < 180; i++) {
    ctx.fillStyle = `rgba(68,36,18,${0.08 + rand() * 0.22})`;
    ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 6, 2 + rand() * 4);
  }

  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  cache.set(key, tex);
  return tex;
}

/** Soft elliptical ground contact shadow so the 1957 roadster feels heavy and planted */
export function getContactShadowTexture(): THREE.CanvasTexture {
  const key = 'contact_shadow';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(128, 256);
  ctx.clearRect(0, 0, 128, 256);
  ctx.save();
  ctx.scale(1, 2);
  const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 60);
  g.addColorStop(0.0, 'rgba(10,5,3,0.78)');
  g.addColorStop(0.65, 'rgba(12,6,4,0.36)');
  g.addColorStop(1.0, 'rgba(12,6,4,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.restore();
  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  cache.set(key, tex);
  return tex;
}

/** Readable 1957 dashboard cluster strip mounted on the actual 3D roadster dash */
export function get3DDashPanelTexture(): THREE.CanvasTexture {
  const key = 'dash_3d_panel';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(512, 96);
  ctx.fillStyle = '#1d2426';
  ctx.fillRect(0, 0, 512, 96);
  // Engine-turned silver swirl band
  for (let x = 8; x < 512; x += 22) {
    for (let y = 12; y < 88; y += 22) {
      ctx.strokeStyle = 'rgba(220,232,240,0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke();
    }
  }
  // Glowing Delco AM glass dial center
  ctx.fillStyle = '#2d1c0c';
  ctx.fillRect(190, 26, 132, 36);
  ctx.strokeStyle = '#cbd6de';
  ctx.lineWidth = 3;
  ctx.strokeRect(190, 26, 132, 36);
  ctx.fillStyle = '#ffcf78';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('55  60  77  116  124', 256, 48);
  // Chrome speaker louvers right side
  for (let x = 350; x < 485; x += 10) {
    ctx.fillStyle = '#0c0f10';
    ctx.fillRect(x, 22, 4, 52);
  }
  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  cache.set(key, tex);
  return tex;
}

/** 1957 Gas Pump frosted globe logo ("ETHYL" / "REGULAR") */
export function getGasGlobeTexture(label: string, color: string): THREE.CanvasTexture {
  const key = `globe_${label}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#fff5dc';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = color;
  ctx.lineWidth = 16;
  ctx.beginPath(); ctx.arc(128, 128, 92, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.font = 'bold 42px Impact, sans-serif';
  ctx.fillText(label, 128, 136);
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('HI-TEST 1957', 128, 168);
  const tex = finishTex(c, 1, 1, true, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  cache.set(key, tex);
  return tex;
}
