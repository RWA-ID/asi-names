// Offline: a real mppx server and client, a fake .asi chain. Mirrors mppx's own ERC-8004 tests.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Credential, Method, Receipt, Store, z } from 'mppx'
import { Mppx as ClientMppx } from 'mppx/client'
import { Mppx } from 'mppx/server'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { toCoinType } from 'viem/ens'
import { ASI_NAME_WRAPPER, PARENT_CANNOT_CONTROL } from '@asi-names/payee'
import * as Asi from '../dist/index.js'

const origin = 'https://api.example'
const url = `${origin}/haiku`
const agentKey = privateKeyToAccount(generatePrivateKey())
const otherKey = privateKeyToAccount(generatePrivateKey())
const NOW = BigInt(Math.floor(Date.now() / 1000))
const YEAR = 365n * 24n * 3600n
const TEMPO = toCoinType(4217)
const DEFAULT = 0x80000000n
const ZERO = '0x0000000000000000000000000000000000000000'

/**
 * A fake .asi chain. `names` maps a name to { addrs: {coinType: address}, wrapped: {fuses, expiry, owner} }.
 * Second-level expiry comes from `expiries` (label → seconds).
 */
function reader({ names = {}, expiries = { '402fi': NOW + YEAR }, down = false } = {}) {
  const fail = () => (down ? Promise.reject(new Error('down')) : null)
  return {
    now: async () => fail() ?? NOW,
    nameExpires: async (label) => fail() ?? expiries[label] ?? 0n,
    addr: async (name, coinType) => fail() ?? names[name]?.addrs?.[coinType] ?? null,
    registryOwner: async (name) => (names[name]?.wrapped ? ASI_NAME_WRAPPER : otherKey.address),
    wrapperData: async (name) => names[name].wrapped,
    text: async () => null,
    extendedResolver: async () => false,
  }
}

const defaultNames = {
  '402fi.asi': { addrs: { [DEFAULT]: agentKey.address } },
  'bot.402fi.asi': {
    addrs: { [TEMPO]: agentKey.address },
    wrapped: { owner: agentKey.address, fuses: PARENT_CANNOT_CONTROL, expiry: NOW + YEAR },
  },
  'loose.402fi.asi': { addrs: { [DEFAULT]: agentKey.address }, wrapped: { owner: agentKey.address, fuses: 0, expiry: 0n } },
  'nowallet.402fi.asi': { addrs: {} },
}

const method = Method.from({
  name: 'tempo',
  intent: 'charge',
  schema: {
    credential: { payload: z.object({ type: z.string() }) },
    request: z.object({ amount: z.string(), currency: z.string(), recipient: z.string() }),
  },
})
const serverMethod = Method.toServer(method, {
  async verify() {
    return Receipt.from({ method: 'tempo', reference: 'ref', status: 'success', timestamp: new Date().toISOString() })
  },
})
/** A client method that pays from `address` on Tempo, with a given credential type. */
function payFrom(address, type = 'transaction') {
  return Method.toClient(method, {
    async createCredential({ challenge }) {
      return Credential.serialize({ challenge, payload: { type }, source: `did:pkh:eip155:4217:${address}` })
    },
  })
}

function setup(config = {}, chain = {}) {
  const names = Asi.Server.create({
    reader: reader({ names: defaultNames, ...chain }),
    walletClient: { request: async () => { throw new Error('no ERC-1271 here') } },
    store: Store.memory(),
    ...config,
  })
  const mppx = Mppx.create({ methods: [serverMethod], realm: 'api.example', secretKey: 'test-secret-key-test-secret-key!' })
  const handler = async (request) => {
    const result = await mppx.charge({
      amount: '1',
      currency: 'USD',
      identity: { request: [names.verifier], payment: names.paymentCheck },
      recipient: 'merchant',
    })(request)
    if (result.status !== 200) return result.challenge
    return result.withReceipt(Response.json(result.identity?.get(names.paymentCheck) ?? null))
  }
  return { names, handler }
}

function client(handler, { name = '402fi.asi', signer = agentKey, payer = agentKey.address, type } = {}) {
  return ClientMppx.create({
    fetch: async (input, init) => handler(new Request(input, init)),
    identity: [Asi.Client.prover({ account: signer, name, scope: [origin] })],
    methods: [payFrom(payer, type)],
    polyfill: false,
  })
}

test('a second-level name signs and pays from its default EVM address', async () => {
  const { handler } = setup()
  const response = await client(handler).fetch(url)
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.name, '402fi.asi')
  assert.equal(body.wallet, agentKey.address)
  assert.equal(body.parentCanControl, false)
})

test("a wrapped subname with PARENT_CANNOT_CONTROL uses its Tempo record and the parent can't control it", async () => {
  const { handler } = setup()
  const response = await client(handler, { name: 'bot.402fi.asi' }).fetch(url)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).parentCanControl, false)
})

test('an unwrapped subname is accepted but reports parentCanControl, and allow can refuse it', async () => {
  const open = setup()
  const ok = await client(open.handler, { name: 'loose.402fi.asi' }).fetch(url)
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).parentCanControl, true)
  const strict = setup({ allow: (agent) => !agent.parentCanControl })
  assert.equal((await client(strict.handler, { name: 'loose.402fi.asi' }).fetch(url)).status, 403)
})

test('rejects a request without a name', async () => {
  const { handler } = setup()
  const response = await handler(new Request(url))
  assert.equal(response.status, 401)
})

test("rejects a signature from a key other than the name's wallet", async () => {
  const { handler } = setup()
  const response = await client(handler, { signer: otherKey, payer: otherKey.address }).fetch(url)
  assert.equal(response.status, 401)
})

test("rejects a payment from an account other than the name's wallet", async () => {
  const { handler } = setup()
  const response = await client(handler, { payer: otherKey.address }).fetch(url)
  assert.equal(response.status, 403)
  assert.match(await response.text(), /not from the name's wallet/)
})

test('rejects a name with no address', async () => {
  const { handler } = setup()
  const response = await client(handler, { name: 'nowallet.402fi.asi' }).fetch(url)
  assert.equal(response.status, 403)
})

test('rejects an unregistered name', async () => {
  const { handler } = setup()
  const response = await client(handler, { name: 'nobody.asi' }).fetch(url)
  assert.equal(response.status, 403)
  assert.match(await response.text(), /not registered/)
})

test('rejects an expired name, and one inside its grace period', async () => {
  for (const expiry of [NOW - 200n * 24n * 3600n, NOW - 3600n]) {
    const { handler } = setup({}, { expiries: { '402fi': expiry } })
    const response = await client(handler).fetch(url)
    assert.equal(response.status, 403)
    assert.match(await response.text(), /expired/)
  }
})

test('the prover refuses a name that is not a normalized .asi name', () => {
  assert.throws(() => Asi.Client.prover({ account: agentKey, name: 'Agent.asi', scope: '*' }), /normalized/)
  assert.throws(() => Asi.Client.prover({ account: agentKey, name: 'agent.eth', scope: '*' }), /\.asi/)
})

test('the server refuses a lookalike name header', async () => {
  const { names } = setup()
  const result = await names.verifier.verify(new Request(url, { headers: { 'Asi-Name': '402FI.asi' } }))
  assert.equal(result.status, 'invalid')
})

test('answers 503 when the .asi registry is unavailable', async () => {
  const { handler } = setup({}, { down: true })
  const response = await client(handler).fetch(url)
  assert.equal(response.status, 503)
})

test('rejects a replayed signature', async () => {
  const { names } = setup()
  let captured
  const capture = ClientMppx.create({
    fetch: async (input, init) => {
      captured = new Request(input, init)
      return new Response('ok')
    },
    identity: [Asi.Client.prover({ account: agentKey, name: '402fi.asi', scope: [origin] })],
    methods: [payFrom(agentKey.address)],
    polyfill: false,
  })
  await capture.fetch(url)
  const replay = () => new Request(url, { headers: captured.headers })
  assert.equal((await names.verifier.verify(replay())).status, 'valid')
  assert.equal((await names.verifier.verify(replay())).status, 'invalid')
})

test('rejects a relayed signature at another receiving origin', async () => {
  const { handler } = setup({ origin: 'https://other.example' })
  const response = await client(handler).fetch(url)
  assert.equal(response.status, 401)
})

test("needs the name's signature when the payment doesn't bind its source", async () => {
  const { handler } = setup()
  // A hash credential does not bind the payer: the request signature must carry it.
  const response = await client(handler, { type: 'hash', payer: otherKey.address }).fetch(url)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).name, '402fi.asi')
})

test('declares its headers, so a proxy strips them', () => {
  const { names } = setup()
  assert.deepEqual(names.verifier.headers.request, ['Asi-Name', 'Asi-Signature'])
  assert.deepEqual(names.paymentCheck.requires, [{ type: 'asi' }])
})
