// @ts-check
// Shared by the page and the classic push worker. Keep this function
// self-contained: build.mjs embeds it in the worker, without module imports.
// The proxy path is fixed. Nothing in a room, URL or user input selects it.
/** @param {unknown} settings @param {string} scope */
export function proxyServer(settings, scope) {
  if (!settings || typeof settings !== 'object' || !('matrixProxy' in settings))
    return ''
  const route = settings.matrixProxy
  if (
    route &&
    typeof route === 'object' &&
    'site' in route &&
    typeof route.site === 'string' &&
    'server' in route &&
    typeof route.server === 'string' &&
    'servers' in settings &&
    Array.isArray(settings.servers) &&
    settings.servers.length === 1 &&
    settings.servers[0] === route.server &&
    route.site + '/chat/' === scope &&
    [route.site, route.server].every(
      (value) =>
        value.startsWith('https://') && new URL(value).origin === value,
    )
  ) {
    return route.server
  }
  throw new Error('Invalid matrixProxy configuration')
}
