import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { isActivitySupportedCriterion, normalizeActivityRole, recomputeAndSaveActivityCriterion } from './activity-aggregator';
import { validateRolesScoreConfig } from '../criteria/criteria.service';
import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { Activity, ActivityParticipantStatus, ActivityType, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { WorkflowActor, WorkflowService } from '../evaluation-workflow/workflow.service';
import {
  CreateActivityDto,
  AddParticipantDto,
  UpdateActivityDto,
  BatchAttendanceDto,
} from './dto/activity.dto';

const normText = (v?: string | null) =>
  String(v || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');

function buildStudentMismatchWarning(
  student: { fullName: string; class?: { code?: string | null; name?: string | null } | null },
  declaredName?: string,
  declaredClass?: string,
): string | undefined {
  const warnings: string[] = [];
  if (declaredName && normText(declaredName) !== normText(student.fullName)) {
    warnings.push(`Họ tên trên file ("${declaredName}") khác hệ thống ("${student.fullName}")`);
  }
  if (declaredClass) {
    const target = normText(declaredClass);
    const dbName = normText(student.class?.name);
    const dbCode = normText(student.class?.code);
    if (target !== dbName && target !== dbCode) {
      warnings.push(`Lớp trên file ("${declaredClass}") khác hệ thống ("${student.class?.name || student.class?.code || '—'}")`);
    }
  }
  return warnings.length ? warnings.join('; ') : undefined;
}

@Injectable()
export class ActivitiesService {
  constructor(
    private prisma: PrismaService,
    private workflow: WorkflowService,
  ) {}

  private assertOwner(activity: Activity, actor: WorkflowActor) {
    const allowed =
      actor.role === Role.ADMIN
        ? activity.facultyId === null
        : actor.role === Role.STAFF && !!actor.facultyId && actor.facultyId === activity.facultyId;
    if (!allowed) throw new ForbiddenException('Chỉ đơn vị quản lý được sửa hoạt động và danh sách');
  }

  private async participantFilter(
    activity: Activity,
    actor: WorkflowActor,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    if (actor.role === Role.STUDENT)
      return { studentId: actor.id, status: ActivityParticipantStatus.CONFIRMED };
    if (actor.role === Role.ADMIN) return {};
    if (!actor.facultyId || (activity.facultyId && activity.facultyId !== actor.facultyId))
      throw new ForbiddenException('Hoạt động nằm ngoài Khoa phụ trách');
    const term = activity.termId ? await db.term.findUnique({ where: { id: activity.termId } }) : null;
    if (term?.workflowEnabled) {
      const assigned = await db.assessmentHandoff.findMany({
        where: { termId: term.id, facultyId: actor.facultyId },
        select: { studentId: true },
      });
      return { studentId: { in: assigned.map((row) => row.studentId) } };
    }
    return { student: { class: { facultyId: actor.facultyId } } };
  }

  private validateDates(start?: string | Date | null, end?: string | Date | null) {
    if (
      (start && !Number.isFinite(new Date(start).getTime())) ||
      (end && !Number.isFinite(new Date(end).getTime())) ||
      (start && end && new Date(start) > new Date(end))
    )
      throw new BadRequestException('Ngày bắt đầu/kết thúc hoạt động không hợp lệ');
  }

  private async ensureParticipantWritable(tx: Prisma.TransactionClient, activity: Activity, studentId: string) {
    const reason = (await this.blockers(tx, activity, [studentId])).get(studentId);
    if (reason) throw new BadRequestException(reason);
  }

  private async recomputeActivityCriterion(
    tx: Prisma.TransactionClient,
    activity: Activity,
    studentId: string,
  ) {
    if (!activity.termId || !activity.criterionId)
      throw new BadRequestException('Hoạt động chưa gắn kỳ hoặc tiêu chí');
    return recomputeAndSaveActivityCriterion(
      tx,
      { studentId, termId: activity.termId, criterionId: activity.criterionId },
      'Tổng hợp từ danh sách tham gia và minh chứng đã xác minh.',
    );
  }

  private mutate<T>(
    id: string,
    actor: WorkflowActor,
    action: string,
    write: (tx: Prisma.TransactionClient, activity: Activity) => Promise<T>,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const ref = await tx.activity.findUniqueOrThrow({ where: { id } });
        this.assertOwner(ref, actor);
        if (!ref.termId) throw new BadRequestException('Hoạt động lịch sử chưa gắn kỳ chỉ được tra cứu');
        const term = await this.workflow.lock(tx, ref.termId);
        if (term.correctionOnly) throw new BadRequestException('Kỳ chỉ mở để hiệu chỉnh kết quả');
        const activity = await tx.activity.findUniqueOrThrow({ where: { id } });
        this.assertOwner(activity, actor);
        if (!['ACTIVE', 'REVIEWING'].includes(term.status))
          throw new BadRequestException('Kỳ chưa mở hoặc đã chốt');
        const result = await write(tx, activity);
        await tx.auditLog.create({
          data: {
            userId: actor.id,
            action,
            entityType: 'Activity',
            entityId: id,
            oldValue: JSON.parse(JSON.stringify(activity)),
            newValue: JSON.parse(JSON.stringify(result)),
          },
        });
        return result;
      },
      { timeout: 20000 },
    );
  }

  async findAll(
    actor: WorkflowActor,
    type?: ActivityType,
    search?: string,
    termId?: string,
    query: Record<string, string> = {},
  ) {
    if (actor.role === Role.STAFF && !actor.facultyId) throw new ForbiddenException('Chưa được phân công Khoa');
    const where: Prisma.ActivityWhereInput = {
      ...(actor.role === Role.STAFF
        ? { AND: [{ OR: [{ facultyId: actor.facultyId }, { facultyId: null }] }] }
        : {}),
      ...(termId ? { termId } : {}),
      ...(type ? { type } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { organizer: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    if (query.scope === 'SCHOOL') where.facultyId = null;
    if (query.scope === 'FACULTY') where.facultyId = { not: null };
    if (query.facultyId && actor.role === Role.ADMIN && query.scope !== 'SCHOOL')
      where.facultyId = query.facultyId;
    if (query.criterionId) where.criterionId = query.criterionId;
    if (type && !Object.values(ActivityType).includes(type))
      throw new BadRequestException('Nguồn không hợp lệ');
    const page = Number(query.page || 1);
    if (!Number.isSafeInteger(page) || page < 1) throw new BadRequestException('Trang không hợp lệ');
    const pageSize = 15;
    const list = await this.prisma.activity.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(query.page ? { skip: (page - 1) * pageSize, take: pageSize } : {}),
    });
    if (query.page && !termId) throw new BadRequestException('Cần chọn kỳ');
    const filter =
      actor.role === Role.STUDENT
        ? { studentId: actor.id, status: ActivityParticipantStatus.CONFIRMED }
        : actor.role === Role.STAFF && termId
          ? await this.participantFilter({ termId, facultyId: null } as Activity, actor)
          : actor.role === Role.STAFF
            ? { studentId: { in: [] as string[] } }
            : {};
    const counts = await this.prisma.activityParticipant.groupBy({
      by: ['activityId', 'status'],
      where: { activity: where, ...filter },
      _count: true,
    });
    const totals = { DRAFT: 0, CONFIRMED: 0, REVOKED: 0 };
    const perActivity = new Map<string, typeof totals>();
    for (const row of counts) {
      const entry = perActivity.get(row.activityId) ?? { DRAFT: 0, CONFIRMED: 0, REVOKED: 0 };
      entry[row.status] = row._count;
      totals[row.status] += row._count;
      perActivity.set(row.activityId, entry);
    }
    const items = list.map((a) => {
      const counts = perActivity.get(a.id) ?? { DRAFT: 0, CONFIRMED: 0, REVOKED: 0 };
      return { ...a, counts, _count: { participants: counts.DRAFT + counts.CONFIRMED } };
    });
    if (!query.page) return items;
    const faculties = await this.prisma.faculty.findMany({
      where:
        actor.role === Role.ADMIN
          ? {}
          : { id: { in: [...new Set(list.flatMap((a) => (a.facultyId ? [a.facultyId] : [])))] } },
      select: { id: true, name: true },
    });
    return {
      faculties,
      items: items.map((a) => ({ ...a, facultyName: faculties.find((f) => f.id === a.facultyId)?.name })),
      total: await this.prisma.activity.count({ where }),
      totals,
      pageSize,
    };
  }

  private async checkCriterion(db: Prisma.TransactionClient, termId: string, id: string) {
    if (!id) throw new BadRequestException('Hoạt động chưa có mục');
    const criterion = await db.criterion.findFirst({
      where: { id, rubricVersion: { termId, status: 'PUBLISHED' } },
    });
    if (!criterion || !isActivitySupportedCriterion(criterion))
      throw new BadRequestException('Chọn mục hỗ trợ điểm danh trong rubric đã ban hành của kỳ');
    const kind = (criterion.scoringConfig as { kind?: string } | null)?.kind;
    if (kind === 'community_activity_tier')
      validateRolesScoreConfig(criterion.code, criterion.rolesScore, true);
    return criterion;
  }

  async findOne(id: string, actor: WorkflowActor) {
    const activity = await this.prisma.activity.findUniqueOrThrow({ where: { id } });
    const filter = await this.participantFilter(activity, actor);
    const participants = await this.prisma.activityParticipant.findMany({
      where: { activityId: id, ...filter },
      include: {
        student: { select: { id: true, fullName: true, studentCode: true, class: { select: { code: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return { ...activity, participants };
  }

  async create(dto: CreateActivityDto, actor: WorkflowActor) {
    if (actor.role === Role.STAFF && !actor.facultyId) throw new ForbiddenException('Chưa được phân công Khoa');
    if (!dto.termId || !dto.criterionId || !dto.startDate || !dto.name.trim() || !dto.organizer.trim())
      throw new BadRequestException('Cần chọn kỳ, tiêu chí, ngày diễn ra, tên hoạt động và đơn vị tổ chức');
    this.validateDates(dto.startDate, dto.endDate);
    return this.prisma.$transaction(async (tx) => {
      const term = await this.workflow.lock(tx, dto.termId!);
      if (term.correctionOnly) throw new BadRequestException('Kỳ chỉ mở để hiệu chỉnh kết quả');
      if (!['ACTIVE', 'REVIEWING'].includes(term.status))
        throw new BadRequestException('Kỳ chưa mở hoặc đã chốt');
      await this.checkCriterion(tx, dto.termId, dto.criterionId);
      const activity = await tx.activity.create({
        data: {
          termId: dto.termId,
          criterionId: dto.criterionId,
          facultyId: actor.role === Role.ADMIN ? null : actor.facultyId,
          createdById: actor.id,
          name: dto.name.trim(),
          organizer: dto.organizer.trim(),
          type: dto.type ?? ActivityType.INTERNAL,
          startDate: dto.startDate ? new Date(dto.startDate) : undefined,
          endDate: dto.endDate ? new Date(dto.endDate) : undefined,
          location: dto.location,
          description: dto.description,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'ACTIVITY_CREATED',
          entityType: 'Activity',
          entityId: activity.id,
          newValue: JSON.parse(JSON.stringify(activity)),
        },
      });
      return activity;
    });
  }

  async update(id: string, dto: UpdateActivityDto, actor: WorkflowActor) {
    return this.mutate(id, actor, 'ACTIVITY_UPDATED', async (tx, activity) => {
      if (
        (dto.name !== undefined && !dto.name.trim()) ||
        (dto.organizer !== undefined && !dto.organizer.trim())
      )
        throw new BadRequestException('Tên hoạt động và đơn vị tổ chức không được trống');
      this.validateDates(dto.startDate ?? activity.startDate, dto.endDate ?? activity.endDate);
      return tx.activity.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          organizer: dto.organizer?.trim(),
          startDate: dto.startDate ? new Date(dto.startDate) : undefined,
          endDate: dto.endDate ? new Date(dto.endDate) : undefined,
          location: dto.location,
          description: dto.description,
        },
      });
    });
  }

  async blockers(db: Prisma.TransactionClient, a: Activity, ids: string[]) {
    const termId = a.termId!;
    const term = await db.term.findUniqueOrThrow({ where: { id: termId } });
    const result = new Map<string, string>();
    if (!ids.length) return result;
    const where = { termId, studentId: { in: ids } };
    const handoffs = term.workflowEnabled ? await db.assessmentHandoff.findMany({ where }) : [];
    const roster = new Map(handoffs.map((h) => [h.studentId, h]));
    const windows = term.workflowEnabled
      ? await this.workflow.reviewWindows(db, termId, ids, false)
      : new Map();
    const finalized = await db.criterionAssessment.findMany({
      where: { ...where, criterionId: a.criterionId!, status: 'FINALIZED' },
      select: { studentId: true },
    });
    const locked = new Set(finalized.map((x) => x.studentId));
    const published = new Set(
      (await db.assessmentPublication.findMany({ where, select: { studentId: true } })).map((x) => x.studentId),
    );
    for (const id of ids) {
      const handoff = roster.get(id);
      const reason = !['ACTIVE', 'REVIEWING'].includes(term.status)
        ? 'Kỳ không mở'
        : published.has(id)
          ? 'Đã công bố'
          : term.workflowEnabled &&
              (!handoff ||
                !['WORKING', 'RETURNED'].includes(handoff.status) ||
                (a.facultyId && a.facultyId !== handoff.facultyId))
            ? 'Phiếu bị khóa hoặc ngoài phạm vi'
            : windows.get(id)?.reason || (locked.has(id) ? 'Mục đã chốt, Khoa cần mở lại mục' : null);
      if (reason) result.set(id, reason);
    }
    return result;
  }

  async preview(
    activityId: string,
    input: Record<string, unknown>[],
    actor: WorkflowActor,
    termId?: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const activity = await db.activity.findUniqueOrThrow({ where: { id: activityId } });
    this.assertOwner(activity, actor);
    if (!activity.termId || !activity.criterionId || (termId && termId !== activity.termId))
      throw new BadRequestException('Sai kỳ hoặc thiếu mục hoạt động');
    const criterion = await this.checkCriterion(db, activity.termId, activity.criterionId);
    const criterionKind = String((criterion.scoringConfig as { kind?: string } | null)?.kind || '');
    const allowedRoles =
      criterionKind === 'award_tier'
        ? ['PARTICIPATED', 'CONSOLATION_OR_HIGHER']
        : criterionKind === 'verified_boolean'
          ? ['ORGANIZER', 'PARTICIPANT']
          : ['PARTICIPANT', 'ORGANIZER', 'CHEERLEADER'];
    if (!Array.isArray(input) || !input.length || input.length > 2000)
      throw new BadRequestException('Chọn 1–2000 dòng');
    const declaredMeta = input.map((r) => {
      if (!r || typeof r !== 'object') throw new BadRequestException('Dòng dữ liệu không hợp lệ');
      return {
        declaredName: String((r as any)?.fullName ?? (r as any)?.studentName ?? '').trim(),
        declaredClass: String((r as any)?.className ?? (r as any)?.classCode ?? '').trim(),
      };
    });
    const rows = input.map((r, index) => {
      if (!r || typeof r !== 'object') throw new BadRequestException('Dòng dữ liệu không hợp lệ');
      const raw = r?.role ?? r?.formRole ?? (r?.data as any)?.role;
      let normalized = normalizeActivityRole(
        String(raw || (criterionKind === 'award_tier' ? 'PARTICIPATED' : criterionKind === 'verified_boolean' ? 'ORGANIZER' : 'THAM_GIA_CHINH')),
      );
      if (criterionKind === 'award_tier' && normalized === 'PARTICIPANT') normalized = 'PARTICIPATED';
      return {
        rowIndex: index + 1,
        studentCode: String(r?.studentCode ?? '').trim(),
        role: normalized,
      };
    });
    const filter = await this.participantFilter(activity, actor, db);
    const scope =
      'studentId' in filter
        ? { id: filter.studentId }
        : 'student' in filter
          ? { class: filter.student!.class }
          : {};
    const students = await db.user.findMany({
      where: { role: 'STUDENT', studentCode: { in: rows.map((r) => r.studentCode) }, ...scope },
      select: { id: true, studentCode: true, fullName: true, class: { select: { id: true, code: true, name: true } } },
    });
    const byCode = new Map(students.map((st) => [st.studentCode, st]));
    const existing = new Set(
      (await db.activityParticipant.findMany({ where: { activityId, status: { not: 'REVOKED' } } })).map(
        (p) => p.studentId,
      ),
    );
    const blocked = await this.blockers(
      db,
      activity,
      students.map((s) => s.id),
    );
    const roles = new Map<string, string>(),
      conflicts = new Set<string>(),
      seen = new Set<string>();
    for (const r of rows) {
      if (roles.has(r.studentCode) && roles.get(r.studentCode) !== r.role) conflicts.add(r.studentCode);
      roles.set(r.studentCode, r.role);
    }
    const previewItems = rows.map((r, idx) => {
      const st = byCode.get(r.studentCode);
      const error = !st
        ? 'Không tìm thấy hoặc ngoài phạm vi'
        : conflicts.has(r.studentCode)
          ? 'Trùng mã khác vai trò'
          : !allowedRoles.includes(r.role)
            ? 'Sai vai trò'
            : blocked.get(st.id);
      const skip = seen.has(r.studentCode)
        ? 'Trùng trong danh sách'
        : st && existing.has(st.id)
          ? 'Đã có trong hoạt động'
          : '';
      seen.add(r.studentCode);
      const meta = declaredMeta[idx];
      const warning = st && !error && !skip
        ? buildStudentMismatchWarning(st, meta?.declaredName, meta?.declaredClass)
        : undefined;
      return {
        ...r,
        fullName: st?.fullName,
        className: st?.class?.name || st?.class?.code || undefined,
        classCode: st?.class?.code || undefined,
        warning,
        status: error ? 'ERROR' : skip ? 'SKIPPED' : 'VALID',
        reason: error || skip,
        data: { role: r.role },
      };
    });
    const valid = previewItems.filter((r) => r.status === 'VALID');
    const previewKey = createHash('sha256')
      .update(
        JSON.stringify([
          actor.id,
          activity.termId,
          activityId,
          activity.criterionId,
          valid.map((r) => [r.studentCode, r.role]),
        ]),
      )
      .digest('hex');
    const errorCount = previewItems.filter((r) => r.status === 'ERROR').length;
    return {
      previewKey,
      termId: activity.termId,
      type: 'ACTIVITY',
      activityId,
      previewItems,
      validCount: valid.length,
      errorCount,
      skippedCount: rows.length - valid.length - errorCount,
      totalRows: rows.length,
      canCommit: !!valid.length,
    };
  }

  async addParticipant(activityId: string, dto: AddParticipantDto, actor: WorkflowActor) {
    return this.mutate(activityId, actor, 'ATTENDANCE_ADDED', async (tx, activity) => {
      const preview = await this.preview(activityId, [{ ...dto }], actor, activity.termId!, tx);
      if (!preview.validCount) throw new BadRequestException(preview.previewItems[0].reason);
      const student = await tx.user.findUnique({ where: { studentCode: dto.studentCode.trim() } });
      if (!student || student.role !== Role.STUDENT) throw new NotFoundException('Không tìm thấy sinh viên');
      await this.workflow.scope(actor, student.id, activity.termId!, tx);
      const existing = await tx.activityParticipant.findFirst({
        where: { activityId, studentId: student.id, status: { not: ActivityParticipantStatus.REVOKED } },
      });
      if (existing) throw new BadRequestException('Sinh viên đã có tên trong danh sách điểm danh');
      return tx.activityParticipant.create({
        data: {
          activityId,
          studentId: student.id,
          formRole: dto.formRole || 'THAM_GIA_CHINH',
          source: 'Nhập thủ công',
        },
        include: { student: { select: { id: true, fullName: true, studentCode: true } } },
      });
    });
  }

  async history(id: string, actor: WorkflowActor) {
    const activity = await this.prisma.activity.findUniqueOrThrow({ where: { id } });
    const filter = await this.participantFilter(activity, actor);
    const owner = actor.role === 'ADMIN' || activity.facultyId === actor.facultyId;
    const batches = owner
      ? await this.prisma.importBatch.findMany({
          where: { type: 'ACTIVITY', activityParticipants: { some: { activityId: id, ...filter } } },
          select: {
            id: true,
            source: true,
            importedAt: true,
            status: true,
            validRows: true,
            revokeReason: true,
          },
          orderBy: { importedAt: 'desc' },
        })
      : [];
    const logs = await this.prisma.auditLog.findMany({
      where: {
        entityType: 'Activity',
        entityId: id,
        ...(!owner ? { action: { in: ['ACTIVITY_CREATED', 'ACTIVITY_UPDATED'] } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { fullName: true } } },
      take: 200,
    });
    return {
      batches,
      events: logs.map((l) => {
        const data = l.newValue as Record<string, unknown> | null;
        return {
          id: l.id,
          action: l.action,
          createdAt: l.createdAt,
          actor: l.user?.fullName,
          count: data?.confirmedCount ?? data?.addedCount,
          reason: data?.reason,
          role: data?.formRole,
        };
      }),
    };
  }

  async getParticipants(activityId: string, actor: WorkflowActor, query: Record<string, string> = {}) {
    const activity = await this.prisma.activity.findUniqueOrThrow({ where: { id: activityId } });
    const scope = { activityId, ...(await this.participantFilter(activity, actor)) };
    const select = { id: true, fullName: true, studentCode: true, class: { select: { id: true, code: true, name: true } } };
    if (!query.page)
      return this.prisma.activityParticipant.findMany({
        where: scope,
        include: { student: { select } },
        orderBy: { createdAt: 'desc' },
      });
    const page = Number(query.page),
      pageSize = 25;
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      (query.status &&
        !Object.values(ActivityParticipantStatus).includes(query.status as ActivityParticipantStatus))
    )
      throw new BadRequestException('Bộ lọc không hợp lệ');
    const studentSearch = { contains: query.search, mode: 'insensitive' as const };
    const where: Prisma.ActivityParticipantWhereInput = {
      AND: [
        scope,
        query.status ? { status: query.status as ActivityParticipantStatus } : {},
        query.search
          ? {
              student: {
                OR: [
                  { studentCode: studentSearch },
                  { fullName: studentSearch },
                  { class: { is: { name: studentSearch } } },
                  { class: { is: { code: studentSearch } } },
                ],
              },
            }
          : {},
      ],
    };
    const [items, total, drafts] = await Promise.all([
      this.prisma.activityParticipant.findMany({
        where,
        include: { student: { select } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: pageSize,
        skip: (page - 1) * pageSize,
      }),
      this.prisma.activityParticipant.count({ where }),
      this.prisma.activityParticipant.findMany({
        where: { ...scope, status: 'DRAFT' },
        select: { id: true, studentId: true, revision: true, student: { select: { studentCode: true } } },
      }),
    ]);
    const ids = [...new Set([...items, ...drafts].map((r) => r.studentId))];
    const blocked = activity.termId ? await this.blockers(this.prisma, activity, ids) : new Map();
    return {
      items: items.map((r) => ({ ...r, blocker: blocked.get(r.studentId) })),
      total,
      pageSize,
      drafts: drafts.map((r) => ({
        id: r.id,
        revision: r.revision,
        studentCode: r.student.studentCode,
        blocker: blocked.get(r.studentId),
      })),
    };
  }

  async changeRole(activityId: string, id: string, formRole: string, revision: number, actor: WorkflowActor) {
    return this.mutate(activityId, actor, 'ATTENDANCE_ROLE_UPDATED', async (tx, a) => {
      const row = await tx.activityParticipant.findFirstOrThrow({ where: { id, activityId } });
      await this.workflow.scope(actor, row.studentId, a.termId!, tx);
      await this.ensureParticipantWritable(tx, a, row.studentId);
      if (row.status !== 'DRAFT' || row.revision !== revision)
        throw new ConflictException('Bản nháp đã thay đổi, hãy tải lại');
      const normalizedRole = normalizeActivityRole(formRole);
      return tx.activityParticipant.update({ where: { id }, data: { formRole: normalizedRole, revision: { increment: 1 } } });
    });
  }

  async batchAddParticipants(
    activityId: string,
    dto: BatchAttendanceDto,
    actor: WorkflowActor,
    externalTx?: Prisma.TransactionClient,
  ) {
    const execute = async (tx: Prisma.TransactionClient, activity: Activity) => {
      const participantItems =
        dto.participants && dto.participants.length > 0
          ? dto.participants
          : (dto.studentCodes || []).map((code) => ({ studentCode: code, formRole: dto.formRole }));

      if (dto.termId && dto.termId !== activity.termId)
        throw new BadRequestException('Hoạt động khác kỳ đang chọn');
      if (
        participantItems.some(
          (r) => typeof r?.studentCode !== 'string' || (r.formRole != null && typeof r.formRole !== 'string'),
        )
      )
        throw new BadRequestException('Dữ liệu MSSV và vai trò phải ở dạng văn bản');
      const preview = await this.preview(
        activityId,
        participantItems.map((r) => ({ ...r })),
        actor,
        activity.termId!,
        tx,
      );
      if (
        dto.previewKey &&
        (dto.previewKey !== preview.previewKey || preview.validCount !== participantItems.length)
      )
        throw new ConflictException('Danh sách đã thay đổi, cần xem trước lại');
      const allowed = new Set(
        preview.previewItems.filter((r) => r.status === 'VALID').map((r) => r.studentCode),
      );
      const codes = [...new Set(participantItems.map((c) => c.studentCode.trim()).filter(Boolean))];
      if (!codes.length) throw new BadRequestException('Danh sách MSSV không được trống');
      const filter = await this.participantFilter(activity, actor, tx);
      const scope =
        'studentId' in filter
          ? { id: filter.studentId }
          : 'student' in filter
            ? { class: filter.student!.class }
            : {};
      const students = await tx.user.findMany({
        where: { studentCode: { in: codes }, role: Role.STUDENT, ...scope },
        select: { id: true, studentCode: true },
      });
      const byCode = new Map(students.map((s) => [s.studentCode, s]));
      const existing = new Set(
        (
          await tx.activityParticipant.findMany({
            where: { activityId, status: { not: ActivityParticipantStatus.REVOKED } },
            select: { studentId: true },
          })
        ).map((p) => p.studentId),
      );
      const addedCodes = codes.filter(
        (c) => allowed.has(c) && byCode.has(c) && !existing.has(byCode.get(c)!.id),
      );
      const alreadyInListCodes = codes.filter((c) => byCode.has(c) && existing.has(byCode.get(c)!.id));
      const notFoundCodes = codes.filter((c) => !byCode.has(c));

      const roleMap = new Map<string, string | undefined>();
      for (const item of preview.previewItems) {
        if (item.status === 'VALID' && !roleMap.has(item.studentCode)) {
          roleMap.set(item.studentCode, item.role);
        }
      }

      if (!addedCodes.length && !alreadyInListCodes.length && !notFoundCodes.length)
        throw new BadRequestException(preview.previewItems[0]?.reason);
      await tx.activityParticipant.createMany({
        data: addedCodes.map((c) => ({
          activityId,
          studentId: byCode.get(c)!.id,
          formRole: roleMap.get(c) || dto.formRole || 'THAM_GIA_CHINH',
          source: dto.source || 'Import danh sách',
          batchId: dto.batchId || null,
        })),
        skipDuplicates: true,
      });
      return {
        success: true,
        rejected: preview.previewItems
          .filter((r) => r.status === 'ERROR')
          .map((r) => ({ rowIndex: r.rowIndex, reason: r.reason })),
        totalInput: codes.length,
        addedCount: addedCodes.length,
        addedCodes,
        alreadyInListCount: alreadyInListCodes.length,
        alreadyInListCodes,
        notFoundCount: notFoundCodes.length,
        notFoundCodes,
      };
    };

    if (externalTx) {
      const activity = await externalTx.activity.findUniqueOrThrow({ where: { id: activityId } });
      this.assertOwner(activity, actor);
      if (!activity.termId) throw new BadRequestException('Hoạt động lịch sử chưa gắn kỳ chỉ được tra cứu');
      const result = await execute(externalTx, activity);
      await externalTx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'ATTENDANCE_IMPORTED',
          entityType: 'Activity',
          entityId: activityId,
          oldValue: JSON.parse(JSON.stringify(activity)),
          newValue: JSON.parse(JSON.stringify(result)),
        },
      });
      return result;
    }

    return this.mutate(activityId, actor, 'ATTENDANCE_IMPORTED', (tx, activity) => execute(tx, activity));
  }

  async deleteParticipant(activityId: string, participantId: string, actor: WorkflowActor) {
    return this.mutate(activityId, actor, 'ATTENDANCE_REMOVED', async (tx, activity) => {
      const participant = await tx.activityParticipant.findUnique({ where: { id: participantId } });
      if (!participant || participant.activityId !== activityId)
        throw new NotFoundException('Không tìm thấy bản ghi điểm danh');
      if (participant.status !== ActivityParticipantStatus.DRAFT)
        throw new BadRequestException('Danh sách đã xác nhận không thể xóa; hãy thu hồi và nhập lý do');
      await this.workflow.scope(actor, participant.studentId, activity.termId!, tx);
      await this.ensureParticipantWritable(tx, activity, participant.studentId);
      await tx.activityParticipant.delete({ where: { id: participantId } });
      return {
        success: true,
        message: 'Đã xóa bản ghi điểm danh',
        participantId,
        studentId: participant.studentId,
      };
    });
  }

  async confirmParticipants(activityId: string, ids: string[], actor: WorkflowActor, revisions: number[]) {
    if (
      !ids?.length ||
      !Array.isArray(revisions) ||
      ids.length !== revisions.length ||
      new Set(ids).size !== ids.length
    )
      throw new BadRequestException('Chọn đúng phiên bản các bản nháp');
    return this.mutate(activityId, actor, 'ATTENDANCE_CONFIRMED', async (tx, a) => {
      await this.checkCriterion(tx, a.termId!, a.criterionId!);
      const filter = await this.participantFilter(a, actor, tx);
      const rows = await tx.activityParticipant.findMany({ where: { id: { in: ids }, activityId, ...filter } });
      const blocked = await this.blockers(
        tx,
        a,
        rows.map((r) => r.studentId),
      );
      const byId = new Map(rows.map((r) => [r.id, r]));
      const failures: { id: string; reason: string }[] = [];
      const valid = ids.flatMap((id, index) => {
        const row = byId.get(id);
        if (!row || row.status !== 'DRAFT' || row.revision !== revisions[index]) {
          failures.push({ id, reason: 'Bản nháp đã thay đổi hoặc không còn tồn tại' });
          return [];
        }
        const reason = blocked.get(row.studentId);
        if (reason) {
          failures.push({ id, reason });
          return [];
        }
        return [row];
      });
      if (valid.length) {
        const changed = await tx.activityParticipant.updateMany({
          where: { id: { in: valid.map((r) => r.id) }, status: 'DRAFT' },
          data: {
            status: 'CONFIRMED',
            confirmedById: actor.id,
            confirmedAt: new Date(),
            revision: { increment: 1 },
          },
        });
        if (changed.count !== valid.length) throw new ConflictException('Danh sách đã thay đổi');
        for (const row of valid) await this.recomputeActivityCriterion(tx, a, row.studentId);
        await tx.notification.createMany({
          data: valid.map((row) => ({
            userId: row.studentId,
            type: 'ATTENDANCE_CONFIRMED',
            eventKey: 'ATTENDANCE_CONFIRMED',
            dedupeKey: 'attendance:confirm:' + row.id,
            title: 'Đã xác nhận tham gia',
            content: a.name,
            targetPath: '/student/scores?termId=' + a.termId,
            metadata: { termId: a.termId, activityId: a.id },
          })),
        });
      }
      return { confirmedCount: valid.length, studentIds: valid.map((r) => r.studentId), failures };
    });
  }

  async revokeParticipant(activityId: string, participantId: string, reason: string, actor: WorkflowActor) {
    return this.mutate(activityId, actor, 'ATTENDANCE_REVOKED', async (tx, activity) => {
      const participant = await tx.activityParticipant.findUnique({ where: { id: participantId } });
      if (!participant || participant.activityId !== activityId)
        throw new NotFoundException('Không tìm thấy bản ghi điểm danh');
      if (reason.trim().length < 5) throw new BadRequestException('Lý do cần ít nhất 5 ký tự');
      if (participant.status !== ActivityParticipantStatus.CONFIRMED)
        throw new BadRequestException('Chỉ có thể thu hồi bản ghi đã xác nhận');
      await this.workflow.scope(actor, participant.studentId, activity.termId!, tx);
      await this.ensureParticipantWritable(tx, activity, participant.studentId);
      await tx.activityParticipant.update({
        where: { id: participantId },
        data: {
          status: ActivityParticipantStatus.REVOKED,
          revokedAt: new Date(),
          revokeReason: reason.trim(),
          revision: { increment: 1 },
        },
      });
      await this.recomputeActivityCriterion(tx, activity, participant.studentId);
      await tx.notification.create({
        data: {
          userId: participant.studentId,
          type: 'ATTENDANCE_REVOKED',
          eventKey: 'ATTENDANCE_REVOKED',
          dedupeKey: 'attendance:revoke:' + participant.id,
          title: 'Đã thu hồi xác nhận tham gia',
          content: activity.name + ' · ' + reason.trim(),
          targetPath: '/student/scores?termId=' + activity.termId,
          metadata: { termId: activity.termId, activityId },
        },
      });
      return {
        participantId,
        studentId: participant.studentId,
        reason: reason.trim(),
        status: ActivityParticipantStatus.REVOKED,
      };
    });
  }

  async delete(id: string, actor: WorkflowActor) {
    return this.mutate(id, actor, 'ACTIVITY_DELETED', async (tx) => {
      const activity = await tx.activity.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { participants: true, evidences: true } } },
      });
      if (activity._count.participants || activity._count.evidences)
        throw new BadRequestException('Hoạt động đã có minh chứng hoặc điểm danh; giữ lại để truy vết');
      await tx.activity.delete({ where: { id } });
      return { success: true, message: 'Đã xóa hoạt động' };
    });
  }
}
