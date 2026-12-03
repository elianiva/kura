import { Context, Layer } from 'effect'
import { FetchHttpClient } from 'effect/http'
import { RpcClient, RpcClientError, RpcSerialization } from 'effect/rpc'
import {
  ADMIN_RPC_PATH,
  AdminRpc as AdminGroup,
  PUBLIC_RPC_PATH,
  PublicRpc as PublicGroup,
} from '@kura/rpc'

/**
 * The API Worker's RPC clients, reached through the website origin. The
 * `apps/web/tsconfig.json` override allows `effect/rpc` and `effect/http` in
 * this folder only, because the clients are the one place the browser touches
 * those unstable APIs.
 */
export class PublicRpc extends Context.Service<
  PublicRpc,
  RpcClient.FromGroup<typeof PublicGroup, RpcClientError.RpcClientError>
>()('kura/web/PublicRpc') {
  static readonly layer = Layer.effect(PublicRpc, RpcClient.make(PublicGroup)).pipe(
    Layer.provide(RpcClient.layerProtocolHttp({ url: PUBLIC_RPC_PATH })),
    Layer.provide(RpcSerialization.layerJson),
    Layer.provide(FetchHttpClient.layer),
  )
}

export class AdminRpc extends Context.Service<
  AdminRpc,
  RpcClient.FromGroup<typeof AdminGroup, RpcClientError.RpcClientError>
>()('kura/web/AdminRpc') {
  static readonly layer = Layer.effect(AdminRpc, RpcClient.make(AdminGroup)).pipe(
    Layer.provide(RpcClient.layerProtocolHttp({ url: ADMIN_RPC_PATH })),
    Layer.provide(RpcSerialization.layerJson),
    Layer.provide(FetchHttpClient.layer),
  )
}
