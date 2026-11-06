import React, { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import FormBuilder from '../ui/FormBuilder';

export default function LoginView() {
  const { S, loginUser, openModal, closeModal, mutateS, log, toast } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const demoAuthEnabled = import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true';

  const demoRoles = ['Admin', 'CEO', 'Manager', 'Employee'];
  const demoUsers = demoRoles
    .map((r) => S.users.find((u) => u.r === r && u.on))
    .filter(Boolean);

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
              toast(
                v.a.length < 6
                  ? 'Use at least 6 characters'
                  : 'Choose a different password from the temporary one'
              );
              return;
            }
            mutateS((curr) => ({
              ...curr,
              users: curr.users.map((usr) =>
                usr.id === u.id ? { ...usr, pw: v.a, must: 0 } : usr
              ),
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

  const handleSubmit = (e) => {
    e.preventDefault();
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
      setErrorMsg(
        'This account is locked for 15 minutes after 5 wrong passwords. Try again later or ask your admin to unlock it.'
      );
      return;
    }

    if (u.pw !== password) {
      const fails = (u.fails || 0) + 1;
      log(`Failed sign-in (${fails} of 5)`, u);

      mutateS((curr) => ({
        ...curr,
        users: curr.users.map((usr) => {
          if (usr.id === u.id) {
            if (fails >= 5) {
              return { ...usr, lock: Date.now() + 9e5, fails: 0 };
            }
            return { ...usr, fails };
          }
          return usr;
        }),
      }));

      if (fails >= 5) {
        log('Account locked for 15 minutes after 5 wrong passwords', u);
        setErrorMsg(
          'Too many wrong passwords. This account is locked for 15 minutes, or until your admin unlocks it.'
        );
      } else {
        setErrorMsg(
          `Email or password is incorrect. ${5 - fails} attempt${fails === 4 ? '' : 's'} left.`
        );
      }
      return;
    }

    if (!u.on) {
      setErrorMsg('This account is deactivated. Contact your admin.');
      return;
    }

    // Reset fails on successful password check
    mutateS((curr) => ({
      ...curr,
      users: curr.users.map((usr) => (usr.id === u.id ? { ...usr, fails: 0 } : usr)),
    }));

    setErrorMsg('');
    setPassword('');

    if (u.must) {
      handleForcePw(u);
    } else {
      loginUser(u);
    }
  };

  return (
    <div id="lg">
      <form className="cd lgc" onSubmit={handleSubmit}>
        <h2 style={{ fontSize: '24px' }} id="lt">
          Sign in to {S.cfg.co}
        </h2>
        {!demoAuthEnabled ? (
          <p className="demo-auth-note" role="status">
            Backend sign-in is not connected yet. Demo credentials are disabled in this build.
          </p>
        ) : S.cfg.demo && (
          <p className="demo-auth-note" role="status">
            Demo mode: accounts are checked in this browser. Connect server authentication before production use.
          </p>
        )}
        <label htmlFor="login_email">Work email</label>
        <input
          id="login_email"
          type="email"
          required
          disabled={!demoAuthEnabled}
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="login_password">Password</label>
        <input
          id="login_password"
          type="password"
          required
          disabled={!demoAuthEnabled}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {errorMsg && (
          <p id="lerr" role="alert" style={{ color: 'var(--er)', margin: '8px 0 0' }}>
            {errorMsg}
          </p>
        )}
        <p>
          <button type="submit" className="bt" disabled={!demoAuthEnabled}>
            Sign in
          </button>
        </p>

        {demoAuthEnabled && Boolean(S.cfg.demo) && (
          <>
            <small>Your admin gives you your password. Demo accounts, tap to fill in:</small>
            <div id="demo" style={{ marginTop: '8px' }}>
              {demoUsers.map((u) => (
                <button
                  type="button"
                  key={u.id}
                  className="rl"
                  onClick={() => fillDemo(u)}
                >
                  <span>
                    {u.n}
                    <small>
                      {u.r} · {u.e}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </form>
    </div>
  );
}
