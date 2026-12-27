import { getEffectiveKeybindingsForAction } from '../../../shared/keybindings/effective'
import { platformModifiers } from '../../../shared/keybindings/matching-key'
import { parseKeybinding } from '../../../shared/keybindings/parser'
import type { KeybindingOverrides } from '../../../shared/keybindings/types'

export function qqPromptFindBinding(platform: NodeJS.Platform, overrides?: KeybindingOverrides) {
  for (const binding of getEffectiveKeybindingsForAction('chat.find', platform, overrides)) {
    const parsed = parseKeybinding(binding)
    if (parsed && !parsed.doubleTapModifier) {
      const { meta, control, alt, shift } = platformModifiers(parsed, platform)
      return {
        binding,
        event: {
          key: parsed.key,
          code: parsed.key,
          metaKey: meta,
          ctrlKey: control,
          altKey: alt,
          shiftKey: shift,
          bubbles: true,
          cancelable: true
        }
      }
    }
  }
  return null
}
