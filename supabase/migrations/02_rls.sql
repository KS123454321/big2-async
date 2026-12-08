-- 啟用所有資料表的 Row Level Security (RLS)
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_hands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_messages ENABLE ROW LEVEL SECURITY;

-- 1. players 表：允許讀取公開資料(名稱、圖示、顏色)，禁止直接寫入 (一律透過 RPC 驗證 token)
CREATE POLICY "Public profiles are viewable by everyone"
ON public.players FOR SELECT
USING (true);

-- 2. games 表：允許讀取對局狀態 (供 Realtime 推送與大廳查詢)，禁止直接寫入
CREATE POLICY "Games are viewable by everyone"
ON public.games FOR SELECT
USING (true);

-- 3. game_hands 表：完全禁止任何直接存取！唯有 SECURITY DEFINER 的 RPC 可讀寫
-- (不建立任何 ALLOW 策略即代表預設全數拒絕)

-- 4. game_moves 表：允許讀取動作歷史
CREATE POLICY "Game moves are viewable by everyone"
ON public.game_moves FOR SELECT
USING (true);

-- 5. game_messages 表：允許讀取聊天紀錄，禁止直接寫入 (透過 RPC 驗證身份寫入)
CREATE POLICY "Game messages are viewable by everyone"
ON public.game_messages FOR SELECT
USING (true);