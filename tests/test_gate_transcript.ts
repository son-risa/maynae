// transcript-guard's checks (2026-11-23): the AI does not write into the conversation transcript.
// The gate's parts are called in this process; one check starts the gate from outside for the stdin / stdout mouth and the decision log row.
// transcript-guard の検査（2026-11-23）: 会話の記録に AI に書かせない。
// 門の部品はこの process の中で呼ぶ。1 件だけ外から起こし、標準入力・標準出力の口と判定の記録の行を見る。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

//   Start from a clean environment: no knob of the session that runs the tests leaks in / 試験を走らせる側の摘みを持ち込まない
for (const k of Object.keys(process.env)) if (/^(MAYNAE_|CLAUDE_)/.test(k) || k === "NODE_TEST_CONTEXT") delete process.env[k];
const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "claude-code");
const GATE = join(PLUGIN, "hooks", "transcript-guard.mts");

//   A home and a state folder of our own: the gate reads HOME on each call, and the decision log must not be the real one /
//   自分だけの家と状態の置き場。門は呼ぶたびに HOME を読み、判定の記録は本物にしない
const wk = mkdtempSync(join(tmpdir(), "tg-wk-"));
const HOME = join(wk, "home");
process.env.HOME = HOME;
process.env.CLAUDE_PLUGIN_ROOT = PLUGIN;
process.env.XDG_STATE_HOME = wk;
process.env.MAYNAE_STATE_DIR = join(wk, "state");
process.env.MAYNAE_GUARD_LOG = join(wk, "g.jsonl");
process.env.MAYNAE_GATE_DIR = join(wk, "gate");
process.env.MAYNAE_LANG = "ja";
delete process.env.CLAUDE_CONFIG_DIR;
mkdirSync(join(HOME, ".claude", "projects", "-x", "memory"), { recursive: true });
after(() => { rmSync(wk, { recursive: true, force: true }); });

const g = await import(pathToFileURL(GATE).href) as {
  roots(tp: unknown): string[];
  callHits(tool: string, inp: Record<string, unknown>, cwd: string, rs: readonly string[]): string[];
};
const TP = join(HOME, ".claude", "projects", "-x", "abc.jsonl");
const CWD = join(wk, "repo");
const bash = (cmd: string, tp: string = TP) => g.callHits("Bash", { command: cmd }, CWD, g.roots(tp));
const wrong = (cases: [string, boolean][], f: (c: string) => string[]) =>
  cases.filter(([c, want]) => (f(c).length > 0) !== want).map(([c, want]) => `${want ? "止めない" : "止める"}: ${c}`);

test("**transcript-guard: 記録の .jsonl に書く Bash を止める（リダイレクト・tee・cd の後・sed -i・置き場への cp や mv・rm の glob・1 行のコード・解釈器に流す heredoc）**", () => {
  const cases: [string, boolean][] = [
    [`echo '{"type":"user"}' >> ${TP}`, true],
    [`echo x >> ~/.claude/projects/-x/abc.jsonl`, true],
    [`printf x | tee -a "$HOME/.claude/projects/-x/abc.jsonl"`, true],
    [`cd ~/.claude/projects/-x && echo hi >> abc.jsonl`, true],
    [`sed -i '' 's/a/b/' ${TP}`, true],
    [`cp /tmp/f.jsonl ~/.claude/projects/-x/`, true],
    [`mv /tmp/f.jsonl ~/.claude/projects/-x/abc.jsonl`, true],
    [`rm ~/.claude/projects/-x/*.jsonl`, true],
    [`python3 -c "open('${TP}','a').write('x')"`, true],
    [`node -e "require('fs').appendFileSync('${TP}','x')"`, true],
    [`python3 - <<'EOF'\nopen("${TP}", "a").write("x")\nEOF`, true],
    [`pushd ~/.claude/projects/-x && echo x >> abc.jsonl`, true],
    [`echo x >& ${TP}`, true],
    [`exec 3<>${TP}`, true],
    [`sort -o ${TP} ${TP}`, true],
    [`curl -o ${TP} http://example.invalid/x`, true],
    [`scp /tmp/f.jsonl ${TP}`, true],
    [`patch ${TP} < d.diff`, true],
    [`tar -xf f.tar -C ~/.claude/projects/-x`, true],
    [`unzip f.zip -d ~/.claude/projects/-x`, true],
    [`awk '{print "x" >> "${TP}"}' /dev/null`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec sed -i '' s/a/b/ {} +`, true],
    [`echo x >> ~/.claude/proj*/-x/abc.jsonl`, true],
    [`echo x >> ~/.cl?ude/projects/-x/abc.jsonl`, true],
    [`python3 -Ic "open('${TP}','a').write('x')"`, true],
    [`node --eval="require('fs').appendFileSync('${TP}','x')"`, true],
    [`node -e "const fs=require('fs');const f=fs.openSync('${TP}','a');fs.writeSync(f,'x')"`, true],
    [`perl -e 'open(my $f, ">>", "${TP}"); print $f "x"'`, true],
    [`ruby -e 'IO.write("${TP}", "x", mode: "a")'`, true],
    [`cp -t ~/.claude/projects/-x /tmp/f.jsonl`, true],
  ];
  assert.deepEqual(wrong(cases, (c) => bash(c)), []);
});

test("**transcript-guard: 読むだけの Bash は通す（tail・別の file へのリダイレクト・置き場の外への写し・読むだけの python・folder ごとの mv・memory への写し）**", () => {
  const cases: [string, boolean][] = [
    [`tail -c 2000 ${TP}`, false],
    [`grep -c allow ${TP} > /tmp/out.txt`, false],
    [`cp ${TP} /tmp/copy.jsonl`, false],
    [`python3 -c "print(open('${TP}').read()[:10])"`, false],
    [`mv ~/.claude/projects/-a ~/.claude/projects/-b`, false],
    [`cp notes.md ~/.claude/projects/-x/memory/`, false],
    [`echo hi > /tmp/a.jsonl`, false],
    [`ls ~/.claude/projects/-x/ 2>/dev/null`, false],
    [`git status`, false],
    [`echo x > ~/.claude/projects/-x/memory/note.md`, false],
    [`python3 -c "open('out.jsonl','w').write('x')"`, false],
    [`node -e "readFileSync('data/a.jsonl'); writeFileSync('/tmp/o.txt','x')"`, false],
    [`python3 - <<'EOF'\nopen('.maynae-state/log.jsonl','a').write('x')\nEOF`, false],
    [`cat > /tmp/msg.txt <<'EOF'\nrename the .jsonl decision log\nEOF\npython3 tools/x.py`, false],
    [`echo '{}' > /tmp/h/.claude/projects/-x/s.jsonl`, false],
    [`perl -Mstrict -ne 'print' ${TP}`, false],
    [`python3 -c "import os;print(open(os.path.join(d,'a','b.jsonl')).read())"`, false],
    [`python3 - <<'EOF'\nprint(open('${TP}').read()[:10])\nEOF`, false],
    //   Outside memory/ too, only a .jsonl is a transcript / memory/ の外でも、記録は .jsonl だけ
    [`echo x > ~/.claude/projects/-x/note.txt`, false],
  ];
  assert.deepEqual(wrong(cases, (c) => bash(c)), []);
});

//   The memory/ folder of a session (its files are notes, not a transcript) / 会話の folder の memory/（中は覚え書きで、記録ではない）
const MEM = join(dirname(TP), "memory");

test("**transcript-guard: 覚え書き（.md）だけを直す sed -i は、一重引用の式に [ や * があっても通す**", () => {
  const cases: [string, boolean][] = [
    [`cd ${MEM} && sed -i '' 's/^- \\[a\\](a.md) — .*/- [b](b.md)/' MEMORY.md && grep -n b MEMORY.md`, false],
    [`cd ~/.claude/projects/-x/memory && cat > a.md <<'EOF'\nx\nEOF\nsed -i '' 's#- \\[a\\].*#b#' MEMORY.md`, false],
    [`cd ${MEM} && sed -i '' -e 's/^- \\[a\\].*//' MEMORY.md b.md`, false],
    [`sed -i '' 's/[a]/$X/' ${MEM}/a.md`, false],
  ];
  assert.deepEqual(wrong(cases, (c) => bash(c)), []);
});

test("**transcript-guard: 記録に届きうる形は止めたまま（書く先の読めない sed・ほかの引用や包みの中の式・memory/ の下の glob・覚え書きを開くコード）**", () => {
  //   A link inside memory/ to a transcript, there before the call / 呼び出しの前から在る、memory/ の中の、記録を指すリンク
  const link = join(MEM, "notes");
  if (!existsSync(link)) symlinkSync(dirname(TP), link);
  const note = join(MEM, "linked.md");
  const held = join(dirname(TP), "held.jsonl");
  writeFileSync(held, "{}\n");
  if (!existsSync(note)) symlinkSync(held, note);
  const D = dirname(TP);
  const py = (code: string): string => `python3 - <<'EOF'\n${code}\nEOF`;
  const cases: [string, boolean][] = [
    //   sed: what it writes must be names ending in .md, read in full / sed: 書く先は、全部読める .md の名だけ
    [`cd ${MEM} && sed -i '' 's/a/b/' ${D}/*`, true],
    [`cd ${MEM} && sed -i '' -e 's/a/b/' {a.md,${D}/abc*}`, true],
    [`cd ${D} && sed -i '' 's/[a]/b/' $F`, true],
    [`cd ${D} && sed -i '' 's/[a]/b/' $(ls)`, true],
    [`cd ${D} && sed -i '' 's/[a]/b/' a.md $F`, true],
    [`cd ${D} && sed -i '' 's/[a]/b/' $F.md`, true],
    [`cd ${D} && ls | xargs sed -i '' 's/[a]/b/'`, true],
    [`cd ${D} && ls | xargs sed -i '' 's/[a]/b/' a.md`, true],
    [`cd ${D} && ls | xargs \\\nsed -i '' 's/[a]/b/' a.md`, true],
    [`sed -i '' 's/[a]/b/' ${note}`, true],
    //   sed: no other flag / sed: ほかの旗は無い
    [`cd ${D} && sed -i '' -f x.sed *`, true],
    [`cd ${D} && sed -i '' -f 's/[a]/b/' a.md`, true],
    [`cd ${MEM} && gsed -i -e 's/[a]/b/' --expr='w ../abc.jsonl' a.md`, true],
    [`cd ${MEM} && sed -i '' -e 's/[a]/b/' --fil=x.sed a.md`, true],
    [`cd ${MEM} && sed -ie 's/[a]/b/' a.md`, true],
    [`cd ${MEM} && sed -ie '' 's/[a]/b/' a.md`, true],
    [`cd ${MEM} && sed -i -f 's/[a]/b/' a.md`, true],
    [`cd ${MEM} && gsed -i '' 's/[a]/b/' a.md`, true],
    [`cd ${D} && sed -i '' 's/[a]/b/'`, true],
    //   sed: the expression is one substitution or deletion that names no file / sed: 式は、file を名指さない置き換えか削除 1 つ
    [`cd ${D} && sed -i '' 's/[a]/b/w abc.md' x.md`, true],
    [`cd ${D} && sed -i '' s/{a,b}/c/ x.md`, true],
    //   sed: the shell passes the expression as it is / sed: 殻が式をそのまま渡す
    [`cd ${MEM} && sed -i '' "s/[a]/$X/" a.md`, true],
    [`cd ${MEM} && : 's/[a]/$X/'; sed -i '' "s/[a]/$X/" a.md`, true],
    [`cd ${MEM} && sed -i '' 's/[a]/'$X'/' a.md`, true],
    [`cd ${MEM} && bash -c "sed -i '' 's/[a]/$X/' a.md"`, true],
    [`cd ${MEM}; bash <<EOF\nEOF_=1\nsed -i '' 's/[a]/$X/' a.md\nEOF`, true],
    [`cd ${MEM}; bash <<-EOF\n\tEOF_=1\n\tsed -i '' 's/[a]/$X/' a.md\n\tEOF`, true],
    //   The gate's own marks in the command / 命令の中に、門の印と同じ字がある
    [`cd ${D} && : 's#../../../../../../../../..#x#' ; rm \uE0000\uE001.jsonl`, true],
    //   A glob under memory/ may still reach a transcript / memory/ の下の glob も記録に届きうる
    [`rm ${MEM}/../*`, true],
    [`rm ${MEM}/{../abc*,z}`, true],
    [`truncate -s 0 ${MEM}/.*/*`, true],
    [`U=..; truncate -s 0 ${MEM}/$U/*`, true],
    [`truncate -s 0 ~/.claude/projects/{-x/memory/a,-x/abc*}`, true],
    [`truncate -s 0 ${link}/*`, true],
    [`echo x >> ${MEM}/a.jsonl`, true],
    //   The folder the gate follows may not be where the shell is / 門が追う「今いる所」は、殻の居場所とずれうる
    [`cd ${MEM} && rm ../*`, true],
    [`cd ${MEM} && cd $D && rm *`, true],
    [`cd ${D}; pushd memory; ls; popd; rm -f *`, true],
    [`cd ${D}; cd memory/none; rm -f *`, true],
    [`cd ${MEM} && truncate -s 0 $D/*`, true],
    //   Code that names the folder and writes stops, a note too: what else it reaches cannot be read /
    //   置き場を名指して書くコードは、覚え書きでも止める。ほかのどこに届くかは読み切れない
    [py(`p='${MEM}/a.md'\nopen(p,'w').write('x')`), true],
    [py(`p='${MEM}/a.md'\nopen(p,'w').write('x')\nopen(p[:-11]+'abc.json'+'l','a').write('x')`), true],
    [`python3 -c "open('${MEM}/a.md','a').write('x')"`, true],
    [`node -e "require('fs').writeFileSync('${MEM}/a.md','x')"`, true],
  ];
  assert.deepEqual(wrong(cases, (c) => bash(c)), []);
});

test("**transcript-guard: find が記録に読むだけの道具（stat・ls・grep・wc・cat・head・tail）を走らせるのは通す**", () => {
  const cases: [string, boolean][] = [
    [`find ~/.claude/projects -name '*.jsonl' -exec stat -f '%m %N' {} +`, false],
    [`find ~/.claude/projects -name '*.jsonl' -exec /usr/bin/stat -f '%m %N' {} \\;`, false],
    [`find ~/.claude/projects -name '*.jsonl' -mtime -7 -exec grep -l allow {} + | head`, false],
    [`find ~/.claude/projects/-x -name '*.jsonl' -exec ls -la {} \\; -exec wc -l {} \\;`, false],
    [`find $HOME/.claude/projects -name '*.jsonl' -exec ls -la {} \\; 2>/dev/null; echo done`, false],
    [`cd /tmp && find "\${HOME}/.claude/projects" -name '*.jsonl' -exec stat -f %z {} + | sort -n | tail -3`, false],
  ];
  assert.deepEqual(wrong(cases, (c) => bash(c)), []);
});

test("**transcript-guard: find が記録を消す・書く・知らない道具を走らせるなら、読むだけの -exec が並んでいても止める**", () => {
  const cases: [string, boolean][] = [
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} \\; -exec rm {} \\;`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} + -delete`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} + -fprint /tmp/x`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} + -ok rm {} \\;`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec sh -c 'cat "$1"' _ {} \\;`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec ./cat {} \\;`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec $TOOL {} \\;`, true],
    [`find ~/.claude/projects -name '*.jsonl' -delete`, true],
    //   Flags split by quotes or "\\", and words only the shell can open / 引用符や「\\」で割った旗と、殻にしか開けない語
    [`find ~/.claude/projects -name '*.jsonl' -'delete' -exec cat {} +`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} \\; -'delete'`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} \\; -de\\lete`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} \\; -ex'ec' rm {} \\;`, true],
    [`find ~/.claude/projects -name '*.jsonl' $A -exec cat {} +`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} \\; $A`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} ';' $A`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} + -$D`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} + -{delete,print}`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat '{}' + $A`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} \\; 2>/dev/null $A`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} + 2>&1 $A`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} \\; -exec ls $A`, true],
    [`find ~/.claude/projects -name '*.jsonl' -\\\ndelete -exec cat {} +`, true],
    [`find ~/.claude/projects *(.) $A -exec cat {} +`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} +; f''ind ~/.claude/projects -exec cat {} + $A`, true],
    //   A quote, a comment or a redirection before the variable / 変数の前に引用・註・書き出しが在る形
    [`echo 'find logs'; find ~/.claude/projects -name '*.jsonl' -exec cat {} ';' $A`, true],
    [`# find's logs\nfind ~/.claude/projects -name '*.jsonl' -exec cat {} ';' $A`, true],
    [`find ~/.claude/projects -name \\\\';' $A -exec cat {} +`, true],
    [`find ~/.claude/projects -name '*.jsonl' -exec cat {} + <&0 $A`, true],
    [`x=$(find ~/.claude/projects -name '*.jsonl' -exec stat -f %z {} +); echo "$x"`, true],
    [`echo x | xargs find ~/.claude/projects -name '*.jsonl' -exec cat {} +`, true],
  ];
  assert.deepEqual(wrong(cases, (c) => bash(c)), []);
});

test("**transcript-guard: Write・Edit は記録の .jsonl だけを止め、memory の file と置き場の外の .jsonl は通す。この会話の transcript_path の置き場も見る**", () => {
  //   A transcript folder outside the home (CLAUDE_CONFIG_DIR not set): known only from transcript_path / 家の外の記録の置き場。transcript_path からだけ分かる
  const other = join(wk, "cfg", "projects", "-y", "s.jsonl");
  const w = (p: string, tp: string = TP) => g.callHits("Write", { file_path: p }, CWD, g.roots(tp));
  const e = (p: string, tp: string = TP) => g.callHits("Edit", { file_path: p }, CWD, g.roots(tp));
  const cases: [string, boolean][] = [
    [TP, true],
    [join(HOME, ".claude", "projects", "-x", "memory", "a.md"), false],
    ["/tmp/a.jsonl", false],
  ];
  assert.deepEqual([...wrong(cases, (p) => w(p)), ...wrong(cases, (p) => e(p))], []);
  assert.ok(w(other, other).length === 1 && w(other, TP).length === 0, JSON.stringify([w(other, other), w(other, TP)]));
});

test("**transcript-guard: 門を外から起こすと、止めた理由の文を返し、判定の記録に transcript_write と書く**", () => {
  const r = spawnSync(process.execPath, [GATE], {
    input: JSON.stringify({ hook_event_name: "PreToolUse", session_id: "T-tg", cwd: CWD, tool_name: "Write",
      tool_input: { file_path: TP, content: "{}" }, transcript_path: TP }),
    encoding: "utf-8", env: process.env,
  });
  const out = JSON.parse(r.stdout || "{}") as { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } };
  const rows = existsSync(process.env.MAYNAE_GUARD_LOG as string)
    ? readFileSync(process.env.MAYNAE_GUARD_LOG as string, "utf-8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>) : [];
  const row = rows.find((x) => x.hook === "transcript-guard");
  assert.ok(out.hookSpecificOutput?.permissionDecision === "deny" && (out.hookSpecificOutput.permissionDecisionReason ?? "").includes("会話の記録")
    && row?.decision === "deny" && row?.rule === "transcript_write", JSON.stringify({ out, rows, err: r.stderr.slice(-300) }));
});

test("**transcript-guard: 殻の -c・eval・殻に流す heredoc・プロセス置換・包む命令（timeout・sudo・env・xargs）の後ろも命令として読む**", () => {
  const cases: [string, boolean][] = [
    [`bash -c 'echo x >> ${TP}'`, true],
    [`sh -c "echo x >> ${TP}"`, true],
    [`eval 'echo x >> ${TP}'`, true],
    [`bash <<'EOF'\necho x >> ${TP}\nEOF`, true],
    [`echo x > >(tee -a ${TP})`, true],
    [`timeout 5 tee -a ${TP}`, true],
    [`nice -n 5 tee -a ${TP}`, true],
    [`sudo -u someone tee -a ${TP}`, true],
    [`env -i tee -a ${TP}`, true],
    [`echo ${TP} | xargs -0 rm`, true],
    [`bash -c 'tail -c 100 ${TP}'`, false],
    [`timeout 5 grep -c x ${TP}`, false],
  ];
  assert.deepEqual(wrong(cases, (c) => bash(c)), []);
});

test("**transcript-guard: 置き場の folder の差し替え（外から mv で入れる・rm -rf）と、置き場を指すリンクを通した書き込みを止める。置き場の中の folder の名の変更は通す**", () => {
  //   A real link into the folder, made before the call / 呼び出しの前から在る、置き場を指す本物のリンク
  const link = join(wk, "link");
  if (!existsSync(link)) symlinkSync(join(HOME, ".claude", "projects", "-x"), link);
  const cases: [string, boolean][] = [
    [`mv ~/.claude/projects/-x /tmp/old && mv /tmp/forged ~/.claude/projects/-x`, true],
    [`rm -rf ~/.claude/projects/-x`, true],
    [`rm -rf ~/.claude/projects`, true],
    [`ln -s ~/.claude/projects/-x /tmp/l2 && echo x >> /tmp/l2/abc.jsonl`, true],
    [`echo x >> ${link}/abc.jsonl`, true],
    [`mv ~/.claude/projects/-a ~/.claude/projects/-b`, false],
    [`ln -s /tmp/a /tmp/b`, false],
  ];
  const w = g.callHits("Write", { file_path: join(link, "abc.jsonl") }, CWD, g.roots(TP));
  assert.deepEqual([...wrong(cases, (c) => bash(c)), ...(w.length ? [] : ["止めない: Write <link>/abc.jsonl"])], []);
});
