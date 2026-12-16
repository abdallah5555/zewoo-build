import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * كارت «أوردر اتلغى وهو معاك» كان بيرجع تاني كل مرة يفتح الشاشة، لأن
 * الإخفاء كان في الذاكرة بس. المندوب اللي شاف الكارت وقال «تمام» مش المفروض
 * يشوفه تاني، وإلا الشاشة بتفضل تقرا كأن فيه حاجة شغالة.
 */
const KEY = 'zewoo_dismissed_lost_orders';
const KEEP = 20;

export async function isLostNoticeDismissed(orderId: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const ids: string[] = raw ? JSON.parse(raw) : [];
    return ids.includes(orderId);
  } catch {
    return false;
  }
}

export async function dismissLostNotice(orderId: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const ids: string[] = raw ? JSON.parse(raw) : [];
    const next = [orderId, ...ids.filter((id) => id !== orderId)].slice(0, KEEP);
    await AsyncStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // لو الحفظ فشل، الكارت هيرجع تاني — مش سبب يوقف الشاشة.
  }
}
