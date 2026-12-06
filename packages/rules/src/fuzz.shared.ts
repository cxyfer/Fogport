import { canonical, rngFromInt, seatViewer, type Rng, type SeatInit } from '@platform/game-sdk';
import { fuzz } from '@platform/game-sdk/testing';
import { expect, it } from 'vitest';
import { fogport } from './module';
import { sampleWorld } from './sample';
import { view } from './view';

const SEATS = [3, 4, 5, 6, 7, 8, 9];
const LEGAL_MAX = 300;
const GENDER_ATTRS = ['male', 'female', null] as const;

function randomSeats({ seatCount, rng }: { seatCount: number; rng: Rng }): SeatInit[] {
  return Array.from({ length: seatCount }, (): SeatInit => {
    const gender = rng.pick(GENDER_ATTRS);
    return gender ? { attributes: { gender } } : { attributes: {} };
  });
}

/** 共用的 fuzz 測試組：全檢查（SDK-INV-01～08）＋輕量大量局＋不可區分性 */
export function fuzzSuite(rulesetId: string, seed: number): void {
  it(`${rulesetId}：全檢查（純函式、可序列化、合法／非法指令、隱藏資訊、確定性、SeatInit 性別）`, { timeout: 300_000 }, () => {
    const rep = fuzz(fogport, {
      games: 15,
      seed,
      rulesetIds: [rulesetId],
      seatCounts: SEATS,
      seats: randomSeats,
      redactionEvery: 1,
      legalSamples: 1,
      illegalSamples: 1,
      maxSteps: 8000,
      stopOnFailure: true,
    });
    expect(rep.failures.slice(0, 3)).toEqual([]);
    expect(rep.games).toBe(15);
  });

  it(`${rulesetId}：輕量大量局，不卡死、可重播`, { timeout: 300_000 }, () => {
    const rep = fuzz(fogport, {
      games: 80,
      seed: seed + 1000,
      rulesetIds: [rulesetId],
      seatCounts: SEATS,
      purity: false,
      serializable: false,
      legalSamples: 0,
      illegalSamples: 0,
      maxSteps: 8000,
    });
    expect(rep.failures.slice(0, 3)).toEqual([]);
    expect(rep.games).toBe(80);
  });

  it(`${rulesetId}：不可區分性——依 view 抽出的世界，對同一 viewer 產生相同的 view`, { timeout: 300_000 }, () => {
    const r = rngFromInt(seed);
    let checked = 0;
    const rep = fuzz(fogport, {
      games: 10,
      seed: seed + 2000,
      rulesetIds: [rulesetId],
      seatCounts: SEATS,
      purity: false,
      determinism: false,
      serializable: false,
      legalSamples: 0,
      illegalSamples: 0,
      extraCheck: (s) => {
        for (let seat = 0; seat < s.n; seat++) {
          const v = view(s, seatViewer(seat));
          // legal 清單大小有上限（ENGINE_DESIGN §2.7）：超過代表有指令組合爆炸
          const n = fogport.legal(v, seat).length;
          if (n > LEGAL_MAX) return `seat ${seat}: legal size ${n} > ${LEGAL_MAX}`;
          const w = sampleWorld(v, seat, r);
          checked++;
          if (canonical(v) !== canonical(view(w, seatViewer(seat)))) return `seat ${seat}: view differs after sampleWorld`;
          // 抽出的世界必須能繼續正常進行
          for (const c of fogport.legal(v, seat).slice(0, 3)) {
            if (!fogport.pending(w).some((p) => p.seat === seat)) break;
            const res = fogport.apply(w, seat, c);
            if (!res.ok) return `seat ${seat}: ${canonical(c)} rejected in sampled world (${res.code})`;
          }
        }
        return null;
      },
    });
    expect(rep.failures.slice(0, 3)).toEqual([]);
    expect(checked).toBeGreaterThan(1000);
  });
}
