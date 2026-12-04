<template>
  <teleport to="body">
    <div
      v-if="showImport"
      class="import-mask"
      role="dialog"
      aria-modal="true"
      :aria-label="t('import.title')"
    >
      <div class="import-panel">
        <div class="img-wrapper">
          <img
            :src="importIconUrl"
            alt=""
          >
        </div>
        <div class="import-title">
          {{ t('import.title') }}
        </div>
        <p class="import-description">
          {{ t('import.description') }}
        </p>
        <p class="import-formats">
          .pdf · .md · .html · .docx · .tex · .wiki
        </p>
      </div>
    </div>
  </teleport>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import bus from '@/bus'
import importIconUrl from '@/assets/icons/import_file.svg?url'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const showImport = ref(false)

const showDialog = (value: unknown) => {
  showImport.value = Boolean(value)
}

// Escape cancels the drag import without leaving the overlay on screen. The
// dragover/drop/dragleave lifecycle is owned by app.vue, which sees every file
// drag regardless of where it lands.
const keydownHandler = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && showImport.value) {
    bus.emit('importDialog', false)
  }
}

onMounted(() => {
  bus.on('importDialog', showDialog)
  window.addEventListener('keydown', keydownHandler, false)
})

onBeforeUnmount(() => {
  bus.off('importDialog', showDialog)
  window.removeEventListener('keydown', keydownHandler, false)
})
</script>

<style scoped>
/* Full-window frosted glass overlay. Pointer-events stay off so the drag source
   below (window-level listeners in app.vue) keeps receiving dragover/drop. */
.import-mask {
  position: fixed;
  inset: 0;
  z-index: 10050;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px;
  box-sizing: border-box;
pointer-events: none;
  background: rgba(0, 0, 0, 0.22);
  backdrop-filter: blur(10px) saturate(120%);
  -webkit-backdrop-filter: blur(10px) saturate(120%);
  -webkit-app-region: no-drag;
  app-region: no-drag;
  animation: import-mask-in 140ms ease-out;
}

.import-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: min(680px, 74vw);
  height: min(380px, 52vh);
  padding: 32px;
  box-sizing: border-box;
  border: 1.5px dashed color-mix(in srgb, var(--editorColor) 34%, transparent);
  border-radius: 20px;
  background: color-mix(in srgb, var(--editorBgColor) 94%, var(--editorColor));
  box-shadow:
    0 24px 64px color-mix(in srgb, var(--editorColor) 18%, transparent),
    0 1px 0 color-mix(in srgb, var(--editorBgColor) 80%, transparent) inset;
  text-align: center;
}

.img-wrapper {
  width: 52px;
  height: 62px;
  margin-bottom: 14px;
  opacity: 0.6;

  & img {
    width: 100%;
    height: 100%;
  }
}

.import-title {
  font: 600 16px var(--uiFontFamily);
  color: var(--editorColor);
}

.import-description {
  margin: 10px 0 0;
  font: 13px var(--uiFontFamily);
  color: var(--editorColor70);
}

.import-formats {
  margin: 18px 0 0;
  font: 12px var(--uiFontFamily);
  letter-spacing: 0.04em;
  color: var(--editorColor50);
}

@keyframes import-mask-in {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}
</style>