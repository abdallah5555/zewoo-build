import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { setCourierLocation } from './courier';
import { color } from '../design/tokens';

/** اسم المهمة لازم يفضل ثابت: أندرويد بيربطها بالخدمة اللي في الـAPK. */
export const BACKGROUND_LOCATION_TASK = 'courier-location';

TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) return;
  const locations = (data as { locations?: Location.LocationObject[] } | null)?.locations ?? [];
  const last = locations[locations.length - 1];
  if (!last) return;
  await setCourierLocation(last.coords.latitude, last.coords.longitude).catch((error) => {
    console.warn('[location] background position not saved:', (error as Error)?.message ?? error);
  });
});

export type BackgroundAnswer = 'running' | 'no-permission' | 'unavailable';

/** بيشغّل تحديث الموقع في الخلفية بخدمة ظاهرة، كل دقيقة أو ١٠٠ متر. */
export async function startBackgroundTracking(): Promise<BackgroundAnswer> {
  try {
    const foreground = await Location.getForegroundPermissionsAsync();
    if (!foreground.granted) return 'no-permission';
    let background = await Location.getBackgroundPermissionsAsync();
    if (!background.granted) background = await Location.requestBackgroundPermissionsAsync();
    if (!background.granted) return 'no-permission';
    const running = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => false);
    if (running) return 'running';
    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 60000,
      distanceInterval: 100,
      foregroundService: {
        notificationTitle: 'زيو دليفري شغال',
        notificationBody: 'موقعك بيتبعت للمحل والعميل وانت شغال. اقفل الاستلام عشان يوقف.',
        notificationColor: color.primary,
      },
    });
    return 'running';
  } catch {
    return 'unavailable';
  }
}

export async function stopBackgroundTracking(): Promise<void> {
  const running = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => false);
  if (running) await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => {});
}
