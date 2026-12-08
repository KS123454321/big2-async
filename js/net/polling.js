import { CONFIG } from '../config.js';
import { store } from '../store.js';
import { rpc } from '../supabaseClient.js';

class PollingManager {
  constructor() {
    this.timer = null;
    this.onSnapshotUpdate = null;
  }

  start(onSnapshotUpdate) {
    this.stop();
    this.onSnapshotUpdate = onSnapshotUpdate;
    this.timer = setInterval(() => this.tick(), CONFIG.POLLING_INTERVAL_MS);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(forceFull = false) {
    if (!store.currentGameId) return;
    // 分頁在背景隱藏時暫停輪詢，節省免費額度；切回前景時會立即觸發一次
    if (!forceFull && document.visibilityState === 'hidden') return;

    try {
      const res = await rpc('sync_game_state', {
        p_game_id: store.currentGameId,
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token,
        p_last_seen_move: forceFull ? -1 : store.lastSeenMoveNumber
      });

      if (res && res.has_update && this.onSnapshotUpdate) {
        this.onSnapshotUpdate(res);
      }
    } catch (err) {
      console.warn('Polling sync warning:', err.message);
    }
  }
}

export const polling = new PollingManager();