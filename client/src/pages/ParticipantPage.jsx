import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Brain, Check, Clock3, Crown, LoaderCircle, LockKeyhole, PartyPopper, Trophy, Users, X } from 'lucide-react';
import { emitAck, participantStorageKey, request, resolveImageUrl, socket } from '../lib.js';

const answerColors = ['#8454e8', '#3576f6', '#e99a36', '#e45378'];

export default function ParticipantPage({ code: initialCode }) {
  const [quiz, setQuiz] = useState(null);
  const [entryCode, setEntryCode] = useState(initialCode);
  const [name, setName] = useState('');
  const [participant, setParticipant] = useState(null);
  const [phase, setPhase] = useState(initialCode ? 'loading' : 'welcome');
  const [questionPhase, setQuestionPhase] = useState('waiting');
  const [answerIndex, setAnswerIndex] = useState(null);
  const [answerResult, setAnswerResult] = useState(null);
  const [results, setResults] = useState(null);
  const [remaining, setRemaining] = useState(30);
  const [error, setError] = useState('');
  const [stats, setStats] = useState(null);

  useEffect(() => {
    if (!initialCode) return;
    const stored = localStorage.getItem(participantStorageKey(initialCode.toUpperCase()));
    if (stored) { try { const saved = JSON.parse(stored); setParticipant(saved); setName(saved.name); } catch { localStorage.removeItem(participantStorageKey(initialCode)); } }
    request(`/api/quizzes/${initialCode}`).then(({ quiz: found }) => { setQuiz(found); setPhase(stored ? 'connecting' : 'welcome'); }).catch((err) => { setError(err.message); setPhase('welcome'); });
  }, [initialCode]);

  useEffect(() => {
    if (!participant || !quiz?.code) return undefined;
    const code = quiz.code;
    const reconnect = () => socket.emit('participant:join', { code, token: participant.token }, (response) => {
      if (response?.error) { setError(response.error); setPhase('welcome'); setParticipant(null); localStorage.removeItem(participantStorageKey(code)); return; }
      setQuiz(response.quiz); setResults(response.result); setPhase(response.quiz.status === 'finished' ? 'finished' : 'playing');
      if (response.quiz.phase === 'question') setQuestionPhase('question');
      else if (response.quiz.phase === 'leaderboard') setQuestionPhase('leaderboard');
      else if (response.quiz.phase === 'paused') setQuestionPhase('paused');
      else setQuestionPhase('waiting');
      if (response.answer) { setAnswerIndex(response.answer.choiceIndex); if (response.answer.correct !== undefined) setAnswerResult({ ...response.answer, questionIndex: response.quiz.currentQuestionIndex }); }
      if (response.quiz.endsAt && response.quiz.status === 'active' && !response.quiz.questionClosed) setRemaining(Math.max(0, Math.ceil((new Date(response.quiz.endsAt).getTime() - Date.now()) / 1000)));
    });
    const onState = (state) => { setQuiz((previous) => { if (previous?.currentQuestionIndex !== state.currentQuestionIndex) { setAnswerIndex(null); setAnswerResult(null); } return state; }); if (state.endsAt && state.status === 'active' && !state.questionClosed) setRemaining(Math.max(0, Math.ceil((new Date(state.endsAt).getTime() - Date.now()) / 1000))); if (state.status === 'finished') setPhase('finished'); else if (state.status === 'active') { setPhase('playing'); setQuestionPhase(state.phase === 'leaderboard' ? 'leaderboard' : 'question'); } else { setPhase('playing'); setQuestionPhase(state.status === 'paused' ? 'paused' : 'waiting'); } };
    const onTimer = ({ remaining: seconds }) => setRemaining(seconds);
    const onStats = setStats;
    const onClosed = ({ quiz: state, results: scores }) => { setQuiz(state); setResults(scores); setQuestionPhase('leaderboard'); };
    const onScores = setResults;
    const onResult = (result) => { setAnswerResult(result); setAnswerIndex(result.choiceIndex); setQuestionPhase('leaderboard'); };
    const onReceived = () => setAnswerIndex((current) => current === null ? -1 : current);
    const onFinished = ({ quiz: state, results: scores }) => { setQuiz(state); setResults(scores); setPhase('finished'); setQuestionPhase('finished'); };
    const onDeleted = ({ message } = {}) => {
      localStorage.removeItem(participantStorageKey(code));
      setPhase((current) => {
        if (current === 'finished') return current;
        setError(message || 'The host closed this quiz. All session data has been erased.');
        setParticipant(null);
        setQuiz(null);
        return 'welcome';
      });
    };
    socket.on('connect', reconnect); socket.on('quiz:state', onState); socket.on('quiz:timer', onTimer); socket.on('quiz:stats', onStats); socket.on('quiz:closed', onClosed); socket.on('quiz:scores', onScores); socket.on('answer:result', onResult); socket.on('answer:received', onReceived); socket.on('quiz:finished', onFinished); socket.on('quiz:deleted', onDeleted);
    socket.connect(); if (socket.connected) reconnect();
    return () => { socket.off('connect', reconnect); socket.off('quiz:state', onState); socket.off('quiz:timer', onTimer); socket.off('quiz:stats', onStats); socket.off('quiz:closed', onClosed); socket.off('quiz:scores', onScores); socket.off('answer:result', onResult); socket.off('answer:received', onReceived); socket.off('quiz:finished', onFinished); socket.off('quiz:deleted', onDeleted); socket.disconnect(); };
  }, [participant?.token, quiz?.code]);

  const currentQuestion = quiz?.question;
  const ownRank = useMemo(() => results?.participants?.findIndex((person) => person.id === participant?.id) ?? -1, [results, participant]);
  const ownScore = results?.participants?.find((person) => person.id === participant?.id)?.score ?? 0;

  async function join(event) {
    event.preventDefault(); setError('');
    const code = entryCode.trim().toUpperCase();
    if (!code || name.trim().length < 2) { setError('Enter a game PIN and a name of at least 2 characters.'); return; }
    setPhase('connecting');
    if (!quiz || quiz.code !== code) {
      try { const { quiz: found } = await request(`/api/quizzes/${code}`); setQuiz(found); }
      catch (err) { setError(err.message); setPhase('welcome'); return; }
    }
    socket.connect();
    const response = await emitAck('participant:join', { code, name: name.trim() });
    if (response.error) { setError(response.error); setPhase('welcome'); return; }
    const saved = response.participant;
    localStorage.setItem(participantStorageKey(response.quiz.code), JSON.stringify(saved));
    setParticipant(saved); setQuiz(response.quiz); setResults(response.result); setPhase(response.quiz.status === 'finished' ? 'finished' : 'playing');
    setQuestionPhase(response.quiz.phase === 'question' ? 'question' : response.quiz.phase === 'leaderboard' ? 'leaderboard' : response.quiz.phase === 'paused' ? 'paused' : 'waiting');
  }

  async function submitAnswer(index) {
    if (answerIndex !== null || questionPhase !== 'question') return;
    setAnswerIndex(index); setError('');
    const response = await emitAck('participant:answer', { choiceIndex: index });
    if (response.error) { setAnswerIndex(null); setError(response.error); }
  }

  if (phase === 'loading') return <main className="participant-screen"><div className="loading-mark"><span /></div><p>Finding your quiz…</p></main>;
  if (phase === 'connecting') return <main className="participant-screen"><div className="loading-mark"><span /></div><h2>Joining the room…</h2><p className="muted">Getting you in sync with everyone.</p>{error && <p className="error-banner">{error}</p>}</main>;
  if (phase === 'welcome') return <main className="participant-screen"><header className="participant-top"><a className="brand" href="/"><span className="brand-mark"><Brain size={18} /></span><span>live<span>quiz</span></span></a><span className="secure-badge"><LockKeyhole size={13} /> Room protected</span></header><div className="join-wrap"><div className="join-glow" /><div className="join-emblem"><Brain size={27} /></div><div className="eyebrow">YOUR SEAT IS WAITING</div><h1>Ready to <span className="gradient-text">play?</span></h1><p className="join-subtitle">{quiz ? <>You’re joining <b>{quiz.title}</b>. Choose your player name to hop in.</> : 'Enter the game PIN your host shared and pick a name.'}</p><form className="join-form" onSubmit={join}><label className="field-label">GAME PIN<div className="input-with-icon"><span>⌗</span><input className="text-input" value={entryCode} onChange={(e) => { setEntryCode(e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 8)); setQuiz(null); }} placeholder="e.g. 482915" autoCapitalize="characters" /></div></label><label className="field-label">YOUR NAME<div className="input-with-icon"><Users size={17} /><input className="text-input" value={name} onChange={(e) => setName(e.target.value.slice(0, 24))} placeholder="What should we call you?" maxLength={24} /></div></label>{error && <p className="error-banner">{error}</p>}<button className="primary-button join-submit" type="submit">Join the quiz <ArrowRight size={17} /></button></form><p className="join-privacy"><LockKeyhole size={12} /> Your name is only visible in this quiz.</p></div><footer className="participant-footer">Good luck out there <span>✦</span></footer></main>;

  const sorted = results?.participants || [];
  const rank = ownRank >= 0 ? ownRank + 1 : '—';
  return <main className="participant-screen game-screen"><header className="participant-top"><a className="brand" href="/"><span className="brand-mark"><Brain size={18} /></span><span>live<span>quiz</span></span></a><div className="game-header-meta"><span><span className="online-pulse" /> {quiz?.title}</span><span className="player-pill"><i>{participant?.name?.[0]?.toUpperCase()}</i>{participant?.name}</span></div></header>
  {phase === 'finished' || questionPhase === 'finished' ? <section className="results-view"><div className="result-confetti"><PartyPopper size={27} /></div><div className="eyebrow">THAT'S A WRAP</div><h1>What a <span className="gradient-text">game.</span></h1><p className="muted">Here’s how the room finished.</p><div className="podium">{[sorted[1], sorted[0], sorted[2]].map((item, index) => { const place = [2, 1, 3][index]; return <div className={`podium-place place-${place}`} key={item?.id || index}>{item && <><div className={`podium-avatar avatar-${(place - 1) % 5}`}>{item.name[0]}</div><span className="podium-medal">{place === 1 ? <Crown size={17} /> : place}</span><b>{item.name}</b><small>{item.score.toLocaleString()} pts</small></>}<div className="podium-block">{place === 1 ? '1ST' : place === 2 ? '2ND' : '3RD'}</div></div>; })}</div><div className="final-score-card"><div><span>YOUR FINAL SCORE</span><b>{ownScore.toLocaleString()} <small>pts</small></b></div><div><span>YOUR PLACE</span><b>#{rank}</b></div><div><span>CORRECT</span><b>{sorted.find((p) => p.id === participant?.id)?.correctCount || 0}<small> / {quiz?.questionCount}</small></b></div></div><div className="full-results-list">{sorted.map((person, index) => <div className={`result-row ${person.id === participant?.id ? 'self-result' : ''}`} key={person.id}><span className="rank-number">{String(index + 1).padStart(2, '0')}</span><span className={`rank-avatar avatar-${index % 5}`}>{person.name[0]}</span><b>{person.name}{person.id === participant?.id && <small> YOU</small>}</b><span className="result-counts">{person.correctCount} correct · {person.incorrectCount} incorrect</span><strong>{person.score.toLocaleString()}<small> pts</small></strong></div>)}</div><a href="/" className="quiet-button"><ArrowLeft size={15} /> Back home</a></section> : questionPhase === 'waiting' ? <section className="waiting-view"><div className="waiting-orbit"><div className="waiting-brain"><Brain size={32} /></div><span /><span /><span /></div><div className="eyebrow"><span className="eyebrow-dot" /> YOU’RE IN THE ROOM</div><h1>Looking good, <span className="gradient-text">{participant?.name}.</span></h1><p className="muted">You’re in! Hang tight while your host gets things started.</p><div className="waiting-card"><div className="waiting-avatars">{quiz?.participants?.slice(0, 5).map((person, index) => <span className={`avatar-${index % 5}`} key={person.id}>{person.name[0]}</span>)}{(quiz?.participants?.length || 0) > 5 && <span className="more-players">+{quiz.participants.length - 5}</span>}</div><span><b>{quiz?.participants?.length || 1} {quiz?.participants?.length === 1 ? 'player' : 'players'}</b> in the room</span><span className="waiting-wave"><i /><i /><i /></span></div><div className="waiting-hint"><span>✦</span> Tip: Keep an eye on the timer — quick answers score more.</div></section> : questionPhase === 'paused' ? <section className="waiting-view"><div className="waiting-orbit"><div className="waiting-brain"><Brain size={32} /></div></div><div className="eyebrow">SESSION PAUSED</div><h1>Take a <span className="gradient-text">breath.</span></h1><p className="muted">Your host paused the quiz. Your place and score are saved.</p><div className="waiting-card"><span className="waiting-wave"><i /><i /><i /></span><span><b>{ownScore.toLocaleString()} points</b> so far</span></div></section> : <section className="play-view"><div className="play-meta"><span className="question-counter">QUESTION <b>{(quiz?.currentQuestionIndex || 0) + 1}</b><i> / {quiz?.questionCount}</i></span><span className="play-player"><i>{participant?.name?.[0]}</i>{participant?.name}</span></div><div className={`countdown ${remaining <= 8 ? 'countdown-low' : ''}`}><Clock3 size={16} /><b>{remaining}</b><span>SEC</span><div className="countdown-track"><i style={{ width: `${Math.max(0, Math.min(100, (remaining / (currentQuestion?.timeLimit || 30)) * 100))}%` }} /></div></div><div className="question-prompt-wrap"><span className="question-spark">✦</span><h1>{currentQuestion?.prompt || 'Get ready for the next question…'}</h1>{currentQuestion?.imageUrl && <div className="question-media participant-question-image"><img src={resolveImageUrl(currentQuestion.imageUrl)} alt="Question visual" /></div>}{quiz?.description && <p>{quiz.description}</p>}</div>{questionPhase === 'question' ? <div className="answer-grid">{currentQuestion?.options.map((option, index) => <button className={`answer-button answer-${index} ${answerIndex === index ? 'selected-answer' : ''} ${answerIndex !== null && answerIndex !== index ? 'dim-answer' : ''}`} key={index} onClick={() => submitAnswer(index)} disabled={answerIndex !== null}><span className="answer-choice-letter">{String.fromCharCode(65 + index)}</span><b>{option}</b>{answerIndex === index && <Check size={19} />}</button>)}</div> : <div className="answer-feedback"><span className={`feedback-icon ${answerResult?.correct ? 'feedback-correct' : ''}`}>{answerResult?.correct ? <Check size={22} /> : answerResult ? <X size={22} /> : <LoaderCircle size={21} />}</span><div><b>{answerResult ? answerResult.correct ? 'That’s correct!' : answerResult.choiceIndex === null ? 'Time’s up!' : 'Not quite this time' : answerIndex !== null ? 'Answer locked in!' : 'Time’s up!'}</b><p>{answerResult ? answerResult.correct ? `You earned ${answerResult.points.toLocaleString()} points. Nice and quick!` : `The correct answer was ${currentQuestion?.options[answerResult.correctIndex]}.` : answerIndex !== null ? 'Your answer is in. Waiting for the reveal…' : 'No answer recorded. Keep your eyes on the next one.'}</p></div><div className="feedback-rank"><span>SCORE</span><b>{ownScore.toLocaleString()}</b></div></div>}{error && <p className="error-banner">{error}</p>}{questionPhase === 'leaderboard' && <div className="mini-leaderboard"><div><Trophy size={15} /> <b>Room leaderboard</b></div>{sorted.slice(0, 5).map((person, index) => <div className={`mini-rank ${person.id === participant?.id ? 'mini-self' : ''}`} key={person.id}><span>{index < 3 ? ['🥇', '🥈', '🥉'][index] : `#${index + 1}`}</span><b>{person.name}{person.id === participant?.id && ' (you)'}</b><strong>+{person.earned} · {person.score.toLocaleString()} pts</strong></div>)}<p>Your host will move to the next question.</p></div>}<footer className="play-footer"><span><span className="footer-dot" /> Live with {quiz?.participants?.length || 1} players</span><span>YOU’RE DOING GREAT <span>✦</span></span></footer></section>}
  </main>;
}
