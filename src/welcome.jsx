// Accueil du site SoBara : une entreprise crée son espace en une minute, ou un membre rejoint son équipe.
import React, { useEffect, useState } from 'react';
import { Buildings, QrCode, ArrowLeft, CheckCircle, GoogleLogo } from '@phosphor-icons/react';
import { BRAND, SAAS } from './brand.js';
// Démonstration de SoBara, à montrer avant l'inscription.
const DEMO_URL = 'https://sobara-demo.generalbtpafrique.workers.dev';
import { writeSync } from './sync.js';
import { InstallCard } from './install.jsx';

export function Welcome() {
  const [step, setStep] = useState('choice');
  const [form, setForm] = useState({ company: '', name: '', phone: '', pin: '', pin2: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  // Connexion Google proposée seulement si elle est configurée sur le serveur.
  const [google, setGoogle] = useState(false);
  useEffect(() => { fetch('/api/config').then((r) => r.json()).then((c) => setGoogle(!!c.google)).catch(() => {}); }, []);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(form.pin)) { setError('Le code doit avoir 4 chiffres.'); return; }
    if (form.pin !== form.pin2) { setError('Les deux codes sont différents.'); return; }
    setBusy(true);
    try {
      const res = await fetch('/api/companies', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company: form.company, name: form.name, phone: form.phone, email: form.email || '', pin: form.pin }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw Error(d.error || 'Inscription impossible pour le moment.');
      // Les données de l'entreprise vivent sur ce téléphone et partent toutes seules vers son espace en ligne.
      localStorage.setItem('gba-web-v3', JSON.stringify(d.workspace.data));
      writeSync({ enabled: true, revision: d.workspace.revision, syncedAt: d.workspace.data.updatedAt, companyId: d.user.companyId });
      localStorage.setItem('gba-device', d.deviceSecret);
      // Le code de secours n'est montré qu'une fois : il redonne l'accès si le téléphone est perdu.
      setCode(d.recoveryCode); setStep('code'); setBusy(false);
    } catch (x) { setError(x.message === 'Failed to fetch' ? 'Pas de connexion Internet. Réessayez.' : x.message); setBusy(false); }
  };
  // Nouveau téléphone : le code de secours noté à l'inscription redonne l'accès à la direction.
  const recover = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(form.pin)) { setError('Le code doit avoir 4 chiffres.'); return; }
    if (form.pin !== form.pin2) { setError('Les deux codes sont différents.'); return; }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/recover', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: form.recovery, pin: form.pin }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw Error(d.error || 'Récupération impossible pour le moment.');
      localStorage.setItem('gba-device', d.deviceSecret);
      setCode(d.recoveryCode); setStep('code'); setBusy(false);
    } catch (x) { setError(x.message === 'Failed to fetch' ? 'Pas de connexion Internet. Réessayez.' : x.message); setBusy(false); }
  };
  return <main className="demo-gate welcome">
    <img className="demo-logo" src={BRAND.logo} alt="" />
    <h1>SoBara</h1>
    <p className="demo-tagline">La gestion de chantier simple, pensée pour l’Afrique.</p>
    {step === 'choice' && <>
      <ul className="welcome-points">{['Caisses des chefs de chantier et dépenses du jour', 'Devis, factures, situations de travaux', 'Pointage, photos et besoins de matériel de l’équipe', 'Un lien pour que vos clients suivent leur chantier'].map((t) => <li key={t}><CheckCircle size={22} weight="fill" />{t}</li>)}</ul>
      <div className="demo-roles">
        <button type="button" onClick={() => setStep('signup')}><Buildings size={34} /><span><b>Créer l’espace de mon entreprise</b><small>{SAAS ? 'Essai gratuit jusqu’à 1 000 000 F de factures. Votre espace est ouvert après un appel de vérification.' : 'Gratuit pour commencer. Vous ajouterez votre logo et votre équipe ensuite.'}</small></span></button>
        <button type="button" onClick={() => setStep('join')}><QrCode size={34} /><span><b>Je fais partie d’une équipe</b><small>Chef de chantier, gestionnaire ou ouvrier : rejoignez votre entreprise.</small></span></button>
      </div>
      {google && <a className="secondary wide" href="/api/auth/google/start"><GoogleLogo size={22} /> J’ai déjà un compte : continuer avec Google</a>}
      {SAAS && <a className="secondary wide" href={DEMO_URL}>Voir la démonstration (sans inscription)</a>}
      <button type="button" className="text" onClick={() => { setError(''); setStep('recover'); }}>J’ai perdu l’accès à mon espace (code de secours)</button>
      <InstallCard />
    </>}
    {step === 'code' && <div className="welcome-box">
      <h2>Votre code de secours</h2>
      <p>Si vous perdez ce téléphone, ce code vous redonne l’accès à votre entreprise. <b>Notez-le sur papier</b> et gardez-le en lieu sûr : il ne sera plus affiché.</p>
      <span className="recovery-code">{code}</span>
      <label className="recovery-check"><input type="checkbox" checked={!!form.noted} onChange={(e) => set('noted', e.target.checked)} />J’ai noté mon code de secours</label>
      <button className="primary wide" type="button" disabled={!form.noted} onClick={() => location.replace('/')}>Continuer</button>
    </div>}
    {step === 'recover' && <form className="welcome-box member-form" onSubmit={recover}>
      <button type="button" className="member-back" onClick={() => setStep('choice')}><ArrowLeft size={20} /> Retour</button>
      <h2>Retrouver mon accès</h2>
      <p className="subtle">Réservé à la direction. Saisissez le code de secours noté à la création de votre espace, puis choisissez un nouveau code à 4 chiffres. Vos anciens téléphones seront déconnectés.</p>
      <label>Code de secours<input required autoCapitalize="characters" autoComplete="off" maxLength="20" value={form.recovery || ''} onChange={(e) => set('recovery', e.target.value)} placeholder="ABCD-EFGH-JKMN" /></label>
      <label>Nouveau code à 4 chiffres<input required inputMode="numeric" type="password" maxLength="4" value={form.pin} onChange={(e) => set('pin', e.target.value.replace(/\D/g, ''))} /></label>
      <label>Répétez le code<input required inputMode="numeric" type="password" maxLength="4" value={form.pin2} onChange={(e) => set('pin2', e.target.value.replace(/\D/g, ''))} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary wide" type="submit" disabled={busy}>{busy ? 'Vérification…' : 'Retrouver mon accès'}</button>
    </form>}
    {step === 'join' && <div className="welcome-box">
      <button type="button" className="member-back" onClick={() => setStep('choice')}><ArrowLeft size={20} /> Retour</button>
      <h2>Rejoindre mon équipe</h2>
      <p>Demandez à votre patron de vous inviter : dans SoBara, il ouvre <b>Paramètres → Équipe & accès</b>, crée votre compte et touche <b>« Inviter »</b>.</p>
      <p>Scannez ensuite le code QR qu’il vous montre avec l’appareil photo de ce téléphone, puis choisissez votre code à 4 chiffres.</p>
    </div>}
    {step === 'signup' && <form className="welcome-box member-form" onSubmit={submit}>
      <button type="button" className="member-back" onClick={() => setStep('choice')}><ArrowLeft size={20} /> Retour</button>
      <h2>Mon entreprise</h2>
      <label>Nom de l’entreprise<input required maxLength="80" value={form.company} onChange={(e) => set('company', e.target.value)} placeholder="Ex. : Bâtiments du Sahel SARL" /></label>
      <label>Votre nom<input required maxLength="80" value={form.name} onChange={(e) => set('name', e.target.value)} /></label>
      <label>Téléphone<input required type="tel" maxLength="30" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="Pour vous joindre lors de l’autorisation" /></label>
      {google && <label>Adresse Gmail (facultatif)<input type="email" maxLength="200" autoComplete="email" value={form.email || ''} onChange={(e) => set('email', e.target.value)} placeholder="Pour vous connecter avec Google" /></label>}
      <label>Choisissez un code à 4 chiffres<input required inputMode="numeric" type="password" maxLength="4" value={form.pin} onChange={(e) => set('pin', e.target.value.replace(/\D/g, ''))} /></label>
      <label>Répétez le code<input required inputMode="numeric" type="password" maxLength="4" value={form.pin2} onChange={(e) => set('pin2', e.target.value.replace(/\D/g, ''))} /></label>
      {SAAS && <p className="info">Après l’inscription, nous vous appelons au numéro indiqué pour ouvrir votre espace. L’essai est gratuit jusqu’à 1 000 000 F de factures émises.</p>}
      <p className="subtle">Ce code vous reconnecte si votre session expire. Notez-le. Vos données restent sur ce téléphone et sont copiées dans votre espace en ligne.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary wide" type="submit" disabled={busy}>{busy ? 'Création…' : 'Créer mon espace'}</button>
    </form>}
  </main>;
}
