/**
 * Vastwood Sovereignty's "you may reroll any rolled dice once and take the better result": right-click your attack
 * card or skill check while it's active, pick the dice, and each is rolled again, keeping the higher. The card is
 * drawn again from its stored render inputs (see postCard) with the new damage, so Apply uses it; a skill check gets
 * its new total and success or failure.
 *
 * Only damage and healing dice on cards, and a skill check's d100: there, higher is always better. A crit or Evasion
 * roll decides whether something happens rather than how much, and a death save wants to roll low, so those aren't
 * offered. Each die can be rerolled once; reroll before applying the card.
 */
import { SYSTEM_ID } from "../config.ts";
import { hasSovereignty, SOVEREIGNTY } from "../abilities/classes/vastwood-knight.ts";
import { finalDamage, type DamageKey } from "../rules/damage-math.ts";
import type { AttackResult } from "../rolls/attack.ts";
import { cardHtml, packRolls, unpackRolls, type CardContent, type CardFlags } from "./card.ts";
import { esc } from "./html.ts";

interface DieResult {
    result: number;
    active?: boolean;
    barbsRerolled?: boolean;
}

interface Die {
    group: string;
    faces: number;
    roll: Roll;
    result: DieResult;
}

interface Rerollable {
    kind: "card" | "skill";
    actor: Actor.Implementation | null;
    dice: Die[];
    content?: CardContent;
}

function diceOf(roll: Roll, group: string): Die[] {
    const out: Die[] = [];
    for (const term of roll.dice as unknown as { faces: number; results: DieResult[] }[]) {
        for (const result of term.results) if (result.active !== false) out.push({ group, faces: term.faces, roll, result });
    }
    return out;
}

/** What a message lets you reroll, read fresh from it (its rolls are the ones that get changed). */
function rerollable(message: ChatMessage.Implementation): Rerollable | null {
    const flags = message.flags?.[SYSTEM_ID as never] as { card?: CardFlags; render?: unknown; skillCheck?: unknown } | undefined;
    const rolls = message.rolls as unknown as Roll[];
    if (flags?.card && flags.render) {
        const content = unpackRolls(flags.render, rolls) as CardContent;
        const result = content.result;
        if (!result?.hits.length || content.tiers?.length) return null;
        const dice = result.hits.flatMap((hit, i) =>
            hit.parts.flatMap((part) => diceOf(part.roll, `${result.hits.length > 1 ? `Hit ${i + 1}: ` : ""}${part.type} (${part.roll.formula})`)),
        );
        return { kind: "card", actor: fromUuidSync(flags.card.actorUuid) as Actor.Implementation | null, dice, content };
    }
    if (flags?.skillCheck && rolls[0]) {
        const actor = ChatMessage.getSpeakerActor(message.speaker as never) as Actor.Implementation | null;
        return { kind: "skill", actor, dice: diceOf(rolls[0], "Skill check").filter((d) => d.faces === 100) };
    }
    return null;
}

function canReroll(message: ChatMessage.Implementation): boolean {
    if (!(message.isAuthor || game.user?.isGM)) return false;
    const r = rerollable(message);
    return !!r && hasSovereignty(r.actor) && r.dice.some((d) => !d.result.barbsRerolled);
}

/** Ask which dice to reroll. Null if cancelled or none picked. */
async function pickDice(dice: Die[]): Promise<Die[] | null> {
    const groups = new Map<string, string[]>();
    dice.forEach((d, i) => {
        const box = d.result.barbsRerolled
            ? `<label class="barbs-die rerolled" data-tooltip="Already rerolled"><input type="checkbox" disabled /> d${d.faces}: ${d.result.result}</label>`
            : `<label class="barbs-die"><input type="checkbox" name="die${i}" /> d${d.faces}: ${d.result.result}</label>`;
        groups.set(d.group, [...(groups.get(d.group) ?? []), box]);
    });
    const content =
        `<p class="hint">Each die you tick is rolled again; you keep the higher of the two. Reroll before applying the card.</p>` +
        [...groups].map(([group, boxes]) => `<fieldset class="barbs-dice"><legend>${esc(group)}</legend>${boxes.join("")}</fieldset>`).join("");
    const data = (await foundry.applications.api.DialogV2.input({
        window: { title: `Reroll dice (${SOVEREIGNTY})`, icon: "fa-solid fa-dice" },
        classes: ["barbs", "barbs-reroll-dialog"],
        content,
        ok: { label: "Reroll", icon: "fa-solid fa-dice" },
        rejectClose: false,
    } as never)) as Record<string, boolean> | null;
    if (!data) return null;
    const picked = dice.filter((_d, i) => data[`die${i}`]);
    return picked.length ? picked : null;
}

/** Roll each picked die again and keep the better; returns "d8: 2 → 7" lines. */
async function rerollDice(picked: Die[]): Promise<string[]> {
    const lines: string[] = [];
    for (const die of picked) {
        const again = (await new Roll(`1d${die.faces}`).evaluate()).total ?? 0;
        const old = die.result.result;
        lines.push(again > old ? `d${die.faces}: ${old} → ${again}` : `d${die.faces}: ${old} (rolled ${again}, kept ${old})`);
        die.result.result = Math.max(old, again);
        die.result.barbsRerolled = true;
    }
    for (const roll of new Set(picked.map((d) => d.roll))) {
        (roll as unknown as { _total: number; _evaluateTotal(): number })._total = (roll as unknown as { _evaluateTotal(): number })._evaluateTotal();
    }
    return lines;
}

/** Work a card's damage out again from its (rerolled) parts: each part's total, each hit's, and the card's. */
function recompute(result: AttackResult): void {
    const totals: Partial<Record<DamageKey, number>> = {};
    for (const hit of result.hits) {
        const hitTotals: Partial<Record<DamageKey, number>> = {};
        for (const part of hit.parts) {
            part.base = part.roll.total ?? 0;
            part.total = finalDamage(part.base, part.multiplier, hit.crit?.factor ?? 1);
            hitTotals[part.type] = (hitTotals[part.type] ?? 0) + part.total;
            totals[part.type] = (totals[part.type] ?? 0) + part.total;
        }
        hit.totals = hitTotals;
    }
    result.totals = totals;
    result.parts = result.hits.flatMap((h) => h.parts);
}

async function reroll(message: ChatMessage.Implementation): Promise<void> {
    const r = rerollable(message);
    if (!r) return;
    const picked = await pickDice(r.dice);
    if (!picked) return;
    const lines = await rerollDice(picked);
    const note = `${SOVEREIGNTY} reroll: ${lines.join(", ")}.`;
    const rolls = message.rolls as unknown as Roll[];
    if (r.kind === "card" && r.content?.result) {
        recompute(r.content.result);
        r.content.notes = [...(r.content.notes ?? []), note];
        const flags = foundry.utils.deepClone((message.flags as Record<string, Record<string, unknown>>)[SYSTEM_ID]) as { card: CardFlags; undo?: never };
        if (flags.card.damage) flags.card.damage.hits = r.content.result.hits.map((h) => h.totals);
        if (flags.card.healing !== undefined) flags.card.healing = r.content.result.totals.healing ?? 0;
        await message.update({
            content: await cardHtml(r.content, flags.card, flags.undo),
            rolls: rolls.map((roll) => roll.toJSON()),
            [`flags.${SYSTEM_ID}.card`]: flags.card,
            [`flags.${SYSTEM_ID}.render`]: packRolls(r.content, [...rolls]),
        } as never);
        return;
    }
    const check = foundry.utils.getProperty(message, `flags.${SYSTEM_ID}.skillCheck`) as { label: string; dc: number | null; flavor: string | null };
    const { skillCheckFlavor } = await import("../documents/actor.ts");
    await message.update({
        rolls: rolls.map((roll) => roll.toJSON()),
        flavor: `${skillCheckFlavor(check.label, rolls[0].total ?? 0, check.dc, check.flavor)} <em>(${esc(note)})</em>`,
    } as never);
}

interface ContextOption {
    label: string;
    icon: string;
    visible: (li: HTMLElement) => boolean;
    onClick: (event: Event, li: HTMLElement) => void;
}

export function registerRerollMenu(): void {
    const message = (li: HTMLElement) => game.messages?.get(li.dataset.messageId ?? "") as ChatMessage.Implementation | undefined;
    Hooks.on("getChatMessageContextOptions" as never, ((_app: unknown, options: ContextOption[]) => {
        options.push({
            label: `Reroll dice (${SOVEREIGNTY})`,
            icon: "fa-solid fa-dice",
            visible: (li) => {
                const m = message(li);
                return !!m && canReroll(m);
            },
            onClick: (_event, li) => {
                const m = message(li);
                if (m) void reroll(m);
            },
        });
    }) as never);
}
