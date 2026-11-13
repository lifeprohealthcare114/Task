import React, { useState, useEffect } from 'react';
import { useApp } from '../../hooks/useApp';

export default function WorkspaceOnboarding() {
  const { me, createRemoteWorkspace, logoutUser, retryBootstrap, reloadRemoteWorkspace } = useApp();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);

  // Automatically check if the user already has a workspace created in the database
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!active) return;
        if (reloadRemoteWorkspace) await reloadRemoteWorkspace();
        else if (retryBootstrap) await retryBootstrap();
      } catch {
        // Stay on onboarding screen if workspace genuinely does not exist yet
      }
    })();
    return () => { active = false; };
  }, [reloadRemoteWorkspace, retryBootstrap]);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSessionExpired(false);
    setBusy(true);
    try {
      await createRemoteWorkspace(name.trim());
    } catch (requestError) {
      if (requestError.status === 401 || requestError.message?.toLowerCase().includes('sign in')) {
        setSessionExpired(true);
        setError('Your sign-in session expired. Please sign in again to set up or access your workspace.');
        return;
      }
      setError(requestError.message || 'Could not create workspace');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckExisting = async () => {
    setBusy(true);
    setError('');
    try {
      if (reloadRemoteWorkspace) await reloadRemoteWorkspace();
      else if (retryBootstrap) await retryBootstrap();
    } catch (err) {
      setError(err.message || 'No existing workspace found.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="lg">
      <section className="cd lgc" aria-labelledby="workspace-setup-title">
        <h2 id="workspace-setup-title">Set up your workspace</h2>
        <p><small>Signed in as {me?.e || 'admin'}. Create the company workspace to get started.</small></p>
        <form onSubmit={submit}>
          <label htmlFor="workspace_name">Company name</label>
          <input
            id="workspace_name"
            name="name"
            required
            maxLength={120}
            value={name}
            placeholder="e.g. LifePro Healthcare"
            onChange={(event) => setName(event.target.value)}
          />
          {error && <p role="alert" style={{ color: 'var(--er)', margin: '8px 0' }}>{error}</p>}
          {sessionExpired ? (
            <p><button type="button" className="bt" onClick={logoutUser}>Sign in again</button></p>
          ) : (
            <p><button type="submit" className="bt" disabled={busy}>{busy ? 'Connecting…' : 'Create workspace'}</button></p>
          )}
        </form>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '12px' }}>
          <button type="button" className="bt s" onClick={handleCheckExisting} disabled={busy}>Load existing workspace</button>
          <button type="button" className="bt s" onClick={logoutUser}>Sign out</button>
        </div>
      </section>
    </div>
  );
}
