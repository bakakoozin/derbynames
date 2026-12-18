# language: fr
Fonctionnalité: Traiter les messages et demandes RGPD
  Scénario: Envoyer plusieurs copies de données
    Étant donné deux demandes d’accès vérifiées portant sur deux adresses différentes
    Quand l’admin prépare, relit puis envoie les réponses
    Alors chaque adresse reçoit uniquement son propre lien de téléchargement
    Et chaque lien ne permet qu’un téléchargement
