/** Evangelist abilities. See ../catalog.ts for conventions. */
import { cone, pick, square, status, weaken, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Evangelist/Krystalline Basileia": {
        choices: [
            pick("mode", "Choose", { effects: "Two effects", ice: "+4d8 ice instead", dark: "+3d10 dark instead" }),
            pick("first", "First effect", { frozen: "Frozen", slowed: "Slowed", blind: "Blinded", curses: "2 curses" }),
            pick("second", "Second effect", { slowed: "Slowed", frozen: "Frozen", blind: "Blinded", curses: "2 curses" }),
        ],
        area: square(65),
        attack: (ctx) => ({
            rollType: "magic",
            damage: [
                { formula: ctx.choices.mode === "ice" ? "6d8 + 4d8" : "6d8", type: "ice" },
                { formula: ctx.choices.mode === "dark" ? "5d10 + 3d10" : "5d10", type: "dark" },
            ],
        }),
        target: (ctx) => {
            if (ctx.choices.mode !== "effects") return [];
            const picked = [...new Set([String(ctx.choices.first), String(ctx.choices.second)])];
            return picked.flatMap((p) => (p === "curses" ? [status("cursed"), status("cursed")] : [status(p, { duration: "1 minute" })]));
        },
        notes: ["Released from Magia Erebea after 2+ turns absorbed: pick 3 effects, or +6d8 ice / +5d10 dark (not automated)."],
    },
    "Evangelist/Iaculatio Orcus": {
        choices: [yesNo("released", "Released from Magia Erebea after 2+ turns (doubled ranges)")],
        area: (ctx) => cone(ctx.choices.released ? 120 : 60),
        attack: (ctx) => {
            const k = ctx.choices.released ? 2 : 1;
            const band = (within: number, ice: string, dark: string) => ({
                within: within * k,
                damage: [
                    { formula: ice, type: "ice" as const },
                    { formula: dark, type: "dark" as const },
                ],
            });
            return {
                rollType: "magic",
                damage: [],
                tiers: [band(10, "4d8", "12d10"), band(20, "6d8", "10d10"), band(40, "8d8", "8d10"), band(50, "10d8", "6d10"), band(60, "12d8", "4d10")],
            };
        },
        target: (ctx) => {
            const k = ctx.choices.released ? 2 : 1;
            return [
                weaken(30, { beyond: 10 * k, within: 20 * k }),
                status("slowed", { beyond: 40 * k, within: 50 * k }),
                status("frozen", { beyond: 50 * k, within: 60 * k }),
            ];
        },
        notes: (ctx) => [`Targets within ${ctx.choices.released ? 20 : 10} ft: the attack has 30% Lethality.`],
    },
};
