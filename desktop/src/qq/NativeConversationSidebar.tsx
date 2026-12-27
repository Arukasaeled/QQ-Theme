import { useState } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useNativeConversations } from './conversations'
import { QQConversationSidebar } from './QQConversationSidebar'
import { QQNewConversation, useNewConversation } from './QQNewConversation'

type Props = { onShowProjects: () => void }

export function NativeConversationSidebar(props: Props) {
  const profile = useAppStoreKey('activeOrcaProfileId') || 'local-default'
  return <ProfileSidebar key={profile} profile={profile} {...props} />
}

function ProfileSidebar({ profile, onShowProjects }: Props & { profile: string }) {
  const snapshot = useNativeConversations()
  const [query, setQuery] = useState('')
  const picker = useNewConversation(() => setQuery(''))
  return (
    <QQConversationSidebar
      {...snapshot}
      profile={profile}
      onShowProjects={onShowProjects}
      query={query}
      setQuery={setQuery}
      createButton={(showLabel) => <QQNewConversation {...picker} showLabel={showLabel} />}
    />
  )
}
