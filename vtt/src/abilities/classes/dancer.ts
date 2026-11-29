/** Dancer abilities. See ../catalog.ts for conventions. */
import { pick, stat, status, weaken, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { CONDITION_CHOICES } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Dancer/Foxtrot": {
        choices: [yesNo("combo", "Last Move Action included a Step 2 dance (-10 stamina)")],
        cost: (ctx) => ({ resource: "stamina", amount: ctx.choices.combo ? 0 : 10 }),
        self: (ctx) => [{ category: "buff", maxStacks: 4, changes: [stat("evasion", ctx.scale(10)), stat("magicResist", ctx.scale(10))] }],
    },
    "Dancer/Belly Dance": {
        choices: [yesNo("combo", "Last Move Action included a Step 3 dance (-10 stamina)")],
        cost: (ctx) => ({ resource: "stamina", amount: ctx.choices.combo ? 0 : 10 }),
        target: [weaken(10, { name: "Belly Dance (10% Weaken)", statuses: [], maxStacks: 4, duration: "1 minute" })],
    },
    "Dancer/Moonwalk": {
        choices: [yesNo("combo", "Last Move Action included a Step 3 dance (-15 stamina)")],
        cost: (ctx) => ({ resource: "stamina", amount: ctx.choices.combo ? 0 : 15 }),
        self: (ctx) => [{ category: "buff", maxStacks: 4, changes: [stat("speed", ctx.scale(10))] }],
    },
    "Dancer/Waltz": {
        choices: [yesNo("combo", "Last Move Action included a Step 2 dance (-15 stamina)")],
        cost: (ctx) => ({ resource: "stamina", amount: ctx.choices.combo ? 0 : 15 }),
        heal: { formula: "3d10" },
        target: [{ name: "Waltz", category: "buff", cleanse: ["poisoned", "bleeding", "burned"] }],
    },
    "Dancer/Ballet": {
        cost: (ctx) => ({ resource: "stamina", amount: ctx.choices.combo ? 0 : 20 }),
        // +10% CR, and another +10% against one condition of your choice.
        choices: [yesNo("combo", "Last Move Action included a Step 1 dance (-20 stamina)"), pick("condition", "Extra CR against", CONDITION_CHOICES)],
        self: (ctx) => [
            {
                category: "buff",
                maxStacks: 2,
                changes: [stat("conditionResist", ctx.scale(10)), { key: `system.conditionResistBonus.${String(ctx.choices.condition)}`, value: ctx.scale(10) }],
            },
        ],
    },
    "Dancer/Jive": {
        choices: [yesNo("combo", "Last Move Action included a Step 2 dance (-20 stamina)")],
        cost: (ctx) => ({ resource: "stamina", amount: ctx.choices.combo ? 0 : 20 }),
        target: [status("confused")],
        notes: ["While Confused this way, you may choose a direction that becomes 3 times as likely when they move or attack."],
    },
    "Dancer/Tango": {
        choices: [
            pick("who", "Cleanse", { self: "Yourself", ally: "Targeted ally (and push them 5 ft)" }),
            pick("condition", "Condition", {
                slowed: "Slowed",
                crippled: "Crippled",
                immobilized: "Immobilized",
                prone: "Prone",
                stunned: "Stunned",
                frozen: "Frozen",
                confused: "Confused",
                fear: "Fear",
                charmed: "Charmed",
                taunted: "Taunted",
                bleeding: "Bleeding",
                burned: "Burned",
                poisoned: "Poisoned",
                paralyzed: "Paralyzed",
            }),
        ],
        self: (ctx) => (ctx.choices.who === "self" ? [{ name: "Tango", category: "", cleanse: [String(ctx.choices.condition)] }] : []),
        target: (ctx) => (ctx.choices.who === "ally" ? [{ name: "Tango", category: "", cleanse: [String(ctx.choices.condition)] }] : []),
        notes: ["Costs 10 less stamina if your last Move Action included a Step 1 dance ability."],
    },
};
