import { counts, fogport, type FCmd, type FState, type FView } from '@fogport/rules';
import { seatViewer, type BotInput, type BotPolicy, type Rng, type SeatId } from '@platform/game-sdk';
import { easy } from './easy';
import { drifterMissionScore } from './eval';
import { normalDecide } from './normal';

export interface HardOptions {
  /** 每次模擬最多往前推幾個決策 */
  rolloutDepth?: number;
  /** 最多模擬幾次（測試用；正式環境以時間預算為準） */
  maxIterations?: number;
  /** 根節點最多考慮幾個候選指令 */
  maxCandidates?: number;
  /** 取得目前時間；預設 performance.now */
  now?: () => number;
}

/** 需要搜尋的決策；其餘交給中級策略，避免把預算浪費在明顯的略過上 */
const SEARCHED = new Set(['main', 'transmit', 'receive', 'swap']);

/** 游離者任務進度折算成「幾張真情報」的威脅（約 7 分＝1 張；任務達成＝3 張，與組織湊滿 3 張相當） */
const DRIFTER_PROGRESS_PER_INTEL = 7;

function snapshotsOf(s: FState) {
  return s.players.map((p) => ({
    seat: p.seat,
    alive: p.alive,
    area: p.area,
    character: p.character,
    elimBy: p.elimBy,
    missionMet: p.missionMet,
    handCount: p.hand.length,
  }));
}

/** 其他存活游離者（不含我）中最接近達成任務者的進度，以「幾張真情報」計（0–3） */
function drifterThreat(s: FState, me: SeatId, snaps: ReturnType<typeof snapshotsOf>): number {
  let worst = 0;
  for (const p of s.players) {
    if (!p.alive || p.seat === me || p.identity.faction !== 'drifter') continue;
    const prog = drifterMissionScore(s.ruleset, s.n, p.seat, snaps);
    worst = Math.max(worst, prog.met ? 3 : Math.min(3, Math.max(0, prog.score) / DRIFTER_PROGRESS_PER_INTEL));
  }
  return worst;
}

/** 用對局中的真實 state 評估我方處境，回傳 [0, 1] */
export function evaluate(s: FState, me: SeatId): number {
  if (s.end) return s.end.winners.includes(me) ? 1 : s.end.reason === 'cap' ? 0.4 : 0;
  const self = s.players[me]!;
  if (!self.alive) {
    // 出局但隊伍還可能贏
    if (self.identity.faction === 'drifter') return 0;
  }
  const f = self.identity.faction;
  let theirs = 0;
  for (const p of s.players) {
    if (!p.alive) continue;
    const k = counts(p.area);
    for (const g of ['tide', 'amber'] as const) if (g !== f && p.identity.faction === g) theirs = Math.max(theirs, k[g]);
  }
  const snaps = snapshotsOf(s);
  // 其他游離者先達成任務我就輸了：組織與游離者都要把它算進對手的進度
  theirs = Math.max(theirs, drifterThreat(s, me, snaps));
  if (f === 'drifter') {
    const prog = drifterMissionScore(s.ruleset, s.n, me, snaps);
    if (prog.met) return 1;
    const mine = Math.max(0, prog.score / 5);
    const z = 0.9 * (mine - theirs);
    return 1 / (1 + Math.exp(-z));
  }
  let mine = 0;
  for (const p of s.players) {
    if (!p.alive) continue;
    if (p.identity.faction === f) mine = Math.max(mine, counts(p.area)[f]);
  }
  const danger = self.alive ? counts(self.area).forgery : 3;
  const z = 0.9 * (mine - theirs) - 0.6 * Math.max(0, danger - 1);
  return 1 / (1 + Math.exp(-z));
}

function rollout(start: FState, me: SeatId, depth: number, rng: Rng): number {
  let s = start;
  for (let i = 0; i < depth && !s.end; i++) {
    const pend = fogport.pending(s);
    if (!pend.length) break;
    const p = rng.pick(pend);
    const v = fogport.view(s, seatViewer(p.seat));
    const legal = fogport.legal(v, p.seat);
    const cmd = easy.decide({ view: v, seat: p.seat, legal, budgetMs: 0, rng });
    const r = fogport.apply(s, p.seat, cmd);
    if (!r.ok) break;
    s = r.state;
  }
  return evaluate(s, me);
}

/**
 * 高級：資訊集上的蒙地卡羅搜尋（single-observer ISMCTS 的根節點版本，D-BOT-03）。
 * 每次迭代依 view 抽一個一致的世界（sampleWorld），以 UCB1 選根節點的候選指令，
 * 再用初級策略模擬到深度上限，以結果或局面評估回傳價值。
 */
export function makeHard(opts: HardOptions = {}): BotPolicy<FView, FCmd> {
  const depth = opts.rolloutDepth ?? 60;
  const maxIter = opts.maxIterations ?? Infinity;
  const maxCand = opts.maxCandidates ?? 10;
  const now = opts.now ?? (() => performance.now());
  return {
    level: 'hard',
    decide(input: BotInput<FView, FCmd>): FCmd {
      const { view: v, seat, legal, rng } = input;
      if (legal.length === 1) return legal[0]!;
      const d = v.decision!;
      if (!SEARCHED.has(d.k)) return normalDecide(input);

      const baseline = normalDecide(input);
      let cands = legal;
      if (cands.length > maxCand) {
        const rest = rng.shuffle(legal.filter((c) => c !== baseline)).slice(0, maxCand - 1);
        cands = [baseline, ...rest];
      }
      const n = cands.map(() => 0);
      const w = cands.map(() => 0);
      const deadline = now() + Math.max(10, input.budgetMs * 0.8);
      let iter = 0;
      while (iter < maxIter && now() < deadline) {
        iter++;
        let pick = n.findIndex((x) => x === 0);
        if (pick < 0) {
          let bestU = -Infinity;
          for (let i = 0; i < cands.length; i++) {
            const u = w[i]! / n[i]! + Math.sqrt((2 * Math.log(iter)) / n[i]!);
            if (u > bestU) {
              bestU = u;
              pick = i;
            }
          }
        }
        const world = fogport.sampleWorld!(v, seat, rng);
        const r = fogport.apply(world, seat, cands[pick]!);
        const value = r.ok ? rollout(r.state, seat, depth, rng) : 0;
        n[pick]!++;
        w[pick]! += value;
      }
      let bestI = cands.indexOf(baseline);
      let bestMean = bestI >= 0 && n[bestI] ? w[bestI]! / n[bestI]! : -Infinity;
      for (let i = 0; i < cands.length; i++) {
        if (!n[i]) continue;
        const m = w[i]! / n[i]!;
        // 需要明顯較好才推翻中級策略的選擇，降低樣本少時的雜訊
        if (m > bestMean + 0.03) {
          bestMean = m;
          bestI = i;
        }
      }
      return cands[bestI >= 0 ? bestI : 0]!;
    },
  };
}

export const hard = makeHard();
