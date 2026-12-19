import { useEffect, useRef } from 'react';
import { getVisibleHandCount } from '../../shared/engine/sanitizeState.js';
import type { GameState, PlayerCourt, PlayerId } from '../../shared/types/game.js';
import { soundEngine } from '../utils/soundEngine';

interface AudioSnapshot {
  phase: GameState['phase'];
  activePlayer: PlayerId;
  setNumber: number;
  winner: PlayerId | null;
  incomingSource: GameState['incomingSource'];
  pendingPromptId: string | null;
  pendingPromptOwner: PlayerId | null;
  latestLogId: string | null;
  players: Record<
    PlayerId,
    {
      handCount: number;
      dropCount: number;
      eventCount: number;
      setsWon: number;
      serveCount: number;
      receiveCount: number;
      tossCount: number;
      attackCount: number;
      blockCount: number;
    }
  >;
}

function courtCounts(court: PlayerCourt) {
  return {
    serveCount: court.serve.length,
    receiveCount: court.receive.length,
    tossCount: court.toss.length,
    attackCount: court.attack.length,
    blockCount:
      court.block[0].length + court.block[1].length + court.block[2].length,
  };
}

function takeSnapshot(game: GameState): AudioSnapshot {
  const mapPlayer = (pid: PlayerId) => {
    const p = game.players[pid];
    return {
      handCount: getVisibleHandCount(p),
      dropCount: p.dropArea.length,
      eventCount: p.eventArea.length,
      setsWon: p.setsWon,
      ...courtCounts(p.court),
    };
  };

  return {
    phase: game.phase,
    activePlayer: game.activePlayer,
    setNumber: game.setNumber,
    winner: game.winner,
    incomingSource: game.incomingSource,
    pendingPromptId: game.pendingPrompt?.promptId ?? null,
    pendingPromptOwner: game.pendingPrompt?.playerId ?? null,
    latestLogId: game.logs[0]?.id ?? null,
    players: {
      p1: mapPlayer('p1'),
      p2: mapPlayer('p2'),
    },
  };
}

/**
 * Observes real GameState transitions (works identically for Local, Bot and Online Socket.IO updates)
 * and plays tactile Web Audio SFX without firing an avalanche on initial mount or F5 reconnect.
 */
export function useGameAudio(
  game: GameState | null,
  mySeat: PlayerId
): void {
  const prevRef = useRef<AudioSnapshot | null>(null);
  const prevModeRef = useRef<string | null>(null);

  useEffect(() => {
    if (!game) {
      prevRef.current = null;
      prevModeRef.current = null;
      return;
    }

    const curr = takeSnapshot(game);
    const prev = prevRef.current;

    // First snapshot (initial mount, joining room, or F5 reconnect): record baseline silently!
    if (!prev || prevModeRef.current !== game.mode) {
      prevRef.current = curr;
      prevModeRef.current = game.mode;
      return;
    }

    prevRef.current = curr;

    // 1. Match end (GAME_OVER)
    if (prev.phase !== 'GAME_OVER' && curr.phase === 'GAME_OVER') {
      soundEngine.play('setEnd', { won: curr.winner === mySeat });
      return;
    }

    // 2. Set won / Point conceded (LOST -> Interval -> next Set)
    const p1WonSet = curr.players.p1.setsWon > prev.players.p1.setsWon;
    const p2WonSet = curr.players.p2.setsWon > prev.players.p2.setsWon;
    if (p1WonSet || p2WonSet) {
      const winnerSeat: PlayerId = p1WonSet ? 'p1' : 'p2';
      soundEngine.play('pointLost');
      soundEngine.play('setEnd', {
        won: winnerSeat === mySeat,
        delayMs: 160,
      });
      return;
    }

    // 3. Block success (BLOCK -> RECEIVE with incomingSource === 'BLOCK_STUFF')
    const isBlockSuccess =
      prev.phase === 'BLOCK' &&
      curr.phase === 'RECEIVE' &&
      curr.incomingSource === 'BLOCK_STUFF';
    if (isBlockSuccess) {
      soundEngine.play('blockSuccess');
    }

    // 4. Offensive push (SERVE sent -> RECEIVE, or ATTACK sent -> DEFENSE_CHOICE)
    const sentOffense =
      (prev.phase === 'SERVE' && curr.phase === 'RECEIVE') ||
      (prev.phase === 'ATTACK' && curr.phase === 'DEFENSE_CHOICE');
    if (sentOffense) {
      soundEngine.play('attack');
    }

    // 5. Inspect card movements across BOTH players (self + opponent/Bot)
    let playedAttackOrServe = false;
    let playedStandardCard = false;
    let playedEvent = false;
    let droppedOrPaidGuts = false;
    let drewCardsCount = 0;

    for (const pid of ['p1', 'p2'] as const) {
      const pPrev = prev.players[pid];
      const pCurr = curr.players[pid];

      if (pCurr.attackCount > pPrev.attackCount || pCurr.serveCount > pPrev.serveCount) {
        playedAttackOrServe = true;
      }
      if (
        pCurr.receiveCount > pPrev.receiveCount ||
        pCurr.tossCount > pPrev.tossCount ||
        pCurr.blockCount > pPrev.blockCount
      ) {
        playedStandardCard = true;
      }
      if (pCurr.eventCount > pPrev.eventCount) {
        playedEvent = true;
      }
      if (pCurr.dropCount > pPrev.dropCount && !isBlockSuccess) {
        droppedOrPaidGuts = true;
      }
      if (pCurr.handCount > pPrev.handCount) {
        drewCardsCount += pCurr.handCount - pPrev.handCount;
      }
    }

    if (playedEvent) {
      soundEngine.play('cardPlay');
      soundEngine.play('skillTrigger', { delayMs: 45 });
    } else if (playedAttackOrServe && !sentOffense) {
      soundEngine.play('attack');
    } else if (playedStandardCard && !isBlockSuccess) {
      soundEngine.play('cardPlay');
    }

    // 6. Skill / Prompt triggered (excluding auto-skip logs)
    const openedNewPrompt =
      curr.pendingPromptId !== null && curr.pendingPromptId !== prev.pendingPromptId;
    const latestLogMsg =
      curr.latestLogId && curr.latestLogId !== prev.latestLogId
        ? game.logs[0]?.message ?? ''
        : '';
    const triggeredSkillLog =
      !playedEvent &&
      (latestLogMsg.startsWith('[Efeito]') ||
        latestLogMsg.startsWith('[Busca]') ||
        (latestLogMsg.startsWith('[Skill]') && !latestLogMsg.includes('pulada')));

    if (openedNewPrompt || triggeredSkillLog) {
      soundEngine.play('skillTrigger', {
        delayMs: playedStandardCard || playedAttackOrServe ? 50 : 0,
      });
    }

    // 7. Guts paid / discard / trash
    if (droppedOrPaidGuts) {
      soundEngine.play('gutsOrTrash');
    }

    // 8. Cards drawn (cap at 2 gentle draw slides so multi-draw stays crisp)
    if (drewCardsCount > 0) {
      const slides = Math.min(2, drewCardsCount);
      for (let i = 0; i < slides; i++) {
        soundEngine.play('draw', { delayMs: i * 35 });
      }
    }

    // 9. Online PvP "Your Turn" discreet ping
    if (game.mode === 'online' && curr.phase !== 'MULLIGAN') {
      const wasMyTurn =
        prev.pendingPromptOwner !== null
          ? prev.pendingPromptOwner === mySeat
          : prev.activePlayer === mySeat && prev.phase !== 'MULLIGAN';
      const isMyTurn =
        curr.pendingPromptOwner !== null
          ? curr.pendingPromptOwner === mySeat
          : curr.activePlayer === mySeat;

      if (!wasMyTurn && isMyTurn) {
        soundEngine.play('yourTurn', { delayMs: 95 });
      }
    }
  }, [game, mySeat]);
}
