import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { createKilterGenClient } from '@boardsesh/kiltergen-client';
import type { BoardName } from '@boardsesh/shared-schema';
import { Icon } from '../Icon';
import { Text } from '../Text';
import { useGradeFormat } from '../../hooks/use-grade-format';
import { useTheme } from '../../providers/theme-provider';
import { spacing } from '../../theme/tokens';
import { renderDifficulty } from '../../lib/boardsesh-grade-display';
import { kilterGenBoardForEditor, kilterGenServerUrl } from '../create-climb/kiltergen-editor';
import { summarizeGradeDistribution } from './kiltergen-grade';

type KilterGenGradeEstimateProps = {
  boardName: string;
  layoutId: number;
  sizeId: number;
  setIds: string;
  frames: string;
  angle: number;
};

/**
 * KilterGen's grade for this climb, from its holds alone: a separate,
 * experimental line in the Boardsesh grade section. Renders nothing unless the
 * bundle points at a KilterGen server (developer builds only) and the climb is
 * on a board KilterGen knows. On Kilter's own scale, like the crowd's grade,
 * not the cross-board one. See docs/integrations/kiltergen.md.
 */
export const KilterGenGradeEstimate = memo(function KilterGenGradeEstimate({
  boardName,
  layoutId,
  sizeId,
  setIds,
  frames,
  angle,
}: KilterGenGradeEstimateProps) {
  const { t } = useTranslation('climbs');
  const { systemColors } = useTheme();
  const { gradeFormat } = useGradeFormat();
  const url = kilterGenServerUrl();
  const client = useMemo(() => (url ? createKilterGenClient({ baseUrl: url }) : null), [url]);
  const board = useMemo(
    () =>
      client
        ? kilterGenBoardForEditor({
            // Any other board name is refused by kilterGenBoardFor, so the cast only widens the input.
            boardName: boardName as BoardName,
            layoutId,
            sizeId,
            setIds,
            angle,
          })
        : null,
    [client, boardName, layoutId, sizeId, setIds, angle],
  );
  const enabled = client !== null && board !== null && frames.length > 0;
  const query = useQuery({
    queryKey: ['kiltergen-grade', url, board?.layoutId, board?.sizeId, frames, angle],
    queryFn: ({ signal }) => client!.grade({ frames, angle, board: board! }, signal),
    enabled,
    staleTime: Infinity,
    retry: false,
  });

  const summary = useMemo(
    () => (query.data ? summarizeGradeDistribution(query.data.grade.distribution) : null),
    [query.data],
  );
  if (!enabled) return null;

  let gradeLabel = '–';
  let gradeColor: string | undefined;
  let detail: string;
  if (query.data && summary) {
    const grade = renderDifficulty(query.data.grade.difficulty, gradeFormat, boardName);
    gradeLabel = grade?.label ?? query.data.grade.name;
    gradeColor = grade?.color;
    const low = renderDifficulty(summary.low, gradeFormat, boardName)?.label;
    const high = renderDifficulty(summary.high, gradeFormat, boardName)?.label;
    detail =
      low && high && low !== high
        ? t('boardseshGrade.kilterGen.detailRange', { angle, low, high })
        : t('boardseshGrade.kilterGen.detail', { angle });
  } else if (query.isError) {
    detail = t('boardseshGrade.kilterGen.failed');
  } else {
    detail = t('boardseshGrade.kilterGen.loading');
  }

  return (
    <View style={styles.root} testID="kiltergen-grade-estimate">
      <View style={styles.row}>
        <View style={styles.glyph}>
          <Icon name="info" size={16} color={systemColors.secondaryLabel} />
        </View>
        <View style={styles.label}>
          <Text variant="subheadline">{t('boardseshGrade.kilterGen.label')}</Text>
          <Text variant="caption1" color={systemColors.secondaryLabel}>
            {detail}
          </Text>
        </View>
        <Text
          variant="title3"
          style={[styles.grade, { color: gradeColor ?? systemColors.secondaryLabel }]}
          numberOfLines={1}
        >
          {gradeLabel}
        </Text>
      </View>
      {query.data?.noMatchProbability != null ? (
        <Text variant="footnote" color={systemColors.secondaryLabel}>
          {t('boardseshGrade.kilterGen.note', { percent: Math.round(query.data.noMatchProbability * 100) })}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    gap: spacing[2],
    paddingTop: spacing[3],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[2],
  },
  glyph: {
    width: 20,
    alignItems: 'center',
    paddingTop: 2,
  },
  label: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  grade: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    minWidth: 56,
  },
});
