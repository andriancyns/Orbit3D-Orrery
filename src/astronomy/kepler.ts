import type { LiveOrbitalTelemetry, PlanetData, ScaleMode, StarSystemData, Vec3 } from './types';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const TWO_PI = Math.PI * 2;

/**
 * Standard gravitational parameter of the Sun in AU^3 / day^2:
 * GM_sun = (2*pi / 365.256363)^2 ≈ 2.959122082855911e-4 AU^3/day^2.
 * For vis-viva velocity in km/s:
 * v(km/s) = 29.7846918 * sqrt(M_star_solar * (2/r_AU - 1/a_AU))
 */
export const EARTH_MEAN_ORBITAL_SPEED_KMS = 29.7846918;

/**
 * Solve Kepler's equation M = E - e * sin(E) for eccentric anomaly E (radians)
 * using Newton-Raphson iteration. Handles any elliptic orbit (0 <= e < 0.99).
 */
export function solveEccentricAnomaly(meanAnomalyRad: number, eccentricity: number): number {
  const e = Math.max(0, Math.min(eccentricity, 0.98));
  // Normalize M to [-pi, pi] for rapid Newton-Raphson convergence
  let M = ((meanAnomalyRad % TWO_PI) + TWO_PI) % TWO_PI;
  if (M > Math.PI) M -= TWO_PI;

  if (e < 1e-6) return M;

  // Good initial guess (Danby / standard starter)
  let E = e < 0.8 ? M + e * Math.sin(M) : Math.sign(M) * Math.PI * 0.85;

  for (let i = 0; i < 12; i++) {
    const f = E - e * Math.sin(E) - M;
    const fPrime = 1 - e * Math.cos(E);
    const delta = f / fPrime;
    E -= delta;
    if (Math.abs(delta) < 1e-10) break;
  }

  return E;
}

/**
 * Map a physical distance in AU to visual 3D scene units, supporting both:
 * - 'orrery': smooth power-law compression so inner & outer planets are both legible
 * - 'proportional': linear proportional semi-major axes relative to system extent
 */
export function mapAuToSceneRadius(
  au: number,
  system: StarSystemData,
  scaleMode: ScaleMode,
): number {
  const maxPlanetAu = Math.max(
    ...system.planets.map((p) => p.semiMajorAxisAU * (1 + p.eccentricity)),
    0.05,
  );
  const minPlanetAu = Math.min(...system.planets.map((p) => p.semiMajorAxisAU), 0.01);
  const { minRadius, maxRadius, exponent } = system.orreryCompression;

  if (au <= 0) return 0;

  if (scaleMode === 'proportional') {
    const starClearance = system.star.visualRadius + 2.2;
    const span = maxRadius * 1.25 - starClearance;
    const normalized = au / maxPlanetAu;
    return starClearance + normalized * span;
  }

  // Smooth power-law compression anchored from minPlanetAu..maxPlanetAu
  const clampedNorm = Math.max(0, au / maxPlanetAu);
  const minNorm = Math.max(1e-6, minPlanetAu / maxPlanetAu);
  const powVal = Math.pow(clampedNorm, exponent);
  const powMin = Math.pow(minNorm, exponent);

  if (au < minPlanetAu) {
    // Smoothly interpolate from star surface to first orbit
    const starEdge = system.star.visualRadius + 1.4;
    const t = au / minPlanetAu;
    return starEdge + t * (minRadius - starEdge);
  }

  const t = (powVal - powMin) / Math.max(1e-6, 1 - powMin);
  return minRadius + t * (maxRadius - minRadius);
}

/**
 * Transform perifocal orbital plane coordinates (xOrb, zOrb) with inclination i,
 * longitude of ascending node Omega, and argument of periapsis omega into
 * Three.js Y-up right-handed heliocentric coordinates.
 */
export function perifocalToHeliocentric(
  xOrb: number,
  zOrb: number,
  inclinationDeg: number,
  ascendingNodeDeg: number,
  argPeriapsisDeg: number,
): Vec3 {
  const inc = inclinationDeg * DEG_TO_RAD;
  const omega = argPeriapsisDeg * DEG_TO_RAD;
  const Omega = ascendingNodeDeg * DEG_TO_RAD;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);

  // Rotate in orbital plane by argument of periapsis
  const x1 = xOrb * cosw - zOrb * sinw;
  const z1 = xOrb * sinw + zOrb * cosw;

  // Tilt orbital plane by inclination around X axis (Y is ecliptic north)
  const x2 = x1;
  const y2 = z1 * sini;
  const z2 = z1 * cosi;

  // Rotate around ecliptic north (Y) by longitude of ascending node
  const x = x2 * cosO + z2 * sinO;
  const y = y2;
  const z = -x2 * sinO + z2 * cosO;

  return { x, y, z };
}

/**
 * Compute exact vis-viva instantaneous orbital velocity in km/s.
 */
export function computeVisVivaSpeedKmS(
  starMassSolar: number,
  distanceAU: number,
  semiMajorAxisAU: number,
): number {
  const safeR = Math.max(distanceAU, 1e-6);
  const safeA = Math.max(semiMajorAxisAU, 1e-6);
  const term = Math.max(0, starMassSolar * (2 / safeR - 1 / safeA));
  return EARTH_MEAN_ORBITAL_SPEED_KMS * Math.sqrt(term);
}

/**
 * Compute live Keplerian orbital telemetry and 3D scene coordinates for a planet at simDays.
 */
export function computePlanetOrbitalState(
  planet: PlanetData,
  system: StarSystemData,
  simDays: number,
  scaleMode: ScaleMode,
): LiveOrbitalTelemetry {
  const period = Math.max(planet.orbitalPeriodDays, 0.01);
  const n = TWO_PI / period; // mean motion (rad/day)
  const rawMeanAnomaly = planet.meanAnomalyEpochDeg * DEG_TO_RAD + n * simDays;
  const normalizedMeanRad = ((rawMeanAnomaly % TWO_PI) + TWO_PI) % TWO_PI;

  const E = solveEccentricAnomaly(normalizedMeanRad, planet.eccentricity);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const sqrtOneMinusESq = Math.sqrt(Math.max(1e-8, 1 - planet.eccentricity * planet.eccentricity));

  // True anomaly nu
  const trueAnomalyRad = Math.atan2(sqrtOneMinusESq * sinE, cosE - planet.eccentricity);
  const normalizedTrueRad = ((trueAnomalyRad % TWO_PI) + TWO_PI) % TWO_PI;

  // Exact physical heliocentric distance in AU
  const distanceAU = planet.semiMajorAxisAU * (1 - planet.eccentricity * cosE);

  // Instantaneous orbital speed via vis-viva equation
  const velocityKmS = computeVisVivaSpeedKmS(
    system.star.massSolar,
    distanceAU,
    planet.semiMajorAxisAU,
  );

  // Map orbital radius cleanly into visual 3D space while preserving eccentricity shape
  const sceneSemiMajor = mapAuToSceneRadius(planet.semiMajorAxisAU, system, scaleMode);
  const visualEcc =
    scaleMode === 'proportional' ? planet.eccentricity : Math.min(planet.eccentricity, 0.45);
  const rScene =
    (sceneSemiMajor * (1 - visualEcc * visualEcc)) /
    (1 + visualEcc * Math.cos(normalizedTrueRad));

  // Orbit counter-clockwise when viewed from +Y ecliptic north
  const xOrb = rScene * Math.cos(normalizedTrueRad);
  const zOrb = -rScene * Math.sin(normalizedTrueRad);

  const scenePosition = perifocalToHeliocentric(
    xOrb,
    zOrb,
    planet.inclinationDeg,
    planet.longitudeAscendingNodeDeg,
    planet.argumentPeriapsisDeg,
  );

  const insolationEarth = computeInsolationEarth(system.star.luminositySolar, distanceAU);

  return {
    bodyId: planet.id,
    bodyType: 'planet',
    distanceAU,
    velocityKmS,
    trueAnomalyDeg: normalizedTrueRad * RAD_TO_DEG,
    meanAnomalyDeg: normalizedMeanRad * RAD_TO_DEG,
    orbitalProgress: normalizedMeanRad / TWO_PI,
    periapsisAU: planet.semiMajorAxisAU * (1 - planet.eccentricity),
    apoapsisAU: planet.semiMajorAxisAU * (1 + planet.eccentricity),
    insolationEarth,
    scenePosition,
  };
}

/**
 * Compute instantaneous stellar insolation flux relative to Earth (S / S_earth = L / r^2).
 */
export function computeInsolationEarth(luminositySolar: number, distanceAU: number): number {
  const safeR = Math.max(distanceAU, 1e-4);
  return luminositySolar / (safeR * safeR);
}

/**
 * Compute 3D points along the trailing orbital wake behind a planet's current true anomaly.
 * Index 0 is the tail (oldest), final index is the planet's live position (head).
 */
export function computeOrbitTrailPoints(
  planet: PlanetData,
  system: StarSystemData,
  trueAnomalyDeg: number,
  scaleMode: ScaleMode,
  arcSpanDeg = 52,
  segments = 28,
): Vec3[] {
  const points: Vec3[] = [];
  const sceneSemiMajor = mapAuToSceneRadius(planet.semiMajorAxisAU, system, scaleMode);
  const visualEcc =
    scaleMode === 'proportional' ? planet.eccentricity : Math.min(planet.eccentricity, 0.45);
  const headRad = trueAnomalyDeg * DEG_TO_RAD;
  const spanRad = arcSpanDeg * DEG_TO_RAD;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0 = tail, 1 = head
    const nu = headRad - spanRad * (1 - t);
    const rScene =
      (sceneSemiMajor * (1 - visualEcc * visualEcc)) / (1 + visualEcc * Math.cos(nu));
    const xOrb = rScene * Math.cos(nu);
    const zOrb = -rScene * Math.sin(nu);

    points.push(
      perifocalToHeliocentric(
        xOrb,
        zOrb,
        planet.inclinationDeg,
        planet.longitudeAscendingNodeDeg,
        planet.argumentPeriapsisDeg,
      ),
    );
  }
  return points;
}

/**
 * Compute 3D scene positions of a planet's Periapsis (nu = 0) and Apoapsis (nu = pi).
 */
export function computeApsidesScenePositions(
  planet: PlanetData,
  system: StarSystemData,
  scaleMode: ScaleMode,
): { periapsis: Vec3; apoapsis: Vec3 } {
  const sceneSemiMajor = mapAuToSceneRadius(planet.semiMajorAxisAU, system, scaleMode);
  const visualEcc =
    scaleMode === 'proportional' ? planet.eccentricity : Math.min(planet.eccentricity, 0.45);

  const rPeri = sceneSemiMajor * (1 - visualEcc);
  const rApo = sceneSemiMajor * (1 + visualEcc);

  return {
    periapsis: perifocalToHeliocentric(
      rPeri,
      0,
      planet.inclinationDeg,
      planet.longitudeAscendingNodeDeg,
      planet.argumentPeriapsisDeg,
    ),
    apoapsis: perifocalToHeliocentric(
      -rApo,
      0,
      planet.inclinationDeg,
      planet.longitudeAscendingNodeDeg,
      planet.argumentPeriapsisDeg,
    ),
  };
}

/**
 * Generate a closed loop of 3D points representing a planet's elliptical orbit in scene units.
 */
export function computeOrbitPathPoints(
  planet: PlanetData,
  system: StarSystemData,
  scaleMode: ScaleMode,
  segments = 160,
): Vec3[] {
  const points: Vec3[] = [];
  const sceneSemiMajor = mapAuToSceneRadius(planet.semiMajorAxisAU, system, scaleMode);
  const visualEcc =
    scaleMode === 'proportional' ? planet.eccentricity : Math.min(planet.eccentricity, 0.45);

  for (let i = 0; i <= segments; i++) {
    const nu = (i / segments) * TWO_PI;
    const rScene =
      (sceneSemiMajor * (1 - visualEcc * visualEcc)) / (1 + visualEcc * Math.cos(nu));
    const xOrb = rScene * Math.cos(nu);
    const zOrb = -rScene * Math.sin(nu);

    points.push(
      perifocalToHeliocentric(
        xOrb,
        zOrb,
        planet.inclinationDeg,
        planet.longitudeAscendingNodeDeg,
        planet.argumentPeriapsisDeg,
      ),
    );
  }

  return points;
}

/**
 * Compute conservative liquid-water habitable zone inner and outer bounds (in AU)
 * based on stellar bolometric luminosity (Kopparapu et al. scaling).
 */
export function computeHabitableZoneAU(luminositySolar: number): {
  innerAU: number;
  outerAU: number;
} {
  const sqrtL = Math.sqrt(Math.max(luminositySolar, 1e-6));
  return {
    innerAU: 0.95 * sqrtL,
    outerAU: 1.67 * sqrtL,
  };
}

/**
 * Convert elapsed simulation days since Jan 1, 2026 (00:00 UTC) into a formatted date string.
 */
const EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const MS_PER_DAY = 86_400_000;

export function formatSimDate(simDays: number): {
  dateLabel: string;
  yearDecimal: string;
  elapsedLabel: string;
} {
  const date = new Date(EPOCH_MS + simDays * MS_PER_DAY);
  const year = date.getUTCFullYear();
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const month = months[date.getUTCMonth()] ?? 'Jan';
  const day = String(date.getUTCDate()).padStart(2, '0');

  const absDays = Math.abs(simDays);
  let elapsedLabel: string;
  if (absDays < 1) {
    elapsedLabel = `${(simDays * 24).toFixed(1)} hr`;
  } else if (absDays < 365.25) {
    elapsedLabel = `${simDays >= 0 ? '+' : ''}${simDays.toFixed(1)} d`;
  } else {
    elapsedLabel = `${simDays >= 0 ? '+' : ''}${(simDays / 365.25).toFixed(2)} yr`;
  }

  return {
    dateLabel: `${month} ${day}, ${year}`,
    yearDecimal: (2026 + simDays / 365.25).toFixed(2),
    elapsedLabel,
  };
}

/**
 * Format time-scale speed (in simulated days per real-world second) into a crisp human readout.
 */
export function formatTimeScale(daysPerSecond: number): string {
  const sign = daysPerSecond < 0 ? '-' : '';
  const abs = Math.abs(daysPerSecond);

  if (abs < 1e-4) return 'Paused';
  if (abs < 0.002) {
    const minsPerSec = abs * 1440;
    if (Math.abs(minsPerSec - 1 / 60) < 0.02) return `${sign}1× Real`;
    return `${sign}${minsPerSec.toFixed(1)} min/s`;
  }
  if (abs < 0.99) {
    const hoursPerSec = abs * 24;
    return `${sign}${hoursPerSec < 10 ? hoursPerSec.toFixed(1) : Math.round(hoursPerSec)} hr/s`;
  }
  if (abs < 365) {
    return `${sign}${abs < 10 ? abs.toFixed(1) : Math.round(abs)} d/s`;
  }
  const yearsPerSec = abs / 365.25;
  return `${sign}${yearsPerSec < 10 ? yearsPerSec.toFixed(2) : yearsPerSec.toFixed(1)} yr/s`;
}
