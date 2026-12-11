import { store } from '../store.js';
import { rpc } from '../supabaseClient.js';
import { realtime } from '../net/realtime.js';
import { aiGame } from '../core/ai.js';

export function initChat(showToast) {
  const drawer = document.getElementById('chat-drawer');
  const btnToggle = document.getElementById('btn-toggle-chat');
  const btnClose = document.getElementById('btn-close-chat');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');
  const unreadDot = document.getElementById('chat-unread-dot');
  const bubble = document.getElementById('chat-toast-bubble');
  const bubbleClickArea = document.getElementById('chat-bubble-click-area');
  const btnCloseBubble = document.getElementById('btn-close-chat-bubble');

  function openChatDrawer() {
    drawer.classList.remove('hidden');
    unreadDot.classList.add('hidden');
    bubble.classList.add('hidden');
    scrollToBottom();
    setTimeout(() => {
      input.focus({ preventScroll: false });
      input.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  }

  btnToggle.addEventListener('click', () => {
    if (drawer.classList.contains('hidden')) {
      openChatDrawer();
    } else {
      drawer.classList.add('hidden');
    }
  });

  btnClose.addEventListener('click', () => drawer.classList.add('hidden'));

  // 點擊浮動氣泡內容直接展開聊天室
  bubbleClickArea.addEventListener('click', () => openChatDrawer());

  // 點擊氣泡右上角 X 手動關閉，避免遮蔽畫面
  btnCloseBubble.addEventListener('click', (e) => {
    e.stopPropagation();
    bubble.classList.add('hidden');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !store.currentGameId) return;

    input.value = '';
    input.focus();

    if (aiGame.active) {
      appendChatMessage({
        id: 'local-' + Date.now(),
        sender_id: store.profile.id,
        content: text,
        created_at: new Date().toISOString()
      }, false);
      setTimeout(() => {
        appendChatMessage({
          id: 'ai-' + Date.now(),
          sender_id: aiGame.aiProfile.id,
          content: '收到！專心出牌，看看誰先清空手牌吧 😎',
          created_at: new Date().toISOString()
        }, true);
      }, 600);
      return;
    }

    try {
      const savedMsg = await rpc('send_chat_message', {
        p_game_id: store.currentGameId,
        p_player_id: store.profile.id,
        p_token: store.profile.secret_token,
        p_content: text
      });
      appendChatMessage(savedMsg, false);
      realtime.broadcastChat(savedMsg);
    } catch (err) {
      showToast('訊息發送失敗：' + err.message);
    }
  });
}

export function formatTimestamp(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (isToday) return `${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function renderChatHistory(messages) {
  const list = document.getElementById('chat-messages');
  const bubble = document.getElementById('chat-toast-bubble');
  list.innerHTML = '';
  bubble.classList.add('hidden');

  const msgs = messages || [];
  msgs.forEach((m) => appendChatMessage(m, false));
  scrollToBottom();

  // 進入房間時，若最後一則訊息是對手傳來的，自動顯示浮動氣泡提醒（玩家可隨時按 X 關閉）
  if (msgs.length > 0) {
    const lastMsg = msgs[msgs.length - 1];
    if (lastMsg.sender_id !== store.profile.id) {
      showChatBubble(lastMsg);
    }
  }
}

export function appendChatMessage(msg, notifyIfClosed = true) {
  const list = document.getElementById('chat-messages');
  if (msg.id && list.querySelector(`[data-msg-id="${msg.id}"]`)) return;

  const isMine = msg.sender_id === store.profile.id;
  const wrap = document.createElement('div');
  wrap.className = `chat-msg-wrap ${isMine ? 'mine' : 'theirs'}`;
  if (msg.id) wrap.dataset.msgId = msg.id;

  const bubble = document.createElement('div');
  bubble.className = 'chat-msg';
  bubble.textContent = msg.content;

  const timeEl = document.createElement('div');
  timeEl.className = 'chat-time';
  timeEl.textContent = formatTimestamp(msg.created_at || new Date().toISOString());

  wrap.appendChild(bubble);
  wrap.appendChild(timeEl);
  list.appendChild(wrap);
  scrollToBottom();

  const drawer = document.getElementById('chat-drawer');
  if (notifyIfClosed && !isMine && drawer.classList.contains('hidden')) {
    document.getElementById('chat-unread-dot').classList.remove('hidden');
    showChatBubble(msg);
  }
}

function showChatBubble(msg) {
  const bubble = document.getElementById('chat-toast-bubble');
  const sender = store.playersMap[msg.sender_id];
  document.getElementById('chat-bubble-avatar').textContent = sender?.avatar_icon || '💬';
  document.getElementById('chat-bubble-avatar').style.background = sender?.theme_color || 'var(--opp-theme-color)';
  document.getElementById('chat-bubble-sender').textContent = sender?.display_name || '對手';
  document.getElementById('chat-bubble-time').textContent = formatTimestamp(msg.created_at || new Date().toISOString());
  document.getElementById('chat-bubble-text').textContent = msg.content;
  bubble.classList.remove('hidden');
}

function scrollToBottom() {
  const list = document.getElementById('chat-messages');
  list.scrollTop = list.scrollHeight;
}