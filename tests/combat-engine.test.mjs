import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  cardsForRulesMode,
  confirmDeploymentSelection,
  findPayment,
  getCreature,
  makeBattleFromDecks,
  makeRandomBattle,
  resolveAbility,
  updateCreature,
} from "../app/combat-engine.ts";
import { factionCards, factions } from "../app/fleet-lab/faction-cards.mjs";
import { activeShip, autoDeploy, buildLabDeck, deployLab, operational, passLab, playAbility, startLab, targetsFor } from "../app/fleet-lab/lab-rules.ts";

test("convoy raid applies damage and reports the theft or its absence in the same activation", () => {
  const decks = { A: buildLabDeck("veil", "rush"), B: buildLabDeck("aegis", "screen") };
  let lab = startLab(decks, "steal-live-0", { A: 3, B: 3 });
  lab = autoDeploy(deployLab(lab, ["veil-hook", "veil-shade", "veil-runner"]), "screen");
  const actor = activeShip(lab);
  assert.equal(actor.card.id, "veil-hook");
  const target = operational(lab.game, "B")[0];
  assert.ok(target.hp > 2);
  const stolen = { id: "reserve-two", type: "magic", value: 2 };
  const blocked = { id: "reserve-three", type: "attack", value: 3 };
  const players = updateCreature(lab.game.players, actor.id, (ship) => ({
    ...ship,
    attached: [{ id: "pay-red", type: "attack", value: 3 }, { id: "pay-blue", type: "defense", value: 2 }],
  }));
  for (const canSteal of [true, false]) {
    const pools = { ...lab.game.battle.pools, B: canSteal ? [stolen, blocked] : [blocked] };
    const game = { ...lab.game, players, battle: { ...lab.game.battle, pools } };
    const next = playAbility({ ...lab, game }, "raid", target.id);
    assert.equal(getCreature(next.game.players, target.id).hp, target.hp - 2);
    assert.deepEqual(next.game.battle.pools.B, [blocked]);
    assert.deepEqual(getCreature(next.game.players, actor.id).attached, canSteal ? [stolen] : []);
    const { name, effects } = next.game.battle.lastAbility;
    assert.equal(name, "Налёт на конвой");
    assert.equal(effects.length, 2);
    assert.match(effects[0], /получает 2 урона/);
    assert.match(effects[1], canSteal ? /крадёт .* из резерва/ : /нет куба/);
  }
});

test("stealing only takes eligible reserve dice, even when the target has charge", () => {
  let lab = startLab({ A: buildLabDeck("veil", "rush"), B: buildLabDeck("aegis", "screen") }, "reserve-theft", { A: 3, B: 3 });
  lab = autoDeploy(autoDeploy(lab, "rush"), "screen");
  const actor = activeShip(lab);
  const enemy = actor.owner === "A" ? "B" : "A";
  const target = operational(lab.game, enemy)[0];
  const stored = { id: "stored", type: "magic", value: 2 };
  const eligible = { id: "eligible", type: "defense", value: 1 };
  const blocked = { id: "blocked", type: "magic", value: 3 };
  let players = updateCreature(lab.game.players, actor.id, (ship) => ({
    ...ship, attached: [{ id: "payment", type: "attack", value: 2 }],
  }));
  players = updateCreature(players, target.id, (ship) => ({ ...ship, attached: [stored] }));
  const game = {
    ...lab.game, players,
    battle: { ...lab.game.battle, pools: { ...lab.game.battle.pools, [enemy]: [eligible, blocked] } },
  };
  const boarding = factionCards.find(({ id }) => id === "veil-hook").abilities[0];
  const ability = { ...boarding, effects: [{ type: "steal_enemy_die", count: 2, value_max: 2 }] };
  assert.deepEqual(targetsFor(lab, actor, ability), [null]);

  const result = resolveAbility(game, ability, target.id);
  assert.deepEqual(result.battle.pools[enemy], [blocked]);
  assert.deepEqual(getCreature(result.players, target.id).attached, [stored]);
  assert.deepEqual(getCreature(result.players, actor.id).attached, [eligible]);
});

test("both reinforcement waves add ships to a full starting fleet", () => {
  let lab = startLab({ A: buildLabDeck("aegis", "screen"), B: buildLabDeck("veil", "rush") }, "reinforcement-fixture", { A: 3, B: 3 });
  lab = autoDeploy(lab, "screen");
  lab = autoDeploy(lab, "rush");
  const initialIds = operational(lab.game, "A").map(({ id }) => id);

  for (const shipCount of [3, 4]) {
    for (let turn = 0; turn < shipCount * 2; turn++) lab = passLab(lab);
    assert.equal(lab.game.phase, "deploy_select");
    const incoming = lab.game.players.A.hand[0];
    lab = deployLab(lab, [incoming.id]);
    lab = autoDeploy(lab, "rush");
    assert.equal(operational(lab.game, "A").length, shipCount + 1);
    assert.equal(operational(lab.game, "B").length, shipCount + 1);
    assert.ok(initialIds.every((id) => getCreature(lab.game.players, id).alive));
  }
});

test("deals from each side's separate ten-card fleet in the faction lab", () => {
  assert.equal(new Set(factionCards.map((card) => card.id)).size, 27);
  for (const faction of Object.keys(factions)) {
    for (const style of ["rush", "screen", "siege"]) {
      assert.equal(factionCards.filter((card) => card.faction === faction && card.style === style).length, 3);
    }
  }
  const decks = { A: factionCards.slice(0, 10), B: factionCards.slice(-10) };
  const state = makeBattleFromDecks(decks, "faction-draw-test");
  for (const side of ["A", "B"]) {
    assert.deepEqual(state.players[side].roster, decks[side]);
    assert.equal(state.players[side].hand.length, 6);
    assert.ok(state.players[side].hand.every((card) => decks[side].includes(card)));
  }
  assert.throws(() => makeBattleFromDecks({ ...decks, A: decks.A.slice(1) }, "invalid-deck"), /10 distinct/);
});

test("keeps payment order and handles reserves with more than 31 dice", () => {
  const die = (id, type, value) => ({ id, type, value });
  const red = die("red", "attack", 2);
  const blue = die("blue", "defense", 2);
  const violet = die("violet", "magic", 3);
  const laterBlue = die("laterBlue", "defense", 2);
  const bigReserve = [red, blue, violet, laterBlue, ...Array.from({ length: 36 }, (_, i) => die(`extra${i}`, "magic", 1))];
  const mixedCost = { threshold: 4, requirements: { attack: 1, defense: 1 } };
  assert.deepEqual(findPayment(bigReserve, mixedCost), [red, blue]);
  assert.deepEqual(findPayment(bigReserve, { ...mixedCost, same_values: true, exact_dice: 2 }), [red, blue]);
  assert.equal(findPayment(bigReserve, { ...mixedCost, different_values: true, exact_dice: 2 }), undefined);
  assert.deepEqual(findPayment(bigReserve, { requirements: { magic: 1 }, exact_dice: 1 }), [bigReserve[4]]);
});

test("an escort can spend one reserve die before its own activation in the experiment", async () => {
  const raw = JSON.parse(await readFile(new URL("../public/cards.v0.3.json", import.meta.url), "utf8"));
  let state = makeRandomBattle(cardsForRulesMode(raw.cards, "full"), "escort-test-21");
  for (const selectedIds of [
    ["swift_blade", "alchemist", "mercenary_captain"],
    ["huntress", "bodyguard", "paladin"],
  ]) {
    state = confirmDeploymentSelection({ ...state, deployment: { ...state.deployment, selectedIds } });
  }
  const actor = getCreature(state.players, state.battle.activeCreatureId);
  const target = state.players.B.creatures.find((ship) => ship.card.id === "huntress");
  const escort = state.players.B.creatures.find((ship) => ship.card.id === "bodyguard");
  const hit = actor.card.abilities.find((ability) => ability.id === "first_strike");
  state.players = updateCreature(state.players, actor.id, (ship) => ({
    ...ship,
    attached: [{ id: "test-a", type: "attack", value: 2 }, { id: "test-m", type: "magic", value: 2 }],
  }));
  state.battle.pools.B = [{ id: "test-d", type: "defense", value: 1 }];
  assert.equal(getCreature(resolveAbility(state, hit, target.id).players, target.id).alive, false);

  const intercepted = resolveAbility(state, hit, target.id, { interceptLethalHit: true });
  assert.equal(getCreature(intercepted.players, target.id).hp, target.hp);
  assert.equal(getCreature(intercepted.players, escort.id).hp, escort.hp - 3);
  assert.equal(getCreature(intercepted.players, escort.id).lastInterceptionRound, 1);
  assert.deepEqual(intercepted.battle.pools.B, []);
  assert.ok(intercepted.battle.queue.includes(escort.id));
});
