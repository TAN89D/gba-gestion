// Abonnement SoBara vu par l'entreprise : attente d'autorisation, essai gratuit, lecture seule, blocage.
// Le serveur décide (route /api/me) ; ici on l'affiche clairement. Sans réseau ou sans connexion,
// rien n'est bloqué : les données restent utilisables sur le téléphone.
import React, { useEffect, useState } from 'react';
import { Clock, LockKey, Warning, ArrowsClockwise, SignOut } from '@phosphor-icons/react';
import { BRAND, SAAS } from './brand.js';

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR') + ' F';
const fmtDay = (d) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

async function readAccess() {
  try {
    const res = await fetch('/api/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const d = await res.json();
    return d.user?.access ? { ...d.user.access, pay: d.pay || {} } : null;
  } catch { return null; }
}

function PayInfo({ pay }) {
  return <div className="access-pay">
    {pay?.price && <p><b>Abonnement : {pay.price}</b></p>}
    <p>{pay?.how || 'Contactez SoBara pour régler votre abonnement. Dès réception du paiement, votre accès est rouvert.'}</p>
  </div>;
}

async function logout() {
  try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch { /* sans réseau */ }
  location.reload();
}

function FullScreen({ Icon, title, children, onCheck, busy }) {
  return <main className="demo-gate welcome access-screen">
    <img className="demo-logo" src={BRAND.logo} alt="" />
    <h1>{BRAND.name}</h1>
    <div className="welcome-box">
      <h2><Icon size={28} /> {title}</h2>
      {children}
      <button className="primary wide" type="button" disabled={busy} onClick={onCheck}><ArrowsClockwise /> {busy ? 'Vérification…' : 'Vérifier à nouveau'}</button>
      <button className="text" type="button" onClick={logout}><SignOut /> Se déconnecter</button>
    </div>
  </main>;
}

export function AccessGate({ children }) {
  const [access, setAccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = async () => { setBusy(true); setAccess(await readAccess()); setBusy(false); };
  useEffect(() => {
    if (!SAAS) return undefined;
    check();
    const timer = setInterval(check, 10 * 60 * 1000);
    const onFocus = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onFocus); };
  }, []);
  if (!SAAS || !access) return children;
  if (access.state === 'pending') return <FullScreen Icon={Clock} title="En attente d’autorisation" onCheck={check} busy={busy}>
    <p>Votre espace est bien créé. L’équipe SoBara vérifie votre entreprise avant de l’ouvrir : vous serez prévenu par téléphone.</p>
    <p className="subtle">Ensuite, vous pourrez tout essayer gratuitement jusqu’à {fmt(access.limit)} de factures.</p>
  </FullScreen>;
  if (access.state === 'locked') return <FullScreen Icon={LockKey} title="Accès suspendu" onCheck={check} busy={busy}>
    <p>{access.paidUntil ? `Votre abonnement a pris fin le ${fmtDay(access.paidUntil)}.` : `Votre essai gratuit est terminé : vous avez facturé ${fmt(access.billed)} (limite de l’essai : ${fmt(access.limit)}).`} Le délai de grâce de 7 jours est passé.</p>
    <p><b>Vos données sont conservées</b> : tout revient dès le paiement.</p>
    <PayInfo pay={access.pay} />
  </FullScreen>;
  return <>
    <AccessBanner access={access} />
    {children}
  </>;
}

function AccessBanner({ access }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  if (access.state === 'grace') return <section className="sync-alert access-banner" role="alert">
    <b><Warning size={20} weight="fill" />Abonnement requis : lecture seule</b>
    <small>{access.paidUntil ? `Votre abonnement a pris fin le ${fmtDay(access.paidUntil)}.` : `L’essai gratuit s’arrête à ${fmt(access.limit)} de factures (vous êtes à ${fmt(access.billed)}).`} Vous pouvez consulter vos données, mais plus rien n’est enregistré en ligne. L’accès sera coupé le <strong>{fmtDay(access.graceEnds)}</strong> ({access.daysLeft} jour{access.daysLeft > 1 ? 's' : ''}).</small>
    <PayInfo pay={access.pay} />
  </section>;
  if (access.state === 'trial' && access.billed >= access.limit * 0.8) return <section className="info access-banner">
    <b>Essai gratuit : {fmt(access.billed)} facturés sur {fmt(access.limit)}</b>
    <small> Au-delà, l’abonnement devient nécessaire.{access.pay?.price ? ' ' + access.pay.price + '.' : ''}</small>
    <button className="text" type="button" onClick={() => setHidden(true)}>Masquer</button>
  </section>;
  if (access.state === 'paid' && access.paidUntil) {
    const left = Math.ceil((Date.parse(access.paidUntil + 'T23:59:59Z') - Date.now()) / 86400000);
    if (left <= 7) return <section className="info access-banner">
      <b>Votre abonnement se termine le {fmtDay(access.paidUntil)}</b>
      <small> Pensez à le renouveler pour continuer sans interruption.</small>
      <button className="text" type="button" onClick={() => setHidden(true)}>Masquer</button>
    </section>;
  }
  return null;
}
