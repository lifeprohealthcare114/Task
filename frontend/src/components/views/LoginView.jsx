import React, { useState, useEffect } from 'react';
import { useApp } from '../../hooks/useApp';
import FormBuilder from '../ui/FormBuilder';
import { api } from '../../api/client';

export default function LoginView() {
  const { S, loginUser, loginRemote, registerRemote, acceptRemoteInvite, confirmRemoteEmail, remoteMode, openModal, closeModal, mutateS, log, toast } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [authLink] = useState(() => readAuthLink());
  const [inviteDetails, setInviteDetails] = useState(null);
  const demoAuthEnabled = !remoteMode && (import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true');

  useEffect(() => {
    if (authLink?.type === 'invite' && remoteMode && authLink.accessToken) {
      api.getInviteInfo(authLink.accessToken)
        .then((info) => {
          if (info) setInviteDetails(info);
        })
        .catch((err) => {
          if (err.status === 401 || err.code === 'INVALID_TOKEN' || err.code === 'INVITE_LINK_EXPIRED') {
            setErrorMsg('This invitation link has expired or is invalid. Request a new email link from your admin.');
          }
        });
    }
  }, [authLink, remoteMode]);

  const demoRoles = ['Admin', 'CEO', 'Manager', 'Employee'];
  const demoUsers = demoRoles.map((r) => S.users.find((u) => u.r === r && u.on)).filter(Boolean);
  const fillDemo = (u) => {
    setEmail(u.e);
    setPassword(u.pw);
    setErrorMsg('');
  };

  const handleForcePw = (u) => {
    openModal('Choose your own password', (
      <div>
        <small>Your admin gave you a temporary password. Choose a new one to continue.</small>
        <FormBuilder
          fields={[
            ['New password (min 6 characters)', 'a', 'password'],
            ['Confirm new password', 'b', 'password'],
          ]}
          submitText="Save and continue"
          onSubmit={(v) => {
            if (v.a !== v.b) {
              toast('The two passwords do not match');
              return;
            }
            if (v.a.length < 6 || v.a === u.pw) {
              toast(v.a.length < 6 ? 'Use at least 6 characters' : 'Choose a different password from the temporary one');
              return;
            }
            mutateS((curr) => ({
              ...curr,
              users: curr.users.map((usr) => usr.id === u.id ? { ...usr, pw: v.a, must: 0 } : usr),
            }));
            const updatedUser = { ...u, pw: v.a, must: 0 };
            closeModal();
            loginUser(updatedUser);
            log('Chose a new password at first sign-in', updatedUser);
          }}
        />
      </div>
    ));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setBusy(true);
    try {
      if (remoteMode) {
        if (authLink) {
          if (authLink.type === 'signup' || authLink.type === 'magiclink') {
            await confirmRemoteEmail(authLink.accessToken, authLink.refreshToken);
            window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
            return;
          }
          if (password.length < 12) {
            setErrorMsg('Use at least 12 characters for your password.');
            return;
          }
          if (password !== confirmPassword) {
            setErrorMsg('The new passwords do not match.');
            return;
          }
          await acceptRemoteInvite(authLink.accessToken, authLink.refreshToken, password);
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
          return;
        }
        if (registering) {
          const result = await registerRemote(fullName, email.trim().toLowerCase(), password);
          if (result.confirmationRequired) setInfoMsg(result.message);
          else setPassword('');
        } else {
          await loginRemote(email.trim().toLowerCase(), password);
          setPassword('');
        }
        return;
      }
      if (!demoAuthEnabled) {
        setErrorMsg('Demo sign-in is disabled for production builds. Connect the backend authentication service.');
        return;
      }
      const cleanEmail = email.trim().toLowerCase();
      const u = S.users.find((x) => x.e === cleanEmail);
      if (!u) {
        setErrorMsg('Email or password is incorrect.');
        return;
      }
      if (u.lock && u.lock > Date.now()) {
        setErrorMsg('This account is locked for 15 minutes after 5 wrong passwords. Try again later or ask your admin to unlock it.');
        return;
      }
      if (u.pw !== password) {
        const fails = (u.fails || 0) + 1;
        log(`Failed sign-in (${fails} of 5)`, u);
        mutateS((curr) => ({
          ...curr,
          users: curr.users.map((usr) => {
            if (usr.id !== u.id) return usr;
            return fails >= 5 ? { ...usr, lock: Date.now() + 9e5, fails: 0 } : { ...usr, fails };
          }),
        }));
        setErrorMsg(fails >= 5
          ? 'Too many wrong passwords. This account is locked for 15 minutes, or until your admin unlocks it.'
          : `Email or password is incorrect. ${5 - fails} attempts left.`);
        return;
      }
      if (!u.on) {
        setErrorMsg('This account is deactivated. Contact your admin.');
        return;
      }
      mutateS((curr) => ({ ...curr, users: curr.users.map((usr) => usr.id === u.id ? { ...usr, fails: 0 } : usr) }));
      setPassword('');
      if (u.must) handleForcePw(u);
      else loginUser(u);
    } catch (error) {
      setErrorMsg(error.message || 'Sign in could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg('Enter your work email first.');
      return;
    }
    try {
      const result = await api.resetPassword(cleanEmail);
      setInfoMsg(result.message);
      setErrorMsg('');
    } catch (error) {
      setErrorMsg(error.message);
    }
  };

  if (remoteMode && ['signup', 'magiclink'].includes(authLink?.type)) {
    return (
      <div id="lg">
        <form className="cd lgc" onSubmit={handleSubmit}>
          <h2 id="lt">{authLink.type === 'signup' ? 'Confirm your email' : 'Continue with your sign-in link'}</h2>
          <p><small>{authLink.type === 'signup' ? 'Confirm your email address to continue setting up your Orvexa account.' : 'Use this secure link to sign in to your workspace.'}</small></p>
          {errorMsg && <p role="alert" style={{ color: 'var(--er)' }}>{errorMsg}</p>}
          <p><button type="submit" className="bt" disabled={busy}>{busy ? 'Confirmingâ€¦' : authLink.type === 'signup' ? 'Confirm email and continue' : 'Continue securely'}</button></p>
        </form>
      </div>
    );
  }

  if (remoteMode && authLink) {
    const isInvite = authLink.type === 'invite';
    const invitedEmail = inviteDetails?.email || authLink.email || '';
    const invitedName = inviteDetails?.fullName || authLink.fullName || '';
    const companyName = inviteDetails?.companyName || authLink.companyName || S.cfg?.co || 'Company Workspace';

    return (
      <div id="lg">
        <form className="cd lgc" onSubmit={handleSubmit}>
          <div style={{ textAlign: 'center', marginBottom: '16px' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, var(--ac, #4a4cff), #7c3aed)',
              color: '#fff',
              fontSize: '20px',
              fontWeight: 700,
              marginBottom: '10px'
            }}>
              {(companyName || 'W').charAt(0).toUpperCase()}
            </div>
            <h2 id="lt" style={{ fontSize: '22px', margin: '0 0 6px' }}>
              {isInvite ? `Join ${companyName}` : 'Choose a new password'}
            </h2>
            <p style={{ margin: 0, color: 'var(--mu)', fontSize: '13px' }}>
              {isInvite
                ? (invitedName ? `Welcome, ${invitedName}! Set your password to accept your invitation.` : 'Set your password to accept your team invitation.')
                : 'Set a new password to finish recovering your account.'}
            </p>
          </div>

          {invitedEmail && (
            <div style={{
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid var(--ln)',
              borderRadius: '8px',
              padding: '10px 14px',
              marginBottom: '14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '13px'
            }}>
              <span style={{ color: 'var(--mu)' }}>Invited email</span>
              <strong style={{ color: 'var(--tx)', fontFamily: 'monospace' }}>{invitedEmail}</strong>
            </div>
          )}

          <label htmlFor="accept_password">New password (min 12 characters)</label>
          <input
            id="accept_password"
            type="password"
            required
            minLength={12}
            maxLength={128}
            autoComplete="new-password"
            placeholder="At least 12 characters"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <label htmlFor="confirm_password">Confirm new password</label>
          <input
            id="confirm_password"
            type="password"
            required
            minLength={12}
            maxLength={128}
            autoComplete="new-password"
            placeholder="Repeat your password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
          {errorMsg && <p role="alert" style={{ color: 'var(--er)', margin: '8px 0 0', fontSize: '13px' }}>{errorMsg}</p>}
          <p style={{ marginTop: '16px' }}>
            <button type="submit" className="bt" disabled={busy} style={{ width: '100%' }}>
              {busy ? 'Setting password…' : isInvite ? `Join ${companyName}` : 'Set password and continue'}
            </button>
          </p>
        </form>
      </div>
    );
  }

  return (
    <div id="lg">
      <form className="cd lgc" onSubmit={handleSubmit}>
        <h2 style={{ fontSize: '24px' }} id="lt">{registering ? 'Create your Orvexa account' : `Sign in to ${S.cfg.co}`}</h2>
        {remoteMode ? (
          <p className="demo-auth-note" role="status">Sign in securely to your company workspace.</p>
        ) : !demoAuthEnabled ? (
          <p className="demo-auth-note" role="status">Backend sign-in is not connected yet. Demo credentials are disabled in this build.</p>
        ) : S.cfg.demo ? (
          <p className="demo-auth-note" role="status">Demo mode: accounts are checked in this browser. Connect server authentication before production use.</p>
        ) : null}
        {registering && remoteMode && (
          <>
            <label htmlFor="register_name">Full name</label>
            <input id="register_name" type="text" required minLength={2} maxLength={120} autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} />
          </>
        )}
        <label htmlFor="login_email">Work email</label>
        <input id="login_email" type="email" required disabled={!remoteMode && !demoAuthEnabled} autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor="login_password">Password {remoteMode && registering ? '(min 12 characters)' : ''}</label>
        <input id="login_password" type="password" required minLength={remoteMode ? (registering ? 12 : undefined) : undefined} disabled={!remoteMode && !demoAuthEnabled} autoComplete={registering ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} />
        {errorMsg && <p id="lerr" role="alert" style={{ color: 'var(--er)', margin: '8px 0 0' }}>{errorMsg}</p>}
        {infoMsg && <p role="status" style={{ color: 'var(--ac)', margin: '8px 0 0' }}>{infoMsg}</p>}
        <p><button type="submit" className="bt" disabled={busy || (!remoteMode && !demoAuthEnabled)}>{busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}</button></p>
        {remoteMode ? (
          <div className="rw wr">
            <button type="button" className="bt s" onClick={() => { setRegistering((value) => !value); setErrorMsg(''); setInfoMsg(''); }}>
              {registering ? 'I already have an account' : 'Create an admin account'}
            </button>
            {!registering && <button type="button" className="bt s" onClick={handleResetPassword}>Forgot password?</button>}
          </div>
        ) : demoAuthEnabled && Boolean(S.cfg.demo) ? (
          <>
            <small>Your admin gives you your password. Demo accounts, tap to fill in:</small>
            <div id="demo" style={{ marginTop: '8px' }}>
              {demoUsers.map((u) => (
                <button type="button" key={u.id} className="rl" onClick={() => fillDemo(u)}>
                  <span>{u.n}<small>{u.r} · {u.e}</small></span>
                </button>
              ))}
            </div>
          </>
        ) : null}
      </form>
    </div>
  );
}

function parseJwtPayload(token) {
  try {
    const parts = (token || '').split('.');
    if (parts.length < 2) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      window.atob(base64)
        .split('')
        .map((c) => `%${(`00${c.charCodeAt(0).toString(16)}`).slice(-2)}`)
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
}

function readAuthLink() {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  const params = fragment.has('access_token') ? fragment : url.searchParams;
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  const type = params.get('type');
  if (!accessToken || !refreshToken || !['invite', 'recovery', 'magiclink', 'signup'].includes(type)) return null;
  const payload = parseJwtPayload(accessToken);
  return {
    accessToken,
    refreshToken,
    type,
    email: payload?.email || '',
    fullName: payload?.user_metadata?.full_name || '',
    companyName: payload?.user_metadata?.company_name || '',
  };
}
