---
name: report-manners
description: >-
  Steps for returning the results or the current state of work to a person.
  In particular, decides how to answer "how is it going?" or "how many minutes left?" while work is in progress,
  and a request for the same thing that is already being done; checks against the 13 NG items before replying.
  Use before writing a report, before going into a wait, before sending a notice to another conversation,
  and when looking at how another conversation is doing.
egress: none   # nothing goes to an outside service; reads the report being returned, this skill, and, for another conversation, the end of its record, GitHub and git; a message goes only to that conversation
purpose: return a report in a form where the reader grasps "what is happening now" from the first line
goals:
  - for an in-progress question, return in the first line one of three states (in progress / had stopped / no work) and, if in progress, what is being waited on now
  - for each remaining stage, add "N minutes left" and its basis
  - write briefly only what was checked; long contents go in a separate record
  - before replying, check against the 13 NG items
constraints: []   # no constraints imposed from outside (laws, terms, customer rules are outside this skill)
---

# Report manners

This skill is the procedure for returning the results or the current state of work in a form the reader (a person, or an AI in another conversation) can grasp at once.
If research-manners is "how to research", this one is "how to reply". The writing itself follows the reporting rules of skill plain-writing.

Reply in the language the person writes in, not the language of tool output or notices. **When replying in Japanese, also follow the section "日本語で返すときの決まり" at the end.**

A "separate record" below means a file the reader can open later (a notes file, a ticket, a document in the repository), as opposed to the chat itself.

## 1. Decide before replying
1. **Decide the current state in one word**: in progress (waiting counts as in progress, whether on your own run, CI or the person's answer) / had stopped / no work (all done counts as no work). When the jobs are mixed: if even one job of your own had stopped, the state is "had stopped"; otherwise if even one is in progress, it is "in progress"; otherwise "no work". A job that waits for a person's answer is in progress, and another conversation's job never makes your reply "had stopped".
2. **See whether the question is about the work already in progress.** If it is the same, do not take it as new work.
3. **Decide the length**: the chat gets the conclusion and the next step only. Breakdowns of the checked scope and research contents go in a separate record.

## 2. The form when asked during work
When, in the middle of work, you are asked for the same thing, or for progress or time left, reply in this form.

First line: one of three, by the state decided in section 1. The progress gate (progress-guard) reads this line.

| State | First line | Table |
|---|---|---|
| In progress (waiting included) | In progress. Now waiting for the full test run (about 25 more minutes). | needed |
| Had stopped | It had stopped. The reason was X. Restarted from Y just now. | needed |
| No work (all done included) | No work is in progress. | not needed |

In progress or had stopped: then a table of done / now / next (minutes left per stage, and the basis). The progress table is the table with the Remaining column; the gate reads the state column only in that table, so a table of past incidents may have a state column of its own:

| Stage | State | Remaining | Basis |
|---|---|---|---|
| Unit tests | done | – | passed (finished 10:42) |
| Full test run | now | about 25 min | 15 of 40 suites done; last time the same stage took 40 min for 40 |
| Push / pull request | next | about 5 min | last time's duration |

- If the request is the same as the work in progress, say so ("That is the same as X, which is in progress. Continuing.").
- If it had stopped, say so in the first line ("It had stopped. The reason was X. Restarted from Y just now."). Write this before the table. If one job of your own had stopped and others are running, the first line is still "It had stopped."; mark that job's state as "stopped" in the table. The gate counts a state cell that starts with "stopped" or "stalled", or says "止まっていた" or "止まっている", unless the state or the remaining cell says it waits for a person, or the row says "hearsay" (伝聞).
- If there is no work (nothing running, or everything is done), the first line is "No work is in progress." Then the result and the next step, briefly; no table is needed.
- "Waiting" is a kind of "in progress": when you are waiting, on something you started or on the person's answer, the first line still begins with "In progress." and names what you are waiting on ("In progress. Now waiting for your answer to the question at the end.").
- If you need the person's permission or decision, put that question after the table, alone in the last paragraph, so it is the last thing they read.

### Looking at how another conversation is doing
Go down this list only as far as you need. If the only question is whether something was merged, step 2 alone is enough.
1. **The end of its newest record** (`~/.claude/projects/<dir>/*.jsonl`): only the text of its last few messages, not the tool output. Read it only; do not copy its lines into a reply or a file. It tells you which pull request and branch to check, without stopping the other side. It is the other side's own account.
2. **GitHub** (that pull request and its checks): what was merged and what CI said.
3. **The local git log** of its worktree: commits that have no pull request yet.
4. **A message**: slow, and it costs tokens on both sides. Only for what cannot be seen from outside, such as plans or the time left.

Say that something was committed, passed CI or was merged only after 2 or 3 has confirmed it. Write plans and the time left as what the other side said.

## 3. Check before replying (13 NG items)
If one applies, fix it as shown on the right before replying.

| # | NG (do not) | What goes wrong | Do instead |
|---|---|---|---|
| 1 | Answer an in-progress question with only "Understood", or without the state in the first line | The person has to ask "progress?" and "how many minutes left?" again and again | Start the first line with one of the three states: "In progress. Now waiting for X (about N more minutes)", "It had stopped. The reason was X", or "No work is in progress" |
| 2 | Give the remaining time without splitting it by stage or giving a basis | When several long runs overlap, it is unclear which has how long left, and a "6 min left" can turn into 18 | In the done / now / next table, write minutes left per stage and the basis (last duration of the same stage, count, elapsed so far). Write unmeasured estimates as a range and say what they were inferred from |
| 3 | Take a request identical to the work in progress as new work | The same work runs twice, or the reader wonders whether the earlier request was dropped | Write "That is the same as X, which is in progress" and return that work's table |
| 4 | Mention that it had stopped only inside the table or at the end, or start with "In progress" when one job of your own had stopped | The reader takes it as still running, and nobody restarts it | If even one job of your own had stopped, start the first line with "It had stopped.", followed by the reason and where it restarted from |
| 5 | Report "waiting" and end the turn there | Nothing is watching the end condition; work resumes only when the person speaks again | Before reporting, put a background wait on the end condition (a file appears, the process is gone), with a limit. If the wait misses, decide the next step yourself and proceed. If a watcher with a limit is already armed on the same end condition, keep it (replace it only if it has no limit or watches the wrong thing), and do not call the same foreground wait again after it hit its time limit. One fresh look after the state changed (a new commit, a new notice) is fine |
| 6 | Say "not yet" while looking at the wrong signal | Watching a pull request's CI (automatic checks) color and saying "waiting for merge", while it was already merged | Look at the signal that matches the question (whether merged: the pull request's state, not the CI color) |
| 7 | Append long caveats on the checked scope, or apologies, afterwards | Detailed, long caveats go unread when the reader is busy or on a phone | Write only what you checked. For what you did not check, add the one word "estimate" or leave it out. Caveats go in the sentence, in a few words. Breakdowns go in a separate record |
| 8 | Write scope caveats as bullet points of symbols or internal abbreviations | A reader who does not know the history cannot tell what they mean | In plain sentences, in the order: what you did → where you looked → where you did not → why you write it |
| 9 | Reply in a different language right after a notice in that language | After an automatic notice in English, the reply switches to English for a Japanese-speaking person | Write from the first line in the language the person uses, even if the input just before was in another language. Check before you start writing |
| 10 | Write research contents at length in a message to another conversation | Findings get buried in long messages and are found in no record; a long message may also be refused | Create the record before you start writing, and put the contents there. A message is only a short pointer with the record's name |
| 11 | Tell the other party (another AI) to "read" a place it cannot reach | The other party cannot get there and returns only names | Before writing "read", check that the other party can reach it. If not, put it where they can first. Let the tool's output state numbers and judgments, not the body text |
| 12 | Put the step only the person can take in the middle or at the end, and announce the other work as "I will look into it" without starting it | The person misses the one thing they must do; the other work does not start until they speak again | Name the step only the person can take in the first line, as what you are waiting on ("In progress. Now waiting on you: X"). If the step is a question, the question itself goes last, alone (NG 13). Start the work that does not need it in the same turn (with a tool call), and report that it has started |
| 13 | Ask for permission or a decision and then put the progress table after the question | The question sinks into the middle of the reply; the person reads the table last and misses that an answer is needed | Put the table first and the question last, alone in its own paragraph, naming the action and its target |

Items that overlap with research-manners are checked there.
- Writing an unmeasured length or size → research-manners 6
- Blurring something you checked into "it might be", or writing "impossible in principle" → research-manners 7 (usually it means "not printed" or "not read")

## 4. How to reply
- First line: one of the three states (in progress, including waiting / had stopped / no work, including all done) and, if in progress, what is being waited on now.
- If in progress or had stopped: the done / now / next table with minutes left per stage and the basis.
- If no work: the result, the next step, and what you want the reader to decide (if anything), briefly. Contents go in a separate record; add its name.
- Do not put internal abbreviations or internal terms in a report; say it in ordinary words.

## 5. The form by what the question is for
Work out what the person will do with the answer, and put that first. The state line of section 2 stays the first line; the line in the table comes right after it, before any progress table.

| What they want to do | Example question | Put first | Then |
|---|---|---|---|
| Know whether to wait | "How is it going?" | the state line itself | the progress table (section 2) |
| Understand | "Why did it fail?", "What does this mean?" | the cause or the meaning, in one sentence | how you know it; what is still a guess; what happens next |
| Choose or permit | "What do I need to decide?" | how many decisions there are, and your recommendation | for each: what changes, what it costs, whether it can be undone; the question itself last (NG 13) |
| Plan | "Can it be done?", "How long will it take?" | yes or no, or the time with its basis | the condition that would change the answer |
| Use the result | "What did you find?", "Is it finished?" | the result, with the number and what it was counted out of | what was not checked; where the full record is |
| Look over what the AI decided alone | the daily report, "What did you decide yourself?" | one line per decision: **what** was decided, **why**, and **how to undo it** | nothing else; if there were none, say "none" |

- One question can have two purposes. Answer the one that lets the person act first.
- A decision that cannot be undone does not belong in the last row: it is asked beforehand, in the "Choose or permit" form.

## 日本語で返すときの決まり（日本語の文にだけ意味があるので、日本語のまま置く）
- 1 行目は次の 3 つのどれか。進み具合の門（progress-guard）はこの 1 行目を読む。
  - 進行中（待ちも含む）: 「進めています。いまは試験の全件の走行を待っています（あと約 25 分）。」 表が要る。
  - 止まっていた: 「止まっていました。理由は○○です。いま△△から再開しました。」 表が要る。
  - 作業なし（全部終わった場合も含む）: 「いま実施している作業はありません。」 表は要らない。
- 混ざったとき: 止まっていた自分の仕事が 1 つでもあれば「止まっていました」。そうでなく 1 つでも進行中なら「進めています」。どちらでもなければ作業なし。人の返事を待つ仕事は進行中に数える。ほかの会話の仕事が止まっていても「止まっていました」にしない。
- 待ちのときも 1 行目は「進めています。いまは○○を待っています（あと約 N 分）。」と書く。「待っています。いまは」で始めない（待ちも進行中に数える）。人の返事を待つときは「進めています。いまは最後の問いへのお返事を待っています。」と書く。
- 許しや決めを頼むときは、表の後ろ、最後の段落に問いだけを置く。
- 同じ頼みのとき: 「それはいま進めている○○と同じです。続けています」。
- 表の見出しは「段・状態・残り・根拠」、状態は「済み／今／これから／止まっていた」。人の返事を待つ仕事は「お返事待ち」、ほかの会話から聞いた仕事は根拠に「伝聞」と書く。進捗の表は「残り」の欄を持つ表で、門が状態の欄を読むのはその表の中だけ（過去の事件の表に「状態」の欄があっても読まない）。
- 直前の入力が英語（自動の知らせなど）でも、1 行目から日本語で書く。
- 内部の略号や内部用語を報告に出さない。ふつうの言葉で言う。
- 問いの目的ごとの型（5 の表）は、状態の 1 行目のすぐ次に置く。理由を聞かれたら「原因は○○です。」、選んでほしいときは「決めてほしいことは N 件です。おすすめは○○です。」、できるかを聞かれたら「できます。約 N 分です（根拠: ○○）。」。
- 「AI が自分で決めたこと」は 1 行 1 件で「○○にした。理由は○○。戻すには○○。」と書く。無ければ「ありません」と書く。
