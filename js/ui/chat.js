import { store } from '../store.js';
import { rpc } from '../supabaseClient.js';
import { realtime } from '../net/realtime.js';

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
    }
  });

  btnClose.addEventListener('click', () => drawer.classList.add('hidden'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !store.currentGameId) return;

    input.value = '';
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

export function renderChatHistory(messages) {
  const list = document.getElementById('chat-messages');
  list.innerHTML = '';
  (messages || []).forEach((m) => appendChatMessage(m, false));
  scrollToBottom();
}

export function appendChatMessage(msg, notifyIfClosed = true) {
  const list = document.getElementById('chat-messages');
  // 避免重複渲染相同 ID 訊息
  if (msg.id && list.querySelector(`[data-msg-id="${msg.id}"]`)) return;

  const isMine = msg.sender_id === store.profile.id;
  const div = document.createElement('div');
  div.className = `chat-msg ${isMine ? 'mine' : 'theirs'}`;
  if (msg.id) div.dataset.msgId = msg.id;
  div.textContent = msg.content;
  list.appendChild(div);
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