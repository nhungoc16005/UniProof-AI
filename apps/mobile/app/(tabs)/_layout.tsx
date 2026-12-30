import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, useFocusEffect, useRouter } from 'expo-router';
import { Bell, ClipboardCheck, FileCheck2, Home, MessageSquareWarning, User } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/AuthContext';
import { mobileApi } from '../../src/lib/api';
import { theme } from '../../src/theme';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      const syncNotifs = () => {
        mobileApi
          .getNotifications()
          .then((res) => setUnreadCount(res.unreadCount))
          .catch(() => undefined);
      };
      syncNotifs();
      const timer = setInterval(syncNotifs, 15_000);
      return () => clearInterval(timer);
    }, [user]),
  );

  const initials = (user?.fullName || 'SV')
    .trim()
    .split(/\s+/)
    .slice(-1)[0]
    ?.charAt(0)
    .toUpperCase();

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTitleStyle: { fontWeight: '700', fontSize: 17, color: theme.colors.text },
        headerShadowVisible: false,
        headerRight: () => (
          <View style={styles.headerRightRow}>
            <Pressable
              onPress={() => router.push('/notifications')}
              accessibilityLabel="Thông báo"
              hitSlop={8}
              style={styles.bellBtn}
            >
              <Bell size={19} color={theme.colors.text} />
              {unreadCount > 0 && (
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              )}
            </Pressable>
            <Pressable
              onPress={() => router.push('/account')}
              accessibilityLabel="Tài khoản cá nhân"
              hitSlop={8}
              style={styles.avatarBtn}
            >
              {initials ? (
                <Text style={styles.avatarText}>{initials}</Text>
              ) : (
                <User size={18} color={theme.colors.primary} />
              )}
            </Pressable>
          </View>
        ),
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textMuted,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          height: 58 + Math.max(insets.bottom, 10),
          paddingBottom: Math.max(insets.bottom, 10),
          paddingTop: 8,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: 'Trang chủ',
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="scores"
        options={{
          title: 'Phiếu điểm',
          tabBarIcon: ({ color, size }) => <ClipboardCheck size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="evidence"
        options={{
          title: 'Minh chứng',
          tabBarIcon: ({ color, size }) => <FileCheck2 size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="appeals"
        options={{
          title: 'Phúc khảo',
          tabBarIcon: ({ color, size }) => <MessageSquareWarning size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  headerRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginRight: 16,
  },
  bellBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: theme.colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  avatarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.primarySoft,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.primaryDark,
  },
});
