/** Arcanist abilities. See ../catalog.ts for conventions. */
import type { DamageType } from "../../config.ts";
import { cone, count, damageIncrease, elementChoice, pick, spell, square, vulnerable } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Arcanist/Magic Primer": {
        self: (ctx) => [
            {
                category: "buff",
                singleUse: true,
                modifiers: [
                    damageIncrease(ctx.scale(30), { rollType: "magic" }),
                    { type: "canCrit", rollType: "magic", value: 1 },
                ],
            },
        ],
        notes: ["Applies to your next spell attack."],
    },
    "Arcanist/Magic Bomb": {
        choices: [elementChoice(), pick("shape", "Shape", { cube: "25 ft cube", cross: "45 ft cross" })],
        area: (ctx) => (ctx.choices.shape === "cross" ? null : square(25)),
        attack: (ctx) => spell("4d12", ctx.choices.element as DamageType),
        notes: (ctx) => (ctx.choices.shape === "cross" ? ["Cross shapes aren't placeable yet: target the tokens in the cross yourself."] : []),
    },
    "Arcanist/Magic Dart": {
        choices: [elementChoice()],
        attack: (ctx) => spell("1d12", ctx.choices.element as DamageType, { hits: 3 }),
        notes: [
            "Three darts. Divide them among up to 3 enemies: Apply applies all 3 to each target, so split them by hand. Each dart may be a different element (pick one here).",
        ],
    },
    "Arcanist/Magic Ray": {
        choices: [elementChoice()],
        area: cone(70),
        attack: (ctx) => spell("4d12", ctx.choices.element as DamageType),
        target: [{ name: "Magic Ray (10% magic vulnerability)", category: "condition", changes: [vulnerable("magic", 10)] }],
    },
    "Arcanist/Magic Sear": {
        choices: [elementChoice()],
        attack: (ctx) => spell("3d12", ctx.choices.element as DamageType),
        target: (ctx) => [
            {
                name: "Magic Sear",
                category: "condition",
                dot: { formula: "1d12", type: ctx.choices.element as DamageType },
            },
        ],
    },
    "Arcanist/Force Spike": {
        choices: [count("mana", "Mana spent on the countered spell")],
        // TODO: double-check with the rulebook author that "loses health" ignores AC/MR.
        attack: (ctx) => ({ rollType: "magic", damage: [{ formula: String(Number(ctx.choices.mana) || 0), type: "dark" }], scaling: "none", trueDamage: true }),
        notes: ["Counter the triggering spell; its caster loses that much health (apply to them)."],
    },
};
