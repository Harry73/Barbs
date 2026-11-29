/** A target's Evasion roll against an attack: rolled on Apply (card.ts), shown on the damage message (apply.ts). */

export interface EvasionRoll {
    chance: number;
    threshold: number;
    /** Their Evasion before the attack's accuracy and "reduce Evasion". */
    base: number;
    penalty: number;
    rolls: number[];
    dodged: boolean[];
}

export function describeEvasion(e: EvasionRoll): string {
    const odds = `Evasion ${e.chance}% (needs ${e.threshold}+${e.penalty ? `; ${e.base}% − ${e.penalty}% from the attack` : ""})`;
    if (e.rolls.length === 1) return `${odds}: rolled ${e.rolls[0]}, ${e.dodged[0] ? "dodged" : "didn't dodge"}`;
    return `${odds}: ${e.rolls.map((r, i) => `hit ${i + 1} ${e.dodged[i] ? "dodged" : "landed"} (${r})`).join(", ")}`;
}
