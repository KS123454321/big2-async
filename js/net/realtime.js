import { supabase } from '../supabaseClient.js';

class RealtimeManager {
  constructor() {
    this.channel = null;
    this.statusCallback = null;
  }

  subscribeGame(gameId, { onGameChange, onChatMessage, onStatusChange }) {
    this.unsubscribe();
    this.statusCallback = onStatusChange;

    this.channel = supabase
      .channel(`room:${gameId}`)
      // 1. 監聽資料庫 games 表狀態更新 (出牌、Pass、準備、投降)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
        (payload) => {
          if (onGameChange) onGameChange(payload.new);
        }
      )
      // 2. 監聽 Realtime Broadcast 即時聊天訊息
      .on('broadcast', { event: 'chat' }, ({ payload }) => {
        if (onChatMessage) onChatMessage(payload);
      })
      .subscribe((status) => {
        if (this.statusCallback) {
          this.statusCallback(status === 'SUBSCRIBED');
        }
      });
  }

  broadcastChat(messageObj) {
    if (!this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'chat',
      payload: messageObj
    });
  }

  unsubscribe() {
    if (this.channel) {
      supabase.removeChannel(this.channel);
      this.channel = null;
    }
  }
}

export const realtime = new RealtimeManager();