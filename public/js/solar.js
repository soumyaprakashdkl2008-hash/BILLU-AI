// 3D Solar System module: Ultra-HD procedural PBR planets (progressive 2K upgrade), Sobel normal maps,
// Earth night city lights, sunlit atmospheric scattering, animated solar corona & flare, Milky Way sky dome,
// Saturn/Uranus shadow rings, craggy colored asteroid belt, raycast hit-spheres & live theme adaptation.
import * as THREE from '/vendor/three/three.module.js';
import { getPlanetById, PLANET_REGISTRY } from '/config/planets.js';
import { getSettings, subscribeSettings, updateSettings } from './settings.js';
import {
  createAsteroidGeometry,
  createLensFlareStreakTexture,
  createSaturnRingTexture,
  createSeamlessPlanetMaps,
  createStarSpriteTexture,
  createSunGlowTexture,
  createUranusRingTexture,
} from './solarTextures.js';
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

function disposeMaps(maps) {
  if (!maps) return;
  maps.map?.dispose();
  maps.normalMap?.dispose();
  maps.roughnessMap?.dispose();
  maps.nightMap?.dispose();
}

export function initSolarSystem({ onAskAboutPlanet, onPlanetSelect, onPlanetClear, onTransitionDone } = {}) {
  const canvas = document.getElementById('solar-canvas');
  const labelsLayer = document.getElementById('solar-labels');
  const planetCard = document.getElementById('planet-card');
  const hoverTip = document.getElementById('planet-hover-tip');
  const transitionOverlay = document.getElementById('universe-transition');

  const isLowHardware = (navigator.hardwareConcurrency || 4) <= 4 || window.innerWidth <= 768;
  const initQ = getSettings().sceneQuality;
  const resolveQuality = (q) => (q === 'auto' ? (isLowHardware ? 'low' : 'high') : q);
  let activeQuality = resolveQuality(initQ);
  const useLowInit = activeQuality === 'low';

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !useLowInit,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x010308, 0.0012);

  const getResponsiveCameraConfig = () => {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (aspect < 0.75) return { fov: 62, radius: 68 };
    if (aspect < 1.1) return { fov: 56, radius: 58 };
    return { fov: 48, radius: 52 };
  };

  const initialCam = getResponsiveCameraConfig();
  const camera = new THREE.PerspectiveCamera(initialCam.fov, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(0, 20, initialCam.radius);

  // Balanced cinematic lighting: crisp sunlit terminators while keeping outer gas/ice giants lush and vibrant.
  const hemiLight = new THREE.HemisphereLight(0x6480b0, 0x162038, 0.65);
  scene.add(hemiLight);
  const sunLight = new THREE.PointLight(0xfff4dd, 4.4, 460, 0.22);
  scene.add(sunLight);

  // Deep-space Milky Way & nebula sky dome (seamless procedural GLSL, adapts live to Dark/Light/Night theme)
  const skyDomeMat = new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color(0x020512) },
      uNebulaA: { value: new THREE.Color(0x1f3b7d) },
      uNebulaB: { value: new THREE.Color(0x4c246b) },
      uCoreGlow: { value: new THREE.Color(0x3b4f82) },
      uOpacity: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uNebulaA;
      uniform vec3 uNebulaB;
      uniform vec3 uCoreGlow;
      uniform float uOpacity;
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.11, 0.23, 0.37)) * 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
      float fbm(vec3 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.05 + vec3(3.1, 1.7, 2.3); a *= 0.5; }
        return v;
      }
      void main() {
        // Tilt galactic plane for sweeping diagonal Milky Way framing
        vec3 d = normalize(vec3(vDir.x, vDir.y * 0.9 - vDir.z * 0.42, vDir.y * 0.42 + vDir.z * 0.9));
        float band = exp(-pow(d.y * 3.1, 2.0));
        float n1 = fbm(d * 3.2);
        float n2 = fbm(d * 6.5 + vec3(n1 * 1.4));
        float dust = smoothstep(0.36, 0.72, n2);
        vec3 col = uBaseColor;
        col += uNebulaA * band * n1 * 0.85;
        col += uNebulaB * smoothstep(0.45, 0.85, fbm(d * 2.4 + vec3(4.2, -1.3, 2.8))) * (0.28 + band * 0.55);
        col += uCoreGlow * band * dust * 0.65;
        gl_FragColor = vec4(col * uOpacity, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(480, 40, 28), skyDomeMat);
  scene.add(skyDome);

  // Dual-layer soft bokeh spectral starfield (up to 5500 foreground + 2000 distant dust stars)
  const starSpriteTex = createStarSpriteTexture();
  const MAX_STARS = 5500;
  const starPos = new Float32Array(MAX_STARS * 3);
  const starColors = new Float32Array(MAX_STARS * 3);
  const starPalette = [0xffffff, 0xc7e6ff, 0xfef3c7, 0xfed7aa, 0xd8b4fe, 0x93c5fd].map((hex) => new THREE.Color(hex));
  for (let i = 0; i < MAX_STARS; i++) {
    const inBand = i < Math.floor(MAX_STARS * 0.52);
    const r = 135 + Math.random() * 305;
    const theta = Math.random() * Math.PI * 2;
    const phi = inBand ? Math.PI / 2 + (Math.random() - 0.5) * 0.34 : Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    const col = starPalette[i % starPalette.length];
    const bright = Math.pow(Math.random(), 0.7) * 0.55 + 0.45;
    starColors[i * 3] = col.r * bright;
    starColors[i * 3 + 1] = col.g * bright;
    starColors[i * 3 + 2] = col.b * bright;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const starMat = new THREE.PointsMaterial({
    size: 1.35,
    map: starSpriteTex,
    alphaTest: 0.01,
    vertexColors: true,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const starField = new THREE.Points(starGeo, starMat);
  starField.rotation.z = 0.4;
  scene.add(starField);

  // Faint bright foreground stars layer for gentle twinkling depth
  const MAX_SPARKS = 1400;
  const sparkPos = new Float32Array(MAX_SPARKS * 3);
  const sparkColors = new Float32Array(MAX_SPARKS * 3);
  for (let i = 0; i < MAX_SPARKS; i++) {
    const r = 150 + Math.random() * 240;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    sparkPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    sparkPos[i * 3 + 1] = r * Math.cos(phi);
    sparkPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    const col = starPalette[(i * 3) % starPalette.length];
    sparkColors[i * 3] = col.r;
    sparkColors[i * 3 + 1] = col.g;
    sparkColors[i * 3 + 2] = col.b;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));
  const sparkMat = new THREE.PointsMaterial({
    size: 1.55,
    map: starSpriteTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sparkStars = new THREE.Points(sparkGeo, sparkMat);
  scene.add(sparkStars);

  const solarGroup = new THREE.Group();
  scene.add(solarGroup);

  // High-segment sphere geometry for razor-sharp silhouettes and atmospheric limbs
  const segs = activeQuality === 'low' ? 40 : activeQuality === 'medium' ? 64 : 96;
  const unitSphereGeo = new THREE.SphereGeometry(1, segs, segs);

  // Photorealistic animated Sun surface shader (convection granules, active regions, sunspots, limb darkening)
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
      float fbm(vec3 p){ float v=0.0,a=0.5; for(int i=0;i<6;i++){ v+=a*noise(p); p=p*2.04+vec3(1.7,9.2,4.1); a*=0.5; } return v; }
      void main(){
        vec3 p = vObjPos * 4.4 + vec3(uTime * 0.06, -uTime * 0.035, uTime * 0.045);
        float q = fbm(p);
        float granules = fbm(p * 2.5 + vec3(q * 2.1));
        float fineCells = noise(vObjPos * 24.0 + vec3(uTime * 0.08));
        float spots = smoothstep(0.24, 0.39, q);
        float faculae = smoothstep(0.66, 0.85, granules) * 0.25;
        float heat = clamp(granules * 0.85 * spots + fineCells * 0.16 + faculae + 0.12, 0.0, 1.0);
        float mu = clamp(dot(vNormal, vViewDir), 0.0, 1.0);
        float limb = pow(mu, 0.45);
        vec3 col = mix(vec3(0.45, 0.08, 0.01), vec3(0.98, 0.38, 0.04), smoothstep(0.12, 0.52, heat));
        col = mix(col, vec3(1.0, 0.78, 0.25), smoothstep(0.46, 0.78, heat));
        col = mix(col, vec3(1.0, 0.98, 0.88), smoothstep(0.74, 0.98, heat));
        col *= (0.48 + 0.78 * limb);
        // Subtle blazing chromosphere rim
        col += vec3(1.0, 0.45, 0.08) * pow(1.0 - mu, 3.0) * 0.65;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sunMesh = new THREE.Mesh(unitSphereGeo, sunMat);
  sunMesh.scale.setScalar(3.8);
  solarGroup.add(sunMesh);

  // Animated 3D coronal plasma streamer shell
  const coronaMat = new THREE.ShaderMaterial({
    uniforms: {
      glowColor: { value: new THREE.Color(0xff922b) },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        vP = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 glowColor; uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      float hash(vec3 p){ p=fract(p*0.3183099+vec3(0.1,0.2,0.3))*17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float noise(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.0-2.0*f); return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main() {
        // BackSide dot(vN, vV) is -1 behind center and 0 at silhouette edge -> smooth falloff to 0 at edge!
        float facing = clamp(-dot(vN, vV), 0.0, 1.0);
        float rim = pow(facing, 4.4);
        float flare = 0.72 + 0.38 * noise(vP * 5.5 + vec3(uTime * 0.22, -uTime * 0.14, uTime * 0.18));
        gl_FragColor = vec4(glowColor, rim * flare * 0.72);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const corona = new THREE.Mesh(unitSphereGeo, coronaMat);
  corona.scale.setScalar(6.4);
  solarGroup.add(corona);

  const sunGlowTex = createSunGlowTexture();
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunGlowTex,
    color: 0xffcf70,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  sunSprite.scale.set(22, 22, 1);
  solarGroup.add(sunSprite);

  // Subtle horizontal optical lens flare streak across the Sun
  const flareStreak = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createLensFlareStreakTexture(),
    color: 0xffe4b5,
    transparent: true,
    opacity: 0.46,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  flareStreak.scale.set(42, 3.6, 1);
  solarGroup.add(flareStreak);

  // Shared invisible hit-collider material & additive hover halo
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

  // Fast initial textures so first frame is instantaneous; upgraded progressively in background!
  const INIT_W = 512;
  const INIT_H = 256;
  const ringTex = createSaturnRingTexture(activeQuality === 'low' ? 1024 : 2048);
  const uranusRingTex = createUranusRingTexture(512);
  let moonMaps = createSeamlessPlanetMaps('moon', 256, 128, maxAniso);
  let cloudMaps = createSeamlessPlanetMaps('clouds', INIT_W, INIT_H, maxAniso);
  let saturnRingMat = null;
  let uranusRingMat = null;
  let saturnMeshRef = null;
  let uranusMeshRef = null;
  let earthNightMat = null;
  let moonMeshRef = null;
  const orbitMeshes = [];

  const planets = PLANET_SPECS.map((spec, idx) => {
    const orbitPlane = new THREE.Group();
    orbitPlane.rotation.x = spec.inc;
    solarGroup.add(orbitPlane);

    const orbit = new THREE.Mesh(
      new THREE.RingGeometry(spec.dist - 0.028, spec.dist + 0.028, 256),
      new THREE.MeshBasicMaterial({ color: 0x64748b, side: THREE.DoubleSide, transparent: true, opacity: 0.22 })
    );
    orbit.rotation.x = Math.PI / 2;
    orbitPlane.add(orbit);
    orbitMeshes.push(orbit);

    const pivot = new THREE.Group();
    pivot.rotation.y = idx * 1.15;
    orbitPlane.add(pivot);

    const maps = createSeamlessPlanetMaps(spec.kind, INIT_W, INIT_H, maxAniso);
    const mat = new THREE.MeshStandardMaterial({
      map: maps.map,
      normalMap: maps.normalMap || null,
      normalScale: new THREE.Vector2(
        spec.kind === 'mercury' || spec.kind === 'mars' ? 1.15 : spec.kind === 'earth' ? 0.95 : 0.45,
        spec.kind === 'mercury' || spec.kind === 'mars' ? 1.15 : spec.kind === 'earth' ? 0.95 : 0.45
      ),
      roughnessMap: maps.roughnessMap || null,
      roughness: spec.kind === 'earth' ? 0.92 : spec.kind === 'mars' || spec.kind === 'mercury' ? 0.88 : 0.72,
      metalness: spec.kind === 'earth' ? 0.08 : 0.04,
      transparent: true,
      opacity: 1,
      emissive: new THREE.Color(spec.accentColor || '#38bdf8'),
      emissiveIntensity: 0,
    });

    const mesh = new THREE.Mesh(unitSphereGeo, mat);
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

    // Earth night-side golden city lights layer (visible strictly on the dark hemisphere opposite the Sun)
    let nightMesh = null;
    if (spec.kind === 'earth' && maps.nightMap) {
      earthNightMat = new THREE.ShaderMaterial({
        uniforms: { uNightMap: { value: maps.nightMap } },
        vertexShader: `
          varying vec2 vUv; varying vec3 vWorldNormal; varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform sampler2D uNightMap;
          varying vec2 vUv; varying vec3 vWorldNormal; varying vec3 vWorldPos;
          void main() {
            vec3 toSun = normalize(-vWorldPos);
            float night = smoothstep(0.16, -0.22, dot(normalize(vWorldNormal), toSun));
            vec3 lights = texture2D(uNightMap, vUv).rgb * night * 1.45;
            gl_FragColor = vec4(lights, max(lights.r, max(lights.g, lights.b)));
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      nightMesh = new THREE.Mesh(unitSphereGeo, earthNightMat);
      nightMesh.scale.setScalar(1.003);
      mesh.add(nightMesh);
    }

    // Dual-layer animated cloud deck on Earth
    let cloudMesh = null;
    let cloudOuter = null;
    if (spec.clouds) {
      cloudMesh = new THREE.Mesh(
        unitSphereGeo,
        new THREE.MeshStandardMaterial({
          map: cloudMaps.map,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          roughness: 0.96,
        })
      );
      cloudMesh.scale.setScalar(1.018);
      mesh.add(cloudMesh);

      cloudOuter = new THREE.Mesh(
        unitSphereGeo,
        new THREE.MeshStandardMaterial({
          map: cloudMaps.map,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
          roughness: 1.0,
        })
      );
      cloudOuter.scale.setScalar(1.032);
      cloudOuter.rotation.y = 1.9;
      cloudOuter.rotation.z = 0.22;
      mesh.add(cloudOuter);
    }

    // Sunlit Rayleigh Fresnel atmosphere shader (with warm twilight sunset scatter on Earth!)
    if (spec.atmo) {
      const atmo = new THREE.Mesh(
        unitSphereGeo,
        new THREE.ShaderMaterial({
          uniforms: {
            c: { value: new THREE.Color(spec.atmo) },
            intensity: { value: spec.atmoI * 1.25 },
            uIsEarth: { value: spec.kind === 'earth' ? 1.0 : 0.0 },
          },
          vertexShader: `
            varying vec3 vN; varying vec3 vV; varying vec3 vWorldN; varying vec3 vWorldPos;
            void main() {
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vWorldPos = wp.xyz;
              vWorldN = normalize(mat3(modelMatrix) * normal);
              vec4 mv = viewMatrix * wp;
              vN = normalize(normalMatrix * normal);
              vV = normalize(-mv.xyz);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: `
            uniform vec3 c; uniform float intensity; uniform float uIsEarth;
            varying vec3 vN; varying vec3 vV; varying vec3 vWorldN; varying vec3 vWorldPos;
            void main() {
              // BackSide: -dot(vN, vV) smoothly reaches 0.0 at outer edge => zero hard halo ring!
              float facing = clamp(-dot(vN, vV), 0.0, 1.0);
              float fresnel = pow(facing, 3.4);
              vec3 toSun = normalize(-vWorldPos);
              float ndl = dot(normalize(vWorldN), toSun);
              float sunWrap = 0.35 + 0.65 * smoothstep(-0.32, 0.55, ndl);
              float terminator = exp(-pow(ndl * 4.5, 2.0)) * uIsEarth;
              vec3 tint = mix(c, vec3(1.0, 0.56, 0.34), terminator * 0.45);
              gl_FragColor = vec4(tint, fresnel * intensity * sunWrap);
            }
          `,
          transparent: true,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
          depthWrite: false,
        })
      );
      atmo.scale.setScalar(spec.kind === 'venus' ? 1.095 : 1.08);
      mesh.add(atmo);
    }

    // Saturn ultra-detailed multi-band rings with real planet shadow projection & forward scatter
    if (spec.ring) {
      const innerR = 1.32;
      const outerR = 2.58;
      const ringGeo = new THREE.RingGeometry(innerR, outerR, 192, 1);
      const posAttr = ringGeo.attributes.position;
      const uvAttr = ringGeo.attributes.uv;
      for (let i = 0; i < posAttr.count; i++) {
        uvAttr.setXY(i, (Math.hypot(posAttr.getX(i), posAttr.getY(i)) - innerR) / (outerR - innerR), 0.5);
      }
      saturnRingMat = new THREE.ShaderMaterial({
        uniforms: {
          uRingTex: { value: ringTex },
          uPlanetPos: { value: new THREE.Vector3() },
          uPlanetRadius: { value: spec.r },
        },
        vertexShader: `
          varying vec2 vUv; varying vec3 vWP;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWP = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform sampler2D uRingTex; uniform vec3 uPlanetPos; uniform float uPlanetRadius;
          varying vec2 vUv; varying vec3 vWP;
          void main() {
            vec4 t = texture2D(uRingTex, vUv);
            if (t.a < 0.015) discard;
            vec3 toSun = normalize(-vWP);
            vec3 oc = vWP - uPlanetPos;
            float b = dot(oc, toSun);
            float shadow = 1.0;
            if (b < 0.0) {
              float d = length(oc - toSun * b);
              shadow = mix(0.11, 1.0, smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.06, d));
            }
            gl_FragColor = vec4(t.rgb * shadow * 1.08, t.a * 0.96);
          }
        `,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, saturnRingMat);
      ring.rotation.x = Math.PI / 2;
      mesh.add(ring);
      saturnMeshRef = mesh;
    }

    // Uranus icy multi-ring translucent system (with real shadow)
    if (spec.thinRing) {
      const innerR = 1.42;
      const outerR = 1.98;
      const uRingGeo = new THREE.RingGeometry(innerR, outerR, 128, 1);
      const posAttr = uRingGeo.attributes.position;
      const uvAttr = uRingGeo.attributes.uv;
      for (let i = 0; i < posAttr.count; i++) {
        uvAttr.setXY(i, (Math.hypot(posAttr.getX(i), posAttr.getY(i)) - innerR) / (outerR - innerR), 0.5);
      }
      uranusRingMat = new THREE.ShaderMaterial({
        uniforms: {
          uRingTex: { value: uranusRingTex },
          uPlanetPos: { value: new THREE.Vector3() },
          uPlanetRadius: { value: spec.r },
        },
        vertexShader: `
          varying vec2 vUv; varying vec3 vWP;
          void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }
        `,
        fragmentShader: `
          uniform sampler2D uRingTex; uniform vec3 uPlanetPos; uniform float uPlanetRadius;
          varying vec2 vUv; varying vec3 vWP;
          void main() {
            vec4 t = texture2D(uRingTex, vUv);
            if (t.a < 0.015) discard;
            vec3 toSun = normalize(-vWP);
            vec3 oc = vWP - uPlanetPos;
            float b = dot(oc, toSun);
            float s = 1.0;
            if (b < 0.0) {
              float d = length(oc - toSun * b);
              s = mix(0.22, 1.0, smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.06, d));
            }
            gl_FragColor = vec4(t.rgb * s, t.a);
          }
        `,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
      });
      const thin = new THREE.Mesh(uRingGeo, uranusRingMat);
      thin.rotation.x = Math.PI / 2;
      mesh.add(thin);
      uranusMeshRef = mesh;
    }

    let moonPivot = null;
    if (spec.moon) {
      moonPivot = new THREE.Group();
      const moon = new THREE.Mesh(
        unitSphereGeo,
        new THREE.MeshStandardMaterial({
          map: moonMaps.map,
          normalMap: moonMaps.normalMap || null,
          normalScale: new THREE.Vector2(1.05, 1.05),
          roughnessMap: moonMaps.roughnessMap || null,
          roughness: 0.94,
        })
      );
      moon.scale.setScalar(0.24);
      moon.position.x = 2.02;
      moonPivot.add(moon);
      mesh.add(moonPivot);
      moonMeshRef = moon;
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

    return { spec, pivot, mesh, hitMesh, orbit, cloudMesh, cloudOuter, moonPivot, maps, labelChip };
  });

  // Progressive non-blocking HD texture upgrade queue (upgrades planets one at a time without freezing UI)
  let upgradeTimer = null;
  let upgradedForTier = 'low';

  function scheduleProgressiveTextureUpgrade(qualityTier) {
    if (upgradeTimer) {
      clearTimeout(upgradeTimer);
      upgradeTimer = null;
    }
    const targetW = qualityTier === 'high' ? 2048 : qualityTier === 'medium' ? 1024 : 512;
    const targetH = targetW / 2;
    if (targetW <= INIT_W || upgradedForTier === qualityTier) return;
    upgradedForTier = qualityTier;

    const tasks = [];
    for (const p of planets) {
      tasks.push(() => {
        const nextMaps = createSeamlessPlanetMaps(p.spec.kind, targetW, targetH, maxAniso);
        const oldMaps = p.maps;
        p.maps = nextMaps;
        p.mesh.material.map = nextMaps.map;
        p.mesh.material.normalMap = nextMaps.normalMap || null;
        p.mesh.material.roughnessMap = nextMaps.roughnessMap || null;
        p.mesh.material.needsUpdate = true;
        if (p.spec.kind === 'earth' && earthNightMat && nextMaps.nightMap) {
          earthNightMat.uniforms.uNightMap.value = nextMaps.nightMap;
        }
        disposeMaps(oldMaps);
      });
    }
    tasks.push(() => {
      const nextClouds = createSeamlessPlanetMaps('clouds', targetW, targetH, maxAniso);
      const oldClouds = cloudMaps;
      cloudMaps = nextClouds;
      for (const p of planets) {
        if (p.cloudMesh) {
          p.cloudMesh.material.map = nextClouds.map;
          p.cloudMesh.material.needsUpdate = true;
        }
        if (p.cloudOuter) {
          p.cloudOuter.material.map = nextClouds.map;
          p.cloudOuter.material.needsUpdate = true;
        }
      }
      disposeMaps(oldClouds);
    });
    if (moonMeshRef) {
      tasks.push(() => {
        const mw = Math.min(1024, targetW / 2);
        const nextMoon = createSeamlessPlanetMaps('moon', mw, mw / 2, maxAniso);
        const oldMoon = moonMaps;
        moonMaps = nextMoon;
        moonMeshRef.material.map = nextMoon.map;
        moonMeshRef.material.normalMap = nextMoon.normalMap || null;
        moonMeshRef.material.roughnessMap = nextMoon.roughnessMap || null;
        moonMeshRef.material.needsUpdate = true;
        disposeMaps(oldMoon);
      });
    }

    let idx = 0;
    const runNext = () => {
      if (idx >= tasks.length || activeQuality !== qualityTier) {
        upgradeTimer = null;
        return;
      }
      tasks[idx++]();
      upgradeTimer = setTimeout(runNext, 45);
    };
    upgradeTimer = setTimeout(runNext, 180);
  }

  // Craggy Asteroid Belt with per-instance mineral color variation
  const MAX_ASTEROIDS = 1400;
  const asteroidGeo = createAsteroidGeometry();
  const asteroidMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.14,
  });
  const asteroidBelt = new THREE.InstancedMesh(asteroidGeo, asteroidMat, MAX_ASTEROIDS);
  const dummy = new THREE.Object3D();
  const rockTint = new THREE.Color();
  const rockPalette = [0x9ca3af, 0x78716c, 0xa8a29e, 0x64748b, 0xb59f88];
  for (let i = 0; i < MAX_ASTEROIDS; i++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = 17.2 + Math.random() * 2.6;
    dummy.position.set(Math.cos(ang) * dist, (Math.random() - 0.5) * 0.85, Math.sin(ang) * dist);
    dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    const s = 0.42 + Math.pow(Math.random(), 1.35) * 1.65;
    dummy.scale.set(s, s * (0.65 + Math.random() * 0.4), s * (0.85 + Math.random() * 0.45));
    dummy.updateMatrix();
    asteroidBelt.setMatrixAt(i, dummy.matrix);
    rockTint.setHex(rockPalette[i % rockPalette.length]).multiplyScalar(0.75 + Math.random() * 0.35);
    asteroidBelt.setColorAt(i, rockTint);
  }
  asteroidBelt.instanceMatrix.needsUpdate = true;
  if (asteroidBelt.instanceColor) asteroidBelt.instanceColor.needsUpdate = true;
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
    activeQuality = q;
    const dprCap = q === 'low' ? 1.25 : q === 'medium' ? 1.75 : 2.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    renderer.setSize(window.innerWidth, window.innerHeight);

    const stars = q === 'low' ? 1600 : q === 'medium' ? 3200 : MAX_STARS;
    starGeo.setDrawRange(0, stars);
    sparkGeo.setDrawRange(0, q === 'low' ? 350 : q === 'medium' ? 800 : MAX_SPARKS);

    const ast = q === 'low' ? 280 : q === 'medium' ? 750 : MAX_ASTEROIDS;
    asteroidBelt.count = ast;
    asteroidBelt.visible = Boolean(s.showAsteroids);

    orbitMeshes.forEach((m) => {
      m.visible = Boolean(s.showOrbits);
    });
    labelsLayer.classList.toggle('hidden', !exploreActive || !s.showLabels);

    scheduleProgressiveTextureUpgrade(q);
  }

  subscribeSettings(applySceneSettings);
  applySceneSettings();

  // Live Theme + Night Mode adaptation without resetting camera or rebuilding geometries
  function applySolarTheme({ dataTheme, dataNight }) {
    const isLight = dataTheme === 'light';
    const nightDim = dataNight === 'high' ? 0.62 : dataNight === 'medium' ? 0.76 : dataNight === 'low' ? 0.88 : 1.0;

    let bgHex = isLight ? 0xcbdcf7 : 0x010308;
    if (isLight && dataNight !== 'off') {
      bgHex = dataNight === 'high' ? 0xd0b792 : dataNight === 'medium' ? 0xdac6a8 : 0xe3d6c0;
    } else if (!isLight && dataNight !== 'off') {
      bgHex = dataNight === 'high' ? 0x120c06 : dataNight === 'medium' ? 0x0d0905 : 0x070503;
    }

    renderer.setClearColor(bgHex, 1);
    scene.fog.color.setHex(bgHex);
    scene.fog.density = isLight ? 0.00095 : 0.0012;

    // Sky dome nebula theme sync
    skyDomeMat.uniforms.uBaseColor.value.setHex(bgHex);
    skyDomeMat.uniforms.uNebulaA.value.setHex(isLight ? 0xa5c0eb : 0x1e3b7a);
    skyDomeMat.uniforms.uNebulaB.value.setHex(isLight ? 0xd8c8ec : 0x4b2369);
    skyDomeMat.uniforms.uCoreGlow.value.setHex(isLight ? 0xf3e8d2 : 0x3b4e7e);
    skyDomeMat.uniforms.uOpacity.value = isLight ? 0.92 : nightDim;

    hemiLight.color.setHex(isLight ? 0xe0ecff : 0x6480b0);
    hemiLight.groundColor.setHex(isLight ? 0x94a3b8 : 0x162038);
    hemiLight.intensity = isLight ? 0.78 * nightDim : 0.65;
    renderer.toneMappingExposure = (isLight ? 1.06 : 1.16) * nightDim;

    const sunHex = dataNight === 'off' ? 0xffcf70 : dataNight === 'high' ? 0xf59e0b : 0xffb85c;
    sunSprite.material.color.setHex(sunHex);
    sunSprite.material.opacity = (isLight ? 0.56 : 0.92) * nightDim;
    flareStreak.material.color.setHex(sunHex);
    flareStreak.material.opacity = (isLight ? 0.16 : 0.46) * nightDim;

    starMat.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    starMat.color.setHex(isLight ? 0x1e293b : 0xffffff);
    starMat.opacity = (isLight ? 0.38 : 0.96) * nightDim;
    sparkMat.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    sparkMat.opacity = (isLight ? 0.18 : 0.58) * nightDim;

    orbitMeshes.forEach((m) => {
      m.material.color.setHex(isLight ? 0x334155 : 0x64748b);
      m.material.opacity = (isLight ? 0.36 : 0.22) * (dataNight === 'high' ? 0.75 : 1);
    });
    asteroidMat.color.setHex(isLight ? 0x64748b : 0xffffff);
  }
  subscribeTheme(applySolarTheme);

  // Camera & interaction state
  let pointerX = 0;
  let pointerY = 0;
  let camYaw = 0.25;
  let camPitch = 0.34;
  let camRadius = initialCam.radius;
  let targetRadius = initialCam.radius;
  let velYaw = 0;
  let velPitch = 0;
  let dragActive = false;
  let dragDistance = 0;
  let lastClientX = 0;
  let lastClientY = 0;
  let pinchStartDist = 0;
  let pinchStartRadius = initialCam.radius;
  let micLevel = 0;
  let agentPulse = 0;
  let paused = false;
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
  const uranusWorldPos = new THREE.Vector3();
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

    planetCard.classList.toggle('hidden', Boolean(body.hasWorkspace));
    flashTransitionOverlay(body.accentColor);

    if (body.id === 'sun') {
      targetRadius = 15;
    } else if (body.id === 'asteroid_belt') {
      targetRadius = 32;
    } else {
      targetRadius = Math.max(4.4, (body.orbit?.r || 0.75) * 5.2);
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
      }, isReduced ? 50 : 280);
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
      const dx = e.clientX - lastClientX;
      const dy = e.clientY - lastClientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      dragDistance += Math.abs(dx) + Math.abs(dy);
      velYaw = -dx * 0.006;
      velPitch = dy * 0.005;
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
    dragActive = true;
    dragDistance = 0;
    velYaw = 0;
    velPitch = 0;
    lastClientX = e.clientX;
    lastClientY = e.clientY;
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
    if (document.hidden || sceneSuspended) {
      rafId = null;
      return;
    }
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
        if (avgFps < 26 && effectiveAutoQuality !== 'low') {
          effectiveAutoQuality = 'low';
          applySceneSettings(s);
        }
      }
    }

    const baseScale = paused ? 0 : (s.reduceMotion ? 0.15 : (s.orbitSpeed ?? 1.0));
    const focusOrbitBrake = activeBody ? 0.08 : 1.0;
    const motionScale = baseScale * focusOrbitBrake;
    const tVal = paused ? sunMat.uniforms.uTime.value : elapsed;
    sunMat.uniforms.uTime.value = tVal;
    coronaMat.uniforms.uTime.value = tVal;
    sunMesh.rotation.y += dt * 0.048 * motionScale;
    asteroidBelt.rotation.y += dt * 0.03 * motionScale;
    asteroidMat.opacity = activeBody ? 0.45 : 1;
    asteroidMat.transparent = true;

    const hoveredId = hoveredHit?.userData?.planetId || '';
    for (const p of planets) {
      const isFocused = activeBody?.id === p.spec.id;
      const isHovered = hoveredId === p.spec.id;
      p.pivot.rotation.y += p.spec.speed * dt * 0.3 * motionScale;
      p.mesh.rotation.y += dt * 0.38 * (paused ? 0 : 1);
      if (p.cloudMesh) p.cloudMesh.rotation.y += dt * 0.12 * (paused ? 0 : 1);
      if (p.cloudOuter) p.cloudOuter.rotation.y += dt * 0.17 * (paused ? 0 : 1);
      if (p.moonPivot) p.moonPivot.rotation.y += dt * 1.45 * motionScale;

      const targetScale = p.spec.r * (isHovered ? 1.15 : isFocused ? 1.08 : 1.0);
      p.mesh.scale.setScalar(p.mesh.scale.x + (targetScale - p.mesh.scale.x) * 0.16);
      const targetOpacity = activeBody && !isFocused ? 0.42 : 1.0;
      p.mesh.material.opacity += (targetOpacity - p.mesh.material.opacity) * 0.1;
      const targetEmissive = isFocused ? 0.24 : isHovered ? 0.18 : 0.0;
      p.mesh.material.emissiveIntensity += (targetEmissive - p.mesh.material.emissiveIntensity) * 0.14;

      // Subtle orbit ring highlight for hovered or focused planet
      const targetOrbitOp = isFocused || isHovered ? 0.56 : 0.22;
      p.orbit.material.opacity += (targetOrbitOp - p.orbit.material.opacity) * 0.1;
    }

    if (saturnRingMat && saturnMeshRef) {
      saturnMeshRef.getWorldPosition(saturnWorldPos);
      saturnRingMat.uniforms.uPlanetPos.value.copy(saturnWorldPos);
    }
    if (uranusRingMat && uranusMeshRef) {
      uranusMeshRef.getWorldPosition(uranusWorldPos);
      uranusRingMat.uniforms.uPlanetPos.value.copy(uranusWorldPos);
    }

    if (!dragActive) {
      camYaw += velYaw;
      camPitch = Math.max(-0.55, Math.min(1.25, camPitch + velPitch));
      velYaw *= 0.92;
      velPitch *= 0.92;
    }

    const energy = 1 + micLevel * 0.35 + agentPulse * 0.14 * Math.sin(elapsed * 6);
    corona.scale.setScalar(6.4 * energy);
    sunSprite.scale.setScalar(22 + micLevel * 5.6);
    flareStreak.scale.set(42 + micLevel * 10, 3.6 + micLevel * 0.9, 1);

    // Subtle deep-space parallax & gentle star twinkling
    starField.rotation.y += dt * 0.004 * (paused ? 0 : 1);
    sparkStars.rotation.y -= dt * 0.0025 * (paused ? 0 : 1);
    if (!s.reduceMotion) {
      sparkMat.opacity = (document.documentElement.dataset.theme === 'light' ? 0.16 : 0.48) + 0.12 * Math.sin(elapsed * 1.8);
    }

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
        hoverHalo.scale.setScalar(20);
      }
      hoverHalo.position.copy(hoverWorldPos);
      if (body?.accentColor) hoverHalo.material.color.set(body.accentColor);
      hoverHalo.material.opacity = haloId === 'asteroid_belt' ? 0.25 : hoveredId ? 0.72 : 0.42;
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

    if (exploreActive && s.showLabels) {
      const w = window.innerWidth;
      const h = window.innerHeight;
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
    if (!document.hidden && !rafId) {
      clock.getDelta();
      animate();
    }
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
    setMicEnergy: (v) => {
      micLevel = v;
    },
    setAgentPulse: (v) => {
      agentPulse = v;
    },
    selectPlanetById,
    closePlanetCard,
  };
}
