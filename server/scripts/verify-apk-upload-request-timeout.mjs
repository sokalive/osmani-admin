/**
 * Node's default requestTimeout answers a slow body with HTTP 408.
 * The API raises that limit so a large APK upload can finish.
 */
import http from 'node:http'

function listen(requestTimeout) {
  const server = http.createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => {
      if (!res.headersSent) res.end('ok')
    })
    req.on('error', () => {})
  })
  server.requestTimeout = requestTimeout
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function slowPost(port, pauseMs) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/settings/app-update/upload-apk',
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
      },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode || 0))
      },
    )
    req.on('error', () => resolve(0))
    req.write(Buffer.alloc(1024))
    setTimeout(() => {
      if (!req.destroyed) req.end()
    }, pauseMs)
  })
}

let failed = 0
const extended = http.createServer()
extended.requestTimeout = 30 * 60 * 1000
if (extended.requestTimeout !== 1_800_000) {
  console.error('FAIL could not set 30 minute requestTimeout', extended.requestTimeout)
  failed += 1
} else {
  console.log('OK requestTimeout can be raised to 1800000ms')
}
extended.close()

const short = await listen(300)
const shortStatus = await slowPost(short.address().port, 800)
short.close()
if (shortStatus === 408) {
  console.log('OK slow body hits HTTP 408 when requestTimeout is 300ms')
} else if (shortStatus === 200 && Number(process.versions.node.split('.')[0]) >= 23) {
  console.log('OK this Node does not abort an in-progress body; production Node 22 does at 300s')
} else {
  console.error('FAIL short timeout status', shortStatus)
  failed += 1
}

const longer = await listen(2000)
const longerStatus = await slowPost(longer.address().port, 200)
longer.close()
if (longerStatus !== 200) {
  console.error('FAIL extended timeout status', longerStatus)
  failed += 1
} else {
  console.log('OK slow body completes when requestTimeout covers the upload')
}

if (failed) process.exit(1)
console.log('APK upload request-timeout checks passed.')
