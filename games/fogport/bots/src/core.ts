import { cardImpl, skillImpl } from '../../rules/src/impls';
import {
  evalSpec,
  missionClaimReason,
  ownMission,
  progress as rulesProgress,
  type ProgressView,
} from '../../rules/src/missions/index';

// CORE-REQ: `@fogport/rules` 的套件入口尚未匯出 `missions/*` 與 `impls` 的查詢函式。
// ENGINE_DESIGN §7.5 要求 bots 使用 `progress(v, seat)` 與實作的 `meta`，因此在入口補上
// `export { progress, evalSpec, ownMission, missionClaimReason } from './missions/index'`
// 與 `export { cardImpl, skillImpl } from './impls'` 之前，bots 以相對路徑直接取用。
export { cardImpl, skillImpl, evalSpec, missionClaimReason, ownMission, rulesProgress };
export type { ProgressView };
