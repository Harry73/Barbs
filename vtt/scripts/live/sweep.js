// The catalog sweep (npm run live -- --sweep [Class/]): cast every automated ability on one scratch scene with its
// default choices, aimed at the enemies, click everything its cards offer, undo the cast, and report anything that
// went wrong: error notifications, console errors, unhandled rejections, throws, timeouts, and undo not restoring
// resources. Warnings are reported too; "holding no weapon" and Power Spike's "target..." are expected.
test("sweep", async (fx) => {
    const { caster, enemy1, enemy2, tokens, scene } = fx;
    const report = [];
    const only = (window.SWEEP_ONLY ?? "").toLowerCase();

    // Record errors per ability: notifications, console errors, unhandled rejections.
    let current = null;
    const record = (kind, msg) => current && current.issues.push(`${kind}: ${String(msg).slice(0, 300)}`);
    const notes = ui.notifications;
    const origWarn = notes.warn.bind(notes), origError = notes.error.bind(notes);
    notes.warn = (m, o) => (record("warn", m), origWarn(m, o));
    notes.error = (m, o) => (record("ERROR", m), origError(m, o));
    const origConsoleError = console.error;
    console.error = (...a) => (record("console.error", a.map((x) => x?.stack ?? x?.message ?? x).join(" ")), origConsoleError(...a));
    const onReject = (e) => record("unhandled", e.reason?.stack ?? e.reason);
    const onErr = (e) => record("exception", e.error?.stack ?? e.message);
    window.addEventListener("unhandledrejection", onReject);
    window.addEventListener("error", onErr);

    // Run with a time limit; the timer is cleared when the work wins, so it can't fire into a later ability's record.
    const within = async (ms, label, work) => {
        let timer;
        const timeout = new Promise((resolve) => (timer = setTimeout(() => resolve("timeout"), ms)));
        const result = await Promise.race([Promise.resolve(work).then(() => "done"), timeout]);
        clearTimeout(timer);
        if (result === "timeout") record("timeout", `${label} didn't finish in ${ms / 1000} s`);
    };

    // Dialogs: take the defaults.
    const api = foundry.applications.api.DialogV2;
    const saved = { wait: api.wait, confirm: api.confirm, prompt: api.prompt };
    api.wait = async (cfg) => (cfg.buttons?.find((b) => b.default) ?? cfg.buttons?.[0])?.action ?? true;
    api.confirm = async () => true;
    api.prompt = async () => true;

    // Aim everything at the enemies: lines and cones from the caster toward Enemy 1 (Enemy 2 is behind it), areas
    // centered on Enemy 1, shot bounces from Enemy 1 toward Enemy 2.
    const origPlace = canvas.regions.placeRegion;
    canvas.regions.placeRegion = async (data, opts) => {
        const s0 = data.shapes[0];
        const anchored = !!opts?.onMove;
        const from = { x: s0.x, y: s0.y };
        const near1 = Math.hypot(from.x - tokens.enemy1.center.x, from.y - tokens.enemy1.center.y) < 50;
        const to = near1 ? tokens.enemy2.center : tokens.enemy1.center;
        const rotation = Math.toDegrees(Math.atan2(to.y - from.y, to.x - from.x));
        const shape = anchored ? { ...s0, rotation } : { ...s0, x: tokens.enemy1.center.x, y: tokens.enemy1.center.y };
        const inside = new Set([tokens.enemy1, tokens.enemy2].map((t) => `${t.center.x},${t.center.y}`));
        return {
            shapes: [shape],
            polygonTree: { testPoint: (p) => inside.has(`${p.x},${p.y}`) },
            toObject: () => ({ ...foundry.utils.deepClone(data), shapes: [shape] }),
        };
    };

    const reset = async () => {
        for (const a of [caster, enemy1, enemy2]) {
            const fx = a.effects.map((e) => e.id);
            if (fx.length) await a.deleteEmbeddedDocuments("ActiveEffect", fx);
            await a.update({
                "system.resources.health.value": 1000,
                "system.resources.stamina.value": 1000,
                "system.resources.mana.value": 1000,
                "system.shielding.value": 0,
                "system.downed.value": a.system.derived?.downed?.max ?? 100,
            });
            for (const s of ["downed", "dead"]) if (a.statuses.has(s)) await a.toggleStatusEffect(s, { active: false });
        }
        const items = caster.items.filter((i) => ["ability", "passive"].includes(i.type)).map((i) => i.id);
        if (items.length) await caster.deleteEmbeddedDocuments("Item", items);
        const regions = scene.regions.map((r) => r.id);
        if (regions.length) await scene.deleteEmbeddedDocuments("Region", regions);
        const summons = game.actors.filter((a) => a.getFlag("barbs", "summon")?.casterUuid === caster.uuid);
        for (const s of summons) {
            const tok = scene.tokens.filter((t) => t.actorId === s.id).map((t) => t.id);
            if (tok.length) await scene.deleteEmbeddedDocuments("Token", tok);
        }
        if (summons.length) await Actor.deleteDocuments(summons.map((a) => a.id));
    };

    const pack = game.packs.get("barbs.abilities");
    await pack.getIndex({ fields: ["system.className", "system.automationKey"] });
    const automation = game.barbs.abilityAutomation;
    let keys = window.SWEEP_KEYS ?? Object.keys(automation).filter((k) => !k.startsWith("Summon/") && (!only || k.toLowerCase().includes(only)));
    // SWEEP_FROM / SWEEP_UNTIL (inclusive) take a slice of the catalog, for bisecting.
    if (window.SWEEP_FROM) keys = keys.slice(Math.max(0, keys.indexOf(window.SWEEP_FROM)));
    if (window.SWEEP_UNTIL) keys = keys.slice(0, keys.indexOf(window.SWEEP_UNTIL) + 1);

    try {
        for (const key of keys) {
            const [className, abilityName] = key.split("/");
            const entry = pack.index.find((e) => e.name === abilityName && e.system?.className === className);
            current = { key, issues: [], cards: 0, buttons: [] };
            if (!entry) {
                current.issues.push("not in the compendium");
                report.push(current);
                continue;
            }
            try {
                await reset();
                const doc = await pack.getDocument(entry._id);
                const [item] = await caster.createEmbeddedDocuments("Item", [doc.toObject()]);
                await sleep(100);
                target(tokens.enemy1);
                const t0 = Date.now() - 5;
                const res = caster.system.derived.resources;
                const before = { stamina: res.stamina.value, mana: res.mana.value, health: res.health.value };
                await within(15000, "useAbility", withChoices({}, () => caster.useAbility(item)));
                await sleep(150);
                const msgs = game.messages.contents.filter((m) => m.timestamp >= t0 && m.getFlag("barbs", "card")).sort((a, b) => a.timestamp - b.timestamp);
                current.cards = msgs.length;
                for (const m of msgs) {
                    const el = document.querySelector(`[data-message-id="${m.id}"]`);
                    const actions = [...(el?.querySelectorAll("[data-card-action]") ?? [])].map((b) => b.dataset.cardAction).filter((a) => !["undo", "redirectToAttacker", "redirected"].includes(a));
                    for (const action of actions) {
                        current.buttons.push(action);
                        await within(15000, action, click(m, action).catch((e) => record("click", e)));
                    }
                }
                // Undo the cast card: the caster's resources come back and its self effects go.
                const castCard = msgs[0];
                if (castCard && document.querySelector(`[data-message-id="${castCard.id}"] [data-card-action="undo"]`)) {
                    await click(castCard, "undo").catch((e) => record("undo", e));
                    await sleep(200);
                    const after = caster.system.derived.resources;
                    if (after.stamina.value !== before.stamina || after.mana.value !== before.mana) {
                        record("undo", `resources not restored: stamina ${before.stamina}→${after.stamina.value}, mana ${before.mana}→${after.mana.value}`);
                    }
                }
            } catch (e) {
                record("THROW", e?.stack ?? e);
            }
            report.push(current);
        }
    } finally {
        current = null;
        notes.warn = origWarn;
        notes.error = origError;
        console.error = origConsoleError;
        window.removeEventListener("unhandledrejection", onReject);
        window.removeEventListener("error", onErr);
        Object.assign(api, saved);
        canvas.regions.placeRegion = origPlace;
        await reset().catch(() => {});
    }
    const bad = report
        // Expected with an unarmed caster and nobody targeted: no weapon, and Power Spike with no buff to empower.
        .map((r) => ({ ...r, issues: r.issues.filter((i) => !/holding no weapon|Power Spike: (target the one|.* has no buff)/.test(i)) }))
        .filter((r) => r.issues.length);
    if (bad.length) {
        throw new Error(
            `${bad.length} of ${report.length} abilities had problems:\n` +
                bad.map((b) => `${b.key} (${b.cards} card(s), clicked ${b.buttons.join(", ") || "nothing"})\n${b.issues.map((i) => `  ${i.split("\n")[0].slice(0, 240)}`).join("\n")}`).join("\n"),
        );
    }
});
