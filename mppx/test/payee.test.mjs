// Offline: a real mppx client with its x402 `evm` signer, a fake x402 server and a fake chain.
// Checks that Asi.Client.payeeCheck pays a payee whose name holds and declines one that does not.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Mppx, evm } from 'mppx/client'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { toCoinType } from 'viem/ens'
import * as Asi from '../dist/index.js'

const ORIGIN = 'https://api.example'
const URL_ = `${ORIGIN}/haiku`
const BASE = 'eip155:8453'
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const payer = privateKeyToAccount(generatePrivateKey())
const payee = privateKeyToAccount(generatePrivateKey()).address
const stranger = privateKeyToAccount(generatePrivateKey()).address
const NOW = BigInt(Math.floor(Date.now() / 1000))
const YEAR = 365n * 24n * 3600n
const BASE_COIN = toCoinType(8453)

/**
 * A fake naming root. `names` maps a name to { origins, payto, addrs: {coinType: address} };
 * second-level expiries come from `expiries` (label -> seconds). `down` fails every read.
 */
function reader({ names = {}, expiries = {}, down = false } = {}) {
  const read = (value) => (down ? Promise.reject(new Error('rpc down')) : Promise.resolve(value))
  return {
    now: () => read(NOW),
    nameExpires: (label) => read(expiries[label] ?? 0n),
    secondLevel: (label) => read({ expiry: expiries[label] ?? 0n, grace: 90n * 24n * 3600n }),
    text: (name, key) =>
      read(key === 'org.x402.origins' ? (names[name]?.origins ?? null) : key === 'org.x402.payto' ? (names[name]?.payto ?? null) : null),
    addr: (name, coinType) => read(names[name]?.addrs?.[coinType] ?? null),
    registryOwner: () => read(stranger),
    wrapperData: () => read({ owner: stranger, fuses: 0, expiry: 0n }),
    extendedResolver: () => read(false),
  }
}

const asiNames = {
  'shop.asi': { origins: ORIGIN, addrs: { [BASE_COIN]: payee } },
  'old.asi': { origins: ORIGIN, addrs: { [BASE_COIN]: payee } },
}
const asiExpiries = { shop: NOW + YEAR, old: NOW - 200n * 24n * 3600n }
const ethNames = { 'shop.eth': { origins: ORIGIN, addrs: { [BASE_COIN]: payee } } }
const ethExpiries = { shop: NOW + YEAR }

/** A fake x402 server: 402 with PAYMENT-REQUIRED until a PAYMENT-SIGNATURE arrives. */
function server({ name, payTo = payee, url = URL_, loose = false } = {}) {
  const calls = []
  const fetch = async (input, init) => {
    const request = new Request(input, init)
    calls.push(request)
    if (request.headers.get('payment-signature')) return new Response('paid', { status: 200 })
    const required = {
      x402Version: 2,
      resource: { url },
      accepts: [
        {
          scheme: 'exact',
          network: BASE,
          amount: '10000',
          asset: BASE_USDC,
          payTo,
          maxTimeoutSeconds: 60,
          extra: { name: 'USD Coin', version: '2' },
        },
      ],
      ...(name ? { extensions: { 'payee-name': loose ? { info: { name } } : { info: { name }, schema: {} } } } : {}),
    }
    const header = Buffer.from(JSON.stringify(required)).toString('base64')
    const res = new Response('payment required', { status: 402, headers: { 'PAYMENT-REQUIRED': header } })
    Object.defineProperty(res, 'url', { value: request.url })
    return res
  }
  return { fetch, calls }
}

function client(fake, options = {}, { attach = true } = {}) {
  const refused = []
  const verdicts = []
  const check = Asi.Client.payeeCheck({
    readers: {
      asi: reader({ names: asiNames, expiries: asiExpiries, ...options.asi }),
      eth: reader({ names: ethNames, expiries: ethExpiries, ...options.eth }),
    },
    onRefused: (e) => refused.push(e),
    onVerdict: (v) => verdicts.push(v),
    ...options.check,
  })
  const mppx = Mppx.create({
    methods: [evm({ account: payer })],
    fetch: fake.fetch,
    polyfill: false,
    onChallenge: check.onChallenge,
  })
  if (attach) check.attach(mppx)
  return { mppx, refused, verdicts }
}

const paid = (fake) => fake.calls.some((r) => r.headers.get('payment-signature'))

test('pays a payee whose .asi name lists the origin and the payTo', async () => {
  const fake = server({ name: 'shop.asi' })
  const { mppx, refused, verdicts } = client(fake)
  const res = await mppx.fetch(URL_)
  assert.equal(res.status, 200)
  assert.equal(paid(fake), true)
  assert.equal(refused.length, 0)
  assert.equal(verdicts[0].verdict, true)
  assert.equal(verdicts[0].reason, 'payee-bound')
})

test('pays a payee whose .eth name holds, read from the .eth root', async () => {
  const fake = server({ name: 'shop.eth' })
  const { mppx, verdicts } = client(fake)
  const res = await mppx.fetch(URL_)
  assert.equal(res.status, 200)
  assert.equal(verdicts[0].name, 'shop.eth')
})

test('declines when another origin declares the name', async () => {
  const fake = server({ name: 'shop.asi' })
  const { mppx, refused } = client(fake)
  const res = await mppx.fetch('https://evil.example/haiku')
  assert.equal(res.status, 402)
  assert.equal(paid(fake), false)
  assert.equal(refused[0].verdict.reason, 'origin-not-listed')
  assert.ok(refused[0] instanceof Asi.Client.PayeeRefused)
})

test('declines a payTo the name does not hold', async () => {
  const fake = server({ name: 'shop.asi', payTo: stranger })
  const { mppx, refused } = client(fake)
  const res = await mppx.fetch(URL_)
  assert.equal(res.status, 402)
  assert.equal(paid(fake), false)
  assert.equal(refused[0].verdict.reason, 'payto-not-listed')
})

test('trusts the origin that answered, not resource.url', async () => {
  // The server claims the victim's URL in resource.url; the client contacted evil.example.
  const fake = server({ name: 'shop.asi', url: URL_ })
  const { mppx, refused } = client(fake)
  const res = await mppx.fetch('https://evil.example/x')
  assert.equal(res.status, 402)
  assert.equal(refused[0].verdict.reason, 'origin-not-listed')
})

test('checks a name declared without the x402 `schema` field, which mppx itself drops', async () => {
  const fake = server({ name: 'shop.asi', payTo: stranger, loose: true })
  const { mppx, refused } = client(fake)
  assert.equal((await mppx.fetch(URL_)).status, 402)
  assert.equal(refused[0].verdict.reason, 'payto-not-listed')
})

test('declines an expired name', async () => {
  const fake = server({ name: 'old.asi' })
  const { mppx, refused } = client(fake)
  assert.equal((await mppx.fetch(URL_)).status, 402)
  assert.equal(refused[0].verdict.reason, 'name-expired')
})

test('an unreadable chain declines by default, pays with inconclusive: allow', async () => {
  const down = { asi: { down: true } }
  const a = server({ name: 'shop.asi' })
  const refusedRun = client(a, down)
  assert.equal((await refusedRun.mppx.fetch(URL_)).status, 402)
  assert.equal(refusedRun.refused[0].verdict.verdict, 'inconclusive')
  assert.equal(paid(a), false)

  const b = server({ name: 'shop.asi' })
  const allowRun = client(b, { ...down, check: { inconclusive: 'allow' } })
  assert.equal((await allowRun.mppx.fetch(URL_)).status, 200)
})

test('no declared name pays by default and is declined under missing: require', async () => {
  const a = server({})
  assert.equal((await client(a).mppx.fetch(URL_)).status, 200)

  const b = server({})
  const run = client(b, { check: { missing: 'require' } })
  assert.equal((await run.mppx.fetch(URL_)).status, 402)
  assert.equal(run.refused[0].verdict, null)
  assert.equal(paid(b), false)
})

test('declines a name outside the accepted roots', async () => {
  const a = server({ name: 'shop.xyz' })
  const run = client(a)
  assert.equal((await run.mppx.fetch(URL_)).status, 402)
  assert.match(run.refused[0].message, /not a \.asi or \.eth name/)

  const b = server({ name: 'shop.eth' })
  const asiOnly = client(b, { check: { names: ['asi'] } })
  assert.equal((await asiOnly.mppx.fetch(URL_)).status, 402)
})

test('fails closed when attach() was never called', async () => {
  const fake = server({ name: 'shop.asi' })
  const { mppx } = client(fake, {}, { attach: false })
  await assert.rejects(mppx.fetch(URL_), (e) => e.name === 'PayeeRefused' && /attach/.test(e.message))
  assert.equal(paid(fake), false)
})

test('calls next only for a payee that holds', async () => {
  let nextCalls = 0
  const next = async () => {
    nextCalls++
    return undefined
  }
  const good = server({ name: 'shop.asi' })
  assert.equal((await client(good, { check: { next } }).mppx.fetch(URL_)).status, 200)
  const bad = server({ name: 'shop.asi', payTo: stranger })
  assert.equal((await client(bad, { check: { next } }).mppx.fetch(URL_)).status, 402)
  assert.equal(nextCalls, 1)
})

test('rejects bad configuration', () => {
  assert.throws(() => Asi.Client.payeeCheck({}), /client/)
  assert.throws(() => Asi.Client.payeeCheck({ readers: { asi: reader(), eth: reader() }, missing: 'never' }), /missing/)
  assert.throws(() => Asi.Client.payeeCheck({ readers: { asi: reader() }, names: ['com'] }), /unknown naming root/)
})

test('concurrent payments keep their own verdicts', async () => {
  // Same challenge content from two origins at once: only the listed origin may pay.
  const fake = server({ name: 'shop.asi' })
  const { mppx, refused } = client(fake)
  const [good, evil] = await Promise.all([mppx.fetch(URL_), mppx.fetch('https://evil.example/haiku')])
  assert.equal(good.status, 200)
  assert.equal(evil.status, 402)
  assert.equal(refused.length, 1)
  assert.equal(refused[0].verdict.reason, 'origin-not-listed')
  const signed = fake.calls.filter((r) => r.headers.get('payment-signature'))
  assert.deepEqual(signed.map((r) => new URL(r.url).origin), [ORIGIN])
})

// ---------------------------------------------------------------------------------------------
// Native MPP challenges (`WWW-Authenticate: Payment`): recipient + split recipients on a chain.
// ---------------------------------------------------------------------------------------------
import { Credential, Method, z } from 'mppx'
import { parseChallenges } from '../dist/client/payeeCheck.js'

const TEMPO_COIN = toCoinType(4217)
const partner = privateKeyToAccount(generatePrivateKey()).address
asiNames['tempo.asi'] = { origins: ORIGIN, addrs: { [TEMPO_COIN]: payee } }
asiNames['split.asi'] = { origins: ORIGIN, addrs: { [TEMPO_COIN]: payee }, payto: `eip155:4217:${partner}` }
asiExpiries.tempo = NOW + YEAR
asiExpiries.split = NOW + YEAR

const stubMethod = (name) => {
  const method = Method.from({
    name,
    intent: 'charge',
    schema: { credential: { payload: z.object({ type: z.string() }) }, request: z.object({ amount: z.string(), recipient: z.string() }) },
  })
  return Method.toClient(method, {
    async createCredential({ challenge }) {
      return Credential.serialize({ challenge, payload: { type: 'transaction' } })
    },
  })
}

/** A fake MPP server: 402 with a `Payment` challenge until an `Authorization: Payment` arrives. */
function mppServer({ name, method = 'tempo', recipient = payee, chainId = 4217, splits, extra = '' } = {}) {
  const calls = []
  const fetch = async (input, init) => {
    const request = new Request(input, init)
    calls.push(request)
    if (/^Payment /.test(request.headers.get('authorization') ?? '')) return new Response('paid', { status: 200 })
    const req = { amount: '10000', currency: '0x20c0000000000000000000000000000000000000', recipient }
    const methodDetails = { ...(chainId !== undefined && { chainId }), ...(splits && { splits }) }
    if (Object.keys(methodDetails).length) req.methodDetails = methodDetails
    const encoded = Buffer.from(JSON.stringify(req)).toString('base64url')
    const params = [`id="ch1"`, `realm="api.example"`, `method="${method}"`, `intent="charge"`, `request="${encoded}"`]
    if (name) params.push(`payee-name="${name}"`)
    const res = new Response('payment required', {
      status: 402,
      headers: { 'WWW-Authenticate': `${extra}Payment ${params.join(', ')}` },
    })
    Object.defineProperty(res, 'url', { value: request.url })
    return res
  }
  return { fetch, calls }
}

function mppClient(fake, options = {}, method = 'tempo') {
  const refused = []
  const verdicts = []
  const check = Asi.Client.payeeCheck({
    readers: { asi: reader({ names: asiNames, expiries: asiExpiries, ...options.asi }), eth: reader({ names: ethNames, expiries: ethExpiries }) },
    onRefused: (e) => refused.push(e),
    onVerdict: (v) => verdicts.push(v),
    ...options.check,
  })
  const mppx = Mppx.create({ methods: [stubMethod(method)], fetch: fake.fetch, polyfill: false, onChallenge: check.onChallenge })
  check.attach(mppx)
  return { mppx, refused, verdicts }
}

const mppPaid = (fake) => fake.calls.some((r) => /^Payment /.test(r.headers.get('authorization') ?? ''))

test('native MPP: pays a recipient bound to the declared payee-name on Tempo', async () => {
  const fake = mppServer({ name: 'tempo.asi' })
  const { mppx, verdicts } = mppClient(fake)
  assert.equal((await mppx.fetch(URL_)).status, 200)
  assert.equal(mppPaid(fake), true)
  assert.equal(verdicts[0].verdict, true)
  assert.equal(verdicts[0].name, 'tempo.asi')
})

test('native MPP: declines a recipient the declared name does not hold', async () => {
  const fake = mppServer({ name: 'tempo.asi', recipient: stranger })
  const { mppx, refused } = mppClient(fake)
  assert.equal((await mppx.fetch(URL_)).status, 402)
  assert.equal(mppPaid(fake), false)
  assert.equal(refused[0].verdict.reason, 'payto-not-listed')
})

test('native MPP: declines when another origin declares the name', async () => {
  const fake = mppServer({ name: 'tempo.asi' })
  const { mppx, refused } = mppClient(fake)
  assert.equal((await mppx.fetch('https://evil.example/x')).status, 402)
  assert.equal(refused[0].verdict.reason, 'origin-not-listed')
})

test('native MPP: a tempo challenge with no chainId is checked on Tempo mainnet', async () => {
  const good = mppServer({ name: 'tempo.asi', chainId: undefined })
  assert.equal((await mppClient(good).mppx.fetch(URL_)).status, 200)
  // On Base the name holds no address for this recipient: a chainId the name does not cover fails.
  const base = mppServer({ name: 'tempo.asi', chainId: 8453, recipient: stranger })
  assert.equal((await mppClient(base).mppx.fetch(URL_)).status, 402)
})

test('native MPP: every split recipient must be bound too', async () => {
  const bound = mppServer({ name: 'split.asi', splits: [{ amount: '100', recipient: partner }] })
  const ok = mppClient(bound)
  assert.equal((await ok.mppx.fetch(URL_)).status, 200)
  assert.equal(ok.verdicts.length, 2)

  const leak = mppServer({ name: 'split.asi', splits: [{ amount: '100', recipient: stranger }] })
  const run = mppClient(leak)
  assert.equal((await run.mppx.fetch(URL_)).status, 402)
  assert.equal(mppPaid(leak), false)
  assert.equal(run.refused[0].verdict.reason, 'payto-not-listed')
})

test('native MPP: a challenge with no payee-name pays by default, declines under missing: require', async () => {
  assert.equal((await mppClient(mppServer({})).mppx.fetch(URL_)).status, 200)
  const b = mppServer({})
  const run = mppClient(b, { check: { missing: 'require' } })
  assert.equal((await run.mppx.fetch(URL_)).status, 402)
  assert.equal(mppPaid(b), false)
})

test('native MPP: reads payee-name from the matching challenge among several schemes', async () => {
  const fake = mppServer({ name: 'tempo.asi', recipient: stranger, extra: 'Basic realm="x", Bearer abc==, ' })
  const run = mppClient(fake)
  assert.equal((await run.mppx.fetch(URL_)).status, 402)
  assert.equal(run.refused[0].verdict.reason, 'payto-not-listed')
})

test('expect: checks a pinned payee when the server declares nothing (native and x402)', async () => {
  const expect = { [ORIGIN]: 'tempo.asi' }
  const good = mppServer({})
  assert.equal((await mppClient(good, { check: { expect } }).mppx.fetch(URL_)).status, 200)

  const swapped = mppServer({ recipient: stranger })
  const run = mppClient(swapped, { check: { expect } })
  assert.equal((await run.mppx.fetch(URL_)).status, 402)
  assert.equal(run.refused[0].verdict.reason, 'payto-not-listed')

  const x = server({ payTo: stranger })
  const xrun = client(x, { check: { expect: (origin) => (origin === ORIGIN ? 'shop.asi' : undefined) } })
  assert.equal((await xrun.mppx.fetch(URL_)).status, 402)
  assert.equal(xrun.refused[0].verdict.reason, 'payto-not-listed')
})

test('expect: refuses a 402 that declares a different name than the pinned one', async () => {
  const fake = mppServer({ name: 'split.asi' })
  const run = mppClient(fake, { check: { expect: { [ORIGIN]: 'tempo.asi' } } })
  assert.equal((await run.mppx.fetch(URL_)).status, 402)
  assert.match(run.refused[0].message, /declares split\.asi, but you expect tempo\.asi/)
})

test('expect: origins it does not cover fall back to the declared name', async () => {
  const fake = mppServer({ name: 'tempo.asi' })
  assert.equal((await mppClient(fake, { check: { expect: { 'https://other.example': 'x.asi' } } }).mppx.fetch(URL_)).status, 200)
})

test('native MPP: a method with no onchain recipient is refused when a name applies, paid under inconclusive: allow', async () => {
  const a = mppServer({ name: 'tempo.asi', method: 'stripe', recipient: 'acct_123' })
  const run = mppClient(a, {}, 'stripe')
  assert.equal((await run.mppx.fetch(URL_)).status, 402)
  assert.match(run.refused[0].message, /stripe method pays no onchain recipient/)

  const b = mppServer({ name: 'tempo.asi', method: 'stripe', recipient: 'acct_123' })
  assert.equal((await mppClient(b, { check: { inconclusive: 'allow' } }, 'stripe').mppx.fetch(URL_)).status, 200)

  // No name declared or pinned: nothing to check, pays as before.
  const c = mppServer({ method: 'stripe', recipient: 'acct_123' })
  assert.equal((await mppClient(c, {}, 'stripe').mppx.fetch(URL_)).status, 200)
})

test('parseChallenges: schemes, quoted-pairs, token68 and repeated params', () => {
  const list = parseChallenges('Basic realm="a\\"b", Bearer abc==, Payment id="x", payee-name=shop.asi, id="y"')
  assert.deepEqual(list.map((c) => c.scheme), ['basic', 'bearer', 'payment'])
  assert.equal(list[0].params.realm, 'a"b')
  assert.equal(list[2].params.id, 'x')
  assert.equal(list[2].params['payee-name'], 'shop.asi')
})

test('rejects a bad expect', () => {
  assert.throws(() => Asi.Client.payeeCheck({ readers: { asi: reader(), eth: reader() }, expect: 'shop.asi' }), /expect/)
})
