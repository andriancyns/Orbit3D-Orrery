export type ScaleMode = 'orrery' | 'proportional';

export type PlanetArchetype =
  | 'rocky-cratered'
  | 'venusian-cloud'
  | 'terrestrial-ocean'
  | 'martian-desert'
  | 'gas-giant-banded'
  | 'ringed-gas-giant'
  | 'ice-giant'
  | 'lava-world'
  | 'tidally-locked-ocean'
  | 'frozen-terrestrial'
  | 'super-earth';

export interface MoonData {
  id: string;
  name: string;
  radiusEarth: number;
  visualRadius: number;
  orbitRadiusScene: number;
  periodDays: number;
  inclinationDeg: number;
  color: string;
  initialAngleDeg: number;
}

export interface RingConfig {
  innerFactor: number;
  outerFactor: number;
  primaryColor: string;
  secondaryColor: string;
  opacity: number;
  tiltAdjustDeg?: number;
}

export interface PlanetData {
  id: string;
  name: string;
  designation: string;
  category: string;
  archetype: PlanetArchetype;
  semiMajorAxisAU: number;
  eccentricity: number;
  inclinationDeg: number;
  longitudeAscendingNodeDeg: number;
  argumentPeriapsisDeg: number;
  meanAnomalyEpochDeg: number;
  orbitalPeriodDays: number;
  rotationPeriodHours: number;
  axialTiltDeg: number;
  radiusEarth: number;
  massEarth: number;
  equilibriumTempK: number;
  visualRadius: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  atmosphereColor?: string;
  atmosphereOpacity?: number;
  hasClouds?: boolean;
  rings?: RingConfig;
  moons?: MoonData[];
  inHabitableZone: boolean;
  discoveryYear?: number;
  summary: string;
}

export interface StarData {
  id: string;
  name: string;
  spectralType: string;
  massSolar: number;
  radiusSolar: number;
  luminositySolar: number;
  temperatureK: number;
  visualRadius: number;
  coreColor: string;
  coronaColor: string;
  lightColor: string;
  distanceLightYears: number;
  ageGyr: number;
  summary: string;
}

export interface AsteroidBeltConfig {
  innerAU: number;
  outerAU: number;
  count: number;
  color: string;
  verticalSpread: number;
}

export interface StarSystemData {
  id: string;
  name: string;
  shortName: string;
  constellation: string;
  distanceLabel: string;
  star: StarData;
  planets: PlanetData[];
  asteroidBelt?: AsteroidBeltConfig;
  defaultDaysPerSecond: number;
  defaultCameraDistance: number;
  orreryCompression: {
    minRadius: number;
    maxRadius: number;
    exponent: number;
  };
  summary: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface LiveOrbitalTelemetry {
  bodyId: string;
  bodyType: 'star' | 'planet';
  distanceAU: number;
  velocityKmS: number;
  trueAnomalyDeg: number;
  meanAnomalyDeg: number;
  orbitalProgress: number; // 0..1
  periapsisAU: number;
  apoapsisAU: number;
  insolationEarth: number;
  scenePosition: Vec3;
}

export type CameraPreset = 'oblique' | 'top-down';

export interface OrreryViewOptions {
  showOrbits: boolean;
  showHabitableZone: boolean;
  showLabels: boolean;
  showEclipticGrid: boolean;
  scaleMode: ScaleMode;
  cameraPreset: CameraPreset;
}

export interface ProjectedLabel {
  id: string;
  name: string;
  x: number;
  y: number;
  visible: boolean;
  isStar: boolean;
  isSelected: boolean;
  inHabitableZone: boolean;
}
