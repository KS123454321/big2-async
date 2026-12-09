import { store } from '../store.js';
import { rpc, triggerOpponentPush } from '../supabaseClient.js';

let cachedGames = [];
const selectedGameIds = new Set();

export function initLobby({ onEnterGame, onStartAI, showToast }) {
  const btnCreate = document.getElementById('btn-create-room');
  const btnStartAI = document.getElementById('btn-start-ai');
  const btnJoin = document.getElementById('btn-join-room');
  const inputCode = document.getElementById('input-room-code');
  const btnRefresh = document.getElementById('btn-refresh-lobby');
  const chkSelectAll = document.getElementById('chk-select-all');
  const btnBatchRemove = document.getElementById('btn-batch-remove');

  btnCreate.addEventListener('click', async () => {
    try {
      btnCreate.disabled = true;
      const res = await rpc('create_game', {
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token
      });
      onEnterGame(res.game_id);
    } catch (err) {
      showToast(err.message);
    } finally {
      btnCreate.disabled = false;
    }
  });

  btnStartAI.addEventListener('click', () => {
    onStartAI();
  });

  btnJoin.addEventListener('click', async () => {
    const code = inputCode.value.trim().toUpperCase();
    if (code.length !== 6) return showToast('請輸入 6 碼房間號');
    try {
      btnJoin.disabled = true;
      const res = await rpc('join_game', {
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token,
        p_room_code: code
      });
      inputCode.value = '';
      onEnterGame(res.game_id);
    } catch (err) {
      showToast(err.message);
    } finally {
      btnJoin.disabled = false;
    }
  });

  btnRefresh.addEventListener('click', () => loadMyGames(onEnterGame, showToast));

  chkSelectAll.addEventListener('change', () => {
    selectedGameIds.clear();
    if (chkSelectAll.checked) {
      cachedGames.forEach((g) => selectedGameIds.add(g.id));
    }
    document.querySelectorAll('.game-checkbox').forEach((cb) => {
      cb.checked = chkSelectAll.checked;
    });
    updateBatchButtonUI();
  });

  btnBatchRemove.addEventListener('click', async () => {
    const ids = Array.from(selectedGameIds);
    if (ids.length === 0) return;
    await handleRemoveGames(ids, onEnterGame, showToast);
  });
}

function updateBatchButtonUI() {
  const btnBatch = document.getElementById('btn-batch-remove');
  const countSpan = document.getElementById('selected-count');
  const chkAll = document.getElementById('chk-select-all');

  countSpan.textContent = selectedGameIds.size;
  btnBatch.classList.toggle('hidden', selectedGameIds.size === 0);
  chkAll.checked = cachedGames.length > 0 && selectedGameIds.size === cachedGames.length;
}

async function handleRemoveGames(gameIds, onEnterGame, showToast) {
  const targetGames = cachedGames.filter((g) => gameIds.includes(g.id));
  const hasPlaying = targetGames.some((g) => g.status === 'playing');

  if (hasPlaying) {
    const ok = confirm('選取的牌局中包含「進行中」的對局，移除將會直接判定你【投降】並結束該局！\n\n確定要投降並移除嗎？');
    if (!ok) return;
  } else {
    const ok = confirm(`確定要從清單中移除這 ${gameIds.length} 筆牌局紀錄嗎？`);
    if (!ok) return;
  }

  try {
    const res = await rpc('remove_games', {
      p_player_id: store.profile.id,
      p_token: store.profile.secret_token,
      p_game_ids: gameIds,
      p_surrender_active: true
    });

    if (res && Array.isArray(res.notified_opponents)) {
      res.notified_opponents.forEach((oppId) => {
        triggerOpponentPush(
          oppId,
          '對手已投降，你獲勝了！',
          `${store.profile.display_name} 投降並結束了牌局。`,
          ''
        );
      });
    }

    selectedGameIds.clear();
    updateBatchButtonUI();
    showToast('已成功移除牌局');
    await loadMyGames(onEnterGame, showToast);
  } catch (err) {
    showToast('移除失敗：' + err.message);
  }
}

export async function loadMyGames(onEnterGame, showToast) {
  const container = document.getElementById('games-list');
  const wrapSelectAll = document.getElementById('wrap-select-all');

  try {
    const games = await rpc('get_my_games', {
      p_player_id: store.profile.id,
      p_token: store.profile.secret_token
    });

    cachedGames = games || [];
    selectedGameIds.clear();
    updateBatchButtonUI();

    if (cachedGames.length === 0) {
      wrapSelectAll.classList.add('hidden');
      container.innerHTML = `<div class="empty-state">目前沒有牌局，點擊上方「建立新牌局」或「單人 AI 對戰」開始！</div>`;
      return;
    }

    wrapSelectAll.classList.remove('hidden');
    container.innerHTML = '';

    cachedGames.forEach((g) => {
      const amP1 = g.player1_id === store.profile.id;
      const opp = amP1 ? g.player2 : g.player1;
      const myCardsCount = amP1 ? g.player1_card_count : g.player2_card_count;
      const oppCardsCount = amP1 ? g.player2_card_count : g.player1_card_count;

      let statusLabel = '';
      let pillClass = 'wait-turn';
      let isMyTurn = false;

      if (g.status === 'waiting') {
        statusLabel = opp ? '等待雙方準備' : '等待對手加入';
      } else if (g.status === 'playing') {
        if (g.current_turn === store.profile.id) {
          statusLabel = '🔥 輪到你出牌！';
          pillClass = 'active-turn';
          isMyTurn = true;
        } else {
          statusLabel = '⏳ 等待對手出牌';
        }
      } else {
        const won = g.winner_id === store.profile.id;
        statusLabel = won ? '🏆 你獲勝了' : '💀 對手獲勝';
        pillClass = 'finished-turn';
      }

      const card = document.createElement('div');
      card.className = `game-card${isMyTurn ? ' my-turn' : ''}`;
      card.innerHTML = `
        <div class="game-card-top">
          <div class="game-card-left">
            <input type="checkbox" class="game-checkbox" data-id="${g.id}" />
            <span style="font-weight:700; letter-spacing:1px;">房號 ${g.room_code}</span>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <span class="turn-pill ${pillClass}">${statusLabel}</span>
            <button class="btn-card-del" title="移除此牌局">🗑️</button>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:10px;">
          <span class="avatar-circle" style="background:${opp ? opp.theme_color : '#475569'}">${opp ? opp.avatar_icon : '❓'}</span>
          <div>
            <div style="font-weight:600;">對手：${opp ? opp.display_name : '尚未加入'}</div>
            <div style="font-size:0.82rem; color:var(--text-secondary);">
              ${g.status === 'playing' ? `你剩 ${myCardsCount} 張 · 對手剩 ${oppCardsCount} 張` : '點擊進入牌桌'}
            </div>
          </div>
        </div>
      `;

      // 勾選框事件（阻止冒泡避免進入牌局）
      const chk = card.querySelector('.game-checkbox');
      chk.addEventListener('click', (e) => e.stopPropagation());
      chk.addEventListener('change', () => {
        if (chk.checked) selectedGameIds.add(g.id);
        else selectedGameIds.delete(g.id);
        updateBatchButtonUI();
      });

      // 單筆移除按鈕事件
      const btnDel = card.querySelector('.btn-card-del');
      btnDel.addEventListener('click', async (e) => {
        e.stopPropagation();
        await handleRemoveGames([g.id], onEnterGame, showToast);
      });

      // 點擊卡片進入牌桌
      card.addEventListener('click', () => onEnterGame(g.id));
      container.appendChild(card);
    });
  } catch (err) {
    if (showToast) showToast('載入牌局失敗：' + err.message);
  }
}