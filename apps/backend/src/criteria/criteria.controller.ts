import { Controller, Get, Post, Patch, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CriteriaService } from './criteria.service';
import { CreateTermDto, UpdateTermDto, CreateCriterionDto, UpdateCriterionDto, FacultyDto, UpdateFacultyDto, ClassDto, UpdateClassDto, RegulationDto, RegulationStatusDto } from './dto/criteria.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '@prisma/client';

@ApiTags('Criteria & Master Data')
@Controller()
export class CriteriaController {
  constructor(private criteriaService: CriteriaService) {}

  // --- CRITERIA ---
  @Get('criteria')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy cây tiêu chí đánh giá ĐRL (16 mục ĐHBK Đà Nẵng)' })
  async getCriteria(@Query('termId') termId?: string) {
    return this.criteriaService.getCriteria(termId);
  }

  @Get('rubric-templates')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  async getRubricTemplates() {
    return this.criteriaService.getRubricTemplates();
  }

  @Get('rubric-templates/:versionId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  async getRubricTemplateVersion(@Param('versionId') versionId: string) {
    return this.criteriaService.getRubricTemplateVersion(versionId);
  }

  @Post('rubric-templates/draft')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  async createRubricTemplateDraft(@CurrentUser('id') actorId: string) {
    return this.criteriaService.createRubricTemplateDraft(actorId);
  }

  @Put('rubric-templates/:versionId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  async updateRubricTemplateDraft(@Param('versionId') versionId: string, @Body() body: { definition: unknown; changeNote?: string }, @CurrentUser('id') actorId: string) {
    return this.criteriaService.updateRubricTemplateDraft(versionId, body.definition, actorId, body.changeNote);
  }

  @Post('rubric-templates/:versionId/publish')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  async publishRubricTemplateDraft(@Param('versionId') versionId: string, @CurrentUser('id') actorId: string) {
    return this.criteriaService.publishRubricTemplateDraft(versionId, actorId);
  }

  @Get('terms/:id/rubric')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  async getTermRubric(@Param('id') id: string) {
    return this.criteriaService.getTermRubric(id);
  }

  @Post('terms/:id/rubric/draft')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  async createTermRubricDraft(@Param('id') id: string, @Body() body: { type: 'DEFAULT' | 'TERM'; sourceTermId?: string }, @CurrentUser('id') actorId: string) {
    return this.criteriaService.createTermRubricDraft(id, body, actorId);
  }

  @Put('terms/:id/rubric')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  async updateTermRubricDraft(@Param('id') id: string, @Body() body: { definition: unknown; changeNote?: string }, @CurrentUser('id') actorId: string) {
    return this.criteriaService.updateTermRubricDraft(id, body.definition, actorId, body.changeNote);
  }

  @Post('terms/:id/rubric/publish')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  async publishTermRubric(@Param('id') id: string, @CurrentUser('id') actorId: string) {
    return this.criteriaService.publishTermRubric(id, actorId);
  }

  @Post('criteria')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo tiêu chí mới (Admin)' })
  async createCriterion(@Body() dto: CreateCriterionDto) {
    return this.criteriaService.createCriterion(dto);
  }

  @Patch('criteria/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật tiêu chí / trần điểm (Admin)' })
  async updateCriterion(@Param('id') id: string, @Body() dto: UpdateCriterionDto) {
    return this.criteriaService.updateCriterion(id, dto);
  }

  @Delete('criteria/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xóa tiêu chí (Admin)' })
  async deleteCriterion(@Param('id') id: string) {
    return this.criteriaService.deleteCriterion(id);
  }

  // --- TERMS ---
  @Get('terms')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh sách các kỳ đánh giá' })
  async getTerms() {
    return this.criteriaService.getTerms();
  }

  @Get('terms/active')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy kỳ đánh giá đang hoạt động (ACTIVE)' })
  async getActiveTerm() {
    return this.criteriaService.getActiveTerm();
  }

  @Post('terms')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo kỳ đánh giá mới (Admin)' })
  async createTerm(@Body() dto: CreateTermDto, @CurrentUser('id') actorId: string) {
    return this.criteriaService.createTerm(dto, actorId);
  }

  @Patch('terms/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật thời hạn kỳ đánh giá (Admin)' })
  async updateTerm(@Param('id') id: string, @Body() dto: UpdateTermDto, @CurrentUser('id') actorId: string) {
    return this.criteriaService.updateTerm(id, dto, actorId);
  }

  @Post('terms/:id/close')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Chốt kỳ đánh giá - không cho sửa hoặc nộp thêm (Admin)' })
  async closeTerm(@Param('id') id: string, @CurrentUser() actor: any) {
    return this.criteriaService.closeTerm(id, actor);
  }

  @Post('terms/:id/activate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mở kỳ sau khi rubric đã được ban hành' })
  async activateTerm(
    @Param('id') id: string,
    @CurrentUser('id') actorId: string,
    @Body('confirmPublishedRubricVersionId') confirmPublishedRubricVersionId?: string,
  ) {
    return this.criteriaService.activateTerm(id, actorId, confirmPublishedRubricVersionId);
  }

  @Post('terms/:id/reopen')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mở lại kỳ đánh giá đặc biệt (Bắt buộc có lý do) (Admin)' })
  async reopenTerm(@Param('id') id: string, @Body('reason') reason: string, @CurrentUser('id') actorId: string) {
    return this.criteriaService.reopenTerm(id, reason, actorId);
  }

  // --- FACULTIES & CLASSES ---
  @Get('faculties')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh mục các Khoa trong trường' })
  async getFaculties() {
    return this.criteriaService.getFaculties();
  }

  @Post('faculties')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo Khoa mới (Admin)' })
  async createFaculty(@Body() dto: FacultyDto, @CurrentUser('id') actorId: string) {
    return this.criteriaService.createFaculty(dto, actorId);
  }

  @Patch('faculties/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật thông tin Khoa (Admin)' })
  async updateFaculty(@Param('id') id: string, @Body() dto: UpdateFacultyDto, @CurrentUser('id') actorId: string) {
    return this.criteriaService.updateFaculty(id, dto, actorId);
  }

  @Delete('faculties/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xóa Khoa (Admin)' })
  async deleteFaculty(@Param('id') id: string, @CurrentUser('id') actorId: string) {
    return this.criteriaService.deleteFaculty(id, actorId);
  }

  @Get('classes')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh mục các Lớp học sinh hoạt' })
  async getClasses(@Query('facultyId') facultyId?: string) {
    return this.criteriaService.getClasses(facultyId);
  }

  @Post('classes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo Lớp sinh hoạt mới (Admin, Cán bộ)' })
  async createClass(@Body() dto: ClassDto, @CurrentUser('id') actorId: string) {
    return this.criteriaService.createClass(dto, actorId);
  }

  @Patch('classes/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật Lớp sinh hoạt (Admin, Cán bộ)' })
  async updateClass(@Param('id') id: string, @Body() dto: UpdateClassDto, @CurrentUser('id') actorId: string) {
    return this.criteriaService.updateClass(id, dto, actorId);
  }

  @Delete('classes/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xóa Lớp sinh hoạt (Admin, Cán bộ)' })
  async deleteClass(@Param('id') id: string, @CurrentUser('id') actorId: string) {
    return this.criteriaService.deleteClass(id, actorId);
  }

  // --- REGULATION DOCUMENTS (KNOWLEDGE BASE) ---
  @Get('regulations')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh mục văn bản quy chế (Knowledge Base)' })
  async getRegulations() {
    return this.criteriaService.getRegulations();
  }

  @Post('regulations')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tải lên / Tạo mới tài liệu quy chế (Admin)' })
  async createRegulation(
    @CurrentUser('id') userId: string,
    @Body() dto: RegulationDto,
  ) {
    return this.criteriaService.createRegulation({ ...dto, uploadedById: userId });
  }

  @Patch('regulations/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  async setRegulationStatus(@Param('id') id: string, @Body() dto: RegulationStatusDto, @CurrentUser('id') actorId: string) {
    return this.criteriaService.setRegulationStatus(id, dto.status, actorId);
  }

  @Delete('regulations/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xóa tài liệu quy chế (Admin)' })
  async deleteRegulation(@Param('id') id: string, @CurrentUser('id') actorId: string) {
    return this.criteriaService.deleteRegulation(id, actorId);
  }
}
