"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { DIE_META, findPayment, formatDiceList, getCreature } from "../combat-engine";
import type { AbilityResult, CardData, Die, PlayerId } from "../combat-engine";
import { factions } from "./faction-cards.mjs";
import {
  activeShip, autoDeploy, buildLabDeck, catalog, deployLab, operational, passLab,
  playAbility, sides, startLab, targetsFor, transferDie,
} from "./lab-rules";
import type { Faction, Lab, LabCard, Style } from "./lab-rules";
import { chooseLabMove } from "./lab-ai";

const styles = { rush: "Натиск", screen: "Прикрытие", siege: "Осада" };
const factionIds = Object.keys(factions) as Faction[];
const fallbackArt = ["swift_blade", "huntress", "raider", "bodyguard", "paladin", "bastion", "mercenary_captain", "alchemist", "old_veteran"];
const captions = { veil: "Манёвр и срыв заряда", aegis: "Перехват и ремонт", forge: "Реакторы и тяжёлые залпы" };
const openingByScenario = {
  equal: { A: 3, B: 3 }, attack: { A: 3, B: 2 }, defense: { A: 2, B: 3 },
  overwhelm: { A: 3, B: 1 }, lastStand: { A: 1, B: 3 },
};

function ShipPortrait({ card }: { card: LabCard }) {
  const index = catalog.filter((entry) => entry.faction === card.faction).findIndex((entry) => entry.id === card.id);
  const style = {
    "--ship-atlas": `url("/card-art/space/fleet-${card.faction}.jpg")`,
    "--ship-fallback": `url("/card-art/space/generated/${fallbackArt[index]}.png")`,
    "--ship-x": `${index % 3 * 50}%`,
    "--ship-y": `${Math.floor(index / 3) * 50}%`,
  } as CSSProperties;
  return <div className="labPortrait" style={style} aria-hidden="true"><i /></div>;
}

function ShipCard({ card, hp, charge, selected, active, action, actionLabel, compact }: {
  card: LabCard; hp?: number; charge?: Die[]; selected?: boolean; active?: boolean;
  action?: () => void; actionLabel?: string; compact?: boolean;
}) {
  return (
    <article className={`labCard ${card.faction} ${selected ? "labSelected" : ""} ${active ? "labActive" : ""} ${compact ? "labCompact" : ""}`}>
      <ShipPortrait card={card} />
      <div className="labCardBody">
        <small>{factions[card.faction]} · {styles[card.style]}</small>
        <h3>{card.name_ru}</h3>
        <div className="labStats">
          <span title="Прочность">♥ {hp === undefined ? card.health : `${hp}/${card.health}`}</span>
          <span title="Инициатива">⚡ {card.initiative}</span>
          <span title="Слава">★ {card.glory}</span>
          {!compact ? <span title="Кубы при выходе">{card.dice.map((type) => DIE_META[type].icon).join(" ")}</span> : null}
        </div>
        {charge?.length ? <small>Заряд · {formatDiceList(charge)}</small> : null}
        <ul>
          {card.abilities.map((ability) => (
            <li key={ability.id}><strong>{ability.name_ru}</strong><span>{ability.text_ru}</span></li>
          ))}
        </ul>
        {card.intercepts && !compact ? <small className="labIntercept">Перехват смертельного удара за один 🛡 из резерва</small> : null}
        {action && actionLabel ? <button type="button" aria-pressed={selected} onClick={action}>{actionLabel}</button> : null}
      </div>
    </article>
  );
}

function Dice({ dice, onClick }: { dice: Die[]; onClick?: (id: string) => void }) {
  return <div className="labDice">{dice.length ? dice.map((die) => (
    <button type="button" key={die.id} className={`die ${die.type}`} disabled={!onClick}
      aria-label={`${DIE_META[die.type].label} ${die.value}`} onClick={() => onClick?.(die.id)}>
      <span className="dieFace">{DIE_META[die.type].icon}{die.value}</span>
    </button>
  )) : <small>Пусто</small>}</div>;
}

export function FleetLab({ initialTab }: { initialTab: "battle" | "gallery" }) {
  const [tab, setTab] = useState(initialTab);
  const [filter, setFilter] = useState<Faction | "all">("all");
  const [humanFaction, setHumanFaction] = useState<Faction>("veil");
  const [botFaction, setBotFaction] = useState<Faction>("aegis");
  const [humanStyle, setHumanStyle] = useState<Style>("rush");
  const [botStyle, setBotStyle] = useState<Style>("screen");
  const [scenario, setScenario] = useState<keyof typeof openingByScenario>("equal");
  const [seed, setSeed] = useState("orbital-01");
  const [deck, setDeck] = useState(() => buildLabDeck("veil", "rush"));
  const [lab, setLab] = useState<Lab | null>(null);
  const [picks, setPicks] = useState<string[]>([]);
  const [armed, setArmed] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState("");
  const [lastPlayerAbility, setLastPlayerAbility] = useState<AbilityResult | null>(null);
  const [deckMessage, setDeckMessage] = useState("");
  const game = lab?.game;
  const active = lab && activeShip(lab);
  const deploying = !lab?.finished && game?.deployment?.playerId === "A" ? game.deployment : null;
  const wave = deploying?.wave ?? 0;
  const hand = (game?.players.A.hand ?? []) as LabCard[];
  const home = deck.filter((card) => card.faction === humanFaction).length;
  const canStart = deck.length === 10 && home >= 7;
  const ability = active?.card.abilities.find(({ id }) => id === armed);
  const legalTargets = lab && active && ability ? targetsFor(lab, active, ability) : [];
  const botTurn = Boolean(lab && !lab.finished && (game?.deployment?.playerId === "B" || active?.owner === "B"));

  useEffect(() => {
    if (!lab || !botTurn) return;
    const timer = window.setTimeout(() => {
      const move = lab.game.deployment
        ? { next: autoDeploy(lab, botStyle), label: "ИИ выбрал корабли для строя." }
        : chooseLabMove(lab, botStyle);
      setLastOrder(move.label);
      setLab((current) => current === lab ? move.next : current);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [lab, botTurn, botStyle]);

  function start() {
    if (!canStart) return;
    const decks: Record<PlayerId, CardData[]> = { A: deck, B: buildLabDeck(botFaction, botStyle) };
    setLab(startLab(decks, seed.trim() || "orbital-01", openingByScenario[scenario]));
    setPicks([]);
    setArmed(null);
    setLastOrder("");
    setLastPlayerAbility(null);
    setTab("battle");
  }

  function toggleDeck(card: LabCard) {
    if (deck.some(({ id }) => id === card.id)) {
      setDeck(deck.filter(({ id }) => id !== card.id));
      setDeckMessage("");
    } else if (deck.length < 10) {
      setDeck([...deck, card]);
      setDeckMessage("");
    } else setDeckMessage("В колоде уже 10 кораблей. Сначала уберите одну карту.");
  }

  function confirm(passed = false) {
    if (!lab) return;
    const next = deployLab(lab, passed ? [] : picks);
    if (next === lab) return;
    setLab(next);
    setPicks([]);
  }

  function applyPlayerAbility(id: string, targetId: string | null) {
    if (!lab) return;
    const next = playAbility(lab, id, targetId);
    if (next === lab) return;
    setLastPlayerAbility(next.game.battle?.lastAbility ?? null);
    setLab(next);
    setArmed(null);
  }

  return (
    <main className="combatConsole fleetLab" lang="ru">
      <header className="labTop">
        <div><p className="consoleLabel">SPACE COMBAT DRAFT / 4X</p><h1>Лаборатория флотов</h1></div>
        <Link href="/">Классический бой ↗</Link>
      </header>
      <nav className="labTabs" aria-label="Режим">
        <button type="button" aria-pressed={tab === "battle"} onClick={() => setTab("battle")}>Бой с ИИ</button>
        <button type="button" aria-pressed={tab === "gallery"} onClick={() => setTab("gallery")}>Галерея · 27</button>
      </nav>

      {tab === "gallery" ? (
        <>
          <section className="labIntro">
            <div><p className="consoleLabel">КОЛЛЕКЦИЯ КОРАБЛЕЙ</p><h2>Соберите флот</h2>
              <p>Выберите 10 карт, в том числе минимум 7 из фракции «{factions[humanFaction]}».</p></div>
            <button type="button" className="primaryCommand" disabled={!canStart} onClick={start}>В бой →</button>
          </section>
          <div className="labGalleryBar">
            <div className="labTabs" aria-label="Фракция галереи">
              {(["all", ...factionIds] as const).map((id) => (
                <button type="button" key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {id === "all" ? "Все" : factions[id]}
                </button>
              ))}
            </div>
            <strong>Колода {deck.length}/10 · Своих {home}/7</strong>
            <button type="button" onClick={() => { setDeck(buildLabDeck(humanFaction, humanStyle)); setDeckMessage(""); }}>Вернуть пресет</button>
          </div>
          <p className="labFeedback" aria-live="polite">{deckMessage}</p>
          <div className="labGallery">
            {catalog.filter((card) => filter === "all" || card.faction === filter).map((card) => {
              const selected = deck.some(({ id }) => id === card.id);
              return <ShipCard key={card.id} card={card} selected={selected} action={() => toggleDeck(card)}
                actionLabel={selected ? "Убрать из колоды" : "В колоду"} />;
            })}
          </div>
        </>
      ) : null}

      {tab === "battle" && !lab ? (
        <section className="labIntro labSetup">
          <div>
            <h2>Бой за орбиту</h2>
            <p>Выбери стартовый строй из шести карт. Перед вторым и третьим раундом можно добавить по одному кораблю из руки.
              Выигрывай раунды по разнице потерь HP. Уничтожение флота сразу завершает бой.</p>
          </div>
          <div className="labSetupFields">
            <label>Твоя фракция<select value={humanFaction} onChange={(event) => {
              const faction = event.target.value as Faction;
              setHumanFaction(faction); setDeck(buildLabDeck(faction, humanStyle)); setDeckMessage("");
            }}>{factionIds.map((id) => <option key={id} value={id}>{factions[id]}</option>)}</select>
            <small>{captions[humanFaction]}</small></label>
            <label>Пресет колоды<select value={humanStyle} onChange={(event) => {
              const style = event.target.value as Style;
              setHumanStyle(style); setDeck(buildLabDeck(humanFaction, style)); setDeckMessage("");
            }}>{Object.entries(styles).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
            <label>Фракция ИИ<select value={botFaction} onChange={(event) => setBotFaction(event.target.value as Faction)}>
              {factionIds.map((id) => <option key={id} value={id}>{factions[id]}</option>)}</select></label>
            <label>Стиль ИИ<select value={botStyle} onChange={(event) => setBotStyle(event.target.value as Style)}>
              {Object.entries(styles).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
            <label>Силы<select value={scenario} onChange={(event) => setScenario(event.target.value as typeof scenario)}>
              <option value="equal">Равный бой · 3 против 3</option>
              <option value="attack">Твоё преимущество · 3 против 2</option>
              <option value="defense">Преимущество ИИ · 2 против 3</option>
              <option value="overwhelm">Перевес флота · 3 против 1</option>
              <option value="lastStand">Неравный бой · 1 против 3</option>
            </select></label>
            <label>Код раздачи<input value={seed} onChange={(event) => setSeed(event.target.value)} maxLength={60} /></label>
            <button type="button" className="primaryCommand" disabled={!canStart} onClick={start}>Подготовить бой →</button>
          </div>
        </section>
      ) : null}

      {tab === "battle" && lab && game ? (
        <>
          <header className="labScore">
            <strong>{lab.finished ? (lab.winner === "A" ? "Победа" : lab.winner === "B" ? "Победа ИИ" : "Ничья")
              : `Раунд ${game.deployment?.nextRound ?? game.battle?.round} / 3`}</strong>
            <span>Контроль · Ты {lab.points.A} : {lab.points.B} ИИ</span>
            <button type="button" onClick={() => { setLab(null); setLastOrder(""); }}>Новый бой</button>
          </header>
          {deploying ? (
            <section className="labDeploy">
              <h2>{wave ? "Подкрепление" : "Выбери стартовый строй"}</h2>
              <p>{wave ? "Выбери один корабль из руки, чтобы добавить его в строй."
                : `Выбрано ${picks.length} из ${deploying.count}`}</p>
              <div className="labHand">
                {hand.map((card) => {
                  const picked = picks.includes(card.id);
                  return <ShipCard key={card.id} card={card} selected={picked} actionLabel={picked ? "Снять выбор" : "Выбрать"}
                    action={() => setPicks(picked ? picks.filter((id) => id !== card.id)
                      : wave ? [card.id] : picks.length < deploying.count ? [...picks, card.id] : picks)} />;
                })}
              </div>
              <div className="labActions">
                {wave ? <button type="button" onClick={() => confirm(true)}>Пропустить подкрепление</button> : null}
                <button type="button" className="primaryCommand" disabled={picks.length !== deploying.count}
                  onClick={() => confirm()}>{wave ? "Ввести корабль" : "Развернуть флот"} →</button>
              </div>
            </section>
          ) : null}
          {!deploying || wave > 0 ? (
            <div className="labBattle">
              <section className="labField" aria-label="Поле боя">
                {([...sides].reverse()).map((side) => (
                  <div key={side} className="labFleet">
                    <h2>{side === "A" ? "Твой строй" : "Строй ИИ"} <small>В строю {operational(game, side).length}</small></h2>
                    <div className="labSlots">
                      {operational(game, side).map((ship) => {
                        const targetable = active?.owner === "A" && legalTargets.some((target) => target?.id === ship.id);
                        return <ShipCard key={ship.id} card={ship.card as LabCard} hp={ship.hp} charge={ship.attached} compact active={ship.id === active?.id}
                          action={targetable && ability ? () => applyPlayerAbility(ability.id, ship.id) : undefined}
                          actionLabel={targetable ? "Применить сюда" : undefined} />;
                      })}
                    </div>
                  </div>
                ))}
              </section>
              <aside className="labCommand">
                {lab.finished ? <h2>Итог боя</h2> : <h2>{botTurn ? "ИИ планирует ход…" : active?.card.name_ru ?? "Развёртывание"}</h2>}
                {lastOrder ? <p aria-live="polite">{lastOrder}</p> : null}
                {lastPlayerAbility ? (
                  <section className="labAbilityResult" aria-live="polite">
                    <strong>Твоя способность · {lastPlayerAbility.name}</strong>
                    <ul>{lastPlayerAbility.effects.map((effect, index) => <li key={index}>{effect}</li>)}</ul>
                  </section>
                ) : null}
                {!lab.finished && game.phase === "battle" && game.battle ? (
                  <>
                    <h3>Очередь</h3>
                    <p>{game.battle.queue.map((id) => getCreature(game.players, id)?.card.name_ru).join(" → ")}</p>
                    <h3>Резерв ИИ</h3>
                    <Dice dice={game.battle.pools.B} />
                  </>
                ) : null}
                {!lab.finished && active?.owner === "A" && game.battle ? (
                  <>
                    <h3>Твой резерв</h3>
                    <Dice dice={game.battle.pools.A} onClick={(id) => { setLab(transferDie(lab, id)); setArmed(null); }} />
                    <h3>Кубы на корабле</h3>
                    <Dice dice={active.attached} onClick={(id) => { setLab(transferDie(lab, id, true)); setArmed(null); }} />
                    <p>Нажми куб, чтобы перенести его. Цена списывается из заряда; остальные кубы сохраняются.</p>
                    {active.card.abilities.map((order) => {
                      const payment = findPayment(active.attached, order.cost);
                      const targets = targetsFor(lab, active, order);
                      const theft = order.effects.find((effect) => effect.type === "steal_enemy_die");
                      const noStealableDice = theft && !game.battle?.pools.B.some((die) => die.value <= (theft.value_max ?? 3));
                      return <button className="labOrder" key={order.id} type="button" aria-pressed={armed === order.id}
                        disabled={!payment || !targets.length} onClick={() => {
                          if (targets.length === 1 && targets[0] === null) {
                            applyPlayerAbility(order.id, null);
                          }
                          else setArmed(armed === order.id ? null : order.id);
                        }}><strong>{order.name_ru}</strong><span>{order.text_ru}</span>
                        <small>{!targets.length ? "Нет доступной цели" : payment ? `Спишутся ${formatDiceList(payment)}` : "Нужны кубы"}</small>
                        {noStealableDice ? <small>В резерве ИИ нет подходящего куба для кражи</small> : null}
                      </button>;
                    })}
                    {armed ? <p>Выбери подсвеченную действием карту на поле.</p> : null}
                    <button type="button" onClick={() => { setLab(passLab(lab)); setArmed(null); }}>Завершить активацию</button>
                  </>
                ) : null}
                {lab.recap.length ? <ul className="labRecap">{lab.recap.map(({ round, lossA, lossB, winner }) => (
                  <li key={round}>Раунд {round} · Потери HP {lossA}:{lossB} · {winner === "A" ? "Твой контроль" : winner === "B" ? "Контроль ИИ" : "Ничья"}</li>
                ))}</ul> : null}
                {lab.finished ? <p>Погибло кораблей · Ты {game.players.A.creatures.filter((ship) => !ship.alive).length}, ИИ {game.players.B.creatures.filter((ship) => !ship.alive).length}</p> : null}
              </aside>
            </div>
          ) : null}
          {game.battle ? <details className="labLog"><summary>Журнал боя</summary><ul>{game.battle.log.slice(0, 10).map((line, index) => <li key={index}>{line}</li>)}</ul></details> : null}
        </>
      ) : null}
    </main>
  );
}
