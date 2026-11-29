/**
 * Run target-side actions on a client that's allowed to modify the target.
 *
 * Roll20 got this for free because everything ran on the server. In Foundry, a player who heals an ally or
 * damages a monster usually doesn't own that actor, so the request is relayed to the active GM's client.
 *
 * Trust model: this is a table of friends. The GM's client does whatever a relayed request asks, and nothing checks
 * that the requesting user could have done it themselves (it trusts the request, including the UUIDs and the
 * "attack" claims in it), so a player's modified client could change any actor, delete any effect, or undo any
 * message. The checks in the UI (who sees an undo button, who owns what) are for convenience, not security. Don't
 * run this system anywhere you wouldn't trust every player's browser.
 */
import { SYSTEM_ID } from "./config.ts";
import type { DamageKey } from "./rules/damage-math.ts";
import type { AttackContext } from "./effects/incoming.ts";
import type { EvasionRoll } from "./chat/evasion.ts";
import { getUndo, performUndo } from "./chat/undo.ts";
import {
    applyDamageToActor,
    applyEffectToActor,
    applyHealingToActor,
    applyHit,
    applyResourceChangeToActor,
    applyShieldingToActor,
    replaceEffectOnActor,
    type ApplyEffectOptions,
    type DamageFollowUp,
} from "./effects/apply.ts";
import { deleteExisting } from "./documents/delete-existing.ts";

const CHANNEL = `system.${SYSTEM_ID}` as const;

export type Requests = {
    damage: {
        hits: Partial<Record<DamageKey, number>>[];
        penetration: Partial<Record<DamageKey, number>>;
        sourceName?: string;
        scale?: number;
        trueDamage?: boolean;
        unblockableChance?: number;
        acReduction?: number;
        lifesteal?: { percent: number; attackerUuid: string };
        notes?: string[];
        /** The target's Evasion roll against this attack, shown as an icon on the damage message. */
        evasion?: EvasionRoll;
        attackContext?: AttackContext;
        /**
         * Whether this is an attack, which can be blocked and starts the defender's on-hit reactions. Retaliation,
         * redirected and reflected damage, and zone damage aren't.
         */
        attack: boolean;
        /** For damage dealt by a trigger: how deep the trigger chain is. */
        triggerDepth?: number;
        /** Who dealt it, when there's no attack context (trigger damage). */
        attackerUuid?: string;
    };
    shielding: { amount: number; sourceName?: string };
    cleanse: { statuses: string[] };
    resource: { resource: "stamina" | "mana"; delta: number; sourceName?: string };
    healing: { amount: number; sourceName?: string };
    effect: { data: Record<string, unknown>; options: ApplyEffectOptions };
    /** Swap one of the actor's effects for a rebuilt one (Power Spike), with a message to undo it. */
    replaceEffect: { effectId: string; data: Record<string, unknown>; text: string };
    /** One target's whole hit from a card's Apply: its damage and the conditions, as one message (see applyHit). */
    hit: {
        damages: Requests["damage"][];
        effects: { data: Record<string, unknown>; options: ApplyEffectOptions }[];
        sourceName?: string;
        /** The ability reacts to what landed (see DamageFollowUp). */
        followUp?: DamageFollowUp;
    };
};
type RequestType = keyof Requests;

interface SocketMessage<T extends RequestType = RequestType> {
    type: T;
    actorUuid: string;
    payload: Requests[T];
}

interface UndoSocketMessage {
    type: "undo";
    messageId: string;
}

interface GMSocketMessage {
    type: "summon" | "dismiss" | "deleteEffect" | "createRegion" | "extendConcentration";
    payload: unknown;
}

/** Run something only the GM can do (creating or deleting actors), here if we're the GM, else on their client. */
export async function requestGM(type: GMSocketMessage["type"], payload: unknown): Promise<void> {
    if (game.user?.isGM) return performGM({ type, payload });
    if (!game.users?.activeGM) {
        ui.notifications?.warn("A GM must be online for that.");
        return;
    }
    game.socket?.emit(CHANNEL, { type, payload } satisfies GMSocketMessage);
}

async function performGM(message: GMSocketMessage): Promise<void> {
    const { createSummon, dismissSummon } = await import("./summons.ts");
    if (message.type === "summon") await createSummon(message.payload as never);
    if (message.type === "dismiss") await dismissSummon(message.payload as string);
    if (message.type === "deleteEffect") {
        const effect = (await fromUuid(message.payload as string)) as ActiveEffect.Implementation | null;
        if (effect) await deleteExisting(effect.parent, "ActiveEffect", [effect.id!]);
    }
    if (message.type === "extendConcentration") {
        const { extendConcentration } = await import("./concentration.ts");
        const { key, rounds } = message.payload as { key: string; rounds: number };
        await extendConcentration(key, rounds);
    }
    if (message.type === "createRegion") {
        const { sceneId, data } = message.payload as { sceneId: string; data: Record<string, unknown> };
        await game.scenes?.get(sceneId)?.createEmbeddedDocuments("Region", [data as never]);
    }
}

/** A damage request as applyDamageToActor's arguments. */
function damageArgs(actor: Actor.Implementation, p: Requests["damage"]): Parameters<typeof applyDamageToActor> {
    return [
        actor,
        p.hits,
        p.penetration,
        p.sourceName,
        p.scale,
        {
            trueDamage: p.trueDamage,
            attack: p.attack,
            triggerDepth: p.triggerDepth,
            attackerUuid: p.attackerUuid,
            unblockableChance: p.unblockableChance,
            acReduction: p.acReduction,
            lifesteal: p.lifesteal,
            notes: p.notes,
            evasion: p.evasion,
            attackContext: p.attackContext,
        },
    ];
}

async function perform<T extends RequestType>(actor: Actor.Implementation, type: T, payload: Requests[T]): Promise<void> {
    switch (type) {
        case "damage": {
            await applyDamageToActor(...damageArgs(actor, payload as Requests["damage"]));
            return;
        }
        case "hit": {
            const p = payload as Requests["hit"];
            await applyHit(actor, { damages: p.damages.map((d) => damageArgs(actor, d)), effects: p.effects, sourceName: p.sourceName, followUp: p.followUp });
            return;
        }
        case "healing": {
            const p = payload as Requests["healing"];
            return applyHealingToActor(actor, p.amount, p.sourceName);
        }
        case "replaceEffect": {
            const p = payload as Requests["replaceEffect"];
            await replaceEffectOnActor(actor, p.effectId, p.data, p.text);
            return;
        }
        case "cleanse": {
            const p = payload as Requests["cleanse"];
            const ids = actor.effects.filter((e) => [...e.statuses].some((s) => p.statuses.includes(s))).map((e) => e.id!);
            if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
            return;
        }
        case "shielding": {
            const p = payload as Requests["shielding"];
            return applyShieldingToActor(actor, p.amount, p.sourceName);
        }
        case "resource": {
            const p = payload as Requests["resource"];
            await applyResourceChangeToActor(actor, p.resource, p.delta, p.sourceName);
            return;
        }
        case "effect": {
            const p = payload as Requests["effect"];
            await applyEffectToActor(actor, p.data, p.options);
            return;
        }
    }
}

/** Apply something to an actor here if we own it, otherwise ask the GM's client to. */
export async function requestOnActor<T extends RequestType>(
    actor: Actor.Implementation,
    type: T,
    payload: Requests[T],
): Promise<void> {
    if (actor.isOwner) return perform(actor, type, payload);
    if (!game.users?.activeGM) {
        ui.notifications?.warn(`A GM must be online to affect ${actor.name}.`);
        return;
    }
    const message: SocketMessage<T> = { type, actorUuid: actor.uuid ?? "", payload };
    game.socket?.emit(CHANNEL, message);
}

/**
 * Undo a message's changes. Runs locally if this client can edit both the actor and the message (e.g. a player
 * undoing their own ability use), otherwise on the GM's client: damage messages are usually authored by the GM after
 * a relayed request, so the player couldn't mark them undone.
 */
export async function requestUndo(message: ChatMessage.Implementation): Promise<void> {
    const undo = getUndo(message);
    if (!undo) return;
    const actor = fromUuidSync(undo.actorUuid) as Actor.Implementation | null;
    if (game.user?.isGM || (message.isOwner && actor?.isOwner)) return performUndo(message);
    if (!game.users?.activeGM) {
        ui.notifications?.warn("A GM must be online to undo this.");
        return;
    }
    game.socket?.emit(CHANNEL, { type: "undo", messageId: message.id ?? "" } satisfies UndoSocketMessage);
}

export function registerSocket(): void {
    game.socket?.on(CHANNEL, async (message: SocketMessage | UndoSocketMessage | GMSocketMessage) => {
        // Exactly one client (the active GM) handles each relayed request.
        if (!game.user?.isActiveGM) return;
        if (["summon", "dismiss", "deleteEffect", "createRegion", "extendConcentration"].includes(message.type)) return performGM(message as GMSocketMessage);
        if (message.type === "undo") {
            const chat = game.messages?.get(message.messageId) as ChatMessage.Implementation | undefined;
            if (chat) await performUndo(chat);
            return;
        }
        const m = message as SocketMessage;
        const actor = (await fromUuid(m.actorUuid)) as Actor.Implementation | null;
        if (!actor) return;
        await perform(actor, m.type, m.payload);
    });
}
