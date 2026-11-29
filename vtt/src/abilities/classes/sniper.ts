/** Sniper abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import type { DamageKey } from "../../rules/damage-math.ts";
import { action, count, line, note, onHit, stat, status, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { weaponCategory } from "../../passives/helpers.ts";

const SPOTTING = { ...count("spotting", "Spotting stacks to expend"), resource: "spotting" };

/**
 * The tokens on the target's scene within `radius` ft of it on the other side from the caster (the target's own side
 * when the caster has no token there), not counting the target. Measured on the scene's own grid, since the client
 * applying the hit may be looking at another scene.
 */
function enemiesNear(target: TokenDocument.Implementation, caster: Actor.Implementation, radius: number): TokenDocument.Implementation[] {
    const scene = target.parent as Scene.Implementation | null;
    if (!scene) return [];
    const center = (t: TokenDocument.Implementation) => ({
        x: t.x + ((t.width ?? 1) * scene.grid.size) / 2,
        y: t.y + ((t.height ?? 1) * scene.grid.size) / 2,
    });
    const casterToken = scene.tokens.find((t) => t.actor?.id === caster.id);
    const { FRIENDLY, HOSTILE } = CONST.TOKEN_DISPOSITIONS;
    const enemySide = casterToken ? (casterToken.disposition === FRIENDLY ? HOSTILE : casterToken.disposition === HOSTILE ? FRIENDLY : null) : target.disposition;
    const grid = scene.grid as unknown as { measurePath(waypoints: object[]): { distance: number } };
    return (scene.tokens.contents as TokenDocument.Implementation[]).filter(
        (t) => t.id !== target.id && !!t.actor && (enemySide === null ? t.disposition !== casterToken?.disposition : t.disposition === enemySide) &&
            grid.measurePath([center(target), center(t)]).distance <= radius + 0.01,
    );
}

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Sniper/Distance Shooter": {
        // +2 damage per 5 ft between you and your target, on your next ranged attack. Target before attacking.
        self: (ctx) => [
            {
                category: "buff",
                singleUse: true,
                modifiers: [onHit(`${ctx.scale(2)} * floor(@distance / 5)`, "physical", { weapon: "ranged" })],
            },
        ],
        notes: ["Target the enemy before your next ranged attack so the distance can be measured."],
    },
    "Sniper/Swift Sprint": {
        choices: [{ ...yesNo("spotting", "Expend a Spotting stack (dash 25 ft)"), resource: "spotting", amount: 1 }],
        self: [{ name: "Swift Sprint", category: "buff", cleanse: ["slowed", "immobilized", "crippled", "prone"] }],
        notes: (ctx) => [`Dash ${ctx.choices.spotting ? 25 : 10} ft in any direction.`],
    },
    "Sniper/Piercing Shot": {
        area: line(200),
        attack: strike("5d8", { targetScale: (index, { spotted }) => (index === 0 || spotted ? 1 : 0.5) }),
        notes: ["Targets beyond the first take half damage unless they're Spotted."],
    },
    "Sniper/Precision Shooter": {
        self: [
            {
                category: "buff",
                singleUse: true,
                modifiers: [
                    { type: "penetration", rollType: "physical", damageType: "all", value: 100 },
                    { type: "cannotMiss", rollType: "physical", value: "" },
                    { type: "unblockable", rollType: "physical", value: 100 },
                    note("bypasses barriers and walls, can't be redirected or reacted to", { rollType: "physical" }),
                ],
            },
        ],
    },
    "Sniper/Swift Shot": {
        attack: strike("3d8"),
        target: [status("stunned", { duration: "end of turn" })],
    },
    "Sniper/Kill Shot": {
        choices: [SPOTTING],
        attack: (ctx) => strike("7d8", { lethality: 10 * Number(ctx.choices.spotting) }),
    },
    "Sniper/Analytical Shooter": {
        // One buff for the whole thing. While you concentrate on it (it's the Concentrating effect too), "Keep aiming"
        // adds a stack, worth another 10% crit chance and 25% crit damage each. The ability caps its own bonus at 100%
        // crit chance and 200% crit damage. It's used up by your next ranged attack, and attacking ends concentration.
        self: (ctx) => {
            const chance = ctx.scale(20);
            const damage = ctx.scale(50);
            const moreChance = ctx.scale(10);
            const moreDamage = ctx.scale(25);
            const maxStacks = Math.max(0, Math.ceil((100 - chance) / moreChance));
            return [
                {
                    category: "buff",
                    singleUse: true,
                    modifiers: [
                        { type: "critChance", rollType: "physical", weapon: "ranged", value: `min(100, ${chance} + ${moreChance} * @effect.stacks)` },
                        { type: "critDamage", rollType: "physical", weapon: "ranged", value: `min(200, ${damage} + ${moreDamage} * @effect.stacks)` },
                    ],
                    ...(ctx.choices.concentrate
                        ? {
                              description: `<p>Concentrating. "Keep aiming" (a Major Action) adds a stack: +${moreChance}% crit chance and +${moreDamage}% crit damage each, up to 100% / 200% in total. Making an attack ends concentration.</p>`,
                              triggers: [
                                  ...action("Keep aiming", "major", [{ action: "addStack", value: 1, type: String(maxStacks) }]),
                                  // "Concentration on this ability ends immediately upon making an attack."
                                  { event: "attack" as const, action: "endConcentration" as const },
                              ],
                          }
                        : {}),
                },
            ];
        },
    },
    "Sniper/Bola Shot": {
        choices: [{ ...yesNo("spotting", "Expend a Spotting stack (Immobilize instead of Slow)"), resource: "spotting", amount: 1 }],
        attack: strike("4d8"),
        target: (ctx) => [status(ctx.choices.spotting ? "immobilized" : "slowed")],
    },
    "Sniper/Shrapnel Shot": {
        attack: strike("6d8"),
        // "If the target is Spotted, this ability deals half as much damage taken by the target to all enemies within
        // 20 ft of the target. If the target was killed by the initial hit, ... damage equal to the damage taken ...
        // instead." Only a Spotted target splashes. Once the hit lands, every type it took splashes, half (rounded to
        // the nearest) or all of it on a kill, as a card for those enemies to Apply with their own defenses. "Damage
        // taken" is the whole hit after the target's defenses, even past the health it had left.
        afterDamage: async ({ caster, target, token, taken, downed, sourceName }) => {
            if (!token || !target.statuses.has("spotted")) return;
            const factor = downed ? 1 : 0.5;
            const hits = Object.fromEntries(
                Object.entries(taken)
                    .map(([type, amount]) => [type, Math.round((amount ?? 0) * factor)])
                    .filter(([, amount]) => (amount as number) > 0),
            ) as Partial<Record<DamageKey, number>>;
            const near = enemiesNear(token, caster, 20);
            if (!Object.keys(hits).length || !near.length) return;
            const { postDamageCard } = await import("../../chat/card.ts");
            const amounts = Object.entries(hits).map(([type, n]) => `${n} ${type}`).join(", ");
            await postDamageCard(
                caster,
                {
                    title: "Shrapnel",
                    subtitle: `Shrapnel Shot · ${downed ? `${target.name} went down: all` : `${target.name} is Spotted: half`} of the damage it took`,
                    img: "icons/skills/ranged/arrow-flying-broadhead-metal.webp",
                    notes: [`${amounts} to each enemy within 20 ft of ${target.name}: ${near.map((t) => t.name).join(", ")}. Their own defenses apply.`],
                },
                hits,
                near.map((t) => t.uuid ?? "").filter(Boolean),
                `${sourceName} (shrapnel)`,
            );
        },
    },
    "Sniper/Evasive Maneuvers": {
        choices: [SPOTTING],
        self: (ctx) => [{ category: "buff", changes: [stat("evasion", ctx.scale(10 * Number(ctx.choices.spotting)))] }],
        notes: ["Concentration. While active, you can use your Reaction to cast any Sniper ability."],
    },
    "Sniper/Rapid Shot": {
        choices: [count("stamina", "Stamina to spend (2d8 per 10)")],
        cost: (ctx) => ({ resource: "stamina", amount: Number(ctx.choices.stamina) || 0 }),
        attack: (ctx) => strike("2d8", { hits: Math.max(1, Math.floor((Number(ctx.choices.stamina) || 0) / 10)) }),
    },
    "Sniper/Professional Shooter": {
        gain: [{ resource: "spotting", formula: "8" }],
        self: [{ name: "Spotter Exhausted", category: "", duration: "Endless", description: "<p>You lose the benefits of the Spotter passive until your next long rest.</p>" }],
        notes: ["Requires a Spotted enemy. You're at max Spotting; after expending it, Spotter does nothing until a long rest."],
    },
};

/** Sniper's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Sniper/Spotter": {
        resources: [{ key: "spotting", label: "Spotting", max: 8 }],
        actions: [
            {
                key: "spot",
                label: "Spot target",
                icon: "fa-solid fa-eye",
                run: async (p) => {
                    const targets = [...(game.user?.targets ?? [])].map((t) => t.actor).filter((a): a is Actor.Implementation => !!a);
                    if (targets.length !== 1) return void ui.notifications?.warn("Target exactly one enemy to Spot.");
                    const { requestOnActor } = await import("../../socket.ts");
                    const { buildEffectData } = await import("../effects.ts");
                    const data = buildEffectData(status("spotted", { resistible: false }), {
                        className: "Sniper",
                        abilityName: "Spotter",
                        img: "icons/svg/eye.svg",
                        duration: "Endless",
                        casterUuid: p.actor.uuid ?? undefined,
                    });
                    await requestOnActor(targets[0], "effect", { data, options: { sourceName: `${p.actor.name}'s Spotter` } });
                    ui.notifications?.info("Switching your Spotted target loses all Spotting; remove the old mark and reset if so.");
                },
            },
            {
                key: "track",
                label: "Track (+2)",
                icon: "fa-solid fa-binoculars",
                run: async (p) => void (await p.item.update({ "system.resources.spotting": Math.min(8, p.resource("spotting") + 2) } as never)),
            },
        ],
        // Longbow attacks on a Spotted target expend all Spotting for +25% damage per stack.
        rollHook: (builder, info, p) => {
            const stacks = p.resource("spotting");
            if (!stacks || info.rollType !== "physical" || weaponCategory(info.weapon) !== "bow") return;
            if (!info.targets.some((t) => t.statuses.has("spotted"))) return;
            builder.addMultiplier("physical", 25 * stacks).addNote(`Spotter: expended ${stacks} Spotting (+${25 * stacks}%).`);
            builder.queueResource("spotting", { set: 0 });
        },
        notes: ["Gain 1 Spotting whenever you take a Major action that doesn't deal damage or move (use +). Max 8. Lost when the Spotted target dies."],
    },
};
