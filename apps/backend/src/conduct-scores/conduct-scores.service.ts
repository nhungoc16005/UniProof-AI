import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { WorkflowService } from '../evaluation-workflow/workflow.service';
import { ReportsService } from '../reports/reports.service';
import { WorkflowQueryDto } from '../evaluation-workflow/dto/workflow-query.dto';
import { classification, criterionComplete, roundScore, sumCategory } from '../evaluation-workflow/evaluation-policy';
import { EvidenceStatus, TermStatus } from '@prisma/client';

@Injectable()
export class ConductScoresService {
  constructor(private prisma: PrismaService, private workflow: WorkflowService, private reports: ReportsService) {}

  async resolveTermId(termId?: string): Promise<string | null> {
    if (termId) {
      const term = await this.prisma.term.findUnique({ where: { id: termId } });
      if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
      return term.id;
    }
    const activeTerm = await this.prisma.term.findFirst({ where: { status: TermStatus.ACTIVE } });
    if (activeTerm) return activeTerm.id;
    const latestTerm = await this.prisma.term.findFirst({ orderBy: { startDate: 'desc' } });
    return latestTerm?.id ?? null;
  }

  getEmptyScore() {
    return {
      officialScore: 0,
      pendingScore: 0,
      classification: 'CHƯA_XẾP_LOẠI',
      categories: [],
    };
  }

  async getDashboard(studentId: string, termId?: string, staffView = false) {
    if (!termId) {
      return this.getEmptyScore();
    }
    const activeTermId = termId;

    const rubricVersion = await this.prisma.rubricVersion.findFirst({
      where: { termId: activeTermId, status: 'PUBLISHED' },
      include: { categories: { orderBy: { position: 'asc' }, include: { criteria: { orderBy: { code: 'asc' } } } } },
      orderBy: { version: 'desc' },
    });
    const term = await this.prisma.term.findUnique({ where: { id: activeTermId } });
    if (rubricVersion && term?.workflowEnabled && !staffView) {
      const publication = await this.workflow.publication(studentId, activeTermId);
      const published = publication?.snapshot as any;
      const rawCategories = published?.categories ?? rubricVersion.categories.map(c => ({ key: c.code, name: c.name, maxScore: c.maxScore, score: null, criteria: c.criteria }));
      return {
        termId: activeTermId, rubricVersion: { id: rubricVersion.id, version: rubricVersion.version },
        officialScore: published?.totalScore ?? null, scoreInProgress: null,
        classification: published?.classification ?? 'CHƯA CÔNG BỐ',
        status: publication ? term.status === 'CLOSED' ? 'FINAL' : 'PROVISIONAL' : 'NOT_PUBLISHED',
        publication: publication ? { revision: publication.revision, publishedAt: publication.publishedAt } : null,
        appealDeadline: term.appealDeadline,
        categories: this.sanitizeCategoriesForStudent(rawCategories),
        recentEvidences: [],
      };
    }
    if (rubricVersion) {
      const [assessments, recentEvidences] = await Promise.all([
        this.prisma.criterionAssessment.findMany({
          where: { studentId, termId: activeTermId, criterion: { rubricVersionId: rubricVersion.id } },
          include: { criterion: true },
        }),
        this.prisma.evidence.findMany({
          where: { studentId, termId: activeTermId },
          orderBy: { submittedAt: 'desc' },
          take: 5,
          include: { reviews: { orderBy: { createdAt: 'desc' }, take: 1 } },
        }),
      ]);
      const byCriterion = new Map(assessments.map((assessment) => [assessment.criterionId, assessment]));
      let totalScore = 0;
      let finalizedCount = 0;
      const categories = rubricVersion.categories.map((category) => {
        let score = 0;
        const criteria = category.criteria.map((criterion) => {
          const assessment = byCriterion.get(criterion.id) || null;
          if (criterionComplete(assessment ?? undefined)) {
            score += assessment!.officialScore!;
            finalizedCount++;
          }
          return { ...criterion, assessment };
        });
        score = sumCategory(category.maxScore, [score]);
        totalScore += score;
        return { key: category.code, name: category.name, score, maxScore: category.maxScore, criteria };
      });
      totalScore = roundScore(Math.min(100, totalScore));
      const totalCriteria = rubricVersion.categories.reduce((sum, category) => sum + category.criteria.length, 0);
      const allCategoriesNonEmpty = rubricVersion.categories.length > 0 && rubricVersion.categories.every((c) => c.criteria.length > 0);
      const isComplete = allCategoriesNonEmpty && totalCriteria > 0 && finalizedCount === totalCriteria;
      return {
        termId: activeTermId,
        rubricVersion: { id: rubricVersion.id, version: rubricVersion.version },
        officialScore: isComplete ? totalScore : null,
        scoreInProgress: totalScore,
        pendingCriteriaCount: totalCriteria - finalizedCount,
        status: isComplete ? 'READY_TO_CLOSE' : 'IN_PROGRESS',
        classification: isComplete
          ? classification(totalScore)
          : 'CHƯA XẾP LOẠI',
        categories: staffView ? categories : this.sanitizeCategoriesForStudent(categories),
        recentEvidences: staffView
          ? recentEvidences
          : recentEvidences.map((ev: any) => {
              const { lockedById: _lId, lockedBy: _lBy, lockedAt: _lAt, anomalyFlags: _flags, aiProcessingJobs: _jobs, ...safeEv } = ev;
              return {
                ...safeEv,
                reviews: Array.isArray(ev.reviews)
                  ? ev.reviews.map((r: any) => ({
                      id: r.id,
                      decision: r.decision,
                      finalScore: r.finalScore,
                      reason: r.reason,
                      createdAt: r.createdAt,
                    }))
                  : [],
              };
            }),
      };
    }

    // Kỳ không có rubric phiên bản không có nguồn điểm chính thức hợp lệ.
    return {
      termId: activeTermId,
      officialScore: null,
      scoreInProgress: null,
      classification: 'CHƯA_XẾP_LOẠI',
      status: 'NO_RUBRIC',
      categories: [],
      recentEvidences: [],
    };
  }

  async getScoreByStudent(studentId: string, termId?: string) {
    return this.getDashboard(studentId, termId, true);
  }

  async traceEvidenceScore(evidenceId: string) {
    const evidence = await this.prisma.evidence.findUnique({
      where: { id: evidenceId },
      include: {
        student: { select: { fullName: true, studentCode: true } },
        term: { select: { name: true } },
        reviews: {
          include: {
            reviewer: { select: { fullName: true, role: true } },
            criterion: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!evidence) throw new NotFoundException('Không tìm thấy hồ sơ');

    return {
      evidenceId: evidence.id,
      activityName: evidence.declaredActivityName,
      status: evidence.status,
      student: evidence.student,
      term: evidence.term,
      history: evidence.reviews.map((r) => ({
        decision: r.decision,
        finalScore: r.finalScore,
        criterion: r.criterion ? `${r.criterion.code} - ${r.criterion.name}` : null,
        reviewer: r.reviewer?.fullName,
        reason: r.reason,
        timestamp: r.createdAt,
      })),
    };
  }

  async getClassScores(classId: string, termId: string | undefined, actor: any) {
    const cls = await this.prisma.class.findUniqueOrThrow({ where: { id: classId }, include: { faculty: true } });
    const report = await this.reports.results(actor, termId, Object.assign(new WorkflowQueryDto(), { classId }), true);
    return { class: cls, term: report.term, summary: {
      totalStudents: report.total, evaluatedCount: report.totalEvaluated, completedScoreCount: report.totalEvaluated, avgScore: report.averageScore,
      excellentCount: report.distribution.XUAT_SAC, goodCount: report.distribution.TOT, fairCount: report.distribution.KHA, averageCount: report.distribution.TRUNG_BINH, weakCount: report.distribution.YEU,
      notSubmittedCount: report.summary.notSubmitted, pendingCount: report.pendingStudents,
    }, students: report.items.map(r => ({ ...r, id: r.studentId, fullName: r.student?.fullName, studentCode: r.student?.studentCode })) };
  }

  async getStudentHistory(studentId: string) {
    const [publications, excludedHandoffs] = await Promise.all([
      this.prisma.assessmentPublication.findMany({
        where: { studentId },
        include: { term: { select: { id: true, code: true, name: true, status: true, startDate: true } } },
        orderBy: [{ term: { startDate: 'asc' } }, { revision: 'desc' }],
      }),
      this.prisma.assessmentHandoff.findMany({
        where: {
          studentId,
          status: 'EXCLUDED',
          OR: [{ exclusionReason: { not: null } }, { notSubmittedReason: null }],
        },
        select: { termId: true },
      }),
    ]);
    const excludedTermIds = new Set(excludedHandoffs.map((h) => h.termId));
    const byTerm = new Map<string, typeof publications[number]>();
    for (const pub of publications) {
      if (excludedTermIds.has(pub.termId)) continue;
      if (!byTerm.has(pub.termId)) byTerm.set(pub.termId, pub);
    }
    const items = Array.from(byTerm.values()).map((pub) => {
      const snap = pub.snapshot as { totalScore?: number; classification?: string } | null;
      const totalScore = typeof snap?.totalScore === 'number' ? snap.totalScore : null;
      return {
        termId: pub.termId,
        termCode: pub.term.code,
        termName: pub.term.name,
        termStatus: pub.term.status,
        revision: pub.revision,
        publishedAt: pub.publishedAt,
        totalScore,
        classification: totalScore !== null ? snap?.classification || classification(totalScore) : 'Chưa xếp loại',
      };
    });
    const scored = items.filter((x) => x.totalScore !== null);
    const cumulativeAvgScore = scored.length
      ? Number((scored.reduce((s, x) => s + x.totalScore!, 0) / scored.length).toFixed(2))
      : null;
    return { items, cumulativeAvgScore, totalPublishedTerms: items.length };
  }

  private sanitizeCategoriesForStudent(categories: any[]): any[] {
    if (!Array.isArray(categories)) return [];
    return categories.map((cat) => ({
      ...cat,
      criteria: Array.isArray(cat.criteria)
        ? cat.criteria.map((cr: any) => {
            if (!cr?.assessment) return cr;
            const {
              verificationNote: _vn,
              verifiedData: _vd,
              suggestionReason: _sr,
              clubGroundingIds: _cg,
              academicGroundingId: _ag,
              finalReviewerId: _fr,
              ...publicAssessment
            } = cr.assessment;
            return { ...cr, assessment: publicAssessment };
          })
        : [],
    }));
  }
}
