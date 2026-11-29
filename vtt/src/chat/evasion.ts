/** Defense rolls against an attack: Evasion (card.ts, on Apply) and Condition Resist (apply.ts), shown on the messages. */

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

/** A target's Condition Resist roll against one condition: an icon or chip on the message, the roll on hover. */
export interface ResistRoll {
    chance: number;
    threshold: number;
    /** How much the attack lowered it ("reduce CR"). */
    penalty: number;
    roll: number;
    resisted: boolean;
}

export function describeResist(r: ResistRoll, name: string): string {
    return `Condition Resist vs ${name} ${r.chance}% (needs ${r.threshold}+${r.penalty ? `; ${r.penalty}% lowered by the attack` : ""}): rolled ${r.roll}, ${r.resisted ? "resisted" : "failed"}`;
}
