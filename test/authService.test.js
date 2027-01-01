import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AuthError, AuthService } from '../server/application/authService.js'
import { JsonStateRepository } from '../server/infrastructure/jsonStateRepository.js'

async function temporaryAuth(operation) {
  const directory = await mkdtemp(join(tmpdir(), 'shifts-auth-test-'))
  try {
    const repository = new JsonStateRepository(join(directory, 'accounts.json'), () => ({ users: [], sessions: [] }))
    await operation(new AuthService(repository), repository)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

const credentials = { name: 'Aymen Manager', email: 'AYMEN@example.com', password: 'a-secure-test-password', siteLocation: 'Kampala North' }

test('signup returns a profile with site location and stores only a password hash', async () => {
  await temporaryAuth(async (auth, repository) => {
    const result = await auth.signUp(credentials)
    assert.equal(result.user.siteLocation, 'Kampala North')
    assert.equal(result.user.email, 'aymen@example.com')
    assert.ok(result.token)
    const state = await repository.load()
    assert.notEqual(state.users[0].passwordHash, credentials.password)
    assert.equal(state.sessions[0].tokenHash.length, 64)
    assert.deepEqual(await auth.authenticate(result.token), result.user)
  })
})

test('signin rejects bad credentials and signout revokes the session', async () => {
  await temporaryAuth(async (auth) => {
    const signup = await auth.signUp(credentials)
    await assert.rejects(auth.signIn({ email: credentials.email, password: 'wrong-password-123' }), (error) => error instanceof AuthError && error.statusCode === 401)
    const signin = await auth.signIn({ email: credentials.email, password: credentials.password })
    assert.equal(signin.user.id, signup.user.id)
    assert.ok(await auth.authenticate(signin.token))
    await auth.signOut(signin.token)
    assert.equal(await auth.authenticate(signin.token), null)
  })
})

test('signup validates profile fields and duplicate email addresses', async () => {
  await temporaryAuth(async (auth) => {
    await assert.rejects(auth.signUp({ ...credentials, siteLocation: '' }), (error) => error instanceof AuthError && error.statusCode === 400)
    await auth.signUp(credentials)
    await assert.rejects(auth.signUp(credentials), (error) => error instanceof AuthError && error.statusCode === 409)
  })
})
