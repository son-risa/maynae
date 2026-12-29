---
name: requirements-manners
description: >-
  Steps for turning an existing system into requirements, requirement details (rules that a test can turn red) and documents:
  what to decide first, the order of the inventory, the seven lists, non-functional requirements, requirement details, the ledger, documents, CI and weekly upkeep.
  The rules on what to write live in req-tools (rules/rules.md, rules/nonfunctional.md, placement.md); this skill holds only the order and the stumbles met so far.
  Use before starting requirements work on a system, before handing a stage of it to another agent, before adding a system's ledger or CI, before changing the behaviour of a system that already has them, and before taking in code from an upstream.
egress: none   # nothing leaves; reads only the system's code, the req-tools rules and this skill
purpose: bring a system to requirements, requirement details and documents in an order where each stage can be checked against the one before
goals:
  - before starting, decide the placement, public or not, the naming, the first numbers and the type of system
  - build the inventory with commands before writing the seven lists, so every item can be checked to appear exactly once
  - write each requirement detail at the size one test assertion can turn red, and check the red comes from that assertion
  - keep the stumbles of each stage in mind, so the same rework does not happen again
constraints: []   # no constraints imposed from outside (laws, terms, customer rules are outside this skill)
---

# Requirements manners

This skill is the procedure for turning a running system into requirements, requirement details and documents.
**What to write** is decided by the rules in req-tools: `rules/rules.md`, `rules/nonfunctional.md` and `placement.md`. This skill does not copy them; it names their sections. It holds only **the order of the work** and **the stumbles** met at each stage.

The stumbles come from two systems that went through this work (rust-idp and amate-apple) and from one trial on req-tools itself, where an agent that knew nothing else was given only these steps.

A "requirement detail" below is one sentence of behaviour that would hurt if it broke, small enough for one test assertion to turn red. The "ledger" is the set of files that ties each requirement detail to the tests that guard it and to the ways of breaking the code that those tests must catch.

## 0. Decide before starting

| Decide | Default | Stumble |
|---|---|---|
| Placement | Follow `placement.md`: the seven lists, non-functional requirements and requirement details in the system's repository under `requirements/data/` (if a place already exists, map it); the ledger in the folder `placement.md` names; documents under `docs/` | The ledger's place changed three times on one system, and each move meant fixing paths, gates and CI. Decide it with `placement.md` first |
| Public or not | Follow the repository. If public, write the ledger to a level that may be public too | Monitoring thresholds, people's names and production client ids do not go on the public side. Before writing, check against the list of words not to publish (`placement.md`, section on the check before publishing) |
| Public name for the rules | "requirement detail" (RD) | Changing the name later means fixing every page, document and CI message |
| First numbers | Start at 1 for each kind of id. If an earlier draft exists, continue from its last number | Never reuse a number. amate-apple started after the numbers of an earlier draft so the two could not be confused |
| Permission to write the ledger | The owner's permission word, with an end date | Change the ledger only after getting the owner's permission word, and do it with the Edit tool. If a gate stops you, do not take another route; ask the owner |
| Commit author on a public repository | A noreply address | Before committing, set the author to a noreply address (`git -c user.email=<noreply address> commit ...`). Before pushing, check with `git log --format=%ae`. In the trial, a commit with a personal address sat on a public branch for a short while |
| Type of system | One of: web service, app on a device, hook gate, CLI tool | The shape of the seven lists depends on the type (`rules.md`, the "how to build for ..." sections). Decide the type first and read the matching section. A section for CLI tools is planned to be added to req-tools |

## 1. Build the inventory from the code

Before writing the seven lists, list with grep everything a row can come from. The seven lists are checked by "every item of the inventory appears exactly once somewhere", so the inventory comes first.

1. Entry points: API routes, AI tools, screens, CLI commands and their arguments, internal triggers (cron, start-up). For a CLI tool, split entry points by each argument that changes the kind of output, and count scripts and the workflow steps that call the tool as entry points too.
2. Settings read: environment variables, fields of setting files, settings in the database, arguments.
3. Outward connections: calls going out, outside repositories or services read.
4. What the system holds: database tables, files outside the database, temporary files.
5. Tests: the list of test names per runner (the command made here later becomes the `list` command in `drift.json`).
6. For an app on a device: the six places to pick from in `rules.md`, section "how to build for an app that runs on a device".

Stumbles:
- Even when the writer thinks the list is "everything", some entry points fall outside it. Build the inventory with commands (grep, awk) and keep the commands. Let the script give the counts (`rules.md`, common rule 1).
- Record the commit the inventory was read at (`rules.md`, common rule 9). rust-idp wrote it at one commit, and the locations drifted afterwards.

## 2. Write the seven lists

Write them in this order; later lists point at ids in earlier ones.

1. Thing x operation x permission (the central table). Entry points are children, operations are parents.
2. Settings, then outside systems, then outside thing x operation, then the data model.
3. Screens. For a type with no screens, write why there are none (in `links.json` or in a "not needed" file).
4. Procedures (one per purpose; these are not part of the ledger).

Each time you write, run the system repository's own check (in rust-idp, `check.ts`) and req-tools' `links.ts`.

For a CLI tool, the trial decided: the "who" column has two values, operator and the system itself, not split by relation; screens are left out, and because `links.ts` ends with 1 on an empty list, the list is removed and the reason written in `_screens` of `links.json`; the data model follows `rules.md` rule 17 (no database); the list of routes (`routes.md`) is built from the commands and the workflow steps.

Stumbles:
- Locations (file:line) drift when the code changes. rust-idp added `place_text.json` (a marker text for each line) and `check.ts --fix` later. Decide the location column from the start and attach a marker. A tool for these markers is planned to be added to req-tools; in the trial the agent wrote its own.
- A path written in a text column (why, notes) is not checked. Write paths only in the location column.
- Writing a two-way link by hand on both sides drifts. Write one side and derive the other with a script (rust-idp's README, "keep a link in one place").
- Do not delete rows that get no requirement detail. Give them a reason (English and Japanese) and list them in one file (rust-idp's `no_detail.json`, `settled` in `links.json`). Count them apart from gaps.
- Checking the procedures with `build.ts` needs the page config. Make the page config in this stage, not at the end.

## 3. Non-functional requirements

Follow `rules/nonfunctional.md` and sort the items of IPA's non-functional requirement grade (2018). **Make the sorting table first**; it is kept on the non-public side. Without it, the `ipa` field of each non-functional requirement stays empty. Each non-functional requirement has a way to check it (ci, test or manual).

Stumble: many end up "manual only". `links.ts` counts "none" and "manual only" apart, so look at the counts before deciding which to move into CI.

## 4. Write the requirement details

### Before reading the holes one by one

A hole is a row or a route that no promise holds; req-tools' `links.ts` counts them. Before anyone reads them one at a time, look for a table that can already close them, such as an upstream's routes with the promises that hold them.

1. Count how many holes the table closes with req-tools' `tablefit.ts`. It writes nothing.
2. If it closes any, copy the table into the system, with the commit it came from, and name it in `links.json` (`upstream`). `links.json` names one table: if it already names another, merge the two into one file, or the holes the old one closed come back. If the system's list of routes has the method, name that column too (`upstream.method`; `--method` when counting), or a route with another method closes the hole.
3. Read only what is left. When many promises are left to read, `bundle.ts` groups them so that shared code is read once, `tasktext.ts` checks the task text before it goes to the readers, and `verdicts.ts` checks their answers before any goes into the ledger.

A hole closed this way rests on the upstream's promise, not on a test in this system. In amate-apple, AMATE's table (130 routes with promises) took the holes from 217 to 10, and none of the 207 had to be read.

### Writing them

1. For each row of the seven lists, write in one sentence the behaviour that would hurt if it broke, in English and Japanese. Put the row's id in `from`.
2. Make each one small enough for one test assertion to turn red.
3. Start with the operations named in the procedures that have no requirement detail yet (`rules.md`, procedure rule 11).
4. After writing, run the system repository's check (overlapping ids, both languages present, `from` exists).

Stumbles:
- The canonical text of a requirement detail is the `ja` of the RD; the ledger does not hold the text. To catch text changed without going through the ledger, put `text_sha256` in from the start (rust-idp added it to 169 entries later; get the values with `drift.ts --hashes`).
- A behaviour you wrote may not exist in the code (a gap). Decide per item: fix it, or close it with a reason. rust-idp closed 29 such items with reasons.
- A behaviour that cannot be put under a test quickly (for example, behaviour inside a workflow's YAML) does not become a requirement detail; leave it as a gap with a reason and leave its number unused. In the trial, 4 of 23 had no guarding test: tests were added for 3, and the fourth was taken out this way.

## 5. Build the ledger

Place the ledger files in the folder `placement.md` names. Copy the shape of each entry from amate-apple's ledger. The files hold, in roles:

| Role | Contents |
|---|---|
| Requirement details | id, `detail` (the RD), `state`, `from`, `check` (the guarding tests), `break` (how to break it, in words), `origin` (the commit it came in), `text_sha256` |
| Tests | id, `name` (the full name as the runner lists it), `runner`, the requirement details it guards |
| Ways to break | `file`, `find` (exactly once in the file), `replace`, `expect_red`, `why`, the requirement detail |
| Runners | per runner, `cmd` (a script in the ledger's folder), `timeout_s`, `output: tap` |
| Target | `name` and `synced` (the last main commit within the range read) |
| Unbound | tests and routes decided not to tie to a requirement detail, with reason and date |

Steps:
1. For each requirement detail, find the guarding test. If none, write the test (the test PR first, the ledger after).
2. For each requirement detail, write at least one way to break it. `drift.ts` checks that `find` is in the file exactly once.
3. With `run.sh --baseline`, check that applying each break turns the `expect_red` tests red.
4. For each red, open the first failing assertion in the TAP output and see whether it is the assertion that checks the requirement detail's sentence.

Make steps 3 and 4 a script rather than applying breaks by hand: apply each break to a copy, run the tests, and list whether the intended test went red and on which assertion line it first failed. In the trial this script went through all 22 breaks in one run.

Stumbles:
- Red for the wrong reason: reds that failed in setup, in a precondition assertion, or in another requirement detail's assertion were being counted. One rust-idp test looked red only because it failed while rebuilding its test material.
- The same test content tied twice under two names (in rust-idp). Look at the content, not only the name.
- Breaking runs with xcodebuild or cargo are heavy. Count the breaks and estimate the time from today's numbers before running.
- Write counts as "valid N (retired M, total K)". Do not count keys such as `_why` and `_schema`.

## 6. Documents

Write the six things in `placement.md`, section "what every document must contain" (overview, structure and outside systems, requirements, requirement details, operation, terms). Generate the tables of requirements and requirement details from the ledger; do not write them by hand.

## 7. CI that checks the lists

1. System repository: make the requirements check (shape, ids, `from`, locations, generated files match the ledger) a CI job.
2. req-tools: add `systems/<name>/links.json`, `drift.json` and `run.sh`, and add the system to `.github/workflows/systems.yml`.
3. Start by counting only. Look at the counts before deciding what turns red.

Stumbles:
- Making a workflow with `paths-ignore` a required check stops PRs that touch only docs. amate-apple has no required check and writes the green result in the record before merge.
- For a system where most routes have no requirement detail, use `newRoutes: {"show": "count"}`.
- Running tests only on a Mac misses differences from GNU tools (`mktemp -t` needs X's in its template; found in review). Do not merge until the PR's CI is green.

## 8. Review and merge

- Open the PR as a draft, and make it ready and merge only after the review is recorded.
- Review a ledger PR at the depth used for a gate's core. For a PR that does not change production code, stop the deploy run.

## 9. Afterwards (weekly)

Clear the three kinds of "not yet tied to the ledger" that `drift.ts` reports (new tests, routes not reached from any requirement detail, code after `synced`) with steps 1 to 4 of req-tools' README, section "how to fix what is not tied".

Right after the first ledger is built, many existing tests appear as not tied (40 in the trial). They do not turn anything red. Tying them or writing their reasons into the unbound file can wait for the next round.

## 10. When you change the system later

One fix to one problem goes in one pull request, in this order:

1. Requirement: change the row or the requirement detail that says what the system should do. If the behaviour stays as it was, there is nothing to change here; go to the last paragraph.
2. Promise: change the ledger's promise that points to it, or add one. Do not rewrite a promise so that it fits code already written.
3. Test: write or change the test that guards the promise, run it before touching the code, and see it fail for the reason you expect.
4. Code: fix it until the test passes.
5. Target: once the code passes, add or fix a way to break it (a target) and tie the target to the promise. Not earlier: a target names text that must be in the file exactly once, and new code has no such text until it is written.
6. Mutation test: break the code with the target and see the test fail, at the assertion that checks the promise (as in step 4 of section 5). If it stays green, first check that the target really breaks what the promise says. If it does, fix the test. If it changes no behaviour, or breaks something another promise covers, fix the target and write why. Do not swap the target only to get a red.
7. Documents: change the page in every language it is kept in, which can go alongside steps 3 to 6. Rebuild the generated tables after step 6.

In the system's CI, `drift.ts --pr` of req-tools names the code that changed without its promise, requirement or page. The settings are in the system's `.vicara/follow.json`; req-tools' README, section "Looking at a pull request", describes the fields. Start with `"mode": "list"`, count how often it is wrong on past pull requests, and only then decide whether to use `"fail"`.

When the behaviour stays as it was (a rename, a comment, a faster way to the same result), write the reason in the commit message on one line: `No-Change: <name>: <reason>`. Do not use it to put the update off. The check does not read whether the new text is right; the reviewer does.

### Tests that arrive from an upstream

If the system takes in code from an upstream project, that project's tests arrive with it. Use them as material for requirements and as an index. Do not tie them all to promises.

1. Index: read the behaviour each upstream test file checks and put it in the seven lists. In the ledger's folder, keep one line per file with the requirements it belongs to and its kind. This line is not a tie.
2. Kind: ask whether the test goes through an entry that a person or another system uses (an HTTP route, a CLI, the assembled program, a drawn screen). If it does, it is A. A test that calls an inner part directly is a unit test, even with a real database: B with a real database, C with a stand-in server or a child process, D for the rest.
3. Choose the test from the promise, not a promise for each test. When a promise needs a test, pick an A from the index and tie it. Only when there is no A, tie a B and write the reason in the promise (for example, the database itself keeps one organisation's rows from another). Do not tie C or D. With neither A nor B, write the test yourself (section 5, step 1).
4. An A that is left over: find its requirement in the index. If no promise states the behaviour the test checks, add one in the words of the requirement and tie the test to it. The test is green from the start, so also write a way to break it and see the red (section 5, steps 2 to 4).
5. A promise that already has a test gets one more only when a way of breaking the code stayed green and you have measured that the A turns it red.
6. Leave the rest untied. At each take-in, run them all and read the list of tests that are new, disappeared or changed. For the new and changed ones, redo steps 1 and 2 first, since the kind may have changed, then step 4 for those that are A. If a tied test disappeared or no longer checks its promise, choose again by step 3. Section 9 does not ask for a tie or a reason for each of them.

## When handing a stage to another agent

Decide the path of the file the agent will produce, and check yourself whether that file exists. Do not wait only for the agent's reply. In the trial, the agent's file was finished but the agent said "waiting for the run to end" and went silent, and the caller did not notice for a long time.

## Time

The only measure so far is a rough figure from one trial (a CLI tool of about 2,000 lines; stages 1 to 4 took about 40 minutes). Other stages were not measured; estimate them from your own numbers before starting.
