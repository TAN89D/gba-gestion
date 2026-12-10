# Installation GBA Gestion Web — version bêta

Extraire le ZIP. Sur ordinateur, déposer dans GitHub le contenu du dossier gba-gestion-web (package.json doit être à la racine du dépôt). Ne pas déposer le ZIP lui-même : GitHub ne le décompresse pas.

Cloudflare Workers : connecter le dépôt GitHub, branche main. Compilation : npm run build. Déploiement : npx wrangler deploy. Utiliser Node.js 22 et la configuration wrangler.jsonc incluse. Ce projet comporte un Worker ; le simple réglage Pages/dist ne configure pas son API.

Données : sauvegarde locale dans le navigateur, export/import JSON. La sauvegarde cloud manuelle nécessite D1, binding DB, migration migrations/0001_workspace.sql et secret BACKUP_TOKEN de 32 caractères minimum. Ne jamais déposer de secret sur GitHub.

Vérification déjà effectuée : 15 tests métier réussis et compilation réussie. Le parcours client, devis, facture, encaissement, chantier, dépenses et transfert de caisse est implémenté. OCR, synchronisation multiutilisateur et signature numérique restent à finaliser. Aucun déploiement Cloudflare confirmé. Tester avec des données fictives avant utilisation réelle.

## SoBara : abonnement, autorisation et console d'administration (version 3.5.0)

Règles appliquées par le serveur, entreprise par entreprise :

1. **Autorisation** (`APPROVAL = "1"`) : une entreprise qui s'inscrit attend votre accord. Elle voit « En attente d'autorisation » et ne peut rien faire d'autre.
2. **Essai gratuit** tant que le total de ses factures (non annulées) ne dépasse pas **1 000 000 FCFA**.
3. **Délai de grâce** : dès que l'essai est dépassé, ou que l'abonnement payé arrive à échéance, l'entreprise passe **7 jours en lecture seule** (elle consulte, mais rien n'est enregistré en ligne), avec un bandeau qui indique la date de coupure.
4. **Blocage** ensuite : toute l'équipe voit « Accès suspendu ». Les données sont conservées.
5. **Paiement** : le client paie (Orange Money, Wave, virement…) ; vous ouvrez **/operateur**, saisissez la clé privée `BACKUP_TOKEN`, et touchez « +1 mois payé » ou « +12 mois payés ». L'accès revient aussitôt.

Mise en service (une seule fois) :

```
npx wrangler d1 migrations apply sobara --remote -c wrangler.sobara.jsonc
npx wrangler secret put BACKUP_TOKEN -c wrangler.sobara.jsonc
npm run deploy:sobara
```

Renseignez `PRICE_TEXT` et `PAY_TEXT` dans `wrangler.sobara.jsonc` avant de déployer.

Connexion Google : créez un identifiant OAuth « Application Web » dans Google Cloud Console, avec l'adresse de redirection `https://sobara.generalbtpafrique.workers.dev/api/auth/google/callback`, puis :

```
npx wrangler secret put GOOGLE_CLIENT_ID -c wrangler.sobara.jsonc
npx wrangler secret put GOOGLE_CLIENT_SECRET -c wrangler.sobara.jsonc
```

Le dirigeant indique son adresse Gmail à l'inscription ; une adresse appartient à une seule entreprise.

## Accueil du dirigeant et point du matin (version 3.6.0)

- **Ma situation aujourd'hui**, en haut de l'accueil : Gagné (reçu − dépensé), En caisse, On me doit (dont en retard), Je dois (ouvriers pour les tâches terminées, fournisseurs pour ce qui est livré), À dépenser (tâches et commandes en cours), Travaux (avancement et tâches en retard). Touchez un chiffre pour voir le détail : qui vous doit, à qui vous devez.
- **Tous mes chantiers** : avancement, encaissé, à encaisser, dépensé, budget utilisé, et les alertes (budget dépassé, retard, paiement client en retard). Les chantiers à problème apparaissent en premier.
- **Point du matin** : chaque jour à 7 h (UTC, soit 7 h à Bamako, Dakar, Abidjan), le téléphone de la direction reçoit une notification avec la situation. Il faut avoir activé les notifications dans l'application. Les entreprises en attente ou bloquées ne la reçoivent pas.

## Simplicité totale (version 3.7.0)

- **Bouton micro** (rond orange au-dessus de « Ajouter ») : on dit la phrase, l'application ouvre le bon formulaire déjà rempli ; on vérifie puis on touche « Enregistrer ». Exemples : « dépense 50 000 ciment chantier villa », « payer Moussa 20 000 », « payer la quincaillerie 300 000 », « nouvel ouvrier Ibrahima Sow », « Mme Coulibaly a payé 2 millions », « note la dalle est coulée chantier villa ». La dictée demande Internet et l'autorisation du micro (Chrome sur Android, Safari sur iPhone).
- **Payer un ouvrier** : on choisit l'ouvrier, l'application dit ce qu'on lui doit, bouton « Tout payer ». Le paiement solde ses tâches dans l'ordre ; un surplus (avance, prime, journée) est enregistré comme tâche « Paiement direct ».
- **Payer un fournisseur** : on choisit le fournisseur (ou on en crée un), l'application montre ce qui est livré et pas encore payé.
- **Ajouter un équipier** : nom, téléphone, métier, chantier et prix convenu sur un seul écran ; ensuite, un bouton lui envoie l'accès à l'application par WhatsApp (ou QR code).
- Avertissement quand une caisse va passer en négatif.

## Reçus et relevés PDF, avis de paiement (version 3.8.0)

- Après chaque « Payer un ouvrier », l'écran propose **« Envoyer le reçu PDF »** : sur téléphone, la fenêtre de partage s'ouvre (WhatsApp, e-mail…) ; sur ordinateur, le PDF se télécharge.
- Fiche ouvrier : **« Envoyer son relevé PDF »** (chantiers, tâches, paiements reçus, reste à payer) ; toucher un paiement envoie son reçu.
- Dans l'application de l'ouvrier : onglet Paiements avec **« Mon relevé complet (PDF) »** et un reçu PDF par paiement. Le chef de chantier payé par tâche a un onglet **« Ma paie »**.
- **Avis de paiement** : dès qu'un paiement arrive sur le serveur, l'ouvrier concerné reçoit une notification sur son téléphone et le voit dans sa cloche. Migration à appliquer : `0011_avis_paiement.sql`.

## Export des paiements (version 3.9.0)

- **Exporter les paiements** (menu Plus, page Équipe, fiche ouvrier, Rapports) : période (ce mois, mois dernier, trimestre, année, année dernière, tout, ou dates choisies), type (ouvriers, fournisseurs, autres dépenses, argent reçu des clients), personne et chantier. Fichier **Excel** (CSV pour Excel en français) ou **PDF** avec totaux des sorties, des entrées et solde.
- **Conservation** : un paiement n'est jamais supprimé ; il ne peut qu'être annulé avec un motif et reste dans l'historique (export possible avec « Inclure les paiements annulés »). Les données sont gardées sur le serveur sans limite de durée, et la sauvegarde reste possible dans Paramètres.

## Version 3.9.1

- **Actualiser la page** garde l'écran ouvert (page et fiche de la direction, onglet et chantier de l'équipe, onglet de l'administration) au lieu de revenir à l'accueil.
- **Factures conformes aux usages maliens** : NIF et RCCM du client (fiche client), total HT, montant de la TVA et total TTC détaillés. Rappel : NIF et RCCM de l'entreprise se saisissent dans Paramètres ; les factures sont numérotées sans trou et ne peuvent pas être modifiées ni supprimées, seulement annulées avec un motif.

## Version 3.10.0 (analyse comme un utilisateur)

- Accueil du patron : « Marge prévue » (contrat moins budget de chaque chantier en cours) remplace « Gagné », qui répétait « En caisse » ; « Avancement moyen » remplace « Travaux ».
- Ouvrier : « À recevoir (travail fini) » et « Plus tard (travail pas fini) », comme le « Je dois » du patron ; ses boutons « Signaler » sont juste sous « Je suis arrivé ».
- Nouveau chantier ou devis : aucun client choisi d'avance, et « + Nouveau client… » pour le créer sur place.
- Factures : étiquette et filtre « En retard ». Équipe : rôle et « On lui doit » sous chaque nom, tri alphabétique.
- Chef et gestionnaire : actions en haut de l'écran. En-tête réduit hors de l'accueil ; boutons flottants côte à côte.
- Titres « Nouveau chantier », « Nouveau client »… ; dates au format 07/12/2026.
- Inscription SoBara : champ Gmail caché sans connexion Google, essai et appel de validation expliqués, lien vers la démonstration. Démo : « Changer de rôle » aussi sur l'écran client.
