---
name: research-manners
description: >-
  Steps for research (searching, counting, checking, reading rules) and for returning the results to a person.
  Before researching, decide what to look for and how far; before replying, check against the 10 NG items.
  Use before saying "there is none", "that is all" or "I checked", before borrowing a number, and before writing about terms or laws.
egress: none   # nothing leaves; reads only what is being researched and this skill
purpose: return research results in a form that shows how far they can be trusted
goals:
  - before researching, decide what to look for, how far to search, and how to check
  - before replying, check against the 10 NG items
  - return the searched scope and the unsearched scope together with the result
  - before fixing a bug, write its definition, the steps that make it, and the place to fix
constraints: []   # no constraints imposed from outside (laws, terms, customer rules are outside this skill)
---

# Research manners

This skill is the procedure for returning research results in a form that shows how far they can be trusted.
If plain-writing is the manners of "how to write", this one is the manners of "how to research", which comes before it.

Reply in the language the person writes in, not the language of tool output or notices.

## 1. Decide before researching
1. Write **what to look for** in one sentence (e.g. "Is there anywhere else that reads this setting?").
2. Write **how far to search** (locations, period, file types). Check here, too, the places a tool silently skips (ignore settings, binaries, listing caps).
3. Write **how to check**. If counting, prepare two different ways of counting.

## 2. Check before replying (10 NG items)
If one applies, fix it as shown on the right before replying.

| # | NG (do not) | Example | Fix |
|---|---|---|---|
| 1 | Look in one place and decide "there was none" | Looking at one shelf and saying "that book is not in the house" | Name where you looked and write "0 in [place]". If you did not look elsewhere, say so |
| 2 | Count places the tool did not look at as "searched" | A search tool silently skips ignored files and binaries | Check what the tool skips by default, and do not count skipped places as searched |
| 3 | Use a number counted over a different scope as is | Using "10 of 30 in the class" as "a third of the school" | With a borrowed number, write what was counted (the denominator) |
| 4 | Count twice the same way and say "checked" | Two people write the same formula and both make the same mistake | Count a different way and see whether the two agree |
| 5 | Trust a remembered rule of thumb over a measured number | Measuring that a job is ten times slower than usual, then planning with the usual time from memory | When a measurement and a belief disagree, take the measurement and measure again |
| 6 | Write a length or size you did not measure | Writing "it took about a year" when the records show a month | Measure periods, sizes and ratios before writing them. If you cannot, label them as an estimate |
| 7 | Blur something you checked into "it might be" | Restating, unsure, even what you saw and checked yourself | State what you checked plainly. Label only what you did not check as an estimate |
| 8 | Keep only the answer, without how you found it | Finding a cause by reading the code but recording "found by running it" | Write how you found it (read / ran / counted) together with the result |
| 9 | Write "not prohibited" without reading the whole rule | Reading one section of a library's license and writing "this use is not prohibited" | Read the whole text before writing. If there are parts you did not read, say so |
| 10 | Take a listing that stopped partway as "that is all" | A search page shows at most 100 results, and exactly 100 came back | Check the listing's cap; if it stopped exactly at the cap, treat it as "there may be more" |

For parts of 1 and 10 (saying "none" or "all" after a search without stating the scope, or after the output was cut), the gate hearsay-guard reacts. For 2 no gate reacts; cut-note only attaches a note to the result saying what the search did not look at (it does not stop anything). Some forms get no gate reaction at all, so do the check with this table.

## 3. How to reply
- With the result, write one line each for **the searched scope**, **the unsearched scope** and **how you found it**.
- Follow the reporting rules of skill plain-writing (put caveats in the sentence, in a few words; breakdowns go in a separate record).

## 4. Before fixing a bug: define it, write the steps, choose the place
Before a fix, or before reporting that something was checked, write these three in order.
1. **Define the bug.** Who, in which state, gets what, and what should happen instead. Write the state as the shape of the data; do not restate it in everyday words.
2. **Write the steps that truly make that state.** One operation per line, and check in the code how each one changes the state (that nothing else clears it first). Then remove the fix and see the same steps turn red.
3. **Choose the place to fix.** Compare where the state is born with the shared layer that should judge it, and fix where it works at the root. When the report comes from someone else, ask how it came to be (who wrote it, why it was missing, whether it could have been avoided) before choosing.

What happened: a bug was "a notice reaches a person who is still on the list but can no longer read the conversation". It was restated as "a person removed from the group" and checked by removing them from the list. The check was green but never went through the fix, and the explanation was wrong too.
