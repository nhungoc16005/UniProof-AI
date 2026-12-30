import { Controller, Header, MessageEvent, Sse, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RealtimeService, RealtimeUserContext } from './realtime.service';

@ApiTags('Realtime')
@Controller('realtime')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class RealtimeController {
  constructor(private readonly realtimeService: RealtimeService) {}

  @Sse('stream')
  @Header('Cache-Control', 'no-cache, no-transform')
  @Header('X-Accel-Buffering', 'no')
  @ApiOperation({ summary: 'Luồng SSE realtime theo phân quyền người dùng hiện tại' })
  stream(@CurrentUser() user: RealtimeUserContext): Observable<MessageEvent> {
    return this.realtimeService.streamForUser({
      id: user.id,
      role: user.role,
      facultyId: user.facultyId,
    });
  }
}
