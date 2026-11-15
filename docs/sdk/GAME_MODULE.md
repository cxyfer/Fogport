# 遊戲模組合約（GameModule）

- 狀態：草案 v0.1（待確認）
- 更新：2026-11-14
- 相關文件：`docs/platform/SPEC.md`、ADR-0002

## 1. 責任分工

| 遊戲模組負責 | 平台負責 |
|---|---|
| 規則、合法性判斷、結算 | 身分、房間、計時、持久化 |
| 每位觀看者的 view 與事件過濾 | 傳輸、重連、版本控制 |
| 電腦策略 | 在 worker 中執行策略、控制時間預算 |
| 遊戲畫面元件 | 外框：大廳、計時條、聊天、結算頁 |
| 結果與統計欄位 | 積分計算、排行榜 |

## 2. 基本型別

```ts
type SeatId = number;                        // 0..n-1，依座位順序

type Viewer =
  | { kind: 'seat'; seat: SeatId }
  | { kind: 'spectator' }
  | { kind: 'omniscient' };                  // 只用於賽後重播和測試

interface RulesetDef {
  id: string;                                // 例如 'fogport/brisk@1'
  family: string;                            // 排行榜的分榜依據，例如 'fogport/brisk'
  nameKey: string;                           // i18n key
  seats: { min: number; max: number };
  options: ZodSchema;                        // 房主可以調整的選項
  rankedEligible: boolean;
}

interface Pending {
  seat: SeatId;
  kind: string;                              // 例如 'main' | 'respond' | 'accept-message'
  window?: 'response';                       // 平台依此套用 P-MATCH-12～16
  windowId?: string;                         // 同一個回應窗口共用（D-SDK-02）
  timeoutClass: 'turn' | 'decision' | 'response';  // 平台依計時檔位換算成秒數
}

interface HiddenFact {                       // D-SDK-01
  id: string;                                // 例如 'hand:3:c17'
  token: string;                             // 會出現在 view／事件 JSON 中的唯一字串值
  visibleTo: SeatId[];                       // 觀戰者一律不可見，全知一律可見
}

interface Outcome {
  seats: Array<{ seat: SeatId; result: 'win' | 'loss' | 'draw'; team: string }>;
  stats?: Record<SeatId, Record<string, string | number>>;  // 例如陣營、人物
  summaryKey: string;
}

type ApplyResult<S, E> =
  | { ok: true; state: S; events: E[] }
  | { ok: false; code: string; messageKey: string };
```

## 3. 介面

```ts
interface GameModule<S, C, V, E> {
  id: string;
  rulesVersion: string;
  rulesets: RulesetDef[];
  commandSchema: ZodSchema<C>;

  setup(rulesetId: string, options: unknown, seatCount: number, seed: Uint8Array): S;
  pending(s: S): Pending[];
  apply(s: S, seat: SeatId, cmd: C): ApplyResult<S, E>;
  view(s: S, viewer: Viewer): V;
  redact(e: E, viewer: Viewer): E | null;
  legal(v: V, seat: SeatId): C[];            // 只吃行動者自己的 view
  onTimeout(s: S, p: Pending): C;
  outcome(s: S): Outcome | null;

  hiddenFacts(s: S): HiddenFact[];           // 測試用：列出每項隱藏資訊，以及哪些 viewer 可以看
  sampleWorld?(v: V, seat: SeatId, rng: Rng): S;  // 選用：依 view 抽一個一致的世界，給高級電腦用
}
```

`legal` 刻意只吃 view：合法動作只能根據行動者看得到的資訊決定，這樣從結構上就不可能因為合法性判斷洩漏隱藏資訊，電腦和前端也能直接用同一個函式。

## 4. 不變式（測試工具自動檢查）

| ID | 不變式 |
|---|---|
| SDK-INV-01 | 純函式：`apply`、`view`、`redact`、`pending`、`legal` 不讀時間、亂數、I/O，也不修改輸入 |
| SDK-INV-02 | 確定性：相同的（規則組、選項、座位數、seed、指令序列）一定得到相同的 state hash |
| SDK-INV-03 | 可序列化：state 經過 JSON 往返後內容不變 |
| SDK-INV-04 | `legal(view(s, seat), seat)` 裡的每個指令，`apply` 都必定成功；隨機產生的非法指令，`apply` 都必定失敗 |
| SDK-INV-05 | `onTimeout` 產生的指令一定在 `legal` 裡 |
| SDK-INV-06 | 隱藏資訊：`view` 和 `redact` 的輸出，不含 `hiddenFacts` 中不允許該 viewer 看到的內容 |
| SDK-INV-07 | 不卡死：用隨機合法指令進行的全電腦對局，一定在步數上限內結束；只要還沒終局，`pending` 就不會是空的 |
| SDK-INV-08 | 終局：`outcome` 不是 null 時，`pending` 一定是空的 |

## 5. 電腦策略

```ts
interface BotPolicy<V, C> {
  level: 'easy' | 'normal' | 'hard';
  decide(input: { view: V; seat: SeatId; legal: C[]; budgetMs: number; rng: Rng }): C;
}
```

- 初級：簡單規則加隨機
- 中級：從公開行為推估每位玩家的陣營機率
- 高級：在資訊集上做蒙地卡羅樹搜尋（ISMCTS），需要模組提供 `sampleWorld`

## 6. 前端模組

```ts
interface GameClientModule<V, C, E> {
  id: string;
  nameKey: string;                              // 遊戲名稱的 i18n key（平台首頁、頂欄、遊戲大廳）
  taglineKey?: string;                          // 一句話介紹的 i18n key
  Table: React.ComponentType<TableProps<V, C, E>>;
  RulesHelp: React.ComponentType;
  messages: Record<'zh-TW' | 'en', Messages>;   // 遊戲專屬的 i18n 字串
  preload(): Promise<void>;                     // 預先載入字型與圖像
}

interface TableProps<V, C, E> {
  view: V;
  viewer: Viewer;
  legal: C[];
  pending: Pending[];                           // 只包含跟此觀看者有關的項目
  deadlines: Record<SeatId, number>;
  events: E[];                                  // 本次更新的事件，用來播動畫
  send(cmd: C): Promise<{ ok: true } | { ok: false; messageKey: string }>;
}
```

- 畫面以 `view` 為準；`events` 只用來播動畫，動畫播完要和 `view` 一致
- 平台外殼負責頂欄、計時、聊天抽屜、設定、結算頁；`Table` 負責外框以內的所有內容

## 7. 測試工具（`packages/game-sdk/testing`）

| 工具 | 用途 |
|---|---|
| `runScenario` | 規則 fixture：給定規則組、seed、可選的初始牌序、指令序列，比對事件與 view |
| `fuzz` | 大量隨機對局，自動檢查 SDK-INV-01～08 |
| `checkRedaction` | 針對單一 state 檢查所有 viewer 的輸出 |
| `replay` | 用 seed 和指令日誌重建任一版本的 state |

Fixture 編號格式為 `R-<領域>-<序號>`，對應 RULES.md 的條目。

## 8. 版本與相容

- 只要規則行為改變，就遞增 `rulesVersion`
- 進行中的對局固定在開局版本（P-MATCH-06）
- 預設做法：遊戲套件裡保留已凍結的舊版引擎（例如 `rules/v1`、`rules/v2`），GameRegistry 以 `(id, rulesVersion)` 查找；view 的 schema 也帶版本，前端為舊版 view 保留轉換層

| ID | 待決 | 預設 |
|---|---|---|
| SDK-Q1 | 舊版引擎要保留多久 | 只要還有紀錄需要重播就一直保留；改為只保留最終快照的話，就犧牲舊局的逐步重播 |

## 9. 遊戲套件（ADR-0005）

遊戲以「遊戲套件」發佈給平台：`GAMES_DIR` 底下的一個子目錄。平台啟動時載入，不必重建平台。

```
fogport/
  manifest.json
  server/server-<hash>.js     伺服器入口：已打包的 ESM，平台用 import() 載入，不對外提供
  client/client-<hash>.js     前端入口：已打包的 ESM，平台以 /games/<id>/… 提供給瀏覽器
  client/client-<hash>.css
  client/…                    其他素材與 .br／.gz 預先壓縮檔
```

```ts
interface GameManifest {
  format: 1;                                  // 套件格式版本，必須等於平台的 SDK_VERSION
  id: string;                                 // 與 GameModule.id 相同，同時是目錄名稱與網址路徑 /<id>
  version: string;                            // 套件版本，只用於顯示與記錄
  server: string;                             // server/ 底下的入口檔名
  client: { script: string; styles: string[] };  // client/ 底下的入口與樣式檔名
  reservedNames?: string[];                   // 不給玩家使用的暱稱，例如遊戲名稱
}

// 伺服器入口的 default export；依規則版本由舊到新，最後一個是新對局用的版本
interface GameServerEntry {
  modules: Array<{ module: GameModule; bots: BotProvider }>;
}

// 前端入口的 default export；rules 給前端算 legal 與重播（D-PLAT-14），同樣由舊到新
interface GameClientEntry {
  client: GameClientModule;
  rules: GameModule[];
}
```

- 前端共用模組：`react`、`react-dom`、`react/jsx-runtime`、`@platform/ui-kit` 一律由平台提供，遊戲不能自己打包一份，否則 hooks 會失效、ui-kit 的 context 也接不起來。用 `@platform/game-build` 的 `buildGamePackage()` 建置時會自動處理。
- 其他相依（包括 `@platform/game-sdk` 的純函式）由遊戲各自打包。
- `format` 的大版本綁定共用模組的大版本（目前是 React 19 與 ui-kit v1）。這兩者的介面一改，`format` 就遞增，所有遊戲重新建置。
- 遊戲大廳在 `/<id>`，所以 id 不能跟平台的頂層路徑撞名（`api`、`room`、`admin`……完整清單在 `@platform/protocol/routes` 的 `PLATFORM_PATHS`）。
- 平台遇到不合法的套件（manifest 格式錯、`format` 不符、目錄名稱與 id 不符、id 跟平台路徑撞名、缺檔、入口匯出不對）會跳過並記錄 error，其他遊戲照常載入。
- 開發時（workspace 內、沒有設定 `GAMES_DIR`）：平台直接引用遊戲入口的原始碼，不必先建置。

## 10. 與 katan 的對照（未來接入時參考）

| katan（`packages/rules`） | 本合約 |
|---|---|
| `profiles.ts` | `rulesets` |
| `project.ts` | `view` |
| `pending.ts` | `pending` |
| `rng.ts` | state 內的 seeded RNG |
| `packages/bots` 的等級 | `BotPolicy.level` |

接入前要確認：交易協商（多人同時出價、回應）能用多個同時存在的 `pending` 表達。
