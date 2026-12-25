import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import {
  AlertTriangle,
  Award,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Server,
  X,
} from 'lucide-react-native';
import { useAuth } from '../src/context/AuthContext';
import { extractApiError, getApiBaseUrl, mobileApi } from '../src/lib/api';
import { getClassificationTone } from '../src/lib/classification';
import { ServerConfigModal } from '../src/components/ServerConfigModal';
import { ProfileDataIssueItem, ScoreHistoryResponse } from '../src/types';
import { theme } from '../src/theme';

const ISSUE_CATEGORIES = [
  'Họ tên / Thông tin cá nhân',
  'Mã số sinh viên',
  'Lớp sinh hoạt',
  'Khoa / Đơn vị',
  'Thông tin khác',
];

export default function AccountScreen() {
  const { user, signOut } = useAuth();

  const [history, setHistory] = useState<ScoreHistoryResponse | null>(null);
  const [issues, setIssues] = useState<ProfileDataIssueItem[]>([]);
  const [loadingExtra, setLoadingExtra] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [configOpen, setConfigOpen] = useState(false);
  const [apiUrl, setApiUrl] = useState(getApiBaseUrl());

  // Báo sai hồ sơ modal
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueCategory, setIssueCategory] = useState(ISSUE_CATEGORIES[0]);
  const [issueContent, setIssueContent] = useState('');
  const [issueBusy, setIssueBusy] = useState(false);
  const [issueError, setIssueError] = useState('');

  // Đổi mật khẩu modal
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');

  const loadExtra = useCallback(async (quiet = false) => {
    if (!quiet) setLoadingExtra(true);
    try {
      const [histRes, issueRes] = await Promise.all([
        mobileApi.getScoreHistory().catch(() => null),
        mobileApi.getMyProfileIssues().catch(() => []),
      ]);
      if (histRes) setHistory(histRes);
      setIssues(issueRes);
    } finally {
      setLoadingExtra(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadExtra();
  }, [loadExtra]);

  const handleCreateIssue = async () => {
    if (issueBusy) return;
    if (issueContent.trim().length < 10) {
      setIssueError('Vui lòng mô tả chi tiết ít nhất 10 ký tự.');
      return;
    }
    setIssueBusy(true);
    setIssueError('');
    try {
      await mobileApi.createProfileIssue({
        category: issueCategory,
        content: issueContent.trim(),
      });
      setIssueOpen(false);
      setIssueContent('');
      Alert.alert(
        'Đã gửi phản ánh',
        'Yêu cầu cập nhật thông tin hồ sơ đã được gửi tới Phòng CTSV.',
      );
      await loadExtra(true);
    } catch (err) {
      setIssueError(extractApiError(err).message);
    } finally {
      setIssueBusy(false);
    }
  };

  const handleChangePassword = async () => {
    if (pwBusy) return;
    if (!currentPw) {
      setPwError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (newPw.length < 8) {
      setPwError('Mật khẩu mới phải có ít nhất 8 ký tự.');
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('Xác nhận mật khẩu mới chưa khớp.');
      return;
    }
    setPwBusy(true);
    setPwError('');
    try {
      await mobileApi.changePassword(currentPw, newPw);
      setPwOpen(false);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      Alert.alert(
        'Đổi mật khẩu thành công',
        'Vui lòng đăng nhập lại bằng mật khẩu mới.',
        [{ text: 'Đăng nhập lại', onPress: () => void signOut() }],
      );
    } catch (err) {
      setPwError(extractApiError(err).message);
    } finally {
      setPwBusy(false);
    }
  };

  const confirmSignOut = () => {
    Alert.alert('Đăng xuất', 'Bạn có chắc muốn đăng xuất khỏi tài khoản này?', [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Đăng xuất', style: 'destructive', onPress: () => void signOut() },
    ]);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadExtra(true);
          }}
        />
      }
    >
      {/* Hồ sơ Sinh viên */}
      <View style={styles.card}>
        <Text style={styles.name}>{user?.fullName || 'Sinh viên'}</Text>
        <Text style={styles.email}>{user?.email}</Text>
        <View style={styles.row}>
          <Text style={styles.label}>MSSV</Text>
          <Text style={styles.value}>{user?.studentCode || '—'}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Lớp</Text>
          <Text style={styles.value}>{user?.class?.code || '—'}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>Khoa</Text>
          <Text style={styles.value}>{user?.faculty?.name || '—'}</Text>
        </View>
      </View>

      {/* Lịch sử điểm rèn luyện qua các học kỳ */}
      <View style={styles.card}>
        <View style={styles.sectionHeader}>
          <Award size={18} color={theme.colors.primary} />
          <Text style={styles.sectionTitle}>Lịch sử điểm rèn luyện</Text>
          {history?.cumulativeAvgScore !== null &&
          history?.cumulativeAvgScore !== undefined ? (
            <View style={styles.avgPill}>
              <Text style={styles.avgText}>TB: {history.cumulativeAvgScore}đ</Text>
            </View>
          ) : null}
        </View>

        {loadingExtra ? (
          <ActivityIndicator size="small" color={theme.colors.primary} />
        ) : !history?.items?.length ? (
          <Text style={styles.emptyText}>Chưa có học kỳ nào được công bố điểm.</Text>
        ) : (
          <View style={styles.historyList}>
            {history.items.map((item) => {
              const tone = getClassificationTone(
                item.classification ??
                  (item.officialScore !== null && item.officialScore !== undefined
                    ? Number(item.officialScore)
                    : null),
              );
              return (
                <View key={item.termId} style={styles.historyItem}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.historyTerm}>{item.termName}</Text>
                    <Text style={styles.historySub}>
                      {item.exclusionReason
                        ? `Miễn đánh giá: ${item.exclusionReason}`
                        : item.notSubmittedReason
                          ? 'Không nộp phiếu (0đ)'
                          : item.publishedAt
                            ? `Công bố: ${new Date(item.publishedAt).toLocaleDateString('vi-VN')}`
                            : 'Đã chốt'}
                    </Text>
                  </View>
                  <View style={styles.historyRight}>
                    <Text style={[styles.historyScore, { color: tone.text }]}>
                      {item.officialScore !== null && item.officialScore !== undefined
                        ? `${item.officialScore} đ`
                        : '—'}
                    </Text>
                    <View
                      style={[
                        styles.rankBadge,
                        { backgroundColor: tone.bg, borderColor: tone.border },
                      ]}
                    >
                      <Text style={[styles.rankText, { color: tone.text }]}>
                        {tone.label}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Phản ánh sai sót hồ sơ */}
      {issues.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Yêu cầu sửa thông tin gần đây</Text>
          {issues.slice(0, 3).map((iss) => (
            <View key={iss.id} style={styles.issueItem}>
              <Text style={styles.issueCat}>
                {iss.category} ·{' '}
                {iss.status === 'RESOLVED'
                  ? 'Đã xử lý'
                  : iss.status === 'REJECTED'
                    ? 'Từ chối'
                    : 'Chờ CTSV xử lý'}
              </Text>
              <Text style={styles.issueContent}>{iss.content}</Text>
              {iss.resolution ? (
                <Text style={styles.issueRes}>Phản hồi: {iss.resolution}</Text>
              ) : null}
            </View>
          ))}
        </View>
      )}

      {/* Các nút thao tác tài khoản */}
      <Pressable style={styles.actionBtn} onPress={() => setIssueOpen(true)}>
        <AlertTriangle size={18} color="#D97706" />
        <View style={styles.actionTextWrap}>
          <Text style={styles.actionTitle}>Báo sai thông tin hồ sơ</Text>
          <Text style={styles.actionSub}>Gửi yêu cầu chỉnh sửa tới Phòng CTSV</Text>
        </View>
      </Pressable>

      <Pressable style={styles.actionBtn} onPress={() => setPwOpen(true)}>
        <KeyRound size={18} color={theme.colors.primary} />
        <View style={styles.actionTextWrap}>
          <Text style={styles.actionTitle}>Đổi mật khẩu</Text>
          <Text style={styles.actionSub}>Cập nhật mật khẩu đăng nhập EduPoint</Text>
        </View>
      </Pressable>

      <Pressable style={styles.actionBtn} onPress={() => setConfigOpen(true)}>
        <Server size={18} color={theme.colors.primary} />
        <View style={styles.actionTextWrap}>
          <Text style={styles.actionTitle}>Máy chủ Backend</Text>
          <Text style={styles.actionSub} numberOfLines={1}>
            {apiUrl}
          </Text>
        </View>
      </Pressable>

      <Pressable style={styles.logoutBtn} onPress={confirmSignOut}>
        <LogOut size={18} color={theme.colors.danger} />
        <Text style={styles.logoutText}>Đăng xuất</Text>
      </Pressable>

      <ServerConfigModal
        visible={configOpen}
        onClose={() => setConfigOpen(false)}
        onSaved={(next) => setApiUrl(next)}
      />

      {/* Bottom Sheet Báo sai thông tin hồ sơ */}
      <Modal
        visible={issueOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!issueBusy) setIssueOpen(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetBackdrop}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !issueBusy && setIssueOpen(false)}
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Báo sai thông tin hồ sơ</Text>
              <Pressable
                onPress={() => !issueBusy && setIssueOpen(false)}
                style={styles.sheetClose}
              >
                <X size={20} color={theme.colors.textMuted} />
              </Pressable>
            </View>

            <Text style={styles.sheetLabel}>Loại thông tin cần sửa</Text>
            <View style={styles.catRow}>
              {ISSUE_CATEGORIES.map((cat) => {
                const active = cat === issueCategory;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setIssueCategory(cat)}
                    style={[styles.catChip, active && styles.catChipActive]}
                  >
                    <Text
                      style={[styles.catChipText, active && styles.catChipTextActive]}
                    >
                      {cat}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sheetLabel}>Nội dung chi tiết (ít nhất 10 ký tự)</Text>
            <TextInput
              value={issueContent}
              onChangeText={setIssueContent}
              placeholder="VD: Nhờ CTSV cập nhật đúng lớp sinh hoạt thành 22T_DT1..."
              placeholderTextColor={theme.colors.textMuted}
              multiline
              style={styles.sheetInput}
            />

            {issueError ? <Text style={styles.errText}>{issueError}</Text> : null}

            <Pressable
              disabled={issueBusy}
              onPress={() => void handleCreateIssue()}
              style={[styles.primaryBtn, issueBusy && { opacity: 0.5 }]}
            >
              {issueBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Gửi yêu cầu chỉnh sửa</Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet Đổi mật khẩu (3 con mắt) */}
      <Modal
        visible={pwOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!pwBusy) setPwOpen(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetBackdrop}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !pwBusy && setPwOpen(false)}
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Đổi mật khẩu</Text>
              <Pressable
                onPress={() => !pwBusy && setPwOpen(false)}
                style={styles.sheetClose}
              >
                <X size={20} color={theme.colors.textMuted} />
              </Pressable>
            </View>

            <Text style={styles.sheetLabel}>Mật khẩu hiện tại</Text>
            <View style={styles.pwWrap}>
              <TextInput
                value={currentPw}
                onChangeText={setCurrentPw}
                secureTextEntry={!showCurrent}
                placeholder="Nhập mật khẩu hiện tại"
                placeholderTextColor={theme.colors.textMuted}
                style={styles.pwInput}
              />
              <Pressable onPress={() => setShowCurrent((v) => !v)} style={styles.eyeBtn}>
                {showCurrent ? (
                  <EyeOff size={18} color={theme.colors.textMuted} />
                ) : (
                  <Eye size={18} color={theme.colors.textMuted} />
                )}
              </Pressable>
            </View>

            <Text style={styles.sheetLabel}>Mật khẩu mới (ít nhất 8 ký tự)</Text>
            <View style={styles.pwWrap}>
              <TextInput
                value={newPw}
                onChangeText={setNewPw}
                secureTextEntry={!showNew}
                placeholder="Nhập mật khẩu mới"
                placeholderTextColor={theme.colors.textMuted}
                style={styles.pwInput}
              />
              <Pressable onPress={() => setShowNew((v) => !v)} style={styles.eyeBtn}>
                {showNew ? (
                  <EyeOff size={18} color={theme.colors.textMuted} />
                ) : (
                  <Eye size={18} color={theme.colors.textMuted} />
                )}
              </Pressable>
            </View>

            <Text style={styles.sheetLabel}>Xác nhận mật khẩu mới</Text>
            <View style={styles.pwWrap}>
              <TextInput
                value={confirmPw}
                onChangeText={setConfirmPw}
                secureTextEntry={!showConfirm}
                placeholder="Nhập lại mật khẩu mới"
                placeholderTextColor={theme.colors.textMuted}
                style={styles.pwInput}
              />
              <Pressable onPress={() => setShowConfirm((v) => !v)} style={styles.eyeBtn}>
                {showConfirm ? (
                  <EyeOff size={18} color={theme.colors.textMuted} />
                ) : (
                  <Eye size={18} color={theme.colors.textMuted} />
                )}
              </Pressable>
            </View>

            {pwError ? <Text style={styles.errText}>{pwError}</Text> : null}

            <Pressable
              disabled={pwBusy}
              onPress={() => void handleChangePassword()}
              style={[styles.primaryBtn, pwBusy && { opacity: 0.5 }]}
            >
              {pwBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Lưu mật khẩu mới</Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 36, gap: 12 },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 10,
  },
  name: { fontSize: 19, fontWeight: '800', color: theme.colors.text },
  email: { fontSize: 13, color: theme.colors.textSecondary, marginBottom: 4 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: theme.colors.surfaceMuted,
    paddingTop: 8,
  },
  label: { fontSize: 13, color: theme.colors.textMuted, fontWeight: '600' },
  value: { fontSize: 13, color: theme.colors.text, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: theme.colors.text },
  avgPill: {
    backgroundColor: theme.colors.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  avgText: { fontSize: 12, fontWeight: '800', color: theme.colors.primaryDark },
  emptyText: { fontSize: 13, color: theme.colors.textMuted },
  historyList: { gap: 8 },
  historyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: theme.colors.surfaceMuted,
    paddingTop: 10,
  },
  historyTerm: { fontSize: 13, fontWeight: '700', color: theme.colors.text },
  historySub: { fontSize: 11, color: theme.colors.textMuted },
  historyRight: { alignItems: 'flex-end', gap: 3 },
  historyScore: { fontSize: 15, fontWeight: '800' },
  rankBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  rankText: { fontSize: 10, fontWeight: '800' },
  issueItem: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.sm,
    padding: 10,
    gap: 3,
  },
  issueCat: { fontSize: 12, fontWeight: '800', color: theme.colors.text },
  issueContent: { fontSize: 12, color: theme.colors.textSecondary },
  issueRes: { fontSize: 12, color: '#047857', fontWeight: '600' },
  actionBtn: {
    minHeight: 54,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  actionTextWrap: { flex: 1 },
  actionTitle: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  actionSub: { fontSize: 12, color: theme.colors.textMuted },
  logoutBtn: {
    minHeight: 48,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  logoutText: { fontSize: 15, fontWeight: '700', color: theme.colors.danger },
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
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.text },
  sheetClose: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  sheetLabel: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary },
  catRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  catChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
  },
  catChipActive: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primary,
  },
  catChipText: { fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary },
  catChipTextActive: { color: theme.colors.primaryDark, fontWeight: '800' },
  sheetInput: {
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
  pwWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
  },
  pwInput: { flex: 1, height: 46, paddingHorizontal: 12, fontSize: 14, color: theme.colors.text },
  eyeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  errText: { fontSize: 12, fontWeight: '600', color: theme.colors.danger },
  primaryBtn: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
});
