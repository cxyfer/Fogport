import { readFileSync } from 'node:fs';
import { CHARACTERS, DECKS, type CardDef } from '@fogport/content';
import { fogport, type FCmd, type FState } from '@fogport/rules';
import { canonical, rngFromInt, seatViewer, type SeatId } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it, vi } from 'vitest';
import { beliefs, type Belief } from './belief';
import { gainOf } from './eval';
import { normal, runMatch } from './index';
import { missionCandidates, unmetShare } from './mission';
import { THREAT, drifterThreat, eliminationLoss, threatScale } from './threat';

/** 組織成員對游離者的反制（D-BOT-07）：一律只用 view，且結果必須是確定的 */

function card(ruleset: 'brisk' | 'classic', pred: (c: CardDef) => boolean, exclude: string[] = []): string {
  const found = DECKS[ruleset].find((c) => !exclude.includes(c.token) && pred(c));
  if (!found) throw new Error('no card');
  return found.token;
}

const only = (c: CardDef, cls: string, mode: string) =>
  c.intel.classes.length === 1 && c.intel.classes[0] === cls && c.intel.mode === mode;

/** 座位 0 是青潮會（我）；座位 1 是游離者且我知道（照會過）；其餘身分我不知道 */
function orgState(
  rulesetId: string,
  n: number,
  drifterChar: string,
  patch?: (s: FState) => void,
  myChar = 'h04',
  factions: readonly ('tide' | 'amber' | 'drifter')[] = ['tide', 'drifter', 'tide', 'amber', 'amber', 'tide', 'amber', 'tide', 'amber'],
) {
  const s = fogport.setup(rulesetId, {}, n, seedBytes(21));
  s.turn = 3;
  s.active = 2;
  for (let i = 0; i < n; i++) {
    const p = s.players[i]!;
    p.identity = { token: `i${i}`, faction: factions[i]! };
    p.character = i === 1 ? drifterChar : i === 0 ? myChar : 'h16';
    p.faceUp = true;
    p.charPublic = true;
    p.hand = [];
  }
  s.players[1]!.idKnownBy = [0];
  patch?.(s);
  const v = fogport.view(s, seatViewer(0));
  return { state: s, view: v, legal: fogport.legal(v, 0) };
}

const xmitOf = (c: string, over: Partial<NonNullable<FState['xmit']>>): NonNullable<FState['xmit']> => ({
  sender: 2,
  origin: 2,
  card: c,
  mode: 'open',
  dir: 'cw',
  target: null,
  faceUp: true,
  candidate: 1,
  pos: 1,
  delivered: false,
  returned: false,
  must: [],
  skip: [],
  declared: null,
  ...over,
});

const decide = (x: { view: ReturnType<typeof fogport.view>; legal: FCmd[] }, seed = 1): FCmd =>
  normal.decide({ view: x.view, seat: 0, legal: x.legal, budgetMs: 0, rng: rngFromInt(seed) });

describe('組織成員反制游離者', () => {
  const openTide = card('classic', (c) => only(c, 'tide', 'open'));
  const openAmber = card('classic', (c) => only(c, 'amber', 'open'), [openTide]);
  const openTide2 = card('classic', (c) => only(c, 'tide', 'open'), [openTide, openAmber]);
  const returnCard = card('classic', (c) => c.action === 'return');
  const burnCard = card('classic', (c) => c.action === 'burn');
  const courierTide = card('classic', (c) => only(c, 'tide', 'courier'));
  const courierAmber = card('classic', (c) => only(c, 'amber', 'courier'));
  const courierTide2 = card('classic', (c) => only(c, 'tide', 'courier'), [courierTide]);
  const courierAmber2 = card('classic', (c) => only(c, 'amber', 'courier'), [courierAmber]);

  const recvWindow = (drifterFaction: 'drifter' | 'amber') =>
    orgState('fogport/classic@1', 5, 'h01', (s) => {
      s.players[1]!.identity.faction = drifterFaction;
      s.players[1]!.area = [
        { card: openAmber, mode: 'open', origin: 3, sender: 3 },
        { card: openTide2, mode: 'open', origin: 4, sender: 4 },
      ];
      s.players[0]!.hand = [returnCard];
      s.xmit = xmitOf(openTide, { declared: { seat: 1, forced: false } });
      s.point = { kind: 'recv', actor: 1 };
      s.decision = { k: 'window', id: 'w1', point: 'recv', actor: 1, seats: [0, 1, 2, 3, 4], subs: {} };
    });

  it('已知游離者差最後一張明傳就達成 open3：打出退件阻止；同樣情形但對象不是游離者就不動作', () => {
    expect(decide(recvWindow('drifter'))).toEqual({ t: 'play', card: returnCard });
    expect(decide(recvWindow('amber'))).toEqual({ t: 'pass' });
  });

  it('傳出專遞時不會把牌交給差一張就達成 courier3 的游離者', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const x = orgState('fogport/classic@1', 5, 'h14', (s) => {
        s.players[1]!.area = [
          { card: courierAmber, mode: 'courier', origin: 3, sender: 3 },
          { card: courierAmber2, mode: 'courier', origin: 4, sender: 4 },
        ];
        s.players[0]!.hand = [courierTide];
        s.active = 0;
        s.decision = { k: 'transmit', seat: 0 };
      });
      const cmd = decide(x, seed);
      expect(cmd.t).toBe('transmit');
      if (cmd.t === 'transmit') expect(cmd.target).not.toBe(1);
    }
  });

  it('出牌階段會焚毀游離者的任務關鍵牌（courier3 差一張），對象換成無關任務就不焚毀', () => {
    const patch = (char: string) =>
      orgState('fogport/classic@1', 5, char, (s) => {
        s.active = 0;
        s.decision = { k: 'main', seat: 0, after: false };
        s.players[0]!.hand = [burnCard];
        s.players[1]!.area = [
          { card: courierAmber, mode: 'courier', origin: 3, sender: 3 },
          { card: courierAmber2, mode: 'courier', origin: 4, sender: 4 },
        ];
      }, 'h13'); // 我的主動技能只能在接收時用，出牌階段只有焚毀可選
    const hit = decide(patch('h14'));
    expect(hit.t).toBe('play');
    if (hit.t === 'play') {
      expect(hit.card).toBe(burnCard);
      expect(hit.target).toBe(1);
    }
    const miss = decide(patch('h04')); // outlast：兩張專遞對它沒有意義
    expect(miss).toEqual({ t: 'end' });
  });

  it('游離者傳出的專遞若被拒收會退回牠而達成 selfSend 時，組織成員收下它', () => {
    const x = orgState('fogport/classic@1', 5, 'h19', (s) => {
      s.players[1]!.area = [{ card: courierTide2, mode: 'courier', origin: 1, sender: 1 }];
      s.xmit = xmitOf(courierTide, { sender: 1, origin: 1, mode: 'courier', faceUp: false, target: 0, candidate: 0, pos: 0 });
      s.active = 1;
      s.decision = { k: 'receive', seat: 0, canReject: true };
    });
    expect(x.view.xmit?.card).toBeNull(); // 看不到內容
    expect(decide(x)).toEqual({ t: 'accept' });
  });
});

describe('單兵組織不收下致命的第 3 張偽報（M1）', () => {
  const forg = DECKS.classic.filter((c) => only(c, 'forgery', 'open'));
  const tideSealed = card('classic', (c) => only(c, 'tide', 'sealed'));

  /** 經典 4 人 1／1／2：我（座位 0，青潮）是單兵，已有 2 張偽報；已知的游離者（座位 1，selfSend）已自傳 1 張，現在傳來一張明傳偽報 */
  const soloState = (drifterChar: string, myForgeries: number) =>
    orgState(
      'fogport/classic@1',
      4,
      drifterChar,
      (s) => {
        s.players[0]!.area = forg.slice(1, 1 + myForgeries).map((c, i) => ({ card: c.token, mode: 'open' as const, origin: 2 + i, sender: 2 + i }));
        s.players[1]!.area = [{ card: tideSealed, mode: 'sealed', origin: 1, sender: 1 }];
        s.xmit = xmitOf(forg[0]!.token, { sender: 1, origin: 1, dir: 'ccw', candidate: 0, pos: 0 });
        s.active = 1;
        s.decision = { k: 'receive', seat: 0, canReject: true };
      },
      'h04',
      ['tide', 'drifter', 'amber', 'drifter'],
    );

  it('可以拒收時一律拒收（多個 seed）', () => {
    const x = soloState('h19', 2);
    for (let seed = 1; seed <= 8; seed++) expect(decide(x, seed)).toEqual({ t: 'reject' });
  });

  it('自己出局的損失與游離者達成任務同尺度：收下的價值遠低於「被游離者達成」的損失', () => {
    const x = soloState('h19', 2);
    const b = beliefs(x.view, 0);
    const meta = { mode: 'open' as const, sender: 1, origin: 1 };
    expect(threatScale(x.view, b, 0)).toBeCloseTo(THREAT.scale.classic * THREAT.solo, 5);
    const accept = gainOf(x.view, b, 0, ['forgery'], 0, meta);
    expect(accept).toBeLessThanOrEqual(-THREAT.met * threatScale(x.view, b, 0));
    expect(eliminationLoss(x.view, b, 0)).toBeGreaterThanOrEqual(THREAT.met * threatScale(x.view, b, 0));
    // 牌若退回游離者手上達成任務，損失沒有比自己出局更大
    const toDrifter = gainOf(x.view, b, 0, ['forgery'], 1, meta);
    expect(accept).toBeLessThan(toDrifter);
  });

  it('有隊友時出局的損失維持基本值（隊友還能獲勝），不會被放大成單兵的尺度', () => {
    const x = orgState('fogport/classic@1', 6, 'h19', (s) => {
      s.players[0]!.area = forg.slice(1, 3).map((c, i) => ({ card: c.token, mode: 'open' as const, origin: 2 + i, sender: 2 + i }));
    });
    const b = beliefs(x.view, 0);
    expect(eliminationLoss(x.view, b, 0)).toBe(7);
  });
});

describe('已成立的任務不是游離者的證據（m1）與候選任務', () => {
  const couriers = DECKS.classic.filter((c) => only(c, 'amber', 'courier'));

  const courierSeat = (k: number, character = 'h14') =>
    orgState('fogport/classic@1', 6, 'h14', (s) => {
      // 座位 3 公開人物（h14＝courier3）；k 張專遞
      s.players[3]!.character = character;
      s.players[3]!.area = couriers.slice(0, k).map((c, i) => ({ card: c.token, mode: 'courier' as const, origin: 1 + (i % 2), sender: 1 + (i % 2) }));
    });

  it('人物公開、任務已成立、對局還在進行 ⇒ 判為非游離者，威脅歸零；差一張時仍是游離者的證據', () => {
    const p = (k: number, character?: string) => {
      const x = courierSeat(k, character);
      const b = beliefs(x.view, 0);
      return { x, b, d: b[3]!.drifter };
    };
    const two = p(2);
    const twoOther = p(2, 'h16'); // 同樣的情報區，但任務不是 courier3：沒有任務進度的證據
    const three = p(3);
    expect(two.d).toBeGreaterThan(twoOther.d); // 差一張：游離者的證據
    expect(three.d).toBeLessThan(0.05); // 已經 3 張卻沒獲勝：不可能是存活的游離者
    expect(three.d).toBeLessThan(two.d);
    expect(unmetShare(three.x.view, 3)).toBe(0);
    expect(missionCandidates(three.x.view, 3)).toEqual([]);
    const meta = { mode: 'courier' as const, sender: 1, origin: 1 };
    expect(drifterThreat(three.x.view, three.b, 0, ['tide'], 3, meta)).toBe(0);
  });

  it('輕快：真情報 ≥ 6 張還在進行，也不是游離者（true6 已成立）', () => {
    const tides = DECKS.brisk.filter((c) => c.intel.classes.length === 1 && c.intel.classes[0] === 'tide');
    const ambers = DECKS.brisk.filter((c) => c.intel.classes.length === 1 && c.intel.classes[0] === 'amber');
    const x = orgState('fogport/brisk@1', 5, 'h01', (s) => {
      s.players[3]!.character = 'h01';
      const six = [...tides.slice(0, 3), ...ambers.slice(0, 3)];
      s.players[3]!.area = six.map((c, i) => ({ card: c.token, mode: 'open' as const, origin: 1 + (i % 2), sender: 1 + (i % 2) }));
    });
    expect(unmetShare(x.view, 3)).toBe(0);
    expect(beliefs(x.view, 0)[3]!.drifter).toBeLessThan(0.05);
  });

  it('蓋著的人物：候選排除已成立的任務；3 人局不會把不可能的 senders4 當候選，人物公開時才保留', () => {
    const senders4 = CHARACTERS.find((c) => c.mission === 'senders4')!;
    const hidden = (n: number) =>
      orgState('fogport/brisk@1', n, 'h01', (s) => {
        s.players[2]!.charPublic = false;
        s.players[2]!.faceUp = false;
      }, 'h04', ['tide', 'drifter', 'amber', 'drifter', 'amber']);
    for (const n of [3, 4, 5]) {
      const v = hidden(n).view;
      const has = missionCandidates(v, 2).some((c) => c.mission === 'senders4');
      expect(has, `n=${n}`).toBe(n >= 4);
    }
    const open3 = orgState('fogport/brisk@1', 3, senders4.id, (s) => {
      s.players[1]!.character = senders4.id;
    });
    expect(missionCandidates(open3.view, 1).map((c) => c.mission)).toEqual(['senders4']);
  });
});

describe('隊友數對威脅比重的倍率是連續的（m2）', () => {
  it('期望隊友數從 0 增到 3：比重單調不增，相鄰很小的變化不會跳變', () => {
    const x = orgState('fogport/classic@1', 5, 'h19');
    const base = beliefs(x.view, 0);
    const scaleAt = (mates: number) => {
      // 把期望隊友數均分到另外 4 位存活座位的「同陣營」機率上
      const per = Math.min(1, mates / 4);
      const b: Belief[] = base.map((q, i) => (i === 0 ? q : { tide: per, amber: 0, drifter: 0 }));
      return threatScale(x.view, b, 0);
    };
    let prev = scaleAt(0);
    expect(prev).toBeCloseTo(THREAT.scale.classic * THREAT.solo, 5);
    let maxJump = 0;
    for (let m = 0.02; m <= 3.0001; m += 0.02) {
      const cur = scaleAt(m);
      expect(cur).toBeLessThanOrEqual(prev + 1e-9);
      maxJump = Math.max(maxJump, prev - cur);
      prev = cur;
    }
    // 步長 0.02 的最大落差遠小於原本 ×8→×1 的斷崖（約 2.45）
    expect(maxJump).toBeLessThan(0.25);
    expect(prev).toBeCloseTo(THREAT.scale.classic * THREAT.big, 5);
  });
});

/** 玩到第 steps 個指令前後（同一場對局的不同階段），回傳每個取樣點的 state */
function snapshots(rulesetId: string, n: number, seed: number, every: number, count: number): FState[] {
  const rng = rngFromInt(seed);
  let s = fogport.setup(rulesetId, {}, n, seedBytes(seed));
  const out: FState[] = [];
  for (let i = 0; out.length < count && !s.end; i++) {
    const pend = fogport.pending(s);
    if (!pend.length) break;
    const p = pend[0]!;
    const v = fogport.view(s, seatViewer(p.seat));
    const cmd = normal.decide({ view: v, seat: p.seat, legal: fogport.legal(v, p.seat), budgetMs: 0, rng });
    const r = fogport.apply(s, p.seat, cmd);
    if (!r.ok) throw new Error(`apply rejected at ${i}`);
    s = r.state;
    if (i > 20 && i % every === 0) out.push(structuredClone(s));
  }
  return out;
}

/** 只改 me 看不到的資訊：他人的手牌、未公開的身分／人物／候選、暗傳的牌、牌堆順序 */
function mutateHidden(s: FState, me: SeatId): { alt: FState; changed: number } {
  const alt = structuredClone(s);
  let changed = 0;
  const others = alt.players.filter((p) => p.seat !== me);
  // 他人的手牌（我不知道的）換成牌堆裡的牌
  let di = alt.deck.length - 1;
  for (const p of others) {
    for (let i = 0; i < p.hand.length && di >= 0; i++) {
      const old = p.hand[i]!;
      const fresh = alt.deck[di]!;
      if ((alt.known[old] ?? []).includes(me) || (alt.known[fresh] ?? []).includes(me)) continue;
      p.hand[i] = fresh;
      alt.deck[di] = old;
      const k = alt.known[old];
      const kf = alt.known[fresh];
      if (k) alt.known[fresh] = k;
      else delete alt.known[fresh];
      if (kf) alt.known[old] = kf;
      else delete alt.known[old];
      di--;
      changed++;
    }
  }
  // 兩位身分我不知道的座位互換身分
  const unknownId = others.filter((p) => !p.idRevealed && !p.idKnownBy.includes(me));
  if (unknownId.length >= 2) {
    const [a, b] = [unknownId[0]!, unknownId[unknownId.length - 1]!];
    [a.identity, b.identity] = [b.identity, a.identity];
    changed++;
  }
  // 兩位人物未公開的座位互換人物與候選
  const hiddenChar = others.filter((p) => !p.charPublic && p.character);
  if (hiddenChar.length >= 2) {
    const [a, b] = [hiddenChar[0]!, hiddenChar[hiddenChar.length - 1]!];
    [a.character, b.character] = [b.character, a.character];
    [a.options, b.options] = [b.options, a.options];
    changed++;
  }
  // 暗傳的牌
  const x = alt.xmit;
  if (x && !x.faceUp && !(alt.known[x.card] ?? []).includes(me) && x.sender !== me && alt.deck.length) {
    const old = x.card;
    x.card = alt.deck[0]!;
    alt.deck[0] = old;
    changed++;
  }
  // 牌堆順序
  alt.deck.reverse();
  return { alt, changed };
}

describe('不變性：只差在看不到的資訊，信念、威脅與決策必須相同（m4）', () => {
  const cases: Array<[string, number, number]> = [
    ['fogport/brisk@1', 5, 31],
    ['fogport/brisk@1', 3, 32],
    ['fogport/classic@1', 6, 33],
    ['fogport/classic@1', 4, 34],
  ];

  it('view、beliefs、drifterThreat、normal 決策完全相同', { timeout: 120_000 }, () => {
    let mutated = 0;
    let decisions = 0;
    for (const [rulesetId, n, seed] of cases) {
      for (const st of snapshots(rulesetId, n, seed, 25, 8)) {
        for (const p of fogport.pending(st)) {
          const me = p.seat;
          const { alt, changed } = mutateHidden(st, me);
          mutated += changed;
          const v1 = fogport.view(st, seatViewer(me));
          const v2 = fogport.view(alt, seatViewer(me));
          // 先確認 view 本身沒有洩漏：兩份 state 只差在我看不到的資訊，view 必須逐位元相同
          expect(canonical(v2), `${rulesetId} n=${n} seat ${me}: view 不應隨隱藏資訊改變`).toBe(canonical(v1));
          const l1 = fogport.legal(v1, me);
          expect(canonical(fogport.legal(v2, me))).toBe(canonical(l1));
          const b1 = beliefs(v1, me);
          const b2 = beliefs(v2, me);
          expect(b2).toEqual(b1);
          for (let r = 0; r < n; r++) {
            const meta = { mode: 'open' as const, sender: (me + 1) % n, origin: (me + 1) % n };
            for (const cls of [['forgery'], ['tide'], ['amber']] as const) {
              expect(drifterThreat(v2, b2, me, [...cls], r, meta)).toBe(drifterThreat(v1, b1, me, [...cls], r, meta));
            }
          }
          for (const seed2 of [1, 2]) {
            const c1 = normal.decide({ view: v1, seat: me, legal: l1, budgetMs: 0, rng: rngFromInt(seed2) });
            const c2 = normal.decide({ view: v2, seat: me, legal: l1, budgetMs: 0, rng: rngFromInt(seed2) });
            expect(canonical(c2)).toBe(canonical(c1));
            decisions++;
          }
        }
      }
    }
    // 測試不能是空轉：確實改過隱藏資訊、也確實比過決策
    expect(mutated).toBeGreaterThan(50);
    expect(decisions).toBeGreaterThan(40);
  });

  /** 某座位在某個 state 的 beliefs、對各目標的 drifterThreat、（輪到它時）決策；每次都用新的 view 物件，和真實對局一樣 */
  type Bots = { beliefs: typeof beliefs; drifterThreat: typeof drifterThreat; decide: typeof normal.decide };
  const shared: Bots = { beliefs, drifterThreat, decide: normal.decide };
  const probe = (bots: Bots, st: FState, seat: SeatId): string => {
    const v = fogport.view(st, seatViewer(seat));
    const b = bots.beliefs(v, seat);
    const alive = st.players.filter((p) => p.alive).map((p) => p.seat);
    const meta = { mode: 'open' as const, sender: (seat + 1) % st.n, origin: (seat + 1) % st.n };
    const threats = alive.flatMap((r) => [['forgery'], ['tide'], ['amber']].map((cls) => bots.drifterThreat(v, b, seat, cls as never, r, meta)));
    const legal = fogport.legal(v, seat);
    const decisions = fogport
      .pending(st)
      .some((p) => p.seat === seat)
      ? [1, 2].map((seed) => bots.decide({ view: v, seat, legal, budgetMs: 0, rng: rngFromInt(seed) }))
      : [];
    return canonical({ b, threats, decisions });
  };
  /** 全新的模組狀態（沒有任何快取或全域狀態）；每個座位的期望值都在這裡算，不受其他座位的呼叫污染 */
  const pristine = async (): Promise<Bots> => {
    vi.resetModules();
    const [belief, threat, index] = await Promise.all([import('./belief'), import('./threat'), import('./index')]);
    return { beliefs: belief.beliefs, drifterThreat: threat.drifterThreat, decide: index.normal.decide };
  };

  it('交錯呼叫不同座位：beliefs、drifterThreat、決策都等於該座位在乾淨模組狀態下單獨算出的結果', { timeout: 300_000 }, async () => {
    let checks = 0;
    let distinctCandidates = 0;
    for (const [rulesetId, n, seed] of cases) {
      for (const st of snapshots(rulesetId, n, seed, 30, 3)) {
        const seats = st.players.filter((p) => p.alive).map((p) => p.seat);
        // 期望值：每個座位各用一份全新的模組單獨計算（先於其他座位的任何呼叫）
        const expected = new Map<SeatId, string>();
        for (const seat of seats) expected.set(seat, probe(await pristine(), st, seat));
        // 前提：不同座位看到的候選任務確實不同（座位的私有選角候選會改變他人的候選），否則抓不到跨座位洩漏
        for (const q of seats) {
          const sets = new Set(seats.filter((x) => x !== q).map((x) => canonical(missionCandidates(fogport.view(st, seatViewer(x)), q))));
          if (sets.size > 1) distinctCandidates++;
        }
        // 實際：同一份模組依序、反序、再依序呼叫全部座位，每個結果都必須等於各自單獨計算的期望值
        for (const order of [seats, [...seats].reverse(), seats]) {
          for (const seat of order) {
            expect(probe(shared, st, seat), `${rulesetId} n=${n} seat ${seat}: 結果被其他座位的呼叫影響`).toBe(expected.get(seat));
            checks++;
          }
        }
      }
    }
    expect(distinctCandidates).toBeGreaterThan(5);
    expect(checks).toBeGreaterThan(100);
  });

  it('同一個 view 搭配不同的 beliefs 再換回來，威脅快取不受影響', () => {
    const st = snapshots('fogport/classic@1', 5, 35, 30, 4).pop()!;
    const a = fogport.pending(st)[0]!.seat;
    const other = st.players.find((p) => p.seat !== a && p.alive)!.seat;
    const v = fogport.view(st, seatViewer(a));
    const bA = beliefs(v, a);
    const bB: Belief[] = bA.map((q, i) => (i === a ? q : { tide: 0.1, amber: 0.1, drifter: 0.8 }));
    const meta = { mode: 'open' as const, sender: other, origin: other };
    const t = (b: Belief[], r: SeatId) => drifterThreat(v, b, a, ['forgery'], r, meta);
    const targets = st.players.filter((p) => p.alive).map((p) => p.seat);
    const before = targets.map((r) => t(bA, r));
    const mid = targets.map((r) => t(bB, r));
    const after = targets.map((r) => t(bA, r));
    expect(after).toEqual(before);
    const clean = fogport.view(st, seatViewer(a));
    expect(targets.map((r) => drifterThreat(clean, bB, a, ['forgery'], r, meta))).toEqual(mid);
  });
});

describe('結構與確定性', () => {
  it('反制只用 view：這些檔案不匯入也不使用 FState（D-BOT-05、SDK-INV-06）', () => {
    for (const f of ['eval.ts', 'belief.ts', 'threat.ts', 'mission.ts', 'normal.ts']) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
      expect(src, f).not.toMatch(/\bFState\b/);
      expect(src, f).not.toMatch(/fogport\.(apply|setup|view)\b/);
    }
  });

  it('同 seed 與同樣的指令得到同樣的結果（含重播比對）', { timeout: 120_000 }, () => {
    for (const [rulesetId, seatCount] of [
      ['fogport/brisk@1', 3],
      ['fogport/classic@1', 5],
    ] as const) {
      const run = () => runMatch({ rulesetId, seatCount, levels: Array(seatCount).fill('normal'), seed: 4242, verifyReplay: true });
      const a = run();
      const b = run();
      expect(a.failures).toEqual([]);
      expect({ ...a, ms: 0 }).toEqual({ ...b, ms: 0 });
    }
  });
});
