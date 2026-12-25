import React, { createContext, useContext, useEffect, useState } from 'react';
import { MobileUser } from '../types';
import {
  clearSession,
  extractApiError,
  getStoredToken,
  getStoredUser,
  initApiBaseUrl,
  mobileApi,
  saveSession,
  setUnauthorizedHandler,
} from '../lib/api';

interface AuthContextValue {
  user: MobileUser | null;
  isLoading: boolean;
  authNotice: string;
  clearAuthNotice: () => void;
  signIn: (email: string, password: string) => Promise<MobileUser>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
  completeFirstLoginChange: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const STUDENT_ONLY_ERROR =
  'Ứng dụng di động EduPoint chỉ dành cho Sinh viên. Cán bộ Khoa / Phòng CTSV vui lòng sử dụng phiên bản Web.';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<MobileUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState('');

  useEffect(() => {
    setUnauthorizedHandler((reason) => {
      setUser(null);
      if (reason) setAuthNotice(reason);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await initApiBaseUrl();
        const [token, cachedUser] = await Promise.all([getStoredToken(), getStoredUser()]);
        if (!token) {
          if (active) setUser(null);
          return;
        }
        if (cachedUser?.role === 'STUDENT' && active) {
          setUser(cachedUser);
          setIsLoading(false);
        }
        const me = await mobileApi.getMe();
        if (me.role !== 'STUDENT') {
          await clearSession();
          if (active) {
            setUser(null);
            setAuthNotice(STUDENT_ONLY_ERROR);
          }
          return;
        }
        await saveSession(token, me);
        if (active) setUser(me);
      } catch {
        // Giữ nguyên trạng thái: interceptor đã xử lý nếu 401
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const signIn = async (email: string, password: string): Promise<MobileUser> => {
    setAuthNotice('');
    const { accessToken, user: loggedUser } = await mobileApi.login(email, password);
    if (loggedUser.role !== 'STUDENT') {
      await clearSession();
      throw new Error(STUDENT_ONLY_ERROR);
    }
    await saveSession(accessToken, loggedUser);
    setUser(loggedUser);
    return loggedUser;
  };

  const signOut = async () => {
    await mobileApi.logout();
    setUser(null);
  };

  const refreshMe = async () => {
    try {
      const me = await mobileApi.getMe();
      const token = await getStoredToken();
      if (me.role !== 'STUDENT') {
        await clearSession();
        setUser(null);
        setAuthNotice(STUDENT_ONLY_ERROR);
        return;
      }
      if (token) await saveSession(token, me);
      setUser(me);
    } catch (err) {
      throw new Error(extractApiError(err).message);
    }
  };

  const completeFirstLoginChange = async (currentPassword: string, newPassword: string) => {
    await mobileApi.changePassword(currentPassword, newPassword);
    // AuthService tăng authVersion khi đổi mật khẩu -> đăng nhập lại bằng mật khẩu mới để lấy JWT mới
    if (user?.email) {
      try {
        await signIn(user.email, newPassword);
        return;
      } catch {
        // Fallback nếu không tự đăng nhập lại được
      }
    }
    await clearSession();
    setUser(null);
    setAuthNotice('Đổi mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        authNotice,
        clearAuthNotice: () => setAuthNotice(''),
        signIn,
        signOut,
        refreshMe,
        completeFirstLoginChange,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider');
  return ctx;
}
