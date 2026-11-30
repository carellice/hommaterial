import { connect as tlsConnect, type TLSSocket } from 'node:tls'
import { OfflineError } from './errors.ts'

// A minimal MQTT 3.1.1 client over TLS, enough for the cloud of Meross: connect with a username
// and a password, subscribe, publish with QoS 0 or 1, answer the QoS 1 messages, keep alive.
// shortcut: no session resume, no will, no QoS 2; a library such as mqtt.js if a broker needs more.

const CONNECT = 1, CONNACK = 2, PUBLISH = 3, PUBACK = 4, SUBSCRIBE = 8, PINGREQ = 12

function length(n: number): Buffer {
  const out: number[] = []
  do {
    let byte = n % 128
    n = Math.floor(n / 128)
    if (n > 0) byte |= 0x80
    out.push(byte)
  } while (n > 0)
  return Buffer.from(out)
}

const text = (s: string) => {
  const bytes = Buffer.from(s, 'utf8')
  return Buffer.concat([Buffer.from([bytes.length >> 8, bytes.length & 0xff]), bytes])
}

const id16 = (id: number) => Buffer.from([id >> 8, id & 0xff])

function packet(type: number, flags: number, body: Buffer) {
  return Buffer.concat([Buffer.from([(type << 4) | flags]), length(body.length), body])
}

export function encodeConnect(clientId: string, username: string, password: string, keepalive: number) {
  const header = Buffer.concat([text('MQTT'), Buffer.from([4, 0x80 | 0x40 | 0x02, keepalive >> 8, keepalive & 0xff])])
  return packet(CONNECT, 0, Buffer.concat([header, text(clientId), text(username), text(password)]))
}

export const encodeSubscribe = (id: number, topics: string[]) =>
  packet(SUBSCRIBE, 2, Buffer.concat([id16(id), ...topics.flatMap((t) => [text(t), Buffer.from([1])])]))

export const encodePublish = (topic: string, payload: Buffer, qos: 0 | 1, id = 0) =>
  packet(PUBLISH, qos << 1, Buffer.concat([text(topic), qos ? id16(id) : Buffer.alloc(0), payload]))

export type Packet = { type: number; flags: number; body: Buffer }

/** The first whole packet of [data] and how many bytes it took; null while it is not all there. */
export function readPacket(data: Buffer): { packet: Packet; used: number } | null {
  if (data.length < 2) return null
  let size = 0, multiplier = 1, i = 1
  for (;;) {
    if (i >= data.length) return null
    const byte = data[i++]
    size += (byte & 0x7f) * multiplier
    if (!(byte & 0x80)) break
    multiplier *= 128
    if (multiplier > 128 ** 3) throw new Error('MQTT: lunghezza non valida')
  }
  if (data.length < i + size) return null
  return { packet: { type: data[0] >> 4, flags: data[0] & 0x0f, body: data.subarray(i, i + size) }, used: i + size }
}

/** The topic and the payload of a PUBLISH, with its id when it asks for an answer. */
export function readPublish(p: Packet) {
  const topicLength = p.body.readUInt16BE(0)
  const topic = p.body.subarray(2, 2 + topicLength).toString('utf8')
  const qos = (p.flags >> 1) & 3
  const id = qos ? p.body.readUInt16BE(2 + topicLength) : 0
  return { topic, id, payload: p.body.subarray(2 + topicLength + (qos ? 2 : 0)) }
}

export class MqttClient {
  private buffer = Buffer.alloc(0)
  private nextId = 1
  private ping: NodeJS.Timeout | null = null
  closed = false
  onMessage: (topic: string, payload: Buffer) => void = () => {}
  onClose: () => void = () => {}

  private socket: TLSSocket

  private constructor(socket: TLSSocket) {
    this.socket = socket
  }

  /** Connects and waits for the broker to accept, within [timeoutMs]. */
  static open(host: string, port: number, clientId: string, username: string, password: string, keepalive = 30, timeoutMs = 10_000): Promise<MqttClient> {
    return new Promise((resolve, reject) => {
      const socket = tlsConnect({ host, port, servername: host })
      const client = new MqttClient(socket)
      const timer = setTimeout(() => fail(new OfflineError()), timeoutMs)
      let accepted = false
      const fail = (e: Error) => {
        clearTimeout(timer)
        client.close()
        if (!accepted) reject(e)
      }
      socket.on('secureConnect', () => socket.write(encodeConnect(clientId, username, password, keepalive)))
      socket.on('error', () => fail(new OfflineError()))
      socket.on('close', () => client.close())
      socket.on('data', (chunk: Buffer) => {
        client.buffer = Buffer.concat([client.buffer, chunk])
        for (;;) {
          let read
          try {
            read = readPacket(client.buffer)
          } catch (e) {
            return fail(e as Error)
          }
          if (!read) break
          client.buffer = client.buffer.subarray(read.used)
          const p = read.packet
          if (p.type === CONNACK) {
            if (p.body[1] !== 0) return fail(new Error(`MQTT: connessione rifiutata (${p.body[1]})`))
            accepted = true
            clearTimeout(timer)
            client.ping = setInterval(() => socket.write(Buffer.from([PINGREQ << 4, 0])), keepalive * 800)
            resolve(client)
          } else if (p.type === PUBLISH) {
            const { topic, id, payload } = readPublish(p)
            if (id) socket.write(packet(PUBACK, 0, id16(id)))
            client.onMessage(topic, payload)
          }
          // SUBACK, PUBACK and PINGRESP need nothing: a lost answer shows as a request that times out.
        }
      })
    })
  }

  private id() {
    this.nextId = this.nextId % 65535 + 1
    return this.nextId
  }

  subscribe(topics: string[]) {
    this.socket.write(encodeSubscribe(this.id(), topics))
  }

  publish(topic: string, payload: string, qos: 0 | 1 = 1) {
    this.socket.write(encodePublish(topic, Buffer.from(payload, 'utf8'), qos, qos ? this.id() : 0))
  }

  close() {
    if (this.closed) return
    this.closed = true
    if (this.ping) clearInterval(this.ping)
    this.socket.destroy()
    this.onClose()
  }
}
