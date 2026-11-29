/**
 * What a creature has done this turn, for "if you haven't cast an attack spell this turn" conditions. Every attack it
 * makes adds the roll's facts (`ability:tag:spell`, `weapon:bow`, `area:line`...), read back as
 * `self:this-turn:<fact>`; the list is cleared when its turn starts, and when combat starts or ends. Only attacks
 * count (they're what fire the "You attack" trigger event), and only in a started combat, where turns mean something.
 *
 * It's the union over the turn's attacks, so `self:this-turn:ability:tag:spell, self:this-turn:area:line` can be true
 * from two different attacks.
 */
import { SYSTEM_ID } from "../config.ts";

const FLAG = "turnFacts";

/** Facts about the creature or its targets, and item ids, aren't about what was done. */
const NOT_ACTIONS = /^(self|target|attacker|item|ammo):|^in-combat$/;

export function turnFacts(actor: Actor.Implementation | null | undefined): string[] {
    const stored = actor?.getFlag(SYSTEM_ID as never, FLAG as never) as unknown;
    return Array.isArray(stored) ? (stored as string[]) : [];
}

export async function recordTurnFacts(actor: Actor.Implementation, options: Iterable<string>): Promise<void> {
    if (!actor.isOwner) return;
    // Any started combat it's in, not just the one on the scene being viewed.
    const fighting = (game.combats?.contents ?? []).some((c) => c.started && c.combatants.some((x) => x.actor?.id === actor.id));
    if (!fighting) return;
    const have = new Set(turnFacts(actor));
    const before = have.size;
    for (const option of options) if (!NOT_ACTIONS.test(option)) have.add(option);
    if (have.size !== before) await actor.setFlag(SYSTEM_ID as never, FLAG as never, [...have] as never);
}

export async function clearTurnFacts(actor: Actor.Implementation | null | undefined): Promise<void> {
    if (actor && turnFacts(actor).length) await actor.unsetFlag(SYSTEM_ID as never, FLAG as never);
}
