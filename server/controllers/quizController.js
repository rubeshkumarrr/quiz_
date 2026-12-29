import { customAlphabet, nanoid } from 'nanoid';
import Quiz from '../models/Quiz.js';

const makePin = customAlphabet('23456789', 6);
const normalizeQuestion = (question) => ({
  prompt: String(question.prompt ?? '').trim(),
  options: Array.isArray(question.options) ? question.options.map((option) => String(option).trim()) : [],
  correctIndex: Number(question.correctIndex),
  timeLimit: Number(question.timeLimit ?? 30),
});

export async function createQuiz(req, res, next) {
  try {
    const title = String(req.body.title ?? '').trim();
    const questions = Array.isArray(req.body.questions) ? req.body.questions.map(normalizeQuestion) : [];
    if (!title || title.length > 120) return res.status(400).json({ error: 'Enter a quiz title (up to 120 characters).' });
    if (!questions.length) return res.status(400).json({ error: 'Add at least one question before saving.' });
    const invalid = questions.some((q) => !q.prompt || q.prompt.length > 500 || q.options.length < 2 || q.options.length > 4 || q.options.some((o) => !o) || !Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length || !Number.isInteger(q.timeLimit) || q.timeLimit < 5 || q.timeLimit > 180);
    if (invalid) return res.status(400).json({ error: 'Check each question, its 2–4 options, correct answer and timer (5–180 seconds).' });
    let quiz;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        quiz = await Quiz.create({
          code: nanoid(8).toUpperCase(), pin: makePin(), hostToken: nanoid(36), title,
          description: String(req.body.description ?? '').trim().slice(0, 500), questions,
        });
        break;
      } catch (error) {
        if (!['SQLITE_CONSTRAINT_UNIQUE', 'SQLITE_CONSTRAINT_PRIMARYKEY'].includes(error.code) || attempt === 4) throw error;
      }
    }
    const frontendOrigin = (process.env.CLIENT_URL || `${req.protocol}://${req.get('host')}`).split(',')[0].trim().replace(/\/$/, '');
    res.status(201).json({ quiz: hostView(quiz), hostToken: quiz.hostToken, joinUrl: `${frontendOrigin}/join/${quiz.code}` });
  } catch (error) { next(error); }
}

export async function getQuiz(req, res, next) {
  try {
    const lookup = String(req.params.code).trim().toUpperCase();
    const quiz = await Quiz.findOne({ $or: [{ code: lookup }, { pin: lookup }] });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    res.json({ quiz: publicView(quiz) });
  } catch (error) { next(error); }
}

export async function updateQuiz(req, res, next) {
  try {
    const quiz = await Quiz.findOne({ code: String(req.params.code).toUpperCase() });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (req.get('x-host-token') !== quiz.hostToken) return res.status(401).json({ error: 'Host authorization required.' });
    if (quiz.status !== 'lobby') return res.status(409).json({ error: 'A quiz can only be edited before it starts.' });
    const title = String(req.body.title ?? '').trim();
    const questions = Array.isArray(req.body.questions) ? req.body.questions.map(normalizeQuestion) : [];
    const invalid = !title || title.length > 120 || !questions.length || questions.some((q) => !q.prompt || q.prompt.length > 500 || q.options.length < 2 || q.options.length > 4 || q.options.some((o) => !o || o.length > 180) || !Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length || !Number.isInteger(q.timeLimit) || q.timeLimit < 5 || q.timeLimit > 180);
    if (invalid) return res.status(400).json({ error: 'Quiz needs a title and valid questions.' });
    quiz.title = title;
    quiz.description = String(req.body.description ?? '').trim().slice(0, 500);
    quiz.questions = questions;
    await quiz.save();
    res.json({ quiz: hostView(quiz) });
  } catch (error) { next(error); }
}

export function publicView(quiz) {
  const activeQuestion = quiz.currentQuestionIndex >= 0 ? quiz.questions[quiz.currentQuestionIndex] : null;
  return {
    code: quiz.code, pin: quiz.pin, title: quiz.title, description: quiz.description,
    questionCount: quiz.questions.length, status: quiz.status, phase: quiz.questionClosed ? 'leaderboard' : (quiz.status === 'active' ? 'question' : quiz.status),
    currentQuestionIndex: quiz.currentQuestionIndex,
    question: activeQuestion ? { prompt: activeQuestion.prompt, options: activeQuestion.options, timeLimit: activeQuestion.timeLimit } : null,
    questionStartedAt: quiz.questionStartedAt, endsAt: quiz.endsAt,
    participants: quiz.participants.map((p) => ({ id: p.id, name: p.name, score: p.score, connected: p.connected })),
  };
}

export function hostView(quiz) {
  return { ...publicView(quiz), id: quiz._id, description: quiz.description, questions: quiz.questions.map((q) => ({ prompt: q.prompt, options: q.options, correctIndex: q.correctIndex, timeLimit: q.timeLimit })), results: resultView(quiz) };
}

export function resultView(quiz, currentIndex = quiz.currentQuestionIndex) {
  const participants = quiz.participants.map((participant) => {
    const answers = participant.answers.filter((answer) => answer.questionIndex < quiz.questions.length);
    const currentAnswer = answers.find((answer) => answer.questionIndex === currentIndex);
    return {
      id: participant.id, name: participant.name, score: participant.score,
      earned: currentAnswer?.points ?? 0,
      correctCount: answers.filter((answer) => answer.correct).length,
      incorrectCount: answers.filter((answer) => !answer.correct).length,
      answeredCount: answers.length,
      connected: participant.connected,
    };
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const completedQuestions = quiz.status === 'finished'
    ? Math.max(0, currentIndex + (quiz.questionClosed ? 1 : 0))
    : Math.max(0, currentIndex + 1);
  return { participants, participantCount: participants.length, questionCount: quiz.questions.length, completedQuestions };
}
