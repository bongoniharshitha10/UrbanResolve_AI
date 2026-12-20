const SEVERITY_WEIGHTS = Object.freeze({
  Critical: 60,
  High: 44,
  Medium: 26,
  Low: 12,
});

const NEUTRAL_SEVERITY_SCORE = 20;
const MAX_SUPPORT_CONTRIBUTION = 20;
const MAX_WAITING_CONTRIBUTION = 20;
const SUPPORT_LOG_SCALE = 6.5;

const PRIORITY_THRESHOLDS = Object.freeze({
  Critical: 60,
  High: 40,
  Medium: 20,
});

const getSeverityContribution = (aiSeverity) => {
  if (typeof aiSeverity !== 'string') {
    return NEUTRAL_SEVERITY_SCORE;
  }
  const normalized = aiSeverity.trim();
  if (Object.prototype.hasOwnProperty.call(SEVERITY_WEIGHTS, normalized)) {
    return SEVERITY_WEIGHTS[normalized];
  }
  return NEUTRAL_SEVERITY_SCORE;
};

const getSupportContribution = (supportCount) => {
  const numeric = typeof supportCount === 'number' && Number.isFinite(supportCount)
    ? Math.max(0, supportCount)
    : 0;
  if (numeric === 0) return 0;
  const raw = SUPPORT_LOG_SCALE * Math.log2(1 + numeric);
  return Math.min(MAX_SUPPORT_CONTRIBUTION, Math.round(raw * 10) / 10);
};

const getWaitingContribution = (createdAt, status, now = new Date()) => {
  if (status === 'Resolved' || !createdAt) {
    return 0;
  }
  const createdMs = new Date(createdAt).getTime();
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(createdMs) || !Number.isFinite(nowMs) || nowMs <= createdMs) {
    return 0;
  }
  const daysWaiting = (nowMs - createdMs) / (1000 * 60 * 60 * 24);
  return Math.min(MAX_WAITING_CONTRIBUTION, Math.round(daysWaiting * 10) / 10);
};

const getPriorityLevel = (score) => {
  if (score >= PRIORITY_THRESHOLDS.Critical) return 'Critical';
  if (score >= PRIORITY_THRESHOLDS.High) return 'High';
  if (score >= PRIORITY_THRESHOLDS.Medium) return 'Medium';
  return 'Low';
};

/**
 * Deterministic 0-100 complaint priority calculation combining:
 * - AI severity (0-60, neutral 20 when missing/unsupported)
 * - Community support count (0-20, logarithmic capped)
 * - Unresolved waiting time (0-20, 1 pt/day capped at 20 days)
 */
const calculatePriority = (complaint = {}, options = {}) => {
  const now = options.now || new Date();
  const aiSeverity = complaint?.aiSeverity;
  const supportCount = complaint?.supportCount;
  const createdAt = complaint?.createdAt;
  const status = complaint?.status;

  const severityPoints = getSeverityContribution(aiSeverity);
  const supportPoints = getSupportContribution(supportCount);
  const waitingPoints = getWaitingContribution(createdAt, status, now);

  const rawTotal = severityPoints + supportPoints + waitingPoints;
  const priorityScore = Math.min(100, Math.max(0, Math.round(rawTotal * 10) / 10));
  const priorityLevel = getPriorityLevel(priorityScore);

  return {
    priorityScore,
    priorityLevel,
    breakdown: {
      severityPoints,
      supportPoints,
      waitingPoints,
    },
  };
};

module.exports = {
  SEVERITY_WEIGHTS,
  NEUTRAL_SEVERITY_SCORE,
  MAX_SUPPORT_CONTRIBUTION,
  MAX_WAITING_CONTRIBUTION,
  PRIORITY_THRESHOLDS,
  getSeverityContribution,
  getSupportContribution,
  getWaitingContribution,
  getPriorityLevel,
  calculatePriority,
};
