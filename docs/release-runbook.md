# Runbook release prod

## Objectif
Passer en prod sans interruption en separant la phase code et la phase base de donnees.

## Etape 1 - Preflight code
Lancer:

pnpm release:code-preflight

Ce script valide:
- build
- tests unitaires
- verification migration users/actions
- checks de coherence des actions pending

## Etape 2 - Validation UI pre-prod
Avant prod, verifier au minimum:
- soumission nouveau derbyname (joueur, arbitre, coach)
- changement de club sur derbyname existant
- confirmation du mail via lien de validation
- page historique (demande de lien puis consultation)
- liste clubs et filtres type

## Etape 3 - Cutover DB
Optionnel: configurer un backup auto:
- DB_BACKUP_COMMAND="votre commande de dump"

Puis lancer:

RELEASE_DB_CUTOVER=1 pnpm release:db-cutover

Ce script:
- relance le preflight code
- execute le backup si configure
- execute db:verify-actions
- applique db:push
- relance db:verify-actions

## Strategie de deploiement
1. Deployer le code applicatif.
2. Executer la validation UI pre-prod.
3. Executer le cutover DB.
4. Verifier les logs API de validation email pendant 30 minutes.

## Rollback
- Rollback code possible si le cutover DB n'est pas applique.
- Apres cutover DB, rollback code vers une version ancienne non compatible est interdit.


## Comptes, administration et Lineup

Sur une base existante, tester l’évolution avec une copie avant la livraison.
La migration additive `drizzle/0006_accounts_admin_contact_lineup.sql` doit être
appliquée une fois avant le démarrage de la nouvelle version, suivie de `drizzle/0007_lineup_match_results.sql` et de
`drizzle/0008_lineup_match_details.sql`. La première migration attribue
un identifiant stable à chaque fiche, y compris les derby names homonymes.
Le Compose de développement initialise une base neuve directement depuis le
schéma Drizzle. Le journal historique Drizzle n’est pas utilisé pour initialiser
cette base.

Configurer `FRONTEND_URL` avec l’origine HTTPS, `ADMIN_EMAILS`, les variables
Brevo existantes, `PRIVACY_KEY` et un `BACKUP_DIR` privé sur un volume
persistant. Conserver cette clé lors des mises à jour pour pouvoir vérifier les
effacements antérieurs à une restauration. Configurer éventuellement
`DISCORD_CONTACT_WEBHOOK`. Garder les tâches opérateur qui écrivent dans MySQL
(arrêt de service, import de clubs, scripts de migration) en dehors de la
fenêtre de restauration admin.

Après livraison, vérifier une inscription publique, un lien de connexion,
la protection de l’administration et une composition hors ligne. Faire un
essai d’export et de restauration sur une base de préproduction avant la
première restauration réelle. Vérifier les échecs Brevo et Discord dans les
journaux d’application sans journaliser les clés, les liens ni le contenu.
