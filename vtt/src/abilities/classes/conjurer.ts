/** Conjurer abilities. See ../catalog.ts for conventions. */
import { pick, square, status } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Conjurer/Web": {
        choices: [pick("mode", "Choose", { attach: "Attach a target to a surface", immobilize: "Immobilize a target" })],
        target: (ctx) =>
            ctx.choices.mode === "immobilize"
                ? [status("immobilized", { duration: "end of target's next turn" })]
                : [{ name: "Web (attached)", category: "buff", duration: "start of your next turn", description: "<p>Can't fall or be pushed further from the surface.</p>" }],
    },
    "Conjurer/Fog": {
        // Enemies are Blinded while they're in the fog; you and your allies see through it.
        area: {
            ...square(35, "enemies"),
            zone: {
                events: ["tokenEnter", "tokenExit", "tokenTurnStart"],
                effect: status("blind", { name: "Fog", duration: "Endless", resistible: false }),
                whileInside: true,
                duration: "end of your next turn",
            },
        },
        notes: ["If it would end, you may recast it as a free reaction."],
    },
    "Conjurer/Self Defense Turret": {
        summon: {
            name: "SDF Totem",
            img: "icons/magic/defensive/shield-barrier-glowing-blue.webp",
            stats: { health: 100 },
            effects: [
                {
                    name: "Retaliation",
                    category: "",
                    triggers: [{ event: "wouldTakeDamage", conditions: "attacked", action: "reflect", value: 200 }],
                    description: "<p>Deals twice the damage it takes, of the same types, back at the attacker.</p>",
                },
            ],
            description: "When it takes damage, it deals twice as much damage of the same type back at the attacker. While within 50 ft, you may use your reaction to redirect an attack on you or an ally to it.",
        },
    },
};
