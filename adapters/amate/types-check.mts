// Holds adapters/amate/index.d.ts to the source types: each pair must be assignable both ways. Checked by the type checker only
// (nothing here runs). A source type that changes without index.d.ts turns this red.
// adapters/amate/index.d.ts を正本の型に縛る: 組ごとに両向きに代入できること。型の検査だけが読む（走るものは無い）。
// 正本の型だけが変わり index.d.ts を直し忘れると、ここが赤になる。
import type * as Src from "../../packages/core/hooks/lib/evaluate.mts";
import type * as Gate from "../../packages/core/hooks/lib/gate.mts";
import type * as Turn from "../../packages/core/hooks/lib/turn.mts";
import type * as Pub from "./index.d.ts";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export const checks: [
  Same<Gate.Payload, Pub.Payload>,
  Same<Gate.Verdict, Pub.Verdict>,
  Same<Gate.StateStore, Pub.StateStore>,
  Same<Turn.HumanWords, Pub.HumanWords>,
  Same<Src.Ports, Pub.Ports>,
  Same<Src.Result, Pub.Result>,
  Same<Src.Main, Pub.Main>,
  Same<typeof Src.evaluate, typeof Pub.evaluate>,
  Same<typeof Src.evaluateWith, typeof Pub.evaluateWith>,
  Same<typeof Src.TIMEOUT_MS, typeof Pub.TIMEOUT_MS>,
] = [true, true, true, true, true, true, true, true, true, true];
