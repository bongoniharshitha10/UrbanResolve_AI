const { AI_CLASS_ROUTING, LOW_CONFIDENCE_THRESHOLD } = require('./routingService');

const DEFAULT_AI_SERVICE_URL = 'http://127.0.0.1:8000';
const DEFAULT_TIMEOUT_MS = 8000;
const ALLOWED_AI_SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

const CIVIC_CLASS_TO_CATEGORY = Object.freeze(
  Object.fromEntries(
    Object.entries(AI_CLASS_ROUTING).map(([cls, info]) => [cls, info.category])
  )
);

const getAiServiceUrl = () => {
  const configured = process.env.AI_SERVICE_URL;
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim().replace(/\/+$/, '');
  }
  return DEFAULT_AI_SERVICE_URL;
};

const getTimeoutMs = () => {
  const parsed = Number(process.env.AI_SERVICE_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
};

const mapCivicClassToCategory = (civicClass) => {
  if (typeof civicClass !== 'string') return null;
  const normalized = civicClass.trim().toLowerCase().replace(/\s+/g, '_');
  return CIVIC_CLASS_TO_CATEGORY[normalized] || null;
};

/**
 * Send an image buffer to the Flask AI microservice for civic issue detection.
 * Never throws: returns a structured fallback object if the AI service is offline,
 * times out, or is running an unsupported non-civic model (e.g. COCO-80).
 */
const detectCivicIssue = async (imageBuffer, options = {}) => {
  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    return {
      available: false,
      supportsCivicDetection: false,
      status: 'unavailable',
      error: 'Missing image buffer for AI detection',
    };
  }

  const mimeType = options.mimeType || 'image/jpeg';
  const filename = options.filename || 'complaint.jpg';
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : getTimeoutMs();
  const baseUrl = (options.baseUrl || getAiServiceUrl()).replace(/\/+$/, '');

  const formData = new FormData();
  const blob = new Blob([imageBuffer], { type: mimeType });
  formData.append('image', blob, filename);

  try {
    const response = await fetchImpl(`${baseUrl}/detect`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return {
        available: false,
        supportsCivicDetection: false,
        status: 'unavailable',
        error: `AI service returned HTTP ${response.status}`,
      };
    }

    let data;
    try {
      data = await response.json();
    } catch {
      return {
        available: false,
        supportsCivicDetection: false,
        status: 'unavailable',
        error: 'Invalid JSON response from AI service',
      };
    }

    if (!data || data.success !== true) {
      return {
        available: false,
        supportsCivicDetection: false,
        status: 'unavailable',
        error: (data && data.error) || 'AI detection failed',
      };
    }

    // Never accept or persist generic COCO detections as civic predictions
    if (data.supports_civic_detection !== true) {
      return {
        available: true,
        supportsCivicDetection: false,
        status: 'unsupported_model',
        primaryIssue: null,
        mappedCategory: null,
        confidence: null,
        aiSeverity: null,
        severityScore: null,
        severityExplanation: null,
        detections: [],
        modelVersion: data.model_version || null,
      };
    }

    const primaryIssue = typeof data.primary_issue === 'string' && data.primary_issue.trim()
      ? data.primary_issue.trim()
      : null;
    const aiSeverity = ALLOWED_AI_SEVERITIES.includes(data.ai_severity) ? data.ai_severity : null;
    const detections = Array.isArray(data.detections)
      ? data.detections
          .filter(
            (d) =>
              d &&
              typeof d.class_name === 'string' &&
              typeof d.confidence === 'number' &&
              Number.isFinite(d.confidence)
          )
          .map((d) => ({
            className: d.class_name,
            confidence: d.confidence,
            bbox: Array.isArray(d.bbox) ? d.bbox.slice(0, 4) : [],
          }))
      : [];

    const hasDetection = Boolean(primaryIssue) || detections.length > 0;
    const confidence =
      typeof data.top_confidence === 'number' && Number.isFinite(data.top_confidence)
        ? data.top_confidence
        : null;
    const normalizedIssue = primaryIssue ? primaryIssue.toLowerCase().replace(/\s+/g, '_') : null;
    const mappedRouting = normalizedIssue ? AI_CLASS_ROUTING[normalizedIssue] || null : null;
    const isLowConfidence =
      hasDetection &&
      typeof confidence === 'number' &&
      confidence < LOW_CONFIDENCE_THRESHOLD;

    return {
      available: true,
      supportsCivicDetection: true,
      status: hasDetection ? 'issue_detected' : 'no_issue_detected',
      primaryIssue,
      mappedCategory: mappedRouting ? mappedRouting.category : null,
      mappedDepartment: mappedRouting ? mappedRouting.department : null,
      isLowConfidence,
      confidence,
      aiSeverity,
      severityScore:
        typeof data.severity_score === 'number' && Number.isFinite(data.severity_score)
          ? data.severity_score
          : null,
      severityExplanation:
        typeof data.severity_explanation === 'string' ? data.severity_explanation : null,
      detections,
      modelVersion: typeof data.model_version === 'string' ? data.model_version : null,
    };
  } catch (err) {
    return {
      available: false,
      supportsCivicDetection: false,
      status: 'unavailable',
      error: err && err.name === 'TimeoutError' ? 'AI service request timed out' : 'AI service unavailable',
    };
  }
};

const checkAiServiceHealth = async (options = {}) => {
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 3000;
  const baseUrl = (options.baseUrl || getAiServiceUrl()).replace(/\/+$/, '');

  try {
    const response = await fetchImpl(`${baseUrl}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return { available: false, statusCode: response.status };
    }
    const data = await response.json();
    return { available: true, ...data };
  } catch {
    return { available: false };
  }
};

module.exports = {
  CIVIC_CLASS_TO_CATEGORY,
  getAiServiceUrl,
  mapCivicClassToCategory,
  detectCivicIssue,
  checkAiServiceHealth,
};
