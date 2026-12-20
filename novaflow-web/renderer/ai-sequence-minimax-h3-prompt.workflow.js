(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  if (root && typeof root === 'object') root.NovaFlowAiSequenceMiniMaxH3PromptWorkflow = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  const SNAPSHOT_VERSION = 4
  const MINIMAX_H3_MODEL_ID = 'minimax_h3_local'
  const H3_VISUAL_SCHEMA = 'nf.h3.visual.v1'
  const MIN_DURATION_SECONDS = 1
  const MAX_DURATION_SECONDS = 30

  const BASE_FIELD_ORDER = Object.freeze([
    'integrated_multimodal_description',
    'overall_soundscape',
    'non_diegetic_music',
  ])

  const REFERENCE_FIELD_ORDER = Object.freeze([
    'subject_definitions',
    'summary',
    'retention_analysis',
    'detailed_description',
    'overall_soundscape',
    'non_diegetic_music',
  ])

  const REFERENCE_RELATIONS = Object.freeze([
    'reference generation',
    'keyframe completion',
    'video editing',
    'video continuation',
    'audio reuse',
    'audio reference',
  ])

  function freezeArray(values) {
    return Object.freeze(values.slice())
  }

  function referenceSlot(key, label, kind, fixedModelToken, aliases, keyAliases) {
    return Object.freeze({
      key,
      label,
      kind,
      fixedModelToken,
      aliases: freezeArray(aliases),
      keyAliases: freezeArray([key].concat(keyAliases || [])),
    })
  }

  const FIRST_FRAME_SLOT = referenceSlot(
    'first_frame',
    '\u9996\u5e27',
    'image',
    '<Picture 1>',
    ['@\u9996\u5e27', '@\u53c2\u8003\u56fe', '@\u56fe\u72471'],
    ['image', 'reference_image', 'referenceImage', 'start_image', 'startImage', 'i2v_image', 'ref_image'],
  )

  // 图生视频 shows its one frame as @参考图 in the editor (the mention tool's alias), 首尾帧 as @首帧.
  const IMAGE_FRAME_SLOT = referenceSlot('first_frame', FIRST_FRAME_SLOT.label, 'image', '<Picture 1>',
    ['@\u53c2\u8003\u56fe', '@\u9996\u5e27', '@\u56fe\u72471'], FIRST_FRAME_SLOT.keyAliases.slice(1))

  const LAST_FRAME_SLOT = referenceSlot(
    'last_frame',
    '\u5c3e\u5e27',
    'image',
    '<Picture 2>',
    ['@\u5c3e\u5e27', '@\u7ed3\u675f\u5e27', '@\u56fe\u72472'],
    ['end_image', 'endImage', 'last_image', 'lastImage'],
  )

  const MULTI_REFERENCE_SLOTS = Object.freeze([
    referenceSlot('multi_ref_image_1', '参考图1', 'image', '', ['@参考图1', '@图片1']),
    referenceSlot('multi_ref_image_2', '参考图2', 'image', '', ['@参考图2', '@图片2']),
    referenceSlot('multi_ref_image_3', '参考图3', 'image', '', ['@参考图3', '@图片3']),
    referenceSlot('multi_ref_image_4', '参考图4', 'image', '', ['@参考图4', '@图片4']),
    referenceSlot('multi_ref_image_5', '参考图5', 'image', '', ['@参考图5', '@图片5']),
    referenceSlot('multi_ref_image_6', '参考图6', 'image', '', ['@参考图6', '@图片6']),
    referenceSlot('multi_ref_image_7', '参考图7', 'image', '', ['@参考图7', '@图片7']),
    referenceSlot('multi_ref_image_8', '参考图8', 'image', '', ['@参考图8', '@图片8']),
    referenceSlot('multi_ref_image_9', '参考图9', 'image', '', ['@参考图9', '@图片9']),
    referenceSlot('multi_ref_video_1', '视频参考1', 'video', '', ['@视频参考1', '@视频1', '@视频参考']),
    referenceSlot('multi_ref_video_2', '视频参考2', 'video', '', ['@视频参考2', '@视频2']),
    referenceSlot('multi_ref_video_3', '视频参考3', 'video', '', ['@视频参考3', '@视频3']),
    referenceSlot('multi_ref_audio_1', '声音参考1', 'audio', '', ['@声音参考1', '@音频1', '@声音参考']),
    referenceSlot('multi_ref_audio_2', '声音参考2', 'audio', '', ['@声音参考2', '@音频2']),
    referenceSlot('multi_ref_audio_3', '声音参考3', 'audio', '', ['@声音参考3', '@音频3']),
  ])

  function mode(value, workflowMode, protocolName, fieldOrder, slots) {
    return Object.freeze({
      value,
      workflowMode,
      protocolName,
      fieldOrder,
      slots,
    })
  }

  const MODE_DEFINITIONS = Object.freeze({
    text_video: mode('text_video', 't2v', 'T2VA', BASE_FIELD_ORDER, Object.freeze([])),
    image_video: mode('image_video', 'i2v', 'I2VA', BASE_FIELD_ORDER, Object.freeze([IMAGE_FRAME_SLOT])),
    first_last: mode('first_last', 'fl2v', 'FL2VA', BASE_FIELD_ORDER, Object.freeze([FIRST_FRAME_SLOT, LAST_FRAME_SLOT])),
    multi_reference: mode('multi_reference', 'r2v', 'Ref2VA', REFERENCE_FIELD_ORDER, MULTI_REFERENCE_SLOTS),
  })

  const MODE_ORDER = Object.freeze(Object.keys(MODE_DEFINITIONS))

  const MODE_ALIAS = Object.freeze({
    text_video: 'text_video',
    textvideo: 'text_video',
    t2v: 'text_video',
    image_video: 'image_video',
    imagevideo: 'image_video',
    i2v: 'image_video',
    first_last: 'first_last',
    firstlast: 'first_last',
    first_last_video: 'first_last',
    fl2v: 'first_last',
    multi_reference: 'multi_reference',
    multireference: 'multi_reference',
    reference_video: 'multi_reference',
    r2v: 'multi_reference',
  })

  const TOP_LEVEL_FIELD_HEADER_EXPRESSION = /^([a-z][a-z0-9_]*):(?!\/\/)[ \t]*(.*)$/gm
  const PLAIN_NEGATIVE_FIELD_EXPRESSION = /^(negative(?:[_ -]?prompt)?|avoid(?:ance)?|\u8d1f\u5411\u63d0\u793a\u8bcd|\u8d1f\u9762\u63d0\u793a\u8bcd|\u53cd\u5411\u63d0\u793a\u8bcd|\u5426\u5b9a\u63d0\u793a\u8bcd|\u8d1f\u5411\u8bcd|\u8d1f\u9762\u8bcd)[ \t]*[:\uff1a]/i
  const MARKDOWN_NEGATIVE_FIELD_EXPRESSION = /^(?:#{1,6}[ \t]+|[-+*>][ \t]+|(?:\*\*|__))[ \t]*(?:\*\*|__)?[ \t]*(negative(?:[_ -]?prompt)?|avoid(?:ance)?|\u8d1f\u5411\u63d0\u793a\u8bcd|\u8d1f\u9762\u63d0\u793a\u8bcd|\u53cd\u5411\u63d0\u793a\u8bcd|\u5426\u5b9a\u63d0\u793a\u8bcd|\u8d1f\u5411\u8bcd|\u8d1f\u9762\u8bcd)(?=[ \t]*(?:\*\*|__)?[ \t]*(?:[:\uff1a]|$))/i
  const MARKDOWN_TOP_LEVEL_FIELD_EXPRESSION = /^(?:#{1,6}[ \t]+|[-+*>][ \t]+|(?:\*\*|__))[ \t]*(?:\*\*|__)?[ \t]*([a-z][a-z0-9_]*)[ \t]*(?:\*\*|__)?[ \t]*[:\uff1a]/i
  const MODEL_REFERENCE_EXPRESSION = /<(Picture|Video|Audio|Subject) ([1-9][0-9]*)>/g
  const MEDIA_REFERENCE_EXPRESSION = /<(Picture|Video|Audio) ([1-9][0-9]*)>/g
  // Five-section prompts written before the official layout (history, old engines).
  const LEGACY_EXPRESSION = /^\s*(?:【任务定位】|\{\s*"task"\s*:)/
  const UI_REFERENCE_ALIAS_EXPRESSION = /@(?:\u9996\u5e27|\u5c3e\u5e27|\u7ed3\u675f\u5e27|\u53c2\u8003\u56fe(?:\s*[1-9])?|\u53c2\u8003\u89c6\u9891\s*[1-3]|\u53c2\u8003\u97f3\u9891\s*[1-3]|\u56fe\u7247[1-9]|\u89c6\u9891\u53c2\u8003[1-3]?|\u89c6\u9891[1-3]|\u58f0\u97f3\u53c2\u8003[1-3]?|\u97f3\u9891\u53c2\u8003[1-3]?|\u97f3\u9891[1-3])(?:\s*\((?:image|video|audio)\))?/iu
  const EXPLICIT_MINOR_EXPRESSION = /(?:\u672a\u6210\u5e74\u4eba?|\u672a\u6ee1\s*(?:18|\u5341\u516b)\s*\u5c81?|(?:18|\u5341\u516b)\s*\u5c81?\s*(?:\u4ee5\u4e0b|\u4ee5\u5185)|(?<![0-9])(?:1[0-7]|[0-9])\s*\u5c81(?![0-9])|\u513f\u7ae5|\u5b69\u7ae5|\u5c0f\u5b69|\u5e7c\u5973|\u5e7c\u7ae5|\u5e7c\u513f|\u5a74\u5e7c\u513f?|\u5a74\u513f|\u841d\u8389|\u6b63\u592a)|(?<![a-z0-9_])(?:underage|minors?|child(?:ren)?(?![-\s]?like\b)|juveniles?|loli|shota|under[-\s]*18|(?:1[0-7]|[0-9])[-\s]*years?[-\s]*old|(?:1[0-7]|[0-9])\s*y\s*\/?\s*o|aged?\s*(?:1[0-7]|[0-9]))(?![a-z0-9_])/iu

  function stringValue(value) {
    return value == null ? '' : String(value)
  }

  function containsExplicitMinorTerms(value) {
    const normalized = stringValue(value)
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .replace(/\byoung[- ]?adults?\b/giu, 'adult')
      .replace(/\u5e74\u8f7b(?:\u7684)?\u6210\u5e74(?:\u4eba|\u5973\u6027|\u7537\u6027|\u5973\u4eba|\u7537\u4eba)?/gu, '\u6210\u5e74\u4eba')
    return normalized ? EXPLICIT_MINOR_EXPRESSION.test(normalized) : false
  }

  function containsSensitiveContentTerms(value) {
    const normalized = stringValue(value)
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .replace(/(?:\b(?:no|not|without)\b|(?:没有|不含|未见|无))(?:明显)?\s*(?:nudity|nude|naked|topless|sexual(?:\s+activity)?|explicit(?:\s+anatomy)?|裸体|裸露|性行为|生殖器|乳头|乳房)/giu, '')
    if (!normalized) return false
    return /(?:裸体|裸露|全裸|半裸|一丝不挂|性行为|性交|交合|性爱|性活动|口交|肛交|自慰|手淫|生殖器|性器官|阴茎|阴道|外阴|阴唇|阴蒂|肛门|乳头|乳房|精液|性体液|色情|情色|成人内容|性暗示|胸部暴露)|(?<![a-z0-9_])(?:nudity|nude|naked|topless|nsfw|porn(?:ographic|ography)?|sexual[_\s-]+(?:activity|act|fluid)|explicit[_\s-]+(?:activity|anatomy)|intercourse|oral\s+sex|anal\s+sex|masturbat(?:e|ion|ing)|genitals?|penis|vagina|vulva|anus|semen|bare\s+breasts?|exposed\s+breasts?)(?![a-z0-9_])/iu.test(normalized)
  }

  function escapeRegExp(value) {
    return stringValue(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }

  function deepFreeze(value, seen) {
    if (!value || (typeof value !== 'object' && typeof value !== 'function') || Object.isFrozen(value)) return value
    const visited = seen || new Set()
    if (visited.has(value)) return value
    visited.add(value)
    Object.keys(value).forEach((key) => deepFreeze(value[key], visited))
    return Object.freeze(value)
  }

  function normalizeMode(value) {
    const raw = stringValue(value).trim().toLowerCase()
    const compact = raw.replace(/[\s-]+/g, '_')
    const normalized = MODE_ALIAS[compact] || MODE_ALIAS[compact.replace(/_/g, '')]
    if (!normalized) throw new Error(`Unsupported MiniMax H3 prompt mode: ${raw || '(empty)'}`)
    return normalized
  }

  function normalizeModelId(value) {
    const modelId = stringValue(value).trim()
    if (modelId !== MINIMAX_H3_MODEL_ID) {
      throw new Error(`Unsupported MiniMax H3 prompt model: ${modelId || '(empty)'}`)
    }
    return modelId
  }

  function getModeDefinition(value) {
    return MODE_DEFINITIONS[normalizeMode(value)]
  }

  function normalizeContentPolicy(value) {
    const input = value && typeof value === 'object' ? value : {}
    const sensitiveVisualAnalysis = input.sensitiveVisualAnalysis === true
    const allSubjectsConfirmedAdult = input.allSubjectsConfirmedAdult === true
    return deepFreeze({ sensitiveVisualAnalysis, allSubjectsConfirmedAdult })
  }

  function normalizeDurationSeconds(value) {
    const duration = Number(value)
    if (!Number.isFinite(duration)) throw new TypeError('MiniMax H3 durationSeconds must be a finite number')
    if (duration < MIN_DURATION_SECONDS || duration > MAX_DURATION_SECONDS) {
      throw new RangeError(`MiniMax H3 durationSeconds must be between ${MIN_DURATION_SECONDS} and ${MAX_DURATION_SECONDS}`)
    }
    return Math.round(duration * 1000) / 1000
  }

  function resourceEntries(resources) {
    if (resources == null) return []
    if (Array.isArray(resources)) return resources.map((entry) => entry)
    if (typeof resources !== 'object') throw new TypeError('MiniMax H3 prompt resources must be an array or keyed object')
    return Object.entries(resources).map(([key, value]) => {
      if (!value || typeof value !== 'object') return { key, occupied: false }
      return Object.assign({}, value, { key: value.key || value.slotKey || key })
    })
  }

  function resourceIsOccupied(resource) {
    if (!resource || typeof resource !== 'object') return false
    if (typeof resource.occupied === 'boolean') return resource.occupied
    return Boolean(
      resource.file ||
      resource.sourceId ||
      resource.resourceId ||
      resource.id ||
      resource.identity ||
      resource.fileName ||
      resource.name ||
      resource.dataUrl ||
      resource.objectUrl ||
      resource.localPath,
    )
  }

  function resourceFile(resource) {
    return resource && typeof resource.file === 'object' ? resource.file : null
  }

  function resourceFileName(resource) {
    const file = resourceFile(resource)
    return stringValue(resource?.fileName || resource?.name || file?.name).trim()
  }

  function resourceMimeType(resource) {
    const file = resourceFile(resource)
    return stringValue(resource?.mimeType || resource?.type || file?.type).trim().toLowerCase()
  }

  function detectedKind(resource) {
    const explicit = stringValue(resource?.kind).trim().toLowerCase()
    if (explicit === 'image' || explicit === 'video' || explicit === 'audio') return explicit
    const mime = resourceMimeType(resource)
    if (mime.startsWith('image/')) return 'image'
    if (mime.startsWith('video/')) return 'video'
    if (mime.startsWith('audio/')) return 'audio'
    const name = resourceFileName(resource).toLowerCase()
    if (/\.(png|jpe?g|webp|gif|bmp|tiff?|jfif)$/.test(name)) return 'image'
    if (/\.(mp4|webm|mov|m4v|avi|mkv)$/.test(name)) return 'video'
    if (/\.(wav|mp3|m4a|aac|ogg|flac|opus)$/.test(name)) return 'audio'
    return ''
  }

  function resourceIdentity(resource, slotKey) {
    // The editor DOM and generation state use different internal IDs. Both
    // must bind a translation to the actual same media, not those UI IDs.
    const mediaUrl = stringValue(resource?.previewUrl || resource?.objectUrl || resource?.dataUrl).trim()
    if (mediaUrl) return 'media:' + fingerprintText(mediaUrl)
    const explicit = stringValue(
      resource?.identity || resource?.sourceId || resource?.resourceId || resource?.id,
    ).trim()
    if (explicit) return explicit
    const file = resourceFile(resource)
    const fileName = resourceFileName(resource)
    const mimeType = resourceMimeType(resource)
    const size = Number(resource?.size ?? file?.size)
    const lastModified = Number(resource?.lastModified ?? file?.lastModified)
    if (!fileName && !mimeType && !Number.isFinite(size) && !Number.isFinite(lastModified)) return ''
    return [
      slotKey,
      fileName,
      mimeType,
      Number.isFinite(size) ? size : '',
      Number.isFinite(lastModified) ? lastModified : '',
    ].join(':')
  }

  function slotForKey(definition, key) {
    const normalized = stringValue(key).trim()
    return definition.slots.find((slot) => slot.keyAliases.includes(normalized)) || null
  }

  function normalizeResources(definition, resources) {
    const entries = resourceEntries(resources)
    const bySlot = new Map()
    entries.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object') throw new TypeError('MiniMax H3 prompt resource entry must be an object')
      if (!resourceIsOccupied(entry)) return
      let descriptor = slotForKey(definition, entry.key || entry.slotKey)
      if (!descriptor && definition.value !== 'multi_reference' && !stringValue(entry.key || entry.slotKey).trim()) {
        descriptor = definition.slots[index] || null
      }
      if (!descriptor) {
        throw new Error(`Resource is not valid for MiniMax H3 ${definition.value}: ${stringValue(entry.key || entry.slotKey) || '(unkeyed)'}`)
      }
      if (bySlot.has(descriptor.key)) throw new Error(`Duplicate MiniMax H3 prompt resource slot: ${descriptor.key}`)
      const kind = detectedKind(entry)
      if (kind && kind !== descriptor.kind) {
        throw new TypeError(`${descriptor.label} requires ${descriptor.kind}, received ${kind}`)
      }
      const identity = resourceIdentity(entry, descriptor.key)
      if (!identity) throw new Error(`${descriptor.label} is missing a stable resource identity`)
      bySlot.set(descriptor.key, {
        descriptor,
        identity,
        sourceId: stringValue(entry.sourceId || entry.resourceId || entry.id).trim(),
        fileName: resourceFileName(entry),
        mimeType: resourceMimeType(entry),
      })
    })
    return bySlot
  }

  function modelTokenFor(descriptor, compactIndex) {
    if (descriptor.fixedModelToken) return descriptor.fixedModelToken
    const prefix = descriptor.kind === 'image' ? 'Picture' : descriptor.kind === 'video' ? 'Video' : 'Audio'
    return `<${prefix} ${compactIndex}>`
  }

  function createReferenceCatalog(options) {
    const input = options && typeof options === 'object' ? options : {}
    const definition = getModeDefinition(input.mode)
    const bySlot = normalizeResources(definition, input.resources)
    const requireReady = input.requireReady !== false
    if (definition.value === 'text_video' && bySlot.size) {
      throw new Error('MiniMax H3 text_video does not accept reference resources')
    }
    if (requireReady && definition.value !== 'text_video') {
      if (definition.value === 'multi_reference' && bySlot.size === 0) {
        throw new Error('MiniMax H3 multi_reference requires at least one reference resource')
      }
      if (definition.value !== 'multi_reference') {
        definition.slots.forEach((slot) => {
          if (!bySlot.has(slot.key)) throw new Error(`${slot.label} has not been provided`)
        })
      }
    }

    const compactIndex = { image: 0, video: 0, audio: 0 }
    const references = []
    definition.slots.forEach((descriptor) => {
      const resource = bySlot.get(descriptor.key)
      if (!resource) return
      compactIndex[descriptor.kind] += 1
      references.push(Object.freeze({
        slotKey: descriptor.key,
        displayLabel: descriptor.label,
        displayToken: descriptor.aliases[0],
        aliases: referenceAliases(descriptor),
        kind: descriptor.kind,
        modelToken: modelTokenFor(descriptor, compactIndex[descriptor.kind]),
        identity: resource.identity,
        sourceId: resource.sourceId,
        fileName: resource.fileName,
        mimeType: resource.mimeType,
      }))
    })

    const byModelToken = {}
    const byDisplayToken = {}
    const bySlotKey = {}
    references.forEach((reference) => {
      byModelToken[reference.modelToken] = reference.displayToken
      bySlotKey[reference.slotKey] = reference.modelToken
      reference.aliases.forEach((alias) => { byDisplayToken[alias] = reference.modelToken })
    })
    const signature = references.map((reference) => [
      reference.slotKey,
      reference.kind,
      reference.modelToken,
      reference.identity,
    ].join('\u001f')).join('\u001e')

    return deepFreeze({
      mode: definition.value,
      workflowMode: definition.workflowMode,
      protocolName: definition.protocolName,
      references,
      modelTokens: references.map((reference) => reference.modelToken),
      displayTokens: references.map((reference) => reference.displayToken),
      byModelToken,
      byDisplayToken,
      bySlotKey,
      signature,
    })
  }

  function getReferenceSchema(modeValue) {
    const definition = getModeDefinition(modeValue)
    return deepFreeze(definition.slots.map((slot) => ({
      slotKey: slot.key,
      displayLabel: slot.label,
      displayToken: slot.aliases[0],
      aliases: referenceAliases(slot),
      kind: slot.kind,
      fixedModelToken: slot.fixedModelToken,
    })))
  }

  // The resource UI owns the current labels (参考视频 1 / 参考音频 1).
  // Accept its aliases beside the legacy display names without changing IDs.
  function referenceAliases(slot) {
    const owned=globalThis.NovaFlowAiSequenceMiniMaxH3Resource?.multiReferenceSlots?.find(entry=>entry.key===slot.key)
    return Array.from(new Set([...slot.aliases,...(owned?.aliases || []),...(owned?['@'+owned.label]:[])]))
  }

  function assertCatalog(catalog) {
    if (!catalog || typeof catalog !== 'object' || !Array.isArray(catalog.references)) {
      throw new TypeError('MiniMax H3 reference catalog is required')
    }
    return catalog
  }

  function replaceTokens(text, replacements) {
    const keys = Object.keys(replacements).sort((left, right) => right.length - left.length)
    if (!keys.length) return stringValue(text)
    const expression = new RegExp(keys.map((key) => escapeRegExp(key) + (/\d$/.test(key) ? '(?!\\d)' : '')).join('|'), 'g')
    return stringValue(text).replace(expression, (token) => replacements[token])
  }

  function assertNoUnavailableDisplayTokens(text, catalog) {
    const schema = getReferenceSchema(catalog.mode)
    const available = new Set(Object.keys(catalog.byDisplayToken))
    schema.forEach((entry) => {
      entry.aliases.forEach((alias) => {
        const expression = new RegExp(escapeRegExp(alias) + (/\d$/.test(alias) ? '(?!\\d)' : ''))
        if (!available.has(alias) && expression.test(text)) {
          throw new Error(`Reference ${alias} is not available in the captured MiniMax H3 resources`)
        }
      })
    })
  }

  function assertNoUnavailableModelTokens(text, catalog, options) {
    const allowSubjects = Boolean(options?.allowSubjects)
    const speakers = new Set(Array.from(stringValue(text).matchAll(/<Subject ([1-9][0-9]*)>\s*=\s*[（(]S\1[）)]/g), match => match[1]))
    const available = new Set(catalog.modelTokens)
    const matches = stringValue(text).matchAll(MODEL_REFERENCE_EXPRESSION)
    for (const match of matches) {
      const token = match[0]
      if (match[1] === 'Subject' && (allowSubjects || speakers.has(match[2]))) continue
      if (!available.has(token)) throw new Error(`Reference ${token} is not available in the captured MiniMax H3 resources`)
    }
  }

  function toModelReferences(text, catalogValue) {
    const catalog = assertCatalog(catalogValue)
    const source = stringValue(text)
    assertNoUnavailableDisplayTokens(source, catalog)
    const compiled = replaceTokens(source, catalog.byDisplayToken)
    assertNoUnavailableModelTokens(compiled, catalog, { allowSubjects: catalog.mode === 'multi_reference' })
    return compiled
  }

  function toDisplayReferences(text, catalogValue) {
    const catalog = assertCatalog(catalogValue)
    const source = stringValue(text)
    assertNoUnavailableModelTokens(source, catalog, { allowSubjects: catalog.mode === 'multi_reference' })
    return replaceTokens(source, catalog.byModelToken)
  }

  function alignmentRule(definition, durationSeconds) {
    if (definition.value === 'image_video') {
      return Object.freeze({
        required: true,
        description: 'The first non-empty line must align <Picture 1> from [Shot 1] to 0.00 seconds.',
        template: '\u53c2\u8003\u56fe\u7247\u4e0e\u76ee\u6807\u89c6\u9891\u5bf9\u9f50\uff1a<Picture 1>\uff08\u6765\u81ea [Shot 1]\uff09= 0.00 \u79d2',
      })
    }
    if (definition.value === 'first_last') {
      return Object.freeze({
        required: true,
        description: `The first non-empty line must align <Picture 1> from [Shot 1] to 0.00 seconds and <Picture 2> from the final shot to ${durationSeconds.toFixed(2)} seconds.`,
        template: `\u53c2\u8003\u56fe\u7247\u4e0e\u76ee\u6807\u89c6\u9891\u5bf9\u9f50\uff1a<Picture 1>\uff08\u6765\u81ea [Shot 1]\uff09= 0.00 \u79d2\uff1b<Picture 2>\uff08\u6765\u81ea [Shot N]\uff09= ${durationSeconds.toFixed(2)} \u79d2`,
      })
    }
    return Object.freeze({ required: false, description: '', template: '' })
  }

  function createPromptProtocol(options) {
    const input = options && typeof options === 'object' ? options : {}
    const definition = getModeDefinition(input.mode)
    const durationSeconds = normalizeDurationSeconds(input.durationSeconds)
    const contentPolicy = normalizeContentPolicy(input.contentPolicy)
    const catalog = createReferenceCatalog({
      mode: definition.value,
      resources: input.resources,
      requireReady: input.requireReady,
    })
    return deepFreeze({
      schemaVersion: SNAPSHOT_VERSION,
      mode: definition.value,
      workflowMode: definition.workflowMode,
      protocolName: definition.protocolName,
      durationSeconds,
      fieldOrder: definition.fieldOrder.slice(),
      alignment: alignmentRule(definition, durationSeconds),
      relations: definition.value === 'multi_reference' ? REFERENCE_RELATIONS.slice() : [],
      references: catalog,
      visualSchema: H3_VISUAL_SCHEMA,
      contentPolicy,
    })
  }

  function fingerprintText(value) {
    let left = 0x811c9dc5
    let right = 0x9e3779b9
    const text = stringValue(value)
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index)
      left ^= code
      left = Math.imul(left, 0x01000193)
      right ^= code + index
      right = Math.imul(right, 0x85ebca6b)
    }
    return `h3p${SNAPSHOT_VERSION}-${(left >>> 0).toString(16).padStart(8, '0')}-${(right >>> 0).toString(16).padStart(8, '0')}`
  }

  function snapshotPayload(modelId, modeValue, durationSeconds, prompt, catalog, contentPolicy) {
    return JSON.stringify({
      schemaVersion: SNAPSHOT_VERSION,
      modelId,
      mode: modeValue,
      durationSeconds,
      prompt,
      contentPolicy,
      references: catalog.references.map((reference) => ({
        slotKey: reference.slotKey,
        kind: reference.kind,
        modelToken: reference.modelToken,
        identity: reference.identity,
      })),
    })
  }

  function createPromptSnapshot(options) {
    const input = options && typeof options === 'object' ? options : {}
    const modelId = normalizeModelId(input.modelId)
    const protocol = createPromptProtocol(input)
    const prompt = stringValue(input.prompt).trim()
    if (!prompt) throw new Error('MiniMax H3 source prompt cannot be empty')
    const payload = snapshotPayload(modelId, protocol.mode, protocol.durationSeconds, prompt, protocol.references, protocol.contentPolicy)
    return deepFreeze({
      schemaVersion: SNAPSHOT_VERSION,
      modelId,
      mode: protocol.mode,
      workflowMode: protocol.workflowMode,
      protocolName: protocol.protocolName,
      durationSeconds: protocol.durationSeconds,
      prompt,
      visualSchema: H3_VISUAL_SCHEMA,
      contentPolicy: protocol.contentPolicy,
      references: protocol.references.references.map((reference) => ({
        slotKey: reference.slotKey,
        displayLabel: reference.displayLabel,
        displayToken: reference.displayToken,
        aliases: reference.aliases.slice(),
        kind: reference.kind,
        modelToken: reference.modelToken,
        identity: reference.identity,
        sourceId: reference.sourceId,
        fileName: reference.fileName,
        mimeType: reference.mimeType,
      })),
      referenceSignature: protocol.references.signature,
      fingerprint: fingerprintText(payload),
    })
  }

  function resourcesFromSnapshot(snapshot) {
    return snapshot.references.map((reference) => ({
      key: reference.slotKey,
      occupied: true,
      kind: reference.kind,
      identity: reference.identity,
      sourceId: reference.sourceId,
      fileName: reference.fileName,
      mimeType: reference.mimeType,
    }))
  }

  function snapshotFingerprint(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.references)) {
      throw new TypeError('MiniMax H3 prompt snapshot is invalid')
    }
    return fingerprintText(snapshotPayload(
      normalizeModelId(snapshot.modelId),
      normalizeMode(snapshot.mode),
      normalizeDurationSeconds(snapshot.durationSeconds),
      stringValue(snapshot.prompt).trim(),
      { references: snapshot.references },
      normalizeContentPolicy(snapshot.contentPolicy),
    ))
  }

  function assertSnapshotIntegrity(snapshot) {
    if (Number(snapshot?.schemaVersion) !== SNAPSHOT_VERSION) {
      throw new Error('MiniMax H3 prompt snapshot version is unsupported')
    }
    const actual = snapshotFingerprint(snapshot)
    if (actual !== snapshot.fingerprint) throw new Error('MiniMax H3 prompt snapshot fingerprint is invalid')
    return true
  }

  function isPromptSnapshotStale(snapshot, currentOptions) {
    try {
      assertSnapshotIntegrity(snapshot)
      const current = createPromptSnapshot(currentOptions)
      return current.fingerprint !== snapshot.fingerprint
    } catch (_error) {
      return true
    }
  }

  function assertPromptSnapshotFresh(snapshot, currentOptions) {
    if (isPromptSnapshotStale(snapshot, currentOptions)) {
      throw new Error('MiniMax H3 prompt snapshot is stale; discard the response and request enhancement again')
    }
    return true
  }

  function buildLegacyInstructions(protocol, compiledPrompt) {
    const lines = [
      'You are a MiniMax H3 video-prompt optimizer and compiler. Improve the narrative itself, then preserve the required H3 format.',
      'Replace vague motion adjectives with observable action, direction, amplitude, rhythm and a clear ending. Keep details concise and achievable within the selected duration; do not add unrelated events, camera moves, effects or appearance details.',
      'Preserve explicit user constraints and reference roles. Stable framing and root position allow requested local body motion; complete stillness remains stillness. For requested loops, describe a smooth return to the initial pose and movement phase without overriding explicit endpoint anchors.',
      'Do not merely repeat the source under field names or append generic quality words. Tighten already detailed prompts without forcing extra motion. Keep a constant green screen unchanged when requested; no visual effects does not mean silence.',
      `Protocol: ${protocol.protocolName}; duration: ${protocol.durationSeconds.toFixed(2)} seconds.`,
      `Output fields in this exact order: ${protocol.fieldOrder.join(' -> ')}.`,
      'Separate the alignment line and core fields with blank lines. Use short paragraphs for the opening, action progression, and ending; describe each visual fact once and omit internal validation commentary.',
      'Use [Shot 1] without a timestamp. Every later shot must use [Shot N] At MM:SS.mmm, with strictly increasing times not beyond the requested duration.',
      resourceLabels(protocol.references),
      'Describe a continuous, physically achievable action from its initial state through intermediate progression to its final state; do not stop at a static image caption.',
      'For every shot, state the camera behavior explicitly, including movement type or locked position, direction, amplitude, and speed.',
      'Keep character identity, anatomy, wardrobe/material state, composition, lighting, and environment continuous unless the source prompt explicitly changes them.',
      'overall_soundscape is only diegetic sound: one short paragraph of ambience, physical-action sounds, and non-verbal sounds. Keep dialogue, singing, and diegetic music in the visual timeline, without repeating them here. Use N/A only for explicitly requested complete silence. non_diegetic_music is only off-screen score; use N/A when none is intended.',
    ]
    if (protocol.alignment.required) {
      lines.push(protocol.alignment.description)
      if (protocol.mode === 'first_last') lines.push('FL2VA defaults to one continuous shot unless multiple shots are explicitly requested. Do not add a cut at the final-frame time. Describe common appearance once, then connect the meaningful endpoint differences through observable motion.')
      lines.push(protocol.mode === 'image_video'
        ? '<Picture 1> is independently bound only as the exact opening frame at 0.00 seconds; infer later motion without rewriting its visible opening facts.'
        : '<Picture 1> and <Picture 2> are independent exact endpoint bindings. Preserve each endpoint at its own time and infer only the supported transition between them; never blend or swap their roles.')
    }
    if (protocol.mode === 'multi_reference') {
      lines.push(`summary must begin with the actual task types in brackets: ${REFERENCE_RELATIONS.join(', ')}. Use one short paragraph; image appearance guidance is not automatically keyframe completion and video motion guidance is not automatically video continuation.`)
      lines.push('Define every <Subject N> in subject_definitions before using it, starting at <Subject 1> without gaps.')
      lines.push('Define reusable appearance or style as <Subject N>, citing its <Picture N> source inside the definition. Use standalone picture entries only for frame or composition anchors. Never copy internal inventory wording or captured slot names into the final prompt.')
      lines.push('Put each independently tracked reference definition and retention entry on its own line. Visual retention markers are fully_preserved, partially_preserved, attribute_transfer, weak_reference; audio markers are fully_copy, partially_copy, reference, weak_reference. Keep the labels and their roles stable.')
      lines.push('Begin detailed_description with the overall style before [Shot 1]. Describe playback in short paragraphs, maintaining necessary subject details at first appearance without repeating complete definitions or retention lists.')
      lines.push('Available uploads are optional sources. Use only assets relevant to the requested edit; an unused uploaded picture must not change the source subject. For each used reference, state which identity, appearance, motion, timing, or sound properties are retained and which are not transferred.')
      lines.push('Keep each resource role independent: an image does not become an audio cue, a video does not overwrite subject identity, and audio does not imply unseen visual events.')
    }
    if (protocol.contentPolicy.sensitiveVisualAnalysis) {
      lines.push('Fact-faithful analysis is enabled. Preserve sensitive facts explicitly present in the source prompt or supported by the references accurately and neutrally, without euphemistic omission, invented clothing, or invented activity.')
      lines.push('Do not guess or require an adult classification. Fail closed only when explicit minor or underage evidence coexists with sensitive content.')
    }
    lines.push('Return only the optimized prompt in the required protocol format. Do not use Markdown fences or add commentary.')
    lines.push('Source prompt:')
    lines.push(compiledPrompt)
    return lines.join('\n')
  }

  function resourceLabels(catalog) {
    const labels = catalog.references.map((reference) => `${reference.modelToken} = captured ${reference.kind} slot ${reference.slotKey}`).join('; ')
    return `Available resource labels: ${labels || '(none)'}. Never invent a resource label.`
  }

  function buildInstructions(protocol, compiledPrompt, intent) {
    const format = globalThis.NovaFlowH3PromptFormat
    // The idle-breathing rule only reaches a request whose own words (source + requirement) ask for it.
    const policy = format.instructionFor(intent)
    // Every clip acts in timed beats with the face and follow-through named; the camera is locked only with no camera, cut or transition request.
    const lively = typeof format.liveShortClip === 'function' && format.liveShortClip({ mode: protocol.mode, durationSeconds: protocol.durationSeconds, intent })
    const locked = lively && format.liveCameraLocked({ intent })
    const reminder = locked ? format.liveShortClipReminder : format.liveShortClipFreeReminder
    if (protocol.mode === 'multi_reference') {
      const live = lively ? format.liveShortClipRules(protocol.durationSeconds, protocol.mode, locked) + '\n' : ''
      return buildLegacyInstructions(protocol, compiledPrompt).replace('Source prompt:', live + policy + '\n' + format.referenceInstruction + (lively ? '\n' + reminder : '') + '\nH3 response format: bilingual-v1\nSource prompt:')
    }
    // Base modes answer in the official three fields: a bilingual pair (Grok) or Chinese fields (local).
    const lines = [
      ...(lively ? [format.liveShortClipRules(protocol.durationSeconds, protocol.mode, locked)] : []),
      policy,
      lively ? format.liveBaseInstruction : format.baseInstruction,
      format.baseResultInstruction,
      ...(lively ? [reminder] : []),
      'H3 response format: bilingual-v1',
      `Protocol: ${protocol.protocolName}; duration: ${protocol.durationSeconds.toFixed(2)} seconds.`,
      resourceLabels(protocol.references),
      ...(protocol.contentPolicy.sensitiveVisualAnalysis ? ['Fact-faithful analysis is enabled. Preserve only user-supported facts; do not guess age or add appearance.'] : []),
      'Source prompt:', compiledPrompt,
    ]
    return lines.join('\n')
  }

  // Editor text → the text an engine reads: aliases become protocol tokens, a
  // display becomes fields, an old five-section prompt is converted first, and
  // unstructured free text stays as written.
  function sourceForEngine(sourcePrompt, protocol) {
    const format = globalThis.NovaFlowH3PromptFormat
    const tokens = toModelReferences(sourcePrompt, protocol.references)
    if (protocol.mode === 'multi_reference') return format.fromReferenceDisplay(tokens)
    const options = { mode: protocol.mode, durationSeconds: protocol.durationSeconds }
    return format.fromBaseDisplay(LEGACY_EXPRESSION.test(tokens) ? format.toBaseDisplay(tokens, options) : tokens)
  }

  function prepareRequest(options) {
    const input = options && typeof options === 'object' ? options : {}
    const modelId = normalizeModelId(input.modelId)
    const protocol = createPromptProtocol({
      mode: input.mode,
      durationSeconds: input.durationSeconds,
      resources: input.resources,
      contentPolicy: input.contentPolicy,
      requireReady: true,
    })
    const sourcePrompt = stringValue(input.prompt).trim()
    if (!sourcePrompt) throw new Error('MiniMax H3 source prompt cannot be empty')
    const compiledPrompt = sourceForEngine(sourcePrompt, protocol)
    const snapshot = createPromptSnapshot({
      modelId,
      mode: protocol.mode,
      durationSeconds: protocol.durationSeconds,
      prompt: sourcePrompt,
      resources: input.resources,
      contentPolicy: protocol.contentPolicy,
      requireReady: true,
    })
    // The user's requirement decides which quoted lines the result must keep (a dialogue change replaces them).
    const userRequirement = stringValue(input.requirements).trim()
    const context = deepFreeze({
      schemaVersion: SNAPSHOT_VERSION,
      modelId,
      mode: protocol.mode,
      durationSeconds: protocol.durationSeconds,
      sourcePrompt,
      compiledPrompt,
      userRequirement,
      snapshot,
      fingerprint: snapshot.fingerprint,
      resources: snapshot.references.map((reference) => Object.assign({}, reference)),
      visualSchema: H3_VISUAL_SCHEMA,
      contentPolicy: protocol.contentPolicy,
    })
    const requirements = input.promptFormat === 'legacy' ? buildLegacyInstructions(protocol, compiledPrompt) : buildInstructions(protocol, compiledPrompt, sourcePrompt + '\n' + userRequirement)
    return deepFreeze({
      requirements,
      text: requirements,
      prompt: compiledPrompt,
      protocol,
      context,
    })
  }

  function catalogFromContext(context) {
    assertContextIntegrity(context)
    return createReferenceCatalog({
      mode: context.mode,
      resources: resourcesFromSnapshot(context.snapshot),
      requireReady: true,
    })
  }

  function assertContextIntegrity(context) {
    if (!context || typeof context !== 'object' || !context.snapshot) {
      throw new TypeError('MiniMax H3 prompt response context is required')
    }
    assertSnapshotIntegrity(context.snapshot)
    if (context.fingerprint !== context.snapshot.fingerprint) {
      throw new Error('MiniMax H3 prompt response context fingerprint is invalid')
    }
    if (
      normalizeModelId(context.modelId) !== context.snapshot.modelId ||
      normalizeMode(context.mode) !== context.snapshot.mode ||
      normalizeDurationSeconds(context.durationSeconds) !== context.snapshot.durationSeconds ||
      stringValue(context.sourcePrompt).trim() !== context.snapshot.prompt
      || context.visualSchema !== H3_VISUAL_SCHEMA
      || JSON.stringify(normalizeContentPolicy(context.contentPolicy)) !== JSON.stringify(normalizeContentPolicy(context.snapshot.contentPolicy))
    ) {
      throw new Error('MiniMax H3 prompt response context does not match its snapshot')
    }
    return true
  }

  function isContextStale(context, currentOptions) {
    try {
      assertContextIntegrity(context)
      return isPromptSnapshotStale(context.snapshot, currentOptions)
    } catch (_error) {
      return true
    }
  }

  function assertContextFresh(context, currentOptions) {
    assertContextIntegrity(context)
    return assertPromptSnapshotFresh(context.snapshot, currentOptions)
  }

  function stripResponseFence(value) {
    const text = stringValue(value).trim()
    const match = text.match(/^```(?:text|plaintext)?\s*\n([\s\S]*?)\n```$/i)
    return (match ? match[1] : text).trim()
  }

  function parseFieldSections(text, fieldOrder) {
    for (const line of stringValue(text).split(/\r?\n/)) {
      const negative = line.match(PLAIN_NEGATIVE_FIELD_EXPRESSION) || line.match(MARKDOWN_NEGATIVE_FIELD_EXPRESSION)
      const markdown = line.match(MARKDOWN_TOP_LEVEL_FIELD_EXPRESSION)
      const forbiddenName = negative?.[1] || markdown?.[1] || ''
      if (forbiddenName) {
        throw new Error(`Unexpected MiniMax H3 top-level field: ${forbiddenName}`)
      }
    }
    const matches = []
    TOP_LEVEL_FIELD_HEADER_EXPRESSION.lastIndex = 0
    let match
    while ((match = TOP_LEVEL_FIELD_HEADER_EXPRESSION.exec(text))) {
      matches.push({
        name: match[1],
        headerIndex: match.index,
        contentIndex: TOP_LEVEL_FIELD_HEADER_EXPRESSION.lastIndex - match[2].length,
        inline: match[2],
      })
    }
    const unexpected = matches.find((entry) => !fieldOrder.includes(entry.name))
    if (unexpected) {
      throw new Error(`Unexpected MiniMax H3 top-level field: ${unexpected.name}`)
    }
    const names = matches.map((entry) => entry.name)
    if (names.length !== fieldOrder.length || names.some((name, index) => name !== fieldOrder[index])) {
      throw new Error(`MiniMax H3 fields must appear exactly in this order: ${fieldOrder.join(', ')}`)
    }
    const sections = {}
    matches.forEach((entry, index) => {
      const end = index + 1 < matches.length ? matches[index + 1].headerIndex : text.length
      const content = text.slice(entry.contentIndex, end).trim()
      if (!content) throw new Error(`MiniMax H3 field ${entry.name} cannot be empty`)
      sections[entry.name] = Object.freeze({
        name: entry.name,
        headerIndex: entry.headerIndex,
        content,
      })
    })
    return Object.freeze(sections)
  }

  function parseShotTimeline(narrative, durationSeconds) {
    const rawTags = Array.from(stringValue(narrative).matchAll(/\[Shot[^\]]*\]/g))
    if (!rawTags.length) throw new Error('MiniMax H3 prompt must contain [Shot 1]')
    const shots = []
    rawTags.forEach((tagMatch, index) => {
      const tag = tagMatch[0]
      const exact = tag.match(/^\[Shot ([1-9][0-9]*)\]$/)
      if (!exact) throw new Error(`Malformed MiniMax H3 shot tag: ${tag}`)
      const number = Number(exact[1])
      if (number !== index + 1) throw new Error('MiniMax H3 shot numbers must be contiguous and start at [Shot 1]')
      const tail = narrative.slice(tagMatch.index + tag.length)
      const timestamp = tail.match(/^ At ([0-9]{2}):([0-5][0-9])\.([0-9]{3})(?=$|[\s,，:：;；.。!?！？])/)
      if (number === 1 && timestamp) throw new Error('[Shot 1] must not contain a timestamp')
      if (number > 1 && !timestamp) throw new Error(`[Shot ${number}] must contain an At MM:SS.mmm timestamp`)
      let seconds = 0
      let timestampText = ''
      if (timestamp) {
        seconds = Number(timestamp[1]) * 60 + Number(timestamp[2]) + Number(timestamp[3]) / 1000
        timestampText = `${timestamp[1]}:${timestamp[2]}.${timestamp[3]}`
        const previous = shots[shots.length - 1]
        if (seconds <= previous.seconds) throw new Error('MiniMax H3 shot timestamps must be strictly increasing')
        if (seconds > durationSeconds + 0.0005) throw new Error('MiniMax H3 shot timestamp exceeds the selected duration')
      }
      shots.push(Object.freeze({ number, seconds, timestamp: timestampText }))
    })
    return Object.freeze(shots)
  }

  // 多参 only: the base alignment line is regenerated from mode and duration at generation.
  function validateAlignment(text) {
    const firstLine = stringValue(text).split(/\r?\n/).map((line) => line.trim()).find(Boolean) || ''
    if (!firstLine.startsWith('subject_definitions:')) {
      throw new Error('MiniMax H3 Ref2VA output must begin with subject_definitions')
    }
  }

  function validateSubjectDefinitions(sections, modeValue) {
    const fullText = Object.values(sections).map((section) => section.content).join('\n')
    const subjectTokens = Array.from(fullText.matchAll(/<Subject ([1-9][0-9]*)>/g))
    if (modeValue !== 'multi_reference') {
      if (subjectTokens.length) throw new Error('MiniMax H3 base modes do not accept <Subject N> labels')
      return Object.freeze([])
    }
    const definitions = Array.from(sections.subject_definitions.content.matchAll(/^<Subject ([1-9][0-9]*)>\s*[:=\-]?\s*\S.*$/gm))
    const numbers = definitions.map((entry) => Number(entry[1]))
    if (new Set(numbers).size !== numbers.length) throw new Error('MiniMax H3 subject definitions must not be duplicated')
    numbers.forEach((number, index) => {
      if (number !== index + 1) throw new Error('MiniMax H3 subject definitions must start at <Subject 1> without gaps')
    })
    const defined = new Set(numbers)
    for (const match of fullText.matchAll(/<Subject ([1-9][0-9]*)>/g)) {
      if (!defined.has(Number(match[1]))) throw new Error(`${match[0]} is used without a subject_definitions entry`)
    }
    return Object.freeze(numbers)
  }

  function completeMissingSubjectDefinitions(text, fieldOrder, modeValue) {
    if (modeValue !== 'multi_reference') return text
    const value = stringValue(text)
    const sections = parseFieldSections(value, fieldOrder)
    const subjectSection = sections.subject_definitions
    if (!subjectSection) return value
    const usedNumbers = Array.from(value.matchAll(/<Subject ([1-9][0-9]*)>/g))
      .map((entry) => Number(entry[1]))
      .filter(Number.isFinite)
    if (!usedNumbers.length) return value
    const defined = new Set(Array.from(subjectSection.content.matchAll(/^<Subject ([1-9][0-9]*)>\s*[:=\-]?\s*\S.*$/gm))
      .map((entry) => Number(entry[1]))
      .filter(Number.isFinite))
    const maxNumber = Math.max(...usedNumbers, ...Array.from(defined))
    const missing = []
    for (let number = 1; number <= maxNumber; number += 1) {
      if (!defined.has(number)) missing.push(number)
    }
    if (!missing.length) return value
    const chinese = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u.test(value)
    const additions = missing.map((number) => (
      chinese
        ? `<Subject ${number}>: 由本提示词正文中的主体描述定义。`
        : `<Subject ${number}>: subject described by the generated prompt narrative.`
    ))
    TOP_LEVEL_FIELD_HEADER_EXPRESSION.lastIndex = 0
    const matches = Array.from(value.matchAll(TOP_LEVEL_FIELD_HEADER_EXPRESSION))
    const subjectIndex = matches.findIndex((entry) => entry[1] === 'subject_definitions')
    if (subjectIndex < 0) return value
    const insertAt = subjectIndex + 1 < matches.length ? matches[subjectIndex + 1].index : value.length
    return `${value.slice(0, insertAt).trimEnd()}\n${additions.join('\n')}\n${value.slice(insertAt).replace(/^\s*/, '')}`.trim()
  }

  function validateReferenceUsage(text, protocol) {
    const available = new Set(protocol.references.modelTokens)
    const usedMedia = []
    const seen = new Set()
    for (const match of stringValue(text).matchAll(MEDIA_REFERENCE_EXPRESSION)) {
      const token = match[0]
      if (!available.has(token)) throw new Error(`MiniMax H3 output uses unavailable reference ${token}`)
      if (!seen.has(token)) {
        seen.add(token)
        usedMedia.push(token)
      }
    }
    if (protocol.mode !== 'multi_reference') protocol.references.modelTokens.forEach((token) => {
      if (!seen.has(token)) throw new Error(`MiniMax H3 output does not use captured reference ${token}`)
    })
    return Object.freeze(usedMedia)
  }

  function validateReferenceSummary(sections, protocol) {
    if (protocol.mode !== 'multi_reference') return Object.freeze([])
    const summary = sections.summary.content
    const match = summary.match(/^\[([^\]]+)\]\s*\S/)
    if (!match) return inferReferenceRelations(summary, protocol)
    const relations = match[1].split(/\s*(?:\+|,|\uFF0C|\/)\s*/).filter(Boolean)
    if (!relations.length || relations.some((relation) => !REFERENCE_RELATIONS.includes(relation))) {
      throw new Error(`Unsupported MiniMax H3 reference relation: ${match[1]}`)
    }
    return Object.freeze(relations)
  }

  function inferReferenceRelations(summary, protocol) {
    const references = protocol.references.references
    const hasKind = (kind) => references.some((reference) => reference.kind === kind)
    const text = stringValue(summary)
    const relations = []
    const add = (relation) => {
      if (REFERENCE_RELATIONS.includes(relation) && !relations.includes(relation)) relations.push(relation)
    }
    add('reference generation')
    if (hasKind('audio') && /(?:<Audio\s+[1-9][0-9]*>|audio|sound|voice|dialogue|\u58f0\u97f3|\u97f3\u9891|\u97f3\u6548|\u97f3\u8272|\u5bf9\u767d|\u8bed\u97f3)/i.test(text)) {
      add('audio reference')
    }
    if (hasKind('video') && /(?:continu(?:e|ation)|extend.*video|续写|续接|延续原视频|视频续)/i.test(text)) {
      add('video continuation')
    }
    if (hasKind('image') && /(?:first frame|last frame|keyframe|frame anchor|首帧|尾帧|关键帧)/i.test(text)) {
      add('keyframe completion')
    }
    return Object.freeze(relations)
  }

  function formatPromptLayout(text, sections, fieldOrder) {
    // The official Ref2V layout: the style sentence, then one line per shot, no blank lines (the
    // editor display breaks its own lines); dialogue and quoted text stay verbatim.
    const formatNarrative = (content) => content.split(/(<d>[\s\S]*?<\/d>|"(?:\\.|[^"\\])*"|“[^”]*”)/u)
      .map((part, index) => index % 2 ? part : part.replace(/\s*\n\s*/g, ' ').replace(/\s*(\[Shot [1-9][0-9]*\])/g, '\n$1')).join('').trim()
    const prefix = text.slice(0, sections[fieldOrder[0]].headerIndex).trim()
    return [prefix, ...fieldOrder.map((field) => {
      let content = sections[field].content
      const narrative = field === 'integrated_multimodal_description' || field === 'detailed_description'
      const firstShot = content.indexOf('[Shot 1]')
      if (field === 'integrated_multimodal_description' && firstShot > 0) {
        content = `[Shot 1] ${content.slice(0, firstShot).trim()}\n\n${content.slice(firstShot + '[Shot 1]'.length).trim()}`
      }
      const multiline = field === 'subject_definitions' || field === 'retention_analysis'
      return `${field}:${multiline ? '\n' : ' '}${narrative ? formatNarrative(content) : content}`
    })].filter(Boolean).join('\n\n').replace(/\[\s+Shot\s+([1-9]\d*)\]/g, '[Shot $1]')
  }

  // The editor text round-trips through display aliases (@参考图1, @首帧); a
  // translated or provider result may echo one for a bound resource. Bind it to
  // the protocol token instead of failing; an alias without an upload stays an error.
  function bindEchoedAliases(text, catalog) {
    if (!UI_REFERENCE_ALIAS_EXPRESSION.test(text)) return text
    const byDisplayToken = catalog.byDisplayToken || {}
    const value = text.replace(new RegExp(UI_REFERENCE_ALIAS_EXPRESSION.source, 'giu'), (match) => byDisplayToken[match.replace(/\s*\((?:image|video|audio)\)$/i, '')] || match)
    const remaining = UI_REFERENCE_ALIAS_EXPRESSION.exec(value)
    if (remaining) throw new Error(`MiniMax H3 model output must use protocol references, not UI aliases (${remaining[0]})`)
    return value
  }

  function validatePromptText(text, options) {
    let value = stripResponseFence(text)
    if (!value) throw new Error('MiniMax H3 enhanced prompt is empty')
    const protocol = createPromptProtocol(options)
    const format = globalThis.NovaFlowH3PromptFormat
    const base = protocol.mode !== 'multi_reference'
    value = bindEchoedAliases(value, protocol.references)
    // Base modes accept every engine shape (a bilingual half, Chinese fields, an old
    // five-section answer, a reverse fact inventory, official English with its
    // alignment line) and keep the canonical three fields; the shared validator
    // completes a missing camera instead of rejecting it.
    value = base
      ? format.validateBaseResult(value, { mode: protocol.mode, durationSeconds: protocol.durationSeconds, currentPrompt: stringValue(options?.currentPrompt), requirements: stringValue(options?.requirements), quotedLines: options?.quotedLines })
      : format.validateReference(value, {
        mode: protocol.mode, durationSeconds: protocol.durationSeconds,
        requirements: 'Available resource labels: ' + protocol.references.references.map(r => r.modelToken).join('; '),
      })
    value = value.replace(new RegExp(`^([ \\t]*)(${protocol.fieldOrder.join('|')})[ \\t]*$`, 'gm'), '$1$2:')
    value = completeMissingSubjectDefinitions(value, protocol.fieldOrder, protocol.mode)
    const sections = parseFieldSections(value, protocol.fieldOrder)
    const narrative = base
      ? sections.integrated_multimodal_description.content
      : sections.detailed_description.content
    const shots = parseShotTimeline(narrative, protocol.durationSeconds)
    if (!base) validateAlignment(value)
    const usedReferences = validateReferenceUsage(value, protocol)
    const subjects = validateSubjectDefinitions(sections, protocol.mode)
    const relations = validateReferenceSummary(sections, protocol)
    if (protocol.contentPolicy.sensitiveVisualAnalysis
      && containsExplicitMinorTerms(value)
      && containsSensitiveContentTerms(value)) {
      throw new Error('MiniMax H3 sensitive visual output is blocked because explicit minor evidence coexists with sensitive content')
    }
    // No action/camera keyword gates: they misread real motion ("approaches",
    // "挥手") as a static caption, and the shared validators complete a missing camera.
    return deepFreeze({
      valid: true,
      text: base ? value : formatPromptLayout(value, !/^\[/.test(sections.summary.content)
        ? Object.assign({}, sections, { summary: Object.assign({}, sections.summary, { content: `[${relations.join(' + ')}] ${sections.summary.content}` }) })
        : sections, protocol.fieldOrder),
      mode: protocol.mode,
      protocolName: protocol.protocolName,
      durationSeconds: protocol.durationSeconds,
      fieldOrder: protocol.fieldOrder.slice(),
      shots,
      usedReferences,
      subjects,
      relations,
    })
  }

  // Translations for generation, keyed on the model-token text so the editor's
  // aliases (@参考图1) and the generator's compiled tokens (<Picture 1>) meet.
  // A base translation is text-only, so a new picture or duration reuses it;
  // a 多参 compile also reads the media and the duration.
  const referenceTranslations = new Map()
  function translationKey(current, prompt) {
    const catalog = createReferenceCatalog({ mode: current.mode, resources: current.resources, requireReady: true })
    const scope = catalog.mode === 'multi_reference' ? [normalizeDurationSeconds(current.durationSeconds), catalog.signature] : catalog.modelTokens
    return fingerprintText(JSON.stringify([catalog.mode, toModelReferences(stringValue(prompt).trim(), catalog), scope]))
  }
  function rememberTranslation(current, prompts, compiled) {
    prompts.forEach((prompt) => referenceTranslations.set(translationKey(current, prompt), compiled))
    while (referenceTranslations.size > 40) referenceTranslations.delete(referenceTranslations.keys().next().value)
  }

  function validateAndRestore(options, compileSource) {
    const input = options && typeof options === 'object' ? options : {}
    const context = input.context
    assertContextIntegrity(context)
    if (input.current && isContextStale(context, input.current)) {
      throw new Error('MiniMax H3 prompt response is stale; discard it and request enhancement again')
    }
    const catalog = catalogFromContext(context)
    const format = globalThis.NovaFlowH3PromptFormat
    const base = context.mode !== 'multi_reference'
    const serialized = value => typeof value === 'string' ? value : JSON.stringify(value)
    // The user's words for the default camera / loop checks: a base display's 【镜头 1】
    // label is not a camera, so base modes read the source in fields form.
    const currentPrompt = base ? stringValue(context.compiledPrompt) : stringValue(input.current?.prompt)
    // The requirement tail after the source, as the engines receive it: the quoted-line check follows it.
    const requirements = 'Source prompt:\n' + currentPrompt + (context.userRequirement ? '\n\n' + context.userRequirement : '')
    // quotedLines: false for a result rebuilt from the pictures (素材反推); its refinement keeps the lines.
    const quotedLines = input.quotedLines !== false
    const validationOptions = {
      mode: context.mode,
      durationSeconds: context.durationSeconds,
      resources: resourcesFromSnapshot(context.snapshot),
      contentPolicy: context.contentPolicy,
      requireReady: true,
      currentPrompt,
      requirements,
      quotedLines,
    }
    // Echoed aliases bind before the pair checks, so neither half reads them as prose.
    const text = typeof input.text === 'string' ? bindEchoedAliases(input.text, catalog) : input.text
    let pair = format.referenceResult(text)
    if (pair) pair = format.referenceResult(base
      ? format.validateBaseResult(text, { mode: context.mode, durationSeconds: context.durationSeconds, currentPrompt, requirements, quotedLines })
      : format.validateReferenceResult(text, {requirements:'Available resource labels: ' + catalog.references.map(r=>r.modelToken).join('; '), durationSeconds:context.durationSeconds, currentPrompt}))
    const validation = validatePromptText(pair ? serialized(pair.modelPrompt) : text, validationOptions)
    const displayed = pair ? validatePromptText(serialized(pair.displayPrompt), validationOptions) : validation
    // The editor shows Chinese with the 多参 labels and its own aliases; H3 gets
    // the official English when a translation came back, otherwise the fields.
    const baseOptions = { mode: context.mode, durationSeconds: context.durationSeconds }
    const restoredText = base
      ? toDisplayReferences(format.toBaseDisplay(displayed.text, baseOptions), catalog)
      : format.toReferenceDisplay(toDisplayReferences(displayed.text, catalog))
    if (pair && input.current) {
      const compiled = {modelPrompt:validation.text,displayPrompt:displayed.text,...(pair.editPolicy ? {editPolicy:pair.editPolicy} : {})}
      rememberTranslation(input.current, compileSource == null ? [restoredText] : [restoredText, compileSource], compiled)
    }
    return deepFreeze({
      text: restoredText,
      modelText: base && pair ? format.composeBaseModelPrompt(validation.text, baseOptions) : validation.text,
      referenceEditPolicy: pair?.editPolicy || null,
      validation,
      fingerprint: context.fingerprint,
    })
  }

  const COMPILE_UPDATE_REQUIRED = '云端或本机提示词服务需要更新后才能转换为官方英文提示词'
  // Chinese is allowed only inside <d>…</d> and quoted on-screen text.
  const LITERAL_EXPRESSION = /<d>([\s\S]*?)<\/d>|"([^"\n]*)"|“([^”\n]*)”/g
  const hasChineseProse = (text) => /[\u3400-\u9fff]/.test(text.replace(LITERAL_EXPRESSION, ''))

  // 文生 / 图生 / 首尾帧: the Chinese display becomes the official English base
  // format. English fields go straight through, a known text uses its cached
  // translation, anything else is translated without creative change. Free text
  // without fields is sent as written.
  async function compileBaseForGeneration(current, optimize) {
    const format = globalThis.NovaFlowH3PromptFormat
    const source = stringValue(current.prompt).trim()
    if (!source) return deepFreeze({ text: '', modelText: '', referenceEditPolicy: null })
    const catalog = createReferenceCatalog({ mode: current.mode, resources: current.resources, requireReady: true })
    const options = { mode: catalog.mode, durationSeconds: normalizeDurationSeconds(current.durationSeconds) }
    let tokens = toModelReferences(source, catalog)
    if (LEGACY_EXPRESSION.test(tokens)) tokens = format.toBaseDisplay(tokens, options)
    // Only free text goes out as written; a broken display fails in validateBaseFields.
    if (!format.parseBaseFields(tokens) && !/integrated_multimodal_description|overall_soundscape|non_diegetic_music|【画面与动作】|【任务定位】/.test(tokens)) {
      return deepFreeze({ text: source, modelText: tokens, referenceEditPolicy: null })
    }
    const fields = format.validateBaseFields(tokens, options)
    const finish = (compiled) => deepFreeze({
      text: toDisplayReferences(format.toBaseDisplay(compiled.displayPrompt, options), catalog),
      modelText: format.composeBaseModelPrompt(compiled.modelPrompt, options),
      referenceEditPolicy: null,
    })
    if (!hasChineseProse(fields)) return finish({ modelPrompt: fields, displayPrompt: fields })
    const cached = referenceTranslations.get(translationKey(current, source))
    if (cached) return finish(cached)
    if (typeof optimize !== 'function') throw new Error('提示词编译服务不可用')
    const text = await optimize({
      prompt: fields,
      requirements: [format.baseTranslateInstruction, 'H3 compile: translate-only', 'H3 response format: bilingual-v1', resourceLabels(catalog), 'Source prompt:', fields].join('\n'),
      h3Mode: catalog.mode, durationSeconds: options.durationSeconds,
      purpose: 'minimax-h3-prompt-enhance', surface: 'animation',
      visualSchema: H3_VISUAL_SCHEMA, contentPolicy: normalizeContentPolicy(current.contentPolicy),
      supportsNegativePrompt: false,
    })
    // An engine without the translate step answers with Chinese (or five sections):
    // never send that prose to H3 from a structured prompt.
    const pair = format.referenceResult(typeof text === 'string' ? bindEchoedAliases(text, catalog) : text)
    if (!pair) throw new Error(COMPILE_UPDATE_REQUIRED)
    // The display half is the user's own source (it may mix in English around a Chinese name): only the
    // English half is language-checked, held to the source's shots, pictures, dialogue, quotes and length.
    const compiled = JSON.parse(format.validateBaseResult({ modelPrompt: pair.modelPrompt, displayPrompt: fields }, { ...options, currentPrompt: fields, displayIsSource: true }))
    rememberTranslation(current, [source], compiled)
    return finish(compiled)
  }

  // Generation never fails because of how a prompt is written: the official English is a best
  // effort for prompts the AI 助手 wrote. Anything it cannot turn into that (free-form text, a
  // prompt from another mode, a translate step that is missing or fails) goes out as the user
  // wrote it, the way every prompt did before the official layout. Only 任务中止 stops here.
  function assertExplicitReferences(options, modelText) {
    if (normalizeMode(options?.mode || 'multi_reference') !== 'multi_reference') return true
    const catalog = createReferenceCatalog({mode:'multi_reference', resources:options.resources})
    const original = toModelReferences(String(options.prompt || ''), catalog)
    if (/\[已删除素材[:：]/.test(original)) { const e = new Error('提示词仍引用已删除素材，请先修改提示词'); e.h3ReferenceBinding = true; throw e }
    const required = new Set(original.match(/<(?:Picture|Video|Audio) [1-9]\d*>/g) || [])
    const used = new Set(String(modelText).match(/<(?:Picture|Video|Audio) [1-9]\d*>/g) || [])
    const missing = [...required].filter(token => !used.has(token))
    if (missing.length) { const e = new Error('提示词编译遗漏明确引用的素材：' + missing.join('、')); e.h3ReferenceBinding = true; throw e }
    return true
  }

  // A draft from the shared framework already carries its official English; Generate sends that
  // instead of translating again, so the result never depends on a free prompt node.
  const draftModelText = new Map()
  // The page shows @参考图1 and Generate passes <Picture 1>: the key ignores how a reference is written.
  const draftKey = (mode, prompt) => normalizeMode(mode || 'multi_reference') + '\n' + stringValue(prompt).replace(/<(?:Picture|Video|Audio) \d+>|@[^\s，。；：、,.;:（）()<>]+/g, '').replace(/\s+/g, '')
  // The online writer returns a new bilingual draft. For an explicit face-only
  // note, patch the prior accepted sentences rather than rewriting the body,
  // contacts, camera and soundtrack. Never match by subject name or seed.
  const performances = new Map()
  const retakePlans = new WeakMap()
  // A numbered facial note targets one channel within one phrase. Treating it
  // as a whole-phrase rewrite can also replace the support and the rhythm.
  function facePhrase(feedback) {
    const text=stringValue(feedback).trim()
    const hit=/^(?:请|麻烦)?(?:只|仅)(?:改|调整|修改|加强|优化)(?:一下)?第\s*([1-8一二三四五六七八])\s*段的?(?:眼神|眼睛|目光|表情)(?=[，,。！：:\s]|$)/.exec(text)
    if(!hit || /第.{1,4}(?:拍|段)/.test(text.slice(hit[0].length)))return -1
    return (Number(hit[1]) || '〇一二三四五六七八'.indexOf(hit[1]))-1
  }
  const facialRevision = feedback => facePhrase(feedback)>=0 || /^(?:请|麻烦)?(?:只|仅)(?:改|调整|修改|加强|优化)(?:一下)?(?:眼神|眼睛|目光|表情)(?=[，,。！：:\s]|$)|^only (?:change|adjust) (?:the )?(?:eyes|gaze|expression)\b/i.test(stringValue(feedback).trim())
  // A numbered phrase is the interval displayed in the bilingual timeline,
  // not a beat number. Never infer a phrase from a beat or from a new scene.
  function phraseRevision(feedback) {
    const text=stringValue(feedback).trim().split(/\r?\n/,1)[0]
    const hit=/^(?:请|麻烦)?(?:只|仅)(?:改|修改|调整|优化)(?:一下)?第\s*([1-8一二三四五六七八])\s*段(?=[，,。！：:\s]|$)/.exec(text)
    if (!hit || /第.{1,4}(?:拍|段)|音乐|配乐|音效|音频|运镜|时长|时间码|变速|加速|减速/.test(text.slice(hit[0].length))) return -1
    return (Number(hit[1]) || '〇一二三四五六七八'.indexOf(hit[1]))-1
  }
  // A count is an address inside a numbered action, not a phrase index.
  // Never expand an ambiguous beat correction into a neighbouring movement.
  function beatRevision(feedback) {
    const text=stringValue(feedback).trim().split(/\r?\n/,1)[0]
    const hit=/^(?:请|麻烦)?(?:只|仅)(?:改|修改|调整|优化|加强)(?:一下)?第\s*(\d{1,2}|十[一二三四五六七八九]?|[一二三四五六七八九])\s*拍(?=[，,。！：:\s的]|$)/.exec(text)
    if (!hit || /第.{1,4}(?:拍|段)|音乐|配乐|音效|音频|运镜|时长|时间码|变速|加速|减速/.test(text.slice(hit[0].length))) return 0
    const token=hit[1], digit=c=>'〇一二三四五六七八九'.indexOf(c)
    return Number(token) || (token.startsWith('十')?10+digit(token[1]||'〇'):Math.max(0,digit(token)))
  }
  function countClause(draft,field,number) {
    const en=field==='modelPrompt', unit=en?'s:':'秒：'
    const text=draft[field], cues=draft.actingCues
    const start=text.indexOf(cues[0].range+unit)
    if(start<0)return null
    const body=text.slice(start).split('\n',1)[0]
    const labels=Array.from(body.matchAll(/[（(](\d+)[）)]\s*/g))
    if(number>labels.length || labels.length>16 || labels.some((m,i)=>Number(m[1])!==i+1))return null
    let previous=-1
    for(const cue of cues){
      const marker=cue.range+unit, pos=body.indexOf(marker)
      if(pos<=previous || pos!==body.lastIndexOf(marker))return null
      previous=pos
      const [left,right]=cue.range.split('–').map(Number)
      const count=labels.filter(m=>m.index<pos).length
      if(Math.abs(left-count*draft.durationSeconds/labels.length)>.001 || !(right>left))return null
    }
    const label=labels[number-1], index=label.index+label[0].length
    const action=body.slice(index).match(en?/^[^.!?()（）\n]+[.!?]/:/^[^。！？()（）\n]+[。！？]/)?.[0]
    if(!action || /<Picture|@|【|\[Shot|\d–\d/i.test(action))return null
    return {at:start+index,action,total:labels.length}
  }
  // An approved movement correction may change a single count in a longer
  // phrase. Compare the user's language (English may be retranslated). Only
  // narrow when both complete tracks point to the same numbered interval.
  function changedCount(before,after,target){
    const count=countClause(before,'displayPrompt',1)?.total
    if(!count)return
    const [start,end]=before.actingCues[target].range.split('–').map(Number)
    let changed
    for(let n=1;n<=count;n++){
      if((n-1)*before.durationSeconds/count<start-.001||n*before.durationSeconds/count>end+.001)continue
      const a=countClause(before,'displayPrompt',n),b=countClause(after,'displayPrompt',n)
      if(a?.total!==count||b?.total!==count)return
      if(a.action===b.action)continue
      if(changed)return
      changed=n
    }
    if(!changed)return
    const revision={...before}
    for(const field of ['displayPrompt','modelPrompt']){
      const a=countClause(before,field,changed),b=countClause(after,field,changed)
      if(a?.total!==count||b?.total!==count||a.action===b.action)return
      revision[field]=before[field].slice(0,a.at)+b.action+before[field].slice(a.at+a.action.length)
      if(revision[field].length>12000)return
    }
    return {beat:changed,revision}
  }
  // The opener can mention the superseded action too. Keep reference
  // alignment and the entire timeline outside the requested change intact.
  function alignOpening(previous, revised, range, unit) {
    const label=unit==='秒：'?'【镜头 1】':'[Shot 1]'
    const marker=range+unit
    const a=previous.indexOf(label), b=revised.indexOf(label)
    const end=previous.indexOf(marker), next=revised.indexOf(marker)
    if(a<0||b<0||end<=a||next<=b)return previous
    const lead=revised.slice(b,next)
    if(/[\r\n]/.test(lead))return previous
    return previous.slice(0,a)+lead+previous.slice(end)
  }
  function replaceActingCue(take, draft, index) {
    const old=take.actingCues[index], next=draft.actingCues[index]
    if(!old||!next)return false
    for(const [lang,field,unit] of [['zh','displayPrompt','秒：'],['en','modelPrompt','s:']]){
      const text=take[field], marker=old.range+unit, start=text.indexOf(marker)
      const stop=take.actingCues[index+1]
      const end=text.indexOf(stop?stop.range+unit:'\n',start+marker.length)
      const row=text.slice(start,end<0?undefined:end)
      const at=row.indexOf(old[lang])
      if(start<0||(stop&&end<0)||!old[lang]||!next[lang]||old[lang]===next[lang]||at<0||at!==row.lastIndexOf(old[lang])||
         /<Picture|@|【|\[Shot|\d–\d/i.test(next[lang])||!draft[field].includes(next[lang]))return false
      take[field]=text.slice(0,start+at)+next[lang]+text.slice(start+at+old[lang].length)
    }
    take.actingCues[index]=next
    return true
  }
  function replacePhrase(previous, next, cues, index, unit, binding, keepActing) {
    const marker=cues[index].range+unit
    const stop=cues[index+1]?.range
    const bounds=text=>{
      const at=text.indexOf(marker)
      if (at<0 || at!==text.lastIndexOf(marker)) return null
      const start=at+marker.length
      let end=text.indexOf(stop ? stop+unit : '\n',start)
      if (end<0 && !stop) end=text.length
      if (end<=start) return null
      if (!stop) {
        const tail=text.slice(start,end).search(/，最终落定在|。结束时平滑|。镜头固定|, settling into the pose|\. The camera holds/i)
        if (tail>=0) end=start+tail
      }
      return [start,end]
    }
    const a=bounds(previous),b=bounds(next)
    if (!a || !b) return null
    let replacement=next.slice(...b).trim()
    const original=previous.slice(...a)
    if (!replacement || /[\r\n]|<Picture|@(?:首帧|尾帧)/i.test(replacement+original)) return null
    if (keepActing) {
      const lang=unit==='秒：'?'zh':'en'
      const before=keepActing[lang], after=cues[index][lang]
      if (before!==after) {
        if (!after || !replacement.includes(after) || replacement.indexOf(after)!==replacement.lastIndexOf(after) ||
            (before && !original.includes(before))) return null
        replacement=replacement.replace(after,()=>before).replace(/  +/g,' ').trim()
        if (!replacement) return null
      }
    }
    // Keep the approved coordinate in the movement sentence itself. The
    // full take must still use the original screen direction.
    // Never infer a side here or silently replace a contradicting direction.
    if (binding) {
      const [,limb,side,part,screen]=binding
      if (unit==='秒：' && !/画面|屏幕/.test(replacement) && original.includes(limb))
        replacement=replacement.replace(limb,'画面'+screen+'侧的'+limb)
      if (unit==='s:' && !/\b(?:frame|screen|camera)\b/i.test(replacement)) {
        const name=/翅/.test(part)?'wing':/手|臂/.test(part)?'(?:arm|hand|forearm)':'(?:leg|foot)'
        const actor=new RegExp('\\b'+(side==='左'?'left':'right')+'[ -]'+name+'\\b','i')
        replacement=replacement.replace(actor,'$& on screen '+(screen==='左'?'left':'right'))
      }
    }
    return previous.slice(0,a[0])+original.replace(/\S(?:.*\S)?/,()=>replacement)+previous.slice(a[1])
  }
  function spinRevision(source, feedback) {
    const text=stringValue(feedback).trim().split(/\r?\n/,1)[0]
    const body=stringValue(source).split('【环境声音】')[0]
    if(!/【画面与动作】/.test(body)||!/头转|头顶旋转|背转|背旋|(?:单手|双手|叠掌)倒立|倒立(?:单手|双手)|\b(?:1990|2000|headspin|backspin)\b/i.test(body)||
       !/旋转|转动|圈|转体|转速/.test(body)||!text||
       /不要改|不改|别改|换成|改成|加个|加入|删除|取消|去掉|多转|少转|镜头|音乐|配乐|音效|眼神|表情|第.{1,4}(?:拍|段)|加快|减速|变速|转速.{0,5}(?:提高|更快|放慢)|圈数.{0,5}(?:增加|翻倍|加倍)|延长|变慢/.test(text))return ''
    const entry=/入招|进招|起手式|起转前/.test(text)
    const exit=/出招|收招|转完后/.test(text)
    if(entry||exit)return entry&&exit?'both':entry?'entry':'exit'
    return /(?:旋转|头转|背转|倒立转).{0,20}(?:接不[上回]|衔接|过渡)/.test(text)?'both':''
  }
  function reconcilePerformance(intent, draft, owner) {
    const amplitude=/^只改整体动作幅度，(?:放大|收小)。保留原动作顺序和节奏。/.test(intent.requirements)
    const enrich=intent.h3Mode==='first_last'&&intent.requirements?.startsWith('保留原片节奏，丰富表演。')
    const lostTiming={scopeError:'改稿没有保留原片的分段或拍号，原稿已保留。'}
    const beat=beatRevision(intent.requirements)
    const faceTarget=facePhrase(intent.requirements)
    const spin=spinRevision(intent.prompt,intent.requirements)
    // Some revisions return bilingual inline times without a separate
    // expression track. Recover only an exact, paired and complete timeline.
    if(spin && draft && !draft.actingCues){
      const ranges=(text,re)=>Array.from(stringValue(text).matchAll(re),m=>m[1])
      const zh=ranges(draft.displayPrompt,/(\d+(?:\.\d+)?–\d+(?:\.\d+)?)秒：/g)
      const en=ranges(draft.modelPrompt,/(\d+(?:\.\d+)?–\d+(?:\.\d+)?)(?:s:| seconds[:,])/g)
      let end=0
      if(zh.length>=3 && zh.length===en.length && zh.every((r,i)=>{
        const [a,b]=r.split('–').map(Number)
        if(a!==end||b<=a||r!==en[i])return false
        end=b
        return true
      })&&end===intent.durationSeconds)draft={...draft,actingCues:zh.map(range=>({range,en:'',zh:''}))}
    }
    const missedBeat={scopeError:'没有找到对应拍号的中英文动作或时间不一致，已保留原稿。'}
    const missingFace={scopeError:'找不到相同素材和时间段的原稿，本次未改动。'}
    const cues = draft?.actingCues
    if (!owner || !Array.isArray(cues) || !cues.length || cues.length > 8 ||
        cues.some(cue => !/^\d+(?:\.\d+)?–\d+(?:\.\d+)?$/.test(cue?.range) ||
          ![cue.en, cue.zh].every(line => typeof line === 'string' && !/[\r\n]/.test(line))) ||
        !intent.references?.length || intent.references.some(ref => !ref.sourceId)) return amplitude || enrich ? lostTiming : beat ? missedBeat : faceTarget>=0 ? missingFace : draft
    const key = text => JSON.stringify([owner, intent.h3Mode, intent.durationSeconds,
      intent.references.map(ref => [ref.key, ref.sourceId]), text.trim()])
    // A retry can carry a validation message after the actual source draft.
    const source=intent.prompt.replace(/\n上一稿被退回的原因：[^\n]*。这次必须改正。$/,'')
    const previous = performances.get(key(source))
    const matches = previous && previous.actingCues.length === cues.length &&
      cues.every((cue, i) => cue?.range && cue.range === previous.actingCues[i].range)
    let accepted = draft
    if(faceTarget>=0 && (!matches || faceTarget>=cues.length))
      return missingFace
    const target=phraseRevision(intent.requirements)
    const focused=intent.h3Mode==='first_last'&&intent.requirements?.endsWith('只改目标动作的描述，开头同步消除冲突，整段连续生成。')
    const faceOnly=focused&&intent.requirements.includes('\n仅改表情和视线，沿用原肢体动作。\n')
    if(faceOnly&&(!matches||!cues[target]))return missingFace
    if(amplitude||enrich){
      if(!matches || previous.durationSeconds!==draft.durationSeconds)return lostTiming
      accepted={...draft}
      for(const field of ['displayPrompt','modelPrompt']){
        const audio=field==='displayPrompt'?/\n+(?=【环境声音】|【背景音乐】)/:/\n+(?=overall_soundscape:|non_diegetic_music:)/i
        const visual=text=>text.split(audio,1)[0]
        const old=visual(previous[field]),next=visual(draft[field])
        const labels=text=>Array.from(text.matchAll(/\d+(?:\.\d+)?–\d+(?:\.\d+)?(?:秒：|s:)|[（(](\d+)[）)]/g),m=>m[1]||m[0])
        if(old===next || JSON.stringify(labels(old))!==JSON.stringify(labels(next)))return lostTiming
        accepted[field]=next+previous[field].slice(old.length)
        if(accepted[field].length>12000)return lostTiming
      }
      if(intent.h3Mode==='first_last')retakePlans.set(accepted,{
        ...(!enrich?{amplitude:intent.requirements.startsWith('只改整体动作幅度，收小。')?'smaller':'larger'}:{}),previous,revision:accepted
      })
    } else if(spin && previous && intent.h3Mode==='first_last' && !beat && target<0){
      retakePlans.set(accepted,{spinTransition:spin,previous,revision:accepted})
    } else if(beat){
      if(!matches || intent.durationSeconds!==previous.durationSeconds ||
          /(?:只改|仅改|只调整|仅调整)?第[^，。\n]{1,5}拍的?(?:眼神|目光|表情|眼睛)/.test(intent.requirements))return missedBeat
      const patch={...previous}
      let total
      for(const field of ['displayPrompt','modelPrompt']){
        const old=countClause(previous,field,beat), next=countClause(draft,field,beat)
        if(!old || !next || old.total!==next.total || (total && old.total!==total) ||
            old.action===next.action)return missedBeat
        total=old.total
        patch[field]=previous[field].slice(0,old.at)+next.action+previous[field].slice(old.at+old.action.length)
        if(patch[field].length>12000)return missedBeat
      }
      accepted=patch
      if(intent.h3Mode==='first_last'){
        const phrase=cues.findIndex(c=>Number(c.range.split('–')[1])+.001>=beat*intent.durationSeconds/total)+1
        retakePlans.set(accepted,{phrase,beat,previous,revision:accepted})
      }
    } else if (matches && target>=0 && target<cues.length) {
      const binding=intent.h3Mode==='first_last'&&target>0&&target<cues.length-1&&
        /以首帧[^，。\n]{1,48}为界，角色(([左右])侧?(翅膀?|手臂|臂|手|腿|脚))在画面([左右])侧。只用这一侧主动发力/.exec(intent.requirements)
      const keepActing=!faceOnly&&/(?:眼神|表情)(?:[、和与及](?:表情|眼神|镜头|音乐|配乐|节奏|其他段落|其他部分))*(?:都|全部)?(?:原样保留|保持原样|保持不变|不变)/.test(intent.requirements)
        ? previous.actingCues[target] : null
      // The writer can paraphrase every movement. For a facial edit, only
      // replace the corresponding text in the original bilingual timeline.
      const isolated=faceOnly&&previous.actingCues[target].en&&previous.actingCues[target].zh
      const patch=isolated?{...previous,actingCues:previous.actingCues.slice()}:null
      if(patch&&!replaceActingCue(patch,draft,target))
        return {scopeError:'未能单独定位指定表情，已保留原稿。'}
      const displayPrompt=patch?.displayPrompt??replacePhrase(previous.displayPrompt,draft.displayPrompt,cues,target,'秒：',binding,keepActing)
      const modelPrompt=patch?.modelPrompt??replacePhrase(previous.modelPrompt,draft.modelPrompt,cues,target,'s:',binding,keepActing)
      if ((keepActing||faceOnly) && (!displayPrompt || !modelPrompt || displayPrompt.length>12000 || modelPrompt.length>12000))
        return {scopeError:'无法保留指定段落的原表情，本次未改动。'}
      if (displayPrompt && modelPrompt && displayPrompt.length<=12000 && modelPrompt.length<=12000) {
        const actingCues=previous.actingCues.slice()
        actingCues[target]=keepActing || cues[target]
        accepted={...previous,displayPrompt,modelPrompt,actingCues}
        if (intent.h3Mode==='first_last' &&
            previous.displayPrompt!==displayPrompt && previous.modelPrompt!==modelPrompt) {
          const single=focused&&!faceOnly&&changedCount(previous,accepted,target)
          if(single)accepted=single.revision
          const carry=focused&&intent.requirements.endsWith('\n同步理顺相邻表情的状态衔接。\n只改目标动作的描述，开头同步消除冲突，整段连续生成。')
          if(carry&&(single||keepActing||!replaceActingCue(accepted,draft,target+1)))
            return {scopeError:'无法单独核对相邻表情的衔接，已保留原稿。'}
          if(focused&&!single&&!countClause(previous,'modelPrompt',1)){
            for(const [field,unit] of [['displayPrompt','秒：'],['modelPrompt','s:']]){
              accepted[field]=alignOpening(accepted[field],draft[field],cues[0].range,unit)
              if(accepted[field].length>12000)return {scopeError:'修改后的动作稿过长，原稿已保留。'}
            }
          }
          retakePlans.set(accepted,{phrase:target+1,previous,revision:accepted,...(single?{beat:single.beat}:{})})
        }
      }
    } else if (facialRevision(intent.requirements) && matches) {
      const patch = {...previous, actingCues:previous.actingCues.slice()}
      let changed = false, safe = true
      for (let i = 0; i < cues.length; i++) {
        if (faceTarget>=0 && faceTarget!==i) continue
        const old = previous.actingCues[i], next = cues[i]
        // Older drafts could put a head tilt in the expression slot.
        // Preserve that motion when adding an eye cue to such a row.
        const facial=/眼|瞳|目光|视线|眸|眉|笑|脸|嘴|表情|面部|瞟|眨|凝视|注视|斜视|瞪|嘴角|唇/
        const insert=faceTarget>=0 && !facial.test(old.zh)
        if(faceTarget>=0 && !facial.test(next.zh)){safe=false;break}
        if (old.zh === next.zh) continue
        for (const [lang, field, unit] of [['zh','displayPrompt','秒：'],['en','modelPrompt','s:']]) {
          const text = patch[field], marker = old.range + unit
          const start = text.indexOf(marker)
          const end = text.indexOf(cues[i+1] ? cues[i+1].range + unit : '\n', start + marker.length)
          const phrase = text.slice(start, end)
          if (insert) {
            if(start<0 || end<=start || !next[lang] || !draft[field].includes(next[lang])){
              safe=false
              break
            }
            const at=start+marker.length
            patch[field]=text.slice(0,at)+(lang==='en'?' ':'')+next[lang]+text.slice(at)
            continue
          }
          const index = text.indexOf(old[lang], start)
          if (!old[lang] || !next[lang] || !draft[field].includes(next[lang]) ||
              start < 0 || end <= start || !phrase.includes(old[lang]) ||
              phrase.indexOf(old[lang]) !== phrase.lastIndexOf(old[lang])) {
            safe = false
            break
          }
          patch[field] = text.slice(0,index) + next[lang] + text.slice(index + old[lang].length)
        }
        if (!safe) break
        patch.actingCues[i] = next
        changed = true
      }
      if (safe && changed && patch.modelPrompt.length <= 12000 && patch.displayPrompt.length <= 12000) accepted = patch
      else if (faceTarget>=0) return {scopeError:'未能单独修改指定段落的表情，已保留原稿。'}
    }
    performances.set(key(accepted.displayPrompt), accepted)
    while (performances.size > 12) performances.delete(performances.keys().next().value)
    return accepted
  }
  function rememberDraft({ mode, prompt, modelText, durationSeconds } = {}) {
    if (!stringValue(prompt).trim() || !stringValue(modelText).trim()) return false
    draftModelText.set(draftKey(mode, prompt), { text: stringValue(modelText), seconds: Number(durationSeconds) || 0 })
    while (draftModelText.size > 20) draftModelText.delete(draftModelText.keys().next().value)
    return true
  }
  function sameDuration(draft, seconds) {
    return !draft.seconds || seconds == null || draft.seconds === Number(seconds)
  }
  function hasDraft(mode, prompt, seconds) {
    const draft = draftModelText.get(draftKey(mode, prompt))
    return !!draft && sameDuration(draft, seconds)
  }
  // A direct Generate after a duration change bypasses the chat planner. Scale only
  // timeline cues, never spoken numbers, shot indices, frame labels or BPM.
  function retimeCues(text, ratio) {
    const time = value => (Number(value) * ratio).toFixed(2)
    return text.replace(/<d>[\s\S]*?<\/d>|"[^"]*"|“[^”]*”|(\d+(?:\.\d+)?)\s*([–—-]|to|至)\s*(\d+(?:\.\d+)?)(?=\s*(?:seconds?\b|s\b|秒))|(\d+(?:\.\d+)?)(?=\s*(?:seconds?\b|s\b|秒))/gi,
      (all,start,sep,end,single) => start ? time(start) + (sep.toLowerCase() === 'to' ? ' to ' : sep) + time(end) : single ? time(single) : all)
  }
  async function compileForGeneration(options, optimize) {
    const drafted = draftModelText.get(draftKey(options?.mode, options?.prompt))
    if (drafted && sameDuration(drafted, options.durationSeconds)) {
      assertExplicitReferences(options, drafted.text)
      return deepFreeze({ text: stringValue(options.prompt).trim(), modelText: drafted.text, referenceEditPolicy: null })
    }
    if (drafted && normalizeMode(options.mode || 'multi_reference') !== 'multi_reference') {
      const ratio = normalizeDurationSeconds(options.durationSeconds) / drafted.seconds
      return deepFreeze({ text: retimeCues(options.prompt, ratio), modelText: retimeCues(drafted.text, ratio), referenceEditPolicy: null })
    }
    try {
      const result = await compileOfficialForGeneration(options, optimize)
      assertExplicitReferences(options, result.modelText)
      return result
    } catch (error) {
      // Any compile failure, a missing prompt node included, goes out as written.
      if (error?.novaflowStopped || error?.h3ReferenceBinding) throw error
      const source = stringValue(options?.prompt).trim()
      let modelText = source
      try {
        modelText = toModelReferences(source, createReferenceCatalog({ mode: normalizeMode(options?.mode || 'multi_reference'), resources: options?.resources }))
      } catch (_) {}
      try { globalThis.console?.warn?.('[NovaFlow] 提示词按原文生成：', String(error?.message || error)) } catch (_) {}
      return deepFreeze({ text: source, modelText, referenceEditPolicy: null, asWritten: true })
    }
  }

  async function compileOfficialForGeneration(options, optimize) {
    // 多参 callers predate the mode option.
    const current = { ...options, modelId: MINIMAX_H3_MODEL_ID, mode: normalizeMode(options?.mode || 'multi_reference') }
    if (current.mode !== 'multi_reference') return compileBaseForGeneration(current, optimize)
    const prepared = prepareRequest(current)
    const source = stringValue(current.prompt).trim()
    if (globalThis.NovaFlowH3PromptFormat.referenceResult(prepared.prompt)) return validateAndRestore({text:prepared.prompt,context:prepared.context,current})
    const cached = referenceTranslations.get(translationKey(current, source))
    if (cached) return validateAndRestore({text:JSON.stringify(cached),context:prepared.context,current})
    const structured = /^subject_definitions\s*:/.test(prepared.prompt)
    if (structured && !/(?:^|\n)summary:\s*\[[^\]]*\bvideo editing\b/.test(prepared.prompt) && !/[\u3400-\u9fff]/.test(prepared.prompt.replace(/<d>[\s\S]*?<\/d>/g,''))) {
      return validateAndRestore({ text: prepared.prompt, context: prepared.context, current })
    }
    if (typeof optimize !== 'function') throw new Error('多参提示词编译服务不可用')
    const text = await optimize({
      // A finished Chinese six-field prompt is only translated; free text is compiled into the
      // fields, and an English legacy video edit keeps its creative compile (with frames).
      prompt: prepared.prompt, requirements: structured && hasChineseProse(prepared.prompt) ? prepared.requirements.replace('\nSource prompt:\n', '\nH3 compile: translate-only\nSource prompt:\n') : prepared.requirements,
      h3Mode: 'multi_reference', durationSeconds: current.durationSeconds,
      purpose: 'minimax-h3-prompt-enhance', surface: 'animation',
      visualSchema: H3_VISUAL_SCHEMA, contentPolicy: prepared.context.contentPolicy,
      supportsNegativePrompt: false,
    })
    return validateAndRestore({ text, context: prepared.context, current }, source)
  }

  const API = {
    compileForGeneration,
    rememberDraft,
    facialRevision,
    phraseRevision,
    spinRevision,
    beatRevision,
    retakePlan: draft=>retakePlans.get(draft),
    reconcilePerformance,
    hasDraft,
    assertExplicitReferences,
    SNAPSHOT_VERSION,
    MINIMAX_H3_MODEL_ID,
    H3_VISUAL_SCHEMA,
    MIN_DURATION_SECONDS,
    MAX_DURATION_SECONDS,
    MODE_ORDER,
    MODE_DEFINITIONS,
    BASE_FIELD_ORDER,
    REFERENCE_FIELD_ORDER,
    REFERENCE_RELATIONS,
    normalizeContentPolicy,
    containsExplicitMinorTerms,
    containsSensitiveContentTerms,
    MULTI_REFERENCE_SLOTS,
    normalizeModelId,
    normalizeMode,
    getModeDefinition,
    getReferenceSchema,
    createReferenceCatalog,
    toModelReferences,
    toDisplayReferences,
    createPromptProtocol,
    createPromptSnapshot,
    snapshotFingerprint,
    assertSnapshotIntegrity,
    isPromptSnapshotStale,
    assertPromptSnapshotFresh,
    assertContextIntegrity,
    isContextStale,
    assertContextFresh,
    validatePromptText,
    prepareRequest,
    validateAndRestore,
  }

  return deepFreeze(API)
})
