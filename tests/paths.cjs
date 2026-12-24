// Directed Euler circuit. Toggle exactly one element, cover every edge once.
module.exports = function (n = 4, allowed = () => true) {
  let seen = new Set(),
    steps = []
  function walk(state) {
    for (let i = 0; i < n; i++) {
      const to = state ^ (1 << i),
        key = state + '-' + to
      if (!allowed(to) || seen.has(key)) continue
      seen.add(key)
      walk(to)
    }
    steps.push(state)
  }
  walk(0)
  return steps.reverse()
}
