import { store } from './store.js';
import { rpc, syncProfileToServer } from './supabaseClient.js';
import { realtime } from './net/realtime.js';
import { polling } from './net/polling.js';
import { registerServiceWorker, enableWebPush } from './net/push.js';
import { initLobby, loadMyGames } from './ui/lobby.js';
import { initProfileModal } from './ui/profileModal.js';
import { initTable, applySnapshotToTable } from './ui/table.js';
import { initChat, renderChatHistory, appendChatMessage } from './ui/chat.js';
import { aiGame } from './core/ai.js';

function showToast(msg) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function switchView(viewName) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`).classList.add('active');
}

async function enterLobby() {
  aiGame.active = false;
  realtime.unsubscribe();
  polling.stop();
  store.resetTableState(null);
  document.getElementById('chat-toast-bubble').classList.add('hidden');
  document.getElementById('chat-drawer').classList.add('hidden');
  document.getElementById('history-modal').classList.add('hidden');
  switchView('lobby');
  await loadMyGames(enterGame, showToast);
}

function startAIGame() {
  realtime.unsubscribe();
  polling.stop();
  aiGame.active = true;
  aiGame.reset();
  store.resetTableState('local-ai');
  switchView('table');

  const badge = document.getElementById('conn-badge');
  badge.textContent = '● 單機 AI';
  badge.className = 'conn-badge online';

  const snap = aiGame.getSnapshot();
  applySnapshotToTable(snap);
  renderChatHistory(snap.messages);

  if (snap.game.current_turn === aiGame.aiProfile.id) {
    setTimeout(() => {
      if (aiGame.active) applySnapshotToTable(aiGame.executeAITurn());
    }, 650);
  }
}

async function enterGame(gameId) {
  aiGame.active = false;
  store.resetTableState(gameId);
  switchView('table');

  // 1. 取得完整初始快照 (包含私密手牌、歷史紀錄、聊天紀錄、結算牌堆)
  try {
    const snapshot = await rpc('sync_game_state', {
      p_game_id: gameId,
      p_player_id: store.profile.id,
      p_token: store.profile.secret_token,
      p_last_seen_move: -1
    });
    applySnapshotToTable(snapshot);
    renderChatHistory(snapshot.messages);
  } catch (err) {
    showToast('進入牌局失敗：' + err.message);
    return enterLobby();
  }

  // 2. 第一層：啟動 Supabase Realtime WebSocket 訂閱
  realtime.subscribeGame(gameId, {
    onGameChange: () => {
      polling.tick(true);
    },
    onChatMessage: (msg) => {
      appendChatMessage(msg, true);
    },
    onStatusChange: (isOnline) => {
      const badge = document.getElementById('conn-badge');
      badge.textContent = isOnline ? '● 即時' : '● 輪詢中';
      badge.className = `conn-badge ${isOnline ? 'online' : 'polling'}`;
    }
  });

  // 3. 第二層：啟動 10 秒安全網輪詢
  polling.start((snapshot) => {
    applySnapshotToTable(snapshot);
  });
}

async function bootstrap() {
  registerServiceWorker();
  initProfileModal(showToast);
  initLobby({ onEnterGame: enterGame, onStartAI: startAIGame, showToast });
  initTable({ onBackLobby: enterLobby, onSwitchGame: enterGame, showToast });
  initChat(showToast);

  document.getElementById('btn-home').addEventListener('click', enterLobby);

  // 開啟離線推播按鈕
  document.getElementById('btn-enable-push').addEventListener('click', async () => {
    try {
      await enableWebPush();
      showToast('🔔 已成功開啟離線推播通知！');
    } catch (err) {
      showToast(err.message);
    }
  });

  // 視窗切回前景時，立即補齊遺漏動作
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (aiGame.active) return;
      if (store.currentGameId) {
        polling.tick(true);
      } else {
        loadMyGames(enterGame, showToast);
      }
    }
  });

  // 向後端確認/建立玩家資料
  try {
    await syncProfileToServer();
  } catch (err) {
    showToast('無法連線至資料庫，請檢查 js/config.js 設定');
  }

  // 檢查網址是否帶有 ?room=XXXXXX 邀請碼或推播點擊跳轉
  const urlParams = new URLSearchParams(window.location.search);
  const roomCode = urlParams.get('room');
  if (roomCode) {
    window.history.replaceState({}, '', window.location.pathname);
    try {
      const res = await rpc('join_game', {
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token,
        p_room_code: roomCode
      });
      return enterGame(res.game_id);
    } catch (err) {
      showToast('加入房間失敗：' + err.message);
    }
  }

  await enterLobby();
}

bootstrap();