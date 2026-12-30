import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Lock,
  Minus,
  Plus,
  Save,
  Search,
  Send,
  X,
} from 'lucide-react-native';
import { useTerm } from '../../src/context/TermContext';
import { extractApiError, mobileApi } from '../../src/lib/api';
import { getClassificationTone } from '../../src/lib/classification';
import { getCriterionEvidencePolicy } from '../../src/lib/criterionEvidencePolicy';
import {
  AssessmentPreflight,
  ConductDashboardSummary,
  Criterion,
  RubricCategory,
  RubricPayload,
} from '../../src/types';
import { theme } from '../../src/theme';

function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export default function ScoresScreen() {
  const router = useRouter();
  const { selectedTerm, selectedTermId, refreshTerms } = useTerm();

  const [rubric, setRubric] = useState<RubricPayload | null>(null);
  const [summary, setSummary] = useState<ConductDashboardSummary | null>(null);
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preflight, setPreflight] = useState<AssessmentPreflight | null>(null);
  const [preflightError, setPreflightError] = useState('');

  const loadData = useCallback(
    async (quiet = false) => {
      if (!selectedTermId) {
        setLoading(false);
        return;
      }
      if (!quiet) setLoading(true);
      setError('');
      try {
        const [meRubric, dash] = await Promise.all([
          mobileApi.getMyAssessments(selectedTermId),
          mobileApi.getConductDashboard(selectedTermId),
        ]);
        setRubric(meRubric);
        setSummary(dash);

        const initialScores: Record<string, string> = {};
        const initialExpanded: Record<string, boolean> = {};
        (meRubric.categories || []).forEach((cat, idx) => {
          const catKey = cat.id || cat.key || String(idx);
          initialExpanded[catKey] = idx === 0;
          cat.criteria.forEach((c) => {
            const val = c.assessment?.selfScore ?? c.selfScore;
            initialScores[c.id] =
              val !== null && val !== undefined ? String(val) : '';
          });
        });
        setDraftScores(initialScores);
        setExpandedKeys((prev) =>
          Object.keys(prev).length > 0 ? prev : initialExpanded,
        );
      } catch (err) {
        setError(extractApiError(err).message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedTermId],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshTerms();
    await loadData(true);
  };

  const isReturned = rubric?.submission?.status === 'RETURNED';
  const effectiveDeadline = isReturned
    ? rubric?.permissions?.effectiveDeadlines?.review?.deadline ||
      rubric?.term?.reviewDeadline
    : rubric?.permissions?.effectiveDeadlines?.submission?.deadline ||
      rubric?.term?.submissionDeadline;
  const deadlineTime = effectiveDeadline ? new Date(effectiveDeadline).getTime() : null;
  const deadlinePassed =
    deadlineTime !== null && Number.isFinite(deadlineTime) && Date.now() > deadlineTime;

  const canWrite = Boolean(
    !loading &&
      rubric?.rubricVersion &&
      rubric?.permissions?.canEdit &&
      !deadlinePassed,
  );

  const parseScore = useCallback(
    (c: Criterion): number | null => {
      const raw = (draftScores[c.id] ?? '').trim();
      if (!raw) return null;
      const num = Number(raw);
      return Number.isFinite(num) && num >= 0 && num <= c.maxScore ? num : null;
    },
    [draftScores],
  );

  const categorySelfScore = useCallback(
    (cat: RubricCategory): number => {
      const rawSum = cat.criteria.reduce((acc, c) => acc + (parseScore(c) ?? 0), 0);
      return round2(Math.min(cat.maxScore, rawSum));
    },
    [parseScore],
  );

  const selfTotal = useMemo(() => {
    if (!rubric?.categories) return 0;
    const rawTotal = rubric.categories.reduce(
      (acc, cat) => acc + categorySelfScore(cat),
      0,
    );
    return round2(Math.min(100, rawTotal));
  }, [rubric, categorySelfScore]);

  const selfTone = getClassificationTone(selfTotal);

  const updateScore = (c: Criterion, nextValue: string) => {
    setNotice('');
    setError('');
    setDraftScores((prev) => ({ ...prev, [c.id]: nextValue }));
  };

  const stepScore = (c: Criterion, delta: number) => {
    if (!canWrite) return;
    const current = parseScore(c) ?? 0;
    const next = Math.max(0, Math.min(c.maxScore, round2(current + delta)));
    updateScore(c, String(next));
  };

  const handleSave = async (quiet = false): Promise<boolean> => {
    if (!canWrite || !rubric?.categories || !selectedTermId) return false;
    const scores: Array<{ criterionId: string; score: number | null }> = [];
    for (const cat of rubric.categories) {
      for (const c of cat.criteria) {
        const raw = (draftScores[c.id] ?? '').trim();
        const score = raw === '' ? null : Number(raw);
        if (
          score !== null &&
          (!Number.isFinite(score) || score < 0 || score > c.maxScore)
        ) {
          setError(`Điểm TC${c.code} phải nằm trong khoảng 0 – ${c.maxScore}.`);
          return false;
        }
        scores.push({ criterionId: c.id, score });
      }
    }

    setSaving(true);
    setError('');
    if (!quiet) setNotice('');
    try {
      const updated = await mobileApi.saveSelfAssessments(selectedTermId, scores);
      setRubric(updated);
      if (!quiet) {
        setNotice('Đã lưu nháp điểm tự đánh giá.');
      }
      return true;
    } catch (err) {
      setError(extractApiError(err).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleOpenSubmitPreflight = async () => {
    if (!canWrite || !selectedTermId) return;
    const saved = await handleSave(true);
    if (!saved) return;
    setPreflightError('');
    try {
      const pf = await mobileApi.getAssessmentPreflight(selectedTermId);
      setPreflight(pf);
    } catch (err) {
      setError(extractApiError(err).message);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!preflight?.canSubmit || !selectedTermId || submitting) return;
    setSubmitting(true);
    setPreflightError('');
    try {
      const res = await mobileApi.submitSelfAssessment(selectedTermId);
      setPreflight(null);
      await loadData(true);
      setNotice(
        `Đã nộp phiếu thành công (${res.submittedEvidenceCount} minh chứng được gửi duyệt).`,
      );
    } catch (err) {
      setPreflightError(extractApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  const toggleCategory = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredCategories = useMemo(() => {
    const list = rubric?.categories ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list
      .map((cat) => ({
        ...cat,
        criteria: cat.criteria.filter(
          (c) =>
            `tc${c.code}`.includes(q) ||
            c.code.toLowerCase().includes(q) ||
            c.name.toLowerCase().includes(q),
        ),
      }))
      .filter((cat) => cat.criteria.length > 0);
  }, [rubric?.categories, searchQuery]);

  if (loading && !rubric) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={styles.loadingText}>Đang tải phiếu rèn luyện 16 tiêu chí...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
      >
        <View style={styles.topInfoCard}>
          <Text style={styles.termTitle}>
            {selectedTerm ? selectedTerm.name : 'Chưa chọn học kỳ'}
          </Text>
          <View style={styles.lockRow}>
            {!canWrite ? (
              <>
                <Lock size={14} color={theme.colors.textMuted} />
                <Text style={styles.lockText}>
                  {rubric?.term?.status === 'CLOSED'
                    ? 'Học kỳ đã chốt sổ — chỉ xem'
                    : deadlinePassed
                      ? 'Đã quá hạn nộp phiếu — chỉ xem'
                      : rubric?.submission?.status === 'SUBMITTED'
                        ? 'Phiếu đã nộp — đang chờ Khoa thẩm định'
                        : 'Chế độ chỉ xem'}
                </Text>
              </>
            ) : (
              <>
                <CheckCircle2 size={14} color="#047857" />
                <Text style={[styles.lockText, { color: '#047857' }]}>
                  Đang mở chỉnh sửa · Chạm -/+ hoặc gõ số để tự chấm
                </Text>
              </>
            )}
          </View>
          {summary?.officialScore !== null && summary?.officialScore !== undefined ? (
            <View style={styles.officialSummary}>
              <Text style={styles.officialSummaryLabel}>Điểm chính thức đã công bố:</Text>
              <Text style={styles.officialSummaryValue}>
                {summary.officialScore} đ ({summary.classification || '—'})
              </Text>
            </View>
          ) : null}
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <AlertCircle size={16} color={theme.colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {notice ? (
          <View style={styles.noticeBox}>
            <CheckCircle2 size={16} color="#047857" />
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {!rubric?.categories?.length ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
              Học kỳ này chưa có bộ tiêu chí Rubric được ban hành.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.searchRow}>
              <View style={styles.searchBar}>
                <Search size={16} color={theme.colors.textMuted} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Tìm tiêu chí (VD: TC5, hiến máu...)"
                  placeholderTextColor={theme.colors.textMuted}
                  style={styles.searchInput}
                />
                {searchQuery ? (
                  <Pressable onPress={() => setSearchQuery('')}>
                    <X size={16} color={theme.colors.textMuted} />
                  </Pressable>
                ) : null}
              </View>
              <Pressable
                onPress={() => {
                  const allOpen = (rubric?.categories ?? []).every((cat, idx) =>
                    Boolean(expandedKeys[cat.id || cat.key || String(idx)]),
                  );
                  const next: Record<string, boolean> = {};
                  (rubric?.categories ?? []).forEach((cat, idx) => {
                    next[cat.id || cat.key || String(idx)] = !allOpen;
                  });
                  setExpandedKeys(next);
                }}
                style={styles.toggleAllBtn}
              >
                <Text style={styles.toggleAllText}>
                  {(rubric?.categories ?? []).every((cat, idx) =>
                    Boolean(expandedKeys[cat.id || cat.key || String(idx)]),
                  )
                    ? 'Thu gọn'
                    : 'Mở hết'}
                </Text>
              </Pressable>
            </View>
            {filteredCategories.map((cat, idx) => {
            const catKey = cat.id || cat.key || String(idx);
            const isExpanded = Boolean(searchQuery.trim()) || Boolean(expandedKeys[catKey]);
            const catSelf = categorySelfScore(cat);
            const hasOfficialInCat = cat.criteria.some(
              (c) => c.assessment?.officialScore !== null && c.assessment?.officialScore !== undefined,
            );
            const catOfficial = hasOfficialInCat
              ? round2(
                  Math.min(
                    cat.maxScore,
                    cat.criteria.reduce((s, c) => s + Number(c.assessment?.officialScore ?? 0), 0),
                  ),
                )
              : null;

            return (
              <View key={catKey} style={styles.categoryCard}>
                <Pressable
                  onPress={() => toggleCategory(catKey)}
                  style={styles.categoryHeader}
                >
                  <View style={styles.categoryTitleWrap}>
                    <Text style={styles.categoryName}>{cat.name}</Text>
                    <Text style={styles.categoryScore}>
                      Tự chấm: <Text style={styles.categoryScoreBold}>{catSelf}</Text> /{' '}
                      {cat.maxScore} đ
                      {catOfficial !== null ? (
                        <Text style={{ color: '#047857', fontWeight: '800' }}>
                          {'  '}· Chốt: {catOfficial}đ
                        </Text>
                      ) : null}
                    </Text>
                  </View>
                  {isExpanded ? (
                    <ChevronDown size={20} color={theme.colors.textSecondary} />
                  ) : (
                    <ChevronRight size={20} color={theme.colors.textSecondary} />
                  )}
                </Pressable>

                {isExpanded && (
                  <View style={styles.criteriaList}>
                    {cat.criteria.map((c) => {
                      const policy = getCriterionEvidencePolicy(c);
                      const evCount = c.assessment?.evidences?.length ?? 0;
                      const hasGrounding =
                        (c.confirmedActivities?.length ?? 0) > 0 ||
                        (c.clubGroundings?.length ?? 0) > 0;
                      const officialScore = c.assessment?.officialScore;
                      const officialReason = c.assessment?.officialReason;
                      const step = c.maxScore % 1 !== 0 ? 0.5 : 1;

                      return (
                        <View key={c.id} style={styles.criterionCard}>
                          <View style={styles.criterionTop}>
                            <View style={styles.tcPill}>
                              <Text style={styles.tcPillText}>TC{c.code}</Text>
                            </View>
                            <View
                              style={[
                                styles.policyPill,
                                policy.kind === 'AUTO_SYNC'
                                  ? { backgroundColor: '#EEF2FF' }
                                  : policy.kind === 'DEFAULT_PASS'
                                    ? { backgroundColor: '#ECFDF5' }
                                    : { backgroundColor: '#FFFBEB' },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.policyPillText,
                                  policy.kind === 'AUTO_SYNC'
                                    ? { color: '#4338CA' }
                                    : policy.kind === 'DEFAULT_PASS'
                                      ? { color: '#047857' }
                                      : { color: '#B45309' },
                                ]}
                              >
                                {policy.badgeLabel}
                              </Text>
                            </View>
                            <Text style={styles.maxScoreText}>Tối đa {c.maxScore}đ</Text>
                          </View>

                          <Text style={styles.criterionName}>{c.name}</Text>
                          {(c.description || (c.subRules?.length ?? 0) > 0) ? (
                            <View style={styles.descWrap}>
                              {c.description ? (
                                <Text
                                  style={styles.criterionDesc}
                                  numberOfLines={expandedRules[c.id] ? undefined : 2}
                                >
                                  {c.description}
                                </Text>
                              ) : null}
                              {expandedRules[c.id] && (c.subRules ?? []).map((rule, rIdx) => (
                                <Text key={rIdx} style={styles.subRuleText}>
                                  • {rule}
                                </Text>
                              ))}
                              {(c.description?.length > 90 || (c.subRules?.length ?? 0) > 0) && (
                                <Pressable
                                  onPress={() =>
                                    setExpandedRules((prev) => ({
                                      ...prev,
                                      [c.id]: !prev[c.id],
                                    }))
                                  }
                                >
                                  <Text style={styles.ruleToggleText}>
                                    {expandedRules[c.id] ? 'Thu gọn quy định' : 'Xem quy định chi tiết'}
                                  </Text>
                                </Pressable>
                              )}
                            </View>
                          ) : null}

                          {/* Hiển thị ghi nhận sẵn trong tiêu chí */}
                          {hasGrounding && (
                            <View style={styles.groundingOkBox}>
                              <Text style={styles.groundingOkTitle}>
                                Đã được ghi nhận — không cần nộp thừa:
                              </Text>
                              {(c.clubGroundings ?? []).map((cl) => (
                                <Text key={cl.id} style={styles.groundingLine}>
                                  • {cl.organizationName} ({cl.roleTitle})
                                </Text>
                              ))}
                              {(c.confirmedActivities ?? []).map((act) => (
                                <Text key={act.id} style={styles.groundingLine}>
                                  • {act.name}
                                  {act.formRole ? ` (${act.formRole})` : ''}
                                </Text>
                              ))}
                            </View>
                          )}

                          {(c.academicGroundings ?? []).map((ac, i) =>
                            ac.summaryItems?.length ? (
                              <View key={i} style={styles.academicBox}>
                                {ac.summaryItems.map((line, j) => (
                                  <Text key={j} style={styles.academicLine}>
                                    • {line}
                                  </Text>
                                ))}
                              </View>
                            ) : null,
                          )}

                          {/* Điều khiển nhập điểm bằng ngón tay */}
                          <View style={styles.scoreControlRow}>
                            <View style={styles.stepperGroup}>
                              <Pressable
                                disabled={!canWrite}
                                onPress={() => stepScore(c, -step)}
                                style={[
                                  styles.stepBtn,
                                  !canWrite && styles.btnDisabled,
                                ]}
                                accessibilityLabel={`Giảm điểm TC${c.code}`}
                              >
                                <Minus size={18} color={theme.colors.text} />
                              </Pressable>
                              <TextInput
                                value={draftScores[c.id] ?? ''}
                                onChangeText={(v) => updateScore(c, v.replace(',', '.'))}
                                editable={canWrite}
                                keyboardType="decimal-pad"
                                placeholder="0"
                                placeholderTextColor={theme.colors.textMuted}
                                style={[
                                  styles.scoreInput,
                                  !canWrite && styles.scoreInputReadonly,
                                ]}
                              />
                              <Pressable
                                disabled={!canWrite}
                                onPress={() => stepScore(c, step)}
                                style={[
                                  styles.stepBtn,
                                  !canWrite && styles.btnDisabled,
                                ]}
                                accessibilityLabel={`Tăng điểm TC${c.code}`}
                              >
                                <Plus size={18} color={theme.colors.text} />
                              </Pressable>
                            </View>

                            <View style={styles.quickChips}>
                              <Pressable
                                disabled={!canWrite}
                                onPress={() => updateScore(c, '0')}
                                style={[
                                  styles.quickChip,
                                  draftScores[c.id] === '0' && styles.quickChipActive,
                                  !canWrite && styles.btnDisabled,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.quickChipText,
                                    draftScores[c.id] === '0' && styles.quickChipTextActive,
                                  ]}
                                >
                                  0đ
                                </Text>
                              </Pressable>
                              <Pressable
                                disabled={!canWrite}
                                onPress={() => updateScore(c, String(c.maxScore))}
                                style={[
                                  styles.quickChip,
                                  draftScores[c.id] === String(c.maxScore) &&
                                    styles.quickChipActive,
                                  !canWrite && styles.btnDisabled,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.quickChipText,
                                    draftScores[c.id] === String(c.maxScore) &&
                                      styles.quickChipTextActive,
                                  ]}
                                >
                                  {c.maxScore}đ
                                </Text>
                              </Pressable>
                            </View>
                          </View>

                          {/* Minh chứng cho tiêu chí bắt buộc */}
                          {policy.required && (
                            <View style={styles.evidenceSection}>
                              <View style={styles.evidenceRow}>
                                <Text style={styles.evidenceCountText}>
                                  Minh chứng đính kèm: {evCount}
                                </Text>
                                <Pressable
                                  onPress={() =>
                                    router.push({
                                      pathname: '/(tabs)/evidence',
                                      params: {
                                        criterionId: c.id,
                                        criterionCode: c.code,
                                      },
                                    })
                                  }
                                  style={styles.addEvidenceBtn}
                                >
                                  <FilePlus2 size={15} color={theme.colors.primary} />
                                  <Text style={styles.addEvidenceText}>+ Minh chứng</Text>
                                </Pressable>
                              </View>
                              {(c.assessment?.evidences ?? []).map((ev) => (
                                <Pressable
                                  key={ev.id}
                                  onPress={() => router.push(`/evidence/${ev.id}`)}
                                  style={styles.attachedEvChip}
                                >
                                  <Text style={styles.attachedEvText} numberOfLines={1}>
                                    • {ev.declaredActivityName || 'Hồ sơ minh chứng'}
                                  </Text>
                                  <ChevronRight size={14} color={theme.colors.primary} />
                                </Pressable>
                              ))}
                            </View>
                          )}

                          {/* Điểm chính thức & lý do nếu có */}
                          {(officialScore !== null && officialScore !== undefined) ||
                          officialReason ? (
                            <View style={styles.officialBox}>
                              <Text style={styles.officialScoreLine}>
                                Khoa/Trường chốt:{' '}
                                <Text style={styles.officialScoreBold}>
                                  {officialScore ?? '—'} / {c.maxScore} đ
                                </Text>
                              </Text>
                              {officialReason ? (
                                <Text style={styles.officialReasonText}>
                                  Lý do: {officialReason}
                                </Text>
                              ) : null}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          })}
          </>
        )}
      </ScrollView>

      {/* Thanh hành động ghim cố định dưới đáy — 1 hàng gọn */}
      <View style={styles.bottomBar}>
        <View style={styles.totalCompact}>
          <View style={styles.totalScoreLine}>
            <Text style={styles.totalNumber}>{selfTotal}</Text>
            <Text style={styles.totalMax}>/100đ</Text>
            <View
              style={[
                styles.rankPill,
                { backgroundColor: selfTone.bg, borderColor: selfTone.border },
              ]}
            >
              <Text style={[styles.rankPillText, { color: selfTone.text }]}>
                {selfTone.label}
              </Text>
            </View>
          </View>
          <Text style={styles.totalSub}>
            {summary?.officialScore !== null && summary?.officialScore !== undefined
              ? `Chính thức: ${summary.officialScore}đ`
              : canWrite
                ? 'Điểm tự chấm'
                : 'Chỉ xem'}
          </Text>
        </View>

        {canWrite ? (
          <View style={styles.actionRow}>
            <Pressable
              disabled={saving || submitting}
              onPress={() => void handleSave(false)}
              style={[styles.saveBtn, (saving || submitting) && styles.btnDisabled]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={theme.colors.primary} />
              ) : (
                <>
                  <Save size={15} color={theme.colors.primary} />
                  <Text style={styles.saveBtnText}>Lưu</Text>
                </>
              )}
            </Pressable>

            <Pressable
              disabled={saving || submitting}
              onPress={() => void handleOpenSubmitPreflight()}
              style={[styles.submitBtn, (saving || submitting) && styles.btnDisabled]}
            >
              <Send size={15} color="#FFFFFF" />
              <Text style={styles.submitBtnText}>Nộp phiếu</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Bottom Sheet Preflight Xác nhận nộp */}
      <Modal
        visible={Boolean(preflight)}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!submitting) setPreflight(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !submitting && setPreflight(null)}
          />
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Kiểm tra trước khi nộp</Text>
              <Pressable
                onPress={() => !submitting && setPreflight(null)}
                style={styles.modalCloseBtn}
              >
                <X size={20} color={theme.colors.textMuted} />
              </Pressable>
            </View>

            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalSub}>
                Đã hoàn thành {preflight?.completedCriteria ?? 0}/
                {preflight?.totalCriteria ?? 16} tiêu chí · Tổng tự chấm: {selfTotal} đ.
              </Text>

              {(preflight?.blockers?.length ?? 0) > 0 && (
                <View style={styles.blockerBox}>
                  <Text style={styles.blockerTitle}>Chưa thể nộp:</Text>
                  {preflight?.blockers.map((b, idx) => (
                    <Text key={idx} style={styles.blockerLine}>
                      • {b}
                    </Text>
                  ))}
                </View>
              )}

              {(preflight?.warnings?.length ?? 0) > 0 && (
                <View style={styles.warningBox}>
                  <Text style={styles.warningTitle}>Cần lưu ý:</Text>
                  {preflight?.warnings.map((w, idx) => (
                    <Text key={idx} style={styles.warningLine}>
                      • {w}
                    </Text>
                  ))}
                </View>
              )}

              {preflightError ? (
                <View style={styles.blockerBox}>
                  <Text style={styles.blockerLine}>{preflightError}</Text>
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable
                disabled={submitting}
                onPress={() => setPreflight(null)}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Quay lại sửa</Text>
              </Pressable>
              {preflight?.canSubmit && (
                <Pressable
                  disabled={submitting}
                  onPress={() => void handleConfirmSubmit()}
                  style={[styles.modalConfirmBtn, submitting && styles.btnDisabled]}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalConfirmText}>Xác nhận nộp phiếu</Text>
                  )}
                </Pressable>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.background,
    gap: 10,
  },
  loadingText: { fontSize: 13, color: theme.colors.textMuted },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, paddingBottom: 24, gap: 12 },
  topInfoCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    gap: 6,
  },
  termTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text },
  lockRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  lockText: { fontSize: 12, fontWeight: '600', color: theme.colors.textMuted, flex: 1 },
  officialSummary: {
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.surfaceMuted,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  officialSummaryLabel: { fontSize: 12, color: theme.colors.textSecondary, fontWeight: '600' },
  officialSummaryValue: { fontSize: 13, color: '#047857', fontWeight: '800' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 12,
  },
  errorText: { flex: 1, fontSize: 13, color: theme.colors.danger, fontWeight: '600' },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: 12,
  },
  noticeText: { flex: 1, fontSize: 13, color: '#047857', fontWeight: '600' },
  emptyBox: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 20,
  },
  emptyText: { textAlign: 'center', color: theme.colors.textMuted, fontSize: 14 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  toggleAllBtn: {
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleAllText: { fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark },
  searchInput: { flex: 1, fontSize: 13, color: theme.colors.text },
  categoryCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: 'hidden',
  },
  categoryHeader: {
    minHeight: 58,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#F8FAFC',
  },
  categoryTitleWrap: { flex: 1, gap: 2 },
  categoryName: { fontSize: 14, fontWeight: '800', color: theme.colors.text },
  categoryScore: { fontSize: 12, color: theme.colors.textSecondary },
  categoryScoreBold: { fontWeight: '800', color: theme.colors.primaryDark },
  criteriaList: { padding: 12, gap: 12, borderTopWidth: 1, borderTopColor: theme.colors.border },
  criterionCard: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    gap: 8,
  },
  criterionTop: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  tcPill: {
    backgroundColor: theme.colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tcPillText: { fontSize: 11, fontWeight: '800', color: theme.colors.primaryDark },
  policyPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  policyPillText: { fontSize: 11, fontWeight: '700' },
  maxScoreText: { marginLeft: 'auto', fontSize: 12, fontWeight: '700', color: theme.colors.textMuted },
  criterionName: { fontSize: 14, fontWeight: '700', color: theme.colors.text, lineHeight: 19 },
  descWrap: { gap: 4 },
  criterionDesc: { fontSize: 12, color: theme.colors.textSecondary, lineHeight: 17 },
  subRuleText: { fontSize: 12, color: theme.colors.textMuted, lineHeight: 17, paddingLeft: 4 },
  ruleToggleText: { fontSize: 12, fontWeight: '700', color: theme.colors.primary },
  groundingOkBox: {
    backgroundColor: '#ECFDF5',
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: 8,
    gap: 2,
  },
  groundingOkTitle: { fontSize: 11, fontWeight: '800', color: '#047857' },
  groundingLine: { fontSize: 12, color: '#065F46' },
  academicBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    padding: 8,
    gap: 2,
  },
  academicLine: { fontSize: 12, color: '#1E40AF' },
  scoreControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  stepperGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreInput: {
    width: 58,
    height: 44,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
  },
  scoreInputReadonly: { backgroundColor: '#F1F5F9', color: theme.colors.textSecondary },
  quickChips: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  quickChip: {
    minWidth: 44,
    height: 44,
    paddingHorizontal: 10,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickChipActive: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primary,
  },
  quickChipText: { fontSize: 13, fontWeight: '700', color: theme.colors.textSecondary },
  quickChipTextActive: { color: theme.colors.primaryDark },
  evidenceSection: {
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    gap: 6,
  },
  evidenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  attachedEvChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.surface,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
  },
  attachedEvText: { flex: 1, fontSize: 12, fontWeight: '600', color: theme.colors.text },
  evidenceCountText: { fontSize: 12, color: theme.colors.textSecondary, fontWeight: '600' },
  addEvidenceBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  addEvidenceText: { fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark },
  officialBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 8,
    gap: 2,
  },
  officialScoreLine: { fontSize: 12, color: theme.colors.textSecondary },
  officialScoreBold: { fontWeight: '800', color: theme.colors.text },
  officialReasonText: { fontSize: 12, color: '#B45309', fontWeight: '600' },
  bottomBar: {
    backgroundColor: theme.colors.surface,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  totalCompact: { flex: 1, gap: 1 },
  totalScoreLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  totalNumber: { fontSize: 17, fontWeight: '800', color: theme.colors.primaryDark },
  totalMax: { fontSize: 12, fontWeight: '700', color: theme.colors.textMuted },
  totalSub: { fontSize: 11, fontWeight: '600', color: theme.colors.textMuted },
  rankPill: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 999,
    borderWidth: 1,
  },
  rankPillText: { fontSize: 10, fontWeight: '800' },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  saveBtn: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  saveBtnText: { fontSize: 13, fontWeight: '700', color: theme.colors.primary },
  submitBtn: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  submitBtnText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  btnDisabled: { opacity: 0.45 },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  modalSheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '78%',
    gap: 10,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.border,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.text },
  modalCloseBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScroll: { flexGrow: 0 },
  modalScrollContent: { gap: 10, paddingBottom: 8 },
  modalSub: { fontSize: 13, color: theme.colors.textSecondary, fontWeight: '600' },
  blockerBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 12,
    gap: 4,
  },
  blockerTitle: { fontSize: 13, fontWeight: '800', color: theme.colors.danger },
  blockerLine: { fontSize: 13, color: '#991B1B' },
  warningBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
    gap: 4,
  },
  warningTitle: { fontSize: 13, fontWeight: '800', color: '#B45309' },
  warningLine: { fontSize: 13, color: '#92400E' },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalCancelBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: { fontSize: 14, fontWeight: '700', color: theme.colors.textSecondary },
  modalConfirmBtn: {
    flex: 1.4,
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalConfirmText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
});
