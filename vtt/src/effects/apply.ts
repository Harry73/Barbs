/**
 * Things that happen *to* an actor: taking damage, being healed, gaining a buff or condition.
 *
 * These modify the target, which the clicking player often doesn't own, so callers go through `socket.ts` to run
 * them on a client that can (the target's owner or the GM).
 */
import { DAMAGE_STYLES, STATUSES, SYSTEM_ID } from "../config.ts";
import type { CreatureModel } from "../data/actor/creature.ts";
import { maxStacksOf, stackCount, type BarbsEffectModel } from "../data/effect.ts";
import { sameActor } from "../rules/roll-options.ts";
import { isEmptyUndo, mergeUndo, snapshotEffect, UNDO_ROW, type RemovedEffect, type UndoRecord } from "../chat/undo.ts";
import { applyHealthChange, reduceDamage, type DamageKey, type ReducedDamage } from "../rules/damage-math.ts";
import { incomingTotal, type AttackContext } from "./incoming.ts";
import { concentrationMarkers } from "../concentration.ts";
import { esc } from "../chat/html.ts";
import { chanceCameUp, chanceThreshold } from "../rules/damage-math.ts";
import { describeEvasion, describeResist, type EvasionRoll, type ResistRoll } from "../chat/evasion.ts";

/* -------------------------------------------- */
/*  Durations                                   */
/* -------------------------------------------- */

export type EffectDuration = { value: number; units: string; expiry: string | null };

/**
 * Turn a rulebook duration ("1 minute", "20 seconds", "6 hours") into ActiveEffect duration data.
 *
 * Short durations follow the Roll20 API's convention: a 10-second round, with the effect lasting through the
 * casting turn plus N-1 more rounds and ending at the end of the caster's turn. So "1 minute" lasts until the end
 * of the caster's turn 5 rounds later. Hour-scale durations use world time instead.
 *
 * Returns null for instant or indefinite durations ("Instant", "Endless", "Until broken").
 */
export function parseDuration(text: string | undefined): EffectDuration | null {
    const match = /^(\d+)\s*(second|round|minute|hour|day)s?$/i.exec((text ?? "").trim());
    if (!match) return null;
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const seconds = amount * ({ second: 1, round: 10, minute: 60, hour: 3600, day: 86400 } as Record<string, number>)[unit];
    if (seconds >= 3600) return { value: seconds / 3600, units: "hours", expiry: null };
    if (seconds <= 10) return { value: 1, units: "rounds", expiry: "turnStart" };
    return { value: seconds / 10 - 1, units: "rounds", expiry: "turnEnd" };
}

const TURN_DURATIONS = {
    "end of your next turn": { anchor: "caster", expiry: "turnEnd" },
    "start of your next turn": { anchor: "caster", expiry: "turnStart" },
    "end of target's next turn": { anchor: "target", expiry: "turnEnd" },
    "start of target's next turn": { anchor: "target", expiry: "turnStart" },
    "end of turn": { anchor: "current", expiry: "turnEnd" },
} as const;

export function isTurnDuration(text: string | undefined): text is keyof typeof TURN_DURATIONS {
    return !!text && text in TURN_DURATIONS;
}

/**
 * Resolve a turn-relative duration against the current combat, anchoring the effect to the right combatant so core's
 * expiry ("turnEnd"/"turnStart" of the effect's combatant) fires on that combatant's turn.
 *
 * With value 0 the effect expires on the anchor's next matching turn event, whether that's later this round or next
 * round. The exception is when it's currently the anchor's turn: "the end of your next turn" then means the turn
 * after this one, so the value is 1.
 */
function resolveTurnDuration(
    phrase: keyof typeof TURN_DURATIONS,
    caster: Actor.Implementation | null,
    target: Actor.Implementation,
): { duration: EffectDuration; start?: Record<string, unknown> } {
    const { anchor, expiry } = TURN_DURATIONS[phrase];
    const combat = game.combat?.started ? game.combat : null;
    if (!combat) return { duration: { value: 1, units: "rounds", expiry } };
    const anchorActor = anchor === "caster" ? caster : anchor === "target" ? target : null;
    const combatant =
        anchor === "current" ? combat.combatant : anchorActor ? combat.getCombatantsByActor(anchorActor as never)[0] : null;
    if (!combatant) return { duration: { value: 1, units: "rounds", expiry } };
    const isAnchorsTurn = combat.combatant?.id === combatant.id && anchor !== "current";
    const start = { ...ActiveEffect.implementation.getEffectStart(combat as never), combatant: combatant.id };
    return { duration: { value: isAnchorsTurn ? 1 : 0, units: "rounds", expiry }, start };
}

/* -------------------------------------------- */
/*  Effects                                     */
/* -------------------------------------------- */

export interface ApplyEffectOptions {
    /** Roll the target's Condition Resist first and skip the effect if it succeeds. */
    resistible?: boolean;
    /** Name of whoever applied it, for the chat message. */
    sourceName?: string;
    /** Post a chat message about it. Off for self-buffs, which the ability card already lists. */
    announce?: boolean;
    /** Less CR for this one roll (an attack's "reduce CR" affix). */
    resistPenalty?: number;
    /** Who's inflicting it and the attack's facts, for the target's "incoming" CR modifiers. */
    attackContext?: AttackContext;
}

export interface AppliedEffect {
    effect: ActiveEffect.Implementation;
    /** Existing effects it replaced, so an undo can bring them back. */
    replaced: RemovedEffect[];
}

/**
 * Give an actor an effect.
 *
 * Effects don't stack with themselves: an effect from the same ability (flags.barbs.sourceKey) or with any of the
 * same statuses replaces the existing one. Going over Buff Limit only warns, matching how the table plays it.
 */
export async function applyEffectToActor(
    target: Actor.Implementation,
    data: Record<string, unknown>,
    options: ApplyEffectOptions = {},
): Promise<AppliedEffect | null> {
    const outcome = await applyEffect(target, data, options);
    if (options.announce !== false) await announceEffect(target, outcome, options.sourceName);
    return outcome.effect ? { effect: outcome.effect, replaced: outcome.replaced } : null;
}

/** What applying an effect did, for whoever's writing the message (one effect's, or a whole hit's). */
export interface EffectOutcome {
    name: string;
    isBuff: boolean;
    result: "applied" | "resisted" | "immune" | "cleansed" | "nothing to cleanse";
    effect?: ActiveEffect.Implementation;
    /** Effects it replaced or cleansed, for undo. */
    replaced: RemovedEffect[];
    cleansedNames?: string[];
    resist?: ResistRoll;
    dice?: Roll;
    undo: UndoRecord;
}

/**
 * Give an actor an effect, without posting anything: rolls Condition Resist if asked (the roll and its dice come
 * back on the outcome), checks immunities, cleanses, and replaces matching effects. See applyEffectToActor.
 */
export async function applyEffect(
    target: Actor.Implementation,
    data: Record<string, unknown>,
    { resistible = false, resistPenalty = 0, attackContext }: ApplyEffectOptions = {},
): Promise<EffectOutcome> {
    const creature = target.system as unknown as CreatureModel;
    const name = String(data.name);
    const isBuff = (data.system as { category?: string } | undefined)?.category === "buff";
    const base = { name, isBuff, replaced: [] as RemovedEffect[], undo: { actorUuid: target.uuid ?? "" } as UndoRecord };

    // Condition immunities (Dragonblood) stop a condition outright, before any resist roll.
    const immuneTo = ((data.statuses as string[] | undefined) ?? []).filter((id) => creature.derived.conditionImmunity?.[id]);
    if (immuneTo.length && (data.system as { category?: string } | undefined)?.category === "condition") return { ...base, result: "immune" };

    let resist: ResistRoll | undefined;
    let dice: Roll | undefined;
    if (resistible) {
        // Gear can add CR against specific conditions (the Roll20 sheet's per-condition resistances).
        const specific = Math.max(0, ...((data.statuses as string[] | undefined) ?? []).map((id) => creature.derived.conditionResistBonus?.[id] ?? 0));
        const attacker = attackContext ? ((await fromUuid(attackContext.attackerUuid)) as Actor.Implementation | null) : null;
        const incomingCR = attackContext ? incomingTotal(target, "incomingCR", attacker, attackContext).total : 0;
        const chance = Math.max(0, creature.derived.stats.conditionResist.value + specific + incomingCR - resistPenalty);
        dice = (await new Roll("1d100").evaluate()) as unknown as Roll;
        // Rolled high, like every percent chance: 30% CR resists on 71+.
        resist = { chance, threshold: chanceThreshold(chance), penalty: resistPenalty, roll: dice.total ?? 0, resisted: chanceCameUp(dice.total ?? 0, chance) };
        if (resist.resisted) return { ...base, result: "resisted", resist, dice };
    }

    // Cleansing comes first, so "their Frozen ends and they are Slowed" works in one effect.
    const cleanse = (foundry.utils.getProperty(data, `flags.${SYSTEM_ID}.cleanse`) as string[] | undefined) ?? [];
    const cleansed = target.effects.filter((e) => [...e.statuses].some((s) => cleanse.includes(s)));
    const cleansedSnapshots = cleansed.map((e) => snapshotEffect(e as ActiveEffect.Implementation));
    if (cleansed.length) await target.deleteEmbeddedDocuments("ActiveEffect", cleansed.map((e) => e.id!));
    if (foundry.utils.getProperty(data, `flags.${SYSTEM_ID}.cleanseOnly`)) {
        return {
            ...base,
            result: cleansed.length ? "cleansed" : "nothing to cleanse",
            replaced: cleansedSnapshots,
            cleansedNames: cleansed.map((e) => e.name),
            undo: { ...base.undo, removedEffects: cleansedSnapshots },
        };
    }

    // Turn-relative durations are resolved now, against the live combat.
    const turnDuration = foundry.utils.getProperty(data, `flags.${SYSTEM_ID}.turnDuration`) as string | undefined;
    if (isTurnDuration(turnDuration)) {
        const casterUuid = foundry.utils.getProperty(data, `flags.${SYSTEM_ID}.casterUuid`) as string | undefined;
        const caster = casterUuid ? ((await fromUuid(casterUuid)) as Actor.Implementation | null) : null;
        const { duration, start } = resolveTurnDuration(turnDuration, caster, target);
        data = { ...data, duration, ...(start ? { start } : {}) };
    }

    // Re-application. The same effect from the same source (same ability or template, same caster) either overwrites
    // the old one or, if it stacks, takes its place with one more stack: one effect with a count, never a pile of
    // copies. From someone else it's its own copy. A non-stacking status still replaces whoever applied it (a second
    // Burn replaces the first). The stack's duration starts over.
    const sourceKey = foundry.utils.getProperty(data, `flags.${SYSTEM_ID}.sourceKey`);
    const casterUuid = foundry.utils.getProperty(data, `flags.${SYSTEM_ID}.casterUuid`) as string | undefined;
    const maxStacks = maxStacksOf(data);
    const statuses = new Set((data.statuses as string[] | undefined) ?? []);
    const sameSource = (e: ActiveEffect.Implementation) => {
        const theirs = foundry.utils.getProperty(e, `flags.${SYSTEM_ID}.casterUuid`) as string | undefined;
        const key = foundry.utils.getProperty(e, `flags.${SYSTEM_ID}.sourceKey`);
        return (theirs === casterUuid || sameActor(theirs, casterUuid)) && (sourceKey ? key === sourceKey : !key && e.name === data.name);
    };
    const replaced = (target.effects.contents as ActiveEffect.Implementation[]).filter((e) => {
        if (maxStacks > 1) return sameSource(e) && e.name === data.name;
        return sameSource(e) || (maxStacksOf(e) <= 1 && [...e.statuses].some((s) => statuses.has(s)));
    });
    if (maxStacks > 1 && replaced.length) {
        const had = replaced.reduce((sum, e) => sum + stackCount(e), 0);
        const adding = Math.max(1, Number(foundry.utils.getProperty(data, `flags.${SYSTEM_ID}.stacks`)) || 1);
        data = foundry.utils.mergeObject(foundry.utils.deepClone(data), { flags: { [SYSTEM_ID]: { stacks: Math.min(maxStacks, had + adding) } } });
    }
    const replacedSnapshots = replaced.map((e) => snapshotEffect(e as ActiveEffect.Implementation));
    if (replaced.length) await target.deleteEmbeddedDocuments("ActiveEffect", replaced.map((e) => e.id!));

    if (isBuff) {
        const buffs = target.effects.filter((e) => (e.system as unknown as BarbsEffectModel).category === "buff").length;
        const limit = creature.derived.stats.buffLimit.value;
        if (buffs + 1 > limit) {
            ui.notifications?.warn(`${target.name} is over their buff limit (${buffs + 1}/${limit}).`);
        }
    }

    const [effect] = (await target.createEmbeddedDocuments("ActiveEffect", [data as never])) as ActiveEffect.Implementation[];
    await eerieMists(target, data);
    const removed = [...cleansedSnapshots, ...replacedSnapshots];
    return { ...base, result: "applied", effect, replaced: removed, resist, dice, undo: { ...base.undo, createdEffects: [effect.uuid ?? ""], removedEffects: removed } };
}

/**
 * Swap one of the actor's effects for a rebuilt version of it (Power Spike's empowered buff), keeping its place in
 * time: the new data carries the old start. Posts `text` with an undo that puts the old one back.
 */
export async function replaceEffectOnActor(actor: Actor.Implementation, effectId: string, data: Record<string, unknown>, text: string): Promise<void> {
    const old = actor.effects.get(effectId) as ActiveEffect.Implementation | undefined;
    if (!old) return void ui.notifications?.warn(`${actor.name} doesn't have that effect any more.`);
    const snapshot = snapshotEffect(old);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [effectId]);
    const [created] = (await actor.createEmbeddedDocuments("ActiveEffect", [data as never])) as ActiveEffect.Implementation[];
    const undo: UndoRecord = { actorUuid: actor.uuid ?? "", createdEffects: created ? [created.uuid ?? ""] : [], removedEffects: [snapshot] };
    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: actor as Actor.Stored }),
        content: `<div class="barbs-chat-card"><p>${esc(text)}</p>${UNDO_ROW}</div>`,
        flags: { [SYSTEM_ID]: { undo } },
    } as never);
}

/** The message for one effect applied on its own (a zone's, a trigger's, a self-buff from an item). */
async function announceEffect(target: Actor.Implementation, o: EffectOutcome, sourceName?: string): Promise<void> {
    const speaker = ChatMessage.getSpeaker({ actor: target as Actor.Stored });
    const from = sourceName ? ` from ${esc(sourceName)}` : "";
    if (o.result === "immune") return void ui.notifications?.info(`${target.name} is immune to ${o.name}.`);
    if (o.result === "nothing to cleanse") return void ui.notifications?.info(`${target.name} has nothing to cleanse.`);
    if (o.result === "cleansed") {
        await ChatMessage.create({
            speaker,
            content: `<div class="barbs-chat-card"><p>${esc(target.name)} is cleansed of ${(o.cleansedNames ?? []).map(esc).join(", ")}.</p>${UNDO_ROW}</div>`,
            flags: { [SYSTEM_ID]: { undo: o.undo } },
        } as never);
        return;
    }
    if (o.result === "resisted") {
        // Like a dodge: a small card of its own, with the roll and its dice.
        await ChatMessage.create({
            speaker,
            content:
                `<div class="barbs-chat-card resisted-card"><p><i class="fa-solid fa-shield-heart"></i> <strong>${esc(target.name)} resists</strong> ${esc(o.name)}${from}.</p>` +
                `<p class="card-note">${esc(describeResist(o.resist!, o.name))}</p></div>`,
            rolls: o.dice ? [o.dice] : [],
        } as never);
        return;
    }
    await ChatMessage.create({
        speaker,
        content:
            `<div class="barbs-chat-card"><p>${esc(target.name)} ${o.isBuff ? "gains" : "is affected by"} <strong>${esc(o.name)}</strong>${from}.</p>` +
            resistIcon(o) +
            UNDO_ROW +
            `</div>`,
        rolls: o.dice ? [o.dice] : [],
        flags: { [SYSTEM_ID]: { undo: o.undo } },
    } as never);
}

/** A condition's Condition Resist roll as a small icon, dimmed (it failed, the condition landed), roll on hover. */
function resistIcon(o: EffectOutcome): string {
    if (!o.resist) return "";
    return `<div class="roll-properties"><span class="roll-property muted" data-tooltip="${esc(describeResist(o.resist, o.name))}"><i class="fa-solid fa-shield-heart"></i></span></div>`;
}

/* -------------------------------------------- */
/*  Damage and healing                          */
/* -------------------------------------------- */

const STATUS_DOWNED = "downed";
const STATUS_DEAD = "dead";

async function updateHealth(target: Actor.Implementation, amount: number): Promise<{ notes: string[]; undo: UndoRecord }> {
    const creature = target.system as unknown as CreatureModel;
    const { health } = creature.derived.resources;
    const before = { health: health.value, downed: creature.derived.downed.value, shielding: creature.shielding.value };
    const change = applyHealthChange(
        {
            health: before.health,
            shielding: before.shielding,
            maxHealth: health.max,
            downed: before.downed,
            maxDowned: creature.derived.downed.max,
            isDowned: target.statuses.has(STATUS_DOWNED),
        },
        amount,
    );
    const undo = {
        actorUuid: target.uuid ?? "",
        resourceDeltas: { health: change.health - before.health },
        downedDelta: change.downed - before.downed,
        shieldingDelta: change.shielding - before.shielding,
        statusesAdded: [] as string[],
        statusesRemoved: [] as string[],
        removedEffects: [] as RemovedEffect[],
    } satisfies UndoRecord;
    await target.update({
        system: { resources: { health: { value: change.health } }, downed: { value: change.downed }, shielding: { value: change.shielding } },
    } as never);
    const notes: string[] = [];
    if (change.shielding !== before.shielding) {
        notes.push(`Shielding absorbed ${before.shielding - change.shielding} (${change.shielding} left).`);
    }

    if (change.becameDowned) {
        if (!target.statuses.has(STATUS_DOWNED)) {
            await target.toggleStatusEffect(STATUS_DOWNED, { active: true });
            undo.statusesAdded.push(STATUS_DOWNED);
        }
        // Downed creatures lose their buffs and drop concentration (deleting the markers ends what they maintained).
        const buffs = target.effects.filter(
            (e) => (e.system as unknown as BarbsEffectModel).category === "buff" || !!foundry.utils.getProperty(e, `flags.${SYSTEM_ID}.concentration.key`),
        );
        if (buffs.length) {
            undo.removedEffects = buffs.map((e) => snapshotEffect(e as ActiveEffect.Implementation));
            await target.deleteEmbeddedDocuments("ActiveEffect", buffs.map((e) => e.id!));
        }
    }
    if (change.died) {
        if (!target.statuses.has(STATUS_DEAD)) {
            await target.toggleStatusEffect(STATUS_DEAD, { active: true, overlay: true });
            undo.statusesAdded.push(STATUS_DEAD);
        }
    }
    if (change.revived) {
        if (target.statuses.has(STATUS_DOWNED)) {
            await target.toggleStatusEffect(STATUS_DOWNED, { active: false });
            undo.statusesRemoved.push(STATUS_DOWNED);
        }
        // The rulebook doesn't say when Downed Health refills; refilling on waking up is our reading. Refill to the
        // creature's own maximum, which effects can raise (Dragonblood makes it 200).
        const maxDowned = creature.derived.downed.max;
        undo.downedDelta = maxDowned - before.downed;
        await target.update({ system: { downed: { value: maxDowned } } } as never);
        notes.push(`${esc(target.name)} wakes up prone.`);
    }
    if (change.stabilized) {
        const turns = (await new Roll("1d4").evaluate()).total;
        notes.push(
            `${esc(target.name)} is <strong>stabilized</strong>: no more death saves, and they wake up after missing ` +
                `${turns} turn(s). Damage to Downed Health can still kill them.`,
        );
    }
    return { notes, undo };
}

/**
 * One hit's damage taken, like the attack card's hits: each type as a colored icon and number, the total on the right,
 * and how each type got there on hover ("84 physical: −32 AC (40 AC, 20% penetration) → 52").
 */
function takenRow(parts: ReducedDamage[], label: string, showTotal: boolean): string {
    const total = parts.reduce((sum, p) => sum + p.taken, 0);
    const chips = parts.map((p) => {
        const style = DAMAGE_STYLES[p.type] ?? { label: p.type, icon: "fa-solid fa-circle", color: "#666" };
        const how = `${p.incoming} ${style.label.toLowerCase()}${p.steps.length ? `: ${p.steps.join(", ")}` : ", no reduction"} → ${p.taken}`;
        return `<span class="hit-part" style="--type-color: ${style.color}" data-tooltip="${esc(how)}"><i class="${style.icon}"></i>${p.taken}</span>`;
    });
    return (
        `<div class="card-hit taken-hit"><div class="hit-summary">` +
        (label ? `<span class="hit-label">${esc(label)}</span>` : "") +
        `<span class="hit-parts">${chips.join('<span class="plus">+</span>') || '<span class="hint">no damage</span>'}</span>` +
        // One hit's total is the message's "takes N damage"; with several, each shows its own.
        (showTotal ? `<span class="hit-total">${total}</span>` : "") +
        `</div></div>`
    );
}

/**
 * The target's Evasion roll, as a small icon like the attack card's roll properties: dimmed when every hit landed,
 * outlined when some were dodged, with the roll on hover. (Dodging every hit posts a "dodges" message instead.)
 */
function evasionIcon(evasion: EvasionRoll | undefined): string {
    if (!evasion) return "";
    const tone = evasion.dodged.some(Boolean) ? "success" : "muted";
    return `<div class="roll-properties"><span class="roll-property ${tone}" data-tooltip="${esc(describeEvasion(evasion))}"><i class="fa-solid fa-person-running"></i></span></div>`;
}

async function postHealthMessage(target: Actor.Implementation, html: string, undo: UndoRecord, rolls: Roll[] = []): Promise<void> {
    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: target as Actor.Stored }),
        content: `<div class="barbs-chat-card">${html}${isEmptyUndo(undo) ? "" : UNDO_ROW}</div>`,
        rolls,
        flags: { [SYSTEM_ID]: { undo } },
    } as never);
}

/**
 * Damage an actor. Each hit is reduced separately (AC comes off every arrow of a volley), then the total comes off
 * health.
 * @param scale Multiplier on the incoming damage, e.g. 0.5 for "half damage to enemies behind the target".
 */
export async function applyDamageToActor(
    target: Actor.Implementation,
    hits: Partial<Record<DamageKey, number>>[],
    penetration: Partial<Record<DamageKey, number>>,
    sourceName?: string,
    scale = 1,
    {
        trueDamage = false,
        attack = false,
        unblockableChance = 0,
        acReduction = 0,
        lifesteal,
        notes: extraNotes = [],
        evasion,
        attackContext,
        triggerDepth = 0,
        attackerUuid,
        post = true,
    }: {
        trueDamage?: boolean;
        attack?: boolean;
        /** 100 when the attack can't be blocked (decided when it was rolled), 0 otherwise. */
        unblockableChance?: number;
        acReduction?: number;
        lifesteal?: { percent: number; attackerUuid: string };
        /** Lines to add to the damage message. */
        notes?: string[];
        /** The target's Evasion roll against the attack: an icon on the message, the roll on hover. */
        evasion?: EvasionRoll;
        /** Who's attacking and the attack's facts, for the defender's "incoming" modifiers. */
        attackContext?: AttackContext;
        /** For damage dealt by a trigger: how deep the trigger chain is (see triggers/index.ts). */
        triggerDepth?: number;
        /** Who dealt the damage, when there's no attack context. */
        attackerUuid?: string;
        /**
         * False: don't post the damage message, return it, and leave what follows the damage (concentration checks,
         * redirects, triggers, lifesteal) to `after()`, so a whole hit's message can be posted first (applyHit).
         */
        post?: boolean;
    } = {},
): Promise<DamageOutcome> {
    const creature = target.system as unknown as CreatureModel;
    const d = creature.derived;
    const notes0: string[] = [...extraNotes];

    // An attack (not a drain or DoT) uses up the strongest block on the target, unless it turns out unblockable.
    // A block only reduces damage: the attack still counts as a hit, so the card's conditions and on-hit statuses
    // apply even through a full block. TODO: double-check with the rulebook author that a fully blocked attack still
    // inflicts its conditions (our reading is that it does).
    const baseScale = scale;
    let blockNote = "";
    const blockUndo: RemovedEffect[] = [];
    // Decided when the attack was rolled: 100 means it came up unblockable (or always is), 0 that it didn't.
    const unblockable = unblockableChance >= 100;
    let blocked = false;
    /** Who cast the block that was used: the Sentinel, when their Parallel Shields protected an ally. */
    let blockerUuid: string | undefined;
    if (attack && !trueDamage) {
        const blocks = (target.appliedEffects as ActiveEffect.Implementation[])
            .filter((e) => ((e.system as unknown as { block?: number }).block ?? 0) > 0)
            .sort((a, b) => (b.system as unknown as { block: number }).block - (a.system as unknown as { block: number }).block);
        const block = blocks[0];
        if (block && unblockable) {
            notes0.push(`Unblockable: ${esc(block.name)} doesn't apply.`);
        }
        if (block && !unblockable) {
            const percent = (block.system as unknown as { block: number }).block;
            scale *= 1 - percent / 100;
            blockNote = percent >= 100 ? ` (fully blocked by ${esc(block.name)})` : ` (blocked ${percent}% by ${esc(block.name)})`;
            blockUndo.push(snapshotEffect(block));
            blockerUuid = (foundry.utils.getProperty(block, `flags.${SYSTEM_ID}.casterUuid`) as string | undefined) ?? target.uuid ?? undefined;
            await block.delete();
            blocked = true;
        }
    }
    // The defender's "incoming" modifiers for this attack: AC against ranged attacks, more damage from the caster who
    // marked them, and so on.
    const attacker = attackContext ? ((await fromUuid(attackContext.attackerUuid)) as Actor.Implementation | null) : null;
    const incoming = (type: string, filter?: (damageType: string) => boolean) =>
        attackContext ? incomingTotal(target, type, attacker, attackContext, filter) : { total: 0, sources: [] };
    const incomingAC = incoming("incomingAC");
    const incomingACPercent = incoming("incomingACPercent");
    const vulnerability = { ...d.vulnerability } as Record<string, number>;
    const incomingSources: string[] = [...incomingAC.sources, ...incomingACPercent.sources];
    for (const key of Object.keys(vulnerability)) {
        // Vulnerability keys are damage types plus "all" and "magic"; incoming modifiers use "allMagic" for the latter.
        const extra = incoming("incomingDamage", (t) => t === key || (key === "magic" && t === "allMagic"));
        vulnerability[key] += extra.total;
        incomingSources.push(...extra.sources);
    }
    if (incomingSources.length) notes0.push(`${esc(target.name)}'s defenses against this attack: ${incomingSources.map(esc).join(", ")}.`);
    const defenses = {
        // An attack's "reduce AC" affix only lowers AC against that attack.
        ac: Math.max(0, Math.round((d.stats.ac.value - acReduction + incomingAC.total) * (1 + incomingACPercent.total / 100))),
        magicResist: d.stats.magicResist.value,
        elementResist: d.elementResist,
        damageReduction: d.damageReduction,
        vulnerability: vulnerability as typeof d.vulnerability,
    };
    let total = 0;
    const rows: string[] = [];
    // Per-type totals before and after defenses, for "would take damage" triggers that redirect or reflect it.
    const incomingByType: Partial<Record<DamageKey, number>> = {};
    const takenByType: Partial<Record<DamageKey, number>> = {};
    hits.forEach((hit, index) => {
        const scaled = Object.fromEntries(
            Object.entries(hit).map(([type, amount]) => [type, Math.round((amount ?? 0) * scale)]),
        ) as Partial<Record<DamageKey, number>>;
        // True damage ("drain", "loses health") skips every defense.
        const reduced = trueDamage
            ? {
                  parts: Object.entries(scaled).map(([type, amount]) => ({ type: type as DamageKey, incoming: amount ?? 0, taken: amount ?? 0, steps: ["ignores defenses"] })),
                  total: Object.values(scaled).reduce((a, b) => a + (b ?? 0), 0),
              }
            : reduceDamage(scaled, penetration, defenses);
        total += reduced.total;
        for (const p of reduced.parts) {
            incomingByType[p.type] = (incomingByType[p.type] ?? 0) + p.incoming;
            takenByType[p.type] = (takenByType[p.type] ?? 0) + p.taken;
        }
        rows.push(takenRow(reduced.parts, hits.length > 1 ? `Hit ${index + 1}` : "", hits.length > 1));
    });

    // "Would take damage" triggers get a say before health changes: Critical Condition survives at 1, Long Live The
    // King redirects the hit to the protector, Self Defense Turret reflects it.
    const { fireTriggers, resolveIncomingDamage } = await import("../triggers/index.ts");
    const dealerUuid = attackContext?.attackerUuid ?? attackerUuid;
    const dealer = dealerUuid ? ((await fromUuid(dealerUuid)) as Actor.Implementation | null) : null;
    const resolved =
        total > 0
            ? await resolveIncomingDamage(target, incomingByType, takenByType, { other: dealer, attack: attackContext, depth: triggerDepth, sourceName })
            : null;
    if (resolved) {
        if (resolved.total !== total) notes0.push(`Damage changed from ${total} to ${resolved.total}.`);
        notes0.push(...resolved.notes);
        total = resolved.total;
        for (const effect of resolved.consumed) {
            blockUndo.push(snapshotEffect(effect));
            await effect.delete();
        }
    }

    const wasDowned = target.statuses.has(STATUS_DOWNED);
    const { notes: healthNotes, undo } = await updateHealth(target, total);
    // What actually landed, by type, and whether it put them down: for abilities that react to it (Shrapnel Shot).
    const taken = resolved ? resolved.taken : takenByType;
    const downed = !wasDowned && target.statuses.has(STATUS_DOWNED);
    const notes = [...notes0, ...healthNotes];
    (undo.removedEffects ??= []).push(...blockUndo);
    // Concentrating creatures roll to keep it right away: DC twice the damage taken (see concentration.ts).
    const markers = concentrationMarkers(target);
    const needsCheck = total > 0 && markers.length > 0 && !target.statuses.has(STATUS_DOWNED);
    if (needsCheck) {
        const names = markers.map((m) => esc(foundry.utils.getProperty(m, `flags.${SYSTEM_ID}.concentration.ability`) as string)).join(", ");
        notes.push(`Concentrating on ${names}: concentration check vs DC ${total * 2} (rolled below).`);
    }
    const scaleNote =
        (baseScale !== 1 ? ` (${baseScale === 0.5 ? "half" : `×${baseScale}`} damage)` : "") +
        (trueDamage ? " (ignoring defenses)" : "") +
        blockNote;
    const html =
        `<p>${esc(target.name)} takes <strong>${total}</strong> damage${sourceName ? ` from ${esc(sourceName)}` : ""}${scaleNote}.</p>` +
        evasionIcon(evasion) +
        `<div class="card-damage">${rows.join("")}</div>${notes.map((n) => `<p>${n}</p>`).join("")}`;
    const after = () => afterDamage();
    if (post) {
        await postHealthMessage(target, html, undo);
        await after();
    }
    return { html, undo, total, taken, downed, after };

    async function afterDamage(): Promise<void> {
    if (needsCheck) {
        const { concentrationCheck } = await import("../concentration.ts");
        await concentrationCheck(target, total * 2);
    }

    // Redirected and reflected damage goes out as trigger damage (not a new attack).
    if (resolved) {
        const { requestOnActor } = await import("../socket.ts");
        for (const r of resolved.redirects) {
            await requestOnActor(r.actor, "damage", { hits: [r.hits], penetration, sourceName: r.sourceName, attack: false, triggerDepth: triggerDepth + 1, attackerUuid: dealerUuid });
        }
        for (const r of resolved.reflects) {
            await requestOnActor(r.actor, "damage", { hits: [r.hits], penetration: {}, sourceName: r.sourceName, attack: false, triggerDepth: triggerDepth + 1, attackerUuid: target.uuid ?? undefined });
        }
    }

    // Triggers: blocking ("when you block"), taking damage, and the attacker downing them.
    if (blocked) {
        const blocker = blockerUuid ? ((await fromUuid(blockerUuid)) as Actor.Implementation | null) : target;
        await fireTriggers(blocker ?? target, "block", { other: dealer, attack: attackContext, depth: triggerDepth, sourceName });
    }
    if (total > 0) {
        await fireTriggers(target, "damaged", { other: dealer, attack: attackContext, depth: triggerDepth, sourceName });
        if (!wasDowned && target.statuses.has(STATUS_DOWNED) && dealer) {
            // The killing attack's facts decide whether the dealer's weapon effects count (none for DoTs and trigger damage).
            await fireTriggers(dealer, "kill", { other: target, scope: attackContext?.options, depth: triggerDepth, sourceName });
        }
    }

    // Lifesteal heals the attacker for a share of what actually landed (after defenses), as its own undoable heal.
    if (lifesteal && total > 0) {
        const healed = (await fromUuid(lifesteal.attackerUuid)) as Actor.Implementation | null;
        const amount = Math.floor((total * lifesteal.percent) / 100);
        if (healed && amount > 0) await applyHealingToActor(healed, amount, `Lifesteal (${lifesteal.percent}% of ${total} on ${target.name})`);
    }
    }
}

/**
 * An ability that reacts to the damage its card dealt, once it's landed (Shrapnel Shot splashing what the target took).
 * Sent with the hit; run on whichever client applied it, since only it knows what the target took.
 */
export interface DamageFollowUp {
    automationKey: string;
    casterUuid: string;
    tokenUuid: string | null;
    sourceName: string;
}

async function runFollowUp(f: DamageFollowUp, target: Actor.Implementation, taken: Partial<Record<DamageKey, number>>, downed: boolean): Promise<void> {
    const { ABILITY_AUTOMATION } = await import("../abilities/catalog.ts");
    const hook = ABILITY_AUTOMATION[f.automationKey]?.afterDamage;
    const caster = (await fromUuid(f.casterUuid)) as Actor.Implementation | null;
    const token = f.tokenUuid ? ((await fromUuid(f.tokenUuid)) as TokenDocument.Implementation | null) : null;
    if (hook && caster) await hook({ caster, target, token, taken, downed, sourceName: f.sourceName });
}

/** What applying damage did: its message (when it wasn't posted), its undo, and what comes after it. */
export interface DamageOutcome {
    html: string;
    undo: UndoRecord;
    total: number;
    /** What the target took, by damage type, after defenses and "would take damage" triggers. */
    taken: Partial<Record<DamageKey, number>>;
    /** This damage put the target down. */
    downed: boolean;
    /** Concentration checks, redirects, triggers, and lifesteal: run once the damage's message is out. */
    after: () => Promise<void>;
}

/**
 * One target's whole hit from a card's Apply: its damage, then (if any landed) the conditions, as one message with one
 * undo. "Enemy 1 takes 25 damage" with the Evasion icon, then a Conditions row: each condition that landed, or struck
 * through if resisted, with the Condition Resist roll on hover.
 */
export async function applyHit(
    target: Actor.Implementation,
    {
        damages,
        effects,
        sourceName,
        followUp,
    }: {
        damages: Parameters<typeof applyDamageToActor>[];
        effects: { data: Record<string, unknown>; options: ApplyEffectOptions }[];
        sourceName?: string;
        followUp?: DamageFollowUp;
    },
): Promise<void> {
    let undo: UndoRecord = { actorUuid: target.uuid ?? "" };
    const parts: string[] = [];
    const afters: (() => Promise<void>)[] = [];
    const taken: Partial<Record<DamageKey, number>> = {};
    let downed = false;
    for (const args of damages) {
        const [t, hits, pen, src, scale, opts] = args;
        const d = await applyDamageToActor(t, hits, pen, src, scale, { ...opts, post: false });
        parts.push(d.html);
        undo = mergeUndo(undo, d.undo);
        afters.push(d.after);
        for (const [type, amount] of Object.entries(d.taken)) taken[type as DamageKey] = (taken[type as DamageKey] ?? 0) + (amount ?? 0);
        downed ||= d.downed;
    }
    // The ability reacts to what landed (Shrapnel Shot's splash), here where the damage was worked out.
    if (followUp && damages.length) afters.push(() => runFollowUp(followUp, target, taken, downed));
    const outcomes: EffectOutcome[] = [];
    for (const e of effects) {
        const o = await applyEffect(target, e.data, e.options);
        outcomes.push(o);
        undo = mergeUndo(undo, o.undo);
    }
    const shown = outcomes.filter((o) => o.result !== "nothing to cleanse");
    const chips = shown.map((o) => {
        if (o.result === "cleansed") {
            return `<span class="condition-chip" data-tooltip="${esc(`Cleansed ${(o.cleansedNames ?? []).join(", ")}`)}"><i class="fa-solid fa-hand-sparkles"></i>Cleansed ${esc((o.cleansedNames ?? []).join(", "))}</span>`;
        }
        const tip = o.resist ? describeResist(o.resist, o.name) : o.result === "immune" ? `Immune to ${o.name}` : o.name;
        const img = (o.effect?.img as string | undefined) ?? (effects.find((e) => String(e.data.name) === o.name)?.data.img as string | undefined) ?? "icons/svg/aura.svg";
        return `<span class="condition-chip ${o.result === "applied" ? "" : "missed"}" data-tooltip="${esc(tip)}"><img src="${esc(img)}" alt="" />${esc(o.name)}</span>`;
    });
    if (!parts.length && !chips.length) return;
    const heading = parts.length ? "" : `<p>${esc(target.name)}${sourceName ? `: ${esc(sourceName)}` : ""}</p>`;
    // "Conditions" when that's all they are; a buff for an ally or a cleanse makes it "Effects".
    const allConditions = effects.every((e) => foundry.utils.getProperty(e.data, "system.category") === "condition") && !shown.some((o) => o.result === "cleansed");
    const conditions = chips.length ? `<div class="card-conditions"><span class="section-label">${allConditions ? "Conditions" : "Effects"}</span>${chips.join("")}</div>` : "";
    await postHealthMessage(target, heading + parts.join("") + conditions, undo, outcomes.flatMap((o) => (o.dice ? [o.dice] : [])));
    for (const after of afters) await after();
}

export async function applyHealingToActor(target: Actor.Implementation, amount: number, sourceName?: string): Promise<void> {
    const { value: before, max } = (target.system as unknown as CreatureModel).derived.resources.health;
    const { notes, undo } = await updateHealth(target, -Math.max(0, amount));
    const after = (target.system as unknown as CreatureModel).derived.resources.health.value;
    const healed = after - before;
    // Like a damage message's row: the healing as a chip, how it went on hover.
    const style = DAMAGE_STYLES.healing;
    const how = `${amount} healing: health ${before} → ${after}${healed < amount ? (after >= max ? ` (capped at ${max} max health)` : " (some went to Downed Health)") : ""}`;
    await postHealthMessage(
        target,
        `<p>${esc(target.name)} is healed for <strong>${healed}</strong>${sourceName ? ` by ${esc(sourceName)}` : ""}.</p>` +
            `<div class="card-damage"><div class="card-hit taken-hit"><div class="hit-summary">` +
            `<span class="hit-parts"><span class="hit-part" style="--type-color: ${style.color}" data-tooltip="${esc(how)}"><i class="${style.icon}"></i>${healed}</span></span>` +
            `<span class="hint">${before} → ${after}</span>` +
            `</div></div></div>${notes.map((n) => `<p>${n}</p>`).join("")}`,
        undo,
    );
}

/** Grant shielding. Like PF2e temporary HP it doesn't stack: the target keeps whichever is larger. */
export async function applyShieldingToActor(target: Actor.Implementation, amount: number, sourceName?: string): Promise<void> {
    const current = (target.system as unknown as CreatureModel).shielding.value;
    const next = Math.max(current, Math.round(amount));
    if (next === current) {
        ui.notifications?.info(`${target.name} already has ${current} shielding, which is at least ${amount}.`);
        return;
    }
    await target.update({ system: { shielding: { value: next } } } as never);
    const undo: UndoRecord = { actorUuid: target.uuid ?? "", shieldingDelta: next - current };
    await postHealthMessage(
        target,
        `<p>${esc(target.name)} gains <strong>${next}</strong> shielding${sourceName ? ` from ${esc(sourceName)}` : ""} (was ${current}).</p>`,
        undo,
    );
}

/**
 * Change a target's stamina or mana directly ("drain 6d6 stamina"), with no defenses involved.
 * TODO: double-check with the rulebook author that drains ignore AC/MR.
 */
export async function applyResourceChangeToActor(
    target: Actor.Implementation,
    resource: "stamina" | "mana",
    delta: number,
    sourceName?: string,
): Promise<number> {
    const { value, max } = (target.system as unknown as CreatureModel).derived.resources[resource];
    const next = Math.clamp(value + delta, 0, max);
    await target.update({ system: { resources: { [resource]: { value: next } } } } as never);
    const changed = next - value;
    const undo: UndoRecord = { actorUuid: target.uuid ?? "", resourceDeltas: { [resource]: changed } };
    await postHealthMessage(
        target,
        `<p>${esc(target.name)} ${changed < 0 ? "loses" : "gains"} <strong>${Math.abs(changed)}</strong> ${resource}${
            sourceName ? ` (${esc(sourceName)})` : ""
        } (${value} → ${next}).</p>`,
        undo,
    );
    return changed;
}

/* -------------------------------------------- */
/*  Passive reactions to conditions             */
/* -------------------------------------------- */

async function casterOf(data: object): Promise<Actor.Implementation | null> {
    const uuid = foundry.utils.getProperty(data, `flags.${SYSTEM_ID}.casterUuid`) as string | undefined;
    return uuid ? ((await fromUuid(uuid)) as Actor.Implementation | null) : null;
}

function hasPassive(actor: Actor.Implementation | null, name: string): boolean {
    return !!actor?.items.some((i) => i.type === "passive" && i.name === name);
}

/**
 * Mistguard's Eerie Mists: conditions the Mistguard applies also apply an irresistible, non-stacking Weaken of 10%
 * per condition on the target. Kept as one effect that's replaced whenever the count changes.
 */
async function eerieMists(target: Actor.Implementation, data: Record<string, unknown>): Promise<void> {
    if ((data.system as { category?: string } | undefined)?.category !== "condition") return;
    const caster = await casterOf(data);
    if (!hasPassive(caster, "Eerie Mists")) return;
    // Each stack is a distinct condition (Cold Snap's note).
    const conditions = target.effects
        .filter((e) => (e.system as unknown as BarbsEffectModel).category === "condition" && !foundry.utils.getProperty(e, `flags.${SYSTEM_ID}.eerieMists`))
        .reduce((sum, e) => sum + stackCount(e), 0);
    const old = target.effects.filter((e) => !!foundry.utils.getProperty(e, `flags.${SYSTEM_ID}.eerieMists`));
    if (old.length) await target.deleteEmbeddedDocuments("ActiveEffect", old.map((e) => e.id!));
    await target.createEmbeddedDocuments("ActiveEffect", [
        {
            name: `Eerie Mists (${10 * conditions}% Weaken)`,
            img: "icons/svg/degen.svg",
            showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS,
            system: {
                category: "",
                modifiers: [{ type: "multiplier", rollType: "all", damageType: "all", weapon: "", value: String(-10 * conditions) }],
            },
            // The Mistguard's own Weaken, so it multiplies with the target's other bonuses instead of adding to them.
            flags: { [SYSTEM_ID]: { eerieMists: true, casterUuid: caster!.uuid } },
        } as never,
    ]);
}

/** Noxomancer's Neverending Nightmare: when a non-curse condition they inflicted ends, the target gains a curse. */
export function registerConditionHooks(): void {
    Hooks.on("deleteActiveEffect", (effect: ActiveEffect.Implementation) => {
        if (!game.user?.isActiveGM) return;
        const target = effect.parent;
        if (!(target instanceof Actor)) return;
        if ((effect.system as unknown as BarbsEffectModel).category !== "condition" || effect.statuses.has("cursed")) return;
        void (async () => {
            const caster = await casterOf(effect);
            if (!hasPassive(caster, "Neverending Nightmare")) return;
            const curse = STATUSES.find((s) => s.id === "cursed")!;
            await applyEffectToActor(
                target as Actor.Implementation,
                {
                    name: curse.name,
                    img: curse.img,
                    statuses: ["cursed"],
                    showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS,
                    system: { category: "condition" },
                    flags: { [SYSTEM_ID]: { sourceKey: "Noxomancer/Neverending Nightmare", maxStacks: 999 } },
                },
                { sourceName: `${caster!.name}'s Neverending Nightmare` },
            );
        })();
    });
}
