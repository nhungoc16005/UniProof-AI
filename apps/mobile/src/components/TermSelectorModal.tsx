import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Calendar, Check, X } from 'lucide-react-native';
import { Term } from '../types';
import { theme } from '../theme';

interface Props {
  visible: boolean;
  terms: Term[];
  selectedTermId: string;
  onSelect: (termId: string) => void;
  onClose: () => void;
}

const TERM_STATUS_LABELS: Record<Term['status'], { label: string; bg: string; text: string }> = {
  ACTIVE: { label: 'Đang mở', bg: '#ECFDF5', text: '#047857' },
  REVIEWING: { label: 'Đang xét duyệt', bg: '#EFF6FF', text: '#1D4ED8' },
  UPCOMING: { label: 'Sắp mở', bg: '#F8FAFC', text: '#475569' },
  CLOSED: { label: 'Đã chốt', bg: '#F1F5F9', text: '#64748B' },
};

export const TermSelectorModal: React.FC<Props> = ({
  visible,
  terms,
  selectedTermId,
  onSelect,
  onClose,
}) => {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Calendar size={20} color={theme.colors.primary} />
              <Text style={styles.title}>Chọn học kỳ đánh giá</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
              <X size={20} color={theme.colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {terms.length === 0 ? (
              <Text style={styles.empty}>Chưa có học kỳ nào.</Text>
            ) : (
              terms.map((t) => {
                const active = t.id === selectedTermId;
                const badge = TERM_STATUS_LABELS[t.status] || TERM_STATUS_LABELS.CLOSED;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => {
                      onSelect(t.id);
                      onClose();
                    }}
                    style={[styles.item, active && styles.itemActive]}
                  >
                    <View style={styles.itemBody}>
                      <Text style={[styles.itemTitle, active && styles.itemTitleActive]}>
                        {t.name}
                      </Text>
                      <View style={styles.itemMetaRow}>
                        <Text style={styles.itemCode}>{t.code}</Text>
                        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.badgeText, { color: badge.text }]}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                    </View>
                    {active && <Check size={18} color={theme.colors.primary} />}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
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
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    maxHeight: '72%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.border,
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 17, fontWeight: '700', color: theme.colors.text },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { flexGrow: 0 },
  listContent: { gap: 10, paddingBottom: 8 },
  empty: {
    textAlign: 'center',
    paddingVertical: 24,
    color: theme.colors.textMuted,
    fontSize: 14,
  },
  item: {
    minHeight: 58,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  itemActive: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primarySoft,
  },
  itemBody: { flex: 1, gap: 4 },
  itemTitle: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  itemTitleActive: { color: theme.colors.primaryDark },
  itemMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemCode: { fontSize: 12, color: theme.colors.textMuted, fontWeight: '600' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '700' },
});
