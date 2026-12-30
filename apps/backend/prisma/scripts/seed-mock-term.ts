import {
  AiProcessingJobStatus,
  AppealStatus,
  AssessmentHandoffStatus,
  AssessmentSubmissionStatus,
  CriterionAssessmentStatus,
  EvidenceStatus,
  ImportBatchStatus,
  ImportBatchType,
  Prisma,
  PrismaClient,
  Role,
  RubricVersionStatus,
  TermStatus,
  VerificationStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import {
  DUT_RUBRIC_CATEGORIES,
  DUT_RUBRIC_CRITERIA,
} from '../../src/criteria/dut-rubric';
import {
  MOCK_DUPLICATE_PHASH,
  MOCK_DUPLICATE_SHA256,
} from '../../src/evidence/ai-mock.adapter';
import { DEFAULT_MOCK_TERM_CODE } from './mock-term-guard';

const prisma = new PrismaClient();

async function ensureActors() {
  let faculty = await prisma.faculty.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!faculty) {
    faculty = await prisma.faculty.upsert({
      where: { code: 'TEST_CNTT' },
      update: {},
      create: { code: 'TEST_CNTT', name: '[TEST] Khoa Công nghệ Thông tin' },
    });
  }

  let cls = await prisma.class.findFirst({
    where: { facultyId: faculty.id },
    orderBy: { createdAt: 'asc' },
  });
  if (!cls) {
    cls = await prisma.class.upsert({
      where: { code: 'TEST_22T1' },
      update: {},
      create: {
        code: 'TEST_22T1',
        name: '[TEST] Lớp 22T_DT1',
        cohort: 'K22',
        facultyId: faculty.id,
      },
    });
  }

  const defaultPassHash = await bcrypt.hash('Test@12345', 10);

  let admin = await prisma.user.findFirst({ where: { role: Role.ADMIN, isActive: true } });
  let adminHint = admin ? `${admin.email} (tài khoản có sẵn trong DB)` : 'test.admin@dut.udn.vn / Test@12345';
  if (!admin) {
    admin = await prisma.user.upsert({
      where: { email: 'test.admin@dut.udn.vn' },
      update: { isActive: true, isFirstLogin: false },
      create: {
        email: 'test.admin@dut.udn.vn',
        password: defaultPassHash,
        fullName: 'TEST Admin CTSV',
        role: Role.ADMIN,
        isFirstLogin: false,
        isActive: true,
      },
    });
  }

  let staff = await prisma.user.findFirst({
    where: { role: Role.STAFF, facultyId: faculty.id, isActive: true },
  });
  let staffHint = staff ? `${staff.email} (tài khoản có sẵn trong DB)` : 'test.staff@dut.udn.vn / Test@12345';
  if (!staff) {
    staff = await prisma.user.upsert({
      where: { email: 'test.staff@dut.udn.vn' },
      update: { facultyId: faculty.id, isActive: true, isFirstLogin: false },
      create: {
        email: 'test.staff@dut.udn.vn',
        password: defaultPassHash,
        fullName: 'TEST Cán bộ Khoa',
        role: Role.STAFF,
        facultyId: faculty.id,
        isFirstLogin: false,
        isActive: true,
      },
    });
  }

  let student = await prisma.user.findFirst({
    where: { role: Role.STUDENT, classId: cls.id, isActive: true },
  });
  let studentHint = student ? `${student.email} (MSSV: ${student.studentCode || 'N/A'})` : 'test.student@dut.udn.vn / Test@12345';
  if (!student) {
    student = await prisma.user.upsert({
      where: { email: 'test.student@dut.udn.vn' },
      update: { classId: cls.id, facultyId: faculty.id, isActive: true, isFirstLogin: false },
      create: {
        email: 'test.student@dut.udn.vn',
        password: defaultPassHash,
        fullName: 'TEST Sinh viên Kiểm thử',
        role: Role.STUDENT,
        studentCode: 'TEST102220001',
        classId: cls.id,
        facultyId: faculty.id,
        isFirstLogin: false,
        isActive: true,
      },
    });
  }

  return { faculty, cls, admin, staff, student, hints: { adminHint, staffHint, studentHint } };
}

async function main() {
  const { faculty, cls, admin, staff, student, hints } = await ensureActors();
  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;

  const term = await prisma.term.upsert({
    where: { code: DEFAULT_MOCK_TERM_CODE },
    update: {},
    create: {
      code: DEFAULT_MOCK_TERM_CODE,
      name: '[TEST] Học kỳ kiểm thử luồng FE-BE-AI',
      startDate: new Date(now.getTime() - 15 * dayMs),
      endDate: new Date(now.getTime() + 60 * dayMs),
      submissionDeadline: new Date(now.getTime() + 14 * dayMs),
      reviewDeadline: new Date(now.getTime() + 30 * dayMs),
      appealDeadline: new Date(now.getTime() + 45 * dayMs),
      status: TermStatus.ACTIVE,
      workflowEnabled: true,
      evidenceBasisWorkflowEnabled: true,
    },
  });

  // Ensure published RubricVersion v1 for TEST_MOCK_FLOW
  let rubricVersion = await prisma.rubricVersion.findUnique({
    where: { termId_version: { termId: term.id, version: 1 } },
    include: { criteria: true },
  });

  if (!rubricVersion) {
    rubricVersion = await prisma.$transaction(async (tx) => {
      const rv = await tx.rubricVersion.create({
        data: {
          termId: term.id,
          version: 1,
          status: RubricVersionStatus.PUBLISHED,
          source: 'DUT_OFFICIAL_RUBRIC',
          publishedAt: now,
        },
      });
      for (const cat of DUT_RUBRIC_CATEGORIES) {
        const createdCat = await tx.rubricCategory.create({
          data: {
            rubricVersionId: rv.id,
            code: cat.code,
            name: cat.name,
            maxScore: cat.maxScore,
            position: cat.position,
          },
        });
        const items = DUT_RUBRIC_CRITERIA.filter((c) => c.category === cat.code);
        await tx.criterion.createMany({
          data: items.map((c) => ({
            rubricVersionId: rv.id,
            categoryId: createdCat.id,
            code: c.code,
            name: c.name,
            description: c.description,
            minScore: 0,
            maxScore: c.maxScore,
            category: cat.code,
            scoringConfig: c.scoringConfig as Prisma.InputJsonValue,
          })),
        });
      }
      return tx.rubricVersion.findUniqueOrThrow({
        where: { id: rv.id },
        include: { criteria: true },
      });
    });
  }

  const criterionEvidence =
    rubricVersion.criteria.find((c) => c.code === '8') || rubricVersion.criteria[0];
  const criterionAcademic =
    rubricVersion.criteria.find((c) => c.code === '1') || rubricVersion.criteria[0];

  await prisma.assessmentHandoff.upsert({
    where: { studentId_termId: { studentId: student.id, termId: term.id } },
    update: {},
    create: {
      studentId: student.id,
      termId: term.id,
      rubricVersionId: rubricVersion.id,
      classId: cls.id,
      facultyId: faculty.id,
      status: AssessmentHandoffStatus.WORKING,
    },
  });

  await prisma.assessmentSubmission.upsert({
    where: {
      studentId_termId_rubricVersionId: {
        studentId: student.id,
        termId: term.id,
        rubricVersionId: rubricVersion.id,
      },
    },
    update: {},
    create: {
      studentId: student.id,
      termId: term.id,
      rubricVersionId: rubricVersion.id,
      status: AssessmentSubmissionStatus.SUBMITTED,
      submittedAt: now,
    },
  });

  const assessment = await prisma.criterionAssessment.upsert({
    where: {
      studentId_termId_criterionId: {
        studentId: student.id,
        termId: term.id,
        criterionId: criterionEvidence.id,
      },
    },
    update: {},
    create: {
      studentId: student.id,
      termId: term.id,
      criterionId: criterionEvidence.id,
      selfScore: criterionEvidence.maxScore,
      selfNote: '[TEST] Tự đánh giá kiểm thử luồng AI',
      status: CriterionAssessmentStatus.NEEDS_VERIFICATION,
    },
  });

  // Helper idempotent tạo minh chứng theo tên hoạt động duy nhất trong kỳ test
  const ensureMockEvidence = async (opts: {
    tag: string;
    activityName: string;
    fileName: string;
    status: EvidenceStatus;
    sha256?: string | null;
    pHash?: string | null;
    aiScenario?: 'GREEN' | 'YELLOW_STRONG' | 'RED' | 'DUPLICATE' | 'TIMEOUT' | 'HTTP_5XX' | 'QUEUED';
  }) => {
    const existing = await prisma.evidence.findFirst({
      where: {
        termId: term.id,
        studentId: student.id,
        declaredActivityName: opts.activityName,
      },
    });
    if (existing) return existing;

    return prisma.$transaction(async (tx) => {
      const ev = await tx.evidence.create({
        data: {
          studentId: student.id,
          termId: term.id,
          criterionAssessmentId: assessment.id,
          declaredActivityName: opts.activityName,
          description: `[TEST:${opts.tag}] Minh chứng mẫu kiểm thử kịch bản ${opts.tag}`,
          declaredRole: 'PARTICIPANT',
          evidenceType: 'GIAY_XAC_NHAN',
          status: opts.status,
          participationDate: now,
        },
      });

      const file = await tx.evidenceFile.create({
        data: {
          evidenceId: ev.id,
          fileUrl: `evidence/${student.id}/${term.id}/${opts.fileName}`,
          fileType: 'image/png',
          fileName: opts.fileName,
          fileSize: 102400,
          sha256: opts.sha256 ?? null,
          pHash: opts.pHash ?? null,
        },
      });

      if (!opts.aiScenario) return ev;

      if (opts.aiScenario === 'QUEUED') {
        await tx.aiProcessingJob.create({
          data: {
            evidenceId: ev.id,
            status: AiProcessingJobStatus.QUEUED,
            attempts: 0,
          },
        });
        return ev;
      }

      if (opts.aiScenario === 'TIMEOUT' || opts.aiScenario === 'HTTP_5XX') {
        const errMsg = 'AI chưa xử lý được phản hồi; hồ sơ được giữ để cán bộ kiểm tra.';
        const job = await tx.aiProcessingJob.create({
          data: {
            evidenceId: ev.id,
            status: AiProcessingJobStatus.FAILED,
            attempts: 3,
            error: errMsg,
            startedAt: now,
            completedAt: now,
          },
        });
        await tx.aiPipelineRun.create({
          data: {
            jobId: job.id,
            evidenceId: ev.id,
            actorType: 'AI',
            attempt: 3,
            status: 'FAILED',
            inputVersion: 1,
            inputHash: `mock-hash-${opts.tag}`,
            rubricVersionId: rubricVersion!.id,
            error: errMsg,
            completedAt: now,
            steps: {
              create: {
                stepKey: 'EXTERNAL_PIPELINE',
                status: 'FAILED',
                error: errMsg,
                output: {
                  status: 'FAILED',
                  errorCode: opts.aiScenario,
                  latencyMs: opts.aiScenario === 'TIMEOUT' ? 60015 : 320,
                } as Prisma.InputJsonValue,
                completedAt: now,
              },
            },
          },
        });
        return ev;
      }

      const isInvalid = opts.aiScenario === 'RED' || opts.aiScenario === 'DUPLICATE';
      const score = isInvalid ? 0 : opts.aiScenario === 'YELLOW_STRONG' ? Math.max(0, criterionEvidence.maxScore - 1) : criterionEvidence.maxScore;
      const confidence = opts.aiScenario === 'GREEN' ? 94 : opts.aiScenario === 'YELLOW_STRONG' ? 78 : 22;

      const job = await tx.aiProcessingJob.create({
        data: {
          evidenceId: ev.id,
          status: AiProcessingJobStatus.COMPLETED,
          attempts: 1,
          startedAt: now,
          completedAt: now,
        },
      });
      await tx.aiPipelineRun.create({
        data: {
          jobId: job.id,
          evidenceId: ev.id,
          actorType: 'AI',
          attempt: 1,
          status: 'COMPLETED',
          inputVersion: 1,
          inputHash: `mock-hash-${opts.tag}`,
          rubricVersionId: rubricVersion!.id,
          output: {
            actorType: 'AI',
            schemaVersion: '1.0',
            aiDecision: isInvalid ? 'INVALID' : 'REVIEW',
            tier: opts.aiScenario,
            confidenceScore: confidence,
            decisionReason: `[TEST:${opts.aiScenario}] Kết quả AI mẫu để kiểm thử giao diện`,
            checkerResults: [
              {
                checker: 'identity',
                status: opts.aiScenario === 'RED' ? 'FAIL' : 'PASS',
                score_delta: 0,
                evidence: {},
                message_vi: opts.aiScenario === 'RED' ? 'MSSV không khớp hồ sơ.' : 'Khớp hồ sơ sinh viên.',
              },
            ],
            scoreBreakdown: [{ component: 'mock', source: 'SEED', status: isInvalid ? 'FAIL' : 'PASS', score: confidence, weight: 100 }],
          } as Prisma.InputJsonValue,
          completedAt: now,
          steps: {
            create: {
              stepKey: 'EXTERNAL_PIPELINE',
              status: 'COMPLETED',
              output: { status: 'COMPLETED', errorCode: null, latencyMs: 140 } as Prisma.InputJsonValue,
              completedAt: now,
            },
          },
        },
      });

      await tx.ocrResult.create({
        data: {
          evidenceFileId: file.id,
          evidenceId: ev.id,
          extractedText: `[TEST:${opts.aiScenario}] ${student.fullName} - ${student.studentCode || 'N/A'} - ${opts.activityName}`,
          studentNameExtracted: opts.aiScenario === 'RED' ? 'Nguyễn Văn Khác' : student.fullName,
          studentCodeExtracted: opts.aiScenario === 'RED' ? '999999999' : student.studentCode,
          activityNameExtracted: opts.activityName,
          organizerExtracted: 'Đoàn Thanh niên DUT',
          dateExtracted: now.toISOString().slice(0, 10),
          confidenceScore: confidence / 100,
        },
      });

      await tx.verificationResult.create({
        data: {
          evidenceId: ev.id,
          verificationLevel: 2,
          status: isInvalid ? VerificationStatus.INVALID : VerificationStatus.PLAUSIBLE,
          activityExistsVerified: !isInvalid,
          studentParticipationVerified: false,
          sourceDescription: `[TEST:${opts.aiScenario}] Đối chiếu tự động trong môi trường kiểm thử`,
        },
      });

      if (opts.aiScenario === 'RED') {
        await tx.anomalyFlag.create({
          data: {
            evidenceId: ev.id,
            flagType: 'INCONSISTENT_INFO',
            description: '[TEST] MSSV và họ tên trích xuất không khớp hồ sơ sinh viên.',
            severity: 'HIGH',
          },
        });
      } else if (opts.aiScenario === 'DUPLICATE') {
        await tx.anomalyFlag.create({
          data: {
            evidenceId: ev.id,
            flagType: 'DUPLICATE',
            description: '[TEST] Phát hiện trùng lặp SHA-256 trên EvidenceFile.',
            severity: 'HIGH',
          },
        });
      }

      await tx.aiSuggestion.create({
        data: {
          evidenceId: ev.id,
          criterionId: criterionEvidence.id,
          suggestedScore: score,
          reasoning: `[TEST:${opts.aiScenario}] Gợi ý điểm mẫu cho tiêu chí ${criterionEvidence.code}`,
          confidenceScore: confidence / 100,
        },
      });

      return ev;
    });
  };

  await ensureMockEvidence({
    tag: 'GREEN',
    activityName: '[TEST] Hoạt động Tình nguyện Xanh (GREEN)',
    fileName: 'mock_green_volunteer.png',
    status: EvidenceStatus.NEEDS_HUMAN_REVIEW,
    sha256: 'test-green-sha256-0001',
    pHash: '1111222233334444',
    aiScenario: 'GREEN',
  });
  await ensureMockEvidence({
    tag: 'YELLOW',
    activityName: '[TEST] Hội thảo Chuyển đổi số (YELLOW_STRONG)',
    fileName: 'mock_yellow_workshop.png',
    status: EvidenceStatus.NEEDS_HUMAN_REVIEW,
    sha256: 'test-yellow-sha256-0002',
    pHash: '2222333344445555',
    aiScenario: 'YELLOW_STRONG',
  });
  await ensureMockEvidence({
    tag: 'RED',
    activityName: '[TEST] Minh chứng Sai MSSV (RED)',
    fileName: 'mock_red_mismatch.png',
    status: EvidenceStatus.INVALID,
    sha256: 'test-red-sha256-0003',
    pHash: '3333444455556666',
    aiScenario: 'RED',
  });
  await ensureMockEvidence({
    tag: 'DUP_ORIGINAL',
    activityName: '[TEST] Minh chứng Gốc trước trùng lặp (DUP-1)',
    fileName: 'mock_dup_first.png',
    status: EvidenceStatus.NEEDS_HUMAN_REVIEW,
    sha256: MOCK_DUPLICATE_SHA256,
    pHash: MOCK_DUPLICATE_PHASH,
    aiScenario: 'GREEN',
  });
  await ensureMockEvidence({
    tag: 'DUP_MATCH',
    activityName: '[TEST] Minh chứng Trùng ảnh (DUPLICATE)',
    fileName: 'mock_dup_second.png',
    status: EvidenceStatus.INVALID,
    sha256: MOCK_DUPLICATE_SHA256,
    pHash: MOCK_DUPLICATE_PHASH,
    aiScenario: 'DUPLICATE',
  });
  await ensureMockEvidence({
    tag: 'TIMEOUT',
    activityName: '[TEST] Minh chứng AI Quá thời gian chờ (TIMEOUT)',
    fileName: 'mock_timeout_case.png',
    status: EvidenceStatus.NEEDS_HUMAN_REVIEW,
    aiScenario: 'TIMEOUT',
  });
  await ensureMockEvidence({
    tag: 'HTTP_5XX',
    activityName: '[TEST] Minh chứng AI Lỗi HTTP 500 (HTTP_5XX)',
    fileName: 'mock_error_case.png',
    status: EvidenceStatus.NEEDS_HUMAN_REVIEW,
    aiScenario: 'HTTP_5XX',
  });
  await ensureMockEvidence({
    tag: 'DRAFT',
    activityName: '[TEST] Minh chứng Bản nháp chưa nộp (DRAFT)',
    fileName: 'mock_draft.png',
    status: EvidenceStatus.DRAFT,
  });
  await ensureMockEvidence({
    tag: 'PROCESSING',
    activityName: '[TEST] Minh chứng Đang chờ AI xử lý (PROCESSING)',
    fileName: 'mock_processing.png',
    status: EvidenceStatus.PROCESSING,
    aiScenario: 'QUEUED',
  });

  // Auxiliary data: Activities (School + Faculty CONFIRMED), Club/Class Groundings (TC4 + TC14), AcademicGrounding, Appeal
  const criterionCommunity =
    rubricVersion.criteria.find((c) => c.code === '12') || criterionEvidence;
  const criterionClub = rubricVersion.criteria.find((c) => c.code === '4');
  const criterionClassOfficer = rubricVersion.criteria.find((c) => c.code === '14');

  const existingFacultyActivity = await prisma.activity.findFirst({
    where: { termId: term.id, name: '[TEST] Ngày hội Hiến máu Nhân đạo' },
  });
  if (!existingFacultyActivity) {
    await prisma.activity.create({
      data: {
        name: '[TEST] Ngày hội Hiến máu Nhân đạo',
        type: 'INTERNAL',
        organizer: 'Đoàn Khoa CNTT',
        termId: term.id,
        facultyId: faculty.id,
        criterionId: criterionEvidence.id,
        createdById: staff.id,
        startDate: now,
        participants: {
          create: {
            studentId: student.id,
            formRole: 'PARTICIPANT',
            status: 'CONFIRMED',
            confirmedById: staff.id,
            confirmedAt: now,
          },
        },
      },
    });
  }

  const existingSchoolActivity = await prisma.activity.findFirst({
    where: { termId: term.id, name: '[TEST] Chiến dịch Mùa hè Xanh cấp Trường' },
  });
  if (!existingSchoolActivity) {
    await prisma.activity.create({
      data: {
        name: '[TEST] Chiến dịch Mùa hè Xanh cấp Trường',
        type: 'INTERNAL',
        organizer: 'Đoàn Thanh niên ĐHBK',
        termId: term.id,
        facultyId: null,
        criterionId: criterionCommunity.id,
        createdById: admin.id,
        startDate: new Date(now.getTime() - 2 * dayMs),
        participants: {
          create: {
            studentId: student.id,
            formRole: 'PARTICIPATED',
            status: 'CONFIRMED',
            confirmedById: admin.id,
            confirmedAt: now,
          },
        },
      },
    });
  }

  const clubBatchKey = `${DEFAULT_MOCK_TERM_CODE}_CLUB_TC4_BATCH_1`;
  const existingClubBatch = await prisma.importBatch.findUnique({ where: { idempotencyKey: clubBatchKey } });
  if (!existingClubBatch && criterionClub) {
    await prisma.$transaction(async (tx) => {
      const batch = await tx.importBatch.create({
        data: {
          termId: term.id,
          facultyId: null,
          type: ImportBatchType.CLUB_LEADERSHIP,
          source: 'TEST_CLB_HocThuat.xlsx',
          importedById: admin.id,
          totalRows: 1,
          validRows: 1,
          status: ImportBatchStatus.ACTIVE,
          idempotencyKey: clubBatchKey,
        },
      });
      await tx.clubLeadershipGrounding.create({
        data: {
          batchId: batch.id,
          termId: term.id,
          studentId: student.id,
          criterionCode: criterionClub.code,
          organizationName: '[TEST] CLB Lập trình & AI DUT',
          roleTitle: 'Thành viên tích cực',
          source: 'Phòng CTSV (Mock)',
        },
      });
    });
  }
  if (criterionClub) {
    await prisma.criterionAssessment.upsert({
      where: {
        studentId_termId_criterionId: {
          studentId: student.id,
          termId: term.id,
          criterionId: criterionClub.id,
        },
      },
      update: {
        suggestedScore: criterionClub.maxScore,
        status: CriterionAssessmentStatus.READY_FOR_REVIEW,
        verifiedData: {
          source: 'CLUB_LEADERSHIP',
          organizationName: '[TEST] CLB Lập trình & AI DUT',
          roleTitle: 'Thành viên tích cực',
        } as Prisma.InputJsonValue,
      },
      create: {
        studentId: student.id,
        termId: term.id,
        criterionId: criterionClub.id,
        selfScore: criterionClub.maxScore,
        suggestedScore: criterionClub.maxScore,
        status: CriterionAssessmentStatus.READY_FOR_REVIEW,
        verifiedData: {
          source: 'CLUB_LEADERSHIP',
          organizationName: '[TEST] CLB Lập trình & AI DUT',
          roleTitle: 'Thành viên tích cực',
        } as Prisma.InputJsonValue,
      },
    });
  }

  const classOfficerBatchKey = `${DEFAULT_MOCK_TERM_CODE}_CLUB_TC14_BATCH_1`;
  const existingClassOfficerBatch = await prisma.importBatch.findUnique({ where: { idempotencyKey: classOfficerBatchKey } });
  if (!existingClassOfficerBatch && criterionClassOfficer) {
    await prisma.$transaction(async (tx) => {
      const batch = await tx.importBatch.create({
        data: {
          termId: term.id,
          facultyId: faculty.id,
          type: ImportBatchType.CLUB_LEADERSHIP,
          source: 'TEST_BCS_Lop.xlsx',
          importedById: staff.id,
          totalRows: 1,
          validRows: 1,
          status: ImportBatchStatus.ACTIVE,
          idempotencyKey: classOfficerBatchKey,
        },
      });
      await tx.clubLeadershipGrounding.create({
        data: {
          batchId: batch.id,
          termId: term.id,
          studentId: student.id,
          criterionCode: criterionClassOfficer.code,
          organizationName: `[TEST] Ban cán sự lớp ${cls.code}`,
          roleTitle: 'Lớp trưởng',
          source: 'Khoa xác nhận (Mock)',
        },
      });
    });
  }
  if (criterionClassOfficer) {
    await prisma.criterionAssessment.upsert({
      where: {
        studentId_termId_criterionId: {
          studentId: student.id,
          termId: term.id,
          criterionId: criterionClassOfficer.id,
        },
      },
      update: {
        suggestedScore: criterionClassOfficer.maxScore,
        status: CriterionAssessmentStatus.READY_FOR_REVIEW,
        verifiedData: {
          source: 'CLUB_LEADERSHIP',
          organizationName: `[TEST] Ban cán sự lớp ${cls.code}`,
          roleTitle: 'Lớp trưởng',
        } as Prisma.InputJsonValue,
      },
      create: {
        studentId: student.id,
        termId: term.id,
        criterionId: criterionClassOfficer.id,
        selfScore: criterionClassOfficer.maxScore,
        suggestedScore: criterionClassOfficer.maxScore,
        status: CriterionAssessmentStatus.READY_FOR_REVIEW,
        verifiedData: {
          source: 'CLUB_LEADERSHIP',
          organizationName: `[TEST] Ban cán sự lớp ${cls.code}`,
          roleTitle: 'Lớp trưởng',
        } as Prisma.InputJsonValue,
      },
    });
  }

  const batchKey = `${DEFAULT_MOCK_TERM_CODE}_ACADEMIC_BATCH_1`;
  const existingBatch = await prisma.importBatch.findUnique({ where: { idempotencyKey: batchKey } });
  if (!existingBatch) {
    await prisma.importBatch.create({
      data: {
        termId: term.id,
        facultyId: faculty.id,
        type: ImportBatchType.ACADEMIC,
        source: 'TEST_HocVu_Mock.xlsx',
        importedById: staff.id,
        totalRows: 1,
        validRows: 1,
        status: ImportBatchStatus.ACTIVE,
        idempotencyKey: batchKey,
        academicGroundings: {
          create: {
            termId: term.id,
            studentId: student.id,
            criterionCode: criterionAcademic.code,
            data: { unexcusedAbsences: 0, examBans: 0 },
            source: 'Phòng Đào tạo (Mock)',
          },
        },
      },
    });
  }

  const existingAppeal = await prisma.appeal.findFirst({
    where: { termId: term.id, studentId: student.id },
  });
  if (!existingAppeal) {
    await prisma.appeal.create({
      data: {
        termId: term.id,
        studentId: student.id,
        criterionAssessmentId: assessment.id,
        content: '[TEST] Đơn phúc khảo mẫu để kiểm thử luồng F11',
        requestedScore: criterionEvidence.maxScore,
        status: AppealStatus.PENDING,
      },
    });
  }

  console.log(`\n✅ Đã seed kỳ kiểm thử cô lập: ${term.code} (${term.id})`);
  console.log('   - Tài khoản ADMIN  :', hints.adminHint);
  console.log('   - Tài khoản STAFF  :', hints.staffHint);
  console.log('   - Tài khoản STUDENT:', hints.studentHint);
}

main()
  .catch((err) => {
    console.error('Seed mock term thất bại:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
