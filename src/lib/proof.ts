import { supabase } from './supabase';

// إثبات التحويل: صورة من العميل، وخيط قصير بينه وبين المحل.
export type ProofMessage = {
  id: string;
  order_shop_id: string;
  author_role: 'customer' | 'shop' | 'courier';
  body: string | null;
  image_path: string | null;
  created_at: string;
};

export async function orderProofThread(orderId: string): Promise<ProofMessage[]> {
  const { data, error } = await supabase.rpc('order_proof_thread', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return ((data as ProofMessage[] | null) ?? []);
}

export async function orderProofAdd(
  orderShopId: string,
  body: string | null,
  imagePath: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('order_proof_add', {
    p_order_shop_id: orderShopId,
    p_body: body,
    p_image_path: imagePath,
  });
  if (error) throw new Error(error.message);
}

/** The customer takes their own message, and its photo, back down. */
export async function orderProofDelete(messageId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('order_proof_delete_own', { p_message_id: messageId });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

/** The row is gone first; the file is removed right after it. */
export async function proofRemove(path: string): Promise<void> {
  const { error } = await supabase.storage.from('order-proofs').remove([path]);
  if (error) throw new Error(error.message);
}

export async function proofUpload(orderId: string, file: File): Promise<string> {
  const ext = (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  const path = `${orderId}/${Date.now()}-${Math.round(Math.random() * 1e6)}.${ext}`;
  const { error } = await supabase.storage.from('order-proofs').upload(path, file, {
    contentType: file.type || 'image/jpeg',
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

// الصور خاصة، فالرابط مؤقت ومحدود بالمدة.
export async function proofUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('order-proofs').createSignedUrl(path, 600);
  if (error) return null;
  return data?.signedUrl ?? null;
}

// على الموبايل نفس المدخل بيدي اختيار من المعرض أو الكاميرا.
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const doc = (globalThis as unknown as { document?: Document }).document;
    if (!doc) {
      resolve(null);
      return;
    }
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    doc.body.appendChild(input);
    input.onchange = () => {
      const file = input.files && input.files[0] ? input.files[0] : null;
      input.remove();
      resolve(file);
    };
    input.click();
  });
}
