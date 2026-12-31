import {
  CHARACTER_CONFIGS,
  CLINICS,
  CRIME_TO_MIN_STARS,
  DELIVERY_STOPS,
  MISSION_DEFINITIONS,
  RACE_CHECKPOINTS,
  SAVE_VERSION,
  SHOP_ITEMS,
  STARTING_MONEY,
  VEHICLE_SPECS,
  WANTED_CONFIG,
  WEAPON_CONFIGS,
  WORLD_LANDMARKS,
} from './config';
import { groundHeightAt } from './roadGraph';
import type {
  AABB,
  ActiveMissionState,
  CharacterId,
  CharacterState,
  CrimeType,
  HeistApproach,
  JobId,
  SaveData,
  ShopItemId,
  UnlockState,
  Vec3,
  VehicleDamageState,
  VehicleData,
  WantedState,
} from './types';

// World playable bounds (natural coastal ocean & hillside cliffs beyond these)
export const WORLD_BOUNDS = {
  minX: -195,
  maxX: 205,
  minZ: -215,
  maxZ: 175,
};

export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Resolves a circle (x, z, radius) against a list of AABBs with smooth wall sliding.
 * Returns adjusted position and whether a collision occurred.
 */
export function resolveCircleAABBs(
  x: number,
  z: number,
  radius: number,
  aabbs: AABB[],
  ignoreTags?: Set<string>,
): { x: number; z: number; hit: boolean; hitNormalX: number; hitNormalZ: number } {
  let rx = clamp(x, WORLD_BOUNDS.minX + radius, WORLD_BOUNDS.maxX - radius);
  let rz = clamp(z, WORLD_BOUNDS.minZ + radius, WORLD_BOUNDS.maxZ - radius);
  let hit = rx !== x || rz !== z;
  let hitNormalX = 0;
  let hitNormalZ = 0;

  // Keep player/vehicles out of deep ocean water on southwest coast (except wooden pier)
  const onPier = rz >= 2 && rz <= 18 && rx >= -184 && rx <= -124;
  if (!onPier && rx < -148) {
    rx = -148;
    hit = true;
    hitNormalX = 1;
  }
  if (rz > 168) {
    rz = 168;
    hit = true;
    hitNormalZ = -1;
  }

  for (let i = 0; i < aabbs.length; i++) {
    const box = aabbs[i];
    if (ignoreTags && box.tag && ignoreTags.has(box.tag)) continue;

    const closestX = clamp(rx, box.minX, box.maxX);
    const closestZ = clamp(rz, box.minZ, box.maxZ);
    const dx = rx - closestX;
    const dz = rz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      hit = true;
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const overlap = radius - dist;
        const nx = dx / dist;
        const nz = dz / dist;
        rx += nx * overlap;
        rz += nz * overlap;
        hitNormalX = nx;
        hitNormalZ = nz;
      } else {
        // Center is inside AABB: push out along nearest edge
        const left = rx - box.minX;
        const right = box.maxX - rx;
        const top = rz - box.minZ;
        const bottom = box.maxZ - rz;
        const minEdge = Math.min(left, right, top, bottom);
        if (minEdge === left) {
          rx = box.minX - radius;
          hitNormalX = -1;
        } else if (minEdge === right) {
          rx = box.maxX + radius;
          hitNormalX = 1;
        } else if (minEdge === top) {
          rz = box.minZ - radius;
          hitNormalZ = -1;
        } else {
          rz = box.maxZ + radius;
          hitNormalZ = 1;
        }
      }
    }
  }

  return { x: rx, z: rz, hit, hitNormalX, hitNormalZ };
}

/**
 * Sphere-vs-sphere overlap check in XZ plane (fast vehicle/actor collisions).
 */
export function checkSphereOverlap2D(
  ax: number,
  az: number,
  ar: number,
  bx: number,
  bz: number,
  br: number,
): { overlapping: boolean; nx: number; nz: number; overlap: number } {
  const dx = ax - bx;
  const dz = az - bz;
  const minDist = ar + br;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) {
    return { overlapping: false, nx: 0, nz: 0, overlap: 0 };
  }
  const dist = Math.sqrt(distSq) || 0.001;
  return {
    overlapping: true,
    nx: dx / dist,
    nz: dz / dist,
    overlap: minDist - dist,
  };
}

/**
 * Computes visual vehicle damage state from HP ratio.
 */
export function computeVehicleDamageState(hp: number, maxHp: number): VehicleDamageState {
  if (hp <= 0) return 'wrecked';
  const ratio = hp / maxHp;
  if (ratio <= 0.3) return 'critical';
  if (ratio <= 0.65) return 'smoking';
  return 'clean';
}

/**
 * Arcade vehicle physics step: fast, forgiving, with snappy handbrake drifting.
 */
export function stepArcadeVehicle(
  v: VehicleData,
  throttle: number, // -1..1
  steerInput: number, // -1 (right) .. +1 (left)
  handbrake: boolean,
  dt: number,
  aabbs: AABB[],
  ignoreTags?: Set<string>,
): { impactSpeed: number } {
  const spec = VEHICLE_SPECS[v.type];
  v.isHandbraking = handbrake;

  if (v.damageState === 'wrecked') {
    v.vx *= Math.exp(-5 * dt);
    v.vz *= Math.exp(-5 * dt);
    v.speed = Math.hypot(v.vx, v.vz);
    return { impactSpeed: 0 };
  }

  const fwdX = Math.sin(v.yaw);
  const fwdZ = Math.cos(v.yaw);
  const rightX = Math.cos(v.yaw);
  const rightZ = -Math.sin(v.yaw);

  let forwardVel = v.vx * fwdX + v.vz * fwdZ;
  let lateralVel = v.vx * rightX + v.vz * rightZ;

  // Acceleration / braking / reverse
  if (throttle > 0.05) {
    if (forwardVel < -1) {
      forwardVel += spec.brakeDecel * dt;
    } else {
      forwardVel += spec.accel * throttle * dt;
    }
  } else if (throttle < -0.05) {
    if (forwardVel > 1) {
      forwardVel -= spec.brakeDecel * dt;
    } else {
      forwardVel += spec.accel * 0.55 * throttle * dt;
    }
  } else {
    // Gentle rolling resistance
    forwardVel *= Math.exp(-1.5 * dt);
  }

  if (handbrake) {
    forwardVel *= Math.exp(-1.6 * dt);
  }

  const maxReverse = -spec.maxSpeed * 0.38;
  forwardVel = clamp(forwardVel, maxReverse, spec.maxSpeed);

  // Speed-scaled steering (forgiving low-speed turn, extra rotation during handbrake drift)
  const speedFactor = clamp(Math.abs(forwardVel) / 6.0, 0, 1);
  const reverseSign = forwardVel >= -0.2 ? 1 : -1;
  const driftTurnBoost = handbrake ? 1.38 : 1.0;
  v.steerAngle = steerInput * 0.52;
  v.yaw = wrapAngle(
    v.yaw + steerInput * spec.turnRate * speedFactor * driftTurnBoost * reverseSign * dt,
  );

  // Lateral grip: sliding drift when handbraking, crisp recovery when released
  const grip = handbrake ? spec.driftGrip : spec.normalGrip;
  lateralVel *= Math.exp(-grip * dt);

  const newFwdX = Math.sin(v.yaw);
  const newFwdZ = Math.cos(v.yaw);
  const newRightX = Math.cos(v.yaw);
  const newRightZ = -Math.sin(v.yaw);

  v.vx = newFwdX * forwardVel + newRightX * lateralVel;
  v.vz = newFwdZ * forwardVel + newRightZ * lateralVel;

  const nextX = v.position.x + v.vx * dt;
  const nextZ = v.position.z + v.vz * dt;
  const col = resolveCircleAABBs(nextX, nextZ, spec.radius, aabbs, ignoreTags);

  let impactSpeed = 0;
  if (col.hit) {
    // Project velocity onto collision normal to slide smoothly and measure impact
    const vn = v.vx * col.hitNormalX + v.vz * col.hitNormalZ;
    if (vn < 0) {
      impactSpeed = -vn;
      v.vx -= col.hitNormalX * vn * 1.25;
      v.vz -= col.hitNormalZ * vn * 1.25;
      v.vx *= 0.8;
      v.vz *= 0.8;
      if (impactSpeed > 11) {
        const dmg = (impactSpeed - 10) * 1.6;
        v.hp = Math.max(0, v.hp - dmg);
        v.damageState = computeVehicleDamageState(v.hp, v.maxHp);
      }
    }
  }

  v.position.x = col.x;
  v.position.z = col.z;
  v.position.y = groundHeightAt(col.x, col.z);
  v.speed = Math.hypot(v.vx, v.vz);

  return { impactSpeed };
}

/**
 * Wanted System pure state machine
 */
export function createInitialWantedState(): WantedState {
  return {
    stars: 0,
    isSpotted: false,
    unseenTimer: 0,
    escapeDuration: 0,
    lastSeenPos: { x: 0, y: 0, z: 0 },
    hackJamActive: false,
    arrestProgress: 0,
  };
}

export function triggerCrimeOnWanted(
  wanted: WantedState,
  crime: CrimeType,
  crimePos: Vec3,
): { changed: boolean; prevStars: number } {
  const prevStars = wanted.stars;
  const minStars = CRIME_TO_MIN_STARS[crime];
  let nextStars = Math.max(wanted.stars, minStars);

  // Repeated offenses at same level escalate by +1 up to 5 when police already hunting
  if (crime === 'attack_police' && wanted.stars >= 4) {
    nextStars = Math.min(5, wanted.stars + 1);
  }
  if (crime === 'shoot_public' && wanted.stars === 3) {
    nextStars = 3;
  }

  wanted.stars = nextStars;
  const cfg = WANTED_CONFIG[nextStars];
  wanted.escapeDuration = cfg ? cfg.escapeSeconds : 0;
  if (!wanted.hackJamActive) {
    wanted.isSpotted = true;
    wanted.unseenTimer = 0;
    wanted.lastSeenPos = { ...crimePos };
  }

  return { changed: nextStars !== prevStars, prevStars };
}

export function stepWantedState(
  wanted: WantedState,
  playerPos: Vec3,
  isDirectlySpotted: boolean,
  danaHackActive: boolean,
  dt: number,
): { escaped: boolean } {
  if (wanted.stars <= 0) {
    wanted.isSpotted = false;
    wanted.unseenTimer = 0;
    wanted.arrestProgress = 0;
    return { escaped: false };
  }

  wanted.hackJamActive = danaHackActive;
  const effectiveSpotted = isDirectlySpotted && !danaHackActive;
  wanted.isSpotted = effectiveSpotted;

  if (effectiveSpotted) {
    wanted.lastSeenPos = { ...playerPos };
    wanted.unseenTimer = 0;
  } else {
    // Dana's Ghost Signal accelerates shaking tracking cleanly
    const rate = danaHackActive ? 1.75 : 1.0;
    wanted.unseenTimer += dt * rate;
    if (wanted.unseenTimer >= wanted.escapeDuration) {
      wanted.stars = 0;
      wanted.isSpotted = false;
      wanted.unseenTimer = 0;
      wanted.escapeDuration = 0;
      wanted.arrestProgress = 0;
      return { escaped: true };
    }
  }
  return { escaped: false };
}

/**
 * Combat damage with Armor absorption + Rico's 50% damage reduction ability
 */
export function applyDamageToCharacter(
  char: CharacterState,
  rawDamage: number,
): { actualDamage: number; died: boolean } {
  if (rawDamage <= 0 || char.health <= 0) {
    return { actualDamage: 0, died: false };
  }
  const reduction = char.id === 'rico' && char.abilityActiveRemaining > 0 ? 0.5 : 1.0;
  let remaining = Math.round(rawDamage * reduction);
  const actualDamage = remaining;

  if (char.armor > 0) {
    const absorbed = Math.min(char.armor, remaining);
    char.armor -= absorbed;
    remaining -= absorbed;
  }
  if (remaining > 0) {
    char.health = Math.max(0, char.health - remaining);
  }
  return { actualDamage, died: char.health <= 0 };
}

/**
 * Respawn at nearest clinic and lose 10% of active character's money
 */
export function respawnAtNearestClinic(char: CharacterState): {
  clinicName: string;
  clinicPos: Vec3;
  lostMoney: number;
} {
  let nearest = CLINICS[0];
  let bestDist = Infinity;
  for (const clinic of CLINICS) {
    const d = dist2D(char.position.x, char.position.z, clinic.pos.x, clinic.pos.z);
    if (d < bestDist) {
      bestDist = d;
      nearest = clinic;
    }
  }
  const lostMoney = Math.floor(char.money * 0.1);
  char.money = Math.max(0, char.money - lostMoney);
  char.health = 100;
  char.inVehicleId = null;
  char.position = {
    x: nearest.pos.x,
    y: groundHeightAt(nearest.pos.x, nearest.pos.z),
    z: nearest.pos.z,
  };
  return {
    clinicName: nearest.name,
    clinicPos: { ...char.position },
    lostMoney,
  };
}

/**
 * Economy purchase validation and transaction execution
 */
export function purchaseShopItem(
  itemId: ShopItemId,
  char: CharacterState,
  unlocks: UnlockState,
): { ok: boolean; reason?: string; price: number } {
  const item = SHOP_ITEMS[itemId];
  if (!item) return { ok: false, reason: 'Unknown item', price: 0 };

  if (itemId === 'pistol' && unlocks.pistol) {
    return { ok: false, reason: 'Already owned', price: item.price };
  }
  if (itemId === 'smg' && unlocks.smg) {
    return { ok: false, reason: 'Already owned', price: item.price };
  }
  if (itemId === 'sports_car' && unlocks.sportsCar) {
    return { ok: false, reason: 'Already owned', price: item.price };
  }
  if (itemId === 'extra_safehouse' && unlocks.extraSafehouse) {
    return { ok: false, reason: 'Already owned', price: item.price };
  }
  if (itemId === 'armor_refill' && char.armor >= 100) {
    return { ok: false, reason: 'Armor already full', price: item.price };
  }
  if (char.money < item.price) {
    return { ok: false, reason: `Need $${item.price.toLocaleString()}`, price: item.price };
  }

  char.money -= item.price;

  switch (itemId) {
    case 'pistol':
      unlocks.pistol = true;
      char.activeWeapon = 'pistol';
      char.ammoInMag.pistol = WEAPON_CONFIGS.pistol.magSize;
      char.reserveAmmo.pistol = WEAPON_CONFIGS.pistol.maxReserve;
      break;
    case 'smg':
      unlocks.smg = true;
      char.activeWeapon = 'smg';
      char.ammoInMag.smg = WEAPON_CONFIGS.smg.magSize;
      char.reserveAmmo.smg = WEAPON_CONFIGS.smg.maxReserve;
      break;
    case 'armor_refill':
      char.armor = 100;
      if (unlocks.pistol) char.reserveAmmo.pistol = WEAPON_CONFIGS.pistol.maxReserve;
      if (unlocks.smg) char.reserveAmmo.smg = WEAPON_CONFIGS.smg.maxReserve;
      break;
    case 'sports_car':
      unlocks.sportsCar = true;
      break;
    case 'extra_safehouse':
      unlocks.extraSafehouse = true;
      char.health = 100;
      break;
  }

  return { ok: true, price: item.price };
}

/**
 * Character initial state factory
 */
export function createDefaultCharacters(): Record<CharacterId, CharacterState> {
  const result = {} as Record<CharacterId, CharacterState>;
  (Object.keys(CHARACTER_CONFIGS) as CharacterId[]).forEach((id) => {
    const cfg = CHARACTER_CONFIGS[id];
    result[id] = {
      id,
      position: {
        x: cfg.spawnPos.x,
        y: groundHeightAt(cfg.spawnPos.x, cfg.spawnPos.z),
        z: cfg.spawnPos.z,
      },
      yaw: cfg.spawnYaw,
      money: STARTING_MONEY,
      health: 100,
      armor: 0,
      abilityActiveRemaining: 0,
      abilityCooldownRemaining: 0,
      activeWeapon: 'unarmed',
      ammoInMag: {
        pistol: WEAPON_CONFIGS.pistol.magSize,
        smg: WEAPON_CONFIGS.smg.magSize,
      },
      reserveAmmo: {
        pistol: 48,
        smg: 90,
      },
      inVehicleId: null,
    };
  });
  return result;
}

export function createDefaultUnlocks(): UnlockState {
  return {
    pistol: false,
    smg: false,
    sportsCar: false,
    extraSafehouse: false,
  };
}

/**
 * Mission State Machine builders (all 3 Story Missions + 2 Beach Strip Side Jobs)
 */
export function createMissionState(
  jobId: JobId,
  activeCharId: CharacterId,
  playerPos: Vec3,
  approach: HeistApproach | null = null,
): ActiveMissionState {
  const def = MISSION_DEFINITIONS.find((m) => m.id === jobId)!;
  const chosenApproach = jobId === 'big_score' ? approach ?? 'quiet' : null;

  let objectiveText = '';
  let targetPos: Vec3 | null = null;
  let timerRemaining: number | null = null;

  switch (jobId) {
    case 'first_ride':
      objectiveText = 'Find the marked Apex GT sports car in Midtown and press [F] to steal it.';
      targetPos = { ...WORLD_LANDMARKS.firstRideCarSpot };
      break;
    case 'port_run':
      objectiveText = 'Scout the Industrial Port security gate entrance.';
      targetPos = { ...WORLD_LANDMARKS.portScoutPoint };
      break;
    case 'big_score':
      objectiveText = 'Ensure you own gear (Pistol/SMG or Armor), then reach Neon Bay Bank Tower.';
      targetPos = { ...WORLD_LANDMARKS.bankEntrance };
      break;
    case 'beach_delivery':
      objectiveText = `Deliver package 1/${DELIVERY_STOPS.length}: ${DELIVERY_STOPS[0].label}`;
      targetPos = { ...DELIVERY_STOPS[0].pos };
      timerRemaining = 95;
      break;
    case 'coastal_race':
      objectiveText = `Enter a vehicle and hit Checkpoint 1/${RACE_CHECKPOINTS.length}`;
      targetPos = { ...RACE_CHECKPOINTS[0] };
      timerRemaining = 85;
      break;
  }

  return {
    jobId,
    title: def.title,
    briefing: def.briefing,
    approach: chosenApproach,
    stepIndex: 0,
    checkpointIndex: 0,
    objectiveText,
    targetPos,
    timerRemaining,
    checkpoint: {
      stepIndex: 0,
      playerPos: { ...playerPos },
      characterId: activeCharId,
      wantedStars: 0,
      gateOpened: false,
    },
    phase: 'briefing',
    gateOpened: false,
    coverWaveCleared: false,
    vaultProgress: 0,
    raceCheckpointIndex: 0,
    deliveryIndex: 0,
  };
}

export function computeMissionReward(jobId: JobId, approach: HeistApproach | null): number {
  const def = MISSION_DEFINITIONS.find((m) => m.id === jobId);
  if (!def) return 0;
  if (jobId === 'big_score' && approach === 'quiet' && def.quietReward) {
    return def.quietReward;
  }
  return def.baseReward;
}

/**
 * Save / Load Serialization with validation
 */
export function serializeSaveData(
  activeCharacterId: CharacterId,
  characters: Record<CharacterId, CharacterState>,
  unlocks: UnlockState,
  completedMissions: JobId[],
  bestRaceTime: number | null,
  deliveriesCompleted: number,
  audioMuted: boolean,
): string {
  const payload: SaveData = {
    version: SAVE_VERSION,
    activeCharacterId,
    characters: {
      marco: {
        position: { ...characters.marco.position },
        yaw: characters.marco.yaw,
        money: characters.marco.money,
        health: characters.marco.health,
        armor: characters.marco.armor,
        ammoInMag: { ...characters.marco.ammoInMag },
        reserveAmmo: { ...characters.marco.reserveAmmo },
      },
      dana: {
        position: { ...characters.dana.position },
        yaw: characters.dana.yaw,
        money: characters.dana.money,
        health: characters.dana.health,
        armor: characters.dana.armor,
        ammoInMag: { ...characters.dana.ammoInMag },
        reserveAmmo: { ...characters.dana.reserveAmmo },
      },
      rico: {
        position: { ...characters.rico.position },
        yaw: characters.rico.yaw,
        money: characters.rico.money,
        health: characters.rico.health,
        armor: characters.rico.armor,
        ammoInMag: { ...characters.rico.ammoInMag },
        reserveAmmo: { ...characters.rico.reserveAmmo },
      },
    },
    unlocks: { ...unlocks },
    completedMissions: [...new Set(completedMissions)],
    bestRaceTime,
    deliveriesCompleted,
    audioMuted,
  };
  return JSON.stringify(payload);
}

export function parseSaveData(raw: string | null): SaveData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    if (!parsed || parsed.version !== SAVE_VERSION || !parsed.characters || !parsed.unlocks) {
      return null;
    }
    const validIds: CharacterId[] = ['marco', 'dana', 'rico'];
    for (const id of validIds) {
      const c = parsed.characters[id];
      if (!c || typeof c.money !== 'number' || !c.position) return null;
    }
    const active: CharacterId = validIds.includes(parsed.activeCharacterId as CharacterId)
      ? (parsed.activeCharacterId as CharacterId)
      : 'marco';
    return {
      version: SAVE_VERSION,
      activeCharacterId: active,
      characters: parsed.characters,
      unlocks: {
        pistol: Boolean(parsed.unlocks.pistol),
        smg: Boolean(parsed.unlocks.smg),
        sportsCar: Boolean(parsed.unlocks.sportsCar),
        extraSafehouse: Boolean(parsed.unlocks.extraSafehouse),
      },
      completedMissions: Array.isArray(parsed.completedMissions)
        ? (parsed.completedMissions as JobId[])
        : [],
      bestRaceTime: typeof parsed.bestRaceTime === 'number' ? parsed.bestRaceTime : null,
      deliveriesCompleted:
        typeof parsed.deliveriesCompleted === 'number' ? parsed.deliveriesCompleted : 0,
      audioMuted: Boolean(parsed.audioMuted),
    };
  } catch {
    return null;
  }
}
