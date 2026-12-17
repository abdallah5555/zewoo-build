import { Redirect } from 'expo-router';

/**
 * `/search` كان مسار ميت: أي حد يكتبه في المتصفح بياخد `Unmatched Route`.
 * البحث نفسه عايش في الرئيسية (خانة البحث + نتايج المحلات والأصناف)، فالمسار
 * ده بيرجّع للرئيسية بدل شاشة خطأ.
 */
export default function SearchRoute() {
  return <Redirect href="/customer" />;
}
