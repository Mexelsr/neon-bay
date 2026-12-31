import React from 'react';
import type { HudSnapshot, WeaponId } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  minimapRef: React.RefObject<HTMLCanvasElement | null>;
  hideRightCluster?: boolean;
  onOpenPhone: (tab?: 'jobs' | 'crew' | 'shop') => void;
  onToggleMute: () => void;
  onPause: () => void;
  onSelectWeapon: (weapon: WeaponId) => void;
  onTriggerAbility: () => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  minimapRef,
  hideRightCluster = false,
  onOpenPhone,
  onToggleMute,
  onPause,
  onSelectWeapon,
  onTriggerAbility,
}) => {
  const abilityReady = hud.abilityCooldownRemaining <= 0 && hud.abilityActiveRemaining <= 0;
  const abilityPct =
    hud.abilityActiveRemaining > 0
      ? (hud.abilityActiveRemaining / hud.abilityDuration) * 100
      : hud.abilityCooldownRemaining > 0
        ? (1 - hud.abilityCooldownRemaining / hud.abilityCooldown) * 100
        : 100;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Peripheral Damage / Low-HP Vignette */}
      {(hud.damageFlash > 0.05 || hud.health <= 25) && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-150"
          style={{
            opacity: Math.max(hud.damageFlash, hud.health <= 25 ? 0.35 : 0),
            boxShadow: 'inset 0 0 110px 30px rgba(220, 38, 38, 0.65)',
          }}
        />
      )}

      {/* Center Reticle (Only On Foot with Weapon) */}
      {!hud.inVehicle && !hud.isSwitchingCharacter && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="2" fill="#f8fafc" />
            {hud.weapon !== 'unarmed' && (
              <>
                <line x1="12" y1="2" x2="12" y2="7" stroke="#f59e0b" strokeWidth="1.6" />
                <line x1="12" y1="17" x2="12" y2="22" stroke="#f59e0b" strokeWidth="1.6" />
                <line x1="2" y1="12" x2="7" y2="12" stroke="#f59e0b" strokeWidth="1.6" />
                <line x1="17" y1="12" x2="22" y2="12" stroke="#f59e0b" strokeWidth="1.6" />
              </>
            )}
          </svg>
        </div>
      )}

      {/* TOP-CENTER: Active Mission Objective, Notification & Context Prompt */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 max-w-[90vw] md:max-w-xl">
        {hud.activeMission && hud.activeMission.phase === 'active' && (
          <div
            data-testid="mission-objective-banner"
            className="px-4 py-2 rounded-lg border border-amber-400/40 text-center shadow-lg"
            style={{ backgroundColor: 'rgba(13, 17, 30, 0.88)' }}
          >
            <div className="flex items-center justify-center gap-3 text-[11px] font-semibold text-amber-400 tracking-wider uppercase">
              <span>{hud.activeMission.title}</span>
              {hud.activeMission.timerRemaining !== null && (
                <span className="hud-num text-cyan-300">
                  {Math.ceil(hud.activeMission.timerRemaining)}s
                </span>
              )}
              {hud.activeMission.extraCounter && (
                <span className="text-rose-300">{hud.activeMission.extraCounter}</span>
              )}
            </div>
            <div className="text-sm text-slate-100 font-medium mt-0.5">
              {hud.activeMission.objectiveText}
            </div>
          </div>
        )}

        {hud.respawnBanner && (
          <div
            className="px-4 py-2 rounded-lg border border-emerald-400/50 text-sm font-semibold text-emerald-200"
            style={{ backgroundColor: 'rgba(10, 26, 22, 0.92)' }}
          >
            {hud.respawnBanner}
          </div>
        )}

        {hud.notification && (
          <div
            className="px-4 py-1.5 rounded-lg border border-slate-400/30 text-xs font-semibold text-amber-200 tracking-wide"
            style={{ backgroundColor: 'rgba(14, 18, 32, 0.88)' }}
          >
            {hud.notification}
          </div>
        )}

        {hud.interactPrompt && (
          <div
            data-testid="interact-prompt"
            className="px-3.5 py-1.5 rounded-md border border-amber-400/50 text-xs font-semibold text-white tracking-wide"
            style={{ backgroundColor: 'rgba(18, 22, 38, 0.9)' }}
          >
            {hud.interactPrompt}
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Wanted Stars, Cash, Character, Weapon & Compact Utility Buttons */}
      {!hideRightCluster && (
      <div className="fixed top-4 right-4 flex flex-col items-end gap-2">
        {/* Utility Icon Row */}
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Open Phone (Tab)"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPhone('jobs');
            }}
            className="h-9 px-3 rounded-lg border border-slate-600/60 hover:border-amber-400 text-xs font-semibold text-slate-100 flex items-center gap-1.5 cursor-pointer transition-colors"
            style={{ backgroundColor: 'rgba(14, 18, 32, 0.88)' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="6" y="2" width="12" height="20" rx="2" />
              <line x1="10" y1="18" x2="14" y2="18" />
            </svg>
            <span>Phone [Tab]</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Open Shop"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPhone('shop');
            }}
            className="h-9 px-3 rounded-lg border border-slate-600/60 hover:border-amber-400 text-xs font-semibold text-amber-300 flex items-center gap-1.5 cursor-pointer transition-colors"
            style={{ backgroundColor: 'rgba(14, 18, 32, 0.88)' }}
          >
            <span>Shop</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={hud.audioMuted ? 'Unmute Audio' : 'Mute Audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-9 h-9 rounded-lg border border-slate-600/60 hover:border-slate-300 text-slate-200 flex items-center justify-center cursor-pointer transition-colors"
            style={{ backgroundColor: 'rgba(14, 18, 32, 0.88)' }}
          >
            {hud.audioMuted ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              </svg>
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause Game (Esc)"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-9 h-9 rounded-lg border border-slate-600/60 hover:border-slate-300 text-slate-200 flex items-center justify-center cursor-pointer transition-colors"
            style={{ backgroundColor: 'rgba(14, 18, 32, 0.88)' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          </button>
        </div>

        {/* Cash & Character Block */}
        <div
          className="px-4 py-2.5 rounded-lg border border-slate-600/40 text-right min-w-[184px]"
          style={{ backgroundColor: 'rgba(12, 16, 28, 0.86)' }}
        >
          <div className="flex items-center justify-end gap-2 text-[11px] font-semibold tracking-wider text-slate-300">
            <span style={{ color: hud.characterAccent }}>{hud.characterName}</span>
            <span aria-hidden="true">·</span>
            <span>{hud.districtName}</span>
          </div>
          <div data-testid="hud-money" className="hud-num text-2xl font-bold text-emerald-400 leading-tight">
            ${hud.money.toLocaleString()}
          </div>

          {/* Wanted Stars Row */}
          <div className="flex items-center justify-end gap-1 mt-1" aria-label={`Wanted level ${hud.wantedStars} of 5`}>
            {[1, 2, 3, 4, 5].map((star) => {
              const active = star <= hud.wantedStars;
              return (
                <svg key={star} width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <polygon
                    points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"
                    fill={active ? (hud.wantedSpotted ? '#ef4444' : '#f59e0b') : 'rgba(71, 85, 105, 0.45)'}
                    stroke={active ? '#fef2f2' : 'none'}
                    strokeWidth="1"
                  />
                </svg>
              );
            })}
          </div>

          {hud.wantedStars > 0 && (
            <div className="mt-1.5">
              <div className="flex items-center justify-between text-[10px] font-semibold">
                <span className={hud.wantedSpotted ? 'text-rose-400' : 'text-amber-300'}>
                  {hud.wantedSpotted ? 'SPOTTED' : `EVADING (${hud.wantedUnseenRemaining}s)`}
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mt-0.5">
                <div
                  className="h-full transition-all duration-100"
                  style={{
                    width: `${hud.wantedSpotted ? 100 : Math.round(hud.wantedEscapeProgress * 100)}%`,
                    backgroundColor: hud.wantedSpotted ? '#ef4444' : '#22d3ee',
                  }}
                />
              </div>
            </div>
          )}

          {/* Weapon & Ammo */}
          <div className="mt-2 pt-2 border-t border-slate-700/60 flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-slate-200">{hud.weaponName}</span>
            <span className="hud-num text-xs font-bold text-amber-300">
              {hud.weapon === 'unarmed'
                ? 'MELEE'
                : hud.isReloading
                  ? 'RELOADING...'
                  : `${hud.ammoInMag} / ${hud.reserveAmmo}`}
            </span>
          </div>

          {/* Clickable Weapon Quick Slots */}
          <div className="flex items-center justify-end gap-1 mt-1.5 pointer-events-auto">
            {(['unarmed', 'pistol', 'smg'] as WeaponId[]).map((w, idx) => {
              const locked = (w === 'pistol' && !hud.unlocks.pistol) || (w === 'smg' && !hud.unlocks.smg);
              const selected = hud.weapon === w;
              return (
                <button
                  key={w}
                  type="button"
                  tabIndex={-1}
                  disabled={locked}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectWeapon(w);
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-amber-500 text-slate-950'
                      : locked
                        ? 'bg-slate-800/60 text-slate-600 cursor-not-allowed'
                        : 'bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  [{idx + 1}] {w === 'unarmed' ? 'Fist' : w.toUpperCase()}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      )}

      {/* BOTTOM-LEFT: Live Road-Graph Minimap + Health, Armor & Ability Bars */}
      <div className="fixed bottom-4 left-4 flex flex-col gap-2">
        <div
          className="rounded-lg overflow-hidden border border-amber-400/35 shadow-xl"
          style={{ backgroundColor: 'rgba(12, 16, 28, 0.92)' }}
        >
          <canvas
            ref={minimapRef}
            width={172}
            height={146}
            data-testid="minimap-canvas"
            className="block w-[172px] h-[146px]"
          />
          <div className="px-2.5 py-2 space-y-1.5 border-t border-slate-700/70">
            {/* Health Bar */}
            <div>
              <div className="flex items-center justify-between text-[10px] font-semibold text-slate-300">
                <span>HEALTH</span>
                <span className="hud-num text-emerald-400">{hud.health}</span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-150"
                  style={{ width: `${Math.max(0, Math.min(100, hud.health))}%` }}
                />
              </div>
            </div>

            {/* Armor Bar */}
            <div>
              <div className="flex items-center justify-between text-[10px] font-semibold text-slate-300">
                <span>ARMOR</span>
                <span className="hud-num text-cyan-400">{hud.armor}</span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all duration-150"
                  style={{ width: `${Math.max(0, Math.min(100, hud.armor))}%` }}
                />
              </div>
            </div>

            {/* Active Character Ability Bar */}
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onTriggerAbility();
              }}
              className="w-full text-left pointer-events-auto cursor-pointer group"
            >
              <div className="flex items-center justify-between text-[10px] font-semibold text-slate-200">
                <span>[Q] {hud.abilityName}</span>
                <span className="hud-num" style={{ color: hud.characterAccent }}>
                  {hud.abilityActiveRemaining > 0
                    ? `ACTIVE ${hud.abilityActiveRemaining}s`
                    : abilityReady
                      ? 'READY'
                      : `${Math.ceil(hud.abilityCooldownRemaining)}s`}
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-sm overflow-hidden mt-0.5">
                <div
                  className="h-full transition-all duration-150"
                  style={{
                    width: `${Math.max(0, Math.min(100, abilityPct))}%`,
                    backgroundColor: hud.characterAccent,
                  }}
                />
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* BOTTOM-RIGHT: Speedometer & Vehicle Status (Visible when Driving) */}
      {hud.inVehicle && (
        <div
          data-testid="vehicle-hud"
          className="fixed bottom-4 right-4 px-4 py-3 rounded-lg border border-amber-400/35 min-w-[164px] text-right"
          style={{ backgroundColor: 'rgba(12, 16, 28, 0.88)' }}
        >
          <div className="text-[11px] font-semibold text-slate-300 tracking-wide">
            {hud.vehicleName}
          </div>
          <div className="flex items-baseline justify-end gap-1.5">
            <span className="hud-num text-3xl font-bold text-amber-400">{hud.speedMph}</span>
            <span className="text-xs font-semibold text-slate-400">MPH</span>
          </div>
          <div className="flex items-center justify-end gap-2 mt-1 text-[11px] font-semibold">
            <span
              className={
                hud.vehicleDamageState === 'clean'
                  ? 'text-emerald-400'
                  : hud.vehicleDamageState === 'smoking'
                    ? 'text-amber-400'
                    : 'text-rose-400'
              }
            >
              Chassis {hud.vehicleHp}% ({hud.vehicleDamageState})
            </span>
          </div>
          <div className="text-[10px] text-slate-400 mt-1">Space Drift · F Exit</div>
        </div>
      )}
    </div>
  );
};
