/**
 * dsh-ui-local-profile — client half.
 *
 * Adds a 「个人资料」 page to the official Settings dialog and covers the
 * sidebar account footer with the saved local display name and avatar. The
 * footer itself belongs to the official account plugin and reads the DeepSeek
 * Platform profile; that profile is not editable in DSH, so this plugin keeps a
 * local override instead. The Host half owns the store; this half only reads
 * and writes it through the loopback route.
 *
 * The coverage is deliberately presentation-only: the account button keeps its
 * aria-label, menu and account behavior; only the visible label text and the
 * picture in its avatar slot change. A mutation observer re-applies the
 * override when the account menu re-renders.
 */

window.__ModuleLoader__.load({
  id: 'dsh-ui-local-profile',
  factory: (require) => {
const React = require('react')
const h = React.createElement
const VERSION = '0.1.0'

const API = '/dsh-ui-local-profile/api/profile'
const HEADER = 'x-dsh-local-profile'
const MAX_NAME = 24
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
const AVATAR_EDGE = 256
/** Compressed data URL budget; the Host accepts at most 512 KiB of decoded bytes. */
const MAX_DATA_URL_CHARS = 600000
/** How often an open window re-reads the Host store, for changes made in the other window. */
const REFRESH_MS = 15000
/** Debounce for re-applying the override after the account footer re-renders. */
const SYNC_DEBOUNCE_MS = 40

const CSS = `
  /* The account footer's avatar slot is a 24px circle owned by the official
     account plugin. The local picture covers its current content; the native
     icon stays in the DOM (hidden) so clearing the override restores it
     without touching the account component. */
  [data-dsh-lp-avatar] > * { display: none !important; }
  [data-dsh-lp-avatar]::before {
    content: '';
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: var(--dsh-lp-avatar-url) center / cover no-repeat;
  }

  .dsh-lp-section {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 8px 0;
    font-size: 13px;
    line-height: 22px;
    color: var(--dsw-alias-label-primary);
  }

  .dsh-lp-card {
    padding: 12px 16px;
    border: 0.5px solid var(--dsw-alias-settings-card-stroke);
    border-radius: var(--dsw-radius-xl);
    background: var(--dsw-alias-settings-card-fill);
  }

  .dsh-lp-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 52px;
    padding: 6px 0;
    box-sizing: border-box;
  }

  .dsh-lp-row + .dsh-lp-row { border-top: 0.5px solid var(--dsw-alias-border-l2); }

  .dsh-lp-identity {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .dsh-lp-avatar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    overflow: hidden;
    border-radius: 50%;
    corner-shape: round;
    color: var(--dsw-alias-label-tertiary);
    background: var(--dsw-alias-bg-skeleton);
  }

  .dsh-lp-avatar img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .dsh-lp-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .dsh-lp-title { font-size: 14px; font-weight: 500; }

  .dsh-lp-hint {
    color: var(--dsw-alias-label-tertiary);
    font-size: 12px;
    line-height: 18px;
  }

  .dsh-lp-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .dsh-lp-input {
    width: 240px;
    max-width: 100%;
    height: 36px;
    box-sizing: border-box;
    padding: 0 10px;
    border: 0.5px solid var(--dsw-alias-border-l3);
    border-radius: var(--dsw-radius-md);
    background: transparent;
    color: var(--dsw-alias-label-primary);
    font: inherit;
    font-size: 14px;
  }

  .dsh-lp-input::placeholder { color: var(--dsw-alias-label-tertiary); }

  .dsh-lp-input:focus-visible {
    outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
    outline-offset: 1px;
  }

  .dsh-lp-note {
    margin: 0;
    color: var(--dsw-alias-label-tertiary);
    font-size: 12px;
    line-height: 18px;
  }

  .dsh-lp-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 36px;
  }

  .dsh-lp-status {
    min-width: 0;
    color: var(--dsw-alias-label-tertiary);
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dsh-lp-status[data-tone='error'] { color: var(--dsw-alias-state-warn-label); }

  .dsh-lp-footer-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
    flex: none;
  }

  .dsh-lp-primary,
  .dsh-lp-secondary,
  .dsh-lp-text {
    flex: none;
    height: 36px;
    box-sizing: border-box;
    padding: 0 14px;
    border-radius: var(--dsw-radius-md);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }

  .dsh-lp-primary {
    border: 0.5px solid transparent;
    background: var(--dsw-alias-button-primary-fill);
    color: var(--dsw-alias-label-primary-foreground);
    font-weight: 500;
  }

  .dsh-lp-secondary {
    border: 0.5px solid var(--dsw-alias-border-l3);
    background: transparent;
    color: var(--dsw-alias-label-primary);
  }

  .dsh-lp-text {
    padding: 0 8px;
    border: 0;
    background: transparent;
    color: var(--dsw-alias-label-secondary);
  }

  .dsh-lp-primary:disabled,
  .dsh-lp-secondary:disabled,
  .dsh-lp-text:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .dsh-lp-primary:focus-visible,
  .dsh-lp-secondary:focus-visible,
  .dsh-lp-text:focus-visible {
    outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
    outline-offset: 2px;
  }

  @media (hover: hover) {
    .dsh-lp-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
    .dsh-lp-secondary:hover:not(:disabled),
    .dsh-lp-text:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
  }

  .dsh-lp-file { display: none; }
`

/** Latest Host value plus load state, shared by the settings page and the footer sync. */
const store = {
  loaded: false,
  error: null,
  profile: { name: '', avatar: null },
}
const listeners = new Set()
let lastSignature = ''

/** @param profile - display profile. @returns a value that changes exactly when the visible profile does. */
function signatureOf(profile) {
  return `${profile.name}\u0000${profile.avatar ?? ''}`
}

/** @returns a snapshot object for React state. */
function snapshotOf() {
  return { loaded: store.loaded, error: store.error, profile: store.profile }
}

function notify() {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      /* a dismissed page must not keep other listeners from updating */
    }
  }
}

/** @param listener - called after a Host read or write changes the store. @returns unsubscribe. */
function subscribe(listener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The signed-in account launcher; its data attribute is set by the official account menu. */
function accountButton() {
  if (typeof document === 'undefined') return undefined
  return document.querySelector('button[data-signed-out="false"]') ?? undefined
}

/**
 * Split the account launcher's avatar and label spans.
 * @param button - the account launcher.
 * @returns the picture slot and the text slot, when the account menu renders them.
 */
function accountParts(button) {
  let avatar
  let label
  for (const child of button.children) {
    if (child.tagName !== 'SPAN' || typeof child.className !== 'string') continue
    const names = child.className.split(/\s+/u)
    if (names.some(part => part.endsWith('_avatar'))) avatar = child
    else if (names.some(part => part.endsWith('_label'))) label = child
  }
  if (avatar === undefined) {
    const first = button.firstElementChild
    if (first !== null && first.tagName === 'SPAN') avatar = first
  }
  if (label === undefined) {
    const last = button.lastElementChild
    if (last !== null && last !== avatar && last.tagName === 'SPAN') label = last
  }
  return { avatar, label }
}

/** Cover the footer's visible name and avatar with the saved local profile. */
function applyAccountDisplay() {
  const button = accountButton()
  if (button === undefined) return
  const { avatar, label } = accountParts(button)
  const name = store.profile.name

  if (label !== undefined) {
    if (name !== '') {
      // Remember the account's own label once, so clearing the override restores
      // it even though the account component may re-render meanwhile. The label
      // can still be empty while the account profile loads; leave it uncaptured
      // then and capture the real text on a later pass.
      const current = label.textContent ?? ''
      if (current !== name) {
        const previous = label.dataset.dshLpApplied
        // Capture the account's own text, never the name this plugin wrote in a
        // previous save; an empty label means the account profile is still loading.
        if (current !== '' && current !== previous) label.dataset.dshLpOriginal = current
        label.textContent = name
      }
      label.dataset.dshLpApplied = name
    } else if (label.dataset.dshLpOriginal !== undefined || label.dataset.dshLpApplied !== undefined) {
      const original = label.dataset.dshLpOriginal
      const applied = label.dataset.dshLpApplied
      if (original !== undefined && original !== '') {
        if (label.textContent !== original) label.textContent = original
      } else if (applied !== undefined && label.textContent === applied) {
        label.textContent = ''
      }
      delete label.dataset.dshLpOriginal
      delete label.dataset.dshLpApplied
    }
  }

  if (avatar !== undefined) {
    const url = store.profile.avatar
    if (typeof url === 'string' && url !== '') {
      avatar.setAttribute('data-dsh-lp-avatar', '')
      const value = `url(${JSON.stringify(url)})`
      if (avatar.style.getPropertyValue('--dsh-lp-avatar-url') !== value) avatar.style.setProperty('--dsh-lp-avatar-url', value)
    } else if (avatar.hasAttribute('data-dsh-lp-avatar')) {
      avatar.removeAttribute('data-dsh-lp-avatar')
      avatar.style.removeProperty('--dsh-lp-avatar-url')
    }
  }
}

/** Remove every trace of the override, so HMR or plugin removal restores the account footer. */
function clearAccountDisplay() {
  if (typeof document === 'undefined') return
  for (const label of document.querySelectorAll('[data-dsh-lp-original], [data-dsh-lp-applied]')) {
    const original = label.dataset.dshLpOriginal
    const applied = label.dataset.dshLpApplied
    if (original !== undefined && original !== '') {
      if (label.textContent !== original) label.textContent = original
    } else if (applied !== undefined && label.textContent === applied) {
      label.textContent = ''
    }
    delete label.dataset.dshLpOriginal
    delete label.dataset.dshLpApplied
  }
  for (const avatar of document.querySelectorAll('[data-dsh-lp-avatar]')) {
    avatar.removeAttribute('data-dsh-lp-avatar')
    avatar.style.removeProperty('--dsh-lp-avatar-url')
  }
}

/** Read the Host store and refresh the footer; a failed read keeps the last known profile. */
async function readRemoteProfile() {
  try {
    const response = await fetch(API, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { [HEADER]: '1' },
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const value = await response.json()
    const profile = {
      name: typeof value?.name === 'string' ? value.name : '',
      avatar: typeof value?.avatar?.url === 'string' && value.avatar.url !== '' ? value.avatar.url : null,
    }
    const signature = signatureOf(profile)
    const changed = !store.loaded || signature !== lastSignature || store.error !== null
    store.profile = profile
    store.loaded = true
    store.error = null
    lastSignature = signature
    applyAccountDisplay()
    if (changed) notify()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (store.error !== message) {
      store.error = message
      notify()
    }
  }
}

/** Save the fields the Host is given, then publish the accepted profile. */
async function writeRemoteProfile(payload) {
  const response = await fetch(API, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { [HEADER]: '1', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  let value
  try {
    value = await response.json()
  } catch {
    value = undefined
  }
  if (!response.ok) throw new Error(value?.error ?? `保存失败（HTTP ${response.status}）`)
  const profile = {
    name: typeof value?.name === 'string' ? value.name : '',
    avatar: typeof value?.avatar?.url === 'string' && value.avatar.url !== '' ? value.avatar.url : null,
  }
  store.profile = profile
  store.loaded = true
  store.error = null
  lastSignature = signatureOf(profile)
  applyAccountDisplay()
  notify()
  return profile
}

/** Read one image file and scale it down for the local avatar. */
function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('无法识别这张图片'))
    image.src = source
  })
}

/** @param file - user-selected picture. @returns a data URL small enough for the Host store. */
async function prepareAvatar(file) {
  if (typeof file.type !== 'string' || !file.type.startsWith('image/')) throw new Error('请选择图片文件')
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('图片不能超过 8 MB')
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })
  const image = await loadImage(source)
  if (image.width === 0 || image.height === 0) throw new Error('无法识别这张图片')
  const scale = Math.min(1, AVATAR_EDGE / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('无法处理这张图片')
  context.drawImage(image, 0, 0, width, height)
  let output = canvas.toDataURL('image/webp', 0.9)
  if (!output.startsWith('data:image/webp')) output = canvas.toDataURL('image/png')
  if (output.length > MAX_DATA_URL_CHARS) output = canvas.toDataURL('image/jpeg', 0.82)
  if (output.length > MAX_DATA_URL_CHARS) throw new Error('图片压缩后仍然太大，请换一张')
  return output
}

/** The default person glyph, matching the account avatar's size and stroke. */
function UserGlyph({ size = 20 }) {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
  },
  h('path', {
    d: 'M8 8.25C9.51878 8.25 10.75 7.01878 10.75 5.5C10.75 3.98122 9.51878 2.75 8 2.75C6.48122 2.75 5.25 3.98122 5.25 5.5C5.25 7.01878 6.48122 8.25 8 8.25Z',
    stroke: 'currentColor', strokeWidth: 1.3,
  }),
  h('path', {
    d: 'M2.5 14.5C2.5 11.5 5.25 10.25 8 10.25C10.75 10.25 13.5 11.5 13.5 14.5',
    stroke: 'currentColor', strokeWidth: 1.3,
  }))
}

/** Navigation glyph of the 「个人资料」 settings row. */
function LocalProfileIcon({ size = 16 }) {
  return h(UserGlyph, { size })
}

/**
 * The Settings page: one picture row, one name row, and staged Save/Discard.
 * @returns the page content.
 */
function LocalProfileSection() {
  const [snapshot, setSnapshot] = React.useState(snapshotOf)
  const [draftName, setDraftName] = React.useState('')
  const [draftAvatar, setDraftAvatar] = React.useState(undefined)
  const [busy, setBusy] = React.useState(false)
  const [status, setStatus] = React.useState(undefined)
  const nameEdited = React.useRef(false)
  const fileInput = React.useRef(null)

  React.useEffect(() => subscribe(() => { setSnapshot(snapshotOf()) }), [])

  // A page opened after the Host answered starts from the stored name; a profile
  // changed in the other window updates the draft while it is still untouched.
  React.useEffect(() => {
    if (!snapshot.loaded) return
    if (!nameEdited.current && draftAvatar === undefined) setDraftName(snapshot.profile.name)
  }, [snapshot.loaded, snapshot.profile.name, snapshot.profile.avatar, draftAvatar])

  React.useEffect(() => {
    if (status === undefined || status.tone !== 'ok') return
    const timer = setTimeout(() => { setStatus(undefined) }, 2500)
    return () => { clearTimeout(timer) }
  }, [status])

  const savedName = snapshot.profile.name
  const savedAvatar = snapshot.profile.avatar
  const previewAvatar = draftAvatar === undefined ? savedAvatar : draftAvatar
  const dirty = draftName.trim() !== savedName || draftAvatar !== undefined

  const pick = () => { fileInput.current?.click() }

  const chooseFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file === undefined) return
    setBusy(true)
    setStatus(undefined)
    try {
      setDraftAvatar(await prepareAvatar(file))
    } catch (error) {
      setStatus({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!snapshot.loaded || busy) return
    setBusy(true)
    setStatus(undefined)
    const payload = { name: draftName.trim() }
    if (draftAvatar !== undefined) payload.avatarDataUrl = draftAvatar
    try {
      await writeRemoteProfile(payload)
      nameEdited.current = false
      setDraftAvatar(undefined)
      setDraftName(payload.name)
      setStatus({ tone: 'ok', text: '已保存' })
    } catch (error) {
      setStatus({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
    }
  }

  const discard = () => {
    nameEdited.current = false
    setDraftName(savedName)
    setDraftAvatar(undefined)
    setStatus(undefined)
  }

  const resetDefault = async () => {
    if (busy) return
    setBusy(true)
    setStatus(undefined)
    try {
      await writeRemoteProfile({ name: '', avatarDataUrl: null })
      nameEdited.current = false
      setDraftName('')
      setDraftAvatar(undefined)
      setStatus({ tone: 'ok', text: '已恢复账号默认显示' })
    } catch (error) {
      setStatus({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
    }
  }

  const removeAvatar = () => {
    setDraftAvatar(null)
    setStatus(undefined)
  }

  const statusText = status !== undefined
    ? status.text
    : !snapshot.loaded && snapshot.error === null
      ? '正在读取本机资料…'
      : snapshot.error !== null && !snapshot.loaded
        ? `读取失败：${snapshot.error}`
        : ''

  return h('div', { className: 'dsh-lp-section' },
    h('div', { className: 'dsh-lp-card' },
      h('div', { className: 'dsh-lp-row' },
        h('div', { className: 'dsh-lp-identity' },
          h('div', { className: 'dsh-lp-avatar', 'aria-hidden': 'true' },
            previewAvatar === null || previewAvatar === undefined
              ? h(UserGlyph, { size: 20 })
              : h('img', { src: previewAvatar, alt: '' })),
          h('div', { className: 'dsh-lp-copy' },
            h('div', { className: 'dsh-lp-title' }, '头像'),
            h('div', { className: 'dsh-lp-hint' }, '显示在侧栏底部；图片只保存在这台电脑'))),
        h('div', { className: 'dsh-lp-actions' },
          h('button', {
            type: 'button', className: 'dsh-lp-secondary', disabled: !snapshot.loaded || busy, onClick: pick,
          }, '更换图片'),
          previewAvatar === null || previewAvatar === undefined
            ? null
            : h('button', {
              type: 'button', className: 'dsh-lp-text', disabled: !snapshot.loaded || busy, onClick: removeAvatar,
            }, '移除'))),
      h('div', { className: 'dsh-lp-row' },
        h('div', { className: 'dsh-lp-copy' },
          h('label', { className: 'dsh-lp-title', htmlFor: 'dsh-lp-name' }, '名称'),
          h('div', { className: 'dsh-lp-hint' }, '留空则恢复账号默认名称')),
        h('input', {
          id: 'dsh-lp-name',
          className: 'dsh-lp-input',
          type: 'text',
          value: draftName,
          maxLength: MAX_NAME,
          placeholder: '显示名称',
          disabled: !snapshot.loaded || busy,
          onChange: (event) => {
            nameEdited.current = true
            setDraftName(event.target.value)
            setStatus(undefined)
          },
        }))),
    h('p', { className: 'dsh-lp-note' },
      '只改本机侧栏的显示，不会改动 DeepSeek 账号资料；「账号与余额」页仍显示真实账号。'),
    h('div', { className: 'dsh-lp-footer' },
      h('span', {
        className: 'dsh-lp-status', role: 'status', 'aria-live': 'polite',
        'data-tone': snapshot.error !== null && !snapshot.loaded ? 'error' : undefined,
      }, statusText),
      h('div', { className: 'dsh-lp-footer-actions' },
        snapshot.error !== null && !snapshot.loaded
          ? h('button', {
            type: 'button', className: 'dsh-lp-text', onClick: () => { void readRemoteProfile() },
          }, '重试')
          : null,
        h('button', {
          type: 'button', className: 'dsh-lp-text', disabled: !snapshot.loaded || busy, onClick: resetDefault,
        }, '恢复默认'),
        h('button', {
          type: 'button', className: 'dsh-lp-secondary', disabled: !dirty || busy, onClick: discard,
        }, '撤销'),
        h('button', {
          type: 'button', className: 'dsh-lp-primary', disabled: !dirty || busy || !snapshot.loaded, onClick: save,
        }, busy ? '保存中…' : '保存'))),
    h('input', {
      ref: fileInput,
      className: 'dsh-lp-file',
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp,image/gif',
      onChange: chooseFile,
    }))
}

/** Apply, refresh and clean up the footer override for this plugin lifetime. */
function startAccountSync() {
  if (typeof document === 'undefined') return () => {}
  applyAccountDisplay()
  void readRemoteProfile()
  if (typeof MutationObserver === 'undefined') return () => { clearAccountDisplay() }
  let timer
  const schedule = () => {
    if (timer !== undefined) return
    timer = setTimeout(() => {
      timer = undefined
      applyAccountDisplay()
    }, SYNC_DEBOUNCE_MS)
  }
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-signed-out', 'data-collapsed'],
  })
  const poll = setInterval(() => { void readRemoteProfile() }, REFRESH_MS)
  const refresh = () => { if (!document.hidden) void readRemoteProfile() }
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', refresh)
  return () => {
    observer.disconnect()
    clearTimeout(timer)
    clearInterval(poll)
    window.removeEventListener('focus', refresh)
    document.removeEventListener('visibilitychange', refresh)
    clearAccountDisplay()
  }
}

function apply(ctx) {
  ctx.effect(() => {
    if (typeof document === 'undefined') return
    const tag = document.createElement('style')
    tag.dataset.plugin = 'dsh-ui-local-profile'
    tag.dataset.version = VERSION
    tag.textContent = CSS
    document.head.appendChild(tag)
    return () => { tag.remove() }
  }, 'dsh-ui-local-profile: styles')

  ctx.effect(startAccountSync, 'dsh-ui-local-profile: account footer override')

  // The Settings shell owns the dialog; this page only contributes a nav row
  // and its content, and disappears with the plugin.
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'local-profile',
    order: -5,
    label: () => '个人资料',
  }, LocalProfileSection))

  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon',
    id: 'local-profile',
  }, LocalProfileIcon))
}

return { apply, inject: ['slots'] }
  },
})
