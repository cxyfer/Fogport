# 引擎擴充設計（ENGINE_DESIGN）

- 狀態：v1 草案，2026-11-21（Architect）
- 依據：`docs/adr/0006-mirror-original-content.md`、`ORIGINAL_MAP.md` §3／§5／§6／§7／§8、`RULES.md`、`DECISIONS.md`（D-RULE、D-SDK）、原 `docs/sdk/GAME_MODULE.md`（平台已抽離至 `game-platform`，契約與 `P-*` 平台規格見該倉庫）
- 範圍：`packages/rules` 從「12 張牌＋21 位 × 2 技能」擴充到「19 種牌效果＋124 個技能（輕快 50、經典 74）＋c19 的固定規則＋約 40 種機密任務」
- 本檔只用技能 id（`c06.b2`）、牌 id（`lock`）與本專案的顯示名稱，不寫原版名稱
- 「🔶」＝規則有歧義，本檔先給預設裁定，實作照預設做，結果記進 `DECISIONS.md`

## 0. 摘要

### 0.1 五個最重要的決定

1. **觸發走事件匯流排，不再在流程裡寫死 `passiveOn`**。所有「當 X 時」都由核心在固定的觸發點呼叫 `emit(s, trig)`；註冊表找出訂閱者，依「回合玩家的下一位起、回合玩家最後」排序後推進流程堆疊（§1）。
2. **可選觸發一律用「詢問窗口」（`offer`）**。如果發動者可能是蓋著的人物（存在與否是隱藏資訊），窗口座位只依公開資訊決定，交給平台的 P-MATCH-12／13 防洩漏。不另開單人 decision，避免從 `pending` 看出「這個人有技能可用」（§1.4）。
3. **效果是可序列化的小型狀態機**。所有牌效果與技能都實作成 `resolve(ctx)`，需要玩家選擇時呼叫 `ctx.ask(seat, question, nextPhase)`，接續寫成 `{ s: 'fx', … }` 流程步驟。這樣可以取代現有寫死的 `give`／`swap`／`heir`／`recall-discard` decision，也保住 D-RULE-10 的 JSON 往返（§2.6）。
4. **註冊表用「明確匯出、集中合併」，不用 import 副作用**。每個批次一個檔案，匯出 `SkillImplMap`；`skills/index.ts` 由核心先建好，合併時檢查 key 不重複。核心另外替每個效果放一個 `todo` 存根，所以各批次只改自己的檔案（§5.3）。
5. **輸贏判定改成管線**：收集勝利宣告 → 任務掛鉤（c14／c24／c25 類）→ 優先順序（R-WIN-06 與例外）→ 共同獲勝者（c16.k3）。出局判定也改成管線：救援 → 抗出局 → 換身分 → 出局紀錄（順序、親手）→ 出局觸發 → 清理（§2.8、§6）。

### 0.2 現有引擎阻礙擴充的結構問題與最小改法

| # | 問題（檔案） | 影響 | 最小改法 |
|---|---|---|---|
| S1 | 每位人物只有一個主動、一個被動：`ownActive`、`activeSkill`、`passiveSkill`、`passiveOn`（engine／legal／util，bots 也用） | 經典 3–4 技能無法表示 | 改成 `skillsOf(s, seat): SkillRef[]`（含技能暫借暫借），技能可用性用 `skillState()` 統一判斷 |
| S2 | 被動技能散落在 `exec`：`after-receive`、`mourn`、`turn-check`、`doReject`、`decide` 的 `courierLock` | 每加一個觸發都要改 engine.ts，造成檔案衝突 | 改成在固定觸發點呼叫 `emit`（§1.2），engine.ts 不再出現任何技能 id 或效果名 |
| S3 | `handle()` 依 decision 寫死 switch（`give`／`swap`／`heir`／`recall-discard`） | 127 個技能要上百種選擇 | 改成通用的 `choose` decision 加 `{ t: 'choose', pick }` 指令（§2.6） |
| S4 | `legal.ts` 的 `responseArgs`／`mainArgs` 依效果名 switch | 所有批次都要改 legal.ts | legal.ts 只負責分派，合法參數由各實作的 `args(v, seat, at)` 提供 |
| S5 | `known` 只追蹤手牌與傳遞中的情報 | 移出遊戲的牌、檢視牌庫頂、選項清單都是新的隱藏區 | 新增 `exile`、`looks`、choose 選項的可見性；`hiddenFacts` 一併列出（§2.4） |
| S6 | `Xmit` 沒有 id；換單後重新傳遞時，堆疊上綁定舊傳遞的效果無法判斷已失效 | 結算失敗的語意不清 | 新增 `Xmit.id`，每次（重新）傳遞遞增；與傳遞相關的 `StackItem` 記下 `xmitId` |
| S7 | `runCheck` 一判出局就立刻 `eliminate`；`elimBy` 只是計數 | 救援、抗出局、換身分、出局順序、「親手」都無法實作 | 改成出局管線，加上 `elims` 紀錄（§2.8） |
| S8 | `pending()` 對非窗口 decision 公開 `kind` | 對蓋著的人物開單人詢問會洩漏 | 可選觸發用 `offer` 窗口（§1.4） |
| S9 | `setup` 沒有座位性別參數 | 性別條件無法判斷 | 依契約加上 `seats?`，性別存進 `PState.gender`（公開） |
| S10 | D-RULE-12 寫死「每個主動技能每回合一次」 | c19.k2「一回合可多次」、c20.b2「同一時間點不可重複」 | 次數改成資料 `uses`（§10 契約需求）；預設仍是每回合一次 |

## 1. 事件與觸發模型

### 1.1 三種技能如何掛進引擎

| 內容 `kind` | 引擎對應 | 進入點 |
|---|---|---|
| `active` | 指令 `{ t: 'skill' }`；在 main、窗口、候選者決定（輕快抵達）時由 `args` 列出 | `legal` → `handle` |
| `trigger` | 訂閱 `TriggerId`；強制的直接排入流程，可選的開 `offer` 詢問 | 核心觸發點 `emit` |
| `modifier` | 查詢掛鉤（抽牌數、可否指定、替代用法、不可回應……），不產生流程步驟 | 核心規則查詢 `mods.*` |
| `limited` | 與 `active` 相同，另檢查 `gameUses` | 同 active |

技能可用狀態統一由一個函式判斷，legal 與引擎共用（只用公開資訊與擁有者本人的資訊）：

```ts
/** 輕快 covert＝蓋著時可用、發動後翻開；overt＝翻開時可用、發動後蓋起；fixed＝翻開時生效
 *  經典 requiresCovered（●）＝蓋著時可用、發動後翻開；requiresOpen（○◎）＝翻開時才有效 */
function skillState(s: Pick<FState, 'ruleset'>, p: SkillHolder, def: SkillDef): 'usable' | 'inactive';
```

🔶 **輕快狀態技能的方向**：`ORIGINAL_MAP` §5.1 的說明句寫「隱＝蓋著時可用，發動後翻開」，但表內所有「隱」技能的效果都寫「蓋起」、所有「顯」技能都寫「翻開」，兩者互相矛盾。**預設以效果文字為準**：寫「翻開」的技能（表中的「顯」）＝蓋著時可用 → `covert`；寫「蓋起」的技能（表中的「隱」）＝翻開時可用 → `overt`。這與現有引擎的 `covert` 語意相同。內容層請照這個對應填 `SkillDef`，並修正 §5.1 的說明句。

D-RULE-05 照舊：觸發與修飾技能只在「翻開且存活」時生效；例外是技能資料標明 `requiresCovered`／`covert` 的觸發技能，它們在蓋著時生效，生效後翻開。

### 1.2 觸發點（`TriggerId`）

核心負責在下列時點呼叫 `emit`。批次實作者只訂閱，不新增觸發點；真的需要新的觸發點時，由核心加（見 §9 的變更流程）。

| TriggerId | 時點（由誰 emit） | ctx 欄位 | 用到的技能（舉例） |
|---|---|---|---|
| `turnStart` | 回合開始、抽牌前（flow/turn） | `seat` | c11.k1、c24.b2、c19.b1 |
| `drawPhase` | 取代抽牌階段（查詢型，見 §1.6） | `seat, base` | c10.b1、c24.b2、c25.k1 |
| `afterDraw` | 抽牌階段之後、出牌之前 | `seat` | c02.b1 |
| `turnEnd` | 回合結束、棄牌之後 | `seat` | c05.b2、c06.b1、c09.b2、c25.b2、c19.b2（他人）、c21.b1（他人）、c24.k3 |
| `preXmit` | 輕快：進入傳遞階段、選牌之前（新回應點，§10） | `seat` | 委託、c22.b2 |
| `transmitted` | 傳出宣告之後（回應點①之前） | `xmit` | c14.b2 |
| `arrived` | 情報抵達候選者 | `seat, xmit` | c11.b2、c22.k2 |
| `backToSender` | 暗傳／明傳繞回、專遞退回傳出者 | `xmit` | 換單（輕快） |
| `receiving` | 收下即將成立（可被取代） | `seat, card, via` | c10.b2 |
| `received` | 「收下」成立（傳遞收下，或輕快的直接收下） | `seat, card, via, sender, origin, cls` | c05.b1、c06.b2、c12.*、c16.b2、c14.b1、c20.b1、c12.k1、c13.k2、c13.k3、c18.k1、c20.k1 |
| `gained` | 情報區新增任一張（含經典「放到面前」） | `seat, cards[], by, cls[]` | c12.k2、c14.k1、c15.k1、c05.k2、c18.k2、c23.k3、c24.k3 |
| `cardUsed` | 牌放上堆疊（或不可回應時直接結算前） | `item` | c08.b1、c18.b1、c07.k1、c07.k3、c08.k2、c23.k2、c16.k2、c21.k1 |
| `targeted` | 牌或技能以某人為目標，結算成功之後 | `seat, item` | c11.b1、c01.k1、c02.k1 |
| `cardResolved` | 牌結算完（未失效） | `item` | c17.k1、c22.k1、c21.k1 |
| `cardVoided` | 牌被作廢 | `item, by` | c05.k1、c07.b1（收回） |
| `burned` | 情報被焚毀 | `owner, card, by` | c17.b1 |
| `discarded` | 有人棄牌（非出局清理） | `seat, cards, reason` | c23.b1 |
| `handEmpty` | 手牌數變成 0 | `seat` | c24.b1、c24.k2 |
| `probeAction` | 有人因探口風抽牌或棄牌 | `seat, by, action` | c12.k3、c17.k3 |
| `beforeElim` | 判定某人將出局、尚未出局 | `seat, by` | c14.k2（救援）、c24.k3、c15.k2 |
| `elimPreReveal` | 已確定出局、公開身分之前 | `seat` | c21.k2 |
| `eliminated` | 出局成立、清理之前 | `seat, by, order` | c07.b2、c01.k3、c10.k2、c06.k2、c11.k2、c14.k3、c17.k2 |
| `winClaim` | 輸贏管線（§6.4） | `claims` | c14／c24／c25 的任務、c16.k3 |

### 1.3 `emit` 與同時觸發的結算順序

```ts
interface TrigCtx { id: TriggerId; seq: number; [k: string]: Json }

/** 找出所有訂閱者，依序排入流程；不直接執行 */
function emit(s: FState, t: TrigCtx): void {
  const hits = collectTriggers(s, t);            // 依座位排序，同一座位依技能在人物上的順序
  const forced = hits.filter((h) => !h.optional);
  // 要不要開 offer 只能看公開資訊（offerSeats），不能看 hits：hits 含蓋著人物的實際技能
  // 開了 offer 就在關閉時把強制觸發與已選擇的可選觸發一起依座位排序結算
  if (offerSeats(s, t).length) push(s, { s: 'offer', trig: t });
  else push(s, ...forced.map(trigRun));
}
```

- **順序**：`seatsFrom(s.active, 'cw', n)`，也就是回合玩家的下一位起依座位號遞增，回合玩家排最後。出局觸發的順序相同（`ORIGINAL_MAP` §7）。同一位玩家有多個技能同時觸發時，依技能在人物資料上的順序。
- **巢狀**：結算一個觸發時又產生新事件，新事件的觸發排在流程堆疊上方，先結算完，再回來處理原本事件剩下的觸發（深度優先）🔶。這是流程堆疊的自然行為，不另外實作佇列。
- **觸發當下的快照**：`collectTriggers` 在 emit 當下判斷「誰的技能會觸發」。輪到結算時再檢查一次擁有者狀態：存活（`eliminated` 類觸發例外）、技能仍可用（例如前一個觸發把他蓋起、或技能暫借期間被借走）。不符合就以 `fizzle` 事件略過。
- **一個事件只詢問一次**：同一個 `TrigCtx.seq` 不會重開 offer。

### 1.4 `offer` 詢問窗口（可選觸發）

```ts
| { k: 'offer'; id: string; trig: TrigCtx; seats: SeatId[]; subs: Record<string, FCmd> }
```

- `seats = offerSeats(s, t)`：**只依公開資訊**決定，演算法如下：
  1. 翻開的人物：擁有可選、可用、`when()` 成立的觸發技能的座位
  2. 蓋著且存活的座位：如果 `t.id` 屬於 `HIDDEN_CAPABLE`（由內容資料靜態算出：有「蓋著可用」技能訂閱的觸發），而且座位關係成立（例如「自己回合結束」只看回合玩家、「他人收下」排除收下者），就一律加入，不管他實際上是哪個人物
- 每個座位可以提交一個 `{ t: 'skill', skill, … }` 或 `{ t: 'pass' }`。
- 平台把它當成回應窗口（`window: 'response'`、`windowId`），適用 P-MATCH-12／13：沒有合法回應的座位由伺服器自動略過，而且窗口有最短持續時間。所以「蓋著的人被詢問」不會洩漏他是誰。
- 關閉時，把所有選擇發動的技能與強制觸發合在一起，依 §1.3 的座位順序排成 `trigRun` 步驟。這和回應窗口「只取最先輪到的一位」不同，因為同時觸發的技能全部都要結算。
- `seats` 為空時不開窗口，強制觸發直接依座位順序結算。
- 開窗成本：時點剛好是既有回應點的技能（例如輕快「他人情報接收時」＝收下宣告、經典「傳遞時」＝抵達），內容層要建成 `active` 並設 `timing`，而不是 `trigger`。它們會出現在那個回應點的窗口中，不另開 offer（§1.8）。真正會多開的窗口只有：輕快回合玩家蓋著時的 `turnStart`／`turnEnd`，以及有蓋著的玩家時，他人收下真情報之後的 `received`。

### 1.5 「可回應」與「不可回應」

| 類別 | 宣告後 | 窗口 | 能否被作廢 |
|---|---|---|---|
| 功能牌 | 放上結算堆疊 | 開 `card` 回應點 | 可以，除非 `unvoidable`（c16.k4、c20.k3 等修飾器） |
| 經典 ● 技能（`respondable: true`） | 放上結算堆疊 | 開 `card` 回應點 | 不可以（作廢只能作廢牌）；可以被 c07.k1 這類技能版作廢 |
| 經典 ○◎ 技能、輕快所有技能（`respondable: false`） | 付代價、翻面後直接結算（`fx` 步驟） | 不開；結算後重開原回應點的窗口（見下） | 不可以 |
| c05.k3、c21.k3 等「直接生效，不能被回應」 | 牌也直接結算 | 不開 | 不適用 |

- 窗口中選出的回應是不可回應的技能時：直接結算，結算完重新開啟**原本那個回應點**的窗口（`actor` 改成這位回應者）。原本被回應的行動還在等待，其他人可能想對新狀態回應。重開次數受每回合使用次數限制，不會無限循環。
- 「回應」只發生在回應點；觸發技能不是回應，不受 R-RESP-05 限制。
- 經典壓制關係維持 D-RULE-13 的旗標模型：急件（`must`）壓過封鎖（`skip`），不論結算順序；另加「被急件指定者不能被過手轉走」（§4）。

### 1.6 修飾器（查詢掛鉤）

修飾器不產生流程，核心在固定的規則查詢點詢問所有生效中的修飾器。合併規則寫在掛鉤旁邊，與註冊順序無關。

```ts
interface ModHooks {
  drawCount(s: FState, seat: SeatId, base: number): number;                // 依座位順序串接（c15.b1、c25.b1、c25.k1）
  drawPhase(s: FState, seat: SeatId): DrawPhaseAlt[];                       // 取代抽牌的選項（c10.b1、c24.b2）
  canTarget(v: ViewLike, effect: string, by: SeatId, target: SeatId): boolean;  // 全部為 true 才行（c01.b2）
  aliases(v: ViewLike, seat: SeatId): Alias[];                              // 「把 A 當 B 使用」（c13.k1、c16.k4、c20.k2、c20.k3、c09.k2、c11.k3、c01.b1、c21.k3）
  extraTiming(v: ViewLike, seat: SeatId, effect: string): Timing[];         // c16.b1、c16.k1
  unrespondable(s: FState, act: Act): boolean;                              // 任一為 true（c05.k3）
  unvoidable(s: FState, act: Act): boolean;
  xmitImmune(s: FState, x: Xmit, effect: string): boolean;                  // c08.k3
  transmitModes(v: ViewLike, seat: SeatId, card: string): Mode[];           // 抄檢、c13.b2
  elimSuppressed(s: FState, seat: SeatId): boolean;                         // c24.k3
  hideIdentityOnElim(s: FState, seat: SeatId): boolean;                     // c01.b2
  genderOverride(s: FState, seat: SeatId): Gender[] | null;                 // c19.k1
  cardOverride(s: FState, act: Act): string | null;                         // 改寫牌效果（c17.b2、c22.b2）
}
```

**紅線**：會影響**別人**合法指令的修飾器（例如 `canTarget`），擁有者的人物必須是公開的（輕快固定人物、經典 ○）。核心在註冊時檢查：凡是提供 `canTarget` 或影響他人 `extraTiming` 的實作，對應的 `SkillDef` 不可以是 `covert`／`requiresCovered`。否則 legal 只看 view 就算不出來。

### 1.7 打斷與「結算失敗」

每個實作都提供 `valid(s, act): boolean`。核心在三個時點呼叫它：結算堆疊項目時、`trigRun` 時、`fx` 從 `ask` 接續回來時。不成立就送出 `{ t: 'fizzle', item, reason }`，不執行效果：

- 已付出的代價（棄掉的牌、翻面）**不退回**
- 牌照常進棄牌堆（探口風、委託照常移出遊戲）
- 常見原因：目標已出局（`target-out`）、傳遞已結束或已重新傳遞（`xmit-gone`，比對 `xmitId`）、被指定的牌已不在原位（`ref-gone`）、條件不再成立（`cond`，例如密卷的張數）
- 被作廢（`voided`）不算結算失敗，維持現有的 `resolve` 事件 `voided: true`
- 行動者在自己回合出局：沿用 D-RULE-14，但改到出局觸發全部結算完之後才 `abort-turn`

### 1.8 與流程堆疊、decision、回應窗口的整合

```
handle(cmd) ──▶ 指令改變 state、推入 Step ──▶ run() 一路 pop Step，直到出現 decision 或對局結束
                                     │
     Step: 'point' ─▶ window decision（同時收集；D-RULE-02 依座位裁定）
     Step: 'offer' ─▶ offer decision（同時收集；全部依座位排成 trigRun）
     Step: 'trigRun' ─▶ valid? → cost → resolve(ctx)
     Step: 'fx'（ask 的接續）─▶ resolve(ctx) 的下一個 phase
     Step: 'resolve' ─▶ pop StackItem → valid? → impl.resolve(ctx)
```

- D-RULE-02／03 不變：回應窗口仍是同時收集、從被回應的行動者下一位起依座位裁定，只取一位放上堆疊。
- 輕快抵達點（`arrive`）**不開全員窗口**：輕快所有抵達時機的效果（過手、c11.b2）都只有候選者本人能用，所以把它們併進候選者的 `receive` decision 的合法指令（§4.2）。經典維持全員抵達窗口（現有 `arrivalWindow`）。參數改為 `arrivalWindow: 'all' | 'candidate'`。
- 輕快「傳回傳出者時」（`back`）開全員窗口：每次傳遞最多一次，成本可以接受。

## 2. 狀態與型別改動

`FState.v` 改成 `2`，`RULES_VERSION` 改成 `'2'`。舊重播不相容，依 ADR-0006 不保留相容層。

### 2.1 共用小型別

```ts
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Gender = 'male' | 'female';
type CardEffectId = 'void' | 'peek' | 'intercept' | 'consign' | 'cancelRecv' | 'lock' | 'swap' | 'burn'
  | 'divert' | 'resupply' | 'dossier' | 'rummage' | 'probe' | 'commission' | 'notice'   // 輕快 15
  | 'skip' | 'wager' | 'rebalance' | 'fog';                                            // 經典另 4

/** 牌與技能共用的「一次使用」：放上堆疊時包成 StackItem，不可回應時直接交給 resolve */
interface Act {
  by: SeatId;
  src: 'card' | 'skill';
  effect: string;              // CardEffectId 或 SkillEffect
  card: string | null;         // 實際打出的牌（替代用法時是被當成別的牌的那張）
  as: CardEffectId | null;     // 替代用法：把 card 當成哪種牌（c13.k1 等）
  from: 'hand' | 'area' | null;// c01.b1、c21.k3 從情報區打出
  skill: string | null;
  targets: SeatId[];           // 取代舊的 target；多目標（c07.b1）用陣列
  ref: string | null;          // 指定的牌（焚毀的情報、要換的情報）
  cards: string[];             // 已支付的代價（公開時才放；D-RULE-11 的延後選擇不放這裡）
  data: Record<string, Json>;  // 效果自己的參數：宣言的顏色、選項……
}
```

### 2.2 `PState`

```ts
interface PState {
  seat: SeatId;
  identity: IdentityCard;
  /** 換身分（c21.k2）後原本的身分；賽後統計與 R-WIN-02 用 */
  origIdentity: IdentityCard | null;
  idKnownBy: SeatId[];
  idRevealed: boolean;
  /** 輕快 c13.b1「身分只能翻開一次」 */
  idRevealUsed: boolean;
  options: string[];
  character: string | null;
  pickFaceUp: boolean | null;
  faceUp: boolean;
  charPublic: boolean;
  /** 平台傳入的玩家性別（公開，選填） */
  gender: Gender | null;
  hand: string[];
  area: AreaEntry[];
  alive: boolean;
  /** lost＝輸掉遊戲（c19 的固定規則），不算出局、不觸發出局技能、本人不會獲勝 */
  out: 'eliminated' | 'knocked-out' | 'lost' | null;
  /** 技能 id → 本回合已用次數；限定技整局次數在 gameUses */
  turnUses: Record<string, number>;
  gameUses: string[];
  /** 本回合在哪些「時點 seq」用過（c20.b2：同一時間點不可重複） */
  pointUses: Array<{ skill: string; seq: number }>;
  rejectsThisTurn: number;
  /** 仇敵／雇主（c14.b1、c20.b1）：公開 */
  bond: { kind: 'nemesis' | 'employer'; seat: SeatId } | null;
  /** 技能暫借（c19.b1）：借入的技能與出借者；回合結束清除 */
  borrowed: { skill: string; from: SeatId } | null;
  /** 被借走的技能（出借期間失去） */
  lent: string | null;
  /** 額外任務（c21.b2）：抽到的人物 id；只有本人看得到 */
  extraMission: string | null;
  /** 本回合的狀態旗標（c05.k3 不可回應、c08.k3 不受影響、c24.k3 不出局、c20.k3 全手牌當急件、c13.b2 額外傳出） */
  turnFlags: string[];
  /** 本回合獲得的偽報（c24.k3 回合結束時焚毀） */
  gainedThisTurn: string[];
}
```

移除：`elimBy`（改由 `FState.elims` 推導）與 `missionMet`。新的任務都能從 state 與 `elims` 推導出來，不需要另存旗標（§6.2）。

### 2.3 `AreaEntry`、`Xmit`、`StackItem`

```ts
interface AreaEntry {
  card: string;
  mode: Mode;
  /** 責任歸屬：把這張牌放進傳遞或情報區的人（R-ELIM-04、D-RULE-15） */
  origin: SeatId;
  /** 這次傳遞的傳出者；直接收下／放置時＝origin */
  sender: SeatId;
  /** 怎麼來的：xmit＝傳遞收下、direct＝直接收下（輕快）、place＝放到面前（經典） */
  via: 'xmit' | 'direct' | 'place';
  /** 造成這次放置的技能或牌（「使用某技能殺死」類任務用） */
  cause: CauseRef | null;
  /** 放進情報區時的回合（c24.k3 用） */
  turn: number;
}

interface CauseRef { kind: 'intel' | 'card' | 'skill' | 'rule'; seat: SeatId | null; id: string | null }

interface Xmit {
  /** 每次傳出或重新傳遞都遞增（S6） */
  id: number;
  sender: SeatId;
  origin: SeatId;
  card: string;
  mode: Mode;
  dir: Dir;
  target: SeatId | null;
  faceUp: boolean;
  candidate: SeatId | null;
  pos: SeatId;
  delivered: boolean;
  returned: boolean;
  must: SeatId[];
  skip: SeatId[];
  /** 經典過手：視為被急件指定，不能拒收 */
  forcedBy: Array<{ seat: SeatId; by: SeatId; why: 'lock' | 'consign' | 'skill' }>;
  declared: { seat: SeatId; forced: boolean } | null;
  /** 輕快攔截：已改傳到攔截者面前，他可收下或繼續往下傳 */
  diverted: SeatId | null;
  /** 經典攔截：不收下時回到原路徑的位置 */
  resumeAt: { pos: SeatId; candidate: SeatId | null } | null;
  /** 不受某些牌影響（c08.k3）：效果 id 清單 */
  immune: string[];
  /** 這次傳遞是第幾次傳出（c13.b2 額外傳出） */
  nth: number;
}

interface StackItem extends Act {
  id: number;
  /** 作廢類：目標 item id（D-RULE-23：只能是最上層） */
  refItem: number | null;
  /** 綁定的傳遞；結算時 xmit?.id 不同就結算失敗 */
  xmitId: number | null;
  voided: boolean;
  unvoidable: boolean;
}
```

### 2.4 `FState` 新增

```ts
interface FState {
  v: 2;
  // …既有欄位…
  /** 移出遊戲的牌（探口風、委託用完）；token → 知道是哪張的座位 */
  exile: Array<{ card: string; knownBy: SeatId[] }>;
  /** 進行中的私下檢視（牌庫頂、對方手牌）：只供 choose 的選項與 hiddenFacts 使用 */
  looks: Array<{ seat: SeatId; zone: 'deck' | 'hand' | 'xmit'; cards: string[] }>;
  /** 出局紀錄：依發生順序 */
  elims: ElimRecord[];
  /** 已宣告勝利但被 c24 類任務否決的紀錄（賽後顯示用） */
  claims: Array<{ seat: SeatId; reason: string; voidedBy: SeatId | null }>;
  /** 觸發序號：每次 emit 遞增，offer 與 pointUses 以此辨識「同一時間點」 */
  trigSeq: number;
  /** 本回合剩餘傳出次數（預設 1；c13.b2 加 1） */
  xmitLeft: number;
  /** 委託造成的傳出限制 */
  xmitConstraint: { by: SeatId; color: IntelClass; forced: string | null } | null;
}

interface ElimRecord {
  seat: SeatId;
  order: number;               // 1 起算；同一次判定同時出局的人共用同一個 order 🔶
  by: SeatId | null;           // 「親手」：直接造成的座位（§2.8）；自己害死自己時為 null
  cause: CauseRef;
  turn: number;
  hadTrue: number;             // 出局時情報區的真情報數（c03、c09 任務）
  faction: Faction;            // 出局時公開的身分（c01.b2 不公開時仍記下，賽後才給看）
  hand: number;                // 出局當下的手牌數（c01.b1 任務）
  rescued: boolean;            // 被救援救活（c19.k1 任務、c17.k2 不成立）
}
```

### 2.5 `Decision`、`Step`

```ts
type Decision =
  | { k: 'pick'; waiting: SeatId[] }
  | { k: 'setup'; seat: SeatId; q: Question; then: Step }               // 開局指定仇敵／雇主
  | { k: 'main'; seat: SeatId; after: boolean }
  | { k: 'transmit'; seat: SeatId }
  | { k: 'receive'; seat: SeatId; canReject: boolean }                   // 輕快另含抵達時機的出牌與技能
  | { k: 'window'; id: string; point: Point; actor: SeatId; seats: SeatId[]; subs: Record<string, FCmd> }
  | { k: 'offer'; id: string; trig: TrigCtx; seats: SeatId[]; subs: Record<string, FCmd> }
  | { k: 'choose'; seat: SeatId; q: Question; then: Step }
  | { k: 'discard'; seat: SeatId };                                      // 手牌上限

type Step =
  | /* 既有：pick-done, turn-start, draw, main, xmit, point, resolve, move, arrive, decide,
       receive, commit, check, cleanup, abort-turn, turn-end, discard, next-turn */
  | { s: 'setup-bonds' } | { s: 'extra-mission' }
  | { s: 'emit'; trig: TrigCtx }                                         // 延後 emit（避免在 exec 中間改流程）
  | { s: 'offer'; trig: TrigCtx }
  | { s: 'trigRun'; seat: SeatId; skill: string; trig: TrigCtx; cmd: FCmd | null }
  | { s: 'fx'; impl: string; act: Act; phase: number; data: Json; answer: Json | null; itemId: number | null }
  | { s: 'back' }                                                        // 傳回傳出者
  | { s: 'elim-pipe'; seats: SeatId[]; by: SeatId | null; cause: CauseRef; stage: number }
  | { s: 'win-pipe'; stage: number; claims: Claim[] }
  | { s: 'reopen'; point: Point; actor: SeatId };                        // 不可回應的回應結算後重開窗口
```

刪除：`after-receive`、`mourn`、`turn-check`、`draw-n`、`take-random`，全部改成 emit 或 fx。以及 `give`／`swap`／`heir`／`recall-discard` decision，改成 `choose`。

### 2.6 `choose`：通用選擇

```ts
type Question =
  | { q: 'cards'; zone: 'hand' | 'area' | 'discard' | 'look' | 'xmit' | 'exile'; owner: SeatId | null;
      options: string[]; pickMin: number; pickMax: number; done: boolean; label: string }
  | { q: 'seats'; options: SeatId[]; pickMin: number; pickMax: number; label: string }
  | { q: 'option'; options: string[]; label: string }                   // 'draw2' | 'take1' | 'yes' | 'no' …
  | { q: 'color'; options: IntelClass[]; label: string }
  | { q: 'faction'; options: Faction[]; label: string };

// 指令
| { t: 'choose'; pick: Array<string | number> }
```

- **只允許 `pickMax ≤ 2` 的組合列舉**。要選 3 張以上（c19.b2 給 4 張、c15.b2 棄 3 張、c23.b2 棄光）就用「一次選一張」的迴圈：`pickMax: 1`，達到下限後加上 `done: true` 選項（`pick: []` 代表完成）。這樣 legal 的大小是 O(手牌數)，不是組合數。
- 重排（c12.b1、c05.k1 放回牌庫頂）＝連續選「下一張放最上面」；分配（c09.b1、fog）＝先選牌、再選座位，重複。
- `label` 是給 i18n 與 bots 的中性 key，例如 `'pickForgeryToPlace'`。
- **可見性**：`choose` 的 `options` 只有選擇者（與全知、賽後）看得到。其他 viewer 的 `DView` 是 `{ k: 'choose', seat, q: { q, label, count: options.length } }`。選項中的牌如果原本不公開，`known[token]` 要加入選擇者（由 `ask` 統一處理）。
- **接續**：`ctx.ask(seat, q, nextPhase, data)` 設定 `decision = { k: 'choose', seat, q, then: { s: 'fx', …, phase: nextPhase, data } }`。`handle` 收到 `choose` 時，把 `pick` 寫進 `then.answer` 再推入流程。所有接續都存在 state 裡，可以 JSON 往返。
- **逾時預設**（RULES §11）：`cards` 取前 `pickMin` 張（`pickMin = 0` 時選 `done`），`seats` 取第一個，`option`／`color`／`faction` 取第一個。實作者要把「對自己最不利或最中性的選項」放第一個，例如 `option` 的第一項一律是「不發動」。

### 2.7 `FCmd` 與 `FEvent`

```ts
type FCmd =
  | { t: 'pick'; character: string; faceUp: boolean }
  | { t: 'play'; card: string; as?: CardEffectId; from?: 'area'; targets?: SeatId[]; ref?: string; opt?: string }
  | { t: 'skill'; skill: string; targets?: SeatId[]; ref?: string; cards?: string[]; opt?: string }
  | { t: 'reveal' } | { t: 'end' }
  | { t: 'transmit'; card: string; dir?: Dir; target?: SeatId; mode?: Mode }  // mode：抄檢、c13.b2 任選
  | { t: 'accept' } | { t: 'reject' } | { t: 'pass' }
  | { t: 'discard'; card: string }
  | { t: 'choose'; pick: Array<string | number> };
```

`schema.ts`：`targets` 最多 3、`cards` 最多 4、`pick` 最多 6、`opt` 最長 16；未知欄位一律拒絕（P-RT-01）。`opt` 用於宣告時就公開、而且公開也無妨的參數，例如委託宣言的顏色、c14.b2 宣言的選項。

`FEvent` 新增（括號內是 `redact` 規則）：

| 事件 | 欄位 | redact |
|---|---|---|
| `place` | `seat, cards[], by, via, cause` | 公開（情報區公開） |
| `fizzle` | `item \| skill, reason` | 公開 |
| `trigger` | `seat, skill, trig` | 公開（技能發動後必定翻開或本來就公開） |
| `offer` | `id, trig.id` | 公開（只有窗口存在，不含座位的選項） |
| `look` | `seat, zone, owner, cards[]` | 非本人：`cards: []`，只保留張數 |
| `deck-put` | `seat, top: n, bottom: n, cards[]` | 非本人：`cards: []` |
| `exile` | `card` | 不在 `knownBy` 的 viewer：`card: null` |
| `id-reveal` | `seat, identity` | 公開 |
| `id-guess` | `seat, of, faction, correct` | 公開（結果反正會翻開某人的身分） |
| `id-swap` | `seat, of` | 公開（交換這件事公開，新身分不公開） |
| `bond` | `seat, kind, of` | 公開 |
| `borrow` | `seat, from, skill` | 公開 |
| `replace` | `zone: 'xmit' \| 'area', seat, out, in, faceUp` | 依 `faceUp` 與 `known`，同現有 `swap` |
| `area-move` | `from, to, card, toZone: 'hand' \| 'area'` | 公開（情報區的牌本來就公開） |
| `declare` | `seat, what: 'color' \| 'option', value` | 公開 |
| `rescue` | `seat, by, burned[]` | 公開 |
| `lost` | `seat, identity, character` | 公開 |
| `win-claim` | `seat, reason, voidedBy` | 公開 |

### 2.8 出局、親手與責任歸屬

- **「親手」**＝直接造成出局的座位（`ORIGINAL_MAP` §6）。判定方式：
  - 第 3 張偽報來自傳遞收下：`by = entry.origin`（傳出者，被換單時是換單者，沿用 D-RULE-15）
  - 來自直接收下或放置：`by = act.by`（使用技能或牌的人）
  - 同時放置多張（c06.k2、c09.b1、c05.k2、fog）：同一次 `check`，`by` 是放置者
  - 自己造成（c09.b2 結算失敗而出局、自己傳給自己）：`by = null`；任務計算時「親手」不含自己
- **出局順序**：`ElimRecord.order` 由 `elims` 依序產生。同一次判定中同時出局的人共用同一個 order 🔶，並依座位順序寫入。「最先出局」＝ order 為 1，「第二位或之後」＝ order ≥ 2。
- **出局管線**（`elim-pipe`，取代 `runCheck` 的立即出局）：
  1. 找出 doomed（偽報 ≥ 3，存活，而且 `elimSuppressed` 不成立）
  2. `beforeElim`：依座位順序詢問救援（c14.k2，只對女性；不能救自己）與 c15.k2。救援焚毀偽報後，偽報少於 3 張就移出 doomed，並設 `rescued`。焚毀牌在這一刻**不能**使用（經典焚毀的時機限制），所以這一步不開回應窗口
  3. `elimPreReveal`：c21.k2 換身分
  4. 套用出局：`alive=false`、`out='eliminated'`、公開人物；除非 `hideIdentityOnElim`（c01.b2），否則公開身分。寫入 `ElimRecord`
  5. `eliminated` 觸發（含出局者自己的出局技能；手牌仍在，所以 c17.k2、c14.k3 可以拿）
  6. 清理：經典棄手牌與情報區，輕快棄手牌、保留情報區（D-RULE-07）
  7. 重新 `check`；行動者在自己回合出局就 `abort-turn`（D-RULE-14）
- **輸掉遊戲**（`lost`）：`alive=false`、`out='lost'`、公開身分與人物、棄手牌（情報區處理同出局）。不寫 `ElimRecord`、不觸發 `eliminated`，也不算進「最先出局」類任務。`buildOutcome` 一律判 loss，不跟隊伍一起獲勝 🔶。
- **宣告勝利**：見 §6.4。輕快勝利優先於出局（`winFirst`）；經典先判出局（R-WIN-04 🔶）。

### 2.9 公開／私有資訊與 view 紅線

對照 RULES §10，新增：

| 資訊 | 本人 | 其他玩家 | 觀戰 | hiddenFacts |
|---|---|---|---|---|
| 玩家性別 | ✓ | ✓ | ✓ | 不列（公開） |
| 仇敵／雇主是誰 | ✓ | ✓ | ✓ | 不列 |
| 雇主的身分（c20.b1 檢視） | ✓（`idKnownBy`） | ✗ | ✗ | 既有 `id:<seat>` 的 `visibleTo` 加入 |
| 額外任務（c21.b2）抽到的人物 | ✓ | ✗ | ✗ | `extra-mission:<seat>`，token＝人物 id |
| 移出遊戲的探口風、委託 | 使用者、目標（c23.k2 另加檢視者） | ✗ | ✗ | `exile:<i>` |
| 牌庫頂的檢視結果 | 檢視者 | ✗ | ✗ | 檢視期間列 `look:<seat>:<card>`；放回牌庫後不列（牌庫內容本來就不出現在 view） |
| `choose` 的選項 | 選擇者 | 只看到張數 | 只看到張數 | 由 `known` 與 `looks` 涵蓋 |
| `offer` 窗口的提交 | 本人 | ✗ | ✗ | 與 window 相同 |
| c01.b2 出局後不公開的身分 | ✓ | ✗ | ✗ | `id:<seat>` 在出局後仍列出 |
| 換身分後被移出的身分牌 | ✗ | ✗ | ✗ | `id-removed:<seat>` |

紅線（實作與審查必查）：

1. **legal 只吃 view**：任何技能的 `args` 不能讀 `FState`。需要的資訊如果 view 沒有，先加進 view，並在上表登記可見性。
2. **觸發是否詢問只看公開資訊**（§1.4）。`offerSeats` 不可以讀蓋著的人物 id。
3. **不在宣告時就公開會洩漏的選擇**（D-RULE-11）：交出哪張、換上哪張、選哪張手牌，一律在結算時用 `ask` 選。
4. **view 不帶 `flow` 中的 `fx.data` 隱藏值**：`fx.data` 如果含不公開的牌（例如已檢視的牌庫頂），view 的 `flow` 要遮蔽。最小做法：`view()` 對非全知 viewer 把 `flow` 中 `fx`／`trigRun` 的 `data`、`answer` 換成 `null`。sampleWorld 用同樣規則還原（§7.4）。
5. **決策種類不洩漏**：`pending.kind` 只能是 `pick`／`setup`／`main`／`transmit`／`receive`／`respond`（window 與 offer）／`choose`／`discard`。

## 3. 效果原語（對應 ORIGINAL_MAP §8 的 16 項）

原語放在 `rules/src/prim/`，由核心實作。它們只改 state、推事件、推流程，**不開 decision**；需要選擇時由呼叫端的 `resolve` 先用 `ask` 問完，再呼叫原語。所有原語都符合下列共通邊界規則：

- **加密**（只有輕快，`isEncrypted`）：情報區中有加密標記的牌不能被焚毀、移動（換位、收入手牌、交給別人）、替換，也不能當牌使用。呼叫端傳入加密牌時，原語回傳 `false` 並送出 `fizzle`
- **牌庫耗盡**：一律透過 `ensureDeck(s, n, ev)`：牌堆不足 n 張就把棄牌堆洗入（D-RULE-20），洗完仍不足就有多少給多少。**要先洗牌、再檢視**，避免先看了幾張，洗牌後又被看到
- **已出局玩家**：不能被指定為目標，也不能被放置情報；他們的觸發技能只在 `eliminated` 管線內生效
- **檢查**：會改變情報區的原語結束時都推 `{ s: 'check', by }`；同一個效果的多次放置只推一次（呼叫 `batch(s, () => …)`）
- **事件**：每個原語都推對應的 `FEvent`，`redact` 規則見 §2.7

| # | 原語 | 簽名（`prim/*.ts`） | 前置條件 | 副作用 | 邊界 | 測試要點 |
|---|---|---|---|---|---|---|
| 1 | 直接收下／放置 | `placeIntel(s, to, cards: PlaceSrc[], o: { by, via: 'direct' \| 'place', cause, faceUp: true }, ev): boolean` | `to` 存活；每張牌在來源區（`PlaceSrc = { card, from: 'hand' \| 'deckTop' \| 'deckBottom' \| 'discard' \| 'xmit' \| 'area' \| 'look', owner? }`） | 從來源移除 → 面朝上加入 `to.area`（`AreaEntry.via`）→ `emit received`（只有 `via='direct'`）與 `gained` → 推 `check` | 輕快的直接收下＝「收下」，會觸發收下類技能；經典的放置只觸發「獲得」類。從情報區移出時檢查加密 | 直接收下不開接收回應點；第 3 張偽報出局且親手歸屬放置者；牌庫空時從洗回的牌庫取 |
| 2 | 放偽報給他人 | `placeForgeries(s, to, n: { min, max }, src: 'hand' \| 'discard' \| 'look', o, ev)` → 實作為 `ask`（選牌）＋ 原語 1 | 來源中有符合「偽報」的牌（`classify`） | 同 1；多張時視為同時放置，只判定一次 | 經典雙色（某色＋偽）算偽報。來源張數不足時能放幾張就放幾張 | 同時放 2 張達第 3 張以上：只出局一次、親手是放置者；c06.k2 不能被回應 |
| 3 | 替換情報 | `replaceXmit(s, inCard, o: { by, faceUp, keepDir, restart: boolean, outTo: 'hand' \| 'discard' \| 'deckBottom' }, ev)`；`swapArea(s, a: { seat, card }, b: { seat, card }, ev)`；`swapXmitWithDeckTop(s, by, keepFace, ev)` | 有傳遞中的情報；替換明傳時由呼叫端檢查（輕快換單不能換明傳）；情報區換位時兩張都不能是加密牌 | `origin = by`（D-RULE-15）；`restart` 時 `Xmit.id++`，從傳出者重新傳遞；更新 `known` | 被換下的牌如果去手牌：沒有公開過的話，只有替換者與原本知道的人知道。`swapArea` 不算收下，不觸發 `received`、`gained`，但要推 `check` | 換單後堆疊上綁定舊 `xmitId` 的效果結算失敗；c18.b2 的隨機選取用 `rng` 而且結果確定 |
| 4 | 牌庫操作 | `lookTop(s, seat, n, ev): string[]`、`putTop(s, cards)`、`putBottom(s, cards)`、`takeBottom(s): string \| null`、`revealTop(s, n, ev)` | — | `lookTop` 寫入 `looks` 並推 `look` 事件；`revealTop` 公開 | 牌堆的最上面是陣列尾端，最底是索引 0。放回後從 `looks` 移除該座位的紀錄 | 檢視 5 張、放 2 張到底、3 張任意順序放回；牌庫只剩 3 張時先洗入棄牌堆 |
| 5 | 回合階段鉤子 | 核心在 `flow/turn.ts` emit `turnStart` → `drawPhase`（修飾器）→ `afterDraw` → main → xmit → main(after) → 棄牌 → `turnEnd` | — | `drawPhase` 有替代選項時，問回合玩家（公開人物）或開 offer（蓋著的人物） | 輕快的 `turnEnd` 在棄到手牌上限**之後**；他人的 `turnEnd` 觸發（c19.b2、c21.b1）以回合玩家為 `seat` | c10.b1 兩種模式；c25.b1 抽 3 放回 1；c24.b2 取代抽牌 |
| 6 | 候選者到達 | `arrive` 步驟：經典開全員窗口；輕快把抵達時機的指令併進候選者的 `receive` decision | 有候選者 | `emit arrived` | 傳出者自己是候選者（繞回）時不 emit，直接進 `back` | 輕快過手只有候選者能用；c11.b2 只能在別人的回合 |
| 7 | 傳回傳出者 | `back` 步驟：開全員 `back` 窗口 → 若情報仍在（未被換單重新傳遞），傳出者必須收下 | 暗傳／明傳繞回，或專遞被拒收而退回 | `emit backToSender` | 換單重新傳遞後如果再次繞回，因為已變成明傳，換單不能再用，所以不會無限循環 | 換單後改由傳出者重新以明傳傳遞；責任歸屬是換單者 |
| 8 | 身分操作 | `bondSetup(s, seat, kind)`（開局 ask）、`viewIdentity(s, viewer, of, ev)`、`guessIdentity(s, by, of, faction, ev): boolean`、`revealIdentity(s, seat, ev)`、`swapIdentityOnElim(s, taker, dead, ev)`、`drawExtraMission(s, seat, ev)` | 目標存活（換身分例外：對象是剛出局者） | 寫入 `idKnownBy`、`idRevealed`、`bond`、`extraMission`、`origIdentity` | `revealIdentity` 檢查 c13.b1 的 `idRevealUsed`；額外任務從**沒有發給任何人的人物**中抽，抽到排除名單就重抽，抽完都不合格就沒有額外任務 | 檢視身分只對檢視者可見（hiddenFacts）；猜錯時公開自己的身分 |
| 9 | 技能暫借 | `borrowSkill(s, seat, from, skill, ev)`、`returnBorrowed(s, ev)`（回合結束） | 對方的技能不是狀態技能（輕快 `fixed`）；對方存活 | `borrowed`、`lent`；`skillsOf` 把借來的技能加給借用者，從出借者移除 | 借用期間出借者出局：回合結束仍然清除。借來的技能沿用**借用者**的狀態判斷與次數。牽涉仇敵／雇主的技能（c14.b1、c20.b1）借來時不生效 🔶 | 出借者在借用期間失去該技能；回合結束歸還 |
| 10 | 效果修飾 | `ModHooks`（§1.6）＋ `Alias = { cardFilter, as: CardEffectId, unvoidable?, anyTurn? }` | — | legal 依 `aliases` 多列出 `{ t: 'play', card, as }`；`putOnStack` 依 `as` 決定效果 | 替代使用的牌仍是那張實體牌（進棄牌堆）；`as` 的效果受同類牌的修飾（例如 c16.k2 的「使用急件時」也會觸發）🔶 | 偽報當急件；專遞當急件且不可作廢；技能版作廢只能針對牌 |
| 11 | 額外傳出、方式任選 | `grantExtraXmit(s, seat, o: { anyMode: true })` → `xmitLeft++`、`turnFlags.push('anyMode')` | 自己回合 | 傳遞階段結束後如果 `xmitLeft > 0`，再推一次 `xmit` 步驟 | 經典無牌可傳被淘汰只看第一次；第二次無牌就跳過 | 第二次傳遞可選專遞並指定目標 |
| 12 | 輸掉遊戲 | `loseGame(s, seat, reason, ev)` | 存活 | §2.8 | 不觸發 `eliminated`；之後如果只剩一人存活，照常判最後存活者獲勝 | c19 情報區達 6 張時立刻輸掉；與勝利同時成立時，先判勝利 🔶 |
| 13 | 多目標與按需選擇 | `ctx.ask(seat, q, phase, data)`；多目標用 `Act.targets` | — | §2.6 | 多目標的牌被挑撥時，只改第一個目標 🔶 | 抄檢指定兩人；c02.b1 的兩種模式；c09.b1 每人最多 2 張 |
| 14 | 牌的分類 | `traits(token, ruleset): { modes, classes, color: 'tide' \| 'amber' \| 'forgery' \| 'dual', isTrue, isForgery, isDual, encrypted, redirect, effect }`；`sameColor(a, b)`、`hasColor(token, c)` | — | 純函式 | 經典雙色（青＋偽）同時算青報與偽報；輕快雙色（青＋琥）同時算兩種真情報。「不同顏色」＝兩張牌沒有共同的類別 | 每種類別與雙色的 `hasColor` 真值表 |
| 15 | 身分動作表 | `idTableAction(s, card, seat): 'draw2' \| 'discard1'`（讀 `CardDef.identityTable`）、`runIdAction(s, seat, action, by, ev)` | 牌有 `identityTable` | 執行抽 2 或棄 1（棄哪張由本人 `ask`）；`emit probeAction` | 手牌為 0 時棄 1 不做任何事；c01.k2 改成本人從兩種動作任選 | 探口風結算後移出遊戲；`exile` 的可見性 |
| 16 | 經典專有 | 三技能、潛伏人物蓋著、壓制、窺鏡猜色、救援優先，分散在 `skillState`、`addFlag`（壓制）、`cards/peek.ts`、`elim-pipe` stage 2 | — | — | 救援在出局管線第 2 步，早於所有出局觸發與焚毀 | 急件與封鎖同時指定一人時必須收下；救援救活後偽報少於 3 張 |

## 4. 牌效果對照

### 4.1 實作形式

每種牌一個檔案 `rules/src/cards/<id>.ts`，匯出 `CardImpl`。兩套規則組共用同一個檔案：數值或時機的差異寫成內容資料（`ACTION_TIMING`）或參數，只有行為不同時才在檔案內依 `s.ruleset` 分支。

```ts
interface CardImpl {
  effect: CardEffectId;
  /** 宣告時的合法參數；at＝main、window(point)、decide（輕快抵達） */
  args(v: FView, seat: SeatId, at: At): Array<Partial<FCmd>>;
  /** 放上堆疊時是否綁定目前的傳遞 */
  bindsXmit: boolean;
  valid(s: FState, act: StackItem): boolean;
  resolve(ctx: FxCtx): void;
  /** 這張牌被「收下」當情報時的效果（布告） */
  onReceivedAsIntel?(ctx: FxCtx): void;
}
```

### 4.2 19 種效果

「分支」欄：**P**＝只差資料或參數；**B**＝行為不同，要在檔案內依規則組分支；—＝只有一套規則組。

| 效果 | 規則組 | 時機（資料） | 用到的原語 | 新 decision／指令 | 分支 | 備註 |
|---|---|---|---|---|---|---|
| `void` 作廢 | 兩者 | 回應點全部 | `refItem`（最上層） | — | P | D-RULE-23 不變；經典不能作廢技能（技能項目不列為合法目標）；`unvoidable` 的項目不列 |
| `peek` 窺鏡 | 兩者 | 輕快：`xmit` 🔶；經典：候選者是自己時的 `arrive` | 4（`looks`） | 經典：`ask color` → 檢視 → 猜中時 `ask option(reveal, keep)` | B | 經典猜中而且選擇公開：`faceUp=true`、抽 1；沒猜中或不公開：其他人什麼都不知道。之後照常決定收下或拒收 |
| `intercept` 攔截 | 兩者 | 輕快：他人回合的 `recv`；經典：他人回合的 `xmit`／`arrive`（階段①） | 輕快：`Xmit.diverted`；經典：`Xmit.resumeAt` | 攔截者的 `receive` decision | B | 輕快：取消原宣告，情報改到攔截者面前，他選收下（`receiving` → commit），或「繼續往下傳」＝從**他的位置**依原方向繼續 🔶。經典：攔截者決定收下或不收；不收就回到 `resumeAt` |
| `consign` 過手 | 兩者 | 情報傳到自己（輕快：併入 `receive` decision；經典：`arrive` 且候選者是自己） | `forcedBy` | `targets: [seat]` | P | 對方不能拒收（記 `forcedBy`）；經典的被急件指定者不能用過手（壓制） |
| `cancelRecv` 退件 | 輕快 | `recv` | 既有 `return` 邏輯 | — | — | D-RULE-08 照舊；收下者是傳出者時不能用 |
| `lock` 急件 | 兩者 | 輕快：自己回合 `xmit`；經典：自己回合的 main 與 `xmit` | `addFlag must` | `targets` | P | 經典 main 時使用：記在 `s.turnLocks`，傳出時套用到 `must` |
| `skip` 封鎖 | 經典 | `xmit`（可在他人回合） | `addFlag skip` | `targets` | — | 被急件指定者不受影響（D-RULE-13 的 precedence） |
| `swap` 換單 | 兩者 | 輕快：`back`；經典：`xmit` | 3（`replaceXmit`） | 輕快：`ask cards(hand)` 選換上的牌（D-RULE-11） | B | 輕快：手牌換上、不能換明傳、改成明傳、`restart` 由傳出者重新傳遞、換下的牌棄置 🔶。經典：**這張換單本身**成為情報、明傳、方向不變、換下的牌棄置 |
| `burn` 焚毀 | 兩者 | 輕快：main 與所有回應點；經典：任何時候（出局管線中除外） | `burnArea` | `targets, ref` | P | 只能焚毀偽報（經典雙色算偽報）；加密不行；`emit burned` |
| `divert` 挑撥 | 輕快 | `card`，最上層是探口風、急件、過手、抄檢、布告且不是自己用的 | 改 `top.targets[0]` | `targets` | — | 不能指定原使用者，可以指定自己；`emit targeted`（c11.b1） |
| `resupply` 補給 | 兩者 | 輕快：自己回合 main；經典：main | `drawCards` | — | P | 張數＝1＋自己情報區的偽報數，在**結算時**計算 |
| `dossier` 密卷 | 輕快 | main | `drawCards` | — | — | 場上真情報 > 7 抽 3、> 4 抽 2，否則 `fizzle(cond)` |
| `rummage` 抄檢 | 輕快 | main（c16.b1：他人回合也可） | 4（`looks hand`）、`ask cards` | `targets`（c07.b1 最多 2） | — | 檢視對方手牌、選 1 張棄置；當情報時傳遞方式任選（`transmitModes`） |
| `probe` 探口風 | 兩者 | main | 15、`exile` | 目標：`ask option`（c01.k2 時） | P | 牌面朝下交給目標，只有使用者與目標知道是哪張（c23.k2 也可以先看）；結算後移出遊戲；`emit probeAction`、`cardResolved` |
| `commission` 委託 | 輕快 | 他人的 `preXmit` | `xmitConstraint` | `opt: color`（宣告時公開） | — | 回合玩家的 transmit 合法指令只剩該顏色的牌；沒有就由使用者檢視其手牌（`look`），之後自由傳出；牌移出遊戲 |
| `notice` 布告 | 輕快 | main | `takeRandom`＋`giveRandom` | `targets` | — | 雙方各隨機交出一張；`onReceivedAsIntel`：收下者依身分執行動作表（15） |
| `wager` 擲簽 | 經典 | main | 1（`deckTop`，`via='place'`） | `targets` | — | 先 `ensureDeck(1)`；放置後判定 |
| `rebalance` 重整 | 經典 | main | 棄光、`drawCards` | — | — | 張數＝棄掉的張數；`emit discarded` |
| `fog` 迷霧 | 經典 | main | 4（`revealTop`）、1 | 從使用者起依座位 `ask cards(look)` | — | 翻開等同存活人數的牌，從使用者開始每人選 1 張放到自己面前；整張牌可被作廢；只判定一次（同時放置）🔶 |

### 4.3 經典的壓制關係

- `addFlag` 沿用 `precedence`：`must` 壓過 `skip`，不論結算順序（D-RULE-13，等同 R-RESP-03「急件大於封鎖」）
- 被急件指定者（`must` 或 `forcedBy`）：過手的 `args` 不列出（不能被轉走），封鎖對他無效
- 窺鏡、攔截、換單、過手對 `immune` 中列出的效果不列出合法指令（c08.k3）

### 4.4 出局前的救援優先權

救援（c14.k2）是**出局管線第 2 步**的 offer，早於：被救者自己的出局技能、他人的出局觸發、任何焚毀。這一步不開一般回應窗口，所以「第 3 張偽報出局的瞬間不能焚毀」自然成立。管線寫成通用的「救援來源」清單（目前只有 c14.k2）；同一人有多個來源可救時，依座位順序由第一位發動者生效，其餘收到 `fizzle(cond)`。

## 5. 技能實作分批

### 5.1 前提

- 技能數：輕快 25 × 2 = 50；經典 74（c01、c16 各 4 個；c03、c09、c15 各 2 個；其餘 3 個）；另有 c19 的固定規則（情報區達 6 張時輸掉遊戲），合計 125 項
- 輕快狀態人物的 id 假設：`b1`＝表中第一列（隱），`b2`＝第二列（顯）；以 Phase 1 的內容資料為準
- 同一個 `effect` 名稱由同一個批次實作（例如 c01.k1 與 c02.k1 共用一個效果）。下表依技能 id 列出，實作單位是 `effect`
- 每批都只依賴核心（§9 的 Phase 2a）與牌效果（Phase 2b）。批次之間只透過 `TriggerId`、`ModHooks` 與原語互動，**不互相 import**

### 5.2 批次表

| 批次（檔案） | 主題與主要原語 | 輕快 | 經典 | 數量 | 複雜度／風險 |
|---|---|---|---|---|---|
| **A** `skills/a-phase.ts` | 回合階段鉤子（5）、抽牌修飾、回合結束強制效果、牌庫底（4）、手牌交換 | c02.b1、c05.b2、c06.b1、c09.b2、c10.b1、c15.b1、c19.b2、c21.b1、c24.b2、c25.b1、c25.b2 | c11.k1、c25.k1 | 13 | 中。風險：`drawPhase` 多個修飾同時存在時的合併（c15.b1 疊加在 c25.b1 上）；c09.b2是「自己造成的出局」，`by=null` |
| **B** `skills/b-receive.ts` | 收下／獲得的觸發、直接收下與放偽報（1、2）、仇敵與雇主（8）、取代收下 | c05.b1、c06.b2、c10.b2、c12.b1、c12.b2、c14.b1、c16.b2、c20.b1 | c05.k2、c07.k2、c12.k1、c12.k2、c13.k2、c13.k3、c14.k1、c15.k1、c18.k1、c18.k2、c20.k1、c23.k3 | 20 | 中高。風險：觸發連鎖（放偽報 → 對方「獲得偽報」→ 再放）；c10.b2 的 `receiving` 取代要防止兩個取代互相遞迴（同一次收下只能被取代一次） |
| **C** `skills/c-xmit.ts` | 傳遞干擾：替換（3）、改由自己收下、抵達與傳回時機（6、7）、額外傳出（11）、傳出方式修飾 | c02.b2、c04.b1、c04.b2、c08.b2、c11.b2、c13.b2、c14.b2、c18.b2、c22.b1 | c04.k1、c04.k2、c04.k3、c08.k1、c08.k3、c09.k2、c11.k3、c22.k2、c22.k3、c23.k1、c24.k1 | 20 | 高。風險：與 `Xmit` 狀態機耦合最深；c18.b2 的隨機洗混要確定性；c04.k1／c24.k1「視為使用某牌」要重用 `cards/intercept.ts`、`cards/skip.ts` 的 resolve，**只能呼叫、不能修改**那些檔案 |
| **D** `skills/d-fate.ts` | 出局與勝負：出局觸發、救援、抗出局、換身分、性別、宣告勝利掛鉤、輸掉遊戲（12） | c07.b2、c21.b2 | c01.k3、c06.k2、c10.k2、c10.k3、c11.k2、c14.k2、c14.k3、c15.k2、c16.k3、c17.k2、c19.k1、c21.k2、c24.k3、（c19 固定規則） | 16 | 高。風險：出局管線的階段順序；c21.k2 換身分對 R-WIN-02 的影響；c24.k3 回合結束焚毀時又觸發 `burned` |
| **E** `skills/e-modifier.ts` | 修飾器（10）：替代用法、時機延伸、不可指定、不可回應、不可作廢、改寫牌效果、技能暫借（9）、技能版作廢 | c01.b1、c01.b2、c07.b1、c16.b1、c17.b2、c19.b1、c22.b2 | c01.k2、c05.k3、c06.k3、c07.k1、c07.k3、c13.k1、c16.k1、c16.k2、c16.k4、c20.k2、c20.k3、c21.k3 | 19 | 高。風險：修飾器會讓 legal 指令數量暴增（c20.k3「任一手牌當急件」× 目標數）；c19.b1 技能暫借影響 `skillsOf`，核心已提供欄位，本批只實作取得與歸還 |
| **F** `skills/f-reaction.ts` | 對牌的使用、被指定、焚毀、棄牌、手牌為空的反應（觸發） | c08.b1、c11.b1、c17.b1、c18.b1、c23.b1、c24.b1 | c01.k1、c02.k1、c05.k1、c08.k2、c12.k3、c17.k1、c17.k3、c21.k1、c22.k1、c23.k2、c24.k2 | 17 | 中。風險：`discarded` 觸發頻繁（c23.b1 每次棄牌都要詢問）→ offer 窗口數量；`handEmpty` 在一次效果中可能多次成立，以 `trigSeq` 去重 |
| **G** `skills/g-actions.ts` | 主動技能：焚毀、放偽報、身分操作（8）、情報區與手牌互換、牌庫頂展示 | c03.b1、c03.b2、c09.b1、c13.b1、c15.b2、c20.b2、c23.b2 | c01.k4、c02.k2、c02.k3、c03.k1、c03.k2、c06.k1、c09.k1、c10.k1、c18.k3、c19.k2、c19.k3、c25.k2、c25.k3 | 20 | 中。風險：c20.b2「同一時間點不可重複」（`pointUses`）；c23.b2 猜身分的公開範圍 |

合計：輕快 11＋8＋9＋2＋7＋6＋7＝50；經典 2＋12＋11＋13＋12＋11＋13＝74（D 另含 c19 固定規則）。

並行建議：A、B、F、G 風險中等，可以先開；C、D、E 風險高，各配一位審查者。兩個人做同一批時，以 `effect` 為單位再切。

### 5.3 程式碼模組佈局

```
packages/rules/src/
  types.ts                 [核心] 本檔 §2 的型別
  engine.ts                [核心] setup／handle／run／exec 分派（不含任何技能或牌名）
  flow/turn.ts             [核心] 回合階段與 emit 點
  flow/xmit.ts             [核心] 傳遞狀態機（xmit／move／arrive／back／decide／receive／commit）
  flow/stack.ts            [核心] putOnStack／closeWindow／resolve／offer／trigRun／fx／reopen
  check.ts                 [核心] check／elim-pipe／win-pipe／buildOutcome
  events.ts                [核心] TriggerId、emit、collectTriggers、offerSeats、HIDDEN_CAPABLE
  choice.ts                [核心] Question、ask、choose 的 legal／timeout／redact
  registry.ts              [核心] 型別 CardImpl／SkillImpl／MissionImpl；合併與查詢；註冊檢查
  prim/*.ts                [核心] §3 的原語，一項一檔
  legal.ts                 [核心] 只做分派：main／window／offer／decide／choose／transmit
  view.ts、sample.ts       [核心]
  cards/index.ts           [核心預建] 依序匯入 19 個檔案並合併成 CARD_IMPLS
  cards/<effect>.ts        [牌效果實作者] 19 檔；核心先放 todo 存根
  cards/<effect>.test.ts   [牌效果實作者]
  skills/index.ts          [核心預建] 合併 A–G 七個 map
  skills/<batch>.ts        [各批次] 核心先放好這批所有 effect 的 todo 存根
  skills/<batch>.test.ts   [各批次]
  missions/index.ts        [任務實作者] 判定器（§6）
  missions/*.test.ts
  fixtures/kit.ts          [核心] 擴充（§7.1）
```

註冊方式（不用 import 副作用，方便 tree-shaking 與測試）：

```ts
// skills/a-phase.ts
export const SKILLS_A: SkillImplMap = {
  drawModeSwitch: { effect: 'drawModeSwitch', mods: { drawPhase: … }, todo: false },
  // …
};

// skills/index.ts（核心建立後不再修改）
export const SKILL_IMPLS = mergeImpls([SKILLS_A, SKILLS_B, SKILLS_C, SKILLS_D, SKILLS_E, SKILLS_F, SKILLS_G]);
// mergeImpls：key 重複就丟錯；todo 存根在 legal 中不列出、觸發不生效，所以 fuzz 在各批完成前也能通過
```

- **核心先改的共用檔**：`types.ts`、`engine.ts`、`flow/*`、`check.ts`、`events.ts`、`choice.ts`、`registry.ts`、`prim/*`、`legal.ts`、`view.ts`、`sample.ts`、`schema.ts`、`module.ts`、`fixtures/kit.ts`、兩個 `index.ts` 與全部存根。Phase 2a 合併之後，這些檔案凍結。
- **之後各批次的權限**：只能改自己的 `skills/<batch>.ts` 與測試檔。需要新的 `TriggerId`、`ModHooks` 欄位、原語或 view 欄位時，提出「核心變更請求」，由核心維護者用一個小 PR 加進去（§9.3），不在批次 PR 裡改共用檔。
- **effect → 批次的對照**：核心依 Phase 1 的 `SkillDef.effect` 產生 `skills/OWNERS.md`（每個 effect 屬於哪個批次），由測試 `registry.test.ts` 檢查每個 effect 都恰好出現在一個 map 裡。

## 6. 機密任務判定

### 6.1 資料驅動的判定器

`MissionSpec` 是內容層的判別聯集（Phase 1）。引擎在 `missions/index.ts` 為每個 `k` 提供一個判定函式，**不依人物 id 寫判定**。下表是引擎需要的種類；Phase 1 的實際形狀如果不同，就在 `missions/` 加一層轉接，或照 §10 調整。

| `k` | 參數 | 判定時機 | 輕快 | 經典 |
|---|---|---|---|---|
| `area` | `cls: 'tide' \| 'amber' \| 'true' \| 'any'`, `min`, `noElims?` | 每次 `check` | c02、c04、c07（`true≥3`＋`noElims`）、c08、c16（`true≥5`）、c17（`any≥6`）、c22、c23 | c02、c04、c08、c12、c16（雙色算真）、c17（雙色算 1 張）、c22、c23 |
| `hand` | `colors?: { tide?, amber? }`, `effect?: { id, min }`, `size?` | 每次 `check`（手牌變動的原語也推 `check`） | c05、c13（各色 3 張）、c18（≥10） | c05、c13、c07（4 張作廢）、c18 |
| `ownElim` | `hand?: { size?, colors? }`, `order?: { eq?: 1, min?: 2 }`, `areaLess?` | 出局管線第 4 步，本人寫入 `ElimRecord` 之後、清理之前 | c01（手牌 ≥5）、c10（order≥2）、c19（order=1 且情報區 < 2 🔶） | c01（手牌中琥色 ≥3）、c10 |
| `elimByMe` | `victim: 'any' \| 'noTrue' \| 'nonDrifter' \| { trueMin }`, `orderMin?`, `skill?` | 每次 `check`（讀 `elims`） | c03（noTrue）、c06（`skill: 'c06.b2'`）、c12（nonDrifter）、c20（orderMin 2） | c03、c09（trueMin 3）、c20 |
| `elims` | `factions?: Faction[]`, `withTrue?: number` | 每次 `check` | c09（2 名有真情報者）、c11、c15（青琥各一） | c06、c11、c15 |
| `anyOf` | `specs: MissionSpec[]` | 依子項 | — | c19（自己最先出局，或某一組織全滅） |
| `factionWiped` | — | 每次 `check` | — | c19 的子項 |
| `onClaim` | `gender`, `maxForgery?`, `coWin`, `aloneIfNone: true` | 輸贏管線（§6.4） | c14（女性）、c25（男性、偽報 ≤1） | c14、c25（`coWin: true`） |
| `steal` | `noElims: true` | 輸贏管線 | c24 | c24 |
| `extraMission` | — | 每次 `check`，改用抽到的人物任務判定 | c21 | — |
| `none` | — | 不判定（只能靠最後存活） | — | c21 |

判定共通規則：

- 只對身分為游離者的玩家適用。例外：c21.b2 的額外任務是技能給的「額外勝利條件」，預設**不分身分都適用** 🔶
- 存活時才能達成；`ownElim` 例外，它就在本人出局的那一刻判定。出局者達成 `ownElim` 時，以「出局者宣告勝利」處理，接著依 §6.4 照常結算
- 「親手」「出局順序」「被救活」全部讀 `elims`（§2.8），所以不需要事件追蹤旗標。被救援救活的人不會有 `ElimRecord`，c19 的「被救活則不成立」自然成立
- **只看公開資訊**的種類：`area`、`elimByMe`、`elims`、`factionWiped`、`onClaim`、`steal`（電腦可以推理別人的進度）。**看私有資訊**的種類：`hand`、`ownElim.hand`、`extraMission`
- `hand` 類的判定時機：每次 `check` 都判定，一旦成立就立刻宣告勝利。這會取代 D-CONT-06 的「hand7 在本人回合開始時判定」。因為成立後遊戲立刻結束，判定時機本身不洩漏資訊
- 「沒有該性別則自己獨活」（`aloneIfNone`）：判定當下，所有座位（含已出局）都沒有人被視為該性別（§6.3），任務就改成「只剩你一人存活」。效果與 R-WIN-07／D-RULE-06 相同，但仍以任務達成記錄（`reason: 'drifter'`），賽後顯示才正確

### 6.2 不需要的追蹤

舊引擎的 `missionMet`（hand7）與 `elimBy` 計數都移除。如果之後的任務需要「曾經發生過」的歷史（例如「曾持有」），就在 `FState` 加一個只能追加的 `history` 陣列，由核心統一寫入，不讓各任務自己加旗標。

### 6.3 性別判定

```ts
function genders(s: FState, seat: SeatId): Gender[] {
  const p = s.players[seat]!;
  const out = new Set<Gender>();
  if (p.gender) out.add(p.gender);                                   // 玩家性別（公開，選填）
  const ov = mods.genderOverride(s, seat);                           // c19.k1：男且女
  if (ov) ov.forEach((g) => out.add(g));
  else if (p.character && p.faceUp) charGenders(p.character).forEach((g) => out.add(g));  // 蓋著＝沒有人物性別
  return [...out];
}
```

- 只用公開資訊（`gender`、`faceUp`、翻開的人物），所以 legal 可以從 view 計算
- 「蓋著」以 `faceUp === false` 為準，不看 `charPublic`。曾經翻開又蓋起的人物也視為沒有人物性別 🔶
- 輕快的蓋著人物同樣沒有人物性別（輕快只有任務用到性別）
- `ORIGINAL_MAP` §7 的性別列（「只用人物性別」）與本契約衝突，要改成「人物性別或玩家性別任一成立」

### 6.4 輸贏管線（`win-pipe`）

```
stage 0  收集基本宣告 Claim[]：組織（宣告者＝集滿 3 張的成員，全隊同勝）、游離者任務、
         輕快 6 張真情報、額外任務、最後存活者
stage 1  沒有任何宣告 → 結束管線
stage 2  任務掛鉤（依座位順序）：
         steal（c24）：elims 為空 → 只剩 c24 一人勝利，其他宣告記為 voidedBy=c24，跳到 stage 5
         onClaim（c14／c25）：有宣告者符合性別（與偽報條件）→ 加入該游離者的宣告；coWin 標記為共同獲勝
stage 3  優先順序：有任何游離者宣告（不含 coWin）→ 非游離者的宣告失效（R-WIN-06、D-RULE-16）
         coWin 的宣告不會使別人失效，而是附在被觸發的那個宣告上
stage 4  共同獲勝：存活中的 c16.k3 是勝利者，而且有女性 → ask 選一位女性加入勝利者（必須選）
stage 5  排除 out='lost' 的座位 → endGame
```

- 勝利與出局的先後：輕快 `winFirst`（勝利優先）；經典先跑出局管線，再跑輸贏管線（R-WIN-04 🔶）
- 每個 `Claim` 都送出 `win-claim` 事件，被否決的也記進 `FState.claims`，賽後可以看到「誰的宣告被 c24 否決」

## 7. 測試策略

### 7.1 fixture kit 擴充（核心負責）

```ts
start({
  ruleset, n,
  chars?: Array<string | null>,     // null＝這個座位沒有人物（測試接縫，見下）
  faceUp?: boolean[],
  genders?: Array<Gender | null>,
  factions?, hands?, deckTop?, deckBottom?: string[], discard?: string[],
  areas?: Array<Array<{ card; mode?; sender?; origin?; via? }>>,
  bonds?: Array<{ kind; seat } | null>,
  extraMission?: Array<string | null>,
  first?, options?,
}): FState
```

- **無人物座位**：新內容的 25 位人物都有會干擾的技能，舊的 `QUIET_CHARS` 作法不再可行。kit 在選完人物後把未指定的座位設成 `character=null`、`options=[]`。引擎保證 `character === null` 時 `skillsOf` 回傳空陣列、view 正常。這個狀態只會出現在測試中，fuzz 不會產生
- 新增 helper：`skill(s, seat, id, args)`、`choose(s, seat, pick)`、`offerAll(s, decisions)`（offer 窗口中指定誰發動、其他人略過）、`stepUntil(s, pred)`、`assertNoLeak(s)`（對每個座位與觀戰者跑一次 SDK 的 hiddenFacts 掃描）
- `picker` 加上依 `traits` 篩選的條件（`isForgery`、`hasColor`、`encrypted`、`effect`）

### 7.2 每個技能、每張牌至少一個規則測試

測試名稱只用 id 與中性描述，不寫原版名稱（ADR-0006）。範本：

```ts
describe('c06.b2 收下真情報時放偽報（輕快，蓋著可用）', () => {
  it('他人收下真情報 → 開 offer；發動後翻開，選偽報與目標，直接收下並判定出局', () => {
    let s = start({ ruleset: 'brisk', n: 4, chars: [null, 'c06', null, null], faceUp: [false, false, false, false],
                    hands: [[tideCard], [forgery1], [], []], areas: [[], [], [f2, f3], []] });
    s = transmitTo(s, 0, tideCard, 2);                 // 2 號收下青報
    expect(s.decision?.k).toBe('offer');
    expect(s.decision.seats).toContain(1);             // 蓋著的座位依公開條件被列入
    s = offerAll(s, [[1, { t: 'skill', skill: 'c06.b2' }]]);
    s = choose(s, 1, [forgery1]); s = choose(s, 1, [2]);
    expect(s.players[2]!.alive).toBe(false);
    expect(s.elims[0]).toMatchObject({ seat: 2, by: 1, cause: { kind: 'skill', id: 'c06.b2' } });
  });
  it('翻開時不可用；自己回合不可用', …);
  it('其他座位的 view 在 offer 期間與沒有 c06 時無法區分', …);   // 隱藏資訊
});
```

每個技能的最低要求：①正常發動 ②狀態不符（蓋／開、自己／他人回合、次數）時不列入 legal ③結算失敗（目標出局或傳遞已換）④如果牽涉隱藏資訊，加一個不可區分性或 `assertNoLeak` 測試。牌效果另外要有兩套規則組的差異測試。

### 7.3 隱藏資訊

- `hiddenFacts` 新增 §2.9 的項目，SDK-INV-06 自動覆蓋
- **offer 不可區分性測試**（核心）：同一局面中，把蓋著座位的人物換成「沒有該觸發」的人物，其他 viewer 的 `view`、`pending` 與事件 `redact` 結果必須完全相同
- `choose` 選項的 redact 測試：非選擇者只看到 `count`
- fuzz 的 `sampleWorld` 不可區分性測試保留（§7.4）

### 7.4 fuzz、重播一致性、sampleWorld

- 既有 `fuzzSuite` 保留，局數不變；加 `charSuite`：每位人物各跑 20 局「指定此人物＋其他隨機」的短局（kit 開局＋全座位隨機合法指令＋SDK 全檢查），確保每個技能都進得了 fuzz
- **觸發覆蓋率**：在模擬中統計 `trigger` 事件，Phase 3／4 驗收時每個技能至少觸發過一次（找不到的列為待查）
- 重播一致性：同 seed＋同指令序列 → 相同 state 雜湊與事件（SDK 既有檢查）。`rng` 只能從 `s.rng` 取用；隨機選取（c18.b2、`takeRandom`、額外任務）都要經過它
- `sampleWorld` 需要支援：`exile`、`looks`、他人 `choose` 的選項（依 `count` 從未知牌填入）、`extraMission`（從未發出的人物中抽）、`flow` 中被遮蔽的 `fx.data`（以相同遮蔽規則重建；高級電腦接受此近似）

### 7.5 對電腦策略（bots）的影響（只列需求）

1. legal 指令數量：一般局面 ≤ 300。修飾器的替代用法（c20.k3）與多目標（c07.b1）要用 `choose` 拆開，不在 legal 一次列出所有組合
2. 每個實作提供 `meta`：`{ tags: Array<'harm' | 'help' | 'info' | 'draw' | 'xmit' | 'defense'>; targetsHarm?: boolean }`，bots 用來評估，不必認得每個 effect 名稱
3. 新 decision：`setup`、`offer`、`choose` 都要有逾時預設；bots 至少要能處理這三種（初級可以直接用逾時預設）
4. `choose.label` 是穩定的 key，bots 可以依 label 寫策略
5. `missions/` 匯出 `progress(v, seat): number`（0–1，只用 view），取代 bots 自己寫的 `mission.ts`
6. `sampleWorld` 的近似限制（牌庫頂的私下知識不保留）要寫在 bots 文件

## 8. 風險與待決

### 8.1 規則歧義與預設裁定（照預設實作，記進 DECISIONS 新的 D-RULE 條目）

| # | 歧義 | 預設裁定 | 改起來的成本 |
|---|---|---|---|
| A1 | 輕快狀態技能的方向（§1.1） | 以效果文字為準：寫「翻開」的＝蓋著可用（`covert`）；寫「蓋起」的＝翻開時可用（`overt`） | 只改資料 |
| A2 | 輕快窺鏡的時機 | 傳出宣告後（`xmit` 回應點） | 只改 `ACTION_TIMING` |
| A3 | 輕快換單「傳回傳出者時」的時點 | 暗傳／明傳繞回傳出者、或專遞被拒收退回時，在傳出者被迫收下**之前**開全員 `back` 窗口；任何存活玩家（含傳出者）都可以用；換下的牌棄置 | `back` 步驟一處 |
| A4 | 同時觸發的順序 | 回合玩家的下一位起依座位號遞增，回合玩家最後；同一人依技能順序；巢狀觸發深度優先 | `collectTriggers` 一處 |
| A5 | 同時出局的出局順序 | 共用同一個 order；「第二位或之後」以 order ≥ 2 判斷 | `ElimRecord` 寫入一處 |
| A6 | 輕快攔截後「繼續往下傳」 | 從攔截者的位置依原方向繼續；專遞則退回傳出者 | `cards/intercept.ts` |
| A7 | 輕快 c09.b1、c13.b1 沒寫時機 | c09.b1：自己回合 main；c13.b1：自己回合 main 與所有回應點 | 只改資料 |
| A8 | c20.b2「指定對方」 | 指回合玩家 | `skills/g-actions.ts` |
| A9 | 經典迷霧的出局判定 | 全部放完後判定一次（視為同時放置） | `cards/fog.ts` |
| A10 | 技能暫借借到牽涉仇敵／雇主的技能 | 不生效（借用者沒有 bond） | `skills/e-modifier.ts` |
| A11 | 修飾器的替代用法是否觸發「使用某牌時」類技能 | 會（例如偽報當急件時，c16.k2 照樣觸發） | `putOnStack` 一處 |
| A12 | 多目標牌被挑撥 | 只改第一個目標 | `cards/divert.ts` |
| A13 | 蓋著的人物是否有人物性別 | 以 `faceUp` 為準，曾經翻開又蓋起也算沒有 | `genders()` 一處 |
| A14 | c01.b1 的後半句（委託當情報時效果變成作廢） | 文字不清楚，先實作成「c01 的委託牌可以當作廢打出」，標 🔶，等來源核對 | `skills/e-modifier.ts` |
| A15 | 存活條件 | 游離者任務必須在存活時達成；`ownElim` 類在出局的那一刻判定 | `missions/` |

### 8.2 實作風險

| 風險 | 影響 | 緩解 |
|---|---|---|
| offer 窗口增加對局時長 | 有蓋著的玩家時，回合結束、他人收下真情報之後都會多一個窗口 | 能併進既有回應點的一律併進去（§1.4）；Phase 7 的模擬量測每局窗口數，超過基準 30% 就把「回合結束」的 offer 併進棄牌 decision 之後的同一窗口 |
| 核心凍結後仍要改共用檔 | 批次互相阻塞 | 核心先實作每批一個範例技能（§9.1），把需要的掛鉤先驗證過；變更請求走 §9.3 |
| legal 指令爆量 | bots 變慢、fuzz 變慢 | `choose` 拆步驟；`registry.test` 加一個上限檢查：任一 fixture 局面 legal ≤ 300 |
| 觸發連鎖不終止 | `run: runaway flow` | 每個 `TrigCtx.seq` 只詢問一次；`receiving` 取代每次收下只能一次；技能次數上限 |
| 隱藏資訊從 `flow` 洩漏 | view 帶出 `fx.data` | §2.9 紅線 4，加一個專門測試 |
| 內容層契約與本設計不一致 | 核心開工後要改 | §10 列出需求；核心開工前與 Phase 1 worker 對一次型別 |

### 8.3 需要使用者決定的事項（3 項，都附建議）

1. **輕快狀態技能的方向**（A1）：`ORIGINAL_MAP` §5.1 的說明句與效果文字互相矛盾。**建議**以效果文字為準，並修正說明句。
2. **c19 情報區達 6 張「輸掉遊戲」時，隊伍贏了他算不算贏**：**建議**本人一律判輸（`out: 'lost'`），因為規則文字是「輸掉遊戲」，與 R-ELIM-03 的「被淘汰不影響同陣營」不同。
3. **c21.b2 額外任務是否不分身分都適用**：**建議**適用所有身分，因為技能文字是「額外的勝利條件」；如果只給游離者用，這個技能對組織成員就完全沒有作用。

## 9. 整合與實作順序

### 9.1 階段與依賴

```
Phase 1 內容資料（進行中）
   │  型別凍結（§10 對齊）
   ▼
Phase 2a 核心 ──────────────┐（1 位實作者＋1 位審查者）
   │                        │
   ▼                        ▼
Phase 2b 牌效果（2 位並行）   任務判定 M（1 位，可與 2b 並行）
   │
   ▼
Phase 3/4 技能批次：第一波 C、D、E（高風險先做）＋ M 收尾；第二波 A、B、F、G
   │（同時最多 4 位 agent）
   ▼
整合關卡（無 todo、觸發覆蓋率、全 fuzz）
   │
   ├─▶ Phase 5 bots（依 §7.5）
   └─▶ Phase 6 client（offer／choose／setup 的 UI、新事件的動畫）
          ▼
       Phase 7 全電腦模擬、平衡報告
```

分支：從 `feat/original-mapping` 切出整合分支 `feat/om-engine`；每位實作者在自己的 worktree 從整合分支切出功能分支，完成後合回整合分支。

| 階段 | 內容 | 驗收標準 |
|---|---|---|
| 2a 核心 | §2 的型別；§1 的 emit／offer／fx／choose；§2.8 的出局管線與 §6.4 的輸贏管線骨架；§3 的 16 項原語；legal 分派；view／redact／hiddenFacts／sampleWorld；kit 擴充；19 張牌與 124 個技能的 todo 存根。另外**每批實作一個範例技能**，證明掛鉤可用：A＝c25.k1、B＝c12.k2、C＝c22.k2、D＝c11.k2、E＝c13.k1、F＝c24.k2、G＝c03.k2 | `tsc --strict` 通過；舊的 R-XMIT／R-RESP／R-WIN／R-ELIM／R-VIS 測試改寫到新內容後全過；兩套規則組的 fuzz（含不可區分性）全過；`registry.test`（每個 effect 恰好一個實作或存根）；offer 不可區分性測試；choose redact 測試；七個範例技能各有測試 |
| 2b 牌效果 | 實作者甲：`void`、`peek`、`intercept`、`consign`、`cancelRecv`、`lock`、`skip`、`swap`、`burn`、`divert`（傳遞與堆疊互動）。實作者乙：`resupply`、`dossier`、`rummage`、`probe`、`commission`、`notice`、`wager`、`rebalance`、`fog`（出牌階段） | 每種牌每套規則組至少一個測試、差異測試；壓制關係測試；fuzz 全過；只改自己負責的 `cards/*.ts` |
| M 任務 | `missions/` 判定器與 `progress()`；`onClaim`／`steal` 掛鉤 | 每個 `MissionSpec.k` 至少兩個測試（成立／不成立）；50 個任務各有一個 fixture 判定測試；`aloneIfNone` 測試 |
| 3/4 技能 | 7 批（§5.2） | 每個技能符合 §7.2 的最低要求；`charSuite` 中這批相關的人物全過；`git diff --name-only` 只有自己的檔案 |
| 整合關卡 | 合併全部 | 沒有 todo 存根；模擬中每個技能至少觸發一次；兩套規則組的 fuzz 局數加倍仍全過；重播一致；`rulesVersion` 改成 `'2'` |

### 9.2 範例技能的用意

範例技能由核心實作，放在對應批次的檔案中，合併後就屬於該批次。它們用來證明：觸發訂閱（B、D、F）、修飾器（A、E）、傳遞干擾（C）、主動技能的 args 與 ask（G）的接口都能在不改共用檔的情況下寫完。

### 9.3 核心變更請求

批次實作者需要新的 `TriggerId`、`ModHooks` 欄位、原語、view 欄位或 `FEvent` 時：

1. 在自己的分支用 `// CORE-REQ:` 標註需要的接口，先寫一個 `it.todo`
2. 回報 Orchestrator，由核心維護者在整合分支開一個只改共用檔的小 PR（含測試）
3. 合併後，批次分支 rebase 再實作

不允許在批次 PR 中修改共用檔，即使只改一行。這是讓 7 批真正可以並行的前提。

## 10. 對內容層的契約需求

Phase 1 的型別如果與下列不同，請在核心開工前對齊（或由核心寫轉接）。

| # | 需求 | 理由 |
|---|---|---|
| K1 | `Point` 再加 `'preXmit'`（輕快：進入傳遞、選牌之前） | 委託、c22.b2 的「他人宣言傳出時」必須在選牌之前 |
| K2 | `Timing = { at: 'main' \| Point[]; turn: 'own' \| 'others' \| 'any' }`，取代 `'main' \| Point[]` | 攔截「只能在他人回合」、急件「自己回合」、c03.b2「自己回合外」等條件目前無法用資料表示 |
| K3 | `SkillDef.trigger` 的 `TriggerId` 聯集照 §1.2 的清單定義在 content 的型別中（content 不依賴 rules） | 引擎與內容共用同一份名稱 |
| K4 | `SkillDef.optional: boolean`（「可」＝可選，沒有寫＝強制） | 決定是否開 offer |
| K5 | `SkillDef.uses?: { perTurn: number \| null; perPoint?: boolean }`，預設 `{ perTurn: 1 }`；限定技另有 `kind: 'limited'` | c19.k2、c20.b2 打破 D-RULE-12 |
| K6 | 輕快狀態技能的方向依 A1：效果寫「翻開」的填 `covert`、寫「蓋起」的填 `overt`；固定人物填 `fixed`，選人物時只能選翻開 | §1.1 |
| K7 | `CharacterDef.gender: Gender[]`（c19 為 `['male', 'female']`）；規則組各自的 `{ skills, mission }`；經典 `hidden: boolean`、輕快 `state: 'status' \| 'fixed'` | 兩套規則組共用人物、技能與任務分開 |
| K8 | `MissionSpec` 種類照 §6.1（`area`、`hand`、`ownElim`、`elimByMe`、`elims`、`anyOf`、`factionWiped`、`onClaim`、`steal`、`extraMission`、`none`） | 判定器以 `k` 分派 |
| K9 | 額外任務的排除名單做成資料：`EXTRA_MISSION_EXCLUDE = ['c20', 'c14', 'c06']` | 不在引擎寫死人物 id |
| K10 | `CardDef.effect: CardEffectId`（取代 `action`）；`identityTable?: Record<Faction, 'draw2' \| 'discard1'>`（探口風、布告） | §4 |
| K11 | `SkillDef.respondable`：只有經典 ● 為 true；輕快全部 false | §1.5 |
| K12 | 技能與牌都提供中性的 `meta.tags`（§7.5），也可以由引擎的實作提供；二選一，建議放在引擎 | bots 需求 |
| K13 | 人物 id `c01`–`c25` 與牌 token 必須在 JSON 字串層級不重複（例如牌 token 維持 4 碼 `cNNN`） | hiddenFacts 以 token 搜尋（D-SDK-01） |

### 10.1 需要同步修改的文件（由各階段負責人處理）

- `ORIGINAL_MAP.md` §5.1 的狀態技能說明句（A1）、§7 的性別列（§6.3）
- `RULES.md` §5.2（R-RESP-05 加 `preXmit`／`back`）、§6（R-ELIM 加出局管線與 `lost`）、§10（加入 §2.9 的列）
- `DECISIONS.md` 新增 D-RULE-24 起：A1–A15 的裁定、offer 窗口（§1.4）、D-RULE-12 改成資料驅動、hand 類任務的判定時機（取代 D-CONT-06 的 hand7）

## 11. 核心接口現況（Phase 2a 凍結版）

本節是 `packages/rules`（原 `games/fogport/rules`）在 Phase 2a 結束時的**實際**接口，批次實作者只要讀這一節就能開工；與 §1–§10 設計稿的出入列在 §11.8。
檔案對照：事件與觸發 `events.ts`、修飾器查詢 `mods.ts`、技能狀態 `skillstate.ts`、合法指令 `legal.ts`、流程 `flow/{turn,xmit,stack}.ts`、原語 `prim/*.ts`、內容判定 `missions/index.ts`。

### 11.1 `TriggerId`（引擎事件）

定義在 `types.ts`；內容層的 `TriggerId`（`cards.ts` 的 `TriggerId`）經 `events.ts` 的 `TRIGGER_MAP` 轉接。`t.seat` 是事件主體（`relationHolds` 與 `actor` 篩選都以它為準）。

`TrigCtx.knownBy`：面朝下使用的牌，只有列出的座位知道 `card` 是哪張。`view`、`sanitizeStep`、`maskTrig` 對其他人清空 `card`、`cards`、`extra`（含陣列／物件內）裡等於該牌的 token 與 `item`（B4）；`when`／`relation` 收到的 trig 也依座位遮蔽。

| `TriggerId` | 時機 | `t.seat` | 常用欄位 | 內容層名稱 |
|---|---|---|---|---|
| `gameStart` | 選完人物、開局 | `null` | — | `gameStart` |
| `turnStart` | 回合開始（重置次數之後、抽牌之前） | 回合玩家 | — | `turnStart` |
| `drawPhase` | 抽牌階段、抽牌之前 | 回合玩家 | — | `drawStep` |
| `afterDraw` | 抽牌之後 | 回合玩家 | — | （無） |
| `turnEnd` | 回合結束（輕快：棄到手牌上限**之後**，與 §3 #5 一致） | 回合玩家 | — | `turnEnd` |
| `preXmit` | 輕快：進入傳遞階段、選牌之前 | 回合玩家 | — | （無；K1） |
| `transmitted` | 傳出宣告之後 | 傳出者 | `sender`、`origin`、`card`（只給公開的明傳）、`cls` | `xmitDeclared` |
| `arrived` | 情報抵達候選者 | 候選者 | `sender`、`origin`、`card`（只給公開的） | （無） |
| `backToSender` | 繞回傳出者（輕快） | 傳出者 | `sender`、`origin` | （無） |
| `receiving` | 收下即將成立（翻開、可被取代） | 宣告收下者 | `card`、`cards`、`sender`、`origin`、`via`、`cls` | （無） |
| `received` | 收下成立 | 收下者 | `card`、`cards`、`sender`、`origin`、`by`、`via`、`cls`、`extra.interceptedBy` | `intelAccepted` |
| `gained` | 情報進入情報區（任何方式） | 獲得者 | `by`、`card`、`cards`、`via`、`cls` | `intelGained`／`forgeryGained` |
| `cardUsed` | 牌或技能宣告使用（在回應與結算之前） | 使用者 | `by`、`card`（面朝下時 null）、`item`、`action`、`cls` | `cardPlayed` |
| `targeted` | 牌結算時指定某人 | 被指定者 | `by`、`item`、`action` | `cardTargeted` |
| `cardResolved` | 牌結算完成（未失效；fizzle 不送） | 使用者 | `by`、`item`、`action`、`card`、`extra.divertedBy`（被挑撥的牌：挑撥者） | （無） |
| `cardVoided` | 牌被作廢 | 原使用者 | `by`（作廢者）、`item`、`action`、`card` | `cardVoided` |
| `burned` | 情報被焚毀 | 原持有者 | `by`、`card`、`cards` | `intelBurned` |
| `discarded` | 棄牌（**只涵蓋手牌區**：手牌上限、代價、效果；出局清理與情報區的移出不算） | 棄牌者 | `by`、`card`、`cards`、`cls`、`extra.reason` | `discarded` |
| `handEmpty` | 手牌歸零（每個座位歸零一次） | 該座位 | — | `handEmpty` |
| `probeAction` | 身分動作表執行完畢 | 執行者 | `by`、`action`（`draw2`／`discard1`）、`extra.do` | `probeEffect` |
| `beforeElim` | 即將出局（救援／抗出局的詢問點） | 即將出局者 | `by` | `eliminationPending` |
| `elimPreReveal` | 出局前、公開身分之前（換身分） | 即將出局者 | `by` | （無） |
| `eliminated` | 出局成立 | 出局者 | `by`、`extra.order` | `eliminated` |
| `winClaim` | 宣告勝利 | 宣告者 | — | `victoryDeclared`（**尚未 emit**，見 §11.9） |

### 11.2 `SkillImpl`（`registry.ts`）

```ts
interface SkillImpl {
  effect: SkillEffect;
  todo: boolean;                          // 存根：legal 不列出、觸發不生效
  meta?: { tags: Array<'harm' | 'help' | 'info' | 'draw' | 'xmit' | 'defense'>; targetsHarm?: boolean };
  on?: TrigId[];                          // 覆寫內容層 triggers；非觸發技用它掛事件（B6）
  optional?: boolean;                     // 只有非觸發技的 on 掛鉤用：改成可選（走 offer）
  relation?(v: ViewLike, owner, def, t): boolean;  // 覆寫內容層的 turn／actor／cards／intel 篩選
  when?(v: ViewLike, seat, t: TrigCtx): boolean;   // 額外條件，只吃公開資訊；t 已依座位遮蔽
  args?(v: FView, seat: SeatId, at: At, def: SkillDef): ArgSet[];  // 主動技能的合法參數
  refTop?: boolean;                       // 作廢類：目標固定為堆疊最上層
  bindsXmit?: boolean;                    // 綁定目前的傳遞（Xmit.id 改變就結算失敗）
  pays?: 'discard';                       // 宣告時把 cmd.cards 從手牌棄掉當代價（送 discarded）
  valid?(s: FState, act: Act, trig: TrigCtx | null): boolean;
  resolve?(ctx: FxCtx): void;
  mods?: ModHooks;
}
```

- 觸發技依內容層 `triggers`（或 `on`）訂閱；修飾技依內容層 `triggers`（或 `on`）；主動技只能 `on`。
- 非觸發技的**強制**掛鉤：不算使用次數、不翻面、不送技能宣告事件（人物公開時仍送 `trigger` 展示事件）；**可選**掛鉤（`optional: true`）走詢問窗口，發動時照一般宣告（記次數、限定技、翻面）。
- 技能可用性：存活（出局類事件的本人在該事件仍算）、`skillState` 符合、次數（`usesOf`）與限定技；掛鉤不看次數（由 `when` 自行判斷）。
- `when`／`relation` 的 `v` 是 `viewFor(s, null)`（引擎端）或同語意的公開視角（legal 端），兩邊都只給公開資訊：`character` 只在 `charPublic` 時有值（連自己的也是），**手牌內容一律不給**（包含自己的；只有公開的 `handCount`）。手牌條件請放在 `args`（收到自己的 `FView`）或 `resolve`（收到 `FState`）。因此同一個局面在引擎與 legal 結果一致；`t` 也先經 `maskTrig`。

### 11.3 `CardImpl`（`registry.ts`）

```ts
interface CardImpl {
  effect: CardEffectId;
  todo: boolean;
  meta?: ImplMeta;
  args(v: FView, seat: SeatId, at: At): ArgSet[];
  bindsXmit: boolean;
  refTop?: boolean;
  valid(s: FState, act: Act): boolean;
  resolve(ctx: FxCtx): void;
  hiddenPlay?(act: Act): SeatId[];        // 面朝下使用：知道是哪張的座位（見下）
  onReceivedAsIntel?(ctx: FxCtx): void;   // 被收下當情報時的效果（布告）
}
```

- `hiddenPlay`：play 事件、`view.stack`、flow 中的 act 對其他人只遮蔽實體 token `card`，**功能種類 `effect` 是公開的**（其他人才能用品種相符的牌回應）；`cardUsed`／`cardResolved` 的 trig 帶 `card: null`、`cls: []`；結算、作廢、中止回合時牌**移出遊戲**（`exile`，`:knownBy` 沿用），不進公開棄牌堆。`ctx.addKnower(seat)` 可以追加知道的人。
- `onReceivedAsIntel`：收下成立（`commitReceive` 或 `placeIntel` 的 `via:'direct'`）之後以 `intel:<effect>` 的 fx 步驟執行，`act.ref` 是那張牌（牌留在情報區，`act.card` 為 null），收下者已出局就結算失敗。

### 11.4 `FxCtx`（`registry.ts`）

```ts
interface FxCtx {
  s: FState; ev: FEvent[]; act: Act;
  impl: string;                            // 'card:<effect>'、'skill:<effect>'、'intel:<effect>'
  phase: number; data: Json; answer: Array<string | number> | null;
  trig: TrigCtx | null;                    // 觸發來的結算才有
  itemId: number | null;                   // 放在結算堆疊上的項目編號
  item: StackItem | null;                  // metadata：所有牌都有（含不可回應的）；技能只有堆疊上的或 refTop／bindsXmit
  ask(seat, q: Question, nextPhase: number, data?: Json): void;   // 呼叫後立刻 return
  push(...steps: Step[]): void;
  exileCard(knownBy?: SeatId[]): void;
  addKnower(seat: SeatId, itemId?: number): void;
  fizzle(reason: string): void;
}
```

實作**必須容忍 `data === null`**（模擬世界、舊步驟重播）。

### 11.5 `At` 與 `ArgSet`

```ts
type At =
  | { at: 'main'; after: boolean; plays: number }
  | { at: 'point'; point: Point; actor: SeatId; seq?: number }   // seq＝時間點編號（K5）
  | { at: 'receive'; canReject: boolean; seq?: number }          // 輕快：候選者的接收決策
  | { at: 'offer'; trig: TrigCtx };

interface ArgSet { targets?: SeatId[]; ref?: string; opt?: string; cards?: string[]; }
```

`ArgSet` 會展開成 `{ t:'play', card, targets?, ref?, opt? }` 或 `{ t:'skill', skill, targets?, ref?, opt?, cards? }`。`opt` 是公開的選項字串（委託的顏色等），`ref` 是牌 token。

### 11.6 `ModHooks`（`registry.ts`）與查詢函式（`mods.ts`）

每個掛鉤的第一個參數是 `m: ModCtx`（`{ s: ViewLike; owner: SeatId; skill: SkillDef }`）。生效條件：擁有者存活、**人物翻開**（D-RULE-05）、`skillState` 符合；順序固定為「回合玩家的下一位起」。`m.s` 是擁有者視角的 `viewFor`（引擎端由 `sources()` 轉換，legal 端本來就是 view），所以掛鉤讀不到他人蓋著的人物或手牌。

```ts
interface ModHooks {
  drawCount?(m, drawer, base): number;                          // 串接
  drawPhase?(m, drawer): DrawPhaseAlt[];                        // 抽牌階段的替代選項
  canTarget?(m, effect, by, target): boolean;                   // 全部為 true 才行
  aliases?(m, seat): Alias[];                                   // 把 A 當 B 使用
  extraTiming?(m, seat, effect): ExtraTiming | null;            // { slots, anyTurn? }：只放寬這一筆
  extraTargets?(m, effect, by): number;                         // 多指定幾個目標（相加）
  idActionChoice?(m, seat, card): boolean;                      // 身分動作表可任選
  unrespondable?(m, act): boolean;                              // 任一為 true
  unvoidable?(m, act): boolean;
  xmitImmune?(m, x, effect): boolean;                           // 傳遞不受效果影響
  transmitModes?(m, seat, card): Mode[] | null;
  elimSuppressed?(m, seat): boolean;                            // 不因偽報出局（不是不出局）
  winBeforeElim?(m, seat): boolean;                             // 經典：先判勝利再判出局
  hideIdentityOnElim?(m, seat): boolean;
  genderOverride?(m, seat): Gender[] | null;
  cardOverride?(m, act): string | null;                         // 改寫牌效果：'skill:<effect>'
  triggersBeforeCheck?(m, seat): boolean;                       // 獲得類觸發先於勝負判定
  coWinCandidates?(m, seat, winners): SeatId[];                 // 共同獲勝的人選
}
```

查詢函式（`prim/modifiers.ts` 統一匯出）：`drawCountFor`、`drawAlts`、`canTarget`、`aliasesFor`、`aliasFor`、`extraTimingFor`、`extraTargetsFor`、`idActionChoiceFor`、`isUnrespondable`、`isUnvoidable`、`isXmitImmune`、`modesFor`、`elimSuppressed`、`winBeforeElim`、`hideIdentityOnElim`、`genders`、`isGender`、`cardOverrideFor`、`triggersBeforeCheck`、`coWinCandidates`。

`isUnvoidable` 的結果＝任一 `ModHooks.unvoidable` 成立，**或**這次使用符合的 `Alias.unvoidable`（替代用法，`aliasFor` 查出）；其餘查詢只讀掛鉤。

### 11.7 原語（`prim/*.ts`）

| 原語 | 簽名 |
|---|---|
| 放置／收下 | `placeIntel(s, to, cards: PlaceSrc[], o: PlaceOpts, ev): boolean`、`placeForgeries(s, to, cards, zone, owner, o, ev): boolean`、`canTake(s, src)`、`isForgeryCard(token)`、`forgeryOptions(s, zone, owner)` |
| 牌庫 | `lookTop(s, seat, n, ev)`、`revealTop(s, n, ev)`、`takeFromLook(s, seat, card)`、`looked(s, seat)`、`putTop(s, seat, cards, ev)`、`putBottom(s, seat, cards, ev)`、`takeBottom(s, ev)` |
| 替換 | `replaceXmit(s, inCard, o: ReplaceOpts, ev)`、`swapArea(s, a, b, by, ev)`、`swapXmitWithDeckTop(s, by, ev)` |
| 傳回 | `returnToSender(s)`、`restartXmit(s, ev)`、`arriveAt(s, seat)`、`divertXmit(s, seat, ev)` |
| 焚毀 | `burnFromArea(s, owner, token, by, ev, forgeryOnly?)` |
| 身分 | `bondSetup`、`viewIdentity`、`guessIdentity`、`revealIdentity`、`swapIdentityOnElim`、`drawExtraMission` |
| 身分動作 | `idTableAction(s, token, seat)`、`runIdAction(s, seat, action, by, ev, discardCard?)` |
| 輸掉／救援 | `loseGame(s, seat, ev, follow = true)`、`markRescued(s, seat, by, ev)`、`rescuedThisTurn(s, seat)`、`wasRescued(s, seat)`；`forceEliminate(s, seats)` 在 `check.ts` |
| 手牌 | `discardCards(s, seat, cards, reason, ev)`、`showCards(s, seat, cards, ev)` |
| 情報區 | `moveFromArea(s, owner, token, 'hand' \| 'deckTop' \| 'deckBottom' \| 'discard', ev, { to?, knownTo? })`（c18.k3、c06.k1、c19.k3）：收為手牌時 `to` 必須存活，否則 fizzle `target-out`；移出不推判定（情報區減少不會造成出局或勝利，呼叫端需要時自行 `push` 判定）；`placeIntel` 的 `PlaceOpts.mode` 可指定收下後的傳遞方式（c05.b1） |
| 借技能 | `borrowable`、`borrowSkill`、`returnBorrowed` |
| 其他 | `addFlag`、`isForcedAccept`、`isSkipped`、`grantExtraXmit`、`setTurnFlag`、`hasTurnFlag`、`skipDrawPhase`、`drawAltChosen`、`traits`、`hasColor`、`sameColor`、`differentColor`、`askCardLoop`、`stepCardLoop`、`retarget`（`prim/multi.ts`）；`targetSets`（多目標的「恰好 k 個」組合，讀 `extraTargetsFor`）；`ensureDeck`／`drawCards`／`moveCard`／`toDiscard`／`exileCard`／`retireCard`／`handCountOf` 在 `util.ts` |

牌與技能只透過原語改狀態；原語負責事件、判定的推入（`push`）與失敗（`fizzle`）。

### 11.8 與設計稿的差異（§1–§10 → 實作）

1. **修飾器掛鉤多一個 `m: ModCtx`**：實作者要知道技能擁有者。
2. **`SkillImpl.when` 改吃 `ViewLike`**（原設計吃 `FState`）：避免 offer 座位依私有資訊決定；`offerSeats`、`collectTriggers`、`legal`、`trigRun` 都檢查。
3. **新增 `CardImpl.hiddenPlay`／`StackItem.knownBy`／`ctx.addKnower`**：面朝下的使用（探口風、先檢視）。
4. **新增 `Point` 的 `'preXmit'`**（K1）：輕快在選牌之前開回應點；`Params.preXmitPoint` 控制。
5. **`extraTiming` 回傳 `{ slots, anyTurn? }`**：`anyTurn` 只放寬那一筆時機的回合限制。
6. **`ModHooks.extraTargets`／`idActionChoice`／`winBeforeElim`** 是實作期新增的掛鉤（原清單沒有）。
7. **`cardOverrideFor` 在使用當下決定**，結果存在 `StackItem.override`，結算時改用該 fx 的實作；`isXmitImmune` 在 legal（綁定傳遞的牌）與 `validate`（`xmitId` 綁定的效果）都檢查。
8. **`onReceivedAsIntel` 在收下成立之後**以 `intel:` fx 執行（原設計只說「被收下時」）。
9. **`collectTriggers` 也收非觸發技的掛鉤**（`impl.on`；修飾技也可用內容層 triggers），強制的掛鉤不送技能宣告；可選的要 `impl.optional`。
10. **`SkillImpl.relation`** 可覆寫內容層的主體關係（同一技能的不同事件）。
11. **出局管線**：救援等步驟推入的判定延後到管線結束（`deferred`），座位一次問一位（`i`）；`force?: SeatId[]` 支援不看偽報張數的強制出局；被救援記在 `FState.rescues`（`ElimRecord.rescued` 標記），任務的 `rescueInvalidates` 讀它。
12. **`FState.rescues`、`{t:'rescued'}`、`{t:'show'}`** 是新增的狀態與事件。
13. **時間點編號**：`PointState.seq`／窗口與接收決策的 `seq`；不可回應的回應直接結算後重開窗口**沿用**同一個 seq，放上堆疊的回應開新的時間點。
14. **`SkillDef.uses`** 移到內容層（K5），核心不再有 `SKILL_USES`。
15. **輕快主動技 `respondable: false`**（K11）：所有輕快技能都直接結算。
16. **`discarded` 觸發**由 `discardCards` 統一送出（手牌上限、代價、身分動作、效果）；出局清理只送展示事件。
17. **`abort-turn` 仍 emit `turnEnd`**（D-RULE-14 的補充）。
18. **`draw` 步驟分兩階段**：stage 0 先 emit `drawPhase`，stage 1 才抽牌。
19. **`impls.ts` 不在載入時匯入 cards／skills**：`module.ts` 呼叫 `installImpls` 安裝，打破循環匯入。
20. **`testkit` 的 `exec`** 會把流程排乾；`assertNoLeak` 額外檢查技能 id 的事件洩漏。
21. **多目標的合法參數**：`rummage.args` 依 `extraTargetsFor` 用 `prim/multi.ts` 的 `targetSets` 列出「恰好 1 + N 個」目標的組合，不枚舉所有子集（legal 指令數上限）。`valid` 接受 1～1+N 個、拒絕重複目標；逐一詢問每個目標並各棄 1 張。
22. **挑撥的紀錄**：`divert` 結算時在 `StackItem.data.divertedBy` 寫下挑撥者；那張牌結算完成後，`cardResolved` 以 `extra.divertedBy` 帶出（c07.b1 收回）。`fizzle` 的牌不送 `cardResolved`，因此不會被收回。

### 11.9 已知限制

- **`winClaim` 未 emit**：宣告勝利的觸發點已宣告但核心沒有送出事件（宣告清單在輸贏管線內才確定，順序需要裁定）。需要 `victoryDeclared` 的內容請先用 `coWinCandidates` 等任務掛鉤。
- **他人的 trigRun 步驟在 view 中被移除**（不是遮蔽）：`sampleWorld` 因此還原不出他人的觸發指令，屬近似。
- **面朝下的牌被作廢或回合中止時移出遊戲**，而不是進棄牌堆（避免從公開棄牌堆洩漏）。
- **換身分後出局**：出局者記的是取得者原本的牌（`idTakenBy`），`hiddenFacts` 以 `id-removed:<taker>` 登記，所有人都看不到；出局紀錄的陣營對不知道的人遮蔽（`null`）。
- **`sampleWorld` 是近似**：他人的 choose 選項只保證張數、他人的檢視區可能被填上多餘的牌；自己的 `extraMission` 沿用 view（實作完成前可能是 `null`）。
- **`mods` 只在人物翻開時生效**（D-RULE-05）；輕快「顯」技（`requires: 'covered'`）的修飾器在翻開前無效，這是設計的結果，不是 bug。

### 11.10 跨層共用接口與旗標

- **`viewFor(s, seat)`**（`view.ts`）：給 `SkillImpl.when`／`relation` 與 `ModHooks` 的公開 `ViewLike`。`character` 只在 `charPublic` 時有值；所有座位都有公開的 `handCount`，`hand` **一律是空陣列**（手牌內容只出現在 `FView`／`args`／`resolve`）。引擎端傳給 `when`／`relation` 的是 `viewFor(s, null)`；`ModHooks` 收到的是 `viewFor(s, owner)`（擁有者自己的 `faceUp` 本來就是公開資訊，兩者都不含手牌內容），不把 `FState` 直接交給內容層。
- **`sanitizeStep(step, { s, seat, full }, own?)`**：流程步驟的**唯一**遮蔽入口。`view` 的 `flow` 與 `decision.then`（choose／setup 的接續）經過它，`offer` 的 trig 經過 `maskTrig`；新增帶隱藏資訊的步驟時要在這裡處理，否則 `leaks.test.ts` 的架構測試會抓到。`own` 只影響 `data`／`answer` 是否保留（B10）。
- **`maskTrig(t, { seat, full })`**：依 viewer 遮蔽 trig（`knownBy`、`cards`、`extra`、`item`）；`full`（全知、賽後）不遮蔽。
- **`ExtraTiming.anyTurn`**：只放寬那一筆額外時機的「自己回合」限制；其他時機照原本的 `turn` 篩選。
- **`FState.turnEndStarted`**：`turnEnd` 已開始結算。`abort-turn` 只補送尚未開始的部分（不重送）；巢狀出局時保留流程中**所有與出局／勝負有關的待辦**（外層未完成的出局管線、其他人已成立但還沒 emit 的出局、清理、判定），依序跑完才 `turnEnd`、`next-turn`，本回合的普通步驟則丟棄。
- **`TrigCtx.knownBy`**：見 §11.1。
- **排隊中的 `trigRun.cmd`**：只給 owner（與全知）；`cmd.cards` 是尚未宣告的支付手牌，其他人的 flow 看到 `cmd: null`（技能 id 仍依 `charPublic` 顯示）。
