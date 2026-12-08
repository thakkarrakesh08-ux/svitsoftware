import { useState } from 'react';
import { GraduationCap, Languages, LockKeyhole } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { getConfigError } from '../lib/supabase';

export default function SignIn() {
  const { t, i18n } = useTranslation();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try { await signIn(email, password); }
    catch (err) { setError(err.message || 'Unable to sign in'); }
    finally { setBusy(false); }
  }

  return <main className="auth-shell">
    <section className="auth-card">
      <div className="brand-mark"><GraduationCap size={30}/></div>
      <p className="eyebrow">COLLEGE MANAGEMENT PLATFORM</p>
      <h1>{t('signIn')}</h1>
      <p className="muted">{t('subtitle')}</p>
      {getConfigError() && <div className="notice warning"><strong>{t('setupRequired')}</strong><br/>{t('setupText')}</div>}
      <form onSubmit={submit} className="form-stack">
        <label>{t('email')}<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@college.edu"/></label>
        <label>{t('password')}<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••"/></label>
        {error && <div className="notice error">{error}</div>}
        <button className="primary-button" disabled={busy || !!getConfigError()}><LockKeyhole size={17}/>{busy ? t('signingIn') : t('signInButton')}</button>
      </form>
      <button className="language-button" onClick={() => { const next = i18n.language === 'en' ? 'gu' : 'en'; i18n.changeLanguage(next); localStorage.setItem('edutrack-language', next); }}><Languages size={16}/>{i18n.language === 'en' ? 'ગુજરાતી' : 'English'}</button>
    </section>
  </main>;
}
