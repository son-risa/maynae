#!/usr/bin/env node
// usage-line — the status line that shows and records how much of the plan's usage is spent. Set it in settings.json:
//     "statusLine": {"type": "command", "command": "node <plugin>/usage/usage-line.ts", "refreshInterval": 600}
//   (or for one start only: claude --settings '{"statusLine": {...}}')
// usage-line —— 契約の枠の使用率を、画面の下に出して記録する status line。settings.json に上の 1 行を置く
//   （1 回の起動だけなら claude --settings '{"statusLine": {...}}'）。
//
//   Why. Claude Code passes the usage percentages (rate_limits.*.used_percentage) only to the status line command: no hook input and no
//   command carries them. Without this file no gate, and so no agent, can know how much is left (hooks/usage-note.mts tells it).
//   なぜ。Claude Code が使用率（rate_limits.*.used_percentage）を渡すのは status line の台本だけで、フックの入力にも命令にも無い。
//   この file が無いと、どの門も、だからエージェントも、残りを知れない（伝えるのは hooks/usage-note.mts）。
//
//   Read the status line JSON on stdin, print one line (7-day usage, and 5-hour usage when the input carries it), and append a row to
//   <state>/usage/rate-<YYYY-MM-DD>.jsonl (UTC date) at most once per session per minute.
//   **Never fails**: whatever goes wrong, it still prints a line and exits 0 (the status line must not break the screen).
//   status line の JSON を標準入力で読み、1 行（7 日枠の使用率と、入力に載っていれば 5 時間枠の使用率）を出し、
//   <状態の置き場>/usage/rate-<YYYY-MM-DD>.jsonl（UTC の日付）に、1 つの会話で 1 分に 1 行まで足す。
//   **決して落ちない**: 何が起きても 1 行を出して 0 で終わる（status line が画面を壊さないため）。
//   "At most once per minute" holds for one process at a time; two status lines started at the same moment may both write.
//   「1 分に 1 行まで」は 1 つずつ走るときの話で、同時に起きた 2 つは両方とも書きうる（読む側で会話と分で重複を除く）。
//   When this session spent more than $10 (Claude Code's cost.total_cost_usd) over the last hour, the line says so
//   ($MAYNAE_USAGE_HOURLY_USD changes the limit). The hour is read from this machine's rows of today and yesterday (UTC).
//   この会話がこの 1 時間に $10（Claude Code の cost.total_cost_usd）を超えて使ったら、行にそう添える（目安は
//   $MAYNAE_USAGE_HOURLY_USD で変えられる）。1 時間は、この機械の今日と昨日（UTC）の行から読む。
//   It also keeps <state>/usage/latest.json, the newest 7-day value on this machine (t, seven, seven_resets, session, and the pace: projected,
//   from, suggest_usage; <state>/usage/double-until holds the ISO time an "up to 2x usage" period ends, if any), replaced whole.
//   Only a session that has spent since its last row replaces it: an idle session redraws an old value.
//   <状態の置き場>/usage/latest.json に、この機械でいちばん新しい 7 日枠の値（t・seven・seven_resets・session と、ペース: projected・from・
//   suggest_usage）も 1 つ置く。「最大 2 倍使える」期間が在れば、終わりの時刻（ISO）を <状態の置き場>/usage/double-until に置く。丸ごと
//   置き換える。置き換えるのは前の行から費用が増えた会話だけ（止まっている会話は古い値を描き直す）。
//   $MAYNAE_USAGE_NOW (ISO time) fixes the clock, for tests only / $MAYNAE_USAGE_NOW（ISO の時刻）で時計を固定する（試験のため）。
//   The state directory is $MAYNAE_STATE_DIR, else $XDG_STATE_HOME/maynae, else ~/.local/state/maynae (the same as the gates). The status
//   line reads the environment only: a MAYNAE_STATE_DIR set in data/env-defaults.json alone is not seen here, and the gate would then find nothing.
//   状態の置き場は $MAYNAE_STATE_DIR、無ければ $XDG_STATE_HOME/maynae、無ければ ~/.local/state/maynae（門と同じ）。status line が読むのは
//   環境だけで、data/env-defaults.json だけに書いた MAYNAE_STATE_DIR は見えない（そのときは門が値を見つけられない）。
//   Each window may be absent: before the first API response, after resets_at, on a login without a plan, on a plan without that window.
//   どちらの枠も欠けうる: 会話の最初の応答の前・resets_at を過ぎた後・契約でないログイン・その枠の無い契約。
import { appendFileSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

type Env = Record<string, string | undefined>;
type Lang = "ja" | "en";

/** The language: MAYNAE_LANG, then LC_ALL, LC_MESSAGES, LANG, else English (the same as the gates) / 言語。門と同じ順 */
export function lang(env: Env = process.env): Lang {
  for (const k of ["MAYNAE_LANG", "LC_ALL", "LC_MESSAGES", "LANG"]) {
    const v = (env[k] ?? "").trim().toLowerCase();
    if (v) return v.startsWith("ja") ? "ja" : "en";
  }
  return "en";
}

const TEXT = {
  label: { en: "7d {{seven}}", ja: "7日 {{seven}}" },
  label_five: { en: " · 5h {{five}}", ja: " · 5時間 {{five}}" },
  unknown: { en: "usage ―", ja: "使用率 ―" },
  hourly_over: { en: " · last hour ${{usd}} (over ${{limit}})", ja: " · この1時間 ${{usd}}（目安 ${{limit}} 超え）" },
} as const;
const msg = (k: keyof typeof TEXT, vals: Record<string, string> = {}, l: Lang = lang()): string =>
  TEXT[k][l].replace(/\{\{(\w+)\}\}/gu, (_m, n: string) => vals[n] ?? "");

export interface Window { pct: number; resets: number | null }
export interface Usage { five: Window | null; seven: Window | null }

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function window(v: unknown): Window | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const pct = num(o.used_percentage);
  //   Outside 0..100 is not a percentage: treat it as absent / 0〜100 の外は % でない: 欠けとみなす
  return pct === null || pct < 0 || pct > 100 ? null : { pct, resets: num(o.resets_at) };
}

/** The two windows from the status line input; null where absent or malformed / status line の入力から 2 つの枠。欠け・形違いは null */
export function usageOf(input: unknown): Usage {
  const rl = input && typeof input === "object" ? (input as Record<string, unknown>).rate_limits : null;
  const o = rl && typeof rl === "object" ? (rl as Record<string, unknown>) : {};
  return { five: window(o.five_hour), seven: window(o.seven_day) };
}

const pctText = (w: Window | null) => (w ? `${Math.round(w.pct)}%` : "―");

/** The one line shown at the bottom of the screen, in the chosen language. The 5-hour window is shown only when the input carries it
 *  (some plans have none) / 画面の下に出す 1 行（選んだ言語で）。5 時間枠は入力に載ったときだけ出す（その枠の無い契約が在る） */
export function label(u: Usage, l: Lang = lang()): string {
  return msg("label", { seven: pctText(u.seven) }, l) + (u.five ? msg("label_five", { five: pctText(u.five) }, l) : "");
}

/** The conversation's name on one line of at most 40 characters, or null. Control characters would break the screen that shows it /
 *  会話の名を 1 行・40 字までに。無ければ null。制御文字は、名を出す画面を壊す */
function nameOf(v: unknown): string | null {
  return typeof v === "string" ? [...v.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, 40).join("") || null : null;
}

/** The ledger row, or null when neither window is present (nothing to learn from) / 台帳の 1 行。どちらの枠も無ければ null（学ぶものが無い） */
export function row(input: unknown, u: Usage, now: Date, host: string): Record<string, unknown> | null {
  const none = !u.five && !u.seven;
  if (none) return null;
  const o = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const model = o.model && typeof o.model === "object" ? (o.model as Record<string, unknown>).id : undefined;
  const cost = o.cost && typeof o.cost === "object" ? num((o.cost as Record<string, unknown>).total_cost_usd) : null;
  return {
    t: now.toISOString(), host, session: typeof o.session_id === "string" ? o.session_id : null,
    model: typeof model === "string" ? model : null,
    five: u.five?.pct ?? null, five_resets: u.five?.resets ?? null,
    seven: u.seven?.pct ?? null, seven_resets: u.seven?.resets ?? null,
    session_cost_usd: cost, name: nameOf(o.session_name),
  };
}

/** Write at most one row per session per minute: the key of the minute / 1 つの会話で 1 分に 1 行まで。その分の鍵 */
export function minuteKey(session: unknown, now: Date): string {
  return `${typeof session === "string" ? session : "-"}@${now.toISOString().slice(0, 16)}`;
}

/** The one shared "latest" value for every session on this machine, or null when this input must not replace it.
 *  A session that is idle keeps redrawing the percentage of its last reply, so "the last one written" swings between old and new values
 *  (December 2026, one machine: 189 false falls of 5 points or more). Only a session that has spent since its last row carries a new value.
 *  この機械の全部の会話で使う「いちばん新しい値」1 つ。この入力で置き換えてはいけないときは null。
 *  止まっている会話は、最後の返事のときの % を描き直し続けるので、「最後に書かれた値」は新旧を行き来する（2026 年 12 月、1 台で、
 *  5 ポイント以上の偽の下がりが 189 回）。前の行から費用が増えた会話だけが、新しい値を持つ */
export function latest(rows: unknown[], r: Record<string, unknown>): Record<string, unknown> | null {
  const cost = num(r.session_cost_usd);
  if (r.seven === null || r.session === null || cost === null) return null;
  let last: { t: number; c: number } | null = null;
  for (const x of rows) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const t = typeof o.t === "string" ? Date.parse(o.t) : NaN;
    const c = num(o.session_cost_usd);
    if (o.session !== r.session || !Number.isFinite(t) || c === null) continue;
    if (!last || t >= last.t) last = { t, c };
  }
  if (!last || cost <= last.c) return null;
  return { t: r.t, seven: r.seven, seven_resets: r.seven_resets, session: r.session };
}

const WEEK_MS = 7 * 86400_000;
const DAY_MS = 86400_000;

/** Time from a to b, counting the part after doubleUntil twice: while "up to 2x usage" lasts the percentage already includes it, so after
 *  it ends the same work can move the percentage up to twice as fast (taken as the maximum) /
 *  a から b までの時間。doubleUntil より後は 2 倍に数える: 「最大 2 倍使える」間の % はもうそれを含んでいるので、終わった後は同じ仕事で
 *  % が最大 2 倍の速さで伸びる（最大として扱う） */
export function weighted(a: number, b: number, doubleUntil: number | null): number {
  if (b <= a) return 0;
  return b - a + (doubleUntil === null ? 0 : Math.max(0, b - Math.max(a, doubleUntil)));
}

/** True when this value is from before a free reset: within an hour of the fall, in the same window, 5 points or more above the value kept.
 *  A reply that began before the reset ends after it and brings the old percentage with a higher cost, so the cost alone does not show it
 *  (December 2026, one machine: after 2 of 3 free resets the old 96% and 84% came back 1.5 and 4.5 minutes later, and the fall was counted twice).
 *  無料リセットの前の値なら true: 下がってから 1 時間の内で、同じ枠で、残してある値より 5 ポイント以上高い。リセットの前に始まった返事は、
 *  後で終わり、増えた費用と一緒に古い % を持ってくるので、費用だけでは見分けられない（2026 年 12 月、1 台で、無料リセット 3 回のうち 2 回の
 *  後に、古い 96% と 84% が 4 分半後と 1 分半後に戻り、下がりを 2 回に数えた） */
export function beforeReset(cur: Record<string, unknown>, prev: unknown): boolean {
  const p = prev && typeof prev === "object" ? (prev as Record<string, unknown>) : {};
  const from = p.from && typeof p.from === "object" ? Date.parse(String((p.from as Record<string, unknown>).t)) : NaN;
  const resets = num(cur.seven_resets), seven = num(cur.seven), kept = num(p.seven);
  if (resets === null || p.seven_resets !== resets || seven === null || kept === null) return false;
  //   A start that is the window's own is not a fall / 枠の始めそのものの起点は、下がりではない
  const fell = from > resets * 1000 - WEEK_MS;
  return fell && Date.parse(String(cur.t)) - from < 3600_000 && seven - kept >= 5;
}

/** The latest value with its pace: projected is the percentage at the window's reset if the pace so far goes on (null for the first day, when it
 *  swings too much); suggest_usage says since when there is a reason to look at /usage, each reason once per window.
 *  The pace is counted from the window's start, or from a fall of 5 points or more inside the window (a free reset keeps the reset time). /
 *  最新の値にペースを添える: projected は今までのペースが続いたときの、枠のリセットの時刻の %（始めの 1 日は振れが大きいので null）。
 *  suggest_usage は /usage を見る理由がいつから在るか。同じ理由は 1 つの枠に 1 回。
 *  ペースの起点は枠の始め。枠の中で 5 ポイント以上下がったらそこから（無料リセットは、リセットの時刻を変えない） */
export function withPace(cur: Record<string, unknown>, prev: unknown, doubleUntil: number | null = null): Record<string, unknown> {
  const now = Date.parse(String(cur.t)), seven = num(cur.seven), resets = num(cur.seven_resets);
  if (!Number.isFinite(now) || seven === null || resets === null) return { ...cur, projected: null, from: null, suggest_usage: {} };
  const end = resets * 1000;
  const p = prev && typeof prev === "object" ? (prev as Record<string, unknown>) : {};
  const same = p.seven_resets === resets;
  const pf = same && p.from && typeof p.from === "object" ? (p.from as Record<string, unknown>) : {};
  const pt = Date.parse(String(pf.t)), ps = num(pf.seven), before = num(p.seven);
  let from = Number.isFinite(pt) && ps !== null ? { t: pt, seven: ps } : { t: end - WEEK_MS, seven: 0 };
  if (same && before !== null && before - seven >= 5) from = { t: now, seven };
  const spent = weighted(from.t, now, doubleUntil);
  const projected = now - from.t < DAY_MS || end <= now || spent <= 0 ? null
    : Math.round(seven + (Math.max(0, seven - from.seven) * weighted(now, end, doubleUntil)) / spent);
  const told = same && p.suggest_usage && typeof p.suggest_usage === "object" ? (p.suggest_usage as Record<string, unknown>) : {};
  const suggest: Record<string, unknown> = { ...told };
  const add = (k: string, on: boolean) => { if (on && !(k in suggest)) suggest[k] = cur.t; };
  add("week_start", true);
  add("pace", projected !== null && projected > 100);
  add("over80", seven > 80);
  return { ...cur, projected, from: { t: new Date(from.t).toISOString(), seven: from.seven }, suggest_usage: suggest };
}

/** The hourly spend limit in USD: $MAYNAE_USAGE_HOURLY_USD when it is a positive number, else 10 /
 *  1 時間の額の目安（ドル）: $MAYNAE_USAGE_HOURLY_USD が正の数ならそれ、無ければ 10 */
export function hourlyLimit(env: Env = process.env): number {
  const v = Number(env.MAYNAE_USAGE_HOURLY_USD);
  return env.MAYNAE_USAGE_HOURLY_USD && Number.isFinite(v) && v > 0 ? v : 10;
}

/** This session's spend over the last hour (USD), or null when it cannot be told / この会話がこの 1 時間に使った額（ドル）。分からなければ null
 *  The base is this session's latest row at or before one hour ago; if the session has no row that old, its earliest row in the hour.
 *  基点は、この会話の 1 時間前以前の最新の行。そこまで古い行が無ければ、この 1 時間の最初の行。
 *  Rows are written when the screen redraws after a reply, so a gap in the rows is a gap in the spending too (the base's cost ≒ the cost an hour ago).
 *  行は返事の後に画面を描き直すときに書かれるので、行の空きは使っていない間でもある（基点の額 ≒ 1 時間前の額）。
 *  The cost going down (a resumed session counting again from 0) is unknown, not negative / 額が減った（再開した会話が 0 から数え直した）なら負でなく分からない
 *  It errs low, never high: a young session's spend before its first row, and a restarted count, are not added / 少なく数える側に倒れる:
 *  若い会話の最初の行より前の額と、数え直した後の額は足さない */
export function hourlySpend(rows: unknown[], session: unknown, costNow: number | null, now: Date): number | null {
  if (typeof session !== "string" || costNow === null) return null;
  const hourAgo = now.getTime() - 3600_000;
  let before: { t: number; c: number } | null = null;
  let first: { t: number; c: number } | null = null;
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const t = typeof o.t === "string" ? Date.parse(o.t) : NaN;
    const c = num(o.session_cost_usd);
    if (o.session !== session || !Number.isFinite(t) || c === null || t > now.getTime()) continue;
    if (t <= hourAgo) { if (!before || t > before.t) before = { t, c }; }
    else if (!first || t < first.t) first = { t, c };
  }
  const base = before ?? first;
  if (!base || costNow < base.c) return null;
  return costNow - base.c;
}

/** The warning added to the line when the hour's spend is over the limit, else "" / 1 時間の額が目安を超えたときに行に足す知らせ。超えなければ "" */
export function hourlyNote(spend: number | null, limit: number, l: Lang = lang()): string {
  return spend !== null && spend > limit ? msg("hourly_over", { usd: spend.toFixed(1), limit: String(limit) }, l) : "";
}

function main(): void {
  const dir = join(process.env.MAYNAE_STATE_DIR || join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "maynae"), "usage");
  let text = msg("unknown");
  try {
    const input: unknown = JSON.parse(readFileSync(0, "utf8"));
    const u = usageOf(input);
    text = label(u);
    const now = process.env.MAYNAE_USAGE_NOW ? new Date(process.env.MAYNAE_USAGE_NOW) : new Date();
    const r = row(input, u, now, hostname().split(".")[0]);
    if (r) {
      //   The rows of today and yesterday (UTC), read before this row is added / 今日と昨日（UTC）の行。この行を足す前に読む
      const rows: unknown[] = [];
      for (const d of [new Date(now.getTime() - 86400_000), now]) {
        try {
          for (const l of readFileSync(join(dir, `rate-${d.toISOString().slice(0, 10)}.jsonl`), "utf8").split("\n")) {
            try { if (l.trim()) rows.push(JSON.parse(l)); } catch { /* a broken row / 壊れた行 */ }
          }
        } catch { /* no file yet / まだ無い */ }
      }
      text += hourlyNote(hourlySpend(rows, r.session, r.session_cost_usd as number | null, now), hourlyLimit());
      mkdirSync(dir, { recursive: true });
      const newest = latest(rows, r);
      if (newest) {
        //   Its own try: a failure here must not lose the row / 自分の try に入れる: ここの失敗で行を失わない
        try {
          const tmp = join(dir, `latest.json.${process.pid}.tmp`);
          let prev: unknown = null;
          try { prev = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8")); } catch { /* none yet, or broken / まだ無いか壊れている */ }
          let until = NaN;
          try { until = Date.parse(readFileSync(join(dir, "double-until"), "utf8").trim()); } catch { /* not in such a period / その期間でない */ }
          if (!beforeReset(newest, prev)) {
            writeFileSync(tmp, JSON.stringify(withPace(newest, prev, Number.isFinite(until) ? until : null)) + "\n");
            renameSync(tmp, join(dir, "latest.json"));
          }
        } catch { /* the next reply writes it / 次の返事で書く */ }
      }
      const lastPath = join(dir, "last-minute.json");
      let last: Record<string, string> = {};
      try {
        const v: unknown = JSON.parse(readFileSync(lastPath, "utf8"));
        //   A broken ledger (null, a number, an array) must not stop the rows for good / 壊れた帳簿（null・数・配列）で行を書くのを永久に止めない
        if (v && typeof v === "object" && !Array.isArray(v)) last = v as Record<string, string>;
      } catch { /* first run / 初回 */ }
      const key = minuteKey(r.session, now);
      const sid = String(r.session ?? "-");
      if (last[sid] !== key) {
        appendFileSync(join(dir, `rate-${now.toISOString().slice(0, 10)}.jsonl`), JSON.stringify(r) + "\n");
        last[sid] = key;
        const keep = Object.entries(last).slice(-50);   // only the recent sessions / 最近の会話だけ
        writeFileSync(lastPath, JSON.stringify(Object.fromEntries(keep)));
      }
    }
  } catch { /* never fail / 落ちない */ }
  process.stdout.write(text + "\n");
}

const entry = (): boolean => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (entry()) main();
