import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'

const types = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  webp: 'image/webp',
  png: 'image/png',
  svg: 'image/svg+xml',
  hdr: 'application/octet-stream',
  webmanifest: 'application/manifest+json',
}

let authority
const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  if (request.headers.host !== authority) {
    response.writeHead(400).end()
    return
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  const path = request.url.split('?')[0]
  const file = path === '/' ? '/index.html' : path
  const extension = file.split('.').at(-1)
  const installFile = ['/manifest.webmanifest', '/forma-icon-192.png', '/forma-icon-512.png'].includes(path)
  if (!Object.hasOwn(types, extension) || (path !== '/' && !installFile && !/^\/assets\/[\w.-]+$/.test(file))) {
    response.writeHead(404).end()
    return
  }
  try {
    const data = await readFile(new URL('./site' + file, import.meta.url))
    response.writeHead(200, {
      'Content-Type': types[extension],
      'Content-Length': data.length,
      'Cache-Control': path === '/' ? 'no-cache' : 'public, max-age=3600',
    }).end(request.method === 'HEAD' ? undefined : data)
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end()
  }
})

server.on('error', error => {
  if (error.code === 'EADDRINUSE' && !authority) server.listen(0, '127.0.0.1')
  else { console.error(error.message); process.exitCode = 1 }
})
server.once('listening', () => {
  authority = '127.0.0.1:' + server.address().port
  const url = 'http://' + authority + '/'
  console.log('Форма 3D — ' + url)
  console.log('Оставьте окно открытым. Ctrl+C останавливает редактор.')
  if (!process.argv.includes('-no-browser')) {
    execFile('/usr/bin/open', [url], error => { if (error) console.log('Откройте в браузере: ' + url) })
  }
})
server.listen(4180, '127.0.0.1')
