import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createInitialState } from '../../shared/balancing.js'

export class JsonStateRepository {
  constructor(filePath, createInitialDocument = createInitialState) {
    this.filePath = filePath
    this.createInitialDocument = createInitialDocument
  }

  async load() {
    try {
      return JSON.parse(await readFile(this.filePath, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      const initialState = this.createInitialDocument()
      await this.save(initialState)
      return initialState
    }
  }

  async save(state) {
    await mkdir(dirname(this.filePath), { recursive: true })
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`
    await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    await rename(temporaryPath, this.filePath)
    return state
  }
}
