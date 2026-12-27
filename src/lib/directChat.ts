const PENDING_CHAT_TO_KEY = "edukamba.chat.pendingTo";

/** Caminho do chat directo com um perfil (cria a conversa ou reabre a existente). */
export function chatPathForContact(profileId: string): string {
  return `/chat?to=${encodeURIComponent(profileId)}`;
}

export function rememberPendingChatTo(profileId: string): void {
  try {
    sessionStorage.setItem(PENDING_CHAT_TO_KEY, profileId);
  } catch {
    /* private mode / storage indisponível */
  }
}

export function readPendingChatTo(): string | null {
  try {
    return sessionStorage.getItem(PENDING_CHAT_TO_KEY);
  } catch {
    return null;
  }
}

export function clearPendingChatTo(): void {
  try {
    sessionStorage.removeItem(PENDING_CHAT_TO_KEY);
  } catch {
    /* ignore */
  }
}

export function navigateToDirectChat(
  navigate: (to: string) => void,
  profileId: string | null | undefined,
): void {
  if (!profileId) return;
  rememberPendingChatTo(profileId);
  navigate(chatPathForContact(profileId));
}
