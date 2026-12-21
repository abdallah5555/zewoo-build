import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Note, Tap } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color, space } from '../../../src/design/tokens';
import { readableDbError } from '../../../src/lib/messages';
import { opsTeamItems, TEAM_STATUS_LABEL, type TeamItem } from '../../../src/lib/team';

/**
 * صفحة «الفريق»: كل شغلة باسمها ومين عليها وحالتها وآخر تحديث.
 * الضغط على أي شغلة يفتح نتيجتها — نفس اللي اتعمل بالظبط، مش ملخص.
 *
 * الصفحة دي مقروءة من الموبايل: الأرقام فوق في صف بيلف، والشغل تحت في كروت
 * بعرض الشاشة، ومفيش أي جدول عريض محتاج سكرول أفقي.
 */
function whenLabel(iso: string): string {
  const then = new Date(iso).getTime();
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return 'دلوقتي';
  if (mins < 60) return `من ${mins} دقيقة`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `من ${hours} ساعة`;
  const days = Math.round(hours / 24);
  return `من ${days} يوم`;
}

function statusTone(status: TeamItem['status']): 'ok' | 'warn' | 'accent' {
  if (status === 'done') return 'ok';
  if (status === 'waiting') return 'warn';
  return 'accent';
}

export default function AdminTeam() {
  const [items, setItems] = useState<TeamItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setItems(await opsTeamItems());
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const counts = {
    active: items.filter((i) => i.status === 'active').length,
    waiting: items.filter((i) => i.status === 'waiting').length,
    done: items.filter((i) => i.status === 'done').length,
  };

  return (
    <AdminShell title="الفريق">
      <Text style={{ color: color.muted, marginBottom: space.sm }}>
        كل شغلة، مين عليها، وحالتها. دوس على أي شغلة تشوف نتيجتها.
      </Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }}>
        <Badge label={`شغالة ${counts.active}`} tone="accent" />
        <Badge label={`مستنية ${counts.waiting}`} tone="warn" />
        <Badge label={`خلصت ${counts.done}`} tone="ok" />
      </View>

      {error ? <Note tone="warn">{error}</Note> : null}
      {loading ? <Card><Text style={{ color: color.muted }}>بنجيب الشغل…</Text></Card> : null}

      {!loading && items.length === 0 && !error ? (
        <Card><Text style={{ color: color.muted }}>مفيش شغل مسجل دلوقتي.</Text></Card>
      ) : null}

      {items.map((item) => {
        const open = openId === item.id;
        return (
          <Card key={item.id} style={{ marginBottom: space.sm }}>
            <Tap onPress={() => setOpenId(open ? null : item.id)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
                <Text style={{ flex: 1, fontWeight: '700', color: color.ink }}>{item.title}</Text>
                <Badge label={TEAM_STATUS_LABEL[item.status]} tone={statusTone(item.status)} />
              </View>
              <Text style={{ color: color.muted, marginTop: 4 }}>
                {`${item.owner ?? 'من غير مسؤول'} · آخر تحديث ${whenLabel(item.updated_at)}`}
              </Text>
              {/* القاعدة (٢١ ديسمبر): الحالة تتحدد من دليل مش من نية. الدليل
                  ظاهر على الكارت نفسه، مش مستخبي جوه التفاصيل. */}
              <Text style={{ color: color.ink, marginTop: 4, fontSize: 12, lineHeight: 18 }}>
                {`الدليل: ${item.evidence ?? 'مفيش دليل مسجل — الحالة مش مؤكدة'}`}
              </Text>
              {!open ? <Text style={{ color: color.primaryDark, marginTop: 6 }}>اعرض النتيجة</Text> : null}
            </Tap>

            {open ? (
              <View style={{ marginTop: space.sm, gap: 6 }}>
                <Text style={{ color: color.ink, lineHeight: 22 }}>
                  {item.result ?? 'مفيش نتيجة مكتوبة على الشغلة دي لسه.'}
                </Text>
                <Btn label="اقفل" kind="secondary" small onPress={() => setOpenId(null)} />
              </View>
            ) : null}
          </Card>
        );
      })}
    </AdminShell>
  );
}
