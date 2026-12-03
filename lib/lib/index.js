/**
 * dsh-ui-local-profile — host half.
 *
 * A local display profile for the DSH sidebar account footer. The account
 * footer itself is owned by the official account plugin: its name and picture
 * come from the DeepSeek Platform profile, and that profile has no editable
 * surface in DSH. This plugin therefore keeps a *local* display name and
 * avatar and lets the browser half cover the footer with them.
 *
 * The browser cannot persist files, so the override lives here: one profile
 * JSON and one image under `~/.dsh/state/local-profile`. The browser half talks
 * to it over a loopback, same-origin route; this store survives an app restart
 * (the desktop host binds a fresh random port on every launch, so browser
 * storage would not) and is shared by the coding window and the Router window.
 *
 * Routes (loopback, same-origin only unless noted):
 *   GET /dsh-ui-local-profile/api/profile   read the current override
 *   PUT /dsh-ui-local-profile/api/profile   save the name and/or avatar
 *   GET /dsh-ui-local-profile/avatar?v=…    serve the stored picture
 *
 * Nothing here touches the DeepSeek account: no credential is read and no
 * request leaves the machine.
 */

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const name = 'dsh-ui-local-profile'
export const inject = ['webServer']

/** Host half version; kept in step with package.json and the browser half. */
export const VERSION = '0.1.0'

/** Prefix the browser half uses for every request. */
const ROUTE = '/dsh-ui-local-profile'
/** Header a same-origin browser request must carry; a cross-site form cannot add it. */
const HEADER = 'x-dsh-local-profile'

/** Longest display name accepted, in Unicode code points. */
const MAX_NAME = 24
/** Largest stored picture; the browser half downscales well below this. */
const MAX_AVATAR_BYTES = 512 * 1024
/** Largest accepted request body (a base64 picture plus JSON). */
const MAX_BODY_BYTES = 1024 * 1024

/** DSH state root, matching the other local plugins' convention. */
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const STATE_DIR = join(DSH_HOME, 'state', 'local-profile')
const META_PATH = join(STATE_DIR, 'profile.json')
const AVATAR_PATH = join(STATE_DIR, 'avatar')

/** Picture MIME types the browser may upload. */
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

class HttpError extends Error {
  /** @param status - HTTP status to answer with. @param message - safe, client-facing reason. */
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** @returns the stored override, or empty defaults when nothing is saved. */
async function readMeta() {
  try {
    const value = JSON.parse(await readFile(META_PATH, 'utf8'))
    const avatar = value?.avatar
    return {
      name: typeof value?.name === 'string' ? value.name : '',
      avatar: typeof avatar?.mime === 'string' && Number.isFinite(avatar?.revision)
        ? { mime: avatar.mime, revision: avatar.revision }
        : null,
    }
  } catch {
    // Missing file, unreadable file or corrupted JSON all mean "no override".
    return { name: '', avatar: null }
  }
}

/** @param meta - stored override. @returns the wire view the browser half reads. */
function profileView(meta) {
  return {
    version: VERSION,
    name: meta.name,
    avatar: meta.avatar === null ? null : {
      url: `${ROUTE}/avatar?v=${meta.avatar.revision}`,
      revision: meta.avatar.revision,
    },
  }
}

/** Write the profile JSON atomically, so a crash cannot truncate it. */
async function writeMeta(meta) {
  await mkdir(STATE_DIR, { recursive: true, mode: 0o700 })
  const temporary = `${META_PATH}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temporary, `${JSON.stringify(meta, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, META_PATH)
}

/** Remove characters that would break layout or create multiple visible lines. */
function sanitizeName(value) {
  return value.replace(/[\u0000-\u001f\u007f]/gu, ' ').replace(/\s+/gu, ' ').trim()
}

/** @returns the detected picture type, or undefined for bytes we refuse to serve. */
function sniffMime(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  const gif = bytes.length >= 6 ? bytes.toString('ascii', 0, 6) : ''
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'image/gif'
  return undefined
}

/** Decode one `data:image/…;base64,…` picture and check its real bytes. */
function decodeAvatar(value) {
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/u.exec(value)
  if (match === null) throw new HttpError(415, '头像只支持 PNG、JPEG、WebP 或 GIF')
  const mime = match[1]
  if (!IMAGE_TYPES.has(mime)) throw new HttpError(415, '头像只支持 PNG、JPEG、WebP 或 GIF')
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length === 0) throw new HttpError(415, '头像内容为空')
  if (bytes.length > MAX_AVATAR_BYTES) throw new HttpError(413, '头像文件太大，请换一张更小的图片')
  const sniffed = sniffMime(bytes)
  if (sniffed === undefined || sniffed !== mime) throw new HttpError(415, '头像内容与格式不符')
  return { mime, bytes }
}

/** Save the editable fields the request names; omitted fields keep their stored value. */
async function saveProfile(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, '请求格式不正确')
  const hasName = Object.prototype.hasOwnProperty.call(body, 'name')
  const hasAvatar = Object.prototype.hasOwnProperty.call(body, 'avatarDataUrl')
  if (!hasName && !hasAvatar) throw new HttpError(400, '没有可保存的字段')

  const meta = await readMeta()
  let name = meta.name
  if (hasName) {
    if (typeof body.name !== 'string') throw new HttpError(400, '名称格式不正确')
    name = sanitizeName(body.name)
    if ([...name].length > MAX_NAME) throw new HttpError(400, `名称最多 ${MAX_NAME} 个字符`)
  }

  let avatar = meta.avatar
  if (hasAvatar) {
    if (body.avatarDataUrl === null) {
      avatar = null
      await rm(AVATAR_PATH, { force: true })
    } else {
      if (typeof body.avatarDataUrl !== 'string') throw new HttpError(400, '头像格式不正确')
      const picture = decodeAvatar(body.avatarDataUrl)
      await mkdir(STATE_DIR, { recursive: true, mode: 0o700 })
      const temporary = `${AVATAR_PATH}.${process.pid}.${Date.now()}.tmp`
      await writeFile(temporary, picture.bytes, { mode: 0o600 })
      await rename(temporary, AVATAR_PATH)
      avatar = { mime: picture.mime, revision: Date.now() }
    }
  }

  const next = { name, avatar }
  await writeMeta(next)
  return profileView(next)
}

/** Read one JSON body within the size budget. */
async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk)
    size += bytes.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, '请求太大')
    chunks.push(bytes)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, '请求不是 JSON')
  }
}

/** @returns whether the request targets this loopback origin. */
function sameHost(req, port) {
  const host = req.headers.host
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false
  const origin = req.headers.origin
  return origin === undefined || origin === `http://${host}`
}

/** @returns whether this is a same-origin browser request allowed to write. */
function sameOrigin(req, port) {
  return sameHost(req, port) && req.headers[HEADER] === '1'
}

/** Answer with JSON and the no-store policy every profile read needs. */
function json(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

/** Serve the stored picture to an `<img>` request from this page. */
async function serveAvatar(req, res, port) {
  if (!sameHost(req, port)) {
    res.writeHead(403)
    res.end()
    return
  }
  const meta = await readMeta()
  if (meta.avatar === null) {
    res.writeHead(404)
    res.end()
    return
  }
  let bytes
  try {
    bytes = await readFile(AVATAR_PATH)
  } catch {
    res.writeHead(404)
    res.end()
    return
  }
  if (sniffMime(bytes) !== meta.avatar.mime) {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, {
    'content-type': meta.avatar.mime,
    'content-length': bytes.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(bytes)
}

/** @param ctx - host plugin context with the Web server service. */
export function apply(ctx) {
  const handler = async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith(`${ROUTE}/`)) {
      res.writeHead(404)
      res.end()
      return
    }
    try {
      if (req.method === 'GET' && url.pathname === `${ROUTE}/avatar`) {
        await serveAvatar(req, res, ctx.webServer.port)
        return
      }
      if (!sameOrigin(req, ctx.webServer.port)) {
        json(res, 403, { error: 'Same-origin request required' })
        return
      }
      if (req.method === 'GET' && url.pathname === `${ROUTE}/api/profile`) {
        json(res, 200, profileView(await readMeta()))
        return
      }
      if (req.method === 'PUT' && url.pathname === `${ROUTE}/api/profile`) {
        json(res, 200, await saveProfile(await readBody(req)))
        return
      }
      json(res, 404, { error: 'Unknown local profile operation' })
    } catch (error) {
      json(res, error instanceof HttpError ? error.status : 500, {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: ROUTE, handler }), 'dsh-ui-local-profile: routes')
  ctx.logger.info('dsh-ui-local-profile: local display profile ready (v%s)', VERSION)
}
