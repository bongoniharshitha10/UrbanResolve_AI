import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import CitizenDashboard from './components/CitizenDashboard';
import OfficerDashboard from './components/OfficerDashboard';
import FieldStaffDashboard from './components/FieldStaffDashboard';
import ReportComplaintModal from './components/ReportComplaintModal';
import AuthModal from './components/AuthModal';
import AIDetectionDemo from './components/AIDetectionDemo';
import { getStoredUser, clearAuthSession } from './services/api';
import './App.css';

function App() {
  const [activeTab, setActiveTab] = useState('citizen');
  const [user, setUser] = useState(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Restore authenticated session on mount
  useEffect(() => {
    const storedUser = getStoredUser();
    if (storedUser) {
      setUser(storedUser);
      if (storedUser.role === 'officer') {
        setActiveTab('officer');
      } else if (storedUser.role === 'field_staff') {
        setActiveTab('field_staff');
      }
    }
  }, []);

  const handleAuthSuccess = (authenticatedUser) => {
    setUser(authenticatedUser);
    setIsAuthOpen(false);
    if (authenticatedUser?.role === 'officer') {
      setActiveTab('officer');
    } else if (authenticatedUser?.role === 'field_staff') {
      setActiveTab('field_staff');
    } else {
      setActiveTab('citizen');
    }
  };

  const handleLogout = () => {
    clearAuthSession();
    setUser(null);
    if (activeTab === 'officer' || activeTab === 'field_staff') {
      setActiveTab('citizen');
    }
  };

  const handleOpenReport = () => {
    if (!user) {
      setIsAuthOpen(true);
      return;
    }
    setIsReportOpen(true);
  };

  const handleReportSuccess = () => {
    // Increment trigger to refresh citizen complaints list
    setRefreshTrigger((prev) => prev + 1);
  };

  return (
    <div className="app-layout">
      {/* Top Navigation */}
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        user={user}
        onOpenAuth={() => setIsAuthOpen(true)}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <main className="main-content">
        {activeTab === 'citizen' && (
          <CitizenDashboard
            user={user}
            onOpenAuth={() => setIsAuthOpen(true)}
            onOpenReport={handleOpenReport}
            refreshTrigger={refreshTrigger}
          />
        )}
        {activeTab === 'officer' && (
          <OfficerDashboard
            user={user}
            onOpenAuth={() => setIsAuthOpen(true)}
          />
        )}
        {activeTab === 'field_staff' && (
          <FieldStaffDashboard
            user={user}
            onOpenAuth={() => setIsAuthOpen(true)}
          />
        )}
        {activeTab === 'ai-demo' && (
          <AIDetectionDemo />
        )}
      </main>

      {/* Modals */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />

      <ReportComplaintModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        onSuccess={handleReportSuccess}
      />

      {/* Global Footer */}
      <footer className="footer">
        <div className="footer-content">
          <span>UrbanResolve AI • Municipal Complaint Automation &amp; Vision Intelligence Platform</span>
          <span className="footer-divider">•</span>
          <span className="footer-milestone">Complete End-to-End Civic Remediation Workflow</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
