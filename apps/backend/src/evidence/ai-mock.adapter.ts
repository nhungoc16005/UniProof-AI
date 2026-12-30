import { createHash } from 'crypto';

export type MockScenario =
  | 'GREEN'
  | 'YELLOW_STRONG'
  | 'RED'
  | 'DUPLICATE'
  | 'SLOW'
  | 'TIMEOUT'
  | 'ERROR';

export const MOCK_DUPLICATE_SHA256 =
  'mockdup000000000000000000000000000000000000000000000000000000001';
export const MOCK_DUPLICATE_PHASH = 'ffffffff00000000';

export interface MockProcessPayload {
  evidenceId: string;
  activityName?: string | null;
  evidenceType?: string | null;
  declaredStudent?: { fullName?: string | null; studentCode?: string | null } | null;
  criterion?: { id: string; code?: string; name?: string; maxScore: number } | null;
  files?: Array<{ fileName?: string | null; url?: string | null; fileType?: string | null }>;
  previousHashes?: Array<{ sha256: string; pHash: string }> | null;
}

const VALID_DEFAULT_SCENARIOS: ReadonlySet<MockScenario> = new Set([
  'GREEN',
  'YELLOW_STRONG',
  'RED',
  'DUPLICATE',
  'SLOW',
  'TIMEOUT',
  'ERROR',
]);

export function resolveMockScenario(
  fileNames: Array<string | null | undefined> = [],
  defaultScenario = process.env.AI_MOCK_DEFAULT_SCENARIO,
): MockScenario {
  const joined = fileNames.filter(Boolean).join(' ').toLowerCase();
  if (joined.includes('mock_timeout')) return 'TIMEOUT';
  if (joined.includes('mock_error')) return 'ERROR';
  if (joined.includes('mock_dup')) return 'DUPLICATE';
  if (joined.includes('mock_red')) return 'RED';
  if (joined.includes('mock_yellow')) return 'YELLOW_STRONG';
  if (joined.includes('mock_slow')) return 'SLOW';
  if (joined.includes('mock_green')) return 'GREEN';

  const normalized = (defaultScenario || 'GREEN').trim().toUpperCase() as MockScenario;
  return VALID_DEFAULT_SCENARIOS.has(normalized) ? normalized : 'GREEN';
}

function buildUniqueHashes(seed: string) {
  const sha256 = createHash('sha256').update(`mock-unique:${seed}`).digest('hex');
  return { sha256, pHash: sha256.slice(0, 16) };
}

export class AiMockAdapter {
  constructor(private readonly slowDelayMs = 4000) {}

  getHealth() {
    return {
      status: 'healthy',
      mode: 'MOCK',
      ocrAvailable: true,
      tesseractAvailable: true,
      rapidOcrAvailable: true,
      vietOcrAvailable: true,
      rubricMlModelAvailable: true,
      llmAssistantEnabled: false,
      defaultOcrEngine: 'mock_adapter',
      eventFaceDetectionAvailable: true,
      eventIdentityMatching: false,
      message: 'Đang chạy ở chế độ AI_MODE=MOCK (dữ liệu giả lập chuẩn contract).',
    };
  }

  async processEvidence(payload: MockProcessPayload) {
    const fileNames = (payload.files || []).map((f) => f.fileName || f.url || '');
    const scenario = resolveMockScenario(fileNames);

    if (scenario === 'SLOW' && this.slowDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.slowDelayMs));
    }

    if (scenario === 'TIMEOUT') {
      const err = new Error('AI pipeline quá thời gian chờ (AI_MODE=MOCK).');
      err.name = 'AbortError';
      throw err;
    }

    if (scenario === 'ERROR') {
      throw new Error('AI pipeline trả HTTP 500 (AI_MODE=MOCK).');
    }

    const effectiveScenario = scenario === 'SLOW' ? 'GREEN' : scenario;
    const studentName = payload.declaredStudent?.fullName?.trim() || 'Sinh viên kiểm thử';
    const studentCode = payload.declaredStudent?.studentCode?.trim() || '102210001';
    const activityName = payload.activityName?.trim() || 'Hoạt động rèn luyện mẫu';
    const maxScore = payload.criterion?.maxScore ?? 4;
    const criterionId = payload.criterion?.id;

    let isDuplicate = false;
    let duplicateMatchType: string | null = null;
    let hashes = buildUniqueHashes(`${payload.evidenceId}:${fileNames.join('|')}`);

    if (effectiveScenario === 'DUPLICATE') {
      hashes = { sha256: MOCK_DUPLICATE_SHA256, pHash: MOCK_DUPLICATE_PHASH };
      const matched = (payload.previousHashes || []).some(
        (h) => h.sha256 === MOCK_DUPLICATE_SHA256 || (h.pHash && h.pHash === MOCK_DUPLICATE_PHASH),
      );
      if (matched) {
        isDuplicate = true;
        duplicateMatchType = 'EXACT_SHA256';
      }
    }

    const isRedOrDup = effectiveScenario === 'RED' || isDuplicate;
    const isYellow = effectiveScenario === 'YELLOW_STRONG';

    const aiConfidenceScore = isRedOrDup ? 22 : isYellow ? 78 : 94;
    const tier = isRedOrDup ? 'RED' : isYellow ? 'YELLOW_STRONG' : 'GREEN';
    const suggestedScore = isRedOrDup
      ? 0
      : isYellow
        ? Math.max(0, Math.round(maxScore * 0.75 * 10) / 10)
        : maxScore;

    const ocrExtraction = {
      rawText: isRedOrDup && !isDuplicate
        ? `GIẤY XÁC NHẬN\nHọ tên: NGUYỄN VĂN KHÁC\nMSSV: 999999999\nHoạt động: Không khớp`
        : `ĐẠI HỌC BÁCH KHOA ĐÀ NẴNG\nGIẤY CHỨNG NHẬN\nHọ và tên: ${studentName}\nMSSV: ${studentCode}\nNội dung: ${activityName}`,
      available: true,
      errorDetails: null,
      recognitionMethod: 'mock_adapter',
      recognitionConfidence: isYellow ? 76 : isRedOrDup ? 45 : 96,
      processingTimeMs: scenario === 'SLOW' ? this.slowDelayMs : 45,
      studentNameExtracted: isRedOrDup && !isDuplicate ? 'Nguyễn Văn Khác' : studentName,
      studentCodeExtracted: isRedOrDup && !isDuplicate ? '999999999' : studentCode,
      activityNameExtracted: activityName,
      organizerExtracted: 'Đoàn Thanh niên - Hội Sinh viên DUT',
      issuedDateExtracted: new Date().toISOString().slice(0, 10),
      certificateNumber: `MOCK-${payload.evidenceId.slice(0, 6).toUpperCase()}`,
      nameMatchRatio: isRedOrDup && !isDuplicate ? 28 : 98,
      codeMatched: !(isRedOrDup && !isDuplicate),
      codeMismatch: isRedOrDup && !isDuplicate,
      bloodDonation: null,
    };

    const documentChecks = [
      {
        key: 'quality',
        label: 'Chất lượng ảnh',
        status: isYellow ? 'REVIEW' : 'PASS',
        details: isYellow ? 'Ảnh hơi mờ nhẹ, vẫn đọc được thông tin chính.' : 'Ảnh rõ nét, đủ ánh sáng.',
        score_delta: isYellow ? -5 : 0,
        evidence: { blurScore: isYellow ? 82 : 210, brightness: 138 },
        message_vi: isYellow ? 'Ảnh hơi mờ nhẹ, đề nghị cán bộ kiểm tra thêm.' : 'Ảnh đạt chất lượng rõ nét.',
      },
      {
        key: 'identity',
        label: 'Đối chiếu sinh viên (OCR)',
        status: isRedOrDup && !isDuplicate ? 'FAIL' : 'PASS',
        details:
          isRedOrDup && !isDuplicate
            ? 'Họ tên và MSSV trích xuất không khớp hồ sơ sinh viên.'
            : `Khớp họ tên (${studentName}) và MSSV (${studentCode}).`,
        score_delta: isRedOrDup && !isDuplicate ? -50 : 0,
        evidence: { nameMatchRatio: ocrExtraction.nameMatchRatio, codeMatched: ocrExtraction.codeMatched },
        message_vi:
          isRedOrDup && !isDuplicate
            ? 'MSSV và họ tên trên minh chứng không khớp hồ sơ sinh viên.'
            : 'Khớp họ tên và MSSV sinh viên.',
      },
      {
        key: 'forensic',
        label: 'Kiểm tra toàn vẹn & trùng lặp',
        status: isDuplicate ? 'FAIL' : 'PASS',
        details: isDuplicate
          ? 'Phát hiện tệp minh chứng trùng SHA-256 với hồ sơ đã nộp.'
          : 'Không phát hiện trùng lặp hoặc chỉnh sửa bất thường.',
        score_delta: isDuplicate ? -60 : 0,
        evidence: { sha256: hashes.sha256, pHash: hashes.pHash, isDuplicate },
        message_vi: isDuplicate
          ? 'Tệp trùng với minh chứng đã nộp trước đó trong hệ thống.'
          : 'Không phát hiện chỉnh sửa hay trùng lặp.',
      },
    ];

    const scoreBreakdown = [
      {
        component: 'ocr_identity',
        source: 'MOCK_OCR',
        status: isRedOrDup && !isDuplicate ? 'FAIL' : 'PASS',
        score: isRedOrDup && !isDuplicate ? 0 : 40,
        weight: 40,
      },
      {
        component: 'forensic_duplicate',
        source: 'MOCK_FORENSIC',
        status: isDuplicate ? 'FAIL' : 'PASS',
        score: isDuplicate ? 0 : 30,
        weight: 30,
      },
      {
        component: 'image_quality',
        source: 'MOCK_QUALITY',
        status: isYellow ? 'REVIEW' : 'PASS',
        score: isYellow ? 18 : 24,
        weight: 30,
      },
    ];

    const recommendation = isDuplicate
      ? 'Phát hiện trùng lặp minh chứng (MOCK DUPLICATE). Đề xuất 0 điểm và chuyển cán bộ xác minh.'
      : isRedOrDup
        ? 'Thông tin OCR không khớp sinh viên khai báo (MOCK RED). Đề xuất 0 điểm.'
        : isYellow
          ? 'Minh chứng khả tín nhưng ảnh mờ nhẹ (MOCK YELLOW_STRONG). Đề nghị cán bộ rà soát.'
          : 'Minh chứng hợp lệ, khớp sinh viên và không trùng lặp (MOCK GREEN).';

    const criterionAssessment = {
      status: isRedOrDup ? 'FAIL' : isYellow ? 'REVIEW' : 'PASS',
      suggestedScore,
      matchScore: aiConfidenceScore,
      threshold: 70,
      reason: recommendation,
      missingRequirements: isYellow ? ['Ảnh hơi mờ ở phần dấu mộc'] : [],
    };

    const suggestions = criterionId
      ? [
          {
            criterionId,
            suggestedScore,
            reasoning: `[MOCK:${effectiveScenario}] ${recommendation}`,
            confidenceScore: aiConfidenceScore / 100,
          },
        ]
      : [];

    const analysis = {
      schemaVersion: '1.0',
      aiConfidenceScore,
      tier,
      pipelineMode: 'DOCUMENT_PIPELINE',
      recommendation,
      isDuplicate,
      duplicateMatchType,
      scoreBreakdown,
      documentChecks,
      criterionAssessment,
      ocrExtraction,
      qualityCheck: {
        passed: !isYellow && !isRedOrDup,
        blurScore: isYellow ? 82 : 210,
        brightness: 138,
        qualityScore: isYellow ? 68 : 92,
        errorDetails: null,
      },
      forensicCheck: {
        isTampered: false,
        sha256: hashes.sha256,
        pHash: hashes.pHash,
        elaAnomalyScore: 0.04,
        warnings: isDuplicate ? ['Phát hiện trùng hash ảnh với minh chứng đã nộp (MOCK).'] : [],
      },
      webVerification: {
        searched: false,
        searchEngine: null,
        queryUsed: payload.activityName || null,
        articleTitle: null,
        articleUrl: null,
        confidenceBoost: 0,
        yearMismatch: false,
        yearUnverified: false,
        matchedYears: [],
        warning: null,
      },
      faceVerification: {
        status: 'NOT_CHECKED',
        facesDetected: 0,
        identityComparisonAvailable: false,
      },
      sceneVision: {
        detectedBannerText: null,
        sceneContext: 'MOCK: Minh chứng văn bản / giấy chứng nhận · CV EfficientNet-B0: GIAY_KHEN_GCN (92%)',
        sceneClass: isRedOrDup ? 'KHONG_PHAI_MINH_CHUNG' : 'GIAY_KHEN_GCN',
        sceneConfidence: isRedOrDup ? 0.35 : 0.92,
        fusionApplied: false,
        matchesActivity: !isRedOrDup,
        available: true,
      },
      qrVerification: {
        qrFound: false,
        qrData: null,
        matchesDeclared: null,
        confidenceBoost: 0,
      },
      exifData: {
        captureDate: null,
        cameraModel: null,
        matchesDeclaredDate: null,
      },
      documentMarks: {
        signatureStatus: 'PRESENT',
        sealStatus: isRedOrDup ? 'NOT_DETECTED' : 'PRESENT',
        signatureEvidence: 'MOCK: phát hiện vùng chữ ký',
        sealEvidence: isRedOrDup ? 'MOCK: không rõ dấu mộc' : 'MOCK: phát hiện con dấu đỏ',
      },
      templateMatch: {
        status: isRedOrDup ? 'MISMATCH' : 'MATCH',
        matchedTemplateId: isRedOrDup ? null : 'mock-dut-template-v1',
        confidence: isRedOrDup ? 30 : 91,
        evidence: isRedOrDup ? 'Không khớp phôi mẫu' : 'Khớp bố cục giấy chứng nhận mẫu',
      },
      breakdown: {
        termDateMismatch: false,
        syntheticGraphicMismatch: false,
        scoringProfile: 'GIAY_CHUNG_NHAN',
        scoringProfileLabel: 'Thang điểm Giấy chứng nhận / Giấy xác nhận',
        mockScenario: scenario,
      },
    };

    return { suggestions, analysis, criterionAssessment };
  }

  async inspectEvidence(payload: MockProcessPayload) {
    const { analysis } = await this.processEvidence(payload);
    return analysis;
  }

  async compareOcr(payload: MockProcessPayload) {
    const { analysis } = await this.processEvidence(payload);
    const ocr = analysis.ocrExtraction;
    return {
      success: true,
      imageWidth: 1200,
      imageHeight: 800,
      results: [
        {
          engine: 'tesseract',
          elapsedMs: 120,
          boxCount: 2,
          extraction: {
            ...ocr,
            recognitionMethod: 'tesseract_mock',
            recognitionConfidence: Math.max(40, (ocr.recognitionConfidence || 80) - 8),
            ocrBoxes: [
              { text: ocr.studentNameExtracted || '', confidence: 0.88, bbox: [120, 220, 620, 270] },
              { text: ocr.studentCodeExtracted || '', confidence: 0.91, bbox: [120, 290, 410, 335] },
            ],
          },
        },
        {
          engine: 'rapidocr_vietocr',
          elapsedMs: 65,
          boxCount: 2,
          extraction: {
            ...ocr,
            recognitionMethod: 'rapidocr_vietocr_mock',
            ocrBoxes: [
              { text: ocr.studentNameExtracted || '', confidence: 0.97, bbox: [118, 218, 622, 272] },
              { text: ocr.studentCodeExtracted || '', confidence: 0.98, bbox: [118, 288, 412, 336] },
            ],
          },
        },
      ],
    };
  }
}
