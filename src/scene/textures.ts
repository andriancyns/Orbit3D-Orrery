import * as THREE from 'three';
import type { PlanetData, RingConfig } from '../astronomy/types';

function hash2D(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const a = hash2D(xi, yi, seed);
  const b = hash2D(xi + 1, yi, seed);
  const c = hash2D(xi, yi + 1, seed);
  const d = hash2D(xi + 1, yi + 1, seed);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(x * freq, y * freq, seed + i * 19.3);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function stringSeed(str: string): number {
  let s = 17;
  for (let i = 0; i < str.length; i++) {
    s = (s * 31 + str.charCodeAt(i)) % 10000;
  }
  return s;
}

export interface PlanetTextureBundle {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
  cloudMap?: THREE.CanvasTexture;
}

export function createPlanetTextures(
  planet: PlanetData,
  maxAnisotropy: number,
): PlanetTextureBundle {
  const width = 512;
  const height = 256;
  const seed = stringSeed(planet.id);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const colorCtx = colorCanvas.getContext('2d')!;
  const colorImg = colorCtx.createImageData(width, height);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(width, height);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(width, height);

  let emissiveCanvas: HTMLCanvasElement | undefined;
  let emissiveImg: ImageData | undefined;
  let emissiveCtx: CanvasRenderingContext2D | undefined;
  if (planet.archetype === 'lava-world') {
    emissiveCanvas = document.createElement('canvas');
    emissiveCanvas.width = width;
    emissiveCanvas.height = height;
    emissiveCtx = emissiveCanvas.getContext('2d')!;
    emissiveImg = emissiveCtx.createImageData(width, height);
  }

  const cPrimary = hexToRgb(planet.primaryColor);
  const cSecondary = hexToRgb(planet.secondaryColor);
  const cAccent = hexToRgb(planet.accentColor);
  const deepOcean: [number, number, number] = [14, 42, 86];
  const snowIce: [number, number, number] = [232, 240, 248];
  const lavaHot: [number, number, number] = [255, 130, 32];

  // Pre-seed deterministic impact craters for rocky worlds
  const craters: Array<{ u: number; v: number; r: number }> = [];
  if (
    planet.archetype === 'rocky-cratered' ||
    planet.archetype === 'martian-desert' ||
    planet.archetype === 'frozen-terrestrial'
  ) {
    for (let i = 0; i < 28; i++) {
      craters.push({
        u: hash2D(i, 1.3, seed),
        v: 0.12 + hash2D(i, 4.7, seed) * 0.76,
        r: 0.018 + hash2D(i, 9.1, seed) * 0.048,
      });
    }
  }

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const lat = (v - 0.5) * Math.PI; // -pi/2 .. pi/2
    const absLat = Math.abs(v - 0.5) * 2; // 0 at equator, 1 at poles

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const theta = u * Math.PI * 2;
      // Seamless cylindrical projection coordinates for noise
      const nx = Math.cos(theta) * Math.cos(lat) * 2.2 + 4.1;
      const ny = Math.sin(theta) * Math.cos(lat) * 2.2 + 4.1;
      const nz = Math.sin(lat) * 2.2 + 4.1;

      const idx = (y * width + x) * 4;
      let rgb: [number, number, number] = cPrimary;
      let bump = 128;
      let rough = 205;
      let emis: [number, number, number] = [0, 0, 0];

      if (planet.archetype === 'terrestrial-ocean') {
        const n = fbm2D(nx + nz * 0.45, ny - nz * 0.35, seed, 5);
        const detail = fbm2D(nx * 2.6, ny * 2.6 + nz, seed + 51, 3);
        const polarIce = absLat > 0.82 - detail * 0.09;

        if (polarIce) {
          rgb = snowIce;
          bump = 148;
          rough = 155;
        } else if (n > 0.51) {
          const elev = Math.min(1, (n - 0.51) / 0.32);
          const biome = lerpRgb(cSecondary, [156, 134, 98], Math.max(0, elev - 0.35) * 1.4);
          rgb = elev > 0.72 ? lerpRgb(biome, cAccent, (elev - 0.72) * 2.5) : biome;
          bump = Math.min(255, Math.round(135 + elev * 115));
          rough = 220;
        } else {
          const depth = Math.max(0, n / 0.51);
          rgb = lerpRgb(deepOcean, cPrimary, depth * 0.95);
          bump = 112;
          rough = 72; // Specular ocean sheen
        }
      } else if (planet.archetype === 'tidally-locked-ocean') {
        // Eyeball world: warm substellar ocean centered at u=0.5, v=0.5, glacial night side
        const dx = Math.min(Math.abs(u - 0.5), 1 - Math.abs(u - 0.5)) * 2;
        const dy = Math.abs(v - 0.5) * 2;
        const distFromSubstellar = Math.sqrt(dx * dx + dy * dy);
        const n = fbm2D(nx * 1.4, ny * 1.4 + nz, seed, 4);

        if (distFromSubstellar + (n - 0.5) * 0.35 < 0.42) {
          rgb = lerpRgb(deepOcean, cPrimary, n);
          bump = 115;
          rough = 76;
        } else if (distFromSubstellar + (n - 0.5) * 0.25 < 0.62) {
          rgb = lerpRgb(cSecondary, cPrimary, 0.28 + n * 0.3);
          bump = Math.round(135 + n * 80);
          rough = 215;
        } else {
          rgb = lerpRgb([188, 214, 232], cAccent, n);
          bump = Math.round(140 + n * 45);
          rough = 145;
        }
      } else if (
        planet.archetype === 'gas-giant-banded' ||
        planet.archetype === 'ringed-gas-giant'
      ) {
        const warp = fbm2D(nx * 1.5, ny * 1.5 + v * 5.0, seed, 4);
        const bandPhase = v * (planet.archetype === 'ringed-gas-giant' ? 16 : 22) + warp * 1.85;
        const band = 0.5 + 0.5 * Math.sin(bandPhase);
        const fineBand = 0.5 + 0.5 * Math.cos(v * 48 + warp * 3.1);
        rgb = lerpRgb(cSecondary, cPrimary, band * 0.78 + fineBand * 0.22);

        // Subtle anticyclone oval storm on gas giants
        if (planet.archetype === 'gas-giant-banded') {
          const su = (u - 0.32) / 0.085;
          const sv = (v - 0.62) / 0.045;
          const stormDist = Math.sqrt(su * su + sv * sv);
          if (stormDist < 1.0) {
            const swirl = Math.pow(1 - stormDist, 1.5);
            rgb = lerpRgb(rgb, cAccent, swirl * 0.85);
          }
        }
        // Subtle polar darkening
        rgb = lerpRgb(rgb, cSecondary, Math.pow(absLat, 3.2) * 0.55);
        bump = Math.round(122 + warp * 18);
        rough = 178;
      } else if (planet.archetype === 'ice-giant') {
        const warp = fbm2D(nx * 1.2, ny * 1.2 + v * 4.0, seed, 3);
        const band = 0.5 + 0.5 * Math.sin(v * 14 + warp * 1.1);
        rgb = lerpRgb(cSecondary, cPrimary, 0.35 + band * 0.65);
        if (warp > 0.68 && absLat < 0.65) {
          rgb = lerpRgb(rgb, cAccent, (warp - 0.68) * 1.8);
        }
        bump = Math.round(126 + band * 10);
        rough = 160;
      } else if (planet.archetype === 'venusian-cloud') {
        const chevron = fbm2D(nx * 1.6 + Math.abs(v - 0.5) * 3.5, ny * 1.6 + v * 6.0, seed, 4);
        const streak = 0.5 + 0.5 * Math.sin(v * 18 + chevron * 3.4);
        rgb = lerpRgb(cSecondary, cPrimary, streak * 0.75 + 0.2);
        rgb = lerpRgb(rgb, cAccent, Math.max(0, chevron - 0.52) * 1.1);
        bump = Math.round(124 + chevron * 16);
        rough = 170;
      } else if (planet.archetype === 'lava-world') {
        const crust = fbm2D(nx * 2.4, ny * 2.4 + nz * 1.8, seed, 5);
        const ridge = Math.abs(fbm2D(nx * 3.8 + 2.1, ny * 3.8 - nz, seed + 77, 4) - 0.5);
        const fissure = Math.max(0, 1 - ridge / 0.085);
        rgb = lerpRgb(cSecondary, cPrimary, crust);
        if (fissure > 0.15) {
          rgb = lerpRgb(rgb, lavaHot, fissure * 0.92);
          emis = [
            Math.round(255 * fissure),
            Math.round(108 * fissure * fissure),
            Math.round(18 * fissure),
          ];
          rough = 110;
        } else {
          rough = 228;
        }
        bump = Math.round(115 + crust * 120 - fissure * 45);
      } else if (planet.archetype === 'martian-desert' || planet.archetype === 'super-earth') {
        const n = fbm2D(nx * 1.9, ny * 1.9 + nz * 1.2, seed, 5);
        rgb = lerpRgb(cSecondary, cPrimary, n);
        if (planet.archetype === 'martian-desert' && absLat > 0.87 - n * 0.05) {
          rgb = lerpRgb(rgb, cAccent, 0.85);
          rough = 160;
        } else {
          rough = 232;
        }
        bump = Math.round(105 + n * 130);
      } else if (planet.archetype === 'frozen-terrestrial') {
        const n = fbm2D(nx * 2.0, ny * 2.0 + nz, seed, 4);
        const crack = Math.abs(fbm2D(nx * 4.2, ny * 4.2 + nz * 2.0, seed + 33, 3) - 0.5);
        rgb = lerpRgb(cPrimary, cAccent, n);
        if (crack < 0.045) {
          rgb = lerpRgb(rgb, cSecondary, (1 - crack / 0.045) * 0.75);
        }
        bump = Math.round(125 + n * 75 - (crack < 0.045 ? 35 : 0));
        rough = 128;
      } else {
        // rocky-cratered
        const n = fbm2D(nx * 2.2, ny * 2.2 + nz * 1.5, seed, 5);
        rgb = lerpRgb(cSecondary, cPrimary, n);
        bump = Math.round(112 + n * 95);
        rough = 238;
      }

      // Stamp subtle craters
      if (craters.length > 0) {
        for (let i = 0; i < craters.length; i++) {
          const c = craters[i];
          const du = Math.min(Math.abs(u - c.u), 1 - Math.abs(u - c.u));
          const dv = v - c.v;
          const dist = Math.sqrt(du * du * 2.2 + dv * dv);
          if (dist < c.r) {
            const norm = dist / c.r;
            if (norm > 0.76) {
              // Raised rim
              bump = Math.min(255, bump + 28);
              rgb = lerpRgb(rgb, cAccent, 0.16);
            } else {
              // Basin floor
              bump = Math.max(0, bump - 34);
              rgb = lerpRgb(rgb, cSecondary, 0.22);
            }
          }
        }
      }

      colorImg.data[idx] = rgb[0];
      colorImg.data[idx + 1] = rgb[1];
      colorImg.data[idx + 2] = rgb[2];
      colorImg.data[idx + 3] = 255;

      bumpImg.data[idx] = bump;
      bumpImg.data[idx + 1] = bump;
      bumpImg.data[idx + 2] = bump;
      bumpImg.data[idx + 3] = 255;

      roughImg.data[idx] = rough;
      roughImg.data[idx + 1] = rough;
      roughImg.data[idx + 2] = rough;
      roughImg.data[idx + 3] = 255;

      if (emissiveImg) {
        emissiveImg.data[idx] = emis[0];
        emissiveImg.data[idx + 1] = emis[1];
        emissiveImg.data[idx + 2] = emis[2];
        emissiveImg.data[idx + 3] = 255;
      }
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  let emissiveMap: THREE.CanvasTexture | undefined;
  if (emissiveCanvas && emissiveCtx && emissiveImg) {
    emissiveCtx.putImageData(emissiveImg, 0, 0);
    emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
    emissiveMap.anisotropy = maxAnisotropy;
  }

  let cloudMap: THREE.CanvasTexture | undefined;
  if (planet.hasClouds) {
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = 512;
    cloudCanvas.height = 256;
    const cloudCtx = cloudCanvas.getContext('2d')!;
    const cloudImg = cloudCtx.createImageData(512, 256);

    for (let y = 0; y < 256; y++) {
      const v = y / 256;
      const lat = (v - 0.5) * Math.PI;
      for (let x = 0; x < 512; x++) {
        const u = x / 512;
        const theta = u * Math.PI * 2;
        const nx = Math.cos(theta) * Math.cos(lat) * 2.8 + 7.1;
        const ny = Math.sin(theta) * Math.cos(lat) * 2.8 + 7.1;
        const nz = Math.sin(lat) * 2.8 + 7.1;

        const w = fbm2D(nx + nz * 0.4, ny - nz * 0.4, seed + 199, 4);
        const density = Math.max(0, (w - 0.47) / 0.36);
        const alpha = Math.min(255, Math.round(Math.pow(density, 1.35) * 225));
        const idx = (y * 512 + x) * 4;
        cloudImg.data[idx] = 246;
        cloudImg.data[idx + 1] = 250;
        cloudImg.data[idx + 2] = 255;
        cloudImg.data[idx + 3] = alpha;
      }
    }
    cloudCtx.putImageData(cloudImg, 0, 0);
    cloudMap = new THREE.CanvasTexture(cloudCanvas);
    cloudMap.colorSpace = THREE.SRGBColorSpace;
    cloudMap.wrapS = THREE.RepeatWrapping;
    cloudMap.wrapT = THREE.ClampToEdgeWrapping;
    cloudMap.anisotropy = maxAnisotropy;
  }

  return { map, bumpMap, roughnessMap, emissiveMap, cloudMap };
}

/**
 * Radial 1D planetary ring texture (u=0 inner edge -> u=1 outer edge) with Cassini-like divisions.
 */
export function createRingTexture(ring: RingConfig, maxAnisotropy: number): THREE.CanvasTexture {
  const width = 512;
  const height = 16;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);

  const c1 = hexToRgb(ring.primaryColor);
  const c2 = hexToRgb(ring.secondaryColor);

  for (let x = 0; x < width; x++) {
    const t = x / (width - 1);
    const fine = 0.5 + 0.5 * Math.sin(t * 95) * Math.cos(t * 210);
    const wave = 0.5 + 0.5 * Math.sin(t * 28 + 0.4);
    const rgb = lerpRgb(c2, c1, 0.35 + 0.65 * (wave * 0.6 + fine * 0.4));

    // Smooth edge taper
    const edgeFade =
      Math.min(1, t / 0.08) * Math.min(1, (1 - t) / 0.08);
    // Cassini & Encke style divisions
    let gap = 1.0;
    if (t > 0.56 && t < 0.635) gap = 0.08;
    if (t > 0.84 && t < 0.865) gap = 0.22;
    if (t < 0.16) gap *= 0.42; // Translucent inner C-ring

    const alpha = Math.round(
      Math.max(0, Math.min(1, edgeFade * gap * (0.55 + fine * 0.45) * ring.opacity)) * 255,
    );

    for (let y = 0; y < height; y++) {
      const idx = (y * width + x) * 4;
      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = alpha;
    }
  }

  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

/**
 * Radial volumetric coronal glow sprite texture.
 */
export function createStarCoronaTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 240, 210, 0.72)');
  grad.addColorStop(0.45, 'rgba(255, 196, 120, 0.26)');
  grad.addColorStop(0.74, 'rgba(255, 140, 60, 0.06)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Precision observatory brass/titanium ecliptic azimuth dial texture (360-degree graduation).
 */
export function createEclipticDialTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = size * 0.48;
  const innerR = size * 0.445;

  ctx.clearRect(0, 0, size, size);

  // Subtle metallic dial rim
  ctx.strokeStyle = 'rgba(218, 186, 128, 0.32)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.stroke();

  // Degree ticks every 5 degrees
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const isMajor = deg % 30 === 0;
    const isCardinal = deg % 90 === 0;
    const r0 = isCardinal ? innerR - 10 : isMajor ? innerR - 4 : innerR + 4;
    const r1 = outerR;

    ctx.strokeStyle = isCardinal
      ? 'rgba(245, 158, 11, 0.85)'
      : isMajor
        ? 'rgba(226, 200, 152, 0.6)'
        : 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = isCardinal ? 3 : isMajor ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}
