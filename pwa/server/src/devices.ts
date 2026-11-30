import * as meross from './meross.ts'
import * as switchBot from './switchbot.ts'
import * as tuya from './tuya.ts'

// The smart home devices of the account, from every service it has linked. Each service is a
// provider: it lists its devices, reads their states and sends them commands. A device's
// applianceId is "<provider>:<its own id>", so the rest of the app never needs to know where it
// comes from; entityId is the id the provider itself knows it by.

export type Device = {
  applianceId: string; entityId: string; name: string; category: string; room: string | null
  hasPower: boolean; hasBrightness: boolean; isSensor: boolean; hasColor: boolean; hasColorTemperature: boolean
}

export type DeviceState = {
  power: boolean | null; brightness: number | null; temperature: number | null; humidity: number | null
  /** The name of the current color or shade of white, as in shared/model.js (COLOR_CHOICES, WHITE_CHOICES). */
  colorName: string | null; reachable: boolean
}

/** What a device is asked to do; a color by its name in shared/model.js, [white] for a shade of white. */
export type Command =
  | { action: 'power'; on: boolean }
  | { action: 'brightness'; brightness: number }
  | { action: 'color'; color: string; white: boolean }

export type Provider = {
  id: string
  linked(): boolean
  devices(): Promise<Device[]>
  /** The states of [ids], the provider's own ids. */
  states(ids: string[]): Promise<Record<string, DeviceState>>
  control(entityId: string, command: Command): Promise<void>
}

export { emptyState } from '../../shared/model.js'

const PROVIDERS: Provider[] = [switchBot.provider, meross.provider, tuya.provider]

const split = (applianceId: string) => {
  const i = applianceId.indexOf(':')
  return { provider: PROVIDERS.find((p) => p.id === applianceId.slice(0, i)) ?? null, id: applianceId.slice(i + 1) }
}

/** Whether the account has linked at least one service with devices. */
export const linked = () => PROVIDERS.some((p) => p.linked())

/**
 * Every device of the linked services. A service that fails keeps its [known] devices, so that
 * they do not vanish from the home while it is unreachable; when all fail, the error is thrown.
 */
export async function devices(known: Device[] = []): Promise<Device[]> {
  const linked = PROVIDERS.filter((p) => p.linked())
  const lists = await Promise.allSettled(linked.map(async (p) =>
    (await p.devices()).map((d) => ({ ...d, applianceId: `${p.id}:${d.entityId}` }))))
  const failed = lists.find((it) => it.status === 'rejected')
  if (failed && lists.every((it) => it.status === 'rejected')) throw failed.reason
  return lists.flatMap((it, i) => (it.status === 'fulfilled' ? it.value
    : known.filter((d) => d.applianceId.startsWith(`${linked[i].id}:`))))
}

/** The states of [applianceIds], asked to each provider at once. */
export async function states(applianceIds: string[]): Promise<Record<string, DeviceState>> {
  const byProvider = new Map<Provider, string[]>()
  for (const applianceId of applianceIds) {
    const { provider, id } = split(applianceId)
    if (provider?.linked()) byProvider.set(provider, [...(byProvider.get(provider) ?? []), id])
  }
  const out: Record<string, DeviceState> = {}
  await Promise.all([...byProvider].map(async ([provider, ids]) => {
    for (const [id, st] of Object.entries(await provider.states(ids))) out[`${provider.id}:${id}`] = st
  }))
  return out
}

export async function control(device: Device, command: Command) {
  const { provider, id } = split(device.applianceId)
  if (!provider) throw new Error(`Servizio sconosciuto per ${device.applianceId}`)
  await provider.control(id, command)
}

export const setPower = (device: Device, on: boolean) => control(device, { action: 'power', on })
