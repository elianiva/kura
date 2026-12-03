import * as Effect from 'effect/Effect'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterEach, expect, test, vi } from 'vitest'
import { accessVerifier, type AccessConfig } from './access.ts'

const teamDomain = 'kura.cloudflareaccess.com'
const aud = 'app-audience'
const config: AccessConfig = { teamDomain, aud, devEmail: undefined }

const { publicKey, privateKey } = await generateKeyPair('RS256')
const jwk = { ...(await exportJWK(publicKey)), kid: 'key-1', alg: 'RS256', use: 'sig' }

vi.stubGlobal(
  'fetch',
  vi.fn((input: RequestInfo | URL) =>
    Promise.resolve(
      (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url) ===
        `https://${teamDomain}/cdn-cgi/access/certs`
        ? Response.json({ keys: [jwk] })
        : new Response('Not found.', { status: 404 }),
    ),
  ),
)

afterEach(() => vi.clearAllMocks())

const sign = (claims: { iss?: string; aud?: string; exp?: string; email?: string | undefined }) =>
  new SignJWT(claims.email === undefined ? {} : { email: claims.email })
    .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
    .setIssuer(claims.iss ?? `https://${teamDomain}`)
    .setAudience(claims.aud ?? aud)
    .setExpirationTime(claims.exp ?? '5m')
    .sign(privateKey)

const verify = (token: string | undefined, verifierConfig: AccessConfig = config) =>
  Effect.runPromise(Effect.flip(accessVerifier(verifierConfig)(token)))

test('a token from this team and application names the owner', async () => {
  const token = await sign({ email: 'owner@kura.test' })

  const owner = await Effect.runPromise(accessVerifier(config)(token))

  expect(owner).toEqual({ email: 'owner@kura.test' })
})

test.each([
  ['no token', async () => undefined],
  ['another application', () => sign({ aud: 'other', email: 'a@b.c' })],
  ['another team', () => sign({ iss: 'https://evil.cloudflareaccess.com', email: 'a@b.c' })],
  ['an expired token', () => sign({ exp: '-1m', email: 'a@b.c' })],
  ['a token without an email', () => sign({})],
  ['a forged token', async () => 'a.b.c'],
])('refuses %s', async (_name, token) => {
  const result = await verify(await token())

  expect(result).toMatchObject({ _tag: 'Unauthorized' })
})

test('refuses everything when Access is not configured', async () => {
  const token = await sign({ email: 'owner@kura.test' })

  const result = await verify(token, { teamDomain: undefined, aud: undefined, devEmail: undefined })

  expect(result).toMatchObject({ _tag: 'Unauthorized', message: 'Access is not configured.' })
})

test('the dev email skips verification', async () => {
  const owner = await Effect.runPromise(
    accessVerifier({ teamDomain: undefined, aud: undefined, devEmail: 'dev@kura.local' })(
      undefined,
    ),
  )

  expect(owner).toEqual({ email: 'dev@kura.local' })
})
