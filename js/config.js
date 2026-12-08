// 請在建立 Supabase 專案後，將以下三個值替換為你自己的設定
export const CONFIG = {
  SUPABASE_URL: 'https://ihxxffxgemanwybuoivq.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImloeHhmZnhnZW1hbnd5YnVvaXZxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2MTE4MjMsImV4cCI6MjExMjE4NzgyM30.H1BpvSW03Ta9sTgvqAOwtzK8TR8GvTcNwNiaCrVH_nM',
  // Web Push VAPID 公鑰 (於部署教學中產生)
  VAPID_PUBLIC_KEY: 'YOUR_VAPID_PUBLIC_KEY',
  // 第二層安全網輪詢間隔 (毫秒) - 10 秒兼顧即時性與免費額度
  POLLING_INTERVAL_MS: 10000
};