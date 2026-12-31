import { useEffect } from 'react';
import type { Task } from '../types.ts';

interface DeleteConfirmModalProps {
  task: Task | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function DeleteConfirmModal({
  task,
  deleting,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  useEffect(() => {
    if (!task) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [task, onCancel]);

  if (!task) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#17213a]/44 backdrop-blur-[3px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !deleting) onCancel();
      }}
    >
      <div className="bg-white rounded-[23px] w-full max-w-[380px] p-6 shadow-[0_25px_90px_rgba(23,33,58,0.25)]">
        <span className="text-[10px] tracking-[1.8px] font-extrabold text-[#d45a66]">
          CONFIRM DELETE
        </span>
        <h2 id="delete-dialog-title" className="text-[19px] font-extrabold mt-2 mb-2 text-ink">
          Delete this task?
        </h2>
        <p className="text-[12px] text-muted leading-relaxed m-0 mb-5 break-words">
          <strong className="text-ink">{task.title}</strong> will be permanently removed from your workspace.
        </p>
        <div className="flex justify-end gap-2.5">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="border border-line bg-white rounded-[12px] py-2.5 px-4 text-[#69758c] text-[12px] font-bold cursor-pointer hover:bg-[#f6f8fd] disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void onConfirm()}
            className="border-0 bg-[#d45a66] rounded-[12px] py-2.5 px-4 text-white text-[12px] font-bold cursor-pointer hover:brightness-105 disabled:opacity-60"
          >
            {deleting ? 'Deleting...' : 'Delete task'}
          </button>
        </div>
      </div>
    </div>
  );
}
