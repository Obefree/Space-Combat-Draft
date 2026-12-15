import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  advanceActivation,
  cardsForRulesMode,
  confirmDeploymentSelection,
  findPayment,
  getCreature,
  livingCreatures,
  makeBattleFromDecks,
  makeRandomBattle,
  resolveAbility,
  score,
  updateCreature,
} from "../app/combat-engine.ts";
import { factionCards, factions } from "../app/fleet-lab/faction-cards.mjs";

const doctrines = [
  { name: "rush", priority: ["swift_blade", "huntress", "raider", "transmuter", "mercenary_captain"], kill: 4.2, offense: 1.2, repair: 0.65, economy: 0.28 },
  { name: "siege", priority: ["old_veteran", "mercenary_captain", "alchemist", "paladin", "bastion"], kill: 3.5, offense: 1.0, repair: 0.9, economy: 0.42 },
  { name: "screen", priority: ["bodyguard", "paladin", "bastion", "transmuter", "old_veteran"], kill: 3.1, offense: 1.0, repair: 1.35, economy: 0.43 },
];

const profiles = {
  baseline: {},
  screen: { interceptLethalHit: true },
  probe: { bladeDamage: 2 },
  combined: { interceptLethalHit: true, bladeDamage: 2 },
  tempo: { interceptLethalHit: true, resupply: true },
  objective: { interceptLethalHit: true, resupply: true, scoreControl: true },
  recovery: { interceptLethalHit: true, resupply: true, scoreControl: true, repairPressure: 0.5 },
};

const { values: args } = parseArgs({
  options: {
    seeds: { type: "string", default: "100" },
    prefix: { type: "string", default: "fleet-lab" },
    rounds: { type: "string" },
    profile: { type: "string", default: "all" },
    catalog: { type: "string", default: "classic" },
    match: { type: "string" },
    "deck-a": { type: "string" },
    "deck-b": { type: "string" },
    "list-cards": { type: "boolean", default: false },
    json: { type: "boolean", default: false },
  },
});
const seeds = Number(args.seeds);
if (!["classic", "factions"].includes(args.catalog)) throw new Error("--catalog must be classic or factions");
const factionMode = args.catalog === "factions";
const roundLimit = Number(args.rounds ?? (factionMode ? "3" : "6"));
if (!Number.isSafeInteger(seeds) || seeds < 1 || !Number.isSafeInteger(roundLimit) || roundLimit < 1) {
  throw new Error("--seeds and --rounds must be positive integers");
}
if (args.profile !== "all" && !Object.hasOwn(profiles, args.profile)) {
  throw new Error(`--profile must be all or one of ${Object.keys(profiles).join(", ")}`);
}
if (factionMode && ["probe", "combined"].includes(args.profile)) {
  throw new Error("probe and combined apply to the classic Blade card; use baseline, screen, tempo, objective or recovery");
}
if (args["list-cards"]) {
  console.log(JSON.stringify(factionCards, null, 2));
  process.exit(0);
}
if ((args["deck-a"] || args["deck-b"]) && (!args.match || !factionMode)) {
  throw new Error("--deck-a and --deck-b require --catalog factions and --match faction/style:faction/style");
}

const { cards: rawCards } = JSON.parse(await readFile(new URL("../public/cards.v0.3.json", import.meta.url), "utf8"));
const baseCards = cardsForRulesMode(rawCards, "full");
const otherSide = (side) => side === "A" ? "B" : "A";

function rankForStyle(card, doctrine) {
  if (card.style) {
    const styleFit = Number(card.style === doctrine.name) * 20;
    if (doctrine.name === "rush") return styleFit + card.initiative;
    if (doctrine.name === "screen") return styleFit + card.health + Number(card.intercepts) * 2;
    return styleFit + card.glory * 2 + card.dice.filter((die) => die === "magic").length;
  }
  const index = doctrine.priority.indexOf(card.id);
  return index === -1 ? 0 : doctrine.priority.length - index;
}

function factionDeck(faction, doctrine, requestedIds) {
  if (requestedIds) {
    const ids = requestedIds.split(",").map((id) => id.trim());
    const deck = ids.map((id) => factionCards.find((card) => card.id === id));
    if (deck.length !== 10 || new Set(ids).size !== 10 || deck.some((card) => !card)) {
      throw new Error("A custom deck needs 10 distinct card IDs from --list-cards");
    }
    if (deck.filter((card) => card.faction === faction).length < 7) {
      throw new Error(`A ${faction} deck needs at least seven home-faction cards`);
    }
    return deck;
  }
  const ranked = [...factionCards].sort((a, b) => rankForStyle(b, doctrine) - rankForStyle(a, doctrine));
  return [
    ...ranked.filter((card) => card.faction === faction).slice(0, 7),
    ...ranked.filter((card) => card.faction !== faction).slice(0, 3),
  ];
}

const contestants = factionMode
  ? Object.keys(factions).flatMap((faction) => doctrines.map((doctrine) => ({
      name: `${faction}/${doctrine.name}`, faction, doctrine, deck: factionDeck(faction, doctrine),
    })))
  : doctrines.map((doctrine) => ({ name: doctrine.name, doctrine }));

function selectedMatchups() {
  if (!args.match) return contestants.flatMap((left, index) =>
    contestants.slice(index).map((right) => [left, right]));
  const [a, b, ...extra] = args.match.split(":");
  const left = contestants.find((entry) => entry.name === a);
  const right = contestants.find((entry) => entry.name === b);
  if (!left || !right || extra.length) throw new Error(`--match accepts ${contestants.map(({ name }) => name).join(", ")} separated by a colon`);
  if (!args["deck-a"] && !args["deck-b"]) return [[left, right]];
  const customize = (entry, key) => args[key]
    ? { ...entry, name: `${entry.name} (custom ${key.at(-1)})`, deck: factionDeck(entry.faction, entry.doctrine, args[key]) }
    : entry;
  return [[customize(left, "deck-a"), customize(right, "deck-b")]];
}
const matchups = selectedMatchups();

function cardsForProfile(profile) {
  if (!profile.bladeDamage) return baseCards;
  return baseCards.map((card) => card.id === "swift_blade" ? {
    ...card,
    abilities: card.abilities.map((ability) => ability.id === "first_strike" ? {
      ...ability,
      effects: ability.effects.map((effect) => effect.type === "damage" ? { ...effect, amount: profile.bladeDamage } : effect),
    } : ability),
  } : card);
}

function deploy(state, doctrine) {
  const { playerId, count } = state.deployment;
  const selectedIds = [...state.players[playerId].hand]
    .sort((a, b) => rankForStyle(b, doctrine) - rankForStyle(a, doctrine) || b.glory - a.glory)
    .slice(0, count)
    .map((card) => card.id);
  return confirmDeploymentSelection({ ...state, deployment: { ...state.deployment, selectedIds } });
}

function resupply(state) {
  const pools = { ...state.battle.pools };
  const round = state.battle.round;
  for (const side of ["A", "B"]) {
    pools[side] = [
      ...pools[side],
      ...["attack", "defense", "magic"].map((type) => ({ id: `supply-${side}-${round}-${type}`, type, value: 2 })),
    ];
  }
  return { ...state, battle: { ...state.battle, pools } };
}

function attachPayment(state, actor, payment) {
  const ids = new Set(payment.map((die) => die.id));
  const reserve = state.battle.pools[actor.owner];
  const toAttach = reserve.filter((die) => ids.has(die.id));
  return {
    ...state,
    players: updateCreature(state.players, actor.id, (ship) => ({ ...ship, attached: [...ship.attached, ...toAttach] })),
    battle: {
      ...state.battle,
      pools: { ...state.battle.pools, [actor.owner]: reserve.filter((die) => !ids.has(die.id)) },
    },
  };
}

function diceValue(state, side) {
  const reserve = state.battle.pools[side];
  const attached = state.players[side].creatures.flatMap((ship) => ship.attached);
  return [...reserve, ...attached].reduce((sum, die) => sum + 0.5 + die.value * 0.3, 0);
}

function rateMove(before, after, actor, doctrine) {
  let value = 0;
  const enemy = otherSide(actor.owner);
  for (const ship of livingCreatures(before.players)) {
    const result = getCreature(after.players, ship.id);
    const delta = result.hp - ship.hp;
    if (ship.owner === enemy) {
      value -= delta * doctrine.offense;
      if (!result.alive) value += doctrine.kill + ship.card.glory * 0.3 + Number(before.battle.queue.includes(ship.id));
    } else {
      value += delta * doctrine.repair;
      if (!result.alive) value -= doctrine.kill + ship.card.glory * 0.3;
    }
  }
  const ownDiceChange = diceValue(after, actor.owner) - diceValue(before, actor.owner);
  const enemyDiceChange = diceValue(after, enemy) - diceValue(before, enemy);
  return value + doctrine.economy * (ownDiceChange - enemyDiceChange);
}

function chooseMove(state, actor, doctrine, profile) {
  const available = [...actor.attached, ...state.battle.pools[actor.owner]];
  const targets = livingCreatures(state.players);
  let best = { state: advanceActivation(state), value: 0, ability: null };
  let payable = false;
  for (const ability of actor.card.abilities) {
    const payment = findPayment(available, ability.cost);
    if (!payment) continue;
    payable = true;
    const charged = attachPayment(state, actor, payment);
    for (const target of targets) {
      const result = resolveAbility(charged, ability, target.id, profile);
      const value = rateMove(state, result, actor, doctrine);
      if (value > best.value + 1e-8) best = { state: result, value, ability };
    }
  }
  return { ...best, payable };
}

function fight(cards, seed, sides, profile) {
  let state = factionMode
    ? makeBattleFromDecks({ A: sides.A.deck, B: sides.B.deck }, seed)
    : makeRandomBattle(cards, seed);
  const initialHands = { A: state.players.A.hand, B: state.players.B.hand };
  const cardsPlayed = {};
  const opened = new Set();
  let lastHpChange = 0;
  let suppliedRound = 1;
  let openingLeader = null;
  const control = { A: 0, B: 0 };
  const pressure = { A: 0, B: 0 };
  const stats = {
    earlyLoss: false, bladeEarlyLoss: false, healBeforeLoss: false,
    preTurnLoss: false, repairDenied: false, intercepts: 0,
    activations: 0, skips: 0, noPayment: 0,
  };
  while (state.phase !== "finished" && state.battle.round <= roundLimit) {
    if (state.phase === "deploy_select") {
      if (state.deployment.nextRound > roundLimit) break;
      state = deploy(state, sides[state.deployment.playerId].doctrine);
      continue;
    }
    if (profile.resupply && state.battle.round > suppliedRound) {
      state = resupply(state);
      suppliedRound = state.battle.round;
    }
    const actor = getCreature(state.players, state.battle.activeCreatureId);
    if (!actor) throw new Error(`Missing active ship in ${seed}`);
    const move = chooseMove(state, actor, sides[actor.owner].doctrine, profile);
    stats.activations++;
    if (!move.ability) stats.skips++;
    if (!move.payable) stats.noPayment++;
    if (factionMode) {
      const played = cardsPlayed[actor.card.id] ??= { activations: 0, orders: {} };
      played.activations++;
      if (move.ability) {
        const id = move.ability.id;
        played.orders[id] = (played.orders[id] ?? 0) + 1;
      }
    }
    if (state.battle.round === 1) opened.add(actor.id);
    let lossThisMove = false;
    let healingThisMove = false;
    for (const ship of livingCreatures(state.players)) {
      const after = getCreature(move.state.players, ship.id);
      if (after.hp !== ship.hp) lastHpChange = state.battle.round;
      if (ship.owner !== actor.owner && after.hp < ship.hp) {
        pressure[actor.owner] += ship.hp - after.hp;
      }
      if (profile.repairPressure && ship.owner === actor.owner && after.hp > ship.hp) {
        pressure[actor.owner] += (after.hp - ship.hp) * profile.repairPressure;
      }
      if (!after.alive && state.battle.round === 1 && !opened.has(ship.id)) {
        stats.preTurnLoss = true;
        if (actor.card.id === "swift_blade") stats.bladeEarlyLoss = true;
        if (ship.card.abilities.some((ability) => ability.effects.some((effect) =>
          effect.type === "heal_two_allies" || (effect.type === "heal" && effect.amount >= 2)))) stats.repairDenied = true;
      }
      if (after.lastInterceptionRound !== ship.lastInterceptionRound) stats.intercepts++;
      lossThisMove ||= !after.alive;
      healingThisMove ||= after.hp > ship.hp;
    }
    if (state.battle.round === 1) {
      stats.healBeforeLoss ||= healingThisMove && !lossThisMove && !stats.earlyLoss;
      stats.earlyLoss ||= lossThisMove;
    }
    const roundEnded = move.state.phase !== "battle" || move.state.battle.round !== state.battle.round;
    if (roundEnded) {
      if (pressure.A > pressure.B) control.A++;
      if (pressure.B > pressure.A) control.B++;
      pressure.A = 0;
      pressure.B = 0;
      if (state.battle.round === 1) openingLeader = battleLeader(move.state, profile, control);
    }
    state = move.state;
  }
  const winner = battleLeader(state, profile, control);
  const capped = state.phase !== "finished";
  return {
    ...stats, winner, capped, comeback: Boolean(openingLeader && winner && openingLeader !== winner),
    noHpChangeInFinalRound: capped && lastHpChange < roundLimit,
    initialHands, finalPlayers: state.players, cardsPlayed,
  };
}

function battleLeader(state, profile, control) {
  if (profile.scoreControl && control.A !== control.B) return control.A > control.B ? "A" : "B";
  const a = score(state.players.A);
  const b = score(state.players.B);
  return a === b ? null : a > b ? "A" : "B";
}

function tallyCards(result, byId) {
  for (const side of ["A", "B"]) {
    const player = result.finalPlayers[side];
    for (const card of player.roster) byId[card.id].decked++;
    for (const card of result.initialHands[side]) byId[card.id].drawn++;
    for (const ship of player.creatures) {
      const entry = byId[ship.card.id];
      entry.deployed++;
      entry.survived += Number(ship.alive);
    }
  }
  for (const [id, played] of Object.entries(result.cardsPlayed)) {
    const entry = byId[id];
    entry.activations += played.activations;
    for (const [order, count] of Object.entries(played.orders)) entry.orders[order] += count;
  }
}

function runProfile(name, profile) {
  const cards = cardsForProfile(profile);
  const summary = { name, matches: 0, openingLoss: 0, lossBeforeFirstTurn: 0, bladeBeforeFirstTurn: 0,
    repairDenied: 0, healingBeforeFirstLoss: 0, intercepts: 0, activationSkips: 0, unaffordableActivations: 0,
    activations: 0, roundLimit: 0, noHpChangeInFinalRound: 0, comebacks: 0, sideAWins: 0, draws: 0 };
  const byId = Object.fromEntries(factionCards.map((card) => [card.id, {
    decked: 0, drawn: 0, deployed: 0, survived: 0, activations: 0,
    orders: Object.fromEntries(card.abilities.map(({ id }) => [id, 0])),
  }]));
  const matrix = [];
  for (const [left, right] of matchups) {
    const matchup = { left: left.name, right: right.name, leftWins: 0, rightWins: 0, draws: 0 };
    for (let seed = 0; seed < seeds; seed++) {
      for (const flip of left === right ? [false] : [false, true]) {
        const result = fight(cards, `${args.prefix}-${seed}`, {
          A: flip ? right : left, B: flip ? left : right,
        }, profile);
        summary.matches++;
        summary.openingLoss += Number(result.earlyLoss);
        summary.lossBeforeFirstTurn += Number(result.preTurnLoss);
        summary.bladeBeforeFirstTurn += Number(result.bladeEarlyLoss);
        summary.repairDenied += Number(result.repairDenied);
        summary.healingBeforeFirstLoss += Number(result.healBeforeLoss);
        summary.intercepts += result.intercepts;
        summary.activationSkips += result.skips;
        summary.unaffordableActivations += result.noPayment;
        summary.activations += result.activations;
        summary.roundLimit += Number(result.capped);
        summary.noHpChangeInFinalRound += Number(result.noHpChangeInFinalRound);
        summary.comebacks += Number(result.comeback);
        summary.sideAWins += Number(result.winner === "A");
        summary.draws += Number(result.winner === null);
        if (!result.winner) matchup.draws++;
        else if ((result.winner === "A") !== flip) matchup.leftWins++;
        else matchup.rightWins++;
        if (factionMode) tallyCards(result, byId);
      }
    }
    matrix.push(matchup);
  }
  return { summary, matrix, ...(factionMode ? { cards: byId } : {}) };
}

const catalogProfiles = factionMode ? ["baseline", "screen", "tempo", "objective", "recovery"] : ["baseline", "screen", "probe", "combined"];
const results = Object.entries(profiles)
  .filter(([name]) => args.profile === "all" ? catalogProfiles.includes(name) : name === args.profile)
  .map(([name, profile]) => runProfile(name, profile));
if (args.json) {
  console.log(JSON.stringify({ catalog: args.catalog, seeds, prefix: args.prefix, roundLimit, results }, null, 2));
} else {
  console.table(results.map(({ summary }) => summary));
  for (const { summary, matrix } of results) {
    console.log(summary.name);
    console.table(matrix);
  }
}
