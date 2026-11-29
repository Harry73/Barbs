/** Golem Master abilities. See ../catalog.ts for conventions. */
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Golem Master/Golem Mage": {
        summon: { name: "Golem Mage", img: "icons/creatures/magical/construct-stone-earth-gray.webp", stats: { health: 100, mana: 50, speed: 30 }, description: "Equips 1 armor, 1 accessory, and 1 magic focus. Learns magical abilities from others (1 minute each)." },
    },
    "Golem Master/Golem Soldier": {
        summon: { name: "Golem Soldier", img: "icons/creatures/magical/construct-iron-stomping-yellow.webp", stats: { health: 100, stamina: 50, speed: 30 }, description: "Equips 1 armor, 1 accessory, and 1 weapon. Learns physical abilities from others (1 minute each)." },
    },
    "Golem Master/Golem Scholar": {
        summon: { name: "Golem Scholar", img: "icons/creatures/magical/construct-stone-earth-gray.webp", stats: { health: 50, mana: 100, speed: 30 }, description: "Alchemy, Artistry, Elements, Knowledge, Magic, and Psionics checks at +25." },
    },
    "Golem Master/Golem Sapper": {
        summon: { name: "Golem Sapper", img: "icons/creatures/magical/construct-iron-stomping-yellow.webp", stats: { health: 50, stamina: 100, speed: 30 }, description: "Armor, Athletics, Beast Mastery, Combat, Item Use, and Weapons checks at +25." },
    },
};
