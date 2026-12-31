import React, { useState } from 'react';
import { MISSION_DEFINITIONS, SHOP_ITEMS, SHOP_ITEM_ORDER } from '../game/config';
import type { CharacterId, HeistApproach, HudSnapshot, JobId, ShopItemId } from '../game/types';

interface PhoneModalProps {
  hud: HudSnapshot;
  initialTab: 'jobs' | 'crew' | 'shop';
  onClose: () => void;
  onLaunchJob: (jobId: JobId, approach: HeistApproach | null) => void;
  onAbortJob: () => void;
  onSwitchCharacter: (id: CharacterId) => void;
  onBuyItem: (id: ShopItemId) => void;
}

export const PhoneModal: React.FC<PhoneModalProps> = ({
  hud,
  initialTab,
  onClose,
  onLaunchJob,
  onAbortJob,
  onSwitchCharacter,
  onBuyItem,
}) => {
  const [tab, setTab] = useState<'jobs' | 'crew' | 'shop'>(initialTab);
  const [heistApproach, setHeistApproach] = useState<HeistApproach>('quiet');

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-end p-4 md:p-8 pointer-events-auto" style={{ backgroundColor: 'rgba(8, 10, 20, 0.45)' }}>
      <div
        role="dialog"
        aria-label="Neon Bay In-Game Phone"
        className="w-full max-w-[420px] max-h-[86vh] flex flex-col rounded-2xl border border-amber-400/35 shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'rgba(13, 17, 30, 0.96)' }}
      >
        {/* Phone Top Header */}
        <div className="px-5 py-4 border-b border-slate-700/70 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-bold text-lg text-white tracking-wide">
              Neon Bay Phone
            </h2>
            <p className="text-xs text-slate-400">
              {hud.characterName} · Wallet{' '}
              <span className="hud-num text-emerald-400 font-semibold">
                ${hud.money.toLocaleString()}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Phone"
            className="px-3 py-1.5 rounded-lg border border-slate-600/60 hover:border-slate-300 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            Close [Tab]
          </button>
        </div>

        {/* 3 Segmented Tabs */}
        <div className="grid grid-cols-3 gap-1 p-2 bg-slate-900/90 border-b border-slate-800">
          {(['jobs', 'crew', 'shop'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                tab === t
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              {t === 'jobs' ? 'Jobs' : t === 'crew' ? 'Crew Switch' : 'Gear Shop'}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="p-4 overflow-y-auto space-y-3 flex-1">
          {tab === 'jobs' && (
            <>
              {hud.activeMission && hud.activeMission.phase === 'active' && (
                <div className="p-3 rounded-lg border border-amber-400/40 bg-amber-500/10 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-amber-300">
                      Active: {hud.activeMission.title}
                    </div>
                    <div className="text-[11px] text-slate-300">{hud.activeMission.objectiveText}</div>
                  </div>
                  <button
                    type="button"
                    onClick={onAbortJob}
                    className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {MISSION_DEFINITIONS.map((m) => {
                const done = hud.completedMissions.includes(m.id);
                const isRunning = hud.activeMission?.jobId === m.id && hud.activeMission.phase === 'active';
                return (
                  <div
                    key={m.id}
                    className="p-3.5 rounded-xl border border-slate-700/70 bg-slate-900/80 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-white flex items-center gap-2">
                          <span>{m.title}</span>
                          {done && (
                            <span className="text-[11px] font-semibold text-emerald-400">
                              Completed
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {m.category === 'story' ? 'Story Mission' : 'Beach Strip Side Job'} · Reward{' '}
                          <span className="text-amber-300 font-semibold">{m.rewardLabel}</span>
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{m.summary}</p>

                    {m.supportsApproach && (
                      <div className="flex items-center gap-2 pt-1">
                        <span className="text-[11px] text-slate-400 font-semibold">Approach:</span>
                        <button
                          type="button"
                          onClick={() => setHeistApproach('quiet')}
                          className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                            heistApproach === 'quiet'
                              ? 'bg-cyan-400 text-slate-950'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          Quiet ($20,000)
                        </button>
                        <button
                          type="button"
                          onClick={() => setHeistApproach('loud')}
                          className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                            heistApproach === 'loud'
                              ? 'bg-rose-500 text-white'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          Loud ($15,000)
                        </button>
                      </div>
                    )}

                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => {
                          onLaunchJob(m.id, m.supportsApproach ? heistApproach : null);
                          onClose();
                        }}
                        className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          isRunning
                            ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        }`}
                      >
                        {isRunning ? 'In Progress' : done ? 'Replay Job' : 'Accept Job'}
                      </button>
                    </div>
                  </div>
                );
              })}

              {(hud.bestRaceTime !== null || hud.deliveriesCompleted > 0) && (
                <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 flex items-center justify-between text-xs text-slate-300">
                  <span>Deliveries: {hud.deliveriesCompleted}</span>
                  <span>
                    Best Circuit: {hud.bestRaceTime !== null ? `${hud.bestRaceTime}s` : '—'}
                  </span>
                </div>
              )}
            </>
          )}

          {tab === 'crew' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-400">
                Each specialist keeps their own district location, cash wallet, and signature ability.
              </p>
              {hud.charactersSummary.map((ch) => {
                const isCurrent = ch.id === hud.activeCharacterId;
                return (
                  <div
                    key={ch.id}
                    className={`p-3.5 rounded-xl border ${
                      isCurrent ? 'border-amber-400/60 bg-slate-800/80' : 'border-slate-700/70 bg-slate-900/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold" style={{ color: ch.accentColor }}>
                          {ch.name}
                        </div>
                        <div className="text-xs text-slate-300">
                          {ch.background} · {ch.district}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="hud-num text-sm font-bold text-emerald-400">
                          ${ch.money.toLocaleString()}
                        </div>
                        <div className="text-[11px] text-slate-400">HP {ch.health}</div>
                      </div>
                    </div>
                    <div className="mt-2 text-xs text-slate-300">
                      <span className="font-semibold text-white">{ch.abilityName}:</span>{' '}
                      {ch.abilityDesc}
                    </div>
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        disabled={isCurrent}
                        onClick={() => {
                          onSwitchCharacter(ch.id);
                          onClose();
                        }}
                        className={`px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          isCurrent
                            ? 'bg-slate-700 text-slate-400 cursor-default'
                            : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                        }`}
                      >
                        {isCurrent ? 'Active Character' : `Switch to ${ch.name.split(' ')[0]}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'shop' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-400">
                Gear and unlocks are shared across your crew; purchases deduct from {hud.characterName}’s wallet.
              </p>
              {SHOP_ITEM_ORDER.map((itemId) => {
                const item = SHOP_ITEMS[itemId];
                const owned =
                  (itemId === 'pistol' && hud.unlocks.pistol) ||
                  (itemId === 'smg' && hud.unlocks.smg) ||
                  (itemId === 'sports_car' && hud.unlocks.sportsCar) ||
                  (itemId === 'extra_safehouse' && hud.unlocks.extraSafehouse);
                const armorFull = itemId === 'armor_refill' && hud.armor >= 100;
                const canAfford = hud.money >= item.price;
                const disabled = owned || armorFull || !canAfford;

                return (
                  <div
                    key={itemId}
                    className="p-3.5 rounded-xl border border-slate-700/70 bg-slate-900/80 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-bold text-white">{item.name}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{item.description}</div>
                    </div>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onBuyItem(itemId)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                        owned
                          ? 'bg-emerald-900/60 text-emerald-300 cursor-default'
                          : armorFull
                            ? 'bg-slate-800 text-slate-400 cursor-default'
                            : canAfford
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {owned
                        ? 'Owned'
                        : armorFull
                          ? 'Full (100)'
                          : `Buy $${item.price.toLocaleString()}`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
