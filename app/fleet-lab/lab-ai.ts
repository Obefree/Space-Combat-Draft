import { findPayment, score } from "../combat-engine.ts";
import type { PlayerId } from "../combat-engine.ts";
import { activeShip, operational, other, passLab, playAbility, targetsFor, transferDie } from "./lab-rules.ts";
import type { Lab, Style } from "./lab-rules.ts";

type Candidate = { next: Lab; label: string };

function evaluate(lab: Lab, side: PlayerId, style: Style) {
  if (lab.finished) return lab.winner === null ? 0 : lab.winner === side ? 1000 : -1000;
  const enemy = other(side);
  const shipValue = (owner: PlayerId) => operational(lab.game, owner).reduce((sum, ship) =>
    sum + 2.7 + ship.hp * (style === "screen" ? 0.95 : 0.75) + ship.card.glory * 0.3, 0);
  const diceValue = (owner: PlayerId) => {
    const reserve = lab.game.battle?.pools[owner] ?? [];
    const charge = operational(lab.game, owner).flatMap((ship) => ship.attached);
    const value = [...reserve, ...charge].reduce((sum, die) => sum + 0.45 + die.value * 0.27, 0);
    return value * (style === "siege" ? 0.53 : 0.36);
  };
  return (lab.points[side] - lab.points[enemy]) * 10 +
    shipValue(side) - shipValue(enemy) + diceValue(side) - diceValue(enemy) +
    (score(lab.game.players[side]) - score(lab.game.players[enemy])) * 0.12;
}

function legalMoves(lab: Lab): Candidate[] {
  const actor = activeShip(lab);
  if (!actor || lab.game.phase !== "battle") return [];
  const reserve = lab.game.battle!.pools[actor.owner];
  const moves: Candidate[] = [{ next: passLab(lab), label: `${actor.card.name_ru} пропускает активацию.` }];
  for (const ability of actor.card.abilities) {
    const payment = findPayment([...actor.attached, ...reserve], ability.cost);
    if (!payment) continue;
    const charged = payment
      .filter((die) => reserve.some((item) => item.id === die.id))
      .reduce((state, die) => transferDie(state, die.id), lab);
    for (const target of targetsFor(charged, actor, ability)) {
      const next = playAbility(charged, ability.id, target?.id ?? null);
      if (next === charged) continue;
      moves.push({ next, label: `${actor.card.name_ru} · ${ability.name_ru}${target ? ` → ${target.card.name_ru}` : ""}` });
    }
  }
  return moves;
}

export function chooseLabMove(lab: Lab, style: Style, depth: 1 | 3 = 3): Candidate {
  const root = activeShip(lab)?.owner;
  if (!root) return { next: lab, label: "" };
  function ranked(state: Lab) {
    const sign = activeShip(state)?.owner === root ? 1 : -1;
    return legalMoves(state).map((move) => ({ ...move, value: evaluate(move.next, root!, style) }))
      .sort((a, b) => sign * (b.value - a.value));
  }
  function forecast(state: Lab, remaining: number): number {
    if (!remaining || state.finished || state.game.phase !== "battle") return evaluate(state, root!, style);
    const options = ranked(state).slice(0, 3);
    if (!options.length) return evaluate(state, root!, style);
    const scores = options.map(({ next }) => forecast(next, remaining - 1));
    return activeShip(state)?.owner === root ? Math.max(...scores) : Math.min(...scores);
  }
  const candidates = ranked(lab).slice(0, 5);
  if (!candidates.length) return { next: lab, label: "" };
  if (depth === 1) return candidates[0];
  return candidates.map((move) => ({
    ...move,
    value: 0.28 * move.value + 0.72 * forecast(move.next, depth - 1),
  })).sort((a, b) => b.value - a.value)[0];
}
