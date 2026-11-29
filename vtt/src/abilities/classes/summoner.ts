/** Summoner abilities. See ../catalog.ts for conventions. */
import { around, cone, poison, spell, square, status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { aura, immune } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Summoner/Summon Unseen Servant": {
        summon: {
            name: "Unseen Servant",
            img: "icons/magic/perception/silhouette-stealth-shadow.webp",
            stats: { health: 1, speed: 30 },
            effects: [status("invisible", { resistible: false })],
            description:
                "Naturally invisible. Uses tools and makes Athletics, Gathering, Item Use, Observation, Stealth, and Transportation checks at +25.",
        },
    },
    "Summoner/Summon Batusan Golem": {
        summon: {
            name: "Batusan Golem",
            img: "icons/creatures/magical/construct-stone-earth-gray.webp",
            stats: { health: 60, speed: 30, ac: 30, magicResist: 50, conditionResist: 40 },
            effects: [aura("20 ft aura: allies' AC increased by 30%.")],
            actions: [
                { name: "Slam", action: "Major Action", description: "Melee multi-target attack, knocking enemies back 20 ft away from you." },
                { name: "Guard", action: "Reaction", description: "Block one attack or AOE hit on you." },
            ],
        },
        summonActions: {
            Slam: { area: around(5), notes: ["The rulebook doesn't give its damage. Knock targets back 20 ft from the summoner."] },
            Guard: { notes: ["Block one attack or AOE hit on the summoner."] },
        },
    },
    "Summoner/Summon Ascarion Beast": {
        summon: {
            name: "Ascarion Beast",
            img: "icons/creatures/mammals/beast-horned-scaled-glowing-orange.webp",
            stats: { health: 30, speed: 40, ac: 10, evasion: 20, magicResist: 20, conditionResist: 20 },
            effects: [aura("20 ft aura: allies' attacks ignore 20% of their targets' CR.")],
            actions: [{ name: "Bite", action: "Major Action", description: "4d6 physical damage, On Hit: inflict 2d6 Poison." }],
        },
        summonActions: { Bite: { attack: strike("4d6", { scaling: "none" }), target: [poison("2d6")] } },
    },
    "Summoner/Summon Estian Wayfinder": {
        summon: {
            name: "Estian Wayfinder",
            img: "icons/magic/perception/eye-ringed-glow-angry-small-teal.webp",
            stats: { health: 30, speed: 150, evasion: 100, conditionResist: 50 },
            effects: [
                aura(
                    "150 ft aura: allies, mounts, and vehicles have doubled Move Speed; allies have +30 to Psionics: Defense; allies can't be charmed, Feared, Confused, or put to Sleep.",
                ),
            ],
            description: "A guide to nearly any location on a plane that isn't a well-kept secret.",
        },
    },
    "Summoner/Summon Noxian Seraph": {
        summon: {
            name: "Noxian Seraph",
            img: "icons/magic/holy/angel-winged-humanoid-blue.webp",
            stats: { health: 50, speed: 40, ac: 10, magicResist: 50, conditionResist: 70 },
            effects: [aura("20 ft aura: allies' MR increased by 30%.")],
            actions: [
                { name: "Heal", action: "Major Action", description: "Heal its summoner for 5d10." },
                { name: "Cleanse", action: "Minor Action", description: "Cleanse 1 random condition on its summoner." },
            ],
        },
        summonActions: { Heal: { heal: { formula: "5d10" } }, Cleanse: { notes: ["Cleanse 1 random condition on the summoner."] } },
    },
    "Summoner/Summon Asiok Dracolord": {
        summon: {
            name: "Asiok Dracolord",
            img: "icons/creatures/reptiles/dragon-horned-blue.webp",
            stats: { health: 50, speed: 40, ac: 40, magicResist: 30, conditionResist: 30 },
            effects: [aura("20 ft aura: allies' damage increased by 30%.")],
            actions: [{ name: "Firebreath", action: "Major Action", description: "6d10 fire magic damage in a 30 ft cone. Double damage to constructs and buildings." }],
        },
        summonActions: { Firebreath: { area: cone(30), attack: spell("6d10", "fire", { scaling: "none" }) } },
    },
    "Summoner/Summon Xat'hul Charmspirit": {
        summon: {
            name: "Xat'hul Charmspirit",
            img: "icons/magic/nature/wolf-paw-glow-large-green.webp",
            stats: { health: 10, speed: 60 },
            effects: [aura("5 ft aura: allies +25 to Artistry and Interaction checks, +10% Health Regeneration, and automatically stabilize if downed.")],
            description: "Imprints on a humanoid of your choice, granting a random benefit, and senses sources of mana within 1 mile.",
        },
    },
    "Summoner/Summon Vilyrian Spellmaster": {
        summon: {
            name: "Vilyrian Spellmaster",
            img: "icons/magic/symbols/runes-star-pentagon-blue.webp",
            stats: { health: 40, speed: 30, magicResist: 70, conditionResist: 20 },
            effects: [aura("20 ft aura: allies' CR increased by 20%.")],
            actions: [
                { name: "Dispel", action: "Major Action", description: "Dispel a non-allied magical field or effect it's adjacent to or inside of." },
                { name: "Counterspell", action: "Reaction", description: "Counter an enemy spell cast within 50 ft." },
            ],
        },
        summonActions: { Dispel: { notes: ["Dispel an adjacent non-allied field or effect."] }, Counterspell: { notes: ["Counter the triggering spell."] } },
    },
    "Summoner/Summon Throatslitter Demon": {
        summon: {
            name: "Throatslitter Demon",
            img: "icons/creatures/unholy/demon-horned-winged-laughing.webp",
            stats: { health: 50, speed: 50, evasion: 70, magicResist: 20, critChance: 50 },
            effects: [
                {
                    name: "Killer",
                    category: "",
                    modifiers: [
                        { type: "penetration", rollType: "physical", damageType: "physical", value: 100 },
                        { type: "critDamage", rollType: "physical", value: 100 },
                    ],
                },
                aura("20 ft aura: allies' crit chance +15%."),
            ],
            actions: [
                { name: "Slash", action: "Major Action", description: "Melee attack for 6d6 physical damage." },
                { name: "Sneak", action: "Minor Action", description: "Sneak check at +20." },
            ],
        },
        summonActions: { Slash: { attack: strike("6d6", { scaling: "none" }) }, Sneak: { notes: ["Sneak check with a +20 bonus."] } },
    },
    "Summoner/Summon Watcher": {
        summon: {
            name: "Watcher",
            img: "icons/magic/perception/eye-tendrils-web-purple.webp",
            stats: { health: 1 },
            effects: [immune(["all"], "Immune to all damage and conditions")],
            description:
                "Guards everything within 100 ft with true sight through walls; telepathically reports to you, blocks scrying and teleportation, and can phase the area into a pocket realm for 1 hour. Allies resting under its guard get +30% regeneration (short rest) or prophetic dreams (long rest).",
        },
    },
    "Summoner/Summon Warpwurm": {
        summon: {
            name: "Warpwurm",
            img: "icons/creatures/tentacles/tentacle-eyes-yellow-pink.webp",
            stats: { health: 50 },
            effects: [aura("20 ft aura: allies are spatially locked to this plane and can't be banished or teleported.")],
            actions: [
                { name: "Portals", action: "Major Action", description: "Create up to 2 linked portals in empty spaces within 100 ft." },
                { name: "Rescue", action: "Reaction", description: "Teleport an ally out of danger." },
            ],
        },
        summonActions: { Portals: { notes: ["Create up to 2 linked portals within 100 ft."] }, Rescue: { notes: ["Teleport an ally out of danger."] } },
    },
    "Summoner/Summon Siretsu Leviathan": {
        summon: {
            name: "Siretsu Leviathan",
            img: "icons/creatures/fish/deepsea-creature-glowing-blue.webp",
            size: 4,
            stats: { health: 200, speed: 100, ac: 50, magicResist: 50, conditionResist: 50 },
            effects: [aura("100 ft aura: drains 30 stamina and 30 mana from each enemy.")],
            actions: [
                { name: "Tidal Waves", action: "Major Action", description: "10d10 water magic damage in a 45 ft square within 100 ft." },
                { name: "Devour", action: "Minor Action", description: "Grapple up to 4 enemies, or devour grappled ones for 10d10 physical and banish them to Siretsu." },
            ],
        },
        summonActions: {
            "Tidal Waves": { area: square(45), attack: spell("10d10", "water", { scaling: "none" }) },
            Devour: { attack: strike("10d10", { scaling: "none" }), notes: ["Only against grappled enemies; they're banished to Siretsu."] },
        },
    },
};
