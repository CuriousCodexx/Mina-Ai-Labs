/** True when the server has Claude credentials, so live mode can be switched on. */
export function liveAvailable(): boolean {
  const e = process.env;
  return Boolean(e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN || e.ANTHROPIC_PROFILE || e.AGENT_TOWER_ALLOW_LIVE === "1");
}
