import { AuthError } from '../application/authService.js'
import { ShiftError } from '../application/shiftService.js'

const MAX_BODY_BYTES = 5 * 1024 * 1024
const SESSION_COOKIE = 'shifts_session'
const SESSION_MAX_AGE = 30 * 24 * 60 * 60

export function createApiHandler(authService, getShiftService, { secureCookie = false } = {}) {
  return async function handleApi(request, response) {
    try {
      const url = new URL(request.url, 'http://localhost')
      if (request.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(response, 200, { ok: true })
      }

      const token = readCookie(request.headers.cookie, SESSION_COOKIE)
      if (request.method === 'POST' && url.pathname === '/api/auth/signup') {
        const result = await authService.signUp(await readJson(request))
        setSessionCookie(response, result.token, secureCookie)
        return sendJson(response, 201, { profile: result.user })
      }
      if (request.method === 'POST' && url.pathname === '/api/auth/signin') {
        const result = await authService.signIn(await readJson(request))
        setSessionCookie(response, result.token, secureCookie)
        return sendJson(response, 200, { profile: result.user })
      }
      if (request.method === 'POST' && url.pathname === '/api/auth/signout') {
        await authService.signOut(token)
        response.setHeader('set-cookie', clearSessionCookie(secureCookie))
        return sendJson(response, 200, { ok: true })
      }

      const profile = await authService.authenticate(token)
      if (!profile && request.method === 'GET' && url.pathname === '/api/auth/profile') return sendJson(response, 200, { profile: null })
      if (!profile) return sendJson(response, 401, { error: 'Sign in to access this station.' })
      if (request.method === 'GET' && url.pathname === '/api/auth/profile') return sendJson(response, 200, { profile })
      if (request.method === 'GET' && url.pathname === '/api/auth/users') {
        return sendJson(response, 200, { users: await authService.listUsers(profile.siteLocation) })
      }
      const shiftService = await getShiftService(profile.siteLocation)
      if (request.method === 'GET' && url.pathname === '/api/state') {
        return sendJson(response, 200, await shiftService.getState())
      }
      if (request.method === 'PUT' && url.pathname === '/api/state') {
        return sendJson(response, 200, await shiftService.updateState(await readJson(request)))
      }
      if (request.method === 'POST' && url.pathname === '/api/shifts/close') {
        return sendJson(response, 200, await shiftService.closeShift(profile.id))
      }
      if (request.method === 'POST' && url.pathname === '/api/shifts/start') {
        return sendJson(response, 200, await shiftService.startShift(await readJson(request)))
      }
      const archiveMatch = url.pathname.match(/^\/api\/shifts\/([^/]+)$/)
      if (request.method === 'PUT' && archiveMatch) {
        return sendJson(response, 200, await shiftService.updateArchivedShift(decodeURIComponent(archiveMatch[1]), await readJson(request), profile.id))
      }
      return sendJson(response, 404, { error: 'API route not found.' })
    } catch (error) {
      const status = error instanceof AuthError || error instanceof ShiftError ? error.statusCode : error.statusCode ?? 500
      return sendJson(response, status, { error: status === 500 ? 'The server could not complete this request.' : error.message })
    }
  }
}

function readCookie(header = '', name) {
  const prefix = `${name}=`
  const value = header.split(';').map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(prefix))
  return value?.slice(prefix.length) ?? ''
}

function setSessionCookie(response, token, secure) {
  response.setHeader('set-cookie', `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MAX_AGE}${secure ? '; Secure' : ''}`)
}

function clearSessionCookie(secure) {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure ? '; Secure' : ''}`
}

async function readJson(request) {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
      const error = new Error('Request body is too large.')
      error.statusCode = 413
      throw error
    }
  }
  try {
    return JSON.parse(body || '{}')
  } catch {
    const error = new Error('Request body must be valid JSON.')
    error.statusCode = 400
    throw error
  }
}

function sendJson(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(payload))
}
