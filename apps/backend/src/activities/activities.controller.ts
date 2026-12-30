import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ActivitiesService } from './activities.service';
import {
  ChangeRoleDto,
  CreateActivityDto,
  AddParticipantDto,
  UpdateActivityDto,
  BatchAttendanceDto,
  ConfirmAttendanceDto,
  RevokeAttendanceDto,
} from './dto/activity.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role, ActivityType } from '@prisma/client';

@ApiTags('Activities & Attendance')
@Controller('activities')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class ActivitiesController {
  constructor(private activitiesService: ActivitiesService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các hoạt động (Nội bộ & Ngoài trường)' })
  async findAll(
    @CurrentUser() actor: any,
    @Query('type') type?: ActivityType,
    @Query('search') search?: string,
    @Query('termId') termId?: string,
    @Query() query?: Record<string, string>,
  ) {
    return this.activitiesService.findAll(actor, type, search, termId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Xem chi tiết hoạt động' })
  async findOne(@Param('id') id: string, @CurrentUser() actor: any) {
    return this.activitiesService.findOne(id, actor);
  }

  @Post()
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Tạo hoạt động mới (Cán bộ, Admin)' })
  async create(@Body() dto: CreateActivityDto, @CurrentUser() actor: any) {
    return this.activitiesService.create(dto, actor);
  }

  @Post(':id/attendance')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Ghi nhận điểm danh sinh viên tham gia hoạt động (Cán bộ)' })
  async addParticipant(@Param('id') id: string, @Body() dto: AddParticipantDto, @CurrentUser() actor: any) {
    return this.activitiesService.addParticipant(id, dto, actor);
  }

  @Post(':id/attendance/preview')
  @Roles(Role.ADMIN, Role.STAFF)
  preview(@Param('id') id: string, @Body() dto: BatchAttendanceDto, @CurrentUser() actor: any) {
    return this.activitiesService.preview(
      id,
      (dto.participants || []).map((r) => ({ ...r })),
      actor,
      dto.termId,
    );
  }

  @Post(':id/attendance/batch')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Điểm danh hàng loạt bằng danh sách MSSV (Cán bộ)' })
  async batchAddParticipants(
    @Param('id') id: string,
    @Body() dto: BatchAttendanceDto,
    @CurrentUser() actor: any,
  ) {
    return this.activitiesService.batchAddParticipants(id, { ...dto, batchId: undefined }, actor);
  }

  @Get(':id/history')
  @Roles(Role.ADMIN, Role.STAFF)
  history(@Param('id') id: string, @CurrentUser() actor: any) {
    return this.activitiesService.history(id, actor);
  }

  @Get(':id/attendance')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Lấy danh sách điểm danh của hoạt động (Cán bộ)' })
  async getParticipants(
    @Param('id') id: string,
    @CurrentUser() actor: any,
    @Query() query: Record<string, string>,
  ) {
    return this.activitiesService.getParticipants(id, actor, query);
  }

  @Patch(':id/attendance/:participantId')
  @Roles(Role.ADMIN, Role.STAFF)
  changeRole(
    @Param('id') id: string,
    @Param('participantId') pid: string,
    @Body() dto: ChangeRoleDto,
    @CurrentUser() actor: any,
  ) {
    return this.activitiesService.changeRole(id, pid, dto.formRole, dto.revision, actor);
  }

  @Post(':id/attendance/confirm')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Xác nhận danh sách nháp và cập nhật điểm đề xuất theo rubric' })
  confirmParticipants(@Param('id') id: string, @Body() dto: ConfirmAttendanceDto, @CurrentUser() actor: any) {
    return this.activitiesService.confirmParticipants(id, dto.participantIds, actor, dto.revisions);
  }

  @Post(':id/attendance/:participantId/revoke')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Thu hồi bản ghi đã xác nhận và tính lại điểm đề xuất' })
  revokeParticipant(
    @Param('id') id: string,
    @Param('participantId') participantId: string,
    @Body() dto: RevokeAttendanceDto,
    @CurrentUser() actor: any,
  ) {
    return this.activitiesService.revokeParticipant(id, participantId, dto.reason, actor);
  }

  @Delete(':id/attendance/:participantId')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Xóa sinh viên khỏi danh sách điểm danh (Cán bộ)' })
  async deleteParticipant(
    @Param('id') id: string,
    @Param('participantId') participantId: string,
    @CurrentUser() actor: any,
  ) {
    return this.activitiesService.deleteParticipant(id, participantId, actor);
  }

  @Patch(':id')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Cập nhật hoạt động (Cán bộ, Admin)' })
  async update(@Param('id') id: string, @Body() dto: UpdateActivityDto, @CurrentUser() actor: any) {
    return this.activitiesService.update(id, dto, actor);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiOperation({ summary: 'Xóa hoạt động (Cán bộ, Admin)' })
  async delete(@Param('id') id: string, @CurrentUser() actor: any) {
    return this.activitiesService.delete(id, actor);
  }
}
