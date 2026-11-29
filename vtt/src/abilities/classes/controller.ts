/** Controller abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { action, count, spend, status } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { RITUAL } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Controller/Mass Slow": {
        choices: [count("extra", "Extra 15-mana steps (+4 targets each)")],
        cost: (ctx) => ({ resource: "mana", amount: 25 + 15 * Number(ctx.choices.extra) }),
        target: [status("slowed", { duration: "1 minute" })],
        notes: (ctx) => [`Up to ${4 + 4 * Number(ctx.choices.extra)} targets. Concentration.`],
    },
    "Controller/Hold Person": {
        target: [status("stunned", { duration: "end of your next turn" })],
        // "You may recast this spell while concentrating on it for 10 mana; the duration is extended for an additional
        // round." The Stun is held by the concentration, so extending this extends it.
        self: (ctx) =>
            ctx.choices.concentrate
                ? [
                      {
                          key: "holding",
                          name: "Hold Person (concentrating)",
                          category: "",
                          triggers: action("Recast to extend", "major", [spend(10, "mana"), { action: "extend", value: 1 }]),
                      },
                  ]
                : [],
    },
    "Controller/Baneful Curse": {
        choices: [RITUAL],
        target: (ctx) => [
            {
                name: "Baneful Curse",
                category: "condition",
                duration: { normal: "1 hour", minor: "6 hours", major: "24 hours" }[String(ctx.choices.ritual)] ?? "1 hour",
                changes: [{ key: "system.skillBonus", value: -20 }],
            },
        ],
    },
};

/** Controller's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Controller/Internalized Oppression": {
        extraTargets: (info) => (info.tags.includes("control") ? [status("oppression", { resistible: false })] : []),
        notes: ["Your spells against targets with Oppression have 30% increased effectiveness per stack (not automated)."],
    },
};
