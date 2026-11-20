import type { MissionId } from '@fogport/content';
import type { SimResult, SimSeat } from './sim';

/** 模擬結果的統計與 Markdown 呈現（scripts/sim.ts 使用；邏輯放這裡才能測試） */

export type SeatFilter = (s: SimSeat, r: SimResult) => boolean;

const isDrifter = (s: SimSeat) => s.faction === 'drifter';

export const pct = (a: number, b: number): string => (b ? `${((100 * a) / b).toFixed(1)}%` : '—');
const pctNum = (x: number | null): string => (x === null ? '—' : `${(100 * x).toFixed(1)}%`);
const pp = (x: number | null): string => (x === null ? '—' : `${x >= 0 ? '+' : ''}${(100 * x).toFixed(1)}`);

/**
 * 該局的公平基準：每個「獨立勝負單位」機會均等＝1 ÷（出現的組織數＋游離者人數）。
 * 兩個組織都在場時等於 1/(d+2)（d＝游離者人數）；輕快 3、4 人是抽池，
 * 可能只有一個組織在場（例如青潮會＋2 名游離者＝3 個單位），所以依實際分配計。
 */
export function fairShare(r: SimResult): number {
  const tide = r.seats.some((s) => s.faction === 'tide') ? 1 : 0;
  const amber = r.seats.some((s) => s.faction === 'amber') ? 1 : 0;
  const d = r.seats.filter(isDrifter).length;
  return 1 / Math.max(1, tide + amber + d);
}

export interface SeatRateRow {
  n: number;
  games: number;
  orgSeats: number;
  orgWins: number;
  /** 組織成員每座勝率；沒有樣本為 null */
  orgRate: number | null;
  /** 組織成員座位的平均公平基準 */
  orgFair: number | null;
  driftSeats: number;
  driftWins: number;
  driftRate: number | null;
  driftFair: number | null;
  /** 游離者每座勝率 ÷ 組織成員每座勝率 */
  ratio: number | null;
}

/** 各人數的每座勝率（逐座計，公平基準逐座依該局實際分配平均） */
export function seatRates(results: SimResult[], filter: SeatFilter = () => true): SeatRateRow[] {
  const ns = [...new Set(results.map((r) => r.seatCount))].sort((a, b) => a - b);
  return ns.map((n) => {
    const gs = results.filter((r) => r.seatCount === n);
    let orgSeats = 0;
    let orgWins = 0;
    let orgFairSum = 0;
    let driftSeats = 0;
    let driftWins = 0;
    let driftFairSum = 0;
    for (const r of gs) {
      const fair = fairShare(r);
      for (const s of r.seats) {
        if (!filter(s, r)) continue;
        if (isDrifter(s)) {
          driftSeats++;
          driftWins += s.win ? 1 : 0;
          driftFairSum += fair;
        } else {
          orgSeats++;
          orgWins += s.win ? 1 : 0;
          orgFairSum += fair;
        }
      }
    }
    const orgRate = orgSeats ? orgWins / orgSeats : null;
    const driftRate = driftSeats ? driftWins / driftSeats : null;
    return {
      n,
      games: gs.length,
      orgSeats,
      orgWins,
      orgRate,
      orgFair: orgSeats ? orgFairSum / orgSeats : null,
      driftSeats,
      driftWins,
      driftRate,
      driftFair: driftSeats ? driftFairSum / driftSeats : null,
      ratio: orgRate && driftRate !== null ? driftRate / orgRate : null,
    };
  });
}

export interface MissionRow {
  mission: MissionId;
  picks: number;
  wins: number;
  rate: number;
  /** 勝利時真情報張數同時達到 drifterTrueWin */
  trueWin: number;
}

function missionRows(seats: Array<{ s: SimSeat }>): MissionRow[] {
  const by = new Map<MissionId, MissionRow>();
  for (const { s } of seats) {
    if (!isDrifter(s) || !s.mission) continue;
    const cur = by.get(s.mission) ?? { mission: s.mission, picks: 0, wins: 0, rate: 0, trueWin: 0 };
    cur.picks++;
    if (s.win) {
      cur.wins++;
      if (s.trueWinMet) cur.trueWin++;
    }
    by.set(s.mission, cur);
  }
  const rows = [...by.values()];
  for (const row of rows) row.rate = row.wins / row.picks;
  return rows.sort((a, b) => b.rate - a.rate || b.picks - a.picks);
}

/** 各機密任務（只看游離者座位）：被選次數、獲勝次數、勝率；依勝率由高到低 */
export function missionStats(results: SimResult[], filter: SeatFilter = () => true): MissionRow[] {
  return missionRows(results.flatMap((r) => r.seats.filter((s) => filter(s, r)).map((s) => ({ s }))));
}

/** 各機密任務依人數拆開 */
export function missionStatsByN(results: SimResult[], filter: SeatFilter = () => true): Map<number, MissionRow[]> {
  const out = new Map<number, MissionRow[]>();
  const ns = [...new Set(results.map((r) => r.seatCount))].sort((a, b) => a - b);
  for (const n of ns) out.set(n, missionStats(results.filter((r) => r.seatCount === n), filter));
  return out;
}

export interface DrifterWinBreakdown {
  /** 至少有一名游離者獲勝的局數 */
  games: number;
  /** 獲勝的游離者座位數 */
  seats: number;
  /** 獲勝座位中，任務條件成立（含同時達到 true6） */
  mission: number;
  /** 僅靠 true6 獲勝（任務未成立） */
  trueOnly: number;
  /** 兩者都成立 */
  both: number;
  /** 其餘（最後倖存等） */
  other: number;
}

/** 游離者勝局的來源：機密任務、真情報 true6（輕快）、最後倖存 */
export function drifterWinBreakdown(results: SimResult[]): DrifterWinBreakdown {
  const b: DrifterWinBreakdown = { games: 0, seats: 0, mission: 0, trueOnly: 0, both: 0, other: 0 };
  for (const r of results) {
    const winners = r.seats.filter((s) => isDrifter(s) && s.win);
    if (winners.length) b.games++;
    for (const s of winners) {
      b.seats++;
      if (s.missionMet && s.trueWinMet) b.both++;
      else if (s.missionMet) b.mission++;
      else if (s.trueWinMet) b.trueOnly++;
      else b.other++;
    }
  }
  return b;
}

/** 極端值的最低樣本數：低於這個數字的格子不列入極端值 */
const MIN_PICKS = 30;
const HIGH = 0.5;
const LOW = 0.12;

const rateCell = (row: MissionRow | undefined, minPicks: number): string => {
  if (!row || row.picks < minPicks) return row ? `(${row.wins}/${row.picks})` : '—';
  return `${pct(row.wins, row.picks)} (${row.wins}/${row.picks})`;
};

/** 每座勝率表（Markdown 行） */
export function renderSeatRates(title: string, rows: SeatRateRow[]): string[] {
  const out: string[] = [];
  out.push(`**${title}**`, '');
  out.push('| 人數 | 組織座數 | 組織每座勝率 | 游離座數 | 游離者每座勝率 | 倍率（游離／組織） | 公平基準（組織／游離） | 偏離基準（組織／游離，百分點） |');
  out.push('|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const ratio = r.ratio === null ? '—' : `${r.ratio.toFixed(2)}x`;
    const orgDev = r.orgRate !== null && r.orgFair !== null ? r.orgRate - r.orgFair : null;
    const driftDev = r.driftRate !== null && r.driftFair !== null ? r.driftRate - r.driftFair : null;
    out.push(
      `| ${r.n} | ${r.orgSeats} | ${pctNum(r.orgRate)} | ${r.driftSeats} | ${pctNum(r.driftRate)} | ${ratio} | ${pctNum(r.orgFair)} ／ ${pctNum(r.driftFair)} | ${pp(orgDev)} ／ ${pp(driftDev)} |`,
    );
  }
  out.push('');
  return out;
}

/** 機密任務表（整體＋依人數）；極端值＝樣本數足夠且勝率過高或過低 */
export function renderMissionStats(title: string, overall: MissionRow[], byN: Map<number, MissionRow[]>): string[] {
  const out: string[] = [];
  const total = overall.reduce((s, r) => s + r.picks, 0);
  out.push(`**${title}**`, '');
  out.push('| 機密任務 | 被選次數（佔比） | 獲勝次數 | 勝率 | 其中 true6 同時達成 | 標記 |');
  out.push('|---|---|---|---|---|---|');
  for (const r of overall) {
    const flag = r.picks < MIN_PICKS ? '樣本少' : r.rate >= HIGH ? '偏高' : r.rate <= LOW ? '偏低' : '';
    out.push(`| ${r.mission} | ${r.picks}（${pct(r.picks, total)}） | ${r.wins} | ${pct(r.wins, r.picks)} | ${r.trueWin} | ${flag} |`);
  }
  out.push('');

  const ns = [...byN.keys()];
  out.push(`依人數（勝率與 勝/選；樣本少於 ${MIN_PICKS / 3} 次的格子只列次數）：`, '');
  out.push(`| 機密任務 | ${ns.map((n) => `${n} 人`).join(' | ')} |`);
  out.push(`|---|${ns.map(() => '---').join('|')}|`);
  for (const r of overall) {
    const cells = ns.map((n) => rateCell(byN.get(n)!.find((x) => x.mission === r.mission), MIN_PICKS / 3));
    out.push(`| ${r.mission} | ${cells.join(' | ')} |`);
  }
  out.push('');

  const cells: Array<{ n: number; row: MissionRow }> = [];
  for (const [n, rows] of byN) for (const row of rows) if (row.picks >= MIN_PICKS) cells.push({ n, row });
  const hi = cells.filter((c) => c.row.rate >= HIGH).sort((a, b) => b.row.rate - a.row.rate).slice(0, 6);
  const lo = cells.filter((c) => c.row.rate <= LOW).sort((a, b) => a.row.rate - b.row.rate).slice(0, 6);
  const fmt = (c: { n: number; row: MissionRow }) => `${c.n} 人 ${c.row.mission} ${pct(c.row.wins, c.row.picks)}（${c.row.wins}/${c.row.picks}）`;
  out.push(`- 極端偏高（人數×任務，樣本 ≥ ${MIN_PICKS}、勝率 ≥ ${HIGH * 100}%）：${hi.length ? hi.map(fmt).join('、') : '無'}`);
  out.push(`- 極端偏低（樣本 ≥ ${MIN_PICKS}、勝率 ≤ ${LOW * 100}%）：${lo.length ? lo.map(fmt).join('、') : '無'}`);
  out.push('');
  return out;
}

export function renderDrifterWinBreakdown(b: DrifterWinBreakdown, hasTrueWin: boolean): string[] {
  const out: string[] = [];
  out.push(
    `- 游離者勝局 ${b.games} 局、獲勝座位 ${b.seats}：僅任務 ${b.mission}、` +
      (hasTrueWin ? `僅 true6（drifterTrueWin）${b.trueOnly}（佔獲勝座位 ${pct(b.trueOnly, b.seats)}）、任務與 true6 同時 ${b.both}、` : '') +
      `其他（最後倖存等）${b.other}`,
  );
  out.push('');
  return out;
}
