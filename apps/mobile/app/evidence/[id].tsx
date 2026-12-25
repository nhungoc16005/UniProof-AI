import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {
  AlertCircle,
  Camera,
  Clock,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  RotateCcw,
  Scale,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
} from 'lucide-react-native';
import { useTerm } from '../../src/context/TermContext';
import { extractApiError, getApiBaseUrl, mobileApi } from '../../src/lib/api';
import {
  getDeclaredRoleLabel,
  getEvidenceStatusMeta,
  getEvidenceTypeLabel,
} from '../../src/lib/evidenceLabels';
import { compressImageIfNeeded, readFileAsDataUrl, resolveMediaUrl } from '../../src/lib/media';
import { EvidenceAiInspectResult, EvidenceItem, RubricPayload } from '../../src/types';
import { theme } from '../../src/theme';

export default function EvidenceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { selectedTermId } = useTerm();

  const [evidence, setEvidence] = useState<EvidenceItem | null>(null);
  const [rubric, setRubric] = useState<RubricPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPreview, setAiPreview] = useState<EvidenceAiInspectResult | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  // Supplement Bottom Sheet states
  const [suppOpen, setSuppOpen] = useState(false);
  const [suppNote, setSuppNote] = useState('');
  const [suppFile, setSuppFile] = useState<{
    fileName: string;
    fileType: string;
    dataUrl: string;
    previewUri?: string;
  } | null>(null);
  const [suppBusy, setSuppBusy] = useState(false);
  const [suppError, setSuppError] = useState('');

  const load = useCallback(
    async (quiet = false) => {
      if (!id) return;
      if (!quiet) setLoading(true);
      setError('');
      try {
        const [ev, rub] = await Promise.all([
          mobileApi.getEvidenceById(id),
          selectedTermId
            ? mobileApi.getMyAssessments(selectedTermId).catch(() => null)
            : Promise.resolve(null),
        ]);
        setEvidence(ev);
        if (rub) setRubric(rub);
      } catch (err) {
        setError(extractApiError(err).message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id, selectedTermId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Poll nhẹ mỗi 4 giây khi AI đang xử lý
  const isAiRunning =
    evidence?.status === 'PROCESSING' ||
    evidence?.aiAnalysisStatus === 'QUEUED' ||
    evidence?.aiAnalysisStatus === 'PROCESSING';

  useEffect(() => {
    if (!id || !isAiRunning) return;
    const timer = setInterval(() => {
      void load(true);
    }, 4000);
    return () => clearInterval(timer);
  }, [id, isAiRunning, load]);

  const apiBaseUrl = getApiBaseUrl();
  const statusMeta = getEvidenceStatusMeta(evidence?.status || 'DRAFT');
  const criterionCode =
    evidence?.criterionAssessment?.criterion?.code || evidence?.criterion?.code;
  const criterionName =
    evidence?.criterionAssessment?.criterion?.name || evidence?.criterion?.name;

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

  const canWithdraw =
    canWrite &&
    Boolean(
      evidence &&
        [
          'PROCESSING',
          'PLAUSIBLE',
          'NEEDS_HUMAN_REVIEW',
          'NEEDS_SUPPLEMENT',
          'VERIFIED',
        ].includes(evidence.status),
    );

  const canDelete =
    canWrite &&
    Boolean(evidence && (evidence.status === 'DRAFT' || evidence.status === 'WITHDRAWN'));

  const canSubmitDraft =
    canWrite &&
    Boolean(
      evidence &&
        (evidence.status === 'DRAFT' || evidence.status === 'WITHDRAWN') &&
        (evidence.files?.length ?? 0) > 0,
    );

  const handleSubmitDraft = () => {
    if (!evidence || actionBusy) return;
    Alert.alert(
      'Gửi duyệt minh chứng',
      'Gửi hồ sơ minh chứng này để hệ thống và Cán bộ Khoa thẩm định?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Gửi duyệt',
          onPress: async () => {
            setActionBusy(true);
            setError('');
            try {
              const updated = await mobileApi.submitEvidence(evidence.id);
              setEvidence(updated);
              setNotice('Đã gửi minh chứng để xét duyệt.');
            } catch (err) {
              setError(extractApiError(err).message);
            } finally {
              setActionBusy(false);
            }
          },
        },
      ],
    );
  };

  const handleTestAi = async () => {
    if (!evidence || aiBusy) return;
    setAiBusy(true);
    setError('');
    try {
      const res = await mobileApi.testEvidenceAi(evidence.id);
      setAiPreview(res);
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setAiBusy(false);
    }
  };

  const handleWithdraw = () => {
    if (!evidence || actionBusy) return;
    Alert.alert(
      'Rút minh chứng',
      'Bạn có chắc muốn rút hồ sơ minh chứng này khỏi hàng chờ duyệt?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Rút minh chứng',
          style: 'destructive',
          onPress: async () => {
            setActionBusy(true);
            setError('');
            try {
              const updated = await mobileApi.withdrawEvidence(evidence.id);
              setEvidence(updated);
              setNotice('Đã rút hồ sơ minh chứng.');
            } catch (err) {
              setError(extractApiError(err).message);
            } finally {
              setActionBusy(false);
            }
          },
        },
      ],
    );
  };

  const handleDelete = () => {
    if (!evidence || actionBusy) return;
    Alert.alert(
      'Xóa minh chứng',
      'Minh chứng sẽ bị xóa vĩnh viễn và không thể khôi phục. Tiếp tục?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: async () => {
            setActionBusy(true);
            setError('');
            try {
              await mobileApi.deleteEvidence(evidence.id);
              router.back();
            } catch (err) {
              setError(extractApiError(err).message);
              setActionBusy(false);
            }
          },
        },
      ],
    );
  };

  const pickSupplementImage = async (fromCamera: boolean) => {
    setSuppError('');
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setSuppError('Vui lòng cấp quyền Camera / Thư viện ảnh để chọn tệp.');
      return;
    }
    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.9,
        });
    if (res.canceled || !res.assets?.length) return;
    try {
      const compressed = await compressImageIfNeeded(res.assets[0].uri, 1600);
      const { dataUrl } = await readFileAsDataUrl(compressed, 'image/jpeg');
      setSuppFile({
        fileName: res.assets[0].fileName || `bo_sung_${Date.now()}.jpg`,
        fileType: 'image/jpeg',
        dataUrl,
        previewUri: compressed,
      });
    } catch (err) {
      setSuppError(err instanceof Error ? err.message : 'Không xử lý được ảnh.');
    }
  };

  const pickSupplementPdf = async () => {
    setSuppError('');
    const res = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.length) return;
    const asset = res.assets[0];
    try {
      const { dataUrl } = await readFileAsDataUrl(asset.uri, 'application/pdf');
      setSuppFile({
        fileName: asset.name || `bo_sung_${Date.now()}.pdf`,
        fileType: 'application/pdf',
        dataUrl,
      });
    } catch (err) {
      setSuppError(err instanceof Error ? err.message : 'Không đọc được tệp PDF.');
    }
  };

  const handleSubmitSupplement = async () => {
    if (!evidence || suppBusy) return;
    if (!suppFile) {
      setSuppError('Vui lòng chụp ảnh hoặc chọn tệp PDF bổ sung (≤ 8 MB).');
      return;
    }
    setSuppBusy(true);
    setSuppError('');
    try {
      await mobileApi.supplementEvidence(evidence.id, {
        explanation: suppNote.trim() || undefined,
        fileName: suppFile.fileName,
        fileType: suppFile.fileType,
        fileData: suppFile.dataUrl,
      });
      setSuppOpen(false);
      setSuppNote('');
      setSuppFile(null);
      setNotice('Đã gửi bổ sung minh chứng thành công.');
      await load(true);
    } catch (err) {
      setSuppError(extractApiError(err).message);
    } finally {
      setSuppBusy(false);
    }
  };

  if (loading && !evidence) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={styles.loadingText}>Đang tải chi tiết minh chứng...</Text>
      </View>
    );
  }

  if (!evidence) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error || 'Không tìm thấy minh chứng.'}</Text>
      </View>
    );
  }

  const latestReview = evidence.reviews?.[0];
  const openSupplement = evidence.supplementRequests?.find((r) => !r.resolvedAt);
  const ocr = evidence.ocrResults?.[0];
  const verif = evidence.verificationResults?.[0];

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load(true);
            }}
          />
        }
      >
        {notice ? (
          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <AlertCircle size={16} color={theme.colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* Thẻ trạng thái & thông tin chung */}
        <View style={styles.card}>
          <View style={styles.topRow}>
            {criterionCode ? (
              <View style={styles.tcBadge}>
                <Text style={styles.tcBadgeText}>TC{criterionCode}</Text>
              </View>
            ) : null}
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: statusMeta.bg, borderColor: statusMeta.border },
              ]}
            >
              <Text style={[styles.statusText, { color: statusMeta.text }]}>
                {statusMeta.label}
              </Text>
            </View>
          </View>

          <Text style={styles.title}>
            {evidence.declaredActivityName || getEvidenceTypeLabel(evidence.evidenceType)}
          </Text>

          {criterionName ? (
            <Text style={styles.criterionLine}>Tiêu chí: {criterionName}</Text>
          ) : null}

          <View style={styles.metaGrid}>
            <Text style={styles.metaLine}>
              Loại: <Text style={styles.metaBold}>{getEvidenceTypeLabel(evidence.evidenceType)}</Text>
            </Text>
            <Text style={styles.metaLine}>
              Vai trò: <Text style={styles.metaBold}>{getDeclaredRoleLabel(evidence.declaredRole)}</Text>
            </Text>
            {evidence.participationDate ? (
              <Text style={styles.metaLine}>
                Ngày tham gia:{' '}
                <Text style={styles.metaBold}>
                  {new Date(evidence.participationDate).toLocaleDateString('vi-VN')}
                </Text>
              </Text>
            ) : null}
          </View>

          {evidence.description ? (
            <Text style={styles.descText}>Ghi chú: {evidence.description}</Text>
          ) : null}

          {isAiRunning && (
            <View style={styles.aiPollingRow}>
              <ActivityIndicator size="small" color="#6D28D9" />
              <Text style={styles.aiPollingText}>
                Hệ thống đang kiểm tra tệp minh chứng...
              </Text>
            </View>
          )}
        </View>

        {/* Lý do từ chối / yêu cầu bổ sung công khai */}
        {evidence.status === 'REJECTED' && latestReview?.reason ? (
          <View style={styles.rejectBox}>
            <Text style={styles.rejectTitle}>Lý do từ chối</Text>
            <Text style={styles.rejectBody}>{latestReview.reason}</Text>
          </View>
        ) : null}

        {evidence.status === 'NEEDS_SUPPLEMENT' && (
          <View style={styles.suppBox}>
            <Text style={styles.suppTitle}>Yêu cầu bổ sung minh chứng</Text>
            {openSupplement?.missingItem ? (
              <Text style={styles.suppBody}>{openSupplement.missingItem}</Text>
            ) : null}
            {evidence.supplementDeadline ? (
              <View style={styles.deadlineRow}>
                <Clock size={14} color="#B45309" />
                <Text style={styles.suppDeadline}>
                  Hạn bổ sung:{' '}
                  {new Date(evidence.supplementDeadline).toLocaleString('vi-VN')}
                </Text>
              </View>
            ) : null}
            {evidence.permissions?.canSupplement ? (
              <Pressable onPress={() => setSuppOpen(true)} style={styles.suppCta}>
                <UploadCloud size={17} color="#FFFFFF" />
                <Text style={styles.suppCtaText}>Chụp / Nộp bổ sung ngay</Text>
              </Pressable>
            ) : (
              <Text style={styles.suppLocked}>Đã hết hạn hoặc khóa nộp bổ sung.</Text>
            )}
          </View>
        )}

        {/* Kết quả OCR & Xác minh tự động (chỉ dữ liệu công khai) */}
        {(ocr || verif) && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Dữ liệu trích xuất & Xác minh tự động</Text>

            {ocr ? (
              <View style={styles.ocrBox}>
                {typeof ocr.confidenceScore === 'number' ? (
                  <Text style={styles.ocrConf}>
                    Độ rõ chữ OCR: {Math.round(ocr.confidenceScore * 100)}%
                  </Text>
                ) : null}
                <Text style={styles.metaLine}>
                  Họ tên đọc được:{' '}
                  <Text style={styles.metaBold}>{ocr.studentNameExtracted || '—'}</Text>
                </Text>
                <Text style={styles.metaLine}>
                  MSSV đọc được:{' '}
                  <Text style={styles.metaBold}>{ocr.studentCodeExtracted || '—'}</Text>
                </Text>
                <Text style={styles.metaLine}>
                  Hoạt động:{' '}
                  <Text style={styles.metaBold}>
                    {ocr.activityNameExtracted || 'Chưa nhận diện được'}
                  </Text>
                </Text>
                {ocr.organizerExtracted ? (
                  <Text style={styles.metaLine}>
                    Đơn vị cấp: <Text style={styles.metaBold}>{ocr.organizerExtracted}</Text>
                  </Text>
                ) : null}
                {ocr.dateExtracted ? (
                  <Text style={styles.metaLine}>
                    Ngày trên giấy: <Text style={styles.metaBold}>{ocr.dateExtracted}</Text>
                  </Text>
                ) : null}
                {ocr.extractedFieldsJson?.documentMarks ? (
                  <Text style={styles.metaLine}>
                    Dấu đỏ / Chữ ký:{' '}
                    <Text style={styles.metaBold}>
                      Dấu{' '}
                      {ocr.extractedFieldsJson.documentMarks.sealStatus === 'PRESENT'
                        ? 'Có'
                        : 'Chưa rõ'}{' '}
                      · Chữ ký{' '}
                      {ocr.extractedFieldsJson.documentMarks.signatureStatus === 'PRESENT'
                        ? 'Có'
                        : 'Chưa rõ'}
                    </Text>
                  </Text>
                ) : null}
              </View>
            ) : null}

            {verif ? (
              <View style={styles.verifBox}>
                <Text style={styles.metaLine}>
                  Hoạt động hợp lệ:{' '}
                  <Text style={styles.metaBold}>
                    {verif.activityExistsVerified === true
                      ? 'Đã xác nhận'
                      : verif.activityExistsVerified === false
                        ? 'Chưa khớp'
                        : 'Đang đối chiếu'}
                  </Text>
                </Text>
                <Text style={styles.metaLine}>
                  Sinh viên tham gia:{' '}
                  <Text style={styles.metaBold}>
                    {verif.studentParticipationVerified === true
                      ? 'Đã xác nhận'
                      : verif.studentParticipationVerified === false
                        ? 'Chưa khớp'
                        : 'Đang đối chiếu'}
                  </Text>
                </Text>
                {verif.sourceDescription ? (
                  <Text style={styles.metaLine}>
                    Nguồn đối chiếu: <Text style={styles.metaBold}>{verif.sourceDescription}</Text>
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        )}

        {/* Danh sách tệp đính kèm */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>
            Tệp minh chứng ({evidence.files?.length ?? 0})
          </Text>
          {!evidence.files?.length ? (
            <Text style={styles.emptyFiles}>Chưa có tệp nào đính kèm.</Text>
          ) : (
            evidence.files.map((f) => {
              const url = resolveMediaUrl(f.fileUrl, apiBaseUrl);
              const isImg = f.fileType?.startsWith('image/');
              if (isImg && url) {
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => setPreviewImageUrl(url)}
                    style={styles.imageWrap}
                  >
                    <Image
                      source={{ uri: url }}
                      style={styles.fullThumb}
                      resizeMode="cover"
                    />
                    <View style={styles.zoomBadge}>
                      <ZoomIn size={14} color="#FFFFFF" />
                      <Text style={styles.zoomText}>Chạm phóng to</Text>
                    </View>
                  </Pressable>
                );
              }
              return (
                <Pressable
                  key={f.id}
                  onPress={() => {
                    if (url) void Linking.openURL(url);
                  }}
                  style={styles.pdfItem}
                >
                  <FileText size={20} color={theme.colors.danger} />
                  <Text style={styles.pdfName} numberOfLines={1}>
                    {f.fileName || 'Tài liệu PDF'}
                  </Text>
                  <ExternalLink size={16} color={theme.colors.primary} />
                </Pressable>
              );
            })
          )}
        </View>

        {/* Nút Gửi duyệt & Chạy thử AI cho bản nháp */}
        {canSubmitDraft && (
          <View style={styles.draftActionsCol}>
            <View style={styles.draftActionsRow}>
              <Pressable
                disabled={aiBusy || actionBusy}
                onPress={() => void handleTestAi()}
                style={[styles.testAiBtn, (aiBusy || actionBusy) && { opacity: 0.5 }]}
              >
                {aiBusy ? (
                  <ActivityIndicator size="small" color="#6D28D9" />
                ) : (
                  <>
                    <Sparkles size={16} color="#6D28D9" />
                    <Text style={styles.testAiText}>Chạy thử AI</Text>
                  </>
                )}
              </Pressable>
              <Pressable
                disabled={actionBusy || aiBusy}
                onPress={handleSubmitDraft}
                style={[styles.submitDraftBtn, (actionBusy || aiBusy) && { opacity: 0.5 }]}
              >
                <Send size={16} color="#FFFFFF" />
                <Text style={styles.submitDraftText}>Gửi duyệt ngay</Text>
              </Pressable>
            </View>
            {aiPreview ? (
              <View style={styles.aiPreviewBox}>
                {aiPreview.summary ? (
                  <Text style={styles.aiPreviewSummary}>{aiPreview.summary}</Text>
                ) : null}
                {(aiPreview.warnings ?? []).map((w, idx) => (
                  <Text key={idx} style={styles.aiPreviewWarn}>
                    ⚠ {w}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        )}

        {/* Nút Phúc khảo kết quả nếu đủ điều kiện */}
        {evidence.permissions?.canAppeal && evidence.criterionAssessmentId ? (
          <Pressable
            onPress={() => router.push('/(tabs)/appeals')}
            style={styles.appealCta}
          >
            <Scale size={16} color={theme.colors.primaryDark} />
            <Text style={styles.appealCtaText}>Phúc khảo kết quả tiêu chí này</Text>
          </Pressable>
        ) : null}

        {/* Rút / Xóa */}
        {(canWithdraw || canDelete) && (
          <View style={styles.dangerActions}>
            {canWithdraw && (
              <Pressable
                disabled={actionBusy}
                onPress={handleWithdraw}
                style={[styles.withdrawBtn, actionBusy && { opacity: 0.5 }]}
              >
                <RotateCcw size={16} color="#B45309" />
                <Text style={styles.withdrawText}>Rút minh chứng</Text>
              </Pressable>
            )}
            {canDelete && (
              <Pressable
                disabled={actionBusy}
                onPress={handleDelete}
                style={[styles.deleteBtn, actionBusy && { opacity: 0.5 }]}
              >
                <Trash2 size={16} color={theme.colors.danger} />
                <Text style={styles.deleteText}>Xóa minh chứng</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>

      {/* Modal phóng to ảnh full-screen */}
      <Modal
        visible={Boolean(previewImageUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImageUrl(null)}
      >
        <View style={styles.fullModal}>
          <Pressable
            onPress={() => setPreviewImageUrl(null)}
            style={styles.fullModalClose}
          >
            <X size={24} color="#FFFFFF" />
          </Pressable>
          {previewImageUrl ? (
            <Image
              source={{ uri: previewImageUrl }}
              style={styles.fullImage}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>

      {/* Bottom Sheet Nộp bổ sung */}
      <Modal
        visible={suppOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!suppBusy) setSuppOpen(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetBackdrop}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !suppBusy && setSuppOpen(false)}
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Nộp bổ sung minh chứng</Text>
              <Pressable
                onPress={() => !suppBusy && setSuppOpen(false)}
                style={styles.sheetClose}
              >
                <X size={20} color={theme.colors.textMuted} />
              </Pressable>
            </View>

            <Text style={styles.sheetLabel}>Giải trình thêm (không bắt buộc)</Text>
            <TextInput
              value={suppNote}
              onChangeText={setSuppNote}
              placeholder="Mô tả nội dung bổ sung cho cán bộ Khoa..."
              placeholderTextColor={theme.colors.textMuted}
              multiline
              style={styles.sheetInput}
            />

            <Text style={styles.sheetLabel}>Chọn tệp bổ sung (≤ 8 MB)</Text>
            <View style={styles.sheetPickRow}>
              <Pressable
                onPress={() => void pickSupplementImage(true)}
                style={styles.sheetPickBtn}
              >
                <Camera size={17} color={theme.colors.primary} />
                <Text style={styles.sheetPickText}>Chụp ảnh</Text>
              </Pressable>
              <Pressable
                onPress={() => void pickSupplementImage(false)}
                style={styles.sheetPickBtn}
              >
                <ImageIcon size={17} color={theme.colors.primary} />
                <Text style={styles.sheetPickText}>Thư viện</Text>
              </Pressable>
              <Pressable onPress={() => void pickSupplementPdf()} style={styles.sheetPickBtn}>
                <FileText size={17} color={theme.colors.primary} />
                <Text style={styles.sheetPickText}>PDF</Text>
              </Pressable>
            </View>

            {suppFile ? (
              <View style={styles.suppFilePreview}>
                <Text style={styles.suppFileName} numberOfLines={1}>
                  ✓ {suppFile.fileName}
                </Text>
              </View>
            ) : null}

            {suppError ? <Text style={styles.suppErrText}>{suppError}</Text> : null}

            <Pressable
              disabled={suppBusy}
              onPress={() => void handleSubmitSupplement()}
              style={[styles.suppSubmitBtn, suppBusy && { opacity: 0.5 }]}
            >
              {suppBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.suppSubmitText}>Gửi bổ sung ngay</Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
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
    padding: 24,
    backgroundColor: theme.colors.background,
    gap: 10,
  },
  loadingText: { fontSize: 13, color: theme.colors.textMuted },
  content: { padding: 16, paddingBottom: 36, gap: 12 },
  noticeBox: {
    backgroundColor: '#ECFDF5',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: 12,
  },
  noticeText: { fontSize: 13, color: '#047857', fontWeight: '600' },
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
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 10,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  tcBadge: {
    backgroundColor: theme.colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tcBadgeText: { fontSize: 11, fontWeight: '800', color: theme.colors.primaryDark },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusText: { fontSize: 11, fontWeight: '800' },
  title: { fontSize: 17, fontWeight: '800', color: theme.colors.text, lineHeight: 23 },
  criterionLine: { fontSize: 13, color: theme.colors.textSecondary, fontWeight: '600' },
  metaGrid: { gap: 4 },
  metaLine: { fontSize: 13, color: theme.colors.textMuted },
  metaBold: { color: theme.colors.text, fontWeight: '700' },
  descText: { fontSize: 13, color: theme.colors.textSecondary, lineHeight: 19 },
  aiPollingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F5F3FF',
    borderRadius: theme.radius.sm,
    padding: 10,
  },
  aiPollingText: { fontSize: 12, fontWeight: '700', color: '#6D28D9' },
  ocrBox: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.sm,
    padding: 10,
    gap: 4,
  },
  ocrConf: { fontSize: 12, fontWeight: '800', color: theme.colors.primaryDark, marginBottom: 2 },
  verifBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 10,
    gap: 4,
  },
  rejectBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 14,
    gap: 4,
  },
  rejectTitle: { fontSize: 13, fontWeight: '800', color: theme.colors.danger },
  rejectBody: { fontSize: 13, color: '#991B1B', lineHeight: 19 },
  suppBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 14,
    gap: 8,
  },
  suppTitle: { fontSize: 14, fontWeight: '800', color: '#B45309' },
  suppBody: { fontSize: 13, color: '#92400E', lineHeight: 19 },
  deadlineRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  suppDeadline: { fontSize: 12, fontWeight: '700', color: '#B45309' },
  suppCta: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: '#D97706',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 2,
  },
  suppCtaText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  suppLocked: { fontSize: 12, fontWeight: '700', color: theme.colors.textMuted },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text },
  emptyFiles: { fontSize: 13, color: theme.colors.textMuted },
  imageWrap: {
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  fullThumb: { width: '100%', height: 220, backgroundColor: theme.colors.surfaceMuted },
  zoomBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  zoomText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  pdfItem: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pdfName: { flex: 1, fontSize: 13, fontWeight: '700', color: theme.colors.text },
  appealCta: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primarySoft,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  appealCtaText: { fontSize: 13, fontWeight: '800', color: theme.colors.primaryDark },
  draftActionsCol: { gap: 8 },
  draftActionsRow: { flexDirection: 'row', gap: 10 },
  testAiBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  testAiText: { fontSize: 13, fontWeight: '800', color: '#6D28D9' },
  submitDraftBtn: {
    flex: 1.2,
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  submitDraftText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  aiPreviewBox: {
    backgroundColor: '#FAF5FF',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#E9D5FF',
    padding: 12,
    gap: 4,
  },
  aiPreviewSummary: { fontSize: 13, color: theme.colors.text },
  aiPreviewWarn: { fontSize: 12, color: '#B45309', fontWeight: '600' },
  dangerActions: { flexDirection: 'row', gap: 10 },
  withdrawBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  withdrawText: { fontSize: 13, fontWeight: '700', color: '#B45309' },
  deleteBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: theme.colors.dangerSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  deleteText: { fontSize: 13, fontWeight: '700', color: theme.colors.danger },
  fullModal: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullModalClose: {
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
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 28,
    gap: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.text },
  sheetClose: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetLabel: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary },
  sheetInput: {
    minHeight: 72,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    padding: 12,
    fontSize: 14,
    color: theme.colors.text,
    textAlignVertical: 'top',
  },
  sheetPickRow: { flexDirection: 'row', gap: 8 },
  sheetPickBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  sheetPickText: { fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark },
  suppFilePreview: {
    backgroundColor: '#ECFDF5',
    borderRadius: theme.radius.sm,
    padding: 10,
  },
  suppFileName: { fontSize: 12, fontWeight: '700', color: '#047857' },
  suppErrText: { fontSize: 12, fontWeight: '600', color: theme.colors.danger },
  suppSubmitBtn: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  suppSubmitText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
});
