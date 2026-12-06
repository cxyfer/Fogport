import { PARAMS, counts, fogport, type FCmd, type FState, type FView } from '@fogport/rules';
import { seatViewer, type BotInput, type BotPolicy, type Rng, type SeatId } from '@platform/game-sdk';
import { easy } from './easy';
import { rulesProgress } from './core';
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
const SEARCHED = new Set(['main', 'transmit', 'receive', 'window', 'offer', 'choose', 'setup']);

/** 用對局中的真實 state 評估我方處境，回傳 [0, 1] */
export function evaluate(s: FState, me: SeatId): number {
  if (s.end) return s.end.winners.includes(me) ? 1 : s.end.reason === 'cap' ? 0.4 : 0;
  const self = s.players[me]!;
  const f = self.identity.faction;
  const myProg = rulesProgress(s, me);
  const trueWin = PARAMS[s.ruleset].drifterTrueWin;
  const selfTrue = counts(self.area).trueCards;

  if (f === 'drifter') {
    if (myProg >= 1 || (trueWin !== null && selfTrue >= trueWin)) return 1;
    let theirs = 0;
    for (const p of s.players) {
      if (!p.alive || p.seat === me) continue;
      if (p.identity.faction === 'drifter') {
        theirs = Math.max(theirs, rulesProgress(s, p.seat));
      } else {
        const k = counts(p.area);
        theirs = Math.max(theirs, k[p.identity.faction as 'tide' | 'amber'] / 3);
      }
    }
    const mine = trueWin !== null ? Math.max(myProg, selfTrue / trueWin) : myProg;
    const z = 0.9 * (mine - theirs);
    return 1 / (1 + Math.exp(-z));
  }

  let mine = 0;
  let theirs = 0;
  for (const p of s.players) {
    if (!p.alive) continue;
    const k = counts(p.area);
    if (p.identity.faction === f) mine = Math.max(mine, k[f]);
    else if (p.identity.faction === 'drifter') theirs = Math.max(theirs, rulesProgress(s, p.seat));
    else theirs = Math.max(theirs, k[p.identity.faction] / 3);
  }
  const danger = self.alive ? counts(self.area).forgery : 3;
  let z = 0.9 * (mine / 3 - theirs) - 0.6 * Math.max(0, danger - 1);
  if (!self.alive) z -= 1.2;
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
    if (!legal.length) break;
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
 * sampleWorld 的已知近似（ENGINE_DESIGN §11.9）不影響合法性：bot 只送出在真實 view 合法的指令。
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
      if (!legal.length) throw new Error('hard: no legal command');
      if (legal.length === 1) return legal[0]!;
      const d = v.decision;
      if (!d || !SEARCHED.has(d.k)) return normalDecide(input);

      const baseline = normalDecide(input);
      let cands = legal;
      if (cands.length > maxCand) {
        const rest = rng.shuffle(legal.filter((c) => c !== baseline)).slice(0, maxCand - 1);
        cands = [baseline, ...rest];
      }
      const n = cands.map(() => 0);
      const w = cands.map(() => 0);
      const deadline = now() + Math.max(5, input.budgetMs * 0.8);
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
        let value = 0;
        try {
          const world = fogport.sampleWorld!(v, seat, rng);
          const r = fogport.apply(world, seat, cands[pick]!);
          if (r.ok) value = rollout(r.state, seat, depth, rng);
        } catch {
          value = 0;
        }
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
