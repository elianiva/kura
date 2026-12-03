import { Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { BrowserHost, BrowserRouter } from 'effect/ui/html'
import { Main } from './app/main.ts'
import { AppRoute } from './app/routes.ts'
import { AdminRpc, PublicRpc } from './platform/rpc.ts'
import { crashReporter, slowReporter, startSentry, tracerLayer } from './platform/sentry.ts'
import './styles.css'

// First, so errors while the app boots are caught too.
startSentry()

// A deploy replaces the hashed chunks, so a page loaded before it can fail to import one.
// Reload once per session to fetch the new ones.
addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('chunk-reload') !== null) return
  sessionStorage.setItem('chunk-reload', '1')
  location.reload()
})

const App = Layer.suspend(() =>
  BrowserHost.mount(Main, Router.props(AppRoute), document.getElementById('root')!, {
    fallback: (_failure, h) => h.p.children('Something went wrong. Reload the page.'),
  }).pipe(Layer.provide(BrowserRouter.layer({ routes: AppRoute }))),
)

App.pipe(
  Layer.provide([PublicRpc.layer, AdminRpc.layer]),
  Layer.merge(Layer.mergeAll(tracerLayer, crashReporter, slowReporter)),
  Layer.launch,
  Effect.runFork,
)
