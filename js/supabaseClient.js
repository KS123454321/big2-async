import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { CONFIG } from './config.js';
import { store } from './store.js';

export const supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);

export async function rpc(fnName, params = {}) {
  const { data, error } = await supabase.rpc(fnName, params);
  if (error) {
    console.error(`RPC [${fnName}] error:`, error);
    throw new Error(error.message || '伺服器請求失敗');
  }
  return data;
}

export async function syncProfileToServer(pushSubscription = null) {
  const p = store.profile;
  return rpc('upsert_player', {
    p_id: p.id,
    p_token: p.secret_token,
    p_display_name: p.display_name,
    p_avatar_icon: p.avatar_icon,
    p_theme_color: p.theme_color,
    p_push_sub: pushSubscription
  });
}

// 觸發 Edge Function 發送離線 Web Push 通知
export async function triggerOpponentPush(targetPlayerId, title, body, roomCode) {
  if (!targetPlayerId) return;
  try {
    await supabase.functions.invoke('send-push', {
      body: {
        target_player_id: targetPlayerId,
        title,
        body,
        room_code: roomCode
      }
    });
  } catch (err) {
    console.warn('Push notification skipped:', err);
  }
}