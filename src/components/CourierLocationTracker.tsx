import { useEffect, useState } from 'react';

import { Note } from './ui';
import { sinceLabel, startCourierTracking } from '../lib/location';
import { startBackgroundTracking, stopBackgroundTracking } from '../lib/backgroundLocation';
import { backgroundState, readConfirmed, type BackgroundState, type Confirmed } from '../lib/keepAlive';

/**
 * متابعة موقع المندوب في مكوّن لوحده.
 * السبب: كل الهوكس هنا، فالشاشة اللي بيعرضها مفيش فيها هوك بعد return بدري.
 * (الخطأ اللي حصل مرة: هوك اتحط تحت شرط، وReact رماها برقم 310.)
 */
export function CourierLocationTracker({ online }: { online: boolean }) {
  const [lastSent, setLastSent] = useState<Date | null>(null);
  const [background, setBackground] = useState<'running' | 'no-permission' | 'unavailable' | null>(null);
  const [permission, setPermission] = useState<BackgroundState>('undetermined');
  const [confirmed, setConfirmed] = useState<Confirmed>({ battery: false, autostart: false, at: null });

  useEffect(() => {
    if (!online) {
      setLastSent(null);
      setBackground(null);
      stopBackgroundTracking();
      return;
    }
    // قدامك: كل ٣٠ ثانية. وفي الخلفية: كل دقيقة أو ١٠٠ متر بخدمة ظاهرة.
    startBackgroundTracking().then(setBackground);
    backgroundState().then(setPermission);
    readConfirmed().then(setConfirmed);
    return startCourierTracking((at) => setLastSent(at));
  }, [online]);

  if (!online) return null;

  // اللي ناقص بالاسم، مش «مفيش إذن» وخلاص: الإذن الدايم، البطارية، التشغيل التلقائي.
  const missing: string[] = [];
  if (permission !== 'granted') missing.push('الموقع دايمًا');
  if (!confirmed.battery) missing.push('البطارية بدون قيود');
  if (!confirmed.autostart) missing.push('التشغيل التلقائي');

  return (
    <Note tone={lastSent ? 'ok' : 'warn'}>
      {lastSent
        ? `موقعك بيتحدّث وانت شغال · آخر تحديث ${sinceLabel(lastSent.toISOString())}${
            background === 'running' ? ' · وبيتبعت كمان والتطبيق في الخلفية' : ''
          }`
        : 'موقعك لسه ما اتسجّلش. اسمح بالموقع عشان المحل والعميل يشوفوك على الخريطة — السلات بتظهر سواء الموقع اتسجل أو لأ، الموقع بيرتبها بالمسافة بس.'}
      {missing.length > 0 ? ` · ناقص: ${missing.join(' · ')}` : ' · الإعدادات كاملة'}
    </Note>
  );
}
