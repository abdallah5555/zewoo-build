// مين مسموح له يفتح إيه — الجزء اللي بيتفحص من غير رندر.
//
// الشاشة اللي فيها «تسجيل الخروج» مستضافة في جروب (customer)، فمسارها
// `/profile`. حارس المسارات في `app/_layout.tsx` كان بيسمح بمسار الدور بس،
// فالمندوب وصاحب المحل والأوبس كانوا بيتحولوا لصفحتهم و**مالهمش تسجيل خروج
// خالص**. الدالة دي هي الشرط الوحيد اللي بيسمح بالصفحة لأي دور.

export type Segment = string;

/** `/profile` = ['(customer)', 'profile'] — صفحة «حسابي» لأي دور مسجّل. */
export function isAccountPage(segments: readonly Segment[]): boolean {
  return segments[0] === '(customer)' && segments[1] === 'profile';
}
