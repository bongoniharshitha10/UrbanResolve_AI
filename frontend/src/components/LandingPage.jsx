import React from 'react';

const CORE_FEATURES = [
  {
    icon: '🤖',
    title: 'AI Severity Detection',
    description:
      'Analyzes uploaded street photographs with a custom six-class YOLOv8 model and rule-based severity engine to flag hazard levels.',
  },
  {
    icon: '🏛️',
    title: 'Real-Time Routing',
    description:
      'Routes reports to the matching municipal department and checks for active duplicate complaints within 100 metres.',
  },
  {
    icon: '👍',
    title: 'Community Support',
    description:
      'Lets neighbors discover active local complaints in the Community Feed and endorse urgent issues to raise priority.',
  },
];

const HOW_IT_WORKS = [
  {
    step: 'Step 1',
    title: 'Describe the Civic Issue',
    description: 'Enter a clear description of the street, sanitation, lighting, or drainage issue.',
  },
  {
    step: 'Step 2',
    title: 'Upload a Photograph',
    description: 'Attach a JPEG, PNG, or WebP photograph (max 5 MB) uploaded securely to Cloudinary.',
  },
  {
    step: 'Step 3',
    title: 'Share the Location',
    description: 'Capture GPS coordinates from your browser so officers can locate and verify the site.',
  },
  {
    step: 'Step 4',
    title: 'AI Assessment & Resolution',
    description: 'Officers verify the incident, check Street View reference imagery, assign field teams, and resolve.',
  },
];

export default function LandingPage({
  user,
  onGetStarted,
  onSignIn,
  onRegister,
  onGoToDashboard,
  onLogout,
}) {
  return (
    <div className="landing-page" id="home">
      {/* Two-Column Hero Section */}
      <section className="landing-hero">
        <div>
          <span className="landing-eyebrow">Civic Issue Reporting &amp; Resolution Platform</span>
          <h1>Report Civic Issues. Resolved Faster with AI.</h1>
          <p className="landing-hero-desc">
            Submit neighborhood problems using a photograph, description, and GPS location.
            UrbanResolve AI assists municipal authorities with automated issue detection, severity
            assessment, duplicate flagging, and transparent lifecycle tracking.
          </p>
          <div className="landing-hero-actions">
            {user ? (
              <>
                <button type="button" className="btn-teal" onClick={onGoToDashboard}>
                  Go to My Dashboard
                </button>
                {user.role === 'citizen' && (
                  <button type="button" className="btn-secondary" onClick={onGetStarted}>
                    Report an Issue
                  </button>
                )}
              </>
            ) : (
              <button type="button" className="btn-teal" onClick={onGetStarted}>
                Report an Issue
              </button>
            )}
          </div>
        </div>

        {/* Illustrative Civic Issue Map & Routing Diagram (Static Visual, Not Live Data) */}
        <div className="landing-visual-card" aria-label="Illustrative civic issue routing diagram">
          <div className="landing-visual-header">
            <span>Civic Issue Routing Overview</span>
            <span className="role-portal-badge">Illustrative Diagram</span>
          </div>

          <svg
            viewBox="0 0 420 230"
            width="100%"
            role="img"
            aria-label="Illustrative city street grid showing sample issue markers and department routing"
            style={{
              display: 'block',
              borderRadius: '10px',
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              marginBottom: '12px',
            }}
          >
            {/* Subtle street grid */}
            <path d="M0 60 H420 M0 120 H420 M0 180 H420 M80 0 V230 M200 0 V230 M320 0 V230" stroke="#E2E8F0" strokeWidth="2" />
            <path d="M20 120 H400" stroke="#CBD5E1" strokeWidth="6" strokeLinecap="round" />
            <path d="M200 18 V212" stroke="#CBD5E1" strokeWidth="6" strokeLinecap="round" />
            {/* 100m proximity radius ring */}
            <circle cx="200" cy="120" r="46" fill="rgba(13, 148, 136, 0.08)" stroke="#0D9488" strokeDasharray="5 4" strokeWidth="1.5" />
            {/* Routing lines */}
            <path d="M110 75 Q155 95 200 120" stroke="#1D4ED8" strokeWidth="2" fill="none" />
            <path d="M305 160 Q255 140 200 120" stroke="#D97706" strokeWidth="2" fill="none" />
            {/* Illustrative markers */}
            <circle cx="110" cy="75" r="9" fill="#DC2626" />
            <text x="125" y="79" fontSize="11" fontWeight="600" fill="#0F172A">Pothole / Road</text>
            <circle cx="200" cy="120" r="10" fill="#0D9488" />
            <text x="216" y="114" fontSize="11" fontWeight="600" fill="#0F172A">100m Duplicate</text>
            <text x="216" y="128" fontSize="10" fill="#475569">Review Radius</text>
            <circle cx="305" cy="160" r="9" fill="#D97706" />
            <text x="240" y="196" fontSize="11" fontWeight="600" fill="#0F172A">Drainage / Streetlight</text>
          </svg>

          <p className="admin-muted" style={{ margin: 0, fontSize: '12px' }}>
            Illustrative workflow visual: uploaded photos are geo-tagged, checked within a 100 m
            radius, assessed by YOLOv8, and routed to municipal departments.
          </p>
        </div>
      </section>

      {/* Three Core Feature Cards */}
      <section className="landing-section" id="features" style={{ paddingTop: '16px' }}>
        <div className="landing-features-grid">
          {CORE_FEATURES.map((feat) => (
            <div key={feat.title} className="landing-feature-card">
              <div className="landing-feature-icon" aria-hidden="true">
                {feat.icon}
              </div>
              <h3>{feat.title}</h3>
              <p>{feat.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section className="landing-section" id="how-it-works">
        <div className="section-heading">
          <h2>How It Works</h2>
          <p>From citizen photo submission to officer verification and municipal resolution.</p>
        </div>

        <div className="landing-steps-grid">
          {HOW_IT_WORKS.map((item) => (
            <div key={item.step} className="landing-step-card">
              <span className="landing-step-tag">{item.step}</span>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* About Section */}
      <section className="landing-section" id="about">
        <div className="landing-about-grid">
          <div className="card">
            <h2 style={{ margin: '0 0 10px', fontSize: '20px' }}>About UrbanResolve AI</h2>
            <p style={{ margin: '0 0 10px', color: 'var(--text-secondary)', lineHeight: 1.65 }}>
              UrbanResolve AI connects citizens, municipal officers, and administrators on one
              role-based platform. Citizens submit an issue description, photograph, and GPS
              coordinates without needing to guess technical categories or severity scores.
            </p>
            <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
              The platform integrates Cloudinary image storage, a custom six-class YOLOv8 vision
              microservice, geospatial duplicate flagging, community prioritization, and Google
              Street View reference checks for officers.
            </p>
          </div>

          <div className="card" id="contact">
            <h2 style={{ margin: '0 0 10px', fontSize: '20px' }}>
              {user ? 'Your Portal' : 'Get Started'}
            </h2>
            <p style={{ margin: '0 0 16px', color: 'var(--text-secondary)', lineHeight: 1.65 }}>
              {user
                ? `Signed in as ${user.name || 'User'} (${user.role || 'citizen'}). Open your dashboard to manage civic reports.`
                : 'Citizens can register for free to report issues and support neighborhood complaints. Municipal Officers and Administrators sign in with provisioned accounts.'}
            </p>
            <div className="landing-hero-actions">
              {user ? (
                <>
                  <button type="button" className="btn-teal" onClick={onGoToDashboard}>
                    Open My Dashboard
                  </button>
                  <button type="button" className="btn-secondary" onClick={onLogout}>
                    Sign Out
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn-teal" onClick={onRegister}>
                    Register as Citizen
                  </button>
                  <button type="button" className="btn-secondary" onClick={onSignIn}>
                    Sign In to Portal
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
