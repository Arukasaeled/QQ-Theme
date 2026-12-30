import { createContext } from 'react'

// Shell ownership follows retained chat panes through React portals.
export const QQChatLayoutContext = createContext(false)

// Structured sessions know their owner before the tab index hydrates.
export const QQComposerOwner = createContext<string | undefined>(undefined)
