/**
 * هل القفل اتفتح في التشغيلة دي؟ متغير في الذاكرة، مش في التخزين، فبيرجع مقفول
 * مع كل تشغيل جديد للتطبيق.
 *
 * ليه موجود: مكتبة الدخول بتبعت الجلسة تاني (كائن جديد) كل ما التطبيق يرجع
 * قدّام بعد ما نافذة البصمة تتقفل. الكود القديم كان بيقرا ده كأنه تشغيل جديد
 * ويقفل من تاني، فالشخص كان بيدوس البصمة مرتين.
 */
export const lockState = { settled: false };

const unlockedListeners = new Set<() => void>();

/** أي حتة في التطبيق تعرف إن القفل اتفتح، حتى لو الشاشة اللي طلبت البصمة اتعملت من جديد. */
export function onUnlocked(cb: () => void): () => void {
  unlockedListeners.add(cb);
  return () => {
    unlockedListeners.delete(cb);
  };
}

/** القفل اتفتح: علامة في الذاكرة + إبلاغ كل اللي مستني. */
export function markUnlocked(): void {
  lockState.settled = true;
  note('UNLOCKED');
  unlockedListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // مستمع وقع ما يوقفش الباقي
    }
  });
}

/**
 * سجل كل مرة اتطلبت فيها البصمة في التشغيلة دي، من أي مكان في التطبيق.
 * بيتعرض بالضغطة الطويلة على سطر النسخة في شاشة القفل، عشان اختبار الموبايل
 * الحقيقي يقول بالظبط كام نافذة اتفتحت ومين طلبها وإيه النتيجة.
 */
const startedAt = Date.now();
export const promptLog: string[] = [];
let promptCount = 0;

export function logPrompt(source: string): (result: string) => void {
  promptCount += 1;
  const n = promptCount;
  const at = ((Date.now() - startedAt) / 1000).toFixed(1);
  const entry = `#${n} ${source} +${at}s`;
  promptLog.push(entry + ' ...');
  const index = promptLog.length - 1;
  return (result) => {
    promptLog[index] = `${entry} -> ${result} (${((Date.now() - startedAt) / 1000).toFixed(1)}s)`;
  };
}

/** سطر في السجل من غير ما يزوّد عدّاد النوافذ (حالة، مش نافذة). */
export function note(text: string): void {
  promptLog.push(`· ${text} +${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
}

export function promptSummary(): string {
  return `${promptCount} prompt${promptCount === 1 ? '' : 's'}`;
}
