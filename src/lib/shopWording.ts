/**
 * كلمة الصورة بتتغيّر مع نوع المحل — في مكان واحد.
 *
 * ليه: «صوّر الأكل» صح لمطعم، وغلط لبائع «حاجات من البيت» اللي بيبيع فناجين.
 * العيب ده اتكرر (زرار المنيو عند البائع، وبعدين زرار الصورة عند المندوب)،
 * فالقرار هنا: مفيش شاشة بتكتب الكلمة بإيدها، كلها بتسأل الدالة دي.
 *
 * الدالة بترجع نوع الكلمة بس (dish / goods / order)، والنص نفسه في i18n عشان
 * اللغة تفضل في مكان واحد. القوالب بتستقبل {w} = «الطبق» / «الحاجة» / «الطلب».
 */
export type ShopKind = 'restaurant' | 'home_kitchen' | 'home_goods' | null | undefined;

export type PhotoThing = 'dish' | 'goods' | 'order';

/** الكلمة المناسبة لمحل واحد. */
export function photoThing(kind: ShopKind): PhotoThing {
  if (kind === 'home_goods') return 'goods';
  if (kind === 'restaurant' || kind === 'home_kitchen') return 'dish';
  // مش عارفين نوع المحل: كلمة تصلح للاتنين أحسن من كلمة غلط.
  return 'order';
}

/**
 * الكلمة لسلة فيها أكتر من محل: لو كلهم نفس النوع بنقول كلمتهم، ولو مختلفين
 * (أكل + حاجات) بنقول «الطلب» — كلمة واحدة صح للاتنين.
 */
export function photoThingForShops(kinds: ShopKind[]): PhotoThing {
  if (kinds.length === 0) return 'order';
  const first = photoThing(kinds[0]);
  return kinds.every((kind) => photoThing(kind) === first) ? first : 'order';
}

/** مفتاح i18n للكلمة نفسها: «الطبق» / «الحاجة» / «الطلب». */
export function photoWordKey(thing: PhotoThing): 'photoWordDish' | 'photoWordGoods' | 'photoWordOrder' {
  if (thing === 'goods') return 'photoWordGoods';
  if (thing === 'dish') return 'photoWordDish';
  return 'photoWordOrder';
}

/** الجملة اللي بتقول إن الصورة مطلوبة — اللي بتظهر عند خانة الصورة وعند الحفظ. */
export function photoRequiredKey(thing: PhotoThing): 'photoRequiredDish' | 'photoRequiredGoods' | 'photoRequiredOrder' {
  if (thing === 'goods') return 'photoRequiredGoods';
  if (thing === 'dish') return 'photoRequiredDish';
  return 'photoRequiredOrder';
}

/** نص الزرار: «صوّر الطبق (مطلوب)» / «صوّر الحاجة (مطلوب)» / «صوّر الطلب (مطلوب)». */
export function photoButtonKey(thing: PhotoThing): 'photoButtonDish' | 'photoButtonGoods' | 'photoButtonOrder' {
  if (thing === 'goods') return 'photoButtonGoods';
  if (thing === 'dish') return 'photoButtonDish';
  return 'photoButtonOrder';
}
