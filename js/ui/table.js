import { store } from '../store.js';
import { rpc, triggerOpponentPush } from '../supabaseClient.js';
import { createCardElement, formatPlayType } from '../core/cardRender.js';
import { polling } from '../net/polling.js';
import { aiGame } from '../core/ai.js';
import { formatTimestamp } from './chat.js';

let cachedMoves = [];

export function initTable({ onBackLobby, onSwitchGame, showToast }) {
  document.getElementById('btn-back-lobby').addEventListener('click', onBackLobby);
  document.getElementById('btn-result-lobby').addEventListener('click', onBackLobby);

  // 歷史紀錄彈窗控制
  const historyModal = document.getElementById('history-modal');
  const openHistory = () => {
    renderHistoryList();
    historyModal.classList.remove('hidden');
  };
  document.getElementById('btn-toggle-history').addEventListener('click', openHistory);
  document.getElementById('btn-result-history').addEventListener('click', openHistory);
  document.getElementById('btn-close-history').addEventListener('click', () => {
    historyModal.classList.add('hidden');
  });
  historyModal.addEventListener('click', (e) => {
    if (e.target === historyModal) historyModal.classList.add('hidden');
  });

  // 複製邀請連結
  document.getElementById('btn-copy-invite').addEventListener('click', async () => {
    if (!store.gameState) return;
    if (aiGame.active) return showToast('單人 AI 模式無需邀請連結喔！');
    const url = `${window.location.origin}${window.location.pathname}?room=${store.gameState.room_code}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('已複製邀請連結，快傳給好友吧！');
    } catch (_) {
      showToast(`房間碼：${store.gameState.room_code}`);
    }
  });

  // 準備按鈕
  document.getElementById('btn-toggle-ready').addEventListener('click', async () => {
    try {
      await rpc('toggle_ready', {
        p_game_id: store.currentGameId,
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token
      });
      await polling.tick(true);
    } catch (err) {
      showToast(err.message);
    }
  });

  // 取消選牌
  document.getElementById('btn-clear-selection').addEventListener('click', () => {
    store.selectedCards.clear();
    renderMyHand();
  });

  // 過牌 (Pass)
  document.getElementById('btn-pass').addEventListener('click', async () => {
    if (aiGame.active) {
      try {
        const snap = aiGame.playHumanMove('pass');
        applySnapshotToTable(snap);
        setTimeout(() => {
          if (aiGame.active) applySnapshotToTable(aiGame.executeAITurn());
        }, 550);
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    try {
      const res = await rpc('submit_move', {
        p_game_id: store.currentGameId,
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token,
        p_expected_move_number: store.gameState.move_number,
        p_action: 'pass'
      });
      await polling.tick(true);
      triggerOpponentPush(
        res.notify_player_id,
        '輪到你出牌囉！',
        `${store.profile.display_name} 喊了過牌 (Pass)，現在由你出牌。`,
        store.gameState.room_code
      );
    } catch (err) {
      showToast(err.message);
    }
  });

  // 出牌 (Play)
  document.getElementById('btn-play-cards').addEventListener('click', async () => {
    const cards = Array.from(store.selectedCards);
    if (cards.length === 0) return showToast('請先點選要打出的牌');

    if (aiGame.active) {
      try {
        const snap = aiGame.playHumanMove('play', cards);
        store.selectedCards.clear();
        applySnapshotToTable(snap);
        if (snap.game.status === 'playing') {
          setTimeout(() => {
            if (aiGame.active) applySnapshotToTable(aiGame.executeAITurn());
          }, 550);
        }
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    try {
      const res = await rpc('submit_move', {
        p_game_id: store.currentGameId,
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token,
        p_expected_move_number: store.gameState.move_number,
        p_action: 'play',
        p_cards: cards
      });
      store.selectedCards.clear();
      await polling.tick(true);

      const title = res.status === 'finished' ? '牌局已結束！' : '大老二輪到你了！';
      const body = res.status === 'finished'
        ? `${store.profile.display_name} 出完了最後一張牌！點擊查看戰果。`
        : `${store.profile.display_name} 打出了 ${cards.length} 張牌，輪到你出牌！`;

      triggerOpponentPush(res.notify_player_id, title, body, store.gameState.room_code);
    } catch (err) {
      showToast(err.message);
    }
  });

  // 投降結束
  document.getElementById('btn-surrender').addEventListener('click', async () => {
    if (!confirm('確定要投降並結束本局嗎？將依你目前剩餘手牌計算失分。')) return;

    if (aiGame.active) {
      applySnapshotToTable(aiGame.surrender());
      return;
    }

    try {
      const res = await rpc('surrender_game', {
        p_game_id: store.currentGameId,
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token
      });
      await polling.tick(true);
      triggerOpponentPush(
        res.notify_player_id,
        '對手已投降，你獲勝了！',
        `${store.profile.display_name} 選擇了投降，點擊查看結算或開啟下一局。`,
        store.gameState.room_code
      );
    } catch (err) {
      showToast(err.message);
    }
  });

  // 再來一局 (換下一局)
  document.getElementById('btn-rematch').addEventListener('click', async () => {
    if (aiGame.active) {
      aiGame.reset();
      const snap = aiGame.getSnapshot();
      applySnapshotToTable(snap);
      if (snap.game.current_turn === aiGame.aiProfile.id) {
        setTimeout(() => {
          if (aiGame.active) applySnapshotToTable(aiGame.executeAITurn());
        }, 550);
      }
      return;
    }

    try {
      const res = await rpc('request_rematch', {
        p_old_game_id: store.currentGameId,
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token
      });
      if (res.next_game_id) {
        onSwitchGame(res.next_game_id);
      }
    } catch (err) {
      showToast(err.message);
    }
  });
}

function renderHistoryList() {
  const container = document.getElementById('history-list');
  container.innerHTML = '';

  if (!cachedMoves || cachedMoves.length === 0) {
    container.innerHTML = '<div class="empty-state">目前尚無出牌動作紀錄</div>';
    return;
  }

  cachedMoves.forEach((m, idx) => {
    const actor = store.playersMap[m.player_id];
    const actorName = m.player_id === store.profile.id
      ? `${actor?.display_name || '我'} (你)`
      : (actor?.display_name || '對手');
    const timeStr = formatTimestamp(m.created_at);

    const item = document.createElement('div');
    item.className = 'history-item';

    let actionDesc = '';
    if (m.action_type === 'start') {
      actionDesc = `🎲 開局發牌完成，由 <strong>${actorName}</strong> 持最小牌先出`;
    } else if (m.action_type === 'pass') {
      actionDesc = `⏭️ <strong>${actorName}</strong> 選擇過牌 (Pass)`;
    } else if (m.action_type === 'surrender') {
      actionDesc = `🏳️ <strong>${actorName}</strong> 選擇投降結束牌局`;
    } else if (m.action_type === 'play') {
      actionDesc = `🃏 <strong>${actorName}</strong> 打出【${formatPlayType(m.play_type)}】`;
    }

    item.innerHTML = `
      <div class="history-item-top">
        <div class="history-action-tag"><span class="history-step">#${idx + 1}</span>${actionDesc}</div>
        <span class="history-time">${timeStr}</span>
      </div>
    `;

    if (m.action_type === 'play' && Array.isArray(m.cards) && m.cards.length > 0) {
      const cardsRow = document.createElement('div');
      cardsRow.className = 'cards-row mini-cards';
      m.cards.forEach((c) => cardsRow.appendChild(createCardElement(c)));
      item.appendChild(cardsRow);
    }

    container.appendChild(item);
  });

  container.scrollTop = container.scrollHeight;
}

export function applySnapshotToTable(snapshot) {
  const g = snapshot.game;
  store.gameState = g;
  store.lastSeenMoveNumber = g.move_number;
  if (snapshot.my_cards) store.myCards = snapshot.my_cards;
  if (snapshot.player1) store.playersMap[snapshot.player1.id] = snapshot.player1;
  if (snapshot.player2) store.playersMap[snapshot.player2.id] = snapshot.player2;
  if (Array.isArray(snapshot.moves)) cachedMoves = snapshot.moves;

  // 若歷史紀錄視窗正開著，即時同步刷新
  const historyModal = document.getElementById('history-modal');
  if (historyModal && !historyModal.classList.contains('hidden')) {
    renderHistoryList();
  }

  const amP1 = g.player1_id === store.profile.id;
  const opp = amP1 ? snapshot.player2 : snapshot.player1;
  const oppCardsCount = amP1 ? g.player2_card_count : g.player1_card_count;

  document.getElementById('table-room-code').textContent = g.room_code;
  document.getElementById('btn-copy-invite').classList.toggle('hidden', !!snapshot.is_ai_mode);

  // 渲染對手資訊
  const oppBadge = document.getElementById('opp-badge');
  if (opp) {
    document.getElementById('opp-avatar').textContent = opp.avatar_icon;
    document.getElementById('opp-avatar').style.background = opp.theme_color;
    document.getElementById('opp-name').textContent = opp.display_name;
    document.getElementById('opp-status').textContent = g.status === 'waiting'
      ? (amP1 ? (g.player2_ready ? '已準備' : '未準備') : (g.player1_ready ? '已準備' : '未準備'))
      : (snapshot.is_ai_mode ? '單機智慧 AI' : '對戰中');
    document.getElementById('opp-card-count').textContent = `${oppCardsCount} 張`;
    oppBadge.style.borderColor = opp.theme_color;
  } else {
    document.getElementById('opp-avatar').textContent = '❓';
    document.getElementById('opp-name').textContent = '等待對手加入...';
    document.getElementById('opp-status').textContent = '請分享房間碼';
    document.getElementById('opp-card-count').textContent = '0 張';
  }

  // 控制各面板顯示
  const waitingPanel = document.getElementById('waiting-panel');
  const playArea = document.getElementById('play-area');
  const resultPanel = document.getElementById('result-panel');
  const btnSurrender = document.getElementById('btn-surrender');

  waitingPanel.classList.toggle('hidden', g.status !== 'waiting');
  playArea.classList.toggle('hidden', g.status !== 'playing');
  resultPanel.classList.toggle('hidden', g.status !== 'finished');
  btnSurrender.classList.toggle('hidden', g.status !== 'playing');

  if (g.status === 'waiting') {
    document.getElementById('ready-p1-name').textContent = snapshot.player1?.display_name || '玩家 1';
    document.getElementById('ready-p1-state').textContent = g.player1_ready ? '✅ 已準備' : '⏳ 未準備';
    document.getElementById('ready-p2-name').textContent = snapshot.player2?.display_name || '等待加入';
    document.getElementById('ready-p2-state').textContent = g.player2_ready ? '✅ 已準備' : '⏳ 未準備';

    const myReady = amP1 ? g.player1_ready : g.player2_ready;
    document.getElementById('btn-toggle-ready').textContent = myReady ? '取消準備' : '✅ 準備開局';
  }

  if (g.status === 'playing') {
    const isMyTurn = g.current_turn === store.profile.id;
    const isFreeTurn = g.last_play_by === store.profile.id || !g.last_played_cards || g.last_played_cards.length === 0;

    const banner = document.getElementById('turn-banner');
    banner.textContent = isMyTurn ? (isFreeTurn ? '🔥 輪到你自由出牌！' : '🔥 輪到你跟牌！') : `⏳ 等待 ${opp?.display_name || '對手'} 出牌...`;
    banner.className = `turn-banner${isMyTurn ? ' is-my-turn' : ''}`;

    const lastPlayedContainer = document.getElementById('last-played-cards');
    const lastPlayInfo = document.getElementById('last-play-info');
    lastPlayedContainer.innerHTML = '';

    // 找出最後一手實際出牌的精準時間
    const lastPlayMove = [...cachedMoves].reverse().find((m) => m.action_type === 'play');
    const playTimeStr = formatTimestamp(lastPlayMove?.created_at || g.updated_at);

    if (g.last_played_cards && g.last_played_cards.length > 0) {
      const lastPlayerName = store.playersMap[g.last_play_by]?.display_name || '玩家';
      lastPlayInfo.innerHTML = `${lastPlayerName} 打出了【${formatPlayType(g.last_play_type)}】<span class="play-time-tag">🕒 ${playTimeStr}</span>`;
      g.last_played_cards.forEach((c) => lastPlayedContainer.appendChild(createCardElement(c)));
    } else {
      lastPlayInfo.textContent = '首家開局，請打出包含手中最小牌的組合';
    }

    document.getElementById('btn-play-cards').disabled = !isMyTurn;
    document.getElementById('btn-pass').disabled = !isMyTurn || isFreeTurn;
  }

  if (g.status === 'finished') {
    const won = g.winner_id === store.profile.id;
    document.getElementById('result-title').textContent = won ? '🏆 恭喜你贏得本局！' : '💀 本局落敗';
    document.getElementById('result-desc').textContent =
      g.finish_reason === 'surrender'
        ? (won ? '對手已投降，直接判定你獲勝！' : '你已選擇投降結束本局。')
        : (won ? '你率先出完了所有手牌！' : '對手率先出完了所有手牌。');

    const s = g.score_summary || {};
    document.getElementById('result-score-box').innerHTML = `
      輸家剩餘牌數：<strong>${s.loser_remaining_cards ?? 0}</strong> 張 ｜ 
      未出老二：<strong>${s.loser_twos_count ?? 0}</strong> 張 (×${s.multiplier ?? 1}) ｜ 
      本局得分：<strong>${won ? '+' : '-'}${s.final_score ?? 0}</strong> 分
    `;

    // 渲染對手剩餘手牌
    const oppCards = snapshot.opponent_cards || [];
    document.getElementById('reveal-opp-count').textContent = oppCards.length;
    const oppContainer = document.getElementById('reveal-opp-cards');
    oppContainer.innerHTML = '';
    if (oppCards.length === 0) {
      oppContainer.innerHTML = '<span style="font-size:0.8rem; color:var(--text-secondary);">（對手已全部出完）</span>';
    } else {
      oppCards.forEach((c) => oppContainer.appendChild(createCardElement(c)));
    }

    // 渲染剩餘未發牌堆
    const undealtCards = snapshot.undealt_cards || [];
    document.getElementById('reveal-undealt-count').textContent = undealtCards.length;
    const undealtContainer = document.getElementById('reveal-undealt-cards');
    undealtContainer.innerHTML = '';
    undealtCards.forEach((c) => undealtContainer.appendChild(createCardElement(c)));

    const hint = document.getElementById('rematch-status-hint');
    const btnRematch = document.getElementById('btn-rematch');
    if (snapshot.is_ai_mode) {
      hint.textContent = '單人練習模式不會新增房間號碼，點擊上方按鈕立即重新發牌！';
      btnRematch.textContent = '🔄 再來一局 (AI)';
    } else if (g.next_game_id) {
      hint.textContent = '💡 下一局房間已建立！點擊上方按鈕立即進入並開始發牌。';
      btnRematch.textContent = '🚀 立即進入下一局';
    } else {
      hint.textContent = '點擊「再來一局」將自動開啟新牌局並邀請對手繼續對戰。';
      btnRematch.textContent = '🔄 再來一局（換下一局）';
    }
  }

  renderMyHand();
}

function renderMyHand() {
  const handContainer = document.getElementById('my-hand');
  handContainer.innerHTML = '';

  store.myCards.forEach((code) => {
    const el = createCardElement(code, {
      selectable: true,
      selected: store.selectedCards.has(code),
      onToggle: (c, cardEl) => {
        if (store.selectedCards.has(c)) {
          store.selectedCards.delete(c);
          cardEl.classList.remove('selected');
        } else {
          store.selectedCards.add(c);
          cardEl.classList.add('selected');
        }
      }
    });
    handContainer.appendChild(el);
  });

  document.getElementById('my-card-count').textContent = `剩餘 ${store.myCards.length} 張`;
  document.getElementById('my-badge-inline').textContent = `${store.profile.avatar_icon} ${store.profile.display_name}`;
}