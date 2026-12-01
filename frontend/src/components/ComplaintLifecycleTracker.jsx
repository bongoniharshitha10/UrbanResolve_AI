import React from 'react';

const STEPS = [
  { key: 'Reported', label: 'Reported', description: 'Filed by citizen' },
  { key: 'Verified', label: 'Verified', description: 'Audited by officer' },
  { key: 'Assigned', label: 'Assigned', description: 'Field staff assigned' },
  { key: 'In Progress', label: 'In Progress', description: 'Work underway' },
  { key: 'Resolved', label: 'Resolved', description: 'Resolution confirmed' },
];

export default function ComplaintLifecycleTracker({ status, complaint }) {
  const currentStepIndex = STEPS.findIndex(
    (step) => step.key.toLowerCase() === (status || '').toLowerCase()
  );

  const getStepTimestamp = (stepKey) => {
    if (!complaint) return null;
    switch (stepKey) {
      case 'Reported':
        return complaint.createdAt ? new Date(complaint.createdAt).toLocaleDateString() : null;
      case 'Verified':
        return complaint.verifiedAt ? new Date(complaint.verifiedAt).toLocaleDateString() : null;
      case 'Assigned':
        return complaint.assignedAt ? new Date(complaint.assignedAt).toLocaleDateString() : null;
      case 'In Progress':
        return complaint.startedAt ? new Date(complaint.startedAt).toLocaleDateString() : null;
      case 'Resolved':
        return complaint.resolvedAt ? new Date(complaint.resolvedAt).toLocaleDateString() : null;
      default:
        return null;
    }
  };

  return (
    <div className="lifecycle-tracker">
      <div className="lifecycle-track">
        {STEPS.map((step, idx) => {
          const isCompleted = currentStepIndex > idx;
          const isCurrent = currentStepIndex === idx;
          const isPending = currentStepIndex < idx;
          const timestamp = getStepTimestamp(step.key);

          let stepClass = 'lifecycle-step';
          if (isCompleted) stepClass += ' completed';
          if (isCurrent) stepClass += ' current';
          if (isPending) stepClass += ' pending';

          return (
            <div key={step.key} className={stepClass}>
              <div className="step-indicator">
                <div className="step-node">
                  {isCompleted ? (
                    <span className="step-check">✓</span>
                  ) : (
                    <span className="step-num">{idx + 1}</span>
                  )}
                </div>
                {idx < STEPS.length - 1 && (
                  <div className={`step-connector ${isCompleted ? 'filled' : ''}`} />
                )}
              </div>
              <div className="step-info">
                <span className="step-label">{step.label}</span>
                <span className="step-desc">{step.description}</span>
                {timestamp && <span className="step-time">{timestamp}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
