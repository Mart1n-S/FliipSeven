import { createFlip7Server } from './app'
import { loadConfig } from './config'
import { createLogger } from './log'

/**
 * Multiplayer server entry point: reads the environment, starts listening,
 * and shuts down gracefully on SIGTERM (sent by the platform before an
 * update) or SIGINT (Ctrl+C).
 */
async function main(): Promise<void> {
  const config = loadConfig(process.env)
  const logger = createLogger(config.logLevel)
  const server = createFlip7Server(config, { logger })

  const port = await server.listen()
  logger.info('listening', {
    port,
    publicOrigin: config.publicOrigin ?? 'any (development)',
    trustProxy: config.trustProxy !== null,
  })

  let stopping = false
  const stop = (signal: string) => {
    if (stopping) return
    stopping = true
    logger.info('shutdown requested', { signal })
    server.drain().then(
      () => process.exit(0),
      (error: unknown) => {
        logger.error('shutdown failed', {
          error: error instanceof Error ? error.message : 'unknown',
        })
        process.exit(1)
      },
    )
  }
  process.on('SIGTERM', () => stop('SIGTERM'))
  process.on('SIGINT', () => stop('SIGINT'))
}

main().catch((error: unknown) => {
  process.stderr.write(
    `flip7 server failed to start: ${error instanceof Error ? error.message : String(error)}\n`,
  )
  process.exit(1)
})
