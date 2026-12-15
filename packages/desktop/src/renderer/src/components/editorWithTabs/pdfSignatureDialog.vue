<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="pdf-signature-dialog"
      :aria-label="title"
      @close="emit('close')"
    >
      <h2>{{ title }}</h2>
      <template v-if="mode === 'image'">
        <label for="pdf-signature-image">{{ label('选择 PNG 或 JPEG 图片（最大 20 MB）', 'Choose a PNG or JPEG image (up to 20 MB)') }}</label>
        <input
          id="pdf-signature-image"
          type="file"
          accept=".png,.jpg,.jpeg,image/png,image/jpeg"
          @change="chooseImage"
        >
        <p
          v-if="loading"
          role="status"
        >
          {{ label('正在读取图片…', 'Reading image…') }}
        </p>
        <p
          v-if="imageError"
          role="alert"
        >
          {{ imageError }}
        </p>
        <img
          v-if="imagePreview"
          class="signature-preview"
          :src="imagePreview"
          :alt="label('图片签名预览', 'Signature image preview')"
        >
      </template>
      <p v-else>
        {{ label('用鼠标、触控笔或手指在下方签名。', 'Sign below with your mouse, pen or finger.') }}
      </p>
      <svg
        v-if="mode === 'ink'"
        class="signature-pad"
        role="img"
        :aria-label="label('签名板', 'Signature pad')"
        :viewBox="`0 0 ${padWidth} ${padHeight}`"
        preserveAspectRatio="none"
        @pointerdown.prevent="startStroke"
        @pointermove="extendStroke"
        @pointerup="finishStroke"
        @pointercancel="cancelStroke"
        @lostpointercapture="loseCapture"
        @dragstart.prevent
        @selectstart.prevent
        @contextmenu.prevent
      >
        <g aria-hidden="true">
          <path
            d="M 20 124 H 460"
            class="signature-baseline"
          />
          <template
            v-for="(mark, index) in marks"
            :key="index"
          >
            <circle
              v-if="mark.dot"
              :cx="mark.dot[0]"
              :cy="mark.dot[1]"
              :r="padStrokeWidth / 2"
            />
            <polyline
              v-else
              :points="mark.points"
              :stroke-width="padStrokeWidth"
            />
          </template>
        </g>
      </svg>
      <p>{{ label('签名仅在本地处理，不是证书数字签名。', 'Processed locally. This is not a certificate-based digital signature.') }}</p>
      <footer>
        <button
          v-if="mode === 'ink'"
          type="button"
          :disabled="!strokes.length || !!activeStroke"
          @click="undoStroke"
        >
          {{ label('撤销上一笔', 'Undo last stroke') }}
        </button>
        <button
          v-if="mode === 'ink'"
          type="button"
          :disabled="!strokes.length || !!activeStroke"
          @click="strokes = []"
        >
          {{ label('清空', 'Clear') }}
        </button>
        <button
          type="button"
          class="cancel"
          @click="modal?.close()"
        >
          {{ label('取消', 'Cancel') }}
        </button>
        <button
          type="button"
          class="primary"
          :disabled="!canPlace"
          @click="confirm"
        >
          {{ label('选择放置位置', 'Choose placement') }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, triggerRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PdfSignature, PdfSignaturePoint, PdfSignatureStroke } from '@/util/pdfSignature'
import { readPdfSignatureImage, type PdfSignatureImage } from '@/util/pdfSignatureImage'

const props = defineProps<{ mode: PdfSignature['kind'] }>()
const emit = defineEmits<{ close: []; place: [signature: PdfSignature] }>()
const { locale } = useI18n()
const label = (zh: string, en: string) => locale.value.startsWith('zh') ? zh : en
const modal = ref<HTMLDialogElement>()
const padWidth = 480, padHeight = 160, padStrokeWidth = 3
const maxStrokes = 64, maxStrokePoints = 2048
const strokes = shallowRef<PdfSignatureStroke[]>([])
const activeStroke = shallowRef<PdfSignatureStroke>()
let activePointer: number | undefined
const renderMark = (stroke: PdfSignatureStroke) => stroke.length === 1
  ? { dot: stroke[0] } : { points: stroke.map((point) => point.join(',')).join(' ') }
const completedMarks = computed(() => strokes.value.map(renderMark))
const marks = computed(() => activeStroke.value
  ? [...completedMarks.value, renderMark(activeStroke.value)] : completedMarks.value)
const image = shallowRef<PdfSignatureImage>()
const imagePreview = computed(() => image.value?.bitmap.toDataURL('image/png'))
const imageError = ref('')
const loading = ref(false)
const title = computed(() => props.mode === 'ink'
  ? label('手写签名', 'Draw signature') : label('图片签名', 'Image signature'))
const canPlace = computed(() => props.mode === 'ink'
  ? strokes.value.length > 0 && !activeStroke.value : !!image.value && !loading.value)
let imageRequest = 0
const chooseImage = async(event: Event) => {
  const request = ++imageRequest
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  image.value = undefined
  imageError.value = ''
  loading.value = !!file
  if (!file) return
  try {
    const result = await readPdfSignatureImage(file)
    if (request === imageRequest) image.value = result
  } catch {
    if (request === imageRequest) imageError.value = label(
      '无法读取图片。请选择有效且不超过 20 MB 的 PNG 或 JPEG。',
      'Could not read the image. Choose a valid PNG or JPEG up to 20 MB.'
    )
  } finally {
    if (request === imageRequest) loading.value = false
  }
}
const strokePoint = (event: PointerEvent, toPad: DOMMatrix): PdfSignaturePoint => {
  const { clientX, clientY } = event
  const x = toPad.a * clientX + toPad.c * clientY + toPad.e
  const y = toPad.b * clientX + toPad.d * clientY + toPad.f
  return [Math.max(0, Math.min(padWidth, x)), Math.max(0, Math.min(padHeight, y))]
}
const startStroke = (event: PointerEvent) => {
  if (!event.isPrimary || event.button !== 0 || activePointer !== undefined ||
    strokes.value.length >= maxStrokes) return
  const pad = event.currentTarget as SVGSVGElement
  const toPad = pad.getScreenCTM()?.inverse()
  if (!toPad) return
  const start = strokePoint(event, toPad)
  pad.setPointerCapture(event.pointerId)
  activePointer = event.pointerId
  activeStroke.value = [start]
}
const extendStroke = (event: PointerEvent, final = false) => {
  const stroke = activeStroke.value
  if (event.pointerId !== activePointer || !stroke || stroke.length >= maxStrokePoints) return
  const toPad = (event.currentTarget as SVGSVGElement).getScreenCTM()?.inverse()
  if (!toPad) return
  const samples = event.getCoalescedEvents?.()
  const previousLength = stroke.length
  for (const sample of samples?.length ? samples : [event]) {
    const next = strokePoint(sample, toPad)
    const last = stroke[stroke.length - 1]
    const dx = next[0] - last[0], dy = next[1] - last[1]
    if (dx * dx + dy * dy > (final ? 0 : 0.25)) stroke.push(next)
    if (stroke.length >= maxStrokePoints) break
  }
  if (stroke.length !== previousLength) triggerRef(activeStroke)
}
const endStroke = (keep: boolean) => {
  const stroke = activeStroke.value
  activePointer = undefined
  activeStroke.value = undefined
  if (keep && stroke) strokes.value = [...strokes.value, stroke]
}
const finishStroke = (event: PointerEvent) => {
  if (event.pointerId !== activePointer) return
  extendStroke(event, true)
  endStroke(true)
}
const cancelStroke = (event: PointerEvent) => {
  if (event.pointerId === activePointer) endStroke(false)
}
const loseCapture = (event: PointerEvent) => {
  if (event.target === event.currentTarget && event.pointerId === activePointer)
    endStroke((activeStroke.value?.length ?? 0) > 1)
}
const undoStroke = () => {
  if (!activeStroke.value) strokes.value = strokes.value.slice(0, -1)
}
const confirm = () => {
  if (!canPlace.value) return
  modal.value?.close()
  if (props.mode === 'ink') emit('place', { kind: 'ink', strokes: strokes.value })
  else if (image.value) emit('place', { kind: 'image', image: image.value })
}
onMounted(() => modal.value?.showModal())
onUnmounted(() => { imageRequest++ })
</script>

<style scoped>
.pdf-signature-dialog {
  box-sizing: border-box;
  width: min(500px, calc(100% - 32px));
  padding: 20px;
  border: 1px solid var(--editorColor10);
  border-radius: 10px;
  background: var(--editorBgColor);
  color: var(--editorColor);
  font: 13px var(--uiFontFamily);
}
.pdf-signature-dialog::backdrop { background: #0007; }
h2 { font-size: 16px; margin: 0 0 8px; }
p { margin: 8px 0; }
input[type='file'] { display: block; max-width: 100%; margin: 8px 0; font: inherit; }
.signature-preview {
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: 140px;
  object-fit: contain;
  background: #fff;
  border: 1px solid var(--editorColor10);
  border-radius: 6px;
}
.signature-pad {
  display: block;
  box-sizing: border-box;
  width: 100%;
  aspect-ratio: 3;
  border: 1px solid var(--editorColor10);
  border-radius: 6px;
  background: #fff;
  color: #1f2937;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
}
.signature-pad * { pointer-events: none; }
.signature-baseline { stroke: #aeb6c2; stroke-dasharray: 5 4; }
.signature-pad circle { fill: currentColor; }
.signature-pad polyline { fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
footer { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
footer button {
  min-height: 32px;
  padding: 5px 10px;
  color: inherit;
  background: var(--editorBgColor);
  border: 1px solid var(--editorColor10);
  border-radius: 6px;
  font: inherit;
}
footer button.cancel:not(:first-child) { margin-inline-start: auto; }
footer button.cancel:first-child { margin-inline-end: auto; }
button:disabled { opacity: 0.45; }
button:focus-visible { outline: 2px solid var(--themeColor); outline-offset: 2px; }
button.primary { background: var(--themeColor20); font-weight: 600; }
</style>
