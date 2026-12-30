import { Criterion, Evidence } from '../types';

export interface CriterionAiAggregate {
  score: number | null;
  distinctCount: number;
  duplicateCount: number;
  invalidCount: number;
  summary: string;
}

const normalizeActivityKey = (raw: string): string =>
  raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const isSameActivity = (a: string, b: string): boolean => {
  if (!a || !b) return false;
  if (a === b) return true;
  if ((a.length >= 12 && b.includes(a)) || (b.length >= 12 && a.includes(b))) return true;
  const tokA = new Set(a.split(' ').filter((t) => t.length >= 2));
  const tokB = new Set(b.split(' ').filter((t) => t.length >= 2));
  if (!tokA.size || !tokB.size) return false;
  let inter = 0;
  for (const t of tokA) if (tokB.has(t)) inter++;
  return inter / Math.min(tokA.size, tokB.size) >= 0.7;
};

export interface TermDateWindow {
  startDate?: string | null;
  endDate?: string | null;
}

export function parseEvidenceDate(raw?: string | null): Date | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const vn = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (vn) {
    const dt = new Date(Number(vn[3]), Number(vn[2]) - 1, Number(vn[1]));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const iso = new Date(s);
  return Number.isNaN(iso.getTime()) ? null : iso;
}

export function isEvidenceOutOfTerm(
  ev: Evidence,
  term?: TermDateWindow | null,
): boolean {
  const ocr = (ev as any).ocrResults?.[0];
  const extra = (ocr?.extractedFieldsJson || {}) as Record<string, any>;
  if (extra.termMismatch === true) return true;
  if (!term?.startDate || !term?.endDate) return false;
  const docDate = parseEvidenceDate(ocr?.dateExtracted || ev.participationDate);
  if (!docDate) return false;
  const tStart = new Date(term.startDate);
  const tEnd = new Date(term.endDate);
  if (Number.isNaN(tStart.getTime()) || Number.isNaN(tEnd.getTime())) return false;
  return docDate < tStart || docDate > tEnd;
}

/**
 * Tổng hợp ĐÚNG 1 điểm đề xuất AI cho cả tiêu chí theo `Criterion.scoringConfig`:
 * - Loại minh chứng không hợp lệ (REJECTED / WITHDRAWN / INVALID / RED / KHONG_PHAI_MINH_CHUNG / sai học kỳ).
 * - Gộp các minh chứng trùng cùng 1 hoạt động để không đếm trùng bậc.
 * - Tính bậc điểm theo đúng quy chế từng tiêu chí (4, 5, 8, 9, 10, 12, 13, 14, 15, 16).
 */
export function aggregateCriterionAiScore(
  criterion: Criterion,
  evidences: Evidence[],
  term?: TermDateWindow | null,
): CriterionAiAggregate {
  const valid: Evidence[] = [];
  let invalidCount = 0;

  for (const ev of evidences) {
    if (ev.status === 'REJECTED' || ev.status === 'WITHDRAWN' || ev.status === 'INVALID') {
      invalidCount++;
      continue;
    }
    const ocr = (ev as any).ocrResults?.[0];
    const extra = (ocr?.extractedFieldsJson || {}) as Record<string, any>;
    const tier = extra.tier;
    const sceneClass = extra.sceneVision?.sceneClass;
    const sceneConf = typeof extra.sceneVision?.confidence === 'number' ? extra.sceneVision.confidence : 0;
    const sugg = ev.aiSuggestions?.[0];
    if (
      tier === 'RED' ||
      isEvidenceOutOfTerm(ev, term) ||
      (sceneClass === 'KHONG_PHAI_MINH_CHUNG' && sceneConf >= 0.7) ||
      sugg?.suggestedScore === 0
    ) {
      invalidCount++;
      continue;
    }
    valid.push(ev);
  }

  const distinct: Evidence[] = [];
  const seenKeys: string[] = [];
  let duplicateCount = 0;

  for (const ev of valid) {
    const ocr = (ev as any).ocrResults?.[0];
    const rawName = ev.declaredActivityName || ocr?.activityNameExtracted || '';
    const key = normalizeActivityKey(rawName);
    if (key && seenKeys.some((existing) => isSameActivity(existing, key))) {
      duplicateCount++;
      continue;
    }
    distinct.push(ev);
    if (key) seenKeys.push(key);
  }

  const count = distinct.length;
  const dupNote = duplicateCount > 0 ? ` · gộp ${duplicateCount} bản trùng` : '';
  if (count === 0) {
    return {
      score: invalidCount > 0 ? 0 : null,
      distinctCount: 0,
      duplicateCount,
      invalidCount,
      summary: invalidCount > 0 ? 'Chưa có minh chứng hợp lệ' : 'Chưa phân tích',
    };
  }

  const config = criterion.scoringConfig as Record<string, any> | undefined;
  const kind = typeof config?.kind === 'string' ? config.kind : '';
  const maxScore = criterion.maxScore;
  const combinedText = distinct
    .map((ev) => {
      const ocr = (ev as any).ocrResults?.[0];
      return `${ev.declaredActivityName || ''} ${ocr?.extractedText || ''}`;
    })
    .join(' ')
    .toLowerCase();

  let score: number | null = null;

  if (kind === 'activity_threshold' && Array.isArray(config?.tiers)) {
    const tiers = config.tiers as Array<{ min: number; score: number }>;
    const mult = typeof config.cheerleaderMultiplier === 'number' ? config.cheerleaderMultiplier : null;
    const mainCount = distinct.filter((e) => String(e.declaredRole || 'PARTICIPANT').toUpperCase() !== 'CHEERLEADER').length;
    const allCheerleader = Boolean(mult && mainCount === 0);
    const matched = [...tiers].sort((a, b) => b.min - a.min).find((t) => count >= t.min);
    if (matched) {
      score = allCheerleader && mult ? Math.round(matched.score * mult * 10) / 10 : matched.score;
    }
  } else if (kind === 'community_activity_tier' && Array.isArray(config?.tiers)) {
    const tiers = config.tiers as Array<{ minCount: number; score: number }>;
    const matched = [...tiers].sort((a, b) => b.minCount - a.minCount).find((t) => count >= t.minCount);
    if (matched) {
      score = matched.score;
    }
  } else if (kind === 'award_tier' && config?.scores && typeof config.scores === 'object') {
    const hasAward =
      /giải\s*(nhất|nhì|ba|khuyến\s*khích|tư|đặc\s*biệt)|huy\s*chương|đạt\s*giải|á\s*quân|quán\s*quân|top\s*[1-3]|first\s*prize|second\s*prize|third\s*prize|consolation/i.test(
        combinedText,
      );
    const scores = config.scores as Record<string, number>;
    if (hasAward && typeof scores.CONSOLATION_OR_HIGHER === 'number') {
      score = scores.CONSOLATION_OR_HIGHER;
    } else if (typeof scores.PARTICIPATED === 'number') {
      score = scores.PARTICIPATED;
    }
  } else if ((kind === 'verified_boolean' || kind === 'leadership_duty') && typeof config?.passScore === 'number') {
    score = config.passScore;
  } else {
    // Fallback: lấy mức cao nhất hiện có từ gợi ý AI hợp lệ (không cộng dồn vượt trần)
    const scores = distinct
      .map((ev) => ev.aiSuggestions?.[0]?.suggestedScore)
      .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
    if (scores.length) score = Math.max(...scores);
  }

  if (score != null && Number.isFinite(score)) {
    score = Math.min(maxScore, Math.max(0, score));
  }

  return {
    score,
    distinctCount: count,
    duplicateCount,
    invalidCount,
    summary: `${count} hoạt động hợp lệ${dupNote}`,
  };
}
