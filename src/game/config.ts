import type {
  CharacterConfig,
  CharacterId,
  DistrictId,
  MissionDefinition,
  ShopItemConfig,
  ShopItemId,
  Vec3,
  VehicleSpec,
  VehicleType,
  WantedLevelConfig,
  WeaponConfig,
  WeaponId,
} from './types';

export const SAVE_STORAGE_KEY = 'neon_bay_save_v1';
export const SAVE_VERSION = 1;
export const STARTING_MONEY = 500;
export const MAX_ACTIVE_CARS = 25;
export const MAX_ACTIVE_PEDESTRIANS = 40;
export const FIXED_DT = 1 / 60;

// Single config table for the 5-star Wanted System
export const WANTED_CONFIG: Record<number, WantedLevelConfig> = {
  1: {
    stars: 1,
    trigger: 'hit_near_police',
    label: 'Minor Offense',
    policeCars: 1,
    roadblocks: 0,
    armoredVans: 0,
    helicopter: false,
    toughOfficers: false,
    escapeSeconds: 15,
  },
  2: {
    stars: 2,
    trigger: 'steal_car_seen',
    label: 'Grand Theft',
    policeCars: 2,
    roadblocks: 0,
    armoredVans: 0,
    helicopter: false,
    toughOfficers: false,
    escapeSeconds: 25,
  },
  3: {
    stars: 3,
    trigger: 'shoot_public',
    label: 'Armed Disturbance',
    policeCars: 4,
    roadblocks: 2,
    armoredVans: 0,
    helicopter: false,
    toughOfficers: false,
    escapeSeconds: 40,
  },
  4: {
    stars: 4,
    trigger: 'attack_police',
    label: 'Tactical Response',
    policeCars: 4,
    roadblocks: 3,
    armoredVans: 2,
    helicopter: false,
    toughOfficers: true,
    escapeSeconds: 60,
  },
  5: {
    stars: 5,
    trigger: 'bank_heist_loud',
    label: 'Citywide Lockdown',
    policeCars: 5,
    roadblocks: 4,
    armoredVans: 2,
    helicopter: true,
    toughOfficers: true,
    escapeSeconds: 90,
  },
};

export const CRIME_TO_MIN_STARS: Record<WantedLevelConfig['trigger'], number> = {
  hit_near_police: 1,
  steal_car_seen: 2,
  shoot_public: 3,
  attack_police: 4,
  bank_heist_loud: 5,
};

// Three original playable protagonists
export const CHARACTER_CONFIGS: Record<CharacterId, CharacterConfig> = {
  marco: {
    id: 'marco',
    name: 'Marco Reyes',
    background: 'Retired getaway driver',
    abilityName: 'Apex Focus',
    abilityDesc: 'Slows time while driving for razor-sharp drifts',
    abilityDuration: 8,
    abilityCooldown: 45,
    accentColor: '#F59E0B',
    jacketColor: 0xd97706,
    pantsColor: 0x1e293b,
    spawnPos: { x: 10, y: 0, z: 20 },
    spawnYaw: 2.35, // Facing NE toward Bank Tower & Civic Plaza
  },
  dana: {
    id: 'dana',
    name: 'Dana Cruz',
    background: 'Street-smart hacker',
    abilityName: 'Ghost Signal',
    abilityDesc: 'Police lose live tracking and search radar scrambles',
    abilityDuration: 8,
    abilityCooldown: 45,
    accentColor: '#22D3EE',
    jacketColor: 0x0891b2,
    pantsColor: 0x0f172a,
    spawnPos: { x: -72, y: 0, z: 18 },
    spawnYaw: 1.55, // Facing Sunset Diner & Boardwalk
  },
  rico: {
    id: 'rico',
    name: 'Rico Santos',
    background: 'Ex-soldier',
    abilityName: 'Iron Stance',
    abilityDesc: 'Takes half damage from all incoming fire and impacts',
    abilityDuration: 8,
    abilityCooldown: 45,
    accentColor: '#EF4444',
    jacketColor: 0xb91c1c,
    pantsColor: 0x27272a,
    spawnPos: { x: -12, y: 11, z: -172 },
    spawnYaw: 0.0, // Facing South over the entire sunset skyline
  },
};

export const CHARACTER_ORDER: CharacterId[] = ['marco', 'dana', 'rico'];

// Weapons
export const WEAPON_CONFIGS: Record<WeaponId, WeaponConfig> = {
  unarmed: {
    id: 'unarmed',
    name: 'Unarmed',
    price: 0,
    damage: 18,
    fireInterval: 0.45,
    magSize: 0,
    maxReserve: 0,
    reloadTime: 0,
    range: 3.2,
    spread: 0,
    automatic: false,
  },
  pistol: {
    id: 'pistol',
    name: '9mm Sidearm',
    price: 400,
    damage: 30,
    fireInterval: 0.28,
    magSize: 12,
    maxReserve: 96,
    reloadTime: 1.2,
    range: 62,
    spread: 0.015,
    automatic: false,
  },
  smg: {
    id: 'smg',
    name: 'Vector SMG',
    price: 3000,
    damage: 20,
    fireInterval: 0.1,
    magSize: 30,
    maxReserve: 180,
    reloadTime: 1.5,
    range: 55,
    spread: 0.04,
    automatic: true,
  },
};

// Economy & Shop items (exact spec prices)
export const SHOP_ITEMS: Record<ShopItemId, ShopItemConfig> = {
  pistol: {
    id: 'pistol',
    name: 'Pistol',
    description: 'Reliable 9mm sidearm with 12-round mag & spare ammo.',
    price: 400,
    category: 'weapon',
    repeatable: false,
  },
  smg: {
    id: 'smg',
    name: 'SMG',
    description: 'Rapid-fire compact submachine gun for heavy shootouts.',
    price: 3000,
    category: 'weapon',
    repeatable: false,
  },
  armor_refill: {
    id: 'armor_refill',
    name: 'Armor Refill',
    description: 'Restores tactical body armor to 100 and tops up ammo.',
    price: 250,
    category: 'gear',
    repeatable: true,
  },
  sports_car: {
    id: 'sports_car',
    name: 'Apex GT Sports Car',
    description: 'Delivers a tuned sunset-gold coupe to your safehouse.',
    price: 12000,
    category: 'vehicle',
    repeatable: false,
  },
  extra_safehouse: {
    id: 'extra_safehouse',
    name: 'Extra Safehouse',
    description: 'Unlocks the Hillside East Villa with private garage & heal.',
    price: 15000,
    category: 'property',
    repeatable: false,
  },
};

export const SHOP_ITEM_ORDER: ShopItemId[] = [
  'pistol',
  'smg',
  'armor_refill',
  'sports_car',
  'extra_safehouse',
];

// Vehicle archetypes
export const VEHICLE_SPECS: Record<VehicleType, VehicleSpec> = {
  sedan: {
    type: 'sedan',
    name: 'Bayline Sedan',
    maxSpeed: 28,
    accel: 19,
    brakeDecel: 28,
    turnRate: 2.35,
    driftGrip: 2.1,
    normalGrip: 7.5,
    maxHp: 100,
    radius: 2.3,
    halfWidth: 1.05,
    halfLength: 2.25,
  },
  sports: {
    type: 'sports',
    name: 'Apex GT Coupe',
    maxSpeed: 40,
    accel: 29,
    brakeDecel: 34,
    turnRate: 2.7,
    driftGrip: 1.9,
    normalGrip: 8.5,
    maxHp: 95,
    radius: 2.35,
    halfWidth: 1.1,
    halfLength: 2.3,
  },
  truck: {
    type: 'truck',
    name: 'Harbor Hauler',
    maxSpeed: 22,
    accel: 13,
    brakeDecel: 22,
    turnRate: 1.85,
    driftGrip: 2.5,
    normalGrip: 6.5,
    maxHp: 160,
    radius: 2.9,
    halfWidth: 1.3,
    halfLength: 3.1,
  },
  motorbike: {
    type: 'motorbike',
    name: 'Coastline Moto',
    maxSpeed: 36,
    accel: 30,
    brakeDecel: 32,
    turnRate: 3.2,
    driftGrip: 2.4,
    normalGrip: 9.5,
    maxHp: 65,
    radius: 1.3,
    halfWidth: 0.55,
    halfLength: 1.25,
  },
  police_car: {
    type: 'police_car',
    name: 'NBPD Interceptor',
    maxSpeed: 34,
    accel: 25,
    brakeDecel: 32,
    turnRate: 2.55,
    driftGrip: 2.1,
    normalGrip: 8.0,
    maxHp: 120,
    radius: 2.35,
    halfWidth: 1.08,
    halfLength: 2.35,
  },
  armored_van: {
    type: 'armored_van',
    name: 'Tactical Armored Van',
    maxSpeed: 24,
    accel: 15,
    brakeDecel: 24,
    turnRate: 1.8,
    driftGrip: 2.8,
    normalGrip: 7.0,
    maxHp: 240,
    radius: 2.9,
    halfWidth: 1.35,
    halfLength: 3.0,
  },
  helicopter: {
    type: 'helicopter',
    name: 'NBPD Air-One',
    maxSpeed: 32,
    accel: 16,
    brakeDecel: 16,
    turnRate: 2.0,
    driftGrip: 4.0,
    normalGrip: 4.0,
    maxHp: 300,
    radius: 3.5,
    halfWidth: 2.0,
    halfLength: 4.2,
  },
};

// Key World Landmarks & Service Locations
export const WORLD_LANDMARKS = {
  bankTower: { x: 90, y: 0, z: -30 },
  bankEntrance: { x: 90, y: 0, z: -8 },
  bankVault: { x: 90, y: 0, z: -15 },
  policeStation: { x: 150, y: 0, z: 30 },
  plaza: { x: 30, y: 0, z: -30 },
  downtownShop: { x: 30, y: 0, z: 16 },
  beachDiner: { x: -90, y: 0, z: 30 },
  boardwalkPier: { x: -165, y: 0, z: 10 },
  portGate: { x: 60, y: 0, z: 92 },
  portGateConsole: { x: 48, y: 0, z: 86 },
  portCargoTruck: { x: 92, y: 0, z: 132 },
  portScoutPoint: { x: 60, y: 0, z: 74 },
  hillsideLookout: { x: 0, y: 12.5, z: -194 },
  starterSafehouse: { x: -144, y: 6.5, z: -160 },
  extraSafehouse: { x: 144, y: 6.5, z: -160 },
  extraGarageSpot: { x: 132, y: 5.5, z: -150 },
  starterGarageSpot: { x: -132, y: 5.5, z: -150 },
  firstRideCarSpot: { x: -60, y: 0, z: -48 },
  deliveryHub: { x: -108, y: 0, z: 54 },
  raceStart: { x: -120, y: 0, z: -12 },
} as const;

export const CLINICS: Array<{ name: string; pos: Vec3 }> = [
  { name: 'Downtown Bay Medical', pos: { x: 136, y: 0, z: -90 } },
  { name: 'Sunset Strip Urgent Care', pos: { x: -78, y: 0, z: -90 } },
  { name: 'Harbor Trauma Clinic', pos: { x: 136, y: 0, z: 96 } },
];

export const DISTRICT_LABELS: Record<DistrictId, string> = {
  downtown: 'Downtown',
  beach_strip: 'Beach Strip',
  industrial_port: 'Industrial Port',
  hillside: 'Hillside',
};

export function getDistrictAt(x: number, z: number): DistrictId {
  if (z < -125) return 'hillside';
  if (z > 82 && x > -15) return 'industrial_port';
  if (x < -12) return 'beach_strip';
  return 'downtown';
}

export const DELIVERY_STOPS: Array<{ label: string; pos: Vec3 }> = [
  { label: 'Sunset Diner Patio', pos: { x: -92, y: 0, z: 16 } },
  { label: 'Boardwalk Pier Entrance', pos: { x: -124, y: 0, z: 10 } },
  { label: 'Civic Plaza Fountain', pos: { x: 16, y: 0, z: -30 } },
  { label: 'Hillside Lookout Terrace', pos: { x: 0, y: 12, z: -182 } },
];

export const RACE_CHECKPOINTS: Vec3[] = [
  { x: -120, y: 0, z: -60 },
  { x: -60, y: 0, z: -120 },
  { x: 60, y: 0, z: -120 },
  { x: 120, y: 0, z: -60 },
  { x: 120, y: 0, z: 60 },
  { x: 0, y: 0, z: 60 },
  { x: -120, y: 0, z: 60 },
  { x: -120, y: 0, z: -12 },
];

// Story Missions & Beach Strip Side Activities
export const MISSION_DEFINITIONS: MissionDefinition[] = [
  {
    id: 'first_ride',
    title: 'First Ride',
    category: 'story',
    district: 'hillside',
    summary: 'Boost a marked sports coupe, shake a 2-star pursuit, and stash it at the Hillside Safehouse.',
    briefing: 'A collector left an unlocked Apex GT near Midtown. Boost it, ditch the two-star patrol response by breaking line of sight, and deliver it to the Hillside Safehouse intact.',
    rewardLabel: '$1,500',
    baseReward: 1500,
  },
  {
    id: 'port_run',
    title: 'Port Run',
    category: 'story',
    district: 'industrial_port',
    summary: 'Scout the Industrial Port, switch to Dana to hack the gate, use Rico for cover, and drive the cargo out.',
    briefing: 'High-value cargo sits behind the Industrial Port security gate. Scout the entrance, switch to Dana Cruz to hack the gate panel, use Rico Santos to clear the dock guards, and drive the cargo truck back to the safehouse.',
    rewardLabel: '$4,000',
    baseReward: 4000,
  },
  {
    id: 'big_score',
    title: 'The Big Score',
    category: 'story',
    district: 'downtown',
    summary: 'Gear up, choose Loud or Quiet, crack the Downtown Bank Tower vault, and escape in Marco’s getaway car.',
    briefing: 'The Neon Bay Bank Tower vault is full. Make sure you own a firearm or armor, choose Loud ($15,000) or Quiet ($20,000), crack the vault inside the tower entrance, and escape to Hillside in Marco’s getaway coupe.',
    rewardLabel: '$15,000 Loud / $20,000 Quiet',
    baseReward: 15000,
    quietReward: 20000,
    supportsApproach: true,
  },
  {
    id: 'beach_delivery',
    title: 'Boardwalk Express',
    category: 'side',
    district: 'beach_strip',
    summary: 'Timed coastal courier run starting near the Sunset Diner across four scenic drop-offs.',
    briefing: 'Hit all four Neon Bay courier drop points before the sunset timer expires. Fast driving earns a clean $900 payout.',
    rewardLabel: '$900',
    baseReward: 900,
  },
  {
    id: 'coastal_race',
    title: 'Sunset Strip Circuit',
    category: 'side',
    district: 'beach_strip',
    summary: 'High-speed 8-checkpoint street race looping Beach Strip and Downtown boulevards.',
    briefing: 'Grab any fast car or bike, tear through all 8 illuminated street checkpoints around the bayfront circuit before time runs out, and pocket $1,400.',
    rewardLabel: '$1,400',
    baseReward: 1400,
  },
];
