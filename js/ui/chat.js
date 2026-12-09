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

  btnToggle.addEventListener('click', () => {
    drawer.classList.toggle('hidden');
    if (!drawer.classList.contains('hidden')) {
      unreadDot.classList.add('hidden');
      scrollToBottom();
      // 點擊聊天後自動跳轉對焦到輸入框
      setTimeout(() => {
        input.focus({ preventScroll: false });
        input.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
  });

  btnClose.addEventListener('click', () => drawer.classList.add('hidden'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !store.currentGameId) return;

    input.value = '';
    input.focus();

    // 單人 AI 模式本地即時回覆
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
        }, false);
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
      appendChatMessage(savedMsg);
      realtime.broadcastChat(savedMsg);
    } catch (err) {
      showToast('訊息發送失敗：' + err.message);
    }
  });
}

function formatMessageTime(isoStr) {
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
  list.innerHTML = '';
  (messages || []).forEach((m) => appendChatMessage(m, false));
  scrollToBottom();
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
  timeEl.textContent = formatMessageTime(msg.created_at || new Date().toISOString());

  wrap.appendChild(bubble);
  wrap.appendChild(timeEl);
  list.appendChild(wrap);
  scrollToBottom();

  const drawer = document.getElementById('chat-drawer');
  if (notifyIfClosed && !isMine && drawer.classList.contains('hidden')) {
    document.getElementById('chat-unread-dot').classList.remove('hidden');
  }
}

function scrollToBottom() {
  const list = document.getElementById('chat-messages');
  list.scrollTop = list.scrollHeight;
}