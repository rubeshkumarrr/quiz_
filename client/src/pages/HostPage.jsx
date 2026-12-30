import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowLeft, ArrowRight, Check, CircleHelp, Copy, ExternalLink, Eye, EyeOff, Link2, LogOut, Pause, Play, QrCode, Share2, Sparkles, Square, Users, Wifi, WifiOff } from 'lucide-react';
import QuestionBuilder from '../components/QuestionBuilder.jsx';
import { emitAck, hostStorageKey, request, resolveImageUrl, socket } from '../lib.js';

const colors = ['#8655ec', '#3478f6', '#efa53a', '#e9557e'];

export default function HostPage({ code }) {
  const token = localStorage.getItem(hostStorageKey(code));
  const [quiz, setQuiz] = useState(null);
  const [results, setResults] = useState(null);
  const [stats, setStats] = useState({ counts: [], totalAnswers: 0 });
  const [remaining, setRemaining] = useState(30);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showAnswer, setShowAnswer] = useState(true);
  const [busy, setBusy] = useState(false);
  const joinUrl = `${window.location.origin}/join/${code}`;
  const question = quiz?.questions?.[quiz.currentQuestionIndex];
  const participantCount = quiz?.participants?.length || 0;

  useEffect(() => {
    if (!token) return;
    const onConnect = () => socket.emit('host:subscribe', { code, token }, (response) => {
      if (response?.error) setError(response.error);
      else if (response?.quiz) { setQuiz(response.quiz); setResults(response.quiz.results); }
    });
    const onState = (value) => { setQuiz(value); setResults(value.results); };
    const onTimer = (value) => setRemaining(value.remaining);
    const onStats = setStats;
    const onScores = setResults;
    const onClosed = (value) => { setQuiz(value.quiz); setResults(value.results); };
    const onFinished = (value) => { setQuiz(value.quiz); setResults(value.results); };
    socket.on('connect', onConnect); socket.on('quiz:host-state', onState); socket.on('quiz:timer', onTimer);
    socket.on('quiz:stats', onStats); socket.on('quiz:scores', onScores); socket.on('quiz:host-closed', onClosed); socket.on('quiz:host-finished', onFinished);
    socket.connect(); if (socket.connected) onConnect();
    return () => { socket.off('connect', onConnect); socket.off('quiz:host-state', onState); socket.off('quiz:timer', onTimer); socket.off('quiz:stats', onStats); socket.off('quiz:scores', onScores); socket.off('quiz:host-closed', onClosed); socket.off('quiz:host-finished', onFinished); socket.disconnect(); };
  }, [code, token]);

  const ranked = useMemo(() => results?.participants || [], [results]);
  async function control(event) { setBusy(true); const response = await emitAck(event); setBusy(false); if (response.error) setError(response.error); }
  async function copyLink() { try { await navigator.clipboard.writeText(joinUrl); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setError('Could not copy the link. Copy it from the address bar.'); } }
  async function shareLink() { if (navigator.share) { try { await navigator.share({ title: quiz.title, text: `Join my quiz: ${quiz.title}`, url: joinUrl }); } catch { /* Share sheet dismissed. */ } } else copyLink(); }
  async function closeAndExit() {
    setBusy(true);
    try {
      if (socket.connected) await emitAck('host:close');
      else if (token) await request(`/api/quizzes/${code}`, { method: 'DELETE', headers: { 'x-host-token': token } }).catch(() => {});
    } finally {
      localStorage.removeItem(hostStorageKey(code));
      window.location.assign('/');
    }
  }
  async function saveChanges(questions) {
    setError(''); setBusy(true);
    try {
      await request(`/api/quizzes/${code}`, { method: 'PUT', headers: { 'x-host-token': token }, body: JSON.stringify({ title: quiz.title, description: quiz.description, questions }) });
      setEditing(false); socket.emit('host:subscribe', { code, token }, (response) => response.quiz && setQuiz(response.quiz));
    } catch (saveError) { setError(saveError.message); }
    finally { setBusy(false); }
  }

  if (!token) return <main className="center-screen"><div className="state-card"><span className="entry-icon purple-icon"><CircleHelp /></span><h1>Host access needed</h1><p>This dashboard is only available in the browser where this quiz was created.</p><a className="primary-button" href="/">Back to LiveQuiz</a></div></main>;
  if (!quiz) return <main className="center-screen"><div className="state-card">{!error && <div className="loading-mark"><span /></div>}<p className="muted">{error ? 'This session is no longer available.' : 'Connecting to your live room…'}</p>{error && <><p className="error-banner">{error}</p><a className="primary-button" href="/">Back to LiveQuiz</a></>}</div></main>;
  if (editing) return <main className="app-shell"><header className="topbar"><a href="/" className="brand"><span className="brand-mark">L</span><span>live<span>quiz</span></span></a><button className="quiet-button" onClick={() => setEditing(false)}><ArrowLeft size={16} /> Back to dashboard</button></header><section className="builder-wrap"><div className="eyebrow">QUIZ STUDIO · EDITING</div><h1>Refine the <span className="gradient-text">lineup.</span></h1><div className="form-card"><label className="field-label">Quiz title<input className="text-input" value={quiz.title} onChange={(e) => setQuiz({ ...quiz, title: e.target.value })} /></label><label className="field-label">Description<textarea className="text-input textarea" value={quiz.description || ''} onChange={(e) => setQuiz({ ...quiz, description: e.target.value })} /></label></div>{error && <p className="error-banner">{error}</p>}<QuestionBuilder initialQuestions={quiz.questions} onSave={saveChanges} onCancel={() => setEditing(false)} submitLabel={busy ? 'Saving…' : 'Save changes'} disabled={busy} /></section></main>;

  const phase = quiz.status === 'finished' ? 'finished' : quiz.status === 'paused' ? 'paused' : quiz.questionClosed ? 'leaderboard' : quiz.status === 'active' ? 'question' : 'lobby';
  return <main className="host-shell"><aside className="host-sidebar"><a href="/" className="brand" onClick={(e) => { e.preventDefault(); closeAndExit(); }}><span className="brand-mark"><Activity size={18} /></span><span>live<span>quiz</span></span></a><div className="sidebar-label">YOUR WORKSPACE</div><div className="sidebar-nav"><button className="sidebar-link active"><span className="nav-symbol">◉</span> Live room <span className="nav-live-dot" /></button><a className="sidebar-link" href="/" onClick={(e) => { e.preventDefault(); closeAndExit(); }}><span className="nav-symbol">＋</span> Create a quiz</a></div><div className="sidebar-bottom"><div className="host-avatar">H</div><div><b>Quiz host</b><small>Live session owner</small></div><button type="button" className="sidebar-logout" title="Close quiz & erase all data" onClick={closeAndExit}><LogOut size={15} /></button></div></aside><section className="host-main"><header className="host-header"><div><div className="breadcrumb">WORKSPACE <span>/</span> LIVE SESSION</div><h1>{quiz.title}</h1></div><div className="host-header-right"><span className={`session-status ${phase === 'lobby' ? 'waiting' : phase === 'finished' ? 'ended' : ''}`}><i /> {phase === 'lobby' ? 'Waiting room' : phase === 'finished' ? 'Quiz ended' : phase === 'paused' ? 'Paused' : 'Live now'}</span><button className="round-icon-button" title="Close quiz & erase all data" onClick={closeAndExit}><ExternalLink size={16} /></button></div></header>
  {error && <div className="error-banner">{error}<button onClick={() => setError('')}>×</button></div>}
  <div className="host-content"><div className="host-column"><section className="room-card"><div className="room-card-top"><div><div className="eyebrow">YOUR ROOM IS READY</div><h2>Bring everyone <span>in.</span></h2><p>Share the link or PIN to invite players to your quiz.</p></div><div className="room-icon"><QrCode size={23} /></div></div><div className="join-info"><div><span>JOIN WITH PIN</span><strong>{quiz.pin}</strong></div><div className="join-link"><span>QUIZ LINK</span><strong>{joinUrl.replace(/^https?:\/\//, '')}</strong></div><button className="copy-button" onClick={copyLink}><Copy size={15} /> {copied ? 'Copied!' : 'Copy link'}</button></div><button className="share-button" onClick={shareLink}><Share2 size={15} /> Share invite</button></section>
  <section className="panel-card participant-panel"><div className="panel-heading"><div><h3>Waiting room</h3><p>Your players, as they arrive</p></div><span className="count-chip"><Users size={14} /> {participantCount}</span></div>{participantCount ? <div className="player-list">{quiz.participants.map((player, index) => <div className="player-row" key={player.id}><span className={`player-avatar avatar-${index % 5}`}>{player.name.charAt(0).toUpperCase()}</span><span className="player-name">{player.name}</span><span className="connection-label"><i className={player.connected ? '' : 'offline'} />{player.connected ? 'Connected' : 'Reconnecting'}</span></div>)}</div> : <div className="empty-players"><div className="empty-people"><Users size={21} /></div><b>It’s a little quiet in here</b><span>Share your invite and players will show up here.</span></div>}</section>
  {phase !== 'lobby' && phase !== 'finished' && <section className="panel-card live-question-card"><div className="panel-heading"><div><h3>{phase === 'leaderboard' ? 'Question results' : 'Live question'}</h3><p>Question {quiz.currentQuestionIndex + 1} of {quiz.questions.length}</p></div><span className={`timer-pill ${remaining <= 8 && phase === 'question' ? 'timer-low' : ''}`}><span>{remaining}</span> sec</span></div><h2 className="live-question-title">{question?.prompt}</h2>{question?.imageUrl && <div className="question-media live-question-image"><img src={resolveImageUrl(question.imageUrl)} alt={`Question ${quiz.currentQuestionIndex + 1} visual`} /></div>}<div className="host-answer-options">{question?.options.map((option, index) => { const count = stats.counts?.[index] || 0; const pct = participantCount ? Math.round(count / participantCount * 100) : 0; const isCorrect = showAnswer && phase === 'leaderboard' && index === question.correctIndex; return <div className={`host-answer ${isCorrect ? 'correct-option' : ''}`} key={index}><div className="answer-progress" style={{ width: `${pct}%`, background: colors[index] }} /><span className="answer-letter" style={{ background: colors[index] }}>{String.fromCharCode(65 + index)}</span><span className="host-answer-text">{option}</span><b>{count}</b>{isCorrect && <Check size={16} />}</div>; })}</div><div className="live-card-foot"><span><Users size={14} /> {stats.totalAnswers || 0} answers</span><button className="quiet-button compact" onClick={() => setShowAnswer(!showAnswer)}>{showAnswer ? <Eye size={14} /> : <EyeOff size={14} />}{showAnswer ? 'Hide' : 'Show'} correct answer</button></div></section>}
  <div className="host-controls">{phase === 'lobby' && <button className="primary-button start-button" onClick={() => control('host:start')} disabled={busy || !quiz.questions.length}><Play size={16} fill="currentColor" /> Start quiz</button>}{phase === 'question' && <><button className="secondary-button" onClick={() => control('host:pause')} disabled={busy}><Pause size={16} /> Pause</button><button className="danger-button" onClick={() => control('host:end')} disabled={busy}><Square size={14} /> End quiz</button></>}{phase === 'paused' && <><button className="primary-button" onClick={() => control('host:resume')}><Play size={16} fill="currentColor" /> Resume quiz</button><button className="danger-button" onClick={() => control('host:end')}><Square size={14} /> End quiz</button></>}{phase === 'leaderboard' && <button className="primary-button" onClick={() => control('host:next')}><span>{quiz.currentQuestionIndex + 1 >= quiz.questions.length ? 'Show final results' : 'Next question'}</span><ArrowRight size={17} /></button>}{phase === 'finished' && <div className="finished-notice"><Check size={17} /> Quiz closed — all session data has been erased</div>}{phase === 'lobby' && <button className="quiet-button" onClick={() => setEditing(true)}>Edit quiz</button>}</div>
  </div><aside className="host-right-column"><section className="metric-card"><div className="metric-top"><span>PLAYERS IN ROOM</span><span className="metric-icon"><Users size={16} /></span></div><strong>{participantCount}<small> / ∞</small></strong><p><span className="metric-online-dot" /> {participantCount ? 'Ready when you are' : 'Invite people to join'}</p></section><section className="panel-card leaderboard-panel"><div className="panel-heading"><div><h3>{phase === 'finished' ? 'Final leaderboard' : 'Leaderboard'}</h3><p>{phase === 'lobby' ? 'Scores appear once the game starts' : 'Live rankings'}</p></div><span className="leaderboard-icon">♛</span></div>{ranked.length ? <div className="leaderboard-list">{ranked.map((person, index) => <div className={`rank-row ${index < 3 ? `top-rank rank-${index + 1}` : ''}`} key={person.id}><span className="rank-number">{index < 3 ? ['①', '②', '③'][index] : String(index + 1).padStart(2, '0')}</span><span className={`rank-avatar avatar-${index % 5}`}>{person.name[0].toUpperCase()}</span><span className="rank-name">{person.name}</span>{phase !== 'lobby' && <span className="rank-earned">+{person.earned}</span>}{phase === 'finished' && <span className="result-counts">{person.correctCount}✓ {person.incorrectCount}✗</span>}<b>{person.score.toLocaleString()}<small> pts</small></b></div>)}</div> : <div className="leaderboard-empty"><span>♛</span><p>Every great leaderboard<br />starts with one player.</p></div>}</section>{phase === 'finished' && <section className="panel-card final-stats"><div className="eyebrow">QUIZ SUMMARY</div><div><span>Questions</span><b>{quiz.questions.length}</b></div><div><span>Players</span><b>{participantCount}</b></div><div><span>Answers</span><b>{ranked.reduce((sum, person) => sum + person.answeredCount, 0)}</b></div></section>}<div className="host-tip"><Sparkles size={16} /><p><b>Host tip</b><br />Keep the room moving with a little energy between questions.</p></div></aside></div><footer className="host-footer"><span><span className="footer-dot" /> Live sync enabled</span><span>SESSION <b>{code}</b></span></footer></section></main>;
}
