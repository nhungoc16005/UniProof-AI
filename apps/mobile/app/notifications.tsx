import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react-native';
import { useTerm } from '../src/context/TermContext';
import { extractApiError, mobileApi } from '../src/lib/api';
import { NotificationItem } from '../src/types';
import { theme } from '../src/theme';

function extractTermId(path: string): string | null {
  const match = path.match(/[?&]termId=([^&]+)/i);
  return match ? decodeURIComponent(match[1]) : null;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { selectTerm } = useTerm();

  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const res = await mobileApi.getNotifications();
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleItems = useMemo(
    () => (filter === 'UNREAD' ? items.filter((x) => !x.isRead) : items),
    [items, filter],
  );

  const navigateFromTarget = (rawPath?: string | null) => {
    if (!rawPath) return;
    const termId = extractTermId(rawPath);
    if (termId) selectTerm(termId);

    const pathOnly = rawPath.split('?')[0];
    if (pathOnly.startsWith('/student/scores')) {
      router.push('/(tabs)/scores');
      return;
    }
    const evMatch = pathOnly.match(/^\/student\/evidence\/([^/]+)/);
    if (evMatch?.[1]) {
      router.push(`/evidence/${evMatch[1]}`);
      return;
    }
    if (pathOnly.startsWith('/student/evidence')) {
      router.push('/(tabs)/evidence');
      return;
    }
    if (pathOnly.startsWith('/student/appeals')) {
      router.push('/(tabs)/appeals');
      return;
    }
    if (pathOnly.startsWith('/account')) {
      router.push('/account');
    }
  };

  const handlePressItem = async (item: NotificationItem) => {
    if (!item.isRead) {
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, isRead: true } : x)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      try {
        await mobileApi.markNotificationRead(item.id);
      } catch {
        void load(true);
      }
    }
    navigateFromTarget(item.targetPath || item.link);
  };

  const handleMarkAll = async () => {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await mobileApi.markAllNotificationsRead();
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setMarkingAll(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <View style={styles.filterTabs}>
          <Pressable
            onPress={() => setFilter('ALL')}
            style={[styles.filterTab, filter === 'ALL' && styles.filterTabActive]}
          >
            <Text
              style={[
                styles.filterTabText,
                filter === 'ALL' && styles.filterTabTextActive,
              ]}
            >
              Tất cả ({items.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setFilter('UNREAD')}
            style={[styles.filterTab, filter === 'UNREAD' && styles.filterTabActive]}
          >
            <Text
              style={[
                styles.filterTabText,
                filter === 'UNREAD' && styles.filterTabTextActive,
              ]}
            >
              Chưa đọc ({unreadCount})
            </Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => void handleMarkAll()}
          disabled={markingAll || unreadCount === 0}
          style={[
            styles.markAllBtn,
            (markingAll || unreadCount === 0) && { opacity: 0.45 },
          ]}
        >
          <CheckCheck size={15} color={theme.colors.primary} />
          <Text style={styles.markAllText}>Đọc hết</Text>
        </Pressable>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void load()} style={styles.retryBtn}>
            <RefreshCw size={14} color={theme.colors.danger} />
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      ) : null}

      <FlatList
        data={visibleItems}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load(true);
            }}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Bell size={34} color={theme.colors.textMuted} />
            <Text style={styles.emptyText}>
              {filter === 'UNREAD'
                ? 'Không còn thông báo chưa đọc.'
                : 'Chưa có thông báo nào.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void handlePressItem(item)}
            style={[styles.card, !item.isRead && styles.cardUnread]}
          >
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>{item.title}</Text>
              {!item.isRead && <View style={styles.dot} />}
            </View>
            <Text style={styles.cardBody}>{item.body}</Text>
            <Text style={styles.cardTime}>
              {new Date(item.createdAt).toLocaleString('vi-VN')}
            </Text>
          </Pressable>
        )}
      />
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
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    gap: 8,
  },
  filterTabs: { flexDirection: 'row', gap: 6 },
  filterTab: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterTabActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterTabText: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary },
  filterTabTextActive: { color: '#FFFFFF' },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.primarySoft,
  },
  markAllText: { fontSize: 12, fontWeight: '700', color: theme.colors.primary },
  errorBox: {
    margin: 16,
    padding: 12,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.dangerSoft,
    borderWidth: 1,
    borderColor: '#FECACA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  errorText: { flex: 1, fontSize: 13, color: theme.colors.danger, fontWeight: '600' },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
  },
  retryText: { fontSize: 12, fontWeight: '700', color: theme.colors.danger },
  listContent: { padding: 16, gap: 10, flexGrow: 1 },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 64, gap: 10 },
  emptyText: { fontSize: 14, color: theme.colors.textMuted },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 14,
    gap: 6,
  },
  cardUnread: { backgroundColor: '#F8FAFF', borderColor: '#BFDBFE' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: theme.colors.text },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.primary },
  cardBody: { fontSize: 13, color: theme.colors.textSecondary, lineHeight: 19 },
  cardTime: { fontSize: 11, color: theme.colors.textMuted },
});
