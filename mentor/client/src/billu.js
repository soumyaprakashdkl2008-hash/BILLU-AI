import * as THREE from 'three';

    const rawApi = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
    const API_BASE = rawApi.endsWith('/api') ? '' : rawApi;
    const apiUrl = (p) => `${API_BASE}${p}`;

    // ================= 1. HIGH-RES GPU SHADERS & SEAMLESS 3D SOLAR SYSTEM =================
    const isLowPower = (navigator.hardwareConcurrency || 4) <= 4 || window.innerWidth <= 768;
    const TEX_W = isLowPower ? 512 : 1024;
    const TEX_H = isLowPower ? 256 : 512;

    // Fast 3D integer hash & trilinear value noise on the unit sphere (zero UV seams or pole pinching)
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
      const nxy0 = nx00 + (nx10 - nx00) * uy;
      const nxy1 = nx01 + (nx11 - nx01) * uy;
      return nxy0 + (nxy1 - nxy0) * uz;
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

    function createSeamlessPlanetMaps(kind, w = TEX_W, h = TEX_H) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const d = img.data;

      const needsRough = kind === 'earth';
      let roughCanvas = null, roughImg = null, rd = null;
      if (needsRough) {
        roughCanvas = document.createElement('canvas');
        roughCanvas.width = w; roughCanvas.height = h;
        roughImg = roughCanvas.getContext('2d').createImageData(w, h);
        rd = roughImg.data;
      }

      const needsBump = kind === 'mercury' || kind === 'mars' || kind === 'earth' || kind === 'moon';
      let bumpCanvas = null, bumpImg = null, bd = null;
      if (needsBump) {
        bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = w; bumpCanvas.height = h;
        bumpImg = bumpCanvas.getContext('2d').createImageData(w, h);
        bd = bumpImg.data;
      }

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
          const idx = (y * w + x) * 4;
          let r = 128, g = 128, b = 128, a = 255;
          let bump = 128, rough = 200;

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
              r = 240; g = 247; b = 255;
              bump = 175; rough = 165;
            } else if (cont > 0.505) {
              const elev = (cont - 0.505) * 3.4 + detail * 0.25;
              const arid = Math.max(0, 1 - Math.abs(lat - 0.32) * 3.6) * detail;
              r = Math.floor(38 + elev * 95 + arid * 68);
              g = Math.floor(108 + elev * 44 + arid * 22 - lat * 26);
              b = Math.floor(42 + elev * 28 + arid * 12);
              bump = Math.floor(Math.min(255, 130 + elev * 95));
              rough = 228;
            } else {
              const depth = cont / 0.505;
              r = Math.floor(8 + depth * 22);
              g = Math.floor(38 + depth * 72);
              b = Math.floor(108 + depth * 102);
              bump = 115;
              rough = 52; // specular ocean reflection
            }
          } else if (kind === 'clouds') {
            const warp = fbm3(sx * 2.5, sy * 2.5, sz * 2.5, 73, 3);
            const cl = fbm3(sx * 4.2 + warp, sy * 4.8, sz * 4.2 - warp, 79, 4);
            r = 255; g = 255; b = 255;
            a = cl > 0.52 ? Math.min(230, Math.floor((cl - 0.52) * 520)) : 0;
          } else if (kind === 'mars') {
            const terrain = fbm3(sx * 3.0, sy * 3.0, sz * 3.0, 88, 5);
            const darkPlains = fbm3(sx * 6.5, sy * 6.5, sz * 6.5, 93, 3);
            if (lat > 0.90 - terrain * 0.04) {
              r = 242; g = 236; b = 230; bump = 180;
            } else {
              const dust = terrain * 0.8 + darkPlains * 0.25;
              r = Math.floor(136 + dust * 102);
              g = Math.floor(54 + dust * 52);
              b = Math.floor(32 + dust * 30);
              bump = Math.floor(Math.min(255, 80 + dust * 155));
            }
          } else if (kind === 'jupiter') {
            const turb = fbm3(sx * 3.5, sy * 7.5, sz * 3.5, 99, 4) * 0.14;
            const bands = Math.sin((sy + turb) * Math.PI * 10);
            const fine = Math.cos((sy * 2.2 + turb * 1.6) * Math.PI * 12) * 0.4;
            // Great Red Spot positioned seamlessly on unit sphere
            const spotDist = Math.hypot(sx - 0.82, (sy + 0.28) * 1.6, sz - 0.48);
            if (spotDist < 0.24) {
              const rim = 1 - spotDist / 0.24;
              r = Math.floor(185 + rim * 45);
              g = Math.floor(82 + rim * 20);
              b = Math.floor(52 + rim * 12);
            } else {
              const vMix = bands * 0.7 + fine * 0.3;
              r = Math.floor(194 + vMix * 46);
              g = Math.floor(152 + vMix * 42);
              b = Math.floor(112 + vMix * 32);
            }
          } else if (kind === 'saturn') {
            const turb = fbm3(sx * 2.8, sy * 6.0, sz * 2.8, 111, 3) * 0.05;
            const band = Math.sin((sy + turb) * Math.PI * 13);
            r = Math.floor(216 + band * 26);
            g = Math.floor(190 + band * 24);
            b = Math.floor(134 + band * 20);
          } else if (kind === 'uranus') {
            const haze = fbm3(sx * 2.5, sy * 5.0, sz * 2.5, 121, 3) * 12;
            const band = Math.sin(sy * Math.PI * 6) * 10 + haze;
            r = Math.floor(124 + band);
            g = Math.floor(212 + band);
            b = Math.floor(225 + band);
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

          if (bd) {
            bd[idx] = bd[idx + 1] = bd[idx + 2] = bump;
            bd[idx + 3] = 255;
          }
          if (rd) {
            rd[idx] = rd[idx + 1] = rd[idx + 2] = rough;
            rd[idx + 3] = 255;
          }
        }
      }

      ctx.putImageData(img, 0, 0);
      const map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = THREE.RepeatWrapping;
      map.anisotropy = maxAnisotropy;

      let bumpMap = null;
      if (bumpCanvas) {
        bumpCanvas.getContext('2d').putImageData(bumpImg, 0, 0);
        bumpMap = new THREE.CanvasTexture(bumpCanvas);
        bumpMap.wrapS = THREE.RepeatWrapping;
      }

      let roughnessMap = null;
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
          if (t > 0.605 && t < 0.66) {
            alpha = 0.04; // Cassini Division
          } else if (t > 0.855 && t < 0.872) {
            alpha = 0.12; // Encke Gap
          } else {
            const rings = Math.sin(t * 140) * 0.18 + Math.cos(t * 47) * 0.22;
            const envelope = t < 0.24 ? (t - 0.05) * 3.0 : 0.78;
            alpha = Math.max(0.1, Math.min(0.94, envelope + rings));
          }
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

    const canvas = document.getElementById('solar-canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isLowPower ? 1.75 : 2.25));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x010308, 0.0018);

    function getResponsiveCameraConfig() {
      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      if (aspect < 0.75) return { fov: 62, radius: 68 };
      if (aspect < 1.1) return { fov: 56, radius: 58 };
      return { fov: 48, radius: 52 };
    }

    const initialCam = getResponsiveCameraConfig();
    const camera = new THREE.PerspectiveCamera(initialCam.fov, window.innerWidth / window.innerHeight, 0.1, 900);
    camera.position.set(0, 20, initialCam.radius);

    scene.add(new THREE.HemisphereLight(0x3b4d6b, 0x060912, 0.42));
    const sunLight = new THREE.PointLight(0xfff1d0, 4.8, 360, 0.65);
    scene.add(sunLight);

    // Multi-layer Starfield + Milky Way galactic dust band
    const starCount = isLowPower ? 2400 : 4000;
    const starPos = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const starPalette = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xbae6fd),
      new THREE.Color(0xfef08a),
      new THREE.Color(0xfed7aa),
      new THREE.Color(0xc4b5fd),
    ];
    for (let i = 0; i < starCount; i++) {
      const inBand = i < Math.floor(starCount * 0.45);
      const r = 130 + Math.random() * 320;
      const theta = Math.random() * Math.PI * 2;
      const phi = inBand
        ? Math.PI / 2 + (Math.random() - 0.5) * 0.36
        : Math.acos(2 * Math.random() - 1);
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
    const starField = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ size: 0.65, vertexColors: true, transparent: true, opacity: 0.94 })
    );
    starField.rotation.z = 0.38;
    scene.add(starField);

    const solarGroup = new THREE.Group();
    scene.add(solarGroup);

    // Shared high-resolution sphere geometry across all planets for GPU memory efficiency
    const unitSphereGeo = new THREE.SphereGeometry(1, isLowPower ? 40 : 64, isLowPower ? 40 : 64);

    // GPU-rendered animated Solar Plasma Shader (infinite resolution at any zoom)
    const sunMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        varying vec3 vObjPos;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vObjPos = normalize(position);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vObjPos;
        varying vec3 vNormal;
        varying vec3 vViewDir;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float noise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }

        float fbm(vec3 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 5; i++) {
            v += a * noise(p);
            p = p * 2.03 + vec3(1.7, 9.2, 4.1);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 p = vObjPos * 4.2 + vec3(uTime * 0.07, -uTime * 0.04, uTime * 0.05);
          float q = fbm(p);
          float cells = fbm(p * 1.9 + vec3(q * 1.8));
          float spots = smoothstep(0.28, 0.42, q);
          float heat = clamp(cells * 0.95 * spots + 0.18, 0.0, 1.0);
          float limb = pow(clamp(dot(vNormal, vViewDir), 0.0, 1.0), 0.5);

          vec3 darkSpot = vec3(0.55, 0.12, 0.02);
          vec3 plasma = vec3(1.0, 0.48, 0.06);
          vec3 core = vec3(1.0, 0.96, 0.78);
          vec3 col = mix(darkSpot, plasma, smoothstep(0.15, 0.55, heat));
          col = mix(col, core, smoothstep(0.58, 0.95, heat));
          col *= (0.45 + 0.75 * limb);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sunMesh = new THREE.Mesh(unitSphereGeo, sunMat);
    sunMesh.scale.setScalar(3.8);
    solarGroup.add(sunMesh);

    const coronaMat = new THREE.ShaderMaterial({
      uniforms: { glowColor: { value: new THREE.Color(0xff9d2e) } },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 glowColor;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(max(0.0, 0.86 - dot(vNormal, vViewDir)), 2.3);
          gl_FragColor = vec4(glowColor, rim * 0.88);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const corona = new THREE.Mesh(unitSphereGeo, coronaMat);
    corona.scale.setScalar(4.95);
    solarGroup.add(corona);

    const sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: createSunGlowTexture(),
        color: 0xffd27d,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sunSprite.scale.set(17.5, 17.5, 1);
    solarGroup.add(sunSprite);

    function createAtmosphereMesh(radius, hexColor, intensity = 0.65) {
      const atmo = new THREE.Mesh(
        unitSphereGeo,
        new THREE.ShaderMaterial({
          uniforms: { c: { value: new THREE.Color(hexColor) }, intensity: { value: intensity } },
          vertexShader: `
            varying vec3 vN; varying vec3 vV;
            void main() {
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vN = normalize(normalMatrix * normal);
              vV = normalize(-mv.xyz);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: `
            uniform vec3 c; uniform float intensity; varying vec3 vN; varying vec3 vV;
            void main() {
              float f = pow(max(0.0, 0.74 - dot(vN, vV)), 2.6);
              gl_FragColor = vec4(c, f * intensity);
            }
          `,
          transparent: true,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
          depthWrite: false,
        })
      );
      atmo.scale.setScalar(1.075);
      return atmo;
    }

    // Realistic Planets with orbital inclinations and atmospheric halos
    const planetSpecs = [
      { name: 'Mercury', kind: 'mercury', r: 0.42, dist: 6.8, speed: 0.85, tilt: 0.03, inc: 0.07, fact: 'Closest planet to the Sun; scarred with ancient craters and extreme temperature swings.' },
      { name: 'Venus', kind: 'venus', r: 0.68, dist: 9.6, speed: 0.62, tilt: 3.09, inc: 0.04, atmo: 0xfde68a, atmoI: 0.48, fact: 'Wrapped in thick sulfuric acid clouds with a runaway greenhouse atmosphere.' },
      { name: 'Earth', kind: 'earth', r: 0.75, dist: 12.8, speed: 0.48, tilt: 0.41, inc: 0.0, moon: true, clouds: true, atmo: 0x38bdf8, atmoI: 0.78, fact: 'Our home world—71% liquid oceans, dynamic cloud weather, and one stabilizing Moon.' },
      { name: 'Mars', kind: 'mars', r: 0.52, dist: 15.6, speed: 0.37, tilt: 0.44, inc: 0.03, atmo: 0xfb923c, atmoI: 0.38, fact: 'The Red Planet, colored by iron oxide dust and crowned with polar ice caps.' },
      { name: 'Jupiter', kind: 'jupiter', r: 1.68, dist: 21.6, speed: 0.22, tilt: 0.05, inc: -0.02, atmo: 0xfed7aa, atmoI: 0.32, fact: 'Largest gas giant, famous for banded ammonia clouds and the Great Red Spot storm.' },
      { name: 'Saturn', kind: 'saturn', r: 1.38, dist: 27.8, speed: 0.16, tilt: 0.47, inc: 0.04, ring: true, atmo: 0xfef3c7, atmoI: 0.3, fact: 'Adorned with vast icy rings divided by the dark Cassini Division.' },
      { name: 'Uranus', kind: 'uranus', r: 0.96, dist: 33.4, speed: 0.11, tilt: 1.71, inc: -0.02, thinRing: true, atmo: 0x67e8f9, atmoI: 0.45, fact: 'An ice giant that spins almost completely on its side with a pale methane-cyan glow.' },
      { name: 'Neptune', kind: 'neptune', r: 0.92, dist: 38.4, speed: 0.08, tilt: 0.49, inc: 0.03, atmo: 0x60a5fa, atmoI: 0.52, fact: 'The windiest distant ice giant, swept by supersonic storms in deep azure clouds.' },
    ];

    const ringTex = createSaturnRingTexture();
    const moonMaps = createSeamlessPlanetMaps('moon', 256, 128);
    const cloudMaps = createSeamlessPlanetMaps('clouds', TEX_W, TEX_H);
    let saturnRingMat = null;
    let saturnMeshRef = null;

    const planets = planetSpecs.map((spec, idx) => {
      const orbitPlane = new THREE.Group();
      orbitPlane.rotation.x = spec.inc;
      solarGroup.add(orbitPlane);

      const orbit = new THREE.Mesh(
        new THREE.RingGeometry(spec.dist - 0.024, spec.dist + 0.024, 160),
        new THREE.MeshBasicMaterial({ color: 0x64748b, side: THREE.DoubleSide, transparent: true, opacity: 0.2 })
      );
      orbit.rotation.x = Math.PI / 2;
      orbitPlane.add(orbit);

      const pivot = new THREE.Group();
      pivot.rotation.y = idx * 1.15;
      orbitPlane.add(pivot);

      const maps = createSeamlessPlanetMaps(spec.kind, TEX_W, TEX_H);
      const mesh = new THREE.Mesh(
        unitSphereGeo,
        new THREE.MeshStandardMaterial({
          map: maps.map,
          bumpMap: maps.bumpMap || maps.map,
          bumpScale: spec.kind === 'mercury' || spec.kind === 'mars' ? 0.045 : 0.014,
          roughnessMap: maps.roughnessMap || null,
          roughness: spec.kind === 'earth' ? 0.95 : 0.78,
          metalness: 0.06,
        })
      );
      mesh.scale.setScalar(spec.r);
      mesh.position.x = spec.dist;
      mesh.rotation.z = spec.tilt;
      mesh.userData = { planetSpec: spec };
      pivot.add(mesh);

      let cloudMesh = null;
      if (spec.clouds) {
        cloudMesh = new THREE.Mesh(
          unitSphereGeo,
          new THREE.MeshStandardMaterial({
            map: cloudMaps.map,
            transparent: true,
            opacity: 0.8,
            depthWrite: false,
            roughness: 0.95,
          })
        );
        cloudMesh.scale.setScalar(1.022);
        mesh.add(cloudMesh);
      }

      if (spec.atmo) {
        mesh.add(createAtmosphereMesh(spec.r, spec.atmo, spec.atmoI));
      }

      if (spec.ring) {
        const innerR = 1.38;
        const outerR = 2.48;
        const ringGeo = new THREE.RingGeometry(innerR, outerR, 128, 1);
        const posAttr = ringGeo.attributes.position;
        const uvAttr = ringGeo.attributes.uv;
        for (let i = 0; i < posAttr.count; i++) {
          const x = posAttr.getX(i), y = posAttr.getY(i);
          const radius = Math.hypot(x, y);
          uvAttr.setXY(i, (radius - innerR) / (outerR - innerR), 0.5);
        }

        // Custom shader casts Saturn's real spherical shadow across its own rings
        saturnRingMat = new THREE.ShaderMaterial({
          uniforms: {
            uRingTex: { value: ringTex },
            uPlanetPos: { value: new THREE.Vector3() },
            uPlanetRadius: { value: spec.r },
          },
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vWorldPos;
            void main() {
              vUv = uv;
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vWorldPos = wp.xyz;
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform sampler2D uRingTex;
            uniform vec3 uPlanetPos;
            uniform float uPlanetRadius;
            varying vec2 vUv;
            varying vec3 vWorldPos;
            void main() {
              vec4 texel = texture2D(uRingTex, vUv);
              if (texel.a < 0.02) discard;
              vec3 toSun = normalize(-vWorldPos);
              vec3 oc = vWorldPos - uPlanetPos;
              float b = dot(oc, toSun);
              float shade = 1.0;
              if (b < 0.0) {
                float distToRay = length(oc - toSun * b);
                shade = mix(0.14, 1.0, smoothstep(uPlanetRadius * 0.96, uPlanetRadius * 1.06, distToRay));
              }
              gl_FragColor = vec4(texel.rgb * shade, texel.a * 0.94);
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
        const moon = new THREE.Mesh(
          unitSphereGeo,
          new THREE.MeshStandardMaterial({
            map: moonMaps.map,
            bumpMap: moonMaps.bumpMap || moonMaps.map,
            bumpScale: 0.03,
            roughness: 0.92,
          })
        );
        moon.scale.setScalar(0.24);
        moon.position.x = 1.95;
        moonPivot.add(moon);
        mesh.add(moonPivot);
      }

      return { spec, pivot, mesh, cloudMesh, moonPivot };
    });

    // Asteroid Belt (between Mars and Jupiter)
    const asteroidCount = isLowPower ? 550 : 1000;
    const asteroidGeo = new THREE.DodecahedronGeometry(0.08, 0);
    const asteroidMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9, metalness: 0.12 });
    const asteroidBelt = new THREE.InstancedMesh(asteroidGeo, asteroidMat, asteroidCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < asteroidCount; i++) {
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

    // Screen Movement, Touch Drag + Momentum Inertia, Pinch Zoom, Scroll & Planet Click Raycasting
    let pointerX = 0, pointerY = 0;
    let camYaw = 0.25, camPitch = 0.34, camRadius = initialCam.radius, targetRadius = initialCam.radius;
    let velYaw = 0, velPitch = 0;
    let dragActive = false, dragDistance = 0;
    let lastClientX = 0, lastClientY = 0;
    let pinchStartDist = 0, pinchStartRadius = initialCam.radius;
    let micLevel = 0, agentPulse = 0;
    let activePlanetSpec = null;
    const lookTarget = new THREE.Vector3(0, 0, 0);
    const desiredLook = new THREE.Vector3(0, 0, 0);
    const saturnWorldPos = new THREE.Vector3();
    const activePlanetWorldPos = new THREE.Vector3();

    const raycaster = new THREE.Raycaster();
    const ndcPointer = new THREE.Vector2();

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
      const wasClick = dragActive && dragDistance < 8 && e.target === canvas;
      dragActive = false;
      if (!wasClick) return;
      ndcPointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      ndcPointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
      raycaster.setFromCamera(ndcPointer, camera);
      const hits = raycaster.intersectObjects(planets.map((p) => p.mesh), false);
      if (hits.length) {
        const spec = hits[0].object.userData.planetSpec;
        if (spec) showPlanetCard(spec);
      }
    });

    canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        dragActive = false;
        pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        pinchStartRadius = targetRadius;
      }
    }, { passive: true });

    canvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && pinchStartDist > 0) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const scale = pinchStartDist / Math.max(10, dist);
        targetRadius = Math.max(4, Math.min(95, pinchStartRadius * scale));
      }
    }, { passive: true });

    window.addEventListener('wheel', (e) => {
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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isLowPower ? 1.75 : 2.25));
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.resetCameraView = () => {
      camYaw = 0.25;
      camPitch = 0.34;
      velYaw = 0;
      velPitch = 0;
      targetRadius = getResponsiveCameraConfig().radius;
      closePlanetCard();
    };

    const clock = new THREE.Clock();
    let rafId = null;

    function animate() {
      if (document.hidden) {
        rafId = null;
        return;
      }
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      sunMat.uniforms.uTime.value = elapsed;
      sunMesh.rotation.y += dt * 0.05;
      asteroidBelt.rotation.y += dt * 0.032;

      for (const p of planets) {
        p.pivot.rotation.y += p.spec.speed * dt * 0.3;
        p.mesh.rotation.y += dt * 0.42;
        if (p.cloudMesh) p.cloudMesh.rotation.y += dt * 0.14;
        if (p.moonPivot) p.moonPivot.rotation.y += dt * 1.5;
      }

      if (saturnRingMat && saturnMeshRef) {
        saturnMeshRef.getWorldPosition(saturnWorldPos);
        saturnRingMat.uniforms.uPlanetPos.value.copy(saturnWorldPos);
      }

      if (!dragActive) {
        camYaw += velYaw;
        camPitch = Math.max(-0.55, Math.min(1.25, camPitch + velPitch));
        velYaw *= 0.92;
        velPitch *= 0.92;
      }

      const energy = 1 + micLevel * 0.35 + agentPulse * 0.14 * Math.sin(elapsed * 6);
      corona.scale.setScalar(4.95 / 3.8 * 3.8 * energy);
      sunSprite.scale.setScalar(17.5 + micLevel * 5);
      starField.rotation.y += dt * 0.006;

      if (activePlanetSpec) {
        const targetObj = planets.find((p) => p.spec === activePlanetSpec);
        if (targetObj) {
          targetObj.mesh.getWorldPosition(activePlanetWorldPos);
          desiredLook.copy(activePlanetWorldPos);
        }
      } else {
        desiredLook.set(0, 0, 0);
      }
      lookTarget.lerp(desiredLook, 0.08);

      camRadius += (targetRadius - camRadius) * 0.09;
      const desiredYaw = camYaw + pointerX * 0.65;
      const desiredPitch = camPitch + pointerY * 0.32;

      const targetX = lookTarget.x + Math.sin(desiredYaw) * Math.cos(desiredPitch) * camRadius;
      const targetY = lookTarget.y + Math.sin(desiredPitch) * camRadius;
      const targetZ = lookTarget.z + Math.cos(desiredYaw) * Math.cos(desiredPitch) * camRadius;

      camera.position.x += (targetX - camera.position.x) * 0.08;
      camera.position.y += (targetY - camera.position.y) * 0.08;
      camera.position.z += (targetZ - camera.position.z) * 0.08;
      camera.lookAt(lookTarget);

      solarGroup.rotation.z = -pointerX * 0.06;
      renderer.render(scene, camera);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !rafId) {
        clock.getDelta();
        animate();
      }
    });
    animate();

    // ================= 2. WEBSITE NAV, PLANET CARDS & PANELS =================
    function showPlanetCard(spec) {
      activePlanetSpec = spec;
      document.getElementById('planet-title').textContent = `🪐 ${spec.name}`;
      document.getElementById('planet-desc').textContent = spec.fact;
      document.getElementById('planet-card').classList.remove('hidden');
      targetRadius = Math.max(4.5, spec.r * 5.2);
    }

    window.closePlanetCard = () => {
      activePlanetSpec = null;
      document.getElementById('planet-card').classList.add('hidden');
      targetRadius = getResponsiveCameraConfig().radius;
    };

    window.askAboutPlanet = () => {
      if (!activePlanetSpec) return;
      setMode('chat');
      msgInput.value = `Explain ${activePlanetSpec.name} to me simply with an interesting fact!`;
      send();
    };

    window.setMode = (mode) => {
      const chatShell = document.getElementById('chat-shell');
      const navChat = document.getElementById('nav-chat');
      const navExplore = document.getElementById('nav-explore');
      if (mode === 'explore') {
        chatShell.classList.add('explore-hidden');
        navExplore.classList.add('active');
        navChat.classList.remove('active');
      } else {
        chatShell.classList.remove('explore-hidden');
        navChat.classList.add('active');
        navExplore.classList.remove('active');
      }
    };

    window.toggleSidePanel = (which) => {
      const memPanel = document.getElementById('memory-panel');
      const notesPanel = document.getElementById('notes-panel');
      const memBtn = document.getElementById('nav-memory');
      const notesBtn = document.getElementById('nav-notes');
      const target = which === 'memory' ? memPanel : notesPanel;
      const btn = which === 'memory' ? memBtn : notesBtn;

      if (window.innerWidth <= 880) {
        (which === 'memory' ? notesPanel : memPanel).classList.remove('mobile-open');
        target.classList.toggle('mobile-open');
      } else {
        const isHidden = target.classList.toggle('hidden');
        btn.classList.toggle('active', !isHidden);
      }
      if (which === 'notes') loadKnowledgeNotes();
    };

    async function loadHealthAndNotes() {
      try {
        const health = await (await fetch(apiUrl('/health'))).json();
        document.getElementById('health-pill').innerHTML =
          `<span class="dot"></span><span>${health.model} · ${health.knowledgeFiles} note(s)</span>`;
      } catch {
        // ignore
      }
      loadKnowledgeNotes();
    }

    async function loadKnowledgeNotes() {
      try {
        const res = await fetch(apiUrl('/knowledge'));
        const data = await res.json();
        const el = document.getElementById('notes-list');
        if (!data.files?.length) {
          el.textContent = 'Drop .txt or .md files into the knowledge/ folder.';
          return;
        }
        el.innerHTML = '';
        data.files.forEach((f) => {
          const item = document.createElement('div');
          item.className = 'mem-item';
          item.textContent = `📄 ${f}`;
          el.appendChild(item);
        });
      } catch {
        // ignore
      }
    }

    // ================= 3. AUTH & MEMORY PANEL =================
    const TOKEN_KEY = 'billu_auth_token';
    let selectedProvider = 'email';
    let authMode = 'login';
    let providerMap = {};

    const loginView = document.getElementById('login-view');
    const appView = document.getElementById('app-view');
    const oauthNote = document.getElementById('oauth-note');
    const passwordWrap = document.getElementById('password-wrap');
    const authModeToggle = document.getElementById('auth-mode-toggle');
    const loginErr = document.getElementById('login-error');
    const memoryList = document.getElementById('memory-list');

    async function loadProviders() {
      try {
        providerMap = await (await fetch(apiUrl('/auth/providers'))).json();
      } catch {
        providerMap = {};
      }
    }

    window.toggleAuthMode = () => {
      selectedProvider = 'email';
      authMode = authMode === 'login' ? 'signup' : 'login';
      passwordWrap.classList.remove('hidden');
      oauthNote.classList.add('hidden');
      loginErr.classList.add('hidden');
      authModeToggle.textContent =
        authMode === 'login' ? 'New user? Create account' : 'Already have an account? Sign in';
      document.getElementById('login-submit-btn').textContent =
        authMode === 'login' ? 'Sign in to BILLU AI 🐱' : 'Create Supabase Account 🐱';
    };

    window.openProviderLogin = (provider) => {
      loginErr.classList.add('hidden');
      const info = providerMap[provider];
      const label = info?.label || provider;

      if (info?.configured) {
        window.location.href = apiUrl(`/auth/oauth/${provider}`);
        return;
      }

      selectedProvider = provider;
      passwordWrap.classList.add('hidden');
      oauthNote.classList.remove('hidden');
      oauthNote.textContent = `${label} OAuth is not enabled in Supabase Authentication yet (enable it under Supabase → Authentication → Providers for live OAuth). Enter your name & email below for local ${label} sign-in.`;
      document.getElementById('login-submit-btn').textContent = `Launch with ${label} 🐱`;
      document.getElementById('login-email').focus();
    };

    window.submitLogin = async (e) => {
      e.preventDefault();
      loginErr.classList.add('hidden');
      const name = document.getElementById('login-name').value.trim();
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      try {
        const res = await fetch(apiUrl('/auth/login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: authMode,
            provider: selectedProvider,
            name,
            email,
            password: selectedProvider === 'email' ? password : '',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Sign-in failed');
        if (data.needsConfirmation) {
          oauthNote.classList.remove('hidden');
          oauthNote.textContent = data.message;
          return;
        }
        enterWorkspace(data.token, data.user, data.profile);
      } catch (err) {
        loginErr.textContent = err.message;
        loginErr.classList.remove('hidden');
      }
    };

    window.guestLogin = async () => {
      try {
        const res = await fetch(apiUrl('/auth/login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'guest', name: 'Soumya', email: '' }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Sign-in failed');
        enterWorkspace(data.token, data.user, data.profile);
      } catch (err) {
        loginErr.textContent = err.message;
        loginErr.classList.remove('hidden');
      }
    };

    window.signOut = () => {
      localStorage.removeItem(TOKEN_KEY);
      document.getElementById('chat').innerHTML = '';
      appView.classList.add('hidden');
      loginView.classList.remove('hidden');
    };

    function renderProfile(profile) {
      const entries = Object.entries(profile || {}).filter(([k]) => k !== 'account_provider');
      memoryList.innerHTML = '';
      for (const [k, v] of entries) {
        const item = document.createElement('div');
        item.className = 'mem-item';
        item.innerHTML = `<div class="mem-key"></div><div class="mem-val"></div>`;
        item.querySelector('.mem-key').textContent = k;
        item.querySelector('.mem-val').textContent = String(v || '').trim() || '—';
        memoryList.appendChild(item);
      }
    }

    async function loadHistory(token) {
      try {
        const res = await fetch(apiUrl('/chat/history'), {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) return false;
        const data = await res.json();
        if (Array.isArray(data.messages) && data.messages.length) {
          for (const m of data.messages) {
            addBubble(m.content, m.role === 'user' ? 'me' : 'bot');
          }
          return true;
        }
      } catch {}
      return false;
    }

    async function enterWorkspace(token, user, profile) {
      localStorage.setItem(TOKEN_KEY, token);
      document.getElementById('account-pill').textContent =
        `${user.provider.toUpperCase()} · ${user.name || user.email || 'Friend'}`;
      renderProfile(profile);
      loginView.classList.add('hidden');
      appView.classList.remove('hidden');
      loadHealthAndNotes();
      if (!document.getElementById('chat').children.length) {
        const loaded = await loadHistory(token);
        if (!loaded) {
          addBubble(`Meow ${user.name || 'there'}! 🐱 Welcome to BILLU AI. Move your screen to orbit the 3D solar system, click any planet to inspect it, drop notes with +, or speak using the mic.`, 'bot');
        }
      }
      document.getElementById('msg').focus();
    }

    async function tryRestoreSession() {
      // Handle Supabase OAuth callback fragment (#access_token=...)
      if (window.location.hash && window.location.hash.includes('access_token=')) {
        const params = new URLSearchParams(window.location.hash.slice(1));
        const accessToken = params.get('access_token');
        history.replaceState(null, '', window.location.pathname + window.location.search);
        if (accessToken) {
          try {
            const res = await fetch(apiUrl('/auth/session'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ accessToken }),
            });
            if (res.ok) {
              const data = await res.json();
              enterWorkspace(data.token, data.user, data.profile);
              return;
            }
          } catch {}
        }
      }

      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) return;
      try {
        const res = await fetch(apiUrl('/auth/me'), { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error('expired');
        const data = await res.json();
        enterWorkspace(token, data.user, data.profile);
      } catch {
        localStorage.removeItem(TOKEN_KEY);
      }
    }

    async function refreshProfile() {
      const token = localStorage.getItem(TOKEN_KEY);
      try {
        const res = await fetch(apiUrl('/profile'), { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (res.ok) renderProfile(await res.json());
      } catch {}
    }

    // ================= 4. VOICE PACK =================
    const VOICE_PACKS = {
      warm_purr: { pitch: 1.08, rate: 0.98 },
      crisp_tutor: { pitch: 1.0, rate: 1.05 },
      playful_kit: { pitch: 1.28, rate: 1.08 },
      deep_mentor: { pitch: 0.85, rate: 0.93 },
      off: null,
    };

    const voiceTray = document.getElementById('voice-tray');
    const ttsBtn = document.getElementById('tts-btn');
    const voicePackSelect = document.getElementById('voice-pack-select');
    const systemVoiceSelect = document.getElementById('system-voice-select');
    let availableVoices = [];

    function populateVoices() {
      if (!window.speechSynthesis) return;
      availableVoices = window.speechSynthesis.getVoices();
      systemVoiceSelect.innerHTML = '';
      if (!availableVoices.length) {
        const opt = document.createElement('option');
        opt.textContent = 'Default Browser Voice';
        systemVoiceSelect.appendChild(opt);
        return;
      }
      availableVoices.forEach((v, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = `${v.name} (${v.lang})`;
        if (v.lang.startsWith('en') && v.default) opt.selected = true;
        systemVoiceSelect.appendChild(opt);
      });
    }

    if (window.speechSynthesis) {
      populateVoices();
      window.speechSynthesis.onvoiceschanged = populateVoices;
    }

    window.toggleVoiceTray = () => {
      const hidden = voiceTray.classList.toggle('hidden');
      ttsBtn.classList.toggle('active', !hidden || voicePackSelect.value !== 'off');
    };

    window.onVoicePackChange = () => {
      const active = voicePackSelect.value !== 'off';
      ttsBtn.classList.toggle('active', active || !voiceTray.classList.contains('hidden'));
      if (!active && window.speechSynthesis) window.speechSynthesis.cancel();
    };

    function speakText(text) {
      const preset = VOICE_PACKS[voicePackSelect.value];
      if (!preset || !window.speechSynthesis || !text) return;
      const clean = text.replace(/🐱|🐾/g, '').trim();
      if (!clean) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.pitch = preset.pitch;
      utter.rate = preset.rate;
      const vIdx = Number(systemVoiceSelect.value);
      if (availableVoices[vIdx]) utter.voice = availableVoices[vIdx];
      window.speechSynthesis.speak(utter);
    }

    window.testVoicePack = () => {
      if (voicePackSelect.value === 'off') voicePackSelect.value = 'warm_purr';
      speakText('Meow! I am BILLU AI, your personal study assistant. Ready to explore the solar system!');
    };

    // ================= 5. FILES & DOCUMENTS =================
    const fileTray = document.getElementById('file-tray');
    const attachBtn = document.getElementById('attach-btn');
    const fileInput = document.getElementById('file-input');
    const dropzone = document.getElementById('dropzone');
    const attachedList = document.getElementById('attached-list');
    const attachedFiles = [];

    window.toggleFileTray = () => {
      const isHidden = fileTray.classList.toggle('hidden');
      attachBtn.classList.toggle('active', !isHidden);
    };

    function formatSize(bytes) {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }

    function renderAttachments() {
      attachedList.innerHTML = '';
      attachedFiles.forEach((f, idx) => {
        const chip = document.createElement('span');
        chip.className = 'file-chip';
        const label = document.createElement('span');
        label.textContent = `${f.name} (${formatSize(f.size)})`;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = '×';
        rm.onclick = () => { attachedFiles.splice(idx, 1); renderAttachments(); };
        chip.append(label, rm);
        attachedList.appendChild(chip);
      });
    }

    function isTextFile(file) {
      const textExt = /\.(txt|md|csv|json|js|mjs|cjs|ts|tsx|jsx|py|html|css|xml|yaml|yml|log|sql)$/i;
      return file.type.startsWith('text/') || file.type === 'application/json' || textExt.test(file.name);
    }

    async function handleFiles(fileList) {
      for (const file of Array.from(fileList)) {
        if (attachedFiles.length >= 5) break;
        if (file.size > 8 * 1024 * 1024) {
          addBubble(`Skipped "${file.name}" (max 8 MB per file).`, 'err');
          continue;
        }
        if (isTextFile(file)) {
          attachedFiles.push({
            name: file.name, size: file.size, mimeType: file.type || 'text/plain', textContent: await file.text(),
          });
        } else {
          const base64Data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const res = String(reader.result || '');
              resolve(res.includes(',') ? res.split(',')[1] : res);
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          attachedFiles.push({
            name: file.name, size: file.size, mimeType: file.type || 'application/octet-stream', base64Data,
          });
        }
      }
      if (attachedFiles.length) {
        fileTray.classList.remove('hidden');
        attachBtn.classList.add('active');
      }
      renderAttachments();
    }

    fileInput.addEventListener('change', (e) => { handleFiles(e.target.files); fileInput.value = ''; });
    ['dragenter', 'dragover'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); }));
    dropzone.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));

    // ================= 6. MICROPHONE =================
    const micBtn = document.getElementById('mic-btn');
    const micStatus = document.getElementById('mic-status');
    let micStream = null, audioCtx = null, analyser = null, recognition = null, recording = false;

    function stopMic() {
      recording = false;
      micLevel = 0;
      micBtn.classList.remove('recording');
      if (recognition) { try { recognition.stop(); } catch {} recognition = null; }
      if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
      if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; analyser = null; }
      micStatus.textContent = '';
    }

    function monitorMicLevel() {
      if (!recording || !analyser) return;
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((a, b) => a + b, 0) / data.length;
      micLevel = Math.min(1, avg / 90);
      requestAnimationFrame(monitorMicLevel);
    }

    window.toggleMic = async () => {
      if (recording) { stopMic(); return; }
      if (!navigator.mediaDevices?.getUserMedia) {
        micStatus.textContent = 'Microphone requires localhost or HTTPS in this browser.';
        return;
      }
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recording = true;
        micBtn.classList.add('recording');
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          const src = audioCtx.createMediaStreamSource(micStream);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          monitorMicLevel();
        }
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (SpeechRec) {
          recognition = new SpeechRec();
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.lang = 'en-US';
          const baseText = msgInput.value.trim();
          recognition.onresult = (event) => {
            let transcript = '';
            for (let i = 0; i < event.results.length; i++) transcript += event.results[i][0].transcript;
            msgInput.value = baseText ? `${baseText} ${transcript.trim()}` : transcript.trim();
            autoResize();
          };
          recognition.onerror = (ev) => { micStatus.textContent = `Mic active · ${ev.error}`; };
          recognition.onend = () => { if (recording) stopMic(); };
          recognition.start();
          micStatus.textContent = '🎤 Listening — speak now, tap mic again to stop.';
        } else {
          micStatus.textContent = '🎤 Microphone allowed (live speech-to-text requires Chrome or Edge).';
        }
      } catch (err) {
        stopMic();
        micStatus.textContent = `Microphone denied or unavailable: ${err.message}`;
      }
    };

    // ================= 7. CHAT & STREAMING =================
    const chatEl = document.getElementById('chat');
    const msgInput = document.getElementById('msg');
    const sendBtn = document.getElementById('send-btn');

    window.clearChat = async () => {
      const token = localStorage.getItem(TOKEN_KEY);
      chatEl.innerHTML = '';
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      try {
        await fetch(apiUrl('/chat/clear'), { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {} });
      } catch {}
      addBubble('Chat cleared! 🐱 Ask BILLU AI anything.', 'bot');
    };

    function autoResize() {
      msgInput.style.height = 'auto';
      msgInput.style.height = `${Math.min(msgInput.scrollHeight, 130)}px`;
    }
    msgInput.addEventListener('input', autoResize);
    msgInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (!sendBtn.disabled) send();
      }
    });

    function addBubble(text, cls, files = []) {
      const div = document.createElement('div');
      div.className = `bubble ${cls}`;
      const sender = document.createElement('div');
      sender.className = 'bubble-sender';
      sender.textContent = cls === 'me' ? 'You' : cls === 'err' ? '🐱 BILLU AI (Notice)' : '🐱 BILLU AI';
      div.appendChild(sender);

      if (files.length) {
        const fRow = document.createElement('div');
        fRow.className = 'bubble-files';
        files.forEach((f) => {
          const tag = document.createElement('span');
          tag.className = 'file-tag';
          tag.textContent = f.name;
          fRow.appendChild(tag);
        });
        div.appendChild(fRow);
      }

      const span = document.createElement('span');
      span.textContent = text;
      div.appendChild(span);
      chatEl.appendChild(div);
      chatEl.scrollTop = chatEl.scrollHeight;
      return span;
    }

    window.send = async () => {
      const message = msgInput.value.trim();
      if ((!message && !attachedFiles.length) || sendBtn.disabled) return;
      if (recording) stopMic();
      setMode('chat');

      const filesToSend = attachedFiles.splice(0, attachedFiles.length);
      renderAttachments();
      if (!fileTray.classList.contains('hidden')) toggleFileTray();

      addBubble(message || '(Attached files)', 'me', filesToSend);
      msgInput.value = '';
      autoResize();
      sendBtn.disabled = true;
      agentPulse = 1;

      const botSpan = addBubble('BILLU AI is typing', 'bot');
      botSpan.classList.add('typing-dots');
      let hasText = false;
      const token = localStorage.getItem(TOKEN_KEY);

      try {
        const res = await fetch(apiUrl('/chat/stream'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ message, attachments: filesToSend }),
        });
        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            for (const line of frame.split('\n')) {
              if (!line.startsWith('data: ')) continue;
              const payload = JSON.parse(line.slice(6));
              if (payload.error) {
                botSpan.classList.remove('typing-dots');
                botSpan.parentElement.className = 'bubble err';
                botSpan.textContent = payload.error;
                hasText = true;
              } else if (payload.delta) {
                if (!hasText) {
                  botSpan.classList.remove('typing-dots');
                  botSpan.textContent = '';
                  hasText = true;
                }
                botSpan.textContent += payload.delta;
                chatEl.scrollTop = chatEl.scrollHeight;
              }
            }
          }
        }

        botSpan.classList.remove('typing-dots');
        if (!hasText) botSpan.textContent = '(No response)';
        if (hasText && voicePackSelect.value !== 'off') speakText(botSpan.textContent);
        refreshProfile();
      } catch (err) {
        botSpan.classList.remove('typing-dots');
        botSpan.parentElement.className = 'bubble err';
        botSpan.textContent = `Request failed: ${err.message}`;
      } finally {
        agentPulse = 0;
        sendBtn.disabled = false;
        msgInput.focus();
      }
    };

    loadProviders().then(tryRestoreSession);
