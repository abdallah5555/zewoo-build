/** جدول بيانات للوحة الإدارة: هيدر ثابت الشكل، صفوف رقيقة، وحالة فاضية واضحة. */
import { ReactNode } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';

import { color, radius, shadow } from '../../design/tokens';
import { Text } from '../Text';
import { Tap } from '../ui';

export type Column<T> = {
  key: string;
  label: string;
  width?: number | string;
  align?: 'start' | 'end';
  render: (row: T) => ReactNode;
};

export function DataTable<T>({
  columns,
  rows,
  keyOf,
  onRowPress,
  empty = 'مفيش صفوف بالفلتر ده.',
  footer,
}: {
  columns: Column<T>[];
  rows: T[];
  keyOf: (row: T) => string;
  onRowPress?: (row: T) => void;
  empty?: string;
  footer?: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const narrow = width < 900;

  if (narrow) {
    const titleCol = columns[0];
    const secondCol = columns[1]?.label ? columns[1] : null;
    const body = columns.slice(secondCol ? 2 : 1).filter((c) => c.label !== '');
    const actionCol = columns.find((c) => c.label === '');
    return (
      <View style={{ gap: 10 }}>
        {rows.length === 0 ? (
          <View style={[styles.wrap, styles.empty]}>
            <Text style={{ fontSize: 13, color: color.muted, fontWeight: '600' }}>{empty}</Text>
          </View>
        ) : (
          rows.map((row) => {
            const inner = (
              <>
                {/* صف العنوان بيلمّ نفسه: الاسم والشارة والأزرار في سطر واحد
                    على 390 بكسل بيطلعوا بره الكارت، و«التفاصيل» كانت بتتقص.
                    لو مفيش مكان، صف الأزرار بينزل سطر لوحده بدل ما يتقطع. */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', width: '100%', minWidth: 0 }}>
                  <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 0 }}>{titleCol.render(row)}</View>
                  {secondCol ? secondCol.render(row) : null}

                </View>
                {actionCol ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, justifyContent: 'flex-end' }}>
                    {actionCol.render(row)}
                  </View>
                ) : null}
                <View style={{ gap: 4, marginTop: 6 }}>
                  {body.map((col) => (
                    <View key={col.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Text style={styles.cardLabel}>{col.label}</Text>
                      <View style={{ flex: 1, alignItems: 'flex-start' }}>{col.render(row)}</View>
                    </View>
                  ))}
                </View>
              </>
            );
            return onRowPress ? (
              <Tap key={keyOf(row)} onPress={() => onRowPress(row)} accessibilityLabel={keyOf(row)}>
                <View style={styles.card}>{inner}</View>
              </Tap>
            ) : (
              <View key={keyOf(row)} style={styles.card}>{inner}</View>
            );
          })
        )}
        {footer ? <View style={{ paddingTop: 2 }}>{footer}</View> : null}
      </View>
    );
  }

  const winW = useWindowDimensions().width;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
    <View style={[styles.wrap, winW >= 700 ? { minWidth: 560 } : null]}>
      <View style={styles.head}>
        {columns.map((col) => (
          <View key={col.key} style={{ width: col.width ?? 0, flex: col.width ? undefined : 1, alignItems: col.align === 'end' ? 'flex-end' : 'flex-start' }}>
            <Text style={styles.headText}>{col.label}</Text>
          </View>
        ))}
      </View>

      {rows.length === 0 ? (
        <View style={styles.empty}>
          <Text style={{ fontSize: 13, color: color.muted, fontWeight: '600' }}>{empty}</Text>
        </View>
      ) : (
        rows.map((row, index) => {
          const cells = (
            <View style={[styles.row, index === rows.length - 1 && { borderBottomWidth: 0 }]}>
              {columns.map((col) => (
                <View key={col.key} style={{ width: col.width ?? 0, flex: col.width ? undefined : 1, alignItems: col.align === 'end' ? 'flex-end' : 'flex-start' }}>
                  {col.render(row)}
                </View>
              ))}
            </View>
          );
          return onRowPress ? (
            <Tap key={keyOf(row)} onPress={() => onRowPress(row)} accessibilityLabel={keyOf(row)}>
              {cells}
            </Tap>
          ) : (
            <View key={keyOf(row)}>{cells}</View>
          );
        })
      )}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
    </ScrollView>
  );
}

export function RowLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: color.ink2 }}>{label}</Text>
        <View style={{ transform: [{ rotate: '180deg' }] }}>
          <Text style={{ fontSize: 12, color: color.faint }}>‹</Text>
        </View>
      </View>
    </Tap>
  );
}

export function Cell({ children, strong, ltr, wrap }: { children: ReactNode; strong?: boolean; ltr?: boolean; wrap?: boolean }) {
  return (
    <Text
      // الأسماء بتلفّ سطرين بدل ما تتقطع: اسم مقصوص نصّه بيبان أرخص من أي
      // حاجة تانية في الجدول، حتى لو كل الأرقام صح.
      numberOfLines={wrap ? 2 : 1}
      style={{
        fontSize: 13,
        fontWeight: strong ? '700' : '600',
        color: strong ? color.ink : color.ink2,
        writingDirection: ltr ? 'ltr' : undefined,
        textAlign: ltr ? 'left' : 'right',
      }}>
      {children}
    </Text>
  );
}

const styles = {
  wrap: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, overflow: 'hidden' as const, ...shadow.card },
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingHorizontal: 16, height: 42, backgroundColor: color.bg, borderBottomWidth: 1, borderBottomColor: color.line },
  headText: { fontSize: 11, fontWeight: '700' as const, color: color.muted, letterSpacing: 0.6 },
  row: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingHorizontal: 16, minHeight: 52, borderBottomWidth: 1, borderBottomColor: color.line },
  empty: { paddingVertical: 34, alignItems: 'center' as const },
  card: { backgroundColor: color.surface, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, paddingHorizontal: 13, paddingVertical: 11, alignSelf: 'stretch' as const, ...shadow.card },
  cardLabel: { fontSize: 11, fontWeight: '700' as const, color: color.faint, width: 78 },
  footer: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.bg },
};
