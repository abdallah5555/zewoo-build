/**
 * ذاكرة قصيرة للقراءات اللي بتتكرر على نفس الشاشة.
 *
 * الشاشة الواحدة فيها أكتر من كومبوننت بيسأل نفس السؤال: أنا مين، محلاتي إيه،
 * صلاحيتي إيه، وحالة مراجعتي إيه. كل سؤال رحلة شبكة كاملة، والرحلات دي كانت
 * بتمشي ورا بعضها، فالشاشة على نت بطيء أو بعد سيرفر نايم بتوصل لثواني طويلة.
 * هنا بنخلي السؤال الواحد يتحسب مرة واحدة في نفس اللحظة، والنتيجة تفضل صالحة
 * ١٥ ثانية بس، فمفيش بيانات قديمة بتفضل معروضة.
 */
type Entry = { at: number; value: Promise<unknown> };

const memo = new Map<string, Entry>();
const TTL_MS = 15_000;

export function cached<T>(key: string, run: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as Promise<T>;
  const value = run().catch((error) => {
    memo.delete(key);
    throw error;
  });
  memo.set(key, { at: Date.now(), value });
  return value;
}

/** بعد أي تعديل، أو بعد خروج/دخول حساب، الذاكرة دي لازم تتفرّغ. */
export function clearShortCache(): void {
  memo.clear();
  inflight.clear();
}

/**
 * مشاركة النداء وهو طاير بس، من غير ما نحفظ نتيجته.
 *
 * الفرق مهم: الشاشة الواحدة فيها خمس كومبوننت بيسألوا نفس السؤال في نفس اللحظة،
 * فالمشاركة دي بتخليهم نداء واحد. لكن أول ما النداء يخلص النتيجة مش بتتحفظ،
 * فأي تغيير في الصلاحية أو حالة المحل بيبان في النداء اللي بعده على طول،
 * ومفيش لحظة بيفضل فيها التطبيق شايف دور قديم.
 */
const inflight = new Map<string, Promise<unknown>>();

export function shared<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const value = run().finally(() => inflight.delete(key));
  inflight.set(key, value);
  return value;
}

/**
 * سقف زمني لأي خطوة بتغيّر أوردر. الطلب اللي بيعلّق من غير سقف بيسيب الشاشة
 * على «لحظة واحدة…» للأبد، واللي داس بيفتكر إنه خلص. لما السقف يعدي بنرمي
 * TIMEOUT، والشاشة تقول «ما وصلش» وتديله زرار يبعت تاني.
 */
export function withDeadline<T>(work: Promise<T>, ms = 15000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT')), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
