/**
 * أيقونات مرسومة بـ Views بس، من غير أي مكتبة أيقونات ولا ملفات خطوط:
 * شبكة ٢٤×٢٤، خط ٢، أطراف مدورة، وكلها بنفس الوزن عشان تبان مجموعة واحدة.
 */
import { View } from 'react-native';
import { color as palette } from '../design/tokens';

export type IconName =
  | 'home'
  | 'orders'
  | 'receipt'
  | 'basket'
  | 'user'
  | 'store'
  | 'pin'
  | 'clock'
  | 'phone'
  | 'money'
  | 'wallet'
  | 'chart'
  | 'alert'
  | 'info'
  | 'check'
  | 'plus'
  | 'minus'
  | 'close'
  | 'chevron'
  | 'arrowLeft'
  | 'search'
  | 'refresh'
  | 'logout'
  | 'camera'
  | 'image'
  | 'shield'
  | 'bell'
  | 'grid'
  | 'sparkle'
  | 'megaphone'
  | 'scooter'
  | 'eye'
  | 'eyeOff';

const U = 24;

export function Icon({
  name,
  size = 22,
  color = palette.ink2,
  stroke = 2,
}: {
  name: IconName;
  size?: number;
  color?: string;
  stroke?: number;
}) {
  const k = size / U;
  const S = (n: number) => n * k;
  const bar = (w: number, h: number, x: number, y: number, rot = 0, key = `${x}-${y}-${w}`) => (
    <View
      key={key}
      style={{
        position: 'absolute',
        left: S(x),
        top: S(y),
        width: S(w),
        height: S(h),
        borderRadius: S(h / 2),
        backgroundColor: color,
        transform: [{ rotate: `${rot}deg` }],
      }}
    />
  );
  const dot = (d: number, x: number, y: number, key = `d${x}-${y}`) => (
    <View
      key={key}
      style={{ position: 'absolute', left: S(x), top: S(y), width: S(d), height: S(d), borderRadius: S(d / 2), backgroundColor: color }}
    />
  );
  const ring = (d: number, x: number, y: number, key = `r${x}-${y}`, extra?: object) => (
    <View
      key={key}
      style={[
        {
          position: 'absolute',
          left: S(x),
          top: S(y),
          width: S(d),
          height: S(d),
          borderRadius: S(d / 2),
          borderWidth: S(stroke),
          borderColor: color,
        },
        extra,
      ]}
    />
  );
  /** مستطيل بحدود بس (مفرّغ). */
  const box = (w: number, h: number, x: number, y: number, r = 3, key = `b${x}-${y}`, extra?: object) => (
    <View
      key={key}
      style={[
        {
          position: 'absolute',
          left: S(x),
          top: S(y),
          width: S(w),
          height: S(h),
          borderRadius: S(r),
          borderWidth: S(stroke),
          borderColor: color,
        },
        extra,
      ]}
    />
  );

  const t = stroke; // اختصار
  let body: React.ReactNode = null;

  switch (name) {
    // عين مفتوحة/مقفولة لشريحة «التجريبي»: نفس شبكة الـ24 ونفس الوزن،
    // عشان تبان من عيلة الأيقونات التانية ومش إيموجي غريب وسط الشاشة.
    case 'eye':
      body = (
        <>
          {box(20, 14, 2, 5, 7, 'eye')}
          {dot(6, 9, 9, 'eyeP')}
        </>
      );
      break;
    case 'eyeOff':
      body = (
        <>
          {box(20, 14, 2, 5, 7, 'eye')}
          {dot(6, 9, 9, 'eyeP')}
          {bar(2, 24, 11, 0, 45, 'eyeS')}
        </>
      );
      break;
    case 'home':
      body = (
        <>
          {bar(12, t, 2, 12, -45, 'roofL')}
          {bar(12, t, 10, 12, 45, 'roofR')}
          {box(15, 10, 4.5, 11, 3, 'body', { borderTopWidth: 0 })}
          {box(5, 6, 9.5, 15, 1.5, 'door', { borderTopLeftRadius: S(2), borderTopRightRadius: S(2) })}
        </>
      );
      break;
    case 'orders':
    case 'receipt':
      body = (
        <>
          {box(14, 18, 5, 3, 3, 'sheet')}
          {bar(7, t, 8.5, 8, 0, 'l1')}
          {bar(7, t, 8.5, 12, 0, 'l2')}
          {bar(4, t, 8.5, 16, 0, 'l3')}
        </>
      );
      break;
    case 'basket':
      // سلة: إيد مدورة فوق، حرف عريض، وجسم مفتوح تحته — مش شنطة مقفولة.
      body = (
        <>
          <View
            style={{
              position: 'absolute',
              left: S(8),
              top: S(5),
              width: S(8),
              height: S(5),
              borderWidth: S(t),
              borderColor: color,
              borderBottomWidth: 0,
              borderTopLeftRadius: S(4),
              borderTopRightRadius: S(4),
            }}
          />
          {bar(18, t, 3, 10, 0, 'lip')}
          {box(14, 8, 5, 12, 2, 'b')}
          {bar(t, 5, 9, 14, 0, 'p1')}
          {bar(t, 5, 14, 14, 0, 'p2')}
        </>
      );
      break;
    case 'user':
      body = (
        <>
          {ring(9, 7.5, 3.5, 'head')}
          <View
            style={{
              position: 'absolute',
              left: S(4),
              top: S(14),
              width: S(16),
              height: S(9),
              borderWidth: S(t),
              borderColor: color,
              borderBottomWidth: 0,
              borderTopLeftRadius: S(8),
              borderTopRightRadius: S(8),
            }}
          />
        </>
      );
      break;
    case 'store':
      // مظلة فوق وواجهة محل بباب: مش شكل بيت.
      body = (
        <>
          {bar(19, 3.4, 2.5, 4.4, 0, 'awning')}
          {box(14, 10, 5, 9, 2, 'shop', { borderTopWidth: 0 })}
          {bar(4, 6.5, 10, 12.5, 0, 'door')}
        </>
      );
      break;
    case 'scooter':
      body = (
        <>
          {ring(7, 3, 13, 'w1')}
          {ring(7, 14, 13, 'w2')}
          {bar(9, t, 7, 12, 22, 'deck')}
          {bar(7, t, 12, 7, -18, 'stem')}
          {bar(5, t, 14, 6, 0, 'handle')}
        </>
      );
      break;
    case 'pin':
      body = (
        <>
          {ring(11, 6.5, 3, 'head')}
          {dot(4, 10, 8, 'core')}
          {bar(8, t, 8, 15, 45, 'l')}
          {bar(8, t, 8, 15, -45, 'r')}
        </>
      );
      break;
    case 'clock':
      body = (
        <>
          {ring(16, 4, 4, 'face')}
          {bar(t, 6, 11.5, 7.5, 0, 'hand1')}
          {bar(5, t, 11.5, 12, 0, 'hand2')}
        </>
      );
      break;
    case 'phone':
      body = (
        <>
          {box(11, 18, 6.5, 3, 3, 'body')}
          {bar(3, t, 10.5, 17.5, 0, 'home')}
        </>
      );
      break;
    case 'money':
      body = (
        <>
          {box(18, 12, 3, 6, 3, 'note')}
          {ring(5, 9.5, 9.5, 'hole')}
        </>
      );
      break;
    case 'chart':
      body = (
        <>
          {bar(3.6, 7, 3.4, 11, 0, 'c1')}
          {bar(3.6, 12, 8.2, 8.5, 0, 'c2')}
          {bar(3.6, 16, 13, 4.5, 0, 'c3')}
        </>
      );
      break;
    case 'wallet':
      body = (
        <>
          {box(18, 13, 3, 6, 3, 'body')}
          {bar(6, 4, 15, 10.5, 0, 'clip')}
        </>
      );
      break;
    case 'alert':
      body = (
        <>
          {ring(18, 3, 3, 'c')}
          {bar(t, 6, 11, 7, 0, 'bang')}
          {dot(t, 11, 15.5, 'dot')}
        </>
      );
      break;
    case 'info':
      body = (
        <>
          {ring(18, 3, 3, 'c')}
          {dot(t, 11, 7, 'dot')}
          {bar(t, 7, 11, 11, 0, 'stem')}
        </>
      );
      break;
    case 'check':
      body = (
        <>
          {bar(7, t, 5, 12, 45, 'a')}
          {bar(13, t, 9.5, 10, -45, 'b')}
        </>
      );
      break;
    case 'plus':
      body = (
        <>
          {bar(14, t, 5, 11, 0, 'h')}
          {bar(t, 14, 11, 5, 0, 'v')}
        </>
      );
      break;
    case 'minus':
      body = bar(14, t, 5, 11, 0, 'h');
      break;
    case 'close':
      body = (
        <>
          {bar(14, t, 5, 11, 45, 'a')}
          {bar(14, t, 5, 11, -45, 'b')}
        </>
      );
      break;
    case 'chevron':
      body = (
        <>
          {bar(8, t, 9, 8, -45, 'a')}
          {bar(8, t, 9, 14, 45, 'b')}
        </>
      );
      break;
    case 'arrowLeft':
      body = (
        <>
          {bar(14, t, 5, 11, 0, 'stem')}
          {bar(7, t, 4, 9, -45, 'h1')}
          {bar(7, t, 4, 12.5, 45, 'h2')}
        </>
      );
      break;
    case 'search':
      body = (
        <>
          {ring(12, 4, 4, 'lens')}
          {bar(8, t, 14, 15, 45, 'handle')}
        </>
      );
      break;
    case 'refresh':
      body = (
        <>
          {ring(15, 4.5, 4.5, 'arc', {
            borderTopColor: 'transparent',
            borderRightColor: 'transparent',
          })}
          {bar(7, t, 13.5, 3.2, -35, 'head')}
        </>
      );
      break;
    case 'logout':
      body = (
        <>
          {box(11, 16, 3, 4, 3, 'door', { borderRightWidth: 0 })}
          {bar(9, t, 10, 11.5, 0, 'stem')}
          {bar(6, t, 16, 9.5, -45, 'h1')}
          {bar(6, t, 16, 13.5, 45, 'h2')}
        </>
      );
      break;
    case 'camera':
      body = (
        <>
          {box(18, 13, 3, 7, 3, 'body')}
          {ring(7, 8.5, 10, 'lens')}
          {bar(6, t, 9, 4.5, 0, 'top')}
        </>
      );
      break;
    case 'image':
      body = (
        <>
          {box(18, 15, 3, 4.5, 3, 'frame')}
          {dot(3, 7, 8, 'sun')}
          {bar(10, t, 8, 15, -30, 'hill')}
        </>
      );
      break;
    case 'shield':
      body = (
        <>
          {box(14, 13, 5, 3.5, 5, 'shield', { borderBottomLeftRadius: S(7), borderBottomRightRadius: S(7) })}
          {bar(6, t, 9, 9, 45, 'c1')}
          {bar(5, t, 11.5, 11, -45, 'c2')}
        </>
      );
      break;
    case 'bell':
      body = (
        <>
          <View
            style={{
              position: 'absolute',
              left: S(6),
              top: S(4),
              width: S(12),
              height: S(12),
              borderWidth: S(t),
              borderColor: color,
              borderBottomWidth: 0,
              borderTopLeftRadius: S(6),
              borderTopRightRadius: S(6),
            }}
          />
          {bar(16, t, 4, 16, 0, 'base')}
          {dot(3, 10.5, 19, 'clapper')}
        </>
      );
      break;
    case 'grid':
      body = (
        <>
          {box(7, 7, 3, 3, 2, 'a')}
          {box(7, 7, 14, 3, 2, 'b')}
          {box(7, 7, 3, 14, 2, 'c')}
          {box(7, 7, 14, 14, 2, 'd')}
        </>
      );
      break;
    case 'sparkle':
      // نجمة رباعية بأربع مثلثات: بتسيب فراغ بين الأذرع بدل ما تبقى بلوك.
      body = (
        <>
          <View style={{ position: 'absolute', left: S(6.4), top: S(4), width: 0, height: 0, borderLeftWidth: S(3.6), borderRightWidth: S(3.6), borderBottomWidth: S(6), borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color }} />
          <View style={{ position: 'absolute', left: S(6.4), top: S(10), width: 0, height: 0, borderLeftWidth: S(3.6), borderRightWidth: S(3.6), borderTopWidth: S(6), borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: color }} />
          <View style={{ position: 'absolute', left: S(4), top: S(6.4), width: 0, height: 0, borderTopWidth: S(3.6), borderBottomWidth: S(3.6), borderRightWidth: S(6), borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: color }} />
          <View style={{ position: 'absolute', left: S(10), top: S(6.4), width: 0, height: 0, borderTopWidth: S(3.6), borderBottomWidth: S(3.6), borderLeftWidth: S(6), borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: color }} />
        </>
      );
      break;
    case 'megaphone':
      body = (
        <>
          {bar(9, 6.5, 7, 7, -18, 'mp-body')}
          <View style={{ position: 'absolute', left: S(3), top: S(8.5), width: 0, height: 0, borderTopWidth: S(3.4), borderBottomWidth: S(3.4), borderRightWidth: S(4.6), borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: color }} />
          {bar(2.6, 5.5, 9.6, 12.4, 12, 'mp-handle')}
        </>
      );
      break;
    default:
      body = ring(14, 5, 5, 'fallback');
  }

  return <View style={{ width: size, height: size }}>{body}</View>;
}
