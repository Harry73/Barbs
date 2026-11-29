/** Warlord abilities and passive. See ../catalog.ts for conventions. */
import { RANGED_WEAPONS } from "../../config.ts";
import type { PassiveAutomation } from "../../passives/types.ts";
import { status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { weaponCategory } from "../../passives/helpers.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Warlord/Pivot and Slash": { attack: strike("4d10"), notes: ["You may dash up to 5 ft before or after."] },
    "Warlord/Advancing Fire": { attack: strike("4d10"), notes: ["You may dash up to 15 ft toward the target if the attack doesn't miss."] },
    "Warlord/Knock Aside": { attack: strike("5d10"), notes: ["Push the target 10 ft in any direction except toward you."] },
    "Warlord/Hookshot": { attack: strike("5d10"), notes: ["Pull the target 20 ft toward you."] },
    "Warlord/Crippling Blow": {
        attack: strike("5d10"),
        target: [status("crippled")],
        notes: ["Their move speed is 0 for the rest of the turn."],
    },
    "Warlord/Stopping Shot": {
        attack: strike("5d10"),
        target: [status("crippled")],
        notes: ["Their move speed is 0 for the rest of the turn."],
    },
};

/** Warlord's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Warlord/Calculated Aggression": {
        resources: [
            { key: "ranged", label: "Next ranged attack empowered", max: 1, resetOn: ["combatEnd"] },
            { key: "melee", label: "Next melee attack empowered", max: 1, resetOn: ["combatEnd"] },
        ],
        // Physical weapon damage of one kind empowers the next attack of the other kind (+50% physical).
        rollHook: (builder, info, p) => {
            const category = weaponCategory(info.weapon);
            if (info.rollType !== "physical" || !category) return;
            const ranged = RANGED_WEAPONS.includes(category);
            const spend = ranged ? "ranged" : "melee";
            const earn = ranged ? "melee" : "ranged";
            if (p.resource(spend)) {
                builder.addMultiplier("physical", 50);
                builder.queueResource(spend, { set: 0 });
            }
            if (!p.resource(earn)) {
                builder.queueResource(earn, { set: 1 });
                builder.addNote(`Calculated Aggression: if this deals physical damage, your next ${earn} attack is empowered (+50%).`);
            }
        },
        notes: ["Triggers at most once per turn. If the attack misses, undo its card (or clear the counter) so nothing is empowered."],
    },
};
