"""بيبني كل أيقونات التطبيق من الشعار الجديد في assets/brand/zewoo-lockup.png.

الصورة القديمة (assets/brand/icon-source.jpg، المندوب على الموتوسيكل جوه قلب)
اتشالت من الريبو، والاسكريبت ده كان بيبني منها، فكان هيرجّع العلامة القديمة
لأي أيقونة تتولّد بعد كده. الشعار الوحيد اللي بيتقرا منه دلوقتي هو اللوك-أب
الشفاف.

- الأيقونة الصغيرة للإشعار: أبيض على شفاف، لأن أندرويد بيرسمها قالب أبيض
  ومش بيدعم ألوان. لو حطينا الصورة الملوّنة تطلع مربع رمادي.
- الأيقونة الكبيرة والأيقونة اللي على الشاشة: الصورة الملوّنة زي ما هي.
"""
from PIL import Image, ImageFilter
import os

SRC = 'assets/brand/zewoo-lockup.png'
OUT = 'assets/brand'

def content_mask(img):
    """كل حاجة مش خلفية فاتحة."""
    rgb = img.convert('RGB')
    px = rgb.load()
    w, h = rgb.size
    mask = Image.new('L', (w, h), 0)
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if not (r > 236 and g > 236 and b > 232):
                mp[x, y] = 255
    return mask

def square(img):
    w, h = img.size
    side = min(w, h)
    return img.crop(((w - side)//2, (h - side)//2, (w + side)//2, (h + side)//2))

CREAM = (250, 249, 244)
src = Image.open(SRC).convert('RGBA')

def on_cream(size, fill=0.92):
    """الشعار على الخلفية الكريمية، بالعرض اللي بيسيب هامش حواليه."""
    canvas = Image.new('RGBA', (size, size), CREAM + (255,))
    w = int(size * fill)
    h = round(w * src.size[1] / src.size[0])
    art = src.resize((w, h), Image.LANCZOS)
    canvas.alpha_composite(art, ((size - w) // 2, (size - h) // 2))
    return canvas.convert('RGB')

def transparent_art(size, fill):
    """نفس الشعار على شفاف، للأيقونة التكيفية."""
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    w = int(size * fill)
    h = round(w * src.size[1] / src.size[0])
    art = src.resize((w, h), Image.LANCZOS)
    canvas.alpha_composite(art, ((size - w) // 2, (size - h) // 2))
    return canvas

# 1) الصورة الملوّنة بكل المقاسات
for name, size in [('icon-colour-1024.png', 1024), ('icon-colour-512.png', 512), ('splash-icon.png', 1024)]:
    on_cream(size).save(os.path.join(OUT, name))

# 2) الشكل الأبيض (للإشعار وللـ monochrome) من شفافية الشعار نفسه
mask = transparent_art(1024, 0.70).split()[-1]
white = Image.new('RGBA', (1024, 1024), (255, 255, 255, 0))
white.putalpha(mask)
white.save(os.path.join(OUT, 'icon-silhouette-1024.png'))
small = white.resize((96, 96), Image.LANCZOS)
small.save(os.path.join(OUT, 'notification-icon-96.png'))

# 3) الأيقونة التكيفية: المقدمة الشعار على شفاف جوه المنطقة الآمنة، والخلفية كريمي
transparent_art(1024, 0.70).save(os.path.join(OUT, 'adaptive-foreground-1024.png'))
Image.new('RGB', (1024, 1024), CREAM).save(os.path.join(OUT, 'adaptive-background-1024.png'))
print('icons built from', SRC)
