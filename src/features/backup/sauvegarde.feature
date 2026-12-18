# language: fr
Fonctionnalité: Restaurer le jeu de données
  Scénario: Remplacer les données avec une archive vérifiée
    Étant donné une sauvegarde créée par Derby Names
    Quand l’admin prévisualise puis confirme cette archive
    Alors une sauvegarde préalable est conservée et les données de l’archive sont restaurées
    Et les anciennes sessions sont révoquées

  Scénario: Refuser une archive invalide
    Quand l’admin prévisualise une archive endommagée
    Alors elle est refusée et les données restent inchangées
