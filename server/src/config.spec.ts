// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { loadConfig } from './config'

describe('loadConfig', () => {
  it('has safe defaults for development', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      publicOrigin: null,
      trustProxy: null,
      logLevel: 'info',
      maxRooms: 50,
      maxPlayersPerRoom: 18,
      drainTimeoutMs: 570_000,
      staticDir: null,
    })
  })

  it('reads the production settings', () => {
    const config = loadConfig({
      PORT: '3000',
      PUBLIC_ORIGIN: 'https://flip7.example.org/',
      TRUST_PROXY: '192.0.2.10',
      LOG_LEVEL: 'WARN',
      MAX_ROOMS: '50',
      MAX_PLAYERS_PER_ROOM: '8',
      STATIC_DIR: ' /app/dist ',
    })
    expect(config.publicOrigin).toBe('https://flip7.example.org')
    expect(config.trustProxy).toBe('192.0.2.10')
    expect(config.logLevel).toBe('warn')
    expect(config.maxPlayersPerRoom).toBe(8)
    expect(config.staticDir).toBe('/app/dist')
  })

  it('refuses to start with a setting that would silently do something else', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/)
    expect(() => loadConfig({ MAX_PLAYERS_PER_ROOM: '25' })).toThrow(/between 2 and 18/)
    expect(() => loadConfig({ PUBLIC_ORIGIN: 'flip7.example.org' })).toThrow(/PUBLIC_ORIGIN/)
    expect(() => loadConfig({ TRUST_PROXY: 'npm.local' })).toThrow(/TRUST_PROXY/)
    expect(() => loadConfig({ LOG_LEVEL: 'verbose' })).toThrow(/LOG_LEVEL/)
  })
})
