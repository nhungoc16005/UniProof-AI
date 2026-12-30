import { supplementLimit } from '../evaluation-workflow/evaluation-policy';
import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, Optional } from '@nestjs/common';
import { RealtimeService } from '../realtime/realtime.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { WorkflowService } from '../evaluation-workflow/workflow.service';
import { ReviewDecisionDto, VerificationSourceDto } from './dto/review.dto';
import { EvidenceStatus, ReviewDecision, Role, TermStatus } from '@prisma/client';
import { recomputeAndSaveActivityCriterion, isActivitySupportedCriterion } from '../activities/activity-aggregator';
import { syncEvidenceBackedCriterion } from '../criteria/evidence-criterion-sync';
import { getAiMode } from '../evidence/ai-mode';
import { isCorrectionOnly } from '../evaluation-workflow/workflow-lock.helper';
import {
  evaluateQuickApproveEvidence,
  QUICK_APPROVE_MIN_CONFIDENCE,
  QUICK_APPROVE_REASON,
} from './quick-approve.policy';

@Injectable()
export class ReviewsService {
  constructor(
    private prisma: PrismaService,
    private workflow: WorkflowService,
    @Optional() private readonly realtime?: RealtimeService,
  ) { }

  // ==========================================
  // REVIEW QUEUE (OFFICER)
  // ==========================================
  async getQueue(
    officer: any,
    params: {
      status?: string;
      termId?: string;
      classId?: string;
      search?: string;
      sortOrder?: 'asc' | 'desc';
      page?: number;
      pageSize?: number;
    },
  ) {
    const { status, termId, classId, search, sortOrder = 'asc', page = 1, pageSize = 20 } = params;
    const skip = (page - 1) * pageSize;

    if (officer.role === Role.STAFF && !officer.facultyId) {
      throw new ForbiddenException('Tài khoản cán bộ chưa được gán Khoa phụ trách');
    }

    const baseWhere: any = { AND: [await this.workflow.evidenceScope(officer, termId, classId)] };
    if (termId) baseWhere.termId = termId;
    if (search) {
      baseWhere.OR = [
        { declaredActivityName: { contains: search, mode: 'insensitive' } },
        { student: { fullName: { contains: search, mode: 'insensitive' } } },
        { student: { studentCode: { contains: search, mode: 'insensitive' } } },
      ];
    }

    if (termId && !status) {
      baseWhere.AND.push({ OR: [
        { term: { workflowEnabled: false } },
        { student: {
          selfAssessmentSubmissions: { some: { termId, status: 'SUBMITTED' } },
          assessmentHandoffs: { some: { termId, status: { in: ['WORKING','RETURNED'] } } },
        } },
      ] });
    }
    const where: any = { ...baseWhere };

    if (status && status !== 'ALL') {
      where.status = status as EvidenceStatus;
    } else if (!status) {
      // Mặc định lấy các hồ sơ cần xử lý nếu không chỉ định
      where.status = {
        in: [
          EvidenceStatus.NEEDS_HUMAN_REVIEW,
          EvidenceStatus.PROCESSING,
          EvidenceStatus.PLAUSIBLE,
          EvidenceStatus.VERIFIED,
          EvidenceStatus.NEEDS_SUPPLEMENT,
          EvidenceStatus.APPEALING,
          EvidenceStatus.INVALID,
        ],
      };
    }
    // Nếu status === 'ALL', không lọc theo status (lấy tất cả bao gồm APPROVED)

    const [items, total, groupedCounts] = await Promise.all([
      this.prisma.evidence.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { submittedAt: sortOrder }, // FIFO mặc định (hồ sơ nộp trước duyệt trước)
        include: {
          student: {
            select: {
              id: true,
              fullName: true,
              studentCode: true,
              class: { select: { id: true, code: true, name: true } },
            },
          },
          term: { select: { id: true, code: true, name: true, status: true } },
          activity: { select: { id: true, name: true } },
          lockedBy: { select: { id: true, fullName: true } },
          anomalyFlags: {
            select: { id: true, flagType: true, severity: true, description: true },
          },
          aiProcessingJobs: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: {
              status: true,
              pipelineRuns: {
                take: 1,
                orderBy: { startedAt: 'desc' },
                select: { status: true, output: true },
              },
            },
          },
        },
      }),
      this.prisma.evidence.count({ where }),
      this.prisma.evidence.groupBy({
        by: ['status'],
        where: baseWhere,
        _count: { _all: true },
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    let totalAll = 0;
    for (const row of groupedCounts) {
      statusCounts[row.status] = row._count._all;
      totalAll += row._count._all;
    }
    statusCounts.ALL = totalAll;

    return { items, total, page, pageSize, meta: { counts: statusCounts } };
  }

  // ==========================================
  // CLAIM LOCK (Chống xung đột 2 cán bộ duyệt trùng)
  // ==========================================
  async claimEvidence(evidenceId: string, officer: any) {
    const evidence = await this.prisma.evidence.findUnique({
      where: { id: evidenceId },
      include: {
        lockedBy: true,
        student: { select: { class: { select: { facultyId: true } } } },
        criterionAssessment: { select: { criterionId: true } },
      },
    });

    if (!evidence) throw new NotFoundException('Không tìm thấy hồ sơ minh chứng');
    await this.workflow.scope(officer, evidence.studentId, evidence.termId);

    const now = new Date();
    const LOCK_TIMEOUT_MS = 15 * 60 * 1000; // 15 phút

    // Nếu hồ sơ đang bị cán bộ khác khóa và chưa hết hạn 15 phút
    if (
      evidence.lockedById &&
      evidence.lockedById !== officer.id &&
      evidence.lockedAt &&
      now.getTime() - new Date(evidence.lockedAt).getTime() < LOCK_TIMEOUT_MS
    ) {
      throw new ConflictException({
        code: 'EVIDENCE_LOCKED',
        message: `Hồ sơ đang được Cán bộ [${evidence.lockedBy?.fullName || 'khác'}] xử lý. Vui lòng chọn hồ sơ khác.`,
        lockedBy: evidence.lockedBy?.fullName,
        lockedAt: evidence.lockedAt,
      });
    }

    const claimed = await this.workflow.edit(officer, evidence.studentId, evidence.termId, tx => tx.evidence.updateMany({
      where: { id: evidenceId, OR: [{ lockedById: null }, { lockedById: officer.id }, { lockedAt: { lt: new Date(now.getTime() - LOCK_TIMEOUT_MS) } }] },
      data: { lockedById: officer.id, lockedAt: now },
    }), undefined, evidence.criterionAssessment?.criterionId ?? undefined);
    if (!claimed.count) throw new ConflictException('Hồ sơ vừa được cán bộ khác nhận xử lý');
    return this.prisma.evidence.findUniqueOrThrow({ where: { id: evidenceId }, include: { lockedBy: { select: { id: true, fullName: true } } } });
  }

  // ==========================================
  // RELEASE LOCK
  // ==========================================
  async releaseEvidence(evidenceId: string, officer: any) {
    const evidence = await this.prisma.evidence.findUnique({ where: { id: evidenceId }, include: { student: { select: { class: { select: { facultyId: true } } } } } });
    if (!evidence) throw new NotFoundException('Không tìm thấy hồ sơ');
    await this.workflow.scope(officer, evidence.studentId, evidence.termId);

    // Chỉ người đang giữ khóa hoặc ADMIN được mở khóa.
    if (officer.role !== Role.ADMIN && evidence.lockedById && evidence.lockedById !== officer.id) {
      throw new ForbiddenException('Bạn không phải người đang giữ khóa hồ sơ này');
    }

    return this.prisma.evidence.update({
      where: { id: evidenceId },
      data: {
        lockedById: null,
        lockedAt: null,
      },
    });
  }

  // ==========================================
  // REVIEW DECISION (APPROVE / REJECT / MODIFY / SUPPLEMENT)
  // ==========================================
  async submitDecision(evidenceId: string, officer: any, dto: ReviewDecisionDto) {
    const evidence = await this.prisma.evidence.findUnique({
      where: { id: evidenceId },
      include: { term: true, student: true, criterionAssessment: { select: { criterionId: true } } },
    });

    if (!evidence) throw new NotFoundException('Không tìm thấy hồ sơ minh chứng');
    await this.workflow.scope(officer, evidence.studentId, evidence.termId);
    if (evidence.term.status === TermStatus.CLOSED) {
      throw new BadRequestException('Kỳ học đã chốt sổ điểm, không thể thay đổi kết quả đánh giá');
    }
    const versionedRubric = await this.prisma.rubricVersion.findFirst({ where: { termId: evidence.termId, status: 'PUBLISHED' }, select: { id: true } });
    if (dto.action === ReviewDecision.SCORE_ADJUSTED || dto.approvedPoints != null) {
      throw new BadRequestException('Minh chứng chỉ được xác minh tại đây; điểm chính thức phải được chốt ở tiêu chí trong phiếu đánh giá sinh viên.');
    }

    const targetCriterionId = dto.criterionId || evidence.criterionAssessment?.criterionId || undefined;
    const updatedEvidence = await this.workflow.edit(officer, evidence.studentId, evidence.termId, async (tx) => {
      const current = await tx.evidence.findUniqueOrThrow({ where: { id: evidenceId } });
      if (current.lockedById && current.lockedById !== officer.id && current.lockedAt && Date.now() - current.lockedAt.getTime() < 15 * 60 * 1000) throw new ConflictException('Hồ sơ đang được cán bộ khác xử lý');
      if (dto.expectedVersion !== undefined && current.version !== dto.expectedVersion) throw new ConflictException('Minh chứng đã thay đổi từ lúc mở trang; hãy tải lại trước khi quyết định');
      if (current.version !== evidence.version || current.status !== evidence.status) throw new ConflictException('Minh chứng đã thay đổi, hãy tải lại');
      if (['APPROVED', 'REJECTED', 'WITHDRAWN', 'DRAFT'].includes(current.status)) throw new BadRequestException('Minh chứng đã có quyết định hoặc chưa nộp; không được quyết định lặp');
      if (!dto.comment?.trim()) throw new BadRequestException('Cần ghi lý do quyết định');
      if (dto.action === ReviewDecision.APPROVED) {
        const flags = tx.anomalyFlag
          ? await tx.anomalyFlag.findMany({
              where: { evidenceId },
              select: { flagType: true, severity: true, description: true },
            })
          : [];
        const hasSevereFlag =
          current.status === EvidenceStatus.INVALID ||
          flags.some(
            (f) =>
              f.flagType === 'DUPLICATE' ||
              f.severity === 'HIGH' ||
              (typeof f.description === 'string' && f.description.includes('[AI_CRITERION_MISMATCH]')),
          );
        const trimmedComment = dto.comment.trim();
        if (hasSevereFlag && (trimmedComment === 'Đã đối chiếu khớp minh chứng hợp lệ.' || trimmedComment.length < 10)) {
          throw new BadRequestException(
            'Minh chứng đang có cảnh báo nghiêm trọng (trùng lặp/lệch tiêu chí/không hợp lệ); cần ghi rõ lý do giải trình tối thiểu 10 ký tự khi phê duyệt',
          );
        }
      }
      if (dto.action === 'REJECTED' && !dto.rejectBasis?.trim()) throw new BadRequestException('Cần ghi căn cứ từ chối');
      if (dto.action === 'SUPPLEMENT_REQUESTED' && !dto.missingItem?.trim()) throw new BadRequestException('Cần ghi nội dung phải bổ sung');
      if (versionedRubric) {
        const submitted = await tx.assessmentSubmission.count({ where: { studentId: evidence.studentId, termId: evidence.termId, status: 'SUBMITTED' } });
        if (!submitted || ['DRAFT', 'WITHDRAWN'].includes(current.status)) throw new BadRequestException('Minh chứng chưa được nộp để xét duyệt');
      }
      let newEvidenceStatus: EvidenceStatus = EvidenceStatus.NEEDS_HUMAN_REVIEW;

      if (dto.action === ReviewDecision.APPROVED) {
        newEvidenceStatus = EvidenceStatus.APPROVED;
      } else if (dto.action === ReviewDecision.REJECTED) {
        newEvidenceStatus = EvidenceStatus.REJECTED;
      } else if (dto.action === ReviewDecision.SUPPLEMENT_REQUESTED) {
        newEvidenceStatus = EvidenceStatus.NEEDS_SUPPLEMENT;
      }

      // 1. Tạo bản ghi Review
      const review = await tx.review.create({
        data: {
          evidenceId,
          reviewerId: officer.id,
          decision: dto.action,
          criterionId: dto.criterionId || null,
          finalScore: null,
          rejectBasis: dto.rejectBasis || null,
          reason: dto.comment,
        },
      });

      await tx.supplementRequest.updateMany({ where: { evidenceId, resolvedAt: null }, data: { resolvedAt: new Date() } });
      // 2. Nếu yêu cầu bổ sung -> Tạo SupplementRequest
      if (dto.action === ReviewDecision.SUPPLEMENT_REQUESTED) {
        const reviewLimit = (await this.workflow.effectiveReviewOrAppeal(evidence.studentId, evidence.termId, 'REVIEW', tx)).deadline;
        const deadline = dto.supplementDeadline ? new Date(dto.supplementDeadline) : null;
        if (supplementLimit(reviewLimit, deadline) <= new Date() || (deadline && deadline > reviewLimit)) {
          throw new BadRequestException('Hạn bổ sung phải sau hiện tại và không vượt hạn chấm hiệu lực');
        }
        await tx.supplementRequest.create({
          data: {
            evidenceId,
            reviewId: review.id,
            missingItem: dto.missingItem || dto.comment,
            deadline,
          },
        });
      }

      // 3. Cập nhật Evidence & giải phóng Lock. Xác minh minh chứng không ghi điểm.
      if (dto.action === ReviewDecision.APPROVED) {
        await this.markParticipationVerifiedOnApprove(tx, evidenceId);
      }
      const updatedEvidence = await tx.evidence.update({
        where: { id: evidenceId },
        data: {
          status: newEvidenceStatus,
          version: { increment: 1 },
          lockedById: null,
          lockedAt: null,
        },
        include: {
          reviews: {
            include: {
              reviewer: {
                select: {
                  id: true,
                  fullName: true,
                  role: true,
                },
              },
              criterion: true,
            },
          },
          supplementRequests: true,
        },
      });

      // Any changed evidence invalidates the linked criterion calculation or triggers aggregator.
      if (evidence.criterionAssessmentId) {
        const linkedAssessment = await tx.criterionAssessment.findUnique({
          where: { id: evidence.criterionAssessmentId },
          select: { status: true, criterionId: true, criterion: { select: { code: true, scoringConfig: true } } },
        });
        if (linkedAssessment?.criterion && isActivitySupportedCriterion(linkedAssessment.criterion)) {
          if (linkedAssessment.status === 'FINALIZED' && !await tx.assessmentPublication.count({ where: { studentId: evidence.studentId, termId: evidence.termId } })) {
            throw new BadRequestException('Khoa cần mở lại mục trước khi sửa minh chứng');
          }
          await recomputeAndSaveActivityCriterion(
            tx,
            { studentId: evidence.studentId, termId: evidence.termId, criterionId: linkedAssessment.criterionId },
            'Dữ liệu được cập nhật tự động sau khi minh chứng có quyết định xét duyệt.'
          );
        } else if (
          !(await syncEvidenceBackedCriterion(tx, {
            studentId: evidence.studentId,
            termId: evidence.termId,
            criterionAssessmentId: evidence.criterionAssessmentId,
            note: 'Dữ liệu được cập nhật tự động sau khi minh chứng có quyết định xét duyệt.',
          }))
        ) {
          await tx.criterionAssessment.update({
            where: { id: evidence.criterionAssessmentId },
            data: { status: 'NEEDS_VERIFICATION', suggestedScore: null, suggestionReason: null, officialScore: null, officialReason: null, finalizedAt: null, finalReviewerId: null },
          });
        }
      }
      await tx.auditLog.create({
        data: {
          userId: officer.id,
          action: `EVIDENCE_${dto.action}`,
          entityType: 'Evidence',
          entityId: evidenceId,
          oldValue: { status: evidence.status },
          newValue: { status: newEvidenceStatus, criterionId: dto.criterionId || null, finalScore: null, reason: dto.comment || null },
        }
      });

      // 5. Tự động gửi thông báo cho Sinh viên
      await tx.notification.create({
        data: {
          userId: evidence.studentId,
          relatedEvidenceId: evidenceId,
          type: dto.action === ReviewDecision.SUPPLEMENT_REQUESTED ? 'SUPPLEMENT_REQUIRED' : 'EVIDENCE_REVIEWED',
          eventKey: dto.action === ReviewDecision.SUPPLEMENT_REQUESTED ? 'SUPPLEMENT_REQUIRED' : 'EVIDENCE_REVIEWED',
          dedupeKey: `evidence-review:${evidenceId}:${updatedEvidence.version}:${dto.action}`,
          title: `Hồ sơ "${evidence.declaredActivityName}" đã có kết quả`,
          content: `Cán bộ ${officer.fullName} đã xử lý hồ sơ của bạn với kết quả: ${dto.action}. Ghi chú: ${dto.comment}`,
          targetPath: dto.action === ReviewDecision.SUPPLEMENT_REQUESTED ? `/student/evidence/${evidenceId}/supplement` : `/student/evidence/${evidenceId}`,
          metadata: { evidenceId, termId: evidence.termId, action: dto.action },
        },
      });

      return updatedEvidence;
    }, 'review', targetCriterionId);
    this.realtime?.emit('REVIEW_COMPLETED', { userIds: [evidence.studentId], facultyIds: officer.facultyId ? [officer.facultyId] : undefined, roles: ['ADMIN'] }, { evidenceId, termId: evidence.termId, action: dto.action });
    this.realtime?.emit('NOTIFICATION_CREATED', { userIds: [evidence.studentId] }, { evidenceId, termId: evidence.termId });
    return updatedEvidence;
  }

  async previewQuickApproveQueue(
    officer: any,
    params: { termId?: string; classId?: string; limit?: number },
  ) {
    const aiMode = getAiMode();
    if (aiMode === 'OFF') {
      throw new BadRequestException('AI đang ở chế độ OFF; không thể dùng Duyệt nhanh theo ngoại lệ.');
    }
    const { termId, classId } = params;
    const limit = Math.min(100, Math.max(1, Number(params.limit || 100)));
    const scopeWhere = await this.workflow.evidenceScope(officer, termId, classId);
    const term = termId
      ? await this.prisma.term.findUnique({ where: { id: termId }, select: { id: true, status: true, workflowEnabled: true } })
      : null;
    if (term && (term.status === TermStatus.CLOSED || await isCorrectionOnly(this.prisma, term))) {
      throw new BadRequestException('Kỳ đã chốt sổ hoặc đang ở chế độ Mở lại đính chính; không thể dùng Duyệt nhanh hàng đợi.');
    }

    const where: any = {
      AND: [
        scopeWhere,
        { status: { in: [EvidenceStatus.NEEDS_HUMAN_REVIEW, EvidenceStatus.VERIFIED] } },
        ...(term?.workflowEnabled
          ? [
              {
                student: {
                  selfAssessmentSubmissions: { some: { termId, status: 'SUBMITTED' } },
                  assessmentHandoffs: { some: { termId, status: { in: ['WORKING', 'RETURNED'] } } },
                },
              },
            ]
          : []),
      ],
    };

    const candidates = await this.prisma.evidence.findMany({
      where,
      take: limit,
      orderBy: { submittedAt: 'asc' },
      include: {
        student: { select: { id: true, fullName: true, studentCode: true, class: { select: { id: true, code: true, name: true } } } },
        criterionAssessment: { select: { criterionId: true, criterion: { select: { code: true, name: true } } } },
        anomalyFlags: { select: { id: true, flagType: true, severity: true, description: true } },
        aiProcessingJobs: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: {
            status: true,
            pipelineRuns: { take: 1, orderBy: { startedAt: 'desc' }, select: { status: true, output: true } },
          },
        },
      },
    });

    const studentIds = [...new Set(candidates.map((c) => c.studentId))];
    const pendingAppeals =
      termId && studentIds.length
        ? await this.prisma.appeal.findMany({
            where: { termId, studentId: { in: studentIds }, status: 'PENDING' },
            select: { studentId: true, evidenceId: true, criterionAssessment: { select: { criterionId: true } } },
          })
        : [];

    const reviewWindowMap =
      termId && studentIds.length && typeof this.workflow?.reviewWindows === 'function'
        ? await this.workflow.reviewWindows(this.prisma, termId, studentIds)
        : new Map<string, { reason: string | null }>();

    const eligible: any[] = [];
    const skipped: any[] = [];
    for (const ev of candidates) {
      const svAppeals = pendingAppeals.filter((a) => a.studentId === ev.studentId);
      const appealCritIds = new Set(svAppeals.map((a) => a.criterionAssessment?.criterionId).filter(Boolean) as string[]);
      const appealEvIds = new Set(svAppeals.map((a) => a.evidenceId).filter(Boolean) as string[]);
      const windowInfo = reviewWindowMap.get(ev.studentId);
      const check = windowInfo?.reason
        ? { eligible: false, confidence: null, reason: windowInfo.reason }
        : evaluateQuickApproveEvidence(ev, officer.id, appealCritIds, appealEvIds);
      const item = {
        id: ev.id,
        declaredActivityName: ev.declaredActivityName,
        status: ev.status,
        student: ev.student,
        criterionCode: ev.criterionAssessment?.criterion?.code ?? null,
        criterionName: ev.criterionAssessment?.criterion?.name ?? null,
        confidence: check.confidence,
        reason: check.reason,
      };
      if (check.eligible) eligible.push(item);
      else skipped.push(item);
    }

    return {
      aiMode,
      minConfidence: QUICK_APPROVE_MIN_CONFIDENCE,
      totalScanned: candidates.length,
      eligibleCount: eligible.length,
      skippedCount: skipped.length,
      eligible,
      skipped,
    };
  }

  async executeQuickApproveQueue(
    officer: any,
    body: { termId?: string; classId?: string; evidenceIds?: string[] },
  ) {
    const aiMode = getAiMode();
    if (aiMode === 'OFF') {
      throw new BadRequestException('AI đang ở chế độ OFF; không thể dùng Duyệt nhanh theo ngoại lệ.');
    }
    let targetIds = Array.isArray(body.evidenceIds) ? [...new Set(body.evidenceIds)].slice(0, 100) : [];
    if (targetIds.length === 0) {
      const preview = await this.previewQuickApproveQueue(officer, { termId: body.termId, classId: body.classId, limit: 100 });
      targetIds = preview.eligible.map((x) => x.id);
    }

    const approvedIds: string[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];

    for (const evidenceId of targetIds) {
      try {
        const ev = await this.prisma.evidence.findUnique({
          where: { id: evidenceId },
          include: {
            term: true,
            criterionAssessment: { select: { criterionId: true, criterion: { select: { code: true, scoringConfig: true } } } },
            anomalyFlags: { select: { flagType: true, severity: true, description: true } },
            aiProcessingJobs: {
              take: 1,
              orderBy: { createdAt: 'desc' },
              select: { status: true, pipelineRuns: { take: 1, orderBy: { startedAt: 'desc' }, select: { status: true, output: true } } },
            },
          },
        });
        if (!ev) {
          skipped.push({ id: evidenceId, reason: 'Không tìm thấy minh chứng' });
          continue;
        }
        await this.workflow.scope(officer, ev.studentId, ev.termId);
        if (ev.term.status === TermStatus.CLOSED || await isCorrectionOnly(this.prisma, ev.term)) {
          skipped.push({ id: evidenceId, reason: 'Kỳ học đã chốt sổ hoặc đang mở lại đính chính' });
          continue;
        }

        const pendingAppeals = await this.prisma.appeal.findMany({
          where: { termId: ev.termId, studentId: ev.studentId, status: 'PENDING' },
          select: { evidenceId: true, criterionAssessment: { select: { criterionId: true } } },
        });
        const appealCritIds = new Set(pendingAppeals.map((a) => a.criterionAssessment?.criterionId).filter(Boolean) as string[]);
        const appealEvIds = new Set(pendingAppeals.map((a) => a.evidenceId).filter(Boolean) as string[]);
        const check = evaluateQuickApproveEvidence(ev, officer.id, appealCritIds, appealEvIds);
        if (!check.eligible) {
          skipped.push({ id: evidenceId, reason: check.reason });
          continue;
        }

        const targetCriterionId = ev.criterionAssessment?.criterionId || undefined;
        await this.workflow.edit(officer, ev.studentId, ev.termId, async (tx) => {
          const current = await tx.evidence.findUniqueOrThrow({ where: { id: evidenceId } });
          if (!['NEEDS_HUMAN_REVIEW', 'VERIFIED'].includes(current.status)) {
            throw new ConflictException('Trạng thái minh chứng đã thay đổi');
          }
          if (current.lockedById && current.lockedById !== officer.id && current.lockedAt && Date.now() - current.lockedAt.getTime() < 15 * 60 * 1000) {
            throw new ConflictException('Hồ sơ đang được cán bộ khác khóa xử lý');
          }
          await tx.review.create({
            data: {
              evidenceId,
              reviewerId: officer.id,
              decision: ReviewDecision.APPROVED,
              criterionId: targetCriterionId || null,
              finalScore: null,
              rejectBasis: null,
              reason: QUICK_APPROVE_REASON,
            },
          });
          await tx.supplementRequest.updateMany({ where: { evidenceId, resolvedAt: null }, data: { resolvedAt: new Date() } });
          await this.markParticipationVerifiedOnApprove(tx, evidenceId);
          const updated = await tx.evidence.update({
            where: { id: evidenceId },
            data: { status: EvidenceStatus.APPROVED, version: { increment: 1 }, lockedById: null, lockedAt: null },
          });
          if (ev.criterionAssessmentId) {
            const linked = await tx.criterionAssessment.findUnique({
              where: { id: ev.criterionAssessmentId },
              select: { status: true, criterionId: true, criterion: { select: { code: true, scoringConfig: true } } },
            });
            if (linked?.criterion && isActivitySupportedCriterion(linked.criterion)) {
              if (linked.status === 'FINALIZED' && !(await tx.assessmentPublication.count({ where: { studentId: ev.studentId, termId: ev.termId } }))) {
                throw new BadRequestException('Khoa cần mở lại mục trước khi sửa minh chứng');
              }
              await recomputeAndSaveActivityCriterion(
                tx,
                { studentId: ev.studentId, termId: ev.termId, criterionId: linked.criterionId },
                QUICK_APPROVE_REASON,
              );
            } else if (
              !(await syncEvidenceBackedCriterion(tx, {
                studentId: ev.studentId,
                termId: ev.termId,
                criterionAssessmentId: ev.criterionAssessmentId,
                note: QUICK_APPROVE_REASON,
              }))
            ) {
              await tx.criterionAssessment.update({
                where: { id: ev.criterionAssessmentId },
                data: { status: 'NEEDS_VERIFICATION', suggestedScore: null, suggestionReason: null, officialScore: null, officialReason: null, finalizedAt: null, finalReviewerId: null },
              });
            }
          }
          await tx.auditLog.create({
            data: {
              userId: officer.id,
              action: 'EVIDENCE_QUICK_APPROVE',
              entityType: 'Evidence',
              entityId: evidenceId,
              oldValue: { status: ev.status },
              newValue: { status: EvidenceStatus.APPROVED, tag: 'QUICK_APPROVE', confidence: check.confidence },
            },
          });
          await tx.notification.create({
            data: {
              userId: ev.studentId,
              relatedEvidenceId: evidenceId,
              type: 'EVIDENCE_REVIEWED',
              eventKey: 'EVIDENCE_REVIEWED',
              dedupeKey: `evidence-quick-review:${evidenceId}:${updated.version}`,
              title: `Hồ sơ "${ev.declaredActivityName}" đã được duyệt`,
              content: `Cán bộ ${officer.fullName} đã duyệt minh chứng của bạn. Ghi chú: ${QUICK_APPROVE_REASON}`,
              targetPath: `/student/evidence/${evidenceId}`,
              metadata: { evidenceId, termId: ev.termId, action: ReviewDecision.APPROVED, tag: 'QUICK_APPROVE' },
            },
          });
        }, 'review', targetCriterionId);

        approvedIds.push(evidenceId);
      } catch (err: any) {
        skipped.push({ id: evidenceId, reason: err?.message || 'Không thể duyệt nhanh hồ sơ này' });
      }
    }

    if (approvedIds.length > 0) {
      this.realtime?.emit('REVIEW_COMPLETED', { facultyIds: officer.facultyId ? [officer.facultyId] : undefined, roles: ['ADMIN'] }, { approvedCount: approvedIds.length });
      this.realtime?.emit('NOTIFICATION_CREATED', { roles: ['STUDENT'] }, { approvedCount: approvedIds.length });
    }

    return {
      approvedCount: approvedIds.length,
      skippedCount: skipped.length,
      approvedIds,
      skipped,
    };
  }

  private async markParticipationVerifiedOnApprove(tx: any, evidenceId: string) {
    if (!tx.verificationResult?.findFirst) return;
    const latest = await tx.verificationResult.findFirst({
      where: { evidenceId },
      orderBy: { verifiedAt: 'desc' },
    });
    if (latest && tx.verificationResult.update) {
      await tx.verificationResult.update({
        where: { id: latest.id },
        data: {
          studentParticipationVerified: true,
          status: 'VERIFIED',
        },
      });
    } else if (tx.verificationResult.create) {
      await tx.verificationResult.create({
        data: {
          evidenceId,
          verificationLevel: 2,
          status: 'VERIFIED',
          activityExistsVerified: true,
          studentParticipationVerified: true,
          sourceDescription: 'Cán bộ Khoa đã kiểm tra minh chứng và xác nhận sinh viên có tham gia.',
        },
      });
    }
  }

  async addSource(evidenceId: string, officer: any, dto: VerificationSourceDto) {
    const evidence = await this.prisma.evidence.findUniqueOrThrow({ where: { id: evidenceId } });
    return this.workflow.edit(officer, evidence.studentId, evidence.termId, async tx => {
      const current = await tx.evidence.findUniqueOrThrow({ where: { id: evidenceId } });
      if (['APPROVED', 'REJECTED', 'WITHDRAWN', 'DRAFT'].includes(current.status)) throw new BadRequestException('Chỉ bổ sung nguồn khi minh chứng đang xét duyệt');
      if (current.lockedById && current.lockedById !== officer.id && current.lockedAt && Date.now() - current.lockedAt.getTime() < 15 * 60 * 1000) throw new ConflictException('Hồ sơ đang được cán bộ khác xử lý');
      if (dto.level === 4 && dto.confirmedStudent) throw new BadRequestException('Nguồn cấp 4 chưa xác nhận cá nhân tham gia');
      const record = await tx.verificationResult.create({ data: { evidenceId, verificationLevel: dto.level, status: dto.confirmedActivity && dto.confirmedStudent ? 'VERIFIED' : 'PLAUSIBLE', activityExistsVerified: dto.confirmedActivity, studentParticipationVerified: dto.confirmedStudent, sourceDescription: [dto.sourceName.trim(), dto.sourceUrl?.trim(), dto.note.trim()].filter(Boolean).join('\n') } });
      await tx.evidence.update({
        where: { id: evidenceId },
        data: {
          version: { increment: 1 },
          ...(current.status === EvidenceStatus.PROCESSING ? { status: EvidenceStatus.NEEDS_HUMAN_REVIEW } : {}),
        },
      });
      await tx.aiProcessingJob.updateMany({ where: { evidenceId, status: { in: ['QUEUED', 'PROCESSING'] } }, data: { status: 'CANCELLED', error: 'Cán bộ đã bổ sung căn cứ xác minh', completedAt: new Date() } });
      await tx.auditLog.create({ data: { userId: officer.id, action: 'VERIFICATION_SOURCE_ADDED', entityType: 'Evidence', entityId: evidenceId, newValue: { sourceId: record.id, level: dto.level, sourceName: dto.sourceName, sourceUrl: dto.sourceUrl ?? null, note: dto.note } } });
      return record;
    });
  }
}
