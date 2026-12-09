import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useQueries, useQuery } from '@tanstack/react-query';
import { createKilterGenClient, type KilterGenBoard, type KilterGenClient } from '@boardsesh/kiltergen-client';
import {
  CLIMB_STATS_FOR_ANGLES,
  type ClimbStatsForAnglesEntry,
} from '@boardsesh/graphql/operations/climb-stats-for-angles';
import type { BoardName } from '@boardsesh/shared-schema';
import { Icon } from '../Icon';
import { Text } from '../Text';
import { useGradeFormat } from '../../hooks/use-grade-format';
import { useTheme } from '../../providers/theme-provider';
import { spacing } from '../../theme/tokens';
import { renderDifficulty } from '../../lib/boardsesh-grade-display';
import { kilterGenBoardForEditor, kilterGenServerUrl } from '../create-climb/kiltergen-editor';
import { offlineAwareRequest } from '../../lib/graphql/offline-request';
import { blendKilterGenWithCrowd, summarizeGradeDistribution, type AngleEvidence } from './kiltergen-grade';

type KilterGenGradeEstimateProps = {
  climbUuid: string;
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
  climbUuid,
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
  const query = useQuery(kilterGenGradeQuery(client, url, board, frames, angle, enabled));

  const summary = useMemo(
    () => (query.data ? summarizeGradeDistribution(query.data.grade.distribution) : null),
    [query.data],
  );
  if (!enabled) return null;

  const blendRow = (
    <KilterGenCrowdBlend
      client={client}
      url={url}
      board={board}
      frames={frames}
      angle={angle}
      climbUuid={climbUuid}
      boardName={boardName}
      trainedOn={query.data?.trainedOn ?? null}
      targetReady={query.isSuccess}
    />
  );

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
      {blendRow}
    </View>
  );
});

function kilterGenGradeQuery(
  client: KilterGenClient | null,
  url: string | null | undefined,
  board: KilterGenBoard | null,
  frames: string,
  angle: number,
  enabled: boolean,
) {
  return {
    queryKey: ['kiltergen-grade', url, board?.layoutId, board?.sizeId, frames, angle],
    queryFn: ({ signal }: { signal: AbortSignal }) => client!.grade({ frames, angle, board: board! }, signal),
    enabled,
    staleTime: Infinity,
    retry: false,
  };
}

type KilterGenCrowdBlendProps = {
  client: KilterGenClient | null;
  url: string | null | undefined;
  board: KilterGenBoard | null;
  frames: string;
  angle: number;
  climbUuid: string;
  boardName: string;
  trainedOn: boolean | null;
  targetReady: boolean;
};

/**
 * KilterGen + crowd: the Boardsesh blend with KilterGen as its prior, computed
 * here from the crowd's per-angle stats and KilterGen's grade at each climbed
 * angle (blendKilterGenWithCrowd). Hidden for a climb KilterGen trained on,
 * where its grade partly repeats the crowd's.
 */
function KilterGenCrowdBlend({
  client,
  url,
  board,
  frames,
  angle,
  climbUuid,
  boardName,
  trainedOn,
  targetReady,
}: KilterGenCrowdBlendProps) {
  const { t } = useTranslation('climbs');
  const { systemColors } = useTheme();
  const { gradeFormat } = useGradeFormat();
  const wanted = targetReady && trainedOn === false;
  const stats = useQuery({
    queryKey: ['kiltergen-crowd-angles', boardName, climbUuid],
    queryFn: () =>
      offlineAwareRequest<{ climbStatsForAngles: ClimbStatsForAnglesEntry[] }>(CLIMB_STATS_FOR_ANGLES, {
        boardName,
        climbUuid,
      }),
    select: (data) => data.climbStatsForAngles,
    enabled: wanted,
    staleTime: 5 * 60 * 1000,
  });
  const climbed = useMemo(
    () => (stats.data ?? []).filter((row) => row.difficultyAverage !== null && (row.ascensionistCount ?? 0) > 0),
    [stats.data],
  );
  const angles = useMemo(
    () => Array.from(new Set([angle, ...climbed.map((row) => row.angle)])).sort((a, b) => a - b),
    [angle, climbed],
  );
  const grades = useQueries({
    queries: angles.map((a) => kilterGenGradeQuery(client, url, board, frames, a, wanted && stats.isSuccess)),
    combine: (results) => ({
      pending: results.some((r) => r.isPending),
      difficulties: results.map((r) => r.data?.grade.difficulty ?? null),
    }),
  });
  const settled = stats.isSuccess && !grades.pending;
  const blend = useMemo(() => {
    if (!settled) return null;
    const evidence: AngleEvidence[] = angles.map((a, i) => {
      const row = climbed.find((r) => r.angle === a);
      return {
        angle: a,
        kilterGen: grades.difficulties[i] ?? null,
        crowdMean: row?.difficultyAverage ?? null,
        ascents: row?.ascensionistCount ?? 0,
      };
    });
    return blendKilterGenWithCrowd(angle, evidence);
  }, [settled, angles, climbed, angle, grades.difficulties]);

  if (trainedOn === true) {
    return (
      <Text variant="footnote" color={systemColors.secondaryLabel}>
        {t('boardseshGrade.kilterGen.trainedNote')}
      </Text>
    );
  }
  if (!wanted) return null;

  let gradeLabel = '–';
  let gradeColor: string | undefined;
  let detail: string;
  if (blend) {
    const grade = renderDifficulty(blend.grade, gradeFormat, boardName);
    gradeLabel = grade?.label ?? '–';
    gradeColor = grade?.color;
    const low = renderDifficulty(blend.grade - 1.2816 * blend.sd, gradeFormat, boardName)?.label ?? '–';
    const high = renderDifficulty(blend.grade + 1.2816 * blend.sd, gradeFormat, boardName)?.label ?? '–';
    detail = t('boardseshGrade.kilterGen.blendDetail', {
      angle,
      ascents: blend.ascents,
      siblings: blend.siblings,
      low,
      high,
    });
  } else if (stats.isError) {
    detail = t('boardseshGrade.kilterGen.failed');
  } else {
    detail = t('boardseshGrade.kilterGen.loading');
  }

  return (
    <View style={styles.row} testID="kiltergen-crowd-blend">
      <View style={styles.glyph}>
        <Icon name="info" size={16} color={systemColors.secondaryLabel} />
      </View>
      <View style={styles.label}>
        <Text variant="subheadline">{t('boardseshGrade.kilterGen.blendLabel')}</Text>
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
  );
}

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
