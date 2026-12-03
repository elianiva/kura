import * as Effect from 'effect/Effect'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { Unauthorized } from '@kura/rpc'
import type { AccessVerifier } from '../contexts/admin/auth.ts'

/**
 * `teamDomain` is the Access team hostname, such as `team.cloudflareaccess.com`.
 * `aud` is the audience tag of the Access application.
 *
 * `devEmail` skips verification and names the owner. Only `alchemy dev` sets it.
 * Without it and without both other values, every admin call is refused.
 */
export type AccessConfig = Readonly<{
  teamDomain: string | undefined
  aud: string | undefined
  devEmail: string | undefined
}>

const refused = (message: string) => Effect.fail(new Unauthorized({ message }))

export const accessVerifier = (config: AccessConfig): AccessVerifier['Service'] => {
  if (config.devEmail) {
    const owner = { email: config.devEmail }
    return () => Effect.succeed(owner)
  }
  const { teamDomain, aud } = config
  if (!teamDomain || !aud) return () => refused('Access is not configured.')

  const issuer = `https://${teamDomain}`
  const keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`))

  return (token) => {
    if (token === undefined) return refused('Sign in through Cloudflare Access.')
    return Effect.tryPromise({
      try: () => jwtVerify(token, keys, { issuer, audience: aud }),
      catch: () => new Unauthorized({ message: 'The Access token is not valid.' }),
    }).pipe(
      Effect.flatMap(({ payload }) =>
        typeof payload.email === 'string'
          ? Effect.succeed({ email: payload.email })
          : refused('The Access token has no email.'),
      ),
    )
  }
}
