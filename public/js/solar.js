// 3D Solar System module: procedural seamless planets, Sun plasma shader, Saturn shadow rings, raycast hit-spheres & hover feedback.
import * as THREE from '/vendor/three/three.module.js';
import { getPlanetById, PLANET_REGISTRY } from '/config/planets.js';
import { getSettings, subscribeSettings, updateSettings } from './settings.js';
import { subscribeTheme } from './theme.js';

// Derive orbiting planet specs directly from config/planets.js (single source of truth).
const PLANET_SPECS = PLANET_REGISTRY.filter((p) => p.orbit && p.id !== 'sun' && p.id !== 'asteroid_belt').map((p) => ({
  id: p.id,
  name: p.name,
  kind: p.kind,
  icon: p.icon,
  accentColor: p.accentColor,
  functionTitle: p.functionTitle,
  comingSoon: p.comingSoon,
  hasWorkspace: p.hasWorkspace,
  r: p.orbit.r,
  dist: p.orbit.dist,
  speed: p.orbit.speed,
  tilt: p.orbit.tilt,
  inc: p.orbit.inc,
  atmo: p.orbit.atmo,
  atmoI: p.orbit.atmoI,
  moon: p.orbit.moon,
  clouds: p.orbit.clouds,
  ring: p.orbit.ring,
  thinRing: p.orbit.thinRing,
  size: p.facts.size,
  sunDist: p.facts.sunDist,
  dayLength: p.facts.dayLength,
  moons: p.facts.moons,
  fact: p.facts.funFact,
}));

function hash3(ix, iy, iz, seed) {
  let n = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1597334677) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise3(x, y, z, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const n000 = hash3(ix, iy, iz, seed), n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed), n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed), n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed), n111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  const nx00 = n000 + (n100 - n000) * ux, nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux, nx11 = n011 + (n111 - n011) * ux;
  return (nx00 + (nx10 - nx00) * uy) * (1 - uz) + (nx01 + (nx11 - nx01) * uy) * uz;
}

function fbm3(x, y, z, seed, octaves = 4) {
  let val = 0, amp = 0.5, freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise3(x * freq, y * freq, z * freq, seed + i * 31);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

function createSeamlessPlanetMaps(kind, w, h, maxAniso) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;

  const needsRough = kind === 'earth';
  const needsBump = kind === 'mercury' || kind === 'mars' || kind === 'earth' || kind === 'moon';
  const roughCanvas = needsRough ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : null;
  const bumpCanvas = needsBump ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : null;
  const roughImg = roughCanvas ? roughCanvas.getContext('2d').createImageData(w, h) : null;
  const bumpImg = bumpCanvas ? bumpCanvas.getContext('2d').createImageData(w, h) : null;
  const rd = roughImg?.data;
  const bd = bumpImg?.data;

  for (let y = 0; y < h; y++) {
    const theta = (y / (h - 1)) * Math.PI;
    const sinT = Math.sin(theta), cosT = Math.cos(theta), lat = Math.abs(cosT);
    for (let x = 0; x < w; x++) {
      const phi = (x / w) * Math.PI * 2;
      const sx = sinT * Math.cos(phi), sy = cosT, sz = sinT * Math.sin(phi);
      const idx = (y * w + x) * 4;
      let r = 128, g = 128, b = 128, a = 255, bump = 128, rough = 200;

      if (kind === 'mercury' || kind === 'moon') {
        const seed = kind === 'moon' ? 21 : 11;
        const base = fbm3(sx * 3.4, sy * 3.4, sz * 3.4, seed, 5);
        const craters = Math.pow(noise3(sx * 11, sy * 11, sz * 11, seed + 9), 3) * 0.42;
        const micro = noise3(sx * 24, sy * 24, sz * 24, seed + 17) * 0.12;
        const shade = Math.max(0.16, Math.min(1, base * 0.88 - craters + micro + 0.18));
        r = Math.floor(shade * (kind === 'moon' ? 218 : 182));
        g = Math.floor(shade * (kind === 'moon' ? 218 : 172));
        b = Math.floor(shade * (kind === 'moon' ? 224 : 164));
        bump = Math.floor(Math.max(0, Math.min(255, shade * 255)));
      } else if (kind === 'venus') {
        const warp = fbm3(sx * 2.2, sy * 3.0, sz * 2.2, 31, 4);
        const swirl = fbm3(sx * 2.5 + warp * 1.4, sy * 5.0, sz * 2.5 - warp * 1.1, 37, 4);
        r = Math.floor(192 + swirl * 60);
        g = Math.floor(142 + swirl * 62);
        b = Math.floor(72 + swirl * 48);
      } else if (kind === 'earth') {
        const cont = fbm3(sx * 2.4, sy * 2.4, sz * 2.4, 55, 5);
        const detail = fbm3(sx * 9.0, sy * 9.0, sz * 9.0, 61, 3);
        if (lat > 0.87 - cont * 0.09) {
          r = 240; g = 247; b = 255; bump = 175; rough = 165;
        } else if (cont > 0.505) {
          const elev = (cont - 0.505) * 3.4 + detail * 0.25;
          const arid = Math.max(0, 1 - Math.abs(lat - 0.32) * 3.6) * detail;
          r = Math.floor(38 + elev * 95 + arid * 68);
          g = Math.floor(108 + elev * 44 + arid * 22 - lat * 26);
          b = Math.floor(42 + elev * 28 + arid * 12);
          bump = Math.floor(Math.min(255, 130 + elev * 95)); rough = 228;
        } else {
          const depth = cont / 0.505;
          r = Math.floor(8 + depth * 22);
          g = Math.floor(38 + depth * 72);
          b = Math.floor(108 + depth * 102);
          bump = 115; rough = 52;
        }
      } else if (kind === 'clouds') {
        const warp = fbm3(sx * 2.5, sy * 2.5, sz * 2.5, 73, 3);
        const cl = fbm3(sx * 4.2 + warp, sy * 4.8, sz * 4.2 - warp, 79, 4);
        r = 255; g = 255; b = 255;
        a = cl > 0.52 ? Math.min(230, Math.floor((cl - 0.52) * 520)) : 0;
      } else if (kind === 'mars') {
        const terrain = fbm3(sx * 3.0, sy * 3.0, sz * 3.0, 88, 5);
        const darkPlains = fbm3(sx * 6.5, sy * 6.5, sz * 6.5, 93, 3);
        if (lat > 0.90 - terrain * 0.04) { r = 242; g = 236; b = 230; bump = 180; }
        else {
          const dust = terrain * 0.8 + darkPlains * 0.25;
          r = Math.floor(136 + dust * 102); g = Math.floor(54 + dust * 52); b = Math.floor(32 + dust * 30);
          bump = Math.floor(Math.min(255, 80 + dust * 155));
        }
      } else if (kind === 'jupiter') {
        const turb = fbm3(sx * 3.5, sy * 7.5, sz * 3.5, 99, 4) * 0.14;
        const bands = Math.sin((sy + turb) * Math.PI * 10);
        const fine = Math.cos((sy * 2.2 + turb * 1.6) * Math.PI * 12) * 0.4;
        const spotDist = Math.hypot(sx - 0.82, (sy + 0.28) * 1.6, sz - 0.48);
        if (spotDist < 0.24) {
          const rim = 1 - spotDist / 0.24;
          r = Math.floor(185 + rim * 45); g = Math.floor(82 + rim * 20); b = Math.floor(52 + rim * 12);
        } else {
          const vMix = bands * 0.7 + fine * 0.3;
          r = Math.floor(194 + vMix * 46); g = Math.floor(152 + vMix * 42); b = Math.floor(112 + vMix * 32);
        }
      } else if (kind === 'saturn') {
        const turb = fbm3(sx * 2.8, sy * 6.0, sz * 2.8, 111, 3) * 0.05;
        const band = Math.sin((sy + turb) * Math.PI * 13);
        r = Math.floor(216 + band * 26); g = Math.floor(190 + band * 24); b = Math.floor(134 + band * 20);
      } else if (kind === 'uranus') {
        const haze = fbm3(sx * 2.5, sy * 5.0, sz * 2.5, 121, 3) * 12;
        const band = Math.sin(sy * Math.PI * 6) * 10 + haze;
        r = Math.floor(124 + band); g = Math.floor(212 + band); b = Math.floor(225 + band);
      } else if (kind === 'neptune') {
        const storm = fbm3(sx * 3.5, sy * 6.5, sz * 3.5, 133, 4);
        const band = Math.sin((sy + storm * 0.08) * Math.PI * 9);
        r = Math.floor(38 + band * 16 + (storm > 0.68 ? 55 : 0));
        g = Math.floor(84 + band * 26 + (storm > 0.68 ? 65 : 0));
        b = Math.floor(204 + band * 34 + (storm > 0.68 ? 35 : 0));
      }

      d[idx] = Math.max(0, Math.min(255, r));
      d[idx + 1] = Math.max(0, Math.min(255, g));
      d[idx + 2] = Math.max(0, Math.min(255, b));
      d[idx + 3] = a;
      if (bd) { bd[idx] = bd[idx + 1] = bd[idx + 2] = bump; bd[idx + 3] = 255; }
      if (rd) { rd[idx] = rd[idx + 1] = rd[idx + 2] = rough; rd[idx + 3] = 255; }
    }
  }

  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  let bumpMap = null, roughnessMap = null;
  if (bumpCanvas) {
    bumpCanvas.getContext('2d').putImageData(bumpImg, 0, 0);
    bumpMap = new THREE.CanvasTexture(bumpCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;
  }
  if (roughCanvas) {
    roughCanvas.getContext('2d').putImageData(roughImg, 0, 0);
    roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
  }
  return { map, bumpMap, roughnessMap };
}

function createSaturnRingTexture() {
  const w = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = 16;
  const ctx = c.getContext('2d');
  for (let x = 0; x < w; x++) {
    const t = x / w;
    let alpha = 0;
    if (t > 0.05 && t < 0.97) {
      if (t > 0.605 && t < 0.66) alpha = 0.04;
      else if (t > 0.855 && t < 0.872) alpha = 0.12;
      else alpha = Math.max(0.1, Math.min(0.94, (t < 0.24 ? (t - 0.05) * 3.0 : 0.78) + Math.sin(t * 140) * 0.18 + Math.cos(t * 47) * 0.22));
    }
    const tone = Math.floor(204 + 34 * Math.sin(t * 65));
    ctx.fillStyle = `rgba(${tone}, ${tone - 16}, ${tone - 48}, ${alpha})`;
    ctx.fillRect(x, 0, 1, 16);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSunGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
  g.addColorStop(0, 'rgba(255, 252, 224, 1)');
  g.addColorStop(0.2, 'rgba(255, 198, 72, 0.75)');
  g.addColorStop(0.5, 'rgba(249, 115, 22, 0.24)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function initSolarSystem({ onAskAboutPlanet, onPlanetSelect, onPlanetClear, onTransitionDone } = {}) {
  const canvas = document.getElementById('solar-canvas');
  const labelsLayer = document.getElementById('solar-labels');
  const planetCard = document.getElementById('planet-card');
  const hoverTip = document.getElementById('planet-hover-tip');
  const transitionOverlay = document.getElementById('universe-transition');

  const isLowHardware = (navigator.hardwareConcurrency || 4) <= 4 || window.innerWidth <= 768;
  const initQ = getSettings().sceneQuality;
  const useLowTex = initQ === 'low' || (initQ === 'auto' && isLowHardware);
  const TEX_W = useLowTex ? 512 : 1024;
  const TEX_H = useLowTex ? 256 : 512;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !useLowTex, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x010308, 0.0018);

  const getResponsiveCameraConfig = () => {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (aspect < 0.75) return { fov: 62, radius: 68 };
    if (aspect < 1.1) return { fov: 56, radius: 58 };
    return { fov: 48, radius: 52 };
  };

  const initialCam = getResponsiveCameraConfig();
  const camera = new THREE.PerspectiveCamera(initialCam.fov, window.innerWidth / window.innerHeight, 0.1, 900);
  camera.position.set(0, 20, initialCam.radius);

  const hemiLight = new THREE.HemisphereLight(0x3b4d6b, 0x060912, 0.42);
  scene.add(hemiLight);
  scene.add(new THREE.PointLight(0xfff1d0, 4.8, 360, 0.65));

  // Starfield (up to 4000 stars, drawRange scales dynamically by quality)
  const MAX_STARS = 4000;
  const starPos = new Float32Array(MAX_STARS * 3);
  const starColors = new Float32Array(MAX_STARS * 3);
  const starPalette = [0xffffff, 0xbae6fd, 0xfef08a, 0xfed7aa, 0xc4b5fd].map((hex) => new THREE.Color(hex));
  for (let i = 0; i < MAX_STARS; i++) {
    const inBand = i < Math.floor(MAX_STARS * 0.45);
    const r = 130 + Math.random() * 320;
    const theta = Math.random() * Math.PI * 2;
    const phi = inBand ? Math.PI / 2 + (Math.random() - 0.5) * 0.36 : Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    const col = starPalette[i % starPalette.length];
    const bright = 0.55 + Math.random() * 0.45;
    starColors[i * 3] = col.r * bright;
    starColors[i * 3 + 1] = col.g * bright;
    starColors[i * 3 + 2] = col.b * bright;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const starMat = new THREE.PointsMaterial({ size: 0.65, vertexColors: true, transparent: true, opacity: 0.94 });
  const starField = new THREE.Points(starGeo, starMat);
  starField.rotation.z = 0.38;
  scene.add(starField);

  const solarGroup = new THREE.Group();
  scene.add(solarGroup);
  const unitSphereGeo = new THREE.SphereGeometry(1, useLowTex ? 40 : 64, useLowTex ? 40 : 64);

  const sunMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vObjPos; varying vec3 vNormal; varying vec3 vViewDir;
      void main() {
        vObjPos = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime; varying vec3 vObjPos; varying vec3 vNormal; varying vec3 vViewDir;
      float hash(vec3 p){ p=fract(p*0.3183099+vec3(0.1,0.2,0.3))*17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float noise(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.0-2.0*f); return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float fbm(vec3 p){ float v=0.0,a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p=p*2.03+vec3(1.7,9.2,4.1); a*=0.5; } return v; }
      void main(){
        vec3 p=vObjPos*4.2+vec3(uTime*0.07,-uTime*0.04,uTime*0.05);
        float q=fbm(p), cells=fbm(p*1.9+vec3(q*1.8)), spots=smoothstep(0.28,0.42,q);
        float heat=clamp(cells*0.95*spots+0.18,0.0,1.0), limb=pow(clamp(dot(vNormal,vViewDir),0.0,1.0),0.5);
        vec3 col=mix(vec3(0.55,0.12,0.02),vec3(1.0,0.48,0.06),smoothstep(0.15,0.55,heat));
        col=mix(col,vec3(1.0,0.96,0.78),smoothstep(0.58,0.95,heat))*(0.45+0.75*limb);
        gl_FragColor=vec4(col,1.0);
      }
    `,
  });
  const sunMesh = new THREE.Mesh(unitSphereGeo, sunMat);
  sunMesh.scale.setScalar(3.8);
  solarGroup.add(sunMesh);

  const corona = new THREE.Mesh(unitSphereGeo, new THREE.ShaderMaterial({
    uniforms: { glowColor: { value: new THREE.Color(0xff9d2e) } },
    vertexShader: `varying vec3 vN;varying vec3 vV;void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `uniform vec3 glowColor;varying vec3 vN;varying vec3 vV;void main(){float r=pow(max(0.0,0.86-dot(vN,vV)),2.3);gl_FragColor=vec4(glowColor,r*0.88);}`,
    transparent: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false,
  }));
  corona.scale.setScalar(4.95);
  solarGroup.add(corona);

  const sunGlowTex = createSunGlowTexture();
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunGlowTex, color: 0xffd27d, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  sunSprite.scale.set(17.5, 17.5, 1);
  solarGroup.add(sunSprite);

  // Shared invisible hit-collider material & additive hover halo ring
  const hitColliderMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  const hitTargets = [];

  const sunHitMesh = new THREE.Mesh(unitSphereGeo, hitColliderMat);
  sunHitMesh.scale.setScalar(4.4);
  sunHitMesh.userData = { planetId: 'sun', hoverRadius: 4.2 };
  solarGroup.add(sunHitMesh);
  hitTargets.push(sunHitMesh);

  const hoverHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunGlowTex,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  solarGroup.add(hoverHalo);

  const ringTex = createSaturnRingTexture();
  const moonMaps = createSeamlessPlanetMaps('moon', 256, 128, maxAniso);
  const cloudMaps = createSeamlessPlanetMaps('clouds', TEX_W, TEX_H, maxAniso);
  let saturnRingMat = null;
  let saturnMeshRef = null;
  const orbitMeshes = [];

  const planets = PLANET_SPECS.map((spec, idx) => {
    const orbitPlane = new THREE.Group();
    orbitPlane.rotation.x = spec.inc;
    solarGroup.add(orbitPlane);

    const orbit = new THREE.Mesh(
      new THREE.RingGeometry(spec.dist - 0.026, spec.dist + 0.026, 140),
      new THREE.MeshBasicMaterial({ color: 0x64748b, side: THREE.DoubleSide, transparent: true, opacity: 0.22 })
    );
    orbit.rotation.x = Math.PI / 2;
    orbitPlane.add(orbit);
    orbitMeshes.push(orbit);

    const pivot = new THREE.Group();
    pivot.rotation.y = idx * 1.15;
    orbitPlane.add(pivot);

    const maps = createSeamlessPlanetMaps(spec.kind, TEX_W, TEX_H, maxAniso);
    const mesh = new THREE.Mesh(unitSphereGeo, new THREE.MeshStandardMaterial({
      map: maps.map, bumpMap: maps.bumpMap || maps.map,
      bumpScale: spec.kind === 'mercury' || spec.kind === 'mars' ? 0.045 : 0.014,
      roughnessMap: maps.roughnessMap || null,
      roughness: spec.kind === 'earth' ? 0.95 : 0.78, metalness: 0.06,
      transparent: true,
      opacity: 1,
      emissive: new THREE.Color(spec.accentColor || '#38bdf8'),
      emissiveIntensity: 0,
    }));
    mesh.scale.setScalar(spec.r);
    mesh.position.x = spec.dist;
    mesh.rotation.z = spec.tilt;
    mesh.userData = { planetSpec: spec, planetId: spec.id };
    pivot.add(mesh);

    // Enlarged invisible touch/click collider sphere so small planets (e.g. Mercury) are effortless to select
    const hitMesh = new THREE.Mesh(unitSphereGeo, hitColliderMat);
    hitMesh.scale.setScalar(Math.max(spec.r * 1.8, 1.35));
    hitMesh.position.x = spec.dist;
    hitMesh.userData = { planetSpec: spec, planetId: spec.id, targetMesh: mesh, hoverRadius: spec.r };
    pivot.add(hitMesh);
    hitTargets.push(hitMesh);

    let cloudMesh = null;
    if (spec.clouds) {
      cloudMesh = new THREE.Mesh(unitSphereGeo, new THREE.MeshStandardMaterial({
        map: cloudMaps.map, transparent: true, opacity: 0.8, depthWrite: false, roughness: 0.95,
      }));
      cloudMesh.scale.setScalar(1.022);
      mesh.add(cloudMesh);
    }

    if (spec.atmo) {
      const atmo = new THREE.Mesh(unitSphereGeo, new THREE.ShaderMaterial({
        uniforms: { c: { value: new THREE.Color(spec.atmo) }, intensity: { value: spec.atmoI } },
        vertexShader: `varying vec3 vN;varying vec3 vV;void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,
        fragmentShader: `uniform vec3 c;uniform float intensity;varying vec3 vN;varying vec3 vV;void main(){float f=pow(max(0.0,0.74-dot(vN,vV)),2.6);gl_FragColor=vec4(c,f*intensity);}`,
        transparent: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false,
      }));
      atmo.scale.setScalar(1.075);
      mesh.add(atmo);
    }

    if (spec.ring) {
      const innerR = 1.38, outerR = 2.48;
      const ringGeo = new THREE.RingGeometry(innerR, outerR, 128, 1);
      const posAttr = ringGeo.attributes.position, uvAttr = ringGeo.attributes.uv;
      for (let i = 0; i < posAttr.count; i++) {
        uvAttr.setXY(i, (Math.hypot(posAttr.getX(i), posAttr.getY(i)) - innerR) / (outerR - innerR), 0.5);
      }
      saturnRingMat = new THREE.ShaderMaterial({
        uniforms: { uRingTex: { value: ringTex }, uPlanetPos: { value: new THREE.Vector3() }, uPlanetRadius: { value: spec.r } },
        vertexShader: `varying vec2 vUv;varying vec3 vWP;void main(){vUv=uv;vec4 wp=modelMatrix*vec4(position,1.0);vWP=wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}`,
        fragmentShader: `uniform sampler2D uRingTex;uniform vec3 uPlanetPos;uniform float uPlanetRadius;varying vec2 vUv;varying vec3 vWP;void main(){vec4 t=texture2D(uRingTex,vUv);if(t.a<0.02)discard;vec3 toSun=normalize(-vWP);vec3 oc=vWP-uPlanetPos;float b=dot(oc,toSun);float s=1.0;if(b<0.0){float d=length(oc-toSun*b);s=mix(0.14,1.0,smoothstep(uPlanetRadius*0.96,uPlanetRadius*1.06,d));}gl_FragColor=vec4(t.rgb*s,t.a*0.94);}`,
        side: THREE.DoubleSide, transparent: true, depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, saturnRingMat);
      ring.rotation.x = Math.PI / 2;
      mesh.add(ring);
      saturnMeshRef = mesh;
    }

    if (spec.thinRing) {
      const thin = new THREE.Mesh(
        new THREE.RingGeometry(1.45, 1.56, 72),
        new THREE.MeshBasicMaterial({ color: 0xa5f3fc, side: THREE.DoubleSide, transparent: true, opacity: 0.32 })
      );
      thin.rotation.x = Math.PI / 2;
      mesh.add(thin);
    }

    let moonPivot = null;
    if (spec.moon) {
      moonPivot = new THREE.Group();
      const moon = new THREE.Mesh(unitSphereGeo, new THREE.MeshStandardMaterial({ map: moonMaps.map, bumpMap: moonMaps.bumpMap || moonMaps.map, bumpScale: 0.03, roughness: 0.92 }));
      moon.scale.setScalar(0.24);
      moon.position.x = 1.95;
      moonPivot.add(moon);
      mesh.add(moonPivot);
    }

    // Create projected DOM label
    const labelChip = document.createElement('button');
    labelChip.type = 'button';
    labelChip.className = 'planet-label-chip';
    labelChip.textContent = `${spec.icon} ${spec.name}`;
    labelChip.setAttribute('aria-label', `${spec.name}: ${spec.functionTitle}`);
    labelChip.addEventListener('pointerdown', (e) => e.stopPropagation());
    labelChip.addEventListener('click', (e) => {
      e.stopPropagation();
      selectPlanetById(spec.id);
    });
    labelsLayer.appendChild(labelChip);

    return { spec, pivot, mesh, hitMesh, cloudMesh, moonPivot, labelChip };
  });

  // Asteroid Belt
  const MAX_ASTEROIDS = 1000;
  const asteroidMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9, metalness: 0.12 });
  const asteroidBelt = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(0.08, 0),
    asteroidMat,
    MAX_ASTEROIDS
  );
  const dummy = new THREE.Object3D();
  for (let i = 0; i < MAX_ASTEROIDS; i++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = 17.3 + Math.random() * 2.4;
    dummy.position.set(Math.cos(ang) * dist, (Math.random() - 0.5) * 0.72, Math.sin(ang) * dist);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const s = 0.45 + Math.random() * 1.4;
    dummy.scale.set(s, s * 0.8, s * 1.15);
    dummy.updateMatrix();
    asteroidBelt.setMatrixAt(i, dummy.matrix);
  }
  solarGroup.add(asteroidBelt);

  const beltHitMesh = new THREE.Mesh(new THREE.TorusGeometry(18.5, 1.35, 8, 64), hitColliderMat);
  beltHitMesh.rotation.x = Math.PI / 2;
  beltHitMesh.userData = { planetId: 'asteroid_belt', hoverRadius: 1.6 };
  solarGroup.add(beltHitMesh);
  hitTargets.push(beltHitMesh);

  let effectiveAutoQuality = isLowHardware ? 'low' : 'high';
  let exploreActive = false;

  function applySceneSettings(s = getSettings()) {
    const q = s.sceneQuality === 'auto' ? effectiveAutoQuality : s.sceneQuality;
    const dprCap = q === 'low' ? 1.0 : q === 'medium' ? 1.5 : 2.1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    renderer.setSize(window.innerWidth, window.innerHeight);

    const stars = q === 'low' ? 1200 : q === 'medium' ? 2400 : 4000;
    starGeo.setDrawRange(0, stars);

    const ast = q === 'low' ? 200 : q === 'medium' ? 550 : 1000;
    asteroidBelt.count = ast;
    asteroidBelt.visible = Boolean(s.showAsteroids);

    orbitMeshes.forEach((m) => { m.visible = Boolean(s.showOrbits); });
    labelsLayer.classList.toggle('hidden', !exploreActive || !s.showLabels);
  }

  subscribeSettings(applySceneSettings);
  applySceneSettings();

  // Live Theme + Night Mode adaptation without resetting camera or rebuilding geometries
  function applySolarTheme({ dataTheme, dataNight }) {
    const isLight = dataTheme === 'light';
    const nightDim = dataNight === 'high' ? 0.62 : dataNight === 'medium' ? 0.76 : dataNight === 'low' ? 0.88 : 1.0;

    // Sky/Space backdrop + Fog
    let bgHex = isLight ? 0xcbdcf7 : 0x010308;
    if (isLight && dataNight !== 'off') {
      bgHex = dataNight === 'high' ? 0xd0b792 : dataNight === 'medium' ? 0xdac6a8 : 0xe3d6c0;
    } else if (!isLight && dataNight !== 'off') {
      bgHex = dataNight === 'high' ? 0x120c06 : dataNight === 'medium' ? 0x0d0905 : 0x070503;
    }

    renderer.setClearColor(bgHex, 1);
    scene.fog.color.setHex(bgHex);
    scene.fog.density = isLight ? 0.0011 : 0.0018;

    // Ambient hemisphere & exposure + toned-down night glow
    hemiLight.color.setHex(isLight ? 0xe0ecff : 0x3b4d6b);
    hemiLight.groundColor.setHex(isLight ? 0x94a3b8 : 0x060912);
    hemiLight.intensity = isLight ? 0.72 * nightDim : 0.42;
    renderer.toneMappingExposure = (isLight ? 1.08 : 1.18) * nightDim;

    // Sun glow warmth & dimmer star/orbit brightness in night mode
    const sunHex = dataNight === 'off' ? 0xffd27d : dataNight === 'high' ? 0xf59e0b : 0xffb85c;
    sunSprite.material.color.setHex(sunHex);
    sunSprite.material.opacity = (isLight ? 0.55 : 0.75) * nightDim;

    starMat.color.setHex(isLight ? 0x1e293b : 0xffffff);
    starMat.opacity = (isLight ? 0.42 : 0.94) * nightDim;

    orbitMeshes.forEach((m) => {
      m.material.color.setHex(isLight ? 0x334155 : 0x64748b);
      m.material.opacity = (isLight ? 0.36 : 0.22) * (dataNight === 'high' ? 0.75 : 1);
    });
    asteroidMat.color.setHex(isLight ? 0x475569 : 0x94a3b8);
  }
  subscribeTheme(applySolarTheme);

  // Camera & interaction state
  let pointerX = 0, pointerY = 0;
  let camYaw = 0.25, camPitch = 0.34, camRadius = initialCam.radius, targetRadius = initialCam.radius;
  let velYaw = 0, velPitch = 0;
  let dragActive = false, dragDistance = 0, lastClientX = 0, lastClientY = 0;
  let pinchStartDist = 0, pinchStartRadius = initialCam.radius;
  let micLevel = 0, agentPulse = 0, paused = false;
  let activeBody = null;
  let hoveredHit = null;
  let lastHoverCheck = 0;
  let savedCamera = null;
  let settleTimer = null;
  let sceneSuspended = false;
  let cinematicEaseUntil = 0;
  const lookTarget = new THREE.Vector3(0, 0, 0);
  const desiredLook = new THREE.Vector3(0, 0, 0);
  const saturnWorldPos = new THREE.Vector3();
  const activePlanetWorldPos = new THREE.Vector3();
  const hoverWorldPos = new THREE.Vector3();
  const projVec = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const ndcPointer = new THREE.Vector2();

  function flashTransitionOverlay(accentColor) {
    if (!transitionOverlay) return;
    transitionOverlay.style.setProperty('--transition-accent', accentColor || 'var(--accent)');
    transitionOverlay.classList.remove('active');
    void transitionOverlay.offsetWidth;
    transitionOverlay.classList.add('active');
    setTimeout(() => transitionOverlay.classList.remove('active'), 700);
  }

  function renderPlanetInfoCard(body) {
    const s = getSettings();
    const isReduced = Boolean(s.reduceMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (!activeBody && !savedCamera) {
      savedCamera = { camYaw, camPitch, targetRadius };
    }
    activeBody = body;
    cinematicEaseUntil = performance.now() + (isReduced ? 80 : 1400);
    planetCard.style.setProperty('--planet-accent', body.accentColor || 'var(--accent)');
    document.getElementById('planet-title').textContent = `${body.icon || '🪐'} ${body.name}`;
    const fnBadge = document.getElementById('planet-fn-badge');
    if (fnBadge) {
      fnBadge.textContent = body.comingSoon ? '⏳ Workspace coming soon' : `✨ ${body.functionTitle}`;
      fnBadge.classList.toggle('coming-soon', Boolean(body.comingSoon));
    }
    document.getElementById('planet-size').textContent = body.facts.size;
    document.getElementById('planet-dist').textContent = body.facts.sunDist;
    document.getElementById('planet-day').textContent = body.facts.dayLength;
    document.getElementById('planet-moons').textContent = body.facts.moons;
    document.getElementById('planet-desc').textContent = `${body.facts.funFact}${body.functionDescription ? ` — ${body.functionDescription}` : ''}`;

    const askBtn = document.getElementById('planet-ask-btn');
    if (askBtn) {
      askBtn.textContent = body.comingSoon ? `Ask BILLU about ${body.name}` : `Launch ${body.name} Workspace ✨`;
    }

    // Show compact info card directly for coming-soon bodies; for active workspaces trigger cinematic reveal!
    planetCard.classList.toggle('hidden', Boolean(body.hasWorkspace));
    flashTransitionOverlay(body.accentColor);

    if (body.id === 'sun') {
      targetRadius = 15;
    } else if (body.id === 'asteroid_belt') {
      targetRadius = 32;
    } else {
      targetRadius = Math.max(4.4, (body.orbit?.r || 0.75) * 5.2);
      // Orient camera toward the scenic sunlit side of the focused planet
      const targetObj = planets.find((p) => p.spec.id === body.id);
      if (targetObj) {
        targetObj.mesh.getWorldPosition(activePlanetWorldPos);
        desiredLook.copy(activePlanetWorldPos);
        camYaw = Math.atan2(activePlanetWorldPos.x, activePlanetWorldPos.z) + 0.55;
        camPitch = 0.24;
      }
    }

    if (isReduced) {
      lookTarget.copy(desiredLook);
      camRadius = targetRadius;
    }

    if (settleTimer) clearTimeout(settleTimer);
    if (body.hasWorkspace) {
      settleTimer = setTimeout(() => {
        if (activeBody?.id === body.id) onTransitionDone?.(body);
      }, isReduced ? 60 : 520);
    }
  }

  function selectPlanetById(planetId, { fromRoute = false } = {}) {
    const body = getPlanetById(planetId);
    if (!body) return false;
    renderPlanetInfoCard(body);
    if (!fromRoute) onPlanetSelect?.(body);
    return true;
  }

  function closePlanetCard({ fromRoute = false } = {}) {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    const hadFocus = Boolean(activeBody);
    activeBody = null;
    planetCard.classList.add('hidden');
    if (savedCamera) {
      camYaw = savedCamera.camYaw;
      camPitch = savedCamera.camPitch;
      targetRadius = savedCamera.targetRadius;
      savedCamera = null;
    } else {
      targetRadius = getResponsiveCameraConfig().radius;
    }
    if (hadFocus) flashTransitionOverlay('var(--accent)');
    if (!fromRoute) onPlanetClear?.();
  }

  document.getElementById('planet-close-btn')?.addEventListener('click', () => closePlanetCard());
  document.getElementById('planet-ask-btn')?.addEventListener('click', () => {
    if (!activeBody) return;
    if (activeBody.hasWorkspace) {
      onTransitionDone?.(activeBody);
      return;
    }
    onAskAboutPlanet?.(`Tell me about ${activeBody.name} (${activeBody.facts.sunDist} from Sun, ${activeBody.facts.moons}) and what future role it could have in BILLU AI!`);
  });

  function clearHoverFeedback() {
    hoveredHit = null;
    canvas.style.cursor = dragActive ? 'grabbing' : 'grab';
    if (hoverTip) hoverTip.classList.add('hidden');
  }

  function updateHoverAtClient(clientX, clientY) {
    if (dragActive) {
      clearHoverFeedback();
      return;
    }
    const now = performance.now();
    if (now - lastHoverCheck < 28) return;
    lastHoverCheck = now;

    ndcPointer.x = (clientX / window.innerWidth) * 2 - 1;
    ndcPointer.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(ndcPointer, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);

    if (!hits.length) {
      clearHoverFeedback();
      return;
    }
    const hitObj = hits[0].object;
    const body = getPlanetById(hitObj.userData.planetId);
    if (!body) {
      clearHoverFeedback();
      return;
    }

    hoveredHit = hitObj;
    canvas.style.cursor = 'pointer';
    if (hoverTip) {
      hoverTip.textContent = `${body.icon} ${body.name} · ${body.functionTitle}`;
      hoverTip.style.borderColor = body.accentColor || 'var(--border)';
      hoverTip.classList.remove('hidden');
      const tipX = Math.max(10, Math.min(window.innerWidth - 230, clientX + 14));
      const tipY = Math.max(58, Math.min(window.innerHeight - 44, clientY - 14));
      hoverTip.style.left = `${tipX}px`;
      hoverTip.style.top = `${tipY}px`;
    }
  }

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch') {
      pointerX = (e.clientX / window.innerWidth) * 2 - 1;
      pointerY = (e.clientY / window.innerHeight) * 2 - 1;
    }
    if (dragActive) {
      const dx = e.clientX - lastClientX, dy = e.clientY - lastClientY;
      lastClientX = e.clientX; lastClientY = e.clientY;
      dragDistance += Math.abs(dx) + Math.abs(dy);
      velYaw = -dx * 0.006; velPitch = dy * 0.005;
      camYaw += velYaw;
      camPitch = Math.max(-0.55, Math.min(1.25, camPitch + velPitch));
      clearHoverFeedback();
    } else if (e.pointerType !== 'touch' && e.target === canvas) {
      updateHoverAtClient(e.clientX, e.clientY);
    } else if (e.target !== canvas) {
      clearHoverFeedback();
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    dragActive = true; dragDistance = 0; velYaw = 0; velPitch = 0;
    lastClientX = e.clientX; lastClientY = e.clientY;
  });

  window.addEventListener('pointerup', (e) => {
    const tapTolerance = e.pointerType === 'touch' ? 14 : 8;
    const wasClick = dragActive && dragDistance < tapTolerance && e.target === canvas;
    dragActive = false;
    canvas.style.cursor = hoveredHit ? 'pointer' : 'grab';
    if (!wasClick) return;
    ndcPointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    ndcPointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(ndcPointer, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (hits.length && hits[0].object.userData.planetId) {
      selectPlanetById(hits[0].object.userData.planetId);
    }
  });

  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      dragActive = false;
      pinchStartDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      pinchStartRadius = targetRadius;
    }
  }, { passive: true });

  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && pinchStartDist > 0) {
      const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      targetRadius = Math.max(4, Math.min(95, pinchStartRadius * (pinchStartDist / Math.max(10, dist))));
    }
  }, { passive: true });

  window.addEventListener('wheel', (e) => {
    if (e.target.closest?.('.workspace-shell, .overview-drawer, .modal-backdrop, .side-panel, #chat-shell')) return;
    if (e.target === canvas || e.target.classList.contains('stage')) {
      targetRadius = Math.max(4, Math.min(95, targetRadius + e.deltaY * 0.035));
    }
  }, { passive: true });

  window.addEventListener('deviceorientation', (e) => {
    if (typeof e.gamma === 'number' && typeof e.beta === 'number') {
      pointerX = Math.max(-1, Math.min(1, e.gamma / 35));
      pointerY = Math.max(-1, Math.min(1, (e.beta - 35) / 35));
    }
  });

  window.addEventListener('resize', () => {
    const cfg = getResponsiveCameraConfig();
    camera.fov = cfg.fov;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    applySceneSettings();
  });

  // Adaptive slow-device auto downgrade monitor
  let frameSampleCount = 0;
  let frameDtSum = 0;
  const clock = new THREE.Clock();
  let rafId = null;

  function animate() {
    if (document.hidden || sceneSuspended) { rafId = null; return; }
    rafId = requestAnimationFrame(animate);
    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = clock.elapsedTime;
    const s = getSettings();

    if (s.sceneQuality === 'auto' && frameSampleCount < 60 && rawDt > 0 && rawDt < 0.5) {
      frameSampleCount += 1;
      frameDtSum += rawDt;
      if (frameSampleCount === 60) {
        const avgFps = 60 / frameDtSum;
        if (avgFps < 28 && effectiveAutoQuality !== 'low') {
          effectiveAutoQuality = 'low';
          applySceneSettings(s);
        }
      }
    }

    const baseScale = paused ? 0 : (s.reduceMotion ? 0.15 : (s.orbitSpeed ?? 1.0));
    // Slow orbits gently while focused on a specific planet for steady framing
    const focusOrbitBrake = activeBody ? 0.08 : 1.0;
    const motionScale = baseScale * focusOrbitBrake;
    sunMat.uniforms.uTime.value = paused ? sunMat.uniforms.uTime.value : elapsed;
    sunMesh.rotation.y += dt * 0.05 * motionScale;
    asteroidBelt.rotation.y += dt * 0.032 * motionScale;
    asteroidMat.opacity = activeBody ? 0.45 : 1;
    asteroidMat.transparent = true;

    const hoveredId = hoveredHit?.userData?.planetId || '';
    for (const p of planets) {
      const isFocused = activeBody?.id === p.spec.id;
      const isHovered = hoveredId === p.spec.id;
      p.pivot.rotation.y += p.spec.speed * dt * 0.3 * motionScale;
      p.mesh.rotation.y += dt * 0.42 * (paused ? 0 : 1);
      if (p.cloudMesh) p.cloudMesh.rotation.y += dt * 0.14 * (paused ? 0 : 1);
      if (p.moonPivot) p.moonPivot.rotation.y += dt * 1.5 * motionScale;

      // Subtle hover enlargement + focus highlight / dim non-selected worlds
      const targetScale = p.spec.r * (isHovered ? 1.15 : isFocused ? 1.08 : 1.0);
      p.mesh.scale.setScalar(p.mesh.scale.x + (targetScale - p.mesh.scale.x) * 0.16);
      const targetOpacity = activeBody && !isFocused ? 0.42 : 1.0;
      p.mesh.material.opacity += (targetOpacity - p.mesh.material.opacity) * 0.1;
      const targetEmissive = isFocused ? 0.32 : isHovered ? 0.22 : 0.0;
      p.mesh.material.emissiveIntensity += (targetEmissive - p.mesh.material.emissiveIntensity) * 0.14;
    }

    if (saturnRingMat && saturnMeshRef) {
      saturnMeshRef.getWorldPosition(saturnWorldPos);
      saturnRingMat.uniforms.uPlanetPos.value.copy(saturnWorldPos);
    }

    if (!dragActive) {
      camYaw += velYaw;
      camPitch = Math.max(-0.55, Math.min(1.25, camPitch + velPitch));
      velYaw *= 0.92; velPitch *= 0.92;
    }

    const energy = 1 + micLevel * 0.35 + agentPulse * 0.14 * Math.sin(elapsed * 6);
    corona.scale.setScalar(4.95 * energy);
    sunSprite.scale.setScalar(17.5 + micLevel * 5);
    starField.rotation.y += dt * 0.006 * (paused ? 0 : 1);

    // Additive hover or active focus highlight halo
    const haloId = hoveredId || (activeBody?.id && activeBody.id !== 'sun' ? activeBody.id : '');
    if (haloId) {
      const body = getPlanetById(haloId);
      const targetObj = planets.find((p) => p.spec.id === haloId);
      if (haloId === 'asteroid_belt') {
        hoverWorldPos.set(18.5, 0, 0);
        hoverHalo.scale.setScalar(6.5);
      } else if (targetObj) {
        targetObj.mesh.getWorldPosition(hoverWorldPos);
        const rScale = (targetObj.spec.r || 1) * 4.4 * (1 + 0.08 * Math.sin(elapsed * 5));
        hoverHalo.scale.setScalar(rScale);
      } else if (haloId === 'sun') {
        hoverWorldPos.set(0, 0, 0);
        hoverHalo.scale.setScalar(18.5);
      }
      hoverHalo.position.copy(hoverWorldPos);
      if (body?.accentColor) hoverHalo.material.color.set(body.accentColor);
      hoverHalo.material.opacity = haloId === 'asteroid_belt' ? 0.25 : hoveredId ? 0.78 : 0.45;
    } else {
      hoverHalo.material.opacity = 0;
    }

    if (activeBody) {
      if (activeBody.id === 'sun') {
        desiredLook.set(0, 0, 0);
      } else if (activeBody.id === 'asteroid_belt') {
        desiredLook.set(18.5, 0, 0);
      } else {
        const targetObj = planets.find((p) => p.spec.id === activeBody.id);
        if (targetObj) {
          targetObj.mesh.getWorldPosition(activePlanetWorldPos);
          desiredLook.copy(activePlanetWorldPos);
        }
      }
    } else {
      desiredLook.set(0, 0, 0);
    }
    const camBlend = performance.now() < cinematicEaseUntil ? 0.1 : 0.08;
    lookTarget.lerp(desiredLook, camBlend);

    camRadius += (targetRadius - camRadius) * 0.095;
    const allowParallax = !s.reduceMotion && !paused && !activeBody;
    const desiredYaw = camYaw + (allowParallax ? pointerX * 0.55 : 0);
    const desiredPitch = camPitch + (allowParallax ? pointerY * 0.28 : 0);
    camera.position.x += (lookTarget.x + Math.sin(desiredYaw) * Math.cos(desiredPitch) * camRadius - camera.position.x) * 0.095;
    camera.position.y += (lookTarget.y + Math.sin(desiredPitch) * camRadius - camera.position.y) * 0.095;
    camera.position.z += (lookTarget.z + Math.cos(desiredYaw) * Math.cos(desiredPitch) * camRadius - camera.position.z) * 0.095;
    camera.lookAt(lookTarget);

    solarGroup.rotation.z = allowParallax ? -pointerX * 0.05 : 0;
    renderer.render(scene, camera);

    // Project 3D label positions cleanly when visible in Explore mode
    if (exploreActive && s.showLabels) {
      const w = window.innerWidth, h = window.innerHeight;
      for (const p of planets) {
        p.mesh.getWorldPosition(projVec);
        projVec.y += p.spec.r + 0.45;
        projVec.project(camera);
        if (projVec.z > 1) {
          p.labelChip.classList.add('hidden');
        } else {
          p.labelChip.classList.remove('hidden');
          p.labelChip.style.left = `${(projVec.x * 0.5 + 0.5) * w}px`;
          p.labelChip.style.top = `${(-projVec.y * 0.5 + 0.5) * h}px`;
        }
      }
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !rafId) { clock.getDelta(); animate(); }
  });
  animate();

  // Wire Explore 3D toolbar controls
  const pauseBtn = document.getElementById('orbit-pause-btn');
  const speedSlider = document.getElementById('orbit-speed-slider');
  const orbitsChk = document.getElementById('orbit-lines-toggle');
  const labelsChk = document.getElementById('planet-labels-toggle');

  function syncToolbar(s = getSettings()) {
    if (speedSlider) speedSlider.value = String(s.orbitSpeed);
    if (orbitsChk) orbitsChk.checked = Boolean(s.showOrbits);
    if (labelsChk) labelsChk.checked = Boolean(s.showLabels);
    if (pauseBtn) {
      pauseBtn.textContent = paused ? '▶ Resume' : '⏸ Pause';
      pauseBtn.setAttribute('aria-pressed', String(paused));
    }
  }
  subscribeSettings(syncToolbar);
  syncToolbar();

  pauseBtn?.addEventListener('click', () => {
    paused = !paused;
    syncToolbar();
  });
  speedSlider?.addEventListener('input', () => updateSettings({ orbitSpeed: Number(speedSlider.value) }));
  orbitsChk?.addEventListener('change', () => updateSettings({ showOrbits: orbitsChk.checked }));
  labelsChk?.addEventListener('change', () => updateSettings({ showLabels: labelsChk.checked }));

  return {
    resetOrbit: () => {
      paused = false;
      camYaw = 0.25;
      camPitch = 0.34;
      velYaw = 0;
      velPitch = 0;
      targetRadius = getResponsiveCameraConfig().radius;
      updateSettings({ orbitSpeed: 1.0 });
      closePlanetCard();
      syncToolbar();
    },
    setExploreActive: (active) => {
      exploreActive = Boolean(active);
      applySceneSettings();
    },
    setSceneSuspended: (suspend) => {
      sceneSuspended = Boolean(suspend);
      if (!sceneSuspended && !rafId && !document.hidden) {
        clock.getDelta();
        animate();
      }
    },
    setMicEnergy: (v) => { micLevel = v; },
    setAgentPulse: (v) => { agentPulse = v; },
    selectPlanetById,
    closePlanetCard,
  };
}
