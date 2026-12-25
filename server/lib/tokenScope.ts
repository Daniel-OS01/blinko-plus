/**
 * What a low permission token may call. This is what the settings page promises:
 * create notes and use the AI chat, without access to the account or other notes.
 */
export const LOW_PERMISSION_SCOPES = ['notes.upsert', 'ai.completions'];

// Tools a restricted token may call over MCP, with the scope each one needs.
const MCP_TOOL_SCOPES = new Map([['upsertBlinko', 'notes.upsert']]);

type TokenClaims = { permissions?: unknown } | null | undefined;

/** Only a missing claim means a full token. Any other value, valid or not, restricts it. */
export const isRestrictedToken = (claims: TokenClaims): boolean => claims?.permissions !== undefined;

/** Exact match: a scope never covers a longer path that merely contains it. */
export const isScopeGranted = (claims: TokenClaims, scope: string): boolean =>
  !isRestrictedToken(claims) || (Array.isArray(claims!.permissions) && claims!.permissions.includes(scope));

export const isMcpToolGranted = (claims: TokenClaims, toolName: string): boolean => {
  if (!isRestrictedToken(claims)) return true;
  const scope = MCP_TOOL_SCOPES.get(toolName);
  return scope !== undefined && isScopeGranted(claims, scope);
};
