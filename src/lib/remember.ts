import AsyncStorage from '@react-native-async-storage/async-storage';

const REMEMBER_KEY = 'delivery.remember';
const BIOMETRIC_KEY = 'delivery.biometric-lock';

/** True unless the person explicitly cleared "keep me signed in" on the way in. */
export async function getRemember(): Promise<boolean> {
  try {
    const value = await AsyncStorage.getItem(REMEMBER_KEY);
    return value !== '0';
  } catch {
    return true;
  }
}

export async function setRemember(remember: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
  } catch {
    // A storage that refuses the write leaves the previous choice in place.
  }
}

export async function biometricLockOn(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(BIOMETRIC_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function setBiometricLock(on: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(BIOMETRIC_KEY, on ? '1' : '0');
  } catch {
    // Same: no write, no change.
  }
}
