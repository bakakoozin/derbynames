# language: fr
Fonctionnalité: Utiliser Lineup le jour du match
  Scénario: Rouvrir la composition sans réseau
    Étant donné un appareil connecté qui a préparé Lineup
    Quand la connexion est coupée et que Lineup est rouvert
    Alors l’effectif et les lignes sont disponibles
    Et la rotation, les affectations et les actions de match sont enregistrées sur l’appareil

  Scénario: Préserver les versions lors d’une modification concurrente
    Étant donné une composition modifiée sur deux appareils
    Quand le second appareil tente de synchroniser une version ancienne
    Alors il doit choisir quelle version conserver

  Scénario: Synchroniser la préparation et conserver le match sur l’appareil
    Étant donné un effectif et des lignes préparées sur deux appareils
    Quand je lance le match et modifie les affectations, les fautes ou la fatigue
    Alors ces changements restent sur l’appareil du match
    Et l’autre appareil retrouve la préparation d’origine

  Scénario: Envoyer une seule fois le bilan d’un match terminé hors ligne
    Étant donné un match terminé sans réseau
    Quand le réseau revient et que l’envoi est réessayé
    Alors les statistiques du compte comptent une seule fois le match, les rotations et les fautes
