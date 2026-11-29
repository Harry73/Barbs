/**
 * Using abilities and weapons. Runs entirely on the user's client:
 *   1. ask the ability's questions (plus any its caster's passives add)
 *   2. place its area and target what's inside, if it has one
 *   3. pay the cost (creature resources or passive resources like Ki)
 *   4. apply effects to the caster
 *   5. roll damage or healing, with effects and passives folded in
 *   6. let passives react (bank Healing Mana, empower the Ritual Dagger)
 *   7. post a card whose buttons apply the results to targets
 * Cancelling the dialog or the area placement cancels the whole use, before anything is paid.
 */
import { CROWD_CONTROL } from "./helpers.ts";
import type { CreatureModel } from "../data/actor/creature.ts";
import { PULSE_TIMES, type PulseData } from "../data/effect.ts";
import type { DamageKey } from "../rules/damage-math.ts";
import type { AbilityModel, EquipmentModel } from "../data/item/models.ts";
import { applyEffectToActor, applyHealingToActor, applyShieldingToActor } from "../effects/apply.ts";
import { AttackBuilder, mainWeapon, offhandWeapon, weaponsFor, type AttackResult, type Hand } from "../rolls/attack.ts";
import { bounceResult, postCard, type CardContent, type CardFlags } from "../chat/card.ts";
import type { UndoRecord } from "../chat/undo.ts";
import { activePassives, adjustResource, withMonkDie } from "../passives/index.ts";
import type { PassiveDelta, RollInfo } from "../passives/types.ts";
import { affected, aimShots, placeArea, type AreaResult, type Shot } from "./area.ts";
import { concentrationMarkerData, concentrationMarkers } from "../concentration.ts";
import { expectedWeaponCategories, holdsExpectedWeapon } from "../rules/hands.ts";
import { rollOptions } from "../rules/roll-options.ts";
import { SYSTEM_ID, WEAPON_CATEGORIES } from "../config.ts";
import { getAutomation } from "./catalog.ts";
import { askChoices, bindChoices, defaultChoices } from "./choices.ts";
import { contextData, makeContext, resolve, type UseContext } from "./context.ts";
import { buildEffectData, type EffectSource } from "./effects.ts";
import type { AbilityAutomation, AttackSpec, ChoiceSpec, Cost, CostResource, EffectSpec } from "./types.ts";
import { esc } from "../chat/html.ts";

const CREATURE_RESOURCES = ["health", "stamina", "mana"];

/* -------------------------------------------- */
/*  Costs                                       */
/* -------------------------------------------- */

interface Paid {
    label: string;
    deltas: Partial<Record<CostResource, number>>;
    passiveDeltas: PassiveDelta[];
    mana: number;
}

/** Pay costs in creature resources and/or passive resources (Ki). All or nothing. */
async function payCosts(actor: Actor.Implementation, costs: Cost[], what: string): Promise<Paid | false> {
    costs = costs.filter((c) => c.amount > 0);
    const totals = new Map<string, number>();
    for (const c of costs) totals.set(c.resource, (totals.get(c.resource) ?? 0) + c.amount);

    const resources = (actor.system as unknown as CreatureModel).derived.resources;
    const { resourceValue } = await import("../passives/index.ts");
    for (const [resource, amount] of totals) {
        const have = CREATURE_RESOURCES.includes(resource) ? resources[resource as CostResource].value : resourceValue(actor, resource);
        if (have < amount) {
            ui.notifications?.warn(`${actor.name} doesn't have ${amount} ${resource} for ${what} (has ${have}).`);
            return false;
        }
    }

    const update: Record<string, { value: number }> = {};
    const paid: Paid = { label: "", deltas: {}, passiveDeltas: [], mana: totals.get("mana") ?? 0 };
    for (const [resource, amount] of totals) {
        if (CREATURE_RESOURCES.includes(resource)) {
            update[resource] = { value: resources[resource as CostResource].value - amount };
            paid.deltas[resource as CostResource] = -amount;
        } else {
            const delta = await adjustResource(actor, resource, -amount);
            if (delta) paid.passiveDeltas.push(delta);
        }
    }
    if (Object.keys(update).length) await actor.update({ system: { resources: update } } as never);
    paid.label = [...totals].map(([r, a]) => `${a} ${r}`).join(" + ");
    return paid;
}

/* -------------------------------------------- */
/*  Attacks                                     */
/* -------------------------------------------- */

/** Set up an attack's builder (base damage, scaling, ability options, effect modifiers) without rolling yet. */
function prepareAttack(
    actor: Actor.Implementation,
    spec: AttackSpec,
    ctx: UseContext,
    damage = spec.damage,
    { skipSingleUse = false, area = false }: { skipSingleUse?: boolean; area?: boolean | string } = {},
): AttackBuilder {
    const { rollType, scaling = rollType === "magic" ? "magic" : "weapon" } = spec;
    const { weapon, offWeapon } = scaling === "weapon" ? weaponsFor(actor, ctx.hand) : { weapon: null, offWeapon: null };
    const builder = new AttackBuilder(actor, { rollType, weapon, offWeapon });
    if (scaling === "weapon" && ctx.hand === "off" && !weapon) builder.addNote("No offhand weapon held, so no weapon was used.");
    if (offWeapon) {
        builder.addNote(`Dual wielding ${weapon?.name ?? "nothing"} and ${offWeapon.name}: both weapons' effects apply, scaling from the better of the two.`);
    }
    if (spec.includeWeapon) {
        if (!builder.addWeapon()) builder.addNote("No weapon equipped, so the weapon's own damage wasn't rolled.");
    }
    for (const part of damage) builder.addDamage(part.formula, part.type);
    if (scaling === "magic" && damage.length) builder.addStat("magicDamage", damage[0].type);
    if (scaling === "weapon" && !spec.includeWeapon) {
        if (weapon) builder.addWeaponScaling();
        else builder.addNote("No weapon held, so no weapon scaling was added.");
    }
    // The rulebook tags weapon abilities with what they're used with ("bow", "rapier"). Holding something else (or
    // nothing) still rolls, but its weapon-type bonuses won't apply, so say so loudly instead of failing quietly.
    if (rollType === "physical" && scaling === "weapon") {
        const expected = expectedWeaponCategories(ctx.ability?.tags);
        const held = [weapon, offWeapon]
            .map((w) => (w?.system as unknown as EquipmentModel | undefined)?.weapon.category)
            .filter((c): c is string => !!c);
        if (!holdsExpectedWeapon(expected, held)) {
            const names = [...expected].map((c) => (WEAPON_CATEGORIES as Record<string, string>)[c] ?? c).join(" or ");
            const holding = [weapon, offWeapon].filter(Boolean).map((w) => w!.name).join(" and ") || "no weapon";
            const warning = `${ctx.item?.name ?? "This ability"} is used with a ${names}, but you're holding ${holding}. Bonuses for ${names} attacks won't apply. (A weapon counts once it's equipped in a hand slot with a damage formula.)`;
            builder.addNote(warning);
            ui.notifications?.warn(warning);
        }
    }
    if (spec.increase) builder.addMultiplier("all", spec.increase);
    if (spec.canCrit) builder.enableCrit();
    if (spec.critChance) builder.addCritChance(spec.critChance);
    if (spec.critDamage) builder.addCritDamage(spec.critDamage);
    if (spec.maximize) builder.maximize();
    builder.ignoreDefenses({ ac: spec.ignoreAC, mr: spec.ignoreMR });
    if (spec.cannotMiss) builder.cannotMiss();
    for (const c of spec.conditional ?? []) builder.addConditional({ ...c, key: c.key ?? "all", source: ctx.item?.name ?? "Ability" });
    if (spec.accuracy) builder.addAccuracy(spec.accuracy);
    if (spec.lethality) builder.addLethality(spec.lethality);
    if (spec.lifesteal) builder.addLifesteal(spec.lifesteal);
    if (spec.unblockable) builder.addUnblockable(spec.unblockable);
    if (skipSingleUse) builder.skipSingleUse();
    // Tell conditions what this roll is (ability tags, class, hand, area, targets) before effects are folded in.
    builder.setFacts({
        tags: ctx.ability?.tags ?? [],
        abilityName: ctx.item?.name ?? null,
        className: ctx.ability?.className ?? null,
        hand: ctx.hand,
        area,
        targets: ctx.targets,
    });
    return builder.applyEffects();
}

/** A tier of a distance-tiered attack, rolled separately. */
export interface TierResult {
    within: number;
    result: AttackResult;
}

type PassiveRollInfo = Omit<RollInfo, "actor" | "rollType" | "weapon" | "damageTypes">;

/**
 * Roll an attack. Tiered attacks roll each tier; every tier's builder collects effect modifiers before any of them
 * rolls, so a single-use buff applies to all tiers and is consumed once.
 */
async function rollAttack(
    actor: Actor.Implementation,
    spec: AttackSpec,
    ctx: UseContext,
    info: PassiveRollInfo,
    combo: boolean,
    /** The area's shape ("line", "cone"...), for the area:<shape> fact; false for a targeted attack. */
    area: string | false = false,
): Promise<{ result: AttackResult; tiers: TierResult[] }> {
    const finish = (builder: AttackBuilder) => {
        builder.applyPassives(info);
        if (combo) builder.enableCombo(spec.combo ?? 0);
        return builder;
    };
    if (!spec.tiers?.length) {
        return { result: await finish(prepareAttack(actor, spec, ctx, spec.damage, { area })).evaluate({ hits: spec.hits }), tiers: [] };
    }
    const builders = spec.tiers.map((tier) => ({ within: tier.within, builder: finish(prepareAttack(actor, spec, ctx, tier.damage, { area })) }));
    const tiers: TierResult[] = [];
    for (const { within, builder } of builders) tiers.push({ within, result: await builder.evaluate({ hits: spec.hits }) });
    // The "main" result carries everything for undo, summaries, and dice animations.
    const merged: AttackResult = {
        ...tiers[0].result,
        hits: tiers.flatMap((t) => t.result.hits),
        parts: tiers.flatMap((t) => t.result.parts),
        rolls: tiers.flatMap((t) => t.result.rolls),
        consumed: [...new Set(tiers.flatMap((t) => t.result.consumed))],
        consumedEffects: tiers.flatMap((t) => t.result.consumedEffects),
        passiveDeltas: tiers.flatMap((t) => t.result.passiveDeltas),
        quantityDeltas: tiers.flatMap((t) => t.result.quantityDeltas),
        notes: [...new Set(tiers.flatMap((t) => t.result.notes))],
    };
    return { result: merged, tiers };
}

/* -------------------------------------------- */
/*  Running an automation                       */
/* -------------------------------------------- */

export interface RunOptions {
    actor: Actor.Implementation;
    automation: AbilityAutomation | null;
    title: string;
    img: string;
    /** The ability item, when there is one (passive actions and summon attacks have none). */
    item?: Item.Implementation | null;
    subtitle?: string;
    meta?: CardContent["meta"];
    description?: string;
    /** Rulebook cost when the automation doesn't override it. */
    defaultCost?: Cost | null;
    /** Rulebook duration for effects that don't set one. */
    duration?: string;
    className?: string;
    tags?: string[];
    /** Catalog key, so effect buttons can find the automation again ("Class/Ability" by default). */
    automationKey?: string;
    /** Which hand(s) a physical ability is used with. Default: main hand. */
    hand?: Hand;
    /** Effect data to put on the user right away (a potion drunk), besides the automation's own self effects. */
    selfEffectData?: Record<string, unknown>[];
    /** Effect data the card offers to apply to targets (a bomb's conditions). */
    targetEffectData?: Record<string, unknown>[];
    /** Item quantities this use changes (a potion used up), applied now and given back by undo. */
    quantityDeltas?: { itemUuid: string; delta: number }[];
}

export async function runAutomation(opts: RunOptions): Promise<void> {
    const { actor, automation, item = null } = opts;
    const tags = (opts.tags ?? []).map((t) => t.toLowerCase());
    const className = opts.className ?? "";
    const passives = activePassives(actor);

    // 1. Choices (the ability's, then any its caster's passives add), and up-front random rolls
    const passiveChoices = passives.flatMap((p) => p.automation.abilityChoices?.({ actor, tags, abilityName: opts.title, className }, p.handle) ?? []);
    // Concentration abilities ask whether you're concentrating (ticked by default), unless they already ask.
    // Recasting an ability you're already concentrating on continues that concentration instead of starting another.
    const ongoing = concentrationMarkers(actor).find((m) => foundry.utils.getProperty(m, `flags.${SYSTEM_ID}.concentration.ability`) === opts.title);
    const concentrationChoice: ChoiceSpec[] =
        tags.includes("concentration") && !ongoing && !(automation?.choices ?? []).some((c) => c.key === "concentrate")
            ? [{ key: "concentrate", label: "Concentrate on it", type: "checkbox", default: true, hint: "Its effects end when your concentration does." }]
            : [];
    // Questions about whoever's targeted (Power Spike: which of your buffs on them). A message instead stops the cast.
    const targeted = [...(game.user?.targets ?? [])].map((t) => t.actor).filter((a): a is Actor.Implementation => !!a);
    const aboutTargets = automation?.targetChoices?.(actor, targeted) ?? [];
    if (typeof aboutTargets === "string") return void ui.notifications?.warn(aboutTargets);
    const allChoices = [...(automation?.choices ?? []), ...aboutTargets, ...passiveChoices, ...concentrationChoice];
    const choiceSpecs = bindChoices(actor, allChoices);
    const asked = await askChoices(opts.title, choiceSpecs);
    if (asked === null) return;
    // Questions bindChoices dropped (dual-shield options when you aren't holding two) answer with their defaults.
    const choices = { ...defaultChoices(allChoices), ...asked };
    const rolls: Record<string, number> = {};
    const rollNotes: string[] = [];
    for (const [key, formula] of Object.entries(automation?.rolls ?? {})) {
        const roll = await new Roll(withMonkDie(formula, actor)).evaluate();
        rolls[key] = roll.total ?? 0;
        rollNotes.push(`Rolled ${key}: ${formula} = ${roll.total}`);
    }
    const ctx = makeContext(actor, item, choices, undefined, { rolls, hand: opts.hand ?? "main" });

    // 2. Area. Remember who was targeted beforehand: an aimed line (Ice Spear) treats them as the main target.
    const preTargets = new Set([...(game.user?.targets ?? [])].map((t) => t.document.uuid));
    const area = resolve(automation?.area, ctx);
    let areaResult: AreaResult | null = null;
    if (area) {
        areaResult = await placeArea(actor, area, { reflect: tags.includes("spell") });
        if (!areaResult) return;
    }
    // A volley of aimed shots: cancelling the first shot cancels the cast.
    const shotsSpec = resolve(automation?.shots, ctx);
    let shots: Shot[] | null = null;
    if (shotsSpec) {
        shots = await aimShots(actor, shotsSpec);
        if (!shots) return;
        const hit = shots.flatMap((s) => s.hits.map((h) => h.token.id)).filter((id): id is string => !!id);
        canvas?.tokens?.setTargets([...new Set(hit)]);
    }
    ctx.targets = [...(game.user?.targets ?? [])].map((t) => t.actor).filter((a): a is Actor.Implementation => !!a);

    // 3. Cost
    const override = resolve(automation?.cost, ctx);
    let costs: Cost[] =
        override !== undefined ? (override === null ? [] : Array.isArray(override) ? override : [override]) : opts.defaultCost ? [opts.defaultCost] : [];
    for (const p of passives) if (p.automation.adjustCost) costs = p.automation.adjustCost(costs, choices);
    const paid = await payCosts(actor, costs, opts.title);
    if (paid === false) return;

    // Resource-bound choices ("Spotting stacks to expend") are spent now that the use is going ahead.
    for (const spec of choiceSpecs) {
        if (!spec.resource) continue;
        const amount = spec.type === "number" ? Number(choices[spec.key]) || 0 : choices[spec.key] ? (spec.amount ?? 1) : 0;
        const delta = amount ? await adjustResource(actor, spec.resource, -amount) : null;
        if (delta) paid.passiveDeltas.push(delta);
    }

    const source: EffectSource = {
        className,
        abilityName: opts.title,
        img: opts.img,
        duration: opts.duration ?? "Instant",
        itemUuid: item?.uuid ?? undefined,
        casterUuid: actor.uuid ?? undefined,
        effectiveness: ctx.effectiveness,
    };

    // Everything this use changes on the caster, so the card's undo button can put it back.
    const undo: UndoRecord = {
        actorUuid: actor.uuid ?? "",
        resourceDeltas: { ...paid.deltas },
        passiveDeltas: [...paid.passiveDeltas],
        createdEffects: [],
        removedEffects: [],
    };

    // Concentrating: a marker on the caster, and everything this cast creates is linked to it (see concentration.ts).
    // When the cast puts exactly one effect on the caster, that effect is the marker: concentrating on Analytical
    // Shooter is concentrating on its buff, so one effect shows instead of two, and ending either ends both.
    const selfSpecs = (resolve(automation?.self, ctx) ?? []).map((spec) => (spec.resolve ? spec.resolve(actor, spec, ctx) : spec)).filter((s): s is EffectSpec => !!s);
    let markerFlags: Record<string, unknown> | null = null;
    if (ongoing) {
        source.concentrationKey = foundry.utils.getProperty(ongoing, `flags.${SYSTEM_ID}.concentration.key`) as string;
    } else if (tags.includes("concentration") && choices.concentrate) {
        const key = foundry.utils.randomID();
        source.concentrationKey = key;
        const markerData = concentrationMarkerData(actor, opts.title, opts.img, key);
        if (selfSpecs.length === 1 && !opts.selfEffectData?.length) {
            markerFlags = markerData.flags as Record<string, unknown>;
        } else {
            const marker = await applyEffectToActor(actor, markerData, { announce: false });
            if (marker) undo.createdEffects!.push(marker.effect.uuid ?? "");
        }
    }

    // Items used up by this use (a potion), back on undo.
    for (const q of opts.quantityDeltas ?? []) {
        const usedItem = (await fromUuid(q.itemUuid)) as Item.Implementation | null;
        const quantity = (usedItem?.system as { quantity?: number } | undefined)?.quantity ?? 0;
        if (!usedItem) continue;
        await usedItem.update({ "system.quantity": Math.max(0, quantity + q.delta) } as never);
        (undo.quantityDeltas ??= []).push(q);
    }

    // 4. Self effects go on immediately; the caster always owns themselves.
    const selfEffects: string[] = [];
    for (const data of opts.selfEffectData ?? []) {
        const applied = await applyEffectToActor(actor, data, { announce: false });
        if (applied) {
            undo.createdEffects!.push(applied.effect.uuid ?? "");
            undo.removedEffects!.push(...applied.replaced);
            selfEffects.push(String(data.name));
        }
    }
    for (const [index, resolved] of selfSpecs.entries()) {
        const data = buildEffectData(resolved, { ...source, cast: { context: contextData(ctx), side: "self", index, automationKey: opts.automationKey } });
        if (markerFlags) foundry.utils.mergeObject(data, { flags: markerFlags });
        const applied = await applyEffectToActor(actor, data, { announce: false });
        if (applied) {
            undo.createdEffects!.push(applied.effect.uuid ?? "");
            undo.removedEffects!.push(...applied.replaced);
        }
        selfEffects.push(String(resolved.name ?? opts.title));
    }

    // Custom work an ability does once it's paid for (Power Spike's empowering), with notes for the card.
    const ranNotes = automation?.run ? await automation.run(ctx) : [];

    // 5. Roll
    const targetSpecs = resolve(automation?.target, ctx) ?? [];
    const rollInfo: PassiveRollInfo = {
        targets: ctx.targets,
        tags,
        abilityName: opts.title,
        className,
        choices,
        inflictsCC: targetSpecs.some((s) => s.statuses?.some((id) => CROWD_CONTROL.includes(id))),
    };
    let result: AttackResult | null = null;
    let tiers: TierResult[] = [];
    const attack = resolve(automation?.attack, ctx);
    const heal = resolve(automation?.heal, ctx);
    // Each shot of a volley is its own attack roll (the first is `result`, the rest are rolled here).
    const shotResults: AttackResult[] = [];
    if (attack) {
        ({ result, tiers } = await rollAttack(actor, attack, ctx, rollInfo, tags.includes("combo"), area ? area.shape : false));
        if (result.rollType !== "healing") {
            const { fireTriggers } = await import("../triggers/index.ts");
            await fireTriggers(actor, "attack", { options: new Set(result.rollOptions), sourceName: opts.title });
        }
        if (shots) {
            shotResults.push(result);
            for (let i = 1; i < shots.length; i++) {
                const extra = (await rollAttack(actor, attack, ctx, rollInfo, tags.includes("combo"), false)).result;
                shotResults.push(extra);
                undo.removedEffects!.push(...extra.consumedEffects);
                undo.passiveDeltas!.push(...extra.passiveDeltas);
                (undo.quantityDeltas ??= []).push(...extra.quantityDeltas);
                const { fireTriggers } = await import("../triggers/index.ts");
                await fireTriggers(actor, "attack", { options: new Set(extra.rollOptions), sourceName: opts.title });
            }
        }
    } else if (heal) {
        const builder = new AttackBuilder(actor, { rollType: "healing" });
        builder.addDamage(heal.formula, "healing");
        result = await builder.applyEffects().applyPassives(rollInfo).evaluate();
    }
    if (result) {
        undo.removedEffects!.push(...result.consumedEffects);
        undo.passiveDeltas!.push(...result.passiveDeltas);
        (undo.quantityDeltas ??= []).push(...result.quantityDeltas);
        ctx.result = {
            total: Object.values(result.totals).reduce((a, b) => a + (b ?? 0), 0),
            dice: result.parts.flatMap((p) =>
                p.roll.dice.flatMap((d) => d.results.filter((r) => r.active).map((r) => ({ faces: d.faces ?? 0, result: r.result }))),
            ),
            rolled: result.parts.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.type]: (acc[p.type] ?? 0) + p.base }), {}),
        };
    }

    // Healing the caster, lifesteal, shielding, and resource recovery happen right away (each with its own undo).
    const selfNotes: string[] = [];
    if (heal?.self && result) await applyHealingToActor(actor, result.totals.healing ?? 0, opts.title);
    if (attack?.healRolled && ctx.result) {
        await applyHealingToActor(actor, Math.round((ctx.result.total * attack.healRolled) / 100), `${opts.title} (healing for the damage rolled)`);
    }
    if (automation?.healFrom && result?.totals[automation.healFrom]) {
        await applyHealingToActor(actor, result.totals[automation.healFrom] ?? 0, opts.title);
    }
    for (const { resource, formula } of resolve(automation?.gain, ctx) ?? []) {
        const roll = await new Roll(withMonkDie(formula, actor), actor.getRollData()).evaluate();
        const delta = await adjustResource(actor, resource, roll.total ?? 0);
        if (delta) undo.passiveDeltas!.push(delta);
        selfNotes.push(`Gained ${delta?.delta ?? 0} ${resource} (${roll.formula} = ${roll.total}).`);
    }
    const shielding = resolve(automation?.shielding, ctx);
    if (shielding?.self) await applyShieldingToActor(actor, shielding.amount, opts.title);
    for (const { resource, formula } of resolve(automation?.restore, ctx) ?? []) {
        const roll = await new Roll(withMonkDie(formula, actor), actor.getRollData()).evaluate();
        const { value, max } = (actor.system as unknown as CreatureModel).derived.resources[resource];
        const gained = Math.min(max - value, roll.total ?? 0);
        await actor.update({ system: { resources: { [resource]: { value: value + gained } } } } as never);
        undo.resourceDeltas![resource] = (undo.resourceDeltas![resource] ?? 0) + gained;
        selfNotes.push(`Recovered ${gained} ${resource} (${roll.formula} = ${roll.total}).`);
    }
    // Summons are created by the GM; the card's undo dismisses them.
    // Zones: the placed area stays on the map as a Region with a "Barbs zone" behavior (see zones.ts), for as long
    // as a "Zone: <ability>" effect on the caster lasts.
    const zones = area?.zone ? [area.zone].flat() : [];
    if (zones.length && areaResult?.regionData && canvas?.scene) {
        const key = foundry.utils.randomID();
        const casterToken = (actor.getActiveTokens(true) as Token.Implementation[])[0];
        const regionData = foundry.utils.deepClone(areaResult.regionData);
        delete regionData._id;
        const actions = Object.keys((CONFIG.Token as unknown as { movement: { actions: Record<string, unknown> } }).movement.actions);
        // Every effect from one ability shares its key, and effects with a key in common replace each other. A zone's
        // effects (Smokescreen hides allies, caster included) and its "Zone:" effect each get their own key, or hiding
        // the caster would replace the effect the zone's lifetime hangs on, ending the zone.
        const behaviors: Record<string, unknown>[] = zones.flatMap((zone, index) => [
            ...(zone.events.length
                ? [
                      {
                          name: opts.title,
                          type: "zone",
                          system: {
                              events: zone.events,
                              zoneKey: key,
                              casterUuid: actor.uuid,
                              affects: zone.affects ?? area?.affects ?? "enemies",
                              casterDisposition: casterToken?.document.disposition ?? 0,
                              damageFormula: zone.damage?.formula ?? "",
                              damageType: zone.damage?.type ?? "physical",
                              effectData: zone.effect ? buildEffectData({ key: `zone-${index}`, ...zone.effect }, source) : null,
                              whileInside: !!zone.whileInside,
                              note: zone.note ?? "",
                              abilityName: opts.title,
                          },
                      },
                  ]
                : []),
            ...(zone.difficultTerrain
                ? [{ name: "Difficult terrain", type: "modifyMovementCost", system: { difficulties: Object.fromEntries(actions.map((a) => [a, 2])) } }]
                : []),
        ]);
        Object.assign(regionData, {
            name: `${opts.title} (${actor.name})`,
            visibility: CONST.REGION_VISIBILITY.ALWAYS,
            displayMeasurements: false,
            behaviors,
            flags: { [SYSTEM_ID]: { zoneKey: key } },
        });
        const { requestGM } = await import("../socket.ts");
        await requestGM("createRegion", { sceneId: canvas.scene.id, data: regionData });
        const duration = zones.find((z) => z.duration)?.duration;
        const lifetime = buildEffectData(
            {
                key: "zone",
                name: `Zone: ${opts.title}`,
                category: "",
                ...(duration ? { duration } : {}),
                triggers: zones.flatMap((z) => z.actions ?? []),
                description: "<p>The zone stays on the map while this lasts. Delete this to remove it.</p>",
            },
            source,
        );
        foundry.utils.setProperty(lifetime, `flags.${SYSTEM_ID}.zone`, { key });
        const applied = await applyEffectToActor(actor, lifetime, { announce: false });
        if (applied) undo.createdEffects!.push(applied.effect.uuid ?? "");
        selfNotes.push(`Placed ${opts.title} as a zone. It lasts as long as the "Zone: ${opts.title}" effect on ${actor.name}.`);
    }

    const summon = resolve(automation?.summon, ctx);
    if (summon) {
        const summonId = foundry.utils.randomID();
        const pacts = Number(foundry.utils.getProperty(passives.find((p) => p.automation.resources?.some((r) => r.key === "pacts"))?.handle.item.system ?? {}, "resources.pacts") ?? 0);
        const { requestGM } = await import("../socket.ts");
        await requestGM("summon", {
            casterUuid: actor.uuid,
            abilityKey: opts.automationKey ?? `${className}/${opts.title}`,
            spec: summon,
            duration: opts.duration ?? "1 minute",
            summonId,
            damageBonus: pacts ? 100 * pacts : 0,
            concentrationKey: source.concentrationKey,
        });
        undo.summonIds = [summonId];
        selfNotes.push(`Summoned ${summon.name}${(summon.count ?? 1) > 1 ? ` ×${summon.count}` : ""}. Undo dismisses ${(summon.count ?? 1) > 1 ? "them" : "it"}.`);
    }

    const drain = resolve(automation?.drain, ctx);
    let drainAmount = 0;
    if (drain) {
        const roll = await new Roll(withMonkDie(drain.formula, actor), actor.getRollData()).evaluate();
        drainAmount = roll.total ?? 0;
        result?.rolls.push(roll as unknown as Roll);
    }

    // Mirrors a twice-redirected beam hit are dispelled.
    if (areaResult?.dispelled?.length) {
        const { requestGM } = await import("../socket.ts");
        for (const id of areaResult.dispelled) await requestGM("dismiss", id);
    }

    // 6. Passives react to the use.
    const afterInfo = { ...rollInfo, actor, rollType: result?.rollType ?? "magic", weapon: null, damageTypes: Object.keys(result?.totals ?? {}), result, manaPaid: paid.mana } as const;
    for (const p of passives) {
        const deltas = await p.automation.afterUse?.({ ...afterInfo, inflictsCC: rollInfo.inflictsCC ?? false }, p.handle);
        if (deltas) undo.passiveDeltas!.push(...deltas);
    }
    const extraEffects: Record<string, unknown>[] = [
        ...(opts.targetEffectData ?? []),
        ...passives.flatMap((p) =>
            (p.automation.extraTargets?.({ ...afterInfo, inflictsCC: rollInfo.inflictsCC ?? false }, p.handle) ?? []).map((spec: EffectSpec) =>
                buildEffectData(spec, { ...source, abilityName: spec.name ?? p.handle.item.name }),
            ),
        ),
    ];

    // Per-target damage scaling: half damage past the first target of a line, or for a targeted attack, past the first
    // creature you targeted (Piercing Blow's "an enemy behind the target"). Foundry keeps targets in the order they
    // were targeted.
    const targetScales: Record<string, number> = {};
    if (attack?.targetScale && !areaResult) {
        const targeted = [...(game.user?.targets ?? [])];
        targeted.forEach((token, index) => {
            const uuid = token.document.uuid;
            if (uuid) targetScales[uuid] = attack.targetScale!(index, { count: targeted.length, wasTargeted: true, anyTargeted: true, spotted: !!token.actor?.statuses.has("spotted") });
        });
    }
    if (attack?.targetScale && areaResult) {
        const anyTargeted = areaResult.tokens.some((t) => preTargets.has(t.document.uuid));
        areaResult.tokens.forEach((token, index) => {
            const uuid = token.document.uuid;
            if (!uuid) return;
            targetScales[uuid] = attack.targetScale!(index, {
                count: areaResult!.tokens.length,
                wasTargeted: preTargets.has(uuid),
                anyTargeted,
                spotted: !!token.actor?.statuses.has("spotted"),
            });
        });
    }

    const notes = [
        ...rollNotes,
        ...selfNotes,
        ...ranNotes,
        ...(resolve(automation?.notes, ctx) ?? []),
        ...(result && automation?.summarize ? automation.summarize(result, ctx) : []),
        ...(areaResult ? [`Area: ${areaResult.tokens.map((t) => t.name).join(", ") || "no one"}.`] : []),
        ...(areaResult?.notes ?? []),
    ];
    const meta = [...(opts.meta ?? [])];
    if (paid.label) meta.push({ label: "Paid", value: paid.label });
    if (ctx.effectiveness !== 1 && (selfEffects.length || targetSpecs.some((s) => s.category === "buff"))) {
        meta.push({ label: "Buff effectiveness", value: `${Math.round(ctx.effectiveness * 100)}%` });
    }

    // 7. Card
    const cardContent: CardContent = {
        title: opts.title,
        subtitle: opts.subtitle,
        img: opts.img,
        meta,
        description: opts.description,
        result,
        notes,
        selfEffects,
        targetEffects: targetSpecs.map((spec, index) => ({
            index,
            label:
                (spec.name ?? opts.title) +
                (spec.within !== undefined ? ` (within ${spec.within} ft)` : "") +
                (spec.beyond !== undefined ? ` (beyond ${spec.beyond} ft)` : ""),
            // The condition's own icon (status() specs carry it, Slowed's), else the ability's.
            img: spec.img ?? opts.img,
        })),
        extraEffects: extraEffects.map((data, index) => ({ index, label: String(data.name), img: (data.img as string | undefined) ?? undefined })),
        tiers,
    };
    const cardFlags: Omit<CardFlags, "targets"> = {
        actorUuid: actor.uuid ?? "",
        sourceName: `${actor.name}'s ${opts.title}`,
        damage:
            result && result.rollType !== "healing"
                ? {
                      hits: tiers.length ? [] : result.hits.map((h) => h.totals),
                      bonus: tiers.length ? [] : result.hits.map((h) => h.distanceBonus),
                      conditional: tiers.length ? [] : result.hits.map((h) => h.conditional),
                      conditionalModifiers: result.conditional,
                      multipliers: result.multipliers,
                      rollOptions: result.rollOptions,
                      penetration: result.penetration,
                      trueDamage: !!attack?.trueDamage,
                      // Only attacks aimed at someone can be dodged: not areas (unless the area is really an aimed attack
                      // that passes through, like Ice Spear), drains, or "can't miss".
                      evadable: (!area || !!area.evadable) && !result.cannotMiss && !attack?.trueDamage,
                      cannotMissAgainst: attack?.cannotMissAgainst,
                      unblockableChance: result.unblockableChance,
                      lifesteal: result.lifesteal,
                      accuracy: result.accuracy,
                      evasionReduction: result.evasionReduction,
                      acReduction: result.acReduction,
                      tiers: tiers.map((t) => ({
                          within: t.within,
                          hits: t.result.hits.map((h) => h.totals),
                          bonus: t.result.hits.map((h) => h.distanceBonus),
                          conditional: t.result.hits.map((h) => h.conditional),
                      })),
                  }
                : undefined,
        casterTokenUuid: casterTokenUuid(actor),
        crReduction: result?.crReduction,
        attackOptions: rollOptions({
            rollType: result?.rollType ?? (tags.includes("spell") ? "magic" : "physical"),
            weapons: [],
            tags,
            abilityName: opts.title,
            className,
            area: area ? area.shape : false,
        }),
        // Self-heals were already applied; don't offer to apply them again.
        healing: result?.rollType === "healing" && !heal?.self ? (result.totals.healing ?? 0) : undefined,
        shielding: shielding && !shielding.self ? shielding.amount : undefined,
        drain: drain ? { resource: drain.resource, amount: drainAmount } : undefined,
        effectSource: targetSpecs.length ? source : undefined,
        automationKey: opts.automationKey ?? (className ? `${className}/${opts.title}` : undefined),
        context: contextData(ctx),
        statuses: result?.statuses ?? [],
        extraEffects,
        targetScales: Object.entries(targetScales),
        redirectSwap: attack?.redirectSwap,
        alterCourse: hasAlterCourse(actor),
    };

    // A volley posts a card per shot, each targeting its path in order (the enemy it hit, then its bounce's), with
    // Alter Course's +50% per redirect on whoever was hit after one. Apply stops where the shot misses.
    if (shots && shotResults.length && cardFlags.damage) {
        const alterCourse = hasAlterCourse(actor);
        for (const [i, shot] of shots.entries()) {
            const shotResult = shotResults[i];
            const path = shot.hits.map((h) => `${h.token.name}${h.redirects ? ` (redirect ${h.redirects}${alterCourse ? `, +${50 * h.redirects}%` : ""})` : ""}`);
            const scales = shot.hits
                .filter((h) => h.redirects && alterCourse)
                .map((h) => [h.token.document.uuid ?? "", 1 + 0.5 * h.redirects] as [string, number]);
            // What a redirected target takes before defenses, since the card's rows show the shot's own roll.
            const boosted = shot.hits
                .filter((h) => h.redirects && alterCourse)
                .map((h) => {
                    const factor = 1 + 0.5 * h.redirects;
                    const parts = Object.entries(shotResult.totals).map(([type, n]) => `${Math.round((n ?? 0) * factor)} ${type}`);
                    return `${h.token.name} (redirect ${h.redirects}): +${50 * h.redirects}% (Alter Course), ${parts.join(", ")}.`;
                });
            const unboosted = !alterCourse && shot.hits.some((h) => h.redirects) ? [redirectWithoutAlterCourse(actor)] : [];
            await postCard(
                actor,
                {
                    ...(i === 0 ? cardContent : { title: opts.title, img: opts.img, targetEffects: cardContent.targetEffects, extraEffects: cardContent.extraEffects }),
                    subtitle: `Shot ${i + 1} of ${shots.length}`,
                    result: shotResult,
                    notes: [...(i === 0 ? (cardContent.notes ?? []) : []), `Path: ${path.join(" → ") || "hit no one"}.`, ...boosted, ...unboosted],
                },
                {
                    ...cardFlags,
                    sourceName: `${cardFlags.sourceName} (shot ${i + 1})`,
                    damage: {
                        ...cardFlags.damage,
                        hits: shotResult.hits.map((h) => h.totals),
                        bonus: shotResult.hits.map((h) => h.distanceBonus),
                        conditional: shotResult.hits.map((h) => h.conditional),
                        conditionalModifiers: shotResult.conditional,
                        multipliers: shotResult.multipliers,
                        rollOptions: shotResult.rollOptions,
                        penetration: shotResult.penetration,
                    },
                    statuses: shotResult.statuses,
                    targetScales: scales,
                    fixedTargets: true,
                    chain: true,
                    alterCourse: false,
                },
                i === 0 ? undo : undefined,
                { targets: shot.hits.map((h) => h.token.document.uuid ?? "").filter(Boolean) },
            );
        }
        return;
    }

    // A reflected beam posts a card per redirect (each bounce through a creature is a hit of its own, recalculated for
    // that bounce: Helix Beam's element swap, Alter Course's +50%, the condition's chance). The first card is the
    // cast, with its cost and undo; the others are its redirects.
    const bounces = [...new Set(Object.values(areaResult?.segments ?? {}).flat())].sort((x, y) => x - y);
    if (result && cardFlags.damage && bounces.some((r) => r > 0)) {
        const alterCourse = hasAlterCourse(actor);
        for (const [i, r] of bounces.entries()) {
            const bounced = bounceResult(result, r, attack?.redirectSwap, alterCourse);
            const onSegment = Object.entries(areaResult!.segments!).filter(([, rs]) => rs.includes(r)).map(([uuid]) => uuid);
            const swapped = attack?.redirectSwap && r % 2 === 1;
            const what = [
                alterCourse ? `+${50 * r}% (Alter Course)` : "",
                swapped ? `${attack!.redirectSwap![1].capitalize()} and ${attack!.redirectSwap![0].capitalize()} swap` : "",
            ].filter(Boolean);
            await postCard(
                actor,
                i === 0
                    ? { ...cardContent, result: bounced, subtitle: r ? `Redirect ${r}` : "Direct" }
                    : {
                          title: opts.title,
                          subtitle: `Redirect ${r}${what.length ? `: ${what.join(", ")}` : ""}`,
                          img: opts.img,
                          result: bounced,
                          notes: [
                              `On this redirect: ${onSegment.map((u) => (fromUuidSync(u) as TokenDocument.Implementation | null)?.name ?? "?").join(", ") || "no one"}.`,
                              ...(alterCourse ? [] : [redirectWithoutAlterCourse(actor)]),
                          ],
                          targetEffects: cardContent.targetEffects,
                          extraEffects: cardContent.extraEffects,
                      },
                {
                    ...cardFlags,
                    sourceName: r ? `${cardFlags.sourceName} (redirect ${r})` : cardFlags.sourceName,
                    damage: {
                        ...cardFlags.damage,
                        hits: bounced.hits.map((h) => h.totals),
                        bonus: bounced.hits.map((h) => h.distanceBonus),
                        conditional: bounced.hits.map((h) => h.conditional),
                    },
                    redirects: r,
                    fixedTargets: true,
                    // Already applied to this card's numbers.
                    redirectSwap: undefined,
                    alterCourse: false,
                },
                i === 0 ? undo : undefined,
                { targets: onSegment },
            );
        }
        return;
    }
    await postCard(actor, cardContent, cardFlags, undo);
}

/**
 * An aura's start-of-turn damage (Fiery Temper): rolled with the bearer's bonuses and posted as a card that already
 * targets everyone in range, so whoever runs combat just clicks Apply.
 */
export async function postPulse(
    actor: Actor.Implementation,
    effect: ActiveEffect.Implementation,
    pulse: PulseData,
): Promise<void> {
    const token = (actor.getActiveTokens(true) as Token.Implementation[])[0];
    if (!token || !canvas?.tokens) return;
    const grid = canvas.grid as unknown as { measurePath(waypoints: object[]): { distance: number } };
    const targets = (canvas.tokens.placeables as Token.Implementation[]).filter(
        (t) => t !== token && !!t.actor && affected(t, token, pulse.affects) && grid.measurePath([token.center, t.center]).distance <= pulse.radius + 0.01,
    );
    const type = (pulse.damageType || "physical") as AttackSpec["damage"][number]["type"];
    const spec: AttackSpec = { rollType: type === "physical" ? "physical" : "magic", damage: [{ formula: pulse.formula, type }] };
    const ctx = makeContext(actor, null, {});
    // Health lost outright is just the formula: none of the bearer's damage bonuses apply.
    const builder = pulse.trueDamage
        ? new AttackBuilder(actor, { rollType: spec.rollType }).addDamage(pulse.formula, type as DamageKey)
        : prepareAttack(actor, spec, ctx, spec.damage, { skipSingleUse: true, area: "circle" });
    const result = await builder.evaluate({});
    if (!result.hits.some((h) => Object.values(h.totals).some((v) => (v ?? 0) > 0))) return;
    await postCard(
        actor,
        {
            title: effect.name,
            img: effect.img ?? "icons/svg/aura.svg",
            subtitle: PULSE_TIMES[pulse.when ?? "start"],
            result,
            notes: [`Everyone ${pulse.affects === "enemies" ? "hostile " : ""}within ${pulse.radius} ft: ${targets.map((t) => esc(t.name)).join(", ") || "no one"}.`],
        },
        {
            actorUuid: actor.uuid ?? "",
            sourceName: `${actor.name}'s ${effect.name}`,
            damage: {
                hits: result.hits.map((h) => h.totals),
                bonus: result.hits.map((h) => h.distanceBonus),
                conditional: result.hits.map((h) => h.conditional),
                conditionalModifiers: result.conditional,
                multipliers: result.multipliers,
                rollOptions: result.rollOptions,
                penetration: result.penetration,
                unblockableChance: result.unblockableChance,
                // An aura hits everyone around the bearer: not a targeted attack, so no Evasion.
                evadable: false,
                trueDamage: !!pulse.trueDamage,
                lifesteal: result.lifesteal,
                accuracy: result.accuracy,
                evasionReduction: result.evasionReduction,
                acReduction: result.acReduction,
            },
            crReduction: result.crReduction,
            casterTokenUuid: token.document.uuid ?? undefined,
            statuses: result.statuses,
        },
        { actorUuid: actor.uuid ?? "", removedEffects: result.consumedEffects, passiveDeltas: result.passiveDeltas, quantityDeltas: result.quantityDeltas },
        { targets: targets.map((t) => t.document.uuid ?? "").filter(Boolean) },
    );
}

/**
 * A zone's damage (Whirlpool's 10d6 water each turn): rolled like one of the caster's spells, with their Magic Damage
 * and multipliers, but without using up their "next attack" buffs.
 */
export async function rollZoneDamage(
    caster: Actor.Implementation,
    formula: string,
    type: AttackSpec["damage"][number]["type"],
): Promise<{ hits: AttackResult["hits"][number]["totals"][]; penetration: AttackResult["penetration"] }> {
    const spec: AttackSpec = { rollType: type === "physical" ? "physical" : "magic", damage: [{ formula, type }] };
    const ctx = makeContext(caster, null, {});
    const result = await prepareAttack(caster, spec, ctx, spec.damage, { skipSingleUse: true, area: true }).evaluate({});
    return { hits: result.hits.map((h) => h.totals), penetration: result.penetration };
}

/** Mirror Mage's Alter Course: attacks they redirect deal +50% damage per redirect. */
/**
 * Said on a redirected attack's card when the caster has no Alter Course passive, so a missing passive item shows up
 * instead of silently costing the +50%.
 */
function redirectWithoutAlterCourse(actor: Actor.Implementation): string {
    return `Redirected, but ${actor.name} has no Alter Course passive (Abilities tab), so there's no +50%.`;
}

export function hasAlterCourse(actor: Actor.Implementation | null): boolean {
    return !!actor?.items.some((i) => i.type === "passive" && i.name === "Alter Course");
}

/** Run an automation that isn't attached to an ability item: passive actions, summon attacks. */
export async function useAutomation(actor: Actor.Implementation, title: string, automation: AbilityAutomation, img = "icons/svg/aura.svg") {
    await runAutomation({ actor, automation, title, img });
}

const HAND_LABELS: Record<Hand, string> = { main: "", off: "Offhand", dual: "Dual wield" };

export async function useAbility(actor: Actor.Implementation, item: Item.Implementation, hand: Hand = "main"): Promise<void> {
    const ability = item.system as unknown as AbilityModel;
    const description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item });
    await runAutomation({
        actor,
        item,
        automation: getAutomation(ability.className, item.name, ability.automationKey),
        title: item.name,
        img: item.img ?? "",
        subtitle: [ability.className, ability.branch, `Tier ${ability.tier}`, HAND_LABELS[hand]].filter(Boolean).join(" · "),
        meta: [
            { label: "Action", value: ability.action },
            { label: "Cost", value: ability.cost.text },
            { label: "Range", value: ability.range },
            { label: "Duration", value: ability.duration },
        ],
        description,
        defaultCost: ability.hasAutomaticCost ? { resource: ability.cost.resource as CostResource, amount: ability.cost.value ?? 0 } : null,
        duration: ability.duration,
        className: ability.className,
        tags: ability.tags,
        automationKey: ability.automationKey || undefined,
        hand,
    });
}

/**
 * Use an item (drink a potion, throw a bomb): heal, restore a resource, apply its template effects to yourself or the
 * targets, and use one up. Runs through the same pipeline as an ability, so it gets a card, Apply buttons, and undo.
 */
export async function useItem(actor: Actor.Implementation, item: Item.Implementation): Promise<void> {
    const e = item.system as unknown as EquipmentModel;
    const use = e.use;
    if (!use?.enabled) return void ui.notifications?.warn(`${item.name} isn't usable. Tick Usable on its sheet first.`);
    if (use.consume && e.quantity <= 0) return void ui.notifications?.warn(`No ${item.name} left.`);
    const onSelf = use.target === "self";
    // Template effects on the item are what using it applies (the same mechanism as triggers' granted effects).
    const effects = ([...item.effects] as ActiveEffect.Implementation[])
        .filter((fx) => (fx.system as unknown as { template?: boolean }).template)
        .map((fx) => {
            const data = fx.toObject() as Record<string, unknown>;
            delete data._id;
            delete data.start;
            data.transfer = false;
            data.origin = item.uuid;
            foundry.utils.setProperty(data, "system.template", false);
            foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.sourceKey`, fx.uuid);
            foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.casterUuid`, actor.uuid);
            return data;
        });
    const automation: AbilityAutomation = {
        ...(use.heal ? { heal: { formula: use.heal, self: onSelf } } : {}),
        ...(use.restoreResource && use.restore ? { restore: [{ resource: use.restoreResource as CostResource, formula: use.restore }] } : {}),
        notes: use.note ? [esc(use.note)] : [],
    };
    const description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(e.description, { relativeTo: item });
    await runAutomation({
        actor,
        automation,
        title: item.name,
        img: item.img ?? "",
        subtitle: "Item",
        description,
        defaultCost: null,
        duration: "Instant",
        selfEffectData: onSelf ? effects : [],
        targetEffectData: onSelf ? [] : effects,
        quantityDeltas: use.consume ? [{ itemUuid: item.uuid ?? "", delta: -1 }] : [],
    });
}

/** Dual wielding autoattack: one attack with each hand's weapon, each its own card (own crit, own mods). */
export async function dualWieldAttack(actor: Actor.Implementation): Promise<void> {
    const main = mainWeapon(actor);
    const off = offhandWeapon(actor);
    if (!main || !off || main.id === off.id) {
        ui.notifications?.warn("Dual wielding needs a weapon in each hand.");
        return;
    }
    await weaponAttack(actor, main);
    await weaponAttack(actor, off);
}

function casterTokenUuid(actor: Actor.Implementation): string | undefined {
    const tokens = actor.getActiveTokens(true) as Token.Implementation[];
    return (tokens.find((t) => t.controlled) ?? tokens[0])?.document.uuid ?? undefined;
}

/** A basic attack with a weapon: its implicit damage, scaling, and any on-hit effects. */
export async function weaponAttack(actor: Actor.Implementation, item: Item.Implementation): Promise<void> {
    const weapon = item.system as unknown as EquipmentModel;
    if (!weapon.isWeapon) {
        ui.notifications?.error(`${item.name} isn't a weapon (give it a category and damage).`);
        return;
    }
    // Attacking with gear that isn't in hand would skip its mods (unequipped effects are inactive), so refuse
    // rather than roll something that looks right but isn't.
    if (!weapon.isHeldWeapon) {
        ui.notifications?.error(`${item.name} isn't equipped in a hand slot. Equip it before attacking with it.`);
        return;
    }
    const targets = [...(game.user?.targets ?? [])].map((t) => t.actor).filter((a): a is Actor.Implementation => !!a);
    const builder = new AttackBuilder(actor, { rollType: "physical", weapon: item });
    builder.addWeapon();
    // The hand it's in, so `hand:off` conditions see an offhand weapon's basic attacks (not just abilities').
    builder.setFacts({ targets, hand: weapon.slot === "offhand" ? "off" : "main" });
    builder.applyEffects().applyPassives({ targets, tags: [], abilityName: null, className: null, choices: {} });
    const result = await builder.evaluate();
    const { fireTriggers } = await import("../triggers/index.ts");
    await fireTriggers(actor, "attack", { options: new Set(result.rollOptions), sourceName: item.name });
    await postCard(
        actor,
        { title: item.name, subtitle: "Weapon attack", img: item.img ?? "", result },
        {
            actorUuid: actor.uuid ?? "",
            sourceName: `${actor.name}'s ${item.name}`,
            damage: {
                hits: result.hits.map((h) => h.totals),
                bonus: result.hits.map((h) => h.distanceBonus),
                conditional: result.hits.map((h) => h.conditional),
                conditionalModifiers: result.conditional,
                multipliers: result.multipliers,
                rollOptions: result.rollOptions,
                penetration: result.penetration,
                unblockableChance: result.unblockableChance,
                evadable: !result.cannotMiss,
                lifesteal: result.lifesteal,
                accuracy: result.accuracy,
                evasionReduction: result.evasionReduction,
                acReduction: result.acReduction,
            },
            crReduction: result.crReduction,
            casterTokenUuid: casterTokenUuid(actor),
            statuses: result.statuses,
        },
        // A weapon attack costs nothing, but it may have consumed a single-use buff (Focus) or Spotting.
        { actorUuid: actor.uuid ?? "", removedEffects: result.consumedEffects, passiveDeltas: result.passiveDeltas, quantityDeltas: result.quantityDeltas },
    );
}
