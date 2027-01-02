async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  })
  const result = await response.json()
  if (!response.ok) {
    const error = new Error(result.error ?? `Request failed (${response.status})`)
    error.status = response.status
    throw error
  }
  return result
}

export const signUp = (profile) => request('/api/auth/signup', { method: 'POST', body: JSON.stringify(profile) })
export const signIn = (credentials) => request('/api/auth/signin', { method: 'POST', body: JSON.stringify(credentials) })
export const signOut = () => request('/api/auth/signout', { method: 'POST', body: '{}' })
export const loadProfile = () => request('/api/auth/profile')
export const loadUsers = () => request('/api/auth/users')
export const loadState = () => request('/api/state')
export const saveState = (state) => request('/api/state', { method: 'PUT', body: JSON.stringify(state) })
export const closeShift = () => request('/api/shifts/close', { method: 'POST', body: '{}' })
export const startShift = (shift) => request('/api/shifts/start', { method: 'POST', body: JSON.stringify(shift) })
export const updateArchivedShift = (shiftId, snapshot) => request(`/api/shifts/${encodeURIComponent(shiftId)}`, { method: 'PUT', body: JSON.stringify(snapshot) })
