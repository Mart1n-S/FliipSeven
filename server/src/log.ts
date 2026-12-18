export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/** Only counts and codes: never a pseudo, an address or the content of a game. */
export type LogData = Record<string, string | number | boolean | null>

export interface Logger {
  debug(message: string, data?: LogData): void
  info(message: string, data?: LogData): void
  warn(message: string, data?: LogData): void
  error(message: string, data?: LogData): void
}

const RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

/** One JSON line per entry on stdout, read by the container runtime. */
export function createLogger(
  level: LogLevel,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Logger {
  const at =
    (entryLevel: LogLevel) =>
    (message: string, data: LogData = {}): void => {
      if (RANK[entryLevel] < RANK[level]) return
      write(JSON.stringify({ time: new Date().toISOString(), level: entryLevel, message, ...data }))
    }
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') }
}

export const silentLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} }
