// Experimental ship pool. Each faction has three cards for each play style.
export const factions = {
  veil: "Вольные эскадры",
  aegis: "Союз Эгида",
  forge: "Директорат Кузни",
};

const type = { r: "attack", b: "defense", v: "magic" };
const symbol = { r: "⚔", b: "🛡", v: "✦" };

function order(id, name, colors, threshold, text, effects, restrictions = {}) {
  const requirements = {};
  for (const color of colors) requirements[type[color]] = (requirements[type[color]] ?? 0) + 1;
  return {
    id, name_ru: name, text_ru: `${[...colors].map((color) => symbol[color]).join(" ")} ${threshold}+ · ${text}`,
    cost: { threshold, requirements, ...restrictions },
    effects,
  };
}

const hit = (amount) => ({ type: "damage", amount, target: "enemy" });
const finish = (amount) => ({ ...hit(amount), condition: "target_damaged" });
const repair = (amount) => ({ type: "heal", amount, target: "ally" });
const jam = { type: "decrease_target_die", amount: 1, min: 1 };
const steal = { type: "steal_enemy_die", count: 1, value_max: 2 };
const drain = { type: "return_target_die_to_pool", value_max: 2 };
const boost = { type: "increase_target_ally_die", amount: 1, max: 3 };
const charge = (color, value) => ({ type: "gain_die", die_type: type[color], amount: value });
const blast = { type: "damage_all_enemies", amount: 1 };
const repairPair = { type: "heal_two_allies", amount: 2 };
const recoil = { type: "self_damage", amount: 1 };

function ship(faction, style, id, name, initiative, health, glory, dice, abilities, intercepts = false) {
  return { faction, style, id, name_ru: name, initiative, health, glory, dice: [...dice].map((color) => type[color]), abilities, intercepts };
}

export const factionCards = [
  ship("veil", "rush", "veil-dart", "Дротик", 9, 3, 3, "rrv", [
    order("sting", "Пробный укол", "r", 2, "1 урон и ослабь куб врага на 1.", [hit(1), jam]),
    order("sweep", "Налёт", "rv", 4, "2 урона цели без заряда.", [{ ...hit(2), condition: "target_has_no_dice" }]),
  ]),
  ship("veil", "rush", "veil-needle", "Игла", 8, 3, 3, "rrb", [
    order("tag", "Наметить цель", "r", 2, "1 урон.", [hit(1)]),
    order("finish", "Выстрел в пробоину", "rr", 5, "3 урона повреждённой цели.", [finish(3)]),
  ]),
  ship("veil", "rush", "veil-hook", "Крюк", 7, 4, 2, "rrb", [
    order("board", "Абордаж", "r", 2, "Укради куб 2 или ниже из резерва врага.", [steal]),
    order("raid", "Налёт на конвой", "rb", 5, "2 урона и укради куб 2 или ниже из резерва врага.", [hit(2), steal]),
  ]),
  ship("veil", "screen", "veil-decoy", "Мираж", 7, 4, 3, "bvv", [
    order("mask", "Ложная сигнатура", "v", 2, "Ослабь куб врага на 1.", [jam]),
    order("retrieve", "Эвакуация", "bv", 4, "Восстанови 2 HP союзнику и ослабь куб врага на 1.", [repair(2), jam]),
  ], true),
  ship("veil", "screen", "veil-tender", "Полевой тендер", 5, 5, 3, "bbv", [
    order("patch", "Заплатка", "b", 3, "Восстанови 2 HP союзнику.", [repair(2)]),
    order("salvage", "Разобрать обломки", "bv", 4, "Восстанови 1 HP союзнику и укради куб 2 или ниже из резерва врага.", [repair(1), steal]),
  ]),
  ship("veil", "screen", "veil-runner", "Контрабандист", 6, 4, 2, "rbv", [
    order("delivery", "Подвоз боеприпасов", "v", 2, "Добавь красный куб 2 на свой заряд.", [charge("r", 2)]),
    order("exchange", "Обмен под огнём", "rb", 4, "1 урон и восстанови 2 HP союзнику.", [hit(1), repair(2)]),
  ]),
  ship("veil", "siege", "veil-shade", "Тень", 5, 5, 3, "rvv", [
    order("blackout", "Затмение", "v", 3, "Сбрось вражеский куб 2 или ниже.", [drain]),
    order("wave", "Срыв построения", "rv", 5, "1 урон всем врагам и ослабь куб врага на 1.", [blast, jam]),
  ]),
  ship("veil", "siege", "veil-harpoon", "Гарпун", 4, 5, 4, "rrv", [
    order("pull", "Зацеп", "r", 3, "2 урона.", [hit(2)]),
    order("burst", "Разрыв брони", "rrv", 6, "5 урона повреждённой цели.", [finish(5)]),
  ]),
  ship("veil", "siege", "veil-broker", "Брокер", 4, 6, 3, "bvv", [
    order("bid", "Ставка на реактор", "v", 3, "Усиль свой куб на 1.", [boost]),
    order("spoils", "Трофейный залп", "rv", 5, "3 урона и укради куб 2 или ниже из резерва врага.", [hit(3), steal]),
  ]),

  ship("aegis", "rush", "aegis-picket", "Дозор", 8, 4, 2, "rbb", [
    order("warning", "Предупредительный залп", "r", 2, "1 урон.", [hit(1)]),
    order("counter", "Встречный огонь", "rb", 5, "2 урона и восстанови 1 HP союзнику.", [hit(2), repair(1)]),
  ]),
  ship("aegis", "rush", "aegis-lance", "Ланцет", 7, 4, 2, "rrb", [
    order("poke", "Короткое копьё", "r", 3, "2 урона.", [hit(2)]),
    order("shield", "Закрыть брешь", "rb", 4, "1 урон и восстанови 2 HP союзнику.", [hit(1), repair(2)]),
  ]),
  ship("aegis", "rush", "aegis-hawk", "Ястреб прикрытия", 7, 5, 3, "rbv", [
    order("sweep", "Вытеснение", "r", 3, "1 урон и ослабь куб врага на 1.", [hit(1), jam]),
    order("relief", "Встречный манёвр", "bv", 4, "Восстанови 2 HP союзнику и добавь синий куб 1 на свой заряд.", [repair(2), charge("b", 1)]),
  ]),
  ship("aegis", "screen", "aegis-wing", "Крыло заслона", 7, 5, 2, "rbb", [
    order("cover", "Прикрывающий огонь", "b", 3, "Восстанови 2 HP союзнику.", [repair(2)]),
    order("counter", "Перехват", "rb", 5, "2 урона и добавь синий куб 1 на свой заряд.", [hit(2), charge("b", 1)]),
  ], true),
  ship("aegis", "screen", "aegis-hospital", "Госпитальный крейсер", 3, 6, 3, "bbv", [
    order("repair", "Ремонтные дроны", "b", 4, "Восстанови 3 HP союзнику.", [repair(3)]),
    order("triage", "Ремонт по секторам", "bbv", 6, "Восстанови по 2 HP двум повреждённым союзникам.", [repairPair]),
  ]),
  ship("aegis", "screen", "aegis-wall", "Стена", 2, 8, 3, "bbv", [
    order("brace", "Резерв батарей", "b", 2, "Добавь синий куб 2 на свой заряд.", [charge("b", 2)]),
    order("hold", "Удержать линию", "bb", 5, "Восстанови 2 HP союзнику и нанеси 1 урон врагу.", [repair(2), hit(1)]),
  ], true),
  ship("aegis", "siege", "aegis-warden", "Страж орбиты", 4, 6, 4, "rrb", [
    order("salvo", "Сдерживающий залп", "r", 3, "2 урона.", [hit(2)]),
    order("guard", "Ответ линии", "rbb", 7, "3 урона и восстанови 2 HP союзнику.", [hit(3), repair(2)]),
  ]),
  ship("aegis", "siege", "aegis-anchor", "Якорь", 3, 7, 3, "rbv", [
    order("pulse", "Орбитальный барьер", "b", 3, "Восстанови 2 HP союзнику.", [repair(2)]),
    order("push", "Плотный строй", "rbv", 7, "1 урон всем врагам и восстанови 2 HP союзнику.", [blast, repair(2)]),
  ]),
  ship("aegis", "siege", "aegis-flag", "Штабной флагман", 4, 6, 4, "bbv", [
    order("orders", "Распределение резерва", "v", 3, "Усиль свой куб на 1.", [boost]),
    order("decisive", "Решающий манёвр", "rbv", 7, "4 урона и восстанови 1 HP союзнику.", [hit(4), repair(1)]),
  ]),

  ship("forge", "rush", "forge-spark", "Искра", 8, 3, 2, "rrv", [
    order("arc", "Дуговой разряд", "r", 2, "1 урон.", [hit(1)]),
    order("overheat", "Перегрев", "rv", 4, "2 урона врагу и 1 урон себе.", [hit(2), recoil]),
  ]),
  ship("forge", "rush", "forge-drill", "Бурав", 7, 4, 2, "rrv", [
    order("cut", "Малый резак", "r", 3, "2 урона.", [hit(2)]),
    order("weld", "Сварка плазмой", "rv", 5, "2 урона и сбрось куб врага 2 или ниже.", [hit(2), drain]),
  ]),
  ship("forge", "rush", "forge-loader", "Зарядчик", 6, 5, 3, "rvv", [
    order("reload", "Зарядить кассету", "v", 2, "Добавь красный куб 2 на свой заряд.", [charge("r", 2)]),
    order("double", "Двойная кассета", "rr", 5, "3 урона.", [hit(3)]),
  ]),
  ship("forge", "screen", "forge-drones", "Рой техников", 6, 4, 2, "bbv", [
    order("seal", "Герметизация", "b", 2, "Восстанови 1 HP союзнику и добавь синий куб 1 на свой заряд.", [repair(1), charge("b", 1)]),
    order("rebuild", "Пересборка", "bv", 5, "Восстанови 3 HP союзнику.", [repair(3)]),
  ]),
  ship("forge", "screen", "forge-tug", "Бронебуксир", 5, 6, 3, "rbb", [
    order("plate", "Запас брони", "b", 2, "Добавь синий куб 2 на свой заряд.", [charge("b", 2)]),
    order("ram", "Отвести удар", "rb", 5, "2 урона и восстанови 1 HP союзнику.", [hit(2), repair(1)]),
  ], true),
  ship("forge", "screen", "forge-refinery", "Плавильня", 3, 7, 4, "bvv", [
    order("refine", "Переплавка", "v", 2, "Добавь синий куб 2 на свой заряд.", [charge("b", 2)]),
    order("restore", "Ремонтный выброс", "bv", 5, "Восстанови по 2 HP двум повреждённым союзникам.", [repairPair]),
  ]),
  ship("forge", "siege", "forge-hammer", "Молот", 2, 7, 5, "rrv", [
    order("broadside", "Тяжёлый борт", "r", 3, "2 урона.", [hit(2)]),
    order("siege", "Осадный протокол", "rrv", 8, "5 урона и 1 урон себе. Ровно три куба.", [hit(5), recoil], { exact_dice: 3 }),
  ]),
  ship("forge", "siege", "forge-reactor", "Реакторный узел", 4, 5, 3, "rvv", [
    order("fuel", "Топливная ячейка", "v", 2, "Добавь красный куб 3 на свой заряд.", [charge("r", 3)]),
    order("pulse", "Каскад реактора", "rvv", 7, "1 урон всем врагам и 1 урон себе.", [blast, recoil]),
  ]),
  ship("forge", "siege", "forge-crucible", "Горнило", 1, 8, 5, "rbv", [
    order("arm", "Разогреть контур", "v", 3, "Усиль свой куб на 1.", [boost]),
    order("lance", "Разлом корпуса", "rbv", 8, "5 урона.", [hit(5)]),
  ]),
];
