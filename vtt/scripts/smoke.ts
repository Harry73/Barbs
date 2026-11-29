/**
 * Headless smoke test for the data models, run against Foundry's own (isomorphic) common/ code instead of mocks.
 *
 * It catches the boring breakages before you have to launch Foundry: invalid schema definitions, derived-stat math,
 * and level/investment bookkeeping. It can't exercise sheets, rolls, or anything client-only.
 *
 * Usage: node scripts/smoke.ts   (set FOUNDRY_APP if Foundry isn't in its default install location)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";
import { defaultAppDir } from "./foundry-paths.ts";

const FOUNDRY_APP = defaultAppDir();

const foundry = await import(pathToFileURL(path.join(FOUNDRY_APP, "common", "server.mjs")).href);
Object.assign(globalThis, { foundry, CONFIG: { Actor: { dataModels: {} }, Item: { dataModels: {} }, Token: { movement: { actions: {} } } } });

// Let vite handle TypeScript and the rulebook JSON imports.
const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
try {
    const actorModels = await vite.ssrLoadModule("/src/data/actor/creature.ts");
    const itemModels = await vite.ssrLoadModule("/src/data/item/models.ts");
    const CONFIG = (globalThis as unknown as { CONFIG: Record<string, { dataModels: object }> }).CONFIG;
    Object.assign(CONFIG.Actor.dataModels, { character: actorModels.CharacterModel, npc: actorModels.NpcModel });
    Object.assign(CONFIG.Item.dataModels, {
        skill: itemModels.SkillModel,
        race: itemModels.RaceModel,
        class: itemModels.ClassModel,
        ability: itemModels.AbilityModel,
        equipment: itemModels.EquipmentModel,
    });

    // Build the models directly under minimal stand-in parents. Constructing real BaseActor/BaseItem documents
    // would drag in token, game, and settings globals that only exist in a running Foundry. Parents must still be
    // DataModels, so use an empty-schema one and hang the bits our models read (items, actor) off it.
    class StandIn extends foundry.abstract.DataModel {
        static defineSchema() {
            return {};
        }
        // Makes TypeDataField.getModelProvider treat the stand-in as an unknown type and bail out early.
        static TYPES: string[] = [];
    }
    const actor: any = new StandIn();
    actor.items = [];
    const makeItem = (name: string, type: string, Model: any, source: object) => {
        const item: any = new StandIn();
        Object.assign(item, { name, type, actor });
        item.system = new Model(source, { parent: item });
        return item;
    };
    actor.items.push(
        makeItem("Knowledge: Arcana", "skill", itemModels.SkillModel, { attribute: "int", points: 6 }),
        makeItem("Shield", "ability", itemModels.AbilityModel, { className: "Abjurer", tier: 1 }),
        makeItem("Stoneskin", "ability", itemModels.AbilityModel, { className: "Abjurer", tier: 2 }),
    );
    actor.system = new actorModels.CharacterModel(
        { attributes: { vit: { value: 5 }, agi: { value: 3 }, int: { value: 2 } } },
        { parent: actor },
    );

    const system = actor.system;
    assert.ok(system instanceof actorModels.CharacterModel, "character uses CharacterModel");
    system.prepareBaseData();
    // Simulate an "initial"-phase ActiveEffect: +10 AC and +30% AC.
    system.stats.ac.bonus += 10;
    system.stats.ac.multiplier += 30;
    system.attributes.str.bonus += 4;
    system.prepareDerivedData();

    assert.equal(system.attributes.wis.value, -10, "attributes default to -10");
    assert.equal(system.stats.health.value, 150, "health = 100 + 10*VIT");
    assert.equal(system.resources.health.max, 150, "resource max mirrors the stat");
    assert.equal(system.stats.speed.value, 35, "speed = 30 + 5 per two AGI");
    assert.equal(system.stats.ac.value, Math.round((0 + 10) * 1.3), "AC = (10 + TGH + bonus) * (1 + mult%)");
    assert.equal(system.attributes.str.total, -6, "attribute bonus adds to total");
    assert.equal(system.stats.meleeDamage.value, -6, "stats use attribute totals");
    assert.equal(system.stats.buffLimit.value, 0, "buff limit at -10 COM");

    // Every key the effect config's dropdown offers must land on a number effects can add into.
    const { changeKeyGroups } = await vite.ssrLoadModule("/src/effects/change-keys.ts");
    system.prepareBaseData();
    for (const group of changeKeyGroups()) {
        for (const { key } of group.keys) {
            const value = foundry.utils.getProperty(actor, key);
            assert.equal(typeof value, "number", `change key ${key} isn't a number bucket after prepareBaseData`);
        }
    }
    system.prepareDerivedData();

    // Formula edge cases straight from the attribute descriptions.
    const { STATS } = await vite.ssrLoadModule("/src/config.ts");
    assert.equal(STATS.health.formula(-10), 1, "-10 VIT has a max health of 1");
    assert.equal(STATS.mana.formula(-10), 0, "mana can be zero at -10 SPT");
    assert.equal(STATS.speed.formula(-10), 5, "-10 AGI has a movement speed of 5");
    assert.equal(STATS.speed.formula(-1), 30, "a single AGI point doesn't change speed");
    assert.equal(STATS.critChance.formula(20), 30, "max crit chance of 30% at 20 PRE");
    assert.equal(STATS.conditionResist.formula(20), 30, "max base condition resist of 30% at 20 FRT");
    assert.equal(STATS.commands.formula(20), 4, "4 commands at 20 APL");
    assert.equal(STATS.languages.formula(-10), 1, "1 language at -10 INT");
    assert.equal(STATS.itemEfficiency.formula(20), 150, "150% item efficiency at 20 WIS");
    assert.equal(STATS.buffLimit.formula(20), 15, "buff limit 15 at 20 COM");
    assert.equal(STATS.concentrationLimit.formula(20), 15, "concentration limit 15 at 20 FCS");

    // Level: attribute points above -10 (15 + 13 + 12) + skill points (6) + ability AP (1 + 2).
    assert.equal(system.level, 15 + 13 + 12 + 6 + 3);
    assert.deepEqual(system.classInvestment, { Abjurer: 3 });

    const skill = actor.items.find((i: any) => i.type === "skill");
    assert.equal(skill.system.rank, "A");
    assert.equal(skill.system.rankBonus, 30);

    const rollData = system.getRollData();
    assert.equal(rollData.agi, 3, "@agi resolves to the AGI total");
    /* ---------- Damage math ---------- */

    const math = await vite.ssrLoadModule("/src/rules/damage-math.ts");
    const mults = new Map([
        ["all", new Map([["Warleader", 25], ["Weakened", -20]])],
        ["allMagic", new Map([["Warleader", 25]])],
        ["fire", new Map([["Banefire", 10]])],
    ]);
    // Same source adds (25 + 25), different sources multiply: 1.5 * 0.8 * 1.1.
    assert.equal(math.multiplierFor("fire", mults).toFixed(4), (1.5 * 0.8 * 1.1).toFixed(4));
    assert.equal(math.multiplierFor("physical", mults).toFixed(4), (1.25 * 0.8).toFixed(4), "allMagic skips physical");
    // Damage taken explains itself per type: what each defense did, in order.
    {
        const r = math.reduceDamage(
            { physical: 84, fire: 44, psychic: 10 },
            { physical: 20 },
            { ac: 40, magicResist: 30, elementResist: { fire: 20 }, damageReduction: 10, vulnerability: { fire: 20 } },
        );
        const byType = Object.fromEntries(r.parts.map((p: any) => [p.type, p]));
        assert.deepEqual(byType.physical.steps, ["−32 AC (40 AC, 20% penetration)", "−10% damage reduction"]);
        assert.equal(byType.physical.taken, Math.round((84 - 32) * 0.9));
        assert.deepEqual(byType.fire.steps, ["−50% MR (30% MR + 20% fire)", "+20% vulnerable", "−10% damage reduction"]);
        assert.deepEqual(byType.psychic.steps, ["−10% damage reduction"], "psychic ignores AC and MR");
    }
    // Pools are characters: your passive and your gear add (+25 +25), an ally's pool and an enemy's Weaken multiply.
    const pools = new Map([["all", new Map([["self", 25], ["Actor.ally", 20], ["Actor.enemy", -10]])], ["physical", new Map([["self", 25]])]]);
    assert.equal(math.multiplierFor("physical", pools).toFixed(4), (1.5 * 1.2 * 0.9).toFixed(4));
    // "Double damage to demons" joins the roller's pool: 1 + .5 + 1 = 2.5, not 1.5 * 2.
    const demons = math.withMultiplier(pools, "all", "self", 100);
    assert.equal(math.multiplierFor("physical", demons).toFixed(4), (2.5 * 1.2 * 0.9).toFixed(4));
    assert.equal(
        (math.multiplierFor("physical", demons) / math.multiplierFor("physical", pools)).toFixed(4),
        (2.5 / 1.5).toFixed(4),
        "the card scales a hit by the ratio",
    );
    assert.equal(math.multiplierFor("fire", math.withMultiplier(pools, "physical", "self", 100)).toFixed(4), math.multiplierFor("fire", pools).toFixed(4), "a physical multiplier leaves fire alone");
    assert.deepEqual(math.poolsToRecord(math.poolsFromRecord(math.poolsToRecord(pools))), math.poolsToRecord(pools), "pools survive a trip through chat flags");
    assert.equal(math.finalDamage(27, 1.25, 2), 68);
    assert.equal(math.isCritRoll(91, 10), true);
    assert.equal(math.isCritRoll(90, 10), false);
    // Every attacker's chance rolls high: 50% needs 51+, 25% needs 76+, 0% never comes up.
    assert.equal(math.chanceThreshold(50), 51);
    assert.equal(math.chanceCameUp(51, 50), true);
    assert.equal(math.chanceCameUp(50, 50), false);
    assert.equal(math.chanceCameUp(100, 0), false);
    assert.equal(math.chanceCameUp(1, 100), true);
    assert.equal(math.isCritRoll(1, 150), true, "crit chance over 100 always crits");

    const defenses = { ac: 20, magicResist: 25, elementResist: { fire: 15 }, damageReduction: 10 };
    const reduced = math.reduceDamage({ physical: 50, fire: 40, psychic: 10 }, { physical: 50 }, defenses);
    // physical: 50 - 20*(1-0.5) = 40; fire: 40 * (1 - 0.40) = 24; psychic: 10. Then 10% GDR each.
    assert.deepEqual(
        reduced.parts.map((p: { taken: number }) => p.taken),
        [36, 22, 9],
    );
    assert.equal(reduced.total, 67);
    assert.equal(math.reduceDamage({ physical: 5 }, {}, defenses).total, 0, "AC can't make damage negative");

    const up = { maxHealth: 100, maxDowned: 100, isDowned: false };
    const down = { ...up, isDowned: true };
    let hp = math.applyHealthChange({ ...up, health: 10, downed: 100 }, 25);
    assert.equal(hp.health, 0);
    assert.ok(hp.becameDowned);
    assert.equal(hp.downed, 100, "overflow doesn't carry into Downed Health");
    hp = math.applyHealthChange({ ...down, health: 0, downed: 30 }, 40);
    assert.ok(hp.died);
    // Missing 30 Downed Health: healing 31+ wakes you, 30 or less only stabilizes.
    hp = math.applyHealthChange({ ...down, health: 0, downed: 70 }, -31);
    assert.ok(hp.revived && !hp.stabilized);
    assert.equal(hp.health, 31);
    hp = math.applyHealthChange({ ...down, health: 0, downed: 70 }, -30);
    assert.ok(hp.stabilized && !hp.revived);
    assert.equal(hp.health, 30, "healing still raises health while stabilized");
    // Shielding soaks damage before health.
    hp = math.applyHealthChange({ ...up, health: 50, downed: 100, shielding: 20 }, 30);
    assert.equal(hp.shielding, 0);
    assert.equal(hp.health, 40);
    hp = math.applyHealthChange({ ...up, health: 50, downed: 100, shielding: 20 }, 5);
    assert.equal(hp.shielding, 15);
    assert.equal(hp.health, 50);
    hp = math.applyHealthChange({ ...down, health: 30, downed: 70 }, 50);
    assert.equal(hp.health, 0, "a stabilized character with health takes damage to health first");
    assert.ok(!hp.becameDowned, "already downed");

    /* ---------- Durations ---------- */

    // Predicates: the text syntax, and matching against roll options.
    const pred = await vite.ssrLoadModule("/src/rules/predicate.ts");
    const facts = new Set(["roll:physical", "weapon:bow", "target:type:demon", "target:health:percent:25", "self:status:hidden"]);
    const holds = (text: string) => pred.testPredicate(pred.parsePredicate(text), facts);
    assert.equal(holds(""), true, "no conditions always hold");
    assert.equal(holds("target:type:demon"), true);
    assert.equal(holds("Target:Type:Demon"), true, "case-insensitive");
    assert.equal(holds("weapon:crossbow | weapon:bow"), true, "or");
    assert.equal(holds("weapon:bow, !self:status:hidden"), false, "and + not");
    assert.equal(holds("target:health:percent < 30"), true, "numeric comparison");
    assert.equal(holds("target:health:percent >= 30"), false);
    assert.equal(pred.mentions(pred.parsePredicate("roll:physical, target:type:demon"), "target:"), true);
    {
        // This turn: a targeted spell, then a line attack that wasn't a spell.
        const turn = new Set([
            "self:this-turn:ability:tag:spell", "self:this-turn:area:line",
            "self:this-turn-attack:0:ability:tag:spell", "self:this-turn-attack:1:area:line",
        ]);
        const t = (text: string) => pred.testPredicate(pred.parsePredicate(text), turn);
        assert.equal(t("self:this-turn:ability:tag:spell, self:this-turn:area:line"), true, "a spell, and a line: two attacks will do");
        assert.equal(t("self:this-turn:ability:tag:spell&area:line"), false, "no one attack was a line spell");
        assert.equal(t("!self:this-turn:ability:tag:spell&area:line"), true, "so no line spell yet");
        turn.add("self:this-turn-attack:1:ability:tag:spell");
        assert.equal(t("self:this-turn:ability:tag:spell&area:line"), true, "once one attack is both");
    }
    assert.equal(pred.formatPredicate(pred.parsePredicate("a | b,!c, x<3")), "a | b, !c, x < 3", "round-trips");

    // "Who applied this" treats a character's world actor and its unlinked token copy as the same creature.
    const ro = await vite.ssrLoadModule("/src/rules/roll-options.ts");
    assert.equal(ro.sameActor("Actor.abc", "Actor.abc"), true);
    assert.equal(ro.sameActor("Actor.abc", "Scene.s1.Token.t1.Actor.abc"), true, "world actor vs its token copy");
    assert.equal(ro.sameActor("Scene.s1.Token.t1.Actor.abc", "Scene.s1.Token.t2.Actor.abc"), false, "two unlinked tokens stay distinct");
    assert.equal(ro.sameActor("Actor.abc", "Actor.xyz"), false);

    // A stacking effect's numbers count once per stack: dice roll per stack, everything else is multiplied.
    {
        const fx = await vite.ssrLoadModule("/src/data/effect.ts");
        assert.equal(fx.perStack("1d10", 3), "(1d10) + (1d10) + (1d10)");
        assert.equal(fx.perStack("-5", 3), "(-5) * 3");
        assert.equal(fx.perStack("20 * @self.buffs", 2), "(20 * @self.buffs) * 2");
        assert.equal(fx.perStack("-5", 1), "-5", "one stack is the value itself");
        assert.equal(fx.stackCount({ flags: { barbs: { maxStacks: 999, stacks: 4 } } }), 4);
        assert.equal(fx.stackCount({ flags: { barbs: { maxStacks: 999 } } }), 1, "a fresh stacking effect is one stack");
        assert.equal(fx.stackCount({ flags: { barbs: { stacks: 4 } } }), 1, "a counter (Analytical Shooter) doesn't multiply");
    }

    // Class files combine into one table; a key defined in two of them is an error, not a silent overwrite.
    {
        // Through the catalog, as the system loads it (a class file reaches the catalog again via power-spike.ts).
        await vite.ssrLoadModule("/src/abilities/catalog.ts");
        const { combine } = await vite.ssrLoadModule("/src/abilities/classes/index.ts");
        assert.throws(() => combine([{ "A/B": {} }, { "A/B": {} }]), /defined twice/);
    }

    // The effect editor's Conditions/Value autocomplete: drills down by segment, finds by substring, and offers every
    // fact the roll code actually produces (so a new fact can't go unsuggested).
    {
        const syntax = await vite.ssrLoadModule("/src/effects/syntax.ts");
        const vocab = { abilities: ["Ice Spear"], classes: ["Cryomancer"], tags: ["spell"], creatureTypes: ["demon"], effects: ["Battle Fervor"] };
        const conditions = syntax.conditionSuggestions(vocab);
        const texts = (list: { text: string }[]) => list.map((x) => x.text);
        const top = texts(syntax.complete(conditions, "", ":"));
        for (const head of ["self:", "target:", "attacker:", "weapon:", "ability:", "attack:", "roll:"]) assert.ok(top.includes(head), `an empty field offers ${head}`);
        assert.ok(texts(syntax.complete(conditions, "target:", ":")).includes("target:status:"), "target: drills down to target:status:");
        assert.ok(texts(syntax.complete(conditions, "prone", ":")).includes("target:status:prone"), "a status name finds its facts");
        assert.ok(texts(syntax.complete(conditions, "ability:tag:", ":")).includes("ability:tag:spell"));
        const facts = ro.rollOptions({
            rollType: "physical",
            weapons: [{ id: "w1", system: { weapon: { category: "bow" } } }],
            hand: "main",
            abilityName: "Ice Spear",
            className: "Cryomancer",
            tags: ["spell"],
            area: "line",
        });
        assert.ok(facts.includes("area:line"), "an area's shape is a fact");
        const known = new Set(texts(conditions));
        for (const fact of facts.filter((f: string) => !/^(item|ammo):/.test(f))) assert.ok(known.has(fact), `${fact} is suggested`);
        for (const fact of facts.filter((f: string) => !/^(item|ammo):/.test(f))) assert.ok(known.has(`attack:${fact}`), `attack:${fact} is suggested`);
        for (const fact of facts.filter((f: string) => !/^(item|ammo):/.test(f))) assert.ok(known.has(`self:this-turn:${fact}`), `self:this-turn:${fact} is suggested`);
        assert.ok(known.has("self:stacks:battle-fervor"), "stack counts are suggested");
        const formulas = syntax.formulaSuggestions(vocab);
        assert.ok(texts(syntax.complete(formulas, "@self.he", ".")).includes("@self.health.percent"));
        assert.ok(texts(syntax.complete(formulas, "@", ".")).includes("@self."), "@ offers @self.");
    }

    // Formula values: plain numbers skip the dice code; per-target formulas are recognized.
    const formula = await vite.ssrLoadModule("/src/rules/formula.ts");
    assert.equal(formula.evaluateNumber("25"), 25);
    assert.equal(formula.evaluateNumber(-5), -5);
    assert.equal(formula.evaluateNumber(""), 0);
    assert.equal(formula.usesTarget("50 * @target.marks.pursued"), true);
    assert.equal(formula.usesTarget("2 * floor(@distance / 5)"), true);
    assert.equal(formula.usesTarget("20 * @self.buffs"), false);

    // Mirror reflections: a beam fired right at a mirror facing left bounces straight back; a convex mirror hit
    // from behind splits it in two; a twice-redirected beam dispels the third mirror it hits.
    const refl = await vite.ssrLoadModule("/src/rules/reflection.ts");
    // At rotation 0 a mirror faces right; 180 faces left.
    const faceLeft = refl.mirrorFromToken("m1", "plane", { x: 500, y: 0 }, 100, 180); // front normal = (-1, 0)
    let trace = refl.traceBeam({ x: 0, y: 0 }, { x: 1, y: 0 }, 1000, 10, [faceLeft]);
    assert.equal(trace.segments.length, 2, "beam reflects once");
    assert.equal(Math.round(trace.segments[0].to.x), 500, "first segment stops at the mirror");
    assert.equal(Math.round(trace.segments[1].to.x), -500, "reflected segment comes back with its range reset");
    assert.equal(trace.segments[1].redirects, 1);
    assert.ok(refl.onSegment({ x: 200, y: 3 }, trace.segments[1]), "token on the way back is hit by the redirect");
    const backOfPlane = refl.mirrorFromToken("m2", "plane", { x: 500, y: 0 }, 100, 0); // facing right: hit from behind
    trace = refl.traceBeam({ x: 0, y: 0 }, { x: 1, y: 0 }, 1000, 10, [backOfPlane]);
    assert.equal(trace.segments.length, 1, "the back of a plane mirror blocks");
    const convex = refl.mirrorFromToken("m3", "convex", { x: 500, y: 0 }, 100, 0); // front faces +x, hit from behind
    trace = refl.traceBeam({ x: 0, y: 0 }, { x: 1, y: 0 }, 1000, 10, [convex]);
    assert.equal(trace.segments.length, 3, "convex mirror splits the beam in two");
    assert.ok(trace.segments.slice(1).every((s: { to: { x: number } }) => s.to.x > 500), "both beams leave out the front");
    const left = refl.mirrorFromToken("a", "plane", { x: 500, y: 0 }, 100, 180);
    const right = refl.mirrorFromToken("b", "plane", { x: -500, y: 0 }, 100, 0);
    trace = refl.traceBeam({ x: 0, y: 0 }, { x: 1, y: 0 }, 2000, 10, [left, right]);
    assert.deepEqual(trace.segments.map((s: { redirects: number }) => s.redirects), [0, 1, 2], "two redirects then stop");
    assert.deepEqual(trace.dispelled, ["a"], "the third mirror hit by a twice-redirected beam is dispelled");
    trace = refl.traceBeam({ x: 0, y: 0 }, { x: 1, y: 0 }, 1000, 10, [faceLeft], { widthPerRedirect: 20 });
    assert.equal(trace.segments[1].width, 30, "Beam of Brilliance widens per redirect");

    // Hands: a weapon or shield in each hand is dual wielding; shields in both is dual wielding shields.
    const handRules = await vite.ssrLoadModule("/src/rules/hands.ts");
    const holder: any = new StandIn();
    const gear = (name: string, slot: string, category: string, damage = "1d8") =>
        Object.assign(makeItem(name, "equipment", itemModels.EquipmentModel, { slot, equipped: true, weapon: { category, damage } }), {
            id: name,
        });
    holder.items = [gear("Sword", "mainHand", "longblade")];
    assert.equal(handRules.isDualWielding(holder), false, "one weapon isn't dual wielding");
    holder.items.push(gear("Buckler", "offhand", "shield", ""));
    assert.equal(handRules.isDualWielding(holder), true, "a damage-less shield still counts as holding something");
    assert.equal(handRules.isDualWieldingShields(holder), false, "sword and shield aren't dual shields");
    holder.items = [gear("Shield A", "mainHand", "shield"), gear("Shield B", "offhand", "shield")];
    assert.equal(handRules.isDualWieldingShields(holder), true, "two shields are dual shields");
    holder.items = [gear("Greatsword", "twoHand", "longblade")];
    assert.equal(handRules.isDualWielding(holder), false, "a two-hander isn't dual wielding");

    // Weapon tags on abilities: what counts as holding the right weapon.
    const sniper = handRules.expectedWeaponCategories(["Attack", "bow", "Ranged"]);
    assert.deepEqual([...sniper], ["bow"]);
    assert.equal(handRules.holdsExpectedWeapon(sniper, ["bow"]), true);
    assert.equal(handRules.holdsExpectedWeapon(sniper, []), false, "no bow held");
    assert.equal(handRules.holdsExpectedWeapon(handRules.expectedWeaponCategories(["rapier"]), ["fine"]), true, "a rapier is a fine weapon");
    assert.equal(handRules.holdsExpectedWeapon(handRules.expectedWeaponCategories(["unarmed"]), []), true, "unarmed needs no weapon");
    assert.equal(handRules.holdsExpectedWeapon(handRules.expectedWeaponCategories(["axe", "longblade"]), ["longblade"]), true, "any listed type will do");
    assert.equal(handRules.expectedWeaponCategories(["Spell", "scythe"]).size, 0, "unsettled tags don't warn");

    // Picking weapons by hand for abilities.
    const attackMod = await vite.ssrLoadModule("/src/rolls/attack.ts");
    holder.items = [gear("Sword", "mainHand", "longblade"), gear("Dagger", "offhand", "shortblade", "1d4")];
    assert.equal(attackMod.holdsTwoWeapons(holder), true, "sword and dagger are two weapons");
    assert.equal(attackMod.weaponsFor(holder, "main").weapon.name, "Sword");
    assert.equal(attackMod.weaponsFor(holder, "off").weapon.name, "Dagger");
    const dual = attackMod.weaponsFor(holder, "dual");
    assert.deepEqual([dual.weapon.name, dual.offWeapon.name], ["Sword", "Dagger"], "dual uses both");
    holder.items = [gear("Sword", "mainHand", "longblade"), gear("Buckler", "offhand", "shield", "")];
    assert.equal(attackMod.holdsTwoWeapons(holder), false, "a damage-less shield isn't a second weapon");

    // The Stats tab folds always-on roll modifiers into stat rows and describes the rest.
    const { summarizeRollBonuses, bonusTotal } = await vite.ssrLoadModule("/src/sheets/roll-bonuses.ts");
    const dagger = gear("Dagger", "mainHand", "shortblade", "1d4");
    const ring = Object.assign(gear("Ring", "ring", "", ""), { documentName: "Item" });
    Object.assign(dagger, { documentName: "Item" });
    const fx = (name: string, parent: any, modifiers: object[], singleUse = false) => ({
        name,
        parent,
        active: true,
        system: { singleUse, modifiers: modifiers.map((m) => ({ rollType: "all", damageType: "all", weapon: "", onCrit: false, ...m })) },
    });
    const bearer: any = {
        allApplicableEffects: () => [
            fx("Keen Edge", dagger, [{ type: "critChance", rollType: "physical", value: "10" }]),
            fx("Ring of Fire", ring, [{ type: "multiplier", damageType: "fire", value: "15" }, { type: "penetration", value: "10" }]),
            fx("Rapid Fire", null, [{ type: "critChance", rollType: "physical", weapon: "bow", value: "20" }]),
        ],
    };
    const rb = summarizeRollBonuses(bearer);
    assert.equal(bonusTotal(rb, "multiplier.fire"), 15, "always-on multiplier folds into its row");
    assert.equal(bonusTotal(rb, "penetration.physical"), 10, "all-penetration counts for armor...");
    assert.equal(bonusTotal(rb, "penetration.allMagic"), 10, "...and every element");
    assert.equal(bonusTotal(rb, "critChance"), 0, "weapon mods and bow-only bonuses aren't always-on");
    assert.equal(rb.other.length, 2, "they're listed as conditional instead");
    assert.match(rb.other.join("\n"), /attacks with Dagger/);

    // Equip limits: one per slot, two rings, and two-handed fills both hands.
    const { equipConflict } = await vite.ssrLoadModule("/src/rules/equipment.ts");
    const helm = { name: "Helm", slot: "head" };
    assert.equal(equipConflict("head", []), null, "an empty slot fits");
    assert.match(equipConflict("head", [helm]) ?? "", /Helm/, "a second head item is refused, naming the first");
    assert.equal(equipConflict("ring", [{ name: "Ring A", slot: "ring" }]), null, "two rings fit");
    assert.ok(equipConflict("ring", [{ name: "A", slot: "ring" }, { name: "B", slot: "ring" }]), "a third ring doesn't");
    assert.ok(equipConflict("twoHand", [{ name: "Dagger", slot: "offhand" }]), "two-handed needs the offhand free");
    assert.ok(equipConflict("mainHand", [{ name: "Greatsword", slot: "twoHand" }]), "main hand is taken by a two-hander");
    assert.equal(equipConflict("mainHand", [{ name: "Shield", slot: "offhand" }]), null, "main hand and offhand coexist");
    assert.equal(equipConflict("none", [{ name: "Rope", slot: "none" }]), null, "unslotted items have no limit");
    // The equip-limit hook only intervenes when the slot or Equipped actually changes, and only drops that part.
    (globalThis as any).ui = { notifications: { warn: () => {} } };
    const wearer: any = new StandIn();
    const owned = (name: string, slot: string, equipped: boolean) => {
        const item: any = new StandIn();
        Object.assign(item, { name, type: "equipment", actor: wearer, id: name });
        item.system = new itemModels.EquipmentModel({ slot, equipped }, { parent: item });
        return item;
    };
    const helmA = owned("Helm A", "head", true);
    const helmB = owned("Helm B", "head", false);
    wearer.items = [helmA, helmB];
    let changes: any = { system: { slot: "head", equipped: true, quantity: 2 } };
    await helmB.system._preUpdate(changes, {}, {});
    assert.equal(changes.system.equipped, false, "equipping into a full slot is dropped");
    assert.equal(changes.system.quantity, 2, "...but the rest of the edit goes through");
    changes = { system: { slot: "head", equipped: true, quantity: 3 } };
    await helmA.system._preUpdate(changes, {}, {});
    assert.equal(changes.system.equipped, true, "editing an already-equipped item isn't refused for its own slot");
    helmB.system = new itemModels.EquipmentModel({ slot: "head", equipped: true }, { parent: helmB });
    changes = { system: { slot: "head", equipped: true, quantity: 4 } };
    await helmA.system._preUpdate(changes, {}, {});
    assert.equal(changes.system.quantity, 4, "an over-full slot left from before doesn't block unrelated edits");
    delete (globalThis as any).ui;

    // Bonus and trigger one-liners, from real Roll20 items (Bolster, the Sneakers, the Amulet, the Ring).
    {
        const { describeBonus, describeTrigger } = await vite.ssrLoadModule("/src/effects/bonuses.ts");
        const row = (type: string, value: string, extra: object = {}) => ({ type, value, rollType: "all", damageType: "all", weapon: "", onCrit: false, conditions: "", key: "", ...extra });
        const lines = [
            row("stat", "5", { key: "system.stats.ac.bonus" }),
            row("stat", "-5", { key: "system.stats.evasion.bonus" }),
            row("stat", "-10", { key: "system.stats.ac.multiplier" }),
            row("stat", "30", { key: "system.skillBonuses.athletics-pain-tolerance" }),
            row("stat", "20", { key: "system.combat.concentrationBonus" }),
            row("multiplier", "20", { damageType: "physical", rollType: "physical" }),
            row("multiplier", "100", { conditions: "target:type:demon" }),
            row("penetration", "15", { damageType: "allMagic" }),
            row("status", "burned:20 20"),
            row("block", "100"),
        ].map(describeBonus);
        assert.equal(lines[0], "AC +5");
        assert.equal(lines[1], "Evasion -5%");
        assert.equal(lines[2], "AC reduced by 10%");
        assert.equal(lines[5], "20% more physical damage on physical attacks");
        assert.equal(lines[6], "100% more damage against demons");
        assert.equal(lines[3], "+30 Athletics: Pain Tolerance");
        assert.equal(lines[8], "On hit: 20% chance to inflict Burned (20)");
        assert.equal(lines[7], "Ignores 15% of the target's MR");
        assert.equal(lines[9], "Blocks 100% of the next attack");
        // Arc of Air's row, as onHit() builds it.
        assert.equal(describeBonus(row("damage", "2d8", { damageType: "air", rollType: "physical", weapon: "bow" })), "Additional 2d8 air magic damage for bow attacks");
        assert.equal(describeBonus(row("multiplier", "-10")), "10% less damage", "a Weaken");
        assert.equal(describeBonus(row("multiplier", "20 * @self.stacks.charge", { conditions: "ability:tag:spell, area:line" })), "(20 * @self.stacks.charge)% more damage on spells, on line areas");
        const trigger = describeTrigger({ event: "hit", action: "restore", value: "5", type: "stamina", conditions: "", chance: 0, oncePer: "", consume: false, check: "", effect: "" });
        assert.equal(trigger, "You hit: restore 5 stamina");
    }

    // Templates are grouped under the effect whose grant/inflict trigger names them (Effect column, or Value).
    {
        const { groupEffects, grantersOf } = await vite.ssrLoadModule("/src/effects/templates.ts");
        const fx = (id: string, system: object) => ({ id, name: id, system });
        const fervor = fx("Fervor", { triggers: [{ action: "grant", effect: "Battle Fervor" }, { action: "inflict", effect: "", value: "Shaken" }] });
        const skin = fx("Steel Skin", { triggers: [{ action: "restore", effect: "Battle Fervor" }] });
        const battle = fx("Battle Fervor", { template: true });
        const shaken = fx("Shaken", { template: true });
        const loose = fx("Potion", { template: true });
        const groups = groupEffects([battle, fervor, skin, shaken, loose]);
        assert.deepEqual(
            groups.map((g: any) => [g.effect.name, g.granted.map((t: any) => t.name), g.loose]),
            [["Fervor", ["Battle Fervor", "Shaken"], false], ["Steel Skin", [], false], ["Potion", [], true]],
            "templates nest under the effect that grants them; restore triggers don't count",
        );
        assert.deepEqual(grantersOf(shaken, [battle, fervor, skin, shaken]).map((e: any) => e.name), ["Fervor"]);
    }

    // Stat bonus rows become ordinary "add" changes when the effect is prepared.
    {
        const { BarbsEffectModel } = await vite.ssrLoadModule("/src/data/effect.ts");
        const host: any = new StandIn();
        const model: any = new BarbsEffectModel(
            { modifiers: [{ type: "stat", key: "system.stats.ac.bonus", value: "10" }, { type: "multiplier", damageType: "fire", value: "20" }] },
            { parent: host },
        );
        model.prepareDerivedData();
        assert.deepEqual(
            model.changes.map((c: any) => [c.key, c.type, c.value]),
            [["system.stats.ac.bonus", "add", "10"]],
            "stat bonus rows (and only those) become changes",
        );
        const blocking: any = new BarbsEffectModel(
            { modifiers: [{ type: "block", value: "25" }, { type: "block", value: "100" }, { type: "dot", value: "1d10", damageType: "physical" }] },
            { parent: host },
        );
        blocking.prepareDerivedData();
        assert.equal(blocking.block, 100, "the strongest block row is the effect's block");
        assert.deepEqual(blocking.dots, [{ formula: "1d10", damageType: "physical" }], "dot rows tick each turn");
        const untyped: any = new BarbsEffectModel({ modifiers: [{ type: "dot", value: "1d4", damageType: "all" }] }, { parent: host });
        assert.deepEqual(untyped.dots, [{ formula: "1d4", damageType: "physical" }], "a DoT left on All deals physical");
    }

    const { parseDuration } = await vite.ssrLoadModule("/src/effects/apply.ts");
    assert.deepEqual(parseDuration("1 minute"), { value: 5, units: "rounds", expiry: "turnEnd" });
    assert.deepEqual(parseDuration("20 seconds"), { value: 1, units: "rounds", expiry: "turnEnd" });
    assert.deepEqual(parseDuration("1 round"), { value: 1, units: "rounds", expiry: "turnStart" });
    assert.deepEqual(parseDuration("6 hours"), { value: 6, units: "hours", expiry: null });
    assert.equal(parseDuration("Instant"), null);
    assert.equal(parseDuration("Endless"), null);

    /* ---------- Ability catalog ---------- */

    const { ABILITY_AUTOMATION } = await vite.ssrLoadModule("/src/abilities/catalog.ts");
    const { buildEffectData } = await vite.ssrLoadModule("/src/abilities/effects.ts");
    // A lasting shred copies its source buff's duration rather than the card's "Endless".
    const shredData: any = buildEffectData(
        { name: "Shredded", category: "condition", durationData: { value: 5, units: "rounds", expiry: "turnEnd" } },
        { className: "", abilityName: "Serrated Arrow", img: "", duration: "Endless" },
    );
    assert.deepEqual(shredData.duration, { value: 5, units: "rounds", expiry: "turnEnd" }, "lasting shred keeps its buff's duration");
    const { BarbsEffectModel } = await vite.ssrLoadModule("/src/data/effect.ts");
    const rulebook = JSON.parse(
        fs.readFileSync(path.resolve(import.meta.dirname, "..", "..", "rulebook", "abilities.json"), "utf8"),
    ) as { class: string; name: string; duration: string }[];
    const byKey = new Map(rulebook.map((a) => [`${a.class}/${a.name}`, a]));
    const { makeContext, resolve } = await vite.ssrLoadModule("/src/abilities/context.ts");
    const { defaultChoices } = await vite.ssrLoadModule("/src/abilities/choices.ts");
    const { ELEMENTS } = await vite.ssrLoadModule("/src/config.ts");

    // Minimal actor stand-ins for the parts of the Actor API catalog functions touch.
    Object.assign(actor, { statuses: new Set<string>(), effects: [], allApplicableEffects: function* () {}, name: "Caster", uuid: "Actor.caster" });
    const fakeTarget: any = new StandIn();
    fakeTarget.items = [];
    fakeTarget.system = new actorModels.CharacterModel({}, { parent: fakeTarget });
    fakeTarget.system.prepareBaseData();
    fakeTarget.system.prepareDerivedData();
    Object.assign(fakeTarget, { statuses: new Set<string>(["slowed", "weakened"]), effects: [], name: "Target" });

    const validAreas = new Set(["square", "circle", "cone", "line", "battlefield"]);
    const validTypes = new Set(["physical", "psychic", "healing", ...ELEMENTS]);
    const formulaShape = /^[\d\sdU+*/(){}kh,.@a-z-]+$/i;
    const { PASSIVE_AUTOMATION } = await vite.ssrLoadModule("/src/passives/catalog.ts");
    const passiveResources = new Set(
        Object.values(PASSIVE_AUTOMATION as Record<string, any>).flatMap((p) => (p.resources ?? []).map((r: any) => r.key)),
    );

    /** Every choice at its default, then each select option / checkbox flipped one at a time. */
    function choiceVariants(choices: any[] = []): Record<string, unknown>[] {
        const base = defaultChoices(choices);
        const variants = [base];
        for (const c of choices) {
            if (c.type === "select") for (const o of Object.keys(c.options ?? {})) variants.push({ ...base, [c.key]: o });
            if (c.type === "checkbox") variants.push({ ...base, [c.key]: true });
            if (c.type === "number") variants.push({ ...base, [c.key]: 3 });
        }
        return variants;
    }

    let specs = 0;
    let variantsChecked = 0;
    const multiSelf: string[] = [];
    for (const [key, automation] of Object.entries(ABILITY_AUTOMATION) as [string, any][]) {
        // Summon actions are keyed under their summoning ability; everything else must match a rulebook ability.
        const summonOf = key.startsWith("Summon/") ? key.split("/").slice(1, 3).join("/") : null;
        const ability = byKey.get(summonOf ?? key);
        assert.ok(ability, `catalog entry "${key}" doesn't match any rulebook ability`);
        const rolls = Object.fromEntries(Object.keys(automation.rolls ?? {}).map((k) => [k, 50]));
        for (const choices of choiceVariants(automation.choices)) {
            variantsChecked++;
            for (const c of automation.choices ?? []) {
                if (c.resource) assert.ok(passiveResources.has(c.resource), `catalog "${key}": choice "${c.key}" binds unknown resource "${c.resource}"`);
            }
            const ctx = makeContext(actor, null, choices, 1.25, {
                targets: [fakeTarget],
                rolls,
                result: { total: 42, dice: [{ faces: 10, result: 10 }, { faces: 6, result: 6 }] },
            });
            const where = `catalog "${key}" with choices ${JSON.stringify(choices)}`;
            try {
                const summon = resolve(automation.summon, ctx);
                if (summon) {
                    assert.ok(summon.name && summon.stats, `${where}: summon needs a name and stats`);
                    for (const action of summon.actions ?? []) {
                        assert.ok(automation.summonActions?.[action.name], `${where}: summon action "${action.name}" has no automation`);
                    }
                    for (const spec of summon.effects ?? []) {
                        const data = buildEffectData(spec, { className: "", abilityName: summon.name, img: "", duration: "1 minute" });
                        new BarbsEffectModel(data.system, { parent: new StandIn(), strict: true });
                    }
                }
                const area = resolve(automation.area, ctx);
                if (area) assert.ok(validAreas.has(area.shape), `${where}: bad area shape ${area.shape}`);
                const attack = resolve(automation.attack, ctx);
                for (const part of [...(attack?.damage ?? []), ...(attack?.tiers ?? []).flatMap((t: any) => t.damage)]) {
                    assert.ok(validTypes.has(part.type), `${where}: bad damage type ${part.type}`);
                    assert.ok(formulaShape.test(part.formula), `${where}: odd formula "${part.formula}"`);
                }
                const heal = resolve(automation.heal, ctx);
                if (heal) assert.ok(formulaShape.test(heal.formula), `${where}: odd heal formula "${heal.formula}"`);
                const cost = resolve(automation.cost, ctx);
                for (const c of cost === null || cost === undefined ? [] : Array.isArray(cost) ? cost : [cost]) {
                    assert.ok(
                        ["health", "stamina", "mana"].includes(c.resource) || passiveResources.has(c.resource),
                        `${where}: bad cost resource ${c.resource}`,
                    );
                    assert.ok(Number.isFinite(c.amount), `${where}: bad cost amount`);
                }
                resolve(automation.notes, ctx);
                for (const r of resolve(automation.restore, ctx) ?? []) assert.ok(formulaShape.test(r.formula), `${where}: odd restore formula`);
                // Effects nested in zones and triggers get built at runtime, so validate them here too.
                const areaSpec = resolve(automation.area, ctx);
                const zoneEffects = (areaSpec?.zone ? [areaSpec.zone].flat() : []).flatMap((z: any) => (z.effect ? [z.effect] : []));
                const topLevel = [...(resolve(automation.self, ctx) ?? []), ...(resolve(automation.target, ctx) ?? []), ...zoneEffects];
                const triggerEffects = topLevel.flatMap((e: any) => (e.triggers ?? []).flatMap((t: any) => (t.effect ? [t.effect] : [])));
                // Self effects from one cast are applied one by one, and matching keys replace each other, so two of
                // them need different keys (EffectSpec.key) or the second deletes the first.
                {
                    // A spec that only cleanses creates nothing, so it can't replace anything.
                    const selfSpecs = ((resolve(automation.self, ctx) ?? []) as any[]).filter(
                        (e) => !(e.cleanse?.length && !e.statuses?.length && !e.changes?.length && !e.modifiers?.length && !e.dot),
                    );
                    const keys = selfSpecs.map((e) => e.key ?? "");
                    if (selfSpecs.length > 1 && new Set(keys).size < keys.length) multiSelf.push(where);
                }
                const effectSpecs = [...topLevel, ...triggerEffects];
                for (const spec of effectSpecs) {
                    // Chance-based resolvers can skip a target (null); check every redirect count until one applies.
                    let resolved = spec;
                    if (spec.resolve) {
                        resolved = null;
                        for (let i = 0; i < 200 && !resolved; i++) resolved = spec.resolve(fakeTarget, spec, ctx, { redirects: i % 3 });
                        if (!resolved) continue;
                    }
                    const data = buildEffectData(resolved, {
                        className: ability.class,
                        abilityName: ability.name,
                        img: "icons/svg/aura.svg",
                        duration: ability.duration,
                        effectiveness: ctx.effectiveness,
                    });
                    const effect: any = new StandIn();
                    new BarbsEffectModel(data.system, { parent: effect, strict: true });
                    specs++;
                }
            } catch (err) {
                throw new Error(`${where}: ${(err as Error).message}`);
            }
        }
    }

    // Every passive entry must name a real class passive.
    const classes = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "..", "..", "rulebook", "classes.json"), "utf8")) as any[];
    const passiveKeys = new Set(classes.flatMap((c) => Object.keys(c.passive ?? {}).map((p) => `${c.name}/${p}`)));
    for (const key of Object.keys(PASSIVE_AUTOMATION)) assert.ok(passiveKeys.has(key), `passive entry "${key}" doesn't match any class passive`);

    // Buff effectiveness: Focus's 30% crit chance at 125% effectiveness is 37.5%.
    {
        const ctx = makeContext(actor, null, {}, 1.25);
        const focus = resolve(ABILITY_AUTOMATION["Assassin/Focus"].self, ctx)[0];
        assert.equal(focus.modifiers[0].value, 37.5);
        assert.equal(ctx.dice("2d8"), "2d8", "2.5 dice round down");
        assert.equal(ctx.dice("4d10 + 1d6"), "5d10 + 1d6");
    }

    // The "Concentrate on it" choice is added when an ability is cast, so the loop above never takes the concentrating
    // branch. Build every ability's self effects with it on, and the effects their buttons and triggers grant, and
    // check each is valid. Every "use" row needs a label.
    {
        const { BarbsEffectModel } = await vite.ssrLoadModule("/src/data/effect.ts");
        const { buildEffectData } = await vite.ssrLoadModule("/src/abilities/effects.ts");
        let buttons = 0;
        for (const [key, automation] of Object.entries(ABILITY_AUTOMATION) as [string, any][]) {
            if (!automation.self) continue;
            const [className, abilityName] = key.split("/");
            const source = { className, abilityName, img: "", duration: "1 minute" };
            for (const spec of resolve(automation.self, makeContext(actor, null, { concentrate: true }, 1)) ?? []) {
                const data = buildEffectData(spec, source);
                new BarbsEffectModel(data.system, { parent: new StandIn(), strict: true });
                for (const t of data.system.triggers) {
                    if (t.event === "use") {
                        buttons++;
                        assert.ok(t.label, `${key}: an action button with no label`);
                    }
                    if (t.effectData) new BarbsEffectModel((t.effectData as any).system, { parent: new StandIn(), strict: true });
                }
            }
        }
        // Zones' buttons go on the caster's "Zone: <ability>" effect, built when it's cast (as in use.ts).
        for (const [key, automation] of Object.entries(ABILITY_AUTOMATION) as [string, any][]) {
            const area = resolve(automation.area, makeContext(actor, null, {}, 1));
            const actions = (area?.zone ? [area.zone].flat() : []).flatMap((z: any) => z.actions ?? []);
            if (!actions.length) continue;
            const [className, abilityName] = key.split("/");
            const lifetime = buildEffectData({ name: `Zone: ${abilityName}`, category: "", triggers: actions }, { className, abilityName, img: "", duration: "1 minute" });
            new BarbsEffectModel(lifetime.system, { parent: new StandIn(), strict: true });
            for (const t of lifetime.system.triggers) {
                assert.equal(t.event, "use", `${key}: zone actions are buttons`);
                assert.ok(t.label, `${key}: a zone button with no label`);
                buttons++;
            }
        }
        assert.ok(buttons >= 12, `expected the converted abilities' buttons, found ${buttons}`);
    }

    // Analytical Shooter: one buff, with "Keep aiming" adding stacks when you concentrate, and an end-on-attack trigger.
    {
        const { BarbsEffectModel } = await vite.ssrLoadModule("/src/data/effect.ts");
        const { buildEffectData } = await vite.ssrLoadModule("/src/abilities/effects.ts");
        const { describeTrigger } = await vite.ssrLoadModule("/src/effects/bonuses.ts");
        const auto = ABILITY_AUTOMATION["Sniper/Analytical Shooter"];
        const plain = resolve(auto.self, makeContext(actor, null, {}, 1));
        assert.equal(plain.length, 1);
        assert.equal(plain[0].triggers, undefined, "not concentrating: no Keep aiming");
        const [spec] = resolve(auto.self, makeContext(actor, null, { concentrate: true }, 1));
        const data = buildEffectData(spec, { className: "Sniper", abilityName: "Analytical Shooter", img: "", duration: "Instant" });
        new BarbsEffectModel(data.system, { parent: new StandIn(), strict: true });
        const [use, attack] = data.system.triggers;
        assert.deepEqual([use.event, use.label, use.actionType, use.action, use.type], ["use", "Keep aiming", "major", "addStack", "8"], "20% + 8 × 10% reaches the 100% cap");
        assert.deepEqual([attack.event, attack.action], ["attack", "endConcentration"]);
        assert.equal(data.system.modifiers[1].value, "min(200, 50 + 25 * @effect.stacks)");
        assert.equal(describeTrigger(use), "You use it: add 1 stack(s) (up to 8)");
        assert.equal(describeTrigger({ ...use, action: "spend", value: "20", type: "mana" }), "You use it: spend 20 mana");
    }

    // A reflected beam's redirect, as its own card: Helix Beam's elements swap on odd redirects, and Alter Course adds
    // 50% per redirect to everything, distance bonuses and conditional damage included.
    {
        const { bounceResult } = await vite.ssrLoadModule("/src/chat/card.ts");
        const part = { type: "ice", formula: "9d8", roll: null, base: 40, multiplier: 1, total: 40 };
        const result: any = {
            hits: [{ parts: [part], totals: { ice: 40 }, crit: null, distanceBonus: [{ type: "ice", formula: "@distance", factor: 1 }], conditional: [{ conditions: "target:type:demon", type: "ice", amount: 10 }] }],
            parts: [part],
            totals: { ice: 40 },
        };
        const once = bounceResult(result, 1, ["ice", "light"], true);
        assert.deepEqual(once.totals, { light: 60 }, "redirect 1: light instead of ice, +50%");
        assert.equal(once.hits[0].parts[0].multiplier, 1.5);
        assert.deepEqual([once.hits[0].distanceBonus[0].type, once.hits[0].distanceBonus[0].factor], ["light", 1.5]);
        assert.deepEqual([once.hits[0].conditional[0].type, once.hits[0].conditional[0].amount], ["light", 15]);
        assert.deepEqual(bounceResult(result, 2, ["ice", "light"], true).totals, { ice: 80 }, "redirect 2: ice again, +100%");
        assert.deepEqual(bounceResult(result, 1, undefined, false).totals, { ice: 40 }, "no swap, no Alter Course: unchanged");
        assert.deepEqual(result.totals, { ice: 40 }, "the original result isn't changed");
    }

    // Scatter Shards: a shot hits the first creature on its path, and the bounce gets the range left on that stretch.
    {
        const { firstAlong } = await vite.ssrLoadModule("/src/abilities/area.ts");
        const at = (name: string, x: number, y: number) => ({ name, center: { x, y } });
        const near = at("near", 30, 0), far = at("far", 50, 0), off = at("off to the side", 60, 40), behind = at("behind", -20, 0);
        const straight = [{ from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, redirects: 0, width: 10 }];
        const first = firstAlong(straight, [far, off, near, behind], 2);
        assert.equal(first.token.name, "near", "the first creature along the line, not the first in the list");
        assert.equal(first.remaining, 70, "and the range left after it");
        assert.equal(firstAlong(straight, [off, behind], 2), null, "nothing on the line, or behind where it starts");
        // Off a mirror at (100, 0) and back up: a creature on the second stretch is hit after one redirect.
        const bounced = [...straight, { from: { x: 100, y: 0 }, to: { x: 100, y: 100 }, redirects: 1, width: 10 }];
        const up = at("up", 100, 40);
        const hit = firstAlong(bounced, [up, off], 2);
        assert.deepEqual([hit.token.name, hit.segment.redirects, hit.remaining], ["up", 1, 60]);
    }

    // Chat card flags go through Foundry's flags field, which expands dotted keys into nested objects. Anything keyed by
    // a UUID has to be stored as pairs, or a lookup by "Scene.a.Token.b" finds nothing on Apply.
    {
        class Flags extends foundry.abstract.DataModel {
            static defineSchema() {
                return { flags: new foundry.data.fields.DocumentFlagsField() };
            }
        }
        // fvtt-types' DataModel constructor typing doesn't fit a schema-less stand-in like this.
        const stored = (card: object) => new (Flags as any)({ flags: { barbs: { card } } })._source.flags.barbs.card;
        const uuid = "Scene.abc.Token.def";
        // The trap itself, so this test fails if Foundry ever stops expanding keys (and the pairs could be dropped).
        assert.equal(stored({ targetScales: { [uuid]: 1.5 } }).targetScales[uuid], undefined, "a UUID key is mangled");
        assert.deepEqual(stored({ targetScales: [[uuid, 1.5]] }).targetScales, [[uuid, 1.5]], "target scales survive as pairs");
        assert.deepEqual(stored({ segments: [[uuid, [0, 2]]] }).segments, [[uuid, [0, 2]]], "beam segments survive as pairs");
        const pools = math.poolsToRecord(new Map([["all", new Map([["self", 20], ["Actor.ally", 30]])]]));
        const back = math.poolsFromRecord(stored({ damage: { multipliers: pools } }).damage.multipliers);
        assert.equal(back.get("all")?.get("Actor.ally"), 30, "an ally's multiplier pool survives");
    }

    // Variables read before their declaration in the same function: TypeScript misses it when the read is in a callback.
    {
        const { findUseBeforeDefine } = await import("./use-before-define.ts");
        assert.deepEqual(findUseBeforeDefine(path.resolve(import.meta.dirname, "..")), [], "variables used before they're declared");
    }

    // Every generated compendium entry must validate against its model (run `npm run packs` first).
    const packSrc = path.resolve(import.meta.dirname, "..", "build", "packs");
    const models: Record<string, any> = CONFIG.Item.dataModels as Record<string, any>;
    let validated = 0;
    for (const pack of fs.existsSync(packSrc) ? fs.readdirSync(packSrc) : []) {
        for (const file of fs.readdirSync(path.join(packSrc, pack))) {
            const doc = JSON.parse(fs.readFileSync(path.join(packSrc, pack, file), "utf8"));
            if (!doc._key.startsWith("!items!")) continue;
            const item: any = new StandIn();
            Object.assign(item, { name: doc.name, type: doc.type, actor: null });
            try {
                new models[doc.type](doc.system, { parent: item, strict: true });
            } catch (err) {
                throw new Error(`${pack}/${file} failed validation: ${(err as Error).message}`);
            }
            validated++;
        }
    }
    if (!validated) console.warn("smoke: no pack sources found; run `npm run packs` to validate them too");

    assert.deepEqual([...new Set(multiSelf)], [], "abilities whose self effects would replace each other");
    const entries = Object.keys(ABILITY_AUTOMATION).filter((k) => !k.startsWith("Summon/")).length;
    console.log(
        `smoke: ok (${entries} automated abilities, ${Object.keys(PASSIVE_AUTOMATION).length} passives, ${variantsChecked} choice variants, ${specs} effect specs, ${validated} compendium entries)`,
    );
} finally {
    await vite.close();
}
