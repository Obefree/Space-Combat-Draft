"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import {
  OPENING_CARDS_PER_PLAYER,
  REINFORCEMENT_ROUNDS,
  DEFAULT_SEED_TEXT,
  DIE_META,
  PLAYERS,
  initialState,
  buildSymmetricDeck,
  makeRandomBattle,
  allCreatures,
  score,
  clonePools,
  clonePlayers,
  addDiceToCreature,
  confirmDeploymentSelection,
  getCreature,
  updateCreature,
  findPayment,
  orderedBattleLine,
  resolveAbility,
  finishGame,
  advanceActivation,
  formatDiceList,
  dominantDie,
  cardsForRulesMode,
} from "./combat-engine";
import type { PlayerId, RulesMode, DieType, Cost, Ability, CardData, Die, Creature, GameState, Player } from "./combat-engine";

type CombatImpact = { id: number; changes: Record<string, number> };

const DEFAULT_GAME_SCALE = 100;

const SPACE_CARD_ART_BY_ID: Partial<Record<string, string>> = {
  alchemist: "/card-art/space/generated/alchemist.png",
  bastion: "/card-art/space/generated/bastion.png",
  bodyguard: "/card-art/space/generated/bodyguard.png",
  huntress: "/card-art/space/generated/huntress.png",
  mercenary_captain: "/card-art/space/generated/mercenary_captain.png",
  old_veteran: "/card-art/space/generated/old_veteran.png",
  paladin: "/card-art/space/generated/paladin.png",
  raider: "/card-art/space/generated/raider.png",
  swift_blade: "/card-art/space/generated/swift_blade.png",
  transmuter: "/card-art/space/generated/transmuter.png",
};

function readStoredRulesMode(): RulesMode {
  if (typeof window === "undefined") return "full";
  return window.localStorage.getItem("space-combat-rules-mode") === "light"
    ? "light"
    : "full";
}

function readStoredGameScale() {
  if (typeof window === "undefined") return DEFAULT_GAME_SCALE;
  const savedScale = window.localStorage.getItem("space-combat-scale");
  const parsedScale = savedScale ? Number(savedScale) : DEFAULT_GAME_SCALE;
  return Number.isFinite(parsedScale) ? Math.min(110, Math.max(70, parsedScale)) : DEFAULT_GAME_SCALE;
}

function abilityPrimaryObject(ability: Ability) {
  if (
    ability.effects.some((effect) =>
      [
        "return_target_die_to_pool",
        "decrease_target_die",
        "increase_target_ally_die",
        "steal_enemy_die",
        "gain_die",
        "damage_all_enemies",
      ].includes(effect.type),
    )
  ) {
    return "заряд или карта";
  }
  if (ability.effects.some((effect) => effect.target === "enemy")) {
    return "карта врага";
  }
  if (ability.effects.some((effect) => effect.target?.startsWith("ally"))) {
    return "своя карта";
  }
  if (ability.effects.some((effect) => effect.target === "self")) {
    return "эта карта";
  }
  return "цель";
}

function spaceArtForCard(card: CardData) {
  const generatedArt = SPACE_CARD_ART_BY_ID[card.id];
  if (generatedArt) return generatedArt;

  const attack = card.dice.filter((die) => die === "attack").length;
  const defense = card.dice.filter((die) => die === "defense").length;
  const magic = card.dice.filter((die) => die === "magic").length;

  if (magic >= 3) return "/card-art/space/science-vessel.svg";
  if (defense >= 3 && card.glory >= 4) return "/card-art/space/carrier.svg";
  if (defense >= attack && defense >= magic) return "/card-art/space/shield-frigate.svg";
  if (attack >= 3 && card.health >= 5) return "/card-art/space/battleship.svg";
  if (attack >= 3 || card.initiative >= 7) return "/card-art/space/interceptor.svg";
  if (card.glory >= 4) return "/card-art/space/command-cruiser.svg";
  return "/card-art/space/carrier.svg";
}

function groupedDice(dice: Die[]) {
  return (["attack", "defense", "magic"] as DieType[]).map((type) => ({
    type,
    dice: dice
      .filter((die) => die.type === type)
      .sort((left, right) => {
        if (right.value !== left.value) return right.value - left.value;
        return left.id.localeCompare(right.id);
      }),
  }));
}

function costText(cost: Cost) {
  const requirements = cost.requirements ?? {};
  const parts = (["attack", "defense", "magic"] as DieType[])
    .flatMap((type) => Array.from({ length: requirements[type] ?? 0 }, () => DIE_META[type].icon));
  if (requirements.any) parts.push(`${requirements.any} любых`);
  const suffixes = [
    cost.threshold ? `${cost.threshold}+` : "",
    cost.exact_dice ? `ровно ${cost.exact_dice}` : "",
    cost.same_values ? "одинаковые" : "",
    cost.different_values ? "разные" : "",
  ].filter(Boolean);
  return [...parts, ...suffixes].join(" ");
}

function abilityImpactBadges(ability: Ability) {
  const badges: { kind: "damage" | "heal" | "self" | "control"; label: string }[] = [];

  for (const effect of ability.effects) {
    if (effect.type === "damage_equal_spent_die_value") {
      badges.push({ kind: "damage", label: "Урон = куб" });
      continue;
    }

    if (effect.type === "damage") {
      const base = effect.amount ?? 0;
      if (effect.override_amount && effect.override_amount !== base) {
        badges.push({ kind: "damage", label: `Урон ${base}/${effect.override_amount}` });
      } else if (effect.bonus_amount) {
        badges.push({ kind: "damage", label: `Урон ${base}–${base + effect.bonus_amount}` });
      } else {
        badges.push({ kind: "damage", label: `Урон ${base}` });
      }
      continue;
    }

    if (effect.type === "heal") {
      badges.push({ kind: "heal", label: `Лечение ${effect.amount ?? 0}` });
      continue;
    }

    if (effect.type === "heal_two_allies") {
      badges.push({ kind: "heal", label: `Лечение 2×${effect.amount ?? 1}` });
      continue;
    }

    if (effect.type === "gain_die") {
      badges.push({ kind: "control", label: `+${DIE_META[effect.die_type ?? "magic"].icon}${effect.amount ?? 1}` });
      continue;
    }

    if (effect.type === "steal_enemy_die") {
      badges.push({ kind: "control", label: "Кража куба" });
      continue;
    }

    if (effect.type === "damage_all_enemies") {
      badges.push({ kind: "damage", label: `Всем ${effect.amount ?? 0}` });
      continue;
    }

    if (
      [
        "return_target_die_to_pool",
        "decrease_target_die",
        "increase_target_ally_die",
      ].includes(effect.type)
    ) {
      badges.push({ kind: "control", label: "Кубы" });
      continue;
    }

    if (effect.type === "self_damage") {
      badges.push({ kind: "self", label: `Себе ${effect.amount ?? 0}` });
    }
  }

  if (!badges.some((badge) => badge.kind === "damage" || badge.kind === "heal")) {
    badges.push({ kind: "control", label: "Контроль" });
  }

  return badges;
}

function AbilityImpact({ ability }: { ability: Ability }) {
  return (
    <span className="impactBadges" aria-label="Сила способности">
      {abilityImpactBadges(ability).map((badge) => (
        <i className={`impactBadge ${badge.kind}`} key={`${ability.id}-${badge.label}`}>
          {badge.label}
        </i>
      ))}
    </span>
  );
}

function diceCounts(card: CardData) {
  return (["attack", "defense", "magic"] as DieType[]).map((type) => ({
    type,
    count: card.dice.filter((die) => die === type).length,
  }));
}

function FrameDiceRail({ card }: { card: CardData }) {
  return (
    <div className="frameDiceRail" aria-label="Printed dice">
      {diceCounts(card).map(({ type, count }) => (
        <span className={`frameDiceBadge ${type}`} key={type}>
          <i>{DIE_META[type].icon}</i>
          <b>{count}</b>
        </span>
      ))}
    </div>
  );
}

function FrameStats({ card, owner }: { card: CardData; owner?: PlayerId }) {
  return (
    <div className="frameStats" aria-label="Card stats">
      <span className="frameStat initiative">⚡{card.initiative}</span>
      <span className="frameStat glory">★{card.glory}</span>
      {owner ? <span className={`frameOwner owner${owner}`}>{PLAYERS[owner].short}</span> : null}
    </div>
  );
}

function CardFrame({
  card,
  owner,
  compact,
  hpText,
  healthPercent,
  children,
}: {
  card: CardData;
  owner?: PlayerId;
  compact?: boolean;
  hpText: string;
  healthPercent?: number;
  children?: ReactNode;
}) {
  const flavor = dominantDie(card);
  const art = spaceArtForCard(card);
  return (
    <div className={`cardFrame ${compact ? "compact" : ""}`}>
      <div className="frameHero">
        <div className="frameArt">
          <img alt="" src={art} />
        </div>
        <FrameDiceRail card={card} />
        <FrameStats card={card} owner={owner} />
        <div className="frameTitle">
          <strong>{card.name_ru}</strong>
          <small>{DIE_META[flavor].label}</small>
        </div>
        <div className="frameHp" aria-label="Health">
          {healthPercent !== undefined ? <i style={{ width: `${healthPercent}%` }} /> : null}
          <span>♥ {hpText}</span>
        </div>
      </div>
      {!compact ? <div className="frameRules">{children}</div> : null}
    </div>
  );
}

function HandCardButton({
  card,
  owner,
  selected,
  disabled,
  onClick,
}: {
  card: CardData;
  owner: PlayerId;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const flavor = dominantDie(card);
  return (
    <button
      aria-pressed={selected}
      className={`card compact handChoiceCard ${flavor} ${selected ? "selected" : ""}`}
      disabled={disabled && !selected}
      onClick={onClick}
      type="button"
    >
      <CardFrame card={card} compact hpText={`${card.health}`} owner={owner} />
    </button>
  );
}

function DieFace({ die }: { die: Die }) {
  return (
    <span aria-hidden="true" className="dieFace">
      <i>{DIE_META[die.type].icon}</i>{die.value}
    </span>
  );
}

function ShipInspection({ card, onInspect }: { card: CardData; onInspect: () => void }) {
  return (
    <button
      aria-label={`Открыть карту: ${card.name_ru}`}
      className="inspectShip"
      onClick={onInspect}
      title="Открыть карту"
      type="button"
    >
      ↗
    </button>
  );
}

function CardAbilityRules({ card, summary = false }: { card: CardData; summary?: boolean }) {
  return (
    <ul className={`cardAbilityRules ${summary ? "shortRules" : ""}`} aria-label="Способности корабля">
      {card.abilities.map((ability) => (
        <li key={ability.id}>
          <strong>{ability.name_ru}</strong>
          {summary ? (
            <div className="cardAbilitySummary">
              <small>{costText(ability.cost)}</small>
              <AbilityImpact ability={ability} />
            </div>
          ) : <p>{ability.text_ru}</p>}
        </li>
      ))}
    </ul>
  );
}

function ChargeRack({
  dice,
  interactive,
  payment,
  onDieClick,
}: {
  dice: Die[];
  interactive: boolean;
  payment?: Die[];
  onDieClick: (dieId: string) => void;
}) {
  return (
    <div className="attached chargeRack" aria-label="Заряд корабля">
      <strong>Заряд</strong>
      <span>
        {dice.length
          ? dice.map((die) => (
              <button
                aria-label={`Вернуть куб: ${DIE_META[die.type].label} ${die.value}`}
                className={`die chargeDie ${die.type}${payment?.some((spent) => spent.id === die.id) ? " willSpend" : ""}`}
                disabled={!interactive}
                key={die.id}
                onClick={(event) => {
                  event.stopPropagation();
                  onDieClick(die.id);
                }}
                title={interactive ? "Вернуть куб в резерв" : "Куб хранится на корабле"}
                type="button"
              >
                <DieFace die={die} />
              </button>
            ))
          : "пусто"}
      </span>
    </div>
  );
}

function CreatureCard({
  creature,
  active,
  target,
  armed,
  damage,
  onSelect,
  onDropAbility,
  onInspect,
}: {
  creature: Creature;
  active: boolean;
  target: boolean;
  armed: boolean;
  damage?: { id: number; delta: number };
  onSelect: () => void;
  onDropAbility: () => void;
  onInspect: () => void;
}) {
  const healthPercent = Math.max(0, (creature.hp / creature.card.health) * 100);
  return (
    <article
      className={`fleetCard player${creature.owner} ${active ? "active" : ""} ${target ? "target" : ""} ${armed ? "armedTarget" : ""} ${!creature.alive ? "dead" : ""}`}
      onDragOver={(event) => {
        if (armed) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (armed && event.dataTransfer.getData("text/plain").startsWith("ability:")) {
          onDropAbility();
        }
      }}
    >
      <CardFrame
        card={creature.card}
        compact
        healthPercent={healthPercent}
        hpText={`${creature.hp}/${creature.card.health}`}
        owner={creature.owner}
      />
      <button
        aria-label={`Выбрать цель: ${creature.card.name_ru}, игрок ${creature.owner}`}
        aria-pressed={target}
        className="targetShip"
        disabled={!creature.alive}
        onClick={onSelect}
        type="button"
      />
      <ShipInspection card={creature.card} onInspect={onInspect} />
      <div className="fleetCardStatus">
        <strong>{active ? "Активен" : creature.alive ? (target ? "Цель" : "В строю") : "Уничтожен"}</strong>
        <span title="Кубов на карте">✦ {creature.attached.length}</span>
      </div>
      <CardAbilityRules card={creature.card} summary />
      {damage ? (
        <output
          className={`impactFloat ${damage.delta > 0 ? "heal" : "hit"}`}
          key={damage.id}
        >
          {damage.delta > 0 ? "+" : "−"}{Math.abs(damage.delta)} HP
        </output>
      ) : null}
    </article>
  );
}

function CommandAbility({
  ability,
  payment,
  armed,
  onSelect,
  onDrag,
  onDragEnd,
}: {
  ability: Ability;
  payment?: Die[];
  armed: boolean;
  onSelect: () => void;
  onDrag: () => void;
  onDragEnd: () => void;
}) {
  const ready = Boolean(payment);
  return (
    <button
      aria-pressed={armed}
      className={`commandAbility ${ready ? "ready" : ""}`}
      disabled={!ready}
      draggable={ready}
      onClick={onSelect}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/plain", `ability:${ability.id}`);
        onDrag();
      }}
      onDragEnd={onDragEnd}
      title={ability.text_ru}
      type="button"
    >
      <span className="commandAbilityName">
        <b>{ability.name_ru}</b>
        <small>{armed ? `Цель: ${abilityPrimaryObject(ability)}` : ready ? "Готово" : "Нужны кубы"}</small>
      </span>
      <span className="commandAbilityCost">Цена · {costText(ability.cost)}</span>
      <span className="commandAbilityRule">{ability.text_ru}</span>
      {payment ? <span className="commandPayment">Спишутся · {formatDiceList(payment)}</span> : null}
    </button>
  );
}

function MiniHandCard({
  card,
  owner,
  onInspect,
}: {
  card: CardData;
  owner: PlayerId;
  onInspect: () => void;
}) {
  return (
    <button
      className={`miniHandCard ${dominantDie(card)}`}
      type="button"
      onClick={onInspect}
      title={card.name_ru}
    >
      <CardFrame card={card} compact hpText={`${card.health}`} owner={owner} />
    </button>
  );
}

function HandsOverview({
  players,
  onInspect,
}: {
  players: Record<PlayerId, Player>;
  onInspect: (card: CardData, owner: PlayerId) => void;
}) {
  return (
    <section className="handsOverview" aria-label="Руки игроков">
      {(["A", "B"] as PlayerId[]).map((playerId) => (
        <div className={`handRow player${playerId}`} key={playerId}>
          <div className="handRowHead">
            <strong>Рука {PLAYERS[playerId].short}</strong>
            <span>{players[playerId].hand.length}</span>
          </div>
          <div className="miniHandCards">
            {players[playerId].hand.length ? (
              players[playerId].hand.map((card) => (
                <MiniHandCard
                  card={card}
                  key={card.id}
                  owner={playerId}
                  onInspect={() => onInspect(card, playerId)}
                />
              ))
            ) : (
              <span className="emptyHand">рука пуста</span>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}

function CardInspectModal({
  card,
  owner,
  onClose,
}: {
  card: CardData;
  owner?: PlayerId;
  onClose: () => void;
}) {
  return (
    <div className="cardModalBackdrop">
      <div
        aria-modal="true"
        className="cardModal"
        role="dialog"
        aria-label={card.name_ru}
      >
        <button className="modalClose" type="button" onClick={onClose}>
          закрыть
        </button>
        <CardFrame card={card} hpText={`${card.health}`} owner={owner}>
          {card.abilities.map((ability) => (
            <p key={ability.id}>
              <span className="abilityLineHead">
                <b>{ability.name_ru}</b>
                <AbilityImpact ability={ability} />
              </span>
              <span className="abilityRule">{ability.text_ru}</span>
            </p>
          ))}
        </CardFrame>
      </div>
    </div>
  );
}

function CardGalleryModal({
  cards,
  onClose,
}: {
  cards: CardData[];
  onClose: () => void;
}) {
  return (
    <div className="cardModalBackdrop galleryBackdrop">
      <div
        aria-modal="true"
        className="galleryModal"
        role="dialog"
        aria-label="Галерея карт"
      >
        <div className="galleryHead">
          <div>
            <p className="eyebrow">Справочник флота</p>
            <h2>Галерея карт</h2>
          </div>
          <button className="modalClose" type="button" onClick={onClose}>
            закрыть
          </button>
        </div>
        <div className="galleryGrid">
          {cards.map((card) => (
            <article className={`card galleryCard ${dominantDie(card)}`} key={card.id}>
              <CardFrame card={card} hpText={`${card.health}`}>
                {card.abilities.map((ability) => (
                  <p key={ability.id}>
                    <span className="abilityLineHead">
                      <b>{ability.name_ru}</b>
                      <AbilityImpact ability={ability} />
                    </span>
                    <span className="abilityRule">{ability.text_ru}</span>
                  </p>
                ))}
              </CardFrame>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

function RulesGuide() {
  return (
    <section className="rulesGuide" aria-label="Правила и описание игры">
      <details>
        <summary>
          <span>
            <b>Быстрые правила</b>
            <small>Космическая версия боевого теста</small>
          </span>
        </summary>
        <div className="rulesGrid">
          <article>
            <h3>Формат боя</h3>
            <p>
              В каждой флотилии 10 карт в колоде, из них случайно берутся 6 в руку.
              Выберите 3 корабля на старт. Затем следуют 2 раунда подкреплений по 1 кораблю.
              Кубы при выходе попадают в резерв игрока, а активный корабль заряжается ими на свою карту.
            </p>
          </article>
          <article>
            <h3>Быстрый старт</h3>
            <ol>
              <li>Нажми «Быстрый показ», чтобы сразу увидеть бой с готовыми флотами.</li>
              <li>В настройках можно выбрать новую раздачу или режим Light.</li>
              <li>Меняй seed, чтобы повторять или сравнивать конкретную раздачу.</li>
              <li>После применения способности корабль завершает активацию до следующего раунда.</li>
            </ol>
          </article>
          <article>
            <h3>Колоды</h3>
            <p>
              У каждого игрока одинаковая сбалансированная колода из 10 карт. Перед боем
              каждая колода отдельно перемешивается, и из неё случайно берутся 6 карт в руку.
              Игрок сам выбирает 3 стартовых корабля, затем 2 раунда подкреплений по 1 кораблю.
            </p>
          </article>
          <article>
            <h3>Бой</h3>
            <p>
              Корабли ходят по инициативе: чем выше значение, тем раньше ход. Во время своей
              активации игрок сам переносит нужные кубы из резерва на карту корабля.
            </p>
          </article>
          <article>
            <h3>Кубы и способности</h3>
            <p>
              При выходе корабль сразу бросает свои напечатанные кубы и добавляет их в резерв
              игрока. Активный корабль хранит кубы на себе и тратит только свой заряд. Если
              не хватает на способность, заряд можно оставить до следующего раунда.
            </p>
          </article>
          <article>
            <h3>Цели и победа</h3>
            <p>
              Способность перетаскивается на корабль-цель, если эффект это позволяет. В конце
              побеждает игрок с большей славой на выживших кораблях.
            </p>
          </article>
        </div>
        <p className="rulesFootnote">
          Нажми ↗ на карте, чтобы посмотреть её характеристики, кубы и полное описание способностей.
        </p>
      </details>
    </section>
  );
}

function PlayerPoolPanel({
  playerId,
  dice,
  interactive,
  onDieClick,
}: {
  playerId: PlayerId;
  dice: Die[];
  interactive: boolean;
  onDieClick: (dieId: string) => void;
}) {
  return (
    <div className={`poolGroup playerPool player${playerId}`}>
      <div className="poolGroupHead">
        <strong>Резерв {PLAYERS[playerId].short}</strong>
        <span>{dice.length}</span>
      </div>
      <div className="poolGroupDice">
        {dice.length ? (
          groupedDice(dice).map((group) => (
            <div className="poolTypeLine" key={group.type}>
              <b>{DIE_META[group.type].icon}</b>
              <span>
                {group.dice.length
                  ? group.dice.map((die) => (
                      <button
                        aria-label={`Куб: ${DIE_META[die.type].label} ${die.value}`}
                        className={`die poolDieButton ${die.type}`}
                        disabled={!interactive}
                        key={die.id}
                        onClick={() => onDieClick(die.id)}
                        title={interactive ? "Положить куб на активный корабль" : "Сейчас ход другого игрока"}
                        type="button"
                      >
                        <DieFace die={die} />
                      </button>
                    ))
                  : "—"}
              </span>
            </div>
          ))
        ) : (
          <span className="muted">пул пуст</span>
        )}
      </div>
    </div>
  );
}

export function SpaceCombatGame() {
  const [state, setState] = useState<GameState>(() => initialState());
  const [fullCards, setFullCards] = useState<CardData[]>([]);
  const [initialRulesMode] = useState<RulesMode>(() => readStoredRulesMode());
  const [rulesMode, setRulesMode] = useState<RulesMode>(initialRulesMode);
  const [seedInput, setSeedInput] = useState(DEFAULT_SEED_TEXT);
  const [gameScale, setGameScale] = useState(() => readStoredGameScale());
  const [armedAbilityId, setArmedAbilityId] = useState<string | null>(null);
  const [draggedAbilityId, setDraggedAbilityId] = useState<string | null>(null);
  const [undoActivationState, setUndoActivationState] = useState<GameState | null>(null);
  const [impact, setImpact] = useState<CombatImpact | null>(null);
  const impactId = useRef(0);
  const activationStartRef = useRef<GameState | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [inspectedCard, setInspectedCard] = useState<{
    card: CardData;
    owner?: PlayerId;
  } | null>(null);
  const cardsLoaded = fullCards.length > 0;

  useEffect(() => {
    let cancelled = false;
    fetch("/cards.v0.3.json")
      .then((response) => response.json())
      .then((data: { cards: CardData[] }) => {
        if (cancelled) return;
        setFullCards(data.cards);
        setState(makeRandomBattle(cardsForRulesMode(data.cards, initialRulesMode), DEFAULT_SEED_TEXT));
      });
    return () => {
      cancelled = true;
    };
  }, [initialRulesMode]);

  useEffect(() => {
    window.localStorage.setItem("space-combat-scale", String(gameScale));
  }, [gameScale]);

  useEffect(() => {
    window.localStorage.setItem("space-combat-rules-mode", rulesMode);
  }, [rulesMode]);

  useEffect(() => {
    if (!impact) return;
    const timer = window.setTimeout(() => setImpact(null), 1300);
    return () => window.clearTimeout(timer);
  }, [impact]);

  useEffect(() => {
    if (!inspectedCard && !galleryOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setInspectedCard(null);
        setGalleryOpen(false);
      }
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [inspectedCard, galleryOpen]);

  const activeCreature = useMemo(
    () => getCreature(state.players, state.battle?.activeCreatureId ?? null),
    [state.players, state.battle?.activeCreatureId],
  );
  const battleLine = useMemo(
    () => orderedBattleLine(state.players),
    [state.players],
  );
  const galleryCards = useMemo(
    () => (cardsLoaded ? buildSymmetricDeck(cardsForRulesMode(fullCards, rulesMode)) : []),
    [cardsLoaded, fullCards, rulesMode],
  );
  const activeAbility =
    activeCreature?.card.abilities.find(
      (ability) => ability.id === (draggedAbilityId ?? armedAbilityId),
    ) ?? null;
  const commandAbilities = activeCreature?.card.abilities.map((ability) => ({
    ability,
    payment: state.battle?.needsDie ? undefined : findPayment(activeCreature.attached, ability.cost),
  })) ?? [];
  const armedPayment = commandAbilities.find(({ ability }) => ability.id === activeAbility?.id)?.payment;

  const activationKey = `${state.phase}:${state.battle?.round ?? 0}:${state.battle?.activeCreatureId ?? "none"}`;

  useEffect(() => {
    activationStartRef.current =
      state.phase === "battle" && state.battle?.activeCreatureId ? state : null;
  }, [activationKey]);

  function rememberActivationForUndo() {
    setUndoActivationState(activationStartRef.current ?? state);
  }

  function restart(seedText = seedInput, demo = false) {
    if (!cardsLoaded) return;
    setArmedAbilityId(null);
    setDraggedAbilityId(null);
    setUndoActivationState(null);
    setInspectedCard(null);
    setImpact(null);
    let nextState = makeRandomBattle(cardsForRulesMode(fullCards, rulesMode), seedText);
    if (demo) {
      for (const playerId of ["A", "B"] as const) {
        if (!nextState.deployment) break;
        nextState = confirmDeploymentSelection({
          ...nextState,
          deployment: {
            ...nextState.deployment,
            selectedIds: nextState.players[playerId].hand
              .slice(0, OPENING_CARDS_PER_PLAYER)
              .map((card) => card.id),
          },
        });
      }
    }
    setState(nextState);
    setSeedInput(seedText);
  }

  function inspectCard(card: CardData, owner?: PlayerId) {
    setInspectedCard({ card, owner });
  }

  function switchRulesMode(nextMode: RulesMode) {
    if (!cardsLoaded || nextMode === rulesMode) return;
    const cards = cardsForRulesMode(fullCards, nextMode);
    setRulesMode(nextMode);
    setArmedAbilityId(null);
    setDraggedAbilityId(null);
    setUndoActivationState(null);
    setInspectedCard(null);
    setImpact(null);
    setState(makeRandomBattle(cards, seedInput));
  }

  function toggleDeploymentCard(cardId: string) {
    if (!state.deployment) return;
    const selectedIds = state.deployment.selectedIds;
    const nextSelectedIds = selectedIds.includes(cardId)
      ? selectedIds.filter((id) => id !== cardId)
      : selectedIds.length < state.deployment.count
        ? [...selectedIds, cardId]
        : selectedIds;

    setState({
      ...state,
      deployment: {
        ...state.deployment,
        selectedIds: nextSelectedIds,
      },
    });
  }

  function confirmDeployment() {
    setArmedAbilityId(null);
    setDraggedAbilityId(null);
    setUndoActivationState(null);
    setState((current) => confirmDeploymentSelection(current));
  }

  function activateAbilityOnCreature(creatureId: string) {
    if (!activeAbility || state.phase !== "battle") return;
    const nextState = resolveAbility(state, activeAbility, creatureId);
    if (nextState === state) return;
    const changes: Record<string, number> = {};
    for (const creature of battleLine) {
      const after = getCreature(nextState.players, creature.id);
      if (after && after.hp !== creature.hp) changes[creature.id] = after.hp - creature.hp;
    }
    impactId.current += 1;
    setImpact({ id: impactId.current, changes });
    rememberActivationForUndo();
    setState(nextState);
    setArmedAbilityId(null);
    setDraggedAbilityId(null);
  }

  function armAbility(ability: Ability) {
    if (!activeCreature || state.battle?.needsDie) return;
    if (!findPayment(activeCreature.attached, ability.cost)) return;
    setArmedAbilityId((current) => (current === ability.id ? null : ability.id));
  }

  function setTarget(creatureId: string) {
    if (!state.battle) return;
    setState({
      ...state,
      battle: {
        ...state.battle,
        selectedTargetId:
          state.battle.selectedTargetId === creatureId ? null : creatureId,
      },
    });
  }

  function skipActive() {
    if (!state.battle || !activeCreature) return;
    rememberActivationForUndo();
    setArmedAbilityId(null);
    setDraggedAbilityId(null);
    setState(
      advanceActivation({
        ...state,
        battle: {
          ...state.battle,
          log: [`${activeCreature.card.name_ru} завершает активацию.`, ...state.battle.log].slice(0, 24),
        },
      }),
    );
  }

  function movePoolDieToActive(dieId: string) {
    if (!state.battle || !activeCreature || state.phase !== "battle") return;
    const playerId = activeCreature.owner;
    const die = state.battle.pools[playerId].find((candidate) => candidate.id === dieId);
    if (!die) return;

    rememberActivationForUndo();
    const pools = clonePools(state.battle.pools);
    pools[playerId] = pools[playerId].filter((candidate) => candidate.id !== dieId);
    const players = addDiceToCreature(clonePlayers(state.players), activeCreature.id, [die]);
    setArmedAbilityId(null);
    setDraggedAbilityId(null);
    setState({
      ...state,
      players,
      battle: {
        ...state.battle,
        pools,
        log: [`${activeCreature.card.name_ru} кладёт ${DIE_META[die.type].icon}${die.value} на заряд.`, ...state.battle.log].slice(0, 24),
      },
    });
  }

  function returnChargeDieToPool(dieId: string) {
    if (!state.battle || !activeCreature || state.phase !== "battle") return;
    const die = activeCreature.attached.find((candidate) => candidate.id === dieId);
    if (!die) return;

    rememberActivationForUndo();
    const pools = clonePools(state.battle.pools);
    pools[activeCreature.owner].push(die);
    const players = updateCreature(state.players, activeCreature.id, (creature) => ({
      ...creature,
      attached: creature.attached.filter((candidate) => candidate.id !== dieId),
    }));
    setArmedAbilityId(null);
    setDraggedAbilityId(null);
    setState({
      ...state,
      players,
      battle: {
        ...state.battle,
        pools,
        log: [`${DIE_META[die.type].icon}${die.value} возвращён с ${activeCreature.card.name_ru} в резерв.`, ...state.battle.log].slice(0, 24),
      },
    });
  }

  function undoActivation() {
    if (!undoActivationState) return;
    setState(undoActivationState);
    setUndoActivationState(null);
    setArmedAbilityId(null);
    setDraggedAbilityId(null);
    setImpact(null);
  }

  const { battle, deployment } = state;
  const deploymentPlayer = deployment ? state.players[deployment.playerId] : null;
  const displayedScale = cardsLoaded ? gameScale : DEFAULT_GAME_SCALE;
  const visibleShips = impact
    ? [...battleLine, ...allCreatures(state.players).filter((ship) => !ship.alive && impact.changes[ship.id])]
    : battleLine;

  return (
    <main className="combatConsole" style={{ "--game-scale": displayedScale / 100 } as CSSProperties}>
      <header className="consoleHeader">
        <div className="consoleIdentity">
          <span className="consoleMark" aria-hidden="true">◈</span>
          <div>
            <p className="consoleLabel">ОРБИТАЛЬНОЕ КОМАНДОВАНИЕ / 4X</p>
            <h1>Space Combat Draft</h1>
          </div>
        </div>
        <div className="consoleTools">
          <Link className="fleetLabLink" href="/fleet-lab?view=gallery">Лаборатория · 27 карт</Link>
          <button type="button" disabled={!cardsLoaded} onClick={() => setGalleryOpen(true)}>
            галерея карт
          </button>
          <details className="consoleSettings">
            <summary>Настройки <span aria-hidden="true">⌄</span></summary>
            <div className="consoleSettingsBody">
              <label htmlFor="seed">Seed партии</label>
              <input id="seed" value={seedInput} onChange={(event) => setSeedInput(event.target.value)} />
              <button type="button" disabled={!cardsLoaded} onClick={() => restart()}>Новая раздача</button>
              <button
                type="button"
                disabled={!cardsLoaded}
                onClick={() => switchRulesMode(rulesMode === "light" ? "full" : "light")}
              >
                Режим: {cardsLoaded && rulesMode === "light" ? "Light" : "Full"}
              </button>
              <label className="consoleScale">
                Масштаб · {displayedScale}%
                <input max="110" min="70" step="5" type="range" value={displayedScale}
                  onChange={(event) => setGameScale(Number(event.target.value))} />
              </label>
            </div>
          </details>
        </div>
      </header>

      {state.phase === "loading" ? <p className="consoleLoading">Загружаю карты…</p> : null}

      {state.phase === "deploy_select" && deployment && deploymentPlayer ? (
        <section className={`launchBay player${deploymentPlayer.id}`}>
          <div className="launchHead">
            <div>
              <p className="consoleLabel">
                {deployment.wave === 0
                  ? "01 / Развёртывание"
                  : `Подкрепления ${deployment.wave}/${REINFORCEMENT_ROUNDS} · Перед раундом ${deployment.nextRound}`}
              </p>
              <h2>{deployment.wave === 0 ? "Соберите ударную группу" : "Вызовите подкрепление"}</h2>
              <p>
                {deploymentPlayer.name} · Выберите {deployment.count === 1 ? "один корабль" : "три корабля"} из руки.
                Каждый при выходе бросит свои кубы в ваш резерв.
              </p>
            </div>
            {deployment.wave === 0 ? (
              <button className="demoButton" type="button" onClick={() => restart(DEFAULT_SEED_TEXT, true)}>
                <span aria-hidden="true">▷</span> Быстрый показ
              </button>
            ) : null}
          </div>
          <div className="launchSelection">
            <span className="fleetBadge">{deploymentPlayer.id}</span>
            <strong>{deploymentPlayer.name}</strong>
            <span>Выбрано {deployment.selectedIds.length}/{deployment.count}</span>
          </div>
          <div className="launchCards">
            {deploymentPlayer.hand.map((card) => {
              const selected = deployment.selectedIds.includes(card.id);
              return (
                <div className="launchCard" key={card.id}>
                  <HandCardButton
                    card={card}
                    disabled={deployment.selectedIds.length >= deployment.count}
                    owner={deploymentPlayer.id}
                    selected={selected}
                    onClick={() => toggleDeploymentCard(card.id)}
                  />
                  <ShipInspection card={card} onInspect={() => inspectCard(card, deploymentPlayer.id)} />
                  <CardAbilityRules card={card} />
                </div>
              );
            })}
          </div>
          <div className="launchFooter">
            <p>Развёртывание → Заряд кубами → Способность</p>
            <button
              className="primaryCommand"
              type="button"
              disabled={deployment.selectedIds.length !== deployment.count}
              onClick={confirmDeployment}
            >
              {deploymentPlayer.id === "A" ? "Передать выбор игроку B" : "Развернуть флот"} <span aria-hidden="true">→</span>
            </button>
          </div>
        </section>
      ) : null}

      {(state.phase === "battle" || state.phase === "finished") && battle ? (
        <section className="combatView" aria-label="Космический бой">
          <section className="combatStage" aria-label="Поле боя">
            <div className="stageHeading">
              <div>
                <p className="consoleLabel">02 / Тактический контакт</p>
                <h2>{state.phase === "finished" ? "Бой завершён" : "Орбитальный бой"}</h2>
              </div>
              <div className="roundReadout">
                <span>{state.phase === "finished" ? "Итоговая слава" : "Раунд"}</span>
                <strong>{state.phase === "finished"
                  ? `${score(state.players.A)} : ${score(state.players.B)}`
                  : String(battle.round).padStart(2, "0")}</strong>
              </div>
            </div>
            <div className="fleetRows">
              {(["A", "B"] as const).map((playerId) => (
                <div className={`fleetRow player${playerId}`} key={playerId}>
                  <div className="fleetInfo">
                    <span className="fleetBadge">{playerId}</span>
                    <strong>{PLAYERS[playerId].name}</strong>
                    <small>{state.players[playerId].creatures.filter((creature) => creature.alive).length} в строю</small>
                    <small title="Слава выживших кораблей">★ {score(state.players[playerId])}</small>
                  </div>
                  <div className="fleetCards">
                    {visibleShips.filter((creature) => creature.owner === playerId).map((creature) => {
                      const delta = impact?.changes[creature.id] ?? 0;
                      return (
                        <CreatureCard
                          key={creature.id}
                          armed={Boolean(activeAbility)}
                          creature={creature}
                          active={creature.id === activeCreature?.id}
                          target={creature.id === battle?.selectedTargetId}
                          damage={impact && delta ? { id: impact.id, delta } : undefined}
                          onDropAbility={() => activateAbilityOnCreature(creature.id)}
                          onInspect={() => inspectCard(creature.card, creature.owner)}
                          onSelect={() => {
                            if (activeAbility) activateAbilityOnCreature(creature.id);
                            else setTarget(creature.id);
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="turnRibbon">
                <span className="consoleLabel">Очередь хода</span>
                <div className="turnTokens">
                  {state.phase === "finished" ? <strong>{battle.log[0]}</strong> :
                    battle.queue.map((id, index) => {
                      const creature = battleLine.find((ship) => ship.id === id);
                      if (!creature) return null;
                      return (
                        <button
                          aria-current={index === 0 ? "step" : undefined}
                          aria-label={`${index + 1}. ${creature.card.name_ru}, игрок ${creature.owner}, инициатива ${creature.card.initiative}`}
                          className={`turnToken player${creature.owner}`}
                          key={id}
                          title={creature.card.name_ru}
                          onClick={() => inspectCard(creature.card, creature.owner)}
                          type="button"
                        >
                          <span>{creature.owner}</span> ⚡{creature.card.initiative}
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>
          </section>

          <div className="combatControls">
            {activeCreature && state.phase === "battle" ? (
              <section className={`commandDeck player${activeCreature.owner}`} aria-label="Пульт активного корабля">
                <div className="commandHeading">
                  <span className="fleetBadge">{activeCreature.owner}</span>
                  <div>
                    <p className="consoleLabel">Активный корабль</p>
                    <h3>{activeCreature.card.name_ru}</h3>
                  </div>
                </div>
                <p className="chargeHelp">
                  Заряд — это кубы на корабле. Нажмите куб в резерве, чтобы перенести его на корабль,
                  или нажмите куб на корабле, чтобы вернуть его. Значения меняются только эффектами.
                </p>
                <div className="commandFlow">
                  <div className="commandCharge">
                    <p className="consoleLabel">01 / Кубы на корабле</p>
                    <ChargeRack dice={activeCreature.attached} interactive payment={armedPayment} onDieClick={returnChargeDieToPool} />
                  </div>
                  <div className="commandOrders">
                    <p className="consoleLabel">02 / Способность → Цель</p>
                    {commandAbilities.map(({ ability, payment }) => (
                      <CommandAbility
                        ability={ability}
                        armed={activeAbility?.id === ability.id}
                        key={ability.id}
                        payment={payment}
                        onSelect={() => armAbility(ability)}
                        onDrag={() => {
                          setDraggedAbilityId(ability.id);
                          setArmedAbilityId(ability.id);
                        }}
                        onDragEnd={() => setDraggedAbilityId(null)}
                      />
                    ))}
                  </div>
                </div>
                <p className="commandHint" aria-live="polite">
                  {activeAbility
                    ? "Выберите цель на поле. Подсвеченные кубы спишутся автоматически."
                    : "При применении спишутся только кубы из строки «Спишутся». Остальные останутся на корабле."}
                </p>
                <div className="commandFooter">
                  <button type="button" onClick={undoActivation} disabled={!undoActivationState}>↶ Откатить</button>
                  {activeAbility ? <button type="button" onClick={() => armAbility(activeAbility)}>Отменить выбор</button> : null}
                  <button className="primaryCommand" type="button" onClick={skipActive}>Передать ход →</button>
                </div>
              </section>
            ) : null}
            {(["A", "B"] as const).map((playerId) => (
              <PlayerPoolPanel
                key={playerId}
                dice={battle.pools[playerId]}
                interactive={state.phase === "battle" && activeCreature?.owner === playerId}
                onDieClick={movePoolDieToActive}
                playerId={playerId}
              />
            ))}
          </div>
          <aside className="battleTelemetry">
            <details>
              <summary>Журнал боя <span>{battle.log.length}</span></summary>
              <ol>
                {battle.log.slice(0, 8).map((entry, index) => (
                  <li key={`${entry}-${index}`}>{entry}</li>
                ))}
              </ol>
            </details>
            <button type="button" onClick={() => state.phase === "finished" ? restart() : setState(finishGame(state))}>
              {state.phase === "finished" ? "Новая битва" : "Завершить бой"}
            </button>
          </aside>
        </section>
      ) : null}
      {state.phase !== "loading" ? (
        <details className="consoleHands">
          <summary>Руки игроков · A {state.players.A.hand.length} / B {state.players.B.hand.length}</summary>
          <HandsOverview players={state.players} onInspect={inspectCard} />
        </details>
      ) : null}
      <RulesGuide />

      {inspectedCard ? (
        <CardInspectModal
          card={inspectedCard.card}
          owner={inspectedCard.owner}
          onClose={() => setInspectedCard(null)}
        />
      ) : null}
      {galleryOpen ? (
        <CardGalleryModal
          cards={galleryCards}
          onClose={() => setGalleryOpen(false)}
        />
      ) : null}
    </main>
  );
}
