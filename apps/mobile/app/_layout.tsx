import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { TermProvider } from '../src/context/TermContext';
import { theme } from '../src/theme';

function AuthGate() {
  const { user, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    const rootSegment = segments[0];

    if (!user) {
      if (rootSegment !== 'login') {
        router.replace('/login');
      }
      return;
    }

    if (user.isFirstLogin) {
      if (rootSegment !== 'first-login') {
        router.replace('/first-login');
      }
      return;
    }

    if (
      rootSegment !== '(tabs)' &&
      rootSegment !== 'account' &&
      rootSegment !== 'notifications' &&
      rootSegment !== 'evidence'
    ) {
      router.replace('/(tabs)/home');
    }
  }, [user, isLoading, segments, router]);

  if (isLoading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={styles.loaderText}>Đang khởi tạo EduPoint...</Text>
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="login" />
      <Stack.Screen name="first-login" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen
        name="account"
        options={{
          headerShown: true,
          title: 'Tài khoản cá nhân',
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTitleStyle: { fontWeight: '700', fontSize: 17, color: theme.colors.text },
          headerShadowVisible: false,
          headerTintColor: theme.colors.primary,
          headerBackTitle: 'Quay lại',
        }}
      />
      <Stack.Screen
        name="notifications"
        options={{
          headerShown: true,
          title: 'Thông báo',
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTitleStyle: { fontWeight: '700', fontSize: 17, color: theme.colors.text },
          headerShadowVisible: false,
          headerTintColor: theme.colors.primary,
          headerBackTitle: 'Quay lại',
        }}
      />
      <Stack.Screen
        name="evidence/create"
        options={{
          headerShown: true,
          title: 'Thêm minh chứng',
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTitleStyle: { fontWeight: '700', fontSize: 17, color: theme.colors.text },
          headerShadowVisible: false,
          headerTintColor: theme.colors.primary,
          headerBackTitle: 'Quay lại',
        }}
      />
      <Stack.Screen
        name="evidence/[id]"
        options={{
          headerShown: true,
          title: 'Chi tiết minh chứng',
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTitleStyle: { fontWeight: '700', fontSize: 17, color: theme.colors.text },
          headerShadowVisible: false,
          headerTintColor: theme.colors.primary,
          headerBackTitle: 'Quay lại',
        }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <TermProvider>
          <StatusBar style="dark" />
          <AuthGate />
        </TermProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.background,
    gap: 12,
  },
  loaderText: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    fontWeight: '500',
  },
});
