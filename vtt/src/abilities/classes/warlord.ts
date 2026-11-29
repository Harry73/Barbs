/** Warlord abilities. See ../catalog.ts for conventions. */
import { status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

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
