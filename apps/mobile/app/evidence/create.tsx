import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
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
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react-native';
import { useAuth } from '../../src/context/AuthContext';
import { useTerm } from '../../src/context/TermContext';
import { extractApiError, mobileApi } from '../../src/lib/api';
import { getCriterionEvidencePolicy } from '../../src/lib/criterionEvidencePolicy';
import {
  DECLARED_ROLE_OPTIONS,
  EVIDENCE_TYPE_OPTIONS,
  getDeclaredRoleLabel,
  getEvidenceTypeLabel,
} from '../../src/lib/evidenceLabels';
import { compressImageIfNeeded, readFileAsDataUrl } from '../../src/lib/media';
import { Criterion, EvidenceAiInspectResult, RubricPayload } from '../../src/types';
import { theme } from '../../src/theme';

interface SelectedDraftFile {
  id: string;
  uri: string;
  fileName: string;
  fileType: string;
  sizeBytes: number;
  dataUrl: string;
}

export default function CreateEvidenceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ criterionId?: string; criterionCode?: string }>();
  const { user } = useAuth();
  const { selectedTerm, selectedTermId } = useTerm();

  const [rubric, setRubric] = useState<RubricPayload | null>(null);
  const [loadingRubric, setLoadingRubric] = useState(true);

  const [files, setFiles] = useState<SelectedDraftFile[]>([]);
  const [fileBusy, setFileBusy] = useState(false);

  const [aiBusy, setAiBusy] = useState(false);
  const [aiResult, setAiResult] = useState<EvidenceAiInspectResult | null>(null);
  const [aiError, setAiError] = useState('');

  const [criterionId, setCriterionId] = useState<string>(params.criterionId || '');
  const [activityId, setActivityId] = useState<string>('');
  const [activityName, setActivityName] = useState('');
  const [participationDate, setParticipationDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [declaredRole, setDeclaredRole] = useState('PARTICIPANT');
  const [evidenceType, setEvidenceType] = useState('GIAY_XAC_NHAN');
  const [description, setDescription] = useState('');

  const [pickerModal, setPickerModal] = useState<'CRITERION' | 'TYPE' | 'ROLE' | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!selectedTermId) return;
    setLoadingRubric(true);
    mobileApi
      .getMyAssessments(selectedTermId)
      .then((res) => {
        setRubric(res);
      })
      .catch((err) => setError(extractApiError(err).message))
      .finally(() => setLoadingRubric(false));
  }, [selectedTermId]);

  // Chỉ liệt kê 10 tiêu chí bắt buộc minh chứng (ẩn/khóa TC1, 2, 3, 6, 7, 11)
  const requiredCriteria = useMemo<Criterion[]>(() => {
    const all =
      rubric?.categories?.flatMap((cat) => cat.criteria ?? []) ??
      rubric?.criteria ??
      [];
    return all.filter((c) => getCriterionEvidencePolicy(c).required);
  }, [rubric]);

  useEffect(() => {
    if (!criterionId && requiredCriteria.length > 0) {
      if (params.criterionCode) {
        const byCode = requiredCriteria.find(
          (c) => c.code === String(params.criterionCode),
        );
        if (byCode) {
          setCriterionId(byCode.id);
          return;
        }
      }
      setCriterionId(requiredCriteria[0].id);
    }
  }, [criterionId, requiredCriteria, params.criterionCode]);

  const selectedCriterion = useMemo(
    () => requiredCriteria.find((c) => c.id === criterionId) || null,
    [requiredCriteria, criterionId],
  );

  const confirmedActivities = selectedCriterion?.confirmedActivities ?? [];

  const appendProcessedImage = async (rawUri: string, preferredName?: string) => {
    const compressedUri = await compressImageIfNeeded(rawUri, 1600);
    const { dataUrl, sizeBytes } = await readFileAsDataUrl(compressedUri, 'image/jpeg');
    setFiles((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        uri: compressedUri,
        fileName: preferredName || `minh_chung_${Date.now()}.jpg`,
        fileType: 'image/jpeg',
        sizeBytes,
        dataUrl,
      },
    ]);
    setAiResult(null);
    setAiError('');
  };

  const handleCamera = async () => {
    setError('');
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Cần quyền Camera',
        'Vui lòng cấp quyền truy cập Camera trong Cài đặt để chụp ảnh minh chứng.',
      );
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.9,
      allowsEditing: false,
    });
    if (res.canceled || !res.assets?.length) return;
    setFileBusy(true);
    try {
      await appendProcessedImage(res.assets[0].uri, `camera_${Date.now()}.jpg`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xử lý được ảnh chụp.');
    } finally {
      setFileBusy(false);
    }
  };

  const handleLibrary = async () => {
    setError('');
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Cần quyền Thư viện ảnh',
        'Vui lòng cấp quyền Thư viện ảnh trong Cài đặt để chọn ảnh minh chứng.',
      );
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
      allowsMultipleSelection: true,
      selectionLimit: 4,
    });
    if (res.canceled || !res.assets?.length) return;
    setFileBusy(true);
    try {
      for (const asset of res.assets) {
        await appendProcessedImage(
          asset.uri,
          asset.fileName || `thu_vien_${Date.now()}.jpg`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xử lý được ảnh đã chọn.');
    } finally {
      setFileBusy(false);
    }
  };

  const handlePdf = async () => {
    setError('');
    const res = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.length) return;
    const asset = res.assets[0];
    setFileBusy(true);
    try {
      const { dataUrl, sizeBytes } = await readFileAsDataUrl(
        asset.uri,
        'application/pdf',
      );
      setFiles((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          uri: asset.uri,
          fileName: asset.name || `tai_lieu_${Date.now()}.pdf`,
          fileType: 'application/pdf',
          sizeBytes,
          dataUrl,
        },
      ]);
      setAiResult(null);
      setAiError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được tệp PDF.');
    } finally {
      setFileBusy(false);
    }
  };

  const handleQuickAiCheck = async () => {
    if (!files.length || aiBusy) return;
    const targetFile = files[0];
    setAiBusy(true);
    setAiError('');
    try {
      const res = await mobileApi.inspectUploadedAi({
        activityName: activityName.trim() || undefined,
        evidenceType,
        declaredStudent: {
          fullName: user?.fullName || 'Sinh viên',
          studentCode: user?.studentCode || undefined,
        },
        participationDate: participationDate
          ? `${participationDate}T00:00:00.000Z`
          : undefined,
        termStartDate: selectedTerm?.startDate,
        termEndDate: selectedTerm?.endDate,
        fileData: targetFile.dataUrl,
        fileName: targetFile.fileName,
        fileType: targetFile.fileType,
      });
      setAiResult(res);
    } catch (err) {
      setAiError(extractApiError(err).message);
    } finally {
      setAiBusy(false);
    }
  };

  const handleSave = async () => {
    if (saving || fileBusy) return;
    if (!selectedTermId) {
      setError('Chưa xác định được học kỳ.');
      return;
    }
    if (!criterionId) {
      setError('Vui lòng chọn tiêu chí cần nộp minh chứng.');
      return;
    }
    if (files.length === 0) {
      setError('Vui lòng chụp ảnh hoặc chọn ít nhất 1 tệp minh chứng.');
      return;
    }

    setSaving(true);
    setError('');
    let createdId: string | null = null;
    try {
      const created = await mobileApi.createEvidence({
        termId: selectedTermId,
        criterionId,
        criterionCode: selectedCriterion?.code,
        activityId: activityId || undefined,
        declaredActivityName: activityName.trim() || undefined,
        description: description.trim() || undefined,
        declaredRole,
        evidenceType,
        participationDate: participationDate
          ? `${participationDate}T00:00:00.000Z`
          : undefined,
        draft: true,
      });
      createdId = created.id;

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        try {
          await mobileApi.uploadDraftFile(created.id, {
            fileName: f.fileName,
            fileType: f.fileType,
            fileData: f.dataUrl,
          });
        } catch (uploadErr) {
          if (i === 0 && createdId) {
            await mobileApi.deleteEvidence(createdId).catch(() => undefined);
          }
          throw uploadErr;
        }
      }

      router.replace(`/evidence/${created.id}`);
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Bước 1: Chọn ảnh / PDF */}
      <View style={styles.card}>
        <Text style={styles.stepTitle}>1. Chụp ảnh hoặc chọn tệp minh chứng</Text>
        <Text style={styles.stepHint}>
          Ảnh chụp sẽ tự động nén tối ưu (≤ 8 MB) trước khi tải lên.
        </Text>

        <View style={styles.pickRow}>
          <Pressable
            disabled={fileBusy || saving}
            onPress={() => void handleCamera()}
            style={styles.pickBtnPrimary}
          >
            <Camera size={20} color="#FFFFFF" />
            <Text style={styles.pickBtnPrimaryText}>Chụp ảnh</Text>
          </Pressable>
          <Pressable
            disabled={fileBusy || saving}
            onPress={() => void handleLibrary()}
            style={styles.pickBtn}
          >
            <ImageIcon size={20} color={theme.colors.primary} />
            <Text style={styles.pickBtnText}>Thư viện</Text>
          </Pressable>
          <Pressable
            disabled={fileBusy || saving}
            onPress={() => void handlePdf()}
            style={styles.pickBtn}
          >
            <FileText size={20} color={theme.colors.primary} />
            <Text style={styles.pickBtnText}>Chọn PDF</Text>
          </Pressable>
        </View>

        {fileBusy ? (
          <View style={styles.busyRow}>
            <ActivityIndicator size="small" color={theme.colors.primary} />
            <Text style={styles.busyText}>Đang nén & xử lý tệp...</Text>
          </View>
        ) : null}

        {files.length > 0 && (
          <View style={styles.previewList}>
            {files.map((f) => {
              const isImg = f.fileType.startsWith('image/');
              const kb = Math.max(1, Math.round(f.sizeBytes / 1024));
              return (
                <View key={f.id} style={styles.previewItem}>
                  {isImg ? (
                    <Image source={{ uri: f.uri }} style={styles.previewThumb} />
                  ) : (
                    <View style={styles.previewPdf}>
                      <FileText size={22} color={theme.colors.danger} />
                    </View>
                  )}
                  <View style={styles.previewMeta}>
                    <Text style={styles.previewName} numberOfLines={1}>
                      {f.fileName}
                    </Text>
                    <Text style={styles.previewSize}>
                      {kb >= 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${kb} KB`}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() =>
                      setFiles((prev) => prev.filter((item) => item.id !== f.id))
                    }
                    style={styles.removeBtn}
                  >
                    <Trash2 size={16} color={theme.colors.danger} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Bước 2: Kiểm tra nhanh AI (Tùy chọn) */}
      <View style={styles.card}>
        <Text style={styles.stepTitle}>2. Kiểm tra nhanh AI (tùy chọn)</Text>
        <Text style={styles.stepHint}>
          Kiểm tra độ rõ của ảnh và gợi ý tiêu chí phù hợp trước khi lưu.
        </Text>
        <Pressable
          disabled={files.length === 0 || aiBusy || saving}
          onPress={() => void handleQuickAiCheck()}
          style={[
            styles.aiBtn,
            (files.length === 0 || aiBusy || saving) && { opacity: 0.45 },
          ]}
        >
          {aiBusy ? (
            <ActivityIndicator size="small" color="#6D28D9" />
          ) : (
            <>
              <Sparkles size={17} color="#6D28D9" />
              <Text style={styles.aiBtnText}>Kiểm tra nhanh bằng AI</Text>
            </>
          )}
        </Pressable>

        {aiError ? <Text style={styles.aiErrorText}>{aiError}</Text> : null}

        {aiResult && (
          <View style={styles.aiResultBox}>
            {aiResult.summary ? (
              <Text style={styles.aiSummary}>{aiResult.summary}</Text>
            ) : null}
            {(aiResult.warnings ?? []).map((w, i) => (
              <Text key={i} style={styles.aiWarning}>
                ⚠ {w}
              </Text>
            ))}
            {aiResult.criterionSuggestion?.criterionCode ? (
              <Pressable
                onPress={() => {
                  const found = requiredCriteria.find(
                    (c) => c.code === aiResult.criterionSuggestion?.criterionCode,
                  );
                  if (found) setCriterionId(found.id);
                }}
                style={styles.aiSuggestChip}
              >
                <Text style={styles.aiSuggestText}>
                  Gợi ý: TC{aiResult.criterionSuggestion.criterionCode} — Chạm để áp dụng
                </Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </View>

      {/* Bước 3: Điền thông tin & Lưu */}
      <View style={styles.card}>
        <Text style={styles.stepTitle}>3. Thông tin minh chứng</Text>

        <Text style={styles.label}>Tiêu chí áp dụng (chỉ gồm tiêu chí cần minh chứng)</Text>
        <Pressable
          disabled={loadingRubric}
          onPress={() => setPickerModal('CRITERION')}
          style={styles.selectBtn}
        >
          <Text style={styles.selectText} numberOfLines={2}>
            {selectedCriterion
              ? `TC${selectedCriterion.code}: ${selectedCriterion.name}`
              : loadingRubric
                ? 'Đang tải tiêu chí...'
                : 'Chọn tiêu chí'}
          </Text>
          <ChevronDown size={18} color={theme.colors.textMuted} />
        </Pressable>

        {confirmedActivities.length > 0 && (
          <View style={styles.activityWarnBox}>
            <View style={styles.activityWarnHeader}>
              <AlertTriangle size={15} color="#B45309" />
              <Text style={styles.activityWarnTitle}>
                Bạn đã có hoạt động xác nhận trong tiêu chí này
              </Text>
            </View>
            <Text style={styles.activityWarnSub}>
              Nếu minh chứng thuộc hoạt động dưới đây, hãy chọn để liên kết (tránh cộng
              trùng điểm):
            </Text>
            {confirmedActivities.map((act) => {
              const selected = activityId === act.id;
              return (
                <Pressable
                  key={act.id}
                  onPress={() => {
                    setActivityId(selected ? '' : act.id);
                    if (!selected && !activityName.trim()) {
                      setActivityName(act.name);
                    }
                  }}
                  style={[styles.activityChip, selected && styles.activityChipSelected]}
                >
                  <Text
                    style={[
                      styles.activityChipText,
                      selected && styles.activityChipTextSelected,
                    ]}
                    numberOfLines={1}
                  >
                    {selected ? '✓ ' : ''}
                    {act.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <Text style={styles.label}>Tên hoạt động / giấy tờ</Text>
        <TextInput
          value={activityName}
          onChangeText={setActivityName}
          placeholder="VD: Giấy khen Sinh viên 5 tốt cấp Khoa"
          placeholderTextColor={theme.colors.textMuted}
          style={styles.input}
        />

        <Text style={styles.label}>Loại minh chứng</Text>
        <Pressable onPress={() => setPickerModal('TYPE')} style={styles.selectBtn}>
          <Text style={styles.selectText}>{getEvidenceTypeLabel(evidenceType)}</Text>
          <ChevronDown size={18} color={theme.colors.textMuted} />
        </Pressable>

        <Text style={styles.label}>Vai trò tham gia</Text>
        <Pressable onPress={() => setPickerModal('ROLE')} style={styles.selectBtn}>
          <Text style={styles.selectText}>{getDeclaredRoleLabel(declaredRole)}</Text>
          <ChevronDown size={18} color={theme.colors.textMuted} />
        </Pressable>

        <Text style={styles.label}>Ngày tham gia / cấp giấy (YYYY-MM-DD)</Text>
        <TextInput
          value={participationDate}
          onChangeText={setParticipationDate}
          placeholder="2026-10-15"
          placeholderTextColor={theme.colors.textMuted}
          style={styles.input}
        />

        <Text style={styles.label}>Ghi chú thêm (không bắt buộc)</Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder="Mô tả ngắn gọn cho cán bộ Khoa dễ đối chiếu"
          placeholderTextColor={theme.colors.textMuted}
          multiline
          style={[styles.input, { minHeight: 72, textAlignVertical: 'top', paddingTop: 10 }]}
        />
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Pressable
        disabled={saving || fileBusy}
        onPress={() => void handleSave()}
        style={[styles.saveBtn, (saving || fileBusy) && { opacity: 0.5 }]}
      >
        {saving ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <>
            <Save size={18} color="#FFFFFF" />
            <Text style={styles.saveBtnText}>Lưu minh chứng</Text>
          </>
        )}
      </Pressable>

      {/* Modal chọn Tiêu chí / Loại / Vai trò */}
      <Modal
        visible={Boolean(pickerModal)}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPickerModal(null)}
          />
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {pickerModal === 'CRITERION'
                  ? 'Chọn tiêu chí'
                  : pickerModal === 'TYPE'
                    ? 'Chọn loại minh chứng'
                    : 'Chọn vai trò tham gia'}
              </Text>
              <Pressable onPress={() => setPickerModal(null)} style={styles.modalClose}>
                <X size={20} color={theme.colors.textMuted} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.modalList}>
              {pickerModal === 'CRITERION' &&
                requiredCriteria.map((c) => {
                  const active = c.id === criterionId;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => {
                        setCriterionId(c.id);
                        setActivityId('');
                        setPickerModal(null);
                      }}
                      style={[styles.modalItem, active && styles.modalItemActive]}
                    >
                      <Text style={styles.modalItemText}>
                        TC{c.code}: {c.name}
                      </Text>
                      {active && <Check size={17} color={theme.colors.primary} />}
                    </Pressable>
                  );
                })}
              {pickerModal === 'TYPE' &&
                EVIDENCE_TYPE_OPTIONS.map((opt) => {
                  const active = opt.value === evidenceType;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => {
                        setEvidenceType(opt.value);
                        setPickerModal(null);
                      }}
                      style={[styles.modalItem, active && styles.modalItemActive]}
                    >
                      <Text style={styles.modalItemText}>{opt.label}</Text>
                      {active && <Check size={17} color={theme.colors.primary} />}
                    </Pressable>
                  );
                })}
              {pickerModal === 'ROLE' &&
                DECLARED_ROLE_OPTIONS.map((opt) => {
                  const active = opt.value === declaredRole;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => {
                        setDeclaredRole(opt.value);
                        setPickerModal(null);
                      }}
                      style={[styles.modalItem, active && styles.modalItemActive]}
                    >
                      <Text style={styles.modalItemText}>{opt.label}</Text>
                      {active && <Check size={17} color={theme.colors.primary} />}
                    </Pressable>
                  );
                })}
            </ScrollView>
          </View>
        </View>
      </Modal>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 36, gap: 14 },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 10,
  },
  stepTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text },
  stepHint: { fontSize: 12, color: theme.colors.textMuted },
  pickRow: { flexDirection: 'row', gap: 8 },
  pickBtnPrimary: {
    flex: 1.1,
    minHeight: 48,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  pickBtnPrimaryText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  pickBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  pickBtnText: { color: theme.colors.primaryDark, fontSize: 13, fontWeight: '700' },
  busyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  busyText: { fontSize: 12, color: theme.colors.textSecondary },
  previewList: { gap: 8, marginTop: 4 },
  previewItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 8,
  },
  previewThumb: { width: 48, height: 48, borderRadius: 6 },
  previewPdf: {
    width: 48,
    height: 48,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewMeta: { flex: 1, gap: 2 },
  previewName: { fontSize: 13, fontWeight: '700', color: theme.colors.text },
  previewSize: { fontSize: 11, color: theme.colors.textMuted },
  removeBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiBtn: {
    minHeight: 44,
    borderRadius: theme.radius.md,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  aiBtnText: { fontSize: 13, fontWeight: '800', color: '#6D28D9' },
  aiErrorText: { fontSize: 12, color: theme.colors.danger, fontWeight: '600' },
  aiResultBox: {
    backgroundColor: '#FAF5FF',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#E9D5FF',
    padding: 12,
    gap: 6,
  },
  aiSummary: { fontSize: 13, color: theme.colors.text, lineHeight: 18 },
  aiWarning: { fontSize: 12, color: '#B45309', fontWeight: '600' },
  aiSuggestChip: {
    alignSelf: 'flex-start',
    backgroundColor: '#EDE9FE',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  aiSuggestText: { fontSize: 12, fontWeight: '800', color: '#5B21B6' },
  label: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary, marginTop: 2 },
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
  input: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    paddingHorizontal: 12,
    fontSize: 14,
    color: theme.colors.text,
  },
  activityWarnBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 10,
    gap: 6,
  },
  activityWarnHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  activityWarnTitle: { fontSize: 12, fontWeight: '800', color: '#B45309', flex: 1 },
  activityWarnSub: { fontSize: 12, color: '#92400E' },
  activityChip: {
    minHeight: 38,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FCD34D',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  activityChipSelected: {
    backgroundColor: '#FEF3C7',
    borderColor: '#D97706',
  },
  activityChipText: { fontSize: 12, fontWeight: '700', color: '#78350F' },
  activityChipTextSelected: { color: '#92400E' },
  errorBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 12,
  },
  errorText: { fontSize: 13, color: theme.colors.danger, fontWeight: '600' },
  saveBtn: {
    minHeight: 50,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  saveBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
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
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.text },
  modalClose: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalList: { gap: 8, paddingBottom: 16 },
  modalItem: {
    minHeight: 48,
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
  modalItemActive: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primary,
  },
  modalItemText: { flex: 1, fontSize: 13, fontWeight: '700', color: theme.colors.text },
});
