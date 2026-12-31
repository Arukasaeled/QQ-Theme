import { useState } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useNativeConversations } from './conversations'
import { QQConversationSidebar } from './QQConversationSidebar'
import { QQNewConversation, useNewConversation } from './QQNewConversation'

export function NativeConversationSidebar() {
  const profile = useAppStoreKey('activeOrcaProfileId') || 'local-default'
  return <ProfileSidebar key={profile} profile={profile} />
}

function ProfileSidebar({ profile }: { profile: string }) {
  const snapshot = useNativeConversations()
  const [query, setQuery] = useState('')
  const picker = useNewConversation(() => setQuery(''))
  return (
    <QQConversationSidebar
      {...snapshot}
      profile={profile}
      query={query}
      setQuery={setQuery}
      createButton={(showLabel) => <QQNewConversation active={snapshot.rows.find(row => row.active)} {...picker} showLabel={showLabel} />}
    />
  )
}
