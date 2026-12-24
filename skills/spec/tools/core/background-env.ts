const KEPT = ["HOME", "USER", "LOGNAME", "PATH", "TMPDIR", "LANG", "LC_ALL", "TZ", "SSH_AUTH_SOCK", "CLAUDE_CONFIG_DIR", "SPEC_HUB",
  "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_ALLOW_PROTOCOL", "GIT_TERMINAL_PROMPT", "GIT_AUTHOR_EMAIL", "GIT_AUTHOR_NAME",
  "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "NO_PROXY", "ALL_PROXY", "HTTP_PROXY", "HTTPS_PROXY"];

// For a process that outlives its session. It has nothing of that session, so nobody takes what it does for the session's own.
export const backgroundEnv = (): Record<string, string | undefined> =>
  Object.fromEntries(KEPT.flatMap((name) => process.env[name] ? [[name, process.env[name]]] : []));
