// Finto GitHub (solo API "contents") per provare la sincronizzazione in locale: node scripts/mock-github.mjs
import http from 'node:http'
import crypto from 'node:crypto'
const TOKEN = 'token-di-prova'
const REPO = 'utente/dati'
const file = new Map() // path -> { content (base64), sha }
let scritture = 0
const send = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS' })
  res.end(body === undefined ? '' : JSON.stringify(body))
}
http.createServer((req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204)
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/__stato') return send(res, 200, { scritture, file: Object.fromEntries([...file].map(([k, v]) => [k, JSON.parse(Buffer.from(v.content, 'base64').toString('utf8'))])) })
  if (url.pathname === '/__reset') { file.clear(); scritture = 0; return send(res, 200, {}) }
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { message: 'Bad credentials' })
  const m = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)(?:\/contents\/(.+))?$/)
  if (!m || m[1] !== REPO) return send(res, 404, { message: 'Not Found' })
  if (!m[2]) return send(res, 200, { full_name: REPO, private: true })
  const path = decodeURIComponent(m[2])
  if (req.method === 'GET') {
    const f = file.get(path)
    return f ? send(res, 200, { content: f.content, sha: f.sha, size: f.content.length }) : send(res, 404, { message: 'Not Found' })
  }
  if (req.method === 'PUT') {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const b = JSON.parse(body)
      const f = file.get(path)
      if (f && !b.sha) return send(res, 422, { message: '"sha" wasn\'t supplied.' })
      if (f && b.sha !== f.sha) return send(res, 409, { message: 'is at ' + f.sha + ' but expected ' + b.sha })
      const sha = crypto.createHash('sha1').update(b.content).digest('hex')
      file.set(path, { content: b.content, sha })
      scritture++
      send(res, f ? 200 : 201, { content: { sha } })
    })
    return
  }
  send(res, 405, {})
}).listen(5190, '127.0.0.1', () => console.log('mock GitHub su http://127.0.0.1:5190'))
