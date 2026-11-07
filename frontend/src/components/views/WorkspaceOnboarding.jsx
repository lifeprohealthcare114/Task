import React, { useState } from 'react';
import { useApp } from '../../hooks/useApp';

export default function WorkspaceOnboarding() {
  const { me, createRemoteWorkspace, logoutUser } = useApp();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await createRemoteWorkspace(name.trim());
    } catch (requestError) {
      if (requestError.status === 401) {
        logoutUser();
        return;
      }
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="lg">
      <section className="cd lgc" aria-labelledby="workspace-setup-title">
        <h2 id="workspace-setup-title">Set up your workspace</h2>
        <p><small>Signed in as {me?.e}. Create the company workspace to get started.</small></p>
        <form onSubmit={submit}>
          <label htmlFor="workspace_name">Company name</label>
          <input id="workspace_name" name="name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
          {error && <p role="alert" style={{ color: 'var(--er)' }}>{error}</p>}
          <p><button type="submit" className="bt" disabled={busy}>{busy ? 'Creating…' : 'Create workspace'}</button></p>
        </form>
        <button type="button" className="bt s" onClick={logoutUser}>Sign out</button>
      </section>
    </div>
  );
}
