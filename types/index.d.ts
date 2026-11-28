export type Meter = { tokens: number | null; window: number; percent: number | null }

export type Row = { name: string; tokens: number; color: string; kind: string }

export type Breakdown = {
  rows: Row[]
  totalTokens: number
  maxTokens: number
  percentage: number
  autoCompactThreshold: number | null
  model: string
}

declare module 'claude-code' {
  interface PluginState {
    'context-meter': {
      meter: Shaped<Meter | null>
      breakdown: Shaped<Breakdown | null>
      isHidden: boolean
      warned: boolean
      isOpen: boolean
    }
  }
}
