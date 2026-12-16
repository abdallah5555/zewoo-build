// كل حسابات الصورة هنا: قص، تكبير، مستويات، توازن لون، تنشيط.
//
// الملف ده مفيهوش أي import، وده مقصود: نفس الكود بيشتغل جوه الـ edge function
// (Deno) وبيشتغل في هارنس الاختبار على Node من غير أي تغيير، فمفيش حاجة هنا
// تلمس الـ runtime: لا fetch، لا Deno، لا Buffer.

export type Raster = {
  data: Uint8ClampedArray; // RGBA، ٤ بايت لكل بكسل
  width: number;
  height: number;
};

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/** تصغير للنص: متوسط كل ٤ بكسلات في بكسل واحد. رخيص في الذاكرة والوقت. */
export function halve(src: Raster): Raster {
  const w = Math.floor(src.width / 2);
  const h = Math.floor(src.height / 2);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const top = y * 2 * src.width * 4;
    const bottom = top + src.width * 4;
    for (let x = 0; x < w; x++) {
      const a = top + x * 8;
      const b = a + 4;
      const c = bottom + x * 8;
      const d = c + 4;
      const o = (y * w + x) * 4;
      out[o] = (src.data[a] + src.data[b] + src.data[c] + src.data[d]) >> 2;
      out[o + 1] = (src.data[a + 1] + src.data[b + 1] + src.data[c + 1] + src.data[d + 1]) >> 2;
      out[o + 2] = (src.data[a + 2] + src.data[b + 2] + src.data[c + 2] + src.data[d + 2]) >> 2;
      out[o + 3] = (src.data[a + 3] + src.data[b + 3] + src.data[c + 3] + src.data[d + 3]) >> 2;
    }
  }
  return { data: out, width: w, height: h };
}

/** قص مربع من نص الصورة. أقصى مساحة ممكنة، مش تكبير ولا تصغير. */
export function cropSquare(src: Raster): Raster {
  const side = Math.min(src.width, src.height);
  const x0 = Math.floor((src.width - side) / 2);
  const y0 = Math.floor((src.height - side) / 2);
  const out = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    const from = ((y0 + y) * src.width + x0) * 4;
    out.set(src.data.subarray(from, from + side * 4), y * side * 4);
  }
  return { data: out, width: side, height: side };
}

/** نواة Lanczos-3: أحسن من الجار الأقرب بكتير، وبتشتغل للتصغير والتكبير. */
function lanczos3(x: number): number {
  const a = 3;
  if (x === 0) return 1;
  if (x <= -a || x >= a) return 0;
  const px = Math.PI * x;
  return (a * Math.sin(px) * Math.sin(px / a)) / (px * px);
}

type Tap = { start: number; weights: Float32Array };

/**
 * أوزان كل بكسل ناتج. عند التصغير بنوسّع النواة بمقدار معامل التصغير، وإلا
 * الأوزان بتتقفّل على بكسل واحد وتطلع الصورة مليانة ألياسينج.
 */
function tapsFor(srcLen: number, dstLen: number): Tap[] {
  const scale = dstLen / srcLen;
  const support = scale < 1 ? 3 / scale : 3;
  const taps: Tap[] = new Array(dstLen);
  for (let i = 0; i < dstLen; i++) {
    const centre = (i + 0.5) / scale - 0.5;
    const lo = Math.max(0, Math.ceil(centre - support));
    const hi = Math.min(srcLen - 1, Math.floor(centre + support));
    const weights = new Float32Array(hi - lo + 1);
    let sum = 0;
    for (let j = lo; j <= hi; j++) {
      const w = lanczos3((j - centre) * (scale < 1 ? scale : 1));
      weights[j - lo] = w;
      sum += w;
    }
    if (sum !== 0) for (let k = 0; k < weights.length; k++) weights[k] /= sum;
    taps[i] = { start: lo, weights };
  }
  return taps;
}

/** تغيير المقاس لفصلين: أفقي في مخزن عشري، ثم رأسي للصورة النهائية. */
export function resize(src: Raster, dstW: number, dstH: number): Raster {
  const tx = tapsFor(src.width, dstW);
  const tmp = new Float32Array(dstW * src.height * 4);
  for (let y = 0; y < src.height; y++) {
    const row = y * src.width * 4;
    for (let x = 0; x < dstW; x++) {
      const { start, weights } = tx[x];
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < weights.length; k++) {
        const p = row + (start + k) * 4;
        const w = weights[k];
        r += src.data[p] * w;
        g += src.data[p + 1] * w;
        b += src.data[p + 2] * w;
        a += src.data[p + 3] * w;
      }
      const o = (y * dstW + x) * 4;
      tmp[o] = r;
      tmp[o + 1] = g;
      tmp[o + 2] = b;
      tmp[o + 3] = a;
    }
  }

  const ty = tapsFor(src.height, dstH);
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const { start, weights } = ty[y];
    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < weights.length; k++) {
        const p = ((start + k) * dstW + x) * 4;
        const w = weights[k];
        r += tmp[p] * w;
        g += tmp[p + 1] * w;
        b += tmp[p + 2] * w;
        a += tmp[p + 3] * w;
      }
      const o = (y * dstW + x) * 4;
      out[o] = clamp255(r);
      out[o + 1] = clamp255(g);
      out[o + 2] = clamp255(b);
      out[o + 3] = clamp255(a);
    }
  }
  return { data: out, width: dstW, height: dstH };
}

/**
 * مستويات تلقائية على الإضاءة بس: بنقصّ 0.5% من كل طرف من هيستوجرام النور،
 * وبعدين بنمد نفس المنحنى على التلات قنوات. التمدد بقناة قناة بيفتح الصورة
 * أسرع، بس بيقلب الألوان (الطبق الأحمر يطلع أخضر)، فبنمد الإضاءة بس ونسيب
 * اللون الغالب لخطوة توازن اللون اللي بعدها.
 */
export function autoLevels(src: Raster, clip = 0.005): Raster {
  const n = src.width * src.height;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const lum = (0.299 * src.data[p] + 0.587 * src.data[p + 1] + 0.114 * src.data[p + 2]) | 0;
    hist[lum]++;
  }

  const cut = Math.floor(n * clip);
  let lo = 0;
  let hi = 255;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc > cut) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc > cut) {
      hi = v;
      break;
    }
  }
  if (hi - lo < 8) return src;

  const gain = 255 / (hi - lo);
  const offset = -lo * gain;
  const out = new Uint8ClampedArray(src.data.length);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    out[p] = shoulder(src.data[p] * gain + offset);
    out[p + 1] = shoulder(src.data[p + 1] * gain + offset);
    out[p + 2] = shoulder(src.data[p + 2] * gain + offset);
    out[p + 3] = src.data[p + 3];
  }
  return { data: out, width: src.width, height: src.height };
}

/**
 * كتف ناعم فوق 200: التمدد لما بيبقى قوي بيحرق الأجزاء الفاتحة (الطبق الأبيض
 * يبقى بقعة صفرا)، والكتف بيقرّبها من 255 بدل ما يقطعها.
 */
function shoulder(v: number): number {
  if (v <= 200) return clamp255(v);
  if (v >= 510) return 255;
  return clamp255(200 + 55 * (1 - Math.exp(-(v - 200) / 55)));
}

/**
 * توازن اللون: بناخد أفتح ٥% من الصورة كمرجع أبيض (الطبق، الفرشة، أي حاجة فاتحة)،
 * وبنقرّب التلات قنوات منه من بعض. الطريقة دي بتحافظ على دفء الأكل لأنها بتظبط
 * الأبيض بدل ما تفترض إن متوسط الصورة رمادي، وده اللي بيخلي الطبق الأحمر يطلع
 * أخضر في الطرق التانية. في الآخر بنقصّ التصحيح على ±٥٠% وبمقدار ٠٫٨٥ عشان
 * الصورة اللي مفيهاش أبيض ما تتقلبش.
 */
export function whiteBalance(src: Raster, strength = 0.85, maxGain = 0.5): Raster {
  const n = src.width * src.height;

  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const lum = (0.299 * src.data[p] + 0.587 * src.data[p + 1] + 0.114 * src.data[p + 2]) | 0;
    hist[lum]++;
  }
  const cut = Math.floor(n * 0.05);
  let threshold = 255;
  let acc = 0;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc >= cut) {
      threshold = v;
      break;
    }
  }

  const sum = [0, 0, 0];
  let counted = 0;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const r = src.data[p];
    const g = src.data[p + 1];
    const b = src.data[p + 2];
    if (0.299 * r + 0.587 * g + 0.114 * b < threshold) continue;
    sum[0] += r;
    sum[1] += g;
    sum[2] += b;
    counted++;
  }
  if (counted < 64) return src;

  const ref = [sum[0] / counted, sum[1] / counted, sum[2] / counted];
  const target = (ref[0] + ref[1] + ref[2]) / 3;
  if (target < 32) return src; // مفيش حاجة فاتحة تتقاس أصلاً

  const gain = ref.map((m) => {
    const raw = target / (m || 1);
    const limited = Math.min(1 + maxGain, Math.max(1 - maxGain, raw));
    return 1 + (limited - 1) * strength;
  });
  if (Math.abs(gain[0] - 1) < 0.01 && Math.abs(gain[1] - 1) < 0.01 && Math.abs(gain[2] - 1) < 0.01) {
    return src;
  }

  const out = new Uint8ClampedArray(src.data.length);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    out[p] = clamp255(src.data[p] * gain[0]);
    out[p + 1] = clamp255(src.data[p + 1] * gain[1]);
    out[p + 2] = clamp255(src.data[p + 2] * gain[2]);
    out[p + 3] = src.data[p + 3];
  }
  return { data: out, width: src.width, height: src.height };
}

/** تشبيع خفيف حوالين نفس درجة الإضاءة، عشان الصورة ما تطلعش باهتة بعد المستويات. */
export function saturate(src: Raster, amount = 1.06): Raster {
  const n = src.width * src.height;
  const out = new Uint8ClampedArray(src.data.length);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const r = src.data[p];
    const g = src.data[p + 1];
    const b = src.data[p + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    out[p] = clamp255(lum + (r - lum) * amount);
    out[p + 1] = clamp255(lum + (g - lum) * amount);
    out[p + 2] = clamp255(lum + (b - lum) * amount);
    out[p + 3] = src.data[p + 3];
  }
  return { data: out, width: src.width, height: src.height };
}

/**
 * تنشيط بسيط (unsharp mask) بعد التكبير: بيخفف الطراوة اللي بيسيبها التكبير.
 * مفيش تفاصيل بتتخلق من العدم، بس الحواف اللي موجودة بتبان أصفى.
 */
export function sharpen(src: Raster, amount = 0.35): Raster {
  const { width: w, height: h, data } = src;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        out[p] = data[p];
        out[p + 1] = data[p + 1];
        out[p + 2] = data[p + 2];
        out[p + 3] = data[p + 3];
        continue;
      }
      for (let c = 0; c < 3; c++) {
        const centre = data[p + c];
        const around =
          (data[p - 4 + c] + data[p + 4 + c] + data[p - w * 4 + c] + data[p + w * 4 + c]) / 4;
        out[p + c] = clamp255(centre + (centre - around) * amount);
      }
      out[p + 3] = data[p + 3];
    }
  }
  return { data: out, width: w, height: h };
}

export type FixResult = { image: Raster; steps: string[] };

/**
 * الرحلة كاملة: قص مربع، مقاس الكارت، ثم مستويات وتوازن لون وتشبيع وتنشيط.
 * الخطوات بترجع كنص عشان تتقال للشخص اللي رفع الصورة، مش تتخزن.
 */
export function fixProductPhoto(src: Raster, target = 800): FixResult {
  const steps: string[] = [];
  const sourceWidth = src.width;
  const sourceHeight = src.height;

  // صورة موبايل ١٢ ميجا بكسل بتاخد ذاكرة كبيرة في المعالجة، فبننزلها للنص
  // بسرعة الأول (متوسط ٤ بكسلات)، وبعدين نشوف الشغل الناعم. النتيجة واحدة
  // تقريباً والذاكرة بتقل للنص.
  let img = src;
  while (Math.min(img.width, img.height) > target * 3) img = halve(img);
  if (img.width !== sourceWidth) {
    steps.push(`اتصغرت بسرعة من ${sourceWidth}x${sourceHeight} لـ ${img.width}x${img.height} قبل المعالجة`);
  }

  if (img.width !== img.height) {
    const before = `${img.width}x${img.height}`;
    img = cropSquare(img);
    steps.push(`اتقصت مربع من النص: ${before} → ${img.width}x${img.height}`);
  }

  const side = img.width;
  if (side !== target) {
    img = resize(img, target, target);
    steps.push(
      side > target
        ? `اتصغرت من ${side} لـ ${target} بكسل`
        : `اتكبرت من ${side} لـ ${target} بكسل (التكبير بينعّم الصورة، مابيخلقش تفاصيل مش موجودة)`,
    );
  }

  img = whiteBalance(img);
  steps.push('توازن لون على أفتح ٥% من الصورة كمرجع أبيض، بحد أقصى ٥٠٪ لكل قناة');
  img = autoLevels(img);
  steps.push('مستويات تلقائية على الإضاءة: الغامق اتفتح من غير ما الألوان تتقلب');
  img = saturate(img);
  img = sharpen(img);
  steps.push('تنشيط خفيف للحواف بعد التكبير');

  return { image: img, steps };
}
