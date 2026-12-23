import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DeadlineExtensionTarget, DeadlineExtensionType, Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { lockTerm } from '../evaluation-workflow/workflow-lock.helper';

export interface DeadlineExtensionTargetItem {
  id: string;
  code: string;
  name: string;
  className: string;
  classCode: string;
  studentCode: string;
  fullName: string;
  targetType: DeadlineExtensionTarget;
}

@Injectable()
export class DeadlineExtensionsService {
  constructor(private readonly prisma: PrismaService) { }

  async resolve(termId: string, studentId: string, type: DeadlineExtensionType, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const [term, handoff] = await Promise.all([
      db.term.findUnique({ where: { id: termId } }),
      db.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } }, select: { classId: true } }),
    ]);
    if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
    const base = type === 'SUBMISSION' ? term.submissionDeadline : type === 'REVIEW' ? term.reviewDeadline : term.appealDeadline;
    const targets = [{ targetType: DeadlineExtensionTarget.STUDENT, targetId: studentId }, ...(handoff?.classId ? [{ targetType: DeadlineExtensionTarget.CLASS, targetId: handoff.classId }] : [])];
    const rows = await db.assessmentDeadlineExtension.findMany({ where: { termId, type, revokedAt: null, OR: targets }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const student = rows.find(row => row.targetType === 'STUDENT');
    const cls = rows.find(row => row.targetType === 'CLASS');
    const selected = student || cls;
    return { deadline: selected?.deadline ?? base, source: selected ? selected.targetType : 'TERM', extensionId: selected?.id ?? null };
  }

  async create(actorId: string, body: { termId: string; targetType: DeadlineExtensionTarget; targetId: string; type: DeadlineExtensionType; deadline: string; reason: string }) {
    const deadline = new Date(body.deadline);
    if (Number.isNaN(deadline.getTime()) || !body.reason?.trim()) throw new BadRequestException('Hạn mới và lý do là bắt buộc');
    return this.prisma.$transaction(async tx => {
      const term = await lockTerm(tx, body.termId);
      if (term.correctionOnly) throw new BadRequestException('Kỳ chỉ mở để hiệu chỉnh kết quả');
      if (term.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt, không thể gia hạn');
      const base = body.type === 'SUBMISSION' ? term.submissionDeadline : body.type === 'REVIEW' ? term.reviewDeadline : term.appealDeadline;
      if (deadline <= base) throw new BadRequestException('Hạn mới phải sau hạn chung của kỳ');
      let userIds: string[] = [];
      let staffIds: string[] = [];
      if (body.targetType === 'STUDENT') {
        const handoff = await tx.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId: body.targetId, termId: body.termId } } });
        if (!handoff) throw new BadRequestException('Sinh viên không thuộc danh sách kỳ');
        userIds = [body.targetId];
        if (body.type === 'REVIEW' && tx.user?.findMany) {
          staffIds = (await tx.user.findMany({ where: { role: 'STAFF', facultyId: handoff.facultyId, isActive: true }, select: { id: true } })).map(u => u.id);
        }
      } else {
        if (!await tx.assessmentHandoff.count({ where: { termId: body.termId, classId: body.targetId } })) throw new BadRequestException('Lớp không thuộc danh sách kỳ');
        const classHandoffs = await tx.assessmentHandoff.findMany({ where: { termId: body.termId, classId: body.targetId }, select: { studentId: true, facultyId: true } });
        userIds = classHandoffs.map(row => row.studentId);
        if (body.type === 'REVIEW' && tx.user?.findMany) {
          const facultyIds = [...new Set(classHandoffs.map(r => r.facultyId).filter(Boolean))];
          if (facultyIds.length) {
            staffIds = (await tx.user.findMany({ where: { role: 'STAFF', facultyId: { in: facultyIds }, isActive: true }, select: { id: true } })).map(u => u.id);
          }
        }
      }
      const extension = await tx.assessmentDeadlineExtension.create({ data: { ...body, reason: body.reason.trim(), deadline, createdById: actorId } });
      if (body.type === 'REVIEW') {
        if (staffIds.length && tx.notification?.createMany) {
          await tx.notification.createMany({
            data: staffIds.map(userId => ({
              userId,
              type: 'DEADLINE_EXTENDED',
              eventKey: 'DEADLINE_EXTENDED',
              dedupeKey: `deadline:${extension.id}:${userId}`,
              title: 'Đã gia hạn thời gian chấm Khoa',
              content: `${body.reason.trim()} · Hạn chấm mới: ${deadline.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
              targetPath: `/officer/evaluations?termId=${encodeURIComponent(body.termId)}`,
              metadata: { extensionId: extension.id, type: body.type, termId: body.termId },
            })),
          });
        }
      } else if (userIds.length && tx.notification?.createMany) {
        await tx.notification.createMany({
          data: userIds.map(userId => ({
            userId,
            type: 'DEADLINE_EXTENDED',
            eventKey: 'DEADLINE_EXTENDED',
            dedupeKey: `deadline:${extension.id}:${userId}`,
            title: body.type === 'APPEAL' ? 'Đã gia hạn thời gian phúc khảo' : 'Đã gia hạn thời gian nộp phiếu',
            content: `${body.reason.trim()} · Hạn được cấp: ${deadline.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
            targetPath: body.type === 'APPEAL' ? `/student/appeals?termId=${encodeURIComponent(body.termId)}` : `/student/scores?termId=${encodeURIComponent(body.termId)}`,
            metadata: { extensionId: extension.id, type: body.type, termId: body.termId },
          })),
        });
      }
      await tx.auditLog.create({ data: { userId: actorId, action: 'DEADLINE_EXTENSION_CREATED', entityType: 'AssessmentDeadlineExtension', entityId: extension.id, newValue: { termId: body.termId, targetType: body.targetType, targetId: body.targetId, type: body.type, deadline: deadline.toISOString(), reason: body.reason.trim() } } });
      return extension;
    });
  }

  list(termId: string) {
    return this.prisma.assessmentDeadlineExtension.findMany({ where: { termId }, include: { createdBy: { select: { fullName: true } }, revokedBy: { select: { fullName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  }

  async targets(query: { termId: string; targetType: DeadlineExtensionTarget; q?: string; page?: number; pageSize?: number }): Promise<{
    items: DeadlineExtensionTargetItem[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const page = Math.max(1, Math.trunc(Number(query.page)) || 1);
    const pageSize = Math.max(1, Math.min(100, Math.trunc(Number(query.pageSize)) || 25));
    const skip = (page - 1) * pageSize;
    const termId = query.termId;
    const q = query.q?.trim();

    if (query.targetType === DeadlineExtensionTarget.STUDENT) {
      const where: Prisma.AssessmentHandoffWhereInput = {
        termId,
        ...(q ? {
          student: {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' } },
              { studentCode: { contains: q, mode: 'insensitive' } },
            ]
          }
        } : {})
      };

      const [items, total] = await Promise.all([
        this.prisma.assessmentHandoff.findMany({
          where,
          include: {
            student: {
              select: {
                id: true,
                studentCode: true,
                fullName: true,
              }
            },
            class: {
              select: {
                id: true,
                code: true,
                name: true,
              }
            }
          },
          orderBy: [{ student: { studentCode: 'asc' } }, { id: 'asc' }],
          skip,
          take: pageSize,
        }),
        this.prisma.assessmentHandoff.count({ where })
      ]);

      return {
        items: items.map(h => ({
          id: h.student.id,
          code: h.student.studentCode,
          name: h.student.fullName,
          className: h.class?.code ?? h.class?.name ?? '',
          classCode: h.class?.code ?? '',
          studentCode: h.student.studentCode,
          fullName: h.student.fullName,
          targetType: DeadlineExtensionTarget.STUDENT,
        })),
        total,
        page,
        pageSize
      };
    } else {
      const distinctHandoffs = await this.prisma.assessmentHandoff.findMany({
        where: { termId },
        select: { classId: true },
        distinct: ['classId']
      });
      const classIds = distinctHandoffs.map(h => h.classId);

      const where: Prisma.ClassWhereInput = {
        id: { in: classIds },
        ...(q ? {
          OR: [
            { code: { contains: q, mode: 'insensitive' } },
            { name: { contains: q, mode: 'insensitive' } },
          ]
        } : {})
      };

      const [items, total] = await Promise.all([
        this.prisma.class.findMany({
          where,
          select: { id: true, code: true, name: true },
          orderBy: [{ code: 'asc' }, { id: 'asc' }],
          skip,
          take: pageSize,
        }),
        this.prisma.class.count({ where })
      ]);

      return {
        items: items.map(c => ({
          id: c.id,
          code: c.code,
          name: c.name,
          className: c.name,
          classCode: c.code,
          studentCode: c.code,
          fullName: c.name,
          targetType: DeadlineExtensionTarget.CLASS,
        })),
        total,
        page,
        pageSize
      };
    }
  }

  async revoke(actorId: string, id: string) {
    return this.prisma.$transaction(async tx => {
      const initialRow = await tx.assessmentDeadlineExtension.findUnique({ where: { id } });
      if (!initialRow) throw new NotFoundException('Không tìm thấy gia hạn');
      const term = await lockTerm(tx, initialRow.termId);
      if (term.correctionOnly) throw new BadRequestException('Kỳ chỉ mở để hiệu chỉnh kết quả');
      if (term.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt, không thể thu hồi');

      // Đọc lại bản ghi sau khi đã có khóa Term để ngăn race condition
      const freshRow = await tx.assessmentDeadlineExtension.findUniqueOrThrow({ where: { id } });
      if (freshRow.revokedAt) {
        throw new BadRequestException('Gia hạn này đã được thu hồi trước đó');
      }

      const updated = await tx.assessmentDeadlineExtension.update({
        where: { id },
        data: { revokedAt: new Date(), revokedById: actorId }
      });
      if (tx.notification?.createMany) {
        let notifyIds: string[] = [];
        if (freshRow.type === 'REVIEW' && tx.user?.findMany && tx.assessmentHandoff?.findMany) {
          const handoffs = freshRow.targetType === 'STUDENT'
            ? await tx.assessmentHandoff.findMany({ where: { termId: freshRow.termId, studentId: freshRow.targetId }, select: { facultyId: true } })
            : await tx.assessmentHandoff.findMany({ where: { termId: freshRow.termId, classId: freshRow.targetId }, select: { facultyId: true } });
          const facultyIds = [...new Set(handoffs.map(h => h.facultyId).filter(Boolean))];
          if (facultyIds.length) {
            notifyIds = (await tx.user.findMany({ where: { role: 'STAFF', facultyId: { in: facultyIds }, isActive: true }, select: { id: true } })).map(u => u.id);
          }
        } else if (tx.assessmentHandoff?.findMany) {
          notifyIds = freshRow.targetType === 'STUDENT'
            ? [freshRow.targetId]
            : (await tx.assessmentHandoff.findMany({ where: { termId: freshRow.termId, classId: freshRow.targetId }, select: { studentId: true } })).map(r => r.studentId);
        }
        if (notifyIds.length) {
          await tx.notification.createMany({
            data: notifyIds.map(userId => ({
              userId,
              type: 'DEADLINE_EXTENSION_REVOKED',
              eventKey: 'DEADLINE_EXTENSION_REVOKED',
              dedupeKey: `deadline-revoke:${id}:${userId}`,
              title: freshRow.type === 'REVIEW' ? 'Đã thu hồi gia hạn chấm Khoa' : 'Đã thu hồi gia hạn thời gian',
              content: `Gia hạn (${freshRow.reason}) đã bị thu hồi; áp dụng lại hạn hiện hành của kỳ.`,
              targetPath: freshRow.type === 'REVIEW'
                ? `/officer/evaluations?termId=${encodeURIComponent(freshRow.termId)}`
                : freshRow.type === 'APPEAL'
                ? `/student/appeals?termId=${encodeURIComponent(freshRow.termId)}`
                : `/student/scores?termId=${encodeURIComponent(freshRow.termId)}`,
              metadata: { extensionId: id, type: freshRow.type, termId: freshRow.termId },
            })),
          });
        }
      }
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: 'DEADLINE_EXTENSION_REVOKED',
          entityType: 'AssessmentDeadlineExtension',
          entityId: id,
          oldValue: { revokedAt: null },
          newValue: { revokedAt: updated.revokedAt?.toISOString() }
        }
      });
      return updated;
    });
  }
}
