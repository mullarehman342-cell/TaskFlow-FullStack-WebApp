import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from './api.ts';
import { AuthView } from './components/AuthView.tsx';
import { DeleteConfirmModal } from './components/DeleteConfirmModal.tsx';
import { TaskModal } from './components/TaskModal.tsx';
import type { Task, TaskPriority, TaskStats, TaskStatus, User } from './types.ts';

const EMPTY_STATS: TaskStats = {
  total: 0,
  pending: 0,
  in_progress: 0,
  completed: 0,
};

function priorityPillClasses(priority: TaskPriority): string {
  switch (priority) {
    case 'High':
      return 'bg-[#fff0f0] text-[#d45a66]';
    case 'Medium':
      return 'bg-[#fff6e8] text-[#b98230]';
    case 'Low':
      return 'bg-[#edf8f3] text-[#388d6d]';
  }
}

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stats, setStats] = useState<TaskStats>(EMPTY_STATS);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | TaskStatus>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  const refreshWorkspace = useCallback(async () => {
    const [taskData, statData] = await Promise.all([
      apiRequest<{ tasks: Task[] }>('/api/tasks'),
      apiRequest<TaskStats>('/api/stats'),
    ]);
    setTasks(taskData.tasks);
    setStats(statData);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await apiRequest<{ authenticated: boolean; user: User | null }>('/api/me');
        if (!active) return;
        if (me.authenticated && me.user) {
          setUser(me.user);
          await refreshWorkspace();
        }
      } catch (err) {
        if (active) {
          setErrorBanner(err instanceof Error ? err.message : 'Unable to connect to TaskFlow.');
        }
      } finally {
        if (active) setInitializing(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshWorkspace]);

  const handleAuthenticated = useCallback(
    async (authedUser: User) => {
      setErrorBanner('');
      setUser(authedUser);
      await refreshWorkspace();
    },
    [refreshWorkspace]
  );

  async function handleLogout() {
    setErrorBanner('');
    try {
      await apiRequest('/api/logout', { method: 'POST' });
      setUser(null);
      setTasks([]);
      setStats(EMPTY_STATS);
      setSearch('');
      setStatusFilter('All');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to log out.');
    }
  }

  async function handleToggleComplete(task: Task) {
    setErrorBanner('');
    try {
      const nextStatus: TaskStatus = task.status === 'Completed' ? 'Pending' : 'Completed';
      await apiRequest(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await refreshWorkspace();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update task.');
    }
  }

  async function handleConfirmDelete() {
    if (!taskToDelete) return;
    setErrorBanner('');
    setDeleting(true);
    try {
      await apiRequest(`/api/tasks/${taskToDelete.id}`, { method: 'DELETE' });
      setTaskToDelete(null);
      await refreshWorkspace();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to delete task.');
    } finally {
      setDeleting(false);
    }
  }

  function openNewTask() {
    setEditingTask(null);
    setModalOpen(true);
  }

  function openEditTask(task: Task) {
    setEditingTask(task);
    setModalOpen(true);
  }

  const visibleTasks = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (!query) return true;
      return `${t.title} ${t.description}`.toLowerCase().includes(query);
    });
  }, [tasks, search, statusFilter]);

  return (
    <div className="relative min-h-screen overflow-x-clip">
      <div className="ambient-blob-one fixed w-[460px] h-[460px] -right-[170px] -top-[190px] rounded-full blur-[2px] opacity-55 -z-10 pointer-events-none" />
      <div className="ambient-blob-two fixed w-[420px] h-[420px] -left-[210px] -bottom-[230px] rounded-full blur-[2px] opacity-55 -z-10 pointer-events-none" />

      <main className="w-[min(1120px,calc(100%-28px))] sm:w-[min(1120px,calc(100%-42px))] mx-auto">
        <header className="h-[68px] sm:h-[86px] flex items-center justify-between">
          <a
            href="#top"
            onClick={(e) => e.preventDefault()}
            className="flex items-center gap-[11px] text-ink text-[20px] font-extrabold no-underline tracking-[-0.7px]"
          >
            <span className="brand-mark-bg w-[35px] h-[35px] rounded-[12px] grid place-items-center text-white text-[19px]">
              T
            </span>
            <span>TaskFlow</span>
          </a>
          <span className="text-[10px] sm:text-[12px] text-muted font-semibold">
            Plan clearly. Do confidently.
          </span>
        </header>

        {errorBanner && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-[14px] border border-[#f5cfd3] bg-[#fff5f6] px-4 py-3 text-[12px] font-medium text-[#c03d4e]"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner('')}
              className="border-0 bg-transparent text-[#c03d4e] font-bold cursor-pointer px-1"
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        {initializing ? (
          <div className="min-h-[calc(100vh-200px)] grid place-items-center text-[13px] text-muted font-medium">
            Loading your workspace…
          </div>
        ) : !user ? (
          <AuthView onAuthenticated={handleAuthenticated} />
        ) : (
          <section>
            <div className="flex justify-between items-start sm:items-center pt-[25px] px-0.5 pb-5 sm:pt-[38px] sm:px-1 sm:pb-[25px] gap-4">
              <div>
                <span className="text-[10px] tracking-[1.8px] font-extrabold text-brand-blue">
                  YOUR OVERVIEW
                </span>
                <h1 className="text-[27px] sm:text-[37px] font-extrabold leading-[1.08] tracking-[-1.2px] sm:tracking-[-2.2px] my-2.5">
                  Good to see you, <span className="gradient-text">{user.name || 'there'}</span>.
                </h1>
                <p className="text-muted text-[11px] sm:text-[15px] m-0">
                  Here’s what’s happening with your tasks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="shrink-0 border border-line bg-white rounded-[12px] py-[9px] px-[11px] sm:py-[11px] sm:px-[15px] text-[#69758c] text-[10px] sm:text-[11px] font-bold cursor-pointer hover:bg-[#fbfcff]"
              >
                ↗ Log out
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-[9px] sm:gap-[15px] mb-5">
              <article className="p-[15px] sm:py-5 sm:px-[22px] rounded-[20px] bg-white border border-line shadow-[var(--shadow-stat)]">
                <span className="block text-muted text-[11px]">Total tasks</span>
                <strong className="block text-[25px] sm:text-[30px] font-extrabold mt-2 mb-[3px] tracking-[-1px]">
                  {stats.total}
                </strong>
                <small className="block text-muted text-[11px]">All your tasks</small>
              </article>
              <article className="p-[15px] sm:py-5 sm:px-[22px] rounded-[20px] bg-white border border-line shadow-[var(--shadow-stat)]">
                <span className="block text-muted text-[11px]">Pending</span>
                <strong className="block text-[25px] sm:text-[30px] font-extrabold mt-2 mb-[3px] tracking-[-1px]">
                  {stats.pending}
                </strong>
                <small className="block text-muted text-[11px]">Waiting to start</small>
              </article>
              <article className="p-[15px] sm:py-5 sm:px-[22px] rounded-[20px] bg-white border border-line shadow-[var(--shadow-stat)]">
                <span className="block text-muted text-[11px]">In progress</span>
                <strong className="block text-[25px] sm:text-[30px] font-extrabold mt-2 mb-[3px] tracking-[-1px]">
                  {stats.in_progress}
                </strong>
                <small className="block text-muted text-[11px]">Currently working</small>
              </article>
              <article className="p-[15px] sm:py-5 sm:px-[22px] rounded-[20px] bg-white border border-line shadow-[var(--shadow-stat)]">
                <span className="block text-muted text-[11px]">Completed</span>
                <strong className="block text-[25px] sm:text-[30px] font-extrabold mt-2 mb-[3px] tracking-[-1px]">
                  {stats.completed}
                </strong>
                <small className="block text-muted text-[11px]">Nicely done</small>
              </article>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[1fr_250px] gap-[18px]">
              <section className="bg-white/93 border border-[#e2e8f4]/90 rounded-[20px] sm:rounded-[27px] shadow-[var(--shadow-card)] p-4 sm:p-6">
                <div className="flex justify-between items-start sm:items-center gap-2.5">
                  <div>
                    <h2 className="text-[17px] sm:text-[19px] font-extrabold m-0 mb-1.5">
                      Your tasks
                    </h2>
                    <p className="text-[12px] text-muted m-0">Keep every next step in sight.</p>
                  </div>
                  <button
                    type="button"
                    onClick={openNewTask}
                    className="gradient-bg shrink-0 border-0 rounded-[12px] text-white font-bold text-[10px] sm:text-[12px] py-[11px] px-3 sm:py-[13px] sm:px-[17px] shadow-[var(--shadow-btn)] cursor-pointer transition hover:-translate-y-px hover:brightness-[1.04]"
                  >
                    ＋ New task
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 mt-[22px] mb-[15px]">
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="⌕  Search tasks..."
                    aria-label="Search tasks"
                    className="flex-1 w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
                  />
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'All' | TaskStatus)}
                    aria-label="Filter by status"
                    className="w-full sm:w-[160px] border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
                  >
                    <option value="All">All statuses</option>
                    <option value="Pending">Pending</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>

                <div className="grid gap-2.5">
                  {visibleTasks.length === 0 ? (
                    <div className="text-center py-[38px] px-3 text-[#8993a7] text-[12px]">
                      No tasks found. Add a task to get started.
                    </div>
                  ) : (
                    visibleTasks.map((task) => {
                      const isDone = task.status === 'Completed';
                      return (
                        <article
                          key={task.id}
                          className="flex items-center gap-2 sm:gap-3 border border-[#edf0f6] rounded-[16px] p-[11px] sm:p-[14px] bg-white"
                        >
                          <button
                            type="button"
                            onClick={() => void handleToggleComplete(task)}
                            aria-label="Toggle completion"
                            className={`w-[19px] h-[19px] rounded-[7px] shrink-0 grid place-items-center text-[11px] font-bold cursor-pointer transition ${
                              isDone
                                ? 'bg-[#6b78e9] border-[1.5px] border-[#6b78e9] text-white'
                                : 'bg-white border-[1.5px] border-[#cbd3e5] text-white hover:border-[#6b78e9]'
                            }`}
                          >
                            {isDone ? '✓' : ''}
                          </button>

                          <div className="flex-1 min-w-0">
                            <strong
                              className={`block text-[12px] font-bold break-words ${
                                isDone ? 'line-through text-muted' : 'text-ink'
                              }`}
                            >
                              {task.title}
                            </strong>
                            {task.description && (
                              <p className="text-[10px] text-muted mt-[5px] mb-0 break-words">
                                {task.description}
                              </p>
                            )}
                            <div className="flex items-center gap-1.5 flex-wrap mt-[7px]">
                              <span
                                className={`rounded-[20px] py-1 px-2 text-[9px] font-bold ${priorityPillClasses(
                                  task.priority
                                )}`}
                              >
                                {task.priority} priority
                              </span>
                              <span
                                className={`rounded-[20px] py-1 px-2 text-[9px] font-bold ${
                                  isDone
                                    ? 'bg-[#edf8f3] text-[#388d6d]'
                                    : 'bg-[#f0f2f8] text-[#6e7890]'
                                }`}
                              >
                                {task.status}
                              </span>
                              {task.due_date && (
                                <span className="rounded-[20px] py-1 px-2 text-[9px] font-bold bg-[#f0f2f8] text-[#6e7890]">
                                  Due {task.due_date}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-[5px]">
                            <button
                              type="button"
                              onClick={() => openEditTask(task)}
                              aria-label="Edit task"
                              className="border-0 bg-[#f6f7fb] rounded-[9px] w-[30px] h-[30px] text-[#74809a] cursor-pointer hover:bg-[#ebeff8] hover:text-ink"
                            >
                              ✎
                            </button>
                            <button
                              type="button"
                              onClick={() => setTaskToDelete(task)}
                              aria-label="Delete task"
                              className="border-0 bg-[#f6f7fb] rounded-[9px] w-[30px] h-[30px] text-[#74809a] cursor-pointer hover:bg-[#fff0f0] hover:text-[#d45a66]"
                            >
                              ⌫
                            </button>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>

              <aside className="hidden lg:block side-panel-bg border border-[#e2e8f4]/90 rounded-[27px] shadow-[var(--shadow-card)] p-6 self-start">
                <div className="w-10 h-10 rounded-[14px] bg-[#eeedff] text-brand-purple grid place-items-center text-[20px]">
                  ✧
                </div>
                <h3 className="text-[16px] font-extrabold mt-[17px] mb-2">Small steps add up.</h3>
                <p className="text-[11px] leading-[1.7] text-muted m-0">
                  Choose one important task, give it your focus, and keep moving forward.
                </p>
                <div className="h-px bg-line my-[22px]" />
                <span className="text-[9px] tracking-[1.5px] text-brand-blue font-extrabold">
                  TASKFLOW TIP
                </span>
                <p className="text-[11px] leading-[1.7] font-semibold text-[#59657c] mt-2 mb-0">
                  Break large goals into smaller, clear actions.
                </p>
              </aside>
            </div>
          </section>
        )}

        <footer className="text-center pt-[18px] pb-[25px] text-[#9aa3b5] text-[10px]">
          TaskFlow <span className="px-[5px]">·</span> Built to help you focus on what matters.
        </footer>
      </main>

      <TaskModal
        open={modalOpen}
        task={editingTask}
        onClose={() => setModalOpen(false)}
        onSaved={refreshWorkspace}
      />

      <DeleteConfirmModal
        task={taskToDelete}
        deleting={deleting}
        onCancel={() => setTaskToDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
