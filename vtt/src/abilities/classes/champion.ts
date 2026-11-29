/** Champion abilities. See ../catalog.ts for conventions. */
import { weaponsFor } from "../../rolls/attack.ts";
import { bleed, blockSpec, pick, status, strike, vulnerable, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { BLOCK_NOTE } from "./shared.ts";

/** "You may reroll any damage dice, taking the higher result": each die is the best of two. */
function bestOfTwo(dice: number, faces: number): string {
    return Array.from({ length: dice }, () => `{1d${faces}, 1d${faces}}kh`).join(" + ");
}

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Champion/Slice and Dice": {
        attack: (ctx) => {
            // The weapon(s) for the chosen hand; dual wielding counts if either is an axe or sword.
            const { weapon, offWeapon } = weaponsFor(ctx.actor, ctx.hand);
            const categories = [weapon, offWeapon].map((w) => (w?.system as unknown as { weapon?: { category?: string } } | undefined)?.weapon?.category);
            const keepHigher = categories.some((c) => ["axe", "longblade"].includes(c ?? ""));
            return strike(keepHigher ? bestOfTwo(5, 10) : "5d10");
        },
        notes: ["With an axe or sword, each die is rolled twice keeping the higher. Otherwise you may reroll dice and must take the second result."],
    },
    "Champion/Precision Strike": {
        attack: strike("5d8", { ignoreAC: true, ignoreMR: true, cannotMiss: true, unblockable: 100 }),
        notes: ["With a fine weapon or unarmed, dash up to 20 ft before or after."],
    },
    "Champion/Disarming Blow": {
        attack: strike("5d6"),
        notes: ["The target is disarmed; kick the item 30 ft. With an improvised weapon, you may pick it up and autoattack with it."],
    },
    "Champion/Skull Bash": {
        attack: strike("6d10"),
        target: [status("stunned", { duration: "end of target's next turn" })],
        notes: ["With a blunt weapon or shield, it also hits enemies adjacent to the target."],
    },
    "Champion/Fan The Hammer": {
        attack: strike("2d8", { hits: 4 }),
        notes: ["Can't be reacted to. With a crossbow or bullet weapon, each hit pushes the target 10 ft."],
    },
    "Champion/Throat Slitter": {
        choices: [
            pick("mode", "Choose", { chance: "+15% crit chance", damage: "+150% crit damage modifier", both: "Both (shortblade only)" }),
        ],
        attack: (ctx) =>
            strike("6d6", {
                critChance: ctx.choices.mode !== "damage" ? 15 : 0,
                critDamage: ctx.choices.mode !== "chance" ? 150 : 0,
            }),
    },
    "Champion/Piercing Blow": {
        // Target the enemy first, then the one within 15 ft behind it: the second takes half, or full damage with a
        // polearm or heavy throwing weapon.
        attack: (ctx) => {
            const { weapon, offWeapon } = weaponsFor(ctx.actor, ctx.hand);
            const categories = [weapon, offWeapon].map((w) => (w?.system as unknown as { weapon?: { category?: string } } | undefined)?.weapon?.category);
            const full = categories.some((c) => ["polearm", "heavyThrowing"].includes(c ?? ""));
            return strike("7d10", full ? {} : { targetScale: (index) => (index === 0 ? 1 : 0.5) });
        },
        notes: ["Target the enemy, then the one within 15 ft behind it (it takes half, or full with a polearm or heavy throwing weapon)."],
    },
    "Champion/Painful Blow": {
        choices: [yesNo("bow", "Made with a bow or light throwing weapon (+50% physical vulnerability)")],
        attack: strike("6d8"),
        target: (ctx) => [
            bleed("2d8"),
            ...(ctx.choices.bow ? [{ name: "Painful Blow (vulnerable)", category: "condition" as const, changes: [vulnerable("physical", 50)] }] : []),
        ],
    },
    "Champion/Arsenal of Power": {
        choices: [
            pick("weapon", "Weapon", {
                axe: "Axe: Bleed half the damage dealt",
                blunt: "Blunt: -speed equal to half the damage",
                longblade: "Longblade: physical vulnerability = half the damage (%)",
                polearm: "Polearm: AC loss = half the damage",
                shield: "Shield: gain AC = half the damage",
                heavyThrowing: "Heavy throwing: no ammunition used",
            }),
        ],
        attack: strike("8d10"),
        notes: (ctx) => [
            `${String(ctx.choices.weapon)} effect lasts 1 minute; use the damage actually dealt (not automated).`,
            "You may concentrate to repeat it once per turn as a free action with a new selection, until you exhaust the list.",
        ],
    },
    "Champion/Arsenal of Finesse": {
        choices: [
            pick("weapon", "Weapon", {
                bow: "Bow: evasion loss = half the damage (%)",
                crossbow: "Crossbow: push = half the damage (ft)",
                bullets: "Bullets: stun chance = half the damage (%)",
                fine: "Fine: dash = half the damage (ft)",
                unarmed: "Unarmed: combo chance = 10% of the damage",
                lightThrowing: "Light throwing: no ammunition used",
            }),
        ],
        attack: strike("7d10"),
        notes: ["Use the damage actually dealt for the effect (not automated). Concentrate to repeat once per turn, as with Arsenal of Power."],
    },
    "Champion/Parry and Draw": {
        self: [blockSpec("Parry and Draw", 100)],
        notes: ["Then you may swap weapons in both hands.", BLOCK_NOTE],
    },
};
