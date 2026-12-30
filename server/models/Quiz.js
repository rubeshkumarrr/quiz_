import { db } from './database.js';

const millis = (value) => value == null ? null : value instanceof Date ? value.getTime() : Number(value);
const asDate = (value) => value == null ? null : new Date(Number(value));
const questionSignature = (questions) => JSON.stringify(questions.map(({ prompt, imageUrl, options, correctIndex, timeLimit }) => ({ prompt, imageUrl: imageUrl || null, options, correctIndex, timeLimit })));

class QuizDocument {
  constructor(data) {
    Object.assign(this, data);
    this._id = data.code;
    this._originalQuestions = questionSignature(this.questions);
  }

  async save() {
    const now = Date.now();
    const update = db.prepare(`UPDATE quizzes SET title = ?, description = ?, status = ?, current_question_index = ?, question_closed = ?, question_started_at = ?, ends_at = ?, paused_at = ?, updated_at = ? WHERE code = ?`);
    const saveQuestions = db.transaction((questions) => {
      db.prepare('DELETE FROM questions WHERE quiz_code = ?').run(this.code);
      const insertQuestion = db.prepare('INSERT INTO questions (quiz_code, question_index, prompt, image_url, correct_index, time_limit) VALUES (?, ?, ?, ?, ?, ?)');
      const insertOption = db.prepare('INSERT INTO options (quiz_code, question_index, option_index, text) VALUES (?, ?, ?, ?)');
      questions.forEach((question, questionIndex) => {
        insertQuestion.run(this.code, questionIndex, question.prompt, question.imageUrl || null, question.correctIndex, question.timeLimit);
        question.options.forEach((option, optionIndex) => insertOption.run(this.code, questionIndex, optionIndex, option));
      });
    });
    const saveParticipants = db.prepare(`
      INSERT INTO participants (quiz_code, id, token, name, score, connected, joined_at)
      VALUES (@code, @id, @token, @name, @score, @connected, @joinedAt)
      ON CONFLICT (quiz_code, id) DO UPDATE SET connected = excluded.connected
    `);
    const save = db.transaction(() => {
      const result = update.run(
        this.title, this.description ?? '', this.status, this.currentQuestionIndex,
        this.questionClosed ? 1 : 0, millis(this.questionStartedAt), millis(this.endsAt),
        millis(this.pausedAt), now, this.code,
      );
      if (!result.changes) throw new Error('Quiz no longer exists.');
      if (questionSignature(this.questions) !== this._originalQuestions) saveQuestions(this.questions);
      for (const participant of this.participants) {
        saveParticipants.run({
          code: this.code, id: participant.id, token: participant.token, name: participant.name,
          score: participant.score ?? 0, connected: participant.connected ? 1 : 0,
          joinedAt: millis(participant.joinedAt) ?? now,
        });
      }
    });
    save();
    this.updatedAt = new Date(now);
    this._originalQuestions = questionSignature(this.questions);
    return this;
  }
}

function hydrate(code) {
  const row = db.prepare('SELECT * FROM quizzes WHERE code = ?').get(code);
  if (!row) return null;
  const questionRows = db.prepare(`
    SELECT q.question_index AS questionIndex, q.prompt, q.image_url AS imageUrl, q.correct_index AS correctIndex, q.time_limit AS timeLimit,
      o.option_index AS optionIndex, o.text AS optionText
    FROM questions q LEFT JOIN options o USING (quiz_code, question_index)
    WHERE q.quiz_code = ? ORDER BY q.question_index, o.option_index
  `).all(code);
  const questions = [];
  for (const item of questionRows) {
    if (!questions[item.questionIndex]) questions[item.questionIndex] = {
      prompt: item.prompt, imageUrl: item.imageUrl || null, correctIndex: item.correctIndex, timeLimit: item.timeLimit, options: [],
    };
    if (item.optionText !== null) questions[item.questionIndex].options[item.optionIndex] = item.optionText;
  }
  const participants = db.prepare(`
    SELECT id, token, name, score, connected, joined_at AS joinedAt
    FROM participants WHERE quiz_code = ? ORDER BY joined_at, id
  `).all(code).map((participant) => ({
    ...participant, score: Number(participant.score), connected: Boolean(participant.connected),
    joinedAt: asDate(participant.joinedAt), answers: [],
  }));
  const answers = db.prepare(`
    SELECT participant_id AS participantId, question_index AS questionIndex, choice_index AS choiceIndex,
      correct, points, answered_at AS answeredAt
    FROM answers WHERE quiz_code = ? ORDER BY question_index
  `).all(code);
  const participantsById = new Map(participants.map((participant) => [participant.id, participant]));
  for (const answer of answers) {
    const participant = participantsById.get(answer.participantId);
    participant?.answers.push({
      questionIndex: answer.questionIndex, choiceIndex: answer.choiceIndex,
      correct: Boolean(answer.correct), points: answer.points, answeredAt: asDate(answer.answeredAt),
    });
  }
  return new QuizDocument({
    _id: row.code, code: row.code, pin: row.pin, hostToken: row.host_token,
    title: row.title, description: row.description, questions,
    status: row.status, currentQuestionIndex: row.current_question_index,
    questionClosed: Boolean(row.question_closed), questionStartedAt: asDate(row.question_started_at),
    endsAt: asDate(row.ends_at), pausedAt: asDate(row.paused_at),
    createdAt: asDate(row.created_at), updatedAt: asDate(row.updated_at), participants,
  });
}

export default class Quiz {
  static async create(data) {
    const now = Date.now();
    const insert = db.prepare(`
      INSERT INTO quizzes (code, pin, host_token, title, description, status, current_question_index,
        question_closed, question_started_at, ends_at, paused_at, created_at, updated_at)
      VALUES (@code, @pin, @hostToken, @title, @description, @status, @currentQuestionIndex,
        @questionClosed, @questionStartedAt, @endsAt, @pausedAt, @createdAt, @updatedAt)
    `);
    const create = db.transaction(() => {
      insert.run({
        code: data.code, pin: data.pin, hostToken: data.hostToken, title: data.title,
        description: data.description ?? '', status: data.status ?? 'lobby',
        currentQuestionIndex: data.currentQuestionIndex ?? -1, questionClosed: data.questionClosed ? 1 : 0,
        questionStartedAt: millis(data.questionStartedAt), endsAt: millis(data.endsAt), pausedAt: millis(data.pausedAt),
        createdAt: now, updatedAt: now,
      });
      const quiz = new QuizDocument({
        ...data, _id: data.code, status: data.status ?? 'lobby', currentQuestionIndex: data.currentQuestionIndex ?? -1,
        questionClosed: Boolean(data.questionClosed), questionStartedAt: data.questionStartedAt ?? null,
        endsAt: data.endsAt ?? null, pausedAt: data.pausedAt ?? null,
        createdAt: new Date(now), updatedAt: new Date(now), participants: data.participants ?? [],
      });
      quiz._originalQuestions = '[]';
      const insertQuestion = db.prepare('INSERT INTO questions (quiz_code, question_index, prompt, image_url, correct_index, time_limit) VALUES (?, ?, ?, ?, ?, ?)');
      const insertOption = db.prepare('INSERT INTO options (quiz_code, question_index, option_index, text) VALUES (?, ?, ?, ?)');
      quiz.questions.forEach((question, questionIndex) => {
        insertQuestion.run(quiz.code, questionIndex, question.prompt, question.imageUrl || null, question.correctIndex, question.timeLimit);
        question.options.forEach((option, optionIndex) => insertOption.run(quiz.code, questionIndex, optionIndex, option));
      });
      return quiz;
    });
    return create();
  }

  static async findOne(query) {
    let code = query?.code;
    if (!code && query?.$or) {
      const codeQuery = query.$or.find((item) => item.code)?.code;
      const pinQuery = query.$or.find((item) => item.pin)?.pin;
      const codeRow = codeQuery ? db.prepare('SELECT code FROM quizzes WHERE code = ?').get(codeQuery) : null;
      const row = codeRow ?? (pinQuery ? db.prepare('SELECT code FROM quizzes WHERE pin = ?').get(pinQuery) : null);
      code = row?.code;
    } else if (query?.pin) {
      code = db.prepare('SELECT code FROM quizzes WHERE pin = ?').get(query.pin)?.code;
    }
    return code ? hydrate(code) : null;
  }

  static async find(query = {}) {
    const rows = db.prepare('SELECT code FROM quizzes WHERE status = ? AND question_closed = 0 AND ends_at IS NOT NULL').all(query.status ?? 'active');
    return rows.map((row) => hydrate(row.code)).filter(Boolean);
  }

  static async addAnswer({ code, participantId, questionIndex, choiceIndex, correct, points, now }) {
    const submit = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO answers (quiz_code, participant_id, question_index, choice_index, correct, points, answered_at)
        SELECT q.code, p.id, ?, ?, ?, ?, ?
        FROM quizzes q JOIN participants p ON p.quiz_code = q.code
        WHERE q.code = ? AND p.id = ? AND q.status = 'active'
          AND q.current_question_index = ? AND q.question_closed = 0 AND q.ends_at > ?
        ON CONFLICT (quiz_code, participant_id, question_index) DO NOTHING
      `).run(questionIndex, choiceIndex, correct ? 1 : 0, points, now, code, participantId, questionIndex, now);
      if (result.changes) {
        db.prepare('UPDATE participants SET score = score + ? WHERE quiz_code = ? AND id = ?').run(points, code, participantId);
      }
      return result.changes > 0;
    });
    return submit();
  }

  static getTimerState(code) {
    return db.prepare('SELECT code, status, current_question_index AS currentQuestionIndex, question_closed AS questionClosed, ends_at AS endsAt FROM quizzes WHERE code = ?').get(code) || null;
  }

  static getAnswerStats(code, questionIndex, optionCount) {
    const rows = db.prepare(`
      SELECT choice_index AS choiceIndex, COUNT(*) AS count
      FROM answers
      WHERE quiz_code = ? AND question_index = ?
      GROUP BY choice_index
    `).all(code, questionIndex);
    const counts = Array.from({ length: optionCount }, () => 0);
    let totalAnswers = 0;
    for (const row of rows) {
      if (row.choiceIndex >= 0 && row.choiceIndex < optionCount) counts[row.choiceIndex] = row.count;
      totalAnswers += row.count;
    }
    return { counts, totalAnswers };
  }

  static getAnswerMeta(code) {
    return db.prepare(`
      SELECT q.status, q.current_question_index AS currentQuestionIndex, q.question_closed AS questionClosed,
        q.ends_at AS endsAt, qs.correct_index AS correctIndex, qs.time_limit AS timeLimit,
        (SELECT COUNT(*) FROM options o WHERE o.quiz_code = q.code AND o.question_index = q.current_question_index) AS optionCount
      FROM quizzes q
      LEFT JOIN questions qs ON qs.quiz_code = q.code AND qs.question_index = q.current_question_index
      WHERE q.code = ?
    `).get(code) || null;
  }

  static setParticipantConnected(code, participantId, connected) {
    return db.prepare('UPDATE participants SET connected = ? WHERE quiz_code = ? AND id = ?').run(connected ? 1 : 0, code, participantId).changes > 0;
  }

  static insertParticipant(code, participant) {
    const now = millis(participant.joinedAt) ?? Date.now();
    db.prepare(`
      INSERT INTO participants (quiz_code, id, token, name, score, connected, joined_at)
      VALUES (?, ?, ?, ?, 0, 1, ?)
    `).run(code, participant.id, participant.token, participant.name, now);
  }

  static deleteByCode(code) {
    const normalized = String(code ?? '').toUpperCase();
    const remove = db.transaction(() => {
      const imageRows = db.prepare('SELECT DISTINCT image_url AS imageUrl FROM questions WHERE quiz_code = ? AND image_url IS NOT NULL').all(normalized);
      const result = db.prepare('DELETE FROM quizzes WHERE code = ?').run(normalized);
      const unreferencedUploads = [];
      for (const row of imageRows) {
        if (!row.imageUrl?.startsWith('/api/uploads/')) continue;
        const stillUsed = db.prepare('SELECT 1 FROM questions WHERE image_url = ? LIMIT 1').get(row.imageUrl);
        if (!stillUsed) unreferencedUploads.push(row.imageUrl.slice('/api/uploads/'.length));
      }
      return { deleted: result.changes > 0, unreferencedUploads };
    });
    return remove();
  }
}
