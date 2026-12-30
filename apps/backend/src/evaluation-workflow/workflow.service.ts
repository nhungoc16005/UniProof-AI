import { criterionReady, criterionComplete } from './evaluation-policy';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { RealtimeService } from '../realtime/realtime.service';
import { DeadlineExtensionType, Prisma, Role } from '@prisma/client';
import { randomUUID } from 'crypto';
import { WorkflowQueryDto } from './dto/workflow-query.dto';
import { studentWindowOpen, classification, sendBlockers, sumCategory, roundScore, unresolvedEvidenceStatuses } from './evaluation-policy';
export { classification } from './evaluation-policy';
import { PrismaService } from '../common/prisma/prisma.service';
import { DeadlineExtensionsService } from '../deadline-extensions/deadline-extensions.service';
import { lockTerm, isCorrectionOnly } from './workflow-lock.helper';
import { getAiMode, isAiAssistActive } from '../evidence/ai-mode';

export type WorkflowActor = { id: string; role: Role; facultyId?: string | null };
const unresolved = [...unresolvedEvidenceStatuses];

export function resolveReopenedReviewScope(input: {
  isReturned: boolean;
  appealCriterionIds?: string[];
  hasOpenCorrection: boolean;
}): { label: string | null; appealCriteria: string[] | undefined } {
  if (!input.isReturned) return { label: null, appealCriteria: undefined };
  const hasAppeal = input.appealCriterionIds !== undefined;
  if (input.hasOpenCorrection) {
    return {
      label: hasAppeal ? 'Đang xử lý phúc khảo & hiệu chỉnh sau công bố' : 'Đang hiệu chỉnh sau công bố',
      appealCriteria: undefined,
    };
  }
  if (hasAppeal) {
    return {
      label: 'Đang xử lý phúc khảo',
      appealCriteria: input.appealCriterionIds,
    };
  }
  return { label: null, appealCriteria: undefined };
}

@Injectable()
export class WorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly deadlines: DeadlineExtensionsService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  effectiveReviewOrAppeal(studentId: string, termId: string, type: 'REVIEW' | 'APPEAL', db: Prisma.TransactionClient = this.prisma) {
    return this.deadlines.resolve(termId, studentId, type, db);
  }

  async lock(tx: Prisma.TransactionClient, termId: string) {
    return lockTerm(tx, termId);
  }

  async scope(actor: WorkflowActor, studentId: string, termId?: string, db: Prisma.TransactionClient = this.prisma) {
    if (actor.role === Role.STUDENT) {
      if (actor.id !== studentId) throw new ForbiddenException('Không có quyền truy cập phiếu này');
      return;
    }
    if (actor.role === Role.ADMIN) return;
    if (actor.role !== Role.STAFF || !actor.facultyId) throw new ForbiddenException('Chưa được phân công Khoa');
    const term = termId ? await db.term.findUnique({ where: { id: termId } }) : null;
    const enrollment = termId ? await db.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } }) : null;
    if (term?.workflowEnabled && !enrollment) throw new ForbiddenException('Sinh viên không thuộc danh sách đánh giá của kỳ');
    const student = await db.user.findUnique({ where: { id: studentId }, include: { class: true } });
    if (!student || student.role !== Role.STUDENT) throw new NotFoundException('Không tìm thấy sinh viên');
    if (!actor.facultyId || actor.facultyId !== (enrollment?.facultyId ?? student.class?.facultyId)) throw new ForbiddenException('Sinh viên nằm ngoài Khoa phụ trách');
  }

  async evidenceScope(actor: WorkflowActor, termId?: string, classId?: string) {
    if (actor.role === Role.STUDENT) return { studentId: actor.id };
    if (actor.role === Role.ADMIN && !classId) return {};
    if (actor.role !== Role.ADMIN && (actor.role !== Role.STAFF || !actor.facultyId)) throw new ForbiddenException('Chưa được phân công Khoa');
    const [assigned, legacyTerms] = await Promise.all([
      this.prisma.assessmentHandoff.findMany({ where: { ...(actor.role === Role.STAFF ? { facultyId: actor.facultyId! } : {}), ...(termId ? { termId } : {}), ...(classId ? { classId } : {}) }, select: { studentId: true, termId: true } }),
      this.prisma.term.findMany({ where: { workflowEnabled: false, ...(termId ? { id: termId } : {}) }, select: { id: true } }),
    ]);
    return { OR: [
      ...assigned.map(row => ({ studentId: row.studentId, termId: row.termId })),
      { termId: { in: legacyTerms.map(t => t.id) }, student: { ...(actor.role === Role.STAFF ? { class: { facultyId: actor.facultyId! } } : {}), ...(classId ? { classId } : {}) } },
    ] };
  }

  async initialize(tx: Prisma.TransactionClient, termId: string) {
    const rubric = await tx.rubricVersion.findFirst({ where: { termId, status: 'PUBLISHED' }, orderBy: { version: 'desc' } });
    if (!rubric) throw new BadRequestException('Chưa ban hành bộ tiêu chí');
    const students = await tx.user.findMany({ where: { role: 'STUDENT', isActive: true, classId: { not: null } }, include: { class: true } });
    await tx.assessmentHandoff.createMany({ data: students.map(s => ({ studentId: s.id, termId, rubricVersionId: rubric.id, classId: s.classId!, facultyId: s.class!.facultyId })), skipDuplicates: true });
  }

  async syncRoster(actor: WorkflowActor, termId: string) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException('Chỉ CTSV/Admin được đồng bộ danh sách sinh viên bổ sung');
    return this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (term.correctionOnly || !term.workflowEnabled || !['ACTIVE', 'REVIEWING'].includes(term.status)) {
        throw new BadRequestException('Chỉ đồng bộ danh sách bổ sung khi kỳ đang mở hoặc đang công bố');
      }
      const rubric = await tx.rubricVersion.findFirst({ where: { termId, status: 'PUBLISHED' }, orderBy: { version: 'desc' } });
      if (!rubric) throw new BadRequestException('Chưa ban hành bộ tiêu chí');
      const students = await tx.user.findMany({
        where: { role: 'STUDENT', isActive: true, classId: { not: null } },
        include: { class: true },
      });
      const result = await tx.assessmentHandoff.createMany({
        data: students
          .filter(s => !!s.class)
          .map(s => ({
            studentId: s.id,
            termId,
            rubricVersionId: rubric.id,
            classId: s.classId!,
            facultyId: s.class!.facultyId,
          })),
        skipDuplicates: true,
      });
      if (result.count > 0) {
        await this.audit(tx, actor.id, 'ROSTER_SYNCED', termId, { termId, addedCount: result.count });
      }
      return { added: result.count };
    });
  }

  // Evaluate many students at once, including the snapshot class (never the current class).
  async reviewWindows(db: Prisma.TransactionClient, termId: string, studentIds: string[], allowReopened = true) {
    const result = new Map<string, { submissionDeadline: Date; finalizeReason: string | null; deadline: Date; reason: string | null; reopened: string | null; appealCriteria?: string[] }>();
    if (!studentIds.length) return result;
    const term = await db.term.findUniqueOrThrow({ where: { id: termId } });
    if (!term.workflowEnabled) return result;
    const correctionOnly = await isCorrectionOnly(db, term);
    const scope = { termId, studentId: { in: studentIds } };
    const rows = await db.assessmentHandoff.findMany({ where: scope, select: { studentId: true, classId: true, status: true, revision: true } });
    const classIds = [...new Set(rows.flatMap(r => r.classId ? [r.classId] : []))];
    const extensions = await db.assessmentDeadlineExtension.findMany({
      where: { termId, type: { in: ['SUBMISSION', 'REVIEW'] }, revokedAt: null, OR: [
        {targetType: 'STUDENT', targetId: { in: studentIds }},
        {targetType: 'CLASS', targetId: { in: classIds }},
      ] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const dates = new Map<string, Date>();
    for (const ext of extensions) {
      const key = ext.type + ext.targetType + ext.targetId;
      if (!dates.has(key)) dates.set(key, ext.deadline);
    }
    const returned = allowReopened ? rows.filter(r => r.status === 'RETURNED' && r.revision > 0).map(r => r.studentId) : [];
    const correctionReopened = new Set<string>();
    const appealed = new Map<string, string[]>();
    const latest = new Map<string, number>();
    if (returned.length) {
      const where = { termId, studentId: { in: returned } };
      const [publications, appeals, corrections] = await Promise.all([
        db.assessmentPublication.findMany({ where, select: { studentId: true, revision: true } }),
        db.appeal.findMany({ where: { ...where, status: 'ACCEPTED' }, select: { studentId: true, publicationRevision: true, criterionAssessment: {select:{criterionId:true}} } }),
        db.publicationCorrectionRequest.findMany({ where: { termId, handoff: where, status: 'OPEN' }, select: { handoff: { select: { studentId: true } }, sourceRevision: true } }),
      ]);
      const published = new Set(publications.map(p => p.studentId + ':' + p.revision));
      for (const p of publications) latest.set(p.studentId, Math.max(latest.get(p.studentId) ?? 0, p.revision));
      for (const a of correctionOnly ? [] : appeals) {
        const key = a.studentId + ':' + a.publicationRevision;
        if (published.has(key) && latest.get(a.studentId) === a.publicationRevision) {
          const ids = appealed.get(key) ?? [];
          if (a.criterionAssessment) ids.push(a.criterionAssessment.criterionId);
          appealed.set(key, ids);
        }
      }
      for (const c of corrections) {
        const key = c.handoff.studentId + ':' + c.sourceRevision;
        if (published.has(key) && latest.get(c.handoff.studentId) === c.sourceRevision) {
          correctionReopened.add(key);
        }
      }
    }
    const now = new Date();
    for (const row of rows) {
      const effective = (type: string, base: Date) => dates.get(type + 'STUDENT' + row.studentId)
        ?? dates.get(type + 'CLASS' + row.classId) ?? base;
      const deadline = effective('REVIEW', term.reviewDeadline);
      const submissionDeadline = effective('SUBMISSION', term.submissionDeadline);
      const rowKey = row.studentId + ':' + row.revision;
      const scope = resolveReopenedReviewScope({
        isReturned: row.status === 'RETURNED',
        appealCriterionIds: appealed.get(rowKey),
        hasOpenCorrection: correctionReopened.has(rowKey),
      });
      const appealCriteria = scope.appealCriteria;
      const label = scope.label;
      const reason = !['ACTIVE','REVIEWING'].includes(term.status) ? 'Kỳ không mở chấm điểm'
        : correctionOnly && !label ? 'Chỉ được chấm hồ sơ có yêu cầu hiệu chỉnh'
        : now > deadline && !label ? 'Đã hết hạn chấm. Vui lòng liên hệ CTSV để gia hạn.' : null;
      const finalizeReason = reason ?? (!label && now <= submissionDeadline
        ? 'Chưa hết hạn nộp hiệu lực của sinh viên. Chỉ được duyệt và xác minh.' : null);
      result.set(row.studentId, { deadline, submissionDeadline, reason, finalizeReason, reopened: label, appealCriteria });
    }
    return result;
  }

  async assertReviewWindow(db: Prisma.TransactionClient, termId: string, studentIds: string[], allowReopened = true) {
    for (const window of (await this.reviewWindows(db, termId, studentIds, allowReopened)).values()) {
      if (window.reason) throw new BadRequestException(window.reason);
    }
  }

  async assertEditable(tx: Prisma.TransactionClient, actor: WorkflowActor, studentId: string, termId: string, operation: 'review' | 'finalize' | 'batch' = 'review', criterionId?: string) {
    const term = await this.lock(tx, termId);
    await this.scope(actor, studentId, termId, tx);
    if (term.status === 'CLOSED' || term.status === 'UPCOMING') throw new BadRequestException('Kỳ này chỉ được xem');
    if (term.workflowEnabled) {
      if (actor.role !== Role.STAFF) throw new ForbiddenException('Chỉ cán bộ Khoa được chấm; CTSV tiếp nhận và công bố kết quả');
      const handoff = await tx.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } });
      if (!handoff) throw new BadRequestException('Sinh viên chưa thuộc danh sách đánh giá của kỳ');
      const window = (await this.reviewWindows(tx, termId, [studentId])).get(studentId)!;
      if (operation === 'batch' && window.reopened) throw new BadRequestException('Hồ sơ mở lại cần chốt riêng');
      if (window.appealCriteria && (!criterionId || !window.appealCriteria.includes(criterionId)))
        throw new BadRequestException('Chỉ được chấm riêng mục đã chấp thuận phúc khảo');
      const reason = operation === 'review' ? window.reason : window.finalizeReason;
      if (reason) throw new BadRequestException(reason);
      if (handoff.status === 'SENT' || handoff.status === 'EXCLUDED') throw new BadRequestException('Phiếu đã gửi CTSV hoặc đã ghi nhận không nộp; cần được trả lại trước khi sửa');
    }
  }

  edit<T>(actor: WorkflowActor, studentId: string, termId: string, action: (tx: Prisma.TransactionClient) => Promise<T>, operation: 'review' | 'finalize' = 'review', criterionId?: string) {
    return this.prisma.$transaction(async tx => { await this.assertEditable(tx, actor, studentId, termId, operation, criterionId); return action(tx); }, { timeout: 20000 });
  }

  async assertStudentEditable(tx: Prisma.TransactionClient, studentId: string, termId: string) {
    const term = await this.lock(tx, termId);
    const submission = await tx.assessmentSubmission.findFirst({ where: { studentId, termId }, orderBy: { updatedAt: 'desc' } });
    const returned = submission?.status === 'RETURNED';
    const window = await this.deadlines.resolve(termId, studentId, returned ? 'REVIEW' : 'SUBMISSION', tx);
    if (term.correctionOnly || !studentWindowOpen(term.status, returned, window.deadline)) throw new BadRequestException('Kỳ không nhận chỉnh sửa hoặc đã hết hạn nộp/bổ sung phiếu');
    if (submission?.status === 'SUBMITTED') throw new BadRequestException('Phiếu đã nộp; chỉ được sửa sau khi Khoa trả phiếu');
    const handoff = await tx.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } });
    if (term.workflowEnabled && (!handoff || ['SENT', 'EXCLUDED'].includes(handoff.status))) throw new BadRequestException('Sinh viên chưa thuộc danh sách kỳ hoặc phiếu đã khóa');
    return term;
  }

  studentEdit<T>(studentId: string, termId: string, action: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(async tx => { await this.assertStudentEditable(tx, studentId, termId); return action(tx); }, { timeout: 20000 });
  }

  async snapshot(db: Prisma.TransactionClient, studentId: string, termId: string, rubricVersionId: string) {
    const rubric = await db.rubricVersion.findUniqueOrThrow({ where: { id: rubricVersionId }, include: { categories: { orderBy: { position: 'asc' }, include: { criteria: true } } } });
    const assessments = await db.criterionAssessment.findMany({ where: { studentId, termId, criterion: { rubricVersionId } } });
    const categories = rubric.categories.map(cat => {
      const criteria = cat.criteria.sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true })).map(c => ({ id: c.id, code: c.code, name: c.name, maxScore: c.maxScore, assessment: assessments.find(a => a.criterionId === c.id) ?? null }));
      return { key: cat.code, name: cat.name, maxScore: cat.maxScore, criteria, score: sumCategory(cat.maxScore, criteria.map(c => c.assessment?.status === 'FINALIZED' ? c.assessment.officialScore : null)) };
    });
    const complete = categories.length > 0 && categories.every(c => c.criteria.length > 0 && c.criteria.every(i => i.assessment?.status === 'FINALIZED' && i.assessment.officialScore !== null && !!i.assessment.verificationNote?.trim()));
    const totalScore = roundScore(Math.min(100, categories.reduce((n, c) => n + c.score, 0)));
    return { rubricVersionId, categories, totalScore, classification: classification(totalScore), complete };
  }

  async list(actor: WorkflowActor, termId: string, query: WorkflowQueryDto = new WorkflowQueryDto(), unpaged = false) {
    const { classId, facultyId, q, state } = query;
    if (actor.role === Role.STUDENT) throw new ForbiddenException();
    if (actor.role === Role.STAFF && facultyId && facultyId !== actor.facultyId) throw new ForbiddenException('Khoa nằm ngoài phạm vi phụ trách');
    if (actor.role === Role.STAFF && !actor.facultyId) throw new ForbiddenException('Chưa được phân công Khoa');
    const term = await this.prisma.term.findUnique({ where: { id: termId } });
    if (!term) throw new NotFoundException('Không tìm thấy kỳ');
    const where = { termId, ...(classId ? { classId } : {}), ...(actor.role === Role.STAFF ? { facultyId: actor.facultyId! } : facultyId ? { facultyId } : {}) };
    let rows = await this.prisma.assessmentHandoff.findMany({ where, select: { id: true, studentId: true, termId: true, rubricVersionId: true, classId: true, facultyId: true, status: true, sentById: true, sentAt: true, returnReason: true, notSubmittedReason: true, exclusionReason: true, excludedAt: true, revision: true, createdAt: true, updatedAt: true }, orderBy: [{ createdAt: 'asc' }, { studentId: 'asc' }] });
    if (!term.workflowEnabled) {
      const rubric = await this.prisma.rubricVersion.findFirst({ where: { termId, status: 'PUBLISHED' }, orderBy: { version: 'desc' } });
      const history = await Promise.all([
        this.prisma.criterionAssessment.findMany({ where: { termId }, select: { studentId: true }, distinct: ['studentId'] }),
        this.prisma.assessmentSubmission.findMany({ where: { termId }, select: { studentId: true }, distinct: ['studentId'] }),
        this.prisma.evidence.findMany({ where: { termId }, select: { studentId: true }, distinct: ['studentId'] }),
      ]);
      const historicalIds = [...new Set(history.flat().map(row => row.studentId))];
      const legacy = await this.prisma.user.findMany({ where: { id: { in: historicalIds }, role: 'STUDENT', ...(classId ? { classId } : {}), ...((actor.role === Role.STAFF ? actor.facultyId : facultyId) ? { class: { facultyId: actor.role === Role.STAFF ? actor.facultyId! : facultyId } } : {}) }, include: { class: true }, orderBy: { studentCode: 'asc' } });
      rows = legacy.filter(u => u.class).map(u => ({ id: u.id, studentId: u.id, termId, rubricVersionId: rubric?.id ?? '', classId: u.classId!, facultyId: u.class!.facultyId, status: 'WORKING' as const, sentById: null, sentAt: null, returnReason: null, notSubmittedReason: null, exclusionReason: null, excludedAt: null, snapshot: null, revision: 0, createdAt: u.createdAt, updatedAt: u.updatedAt }));
    }
    const ids = rows.map(r => r.studentId);
    const scoped = { termId, studentId: { in: ids } };
    const [submissions, assessments, appeals, publications, evidences] = await Promise.all([
      this.prisma.assessmentSubmission.findMany({ where: scoped }),
      this.prisma.criterionAssessment.findMany({ where: scoped, select: { studentId: true, status: true, criterionId: true, suggestedScore: true, officialScore: true, verificationNote: true } }),
      this.prisma.appeal.findMany({ where: { ...scoped, status: 'PENDING' }, select: { studentId: true } }),
      this.prisma.assessmentPublication.findMany({ where: scoped, select: { studentId: true, revision: true, publishedAt: true, snapshot: unpaged }, orderBy: { revision: 'desc' } }),
      this.prisma.evidence.findMany({ where: { ...scoped, status: { in: unresolved as any } }, select: { studentId: true, status: true } }),
    ]);
    const [users, classes, faculties, criteria] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, studentCode: true, fullName: true, isActive: true } }),
      this.prisma.class.findMany({ where: { id: { in: [...new Set(rows.map(r => r.classId))] } } }), this.prisma.faculty.findMany({ where: { id: { in: [...new Set(rows.map(r => r.facultyId))] } } }),
      this.prisma.criterion.findMany({ where: { rubricVersionId: { in: [...new Set(rows.map(r => r.rubricVersionId))] } }, select: { id: true, rubricVersionId: true } }),
    ]);
    const usersById = new Map(users.map(u => [u.id, u]));
    const classesById = new Map(classes.map(c => [c.id, c]));
    const facultiesById = new Map(faculties.map(f => [f.id, f]));
    const submissionByKey = new Map(submissions.map(s => [`${s.studentId}:${s.rubricVersionId}`, s]));
    const criteriaByRubric = new Map<string, Set<string>>();
    for (const criterion of criteria) {
      if (!criteriaByRubric.has(criterion.rubricVersionId!)) criteriaByRubric.set(criterion.rubricVersionId!, new Set());
      criteriaByRubric.get(criterion.rubricVersionId!)!.add(criterion.id);
    }
    const finalizedByStudent = new Map<string, Set<string>>();
    const readyCriteria = new Set(assessments.filter(criterionReady).map(a => a.studentId + ':' + a.criterionId));
    for (const a of assessments) if (criterionComplete(a)) {
      if (!finalizedByStudent.has(a.studentId)) finalizedByStudent.set(a.studentId, new Set());
      finalizedByStudent.get(a.studentId)!.add(a.criterionId);
    }
    const countByStudent = (values: Array<{ studentId: string }>) => { const counts = new Map<string,number>(); for (const v of values) counts.set(v.studentId,(counts.get(v.studentId) ?? 0)+1); return counts; };
    const evidenceCounts = countByStudent(evidences);
    const supplements = countByStudent(evidences.filter(e => e.status === 'NEEDS_SUPPLEMENT'));
    const now = new Date();
    const appealCounts = countByStudent(appeals);
    const publicationByStudent = new Map<string, typeof publications[number]>();
    for (const p of publications) if (!publicationByStudent.has(p.studentId)) publicationByStudent.set(p.studentId,p);
    const windows = await this.reviewWindows(this.prisma, termId, ids);
    const beforePublication = term.workflowEnabled && term.status === 'ACTIVE'
      && !await this.prisma.assessmentPublication.count({where:{termId}});
    const items = rows.map(row => {
      const submission = submissionByKey.get(`${row.studentId}:${row.rubricVersionId}`);
      const targetCriteria = [...(criteriaByRubric.get(row.rubricVersionId) ?? [])];
      const finalized = targetCriteria.filter(id => finalizedByStudent.get(row.studentId)?.has(id)).length;
      const pendingEvidence = evidenceCounts.get(row.studentId) ?? 0;
      const isAdminExcluded = row.status === 'EXCLUDED' && (!!row.exclusionReason || !row.notSubmittedReason);
      const publication = isAdminExcluded ? undefined : publicationByStudent.get(row.studentId);
      const pubSnap = publication?.snapshot as { totalScore?: number; classification?: string } | null;
      const score = pubSnap?.totalScore;
      const officialScore = typeof score === 'number' ? score : null;
      const pendingAppeals = appealCounts.get(row.studentId) ?? 0;
      const blockers = sendBlockers(submission?.status === 'SUBMITTED', targetCriteria.length > 0 && finalized === targetCriteria.length, pendingEvidence, pendingAppeals);
      const reviewWindow = windows.get(row.studentId);
      const reviewable = term.workflowEnabled && submission?.status === 'SUBMITTED'
        && !['SENT','EXCLUDED'].includes(row.status) && !!reviewWindow && !reviewWindow.reason;
      const canReview = actor.role === Role.STAFF && reviewable;
      if (reviewWindow?.finalizeReason && !['SENT', 'EXCLUDED'].includes(row.status)) blockers.push(reviewWindow.finalizeReason);
      const ready = !blockers.length && !['SENT', 'EXCLUDED'].includes(row.status) && ['ACTIVE', 'REVIEWING'].includes(term.status) && term.workflowEnabled;
      const state = row.status === 'EXCLUDED' ? 'NOT_SUBMITTED_RECORDED' : row.status === 'SENT' ? publication?.revision === row.revision ? 'PUBLISHED' : 'SENT' : row.status === 'RETURNED' ? 'FACULTY_RETURNED' : submission?.status === 'RETURNED' ? 'STUDENT_RETURNED' : submission?.status !== 'SUBMITTED' ? 'NOT_SUBMITTED' : ready ? 'READY' : 'REVIEWING';
      const canRecordNotSubmitted = actor.role === Role.STAFF && beforePublication && !!reviewWindow
        && !this.absenceBlocker(row.status, submission?.status, reviewWindow.submissionDeadline, new Date());
      const canRestore = actor.role === Role.ADMIN && row.status === 'EXCLUDED' &&
        (!!row.exclusionReason || (!!row.notSubmittedReason && beforePublication));
      const batchBlockers: string[] = [];
      if (!reviewable) batchBlockers.push(reviewWindow?.reason || 'Phiếu chưa nộp hoặc đã khóa');
      else if (reviewWindow?.finalizeReason) batchBlockers.push(reviewWindow.finalizeReason);
      if (reviewWindow?.reopened) batchBlockers.push('Hồ sơ mở lại cần chốt riêng');
      if (pendingEvidence) batchBlockers.push('Còn minh chứng chưa xử lý');
      if (pendingAppeals) batchBlockers.push('Còn khiếu nại');
      if (!targetCriteria.length || targetCriteria.some(id => !finalizedByStudent.get(row.studentId)?.has(id)
        && !readyCriteria.has(row.studentId + ':' + id))) batchBlockers.push('Thiếu căn cứ xác minh hoặc điểm đề xuất');
      if (finalized === targetCriteria.length) batchBlockers.push('Đã chốt hết tiêu chí');
      const pendingSupplements = supplements.get(row.studentId) ?? 0;
      const stage = ['PUBLISHED','SENT','NOT_SUBMITTED_RECORDED'].includes(state) ? state
        : submission?.status === 'RETURNED' ? (reviewWindow && now > reviewWindow.deadline ? 'RESUBMISSION_OVERDUE' : 'STUDENT_RETURNED')
        : state === 'NOT_SUBMITTED' && reviewWindow && now > reviewWindow.submissionDeadline ? 'SUBMISSION_OVERDUE'
        : pendingSupplements ? 'WAITING_SUPPLEMENT'
        : ready ? 'READY'
        : !batchBlockers.length && term.evidenceBasisWorkflowEnabled ? 'TO_FINALIZE'
        : state;
      return { ...row, stage,
        ...(unpaged ? {
          officialScore, publicationRevision: publication?.revision ?? null,
          classification: isAdminExcluded ? null : officialScore === null ? 'Chưa công bố' : pubSnap?.classification || classification(officialScore),
        } : {}),
        pendingSupplements, requiresFeedback: row.status === 'RETURNED' && !publication, batchBlockers, canRecordNotSubmitted, canRestore, snapshot: undefined, student: usersById.get(row.studentId), class: classesById.get(row.classId), faculty: facultiesById.get(row.facultyId), submissionStatus: submission?.status ?? 'DRAFT', finalizedCriteria: finalized, totalCriteria: targetCriteria.length, pendingEvidence, pendingAppeals, ready, blockers, reviewWindow, canReview, canVerify: canReview, canFinalize: canReview && !reviewWindow?.finalizeReason, canSend: actor.role === Role.STAFF && ready, state, publication: publication ? { revision: publication.revision, publishedAt: publication.publishedAt } : null };
    });
    const filtered = items.filter(r => (!state || (['SUBMISSION_OVERDUE','RESUBMISSION_OVERDUE','WAITING_SUPPLEMENT','TO_FINALIZE'].includes(state) && r.stage === state) || (state === 'APPEALS' ? r.pendingAppeals > 0 : state === 'SENT' ? ['SENT', 'PUBLISHED'].includes(r.state) : state === 'RETURNED' ? ['FACULTY_RETURNED', 'STUDENT_RETURNED'].includes(r.state) : r.state === state)) && (!q || `${r.student?.fullName} ${r.student?.studentCode}`.toLocaleLowerCase('vi').includes(q.trim().toLocaleLowerCase('vi'))));
    const count = (states: string[]) => filtered.filter(i => states.includes(i.state)).length;
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(100, Number(query.pageSize) || 25));
    const stageCounts: Record<string,number> = {};
    for (const item of filtered) stageCounts[item.stage] = (stageCounts[item.stage] ?? 0) + 1;
    const summary = { total: filtered.length, notSubmitted: count(['NOT_SUBMITTED']), reviewing: count(['REVIEWING']), returned: count(['FACULTY_RETURNED', 'STUDENT_RETURNED']), ready: count(['READY']), sent: count(['SENT', 'PUBLISHED']), published: count(['PUBLISHED']), recordedNotSubmitted: count(['NOT_SUBMITTED_RECORDED']), pendingAppeals: filtered.reduce((n, i) => n + i.pendingAppeals, 0) };
    const facultyProgress = [...new Set(filtered.map(r => r.facultyId))].map(id => {
      const group = filtered.filter(r => r.facultyId === id);
      return { id, name: group[0]?.faculty?.name, total: group.length, excluded: group.filter(r => r.status === 'EXCLUDED').length, sent: group.filter(r => ['SENT', 'PUBLISHED'].includes(r.state)).length, published: group.filter(r => r.state === 'PUBLISHED').length, pendingAppeals: group.reduce((n,r) => n + r.pendingAppeals, 0) };
    });
    const classProgress = [...new Set(filtered.map(r => r.classId))].map(id => {
      const group = filtered.filter(r => r.classId === id);
      return {
        id,
        code: group[0]?.class?.code,
        name: group[0]?.class?.name,
        facultyId: group[0]?.facultyId,
        facultyName: group[0]?.faculty?.name,
        total: group.length,
        notSubmitted: group.filter(r => r.state === 'NOT_SUBMITTED').length,
        reviewing: group.filter(r => ['REVIEWING', 'STUDENT_RETURNED', 'FACULTY_RETURNED'].includes(r.state)).length,
        ready: group.filter(r => r.state === 'READY').length,
        sent: group.filter(r => ['SENT', 'PUBLISHED'].includes(r.state)).length,
        published: group.filter(r => r.state === 'PUBLISHED').length,
        recordedNotSubmitted: group.filter(r => r.state === 'NOT_SUBMITTED_RECORDED').length,
        pendingAppeals: group.reduce((n, r) => n + r.pendingAppeals, 0),
        pendingEvidence: group.reduce((n, r) => n + r.pendingEvidence, 0),
      };
    });
    const correctionOnly = await isCorrectionOnly(this.prisma, term);
    return { term: { ...term, correctionOnly }, stageCounts, items: unpaged ? filtered : filtered.slice((page - 1) * pageSize, page * pageSize), summary, facultyProgress, classProgress, filters: { classes, faculties }, total: filtered.length, page, pageSize, updatedAt: new Date().toISOString() };
  }

  async checkAppealDeadlineBlockers(
    termId: string,
    term: { appealDeadline: Date },
    rows: { studentId: string; classId?: string | null }[],
    now: Date = new Date(),
    db: Prisma.TransactionClient | PrismaService = this.prisma
  ): Promise<string[]> {
    const blockers: string[] = [];
    if (now <= term.appealDeadline) {
      blockers.push('Chưa hết hạn phúc khảo');
    }

    if (!rows.length) return blockers;

    const appealExtensions = await db.assessmentDeadlineExtension.findMany({
      where: { termId, type: DeadlineExtensionType.APPEAL, revokedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
    });

    if (!appealExtensions.length) return blockers;

    const studentExtMap = new Map<string, Date>();
    const classExtMap = new Map<string, Date>();

    for (const ext of appealExtensions) {
      if (ext.targetType === 'STUDENT' && !studentExtMap.has(ext.targetId)) {
        studentExtMap.set(ext.targetId, ext.deadline);
      } else if (ext.targetType === 'CLASS' && !classExtMap.has(ext.targetId)) {
        classExtMap.set(ext.targetId, ext.deadline);
      }
    }

    let hasActiveExtension = false;
    for (const r of rows) {
      const studentExt = studentExtMap.get(r.studentId);
      const classExt = r.classId ? classExtMap.get(r.classId) : undefined;
      const effectiveDeadline = studentExt ?? classExt ?? term.appealDeadline;
      if (now <= effectiveDeadline) {
        hasActiveExtension = true;
        break;
      }
    }

    if (now > term.appealDeadline && hasActiveExtension) {
      blockers.push('Còn gia hạn phúc khảo đang có hiệu lực');
    }

    return blockers;
  }

  async conditions(actor: WorkflowActor, termId: string, db: Prisma.TransactionClient = this.prisma, checkNow?: Date) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException();
    const now = checkNow ?? new Date();
    const term = await db.term.findUniqueOrThrow({ where: { id: termId } });
    const [rows, publications, pending] = await Promise.all([
      db.assessmentHandoff.findMany({ where: { termId }, select: { id: true, studentId: true, classId: true, facultyId: true, status: true, revision: true, snapshot: true } }),
      db.assessmentPublication.findMany({ where: { termId }, select: { studentId: true, revision: true } }),
      db.appeal.count({ where: { termId, status: 'PENDING' } }),
    ]);
    const correctionOnly = await isCorrectionOnly(db, term);
    const corrections = term.status === 'REVIEWING' ? await db.publicationCorrectionRequest.findMany({
      where: { termId, status: { in: ['OPEN', 'FACULTY_RESUBMITTED'] } },
      select: { status: true, handoffId: true, sourceRevision: true },
    }) : [];
    const waiting = corrections.filter(c => c.status === 'FACULTY_RESUBMITTED');
    const appealBlockers = correctionOnly ? [] : await this.checkAppealDeadlineBlockers(termId, term, rows, now, db);
    const unfinished = new Map<string, number>();
    for (const row of rows) {
      if (!['SENT', 'EXCLUDED'].includes(row.status)) {
        unfinished.set(row.facultyId, (unfinished.get(row.facultyId) ?? 0) + 1);
      }
    }
    const faculties = unfinished.size ? await db.faculty.findMany({
      where: { id: { in: [...unfinished.keys()] } }, select: { id: true, name: true },
    }) : [];
    const common = [!term.workflowEnabled && 'Kỳ lịch sử chỉ được tra cứu', !rows.length && 'Chưa có danh sách đánh giá', rows.some(r => !['SENT', 'EXCLUDED'].includes(r.status)) && 'Còn phiếu chưa gửi hoặc chưa ghi nhận không nộp', pending > 0 && `${pending} phúc khảo chờ xử lý`].filter(Boolean) as string[];
    const publishedStudents = new Set(publications.map(p => p.studentId));
    const publishedVersions = new Set(publications.map(p => p.studentId + ':' + p.revision));
    const unpublished = rows.filter(r => r.status === 'SENT' && !publishedVersions.has(r.studentId + ':' + r.revision));
    const allowed = new Set(waiting.map(c => c.handoffId + ':' + (c.sourceRevision + 1)));
    const publishBlockers = [...common, ...faculties.map(f => f.name + ' còn ' + unfinished.get(f.id) + ' hồ sơ chưa hoàn thành')];
    if (!['ACTIVE', 'REVIEWING'].includes(term.status)) publishBlockers.push('Trạng thái kỳ không cho phép công bố');
    if (corrections.some(c => c.status === 'OPEN')) publishBlockers.push('Còn yêu cầu hiệu chỉnh chưa gửi lại');
    if (correctionOnly) {
      if (!unpublished.length) publishBlockers.push('Chưa có kết quả hiệu chỉnh cần công bố lại');
      if (unpublished.some(r => !allowed.has(r.id + ':' + r.revision))) publishBlockers.push('Chỉ công bố lại phiên bản đã hiệu chỉnh');
    } else if (now > term.appealDeadline) {
      publishBlockers.push('Cần gia hạn phúc khảo trước khi công bố');
    }
    if (rows.some(r => r.status === 'SENT' && !r.snapshot)) publishBlockers.push('Thiếu bản kết quả Khoa');

    const closeBlockers = [...common, ...appealBlockers];
    if (corrections.length) closeBlockers.push('Còn yêu cầu hiệu chỉnh chưa hoàn tất công bố lại');
    if (rows.some(r => r.status === 'RETURNED' && publishedStudents.has(r.studentId))) {
      closeBlockers.push('Còn hồ sơ sau công bố cần Khoa chấm và gửi lại');
    }
    if (term.status !== 'REVIEWING') closeBlockers.push('Cần công bố tạm trước khi chốt');
    if (unpublished.length) closeBlockers.push('Còn phiên bản kết quả chưa công bố');
    return { correctionOnly, canPublish: !publishBlockers.length, canClose: !closeBlockers.length, publishBlockers, closeBlockers };
  }

  async export(actor: WorkflowActor, termId: string, query: WorkflowQueryDto) {
    const data = await this.list(actor, termId, query, true);
    return { ...data, source: 'WORKFLOW', filtersApplied: query };
  }


  async history(actor: WorkflowActor, studentId: string, termId: string) {
    await this.scope(actor, studentId, termId);
    const assessments = await this.prisma.criterionAssessment.findMany({ where: { studentId, termId }, select: { id: true } });
    const evidence = await this.prisma.evidence.findMany({ where: { studentId, termId }, select: { id: true } });
    const submissions = await this.prisma.assessmentSubmission.findMany({ where: { studentId, termId }, select: { id: true } });
    const handoff = await this.prisma.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } });
    return this.prisma.auditLog.findMany({ where: { OR: [{ entityId: { in: [...assessments, ...evidence, ...submissions].map(a => a.id).concat(handoff ? [handoff.id] : []) } }, { AND: [{ newValue: { path: ['studentId'], equals: studentId } }, { newValue: { path: ['termId'], equals: termId } }] }] }, include: { user: { select: { fullName: true } } }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async send(actor: WorkflowActor, termId: string, studentIds: string[],
    replies: { studentId: string; revision: number; feedback?: string }[] = []) {
    if (actor.role !== Role.STAFF || !studentIds.length || studentIds.length > 100) throw new BadRequestException('Chọn 1–100 phiếu để gửi');
    const result = await this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (!term.workflowEnabled || !['ACTIVE', 'REVIEWING'].includes(term.status)) throw new BadRequestException('Kỳ không nhận kết quả Khoa');
      const responses = new Map(replies.map(r => [r.studentId, r]));
      if (responses.size !== replies.length || replies.some(r => !studentIds.includes(r.studentId))) {
        throw new BadRequestException('Phản hồi bị trùng hoặc không thuộc danh sách gửi');
      }
      let sent = 0;
      const windows = await this.reviewWindows(tx, termId, studentIds);
      for (const studentId of [...new Set(studentIds)]) {
        await this.scope(actor, studentId, termId, tx);
        const row = await tx.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } });
        if (!row) throw new BadRequestException('Sinh viên không thuộc danh sách kỳ');
        if (row.status === 'SENT') continue;
        if (row.status === 'EXCLUDED') throw new BadRequestException('Sinh viên đã được ghi nhận không nộp');
        const response = responses.get(studentId);
        if (response && response.revision !== row.revision) throw new ConflictException('Phiên bản đã thay đổi, hãy tải lại');
        const returned = row.status === 'RETURNED' && !await tx.assessmentPublication.count({ where: { studentId, termId } });
        const feedback = returned ? response?.feedback?.trim() : undefined;
        if (returned && !feedback) throw new BadRequestException('Cần phản hồi yêu cầu CTSV trước khi gửi lại');
        const reason = windows.get(studentId)?.finalizeReason;
        if (reason) throw new BadRequestException(reason);
        const sub = await tx.assessmentSubmission.findFirst({ where: { studentId, termId, rubricVersionId: row.rubricVersionId, status: 'SUBMITTED' } });
        const snapshot = await this.snapshot(tx, studentId, termId, row.rubricVersionId);
        const pendingEvidence = await tx.evidence.count({ where: { studentId, termId, status: { in: unresolved as any } } });
        const pendingAppeals = await tx.appeal.count({ where: { studentId, termId, status: 'PENDING' } });
        const blockers = sendBlockers(!!sub, snapshot.complete, pendingEvidence, pendingAppeals);
        if (blockers.length) throw new BadRequestException({ message: blockers.join('; '), blockers, studentId });
        await tx.assessmentHandoff.update({ where: { id: row.id }, data: { status: 'SENT', revision: { increment: 1 }, snapshot: JSON.parse(JSON.stringify(snapshot)), sentAt: new Date(), sentById: actor.id, returnReason: null } });
        const correctionResubmitted = await tx.publicationCorrectionRequest.updateMany({ where: { handoffId: row.id, status: 'OPEN' }, data: { status: 'FACULTY_RESUBMITTED' } });
        sent++;
        const hadAcceptedAppeal =
          Boolean(windows.get(studentId)?.appealCriteria) ||
          (await tx.appeal.count({ where: { studentId, termId, status: 'ACCEPTED', publicationRevision: row.revision } })) > 0;
        if (hadAcceptedAppeal) {
          const admins = await tx.user.findMany({where:{role:'ADMIN',isActive:true}, select:{id:true}});
          if(admins.length) await tx.notification.createMany({data:admins.map(({id:userId})=>({
            userId,type:'APPEAL_RESUBMITTED',eventKey:'APPEAL_RESUBMITTED',
            dedupeKey:'appeal-sent:'+row.id+':'+(row.revision+1)+':'+userId,
            title:'Khoa đã gửi lại kết quả phúc khảo',content:'Kiểm tra danh sách trước khi công bố lại.',
            targetPath:'/admin/appeals?termId='+termId,metadata:{studentId,termId,revision:row.revision+1}
          }))});
        }
        if (returned || correctionResubmitted.count > 0) {
          const admins = await tx.user.findMany({where:{role:'ADMIN', isActive:true}, select:{id:true}});
          if (admins.length) await tx.notification.createMany({data:admins.map(({id}) => ({
            userId:id, type:'FACULTY_RESUBMITTED', eventKey:'FACULTY_RESUBMITTED',
            dedupeKey:`resend:${row.id}:${row.revision + 1}:${id}`,
            title: correctionResubmitted.count > 0 ? 'Khoa đã gửi lại kết quả đính chính' : 'Khoa đã phản hồi CTSV',
            content: correctionResubmitted.count > 0 ? 'Kiểm tra kết quả Khoa vừa đính chính trước khi công bố lại.' : 'Mở lịch sử đánh giá để xem phản hồi và thay đổi điểm.',
            targetPath:`/admin/results/${studentId}?termId=${termId}`, metadata:{studentId,termId,correctionResubmitted: correctionResubmitted.count > 0},
          }))});
        }
        const previous = row.snapshot as {totalScore: number; categories: {criteria: {id:string; assessment?: {officialScore:number}}[]}[]} | null;
        const oldScores = new Map(previous?.categories?.flatMap(c => c.criteria.map(i => [i.id, i.assessment?.officialScore] as const)));
        const changedCriteria = snapshot.categories.flatMap(c => c.criteria.filter(i =>
          oldScores.has(i.id) && oldScores.get(i.id) !== i.assessment?.officialScore).map(i => i.code));
        await this.audit(tx, actor.id, 'FACULTY_RESULT_SENT', row.id, {
          studentId, termId, revision: row.revision + 1, totalScore: snapshot.totalScore,
          previousScore: previous?.totalScore ?? null, changedCriteria,
          ...(returned ? { sourceRevision: row.revision, returnReason: row.returnReason, feedback } : {}),
        });
      }
      return { sent };
    }, { timeout: 30000 });
    this.realtime?.emit('HANDOFF_UPDATED', { roles: ['ADMIN'], facultyIds: actor.facultyId ? [actor.facultyId] : undefined }, { termId, sent: result.sent });
    this.realtime?.emit('NOTIFICATION_CREATED', { roles: ['ADMIN'] }, { termId, sent: result.sent });
    return result;
  }

  async returnResult(actor: WorkflowActor, studentId: string, termId: string, reason: string, revision?: number) {
    if (actor.role !== Role.ADMIN || !reason?.trim()) throw new BadRequestException('CTSV phải ghi lý do trả kết quả');
    return this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (term.correctionOnly || term.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt hoặc chỉ mở để hiệu chỉnh');
      const row = await tx.assessmentHandoff.findUniqueOrThrow({ where: { studentId_termId: { studentId, termId } } });
      if (row.status !== 'SENT') throw new BadRequestException('Khoa chưa gửi phiếu này');
      if (revision != null && revision !== row.revision) throw new ConflictException('Khoa đã gửi phiên bản mới, hãy tải lại');
      if (!term.workflowEnabled || term.status !== 'ACTIVE' || await tx.assessmentPublication.count({ where: { termId, studentId } })) {
        throw new BadRequestException('Sau công bố cần dùng quy trình điều chỉnh');
      }
      await this.assertReviewWindow(tx, termId, [studentId], false);
      const result = await tx.assessmentHandoff.update({ where: { id: row.id }, data: { status: 'RETURNED', returnReason: reason.trim() } });
      await this.audit(tx, actor.id, 'CTSV_RESULT_RETURNED', row.id, { studentId, termId, revision: row.revision, reason: reason.trim() });
      const staffIds = (await tx.user.findMany({ where: { role: 'STAFF', facultyId: row.facultyId, isActive: true }, select: { id: true } })).map(user => user.id);
      if (staffIds.length) await tx.notification.createMany({ data: staffIds.map(userId => ({ userId, type: 'FACULTY_RESULT_RETURNED', eventKey: 'FACULTY_RESULT_RETURNED', dedupeKey: `handoff-return:${row.id}:${row.revision}:${userId}`, title: 'CTSV đã trả kết quả về Khoa', content: reason.trim(), targetPath: `/officer/students/${studentId}/assessment?termId=${termId}`, metadata: { studentId, termId } })) });
      return result;
    });
  }

  private absenceBlocker(status: string, submission: string | undefined, deadline: Date, now: Date) {
    if (status !== 'WORKING') return 'Hồ sơ đã bàn giao, bị loại trừ hoặc đã được ghi nhận';
    if (submission && submission !== 'DRAFT') return 'Sinh viên đã nộp hoặc đang được trả phiếu';
    if (now <= deadline) return 'Chưa hết hạn nộp phiếu';
    return null;
  }

  // Recording absence is an administrative action, independent of the grading deadline.
  async absences(actor: WorkflowActor, termId: string, studentIds: string[], classId?: string, reason?: string) {
    if (actor.role !== Role.STAFF || !actor.facultyId) throw new ForbiddenException();
    const ids = [...new Set(studentIds)];
    if (!ids.length || studentIds.length > 100 || (classId !== undefined && !classId.trim())) {
      throw new BadRequestException('Chọn 1–100 sinh viên cùng lớp');
    }
    if (reason !== undefined && !reason.trim()) throw new BadRequestException('Cần ghi lý do không nộp phiếu');
    return this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (!term.workflowEnabled || term.status !== 'ACTIVE' || await tx.assessmentPublication.count({where:{termId}})) {
        throw new BadRequestException('Chỉ ghi nhận không nộp trước công bố trong kỳ đang mở');
      }
      const scope = {termId, studentId:{in:ids}};
      const rows = await tx.assessmentHandoff.findMany({where:{...scope, facultyId:actor.facultyId, classId},
        select:{id:true, studentId:true, status:true}});
      const byId = new Map(rows.map(r => [r.studentId,r]));
      const submissions = await tx.assessmentSubmission.findMany({where:{...scope, status:{in:['SUBMITTED','RETURNED']}},
        select:{studentId:true,status:true}});
      const submitted = new Map(submissions.map(r => [r.studentId,r.status]));
      const windows = await this.reviewWindows(tx, termId, rows.map(r => r.studentId), false);
      const now = new Date();
      const results = ids.map(studentId => {
        const row = byId.get(studentId);
        const deadline = windows.get(studentId)?.submissionDeadline;
        const blocker = row && deadline ? this.absenceBlocker(row.status,submitted.get(studentId),deadline,now)
          : 'Không thuộc lớp hoặc Khoa của kỳ';
        return { studentId, deadline, blocker, recorded: false };
      });
      if (reason !== undefined) {
        for (const item of results) {
          if (item.blocker) continue;
          const {studentId} = item;
          const row = byId.get(studentId)!;
          await tx.assessmentHandoff.update({where:{id:row.id},data:{status:'EXCLUDED',notSubmittedReason:reason.trim()}});
          await this.audit(tx,actor.id,'NON_SUBMISSION_RECORDED',row.id,{studentId,termId,reason:reason.trim()});
          await tx.notification.create({data:{userId:studentId,type:'NON_SUBMISSION_RECORDED',eventKey:'NON_SUBMISSION_RECORDED',
            dedupeKey:'non-submission:'+randomUUID(),title:'Khoa đã ghi nhận không nộp phiếu',content:reason.trim(),
            targetPath:'/student/scores?termId='+termId,metadata:{termId}}});
          item.recorded = true;
        }
      }
      const recorded = results.filter(r => r.recorded).length;
      const single = !classId && recorded ? await tx.assessmentHandoff.findUnique({where:{id:rows[0].id}}) : null;
      return {results, recorded, single};
    }, {timeout:30000});
  }

  async recordNotSubmitted(actor: WorkflowActor, studentId: string, termId: string, reason: string) {
    await this.scope(actor,studentId,termId);
    const {single,results} = await this.absences(actor,termId,[studentId],undefined,reason);
    if (!single) throw new BadRequestException(results[0].blocker || 'Không thể ghi nhận');
    return single;
  }

  async publication(studentId: string, termId: string) {
    return this.prisma.assessmentPublication.findFirst({ where: { studentId, termId }, orderBy: { revision: 'desc' } });
  }

  async requestCorrection(actor: WorkflowActor, studentId: string, termId: string, reason: string) {
    if (actor.role !== Role.ADMIN || !reason?.trim()) throw new BadRequestException('CTSV phải ghi lý do điều chỉnh');
    return this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (term.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt, không thể mở điều chỉnh');
      const handoff = await tx.assessmentHandoff.findUniqueOrThrow({ where: { studentId_termId: { studentId, termId } } });
      const publication = await tx.assessmentPublication.findFirst({ where: { studentId, termId }, orderBy: { revision: 'desc' } });
      if (!publication) throw new BadRequestException('Sinh viên chưa có kết quả công bố');
      if (await tx.publicationCorrectionRequest.count({ where: { handoffId: handoff.id, status: { in: ['OPEN', 'FACULTY_RESUBMITTED'] } } })) throw new BadRequestException('Đang có yêu cầu điều chỉnh chưa hoàn tất');
      const request = await tx.publicationCorrectionRequest.create({ data: { termId, handoffId: handoff.id, sourcePublicationId: publication.id, sourceRevision: publication.revision, reason: reason.trim(), requestedById: actor.id } });
      await tx.assessmentHandoff.update({ where: { id: handoff.id }, data: { status: 'RETURNED', returnReason: `Điều chỉnh sau công bố: ${reason.trim()}` } });
      const staffIds = (await tx.user.findMany({ where: { role: 'STAFF', facultyId: handoff.facultyId, isActive: true }, select: { id: true } })).map(user => user.id);
      if (staffIds.length) await tx.notification.createMany({ data: staffIds.map(userId => ({ userId, type: 'PUBLICATION_CORRECTION_REQUESTED', eventKey: 'PUBLICATION_CORRECTION_REQUESTED', dedupeKey: `correction:${request.id}:${userId}`, title: 'CTSV yêu cầu điều chỉnh kết quả', content: reason.trim(), targetPath: `/officer/students/${studentId}/assessment?termId=${termId}`, metadata: { requestId: request.id, studentId, termId, sourceRevision: publication.revision } })) });
      await this.audit(tx, actor.id, 'PUBLICATION_CORRECTION_REQUESTED', request.id, { studentId, termId, sourceRevision: publication.revision, reason: reason.trim() });
      return request;
    });
  }

  async corrections(actor: WorkflowActor, termId: string) {
    const where: Prisma.PublicationCorrectionRequestWhereInput = { termId };
    if (actor.role === Role.STAFF) {
      if (!actor.facultyId) throw new ForbiddenException('Chưa được phân công Khoa');
      where.handoff = { facultyId: actor.facultyId };
    }
    return this.prisma.publicationCorrectionRequest.findMany({ where, include: { handoff: { include: { student: { select: { id: true, fullName: true, studentCode: true } }, class: { select: { code: true } } } }, sourcePublication: { select: { revision: true, publishedAt: true } }, requestedBy: { select: { fullName: true } } }, orderBy: { createdAt: 'desc' } });
  }

  async exclude(actor: WorkflowActor, studentId: string, termId: string, reason: string) {
    if (actor.role !== Role.ADMIN || !reason?.trim()) throw new BadRequestException('Cần ghi lý do loại trừ');
    return this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (term.correctionOnly || term.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt hoặc chỉ mở để hiệu chỉnh');
      if (await tx.assessmentPublication.count({ where: { studentId, termId } })) throw new BadRequestException('Kết quả đã công bố; hãy dùng quy trình điều chỉnh');
      const row = await tx.assessmentHandoff.findUniqueOrThrow({ where: { studentId_termId: { studentId, termId } } });

      // Idempotency: Nếu đã ở trạng thái EXCLUDED thì no-op trả về kết quả (không ghi đè lý do, không tạo notification thừa)
      if (row.status === 'EXCLUDED') {
        return row;
      }

      const eventId = randomUUID();
      const updated = await tx.assessmentHandoff.update({
        where: { id: row.id },
        data: {
          status: 'EXCLUDED',
          exclusionReason: reason.trim(),
          excludedById: actor.id,
          excludedAt: new Date(),
        },
      });

      await tx.notification.create({
        data: {
          userId: studentId,
          type: 'ASSESSMENT_EXCLUDED',
          eventKey: 'ASSESSMENT_EXCLUDED',
          dedupeKey: `excluded:${row.id}:${eventId}`,
          title: 'Cập nhật danh sách đánh giá',
          content: reason.trim(),
          targetPath: '/student',
          metadata: { termId, eventId },
        },
      });
      await this.audit(tx, actor.id, 'ASSESSMENT_EXCLUDED', row.id, { studentId, termId, reason: reason.trim(), eventId });
      return updated;
    });
  }

  async restoreExcluded(actor: WorkflowActor, studentId: string, termId: string) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException();
    const result = await this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (term.correctionOnly || term.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt hoặc chỉ mở để hiệu chỉnh');
      const row = await tx.assessmentHandoff.findUniqueOrThrow({ where: { studentId_termId: { studentId, termId } } });
      if (row.status !== 'EXCLUDED' || (!row.exclusionReason && !row.notSubmittedReason)) {
        throw new BadRequestException('Sinh viên không thuộc trường hợp loại trừ hoặc ghi nhận không nộp có thể khôi phục');
      }

      const previousType = row.exclusionReason ? 'ADMIN_EXCLUDED' : 'NOT_SUBMITTED';
      let restoreMessage = 'Bạn đã được khôi phục vào danh sách đánh giá học kỳ.';
      if (previousType === 'NOT_SUBMITTED') {
        if (!term.workflowEnabled || term.status !== 'ACTIVE' || await tx.assessmentPublication.count({where:{termId}})) {
          throw new BadRequestException('Không khôi phục ghi nhận không nộp sau công bố');
        }
        if (await tx.assessmentSubmission.count({where:{studentId,termId,status:{in:['SUBMITTED','RETURNED']}}})) {
          throw new ConflictException('Hồ sơ có lịch sử nộp, cần đối chiếu trước khi khôi phục');
        }
        const {deadline} = await this.deadlines.resolve(termId, studentId, 'SUBMISSION', tx);
        restoreMessage = 'Phiếu đã trở về trạng thái chưa nộp. ' + (new Date() <= deadline
          ? 'Hạn nộp ' + deadline.toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}) : 'Đã hết hạn. Cần được gia hạn để nộp.');
      }
      const previousReason = row.exclusionReason || row.notSubmittedReason;
      const eventId = randomUUID();
      const updated = await tx.assessmentHandoff.update({
        where: { id: row.id },
        data: {
          status: 'WORKING',
          exclusionReason: null,
          excludedById: null,
          excludedAt: null,
          notSubmittedReason: null,
        },
      });

      await tx.notification.create({
        data: {
          userId: studentId,
          type: 'ASSESSMENT_RESTORED',
          eventKey: 'ASSESSMENT_RESTORED',
          dedupeKey: `restored:${row.id}:${eventId}`,
          title: 'Khôi phục danh sách đánh giá',
          content: restoreMessage,
          targetPath: '/student/scores?termId='+termId,
          metadata: { termId, eventId, previousType },
        },
      });
      await this.audit(tx, actor.id, 'ASSESSMENT_RESTORED', row.id, { studentId, termId, eventId, previousType, previousReason });
      return updated;
    });
  }

  async publish(actor: WorkflowActor, termId: string) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException();
    const result = await this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (!term.workflowEnabled) throw new BadRequestException('Kỳ lịch sử chỉ được tra cứu');
      if (!['ACTIVE', 'REVIEWING'].includes(term.status)) throw new BadRequestException('Trạng thái kỳ không cho phép công bố');
      const conditions = await this.conditions(actor, termId, tx);
      if (!conditions.canPublish) throw new BadRequestException({ message: conditions.publishBlockers.join('; '), blockers: conditions.publishBlockers });
      const rows = await tx.assessmentHandoff.findMany({ where: { termId } });
      const rubricCache = new Map<string, any[]>();
      let published = 0;
      for (const row of rows.filter(r => r.status === 'SENT')) {
        const existing = await tx.assessmentPublication.findUnique({ where: { studentId_termId_revision: { studentId: row.studentId, termId, revision: row.revision } } });
        if (existing) continue;
        if (!row.snapshot) throw new BadRequestException('Thiếu bản kết quả Khoa');
        await tx.assessmentPublication.create({ data: { studentId: row.studentId, termId, rubricVersionId: row.rubricVersionId, revision: row.revision, snapshot: row.snapshot, publishedById: actor.id } });
        await tx.publicationCorrectionRequest.updateMany({ where: { handoffId: row.id, status: 'FACULTY_RESUBMITTED' }, data: { status: 'REPUBLISHED', resultingRevision: row.revision } });
        await tx.notification.create({ data: { userId: row.studentId, type: 'RESULT_PUBLISHED', eventKey: 'RESULT_PUBLISHED', dedupeKey: `publication:${row.studentId}:${termId}:${row.revision}`, title: term.correctionOnly ? 'Đã đính chính kết quả rèn luyện' : 'Đã công bố tạm kết quả rèn luyện', content: term.correctionOnly ? term.name + ' · Xem kết quả đã đính chính.' : `${term.name}: mở bảng điểm để xem kết quả và hạn phúc khảo hiện hành.`, targetPath: `/student/scores?termId=${encodeURIComponent(termId)}`, metadata: { termId, revision: row.revision } } });
        published++;
      }
      for (const row of rows.filter(r => r.status === 'EXCLUDED' && !!r.notSubmittedReason && !r.exclusionReason)) {
        const existing = await tx.assessmentPublication.findUnique({ where: { studentId_termId_revision: { studentId: row.studentId, termId, revision: row.revision } } });
        if (existing) continue;
        let zeroCategories = rubricCache.get(row.rubricVersionId);
        if (!zeroCategories) {
          const rv = await tx.rubricVersion.findUnique({
            where: { id: row.rubricVersionId },
            include: { categories: { orderBy: { position: 'asc' }, include: { criteria: { orderBy: { code: 'asc' } } } } },
          });
          zeroCategories = (rv?.categories ?? []).map(c => ({
            key: c.code,
            name: c.name,
            maxScore: c.maxScore,
            score: 0,
            criteria: c.criteria.map(cr => ({
              id: cr.id,
              code: cr.code,
              name: cr.name,
              maxScore: cr.maxScore,
              assessment: null,
            })),
          }));
          rubricCache.set(row.rubricVersionId, zeroCategories);
        }
        await tx.assessmentPublication.create({
          data: {
            studentId: row.studentId,
            termId,
            rubricVersionId: row.rubricVersionId,
            revision: row.revision,
            snapshot: {
              totalScore: 0,
              classification: 'Kém',
              notSubmitted: true,
              notSubmittedReason: row.notSubmittedReason,
              categories: zeroCategories,
            },
            publishedById: actor.id,
          },
        });
        await tx.notification.create({
          data: {
            userId: row.studentId,
            type: 'RESULT_PUBLISHED',
            eventKey: 'RESULT_PUBLISHED',
            dedupeKey: `publication:${row.studentId}:${termId}:${row.revision}`,
            title: 'Đã công bố kết quả rèn luyện (0 điểm — Không nộp phiếu)',
            content: `${term.name}: Ghi nhận không nộp phiếu (${row.notSubmittedReason}). Điểm rèn luyện: 0/100 (Xếp loại: Kém).`,
            targetPath: `/student/scores?termId=${encodeURIComponent(termId)}`,
            metadata: { termId, revision: row.revision, notSubmitted: true },
          },
        });
        published++;
      }
      await tx.term.update({ where: { id: termId }, data: { status: 'REVIEWING' } });
      await this.audit(tx, actor.id, 'PROVISIONAL_RESULTS_PUBLISHED', termId, { termId, count: published });
      return { published };
    }, { timeout: 30000 });
    this.realtime?.emit('PUBLICATION_UPDATED', { broadcastAll: true }, { termId, published: result.published });
    this.realtime?.emit('NOTIFICATION_CREATED', { broadcastAll: true }, { termId, published: result.published });
    return result;
  }

  async close(actor: WorkflowActor, termId: string, checkNow?: Date) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException();
    const result = await this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, termId);
      if (term.status === 'CLOSED') return term;
      const now = checkNow ?? new Date();
      const conditions = await this.conditions(actor, termId, tx, now);
      if (!conditions.canClose) throw new BadRequestException({ message: conditions.closeBlockers.join('; '), blockers: conditions.closeBlockers });
      if (term.status !== 'REVIEWING') throw new BadRequestException('Chỉ chốt sau công bố tạm');
      const rows = await tx.assessmentHandoff.findMany({ where: { termId } });
      const publications = await tx.assessmentPublication.findMany({ where: { termId } });
      if (!rows.length || rows.some(r => r.status !== 'EXCLUDED' && (r.status !== 'SENT' || !publications.some(p => p.studentId === r.studentId && p.revision === r.revision)))) throw new BadRequestException('Còn phiếu chưa công bố phiên bản mới nhất');
      if (await tx.appeal.count({ where: { termId, status: 'PENDING' } })) throw new BadRequestException('Còn đơn phúc khảo chưa giải quyết');
      await this.audit(tx, actor.id, 'TERM_FINALIZED', termId, { termId, status: 'CLOSED', correctionOnly: term.correctionOnly }, { status: term.status });
      const closedTerm = await tx.term.update({ where: { id: termId }, data: { status: 'CLOSED' } });
      if (tx.notification?.createMany && tx.user?.findMany) {
        const recipients = await tx.user.findMany({
          where: { isActive: true, role: { in: ['STAFF', 'STUDENT'] } },
          select: { id: true, role: true },
        });
        if (recipients.length) {
          await tx.notification.createMany({
            data: recipients.map(u => ({
              userId: u.id,
              type: 'TERM_CLOSED',
              eventKey: 'TERM_CLOSED',
              dedupeKey: `term-closed:${termId}:${u.id}`,
              title: `${term.name} đã chốt sổ`,
              content: 'Kỳ đánh giá đã chính thức chốt sổ và khóa chỉnh sửa.',
              targetPath: u.role === 'STAFF' ? `/officer?termId=${encodeURIComponent(termId)}` : `/student/scores?termId=${encodeURIComponent(termId)}`,
              metadata: { termId },
            })),
            skipDuplicates: true,
          });
        }
      }
      return closedTerm;
    });
  }

  async jobs(query: { termId?: string; status?: string; page: number; pageSize: number }) {
    const where: Prisma.AiProcessingJobWhereInput = { ...(query.termId ? { evidence: { termId: query.termId } } : {}), ...(query.status ? { status: query.status as any } : {}) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.aiProcessingJob.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize, select: {
        id: true, evidenceId: true, status: true, attempts: true, error: true, createdAt: true, startedAt: true, completedAt: true,
        evidence: { select: { termId: true, status: true, declaredActivityName: true, student: { select: { fullName: true, studentCode: true } } } },
        pipelineRuns: { orderBy: { attempt: 'desc' }, take: 1, select: { id: true, attempt: true, status: true, inputVersion: true, rubricVersionId: true, modelName: true, modelVersion: true, configVersion: true, error: true, startedAt: true, completedAt: true, steps: { select: { id: true, stepKey: true, status: true, error: true, startedAt: true, completedAt: true } } } },
      } }),
      this.prisma.aiProcessingJob.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize, updatedAt: new Date().toISOString() };
  }

  async retryJob(actor: WorkflowActor, id: string) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException();
    if (getAiMode() === 'OFF') throw new BadRequestException('AI đang tắt; không thể tạo lượt xử lý mới.');
    const job = await this.prisma.aiProcessingJob.findUniqueOrThrow({ where: { id }, include: { evidence: true } });
    return this.prisma.$transaction(async tx => {
      const term = await this.lock(tx, job.evidence.termId);
      const current = await tx.aiProcessingJob.findUniqueOrThrow({ where: { id }, include: { evidence: { include: { criterionAssessment: { include: { criterion: true } } } } } });
      if (!['FAILED', 'UNAVAILABLE'].includes(current.status)) throw new BadRequestException('Chỉ xử lý lại job thất bại hoặc chưa khả dụng');
      const ev = current.evidence;
      const rubricId = ev.criterionAssessment?.criterion.rubricVersionId;
      const submission = rubricId ? await tx.assessmentSubmission.findFirst({ where: { studentId: ev.studentId, termId: ev.termId, rubricVersionId: rubricId, status: 'SUBMITTED' } }) : null;
      const handoff = await tx.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId: ev.studentId, termId: ev.termId } } });
      if (await isCorrectionOnly(tx, term)) throw new BadRequestException('Kỳ đang ở chế độ Mở lại đính chính; không hỗ trợ xử lý lại job AI.');
      if (!['ACTIVE', 'REVIEWING'].includes(term.status) || !submission || ['SENT', 'EXCLUDED'].includes(handoff?.status ?? '') || !['PROCESSING', 'NEEDS_HUMAN_REVIEW', 'PLAUSIBLE', 'VERIFIED'].includes(ev.status)) throw new BadRequestException('Minh chứng đã có quyết định, chưa nộp hoặc phiếu đã khóa');
      if (await tx.aiProcessingJob.count({ where: { evidenceId: ev.id, status: { in: ['QUEUED', 'PROCESSING'] } } })) throw new BadRequestException('Minh chứng đang có lượt xử lý');
      const result = await tx.aiProcessingJob.create({ data: { evidenceId: ev.id } });
      if (isAiAssistActive()) await tx.evidence.update({ where: { id: ev.id }, data: { status: 'PROCESSING' } });
      await this.audit(tx, actor.id, 'AI_JOB_RETRIED', result.id, { studentId: ev.studentId, termId: ev.termId, previousJobId: id });
      return result;
    });
  }

  async audit(
    tx: Prisma.TransactionClient,
    userId: string,
    action: string,
    entityId: string,
    newValue: Prisma.InputJsonValue,
    oldValue?: Prisma.InputJsonValue,
  ) {
    await tx.auditLog.create({
      data: {
        userId,
        action,
        entityType: 'AssessmentWorkflow',
        entityId,
        newValue,
        ...(oldValue !== undefined ? { oldValue } : {}),
      },
    });
  }
}
