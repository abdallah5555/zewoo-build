import { supabase } from './supabase';

/**
 * الاشتراك في التغييرات — طبقة بيانات، مش شاشة.
 *
 * كل شاشة كانت بتفتح القناة بنفسها وبتعيد كتابة نفس الشكل: `channel().on().subscribe()`
 * وتنظيف في `return`. الحاجة الوحيدة اللي بتختلف هي **اسم القناة** و**إيه اللي
 * بيتابع**، فالدالة دي بتاخد الاتنين وبترجّع دالة إلغاء الاشتراك.
 */
export type WatchChange = {
  /** جدول في `public` للمتابعة عبر postgres_changes. */
  table: string;
  /** نوع الحدث، الافتراضي كل حاجة. */
  event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
  /** فلتر زي `order_id=eq.<uuid>`. */
  filter?: string;
  /** بدل الجدول: رسالة broadcast بالاسم ده. */
  broadcastEvent?: string;
  /**
   * لو موجود، بيتنادى بالصف الجديد بدل `onChange` — للاشتراكات اللي بتحدّث
   * جزء صغير من الشاشة (زي موقع المندوب) بدل ما تعيد تحميل كل حاجة.
   */
  onRow?: (row: Record<string, unknown> | null) => void;
};

/**
 * بيفتح قناة واحدة ويسمع كل التغييرات المطلوبة، وبيرجّع دالة تقفلها.
 * لو الشاشة بتعمل debounce، الـdebounce بيقعد في الشاشة — الاشتراك بس هنا.
 */
export function watchChanges(
  channelName: string,
  changes: WatchChange[],
  onChange: () => void,
  options?: { broadcastSelf?: boolean },
): () => void {
  let channel = supabase.channel(
    channelName,
    options?.broadcastSelf === false ? { config: { broadcast: { self: false } } } : undefined,
  );
  for (const change of changes) {
    if (change.broadcastEvent) {
      channel = channel.on('broadcast', { event: change.broadcastEvent }, () => onChange());
      continue;
    }
    channel = channel.on(
      'postgres_changes',
      {
        event: change.event ?? '*',
        schema: 'public',
        table: change.table,
        ...(change.filter ? { filter: change.filter } : {}),
      },
      (payload: { new?: Record<string, unknown> } | null) => {
        if (change.onRow) change.onRow(payload?.new ?? null);
        else onChange();
      },
    );
  }
  channel.subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
