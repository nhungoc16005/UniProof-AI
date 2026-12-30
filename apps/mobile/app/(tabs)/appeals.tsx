import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Send,
  X,
  XCircle,
} from 'lucide-react-native';
import { useTerm } from '../../src/context/TermContext';
import { extractApiError, getStoredToken, mobileApi } from '../../src/lib/api';
import { compressImageIfNeeded, readFileAsRawBase64 } from '../../src/lib/media';
import { AppealAttachmentItem, AppealItem, Criterion, RubricPayload } from '../../src/types';
import { theme } from '../../src/theme';

interface DraftAttachment {
  id: string;
  name: string;
  mime: string;
  base64: string;
  previewUri?: string;
}

export default function AppealsScreen() {
  const { selectedTerm, selectedTermId, refreshTerms } = useTerm();

  const [appeals, setAppeals] = useState<AppealItem[]>([]);
  const [rubric, setRubric] = useState<RubricPayload | null>(null);
  const [token, setToken] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Form state
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('');
  const [criterionModalOpen, setCriterionModalOpen] = useState(false);
  const [content, setContent] = useState('');
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [fileBusy, setFileBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Attachment preview modal
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(
    null,
  );
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (!selectedTermId) {
        setLoading(false);
        return;
      }
      if (!quiet) setLoading(true);
      setError('');
      try {
        const [appealList, rub, storedToken] = await Promise.all([
          mobileApi.getAppeals(selectedTermId),
          mobileApi.getMyAssessments(selectedTermId),
          getStoredToken(),
        ]);
        setAppeals(appealList);
        setRubric(rub);
        setToken(storedToken || '');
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
    setSelectedAssessmentId('');
    setContent('');
    setAttachments([]);
    setNotice('');
    void load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshTerms();
    await load(true);
  };

  const revision = rubric?.publication?.revision;
  const canAppeal = Boolean(rubric?.permissions?.canAppeal && revision);
  const appealDeadline =
    rubric?.permissions?.effectiveDeadlines?.appeal?.deadline ||
    rubric?.term?.appealDeadline;

  const appealableCriteria = useMemo<Criterion[]>(() => {
    const all = rubric?.categories?.flatMap((cat) => cat.criteria) ?? [];
    return all.filter(
      (c) =>
        c.assessment?.officialScore !== null &&
        c.assessment?.officialScore !== undefined,
    );
  }, [rubric]);

  const selectedCriterion = useMemo(
    () =>
      appealableCriteria.find((c) => c.assessment?.id === selectedAssessmentId) ||
      null,
    [appealableCriteria, selectedAssessmentId],
  );

  const closedReason = useMemo(() => {
    if (!rubric?.publication) {
      return 'Cổng phúc khảo mở sau khi Phòng CTSV công bố kết quả.';
    }
    if (rubric?.term?.status === 'CLOSED') {
      return 'Học kỳ đã chốt sổ — không thể gửi thêm đơn phúc khảo.';
    }
    if (appealDeadline && new Date(appealDeadline).getTime() < Date.now()) {
      return `Đã quá hạn phúc khảo (${new Date(appealDeadline).toLocaleString('vi-VN')}).`;
    }
    if (!rubric?.permissions?.canAppeal) {
      return 'Cổng phúc khảo hiện đang đóng hoặc hồ sơ không thuộc diện phúc khảo.';
    }
    return '';
  }, [rubric, appealDeadline]);

  const appendImage = async (rawUri: string, name?: string) => {
    if (attachments.length >= 3) {
      Alert.alert('Giới hạn tệp', 'Tối đa 3 tệp đính kèm cho mỗi đơn phúc khảo.');
      return;
    }
    const compressed = await compressImageIfNeeded(rawUri, 1600);
    const { base64 } = await readFileAsRawBase64(compressed);
    setAttachments((prev) =>
      prev.length >= 3
        ? prev
        : [
            ...prev,
            {
              id: `${Date.now()}-${Math.random()}`,
              name: name || `phuc_khao_${Date.now()}.jpg`,
              mime: 'image/jpeg',
              base64,
              previewUri: compressed,
            },
          ],
    );
  };

  const handleCamera = async () => {
    if (attachments.length >= 3) {
      Alert.alert('Giới hạn tệp', 'Đã đủ tối đa 3 tệp đính kèm.');
      return;
    }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Cần quyền Camera', 'Vui lòng cấp quyền Camera để chụp ảnh.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (res.canceled || !res.assets?.length) return;
    setFileBusy(true);
    try {
      await appendImage(res.assets[0].uri, `camera_${Date.now()}.jpg`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xử lý được ảnh.');
    } finally {
      setFileBusy(false);
    }
  };

  const handleLibrary = async () => {
    const remaining = 3 - attachments.length;
    if (remaining <= 0) {
      Alert.alert('Giới hạn tệp', 'Đã đủ tối đa 3 tệp đính kèm.');
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Cần quyền Thư viện', 'Vui lòng cấp quyền Thư viện ảnh.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
      allowsMultipleSelection: true,
      selectionLimit: remaining,
    });
    if (res.canceled || !res.assets?.length) return;
    setFileBusy(true);
    try {
      for (const asset of res.assets.slice(0, remaining)) {
        await appendImage(asset.uri, asset.fileName || `anh_${Date.now()}.jpg`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xử lý được ảnh.');
    } finally {
      setFileBusy(false);
    }
  };

  const handlePdf = async () => {
    if (attachments.length >= 3) {
      Alert.alert('Giới hạn tệp', 'Đã đủ tối đa 3 tệp đính kèm.');
      return;
    }
    const res = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.length) return;
    const asset = res.assets[0];
    setFileBusy(true);
    try {
      const { base64 } = await readFileAsRawBase64(asset.uri);
      setAttachments((prev) =>
        prev.length >= 3
          ? prev
          : [
              ...prev,
              {
                id: `${Date.now()}-${Math.random()}`,
                name: asset.name || `phuc_khao_${Date.now()}.pdf`,
                mime: 'application/pdf',
                base64,
              },
            ],
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được tệp PDF.');
    } finally {
      setFileBusy(false);
    }
  };

  const handleSubmit = () => {
    if (!canAppeal || !revision || submitting) return;
    if (!selectedAssessmentId) {
      setError('Vui lòng chọn tiêu chí cần phúc khảo.');
      return;
    }
    if (content.trim().length < 5) {
      setError('Vui lòng nhập lý do phúc khảo rõ ràng (ít nhất 5 ký tự).');
      return;
    }
    Alert.alert(
      'Xác nhận gửi đơn phúc khảo',
      `Bạn chắc chắn muốn gửi phúc khảo cho TC${selectedCriterion?.code} (Bản công bố ${revision})?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Gửi đơn',
          onPress: async () => {
            setSubmitting(true);
            setError('');
            setNotice('');
            try {
              await mobileApi.createAppeal({
                publicationRevision: revision,
                criterionAssessmentId: selectedAssessmentId,
                content: content.trim(),
                ...(attachments.length > 0
                  ? {
                      attachments: attachments.map((a) => ({
                        name: a.name,
                        mime: a.mime,
                        base64: a.base64,
                      })),
                    }
                  : {}),
              });
              setSelectedAssessmentId('');
              setContent('');
              setAttachments([]);
              setNotice('Đã gửi đơn phúc khảo thành công.');
              await load(true);
            } catch (err) {
              setError(extractApiError(err).message);
            } finally {
              setSubmitting(false);
            }
          },
        },
      ],
    );
  };

  const handleOpenAttachment = async (appealId: string, att: AppealAttachmentItem) => {
    const url = mobileApi.getAppealAttachmentUrl(appealId, att.id);
    setDownloadingFileId(att.id);
    setError('');
    try {
      const safeName = att.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const target = new File(Paths.cache, `appeal_${att.id}_${safeName}`);
      const downloaded = await File.downloadFileAsync(url, target, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        idempotent: true,
      });
      if (att.mime.startsWith('image/')) {
        setPreviewImage({ url: downloaded.uri, name: att.name });
      } else {
        await File.preview(downloaded, { title: att.name, mimeType: att.mime });
      }
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setDownloadingFileId(null);
    }
  };

  if (loading && !rubric) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={styles.loadingText}>Đang tải thông tin phúc khảo...</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
        }
      >
        <View style={styles.termCard}>
          <Text style={styles.termName}>
            {selectedTerm ? selectedTerm.name : 'Chưa chọn học kỳ'}
          </Text>
          {appealDeadline ? (
            <Text style={styles.deadlineText}>
              Hạn phúc khảo: {new Date(appealDeadline).toLocaleString('vi-VN')}
            </Text>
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

        {/* Trạng thái cổng hoặc Form gửi đơn */}
        {!canAppeal ? (
          <View style={styles.closedBox}>
            <Clock size={18} color="#B45309" />
            <Text style={styles.closedText}>{closedReason}</Text>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Gửi đơn phúc khảo (Bản công bố {revision})
            </Text>

            <Text style={styles.label}>Chọn tiêu chí cần phúc khảo</Text>
            <Pressable
              onPress={() => setCriterionModalOpen(true)}
              style={styles.selectBtn}
            >
              <Text style={styles.selectText} numberOfLines={2}>
                {selectedCriterion
                  ? `TC${selectedCriterion.code}: ${selectedCriterion.name} (${selectedCriterion.assessment?.officialScore}đ)`
                  : 'Chạm để chọn tiêu chí...'}
              </Text>
              <ChevronDown size={18} color={theme.colors.textMuted} />
            </Pressable>

            <Text style={styles.label}>Lý do / Giải trình</Text>
            <TextInput
              value={content}
              onChangeText={setContent}
              placeholder="Nêu rõ lý do đề nghị xem xét lại điểm..."
              placeholderTextColor={theme.colors.textMuted}
              multiline
              style={styles.textArea}
            />

            <Text style={styles.label}>
              Tệp đính kèm ({attachments.length}/3 — tối đa 8 MB/tệp)
            </Text>
            <View style={styles.pickRow}>
              <Pressable
                disabled={fileBusy || attachments.length >= 3}
                onPress={() => void handleCamera()}
                style={[
                  styles.pickBtn,
                  attachments.length >= 3 && { opacity: 0.45 },
                ]}
              >
                <Camera size={16} color={theme.colors.primary} />
                <Text style={styles.pickText}>Chụp ảnh</Text>
              </Pressable>
              <Pressable
                disabled={fileBusy || attachments.length >= 3}
                onPress={() => void handleLibrary()}
                style={[
                  styles.pickBtn,
                  attachments.length >= 3 && { opacity: 0.45 },
                ]}
              >
                <ImageIcon size={16} color={theme.colors.primary} />
                <Text style={styles.pickText}>Thư viện</Text>
              </Pressable>
              <Pressable
                disabled={fileBusy || attachments.length >= 3}
                onPress={() => void handlePdf()}
                style={[
                  styles.pickBtn,
                  attachments.length >= 3 && { opacity: 0.45 },
                ]}
              >
                <FileText size={16} color={theme.colors.primary} />
                <Text style={styles.pickText}>PDF</Text>
              </Pressable>
            </View>

            {attachments.length > 0 && (
              <View style={styles.attRow}>
                {attachments.map((att) => (
                  <View key={att.id} style={styles.attChip}>
                    {att.previewUri ? (
                      <Image source={{ uri: att.previewUri }} style={styles.attThumb} />
                    ) : (
                      <View style={styles.attPdfThumb}>
                        <FileText size={18} color={theme.colors.danger} />
                      </View>
                    )}
                    <Pressable
                      onPress={() =>
                        setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                      }
                      style={styles.attRemove}
                    >
                      <X size={12} color="#FFFFFF" />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            <Pressable
              disabled={submitting || fileBusy}
              onPress={handleSubmit}
              style={[
                styles.submitBtn,
                (submitting || fileBusy) && { opacity: 0.5 },
              ]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Send size={16} color="#FFFFFF" />
                  <Text style={styles.submitText}>Gửi đơn phúc khảo</Text>
                </>
              )}
            </Pressable>
          </View>
        )}

        {/* Danh sách đơn phúc khảo đã gửi */}
        <Text style={styles.sectionTitle}>Lịch sử đơn phúc khảo ({appeals.length})</Text>

        {appeals.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              Bạn chưa gửi đơn phúc khảo nào trong học kỳ này.
            </Text>
          </View>
        ) : (
          appeals.map((a) => {
            const isAccepted = a.status === 'ACCEPTED';
            const isRejected = a.status === 'REJECTED';
            const statusLabel = isAccepted
              ? a.stage === 'REPUBLISHED'
                ? 'Đã công bố lại'
                : a.stage === 'SENT'
                  ? 'Chờ CTSV công bố'
                  : 'Đã chấp thuận'
              : isRejected
                ? 'Đã bác đơn'
                : 'Chờ Khoa xử lý';
            const feedback = a.resolutionNote || a.reviewNote;

            return (
              <View key={a.id} style={styles.appealCard}>
                <View style={styles.appealTop}>
                  <Text style={styles.appealTitle} numberOfLines={2}>
                    {a.criterion
                      ? `TC${a.criterion.code}: ${a.criterion.name}`
                      : 'Đề nghị xem lại kết quả'}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      isAccepted
                        ? { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }
                        : isRejected
                          ? { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }
                          : { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
                    ]}
                  >
                    {isAccepted ? (
                      <CheckCircle2 size={12} color="#047857" />
                    ) : isRejected ? (
                      <XCircle size={12} color="#B91C1C" />
                    ) : (
                      <Clock size={12} color="#B45309" />
                    )}
                    <Text
                      style={[
                        styles.statusText,
                        isAccepted
                          ? { color: '#047857' }
                          : isRejected
                            ? { color: '#B91C1C' }
                            : { color: '#B45309' },
                      ]}
                    >
                      {statusLabel}
                    </Text>
                  </View>
                </View>

                <Text style={styles.appealMeta}>
                  Bản {a.publicationRevision ?? '—'} ·{' '}
                  {new Date(a.createdAt).toLocaleDateString('vi-VN')}
                  {a.publishedScore !== null && a.publishedScore !== undefined
                    ? ` · Điểm công bố: ${a.publishedScore}đ`
                    : ''}
                </Text>

                <View style={styles.quoteBox}>
                  <Text style={styles.quoteLabel}>Giải trình của bạn:</Text>
                  <Text style={styles.quoteBody}>{a.content}</Text>
                </View>

                {feedback ? (
                  <View style={styles.feedbackBox}>
                    <Text style={styles.feedbackLabel}>Phản hồi của Khoa:</Text>
                    <Text style={styles.feedbackBody}>{feedback}</Text>
                  </View>
                ) : null}

                {/* So sánh trước / sau phúc khảo */}
                {a.comparison ? (
                  <View style={styles.compBox}>
                    <Text style={styles.compTitle}>
                      So sánh kết quả (Bản {a.publicationRevision} → Bản{' '}
                      {a.comparison.revision})
                    </Text>
                    <View style={styles.compRow}>
                      <Text style={styles.compLabel}>Điểm mục:</Text>
                      <Text style={styles.compVal}>
                        {a.publishedScore ?? '—'} → {a.comparison.score ?? '—'} đ
                      </Text>
                    </View>
                    <View style={styles.compRow}>
                      <Text style={styles.compLabel}>Tổng điểm:</Text>
                      <Text style={styles.compVal}>
                        {a.comparison.beforeTotal ?? '—'} → {a.comparison.total ?? '—'} đ
                      </Text>
                    </View>
                    <View style={styles.compRow}>
                      <Text style={styles.compLabel}>Xếp loại:</Text>
                      <Text style={styles.compVal}>
                        {a.comparison.beforeClassification || '—'} →{' '}
                        {a.comparison.classification || '—'}
                      </Text>
                    </View>
                  </View>
                ) : null}

                {/* Tệp đính kèm */}
                {(a.attachments?.length ?? 0) > 0 && (
                  <View style={styles.attList}>
                    {a.attachments!.map((att) => (
                      <Pressable
                        key={att.id}
                        disabled={downloadingFileId === att.id}
                        onPress={() => void handleOpenAttachment(a.id, att)}
                        style={styles.attLink}
                      >
                        <Paperclip size={14} color={theme.colors.primary} />
                        <Text style={styles.attLinkText} numberOfLines={1}>
                          {downloadingFileId === att.id
                            ? 'Đang mở...'
                            : att.name}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Modal chọn tiêu chí phúc khảo */}
      <Modal
        visible={criterionModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCriterionModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setCriterionModalOpen(false)}
          />
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Chọn tiêu chí phúc khảo</Text>
              <Pressable
                onPress={() => setCriterionModalOpen(false)}
                style={styles.modalClose}
              >
                <X size={20} color={theme.colors.textMuted} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.modalList}>
              {appealableCriteria.map((c) => {
                const aid = c.assessment?.id || '';
                const filed = Boolean(c.assessment?.appealFiled);
                const active = aid === selectedAssessmentId;
                return (
                  <Pressable
                    key={c.id}
                    disabled={filed}
                    onPress={() => {
                      setSelectedAssessmentId(aid);
                      setCriterionModalOpen(false);
                    }}
                    style={[
                      styles.modalItem,
                      active && styles.modalItemActive,
                      filed && { opacity: 0.45 },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.modalItemText}>
                        TC{c.code}: {c.name}
                      </Text>
                      <Text style={styles.modalItemSub}>
                        Điểm công bố: {c.assessment?.officialScore} đ
                        {filed ? ' · Đã nộp phúc khảo ở bản này' : ''}
                      </Text>
                    </View>
                    {active && <Check size={17} color={theme.colors.primary} />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal xem ảnh đính kèm kèm Bearer token */}
      <Modal
        visible={Boolean(previewImage)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
      >
        <View style={styles.fullModal}>
          <Pressable
            onPress={() => setPreviewImage(null)}
            style={styles.fullClose}
          >
            <X size={24} color="#FFFFFF" />
          </Pressable>
          {previewImage ? (
            <Image
              source={{ uri: previewImage.url }}
              style={styles.fullImage}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>
    </KeyboardAvoidingView>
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
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  termCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    gap: 2,
  },
  termName: { fontSize: 14, fontWeight: '800', color: theme.colors.text },
  deadlineText: { fontSize: 12, color: theme.colors.textMuted },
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
  closedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 14,
  },
  closedText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#92400E' },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text },
  label: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary },
  selectBtn: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectText: { flex: 1, fontSize: 13, fontWeight: '600', color: theme.colors.text },
  textArea: {
    minHeight: 84,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    padding: 12,
    fontSize: 14,
    color: theme.colors.text,
    textAlignVertical: 'top',
  },
  pickRow: { flexDirection: 'row', gap: 8 },
  pickBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  pickText: { fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark },
  attRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  attChip: { width: 64, height: 64, position: 'relative' },
  attThumb: { width: 64, height: 64, borderRadius: 8 },
  attPdfThumb: {
    width: 64,
    height: 64,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: theme.colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtn: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  submitText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text, marginTop: 4 },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
  },
  emptyText: { fontSize: 13, color: theme.colors.textMuted, textAlign: 'center' },
  appealCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    gap: 8,
  },
  appealTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  appealTitle: { flex: 1, fontSize: 14, fontWeight: '800', color: theme.colors.text },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusText: { fontSize: 11, fontWeight: '700' },
  appealMeta: { fontSize: 12, color: theme.colors.textMuted },
  quoteBox: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.sm,
    padding: 10,
    gap: 2,
  },
  quoteLabel: { fontSize: 11, fontWeight: '700', color: theme.colors.textMuted },
  quoteBody: { fontSize: 13, color: theme.colors.text, lineHeight: 18 },
  feedbackBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: theme.radius.sm,
    padding: 10,
    gap: 2,
  },
  feedbackLabel: { fontSize: 11, fontWeight: '700', color: '#1D4ED8' },
  feedbackBody: { fontSize: 13, color: '#1E3A8A', lineHeight: 18 },
  compBox: {
    backgroundColor: '#ECFDF5',
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: 10,
    gap: 4,
  },
  compTitle: { fontSize: 12, fontWeight: '800', color: '#047857' },
  compRow: { flexDirection: 'row', justifyContent: 'space-between' },
  compLabel: { fontSize: 12, color: '#065F46' },
  compVal: { fontSize: 12, fontWeight: '800', color: '#065F46' },
  attList: { gap: 6 },
  attLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
  },
  attLinkText: { flex: 1, fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  modalSheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    maxHeight: '75%',
    gap: 10,
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modalTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.text },
  modalClose: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  modalList: { gap: 8, paddingBottom: 16 },
  modalItem: {
    minHeight: 54,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalItemActive: { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primary },
  modalItemText: { fontSize: 13, fontWeight: '700', color: theme.colors.text },
  modalItemSub: { fontSize: 11, color: theme.colors.textMuted },
  fullModal: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  fullImage: { width: '100%', height: '82%' },
});
