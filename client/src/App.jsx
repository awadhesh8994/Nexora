import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from './store/auth';
import { refreshSession } from './lib/api';
import { connectSocket, disconnectSocket } from './socket';
import { Spinner, Toaster, Logo } from './components/ui';
import { Login, Register, Forgot, ResetPassword, VerifyEmail } from './pages/Auth';
import Home from './pages/Home';
import JoinPage from './pages/Join';
import Workspace from './pages/Workspace';
import RoomView from './pages/RoomView';
import ErrorBoundary from './components/ErrorBoundary';
const Admin = lazy(() => import('./pages/Admin'));
import Activity from './pages/Activity';
import { WorkspaceIndex } from './pages/Workspace';

function Protected({ children }) {
  const user = useAuth((s) => s.user);
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return children;
}

function Guest({ children }) {
  const user = useAuth((s) => s.user);
  const location = useLocation();
  if (user) return <Navigate to={location.state?.from || '/'} replace />;
  return children;
}

export default function App() {
  const { ready, user } = useAuth();
  const qc = useQueryClient();

  // Restore the session from the refresh cookie on first load.
  useEffect(() => {
    refreshSession().catch(() => useAuth.getState().clear());
  }, []);

  // Keep the access token fresh and the socket connected while signed in.
  const signedIn = !!user;
  useEffect(() => {
    if (!signedIn) { disconnectSocket(); qc.clear(); return; }
    connectSocket();
    const t = setInterval(() => refreshSession().catch(() => {}), 10 * 60 * 1000);
    return () => clearInterval(t);
  }, [signedIn, qc]);

  if (!ready) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <Logo size={44} />
        <Spinner />
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <Routes>
        <Route path="/login" element={<Guest><Login /></Guest>} />
        <Route path="/register" element={<Guest><Register /></Guest>} />
        <Route path="/forgot-password" element={<Guest><Forgot /></Guest>} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/join/:code" element={<Protected><JoinPage /></Protected>} />
        <Route path="/" element={<Protected><Home /></Protected>} />
        <Route path="/w/:wid" element={<Protected><Workspace /></Protected>}>
          <Route index element={<WorkspaceIndex />} />
          <Route path="c/:id" element={<RoomView type="channel" />} />
          <Route path="d/:id" element={<RoomView type="conversation" />} />
          <Route path="activity" element={<Activity />} />
          <Route path="admin" element={<Suspense fallback={<div className="flex flex-1 items-center justify-center"><Spinner /></div>}><Admin /></Suspense>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </ErrorBoundary>
  );
}
