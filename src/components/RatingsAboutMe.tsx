import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Card, Divider, H2, P } from './ui';
import { dayTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { ratingsAboutMe, type RatingAboutMe as Row } from '../lib/ratings';

/**
 * What people said about the signed-in person. The rule is that a rating is
 * visible to the person it is about, with no blocking and no threshold, so this
 * is a plain list and nothing else.
 */
export function RatingsAboutMe({ role, shopId }: { role: 'customer' | 'courier' | 'shop'; shopId?: string | null }) {
  const { t, text } = useI18n();
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    ratingsAboutMe(role, shopId)
      .catch(() => [])
      .then((found) => {
        if (!alive) return;
        setRows(found);
        setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [role, shopId]);

  if (!loaded || rows.length === 0) return null;

  return (
    <Card>
      <H2 style={text}>{t('myRatingsTitle')}</H2>
      {rows.map((row, index) => (
        <View key={row.id} style={{ gap: 4 }}>
          {index > 0 ? <Divider /> : null}
          <P style={text}>
            {row.stars} ★
            {row.from === 'courier'
              ? ` · ${t('ratingFromCourier')}`
              : row.from === 'shop'
                ? ` · ${t('ratingFromShop')}`
                : ''}
          </P>
          {row.note ? (
            <P muted style={text}>
              {row.note}
            </P>
          ) : null}
          <P muted style={text}>
            {dayTime(row.created_at)}
          </P>
        </View>
      ))}
    </Card>
  );
}
