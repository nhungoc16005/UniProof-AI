import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import {
  IsInt,
  Min,
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { ActivityType } from '@prisma/client';

export class CreateActivityDto {
  @IsString() @IsNotEmpty() termId: string;
  @IsString() @IsNotEmpty() criterionId: string;
  @ApiProperty({ example: 'Ngày hội Hiến máu Nhân đạo ĐHBK 2026' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ enum: ActivityType, example: ActivityType.INTERNAL })
  @IsOptional()
  @IsEnum(ActivityType)
  type?: ActivityType;

  @ApiProperty({ example: 'Đoàn Thanh niên - Hội Sinh viên' })
  @IsString()
  @IsNotEmpty()
  organizer: string;

  @ApiPropertyOptional({ example: '2026-10-15T00:00:00Z' })
  @IsString()
  @IsDateString()
  startDate: string;

  @ApiPropertyOptional({ example: '2026-10-16T00:00:00Z' })
  @IsOptional()
  @IsString()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ example: 'Hội trường khu F' })
  @IsOptional()
  @IsString()
  location?: string;

  @ApiPropertyOptional({ example: 'Chương trình hiến máu tình nguyện vì cộng đồng' })
  @IsOptional()
  @IsString()
  description?: string;
}

export class AddParticipantDto {
  @ApiProperty({ example: '102210001', description: 'Mã số sinh viên tham gia' })
  @IsString()
  @IsNotEmpty()
  studentCode: string;

  @ApiPropertyOptional({ example: 'THAM_GIA_CHINH' })
  @IsOptional()
  @IsString()
  @IsIn(['THAM_GIA_CHINH', 'BAN_TO_CHUC', 'CO_VU', 'PARTICIPANT', 'ORGANIZER', 'CHEERLEADER'])
  formRole?: string;
}

export class UpdateActivityDto extends PartialType(
  OmitType(CreateActivityDto, ['termId', 'criterionId', 'type'] as const),
) {}
export class BatchAttendanceItemDto {
  @IsString() @IsNotEmpty() studentCode: string;
  @IsOptional()
  @IsIn(['THAM_GIA_CHINH', 'BAN_TO_CHUC', 'CO_VU', 'PARTICIPANT', 'ORGANIZER', 'CHEERLEADER'])
  formRole?: string;
  @IsOptional() @IsString() fullName?: string;
  @IsOptional() @IsString() className?: string;
  @IsOptional() @IsString() note?: string;
}

export class BatchAttendanceDto {
  @IsOptional() @IsString() previewKey?: string;
  @IsOptional() @IsString() termId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsString({ each: true }) studentCodes?: string[];
  @IsOptional()
  @IsIn(['THAM_GIA_CHINH', 'BAN_TO_CHUC', 'CO_VU', 'PARTICIPANT', 'ORGANIZER', 'CHEERLEADER'])
  formRole?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(1000) participants?: BatchAttendanceItemDto[];
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsString() source?: string;
}

export class ChangeRoleDto {
  @IsInt() @Min(1) revision: number;
  @IsIn(['THAM_GIA_CHINH', 'BAN_TO_CHUC', 'CO_VU', 'PARTICIPANT', 'ORGANIZER', 'CHEERLEADER']) formRole: string;
}
export class ConfirmAttendanceDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000) @IsString({ each: true }) participantIds: string[];
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000) @IsInt({ each: true }) revisions: number[];
}

export class RevokeAttendanceDto {
  @IsString() @MinLength(5) reason: string;
}
