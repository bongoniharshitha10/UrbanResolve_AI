import React, { useState, useEffect, useCallback, useRef } from 'react';
import Navbar from './components/Navbar';
import LandingPage from './components/LandingPage';
import AuthPage from './components/AuthPage';
import CitizenDashboard from './components/CitizenDashboard';
import OfficerDashboard from './components/OfficerDashboard';
import AdminDashboard from './components/AdminDashboard';
import ReportComplaintModal from './components/ReportComplaintModal';
import ToastContainer from './components/ToastContainer';
import { getStoredUser, clearAuthSession } from './services/api';
import './App.css';

const getDashboardTabForRole = (role) => {
  if (role === 'officer') return 'officer';
  if (role === 'admin') return 'admin';
  return 'citizen';
};

function App() {
  const [user, setUser] = useState(() => getStoredUser());
  const [activeTab, setActiveTab] = useState(() => {
    const storedUser = getStoredUser();
    return storedUser ? getDashboardTabForRole(storedUser.role) : 'home';
  });
  const [authMode, setAuthMode] = useState('login');
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [toasts, setToasts] = useState([]);
  const toastCounterRef = useRef(0);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type, message) => {
    if (!message) return;
    setToasts((prev) => {
      if (prev.some((t) => t.type === type && t.message === message)) {
        return prev;
      }
      toastCounterRef.current += 1;
      const id = toastCounterRef.current;
      setTimeout(() => {
        setToasts((curr) => curr.filter((t) => t.id !== id));
      }, 4500);
      return [...prev, { id, type, message }];
    });
  }, []);

  // Keep auth state synchronized if storage changes across tabs
  useEffect(() => {
    const handleStorage = () => {
      const stored = getStoredUser();
      setUser(stored);
      if (!stored) {
        setActiveTab('home');
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const handleAuthSuccess = (authenticatedUser) => {
    setUser(authenticatedUser);
    setActiveTab(getDashboardTabForRole(authenticatedUser?.role));
    notify('success', 'Login successful. Welcome to UrbanResolve AI!');
  };

  const handleLogout = () => {
    clearAuthSession();
    setUser(null);
    setIsReportOpen(false);
    setActiveTab('home');
    notify('success', 'You have been logged out successfully.');
  };

  const openSignIn = () => {
    setAuthMode('login');
    setActiveTab('auth');
  };

  const openRegister = () => {
    setAuthMode('register');
    setActiveTab('auth');
  };

  const handleGetStarted = () => {
    if (!user) {
      openSignIn();
      return;
    }
    if (user.role === 'citizen') {
      setActiveTab('citizen');
      setIsReportOpen(true);
    } else {
      setActiveTab(getDashboardTabForRole(user.role));
    }
  };

  const handleOpenReport = () => {
    if (!user) {
      openSignIn();
      return;
    }
    setIsReportOpen(true);
  };

  const handleReportSuccess = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  const isSidebarDashboard =
    user &&
    ((activeTab === 'citizen' && user.role === 'citizen') ||
      (activeTab === 'officer' && user.role === 'officer') ||
      (activeTab === 'admin' && user.role === 'admin'));

  return (
    <div className="app-layout">
      {!isSidebarDashboard && (
        <Navbar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          user={user}
          onOpenSignIn={openSignIn}
          onOpenRegister={openRegister}
          onLogout={handleLogout}
        />
      )}

      {isSidebarDashboard ? (
        <>
          {activeTab === 'citizen' && (
            <CitizenDashboard
              user={user}
              onOpenAuth={openSignIn}
              onOpenReport={handleOpenReport}
              onGoHome={() => setActiveTab('home')}
              onLogout={handleLogout}
              refreshTrigger={refreshTrigger}
            />
          )}
          {activeTab === 'officer' && (
            <OfficerDashboard
              user={user}
              onOpenAuth={openSignIn}
              onGoHome={() => setActiveTab('home')}
              onLogout={handleLogout}
            />
          )}
          {activeTab === 'admin' && (
            <AdminDashboard
              user={user}
              onOpenAuth={openSignIn}
              onGoHome={() => setActiveTab('home')}
              onLogout={handleLogout}
            />
          )}
        </>
      ) : (
        <main className="main-content">
          {activeTab === 'home' && (
            <LandingPage
              user={user}
              onGetStarted={handleGetStarted}
              onSignIn={openSignIn}
              onRegister={openRegister}
              onGoToDashboard={() =>
                setActiveTab(user ? getDashboardTabForRole(user.role) : 'home')
              }
              onLogout={handleLogout}
            />
          )}

          {activeTab === 'auth' && !user && (
            <AuthPage
              key={authMode}
              initialMode={authMode}
              onAuthSuccess={handleAuthSuccess}
              onBackHome={() => setActiveTab('home')}
              onNotify={notify}
            />
          )}

          {activeTab === 'citizen' && (
            <CitizenDashboard
              user={user}
              onOpenAuth={openSignIn}
              onOpenReport={handleOpenReport}
              onGoHome={() => setActiveTab('home')}
              onLogout={handleLogout}
              refreshTrigger={refreshTrigger}
            />
          )}

          {activeTab === 'officer' && (
            <OfficerDashboard
              user={user}
              onOpenAuth={openSignIn}
              onGoHome={() => setActiveTab('home')}
              onLogout={handleLogout}
            />
          )}

          {activeTab === 'admin' && (
            <AdminDashboard
              user={user}
              onOpenAuth={openSignIn}
              onGoHome={() => setActiveTab('home')}
              onLogout={handleLogout}
            />
          )}

        </main>
      )}

      <ReportComplaintModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        onSuccess={handleReportSuccess}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {!isSidebarDashboard && (
        <footer className="footer">
          <div
            style={{
              maxWidth: '1200px',
              margin: '0 auto',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <span>
              <strong>UrbanResolve AI</strong> — Civic Issue Reporting &amp; Municipal Resolution
              Platform
            </span>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <a href="#home" onClick={() => setActiveTab('home')}>Home</a>
              <a href="#features" onClick={() => setActiveTab('home')}>Features</a>
              <a href="#how-it-works" onClick={() => setActiveTab('home')}>How It Works</a>
              <a href="#about" onClick={() => setActiveTab('home')}>About</a>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

export default App;
