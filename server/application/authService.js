import { createHash, randomBytes, scrypt as callbackScrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(callbackScrypt)
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

export class AuthError extends Error {
  constructor(message, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

export class AuthService {
  constructor(repository) {
    this.repository = repository
    this.pendingWrite = Promise.resolve()
  }

  async signUp({ name, email, password, siteLocation }) {
    return this.serialize(async () => {
      const cleanName = String(name ?? '').trim()
      const cleanEmail = normalizeEmail(email)
      const cleanLocation = String(siteLocation ?? '').trim()
      if (cleanName.length < 2 || cleanName.length > 100) throw new AuthError('Enter your full name (2 to 100 characters).')
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new AuthError('Enter a valid email address.')
      if (String(password ?? '').length < 10) throw new AuthError('Password must be at least 10 characters.')
      if (cleanLocation.length < 2 || cleanLocation.length > 120) throw new AuthError('Enter your station site location (2 to 120 characters).')

      const state = await this.repository.load()
      if (state.users.some((user) => user.email === cleanEmail)) throw new AuthError('An account with that email already exists.', 409)
      const salt = randomBytes(16).toString('hex')
      const passwordHash = (await scrypt(password, salt, 64)).toString('hex')
      const user = {
        id: randomBytes(16).toString('hex'),
        name: cleanName,
        email: cleanEmail,
        siteLocation: cleanLocation,
        passwordSalt: salt,
        passwordHash,
        createdAt: new Date().toISOString(),
      }
      state.users.push(user)
      const session = newSession(user.id)
      state.sessions.push(session.record)
      await this.repository.save(state)
      return { user: publicProfile(user), token: session.token }
    })
  }

  async signIn({ email, password }) {
    return this.serialize(async () => {
      const state = await this.repository.load()
      const user = state.users.find((item) => item.email === normalizeEmail(email))
      if (!user || typeof password !== 'string') throw invalidCredentials()
      const suppliedHash = await scrypt(password, user.passwordSalt, 64)
      const storedHash = Buffer.from(user.passwordHash, 'hex')
      if (storedHash.length !== suppliedHash.length || !timingSafeEqual(storedHash, suppliedHash)) throw invalidCredentials()
      state.sessions = state.sessions.filter((session) => session.expiresAt > Date.now())
      const session = newSession(user.id)
      state.sessions.push(session.record)
      await this.repository.save(state)
      return { user: publicProfile(user), token: session.token }
    })
  }

  async authenticate(token) {
    if (!token) return null
    const state = await this.repository.load()
    const tokenHash = hashToken(token)
    const session = state.sessions.find((item) => item.tokenHash === tokenHash && item.expiresAt > Date.now())
    const user = session && state.users.find((item) => item.id === session.userId)
    return user ? publicProfile(user) : null
  }

  async listUsers(siteLocation) {
    const state = await this.repository.load()
    return state.users
      .filter((user) => user.siteLocation === siteLocation)
      .map(publicProfile)
  }

  async signOut(token) {
    if (!token) return
    await this.serialize(async () => {
      const state = await this.repository.load()
      const tokenHash = hashToken(token)
      state.sessions = state.sessions.filter((session) => session.tokenHash !== tokenHash)
      await this.repository.save(state)
    })
  }

  serialize(operation) {
    const result = this.pendingWrite.then(operation, operation)
    this.pendingWrite = result.catch(() => {})
    return result
  }
}

export function publicProfile(user) {
  return { id: user.id, name: user.name, email: user.email, siteLocation: user.siteLocation, createdAt: user.createdAt }
}

function newSession(userId) {
  const token = randomBytes(32).toString('base64url')
  return {
    token,
    record: { userId, tokenHash: hashToken(token), expiresAt: Date.now() + SESSION_TTL_MS },
  }
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase()
}

function invalidCredentials() {
  return new AuthError('Email or password is incorrect.', 401)
}
