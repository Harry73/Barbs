/**
 * Vastwood Knight's Vastwood Sovereignty: "you may reroll any rolled dice once and take the better result; your skill
 * checks' modifiers are ignored if negative and 50% increased if positive; your abilities' damage dice upgrade by one
 * dice size, up to a limit of d20... you may activate this passive as a major action to gain its benefits for an
 * hour, and you may do this once per short rest."
 *
 * Activating it puts a "Vastwood Sovereignty" effect on the knight for an hour; the benefits follow that effect. (The
 * forest/court part, where it's simply on, is left to the table: activate it there too.)
 */
export const SOVEREIGNTY = "Vastwood Sovereignty";

export function hasSovereignty(actor: Actor.Implementation | null | undefined): boolean {
    return !!actor?.effects.some((e) => e.active && e.name === SOVEREIGNTY);
}

/** A skill check's modifier under Sovereignty: 0 if negative, 50% more (rounded down) if positive. */
export function sovereignModifier(modifier: number): number {
    return modifier < 0 ? 0 : Math.floor(modifier * 1.5);
}
