/** Archaeomancer abilities. See ../catalog.ts for conventions. */
import { pick } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Archaeomancer/Skill Boost": {
        choices: [pick("mode", "Choose", { group: "Up to 5 targets: +20 to all skill checks", single: "One target: +40 to all skill checks" })],
        target: (ctx) => [{ category: "buff", changes: [{ key: "system.skillBonus", value: ctx.scale(ctx.choices.mode === "single" ? 40 : 20) }] }],
    },
};
