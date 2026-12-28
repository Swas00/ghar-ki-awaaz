import "server-only";

// Sarvam Voice Agents. The agent is created in the Sarvam dashboard; its ids and
// the Voice Agents key live only in server environment variables.
export function voiceAgentEnv() {
  const org = process.env.SARVAM_VOICE_ORG_ID;
  const workspace = process.env.SARVAM_VOICE_WORKSPACE_ID;
  const app = process.env.SARVAM_VOICE_APP_ID;
  const key = process.env.SARVAM_VOICE_API_KEY;
  return org && workspace && app && key ? { org, workspace, app, key } : null;
}
