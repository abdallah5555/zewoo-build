import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'firstrun.permissions.v1';

/** اتفرج على شاشة الأذونات أول مرة ولا لأ. */
export async function hasSeenFirstRun(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) !== null;
  } catch {
    return true;
  }
}

export async function markFirstRunSeen(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, new Date().toISOString());
  } catch {
    // لو التخزين رفض، الشاشة هتظهر تاني — مش مشكلة تكسر حاجة.
  }
}
