import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoadGraph, evaluateTrafficLights, groundHeightAt } from './roadGraph';
import {
  applyDamageToCharacter,
  computeMissionReward,
  computeVehicleDamageState,
  createDefaultCharacters,
  createDefaultUnlocks,
  createInitialWantedState,
  createMissionState,
  parseSaveData,
  purchaseShopItem,
  resolveCircleAABBs,
  respawnAtNearestClinic,
  serializeSaveData,
  stepArcadeVehicle,
  stepWantedState,
  triggerCrimeOnWanted,
} from './rules';
import { WANTED_CONFIG } from './config';
import type { AABB, VehicleData } from './types';

test('road graph connects all districts and computes shortest path', () => {
  const graph = createRoadGraph();
  assert.ok(graph.nodes.length >= 30);
  assert.ok(graph.edges.length >= 100);
  const downtownNode = graph.findNearestNode(60, 0);
  const hillsideNode = graph.findNearestNode(-120, -180);
  const path = graph.findShortestPath(downtownNode.id, hillsideNode.id);
  assert.equal(path[0], downtownNode.id);
  assert.equal(path[path.length - 1], hillsideNode.id);
  assert.ok(path.length >= 3);
});

test('terrain height stays flat downtown and rises smoothly on Hillside', () => {
  assert.equal(groundHeightAt(60, 0), 0);
  assert.equal(groundHeightAt(-90, 30), 0);
  assert.ok(groundHeightAt(0, -190) > 10);
});

test('traffic lights alternate cleanly between NS and EW green phases', () => {
  const t1 = evaluateTrafficLights(2);
  assert.equal(t1.nsPhase, 'green');
  assert.equal(t1.ewPhase, 'red');

  const t2 = evaluateTrafficLights(8);
  assert.equal(t2.nsPhase, 'yellow');
  assert.equal(t2.ewPhase, 'red');

  const t3 = evaluateTrafficLights(11);
  assert.equal(t3.nsPhase, 'red');
  assert.equal(t3.ewPhase, 'green');
});

test('AABB collision resolves cleanly without trapping actor', () => {
  const boxes: AABB[] = [
    { id: 'b1', minX: 10, maxX: 20, minY: 0, maxY: 15, minZ: 10, maxZ: 20, tag: 'building' },
  ];
  const res = resolveCircleAABBs(9.5, 15, 1.0, boxes);
  assert.equal(res.hit, true);
  assert.ok(res.x <= 9.001);
});

test('arcade vehicle accelerates, drifts, and transitions damage states', () => {
  const v: VehicleData = {
    id: 'test-car',
    type: 'sports',
    color: 0xf59e0b,
    position: { x: 0, y: 0, z: 0 },
    vx: 0,
    vz: 0,
    yaw: 0,
    speed: 0,
    steerAngle: 0,
    isHandbraking: false,
    hp: 95,
    maxHp: 95,
    damageState: 'clean',
    driver: 'player',
    roadEdgeId: 0,
    edgeT: 0,
    stuckTimer: 0,
  };
  for (let i = 0; i < 60; i++) {
    stepArcadeVehicle(v, 1, 0, false, 1 / 60, []);
  }
  assert.ok(v.speed > 15, 'sports car should accelerate smoothly');
  assert.equal(computeVehicleDamageState(95, 95), 'clean');
  assert.equal(computeVehicleDamageState(50, 95), 'smoking');
  assert.equal(computeVehicleDamageState(20, 95), 'critical');
  assert.equal(computeVehicleDamageState(0, 95), 'wrecked');
});

test('wanted system triggers all 5 star levels, tracks last-seen pos, and escapes after unseen timer', () => {
  const w = createInitialWantedState();
  triggerCrimeOnWanted(w, 'hit_near_police', { x: 10, y: 0, z: 10 });
  assert.equal(w.stars, 1);
  assert.equal(w.escapeDuration, WANTED_CONFIG[1].escapeSeconds);

  triggerCrimeOnWanted(w, 'steal_car_seen', { x: 20, y: 0, z: 20 });
  assert.equal(w.stars, 2);
  assert.equal(w.escapeDuration, 25);

  triggerCrimeOnWanted(w, 'shoot_public', { x: 30, y: 0, z: 30 });
  assert.equal(w.stars, 3);
  assert.equal(w.escapeDuration, 40);

  triggerCrimeOnWanted(w, 'attack_police', { x: 40, y: 0, z: 40 });
  assert.equal(w.stars, 4);
  assert.equal(w.escapeDuration, 60);

  triggerCrimeOnWanted(w, 'bank_heist_loud', { x: 90, y: 0, z: -15 });
  assert.equal(w.stars, 5);
  assert.equal(w.escapeDuration, 90);

  // Move player unseen -> lastSeenPos does NOT update
  stepWantedState(w, { x: 0, y: 0, z: -150 }, false, false, 20);
  assert.equal(w.lastSeenPos.x, 90);
  assert.equal(w.unseenTimer, 20);

  // Re-spotted -> timer resets & lastSeenPos updates
  stepWantedState(w, { x: 0, y: 0, z: -150 }, true, false, 1);
  assert.equal(w.unseenTimer, 0);
  assert.equal(w.lastSeenPos.z, -150);

  // Dana Ghost Signal prevents spotting and lets escape complete
  const res = stepWantedState(w, { x: 50, y: 0, z: -150 }, true, true, 60);
  assert.equal(res.escaped, true);
  assert.equal(w.stars, 0);
});

test('combat applies armor first, halves damage for Rico ability, and clinic respawn takes 10%', () => {
  const chars = createDefaultCharacters();
  const rico = chars.rico;
  rico.armor = 30;
  rico.abilityActiveRemaining = 5;
  const hit1 = applyDamageToCharacter(rico, 40); // halved to 20 -> armor 10
  assert.equal(hit1.actualDamage, 20);
  assert.equal(rico.armor, 10);
  assert.equal(rico.health, 100);

  rico.abilityActiveRemaining = 0;
  const hit2 = applyDamageToCharacter(rico, 120); // 10 armor + 110 hp -> died
  assert.equal(hit2.died, true);
  assert.equal(rico.health, 0);

  rico.money = 1000;
  const respawn = respawnAtNearestClinic(rico);
  assert.equal(respawn.lostMoney, 100);
  assert.equal(rico.money, 900);
  assert.equal(rico.health, 100);
});

test('economy validates funds, prevents duplicates, and updates unlocks', () => {
  const chars = createDefaultCharacters();
  const unlocks = createDefaultUnlocks();
  const marco = chars.marco; // starts with $500

  const buySmgTooExpensive = purchaseShopItem('smg', marco, unlocks);
  assert.equal(buySmgTooExpensive.ok, false);
  assert.equal(marco.money, 500);

  const buyPistol = purchaseShopItem('pistol', marco, unlocks);
  assert.equal(buyPistol.ok, true);
  assert.equal(marco.money, 100);
  assert.equal(unlocks.pistol, true);
  assert.equal(marco.activeWeapon, 'pistol');

  const buyPistolAgain = purchaseShopItem('pistol', marco, unlocks);
  assert.equal(buyPistolAgain.ok, false);
});

test('missions configure loud/quiet rewards and save/load round-trips cleanly', () => {
  assert.equal(computeMissionReward('first_ride', null), 1500);
  assert.equal(computeMissionReward('port_run', null), 4000);
  assert.equal(computeMissionReward('big_score', 'loud'), 15000);
  assert.equal(computeMissionReward('big_score', 'quiet'), 20000);

  const m = createMissionState('big_score', 'marco', { x: 10, y: 0, z: 20 }, 'quiet');
  assert.equal(m.approach, 'quiet');
  assert.equal(m.phase, 'briefing');

  const chars = createDefaultCharacters();
  const unlocks = createDefaultUnlocks();
  chars.dana.money = 2450;
  unlocks.pistol = true;
  const raw = serializeSaveData('dana', chars, unlocks, ['first_ride'], 42.5, 2, true);
  const parsed = parseSaveData(raw);
  assert.ok(parsed);
  assert.equal(parsed.activeCharacterId, 'dana');
  assert.equal(parsed.characters.dana.money, 2450);
  assert.equal(parsed.unlocks.pistol, true);
  assert.deepEqual(parsed.completedMissions, ['first_ride']);
  assert.equal(parsed.bestRaceTime, 42.5);
  assert.equal(parsed.audioMuted, true);
});
