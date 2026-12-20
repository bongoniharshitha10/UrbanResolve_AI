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
 * Displays verified civic AI detection and severity assessment results.
 * Renders nothing unless supportsCivicDetection === true so generic COCO or
 * unavailable AI results are never shown.
 */
export default function ComplaintAiInsights({ complaint, role = 'citizen' }) {
  const ai = complaint?.aiDetection;
  if (!ai || ai.supportsCivicDetection !== true) {
    return null;
  }

  const detectedLabel = formatIssueLabel(ai.primaryIssue || ai.detectedObject);
  const confidenceText = formatConfidencePct(ai.confidence);
  const aiSeverity = typeof complaint.aiSeverity === 'string' ? complaint.aiSeverity : null;
  const severityKey = aiSeverity && ALLOWED_SEVERITIES.has(aiSeverity.toLowerCase())
    ? aiSeverity.toLowerCase()
    : null;
  const detectionsCount = Array.isArray(ai.detections) ? ai.detections.length : 0;

  return (
    <div className={`ai-insights-box ${role === 'officer' ? 'officer-ai-insights' : ''}`}>
      <div className="ai-insights-header">
        <span className="ai-insights-title">
          🤖 AI Civic Assessment {role === 'officer' ? '(Advisory)' : ''}
        </span>

        <div className="ai-insights-badges">
          {detectedLabel ? (
            <span className="ai-issue-pill">
              {detectedLabel}
              {confidenceText ? ` (${confidenceText})` : ''}
            </span>
          ) : (
            <span className="ai-issue-pill ai-issue-empty">No Civic Issue Detected</span>
          )}

          {severityKey && (
            <span className={`severity-pill severity-${severityKey}`}>
              AI Severity: {aiSeverity}
              {typeof ai.severityScore === 'number' ? ` (${ai.severityScore.toFixed(1)}/10)` : ''}
            </span>
          )}
        </div>
      </div>

      {ai.severityExplanation && (
        <p className="ai-insights-explanation">{ai.severityExplanation}</p>
      )}

      <div className="ai-insights-meta">
        {ai.suggestedCategory && (
          <span className="ai-suggestion-note">
            AI Suggested Category: <strong>{ai.suggestedCategory}</strong>{' '}
            <em>(Citizen selection preserved)</em>
          </span>
        )}
        {role === 'officer' && detectionsCount > 1 && (
          <span className="ai-model-note">
            {detectionsCount} civic detections
          </span>
        )}
        {ai.modelVersion && (
          <span className="ai-model-note">
            Model: <code>{ai.modelVersion}</code>
          </span>
        )}
      </div>
    </div>
  );
}
