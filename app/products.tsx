import { Redirect } from 'expo-router';

/**
 * /products مش مسار حقيقي في التطبيق: شاشة المنتجات اسمها /catalogue.
 * حد بيكتب العنوان بإيده بيلاقي Unmatched Route، فبنوديه للمكان الصح.
 */
export default function ProductsAlias() {
  return <Redirect href={'/catalogue' as never} />;
}
