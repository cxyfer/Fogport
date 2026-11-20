import { DECKS, cardDef, skillDef, type ActiveSkill, type CardDef } from '@fogport/content';
import { fogport, type FCmd, type FState } from '@fogport/rules';
import { canonical, rngFromInt, seatViewer, type BotLevel } from '@platform/game-sdk';
import { seedBytes } from '@platform/game-sdk/testing';
import { describe, expect, it } from 'vitest';
import { easy, makeHard, normal, runMatch } from './index';

function pickCard(ruleset: 'brisk' | 'classic', pred: (c: CardDef) => boolean, exclude: string[] = []): string {
  const found = DECKS[ruleset].find((c) => !exclude.includes(c.token) && pred(c));
  if (!found) throw new Error(`no card matching predicate in ${ruleset}`);
  return found.token;
}

function makeDrifterState(
  rulesetId: string,
  n: number,
  character: string,
  patch?: (s: FState) => void,
): { state: FState; view: ReturnType<typeof fogport.view>; legal: FCmd[] } {
  const s = fogport.setup(rulesetId, {}, n, seedBytes(11));
  s.decision = { k: 'receive', seat: 0, canReject: true };
  s.turn = 3;
  s.active = 1;
  s.players[0]!.identity = { token: 'i0', faction: 'drifter' };
  s.players[0]!.character = character;
  s.players[0]!.faceUp = true;
  s.players[0]!.charPublic = true;
  for (let i = 1; i < n; i++) {
    s.players[i]!.identity = { token: `i${i}`, faction: i % 2 ? 'tide' : 'amber' };
    s.players[i]!.character = 'h01';
    s.players[i]!.faceUp = true;
    s.players[i]!.charPublic = true;
  }
  patch?.(s);
  const v = fogport.view(s, seatViewer(0));
  const legal = fogport.legal(v, 0);
  return { state: s, view: v, legal };
}

describe('電腦玩家', () => {
  it('初級與中級：每個決策都在合法指令內，對局不卡死、可重播、不洩漏', { timeout: 300_000 }, () => {
    for (let i = 0; i < 24; i++) {
      const rulesetId = i % 2 ? 'fogport/classic@1' : 'fogport/brisk@1';
      const seatCount = i % 2 ? 4 + (i % 6) : 3 + (i % 5);
      const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) => ((k + i) % 2 ? 'normal' : 'easy'));
      const r = runMatch({ rulesetId, seatCount, levels, seed: 9000 + i, redactionEvery: 7, verifyReplay: true });
      expect(r.failures, `${rulesetId} ${seatCount}p seed ${r.seed}`).toEqual([]);
      expect(r.reason).not.toBeNull();
    }
  });

  it('高級：在迭代上限內回傳合法指令，且只吃 view', () => {
    const hard = makeHard({ maxIterations: 30, rolloutDepth: 30 });
    let s = fogport.setup('fogport/brisk@1', {}, 4, seedBytes(5));
    const rng = rngFromInt(5);
    let searched = 0;
    for (let step = 0; step < 400 && !s.end; step++) {
      const p = rng.pick(fogport.pending(s));
      const v = fogport.view(s, seatViewer(p.seat));
      const legal = fogport.legal(v, p.seat);
      const policy = p.seat === 0 ? hard : easy;
      const cmd = policy.decide({ view: v, seat: p.seat, legal, budgetMs: 50, rng });
      expect(legal.some((c) => canonical(c) === canonical(cmd))).toBe(true);
      if (p.seat === 0 && legal.length > 1 && ['main', 'transmit', 'receive'].includes(v.decision!.k)) searched++;
      const r = fogport.apply(s, p.seat, cmd);
      expect(r.ok).toBe(true);
      if (r.ok) s = r.state;
    }
    expect(searched).toBeGreaterThan(3);
  });

  it('中級的陣營勝率明顯高於初級（同一批對局交換座位）', { timeout: 300_000 }, () => {
    let normalWins = 0;
    let easyWins = 0;
    let normalSeats = 0;
    let easySeats = 0;
    for (let i = 0; i < 80; i++) {
      const rulesetId = i % 2 ? 'fogport/classic@1' : 'fogport/brisk@1';
      const seatCount = 5;
      for (const flip of [0, 1]) {
        const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) => ((k + flip) % 2 ? 'normal' : 'easy'));
        const r = runMatch({ rulesetId, seatCount, levels, seed: 500 + i });
        for (const seat of r.seats) {
          if (seat.faction === 'drifter') continue;
          if (seat.level === 'normal') {
            normalSeats++;
            normalWins += seat.win ? 1 : 0;
          } else {
            easySeats++;
            easyWins += seat.win ? 1 : 0;
          }
        }
      }
    }
    const nr = normalWins / normalSeats;
    const er = easyWins / easySeats;
    // 全中級平衡調校後（D-BOT-07）：中級組織成員實測約 52% 對初級約 22%，門檻取一半以下的差距
    expect(nr).toBeGreaterThan(er + 0.1);
  });

  it('中級不會對已在堆疊上的同一目標重複打出急件、封鎖類的牌', { timeout: 120_000 }, () => {
    const IDEMPOTENT = new Set(['rush', 'blockade', 'blockOther', 'skipSelf']);
    let checked = 0;
    for (let i = 0; i < 12; i++) {
      const rulesetId = i % 2 ? 'fogport/classic@1' : 'fogport/brisk@1';
      let s = fogport.setup(rulesetId, {}, 5, seedBytes(700 + i));
      const rng = rngFromInt(700 + i);
      for (let step = 0; step < 4000 && !s.end; step++) {
        const p = rng.pick(fogport.pending(s));
        const v = fogport.view(s, seatViewer(p.seat));
        const legal = fogport.legal(v, p.seat);
        const cmd = normal.decide({ view: v, seat: p.seat, legal, budgetMs: 0, rng });
        // 回應窗口是同時收集，打出的牌不會立刻進堆疊；直接拿指令的效果和「決策當下」看得到的堆疊比較
        const effect = cmd.t === 'play' ? cardDef(cmd.card).action : cmd.t === 'skill' ? (skillDef(cmd.skill) as ActiveSkill).effect : null;
        if (effect && IDEMPOTENT.has(effect)) {
          checked++;
          const target = 'target' in cmd ? (cmd.target ?? null) : null;
          const dup = v.stack.some((it) => !it.voided && it.effect === effect && it.target === target);
          expect(dup, `${rulesetId} seed ${700 + i} step ${step}: ${effect} → ${target}`).toBe(false);
        }
        const r = fogport.apply(s, p.seat, cmd);
        if (!r.ok) throw new Error(r.code);
        s = r.state;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('策略是確定的：同一個 view 與 rng 狀態得到同一個決策', () => {
    const s = fogport.setup('fogport/classic@1', {}, 6, seedBytes(3));
    const v = fogport.view(s, seatViewer(2));
    const legal = fogport.legal(v, 2);
    const a = normal.decide({ view: v, seat: 2, legal, budgetMs: 0, rng: rngFromInt(1) });
    const b = normal.decide({ view: v, seat: 2, legal, budgetMs: 0, rng: rngFromInt(1) });
    expect(a).toEqual(b);
  });

  it('游離者選角會避開人數不利的任務，並依主動技能選擇明/暗開局', () => {
    const s3 = fogport.setup('fogport/brisk@1', {}, 3, seedBytes(2));
    s3.players[0]!.identity = { token: 'i0', faction: 'drifter' };
    s3.players[0]!.options = ['h05', 'h02', 'h01']; // senders4(3人無解), hand7(輕快難), open3
    const v3 = fogport.view(s3, seatViewer(0));
    const c3 = normal.decide({ view: v3, seat: 0, legal: fogport.legal(v3, 0), budgetMs: 0, rng: rngFromInt(4) });
    expect(c3).toEqual({ t: 'pick', character: 'h01', faceUp: false });

    const sOvert = fogport.setup('fogport/brisk@1', {}, 4, seedBytes(2));
    sOvert.players[0]!.identity = { token: 'i0', faction: 'drifter' };
    sOvert.players[0]!.options = ['h02', 'h11', 'h09']; // hand7, pairs(overt), balance
    const vOvert = fogport.view(sOvert, seatViewer(0));
    const cOvert = normal.decide({ view: vOvert, seat: 0, legal: fogport.legal(vOvert, 0), budgetMs: 0, rng: rngFromInt(4) });
    expect(cOvert).toEqual({ t: 'pick', character: 'h11', faceUp: true });

    const sClassic = fogport.setup('fogport/classic@1', {}, 5, seedBytes(2));
    sClassic.players[0]!.identity = { token: 'i0', faction: 'drifter' };
    sClassic.players[0]!.options = ['h09', 'h02']; // balance vs hand7
    const vClassic = fogport.view(sClassic, seatViewer(0));
    const cClassic = normal.decide({ view: vClassic, seat: 0, legal: fogport.legal(vClassic, 0), budgetMs: 0, rng: rngFromInt(4) });
    expect(cClassic).toEqual({ t: 'pick', character: 'h02', faceUp: true });
  });

  it('游離者依機密任務決定收牌或拒收（mixed / open3 / courier3 / clean5 / compound2 / balance / pairs / selfSend）', () => {
    const openForg = pickCard('classic', (c) => c.intel.mode === 'open' && c.intel.classes.length === 1 && c.intel.classes[0] === 'forgery');
    const openTide = pickCard('classic', (c) => c.intel.mode === 'open' && c.intel.classes.length === 1 && c.intel.classes[0] === 'tide');
    const openAmber = pickCard('classic', (c) => c.intel.mode === 'open' && c.intel.classes.length === 1 && c.intel.classes[0] === 'amber');
    const compTide = pickCard('classic', (c) => c.intel.classes.includes('tide') && c.intel.classes.includes('forgery'));
    const sealedTide = pickCard('classic', (c) => c.intel.mode === 'sealed' && c.intel.classes.length === 1 && c.intel.classes[0] === 'tide');
    const courierAmber = pickCard('classic', (c) => c.intel.mode === 'courier' && c.intel.classes.length === 1 && c.intel.classes[0] === 'amber');

    const decideRecv = (char: string, patch: (s: FState) => void) => {
      const { view, legal } = makeDrifterState('fogport/classic@1', 5, char, patch);
      return normal.decide({ view, seat: 0, legal, budgetMs: 0, rng: rngFromInt(7) });
    };

    // mixed: 1 偽報時收第 2 張偽報，2 偽報時拒第 3 張
    expect(
      decideRecv('h03', (s) => {
        s.players[0]!.area = [{ card: openForg, mode: 'open', origin: 1, sender: 1 }];
        s.xmit = { sender: 2, origin: 2, card: openForg, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'accept' });
    expect(
      decideRecv('h03', (s) => {
        s.players[0]!.area = [
          { card: openForg, mode: 'open', origin: 1, sender: 1 },
          { card: openForg, mode: 'open', origin: 2, sender: 2 },
        ];
        s.xmit = { sender: 3, origin: 3, card: openForg, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'reject' });

    // open3: 收明傳真情報
    expect(
      decideRecv('h01', (s) => {
        s.xmit = { sender: 1, origin: 1, card: openAmber, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'accept' });

    // courier3: 0 偽報時收未知專遞
    expect(
      decideRecv('h14', (s) => {
        s.xmit = { sender: 1, origin: 1, card: courierAmber, mode: 'courier', dir: 'cw', target: 0, faceUp: false, candidate: 0, pos: 1, delivered: true, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'accept' });

    // clean5: 拒收偽報、收下乾淨真情報
    expect(
      decideRecv('h06', (s) => {
        s.xmit = { sender: 1, origin: 1, card: openForg, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'reject' });
    expect(
      decideRecv('h06', (s) => {
        s.xmit = { sender: 1, origin: 1, card: openTide, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'accept' });

    // compound2 (classic): 收複合牌，拒純偽報
    expect(
      decideRecv('h07', (s) => {
        s.xmit = { sender: 1, origin: 1, card: compTide, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'accept' });
    expect(
      decideRecv('h07', (s) => {
        s.xmit = { sender: 1, origin: 1, card: openForg, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'reject' });

    // balance: 已有 (2 tide, 1 amber, 1 forgery) 時拒 tide 防爆上限、收 amber
    const balanceArea = [
      { card: openTide, mode: 'open' as const, origin: 1, sender: 1 },
      { card: sealedTide, mode: 'sealed' as const, origin: 2, sender: 2 },
      { card: openAmber, mode: 'open' as const, origin: 3, sender: 3 },
      { card: openForg, mode: 'open' as const, origin: 4, sender: 4 },
    ];
    expect(
      decideRecv('h09', (s) => {
        s.players[0]!.area = balanceArea;
        s.xmit = { sender: 1, origin: 1, card: openTide, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'reject' });
    expect(
      decideRecv('h09', (s) => {
        s.players[0]!.area = balanceArea;
        s.xmit = { sender: 1, origin: 1, card: openAmber, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'accept' });

    // pairs: 已有 2 tide 時收 amber
    expect(
      decideRecv('h11', (s) => {
        s.players[0]!.area = [
          { card: openTide, mode: 'open', origin: 1, sender: 1 },
          { card: sealedTide, mode: 'sealed', origin: 2, sender: 2 },
        ];
        s.xmit = { sender: 3, origin: 3, card: openAmber, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'accept' });

    // senders4: 新傳出者優於重複傳出者
    expect(
      decideRecv('h05', (s) => {
        s.players[0]!.area = [{ card: openTide, mode: 'open', origin: 1, sender: 1 }];
        s.xmit = { sender: 2, origin: 2, card: openForg, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'accept' });
    expect(
      decideRecv('h05', (s) => {
        s.players[0]!.area = [{ card: openTide, mode: 'open', origin: 1, sender: 1 }];
        s.xmit = { sender: 1, origin: 1, card: openForg, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
      }),
    ).toEqual({ t: 'reject' });
  });

  it('游離者在出牌、傳出與回應窗口會主動推進任務（hand7 / balance / forgeryPair / elimBy / courier3 / selfSend）', () => {
    const countersignCard = pickCard('classic', (c) => c.action === 'countersign');
    const tideCard = pickCard('classic', (c) => c.intel.classes.length === 1 && c.intel.classes[0] === 'tide');
    const burnCard = pickCard('classic', (c) => c.action === 'burn');
    const switchCard = pickCard('classic', (c) => c.action === 'switch');
    const forgCard = pickCard('classic', (c) => c.intel.classes.length === 1 && c.intel.classes[0] === 'forgery');
    const courierForg = pickCard('classic', (c) => c.intel.mode === 'courier' && c.intel.classes.includes('forgery'));
    const returnCard = pickCard('classic', (c) => c.action === 'return');
    const reverseSkill = 'h08.helm';

    // hand7 (classic): 優先用 giveDraw 補牌而非浪費 countersign
    {
      const { view, legal } = makeDrifterState('fogport/classic@1', 5, 'h02', (s) => {
        s.active = 0;
        s.decision = { k: 'main', seat: 0, after: false };
        s.players[0]!.hand = [countersignCard];
      });
      const cmd = normal.decide({ view, seat: 0, legal, budgetMs: 0, rng: rngFromInt(1) });
      expect(cmd.t).toBe('skill');
      if (cmd.t === 'skill') expect(cmd.skill).toBe('h02.shift');
    }

    // balance: 已有 3 tide 時用焚毀清掉自己多餘的 tide
    {
      const { view, legal } = makeDrifterState('fogport/classic@1', 5, 'h09', (s) => {
        s.active = 0;
        s.decision = { k: 'main', seat: 0, after: false };
        s.players[0]!.hand = [burnCard];
        s.players[0]!.area = [
          { card: tideCard, mode: 'open', origin: 1, sender: 1 },
          { card: tideCard, mode: 'sealed', origin: 2, sender: 2 },
          { card: tideCard, mode: 'courier', origin: 3, sender: 3 },
        ];
      });
      const cmd = normal.decide({ view, seat: 0, legal, budgetMs: 0, rng: rngFromInt(1) });
      expect(cmd).toEqual({ t: 'play', card: burnCard, target: 0, ref: tideCard });
    }

    // forgeryPair (classic): 傳出偽報專遞時挑只有 1 偽報的對手，避開已有 2 偽報者（避免清場）
    {
      const { view, legal } = makeDrifterState('fogport/classic@1', 5, 'h12', (s) => {
        s.active = 0;
        s.decision = { k: 'transmit', seat: 0 };
        s.players[0]!.hand = [courierForg];
        s.players[1]!.area = [{ card: forgCard, mode: 'open', origin: 2, sender: 2 }];
        s.players[2]!.area = [
          { card: forgCard, mode: 'open', origin: 3, sender: 3 },
          { card: forgCard, mode: 'open', origin: 4, sender: 4 },
        ];
      });
      const cmd = normal.decide({ view, seat: 0, legal, budgetMs: 0, rng: rngFromInt(1) });
      expect(cmd).toEqual({ t: 'transmit', card: courierForg, target: 1 });
    }

    // elimBy: 已有 2 偽報的對手抵達密傳且必收時，發動調包換入偽報搶擊殺
    {
      const { view, legal } = makeDrifterState('fogport/classic@1', 5, 'h17', (s) => {
        s.active = 1;
        s.point = { kind: 'arrive', actor: 2 };
        s.decision = { k: 'window', id: 'w1', point: 'arrive', actor: 2, seats: [0, 1, 2, 3, 4], subs: {} };
        s.players[0]!.hand = [switchCard, forgCard];
        s.players[2]!.area = [
          { card: forgCard, mode: 'open', origin: 1, sender: 1 },
          { card: forgCard, mode: 'open', origin: 3, sender: 3 },
        ];
        s.xmit = { sender: 1, origin: 1, card: tideCard, mode: 'sealed', dir: 'cw', target: null, faceUp: false, candidate: 2, pos: 2, delivered: false, returned: false, must: [2], skip: [], declared: null };
      });
      const cmd = normal.decide({ view, seat: 0, legal, budgetMs: 0, rng: rngFromInt(1) });
      expect(cmd).toEqual({ t: 'play', card: switchCard });
    }

    // courier3: 他人傳出專遞時用調頭轉向自己
    {
      const { view, legal } = makeDrifterState('fogport/classic@1', 5, 'h08', (s) => {
        s.active = 1;
        s.point = { kind: 'xmit', actor: 1 };
        s.decision = { k: 'window', id: 'w1', point: 'xmit', actor: 1, seats: [0, 1, 2, 3, 4], subs: {} };
        s.xmit = { sender: 1, origin: 1, card: courierForg, mode: 'courier', dir: 'cw', target: 2, faceUp: false, candidate: null, pos: 1, delivered: false, returned: false, must: [], skip: [], declared: null };
      });
      const cmd = normal.decide({ view, seat: 0, legal, budgetMs: 0, rng: rngFromInt(1) });
      expect(cmd).toEqual({ t: 'skill', skill: reverseSkill, target: 0 });
    }

    // selfSend: 自己傳出的情報被別人宣告接收時打退件
    {
      const { view, legal } = makeDrifterState('fogport/classic@1', 5, 'h19', (s) => {
        s.active = 0;
        s.point = { kind: 'recv', actor: 1 };
        s.decision = { k: 'window', id: 'w1', point: 'recv', actor: 1, seats: [0, 1, 2, 3, 4], subs: {} };
        s.players[0]!.hand = [returnCard];
        s.xmit = { sender: 0, origin: 0, card: tideCard, mode: 'sealed', dir: 'cw', target: null, faceUp: false, candidate: 1, pos: 1, delivered: false, returned: false, must: [], skip: [], declared: { seat: 1, forced: false } };
      });
      const cmd = normal.decide({ view, seat: 0, legal, budgetMs: 0, rng: rngFromInt(1) });
      expect(cmd).toEqual({ t: 'play', card: returnCard });
    }
  });

  it('高級電腦的局面評估也遵守機密任務（balance 不會收超標的牌）', () => {
    const hardBot = makeHard({ maxIterations: 30, rolloutDepth: 25 });
    const openTide = pickCard('classic', (c) => c.intel.mode === 'open' && c.intel.classes.length === 1 && c.intel.classes[0] === 'tide');
    const sealedTide = pickCard('classic', (c) => c.intel.mode === 'sealed' && c.intel.classes.length === 1 && c.intel.classes[0] === 'tide', [openTide]);
    const openAmber = pickCard('classic', (c) => c.intel.mode === 'open' && c.intel.classes.length === 1 && c.intel.classes[0] === 'amber');
    const openForg = pickCard('classic', (c) => c.intel.mode === 'open' && c.intel.classes.length === 1 && c.intel.classes[0] === 'forgery');

    const { view, legal } = makeDrifterState('fogport/classic@1', 5, 'h09', (s) => {
      s.players[0]!.area = [
        { card: openTide, mode: 'open', origin: 1, sender: 1 },
        { card: sealedTide, mode: 'sealed', origin: 2, sender: 2 },
        { card: openAmber, mode: 'open', origin: 3, sender: 3 },
        { card: openForg, mode: 'open', origin: 4, sender: 4 },
      ];
      const used = new Set([openTide, sealedTide, openAmber, openForg]);
      for (const p of s.players) {
        p.hand = p.hand.filter((c) => !used.has(c));
        for (const c of p.hand) used.add(c);
      }
      const xTide = DECKS.classic.find((c) => !used.has(c.token) && c.intel.mode === 'open' && c.intel.classes.length === 1 && c.intel.classes[0] === 'tide')!.token;
      s.deck = DECKS.classic.map((c) => c.token).filter((c) => !used.has(c) && c !== xTide);
      s.flow = [{ s: 'next-turn' }];
      s.xmit = { sender: 1, origin: 1, card: xTide, mode: 'open', dir: 'cw', target: null, faceUp: true, candidate: 0, pos: 0, delivered: false, returned: false, must: [], skip: [], declared: null };
    });
    const cmd = hardBot.decide({ view, seat: 0, legal, budgetMs: 40, rng: rngFromInt(9) });
    expect(cmd).toEqual({ t: 'reject' });
  });

  it.each([
    ['fogport/classic@1', 2500],
    ['fogport/brisk@1', 2600],
  ])('中級的游離者勝率明顯高於初級（%s，同一批對局交換座位）', { timeout: 300_000 }, (rulesetId, seedBase) => {
    let normalWins = 0;
    let easyWins = 0;
    let normalSeats = 0;
    let easySeats = 0;
    for (let i = 0; i < 80; i++) {
      const seatCount = 5;
      for (const flip of [0, 1]) {
        const levels: BotLevel[] = Array.from({ length: seatCount }, (_, k) => ((k + flip) % 2 ? 'normal' : 'easy'));
        const r = runMatch({ rulesetId, seatCount, levels, seed: seedBase + i });
        for (const seat of r.seats) {
          if (seat.faction !== 'drifter') continue;
          if (seat.level === 'normal') {
            normalSeats++;
            normalWins += seat.win ? 1 : 0;
          } else {
            easySeats++;
            easyWins += seat.win ? 1 : 0;
          }
        }
      }
    }
    // 組織成員學會反制後，中級游離者仍約 50%，初級約 0–1%
    expect(normalWins / normalSeats).toBeGreaterThan(easyWins / easySeats + 0.2);
  });
});
