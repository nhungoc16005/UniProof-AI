import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString } from 'class-validator';
import { Role } from '@prisma/client';
import { WorkflowQueryDto } from './dto/workflow-query.dto';
import { WorkflowActor, WorkflowService } from './workflow.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
class SendDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true }) studentIds: string[]; }
class ReasonDto { @IsString() reason: string; }
class PublishDto { @IsOptional() @IsString() facultyId?: string; }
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
  send(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Body() body: SendDto) { return this.workflow.send(actor, termId, body.studentIds); }
  @Post(':termId/students/:studentId/return') @Roles(Role.ADMIN)
  returnResult(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Param('studentId') studentId: string, @Body() body: ReasonDto) { return this.workflow.returnResult(actor, studentId, termId, body.reason); }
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
  publish(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string, @Body() body?: PublishDto) { return this.workflow.publish(actor, termId, body?.facultyId); }
  @Post(':termId/close') @Roles(Role.ADMIN)
  close(@CurrentUser() actor: WorkflowActor, @Param('termId') termId: string) { return this.workflow.close(actor, termId); }
}
