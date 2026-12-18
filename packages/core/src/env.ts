/** Old name -> current name. The old ones were only read by the standalone worker. */
const RENAMED = {
  EMBEDDING_MODEL: "GEMINI_EMBEDDING_MODEL",
  EMBEDDING_DIMENSIONS: "GEMINI_EMBEDDING_DIMS",
} as const;

export interface ResolvedEnv {
  env: NodeJS.ProcessEnv;
  /** One message per deprecated variable in use, to log at start-up. */
  warnings: string[];
}

/** Lets deprecated variable names fill in for the current ones. The current name wins if both are set. */
export function resolveDeprecatedEnv(source: NodeJS.ProcessEnv): ResolvedEnv {
  const env = { ...source };
  const warnings: string[] = [];
  for (const [oldName, newName] of Object.entries(RENAMED)) {
    if (!env[oldName]) continue;
    if (env[newName]) {
      warnings.push(`${oldName} is deprecated and ignored, because ${newName} is set`);
    } else {
      env[newName] = env[oldName];
      warnings.push(`${oldName} is deprecated, use ${newName} instead`);
    }
  }
  return { env, warnings };
}
