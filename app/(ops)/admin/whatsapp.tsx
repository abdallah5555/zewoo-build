import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Badge, Btn, Card, Divider, Field, Note, Row } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { waConversations, waHandoffs, waHandoffSet, waTime, type WaConversation, type WaHandoff } from '../../../src/lib/waInbox';

const FILTERS = [
  { key: '', label: 'الكل' },
  { key: 'human', label: 'إنسان بيرد' },
  { key: 'unread', label: 'مش مقروءة' },
  { key: 'done', label: 'خلصت' },
];

export default function AdminWhatsApp() {
  const [rows, setRows] = useState<WaConversation[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [handoffs, setHandoffs] = useState<WaHandoff[]>([]);
  const [reasonGroup, setReasonGroup] = useState('');

  const load = useCallback(async (nextSearch = search, nextFilter = filter) => {
    try {
      setError(null);
      setRows(await waConversations(nextSearch, nextFilter));
      try {
        setHandoffs(await waHandoffs(true));
      } catch (_) {
        setHandoffs([]);
      }
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل المحادثات'));
    } finally {
      setLoading(false);
    }
  }, [search, filter]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // كل مجموعة سبب مع كروتها. الترتيب جاي من الداتابيز، واللي مش متصنّف
  // بينزل في "حاجة تانية" بدل ما يختفي.
  const handoffGroups = handoffs.reduce(
    (out, h) => {
      const key = h.reason_group || 'other';
      const label = h.reason_group_label || 'حاجة تانية';
      const found = out.find((g) => g.key === key);
      if (found) {
        found.rows.push(h);
        found.count += 1;
      } else {
        out.push({ key, label, count: 1, rows: [h] });
      }
      return out;
    },
    [] as { key: string; label: string; count: number; rows: WaHandoff[] }[],
  );

  return (
    <AdminShell
      title="واتساب"
      subtitle={`${rows.length} محادثة · ${handoffs.length} مستني رد`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={() => load()} />}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="محادثات" value={String(rows.length)} hint="على رقم البيزنس" />
        <Kpi label="مش مقروءة" value={String(rows.reduce((n, r) => n + (r.unread_count > 0 ? 1 : 0), 0))} tone={rows.some((r) => r.unread_count > 0) ? 'alert' : 'neutral'} hint="فيها رسايل جديدة" />
        <Kpi label="حد طلب يكلم حد" value={String(handoffs.length)} tone={handoffs.length ? 'alert' : 'neutral'} hint="البوت وعدهم برد" />
        <Kpi label="إنسان بيرد" value={String(rows.filter((r) => r.handler === 'human').length)} hint="مش البوت" />
      </View>

      <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
        كل اللي بيتكلم مع البوت، وكل اللي بترد عليه بنفسك.
      </Text>

      {handoffs.length > 0 ? (
        <>
          <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>حد طلب يتكلم مع حد</Text>
          <Note tone="danger">
            البوت وعد {handoffs.length} عميل إن حد هيكلمه. مفيش مكالمة بتحصل لوحدها، لازم حد يفتح ويبعت.
          </Note>

          <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted }}>مجممّعين بالسبب: افتح اللي إنت مسؤوله.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[{ key: '', label: 'الكل', count: handoffs.length }]
              .concat(handoffGroups.map((g) => ({ key: g.key, label: g.label, count: g.count })))
              .map((g) => (
                <Btn
                  key={`rg-${g.key || 'all'}`}
                  label={`${g.label} · ${g.count}`}
                  kind={reasonGroup === g.key ? 'primary' : 'secondary'}
                  small
                  onPress={() => setReasonGroup(g.key)}
                />
              ))}
          </View>

          {handoffGroups
            .filter((g) => !reasonGroup || g.key === reasonGroup)
            .map((g) => (
              <View key={`rgs-${g.key}`}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink }}>{g.label}</Text>
                {g.rows.map((h) => (
                  <Card key={`handoff-${h.id}`}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink, writingDirection: 'ltr' }}>{h.wa_phone}</Text>
                      <Badge label={h.status === 'taken' ? 'حد شغال عليه' : 'مستني'} tone={h.status === 'taken' ? 'warn' : 'danger'} />
                    </View>
                    <Row label="السبب" value={h.reason_label} />
                    <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 20 }}>{h.last_customer_message ?? 'مفيش رسالة مقروءة'}</Text>
                    <Row label="الوقت" value={waTime(h.created_at)} ltr />
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      <Btn
                        label="افتح المحادثة"
                        kind="secondary"
                        small
                        onPress={() => router.push({ pathname: '/admin/whatsapp/[phone]', params: { phone: h.wa_phone } } as any)}
                      />
                      {h.status === 'open' ? (
                        <Btn
                          label="أنا شغال عليه"
                          kind="secondary"
                          small
                          onPress={async () => { await waHandoffSet(h.id, 'taken'); load(); }}
                        />
                      ) : null}
                      <Btn
                        label="اتكلمت معاه"
                        small
                        onPress={async () => { await waHandoffSet(h.id, 'done'); load(); }}
                      />
                    </View>
                  </Card>
                ))}
              </View>
            ))}
          <Divider />
        </>
      ) : null}

      <Field
        label="دوّر بالاسم أو الرقم"
        value={search}
        onChangeText={setSearch}
        onSubmitEditing={() => load(search, filter)}
        placeholder="مثال: ٠١١١… أو أحمد"
      />
      <Btn label="دوّر" kind="secondary" onPress={() => load(search, filter)} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {FILTERS.map((f) => (
          <Btn
            key={f.key || 'all'}
            label={f.label}
            kind={filter === f.key ? 'primary' : 'secondary'}
            small
            onPress={() => { setFilter(f.key); load(search, f.key); }}
          />
        ))}
      </View>

      {error ? <Note tone="danger">{error}</Note> : null}
      {loading ? <Card><Text style={{ fontSize: 13, fontWeight: '700', color: color.muted }}>بتحممّل…</Text></Card> : null}
      {!loading && rows.length === 0 ? (
        <Note>مفيش محادثات هنا لسه. أول ما حد يبعت على رقم البيزنس، هتلاقيه في القايمة دي.</Note>
      ) : null}

      {rows.map((row) => (
        <Card key={row.wa_phone}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: color.ink, flexShrink: 1 }}>{row.name}</Text>
            {row.unread_count > 0 ? <Badge label={`${row.unread_count} جديدة`} tone="danger" /> : null}
          </View>
          <Row label="الرقم" value={row.phone} ltr />
          <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 20 }}>
            {row.last_direction === 'out' ? 'إحنا: ' : ''}
            {row.last_message_preview ?? 'مفيش رسايل'}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Badge
              label={row.handler === 'human' ? 'إنسان بيرد' : 'البوت بيرد'}
              tone={row.handler === 'human' ? 'warn' : 'chip'}
            />
            {row.state === 'done' ? <Badge label="خلصت" tone="ok" /> : null}
            {row.orders_count > 0 ? <Badge label={`${row.orders_count} أوردر`} /> : null}
          </View>
          <Row label="آخر رسالة" value={waTime(row.last_message_at)} ltr />
          <Btn
            label="افتح المحادثة"
            kind="secondary"
            onPress={() => router.push({ pathname: '/admin/whatsapp/[phone]', params: { phone: row.wa_phone } } as any)}
          />
        </Card>
      ))}
    </AdminShell>
  );
}
