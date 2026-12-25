import axios, { AxiosError, AxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import {
  ApiErrorShape,
  AppealItem,
  AssessmentPreflight,
  ConductDashboardSummary,
  EvidenceAiInspectResult,
  EvidenceItem,
  EvidenceListResponse,
  MobileUser,
  NotificationItem,
  ProfileDataIssueItem,
  RubricPayload,
  ScoreHistoryResponse,
  Term,
} from '../types';

const TOKEN_KEY = 'edupoint_mobile_token';
const USER_KEY = 'edupoint_mobile_user';
const API_URL_KEY = 'edupoint_mobile_api_url';

export const DEFAULT_API_BASE_URL =
  (process.env.EXPO_PUBLIC_API_URL || '').trim() || 'http://127.0.0.1:3001/api';

let currentApiBaseUrl = DEFAULT_API_BASE_URL;
let unauthorizedHandler: ((reason?: string) => void) | null = null;

export function normalizeApiBaseUrl(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (!cleaned) return DEFAULT_API_BASE_URL;
  return /\/api$/i.test(cleaned) ? cleaned : `${cleaned}/api`;
}

export function getApiBaseUrl(): string {
  return currentApiBaseUrl;
}

export async function initApiBaseUrl(): Promise<string> {
  try {
    const saved = await SecureStore.getItemAsync(API_URL_KEY);
    if (saved && saved.trim()) {
      currentApiBaseUrl = normalizeApiBaseUrl(saved);
    } else {
      currentApiBaseUrl = normalizeApiBaseUrl(DEFAULT_API_BASE_URL);
    }
  } catch {
    currentApiBaseUrl = normalizeApiBaseUrl(DEFAULT_API_BASE_URL);
  }
  http.defaults.baseURL = currentApiBaseUrl;
  return currentApiBaseUrl;
}

export async function setApiBaseUrl(rawUrl: string): Promise<string> {
  const normalized = normalizeApiBaseUrl(rawUrl);
  currentApiBaseUrl = normalized;
  http.defaults.baseURL = normalized;
  await SecureStore.setItemAsync(API_URL_KEY, normalized);
  return normalized;
}

export function setUnauthorizedHandler(handler: ((reason?: string) => void) | null) {
  unauthorizedHandler = handler;
}

export async function getStoredToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function saveSession(token: string, user: MobileUser): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
}

export async function getStoredUser(): Promise<MobileUser | null> {
  const raw = await SecureStore.getItemAsync(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MobileUser;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(USER_KEY);
}

export const http = axios.create({
  baseURL: currentApiBaseUrl,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

http.interceptors.request.use(async (config) => {
  config.baseURL = currentApiBaseUrl;
  const token = await getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function extractApiError(err: unknown): ApiErrorShape {
  if (axios.isAxiosError(err)) {
    const axiosErr = err as AxiosError<any>;
    const payload = axiosErr.response?.data;
    const message =
      payload?.error?.message ||
      payload?.message ||
      (axiosErr.code === 'ECONNABORTED'
        ? 'Kết nối tới máy chủ quá thời gian chờ.'
        : !axiosErr.response
          ? 'Không thể kết nối tới máy chủ. Kiểm tra lại Wi-Fi và địa chỉ IP Backend.'
          : 'Yêu cầu thất bại.');
    return {
      message: Array.isArray(message) ? message.join(', ') : String(message),
      code: payload?.error?.code || payload?.code,
      status: axiosErr.response?.status,
    };
  }
  if (err instanceof Error) {
    return { message: err.message };
  }
  return { message: 'Đã xảy ra lỗi không xác định.' };
}

http.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<any>) => {
    const status = error.response?.status;
    const url = error.config?.url || '';
    const isAuthLogin = url.includes('/auth/login');
    if (status === 401 && !isAuthLogin) {
      const hadToken = Boolean(await getStoredToken());
      await clearSession();
      if (hadToken && unauthorizedHandler) {
        const msg =
          error.response?.data?.error?.message ||
          error.response?.data?.message ||
          'Phiên đăng nhập đã hết hạn hoặc tài khoản đã bị khóa. Vui lòng đăng nhập lại.';
        unauthorizedHandler(msg);
      }
    }
    return Promise.reject(error);
  },
);

/** Unwrap ResponseInterceptor envelope { success, data, meta } */
function unwrapData<T>(payload: any): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return payload.data as T;
  }
  return payload as T;
}

export async function uploadMultipart<T = any>(
  path: string,
  formData: FormData,
  config?: AxiosRequestConfig,
): Promise<T> {
  const token = await getStoredToken();
  const response = await fetch(`${currentApiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: 'application/json',
      ...(config?.headers as Record<string, string> | undefined),
    },
    body: formData,
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const msg = json?.error?.message || json?.message || `Upload thất bại (HTTP ${response.status})`;
    throw new Error(Array.isArray(msg) ? msg.join(', ') : String(msg));
  }
  return unwrapData<T>(json);
}

export const mobileApi = {
  async testConnection(rawUrl?: string): Promise<{ ok: boolean; url: string; message: string }> {
    const target = rawUrl ? normalizeApiBaseUrl(rawUrl) : currentApiBaseUrl;
    const res = await axios.get(`${target}/health/live`, { timeout: 6000 });
    const data = unwrapData<{ status?: string }>(res.data);
    return {
      ok: data?.status === 'ok',
      url: target,
      message: data?.status === 'ok' ? 'Kết nối thành công tới Backend!' : 'Phản hồi không hợp lệ.',
    };
  },

  async login(email: string, password: string): Promise<{ accessToken: string; user: MobileUser }> {
    const res = await http.post('/auth/login', { email: email.trim(), password });
    return unwrapData<{ accessToken: string; user: MobileUser }>(res.data);
  },

  async getMe(): Promise<MobileUser> {
    const res = await http.get('/auth/me');
    return unwrapData<MobileUser>(res.data);
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<{ message: string }> {
    const res = await http.post('/auth/change-password', { currentPassword, newPassword });
    return unwrapData<{ message: string }>(res.data);
  },

  async logout(): Promise<void> {
    try {
      await http.post('/auth/logout');
    } catch {
      // Bỏ qua lỗi mạng khi đăng xuất
    } finally {
      await clearSession();
    }
  },

  async getTerms(): Promise<Term[]> {
    const res = await http.get('/terms');
    const data = unwrapData<Term[] | { items?: Term[] }>(res.data);
    return Array.isArray(data) ? data : data?.items ?? [];
  },

  async getMyAssessments(termId: string): Promise<RubricPayload> {
    const res = await http.get('/assessments/me', { params: { termId } });
    return unwrapData<RubricPayload>(res.data);
  },

  async saveSelfAssessments(
    termId: string,
    scores: Array<{ criterionId: string; score: number | null }>,
  ): Promise<RubricPayload> {
    const res = await http.post('/assessments/me/save', { scores }, { params: { termId } });
    return unwrapData<RubricPayload>(res.data);
  },

  async getAssessmentPreflight(termId: string): Promise<AssessmentPreflight> {
    const res = await http.get('/assessments/me/preflight', { params: { termId } });
    return unwrapData<AssessmentPreflight>(res.data);
  },

  async submitSelfAssessment(termId: string): Promise<{ submittedEvidenceCount: number }> {
    const res = await http.post('/assessments/me/submit', {}, { params: { termId } });
    return unwrapData<{ submittedEvidenceCount: number }>(res.data);
  },

  async getConductDashboard(termId: string): Promise<ConductDashboardSummary> {
    const res = await http.get('/scores/dashboard', { params: { termId } });
    return unwrapData<ConductDashboardSummary>(res.data);
  },

  async getNotifications(): Promise<{ items: NotificationItem[]; unreadCount: number }> {
    const res = await http.get('/notifications');
    const data = unwrapData<
      NotificationItem[] | { items?: NotificationItem[]; unreadCount?: number }
    >(res.data);
    if (Array.isArray(data)) {
      return {
        items: data,
        unreadCount: data.filter((item) => !item.isRead).length,
      };
    }
    const items = data?.items ?? [];
    return {
      items,
      unreadCount:
        typeof data?.unreadCount === 'number'
          ? data.unreadCount
          : items.filter((item) => !item.isRead).length,
    };
  },

  async markNotificationRead(id: string): Promise<void> {
    await http.patch(`/notifications/${id}/read`);
  },

  async markAllNotificationsRead(): Promise<void> {
    await http.patch('/notifications/read-all');
  },

  async getEvidencesPage(params: {
    studentId?: string;
    termId?: string;
    status?: string;
    statusGroup?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<EvidenceListResponse> {
    const res = await http.get('/evidence', { params });
    const data = unwrapData<EvidenceListResponse | EvidenceItem[]>(res.data);
    if (Array.isArray(data)) {
      return {
        items: data,
        total: data.length,
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 20,
      };
    }
    return data;
  },

  async getEvidenceById(id: string): Promise<EvidenceItem> {
    const res = await http.get(`/evidence/${id}`);
    return unwrapData<EvidenceItem>(res.data);
  },

  async createEvidence(payload: {
    termId: string;
    activityId?: string;
    declaredActivityName?: string;
    description?: string;
    declaredRole?: string;
    evidenceType: string;
    participationDate?: string;
    criterionId?: string;
    criterionCode?: string;
    draft?: boolean;
  }): Promise<EvidenceItem> {
    const res = await http.post('/evidence', payload);
    return unwrapData<EvidenceItem>(res.data);
  },

  async uploadDraftFile(
    evidenceId: string,
    payload: { fileName: string; fileType: string; fileData: string },
  ): Promise<any> {
    const res = await http.post(`/evidence/${evidenceId}/files/upload`, payload, {
      timeout: 60000,
    });
    return unwrapData(res.data);
  },

  async deleteEvidence(id: string): Promise<void> {
    await http.delete(`/evidence/${id}`);
  },

  async withdrawEvidence(id: string): Promise<EvidenceItem> {
    const res = await http.post(`/evidence/${id}/withdraw`);
    return unwrapData<EvidenceItem>(res.data);
  },

  async submitEvidence(id: string): Promise<EvidenceItem> {
    const res = await http.post(`/evidence/${id}/submit`);
    return unwrapData<EvidenceItem>(res.data);
  },

  async testEvidenceAi(id: string): Promise<EvidenceAiInspectResult> {
    const res = await http.post(`/evidence/${id}/test-ai`, {}, { timeout: 90000 });
    return unwrapData<EvidenceAiInspectResult>(res.data);
  },

  async supplementEvidence(
    id: string,
    payload: {
      explanation?: string;
      fileName?: string;
      fileType?: string;
      fileData?: string;
    },
  ): Promise<EvidenceItem> {
    const res = await http.post(`/evidence/${id}/supplement`, payload, {
      timeout: 60000,
    });
    return unwrapData<EvidenceItem>(res.data);
  },

  async inspectUploadedAi(payload: {
    activityName?: string;
    evidenceType: string;
    declaredStudent: { fullName: string; studentCode?: string };
    participationDate?: string;
    termStartDate?: string;
    termEndDate?: string;
    fileData: string;
    fileName?: string;
    fileType?: string;
  }): Promise<EvidenceAiInspectResult> {
    const res = await http.post('/evidence/ai/inspect-upload', payload, {
      timeout: 90000,
    });
    return unwrapData<EvidenceAiInspectResult>(res.data);
  },

  async getAppeals(termId: string): Promise<AppealItem[]> {
    const res = await http.get('/appeals', { params: { termId, page: 1, pageSize: 50 } });
    const data = unwrapData<AppealItem[] | { items?: AppealItem[] }>(res.data);
    return Array.isArray(data) ? data : data?.items ?? [];
  },

  async createAppeal(payload: {
    publicationRevision: number;
    criterionAssessmentId: string;
    content: string;
    attachments?: Array<{ name: string; mime: string; base64: string }>;
  }): Promise<AppealItem> {
    const res = await http.post('/appeals', payload, { timeout: 60000 });
    return unwrapData<AppealItem>(res.data);
  },

  getAppealAttachmentUrl(appealId: string, fileId: string): string {
    return `${currentApiBaseUrl}/appeals/${appealId}/attachments/${fileId}`;
  },

  async getScoreHistory(): Promise<ScoreHistoryResponse> {
    const res = await http.get('/scores/history');
    return unwrapData<ScoreHistoryResponse>(res.data);
  },

  async getMyProfileIssues(): Promise<ProfileDataIssueItem[]> {
    const res = await http.get('/profile-data-issues/mine');
    const data = unwrapData<ProfileDataIssueItem[] | { items?: ProfileDataIssueItem[] }>(res.data);
    return Array.isArray(data) ? data : data?.items ?? [];
  },

  async createProfileIssue(payload: {
    category: string;
    content: string;
  }): Promise<ProfileDataIssueItem> {
    const res = await http.post('/profile-data-issues', payload);
    return unwrapData<ProfileDataIssueItem>(res.data);
  },
};
