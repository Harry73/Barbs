/**
 * The chat card for abilities and weapon attacks, and the buttons on it.
 *
 * Cards carry everything the buttons need in flags, so applying damage or effects works from any client, any time
 * after the roll, without re-rolling or needing the caster's sheet open.
 */
import { DAMAGE_STYLES, ELEMENTS, STATUSES, SYSTEM_ID } from "../config.ts";
import { ABILITY_AUTOMATION, getAutomation } from "../abilities/catalog.ts";
import { resolve, restoreContext, type ContextData } from "../abilities/context.ts";
import { buildEffectData, type EffectSource } from "../abilities/effects.ts";
import { status as statusSpec } from "../abilities/helpers.ts";
import type { EffectSpec } from "../abilities/types.ts";
import type { UseContext } from "../abilities/context.ts";
import type { CreatureModel } from "../data/actor/creature.ts";
import {
    evaluateDistanceBonus,
    type AttackResult,
    type ConditionalDamage,
    type ConditionalModifier,
    type DistanceBonus,
    type OnHitStatus,
} from "../rolls/attack.ts";
import {
    chanceCameUp,
    chanceThreshold,
    multiplierFor,
    poolsFromRecord,
    SELF_POOL,
    withMultiplier,
    type DamageKey,
    type MultiplierKey,
    type MultiplierPools,
} from "../rules/damage-math.ts";
import { parsePredicate, testPredicate } from "../rules/predicate.ts";
import { actorData, actorOptions } from "../rules/roll-options.ts";
import { evaluateNumber } from "../rules/formula.ts";
import { incomingTotal, type AttackContext } from "../effects/incoming.ts";
import { requestOnActor, requestUndo, type Requests } from "../socket.ts";
import { hideUndoIfNotAllowed, UNDO_BUTTON, type UndoRecord } from "./undo.ts";
import { esc } from "./html.ts";
import { describeEvasion, type EvasionRoll } from "./evasion.ts";

export interface CardFlags {
    actorUuid: string;
    sourceName: string;
    damage?: {
        hits: Partial<Record<DamageKey, number>>[];
        penetration: Partial<Record<DamageKey, number>>;
        /** Skip all defenses (drains, health loss). */
        trueDamage?: boolean;
        /** 100 when blocks don't apply to this attack (decided when it was rolled), 0 otherwise. */
        unblockableChance?: number;
        /** A targeted attack that can miss: targets roll Evasion on Apply. False for areas, drains, "can't miss". */
        evadable?: boolean;
        /** Targets with this status can't dodge it (Shadow Missiles vs Cursed). */
        cannotMissAgainst?: string;
        /** Heal the attacker for this percent of the damage dealt to each target. */
        lifesteal?: number;
        /** Reduces targets' Evasion for the Evade button, percent. */
        accuracy?: number;
        /** For this attack only: the target's Evasion is this much lower when dodging (equipment's reduce evasion). */
        evasionReduction?: number;
        /** For this attack only: the target's AC is this much lower against its damage. */
        acReduction?: number;
        /** Per-hit damage that only applies to targets meeting a condition, parallel to `hits`. */
        conditional?: ConditionalDamage[][];
        /** Multipliers and penetration that only apply to targets meeting a condition. */
        conditionalModifiers?: ConditionalModifier[];
        /** The multipliers already in the hits, by key and pool: a conditional one adds to its pool's share. */
        multipliers?: MultiplierPools;
        /** The attack's roll facts, for checking conditions against each target. */
        rollOptions?: string[];
        /** Per-hit damage that depends on each target's distance (Distance Shooter), parallel to `hits`. */
        bonus?: DistanceBonus[][];
        /** Distance tiers: each target takes the first tier whose distance from the caster covers it. */
        tiers?: { within: number; hits: Partial<Record<DamageKey, number>>[]; bonus?: DistanceBonus[][]; conditional?: ConditionalDamage[][] }[];
    };
    /** The caster's token, for measuring distances to targets. */
    casterTokenUuid?: string;
    /** For this attack only: targets resist its conditions with this much less CR (equipment's reduce CR). */
    crReduction?: number;
    /** The ability's facts (ability:tag:spell, area) for cards without an attack roll, for defenders' conditions. */
    attackOptions?: string[];
    /** Shielding the targets gain. */
    shielding?: number;
    /** Stamina or mana drained from each target and given to the caster. */
    drain?: { resource: "stamina" | "mana"; amount: number };
    healing?: number;
    /** Ability whose catalog `target` effects the buttons apply. */
    effectSource?: EffectSource;
    /** Enough to rebuild the use context (choices, effectiveness) when an effect button is clicked. */
    context?: ContextData;
    /** On-hit statuses from the attacker's buffs, applied by Apply to targets that were hit. */
    statuses?: OnHitStatus[];
    /** Per-target damage multipliers by token UUID, e.g. half damage past the first target of a line. */
    /**
     * Per-target damage multipliers, as [token UUID, scale] pairs. Flags can't have UUIDs as keys: Foundry expands
     * dotted keys into nested objects, so `{"Scene.a.Token.b": 0.5}` would come back as `{Scene: {a: ...}}`.
     */
    targetScales?: [string, number][];
    /** This card is one redirect of a reflected beam: how many times it had bounced (conditions scale with it). */
    redirects?: number;
    /** Apply uses the card's own targets (the tokens on this redirect's segment), not whoever is targeted now. */
    fixedTargets?: boolean;
    /**
     * The targets are one shot's path, in order (Scatter Shards: the enemy it hit, then whoever its bounce hit). Apply
     * stops at the first one the shot doesn't hit: a dodged shard never bounces.
     */
    chain?: boolean;
    /** Damage types that swap with each redirect (Helix Beam). */
    redirectSwap?: [DamageKey, DamageKey];
    /** The caster has Alter Course: +50% damage per redirect. */
    alterCourse?: boolean;
    /** Catalog key of the automation, so effect buttons resolve the same entry. */
    automationKey?: string;
    /** Ready-made effects from the caster's passives (Reduce to Ashes), applied as-is. */
    extraEffects?: Record<string, unknown>[];
    /** Tokens targeted when the card was made; used if the clicking user has no targets. */
    targets: string[];
}

export interface CardContent {
    title: string;
    subtitle?: string;
    img: string;
    meta?: { label: string; value: string }[];
    description?: string;
    result?: AttackResult | null;
    notes?: string[];
    selfEffects?: string[];
    targetEffects?: { index: number; label: string; img?: string }[];
    extraEffects?: { index: number; label: string; img?: string }[];
    tiers?: { within: number; result: AttackResult }[];
}

const styleOf = (type: string) => DAMAGE_STYLES[type] ?? { label: type.capitalize(), icon: "fa-solid fa-circle", color: "#666" };

/**
 * A card's hits for the template: each hit's total up front, with its damage types as colored chips ("17 ⚔ + 4 🌬"),
 * and the dice and math per type when it's expanded. Types stay separate underneath, since defenses apply per type.
 */
async function renderHits(result: AttackResult | null) {
    if (!result) return [];
    return Promise.all(
        result.hits.map(async (hit, index) => ({
            label: result.hits.length > 1 ? `Hit ${index + 1}` : result.rollType === "healing" ? "Healing" : "Damage",
            total: hit.parts.reduce((sum, p) => sum + p.total, 0),
            // Core's chat log expands a .dice-roll on click.
            parts: await Promise.all(
                hit.parts.map(async (p) => ({
                    type: p.type,
                    ...styleOf(p.type),
                    total: p.total,
                    formula: p.formula,
                    math:
                        `${p.base}` +
                        (p.multiplier !== 1 ? ` × ${p.multiplier.toFixed(2)}` : "") +
                        (hit.crit?.isCrit ? ` × ${hit.crit.factor} (crit)` : "") +
                        (p.multiplier !== 1 || hit.crit?.isCrit ? ` = ${p.total}` : ""),
                    tooltip: await p.roll.getTooltip(),
                })),
            ),
            crit: hit.crit ? { ...hit.crit, total: hit.crit.roll.total, tooltip: await hit.crit.roll.getTooltip() } : null,
        })),
    );
}

/**
 * The roll's properties, as small icons with their details on hover: they matter, but they're worked out
 * automatically when damage is applied, so they shouldn't take up the card.
 */
function rollProperties(result: AttackResult | null): { icon: string; label: string; tone?: string }[] {
    if (!result || result.rollType === "healing") return [];
    const out: { icon: string; label: string; tone?: string }[] = [];
    const crits = result.hits.map((h) => h.crit).filter((c): c is NonNullable<typeof c> => !!c);
    if (crits.length) {
        const rolled = crits.map((c, i) => `${crits.length > 1 ? `hit ${i + 1}: ` : ""}${c.roll.total}${c.isCrit ? " (crit)" : ""}`).join(", ");
        out.push({ icon: "fa-solid fa-star", label: `Crit chance ${crits[0].chance}% (needs ${crits[0].threshold}+): rolled ${rolled}`, tone: crits.some((c) => c.isCrit) ? "good" : "muted" });
    }
    if (result.accuracy) out.push({ icon: "fa-solid fa-crosshairs", label: `Accuracy ${result.accuracy > 0 ? "+" : ""}${result.accuracy}%: targets dodge with that much less Evasion` });
    if (result.cannotMiss) out.push({ icon: "fa-solid fa-bullseye", label: "Can't miss: targets don't roll Evasion" });
    const pen = result.penetration;
    if ((pen.physical ?? 0) > 0) out.push({ icon: "fa-solid fa-shield-halved", label: `Armor penetration ${pen.physical}%` });
    const elemental = ELEMENTS.map((e) => [e, pen[e] ?? 0] as const).filter(([, v]) => v > 0);
    if (elemental.length) {
        const same = elemental.length === ELEMENTS.length && elemental.every(([, v]) => v === elemental[0][1]);
        out.push({
            icon: "fa-solid fa-wand-magic-sparkles",
            label: same ? `Magic penetration ${elemental[0][1]}%` : elemental.map(([e, v]) => `${styleOf(e).label} penetration ${v}%`).join("<br>"),
        });
    }
    if (result.unblockable) {
        const u = result.unblockable;
        out.push({
            icon: "fa-solid fa-shield-slash",
            label: u.roll === null ? "Unblockable" : `Unblockable chance ${u.chance}% (needs ${u.threshold}+): rolled ${u.roll}, ${u.unblockable ? "blocks don't apply" : "blocks apply"}`,
            // Outlined when the chance came up, dimmed when it didn't.
            tone: u.roll === null ? undefined : u.unblockable ? "success" : "muted",
        });
    }
    if (result.lethality) {
        const lethal = result.lethality.lethal.filter(Boolean).length;
        const rolled = (result.lethality.rolls ?? []).join(", ");
        out.push({
            icon: "fa-solid fa-skull",
            label: `Lethality ${result.lethality.chance}% (needs ${chanceThreshold(result.lethality.chance)}+)${rolled ? `: rolled ${rolled}` : ""}, ${lethal ? `LETHAL${result.lethality.lethal.length > 1 ? ` (${lethal} of ${result.lethality.lethal.length} hits)` : ""}. The target dies instantly unless immune (players are).` : "not lethal"}`,
            tone: lethal ? "bad" : "muted",
        });
    }
    if (result.lifesteal) out.push({ icon: "fa-solid fa-heart-pulse", label: `Lifesteal ${result.lifesteal}%: applying damage heals the attacker for that much of it` });
    const reduced = [
        result.acReduction ? `${result.acReduction} less AC` : "",
        result.evasionReduction ? `${result.evasionReduction}% less Evasion` : "",
        result.crReduction ? `${result.crReduction}% less CR against its conditions` : "",
    ].filter(Boolean);
    if (reduced.length) out.push({ icon: "fa-solid fa-arrow-down", label: `For this attack, the target has ${reduced.join(", ")}` });
    return out;
}

/** What the card inflicts, for its conditions section: the card's effects, passives' extras, and on-hit statuses. */
function conditionList(content: CardContent, flags: Omit<CardFlags, "targets">): { name: string; img: string; tooltip: string; missed?: boolean }[] {
    const statusImg = (id: string) => STATUSES.find((s) => s.id === id)?.img ?? "icons/svg/aura.svg";
    return [
        ...(content.targetEffects ?? []).map((e) => ({ name: e.label, img: e.img ?? content.img, tooltip: e.label })),
        ...(content.extraEffects ?? []).map((e) => ({ name: e.label, img: e.img ?? "icons/svg/aura.svg", tooltip: e.label })),
        ...(flags.statuses ?? []).map((s) => ({ name: s.name, img: (s.effect as { img?: string } | undefined)?.img ?? statusImg(s.id), tooltip: `${s.name}, from ${s.source}` })),
        // Chance-based ones that didn't land, so it's clear they were rolled.
        ...(content.result?.statusRolls ?? [])
            .filter((r) => !r.landed)
            .map((r) => ({ name: r.name, img: "icons/svg/aura.svg", tooltip: `${r.chance}% chance (${r.source}, needs ${chanceThreshold(r.chance)}+): rolled ${r.roll}, didn't land`, missed: true })),
    ];
}

export async function postCard(
    actor: Actor.Implementation,
    content: CardContent,
    flags: Omit<CardFlags, "targets">,
    undo?: UndoRecord,
    { targets: explicitTargets }: { targets?: string[] } = {},
) {
    const html = await cardHtml(content, flags, undo);
    const targets =
        explicitTargets ?? [...(game.user?.targets ?? [])].map((t) => t.document.uuid).filter((u): u is string => !!u);
    // What the card was drawn from, so it can be drawn again after a change (Vastwood Sovereignty's rerolls). Rolls
    // are stored by their place in the message's rolls.
    const rolls = [...(content.result?.rolls ?? [])];
    const render = packRolls(content, rolls);
    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: actor as Actor.Stored }),
        content: html,
        rolls,
        flags: { [SYSTEM_ID]: { card: { ...flags, targets } satisfies CardFlags, render, ...(undo ? { undo } : {}) } },
    } as never);
}

/**
 * A card of damage that's already worked out (Shrapnel Shot's splash: what the target took), for the given tokens to
 * Apply. Each still applies their own defenses: AC, MR, damage reduction, blocks. Not dodgeable: it's an area.
 */
export async function postDamageCard(
    actor: Actor.Implementation,
    content: CardContent,
    hits: Partial<Record<DamageKey, number>>,
    targets: string[],
    sourceName: string,
): Promise<void> {
    // Its own targets, not whoever happens to be targeted when it's applied.
    const flags = { actorUuid: actor.uuid ?? "", sourceName, fixedTargets: true, damage: { hits: [hits], penetration: {}, evadable: false } };
    await postCard(actor, content, flags, undefined, { targets });
}

/** The card's HTML, from what it shows and its flags. */
export async function cardHtml(content: CardContent, flags: Omit<CardFlags, "targets">, undo?: UndoRecord): Promise<string> {
    const result = content.result ?? null;
    const scales = scalePairs(flags).map(([, scale]) => scale);

    // Preview distance-based bonus damage for the current targets; the real amount is measured again on Apply.
    const bonuses = result?.hits.flatMap((h) => h.distanceBonus) ?? [];
    const distancePreview = bonuses.length
        ? [...(game.user?.targets ?? [])].map((t) => {
              const d = distanceFromCaster(
                  { ...flags, targets: [] } as CardFlags,
                  { actor: t.actor as Actor.Implementation, tokenUuid: t.document.uuid ?? null },
              );
              const amount = d === null ? null : (result?.hits ?? []).reduce((sum, h) => sum + h.distanceBonus.reduce((a, b) => a + evaluateDistanceBonus(b, d), 0), 0);
              return { name: t.name, distance: d, amount };
          })
        : [];
    const tierSections = await Promise.all(
        (content.tiers ?? []).map(async (t) => ({ label: `Within ${t.within} ft`, hits: await renderHits(t.result) })),
    );
    const html = await foundry.applications.handlebars.renderTemplate(`systems/${SYSTEM_ID}/templates/chat/action-card.hbs`, {
        ...content,
        hits: tierSections.length ? [] : await renderHits(result),
        tierSections,
        distanceBonus: bonuses.length ? bonuses[0].formula.replace(/@distance/g, "distance") : null,
        distancePreview,
        total: result && result.hits.length > 1 ? Object.values(result.totals).reduce((a, b) => a + (b ?? 0), 0) : null,
        properties: rollProperties(result),
        conditions: conditionList(content, flags),
        notes: [...(content.notes ?? []), ...(result?.notes ?? [])],
        consumed: result?.consumed ?? [],
        // Always undoable, even with nothing to refund: striking the card out also removes its Apply buttons.
        canUndo: !!undo,
        undoButton: UNDO_BUTTON,
        hasDamage:
            !!flags.damage &&
            (flags.damage.hits.some((h) => Object.keys(h).length > 0) ||
                (flags.damage.bonus?.some((b) => b.length) ?? false) ||
                (flags.damage.tiers?.length ?? 0) > 0),
        trueDamage: !!flags.damage?.trueDamage,
        alterCourse: !!flags.alterCourse,
        shielding: flags.shielding,
        drain: flags.drain,
        scaledTargets: scales.some((s) => s !== 1),
        hasHealing: !!flags.healing,
        statuses: (flags.statuses ?? []).map((s, index) => ({ ...s, index })),
        combo: result?.combo ? { ...result.combo, total: result.combo.roll.total, tooltip: await result.combo.roll.getTooltip() } : null,
    });
    return html;
}

/**
 * A value made storable: Rolls become `{ __roll: <index in rolls> }` (added to `rolls` if they aren't there), Maps
 * become `{ __map: entries }`. unpackRolls reverses it.
 */
export function packRolls(value: unknown, rolls: Roll[]): unknown {
    if (value instanceof Roll) {
        let index = rolls.indexOf(value);
        if (index < 0) index = rolls.push(value) - 1;
        return { __roll: index };
    }
    if (value instanceof Map) return { __map: [...value].map(([k, v]) => [k, packRolls(v, rolls)]) };
    if (Array.isArray(value)) return value.map((v) => packRolls(v, rolls));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, packRolls(v, rolls)]));
    return value;
}

export function unpackRolls(value: unknown, rolls: Roll[]): unknown {
    if (Array.isArray(value)) return value.map((v) => unpackRolls(v, rolls));
    if (value && typeof value === "object") {
        const o = value as Record<string, unknown>;
        if (typeof o.__roll === "number") return rolls[o.__roll];
        if (Array.isArray(o.__map)) return new Map((o.__map as [unknown, unknown][]).map(([k, v]) => [k, unpackRolls(v, rolls)]));
        return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, unpackRolls(v, rolls)]));
    }
    return value;
}

/* -------------------------------------------- */
/*  Buttons                                     */
/* -------------------------------------------- */

export interface Target {
    actor: Actor.Implementation;
    tokenUuid: string | null;
}

/** The card's per-target scales, as [token UUID, scale] pairs. */
function scalePairs(flags: Pick<CardFlags, "targetScales">): [string, number][] {
    return flags.targetScales ?? [];
}

/** How much this target's damage is scaled (half past the first in a line, +50% for a redirected shard). */
function scaleFor(flags: Pick<CardFlags, "targetScales">, tokenUuid: string | null): number {
    return (tokenUuid && scalePairs(flags).find(([uuid]) => uuid === tokenUuid)?.[1]) || 1;
}


/** Grid distance in feet between the caster's token and a target's, or null if either isn't on the canvas. */
function distanceFromCaster(flags: CardFlags, target: Target): number | null {
    const caster = flags.casterTokenUuid ? (fromUuidSync(flags.casterTokenUuid) as TokenDocument.Implementation | null)?.object : null;
    const token = target.tokenUuid ? (fromUuidSync(target.tokenUuid) as TokenDocument.Implementation | null)?.object : null;
    if (!caster || !token || !canvas?.grid) return null;
    const grid = canvas.grid as unknown as { measurePath(waypoints: object[]): { distance: number } };
    return grid.measurePath([caster.center, token.center]).distance;
}

/**
 * One redirect of a reflected beam as its own attack result: on odd redirects Helix Beam's two elements swap, and
 * with Alter Course each redirect adds 50% (a multiplier on everything the beam deals, shown in the damage rows).
 */
export function bounceResult(result: AttackResult, redirects: number, swap: [DamageKey, DamageKey] | undefined, alterCourse: boolean): AttackResult {
    const factor = alterCourse ? 1 + 0.5 * redirects : 1;
    const swapped = (type: DamageKey): DamageKey => (swap && redirects % 2 === 1 ? (type === swap[0] ? swap[1] : type === swap[1] ? swap[0] : type) : type);
    const scale = (n: number) => Math.round(n * factor);
    const hits = result.hits.map((hit) => {
        const parts = hit.parts.map((p) => ({ ...p, type: swapped(p.type), multiplier: p.multiplier * factor, total: scale(p.total) }));
        const totals: Partial<Record<DamageKey, number>> = {};
        for (const p of parts) totals[p.type] = (totals[p.type] ?? 0) + p.total;
        return {
            ...hit,
            parts,
            totals,
            distanceBonus: hit.distanceBonus.map((b) => ({ ...b, type: swapped(b.type), factor: b.factor * factor })),
            conditional: hit.conditional.map((c) => ({ ...c, type: swapped(c.type), amount: scale(c.amount), ...(c.factor !== undefined ? { factor: c.factor * factor } : {}) })),
        };
    });
    const totals: Partial<Record<DamageKey, number>> = {};
    for (const hit of hits) for (const [type, amount] of Object.entries(hit.totals) as [DamageKey, number][]) totals[type] = (totals[type] ?? 0) + amount;
    return { ...result, hits, parts: hits.flatMap((h) => h.parts), totals };
}

/** Helix Beam's element swap: on odd redirects, swap the two damage types. */
function applySwap(hits: Partial<Record<DamageKey, number>>[], flags: CardFlags, redirects: number) {
    const swap = flags.redirectSwap;
    if (!swap || redirects % 2 === 0) return hits;
    const [a, b] = swap;
    return hits.map((hit) => {
        const out: Partial<Record<DamageKey, number>> = { ...hit };
        out[a] = hit[b];
        out[b] = hit[a];
        for (const k of [a, b]) if (!out[k]) delete out[k];
        return out;
    });
}

/** Which distance tier a target falls in, or -1 if it's beyond all of them. */
function tierFor(flags: CardFlags, target: Target): number {
    const tiers = flags.damage?.tiers ?? [];
    const distance = distanceFromCaster(flags, target);
    if (distance === null) return -1;
    return tiers.findIndex((t) => distance <= t.within + 0.01);
}

/** The clicking user's targets, else the tokens targeted when the card was posted, else their selected tokens. */
function resolveTargets(flags: CardFlags): Target[] {
    let tokens: TokenDocument.Implementation[] = flags.fixedTargets ? [] : [...(game.user?.targets ?? [])].map((t) => t.document);
    if (!tokens.length) {
        tokens = flags.targets
            .map((uuid) => fromUuidSync(uuid) as TokenDocument.Implementation | null)
            .filter((t): t is TokenDocument.Implementation => !!t);
    }
    // A card pinned to its own targets (a redirect's stretch, a shot's path) applies to exactly those, even none.
    if (!tokens.length && !flags.fixedTargets) tokens = (canvas?.tokens?.controlled ?? []).map((t) => t.document);
    const targets = tokens
        .filter((t) => !!t.actor)
        .map((t) => ({ actor: t.actor as Actor.Implementation, tokenUuid: t.uuid ?? null }));
    if (!targets.length) ui.notifications?.warn("Target or select the tokens to apply this to.");
    return targets;
}

/**
 * Roll a target's Evasion against the card's attack, once per hit. Only targeted attacks can be dodged (not areas,
 * drains, or "can't miss"); shift-click skips the roll for a GM ruling. A target dodging every hit gets a message
 * saying so. Rolled on the clicking user's client, so Apply can skip the conditions of an attack that missed.
 *
 * TODO: confirm the ruling that multi-hit attacks roll Evasion once per hit, not once for the whole attack.
 */
async function rollEvasion(flags: CardFlags, target: Target, hitCount: number, skip: boolean): Promise<{ dodged: boolean[]; evasion?: EvasionRoll }> {
    const damage = flags.damage;
    const none = { dodged: Array(hitCount).fill(false) as boolean[] };
    if (!damage?.evadable || skip || damage.trueDamage) return none;
    if (damage.cannotMissAgainst && target.actor.statuses.has(damage.cannotMissAgainst)) return none;
    // The defender's own conditional Evasion ("+40% against attackers more than 30 ft away") counts too.
    const attacker = (await fromUuid(flags.actorUuid)) as Actor.Implementation | null;
    const base =
        (target.actor.system as unknown as CreatureModel).derived.stats.evasion.value +
        incomingTotal(target.actor, "incomingEvasion", attacker, attackContext(flags)).total;
    const penalty = (damage.accuracy ?? 0) + (damage.evasionReduction ?? 0);
    const chance = Math.max(0, base - penalty);
    const dice: Roll[] = [];
    for (let i = 0; i < hitCount; i++) dice.push((await new Roll("1d100").evaluate()) as unknown as Roll);
    const rolls = dice.map((r) => r.total ?? 0);
    // Rolled high, like every percent chance: 30% Evasion dodges on 71+.
    const dodged = rolls.map((r) => chanceCameUp(r, chance));
    const evasion: EvasionRoll = { chance, threshold: chanceThreshold(chance), base, penalty, rolls, dodged };
    if (dodged.every(Boolean)) {
        // Dodged outright: no damage message, so say so here, with the dice.
        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: target.actor as Actor.Stored }),
            content:
                `<div class="barbs-chat-card dodged-card"><p><i class="fa-solid fa-person-running"></i> <strong>${esc(target.actor.name)} dodges</strong> ${esc(flags.sourceName)}.</p>` +
                `<p class="card-note">${esc(describeEvasion(evasion))}</p></div>`,
            rolls: dice,
        } as never);
    }
    return { dodged, evasion };
}


/** What a defender sees of this card's attack, for their "incoming" modifiers. */
export function attackContext(flags: CardFlags): AttackContext {
    return { attackerUuid: flags.actorUuid, options: flags.damage?.rollOptions ?? flags.attackOptions ?? [] };
}

/** The attack's facts plus one target's, from the attacker's point of view, for conditions checked on Apply. */
export function targetDomain(flags: CardFlags, target: Target): Set<string> {
    const out = [...(flags.damage?.rollOptions ?? []), ...actorOptions(target.actor, "target", flags.actorUuid)];
    const distance = distanceFromCaster(flags, target);
    if (distance !== null) out.push(`target:distance:${Math.round(distance)}`);
    return new Set(out);
}

/** Formula data for one target, from the attacker's side: their roll data, `@self`, `@target`, and `@distance`. */
function targetFormulaData(flags: CardFlags, target: Target): Record<string, unknown> {
    const attacker = fromUuidSync(flags.actorUuid) as Actor.Implementation | null;
    const distance = distanceFromCaster(flags, target);
    return {
        ...(attacker?.getRollData() ?? {}),
        self: actorData(attacker),
        target: actorData(target.actor, flags.actorUuid),
        ...(distance !== null ? { distance: Math.round(distance) } : {}),
    };
}

/** Does a "this target only" condition hold for this target? Blank conditions always do. */
function targetMeets(flags: CardFlags, target: Target, conditions: string | undefined): boolean {
    const predicate = parsePredicate(conditions);
    return !predicate.length || testPredicate(predicate, targetDomain(flags, target));
}

/** Apply the card's damage to one target. Returns false if the target dodged every hit. */
/**
 * Work out one target's damage from the card: distance tiers, target-dependent bonuses, the Evasion roll. The damage
 * requests go into `out` (applyAll sends them with the target's conditions as one hit), and the on-hit triggers come
 * back as `afterHit`, to run once the hit has landed. `landed` is false when the target dodged every hit.
 */
async function damageTarget(
    flags: CardFlags,
    target: Target,
    { redirected = false, skipEvasion = false }: { redirected?: boolean; skipEvasion?: boolean },
    out: Requests["damage"][],
): Promise<{ landed: boolean; afterHit: () => Promise<void> }> {
    const nothing = { landed: false, afterHit: async () => {} };
    const damage = flags.damage!;
    const perTarget = scaleFor(flags, target.tokenUuid);
    let hits = damage.hits;
    let bonus = damage.bonus;
    let conditional = damage.conditional;
    if (damage.tiers?.length) {
        const tier = tierFor(flags, target);
        if (tier < 0) {
            ui.notifications?.info(`${target.actor.name} is outside every distance tier; no damage.`);
            return nothing;
        }
        hits = damage.tiers[tier].hits;
        bonus = damage.tiers[tier].bonus;
        conditional = damage.tiers[tier].conditional;
    }
    // Bonuses that depend on the target ("+2d10 vs demons", "double damage to demons"), checked for this one, and
    // formula data for the ones that read the target or the distance ("2d10 per curse on the target", Distance Shooter).
    const domain = targetDomain(flags, target);
    const formulaData = targetFormulaData(flags, target);
    const meets = (conditions: string) => testPredicate(parsePredicate(conditions), domain);
    if (conditional?.some((c) => c.length)) {
        hits = hits.map((hit, i) => {
            const out = { ...hit };
            for (const c of conditional![i] ?? []) {
                if (!meets(c.conditions)) continue;
                const amount = c.formula ? Math.max(0, Math.round(evaluateNumber(c.formula, formulaData) * (c.factor ?? 1))) : c.amount;
                out[c.type] = (out[c.type] ?? 0) + amount;
            }
            return out;
        });
    }
    const conditionalMods = (damage.conditionalModifiers ?? [])
        .filter((m) => meets(m.conditions))
        .map((m) => (m.formula ? { ...m, percent: evaluateNumber(m.formula, formulaData) } : m))
        .filter((m) => m.percent);
    // "Double damage to demons" adds to the pool it belongs to (the roller's own, say), so next to a +20% from the same
    // character it's +120%, not +20% then +100% on top. Each hit already has its pool's current share multiplied in,
    // so scale by how much that factor changes.
    let pools = poolsFromRecord(damage.multipliers);
    for (const m of conditionalMods.filter((x) => x.kind === "multiplier")) {
        const next = withMultiplier(pools, m.key as MultiplierKey, m.pool ?? SELF_POOL, m.percent);
        hits = hits.map((hit) =>
            Object.fromEntries(
                Object.entries(hit).map(([type, amount]) => {
                    const before = multiplierFor(type as DamageKey, pools);
                    return [type, before ? Math.round(((amount ?? 0) * multiplierFor(type as DamageKey, next)) / before) : amount];
                }),
            ),
        );
        pools = next;
    }
    let penetration = damage.penetration;
    for (const m of conditionalMods.filter((x) => x.kind === "penetration")) {
        penetration = { ...penetration };
        const types: DamageKey[] = m.key === "all" ? ["physical", ...ELEMENTS] : m.key === "allMagic" ? [...ELEMENTS] : [m.key as DamageKey];
        for (const t of types) penetration[t] = (penetration[t] ?? 0) + m.percent;
    }
    // Distance-based damage is measured for this target and added to each hit before defenses.
    if (bonus?.some((b) => b.length)) {
        const distance = distanceFromCaster(flags, target);
        const needsDistance = bonus.some((list) => list.some((b) => b.formula.includes("@distance")));
        if (needsDistance && distance === null) ui.notifications?.warn(`Can't measure the distance to ${target.actor.name}; no distance bonus.`);
        hits = hits.map((hit, i) => {
            const out = { ...hit };
            for (const b of bonus![i] ?? []) {
                if (b.formula.includes("@distance") && distance === null) continue;
                out[b.type] = (out[b.type] ?? 0) + evaluateDistanceBonus(b, distance ?? 0, formulaData);
            }
            return out;
        });
    }
    // The defender reacts to being attacked (Lightning Coil Cuirass, Accursed Armor) whether or not it lands.
    const { fireTriggers } = await import("../triggers/index.ts");
    const attacker = (await fromUuid(flags.actorUuid)) as Actor.Implementation | null;
    await fireTriggers(target.actor, "attacked", { other: attacker, attack: attackContext(flags), sourceName: flags.sourceName });
    const evasion = await rollEvasion(flags, target, hits.length, skipEvasion);
    if (evasion.dodged.every(Boolean)) return nothing;
    hits = hits.map((hit, i) => (evasion.dodged[i] ? {} : hit));
    // Lethality that only applies to some targets (Banishing Bolt against demons), rolled per landed hit.
    const notes: string[] = [];
    for (const m of conditionalMods.filter((x) => x.kind === "lethality")) {
        const rolls: number[] = [];
        for (let i = 0; i < hits.length; i++) if (!evasion.dodged[i]) rolls.push((await new Roll("1d100").evaluate()).total ?? 101);
        const lethal = rolls.some((r) => chanceCameUp(r, m.percent));
        notes.push(`${esc(m.source)}: ${m.percent}% Lethality (needs ${chanceThreshold(m.percent)}+), rolled ${rolls.join(", ")}${lethal ? ": <strong>LETHAL</strong> (dies unless immune; players are)" : ""}.`);
    }
    // "Apply as redirected" (↪) is one bounce, with Alter Course's +50%. A reflected beam's own redirects are cards of
    // their own, with their numbers already worked out.
    {
        const redirects = redirected ? 1 : 0;
        const alter = flags.alterCourse ? 1 + 0.5 * redirects : 1;
        out.push({
            hits: applySwap(hits, flags, redirects),
            penetration,
            sourceName: redirects ? `${flags.sourceName} (redirect ${redirects}${flags.alterCourse ? `, +${50 * redirects}%` : ""})` : flags.sourceName,
            scale: perTarget * alter,
            trueDamage: damage.trueDamage,
            attack: true,
            unblockableChance: damage.unblockableChance,
            acReduction: damage.acReduction,
            lifesteal: damage.lifesteal ? { percent: damage.lifesteal, attackerUuid: flags.actorUuid } : undefined,
            notes: notes.length ? notes : undefined,
            evasion: evasion.evasion,
            attackContext: attackContext(flags),
        });
    }
    // Each landed hit: the attacker's on-hit reactions (Battle Fervor), then the defender's "when hit" ones, once the
    // damage is in.
    const landed = hits.filter((hit, i) => !evasion.dodged[i] && Object.values(hit).some((v) => (v ?? 0) > 0));
    const afterHit = async () => {
        for (const hit of landed) {
            const dealt = Object.values(hit).reduce((a, b) => a + (b ?? 0), 0);
            await fireTriggers(attacker, "hit", { other: target.actor, options: domain, data: { hit: { damage: dealt } }, sourceName: flags.sourceName });
            await fireTriggers(target.actor, "hitBy", { other: attacker, attack: attackContext(flags), data: { hit: { damage: dealt } }, sourceName: flags.sourceName });
        }
    };
    return { landed: true, afterHit };
}

/** The card's per-target effects (its "Apply <condition>" buttons), resolved against the cast's context. */
async function targetEffectSpecs(flags: CardFlags): Promise<{ specs: EffectSpec[]; ctx: UseContext } | null> {
    const source = flags.effectSource;
    const ctx = flags.context ? await restoreContext(flags.context) : null;
    const automation = flags.automationKey
        ? ABILITY_AUTOMATION[flags.automationKey]
        : source && getAutomation(source.className, source.abilityName);
    if (!source || !ctx || !automation) return null;
    return { specs: resolve(automation.target, ctx) ?? [], ctx };
}

/** Is the target on the caster's side ("allies", by token disposition) or the other ("enemies")? */
function onSide(flags: CardFlags, target: Target, side: "allies" | "enemies"): boolean {
    const caster = fromUuidSync(flags.actorUuid) as Actor.Implementation | null;
    const casterDisposition = (caster?.getActiveTokens?.(true)?.[0] as Token.Implementation | undefined)?.document.disposition ?? caster?.prototypeToken?.disposition;
    const token = target.tokenUuid ? (fromUuidSync(target.tokenUuid) as TokenDocument.Implementation | null) : null;
    const same = token?.disposition === casterDisposition || target.actor.uuid === caster?.uuid;
    return side === "allies" ? same : !same;
}

/** Apply one of the card's effects to a target, rolling Condition Resist for conditions unless skipped. */
type EffectRequest = Requests["effect"];

/** One of the card's effects for a target, as a request (null when it doesn't apply to them: range, side, a chance). */
function targetEffectRequest(
    flags: CardFlags,
    target: Target,
    spec: EffectSpec,
    ctx: UseContext,
    skipResist: boolean,
    redirected = false,
    index = 0,
): EffectRequest | null {
    const source = flags.effectSource!;
    const { actor } = target;
    // Distance-limited effects only land on targets in range of them (Glacial Crash: Frozen within 5 ft).
    if (spec.affects && !onSide(flags, target, spec.affects)) return null;
    if (spec.within !== undefined || spec.beyond !== undefined) {
        const distance = distanceFromCaster(flags, target);
        if (distance === null) {
            ui.notifications?.warn(`Can't measure the distance to ${actor.name}; skipping ${spec.name ?? "the effect"}.`);
            return null;
        }
        if (spec.within !== undefined && distance > spec.within + 0.01) return null;
        if (spec.beyond !== undefined && distance <= spec.beyond + 0.01) return null;
    }
    const redirects = redirected ? 1 : (flags.redirects ?? 0);
    const resolved = spec.resolve ? spec.resolve(actor, spec, ctx, { redirects }) : spec;
    if (!resolved) return null;
    const cast = flags.context ? { context: flags.context, side: "target" as const, index, automationKey: flags.automationKey } : undefined;
    const data = buildEffectData(resolved, { ...source, cast });
    // Shift-click skips the Condition Resist roll, for when the GM rules it can't be resisted.
    const resistible = !skipResist && (resolved.resistible ?? resolved.category === "condition");
    return { data, options: { resistible, sourceName: flags.sourceName, resistPenalty: flags.crReduction, attackContext: attackContext(flags) } };
}

/** Apply an on-hit status from the attacker's buffs or gear (Accursed Blade's Curse, Serrated Arrow's Bleed). */
function onHitStatusRequest(flags: CardFlags, target: Target, onHit: OnHitStatus, skipResist: boolean): EffectRequest | null {
    if (!targetMeets(flags, target, onHit.conditions)) return null;
    const spec = (onHit.effect as EffectSpec | undefined) ?? statusSpec(onHit.id);
    const data = buildEffectData(spec, {
        className: "",
        abilityName: onHit.source,
        img: spec.img ?? "",
        duration: "Endless",
        casterUuid: flags.actorUuid,
    });
    return {
        data,
        options: {
            resistible: !skipResist,
            sourceName: `${flags.sourceName} (${onHit.source})`,
            resistPenalty: flags.crReduction,
            attackContext: attackContext(flags),
        },
    };
}

/**
 * The card's Apply button: for each target, the damage (rolling Evasion), then, only if at least one hit landed, the
 * card's effects, extra effects, and on-hit statuses (each condition rolling Condition Resist). Cards with no damage
 * apply their effects to everyone. Shift-click skips the Evasion and Condition Resist rolls.
 */
async function applyAll(flags: CardFlags, targets: Target[], { redirected = false, skipRolls = false }: { redirected?: boolean; skipRolls?: boolean }): Promise<void> {
    const effects = await targetEffectSpecs(flags);
    for (const target of targets) {
        const damages: Requests["damage"][] = [];
        let landed = true;
        let afterHit = async () => {};
        if (flags.damage) ({ landed, afterHit } = await damageTarget(flags, target, { redirected, skipEvasion: skipRolls }, damages));
        if (!landed && flags.chain) break;
        // TODO: double-check with the rulebook author whether conditions still apply when the attack is evaded. Here a
        // target that dodges every hit gets none of the card's conditions; if they do apply, Condition Resist would be
        // the only defense against them, which is the argument for it.
        if (!landed) continue;
        const requests: EffectRequest[] = [];
        if (effects) for (const [index, spec] of effects.specs.entries()) {
            const r = targetEffectRequest(flags, target, spec, effects.ctx, skipRolls, redirected, index);
            if (r) requests.push(r);
        }
        for (const data of flags.extraEffects ?? []) {
            // Effects from passives (a bomb's condition), built when the card was made.
            const resistible = !skipRolls && foundry.utils.getProperty(data, "system.category") === "condition";
            requests.push({ data, options: { resistible, sourceName: flags.sourceName, attackContext: attackContext(flags) } });
        }
        for (const onHit of flags.statuses ?? []) {
            const r = onHitStatusRequest(flags, target, onHit, skipRolls);
            if (r) requests.push(r);
        }
        // The damage and the conditions as one hit: one message for this target, one undo. An ability that reacts to
        // what landed (Shrapnel Shot) rides along, since only the client applying it knows what the target took.
        const key = flags.automationKey;
        const followUp =
            key && ABILITY_AUTOMATION[key]?.afterDamage
                ? { automationKey: key, casterUuid: flags.actorUuid, tokenUuid: target.tokenUuid, sourceName: flags.sourceName }
                : undefined;
        if (damages.length || requests.length) await requestOnActor(target.actor, "hit", { damages, effects: requests, sourceName: flags.sourceName, followUp });
        await afterHit();
    }
}

async function onCardButton(message: ChatMessage.Implementation, button: HTMLElement, event: MouseEvent) {
    if (button.dataset.cardAction === "undo") return requestUndo(message);
    const flags = message.getFlag(SYSTEM_ID as never, "card" as never) as unknown as CardFlags | undefined;
    if (!flags) return;
    const targets = resolveTargets(flags);
    const { sourceName } = flags;

    switch (button.dataset.cardAction) {
        case "redirectToAttacker": {
            // Glass Armor / Reflective Barrier: the attack goes back at whoever made it.
            if (!flags.damage) return;
            const attacker = (await fromUuid(flags.actorUuid)) as Actor.Implementation | null;
            if (!attacker) return;
            const redirector = (game.user?.character as Actor.Implementation | null) ?? null;
            const { hasAlterCourse } = await import("../abilities/use.ts");
            const bonus = hasAlterCourse(redirector) ? 1.5 : 1;
            await requestOnActor(attacker, "damage", {
                hits: applySwap(flags.damage.hits, flags, 1),
                penetration: flags.damage.penetration,
                sourceName: `${sourceName} (redirected back${bonus > 1 ? ", Alter Course +50%" : ""})`,
                scale: bonus,
                trueDamage: flags.damage.trueDamage,
                attack: true,
            });
            return;
        }
        case "redirected":
        case "applyAll":
            await applyAll(flags, targets, { redirected: button.dataset.cardAction === "redirected", skipRolls: event.shiftKey });
            break;
        case "healing":
            for (const { actor } of targets) {
                await requestOnActor(actor, "healing", { amount: flags.healing ?? 0, sourceName });
            }
            break;
        case "shielding":
            for (const { actor } of targets) {
                await requestOnActor(actor, "shielding", { amount: flags.shielding ?? 0, sourceName });
            }
            break;
        case "drain": {
            if (!flags.drain) return;
            const caster = (await fromUuid(flags.actorUuid)) as Actor.Implementation | null;
            for (const { actor } of targets) {
                await requestOnActor(actor, "resource", { resource: flags.drain.resource, delta: -flags.drain.amount, sourceName });
                if (caster) await requestOnActor(caster, "resource", { resource: flags.drain.resource, delta: flags.drain.amount, sourceName });
            }
            break;
        }
    }
}

/** Only Mirror Mages (or the GM, if one is around) need the "redirect to attacker" button. */
function canRedirect(): boolean {
    const hasAlter = (a: Actor | null | undefined) => !!a?.items.some((i) => i.type === "passive" && i.name === "Alter Course");
    if (hasAlter(game.user?.character)) return true;
    return !!game.user?.isGM && !!game.actors?.some((a) => hasAlter(a));
}

export function registerChatListeners(): void {
    Hooks.on("renderChatMessageHTML", (message: ChatMessage.Implementation, html: HTMLElement) => {
        hideUndoIfNotAllowed(message, html);
        if (!canRedirect()) html.querySelector('[data-card-action="redirectToAttacker"]')?.remove();
        for (const button of html.querySelectorAll<HTMLElement>("[data-card-action]")) {
            button.addEventListener("click", (event) => {
                event.preventDefault();
                if (button.dataset.busy) return;
                button.dataset.busy = "true";
                void onCardButton(message, button, event).finally(() => delete button.dataset.busy);
            });
        }
    });
}
