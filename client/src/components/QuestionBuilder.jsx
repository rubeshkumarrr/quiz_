import { useState } from 'react';
import { Check, ChevronDown, CirclePlus, Clock3, GripVertical, Plus, Trash2 } from 'lucide-react';

const colors = ['#8b5cf6', '#3478f6', '#ed9a37', '#e65379'];
const blankQuestion = (number) => ({ id: crypto.randomUUID(), prompt: '', options: ['', ''], correctIndex: 0, timeLimit: 30, number });

export default function QuestionBuilder({ initialQuestions, onSave, onCancel, submitLabel = 'Save quiz', disabled = false }) {
  const [questions, setQuestions] = useState(() => initialQuestions?.map((q, i) => ({ ...q, id: crypto.randomUUID(), number: i + 1 })) || [blankQuestion(1)]);
  const [error, setError] = useState('');

  function updateQuestion(id, patch) { setQuestions((items) => items.map((q) => q.id === id ? { ...q, ...patch } : q)); }
  function addQuestion() { setQuestions((items) => [...items, blankQuestion(items.length + 1)]); }
  function removeQuestion(id) { setQuestions((items) => items.length > 1 ? items.filter((q) => q.id !== id).map((q, i) => ({ ...q, number: i + 1 })) : items); }
  function addOption(q) { if (q.options.length < 4) updateQuestion(q.id, { options: [...q.options, ''] }); }
  function removeOption(q, index) {
    if (q.options.length <= 2) return;
    const options = q.options.filter((_, i) => i !== index);
    updateQuestion(q.id, { options, correctIndex: q.correctIndex === index ? 0 : q.correctIndex > index ? q.correctIndex - 1 : q.correctIndex });
  }
  async function submit(event) {
    event.preventDefault(); setError('');
    if (questions.some((q) => !q.prompt.trim() || q.options.some((option) => !option.trim()))) { setError('Add a question and fill in every answer option.'); return; }
    await onSave(questions.map(({ prompt, options, correctIndex, timeLimit }) => ({ prompt: prompt.trim(), options: options.map((o) => o.trim()), correctIndex, timeLimit: Number(timeLimit) })));
  }

  return <form className="question-builder" onSubmit={submit}><div className="section-title-row"><div><span className="eyebrow">THE GOOD STUFF</span><h2>Your questions</h2></div><span className="question-count">{questions.length} {questions.length === 1 ? 'question' : 'questions'}</span></div>{questions.map((q, questionIndex) => <article className="question-card" key={q.id}><div className="question-card-head"><span className="question-number"><GripVertical size={15} /> QUESTION {String(questionIndex + 1).padStart(2, '0')}</span><button className="icon-button danger-hover" type="button" onClick={() => removeQuestion(q.id)} title="Delete question" aria-label="Delete question"><Trash2 size={16} /></button></div><label className="field-label">Question prompt<textarea className="text-input question-prompt" value={q.prompt} onChange={(e) => updateQuestion(q.id, { prompt: e.target.value })} placeholder="Ask something worth knowing…" maxLength={500} /></label><div className="option-label-row"><span className="field-label">Answer options</span><span className="helper-text"><Check size={12} /> Tap the correct answer</span></div><div className="builder-options">{q.options.map((option, index) => <div className={`builder-option ${q.correctIndex === index ? 'is-correct' : ''}`} key={index}><button type="button" className="correct-toggle" onClick={() => updateQuestion(q.id, { correctIndex: index })} aria-label={`Mark answer ${String.fromCharCode(65 + index)} as correct`} style={{ '--answer-color': colors[index] }}><span>{String.fromCharCode(65 + index)}</span>{q.correctIndex === index && <Check size={13} />}</button><input className="option-input" value={option} onChange={(e) => updateQuestion(q.id, { options: q.options.map((o, i) => i === index ? e.target.value : o) })} placeholder={`Answer option ${index + 1}`} maxLength={180} /><button type="button" className="remove-option" onClick={() => removeOption(q, index)} aria-label="Remove option" disabled={q.options.length <= 2}><Trash2 size={14} /></button></div>)}</div><div className="question-card-foot"><button className="add-option" type="button" onClick={() => addOption(q)} disabled={q.options.length >= 4}><Plus size={14} /> Add option <span>{q.options.length}/4</span></button><label className="timer-select"><Clock3 size={15} /><span>Timer</span><select value={q.timeLimit} onChange={(e) => updateQuestion(q.id, { timeLimit: Number(e.target.value) })}>{[10, 15, 20, 30, 45, 60, 90, 120].map((time) => <option key={time} value={time}>{time}s</option>)}</select><ChevronDown className="select-chevron" size={13} /></label></div></article>)}{error && <p className="error-banner">{error}</p>}<button type="button" className="add-question-button" onClick={addQuestion}><CirclePlus size={17} /> Add another question</button><div className="builder-actions">{onCancel && <button type="button" className="quiet-button" onClick={onCancel}>Cancel</button>}<button type="submit" className="primary-button" disabled={disabled}>{submitLabel}<span aria-hidden="true">→</span></button></div></form>;
}
