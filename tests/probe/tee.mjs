// Copy every line a process appends to a ledger (a .jsonl file) into one collector file, with the name of the file the process runs.
// Loaded into every node child with `NODE_OPTIONS=--import=<this file>` by tests/test_reachability.ts. It works only while RULE_TEE is
// set; otherwise it does nothing. The gates are not touched (the code is not changed to be measured).
// The writer is always added: a test may call record() itself and write a row, without passing the gate's call site. Without the writer
// such a row would count a branch as passed.
// 台帳（.jsonl の file）に process が追記する行を、その process が走らせている file の名前を添えて、1 つの集める file に写す。
// tests/test_reachability.ts が `NODE_OPTIONS=--import=<この file>` で node の子すべてに読ませる。RULE_TEE が立っているときだけ働き、
// 立っていなければ何もしない。門は触らない（測るためにコードを変えない）。
// 書き手は必ず添える: 試験が record() を自分で呼んで行を書くことがあり、それは門の呼び出し地点を通っていない。書き手が無いと、
// その行で枝を「通った」と数えてしまう。
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";

const tee = process.env.RULE_TEE;
if (tee) {
  const orig = fs.appendFileSync;
  fs.appendFileSync = function (file, data, ...rest) {
    try {
      if (typeof file === "string" && file.endsWith(".jsonl") && file !== tee) {
        const who = process.argv[1] ? basename(process.argv[1]) : "?";
        for (const line of String(data).split("\n")) {
          if (line.trim()) orig(tee, JSON.stringify({ argv0: who, pid: process.pid, sink: file, line }) + "\n");
        }
      }
    } catch { /* a failed copy never stops the process ／ 写せなくても本体は止めない */ }
    return orig.call(this, file, data, ...rest);
  };
  //   Reach the name imported as `import { appendFileSync } from "node:fs"` too ／ この名前で取り込んだ側にも届かせる
  syncBuiltinESMExports();
}
