/*
 * Live tests, run inside a Foundry client by scripts/live.ts. Plain JS (it's evaluated in the page as-is). Each test
 * gets a fresh scratch scene with a caster and two enemies (no AC, Evasion, MR, or CR, so the numbers are exact),
 * casts things the way a player would, clicks the chat card's buttons, and checks what happened. Scenes and actors
 * are deleted afterwards; chat messages are kept.
 */
const TAG = "barbsLiveTest";
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what, ms = 15000) {
    const start = Date.now();
    for (;;) {
        const value = await check();
        if (value) return value;
        if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
        await sleep(100);
    }
}
function assert(cond, message) {
    if (!cond) throw new Error(message);
}
function equal(actual, expected, message) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

/* ---------- Fixture ---------- */

async function cleanup() {
    const scenes = game.scenes.filter((s) => s.getFlag("barbs", TAG));
    const actors = game.actors.filter((a) => a.getFlag("barbs", TAG));
    if (scenes.length) await Scene.deleteDocuments(scenes.map((s) => s.id));
    if (actors.length) await Actor.deleteDocuments(actors.map((a) => a.id));
}

/** No defenses, plenty of health and resources, so damage comes through exactly. */
const DEFENSELESS = { ac: 0, evasion: 0, magicResist: 0, conditionResist: 0, critChance: 0 };

async function makeActor(name, type, extra = {}) {
    const actor = await Actor.create({
        name,
        type,
        flags: { barbs: { [TAG]: true } },
        system: { overrides: { ...DEFENSELESS, health: 1000, stamina: 1000, mana: 1000 } },
        ...extra,
    });
    // Every attribute at 0 rather than a fresh character's -10, so limits (buffs, concentration) are ordinary.
    await actor.update(Object.fromEntries(Object.keys(actor.system.attributes).map((k) => [`system.attributes.${k}.value`, 0])));
    // Resources start at their (new) maximum.
    await actor.update({ "system.resources.health.value": 1000, "system.resources.stamina.value": 1000, "system.resources.mana.value": 1000 });
    return actor;
}

async function fixture() {
    const scene = await Scene.create({
        name: "Barbs live test",
        width: 2000,
        height: 1400,
        padding: 0,
        grid: { size: 100, distance: 5, units: "ft" },
        flags: { barbs: { [TAG]: true } },
    });
    await scene.view();
    await until(() => canvas.ready && canvas.scene?.id === scene.id, "the scene to load");
    const caster = await makeActor("Caster", "character");
    const enemy1 = await makeActor("Enemy 1", "npc");
    const enemy2 = await makeActor("Enemy 2", "npc");
    const { FRIENDLY, HOSTILE } = CONST.TOKEN_DISPOSITIONS;
    // A row: caster at the left, enemies to the right, 15 ft apart.
    const place = async (actor, x, y, disposition) => {
        const data = (await actor.getTokenDocument({ x, y, disposition, actorLink: true })).toObject();
        const [doc] = await scene.createEmbeddedDocuments("Token", [data]);
        return until(() => canvas.tokens.get(doc.id), `${actor.name}'s token`);
    };
    const tokens = {
        caster: await place(caster, 200, 600, FRIENDLY),
        enemy1: await place(enemy1, 500, 600, HOSTILE),
        enemy2: await place(enemy2, 800, 600, HOSTILE),
    };
    return { scene, caster, enemy1, enemy2, tokens };
}

/** Give the actor an ability from the compendium (granting its class passive too), and return the owned item. */
async function learn(actor, className, abilityName) {
    const pack = game.packs.get("barbs.abilities");
    await pack.getIndex({ fields: ["system.className"] });
    const entry = pack.index.find((e) => e.name === abilityName && e.system?.className === className);
    assert(entry, `no ${className}/${abilityName} in the compendium`);
    const doc = await pack.getDocument(entry._id);
    const [item] = await actor.createEmbeddedDocuments("Item", [doc.toObject()]);
    return item;
}

/** Answer the ability's choices dialog with these values (merged over its defaults) instead of showing it. */
async function withChoices(values, fn) {
    const api = foundry.applications.api.DialogV2;
    const original = api.input;
    api.input = async (config) => {
        const form = document.createElement("form");
        form.innerHTML = config.content ?? "";
        const out = {};
        for (const el of form.querySelectorAll("[name]")) out[el.name] = el.type === "checkbox" ? el.checked : el.value;
        return { ...out, ...values };
    };
    try {
        return await fn();
    } finally {
        api.input = original;
    }
}

function target(...tokens) {
    canvas.tokens.setTargets(tokens.map((t) => t.id));
}

/** The newest chat message from a Barbs card for this source, once it exists. */
async function latestCard(sourcePart, after) {
    return until(
        () =>
            game.messages.contents
                .filter((m) => m.timestamp >= after && String(m.getFlag("barbs", "card")?.sourceName ?? "").includes(sourcePart))
                .sort((a, b) => a.timestamp - b.timestamp)
                .at(-1),
        `a ${sourcePart} card`,
    );
}
async function cards(sourcePart, after, count) {
    return until(() => {
        const found = game.messages.contents
            .filter((m) => m.timestamp >= after && String(m.getFlag("barbs", "card")?.sourceName ?? "").includes(sourcePart))
            .sort((a, b) => a.timestamp - b.timestamp);
        return found.length >= count ? found : null;
    }, `${count} ${sourcePart} card(s)`);
}

/** Click one of a chat card's buttons, like a user would (shift-click skips Evasion and CR rolls). */
async function click(message, action, { shift = true } = {}) {
    const button = await until(() => document.querySelector(`[data-message-id="${message.id}"] [data-card-action="${action}"]`), `the ${action} button on ${message.id}`);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: shift }));
    // The handler marks the button busy while it runs.
    await sleep(50);
    await until(() => !button.dataset.busy, `${action} to finish`, 30000);
}

const health = (actor) => actor.system.derived?.resources?.health?.value ?? actor.system.resources.health.value;
const sum = (hit) => Object.values(hit).reduce((a, b) => a + (b ?? 0), 0);
const scaled = (hit, factor) => Object.values(hit).reduce((a, n) => a + Math.round((n ?? 0) * factor), 0);

/* ---------- Tests ---------- */

test("Apply does damage and the condition (Bola Shot)", async ({ caster, enemy1, tokens }) => {
    const item = await learn(caster, "Sniper", "Bola Shot");
    target(tokens.enemy1);
    const t0 = Date.now();
    await withChoices({ spotting: false }, () => caster.useAbility(item));
    const card = await latestCard("Bola Shot", t0);
    const hits = card.getFlag("barbs", "card").damage.hits;
    const before = health(enemy1);
    await click(card, "applyAll");
    await until(() => health(enemy1) < before, "Enemy 1 to take damage");
    equal(before - health(enemy1), hits.reduce((a, h) => a + sum(h), 0), "Enemy 1's damage");
    await until(() => enemy1.statuses.has("slowed"), "Enemy 1 to be Slowed");
});

test("The second target of Piercing Blow takes half", async ({ caster, enemy1, enemy2, tokens }) => {
    const item = await learn(caster, "Champion", "Piercing Blow");
    target(tokens.enemy1, tokens.enemy2);
    const t0 = Date.now();
    await withChoices({}, () => caster.useAbility(item));
    const card = await latestCard("Piercing Blow", t0);
    const flags = card.getFlag("barbs", "card");
    const [hit] = flags.damage.hits;
    const [b1, b2] = [health(enemy1), health(enemy2)];
    await click(card, "applyAll");
    await until(() => health(enemy2) < b2, "Enemy 2 to take damage");
    equal(b1 - health(enemy1), sum(hit), "the first target's damage");
    equal(b2 - health(enemy2), scaled(hit, 0.5), "the second target's damage");
});

test("Scatter Shards' bounce takes Alter Course's +50%", async ({ caster, enemy1, enemy2, tokens }) => {
    const item = await learn(caster, "Mirror Mage", "Scatter Shards");
    await until(() => caster.items.some((i) => i.type === "passive" && i.name === "Alter Course"), "the Alter Course passive");
    // Aim: shard 1 at Enemy 1, its bounce at Enemy 2, then skip the other two shards.
    const aims = [tokens.enemy1.center, tokens.enemy2.center, null];
    const original = canvas.regions.placeRegion;
    canvas.regions.placeRegion = async (data) => {
        const to = aims.shift();
        if (!to) return null;
        const from = data.shapes[0];
        return { shapes: [{ rotation: Math.toDegrees(Math.atan2(to.y - from.y, to.x - from.x)) }] };
    };
    const t0 = Date.now();
    try {
        await withChoices({ element: "ice" }, () => caster.useAbility(item));
    } finally {
        canvas.regions.placeRegion = original;
    }
    const card = await latestCard("Scatter Shards (shot 1)", t0);
    const flags = card.getFlag("barbs", "card");
    equal(flags.targets, [tokens.enemy1.document.uuid, tokens.enemy2.document.uuid], "shot 1's path");
    const [hit] = flags.damage.hits;
    const [b1, b2] = [health(enemy1), health(enemy2)];
    await click(card, "applyAll");
    await until(() => health(enemy2) < b2, "Enemy 2 to take damage");
    equal(b1 - health(enemy1), sum(hit), "the shard's first target");
    equal(b2 - health(enemy2), scaled(hit, 1.5), "the bounce target (+50%)");
});

test("A bonus that reads @target works on Apply", async ({ caster, enemy1, tokens }) => {
    // "+(target's level + 3) fire" is worked out per target when damage is applied.
    await caster.createEmbeddedDocuments("ActiveEffect", [
        {
            name: "Target-dependent bonus",
            system: { modifiers: [{ type: "damage", rollType: "all", damageType: "fire", weapon: "", value: "@target.level + 3", onCrit: false, conditions: "", key: "" }] },
        },
    ]);
    const item = await learn(caster, "Sniper", "Bola Shot");
    target(tokens.enemy1);
    const t0 = Date.now();
    await withChoices({ spotting: false }, () => caster.useAbility(item));
    const card = await latestCard("Bola Shot", t0);
    const before = health(enemy1);
    await click(card, "applyAll");
    await until(() => health(enemy1) < before, "Enemy 1 to take damage");
    const hits = card.getFlag("barbs", "card").damage.hits;
    equal(before - health(enemy1), hits.reduce((a, h) => a + sum(h), 0) + enemy1.system.derived.level + 3, "damage including the +(level + 3) fire");
});

/* ---------- Gear, ammo, buttons, blocks, zones, triggers, combat ---------- */

async function equip(actor, name, slot, system = {}, modifiers = [], triggers = []) {
    const [item] = await actor.createEmbeddedDocuments("Item", [{ name, type: "equipment", system: { slot, equipped: true, ...system } }]);
    if (modifiers.length || triggers.length) {
        await item.createEmbeddedDocuments("ActiveEffect", [{ name, transfer: true, system: {
            modifiers: modifiers.map((m) => ({ rollType: "all", damageType: "all", weapon: "", onCrit: false, conditions: "", key: "", ...m })),
            triggers: triggers.map((t) => ({ conditions: "", chance: 0, oncePer: "", consume: false, check: "", value: "", type: "", effect: "", effectData: null, label: "", actionType: "major", ...t })),
        } }]);
    }
    return item;
}
const weaponSys = (category, damage = "10") => ({ weapon: { category, damage, damageType: "physical", scaling: "none", critChance: 0, critModifier: 100 } });
const totalOf = (card) => card.getFlag("barbs", "card").damage.hits.reduce((a, h) => a + sum(h), 0);
const stamina = (a) => a.system.derived.resources.stamina.value;

test("pools: another character's buff multiplies with your gear", async ({ caster, enemy2, tokens }) => {
    await equip(caster, "Ring", "ring", {}, [{ type: "multiplier", value: "20" }]);
    const bow = await equip(caster, "Bow", "mainHand", weaponSys("bow"));
    await caster.createEmbeddedDocuments("ActiveEffect", [{ name: "Ally's War Cry", flags: { barbs: { casterUuid: enemy2.uuid } }, system: { category: "buff", modifiers: [{ type: "multiplier", rollType: "all", damageType: "all", weapon: "", value: "50", onCrit: false, conditions: "", key: "" }] } }]);
    target(tokens.enemy1);
    const t0 = Date.now();
    await caster.weaponAttack(bow);
    const card = await latestCard("Bow", t0);
    equal(totalOf(card), 18, "10 × 1.2 (self) × 1.5 (ally)");
});

test("a shield's on-hit trigger only fires on shield attacks", async ({ caster, tokens }) => {
    const shield = await equip(caster, "Bolster", "offhand", weaponSys("shield", "5"), [], [{ event: "hit", action: "restore", value: "5", type: "stamina" }]);
    const bow = await equip(caster, "Bow", "mainHand", weaponSys("bow"));
    await caster.update({ "system.resources.stamina.value": 900 });
    target(tokens.enemy1);
    let t0 = Date.now();
    await caster.weaponAttack(bow);
    let card = await latestCard("Bow", t0);
    await click(card, "applyAll");
    await sleep(500);
    equal(stamina(caster), 900, "stamina after a bow hit (no restore)");
    t0 = Date.now();
    await caster.weaponAttack(shield);
    card = await latestCard("Bolster", t0);
    await click(card, "applyAll");
    await until(() => stamina(caster) === 905, "the restore", 5000).catch(() => {});
    equal(stamina(caster), 905, "stamina after a shield hit (+5)");
});

test("stat bonus rows reach the character's stats", async ({ caster }) => {
    await equip(caster, "Amulet", "neck", {}, [{ type: "stat", key: "system.stats.ac.bonus", value: "5" }, { type: "stat", key: "system.stats.evasion.bonus", value: "-5" }]);
    equal(caster.system.derived.stats.ac.value, 5, "AC (0 base + 5)");
    equal(caster.system.derived.stats.evasion.value, -5, "Evasion (0 base - 5)");
});

test("an on-hit template grant stacks up to its cap", async ({ caster, tokens }) => {
    const bow = await equip(caster, "Fervor Bow", "mainHand", weaponSys("bow"), [], [{ event: "hit", action: "grant", effect: "Battle Fervor" }]);
    await bow.createEmbeddedDocuments("ActiveEffect", [{ name: "Battle Fervor", transfer: false, flags: { barbs: { maxStacks: 2 } }, system: { template: true, category: "buff", modifiers: [{ type: "multiplier", rollType: "physical", damageType: "physical", weapon: "", value: "10", onCrit: false, conditions: "", key: "" }] } }]);
    target(tokens.enemy1);
    for (let i = 0; i < 3; i++) {
        const t0 = Date.now();
        await caster.weaponAttack(bow);
        const card = await latestCard("Fervor Bow", t0);
        await click(card, "applyAll");
        await sleep(400);
    }
    equal(JSON.stringify(stacksOn(caster, "Battle Fervor")), "[2]", "one Battle Fervor at 2 stacks after 3 hits (cap 2)");
    const t0 = Date.now();
    await caster.weaponAttack(bow);
    const card = await latestCard("Fervor Bow", t0);
    equal(totalOf(card), 12, "4th attack total: 10 × (1 + 0.1 + 0.1), one pool");
});

test("damage over time ticks at the start of the bearer's turn", async ({ scene, caster, enemy1, tokens }) => {
    await enemy1.createEmbeddedDocuments("ActiveEffect", [{ name: "Bleeding (5)", system: { category: "condition", modifiers: [{ type: "dot", rollType: "all", damageType: "physical", weapon: "", value: "5", onCrit: false, conditions: "", key: "" }] } }]);
    const combat = await Combat.create({ scene: scene.id });
    await combat.createEmbeddedDocuments("Combatant", [{ tokenId: tokens.caster.id, sceneId: scene.id, initiative: 20 }, { tokenId: tokens.enemy1.id, sceneId: scene.id, initiative: 10 }]);
    await combat.startCombat();
    const before = health(enemy1);
    await combat.nextTurn();
    await until(() => health(enemy1) < before, "the bleed tick", 6000).catch(() => {});
    equal(before - health(enemy1), 5, "Enemy 1's health after its turn starts (bleed 5, no AC)");
    await combat.delete();
});

test("a potion heals and is used up", async ({ caster }) => {
    const potion = await equip(caster, "Healing Potion", "none", { quantity: 2, use: { enabled: true, target: "self", heal: "50", restoreResource: "", restore: "", consume: true, note: "" } });
    await caster.update({ "system.resources.health.value": 900 });
    await caster.useItem(potion);
    await until(() => health(caster) === 950, "the heal", 5000).catch(() => {});
    equal(health(caster), 950, "health after drinking (900 + 50)");
    equal(potion.system.quantity, 1, "potions left");
});


test("a concentrating caster rolls to keep it when damaged", async ({ caster, enemy1, tokens }) => {
    const item = await learn(caster, "Sentinel", "Grand Guardian");
    await withChoices({ concentrate: true }, () => caster.useAbility(item));
    equal(caster.effects.some((e) => e.getFlag("barbs", "concentration")), true, "concentrating");
    const bow = await equip(enemy1, "Bow", "mainHand", weaponSys("bow", "20"));
    target(tokens.caster);
    const t0 = Date.now();
    await enemy1.weaponAttack(bow);
    await click(await latestCard("Bow", t0), "applyAll");
    await sleep(1000);
    const check = game.messages.contents.filter((m) => m.timestamp >= t0 && /Concentration check/.test(m.flavor ?? "")).at(-1);
    equal(!!check, true, "a concentration check was rolled");
    equal(check?.flavor?.match(/DC (\d+)/)?.[1], "40", "check vs DC 40 (twice the 20 damage)");
});

const bowSystem = (damage = "10") => ({ weapon: { category: "bow", damage, damageType: "physical", scaling: "none", critChance: 0, critModifier: 100 } });
async function attackWith(caster, weapon, after) {
    await caster.weaponAttack(weapon);
    return latestCard(weapon.name, after);
}
const pools = (card) => JSON.stringify(card.getFlag("barbs", "card").damage.multipliers);

test("gear scope: ring vs held bow", async ({ caster, tokens }) => {
    await equip(caster, "Ring of Power", "ring", {}, [{ type: "multiplier", value: "20" }]);
    const bow = await equip(caster, "Test Bow", "mainHand", bowSystem("10"), [{ type: "multiplier", value: "50" }]);
    target(tokens.enemy1);
    let t0 = Date.now();
    let card = await attackWith(caster, bow, t0);
    equal(totalOf(card), 17, "bow attack total (10 × (1 + 0.2 + 0.5), one pool)");
    // A spell while the bow is held: the bow's mods apply to non-physical rolls while held.
    const spell = await learn(caster, "Aeromancer", "Wind Slash");
    t0 = Date.now();
    await withChoices({}, () => caster.useAbility(spell));
    card = await latestCard("Wind Slash", t0);
    // Unequip the bow: the spell only gets the ring.
    await bow.update({ "system.equipped": false });
    t0 = Date.now();
    await withChoices({}, () => caster.useAbility(spell));
    card = await latestCard("Wind Slash", t0);
    // An offhand dagger's bonus shouldn't ride on a main-hand attack.
    await bow.update({ "system.equipped": true });
    await equip(caster, "Offhand Dagger", "offhand", { weapon: { category: "shortblade", damage: "1", damageType: "physical", scaling: "none", critChance: 0, critModifier: 100 } }, [{ type: "multiplier", value: "100" }]);
    t0 = Date.now();
    card = await attackWith(caster, bow, t0);
    equal(totalOf(card), 17, "main-hand bow attack total with an offhand dagger's +100% (should still be 17)");
});

test("ammo: arrows add fire, get used, come back on undo", async ({ caster, tokens }) => {
    const bow = await equip(caster, "Test Bow", "mainHand", bowSystem("10"));
    const arrows = await equip(caster, "Fire Arrows", "none", { ammo: true, quantity: 5 }, [{ type: "damage", damageType: "fire", value: "5" }]);
    target(tokens.enemy1);
    const t0 = Date.now();
    const card = await attackWith(caster, bow, t0);
    equal(card.getFlag("barbs", "card").damage.hits[0], { physical: 10, fire: 5 }, "hit");
    equal(arrows.system.quantity, 4, "arrows left");
    await click(card, "undo");
    await until(() => arrows.system.quantity === 5, "the arrow to come back", 5000).catch(() => {});
    equal(arrows.system.quantity, 5, "arrows after undo");
    // A melee weapon doesn't fire them.
    await bow.update({ "system.equipped": false });
    const sword = await equip(caster, "Test Sword", "mainHand", { weapon: { category: "longblade", damage: "10", damageType: "physical", scaling: "none", critChance: 0, critModifier: 100 } });
    const t1 = Date.now();
    const melee = await attackWith(caster, sword, t1);
    equal(melee.getFlag("barbs", "card").damage.hits[0], { physical: 10 }, "sword hit (no arrow)");
    equal(arrows.system.quantity, 5, "arrows after the sword attack");
});

test("Analytical Shooter: Keep aiming on the Actions tab, then shoot", async ({ caster, tokens }) => {
    const bow = await equip(caster, "Test Bow", "mainHand", bowSystem("10"));
    const item = await learn(caster, "Sniper", "Analytical Shooter");
    let t0 = Date.now();
    await withChoices({ concentrate: true }, () => caster.useAbility(item));
    const buffs = () => caster.effects.filter((e) => e.name.startsWith("Analytical Shooter"));
    equal(buffs().length, 1, "effects named Analytical Shooter");
    equal(!!buffs()[0]?.getFlag("barbs", "concentration"), true, "is it the Concentrating effect");
    const sheet = caster.sheet;
    await sheet.render({ force: true, tab: "actions" });
    await until(() => sheet.element?.querySelector('[data-action="useEffectAction"]'), "the Keep aiming button");
    for (let i = 0; i < 2; i++) {
        const button = sheet.element.querySelector('[data-action="useEffectAction"]');
        button.click();
        await until(() => (buffs()[0]?.getFlag("barbs", "stacks") ?? 0) === i + 1, `stack ${i + 1}`);
        await sleep(300);
    }
    equal(buffs()[0]?.getFlag("barbs", "stacks"), 2, "stacks after two Keep aiming");
    await sheet.close();
    target(tokens.enemy1);
    t0 = Date.now();
    const card = await attackWith(caster, bow, t0);
    const crit = card.content.match(/Crit chance (\d+)%/)?.[1];
    equal(Number(crit), 40, "crit chance on the shot (20 + 2 × 10)");
    await sleep(500);
    equal(buffs().length, 0, "buff gone after the shot");
    equal(caster.effects.filter((e) => e.getFlag("barbs", "concentration")).length, 0, "concentration over");
});

test("a block absorbs an incoming attack and is used up", async ({ caster, enemy1, tokens }) => {
    const intercept = await learn(caster, "Soldier", "Intercept");
    await withChoices({}, () => caster.useAbility(intercept));
    const blocks = () => caster.effects.filter((e) => (e.system.block ?? 0) > 0);
    equal(blocks().length, 1, "blocks on the caster");
    const shot = await learn(enemy1, "Sniper", "Bola Shot");
    target(tokens.caster);
    const t0 = Date.now();
    await withChoices({ spotting: false }, () => enemy1.useAbility(shot));
    const card = await latestCard("Bola Shot", t0);
    const before = health(caster);
    await click(card, "applyAll");
    await sleep(800);
    equal(before - health(caster), 0, "damage taken through a 100% block");
    equal(blocks().length, 0, "blocks left");
});

test("undo on a damage message restores health", async ({ caster, enemy1, tokens }) => {
    const bow = await equip(caster, "Test Bow", "mainHand", bowSystem("10"));
    target(tokens.enemy1);
    const t0 = Date.now();
    const card = await attackWith(caster, bow, t0);
    const before = health(enemy1);
    await click(card, "applyAll");
    await until(() => health(enemy1) < before, "damage");
    const damageMsg = game.messages.contents.filter((m) => m.timestamp >= t0 && m.getFlag("barbs", "undo")?.actorUuid === enemy1.uuid).at(-1);
    await click(damageMsg, "undo");
    await until(() => health(enemy1) === before, "health back", 5000).catch(() => {});
    equal(health(enemy1), before, "health after undoing the damage");
});

test("Smokescreen: inside-only condition comes off when they leave, and when the zone ends", async ({ caster, enemy1, enemy2, tokens, scene }) => {
    const smoke = await learn(caster, "Thief", "Smokescreen");
    // Place the 35 ft square on Enemy 1 (it covers Enemy 2 too, 15 ft away).
    const original = canvas.regions.placeRegion;
    canvas.regions.placeRegion = async (data) => {
        const shape = { ...data.shapes[0], x: tokens.enemy1.center.x, y: tokens.enemy1.center.y };
        return { shapes: [shape], polygonTree: { testPoint: () => true }, toObject: () => ({ ...foundry.utils.deepClone(data), shapes: [shape] }) };
    };
    try {
        await withChoices({}, () => caster.useAbility(smoke));
    } finally {
        canvas.regions.placeRegion = original;
    }
    await until(() => scene.regions.size > 0, "the smoke region");
    equal(scene.regions.size, 1, "regions on the scene");
    // Tokens already inside don't "enter"; walk Enemy 1 out and back in.
    const smoked = (a) => a.effects.some((e) => e.name === "Smokescreen");
    await tokens.enemy1.document.update({ x: 1600, y: 600 }, { animate: false });
    await sleep(500);
    await tokens.enemy1.document.update({ x: 500, y: 600 }, { animate: false });
    await until(() => smoked(enemy1), "Smokescreen on Enemy 1 after walking in", 5000).catch(() => {});
    equal(smoked(enemy1), true, "Enemy 1 smoked after walking in");
    await tokens.enemy1.document.update({ x: 1600, y: 600 }, { animate: false });
    await sleep(800);
    equal(smoked(enemy1), false, "Enemy 1 smoked after walking out");
    await tokens.enemy1.document.update({ x: 500, y: 600 }, { animate: false });
    await until(() => smoked(enemy1), "Smokescreen again", 5000).catch(() => {});
    const zoneEffect = caster.effects.find((e) => e.name.startsWith("Zone:"));
    equal(!!zoneEffect, true, "caster has the Zone: effect");
    await zoneEffect?.delete();
    await sleep(1000);
    equal(scene.regions.size, 0, "regions after the zone ends");
    equal(smoked(enemy1), false, "Enemy 1 smoked after the zone ends");
});

test("an unblockable attack is decided when it's rolled, and goes through a block", async ({ caster, enemy1, tokens }) => {
    const intercept = await learn(enemy1, "Soldier", "Intercept");
    await withChoices({}, () => enemy1.useAbility(intercept));
    const blocks = () => enemy1.effects.filter((e) => (e.system.block ?? 0) > 0);
    equal(blocks().length, 1, "Enemy 1's blocks");
    const bow = await equip(caster, "Piercing Bow", "mainHand", weaponSys("bow"), [{ type: "unblockable", value: "100" }]);
    target(tokens.enemy1);
    const t0 = Date.now();
    await caster.weaponAttack(bow);
    const card = await latestCard("Piercing Bow", t0);
    equal(card.getFlag("barbs", "card").damage.unblockableChance, 100, "the card says it's unblockable");
    const before = health(enemy1);
    await click(card, "applyAll");
    await until(() => health(enemy1) < before, "damage");
    equal(before - health(enemy1), 10, "damage through the block");
    equal(blocks().length, 1, "the block isn't used up");
});

test("Evasion: a landed hit's roll is an icon on the damage message; a dodge gets its own message", async ({ caster, enemy1, enemy2, tokens }) => {
    const bow = await equip(caster, "Bow", "mainHand", weaponSys("bow"));
    await enemy1.update({ "system.overrides.evasion": 0 });
    await enemy2.update({ "system.overrides.evasion": 100 });
    for (const [token, actor, dodges] of [[tokens.enemy1, enemy1, false], [tokens.enemy2, enemy2, true]]) {
        target(token);
        const t0 = Date.now();
        await caster.weaponAttack(bow);
        const card = await latestCard("Bow", t0);
        const before = health(actor);
        await click(card, "applyAll", { shift: false });
        await sleep(600);
        const msg = game.messages.contents.filter((m) => m.timestamp >= t0 && m.id !== card.id).at(-1);
        const icon = new DOMParser().parseFromString(msg?.content ?? "", "text/html").querySelector(".roll-property");
        if (dodges) {
            equal(health(actor), before, `${actor.name} (100% Evasion) takes nothing`);
            assert(/dodges/.test(msg?.content ?? ""), `${actor.name}'s message says it dodged`);
            assert(/needs 1\+/.test(msg?.content ?? ""), "and shows the roll's threshold");
        } else {
            equal(before - health(actor), 10, `${actor.name} (0% Evasion) takes the hit`);
            assert(icon && /Evasion 0%/.test(icon.dataset.tooltip ?? ""), "the damage message has the Evasion icon");
            assert(icon.classList.contains("muted"), "dimmed, since the hit landed");
        }
    }
});

test("Ice Spear: everyone it hits rolls Evasion", async ({ caster, enemy1, enemy2, tokens }) => {
    await enemy1.update({ "system.overrides.evasion": 100 });
    await enemy2.update({ "system.overrides.evasion": 0 });
    const spear = await learn(caster, "Cryomancer", "Ice Spear");
    const original = canvas.regions.placeRegion;
    canvas.regions.placeRegion = async (data) => {
        const s0 = data.shapes[0];
        const to = tokens.enemy2.center;
        const rotation = Math.toDegrees(Math.atan2(to.y - s0.y, to.x - s0.x));
        const inside = new Set([tokens.enemy1, tokens.enemy2].map((t) => `${t.center.x},${t.center.y}`));
        return { shapes: [{ ...s0, rotation }], polygonTree: { testPoint: (p) => inside.has(`${p.x},${p.y}`) }, toObject: () => ({ ...data }) };
    };
    const t0 = Date.now();
    try { await withChoices({}, () => caster.useAbility(spear)); } finally { canvas.regions.placeRegion = original; }
    const card = await latestCard("Ice Spear", t0);
    equal(card.getFlag("barbs", "card").damage.evadable, true, "the card is dodgeable");
    const [b1, b2] = [health(enemy1), health(enemy2)];
    await click(card, "applyAll", { shift: false });
    await sleep(800);
    equal(health(enemy1), b1, "Enemy 1 (100% Evasion) dodges");
    assert(health(enemy2) < b2, "Enemy 2 (0% Evasion) is hit anyway: a dodge doesn't stop the spear");
    const dodgedMsg = game.messages.contents.filter((m) => m.timestamp >= t0 && /dodges/.test(m.content)).at(-1);
    assert(dodgedMsg, "Enemy 1's dodge is posted");
});

test("Apply posts one message per target for damage and conditions, with one undo for both", async ({ caster, enemy1, enemy2, tokens }) => {
    await enemy1.update({ "system.overrides.conditionResist": 0 });
    await enemy2.update({ "system.overrides.conditionResist": 100 });
    const item = await learn(caster, "Sniper", "Bola Shot");
    for (const [token, actor, resists] of [[tokens.enemy1, enemy1, false], [tokens.enemy2, enemy2, true]]) {
        target(token);
        const t0 = Date.now();
        await withChoices({ spotting: false }, () => caster.useAbility(item));
        const card = await latestCard("Bola Shot", t0);
        const before = health(actor);
        await click(card, "applyAll", { shift: false });
        await sleep(700);
        const msgs = game.messages.contents.filter((m) => m.timestamp >= t0 && m.id !== card.id);
        equal(msgs.length, 1, `messages for ${actor.name}'s hit`);
        const chip = new DOMParser().parseFromString(msgs[0].content, "text/html").querySelector(".condition-chip");
        assert(chip && /Slowed/.test(chip.textContent), "the message lists Slowed");
        assert(/Condition Resist vs Slowed/.test(chip.dataset.tooltip ?? ""), "with the resist roll on hover");
        equal(chip.classList.contains("missed"), resists, `struck through only if resisted (${actor.name})`);
        equal(actor.statuses.has("slowed"), !resists, `${actor.name} Slowed`);
        if (!resists) {
            await click(msgs[0], "undo");
            await sleep(600);
            equal(health(actor), before, "undo gives the health back");
            equal(actor.statuses.has("slowed"), false, "and takes Slowed off");
        }
    }
});

test("Natural Precognition: +30 and the armor's penalties to it cancelled", async ({ caster }) => {
    await caster.update({ "system.overrides.ac": 50 });
    await equip(caster, "Heavy Plate", "body", {}, [
        { type: "stat", key: "system.stats.ac.bonus", value: "-10" },
        { type: "stat", key: "system.stats.ac.multiplier", value: "-20" },
    ]);
    equal(caster.system.derived.stats.ac.value, 32, "AC in the armor: (50 - 10) × 0.8");
    const item = await learn(caster, "Vastwood Knight", "Natural Precognition");
    // Allies within 50 ft: the caster's included. The area is a circle around the caster, so no aiming needed.
    const t0 = Date.now();
    await withChoices({ stat: "ac", resource: "stamina" }, () => caster.useAbility(item));
    const card = await latestCard("Natural Precognition", t0);
    target(canvas.tokens.placeables.find((t) => t.actor?.id === caster.id));
    await click(card, "applyAll");
    await until(() => caster.effects.some((e) => e.name === "Natural Precognition"), "the buff");
    equal(caster.system.derived.stats.ac.value, 80, "AC with the buff: 50 + 30, the armor's -10 and -20% ignored");
});

/** Type into a field as a person would (value, cursor at the end, input event). */
function typeInto(input, text) {
    input.focus();
    input.value = text;
    input.setSelectionRange(text.length, text.length);
    input.dispatchEvent(new Event("input", { bubbles: true }));
}
const suggestions = () => [...(document.querySelectorAll("#autocomplete li") ?? [])].map((li) => li.dataset.identifier);
function pickSuggestion(identifier) {
    const li = document.querySelector(`#autocomplete li[data-identifier="${identifier}"]`);
    assert(li, `suggestion ${identifier} (have: ${suggestions().join(", ")})`);
    li.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    li.click();
}

test("effect editor: Conditions and Value autocomplete", async ({ caster }) => {
    const [effect] = await caster.createEmbeddedDocuments("ActiveEffect", [
        { name: "Completion Test", system: { modifiers: [{ type: "multiplier", value: "10", conditions: "" }] } },
    ]);
    const sheet = effect.sheet;
    await sheet.render({ force: true });
    try {
        const conditions = await until(() => sheet.element?.querySelector('input[name="system.modifiers.0.conditions"]'), "the Conditions field");
        // The compendium's names load in the background; ability tags are among them.
        typeInto(conditions, "ability:tag:sp");
        await until(() => suggestions().includes("ability:tag:spell"), "ability tags from the compendium");
        typeInto(conditions, "weapon:bow, target:");
        await until(() => suggestions().includes("target:status:"), "target: drilling down");
        pickSuggestion("target:status:");
        await until(() => suggestions().includes("target:status:prone"), "the statuses after picking target:status:");
        pickSuggestion("target:status:prone");
        equal(conditions.value, "weapon:bow, target:status:prone", "the picked fact replaced the word being typed");
        typeInto(conditions, "!self:this-turn:ability:tag:spell&area:li");
        await until(() => suggestions().includes("area:line"), "the fact after & completes on its own");
        pickSuggestion("area:line");
        equal(conditions.value, "!self:this-turn:ability:tag:spell&area:line", "only the part after & was replaced");
        typeInto(conditions, "weapon:bow, target:health:percent < 3");
        await new Promise((r) => setTimeout(r, 100));
        equal(suggestions().length && document.querySelector("#autocomplete:popover-open") ? "open" : "closed", "closed", "no suggestions for a number");

        const value = sheet.element.querySelector('input[name="system.modifiers.0.value"]');
        typeInto(value, "10 + @self.he");
        await until(() => suggestions().includes("@self.health.percent"), "@self.health.* values");
        pickSuggestion("@self.health.percent");
        equal(value.value, "10 + @self.health.percent");
    } finally {
        await sheet.close();
        ui.autocomplete?.dismiss?.();
    }
});

test("chat: right-click an attack card for its roll facts", async ({ caster, tokens }) => {
    const bow = await equip(caster, "Facts Bow", "mainHand", bowSystem("10"));
    target(tokens.enemy1);
    const t0 = Date.now();
    const card = await attackWith(caster, bow, t0);
    const li = await until(() => ui.chat.element?.querySelector(`.message[data-message-id="${card.id}"]`), "the card in the chat log");
    li.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
    const entry = await until(
        () => [...document.querySelectorAll("#context-menu li")].find((e) => e.textContent.includes("View roll facts")),
        "the View roll facts entry",
    );
    entry.click();
    const dialog = await until(() => document.querySelector(".barbs-facts-dialog"), "the facts dialog");
    try {
        const text = dialog.textContent;
        for (const fact of ["roll:physical", "weapon:bow", "weapon:ranged", "ranged", "hand:main"]) assert(text.includes(fact), `shows ${fact}`);
        assert(text.includes("(Facts Bow)"), "item:<id> facts name the item");
        assert(text.includes(tokens.enemy1.name), "lists the target");
        assert(text.includes("target:health:percent:"), "with the target's facts");
    } finally {
        dialog.querySelector('button[data-action="ok"]')?.click();
    }
});

test("stat bonus rows count once, however often the actor updates", async ({ caster }) => {
    await caster.update({ "system.overrides.ac": 10 });
    await caster.createEmbeddedDocuments("ActiveEffect", [{ name: "Plus Five", system: { modifiers: [{ type: "stat", key: "system.stats.ac.bonus", value: "5" }] } }]);
    for (let i = 0; i < 3; i++) await caster.update({ "system.details.biography": `pass ${i}` });
    caster.prepareData();
    equal(caster.system.derived.stats.ac.value, 15, "10 AC + 5, not + 5 per update");
});

/** A second character with a token next to the first, for "the same buff from someone else". */
async function secondCaster(scene) {
    const actor = await makeActor("Caster 2", "character");
    const data = (await actor.getTokenDocument({ x: 200, y: 400, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY, actorLink: true })).toObject();
    const [doc] = await scene.createEmbeddedDocuments("Token", [data]);
    await until(() => canvas.tokens.get(doc.id), "Caster 2's token");
    return actor;
}
const stacksOn = (actor, name) => actor.effects.filter((e) => e.name === name).map((e) => e.getFlag("barbs", "stacks") ?? 1);

test("stacking: the same buff again adds a stack (up to its max), not a copy", async ({ caster }) => {
    const moonwalk = await learn(caster, "Dancer", "Moonwalk");
    const speed = () => caster.system.derived.stats.speed.value;
    const base = speed();
    for (let i = 0; i < 5; i++) await withChoices({ combo: false }, () => caster.useAbility(moonwalk));
    await until(() => stacksOn(caster, "Moonwalk")[0] === 4, "4 stacks");
    equal(JSON.stringify(stacksOn(caster, "Moonwalk")), "[4]", "one Moonwalk effect, 4 stacks (its max), after 5 casts");
    equal(speed(), base + 40, "+10 speed per stack");
});

test("stacking: someone else's copy is separate; undo takes back one stack", async ({ caster, enemy1, tokens, scene }) => {
    const other = await secondCaster(scene);
    const dance = await learn(caster, "Dancer", "Belly Dance");
    const otherDance = await learn(other, "Dancer", "Belly Dance");
    const name = "Belly Dance (10% Weaken)";
    target(tokens.enemy1);
    const applyFrom = async (actor, item) => {
        const t0 = Date.now();
        await withChoices({ combo: false }, () => actor.useAbility(item));
        await click(await latestCard("Belly Dance", t0), "applyAll");
        return t0;
    };
    await applyFrom(caster, dance);
    const second = await applyFrom(caster, dance);
    equal(JSON.stringify(stacksOn(enemy1, name)), "[2]", "the same caster twice: one effect, 2 stacks");
    const weaken = enemy1.effects.find((e) => e.name === name).system.modifiers[0].value;
    equal(weaken, "(-10) * 2", "its Weaken counts per stack");
    await applyFrom(other, otherDance);
    equal(JSON.stringify(stacksOn(enemy1, name).sort()), "[1,2]", "another caster's is its own copy");
    // Undo the first caster's second application: back to one stack.
    const msg = game.messages.contents.filter((m) => m.timestamp >= second && m.getFlag("barbs", "undo")?.actorUuid === enemy1.uuid)[0];
    await click(msg, "undo");
    await until(() => JSON.stringify(stacksOn(enemy1, name).sort()) === "[1,1]", "the undone stack");
});

/**
 * The Charge staff, built from the effect editor's parts: a "Charge" template (stacking, ends with combat), and the
 * staff's own effect with the bonuses, aura, triggers, and button that read and spend it.
 */
async function chargeStaff(actor) {
    const spellAttack = "ability:tag:spell, ability:tag:attack";
    const staff = await equip(
        actor,
        "Stormcaller",
        "mainHand",
        weaponSys("staff"),
        [
            { type: "multiplier", value: "20 * @self.stacks.charge", conditions: spellAttack },
            { type: "multiplier", value: "20 * @self.stacks.charge", conditions: `${spellAttack}, area:line` },
        ],
        [
            { event: "turnEnd", conditions: "!self:this-turn:ability:tag:spell", action: "grant", effect: "Charge" },
            { event: "attack", conditions: spellAttack, action: "removeStacks", effect: "Charge" },
            { event: "use", label: "Expend 3 Charge", actionType: "free", action: "removeStacks", effect: "Charge", value: "3" },
            { event: "use", label: "Expend 3 Charge", actionType: "free", action: "note", value: "A special Major Action this turn, for casting a spell." },
            { event: "combatEnd", action: "restore", type: "mana", value: "20 * @self.stacks.charge" },
        ],
    );
    const main = staff.effects.contents[0];
    await main.update({ "system.pulse": { formula: "50 * @self.stacks.charge", damageType: "physical", radius: 50, affects: "enemies", when: "end", trueDamage: true } });
    await staff.createEmbeddedDocuments("ActiveEffect", [
        { name: "Charge", transfer: false, system: { template: true, endsWithCombat: true }, flags: { barbs: { maxStacks: 999 } } },
    ]);
    return staff;
}

test("Charge staff: stacks, spends, aura, button, and mana at the end", async ({ caster, tokens, scene }) => {
    await chargeStaff(caster);
    const slash = await learn(caster, "Aeromancer", "Wind Slash");
    const pump = await learn(caster, "Aquamancer", "Hydro Pump");
    const percent = (card) => Object.values(card.getFlag("barbs", "card").damage.multipliers).flat().reduce((a, [, p]) => a + p, 0);
    const aimLine = () => {
        const original = canvas.regions.placeRegion;
        canvas.regions.placeRegion = async (data) => {
            const s0 = data.shapes[0];
            const to = tokens.enemy2.center;
            const rotation = Math.toDegrees(Math.atan2(to.y - s0.y, to.x - s0.x));
            const inside = new Set([tokens.enemy1, tokens.enemy2].map((t) => `${t.center.x},${t.center.y}`));
            return { shapes: [{ ...s0, rotation }], polygonTree: { testPoint: (p) => inside.has(`${p.x},${p.y}`) }, toObject: () => ({ ...data }) };
        };
        return () => (canvas.regions.placeRegion = original);
    };
    const cast = async (item, title) => {
        const t = Date.now();
        const restore = item === pump ? aimLine() : () => {};
        try { await withChoices({}, () => caster.useAbility(item)); } finally { restore(); }
        return latestCard(title, t);
    };
    // Each spell's multipliers without any Charge (out of combat, so nothing is remembered for the turn).
    target(tokens.enemy1);
    const slashBase = percent(await cast(slash, "Wind Slash"));
    const pumpBase = percent(await cast(pump, "Hydro Pump"));
    const charge = () => caster.effects.filter((e) => e.name === "Charge").map((e) => e.getFlag("barbs", "stacks") ?? 1)[0] ?? 0;
    const combat = await Combat.create({ scene: scene.id, active: true });
    await combat.createEmbeddedDocuments(
        "Combatant",
        [tokens.caster, tokens.enemy1, tokens.enemy2].map((t, i) => ({ tokenId: t.id, sceneId: scene.id, actorId: t.actor.id, initiative: 30 - 10 * i })),
    );
    await combat.startCombat();
    const auras = (after) => game.messages.contents.filter((m) => m.timestamp >= after && m.getFlag("barbs", "card")?.sourceName === "Caster's Stormcaller");
    /** End turns until it's the caster's again (a full round), or just the caster's own turn. */
    const endTurn = async () => {
        const before = combat.turn;
        await combat.nextTurn();
        await until(() => combat.turn !== before, "the next turn");
        await sleep(400);
    };
    const round = async () => { for (let i = 0; i < 3; i++) await endTurn(); };
    try {
        equal(combat.combatant.actor.id, caster.id, "the caster goes first");
        // 1. End the turn without casting: a Charge, and the aura (50 per stack, ignoring defenses) at every turn's end.
        let t0 = Date.now();
        await endTurn();
        await until(() => charge() === 1, "a Charge after a turn with no spell");
        const aura = await until(() => auras(t0)[0], "the aura card");
        const flags = aura.getFlag("barbs", "card");
        equal(flags.damage.trueDamage, true, "the aura ignores defenses");
        equal(sum(flags.damage.hits[0]), 50, "50 per Charge stack");
        equal(flags.targets.length, 2, "both enemies are within 50 ft");
        await endTurn();
        await endTurn();
        equal(auras(t0).length, 1, "the aura goes off at the end of the bearer's turn only");

        // 2. Cast an attack spell: it spends every Charge for +20% each, and this turn gives no Charge.
        target(tokens.enemy1);
        let card = await cast(slash, "Wind Slash");
        equal(percent(card) - slashBase, 20, "+20% from one Charge");
        await until(() => charge() === 0, "the Charge spent");
        await until(() => (caster.getFlag("barbs", "turnAttacks") ?? []).some((a) => a.includes("ability:tag:spell")), "the spell remembered for this turn", 3000);
        t0 = Date.now();
        await endTurn();
        await sleep(600);
        equal(charge(), 0, "no Charge after a turn with an attack spell");
        equal(auras(t0).length, 0, "no aura card with no Charge");
        await endTurn();
        await endTurn();

        // 3. Three quiet turns build 3 Charges; the button spends them.
        for (let i = 0; i < 3; i++) await round();
        equal(charge(), 3, "3 Charges after three quiet turns");
        const sheet = caster.sheet;
        await sheet.render({ force: true, tab: "actions" });
        const press = async () => {
            const button = await until(() => sheet.element?.querySelector('[data-action="useEffectAction"][data-label="Expend 3 Charge"]'), "the Expend 3 Charge button");
            button.click();
            await sleep(600);
        };
        const reminders = (after) => game.messages.contents.filter((m) => m.timestamp >= after && m.content.includes("special Major Action")).length;
        t0 = Date.now();
        await press();
        await until(() => charge() === 0, "the button's 3 Charges spent");
        equal(reminders(t0), 1, "the button's reminder");
        await press();
        equal(reminders(t0), 1, "no second reminder without 3 Charges");
        await sheet.close();

        // 4. A line spell gets 40% per Charge.
        for (let i = 0; i < 2; i++) await round();
        equal(charge(), 2, "2 Charges");
        card = await cast(pump, "Hydro Pump");
        assert(card.getFlag("barbs", "card").damage.rollOptions.includes("area:line"), "the line's shape is a fact");
        equal(percent(card) - pumpBase, 80, "+40% per Charge on a line, two Charges");
        await until(() => charge() === 0, "the Charges spent");

        // 5. Leftover Charges become mana when combat ends, and the Charges go. (The turn Hydro Pump was cast in
        // gives none, so three rounds make two.)
        for (let i = 0; i < 3; i++) await round();
        equal(charge(), 2, "2 Charges left");
        const mana = caster.system.resources.mana.value;
        await combat.delete();
        await until(() => caster.system.resources.mana.value === mana + 40, `20 mana per Charge (had ${mana})`);
        await until(() => charge() === 0, "the Charges gone with the combat");
        equal(caster.getFlag("barbs", "turnAttacks") ?? null, null, "no turn memory left behind");
    } finally {
        if (game.combats.get(combat.id)) await combat.delete();
    }
});

test("Power Spike: rebuilds your buff at 150% with half its time left, and undoes", async ({ caster, tokens }) => {
    const buff = async (className, name) => {
        const item = await learn(caster, className, name);
        target(tokens.caster);
        const t0 = Date.now();
        await withChoices({ reaction: false }, () => caster.useAbility(item));
        await click(await latestCard(name, t0), "applyAll");
        return until(() => caster.effects.find((e) => e.name === name), name);
    };
    const spike = await learn(caster, "Symbiote", "Power Spike");
    const cast = async (effect) => {
        target(tokens.caster);
        const t0 = Date.now();
        await withChoices({ buff: effect.id }, () => caster.useAbility(spike));
        return t0;
    };
    const speed = () => caster.system.derived.stats.speed.value;
    const base = speed();
    let bolster = await buff("Symbiote", "Bolster Speed");
    equal(speed(), base + 30, "Bolster Speed: +30");
    equal(bolster._source.duration.value, 5, "1 minute is 5 rounds");

    const t0 = await cast(bolster);
    await until(() => speed() === base + 45, "+45 speed after the spike");
    bolster = caster.effects.find((e) => e.name === "Bolster Speed");
    equal(bolster._source.duration.value, 2, "half of 5 rounds left, rounded down to a round: 2");
    equal(bolster.getFlag("barbs", "cast").context.effectiveness, 1.5, "cast at 150% now");
    const msg = await until(() => game.messages.contents.find((m) => m.timestamp >= t0 && m.content.includes("is Power Spiked")), "the spike message");
    assert(msg.content.includes("150% effectiveness, 20 seconds left"), `the message: ${msg.content}`);

    // Spiking again compounds; undoing that spike puts the first back.
    const t1 = await cast(bolster);
    // 30 × 1.5 × 1.5 = 67.5, and speed is a whole number.
    await until(() => speed() === Math.round(base + 67.5), `+67.5 after a second spike (have ${speed() - base})`);
    const again = await until(() => game.messages.contents.find((m) => m.timestamp >= t1 && m.content.includes("is Power Spiked")), "the second message");
    await click(again, "undo");
    await until(() => speed() === base + 45, "undo puts the first spike back");

    // An hour-long buff halves to 30 minutes (by 10-minute steps).
    const mind = await buff("Symbiote", "Strengthen Mind");
    await cast(mind);
    await until(() => caster.effects.find((e) => e.name === "Strengthen Mind")?.duration.units === "minutes", "the spiked Strengthen Mind");
    const spiked = caster.effects.find((e) => e.name === "Strengthen Mind");
    equal(`${spiked._source.duration.value} ${spiked._source.duration.units}`, "30 minutes", "1 hour → 30 minutes");
    equal(Number(spiked.system.modifiers[0].value), 45, "+30 skills → +45");
});

test("effects panel: hovering an effect says what it does", async ({ caster, tokens }) => {
    canvas.tokens.releaseAll();
    tokens.caster.control({ releaseOthers: true });
    const arc = await learn(caster, "Air Duelist", "Arc of Air");
    await withChoices({}, () => caster.useAbility(arc));
    const moonwalk = await learn(caster, "Dancer", "Moonwalk");
    for (let i = 0; i < 3; i++) await withChoices({ combo: false }, () => caster.useAbility(moonwalk));
    const tip = (name) =>
        until(() => {
            const icon = [...document.querySelectorAll("#barbs-effects-panel [data-tooltip-html]")].find((e) => e.dataset.tooltipHtml.includes(`<h4>${name}</h4>`));
            return icon?.dataset.tooltipHtml;
        }, `${name} in the effects panel`);
    const arcTip = await tip("Arc of Air");
    assert(arcTip.includes("<li>Additional 2d8 air magic damage for bow attacks</li>"), `Arc of Air's tooltip: ${arcTip}`);
    const walkTip = await until(async () => ((await tip("Moonwalk")).includes("+30") ? tip("Moonwalk") : null), "Moonwalk at 3 stacks");
    assert(/Movement Speed \+30/.test(walkTip), `Moonwalk's tooltip shows the stacked total: ${walkTip}`);

    // Formulas are worked out at the current stacks, and bookkeeping (its button, ending concentration) isn't listed.
    const shooter = await learn(caster, "Sniper", "Analytical Shooter");
    await withChoices({ concentrate: true }, () => caster.useAbility(shooter));
    const aimed = await until(() => caster.effects.find((e) => e.name.startsWith("Analytical Shooter")), "Analytical Shooter");
    await aimed.setFlag("barbs", "stacks", 2);
    const shotTip = await until(async () => ((await tip(aimed.name)).includes("+40%") ? tip(aimed.name) : null), "Analytical Shooter at 2 stacks");
    assert(shotTip.includes("<li>+40% crit chance for ranged weapon attacks</li>"), `20 + 10 × 2: ${shotTip}`);
    assert(shotTip.includes("<li>+100% crit damage for ranged weapon attacks</li>"), `50 + 25 × 2: ${shotTip}`);
    assert(!/@effect|end the concentration|Button:/.test(shotTip), `no formulas or bookkeeping lines: ${shotTip}`);
});

/** Answer the next dialog by ticking every checkbox in it (the reroll picker), then run fn. */
async function tickingEverything(fn) {
    const api = foundry.applications.api.DialogV2;
    const original = api.input;
    api.input = async (config) => {
        const form = document.createElement("form");
        form.innerHTML = config.content ?? "";
        return Object.fromEntries([...form.querySelectorAll("input[type=checkbox][name]")].map((el) => [el.name, true]));
    };
    try {
        return await fn();
    } finally {
        api.input = original;
    }
}
async function contextMenu(message, label) {
    const li = await until(() => ui.chat.element?.querySelector(`.message[data-message-id="${message.id}"]`), "the message in the chat log");
    li.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
    return until(() => [...document.querySelectorAll("#context-menu li")].find((e) => e.textContent.includes(label)), `the ${label} entry`, 3000).catch(() => null);
}

test("Vastwood Sovereignty: a Major Action for an hour, bigger dice, skill modifiers, and rerolls", async ({ caster, enemy1, tokens }) => {
    const precognition = await learn(caster, "Vastwood Knight", "Natural Precognition");
    await until(() => caster.items.some((i) => i.type === "passive" && i.name === "Vastwood Sovereignty"), "the class passive");
    equal(caster.items.filter((i) => i.type === "passive").length, 1, "one passive, not two");
    const stamina = () => caster.system.resources.stamina.value;
    const costOf = async () => {
        const before = stamina();
        await withChoices({ stat: "ac", resource: "stamina" }, () => caster.useAbility(precognition));
        await until(() => stamina() < before, "the cost paid");
        return before - stamina();
    };
    equal(await costOf(), 30, "Natural Precognition costs 30 without Sovereignty");
    const sheet = caster.sheet;
    await sheet.render({ force: true, tab: "actions" });
    const press = async () => {
        (await until(() => sheet.element?.querySelector('[data-action="passiveAction"][data-key="activate"]'), "the Activate button")).click();
        await sleep(600);
    };
    await press();
    const sovereign = () => caster.effects.filter((e) => e.name === "Vastwood Sovereignty");
    await until(() => sovereign().length === 1, "the Sovereignty effect");
    equal(`${sovereign()[0]._source.duration.value} ${sovereign()[0]._source.duration.units}`, "1 hours", "for an hour");
    await press();
    equal(sovereign().length, 1, "only once per rest");
    equal(await costOf(), 15, "and half with it on, without being asked");
    await sheet.close();

    // Skill checks: the modifier (STR 4 here) is 50% bigger.
    await caster.update({ "system.attributes.str.value": 4 });
    let t0 = Date.now();
    await caster.skillCheck("Athletics", { dc: 1 });
    const check = await until(() => game.messages.contents.find((m) => m.timestamp >= t0 && m.getFlag("barbs", "skillCheck")), "the skill check");
    const strTotal = caster.system.derived.attributes.str.total;
    assert(check.rolls[0].formula.includes(`Vastwood Sovereignty: ${strTotal} → ${Math.round(strTotal * 1.5)}`), `the modifier: ${check.rolls[0].formula}`);
    const d100 = check.rolls[0].dice[0].results[0].result;
    await tickingEverything(async () => (await contextMenu(check, "Reroll dice")).click());
    await until(() => game.messages.get(check.id).rolls[0].dice[0].results[0].barbsRerolled, "the d100 rerolled");
    const rerolled = game.messages.get(check.id);
    assert(rerolled.rolls[0].dice[0].results[0].result >= d100, "kept the better");
    assert(rerolled.flavor.includes("Vastwood Sovereignty reroll"), `says so: ${rerolled.flavor}`);
    equal(await contextMenu(rerolled, "Reroll dice"), null, "each die only once");
    document.querySelector("#context-menu")?.remove();

    // An ability's damage dice are a size bigger, and rerolling them redraws the card with the new damage.
    const slash = await learn(caster, "Aeromancer", "Wind Slash");
    target(tokens.enemy1);
    t0 = Date.now();
    await withChoices({}, () => caster.useAbility(slash));
    const card = await latestCard("Wind Slash", t0);
    const part = () => game.messages.get(card.id).getFlag("barbs", "render").result.hits[0].parts[0];
    assert(part().formula.includes("d10"), `6d8 became d10s: ${part().formula}`);
    const before = sum(card.getFlag("barbs", "card").damage.hits[0]);
    await tickingEverything(async () => (await contextMenu(card, "Reroll dice")).click());
    await until(() => game.messages.get(card.id).content.includes("Vastwood Sovereignty reroll"), "the redrawn card");
    const after = sum(game.messages.get(card.id).getFlag("barbs", "card").damage.hits[0]);
    assert(after >= before, `no worse than before (${before} → ${after})`);
    const hp = health(enemy1);
    await click(game.messages.get(card.id), "applyAll");
    await until(() => health(enemy1) === hp - after, `Apply deals the rerolled ${after} (dealt ${hp - health(enemy1)})`);
});

test("Shrapnel Shot: a Spotted target's damage taken splashes at half, all of it on a kill; none unless Spotted", async ({ caster, enemy1, enemy2, tokens }) => {
    await equip(caster, "Test Bow", "mainHand", bowSystem("10"));
    const shot = await learn(caster, "Sniper", "Shrapnel Shot");
    // Enemy 1 has a little armor, so what it takes is less than what was rolled (but always at least 3: 6d8 is 6+);
    // Enemy 2 (15 ft from it) has some too. A hit armor soaks entirely splashes nothing, which is right but untestable.
    await enemy1.update({ "system.overrides.ac": 3 });
    await enemy2.update({ "system.overrides.ac": 1 });
    const shrapnel = (after) => game.messages.contents.filter((m) => m.timestamp >= after && m.getFlag("barbs", "card")?.sourceName?.includes("(shrapnel)"));
    const fire = async () => {
        target(tokens.enemy1);
        const t0 = Date.now();
        await withChoices({}, () => caster.useAbility(shot));
        const before = [health(enemy1), health(enemy2)];
        await click(await latestCard("Shrapnel Shot", t0), "applyAll");
        await sleep(800);
        return { t0, took: before[0] - health(enemy1), e2: before[1] };
    };

    // Not Spotted, and it survives: no shrapnel.
    let r = await fire();
    assert(r.took > 0, "Enemy 1 took the hit");
    equal(shrapnel(r.t0).length, 0, "no shrapnel without Spotted or a kill");

    // Spotted: half of what it took, to Enemy 2 only, who applies its own AC.
    await enemy1.toggleStatusEffect("spotted", { active: true });
    r = await fire();
    const half = await until(() => shrapnel(r.t0)[0], "the shrapnel card");
    const flags = half.getFlag("barbs", "card");
    equal(sum(flags.damage.hits[0]), Math.round(r.took / 2), `half of the ${r.took} Enemy 1 took, rounded to the nearest`);
    equal(JSON.stringify(flags.targets), JSON.stringify([tokens.enemy2.document.uuid]), "just Enemy 2, within 20 ft of Enemy 1");
    const t1 = Date.now();
    await click(half, "applyAll");
    await until(() => game.messages.contents.some((m) => m.timestamp >= t1 && m.getFlag("barbs", "undo")?.actorUuid === enemy2.uuid), "Enemy 2 hit by shrapnel");
    equal(r.e2 - health(enemy2), Math.max(0, Math.round(r.took / 2) - 1), "less Enemy 2's own AC");

    // A Spotted kill: all of it, even past the health it had left.
    await enemy1.update({ "system.resources.health.value": 1 });
    r = await fire();
    const full = await until(() => shrapnel(r.t0)[0], "the shrapnel card on a kill");
    assert(enemy1.statuses.has("downed"), "Enemy 1 went down");
    const dealt = sum(game.messages.get(full.id).getFlag("barbs", "card").damage.hits[0]);
    assert(dealt > 1, `the full damage it took, not just its last 1 health (${dealt})`);

    // A kill without Spotted: nothing.
    await enemy1.toggleStatusEffect("downed", { active: false });
    await enemy1.toggleStatusEffect("spotted", { active: false });
    await enemy1.update({ "system.resources.health.value": 1 });
    r = await fire();
    equal(shrapnel(r.t0).length, 0, "no shrapnel from an unspotted kill");
});

test("effect editor: Add bonus / trigger / action puts the cursor in the new row", async ({ caster }) => {
    const [effect] = await caster.createEmbeddedDocuments("ActiveEffect", [{ name: "Focus Test", system: { modifiers: [] } }]);
    const sheet = effect.sheet;
    await sheet.render({ force: true });
    try {
        const add = async (action) => (await until(() => sheet.element?.querySelector(`[data-action="${action}"]`), action)).click();
        await add("addModifier");
        await until(() => document.activeElement?.matches?.('tr[data-index="0"] input.barbs-bonus-search'), "the new Bonus box focused");
        await until(() => suggestions().length > 0, "its list open");
        ui.autocomplete?.dismiss?.();
        await add("addTrigger");
        await until(() => document.activeElement?.matches?.('[data-trigger-index="0"] select[name$=".event"]'), "the new trigger's When focused");
        await add("addAction");
        await until(() => document.activeElement?.matches?.('[data-trigger-index="1"] input[name$=".label"]'), "the new action's label focused");
    } finally {
        await sheet.close();
    }
});

/* ---------- Runner ---------- */

async function runTests(filter) {
    const results = [];
    await cleanup();
    for (const t of tests) {
        if (filter && !t.name.toLowerCase().includes(filter.toLowerCase())) continue;
        const start = Date.now();
        try {
            const fx = await fixture();
            await t.fn(fx);
            results.push({ name: t.name, ok: true, ms: Date.now() - start });
        } catch (err) {
            // The sweep's report is long; everything else just needs the top of its stack.
            const text = String(err?.stack ?? err);
            results.push({ name: t.name, ok: false, error: t.name === "sweep" ? text.split("\n    at ")[0] : text.split("\n").slice(0, 6).join("\n"), ms: Date.now() - start });
        } finally {
            // Let floating damage numbers finish animating: deleting their tokens mid-animation throws in core.
            await sleep(1500);
            // A test that asked for screenshots keeps its windows open for them (the next run cleans up first).
            if (!window.SCREENSHOTS?.length) await cleanup().catch(() => {});
        }
    }
    return results;
}
