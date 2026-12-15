import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { chooseLabMove } from "../app/fleet-lab/lab-ai.ts";
import { activeShip, autoDeploy, buildLabDeck, operational, sides, startLab } from "../app/fleet-lab/lab-rules.ts";

const { values } = parseArgs({ options: { seeds: { type: "string", default: "20" } } });
const seeds = Number(values.seeds);
if (!Number.isSafeInteger(seeds) || seeds < 1) throw new Error("--seeds must be a positive integer");
const factions = ["veil", "aegis", "forge"];
const styles = { veil: "rush", aegis: "screen", forge: "siege" };

function fight(faction, seed, opening, depths) {
  const style = styles[faction];
  const deck = buildLabDeck(faction, style);
  let lab = startLab({ A: deck, B: deck }, seed, opening);
  let steps = 0;
  while (!lab.finished) {
    const next = lab.game.deployment
      ? autoDeploy(lab, style)
      : chooseLabMove(lab, style, depths[activeShip(lab).owner]).next;
    assert.notEqual(next, lab, "a playtest must always advance");
    lab = next;
    assert.ok(++steps <= 30, "the three-round playtest must terminate");
    assert.ok(sides.every((side) => operational(lab.game, side).length <= opening[side] + 2));
  }
  const losses = Object.fromEntries(sides.map((side) => [side, lab.game.players[side].creatures
    .filter((ship) => !ship.alive).length]));
  return { winner: lab.winner, losses, points: lab.points, rounds: lab.recap.length };
}

const equal = { matches: 0, lossOnEitherSide: 0, bothLose: 0, close: 0, winsA: 0, winsB: 0, draws: 0 };
const uneven = { matches: 0, weakerLosesShip: 0, strongerLosesShip: 0, weakerWins: 0, strongerWins: 0, draws: 0 };
const overwhelming = { ...uneven };
const search = { matches: 0, deeperWins: 0, shallowWins: 0, draws: 0 };
for (const faction of factions) {
  for (let index = 0; index < seeds; index++) {
    const seed = `lab-${faction}-${index}`;
    const e = fight(faction, seed, { A: 3, B: 3 }, { A: 3, B: 3 });
    equal.matches++;
    equal.lossOnEitherSide += Number(Boolean(e.losses.A || e.losses.B));
    equal.bothLose += Number(Boolean(e.losses.A && e.losses.B));
    equal.close += Number(Math.abs(e.points.A - e.points.B) <= 1);
    equal.winsA += Number(e.winner === "A");
    equal.winsB += Number(e.winner === "B");
    equal.draws += Number(e.winner === null);
    for (const side of sides) {
      const other = side === "A" ? "B" : "A";
      for (const [size, stats] of [[2, uneven], [1, overwhelming]]) {
        const u = fight(faction, seed, { [side]: 3, [other]: size }, { A: 3, B: 3 });
        stats.matches++;
        stats.weakerLosesShip += Number(u.losses[other] > 0);
        stats.strongerLosesShip += Number(u.losses[side] > 0);
        stats.weakerWins += Number(u.winner === other);
        stats.strongerWins += Number(u.winner === side);
        stats.draws += Number(u.winner === null);
      }
      const ai = fight(faction, seed, { A: 3, B: 3 }, { [side]: 3, [other]: 1 });
      search.matches++;
      search.deeperWins += Number(ai.winner === side);
      search.shallowWins += Number(ai.winner === other);
      search.draws += Number(ai.winner === null);
    }
  }
}
console.log(JSON.stringify({ seeds, equal, uneven, overwhelming, search }, null, 2));
