# 霧港 Fogport

平台正式名稱是 **DDDDD**（`ddddd.app`，讀作 Five D；五個 D 是 Deal · Draw · Deduce · Decide · Duel），《霧港》放在 `ddddd.app/fogport`。平台名稱由 `PLATFORM_NAME` 設定，repo、套件與 Docker 名稱沿用開發代號 fogport（D-PLAT-36、D-OPS-03）。

伺服器權威的瀏覽器桌遊平台，提供訪客／會員登入、房間與快速配對、人機對戰、觀戰、聊天、賽後重播、積分與排行榜。第一款遊戲是原創的隱藏陣營情報傳遞遊戲《霧港》（1930 年代港都諜報），支援 3–9 人、兩套規則組（輕快、經典）、三種強度的電腦玩家，介面有繁體中文與英文。

實作過程中的所有判斷記在 [docs/DECISIONS.md](docs/DECISIONS.md)，最後一節「待你複核的觀察」是需要人決定的平衡問題。

## 快速開始（開發）

需要 Node.js 22 以上（開發用 24）與 pnpm 10。

```bash
pnpm install
pnpm dev          # 伺服器 http://localhost:3000 ＋ Vite http://localhost:5173（開這個）
```

開發環境不需要任何設定：資料庫是 `./apps/server/data/fogport.db`（SQLite），seed 金鑰自動產生在 `data/.seed-key`，信件（驗證、重設密碼）印在伺服器 log。要調整設定就把 `.env.example` 複製成 `.env`。

常用指令：

| 指令 | 用途 |
|---|---|
| `pnpm test` | 全部單元／整合測試（規則、確定性與隱藏資訊 fuzz、電腦、平台、伺服器、i18n 對等） |
| `pnpm typecheck` | TypeScript strict 檢查 |
| `pnpm build` | 建置前端外殼（`apps/web/dist`）、伺服器（`apps/server/dist`）與遊戲套件（收集到 `dist/games`） |
| `pnpm build:games` | 只建置遊戲套件（`games/*/bundle`），收集到 `dist/games` |
| `pnpm start` | 執行建置後的伺服器（同時提供前端，從 `dist/games` 載入遊戲） |
| `pnpm sim` | 電腦對電腦大量模擬，輸出勝率報告（[docs/reports/sim.md](docs/reports/sim.md)） |
| `pnpm e2e` | 瀏覽器端到端測試（Playwright；需要先 `pnpm build`） |

## 部署

平台和遊戲分開發佈（[ADR-0005](docs/adr/0005-separate-platform-and-game-packages.md)）：平台的 image 不含任何遊戲，啟動時從 `GAMES_DIR`（image 內是 `/app/games`）載入遊戲套件。前端與 API 同源。

Dockerfile 有兩個 target：

| target | 內容 | 用途 |
|---|---|---|
| `bundled`（預設） | 平台＋這個 repo 內的所有遊戲 | 一個 image 就能跑；compose 預設用這個 |
| `platform` | 只有平台 | 遊戲另外部署：掛載遊戲目錄，或疊一層衍生 image |

先把必要設定寫進 `.env`（compose 會自動讀取，之後的 `logs`、`exec` 等指令也需要它）：

```bash
cp .env.example .env
# 至少設定：
#   PUBLIC_ORIGIN=https://ddddd.app
#   PLATFORM_NAME=DDDDD                                  ← 測試站可以用別的名字，例如 DDDDD Dev
#   SEED_ENCRYPTION_KEY=<openssl rand -hex 32 的輸出>   ← 務必保存：遺失後舊對局無法重播
#   POSTGRES_PASSWORD=<…>                               ← 只有 Postgres 版需要

docker compose up -d --build                                   # SQLite（資料在 fogport-data volume）
docker compose -f docker-compose.postgres.yml up -d --build    # Postgres
```

`.env` 裡的 `NODE_ENV`、`DATABASE_URL`、`DATA_DIR`、`WEB_DIST`、`GAMES_DIR` 會被 compose 檔覆寫，不必修改。

### 平台與遊戲分開部署

遊戲套件是一個目錄（`manifest.json`＋`server/`＋`client/`，格式見 [GAME_MODULE §9](docs/sdk/GAME_MODULE.md)）。更新遊戲不必重建平台，有兩種做法：

```bash
# 建置平台 image（不含遊戲）
docker build --target platform -t fogport-platform .

# 做法一：掛載遊戲目錄。更新遊戲＝換掉目錄內容後重啟 container
pnpm build:games                       # 輸出到 dist/games/<id>/
docker run -d -p 3000:3000 -v fogport-data:/data -v "$PWD/dist/games:/app/games:ro" \
  -e PUBLIC_ORIGIN=https://ddddd.app -e PLATFORM_NAME=DDDDD -e SEED_ENCRYPTION_KEY=<64 位 hex> fogport-platform
# 不要直接用 --env-file .env：.env.example 裡的 NODE_ENV、DATA_DIR 是開發用值，會蓋掉 image 的設定

# 做法二：在平台 image 上疊一層只放遊戲套件的 image
#   FROM fogport-platform
#   COPY dist/games/ /app/games/
```

- 平台啟動時檢查每個套件：`format` 必須等於平台支援的版本，目錄名稱必須等於遊戲 id。不合格的套件會被跳過並記在 log（`game package skipped`），其他遊戲照常上架。
- 遊戲套件和平台跑在同一個行程、權限相同，只能放自己建置或信任的套件。
- 拿掉遊戲的舊規則版本後，用那個版本開局、還沒結束的對局會在重啟時暫停（D-PLAT-10）。

### 網域

平台只用一個網域（`PUBLIC_ORIGIN`），每款遊戲在 `/<gameId>`。遊戲子網域只是別名：伺服器收到 `fogport.ddddd.app` 的請求會 301 轉到 `https://ddddd.app/fogport`（D-OPS-03），所以登入狀態、OAuth callback 都只需要設定主網域。反向代理要把子網域也轉給平台，並保留 `Host`（或送 `X-Forwarded-Host` 且設 `TRUST_PROXY=true`）。Caddy 的例子：

```
ddddd.app, fogport.ddddd.app {
  reverse_proxy 127.0.0.1:3000
}
```

之後新增遊戲時，在 DNS 和憑證加上 `<gameId>.ddddd.app` 就有對應的別名；不需要別名也可以完全不設定子網域。

### 其他

- 放在反向代理（TLS）後面時設 `TRUST_PROXY=true`，並把 WebSocket（`/ws`）一起轉發。`PUBLIC_ORIGIN` 必須是使用者看到的網址：Origin 檢查、cookie 的 Secure 屬性、OAuth callback、信件連結都以它為準。
- OAuth callback：`<PUBLIC_ORIGIN>/api/auth/oauth/google/callback`、`<PUBLIC_ORIGIN>/api/auth/oauth/discord/callback`。沒設定的提供者不會顯示。
- production 沒有 SMTP 時停用 Email 註冊與重設密碼（仍可用 OAuth）。
- 管理員：在 `ADMIN_EMAILS` 列出 Email，驗證後自動成為管理員，可使用 `/admin`。
- 健康檢查 `GET /healthz`；log 是一行一個 JSON。`SIGTERM` 會停止接收新指令、寫入快照後結束（compose 預留 30 秒）。重啟後進行中的對局會從快照＋指令日誌恢復。

### 備份

seed 金鑰（`SEED_ENCRYPTION_KEY`）要和資料庫一起備份。

```bash
# SQLite 線上備份（不需停機；WAL 模式下安全）
docker compose exec fogport node -e "const D=require('/app/server/node_modules/better-sqlite3');new D('/data/fogport.db').backup('/data/backup-'+Date.now()+'.db').then(()=>console.log('ok'))"
docker compose cp fogport:/data/backup-<時間>.db ./

# Postgres
docker compose -f docker-compose.postgres.yml exec db pg_dump -U fogport -Fc fogport > fogport-$(date +%F).dump
```

## 專案結構

```text
apps/
  server/            Hono HTTP＋WebSocket、OAuth、寄信、電腦 worker pool、遊戲載入器、esbuild 打包
  web/               React 前端外殼：大廳、房間、對局外殼、重播、排行榜、個人頁、管理
packages/
  game-sdk/          平台與遊戲之間的合約（GameModule、Viewer、亂數、遊戲套件格式、不變式檢查工具）
  game-build/        把一款遊戲建置成遊戲套件（buildGamePackage）
  protocol/          HTTP／WebSocket 訊息的 zod schema 與型別
  platform-core/     對局 actor、房間與配對、身分、積分、紀錄、資料庫 migration
  ui-kit/            設計 token、共用元件、GameClientModule 介面
games/fogport/
  content/           卡牌、人物、身分表與兩種語系的文字（資料驅動）
  rules/             純函式規則引擎（GameModule 實作）
  bots/              初級／中級／高級電腦策略與模擬器
  client/            牌桌 UI、卡面與肖像向量資產、規則說明
  bundle/            遊戲套件的入口與建置腳本（輸出 dist/fogport/）
```

遊戲只透過 `GameModule`（伺服器與重播）與 `GameClientModule`（畫面）兩個介面接觸平台。平台的建置產物不含任何遊戲：遊戲各自建置成遊戲套件，平台啟動時載入（ADR-0005）。開發時（`pnpm dev`）平台直接引用 workspace 內的遊戲原始碼，不必先建置。第二款遊戲照同樣結構放在 `games/<id>/`，加一個 `bundle/` 即可。

## 文件

| 文件 | 內容 |
|---|---|
| [docs/PRD.md](docs/PRD.md) | 產品目標、範圍、階段 |
| [docs/platform/SPEC.md](docs/platform/SPEC.md) | 平台規格：帳號、房間、對局執行、計時、積分、紀錄、安全 |
| [docs/platform/API.md](docs/platform/API.md) | HTTP 與 WebSocket API 索引 |
| [docs/sdk/GAME_MODULE.md](docs/sdk/GAME_MODULE.md) | 平台與遊戲之間的合約 |
| [docs/games/fogport/RULES.md](docs/games/fogport/RULES.md) | 《霧港》規則系統與兩套規則組 |
| [docs/games/fogport/CONTENT.md](docs/games/fogport/CONTENT.md) | 卡牌、人物、身分表（由資料產生） |
| [docs/design/ART.md](docs/design/ART.md) | 美術方向與設計系統 |
| [docs/adr/](docs/adr/) | 架構決策紀錄 |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 實作期間的決策與待複核事項 |
| [docs/reports/sim.md](docs/reports/sim.md) | 電腦對戰模擬報告 |
