/** Helpers more than one class's abilities use. See ../catalog.ts for conventions. */
import type { DamageType } from "../../config.ts";
import { blockSpec, pick, vulnerable } from "../helpers.ts";
import type { EffectSpec } from "../types.ts";

export const WHO = pick("who", "Block for", { self: "Yourself", ally: "Targeted ally" });

/** A block on yourself or on the targeted ally, by the WHO choice. */
export const blockFor = (name: string, percent: (ctx: { buffs: number }) => number) => ({
    choices: [WHO],
    self: (ctx: { choices: Record<string, unknown>; buffs: number }) => (ctx.choices.who === "ally" ? [] : [blockSpec(name, percent(ctx))]),
    target: (ctx: { choices: Record<string, unknown>; buffs: number }) => (ctx.choices.who === "ally" ? [blockSpec(name, percent(ctx))] : []),
});

export const BLOCK_NOTE = "Cast before the attack's damage is applied; applying it uses the block up.";

export const RITUAL = pick("ritual", "Casting", { normal: "Normal", minor: "Minor ritual (1 minute)", major: "Major ritual (10 minutes)" });

/** Conditions for "+CR against a condition of your choice". */
export const CONDITION_CHOICES: Record<string, string> = {
    slowed: "Slowed", crippled: "Crippled", immobilized: "Immobilized", prone: "Prone", stunned: "Stunned", frozen: "Frozen",
    confused: "Confused", fear: "Fear", charmed: "Charmed", taunted: "Taunted", blind: "Blinded", silenced: "Silenced",
    sleeping: "Sleeping", paralyzed: "Paralyzed", poisoned: "Poisoned", bleeding: "Bleeding", burned: "Burned", cursed: "Cursed",
};

export const immune = (types: ("all" | "magic" | DamageType)[], name = "Immunities"): EffectSpec => ({
    name,
    category: "",
    changes: types.map((t) => vulnerable(t, -100)),
});

export const aura = (text: string): EffectSpec => ({ name: "Aura", category: "", description: `<p>${text}</p>` });
