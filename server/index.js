import 'dotenv/config'
import { createServer as createHttpServer } from 'node:http'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JsonStateRepository } from './infrastructure/jsonStateRepository.js'
import { createApiHandler } from './http/api.js'
import { ShiftService } from './application/shiftService.js'
import { AuthService } from './application/authService.js'
import { createInitialState } from '../shared/balancing.js'
import pg from 'pg'
import { PostgresJsonRepository } from './infrastructure/postgresJsonRepository.js'

const root = resolve(fileURLToPath(new URL('../', import.meta.url)))
const production = process.argv.includes('--production')
const port = Number(process.env.PORT ?? 5173)
const stateFile = process.env.DATA_FILE ? resolve(process.env.DATA_FILE) : resolve(root, 'server/data/station-state.json')
const authFile = process.env.AUTH_FILE ? resolve(process.env.AUTH_FILE) : resolve(root, 'server/data/auth-state.json')
const usePostgres = Boolean(process.env.DATABASE_URL || process.env.PGHOST)
const pgPool = usePostgres ? new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  host: process.env.PGHOST,
  port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
}) : null
const authRepository = usePostgres
  ? new PostgresJsonRepository({ key: 'auth-state', pool: pgPool })
  : new JsonStateRepository(authFile, () => ({ users: [], sessions: [] }))
if (usePostgres) await authRepository.initialize(() => ({ users: [], sessions: [] }))
const authService = new AuthService(authRepository)
const shiftServices = new Map()

async function getShiftService(siteLocation) {
  const normalizedSite = String(siteLocation).trim().normalize('NFKC').toLowerCase()
  if (!shiftServices.has(normalizedSite)) {
    const siteHash = createHash('sha256').update(normalizedSite).digest('hex').slice(0, 20)
    const isDefaultStation = normalizedSite === 'kampala north'
    const siteFile = process.env.DATA_FILE
      ? stateFile
      : isDefaultStation ? stateFile : resolve(root, 'server/data/sites', `${siteHash}.json`)
    const createSiteState = () => {
      const state = createInitialState()
      state.station.name = siteLocation
      return state
    }
    const repository = usePostgres
      ? new PostgresJsonRepository({ key: `station-state:${normalizedSite}`, pool: pgPool })
      : new JsonStateRepository(siteFile, createSiteState)
    if (usePostgres) await repository.initialize(createSiteState)
    shiftServices.set(normalizedSite, new ShiftService(repository))
  }
  return shiftServices.get(normalizedSite)
}

let vite
if (!production) {
  const { createServer } = await import('vite')
  vite = await createServer({
    root,
    configFile: resolve(root, 'vite.config.js'),
    server: { middlewareMode: true, hmr: { port: Number(process.env.HMR_PORT ?? port + 1) } },
    appType: 'spa',
  })
}

const api = createApiHandler(authService, getShiftService, { secureCookie: process.env.COOKIE_SECURE === 'true' })
const server = createHttpServer(async (request, response) => {
  if (request.url?.startsWith('/api/')) return api(request, response)
  if (!production) {
    return vite.middlewares(request, response, (error) => {
      if (error) {
        response.statusCode = 500
        response.end('Development server error.')
      } else if (!response.writableEnded) {
        response.statusCode = 404
        response.end('Not found')
      }
    })
  }
  return serveBuild(request, response)
})

server.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log(`SHIFTS ${production ? 'production' : 'development'} server listening at http://localhost:${port}`)
  console.log('Station and account data are stored under server/data.')
})

async function serveBuild(request, response) {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
  let filePath = resolve(root, 'dist', `.${pathname === '/' ? '/index.html' : pathname}`)
  if (!filePath.startsWith(resolve(root, 'dist') + sep)) {
    response.writeHead(400).end('Invalid path')
    return
  }
  try {
    if (!(await stat(filePath)).isFile()) filePath = resolve(root, 'dist/index.html')
  } catch {
    filePath = resolve(root, 'dist/index.html')
  }
  try {
    await access(filePath)
    const contentTypes = { '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.ico': 'image/x-icon', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' }
    response.writeHead(200, { 'content-type': contentTypes[extname(filePath)] ?? 'application/octet-stream' })
    createReadStream(filePath).pipe(response)
  } catch {
    response.writeHead(404).end('Build not found. Run npm run build first.')
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await vite?.close()
    server.close(async () => {
    await pgPool?.end()
    process.exit(0)
  })
  })
}
