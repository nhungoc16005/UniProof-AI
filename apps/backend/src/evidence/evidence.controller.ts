import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { EvidenceService } from './evidence.service';
import { CreateEvidenceDto, UploadEvidenceFileDto, UploadFileDto, SubmitSupplementDto, InspectAiDto, CompareOcrDto, UpdateEvidenceDto } from './dto/evidence.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { EvidenceStatus, Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';

@ApiTags('Evidence')
@Controller('evidence')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class EvidenceController {
  constructor(private evidenceService: EvidenceService) {}

  @Get()
  @Roles(Role.STUDENT, Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Lấy danh sách hồ sơ minh chứng (Lọc theo kỳ, lớp, trạng thái, tìm kiếm)' })
  async findAll(
    @CurrentUser() user: any,
    @Query('studentId') studentId?: string,
    @Query('termId') termId?: string,
    @Query('classId') classId?: string,
    @Query('status') status?: EvidenceStatus,
    @Query('statusGroup') statusGroup?: string,
    @Query('search') search?: string,
    @Query('sortOrder') sortOrder?: 'asc' | 'desc',
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
  ) {
    return this.evidenceService.findAll(user, {
      studentId,
      termId,
      classId,
      status,
      statusGroup,
      search,
      sortOrder,
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
    });
  }

  @Get(':id')
  @Roles(Role.STUDENT, Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Xem chi tiết hồ sơ minh chứng' })
  async findOne(@Param('id') id: string, @CurrentUser() user: any) {
    return this.evidenceService.findOne(id, user);
  }

  @Post()
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Tạo hồ sơ minh chứng mới (Sinh viên)' })
  async create(@CurrentUser('id') studentId: string, @Body() dto: CreateEvidenceDto) {
    return this.evidenceService.create(studentId, dto);
  }

  @Post(':id/submit')
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Nộp hồ sơ xét duyệt chính thức' })
  async submit(@Param('id') id: string, @CurrentUser('id') studentId: string) {
    return this.evidenceService.submit(id, studentId);
  }

  @Post(':id/supplement')
  @Roles(Role.STUDENT)
  supplement(@Param('id') id: string, @CurrentUser('id') studentId: string, @Body() dto: SubmitSupplementDto) {
    return this.evidenceService.supplement(id, studentId, dto);
  }

  @Post(':id/withdraw')
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Rút hồ sơ minh chứng đã nộp' })
  async withdraw(@Param('id') id: string, @CurrentUser('id') studentId: string) {
    return this.evidenceService.withdraw(id, studentId);
  }

  @Post(':id/files')
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Thêm file minh chứng vào hồ sơ' })
  async addFile(
    @Param('id') id: string,
    @CurrentUser('id') studentId: string,
    @Body() dto: UploadFileDto,
  ) {
    return this.evidenceService.addFile(id, studentId, dto);
  }

  @Post(':id/files/upload')
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Tải tệp nháp lên kho Supabase Storage' })
  async uploadDraftFile(@Param('id') id: string, @CurrentUser('id') studentId: string, @Body() dto: UploadEvidenceFileDto) {
    return this.evidenceService.uploadDraftFile(id, studentId, dto);
  }

  @Get('ai/health')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Kiểm tra trạng thái AI Service và các OCR engine qua Backend proxy' })
  async getAiHealth() {
    return this.evidenceService.getAiHealth();
  }

  @Post('ai/inspect')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Chạy thử AI trên một tệp minh chứng bất kỳ, không lưu kết quả (proxy AI Service — chỉ STAFF/ADMIN)' })
  async inspectAi(@Body() dto: InspectAiDto) {
    return this.evidenceService.inspectAi(dto);
  }

  @Post('ai/compare-ocr')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'So sánh A/B các engine OCR qua Backend proxy (chỉ STAFF/ADMIN)' })
  async compareOcrAi(@Body() dto: CompareOcrDto) {
    return this.evidenceService.compareOcrAi(dto);
  }

  @Post('ai/inspect-upload')
  @Roles(Role.STUDENT, Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Phân tích AI tệp upload trực tiếp từ máy người dùng (chỉ nhận fileData, chặn fileUrl chống SSRF)' })
  async inspectUploadedAi(@Body() dto: InspectAiDto, @CurrentUser() user: { role: Role }) {
    return this.evidenceService.inspectAi(dto, { uploadOnly: true, viewerRole: user?.role });
  }

  @Post(':id/test-ai')
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Chạy thử AI trên một minh chứng nháp, không lưu kết quả' })
  async testAi(@Param('id') id: string, @CurrentUser('id') studentId: string) {
    return this.evidenceService.testAi(id, studentId);
  }

  @Delete(':id/files/:fileId')
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Xóa một tệp khỏi hồ sơ minh chứng nháp' })
  async deleteDraftFile(@Param('id') id: string, @Param('fileId') fileId: string, @CurrentUser('id') studentId: string) {
    return this.evidenceService.deleteDraftFile(id, fileId, studentId);
  }

  @Patch(':id')
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Chỉnh sửa thông tin hồ sơ minh chứng (khi chưa phê duyệt)' })
  async update(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: UpdateEvidenceDto,
  ) {
    return this.evidenceService.update(id, user, dto);
  }

  @Delete(':id')
  @Roles(Role.STUDENT)
  @ApiOperation({ summary: 'Xóa hồ sơ minh chứng (khi chưa được phê duyệt chính thức)' })
  async deleteEvidence(@Param('id') id: string, @CurrentUser() user: any) {
    return this.evidenceService.deleteEvidence(id, user);
  }
}
