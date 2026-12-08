import { store } from '../store.js';
import { rpc } from '../supabaseClient.js';

export function initLobby({ onEnterGame, showToast }) {
  const btnCreate = document.getElementById('btn-create-room');
  const btnJoin = document.getElementById('btn-join-room');
  const inputCode = document.getElementById('input-room-code');
  const btnRefresh = document.getElementById('btn-refresh-lobby');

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
}

export async function loadMyGames(onEnterGame, showToast) {
  const container = document.getElementById('games-list');
  try {
    const games = await rpc('get_my_games', {
      p_player_id: store.profile.id,
      p_token: store.profile.secret_token
    });

    if (!games || games.length === 0) {
      container.innerHTML = `<div class="empty-state">目前沒有牌局，點擊上方「建立新牌局」開始對戰！</div>`;
      return;
    }

    container.innerHTML = '';
    games.forEach((g) => {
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
          <span style="font-weight:700; letter-spacing:1px;">房號 ${g.room_code}</span>
          <span class="turn-pill ${pillClass}">${statusLabel}</span>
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
      card.addEventListener('click', () => onEnterGame(g.id));
      container.appendChild(card);
    });
  } catch (err) {
    if (showToast) showToast('載入牌局失敗：' + err.message);
  }
}