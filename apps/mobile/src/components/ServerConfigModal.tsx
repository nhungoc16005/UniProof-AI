import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Linking from 'expo-linking';
import { CheckCircle2, Server, Wifi, X, XCircle } from 'lucide-react-native';
import { extractApiError, getApiBaseUrl, mobileApi, setApiBaseUrl } from '../lib/api';
import { theme } from '../theme';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSaved?: (newUrl: string) => void;
}

export const ServerConfigModal: React.FC<Props> = ({ visible, onClose, onSaved }) => {
  const [urlInput, setUrlInput] = useState(getApiBaseUrl());
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (visible) {
      setUrlInput(getApiBaseUrl());
      setStatus(null);
    }
  }, [visible]);

  const getExpoHostIp = (): string | null => {
    try {
      const url = Linking.createURL('/');
      const match = url.match(/^[a-z]+:\/\/([^/:]+)/i);
      const host = match?.[1]?.trim();
      if (!host || host === '127.0.0.1' || host === 'localhost') return null;
      return host;
    } catch {
      return null;
    }
  };

  const applyPortPreset = (port: number) => {
    const expoIp = getExpoHostIp();
    const base = urlInput.trim() || getApiBaseUrl();
    const match = base.match(/^(https?:\/\/[^:/]+)/i);
    const parsedHost = match ? match[1] : null;
    const isLocal =
      !parsedHost ||
      parsedHost.includes('127.0.0.1') ||
      parsedHost.includes('localhost');
    const host = isLocal && expoIp ? `http://${expoIp}` : parsedHost || 'http://192.168.1.x';
    setUrlInput(`${host}:${port}/api`);
    setStatus(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setStatus(null);
    try {
      const res = await mobileApi.testConnection(urlInput);
      setStatus({ ok: res.ok, text: `${res.message} (${res.url})` });
    } catch (err) {
      setStatus({ ok: false, text: extractApiError(err).message });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await setApiBaseUrl(urlInput);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setStatus({ ok: false, text: extractApiError(err).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Server size={20} color={theme.colors.primary} />
              <Text style={styles.title}>Cấu hình máy chủ Backend</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
              <X size={20} color={theme.colors.textMuted} />
            </Pressable>
          </View>

          <Text style={styles.hint}>
            Dùng IP Wi-Fi của máy Mac (chạy trên Mac: <Text style={styles.code}>ipconfig getifaddr en0</Text>)
          </Text>

          <Text style={styles.label}>Địa chỉ API Backend</Text>
          <TextInput
            value={urlInput}
            onChangeText={(text) => {
              setUrlInput(text);
              setStatus(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="http://192.168.1.10:3001/api"
            placeholderTextColor={theme.colors.textMuted}
            style={styles.input}
          />

          <Text style={styles.label}>Chọn nhanh cổng</Text>
          <View style={styles.presetRow}>
            <Pressable style={styles.presetBtn} onPress={() => applyPortPreset(3001)}>
              <Text style={styles.presetText}>Backend chính (:3001)</Text>
            </Pressable>
            <Pressable style={styles.presetBtn} onPress={() => applyPortPreset(3100)}>
              <Text style={styles.presetText}>Simulator DB (:3100)</Text>
            </Pressable>
          </View>

          {status && (
            <View style={[styles.statusBox, status.ok ? styles.statusOk : styles.statusErr]}>
              {status.ok ? (
                <CheckCircle2 size={16} color={theme.colors.success} />
              ) : (
                <XCircle size={16} color={theme.colors.danger} />
              )}
              <Text style={[styles.statusText, { color: status.ok ? theme.colors.success : theme.colors.danger }]}>
                {status.text}
              </Text>
            </View>
          )}

          <View style={styles.actions}>
            <Pressable
              style={[styles.secondaryBtn, testing && styles.disabled]}
              disabled={testing || saving}
              onPress={handleTest}
            >
              {testing ? (
                <ActivityIndicator size="small" color={theme.colors.primary} />
              ) : (
                <Wifi size={16} color={theme.colors.primary} />
              )}
              <Text style={styles.secondaryBtnText}>Kiểm tra kết nối</Text>
            </Pressable>

            <Pressable
              style={[styles.primaryBtn, saving && styles.disabled]}
              disabled={testing || saving || !urlInput.trim()}
              onPress={handleSave}
            >
              {saving && <ActivityIndicator size="small" color="#FFFFFF" />}
              <Text style={styles.primaryBtnText}>Lưu địa chỉ</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
    gap: 12,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 99,
    backgroundColor: theme.colors.border,
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: theme.colors.text,
  },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  hint: {
    fontSize: 13,
    color: theme.colors.textSecondary,
    lineHeight: 18,
  },
  code: {
    fontWeight: '700',
    color: theme.colors.text,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textSecondary,
    textTransform: 'uppercase',
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    fontSize: 14,
    color: theme.colors.text,
    backgroundColor: theme.colors.background,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  presetText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
  },
  statusOk: {
    backgroundColor: theme.colors.successSoft,
    borderColor: '#A7F3D0',
  },
  statusErr: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: '#FECACA',
  },
  statusText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  primaryBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.5,
  },
});
