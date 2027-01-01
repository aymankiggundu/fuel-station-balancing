import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AuthService } from '../server/application/authService.js'
import { ShiftService } from '../server/application/shiftService.js'
import { createApiHandler } from '../server/http/api.js'
import { JsonStateRepository } from '../server/infrastructure/jsonStateRepository.js'

test('station routes require a cookie session and expose only a public site profile', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'shifts-api-test-'))
  const server = createServer()
  try {
    const resolvedSites = []
    const authRepository = new JsonStateRepository(join(directory, 'auth.json'), () => ({ users: [], sessions: [] }))
    const stateRepository = new JsonStateRepository(join(directory, 'station.json'))
    const authService = new AuthService(authRepository)
    const shiftService = new ShiftService(stateRepository)
    server.on('request', createApiHandler(authService, (siteLocation) => {
      resolvedSites.push(siteLocation)
      return shiftService
    }))
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const origin = `http://127.0.0.1:${server.address().port}`

    const guestProfile = await fetch(`${origin}/api/auth/profile`)
    assert.deepEqual(await guestProfile.json(), { profile: null })
    const blocked = await fetch(`${origin}/api/state`)
    assert.equal(blocked.status, 401)

    const signup = await fetch(`${origin}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Test Manager', email: 'manager@test.local', password: 'a-secure-test-password', siteLocation: 'East Station' }),
    })
    assert.equal(signup.status, 201)
    const cookie = signup.headers.get('set-cookie')
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /SameSite=Strict/)
    const signupBody = await signup.json()
    assert.equal(signupBody.profile.siteLocation, 'East Station')
    assert.equal('passwordHash' in signupBody.profile, false)

    const state = await fetch(`${origin}/api/state`, { headers: { cookie: cookie.split(';')[0] } })
    assert.equal(state.status, 200)
    assert.equal((await state.json()).shift.status, 'open')
    assert.ok(resolvedSites.includes('East Station'))

    await fetch(`${origin}/api/auth/signout`, { method: 'POST', headers: { cookie: cookie.split(';')[0] } })
    const signedOut = await fetch(`${origin}/api/state`, { headers: { cookie: cookie.split(';')[0] } })
    assert.equal(signedOut.status, 401)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  }
})
