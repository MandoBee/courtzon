export type DbTlsMode = 'disable' | 'require' | 'verify-ca';

export type DatabaseEnvironment = 'local' | 'non-local' | 'unknown';

export type CliClientKind = 'mysql' | 'mariadb' | 'unknown';

export interface CliVersionProbeResult {
  status?: number | null;
  stdout?: string | Buffer | null;
  stderr?: string | Buffer | null;
  error?: Error | null;
}

export type CliVersionProbe = (
  command: string,
  args: readonly string[],
  options: Record<string, unknown>,
) => CliVersionProbeResult;

export interface ResolveCliClientOptions {
  candidates?: readonly string[];
  spawnSyncImpl?: CliVersionProbe;
  env?: NodeJS.ProcessEnv;
}

export interface DetectCliClientKindOptions extends ResolveCliClientOptions {}

export interface ResolvedCliClient {
  kind: CliClientKind;
  executable: string | null;
}

export interface ResolvedCliClientIdentity {
  kind: 'mysql' | 'mariadb';
  executable: string;
}

export interface DbTlsResolveOptions {
  environment?: DatabaseEnvironment;
  cliClientKind?: CliClientKind;
  cliClient?: { kind: CliClientKind; executable?: string | null };
  cliClientCandidates?: readonly string[];
  spawnSyncImpl?: CliVersionProbe;
  env?: NodeJS.ProcessEnv;
}

export interface DbTlsMysql2Options {
  ssl?: {
    ca?: string[];
    rejectUnauthorized?: boolean;
    verifyIdentity?: boolean;
  };
}

export interface DbTlsPolicy {
  mode: DbTlsMode;
  environment: DatabaseEnvironment;
  local: boolean;
  caPath: string | null;
  caPem: string | null;
  warnings: string[];
  cliClient: ResolvedCliClientIdentity;
  cliArgs: string[];
  mysql2: DbTlsMysql2Options;
}

export declare const DB_TLS_MODES: readonly DbTlsMode[];
export declare const DATABASE_ENVIRONMENTS: readonly DatabaseEnvironment[];
export declare const LOCAL_DEFAULT_MODE: DbTlsMode;

export declare class DbTlsPolicyError extends Error {
  constructor(message: string);
}

export declare function classifyDatabaseEnvironment(env?: NodeJS.ProcessEnv): DatabaseEnvironment;

export declare function isLocalDatabaseEnvironment(env?: NodeJS.ProcessEnv): boolean;

export declare function resolveCliClient(options?: ResolveCliClientOptions): ResolvedCliClient;

export declare function detectCliClientKind(options?: DetectCliClientKindOptions): CliClientKind;

export declare function resolveDbTlsPolicy(
  env?: NodeJS.ProcessEnv,
  options?: DbTlsResolveOptions,
): DbTlsPolicy;

export declare function describeDbTlsPolicy(policy: Pick<DbTlsPolicy, 'mode' | 'caPath'>): string;
