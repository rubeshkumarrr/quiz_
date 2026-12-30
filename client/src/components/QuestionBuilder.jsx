import { useState } from 'react';
import { Check, ChevronDown, CirclePlus, Clock3, GripVertical, ImagePlus, Link2, LoaderCircle, Plus, Trash2, X } from 'lucide-react';
import { resolveImageUrl, uploadQuestionImage } from '../lib.js';

const colors = ['#8b5cf6', '#3478f6', '#ed9a37', '#e65379'];
const blankQuestion = (number) => ({ id: crypto.randomUUID(), prompt: '', imageUrl: '', options: ['', ''], correctIndex: 0, timeLimit: 30, number });

export default function QuestionBuilder({ initialQuestions, onSave, onCancel, submitLabel = 'Save quiz', disabled = false }) {
  const [questions, setQuestions] = useState(() => initialQuestions?.map((q, i) => ({ ...q, imageUrl: q.imageUrl || '', id: crypto.randomUUID(), number: i + 1 })) || [blankQuestion(1)]);
  const [uploadingId, setUploadingId] = useState(null);
  const [urlOpenId, setUrlOpenId] = useState(null);
  const [urlDraft, setUrlDraft] = useState('');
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
  async function handleImageUpload(q, event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setUploadingId(q.id);
    try {
      const imageUrl = await uploadQuestionImage(file);
      updateQuestion(q.id, { imageUrl });
      setUrlOpenId(null);
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploadingId(null);
    }
  }
  function toggleUrlBox(q) {
    setError('');
    if (urlOpenId === q.id) { setUrlOpenId(null); return; }
    setUrlDraft(q.imageUrl && /^https?:\/\//i.test(q.imageUrl) ? q.imageUrl : '');
    setUrlOpenId(q.id);
  }
  function applyImageUrl(q) {
    const trimmed = urlDraft.trim();
    if (!trimmed) { setError('Paste an image URL starting with https:// or http://.'); return; }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Invalid protocol');
    } catch {
      setError('Enter a valid image URL starting with https:// or http://.');
      return;
    }
    setError('');
    updateQuestion(q.id, { imageUrl: trimmed });
    setUrlOpenId(null);
    setUrlDraft('');
  }
  async function submit(event) {
    event.preventDefault(); setError('');
    if (uploadingId) { setError('Please wait for the image upload to finish.'); return; }
    if (questions.some((q) => !q.prompt.trim() || q.options.some((option) => !option.trim()))) { setError('Add a question and fill in every answer option.'); return; }
    await onSave(questions.map(({ prompt, imageUrl, options, correctIndex, timeLimit }) => ({
      prompt: prompt.trim(),
      imageUrl: imageUrl?.trim() || null,
      options: options.map((o) => o.trim()),
      correctIndex,
      timeLimit: Number(timeLimit),
    })));
  }

  return <form className="question-builder" onSubmit={submit}><div className="section-title-row"><div><span className="eyebrow">THE GOOD STUFF</span><h2>Your questions</h2></div><span className="question-count">{questions.length} {questions.length === 1 ? 'question' : 'questions'}</span></div>{questions.map((q, questionIndex) => <article className="question-card" key={q.id}><div className="question-card-head"><span className="question-number"><GripVertical size={15} /> QUESTION {String(questionIndex + 1).padStart(2, '0')}</span><button className="icon-button danger-hover" type="button" onClick={() => removeQuestion(q.id)} title="Delete question" aria-label="Delete question"><Trash2 size={16} /></button></div><label className="field-label">Question prompt<textarea className="text-input question-prompt" value={q.prompt} onChange={(e) => updateQuestion(q.id, { prompt: e.target.value })} placeholder="Ask something worth knowing…" maxLength={500} /></label>
  <div className="image-field">
    <div className="image-toolbar">
      <span className="field-label">Image <span className="optional">Optional</span></span>
      <div className="image-actions">
        <label className={`image-chip ${uploadingId === q.id ? 'is-busy' : ''}`}>
          {uploadingId === q.id ? <LoaderCircle size={13} className="spin" /> : <ImagePlus size={13} />}
          <span>{uploadingId === q.id ? 'Uploading…' : q.imageUrl ? 'Replace image' : 'Upload image'}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden disabled={uploadingId === q.id || disabled} onChange={(e) => handleImageUpload(q, e)} />
        </label>
        <button type="button" className="image-chip" onClick={() => toggleUrlBox(q)} disabled={disabled}>
          <Link2 size={13} />
          <span>Image URL</span>
        </button>
      </div>
    </div>
    {urlOpenId === q.id && (
      <div className="image-url-row">
        <input className="text-input" type="url" value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} placeholder="https://example.com/image.jpg" maxLength={1000} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyImageUrl(q); } }} />
        <button type="button" className="quiet-button compact" onClick={() => applyImageUrl(q)}>Add</button>
        <button type="button" className="icon-button" onClick={() => setUrlOpenId(null)} aria-label="Close image URL input"><X size={14} /></button>
      </div>
    )}
    {q.imageUrl && (
      <div className="image-preview-box">
        <img src={resolveImageUrl(q.imageUrl)} alt={`Question ${questionIndex + 1} attachment`} />
        <button type="button" className="image-remove-button" onClick={() => updateQuestion(q.id, { imageUrl: '' })} aria-label="Remove image" title="Remove image"><X size={14} /></button>
      </div>
    )}
  </div>
  <div className="option-label-row"><span className="field-label">Answer options</span><span className="helper-text"><Check size={12} /> Tap the correct answer</span></div><div className="builder-options">{q.options.map((option, index) => <div className={`builder-option ${q.correctIndex === index ? 'is-correct' : ''}`} key={index}><button type="button" className="correct-toggle" onClick={() => updateQuestion(q.id, { correctIndex: index })} aria-label={`Mark answer ${String.fromCharCode(65 + index)} as correct`} style={{ '--answer-color': colors[index] }}><span>{String.fromCharCode(65 + index)}</span>{q.correctIndex === index && <Check size={13} />}</button><input className="option-input" value={option} onChange={(e) => updateQuestion(q.id, { options: q.options.map((o, i) => i === index ? e.target.value : o) })} placeholder={`Answer option ${index + 1}`} maxLength={180} /><button type="button" className="remove-option" onClick={() => removeOption(q, index)} aria-label="Remove option" disabled={q.options.length <= 2}><Trash2 size={14} /></button></div>)}</div><div className="question-card-foot"><button className="add-option" type="button" onClick={() => addOption(q)} disabled={q.options.length >= 4}><Plus size={14} /> Add option <span>{q.options.length}/4</span></button><label className="timer-select"><Clock3 size={15} /><span>Timer</span><select value={q.timeLimit} onChange={(e) => updateQuestion(q.id, { timeLimit: Number(e.target.value) })}>{[10, 15, 20, 30, 45, 60, 90, 120].map((time) => <option key={time} value={time}>{time}s</option>)}</select><ChevronDown className="select-chevron" size={13} /></label></div></article>)}{error && <p className="error-banner">{error}</p>}<button type="button" className="add-question-button" onClick={addQuestion}><CirclePlus size={17} /> Add another question</button><div className="builder-actions">{onCancel && <button type="button" className="quiet-button" onClick={onCancel}>Cancel</button>}<button type="submit" className="primary-button" disabled={disabled || Boolean(uploadingId)}>{submitLabel}<span aria-hidden="true">→</span></button></div></form>;
}
