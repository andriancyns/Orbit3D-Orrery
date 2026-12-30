import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  CameraPreset,
  LiveOrbitalTelemetry,
  OrreryViewOptions,
  PlanetData,
  ProjectedLabel,
  StarSystemData,
} from '../astronomy/types';
import {
  computeApsidesScenePositions,
  computeOrbitPathPoints,
  computeOrbitTrailPoints,
  computePlanetOrbitalState,
} from '../astronomy/kepler';
import {
  buildAsteroidBelt,
  buildCompositePlanet,
  buildCompositeStar,
  buildDeepSpaceBackdrop,
  buildEclipticReferenceGrid,
  buildHabitableZoneBand,
  type PlanetBuildResult,
  type StarBuildResult,
} from './builders';

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _mouseNdc = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.bumpMap?.dispose();
        std.roughnessMap?.dispose();
        std.emissiveMap?.dispose();
        mat.dispose();
      }
    }
  });
}

const TRAIL_SEGMENTS = 28;

export interface EngineCallbacks {
  onSelectBody: (bodyId: string | null) => void;
  onTelemetryTick: (
    simDays: number,
    selectedTelemetry: LiveOrbitalTelemetry | null,
    allPlanetTelemetry: Record<string, LiveOrbitalTelemetry>,
    labels: ProjectedLabel[],
  ) => void;
  onContextLostChange?: (lost: boolean) => void;
}

interface PlanetRuntimeEntry {
  data: PlanetData;
  build: PlanetBuildResult;
  orbitLine: THREE.Line;
  orbitMat: THREE.LineBasicMaterial;
  trailLine: THREE.Line;
  trailPositions: Float32Array;
  lastTelemetry: LiveOrbitalTelemetry;
}

export class OrreryEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private maxAnisotropy: number;

  private starLight: THREE.PointLight;
  private keyLight: THREE.DirectionalLight;
  private systemGroup: THREE.Group;
  private backdropGroup: THREE.Group;

  private currentSystem: StarSystemData;
  private starBuild: StarBuildResult | null = null;
  private planetEntries: Map<string, PlanetRuntimeEntry> = new Map();
  private pickables: THREE.Object3D[] = [];
  private orbitGroup: THREE.Group | null = null;
  private trailGroup: THREE.Group | null = null;
  private focusGuidesGroup: THREE.Group | null = null;
  private radiusVectorPositions: Float32Array | null = null;
  private radiusVectorLine: THREE.Line | null = null;
  private periapsisMarker: THREE.Mesh | null = null;
  private apoapsisMarker: THREE.Mesh | null = null;
  private habitableZoneGroup: THREE.Group | null = null;
  private eclipticGridGroup: THREE.Group | null = null;
  private asteroidBeltMesh: THREE.InstancedMesh | null = null;

  private viewOptions: OrreryViewOptions;
  private selectedBodyId: string | null = null;
  private hoveredBodyId: string | null = null;

  // Simulation time state
  private simDays = 0;
  private daysPerSecond = 12;
  private isPlaying = true;
  private elapsedRealSec = 0;

  // Smooth camera transition & target tracking state
  private isCameraGliding = false;
  private glideGoalCamPos = new THREE.Vector3();
  private glideGoalTarget = new THREE.Vector3();
  private lastTrackedTargetPos = new THREE.Vector3();
  private hasTrackedTargetPos = false;

  // Loop & event state
  private rafOrTimeoutId = 0;
  private disposed = false;
  private lastFrameMs = 0;
  private lastHudBroadcastMs = 0;
  private lastHoverRaycastMs = 0;

  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };

  constructor(
    container: HTMLElement,
    initialSystem: StarSystemData,
    initialOptions: OrreryViewOptions,
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.currentSystem = initialSystem;
    this.viewOptions = { ...initialOptions };
    this.callbacks = callbacks;
    this.daysPerSecond = initialSystem.defaultDaysPerSecond;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    // 1. Renderer with modern PBR color pipeline & software WebGL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    // 2. Scene, background, horizon-matched FogExp2, and mandatory RoomEnvironment PMREM
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#05070d');
    this.scene.fog = new THREE.FogExp2(0x05070d, 0.00145);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    // 3. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.15, 1200);
    this.camera.position.set(0, 34, initialSystem.defaultCameraDistance);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 2.4;
    this.controls.maxDistance = 220;
    this.controls.maxPolarAngle = Math.PI * 0.92;
    this.controls.minPolarAngle = Math.PI * 0.05;

    // Cancel scripted camera-position glide if user manually drags/zooms
    this.controls.addEventListener('start', this.handleControlsStart);

    // 4. Balanced astronomical + studio warm/cool lighting rig
    const hemiLight = new THREE.HemisphereLight('#7aa6e0', '#161b29', 0.48);
    this.scene.add(hemiLight);

    this.starLight = new THREE.PointLight('#fff4e0', 3.4, 0, 0.25);
    this.starLight.position.set(0, 0, 0);
    this.scene.add(this.starLight);

    this.keyLight = new THREE.DirectionalLight('#ffe8cc', 0.95);
    this.keyLight.position.set(22, 30, 18);
    this.keyLight.castShadow = !this.isSoftwareGl;
    if (!this.isSoftwareGl) {
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.near = 5;
      this.keyLight.shadow.camera.far = 140;
      const d = 55;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.keyLight);

    // 5. Persistent starfield backdrop + swappable active star system container
    this.backdropGroup = buildDeepSpaceBackdrop();
    this.scene.add(this.backdropGroup);

    this.systemGroup = new THREE.Group();
    this.scene.add(this.systemGroup);

    this.loadSystem(initialSystem, true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 6. Bind DOM listeners
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.lastFrameMs = performance.now();
    this.tick();
  }

  public loadSystem(system: StarSystemData, instantCamera = false): void {
    this.currentSystem = system;
    this.selectedBodyId = null;
    this.hoveredBodyId = null;
    this.hasTrackedTargetPos = false;
    this.simDays = 0;

    // Clear previous system geometry & textures
    disposeObjectTree(this.systemGroup);
    this.systemGroup.clear();
    this.planetEntries.clear();
    this.pickables = [];
    this.starBuild = null;
    this.orbitGroup = null;
    this.trailGroup = null;
    this.focusGuidesGroup = null;
    this.radiusVectorLine = null;
    this.radiusVectorPositions = null;
    this.periapsisMarker = null;
    this.apoapsisMarker = null;
    this.habitableZoneGroup = null;
    this.eclipticGridGroup = null;
    this.asteroidBeltMesh = null;

    // Tune central light to star spectral temperature
    this.starLight.color.set(system.star.lightColor);
    this.keyLight.color.set(system.star.lightColor);

    // 1. Build Central Star
    this.starBuild = buildCompositeStar(system.star);
    this.systemGroup.add(this.starBuild.group);
    this.pickables.push(this.starBuild.pickProxy);

    // 2. Build Orbits, Tapered Motion Wakes & Planets
    this.orbitGroup = new THREE.Group();
    this.systemGroup.add(this.orbitGroup);

    this.trailGroup = new THREE.Group();
    this.systemGroup.add(this.trailGroup);

    for (const planet of system.planets) {
      const build = buildCompositePlanet(planet, this.maxAnisotropy, this.isSoftwareGl);
      this.systemGroup.add(build.rootGroup);
      this.pickables.push(build.pickProxy);

      const pathPts = computeOrbitPathPoints(planet, system, this.viewOptions.scaleMode, 160);
      const orbitGeo = new THREE.BufferGeometry().setFromPoints(
        pathPts.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
      );
      const orbitMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(planet.inHabitableZone ? '#34d399' : '#64748b'),
        transparent: true,
        opacity: planet.inHabitableZone ? 0.48 : 0.3,
      });
      const orbitLine = new THREE.Line(orbitGeo, orbitMat);
      this.orbitGroup.add(orbitLine);

      // Tapered glowing vertex-colored orbital motion wake behind each planet
      const trailPositions = new Float32Array((TRAIL_SEGMENTS + 1) * 3);
      const trailColors = new Float32Array((TRAIL_SEGMENTS + 1) * 3);
      const headColor = new THREE.Color(planet.inHabitableZone ? '#34d399' : planet.accentColor);
      for (let i = 0; i <= TRAIL_SEGMENTS; i++) {
        const fade = Math.pow(i / TRAIL_SEGMENTS, 2.1);
        trailColors[i * 3] = headColor.r * fade;
        trailColors[i * 3 + 1] = headColor.g * fade;
        trailColors[i * 3 + 2] = headColor.b * fade;
      }
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
      trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
      const trailMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const trailLine = new THREE.Line(trailGeo, trailMat);
      trailLine.frustumCulled = false;
      this.trailGroup.add(trailLine);

      const initialTelemetry = computePlanetOrbitalState(
        planet,
        system,
        this.simDays,
        this.viewOptions.scaleMode,
      );
      build.rootGroup.position.set(
        initialTelemetry.scenePosition.x,
        initialTelemetry.scenePosition.y,
        initialTelemetry.scenePosition.z,
      );

      this.planetEntries.set(planet.id, {
        data: planet,
        build,
        orbitLine,
        orbitMat,
        trailLine,
        trailPositions,
        lastTelemetry: initialTelemetry,
      });
    }

    // 2b. Focused Planet Keplerian Guides (live heliocentric radius vector + Periapsis/Apoapsis markers)
    this.focusGuidesGroup = new THREE.Group();
    this.focusGuidesGroup.visible = false;
    this.radiusVectorPositions = new Float32Array(6);
    const rvGeo = new THREE.BufferGeometry();
    rvGeo.setAttribute('position', new THREE.BufferAttribute(this.radiusVectorPositions, 3));
    const rvMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#f59e0b'),
      transparent: true,
      opacity: 0.62,
    });
    this.radiusVectorLine = new THREE.Line(rvGeo, rvMat);
    this.radiusVectorLine.frustumCulled = false;
    this.focusGuidesGroup.add(this.radiusVectorLine);

    const apsisGeo = new THREE.OctahedronGeometry(0.32, 0);
    this.periapsisMarker = new THREE.Mesh(
      apsisGeo,
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#fbbf24'),
        emissive: new THREE.Color('#f59e0b'),
        emissiveIntensity: 0.55,
        metalness: 0.75,
        roughness: 0.25,
      }),
    );
    this.apoapsisMarker = new THREE.Mesh(
      apsisGeo,
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#93c5fd'),
        emissive: new THREE.Color('#3b82f6'),
        emissiveIntensity: 0.45,
        metalness: 0.75,
        roughness: 0.25,
      }),
    );
    this.focusGuidesGroup.add(this.periapsisMarker);
    this.focusGuidesGroup.add(this.apoapsisMarker);
    this.systemGroup.add(this.focusGuidesGroup);

    // 3. Build Asteroid Belt (InstancedMesh) if defined
    if (system.asteroidBelt) {
      this.asteroidBeltMesh = buildAsteroidBelt(
        system.asteroidBelt,
        system,
        this.viewOptions.scaleMode,
      );
      this.systemGroup.add(this.asteroidBeltMesh);
    }

    // 4. Build Habitable Zone Band
    this.habitableZoneGroup = buildHabitableZoneBand(system, this.viewOptions.scaleMode);
    this.systemGroup.add(this.habitableZoneGroup);

    // 5. Build Observatory Ecliptic Reference Grid
    const outerExtent =
      this.viewOptions.scaleMode === 'proportional'
        ? system.orreryCompression.maxRadius * 1.25
        : system.orreryCompression.maxRadius;
    this.eclipticGridGroup = buildEclipticReferenceGrid(outerExtent, this.maxAnisotropy);
    this.systemGroup.add(this.eclipticGridGroup);

    this.applyViewVisibility();
    this.updateOrbits(0);

    // Frame overview camera according to active camera preset
    this.setOverviewCameraGoal(this.viewOptions.cameraPreset);

    if (instantCamera) {
      this.camera.position.copy(this.glideGoalCamPos);
      this.controls.target.copy(this.glideGoalTarget);
      this.controls.update();
      this.isCameraGliding = false;
    } else {
      this.isCameraGliding = true;
    }

    this.broadcastHudState();
  }

  private setOverviewCameraGoal(preset: CameraPreset): void {
    const dist = this.currentSystem.defaultCameraDistance;
    this.glideGoalTarget.set(0, 0, 0);
    if (preset === 'top-down') {
      this.glideGoalCamPos.set(0, dist * 1.26, 0.25);
    } else {
      this.glideGoalCamPos.set(dist * 0.28, dist * 0.52, dist * 0.96);
    }
  }

  public setPlayback(isPlaying: boolean, daysPerSecond: number): void {
    this.isPlaying = isPlaying;
    this.daysPerSecond = daysPerSecond;
  }

  public setViewOptions(options: OrreryViewOptions): void {
    const scaleChanged = options.scaleMode !== this.viewOptions.scaleMode;
    const presetChanged = options.cameraPreset !== this.viewOptions.cameraPreset;
    this.viewOptions = { ...options };

    if (scaleChanged) {
      this.rebuildScaleDependentGuides();
    }
    if (presetChanged && !this.selectedBodyId) {
      this.setOverviewCameraGoal(options.cameraPreset);
      this.isCameraGliding = true;
    }
    this.applyViewVisibility();
    this.broadcastHudState();
  }

  public focusBody(bodyId: string | null): void {
    this.selectedBodyId = bodyId;
    this.hasTrackedTargetPos = false;

    // Update reticle visibility and orbit line highlighting
    if (this.starBuild) {
      this.starBuild.selectionReticle.visible = bodyId === this.currentSystem.star.id;
    }
    for (const [id, entry] of this.planetEntries) {
      const isSelected = id === bodyId;
      entry.build.selectionReticle.visible = isSelected;
      entry.orbitMat.color.set(
        isSelected ? '#f59e0b' : entry.data.inHabitableZone ? '#34d399' : '#64748b',
      );
      entry.orbitMat.opacity = isSelected ? 0.92 : entry.data.inHabitableZone ? 0.48 : 0.3;
    }

    if (this.focusGuidesGroup) {
      this.focusGuidesGroup.visible = false;
    }

    if (!bodyId) {
      // Smoothly return to system overview in current perspective preset
      this.setOverviewCameraGoal(this.viewOptions.cameraPreset);
      this.isCameraGliding = true;
      this.broadcastHudState();
      return;
    }

    if (bodyId === this.currentSystem.star.id) {
      const r = this.currentSystem.star.visualRadius;
      this.glideGoalTarget.set(0, -r * 0.45, 0);
      this.glideGoalCamPos.set(r * 2.4, r * 1.65, r * 4.1);
      this.lastTrackedTargetPos.set(0, 0, 0);
      this.hasTrackedTargetPos = true;
      this.isCameraGliding = true;
      this.broadcastHudState();
      return;
    }

    const entry = this.planetEntries.get(bodyId);
    if (entry) {
      const pos = entry.build.rootGroup.position;
      this.lastTrackedTargetPos.copy(pos);
      this.hasTrackedTargetPos = true;

      // Position periapsis / apoapsis markers & enable radius vector for focused planet
      if (this.focusGuidesGroup && this.periapsisMarker && this.apoapsisMarker) {
        const apsides = computeApsidesScenePositions(
          entry.data,
          this.currentSystem,
          this.viewOptions.scaleMode,
        );
        this.periapsisMarker.position.set(
          apsides.periapsis.x,
          apsides.periapsis.y,
          apsides.periapsis.z,
        );
        this.apoapsisMarker.position.set(
          apsides.apoapsis.x,
          apsides.apoapsis.y,
          apsides.apoapsis.z,
        );
        this.focusGuidesGroup.visible = this.viewOptions.showOrbits;
        this.syncFocusRadiusVector(pos);
      }

      // Compute graceful lit viewing angle (partially sun-lit three-quarter phase)
      _vecA.copy(pos).normalize();
      if (_vecA.lengthSq() < 1e-4) _vecA.set(0, 0, 1);
      // Cross with +Y for tangent vector
      _vecB.set(-_vecA.z, 0, _vecA.x).normalize();

      const viewScale = entry.data.rings
        ? entry.data.visualRadius * 6.2
        : Math.max(entry.data.visualRadius * 5.2, 4.8);

      // Offset camera target slightly below the planet so the planet sits in the upper-center viewport above the telemetry card
      this.glideGoalTarget.set(pos.x, pos.y - viewScale * 0.22, pos.z);

      // Position camera slightly sunward + tangent + elevated for crisp terminator shading
      this.glideGoalCamPos
        .copy(pos)
        .addScaledVector(_vecA, -viewScale * 0.56)
        .addScaledVector(_vecB, viewScale * 0.84);
      this.glideGoalCamPos.y += viewScale * 0.34;

      this.isCameraGliding = true;
      this.broadcastHudState();
    }
  }

  private syncFocusRadiusVector(planetPos: THREE.Vector3): void {
    if (!this.radiusVectorPositions || !this.radiusVectorLine) return;
    this.radiusVectorPositions[0] = 0;
    this.radiusVectorPositions[1] = 0;
    this.radiusVectorPositions[2] = 0;
    this.radiusVectorPositions[3] = planetPos.x;
    this.radiusVectorPositions[4] = planetPos.y;
    this.radiusVectorPositions[5] = planetPos.z;
    (this.radiusVectorLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate =
      true;
  }

  public resetCamera(): void {
    this.focusBody(null);
  }

  public resetEpoch(): void {
    this.simDays = 0;
    this.updateOrbits(0);
    this.broadcastHudState();
  }

  private rebuildScaleDependentGuides(): void {
    const sys = this.currentSystem;

    // Update orbital paths
    for (const entry of this.planetEntries.values()) {
      const pts = computeOrbitPathPoints(entry.data, sys, this.viewOptions.scaleMode, 160);
      entry.orbitLine.geometry.dispose();
      entry.orbitLine.geometry = new THREE.BufferGeometry().setFromPoints(
        pts.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
      );
    }

    // Rebuild habitable zone band
    if (this.habitableZoneGroup) {
      disposeObjectTree(this.habitableZoneGroup);
      this.systemGroup.remove(this.habitableZoneGroup);
    }
    this.habitableZoneGroup = buildHabitableZoneBand(sys, this.viewOptions.scaleMode);
    this.systemGroup.add(this.habitableZoneGroup);

    // Rebuild asteroid belt
    if (this.asteroidBeltMesh) {
      this.asteroidBeltMesh.geometry.dispose();
      (this.asteroidBeltMesh.material as THREE.Material).dispose();
      this.systemGroup.remove(this.asteroidBeltMesh);
      this.asteroidBeltMesh = null;
    }
    if (sys.asteroidBelt) {
      this.asteroidBeltMesh = buildAsteroidBelt(sys.asteroidBelt, sys, this.viewOptions.scaleMode);
      this.systemGroup.add(this.asteroidBeltMesh);
    }

    // Rebuild ecliptic grid extent
    if (this.eclipticGridGroup) {
      disposeObjectTree(this.eclipticGridGroup);
      this.systemGroup.remove(this.eclipticGridGroup);
    }
    const outerExtent =
      this.viewOptions.scaleMode === 'proportional'
        ? sys.orreryCompression.maxRadius * 1.25
        : sys.orreryCompression.maxRadius;
    this.eclipticGridGroup = buildEclipticReferenceGrid(outerExtent, this.maxAnisotropy);
    this.systemGroup.add(this.eclipticGridGroup);

    // Immediately reposition planets at new scale
    this.updateOrbits(0);
    if (this.selectedBodyId) {
      this.focusBody(this.selectedBodyId);
    }
  }

  private applyViewVisibility(): void {
    if (this.orbitGroup) this.orbitGroup.visible = this.viewOptions.showOrbits;
    if (this.trailGroup) this.trailGroup.visible = this.viewOptions.showOrbits;
    if (this.focusGuidesGroup) {
      this.focusGuidesGroup.visible =
        this.viewOptions.showOrbits &&
        Boolean(this.selectedBodyId && this.selectedBodyId !== this.currentSystem.star.id);
    }
    if (this.habitableZoneGroup) {
      this.habitableZoneGroup.visible = this.viewOptions.showHabitableZone;
    }
    if (this.eclipticGridGroup) {
      this.eclipticGridGroup.visible = this.viewOptions.showEclipticGrid;
    }
    for (const entry of this.planetEntries.values()) {
      entry.build.axisGuideGroup.visible = this.viewOptions.showOrbits;
    }
  }

  private updateOrbits(dtSec: number): void {
    if (this.isPlaying) {
      this.simDays += this.daysPerSecond * dtSec;
    }

    // Animate central star plasma shader & coronal prominences
    if (this.starBuild) {
      this.starBuild.photosphereMaterial.uniforms.uTime.value = this.elapsedRealSec;
      this.starBuild.prominenceGroup.rotation.y = this.elapsedRealSec * 0.08;
      if (this.starBuild.selectionReticle.visible) {
        this.starBuild.selectionReticle.rotation.y = this.elapsedRealSec * 0.35;
      }
    }

    // Gentle asteroid belt precession
    if (this.asteroidBeltMesh && this.isPlaying) {
      this.asteroidBeltMesh.rotation.y -= dtSec * Math.sign(this.daysPerSecond || 1) * 0.015;
    }

    // Advance every planet along its exact Keplerian ellipse
    for (const entry of this.planetEntries.values()) {
      const telemetry = computePlanetOrbitalState(
        entry.data,
        this.currentSystem,
        this.simDays,
        this.viewOptions.scaleMode,
      );
      entry.lastTelemetry = telemetry;

      entry.build.rootGroup.position.set(
        telemetry.scenePosition.x,
        telemetry.scenePosition.y,
        telemetry.scenePosition.z,
      );

      // Update tapered Keplerian motion wake behind planet (reuses pre-allocated Float32Array)
      if (this.viewOptions.showOrbits) {
        const dirSign = this.daysPerSecond < 0 ? -1 : 1;
        const wakePts = computeOrbitTrailPoints(
          entry.data,
          this.currentSystem,
          telemetry.trueAnomalyDeg,
          this.viewOptions.scaleMode,
          48 * dirSign,
          TRAIL_SEGMENTS,
        );
        const buf = entry.trailPositions;
        for (let i = 0; i < wakePts.length; i++) {
          buf[i * 3] = wakePts[i].x;
          buf[i * 3 + 1] = wakePts[i].y;
          buf[i * 3 + 2] = wakePts[i].z;
        }
        (entry.trailLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }

      if (this.selectedBodyId === entry.data.id) {
        this.syncFocusRadiusVector(entry.build.rootGroup.position);
      }

      // Axial spin (scaled gently so visual rotation looks smooth regardless of extreme speed)
      const rotDir = entry.data.rotationPeriodHours >= 0 ? 1 : -1;
      const baseSpin = this.isPlaying
        ? Math.min(2.2, Math.max(0.18, 24 / Math.max(1, Math.abs(entry.data.rotationPeriodHours))))
        : 0.08;
      entry.build.surfaceMesh.rotation.y += rotDir * baseSpin * dtSec;
      if (entry.build.cloudMesh) {
        entry.build.cloudMesh.rotation.y += rotDir * baseSpin * 1.18 * dtSec;
      }

      if (entry.build.selectionReticle.visible) {
        entry.build.selectionReticle.rotation.y = -this.elapsedRealSec * 0.45;
      }

      // Advance natural moons
      for (const moon of entry.build.moons) {
        const angle =
          moon.initialAngleRad + (this.simDays / Math.max(0.05, moon.periodDays)) * Math.PI * 2;
        const r = Math.hypot(moon.mesh.position.x, moon.mesh.position.z);
        moon.mesh.position.set(Math.cos(angle) * r, 0, -Math.sin(angle) * r);
      }
    }
  }

  private updateCameraTracking(dtSec: number): void {
    // 1. If tracking a moving planet, carry BOTH camera & target smoothly along its orbital delta
    if (this.selectedBodyId && this.selectedBodyId !== this.currentSystem.star.id) {
      const entry = this.planetEntries.get(this.selectedBodyId);
      if (entry) {
        _vecA.copy(entry.build.rootGroup.position);
        if (this.hasTrackedTargetPos) {
          _vecB.subVectors(_vecA, this.lastTrackedTargetPos);
          this.camera.position.add(_vecB);
          this.controls.target.add(_vecB);
          if (this.isCameraGliding) {
            this.glideGoalCamPos.add(_vecB);
            this.glideGoalTarget.add(_vecB);
          }
        }
        this.lastTrackedTargetPos.copy(_vecA);
        this.hasTrackedTargetPos = true;
      }
    }

    // 2. Exponential damping camera transition when gliding to a focus target or overview
    if (this.isCameraGliding) {
      const alpha = 1 - Math.exp(-5.4 * dtSec);
      this.camera.position.lerp(this.glideGoalCamPos, alpha);
      this.controls.target.lerp(this.glideGoalTarget, alpha);

      const camDist = this.camera.position.distanceTo(this.glideGoalCamPos);
      const tgtDist = this.controls.target.distanceTo(this.glideGoalTarget);
      if (camDist < 0.08 && tgtDist < 0.05) {
        this.camera.position.copy(this.glideGoalCamPos);
        this.controls.target.copy(this.glideGoalTarget);
        this.isCameraGliding = false;
      }
    }

    this.controls.update();
  }

  private broadcastHudState(): void {
    let selectedTelemetry: LiveOrbitalTelemetry | null = null;
    const allPlanetTelemetry: Record<string, LiveOrbitalTelemetry> = {};

    for (const [id, entry] of this.planetEntries) {
      allPlanetTelemetry[id] = entry.lastTelemetry;
    }

    if (this.selectedBodyId === this.currentSystem.star.id) {
      selectedTelemetry = {
        bodyId: this.currentSystem.star.id,
        bodyType: 'star',
        distanceAU: 0,
        velocityKmS: 0,
        trueAnomalyDeg: 0,
        meanAnomalyDeg: 0,
        orbitalProgress: 0,
        periapsisAU: 0,
        apoapsisAU: 0,
        insolationEarth: 0,
        scenePosition: { x: 0, y: 0, z: 0 },
      };
    } else if (this.selectedBodyId) {
      const entry = this.planetEntries.get(this.selectedBodyId);
      if (entry) {
        selectedTelemetry = entry.lastTelemetry;
      }
    }

    const labels: ProjectedLabel[] = [];
    if (this.viewOptions.showLabels) {
      const width = this.container.clientWidth;
      const height = this.container.clientHeight;

      const projectBody = (
        id: string,
        name: string,
        worldPos: THREE.Vector3,
        yOffset: number,
        isStar: boolean,
        inHabitableZone: boolean,
      ) => {
        _projVec.copy(worldPos);
        _projVec.y += yOffset;
        _projVec.project(this.camera);
        const isSelected = this.selectedBodyId === id;
        const visible =
          !isSelected &&
          _projVec.z >= -1 &&
          _projVec.z <= 1 &&
          _projVec.x >= -0.96 &&
          _projVec.x <= 0.96 &&
          _projVec.y >= -0.92 &&
          _projVec.y <= 0.92;
        labels.push({
          id,
          name,
          x: ((_projVec.x + 1) / 2) * width,
          y: ((-_projVec.y + 1) / 2) * height,
          visible,
          isStar,
          isSelected,
          inHabitableZone,
        });
      };

      _vecC.set(0, 0, 0);
      projectBody(
        this.currentSystem.star.id,
        this.currentSystem.star.name,
        _vecC,
        this.currentSystem.star.visualRadius + 1.15,
        true,
        false,
      );

      for (const entry of this.planetEntries.values()) {
        projectBody(
          entry.data.id,
          entry.data.name,
          entry.build.rootGroup.position,
          entry.data.visualRadius + 0.85,
          false,
          entry.data.inHabitableZone,
        );
      }
    }

    this.callbacks.onTelemetryTick(this.simDays, selectedTelemetry, allPlanetTelemetry, labels);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.rafOrTimeoutId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.rafOrTimeoutId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.rafOrTimeoutId = window.setTimeout(cb, 80);
      }
    };
    this.rafOrTimeoutId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dtSec = Math.min(0.12, Math.max(0.001, (now - this.lastFrameMs) / 1000));
    this.lastFrameMs = now;
    this.elapsedRealSec += dtSec;

    this.updateOrbits(dtSec);
    this.updateCameraTracking(dtSec);
    this.renderer.render(this.scene, this.camera);

    // Throttle React HUD state updates to ~10Hz
    if (now - this.lastHudBroadcastMs >= 100) {
      this.lastHudBroadcastMs = now;
      this.broadcastHudState();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.rafOrTimeoutId = requestAnimationFrame(this.tick);
    }
  };

  private handleControlsStart = (): void => {
    this.isCameraGliding = false;
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
  };

  private raycastAtClientPos(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _mouseNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _mouseNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_mouseNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (hits.length > 0) {
      const id = hits[0].object.userData.bodyId;
      return typeof id === 'string' ? id : null;
    }
    return null;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos.x = e.clientX;
    this.pointerDownPos.y = e.clientY;
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const dist = Math.hypot(
      e.clientX - this.pointerDownPos.x,
      e.clientY - this.pointerDownPos.y,
    );
    if (dist > 6) return; // Dragged camera, not a click

    const hitId = this.raycastAtClientPos(e.clientX, e.clientY);
    if (hitId) {
      this.focusBody(hitId);
      this.callbacks.onSelectBody(hitId);
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const now = performance.now();
    if (now - this.lastHoverRaycastMs < 60) return;
    this.lastHoverRaycastMs = now;

    const hitId = this.raycastAtClientPos(e.clientX, e.clientY);
    if (hitId !== this.hoveredBodyId) {
      this.hoveredBodyId = hitId;
      this.renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLostChange?.(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLostChange?.(false);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafOrTimeoutId);
    clearTimeout(this.rafOrTimeoutId);

    window.removeEventListener('resize', this.handleResize);
    this.controls.removeEventListener('start', this.handleControlsStart);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.controls.dispose();
    disposeObjectTree(this.systemGroup);
    disposeObjectTree(this.backdropGroup);
    this.scene.environment?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
