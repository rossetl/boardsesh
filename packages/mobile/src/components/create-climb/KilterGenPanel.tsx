import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AccessibleTextInput as TextInput } from '../AccessibleTextInput';
import { AppMenu } from '../AppMenu';
import type { AppMenuAction } from '../AppMenu.types';
import { Button } from '../Button';
import { Stepper } from '../Stepper';
import { Text } from '../Text';
import { useTheme } from '../../providers/theme-provider';
import { borderRadius, cardCorners, spacing } from '../../theme/tokens';
import { gradeBars, parseHandHolds } from './kiltergen-editor';
import type { KilterGenActions } from './use-kiltergen';

const CHART_HEIGHT = 96;

type KilterGenPanelProps = {
  kilterGen: KilterGenActions;
  /** Whether the board has holds to complete. */
  hasHolds: boolean;
};

/** '6b/V4' → '6b': the Font half fits under a narrow bar. */
function shortGrade(name: string): string {
  return name.split('/')[0] ?? name;
}

/**
 * The climb editor's AI mode, under the board: Generate and Complete, the
 * grade / angle / hand-hold selectors KilterGen samples with, and the grade
 * distribution KilterGen's grader predicts for the climb on the board.
 */
export const KilterGenPanel = memo(function KilterGenPanel({ kilterGen, hasHolds }: KilterGenPanelProps) {
  const { t } = useTranslation('climbs');
  const { systemColors } = useTheme();
  const { settings, options, estimate, estimating, busy } = kilterGen;

  // The grade is picked from a popup menu: Any, then every grade KilterGen knows.
  const anyLabel = t('mobile.create.kilterGen.any');
  const gradeLabel =
    settings.grade === null
      ? anyLabel
      : (options.grades.find((g) => g.difficultyId === settings.grade)?.name ?? anyLabel);
  const gradeActions = useMemo<AppMenuAction[]>(
    () => [
      { label: anyLabel, selected: settings.grade === null },
      ...options.grades.map((g) => ({ label: g.name, selected: g.difficultyId === settings.grade })),
    ],
    [anyLabel, options.grades, settings.grade],
  );
  const onGradeIndex = useCallback(
    (index: number) => kilterGen.setGrade(index === 0 ? null : (options.grades[index - 1]?.difficultyId ?? null)),
    [kilterGen, options.grades],
  );

  const angleIndex = Math.max(0, options.angles.indexOf(settings.angle));
  const formatAngle = useCallback(
    (index: number) => `${options.angles[index] ?? settings.angle}°`,
    [options.angles, settings.angle],
  );
  const onAngle = useCallback(
    (index: number) => kilterGen.setAngle(options.angles[index] ?? settings.angle),
    [kilterGen, options.angles, settings.angle],
  );

  // The hand-hold count is typed; empty means any.
  const { minHandHolds, maxHandHolds } = options;
  const [holdsText, setHoldsText] = useState(settings.handHolds === null ? '' : String(settings.handHolds));
  useEffect(() => {
    setHoldsText((text) => {
      const shown = parseHandHolds(text, minHandHolds, maxHandHolds, false).value;
      return shown === settings.handHolds ? text : settings.handHolds === null ? '' : String(settings.handHolds);
    });
  }, [settings.handHolds, minHandHolds, maxHandHolds]);
  const onHoldsText = useCallback(
    (text: string) => {
      const parsed = parseHandHolds(text, minHandHolds, maxHandHolds, false);
      setHoldsText(parsed.text);
      if (parsed.text === '' || parsed.value !== null) kilterGen.setHandHolds(parsed.value);
    },
    [kilterGen, minHandHolds, maxHandHolds],
  );
  const onHoldsDone = useCallback(() => {
    const parsed = parseHandHolds(holdsText, minHandHolds, maxHandHolds, true);
    setHoldsText(parsed.text);
    kilterGen.setHandHolds(parsed.value);
  }, [holdsText, kilterGen, minHandHolds, maxHandHolds]);

  const nameById = useMemo(() => new Map(options.grades.map((g) => [g.difficultyId, g.name])), [options.grades]);
  const bars = useMemo(
    () => (estimate ? gradeBars(estimate.grade.distribution, (id) => shortGrade(nameById.get(id) ?? String(id))) : []),
    [estimate, nameById],
  );

  const card = [styles.card, { backgroundColor: systemColors.background }];
  return (
    <View style={styles.root} testID="kiltergen-panel">
      <View style={styles.actions}>
        <Button
          title={t('mobile.create.kilterGen.generate')}
          onPress={kilterGen.generate}
          loading={busy}
          disabled={busy}
          style={styles.action}
          testID="kiltergen-generate"
        />
        <Button
          title={t('mobile.create.kilterGen.complete')}
          variant="tonal"
          onPress={kilterGen.complete}
          disabled={busy || !hasHolds}
          style={styles.action}
          testID="kiltergen-complete"
        />
      </View>

      <View style={card}>
        <View style={styles.row}>
          <Text
            variant="body"
            style={styles.rowLabel}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {t('mobile.create.kilterGen.grade')}
          </Text>
          <AppMenu
            label={gradeLabel}
            accessibilityLabel={`${t('mobile.create.kilterGen.grade')}, ${gradeLabel}`}
            actions={gradeActions}
            onSelectIndex={onGradeIndex}
          />
        </View>
        <Stepper
          label={t('mobile.create.kilterGen.angle')}
          value={angleIndex}
          min={0}
          max={Math.max(0, options.angles.length - 1)}
          onChange={onAngle}
          formatValue={formatAngle}
        />
        <View style={styles.row}>
          <Text variant="body" style={styles.rowLabel}>
            {t('mobile.create.kilterGen.handHolds')}
          </Text>
          <TextInput
            value={holdsText}
            onChangeText={onHoldsText}
            onBlur={onHoldsDone}
            onSubmitEditing={onHoldsDone}
            placeholder={anyLabel}
            placeholderTextColor={systemColors.secondaryLabel}
            keyboardType="number-pad"
            returnKeyType="done"
            maxLength={2}
            selectTextOnFocus
            accessibilityLabel={t('mobile.create.kilterGen.handHolds')}
            accessibilityHint={t('mobile.create.kilterGen.handHoldsHint', { min: minHandHolds, max: maxHandHolds })}
            testID="kiltergen-hand-holds"
            style={[styles.number, { color: systemColors.label, backgroundColor: systemColors.tertiaryBackground }]}
          />
        </View>
      </View>

      <View style={[card, styles.prediction]} testID="kiltergen-prediction">
        <Text variant="headline">{t('mobile.create.kilterGen.prediction')}</Text>
        {estimate ? (
          <>
            <Text variant="subheadline" color={systemColors.secondaryLabel}>
              {t('mobile.create.kilterGen.predictionAt', { grade: estimate.grade.name, angle: estimate.angle })}
              {estimating ? ` · ${t('mobile.create.kilterGen.estimating')}` : ''}
            </Text>
            <View
              style={styles.chart}
              accessible
              accessibilityLabel={bars
                .map((b) => `${nameById.get(b.difficultyId) ?? b.label} ${Math.round(b.probability * 100)}%`)
                .join(', ')}
            >
              {bars.map((bar) => (
                <View key={bar.difficultyId} style={styles.column}>
                  <Text variant="caption2" color={systemColors.secondaryLabel} numberOfLines={1}>
                    {bar.probability >= 0.05 ? `${Math.round(bar.probability * 100)}` : ''}
                  </Text>
                  <View
                    style={[
                      styles.bar,
                      {
                        height: Math.max(2, bar.share * CHART_HEIGHT),
                        backgroundColor: bar.top ? systemColors.accent : systemColors.fill,
                      },
                    ]}
                  />
                  <Text
                    variant="caption2"
                    color={bar.top ? systemColors.label : systemColors.secondaryLabel}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {bar.label}
                  </Text>
                </View>
              ))}
            </View>
            {estimate.noMatchProbability !== null ? (
              <Text variant="footnote" color={systemColors.secondaryLabel}>
                {t('mobile.create.kilterGen.noMatch', { percent: Math.round(estimate.noMatchProbability * 100) })}
              </Text>
            ) : null}
          </>
        ) : (
          <Text variant="subheadline" color={systemColors.secondaryLabel}>
            {estimating ? t('mobile.create.kilterGen.estimating') : t('mobile.create.kilterGen.noPrediction')}
          </Text>
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    paddingHorizontal: spacing[4],
    paddingTop: spacing[3],
    gap: spacing[3],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
    minHeight: 44,
    gap: spacing[3],
  },
  rowLabel: {
    flex: 1,
    minWidth: 0,
  },
  number: {
    minWidth: 88,
    minHeight: 40,
    paddingHorizontal: spacing[3],
    borderRadius: borderRadius.full,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: spacing[3],
  },
  action: {
    flex: 1,
  },
  card: {
    ...cardCorners,
    paddingVertical: spacing[1],
  },
  prediction: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    gap: spacing[2],
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    marginTop: spacing[1],
  },
  column: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  bar: {
    alignSelf: 'stretch',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
});
