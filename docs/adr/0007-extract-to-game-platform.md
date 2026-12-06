# ADR-0007：抽離平台至 game-platform 並對齊 SDK v6 契約

- 狀態：已採用
- 日期：2026-12-06
- 關聯：D-GIT-04（預告拆分條件）、`game-platform` ADR-0001（抽出平台）、`game-platform` 規格 `PKG-06a`／`SDK-06～14`

## 背景

Fogport 倉庫原本採單一 monorepo 同時承載 **DDDDD** 桌遊平台（`apps/{server,web}`、`packages/{game-sdk,ui-kit,game-build,platform-core,protocol}`、`e2e/`、Docker 部署設定與平台規格文件）及第一款遊戲《霧港》（`games/fogport/{content,rules,bots,client,bundle}`）。原架構雖已透過遊戲套件介面將平台建置產物與遊戲程式碼隔離，但平台與某一款遊戲仍綁在同一個倉庫中，導致其他遊戲難以獨立接入，且早期仍有部分《霧港》專屬設計（如平台使用者資料的性別欄位、結算畫面欄位假設與聊天快捷短語）寫在平台外殼內。

隨著多遊戲共用平台需求確立（見 `game-platform` ADR-0001）以及 `D-GIT-04` 所預告的分拆時機成熟，平台本體已抽出至獨立倉庫 `game-platform` 並演進至 `SDK_VERSION = 6`（`format: 6`）。Fogport 必須同步剝離內嵌的平台程式碼與文件，轉型為純粹的獨立遊戲倉庫，透過版本化 SDK 套件產出供 `game-platform` 載入的遊戲套件。

## 決定

### 1. 移除內嵌平台程式碼與文件

- 移除原本屬於平台的所有目錄與設定：`apps/`、`packages/{game-sdk,ui-kit,game-build,platform-core,protocol}/`、`e2e/`、`playwright.config.ts`、`Dockerfile`、`.dockerignore`、`docker-compose.yml`、`docker-compose.postgres.yml`、`.env.example`。
- 移除已隨平台遷往 `game-platform` 的文件：`docs/PRD.md`、`docs/platform/`、`docs/sdk/` 與平台層決策 `docs/adr/000{1,2,3,5}-*.md`。
- `docs/DECISIONS.md` 中既有 `D-PLAT-*` 與 `D-OPS-*` 歷史條目予以保留供查考，並加註已改由 `game-platform` 倉庫維護。
- 部署整合改為由 Fogport 產出 `dist/games/fogport/`，以本機 `GAMES_DIR` 指向該目錄、Docker 唯讀掛載（`-v "$PWD/dist/games:/app/games:ro"`），或疊加衍生 image（`FROM game-platform` + `COPY dist/games/ /app/games/`）接上平台。

### 2. 扁平化遊戲子套件目錄結構

- 將 `games/fogport/{content,rules,bots,client,bundle}` 五個子套件直接上提至 `packages/{content,rules,bots,client,bundle}`，並移除空的 `games/` 目錄。
- 更新根目錄 `package.json`（專案名稱定為 `fogport`）、`pnpm-workspace.yaml`（`packages: ['packages/*']`）、`tsconfig.json`、`vitest.config.ts`、`scripts/collect-games.mjs`（改由 `packages/bundle/dist/<id>/` 收集至 `dist/games/<id>/`）及相關文件與腳本路徑。

### 3. 依 `PKG-06a` 消費平台 SDK 與 `vendor/` 離線固定

- 依 `game-platform` 規格 `PKG-06a`，平台開發與建置套件發佈為 `@cxyfer/platform-game-sdk`、`@cxyfer/platform-ui-kit` 與 `@cxyfer/platform-game-build`（版本 `^6.0.1`），根目錄 `.npmrc` 設定 `@cxyfer:registry=https://npm.pkg.github.com`。
- `packages/{rules,bots,client,bundle}/package.json` 透過 npm alias（如 `"@platform/game-sdk": "npm:@cxyfer/platform-game-sdk@^6.0.1"`）維持程式碼中 `@platform/*` 的匯入路徑不變，確保前端共用模組表 `globalThis.__platformShared` 的鍵名與平台執行期一致。
- 在套件正式發佈至 GitHub Packages 前，將三個預先建置的 tarball 置於倉庫 `vendor/` 目錄（`cxyfer-platform-{game-sdk,ui-kit,game-build}-6.0.1.tgz`），並以根目錄 `package.json` 的 `pnpm.overrides` 將 `@platform/*` 與 `@cxyfer/platform-*` 導向 `./vendor/*.tgz`，支援離線 `pnpm install`。套件正式發佈後，移除 `pnpm.overrides` 即可無縫切回 registry。

### 4. 對齊 `game-platform` `SDK_VERSION = 6` 契約

遊戲模組（`packages/rules`）與前端模組（`packages/client`）全面對齊 `game-platform` SDK v6 合約：

- **套件格式版本（`format: 6`）**：透過 `@platform/game-build` v6 產出 `manifest.json`，標記 `format: 6` 以符合平台啟動檢查（`PKG-02`、`SDK-14`）。
- **玩家資料欄位一般化（`playerFields`）**：平台移除帳號層寫死的性別欄位後，由 `GameModule.playerFields` 宣告 `gender` 單選欄位；`setup(..., seats)` 改從開局快照 `SeatInit.attributes.gender` 讀取各座位性別，維持開局與重播的確定性。
- **宣告式對局統計（`statKeys`）**：於 `GameModule.statKeys` 宣告類別統計鍵 `faction` 與 `character`（搭配 `GameClientModule.formatStat` 提供本地化顯示文字），供平台結算報告驗證與跨遊戲個人戰績呈現（`SDK-07`、`PKG-06b`）。
- **遊戲成就（`achievements`）**：於 `GameModule.achievements` 宣告 5 項《霧港》遊戲成就，由平台在對局結束時依結算報告統一累計與解鎖（`SDK-08`）。
- **對局暫存續玩（`resume: 'suspend'`）**：於 `GameModule.resume` 宣告 `'suspend'`，使《霧港》休閒對局支援在所有未離房真人玩家同意（或全員離線超時）後暫存對局，並從個人頁發起續玩房接續遊玩（`SDK-09`）。
- **遊戲專屬聊天快捷短語（`quickPhrases`）**：平台預設短語改為跨遊戲通用中性用語後，《霧港》專屬快捷短語改由遊戲在 `GameModule.quickPhrases` 與 `GameClientModule.quickPhrases` 宣告並於前端 `messages` 提供繁英翻譯（`CHAT-02a`）。
- **自動略過開關與時間銀行上限（`supportsAutopass`／`timeBankMs`）**：`GameClientModule` 宣告 `supportsAutopass: true`，讓平台對局工具列顯示「自動略過所有回應」開關（`PKG-06c`）；牌桌元件讀取 `TableProps.timeBankMs` 作為 `TimerRing` 的 `bankTotal`，使時間銀行比例與規則組／平台開局設定一致（`MATCH-43`）。

## 考慮過的替代方案

| 方案 | 不採用的原因 |
|---|---|
| 維持在 Fogport 單一 monorepo 內開發 | 其他遊戲接入時必須依賴遊戲倉庫本身；平台與遊戲無法獨立進行版本演進與 CI 驗證 |
| 直接將 SDK 原始碼複製進 `packages/` | 容易與 `game-platform` 的實際契約產生落差，且需手動維護 `@platform/ui-kit` 與 `globalThis.__platformShared` 的一致對應 |
| 等待 GitHub Packages 正式發佈後才拆分 | 會使分拆與契約對齊受阻於外部 registry 發佈流程，且無法在離線環境重現 `pnpm install` 與建置 |

## 後果

- Fogport 成為只包含遊戲內容、純函式規則、電腦策略、牌桌 UI 與套件打包的純遊戲倉庫，不再維護伺服器、資料庫、平台 E2E 與平台部署設定。
- 本倉庫與 `game-platform` 之間只透過 `SDK_VERSION = 6` 的套件合約與 `dist/games/fogport/` 建置產物耦合；平台日後升級 `SDK_VERSION` 時，本倉庫需更新 `@cxyfer/platform-*` 依賴並重新建置遊戲套件。
- 離線固定階段需在倉庫內保留 `vendor/*.tgz`；待 GitHub Packages 發佈完成並移除 `pnpm.overrides` 後即可清除 `vendor/`。
- `README.md`、`docs/DECISIONS.md`、`docs/games/fogport/*` 與 `docs/design/ART.md` 中指涉舊目錄 `games/fogport/` 或平台規格的連結與說明隨本次調整一併更新或標註來源。
