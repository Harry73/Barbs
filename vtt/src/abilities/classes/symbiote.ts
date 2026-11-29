/**
 * Symbiote abilities. See ../catalog.ts for conventions.
 *
 * Power Spike: "Target buff effect in range that you originally granted has its effectiveness increased by 50% and its
 * current duration cut in half (always rounded down to the nearest 10 second, 10 minute, or 6 hour interval as
 * applicable for minute, hour, and day long buffs)."
 *
 * Buffs decide for themselves what effectiveness scales (ctx.scale, ctx.dice), so the buff isn't multiplied blindly:
 * it's rebuilt from its ability at 1.5x the effectiveness it was cast with, using the cast's own choices and targets
 * (each ability effect stores them, see CastInfo). Spiking it again compounds, as in the Roll20 API. Hand-made and
 * item buffs have no ability to rebuild from, so they aren't offered.
 */
import { SYSTEM_ID } from "../../config.ts";
import type { BarbsEffectModel } from "../../data/effect.ts";
import { sameActor } from "../../rules/roll-options.ts";
import { resolve, restoreContext, type UseContext } from "../context.ts";
import { buildEffectData, type CastInfo } from "../effects.ts";
import { count, damageIncrease, elementChoice, pick, stat, statPercent, yesNo } from "../helpers.ts";
import type { AbilityAutomation, ChoiceSpec, EffectSpec } from "../types.ts";
import { CONDITION_CHOICES } from "./shared.ts";

const BOOST = 1.5;

function castOf(effect: ActiveEffect.Implementation): CastInfo | undefined {
    return foundry.utils.getProperty(effect, `flags.${SYSTEM_ID}.cast`) as CastInfo | undefined;
}

/** The caster's buffs on a creature that can be rebuilt. */
function spikeable(caster: Actor.Implementation, target: Actor.Implementation): ActiveEffect.Implementation[] {
    return (target.effects.contents as ActiveEffect.Implementation[]).filter(
        (e) =>
            e.active &&
            (e.system as unknown as BarbsEffectModel).category === "buff" &&
            sameActor(foundry.utils.getProperty(e, `flags.${SYSTEM_ID}.casterUuid`) as string, caster.uuid) &&
            !!castOf(e),
    );
}

function powerSpikeChoices(caster: Actor.Implementation, targets: Actor.Implementation[]): ChoiceSpec[] | string {
    if (targets.length !== 1) return "Power Spike: target the one creature whose buff you're empowering.";
    const target = targets[0];
    const buffs = spikeable(caster, target);
    if (!buffs.length) return `Power Spike: ${target.name} has no buff of yours from an ability to empower.`;
    return [{ key: "buff", label: "Buff", type: "select", options: Object.fromEntries(buffs.map((e) => [e.id!, e.name])) }];
}

/**
 * The duration, with what's left of it halved and rounded down to the buff's interval. Rounds are 10 seconds, so a
 * minute-long buff loses whole rounds; hour-long ones go by 10 minutes and day-long ones by 6 hours, in minutes so
 * the value stays a whole number. Null for a buff without a duration (nothing to halve).
 */
function halvedDuration(effect: ActiveEffect.Implementation): { value: number; units: string; secondsLeft: number } | null {
    const source = effect._source.duration as { value?: number | null; units?: string };
    if (source?.value == null || !source.units) return null;
    const prepared = effect.duration as unknown as { remaining?: number; secondsRemaining?: number };
    const roundTime = Number(CONFIG.time.roundTime) || 10;
    if (source.units === "rounds") {
        // Out of combat core reports a round-based duration in seconds; in combat, both are there.
        const left = Number.isFinite(prepared.secondsRemaining) ? (prepared.secondsRemaining as number) / roundTime : (prepared.remaining ?? source.value);
        const remaining = Math.max(0, Math.round(left));
        return { value: source.value - Math.ceil(remaining / 2), units: "rounds", secondsLeft: Math.floor(remaining / 2) * roundTime };
    }
    const unitSeconds: Record<string, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86400 };
    const total = source.value * (unitSeconds[source.units] ?? 1);
    const left = Math.max(0, Number.isFinite(prepared.secondsRemaining) ? (prepared.secondsRemaining as number) : total);
    const step = total >= 86400 ? 21600 : total >= 3600 ? 600 : roundTime;
    const kept = Math.floor(left / 2 / step) * step;
    const seconds = total - left + kept;
    return total >= 3600
        ? { value: Math.round(seconds / 60), units: "minutes", secondsLeft: kept }
        : { value: Math.round(seconds), units: "seconds", secondsLeft: kept };
}

/** The buff rebuilt at `factor` times its effectiveness, with its duration halved; null if it can't be rebuilt. */
async function empoweredData(effect: ActiveEffect.Implementation, factor = BOOST): Promise<Record<string, unknown> | null> {
    const cast = castOf(effect);
    if (!cast?.source) return null;
    const effectiveness = (cast.context.effectiveness || 1) * factor;
    const ctx = await restoreContext({ ...cast.context, effectiveness });
    if (!ctx) return null;
    const { ABILITY_AUTOMATION, getAutomation } = await import("../catalog.ts");
    const automation = (cast.automationKey && ABILITY_AUTOMATION[cast.automationKey]) || getAutomation(cast.source.className, cast.source.abilityName);
    const list = (resolve(automation?.[cast.side], ctx) ?? []) as EffectSpec[];
    const bearer = effect.parent as Actor.Implementation;
    let spec: EffectSpec | null | undefined = list[cast.index];
    if (spec?.resolve) spec = spec.resolve(bearer, spec, ctx);
    if (!spec) return null;
    const built = buildEffectData(spec, { ...cast.source, effectiveness, cast: { ...cast, context: { ...cast.context, effectiveness } } }) as {
        name: string;
        description: string;
        system: Record<string, unknown>;
        flags: Record<string, Record<string, unknown>>;
    };
    const data = effect.toObject() as Record<string, unknown> & { system: Record<string, unknown> };
    delete data._id;
    data.name = built.name;
    data.description = built.description;
    // The numbers come from the rebuild; everything else (stacks, concentration, its start) stays as it was.
    for (const key of ["modifiers", "changes", "triggers", "pulse"]) data.system[key] = built.system[key];
    foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.cast`, built.flags[SYSTEM_ID].cast);
    const duration = halvedDuration(effect);
    if (duration) data.duration = { ...(data.duration as object), value: duration.value, units: duration.units };
    return data;
}

/** "30 seconds", "1 hour 20 minutes", "6 hours". */
function formatSeconds(seconds: number): string {
    if (seconds < 60) return `${seconds} seconds`;
    const parts: string[] = [];
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const sec = seconds % 60;
    if (h) parts.push(`${h} hour${h === 1 ? "" : "s"}`);
    if (m) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
    if (sec) parts.push(`${sec} seconds`);
    return parts.join(" ");
}

async function powerSpike(ctx: UseContext): Promise<string[]> {
    const target = ctx.targets[0];
    const effect = target?.effects.get(String(ctx.choices.buff)) as ActiveEffect.Implementation | undefined;
    if (!target || !effect) return ["The buff wasn't found on the target any more."];
    const data = await empoweredData(effect);
    if (!data) return [`${effect.name} couldn't be rebuilt from its ability, so it wasn't changed.`];
    const effectiveness = Math.round(((castOf(effect)?.context.effectiveness || 1) * BOOST) * 100);
    const left = halvedDuration(effect);
    const text = `${target.name}'s ${effect.name} is Power Spiked: ${effectiveness}% effectiveness, ${left ? `${formatSeconds(left.secondsLeft)} left` : "no duration to halve"}.`;
    const { requestOnActor } = await import("../../socket.ts");
    await requestOnActor(target, "replaceEffect", { effectId: effect.id!, data, text });
    return [text];
}

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Symbiote/Strengthen Soul": {
        target: (ctx) => [{ category: "buff", modifiers: [damageIncrease(ctx.scale(50))] }],
        notes: ["The target may use their reaction to make an autoattack."],
    },
    "Symbiote/Strengthen Mind": {
        target: (ctx) => [{ category: "buff", changes: [{ key: "system.skillBonus", value: ctx.scale(30) }] }],
        notes: ["The target may consume 10 minutes of the duration to reroll a skill check."],
    },
    "Symbiote/Strengthen Body": {
        choices: [yesNo("reaction", "Cast as a reaction (+10 mana)")],
        cost: (ctx) => ({ resource: "mana", amount: ctx.choices.reaction ? 20 : 10 }),
        target: (ctx) => [{ category: "buff", changes: [statPercent("ac", ctx.scale(40)), statPercent("evasion", ctx.scale(40))] }],
    },
    "Symbiote/Empower Soul": {
        choices: [count("extra", "Extra mana (+2% per mana)")],
        cost: (ctx) => ({ resource: "mana", amount: 20 + Number(ctx.choices.extra) }),
        target: (ctx) => {
            const percent = ctx.scale(20 + 2 * Number(ctx.choices.extra));
            return [
                {
                    category: "buff",
                    modifiers: [{ type: "penetration", rollType: "all", damageType: "allMagic", value: percent }],
                    description: `<p>Attacks ignore ${percent}% MR and evasion (evasion isn't automated).</p>`,
                },
            ];
        },
    },
    "Symbiote/Empower Body": {
        choices: [elementChoice(), yesNo("reaction", "Cast as a reaction (+10 mana)")],
        cost: (ctx) => ({ resource: "mana", amount: ctx.choices.reaction ? 30 : 20 }),
        target: (ctx) => [
            {
                category: "buff",
                changes: [stat("magicResist", ctx.scale(20)), { key: `system.elementResist.${String(ctx.choices.element)}`, value: ctx.scale(20) }],
            },
        ],
    },
    "Symbiote/Bolster Soul": {
        target: (ctx) => [
            {
                category: "buff",
                modifiers: [
                    { type: "critChance", rollType: "all", value: ctx.scale(20) },
                    { type: "critDamage", rollType: "all", value: ctx.scale(100) },
                ],
            },
        ],
        notes: ["The ally may end it early as a free reaction to make the triggering attack a crit that can't be reacted to."],
    },
    "Symbiote/Bolster Speed": {
        target: (ctx) => [{ category: "buff", changes: [stat("speed", ctx.scale(30))] }],
        notes: ["The target may consume 10 seconds of the duration to dash 30 ft as a minor action or reaction."],
    },
    "Symbiote/Bolster Body": {
        cost: (ctx) => ({ resource: "mana", amount: ctx.choices.reaction ? 40 : 30 }),
        choices: [yesNo("reaction", "Cast as a reaction (+10 mana)"), pick("condition", "Extra CR against", CONDITION_CHOICES)],
        // +20% CR, and another +20% against one condition of your choice.
        target: (ctx) => [
            {
                category: "buff",
                changes: [stat("conditionResist", ctx.scale(20)), { key: `system.conditionResistBonus.${String(ctx.choices.condition)}`, value: ctx.scale(20) }],
            },
        ],
    },
    "Symbiote/Power Spike": {
        // Pick one of your buffs on the target; it's rebuilt at 150% effectiveness with half its time left.
        targetChoices: (caster, targets) => powerSpikeChoices(caster, targets),
        run: (ctx) => powerSpike(ctx),
    },
    "Symbiote/Embolden Soul": {
        target: [{ category: "buff", description: "<p>Loses its Minor Action but gains an extra Major Action each turn. Makes a free attack when this ends.</p>" }],
        notes: ["Concentration."],
    },
    "Symbiote/Embolden Body": {
        target: [{ category: "buff", description: "<p>Loses its Minor Action but gains an extra Reaction each turn. Invulnerable until the end of the turn when this ends.</p>" }],
        notes: ["Concentration."],
    },
};
