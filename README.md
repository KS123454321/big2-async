# ♠️ 非即時雙人大老二 (Async Big Two)

純前端靜態架構（HTML / CSS / JS）搭配 Supabase 免費方案（PostgreSQL + Realtime + Edge Functions），支援隨時關閉網頁、離線 Web Push 喚醒、斷線重連補漏與防作弊手牌隔離。

---

## 🚀 完整部署步驟指南

### 第一步：建立免費的 Supabase 專案與資料庫
1. 前往 [Supabase](https://supabase.com/) 註冊並點擊 **New Project** 建立一個免費專案（選擇離你最近的區域，例如 `Northeast Asia (Tokyo)` 或 `Southeast Asia (Singapore)`）。
2. 專案建立完成後，點選左側選單的 **SQL Editor** -> **New query**。
3. 依序將本專案中的三個 SQL 檔案內容貼上並點擊 **Run** 執行：
   1. `supabase/migrations/01_schema.sql`（建立資料表與開啟 Realtime）
   2. `supabase/migrations/02_rls.sql`（鎖死手牌資料表防作弊權限）
   3. `supabase/migrations/03_rpc_game.sql`（建立發牌、牌型判定、出牌、投降與結算引擎）

### 第二步：取得前端連線金鑰
1. 在 Supabase 後台點選左下角 **Project Settings (齒輪圖示)** -> **API**。
2. 複製 **Project URL** 與 **anon public** 金鑰。
3. 打開本專案的 `js/config.js`，將這兩個值填入 `SUPABASE_URL` 與 `SUPABASE_ANON_KEY`。

### 第三步：設定免費的離線推播 (Web Push)
若希望關閉網頁後，對手出牌時手機或電腦仍能跳出通知：
1. 在本機終端機執行以下指令產生一組免費的 VAPID 金鑰對（需安裝 Node.js）：
   ```bash
   npx web-push generate-vapid-keys
   ```
2. 將產生的 **Public Key** 貼入 `js/config.js` 的 `VAPID_PUBLIC_KEY`。
3. 安裝並登入 [Supabase CLI](https://supabase.com/docs/guides/cli)，將 VAPID 金鑰存入 Supabase 機密變數並部署推播函式：
   ```bash
   supabase login
   supabase link --project-ref 你的專案ID
   supabase secrets set VAPID_PUBLIC_KEY="你的公鑰" VAPID_PRIVATE_KEY="你的私鑰" VAPID_SUBJECT="mailto:你的信箱@example.com"
   supabase functions deploy send-push
   ```

### 第四步：部署到 GitHub Pages
1. 在 GitHub 建立一個新的公開倉庫（例如 `big2-async`），將本專案所有檔案推送上去。
2. 進入倉庫的 **Settings** -> **Pages**。
3. 在 **Build and deployment** 的 **Source** 選擇 `Deploy from a branch`，Branch 選擇 `main` 與 `/ (root)`，點擊 **Save**。
4. 等待約 1 分鐘，頁面上方即會出現你的專屬網址（`https://你的帳號.github.io/big2-async/`），打開即可開始對戰！

---

## 📊 Supabase 免費額度控管說明
本架構已針對免費方案（500MB 資料庫、5GB 流量、200 萬則 Realtime 訊息）進行深度最佳化：
* **極輕量安全網輪詢**：每 10 秒僅在分頁開啟於前景時檢查 `move_number`，若無新動作後端僅回傳 `< 50 Bytes` 的 JSON，連續掛機 24 小時消耗不到 `0.5 MB` 流量。
* **背景自動休眠**：當玩家切到其他分頁或關閉網頁時，自動停止輪詢與 WebSocket 連線，零閒置消耗；切回網頁瞬間立即向伺服器拉取最新快照。