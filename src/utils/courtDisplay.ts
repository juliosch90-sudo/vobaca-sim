import type { computeLivePowers } from '../../shared/engine/rallyMachine.js';
import type { GameState, GutsZoneKey, PlayerId } from '../../shared/types/game.js';

type LivePowerSummary = ReturnType<typeof computeLivePowers>;

export interface NetClashDisplay {
  atkValue: number;
  atkSub: string;
  defValue: number;
  defSub: string;
  defSuccess: boolean;
  tooltip: string;
  activeBallOwner: PlayerId | null;
  activeBallZone: GutsZoneKey | null;
}

export function getActiveBallZoneForGame(game: GameState): {
  owner: PlayerId | null;
  zone: GutsZoneKey | null;
} {
  if (
    game.phase === 'SETUP' ||
    game.phase === 'MULLIGAN' ||
    game.phase === 'INTERVAL' ||
    game.phase === 'GAME_OVER'
  ) {
    return { owner: null, zone: null };
  }

  const owner = game.activePlayer;
  if (game.phase === 'SERVE') return { owner, zone: 'serve' };
  if (game.phase === 'RECEIVE' || game.phase === 'DEFENSE_CHOICE') {
    return { owner, zone: 'receive' };
  }
  if (game.phase === 'TOSS') return { owner, zone: 'toss' };
  if (game.phase === 'ATTACK') return { owner, zone: 'attack' };
  if (game.phase === 'BLOCK') {
    const used = game.volley.activeBlockSlots;
    const nextIdx = [0, 1, 2].find((i) => !used.includes(i));
    const zoneIdx = nextIdx ?? (used[used.length - 1] ?? 0);
    return { owner, zone: (`block${zoneIdx}` as GutsZoneKey) };
  }
  return { owner: null, zone: null };
}

export function getNetClashDisplay(
  game: GameState,
  powers: LivePowerSummary
): NetClashDisplay {
  const incomingLabel =
    game.incomingSource === 'SERVE'
      ? 'SAQUE'
      : game.incomingSource === 'BLOCK_STUFF'
        ? 'RET. BLK'
        : 'ATAQUE';

  const ball = getActiveBallZoneForGame(game);

  if (game.phase === 'SERVE') {
    return {
      atkValue: powers.servePower,
      atkSub: 'SAQUE',
      defValue: 0,
      defSub: 'DEF',
      defSuccess: false,
      tooltip: `Poder do Saque: ${powers.servePower}`,
      activeBallOwner: ball.owner,
      activeBallZone: ball.zone,
    };
  }

  if (game.phase === 'TOSS') {
    return {
      atkValue: powers.tossPower,
      atkSub: 'SET',
      defValue: 0,
      defSub: 'DEF',
      defSuccess: false,
      tooltip: `Levantamento (SET): ${powers.tossPower}`,
      activeBallOwner: ball.owner,
      activeBallZone: ball.zone,
    };
  }

  if (game.phase === 'ATTACK') {
    const penalty = game.pendingDebuffs[game.activePlayer].attackPenalty;
    const penaltyStr = penalty > 0 ? ` (-${penalty})` : '';
    return {
      atkValue: powers.totalOffensePower,
      atkSub: `SET ${powers.tossPower}+ATQ ${powers.attackPower}`,
      defValue: 0,
      defSub: 'DEF',
      defSuccess: false,
      tooltip: `Ofensiva: SET ${powers.tossPower} + ATQ ${powers.attackPower} = ${powers.totalOffensePower}${penaltyStr}`,
      activeBallOwner: ball.owner,
      activeBallZone: ball.zone,
    };
  }

  if (game.phase === 'DEFENSE_CHOICE') {
    return {
      atkValue: powers.incomingOffense,
      atkSub: incomingLabel,
      defValue: 0,
      defSub: 'REC/BLK',
      defSuccess: false,
      tooltip: `${incomingLabel} recebido: ${powers.incomingOffense} — Escolha Receber ou Bloquear`,
      activeBallOwner: ball.owner,
      activeBallZone: ball.zone,
    };
  }

  if (game.phase === 'RECEIVE') {
    return {
      atkValue: powers.incomingOffense,
      atkSub: incomingLabel,
      defValue: powers.receivePower,
      defSub: 'REC',
      defSuccess: powers.canConfirmPhase,
      tooltip: `${incomingLabel} ${powers.incomingOffense} vs Recepção ${powers.receivePower}`,
      activeBallOwner: ball.owner,
      activeBallZone: ball.zone,
    };
  }

  if (game.phase === 'BLOCK') {
    return {
      atkValue: powers.incomingOffense,
      atkSub: incomingLabel,
      defValue: powers.blockPower,
      defSub: powers.isStuffBlock
        ? `FECHADO→${game.modifiers.stuffedOverride ?? 0}`
        : 'BLK',
      defSuccess: powers.isStuffBlock,
      tooltip: `Ataque ${powers.incomingOffense} vs Bloqueio ${powers.blockPower}`,
      activeBallOwner: ball.owner,
      activeBallZone: ball.zone,
    };
  }

  return {
    atkValue: 0,
    atkSub: 'ATK',
    defValue: 0,
    defSub: 'DEF',
    defSuccess: false,
    tooltip: 'Placar de ataque e defesa do rally',
    activeBallOwner: ball.owner,
    activeBallZone: ball.zone,
  };
}
