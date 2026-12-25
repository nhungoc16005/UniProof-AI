import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Eye, EyeOff, GraduationCap, Settings } from 'lucide-react-native';
import { useAuth } from '../src/context/AuthContext';
import { extractApiError, getApiBaseUrl } from '../src/lib/api';
import { ServerConfigModal } from '../src/components/ServerConfigModal';
import { theme } from '../src/theme';

export default function LoginScreen() {
  const { signIn, authNotice, clearAuthNotice } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [apiUrlLabel, setApiUrlLabel] = useState(getApiBaseUrl());

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }
    setSubmitting(true);
    setError('');
    clearAuthNotice();
    try {
      await signIn(email, password);
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.topBar}>
            <View style={styles.serverChip}>
              <Text style={styles.serverChipText} numberOfLines={1}>
                API: {apiUrlLabel}
              </Text>
            </View>
            <Pressable
              onPress={() => setConfigOpen(true)}
              style={styles.settingsBtn}
              accessibilityLabel="Cấu hình máy chủ Backend"
            >
              <Settings size={20} color={theme.colors.textSecondary} />
            </Pressable>
          </View>

          <View style={styles.brandBox}>
            <View style={styles.logoCircle}>
              <GraduationCap size={32} color="#FFFFFF" />
            </View>
            <Text style={styles.brandTitle}>EduPoint Sinh viên</Text>
            <Text style={styles.brandSub}>
              Đánh giá Điểm rèn luyện · ĐHBK — ĐH Đà Nẵng
            </Text>
          </View>

          {!!authNotice && (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{authNotice}</Text>
            </View>
          )}

          {!!error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <View style={styles.card}>
            <View style={styles.field}>
              <Text style={styles.label}>Email sinh viên</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                placeholder="mssv@sv.dut.udn.vn"
                placeholderTextColor={theme.colors.textMuted}
                style={styles.input}
                editable={!submitting}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Mật khẩu</Text>
              <View style={styles.passwordWrap}>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  placeholder="Nhập mật khẩu"
                  placeholderTextColor={theme.colors.textMuted}
                  style={styles.passwordInput}
                  editable={!submitting}
                  onSubmitEditing={handleLogin}
                />
                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  style={styles.eyeBtn}
                  accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? (
                    <EyeOff size={18} color={theme.colors.textMuted} />
                  ) : (
                    <Eye size={18} color={theme.colors.textMuted} />
                  )}
                </Pressable>
              </View>
            </View>

            <Pressable
              onPress={handleLogin}
              disabled={submitting}
              style={({ pressed }) => [
                styles.loginBtn,
                pressed && styles.loginBtnPressed,
                submitting && styles.disabled,
              ]}
            >
              {submitting && <ActivityIndicator size="small" color="#FFFFFF" />}
              <Text style={styles.loginBtnText}>
                {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </Text>
            </Pressable>
          </View>

          <Text style={styles.footerNote}>
            Ứng dụng dành riêng cho Sinh viên. Cán bộ Khoa và Phòng CTSV vui lòng đăng nhập trên cổng Web.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <ServerConfigModal
        visible={configOpen}
        onClose={() => setConfigOpen(false)}
        onSaved={(newUrl) => setApiUrlLabel(newUrl)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  flex: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    padding: 20,
    justifyContent: 'center',
    gap: 16,
  },
  topBar: {
    position: 'absolute',
    top: 12,
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  serverChip: {
    flex: 1,
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: theme.radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  serverChipText: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    fontWeight: '600',
  },
  settingsBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandBox: {
    alignItems: 'center',
    marginTop: 48,
    marginBottom: 4,
    gap: 8,
  },
  logoCircle: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: theme.colors.text,
  },
  brandSub: {
    fontSize: 13,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  noticeBox: {
    backgroundColor: theme.colors.warningSoft,
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: theme.radius.md,
    padding: 12,
  },
  noticeText: {
    fontSize: 13,
    color: '#92400E',
    fontWeight: '500',
  },
  errorBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: theme.radius.md,
    padding: 12,
  },
  errorText: {
    fontSize: 13,
    color: theme.colors.danger,
    fontWeight: '600',
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 14,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    fontSize: 15,
    color: theme.colors.text,
    backgroundColor: theme.colors.background,
  },
  passwordWrap: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.background,
    paddingLeft: 14,
  },
  passwordInput: {
    flex: 1,
    minHeight: 48,
    fontSize: 15,
    color: theme.colors.text,
  },
  eyeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginBtn: {
    minHeight: 50,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  loginBtnPressed: {
    backgroundColor: theme.colors.primaryDark,
  },
  loginBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.6,
  },
  footerNote: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 12,
  },
});
