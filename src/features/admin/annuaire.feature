# language: fr
Fonctionnalité: Administrer l’annuaire
  Scénario: Modifier une fiche parmi deux homonymes
    Étant donné deux fiches confirmées pour le même derby name
    Quand un admin réaffecte la fiche sélectionnée à une section
    Alors la fiche de l’autre personne conserve son club

  Scénario: Supprimer des clubs en lot
    Étant donné une sélection qui comprend un club auquel des fiches sont rattachées
    Quand l’admin confirme la suppression
    Alors l’opération est refusée et la sélection n’est pas modifiée
