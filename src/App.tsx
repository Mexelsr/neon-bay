import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { MissionOverlay } from './components/MissionOverlay';
import { PhoneModal } from './components/PhoneModal';
import { TitleScreen } from './components/TitleScreen';
import { NeonBayEngine } from './engine/NeonBayEngine';
import type { CharacterId, HeistApproach, HudSnapshot, JobId, ShopItemId, WeaponId } from './game/types';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<NeonBayEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneTab, setPhoneTab] = useState<'jobs' | 'crew' | 'shop'>('jobs');

  // Mount WebGL engine once and isolate from React HUD re-renders
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const engine = new NeonBayEngine(mount, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startGame(false, false);
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Wire live minimap canvas whenever HUD mounts
  useEffect(() => {
    if (hud?.screen === 'playing') {
      engineRef.current?.setMinimapCanvas(minimapRef.current);
    } else {
      engineRef.current?.setMinimapCanvas(null);
    }
  }, [hud?.screen]);

  // Sync game state to document.body.dataset.state
  useEffect(() => {
    const state = hud?.screen ?? 'title';
    document.body.dataset.state = state;
  }, [hud?.screen]);

  // Global keyboard shortcuts for Title Start (Enter/Space), Phone (Tab), Pause (Esc/P), Mute (M)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine || !hud) return;

      if (hud.screen === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          engine.startGame(false, true);
        }
        return;
      }

      if (e.code === 'Tab' && hud.screen === 'playing') {
        e.preventDefault();
        setPhoneOpen((prev) => {
          if (!prev) setPhoneTab('jobs');
          return !prev;
        });
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        if (phoneOpen) {
          setPhoneOpen(false);
          return;
        }
        if (hud.screen === 'playing') {
          engine.setPaused(true);
        } else if (hud.screen === 'paused') {
          engine.setPaused(false);
        }
        return;
      }

      if (e.code === 'KeyM' && hud.screen === 'playing' && !phoneOpen) {
        engine.toggleMute();
      }
    };

    const onOpenShopEvent = () => {
      setPhoneTab('shop');
      setPhoneOpen(true);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('neonbay:open-shop', onOpenShopEvent);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('neonbay:open-shop', onOpenShopEvent);
    };
  }, [hud, phoneOpen]);

  const handleStart = useCallback((reset: boolean) => {
    setPhoneOpen(false);
    engineRef.current?.startGame(reset, true);
  }, []);

  const handleOpenPhone = useCallback((tab: 'jobs' | 'crew' | 'shop' = 'jobs') => {
    setPhoneTab(tab);
    setPhoneOpen(true);
  }, []);

  const handleLaunchJob = useCallback((jobId: JobId, approach: HeistApproach | null) => {
    engineRef.current?.startJob(jobId, approach);
  }, []);

  const handleSwitchCharacter = useCallback((id: CharacterId) => {
    engineRef.current?.switchCharacter(id);
  }, []);

  const handleBuyItem = useCallback((id: ShopItemId) => {
    engineRef.current?.buyItem(id);
  }, []);

  const handleSelectWeapon = useCallback((w: WeaponId) => {
    engineRef.current?.selectWeapon(w);
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#121426]">
      {/* Dedicated isolated WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full"
        onContextMenu={(e) => e.preventDefault()}
      />

      {hud?.screen === 'title' && (
        <TitleScreen hasSaveData={hud.hasSaveData} onStart={handleStart} />
      )}

      {hud && hud.screen === 'playing' && (
        <GameHud
          hud={hud}
          minimapRef={minimapRef}
          hideRightCluster={phoneOpen}
          onOpenPhone={handleOpenPhone}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => engineRef.current?.setPaused(true)}
          onSelectWeapon={handleSelectWeapon}
          onTriggerAbility={() => engineRef.current?.triggerAbility()}
        />
      )}

      {hud && hud.screen === 'playing' && phoneOpen && (
        <PhoneModal
          hud={hud}
          initialTab={phoneTab}
          onClose={() => setPhoneOpen(false)}
          onLaunchJob={handleLaunchJob}
          onAbortJob={() => engineRef.current?.abortActiveJob()}
          onSwitchCharacter={handleSwitchCharacter}
          onBuyItem={handleBuyItem}
        />
      )}

      {hud && (
        <MissionOverlay
          screen={hud.screen}
          mission={hud.activeMission}
          completedCount={hud.completedMissions.length}
          money={hud.money}
          onAcceptBriefing={() => engineRef.current?.acceptMissionBriefing()}
          onRetryCheckpoint={() => engineRef.current?.retryMissionFromCheckpoint()}
          onDismissResult={() => engineRef.current?.dismissMissionResult()}
          onResume={() => engineRef.current?.setPaused(false)}
          onSaveNow={() => engineRef.current?.saveNow()}
          onResetSave={() => {
            setPhoneOpen(false);
            engineRef.current?.resetSaveData();
          }}
          onReturnToTitle={() => {
            setPhoneOpen(false);
            engineRef.current?.returnToTitle();
          }}
        />
      )}
    </main>
  );
}
