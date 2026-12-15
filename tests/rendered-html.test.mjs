import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Space Combat Draft shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Space Combat Draft — боевой прототип<\/title>/);
  assert.match(html, /<h1>Space Combat Draft<\/h1>/);
  assert.match(html, /10 карт в колоде/);
  assert.match(html, /случайно берутся 6 в руку/);
  assert.match(html, /3 корабля на старт/);
  assert.match(html, /2 раунда подкреплений по 1/);
  assert.match(html, /резерв игрока/);
  assert.match(html, /активный корабль заряжается ими на свою карту/);
  assert.match(html, /корабль завершает активацию до следующего раунда/);
  assert.match(html, /галерея карт/);
});

test("keeps the space combat rules encoded in source", async () => {
  const source = await readFile(
    new URL("../app/DiceDraftGame.tsx", import.meta.url),
    "utf8",
  );
  const engine = await readFile(new URL("../app/combat-engine.ts", import.meta.url), "utf8");
  const gameSource = source + engine;

  assert.match(gameSource, /const PLAYER_DECK_SIZE = 10;/);
  assert.match(gameSource, /const OPENING_CARDS_PER_PLAYER = 3;/);
  assert.match(gameSource, /const REINFORCEMENT_ROUNDS = 2;/);
  assert.match(gameSource, /const REINFORCEMENTS_PER_ROUND = 1;/);
  assert.match(gameSource, /const BATTLE_HAND_SIZE = 6;/);
  assert.match(gameSource, /const SPACE_CARD_ART_BY_ID: Partial<Record<string, string>> = {/);
  assert.match(gameSource, /type SpaceCardTheme = Partial/);
  assert.match(gameSource, /const SPACE_CARD_THEME_BY_ID: Record<string, SpaceCardTheme>/);
  assert.match(gameSource, /const SYMMETRIC_DECK_CARD_IDS = \[/);
  assert.match(gameSource, /function makeRandomBattle\(cards: CardData\[\], seedText: string\): GameState/);
  assert.match(gameSource, /hand: deckA\.slice\(0, BATTLE_HAND_SIZE\)/);
  assert.match(gameSource, /hand: deckB\.slice\(0, BATTLE_HAND_SIZE\)/);
  assert.match(gameSource, /function confirmDeploymentSelection\(state: GameState\): GameState/);
  assert.match(gameSource, /function movePoolDieToActive\(dieId: string\)/);
  assert.match(gameSource, /function returnChargeDieToPool\(dieId: string\)/);
  assert.match(gameSource, /function undoActivation\(\)/);
  assert.match(gameSource, /findPayment\(actor\.attached, ability\.cost\)/);
  assert.match(gameSource, /activeCreature\.attached, ability\.cost/);
  assert.match(gameSource, /function ChargeRack/);
  assert.match(gameSource, /phase: "deploy_select"/);
  assert.match(gameSource, /function HandsOverview/);
  assert.match(gameSource, /function CardInspectModal/);
  assert.match(gameSource, /function CardGalleryModal/);
  assert.match(gameSource, /pools: Record<PlayerId, Die\[]>;/);
  assert.match(gameSource, /deployOneCreature\(nextState, playerId, card, pools\)/);
  assert.match(gameSource, /return advanceActivation\(resolvedState\);/);
  assert.doesNotMatch(gameSource, /needsDie:\s*true/);
  assert.doesNotMatch(gameSource, /type Phase = "loading" \| "draft"/);
  assert.doesNotMatch(gameSource, /deck_select/);
  assert.doesNotMatch(gameSource, /selectedIds\.length !== 8/);
  assert.doesNotMatch(gameSource, /личные кубы на каждой карте/);
});

test("uses space-themed names and abilities instead of legacy card flavor", async () => {
  const gameSource = await readFile(new URL("../app/combat-engine.ts", import.meta.url), "utf8");

  for (const text of [
    "Перехватчик «Клинок»",
    "Корсар-похититель",
    "Снайперский фрегат",
    "Командный крейсер",
    "Бастион-накопитель",
    "Эскорт перехвата",
    "Ремонтный крейсер",
    "Реакторная лаборатория",
    "Фазовый нарушитель",
    "Осадный дредноут",
    "Разгон контура",
    "Грабёж конвоя",
    "Осадный протокол",
    "Аварийный щит",
    "Импульс реактора",
    "Короткий залп",
  ]) {
    assert.match(gameSource, new RegExp(text));
  }

  assert.match(gameSource, /steal_enemy_die/);
  assert.match(gameSource, /gain_die/);
  assert.match(gameSource, /damage_all_enemies/);
  assert.match(gameSource, /const themedCards = cards\.map\(applySpaceTheme\);/);
  assert.doesNotMatch(gameSource, /id: `\$\{card\.id\}__light`/);
  assert.doesNotMatch(gameSource, /Простая защита/);
  assert.doesNotMatch(gameSource, /Простая искра/);
  assert.doesNotMatch(gameSource, /Простой удар/);
});

test("has generated space art for each symmetric battle card", async () => {
  const cardIds = [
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
  const source = await readFile(
    new URL("../app/DiceDraftGame.tsx", import.meta.url),
    "utf8",
  );

  for (const cardId of cardIds) {
    assert.match(source, new RegExp(`${cardId}: "/card-art/space/generated/${cardId}\\.png"`));
    await access(new URL(`../public/card-art/space/generated/${cardId}.png`, import.meta.url));
  }
});
