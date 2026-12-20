const DEFAULT_AI_SERVICE_URL = 'http://127.0.0.1:8000';
const DEFAULT_TIMEOUT_MS = 8000;
const ALLOWED_AI_SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

const CIVIC_CLASS_TO_CATEGORY = Object.freeze({
  pothole: 'Roads & Footpaths',
  road_damage: 'Roads & Footpaths',
  garbage: 'Garbage & Solid Waste',
  water_leakage: 'Drainage & Water Supply',
  drainage_issue: 'Drainage & Water Supply',
  broken_streetlight: 'Street Lighting',
});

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
  return CIVIC_CLASS_TO_CATEGORY[civicClass.trim()] || null;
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
        error: `AI service returned HTTP ${response.status}`,
      };
    }

    const data = await response.json();
    if (!data || data.success !== true) {
      return {
        available: false,
        supportsCivicDetection: false,
        error: (data && data.error) || 'AI detection failed',
      };
    }

    // Never accept or persist generic COCO detections as civic predictions
    if (data.supports_civic_detection !== true) {
      return {
        available: true,
        supportsCivicDetection: false,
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

    const primaryIssue = typeof data.primary_issue === 'string' ? data.primary_issue : null;
    const aiSeverity = ALLOWED_AI_SEVERITIES.includes(data.ai_severity) ? data.ai_severity : null;
    const detections = Array.isArray(data.detections)
      ? data.detections
          .filter((d) => d && typeof d.class_name === 'string' && typeof d.confidence === 'number')
          .map((d) => ({
            className: d.class_name,
            confidence: d.confidence,
            bbox: Array.isArray(d.bbox) ? d.bbox.slice(0, 4) : [],
          }))
      : [];

    return {
      available: true,
      supportsCivicDetection: true,
      primaryIssue,
      mappedCategory: mapCivicClassToCategory(primaryIssue),
      confidence: typeof data.top_confidence === 'number' ? data.top_confidence : null,
      aiSeverity,
      severityScore: typeof data.severity_score === 'number' ? data.severity_score : null,
      severityExplanation:
        typeof data.severity_explanation === 'string' ? data.severity_explanation : null,
      detections,
      modelVersion: typeof data.model_version === 'string' ? data.model_version : null,
    };
  } catch (err) {
    return {
      available: false,
      supportsCivicDetection: false,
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
