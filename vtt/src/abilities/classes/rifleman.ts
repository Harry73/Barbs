/** Rifleman abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { note, pick, status, strike, vulnerable, yesNo } from "../helpers.ts";
import type { AbilityAutomation, AttackSpec } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Rifleman/Iron Sights": {
        choices: [yesNo("silver", "Silver bullet (+100% crit damage)")],
        self: (ctx) => [
            {
                category: "buff",
                singleUse: true,
                modifiers: [
                    { type: "critChance", rollType: "physical", weapon: "bullets", value: ctx.scale(10) },
                    ...(ctx.choices.silver ? [{ type: "critDamage" as const, rollType: "physical" as const, weapon: "bullets", value: ctx.scale(100) }] : []),
                ],
            },
        ],
    },
    "Rifleman/Bodyshot": {
        choices: [pick("fire", "Fire mode", { primary: "Primary: +3d12, prone or pushed", secondary: "Secondary: +2d12, 10% vulnerability" }), yesNo("silver", "Silver bullet")],
        attack: (ctx): AttackSpec => strike(ctx.choices.fire === "secondary" ? "2d12" : "3d12", { includeWeapon: true }),
        target: (ctx) =>
            ctx.choices.fire === "secondary"
                ? Array.from({ length: ctx.choices.silver ? 2 : 1 }, () => ({
                      name: "Bodyshot (10% physical vulnerability)",
                      category: "condition" as const,
                      maxStacks: 5,
                      changes: [vulnerable("physical", 10)],
                  }))
                : [status("prone")],
        notes: (ctx) =>
            ctx.choices.fire === "secondary"
                ? ["Stacks up to 5 times."]
                : [ctx.choices.silver ? "Silver bullet: the target is knocked prone AND pushed back 10 ft." : "The target chooses: fall prone or be pushed back 10 ft."],
    },
    "Rifleman/Bleeding Bullet": {
        choices: [yesNo("silver", "Silver bullet (2d12 Bleed)")],
        self: (ctx) => [
            {
                category: "buff",
                singleUse: true,
                modifiers: [note(`inflict a ${ctx.choices.silver ? "2d12" : "1d12"} Bleed`, { rollType: "physical", weapon: "bullets" })],
            },
        ],
    },
    "Rifleman/Burst Fire": {
        choices: [pick("fire", "Fire mode", { primary: "Primary: 3 shots, +d12 each", secondary: "Secondary: one shot, 3d12, triple on-hit effects" })],
        attack: (ctx) =>
            ctx.choices.fire === "secondary" ? strike("3d12", { scaling: "none" }) : strike("1d12", { includeWeapon: true, hits: 3 }),
        notes: (ctx) =>
            ctx.choices.fire === "secondary"
                ? ["On-hit effects have tripled effectiveness (not automated)."]
                : ["Up to 3 targets. If the first shot is a silver bullet, the others gain its properties."],
    },
};

/** Rifleman's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Rifleman/Silver Bullet": {
        states: [
            {
                key: "property",
                label: "Silver bullet property",
                options: { none: "None", ac: "Ignores AC", mr: "Ignores MR", miss: "Can't miss", die: "Extra damage die" },
                default: "none",
            },
        ],
        notes: ["Choose a chambered bullet at the start of your turn; it becomes a silver bullet with the chosen property."],
    },
};
