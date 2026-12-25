import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertTriangle,
  Award,
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  ShieldCheck,
  Users,
} from 'lucide-react-native';
import { useAuth } from '../../src/context/AuthContext';
import { useTerm } from '../../src/context/TermContext';
import { extractApiError, mobileApi } from '../../src/lib/api';
import { getClassificationTone } from '../../src/lib/classification';
import { TermSelectorModal } from '../../src/components/TermSelectorModal';
import {
  ConductDashboardSummary,
  EvidenceItem,
  RubricPayload,
} from '../../src/types';
import { theme } from '../../src/theme';

function formatActivityRoleLabel(role?: string | null): string {
  if (role === 'CONSOLATION_OR_HIGHER') return 'Đạt giải từ KK trở lên';
  if (role === 'PARTICIPATED' || role === 'PARTICIPANT') return 'Tham gia';
  if (['BAN_TO_CHUC', 'BTC', 'ORGANIZER'].includes(role || '')) return 'Ban tổ chức / CTV';
  if (['CO_VU', 'CHEERLEADER'].includes(role || '')) return 'Cổ vũ';
  return role || 'Tham gia';
}

function formatCountdown(targetIso?: string | null, nowMs = Date.now()): string {
  if (!targetIso) return 'Chưa thiết lập';
  const target = new Date(targetIso).getTime();
  if (!Number.isFinite(target)) return 'Không xác định';
  const diff = target - nowMs;
  if (diff <= 0) return 'Đã hết hạn';
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  if (days > 0) return `Còn ${days} ngày ${hours} giờ`;
  if (hours > 0) return `Còn ${hours} giờ ${mins} phút`;
  return `Còn ${Math.max(1, mins)} phút`;
}

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { terms, selectedTerm, selectedTermId, selectTerm, refreshTerms } = useTerm();

  const [rubric, setRubric] = useState<RubricPayload | null>(null);
  const [summary, setSummary] = useState<ConductDashboardSummary | null>(null);
  const [supplementItems, setSupplementItems] = useState<EvidenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const loadData = useCallback(
    async (quiet = false) => {
      if (!selectedTermId) {
        setLoading(false);
        return;
      }
      if (!quiet) setLoading(true);
      setError('');
      try {
        const [meRubric, dash, suppRes] = await Promise.all([
          mobileApi.getMyAssessments(selectedTermId),
          mobileApi.getConductDashboard(selectedTermId),
          mobileApi
            .getEvidencesPage({
              studentId: user?.id,
              termId: selectedTermId,
              status: 'NEEDS_SUPPLEMENT',
              page: 1,
              pageSize: 5,
            })
            .catch(() => ({ items: [] as EvidenceItem[] })),
        ]);
        setRubric(meRubric);
        setSummary(dash);
        setSupplementItems(suppRes.items ?? []);
      } catch (err) {
        setError(extractApiError(err).message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedTermId, user?.id],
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
  const effectiveSubmission = rubric?.permissions?.effectiveDeadlines?.submission;
  const effectiveReview = rubric?.permissions?.effectiveDeadlines?.review;
  const activeDeadline = isReturned
    ? effectiveReview?.deadline || rubric?.term?.reviewDeadline
    : effectiveSubmission?.deadline || rubric?.term?.submissionDeadline;
  const hasPersonalExtension = isReturned
    ? effectiveReview?.source === 'STUDENT' || effectiveReview?.source === 'CLASS'
    : effectiveSubmission?.source === 'STUDENT' || effectiveSubmission?.source === 'CLASS';

  const countdownLabel = formatCountdown(activeDeadline, nowMs);
  const deadlinePassed = activeDeadline ? new Date(activeDeadline).getTime() < nowMs : false;

  const statusMeta = useMemo(() => {
    if (summary?.exclusionReason) {
      return { label: 'Miễn đánh giá', bg: '#F1F5F9', text: '#475569' };
    }
    if (rubric?.handoff?.recordedAbsent || summary?.notSubmittedReason) {
      return { label: 'Không nộp', bg: '#FEF2F2', text: '#B91C1C' };
    }
    if (rubric?.publication) {
      return { label: `Đã công bố (Đợt ${rubric.publication.revision})`, bg: '#ECFDF5', text: '#047857' };
    }
    if (isReturned) {
      return { label: 'Cần sửa lại', bg: '#FEF2F2', text: '#B91C1C' };
    }
    if (rubric?.submission?.status === 'SUBMITTED') {
      return { label: 'Đã nộp', bg: '#EFF6FF', text: '#1D4ED8' };
    }
    return { label: 'Bản nháp', bg: '#FFFBEB', text: '#B45309' };
  }, [rubric, summary, isReturned]);

  const selfTotal = useMemo(() => {
    if (!rubric?.categories) return 0;
    const sum = rubric.categories.reduce((acc, cat) => {
      const catSum = cat.criteria.reduce((s, c) => {
        const val = c.assessment?.selfScore;
        return s + (typeof val === 'number' && Number.isFinite(val) ? val : 0);
      }, 0);
      return acc + Math.min(cat.maxScore, catSum);
    }, 0);
    return Math.round(Math.min(100, sum) * 100) / 100;
  }, [rubric]);

  const hasOfficial =
    summary?.officialScore !== null && summary?.officialScore !== undefined;
  const officialTone = getClassificationTone(
    summary?.classification ?? (hasOfficial ? Number(summary?.officialScore) : null),
  );

  // Extract grounding records from GET /assessments/me (public fields only)
  const groundingData = useMemo(() => {
    const activities: Array<{
      id: string;
      criterionCode: string;
      name: string;
      organizer: string;
      startDate?: string;
      formRole: string | null;
      isFaculty: boolean;
    }> = [];
    const clubs: Array<{
      id: string;
      criterionCode: string;
      organizationName: string;
      roleTitle: string;
      source: string | null;
    }> = [];
    const academics: Array<{
      criterionCode: string;
      criterionName: string;
      source: string | null;
      summaryItems: string[];
    }> = [];

    const allCriteria =
      rubric?.categories?.flatMap((cat) => cat.criteria ?? []) ??
      rubric?.criteria ??
      [];

    for (const c of allCriteria) {
      for (const act of c.confirmedActivities ?? []) {
        activities.push({
          id: `${c.code}-${act.id}`,
          criterionCode: c.code,
          name: act.name,
          organizer: act.organizer,
          startDate: act.startDate,
          formRole: act.formRole,
          isFaculty: Boolean(act.facultyId),
        });
      }
      for (const cl of c.clubGroundings ?? []) {
        clubs.push({
          id: cl.id,
          criterionCode: cl.criterionCode || c.code,
          organizationName: cl.organizationName,
          roleTitle: cl.roleTitle,
          source: cl.source,
        });
      }
      for (const ac of c.academicGroundings ?? []) {
        academics.push({
          criterionCode: ac.criterionCode || c.code,
          criterionName: c.name,
          source: ac.source,
          summaryItems: ac.summaryItems ?? [],
        });
      }
    }
    activities.sort((a, b) => {
      const ta = a.startDate ? new Date(a.startDate).getTime() : 0;
      const tb = b.startDate ? new Date(b.startDate).getTime() : 0;
      return tb - ta;
    });
    return { activities, clubs, academics };
  }, [rubric]);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
    >
      {/* Header chào + chọn kỳ */}
      <View style={styles.topRow}>
        <View style={styles.greetingWrap}>
          <Text style={styles.greeting} numberOfLines={1}>
            Xin chào, {user?.fullName || 'Sinh viên'}
          </Text>
          <Text style={styles.subInfo}>
            MSSV: {user?.studentCode || '—'} · Lớp {user?.class?.code || '—'}
          </Text>
        </View>
      </View>

      <Pressable style={styles.termPickerBtn} onPress={() => setTermModalOpen(true)}>
        <View style={styles.termPickerLeft}>
          <Calendar size={17} color={theme.colors.primary} />
          <Text style={styles.termPickerText} numberOfLines={1}>
            {selectedTerm ? selectedTerm.name : 'Đang tải học kỳ...'}
          </Text>
        </View>
        <ChevronDown size={18} color={theme.colors.textMuted} />
      </Pressable>

      {error ? (
        <View style={styles.errorBox}>
          <AlertTriangle size={16} color={theme.colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {loading && !rubric ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.loadingText}>Đang tải thông tin học kỳ...</Text>
        </View>
      ) : (
        <>
          {/* Thẻ Tóm tắt Kỳ hiện tại */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryHeader}>
              <View style={[styles.statusPill, { backgroundColor: statusMeta.bg }]}>
                <Text style={[styles.statusPillText, { color: statusMeta.text }]}>
                  {statusMeta.label}
                </Text>
              </View>
              {hasPersonalExtension && (
                <View style={styles.extPill}>
                  <Text style={styles.extPillText}>Có gia hạn riêng</Text>
                </View>
              )}
            </View>

            <View style={styles.deadlineRow}>
              <Clock
                size={16}
                color={deadlinePassed ? theme.colors.danger : theme.colors.primary}
              />
              <Text
                style={[
                  styles.deadlineText,
                  deadlinePassed && { color: theme.colors.danger },
                ]}
              >
                {isReturned ? 'Hạn nộp lại: ' : 'Hạn nộp phiếu: '}
                {countdownLabel}
              </Text>
            </View>
            {activeDeadline ? (
              <Text style={styles.deadlineExact}>
                Mốc hạn: {new Date(activeDeadline).toLocaleString('vi-VN')}
              </Text>
            ) : null}

            {isReturned && rubric?.submission?.returnReason ? (
              <View style={styles.returnBanner}>
                <Text style={styles.returnTitle}>Lý do trả phiếu:</Text>
                <Text style={styles.returnBody}>{rubric.submission.returnReason}</Text>
              </View>
            ) : null}

            <View style={styles.scoreRow}>
              <View style={styles.scoreBox}>
                <Text style={styles.scoreLabel}>Điểm tự chấm</Text>
                <Text style={styles.scoreValue}>{selfTotal} đ</Text>
              </View>
              <View style={styles.scoreDivider} />
              <View style={styles.scoreBox}>
                <Text style={styles.scoreLabel}>Điểm chính thức</Text>
                {hasOfficial ? (
                  <View style={styles.officialRow}>
                    <Text style={[styles.scoreValue, { color: officialTone.text }]}>
                      {summary?.officialScore} đ
                    </Text>
                    <View
                      style={[
                        styles.rankBadge,
                        {
                          backgroundColor: officialTone.bg,
                          borderColor: officialTone.border,
                        },
                      ]}
                    >
                      <Text style={[styles.rankText, { color: officialTone.text }]}>
                        {officialTone.label}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <Text style={styles.scorePending}>Chưa công bố</Text>
                )}
              </View>
            </View>

            <Pressable
              style={styles.ctaBtn}
              onPress={() => router.push('/(tabs)/scores')}
            >
              <Text style={styles.ctaText}>
                {rubric?.permissions?.canEdit ? 'Vào tự chấm & Nộp phiếu' : 'Xem chi tiết Phiếu điểm'}
              </Text>
              <ChevronRight size={18} color="#FFFFFF" />
            </Pressable>
          </View>

          {/* Việc cần bổ sung ngay (NEEDS_SUPPLEMENT) */}
          {supplementItems.length > 0 && (
            <View style={styles.actionQueueCard}>
              <View style={styles.actionQueueHeader}>
                <AlertTriangle size={16} color="#B45309" />
                <Text style={styles.actionQueueTitle}>
                  Cần bổ sung minh chứng ({supplementItems.length})
                </Text>
              </View>
              {supplementItems.map((ev) => (
                <Pressable
                  key={ev.id}
                  onPress={() => router.push(`/evidence/${ev.id}`)}
                  style={styles.actionQueueItem}
                >
                  <Text style={styles.actionQueueName} numberOfLines={1}>
                    {ev.declaredActivityName || 'Hồ sơ cần bổ sung'}
                  </Text>
                  <ChevronRight size={16} color="#B45309" />
                </Pressable>
              ))}
            </View>
          )}

          {/* Khối Ghi nhận từ Nhà trường & Khoa */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Ghi nhận từ Nhà trường & Khoa</Text>
            <Text style={styles.sectionSub}>
              Dữ liệu đã đối soát sẵn trong kỳ — không cần nộp minh chứng lại
            </Text>
          </View>

          <View style={styles.chipsRow}>
            <View style={styles.countChip}>
              <Award size={15} color={theme.colors.primary} />
              <Text style={styles.countChipText}>
                {groundingData.activities.length} Hoạt động
              </Text>
            </View>
            <View style={styles.countChip}>
              <Users size={15} color="#047857" />
              <Text style={styles.countChipText}>
                {groundingData.clubs.length} CLB / BCS
              </Text>
            </View>
            <View style={styles.countChip}>
              <ShieldCheck size={15} color="#B45309" />
              <Text style={styles.countChipText}>
                {groundingData.academics.length} Học vụ
              </Text>
            </View>
          </View>

          {groundingData.clubs.length > 0 && (
            <View style={styles.groupBlock}>
              <Text style={styles.groupTitle}>CLB (TC4) & Ban cán sự lớp (TC14)</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalList}
              >
                {groundingData.clubs.map((cl) => (
                  <View key={cl.id} style={styles.miniCard}>
                    <View style={styles.tcBadge}>
                      <Text style={styles.tcBadgeText}>TC{cl.criterionCode}</Text>
                    </View>
                    <Text style={styles.miniTitle} numberOfLines={2}>
                      {cl.organizationName}
                    </Text>
                    <Text style={styles.miniSub}>{cl.roleTitle}</Text>
                    {cl.source ? (
                      <Text style={styles.miniSource} numberOfLines={1}>
                        Nguồn: {cl.source}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {groundingData.activities.length > 0 && (
            <View style={styles.groupBlock}>
              <Text style={styles.groupTitle}>Hoạt động đã xác nhận điểm danh</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalList}
              >
                {groundingData.activities.map((act) => (
                  <View key={act.id} style={styles.miniCard}>
                    <View style={styles.miniCardTop}>
                      <View style={styles.tcBadge}>
                        <Text style={styles.tcBadgeText}>TC{act.criterionCode}</Text>
                      </View>
                      <View
                        style={[
                          styles.levelBadge,
                          { backgroundColor: act.isFaculty ? '#EEF2FF' : '#ECFDF5' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.levelBadgeText,
                            { color: act.isFaculty ? '#4338CA' : '#047857' },
                          ]}
                        >
                          {act.isFaculty ? 'Cấp Khoa' : 'Cấp Trường'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.miniTitle} numberOfLines={2}>
                      {act.name}
                    </Text>
                    <Text style={styles.miniSub} numberOfLines={1}>
                      {act.organizer}
                    </Text>
                    <Text style={styles.miniSource}>
                      {formatActivityRoleLabel(act.formRole)}
                      {act.startDate
                        ? ` · ${new Date(act.startDate).toLocaleDateString('vi-VN')}`
                        : ''}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {groundingData.academics.length > 0 && (
            <View style={styles.groupBlock}>
              <Text style={styles.groupTitle}>Căn cứ Học vụ & Nội quy (TC1, 3, 7)</Text>
              <View style={styles.verticalList}>
                {groundingData.academics.map((ac, idx) => (
                  <View key={`${ac.criterionCode}-${idx}`} style={styles.academicCard}>
                    <View style={styles.academicHeader}>
                      <Building2 size={15} color={theme.colors.primary} />
                      <Text style={styles.academicTitle}>
                        TC{ac.criterionCode}: {ac.criterionName}
                      </Text>
                    </View>
                    {ac.summaryItems.map((line, i) => (
                      <Text key={i} style={styles.academicLine}>
                        • {line}
                      </Text>
                    ))}
                    {ac.source ? (
                      <Text style={styles.academicSource}>Nguồn: {ac.source}</Text>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>
          )}

          {groundingData.activities.length === 0 &&
            groundingData.clubs.length === 0 &&
            groundingData.academics.length === 0 && (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  Chưa có dữ liệu ghi nhận từ Nhà trường hoặc Khoa trong học kỳ này.
                </Text>
              </View>
            )}
        </>
      )}

      <TermSelectorModal
        visible={termModalOpen}
        terms={terms}
        selectedTermId={selectedTermId}
        onSelect={selectTerm}
        onClose={() => setTermModalOpen(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  greetingWrap: { flex: 1, gap: 2 },
  greeting: { fontSize: 19, fontWeight: '800', color: theme.colors.text },
  subInfo: { fontSize: 13, color: theme.colors.textSecondary, fontWeight: '600' },
  bellBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  bellBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  termPickerBtn: {
    minHeight: 46,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  termPickerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  termPickerText: { flex: 1, fontSize: 14, fontWeight: '700', color: theme.colors.text },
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
  loadingCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: { fontSize: 13, color: theme.colors.textMuted },
  summaryCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 10,
  },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  statusPillText: { fontSize: 12, fontWeight: '800' },
  extPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#EEF2FF',
  },
  extPillText: { fontSize: 11, fontWeight: '700', color: '#4338CA' },
  deadlineRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  deadlineText: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  deadlineExact: { fontSize: 12, color: theme.colors.textMuted },
  returnBanner: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 10,
    gap: 2,
  },
  returnTitle: { fontSize: 12, fontWeight: '800', color: theme.colors.danger },
  returnBody: { fontSize: 13, color: '#991B1B' },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    padding: 12,
    marginTop: 2,
  },
  scoreBox: { flex: 1, gap: 4 },
  scoreDivider: { width: 1, height: 36, backgroundColor: theme.colors.border, marginHorizontal: 12 },
  scoreLabel: { fontSize: 12, color: theme.colors.textMuted, fontWeight: '600' },
  scoreValue: { fontSize: 20, fontWeight: '800', color: theme.colors.primaryDark },
  scorePending: { fontSize: 14, fontWeight: '700', color: theme.colors.textMuted },
  officialRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  rankBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  rankText: { fontSize: 11, fontWeight: '800' },
  ctaBtn: {
    minHeight: 48,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
  ctaText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  actionQueueCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 14,
    gap: 8,
  },
  actionQueueHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionQueueTitle: { fontSize: 14, fontWeight: '800', color: '#B45309' },
  actionQueueItem: {
    minHeight: 40,
    backgroundColor: '#FFFFFF',
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  actionQueueName: { flex: 1, fontSize: 13, fontWeight: '700', color: '#92400E' },
  sectionHeader: { gap: 2, marginTop: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.text },
  sectionSub: { fontSize: 12, color: theme.colors.textMuted },
  chipsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  countChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  countChipText: { fontSize: 12, fontWeight: '700', color: theme.colors.text },
  groupBlock: { gap: 8 },
  groupTitle: { fontSize: 13, fontWeight: '700', color: theme.colors.textSecondary },
  horizontalList: { gap: 10, paddingRight: 8 },
  miniCard: {
    width: 230,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    gap: 6,
  },
  miniCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tcBadge: {
    alignSelf: 'flex-start',
    backgroundColor: theme.colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tcBadgeText: { fontSize: 11, fontWeight: '800', color: theme.colors.primaryDark },
  levelBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  levelBadgeText: { fontSize: 11, fontWeight: '700' },
  miniTitle: { fontSize: 13, fontWeight: '700', color: theme.colors.text, lineHeight: 18 },
  miniSub: { fontSize: 12, color: theme.colors.textSecondary, fontWeight: '600' },
  miniSource: { fontSize: 11, color: theme.colors.textMuted },
  verticalList: { gap: 8 },
  academicCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    gap: 4,
  },
  academicHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  academicTitle: { flex: 1, fontSize: 13, fontWeight: '700', color: theme.colors.text },
  academicLine: { fontSize: 12, color: theme.colors.textSecondary, paddingLeft: 4 },
  academicSource: { fontSize: 11, color: theme.colors.textMuted, marginTop: 2 },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
  },
  emptyText: { fontSize: 13, color: theme.colors.textMuted, textAlign: 'center' },
});
