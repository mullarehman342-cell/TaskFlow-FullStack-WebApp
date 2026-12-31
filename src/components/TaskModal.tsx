import { type FormEvent, useEffect, useState } from 'react';
import { apiRequest } from '../api.ts';
import type { Task, TaskPriority, TaskStatus } from '../types.ts';

interface TaskModalProps {
  open: boolean;
  task: Task | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function TaskModal({ open, task, onClose, onSaved }: TaskModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('Medium');
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState<TaskStatus>('Pending');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(task?.title ?? '');
    setDescription(task?.description ?? '');
    setPriority(task?.priority ?? 'Medium');
    setDueDate(task?.due_date ?? '');
    setStatus(task?.status ?? 'Pending');
    setMessage('');
  }, [open, task]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage('');
    setSaving(true);

    const payload: Record<string, string | null> = {
      title: title.trim(),
      description: description.trim(),
      priority,
      due_date: dueDate || null,
    };
    if (task) {
      payload.status = status;
    }

    try {
      await apiRequest(task ? `/api/tasks/${task.id}` : '/api/tasks', {
        method: task ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      await onSaved();
      onClose();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to save task.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#17213a]/44 backdrop-blur-[3px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-[23px] w-full max-w-[460px] shadow-[0_25px_90px_rgba(23,33,58,0.25)]">
        <form onSubmit={handleSubmit} className="p-[22px] sm:p-[27px]">
          <div className="flex justify-between items-center mb-[22px]">
            <div>
              <span className="text-[10px] tracking-[1.8px] font-extrabold text-brand-blue">
                TASK DETAILS
              </span>
              <h2 id="dialog-title" className="text-[22px] font-extrabold mt-[7px] mb-0">
                {task ? 'Edit task' : 'Create a task'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="border border-line bg-white rounded-[12px] py-1 px-[11px] text-[20px] text-[#69758c] font-bold cursor-pointer hover:bg-[#f6f8fd]"
            >
              ×
            </button>
          </div>

          <label htmlFor="task-title" className="block text-[11px] font-bold text-[#536079] mb-2">
            Task title
          </label>
          <input
            id="task-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            required
            autoFocus
            placeholder="What needs to get done?"
            className="w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none mb-4 transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
          />

          <label htmlFor="task-description" className="block text-[11px] font-bold text-[#536079] mb-2">
            Description
          </label>
          <textarea
            id="task-description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
            placeholder="Add a few details (optional)"
            className="w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none mb-4 resize-y transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-[13px]">
            <div>
              <label htmlFor="task-priority" className="block text-[11px] font-bold text-[#536079] mb-2">
                Priority
              </label>
              <select
                id="task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none mb-4 transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
              </select>
            </div>
            <div>
              <label htmlFor="task-due" className="block text-[11px] font-bold text-[#536079] mb-2">
                Due date
              </label>
              <input
                id="task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none mb-4 transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
              />
            </div>
          </div>

          {task && (
            <div>
              <label htmlFor="task-status" className="block text-[11px] font-bold text-[#536079] mb-2">
                Status
              </label>
              <select
                id="task-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none mb-4 transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
              >
                <option value="Pending">Pending</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
          )}

          <p className="min-h-4 text-[11px] text-[#d34e62] mt-1 mb-2" role="status">
            {message}
          </p>

          <button
            type="submit"
            disabled={saving}
            className="gradient-bg w-full mt-[7px] border-0 rounded-[12px] text-white font-bold text-[12px] py-[13px] px-[17px] shadow-[var(--shadow-btn)] cursor-pointer transition hover:-translate-y-px hover:brightness-[1.04] disabled:opacity-65 disabled:cursor-not-allowed"
          >
            {saving ? 'Saving...' : 'Save task'}
            {!saving && <span className="ml-2.5">→</span>}
          </button>
        </form>
      </div>
    </div>
  );
}
