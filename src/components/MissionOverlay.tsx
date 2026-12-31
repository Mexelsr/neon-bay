import React from 'react';
import type { ActiveMissionState, GameScreenState } from '../game/types';

interface MissionOverlayProps {
  screen: GameScreenState;
  mission: ActiveMissionState | null;
  completedCount: number;
  money: number;
  onAcceptBriefing: () => void;
  onRetryCheckpoint: () => void;
  onDismissResult: () => void;
  onResume: () => void;
  onSaveNow: () => void;
  onResetSave: () => void;
  onReturnToTitle: () => void;
}

export const MissionOverlay: React.FC<MissionOverlayProps> = ({
  screen,
  mission,
  completedCount,
  money,
  onAcceptBriefing,
  onRetryCheckpoint,
  onDismissResult,
  onResume,
  onSaveNow,
  onResetSave,
  onReturnToTitle,
}) => {
  if (screen === 'paused') {
    return (
      <div
        className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-auto"
        style={{ backgroundColor: 'rgba(8, 10, 20, 0.72)' }}
      >
        <div
          role="dialog"
          aria-label="Game Paused"
          className="w-full max-w-md p-7 rounded-2xl border border-amber-400/35 shadow-2xl space-y-5"
          style={{ backgroundColor: 'rgba(14, 18, 32, 0.96)' }}
        >
          <div>
            <h2 className="font-display font-bold text-2xl text-white tracking-wide">Paused</h2>
            <p className="text-xs text-slate-400 mt-1">
              Jobs Completed: {completedCount}/5 · Current Wallet: ${money.toLocaleString()}
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onResume}
              className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm tracking-wide cursor-pointer"
            >
              Resume Game
            </button>
            <button
              type="button"
              onClick={onSaveNow}
              className="w-full py-2.5 rounded-lg border border-slate-600 hover:border-slate-300 text-slate-100 font-semibold text-sm cursor-pointer bg-slate-900"
            >
              Save Progress
            </button>
            <button
              type="button"
              onClick={onReturnToTitle}
              className="w-full py-2.5 rounded-lg border border-slate-700 hover:border-slate-400 text-slate-300 font-semibold text-sm cursor-pointer bg-slate-900/70"
            >
              Return to Title
            </button>
            <button
              type="button"
              onClick={onResetSave}
              className="w-full py-2 rounded-lg text-xs font-semibold text-rose-400 hover:text-rose-300 cursor-pointer"
            >
              Reset Saved Progress
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!mission || mission.phase === 'active') return null;

  if (mission.phase === 'briefing') {
    return (
      <div
        className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto"
        style={{ backgroundColor: 'rgba(8, 10, 20, 0.65)' }}
      >
        <div
          role="dialog"
          aria-label={`Mission Briefing: ${mission.title}`}
          className="w-full max-w-lg p-7 rounded-2xl border border-amber-400/45 shadow-2xl space-y-4"
          style={{ backgroundColor: 'rgba(14, 18, 32, 0.96)' }}
        >
          <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
            Job Briefing {mission.approach ? `· ${mission.approach.toUpperCase()} APPROACH` : ''}
          </div>
          <h2 className="font-display font-bold text-2xl text-white">{mission.title}</h2>
          <p className="text-sm text-slate-300 leading-relaxed">{mission.briefing}</p>
          <div className="p-3 rounded-lg bg-slate-900 border border-slate-700/70 text-xs text-amber-200">
            First Objective: {mission.objectiveText}
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onAcceptBriefing}
              className="px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm tracking-wide cursor-pointer"
            >
              Begin Mission
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isWin = mission.phase === 'completed';
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto"
      style={{ backgroundColor: 'rgba(8, 10, 20, 0.68)' }}
    >
      <div
        role="dialog"
        aria-label={isWin ? 'Mission Passed' : 'Mission Failed'}
        className={`w-full max-w-md p-7 rounded-2xl border shadow-2xl space-y-4 ${
          isWin ? 'border-emerald-400/50' : 'border-rose-500/50'
        }`}
        style={{ backgroundColor: 'rgba(14, 18, 32, 0.96)' }}
      >
        <div
          className={`text-xs font-bold uppercase tracking-widest ${
            isWin ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          {isWin ? 'Job Passed' : 'Job Failed'}
        </div>
        <h2 className="font-display font-bold text-2xl text-white">{mission.title}</h2>
        {isWin ? (
          <p className="text-sm text-slate-200">
            Payout deposited:{' '}
            <span className="hud-num text-emerald-400 font-bold text-lg">
              +${(mission.rewardAmount ?? 0).toLocaleString()}
            </span>
          </p>
        ) : (
          <p className="text-sm text-rose-200">{mission.failReason || 'Objective failed.'}</p>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          {!isWin && (
            <button
              type="button"
              onClick={onRetryCheckpoint}
              className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
            >
              Retry Checkpoint
            </button>
          )}
          <button
            type="button"
            onClick={onDismissResult}
            className="px-5 py-2.5 rounded-lg border border-slate-600 hover:border-slate-300 text-slate-100 font-semibold text-sm cursor-pointer bg-slate-900"
          >
            {isWin ? 'Continue Free-Roam' : 'Exit Job'}
          </button>
        </div>
      </div>
    </div>
  );
};
