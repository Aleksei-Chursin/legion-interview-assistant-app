// Microphones the member can pick in Settings.

export interface Microphone {
  id: string
  label: string
}

/**
 * Lists audio inputs. Device names are only visible after microphone permission was given once,
 * so `askPermission` opens (and closes) the default microphone first.
 */
export async function listMicrophones(askPermission = false): Promise<Microphone[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  if (askPermission) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      s.getTracks().forEach((t) => t.stop())
    } catch {
      /* no permission: names stay generic */
    }
  }
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications")
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }))
}
