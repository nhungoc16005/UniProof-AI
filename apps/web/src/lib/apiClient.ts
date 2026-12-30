import axios from 'axios';
import { 
  Evidence, 
  User, 
  Term, 
  Criterion, 
  Notification, 
  ReviewDecision, 
  Appeal,
  Activity,
  Faculty,
  Class,
  RubricPayload,
  CriterionAssessment,
  EvidenceFile,
  EvidenceAiTestResult,
  EvidenceInspectionResult,
  EvidenceInspectRequest,
  RubricDefinition,
  RubricTemplate,
  RubricTemplateVersionSummary,
  DeadlineExtensionTargetItem,
  DeadlineExtensionRow,
  GroundingImportBatch,
  PreviewImportResult,
  ConfirmImportResult,
  PreviewFinalizeResult,
  FinalizeStudentResult,
  BatchFinalizeResult,
  ImportBatchType,
} from '../types';

export const API_BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:3001/api';

export const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15_000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor đính kèm Token
http.interceptors.request.use((config) => {
  const token = localStorage.getItem('edupoint_auth_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Interceptor xử lý lỗi 401 & 403 đổi mật khẩu lần đầu
http.interceptors.response.use(
  (response) => response,
  (error) => {
    // Backend wraps errors in { error: { message } }; page handlers read message.
    const payload = error.response?.data;
    if (payload?.error?.message && !payload.message) {
      payload.message = payload.error.message;
    }
    const errorCode = payload?.error?.code || payload?.code;
    if (error.response?.status === 403 && errorCode === 'FIRST_LOGIN_PASSWORD_CHANGE_REQUIRED') {
      if (!window.location.pathname.includes('/account')) {
        console.warn('Yêu cầu đổi mật khẩu lần đầu. Chuyển hướng tới trang đổi mật khẩu.');
        window.location.href = '/account?required=true';
      }
      return Promise.reject(error);
    }
    if (error.response?.status === 401) {
      const hadToken = !!localStorage.getItem('edupoint_auth_token');
      localStorage.removeItem('edupoint_auth_token');
      localStorage.removeItem('edupoint_current_user');
      if (hadToken && !window.location.pathname.includes('/login')) {
        console.warn('Phiên đăng nhập đã hết hạn. Chuyển hướng tới trang đăng nhập.');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// Helper trích xuất mảng an toàn từ response API
function extractArray<T>(data: any): T[] {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.items)) return data.items;
  throw new Error('API response không có danh sách dữ liệu hợp lệ.');
}

// API Client Wrapper - 100% Backend API Calls
export const apiClient = {
  // ==========================================
  // AUTH ENDPOINTS
  // ==========================================
  async getReviewQueuePage(params: any): Promise<{ items: Evidence[]; total: number; counts?: Record<string, number> }> {
    const response = await http.get('/reviews/queue', { params });
    const items = extractArray<Evidence>(response.data.data);
    return {
      items,
      total: Number(response.data.meta?.total ?? items.length),
      counts: response.data.meta?.counts ?? response.data.meta?.meta?.counts,
    };
  },
  async getEvaluationWorkflow(termId: string, params?: { classId?: string; facultyId?: string; q?: string; state?: string; page?: number; pageSize?: number }) {
    return (await http.get('/evaluation-workflow/' + termId, { params })).data.data;
  },
  async exportEvaluationWorkflow(termId: string, params?: Record<string, unknown>) {
    return (await http.get(`/evaluation-workflow/${termId}/export`, { params })).data.data;
  },
  async getPublicationConditions(termId: string) {
    return (await http.get(`/evaluation-workflow/${termId}/conditions`)).data.data;
  },
  async closeWorkflowTerm(termId: string) {
    return (await http.post(`/evaluation-workflow/${termId}/close`)).data.data;
  },
  async getResultReport(termId: string, params?: Record<string, unknown>) {
    return (await http.get('/reports/results', { params: { ...params, termId } })).data.data;
  },
  async exportResultReport(termId: string, params?: Record<string, unknown>) {
    return (await http.get('/reports/results/export', { params: { ...params, termId } })).data.data;
  },
  async getReportTrends(facultyId?: string) {
    return (await http.get('/reports/trends', { params: facultyId ? { facultyId } : undefined })).data.data;
  },
  async getMyScoreHistory() {
    return (await http.get('/scores/history')).data.data;
  },
  async getAllUsers(): Promise<User[]> {
    const users: User[] = [];
    for (let page = 1; ; page++) {
      const res = await http.get('/users', { params: { page, pageSize: 100 } });
      const items = extractArray<User>(res.data.data);
      users.push(...items);
      if (!items.length || users.length >= Number(res.data.meta?.total ?? users.length)) break;
    }
    return users;
  },
  async getAiJobs(params?: Record<string, unknown>) {
    return (await http.get('/ai-jobs', { params })).data;
  },
  async supplementEvidence(id: string, data: { explanation?: string; verificationUrl?: string; fileData?: string; fileName?: string; fileType?: string }) {
    return (await http.post(`/evidence/${id}/supplement`, data)).data.data;
  },
  async addVerificationSource(id: string, data: { sourceName: string; sourceUrl?: string; note: string; level: number; confirmedActivity: boolean; confirmedStudent: boolean }) {
    return (await http.post(`/evidence/${id}/verification-sources`, data)).data.data;
  },
  async retryAiJob(id: string) {
    return (await http.post(`/ai-jobs/${id}/retry`)).data.data;
  },
  async checkAbsences(termId: string, classId: string, studentIds: string[], reason?: string) {
    const action = reason === undefined ? 'preview' : 'batch';
    return (await http.post('/evaluation-workflow/' + termId + '/not-submitted/' + action,
      {classId,studentIds,reason})).data.data as {
        recorded: number;
        results: {studentId:string; deadline?: string; blocker: string | null; recorded: boolean}[];
      };
  },
  async sendFacultyResults(termId: string, studentIds: string[], replies: { studentId:string; revision:number; feedback?:string }[]) {
    return (await http.post('/evaluation-workflow/' + termId + '/send', { studentIds, replies })).data.data;
  },
  async returnFacultyResult(termId: string, studentId: string, reason: string, revision: number) {
    return (await http.post('/evaluation-workflow/' + termId + '/students/' + studentId + '/return', { reason, revision })).data.data;
  },
  async recordNonSubmission(termId: string, studentId: string, reason: string) {
    return (await http.post('/evaluation-workflow/' + termId + '/students/' + studentId + '/not-submitted', { reason })).data.data;
  },
  async requestPublicationCorrection(termId: string, studentId: string, reason: string) { return (await http.post(`/evaluation-workflow/${termId}/students/${studentId}/correction`, { reason })).data.data; },
  async excludeStudentFromTerm(termId: string, studentId: string, reason: string) { return (await http.post(`/evaluation-workflow/${termId}/students/${studentId}/exclude`, { reason })).data.data; },
  async restoreStudentToTerm(termId: string, studentId: string) { return (await http.post(`/evaluation-workflow/${termId}/students/${studentId}/restore`)).data.data; },
  async syncWorkflowRoster(termId: string): Promise<{ added: number }> {
    return (await http.post(`/evaluation-workflow/${termId}/sync-roster`)).data.data;
  },
  async publishResults(termId: string) {
    return (await http.post('/evaluation-workflow/' + termId + '/publish', {})).data.data;
  },
  async getAssessmentHistory(termId: string, studentId: string) {
    return (await http.get('/evaluation-workflow/' + termId + '/students/' + studentId + '/history')).data.data;
  },
  async login(email: string, password: string): Promise<{ accessToken: string; user: User }> {
    const response = await http.post('/auth/login', { email, password });
    const { accessToken, user } = response.data.data;
    localStorage.setItem('edupoint_auth_token', accessToken);
    localStorage.setItem('edupoint_current_user', JSON.stringify(user));
    return { accessToken, user };
  },

  async getCurrentUser(): Promise<User> {
    const response = await http.get('/auth/me');
    const user = response.data.data;
    localStorage.setItem('edupoint_current_user', JSON.stringify(user));
    return user;
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<{ message: string }> {
    const response = await http.post('/auth/change-password', { currentPassword, newPassword });
    return response.data.data;
  },

  async forgotPassword(email: string): Promise<{ message: string }> {
    const response = await http.post('/auth/forgot-password', { email });
    return response.data.data;
  },

  async resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
    const response = await http.post('/auth/reset-password', { token, newPassword });
    return response.data.data;
  },

  async resetUserPassword(id: string): Promise<{ user: Pick<User, 'id' | 'email' | 'fullName'>; temporaryPassword: string }> {
    return (await http.post(`/users/${id}/reset-password`)).data.data;
  },

  async createProfileDataIssue(data: { category: string; content: string }) {
    return (await http.post('/profile-data-issues', data)).data.data;
  },

  async getMyProfileDataIssues() {
    return extractArray<any>((await http.get('/profile-data-issues/mine')).data.data);
  },

  async getProfileDataIssues(params?: { status?: string; page?: number; pageSize?: number }): Promise<{ items: any[]; total: number; page: number; pageSize: number }> {
    const res = await http.get('/profile-data-issues', { params });
    const payload = res.data.data;
    const items = extractArray<any>(payload);
    return {
      items,
      total: Number(payload?.total ?? items.length),
      page: Number(payload?.page ?? params?.page ?? 1),
      pageSize: Number(payload?.pageSize ?? params?.pageSize ?? 25),
    };
  },

  async resolveProfileDataIssue(id: string, data: { status: 'RESOLVED' | 'REJECTED'; resolution: string }) {
    return (await http.patch(`/profile-data-issues/${id}/resolve`, data)).data.data;
  },

  async logout(): Promise<void> {
    try {
      await http.post('/auth/logout');
    } catch {
      // Bỏ qua lỗi mạng khi logout
    } finally {
      localStorage.removeItem('edupoint_auth_token');
      localStorage.removeItem('edupoint_current_user');
    }
  },

  // ==========================================
  // TERM ENDPOINTS
  // ==========================================
  async getTerms(): Promise<Term[]> {
    const res = await http.get('/terms');
    return extractArray<Term>(res.data.data);
  },

  async getActiveTerm(): Promise<Term> {
    const res = await http.get('/terms/active');
    return res.data.data;
  },

  async setActiveTerm(term: Term): Promise<Term> {
    localStorage.setItem('edupoint_active_term', JSON.stringify(term));
    return term;
  },

  async createTerm(data: any): Promise<Term> {
    const res = await http.post('/terms', data);
    return res.data.data;
  },

  async getRubricTemplates(): Promise<RubricTemplate[]> {
    const res = await http.get('/rubric-templates');
    return extractArray<RubricTemplate>(res.data.data);
  },

  async getRubricTemplateVersion(versionId: string): Promise<any> {
    const res = await http.get(`/rubric-templates/${versionId}`);
    return res.data.data;
  },

  async createRubricTemplateDraft(): Promise<RubricTemplateVersionSummary> {
    const res = await http.post('/rubric-templates/draft');
    return res.data.data;
  },

  async saveRubricTemplateDraft(versionId: string, definition: RubricDefinition, changeNote: string): Promise<RubricTemplateVersionSummary> {
    const res = await http.put(`/rubric-templates/${versionId}`, { definition, changeNote });
    return res.data.data;
  },

  async publishRubricTemplateDraft(versionId: string): Promise<RubricTemplateVersionSummary> {
    const res = await http.post(`/rubric-templates/${versionId}/publish`);
    return res.data.data;
  },

  async getTermRubric(termId: string): Promise<{ term: Term; rubricVersion: any; definition: RubricDefinition | null }> {
    const res = await http.get(`/terms/${termId}/rubric`);
    return res.data.data;
  },

  async saveTermRubricDraft(termId: string, definition: RubricDefinition, changeNote?: string): Promise<any> {
    const res = await http.put(`/terms/${termId}/rubric`, { definition, changeNote });
    return res.data.data;
  },

  async createTermRubricDraft(termId: string, data: { type: 'DEFAULT' | 'TERM'; sourceTermId?: string }): Promise<any> {
    const res = await http.post(`/terms/${termId}/rubric/draft`, data);
    return res.data.data;
  },

  async publishTermRubric(termId: string): Promise<any> {
    const res = await http.post(`/terms/${termId}/rubric/publish`);
    return res.data.data;
  },

  async updateTerm(id: string, data: any): Promise<Term> {
    const res = await http.patch(`/terms/${id}`, data);
    return res.data.data;
  },

  async closeTerm(id: string): Promise<Term> {
    const res = await http.post(`/terms/${id}/close`);
    return res.data.data;
  },

  async activateTerm(id: string, confirmPublishedRubricVersionId?: string): Promise<Term> {
    const res = await http.post(`/terms/${id}/activate`, confirmPublishedRubricVersionId ? { confirmPublishedRubricVersionId } : undefined);
    return res.data.data;
  },

  async reopenTerm(id: string, reason: string): Promise<Term> {
    const res = await http.post(`/terms/${id}/reopen`, { reason });
    return res.data.data;
  },

  // ==========================================
  // CRITERIA ENDPOINTS (CRI-01)
  // ==========================================
  async getCriteria(termId?: string): Promise<Criterion[]> {
    const res = await http.get('/criteria', { params: { termId } });
    if (termId) return Array.isArray(res.data.data?.criteria) ? res.data.data.criteria : [];
    return extractArray<Criterion>(res.data.data);
  },

  async getRubric(termId: string): Promise<RubricPayload> {
    const res = await http.get('/criteria', { params: { termId } });
    return res.data.data;
  },

  async getMyAssessments(termId: string): Promise<RubricPayload> {
    const res = await http.get('/assessments/me', { params: { termId } });
    return res.data.data;
  },

  async saveSelfAssessment(termId: string, criterionId: string, data: { score?: number | null; note?: string }): Promise<CriterionAssessment> {
    const res = await http.put(`/assessments/me/${criterionId}`, data, { params: { termId } });
    return res.data.data;
  },

  async saveSelfAssessments(termId: string, scores: Array<{ criterionId: string; score: number | null }>): Promise<RubricPayload> {
    const res = await http.post('/assessments/me/save', { scores }, { params: { termId } });
    return res.data.data;
  },

  async submitSelfAssessment(termId: string): Promise<{ submission: NonNullable<RubricPayload['submission']>; submittedEvidenceCount: number }> {
    const res = await http.post('/assessments/me/submit', {}, { params: { termId } });
    return res.data.data;
  },

  async returnSelfAssessment(studentId: string, termId: string, reason: string): Promise<NonNullable<RubricPayload['submission']>> {
    const res = await http.put(`/assessments/students/${studentId}/${termId}/return`, { reason });
    return res.data.data;
  },

  async getStudentAssessments(studentId: string, termId: string): Promise<RubricPayload> {
    const res = await http.get(`/assessments/students/${studentId}`, { params: { termId } });
    return res.data.data;
  },

  async reopenCriterion(studentId:string,termId:string,id:string,reason:string,updatedAt:string){
    return http.post('/assessments/students/'+studentId+'/'+termId+'/'+id+'/reopen',{reason,updatedAt})
  },
  async verifyCriterion(studentId: string, termId: string, criterionId: string, data: { data: Record<string, unknown>; note: string }): Promise<CriterionAssessment> {
    const res = await http.put(`/assessments/students/${studentId}/${termId}/${criterionId}/verification`, data);
    return res.data.data;
  },

  async finalizeCriterion(studentId: string, termId: string, criterionId: string, data: { score?: number; reason?: string }): Promise<CriterionAssessment> {
    const res = await http.put(`/assessments/students/${studentId}/${termId}/${criterionId}/final`, data);
    return res.data.data;
  },

  async createCriterion(data: any): Promise<Criterion> {
    const res = await http.post('/criteria', data);
    return res.data.data;
  },

  async updateCriterion(id: string, data: any): Promise<Criterion> {
    const res = await http.patch(`/criteria/${id}`, data);
    return res.data.data;
  },

  async deleteCriterion(id: string): Promise<any> {
    const res = await http.delete(`/criteria/${id}`);
    return res.data.data;
  },

  // ==========================================
  // ACTIVITIES & ATTENDANCE
  // ==========================================
  async getActivities(params?: { type?: string; search?: string; termId?: string }): Promise<Activity[]> {
    const res = await http.get('/activities', { params });
    return extractArray<Activity>(res.data.data);
  },

  async getActivityById(id: string): Promise<Activity> {
    const res = await http.get(`/activities/${id}`);
    return res.data.data;
  },

  async activityPage(params:Record<string,string|number>) {
    const {data,meta}=(await http.get('/activities',{params})).data; return {items:data,...meta} as {faculties:{id:string;name:string}[];items:(Activity & {counts:Record<string,number>})[];pageSize:number;total:number;totals:Record<string,number>};
  },
  async createActivity(data: any): Promise<Activity> {
    const res = await http.post('/activities', data);
    return res.data.data;
  },

  async previewParticipants(
    id: string,
    termId: string,
    rows: { studentCode: string; role: string; fullName?: string; className?: string }[],
    source: string,
    f15: boolean,
  ) {
    const res = f15
      ? await http.post('/grounding-import/preview', { termId, type: 'ACTIVITY', activityId: id, rows, source })
      : await http.post('/activities/' + id + '/attendance/preview', {
          termId,
          participants: rows.map((r) => ({
            studentCode: r.studentCode,
            formRole: r.role,
            ...(r.fullName ? { fullName: r.fullName } : {}),
            ...(r.className ? { className: r.className } : {}),
          })),
        });
    return res.data.data as {
      previewKey: string;
      validCount: number;
      previewItems: {
        studentCode: string;
        role: string;
        fullName?: string;
        className?: string;
        classCode?: string;
        warning?: string;
        rowIndex: number;
        status: string;
        reason: string;
      }[];
    };
  },
  async saveParticipants(id:string,termId:string,rows:{studentCode:string;role:string}[],source:string,f15:boolean,previewKey:string,idempotencyKey:string) {
    return f15?http.post('/grounding-import/confirm',{termId,previewTermId:termId,type:'ACTIVITY',activityId:id,rows,source,previewKey,idempotencyKey}):
    http.post('/activities/'+id+'/attendance/batch',{termId,participants:rows.map(r=>({studentCode:r.studentCode,formRole:r.role})),source,previewKey})
  },
  async addActivityAttendance(activityId: string, data: { studentCode: string; role?: string }): Promise<any> {
    const res = await http.post(`/activities/${activityId}/attendance`, {
      studentCode: data.studentCode,
      formRole: data.role,
    });
    return res.data.data;
  },

  async batchAddActivityParticipants(activityId: string, data: { studentCodes: string[]; formRole?: string }): Promise<any> {
    const res = await http.post(`/activities/${activityId}/attendance/batch`, data);
    return res.data.data;
  },

  async deleteActivityParticipant(activityId: string, participantId: string): Promise<any> {
    const res = await http.delete(`/activities/${activityId}/attendance/${participantId}`);
    return res.data.data;
  },

  async getActivityParticipants(activityId: string): Promise<any[]> {
    const res = await http.get(`/activities/${activityId}/attendance`);
    return extractArray<any>(res.data.data);
  },

  async activityHistory(id:string) {
    return (await http.get('/activities/'+id+'/history')).data.data as {
      events:{id:string;actor:string;createdAt:string;action:string;count?:number;reason?:string;role?:string}[];
      batches:{id:string;source:string;status:string;validRows:number;importedAt:string;revokeReason?:string}[]
    };
  },
  async attendancePage(id:string,params:{page:number;status:string;search:string}){
    const {data,meta}=(await http.get('/activities/'+id+'/attendance',{params})).data
    return {items:data,...meta} as {items:AttendanceRow[];drafts:DraftRef[];total:number;pageSize:number}
  },
  async changeRole(id:string,row:DraftRef,formRole:string){
    return http.patch('/activities/'+id+'/attendance/'+row.id,{formRole,revision:row.revision})
  },
  async confirmActivityParticipants(id:string,rows:DraftRef[]){
    return (await http.post('/activities/'+id+'/attendance/confirm',{participantIds:rows.map(r=>r.id),revisions:rows.map(r=>r.revision)})).data.data as {confirmedCount:number;failures:{id:string;reason:string}[]}
  },

  async revokeActivityParticipant(activityId: string, participantId: string, reason: string): Promise<any> {
    const res = await http.post(`/activities/${activityId}/attendance/${participantId}/revoke`, { reason });
    return res.data.data;
  },

  async updateActivity(id: string, data: any): Promise<Activity> {
    const res = await http.patch(`/activities/${id}`, data);
    return res.data.data;
  },

  async deleteActivity(id: string): Promise<any> {
    const res = await http.delete(`/activities/${id}`);
    return res.data.data;
  },

  // ==========================================
  // EVIDENCES (EVD-05, EVD-06, EVD-01, EVD-09)
  // ==========================================
  async getEvidences(params?: {
    studentId?: string;
    status?: string;
    termId?: string;
    classId?: string;
    search?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  }): Promise<Evidence[]> {
    const res = await http.get('/evidence', { params });
    return extractArray<Evidence>(res.data.data);
  },

  async getEvidencesPage(params?: {
    studentId?: string;
    status?: string;
    statusGroup?: string;
    termId?: string;
    classId?: string;
    search?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: Evidence[];
    total: number;
    page: number;
    pageSize: number;
    counts: { all: number; approved: number; supplement: number; reviewing: number };
  }> {
    const res = await http.get('/evidence', { params });
    const payload = res.data.data;
    const meta = res.data.meta;
    const items = extractArray<Evidence>(payload);
    const counts = meta?.counts ?? payload?.counts;
    if (!counts) throw new Error('API minh chứng thiếu thống kê theo kỳ.');
    return {
      items,
      total: Number(meta?.total ?? payload?.total ?? items.length),
      page: Number(meta?.page ?? payload?.page ?? params?.page ?? 1),
      pageSize: Number(meta?.pageSize ?? payload?.pageSize ?? params?.pageSize ?? 20),
      counts,
    };
  },

  async getEvidenceById(id: string): Promise<Evidence | null> {
    const res = await http.get(`/evidence/${id}`);
    return res.data.data;
  },

  async createEvidence(data: any): Promise<Evidence> {
    const res = await http.post('/evidence', data);
    return res.data.data;
  },

  async uploadEvidenceDraftFile(evidenceId: string, fileData: string, fileName: string, fileType: string, initialInspection?: any): Promise<EvidenceFile> {
    const res = await http.post(`/evidence/${evidenceId}/files/upload`, { fileData, fileName, fileType, ...(initialInspection ? { initialInspection } : {}) }, { timeout: 60_000 });
    return res.data.data;
  },

  async testEvidenceAi(evidenceId: string): Promise<EvidenceAiTestResult> {
    const res = await http.post(`/evidence/${evidenceId}/test-ai`, undefined, { timeout: 90_000 });
    return res.data.data;
  },

  // Chạy AI trên một tệp minh chứng bất kỳ (không cần tạo hồ sơ). Backend proxy sang AI Service.
  async getAiServiceHealth(): Promise<any> {
    const res = await http.get('/evidence/ai/health', { timeout: 15_000 });
    return res.data.data;
  },

  async inspectEvidenceAi(payload: EvidenceInspectRequest): Promise<EvidenceInspectionResult> {
    const res = await http.post('/evidence/ai/inspect', payload, { timeout: 120_000 });
    return res.data.data;
  },

  async compareOcrAi(payload: {
    fileData: string;
    evidenceType: string;
    activityName?: string;
    declaredStudent: { fullName: string; studentCode?: string; citizenId?: string };
    engines?: string[];
  }): Promise<any> {
    const res = await http.post('/evidence/ai/compare-ocr', payload, { timeout: 120_000 });
    return res.data.data;
  },

  async inspectUploadedEvidence(payload: Omit<EvidenceInspectRequest, 'fileUrl'>): Promise<EvidenceInspectionResult> {
    const res = await http.post('/evidence/ai/inspect-upload', payload, { timeout: 120_000 });
    return res.data.data;
  },

  async deleteEvidenceDraftFile(evidenceId: string, fileId: string): Promise<void> {
    await http.delete(`/evidence/${evidenceId}/files/${fileId}`);
  },

  async submitEvidence(id: string): Promise<Evidence> {
    const res = await http.post(`/evidence/${id}/submit`);
    return res.data.data;
  },

  async withdrawEvidence(id: string): Promise<Evidence> {
    const res = await http.post(`/evidence/${id}/withdraw`);
    return res.data.data;
  },

  async deleteEvidenceDraft(id: string): Promise<void> {
    await http.delete(`/evidence/${id}`);
  },

  async updateEvidence(id: string, data: any): Promise<Evidence> {
    const res = await http.patch(`/evidence/${id}`, data);
    return res.data.data;
  },

  async deleteEvidence(id: string): Promise<any> {
    const res = await http.delete(`/evidence/${id}`);
    return res.data.data;
  },

  // ==========================================
  // REVIEW & QUEUE (REV-01, REV-03, REV-04)
  // ==========================================
  async getReviewQueue(params?: {
    status?: string;
    termId?: string;
    classId?: string;
    search?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  }): Promise<Evidence[]> {
    const res = await http.get('/reviews/queue', { params });
    return extractArray<Evidence>(res.data.data);
  },

  async claimEvidence(id: string): Promise<Evidence> {
    const res = await http.post(`/evidence/${id}/claim`);
    return res.data.data;
  },

  async releaseEvidence(id: string): Promise<Evidence> {
    const res = await http.post(`/evidence/${id}/release`);
    return res.data.data;
  },

  async reviewEvidence(evidenceId: string, payload: any): Promise<Evidence> {
    const res = await http.post(`/evidence/${evidenceId}/review`, {
      action: payload.decision || payload.action,
      comment: payload.reason || payload.comment,
      approvedPoints: payload.finalScore ?? payload.approvedPoints,
      criterionId: payload.criterionId,
      rejectBasis: payload.rejectBasis,
      missingItem: payload.missingItem,
      supplementDeadline: payload.supplementDeadline || undefined,
      expectedVersion: payload.expectedVersion,
    });
    return res.data.data;
  },

  async submitReviewDecision(
    evidenceId: string, 
    decision: ReviewDecision, 
    reason: string, 
    finalScore?: number,
    criterionId?: string
  ): Promise<Evidence> {
    const res = await http.post(`/evidence/${evidenceId}/review`, {
      action: decision,
      comment: reason,
      approvedPoints: finalScore,
      criterionId,
    });
    return res.data.data;
  },

  // ==========================================
  // APPEALS (APL-01, APL-04)
  // ==========================================
  async getAppeals(params?: { termId?: string; classId?: string; status?: string; page?: number; pageSize?: number }): Promise<Appeal[]> {
    const res = await http.get('/appeals', { params });
    return extractArray<Appeal>(res.data.data);
  },

  async getAppealsPage(params?: { appealId?:string; q?:string; classCode?:string; termId?: string; classId?: string; status?: string; page?: number; pageSize?: number }): Promise<{ items: Appeal[]; total: number }> {
    const res = await http.get('/appeals', { params });
    const items = extractArray<Appeal>(res.data.data);
    return {
      items,
      total: Number(res.data.meta?.total ?? items.length),
    };
  },

  async appealHistory(termId:string):Promise<Appeal[]> {
    const all=new Map<string,Appeal>();
    for(let page=1;;page++){
      const result=await apiClient.getAppealsPage({termId,page,pageSize:100});
      for(const item of result.items) all.set(item.id,item);
      if(page*100>=result.total || !result.items.length) return [...all.values()];
    }
  },

  async remindAppeal(id:string):Promise<{count:number}> {
    return (await http.post('/appeals/'+id+'/remind')).data.data;
  },

  async fetchAppealFileUrl(id: string, fileId: string): Promise<{ url: string; mime: string }> {
    const response = await http.get('/appeals/' + id + '/attachments/' + fileId, { responseType: 'blob' });
    const mime = String(response.headers?.['content-type'] || response.data?.type || '');
    const url = URL.createObjectURL(response.data);
    return { url, mime };
  },

  async downloadAppealFile(id:string, file:{id:string; name:string}) {
    const response = await http.get('/appeals/'+id+'/attachments/'+file.id, {responseType:'blob'});
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  },

  async createAppeal(data: any): Promise<Appeal> {
    const res = await http.post('/appeals', data);
    return res.data.data;
  },

  async resolveAppeal(id: string, data: any): Promise<Appeal> {
    const res = await http.post(`/appeals/${id}/resolve`, data);
    return res.data.data;
  },

  // ==========================================
  // NOTIFICATIONS (NOTI-01, NOTI-02)
  // ==========================================
  async getNotifications(): Promise<{ items: Notification[]; unreadCount: number }> {
    const res = await http.get('/notifications');
    const payload = res.data.data;
    return { items: extractArray<Notification>(payload), unreadCount: payload.unreadCount };
  },

  async markNotificationAsRead(id: string): Promise<void> {
    await http.patch(`/notifications/${id}/read`);
  },

  async markAllNotificationsAsRead(): Promise<void> {
    await http.patch('/notifications/read-all');
  },

  async getAssessmentPreflight(termId: string): Promise<{ canSubmit: boolean; blockers: string[]; warnings: string[]; completedCriteria: number; totalCriteria: number; effectiveDeadline?: string; deadlineSource?: string }> {
    return (await http.get('/assessments/me/preflight', { params: { termId } })).data.data;
  },

  async getDeadlineExtensions(termId: string): Promise<DeadlineExtensionRow[]> {
    return extractArray<DeadlineExtensionRow>((await http.get('/deadline-extensions', { params: { termId } })).data.data);
  },
  async getDeadlineExtensionTargets(params: {
    termId: string;
    targetType: 'STUDENT' | 'CLASS';
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{ items: DeadlineExtensionTargetItem[]; total: number; page: number; pageSize: number }> {
    const res = (await http.get('/deadline-extensions/targets', { params })).data;
    const body = res.data ?? res;
    return {
      items: Array.isArray(body?.items) ? body.items : (Array.isArray(body) ? body : []),
      total: Number(body?.total ?? res?.meta?.total ?? 0),
      page: Number(body?.page ?? res?.meta?.page ?? 1),
      pageSize: Number(body?.pageSize ?? res?.meta?.pageSize ?? 25),
    };
  },
  async createDeadlineExtension(data: { termId: string; targetType: 'STUDENT' | 'CLASS'; targetId: string; type: 'SUBMISSION' | 'REVIEW' | 'APPEAL'; deadline: string; reason: string }) { return (await http.post('/deadline-extensions', data)).data.data; },
  async revokeDeadlineExtension(id: string) { return (await http.delete(`/deadline-extensions/${id}`)).data.data; },

  // ==========================================
  // USER MANAGEMENT (A02)
  // ==========================================
  async getUsers(params?: { role?: string; facultyId?: string; classId?: string; search?: string; page?: number; pageSize?: number }): Promise<User[]> {
    const res = await http.get('/users', { params });
    return extractArray<User>(res.data.data);
  },

  async getUsersPage(params?: { role?: string; facultyId?: string; classId?: string; termId?: string; search?: string; page?: number; pageSize?: number }): Promise<{ items: User[]; total: number; page: number; pageSize: number }> {
    const res = await http.get('/users', { params });
    const items = extractArray<User>(res.data.data);
    return { items, total: Number(res.data.meta?.total ?? items.length), page: Number(res.data.meta?.page ?? params?.page ?? 1), pageSize: Number(res.data.meta?.pageSize ?? params?.pageSize ?? 25) };
  },

  async getUserById(id: string, termId?: string): Promise<User> {
    const res = await http.get(`/users/${id}`, { params: { termId } });
    return res.data.data;
  },

  async createUser(data: any): Promise<{ user: User; temporaryPassword: string | null }> {
    const res = await http.post('/users', data);
    return res.data.data;
  },

  async updateUser(id: string, data: any): Promise<User> {
    const res = await http.patch(`/users/${id}`, data);
    return res.data.data;
  },

  async bulkImportUsers(users: any[]): Promise<{ total: number; importedCount: number; updatedCount: number; errorCount: number; errors: string[]; temporaryCredentials?: Array<{ email: string; temporaryPassword: string }> }> {
    const res = await http.post('/users/import', { users });
    return res.data.data;
  },

  async deleteUser(id: string): Promise<any> {
    const res = await http.delete(`/users/${id}`);
    return res.data.data;
  },

  // ==========================================
  // FACULTIES & CLASSES MASTER DATA
  // ==========================================
  async getFaculties(): Promise<Faculty[]> {
    const res = await http.get('/faculties');
    return extractArray<Faculty>(res.data.data);
  },

  async createFaculty(data: { code: string; name: string }): Promise<Faculty> {
    const res = await http.post('/faculties', data);
    return res.data.data;
  },

  async updateFaculty(id: string, data: { code?: string; name?: string }): Promise<Faculty> {
    const res = await http.patch(`/faculties/${id}`, data);
    return res.data.data;
  },

  async deleteFaculty(id: string): Promise<any> {
    const res = await http.delete(`/faculties/${id}`);
    return res.data.data;
  },

  async getClasses(facultyId?: string): Promise<Class[]> {
    const res = await http.get('/classes', { params: { facultyId } });
    return extractArray<Class>(res.data.data);
  },

  async createClass(data: { code: string; name?: string; cohort: string; facultyId: string }): Promise<Class> {
    const res = await http.post('/classes', data);
    return res.data.data;
  },

  async updateClass(id: string, data: { code?: string; name?: string; cohort?: string; facultyId?: string }): Promise<Class> {
    const res = await http.patch(`/classes/${id}`, data);
    return res.data.data;
  },

  async deleteClass(id: string): Promise<any> {
    const res = await http.delete(`/classes/${id}`);
    return res.data.data;
  },

  // ==========================================
  // CONDUCT SCORES & DASHBOARD
  // ==========================================
  async getConductDashboard(termId?: string): Promise<any> {
    const res = await http.get('/scores/dashboard', { params: { termId } });
    return res.data.data;
  },

  async getStudentScore(studentId: string, termId?: string): Promise<any> {
    const res = await http.get(`/scores/${studentId}`, { params: { termId } });
    return res.data.data;
  },

  async traceEvidenceScore(evidenceId: string): Promise<any> {
    const res = await http.get(`/scores/trace/${evidenceId}`);
    return res.data.data;
  },

  async getClassScores(classId: string, termId?: string): Promise<any> {
    const res = await http.get(`/scores/class/${classId}`, { params: { termId } });
    return res.data.data;
  },

  // ==========================================
  // REPORTS & ADMIN ANALYTICS
  // ==========================================
  async getKpiSummary(termId?: string): Promise<any> {
    const res = await http.get('/reports/summary', { params: { termId } });
    return res.data.data;
  },

  async getFacultyReports(termId?: string): Promise<any[]> {
    const res = await http.get('/reports/faculties', { params: { termId } });
    return extractArray<any>(res.data.data);
  },

  // ==========================================
  // AUDIT LOGS & HEALTH CHECK
  // ==========================================
  async getAuditLogs(params?: { userId?: string; action?: string; entityType?: string; search?: string; page?: number; pageSize?: number }): Promise<{ items: any[]; total: number }> {
    const res = await http.get('/audit-logs', { params });
    const raw = res.data.data;
    const data = Array.isArray(raw) ? { items: raw, total: Number(res.data.meta?.total ?? raw.length) } : raw;
    if (!data || !Array.isArray(data.items) || typeof data.total !== 'number') {
      throw new Error('API nhật ký trả về dữ liệu không đúng định dạng.');
    }
    return data;
  },

  async getSystemHealth(): Promise<any> {
    const res = await http.get('/health');
    return res.data.data;
  },

  // ==========================================
  // GROUNDING DATA IMPORT & BATCHES
  // ==========================================
  async previewGroundingImport(data: { termId: string; type: ImportBatchType; rows: any[]; source?: string; activityId?: string }): Promise<PreviewImportResult> {
    const res = await http.post('/grounding-import/preview', data);
    return res.data.data;
  },

  async confirmGroundingImport(data: { termId: string; previewTermId: string; type: ImportBatchType; rows?: any[]; validRows?: any[]; source?: string; idempotencyKey?: string; activityId?: string }): Promise<ConfirmImportResult> {
    const res = await http.post('/grounding-import/confirm', data);
    return res.data.data;
  },

  async listClubMembers(
    termId: string,
    params?: { search?: string; organizationName?: string },
  ): Promise<import('../types').ClubDirectoryResponse> {
    const res = await http.get('/grounding-import/clubs', { params: { termId, ...params } });
    const rawData = res.data?.data;
    const meta = res.data?.meta || {};
    if (Array.isArray(rawData)) {
      const organizations = Array.isArray(meta.organizations) ? meta.organizations : [];
      return {
        total: Number(meta.total ?? rawData.length),
        totalAll: Number(meta.totalAll ?? meta.total ?? rawData.length),
        totalClubs: Number(meta.totalClubs ?? organizations.length),
        tc4Count: Number(meta.tc4Count ?? 0),
        tc13Count: Number(meta.tc13Count ?? 0),
        organizations,
        items: rawData,
      };
    }
    const obj = rawData && typeof rawData === 'object' ? rawData : {};
    const items = Array.isArray((obj as any).items) ? (obj as any).items : [];
    const organizations = Array.isArray((obj as any).organizations) ? (obj as any).organizations : [];
    return {
      total: Number((obj as any).total ?? items.length),
      totalAll: Number((obj as any).totalAll ?? items.length),
      totalClubs: Number((obj as any).totalClubs ?? organizations.length),
      tc4Count: Number((obj as any).tc4Count ?? 0),
      tc13Count: Number((obj as any).tc13Count ?? 0),
      organizations,
      items,
    };
  },

  async createClubMember(data: {
    termId: string;
    studentCode: string;
    organizationName: string;
    roleTitle: string;
    note?: string;
  }): Promise<import('../types').ClubMemberRecord> {
    const res = await http.post('/grounding-import/clubs', data);
    return res.data.data;
  },

  async updateClubMember(
    id: string,
    data: { organizationName?: string; roleTitle?: string; note?: string },
  ): Promise<import('../types').ClubMemberRecord> {
    const res = await http.patch(`/grounding-import/clubs/${id}`, data);
    return res.data.data;
  },

  async deleteClubMember(id: string): Promise<{ success: boolean; id: string }> {
    const res = await http.delete(`/grounding-import/clubs/${id}`);
    return res.data.data;
  },

  async listGroundingBatches(termId: string): Promise<GroundingImportBatch[]> {
    const res = await http.get('/grounding-import/batches', { params: { termId } });
    return extractArray<GroundingImportBatch>(res.data.data);
  },

  async getGroundingBatch(id: string): Promise<GroundingImportBatch> {
    const res = await http.get(`/grounding-import/batches/${id}`);
    return res.data.data;
  },

  async revokeGroundingBatch(id: string, data: { reason: string }): Promise<{ batchId: string; status: string; revokedCount: number }> {
    const res = await http.post(`/grounding-import/batches/${id}/revoke`, data);
    return res.data.data;
  },

  // ==========================================
  // ASSESSMENT FINALIZATION & BATCH FINALIZATION
  // ==========================================
  async previewFinalizeStudent(studentId: string, termId: string): Promise<PreviewFinalizeResult> {
    const res = await http.get(`/assessments/students/${studentId}/${termId}/preview-finalize`);
    return res.data.data;
  },

  async finalizeStudent(studentId: string, data: { termId: string }): Promise<FinalizeStudentResult> {
    const res = await http.post(`/assessments/students/${studentId}/${data.termId}/finalize`, data);
    return res.data.data;
  },

  async batchFinalizeAssessments(data: { termId: string; studentIds: string[] }): Promise<BatchFinalizeResult> {
    const res = await http.post('/assessments/batch-finalize', data, { params: { termId: data.termId } });
    return res.data.data;
  },

  async previewQuickApproveStudent(studentId: string, termId: string, includeMissingEvidenceZero = true): Promise<any> {
    const res = await http.get(`/assessments/students/${studentId}/${termId}/quick-approve/preview`, {
      params: { includeMissingEvidenceZero: includeMissingEvidenceZero ? 'true' : 'false' },
    });
    return res.data.data;
  },

  async executeQuickApproveStudent(studentId: string, termId: string, includeMissingEvidenceZero = true): Promise<any> {
    const res = await http.post(`/assessments/students/${studentId}/${termId}/quick-approve`, {
      includeMissingEvidenceZero,
    });
    return res.data.data;
  },

  async previewBatchQuickApprove(termId: string, studentIds: string[], includeMissingEvidenceZero = true): Promise<any> {
    const res = await http.post('/assessments/students/quick-approve/preview', {
      termId,
      studentIds,
      includeMissingEvidenceZero,
    });
    return res.data.data;
  },

  async executeBatchQuickApprove(termId: string, studentIds: string[], includeMissingEvidenceZero = true): Promise<any> {
    const res = await http.post('/assessments/students/quick-approve', {
      termId,
      studentIds,
      includeMissingEvidenceZero,
    });
    return res.data.data;
  },

  async previewQuickApproveQueue(params: { termId?: string; classId?: string; limit?: number }): Promise<any> {
    const res = await http.get('/reviews/quick-approve/preview', { params });
    return res.data.data;
  },

  async executeQuickApproveQueue(data: { termId?: string; classId?: string; evidenceIds?: string[] }): Promise<any> {
    const res = await http.post('/reviews/quick-approve', data);
    return res.data.data;
  },
};

export type DraftRef={id:string;revision:number;studentCode?:string;blocker?:string}
export type AttendanceRow = DraftRef & {
  student: {
    studentCode: string;
    fullName: string;
    class?: { id?: string; code?: string; name?: string | null } | null;
  };
  status: string;
  formRole: string;
  revokeReason?: string;
  batchId?: string;
};
