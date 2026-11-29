/**
 * Live tests: drive a real Foundry client in headless Chrome and test what the smoke test can't (cards, Apply,
 * sockets, the canvas). Logs into the running world as its GM, runs scripts/live/tests.js in the page, and prints
 * the results. Scenes and actors the tests make are deleted afterwards; their chat messages are kept to look at.
 *
 * Usage: node scripts/live.ts [filter]            the tests (whose names contain filter)
 *        node scripts/live.ts --sweep [Class/]  cast every automated ability (in a class) and report problems
 *        LIVE_UPDATE_GOLDENS=1 node scripts/live.ts [filter]   re-record the scenarios' expected states
 *
 * The scenarios (scripts/live/scenarios.js) compare each step's state against a golden file in scripts/live/goldens/.
 * A golden that doesn't exist yet is written from the run; read it before trusting it.
 * Needs Foundry running with a Barbs world; FOUNDRY_URL, FOUNDRY_USER, FOUNDRY_PASSWORD to override.
 */
import fs from "node:fs";
import path from "node:path";
import { launch } from "./live/cdp.ts";

const url = process.env.FOUNDRY_URL ?? "http://localhost:30000";
const userName = process.env.FOUNDRY_USER ?? "Gamemaster";
const args = process.argv.slice(2);
// --sweep casts every automated ability (scripts/live/sweep.js); LIVE_SCRIPT runs any other file the same way. Either
// runs after the test helpers, in place of the tests.
const sweep = args.includes("--sweep");
const filter = args.find((a) => !a.startsWith("--")) ?? "";
const extraScript = sweep ? path.join(import.meta.dirname, "live", "sweep.js") : process.env.LIVE_SCRIPT;
if (sweep && filter) process.env.SWEEP_ONLY = filter;

const status = await fetch(`${url}/api/status`).then((r) => r.json()).catch(() => null);
if (!status?.active || status.system !== "barbs") {
    console.error(`No Barbs world running at ${url} (status: ${JSON.stringify(status)}).`);
    process.exit(2);
}

const page = await launch();
let failed = 0;
try {
    await page.navigate(`${url}/join`);
    await page.evaluate(`new Promise((resolve, reject) => {
        const start = Date.now();
        const tick = () => {
            const select = document.querySelector("#join-username");
            if (select) return resolve(true);
            if (Date.now() - start > 15000) return reject(new Error("join form didn't appear"));
            setTimeout(tick, 100);
        };
        tick();
    })`);
    const joined = await page.evaluate<boolean>(`(() => {
        const select = document.querySelector("#join-username");
        const option = [...select.options].find((o) => o.textContent.trim() === ${JSON.stringify(userName)});
        if (!option) return false;
        select.value = option.value;
        document.querySelector("#join-password").value = ${JSON.stringify(process.env.FOUNDRY_PASSWORD ?? "")};
        document.querySelector('#join-game-form button[name="join"]').click();
        return true;
    })()`);
    if (!joined) throw new Error(`No user named ${userName}.`);

    // The join redirects to /game, which replaces the page (and any evaluation running in it), so poll from here.
    const start = Date.now();
    for (;;) {
        const state = await page.evaluate<string>(`location.pathname + "|" + !!window.game?.ready`, 5000).catch(() => "navigating|false");
        if (state === "/game|true") break;
        if (Date.now() - start > 90000) {
            console.error(`Foundry didn't become ready (${state}).\n${page.drainLogs().join("\n")}`);
            throw new Error("not ready");
        }
        await new Promise((r) => setTimeout(r, 500));
    }
    const who = await page.evaluate<string>(`game.user.name + " (" + (game.user.isGM ? "GM" : "player") + "), world " + game.world.id + ", Barbs " + game.system.version`);
    console.log(`Logged in as ${who}.`);

    // Golden states for the scenarios, by name, for them to compare against in the page.
    const goldenDir = path.join(import.meta.dirname, "live", "goldens");
    const updateGoldens = process.env.LIVE_UPDATE_GOLDENS === "1";
    const goldens = Object.fromEntries(
        (fs.existsSync(goldenDir) ? fs.readdirSync(goldenDir) : [])
            .filter((f) => f.endsWith(".json"))
            .map((f) => [f.replace(/\.json$/, ""), JSON.parse(fs.readFileSync(path.join(goldenDir, f), "utf8"))]),
    );
    await page.evaluate(`window.GOLDENS = ${JSON.stringify(updateGoldens ? {} : goldens)}; window.GOLDENS_ACTUAL = {};`);
    const tests =
        fs.readFileSync(path.join(import.meta.dirname, "live", "tests.js"), "utf8") +
        "\n" +
        fs.readFileSync(path.join(import.meta.dirname, "live", "scenarios.js"), "utf8") +
        (extraScript ? `\ntests.length = 0;\nwindow.SWEEP_ONLY = ${JSON.stringify(process.env.SWEEP_ONLY ?? "")};\n${fs.readFileSync(extraScript, "utf8")}` : "");
    const results = await page.evaluate<{ name: string; ok: boolean; error?: string; ms: number }[]>(
        // The sweep's filter picks abilities (SWEEP_ONLY), not tests.
        `(async () => { ${tests}\n return await runTests(${JSON.stringify(sweep ? "" : filter)}); })()`,
        10 * 60000,
    );
    // A test can ask for screenshots of chat cards by leaving { file, selector } in window.SCREENSHOTS.
    const shots = await page.evaluate<{ file: string; selector: string }[]>(`window.SCREENSHOTS ?? []`);
    for (const shot of shots) {
        await page.screenshot(shot.file, shot.selector).catch((err) => console.log(`screenshot ${shot.file}: ${err}`));
    }
    for (const r of results) {
        console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name} (${r.ms} ms)${r.error ? `\n     ${r.error.replace(/\n/g, "\n     ")}` : ""}`);
        if (!r.ok) failed++;
    }
    // New goldens (or all of them, when re-recording) from scenarios that ran to the end.
    const actual = await page.evaluate<Record<string, { complete: boolean; steps: unknown }>>(`window.GOLDENS_ACTUAL ?? {}`);
    for (const [name, run] of Object.entries(actual)) {
        if (!run.complete || (goldens[name] && !updateGoldens)) continue;
        fs.mkdirSync(goldenDir, { recursive: true });
        fs.writeFileSync(path.join(goldenDir, `${name}.json`), `${JSON.stringify(run.steps, null, 2)}\n`);
        console.log(`wrote golden ${name}.json (${Object.keys(run.steps as object).length} steps): read it before trusting it`);
    }
    // Headless Chrome has no GPU, which Foundry warns about on every load.
    const logs = page.drainLogs().filter((l) => !/deprecat|compatibility|hardware acceleration/i.test(l));
    if (logs.length) console.log(`\nPage errors and warnings:\n${logs.map((l) => `  ${l}`).join("\n")}`);
    console.log(`\n${results.length - failed} passed, ${failed} failed.`);
} finally {
    await page.close();
}
process.exit(failed ? 1 : 0);
