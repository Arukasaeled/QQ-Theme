import { Columns2 } from 'lucide-react'
import { useContext } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { appStoreActions } from '@/store/actions'
import { QQChatLayoutContext } from '../qq-chat-layout'

export function QQSplitButton({ worktreeId, groupId }: { worktreeId: string; groupId: string }) {
  const enabled = useContext(QQChatLayoutContext)
  if (!enabled || !groupId || typeof appStoreActions.createEmptySplitGroup !== 'function') return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="qq-split-button titlebar-no-drag my-auto hidden shrink-0"
          aria-label="向右分屏"
          onClick={() => {
            appStoreActions.createEmptySplitGroup(worktreeId, groupId, 'right', {
              activate: true,
              landing: true
            })
            appStoreActions.recordFeatureInteraction('tab-splits')
          }}
        >
          <Columns2 />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        向右分屏
      </TooltipContent>
    </Tooltip>
  )
}
