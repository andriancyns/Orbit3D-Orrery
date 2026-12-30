import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeApsidesScenePositions,
  computeHabitableZoneAU,
  computeInsolationEarth,
  computeOrbitPathPoints,
  computeOrbitTrailPoints,
  computePlanetOrbitalState,
  computeVisVivaSpeedKmS,
  formatSimDate,
  formatTimeScale,
  mapAuToSceneRadius,
  solveEccentricAnomaly,
} from './kepler';
import { STAR_SYSTEMS, getStarSystemById } from './catalog';

test('Kepler solver satisfies M = E - e*sin(E) across eccentricities', () => {
  const eccentricities = [0, 0.0167, 0.2056, 0.55, 0.85];
  const meanAnomalies = [0, 0.4, Math.PI / 2, 2.3, Math.PI, 5.1];

  for (const e of eccentricities) {
    for (const M of meanAnomalies) {
      const E = solveEccentricAnomaly(M, e);
      let normalizedM = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (normalizedM > Math.PI) normalizedM -= 2 * Math.PI;
      const residual = Math.abs(E - e * Math.sin(E) - normalizedM);
      assert.ok(residual < 1e-8, `Expected residual < 1e-8 for e=${e}, M=${M}, got ${residual}`);
    }
  }
});

test('Vis-viva speed matches Earth mean orbital velocity (~29.78 km/s)', () => {
  const vEarth = computeVisVivaSpeedKmS(1.0, 1.0, 1.0);
  assert.ok(Math.abs(vEarth - 29.7847) < 0.01, `Expected ~29.78 km/s, got ${vEarth}`);

  const a = 0.3871;
  const e = 0.2056;
  const vPeri = computeVisVivaSpeedKmS(1.0, a * (1 - e), a);
  const vApo = computeVisVivaSpeedKmS(1.0, a * (1 + e), a);
  assert.ok(vPeri > vApo, 'Perihelion velocity must exceed aphelion velocity');
  assert.ok(vPeri > 55 && vPeri < 62, `Mercury perihelion speed should be ~58.98 km/s, got ${vPeri}`);
});

test('Planet orbital state yields exact periapsis, apoapsis, and insolation flux', () => {
  const solar = getStarSystemById('solar-system');
  const mercury = solar.planets.find((p) => p.id === 'mercury')!;
  const state = computePlanetOrbitalState(mercury, solar, 0, 'orrery');

  const expectedPeri = mercury.semiMajorAxisAU * (1 - mercury.eccentricity);
  const expectedApo = mercury.semiMajorAxisAU * (1 + mercury.eccentricity);

  assert.ok(Math.abs(state.periapsisAU - expectedPeri) < 1e-6);
  assert.ok(Math.abs(state.apoapsisAU - expectedApo) < 1e-6);
  assert.ok(state.distanceAU >= expectedPeri - 1e-6 && state.distanceAU <= expectedApo + 1e-6);
  assert.ok(state.trueAnomalyDeg >= 0 && state.trueAnomalyDeg < 360);
  assert.ok(state.insolationEarth > 4 && state.insolationEarth < 11);

  assert.equal(computeInsolationEarth(1.0, 1.0), 1.0);
  assert.ok(Math.abs(computeInsolationEarth(4.0, 2.0) - 1.0) < 1e-9);
});

test('Orbit path forms a closed 3D loop and trail ends at live planet position', () => {
  const solar = getStarSystemById('solar-system');
  const saturn = solar.planets.find((p) => p.id === 'saturn')!;
  const pts = computeOrbitPathPoints(saturn, solar, 'orrery', 120);

  assert.equal(pts.length, 121);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const gap = Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);
  assert.ok(gap < 1e-5, `Orbit path should close cleanly, gap=${gap}`);

  const live = computePlanetOrbitalState(saturn, solar, 42, 'orrery');
  const trail = computeOrbitTrailPoints(saturn, solar, live.trueAnomalyDeg, 'orrery', 50, 24);
  assert.equal(trail.length, 25);
  const head = trail[trail.length - 1];
  const headErr = Math.hypot(
    head.x - live.scenePosition.x,
    head.y - live.scenePosition.y,
    head.z - live.scenePosition.z,
  );
  assert.ok(headErr < 1e-4, `Trail head should match planet live position, err=${headErr}`);

  const apsides = computeApsidesScenePositions(saturn, solar, 'orrery');
  const rPeri = Math.hypot(apsides.periapsis.x, apsides.periapsis.y, apsides.periapsis.z);
  const rApo = Math.hypot(apsides.apoapsis.x, apsides.apoapsis.y, apsides.apoapsis.z);
  assert.ok(rApo > rPeri, 'Apoapsis scene radius must exceed periapsis scene radius');
});

test('Habitable zone scales properly across M8V, G2V, and A5V stars', () => {
  const sunHz = computeHabitableZoneAU(1.0);
  assert.ok(sunHz.innerAU > 0.9 && sunHz.innerAU < 1.0);
  assert.ok(sunHz.outerAU > 1.6 && sunHz.outerAU < 1.75);

  const trappist = getStarSystemById('trappist-1');
  const tHz = computeHabitableZoneAU(trappist.star.luminositySolar);
  assert.ok(tHz.innerAU > 0.018 && tHz.innerAU < 0.028);
  assert.ok(tHz.outerAU > 0.035 && tHz.outerAU < 0.05);

  const hr8799 = getStarSystemById('hr-8799');
  const hrHz = computeHabitableZoneAU(hr8799.star.luminositySolar);
  assert.ok(hrHz.innerAU > 2.0 && hrHz.outerAU > 3.5);
});

test('Scale mapping is strictly increasing across planet semi-major axes', () => {
  for (const system of STAR_SYSTEMS) {
    for (const mode of ['orrery', 'proportional'] as const) {
      let prev = 0;
      for (const planet of system.planets) {
        const r = mapAuToSceneRadius(planet.semiMajorAxisAU, system, mode);
        assert.ok(
          r > prev,
          `Expected increasing scene radius in ${system.id} (${mode}) for ${planet.id}: ${r} <= ${prev}`,
        );
        prev = r;
      }
    }
  }
});

test('Catalog integrity and formatting helpers', () => {
  assert.equal(STAR_SYSTEMS.length, 6);
  for (const sys of STAR_SYSTEMS) {
    assert.ok(sys.planets.length >= 3, `${sys.id} should have at least 3 planets`);
    assert.ok(sys.star.massSolar > 0 && sys.star.luminositySolar > 0);
  }

  const epoch = formatSimDate(0);
  assert.equal(epoch.dateLabel, 'Jan 01, 2026');
  assert.equal(formatTimeScale(0), 'Paused');
  assert.equal(formatTimeScale(10), '10 d/s');
  assert.equal(formatTimeScale(365.25), '1.00 yr/s');
});
