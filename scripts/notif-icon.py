"""أيقونة الإشعار الصغيرة.

الشكل جوه الشعار الأصلي (حلقة + قلب + شيفرون + خطوط سرعة + شخص على موتوسيكل)
كثيف جداً: أي محاولة لاستخراج صورة ظل منه بتطلع كتلة واحدة عند ٢٤ بكسل.
فالملف ده بيرسم الصورة الظل بنفسه بنفس الفكرة: شخص على موتوسيكل شنطة على ضهره،
بخطوط تخينة مفيش فيها تفصيلة أرفع من ٢dp، جوه مساحة آمنة ٢٢dp من ٢٤.
"""
from PIL import Image, ImageDraw

S = 1024
img = Image.new('L', (S, S), 0)
d = ImageDraw.Draw(img)

# قاعدة واحدة متينة: عجلتين مليانة ومتوصّلين بجسم الموتوسيكل
d.ellipse((205, 625, 395, 815), fill=255)
d.ellipse((645, 625, 835, 815), fill=255)
d.rounded_rectangle((280, 655, 760, 745), radius=40, fill=255)
# المقود
d.line([(700, 690), (770, 500)], fill=255, width=64)
d.line([(720, 500), (800, 500)], fill=255, width=64)
# الشخص: راس، ضهر، دراع، رجل
d.ellipse((560, 250, 720, 410), fill=255)
d.line([(640, 400), (560, 640)], fill=255, width=120)
d.line([(630, 420), (730, 510)], fill=255, width=86)
d.line([(575, 630), (690, 690)], fill=255, width=100)
# الشنطة على الضهر
d.rounded_rectangle((360, 370, 545, 585), radius=30, fill=255)

# الشكل في ٢٢dp من ٢٤، والكانفاس ٢٤dp
box = img.getbbox()
img = img.crop(box)
inner = 88  # 22/24 من 96
sc = inner / max(img.size)
img = img.resize((max(1, int(img.width*sc)), max(1, int(img.height*sc))), Image.LANCZOS)
canvas = Image.new('RGBA', (96, 96), (255, 255, 255, 0))
white = Image.new('RGBA', img.size, (255, 255, 255, 255))
white.putalpha(img)
canvas.alpha_composite(white, ((96-img.width)//2, (96-img.height)//2))
canvas.save('assets/brand/notification-icon-96.png')

# الإثبات: ٢٤ بكسل زي ما أندرويد بيرسمها
small = canvas.resize((24, 24), Image.LANCZOS)
proof = Image.new('RGB', (288 + 30 + 288, 288), (18, 18, 18))
proof.paste(small.resize((288, 288), Image.NEAREST).convert('RGB'), (0, 0))
proof.paste(canvas.resize((288, 288), Image.LANCZOS).convert('RGB'), (318, 0))
proof.save('/downloads/ui/e2e/notif-24px-vs-source.png')
print('done')
