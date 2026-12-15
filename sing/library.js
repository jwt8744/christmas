// Origin-local MP4 library. Only the index is read when listing recordings.
// ArrayBuffer parts avoid Blob serialization issues in older mobile WebViews.
const DB = 'first-listener-videos'
const PART = 2 * 1024 * 1024
const files = 'videos', parts = 'parts'

function problem(message) {
  const error = new Error(message)
  error.name = 'LibraryError'
  return error
}

function explain(error) {
  if (error?.name === 'LibraryError') return error
  if (error?.name === 'QuotaExceededError' || /quota|disk full|no space/i.test(error?.message)) {
    return problem('本机存储空间不足。请先保留这个页面，腾出空间后再试。')
  }
  if (['SecurityError', 'NotAllowedError', 'InvalidStateError'].includes(error?.name)) {
    return problem('当前页面无法使用本机存储，请检查存储权限或是否开启了无痕模式。')
  }
  return problem('本机存储读写失败，请检查剩余空间后重试。')
}

function open() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) throw problem('当前页面不支持本机存储。')
    const req = indexedDB.open(DB, 1)
    let expired = false
    const timeout = setTimeout(() => {
      expired = true
      reject(problem('打开本机存储超时，请稍后重试。'))
    }, 12000)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(files, { keyPath: 'id' })
      req.result.createObjectStore(parts)
    }
    req.onblocked = () => {
      expired = true
      clearTimeout(timeout)
      reject(problem('本机存储被其他页面占用，请关闭重复打开的录音室后重试。'))
    }
    req.onerror = () => { clearTimeout(timeout); reject(req.error) }
    req.onsuccess = () => {
      clearTimeout(timeout)
      if (expired) return req.result.close()
      req.result.onversionchange = () => req.result.close()
      resolve(req.result)
    }
  })
}

// Resolve only on transaction completion, not on an individual put's success.
// The first failed request often has a more useful error than the later abort.
async function run(stores, mode, work) {
  let db
  try {
    db = await open()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode, { durability: 'strict' })
      let result, failure
      tx.onerror = event => { if (!failure) failure = event.target.error }
      tx.onabort = () => reject(failure || tx.error)
      tx.oncomplete = () => resolve(result)
      const guard = action => () => {
        try { action() } catch (error) {
          if (!failure) failure = error
          try { tx.abort() } catch { reject(failure) }
        }
      }
      guard(() => work(tx, value => { result = value }, guard))()
    })
  } catch (error) {
    throw explain(error)
  } finally {
    db?.close()
  }
}

async function bytesOf(file) {
  try {
    if (file.arrayBuffer) return await file.arrayBuffer()
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reader.onabort = () => reject(reader.error)
      reader.readAsArrayBuffer(file)
    })
  } catch {
    throw problem('视频文件读取失败，请保留当前页面再试一次。')
  }
}

async function identity(file, bytes) {
  // Repeated taps and simultaneous saves map to one entry. Compare actual bytes
  // on readback as well, so a fallback name collision never overwrites a take.
  try {
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join('')
  } catch {
    return file.name + '/' + file.size
  }
}

function read(id, expected) {
  return run([files, parts], 'readonly', (tx, done, guard) => {
    const get = tx.objectStore(files).get(id)
    get.onsuccess = guard(() => {
      const info = get.result
      if (!info) throw problem('找不到这段视频，可能已经删除或被清理。')
      const invalid = () => problem('这段视频的数据不完整，请先保留当前页面。')
      if (!info.size || (expected && expected.length !== info.size)) throw invalid()
      const buffers = []
      let offset = 0
      function next() {
        const req = tx.objectStore(parts).get([id, offset])
        req.onsuccess = guard(() => {
          const buffer = req.result
          if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== Math.min(PART, info.size - offset)) throw invalid()
          if (expected) {
            const data = new Uint8Array(buffer)
            for (let i = 0; i < data.length; i++) {
              if (data[i] !== expected[offset + i]) throw invalid()
            }
          } else buffers.push(buffer)
          offset += buffer.byteLength
          if (offset < info.size) return next()
          done(expected ? info : new File(buffers, info.name, { type: 'video/mp4', lastModified: info.createdAt }))
        })
      }
      next()
    })
  })
}

export async function storeVideo(file) {
  if (!file?.size || !file.name || file.type !== 'video/mp4') throw problem('请先生成完整的 MP4 视频。')
  const bytes = await bytesOf(file)
  if (bytes.byteLength !== file.size) throw problem('视频读取不完整，请重试。')
  const id = await identity(file, bytes)
  const info = { id, name: file.name, size: file.size, createdAt: Date.now() }
  await run([files, parts], 'readwrite', (tx, done, guard) => {
    const index = tx.objectStore(files)
    const get = index.get(id)
    get.onsuccess = guard(() => {
      if (get.result) return
      const data = tx.objectStore(parts)
      let offset = 0
      function write() {
        const put = data.put(bytes.slice(offset, offset + PART), [id, offset])
        offset += PART
        put.onsuccess = guard(() => {
          if (offset < file.size) write()
          else index.add(info)
        })
      }
      write()
    })
  })
  // Reopen the database independently, then verify every part before reporting
  // success. This verifies the local copy, not a download to the device album.
  try { return await read(id, new Uint8Array(bytes)) }
  catch { throw problem('无法确认本机副本是否完整，请先保留当前页面，稍后重试。') }
}

export async function listVideos() {
  return run([files], 'readonly', (tx, done, guard) => {
    const items = []
    const req = tx.objectStore(files).openCursor()
    req.onsuccess = guard(() => {
      const cursor = req.result
      if (!cursor) return done(items.sort((a,b) => b.createdAt - a.createdAt))
      items.push(cursor.value)
      cursor.continue()
    })
  })
}

export async function loadVideo(id) {
  return read(id)
}

export async function removeVideo(id) {
  await run([files, parts], 'readwrite', tx => {
    tx.objectStore(files).delete(id)
    tx.objectStore(parts).delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]))
  })
}
