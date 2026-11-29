/** Psion abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { cone, pick, psychic, statPercent, status, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { resources, runCard } from "../../passives/helpers.ts";

const RESOURCES = { stamina: "Stamina", mana: "Mana", health: "Health" } as const;

type Resource = keyof typeof RESOURCES;

/** Psion costs: "N of any resource", plus optional extra payments in resources not used yet. */
function psionCost(base: number, extra: number, ctx: { choices: Record<string, unknown> }) {
    const first = String(ctx.choices.resource) as Resource;
    const costs = [{ resource: first, amount: base }];
    if (ctx.choices.boost) {
        const second = String(ctx.choices.boostResource) as Resource;
        costs.push({ resource: second === first ? (first === "mana" ? "stamina" : "mana") : second, amount: extra });
    }
    return costs;
}

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Psion/Befuddle": {
        choices: [
            pick("resource", "Pay with", RESOURCES),
            yesNo("boost", "Spend 15 of another resource to Stun instead"),
            pick("boostResource", "Extra resource", RESOURCES),
        ],
        cost: (ctx) => psionCost(15, 15, ctx),
        target: (ctx) => [status(ctx.choices.boost ? "stunned" : "confused", { duration: "end of target's next turn" })],
    },
    "Psion/Psyshock": {
        choices: [
            pick("resource", "Pay with", RESOURCES),
            yesNo("boost", "Spend 10 of another resource (+100% damage, +20 Offensive Psionics)"),
            pick("boostResource", "Extra resource", RESOURCES),
        ],
        cost: (ctx) => psionCost(10, 10, ctx),
        attack: (ctx) => psychic("4d10", { increase: ctx.choices.boost ? 100 : 0 }),
    },
    "Psion/Brain Barrier": {
        choices: [
            pick("resource", "Pay with", RESOURCES),
            yesNo("boost", "Spend 30 of another resource (+1 ally, 40% psychic GDR)"),
            pick("boostResource", "Extra resource", RESOURCES),
        ],
        cost: (ctx) => psionCost(30, 30, ctx),
        target: (ctx) => [
            {
                name: "Brain Barrier",
                category: "buff",
                // +50% to whichever defense matches the target's highest defensive attribute.
                resolve: (target, spec) => {
                    const attrs = (target.system as { derived?: { attributes: Record<string, { total: number }> } }).derived?.attributes;
                    const options = [
                        ["tgh", "ac"],
                        ["ref", "evasion"],
                        ["res", "magicResist"],
                        ["frt", "conditionResist"],
                    ] as const;
                    const [, best] = options.reduce((a, b) => ((attrs?.[b[0]]?.total ?? -99) > (attrs?.[a[0]]?.total ?? -99) ? b : a));
                    return { ...spec, name: `Brain Barrier (${best})`, changes: [statPercent(best, ctx.scale(50))] };
                },
                modifiers: [{ type: "incomingDamage", damageType: "psychic", value: ctx.choices.boost ? -40 : -20 }],
                description: `<p>${ctx.choices.boost ? 40 : 20}% general damage reduction against psychic damage.</p>`,
            },
        ],
        notes: (ctx) => [`Up to ${ctx.choices.boost ? 2 : 1} allies. Paying the third resource too adds a third ally and 60% psychic GDR.`],
    },
    "Psion/Insinuate": {
        choices: [
            pick("resource", "Pay with", RESOURCES),
            yesNo("boost", "Spend 30 of another resource (up to 10 targets, also Slowed)"),
            pick("boostResource", "Extra resource", RESOURCES),
        ],
        cost: (ctx) => psionCost(30, 30, ctx),
        target: (ctx) => [status("fear", { duration: "1 minute" }), ...(ctx.choices.boost ? [status("slowed", { duration: "1 minute" })] : [])],
        notes: (ctx) => [`Up to ${ctx.choices.boost ? 10 : 5} targets. (The 5-minute paranoia mode isn't automated.)`],
    },
    "Psion/Psywave": {
        choices: [
            pick("resource", "Pay with", RESOURCES),
            yesNo("boost", "Spend 20 of another resource (+100% damage, strip a random buff)"),
            pick("boostResource", "Extra resource", RESOURCES),
        ],
        cost: (ctx) => psionCost(20, 20, ctx),
        area: cone(50),
        attack: (ctx) => psychic("5d10", { increase: ctx.choices.boost ? 100 : 0 }),
        notes: (ctx) => (ctx.choices.boost ? ["Strip a random buff from every target."] : []),
    },
};

/** Psion's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Psion/Stress Headache": {
        actions: [
            {
                key: "autoattack",
                label: "Psionic autoattack (2d10)",
                icon: "fa-solid fa-brain",
                run: async (p) => runCard(p.actor, "Psionic autoattack", { attack: { rollType: "psychic", damage: [{ formula: "2d10", type: "psychic" }], scaling: "none" } }),
            },
        ],
        rollHook: (builder, info) => {
            if (!builder.damageTypes.includes("psychic")) return;
            const r = resources(info.actor);
            const max = r.health.max + r.stamina.max + r.mana.max;
            const missing = max ? (100 * (max - r.health.value - r.stamina.value - r.mana.value)) / max : 0;
            if (missing > 0) builder.addMultiplier("psychic", Math.round(3 * missing));
        },
    },
};
