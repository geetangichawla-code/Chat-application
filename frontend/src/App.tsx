import { useCallback, useState } from 'react';
import { AuthPage } from './components/AuthPage';
import { ChatPage } from './components/ChatPage';
import { clearStoredSession, loadStoredSession } from './lib/session';
import type { AuthNotice, AuthSession } from './types';

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [notice, setNotice] = useState<AuthNotice | null>(null);

  const handleAuthenticated = useCallback((next: AuthSession) => {
    setNotice(null);
    setSession(next);
  }, []);

  const handleSessionExpired = useCallback((message: string) => {
    clearStoredSession();
    setNotice({ text: message, tone: 'error' });
    setSession(null);
  }, []);

  const handleLogout = useCallback(() => {
    clearStoredSession();
    setNotice({ text: 'You have been signed out. See you soon!', tone: 'info' });
    setSession(null);
  }, []);

  if (!session) {
    return <AuthPage notice={notice} onAuthenticated={handleAuthenticated} />;
  }

  return (
    <ChatPage
      key={`${session.id}:${session.token}`}
      session={session}
      onSessionExpired={handleSessionExpired}
      onLogout={handleLogout}
    />
  );
}
