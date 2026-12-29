import { useEffect, useState } from 'react';
import { ArrowRight, Brain, KeyRound, Sparkles, Users } from 'lucide-react';
import HostPage from './pages/HostPage.jsx';
import ParticipantPage from './pages/ParticipantPage.jsx';
import QuestionBuilder from './components/QuestionBuilder.jsx';
import { hostStorageKey, request } from './lib.js';

function Home() {
  const [mode, setMode] = useState('home');
  const [pin, setPin] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function createQuiz(questions) {
    setBusy(true); setNotice('');
    try {
      const result = await request('/api/quizzes', { method: 'POST', body: JSON.stringify({ title, description, questions }) });
      localStorage.setItem(hostStorageKey(result.quiz.code), result.hostToken);
      window.location.assign(`/host/${result.quiz.code}`);
    } catch (error) { setNotice(error.message); setBusy(false); }
  }

  function joinByPin(event) {
    event.preventDefault();
    if (pin.trim()) window.location.assign(`/join/${pin.trim().toUpperCase()}`);
  }

  if (mode === 'builder') return <main className="app-shell"><header className="topbar"><Brand /><button className="quiet-button" onClick={() => setMode('home')}>Back to home</button></header><section className="builder-wrap"><div className="eyebrow"><span className="eyebrow-dot" /> QUIZ STUDIO</div><h1>Create your <span className="gradient-text">next great quiz.</span></h1><p className="muted">A few questions are all it takes to bring everyone into the moment.</p><div className="form-card"><label className="field-label">Quiz title<input className="text-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Friday team trivia" maxLength={120} /></label><label className="field-label">Description <span className="optional">Optional</span><textarea className="text-input textarea" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Set the scene for your players…" maxLength={500} /></label></div>{notice && <p className="error-banner">{notice}</p>}<QuestionBuilder onSave={createQuiz} onCancel={() => setMode('home')} submitLabel={busy ? 'Saving quiz…' : 'Save and open waiting room'} disabled={busy} /></section></main>;

  return <main className="landing app-shell"><header className="topbar"><Brand /><div className="topbar-note"><span className="online-pulse" /> Your next room is ready</div></header><section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="eyebrow-dot" /> THE LIVE QUIZ EXPERIENCE</div><h1>Make every<br />answer a <span className="gradient-text">moment.</span></h1><p className="hero-subtitle">Bring your people together with fast, playful quizzes that happen in real time.</p><div className="hero-actions"><button className="primary-button" onClick={() => setMode('builder')}><Sparkles size={17} /> Create a quiz <ArrowRight size={17} /></button><a className="text-link" href="#how-it-works">See how it works <ArrowRight size={15} /></a></div><div className="trust-row"><div className="avatar-stack"><span>J</span><span>M</span><span>A</span><span>+</span></div><div><strong>Better together</strong><small>Made for rooms full of curiosity</small></div></div></div><div className="hero-visual"><div className="orb orb-one" /><div className="orb orb-two" /><div className="quiz-preview"><div className="preview-top"><span className="live-tag"><i /> LIVE SESSION</span><span className="preview-users"><Users size={14} /> 24</span></div><div className="preview-mark"><Brain size={22} /></div><p className="preview-kicker">QUESTION 03 <span>·</span> 00:18</p><h3>Which planet has the most moons?</h3><div className="preview-option option-violet"><span>A</span> Saturn <b>✓</b></div><div className="preview-option option-blue"><span>B</span> Jupiter</div><div className="preview-option option-orange"><span>C</span> Neptune</div><div className="preview-progress"><i /></div><div className="preview-footer"><span>Question 3 of 8</span><span>Join at <b>livequiz.app</b></span></div></div><div className="floating-score"><span>✦</span><div><b>+ 920</b><small>Nice and quick!</small></div></div><div className="floating-live"><span className="online-pulse" /> 12 playing now</div></div></section><section className="entry-section" id="how-it-works"><div className="entry-heading"><span className="eyebrow">JUMP RIGHT IN</span><h2>What brings you here?</h2><p>Choose your side. The fun starts in seconds.</p></div><div className="entry-grid"><button className="entry-card host-entry" onClick={() => setMode('builder')}><span className="entry-icon purple-icon"><Sparkles size={21} /></span><span className="entry-text"><b>I'm hosting</b><small>Build a quiz and bring the room together.</small></span><ArrowRight className="entry-arrow" size={19} /></button><form className="entry-card join-entry" onSubmit={joinByPin}><span className="entry-icon blue-icon"><KeyRound size={21} /></span><span className="entry-text"><b>I'm joining</b><small>Enter the game PIN from your host.</small><input className="pin-input" value={pin} onChange={(e) => setPin(e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 8))} placeholder="Enter game PIN" aria-label="Game PIN" /></span><button type="submit" className="join-arrow" aria-label="Join by PIN"><ArrowRight size={19} /></button></form></div><p className="landing-foot">A little friendly competition looks good on everyone <span>✦</span></p></section></main>;
}

function Brand() { return <a href="/" className="brand"><span className="brand-mark"><Brain size={19} strokeWidth={2.2} /></span><span>live<span>quiz</span></span></a>; }

export default function App() {
  const path = window.location.pathname.split('/').filter(Boolean);
  const [routeKey, setRouteKey] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setRouteKey(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  if (path[0] === 'host' && path[1]) return <HostPage key={routeKey} code={path[1]} />;
  if (path[0] === 'join') return <ParticipantPage key={routeKey} code={path[1] || ''} />;
  return <Home />;
}
