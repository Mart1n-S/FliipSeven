import type { RequestError } from '@/infrastructure/multiplayer/socketClient'
import type { ExitReason } from '@/presentation/stores/roomStore'

const ERROR_MESSAGES: Record<RequestError, string> = {
  NETWORK: 'Impossible de joindre le serveur. Vérifie ta connexion et réessaie.',
  INVALID_REQUEST: 'Demande refusée. Recharge la page et réessaie.',
  RATE_LIMITED: 'Trop de tentatives. Patiente quelques minutes avant de réessayer.',
  SERVER_DRAINING: 'Le serveur est en cours de mise à jour. Réessaie dans quelques minutes.',
  TOO_MANY_ROOMS: 'Trop de parties en cours sur le serveur. Réessaie un peu plus tard.',
  ROOM_NOT_FOUND: "Aucune salle avec ce code. Vérifie-le auprès de l'hôte.",
  ROOM_FULL: 'La salle est complète.',
  GAME_STARTED: 'La partie a déjà commencé : on ne peut plus la rejoindre.',
  PSEUDO_INVALID: 'Choisis un pseudo de 1 à 20 caractères.',
  PSEUDO_TAKEN: 'Ce pseudo est déjà pris dans la salle. Choisis-en un autre.',
  NOT_IN_ROOM: "Tu n'es plus dans la salle.",
  NOT_HOST: "Seul l'hôte peut faire ça.",
  NOT_ENOUGH_PLAYERS: 'Il faut au moins 2 joueurs pour lancer la partie.',
  PLAYER_DISCONNECTED:
    'Tout le monde doit être connecté pour lancer : attends les absents ou retire-les.',
  UNKNOWN_MEMBER: "Ce joueur n'est plus dans la salle.",
  NOT_YOUR_TURN: "Ce n'est pas ton tour.",
  MOVE_NOT_ALLOWED: "Ce coup n'est plus possible : la table vient de changer.",
  TOO_EARLY: "Un instant : l'animation n'est pas finie.",
}

const EXIT_MESSAGES: Record<ExitReason, string> = {
  kicked: "L'hôte t'a retiré de la salle.",
  replaced: 'Ta place a été reprise depuis un autre onglet ou un autre téléphone.',
  expired: "La salle a fermé : plus personne n'y était connecté.",
  quit: 'Tu as quitté la salle depuis un autre onglet ou un autre téléphone.',
  gone: "Cette salle n'existe plus. Crée-en une nouvelle ou rejoins-en une autre.",
}

/** A sentence for the player, for a refused or failed request. */
export function errorMessage(error: RequestError): string {
  return ERROR_MESSAGES[error]
}

/** A sentence for the player, for why they are no longer in their room. */
export function exitMessage(reason: ExitReason): string {
  return EXIT_MESSAGES[reason]
}
