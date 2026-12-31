import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CHARACTER_CONFIGS,
  CHARACTER_ORDER,
  CLINICS,
  DELIVERY_STOPS,
  DISTRICT_LABELS,
  FIXED_DT,
  MAX_ACTIVE_CARS,
  MAX_ACTIVE_PEDESTRIANS,
  RACE_CHECKPOINTS,
  SAVE_STORAGE_KEY,
  VEHICLE_SPECS,
  WANTED_CONFIG,
  WEAPON_CONFIGS,
  WORLD_LANDMARKS,
  getDistrictAt,
} from '../game/config';
import { EventBus } from '../game/events';
import {
  ROAD_X,
  ROAD_Z,
  createRoadGraph,
  evaluateTrafficLights,
  getEdgePoint,
  groundHeightAt,
  type RoadGraph,
} from '../game/roadGraph';
import {
  applyDamageToCharacter,
  checkSphereOverlap2D,
  clamp,
  computeMissionReward,
  computeVehicleDamageState,
  createDefaultCharacters,
  createDefaultUnlocks,
  createInitialWantedState,
  createMissionState,
  dist2D,
  parseSaveData,
  purchaseShopItem,
  resolveCircleAABBs,
  respawnAtNearestClinic,
  serializeSaveData,
  stepArcadeVehicle,
  stepWantedState,
  triggerCrimeOnWanted,
  wrapAngle,
} from '../game/rules';
import type {
  AABB,
  ActiveMissionState,
  CharacterId,
  CharacterState,
  CrimeType,
  GameScreenState,
  HeistApproach,
  HudSnapshot,
  JobId,
  MinimapMarker,
  NpcData,
  ShopItemId,
  UnlockState,
  Vec3,
  VehicleData,
  VehicleType,
  WantedState,
  WeaponId,
} from '../game/types';
import { AudioEngine } from './audio';
import {
  buildHumanoidModel,
  buildVehicleModel,
  type HumanoidRig,
  type VehicleRig,
} from './models';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { buildNeonBayWorld, type WorldBuildResult } from './world';

// Module-scope reusable scratch objects (zero GC inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _col = new THREE.Color();

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
}

interface VehicleInstance {
  data: VehicleData;
  rig: VehicleRig;
}

interface NpcInstance {
  data: NpcData;
  rig: HumanoidRig;
}

interface RoadblockProp {
  mesh: THREE.Group;
  aabbId: string;
}

export class NeonBayEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private isSoftwareGl = false;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private sunLight!: THREE.DirectionalLight;
  private textures!: ProceduralTextureSet;
  private graph!: RoadGraph;
  private world!: WorldBuildResult;
  private bus = new EventBus();
  private audio = new AudioEngine();

  private frameId = 0;
  private disposed = false;
  private lastTimeMs = 0;
  private accumulator = 0;
  private elapsed = 0;
  private hudEmitTimer = 0;
  private hitstopTimer = 0;
  private cameraTrauma = 0;
  private damageFlash = 0;

  // Game State
  private screen: GameScreenState = 'title';
  private activeCharId: CharacterId = 'marco';
  private characters: Record<CharacterId, CharacterState> = createDefaultCharacters();
  private characterRigs: Record<CharacterId, HumanoidRig> = {} as Record<CharacterId, HumanoidRig>;
  private unlocks: UnlockState = createDefaultUnlocks();
  private wanted: WantedState = createInitialWantedState();
  private completedMissions: JobId[] = [];
  private bestRaceTime: number | null = null;
  private deliveriesCompleted = 0;
  private activeMission: ActiveMissionState | null = null;
  private hasSaveData = false;

  // Player On-Foot Physics
  private playerVy = 0;
  private playerGrounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private walkCycleDist = 0;
  private fireCooldown = 0;
  private reloadTimer = 0;
  private interactPrompt: string | null = null;
  private notification: string | null = null;
  private notificationTimer = 0;
  private respawnBanner: string | null = null;
  private respawnBannerTimer = 0;

  // Camera Rig & Sky-Cam Character Switch State
  private camYaw = Math.PI;
  private camPitch = 0.24;
  private camPos = new THREE.Vector3(10, 8, 32);
  private camLook = new THREE.Vector3(10, 2, 20);
  private switchAnim: {
    active: boolean;
    t: number;
    fromPos: Vec3;
    toPos: Vec3;
    targetId: CharacterId;
  } = {
    active: false,
    t: 0,
    fromPos: { x: 0, y: 0, z: 0 },
    toPos: { x: 0, y: 0, z: 0 },
    targetId: 'marco',
  };

  // Dynamic Entities (Pooled)
  private vehicles: VehicleInstance[] = [];
  private npcs: NpcInstance[] = [];
  private helicopter: VehicleInstance | null = null;
  private roadblocks: RoadblockProp[] = [];
  private portGateOpenProgress = 0;
  private portGateUnlocked = false;
  private raceStartElapsed = 0;

  // Pooled Particle Ring Buffer (120 instances)
  private particleMesh!: THREE.InstancedMesh;
  private particles: PooledParticle[] = [];
  private particleCursor = 0;

  // Input State
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private mouseDown = false;
  private isDraggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  // Minimap Canvas Ref
  private minimapCanvas: HTMLCanvasElement | null = null;

  // Bound DOM listeners for clean teardown
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundMouseDown: (e: MouseEvent) => void;
  private boundMouseUp: () => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundResize: () => void;
  private boundBlur: () => void;
  private boundContextLost: (e: Event) => void;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundMouseDown = this.handleMouseDown.bind(this);
    this.boundMouseUp = this.handleMouseUp.bind(this);
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundResize = this.handleResize.bind(this);
    this.boundBlur = this.handleBlur.bind(this);
    this.boundContextLost = (e: Event) => e.preventDefault();

    this.detectSoftwareGl();
    this.initRendererAndScene();
    this.initWorldAndPools();
    this.loadFromStorage();
    this.wireEventBus();
    this.attachListeners();

    this.syncCharacterMeshes();
    this.emitHud();

    this.lastTimeMs = performance.now();
    this.tick();
  }

  private detectSoftwareGl(): void {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) {
        this.isSoftwareGl = true;
        return;
      }
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      this.isSoftwareGl = true;
    }
  }

  private initRendererAndScene(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'neon-bay-canvas');
    this.renderer.domElement.addEventListener('webglcontextlost', this.boundContextLost);
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x28213e);
    this.scene.fog = new THREE.FogExp2(0x4b2e4c, 0.0029);

    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.2, 800);
    this.camera.position.copy(this.camPos);

    // Mandatory studio environment reflection map on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Warm coastal sunset directional key + cool twilight sky/warm ground hemisphere fill
    this.sunLight = new THREE.DirectionalLight(0xffb46b, 2.2);
    this.sunLight.position.set(-130, 62, 75);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 110;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const hemi = new THREE.HemisphereLight(0x8899d6, 0x3b2833, 1.05);
    this.scene.add(hemi);

    const rim = new THREE.DirectionalLight(0x60a5fa, 0.45);
    rim.position.set(90, 45, -110);
    this.scene.add(rim);
  }

  private initWorldAndPools(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.graph = createRoadGraph();
    this.world = buildNeonBayWorld(this.graph, this.textures);
    this.scene.add(this.world.group);

    // Build all 3 playable character meshes (all stay live in the world at their own positions!)
    for (const id of CHARACTER_ORDER) {
      const cfg = CHARACTER_CONFIGS[id];
      const rig = buildHumanoidModel(cfg.jacketColor, cfg.pantsColor, this.textures.contactShadow, id);
      this.characterRigs[id] = rig;
      this.scene.add(rig.group);
    }

    // Pooled Particle Ring Buffer (120 cubes)
    const pGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, 120);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < 120; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 0.001,
        color: 0xffffff,
      });
    }

    // Spawn 4 Starter Showcase Parked Vehicles near Marco & Landmarks (Sedan, Sports, Truck, Motorbike)
    this.spawnVehicle('sedan', 0x3b82f6, { x: 18, y: 0, z: 12 }, Math.PI * 0.5, 'none');
    this.spawnVehicle('sports', 0xf59e0b, { x: -8, y: 0, z: 10 }, 0, 'none');
    this.spawnVehicle('motorbike', 0xef4444, { x: -64, y: 0, z: 14 }, Math.PI * 0.5, 'none');
    this.spawnVehicle('truck', 0x64748b, { x: 74, y: 0, z: 68 }, Math.PI, 'none');
    this.spawnVehicle('sedan', 0x10b981, { x: -124, y: 0, z: -20 }, 0, 'none');
    this.spawnVehicle('sports', 0x22d3ee, { x: -18, y: groundHeightAt(-18, -168), z: -168 }, Math.PI * 0.5, 'none');

    // Spawn Pooled Traffic Cars along the Road Graph (keeping total <= MAX_ACTIVE_CARS)
    const trafficTypes: VehicleType[] = ['sedan', 'sedan', 'sports', 'truck', 'motorbike'];
    const trafficColors = [0xe2e8f0, 0x38bdf8, 0xf97316, 0x94a3b8, 0xf43f5e, 0x14b8a6, 0xa855f7];
    for (let i = 0; i < 12; i++) {
      const edgeIdx = (i * 9) % this.graph.edges.length;
      const edge = this.graph.edges[edgeIdx];
      const pt = getEdgePoint(this.graph, edge, 0.25 + (i % 3) * 0.25);
      const yaw = Math.atan2(edge.dx, edge.dz);
      const vType = trafficTypes[i % trafficTypes.length];
      const inst = this.spawnVehicle(vType, trafficColors[i % trafficColors.length], pt, yaw, 'traffic');
      if (inst) {
        inst.data.roadEdgeId = edge.id;
        inst.data.edgeT = 0.25 + (i % 3) * 0.25;
      }
    }

    // Spawn 1 Police Cruiser parked near Police HQ
    this.spawnVehicle('police_car', 0x131d36, { x: 146, y: 0, z: 10 }, Math.PI, 'none');

    // Spawn Pooled Pedestrians walking sidewalks across all districts (<= 40 total)
    const pedColors = [0xf59e0b, 0x22d3ee, 0xfb7185, 0x34d399, 0xa78bfa, 0xe2e8f0, 0xf97316];
    const heroSpawns = CHARACTER_ORDER.map((id) => CHARACTER_CONFIGS[id].spawnPos);
    for (let i = 0; i < 28; i++) {
      const rx = ROAD_X[i % ROAD_X.length];
      const rz = ROAD_Z[(i * 2) % (ROAD_Z.length - 1)];
      if (rx === -120 && rz > 60) continue;
      const sideX = i % 2 === 0 ? 9.5 : -9.5;
      const px = clamp(rx + sideX, -138, 188);
      const pz = clamp(rz + ((i % 5) - 2) * 10, -185, 110);
      if (heroSpawns.some((hs) => dist2D(px, pz, hs.x, hs.z) < 12)) continue;
      this.spawnNpc('civilian', { x: px, y: groundHeightAt(px, pz), z: pz }, pedColors[i % pedColors.length]);
    }

    // Spawn 2 Ambient Patrol Officers near Downtown Plaza / Police HQ
    this.spawnNpc('officer', { x: 132, y: 0, z: 18 }, 0x1d4ed8);
    this.spawnNpc('officer', { x: 74, y: 0, z: -2 }, 0x1d4ed8);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private wireEventBus(): void {
    this.bus.on('audio:sfx', ({ sfx }) => {
      this.audio.playSfx(sfx);
    });

    this.bus.on('crime:reported', ({ type, pos }) => {
      if (this.screen !== 'playing') return;
      const res = triggerCrimeOnWanted(this.wanted, type, pos);
      if (res.changed) {
        this.bus.emit('wanted:changed', { stars: this.wanted.stars, prevStars: res.prevStars });
      }
    });

    this.bus.on('wanted:changed', ({ stars, prevStars }) => {
      if (stars > prevStars) {
        const cfg = WANTED_CONFIG[stars];
        this.showNotification(`${stars}★ WANTED — ${cfg.label.toUpperCase()}`);
        this.bus.emit('audio:sfx', { sfx: 'alarm' });
      } else if (stars === 0 && prevStars > 0) {
        this.showNotification('Police evaded! Heat cleared.');
        this.clearPoliceRoadblocks();
      }
      this.syncPoliceForces();
    });
  }

  private spawnVehicle(
    type: VehicleType,
    color: number,
    pos: Vec3,
    yaw: number,
    driver: VehicleData['driver'],
    opts?: { isMissionVehicle?: boolean; missionTag?: string; isOwned?: boolean },
  ): VehicleInstance | null {
    if (type !== 'helicopter' && this.vehicles.length >= MAX_ACTIVE_CARS) {
      // Recycle a distant non-mission traffic car to stay strictly <= MAX_ACTIVE_CARS
      const activePos = this.characters[this.activeCharId].position;
      let recycleIdx = -1;
      let farthest = -1;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i].data;
        if (v.driver === 'traffic' && !v.isMissionVehicle && !v.isOwned) {
          const d = dist2D(v.position.x, v.position.z, activePos.x, activePos.z);
          if (d > farthest) {
            farthest = d;
            recycleIdx = i;
          }
        }
      }
      if (recycleIdx === -1) return null;
      const old = this.vehicles[recycleIdx];
      this.scene.remove(old.rig.group);
      this.vehicles.splice(recycleIdx, 1);
    }

    const spec = VEHICLE_SPECS[type];
    const rig = buildVehicleModel(type, color, this.textures.contactShadow);
    const y = type === 'helicopter' ? 28 : groundHeightAt(pos.x, pos.z);
    rig.group.position.set(pos.x, y, pos.z);
    rig.group.rotation.y = yaw;
    this.scene.add(rig.group);

    const data: VehicleData = {
      id: `veh_${Math.random().toString(36).slice(2, 9)}`,
      type,
      color,
      position: { x: pos.x, y, z: pos.z },
      vx: 0,
      vz: 0,
      yaw,
      speed: 0,
      steerAngle: 0,
      isHandbraking: false,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      damageState: 'clean',
      driver,
      roadEdgeId: 0,
      edgeT: 0,
      stuckTimer: 0,
      isMissionVehicle: opts?.isMissionVehicle,
      missionTag: opts?.missionTag,
      isOwned: opts?.isOwned,
    };

    const inst: VehicleInstance = { data, rig };
    if (type === 'helicopter') {
      this.helicopter = inst;
    } else {
      this.vehicles.push(inst);
    }
    return inst;
  }

  private spawnNpc(
    kind: NpcData['kind'],
    pos: Vec3,
    shirtColor: number,
    missionTag?: string,
  ): NpcInstance | null {
    if (this.npcs.length >= MAX_ACTIVE_PEDESTRIANS) {
      // Recycle farthest civilian
      const activePos = this.characters[this.activeCharId].position;
      let idx = -1;
      let far = -1;
      for (let i = 0; i < this.npcs.length; i++) {
        const n = this.npcs[i].data;
        if (n.kind === 'civilian' && !n.missionTag) {
          const d = dist2D(n.position.x, n.position.z, activePos.x, activePos.z);
          if (d > far) {
            far = d;
            idx = i;
          }
        }
      }
      if (idx === -1) return null;
      this.scene.remove(this.npcs[idx].rig.group);
      this.npcs.splice(idx, 1);
    }

    const pantsColor = kind === 'officer' || kind === 'swat' ? 0x0f172a : 0x1e293b;
    const jacketColor =
      kind === 'officer'
        ? 0x1d4ed8
        : kind === 'swat'
          ? 0x111827
          : kind === 'dock_guard' || kind === 'bank_guard'
            ? 0x7c2d12
            : shirtColor;

    const rig = buildHumanoidModel(jacketColor, pantsColor, this.textures.contactShadow, kind);
    const y = groundHeightAt(pos.x, pos.z);
    rig.group.position.set(pos.x, y, pos.z);
    rig.weaponMesh.visible = kind !== 'civilian';
    this.scene.add(rig.group);

    const maxHp =
      kind === 'swat'
        ? 110
        : kind === 'officer' || kind === 'bank_guard'
          ? 70
          : kind === 'dock_guard'
            ? 60
            : 40;

    const data: NpcData = {
      id: `npc_${Math.random().toString(36).slice(2, 9)}`,
      kind,
      position: { x: pos.x, y, z: pos.z },
      vx: 0,
      vz: 0,
      yaw: Math.random() * Math.PI * 2,
      hp: maxHp,
      maxHp,
      aiState: kind === 'civilian' ? 'walk' : 'patrol',
      walkDir: Math.random() > 0.5 ? 1 : -1,
      homePos: { x: pos.x, y, z: pos.z },
      targetPos: { x: pos.x, y, z: pos.z },
      stateTimer: 0,
      attackCooldown: 0.8 + Math.random() * 0.8,
      telegraphTimer: 0,
      koTimer: 0,
      hitFlashTimer: 0,
      shirtColor: jacketColor,
      missionTag,
    };

    const inst: NpcInstance = { data, rig };
    this.npcs.push(inst);
    return inst;
  }

  // ==================== PUBLIC CONTROLS FOR REACT SHELL ====================

  setMinimapCanvas(canvas: HTMLCanvasElement | null): void {
    this.minimapCanvas = canvas;
  }

  startGame(resetProgress = false, fromUserGesture = true): void {
    if (fromUserGesture) {
      this.audio.unlock();
    }
    if (resetProgress) {
      this.resetSaveData();
    }
    this.screen = 'playing';
    this.audio.setPaused(false);
    this.keys.clear();
    this.justPressed.clear();
    this.mouseDown = false;

    const char = this.characters[this.activeCharId];
    this.camYaw = char.yaw + Math.PI;
    this.camPitch = 0.22;
    this.camPos.set(
      char.position.x - Math.sin(char.yaw) * 8,
      char.position.y + 4.5,
      char.position.z - Math.cos(char.yaw) * 8,
    );
    this.camLook.set(char.position.x, char.position.y + 1.6, char.position.z);

    this.syncOwnedAssets();
    this.emitHud();
  }

  setPaused(paused: boolean): void {
    if (this.screen === 'title') return;
    this.screen = paused ? 'paused' : 'playing';
    this.audio.setPaused(paused);
    this.keys.clear();
    this.justPressed.clear();
    this.mouseDown = false;
    if (paused && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  returnToTitle(): void {
    this.saveToStorage();
    this.screen = 'title';
    this.audio.setPaused(true);
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.saveToStorage();
    this.emitHud();
  }

  selectWeapon(weapon: WeaponId): void {
    const char = this.characters[this.activeCharId];
    if (weapon === 'pistol' && !this.unlocks.pistol) return;
    if (weapon === 'smg' && !this.unlocks.smg) return;
    char.activeWeapon = weapon;
    this.reloadTimer = 0;
    this.bus.emit('audio:sfx', { sfx: 'ui' });
    this.emitHud();
  }

  buyItem(itemId: ShopItemId): { ok: boolean; reason?: string } {
    this.audio.unlock();
    const char = this.characters[this.activeCharId];
    const res = purchaseShopItem(itemId, char, this.unlocks);
    if (!res.ok) {
      this.showNotification(res.reason || 'Purchase unavailable');
      this.emitHud();
      return res;
    }
    this.bus.emit('economy:purchased', { itemId, price: res.price });
    this.bus.emit('audio:sfx', { sfx: 'cash' });

    if (itemId === 'sports_car') {
      this.syncOwnedAssets();
      this.showNotification('Apex GT delivered to your Hillside Safehouse!');
    } else if (itemId === 'extra_safehouse') {
      this.showNotification('Hillside East Villa unlocked! Health restored.');
    } else if (itemId === 'pistol') {
      this.showNotification('9mm Pistol equipped! Press [1/2] to switch, Click to fire.');
    } else if (itemId === 'smg') {
      this.showNotification('Vector SMG equipped! Rapid fire ready.');
    } else {
      this.showNotification('Body armor refilled to 100 & ammo topped up!');
    }

    this.saveToStorage();
    this.emitHud();
    return res;
  }

  switchCharacter(targetId: CharacterId): void {
    if (targetId === this.activeCharId || this.switchAnim.active) return;
    this.audio.unlock();
    const fromChar = this.characters[this.activeCharId];
    const toChar = this.characters[targetId];

    // If exiting a vehicle during switch, keep previous char parked safely
    if (fromChar.inVehicleId) {
      const v = this.vehicles.find((vh) => vh.data.id === fromChar.inVehicleId);
      if (v) v.data.driver = 'none';
      fromChar.inVehicleId = null;
    }

    this.switchAnim = {
      active: true,
      t: 0,
      fromPos: { ...fromChar.position },
      toPos: { ...toChar.position },
      targetId,
    };

    const prevId = this.activeCharId;
    this.activeCharId = targetId;
    this.camYaw = toChar.yaw + Math.PI;
    this.bus.emit('character:switched', { from: prevId, to: targetId });
    this.bus.emit('audio:sfx', { sfx: 'ability' });
    this.showNotification(`Switched to ${CHARACTER_CONFIGS[targetId].name}`);
    this.saveToStorage();
    this.emitHud();
  }

  triggerAbility(): void {
    if (this.screen !== 'playing') return;
    this.audio.unlock();
    const char = this.characters[this.activeCharId];
    const cfg = CHARACTER_CONFIGS[this.activeCharId];
    if (char.abilityCooldownRemaining > 0 || char.abilityActiveRemaining > 0) {
      return;
    }
    char.abilityActiveRemaining = cfg.abilityDuration;
    char.abilityCooldownRemaining = cfg.abilityCooldown;
    this.bus.emit('ability:used', { characterId: char.id, abilityName: cfg.abilityName });
    this.bus.emit('audio:sfx', { sfx: 'ability' });
    this.spawnBurst(char.position.x, char.position.y + 1.2, char.position.z, 16, parseInt(cfg.accentColor.slice(1), 16));
    this.showNotification(`${cfg.abilityName.toUpperCase()} ACTIVE (${cfg.abilityDuration}s)`);
    this.emitHud();
  }

  startJob(jobId: JobId, approach: HeistApproach | null = null): void {
    this.audio.unlock();
    this.cleanupMissionEntities();
    const char = this.characters[this.activeCharId];
    this.activeMission = createMissionState(jobId, this.activeCharId, char.position, approach);
    this.setupMissionEntities(this.activeMission);
    this.bus.emit('mission:started', { jobId });
    this.bus.emit('audio:sfx', { sfx: 'ui' });
    this.emitHud();
  }

  acceptMissionBriefing(): void {
    if (!this.activeMission) return;
    this.audio.unlock();
    this.activeMission.phase = 'active';
    if (this.activeMission.jobId === 'coastal_race') {
      this.raceStartElapsed = this.elapsed;
    }
    if (this.activeMission.targetPos) {
      const col = this.activeMission.jobId === 'coastal_race' ? 0x22d3ee : 0xf59e0b;
      this.world.setMissionBeacon(this.activeMission.targetPos, col);
    }
    this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
    this.emitHud();
  }

  retryMissionFromCheckpoint(): void {
    if (!this.activeMission) return;
    this.audio.unlock();
    const m = this.activeMission;
    const cp = m.checkpoint;
    this.cleanupMissionEntities();

    // Restore character, position, health, and checkpoint wanted stars
    this.activeCharId = cp.characterId;
    const char = this.characters[this.activeCharId];
    char.health = 100;
    char.inVehicleId = null;
    char.position = { ...cp.playerPos };

    this.wanted = createInitialWantedState();
    if (cp.wantedStars > 0) {
      this.wanted.stars = cp.wantedStars;
      this.wanted.escapeDuration = WANTED_CONFIG[cp.wantedStars].escapeSeconds;
      this.wanted.lastSeenPos = { ...cp.playerPos };
      this.wanted.isSpotted = true;
    }
    this.clearPoliceRoadblocks();
    this.syncPoliceForces();

    m.phase = 'active';
    m.failReason = undefined;
    m.stepIndex = cp.stepIndex;
    m.gateOpened = Boolean(cp.gateOpened);
    this.portGateUnlocked = Boolean(cp.gateOpened);
    this.portGateOpenProgress = cp.gateOpened ? 1 : 0;
    this.world.updateGateOpen(this.portGateOpenProgress);

    this.setupMissionEntities(m);
    if (m.jobId === 'beach_delivery') {
      m.timerRemaining = 95;
      m.deliveryIndex = 0;
      m.targetPos = { ...DELIVERY_STOPS[0].pos };
      m.objectiveText = `Deliver package 1/${DELIVERY_STOPS.length}: ${DELIVERY_STOPS[0].label}`;
    } else if (m.jobId === 'coastal_race') {
      m.timerRemaining = 85;
      m.raceCheckpointIndex = 0;
      this.raceStartElapsed = this.elapsed;
      m.targetPos = { ...RACE_CHECKPOINTS[0] };
      m.objectiveText = `Hit Checkpoint 1/${RACE_CHECKPOINTS.length}`;
    } else if (m.jobId === 'first_ride' && m.stepIndex === 0) {
      m.targetPos = { ...WORLD_LANDMARKS.firstRideCarSpot };
      m.objectiveText = 'Find the marked Apex GT sports car in Midtown and press [F] to steal it.';
    }

    if (m.targetPos) {
      this.world.setMissionBeacon(m.targetPos, m.jobId === 'coastal_race' ? 0x22d3ee : 0xf59e0b);
    }
    this.showNotification('Retrying from last checkpoint!');
    this.emitHud();
  }

  dismissMissionResult(): void {
    if (!this.activeMission) return;
    if (this.activeMission.phase === 'completed' || this.activeMission.phase === 'failed') {
      this.cleanupMissionEntities();
      this.world.setMissionBeacon(null);
      this.activeMission = null;
      this.emitHud();
    }
  }

  abortActiveJob(): void {
    this.cleanupMissionEntities();
    this.world.setMissionBeacon(null);
    this.activeMission = null;
    this.showNotification('Active job cancelled.');
    this.emitHud();
  }

  saveNow(): void {
    this.saveToStorage();
    this.showNotification('Progress saved to local storage.');
    this.emitHud();
  }

  resetSaveData(): void {
    try {
      localStorage.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    this.hasSaveData = false;
    this.activeCharId = 'marco';
    this.characters = createDefaultCharacters();
    this.unlocks = createDefaultUnlocks();
    this.wanted = createInitialWantedState();
    this.completedMissions = [];
    this.bestRaceTime = null;
    this.deliveriesCompleted = 0;
    this.cleanupMissionEntities();
    this.activeMission = null;
    this.world.setMissionBeacon(null);
    this.clearPoliceRoadblocks();
    this.syncCharacterMeshes();
    this.emitHud();
  }

  // ==================== STORAGE ====================

  private saveToStorage(): void {
    try {
      const json = serializeSaveData(
        this.activeCharId,
        this.characters,
        this.unlocks,
        this.completedMissions,
        this.bestRaceTime,
        this.deliveriesCompleted,
        this.audio.isMuted(),
      );
      localStorage.setItem(SAVE_STORAGE_KEY, json);
      this.hasSaveData = true;
    } catch {
      // ignore storage quota errors
    }
  }

  private loadFromStorage(): void {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      const parsed = parseSaveData(raw);
      if (!parsed) return;
      this.hasSaveData = true;
      this.activeCharId = parsed.activeCharacterId;
      this.unlocks = parsed.unlocks;
      this.completedMissions = parsed.completedMissions;
      this.bestRaceTime = parsed.bestRaceTime;
      this.deliveriesCompleted = parsed.deliveriesCompleted;
      this.audio.setMuted(parsed.audioMuted);

      for (const id of CHARACTER_ORDER) {
        const saved = parsed.characters[id];
        const c = this.characters[id];
        c.position = { ...saved.position };
        c.yaw = saved.yaw;
        c.money = saved.money;
        c.health = Math.max(10, saved.health);
        c.armor = saved.armor;
        c.ammoInMag = { ...saved.ammoInMag };
        c.reserveAmmo = { ...saved.reserveAmmo };
        if (this.unlocks.smg) c.activeWeapon = 'smg';
        else if (this.unlocks.pistol) c.activeWeapon = 'pistol';
      }
      this.syncOwnedAssets();
    } catch {
      // ignore corrupted storage
    }
  }

  private syncOwnedAssets(): void {
    if (this.unlocks.sportsCar) {
      const exists = this.vehicles.some((v) => v.data.isOwned);
      if (!exists) {
        const spot = this.unlocks.extraSafehouse
          ? WORLD_LANDMARKS.extraGarageSpot
          : WORLD_LANDMARKS.starterGarageSpot;
        this.spawnVehicle('sports', 0xfbbf24, spot, 0, 'none', { isOwned: true });
      }
    }
  }

  // ==================== INPUT HANDLING ====================

  private attachListeners(): void {
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('resize', this.boundResize);
    window.addEventListener('blur', this.boundBlur);
    this.renderer.domElement.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mouseup', this.boundMouseUp);
    window.addEventListener('mousemove', this.boundMouseMove);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(code)) {
      if (this.screen === 'playing') {
        e.preventDefault();
      }
    }
    if (!this.keys.has(code)) {
      this.justPressed.add(code);
    }
    this.keys.add(code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.screen !== 'playing') return;
    this.audio.unlock();
    if (e.button === 0) {
      this.mouseDown = true;
      this.justPressed.add('MouseLeft');
    }
    if (e.button === 2) {
      this.isDraggingLook = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  }

  private handleMouseUp(): void {
    this.mouseDown = false;
    this.isDraggingLook = false;
  }

  private handleMouseMove(e: MouseEvent): void {
    if (this.screen !== 'playing') return;
    if (document.pointerLockElement === this.renderer.domElement) {
      this.camYaw = wrapAngle(this.camYaw - e.movementX * 0.0026);
      this.camPitch = clamp(this.camPitch + e.movementY * 0.0022, -0.15, 0.72);
    } else if (this.isDraggingLook) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.camYaw = wrapAngle(this.camYaw - dx * 0.0045);
      this.camPitch = clamp(this.camPitch + dy * 0.0035, -0.15, 0.72);
    }
  }

  private handleBlur(): void {
    this.keys.clear();
    this.justPressed.clear();
    this.mouseDown = false;
    this.isDraggingLook = false;
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  // ==================== MAIN LOOP (FIXED PHYSICS + SOFTWARE WEBGL PACING) ====================

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.min((now - this.lastTimeMs) / 1000, 0.05);
    this.lastTimeMs = now;
    this.elapsed += rawDt;

    if (this.screen === 'title') {
      this.updateTitleFlyover(rawDt);
      this.updateTrafficAndSignals(rawDt);
      this.world.updateAnimatedProps(this.elapsed);
    } else if (this.screen === 'playing') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      } else {
        const activeChar = this.characters[this.activeCharId];
        const marcoSlowMo =
          this.activeCharId === 'marco' &&
          activeChar.abilityActiveRemaining > 0 &&
          activeChar.inVehicleId !== null;
        const timeScale = marcoSlowMo ? 0.5 : 1.0;

        this.accumulator += rawDt * timeScale;
        let steps = 0;
        while (this.accumulator >= FIXED_DT && steps < 3) {
          this.fixedStep(FIXED_DT);
          this.accumulator -= FIXED_DT;
          steps++;
        }
        this.updateAudio(rawDt, timeScale);
      }
      this.updateCamera(rawDt);
      this.updateParticles(rawDt);
      this.world.updateAnimatedProps(this.elapsed);
    }

    this.damageFlash = Math.max(0, this.damageFlash - rawDt * 2.5);
    this.cameraTrauma = Math.max(0, this.cameraTrauma - rawDt * 1.8);

    // Move directional shadow frustum cleanly around active focal area
    if (!this.isSoftwareGl) {
      const targetPos =
        this.screen === 'title' ? this.camLook : this.characters[this.activeCharId].position;
      this.sunLight.position.set(targetPos.x - 110, 62, targetPos.z + 65);
      this.sunLight.target.position.set(targetPos.x, 0, targetPos.z);
    }

    this.renderer.render(this.scene, this.camera);

    if (this.screen === 'playing') {
      this.drawMinimap();
      this.hudEmitTimer += rawDt;
      if (this.hudEmitTimer >= 0.1) {
        this.hudEmitTimer = 0;
        this.emitHud();
      }
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateTitleFlyover(dt: number): void {
    const angle = this.elapsed * 0.14;
    const radius = 128;
    const targetX = 32;
    const targetZ = -8;
    this.camera.position.set(
      targetX + Math.cos(angle) * radius,
      44 + Math.sin(angle * 0.7) * 8,
      targetZ + Math.sin(angle) * radius,
    );
    this.camLook.set(targetX + 18, 12, targetZ - 14);
    this.camera.lookAt(this.camLook);
    void dt;
  }

  // ==================== FIXED PHYSICS STEP (1/60s) ====================

  private fixedStep(dt: number): void {
    // Update timers & notifications
    if (this.notificationTimer > 0) {
      this.notificationTimer -= dt;
      if (this.notificationTimer <= 0) this.notification = null;
    }
    if (this.respawnBannerTimer > 0) {
      this.respawnBannerTimer -= dt;
      if (this.respawnBannerTimer <= 0) this.respawnBanner = null;
    }

    // Update all 3 character ability cooldowns
    for (const id of CHARACTER_ORDER) {
      const c = this.characters[id];
      if (c.abilityActiveRemaining > 0) {
        c.abilityActiveRemaining = Math.max(0, c.abilityActiveRemaining - dt);
      }
      if (c.abilityCooldownRemaining > 0) {
        c.abilityCooldownRemaining = Math.max(0, c.abilityCooldownRemaining - dt);
      }
    }

    // Animate Port Security Gate sliding open once unlocked
    if (this.portGateUnlocked && this.portGateOpenProgress < 1) {
      this.portGateOpenProgress = Math.min(1, this.portGateOpenProgress + dt * 0.9);
      this.world.updateGateOpen(this.portGateOpenProgress);
    }

    // One-shot hotkeys
    if (this.justPressed.has('KeyQ')) this.triggerAbility();
    if (this.justPressed.has('Digit1')) this.selectWeapon('unarmed');
    if (this.justPressed.has('Digit2')) this.selectWeapon('pistol');
    if (this.justPressed.has('Digit3')) this.selectWeapon('smg');
    if (this.justPressed.has('KeyR')) this.startReload();
    if (this.justPressed.has('KeyF')) this.handleVehicleEnterExit();
    if (this.justPressed.has('KeyE')) this.handleContextInteract();

    // Active Player Step (On Foot vs Driving)
    const char = this.characters[this.activeCharId];
    if (!this.switchAnim.active) {
      if (char.inVehicleId) {
        this.stepPlayerDriving(char, dt);
      } else {
        this.stepPlayerOnFoot(char, dt);
        this.stepPlayerCombat(char, dt);
      }
    }

    this.updateTrafficAndSignals(dt);
    this.updateNpcsAndHostiles(dt);
    this.updateWantedAndPolice(dt);
    this.updateActiveMission(dt);
    this.updateContextPrompt();
    this.syncCharacterMeshes();

    this.justPressed.clear();
  }

  private getIgnoredAabbTags(): Set<string> | undefined {
    return this.portGateUnlocked ? new Set(['gate']) : undefined;
  }

  private stepPlayerOnFoot(char: CharacterState, dt: number): void {
    const moveFwd =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const moveStrafe =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    // Camera-relative movement direction
    const camFwdX = -Math.sin(this.camYaw);
    const camFwdZ = -Math.cos(this.camYaw);
    const camRightX = Math.cos(this.camYaw);
    const camRightZ = -Math.sin(this.camYaw);

    let dirX = camFwdX * moveFwd + camRightX * moveStrafe;
    let dirZ = camFwdZ * moveFwd + camRightZ * moveStrafe;
    const len = Math.hypot(dirX, dirZ);

    const isSprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const moveSpeed = isSprinting ? 10.5 : 6.4;

    if (len > 0.01) {
      dirX /= len;
      dirZ /= len;
      const targetYaw = Math.atan2(dirX, dirZ);
      const diff = wrapAngle(targetYaw - char.yaw);
      char.yaw = wrapAngle(char.yaw + diff * Math.min(1, dt * 12));

      const nextX = char.position.x + dirX * moveSpeed * dt;
      const nextZ = char.position.z + dirZ * moveSpeed * dt;
      const resolved = resolveCircleAABBs(nextX, nextZ, 0.55, this.world.aabbs, this.getIgnoredAabbTags());
      char.position.x = resolved.x;
      char.position.z = resolved.z;
      this.walkCycleDist += moveSpeed * dt;
    }

    // Jump with Coyote Time (0.1s) & Input Buffering (0.12s)
    if (this.justPressed.has('Space')) {
      this.jumpBufferTimer = 0.12;
    } else if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer -= dt;
    }

    const groundY = groundHeightAt(char.position.x, char.position.z);
    if (char.position.y <= groundY + 0.05 && this.playerVy <= 0) {
      this.playerGrounded = true;
      this.coyoteTimer = 0.1;
      char.position.y = groundY;
      this.playerVy = 0;
    } else {
      this.playerGrounded = false;
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.playerVy = 8.4;
      this.playerGrounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.spawnBurst(char.position.x, char.position.y + 0.1, char.position.z, 5, 0xcbd5e1);
    }

    if (!this.playerGrounded) {
      this.playerVy -= 22 * dt;
      char.position.y += this.playerVy * dt;
      if (char.position.y < groundY) {
        char.position.y = groundY;
        this.playerVy = 0;
        this.playerGrounded = true;
      }
    }
  }

  private stepPlayerDriving(char: CharacterState, dt: number): void {
    const inst = this.vehicles.find((v) => v.data.id === char.inVehicleId);
    if (!inst) {
      char.inVehicleId = null;
      return;
    }
    const v = inst.data;
    const throttle =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const steer =
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
    const handbrake = this.keys.has('Space');

    const { impactSpeed } = stepArcadeVehicle(
      v,
      throttle,
      steer,
      handbrake,
      dt,
      this.world.aabbs,
      this.getIgnoredAabbTags(),
    );

    if (impactSpeed > 9) {
      this.cameraTrauma = Math.min(1, this.cameraTrauma + impactSpeed * 0.025);
      this.bus.emit('audio:sfx', { sfx: 'impact' });
      this.spawnBurst(v.position.x, v.position.y + 0.9, v.position.z, 10, 0xfbbf24);
    }

    // Drift tire smoke & vehicle damage smoke/fire particles
    if (handbrake && v.speed > 7 && Math.random() < 0.45) {
      this.spawnParticle(v.position.x, v.position.y + 0.2, v.position.z, 0, 1.2, 0, 0.45, 0.35, 0xd1d5db);
    }
    if (v.damageState === 'smoking' && Math.random() < 0.25) {
      this.spawnParticle(v.position.x, v.position.y + 1.2, v.position.z, 0, 2.2, 0, 0.7, 0.38, 0x64748b);
    } else if (v.damageState === 'critical' && Math.random() < 0.5) {
      this.spawnParticle(v.position.x, v.position.y + 1.3, v.position.z, 0, 3.0, 0, 0.5, 0.42, 0xf97316);
    }

    // Vehicle-to-Vehicle collisions
    const mySpec = VEHICLE_SPECS[v.type];
    for (const other of this.vehicles) {
      if (other === inst) continue;
      const oSpec = VEHICLE_SPECS[other.data.type];
      const ov = checkSphereOverlap2D(
        v.position.x,
        v.position.z,
        mySpec.radius,
        other.data.position.x,
        other.data.position.z,
        oSpec.radius,
      );
      if (ov.overlapping) {
        v.position.x += ov.nx * ov.overlap * 0.5;
        v.position.z += ov.nz * ov.overlap * 0.5;
        other.data.position.x -= ov.nx * ov.overlap * 0.5;
        other.data.position.z -= ov.nz * ov.overlap * 0.5;
        const relSpd = Math.hypot(v.vx - other.data.vx, v.vz - other.data.vz);
        if (relSpd > 8) {
          other.data.vx -= ov.nx * relSpd * 0.45;
          other.data.vz -= ov.nz * relSpd * 0.45;
          v.vx *= 0.72;
          v.vz *= 0.72;
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.35);
          this.bus.emit('audio:sfx', { sfx: 'impact' });
          this.spawnBurst(
            (v.position.x + other.data.position.x) * 0.5,
            v.position.y + 0.9,
            (v.position.z + other.data.position.z) * 0.5,
            10,
            0xfbbf24,
          );
          if (other.data.type === 'police_car' || other.data.type === 'armored_van') {
            this.reportCrime('attack_police', v.position, 'police');
          } else if (this.isPoliceNearby(v.position, 65)) {
            this.reportCrime('hit_near_police', v.position, 'police');
          }
        }
      }
    }

    // Vehicle-to-NPC collisions
    for (const npc of this.npcs) {
      if (npc.data.aiState === 'down') continue;
      const d = dist2D(v.position.x, v.position.z, npc.data.position.x, npc.data.position.z);
      if (d < mySpec.radius + 0.65 && v.speed > 6) {
        this.damageNpc(npc, v.speed * 2.2, v.vx * 0.3, v.vz * 0.3);
        if (npc.data.kind === 'officer' || npc.data.kind === 'swat') {
          this.reportCrime('attack_police', v.position, 'police');
        } else if (this.isPoliceNearby(v.position, 70)) {
          this.reportCrime('hit_near_police', v.position, 'police');
        } else {
          this.alertNearbyPedestrians(v.position, 32, 'hit_near_police');
        }
      }
    }

    // Sync character position to driver seat
    char.position.x = v.position.x;
    char.position.y = v.position.y;
    char.position.z = v.position.z;
    char.yaw = v.yaw;

    // Gentle chase camera auto-follow behind moving car
    if (v.speed > 2.5 && !this.isDraggingLook && document.pointerLockElement !== this.renderer.domElement) {
      const targetCamYaw = wrapAngle(v.yaw + Math.PI);
      const diff = wrapAngle(targetCamYaw - this.camYaw);
      this.camYaw = wrapAngle(this.camYaw + diff * Math.min(1, dt * 3.8));
    }

    this.syncVehicleMesh(inst, dt);
  }

  private handleVehicleEnterExit(): void {
    const char = this.characters[this.activeCharId];
    if (char.inVehicleId) {
      const inst = this.vehicles.find((v) => v.data.id === char.inVehicleId);
      if (inst) {
        inst.data.driver = 'none';
        const exitX = inst.data.position.x + Math.cos(inst.data.yaw) * 2.4;
        const exitZ = inst.data.position.z - Math.sin(inst.data.yaw) * 2.4;
        const safe = resolveCircleAABBs(exitX, exitZ, 0.6, this.world.aabbs, this.getIgnoredAabbTags());
        char.position.x = safe.x;
        char.position.z = safe.z;
        char.position.y = groundHeightAt(safe.x, safe.z);
        this.bus.emit('vehicle:exited', { vehicleId: inst.data.id });
        this.bus.emit('audio:sfx', { sfx: 'door' });
      }
      char.inVehicleId = null;
      this.emitHud();
      return;
    }

    // Find nearest drivable vehicle within 5.5m
    let best: VehicleInstance | null = null;
    let bestDist = 5.5;
    for (const inst of this.vehicles) {
      if (inst.data.damageState === 'wrecked') continue;
      const d = dist2D(char.position.x, char.position.z, inst.data.position.x, inst.data.position.z);
      if (d < bestDist) {
        bestDist = d;
        best = inst;
      }
    }
    if (!best) return;

    const wasTrafficOrPolice = best.data.driver === 'traffic' || best.data.type === 'police_car';
    best.data.driver = 'player';
    char.inVehicleId = best.data.id;
    this.bus.emit('audio:sfx', { sfx: 'door' });
    this.bus.emit('vehicle:entered', {
      vehicleId: best.data.id,
      vehicleType: best.data.type,
      isMission: Boolean(best.data.isMissionVehicle),
    });

    if (wasTrafficOrPolice && !best.data.isOwned) {
      if (best.data.type === 'police_car' || this.isPoliceNearby(best.data.position, 68)) {
        this.reportCrime('steal_car_seen', best.data.position, 'police');
      } else {
        this.alertNearbyPedestrians(best.data.position, 28, 'steal_car_seen');
      }
    }
    this.emitHud();
  }

  private startReload(): void {
    const char = this.characters[this.activeCharId];
    if (char.inVehicleId || char.activeWeapon === 'unarmed' || this.reloadTimer > 0) return;
    const w = char.activeWeapon;
    const cfg = WEAPON_CONFIGS[w];
    if (char.ammoInMag[w] >= cfg.magSize || char.reserveAmmo[w] <= 0) return;
    this.reloadTimer = cfg.reloadTime;
    this.bus.emit('audio:sfx', { sfx: 'reload' });
    this.emitHud();
  }

  private stepPlayerCombat(char: CharacterState, dt: number): void {
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0 && char.activeWeapon !== 'unarmed') {
        const w = char.activeWeapon;
        const cfg = WEAPON_CONFIGS[w];
        const needed = cfg.magSize - char.ammoInMag[w];
        const take = Math.min(needed, char.reserveAmmo[w]);
        char.ammoInMag[w] += take;
        char.reserveAmmo[w] -= take;
        this.emitHud();
      }
      return;
    }

    const wCfg = WEAPON_CONFIGS[char.activeWeapon];
    const wantsFire = wCfg.automatic
      ? this.mouseDown || this.keys.has('KeyJ')
      : this.justPressed.has('MouseLeft') || this.justPressed.has('KeyJ');

    if (!wantsFire || this.fireCooldown > 0) return;

    if (char.activeWeapon !== 'unarmed') {
      const w = char.activeWeapon;
      if (char.ammoInMag[w] <= 0) {
        this.startReload();
        return;
      }
      char.ammoInMag[w]--;
      this.fireCooldown = wCfg.fireInterval;
      this.bus.emit('audio:sfx', { sfx: w });
      this.cameraTrauma = Math.min(1, this.cameraTrauma + (w === 'pistol' ? 0.14 : 0.08));

      // Aim along camera forward direction with generous forgiving cone on targets
      const aimDirX = -Math.sin(this.camYaw);
      const aimDirZ = -Math.cos(this.camYaw);
      char.yaw = Math.atan2(aimDirX, aimDirZ);

      const muzzleX = char.position.x + aimDirX * 0.8;
      const muzzleY = char.position.y + 1.35;
      const muzzleZ = char.position.z + aimDirZ * 0.8;
      this.spawnBurst(muzzleX, muzzleY, muzzleZ, 4, 0xfde68a);

      // Hitscan check against NPCs in aim cone
      let bestNpc: NpcInstance | null = null;
      let bestScore = wCfg.range;
      for (const npc of this.npcs) {
        if (npc.data.aiState === 'down') continue;
        const dx = npc.data.position.x - char.position.x;
        const dz = npc.data.position.z - char.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > wCfg.range || dist < 0.3) continue;
        const dot = (dx / dist) * aimDirX + (dz / dist) * aimDirZ;
        if (dot > 0.88 && dist < bestScore) {
          bestScore = dist;
          bestNpc = npc;
        }
      }

      if (bestNpc) {
        this.damageNpc(bestNpc, wCfg.damage, aimDirX * 4, aimDirZ * 4);
        this.hitstopTimer = 0.032;
        if (bestNpc.data.kind === 'officer' || bestNpc.data.kind === 'swat') {
          this.reportCrime('attack_police', char.position, 'police');
        }
      } else {
        // Check vehicle hit
        for (const veh of this.vehicles) {
          const dx = veh.data.position.x - char.position.x;
          const dz = veh.data.position.z - char.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > wCfg.range || dist < 1) continue;
          const dot = (dx / dist) * aimDirX + (dz / dist) * aimDirZ;
          if (dot > 0.92) {
            veh.data.hp = Math.max(0, veh.data.hp - wCfg.damage * 0.55);
            veh.data.damageState = computeVehicleDamageState(veh.data.hp, veh.data.maxHp);
            this.spawnBurst(veh.data.position.x, veh.data.position.y + 1.0, veh.data.position.z, 8, 0xfbbf24);
            break;
          }
        }
      }

      // Public gunfire triggers 3★ wanted or alerts pedestrians
      if (this.isPoliceNearby(char.position, 90)) {
        this.reportCrime('shoot_public', char.position, 'police');
      } else {
        this.alertNearbyPedestrians(char.position, 55, 'shoot_public');
      }
      this.emitHud();
    } else {
      // Unarmed melee shove
      this.fireCooldown = wCfg.fireInterval;
      this.bus.emit('audio:sfx', { sfx: 'impact' });
      for (const npc of this.npcs) {
        if (npc.data.aiState === 'down') continue;
        const d = dist2D(char.position.x, char.position.z, npc.data.position.x, npc.data.position.z);
        if (d < 3.0) {
          this.damageNpc(npc, wCfg.damage, Math.sin(char.yaw) * 3, Math.cos(char.yaw) * 3);
          if (npc.data.kind === 'officer' || npc.data.kind === 'swat') {
            this.reportCrime('attack_police', char.position, 'police');
          }
          break;
        }
      }
    }
  }

  private damageNpc(npc: NpcInstance, dmg: number, knockX: number, knockZ: number): void {
    npc.data.hp = Math.max(0, npc.data.hp - dmg);
    npc.data.hitFlashTimer = 0.08;
    npc.data.vx += knockX;
    npc.data.vz += knockZ;
    this.spawnBurst(npc.data.position.x, npc.data.position.y + 1.2, npc.data.position.z, 10, 0xfbbf24);

    if (npc.data.hp <= 0) {
      npc.data.aiState = 'down';
      npc.data.koTimer = 6.0;
      if (npc.rig.telegraphRing) npc.rig.telegraphRing.visible = false;
      this.bus.emit('combat:hit', {
        target: 'npc',
        pos: npc.data.position,
        damage: dmg,
        heavy: true,
      });
    } else if (npc.data.kind === 'civilian') {
      npc.data.aiState = 'flee';
      npc.data.stateTimer = 8;
    }
  }

  // ==================== TRAFFIC, NPCS & POLICE ====================

  private updateTrafficAndSignals(dt: number): void {
    const lights = evaluateTrafficLights(this.elapsed);
    this.world.updateTrafficLights(lights);

    for (const inst of this.vehicles) {
      const v = inst.data;
      if (v.driver === 'traffic') {
        const edge = this.graph.edges[v.roadEdgeId];
        if (!edge) continue;
        const toNode = this.graph.nodes[edge.to];
        const phase = edge.axis === 'ns' ? lights.nsPhase : lights.ewPhase;

        // Stop neatly before red/yellow lights at signalized intersections
        const nearLight = toNode.hasTrafficLight && v.edgeT > 0.72 && v.edgeT < 0.88 && phase !== 'green';
        let blocked = nearLight;

        // Yield to player or car ahead
        if (!blocked) {
          const fwdX = Math.sin(v.yaw);
          const fwdZ = Math.cos(v.yaw);
          const playerPos = this.characters[this.activeCharId].position;
          const pdx = playerPos.x - v.position.x;
          const pdz = playerPos.z - v.position.z;
          const pDist = Math.hypot(pdx, pdz);
          if (pDist < 10 && (pdx * fwdX + pdz * fwdZ) / Math.max(0.1, pDist) > 0.72) {
            blocked = true;
          }
          if (!blocked) {
            for (const other of this.vehicles) {
              if (other === inst) continue;
              const odx = other.data.position.x - v.position.x;
              const odz = other.data.position.z - v.position.z;
              const oDist = Math.hypot(odx, odz);
              if (oDist < 9.5 && (odx * fwdX + odz * fwdZ) / Math.max(0.1, oDist) > 0.75) {
                blocked = true;
                break;
              }
            }
          }
        }

        const targetSpeed = blocked ? 0 : 12.5;
        v.speed += (targetSpeed - v.speed) * Math.min(1, dt * 5);
        v.edgeT += (v.speed * dt) / Math.max(1, edge.length);

        if (v.edgeT >= 1.0) {
          const nextEdges = this.graph.getOutgoingEdges(edge.to).filter((e) => e.to !== edge.from);
          const chosen =
            nextEdges.length > 0
              ? nextEdges[Math.floor(Math.random() * nextEdges.length)]
              : this.graph.getOutgoingEdges(edge.to)[0];
          if (chosen) {
            v.roadEdgeId = chosen.id;
            v.edgeT = 0.02;
          }
        }

        const nextEdge = this.graph.edges[v.roadEdgeId];
        if (nextEdge) {
          const pt = getEdgePoint(this.graph, nextEdge, clamp(v.edgeT, 0, 1));
          const targetYaw = Math.atan2(nextEdge.dx, nextEdge.dz);
          v.yaw = wrapAngle(v.yaw + wrapAngle(targetYaw - v.yaw) * Math.min(1, dt * 8));
          v.vx = (pt.x - v.position.x) / Math.max(dt, 0.001);
          v.vz = (pt.z - v.position.z) / Math.max(dt, 0.001);
          v.position.x = pt.x;
          v.position.y = pt.y;
          v.position.z = pt.z;
        }
      } else if (v.driver === 'police') {
        this.stepPoliceVehicle(v, dt);
      } else if (v.driver === 'none') {
        v.vx *= Math.exp(-4 * dt);
        v.vz *= Math.exp(-4 * dt);
        v.speed = Math.hypot(v.vx, v.vz);
        if (v.speed > 0.1) {
          const col = resolveCircleAABBs(
            v.position.x + v.vx * dt,
            v.position.z + v.vz * dt,
            VEHICLE_SPECS[v.type].radius,
            this.world.aabbs,
            this.getIgnoredAabbTags(),
          );
          v.position.x = col.x;
          v.position.z = col.z;
          v.position.y = groundHeightAt(col.x, col.z);
        }
      }

      if (v.driver !== 'player') {
        this.syncVehicleMesh(inst, dt);
      }
    }
  }

  private stepPoliceVehicle(v: VehicleData, dt: number): void {
    const target = this.wanted.stars > 0 ? this.wanted.lastSeenPos : WORLD_LANDMARKS.policeStation;
    const dx = target.x - v.position.x;
    const dz = target.z - v.position.z;
    const dist = Math.hypot(dx, dz);

    if (this.wanted.stars === 0 && dist < 24) {
      v.driver = 'none';
      v.vx = 0;
      v.vz = 0;
      v.speed = 0;
      return;
    }

    // Steer toward last-seen position (or circle slowly when searching)
    const desiredYaw = Math.atan2(dx, dz);
    const angleDiff = wrapAngle(desiredYaw - v.yaw);
    const steer = clamp(angleDiff * 1.4, -1, 1);
    const throttle = dist > 11 ? 0.85 : dist > 6 ? 0.25 : 0;

    stepArcadeVehicle(v, throttle, steer, false, dt, this.world.aabbs, this.getIgnoredAabbTags());
  }

  private syncVehicleMesh(inst: VehicleInstance, dt: number): void {
    const { data: v, rig } = inst;
    rig.group.position.set(v.position.x, v.position.y, v.position.z);
    rig.group.rotation.y = v.yaw;

    // Spin wheels proportionally to speed & turn front wheels
    const wheelSpin = v.speed * dt * 2.5;
    for (const w of rig.wheels) {
      w.rotation.x += wheelSpin;
    }
    for (const p of rig.frontWheelPivots) {
      p.rotation.y = v.steerAngle;
    }

    // Police flashing roof lightbar
    if (rig.lightbarRed && rig.lightbarBlue) {
      const chasing = this.wanted.stars > 0 && (v.driver === 'police' || v.driver === 'player');
      const pulse = Math.sin(this.elapsed * 14) > 0;
      (rig.lightbarRed.material as THREE.MeshStandardMaterial).emissiveIntensity = chasing
        ? pulse
          ? 2.8
          : 0.2
        : 0.3;
      (rig.lightbarBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = chasing
        ? pulse
          ? 0.2
          : 2.8
        : 0.3;
    }
  }

  private updateNpcsAndHostiles(dt: number): void {
    const player = this.characters[this.activeCharId];
    const pPos = player.position;
    let activeAttackers = 0;

    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const inst = this.npcs[i];
      const n = inst.data;

      // Hit flash feedback
      if (n.hitFlashTimer > 0) {
        n.hitFlashTimer -= dt;
        const mat = inst.rig.torsoMesh.material as THREE.MeshStandardMaterial;
        mat.emissive.setHex(n.hitFlashTimer > 0 ? 0xffffff : 0x000000);
        mat.emissiveIntensity = n.hitFlashTimer > 0 ? 0.9 : 0;
      }

      if (n.aiState === 'down') {
        inst.rig.body.rotation.x = THREE.MathUtils.damp(inst.rig.body.rotation.x, Math.PI * 0.48, 8, dt);
        n.koTimer -= dt;
        if (n.koTimer <= 0) {
          if (n.missionTag) {
            this.scene.remove(inst.rig.group);
            this.npcs.splice(i, 1);
            continue;
          }
          // Recycle civilian back to home sidewalk far from player
          n.hp = n.maxHp;
          n.aiState = n.kind === 'civilian' ? 'walk' : 'patrol';
          n.position = { ...n.homePos };
          inst.rig.body.rotation.x = 0;
        }
        inst.rig.group.position.set(n.position.x, n.position.y, n.position.z);
        continue;
      }

      inst.rig.body.rotation.x = 0;
      const distToPlayer = dist2D(n.position.x, n.position.z, pPos.x, pPos.z);

      if (n.kind === 'civilian') {
        if (n.aiState === 'flee') {
          n.stateTimer -= dt;
          const awayX = n.position.x - pPos.x;
          const awayZ = n.position.z - pPos.z;
          const len = Math.hypot(awayX, awayZ) || 1;
          const speed = 5.4;
          n.vx = (awayX / len) * speed;
          n.vz = (awayZ / len) * speed;
          n.yaw = Math.atan2(n.vx, n.vz);
          if (n.stateTimer <= 0 || distToPlayer > 65) {
            n.aiState = 'walk';
          }
        } else {
          // Calm sidewalk walk with gentle personal space away from active character
          n.stateTimer -= dt;
          if (n.stateTimer <= 0) {
            n.stateTimer = 4 + Math.random() * 5;
            n.yaw += (Math.random() - 0.5) * 1.4;
          }
          const speed = 1.9;
          n.vx = Math.sin(n.yaw) * speed;
          n.vz = Math.cos(n.yaw) * speed;
          if (distToPlayer < 2.2) {
            const awayX = (n.position.x - pPos.x) / Math.max(0.2, distToPlayer);
            const awayZ = (n.position.z - pPos.z) / Math.max(0.2, distToPlayer);
            n.vx = awayX * 2.4;
            n.vz = awayZ * 2.4;
            n.yaw = Math.atan2(n.vx, n.vz);
          }
        }
      } else {
        // Hostile / Police / Guard AI with distinct archetypes & attack telegraphs
        const isPolice = n.kind === 'officer' || n.kind === 'swat';
        const isHostile =
          (isPolice && this.wanted.stars > 0 && !this.wanted.hackJamActive) ||
          n.kind === 'dock_guard' ||
          (n.kind === 'bank_guard' &&
            this.activeMission?.jobId === 'big_score' &&
            this.activeMission.stepIndex >= 1);

        if (isHostile && distToPlayer < 65) {
          const target = isPolice && !this.wanted.isSpotted ? this.wanted.lastSeenPos : pPos;
          const dx = target.x - n.position.x;
          const dz = target.z - n.position.z;
          const dist = Math.hypot(dx, dz) || 1;
          n.yaw = Math.atan2(dx, dz);

          // 3 distinct policies:
          // - Officer: Ranged Kiter/Strafe at 14-24m
          // - SWAT: Heavy Front Advance at 10-18m
          // - Dock/Bank Guard: Tactical Cover hold & burst fire
          const preferredDist = n.kind === 'swat' ? 12 : n.kind === 'officer' ? 18 : 15;
          if (dist > preferredDist + 3) {
            const spd = n.kind === 'swat' ? 4.2 : 5.0;
            n.vx = (dx / dist) * spd;
            n.vz = (dz / dist) * spd;
          } else if (dist < preferredDist - 4) {
            n.vx = (-dx / dist) * 2.5;
            n.vz = (-dz / dist) * 2.5;
          } else {
            // Lateral strafe
            n.vx = (-dz / dist) * 2.2 * n.walkDir;
            n.vz = (dx / dist) * 2.2 * n.walkDir;
          }

          // Attack token pool (max 3 simultaneous shooters) + 0.45s visible telegraph
          if (n.telegraphTimer > 0) {
            n.telegraphTimer -= dt;
            if (inst.rig.telegraphRing) inst.rig.telegraphRing.visible = true;
            if (n.telegraphTimer <= 0) {
              if (inst.rig.telegraphRing) inst.rig.telegraphRing.visible = false;
              this.fireHostileShot(n);
              n.attackCooldown = n.kind === 'swat' ? 1.15 : 1.65;
            }
          } else {
            n.attackCooldown -= dt;
            if (n.attackCooldown <= 0 && distToPlayer < 36 && activeAttackers < 3) {
              activeAttackers++;
              n.telegraphTimer = 0.42;
            }
          }
        } else {
          if (inst.rig.telegraphRing) inst.rig.telegraphRing.visible = false;
          n.vx *= 0.85;
          n.vz *= 0.85;
        }
      }

      const col = resolveCircleAABBs(
        n.position.x + n.vx * dt,
        n.position.z + n.vz * dt,
        0.5,
        this.world.aabbs,
        this.getIgnoredAabbTags(),
      );
      if (col.hit && n.kind === 'civilian') {
        n.yaw = wrapAngle(n.yaw + Math.PI * 0.75);
      }
      n.position.x = col.x;
      n.position.z = col.z;
      n.position.y = groundHeightAt(col.x, col.z);

      // Animate walk gait proportionally to speed
      const spd = Math.hypot(n.vx, n.vz);
      const swing = spd > 0.3 ? Math.sin(this.elapsed * 8 + i) * 0.55 : 0;
      inst.rig.leftLeg.rotation.x = swing;
      inst.rig.rightLeg.rotation.x = -swing;
      inst.rig.leftArm.rotation.x = -swing * 0.7;
      inst.rig.rightArm.rotation.x = n.kind === 'civilian' ? swing * 0.7 : -0.9;

      inst.rig.group.position.set(n.position.x, n.position.y, n.position.z);
      inst.rig.group.rotation.y = n.yaw;
    }
  }

  private fireHostileShot(shooter: NpcData): void {
    const player = this.characters[this.activeCharId];
    const dist = dist2D(shooter.position.x, shooter.position.z, player.position.x, player.position.z);
    this.bus.emit('audio:sfx', { sfx: shooter.kind === 'swat' ? 'smg' : 'pistol' });
    this.spawnBurst(shooter.position.x, shooter.position.y + 1.35, shooter.position.z, 4, 0xfbbf24);

    // Fair accuracy falloff with distance and movement speed
    const playerMovingFast = player.inVehicleId !== null;
    const hitChance = playerMovingFast ? 0.25 : clamp(0.72 - dist * 0.012, 0.2, 0.75);
    if (Math.random() <= hitChance) {
      const dmg = shooter.kind === 'swat' ? 14 : 9;
      this.applyPlayerDamage(dmg);
    }
  }

  private applyPlayerDamage(rawDmg: number): void {
    const char = this.characters[this.activeCharId];
    const { actualDamage, died } = applyDamageToCharacter(char, rawDmg);
    if (actualDamage <= 0) return;

    this.damageFlash = 0.75;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.28);
    this.bus.emit('audio:sfx', { sfx: 'impact' });

    if (died) {
      // Check if an active mission should fail on character down
      if (this.activeMission && this.activeMission.phase === 'active') {
        if (this.activeMission.jobId === 'port_run' || this.activeMission.jobId === 'big_score') {
          this.failActiveMission(`${CHARACTER_CONFIGS[this.activeCharId].name} was knocked out!`);
          return;
        }
      }
      const res = respawnAtNearestClinic(char);
      this.wanted = createInitialWantedState();
      this.clearPoliceRoadblocks();
      this.syncPoliceForces();
      this.respawnBanner = `Treated at ${res.clinicName} (-$${res.lostMoney.toLocaleString()})`;
      this.respawnBannerTimer = 4.5;
      this.bus.emit('player:respawned', { clinicName: res.clinicName, lostMoney: res.lostMoney });
      this.saveToStorage();
    }
    this.emitHud();
  }

  private reportCrime(crime: CrimeType, pos: Vec3, witnessKind: 'police' | 'civilian' | 'alarm'): void {
    this.bus.emit('crime:reported', { type: crime, pos, witnessKind });
  }

  private isPoliceNearby(pos: Vec3, radius: number): boolean {
    for (const v of this.vehicles) {
      if ((v.data.type === 'police_car' || v.data.type === 'armored_van') && dist2D(v.data.position.x, v.data.position.z, pos.x, pos.z) < radius) {
        return true;
      }
    }
    for (const n of this.npcs) {
      if ((n.data.kind === 'officer' || n.data.kind === 'swat') && n.data.aiState !== 'down') {
        if (dist2D(n.data.position.x, n.data.position.z, pos.x, pos.z) < radius) return true;
      }
    }
    return false;
  }

  private alertNearbyPedestrians(pos: Vec3, radius: number, crime: CrimeType): void {
    let reported = false;
    for (const n of this.npcs) {
      if (n.data.kind !== 'civilian' || n.data.aiState === 'down') continue;
      if (dist2D(n.data.position.x, n.data.position.z, pos.x, pos.z) < radius) {
        n.data.aiState = 'flee';
        n.data.stateTimer = 8;
        if (!reported) {
          reported = true;
          this.reportCrime(crime, pos, 'civilian');
        }
      }
    }
  }

  private updateWantedAndPolice(dt: number): void {
    const player = this.characters[this.activeCharId];
    const pPos = player.position;
    const danaHack = this.activeCharId === 'dana' && player.abilityActiveRemaining > 0;

    if (this.wanted.stars > 0) {
      let spotted = false;
      for (const v of this.vehicles) {
        if (v.data.driver === 'police' && dist2D(v.data.position.x, v.data.position.z, pPos.x, pPos.z) < 42) {
          spotted = true;
          break;
        }
      }
      if (!spotted) {
        for (const n of this.npcs) {
          if ((n.data.kind === 'officer' || n.data.kind === 'swat') && n.data.aiState !== 'down') {
            if (dist2D(n.data.position.x, n.data.position.z, pPos.x, pPos.z) < 34) {
              spotted = true;
              break;
            }
          }
        }
      }
      if (!spotted && this.helicopter && this.wanted.stars >= 5) {
        const hd = dist2D(this.helicopter.data.position.x, this.helicopter.data.position.z, pPos.x, pPos.z);
        if (hd < 36) spotted = true;
      }

      const prevStars = this.wanted.stars;
      const { escaped } = stepWantedState(this.wanted, pPos, spotted, danaHack, dt);
      if (escaped) {
        this.bus.emit('wanted:changed', { stars: 0, prevStars });
      }

      // Update 5-star NBPD Helicopter orbiting lastSeenPos
      if (this.helicopter) {
        const h = this.helicopter;
        const target = this.wanted.lastSeenPos;
        const angle = this.elapsed * 0.7;
        const tx = target.x + Math.cos(angle) * 24;
        const tz = target.z + Math.sin(angle) * 24;
        h.data.position.x += (tx - h.data.position.x) * Math.min(1, dt * 1.8);
        h.data.position.z += (tz - h.data.position.z) * Math.min(1, dt * 1.8);
        h.data.position.y = groundHeightAt(h.data.position.x, h.data.position.z) + 26;
        h.data.yaw = Math.atan2(target.x - h.data.position.x, target.z - h.data.position.z);
        h.rig.group.position.set(h.data.position.x, h.data.position.y, h.data.position.z);
        h.rig.group.rotation.y = h.data.yaw;
        if (h.rig.mainRotor) h.rig.mainRotor.rotation.y += dt * 22;
        if (h.rig.tailRotor) h.rig.tailRotor.rotation.x += dt * 30;
      }
    } else if (this.helicopter) {
      this.scene.remove(this.helicopter.rig.group);
      this.helicopter = null;
    }
  }

  private syncPoliceForces(): void {
    const stars = this.wanted.stars;
    if (stars <= 0) {
      // Dismiss excess chasing cruisers back to idle
      for (const v of this.vehicles) {
        if (v.data.driver === 'police') v.data.driver = 'none';
      }
      this.clearPoliceRoadblocks();
      return;
    }

    const cfg = WANTED_CONFIG[stars];
    const pPos = this.characters[this.activeCharId].position;

    // Count existing active police cars & vans
    let policeCount = 0;
    let vanCount = 0;
    for (const v of this.vehicles) {
      if (v.data.type === 'police_car') {
        v.data.driver = 'police';
        policeCount++;
      } else if (v.data.type === 'armored_van') {
        v.data.driver = 'police';
        vanCount++;
      }
    }

    const spawnAroundPlayer = (type: 'police_car' | 'armored_van') => {
      const angle = Math.random() * Math.PI * 2;
      const sx = clamp(pPos.x + Math.cos(angle) * 72, -135, 185);
      const sz = clamp(pPos.z + Math.sin(angle) * 72, -185, 130);
      const node = this.graph.findNearestNode(sx, sz);
      this.spawnVehicle(type, 0x131d36, { x: node.x, y: groundHeightAt(node.x, node.z), z: node.z }, 0, 'police');
    };

    while (policeCount < cfg.policeCars) {
      spawnAroundPlayer('police_car');
      policeCount++;
    }
    while (vanCount < cfg.armoredVans) {
      spawnAroundPlayer('armored_van');
      vanCount++;
    }

    // Spawn tougher SWAT officers at 4-5 stars
    if (cfg.toughOfficers) {
      const swatCount = this.npcs.filter((n) => n.data.kind === 'swat' && n.data.aiState !== 'down').length;
      for (let i = swatCount; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2;
        const sx = clamp(pPos.x + Math.cos(angle) * 32, -135, 185);
        const sz = clamp(pPos.z + Math.sin(angle) * 32, -185, 130);
        this.spawnNpc('swat', { x: sx, y: groundHeightAt(sx, sz), z: sz }, 0x111827);
      }
    }

    // Roadblocks at 3+ stars
    if (cfg.roadblocks > this.roadblocks.length) {
      const candidateNodes = this.graph.nodes
        .filter((n) => {
          const d = dist2D(n.x, n.z, pPos.x, pPos.z);
          return d > 45 && d < 120;
        })
        .slice(0, cfg.roadblocks - this.roadblocks.length);

      for (const node of candidateNodes) {
        this.spawnRoadblock(node.x, node.z);
      }
    }

    // 5-Star Helicopter
    if (cfg.helicopter && !this.helicopter) {
      this.spawnVehicle('helicopter', 0x131d36, { x: pPos.x + 55, y: 28, z: pPos.z + 55 }, 0, 'police');
    }
  }

  private spawnRoadblock(x: number, z: number): void {
    const y = groundHeightAt(x, z);
    const group = new THREE.Group();
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.3,
    });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.3, 0.9), barrierMat);
    bar.position.y = 0.65;
    const glow = new THREE.Mesh(new THREE.BoxGeometry(7.3, 0.25, 0.96), stripeMat);
    glow.position.y = 1.05;
    group.add(bar, glow);
    group.position.set(x, y, z);
    this.scene.add(group);

    const aabbId = `roadblock_${Math.random().toString(36).slice(2, 8)}`;
    this.world.aabbs.push({
      id: aabbId,
      minX: x - 3.6,
      maxX: x + 3.6,
      minY: y,
      maxY: y + 1.5,
      minZ: z - 0.6,
      maxZ: z + 0.6,
      tag: 'roadblock',
    });
    this.roadblocks.push({ mesh: group, aabbId });
  }

  private clearPoliceRoadblocks(): void {
    for (const rb of this.roadblocks) {
      this.scene.remove(rb.mesh);
      const idx = this.world.aabbs.findIndex((a) => a.id === rb.aabbId);
      if (idx !== -1) this.world.aabbs.splice(idx, 1);
    }
    this.roadblocks = [];
  }

  // ==================== MISSIONS & SIDE JOBS ====================

  private setupMissionEntities(m: ActiveMissionState): void {
    if (m.jobId === 'first_ride') {
      this.spawnVehicle('sports', 0xf43f5e, WORLD_LANDMARKS.firstRideCarSpot, Math.PI * 0.5, 'none', {
        isMissionVehicle: true,
        missionTag: 'first_ride_car',
      });
    } else if (m.jobId === 'port_run') {
      this.spawnVehicle('truck', 0xf59e0b, WORLD_LANDMARKS.portCargoTruck, Math.PI, 'none', {
        isMissionVehicle: true,
        missionTag: 'port_cargo',
      });
      const guardSpots: Vec3[] = [
        { x: 76, y: 0, z: 118 },
        { x: 106, y: 0, z: 118 },
        { x: 82, y: 0, z: 138 },
        { x: 102, y: 0, z: 138 },
      ];
      for (const gs of guardSpots) {
        this.spawnNpc('dock_guard', gs, 0x7c2d12, 'port_guard');
      }
    } else if (m.jobId === 'big_score') {
      // Marco's getaway coupe outside Bank Tower
      this.spawnVehicle('sports', 0xf59e0b, { x: 90, y: 0, z: 4 }, Math.PI * 0.5, 'none', {
        isMissionVehicle: true,
        missionTag: 'marco_getaway',
      });
      this.spawnNpc('bank_guard', { x: 82, y: 0, z: -10 }, 0x1e293b, 'bank_guard');
      this.spawnNpc('bank_guard', { x: 98, y: 0, z: -10 }, 0x1e293b, 'bank_guard');
    }
  }

  private cleanupMissionEntities(): void {
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      if (this.vehicles[i].data.isMissionVehicle) {
        const vId = this.vehicles[i].data.id;
        for (const cid of CHARACTER_ORDER) {
          if (this.characters[cid].inVehicleId === vId) {
            this.characters[cid].inVehicleId = null;
          }
        }
        this.scene.remove(this.vehicles[i].rig.group);
        this.vehicles.splice(i, 1);
      }
    }
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      if (this.npcs[i].data.missionTag) {
        this.scene.remove(this.npcs[i].rig.group);
        this.npcs.splice(i, 1);
      }
    }
  }

  private updateActiveMission(dt: number): void {
    const m = this.activeMission;
    if (!m || m.phase !== 'active') return;

    const char = this.characters[this.activeCharId];
    const pPos = char.position;

    // Timer check for side jobs
    if (m.timerRemaining !== null) {
      m.timerRemaining = Math.max(0, m.timerRemaining - dt);
      if (m.timerRemaining <= 0) {
        this.failActiveMission('Time ran out!');
        return;
      }
    }

    if (m.jobId === 'first_ride') {
      const car = this.vehicles.find((v) => v.data.missionTag === 'first_ride_car');
      if (!car || car.data.damageState === 'wrecked') {
        this.failActiveMission('The target Apex GT was destroyed!');
        return;
      }

      if (m.stepIndex === 0) {
        m.targetPos = { ...car.data.position };
        this.world.setMissionBeacon(m.targetPos, 0xf59e0b);
        if (char.inVehicleId === car.data.id) {
          m.stepIndex = 1;
          m.checkpointIndex = 1;
          m.checkpoint = {
            stepIndex: 1,
            playerPos: { ...pPos },
            characterId: this.activeCharId,
            wantedStars: 2,
          };
          this.reportCrime('steal_car_seen', pPos, 'alarm');
          m.objectiveText = 'Lose the 2-star police pursuit by breaking line of sight!';
          m.targetPos = null;
          this.world.setMissionBeacon(null);
          this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
          this.emitHud();
        }
      } else if (m.stepIndex === 1) {
        if (this.wanted.stars === 0) {
          m.stepIndex = 2;
          m.checkpointIndex = 2;
          m.checkpoint = {
            stepIndex: 2,
            playerPos: { ...pPos },
            characterId: this.activeCharId,
            wantedStars: 0,
          };
          m.targetPos = { ...WORLD_LANDMARKS.starterGarageSpot };
          m.objectiveText = 'Deliver the Apex GT to the Hillside Safehouse garage.';
          this.world.setMissionBeacon(m.targetPos, 0x10b981);
          this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
          this.emitHud();
        }
      } else if (m.stepIndex === 2) {
        const d = dist2D(car.data.position.x, car.data.position.z, WORLD_LANDMARKS.starterGarageSpot.x, WORLD_LANDMARKS.starterGarageSpot.z);
        if (d < 12 && char.inVehicleId === car.data.id) {
          this.completeActiveMission();
        }
      }
    } else if (m.jobId === 'port_run') {
      const cargo = this.vehicles.find((v) => v.data.missionTag === 'port_cargo');
      if (!cargo || cargo.data.damageState === 'wrecked') {
        this.failActiveMission('The cargo truck was lost!');
        return;
      }

      if (m.stepIndex === 0) {
        const d = dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.portScoutPoint.x, WORLD_LANDMARKS.portScoutPoint.z);
        if (d < 14) {
          m.stepIndex = 1;
          m.checkpointIndex = 1;
          m.checkpoint = {
            stepIndex: 1,
            playerPos: { ...WORLD_LANDMARKS.portScoutPoint },
            characterId: 'dana',
            wantedStars: 0,
          };
          m.targetPos = { ...WORLD_LANDMARKS.portGateConsole };
          m.objectiveText = 'Switch to Dana Cruz (Phone [Tab] or press [E] at console) to hack the Port Gate.';
          this.world.setMissionBeacon(m.targetPos, 0x22d3ee);
          this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
          this.emitHud();
        }
      } else if (m.stepIndex === 1) {
        if (this.portGateUnlocked) {
          m.stepIndex = 2;
          m.checkpointIndex = 2;
          m.checkpoint = {
            stepIndex: 2,
            playerPos: { x: 60, y: 0, z: 98 },
            characterId: 'rico',
            wantedStars: 0,
            gateOpened: true,
          };
          m.targetPos = { ...cargo.data.position };
          m.objectiveText = 'Switch to Rico Santos for cover and neutralize the dock guards (or drive cargo out).';
          this.world.setMissionBeacon(m.targetPos, 0xef4444);
          this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
          this.emitHud();
        }
      } else if (m.stepIndex === 2) {
        const guardsLeft = this.npcs.filter((n) => n.data.missionTag === 'port_guard' && n.data.aiState !== 'down').length;
        m.extraCounter = `Dock Guards: ${guardsLeft} remaining`;
        if (guardsLeft === 0 || char.inVehicleId === cargo.data.id) {
          m.stepIndex = 3;
          m.checkpointIndex = 3;
          m.extraCounter = undefined;
          m.targetPos = { ...WORLD_LANDMARKS.starterGarageSpot };
          m.objectiveText = 'Drive the Harbor Hauler cargo truck to the Hillside Safehouse!';
          this.world.setMissionBeacon(m.targetPos, 0x10b981);
          this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
          this.emitHud();
        }
      } else if (m.stepIndex === 3) {
        const d = dist2D(cargo.data.position.x, cargo.data.position.z, WORLD_LANDMARKS.starterGarageSpot.x, WORLD_LANDMARKS.starterGarageSpot.z);
        if (d < 14 && char.inVehicleId === cargo.data.id) {
          this.completeActiveMission();
        }
      }
    } else if (m.jobId === 'big_score') {
      const getaway = this.vehicles.find((v) => v.data.missionTag === 'marco_getaway');
      if (m.stepIndex === 0) {
        const hasGear = this.unlocks.pistol || this.unlocks.smg || char.armor > 0;
        const d = dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.bankEntrance.x, WORLD_LANDMARKS.bankEntrance.z);
        if (d < 12) {
          if (!hasGear) {
            m.objectiveText = 'Buy a Pistol, SMG, or Armor at the Shop (Phone [Tab] -> Shop) first!';
          } else {
            m.stepIndex = 1;
            m.checkpointIndex = 1;
            m.checkpoint = {
              stepIndex: 1,
              playerPos: { ...WORLD_LANDMARKS.bankEntrance },
              characterId: this.activeCharId,
              wantedStars: 0,
            };
            m.objectiveText =
              m.approach === 'quiet'
                ? 'Quiet Approach: Press [E] at the Bank Tower doors to crack the vault silently.'
                : 'Loud Approach: Press [E] at the Bank Tower doors to blow the vault (5★ Heat!).';
            this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
            this.emitHud();
          }
        }
      } else if (m.stepIndex === 2) {
        if (getaway) {
          const dSafe = dist2D(
            getaway.data.position.x,
            getaway.data.position.z,
            WORLD_LANDMARKS.starterGarageSpot.x,
            WORLD_LANDMARKS.starterGarageSpot.z,
          );
          if (char.inVehicleId === getaway.data.id && dSafe < 16 && this.wanted.stars === 0) {
            this.completeActiveMission();
          } else if (char.inVehicleId === getaway.data.id && this.wanted.stars > 0) {
            m.objectiveText = 'Escape the police in Marco’s getaway coupe, then reach Hillside Safehouse!';
            m.targetPos = { ...WORLD_LANDMARKS.starterGarageSpot };
            this.world.setMissionBeacon(m.targetPos, 0xf59e0b);
          } else if (char.inVehicleId === getaway.data.id && this.wanted.stars === 0) {
            m.objectiveText = 'Heat cleared! Drive Marco’s coupe to the Hillside Safehouse to finish The Big Score.';
            m.targetPos = { ...WORLD_LANDMARKS.starterGarageSpot };
            this.world.setMissionBeacon(m.targetPos, 0x10b981);
          }
        }
      }
    } else if (m.jobId === 'beach_delivery') {
      const idx = m.deliveryIndex ?? 0;
      const stop = DELIVERY_STOPS[idx];
      if (stop && dist2D(pPos.x, pPos.z, stop.pos.x, stop.pos.z) < 10) {
        this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
        if (idx + 1 >= DELIVERY_STOPS.length) {
          this.deliveriesCompleted++;
          this.completeActiveMission();
        } else {
          m.deliveryIndex = idx + 1;
          const next = DELIVERY_STOPS[idx + 1];
          m.targetPos = { ...next.pos };
          m.objectiveText = `Deliver package ${idx + 2}/${DELIVERY_STOPS.length}: ${next.label}`;
          this.world.setMissionBeacon(m.targetPos, 0xf59e0b);
          this.emitHud();
        }
      }
    } else if (m.jobId === 'coastal_race') {
      const idx = m.raceCheckpointIndex ?? 0;
      const cp = RACE_CHECKPOINTS[idx];
      if (cp && dist2D(pPos.x, pPos.z, cp.x, cp.z) < 12) {
        this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
        if (idx + 1 >= RACE_CHECKPOINTS.length) {
          const runTime = Number((this.elapsed - this.raceStartElapsed).toFixed(1));
          if (this.bestRaceTime === null || runTime < this.bestRaceTime) {
            this.bestRaceTime = runTime;
          }
          this.completeActiveMission();
        } else {
          m.raceCheckpointIndex = idx + 1;
          m.targetPos = { ...RACE_CHECKPOINTS[idx + 1] };
          m.objectiveText = `Hit Checkpoint ${idx + 2}/${RACE_CHECKPOINTS.length}`;
          this.world.setMissionBeacon(m.targetPos, 0x22d3ee);
          this.emitHud();
        }
      }
    }
  }

  private completeActiveMission(): void {
    const m = this.activeMission;
    if (!m) return;
    const reward = computeMissionReward(m.jobId, m.approach);
    this.characters[this.activeCharId].money += reward;
    if (!this.completedMissions.includes(m.jobId)) {
      this.completedMissions.push(m.jobId);
    }
    m.phase = 'completed';
    m.rewardAmount = reward;
    this.world.setMissionBeacon(null);
    this.bus.emit('mission:completed', { jobId: m.jobId, reward });
    this.bus.emit('audio:sfx', { sfx: 'mission_win' });
    this.saveToStorage();
    this.emitHud();
  }

  private failActiveMission(reason: string): void {
    const m = this.activeMission;
    if (!m) return;
    m.phase = 'failed';
    m.failReason = reason;
    this.world.setMissionBeacon(null);
    this.bus.emit('mission:failed', { jobId: m.jobId, reason });
    this.bus.emit('audio:sfx', { sfx: 'mission_fail' });
    this.emitHud();
  }

  private handleContextInteract(): void {
    const char = this.characters[this.activeCharId];
    const pPos = char.position;

    // 1. Port Run Gate Hack Console (Dana)
    if (
      this.activeMission?.jobId === 'port_run' &&
      this.activeMission.phase === 'active' &&
      this.activeMission.stepIndex === 1 &&
      dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.portGateConsole.x, WORLD_LANDMARKS.portGateConsole.z) < 8
    ) {
      if (this.activeCharId !== 'dana') {
        // Bring Dana to console smoothly for zero soft-lock
        this.characters.dana.position = { ...pPos };
        this.switchCharacter('dana');
      }
      this.portGateUnlocked = true;
      this.activeMission.gateOpened = true;
      this.bus.emit('audio:sfx', { sfx: 'ability' });
      this.showNotification('Dana hacked the Port Security Gate! Opening...');
      return;
    }

    // 2. The Big Score Bank Vault Crack
    if (
      this.activeMission?.jobId === 'big_score' &&
      this.activeMission.phase === 'active' &&
      this.activeMission.stepIndex === 1 &&
      dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.bankEntrance.x, WORLD_LANDMARKS.bankEntrance.z) < 12
    ) {
      this.activeMission.stepIndex = 2;
      this.activeMission.checkpointIndex = 2;
      this.activeMission.checkpoint = {
        stepIndex: 2,
        playerPos: { x: 90, y: 0, z: 0 },
        characterId: 'marco',
        wantedStars: this.activeMission.approach === 'loud' ? 5 : 2,
      };
      if (this.activeMission.approach === 'loud') {
        this.reportCrime('bank_heist_loud', WORLD_LANDMARKS.bankEntrance, 'alarm');
        this.showNotification('VAULT BREACHED! 5★ Lockdown — Get in Marco’s getaway coupe!');
      } else {
        this.reportCrime('steal_car_seen', WORLD_LANDMARKS.bankEntrance, 'alarm');
        this.showNotification('VAULT CRACKED QUIETLY! Escape in Marco’s getaway coupe!');
      }
      this.activeMission.objectiveText = 'Get into Marco’s gold getaway coupe outside the Bank and escape to Hillside!';
      this.activeMission.targetPos = { x: 90, y: 0, z: 4 };
      this.world.setMissionBeacon(this.activeMission.targetPos, 0xf59e0b);
      this.bus.emit('audio:sfx', { sfx: 'checkpoint' });
      this.emitHud();
      return;
    }

    // 3. Safehouse Heal & Save
    const nearStarter = dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.starterSafehouse.x, WORLD_LANDMARKS.starterSafehouse.z) < 16;
    const nearExtra =
      this.unlocks.extraSafehouse &&
      dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.extraSafehouse.x, WORLD_LANDMARKS.extraSafehouse.z) < 16;
    if (nearStarter || nearExtra) {
      char.health = 100;
      this.saveToStorage();
      this.bus.emit('audio:sfx', { sfx: 'cash' });
      this.showNotification('Rested at Safehouse — Health 100% & Saved.');
      this.emitHud();
      return;
    }

    // 4. Downtown Gear Shop trigger (notifies React shell via custom event)
    if (dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.downtownShop.x, WORLD_LANDMARKS.downtownShop.z) < 10) {
      window.dispatchEvent(new CustomEvent('neonbay:open-shop'));
    }
  }

  private updateContextPrompt(): void {
    const char = this.characters[this.activeCharId];
    const pPos = char.position;
    let prompt: string | null = null;

    if (
      this.activeMission?.jobId === 'port_run' &&
      this.activeMission.phase === 'active' &&
      this.activeMission.stepIndex === 1 &&
      dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.portGateConsole.x, WORLD_LANDMARKS.portGateConsole.z) < 8
    ) {
      prompt = '[E] Hack Port Security Gate (Dana Cruz)';
    } else if (
      this.activeMission?.jobId === 'big_score' &&
      this.activeMission.phase === 'active' &&
      this.activeMission.stepIndex === 1 &&
      dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.bankEntrance.x, WORLD_LANDMARKS.bankEntrance.z) < 12
    ) {
      prompt =
        this.activeMission.approach === 'quiet'
          ? '[E] Crack Bank Vault Quietly'
          : '[E] Breach Bank Vault (Loud — 5★ Heat)';
    } else if (!char.inVehicleId) {
      // Check nearby vehicle
      for (const v of this.vehicles) {
        if (v.data.damageState === 'wrecked') continue;
        if (dist2D(pPos.x, pPos.z, v.data.position.x, v.data.position.z) < 5.2) {
          prompt = `[F] Enter ${VEHICLE_SPECS[v.data.type].name}`;
          break;
        }
      }
      if (!prompt && dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.downtownShop.x, WORLD_LANDMARKS.downtownShop.z) < 9.5) {
        prompt = '[E] Open Neon Bay Gear Shop';
      } else if (
        !prompt &&
        (dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.starterSafehouse.x, WORLD_LANDMARKS.starterSafehouse.z) < 15 ||
          (this.unlocks.extraSafehouse &&
            dist2D(pPos.x, pPos.z, WORLD_LANDMARKS.extraSafehouse.x, WORLD_LANDMARKS.extraSafehouse.z) < 15))
      ) {
        prompt = '[E] Rest & Save at Safehouse';
      }
    }
    this.interactPrompt = prompt;
  }

  // ==================== CAMERA, PARTICLES & MINIMAP ====================

  private updateCamera(dt: number): void {
    const char = this.characters[this.activeCharId];

    // Aerial GTA-style Sky-Cam Swoop during character switching
    if (this.switchAnim.active) {
      this.switchAnim.t += Math.max(dt, 0.04) * 1.35;
      const t = clamp(this.switchAnim.t, 0, 1);
      const ease = t * t * (3 - 2 * t);
      const arcHeight = Math.sin(ease * Math.PI) * 90;
      const cx = THREE.MathUtils.lerp(this.switchAnim.fromPos.x, this.switchAnim.toPos.x, ease);
      const cz = THREE.MathUtils.lerp(this.switchAnim.fromPos.z, this.switchAnim.toPos.z, ease);
      const cy = THREE.MathUtils.lerp(this.switchAnim.fromPos.y, this.switchAnim.toPos.y, ease) + 12 + arcHeight;
      this.camera.position.set(cx, cy, cz + 10);
      this.camera.lookAt(cx, cy - 24, cz);
      if (this.switchAnim.t >= 1) {
        this.switchAnim.active = false;
        this.camPos.set(
          char.position.x + Math.sin(this.camYaw) * 5.6,
          char.position.y + 3.8,
          char.position.z + Math.cos(this.camYaw) * 5.6,
        );
        this.camLook.set(char.position.x, char.position.y + 1.75, char.position.z);
        this.emitHud();
      }
      return;
    }

    const inCar = char.inVehicleId !== null;
    const car = inCar ? this.vehicles.find((v) => v.data.id === char.inVehicleId) : null;
    const speed = car ? car.data.speed : 0;

    // Dynamic FOV widening while speeding
    const targetFov = inCar ? 60 + clamp(speed * 0.42, 0, 16) : 58;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }

    const dist = inCar ? 9.8 + clamp(speed * 0.08, 0, 2.8) : 5.6;
    const height = inCar ? 4.0 : 2.5;
    const targetX = char.position.x + Math.sin(this.camYaw) * dist * Math.cos(this.camPitch);
    const targetY = char.position.y + height + Math.sin(this.camPitch) * dist;
    const targetZ = char.position.z + Math.cos(this.camYaw) * dist * Math.cos(this.camPitch);

    // Camera wall pull-in so camera never clips inside buildings
    const pulled = resolveCircleAABBs(targetX, targetZ, 0.8, this.world.aabbs, this.getIgnoredAabbTags());
    const minGround = groundHeightAt(pulled.x, pulled.z) + 1.2;

    const dampK = 1 - Math.exp(-10 * dt);
    this.camPos.x += (pulled.x - this.camPos.x) * dampK;
    this.camPos.y += (Math.max(targetY, minGround) - this.camPos.y) * dampK;
    this.camPos.z += (pulled.z - this.camPos.z) * dampK;

    const shake = this.cameraTrauma * this.cameraTrauma * 0.55;
    this.camera.position.set(
      this.camPos.x + (Math.random() - 0.5) * shake,
      this.camPos.y + (Math.random() - 0.5) * shake,
      this.camPos.z + (Math.random() - 0.5) * shake,
    );

    const lookAhead = inCar ? 3.0 : 1.5;
    _v1.set(
      char.position.x - Math.sin(this.camYaw) * lookAhead,
      char.position.y + (inCar ? 1.6 : 1.75),
      char.position.z - Math.cos(this.camYaw) * lookAhead,
    );
    this.camLook.lerp(_v1, 1 - Math.exp(-14 * dt));
    this.camera.lookAt(this.camLook);
  }

  private syncCharacterMeshes(): void {
    for (const id of CHARACTER_ORDER) {
      const c = this.characters[id];
      const rig = this.characterRigs[id];
      rig.group.visible = c.inVehicleId === null;
      if (!rig.group.visible) continue;

      rig.group.position.set(c.position.x, c.position.y, c.position.z);
      rig.group.rotation.y = c.yaw;
      rig.weaponMesh.visible = c.activeWeapon !== 'unarmed';

      if (id === this.activeCharId) {
        const swing = this.playerGrounded ? Math.sin(this.walkCycleDist * 2.4) * 0.55 : 0.35;
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.leftArm.rotation.x = -swing * 0.7;
        rig.rightArm.rotation.x = c.activeWeapon !== 'unarmed' ? -1.15 : swing * 0.7;
      }
    }
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    color: number,
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = life;
    p.maxLife = life;
    p.size = size;
    p.color = color;
  }

  private spawnBurst(x: number, y: number, z: number, count: number, color: number): void {
    for (let i = 0; i < count; i++) {
      this.spawnParticle(
        x,
        y,
        z,
        (Math.random() - 0.5) * 8,
        1.5 + Math.random() * 4.5,
        (Math.random() - 0.5) * 8,
        0.3 + Math.random() * 0.35,
        0.22 + Math.random() * 0.25,
        color,
      );
    }
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _scale.set(0.0001, 0.0001, 0.0001);
        _v2.set(0, -100, 0);
        _mat4.compose(_v2, _quat, _scale);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 7 * dt;
      const s = p.size * (p.life / p.maxLife);
      _v2.set(p.x, p.y, p.z);
      _scale.set(s, s, s);
      _mat4.compose(_v2, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _col.setHex(p.color));
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateAudio(dt: number, timeScale: number): void {
    const char = this.characters[this.activeCharId];
    const veh = char.inVehicleId ? this.vehicles.find((v) => v.data.id === char.inVehicleId) : null;
    let nearestPolice = 999;
    if (this.wanted.stars > 0) {
      for (const v of this.vehicles) {
        if (v.data.driver === 'police') {
          const d = dist2D(char.position.x, char.position.z, v.data.position.x, v.data.position.z);
          if (d < nearestPolice) nearestPolice = d;
        }
      }
    }
    this.audio.updateContinuous(
      dt,
      Boolean(veh),
      veh ? veh.data.type : null,
      veh ? veh.data.speed : 0,
      Boolean(veh?.data.isHandbraking),
      this.wanted.stars,
      nearestPolice,
      timeScale,
    );
  }

  private drawMinimap(): void {
    const canvas = this.minimapCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 0.58; // world meters -> pixels
    const p = this.characters[this.activeCharId].position;

    ctx.clearRect(0, 0, w, h);
    // Deep twilight bay background
    ctx.fillStyle = '#0e172a';
    ctx.fillRect(0, 0, w, h);

    const toX = (wx: number) => cx + (wx - p.x) * scale;
    const toY = (wz: number) => cy + (wz - p.z) * scale;

    // Landmass polygon
    ctx.fillStyle = '#1e2538';
    ctx.fillRect(toX(-146), toY(-215), 348 * scale, 385 * scale);
    // Beach strip warm tint
    ctx.fillStyle = '#3d332a';
    ctx.fillRect(toX(-146), toY(-125), 36 * scale, 260 * scale);
    // Hillside tint
    ctx.fillStyle = '#1c2f27';
    ctx.fillRect(toX(-146), toY(-215), 348 * scale, 90 * scale);

    // Draw Road Graph edges
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const edge of this.graph.edges) {
      const a = this.graph.nodes[edge.from];
      const b = this.graph.nodes[edge.to];
      ctx.moveTo(toX(a.x), toY(a.z));
      ctx.lineTo(toX(b.x), toY(b.z));
    }
    ctx.stroke();

    // Markers
    const markers: MinimapMarker[] = [
      { x: WORLD_LANDMARKS.downtownShop.x, z: WORLD_LANDMARKS.downtownShop.z, kind: 'shop', color: '#f59e0b' },
      { x: WORLD_LANDMARKS.starterSafehouse.x, z: WORLD_LANDMARKS.starterSafehouse.z, kind: 'safehouse', color: '#10b981' },
      ...CLINICS.map((c) => ({ x: c.pos.x, z: c.pos.z, kind: 'clinic' as const, color: '#34d399' })),
    ];
    if (this.unlocks.extraSafehouse) {
      markers.push({
        x: WORLD_LANDMARKS.extraSafehouse.x,
        z: WORLD_LANDMARKS.extraSafehouse.z,
        kind: 'safehouse',
        color: '#22d3ee',
      });
    }
    if (this.activeMission?.targetPos && this.activeMission.phase === 'active') {
      markers.push({
        x: this.activeMission.targetPos.x,
        z: this.activeMission.targetPos.z,
        kind: 'mission',
        color: this.activeMission.jobId === 'coastal_race' ? '#22d3ee' : '#fbbf24',
      });
    }

    // Police blips & last-seen search ring
    if (this.wanted.stars > 0) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(toX(this.wanted.lastSeenPos.x), toY(this.wanted.lastSeenPos.z), 28 * scale, 0, Math.PI * 2);
      ctx.stroke();

      for (const v of this.vehicles) {
        if (v.data.driver === 'police') {
          ctx.fillStyle = Math.sin(this.elapsed * 12) > 0 ? '#ef4444' : '#38bdf8';
          ctx.beginPath();
          ctx.arc(toX(v.data.position.x), toY(v.data.position.z), 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (this.helicopter) {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(toX(this.helicopter.data.position.x), toY(this.helicopter.data.position.z), 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const m of markers) {
      const mx = clamp(toX(m.x), 8, w - 8);
      const my = clamp(toY(m.z), 8, h - 8);
      ctx.fillStyle = m.color || '#f59e0b';
      ctx.beginPath();
      ctx.arc(mx, my, m.kind === 'mission' ? 4.8 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      if (m.kind === 'mission') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Player Heading Arrow at center
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-this.characters[this.activeCharId].yaw + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private showNotification(msg: string): void {
    this.notification = msg;
    this.notificationTimer = 3.8;
  }

  private emitHud(): void {
    const c = this.characters[this.activeCharId];
    const cfg = CHARACTER_CONFIGS[this.activeCharId];
    const wCfg = WEAPON_CONFIGS[c.activeWeapon];
    const veh = c.inVehicleId ? this.vehicles.find((v) => v.data.id === c.inVehicleId) : null;
    const district = getDistrictAt(c.position.x, c.position.z);

    const snapshot: HudSnapshot = {
      screen: this.screen,
      activeCharacterId: this.activeCharId,
      characterName: cfg.name,
      characterRole: cfg.background,
      characterAccent: cfg.accentColor,
      districtName: DISTRICT_LABELS[district],
      money: Math.round(c.money),
      health: Math.round(c.health),
      armor: Math.round(c.armor),
      abilityName: cfg.abilityName,
      abilityActiveRemaining: Number(c.abilityActiveRemaining.toFixed(1)),
      abilityCooldownRemaining: Number(c.abilityCooldownRemaining.toFixed(1)),
      abilityDuration: cfg.abilityDuration,
      abilityCooldown: cfg.abilityCooldown,
      weapon: c.activeWeapon,
      weaponName: wCfg.name,
      ammoInMag: c.activeWeapon === 'unarmed' ? 0 : c.ammoInMag[c.activeWeapon],
      reserveAmmo: c.activeWeapon === 'unarmed' ? 0 : c.reserveAmmo[c.activeWeapon],
      isReloading: this.reloadTimer > 0,
      wantedStars: this.wanted.stars,
      wantedSpotted: this.wanted.isSpotted,
      wantedEscapeProgress:
        this.wanted.escapeDuration > 0
          ? clamp(this.wanted.unseenTimer / this.wanted.escapeDuration, 0, 1)
          : 0,
      wantedUnseenRemaining: Math.max(0, Math.ceil(this.wanted.escapeDuration - this.wanted.unseenTimer)),
      inVehicle: Boolean(veh),
      vehicleName: veh ? VEHICLE_SPECS[veh.data.type].name : '',
      speedMph: veh ? Math.round(veh.data.speed * 2.55) : 0,
      vehicleHp: veh ? Math.round((veh.data.hp / veh.data.maxHp) * 100) : 100,
      vehicleDamageState: veh ? veh.data.damageState : 'clean',
      interactPrompt: this.interactPrompt,
      notification: this.notification,
      activeMission: this.activeMission ? { ...this.activeMission } : null,
      completedMissions: [...this.completedMissions],
      unlocks: { ...this.unlocks },
      charactersSummary: CHARACTER_ORDER.map((id) => {
        const ch = this.characters[id];
        const cc = CHARACTER_CONFIGS[id];
        return {
          id,
          name: cc.name,
          background: cc.background,
          abilityName: cc.abilityName,
          abilityDesc: cc.abilityDesc,
          accentColor: cc.accentColor,
          money: Math.round(ch.money),
          health: Math.round(ch.health),
          district: DISTRICT_LABELS[getDistrictAt(ch.position.x, ch.position.z)],
          cooldownRemaining: Math.ceil(ch.abilityCooldownRemaining),
        };
      }),
      bestRaceTime: this.bestRaceTime,
      deliveriesCompleted: this.deliveriesCompleted,
      audioMuted: this.audio.isMuted(),
      isSwitchingCharacter: this.switchAnim.active,
      respawnBanner: this.respawnBanner,
      hasSaveData: this.hasSaveData,
      damageFlash: this.damageFlash,
    };

    this.onHudUpdate(snapshot);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('resize', this.boundResize);
    window.removeEventListener('blur', this.boundBlur);
    window.removeEventListener('mouseup', this.boundMouseUp);
    window.removeEventListener('mousemove', this.boundMouseMove);
    this.renderer.domElement.removeEventListener('mousedown', this.boundMouseDown);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
    this.bus.clear();
    this.audio.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
