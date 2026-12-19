import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import '../App.css';
import './reviewer.css';
import { createSession, patients, doctors, maxUploads, sample } from './session';

function Overview({ summary }) {
  return <>
    <h2>Administrator · Read only</h2>
    <p>Fictional profiles only. Review activity without opening documents or changing accounts.</p>
    <div className="review-stats">
      <strong>5 profiles</strong><strong>{summary.documents} encrypted records</strong>
      <strong>{summary.grants} active grants</strong>
    </div>
    <h3>Simulated activity · Latest first</h3>
    {summary.events.map(event => <div className="review-row" key={event.id}>
      <code>{event.id}</code><span>{event.action}</span>
    </div>)}
  </>;
}

function Workspace({ session, end }) {
  const [role, setRole] = useState('Patient');
  const [index, setIndex] = useState(0);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(null);
  const [revision, refresh] = useState(0);
  const patient = role === 'Patient';
  const admin = role === 'Administrator';
  const names = patient ? patients : doctors;
  const expired = Date.now() >= session.expires;
  const view = expired ? null : session.profile(role, index);

  function select(next, person) {
    setOpened(null);
    setNotice('');
    setIndex(person);
    setRole(next);
  }

  async function act(action) {
    setBusy(true);
    setOpened(null);
    setNotice('');
    try {
      setNotice(await action());
    } catch (error) {
      setNotice(error instanceof TypeError ? 'Use a UTF-8 text file.' : error.message);
    } finally {
      setBusy(false);
      refresh(revision + 1);
    }
  }

  function upload(file) {
    if (file) act(async () => {
      await view.upload(file);
      return 'Encrypted in this tab. Registration simulated.';
    });
  }

  if (!view) return <p>Demo expired.</p>;
  return <>
    <div className="review-row">
      <nav aria-label="Reviewer role">
        {['Patient', 'Doctor', 'Administrator'].map(name =>
          <button key={name} disabled={busy} aria-pressed={role === name}
            className={name === role ? 'portal-btn-primary' : 'portal-btn-secondary'}
            onClick={() => select(name, 0)}>{name}</button>)}
      </nav>
      <button className="portal-btn-secondary" onClick={() => {
        if (window.confirm('Clear this tab’s demo and start again?')) end(true);
      }}>Reset demo</button>
    </div>
    <section className="review-panel">
      {admin ? <Overview summary={view.summary()} /> : <>
        <div className="review-row">
          <h2>{role} records</h2>
          <label>Viewing as <select aria-label="Profile" disabled={busy} value={index}
            onChange={event => select(role, Number(event.target.value))}>
            {names.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select></label>
        </div>
        {patient ? <>
          <p>Upload a fictional note, grant a doctor access, then switch to Doctor. Return here to revoke and try again.</p>
          <div className="review-upload">
            <button className="portal-btn-primary" disabled={busy}
              onClick={() => upload(new File([sample], 'sample.txt'))}>Encrypt sample note</button>
            <label>Or upload synthetic text <input disabled={busy} type="file" accept=".txt" onChange={event => {
              upload(event.target.files[0]);
              event.target.value = '';
            }} /></label>
            <small>Fictional data only · .txt up to 32 KiB · {maxUploads} uploads per session</small>
          </div>
          <h3>Doctor access</h3>
          {view.permissions().map((grant, i) => <div key={i} className="review-row">
            <span>{doctors[i]} · {grant ? 'Allowed' : 'Blocked'}</span>
            <button className={grant ? 'portal-btn-danger' : 'portal-btn-secondary'} disabled={busy}
              onClick={() => act(() => {
                view.consent(i, !grant);
                return 'Simulated transaction · Access ' + (grant ? 'revoked' : 'granted') + ' for ' + doctors[i];
              })}>{grant ? 'Revoke access' : 'Grant access'}</button>
          </div>)}
        </> : <p>Try opening a private record to see a denial. Change the doctor above to compare permissions.</p>}
        <h3>Encrypted documents</h3>
        {view.list().map(record => <div key={record.id}>
          <div className="review-row">
            <span>{patients[record.owner]} · {record.title}</span>
            <button className="portal-btn-secondary" disabled={busy}
              onClick={() => act(async () => {
                setOpened({ id: record.id, text: await view.read(record.id) });
                return 'Decrypted in this tab.';
              })}>{record.allowed ? 'View record' : 'Test denied access'}</button>
          </div>
          {opened?.id === record.id && <pre>{opened.text}</pre>}
        </div>)}
      </>}
    </section>
    <div role="status" className="review-notice">{busy ? 'Working…' : notice}</div>
  </>;
}

function Demo() {
  const [session, setSession] = useState(null);
  const [generation, restart] = useState(0);
  const [message, setMessage] = useState('Preparing fictional records…');

  function end(reset) {
    session?.close();
    setSession(null);
    setMessage(reset ? 'Preparing fictional records…' : 'Session ended. Demo records and permissions cleared.');
    if (reset) restart(n => n + 1);
  }

  useEffect(() => {
    let active = true;
    let current;
    let timer;
    const expire = () => {
      current?.close();
      setSession(null);
      setMessage('Session ended. Demo records and permissions cleared.');
    };
    const checkTime = () => {
      if (current && Date.now() >= current.expires) expire();
    };
    createSession().then(value => {
      if (!active) return value.close();
      current = value;
      setSession(value);
      timer = setTimeout(expire, value.expires - Date.now());
    }).catch(() => {
      if (active) setMessage('Use HTTPS or localhost in a browser with Web Crypto support.');
    });
    window.addEventListener('pagehide', expire);
    document.addEventListener('visibilitychange', checkTime);
    return () => {
      active = false;
      clearTimeout(timer);
      current?.close();
      window.removeEventListener('pagehide', expire);
      document.removeEventListener('visibilitychange', checkTime);
    };
  }, [generation]);

  return <div className="app-shell"><main className="app-main-content reviewer">
    <header className="review-row">
      <h1>Reviewer Demo</h1>
      {import.meta.env.VITE_OFFLINE ? <strong>Offline copy</strong> : <a href="/">Exit to portals →</a>}
    </header>
    <div className="review-banner">
      <strong>Simulated blockchain · Fictional accounts · No wallet or IPFS</strong>
      <p>AES-256-GCM encryption runs in this tab. Refreshing or leaving clears the demo.
        {session && ' Session ends at ' + new Date(session.expires).toLocaleTimeString() + '.'}</p>
    </div>
    {session ? <Workspace key={generation} session={session} end={end} /> :
      <div className="review-row"><p>{message}</p>
        <button className="portal-btn-primary" onClick={() => end(true)}>Start new demo</button>
      </div>}
  </main></div>;
}

createRoot(document.getElementById('root')).render(<Demo />);
