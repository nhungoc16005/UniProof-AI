import { Module } from '@nestjs/common';
import { EvidenceService } from './evidence.service';
import { EvidenceController } from './evidence.controller';
import { EvidenceProcessingWorker } from './evidence-processing.worker';
import { AiMockAdapter } from './ai-mock.adapter';

@Module({
  controllers: [EvidenceController],
  providers: [
    EvidenceService,
    { provide: AiMockAdapter, useFactory: () => new AiMockAdapter() },
    EvidenceProcessingWorker,
  ],
  exports: [EvidenceService],
})
export class EvidenceModule {}
