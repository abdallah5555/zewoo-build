import { supabase } from './supabase';

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export type WaConversation = {
  wa_phone: string;
  name: string;
  phone: string;
  handler: 'bot' | 'human';
  state: 'open' | 'done';
  unread_count: number;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_direction: 'in' | 'out' | null;
  messages_count: number;
  orders_count: number;
};

export type WaMessage = {
  id: string;
  wa_phone: string;
  direction: 'in' | 'out';
  author: 'customer' | 'bot' | 'human';
  body: string | null;
  kind: string;
  wamid: string | null;
  status: string | null;
  error: string | null;
  created_at: string;
};

export type WaThread = {
  conversation: {
    wa_phone: string;
    name: string;
    phone: string;
    handler: 'bot' | 'human';
    state: 'open' | 'done';
    unread_count: number;
    last_message_at: string | null;
  } | null;
  messages: WaMessage[];
};

export type WaHandoff = {
  id: number;
  wa_phone: string;
  case_id: string | null;
  reason: string | null;
  status: 'open' | 'taken' | 'done';
  created_at: string;
  last_customer_message: string | null;
  /** المجموعة اللي التحويل بيتحسب فيها: مشكلة، استرجاع فلوس، … (المفاتيح إنجليزي، الاسم عربي) */
  reason_group: string;
  reason_group_label: string;
  /** سبب التحويل بالعربي، جاهز للعرض. مش بنعرض الـ case id ولا نص الرسالة الخام. */
  reason_label: string;
};

/** التحويلات اللي البوت وعد فيها العميل إن حد هيكلمه. */
export const waHandoffs = (onlyOpen = true) => call<WaHandoff[]>('ops_wa_handoffs', { p_only_open: onlyOpen });

export const waHandoffSet = (id: number, status: 'open' | 'taken' | 'done') =>
  call<unknown>('ops_wa_handoff_set', { p_id: id, p_status: status });

export const waConversations = (search?: string | null, filter?: string | null) =>
  call<WaConversation[]>('ops_wa_conversations', { p_search: search || null, p_filter: filter || null });

/** Reading a conversation clears its unread count. */
export const waThread = (phone: string) => call<WaThread>('ops_wa_thread', { p_phone: phone });

export const waSetHandler = (phone: string, handler: 'bot' | 'human') =>
  call<unknown>('ops_wa_set_handler', { p_phone: phone, p_handler: handler });

export const waSetState = (phone: string, state: 'open' | 'done') =>
  call<unknown>('ops_wa_set_state', { p_phone: phone, p_state: state });

/**
 * A person answering. The token that can send as the business never leaves the
 * server, so this goes through the same function Meta calls.
 */
export type WaSendResult = {
  ok: boolean;
  wamid: string | null;
  /** الرسالة اللي تتعرض للإدارة: عربي، بتقول إيه اللي حصل وإيه اللي يعمله. */
  message?: string | null;
  /** كود واتساب الأصلي: للفريق، تحت الجملة العربية. */
  code?: string | null;
  error?: string | null;
};

const GENERIC_SEND_FAILURE = 'الرسالة مابعتتش من واتساب. جرّب تاني، ولو بتتكرر ابعت الكود اللي تحت للفريق.';

export async function waReply(phone: string, text: string): Promise<WaSendResult> {
  const { data, error } = await supabase.functions.invoke('whatsapp-verify', {
    body: { action: 'reply', phone, text },
  });

  if (error) {
    let body: any = null;
    try {
      body = await (error as any)?.context?.json?.();
    } catch (_) {
      body = null;
    }
    return {
      ok: false,
      wamid: null,
      message: body?.message ?? GENERIC_SEND_FAILURE,
      code: body?.code ?? null,
      error: body?.error ?? (error as any)?.message ?? null,
    };
  }

  const result = (data ?? {}) as any;
  if (result.ok === false) {
    return {
      ok: false,
      wamid: null,
      message: result.message ?? GENERIC_SEND_FAILURE,
      code: result.code ?? null,
      error: result.error ?? result.reason ?? null,
    };
  }
  return { ok: true, wamid: result.wamid ?? null };
}

/** "٢:٣٤ م" is not how the admin reads times; keep it short and local. */
export function waTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const two = (n: number) => String(n).padStart(2, '0');
  const clock = `${two(date.getHours())}:${two(date.getMinutes())}`;
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return clock;
  return `${two(date.getDate())}/${two(date.getMonth() + 1)} ${clock}`;
}
