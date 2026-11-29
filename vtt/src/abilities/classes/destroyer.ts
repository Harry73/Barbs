/** Destroyer abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { around, burst, cone, statPercent, status, strike, vulnerable } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { weaponCategory } from "../../passives/helpers.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Destroyer/Cleave": {
        attack: strike("4d10"),
        notes: ["Up to 2 different targets. If either dies, deal 8d10 physical damage to the other."],
    },
    "Destroyer/Slam": {
        attack: strike("4d10"),
        target: [
            {
                name: "Physical Vulnerability",
                category: "condition",
                changes: [vulnerable("physical", 10)],
                // 10% + the target's current physical vulnerability, so it compounds with each Slam.
                resolve: (target, spec) => {
                    const current = (target.system as { derived?: { vulnerability: { physical: number } } }).derived?.vulnerability.physical ?? 0;
                    return { ...spec, name: `Physical Vulnerability (+${10 + current}%)`, changes: [vulnerable("physical", 10 + current)], maxStacks: Infinity };
                },
            },
        ],
    },
    "Destroyer/Whirlwind": {
        area: around(5, "all"),
        attack: strike("5d10"),
        notes: ["Targets at full health take double damage (apply twice)."],
    },
    "Destroyer/Mortal Strike": {
        attack: strike("5d10"),
        target: [{ name: "Mortal Strike (armor shred)", category: "condition", resistible: false, changes: [statPercent("ac", -25)] }],
        notes: ["The armor shred happens before damage: apply the effect first, then the damage."],
    },
    "Destroyer/Challenge": {
        area: around(20),
        target: [status("taunted", { duration: "1 minute" })],
        self: (ctx) => [
            {
                category: "buff",
                changes: [statPercent("ac", ctx.scale(10 * ctx.targets.length)), statPercent("magicResist", ctx.scale(10 * ctx.targets.length))],
            },
        ],
        notes: (ctx) => [`+10% AC and MR per enemy taunted (${ctx.targets.length} in range). Adjust if some resist.`],
    },
    "Destroyer/Rampage": {
        area: cone(15, "all"),
        attack: strike("6d10"),
        target: [status("prone")],
    },
    "Destroyer/Execute": {
        attack: strike("6d10"),
        notes: ["Lethality equal to the target's percentage missing health after damage."],
    },
    "Destroyer/Leaping Crush": {
        area: burst(20),
        attack: strike("8d10"),
        target: [status("airborne")],
        notes: ["Dash up to 30 ft (vertically too) to an empty space first; place the area around where you land."],
    },
    "Destroyer/Willbreaker": {
        attack: strike("8d10"),
        target: [
            { name: "Willbreaker", category: "condition", description: "<p>Can't use reactions to dash away from or block your attacks.</p>" },
        ],
    },
};

const RANGED = ["bow", "crossbow", "bullets", "lightThrowing", "heavyThrowing"];

/** Destroyer's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Destroyer/Aggravated Assault": {
        rollHook: (builder, info) => {
            const melee = info.rollType === "physical" && !RANGED.includes(weaponCategory(info.weapon));
            if (melee && info.inflictsCC) builder.addPenetration("physical", 20).addNote("Aggravated Assault: ignores 20% AC and CR.");
        },
    },
};
