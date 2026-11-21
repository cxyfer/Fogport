import { characterDef, missionOf as missionOfCharacter } from '@fogport/content';
import { PARAMS, counts, fogport, type FCmd, type FState, type FView } from '@fogport/rules';
import { canonical, makeRng, seatViewer, stateHash, type BotLevel, type BotPolicy, type SeatId } from '@platform/game-sdk';
import { checkRedaction, replay, seedBytes } from '@platform/game-sdk/testing';
import { missionClaimReason } from './core';
import { easy } from './easy';
import { makeHard } from './hard';
import { normal } from './normal';

export interface SimOptions {
  rulesetId: string;
  seatCount: number;
  /** 每個座位的電腦等級 */
  levels: BotLevel[];
  seed: number;
  maxSteps?: number;
  /** 每幾步檢查一次隱藏資訊；0＝不檢查 */
  redactionEvery?: number;
  /** 結束後用 seed 與指令日誌重播並比對 hash */
  verifyReplay?: boolean;
  hardBudgetMs?: number;
}

export interface SimSeat {
  seat: SeatId;
  faction: string;
  level: BotLevel;
  win: boolean;
  eliminated: boolean;
  /** 最終選定的人物（尚未選定為 null） */
  character: string | null;
  /** 該人物的機密任務 id（'c07.brisk' 等）；沒有任務為 null */
  mission: string | null;
  /** 終局時機密任務條件成立（含額外任務） */
  missionMet: boolean;
  /** 終局時真情報張數達到 drifterTrueWin（輕快；經典為 false） */
  trueWinMet: boolean;
}

export interface SimResult {
  rulesetId: string;
  seatCount: number;
  seed: number;
  steps: number;
  turns: number;
  reason: string | null;
  /** 每個座位的陣營與勝負 */
  seats: SimSeat[];
  failures: string[];
  ms: number;
}

function policyFor(level: BotLevel, hardBudgetMs: number): BotPolicy<FView, FCmd> {
  if (level === 'easy') return easy;
  if (level === 'normal') return normal;
  return makeHard({ maxIterations: Math.max(20, Math.floor(hardBudgetMs / 4)) });
}

/** 跑一場全電腦對局，並檢查卡死、非法指令、隱藏資訊與重播一致性（PRD §6） */
export function runMatch(o: SimOptions): SimResult {
  const t0 = performance.now();
  const rng = makeRng({ s: [o.seed >>> 0, 0x9e3779b9, 0x243f6a88, (o.seed * 7) >>> 0] });
  for (let i = 0; i < 8; i++) rng.u32();
  const seed = seedBytes(o.seed);
  const spec = { rulesetId: o.rulesetId, options: {}, seatCount: o.seatCount, seed };
  let s: FState = fogport.setup(o.rulesetId, {}, o.seatCount, seed);
  const policies = o.levels.map((l) => policyFor(l, o.hardBudgetMs ?? 200));
  const log: Array<{ seat: SeatId; cmd: FCmd }> = [];
  const failures: string[] = [];
  const maxSteps = o.maxSteps ?? 20_000;
  let steps = 0;

  while (!s.end && steps < maxSteps) {
    const pend = fogport.pending(s);
    if (!pend.length) {
      failures.push(`stuck at step ${steps}: no pending and no outcome`);
      break;
    }
    const p = rng.pick(pend);
    const v = fogport.view(s, seatViewer(p.seat));
    const legal = fogport.legal(v, p.seat);
    if (!legal.length) {
      failures.push(`step ${steps}: seat ${p.seat} pending ${p.kind} has no legal commands`);
      break;
    }
    let cmd: FCmd;
    try {
      cmd = policies[p.seat]!.decide({ view: v, seat: p.seat, legal, budgetMs: o.hardBudgetMs ?? 200, rng });
    } catch (e) {
      failures.push(`step ${steps}: bot ${o.levels[p.seat]} threw ${String(e)}`);
      cmd = fogport.onTimeout(s, p);
    }
    const key = canonical(cmd);
    if (!legal.some((c) => canonical(c) === key)) {
      failures.push(`step ${steps}: bot ${o.levels[p.seat]} chose illegal ${key}`);
      cmd = fogport.onTimeout(s, p);
    }
    const r = fogport.apply(s, p.seat, cmd);
    if (!r.ok) {
      failures.push(`step ${steps}: apply rejected ${canonical(cmd)} (${r.code})`);
      break;
    }
    log.push({ seat: p.seat, cmd });
    s = r.state;
    steps++;
    if (o.redactionEvery && steps % o.redactionEvery === 0) {
      const leaks = checkRedaction(fogport, s, { seatCount: o.seatCount, events: r.events });
      if (leaks.length) failures.push(`step ${steps}: leak ${leaks[0]!.viewer} ${leaks[0]!.where} ${leaks[0]!.factId}`);
    }
  }
  if (!s.end && steps >= maxSteps) failures.push(`exceeded ${maxSteps} steps`);
  if (s.end && fogport.pending(s).length) failures.push('pending after end');
  if (s.end && o.verifyReplay) {
    try {
      if (stateHash(replay(fogport, spec, log)) !== stateHash(s)) failures.push('replay hash mismatch');
    } catch (e) {
      failures.push(`replay failed: ${String(e)}`);
    }
  }
  const winners = new Set(s.end?.winners ?? []);
  const trueWin = PARAMS[s.ruleset].drifterTrueWin;
  return {
    rulesetId: o.rulesetId,
    seatCount: o.seatCount,
    seed: o.seed,
    steps,
    turns: s.turn,
    reason: s.end?.reason ?? null,
    seats: s.players.map((p) => ({
      seat: p.seat,
      faction: p.identity.faction,
      level: o.levels[p.seat]!,
      win: winners.has(p.seat),
      eliminated: p.out !== null,
      character: p.character,
      mission: p.character ? (missionOfCharacter(characterDef(p.character), s.ruleset)?.id ?? null) : null,
      missionMet: missionClaimReason(s, p.seat) !== null,
      trueWinMet: trueWin !== null && counts(p.area).trueCards >= trueWin,
    })),
    failures,
    ms: performance.now() - t0,
  };
}
