import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from './supabase';
import { currentUserId } from './shops';

const CHANNEL = 'orders';

/**
 * حالة الإشعارات على الجهاز، مكتوبة عشان تبان في سجل التشخيص بدل ما تضيع في
 * catch فاضي. لو حاجة كسرت، بنشوف اسم الحاجة اللي كسرت.
 */
export type PushState = {
  permission: 'unknown' | 'granted' | 'denied' | 'unavailable' | 'error';
  token: string | null;
  error: string | null;
  askedAt: string | null;
};

let state: PushState = { permission: 'unknown', token: null, error: null, askedAt: null };

export function pushState(): PushState {
  return state;
}

/** سطر واحد يتحط في سجل الشاشة: إيه اللي حصل بالظبط. */
export function pushStateLine(): string {
  const s = state;
  if (s.error) return `push: ${s.permission}, ${s.error}`;
  if (s.token) return `push: ${s.permission}, token ok`;
  return `push: ${s.permission}${s.askedAt ? ' (asked)' : ''}`;
}

function fail(where: string, caught: unknown): PushState {
  const message = caught instanceof Error ? caught.message : String(caught);
  state = { ...state, error: `${where}: ${message}` };
  return state;
}

async function channelAndHandler() {
  const Notifications = await import('expo-notifications');
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'الطلبات',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      // الأيقونة واللون بيتحددوا من expo-notifications plugin في app.json
      // (drawable notification_icon أبيض على شفاف + color بلون البراند الأساسي). نسخة
      // expo-notifications اللي عندنا مفيهاش icon ولا color في
      // NotificationChannelInput — typecheck رفض icon بـTS2353 — فالـplugin بيكفي.
      vibrationPattern: [0, 250, 250, 250],
    });
  }
  return Notifications;
}

/**
 * السؤال عن إذن الإشعارات. بيتنادى أول ما التطبيق يفتح، مش مستني تسجيل دخول:
 * النظام بيرفع النافذة مرة واحدة في عمر التثبيت، ولازم تطلع في وش الشخص وهو
 * فاتح التطبيق مش بعد ما يسجّل.
 */
export async function requestNotificationPermission(): Promise<PushState> {
  if (Platform.OS === 'web') {
    state = { ...state, permission: 'unavailable', error: null };
    return state;
  }
  try {
    const Notifications = await channelAndHandler();
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) {
      state = { ...state, permission: 'granted', error: null, askedAt: state.askedAt };
      return state;
    }
    const asked = await Notifications.requestPermissionsAsync();
    state = {
      ...state,
      permission: asked.granted ? 'granted' : 'denied',
      error: null,
      askedAt: new Date().toISOString(),
    };
    return state;
  } catch (caught) {
    state = { ...state, permission: 'error' };
    return fail('ask', caught);
  }
}

/** حالة إذن الإشعارات من النظام نفسه، من غير ما نسأل. */
export async function notificationPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  if (Platform.OS === 'web') return 'undetermined';
  try {
    const Notifications = await import('expo-notifications');
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'granted';
    return current.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'undetermined';
  }
}

/**
 * التوكن بيتسجّل على الحساب أول ما تبقى فيه جلسة، وبس لو الإذن ممنوح. أي فشل
 * هنا بيتكتب في الحالة، مش بيتبلع.
 */
export async function registerPushToken(): Promise<PushState> {
  if (Platform.OS === 'web') return state;
  try {
    const Notifications = await channelAndHandler();
    const current = await Notifications.getPermissionsAsync();
    if (!current.granted) {
      state = { ...state, permission: current.granted ? 'granted' : state.permission === 'unknown' ? 'denied' : state.permission };
      return state;
    }
    state = { ...state, permission: 'granted', error: null };

    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
      (Constants.easConfig as { projectId?: string } | undefined)?.projectId;
    if (!projectId) return fail('projectId', new Error('missing eas project id'));

    // توكن FCM الحقيقي هو اللي السيرفر بيقدر يبعت بيه. توكن Expo شكله
    // ExponentPushToken[...]، وجوجل بترفضه بـ NOT_A_GOOGLE_TOKEN — وده اللي
    // كان بيخلي الإشعارات ما توصلش على أندرويد. على أندرويد بناخد توكن
    // الجهاز من FCM مباشرة، وعلى غيره بنرجع لتوكن Expo.
    let token: string;
    if (Platform.OS === 'android') {
      const device = await Notifications.getDevicePushTokenAsync();
      token = String(device.data);
    } else {
      token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    }
    state = { ...state, token };
    const profileId = await currentUserId();
    if (!profileId) return state;

    const { error } = await supabase.from('push_tokens').upsert(
      { profile_id: profileId, token, platform: Platform.OS, updated_at: new Date().toISOString() },
      { onConflict: 'token' },
    );
    if (error) return fail('save', new Error(error.message));
    return state;
  } catch (caught) {
    return fail('token', caught);
  }
}

/**
 * تسجيل وصول الإشعار على الجهاز نفسه.
 *
 * ليه: `push_delivery_log` بيقول إن جوجل قبلت الرسالة، مش إن التليفون عرضها.
 * السطر ده بيكتب صف في `push_received` لحظة وصول الإشعار، فبنعرف إن الإشعار
 * وصل الجهاز من غير ما نسأل صاحبه «شوفت إشعار؟».
 *
 * الفشل هنا ما بيكسرش التطبيق: التسجيل رفاهية، والإشعار نفسه أهم.
 */
export function watchNotificationReceipts(): () => void {
  if (Platform.OS === 'web') return () => undefined;

  let sub: { remove: () => void } | undefined;
  let cancelled = false;

  const log = async (notification: unknown, source: 'foreground' | 'background') => {
    try {
      const content = (
        notification as {
          request?: { content?: { title?: string | null; body?: string | null; data?: unknown } };
        }
      )?.request?.content;
      if (!content) return;
      const profileId = await currentUserId().catch(() => null);
      await supabase.from('push_received').insert({
        profile_id: profileId,
        title: content.title ?? null,
        body: content.body ?? null,
        data: (content.data ?? {}) as Record<string, unknown>,
        source,
        // foreground = التطبيق كان مفتوح في الإيد. false = وصل والتطبيق في
        // الخلفية أو مقفول، وده اللي بيهم المستخدم فعلًا.
        foreground: source === 'foreground',
        kind: 'received',
        app_version: (Constants.expoConfig?.version as string | undefined) ?? null,
        platform: Platform.OS,
      });
    } catch {
      // التسجيل ما بيكسرش التطبيق.
    }
  };

  (async () => {
    const Notifications = await import('expo-notifications');
    if (cancelled) return;
    sub = Notifications.addNotificationReceivedListener((notification) => {
      void log(notification, 'foreground');
    });
  })().catch(() => undefined);

  return () => {
    cancelled = true;
    sub?.remove();
  };
}

/** وجهة الإشعار: محادثة واتساب، أو أوردر للمندوب. */
export type NotificationRoute = {
  waPhone?: string;
  orderId?: string;
  side?: 'shop' | 'customer' | 'courier';
  nudge?: boolean;
};

export function readNotificationRoute(
  response: { notification?: { request?: { content?: { data?: unknown } } } } | null,
): NotificationRoute | null {
  const data = (response?.notification?.request?.content?.data ?? null) as
    | { kind?: string; wa_phone?: string; order_id?: string; side?: string }
    | null;
  if (!data) return null;
  if (data.kind === 'wa_handoff' && data.wa_phone) return { waPhone: String(data.wa_phone) };
  // «أوردر مستني في منطقتك»: دوسة واحدة تخلي المندوب متاح وتفتحله السلة.
  if (data.kind === 'courier_nudge' && data.order_id) {
    return { orderId: String(data.order_id), side: 'courier', nudge: true };
  }
  // الإشعار بيقول هو لانهي جانب: المحل ولا العميل ولا المندوب.
  const side = data.side === 'shop' || data.side === 'customer' || data.side === 'courier' ? data.side : undefined;
  if (data.order_id) return { orderId: String(data.order_id), side };
  return null;
}

/**
 * دوسة الإشعار لازم تفتح المكان الصح: المحادثة للأوبس، والأوردر للمندوب.
 * وبنقرا كمان الإشعار اللي فتح التطبيق وهو مقفول (cold start)، وإلا الدوسة بتضيع.
 */
export function watchNotificationTaps(handlers: {
  onWaPhone: (phone: string) => void;
  onOrder: (orderId: string, side?: 'shop' | 'customer' | 'courier', nudge?: boolean) => void;
}): () => void {
  if (Platform.OS === 'web') return () => undefined;

  let sub: { remove: () => void } | undefined;
  let cancelled = false;

  const deliver = (route: NotificationRoute | null) => {
    if (!route) return;
    if (route.orderId) handlers.onOrder(route.orderId, route.side, route.nudge);
    else if (route.waPhone) handlers.onWaPhone(route.waPhone);
  };

  (async () => {
    const Notifications = await import('expo-notifications');
    if (cancelled) return;
    const cold = await Notifications.getLastNotificationResponseAsync().catch(() => null);
    if (cold) void logNotificationTap((cold as any).notification);
    deliver(readNotificationRoute(cold as never));
    sub = Notifications.addNotificationResponseReceivedListener((response) => {
      // الدوسة نفسها بتتسجل: أقوى دليل إن الإشعار ظهر على الشاشة.
      void logNotificationTap((response as any).notification);
      deliver(readNotificationRoute(response as never));
    });
  })().catch(() => undefined);

  return () => {
    cancelled = true;
    sub?.remove();
  };
}

/**
 * الإشعار والتطبيق مقفول أو في الخلفية: ده المسار اللي بيهم المستخدم فعلًا.
 * من غير الـtask ده مفيش أي أثر إن الإشعار وصل وهو في جيبه.
 *
 * لازم يتنادى في نطاق الموديول (بره أي كومبوننت) عشان expo يلقطه.
 */
export const BACKGROUND_NOTIFICATION_TASK = 'zewoo-background-notification';

export function installBackgroundReceiptHandler(): void {
  if (Platform.OS === 'web') return;
  (async () => {
    const [Notifications, TaskManager] = await Promise.all([
      import('expo-notifications'),
      import('expo-task-manager'),
    ]);
    TaskManager.defineTask(BACKGROUND_NOTIFICATION_TASK, async ({ data, error }: any) => {
      if (error) return;
      try {
        const content = (data as any)?.notification?.request?.content ?? (data as any)?.notification?.data;
        const title = content?.title ?? null;
        const body = content?.body ?? null;
        const payload = content?.data ?? null;
        await supabase.from('push_received').insert({
          profile_id: null,
          title,
          body,
          data: payload ?? {},
          source: 'background',
          foreground: false,
          kind: 'received',
          app_version: (Constants.expoConfig?.version as string | undefined) ?? null,
          platform: Platform.OS,
        });
      } catch {
        // التسجيل ما بيكسرش التطبيق.
      }
    });
    await Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK).catch(() => undefined);
  })().catch(() => undefined);
}

/** دوسة الإشعار: أقوى دليل إن الإشعار ظهر على الشاشة وحد لمسه. */
export async function logNotificationTap(notification: unknown): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const content = (notification as {
      request?: { content?: { title?: string | null; body?: string | null; data?: unknown } };
    })?.request?.content;
    if (!content) return;
    const profileId = await currentUserId().catch(() => null);
    await supabase.from('push_received').insert({
      profile_id: profileId,
      title: content.title ?? null,
      body: content.body ?? null,
      data: (content.data ?? {}) as Record<string, unknown>,
      source: 'tap',
      foreground: false,
      kind: 'tapped',
      app_version: (Constants.expoConfig?.version as string | undefined) ?? null,
      platform: Platform.OS,
    });
  } catch {
    // التسجيل ما بيكسرش التطبيق.
  }
}
