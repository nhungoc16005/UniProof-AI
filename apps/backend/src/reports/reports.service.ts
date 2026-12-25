import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { WorkflowActor, WorkflowService } from '../evaluation-workflow/workflow.service';
import { WorkflowQueryDto } from '../evaluation-workflow/dto/workflow-query.dto';
import { classification, distributionBucketKey } from '../evaluation-workflow/evaluation-policy';

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService, private workflow: WorkflowService) {}

  private async data(actor: WorkflowActor, termId?: string, query: WorkflowQueryDto = new WorkflowQueryDto()) {
    const term = termId ? await this.prisma.term.findUnique({ where: { id: termId } }) : await this.prisma.term.findFirst({ orderBy: [{ startDate: 'desc' }] });
    if (!term) throw new NotFoundException('Chưa có kỳ đánh giá');
    return this.workflow.list(actor, term.id, query, true);
  }

  async results(actor: WorkflowActor, termId?: string, query: WorkflowQueryDto = new WorkflowQueryDto(), unpaged = false) {
    const data = await this.data(actor, termId, query);
    const isAdminExcluded = (r: { status: string; exclusionReason?: string | null; notSubmittedReason?: string | null }) =>
      r.status === 'EXCLUDED' && (!!r.exclusionReason || !r.notSubmittedReason);
    const items = await Promise.all(data.items.map(async row => {
      const excluded = isAdminExcluded(row);
      const legacy = !excluded && row.status !== 'EXCLUDED' && !data.term.workflowEnabled && row.rubricVersionId
        ? await this.workflow.snapshot(this.prisma, row.studentId, data.term.id, row.rubricVersionId) : null;
      const officialScore = excluded ? null : row.officialScore ?? (legacy?.complete ? legacy.totalScore : null);
      return {
        ...row, officialScore,
        classification: excluded ? null : officialScore === null ? 'Chưa công bố' : row.classification || classification(officialScore),
        source: excluded ? 'EXCLUDED' : row.publication ? 'PUBLICATION' : legacy?.complete ? 'LEGACY_RUBRIC' : 'UNPUBLISHED',
      };
    }));
    const excludedStudents = items.filter(isAdminExcluded).length;
    const facultyProgress = data.facultyProgress.map(f => ({
      ...f, published: items.filter(r => r.facultyId === f.id && r.officialScore !== null).length,
    }));
    const completed = items.filter(r => r.officialScore !== null);
    const distribution = { XUAT_SAC: 0, TOT: 0, KHA: 0, TRUNG_BINH: 0, YEU: 0 };
    for (const row of completed) { distribution[distributionBucketKey(row.officialScore!)]++; }
    const classProgress = [...new Set(items.map(r => r.classId))].map(id => {
      const rows = items.filter(r => r.classId === id);
      const scored = rows.filter(r => r.officialScore !== null);
      const excluded = rows.filter(isAdminExcluded).length;
      return { id, excluded, code: rows[0]?.class?.code, total: rows.length, completed: scored.length, pending: rows.length - scored.length - excluded, average: scored.length ? Number((scored.reduce((n,r) => n + r.officialScore!, 0) / scored.length).toFixed(2)) : null };
    });
    return { ...data, facultyProgress, excludedStudents, classProgress, items: unpaged ? items : items.slice((data.page - 1) * data.pageSize, data.page * data.pageSize), source: data.term.workflowEnabled ? 'LATEST_PUBLICATION' : 'LEGACY_RUBRIC', totalEvaluated: completed.length, pendingStudents: items.length - completed.length - excludedStudents, averageScore: completed.length ? Number((completed.reduce((n,r) => n + r.officialScore!, 0) / completed.length).toFixed(2)) : null, distribution };
  }

  async getKpiSummary(actor: WorkflowActor, termId?: string) {
    const data = await this.data(actor, termId);
    const evidence = await this.prisma.evidence.groupBy({ by: ['status'], where: { termId: data.term.id, studentId: { in: data.items.map(r => r.studentId) } }, _count: { _all: true } });
    const count = (states: string[]) => evidence.filter(e => states.includes(e.status)).reduce((n,e) => n + e._count._all, 0);
    const totalEvidences = count(evidence.map(e => e.status));
    const approvedEvidences = count(['APPROVED']);
    const rejectedEvidences = count(['REJECTED']);
    return { ...data.summary, totalStudents: data.total, totalEvidences, approvedEvidences, rejectedEvidences, pendingEvidences: data.items.reduce((n,r) => n + r.pendingEvidence, 0), reviewRate: totalEvidences ? Math.round(100 * (approvedEvidences + rejectedEvidences) / totalEvidences) : 0, submittedStudents: data.items.filter(r => r.submissionStatus === 'SUBMITTED').length, returnedStudents: data.summary.returned, finalizedCriteria: data.items.reduce((n,r) => n + r.finalizedCriteria, 0), totalCriteria: data.items.reduce((n,r) => n + r.totalCriteria, 0), termId: data.term.id, updatedAt: data.updatedAt };
  }

  async getDistribution(actor: WorkflowActor, termId?: string, facultyId?: string) {
    const { distribution, totalEvaluated, excludedStudents, pendingStudents, averageScore, term, source, updatedAt } = await this.results(actor, termId, Object.assign(new WorkflowQueryDto(), { facultyId }));
    return { distribution, totalEvaluated, excludedStudents, pendingStudents, averageScore, termId: term.id, source, updatedAt };
  }

  async getFacultyProgress(actor: WorkflowActor, termId?: string) {
    const data = await this.data(actor, termId);
    return data.facultyProgress.map(f => ({ ...f, totalStudents: f.total, submittedStudents: data.items.filter(r => r.facultyId === f.id && r.submissionStatus === 'SUBMITTED').length, termId: data.term.id, updatedAt: data.updatedAt }));
  }

  async getTrends(actor: WorkflowActor, facultyId?: string) {
    const targetFacultyId = actor.role === 'STAFF' ? actor.facultyId ?? '__NONE__' : facultyId || undefined;
    const terms = await this.prisma.term.findMany({ orderBy: { startDate: 'asc' } });
    if (!terms.length) return { terms: [], faculties: [] };

    const termIds = terms.map(t => t.id);
    const [handoffs, publications, appeals, faculties] = await Promise.all([
      this.prisma.assessmentHandoff.findMany({
        where: { termId: { in: termIds }, ...(targetFacultyId ? { facultyId: targetFacultyId } : {}) },
        select: { termId: true, studentId: true, status: true, exclusionReason: true, notSubmittedReason: true },
      }),
      this.prisma.assessmentPublication.findMany({
        where: { termId: { in: termIds } },
        orderBy: [{ revision: 'desc' }],
        select: { termId: true, studentId: true, snapshot: true },
      }),
      this.prisma.appeal.groupBy({
        by: ['termId', 'studentId'],
        where: { termId: { in: termIds }, status: 'PENDING' },
        _count: { _all: true },
      }),
      actor.role === 'ADMIN'
        ? this.prisma.faculty.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } })
        : Promise.resolve([]),
    ]);

    const roster = new Set(handoffs.map(h => h.termId + ':' + h.studentId));
    const appealCountByTerm = new Map<string, number>();
    for (const a of appeals) {
      if (!a.termId || (targetFacultyId && !roster.has(a.termId + ':' + a.studentId))) continue;
      appealCountByTerm.set(a.termId, (appealCountByTerm.get(a.termId) ?? 0) + a._count._all);
    }
    const latestPubByTermStudent = new Map<string, number | null>();
    for (const pub of publications) {
      const key = `${pub.termId}:${pub.studentId}`;
      if (!latestPubByTermStudent.has(key)) {
        const snap = pub.snapshot as { totalScore?: number } | null;
        latestPubByTermStudent.set(key, typeof snap?.totalScore === 'number' ? snap.totalScore : null);
      }
    }

    const isAdminExcludedHandoff = (h: { status: string; exclusionReason?: string | null; notSubmittedReason?: string | null }) =>
      h.status === 'EXCLUDED' && (!!h.exclusionReason || !h.notSubmittedReason);
    const trendRows = terms.map(term => {
      const termHandoffs = handoffs.filter(h => h.termId === term.id);
      const totalStudents = termHandoffs.length;
      const excludedStudents = termHandoffs.filter(isAdminExcludedHandoff).length;
      const sentCount = termHandoffs.filter(h => h.status === 'SENT').length;
      const distribution = { XUAT_SAC: 0, TOT: 0, KHA: 0, TRUNG_BINH: 0, YEU: 0 };
      const scores: number[] = [];

      for (const h of termHandoffs) {
        if (isAdminExcludedHandoff(h)) continue;
        const score = latestPubByTermStudent.get(`${term.id}:${h.studentId}`);
        if (typeof score === 'number') {
          scores.push(score);
          distribution[distributionBucketKey(score)]++;
        }
      }

      const avgScore = scores.length ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2)) : null;
      return {
        termId: term.id,
        termCode: term.code,
        termName: term.name,
        status: term.status,
        totalStudents,
        sentCount, excludedStudents,
        publishedCount: scores.length,
        completionRate: totalStudents ? Math.round(((sentCount + excludedStudents) / totalStudents) * 100) : 0,
        avgScore,
        pendingAppeals: appealCountByTerm.get(term.id) ?? 0,
        distribution,
      };
    });

    return { terms: trendRows, faculties };
  }
}
