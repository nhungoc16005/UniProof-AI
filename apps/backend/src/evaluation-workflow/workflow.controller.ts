import { BadRequestException, Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ValidateNested, IsInt, Min, MaxLength, ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString } from 'class-validator';
import { Role } from '@prisma/client';
import { WorkflowQueryDto } from './dto/workflow-query.dto';
import { WorkflowActor, WorkflowService } from './workflow.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
class SelectionDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true }) studentIds: string[]; }
class ReplyDto {
  @IsString() studentId: string;
  @IsInt() @Min(0) revision: number;
  @IsOptional() @IsString() @MaxLength(2000) feedback?: string;
}
class SendDto extends SelectionDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ReplyDto)
  replies?: ReplyDto[];
}
class AbsenceDto extends SelectionDto { @IsString() classId: string; }
class RecordAbsenceDto extends AbsenceDto { @IsString() reason: string; }
class ReasonDto { @IsString() reason: string; }
class ReturnDto extends ReasonDto { @IsOptional() @IsInt() @Min(1) revision?: number; }

@Controller('evaluation-workflow')
@UseGuards(JwtAuthGuard, RolesGuard)
export class WorkflowController {
  constructor(private readonly workflow: WorkflowService) {}
  @Get(':termId') @Roles(Role.STAFF, Role.ADMIN)
  async list(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Query() query: WorkflowQueryDto) { return { success: true, data: await this.workflow.list(actor, termId, query) }; }
  @Get(':termId/export') @Roles(Role.STAFF, Role.ADMIN)
  async export(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Query() query: WorkflowQueryDto) { return { success: true, data: await this.workflow.export(actor, termId, query) }; }
  @Get(':termId/conditions') @Roles(Role.ADMIN)
  conditions(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string) { return this.workflow.conditions(actor, termId); }
  @Get(':termId/students/:studentId/history') @Roles(Role.STAFF, Role.ADMIN)
  history(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Param('studentId') studentId: string) { return this.workflow.history(actor, studentId, termId); }
  @Post(':termId/send') @Roles(Role.STAFF)
  send(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Body() body: SendDto) { return this.workflow.send(actor, termId, body.studentIds, body.replies ?? []); }
  @Post(':termId/students/:studentId/return') @Roles(Role.ADMIN)
  returnResult(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Param('studentId') studentId: string, @Body() body: ReturnDto) { return this.workflow.returnResult(actor, studentId, termId, body.reason, body.revision); }
  @Post(':termId/not-submitted/preview') @Roles(Role.STAFF)
  previewMissing(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Body() dto: AbsenceDto) {
    return this.workflow.absences(actor, termId, dto.studentIds, dto.classId);
  }
  @Post(':termId/not-submitted/batch') @Roles(Role.STAFF)
  recordMissing(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Body() dto: RecordAbsenceDto) {
    return this.workflow.absences(actor, termId, dto.studentIds, dto.classId, dto.reason);
  }
  @Post(':termId/students/:studentId/not-submitted') @Roles(Role.STAFF)
  notSubmitted(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Param('studentId') studentId: string, @Body() body: ReasonDto) { return this.workflow.recordNotSubmitted(actor, studentId, termId, body.reason); }
  @Post(':termId/students/:studentId/correction') @Roles(Role.ADMIN)
  requestCorrection(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Param('studentId') studentId: string, @Body() body: ReasonDto) { return this.workflow.requestCorrection(actor, studentId, termId, body.reason); }
  @Post(':termId/students/:studentId/exclude') @Roles(Role.ADMIN)
  exclude(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Param('studentId') studentId: string, @Body() body: ReasonDto) { return this.workflow.exclude(actor, studentId, termId, body.reason); }
  @Post(':termId/students/:studentId/restore') @Roles(Role.ADMIN)
  restore(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Param('studentId') studentId: string) { return this.workflow.restoreExcluded(actor, studentId, termId); }
  @Get(':termId/corrections') @Roles(Role.ADMIN, Role.STAFF)
  corrections(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string) { return this.workflow.corrections(actor, termId); }
  @Post(':termId/sync-roster') @Roles(Role.ADMIN)
  syncRoster(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string) { return this.workflow.syncRoster(actor, termId); }
  @Post(':termId/publish') @Roles(Role.ADMIN)
  publish(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Body() body: Record<string, unknown>, @Query() query: Record<string, unknown>) {
    if (Object.keys(body ?? {}).length || Object.keys(query ?? {}).length) {
      throw new BadRequestException('Chỉ công bố kết quả toàn trường, không nhận bộ lọc');
    }
    return this.workflow.publish(actor, termId);
  }
  @Post(':termId/close') @Roles(Role.ADMIN)
  close(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string) { return this.workflow.close(actor, termId); }
}
