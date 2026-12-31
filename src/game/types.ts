export type DistrictId = 'downtown' | 'beach_strip' | 'industrial_port' | 'hillside';

export type CharacterId = 'marco' | 'dana' | 'rico';

export type WeaponId = 'unarmed' | 'pistol' | 'smg';

export type VehicleType =
  | 'sedan'
  | 'sports'
  | 'truck'
  | 'motorbike'
  | 'police_car'
  | 'armored_van'
  | 'helicopter';

export type VehicleDamageState = 'clean' | 'smoking' | 'critical' | 'wrecked';

export type CrimeType =
  | 'hit_near_police'
  | 'steal_car_seen'
  | 'shoot_public'
  | 'attack_police'
  | 'bank_heist_loud';

export type JobId =
  | 'first_ride'
  | 'port_run'
  | 'big_score'
  | 'beach_delivery'
  | 'coastal_race';

export type HeistApproach = 'loud' | 'quiet';

export type GameScreenState = 'title' | 'playing' | 'paused' | 'gameover';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tag?: 'building' | 'gate' | 'roadblock' | 'prop';
}

export interface WantedLevelConfig {
  stars: number;
  trigger: CrimeType;
  label: string;
  policeCars: number;
  roadblocks: number;
  armoredVans: number;
  helicopter: boolean;
  toughOfficers: boolean;
  escapeSeconds: number;
}

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  background: string;
  abilityName: string;
  abilityDesc: string;
  abilityDuration: number;
  abilityCooldown: number;
  accentColor: string;
  jacketColor: number;
  pantsColor: number;
  spawnPos: Vec3;
  spawnYaw: number;
}

export interface CharacterState {
  id: CharacterId;
  position: Vec3;
  yaw: number;
  money: number;
  health: number;
  armor: number;
  abilityActiveRemaining: number;
  abilityCooldownRemaining: number;
  activeWeapon: WeaponId;
  ammoInMag: Record<'pistol' | 'smg', number>;
  reserveAmmo: Record<'pistol' | 'smg', number>;
  inVehicleId: string | null;
}

export interface WeaponConfig {
  id: WeaponId;
  name: string;
  price: number;
  damage: number;
  fireInterval: number;
  magSize: number;
  maxReserve: number;
  reloadTime: number;
  range: number;
  spread: number;
  automatic: boolean;
}

export type ShopItemId = 'pistol' | 'smg' | 'armor_refill' | 'sports_car' | 'extra_safehouse';

export interface ShopItemConfig {
  id: ShopItemId;
  name: string;
  description: string;
  price: number;
  category: 'weapon' | 'gear' | 'vehicle' | 'property';
  repeatable: boolean;
}

export interface VehicleSpec {
  type: VehicleType;
  name: string;
  maxSpeed: number;
  accel: number;
  brakeDecel: number;
  turnRate: number;
  driftGrip: number;
  normalGrip: number;
  maxHp: number;
  radius: number;
  halfWidth: number;
  halfLength: number;
}

export interface VehicleData {
  id: string;
  type: VehicleType;
  color: number;
  position: Vec3;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  isHandbraking: boolean;
  hp: number;
  maxHp: number;
  damageState: VehicleDamageState;
  driver: 'none' | 'player' | 'traffic' | 'police';
  roadEdgeId: number;
  edgeT: number;
  stuckTimer: number;
  isMissionVehicle?: boolean;
  missionTag?: string;
  isOwned?: boolean;
}

export type NpcKind = 'civilian' | 'officer' | 'swat' | 'dock_guard' | 'bank_guard';

export type NpcAiState =
  | 'walk'
  | 'flee'
  | 'report'
  | 'patrol'
  | 'pursue'
  | 'take_cover'
  | 'telegraph'
  | 'shoot'
  | 'down';

export interface NpcData {
  id: string;
  kind: NpcKind;
  position: Vec3;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  aiState: NpcAiState;
  walkDir: number;
  homePos: Vec3;
  targetPos: Vec3;
  stateTimer: number;
  attackCooldown: number;
  telegraphTimer: number;
  koTimer: number;
  hitFlashTimer: number;
  shirtColor: number;
  missionTag?: string;
}

export interface WantedState {
  stars: number;
  isSpotted: boolean;
  unseenTimer: number;
  escapeDuration: number;
  lastSeenPos: Vec3;
  hackJamActive: boolean;
  arrestProgress: number;
}

export interface UnlockState {
  pistol: boolean;
  smg: boolean;
  sportsCar: boolean;
  extraSafehouse: boolean;
}

export interface MissionCheckpoint {
  stepIndex: number;
  playerPos: Vec3;
  characterId: CharacterId;
  wantedStars: number;
  gateOpened?: boolean;
}

export interface ActiveMissionState {
  jobId: JobId;
  title: string;
  briefing: string;
  approach: HeistApproach | null;
  stepIndex: number;
  checkpointIndex: number;
  objectiveText: string;
  targetPos: Vec3 | null;
  timerRemaining: number | null;
  checkpoint: MissionCheckpoint;
  phase: 'briefing' | 'active' | 'completed' | 'failed';
  failReason?: string;
  rewardAmount?: number;
  extraCounter?: string;
  gateOpened?: boolean;
  coverWaveCleared?: boolean;
  vaultProgress?: number;
  raceCheckpointIndex?: number;
  deliveryIndex?: number;
}

export interface MissionDefinition {
  id: JobId;
  title: string;
  category: 'story' | 'side';
  district: DistrictId;
  summary: string;
  briefing: string;
  rewardLabel: string;
  baseReward: number;
  quietReward?: number;
  supportsApproach?: boolean;
}

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  hasTrafficLight: boolean;
  neighbors: number[];
}

export interface RoadEdge {
  id: number;
  from: number;
  to: number;
  dx: number;
  dz: number;
  length: number;
  axis: 'ns' | 'ew';
  laneOffsetX: number;
  laneOffsetZ: number;
}

export interface TrafficLightState {
  cycleTime: number;
  nsPhase: 'green' | 'yellow' | 'red';
  ewPhase: 'green' | 'yellow' | 'red';
}

export interface SaveData {
  version: number;
  activeCharacterId: CharacterId;
  characters: Record<CharacterId, {
    position: Vec3;
    yaw: number;
    money: number;
    health: number;
    armor: number;
    ammoInMag: Record<'pistol' | 'smg', number>;
    reserveAmmo: Record<'pistol' | 'smg', number>;
  }>;
  unlocks: UnlockState;
  completedMissions: JobId[];
  bestRaceTime: number | null;
  deliveriesCompleted: number;
  audioMuted: boolean;
}

export interface MinimapMarker {
  x: number;
  z: number;
  kind: 'mission' | 'shop' | 'clinic' | 'safehouse' | 'police' | 'heli' | 'vehicle' | 'character' | 'delivery' | 'race';
  label?: string;
  color?: string;
}

export interface HudSnapshot {
  screen: GameScreenState;
  activeCharacterId: CharacterId;
  characterName: string;
  characterRole: string;
  characterAccent: string;
  districtName: string;
  money: number;
  health: number;
  armor: number;
  abilityName: string;
  abilityActiveRemaining: number;
  abilityCooldownRemaining: number;
  abilityDuration: number;
  abilityCooldown: number;
  weapon: WeaponId;
  weaponName: string;
  ammoInMag: number;
  reserveAmmo: number;
  isReloading: boolean;
  wantedStars: number;
  wantedSpotted: boolean;
  wantedEscapeProgress: number;
  wantedUnseenRemaining: number;
  inVehicle: boolean;
  vehicleName: string;
  speedMph: number;
  vehicleHp: number;
  vehicleDamageState: VehicleDamageState;
  interactPrompt: string | null;
  notification: string | null;
  activeMission: ActiveMissionState | null;
  completedMissions: JobId[];
  unlocks: UnlockState;
  charactersSummary: Array<{
    id: CharacterId;
    name: string;
    background: string;
    abilityName: string;
    abilityDesc: string;
    accentColor: string;
    money: number;
    health: number;
    district: string;
    cooldownRemaining: number;
  }>;
  bestRaceTime: number | null;
  deliveriesCompleted: number;
  audioMuted: boolean;
  isSwitchingCharacter: boolean;
  respawnBanner: string | null;
  hasSaveData: boolean;
  damageFlash: number;
}
