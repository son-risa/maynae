---
name: plain-writing
description: >-
  Steps for writing documents for a reader (explanations, specs, reports, requests for a decision) and for reviewing them after writing.
  Check the text type by type for unclear forms; for analogies, the AI proposes options and their gaps, and the writer compares and chooses.
  Use when writing or fixing a document, or writing text that asks a person to decide.
egress: none   # nothing leaves; reads only the document being written
purpose: reduce the places where the reader gets lost or misunderstands, before and after writing
goals:
  - before writing, decide the reader and the point to convey
  - find and fix unclear forms with the per-type checks
  - for analogies, the AI proposes options and gaps, and the writer compares and chooses
  - the final judgment of good or bad is made by a person (do not let the AI decide)
constraints: []   # no constraints imposed from outside (laws, terms, customer rules are outside this skill)
---

# Plain writing manners

This skill is the procedure for making a document easy for its reader. The manners (where to look and how to fix) are the table and the rules below; there is nothing else to read.

Write in the language the reader uses. **When writing Japanese, also follow the section "日本語で書くときの決まり" at the end; it is kept in Japanese because its rules only make sense for Japanese text.**

## 0. Two principles
Every check serves these two. When in doubt, come back here.

1. **Enjoyable and easy to stay focused on.** The reader reads to the end without losing focus. Use familiar scenes and story form, and write why things happen. The enjoyment comes from the topic itself (do not hook the reader with decoration unrelated to the point).
2. **Correct wording that does not get in the way of correct understanding.** Choose words the reader will not misread. Do not change the content to make it easier.
   When using an analogy, check the following (the viewpoints for comparing in step 3):
   - Decide first the relation you want to convey (map the relation between things, not their looks).
   - Do the direction and purpose of the analogy's structure match the point? (Are the protector and the protected swapped? Has the purpose of the mechanism shifted? E.g. talking about prevention using something that only notifies.)
   - Write where it breaks down (where the analogy stops applying).
   - Will different readers picture it differently?
   - Do the properties you want to convey map one-to-one to the analogy's properties, with nothing missing or extra?
   - The quality of the wording itself (even if the analogy fits, fix sentences that are hard to read).

## 1. Decide before writing
1. Write the **reader** in one sentence (e.g. "an office worker using this tool for the first time", "an engineer building the mechanism").
2. Write the **point to convey** in one sentence: what you want them to understand, and what changes for the reader once they do.
3. For a request for a decision, write first, in one line, **what you want decided**.

Without a decided reader and point, you cannot decide which way of writing is better.

## 2. Per-type checks (after writing)
Look at the text by the types below. If one applies, fix it as shown on the right.

| Type | Where to look | Fix |
|---|---|---|
| Undefined terms | Coined words, internal IDs and numbers, symbols, abbreviations, jargon from other fields used toward the reader | Do not use them. If you must, add a one-line definition or an everyday example where they first appear. Put a name next to an ID |
| Shifted connotation | Strength, scope, tense or money connotations that drift from the point (e.g. writing "overstated" when the point is that something is missing) | Say the point in one word and write with that word. For evaluative words, state in the same sentence which axis they are about |
| Conclusion only | Writing only the conclusion or facts without the premise, mechanism, or effect on the reader | Write in the order "premise → therefore → conclusion → what changes for the reader" |
| Unanswerable question | Does a request for a decision have options, a recommendation, and what happens if each is chosen? | One question per sentence. Make it answerable just by choosing |
| Writer's history | Bringing in versions, corrections or internal events the reader does not know | Write only the current form. Keep the history in the records |
| One word for several things | Does one word point to two or more things? | Split the word and call each by its own name. Put the definition in one place |
| Wrong content | Where someone said "I don't understand", is the content wrong rather than the wording? | Before rephrasing, re-measure the claim of that sentence. If it fails twice in the same place, suspect the content |
| Analogy | Does the thing in the analogy bring properties that do not fit the point? | Choose by the procedure in 3 below |
| Long sentence | A sentence that the reader has to hold in mind to the end | Split it. One sentence, one point |

**Sweep the forms a machine can find with the checker first**:

    node <this plugin's location>/bin/plain-lint.mjs [--json] [--medium <name>] <document.md>

(From this skill's folder it is `../../bin/plain-lint.mjs`. It runs on plain node with no dependencies.) It lists, with line numbers and types:

- in any language: undefined internal names, such as `a.b.c` (a dotted name in a code span), internal numbers without a name (`ABC-12`), abbreviations without a definition on first use, and sentences longer than 120 characters;
- in Japanese text only: writer's history, questions without options, nominalized verbs, and 「気づく」「効く」 (see the Japanese section).

With `--medium mail|handwritten|word|slide|message` it also checks the text for where it will be copied: Markdown marks that would show as they are, arrows and marks a handwritten note or a phone message does not carry, line length for a handwritten note or a slide, and a mail's subject line and closing.

Hits are candidates; read them and decide (the rewording may be on another line). The checker does not judge things like whether an analogy is good. It prints how many prose lines had no Japanese; for those lines only the language-independent checks ran, so "0 candidates" on an English document does not mean it is clear. Apply the per-type checks above to them yourself.

**Reporting rules** (long caveats make a report go unread)
- For each claim, add its source in one word (counted myself / a subagent's report / another record / estimate). Do not write another session's or a subagent's report as if you checked it yourself.
- When you write "estimate" for a number you have not finished checking, say in the same sentence that it is unfinished. Do not give the number first and add how far you got in the next sentence: the reader may take the number alone. Not "There will be about 20 in total. I have read 30 of the 200 so far." but "Having read 30 of the 200, I estimate about 20 in total" (「200 件のうち 30 件まで読んだ時点で、全体では 20 件くらいの見込みです」). The gate hearsay-guard reads only Japanese words here: 「見込み」 together with 「途中」 or 「N 件中 M 件まで」 counts as stating scope; 「見込み」 alone does not.
- For a negative, name where you looked ("0 in [place]", not "none"). Write "all" as numbers ("12 of 12").
- Put caveats in the sentence, in a few words. Do not list breakdowns of the checked scope or apologies as a table at the end of a report (breakdowns go in a separate record).

## 3. Choosing an analogy (division of work between the writer and the AI)
1. The writer writes the **reader** and the **point** in one sentence each (same as 1).
2. **The AI proposes several analogies.** For each, it adds:
   - 2–3 properties of the thing in the analogy
   - which parts of the point this analogy does not convey
   - misunderstandings the reader is likely to draw
   - places where readers will picture it differently (e.g. whether a security camera also records sound)
3. **The writer compares and chooses.** The answer is "the analogy is adequate / insufficient / cannot judge (reason)".
4. If needed, the AI proposes a fix, and the writer evaluates it.
5. Next to the adopted analogy, **also state in plain words** the important properties for the point (do not rely on the analogy alone).

**Why the AI does not decide good or bad**: in a small trial, the AI found the same gaps as people did, but which of "adequate / insufficient" to pick given those gaps did not match the people's choice. The AI and the people also pictured the analogy's object differently.

## 4. When verifying (for the person running a trial)
1. Give the gap-finding role to a separate AI, and have it list only gaps and misunderstandings, without filling in the verdict (adequate / insufficient). If one agent both finds and decides, it finds fewer.
2. A person chooses adequate or insufficient.
3. Write the trial's rules and predictions before running. Let an agent other than the maker judge, with versions and sources hidden. Pass the readers' answers verbatim. Run the correct version fresh for each version, too.

## 5. Recording the unclear spots you found
Record unclear spots you find while writing in one line (material for adding to these manners).

    sentence / place / before / after / reason / what happens

## 日本語で書くときの決まり（日本語の文にだけ意味があるので、日本語のまま置く）
- 動詞を名詞にしない（「確かめを通る」でなく「通るたびに確かめる」）。誰が・何を・どうする の形で書く。
- 決まった手順で動くもの（試験・検査・門）に「気づく」を使わない。「反応する」と書く。
- 判定の欄に「効く／効かない」を使わない（「役に立つ」と逆に読まれる）。「妥当／不十分／判断できない」を使う。
- 否定は探した所を名指す（「無い」でなく「〔所〕に 0 件」）。「全部」は数で書く（「12 本のうち 12 本」）。
- 断りは文の中に一言で入れる。
