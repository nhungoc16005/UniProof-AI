import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Camera, FileText, Lock, Plus, Search, X } from 'lucide-react-native';
import { useAuth } from '../../src/context/AuthContext';
import { useTerm } from '../../src/context/TermContext';
import { extractApiError, getApiBaseUrl, mobileApi } from '../../src/lib/api';
import { getEvidenceStatusMeta, getEvidenceTypeLabel } from '../../src/lib/evidenceLabels';
import { resolveMediaUrl } from '../../src/lib/media';
import { EvidenceItem, RubricPayload } from '../../src/types';
import { theme } from '../../src/theme';

const STATUS_FILTERS: Array<{ key: string; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'DRAFT', label: 'Bản nháp' },
  { key: 'PROCESSING', label: 'Đang xử lý AI' },
  { key: 'NEEDS_HUMAN_REVIEW', label: 'Chờ duyệt' },
  { key: 'NEEDS_SUPPLEMENT', label: 'Cần bổ sung' },
  { key: 'APPROVED', label: 'Hợp lệ' },
  { key: 'REJECTED', label: 'Từ chối' },
];

export default function EvidenceListScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ criterionId?: string; criterionCode?: string }>();
  const { user } = useAuth();
  const { selectedTerm, selectedTermId, refreshTerms } = useTerm();

  const [filterKey, setFilterKey] = useState<string>('ALL');
  const [searchText, setSearchText] = useState('');
  const [items, setItems] = useState<EvidenceItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [rubric, setRubric] = useState<RubricPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const pageSize = 20;

  // Nếu từ Phiếu điểm bấm "+ Minh chứng" kèm criterionId -> mở thẳng màn create
  useEffect(() => {
    if (params.criterionId) {
      router.push({
        pathname: '/evidence/create',
        params: {
          criterionId: params.criterionId,
          criterionCode: params.criterionCode || '',
        },
      });
    }
  }, [params.criterionId, params.criterionCode, router]);

  const loadList = useCallback(
    async (targetPage = 1, append = false, quiet = false) => {
      if (!user?.id || !selectedTermId) {
        setLoading(false);
        return;
      }
      if (!quiet && !append) setLoading(true);
      if (append) setLoadingMore(true);
      setError('');
      try {
        const [evRes, rubRes] = await Promise.all([
          mobileApi.getEvidencesPage({
            studentId: user.id,
            termId: selectedTermId,
            status: filterKey === 'ALL' ? undefined : filterKey,
            search: searchText.trim() || undefined,
            page: targetPage,
            pageSize,
          }),
          append
            ? Promise.resolve(rubric)
            : mobileApi.getMyAssessments(selectedTermId),
        ]);
        setItems((prev) => (append ? [...prev, ...evRes.items] : evRes.items));
        setTotal(evRes.total);
        setPage(targetPage);
        if (rubRes) setRubric(rubRes);
      } catch (err) {
        setError(extractApiError(err).message);
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [user?.id, selectedTermId, filterKey, searchText, rubric],
  );

  useFocusEffect(
    useCallback(() => {
      void loadList(1, false, items.length > 0);
    }, [selectedTermId, filterKey, searchText]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshTerms();
    await loadList(1, false, true);
  };

  const isReturned = rubric?.submission?.status === 'RETURNED';
  const effectiveDeadline = isReturned
    ? rubric?.permissions?.effectiveDeadlines?.review?.deadline ||
      rubric?.term?.reviewDeadline
    : rubric?.permissions?.effectiveDeadlines?.submission?.deadline ||
      rubric?.term?.submissionDeadline;
  const deadlinePassed = effectiveDeadline
    ? new Date(effectiveDeadline).getTime() < Date.now()
    : false;
  const canWrite = Boolean(
    rubric?.rubricVersion && rubric?.permissions?.canEdit && !deadlinePassed,
  );

  const apiBaseUrl = getApiBaseUrl();
  const hasMore = items.length < total;

  return (
    <View style={styles.container}>
      {/* Thanh trạng thái kỳ + filter cuộn ngang */}
      <View style={styles.headerBlock}>
        <View style={styles.termRow}>
          <Text style={styles.termName} numberOfLines={1}>
            {selectedTerm ? selectedTerm.name : 'Chưa chọn học kỳ'}
          </Text>
          {!canWrite && (
            <View style={styles.lockPill}>
              <Lock size={12} color={theme.colors.textMuted} />
              <Text style={styles.lockText}>Đã khóa thêm mới</Text>
            </View>
          )}
        </View>

        <View style={styles.searchWrap}>
          <Search size={15} color={theme.colors.textMuted} />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Tìm theo tên hoạt động..."
            placeholderTextColor={theme.colors.textMuted}
            style={styles.searchInput}
          />
          {searchText ? (
            <Pressable onPress={() => setSearchText('')}>
              <X size={15} color={theme.colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          {STATUS_FILTERS.map((f) => {
            const active = f.key === filterKey;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilterKey(f.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {loading && items.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.loadingText}>Đang tải danh sách minh chứng...</Text>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
          }
          onEndReached={() => {
            if (hasMore && !loadingMore && !loading) {
              void loadList(page + 1, true, true);
            }
          }}
          onEndReachedThreshold={0.35}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <FileText size={34} color={theme.colors.textMuted} />
              <Text style={styles.emptyTitle}>Chưa có minh chứng nào</Text>
              <Text style={styles.emptySub}>
                {canWrite
                  ? 'Bấm nút bên dưới để chụp ảnh hoặc tải tài liệu minh chứng.'
                  : 'Không có hồ sơ minh chứng phù hợp bộ lọc trong kỳ này.'}
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator
                size="small"
                color={theme.colors.primary}
                style={{ marginVertical: 12 }}
              />
            ) : undefined
          }
          renderItem={({ item }) => {
            const firstFile = item.files?.[0];
            const isImage =
              firstFile?.fileType?.startsWith('image/') && firstFile?.fileUrl;
            const thumbUrl = isImage
              ? resolveMediaUrl(firstFile.fileUrl, apiBaseUrl)
              : null;
            const statusMeta = getEvidenceStatusMeta(item.status);
            const criterionCode =
              item.criterionAssessment?.criterion?.code || item.criterion?.code;

            return (
              <Pressable
                onPress={() => router.push(`/evidence/${item.id}`)}
                style={styles.card}
              >
                {thumbUrl ? (
                  <Image source={{ uri: thumbUrl }} style={styles.thumb} />
                ) : (
                  <View style={styles.thumbPlaceholder}>
                    <FileText size={22} color={theme.colors.textMuted} />
                  </View>
                )}

                <View style={styles.cardBody}>
                  <View style={styles.cardTopRow}>
                    {criterionCode ? (
                      <View style={styles.tcBadge}>
                        <Text style={styles.tcBadgeText}>TC{criterionCode}</Text>
                      </View>
                    ) : null}
                    <View
                      style={[
                        styles.statusBadge,
                        {
                          backgroundColor: statusMeta.bg,
                          borderColor: statusMeta.border,
                        },
                      ]}
                    >
                      <Text style={[styles.statusText, { color: statusMeta.text }]}>
                        {statusMeta.label}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.cardTitle} numberOfLines={2}>
                    {item.declaredActivityName || getEvidenceTypeLabel(item.evidenceType)}
                  </Text>
                  <Text style={styles.cardMeta}>
                    {getEvidenceTypeLabel(item.evidenceType)} ·{' '}
                    {new Date(item.createdAt).toLocaleDateString('vi-VN')}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {/* Nút nổi Chụp / Thêm minh chứng */}
      {canWrite && (
        <Pressable
          onPress={() => router.push('/evidence/create')}
          style={styles.fab}
        >
          <Camera size={18} color="#FFFFFF" />
          <Plus size={16} color="#FFFFFF" />
          <Text style={styles.fabText}>Chụp / Thêm</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  headerBlock: {
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  termRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 8,
  },
  termName: { flex: 1, fontSize: 13, fontWeight: '700', color: theme.colors.textSecondary },
  lockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  lockText: { fontSize: 11, fontWeight: '700', color: theme.colors.textMuted },
  searchWrap: {
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 10,
    minHeight: 38,
  },
  searchInput: { flex: 1, fontSize: 13, color: theme.colors.text },
  filterScroll: { paddingHorizontal: 16, gap: 8 },
  filterChip: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterText: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary },
  filterTextActive: { color: '#FFFFFF' },
  errorBox: {
    margin: 16,
    padding: 12,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.dangerSoft,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { fontSize: 13, color: theme.colors.danger, fontWeight: '600' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { fontSize: 13, color: theme.colors.textMuted },
  listContent: { padding: 14, paddingBottom: 92, gap: 10, flexGrow: 1 },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 56,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text },
  emptySub: { fontSize: 13, color: theme.colors.textMuted, textAlign: 'center' },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  thumb: {
    width: 68,
    height: 68,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceMuted,
  },
  thumbPlaceholder: {
    width: 68,
    height: 68,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: { flex: 1, gap: 4 },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  tcBadge: {
    backgroundColor: theme.colors.primarySoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tcBadgeText: { fontSize: 11, fontWeight: '800', color: theme.colors.primaryDark },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusText: { fontSize: 11, fontWeight: '700' },
  cardTitle: { fontSize: 14, fontWeight: '700', color: theme.colors.text, lineHeight: 19 },
  cardMeta: { fontSize: 12, color: theme.colors.textMuted },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },
  fabText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
});
