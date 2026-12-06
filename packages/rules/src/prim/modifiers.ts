// 原語 10：效果修飾。修飾器的查詢函式與合併規則都在 mods.ts（核心的固定查詢點）；
// 這裡統一匯出，讓技能實作只從 prim 取用，也讓 Alias（替代用法）有單一入口。
export {
  aliasFor,
  aliasesFor,
  canTarget,
  cardOverrideFor,
  coWinCandidates,
  drawAlts,
  drawCountFor,
  elimSuppressed,
  extraTargetsFor,
  extraTimingFor,
  genders,
  hideIdentityOnElim,
  idActionChoiceFor,
  isGender,
  isUnrespondable,
  isUnvoidable,
  isXmitImmune,
  modesFor,
  triggersBeforeCheck,
  winBeforeElim,
} from '../mods';
export type { Alias, DrawPhaseAlt, ExtraTiming, ModCtx, ModHooks } from '../registry';
