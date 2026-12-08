const STORAGE_KEY = 'big2_async_profile_v1';

function generateUUID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function generateSecretToken() {
  const arr = new Uint8Array(24);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

class Store {
  constructor() {
    this.profile = this.loadProfile();
    this.currentGameId = null;
    this.gameState = null;
    this.myCards = [];
    this.selectedCards = new Set();
    this.lastSeenMoveNumber = -1;
    this.playersMap = {};
  }

  loadProfile() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}

    const fresh = {
      id: generateUUID(),
      secret_token: generateSecretToken(),
      display_name: '牌桌新手',
      avatar_icon: '🦊',
      theme_color: '#10B981'
    };
    this.saveProfile(fresh);
    return fresh;
  }

  saveProfile(updates) {
    this.profile = { ...this.profile, ...updates };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.profile));
    document.documentElement.style.setProperty('--my-theme-color', this.profile.theme_color);
  }

  resetTableState(gameId) {
    this.currentGameId = gameId;
    this.gameState = null;
    this.myCards = [];
    this.selectedCards.clear();
    this.lastSeenMoveNumber = -1;
    this.playersMap = {};
  }
}

export const store = new Store();