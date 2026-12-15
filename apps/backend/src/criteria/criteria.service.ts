import { isCorrectionOnly } from "../evaluation-workflow/workflow-lock.helper";
import { isDeepStrictEqual } from 'node:util';
import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { CreateTermDto, UpdateTermDto, CreateCriterionDto, UpdateCriterionDto } from './dto/criteria.dto';
import { Prisma, RubricVersionStatus, TermStatus } from '@prisma/client';
import { WorkflowService } from '../evaluation-workflow/workflow.service';
import { DUT_RUBRIC_CATEGORIES, DUT_RUBRIC_CRITERIA } from './dut-rubric';
import { normalizeActivityRole } from '../activities/activity-aggregator';

type RubricDefinition = {
  categories: Array<{
    code: string; name: string; maxScore: number; position: number;
    criteria: Array<{
      code: string;
      name: string;
      description: string;
      maxScore: number;
      scoringConfig: Record<string, unknown>;
      rolesScore?: Record<string, number> | null;
      minScore?: number;
      regulationDocumentId?: string | null;
    }>;
  }>;
};

const compareCriterionCodes = <T extends { code: string }>(criteria: T[]) =>
  [...criteria].sort((left, right) => left.code.localeCompare(right.code, 'vi', { numeric: true }));

const isPrismaNull = (val: unknown): boolean =>
  val === null ||
  val === undefined ||
  val === Prisma.JsonNull ||
  val === Prisma.DbNull;

export function validateRolesScoreConfig(
  criterionCode: string,
  rolesScore: unknown,
  isPublishing = false
): void {
  const raw = !isPrismaNull(rolesScore) ? rolesScore : null;

  if (!raw) {
    if (isPublishing) {
      throw new BadRequestException(
        `Mục ${criterionCode} yêu cầu cấu hình bảng điểm vai trò rolesScore trước khi ban hành (cần đủ: Tham gia, Ban tổ chức, Cổ vũ)`
      );
    }
    return;
  }

  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequestException(`Mục ${criterionCode} có cấu hình rolesScore không hợp lệ`);
  }

  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) {
    if (isPublishing) {
      throw new BadRequestException(
        `Mục ${criterionCode} yêu cầu cấu hình bảng điểm vai trò rolesScore trước khi ban hành (cần đủ: Tham gia, Ban tổ chức, Cổ vũ)`
      );
    }
    return;
  }

  const isNonNegativeNumber = (val: unknown): val is number =>
    typeof val === 'number' && Number.isFinite(val) && val >= 0;

  // 1. Kiểm tra từng entry: key không rỗng, điểm là số không âm
  const canonicalMap = new Map<string, Array<{ rawKey: string; score: number }>>();

  for (const [rawKey, pts] of entries) {
    const key = rawKey.trim();
    if (!key) {
      throw new BadRequestException(`Mục ${criterionCode} có vai trò rỗng trong rolesScore`);
    }
    if (!isNonNegativeNumber(pts)) {
      throw new BadRequestException(
        `Mục ${criterionCode} có điểm vai trò rolesScore không hợp lệ (phải là số không âm)`
      );
    }
    const canonical = normalizeActivityRole(key);
    if (!canonicalMap.has(canonical)) {
      canonicalMap.set(canonical, []);
    }
    canonicalMap.get(canonical)!.push({ rawKey: key, score: pts });
  }

  // 2. Kiểm tra alias mâu thuẫn (cùng vai trò nhưng điểm khác nhau, ví dụ CO_VU: 2.5 vs CHEERLEADER: 3)
  for (const [canonical, list] of canonicalMap.entries()) {
    if (list.length > 1) {
      const firstScore = list[0].score;
      for (let i = 1; i < list.length; i++) {
        if (Math.abs(list[i].score - firstScore) > 0.0001) {
          throw new BadRequestException(
            `Mục ${criterionCode} có alias điểm vai trò mâu thuẫn cho vai trò ${canonical}: ${list[0].rawKey} (${firstScore}đ) khác ${list[i].rawKey} (${list[i].score}đ)`
          );
        }
      }
    }
  }

  // 3. Khi ban hành (isPublishing = true): bắt buộc đủ 3 vai trò PARTICIPANT, ORGANIZER, CHEERLEADER
  if (isPublishing) {
    const requiredRoles = ['PARTICIPANT', 'ORGANIZER', 'CHEERLEADER'];
    for (const reqRole of requiredRoles) {
      if (!canonicalMap.has(reqRole)) {
        throw new BadRequestException(
          `Mục ${criterionCode} thiếu điểm vai trò ${reqRole} trước khi ban hành (cần đủ: Tham gia, Ban tổ chức, Cổ vũ)`
        );
      }
    }
  }
}

export function validateScoringConfig(
  criterionCode: string,
  maxScore: number,
  config: Record<string, unknown>,
  rolesScore?: unknown,
  isPublishing = false
): void {
  const allowedKinds = new Set([
    'manual_verified', 'attendance_penalty', 'group_penalty', 'conduct_penalty',
    'leadership_duty', 'academic_effort', 'verified_boolean', 'award_tier',
    'activity_threshold', 'all_conditions', 'community_activity_tier',
  ]);
  if (typeof config.kind !== 'string' || !allowedKinds.has(config.kind)) {
    throw new BadRequestException(`Quy tắc tính điểm mục ${criterionCode} có kind '${config.kind}' chưa được Backend hỗ trợ`);
  }
  if (!Array.isArray(config.requiredData) || config.requiredData.length === 0 || !config.requiredData.every((item) => typeof item === 'string' && item.trim())) {
    throw new BadRequestException(`Quy tắc tính điểm mục ${criterionCode} phải có danh sách requiredData hợp lệ`);
  }

  const isNonNegativeNumber = (val: unknown): val is number =>
    typeof val === 'number' && Number.isFinite(val) && val >= 0;

  // Validate rolesScore (hỗ trợ cả criterion.rolesScore và config.rolesScore, bỏ qua Prisma.JsonNull)
  const rawRolesScore = !isPrismaNull(rolesScore) ? rolesScore : config.rolesScore;
  const effectiveRolesScore = !isPrismaNull(rawRolesScore) ? rawRolesScore : null;

  if (config.kind === 'community_activity_tier') {
    validateRolesScoreConfig(criterionCode, effectiveRolesScore, isPublishing);
  } else if (effectiveRolesScore) {
    validateRolesScoreConfig(criterionCode, effectiveRolesScore, false);
  }

  switch (config.kind) {
    case 'attendance_penalty': {
      if (!isNonNegativeNumber(config.baseScore)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu baseScore là số không âm`);
      }
      if (!isNonNegativeNumber(config.examBanPenalty)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu examBanPenalty là số không âm`);
      }
      if (!isNonNegativeNumber(config.warningPenalty)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu warningPenalty là số không âm`);
      }
      const required = ['examBans', 'classWarnings'];
      for (const req of required) {
        if (!config.requiredData.includes(req)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData '${req}'`);
        }
      }
      break;
    }
    case 'group_penalty': {
      if (!isNonNegativeNumber(config.baseScore)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu baseScore là số không âm`);
      }
      if (!isNonNegativeNumber(config.unexcusedPenalty)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu unexcusedPenalty là số không âm`);
      }
      if (!isNonNegativeNumber(config.excusedPenaltyFromSecond)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu excusedPenaltyFromSecond là số không âm`);
      }
      const required = ['unexcusedAbsences', 'excusedAbsences', 'missedGroupDeadlines'];
      for (const req of required) {
        if (!config.requiredData.includes(req)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData '${req}'`);
        }
      }
      break;
    }
    case 'conduct_penalty': {
      if (!isNonNegativeNumber(config.baseScore)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu baseScore là số không âm`);
      }
      const required = [
        'tuitionCompliance', 'studentWeekParticipation', 'disciplinaryViolation',
        'nonCauseAccountLocks', 'classTaskFailures', 'unexcusedClassMeetingAbsences',
        'excusedClassMeetingAbsences', 'requiredSurveyParticipation',
      ];
      for (const req of required) {
        if (!config.requiredData.includes(req)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData '${req}'`);
        }
      }
      break;
    }
    case 'leadership_duty': {
      if (!isNonNegativeNumber(config.passScore)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu passScore là số không âm`);
      }
      const required = ['leadershipRole', 'collectiveApprovalPercent', 'advisorConfirmation'];
      for (const req of required) {
        if (!config.requiredData.includes(req)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData '${req}'`);
        }
      }
      break;
    }
    case 'verified_boolean': {
      if (!isNonNegativeNumber(config.passScore)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu passScore là số không âm`);
      }
      break;
    }
    case 'award_tier': {
      if (!config.scores || typeof config.scores !== 'object' || Array.isArray(config.scores)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu scores là một object bảng điểm`);
      }
      const entries = Object.entries(config.scores);
      if (entries.length === 0 || !entries.every(([, score]) => isNonNegativeNumber(score))) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) có cấu hình scores không hợp lệ`);
      }
      if (!config.requiredData.includes('awardTier')) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData 'awardTier'`);
      }
      break;
    }
    case 'activity_threshold': {
      if (!Array.isArray(config.tiers) || config.tiers.length === 0) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu tiers là danh sách không rỗng`);
      }
      for (const tier of config.tiers as any[]) {
        if (!tier || typeof tier !== 'object' || !isNonNegativeNumber(tier.min) || !isNonNegativeNumber(tier.score)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) có bậc tiers không hợp lệ`);
        }
      }
      if (config.cheerleaderMultiplier !== undefined && (!isNonNegativeNumber(config.cheerleaderMultiplier) || config.cheerleaderMultiplier <= 0 || config.cheerleaderMultiplier > 1)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) có cheerleaderMultiplier không hợp lệ (phải trong (0, 1])`);
      }
      if (!config.requiredData.includes('verifiedActivityCount')) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData 'verifiedActivityCount'`);
      }
      break;
    }
    case 'community_activity_tier': {
      if (!Array.isArray(config.tiers) || config.tiers.length === 0) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu tiers là danh sách không rỗng`);
      }
      for (const tier of config.tiers as any[]) {
        if (!tier || typeof tier !== 'object' || !isNonNegativeNumber(tier.minCount) || !isNonNegativeNumber(tier.minPoints) || !isNonNegativeNumber(tier.score)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) có bậc tiers không hợp lệ`);
        }
      }
      const required = ['verifiedActivityCount', 'convertedCommunityPoints'];
      for (const req of required) {
        if (!config.requiredData.includes(req)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData '${req}'`);
        }
      }
      break;
    }
    case 'all_conditions': {
      if (!isNonNegativeNumber(config.passScore) || !isNonNegativeNumber(config.failScore)) {
        throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) yêu cầu passScore và failScore là số không âm`);
      }
      const required = ['healthInsurance', 'residenceDeclaration', 'communityViolations'];
      for (const req of required) {
        if (!config.requiredData.includes(req)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData '${req}'`);
        }
      }
      break;
    }
    case 'academic_effort': {
      const required = ['academicTier', 'improvedFromPreviousTerm', 'academicWarning'];
      for (const req of required) {
        if (!config.requiredData.includes(req)) {
          throw new BadRequestException(`Mục ${criterionCode} (${config.kind}) thiếu requiredData '${req}'`);
        }
      }
      break;
    }
    case 'manual_verified': {
      break;
    }
  }
}

function validateRubricDefinition(value: unknown, isPublishing = false): asserts value is RubricDefinition {
  if (!value || typeof value !== 'object' || !Array.isArray((value as any).categories) || !(value as any).categories.length) {
    throw new BadRequestException('Rubric phải có ít nhất một khung điểm');
  }
  const definition = value as RubricDefinition;
  const categoryCodes = new Set<string>();
  const allCriterionCodes = new Set<string>();
  let total = 0;
  for (const category of definition.categories) {
    if (!category.code?.trim() || !category.name?.trim() || categoryCodes.has(category.code)) throw new BadRequestException('Mã và tên khung phải có giá trị, mã khung không được trùng');
    categoryCodes.add(category.code);
    if (!Number.isFinite(category.maxScore) || category.maxScore < 0 || !Array.isArray(category.criteria) || category.criteria.length === 0) throw new BadRequestException(`Khung ${category.code} có cấu hình điểm không hợp lệ`);
    let categoryTotal = 0;
    for (const criterion of category.criteria) {
      if (!criterion.code?.trim() || !criterion.name?.trim() || !criterion.description?.trim() || allCriterionCodes.has(criterion.code)) throw new BadRequestException(`Mã, tên, mô tả tiêu chí trong ${category.code} phải hợp lệ và mã không được trùng`);
      allCriterionCodes.add(criterion.code);
      if (!Number.isFinite(criterion.maxScore) || criterion.maxScore < 0) throw new BadRequestException(`Điểm tối đa của mục ${criterion.code} không hợp lệ`);
      const config = criterion.scoringConfig;
      if (!config || typeof config !== 'object' || Array.isArray(config)) throw new BadRequestException(`Quy tắc tính điểm mục ${criterion.code} chưa hợp lệ hoặc chưa được Backend hỗ trợ`);
      validateScoringConfig(criterion.code, criterion.maxScore, config as Record<string, unknown>, criterion.rolesScore, isPublishing);
      categoryTotal += criterion.maxScore;
    }
    if (Math.abs(categoryTotal - category.maxScore) > 0.001) throw new BadRequestException(`Tổng điểm tiêu chí của khung ${category.code} (${categoryTotal}) phải bằng ${category.maxScore}`);
    total += category.maxScore;
  }
  if (Math.abs(total - 100) > 0.001) throw new BadRequestException(`Tổng điểm toàn rubric phải bằng 100; hiện là ${total}`);
}

@Injectable()
export class CriteriaService {
  constructor(private prisma: PrismaService, private workflow: WorkflowService) {}

  // ==========================================
  // CRITERIA
  // ==========================================
  async getCriteria(termId?: string) {
    if (termId) return this.getRubric(termId);
    return this.prisma.criterion.findMany({
      where: { rubricVersionId: null },
      orderBy: { code: 'asc' },
    });
  }

  async getRubric(termId: string) {
    const version = await this.prisma.rubricVersion.findFirst({
      where: { termId, status: 'PUBLISHED' },
      include: {
        term: { select: { id: true, name: true, status: true } },
        categories: {
          orderBy: { position: 'asc' },
          include: { criteria: true },
        },
      },
      orderBy: { version: 'desc' },
    });
    if (!version) return { rubricVersion: null, termId, categories: [], criteria: [] };
    return {
      rubricVersion: { id: version.id, version: version.version, status: version.status, source: version.source, publishedAt: version.publishedAt },
      term: version.term,
      categories: version.categories.map(({ id, code, name, maxScore, position, criteria }) => ({ id, key: code, name, maxScore, position, criteria: compareCriterionCodes(criteria) })),
      criteria: version.categories.flatMap((category) => compareCriterionCodes(category.criteria)),
    };
  }

  async getRubricTemplates() {
    return this.prisma.rubricTemplate.findMany({
      orderBy: { createdAt: 'asc' },
      include: { versions: { orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, publishedAt: true, sourceDescription: true, changeNote: true, createdAt: true } } },
    });
  }

  async getRubricTemplateVersion(versionId: string) {
    const version = await this.prisma.rubricTemplateVersion.findUnique({ where: { id: versionId }, include: { template: true } });
    if (!version) throw new NotFoundException('Không tìm thấy phiên bản bộ tiêu chí chuẩn');
    return version;
  }

  async createRubricTemplateDraft(actorId: string) {
    const template = await this.prisma.rubricTemplate.findUnique({ where: { code: 'DUT_DEFAULT' } });
    if (!template) throw new NotFoundException('Chưa có bộ tiêu chí chuẩn. Hãy áp dụng migration rubric trước.');
    const latestDraft = await this.prisma.rubricTemplateVersion.findFirst({ where: { templateId: template.id, status: RubricVersionStatus.DRAFT }, orderBy: { version: 'desc' } });
    if (latestDraft) throw new BadRequestException('Đã có bản nháp bộ chuẩn. Hãy tiếp tục chỉnh bản nháp đó.');
    const current = await this.prisma.rubricTemplateVersion.findFirst({ where: { templateId: template.id, status: RubricVersionStatus.PUBLISHED }, orderBy: { version: 'desc' } });
    if (!current) throw new NotFoundException('Bộ chuẩn chưa có phiên bản đã ban hành');
    return this.auditMaster(actorId, 'RubricTemplateVersion', null, 'RUBRIC_TEMPLATE_DRAFT_CREATED', async tx => tx.rubricTemplateVersion.create({
      data: { templateId: template.id, version: (await tx.rubricTemplateVersion.aggregate({ where: { templateId: template.id }, _max: { version: true } }))._max.version! + 1, status: RubricVersionStatus.DRAFT, definition: current.definition as Prisma.InputJsonValue, sourceDescription: `Sao chép từ bộ chuẩn v${current.version}` },
    }));
  }

  async updateRubricTemplateDraft(versionId: string, definition: unknown, actorId: string, changeNote?: string) {
    const version = await this.prisma.rubricTemplateVersion.findUnique({ where: { id: versionId } });
    if (!version) throw new NotFoundException('Không tìm thấy phiên bản bộ tiêu chí');
    if (version.status !== RubricVersionStatus.DRAFT) throw new BadRequestException('Chỉ được chỉnh sửa phiên bản Nháp');
    validateRubricDefinition(definition);
    return this.auditMaster(actorId, 'RubricTemplateVersion', versionId, 'RUBRIC_TEMPLATE_UPDATED', tx => tx.rubricTemplateVersion.update({ where: { id: versionId }, data: { definition: definition as Prisma.InputJsonValue, changeNote: changeNote?.trim() || null } }));
  }

  async publishRubricTemplateDraft(versionId: string, actorId: string) {
    const draft = await this.prisma.rubricTemplateVersion.findUnique({ where: { id: versionId } });
    if (!draft) throw new NotFoundException('Không tìm thấy phiên bản bộ tiêu chí');
    if (draft.status !== RubricVersionStatus.DRAFT) throw new BadRequestException('Chỉ có thể ban hành phiên bản Nháp');
    validateRubricDefinition(draft.definition, true);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "RubricTemplate" WHERE "id" = ${draft.templateId} FOR UPDATE`;
      const current = await tx.rubricTemplateVersion.findUniqueOrThrow({ where: { id: versionId } });
      if (current.status !== 'DRAFT') throw new BadRequestException('Phiên bản đã được ban hành');
      validateRubricDefinition(current.definition, true);
      await tx.auditLog.create({ data: { userId: actorId, action: 'RUBRIC_TEMPLATE_PUBLISHED', entityType: 'RubricTemplateVersion', entityId: versionId, oldValue: { status: 'DRAFT' }, newValue: { status: 'PUBLISHED', version: current.version } } });
      await tx.rubricTemplateVersion.updateMany({ where: { templateId: draft.templateId, status: RubricVersionStatus.PUBLISHED }, data: { status: RubricVersionStatus.ARCHIVED } });
      return tx.rubricTemplateVersion.update({ where: { id: versionId }, data: { status: RubricVersionStatus.PUBLISHED, publishedAt: new Date() } });
    });
  }

  async getTermRubric(termId: string) {
    const term = await this.prisma.term.findUnique({ where: { id: termId }, select: { id: true, name: true, code: true, status: true } });
    if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
    const version = await this.prisma.rubricVersion.findFirst({ where: { termId }, orderBy: { version: 'desc' }, include: { sourceTemplateVersion: { select: { id: true, version: true, status: true } }, categories: { orderBy: { position: 'asc' }, include: { criteria: true } } } });
    return { term, rubricVersion: version, definition: version ? { categories: version.categories.map((category) => ({ code: category.code, name: category.name, maxScore: category.maxScore, position: category.position, criteria: compareCriterionCodes(category.criteria).map((criterion) => ({ code: criterion.code, name: criterion.name, description: criterion.description, maxScore: criterion.maxScore, minScore: criterion.minScore, regulationDocumentId: criterion.regulationDocumentId, scoringConfig: criterion.scoringConfig, rolesScore: !isPrismaNull((criterion as any).rolesScore) ? (criterion as any).rolesScore : null })) })) } : null };
  }

  async createTermRubricDraft(termId: string, source: { type: 'DEFAULT' | 'TERM'; sourceTermId?: string }, actorId: string) {
    const term = await this.prisma.term.findUnique({ where: { id: termId } });
    if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
    if (term.status === TermStatus.CLOSED) throw new BadRequestException('Không thể tạo phiên bản cho kỳ đã chốt');
    const [existingVersions, evidenceCount, assessmentCount] = await Promise.all([
      this.prisma.rubricVersion.count({ where: { termId } }),
      this.prisma.evidence.count({ where: { termId } }),
      this.prisma.criterionAssessment.count({ where: { termId } }),
    ]);
    if (existingVersions) throw new BadRequestException('Kỳ này đã có phiên bản rubric; không thể ghi đè lịch sử');
    if (evidenceCount || assessmentCount) throw new BadRequestException('Kỳ đã có minh chứng hoặc điểm; không thể áp dụng rubric mới hồi tố');
    let definition: unknown;
    let sourceTemplateVersionId: string | undefined;
    let sourceTermCode: string | undefined;
    let sourceLabel: string;
    if (source.type === 'DEFAULT') {
      const template = await this.prisma.rubricTemplate.findUnique({ where: { code: 'DUT_DEFAULT' }, include: { versions: { where: { status: RubricVersionStatus.PUBLISHED }, orderBy: { version: 'desc' }, take: 1 } } });
      const templateVersion = template?.versions[0];
      if (!templateVersion) throw new NotFoundException('Chưa có bộ chuẩn đã ban hành');
      definition = templateVersion.definition;
      sourceTemplateVersionId = templateVersion.id;
      sourceLabel = `DUT_DEFAULT v${templateVersion.version}`;
    } else {
      if (!source.sourceTermId || source.sourceTermId === termId) throw new BadRequestException('Hãy chọn kỳ nguồn hợp lệ');
      const sourceTerm = await this.prisma.term.findUnique({ where: { id: source.sourceTermId } });
      const sourceVersion = await this.prisma.rubricVersion.findFirst({ where: { termId: source.sourceTermId, status: RubricVersionStatus.PUBLISHED }, orderBy: { version: 'desc' }, include: { categories: { orderBy: { position: 'asc' }, include: { criteria: { orderBy: { code: 'asc' } } } } } });
      if (!sourceTerm || !sourceVersion) throw new NotFoundException('Kỳ nguồn chưa có rubric đã ban hành');
      sourceTermCode = sourceTerm.code;
      sourceLabel = `Kế thừa kỳ ${sourceTerm.code} · phiên bản ${sourceVersion.version}`;
      definition = {
        categories: sourceVersion.categories.map((category) => ({
          code: category.code,
          name: category.name,
          maxScore: category.maxScore,
          position: category.position,
          criteria: category.criteria.map((criterion) => ({
            code: criterion.code,
            name: criterion.name,
            description: criterion.description,
            maxScore: criterion.maxScore,
            minScore: criterion.minScore,
            regulationDocumentId: criterion.regulationDocumentId,
            scoringConfig: criterion.scoringConfig,
            rolesScore: !isPrismaNull((criterion as any).rolesScore) ? (criterion as any).rolesScore : null,
          })),
        })),
      };
    }
    validateRubricDefinition(definition);
    await this.prisma.$transaction(async tx => {
      const current = await this.workflow.lock(tx, termId);
      if (current.correctionOnly || current.status === TermStatus.CLOSED) throw new BadRequestException('Không thể tạo phiên bản cho kỳ đã chốt');
      if (await tx.rubricVersion.count({ where: { termId } })) throw new BadRequestException('Kỳ này đã có phiên bản rubric');
      await this.assertRubricUnused(tx, termId);
      const id = await this.persistTermRubric(tx, termId, definition as RubricDefinition, { source: sourceLabel, sourceTemplateVersionId, sourceTermCode });
      await tx.auditLog.create({ data: { userId: actorId, action: 'TERM_RUBRIC_DRAFT_CREATED', entityType: 'RubricVersion', entityId: id, newValue: { termId, sourceLabel } } });
    });
    return this.getTermRubric(termId);
  }

  private async assertRubricUnused(tx: Prisma.TransactionClient, termId: string) {
    const where = { termId };
    const counts = await Promise.all([
      tx.criterionAssessment.count({ where }),
      tx.evidence.count({ where }),
      tx.assessmentSubmission.count({ where }),
      tx.assessmentHandoff.count({ where }),
      tx.assessmentPublication.count({ where }),
    ]);
    if (counts.some(count => count > 0)) {
      throw new BadRequestException('Kỳ đã sử dụng rubric; không thể thay đổi hoặc áp dụng phiên bản mới hồi tố');
    }
  }

  private async persistTermRubric(
    tx: Prisma.TransactionClient,
    termId: string,
    definition: RubricDefinition,
    options: Pick<Prisma.RubricVersionUncheckedCreateInput, 'source' | 'sourceTemplateVersionId' | 'sourceTermCode' | 'version' | 'status' | 'publishedAt' | 'changeNote'>,
  ) {
    const version = await tx.rubricVersion.create({ data: { termId, version: 1, status: RubricVersionStatus.DRAFT, ...options } });
    await this.persistTermRubricContents(tx, version.id, definition);
    return version.id;
  }

  private async persistTermRubricContents(tx: Prisma.TransactionClient, versionId: string, definition: RubricDefinition) {
    for (const category of definition.categories) {
      const createdCategory = await tx.rubricCategory.create({ data: { rubricVersionId: versionId, code: category.code, name: category.name, maxScore: category.maxScore, position: category.position } });
      await tx.criterion.createMany({
        data: category.criteria.map(criterion => ({
          rubricVersionId: versionId,
          categoryId: createdCategory.id,
          code: criterion.code,
          name: criterion.name,
          description: criterion.description,
          minScore: criterion.minScore ?? 0,
          maxScore: criterion.maxScore,
          category: category.code,
          regulationDocumentId: criterion.regulationDocumentId ?? null,
          scoringConfig: criterion.scoringConfig as Prisma.InputJsonValue,
          rolesScore: criterion.rolesScore ? (criterion.rolesScore as Prisma.InputJsonValue) : Prisma.JsonNull,
        })),
      });
    }
  }

  async updateTermRubricDraft(termId: string, definition: unknown, actorId: string, changeNote?: string) {
    validateRubricDefinition(definition);
    await this.prisma.$transaction(async tx => {
      const term = await this.workflow.lock(tx, termId);
      const current = await tx.rubricVersion.findFirst({
        where: { termId }, orderBy: { version: 'desc' },
        include: { categories: { include: { criteria: true } } },
      });
      if (!current) throw new NotFoundException('Kỳ này chưa có rubric');
      if (term.status !== TermStatus.UPCOMING || current.status === RubricVersionStatus.ARCHIVED) {
        throw new BadRequestException('Chỉ sửa được rubric trong kỳ chưa mở');
      }
      await this.assertRubricUnused(tx, termId);

      const previousCriteria = new Map(current.categories.flatMap(category => category.criteria.map(criterion => [criterion.code, criterion] as const)));
      const normalized: RubricDefinition = {
        categories: definition.categories.map(category => ({
          ...category,
          criteria: category.criteria.map(criterion => {
            const previous = previousCriteria.get(criterion.code);
            return {
              ...criterion,
              minScore: previous?.minScore ?? 0,
              regulationDocumentId: previous?.regulationDocumentId ?? null,
            };
          }),
        })),
      };

      const note = changeNote?.trim() || null;
      let versionId = current.id;
      let action = 'TERM_RUBRIC_UPDATED';
      if (current.status === RubricVersionStatus.PUBLISHED) {
        const comparable = (categories: RubricDefinition['categories']) => categories.map(category => ({
          code: category.code, name: category.name, maxScore: category.maxScore, position: category.position,
          criteria: compareCriterionCodes(category.criteria).map(criterion => ({
            code: criterion.code, name: criterion.name, description: criterion.description, maxScore: criterion.maxScore,
            scoringConfig: criterion.scoringConfig, rolesScore: criterion.rolesScore ?? null,
          })),
        })).sort((left, right) => left.position - right.position || left.code.localeCompare(right.code));
        if (isDeepStrictEqual(comparable(normalized.categories), comparable(current.categories as unknown as RubricDefinition['categories']))) return;

        versionId = await this.persistTermRubric(tx, termId, normalized, {
          version: current.version + 1,
          source: current.source,
          sourceTemplateVersionId: current.sourceTemplateVersionId,
          sourceTermCode: current.sourceTermCode,
          changeNote: note,
        });
        action = 'TERM_RUBRIC_DRAFT_CREATED';
      } else {
        const criterionIds = [...previousCriteria.values()].map(criterion => criterion.id);
        await tx.aiSuggestion.updateMany({ where: { criterionId: { in: criterionIds } }, data: { criterionId: null } });
        await tx.review.updateMany({ where: { criterionId: { in: criterionIds } }, data: { criterionId: null } });
        await tx.criterion.deleteMany({ where: { rubricVersionId: current.id } });
        await tx.rubricCategory.deleteMany({ where: { rubricVersionId: current.id } });
        await this.persistTermRubricContents(tx, current.id, normalized);
        await tx.rubricVersion.update({ where: { id: current.id }, data: { changeNote: note } });
      }
      await tx.auditLog.create({ data: { userId: actorId, action, entityType: 'RubricVersion', entityId: versionId, newValue: { termId, previousVersionId: current.id, definition: normalized as Prisma.InputJsonValue, changeNote: note } } });
    });
    return this.getTermRubric(termId);
  }

  async publishTermRubric(termId: string, actorId: string) {
    return this.prisma.$transaction(async tx => {
      const term = await this.workflow.lock(tx, termId);
      if (term.status !== TermStatus.UPCOMING) throw new BadRequestException('Chỉ ban hành rubric cho kỳ chưa mở');
      const draft = await tx.rubricVersion.findFirst({ where: { termId }, orderBy: { version: 'desc' }, include: { categories: { include: { criteria: true } } } });
      if (!draft) throw new NotFoundException('Kỳ này chưa có bản nháp rubric');
      if (draft.status !== RubricVersionStatus.DRAFT) throw new BadRequestException('Chỉ có thể ban hành phiên bản Nháp');
      await this.assertRubricUnused(tx, termId);
      validateRubricDefinition({
        categories: draft.categories.map(category => ({
          ...category,
          criteria: category.criteria.map(criterion => ({
            ...criterion,
            scoringConfig: criterion.scoringConfig as Record<string, unknown>,
            rolesScore: !isPrismaNull(criterion.rolesScore) ? criterion.rolesScore : null,
          })),
        })),
      }, true);
      await tx.rubricVersion.updateMany({
        where: { termId, status: RubricVersionStatus.PUBLISHED },
        data: { status: RubricVersionStatus.ARCHIVED },
      });
      const published = await tx.rubricVersion.update({ where: { id: draft.id }, data: { status: RubricVersionStatus.PUBLISHED, publishedAt: new Date() } });
      await tx.auditLog.create({ data: { userId: actorId, action: 'TERM_RUBRIC_PUBLISHED', entityType: 'RubricVersion', entityId: draft.id, oldValue: { status: draft.status }, newValue: { termId, status: published.status, version: published.version } } });
      return published;
    });
  }

  async createCriterion(dto: CreateCriterionDto) {
    const existing = await this.prisma.criterion.findFirst({ where: { code: dto.code, rubricVersionId: null } });
    if (existing) throw new BadRequestException(`Tiêu chí mã ${dto.code} đã tồn tại`);

    return this.prisma.criterion.create({
      data: {
        code: dto.code,
        name: dto.name,
        description: dto.description,
        maxScore: dto.maxScore,
        category: dto.category,
      },
    });
  }

  async updateCriterion(id: string, dto: UpdateCriterionDto) {
    const existing = await this.prisma.criterion.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Không tìm thấy tiêu chí');
    if (existing.rubricVersionId) throw new BadRequestException('Tiêu chí thuộc rubric phiên bản; chỉ sửa bằng trình chỉnh sửa bản nháp');

    return this.prisma.criterion.update({
      where: { id },
      data: dto,
    });
  }

  async deleteCriterion(id: string) {
    const crit = await this.prisma.criterion.findUnique({ where: { id } });
    if (!crit) throw new NotFoundException('Không tìm thấy tiêu chí');
    if (crit.rubricVersionId) throw new BadRequestException('Không xóa tiêu chí thuộc rubric phiên bản');

    await this.prisma.$transaction([
      this.prisma.aiSuggestion.updateMany({ where: { criterionId: id }, data: { criterionId: null } }),
      this.prisma.review.updateMany({ where: { criterionId: id }, data: { criterionId: null } }),
      this.prisma.criterion.delete({ where: { id } }),
    ]);

    return { success: true, message: 'Đã xóa tiêu chí thành công' };
  }

  // ==========================================
  // TERMS
  // ==========================================
  async getTerms() {
    const terms = await this.prisma.term.findMany({
      orderBy: { startDate: 'desc' },
      include: { rubricVersions: { select: { id: true, version: true, status: true, publishedAt: true }, orderBy: { version: 'desc' } } },
    });
    const events = await this.prisma.auditLog.findMany({
      where: { entityType: 'Term', action: 'TERM_REOPENED', entityId: { in: terms.filter(t => t.status === 'REVIEWING').map(t => t.id) } },
      select: { entityId: true },
    });
    const reopened = new Set(events.map(e => e.entityId));
    return terms.map(t => ({ ...t, correctionOnly: reopened.has(t.id) }));
  }

  async getActiveTerm() {
    const term = await this.prisma.term.findFirst({
      where: { status: TermStatus.ACTIVE },
      orderBy: { startDate: 'desc' },
    });
    if (!term) {
      // Fallback lấy kỳ mới nhất
      return this.prisma.term.findFirst({
        orderBy: { startDate: 'desc' },
      });
    }
    return term;
  }

  private validateTermDates(values: { startDate: string | Date; endDate: string | Date; submissionDeadline: string | Date; reviewDeadline: string | Date; appealDeadline: string | Date }) {
    const dates = [values.startDate, values.endDate, values.submissionDeadline, values.reviewDeadline, values.appealDeadline].map(v => new Date(v).getTime());
    if (dates.some(v => !Number.isFinite(v)) || dates[0] > dates[1] || dates[0] > dates[2] || dates[2] > dates[3] || dates[3] > dates[4]) throw new BadRequestException('Mốc thời gian không hợp lệ: ngày bắt đầu ≤ ngày kết thúc; hạn nộp ≤ hạn chấm ≤ hạn phúc khảo');
  }

  async createTerm(dto: CreateTermDto, actorId: string) {
    this.validateTermDates(dto);
    const existing = await this.prisma.term.findUnique({ where: { code: dto.code } });
    if (existing) throw new BadRequestException(`Kỳ học mã ${dto.code} đã tồn tại`);
    if (dto.status === TermStatus.ACTIVE || dto.status === TermStatus.REVIEWING) throw new BadRequestException('Kỳ mới phải ở trạng thái Sắp diễn ra; chỉ mở kỳ sau khi ban hành bộ tiêu chí');
    const sourceType = dto.rubricSourceType || 'DEFAULT';
    let definition: unknown;
    let sourceTemplateVersionId: string | undefined;
    let sourceTermCode: string | undefined;
    let sourceLabel = '';
    if (sourceType === 'DEFAULT') {
      const template = await this.prisma.rubricTemplate.findUnique({ where: { code: 'DUT_DEFAULT' }, include: { versions: { where: { status: RubricVersionStatus.PUBLISHED }, orderBy: { version: 'desc' }, take: 1 } } });
      const templateVersion = template?.versions[0];
      if (!templateVersion) throw new NotFoundException('Chưa có bộ chuẩn đã ban hành. Hãy áp dụng migration rubric trước.');
      definition = templateVersion.definition;
      sourceTemplateVersionId = templateVersion.id;
      sourceLabel = `DUT_DEFAULT v${templateVersion.version}`;
    } else {
      if (!dto.sourceTermId) throw new BadRequestException('Hãy chọn kỳ nguồn để sao chép rubric');
      const sourceTerm = await this.prisma.term.findUnique({ where: { id: dto.sourceTermId } });
      const sourceVersion = await this.prisma.rubricVersion.findFirst({ where: { termId: dto.sourceTermId, status: RubricVersionStatus.PUBLISHED }, orderBy: { version: 'desc' }, include: { categories: { orderBy: { position: 'asc' }, include: { criteria: { orderBy: { code: 'asc' } } } } } });
      if (!sourceTerm || !sourceVersion) throw new NotFoundException('Kỳ nguồn chưa có rubric đã ban hành');
      definition = { categories: sourceVersion.categories.map((category) => ({ code: category.code, name: category.name, maxScore: category.maxScore, position: category.position, criteria: category.criteria.map((criterion) => ({ code: criterion.code, name: criterion.name, description: criterion.description, maxScore: criterion.maxScore, minScore: criterion.minScore, regulationDocumentId: criterion.regulationDocumentId, scoringConfig: criterion.scoringConfig, rolesScore: !isPrismaNull((criterion as any).rolesScore) ? (criterion as any).rolesScore : null })) })) };
      sourceTermCode = sourceTerm.code;
      sourceLabel = `Kế thừa kỳ ${sourceTerm.code} · phiên bản ${sourceVersion.version}`;
    }
    validateRubricDefinition(definition);
    return this.prisma.$transaction(async (tx) => {
      const term = await tx.term.create({ data: {
        name: dto.name,
        code: dto.code,
        startDate: new Date(dto.startDate),
        endDate: new Date(dto.endDate),
        submissionDeadline: new Date(dto.submissionDeadline),
        reviewDeadline: new Date(dto.reviewDeadline),
        appealDeadline: new Date(dto.appealDeadline),
        status: TermStatus.UPCOMING,
        evidenceBasisWorkflowEnabled: dto.evidenceBasisWorkflowEnabled ?? false,
      } });
      await this.persistTermRubric(tx, term.id, definition as RubricDefinition, {
        status: RubricVersionStatus.PUBLISHED,
        publishedAt: new Date(),
        source: sourceLabel,
        sourceTemplateVersionId,
        sourceTermCode,
      });
      await tx.auditLog.create({ data: { userId: actorId, action: 'TERM_CREATED', entityType: 'Term', entityId: term.id, newValue: JSON.parse(JSON.stringify(term)) } });
      return tx.term.findUnique({
        where: { id: term.id },
        include: { rubricVersions: { include: { categories: { include: { criteria: true } } } } },
      });
    });
  }

  async updateTerm(id: string, dto: UpdateTermDto, actorId: string) {
    const existing = await this.prisma.term.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Không tìm thấy kỳ học');
    this.validateTermDates({ ...existing, ...dto });
    if (existing.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt chỉ được xem');
    if (dto.status && dto.status !== existing.status) throw new BadRequestException('Sử dụng thao tác mở kỳ, công bố và chốt theo quy trình');
    if (dto.status === TermStatus.ACTIVE) {
      const [publishedRubric, otherActiveTerm] = await Promise.all([
        this.prisma.rubricVersion.findFirst({ where: { termId: id, status: RubricVersionStatus.PUBLISHED }, select: { id: true } }),
        this.prisma.term.findFirst({ where: { status: TermStatus.ACTIVE, id: { not: id } }, select: { id: true } }),
      ]);
      if (!publishedRubric) throw new BadRequestException('Hãy ban hành bộ tiêu chí trước khi mở kỳ');
      if (otherActiveTerm) throw new BadRequestException('Đang có kỳ khác hoạt động; hãy chuyển kỳ đó sang trạng thái phù hợp trước');
    }

    return this.auditMaster(actorId, 'Term', id, 'TERM_UPDATED', async tx => {
      const lockedTerm = await tx.term.findUniqueOrThrow({ where: { id } });
      if (await isCorrectionOnly(tx, lockedTerm) || lockedTerm.status !== existing.status)
        throw new BadRequestException('Kỳ chỉ mở để hiệu chỉnh hoặc đã đổi trạng thái');
      if (dto.evidenceBasisWorkflowEnabled !== undefined && dto.evidenceBasisWorkflowEnabled !== lockedTerm.evidenceBasisWorkflowEnabled) {
        if (lockedTerm.evidenceBasisWorkflowEnabled && !dto.evidenceBasisWorkflowEnabled
          && await tx.importBatch.count({ where: { termId: id, status: 'ACTIVE' } })) {
          throw new BadRequestException('Hãy xử lý hết các lô căn cứ đang có hiệu lực trước khi tắt quy trình căn cứ chấm điểm');
        }
        const [publicationCount, sentHandoffCount] = await Promise.all([
          tx.assessmentPublication.count({ where: { termId: id } }),
          tx.assessmentHandoff.count({ where: { termId: id, status: 'SENT' } }),
        ]);
        if (publicationCount > 0 || sentHandoffCount > 0) {
          throw new BadRequestException('Kỳ đánh giá đã có kết quả bàn giao hoặc công bố; không thể thay đổi quy trình căn cứ chấm điểm');
        }
      }
      return tx.term.update({
      where: { id },
      data: {
        name: dto.name,
        submissionDeadline: dto.submissionDeadline ? new Date(dto.submissionDeadline) : undefined,
        reviewDeadline: dto.reviewDeadline ? new Date(dto.reviewDeadline) : undefined,
        appealDeadline: dto.appealDeadline ? new Date(dto.appealDeadline) : undefined,
        status: dto.status,
        evidenceBasisWorkflowEnabled: dto.evidenceBasisWorkflowEnabled !== undefined ? dto.evidenceBasisWorkflowEnabled : undefined,
      },
      });
    });
  }

  async closeTerm(id: string, actor: any) {
    const term = await this.prisma.term.findUnique({ where: { id } });
    if (!term) throw new NotFoundException('Không tìm thấy kỳ học');

    return this.workflow.close(actor, id);
  }

  async activateTerm(id: string, actorId: string, confirmPublishedRubricVersionId?: string) {
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(20261102)::text`;
      const current = await this.workflow.lock(tx, id);
      if (current.status !== TermStatus.UPCOMING) throw new BadRequestException('Chỉ mở kỳ đang sắp diễn ra');
      const published = await tx.rubricVersion.findFirst({ where: { termId: id, status: RubricVersionStatus.PUBLISHED }, orderBy: { version: 'desc' }, select: { id: true } });
      if (!published) throw new BadRequestException('Hãy ban hành bộ tiêu chí trước khi mở kỳ');
      const pendingDraft = await tx.rubricVersion.findFirst({ where: { termId: id, status: RubricVersionStatus.DRAFT }, select: { id: true } });
      if ((pendingDraft || confirmPublishedRubricVersionId) && confirmPublishedRubricVersionId !== published.id) {
        throw new BadRequestException({
          code: 'TERM_RUBRIC_CONFIRMATION_REQUIRED',
          message: 'Hãy tải lại và xác nhận sử dụng bộ tiêu chí đang ban hành để mở kỳ',
        });
      }
      if (await tx.term.count({ where: { status: TermStatus.ACTIVE, id: { not: id } } })) throw new BadRequestException('Đang có kỳ khác hoạt động');
      await tx.auditLog.create({ data: { userId: actorId, action: 'TERM_ACTIVATED', entityType: 'Term', entityId: id, oldValue: { status: current.status }, newValue: { status: 'ACTIVE', rubricVersionId: published.id } } });
      if (current.workflowEnabled) await this.workflow.initialize(tx, id);
      return tx.term.update({ where: { id }, data: { status: TermStatus.ACTIVE } });
    });
  }

  async reopenTerm(id: string, reason: string, actorId: string) {
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 2000)
      throw new BadRequestException('Cần lý do mở lại kỳ từ 1 đến 2000 ký tự');
    return this.prisma.$transaction(async tx => {
      const term = await this.workflow.lock(tx, id);
      if (!term.workflowEnabled || term.status !== 'CLOSED')
        throw new BadRequestException('Chỉ mở lại kỳ đánh giá đã chốt có quy trình bàn giao');
      const result = await tx.term.update({ where: { id }, data: { status: 'REVIEWING' } });
      await tx.auditLog.create({ data: {
        userId: actorId, action: 'TERM_REOPENED', entityType: 'Term', entityId: id,
        oldValue: { status: term.status },
        newValue: { status: result.status, reason: reason.trim(), scope: 'CORRECTION_ONLY' },
      } });
      return { ...result, correctionOnly: true };
    });
  }

  // ==========================================
  // FACULTIES & CLASSES
  // ==========================================
  async getFaculties() {
    return this.prisma.faculty.findMany({
      include: {
        _count: { select: { classes: true, staffs: true } },
      },
      orderBy: { code: 'asc' },
    });
  }

  async getClasses(facultyId?: string) {
    return this.prisma.class.findMany({
      where: facultyId ? { facultyId } : undefined,
      include: {
        faculty: { select: { id: true, code: true, name: true } },
        _count: { select: { students: true } },
      },
      orderBy: { code: 'asc' },
    });
  }

  private async auditMaster<T extends { id: string }>(actorId: string, entityType: 'Faculty' | 'Class' | 'Term' | 'RegulationDocument' | 'RubricTemplateVersion' | 'RubricVersion', entityId: string | null, action: string, write: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(async tx => {
      let previous: unknown = null;
      if (entityId) {
        const values = await tx.$queryRaw(Prisma.sql`SELECT * FROM ${Prisma.raw('"' + entityType + '"')} WHERE "id" = ${entityId} FOR UPDATE`);
        previous = (values as any[])[0] ?? null;
        if (['RubricTemplateVersion', 'RubricVersion'].includes(entityType) && (previous as any)?.status !== 'DRAFT') throw new BadRequestException('Chỉ được thay đổi bản nháp');
        if (entityType === 'Term' && (previous as any)?.status === 'CLOSED') throw new BadRequestException('Kỳ đã chốt chỉ được xem');
      }
      const result = await write(tx);
      const json = (value: unknown) => value == null ? Prisma.JsonNull : JSON.parse(JSON.stringify(value));
      await tx.auditLog.create({ data: { userId: actorId, action, entityType, entityId: result.id, oldValue: json(previous), newValue: json(result) } });
      return result;
    });
  }

  async createFaculty(dto: { code: string; name: string }, actorId: string) {
    if (!dto.code?.trim() || !dto.name?.trim()) throw new BadRequestException('Mã và tên Khoa không được trống');
    const existing = await this.prisma.faculty.findUnique({ where: { code: dto.code.trim().toUpperCase() } });
    if (existing) throw new BadRequestException('Mã khoa đã tồn tại');
    return this.auditMaster(actorId, 'Faculty', null, 'FACULTY_CREATED', tx => tx.faculty.create({
      data: {
        code: dto.code.trim().toUpperCase(),
        name: dto.name.trim(),
      },
      include: {
        _count: { select: { classes: true, staffs: true } },
      },
    }));
  }

  async updateFaculty(id: string, dto: { code?: string; name?: string }, actorId: string) {
    const faculty = await this.prisma.faculty.findUnique({ where: { id } });
    if (!faculty) throw new NotFoundException('Không tìm thấy khoa');
    return this.auditMaster(actorId, 'Faculty', id, 'FACULTY_UPDATED', tx => tx.faculty.update({
      where: { id },
      data: {
        code: dto.code ? dto.code.trim().toUpperCase() : undefined,
        name: dto.name ? dto.name.trim() : undefined,
      },
      include: {
        _count: { select: { classes: true, staffs: true } },
      },
    }));
  }

  async deleteFaculty(id: string, actorId: string) {
    const faculty = await this.prisma.faculty.findUnique({
      where: { id },
      include: {
        _count: { select: { classes: true, staffs: true } },
      },
    });
    if (!faculty) throw new NotFoundException('Không tìm thấy khoa');
    if (faculty._count.classes > 0 || faculty._count.staffs > 0 || await this.prisma.assessmentHandoff.count({ where: { facultyId: id } })) {
      throw new BadRequestException('Không thể xóa khoa đang có lớp học hoặc cán bộ phụ trách. Vui lòng chuyển các lớp và cán bộ sang khoa khác trước.');
    }
    return this.auditMaster(actorId, 'Faculty', id, 'FACULTY_DELETED', tx => tx.faculty.delete({ where: { id } }));
  }

  async createClass(dto: { code: string; name?: string; cohort: string; facultyId: string }, actorId: string) {
    if (!dto.code?.trim() || !dto.cohort?.trim()) throw new BadRequestException('Mã lớp và khóa không được trống');
    const existing = await this.prisma.class.findUnique({ where: { code: dto.code.trim().toUpperCase() } });
    if (existing) throw new BadRequestException('Mã lớp sinh hoạt đã tồn tại');
    const faculty = await this.prisma.faculty.findUnique({ where: { id: dto.facultyId } });
    if (!faculty) throw new NotFoundException('Khoa không tồn tại');
    return this.auditMaster(actorId, 'Class', null, 'CLASS_CREATED', tx => tx.class.create({
      data: {
        code: dto.code.trim().toUpperCase(),
        name: dto.name ? dto.name.trim() : dto.code.trim().toUpperCase(),
        cohort: dto.cohort.trim(),
        facultyId: dto.facultyId,
      },
      include: {
        faculty: { select: { id: true, code: true, name: true } },
        _count: { select: { students: true } },
      },
    }));
  }

  async updateClass(id: string, dto: { code?: string; name?: string; cohort?: string; facultyId?: string }, actorId: string) {
    const cls = await this.prisma.class.findUnique({ where: { id } });
    if (!cls) throw new NotFoundException('Không tìm thấy lớp');
    return this.auditMaster(actorId, 'Class', id, 'CLASS_UPDATED', tx => tx.class.update({
      where: { id },
      data: {
        code: dto.code ? dto.code.trim().toUpperCase() : undefined,
        name: dto.name ? dto.name.trim() : undefined,
        cohort: dto.cohort ? dto.cohort.trim() : undefined,
        facultyId: dto.facultyId ? dto.facultyId : undefined,
      },
      include: {
        faculty: { select: { id: true, code: true, name: true } },
        _count: { select: { students: true } },
      },
    }));
  }

  async deleteClass(id: string, actorId: string) {
    const cls = await this.prisma.class.findUnique({
      where: { id },
      include: {
        _count: { select: { students: true } },
      },
    });
    if (!cls) throw new NotFoundException('Không tìm thấy lớp');
    if (cls._count.students > 0 || await this.prisma.assessmentHandoff.count({ where: { classId: id } })) {
      throw new BadRequestException('Không thể xóa lớp sinh hoạt đang có sinh viên. Vui lòng chuyển sinh viên sang lớp khác trước.');
    }
    return this.auditMaster(actorId, 'Class', id, 'CLASS_DELETED', tx => tx.class.delete({ where: { id } }));
  }

  // ==========================================
  // REGULATION DOCUMENTS (KNOWLEDGE BASE A06)
  // ==========================================
  async getRegulations() {
    return this.prisma.regulationDocument.findMany({
      include: {
        uploadedBy: { select: { id: true, fullName: true, email: true } },
        _count: { select: { chunks: true, criteria: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createRegulation(dto: { title: string; version: string; fileUrl?: string; effectiveDate?: string; uploadedById: string }) {
    if (!dto.fileUrl?.trim()) throw new BadRequestException('Cần cung cấp đường dẫn tài liệu thật');
    return this.auditMaster(dto.uploadedById, 'RegulationDocument', null, 'REGULATION_CREATED', tx => tx.regulationDocument.create({
      data: {
        title: dto.title.trim(),
        version: dto.version.trim(),
        fileUrl: dto.fileUrl || '/docs/quy-che.pdf',
        effectiveDate: dto.effectiveDate ? new Date(dto.effectiveDate) : new Date(),
        uploadedById: dto.uploadedById,
        status: 'ACTIVE',
      },
      include: {
        uploadedBy: { select: { id: true, fullName: true, email: true } },
        _count: { select: { chunks: true, criteria: true } },
      },
    }));
  }

  async setRegulationStatus(id: string, status: 'ACTIVE' | 'EXPIRED', actorId: string) {
    return this.auditMaster(actorId, 'RegulationDocument', id, 'REGULATION_STATUS_CHANGED', tx => tx.regulationDocument.update({ where: { id }, data: { status, expiryDate: status === 'EXPIRED' ? new Date() : null } }));
  }

  async deleteRegulation(id: string, actorId: string) {
    const doc = await this.prisma.regulationDocument.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu quy chế');

    if (await this.prisma.criterion.count({ where: { regulationDocumentId: id } })) throw new BadRequestException('Tài liệu đang là căn cứ tiêu chí; cần giữ lại để truy vết');
    await this.auditMaster(actorId, 'RegulationDocument', id, 'REGULATION_DELETED', async tx => {
      await tx.regulationChunk.deleteMany({ where: { regulationDocumentId: id } });
      return tx.regulationDocument.delete({ where: { id } });
    });

    return { success: true, message: 'Đã xóa tài liệu quy chế thành công' };
  }
}
