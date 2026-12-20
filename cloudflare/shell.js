// The Durable Object can keep running an older version for a while after a deploy, while static
// files already come from the new one. Its HTML would then point at /assets files that no longer
// exist and the page would stay blank. Swap each built file for the deployed one of the same name.
const built = /\/assets\/([\w.-]+?)-[\w-]{8}(\.[a-z0-9]+)\b/g

export function matchShell(html, shell) {
  const current = new Map()
  for (const [path, name, ext] of shell.matchAll(built)) current.set(name + ext, path)
  if (!current.size) return html
  return html.replace(built, (path, name, ext) => current.get(name + ext) || path)
}
