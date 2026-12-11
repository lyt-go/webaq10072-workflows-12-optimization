import { onMounted, onUnmounted, shallowRef, ref } from 'vue'
import { readLedger } from './ledger'

export function useLedger() {
  const ledger = shallowRef<ReturnType<typeof readLedger>>({ version: 1, materials: [], handovers: [], events: [], checks: [], postings: [] })
  const error = ref('')
  const notice = ref('')
  function refresh() {
    try { ledger.value = readLedger() }
    catch (cause) { error.value = cause instanceof Error ? cause.message : '无法读取交接台账' }
  }
  function run<T>(operation: () => T, message: string): T | undefined {
    notice.value = ''
    error.value = ''
    try {
      const value = operation()
      refresh()
      if (!error.value && message) notice.value = message
      return value
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '交接办理失败'
    }
  }
  function onVisible() { if (document.visibilityState === 'visible') refresh() }
  onMounted(() => {
    refresh()
    window.addEventListener('storage', refresh)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisible)
  })
  onUnmounted(() => {
    window.removeEventListener('storage', refresh)
    window.removeEventListener('focus', refresh)
    document.removeEventListener('visibilitychange', onVisible)
  })
  return { ledger, notice, error, refresh, run }
}
