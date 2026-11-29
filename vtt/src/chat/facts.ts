/**
 * "View roll facts" on an attack card's right-click menu: the facts its conditions were tested against, for working
 * out why a bonus or trigger did or didn't apply. The roll's own facts are stored on the card; each target's are
 * worked out now, from the attacker's side, as Apply would (statuses and health may have changed since the roll).
 */

import { SYSTEM_ID } from "../config.ts";
import { esc } from "./html.ts";
import { attackContext, targetDomain, type CardFlags, type Target } from "./card.ts";

interface ContextOption {
    label: string;
    icon: string;
    visible: (li: HTMLElement) => boolean;
    onClick: (event: Event, li: HTMLElement) => void;
}

function cardFlags(li: HTMLElement): CardFlags | null {
    const message = game.messages?.get(li.dataset.messageId ?? "");
    const flags = message?.getFlag(SYSTEM_ID as never, "card" as never) as unknown as CardFlags | undefined;
    return flags && attackContext(flags).options.length ? flags : null;
}

/** The targets Apply would use (current targets, else the card's own), without warning when there are none. */
function targetsNow(flags: CardFlags): Target[] {
    const current = flags.fixedTargets ? [] : [...(game.user?.targets ?? [])].map((t) => t.document);
    const tokens = current.length ? current : flags.targets.map((uuid) => fromUuidSync(uuid) as TokenDocument.Implementation | null);
    return tokens.filter((t) => !!t?.actor).map((t) => ({ actor: t!.actor as Actor.Implementation, tokenUuid: t!.uuid ?? null }));
}

/** `item:<id>` and `ammo:<id>` facts read better with the item's name next to them. */
function label(fact: string, attacker: Actor.Implementation | null): string {
    const m = /^(item|ammo):(.+)$/.exec(fact);
    const name = m ? attacker?.items.get(m[2])?.name : undefined;
    return name ? `${esc(fact)} <small>(${esc(name)})</small>` : esc(fact);
}

function list(facts: string[], attacker: Actor.Implementation | null): string {
    if (!facts.length) return `<p class="barbs-facts-none">None.</p>`;
    return `<ul class="barbs-facts">${facts.map((f) => `<li><code>${label(f, attacker)}</code></li>`).join("")}</ul>`;
}

async function show(flags: CardFlags): Promise<void> {
    const attacker = (flags.actorUuid ? fromUuidSync(flags.actorUuid) : null) as Actor.Implementation | null;
    const rollFacts = attackContext(flags).options;
    const roll = new Set(rollFacts);
    const sections = [
        `<h3>The roll</h3>`,
        `<p class="hint">Conditions on the attacker's bonuses and triggers. On the defending side these read as <code>attack:&lt;fact&gt;</code>.</p>`,
        list([...rollFacts].sort(), attacker),
    ];
    const targets = targetsNow(flags);
    if (targets.length) {
        sections.push(`<h3>Each target, now</h3>`, `<p class="hint">Conditions checked on Apply, from the attacker's side.</p>`);
        for (const target of targets) {
            const facts = [...targetDomain(flags, target)].filter((f) => !roll.has(f)).sort();
            sections.push(`<h4>${esc(target.actor.name ?? "")}</h4>`, list(facts, attacker));
        }
    }
    await foundry.applications.api.DialogV2.prompt({
        window: { title: `Roll facts: ${flags.sourceName}`, icon: "fa-solid fa-list-check" },
        classes: ["barbs", "barbs-facts-dialog"],
        content: sections.join(""),
        ok: { label: "Close" },
        rejectClose: false,
    } as never);
}

export function registerFactsMenu(): void {
    Hooks.on("getChatMessageContextOptions" as never, ((_app: unknown, options: ContextOption[]) => {
        options.push({
            label: "View roll facts",
            icon: "fa-solid fa-list-check",
            visible: (li) => !!cardFlags(li),
            onClick: (_event, li) => {
                const flags = cardFlags(li);
                if (flags) void show(flags);
            },
        });
    }) as never);
}
