# language: fr
Fonctionnalité: Compte facultatif
  Scénario: Activer un compte après une inscription publique
    Étant donné une fiche confirmée inscrite sans compte
    Quand la personne ouvre et confirme le lien de connexion reçu à la même adresse
    Alors elle retrouve sa fiche et peut choisir son poste préféré
    Et le lien de connexion ne permet pas de créer une autre session

  Scénario: Séparer les membres et l’administration
    Étant donné un compte activé dont l’adresse ne figure pas dans la configuration admin
    Quand la personne ouvre l’administration
    Alors l’accès est refusé
