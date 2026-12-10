/**
 * Where Account Sync gets the signed-in account's token. The account module (src/account) registers the source
 * when someone signs in; the sync engine asks it before every sync, so the token is always fresh (Firebase ID
 * tokens last an hour). Kept apart from src/account so the engine never loads the sign-in code itself.
 */
export type TokenSource = () => Promise<string | null>;

let source: TokenSource | null = null;

export function setAccountTokenSource(next: TokenSource | null): void {
  source = next;
}

export async function accountToken(): Promise<string | null> {
  return source ? source() : null;
}
