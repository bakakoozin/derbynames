# Derby Names

Application web pour **référencer et gérer des derby names** du roller derby : liste publique, association aux clubs, validation par e-mail et suivi des changements de nom.

---

## Aperçu

- **Liste des derby names** avec filtres par club, département et recherche texte.
- **Inscription / mise à jour** via le formulaire « Ajouter mon derby name » : choix d’un club existant ou proposition d’un **nouveau club** absent de la liste.
- **Modification du derby name ou du club** : nouvelle demande avec le **même e-mail** déjà confirmé ; un lien de validation finalise le remplacement (l’ancienne entrée confirmée est alors remplacée, l’historique des noms est conservé). Case **« Je modifie uniquement mon club »** : pas besoin de ressaisir derby name ni numéro de roster — seuls l’e-mail et le nouveau club sont requis, puis confirmation par mail.
- **Historique des changements de nom** (lien magique par e-mail ou consultation publique depuis la liste).

---

## Stack technique

| Domaine        | Choix                          |
|----------------|--------------------------------|
| Framework UI   | [SolidJS](https://www.solidjs.com/) + [SolidStart](https://start.solidjs.com/) |
| Build / serveur| [Vinxi](https://vinxi.vercel.app/) (preset Node) |
| Styles         | [Tailwind CSS](https://tailwindcss.com/) v4 |
| Base de données| [MySQL](https://www.mysql.com/) via [Drizzle ORM](https://orm.drizzle.team/) |
| Langage        | TypeScript                     |

---

## Développement

```bash
make dev
```

Ouvrir http://localhost:3000 et consulter les e-mails de développement dans Mailpit à http://localhost:8025. Le compte `admin@derbynames.test` ouvre l’administration après confirmation de son lien. Compose utilise Node 26.15.1, pnpm 11.18.0 et une base MySQL 8.4 locale. Au démarrage, le conteneur applique le schéma Drizzle à la base de développement. `make dev` attend que le serveur soit prêt et le laisse tourner en arrière-plan.

- `make dev-migrate` applique les changements de schéma à la base locale pendant que le serveur tourne.
- `make dev-logs` suit les journaux des services.
- `make stop` arrête les conteneurs de développement et les conserve pour le prochain `make dev`.
- `make dev-down` arrête les services en conservant les volumes MySQL et de sauvegarde.

```bash
docker compose exec app pnpm run typecheck
docker compose exec app pnpm run test:unit
```

Sans Compose, installer les dépendances avec `pnpm install --frozen-lockfile`, fournir une base MySQL locale et copier la configuration voulue depuis `.env.exemple`.

### Variables d’environnement

À partir du modèle `.env.exemple` (ou `pnpm run env:from-example` si configuré) :

| Variable | Rôle |
|----------|------|
| `DATABASE_URL` | Connexion MySQL pour Drizzle |
| `FRONTEND_URL` | URL publique du site (liens dans les e-mails) |
| `EMAIL_API_URL` / `EMAIL_API_KEY` / `EMAIL_FROM` | Envoi des e-mails de confirmation (optionnel en dev) |
| `FEATURE_PREMIUM_*` | Flags fonctionnalités premium (`0` / `1`) |
| `ADMIN_EMAILS` | Adresses admin séparées par des virgules |
| `DISCORD_CONTACT_WEBHOOK` | Webhook Discord facultatif. Envoie le motif et un lien vers la demande protégée |
| `PRIVACY_KEY` | Secret stable d’au moins 32 caractères pour les opérations RGPD et les prévisualisations de restauration |
| `BACKUP_DIR` | Répertoire privé et persistant pour la sauvegarde préalable à une restauration |

Ne commitez **jamais** de secrets ; utilisez uniquement la configuration déployée ou un fichier `.env` local ignoré par Git.

---

## Scripts

| Commande | Description |
|----------|-------------|
| `pnpm run dev` | Serveur de développement |
| `pnpm run build` | Build production (Vinxi / Nitro) |
| `pnpm run start` | Lance le build Node (après `build`) |
| `pnpm run typecheck` | Vérification TypeScript sans émission |
| `pnpm run test:unit` | Tests unitaires Node |
| `pnpm run test:e2e` | Smoke, accessibilité axe et métadonnées SEO avec Playwright |
| `pnpm run audit:lighthouse` | Build puis budgets Lighthouse performance / accessibilité / SEO |
| `pnpm run audit:deps` | Audit des dépendances hautes et critiques |
| `pnpm run test:ci` | Contrôles applicatifs locaux (types, unitaires, build et navigateur) |
| `pnpm run db:push` | Applique le schéma Drizzle (`drizzle-kit push`) |
| `pnpm run db:studio` | Interface Drizzle Studio |
| `pnpm run clubs:import` | Import / traitement des clubs (script projet) |
| `pnpm run db:seed-clubs` | Seed des clubs depuis JSON |

---

## Base de données

- Schéma : `src/db/schema.ts`  
- Sur une base existante, suivre le [runbook de livraison](docs/release-runbook.md) avant de démarrer la nouvelle version.

---

## Annonces utilisateur (« Nouveautés »)

Le fichier **`src/content/announcements.md`** alimente une fenêtre modale au premier chargement.  
Tout le texte **hors** blocs `<!-- … -->` est affiché en Markdown. Si, après suppression des commentaires, le fichier est vide, **aucune** fenêtre ne s’affiche.  
La fermeture « Compris » mémorise un **hash** du contenu dans `localStorage` : toute modification du fichier réaffiche l’annonce.

---

## Développement & qualité

Après `pnpm install`, installer Chromium une fois pour les tests navigateur :

```bash
pnpm exec playwright install chromium
```

Avant une pull request, exécuter :

```bash
pnpm run test:ci
pnpm run audit:lighthouse
pnpm run audit:deps
```

Les tests Playwright interceptent `/api/clubs` et `/api/derbynames` : ils vérifient la page publique sans accéder à une base MySQL ni à des données réelles. Les critères qualité sont décrits dans `specs/features/quality-harness.feature`. Les fonctionnalités nouvelles ou déplacées ont leurs composants, leur logique, leurs scénarios Gherkin et leurs tests sous `src/features/`. Les fichiers SolidStart dans `src/routes/` adaptent ces fonctionnalités aux routes.

La CI sépare les contrôles applicatifs, le navigateur/accessibilité, Lighthouse et la sécurité. Les rapports Playwright et Lighthouse sont publiés comme artefacts. L’audit de dépendances reste informatif tant que les vulnérabilités initiales, suivies dans le ticket associé au harnais, ne sont pas corrigées.

---

Les parcours avec MySQL et Mailpit se vérifient avec `pnpm run test:integration` depuis l’hôte pendant qu’un Compose **de test jetable** répond sur les ports 3000 et 8025. Le test restaure une archive qu’il crée et révoque les sessions de cette base. La CI le lance sur un Compose jetable. `PLAYWRIGHT_BASE_URL` permet de réutiliser un serveur déjà lancé pour Playwright.

## Administration et Lineup

- **Mon compte** permet de modifier les fiches confirmées et les préférences Lineup. Dans le menu, les administrateurs accèdent aux sauvegardes, à la boîte de réception, aux demandes de modification et aux demandes RGPD. Les actions de gestion de l’annuaire figurent sur les listes publiques.
- Une archive admin contient les données métier de la base. Les fichiers versionnés dans `public/` font partie de l’application. Les secrets, sessions et liens actifs ne sont pas exportés et les liens en attente doivent être redemandés après une restauration.
- Dans **Lineup**, créer un match, choisir l’effectif parmi les joueurs mémorisés, composer les lignes et ouvrir l’aperçu ou la simulation. Avant de couper le réseau, choisir les clubs à précharger dans **Mode hors ligne et fichiers**, cliquer sur **Préparer hors ligne** et attendre **Prêt hors ligne**. Démarrer puis terminer chaque jam pour enregistrer les postes joués. À la fin du match, le bilan alimente les statistiques privées du compte dès qu’une connexion est disponible. Les anciens exports JSON du projet [Lineup](https://github.com/kazerlelutin/lineup) sont importables.

## Déploiement

Le build produit une application Node (`node .output/server/index.mjs` après build Vinxi / Nitro selon la configuration). Adapter variables d’environnement et proxy HTTPS sur l’environnement cible.

---

## Licence / mentions

Voir les pages légales du site et les conventions du dépôt pour la livraison (Linear, branches, commits conventionnels).
