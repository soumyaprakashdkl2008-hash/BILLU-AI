// Ultra-HD procedural PBR planet texture engine for BILLU AI 3D Solar System.
// Pure math evaluated on the 3D unit sphere => seamless wrap at longitude 0/2π and zero pole pinching.
import * as THREE from '/vendor/three/three.module.js';

function hash3(ix, iy, iz, seed) {
  let n = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1597334677) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise3(x, y, z, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;
  return (nx00 + (nx10 - nx00) * uy) * (1 - uz) + (nx01 + (nx11 - nx01) * uy) * uz;
}

function fbm3(x, y, z, seed, octaves = 5) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise3(x * freq, y * freq, z * freq, seed + i * 37);
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return val / norm;
}

function ridged3(x, y, z, seed, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise3(x * freq, y * freq, z * freq, seed + i * 53) * 2 - 1);
    val += amp * n * n;
    norm += amp;
    freq *= 2.1;
    amp *= 0.5;
  }
  return val / norm;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/**
 * Convert a single-channel Float32 height field [0..1] into a crisp Sobel tangent-space normal map.
 */
function buildNormalCanvasFromHeight(heightField, w, h, strength) {
  const nc = document.createElement('canvas');
  nc.width = w;
  nc.height = h;
  const nctx = nc.getContext('2d');
  const nimg = nctx.createImageData(w, h);
  const nd = nimg.data;

  for (let y = 0; y < h; y++) {
    const yU = y > 0 ? y - 1 : 0;
    const yD = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xL = (x - 1 + w) % w;
      const xR = (x + 1) % w;

      // Sobel 3x3 gradient for crisp diagonal crater/mountain edges
      const tl = heightField[yU * w + xL];
      const tc = heightField[yU * w + x];
      const tr = heightField[yU * w + xR];
      const ml = heightField[y * w + xL];
      const mr = heightField[y * w + xR];
      const bl = heightField[yD * w + xL];
      const bc = heightField[yD * w + x];
      const br = heightField[yD * w + xR];

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * w + x) * 4;
      nd[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      nd[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      nd[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }

  nctx.putImageData(nimg, 0, 0);
  return nc;
}

/**
 * Deterministic crater field in 3D sphere space so craters have real bowl floors + raised bright rims.
 */
function buildCraterList(seed, count) {
  const craters = [];
  for (let i = 0; i < count; i++) {
    const u = hash3(i, 1, 7, seed) * 2 - 1;
    const phi = hash3(i, 2, 13, seed) * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const cx = s * Math.cos(phi);
    const cy = u;
    const cz = s * Math.sin(phi);
    const radius = 0.045 + Math.pow(hash3(i, 3, 29, seed), 2.3) * 0.24;
    const depth = 0.16 + hash3(i, 4, 41, seed) * 0.34;
    const rayBright = hash3(i, 5, 59, seed) > 0.72 ? 0.12 : 0;
    craters.push({ cx, cy, cz, radius, depth, rayBright });
  }
  return craters;
}

const MERCURY_CRATERS = buildCraterList(101, 46);
const MOON_CRATERS = buildCraterList(207, 54);
const MARS_CRATERS = buildCraterList(313, 30);

function sampleCraters(sx, sy, sz, list) {
  let heightDelta = 0;
  let ejecta = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const dot = sx * c.cx + sy * c.cy + sz * c.cz;
    if (dot < 0.86) continue;
    const dist = Math.sqrt(Math.max(0, 2 - 2 * dot)) / c.radius;
    if (dist < 1.55) {
      if (dist < 0.78) {
        // Concave crater bowl
        const bowl = 1 - (dist / 0.78) ** 2;
        heightDelta -= bowl * c.depth;
        if (dist < 0.14 && c.radius > 0.15) heightDelta += (1 - dist / 0.14) * c.depth * 0.32;
      } else if (dist < 1.05) {
        // Raised crater rim
        const rimT = 1 - Math.abs((dist - 0.9) / 0.15);
        heightDelta += Math.max(0, rimT) * c.depth * 0.45;
        ejecta = Math.max(ejecta, Math.max(0, rimT) * (0.28 + c.rayBright));
      } else {
        // Outer ejecta slope
        const fall = 1 - (dist - 1.05) / 0.5;
        heightDelta += fall * c.depth * 0.1;
        if (c.rayBright > 0) ejecta = Math.max(ejecta, fall * c.rayBright * 0.85);
      }
    }
  }
  return { heightDelta, ejecta };
}

/**
 * Generate seamless equirectangular PBR maps for a given celestial body.
 * Returns { map, normalMap, roughnessMap, nightMap }.
 */
export function createSeamlessPlanetMaps(kind, w, h, maxAniso = 8) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;

  const needsNormal = kind === 'mercury' || kind === 'mars' || kind === 'earth' || kind === 'moon' || kind === 'venus';
  const needsRough = kind === 'earth' || kind === 'mars' || kind === 'mercury' || kind === 'moon';
  const needsNight = kind === 'earth';

  const heightField = needsNormal ? new Float32Array(w * h) : null;
  const roughCanvas = needsRough ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : null;
  const roughImg = roughCanvas ? roughCanvas.getContext('2d').createImageData(w, h) : null;
  const rd = roughImg?.data;

  const nightCanvas = needsNight ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : null;
  const nightImg = nightCanvas ? nightCanvas.getContext('2d').createImageData(w, h) : null;
  const nd = nightImg?.data;

  const isHiRes = w >= 1536;
  const oct = isHiRes ? 6 : 5;

  for (let y = 0; y < h; y++) {
    const theta = (y / (h - 1)) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const lat = Math.abs(cosT);

    for (let x = 0; x < w; x++) {
      const phi = (x / w) * Math.PI * 2;
      const sx = sinT * Math.cos(phi);
      const sy = cosT;
      const sz = sinT * Math.sin(phi);
      const pIdx = y * w + x;
      const idx = pIdx * 4;

      let r = 128;
      let g = 128;
      let b = 128;
      let a = 255;
      let height = 0.5;
      let rough = 215;
      let nr = 0;
      let ng = 0;
      let nb = 0;

      if (kind === 'mercury' || kind === 'moon') {
        const isMoon = kind === 'moon';
        const seed = isMoon ? 21 : 11;
        const base = fbm3(sx * 3.1, sy * 3.1, sz * 3.1, seed, oct);
        const ridges = ridged3(sx * 5.8, sy * 5.8, sz * 5.8, seed + 19, 4);
        const micro = noise3(sx * 28, sy * 28, sz * 28, seed + 43) * 0.1;
        const cr = sampleCraters(sx, sy, sz, isMoon ? MOON_CRATERS : MERCURY_CRATERS);
        const maria = isMoon ? smoothstep(0.42, 0.56, fbm3(sx * 2.1, sy * 2.1, sz * 2.1, 211, 4)) : 1;
        height = Math.max(0.02, Math.min(1, base * 0.68 + ridges * 0.16 + cr.heightDelta * 0.8 + micro + 0.12));

        const shade = Math.max(0.14, Math.min(1.06, (height * (isMoon ? 0.56 + maria * 0.44 : 0.92)) + cr.ejecta + 0.08));
        if (isMoon) {
          r = shade * 214;
          g = shade * 216;
          b = shade * 224;
          rough = maria < 0.5 ? 236 : 212;
        } else {
          // Subtle warm silicate / cool gray mineral variation across Mercury
          const warm = noise3(sx * 4.5, sy * 4.5, sz * 4.5, 409) * 18;
          r = shade * (186 + warm);
          g = shade * (174 + warm * 0.45);
          b = shade * (162 - warm * 0.25);
          rough = 224 - cr.ejecta * 55;
        }
      } else if (kind === 'venus') {
        const warp = fbm3(sx * 2.0, sy * 2.8, sz * 2.0, 31, 4);
        const chevron = sy * 4.6 + Math.abs(sx) * 0.45 + warp * 1.65;
        const swirl = fbm3(sx * 2.6 + warp * 1.35, chevron, sz * 2.6 - warp * 1.25, 37, oct);
        const fine = fbm3(sx * 7.2 + swirl * 0.8, sy * 10.5, sz * 7.2 - swirl * 0.8, 49, 4);
        const t = Math.max(0, Math.min(1, swirl * 0.72 + fine * 0.28));
        height = t * 0.65 + 0.2;
        r = mix(178, 248, t);
        g = mix(118, 214, t);
        b = mix(58, 138, Math.pow(t, 1.3));
      } else if (kind === 'earth') {
        const warp = fbm3(sx * 1.8, sy * 1.8, sz * 1.8, 51, 3) * 0.22;
        const cont = fbm3(sx * 2.25 + warp, sy * 2.25 - warp * 0.4, sz * 2.25 + warp * 0.6, 55, oct);
        const mountains = ridged3(sx * 8.2, sy * 8.2, sz * 8.2, 63, 4);
        const detail = fbm3(sx * 14.0, sy * 14.0, sz * 14.0, 67, 4);
        const moisture = fbm3(sx * 3.4, sy * 3.4, sz * 3.4, 71, 4);

        const polarEdge = 0.855 - cont * 0.085 + detail * 0.025;
        if (lat > polarEdge) {
          // Polar ice caps with subtle glacial blue tint
          const glacial = smoothstep(polarEdge, polarEdge + 0.06, lat);
          r = mix(212, 242, glacial);
          g = mix(228, 248, glacial);
          b = mix(244, 255, glacial);
          height = 0.62 + detail * 0.08;
          rough = 152;
        } else if (cont > 0.502) {
          // Land biomes: coastal plain -> tropical forest -> temperate -> arid desert -> alpine rock -> snow
          const rawElev = (cont - 0.502) * 3.35;
          const elev = Math.max(0, Math.min(1, rawElev * 0.72 + mountains * 0.42 * smoothstep(0.06, 0.36, rawElev)));
          const subtropical = Math.exp(-Math.pow((lat - 0.32) / 0.16, 2));
          const desert = smoothstep(0.32, 0.68, subtropical * (1.15 - moisture));
          const forest = smoothstep(0.42, 0.72, moisture) * (1 - desert * 0.85);
          const alpine = smoothstep(0.56, 0.82, elev);
          const snow = smoothstep(0.76, 0.92, elev + lat * 0.12);

          // Base lush green / olive grassland
          r = mix(64, 34, forest) + detail * 18;
          g = mix(118, 96, forest) + detail * 16 - lat * 18;
          b = mix(48, 36, forest) + detail * 10;

          // Desert belt (Sahara / Outback style)
          r = mix(r, 198 + detail * 28, desert);
          g = mix(g, 162 + detail * 22, desert);
          b = mix(b, 108 + detail * 16, desert);

          // Mountain rock ridges
          r = mix(r, 126 + detail * 20, alpine);
          g = mix(g, 118 + detail * 18, alpine);
          b = mix(b, 112 + detail * 18, alpine);

          // High-peak snow
          r = mix(r, 240, snow);
          g = mix(g, 245, snow);
          b = mix(b, 252, snow);

          // Subtle coastal beach tint right above sea level
          const coast = 1 - smoothstep(0, 0.032, rawElev);
          r = mix(r, 168, coast * 0.45);
          g = mix(g, 158, coast * 0.45);
          b = mix(b, 116, coast * 0.45);

          height = 0.51 + elev * 0.49;
          rough = mix(228, 175, snow);

          // Night-side city lights cluster near low-elevation coasts & temperate zones
          const coastPop = smoothstep(0.0, 0.06, rawElev) * (1 - smoothstep(0.28, 0.56, rawElev));
          const tempBand = 1 - smoothstep(0.68, 0.84, lat);
          const cityNoise = fbm3(sx * 18.0, sy * 18.0, sz * 18.0, 911, 3);
          const urbanSparks = noise3(sx * 54.0, sy * 54.0, sz * 54.0, 977);
          const cityIntensity =
            smoothstep(0.58, 0.78, cityNoise) *
            smoothstep(0.55, 0.88, urbanSparks) *
            (0.45 + coastPop * 0.85) *
            tempBand *
            (1 - desert * 0.65);
          if (cityIntensity > 0.04) {
            const cGlow = Math.min(1, cityIntensity * 1.9);
            nr = 255 * cGlow;
            ng = mix(155, 224, urbanSparks) * cGlow;
            nb = mix(65, 130, urbanSparks) * cGlow;
          }
        } else {
          // Ocean: turquoise continental shelves transitioning smoothly into deep sapphire abyss
          const depthT = smoothstep(0.24, 0.502, cont);
          const shelf = smoothstep(0.455, 0.502, cont);
          r = mix(4, 14, depthT) + shelf * 22;
          g = mix(18, 62, depthT) + shelf * 78;
          b = mix(58, 138, depthT) + shelf * 62;
          height = 0.46 + detail * 0.015;
          rough = 46; // Crisp sunlight specular glint over oceans
        }
      } else if (kind === 'clouds') {
        const warp = fbm3(sx * 2.2, sy * 2.2, sz * 2.2, 73, 4);
        const swirl = fbm3(sx * 3.8 + warp * 1.35, sy * 4.5 - warp * 0.35, sz * 3.8 - warp * 1.15, 79, oct);
        const wisps = fbm3(sx * 11.0 + swirl * 0.7, sy * 11.0, sz * 11.0 - swirl * 0.7, 83, 4);
        const cl = swirl * 0.72 + wisps * 0.28;
        r = 252;
        g = 253;
        b = 255;
        a = cl > 0.505 ? clampByte(smoothstep(0.505, 0.77, cl) * 238) : 0;
      } else if (kind === 'mars') {
        const terrain = fbm3(sx * 2.7, sy * 2.7, sz * 2.7, 88, oct);
        const basalt = fbm3(sx * 5.8, sy * 5.8, sz * 5.8, 93, 4);
        const ridges = ridged3(sx * 9.5, sy * 9.5, sz * 9.5, 97, 3);
        const cr = sampleCraters(sx, sy, sz, MARS_CRATERS);
        // Subtle equatorial Valles Marineris canyon scar
        const canyon =
          Math.exp(-Math.pow((sy + 0.14) / 0.042, 2)) *
          Math.exp(-Math.pow(sx - 0.32, 2) / 0.16) *
          (sz > 0 ? 1 : 0) *
          0.36;

        const polarEdge = 0.895 - terrain * 0.045;
        if (lat > polarEdge) {
          r = 242;
          g = 236;
          b = 228;
          height = 0.68;
          rough = 175;
        } else {
          height = Math.max(0.05, Math.min(1, terrain * 0.68 + ridges * 0.16 + cr.heightDelta * 0.65 - canyon + 0.16));
          const dust = Math.max(0, Math.min(1, terrain * 0.65 + (1 - basalt) * 0.35));
          const darkRegion = smoothstep(0.46, 0.72, basalt) * 0.52;
          r = mix(198, 98, darkRegion) + (dust - 0.5) * 65 - canyon * 95;
          g = mix(94, 48, darkRegion) + (dust - 0.5) * 34 - canyon * 48;
          b = mix(54, 34, darkRegion) + (dust - 0.5) * 20 - canyon * 28;
          rough = 236 - darkRegion * 20;
        }
      } else if (kind === 'jupiter') {
        // Multi-scale turbulent zonal jet streams + festoons + Great Red Spot vortex
        const shear = fbm3(sx * 3.8, sy * 9.0, sz * 3.8, 99, 5);
        const turb = (shear - 0.5) * 0.155;
        const fineTurb = (fbm3(sx * 10.5 + turb * 5, sy * 16.0, sz * 10.5 - turb * 5, 107, 4) - 0.5) * 0.048;
        const yy = sy + turb + fineTurb;

        const b1 = Math.sin(yy * Math.PI * 10.5);
        const b2 = Math.cos(yy * Math.PI * 21.0 + shear * 2.2) * 0.38;
        const b3 = Math.sin(yy * Math.PI * 42.0) * 0.12;
        const zone = Math.max(0, Math.min(1, (b1 * 0.65 + b2 + b3) * 0.5 + 0.5));

        // Alternate ivory zones, terracotta belts, and subtle slate-blue polar bands
        const polar = smoothstep(0.68, 0.96, lat);
        r = mix(148, 240, zone);
        g = mix(98, 224, zone);
        b = mix(68, 198, zone);

        // Warm ochre mid-belt accent
        const midBelt = Math.exp(-Math.pow((sy - 0.18) / 0.11, 2));
        r = mix(r, 186, midBelt * 0.35);
        g = mix(g, 118, midBelt * 0.35);
        b = mix(b, 80, midBelt * 0.35);

        // Cool dusty blue-gray poles
        r = mix(r, 134, polar * 0.6);
        g = mix(g, 138, polar * 0.6);
        b = mix(b, 148, polar * 0.6);

        // Great Red Spot with swirling inner eye & pale collar
        const sdx = sx - 0.78;
        const sdy = (sy + 0.28) * 1.95;
        const sdz = sz - 0.52;
        const spotDist = Math.hypot(sdx, sdy, sdz);
        if (spotDist < 0.29) {
          const st = 1 - spotDist / 0.29;
          const angle = Math.atan2(sdy, sdx * 0.8 + sdz * 0.6) + st * 6.5;
          const swirlRing = 0.5 + 0.5 * Math.sin(st * 16 + angle);
          if (spotDist > 0.22) {
            const collar = smoothstep(0.29, 0.22, spotDist);
            r = mix(r, 236, collar * 0.55);
            g = mix(g, 224, collar * 0.55);
            b = mix(b, 206, collar * 0.55);
          } else {
            const red = smoothstep(0.22, 0.04, spotDist);
            r = mix(r, 206 + swirlRing * 32, red);
            g = mix(g, 84 + swirlRing * 36 - (1 - st) * 12, red);
            b = mix(b, 52 + swirlRing * 22, red);
          }
        }
      } else if (kind === 'saturn') {
        const shear = fbm3(sx * 2.8, sy * 7.5, sz * 2.8, 111, 4);
        const yy = sy + (shear - 0.5) * 0.045;
        const band = Math.sin(yy * Math.PI * 14.5) * 0.5 + 0.5;
        const microBand = Math.cos(yy * Math.PI * 36.0) * 0.5 + 0.5;
        const t = band * 0.72 + microBand * 0.28;
        const northPole = smoothstep(0.76, 0.96, sy);
        const southPole = smoothstep(0.78, 0.96, -sy);

        // North polar subtle hexagonal vortex shading
        const hexAngle = Math.atan2(sz, sx);
        const hexWave = 1 + Math.cos(hexAngle * 6) * 0.035;
        const inHex = smoothstep(0.84, 0.91, sy * hexWave);

        r = mix(184, 242, t);
        g = mix(162, 222, t);
        b = mix(116, 174, t);

        // Polar dusty slate-cyan tint (Cassini true-color look)
        r = mix(r, 124, Math.max(northPole * 0.62, southPole * 0.42));
        g = mix(g, 138, Math.max(northPole * 0.56, southPole * 0.36));
        b = mix(b, 146, Math.max(northPole * 0.5, southPole * 0.3));
        r = mix(r, 98, inHex * 0.45);
        g = mix(g, 122, inHex * 0.42);
        b = mix(b, 138, inHex * 0.38);
      } else if (kind === 'uranus') {
        const haze = fbm3(sx * 2.8, sy * 5.2, sz * 2.8, 121, 4);
        const band = Math.sin(sy * Math.PI * 7.5) * 0.5 + 0.5;
        const polarHood = smoothstep(0.58, 0.95, sy);
        r = mix(112, 162, band * 0.6 + haze * 0.4) + polarHood * 36;
        g = mix(206, 232, band * 0.6 + haze * 0.4) + polarHood * 18;
        b = mix(218, 242, band * 0.6 + haze * 0.4) + polarHood * 10;
      } else if (kind === 'neptune') {
        const storm = fbm3(sx * 3.4, sy * 7.2, sz * 3.4, 133, oct);
        const band = Math.sin((sy + (storm - 0.5) * 0.095) * Math.PI * 10.5) * 0.5 + 0.5;
        const cirrus = smoothstep(0.66, 0.84, fbm3(sx * 5.5, sy * 16.0, sz * 5.5, 149, 4));
        const dSpot = Math.hypot(sx + 0.62, (sy + 0.22) * 1.9, sz - 0.66);
        const darkSpot = dSpot < 0.22 ? smoothstep(0.22, 0.06, dSpot) : 0;
        const companion = dSpot > 0.16 && dSpot < 0.26 && sy < -0.22 ? smoothstep(0.26, 0.18, dSpot) : 0;

        r = mix(24, 62, band) + cirrus * 105 - darkSpot * 18 + companion * 95;
        g = mix(58, 128, band) + cirrus * 115 - darkSpot * 28 + companion * 102;
        b = mix(172, 238, band) + cirrus * 32 - darkSpot * 42 + companion * 28;
      }

      d[idx] = clampByte(r);
      d[idx + 1] = clampByte(g);
      d[idx + 2] = clampByte(b);
      d[idx + 3] = a;

      if (heightField) heightField[pIdx] = height;
      if (rd) {
        const rv = clampByte(rough);
        rd[idx] = rv;
        rd[idx + 1] = rv;
        rd[idx + 2] = rv;
        rd[idx + 3] = 255;
      }
      if (nd) {
        nd[idx] = clampByte(nr);
        nd[idx + 1] = clampByte(ng);
        nd[idx + 2] = clampByte(nb);
        nd[idx + 3] = 255;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;

  let normalMap = null;
  if (heightField) {
    const strength = kind === 'mercury' || kind === 'moon' ? 4.8 : kind === 'mars' ? 3.8 : kind === 'earth' ? 3.2 : 1.4;
    const normalCanvas = buildNormalCanvasFromHeight(heightField, w, h, strength);
    normalMap = new THREE.CanvasTexture(normalCanvas);
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.anisotropy = maxAniso;
  }

  let roughnessMap = null;
  if (roughCanvas) {
    roughCanvas.getContext('2d').putImageData(roughImg, 0, 0);
    roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.anisotropy = maxAniso;
  }

  let nightMap = null;
  if (nightCanvas) {
    nightCanvas.getContext('2d').putImageData(nightImg, 0, 0);
    nightMap = new THREE.CanvasTexture(nightCanvas);
    nightMap.colorSpace = THREE.SRGBColorSpace;
    nightMap.wrapS = THREE.RepeatWrapping;
    nightMap.anisotropy = maxAniso;
  }

  return { map, normalMap, roughnessMap, nightMap };
}

/** High-resolution 2048px Saturn radial ring texture with C/B/Cassini/A/Encke/F structure. */
export function createSaturnRingTexture(w = 2048) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = 8;
  const ctx = c.getContext('2d');
  for (let x = 0; x < w; x++) {
    const t = x / w;
    let alpha = 0;
    let r = 216;
    let g = 198;
    let b = 160;

    if (t > 0.03 && t < 0.985) {
      const micro = Math.sin(t * 320) * 0.1 + Math.cos(t * 112) * 0.12 + Math.sin(t * 640) * 0.05;
      if (t < 0.22) {
        // C-Ring (translucent dusky inner crepe ring)
        alpha = Math.max(0.05, Math.min(0.36, (t - 0.03) * 1.65 + micro * 0.4));
        r = 158;
        g = 148;
        b = 132;
      } else if (t < 0.605) {
        // B-Ring (brightest, densest icy ring)
        alpha = Math.max(0.45, Math.min(0.98, 0.86 + micro * 0.85));
        const warm = Math.sin(t * 95) * 14;
        r = 228 + warm;
        g = 210 + warm * 0.7;
        b = 168 + warm * 0.3;
      } else if (t < 0.662) {
        // Cassini Division (sharp dark gap)
        alpha = t > 0.615 && t < 0.652 ? 0.025 : 0.16;
        r = 95;
        g = 90;
        b = 84;
      } else if (t < 0.854) {
        // A-Ring
        alpha = Math.max(0.32, Math.min(0.8, 0.62 + micro * 0.75));
        r = 204;
        g = 194;
        b = 172;
      } else if (t < 0.868) {
        // Encke Gap
        alpha = 0.04;
      } else if (t < 0.915) {
        // Outer A-Ring
        alpha = Math.max(0.28, Math.min(0.72, 0.56 + micro * 0.65));
        r = 198;
        g = 188;
        b = 168;
      } else if (t > 0.945 && t < 0.96) {
        // Delicate braided F-Ring
        alpha = 0.34;
        r = 220;
        g = 212;
        b = 196;
      }
    }

    ctx.fillStyle = `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/** Delicate multi-ring icy texture for Uranus (tilted 98° on its side). */
export function createUranusRingTexture(w = 512) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = 4;
  const ctx = c.getContext('2d');
  const bands = [
    [0.14, 0.16, 0.2],
    [0.29, 0.31, 0.22],
    [0.44, 0.46, 0.26],
    [0.58, 0.60, 0.28],
    [0.72, 0.745, 0.34],
    [0.86, 0.92, 0.52], // Epsilon ring
  ];
  for (let x = 0; x < w; x++) {
    const t = x / w;
    let alpha = 0;
    for (const [lo, hi, peak] of bands) {
      if (t >= lo && t <= hi) {
        const mid = (lo + hi) * 0.5;
        const dist = Math.abs(t - mid) / ((hi - lo) * 0.5);
        alpha = Math.max(alpha, peak * (1 - dist * dist));
      }
    }
    ctx.fillStyle = `rgba(182, 236, 248, ${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Multi-stop 512x512 radial solar glow texture. */
export function createSunGlowTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const half = size / 2;
  const g = ctx.createRadialGradient(half, half, 12, half, half, half);
  g.addColorStop(0.0, 'rgba(255, 254, 240, 1.0)');
  g.addColorStop(0.14, 'rgba(255, 224, 130, 0.88)');
  g.addColorStop(0.32, 'rgba(255, 162, 48, 0.42)');
  g.addColorStop(0.58, 'rgba(234, 88, 12, 0.14)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Subtle horizontal anamorphic solar flare streak texture. */
export function createLensFlareStreakTexture() {
  const w = 512;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const gx = ctx.createLinearGradient(0, 0, w, 0);
  gx.addColorStop(0.0, 'rgba(255, 200, 120, 0)');
  gx.addColorStop(0.35, 'rgba(255, 210, 140, 0.12)');
  gx.addColorStop(0.5, 'rgba(255, 248, 225, 0.55)');
  gx.addColorStop(0.65, 'rgba(255, 210, 140, 0.12)');
  gx.addColorStop(1.0, 'rgba(255, 200, 120, 0)');
  ctx.fillStyle = gx;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'destination-in';
  const gy = ctx.createLinearGradient(0, 0, 0, h);
  gy.addColorStop(0.0, 'rgba(0,0,0,0)');
  gy.addColorStop(0.45, 'rgba(0,0,0,0.85)');
  gy.addColorStop(0.5, 'rgba(0,0,0,1)');
  gy.addColorStop(0.55, 'rgba(0,0,0,0.85)');
  gy.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = gy;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft circular bokeh pinpoint texture for crisp non-blocky stars. */
export function createStarSpriteTexture() {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.24, 'rgba(255, 255, 255, 0.85)');
  g.addColorStop(0.55, 'rgba(215, 232, 255, 0.25)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Craggy displaced rock geometry for realistic asteroids up close. */
export function createAsteroidGeometry() {
  const geo = new THREE.IcosahedronGeometry(0.09, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = fbm3(x * 16 + 4, y * 16 - 2, z * 16 + 7, 607, 3);
    const scale = 0.68 + n * 0.62;
    pos.setXYZ(i, x * scale, y * scale, z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}
