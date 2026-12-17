import { Suspense, lazy } from 'react';

import { Loading } from '../../src/components/ui';

/**
 * لوحة الأوبس بتتحمّل عند فتحها، مش مع باندل التطبيق.
 *
 * الشاشة دي ١٥٨٥ سطر ومعاها مكوّناتها، و**العميل والمندوب والمحل ما بيفتحوهاش
 * أبدًا**. كانت بتتنزّل معاهم في نفس الباندل (١٫١٤ ميجا entry + ٨٤٧ كيلو common)
 * فكل واحد بيدفع تمن كود مش بتاعه.
 *
 * الشكل والسلوك ما اتغيروش: نفس المكوّن، بس بيتحمّل أول ما المسار يتفتح،
 * وبينه وبين ما يجهز شاشة تحميل. لو التحميل فشل، React بيرمي للـerror boundary
 * زي أي شاشة تانية.
 */
const OpsBoard = lazy(() => import('../../src/screens/ops/OpsBoard'));

export default function OpsRoute() {
  return (
    <Suspense fallback={<Loading />}>
      <OpsBoard />
    </Suspense>
  );
}
