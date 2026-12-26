import React from 'react';

const formatIssueLabel = (issue) => {
  if (typeof issue !== 'string' || !issue.trim()) return null;
  return issue
    .trim()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
};

const formatConfidencePct = (confidence) => {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return null;
  const pct = confidence <= 1 ? confidence * 100 : confidence;
  return `${pct.toFixed(1)}%`;
};

const ALLOWED_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);

/**
 * Structured AI civic assessment card for Citizen and Officer dashboards.
 * Never fabricates detections when the AI service is unavailable or finds
 * no civic issue above the model's confidence threshold.
 */
export default function ComplaintAiInsights({ complaint, role = 'citizen' }) {
  const ai = complaint?.aiDetection;
  const isOfficer = role === 'officer';
  const priorityLevel =
    typeof complaint?.priorityLevel === 'string' ? complaint.priorityLevel : null;
  const priorityKey =
    priorityLevel && ALLOWED_SEVERITIES.has(priorityLevel.toLowerCase())
      ? priorityLevel.toLowerCase()
      : null;

  // State 3 & 4: AI analysis unavailable or loaded model does not support civic detection
  if (!ai || ai.supportsCivicDetection !== true) {
    const isUnsupportedModel = complaint?.aiAnalysisStatus === 'unsupported_model';
    return (
      <div className={`ai-insights-box ai-insights-unavailable ${isOfficer ? 'officer-ai-insights' : ''}`}>
        <div className="ai-insights-header">
          <span className="ai-insights-title">
            {isOfficer ? 'AI Civic Assessment (Advisory)' : 'AI Assessment Summary'}
          </span>
          <div className="ai-insights-badges">
            <span className="ai-status-pill ai-status-unavailable">
              {isUnsupportedModel ? 'Unsupported Model' : 'AI Analysis Unavailable'}
            </span>
            {priorityLevel && priorityKey && (
              <span className={`severity-pill severity-${priorityKey}`}>
                Priority: {priorityLevel}
                {typeof complaint?.priorityScore === 'number'
                  ? ` (${complaint.priorityScore})`
                  : ''}
              </span>
            )}
          </div>
        </div>
        <p className="ai-insights-explanation">
          {isUnsupportedModel
            ? 'The active AI model does not support the six civic issue classes. No automated prediction was stored; manual officer verification is required.'
            : 'The AI service could not complete automated analysis for this complaint. Manual officer verification is recommended.'}
        </p>
      </div>
    );
  }

  const detections = Array.isArray(ai.detections) ? ai.detections : [];
  const primaryLabel = formatIssueLabel(ai.primaryIssue || ai.detectedObject);
  const topDetection = detections.length > 0 ? detections[0] : null;
  const detectedLabel = primaryLabel || formatIssueLabel(topDetection?.className);
  const rawConfidence =
    typeof ai.confidence === 'number' ? ai.confidence : topDetection?.confidence;
  const normalizedConfidence =
    typeof rawConfidence === 'number' && Number.isFinite(rawConfidence)
      ? rawConfidence <= 1
        ? rawConfidence
        : rawConfidence / 100
      : null;
  const confidenceText = formatConfidencePct(rawConfidence);
  const isLowConfidence =
    typeof normalizedConfidence === 'number' && normalizedConfidence < 0.5;

  const aiSeverity = typeof complaint?.aiSeverity === 'string' ? complaint.aiSeverity : null;
  const severityKey =
    aiSeverity && ALLOWED_SEVERITIES.has(aiSeverity.toLowerCase())
      ? aiSeverity.toLowerCase()
      : null;

  const hasDetection = Boolean(detectedLabel);

  return (
    <div
      className={`ai-insights-box ${
        hasDetection ? 'ai-insights-detected' : 'ai-insights-empty'
      } ${isOfficer ? 'officer-ai-insights' : ''}`}
    >
      <div className="ai-insights-header">
        <span className="ai-insights-title">
          {isOfficer ? 'AI Civic Assessment (Advisory)' : 'AI Assessment Summary'}
        </span>

        <div className="ai-insights-badges">
          <span
            className={`ai-status-pill ${
              hasDetection ? 'ai-status-detected' : 'ai-status-none'
            }`}
          >
            {hasDetection ? 'Issue Detected' : 'No Issue Detected'}
          </span>

          {ai.needsManualVerification && (
            <span className="ai-status-pill ai-status-unavailable">
              Needs Manual Verification
            </span>
          )}

          {hasDetection && severityKey && (
            <span className={`severity-pill severity-${severityKey}`}>
              Severity: {aiSeverity}
              {typeof ai.severityScore === 'number' ? ` (${ai.severityScore.toFixed(1)}/10)` : ''}
            </span>
          )}

          {priorityLevel && priorityKey && (
            <span className={`severity-pill severity-${priorityKey}`}>
              Priority: {priorityLevel}
              {typeof complaint?.priorityScore === 'number' ? ` (${complaint.priorityScore})` : ''}
            </span>
          )}
        </div>
      </div>

      {hasDetection ? (
        <>
          <div className="ai-insights-grid">
            <div className="ai-insight-metric">
              <span className="ai-insight-label">Detected Issue</span>
              <span className="ai-insight-value">{detectedLabel}</span>
            </div>
            {confidenceText && (
              <div className="ai-insight-metric">
                <span className="ai-insight-label">Confidence Score</span>
                <span className="ai-insight-value">{confidenceText}</span>
              </div>
            )}
            {severityKey && (
              <div className="ai-insight-metric">
                <span className="ai-insight-label">AI Severity</span>
                <span className="ai-insight-value">{aiSeverity}</span>
              </div>
            )}
            {priorityLevel && (
              <div className="ai-insight-metric">
                <span className="ai-insight-label">Complaint Priority</span>
                <span className="ai-insight-value">
                  {priorityLevel}
                  {typeof complaint?.priorityScore === 'number'
                    ? ` (${complaint.priorityScore})`
                    : ''}
                </span>
              </div>
            )}
          </div>

          {detections.length > 0 && (
            <div className="ai-detections-list">
              <span className="ai-insight-label">
                {detections.length > 1 ? 'All Detections:' : 'Detection Detail:'}
              </span>
              <div className="ai-detections-chips">
                {detections.map((det, idx) => {
                  const label = formatIssueLabel(det?.className) || 'Unknown Issue';
                  const pct = formatConfidencePct(det?.confidence);
                  return (
                    <span key={`${label}-${idx}`} className="ai-issue-pill">
                      {label}
                      {pct ? ` (${pct})` : ''}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {ai.severityExplanation && (
            <p className="ai-insights-explanation">{ai.severityExplanation}</p>
          )}

          {isLowConfidence && (
            <p className="ai-insights-recommendation">
              Low-confidence advisory prediction (&lt; 50%): do not treat as confirmed evidence; manual officer verification is required.
            </p>
          )}
        </>
      ) : (
        <div className="ai-empty-guidance">
          <p className="ai-insights-explanation">
            The AI model did not identify a civic issue above its current confidence threshold.
          </p>
          <p className="ai-insights-recommendation">
            {isOfficer
              ? 'Manual verification is recommended before changing complaint status.'
              : 'Manual verification by a municipal officer is recommended.'}
          </p>
        </div>
      )}

      <div className="ai-insights-meta">
        {isOfficer && ai.suggestedCategory && (
          <span>
            Suggested Category: <strong>{ai.suggestedCategory}</strong>{' '}
            <em>(Citizen selection preserved)</em>
          </span>
        )}
        {!isOfficer && hasDetection && ai.suggestedCategory && (
          <span>
            Suggested Category: <strong>{ai.suggestedCategory}</strong>
          </span>
        )}
        {isOfficer && complaint?.status && (
          <span>
            Workflow Status: <strong>{complaint.status}</strong> <em>(Manual decision)</em>
          </span>
        )}
        {ai.modelVersion && (
          <span>
            Model: <code>{ai.modelVersion}</code>
          </span>
        )}
      </div>
    </div>
  );
}
