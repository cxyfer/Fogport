# 技能批次歸屬（OWNERS）

本檔由 `registry.test.ts` 產生與檢查，不要手動修改；批次表的來源是 `owners.ts`（ENGINE_DESIGN §5.2）。

規則：每位批次實作者只改自己的批次檔案與對應的測試檔；需要核心變更時走 `// CORE-REQ:`（ENGINE_DESIGN §9.3）。

## 批次 A（13 個技能）

檔案：`skills/a-phase.ts`　測試：`skills/a-phase.test.ts`

| 技能 | 規則組 | 種類 | 效果 |
|---|---|---|---|
| c02.b1 | brisk | active | raidHandsReturn |
| c05.b2 | brisk | trigger | sacrificeBottomIntel |
| c06.b1 | brisk | trigger | ambushHandSteal |
| c09.b2 | brisk | trigger | witherEachTurn |
| c10.b1 | brisk | modifier | drawFourOrEndDraw |
| c15.b1 | brisk | modifier | drawBonusWhenLow |
| c19.b2 | brisk | trigger | bribeForIntel |
| c21.b1 | brisk | trigger | deadlyRummage |
| c24.b2 | brisk | active | tacticalDraw |
| c25.b1 | brisk | modifier | drawThreeReturnOne |
| c25.b2 | brisk | trigger | colorTax |
| c11.k1 | classic | trigger | lockAnyoneAtStart |
| c25.k1 | classic | modifier | drawThree |

## 批次 B（20 個技能）

檔案：`skills/b-receive.ts`　測試：`skills/b-receive.test.ts`

| 技能 | 規則組 | 種類 | 效果 |
|---|---|---|---|
| c05.b1 | brisk | trigger | pickDiscardAsIntel |
| c06.b2 | brisk | trigger | forgeryOnRealAccept |
| c10.b2 | brisk | active | takeForgeryInstead |
| c12.b1 | brisk | trigger | reorderDeckTop |
| c12.b2 | brisk | trigger | plantDiscardForgery |
| c14.b1 | brisk | trigger | rivalForgeryDraw |
| c16.b2 | brisk | trigger | drawGiveOnAccepted |
| c20.b1 | brisk | trigger | employerBond |
| c05.k2 | classic | trigger | forgeryScatter |
| c07.k2 | classic | trigger | coverOnAccept |
| c12.k1 | classic | trigger | plantForgeryOnAccept |
| c12.k2 | classic | trigger | drawOnGain |
| c13.k2 | classic | trigger | lootOnForgery |
| c13.k3 | classic | trigger | reverseRealIntel |
| c14.k1 | classic | trigger | drawThreeReturnOneOnForgery |
| c15.k1 | classic | trigger | drawTwoPlantOne |
| c18.k1 | classic | trigger | snatchOnForgery |
| c18.k2 | classic | trigger | peekAndTakeOnForgery |
| c20.k1 | classic | trigger | comboOnForgery |
| c23.k3 | classic | trigger | plantIntelOnForgery |

## 批次 C（20 個技能）

檔案：`skills/c-xmit.ts`　測試：`skills/c-xmit.test.ts`

| 技能 | 規則組 | 種類 | 效果 |
|---|---|---|---|
| c02.b2 | brisk | active | swapRealIntelAtRecv |
| c04.b1 | brisk | active | counterBurnAtRecv |
| c04.b2 | brisk | active | takeOverRecv |
| c08.b2 | brisk | active | quickPeekIntel |
| c11.b2 | brisk | active | exposeAndHandoff |
| c13.b2 | brisk | active | redrawExtraSend |
| c14.b2 | brisk | trigger | declareGiveOrTake |
| c18.b2 | brisk | active | shuffleHatIntel |
| c22.b1 | brisk | active | peekSwapDeckTop |
| c04.k1 | classic | active | asIntercept |
| c04.k2 | classic | trigger | counterInterceptSwap |
| c04.k3 | classic | trigger | pickOffColorAfterIntercept |
| c08.k1 | classic | active | quickPeekDraw |
| c08.k3 | classic | active | shieldSentIntel |
| c09.k2 | classic | active | kissForgeryCourier |
| c11.k3 | classic | active | forgeryAsCourier |
| c22.k2 | classic | active | swapWithDeckTop |
| c22.k3 | classic | modifier | deepDeckLook |
| c23.k1 | classic | active | exposeSealedDraw |
| c24.k1 | classic | active | coverAsSkip |

## 批次 D（15 個技能）

檔案：`skills/d-fate.ts`　測試：`skills/d-fate.test.ts`

| 技能 | 規則組 | 種類 | 效果 |
|---|---|---|---|
| c07.b2 | brisk | trigger | dyingHandIntel |
| c21.b2 | brisk | trigger | secretMission |
| c01.k3 | classic | trigger | legacyIntel |
| c06.k2 | classic | trigger | plantForgeriesOnOut |
| c10.k2 | classic | trigger | lastGambit |
| c10.k3 | classic | modifier | deepLook |
| c11.k2 | classic | trigger | drawFourGiveOne |
| c14.k2 | classic | trigger | rescueFemale |
| c14.k3 | classic | trigger | inheritMaleHand |
| c15.k2 | classic | modifier | heroicOrder |
| c16.k3 | classic | trigger | winWithFemale |
| c17.k2 | classic | trigger | lootEliminated |
| c19.k1 | classic | modifier | bothGenders |
| c21.k2 | classic | trigger | succeedIdentity |
| c24.k3 | classic | active | forgeryImmunityTurn |

## 批次 E（19 個技能）

檔案：`skills/e-modifier.ts`　測試：`skills/e-modifier.test.ts`

| 技能 | 規則組 | 種類 | 效果 |
|---|---|---|---|
| c01.b1 | brisk | modifier | intelAsCard |
| c01.b2 | brisk | modifier | probeShield |
| c07.b1 | brisk | modifier | rummageReach |
| c16.b1 | brisk | modifier | outOfTurnLockRummage |
| c17.b2 | brisk | modifier | interrogateProbe |
| c19.b1 | brisk | active | borrowSkill |
| c22.b2 | brisk | modifier | forcedSendCommission |
| c01.k2 | classic | modifier | probeBluff |
| c05.k3 | classic | active | unrespondableCards |
| c06.k3 | classic | active | forceLockOther |
| c07.k1 | classic | active | voidAnyCard |
| c07.k3 | classic | active | seizeVoid |
| c13.k1 | classic | modifier | forgeryAsLock |
| c16.k1 | classic | modifier | lockOutOfTurn |
| c16.k2 | classic | trigger | lockDrawGive |
| c16.k4 | classic | active | courierAsLock |
| c20.k2 | classic | modifier | sealedAsLock |
| c20.k3 | classic | active | anyCardAsLock |
| c21.k3 | classic | active | intelAsAnyCard |

## 批次 F（17 個技能）

檔案：`skills/f-reaction.ts`　測試：`skills/f-reaction.test.ts`

| 技能 | 規則組 | 種類 | 效果 |
|---|---|---|---|
| c08.b1 | brisk | trigger | drawOnVoidPeek |
| c11.b1 | brisk | trigger | drawWhenTargeted |
| c17.b1 | brisk | trigger | salvageBurned |
| c18.b1 | brisk | trigger | pilferOnUse |
| c23.b1 | brisk | trigger | scavengeDiscard |
| c24.b1 | brisk | trigger | refillWhenEmpty |
| c01.k1 | classic | trigger | flipDrawWhenTargeted |
| c02.k1 | classic | trigger | flipDrawWhenTargeted |
| c05.k1 | classic | trigger | drawSixReturnTwo |
| c08.k2 | classic | trigger | coverOnVoidPeek |
| c12.k3 | classic | trigger | punishProbeEffect |
| c17.k1 | classic | trigger | probeStealCard |
| c17.k3 | classic | trigger | stripHandOnProbe |
| c21.k1 | classic | trigger | drawTwoReturnOne |
| c22.k1 | classic | trigger | drawTwoReturnOne |
| c23.k2 | classic | active | previewProbe |
| c24.k2 | classic | trigger | refillWhenEmpty |

## 批次 G（20 個技能）

檔案：`skills/g-actions.ts`　測試：`skills/g-actions.test.ts`

| 技能 | 規則組 | 種類 | 效果 |
|---|---|---|---|
| c03.b1 | brisk | active | reloadByDiscard |
| c03.b2 | brisk | active | snipeOneIntel |
| c09.b1 | brisk | active | bloodBurst |
| c13.b1 | brisk | active | revealBurnForgery |
| c15.b2 | brisk | active | forfeitForgeriesForIntel |
| c20.b2 | brisk | active | assassinForgery |
| c23.b2 | brisk | active | declareIdentityGuess |
| c01.k4 | classic | active | selfForgeryDraw |
| c02.k2 | classic | active | coverAndMutualPeek |
| c02.k3 | classic | active | revealBothIdentities |
| c03.k1 | classic | active | snipeThreeIntel |
| c03.k2 | classic | active | snipeAnyIntel |
| c06.k1 | classic | active | returnIntelToDeck |
| c09.k1 | classic | active | bloodRose |
| c10.k1 | classic | active | pullHandsGiveDraw |
| c18.k3 | classic | active | reclaimRealIntel |
| c19.k2 | classic | active | bribeHandsTakeIntel |
| c19.k3 | classic | active | sellRealIntels |
| c25.k2 | classic | active | burnThreeForgeries |
| c25.k3 | classic | active | dumpForgeryOnMale |
