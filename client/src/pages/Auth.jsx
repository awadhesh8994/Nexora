import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Hash, MessageSquare, Zap, ShieldCheck, Loader2, MailCheck } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useAuth } from '../store/auth';
import { Logo } from '../components/ui';

const pw = z.string().min(8, 'Use at least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a number');

/** The one expressive moment in the app: nodes orbiting a sphere. */
function Orbit() {
  const nodes = [
    { r: 92, size: 10, dur: 22, color: '#5eead4', delay: 0 },
    { r: 138, size: 8, dur: 34, color: '#f5b84b', delay: -9 },
    { r: 184, size: 12, dur: 46, color: '#a5b4fc', delay: -20 },
    { r: 184, size: 7, dur: 46, color: '#fda4af', delay: -33 },
  ];
  return (
    <div className="relative mx-auto h-[400px] w-[400px] max-w-full" aria-hidden>
      {[92, 138, 184].map((r) => (
        <div key={r} className="absolute left-1/2 top-1/2 rounded-full border border-line" style={{ width: r * 2, height: r * 2, margin: -r }} />
      ))}
      <div className="absolute left-1/2 top-1/2 -ml-12 -mt-12 h-24 w-24 rounded-full bg-brand/90 shadow-[0_0_90px_20px_rgba(94,234,212,.25)]" style={{ animation: 'pulse-ring 4s ease-in-out infinite' }} />
      <div className="absolute left-1/2 top-1/2 -ml-6 -mt-6 flex h-12 w-12 items-center justify-center rounded-full bg-bg"><Logo size={34} /></div>
      {nodes.map((n, i) => (
        <div key={i} className="absolute left-1/2 top-1/2" style={{ width: 0, height: 0, animation: `orbit ${n.dur}s linear infinite`, animationDelay: `${n.delay}s` }}>
          <span className="absolute rounded-full" style={{ width: n.size, height: n.size, background: n.color, left: n.r - n.size / 2, top: -n.size / 2, boxShadow: `0 0 16px ${n.color}` }} />
        </div>
      ))}
    </div>
  );
}

function Shell({ title, subtitle, children, footer }) {
  const points = [
    [Hash, 'Channels for every team and topic'],
    [MessageSquare, 'Direct messages, threads and reactions'],
    [Zap, 'Instant delivery with live presence'],
    [ShieldCheck, 'Role-based access, private by default'],
  ];
  return (
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-line bg-panel p-12 lg:flex">
        <div className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight"><Logo size={30} /> ConnectSphere</div>
        <div>
          <Orbit />
          <h2 className="mx-auto mt-4 max-w-md text-center text-3xl font-extrabold leading-tight tracking-tight">Where your team's conversations stay in orbit.</h2>
        </div>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-3 text-[13.5px] text-mute">
          {points.map(([Icon, text]) => (
            <li key={text} className="flex items-start gap-2.5"><Icon size={16} className="mt-0.5 shrink-0 text-brand" />{text}</li>
          ))}
        </ul>
      </aside>
      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 text-lg font-extrabold lg:hidden"><Logo size={28} /> ConnectSphere</div>
          <h1 className="text-[26px] font-extrabold tracking-tight">{title}</h1>
          <p className="mb-7 mt-1.5 text-mute">{subtitle}</p>
          {children}
          <div className="mt-6 text-center text-[13.5px] text-mute">{footer}</div>
        </div>
      </main>
    </div>
  );
}

const Field = ({ label, error, children }) => (
  <div>
    <label className="label">{label}</label>
    {children}
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>
);

const Submit = ({ busy, children }) => (
  <button className="btn btn-primary w-full py-2.5" disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />}{children}</button>
);

function useAuthSubmit(path, schema) {
  const [error, setError] = useState('');
  const setAuth = useAuth((s) => s.setAuth);
  const form = useForm({ resolver: zodResolver(schema) });
  const onSubmit = form.handleSubmit(async (values) => {
    setError('');
    try {
      const { data } = await api.post(path, values);
      setAuth(data.user, data.accessToken);
    } catch (e) { setError(errMsg(e)); }
  });
  return { form, onSubmit, error };
}

const ErrorBox = ({ children }) => children ? <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[13.5px] text-danger" role="alert">{children}</div> : null;

export function Login() {
  const { form: { register, formState: { errors, isSubmitting } }, onSubmit, error } = useAuthSubmit('/auth/login', z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Enter your password') }));
  return (
    <Shell title="Welcome back" subtitle="Sign in to continue to your workspaces." footer={<>New here? <Link to="/register" className="font-semibold text-brand hover:underline">Create an account</Link></>}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <ErrorBox>{error}</ErrorBox>
        <Field label="Email" error={errors.email?.message}><input className="input" type="email" autoComplete="email" autoFocus placeholder="you@company.com" {...register('email')} /></Field>
        <Field label="Password" error={errors.password?.message}><input className="input" type="password" autoComplete="current-password" placeholder="Your password" {...register('password')} /></Field>
        <div className="text-right text-[13px]"><Link to="/forgot-password" className="text-mute hover:text-ink">Forgot password?</Link></div>
        <Submit busy={isSubmitting}>Sign in</Submit>
      </form>
    </Shell>
  );
}

export function Register() {
  const { form: { register, formState: { errors, isSubmitting } }, onSubmit, error } = useAuthSubmit('/auth/register', z.object({ name: z.string().trim().min(2, 'Enter your name'), email: z.string().email('Enter a valid email'), password: pw }));
  return (
    <Shell title="Create your account" subtitle="Start a workspace or join your team in under a minute." footer={<>Already have an account? <Link to="/login" className="font-semibold text-brand hover:underline">Sign in</Link></>}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <ErrorBox>{error}</ErrorBox>
        <Field label="Full name" error={errors.name?.message}><input className="input" autoComplete="name" autoFocus placeholder="Alex Morgan" {...register('name')} /></Field>
        <Field label="Work email" error={errors.email?.message}><input className="input" type="email" autoComplete="email" placeholder="you@company.com" {...register('email')} /></Field>
        <Field label="Password" error={errors.password?.message}><input className="input" type="password" autoComplete="new-password" placeholder="8+ characters, with a number" {...register('password')} /></Field>
        <Submit busy={isSubmitting}>Create account</Submit>
      </form>
    </Shell>
  );
}

export function Forgot() {
  const [sent, setSent] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(z.object({ email: z.string().email('Enter a valid email') })) });
  const [error, setError] = useState('');
  const submit = handleSubmit(async (v) => { try { await api.post('/auth/forgot-password', v); setSent(true); } catch (e) { setError(errMsg(e)); } });
  return (
    <Shell title="Reset your password" subtitle="We will email you a link that works for one hour." footer={<Link to="/login" className="font-semibold text-brand hover:underline">Back to sign in</Link>}>
      {sent ? (
        <div className="flex items-start gap-3 rounded-xl border border-line bg-surface p-4"><MailCheck className="mt-0.5 shrink-0 text-brand" size={20} /><p>If that email has an account, a reset link is on its way. Check your inbox.</p></div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorBox>{error}</ErrorBox>
          <Field label="Email" error={errors.email?.message}><input className="input" type="email" autoFocus placeholder="you@company.com" {...register('email')} /></Field>
          <Submit busy={isSubmitting}>Send reset link</Submit>
        </form>
      )}
    </Shell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(z.object({ password: pw })) });
  const submit = handleSubmit(async (v) => {
    try { await api.post('/auth/reset-password', { token: params.get('token'), password: v.password }); navigate('/login'); }
    catch (e) { setError(errMsg(e)); }
  });
  return (
    <Shell title="Choose a new password" subtitle="You will be signed out on all devices." footer={<Link to="/login" className="font-semibold text-brand hover:underline">Back to sign in</Link>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ErrorBox>{error}</ErrorBox>
        <Field label="New password" error={errors.password?.message}><input className="input" type="password" autoComplete="new-password" autoFocus {...register('password')} /></Field>
        <Submit busy={isSubmitting}>Update password</Submit>
      </form>
    </Shell>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const [state, setState] = useState({ loading: true, message: '' });
  useEffect(() => {
    api.post('/auth/verify-email', { token: params.get('token') })
      .then((r) => setState({ loading: false, ok: true, message: r.data.message }))
      .catch((e) => setState({ loading: false, ok: false, message: errMsg(e) }));
  }, [params]);
  return (
    <Shell title={state.loading ? 'Verifying…' : state.ok ? 'Email verified' : 'Could not verify'} subtitle={state.message} footer={<Link to="/" className="font-semibold text-brand hover:underline">Continue to ConnectSphere</Link>}><div /></Shell>
  );
}
