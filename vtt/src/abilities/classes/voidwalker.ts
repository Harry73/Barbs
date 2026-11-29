/** Voidwalker abilities. See ../catalog.ts for conventions. */
import { around, onHitStatus, status } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Voidwalker/Veil of Darkness": {
        area: around(60, "allies"),
        target: [
            status("hidden", {
                name: "Veil of Darkness",
                modifiers: [onHitStatus("blind")],
                description: "<p>Hidden; ignores traps and difficult terrain; attacks inflict Blind on hit.</p>",
            }),
        ],
        notes: ["Allies in touch range also cleanse 1 condition of their choice."],
    },
};
