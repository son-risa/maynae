// npm-age-guard — **do not let the AI take npm's 3-day release wait off by itself** (2026-10-25; moved into this plugin on 2026-12-02).
// npm-age-guard —— **npm の 3 日待ちを、AI に勝手に外させない**（2026-10-25。この plugin へは 2026-12-02 に移した）。
//
//   Stops   a Bash command that takes the wait off or shortens it (the forms are in lib/npm-age-gate.mts)
//   Passes  when the user's own message in this turn contains `allow NPM` (recorded in the decision log; the turn is read by lib/turn.mts)
//   Skips   every other command (recorded as skip, for the denominator)
//   止める  待ちを外す・短くする Bash の命令（形は lib/npm-age-gate.mts）
//   通す    そのターンの利用者自身の発言に `allow NPM` があるとき（判定の記録に残る。ターンの読み方は lib/turn.mts）
//   見ない  ほかの命令（判定の記録に skip と書く。分母のため）
//
//   The judgement lives beside the hook (lib/npm-age-gate.mts) and ships with the plugin, so it always runs.
//   If the gate itself fails, it closes (denies), as every gate does (lib/gate.mts run): a failed gate looks the same as a gate that passed.
//   判定は口の隣（lib/npm-age-gate.mts）にあり、plugin と一緒に配るので、いつも走る。
//   門そのものが落ちたら閉じる（止める）。どの門も同じ（lib/gate.mts の run）。落ちた門は通した門と区別が付かないため。
import { deny, isEntry, recorder, run, textOr } from "./lib/gate.mts";
import { humanWords } from "./lib/turn.mts";

const HOOK = "npm-age-guard";

export const DECISIONS = ["crash", "deny", "pass", "skip"] as const;
export const RULES = ["not_npm_age", "allow_npm", "npm_age_bypass", "hook_crashed", "undeclared", "decision_undeclared"] as const;
export const record = recorder(HOOK, DECISIONS, RULES);   // exported for the tests (undeclared names) / 試験が宣言に無い名前を払い出すため

async function main(d: Record<string, unknown>): Promise<void> {
  if (d.hook_event_name !== "PreToolUse") return;
  //   Most commands name neither npm nor its settings: skip them without loading the judgement (every form in it contains one of these words)
  //   たいていの命令は npm もその設定も名指さない: 判定を読まずに抜ける（判定の形はどれもこの語のどれかを含む）
  const cmd = (d.tool_input as { command?: unknown } | undefined)?.command;
  if (typeof cmd !== "string" || !/npm|npx/i.test(cmd)) { record(d, "skip", "not_npm_age"); return; }
  const { judge } = await import("./lib/npm-age-gate.mts");
  const v = judge(String(d.tool_name ?? ""), (d.tool_input ?? {}) as Record<string, unknown>, humanWords(d));
  if (v.decision !== "deny") { record(d, v.decision, v.rule, v.hits ? { hits: v.hits } : {}); return; }
  //   The stopping row is written as a literal, so a reader that lists where gates stop sees it. A stopping rule the judgement adds later
  //   must be added here too: until then, it closes as a crash instead of being written under this name
  //   止める行は字面で書く（門が止める地点を数える読み手に見えるように）。判定が止める枝を足したら、ここにも足す。
  //   足すまでは、この名前で書かずに落ちた扱いで閉じる
  if (v.rule !== "npm_age_bypass") throw new Error(`npm-age-gate: unknown stopping rule ${JSON.stringify(v.rule)}`);
  record(d, "deny", "npm_age_bypass", { hits: v.hits ?? [] });
  deny(textOr("**npm の 3 日待ち（min-release-age）を外す・短くする命令です。そのターンの利用者の一言が要ります。**\n\n当たった形: {{hits}}\n\n利用者が、そのターンの自分の発言に `allow NPM` と書けば通ります。",
    "npm-age-guard.npm_age_bypass", { hits: (v.hits ?? []).join(" ／ ") }));
}

//   Run only as the entry (lib/gate.mts compares the real paths). A crash closes (lib/gate.mts run)
//   入口のときだけ走る（実の道で比べるのは lib/gate.mts）。落ちたら閉じる（lib/gate.mts の run）
export { main };   // evaluate.mts calls it / evaluate.mts が呼ぶ

if (isEntry(import.meta.url)) await run(HOOK, main);
