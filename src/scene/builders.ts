import * as THREE from 'three';
import type {
  AsteroidBeltConfig,
  PlanetData,
  ScaleMode,
  StarData,
  StarSystemData,
} from '../astronomy/types';
import { computeHabitableZoneAU, mapAuToSceneRadius } from '../astronomy/kepler';
import {
  createEclipticDialTexture,
  createPlanetTextures,
  createRingTexture,
  createStarCoronaTexture,
} from './textures';

export interface StarBuildResult {
  group: THREE.Group;
  pickProxy: THREE.Mesh;
  photosphereMaterial: THREE.ShaderMaterial;
  prominenceGroup: THREE.Group;
  selectionReticle: THREE.Group;
}

export interface MoonRuntime {
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  periodDays: number;
  initialAngleRad: number;
}

export interface PlanetBuildResult {
  rootGroup: THREE.Group;
  tiltGroup: THREE.Group;
  surfaceMesh: THREE.Mesh;
  cloudMesh?: THREE.Mesh;
  atmosphereMaterial?: THREE.ShaderMaterial;
  axisGuideGroup: THREE.Group;
  selectionReticle: THREE.Group;
  pickProxy: THREE.Mesh;
  moons: MoonRuntime[];
}

/**
 * Create a radial-UV RingGeometry so 1D radial textures map cleanly from innerRadius to outerRadius.
 */
function createRadialRingGeometry(
  innerRadius: number,
  outerRadius: number,
  segments = 96,
): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(innerRadius, outerRadius, segments, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const v3 = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v3.fromBufferAttribute(pos, i);
    const r = v3.length();
    const u = (r - innerRadius) / Math.max(1e-5, outerRadius - innerRadius);
    const angle = (Math.atan2(v3.y, v3.x) + Math.PI) / (Math.PI * 2);
    uv.setXY(i, u, angle);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Build a precision 4-arc segmented gimbal reticle that frames a focused celestial body.
 */
export function buildSelectionReticle(radius: number, accentHex = '#f59e0b'): THREE.Group {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 0.3,
    metalness: 0.85,
    roughness: 0.24,
    transparent: true,
    opacity: 0.72,
  });

  const tubeRadius = Math.max(0.012, radius * 0.0055);
  const arcLength = Math.PI * 0.32;
  for (let i = 0; i < 4; i++) {
    const startAngle = i * (Math.PI / 2) + 0.16;
    const arcGeo = new THREE.TorusGeometry(radius, tubeRadius, 8, 28, arcLength);
    const arcMesh = new THREE.Mesh(arcGeo, ringMat);
    arcMesh.rotation.x = Math.PI / 2;
    arcMesh.rotation.z = startAngle;
    group.add(arcMesh);
  }

  // Subtle cardinal calibration ticks
  const tickGeo = new THREE.BoxGeometry(Math.max(0.05, radius * 0.055), tubeRadius * 1.4, tubeRadius * 1.4);
  for (let i = 0; i < 4; i++) {
    const angle = i * (Math.PI / 2);
    const tick = new THREE.Mesh(tickGeo, ringMat);
    tick.position.set(
      Math.cos(angle) * (radius + radius * 0.035),
      0,
      Math.sin(angle) * (radius + radius * 0.035),
    );
    tick.rotation.y = -angle;
    group.add(tick);
  }

  group.visible = false;
  return group;
}

/**
 * Build a composite multi-part central star (photosphere shader, Fresnel chromosphere,
 * magnetic TubeGeometry coronal prominences, radial corona glow, and brushed-metal equatorial collar).
 */
export function buildCompositeStar(star: StarData): StarBuildResult {
  const group = new THREE.Group();
  group.name = `star-${star.id}`;

  const coreColor = new THREE.Color(star.coreColor);
  const coronaColor = new THREE.Color(star.coronaColor);

  // 1. Primary Photosphere with animated convective plasma granulation GLSL shader
  const photosphereMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: coreColor },
      uCoronaColor: { value: coronaColor },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;

      void main() {
        vPos = position;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uCoronaColor;
      varying vec3 vNormal;
      varying vec3 vPos;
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
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.08 + vec3(0.17, -0.23, 0.13);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 nPos = normalize(vPos) * 4.4;
        float gran1 = fbm(nPos + vec3(uTime * 0.14, -uTime * 0.09, uTime * 0.11));
        float gran2 = fbm(nPos * 2.2 - vec3(uTime * 0.22, uTime * 0.16, -uTime * 0.1));
        float plasma = clamp(gran1 * 0.65 + gran2 * 0.45, 0.0, 1.0);

        float ndv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
        float limb = pow(ndv, 0.52);

        vec3 darkSpot = uCoronaColor * 0.62;
        vec3 midTone = mix(uCoronaColor, uCoreColor, smoothstep(0.24, 0.78, plasma));
        vec3 brightCell = mix(uCoreColor, vec3(1.0, 0.99, 0.95), smoothstep(0.66, 0.95, plasma));
        vec3 col = mix(darkSpot, brightCell, limb * 0.85 + 0.15);
        col = mix(midTone, col, 0.72) * 1.28;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const photosphere = new THREE.Mesh(
    new THREE.SphereGeometry(star.visualRadius, 48, 36),
    photosphereMaterial,
  );
  group.add(photosphere);

  // 2. Inner Fresnel Chromosphere Shell
  const chromoMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: coronaColor },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float fresnel = pow(1.0 - max(0.0, dot(normalize(vNormal), normalize(vViewDir))), 2.6);
        gl_FragColor = vec4(uColor * 1.35, fresnel * 0.75);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const chromosphere = new THREE.Mesh(
    new THREE.SphereGeometry(star.visualRadius * 1.09, 36, 28),
    chromoMat,
  );
  group.add(chromosphere);

  // 3. Magnetic Coronal Prominence Arches (TubeGeometry loops)
  const prominenceGroup = new THREE.Group();
  const promMat = new THREE.MeshBasicMaterial({
    color: coronaColor,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const r = star.visualRadius;
  for (let i = 0; i < 4; i++) {
    const phi = (i / 4) * Math.PI * 2 + 0.45;
    const tilt = (i % 2 === 0 ? 1 : -1) * (0.28 + i * 0.14);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(r * 0.92, -r * 0.24, 0),
      new THREE.Vector3(r * 1.18, -r * 0.11, r * 0.08),
      new THREE.Vector3(r * 1.24, r * 0.06, -r * 0.05),
      new THREE.Vector3(r * 0.92, r * 0.24, 0),
    ]);
    const tubeGeo = new THREE.TubeGeometry(curve, 24, r * 0.022, 6, false);
    const arch = new THREE.Mesh(tubeGeo, promMat);
    arch.rotation.set(tilt, phi, 0);
    prominenceGroup.add(arch);
  }
  group.add(prominenceGroup);

  // 4. Outer Volumetric Radial Corona Sprite
  const coronaSpriteMat = new THREE.SpriteMaterial({
    map: createStarCoronaTexture(),
    color: coronaColor,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coronaSprite = new THREE.Sprite(coronaSpriteMat);
  const spriteScale = star.visualRadius * 4.4;
  coronaSprite.scale.set(spriteScale, spriteScale, 1);
  group.add(coronaSprite);

  // 5. Focus Selection Reticle
  const selectionReticle = buildSelectionReticle(star.visualRadius * 1.48, '#f59e0b');
  group.add(selectionReticle);

  // 7. Raycast Pick Proxy
  const pickProxy = new THREE.Mesh(
    new THREE.SphereGeometry(star.visualRadius * 1.32, 16, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  pickProxy.userData.bodyId = star.id;
  pickProxy.userData.bodyType = 'star';
  group.add(pickProxy);

  return {
    group,
    pickProxy,
    photosphereMaterial,
    prominenceGroup,
    selectionReticle,
  };
}

/**
 * Build a composite 4-8 part procedural planet group (surface globe, cloud shell,
 * day-side Fresnel atmosphere, axial tilt guide, rings, natural moons, selection reticle).
 */
export function buildCompositePlanet(
  planet: PlanetData,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): PlanetBuildResult {
  const rootGroup = new THREE.Group();
  rootGroup.name = `planet-${planet.id}`;

  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.z = THREE.MathUtils.degToRad(planet.axialTiltDeg);
  rootGroup.add(tiltGroup);

  const textures = createPlanetTextures(planet, maxAnisotropy);

  // 1. Primary Planetary Globe (PBR MeshStandardMaterial with calibrated bump + roughness)
  const surfaceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.map,
    bumpMap: textures.bumpMap,
    bumpScale: planet.archetype.includes('gas') || planet.archetype === 'ice-giant' ? 0.012 : 0.055,
    roughnessMap: textures.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
    emissive: textures.emissiveMap ? new THREE.Color('#ff6a1a') : new THREE.Color(0x000000),
    emissiveMap: textures.emissiveMap ?? null,
    emissiveIntensity: textures.emissiveMap ? 1.35 : 0,
  });

  const surfaceMesh = new THREE.Mesh(
    new THREE.SphereGeometry(planet.visualRadius, 40, 28),
    surfaceMat,
  );
  surfaceMesh.castShadow = !isSoftwareGl;
  surfaceMesh.receiveShadow = !isSoftwareGl;
  tiltGroup.add(surfaceMesh);

  // 2. Rotating Cloud Layer (for Earth, Venus, temperate ocean exoplanets)
  let cloudMesh: THREE.Mesh | undefined;
  if (textures.cloudMap) {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.cloudMap,
      transparent: true,
      opacity: planet.archetype === 'venusian-cloud' ? 0.45 : 0.86,
      roughness: 0.88,
      metalness: 0.0,
      depthWrite: false,
    });
    cloudMesh = new THREE.Mesh(
      new THREE.SphereGeometry(planet.visualRadius * 1.022, 32, 24),
      cloudMat,
    );
    tiltGroup.add(cloudMesh);
  }

  // 3. Rayleigh-Scattering Atmospheric Halo (day-side illuminated Fresnel rim)
  let atmosphereMaterial: THREE.ShaderMaterial | undefined;
  if (planet.atmosphereColor) {
    atmosphereMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(planet.atmosphereColor) },
        uOpacity: { value: planet.atmosphereOpacity ?? 0.3 },
        uSunPos: { value: new THREE.Vector3(0, 0, 0) },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform vec3 uSunPos;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunPos - vWorldPos);
          float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.8);
          float dayMask = smoothstep(-0.35, 0.55, dot(N, L));
          float alpha = fresnel * uOpacity * (0.28 + 0.85 * dayMask);
          gl_FragColor = vec4(uColor * 1.25, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const atmoMesh = new THREE.Mesh(
      new THREE.SphereGeometry(planet.visualRadius * 1.08, 32, 24),
      atmosphereMaterial,
    );
    tiltGroup.add(atmoMesh);
  }

  // 4. Precision Polar Spin Axis Spindle & Caps (orrery mechanical craft detail)
  const axisGuideGroup = new THREE.Group();
  const spindleLen = planet.visualRadius * 2.75;
  const spindleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#94a3b8'),
    metalness: 0.82,
    roughness: 0.28,
    transparent: true,
    opacity: 0.55,
  });
  const spindle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, spindleLen, 8),
    spindleMat,
  );
  axisGuideGroup.add(spindle);

  const capMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d4b073'),
    metalness: 0.9,
    roughness: 0.22,
  });
  const northCap = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 8), capMat);
  northCap.position.y = spindleLen / 2 + 0.05;
  axisGuideGroup.add(northCap);

  const southCap = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), capMat);
  southCap.position.y = -spindleLen / 2;
  axisGuideGroup.add(southCap);
  tiltGroup.add(axisGuideGroup);

  // 5. Planetary Ring System (Saturn, Uranus, 55 Cnc c, Proxima c)
  if (planet.rings) {
    const innerR = planet.visualRadius * planet.rings.innerFactor;
    const outerR = planet.visualRadius * planet.rings.outerFactor;
    const ringGeo = createRadialRingGeometry(innerR, outerR, 96);
    const ringTex = createRingTexture(planet.rings, maxAnisotropy);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: ringTex,
      transparent: true,
      opacity: 0.95,
      roughness: 0.65,
      metalness: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.receiveShadow = !isSoftwareGl;
    tiltGroup.add(ringMesh);
  }

  // 6. Natural Moons & Miniature Moon Orbits
  const moons: MoonRuntime[] = [];
  if (planet.moons && planet.moons.length > 0) {
    for (const moon of planet.moons) {
      const moonPivot = new THREE.Group();
      moonPivot.rotation.z = THREE.MathUtils.degToRad(moon.inclinationDeg);

      // Hairline moon orbit ring
      const moonOrbitPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        moonOrbitPts.push(
          new THREE.Vector3(
            Math.cos(a) * moon.orbitRadiusScene,
            0,
            -Math.sin(a) * moon.orbitRadiusScene,
          ),
        );
      }
      const moonOrbitGeo = new THREE.BufferGeometry().setFromPoints(moonOrbitPts);
      const moonOrbitMat = new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.28,
      });
      const moonOrbitLine = new THREE.Line(moonOrbitGeo, moonOrbitMat);
      moonPivot.add(moonOrbitLine);

      const moonMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(moon.color),
        roughness: 0.88,
        metalness: 0.06,
      });
      const moonMesh = new THREE.Mesh(
        new THREE.SphereGeometry(moon.visualRadius, 18, 14),
        moonMat,
      );
      const initRad = THREE.MathUtils.degToRad(moon.initialAngleDeg);
      moonMesh.position.set(
        Math.cos(initRad) * moon.orbitRadiusScene,
        0,
        -Math.sin(initRad) * moon.orbitRadiusScene,
      );
      moonPivot.add(moonMesh);
      rootGroup.add(moonPivot);

      moons.push({
        pivot: moonPivot,
        mesh: moonMesh,
        periodDays: moon.periodDays,
        initialAngleRad: initRad,
      });
    }
  }

  // 7. Articulated Selection Telemetry Reticle
  const reticleRadius = planet.rings
    ? planet.visualRadius * planet.rings.outerFactor * 1.12
    : planet.visualRadius * 1.65;
  const selectionReticle = buildSelectionReticle(
    reticleRadius,
    planet.inHabitableZone ? '#10b981' : '#f59e0b',
  );
  rootGroup.add(selectionReticle);

  // 8. Invisible Raycast Proxy Sphere (generous touch/click target)
  const pickRadius = Math.max(planet.visualRadius * 1.8, 1.45);
  const pickProxy = new THREE.Mesh(
    new THREE.SphereGeometry(pickRadius, 14, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  pickProxy.userData.bodyId = planet.id;
  pickProxy.userData.bodyType = 'planet';
  rootGroup.add(pickProxy);

  return {
    rootGroup,
    tiltGroup,
    surfaceMesh,
    cloudMesh,
    atmosphereMaterial,
    axisGuideGroup,
    selectionReticle,
    pickProxy,
    moons,
  };
}

/**
 * Multi-spectral deep-space starfield with subtle Milky Way galactic plane clustering.
 */
export function buildDeepSpaceBackdrop(): THREE.Group {
  const group = new THREE.Group();
  const starCount = 2600;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);

  const spectralPalette = [
    new THREE.Color('#9bb8ff'), // O/B blue-white
    new THREE.Color('#cad8ff'), // A white-blue
    new THREE.Color('#f8f7ff'), // F crisp white
    new THREE.Color('#fff4e0'), // G warm white
    new THREE.Color('#ffd4a3'), // K soft gold
    new THREE.Color('#ffb88c'), // M warm amber
  ];

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < starCount; i++) {
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    // Concentrate 40% of stars gently toward a tilted galactic band
    let phi: number;
    if (i < starCount * 0.42) {
      const band = (rand() - 0.5) * 0.46 + (rand() - 0.5) * 0.25;
      phi = Math.PI / 2 + band;
    } else {
      phi = Math.acos(2 * v - 1);
    }

    const r = 240 + rand() * 190;
    const x = r * Math.sin(phi) * Math.cos(theta);
    const y = r * Math.cos(phi);
    const z = r * Math.sin(phi) * Math.sin(theta);

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const tint = spectralPalette[Math.floor(rand() * spectralPalette.length)];
    const brightness = 0.45 + Math.pow(rand(), 1.8) * 0.55;
    colors[i * 3] = tint.r * brightness;
    colors[i * 3 + 1] = tint.g * brightness;
    colors[i * 3 + 2] = tint.b * brightness;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const starMat = new THREE.PointsMaterial({
    size: 1.15,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });

  const stars = new THREE.Points(starGeo, starMat);
  stars.rotation.z = THREE.MathUtils.degToRad(28);
  group.add(stars);

  return group;
}

/**
 * InstancedMesh rocky asteroid / debris belt with per-instance scale & silicate tint variation.
 */
export function buildAsteroidBelt(
  config: AsteroidBeltConfig,
  system: StarSystemData,
  scaleMode: ScaleMode,
): THREE.InstancedMesh {
  const geo = new THREE.DodecahedronGeometry(0.14, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.14,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, config.count);
  mesh.frustumCulled = false;

  const innerR = mapAuToSceneRadius(config.innerAU, system, scaleMode);
  const outerR = mapAuToSceneRadius(config.outerAU, system, scaleMode);
  const baseColor = new THREE.Color(config.color);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  let seed = 8831;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < config.count; i++) {
    const angle = rand() * Math.PI * 2;
    const t = rand();
    const radius = innerR + (outerR - innerR) * (0.12 + 0.88 * t);
    const y = (rand() - 0.5) * config.verticalSpread * (1 - Math.abs(t - 0.5));

    dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    const s = 0.55 + Math.pow(rand(), 1.8) * 1.35;
    dummy.scale.set(s * (0.8 + rand() * 0.4), s * (0.7 + rand() * 0.4), s * (0.8 + rand() * 0.4));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    const shade = 0.72 + rand() * 0.42;
    color.copy(baseColor).multiplyScalar(shade);
    mesh.setColorAt(i, color);
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

/**
 * Translucent emerald-teal Habitable Zone (Goldilocks Band) annulus on the ecliptic plane.
 */
export function buildHabitableZoneBand(
  system: StarSystemData,
  scaleMode: ScaleMode,
): THREE.Group {
  const group = new THREE.Group();
  const { innerAU, outerAU } = computeHabitableZoneAU(system.star.luminositySolar);
  const innerR = Math.max(
    system.star.visualRadius + 1.2,
    mapAuToSceneRadius(innerAU, system, scaleMode),
  );
  const outerR = Math.max(innerR + 1.4, mapAuToSceneRadius(outerAU, system, scaleMode));

  const bandGeo = new THREE.RingGeometry(innerR, outerR, 128);
  bandGeo.rotateX(-Math.PI / 2);
  const bandMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#10b981'),
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const bandMesh = new THREE.Mesh(bandGeo, bandMat);
  bandMesh.position.y = -0.05;
  group.add(bandMesh);

  // Inner and outer hairline boundaries
  const makeBorder = (r: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, -0.04, Math.sin(a) * r));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#34d399'),
      transparent: true,
      opacity: 0.34,
    });
    return new THREE.Line(geo, mat);
  };

  group.add(makeBorder(innerR));
  group.add(makeBorder(outerR));
  return group;
}

/**
 * Precision Observatory Ecliptic Reference Grid with brushed-metal outer degree bezel.
 */
export function buildEclipticReferenceGrid(
  outerRadius: number,
  maxAnisotropy: number,
): THREE.Group {
  const group = new THREE.Group();
  const bezelR = outerRadius + 4.5;

  // Graduated degree dial plane
  const dialTex = createEclipticDialTexture(maxAnisotropy);
  const dialPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(bezelR * 2.1, bezelR * 2.1),
    new THREE.MeshBasicMaterial({
      map: dialTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  dialPlane.rotation.x = -Math.PI / 2;
  dialPlane.position.y = -0.09;
  group.add(dialPlane);

  // Brushed dark-titanium outer astronomical bezel ring (catches RoomEnvironment reflections)
  const bezelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#334155'),
    metalness: 0.88,
    roughness: 0.28,
  });
  const bezelMesh = new THREE.Mesh(new THREE.TorusGeometry(bezelR, 0.14, 12, 128), bezelMat);
  bezelMesh.rotation.x = Math.PI / 2;
  bezelMesh.position.y = -0.09;
  group.add(bezelMesh);

  // 4 flush cardinal vernal equinox brass vernier tabs
  const pointerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d4a759'),
    metalness: 0.9,
    roughness: 0.2,
  });
  const tabGeo = new THREE.BoxGeometry(1.15, 0.16, 0.26);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const tab = new THREE.Mesh(tabGeo, pointerMat);
    tab.position.set(Math.cos(a) * bezelR, -0.07, Math.sin(a) * bezelR);
    tab.rotation.y = -a;
    group.add(tab);
  }

  // Subtle concentric reference rings and 12 radial azimuth spokes
  const linePositions: number[] = [];
  const ringCount = 5;
  for (let rIdx = 1; rIdx <= ringCount; rIdx++) {
    const r = (bezelR * 0.92 * rIdx) / ringCount;
    const segs = 96;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2;
      const a1 = ((s + 1) / segs) * Math.PI * 2;
      linePositions.push(
        Math.cos(a0) * r,
        -0.1,
        Math.sin(a0) * r,
        Math.cos(a1) * r,
        -0.1,
        Math.sin(a1) * r,
      );
    }
  }
  for (let s = 0; s < 12; s++) {
    const a = (s / 12) * Math.PI * 2;
    linePositions.push(
      Math.cos(a) * 6,
      -0.1,
      Math.sin(a) * 6,
      Math.cos(a) * bezelR * 0.96,
      -0.1,
      Math.sin(a) * bezelR * 0.96,
    );
  }

  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
  const gridMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#334155'),
    transparent: true,
    opacity: 0.24,
  });
  group.add(new THREE.LineSegments(gridGeo, gridMat));

  return group;
}
