import {
  advanceActivation, canTarget, confirmDeploymentSelection, findPayment, getCreature,
  livingCreatures, makeBattleFromDecks, resolveAbility, score, updateCreature,
} from "../combat-engine.ts";
import type { Ability, CardData, Creature, Die, GameState, PlayerId } from "../combat-engine.ts";
import { factionCards } from "./faction-cards.mjs";

export type Faction = "veil" | "aegis" | "forge";
export type Style = "rush" | "screen" | "siege";
export type LabCard = CardData & { faction: Faction; style: Style };
export const catalog = factionCards as LabCard[];
export const sides = ["A", "B"] as const;
export const other = (side: PlayerId) => side === "A" ? "B" : "A";
export const rounds = 3;

export type Lab = {
  game: GameState;
  opening: Record<PlayerId, number>;
  points: Record<PlayerId, number>;
  hullAtStart: Record<PlayerId, number>;
  recap: { round: number; lossA: number; lossB: number; winner: PlayerId | null }[];
  finished: boolean;
  winner: PlayerId | null;
};

const hull = (game: GameState, side: PlayerId) => game.players[side].creatures
  .reduce((total, ship) => total + (ship.alive ? ship.hp : 0), 0);
export const operational = (game: GameState, side: PlayerId) =>
  game.players[side].creatures.filter((ship) => ship.alive);

export function cardRank(card: LabCard, style: Style) {
  const fit = Number(card.style === style) * 20;
  if (style === "rush") return fit + card.initiative;
  if (style === "screen") return fit + card.health + Number(Boolean(card.intercepts)) * 2;
  return fit + card.glory * 2 + card.dice.filter((die) => die === "magic").length;
}

export function buildLabDeck(faction: Faction, style: Style) {
  const ranked = [...catalog].sort((a, b) => cardRank(b, style) - cardRank(a, style));
  return [
    ...ranked.filter((card) => card.faction === faction).slice(0, 7),
    ...ranked.filter((card) => card.faction !== faction).slice(0, 3),
  ];
}

export function startLab(decks: Record<PlayerId, CardData[]>, seed: string, opening: Record<PlayerId, number>): Lab {
  const game = makeBattleFromDecks(decks, seed);
  return {
    game: { ...game, deployment: { ...game.deployment!, count: opening.A } },
    opening,
    points: { A: 0, B: 0 },
    hullAtStart: { A: 0, B: 0 },
    recap: [],
    finished: false,
    winner: null,
  };
}

export function deployLab(lab: Lab, selectedIds: string[]): Lab {
  const { game } = lab;
  const deployment = game.deployment;
  if (!deployment || !game.battle || lab.finished) return lab;
  const { playerId, wave } = deployment;
  if (wave === 0 && selectedIds.length !== deployment.count) return lab;
  if (wave > 0 && selectedIds.length > 1) return lab;
  if (new Set(selectedIds).size !== selectedIds.length ||
    selectedIds.some((id) => !game.players[playerId].hand.some((card) => card.id === id))) return lab;

  let next = confirmDeploymentSelection({
    ...game,
    deployment: { ...deployment, count: selectedIds.length, selectedIds },
  });
  if (playerId === "A" && next.deployment) {
    next = { ...next, deployment: { ...next.deployment, count: wave === 0 ? lab.opening.B : 1 } };
    return { ...lab, game: next };
  }
  if (next.phase === "battle" && next.battle) {
    if (wave > 0) {
      const pools = { ...next.battle.pools };
      for (const side of sides) {
        const kinds = ["attack", "defense", "magic"] as const;
        const supplyCount = lab.opening[side];
        const supplied = supplyCount >= kinds.length ? kinds : Array.from(
          { length: supplyCount }, (_, index) => kinds[(wave - 1 + index) % kinds.length],
        );
        pools[side] = [...pools[side], ...supplied.map((type): Die =>
          ({ id: `supply-${wave}-${side}-${type}`, type, value: 2 }))];
      }
      next = { ...next, battle: { ...next.battle, pools } };
    }
    return { ...lab, game: next, hullAtStart: { A: hull(next, "A"), B: hull(next, "B") } };
  }
  return { ...lab, game: next };
}

function settle(lab: Lab, next: GameState): Lab {
  const round = lab.game.battle!.round;
  const aliveA = operational(next, "A").length;
  const aliveB = operational(next, "B").length;
  const wiped = !aliveA || !aliveB;
  if (!wiped && next.phase === "battle" && next.battle?.round === round) return { ...lab, game: next };

  const lossA = Math.max(0, lab.hullAtStart.A - hull(next, "A"));
  const lossB = Math.max(0, lab.hullAtStart.B - hull(next, "B"));
  const control = lossB - lossA;
  const roundWinner = control === 0 ? null : control > 0 ? "A" : "B";
  const points = { ...lab.points };
  if (roundWinner) points[roundWinner]++;
  const finished = wiped || round >= rounds || next.phase === "finished";
  let winner: PlayerId | null = null;
  if (finished) {
    if (wiped && aliveA !== aliveB) winner = aliveA ? "A" : "B";
    else {
      const difference = points.A - points.B || score(next.players.A) - score(next.players.B);
      winner = difference ? (difference > 0 ? "A" : "B") : null;
    }
  }
  return { ...lab, game: next, points, finished, winner, recap: [...lab.recap, { round, lossA, lossB, winner: roundWinner }] };
}

export const activeShip = (lab: Lab) => lab.finished ? null : getCreature(lab.game.players, lab.game.battle?.activeCreatureId ?? null);

export function transferDie(lab: Lab, id: string, returning = false): Lab {
  const actor = activeShip(lab);
  const battle = lab.game.battle;
  if (!actor || !battle || lab.game.phase !== "battle") return lab;
  const reserve = battle.pools[actor.owner];
  const die = (returning ? actor.attached : reserve).find((item) => item.id === id);
  if (!die) return lab;
  const attached = returning ? actor.attached.filter((item) => item.id !== id) : [...actor.attached, die];
  const pools = { ...battle.pools, [actor.owner]: returning ? [...reserve, die] : reserve.filter((item) => item.id !== id) };
  return { ...lab, game: { ...lab.game, players: updateCreature(lab.game.players, actor.id, (ship) => ({ ...ship, attached })), battle: { ...battle, pools } } };
}

export function targetsFor(lab: Lab, actor: Creature, ability: Ability): (Creature | null)[] {
  const aim = ability.effects.find((effect) => effect.type === "damage" || effect.type === "heal");
  const live = livingCreatures(lab.game.players);
  if (aim) return live.filter((ship) => canTarget(aim, actor, ship));
  if (ability.effects.some((effect) => ["decrease_target_die", "return_target_die_to_pool"].includes(effect.type))) {
    return live.filter((ship) => ship.owner !== actor.owner);
  }
  return [null];
}

export function playAbility(lab: Lab, abilityId: string, targetId: string | null): Lab {
  const actor = activeShip(lab);
  const ability = actor?.card.abilities.find(({ id }) => id === abilityId);
  if (!actor || !ability || !findPayment(actor.attached, ability.cost)) return lab;
  if (!targetsFor(lab, actor, ability).some((target) => (target?.id ?? null) === targetId)) return lab;
  return settle(lab, resolveAbility(lab.game, ability, targetId, { interceptLethalHit: true }));
}

export function passLab(lab: Lab) {
  return activeShip(lab) ? settle(lab, advanceActivation(lab.game)) : lab;
}

export function autoDeploy(lab: Lab, style: Style) {
  const deployment = lab.game.deployment;
  if (!deployment) return lab;
  const { playerId, count } = deployment;
  const ranked = [...lab.game.players[playerId].hand] as LabCard[];
  ranked.sort((a, b) => cardRank(b, style) - cardRank(a, style));
  return deployLab(lab, ranked.slice(0, count).map(({ id }) => id));
}
