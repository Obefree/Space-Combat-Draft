type PlayerId = "A" | "B";
type Phase = "loading" | "deploy_select" | "battle" | "finished";
type RulesMode = "full" | "light";
type DieType = "attack" | "defense" | "magic";

type Cost = {
  threshold?: number;
  requirements?: Partial<Record<DieType | "any", number>>;
  exact_dice?: number;
  same_values?: boolean;
  different_values?: boolean;
};

type Effect = {
  type: string;
  amount?: number;
  target?: string;
  die_type?: DieType;
  condition?: string;
  bonus_amount?: number;
  override_amount?: number;
  min?: number;
  max?: number;
  value_max?: number;
  count?: number;
};

type Ability = {
  id: string;
  name_ru: string;
  text_ru: string;
  cost: Cost;
  effects: Effect[];
};

type CardData = {
  id: string;
  name_ru: string;
  initiative: number;
  health: number;
  glory: number;
  dice: DieType[];
  abilities: Ability[];
  art?: string;
  intercepts?: boolean;
};

type Die = {
  id: string;
  type: DieType;
  value: number;
};


type DieLocation =
  | { kind: "pool"; die: Die; playerId: PlayerId }
  | { kind: "creature"; die: Die; creatureId: string; owner: PlayerId };

type Creature = {
  id: string;
  owner: PlayerId;
  card: CardData;
  hp: number;
  attached: Die[];
  alive: boolean;
  lastInterceptionRound?: number;
};

type CombatExperiment = { interceptLethalHit?: boolean };

type Player = {
  id: PlayerId;
  name: string;
  roster: CardData[];
  hand: CardData[];
  creatures: Creature[];
};

type AbilityResult = { name: string; effects: string[] };

type BattleState = {
  round: number;
  reinforcementWave: number;
  queue: string[];
  activeCreatureId: string | null;
  needsDie: boolean;
  pools: Record<PlayerId, Die[]>;
  selectedTargetId: string | null;
  lastAbility?: AbilityResult;
  log: string[];
};

type GameState = {
  phase: Phase;
  seedText: string;
  rng: number;
  allCards: CardData[];
  players: Record<PlayerId, Player>;
  deployment: DeploymentState | null;
  battle: BattleState | null;
  nextCreatureNumber: number;
  nextDieNumber: number;
};

type DeploymentState = {
  playerId: PlayerId;
  count: number;
  wave: number;
  nextRound: number;
  selectedIds: string[];
};

const DIE_FACE_VALUES = [1, 1, 2, 2, 3, 3];
const PLAYER_DECK_SIZE = 10;
const OPENING_CARDS_PER_PLAYER = 3;
const REINFORCEMENT_ROUNDS = 2;
const REINFORCEMENTS_PER_ROUND = 1;
const BATTLE_HAND_SIZE = 6;
const DEFAULT_SEED_TEXT = "playtest-01";

type SpaceCardTheme = Partial<Pick<CardData, "initiative" | "health" | "glory" | "dice">> & {
  name_ru: string;
  abilities: Record<string, Partial<Pick<Ability, "name_ru" | "text_ru" | "cost" | "effects">>>;
};

const SPACE_CARD_THEME_BY_ID: Record<string, SpaceCardTheme> = {
  alchemist: {
    name_ru: "Реакторная лаборатория",
    initiative: 5,
    health: 4,
    glory: 3,
    dice: ["magic", "magic", "magic", "defense"],
    abilities: {
      tuning: {
        name_ru: "Разгон контура",
        text_ru: "✦2: добавь ✦2 на заряд этого корабля.",
        cost: { threshold: 2, requirements: { magic: 1 } },
        effects: [{ type: "gain_die", die_type: "magic", amount: 2 }],
      },
      catalyst: {
        name_ru: "Переплавка заряда",
        text_ru: "✦+🛡4: измени свой худший заряд на +1, максимум до 3.",
        cost: { threshold: 4, requirements: { magic: 1, defense: 1 } },
        effects: [{ type: "increase_target_ally_die", amount: 1, max: 3 }],
      },
    },
  },
  bastion: {
    name_ru: "Бастион-накопитель",
    initiative: 1,
    health: 9,
    glory: 5,
    dice: ["defense", "defense", "defense", "magic"],
    abilities: {
      fortify: {
        name_ru: "Зарядить батареи",
        text_ru: "🛡2: добавь 🛡2 на заряд этого корабля.",
        cost: { threshold: 2, requirements: { defense: 1 } },
        effects: [{ type: "gain_die", die_type: "defense", amount: 2 }],
      },
      shelter: {
        name_ru: "Грави-щит эскадры",
        text_ru: "🛡+✦5: два союзных корабля восстанавливают по 2 HP.",
        cost: { threshold: 5, requirements: { defense: 1, magic: 1 } },
        effects: [{ type: "heal_two_allies", amount: 2 }],
      },
    },
  },
  bodyguard: {
    name_ru: "Эскорт перехвата",
    initiative: 7,
    health: 5,
    glory: 2,
    dice: ["defense", "defense", "attack"],
    abilities: {
      cover: {
        name_ru: "Закрыть сектор",
        text_ru: "🛡2: союзник лечит 2 HP, Эскорт получает 1 самоурон.",
        cost: { threshold: 2, requirements: { defense: 1 } },
        effects: [
          { type: "heal", amount: 2, target: "ally_other" },
          { type: "self_damage", amount: 1 },
        ],
      },
      counter: {
        name_ru: "Перехват ракеты",
        text_ru: "🛡+⚔4: нанеси 1 урон и укради куб значения 2 или ниже из резерва врага.",
        cost: { threshold: 4, requirements: { defense: 1, attack: 1 } },
        effects: [
          { type: "damage", amount: 1, target: "enemy" },
          { type: "steal_enemy_die", value_max: 2, count: 1 },
        ],
      },
    },
  },
  huntress: {
    name_ru: "Снайперский фрегат",
    initiative: 8,
    health: 3,
    glory: 3,
    dice: ["attack", "attack", "attack", "magic"],
    abilities: {
      finish: {
        name_ru: "Маркер уязвимости",
        text_ru: "⚔2: нанеси 1 урон, либо 3 уже повреждённой цели.",
        cost: { threshold: 2, requirements: { attack: 1 } },
        effects: [{ type: "damage", amount: 1, target: "enemy", bonus_amount: 2, condition: "target_damaged" }],
      },
      precise_shot: {
        name_ru: "Игла через броню",
        text_ru: "Сбрось два ⚔ разных значений суммой 4+: нанеси 4 урона повреждённой цели.",
        cost: { threshold: 4, requirements: { attack: 2 }, exact_dice: 2, different_values: true },
        effects: [{ type: "damage", amount: 4, target: "enemy", condition: "target_damaged" }],
      },
    },
  },
  mercenary_captain: {
    name_ru: "Командный крейсер",
    initiative: 4,
    health: 6,
    glory: 4,
    dice: ["attack", "defense", "magic", "magic"],
    abilities: {
      attack_order: {
        name_ru: "Скоординированный залп",
        text_ru: "⚔2: нанеси 1 урон и добавь ⚔1 на заряд этого корабля.",
        cost: { threshold: 2, requirements: { attack: 1 } },
        effects: [
          { type: "damage", amount: 1, target: "enemy" },
          { type: "gain_die", die_type: "attack", amount: 1 },
        ],
      },
      coordination: {
        name_ru: "Приказ на прорыв",
        text_ru: "⚔+✦4: нанеси 2 урона и увеличь свой самый слабый заряд на 1.",
        cost: { threshold: 4, requirements: { attack: 1, magic: 1 } },
        effects: [
          { type: "damage", amount: 2, target: "enemy" },
          { type: "increase_target_ally_die", amount: 1, max: 3 },
        ],
      },
    },
  },
  old_veteran: {
    name_ru: "Осадный дредноут",
    initiative: 2,
    health: 7,
    glory: 5,
    dice: ["attack", "attack", "defense", "magic"],
    abilities: {
      measured_strike: {
        name_ru: "Тяжёлый борт",
        text_ru: "⚔3: нанеси 2 урона.",
        cost: { threshold: 3, requirements: { attack: 1 } },
        effects: [{ type: "damage", amount: 2, target: "enemy" }],
      },
      last_stand: {
        name_ru: "Осадный протокол",
        text_ru: "⚔+🛡+✦6: нанеси 6 урона врагу. Нужно копить заряд.",
        cost: { threshold: 6, requirements: { attack: 1, defense: 1, magic: 1 } },
        effects: [{ type: "damage", amount: 6, target: "enemy" }],
      },
    },
  },
  paladin: {
    name_ru: "Ремонтный крейсер",
    initiative: 3,
    health: 6,
    glory: 4,
    dice: ["defense", "defense", "defense", "attack"],
    abilities: {
      healing: {
        name_ru: "Ремонтные дроны",
        text_ru: "🛡2: восстанови 3 HP кораблю.",
        cost: { threshold: 2, requirements: { defense: 1 } },
        effects: [{ type: "heal", amount: 3, target: "ally" }],
      },
      smite: {
        name_ru: "Боевой ремонт",
        text_ru: "🛡+⚔4: нанеси 2 урона врагу и вылечи союзника на 2 HP.",
        cost: { threshold: 4, requirements: { defense: 1, attack: 1 } },
        effects: [
          { type: "damage", amount: 2, target: "enemy" },
          { type: "heal", amount: 2, target: "ally" },
        ],
      },
    },
  },
  raider: {
    name_ru: "Корсар-похититель",
    initiative: 7,
    health: 4,
    glory: 2,
    dice: ["attack", "attack", "defense"],
    abilities: {
      strike: {
        name_ru: "Абордажный крюк",
        text_ru: "⚔2: укради куб значения 2 или ниже из резерва врага.",
        cost: { threshold: 2, requirements: { attack: 1 } },
        effects: [{ type: "steal_enemy_die", value_max: 2, count: 1 }],
      },
      plunder: {
        name_ru: "Грабёж конвоя",
        text_ru: "⚔+🛡4: нанеси 2 урона и укради до 2 кубов значения 2 или ниже из резерва врага.",
        cost: { threshold: 4, requirements: { attack: 1, defense: 1 } },
        effects: [
          { type: "damage", amount: 2, target: "enemy" },
          { type: "steal_enemy_die", value_max: 2, count: 2 },
        ],
      },
    },
  },
  swift_blade: {
    name_ru: "Перехватчик «Клинок»",
    initiative: 9,
    health: 3,
    glory: 2,
    dice: ["attack", "attack", "attack", "magic"],
    abilities: {
      cut: {
        name_ru: "Первый контакт",
        text_ru: "⚔2: нанеси 1 урон и уменьши сильный куб врага на 1.",
        cost: { threshold: 2, requirements: { attack: 1 } },
        effects: [
          { type: "damage", amount: 1, target: "enemy" },
          { type: "decrease_target_die", amount: 1, min: 1 },
        ],
      },
      first_strike: {
        name_ru: "Пробой щита",
        text_ru: "⚔+✦4: нанеси 3 урона цели, если на ней нет заряда.",
        cost: { threshold: 4, requirements: { attack: 1, magic: 1 } },
        effects: [{ type: "damage", amount: 3, target: "enemy", condition: "target_has_no_dice" }],
      },
    },
  },
  transmuter: {
    name_ru: "Фазовый нарушитель",
    initiative: 6,
    health: 4,
    glory: 3,
    dice: ["magic", "magic", "attack", "defense"],
    abilities: {
      transmutation: {
        name_ru: "Глушение частоты",
        text_ru: "✦2: уменьши сильный куб врага на 1.",
        cost: { threshold: 2, requirements: { magic: 1 } },
        effects: [{ type: "decrease_target_die", amount: 1, min: 1 }],
      },
      mass_transmutation: {
        name_ru: "Разрыв построения",
        text_ru: "✦+🛡5: нанеси 1 урон всем вражеским кораблям и сбрось один вражеский куб 2 или ниже.",
        cost: { threshold: 5, requirements: { magic: 1, defense: 1 } },
        effects: [
          { type: "damage_all_enemies", amount: 1 },
          { type: "return_target_die_to_pool", value_max: 2 },
        ],
      },
    },
  },
};

const SYMMETRIC_DECK_CARD_IDS = [
  "swift_blade",
  "raider",
  "huntress",
  "mercenary_captain",
  "bastion",
  "bodyguard",
  "paladin",
  "alchemist",
  "transmuter",
  "old_veteran",
];

const DIE_META: Record<DieType, { icon: string; label: string }> = {
  attack: { icon: "⚔", label: "Атака" },
  defense: { icon: "🛡", label: "Защита" },
  magic: { icon: "✦", label: "Магия" },
};

const PLAYERS: Record<PlayerId, { name: string; short: string }> = {
  A: { name: "Игрок A", short: "A" },
  B: { name: "Игрок B", short: "B" },
};

const EMPTY_PLAYERS: Record<PlayerId, Player> = {
  A: {
    id: "A",
    name: PLAYERS.A.name,
    roster: [],
    hand: [],
    creatures: [],
  },
  B: {
    id: "B",
    name: PLAYERS.B.name,
    roster: [],
    hand: [],
    creatures: [],
  },
};

function hashSeed(seedText: string) {
  let hash = 2166136261;
  for (const char of seedText) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0 || 1;
}

function nextRandom(seed: number): [number, number] {
  let value = seed >>> 0;
  value += 0x6d2b79f5;
  let t = value;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, value >>> 0];
}

function shuffleWithSeed<T>(items: T[], seed: number): [T[], number] {
  const copy = [...items];
  let rng = seed;
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const [roll, next] = nextRandom(rng);
    rng = next;
    const swapIndex = Math.floor(roll * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return [copy, rng];
}

function initialState(): GameState {
  return {
    phase: "loading",
    seedText: DEFAULT_SEED_TEXT,
    rng: hashSeed(DEFAULT_SEED_TEXT),
    allCards: [],
    players: structuredClone(EMPTY_PLAYERS),
    deployment: null,
    battle: null,
    nextCreatureNumber: 1,
    nextDieNumber: 1,
  };
}


function buildSymmetricDeck(cards: CardData[]) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const selectedDeck = SYMMETRIC_DECK_CARD_IDS.flatMap((id) => {
    const card = byId.get(id);
    return card ? [card] : [];
  });

  return selectedDeck.length === PLAYER_DECK_SIZE
    ? selectedDeck
    : cards.slice(0, PLAYER_DECK_SIZE);
}

function makeRandomBattle(cards: CardData[], seedText: string): GameState {
  const baseDeck = buildSymmetricDeck(cards);
  return makeBattleFromDecks({ A: baseDeck, B: baseDeck }, seedText, cards);
}

function makeBattleFromDecks(
  decks: Record<PlayerId, CardData[]>,
  seedText: string,
  allCards = [...new Map([...decks.A, ...decks.B].map((card) => [card.id, card])).values()],
): GameState {
  for (const deck of Object.values(decks)) {
    if (deck.length !== PLAYER_DECK_SIZE || new Set(deck.map((card) => card.id)).size !== PLAYER_DECK_SIZE) {
      throw new Error(`Each fleet needs ${PLAYER_DECK_SIZE} distinct cards`);
    }
  }
  const [deckA, rngAfterA] = shuffleWithSeed(decks.A, hashSeed(seedText));
  const [deckB, rngAfterB] = shuffleWithSeed(decks.B, rngAfterA);
  const players = structuredClone(EMPTY_PLAYERS);

  players.A = {
    ...players.A,
    roster: decks.A,
    hand: deckA.slice(0, BATTLE_HAND_SIZE),
  };
  players.B = {
    ...players.B,
    roster: decks.B,
    hand: deckB.slice(0, BATTLE_HAND_SIZE),
  };

  return {
    ...initialState(),
    phase: "deploy_select",
    seedText,
    rng: rngAfterB,
    allCards,
    players,
    deployment: {
      playerId: "A",
      count: OPENING_CARDS_PER_PLAYER,
      wave: 0,
      nextRound: 1,
      selectedIds: [],
    },
    battle: {
      round: 1,
      reinforcementWave: 0,
      queue: [],
      activeCreatureId: null,
      needsDie: false,
      pools: emptyPools(),
      selectedTargetId: null,
      log: [
        "Каждый игрок получил 6 карт из своей колоды. Выберите стартовые 3 корабля.",
      ],
    },
  };
}

function sortInitiative(creatures: Creature[]) {
  return creatures
    .filter((creature) => creature.alive)
    .sort((left, right) => {
      if (right.card.initiative !== left.card.initiative) {
        return right.card.initiative - left.card.initiative;
      }
      if (left.card.glory !== right.card.glory) {
        return left.card.glory - right.card.glory;
      }
      if (left.owner !== right.owner) {
        return left.owner.localeCompare(right.owner);
      }
      return left.card.id.localeCompare(right.card.id);
    })
    .map((creature) => creature.id);
}

function allCreatures(players: Record<PlayerId, Player>) {
  return [...players.A.creatures, ...players.B.creatures];
}

function livingCreatures(players: Record<PlayerId, Player>) {
  return allCreatures(players).filter((creature) => creature.alive);
}

function score(player: Player) {
  return player.creatures
    .filter((creature) => creature.alive)
    .reduce((total, creature) => total + creature.card.glory, 0);
}

function rollDie(type: DieType, state: GameState): [Die, GameState] {
  const [roll, rng] = nextRandom(state.rng);
  const value = DIE_FACE_VALUES[Math.floor(roll * DIE_FACE_VALUES.length)];
  const die = {
    id: `d${state.nextDieNumber}`,
    type,
    value,
  };
  return [
    die,
    { ...state, rng, nextDieNumber: state.nextDieNumber + 1 },
  ];
}

function emptyPools(): Record<PlayerId, Die[]> {
  return { A: [], B: [] };
}

function clonePools(pools: Record<PlayerId, Die[]>): Record<PlayerId, Die[]> {
  return {
    A: [...pools.A],
    B: [...pools.B],
  };
}

function clonePlayers(players: Record<PlayerId, Player>): Record<PlayerId, Player> {
  return {
    A: {
      ...players.A,
      roster: [...players.A.roster],
      hand: [...players.A.hand],
      creatures: players.A.creatures.map((creature) => ({
        ...creature,
        attached: [...creature.attached],
      })),
    },
    B: {
      ...players.B,
      roster: [...players.B.roster],
      hand: [...players.B.hand],
      creatures: players.B.creatures.map((creature) => ({
        ...creature,
        attached: [...creature.attached],
      })),
    },
  };
}

function addDiceToCreature(
  players: Record<PlayerId, Player>,
  creatureId: string,
  dice: Die[],
) {
  if (!dice.length) return players;
  return updateCreature(players, creatureId, (creature) => ({
    ...creature,
    attached: [...creature.attached, ...dice],
  }));
}

function deployOneCreature(
  state: GameState,
  playerId: PlayerId,
  card: CardData,
  pools: Record<PlayerId, Die[]>,
): [Creature, GameState] {
  const creature: Creature = {
    id: `c${state.nextCreatureNumber}`,
    owner: playerId,
    card,
    hp: card.health,
    attached: [],
    alive: true,
  };
  let nextState = {
    ...state,
    nextCreatureNumber: state.nextCreatureNumber + 1,
  };

  for (const dieType of card.dice) {
    const [die, rolledState] = rollDie(dieType, nextState);
    nextState = rolledState;
    pools[playerId].push(die);
  }

  return [creature, nextState];
}

function confirmDeploymentSelection(state: GameState): GameState {
  if (!state.deployment || !state.battle) return state;
  const { playerId, count, selectedIds, wave, nextRound } = state.deployment;
  if (selectedIds.length !== count) return state;

  const players = clonePlayers(state.players);
  const player = players[playerId];
  const selectedCards = selectedIds
    .map((id) => player.hand.find((card) => card.id === id))
    .filter((card): card is CardData => Boolean(card));
  if (selectedCards.length !== count) return state;

  const selectedIdSet = new Set(selectedIds);
  const pools = clonePools(state.battle.pools);
  const log = [...state.battle.log];
  let nextState = state;

  for (const card of selectedCards) {
    const [creature, rolledState] = deployOneCreature(nextState, playerId, card, pools);
    nextState = rolledState;
    players[playerId].creatures.push(creature);
  }

  players[playerId] = {
    ...players[playerId],
    hand: player.hand.filter((card) => !selectedIdSet.has(card.id)),
  };
  log.unshift(
    `${PLAYERS[playerId].name} выводит ${selectedCards.length} корабля: ${selectedCards
      .map((card) => card.name_ru)
      .join(", ")}.`,
  );

  if (playerId === "A") {
    return {
      ...nextState,
      players,
      battle: {
        ...state.battle,
        pools,
        log: log.slice(0, 24),
      },
      deployment: {
        ...state.deployment,
        playerId: "B",
        selectedIds: [],
      },
    };
  }

  const queue = sortInitiative(allCreatures(players));
  const roundIntro =
    wave === 0
      ? "Бой начался: игроки сами выбрали стартовые 3 корабля, а кубы ушли в пулы владельцев."
      : `Раунд ${nextRound}: игроки сами выбрали подкрепления ${wave}/2.`;

  const battleState: BattleState = {
    ...state.battle,
    round: nextRound,
    reinforcementWave: wave,
    queue,
    activeCreatureId: queue[0] ?? null,
    needsDie: false,
    pools,
    selectedTargetId: null,
    log: [roundIntro, ...log].slice(0, 24),
  };

  if (queue.length === 0 || !bothSidesCanContinue(players)) {
    return finishGame({
      ...nextState,
      players,
      deployment: null,
      battle: battleState,
    });
  }

  return {
    ...nextState,
    phase: "battle",
    players,
    deployment: null,
    battle: battleState,
  };
}

function getCreature(players: Record<PlayerId, Player>, creatureId: string | null) {
  if (!creatureId) return null;
  return allCreatures(players).find((creature) => creature.id === creatureId) ?? null;
}

function updateCreature(
  players: Record<PlayerId, Player>,
  creatureId: string,
  updater: (creature: Creature) => Creature,
) {
  const nextPlayers = clonePlayers(players);
  for (const playerId of ["A", "B"] as PlayerId[]) {
    nextPlayers[playerId].creatures = nextPlayers[playerId].creatures.map((creature) =>
      creature.id === creatureId ? updater(creature) : creature,
    );
  }
  return nextPlayers;
}

function findPayment(dice: Die[], cost: Cost) {
  const { any = 0, ...byType } = cost.requirements ?? {};
  const requirements = Object.entries(byType);
  const exact = cost.exact_dice || undefined;
  const threshold = cost.threshold ?? 0;
  if (dice.length < Math.max(any, exact ?? 0)) return undefined;
  if (requirements.some(([type, count]) => dice.filter((die) => die.type === type).length < count)) {
    return undefined;
  }

  // Dice have positive values. Beyond this size, a valid payment can drop a
  // surplus die and still meet both the sum and the minimum counts.
  const maxSize = exact ?? Math.max(1, threshold, any, requirements.reduce((sum, [, count]) => sum + count, 0));
  const picks: number[] = [];
  const typeCounts = { attack: 0, defense: 0, magic: 0 };
  const faceCounts: number[] = [];
  let best: number[] | undefined;
  let bestSum = Infinity;

  function comesEarlier(left: number[], right: number[]) {
    // Preserve the original ascending subset-mask tie break without a 32-bit mask.
    for (let i = left.length - 1; i >= 0; i--) {
      if (left[i] !== right[i]) return left[i] < right[i];
    }
    return false;
  }

  function search(start: number, sum: number) {
    if (sum > bestSum || picks.length + dice.length - start < (exact ?? any)) return;
    const size = picks.length;
    if (size && size >= any && (!exact || size === exact) && sum >= threshold &&
      requirements.every(([type, count]) => typeCounts[type as DieType] >= count)) {
      if (!best || sum < bestSum || size < best.length ||
        (size === best.length && comesEarlier(picks, best))) {
        best = [...picks];
        bestSum = sum;
      }
      return;
    }
    if (size >= maxSize || sum === bestSum) return;

    // Equivalent dice at the same depth cannot beat the earlier index.
    const equivalent = new Set<string>();
    for (let index = start; index < dice.length; index++) {
      const die = dice[index];
      const key = `${die.type}:${die.value}`;
      if (equivalent.has(key) || sum + die.value > bestSum ||
        (cost.same_values && size > 0 && !faceCounts[die.value]) ||
        (cost.different_values && faceCounts[die.value])) continue;
      equivalent.add(key);
      typeCounts[die.type] += 1;
      faceCounts[die.value] = (faceCounts[die.value] ?? 0) + 1;
      picks.push(index);
      search(index + 1, sum + die.value);
      picks.pop();
      faceCounts[die.value] -= 1;
      typeCounts[die.type] -= 1;
    }
  }

  search(0, 0);
  return best?.map((index) => dice[index]);
}

function canTarget(
  effect: Effect,
  actor: Creature,
  target: Creature | null,
) {
  if (!target || !target.alive) return false;
  if (effect.target === "enemy" && target.owner === actor.owner) return false;
  if (effect.target?.startsWith("ally") && target.owner !== actor.owner) return false;
  if (effect.target === "ally_other" && target.id === actor.id) return false;
  if (effect.target === "self" && target.id !== actor.id) return false;
  if (effect.condition === "target_has_no_dice" && target.attached.length > 0) {
    return false;
  }
  if (effect.condition === "target_damaged" && target.hp >= target.card.health) {
    return false;
  }
  return true;
}

function damageAmount(
  effect: Effect,
  actor: Creature,
  target: Creature,
  spent: Die[],
) {
  if (effect.type === "damage_equal_spent_die_value") {
    return spent[0]?.value ?? 0;
  }

  let amount = effect.amount ?? 0;
  if (effect.condition === "target_damaged" && target.hp < target.card.health) {
    amount += effect.bonus_amount ?? 0;
  }
  if (effect.condition === "target_hp_lte_2" && target.hp <= 2) {
    amount = effect.override_amount ?? amount;
  }
  if (
    effect.condition === "target_has_die_value_1" &&
    target.attached.some((die) => die.value === 1)
  ) {
    amount += effect.bonus_amount ?? 0;
  }
  if (effect.condition === "self_full_hp" && actor.hp >= actor.card.health) {
    amount += effect.bonus_amount ?? 0;
  }
  return amount;
}

function chooseDefaultTarget(
  players: Record<PlayerId, Player>,
  actor: Creature,
  effect: Effect,
  preferredId: string | null,
) {
  const preferred = getCreature(players, preferredId);
  if (canTarget(effect, actor, preferred)) return preferred;

  const candidates = livingCreatures(players).filter((creature) =>
    canTarget(effect, actor, creature),
  );
  if (effect.type === "heal" || effect.type === "heal_two_allies") {
    return candidates.sort(
      (left, right) =>
        right.card.health - right.hp - (left.card.health - left.hp),
    )[0];
  }
  return candidates.sort((left, right) => left.hp - right.hp)[0];
}


function orderedBattleLine(players: Record<PlayerId, Player>) {
  return sortInitiative(allCreatures(players))
    .map((id) => getCreature(players, id))
    .filter((creature): creature is Creature => Boolean(creature));
}


function cleanupDeaths(players: Record<PlayerId, Player>, log: string[]) {
  const nextPlayers = clonePlayers(players);
  for (const playerId of ["A", "B"] as PlayerId[]) {
    nextPlayers[playerId].creatures = nextPlayers[playerId].creatures.map((creature) => {
      if (creature.alive && creature.hp <= 0) {
        log.push(`${creature.card.name_ru} (${PLAYERS[playerId].short}) погибает.`);
        return { ...creature, alive: false, hp: 0, attached: [] };
      }
      return creature;
    });
  }
  return nextPlayers;
}

function creatureDieLocations(players: Record<PlayerId, Player>, creatureId: string) {
  const creature = getCreature(players, creatureId);
  if (!creature) return [];
  return creature.attached.map(
    (die): DieLocation => ({
      kind: "creature",
      die,
      creatureId: creature.id,
      owner: creature.owner,
    }),
  );
}

function playerDieLocations(
  players: Record<PlayerId, Player>,
  pools: Record<PlayerId, Die[]>,
  playerId: PlayerId,
) {
  const poolLocations = pools[playerId].map(
    (die): DieLocation => ({ kind: "pool", die, playerId }),
  );
  const storedLocations = players[playerId].creatures
    .filter((creature) => creature.alive)
    .flatMap((creature) =>
      creature.attached.map(
        (die): DieLocation => ({
          kind: "creature",
          die,
          creatureId: creature.id,
          owner: creature.owner,
        }),
      ),
    );
  return [...poolLocations, ...storedLocations];
}

function bestLocationForValueDecrease(locations: DieLocation[], minValue: number) {
  return [...locations]
    .filter((location) => location.die.value > minValue)
    .sort((left, right) => {
      if (right.die.value !== left.die.value) return right.die.value - left.die.value;
      return left.die.id.localeCompare(right.die.id);
    })[0];
}

function bestLocationForValueIncrease(locations: DieLocation[], maxValue: number) {
  return [...locations]
    .filter((location) => location.die.value < maxValue)
    .sort((left, right) => {
      if (left.die.value !== right.die.value) return left.die.value - right.die.value;
      return left.die.id.localeCompare(right.die.id);
    })[0];
}

function bestLocationForReturn(locations: DieLocation[], valueMax: number) {
  return [...locations]
    .filter((location) => location.die.value <= valueMax)
    .sort((left, right) => {
      if (right.die.value !== left.die.value) return right.die.value - left.die.value;
      return left.die.id.localeCompare(right.die.id);
    })[0];
}

function removeDieLocation(
  players: Record<PlayerId, Player>,
  pools: Record<PlayerId, Die[]>,
  location: DieLocation,
) {
  if (location.kind === "pool") {
    removePoolDice(pools, location.playerId, new Set([location.die.id]));
    return players;
  }

  return updateCreature(players, location.creatureId, (creature) => ({
    ...creature,
    attached: creature.attached.filter((die) => die.id !== location.die.id),
  }));
}

function updateDieLocation(
  players: Record<PlayerId, Player>,
  pools: Record<PlayerId, Die[]>,
  location: DieLocation,
  updater: (die: Die) => Die,
) {
  if (location.kind === "pool") {
    updatePoolDie(pools, location.playerId, location.die.id, updater);
    return players;
  }

  return updateCreature(players, location.creatureId, (creature) => ({
    ...creature,
    attached: creature.attached.map((die) =>
      die.id === location.die.id ? updater(die) : die,
    ),
  }));
}

function updatePoolDie(
  pools: Record<PlayerId, Die[]>,
  playerId: PlayerId,
  dieId: string,
  updater: (die: Die) => Die,
) {
  pools[playerId] = pools[playerId].map((die) =>
    die.id === dieId ? updater(die) : die,
  );
}

function removePoolDice(
  pools: Record<PlayerId, Die[]>,
  playerId: PlayerId,
  dieIds: Set<string>,
) {
  pools[playerId] = pools[playerId].filter((die) => !dieIds.has(die.id));
}

function resolveAbility(
  state: GameState,
  ability: Ability,
  explicitTargetId?: string | null,
  experiment?: CombatExperiment,
): GameState {
  if (!state.battle?.activeCreatureId) return state;
  const pools = clonePools(state.battle.pools);
  let players = clonePlayers(state.players);
  const actor = getCreature(players, state.battle.activeCreatureId);
  if (!actor || !actor.alive) return state;

  const payment = findPayment(actor.attached, ability.cost);
  if (!payment) return state;

  const spentIds = new Set(payment.map((die) => die.id));
  players = updateCreature(players, actor.id, (creature) => ({
    ...creature,
    attached: creature.attached.filter((die) => !spentIds.has(die.id)),
  }));
  let nextDieNumber = state.nextDieNumber;
  const actorAfterPayment = getCreature(players, actor.id) ?? actor;
  const log: string[] = [];
  const preferredTargetId = explicitTargetId ?? state.battle.selectedTargetId;

  for (const effect of ability.effects) {
    if (effect.type === "adjust_own_die") {
      const min = effect.min ?? 1;
      const max = effect.max ?? 3;
      const amount = effect.amount ?? 1;
      const ownCharge = creatureDieLocations(players, actor.id);
      const dieToAdjust =
        bestLocationForValueIncrease(ownCharge, max) ??
        bestLocationForValueDecrease(ownCharge, min);
      if (!dieToAdjust) {
        log.unshift("На заряде корабля нет куба, который можно изменить.");
        continue;
      }
      const nextValue =
        dieToAdjust.die.value < max
          ? Math.min(max, dieToAdjust.die.value + amount)
          : Math.max(min, dieToAdjust.die.value - amount);
      players = updateDieLocation(players, pools, dieToAdjust, (die) => ({
        ...die,
        value: nextValue,
      }));
      log.unshift(
        `${actor.card.name_ru}: ${DIE_META[dieToAdjust.die.type].icon}${dieToAdjust.die.value} → ${DIE_META[dieToAdjust.die.type].icon}${nextValue}.`,
      );
      continue;
    }

    if (effect.type === "adjust_pool_die") {
      const min = effect.min ?? 1;
      const max = effect.max ?? 3;
      const amount = effect.amount ?? 1;
      const ownDice = playerDieLocations(players, pools, actor.owner);
      const dieToAdjust =
        bestLocationForValueIncrease(ownDice, max) ??
        bestLocationForValueDecrease(ownDice, min);
      if (!dieToAdjust) {
        log.unshift("У игрока нет куба, который можно изменить.");
        continue;
      }
      const nextValue =
        dieToAdjust.die.value < max
          ? Math.min(max, dieToAdjust.die.value + amount)
          : Math.max(min, dieToAdjust.die.value - amount);
      players = updateDieLocation(players, pools, dieToAdjust, (die) => ({
        ...die,
        value: nextValue,
      }));
      log.unshift(
        `${PLAYERS[actor.owner].name}: ${DIE_META[dieToAdjust.die.type].icon}${dieToAdjust.die.value} → ${DIE_META[dieToAdjust.die.type].icon}${nextValue}.`,
      );
      continue;
    }

    if (effect.type === "decrease_target_die") {
      const min = effect.min ?? 1;
      const amount = effect.amount ?? 1;
      const enemyId: PlayerId = actor.owner === "A" ? "B" : "A";
      const preferredTarget = getCreature(players, preferredTargetId ?? null);
      const preferredDice =
        preferredTarget?.owner === enemyId ? creatureDieLocations(players, preferredTarget.id) : [];
      const dieToDecrease =
        bestLocationForValueDecrease(preferredDice, min) ??
        bestLocationForValueDecrease(playerDieLocations(players, pools, enemyId), min);
      if (!dieToDecrease) {
        log.unshift("У врага нет куба, который можно уменьшить.");
        continue;
      }
      const nextValue = Math.max(min, dieToDecrease.die.value - amount);
      players = updateDieLocation(players, pools, dieToDecrease, (die) => ({
        ...die,
        value: nextValue,
      }));
      log.unshift(
        `${PLAYERS[enemyId].name}: ${DIE_META[dieToDecrease.die.type].icon}${dieToDecrease.die.value} → ${DIE_META[dieToDecrease.die.type].icon}${nextValue}.`,
      );
      continue;
    }

    if (effect.type === "increase_target_ally_die") {
      const max = effect.max ?? 3;
      const amount = effect.amount ?? 1;
      const ownCharge = creatureDieLocations(players, actor.id);
      const dieToIncrease =
        bestLocationForValueIncrease(ownCharge, max) ??
        bestLocationForValueIncrease(playerDieLocations(players, pools, actor.owner), max);
      if (!dieToIncrease) {
        log.unshift("У игрока нет куба, который можно увеличить.");
        continue;
      }
      const nextValue = Math.min(max, dieToIncrease.die.value + amount);
      players = updateDieLocation(players, pools, dieToIncrease, (die) => ({
        ...die,
        value: nextValue,
      }));
      log.unshift(
        `${PLAYERS[actor.owner].name}: ${DIE_META[dieToIncrease.die.type].icon}${dieToIncrease.die.value} → ${DIE_META[dieToIncrease.die.type].icon}${nextValue}.`,
      );
      continue;
    }

    if (effect.type === "return_target_die_to_pool") {
      const valueMax = effect.value_max ?? 3;
      const enemyId: PlayerId = actor.owner === "A" ? "B" : "A";
      const preferredTarget = getCreature(players, preferredTargetId ?? null);
      const preferredDice =
        preferredTarget?.owner === enemyId ? creatureDieLocations(players, preferredTarget.id) : [];
      const dieToReturn =
        bestLocationForReturn(preferredDice, valueMax) ??
        bestLocationForReturn(playerDieLocations(players, pools, enemyId), valueMax);
      if (!dieToReturn) {
        log.unshift(`У врага нет куба значения ${valueMax} или ниже для сброса.`);
        continue;
      }
      players = removeDieLocation(players, pools, dieToReturn);
      log.unshift(
        `${PLAYERS[enemyId].name} сбрасывает ${DIE_META[dieToReturn.die.type].icon}${dieToReturn.die.value}.`,
      );
      continue;
    }

    if (effect.type === "gain_die") {
      const dieType = effect.die_type ?? "magic";
      const value = Math.min(3, Math.max(1, effect.amount ?? 1));
      const die: Die = {
        id: `d${nextDieNumber}`,
        type: dieType,
        value,
      };
      nextDieNumber += 1;
      players = addDiceToCreature(players, actor.id, [die]);
      log.unshift(`${actor.card.name_ru} получает дополнительный заряд ${DIE_META[dieType].icon}${value}.`);
      continue;
    }

    if (effect.type === "steal_enemy_die") {
      const valueMax = effect.value_max ?? 3;
      const count = effect.count ?? 1;
      const enemyId: PlayerId = actor.owner === "A" ? "B" : "A";
      for (let index = 0; index < count; index += 1) {
        const reserveDice = pools[enemyId].map(
          (die): DieLocation => ({ kind: "pool", die, playerId: enemyId }),
        );
        const dieToSteal = bestLocationForReturn(reserveDice, valueMax);
        if (!dieToSteal) {
          log.unshift(`В резерве врага нет куба значения ${valueMax} или ниже для кражи.`);
          break;
        }
        players = removeDieLocation(players, pools, dieToSteal);
        players = addDiceToCreature(players, actor.id, [dieToSteal.die]);
        log.unshift(
          `${actor.card.name_ru} крадёт ${DIE_META[dieToSteal.die.type].icon}${dieToSteal.die.value} из резерва ${PLAYERS[enemyId].short} на свой заряд.`,
        );
      }
      continue;
    }

    if (effect.type === "move_own_die_to_ally") {
      log.unshift("Кубы уже находятся в общем пуле игрока — перенос между союзниками не нужен.");
      continue;
    }

    if (effect.type === "damage_all_enemies") {
      const amount = effect.amount ?? 0;
      const targets = livingCreatures(players).filter((creature) => creature.owner !== actor.owner);
      if (!targets.length) {
        log.unshift("Нет вражеских целей для массового урона — эффект пропущен.");
        continue;
      }
      for (const target of targets) {
        players = updateCreature(players, target.id, (creature) => ({
          ...creature,
          hp: Math.max(0, creature.hp - amount),
        }));
      }
      log.unshift(`Все вражеские корабли получают ${amount} урона.`);
      players = cleanupDeaths(players, log);
      continue;
    }

    if (effect.type === "damage" || effect.type === "damage_equal_spent_die_value") {
      let target = chooseDefaultTarget(
        players,
        actorAfterPayment,
        effect,
        preferredTargetId ?? null,
      );
      if (!target) {
        log.unshift("Нет легальной цели для урона — эффект пропущен.");
        continue;
      }
      const amount = damageAmount(effect, actorAfterPayment, target, payment);
      if (experiment?.interceptLethalHit && target.owner !== actor.owner && amount >= target.hp) {
        const threatened = target;
        const round = state.battle.round;
        const escort = players[threatened.owner].creatures.find((ship) =>
          ship.id !== threatened.id && ship.alive && (ship.card.intercepts || ship.card.id === "bodyguard") &&
          ship.hp > amount && ship.lastInterceptionRound !== round,
        );
        const shield = escort && findPayment(pools[threatened.owner], { requirements: { defense: 1 }, exact_dice: 1 });
        if (escort && shield) {
          pools[threatened.owner] = pools[threatened.owner].filter((die) => die.id !== shield[0].id);
          players = updateCreature(players, escort.id, (ship) => ({ ...ship, lastInterceptionRound: round }));
          log.unshift(`${escort.card.name_ru} перехватывает удар за ${formatDiceList(shield)}.`);
          target = escort;
        }
      }
      players = updateCreature(players, target.id, (creature) => ({
        ...creature,
        hp: Math.max(0, creature.hp - amount),
      }));
      log.unshift(`${target.card.name_ru} получает ${amount} урона.`);
      players = cleanupDeaths(players, log);
      continue;
    }

    if (effect.type === "heal") {
      const target = chooseDefaultTarget(
        players,
        actorAfterPayment,
        effect,
        preferredTargetId ?? null,
      );
      if (!target) {
        log.unshift("Нет легальной цели для лечения — эффект пропущен.");
        continue;
      }
      const amount = effect.amount ?? 0;
      players = updateCreature(players, target.id, (creature) => ({
        ...creature,
        hp: Math.min(creature.card.health, creature.hp + amount),
      }));
      log.unshift(`${target.card.name_ru} лечится на ${amount}.`);
      continue;
    }

    if (effect.type === "self_damage") {
      const amount = effect.amount ?? 0;
      players = updateCreature(players, actor.id, (creature) => ({
        ...creature,
        hp: Math.max(0, creature.hp - amount),
      }));
      log.unshift(`${actor.card.name_ru} получает ${amount} самоурона.`);
      players = cleanupDeaths(players, log);
      continue;
    }

    if (effect.type === "heal_two_allies") {
      const amount = effect.amount ?? 1;
      const targets = livingCreatures(players)
        .filter((creature) => creature.owner === actor.owner)
        .sort(
          (left, right) =>
            right.card.health - right.hp - (left.card.health - left.hp),
        )
        .slice(0, 2);
      for (const target of targets) {
        players = updateCreature(players, target.id, (creature) => ({
          ...creature,
          hp: Math.min(creature.card.health, creature.hp + amount),
        }));
      }
      log.unshift(`До двух союзников лечатся на ${amount}.`);
      continue;
    }

    log.unshift(`Сложный эффект «${effect.type}» пока оставлен как текст правила.`);
  }

  const resolvedState = {
    ...state,
    nextDieNumber,
    players,
    battle: {
      ...state.battle,
      pools,
      lastAbility: { name: ability.name_ru, effects: [...log].reverse() },
      log: [
        `${actor.card.name_ru} завершает активацию после применения способности.`,
        ...log,
        `${actor.card.name_ru} тратит заряд ${formatDiceList(payment)} за «${ability.name_ru}».`,
        ...state.battle.log,
      ].slice(0, 24),
    },
  };
  return advanceActivation(resolvedState);
}

function startNextRoundOrDeployment(state: GameState): GameState {
  if (!state.battle) return state;

  if (!bothSidesCanContinue(state.players)) {
    return finishGame(state);
  }

  if (state.battle.reinforcementWave < REINFORCEMENT_ROUNDS) {
    const nextWave = state.battle.reinforcementWave + 1;
    const count = Math.min(
      REINFORCEMENTS_PER_ROUND,
      state.players.A.hand.length,
      state.players.B.hand.length,
    );
    if (count > 0) {
      return {
        ...state,
        phase: "deploy_select",
        deployment: {
          playerId: "A",
          count,
          wave: nextWave,
          nextRound: state.battle.round + 1,
          selectedIds: [],
        },
        battle: {
          ...state.battle,
          queue: [],
          activeCreatureId: null,
          needsDie: false,
          selectedTargetId: null,
          log: [
            `Раунд ${state.battle.round} завершён. Выберите подкрепления ${nextWave}/2: по ${count} карте из руки.`,
            ...state.battle.log,
          ].slice(0, 24),
        },
      };
    }
  }

  const queue = sortInitiative(allCreatures(state.players));
  if (queue.length === 0 || !bothSidesCanContinue(state.players)) {
    return finishGame(state);
  }

  return {
    ...state,
    battle: {
      ...state.battle,
      round: state.battle.round + 1,
      queue,
      activeCreatureId: queue[0] ?? null,
      needsDie: false,
      selectedTargetId: null,
      log: [`Раунд ${state.battle.round + 1}: очередь инициативы обновлена.`, ...state.battle.log].slice(0, 24),
    },
  };
}

function bothSidesCanContinue(players: Record<PlayerId, Player>) {
  return (["A", "B"] as PlayerId[]).every(
    (playerId) =>
      players[playerId].creatures.some((creature) => creature.alive) ||
      players[playerId].hand.length > 0,
  );
}

function finishGame(state: GameState): GameState {
  const scoreA = score(state.players.A);
  const scoreB = score(state.players.B);
  const winner =
    scoreA === scoreB ? "Ничья" : scoreA > scoreB ? "Победил Игрок A" : "Победил Игрок B";
  return {
    ...state,
    phase: "finished",
    battle: state.battle
      ? {
          ...state.battle,
          activeCreatureId: null,
          needsDie: false,
          log: [`${winner}. Финальная слава: A ${scoreA} — B ${scoreB}.`, ...state.battle.log],
        }
      : state.battle,
  };
}

function advanceActivation(state: GameState): GameState {
  if (!state.battle) return state;
  const queue = state.battle.queue.filter((id) => {
    const creature = getCreature(state.players, id);
    return creature?.alive && id !== state.battle?.activeCreatureId;
  });

  if (queue.length === 0) return startNextRoundOrDeployment({ ...state, battle: { ...state.battle, queue } });

  return {
    ...state,
    battle: {
      ...state.battle,
      queue,
      activeCreatureId: queue[0],
      needsDie: false,
      selectedTargetId: null,
      log: [`Ход переходит к ${getCreature(state.players, queue[0])?.card.name_ru}.`, ...state.battle.log].slice(0, 24),
    },
  };
}

function formatDiceList(dice: Die[]) {
  return dice
    .map((die) => `${DIE_META[die.type].icon}${die.value}`)
    .join(" ");
}


function dominantDie(card: CardData) {
  const counts = card.dice.reduce(
    (acc, die) => ({ ...acc, [die]: acc[die] + 1 }),
    { attack: 0, defense: 0, magic: 0 } as Record<DieType, number>,
  );
  return (Object.entries(counts).sort((left, right) => right[1] - left[1])[0]?.[0] ??
    "attack") as DieType;
}

function applySpaceTheme(card: CardData): CardData {
  const theme = SPACE_CARD_THEME_BY_ID[card.id];
  if (!theme) return card;

  return {
    ...card,
    initiative: theme.initiative ?? card.initiative,
    health: theme.health ?? card.health,
    glory: theme.glory ?? card.glory,
    dice: theme.dice ?? card.dice,
    name_ru: theme.name_ru,
    abilities: card.abilities.map((ability) => ({
      ...ability,
      ...(theme.abilities[ability.id] ?? {}),
    })),
  };
}

function lightAbilityFor(card: CardData): Ability {
  const primary = dominantDie(card);
  const icon = DIE_META[primary].icon;

  if (primary === "defense") {
    return {
      id: "light_guard",
      name_ru: "Аварийный щит",
      text_ru: `${icon}3: восстанови 1 HP себе или союзному кораблю.`,
      cost: { threshold: 3, requirements: { defense: 1 } },
      effects: [{ type: "heal", amount: 1, target: "ally" }],
    };
  }

  if (primary === "magic") {
    return {
      id: "light_spark",
      name_ru: "Импульс реактора",
      text_ru: `${icon}3: нанеси 1 урон.`,
      cost: { threshold: 3, requirements: { magic: 1 } },
      effects: [{ type: "damage", amount: 1, target: "enemy" }],
    };
  }

  return {
    id: "light_strike",
    name_ru: "Короткий залп",
    text_ru: `${icon}3: нанеси 1 урон.`,
    cost: { threshold: 3, requirements: { attack: 1 } },
    effects: [{ type: "damage", amount: 1, target: "enemy" }],
  };
}

function cardsForRulesMode(cards: CardData[], mode: RulesMode) {
  const themedCards = cards.map(applySpaceTheme);
  if (mode === "full") return themedCards;
  return themedCards.map((card) => ({
    ...card,
    abilities: [lightAbilityFor(card)],
  }));
}

export {
  OPENING_CARDS_PER_PLAYER,
  REINFORCEMENT_ROUNDS,
  DEFAULT_SEED_TEXT,
  DIE_META,
  PLAYERS,
  initialState,
  buildSymmetricDeck,
  makeRandomBattle,
  makeBattleFromDecks,
  allCreatures,
  livingCreatures,
  score,
  clonePools,
  clonePlayers,
  addDiceToCreature,
  confirmDeploymentSelection,
  getCreature,
  updateCreature,
  findPayment,
  canTarget,
  orderedBattleLine,
  resolveAbility,
  finishGame,
  advanceActivation,
  formatDiceList,
  dominantDie,
  cardsForRulesMode,
};
export type { PlayerId, RulesMode, DieType, Cost, Ability, AbilityResult, CardData, Die, Creature, Player, GameState, CombatExperiment };
