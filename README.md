# 霧港 Fogport

《霧港》（Fogport）是一款架空 1930 年代港都諜報主題的原創隱藏陣營桌遊，支援 3–9 人、兩套規則組（輕快、經典）、三種強度的電腦玩家，並提供繁體中文與英文介面。

本倉庫是專注於《霧港》遊戲本體的**獨立遊戲倉庫**，目標運行平台為 **DDDDD**（`game-platform` 獨立平台倉庫，目前對應 `SDK_VERSION = 6`）。建置後輸出標準遊戲套件至 `dist/games/fogport/`，再交由 `game-platform` 載入執行；帳號、房間、配對、計時、積分、重播與成就等平台功能已抽離至 `game-platform` 維護（見 [ADR-0007](docs/adr/0007-extract-to-game-platform.md)）。

實作過程中的設計判斷與全電腦模擬的勝率分析記在 [docs/DECISIONS.md](docs/DECISIONS.md)。

## 快速開始與常用指令

需要 Node.js 22 以上（開發用 24）與 pnpm 10。

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build        # 產出 dist/games/fogport/
```

常用指令：

| 指令 | 用途 |
|---|---|
| `pnpm install` | 安裝相依套件（目前透過 `vendor/*.tgz` 離線鎖定平台 SDK，見下方說明） |
| `pnpm typecheck` | TypeScript strict 全專案型別檢查（`tsc -p tsconfig.json`） |
| `pnpm test` | 執行 `packages/**` 的單元與整合測試（規則、確定性與隱藏資訊 fuzz、電腦策略、i18n 對等、美術資產） |
| `pnpm build` | 建置 `@fogport/bundle` 並透過 `scripts/collect-games.mjs` 收集遊戲套件至 `dist/games/fogport/` |
| `pnpm build:games` | `pnpm build` 的別名，與 `game-platform` 建置遊戲套件的指令慣例一致 |
| `pnpm sim` | 執行電腦對電腦大量模擬（`tsx packages/bots/scripts/sim.ts`），可輸出報告至 [docs/reports/sim.md](docs/reports/sim.md) |
| `pnpm gen-doc` | 從 `@fogport/content` 內容資料重新產生 [docs/games/fogport/CONTENT.md](docs/games/fogport/CONTENT.md) |

## 整合至 `game-platform`

`pnpm build`（或 `pnpm build:games`）會將可發佈的遊戲套件收集到 `dist/games/fogport/`（內含 `manifest.json`、`server/` 與 `client/`）。將遊戲接入 `game-platform` 有以下方式：

### 1. 本機指定 `GAMES_DIR`

建置完成後，啟動 `game-platform` 時把 `GAMES_DIR` 指向本倉庫的 `dist/games` 目錄：

```bash
pnpm build
GAMES_DIR=/path/to/Fogport/dist/games pnpm --dir /path/to/game-platform start
```

### 2. Docker 掛載遊戲目錄

將本倉庫建置產出的 `dist/games` 以唯讀方式掛載至 `game-platform` 容器的 `/app/games`（更新遊戲只需重新建置並置換目錄內容後重啟容器）：

```bash
pnpm build
docker run -d -p 3000:3000 -v platform-data:/data -v "$PWD/dist/games:/app/games:ro" \
  -e PUBLIC_ORIGIN=https://ddddd.app -e PLATFORM_NAME=DDDDD -e SEED_ENCRYPTION_KEY=<64 位 hex> game-platform
```

### 3. 衍生 Docker image

在 `game-platform` 基礎 image 之上疊加遊戲套件，產出包含《霧港》的可部署 image：

```dockerfile
FROM game-platform
COPY dist/games/ /app/games/
```

整合注意事項：

- `game-platform` 啟動時會驗證每個遊戲套件：`manifest.json` 的 `format` 必須等於平台支援的 `SDK_VERSION`（目前為 `6`），且目錄名稱必須與遊戲 `id`（`fogport`）一致；不合格的套件會被跳過並記錄錯誤。
- 遊戲套件與平台在同一個 Node.js 行程內執行並擁有相同權限，只應部署自行建置或受信任來源的套件。
- 前端共用模組（`react`、`react-dom`、`react/jsx-runtime`、`@platform/ui-kit`）由平台於執行期透過 `globalThis.__platformShared` 單份供應，遊戲前端建置時不會重複打包。

## SDK 套件消費與離線相依（`PKG-06a`）

依 `game-platform` 的 `PKG-06a` 規格，平台開發與建置套件以 GitHub Packages 允許的範圍發佈為 `@cxyfer/platform-game-sdk`、`@cxyfer/platform-ui-kit` 與 `@cxyfer/platform-game-build`（目前版本 `^6.0.1`）。

- **npm alias 消費**：`packages/{rules,bots,client,bundle}/package.json` 透過別名宣告相依（例如 `"@platform/game-sdk": "npm:@cxyfer/platform-game-sdk@^6.0.1"`），讓程式碼內的 `import ... from '@platform/...'` 與平台執行期共用模組名稱維持一致。
- **目前離線固定方式**：在三個套件正式發佈至 GitHub Packages 前，本倉庫將預先打包的 tarball 存放在 `vendor/`（`cxyfer-platform-{game-sdk,ui-kit,game-build}-6.0.1.tgz`），並透過根目錄 `package.json` 的 `pnpm.overrides` 將 `@platform/*` 與 `@cxyfer/platform-*` 導向 `./vendor/*.tgz`，以支援無網路的 `pnpm install`。
- **切換至 GitHub Packages**：根目錄 `.npmrc` 已設定 `@cxyfer:registry=https://npm.pkg.github.com`。待套件正式發佈至 GitHub Packages 後，只需移除根目錄 `package.json` 的 `pnpm.overrides` 並重新執行 `pnpm install`，即可無縫改由 registry 安裝。

## 專案結構

```text
packages/
  content/           卡牌、人物、身分表與繁英雙語文字（資料驅動）
  rules/             純函式規則引擎（實作 SDK v6 GameModule）
  bots/              初級／中級／高級電腦策略與對局模擬器（sim）
  client/            牌桌 UI、卡面與肖像向量資產、規則說明（實作 GameClientModule）
  bundle/            遊戲套件的伺服器／前端入口與建置腳本（輸出 packages/bundle/dist/fogport/）
scripts/
  collect-games.mjs  將 packages/bundle/dist/<id>/ 收集至 dist/games/<id>/
vendor/              離線固定的 @cxyfer/platform-* SDK v6 tarball
docs/                規則系統、內容表、引擎設計、美術設計、決策紀錄與 ADR
```

## 文件

| 文件 | 內容 |
|---|---|
| [docs/games/fogport/RULES.md](docs/games/fogport/RULES.md) | 《霧港》規則系統與兩套規則組 |
| [docs/games/fogport/CONTENT.md](docs/games/fogport/CONTENT.md) | 卡牌、人物、身分表與待核對清單（由資料產生） |
| [docs/games/fogport/ENGINE_DESIGN.md](docs/games/fogport/ENGINE_DESIGN.md) | 規則引擎擴充設計與介面規格 |
| [docs/design/ART.md](docs/design/ART.md) | 美術方向與設計系統 |
| [docs/adr/0007-extract-to-game-platform.md](docs/adr/0007-extract-to-game-platform.md) | 抽離平台至 `game-platform` 與對齊 SDK v6 的架構決策 |
| [docs/adr/](docs/adr/) | 架構決策紀錄（ADR-0004、ADR-0006、ADR-0007） |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 實作期間的決策、待複核事項與平衡觀察 |
| [docs/reports/sim.md](docs/reports/sim.md) | 電腦對戰模擬報告 |

> 平台需求與規格文件（`PRD.md`、`platform/SPEC.md`、`platform/API.md`、`sdk/GAME_MODULE.md` 與平台層 ADR `0001`–`0003`、`0005`）已隨平台抽離遷往 `game-platform` 倉庫維護。
