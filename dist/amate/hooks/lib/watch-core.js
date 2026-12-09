// The watchman's core: is work left that nothing will move? (2026-12-02, stage 0)
// 見張りの芯: 残っている仕事を、動かす物が何も無いか（2026-12-02、段 0）。
//
//   **This file knows no host.** It does not read Claude Code's transcript or another host's records: an adapter reads those and passes plain
//   values in (the work commands it saw, in order, and how many background jobs are running). The same core is meant for every host.
//   **この file はどの器も知らない。** Claude Code の会話の記録も、ほかの器の記録も読まない。口がそれを読み、素の値（見た仕事の命令を順に・
//   裏で走っている作業の数）を渡す。どの器でも同じ芯を使うため。
//
//   Why. On 2026-12-02 the assistant ended a reply three times with work left and nothing set to wake it; each time the person had to ask
//   "how is it going?". A gate that reads the words ("I will continue…") misses the plain form of that: work left, nothing running.
//   なぜ。2026-12-02 に、仕事を残したまま、起こす物を何も仕掛けずに返事を終えたことが 3 回あった。どれも人が「進捗は？」と聞いて再開した。
//   言葉（「進めます」）を読む門は、その素の形（仕事が残り、何も走っていない）を取りこぼす。
//
//   **The work table is written by the assistant as commands** (`: work add ID text` and the rest, below). `:` is the shell's do-nothing
//   command, so the line runs nothing and stays in the host's record, and the adapter needs no id of the conversation to find it.
//   **仕事の表は、AI が命令として書く**（`: work add ID 文` など。下に）。`:` は殻の「何もしない」命令なので何も走らず、器の記録に残る。
//   口は会話の id を知らなくても表を見つけられる。

/** Who has to move a row next. Only "self" rows can be left unattended: the person and a peer each wake the assistant on their own /
 *  次に誰が動くか。放置になりうるのは "self" の行だけ（人と相手の会話は、それぞれ自分で AI を起こす） */
                                             
                                                            

export const WAITS                  = ["self", "human", "peer"];

//   `: work add ID text…` / `: work wait ID self|human|peer` / `: work done ID`. ID: letters, digits, - and _ (up to 40)
//   `: work add ID 文…`／`: work wait ID self|human|peer`／`: work done ID`。ID は英数・`-`・`_`（40 字まで）
const HEAD = /^[ \t]*:[ \t]+work(?![A-Za-z0-9_-])/u;   // looks like a work command / 仕事の命令に見える
const LINE = /^[ \t]*:[ \t]+work[ \t]+(add|wait|done)[ \t]+([A-Za-z0-9_-]{1,40})(?:[ \t]+(.*))?$/u;

/** Strip one pair of matching quotes around the text (`: work add a "x y"`) / 文を囲む引用符を 1 組外す */
const unquote = (s        )         => {
  const t = s.trim();
  return t.length >= 2 && (t[0] === '"' || t[0] === "'") && t.at(-1) === t[0] ? t.slice(1, -1) : t;
};

/** Apply the work commands in one shell command to the table (in place). Lines that are not work commands are ignored. Returns how many
 *  lines were work commands and how many of those were malformed (a bad wait, done of an unknown id: kept as "bad", not thrown) /
 *  1 つの殻の命令の中の仕事の命令を、表に当てる（表を書き換える）。仕事の命令でない行は飛ばす。仕事の命令の行の数と、そのうちの形の悪い数を返す
 *  （wait の値が違う・知らない ID の done。落とさずに数える） */
export function applyCommand(table                   , cmd        )                                {
  let seen = 0, bad = 0;
  //   One command per line; `;` may be part of the text. A `;` or `&&` followed by another `: work` starts a new command, since a
  //   joined line was read as one long text before (2026-12-02: 4 lines in a live decision log) /
  //   1 行に 1 つ（`;` は文の中にありうる）。ただし `;`・`&&` の直後に `: work` が続けば、そこで次の命令とする（つないだ行が 1 つの長い文に読まれていた。2026-12-02、本物の判定の記録で 4 行）
  const lines = cmd.split("\n").flatMap((l) => l.split(/[ \t]*(?:;|&&)[ \t]*(?=:[ \t]+work[ \t])/u));
  for (const raw of lines) {
    const line = raw.replace(/\r$/u, "");
    if (!HEAD.test(line)) continue;
    seen++;
    //   A line that looks like a work command but is malformed is counted, not dropped (an ID in kana, over 40 characters)
    //   仕事の命令に見えて形が違う行は、黙って消さずに数える（仮名の ID・40 字を超える ID）
    const m = LINE.exec(line);
    if (!m) { bad++; continue; }
    const [, verb, id, rest = ""] = m;
    if (verb === "add") {
      const what = unquote(rest);
      if (!what) { bad++; continue; }
      table.set(id, { id, what, wait: "self" });
    } else if (verb === "wait") {
      const w = unquote(rest)        ;
      const row = table.get(id);
      if (!row || !WAITS.includes(w)) { bad++; continue; }
      row.wait = w;
    } else {
      if (!table.delete(id)) bad++;
    }
  }
  return { seen, bad };
}

//   **Rows added without a work command: questions between conversations** (stage 0, 2026-12-02; the design letter's step 4).
//   A question sent to another conversation adds a "peer" row, closed when that conversation writes back. A question received adds a
//   "self" row, closed when a message is sent back to that conversation. A text is a question when it says "あなたに聞きます" or "I ask
//   you", or has a line that ends with ? or ？ (the words are not judged further) /
//   **仕事の命令なしに足す行: 会話どうしの問い**（段 0、2026-12-02。設計の便の順 4）。ほかの会話へ問いを送ると "peer" の行を足し、その会話から
//   返事が来たら閉じる。問いを受けると "self" の行を足し、その会話へ送ったら閉じる。問いとは「あなたに聞きます」・"I ask you" を含むか、
//   ? か ？ で終わる行がある文（それ以上は言葉を見ない）
const QUESTION = /あなたに聞きます|\bI ask you\b|[?？][ \t]*$/mu;
export const isQuestion = (text        )          => QUESTION.test(text);

/** Apply one message between conversations to the table (in place) / 会話どうしの 1 通を、表に当てる（表を書き換える） */
export function applyPeerMessage(table                   , dir                , peer        , text        )       {
  const ask = `ask:${peer}`, reply = `reply:${peer}`;
  if (dir === "sent") {
    table.delete(reply);
    if (isQuestion(text)) table.set(ask, { id: ask, what: `${peer} への問いの答えを待つ`, wait: "peer" });
  } else {
    table.delete(ask);
    if (isQuestion(text)) table.set(reply, { id: reply, what: `${peer} からの問いに答える`, wait: "self" });
  }
}

                       
                                                                   
                
                                                               
                                               
               
  

/** **The one judgment.** Stop when a "self" row is left and no background job is running. Words are not looked at.
 *  Alarms (scheduled wake-ups) are not counted in stage 0: a daily reminder would make every turn look attended /
 *  **判定は 1 つだけ。** "self" の行が残り、裏で走っている作業が 0 なら止める。言葉は見ない。
 *  目覚まし（決まった時刻の起こし）は段 0 では数えない。毎日の知らせ 1 つで、どの返事も見張られているように見えてしまうため */
export function judge(open        , running        )          {
  const left = open.filter((w) => w.wait === "self");
  if (!open.length) return { stop: false, rule: "no_rows", left };
  if (!left.length) return { stop: false, rule: "ok_waiting", left };
  if (running > 0) return { stop: false, rule: "ok_running", left };
  return { stop: true, rule: "would_stop", left };
}
