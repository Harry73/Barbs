/* global game, canvas, CONFIG, foundry, CONST, Actor, Combat */
/* ---------- Scenarios: long fixed sequences, each step checked by hand and against a golden ---------- */
//
// A scenario runs a set sequence (edits to a character sheet, a whole combat) and records the state after each step.
// Every step asserts what it should have changed, by hand; the whole state is also compared against a golden file in
// scripts/live/goldens/, so anything that changed that shouldn't have shows up too. A golden that doesn't exist yet is
// written from the run (read it before trusting it); LIVE_UPDATE_GOLDENS=1 re-records them after an intended change.

/** Where two values differ, as "path: expected X, got Y" lines. */
function diffPaths(want, got, at = "", out = []) {
    if (JSON.stringify(want) === JSON.stringify(got)) return out;
    const isObj = (v) => v && typeof v === "object";
    if (Array.isArray(want) && Array.isArray(got)) {
        const n = Math.max(want.length, got.length);
        for (let i = 0; i < n; i++) diffPaths(want[i], got[i], `${at}[${i}]`, out);
    } else if (isObj(want) && isObj(got) && !Array.isArray(want) && !Array.isArray(got)) {
        for (const k of new Set([...Object.keys(want), ...Object.keys(got)])) diffPaths(want[k], got[k], at ? `${at}.${k}` : k, out);
    } else {
        out.push(`${at || "(root)"}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    }
    return out;
}

/** A scenario's steps: each records its state and checks it against the golden, if there is one. */
function scenario(name) {
    const run = (window.GOLDENS_ACTUAL[name] = { complete: false, steps: {} });
    const golden = window.GOLDENS?.[name];
    let n = 0;
    return {
        step(label, state) {
            const key = `${String(++n).padStart(2, "0")} ${label}`;
            const plain = JSON.parse(JSON.stringify(state));
            run.steps[key] = plain;
            if (!golden) return plain;
            if (!(key in golden)) throw new Error(`no golden for step "${key}" (re-record with LIVE_UPDATE_GOLDENS=1)`);
            const diffs = diffPaths(golden[key], plain);
            if (diffs.length) throw new Error(`step "${key}" differs from its golden:\n${diffs.slice(0, 15).join("\n")}${diffs.length > 15 ? `\n...and ${diffs.length - 15} more` : ""}`);
            return plain;
        },
        done() {
            run.complete = true;
            if (golden && Object.keys(golden).length !== n) throw new Error(`the golden has ${Object.keys(golden).length} steps, the run ${n}`);
        },
    };
}

/** An element's text as the sheet shows it, with inputs and selects read as their values. */
function shownText(el) {
    const clone = el.cloneNode(true);
    const originals = [...el.querySelectorAll("input, select, textarea")];
    [...clone.querySelectorAll("input, select, textarea")].forEach((field, i) => {
        const o = originals[i];
        if (o.type === "hidden") return field.remove();
        const value = o.type === "checkbox" ? (o.checked ? "[x]" : "[ ]") : o.tagName === "SELECT" ? (o.selectedOptions[0]?.textContent ?? "") : o.value;
        field.replaceWith(document.createTextNode(` ${value} `));
    });
    return clone.textContent.replace(/\s+/g, " ").trim();
}

/** Each row (table row or list item) under root, outermost only, as shown text. */
function rows(root, selector = "tr, li") {
    if (!root) return [];
    const text = (el) => (el.tagName === "TR" ? [...el.cells].map(shownText).join(" | ") : shownText(el));
    return [...root.querySelectorAll(selector)].filter((el) => !el.parentElement.closest(selector)).map(text).filter((t) => t.replace(/[\s|]/g, ""));
}

/** A character's whole sheet: the data it's drawn from, and what each tab shows. */
async function sheetState(actor) {
    const d = actor.system.derived;
    const sheet = actor.sheet;
    await sheet.render({ force: true });
    await until(() => sheet.rendered && sheet.element?.querySelector('section.tab[data-tab="stats"]'), "the sheet");
    await sleep(150);
    const tab = (id) => sheet.element.querySelector(`section.tab[data-tab="${id}"]`);
    const state = {
        level: d.level,
        attributes: Object.fromEntries(Object.entries(d.attributes).map(([k, a]) => [k, a.total])),
        stats: Object.fromEntries(Object.entries(d.stats).map(([k, s]) => [k, s.value])),
        resources: Object.fromEntries(Object.entries(d.resources).map(([k, r]) => [k, `${r.value}/${r.max}`])),
        items: actor.items
            .map((i) => `${i.type}: ${i.name}${i.type === "skill" ? ` (${i.system.points} points)` : ""}${i.system.equipped ? ` (equipped, ${i.system.slot})` : ""}`)
            .sort(),
        effects: [...actor.allApplicableEffects()].filter((e) => e.active).map((e) => `${e.name}${e.getFlag("barbs", "stacks") ? ` ×${e.getFlag("barbs", "stacks")}` : ""}`).sort(),
        shown: {
            stats: rows(tab("stats")),
            skills: rows(tab("skills")),
            inventory: rows(tab("inventory")),
            abilities: rows(tab("abilities")),
            effects: rows(tab("effects")),
            actions: [...(tab("actions")?.querySelectorAll("[data-action-name]") ?? [])].map((e) => e.dataset.actionName),
        },
    };
    return state;
}

/** A compendium document's data, by pack and name. */
async function fromPack(pack, name) {
    const p = game.packs.get(`barbs.${pack}`);
    const index = await p.getIndex();
    const entry = index.find((e) => e.name === name);
    assert(entry, `no ${name} in ${pack}`);
    return (await p.getDocument(entry._id)).toObject();
}

test("scenario: editing a character sheet", async ({ caster }) => {
    const s = scenario("sheet-edits");
    // A plain character: every attribute 0, no overrides, full resources.
    const pc = await Actor.create({ name: "Sheet Test", type: "character", flags: { barbs: { [TAG]: true } } });
    await pc.update(Object.fromEntries(Object.keys(pc.system.attributes).map((k) => [`system.attributes.${k}.value`, 0])));
    await pc.update({ "system.resources.health.value": 100, "system.resources.stamina.value": 100, "system.resources.mana.value": 100 });
    void caster;
    const stat = (k) => pc.system.derived.stats[k].value;
    let st;
    try {
        st = s.step("a fresh character", await sheetState(pc));
        equal(st.level, 200, "level: 20 attributes at 0 (10 above the minimum each)");
        for (const [k, v] of Object.entries({ health: 100, stamina: 100, mana: 100, ac: 10, evasion: 10, magicResist: 10, conditionResist: 10, speed: 30, critChance: 10, buffLimit: 5 })) equal(stat(k), v, k);

        await pc.update({ "system.attributes.vit.value": 5, "system.attributes.tgh.value": 4, "system.attributes.agi.value": 3, "system.attributes.ref.value": -2, "system.attributes.str.value": 6 });
        st = s.step("attributes: VIT 5, TGH 4, AGI 3, REF -2, STR 6", await sheetState(pc));
        equal(stat("health"), 150, "health 100 + 10 per VIT");
        equal(stat("ac"), 14, "AC 10 + TGH");
        equal(stat("speed"), 35, "speed: +5 per 2 AGI");
        equal(stat("evasion"), 8, "evasion 10 + REF");
        equal(stat("meleeDamage"), 6, "melee damage = STR");
        equal(st.level, 216, "level +16");

        const [pain] = await pc.createEmbeddedDocuments("Item", [await fromPack("skills", "Athletics: Pain Tolerance")]);
        await pain.update({ "system.points": 3 });
        st = s.step("add a skill with 3 points", await sheetState(pc));
        equal(st.level, 219, "skill points count toward level");
        assert(st.shown.skills.some((r) => /Athletics: Pain Tolerance \| COM \| 3 \| D \| \+15/.test(r)), `shown as rank D, +15: ${st.shown.skills.join(" / ")}`);

        await pain.update({ "system.points": 5 });
        const fivePoints = s.step("edit the skill to 5 points", await sheetState(pc));
        equal(fivePoints.level, 221);
        equal(pc.items.get(pain.id).system.modifier, 25, "rank bonus 5 per point, plus COM (0; Pain Tolerance is a Composure skill)");

        const [climb] = await pc.createEmbeddedDocuments("Item", [await fromPack("skills", "Athletics: Climbing")]);
        await climb.update({ "system.points": 1 });
        st = s.step("add a second skill", await sheetState(pc));
        equal(st.level, 222);
        await climb.delete();
        st = s.step("remove the second skill", await sheetState(pc));
        equal(JSON.stringify(st), JSON.stringify(fivePoints), "back exactly as it was");

        await pain.delete();
        st = s.step("remove the first skill", await sheetState(pc));
        equal(st.level, 216);

        const armor = await equip(pc, "Chainmail", "body", {}, [
            { type: "stat", key: "system.stats.ac.bonus", value: "5" },
            { type: "stat", key: "system.stats.evasion.bonus", value: "-5" },
        ]);
        await armor.update({ "system.equipped": false });
        st = s.step("add armor, not worn", await sheetState(pc));
        equal(stat("ac"), 14, "armor that isn't worn does nothing");
        assert(st.shown.inventory.some((r) => r.includes("Chainmail")), "listed in the inventory");

        await armor.update({ "system.equipped": true });
        st = s.step("wear the armor", await sheetState(pc));
        equal(stat("ac"), 19, "AC +5");
        equal(stat("evasion"), 3, "evasion -5");

        const effect = armor.effects.contents[0];
        await effect.update({ "system.modifiers": effect.system.toObject().modifiers.map((m) => (m.key === "system.stats.ac.bonus" ? { ...m, value: "8" } : m)) });
        st = s.step("edit the armor's AC bonus to +8", await sheetState(pc));
        equal(stat("ac"), 22, "AC +8");

        await equip(pc, "Ring of Might", "ring", {}, [{ type: "stat", key: "system.attributes.str.bonus", value: "2" }]);
        st = s.step("wear a ring of +2 STR", await sheetState(pc));
        equal(pc.system.derived.attributes.str.total, 8, "STR 6 + 2");
        equal(stat("meleeDamage"), 8, "melee damage follows STR");
        equal(st.level, 216, "gear doesn't change level");

        await armor.update({ "system.equipped": false });
        st = s.step("take the armor off", await sheetState(pc));
        equal(stat("ac"), 14);
        equal(stat("evasion"), 8);

        for (const item of pc.items.filter((i) => i.type === "equipment")) await item.delete();
        st = s.step("remove the gear", await sheetState(pc));
        equal(stat("meleeDamage"), 6);
        equal(st.items.length, 0);

        const shrapnel = await learn(pc, "Sniper", "Shrapnel Shot");
        await until(() => pc.items.some((i) => i.type === "passive" && i.name === "Spotter"), "the Sniper passive");
        st = s.step("learn a Sniper ability", await sheetState(pc));
        equal(st.level, 216 + shrapnel.system.tier, "an ability's tier counts toward level");
        assert(st.shown.actions.some((a) => a.startsWith("Shrapnel Shot")), "on the Actions tab");
        const bola = await learn(pc, "Sniper", "Bola Shot");
        st = s.step("learn a second Sniper ability", await sheetState(pc));
        equal(st.level, 216 + shrapnel.system.tier + bola.system.tier);
        equal(pc.items.filter((i) => i.type === "passive").length, 1, "still one passive");

        await bola.delete();
        await shrapnel.delete();
        await until(() => !pc.items.some((i) => i.type === "passive"), "the passive gone with the last Sniper ability");
        st = s.step("forget both", await sheetState(pc));
        equal(st.level, 216);

        const moonwalk = await learn(pc, "Dancer", "Moonwalk");
        await until(() => pc.items.some((i) => i.type === "passive"), "the Dancer passive");
        await withChoices({ combo: false }, () => pc.useAbility(moonwalk));
        await until(() => pc.effects.some((e) => e.name === "Moonwalk"), "the Moonwalk buff");
        st = s.step("cast a self-buff", await sheetState(pc));
        equal(stat("speed"), 45, "Moonwalk +10 speed");
        assert(st.shown.effects.some((r) => r.includes("Moonwalk")), `on the Effects tab: ${st.shown.effects.join(" / ")}`);

        await pc.effects.find((e) => e.name === "Moonwalk").delete();
        st = s.step("remove the buff", await sheetState(pc));
        equal(stat("speed"), 35);
        s.done();
    } finally {
        await pc.sheet.close();
    }
});

/* ---------- The combat scenario ---------- */

/** Every roll from a fixed sequence, so a combat comes out the same each run. */
function seedDice(seed) {
    const original = CONFIG.Dice.randomUniform;
    const twister = new foundry.dice.MersenneTwister(seed);
    CONFIG.Dice.randomUniform = () => twister.random();
    return () => (CONFIG.Dice.randomUniform = original);
}

/** Wait until the chat has been quiet for a moment: the action's messages, triggers, and turn hooks are done. */
async function settle() {
    let last = game.messages.size;
    let quietSince = Date.now();
    const start = Date.now();
    while (Date.now() - quietSince < 600 && Date.now() - start < 15000) {
        await sleep(100);
        if (game.messages.size !== last) {
            last = game.messages.size;
            quietSince = Date.now();
        }
    }
}

/** Everyone's state, and what the chat said since `since`, in words. */
function combatState(actors, since) {
    const who = Object.fromEntries(
        actors.map((a) => {
            const r = a.system.derived.resources;
            return [
                a.name,
                {
                    health: `${r.health.value}/${r.health.max}`,
                    stamina: r.stamina.value,
                    mana: r.mana.value,
                    shielding: a.system.shielding?.value ?? 0,
                    statuses: [...a.statuses].sort(),
                    effects: a.effects
                        .filter((e) => e.active)
                        .map((e) => `${e.name}${e.getFlag("barbs", "stacks") ? ` ×${e.getFlag("barbs", "stacks")}` : ""}`)
                        .sort(),
                },
            ];
        }),
    );
    const chat = game.messages.contents
        .filter((m) => m.timestamp >= since)
        .sort((a, b) => a.timestamp - b.timestamp)
        .map((m) => {
            const el = document.createElement("div");
            el.innerHTML = `${m.flavor ?? ""} ${m.content ?? ""}`;
            // The results, not the rulebook text or the buttons.
            for (const hidden of el.querySelectorAll(".card-description, .card-meta, .card-buttons, button, .undo-row")) hidden.remove();
            const roll = m.rolls?.[0] && !m.getFlag("barbs", "card") ? ` [${m.rolls.map((r) => r.total).join(", ")}]` : "";
            return `${el.textContent.replace(/\s+/g, " ").trim()}${roll}`;
        })
        .filter(Boolean);
    return { who, chat };
}

test("scenario: a fixed two-round combat", async ({ scene }) => {
    const s = scenario("combat");
    const unseed = seedDice(20261129);
    const made = [];
    const actor = async (name, type, system, extra = {}) => {
        const a = await Actor.create({ name, type, flags: { barbs: { [TAG]: true } }, system, ...extra });
        made.push(a);
        return a;
    };
    const place = async (a, x, y, disposition) => {
        const data = (await a.getTokenDocument({ x, y, disposition, actorLink: true })).toObject();
        const [doc] = await scene.createEmbeddedDocuments("Token", [data]);
        return until(() => canvas.tokens.get(doc.id), `${a.name}'s token`);
    };
    const { FRIENDLY, HOSTILE } = CONST.TOKEN_DISPOSITIONS;
    let combat = null;
    // Just this fight on the scene: the usual test tokens would be in range of things.
    await scene.deleteEmbeddedDocuments("Token", scene.tokens.map((t) => t.id));
    try {
        // The party: full sheets (attributes, gear, a skill, abilities from their class).
        const pcStats = (attrs) => ({ attributes: Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, { value: v }])) });
        const base = { vit: 4, end: 4, spt: 4, tgh: 2, ref: 2, res: 2, frt: 2, pre: 0, agi: 2 };
        const sam = await actor("Sam", "character", pcStats({ ...base, dex: 6 }));
        const cara = await actor("Cara", "character", pcStats({ ...base, atn: 6, spt: 8 }));
        const sid = await actor("Sid", "character", pcStats({ ...base, str: 6, tgh: 6 }));
        for (const a of [sam, cara, sid]) {
            const zero = Object.fromEntries(Object.keys(a.system.attributes).filter((k) => !(k in base) && !["dex", "atn", "str", "spt", "tgh"].includes(k)).map((k) => [`system.attributes.${k}.value`, 0]));
            await a.update(zero);
            const r = a.system.derived.resources;
            await a.update({ "system.resources.health.value": r.health.max, "system.resources.stamina.value": r.stamina.max, "system.resources.mana.value": r.mana.max });
        }
        await equip(sam, "Longbow", "mainHand", weaponSys("bow", "2d6"));
        await equip(sam, "Leather", "body", {}, [{ type: "stat", key: "system.stats.ac.bonus", value: "3" }]);
        await equip(sid, "Tower Shield", "offhand", weaponSys("shield", "1d8"), [{ type: "stat", key: "system.stats.ac.bonus", value: "5" }]);
        await equip(sid, "Arming Sword", "mainHand", weaponSys("longblade", "1d10"));
        await equip(cara, "Focus", "neck", {}, [{ type: "stat", key: "system.stats.magicDamage.bonus", value: "4" }]);
        const [shields] = await sid.createEmbeddedDocuments("Item", [await fromPack("skills", "Armor Mastery: Shields")]);
        await shields.update({ "system.points": 4 });
        const shrapnel = await learn(sam, "Sniper", "Shrapnel Shot");
        const bola = await learn(sam, "Sniper", "Bola Shot");
        const freeze = await learn(cara, "Cryomancer", "Flash Freeze");
        const shatter = await learn(cara, "Cryomancer", "Shatter");
        const rapid = await learn(sid, "Sentinel", "Rapid Shields");
        const guillotine = await learn(sid, "Sentinel", "Crossguard Guillotine");
        for (const a of [sam, cara, sid]) await until(() => a.items.some((i) => i.type === "passive"), `${a.name}'s passive`);

        // The enemies: stat blocks.
        const npc = (o) => ({ overrides: { health: o.health, ac: o.ac, evasion: o.evasion, magicResist: o.mr, conditionResist: o.cr, stamina: 100, mana: 100 }, details: { creatureTypes: o.types ?? "" } });
        const imp = await actor("Imp", "npc", npc({ health: 80, ac: 3, evasion: 10, mr: 10, cr: 10, types: "demon" }));
        const brute = await actor("Brute", "npc", npc({ health: 150, ac: 12, evasion: 0, mr: 0, cr: 20 }));
        const wraith = await actor("Wraith", "npc", npc({ health: 100, ac: 0, evasion: 20, mr: 30, cr: 30, types: "undead" }));
        for (const a of [imp, brute, wraith]) {
            const r = a.system.derived.resources;
            await a.update({ "system.resources.health.value": r.health.max, "system.resources.stamina.value": r.stamina.max, "system.resources.mana.value": r.mana.max });
        }
        const club = await equip(brute, "Club", "mainHand", weaponSys("blunt", "2d8"));

        const tokens = {
            sam: await place(sam, 200, 500, FRIENDLY),
            cara: await place(cara, 200, 700, FRIENDLY),
            sid: await place(sid, 400, 600, FRIENDLY),
            imp: await place(imp, 900, 600, HOSTILE),
            brute: await place(brute, 1000, 600, HOSTILE),
            wraith: await place(wraith, 1100, 600, HOSTILE),
        };
        const everyone = [sam, cara, sid, imp, brute, wraith];
        let since = Date.now();
        const record = async (label) => {
            await settle();
            const state = s.step(label, combatState(everyone, since));
            since = Date.now();
            return state;
        };
        const hp = (a) => a.system.derived.resources.health.value;
        await record("everyone at full");
        equal(hp(sid), 140, "Sid: 100 + 10 per VIT 4");

        combat = await Combat.create({ scene: scene.id, active: true });
        await combat.createEmbeddedDocuments(
            "Combatant",
            Object.values(tokens).map((t, i) => ({ tokenId: t.id, sceneId: scene.id, actorId: t.actor.id, initiative: 60 - 10 * i })),
        );
        await combat.startCombat();
        const next = async () => {
            const turn = combat.turn;
            const round = combat.round;
            await combat.nextTurn();
            await until(() => combat.turn !== turn || combat.round !== round, "the next turn");
        };
        const castAt = async (who, item, targetTokens, choices = {}) => {
            target(...targetTokens);
            const t0 = Date.now();
            await withChoices(choices, () => who.useAbility(item));
            return latestCard(item.name, t0);
        };

        // Round 1. Sam Spots the Imp and shoots it with Shrapnel Shot: it splashes the Brute and the Wraith.
        equal(combat.combatant.actor.id, sam.id, "Sam goes first");
        const sheet = sam.sheet;
        await sheet.render({ force: true, tab: "actions" });
        target(tokens.imp);
        (await until(() => sheet.element?.querySelector('[data-action="passiveAction"][data-key="spot"]'), "Spot target")).click();
        await until(() => imp.statuses.has("spotted"), "the Imp Spotted");
        await sheet.close();
        const impBefore = hp(imp);
        let card = await castAt(sam, shrapnel, [tokens.imp]);
        await click(card, "applyAll", { shift: false });
        await until(() => hp(imp) < impBefore || game.messages.contents.some((m) => m.timestamp >= card.timestamp && /dodges/.test(m.content)), "the shot resolved");
        const shrapnelCard = await until(() => game.messages.contents.find((m) => m.timestamp >= card.timestamp && m.getFlag("barbs", "card")?.sourceName?.includes("(shrapnel)")) ?? (hp(imp) === impBefore ? "dodged" : null), "the shrapnel card (or a dodge)");
        if (shrapnelCard !== "dodged") await click(shrapnelCard, "applyAll", { shift: false });
        let st = await record("Sam: Spot the Imp, Shrapnel Shot it, apply the splash");
        assert(st.who.Imp.statuses.includes("spotted"), "the Imp is Spotted");

        await next();
        // Frozen on the Brute (targeted first), Slowed on the Wraith next to it.
        card = await castAt(cara, freeze, [tokens.brute, tokens.wraith]);
        await click(card, "applyAll", { shift: false });
        st = await record("Cara: Flash Freeze the Brute, Slowing the Wraith beside it");
        assert(st.who.Cara.mana < cara.system.derived.resources.mana.max, "Cara paid mana");
        assert(!st.who.Brute.statuses.includes("slowed") && !st.who.Wraith.statuses.includes("frozen"), "Frozen only on the first target, Slowed only on the rest");

        await next();
        card = await castAt(sid, rapid, [tokens.sam], { who: "ally" });
        await click(card, "applyAll", { shift: false });
        st = await record("Sid: Rapid Shields on Sam");
        assert(st.who.Sam.effects.some((e) => e.startsWith("Rapid Shields")), "Sam has the block");

        await next(); // the Imp's turn: it does nothing
        await next(); // the Brute's turn: Frostbite, if it's under Cara's condition; then it clubs Sam
        st = await record("the Brute's turn starts");
        target(tokens.sam);
        const t1 = Date.now();
        await brute.weaponAttack(club);
        card = await latestCard("Club", t1);
        const samBefore = hp(sam);
        await click(card, "applyAll", { shift: false });
        st = await record("the Brute clubs Sam");
        if (!st.chat.some((l) => /dodges/.test(l))) {
            equal(hp(sam), samBefore, "Rapid Shields blocks all of it");
            assert(!st.who.Sam.effects.some((e) => e.startsWith("Rapid Shields")), "and is used up");
        }

        await next(); // the Wraith's turn
        await next(); // round 2, Sam
        st = await record("round 2 starts");
        equal(combat.round, 2);

        // Round 2.
        card = await castAt(sam, bola, [tokens.wraith], { spotting: false });
        await click(card, "applyAll", { shift: false });
        await record("Sam: Bola Shot the Wraith");

        await next();
        card = await castAt(cara, shatter, [tokens.brute]);
        await click(card, "applyAll", { shift: false });
        await record("Cara: Shatter the Brute");

        await next();
        card = await castAt(sid, guillotine, [tokens.imp]);
        await click(card, "applyAll", { shift: false });
        await record("Sid: Crossguard Guillotine the Imp");

        for (let i = 0; i < 4; i++) await next();
        st = await record("round 3 starts");
        equal(combat.round, 3);
        s.done();
    } finally {
        unseed();
        if (combat && game.combats.get(combat.id)) await combat.delete();
        for (const a of made) if (game.actors.get(a.id)) await a.delete();
    }
});
