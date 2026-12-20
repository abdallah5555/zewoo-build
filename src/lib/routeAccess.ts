// مين مسموح له يفتح إيه — الجزء اللي بيتفحص من غير رندر.
//
// الشاشة اللي فيها «تسجيل الخروج» مستضافة في جروب (customer)، فمسارها
// `/profile`. حارس المسارات في `app/_layout.tsx` كان بيسمح بمسار الدور بس،
// فالمندوب وصاحب المحل والأوبس كانوا بيتحولوا لصفحتهم و**مالهمش تسجيل خروج
// خالص**. الدالة دي هي الشرط الوحيد اللي بيسمح بالصفحة لأي دور.

export type Segment = string;

/** `/profile` = ['(customer)', 'profile'] — صفحة «حسابي» لأي دور مسجّل. */
export function isAccountPage(segments: readonly Segment[], pathname?: string | null): boolean {
  // المسار الصريح أضمن من المقاطع: على الويب `useSegments` بيرجّع أشكال
  // مختلفة، و`usePathname` بيفضل `/profile`.
  if (pathname === '/profile' || (pathname ?? '').endsWith('/profile')) return true;
  // على الويب الـexpo-router بيرجّع المجموعة أحيانًا وبيشيلها أحيانًا:
  // ['(customer)','profile'] أو ['profile']. الاتنين صفحة الحساب.
  if (segments[0] === '(customer)' && segments[1] === 'profile') return true;
  return segments[0] === 'profile';
}
