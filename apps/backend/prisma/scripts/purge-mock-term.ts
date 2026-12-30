import { PrismaClient } from '@prisma/client';
import { assertTestTermCode, parseMockTermArg } from './mock-term-guard';

const prisma = new PrismaClient();

async function main() {
  const termCode = assertTestTermCode(parseMockTermArg(process.argv.slice(2)));

  const term = await prisma.term.findUnique({ where: { code: termCode } });
  if (!term) {
    console.log(`Không tìm thấy kỳ kiểm thử "${termCode}". Không có dữ liệu nào bị xóa.`);
    return;
  }

  const counts = await prisma.$transaction(async (tx) => {
    const stats: Record<string, number> = {};
    const evidences = await tx.evidence.findMany({ where: { termId: term.id }, select: { id: true } });
    const evidenceIds = evidences.map((e) => e.id);
    const appeals = await tx.appeal.findMany({ where: { termId: term.id }, select: { id: true } });
    const appealIds = appeals.map((a) => a.id);
    const runs = evidenceIds.length
      ? await tx.aiPipelineRun.findMany({ where: { evidenceId: { in: evidenceIds } }, select: { id: true } })
      : [];
    const runIds = runs.map((r) => r.id);
    const activities = await tx.activity.findMany({ where: { termId: term.id }, select: { id: true } });
    const activityIds = activities.map((a) => a.id);
    const rubricVersions = await tx.rubricVersion.findMany({ where: { termId: term.id }, select: { id: true } });
    const rubricVersionIds = rubricVersions.map((r) => r.id);

    // 1. Notifications & AuditLogs referencing this term/evidences
    const delNotif = await tx.notification.deleteMany({
      where: {
        OR: [
          ...(evidenceIds.length ? [{ relatedEvidenceId: { in: evidenceIds } }] : []),
          { targetPath: { contains: term.id } },
        ],
      },
    });
    stats.Notification = delNotif.count;

    const delAudit = await tx.auditLog.deleteMany({
      where: { entityId: { in: [term.id, ...evidenceIds, ...appealIds, ...rubricVersionIds] } },
    });
    stats.AuditLog = delAudit.count;

    // 2. Correction requests, Appeals & Attachments
    stats.PublicationCorrectionRequest = (await tx.publicationCorrectionRequest.deleteMany({ where: { termId: term.id } })).count;
    stats.AppealAttachment = appealIds.length
      ? (await tx.appealAttachment.deleteMany({ where: { appealId: { in: appealIds } } })).count
      : 0;
    stats.Appeal = (await tx.appeal.deleteMany({ where: { termId: term.id } })).count;

    // 3. Publications & Handoffs
    stats.AssessmentPublication = (await tx.assessmentPublication.deleteMany({ where: { termId: term.id } })).count;
    stats.AssessmentHandoff = (await tx.assessmentHandoff.deleteMany({ where: { termId: term.id } })).count;

    // 4. Evidence sub-resources, AI jobs/runs/steps & Evidence
    if (evidenceIds.length) {
      stats.SupplementRequest = (await tx.supplementRequest.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.Review = (await tx.review.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.AiSuggestion = (await tx.aiSuggestion.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.AnomalyFlag = (await tx.anomalyFlag.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.VerificationResult = (await tx.verificationResult.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.OcrResult = (await tx.ocrResult.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.AiPipelineStep = runIds.length
        ? (await tx.aiPipelineStep.deleteMany({ where: { runId: { in: runIds } } })).count
        : 0;
      stats.AiPipelineRun = (await tx.aiPipelineRun.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.AiProcessingJob = (await tx.aiProcessingJob.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.EvidenceFile = (await tx.evidenceFile.deleteMany({ where: { evidenceId: { in: evidenceIds } } })).count;
      stats.Evidence = (await tx.evidence.deleteMany({ where: { id: { in: evidenceIds } } })).count;
    }

    // 5. Assessments & Submissions
    stats.CriterionAssessment = (await tx.criterionAssessment.deleteMany({ where: { termId: term.id } })).count;
    stats.AssessmentSubmission = (await tx.assessmentSubmission.deleteMany({ where: { termId: term.id } })).count;

    // 6. Grounding, ImportBatches, Activities & Extensions
    stats.AcademicGrounding = (await tx.academicGrounding.deleteMany({ where: { termId: term.id } })).count;
    stats.ClubLeadershipGrounding = (await tx.clubLeadershipGrounding.deleteMany({ where: { termId: term.id } })).count;
    stats.ActivityParticipant = activityIds.length
      ? (await tx.activityParticipant.deleteMany({ where: { activityId: { in: activityIds } } })).count
      : 0;
    stats.ImportBatch = (await tx.importBatch.deleteMany({ where: { termId: term.id } })).count;
    stats.Activity = (await tx.activity.deleteMany({ where: { termId: term.id } })).count;
    stats.AssessmentDeadlineExtension = (await tx.assessmentDeadlineExtension.deleteMany({ where: { termId: term.id } })).count;

    // 7. Rubric of this term & Term itself
    if (rubricVersionIds.length) {
      stats.Criterion = (await tx.criterion.deleteMany({ where: { rubricVersionId: { in: rubricVersionIds } } })).count;
      stats.RubricCategory = (await tx.rubricCategory.deleteMany({ where: { rubricVersionId: { in: rubricVersionIds } } })).count;
      stats.RubricVersion = (await tx.rubricVersion.deleteMany({ where: { id: { in: rubricVersionIds } } })).count;
    }
    stats.Term = (await tx.term.deleteMany({ where: { id: term.id } })).count;

    // 8. Clean up ONLY unreferenced TEST_ synthetic actors if created by seed-mock-term
    const testUsers = await tx.user.findMany({
      where: { email: { startsWith: 'test.' } },
      select: { id: true },
    });
    let deletedUsers = 0;
    for (const u of testUsers) {
      const refs =
        (await tx.assessmentHandoff.count({ where: { studentId: u.id } })) +
        (await tx.criterionAssessment.count({ where: { studentId: u.id } })) +
        (await tx.evidence.count({ where: { studentId: u.id } })) +
        (await tx.importBatch.count({ where: { importedById: u.id } }));
      if (refs === 0) {
        await tx.notification.deleteMany({ where: { userId: u.id } });
        await tx.auditLog.deleteMany({ where: { userId: u.id } });
        await tx.user.delete({ where: { id: u.id } });
        deletedUsers += 1;
      }
    }
    if (deletedUsers) stats.TestUser = deletedUsers;

    const testClasses = await tx.class.findMany({ where: { code: { startsWith: 'TEST_' } }, select: { id: true } });
    let deletedClasses = 0;
    for (const c of testClasses) {
      const refs = (await tx.user.count({ where: { classId: c.id } })) + (await tx.assessmentHandoff.count({ where: { classId: c.id } }));
      if (refs === 0) {
        await tx.class.delete({ where: { id: c.id } });
        deletedClasses += 1;
      }
    }
    if (deletedClasses) stats.TestClass = deletedClasses;

    const testFaculties = await tx.faculty.findMany({ where: { code: { startsWith: 'TEST_' } }, select: { id: true } });
    let deletedFaculties = 0;
    for (const f of testFaculties) {
      const refs =
        (await tx.class.count({ where: { facultyId: f.id } })) +
        (await tx.user.count({ where: { facultyId: f.id } })) +
        (await tx.assessmentHandoff.count({ where: { facultyId: f.id } }));
      if (refs === 0) {
        await tx.faculty.delete({ where: { id: f.id } });
        deletedFaculties += 1;
      }
    }
    if (deletedFaculties) stats.TestFaculty = deletedFaculties;

    return stats;
  });

  console.log(`\n🧹 Đã xóa sạch dữ liệu kỳ kiểm thử "${termCode}":`);
  for (const [table, count] of Object.entries(counts)) {
    if (count > 0) console.log(`   - ${table}: ${count}`);
  }
}

main()
  .catch((err) => {
    console.error(err.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
