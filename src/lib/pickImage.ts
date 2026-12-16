import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

export type PickedImage = { uri: string; mimeType: string | null; file: File | null };

/**
 * على الويب بنفتح input ملف حقيقي وبننده عليه بـclick() جوه نفس دوسة المستخدم.
 *
 * ليه مش مكتبة expo-image-picker؟ نسختها للويب بتعمل input وتفتحه بـ
 * dispatchEvent(new MouseEvent('click'))، وكروم بيرفض يفتح منتقي الملفات من
 * حدث غير موثوق (مش دوسة حقيقية). فالنتيجة: مفيش نافذة، مفيش خطأ، والوعد
 * بيرجع canceled — يعني الزرار بيعدي من غير أي حاجة تحصل، وده اللي كان بيحصل
 * في رفع المستندات وصور المنتجات واللوجو.
 */
export function pickImageWeb(accept = 'image/*'): Promise<PickedImage | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    const done = (value: PickedImage | null) => {
      input.remove();
      resolve(value);
    };
    input.addEventListener('change', () => {
      const file = input.files && input.files[0] ? input.files[0] : null;
      if (!file) return done(null);
      done({ uri: URL.createObjectURL(file), mimeType: file.type || null, file });
    });
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();

    // نافذة الملفات مش بتبعت 'cancel' في كل المتصفحات. لو اتقفلت من غير
    // اختيار، الوعد كان بيفضل معلّق للأبد والزرار يفضل «بيحممّل» — والدوسة
    // التانية متعملش حاجة، وده اللي كان بيخلي أول دوسة على اللوجو تضيع.
    // لما النافذة تتقفل الصفحة بترجع لها التركيز، فبنستغل ده كإشارة:
    // لو مفيش ملف اتقرا بعد شوية، بنقفل الوعد بفاضي وبننضّف الـinput.
    const onFocus = () => {
      window.setTimeout(() => {
        if (!input.isConnected) return;
        const hasFile = Boolean(input.files && input.files[0]);
        if (!hasFile) done(null);
      }, 700);
    };
    window.addEventListener('focus', onFocus, { once: true });
  });
}

/** اختيار صورة واحدة: نفس الشكل على الموبايل والويب. */
export async function pickImage(options?: { aspect?: [number, number]; quality?: number }): Promise<PickedImage | null> {
  if (Platform.OS === 'web') return pickImageWeb();

  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error('PHOTO_ACCESS');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: options?.quality ?? 0.7,
    allowsEditing: Boolean(options?.aspect),
    aspect: options?.aspect,
  });
  if (result.canceled || !result.assets || !result.assets.length) return null;
  const asset = result.assets[0];
  const file = (asset as unknown as { file?: File }).file ?? null;
  return { uri: asset.uri, mimeType: asset.mimeType ?? null, file };
}
