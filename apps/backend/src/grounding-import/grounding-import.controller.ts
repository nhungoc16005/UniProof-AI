import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ImportBatchType, Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { ConfirmGroundingImportDto, CreateClubMemberDto, PreviewGroundingImportDto, RevokeBatchDto, UpdateClubMemberDto } from './dto/grounding-import.dto';
import { GroundingImportService } from './grounding-import.service';

@ApiTags('Grounding Import')
@Controller('grounding-import')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class GroundingImportController {
  constructor(private readonly groundingImportService: GroundingImportService) {}

  @Post('preview')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Xem trước dữ liệu import Excel (Không ghi vào DB)' })
  async preview(@CurrentUser() actor: any, @Body() dto: PreviewGroundingImportDto) {
    return this.groundingImportService.preview(actor, dto);
  }

  @Post('confirm')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Xác nhận nhập dữ liệu căn cứ từ file Excel vào hệ thống' })
  async confirm(@CurrentUser() actor: any, @Body() dto: ConfirmGroundingImportDto) {
    return this.groundingImportService.confirm(actor, dto);
  }

  @Get('clubs')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Danh sách thành viên CLB / Ban cán sự đang hiệu lực trong kỳ' })
  async listClubMembers(
    @CurrentUser() actor: any,
    @Query('termId') termId: string,
    @Query('search') search?: string,
    @Query('organizationName') organizationName?: string,
  ) {
    return this.groundingImportService.listClubMembers(actor, termId, { search, organizationName });
  }

  @Post('clubs')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Thêm 1 thành viên CLB thủ công' })
  async createClubMember(@CurrentUser() actor: any, @Body() dto: CreateClubMemberDto) {
    return this.groundingImportService.createClubMember(actor, dto);
  }

  @Patch('clubs/:id')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Cập nhật thông tin thành viên CLB' })
  async updateClubMember(
    @CurrentUser() actor: any,
    @Param('id') id: string,
    @Body() dto: UpdateClubMemberDto,
  ) {
    return this.groundingImportService.updateClubMember(actor, id, dto);
  }

  @Delete('clubs/:id')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Xóa (thu hồi) 1 thành viên khỏi danh sách CLB' })
  async deleteClubMember(@CurrentUser() actor: any, @Param('id') id: string) {
    return this.groundingImportService.deleteClubMember(actor, id);
  }

  @Get('batches')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Lấy danh sách các lô đã nhập của Khoa' })
  async listBatches(
    @CurrentUser() actor: any,
    @Query('termId') termId: string,
    @Query('type') type?: ImportBatchType,
  ) {
    return this.groundingImportService.listBatches(actor, termId, type);
  }

  @Get('batches/:id')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Xem chi tiết một lô import' })
  async getBatchDetails(@CurrentUser() actor: any, @Param('id') id: string) {
    return this.groundingImportService.getBatchDetails(actor, id);
  }

  @Post('batches/:id/revoke')
  @Roles(Role.STAFF, Role.ADMIN)
  @ApiOperation({ summary: 'Thu hồi toàn bộ lô import căn cứ (Có kiểm tra ràng buộc an toàn)' })
  async revokeBatch(
    @CurrentUser() actor: any,
    @Param('id') id: string,
    @Body() dto: RevokeBatchDto,
  ) {
    return this.groundingImportService.revokeBatch(actor, id, dto.reason);
  }
}
