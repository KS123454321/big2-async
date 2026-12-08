import { CONFIG } from '../config.js';
import { syncProfileToServer } from '../supabaseClient.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('./sw.js');
  } catch (err) {
    console.warn('SW registration failed:', err);
    return null;
  }
}

export async function enableWebPush() {
  if (!('Notification' in window) || !('PushManager' in window)) {
    throw new Error('此瀏覽器不支援離線推播通知');
  }
  if (CONFIG.VAPID_PUBLIC_KEY === 'YOUR_VAPID_PUBLIC_KEY') {
    throw new Error('尚未在 js/config.js 設定 VAPID 公鑰');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('你拒絕了通知權限，無法接收離線推播');
  }

  const reg = await registerServiceWorker();
  if (!reg) throw new Error('Service Worker 註冊失敗');

  const subscription = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(CONFIG.VAPID_PUBLIC_KEY)
  });

  await syncProfileToServer(subscription.toJSON());
  return true;
}