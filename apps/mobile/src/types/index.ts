export type UserRole = 'STUDENT' | 'STAFF' | 'ADMIN';

export interface MobileUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  studentCode?: string | null;
  isFirstLogin?: boolean;
  isActive?: boolean;
  facultyId?: string | null;
  classId?: string | null;
  faculty?: {
    id: string;
    code: string;
    name: string;
  } | null;
  class?: {
    id: string;
    code: string;
    name: string;
  } | null;
}

export interface Term {
  id: string;
  code: string;
  name: string;
  status: 'UPCOMING' | 'ACTIVE' | 'REVIEWING' | 'CLOSED';
  startDate?: string;
  endDate?: string;
  submissionDeadline?: string | null;
  reviewDeadline?: string | null;
  appealDeadline?: string | null;
  workflowEnabled?: boolean;
  evidenceBasisWorkflowEnabled?: boolean;
}

export interface ApiErrorShape {
  message: string;
  code?: string;
  status?: number;
}

export interface ConfirmedActivityItem {
  id: string;
  name: string;
  organizer: string;
  startDate?: string;
  formRole: string | null;
  facultyId: string | null;
}

export interface AcademicGroundingItem {
  criterionCode: string;
  source: string | null;
  data: Record<string, any>;
  summaryItems: string[];
}

export interface ClubGroundingItem {
  id: string;
  batchId?: string;
  criterionCode?: string;
  organizationName: string;
  roleTitle: string;
  source: string | null;
  note?: string | null;
}

export interface CriterionAssessmentItem {
  id: string;
  studentId: string;
  termId: string;
  criterionId: string;
  selfScore?: number | null;
  selfNote?: string | null;
  suggestedScore?: number | null;
  suggestionReason?: string | null;
  officialScore?: number | null;
  officialReason?: string | null;
  appealFiled?: boolean;
  status: 'NEEDS_VERIFICATION' | 'READY_FOR_REVIEW' | 'FINALIZED';
  finalizedAt?: string | null;
  evidences?: Array<{
    id: string;
    activityId?: string | null;
    declaredActivityName?: string | null;
    status: string;
  }>;
}

export interface Criterion {
  id: string;
  code: string;
  name: string;
  description: string;
  minScore: number;
  maxScore: number;
  subRules?: string[];
  selfScore?: number;
  rubricVersionId?: string | null;
  scoringConfig?: Record<string, any> | null;
  confirmedActivities?: ConfirmedActivityItem[];
  assessment?: CriterionAssessmentItem | null;
  academicGroundings?: AcademicGroundingItem[];
  clubGroundings?: ClubGroundingItem[];
}

export interface RubricCategory {
  id?: string;
  key: string;
  name: string;
  maxScore: number;
  position?: number;
  criteria: Criterion[];
}

export interface EffectiveDeadlineEntry {
  deadline: string;
  source: 'STUDENT' | 'CLASS' | 'TERM';
  extensionId: string | null;
}

export interface RubricPayload {
  rubricVersion: { id: string; version: number; status: string } | null;
  term?: Term;
  handoff?: {
    status: string;
    recordedAbsent?: boolean;
    returnReason?: string | null;
    revision: number;
  } | null;
  publication?: { revision: number; publishedAt: string } | null;
  permissions?: {
    canEdit?: boolean;
    canAppeal?: boolean;
    reviewWindow?: {
      submissionDeadline: string;
      finalizeReason: string | null;
      deadline: string;
      reason: string | null;
      reopened: string | null;
    };
    effectiveDeadlines?: {
      submission?: EffectiveDeadlineEntry;
      review?: EffectiveDeadlineEntry;
      appeal?: EffectiveDeadlineEntry;
    };
  };
  submission?: {
    id: string;
    status: 'DRAFT' | 'SUBMITTED' | 'RETURNED';
    submittedAt?: string | null;
    returnedAt?: string | null;
    returnReason?: string | null;
  } | null;
  termId: string;
  categories: RubricCategory[];
  criteria: Criterion[];
}

export interface AssessmentPreflight {
  canSubmit: boolean;
  completedCriteria: number;
  totalCriteria: number;
  blockers: string[];
  warnings: string[];
  effectiveDeadline?: string | null;
}

export interface ConductDashboardSummary {
  officialScore?: number | null;
  scoreInProgress?: number | null;
  classification?: string | null;
  status?: string | null;
  pendingCriteriaCount?: number;
  exclusionReason?: string | null;
  notSubmittedReason?: string | null;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  type?: string;
  isRead: boolean;
  createdAt: string;
  link?: string | null;
  targetPath?: string | null;
}

export type EvidenceStatus =
  | 'DRAFT'
  | 'PROCESSING'
  | 'VERIFIED'
  | 'PLAUSIBLE'
  | 'NEEDS_SUPPLEMENT'
  | 'NEEDS_HUMAN_REVIEW'
  | 'INVALID'
  | 'APPROVED'
  | 'REJECTED'
  | 'APPEALING'
  | 'WITHDRAWN';

export interface EvidenceFileItem {
  id: string;
  fileUrl: string;
  fileType: string;
  fileName?: string | null;
  uploadedAt?: string;
}

export interface EvidenceItem {
  id: string;
  termId?: string;
  criterionId?: string | null;
  criterionAssessmentId?: string | null;
  activityId?: string | null;
  declaredActivityName?: string | null;
  description?: string | null;
  declaredRole?: string | null;
  evidenceType: string;
  participationDate?: string | null;
  status: EvidenceStatus;
  createdAt: string;
  updatedAt?: string;
  supplementDeadline?: string | null;
  aiAnalysisStatus?: string;
  files?: EvidenceFileItem[];
  criterion?: {
    id: string;
    code: string;
    name: string;
  } | null;
  criterionAssessment?: {
    id: string;
    criterionId: string;
    criterion?: {
      id: string;
      code: string;
      name: string;
    } | null;
  } | null;
  reviews?: Array<{
    id?: string;
    decision?: string;
    reason?: string | null;
    finalScore?: number | null;
    createdAt?: string;
  }>;
  supplementRequests?: Array<{
    id: string;
    missingItem: string;
    resolvedAt?: string | null;
    createdAt?: string;
  }>;
  permissions?: {
    canSupplement?: boolean;
    canAppeal?: boolean;
    appealReason?: string | null;
  };
  ocrResults?: Array<{
    studentNameExtracted?: string | null;
    studentCodeExtracted?: string | null;
    activityNameExtracted?: string | null;
    organizerExtracted?: string | null;
    dateExtracted?: string | null;
    confidenceScore?: number | null;
    extractedFieldsJson?: {
      documentMarks?: {
        sealStatus?: string;
        signatureStatus?: string;
      };
    } | null;
  }>;
  verificationResults?: Array<{
    activityExistsVerified?: boolean | null;
    studentParticipationVerified?: boolean | null;
    sourceDescription?: string | null;
    evidenceGap?: string | null;
  }>;
}

export interface EvidenceListResponse {
  items: EvidenceItem[];
  total: number;
  page: number;
  pageSize: number;
  counts?: {
    all: number;
    approved: number;
    supplement: number;
    reviewing: number;
  };
}

export interface EvidenceAiInspectResult {
  tier?: string;
  confidence?: number;
  summary?: string;
  warnings?: string[];
  criterionSuggestion?: {
    criterionCode?: string;
    criterionName?: string;
    reason?: string;
  } | null;
  documentChecks?: Array<{
    key: string;
    label: string;
    status: 'PASS' | 'REVIEW' | 'FAIL' | 'NOT_CHECKED';
    detail?: string;
  }>;
}

export interface AppealAttachmentItem {
  id: string;
  name: string;
  mime: string;
}

export interface AppealComparison {
  revision: number;
  score: number | null;
  beforeTotal: number | null;
  total: number | null;
  beforeClassification: string | null;
  classification: string | null;
  publishedAt: string;
}

export interface AppealItem {
  id: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  stage?: string | null;
  content: string;
  reviewNote?: string | null;
  resolutionNote?: string | null;
  publishedScore?: number | null;
  publicationRevision?: number | null;
  createdAt: string;
  resolvedAt?: string | null;
  criterion?: { id: string; code: string; name: string } | null;
  comparison?: AppealComparison | null;
  attachments?: AppealAttachmentItem[];
}

export interface ScoreHistoryItem {
  termId: string;
  termName: string;
  termCode?: string;
  officialScore?: number | null;
  classification?: string | null;
  publishedAt?: string | null;
  notSubmittedReason?: string | null;
  exclusionReason?: string | null;
}

export interface ScoreHistoryResponse {
  items: ScoreHistoryItem[];
  cumulativeAvgScore: number | null;
}

export interface ProfileDataIssueItem {
  id: string;
  category: string;
  content: string;
  status: 'PENDING' | 'RESOLVED' | 'REJECTED';
  resolution?: string | null;
  createdAt: string;
}


