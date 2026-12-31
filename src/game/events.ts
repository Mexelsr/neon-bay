import type { CharacterId, CrimeType, JobId, ShopItemId, Vec3, WeaponId } from './types';

export interface GameEvents {
  'crime:reported': { type: CrimeType; pos: Vec3; witnessKind: 'police' | 'civilian' | 'alarm' };
  'wanted:changed': { stars: number; prevStars: number };
  'vehicle:entered': { vehicleId: string; vehicleType: string; isMission: boolean };
  'vehicle:exited': { vehicleId: string };
  'combat:shot': { shooter: 'player' | 'npc'; weapon: WeaponId; origin: Vec3; dir: Vec3 };
  'combat:hit': { target: 'player' | 'npc' | 'vehicle'; pos: Vec3; damage: number; heavy?: boolean };
  'player:respawned': { clinicName: string; lostMoney: number };
  'character:switched': { from: CharacterId; to: CharacterId };
  'ability:used': { characterId: CharacterId; abilityName: string };
  'economy:purchased': { itemId: ShopItemId; price: number };
  'mission:started': { jobId: JobId };
  'mission:step': { jobId: JobId; stepIndex: number; text: string };
  'mission:completed': { jobId: JobId; reward: number };
  'mission:failed': { jobId: JobId; reason: string };
  'audio:sfx': {
    sfx: 'pistol' | 'smg' | 'reload' | 'impact' | 'ability' | 'ui' | 'cash' | 'mission_win' | 'mission_fail' | 'door' | 'alarm' | 'checkpoint';
  };
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<Listener<unknown>>>();

  on<K extends keyof GameEvents>(event: K, fn: Listener<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<unknown>);
    return () => this.off(event, fn);
  }

  off<K extends keyof GameEvents>(event: K, fn: Listener<GameEvents[K]>): void {
    this.listeners.get(event)?.delete(fn as Listener<unknown>);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<GameEvents[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
