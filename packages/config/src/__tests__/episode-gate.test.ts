/**
 * episode-gate.test.ts — a CHAVE de emergencia do portao de procura dos episodios.
 *
 * O mesmo contrato do portao de relevancia: nasce ligado e so `off` desliga.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import { EPISODE_GATE_ENV_VAR, isEpisodeGateEnabled } from '../episode-gate.js'
import { RELEVANCE_GATE_ENV_VAR } from '../relevance-gate.js'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('isEpisodeGateEnabled', () => {
  it('AUSENTE = ligado', () => {
    expect(isEpisodeGateEnabled({})).toBe(true)
  })

  it('`off` desliga, com caixa e espacos tolerados', () => {
    expect(isEpisodeGateEnabled({ [EPISODE_GATE_ENV_VAR]: 'off' })).toBe(false)
    expect(isEpisodeGateEnabled({ [EPISODE_GATE_ENV_VAR]: ' OFF ' })).toBe(false)
  })

  it('qualquer outro valor = ligado', () => {
    for (const value of ['', 'on', 'false', '0', 'no', 'desligado', 'of', 'offf']) {
      expect(isEpisodeGateEnabled({ [EPISODE_GATE_ENV_VAR]: value }), value).toBe(true)
    }
  })

  it('le o ambiente NA CHAMADA, nao no import', () => {
    vi.stubEnv(EPISODE_GATE_ENV_VAR, 'off')
    expect(isEpisodeGateEnabled()).toBe(false)
    vi.stubEnv(EPISODE_GATE_ENV_VAR, undefined)
    expect(isEpisodeGateEnabled()).toBe(true)
  })

  it('e independente da chave do portao de relevancia', () => {
    expect(isEpisodeGateEnabled({ [RELEVANCE_GATE_ENV_VAR]: 'off' })).toBe(true)
  })
})
