/** Abjurer abilities. See ../catalog.ts for conventions. */
import { stat, statPercent, weaken } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { RITUAL } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Abjurer/Shield": {
        target: (ctx) => [
            {
                category: "buff",
                duration: "start of target's next turn",
                changes: [stat("ac", ctx.scale(10)), stat("magicResist", ctx.scale(10))],
            },
        ],
        notes: ["Block one attack on yourself or an ally in range."],
    },
    "Abjurer/Weak": {
        target: [
            weaken(20, {
                // 20% Weaken, or 10% if they're already weakened. Weakened doesn't stack; the new one replaces it.
                resolve: (target) => weaken(target.statuses.has("weakened") ? 10 : 20),
            }),
        ],
    },
    "Abjurer/Stoneskin": {
        choices: [RITUAL],
        target: (ctx) => [
            {
                category: "buff",
                duration: { normal: "1 minute", minor: "1 hour", major: "6 hours" }[String(ctx.choices.ritual)] ?? "1 minute",
                changes: [statPercent("ac", ctx.scale(30)), statPercent("magicResist", ctx.scale(30))],
            },
        ],
        notes: ["Up to 5 targets."],
    },
};
