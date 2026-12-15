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

function read(id) {
  return run([files, parts], 'readonly', (tx, done, guard) => {
    const get = tx.objectStore(files).get(id)
    get.onsuccess = guard(() => {
      const info = get.result
      if (!info) throw problem('找不到这段视频，可能已经删除或被清理。')
      const invalid = () => problem('这段视频的数据不完整，请先保留当前页面。')
      if (!info.size) throw invalid()
      const blobs = []
      let offset = 0
      function next() {
        const req = tx.objectStore(parts).get([id, offset])
        req.onsuccess = guard(() => {
          const buffer = req.result
          if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== Math.min(PART, info.size - offset)) throw invalid()
          // Materialize one part at a time, so the final File can reuse Blob backing stores.
          blobs.push(new Blob([buffer]))
          offset += buffer.byteLength
          if (offset < info.size) return next()
          done(new File(blobs, info.name, { type: 'video/mp4', lastModified: info.createdAt }))
        })
      }
      next()
    })
  })
}

function verifyCommit(info) {
  // Check the committed metadata and the complete ordered set of part offsets
  // on a new connection. The atomic write checked each exact length already.
  return run([files, parts], 'readonly', (tx, done, guard) => {
    const invalid = () => problem('无法确认本机副本是否完整，请先保留当前页面，稍后重试。')
    const get = tx.objectStore(files).get(info.id)
    get.onsuccess = guard(() => {
      if (get.result?.size !== info.size || get.result.name !== info.name) throw invalid()
      const keys = tx.objectStore(parts).openKeyCursor(range(info.id))
      let offset = 0
      keys.onsuccess = guard(() => {
        const cursor = keys.result
        if (!cursor) {
          if (offset !== info.size) throw invalid()
          return done(get.result)
        }
        if (offset >= info.size || cursor.key[1] !== offset) throw invalid()
        offset += Math.min(PART, info.size - offset)
        cursor.continue()
      })
    })
  })
}

const range = id => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER])

async function persist(file, progress) {
  // Keep the v1 key layout and 2 MiB ArrayBuffers. Blob slices and synchronous
  // reads stay entirely in a dedicated worker, with only one part in flight.
  const reader = typeof FileReaderSync === 'function' ? new FileReaderSync() : null
  const bytes = reader ? null : await bytesOf(file)
  function chunk(start) {
    const end = Math.min(start + PART, file.size)
    const data = reader ? reader.readAsArrayBuffer(file.slice(start, end)) : bytes.slice(start, end)
    if (data.byteLength !== end - start) throw problem('视频读取不完整，请重试。')
    return data
  }
  const advanced = start => progress(.97 * Math.min(1, (start + PART) / file.size))
  const info = await run([files, parts], 'readwrite', (tx, done, guard) => {
    const index = tx.objectStore(files), data = tx.objectStore(parts)
    // Match existing v1 entries by name and size, independent of the old SHA
    // or fallback key. Compare bytes only on a potential duplicate.
    const find = index.openCursor()
    find.onsuccess = guard(() => {
      const cursor = find.result
      if (cursor && (cursor.value.name !== file.name || cursor.value.size !== file.size)) {
        cursor.continue()
        return
      }
      if (cursor) {
        const existing = cursor.value
        function compare(start) {
          const get = data.get([existing.id, start])
          get.onsuccess = guard(() => {
            const stored = get.result
            const input = new Uint8Array(chunk(start))
            if (stored?.byteLength !== input.length) throw problem('无法确认本机副本是否完整，请先保留当前页面。')
            const saved = new Uint8Array(stored)
            for (let n = 0; n < input.length; n++) {
              if (input[n] !== saved[n]) { cursor.continue(); return }
            }
            advanced(start)
            if (start + PART < file.size) compare(start + PART)
            else done(existing)
          })
        }
        compare(0)
        return
      }
      const id = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
      const meta = { id, name: file.name, size: file.size, createdAt: Date.now() }
      function write(start) {
        const put = data.add(chunk(start), [id, start])
        put.onsuccess = guard(() => {
          advanced(start)
          if (start + PART < file.size) write(start + PART)
          else { index.add(meta); done(meta) }
        })
      }
      write(0)
    })
  })
  return verifyCommit(info)
}

if (typeof DedicatedWorkerGlobalScope !== 'undefined' && self instanceof DedicatedWorkerGlobalScope) {
  self.onmessage = async ({data}) => {
    try { self.postMessage({ info: await persist(data, progress => self.postMessage({ progress })) }) }
    catch (error) { self.postMessage({ error: explain(error).message }) }
  }
  self.postMessage({ ready: true })
}

function offload(file, onProgress) {
  return new Promise((resolve, reject) => {
    let worker, timer, writing = false, finished = false
    function finish(error, info) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      worker?.terminate()
      if (error) reject(explain(error))
      else resolve(info)
    }
    function progress(value) {
      if (finished) return
      clearTimeout(timer)
      timer = setTimeout(() => finish(problem('保存时间过长，请保留当前页面，再到作品里确认。')), 40000)
      onProgress(value)
    }
    function fallback() {
      if (finished) return
      // Older WebViews may not implement module workers. Only fall back before
      // a transaction starts, never retry an ambiguous commit automatically.
      if (writing) return finish(problem('本机保存中断，请先保留当前页面，再到作品里确认。'))
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null
        worker.terminate()
        worker = null
      }
      progress(0)
      persist(file, progress).then(info => finish(null, info), error => finish(error))
    }
    try {
      worker = new Worker(import.meta.url, { type: 'module' })
      timer = setTimeout(fallback, 3000)
      worker.onerror = event => { event.preventDefault(); fallback() }
      worker.onmessageerror = fallback
      worker.onmessage = ({data}) => {
        if (finished) return
        if (data.ready) {
          progress(0)
          try { worker.postMessage(file); writing = true } catch { fallback() }
          return
        }
        if (typeof data.progress === 'number') return progress(data.progress)
        if (data.error) finish(problem(data.error))
        else if (data.info?.size === file.size && data.info.id) finish(null, data.info)
        else finish(problem('无法确认本机副本，请先保留当前页面。'))
      }
    } catch { fallback() }
  })
}

export async function storeVideo(file, onProgress = () => {}) {
  if (!file?.size || !file.name || file.type !== 'video/mp4') throw problem('请先生成完整的 MP4 视频。')
  let previous = -1
  function report(value) {
    if (value <= previous) return
    previous = value
    // A UI callback must not invalidate an otherwise successful transaction.
    try { onProgress(value) } catch {}
  }
  report(0)
  const info = await offload(file, report)
  report(1)
  return info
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
    tx.objectStore(parts).delete(range(id))
  })
}
