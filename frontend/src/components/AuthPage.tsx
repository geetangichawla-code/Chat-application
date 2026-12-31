import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { saveStoredSession } from '../lib/session';
import type { AuthNotice, AuthNoticeTone, AuthSession } from '../types';
import { Brand } from './Brand';

type Mode = 'login' | 'register';

interface Alert {
  text: string;
  tone: AuthNoticeTone;
}

interface AuthPageProps {
  notice: AuthNotice | null;
  onAuthenticated: (session: AuthSession) => void;
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function AlertIcon({ tone }: { tone: AuthNoticeTone }) {
  if (tone === 'success') return <CheckCircle2 size={17} aria-hidden="true" />;
  if (tone === 'error') return <AlertCircle size={17} aria-hidden="true" />;
  return <Info size={17} aria-hidden="true" />;
}

export function AuthPage({ notice, onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<Mode>('login');
  const [alert, setAlert] = useState<Alert | null>(
    notice ? { text: notice.text, tone: notice.tone } : null,
  );
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<Mode | null>(null);

  const loginEmailRef = useRef<HTMLInputElement>(null);
  const loginPasswordRef = useRef<HTMLInputElement>(null);
  const regUsernameRef = useRef<HTMLInputElement>(null);
  const focusPasswordAfterSwitchRef = useRef(false);

  useEffect(() => {
    if (mode === 'login' && focusPasswordAfterSwitchRef.current) {
      focusPasswordAfterSwitchRef.current = false;
      loginPasswordRef.current?.focus();
    }
  }, [mode]);

  const switchMode = (next: Mode) => {
    if (busy !== null) return;
    setMode(next);
    setAlert(null);
    setShowPassword(false);
    // Wait for the new panel to render, then place focus on its first field.
    window.requestAnimationFrame(() => {
      if (next === 'register') regUsernameRef.current?.focus();
      else loginEmailRef.current?.focus();
    });
  };

  const handleTabKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: Mode = mode === 'login' ? 'register' : 'login';
    switchMode(next);
    window.requestAnimationFrame(() => {
      document.getElementById(next === 'login' ? 'tab-login' : 'tab-register')?.focus();
    });
  };

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy !== null) return;
    const email = loginEmail.trim();
    const password = loginPassword;
    if (!email || !password) {
      setAlert({ tone: 'error', text: 'Please fill in all fields.' });
      return;
    }
    setBusy('login');
    setAlert(null);
    try {
      const response = await api.login({ email, password });
      const session: AuthSession = {
        id: response.userId,
        username: response.username,
        token: response.token,
      };
      saveStoredSession(session);
      onAuthenticated(session);
    } catch (err) {
      setBusy(null);
      setAlert({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Could not sign in. Please try again.',
      });
    }
  };

  const handleRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy !== null) return;
    const username = regUsername.trim();
    const email = regEmail.trim();
    const password = regPassword;

    if (!username || !email || !password) {
      setAlert({ tone: 'error', text: 'Please fill in all fields.' });
      return;
    }
    if (username.length < 2 || username.length > 30) {
      setAlert({ tone: 'error', text: 'Username must be between 2 and 30 characters.' });
      return;
    }
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      setAlert({ tone: 'error', text: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8 || password.length > 72) {
      setAlert({ tone: 'error', text: 'Password must be between 8 and 72 characters.' });
      return;
    }

    setBusy('register');
    setAlert(null);
    try {
      const message = await api.register({ username, email, password });
      // Send the user straight to sign-in with their email filled in.
      focusPasswordAfterSwitchRef.current = true;
      setMode('login');
      setLoginEmail(email);
      setLoginPassword('');
      setRegPassword('');
      setShowPassword(false);
      setAlert({ tone: 'success', text: message || 'Account created! You can sign in now.' });
      setBusy(null);
    } catch (err) {
      setBusy(null);
      setAlert({
        tone: 'error',
        text:
          err instanceof ApiError ? err.message : 'Could not create your account. Please try again.',
      });
    }
  };

  const isLogin = mode === 'login';
  const passwordToggle = (
    <button
      type="button"
      className="password-toggle"
      onClick={() => setShowPassword((visible) => !visible)}
      aria-label={showPassword ? 'Hide password' : 'Show password'}
      title={showPassword ? 'Hide password' : 'Show password'}
    >
      {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
    </button>
  );

  return (
    <main className="auth-page">
      <div className="auth-shell">
        <section className="auth-hero" aria-hidden="true">
          <div className="hero-glow hero-glow-1" />
          <div className="hero-glow hero-glow-2" />
          <div className="hero-grid" />

          <div className="auth-hero-inner">
            <div className="hero-top">
              <Brand />
              <span className="hero-pill">
                <span className="hero-pill-dot" />
                Realtime workspace
              </span>
            </div>

            <div className="hero-copy">
              <p className="hero-kicker">Conversations, considered</p>
              <h2>
                A calmer place for <em>lively</em> conversation.
              </h2>
              <p className="hero-lede">
                Instant threads, thoughtful reactions and read receipts — inside a workspace that
                stays out of your way.
              </p>
            </div>

            <div className="auth-showcase">
              <div className="showcase-card">
                <div className="sc-head">
                  <span className="sc-hash">#</span>
                  <div className="sc-title">
                    <strong>launch-room</strong>
                    <span>5 members · 3 online</span>
                  </div>
                  <span className="sc-live">
                    <span className="sc-live-dot" />
                    Live
                  </span>
                </div>
                <div className="sc-body">
                  <div className="sc-row in">
                    <span
                      className="sc-avatar"
                      style={{ background: 'linear-gradient(135deg, #e97b52, #c64b2c)' }}
                    >
                      M
                    </span>
                    <div className="sc-stack">
                      <span className="sc-name">Maya</span>
                      <div className="sc-bubble">Morning! Ready for the launch review? 🚀</div>
                      <span className="sc-meta">09:41</span>
                    </div>
                  </div>
                  <div className="sc-row out">
                    <div className="sc-stack">
                      <div className="sc-bubble out">Always. Sending the final assets now ✨</div>
                      <span className="sc-meta">
                        09:42 <CheckCheck size={13} aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                  <div className="sc-row in">
                    <span
                      className="sc-avatar"
                      style={{ background: 'linear-gradient(135deg, #3ba184, #165541)' }}
                    >
                      J
                    </span>
                    <div className="sc-stack">
                      <span className="sc-name">Jonas</span>
                      <div className="sc-bubble">
                        This looks incredible. Ship it! <span className="sc-reaction">🔥 3</span>
                      </div>
                    </div>
                  </div>
                  <div className="sc-typing">
                    <span className="typing-dots">
                      <span />
                      <span />
                      <span />
                    </span>
                    Maya is typing…
                  </div>
                </div>
              </div>

              <span className="showcase-sticker sticker-a">🔥 3</span>
              <span className="showcase-sticker sticker-b">
                <CheckCheck size={13} aria-hidden="true" /> Seen by 4
              </span>
            </div>

            <ul className="hero-stats">
              <li>
                <strong>01</strong>
                <span>
                  <b>Realtime threads</b>
                  Messages that land instantly.
                </span>
              </li>
              <li>
                <strong>02</strong>
                <span>
                  <b>Replies &amp; reactions</b>
                  Context without the clutter.
                </span>
              </li>
              <li>
                <strong>03</strong>
                <span>
                  <b>Read receipts</b>
                  Know the moment it lands.
                </span>
              </li>
            </ul>
          </div>
        </section>

        <section className="auth-panel" aria-labelledby="auth-heading">
          <div className="auth-panel-inner">
            <div className="auth-mobile-brand">
              <Brand />
            </div>

            <p className="auth-eyebrow">
              <span aria-hidden="true" />
              {isLogin ? 'Sign in to ChatApp' : 'Join ChatApp'}
            </p>
            <h1 id="auth-heading">
              {isLogin ? (
                <>
                  Welcome <em>back.</em>
                </>
              ) : (
                <>
                  Create your <em>account.</em>
                </>
              )}
            </h1>
            <p className="auth-sub">
              {isLogin
                ? 'Pick up right where your conversations left off.'
                : 'A few details and you are in — it takes less than a minute.'}
            </p>

            <div
              className="auth-tabs"
              role="tablist"
              aria-label="Account access"
              onKeyDown={handleTabKeys}
            >
              <button
                type="button"
                role="tab"
                id="tab-login"
                aria-selected={isLogin}
                aria-controls="auth-panel"
                tabIndex={isLogin ? 0 : -1}
                className={`auth-tab ${isLogin ? 'active' : ''}`.trim()}
                onClick={() => switchMode('login')}
                disabled={busy !== null}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                id="tab-register"
                aria-selected={!isLogin}
                aria-controls="auth-panel"
                tabIndex={!isLogin ? 0 : -1}
                className={`auth-tab ${!isLogin ? 'active' : ''}`.trim()}
                onClick={() => switchMode('register')}
                disabled={busy !== null}
              >
                Create account
              </button>
            </div>

            {alert && (
              <div
                className={`auth-alert auth-alert-${alert.tone}`}
                role={alert.tone === 'error' ? 'alert' : 'status'}
              >
                <AlertIcon tone={alert.tone} />
                <span>{alert.text}</span>
              </div>
            )}

            <div
              role="tabpanel"
              id="auth-panel"
              aria-labelledby={isLogin ? 'tab-login' : 'tab-register'}
            >
              {isLogin ? (
                <form className="auth-form" onSubmit={handleLogin} noValidate>
                  <div className="field">
                    <label htmlFor="login-email">Email address</label>
                    <div className="input-wrap">
                      <Mail className="input-icon" size={17} aria-hidden="true" />
                      <input
                        ref={loginEmailRef}
                        id="login-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        inputMode="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="you@example.com"
                        value={loginEmail}
                        onChange={(event) => setLoginEmail(event.target.value)}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="login-password">Password</label>
                    <div className="input-wrap">
                      <Lock className="input-icon" size={17} aria-hidden="true" />
                      <input
                        ref={loginPasswordRef}
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={loginPassword}
                        onChange={(event) => setLoginPassword(event.target.value)}
                      />
                      {passwordToggle}
                    </div>
                  </div>
                  <button type="submit" className="btn-primary auth-submit" disabled={busy !== null}>
                    {busy === 'login' ? (
                      <>
                        <Loader2 className="spin" size={17} aria-hidden="true" /> Signing in…
                      </>
                    ) : (
                      <>
                        Sign in <ArrowRight size={17} aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <form className="auth-form" onSubmit={handleRegister} noValidate>
                  <div className="field">
                    <label htmlFor="register-username">Username</label>
                    <div className="input-wrap">
                      <UserRound className="input-icon" size={17} aria-hidden="true" />
                      <input
                        ref={regUsernameRef}
                        id="register-username"
                        name="username"
                        type="text"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="Choose a username"
                        maxLength={30}
                        value={regUsername}
                        onChange={(event) => setRegUsername(event.target.value)}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="register-email">Email address</label>
                    <div className="input-wrap">
                      <Mail className="input-icon" size={17} aria-hidden="true" />
                      <input
                        id="register-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        inputMode="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="you@example.com"
                        value={regEmail}
                        onChange={(event) => setRegEmail(event.target.value)}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="register-password">Password</label>
                    <div className="input-wrap">
                      <Lock className="input-icon" size={17} aria-hidden="true" />
                      <input
                        id="register-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Create a password"
                        maxLength={72}
                        value={regPassword}
                        onChange={(event) => setRegPassword(event.target.value)}
                      />
                      {passwordToggle}
                    </div>
                    <p className="field-hint">Use 8–72 characters.</p>
                  </div>
                  <button type="submit" className="btn-primary auth-submit" disabled={busy !== null}>
                    {busy === 'register' ? (
                      <>
                        <Loader2 className="spin" size={17} aria-hidden="true" /> Creating account…
                      </>
                    ) : (
                      <>
                        Create account <ArrowRight size={17} aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>

            <p className="auth-footnote">
              <ShieldCheck size={15} aria-hidden="true" />
              Protected with token-based authentication
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
