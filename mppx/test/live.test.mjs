// Live: real .asi records on Ethereum mainnet (ASI_RPC overrides the RPC), real mppx server + client.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPublicClient, http } from 'viem'
import { mainnet } from 'viem/chains'
import { asiReader } from '@asi-names/payee'
import * as Name from '../dist/internal/Name.js'

const reader = asiReader(createPublicClient({ chain: mainnet, transport: http(process.env.ASI_RPC ?? 'https://ethereum-rpc.publicnode.com') }))

test('live: x402.asi resolves to its wallet on Tempo through the default EVM record', async () => {
  const r = await Name.lookup(reader, 'x402.asi', 4217)
  assert.equal(r.status, 'valid', JSON.stringify(r))
  assert.match(r.value.wallet, /^0x[0-9a-fA-F]{40}$/)
  assert.equal(r.value.parentCanControl, false)
  assert.ok(Date.parse(r.value.expiresAt) > Date.now())
})

test('live: an unregistered name is forbidden, not unavailable', async () => {
  const r = await Name.lookup(reader, 'zz9q7x-not-registered-402.asi', 4217)
  assert.equal(r.status, 'forbidden')
  assert.match(r.reason, /not registered/)
})

// Full path on mainnet: a real mppx server and client, the real .asi records of ASI_LIVE_NAME,
// and its wallet's key in ASI_AGENT_KEY. Only signing happens: the tempo method is a stand-in, no funds move.
const liveName = process.env.ASI_LIVE_NAME ?? 'x402fi.asi'
test(`live: ${liveName} signs and "pays" end to end through mppx`, { skip: !process.env.ASI_AGENT_KEY && 'set ASI_AGENT_KEY' }, async () => {
  const { Credential, Method, Receipt, Store, z } = await import('mppx')
  const { Mppx: ClientMppx } = await import('mppx/client')
  const { Mppx } = await import('mppx/server')
  const { privateKeyToAccount } = await import('viem/accounts')
  const Asi = await import('../dist/index.js')
  const account = privateKeyToAccount(process.env.ASI_AGENT_KEY)
  const method = Method.from({
    name: 'tempo', intent: 'charge',
    schema: { credential: { payload: z.object({ type: z.string() }) }, request: z.object({ amount: z.string(), currency: z.string(), recipient: z.string() }) },
  })
  const server = Method.toServer(method, { async verify() { return Receipt.from({ method: 'tempo', reference: 'ref', status: 'success', timestamp: new Date().toISOString() }) } })
  const names = Asi.Server.create({ reader, store: Store.memory(), origin: 'https://api.example' })
  const mppx = Mppx.create({ methods: [server], realm: 'api.example', secretKey: 'test-secret-key-test-secret-key!' })
  const handler = async (request) => {
    const result = await mppx.charge({ amount: '1', currency: 'USD', recipient: 'merchant', identity: { request: [names.verifier], payment: names.paymentCheck } })(request)
    if (result.status !== 200) return result.challenge
    return result.withReceipt(Response.json(result.identity?.get(names.paymentCheck)))
  }
  const client = ClientMppx.create({
    fetch: async (input, init) => handler(new Request(input, init)),
    identity: [Asi.Client.prover({ account, name: liveName, scope: ['https://api.example'] })],
    methods: [Method.toClient(method, { async createCredential({ challenge }) { return Credential.serialize({ challenge, payload: { type: 'transaction' }, source: `did:pkh:eip155:4217:${account.address}` }) } })],
    polyfill: false,
  })
  const response = await client.fetch('https://api.example/haiku')
  const body = await response.text()
  console.log(liveName, response.status, body)
  assert.equal(response.status, 200, body)
  assert.equal(JSON.parse(body).wallet, account.address)
})
