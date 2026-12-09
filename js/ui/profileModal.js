import { store } from '../store.js';
import { syncProfileToServer } from '../supabaseClient.js';

const ICONS = ['🦊', '🐱', '🐶', '🐉', '🐼', '🦁', '🐸', '🦉', '🤖', '👾', '👻', '🔥'];
const COLORS = ['#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#F59E0B', '#EF4444', '#06B6D4', '#84CC16'];

export function initProfileModal(showToast) {
  const modal = document.getElementById('profile-modal');
  const btnOpen = document.getElementById('btn-open-profile');
  const btnCancel = document.getElementById('btn-cancel-profile');
  const btnSave = document.getElementById('btn-save-profile');
  const inputName = document.getElementById('prof-name');
  const iconPicker = document.getElementById('icon-picker');
  const colorPicker = document.getElementById('color-picker');

  let selectedIcon = store.profile.avatar_icon;
  let selectedColor = store.profile.theme_color;

  function renderNavProfile() {
    document.getElementById('nav-avatar').textContent = store.profile.avatar_icon;
    document.getElementById('nav-avatar').style.background = store.profile.theme_color;
    document.getElementById('nav-name').textContent = store.profile.display_name;
    document.documentElement.style.setProperty('--my-theme-color', store.profile.theme_color);
  }

  function renderPickers() {
    iconPicker.innerHTML = '';
    ICONS.forEach((ic) => {
      const btn = document.createElement('div');
      btn.className = `icon-opt${ic === selectedIcon ? ' selected' : ''}`;
      btn.textContent = ic;
      btn.onclick = () => { selectedIcon = ic; renderPickers(); };
      iconPicker.appendChild(btn);
    });

    colorPicker.innerHTML = '';
    COLORS.forEach((col) => {
      const btn = document.createElement('div');
      btn.className = `color-opt${col === selectedColor ? ' selected' : ''}`;
      btn.style.background = col;
      btn.onclick = () => { selectedColor = col; renderPickers(); };
      colorPicker.appendChild(btn);
    });
  }

  btnOpen.addEventListener('click', () => {
    inputName.value = store.profile.display_name;
    selectedIcon = store.profile.avatar_icon;
    selectedColor = store.profile.theme_color;
    renderPickers();
    modal.classList.remove('hidden');
    // 開啟設定後自動跳轉對焦到名稱輸入框並全選方便修改
    setTimeout(() => {
      inputName.focus();
      inputName.select();
      inputName.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  });

  btnCancel.addEventListener('click', () => modal.classList.add('hidden'));

  btnSave.addEventListener('click', async () => {
    const newName = inputName.value.trim() || '神秘玩家';
    store.saveProfile({
      display_name: newName,
      avatar_icon: selectedIcon,
      theme_color: selectedColor
    });
    renderNavProfile();
    modal.classList.add('hidden');
    try {
      await syncProfileToServer();
      showToast('個人設定已更新！');
    } catch (err) {
      showToast('同步至雲端失敗：' + err.message);
    }
  });

  renderNavProfile();
}