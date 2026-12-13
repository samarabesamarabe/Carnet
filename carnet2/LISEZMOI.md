# Carnet

Agenda (relié à iCloud, et visible dans l'app Calendrier via un lien d'abonnement), tâches du jour / de la semaine /
en général, listes partagées, projets à plusieurs (itinéraire, budget partagé, photos, discussion), messages entre amis,
souvenirs avec photos, habitudes, papiers importants et abonnements, notifications et e-mails au choix.
Installable comme une application.

## Variables d'environnement (Vercel → Environment Variables)
Obligatoires :
- base de données : connecter une base Neon (Storage → Connect Project). Tables préfixées `cn_`.
- `SESSION_SECRET` : 32 caractères minimum
- `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY` : clés des notifications
- `CRON_SECRET` : protège l'adresse des rappels
- `APP_URL` : l'adresse du site, par exemple https://carnet-xxx.vercel.app

Facultatives :
- Photos dans Vercel Blob : créer un « Blob store » (Storage → Create → Blob) et le connecter au projet
  (ajoute `BLOB_READ_WRITE_TOKEN`). Sans lui, les photos restent dans la base (150 Mo par personne).
- E-mails (Brevo, gratuit) : `BREVO_API_KEY` et `EMAIL_FROM` (adresse d'expéditeur validée dans Brevo).
- `VAPID_SUBJECT` : `mailto:ton@adresse.fr`

## Rappels
- `vercel.json` appelle `/api/cron/tick` une fois par heure (rappels à l'heure près).
- Pour des rappels précis à 5 minutes : sur cron-job.org, créer une tâche toutes les 5 minutes vers
  `https://ADRESSE-DU-SITE/api/cron/tick?key=CRON_SECRET&every=5`.
