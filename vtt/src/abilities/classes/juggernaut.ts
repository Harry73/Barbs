/** Juggernaut abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { around, damageIncrease, note, pick, stat, statPercent, status, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { resources } from "../../passives/helpers.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Juggernaut/Hypertension": {
        self: (ctx) => [{ category: "buff", changes: [statPercent("health", ctx.scale(100))] }],
        notes: ["Concentration. Your current health should change by the same ratio (not automated)."],
    },
    "Juggernaut/Wild Swing": {
        // 30% lifesteal, or 60% below 30% health.
        attack: (ctx) => {
            const { value, max } = (ctx.actor.system as { derived: { resources: { health: { value: number; max: number } } } }).derived.resources.health;
            return strike("5d10", { lifesteal: max && value / max < 0.3 ? 60 : 30 });
        },
    },
    "Juggernaut/Hostility": {
        choices: [yesNo("concentrate", "Concentrate on it (25% lifesteal instead of 15%)")],
        self: (ctx) => [{ category: "buff", modifiers: [{ type: "lifesteal", rollType: "physical", value: ctx.scale(ctx.choices.concentrate ? 25 : 15) }] }],
    },
    "Juggernaut/Blood Boil": {
        area: around(30),
        target: [status("taunted", { duration: "1 minute" })],
        notes: (ctx) => [`Heal 10% of your max health at the start of each of your turns per enemy taunted (${ctx.targets.length} in range).`],
    },
    "Juggernaut/Violent Riot": {
        area: around(20),
        attack: strike("6d10"),
        heal: (ctx) => ({ formula: String(10 * ctx.targets.length), self: true }),
        notes: ["Heals 10 per enemy in range; undo the heal if some aren't damaged."],
    },
    "Juggernaut/Blood For Power": {
        choices: [pick("mode", "Recover", { stamina: "6d10 stamina", mana: "6d10 mana", both: "3d10 stamina and 3d10 mana" })],
        restore: (ctx) =>
            ctx.choices.mode === "both"
                ? [
                      { resource: "stamina", formula: "3d10" },
                      { resource: "mana", formula: "3d10" },
                  ]
                : [{ resource: ctx.choices.mode === "mana" ? "mana" : "stamina", formula: "6d10" }],
    },
    "Juggernaut/Purge": {
        choices: [yesNo("health", "Paid with health (cleanse 2 conditions)")],
        cost: (ctx) => ({ resource: ctx.choices.health ? "health" : "stamina", amount: 35 }),
        self: (ctx) => {
            const { value, max } = (ctx.actor.system as { derived: { resources: { health: { value: number; max: number } } } }).derived.resources.health;
            const missing = Math.round(100 * (1 - value / Math.max(1, max)));
            return [{ category: "buff", changes: [stat("conditionResist", ctx.scale(missing))] }];
        },
        notes: (ctx) => [`Cleanse ${ctx.choices.health ? 2 : 1} condition(s) of your choice first.`],
    },
    "Juggernaut/Draining Blow": {
        attack: strike("7d10", { healRolled: 100 }),
        notes: ["You may concentrate to repeat it at half cost while attacking the same target."],
    },
    "Juggernaut/Tachycardia": {
        self: (ctx) => [
            {
                category: "buff",
                changes: [stat("speed", ctx.scale(30))],
                modifiers: [
                    { type: "penetration", rollType: "physical", damageType: "physical", value: ctx.scale(50) },
                    note("+5 reach on melee weapons; +100% physical damage while under 30% health", { rollType: "physical" }),
                ],
            },
        ],
        notes: ["Concentration."],
    },
    "Juggernaut/All Out Attack": {
        attack: (ctx) => {
            const { value, max } = (ctx.actor.system as { derived: { resources: { health: { value: number; max: number } } } }).derived.resources.health;
            return strike(String(Math.max(0, max - value)), { scaling: "none" });
        },
        notes: ["Until your next long rest, your current health becomes your new maximum health (not automated)."],
    },
    "Juggernaut/Critical Condition": {
        self: [
            {
                category: "buff",
                duration: "end of your next turn",
                modifiers: [
                    damageIncrease(100, { rollType: "physical", damageType: "physical" }),
                    { type: "penetration", rollType: "physical", damageType: "physical", value: 100 },
                    { type: "accuracy", rollType: "all", value: 100 },
                    { type: "unblockable", rollType: "all", value: 100 },
                ],
                // The first time damage would drop you to 0, you're left at 1 instead.
                triggers: [{ event: "wouldTakeDamage", conditions: "incoming:lethal", action: "survive", value: 1, oncePer: "once" }],
                description: "<p>The first damage that would drop you to 0 leaves you at 1 health instead. At the end of your next turn, your health drops to 0 and you're Downed with 70 Downed Health.</p>",
            },
        ],
        notes: [
            "Cast it before applying the damage that would down you (it's a free reaction): that damage then leaves you at 1 health.",
            "At the end of your next turn your health drops to 0 and you're Downed with 70 Downed Health (by hand).",
        ],
    },
};

/** Juggernaut's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Juggernaut/What Doesn't Kill You": {
        abilityChoices: (info) =>
            info.tags.includes("attack") ? [{ key: "passive.payHealth", label: "Pay the stamina cost with health", type: "checkbox", default: false }] : [],
        adjustCost: (costs, choices) =>
            choices["passive.payHealth"] ? costs.map((c) => (c.resource === "stamina" ? { ...c, resource: "health" } : c)) : costs,
        rollHook: (builder, info) => {
            if (!info.choices["passive.payHealth"]) return;
            const { value, max } = resources(info.actor).health;
            const missing = Math.round(100 * (1 - value / Math.max(1, max)));
            if (missing > 0) builder.addMultiplier("physical", missing);
        },
    },
};
