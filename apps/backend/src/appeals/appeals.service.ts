import { appealBlocker } from '../evaluation-workflow/evaluation-policy';
import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { RealtimeService } from '../realtime/realtime.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { CreateAppealDto, ResolveAppealDto } from './dto/appeal.dto';
import { AppealStatus, DeadlineExtensionType, EvidenceStatus, Role } from '@prisma/client';
import { WorkflowService } from '../evaluation-workflow/workflow.service';
import { DeadlineExtensionsService } from '../deadline-extensions/deadline-extensions.service';

function appealStage(status: AppealStatus, republished: boolean, sent: boolean, graded: boolean) {
  if (status !== 'ACCEPTED') return status;
  return republished ? 'REPUBLISHED' : sent ? 'SENT' : graded ? 'GRADED' : 'REGRADING';
}

function decodeAttachments(input: CreateAppealDto['attachments']) {
  let total = 0;
  return (input ?? []).map(({ name, mime, base64 }) => {
    const bytes = Buffer.from(base64, 'base64');
    total += bytes.length;
    if (total > 8 * 1024 * 1024) throw new BadRequestException('Tổng dung lượng vượt 8 MiB');
    const hex = bytes.subarray(0, 8).toString('hex');
    const valid =
      (mime === 'image/png' &&
        /\.png$/i.test(name) &&
        hex === '89504e470d0a1a0a' &&
        bytes.toString('ascii', 12, 16) === 'IHDR' &&
        bytes.subarray(-8).toString('hex') === '49454e44ae426082') ||
      (mime === 'image/jpeg' &&
        /\.jpe?g$/i.test(name) &&
        hex.startsWith('ffd8ff') &&
        bytes.subarray(-2).toString('hex') === 'ffd9') ||
      (mime === 'application/pdf' &&
        /\.pdf$/i.test(name) &&
        bytes.subarray(0, 5).toString() === '%PDF-' &&
        bytes.subarray(-1024).toString().trimEnd().endsWith('%%EOF'));
    if (!valid || /[\/\\\x00-\x1f\x7f\u202a-\u202e]/.test(name) || bytes.toString('base64') !== base64)
      throw new BadRequestException('Tên, định dạng hoặc nội dung tệp không hợp lệ');
    return { name, mime, size: bytes.length, bytes };
  });
}

@Injectable()
export class AppealsService {
  constructor(
    private prisma: PrismaService,
    private workflow: WorkflowService,
    private deadlines: DeadlineExtensionsService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async attachment(actor: { id: string; role: Role; facultyId?: string }, id: string, fileId: string) {
    const appeal = await this.prisma.appeal.findUnique({
      where: { id },
      select: { studentId: true, termId: true },
    });
    if (!appeal?.termId) throw new NotFoundException();
    await this.workflow.scope(actor, appeal.studentId, appeal.termId);
    const file = await this.prisma.appealAttachment.findFirst({ where: { id: fileId, appealId: id } });
    if (!file) throw new NotFoundException();
    return file;
  }

  async findAll(
    user: any,
    params: {
      appealId?: string;
      q?: string;
      classCode?: string;
      termId?: string;
      classId?: string;
      status?: AppealStatus;
      page?: number;
      pageSize?: number;
    },
  ) {
    if (user.role === Role.STAFF && !user.facultyId) throw new ForbiddenException('Chưa được phân công Khoa');
    const { termId, classId, status, page = 1, pageSize = 20 } = params;
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      (status && !Object.values(AppealStatus).includes(status))
    )
      throw new BadRequestException('Bộ lọc không hợp lệ');
    const where: any = { ...(termId ? { termId } : {}), ...(status ? { status } : {}) };
    if (params.appealId) where.id = params.appealId;
    if (user.role === Role.STUDENT) where.studentId = user.id;
    if (user.role === Role.STAFF) {
      const assigned = await this.prisma.assessmentHandoff.findMany({
        where: {
          facultyId: user.facultyId,
          ...(params.classCode
            ? { class: { code: { contains: params.classCode, mode: 'insensitive' as const } } }
            : {}),
          ...(termId ? { termId } : {}),
          ...(classId ? { classId } : {}),
        },
        select: { studentId: true, termId: true },
      });
      if (termId && assigned.length === 0) {
        return { items: [], total: 0, page, pageSize };
      }
      where.OR = [
        ...assigned.map((a) => ({ studentId: a.studentId, termId: a.termId })),
        { student: { class: { facultyId: user.facultyId }, ...(classId ? { classId } : {}) }, termId: null },
      ];
    } else if (classId && user.role === Role.ADMIN) {
      const assigned = await this.prisma.assessmentHandoff.findMany({
        where: { classId, ...(termId ? { termId } : {}) },
        select: { studentId: true, termId: true },
      });
      if (termId && assigned.length === 0) {
        return { items: [], total: 0, page, pageSize };
      }
      where.OR = [
        ...assigned.map((a) => ({ studentId: a.studentId, termId: a.termId })),
        { student: { classId }, termId: null },
      ];
    }
    if (params.q?.trim()) {
      const match = { contains: params.q.trim(), mode: 'insensitive' };
      where.AND = [{ student: { OR: [{ studentCode: match }, { fullName: match }] } }];
    }
    const [items, total] = await Promise.all([
      this.prisma.appeal.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: Math.min(pageSize, 100),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          attachments: { select: { id: true, name: true, size: true, mime: true } },
          student: { select: { id: true, fullName: true, studentCode: true } },
          evidence: {
            select: {
              id: true,
              declaredActivityName: true,
              status: true,
              term: { select: { code: true, name: true } },
            },
          },
          resolver: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.appeal.count({ where }),
    ]);
    const assessmentIds = items.flatMap((item) =>
      item.criterionAssessmentId ? [item.criterionAssessmentId] : [],
    );
    const publicationKeys = items.flatMap((item) =>
      item.termId && item.publicationRevision != null
        ? [{ studentId: item.studentId, termId: item.termId, revision: { gte: item.publicationRevision } }]
        : [],
    );
    const termIds = [...new Set(items.flatMap((item) => (item.termId ? [item.termId] : [])))];
    const links = items.flatMap((a) => (a.termId ? [{ studentId: a.studentId, termId: a.termId }] : []));
    const [assessments, publications, terms, handoffs] = await Promise.all([
      assessmentIds.length
        ? this.prisma.criterionAssessment.findMany({
            where: { id: { in: assessmentIds } },
            include: { criterion: true },
          })
        : Promise.resolve([]),
      publicationKeys.length
        ? this.prisma.assessmentPublication.findMany({
            where: { OR: publicationKeys },
            orderBy: { revision: 'asc' },
          })
        : Promise.resolve([]),
      termIds.length
        ? this.prisma.term.findMany({
            where: { id: { in: termIds } },
            select: { id: true, name: true, status: true },
          })
        : Promise.resolve([]),
      links.length
        ? this.prisma.assessmentHandoff.findMany({
            where: { OR: links },
            select: {
              studentId: true,
              termId: true,
              status: true,
              revision: true,
              sentAt: true,
              faculty: { select: { name: true } },
              class: { select: { code: true, name: true } },
            },
          })
        : [],
    ]);
    const assessmentById = new Map(assessments.map((item) => [item.id, item]));
    const publicationByKey = new Map(
      publications.map((item) => [`${item.studentId}:${item.termId}:${item.revision}`, item]),
    );
    const termById = new Map(terms.map((item) => [item.id, item]));
    const enriched = items.map((item) => {
      const assessment = item.criterionAssessmentId ? assessmentById.get(item.criterionAssessmentId) : null;
      const publication =
        item.termId && item.publicationRevision != null
          ? publicationByKey.get(`${item.studentId}:${item.termId}:${item.publicationRevision}`)
          : null;
      const published = publication?.snapshot as any;
      const publishedCriterion = published?.categories
        ?.flatMap((category: any) => category.criteria)
        .find((criterion: any) => criterion.id === assessment?.criterionId);
      const handoff = handoffs.find((h) => h.studentId === item.studentId && h.termId === item.termId);
      // Dùng lần công bố kế tiếp, tránh thay đổi lịch sử khi có đợt hiệu chỉnh sau đó.
      const next =
        item.status === 'ACCEPTED' && publication
          ? publications.find(
              (p) =>
                p.studentId === item.studentId &&
                p.termId === item.termId &&
                p.revision > publication.revision,
            )
          : undefined;
      const after = next?.snapshot as typeof published;
      const scored = after?.categories
        ?.flatMap((c: any) => c.criteria)
        .find((c: any) => c.id === assessment?.criterionId)?.assessment;
      const sent = handoff?.status === 'SENT' && handoff.revision > (item.publicationRevision ?? Infinity);
      const stage = appealStage(item.status, !!next, sent, assessment?.status === 'FINALIZED');
      return {
        ...item,
        stage,
        facultyName: handoff?.faculty.name,
        classCode: handoff?.class?.code,
        className: handoff?.class?.name || handoff?.class?.code,
        gradedAt: item.status === 'ACCEPTED' ? (next ? scored?.finalizedAt : assessment?.finalizedAt) : null,
        sentAt: stage === 'SENT' ? handoff?.sentAt : null,
        comparison: next
          ? {
              revision: next.revision,
              publishedAt: next.publishedAt,
              score: scored?.officialScore,
              beforeTotal: published?.totalScore,
              total: after?.totalScore,
              beforeClassification: published?.classification,
              classification: after?.classification,
            }
          : null,
        criterion: assessment?.criterion,
        publishedReason: publishedCriterion?.assessment?.officialReason ?? null,
        verificationNote:
          user.role === Role.STUDENT ? undefined : publishedCriterion?.assessment?.verificationNote,
        publishedScore: publishedCriterion?.assessment?.officialScore ?? null,
        term: item.termId ? (termById.get(item.termId) ?? null) : null,
      };
    });
    return { items: enriched, total, page, pageSize };
  }

  async create(studentId: string, dto: CreateAppealDto) {
    if (!!dto.evidenceId === !!dto.criterionAssessmentId)
      throw new BadRequestException('Chọn một tiêu chí hoặc một minh chứng để phúc khảo');
    const evidence = dto.evidenceId
      ? await this.prisma.evidence.findUnique({
          where: { id: dto.evidenceId },
          include: { criterionAssessment: true },
        })
      : null;
    const assessment = dto.criterionAssessmentId
      ? await this.prisma.criterionAssessment.findUnique({ where: { id: dto.criterionAssessmentId } })
      : evidence?.criterionAssessment;
    if ((dto.evidenceId && !evidence) || (dto.criterionAssessmentId && !assessment))
      throw new NotFoundException('Không tìm thấy nội dung phúc khảo');
    if ((evidence?.studentId ?? assessment?.studentId) !== studentId)
      throw new ForbiddenException('Không sở hữu nội dung này');
    if (
      dto.attachments?.some(
        (file) =>
          !file ||
          Array.isArray(file) ||
          typeof file.base64 !== 'string' ||
          typeof file.name !== 'string' ||
          typeof file.mime !== 'string',
      )
    )
      throw new BadRequestException('Tệp đính kèm không hợp lệ');
    const attachments = decodeAttachments(dto.attachments);
    const termId = evidence?.termId ?? assessment!.termId;
    const created = await this.prisma.$transaction(async (tx) => {
      const term = await this.workflow.lock(tx, termId);
      if (term.correctionOnly) throw new BadRequestException('Kỳ chỉ mở để hiệu chỉnh kết quả');
      const effective = await this.deadlines.resolve(termId, studentId, DeadlineExtensionType.APPEAL, tx);
      if (term.status === 'CLOSED' || term.status === 'UPCOMING' || new Date() > effective.deadline)
        throw new BadRequestException('Kỳ không nhận phúc khảo hoặc đã hết hạn');
      if (!term.workflowEnabled) throw new BadRequestException('Kỳ lịch sử chỉ được tra cứu');
      const publication = await tx.assessmentPublication.findFirst({
        where: { studentId, termId },
        orderBy: { revision: 'desc' },
      });
      if (!publication || publication.revision !== dto.publicationRevision)
        throw new ConflictException('Kết quả đã thay đổi. Tải lại bảng điểm trước khi gửi.');
      if (!assessment || assessment.studentId !== studentId || assessment.termId !== termId)
        throw new BadRequestException('Mục không thuộc phiếu đã công bố');
      const reason = appealBlocker(term.status, effective.deadline, publication.snapshot, assessment.id);
      if (reason) throw new BadRequestException(reason);
      if (!dto.content?.trim()) throw new BadRequestException('Cần nhập giải trình');
      // Khóa Term tuần tự hóa cả gửi đơn và công bố. Tất cả người gửi dùng cùng khóa.
      if (
        await tx.appeal.count({
          where: {
            studentId,
            termId,
            criterionAssessmentId: assessment.id,
            OR: [{ publicationRevision: publication.revision }, { status: 'PENDING' }],
          },
        })
      )
        throw new BadRequestException('Mục này đã có đơn cho lần công bố hiện tại');
      const result = await tx.appeal.create({
        data: {
          attachments: { create: attachments },
          studentId,
          termId,
          evidenceId: evidence?.id,
          criterionAssessmentId: assessment.id,
          publicationRevision: publication.revision,
          previousEvidenceStatus: evidence?.status,
          content: dto.content.trim(),
          requestedScore: dto.requestedScore ?? null,
        },
      });
      const row = await tx.assessmentHandoff.findUniqueOrThrow({
        where: { studentId_termId: { studentId, termId } },
      });
      const reviewers = await tx.user.findMany({
        where: { facultyId: row.facultyId, role: 'STAFF', isActive: true },
        select: { id: true },
      });
      if (reviewers.length)
        await tx.notification.createMany({
          data: reviewers.map(({ id: userId }) => ({
            userId,
            type: 'APPEAL_CREATED',
            eventKey: 'APPEAL_CREATED',
            dedupeKey: 'appeal:' + result.id + ':' + userId,
            title: 'Có đơn phúc khảo mới',
            content: 'Mở danh sách để đối chiếu điểm và căn cứ của sinh viên.',
            targetPath: '/officer/appeals?termId=' + termId + '&appealId=' + result.id,
            metadata: { termId, appealId: result.id },
          })),
        });
      await this.workflow.audit(tx, studentId, 'APPEAL_CREATED', result.id, {
        studentId,
        termId,
        criterionAssessmentId: assessment.id,
        publicationRevision: publication.revision,
        attachmentCount: attachments.length,
      });
      return result;
    });
    const facId = (await this.prisma.user.findUnique({ where: { id: studentId }, select: { class: { select: { facultyId: true } } } }))?.class?.facultyId;
    this.realtime?.emit('APPEAL_UPDATED', { userIds: [studentId], facultyIds: facId ? [facId] : undefined, roles: ['ADMIN'] }, { appealId: created.id });
    this.realtime?.emit('NOTIFICATION_CREATED', { facultyIds: facId ? [facId] : undefined, roles: ['ADMIN'] }, { appealId: created.id });
    return created;
  }

  async remind(id: string, actor: { id: string; role: Role }) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException();
    const created = await this.prisma.$transaction(async (tx) => {
      const source = await tx.appeal.findUnique({ where: { id }, select: { termId: true } });
      if (!source?.termId) throw new NotFoundException();
      const termId = source.termId;
      const term = await this.workflow.lock(tx, termId);
      if (term.correctionOnly) throw new BadRequestException('Kỳ chỉ mở để hiệu chỉnh kết quả');
      const appeal = await tx.appeal.findUniqueOrThrow({ where: { id } });
      if (term.status === 'CLOSED' || appeal.status !== 'PENDING')
        throw new ConflictException('Đơn không còn chờ xét');
      const { studentId } = appeal;
      const row = await tx.assessmentHandoff.findUniqueOrThrow({
        where: { studentId_termId: { studentId, termId } },
      });
      const staff = await tx.user.findMany({
        where: { role: 'STAFF', facultyId: row.facultyId, isActive: true },
        select: { id: true },
      });
      if (!staff.length) throw new BadRequestException('Chưa có cán bộ phụ trách');
      const result = await tx.notification.createMany({
        skipDuplicates: true,
        data: staff.map(({ id: userId }) => ({
          userId,
          type: 'APPEAL_REMINDER',
          eventKey: 'APPEAL_REMINDER',
          dedupeKey: 'appeal-reminder:' + id + ':' + userId,
          title: 'CTSV đề nghị xem xét phúc khảo',
          content: 'Vui lòng kiểm tra đơn đang chờ xử lý.',
          targetPath: '/officer/appeals?termId=' + termId + '&appealId=' + id,
          metadata: { termId, appealId: id },
        })),
      });
      if (result.count)
        await this.workflow.audit(tx, actor.id, 'APPEAL_REMINDER', id, {
          termId,
          studentId,
          count: result.count,
        });
      return result;
    });
  }

  async resolve(appealId: string, officer: any, dto: ResolveAppealDto) {
    if (officer.role !== Role.STAFF) throw new ForbiddenException('Phúc khảo do cán bộ Khoa xử lý');
    if (!dto.resolutionNote?.trim()) throw new BadRequestException('Cần nhập lý do giải quyết');
    if (![AppealStatus.ACCEPTED, AppealStatus.REJECTED].includes(dto.status as any))
      throw new BadRequestException('Quyết định không hợp lệ');
    if (dto.adjustedScore != null)
      throw new BadRequestException(
        'Điểm phải được xác minh và chốt tại tiêu chí; phúc khảo không ghi điểm trực tiếp',
      );
    const appeal = await this.prisma.appeal.findUnique({
      where: { id: appealId },
      include: { evidence: true },
    });
    if (!appeal) throw new NotFoundException('Không tìm thấy đơn');
    const termId = appeal.termId ?? appeal.evidence?.termId;
    if (!termId) throw new BadRequestException('Không xác định được kỳ');
    const resolved = await this.prisma.$transaction(async (tx) => {
      const term = await this.workflow.lock(tx, termId);
      if (term.correctionOnly) throw new BadRequestException('Kỳ chỉ mở để hiệu chỉnh kết quả');
      await this.workflow.scope(officer, appeal.studentId, termId, tx);
      if (term.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt');
      if (term.workflowEnabled) {
        const latest = await tx.assessmentPublication.findFirst({
          where: { studentId: appeal.studentId, termId },
          orderBy: { revision: 'desc' },
        });
        if (!latest || latest.revision !== appeal.publicationRevision)
          throw new ConflictException('Đơn không thuộc phiên bản công bố hiện tại');
      }
      const changed = await tx.appeal.updateMany({
        where: { id: appealId, status: 'PENDING' },
        data: {
          status: dto.status,
          resolverId: officer.id,
          resolutionNote: dto.resolutionNote.trim(),
          resolvedAt: new Date(),
        },
      });
      if (!changed.count) throw new ConflictException('Đơn đã được xử lý');
      if (dto.status === AppealStatus.ACCEPTED) {
        if (term.workflowEnabled) {
          if (!appeal.criterionAssessmentId) throw new BadRequestException('Thiếu tiêu chí cần mở lại');
          await tx.assessmentHandoff.update({
            where: { studentId_termId: { studentId: appeal.studentId, termId } },
            data: { status: 'RETURNED', returnReason: 'Chấp thuận phúc khảo: ' + dto.resolutionNote.trim() },
          });
          await tx.criterionAssessment.update({
            where: { id: appeal.criterionAssessmentId },
            data: {
              status: 'NEEDS_VERIFICATION',
              officialScore: null,
              officialReason: null,
              finalizedAt: null,
              finalReviewerId: null,
              suggestedScore: null,
              suggestionReason: null,
              verificationNote: null,
            },
          });
        }
        if (appeal.evidenceId && (!term.workflowEnabled || (appeal.evidence && ['REJECTED', 'INVALID'].includes(appeal.evidence.status)))) {
          await tx.evidence.update({
            where: { id: appeal.evidenceId },
            data: { status: EvidenceStatus.NEEDS_HUMAN_REVIEW },
          });
          await this.workflow.audit(tx, officer.id, 'APPEAL_REOPENED_EVIDENCE', appeal.evidenceId, {
            appealId,
            termId,
            previousStatus: appeal.evidence?.status ?? null,
            nextStatus: EvidenceStatus.NEEDS_HUMAN_REVIEW,
          });
        } else if (!appeal.evidenceId && appeal.criterionAssessmentId) {
          const rejectedEvidences = await tx.evidence.findMany({
            where: {
              studentId: appeal.studentId,
              termId,
              criterionAssessmentId: appeal.criterionAssessmentId,
              status: { in: [EvidenceStatus.REJECTED, EvidenceStatus.INVALID] },
            },
            select: { id: true, status: true },
          });
          for (const ev of rejectedEvidences) {
            await tx.evidence.update({
              where: { id: ev.id },
              data: { status: EvidenceStatus.NEEDS_HUMAN_REVIEW },
            });
            await this.workflow.audit(tx, officer.id, 'APPEAL_REOPENED_EVIDENCE', ev.id, {
              appealId,
              termId,
              criterionAssessmentId: appeal.criterionAssessmentId,
              previousStatus: ev.status,
              nextStatus: EvidenceStatus.NEEDS_HUMAN_REVIEW,
            });
          }
        }
      } else if (!term.workflowEnabled && appeal.evidenceId && appeal.evidence?.status === 'APPEALING') {
        // Legacy appeals stored APPEALING on the evidence. Restore its last decision.
        const last = await tx.review.findFirst({
          where: {
            evidenceId: appeal.evidenceId,
            decision: { in: ['APPROVED', 'REJECTED', 'SCORE_ADJUSTED'] },
          },
          orderBy: { createdAt: 'desc' },
        });
        await tx.evidence.update({
          where: { id: appeal.evidenceId },
          data: {
            status:
              appeal.previousEvidenceStatus ??
              (last?.decision === 'REJECTED'
                ? EvidenceStatus.REJECTED
                : last
                  ? EvidenceStatus.APPROVED
                  : EvidenceStatus.NEEDS_HUMAN_REVIEW),
          },
        });
      }
      await this.workflow.audit(tx, officer.id, 'APPEAL_RESOLVED', appealId, {
        studentId: appeal.studentId,
        termId,
        status: dto.status,
        reason: dto.resolutionNote.trim(),
        publicationRevision: appeal.publicationRevision,
      });
      await tx.notification.create({
        data: {
          userId: appeal.studentId,
          relatedEvidenceId: appeal.evidenceId,
          type: 'APPEAL_RESOLVED',
          eventKey: 'APPEAL_RESOLVED',
          dedupeKey: `appeal-resolved:${appealId}:${dto.status}`,
          title: 'Phúc khảo đã được phản hồi',
          content:
            dto.status === 'ACCEPTED'
              ? 'Đã mở lại nội dung để Khoa đánh giá và gửi lại CTSV. ' + dto.resolutionNote
              : dto.resolutionNote,
          targetPath: `/student/appeals?termId=${termId}`,
          metadata: { appealId, termId, status: dto.status },
        },
      });
      return tx.appeal.findUnique({ where: { id: appealId } });
    });
    if (resolved) {
      this.realtime?.emit('APPEAL_UPDATED', { userIds: [resolved.studentId], facultyIds: officer.facultyId ? [officer.facultyId] : undefined, roles: ['ADMIN'] }, { appealId, status: dto.status });
      this.realtime?.emit('NOTIFICATION_CREATED', { userIds: [resolved.studentId] }, { appealId });
    }
    return resolved;
  }
}
