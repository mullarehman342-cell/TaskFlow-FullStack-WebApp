import { type FormEvent, useState } from 'react';
import { apiRequest } from '../api.ts';
import type { User } from '../types.ts';

interface AuthViewProps {
  onAuthenticated: (user: User) => Promise<void>;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isRegister = mode === 'register';

  function switchMode() {
    setMode(isRegister ? 'login' : 'register');
    setMessage('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage('');
    setSubmitting(true);
    try {
      const payload = isRegister
        ? { name: name.trim(), email: email.trim(), password }
        : { email: email.trim(), password };
      const data = await apiRequest<{ user: User }>(isRegister ? '/api/register' : '/api/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setPassword('');
      await onAuthenticated(data.user);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="min-h-[calc(100vh-145px)] grid grid-cols-1 md:grid-cols-[1fr_400px] lg:grid-cols-[1fr_440px] items-center gap-8 lg:gap-[75px] py-9 px-0 md:py-5 md:px-1 lg:pt-[25px] lg:px-[45px] lg:pb-[65px]">
      <div className="mx-2 mb-1 md:m-0">
        <span className="text-[10px] tracking-[1.8px] font-extrabold text-brand-blue uppercase">
          YOUR PERSONAL WORKSPACE
        </span>
        <h1 className="text-[42px] md:text-[clamp(38px,5vw,59px)] leading-[1.08] tracking-[-2.2px] lg:tracking-[-2.8px] font-extrabold mt-3.5 mb-4 md:mt-5 md:mb-[18px]">
          Make room for
          <br />
          <span className="gradient-text">great work.</span>
        </h1>
        <p className="text-muted text-[13px] md:text-[15px] leading-[1.8] max-w-[450px] m-0">
          Keep your tasks organized, track your progress, and turn your plans into achievements.
        </p>
        <div className="hidden md:grid gap-[13px] mt-8 text-[#526079] text-[13px] font-semibold">
          <span>
            <span className="text-brand-blue mr-1.5">✓</span>Simple task management
          </span>
          <span>
            <span className="text-brand-blue mr-1.5">✓</span>Clear daily progress
          </span>
          <span>
            <span className="text-brand-blue mr-1.5">✓</span>Your own secure workspace
          </span>
        </div>
      </div>

      <div className="bg-white/93 border border-[#e2e8f4]/90 rounded-[27px] shadow-[var(--shadow-card)] py-[27px] px-[22px] md:py-[38px] md:px-[36px]">
        <div className="text-center mb-7">
          <div className="w-10 h-10 mx-auto mb-[15px] grid place-items-center rounded-[14px] bg-[#f0efff] text-brand-purple text-[20px]">
            ✦
          </div>
          <h2 className="text-[24px] font-extrabold m-0 mb-2 tracking-[-0.7px]">
            {isRegister ? 'Create your account' : 'Welcome back'}
          </h2>
          <p className="text-[12px] text-muted m-0">
            {isRegister ? 'Start organizing your work today.' : 'Sign in to continue to your workspace.'}
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          {isRegister && (
            <div className="mb-[17px]">
              <label htmlFor="name" className="block text-[11px] font-bold text-[#536079] mb-2">
                Full name
              </label>
              <input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                placeholder="Your name"
                required
                maxLength={80}
                className="w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
              />
            </div>
          )}

          <div className="mb-[17px]">
            <label htmlFor="email" className="block text-[11px] font-bold text-[#536079] mb-2">
              Email address
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              required
              maxLength={160}
              className="w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
            />
          </div>

          <div className="mb-[17px]">
            <label htmlFor="password" className="block text-[11px] font-bold text-[#536079] mb-2">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              placeholder="At least 8 characters"
              required
              minLength={8}
              className="w-full border border-line rounded-[12px] bg-[#fbfcff] py-[13px] px-[14px] text-[12px] text-ink outline-none transition focus:border-[#9ba8f7] focus:shadow-[0_0_0_3px_#edf0ff]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="gradient-bg w-full mt-[7px] border-0 rounded-[12px] text-white font-bold text-[12px] py-[13px] px-[17px] shadow-[var(--shadow-btn)] cursor-pointer transition hover:-translate-y-px hover:brightness-[1.04] disabled:opacity-65 disabled:cursor-not-allowed"
          >
            {submitting ? 'Please wait...' : isRegister ? 'Create account' : 'Sign in'}
            {!submitting && <span className="ml-2.5">→</span>}
          </button>
        </form>

        <p className="text-center text-[11px] text-muted mt-[23px] mb-0">
          {isRegister ? 'Already have an account? ' : 'New to TaskFlow? '}
          <button
            type="button"
            onClick={switchMode}
            className="border-0 bg-transparent text-brand-blue font-extrabold text-[11px] cursor-pointer hover:underline"
          >
            {isRegister ? 'Sign in' : 'Create an account'}
          </button>
        </p>

        <p className="min-h-4 text-[11px] text-[#d34e62] mt-2.5 mb-0 text-center" role="status">
          {message}
        </p>
      </div>
    </section>
  );
}
