/** Inventor abilities. See ../catalog.ts for conventions. */
import { around, pick, spell, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { aura } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Inventor/Burner Bot": {
        choices: [pick("component", "Modular Component", { oil: "Oil-augmented attacks (+2d10 fire)", explode: "Explodes on death (4d10 fire, 10 ft)" })],
        summon: (ctx) => ({
            name: "Burner Bot",
            img: "icons/creatures/magical/construct-golem-robot-blue.webp",
            stats: { health: 25, speed: 25 },
            description: ctx.choices.component === "explode" ? "Explodes on death: 4d10 fire magic damage to all enemies within 10 ft." : "Consumes half a liter of oil per attack for +2d10 fire.",
            actions: [
                { name: ctx.choices.component === "explode" ? "Attack" : "Oil Attack", action: "Major Action", description: "Melee attack for 4d6 physical damage." },
                ...(ctx.choices.component === "explode" ? [{ name: "Explode", description: "4d10 fire magic damage to all enemies within 10 ft." }] : []),
            ],
        }),
        summonActions: {
            Attack: { attack: strike("4d6", { scaling: "none" }) },
            "Oil Attack": {
                attack: { rollType: "physical", scaling: "none", damage: [{ formula: "4d6", type: "physical" }, { formula: "2d10", type: "fire" }] },
            },
            Explode: { area: around(10), attack: spell("4d10", "fire", { scaling: "none" }) },
        },
    },
    "Inventor/Potion Puppet": {
        choices: [pick("component", "Modular Component", { aura: "30 ft aura: allies +30% Item Efficiency", explode: "Explodes on death sharing its potion" })],
        summon: (ctx) => ({
            name: "Potion Puppet",
            img: "icons/consumables/potions/bottle-round-corked-red.webp",
            stats: { health: 20, speed: 25 },
            effects: ctx.choices.component === "aura" ? [aura("30 ft aura: allies have 30% Item Efficiency.")] : [],
            description: "Holds one potion from your inventory and uses it on an ally within 30 ft when ordered." + (ctx.choices.component === "explode" ? " Explodes on death, giving its potion's effect to allies within 10 ft." : ""),
        }),
    },
};
